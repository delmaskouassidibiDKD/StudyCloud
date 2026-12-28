/**
 * ============================================================================
 * STUDYCLOUD - RÉSERVATION ATOMIQUE DE CRÉDITS IA (PRE-HOLD -> CAPTURE / REFUND)
 * ============================================================================
 * Lot 3 (Sécurité Financière & Atomicité D1) :
 *  - Empêche les soldes négatifs et les courses critiques lorsque 3 créations
 *    sont lancées en parallèle sur le même compte.
 *  - Gère proprement les comptes hérités où `gift_remaining IS NULL` grâce à
 *    un fallback SQL cohérent (`COALESCE(gift_remaining, MAX(0, ...))`).
 *  - Utilise des deltas SQL atomiques + `db.batch([...])` (zéro read-modify-write
 *    périmé sous concurrence).
 *  - Nettoie automatiquement les réservations `held` orphelines (> 12 min)
 *    suite à un crash brutal de Worker (`reclaimExpiredHeldReservations`).
 * ============================================================================
 */

export interface CreditReservation {
  reservationId: string;
  userId: string;
  creationId: string | null;
  actionType: string;
  heldCredits: number;
  heldFromGift: number;
  heldFromPurchased: number;
  purchasedOnly: boolean;
  settled: boolean;
}

export interface ReserveCreditsResult {
  ok: boolean;
  reservation?: CreditReservation;
  remainingBalance?: number;
  reason?: "INSUFFICIENT_CREDITS" | "DB_UNAVAILABLE";
}

export interface SettleCreditsResult {
  settled: boolean;
  remainingCredits: number;
  giftRemaining: number;
  purchasedRemaining: number;
  actualCredits: number;
}

const ensuredReservationDbs = new WeakSet<object>();
const lastOrphanSweepByUser = new Map<string, number>();

const SQL_EFF_GIFT =
  "COALESCE(gift_remaining, MAX(0, COALESCE(credits_balance, remaining_credits, 0) - COALESCE(purchased_remaining, 0)))";
const SQL_EFF_PAID = "COALESCE(purchased_remaining, 0)";

export async function ensureCreditReservationTable(db: any): Promise<void> {
  if (!db) return;
  if (ensuredReservationDbs.has(db as object)) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_credit_reservations (
          reservation_id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          creation_id TEXT,
          action_type TEXT DEFAULT 'chat',
          held_credits REAL NOT NULL,
          held_from_gift REAL NOT NULL DEFAULT 0,
          held_from_purchased REAL NOT NULL DEFAULT 0,
          actual_credits REAL,
          status TEXT NOT NULL DEFAULT 'held',
          reason TEXT DEFAULT '',
          created_at INTEGER NOT NULL,
          settled_at INTEGER
        )
      `)
      .run();
    await db
      .prepare(
        "CREATE INDEX IF NOT EXISTS idx_ai_credit_resv_user_status ON ai_credit_reservations(user_id, status, created_at)"
      )
      .run()
      .catch(() => {});
    ensuredReservationDbs.add(db as object);
  } catch {
    // Non-bloquant
  }
}

/**
 * Montant conservateur pré-réservé selon la complexité de la tâche.
 * (Ajusté automatiquement au centième réel à la fin de l'exécution.)
 */
export function estimateHoldCredits(actionType: string, isAgentCreationTask: boolean): number {
  if (!isAgentCreationTask) return 0.15;
  const norm = String(actionType || "").toLowerCase().replace(/_/g, "-").trim();
  if (norm === "devoir-complet" || norm === "exercices-ecrits") return 0.85;
  if (
    norm === "resume" ||
    norm === "carte-mentale" ||
    norm === "carte-mentale-2" ||
    norm === "infographie" ||
    norm === "pdf"
  ) {
    return 0.55;
  }
  return 0.35; // QCM, QCM Test, Vrai/Faux, Flashcards
}

function round2(n: number): number {
  return Math.max(0, Math.round((Number(n) || 0) * 100) / 100);
}

/**
 * Rembourse automatiquement les réservations `held` orphelines expirées (> 12 min par défaut)
 * après un crash Worker ou une coupure réseau brutale.
 */
export async function reclaimExpiredHeldReservations(
  db: any,
  userId?: string,
  maxAgeMs = 12 * 60 * 1000
): Promise<{ reclaimedCount: number; reclaimedCredits: number }> {
  if (!db) return { reclaimedCount: 0, reclaimedCredits: 0 };
  await ensureCreditReservationTable(db);

  const cutoff = Date.now() - Math.max(1_000, maxAgeMs);
  let rows: any[] = [];
  try {
    const res = userId
      ? await db
          .prepare(
            `SELECT reservation_id, user_id, held_credits, held_from_gift, held_from_purchased
             FROM ai_credit_reservations
             WHERE user_id = ? AND status = 'held' AND created_at < ?
             ORDER BY created_at ASC
             LIMIT 20`
          )
          .bind(userId, cutoff)
          .all()
      : await db
          .prepare(
            `SELECT reservation_id, user_id, held_credits, held_from_gift, held_from_purchased
             FROM ai_credit_reservations
             WHERE status = 'held' AND created_at < ?
             ORDER BY created_at ASC
             LIMIT 25`
          )
          .bind(cutoff)
          .all();
    rows = Array.isArray(res?.results) ? res.results : [];
  } catch {
    return { reclaimedCount: 0, reclaimedCredits: 0 };
  }

  let reclaimedCount = 0;
  let reclaimedCredits = 0;
  const now = Date.now();

  for (const r of rows) {
    const resvId = String(r?.reservation_id || "");
    const uid = String(r?.user_id || "");
    if (!resvId || !uid) continue;

    const lockRes = await db
      .prepare(`
        UPDATE ai_credit_reservations
        SET status = 'refunded', actual_credits = 0, reason = 'expired_orphan_hold', settled_at = ?
        WHERE reservation_id = ? AND status = 'held'
      `)
      .bind(now, resvId)
      .run()
      .catch(() => null);

    if (Number(lockRes?.meta?.changes || 0) === 0) continue;

    const heldGift = round2(Number(r.held_from_gift || 0));
    const heldPaid = round2(Number(r.held_from_purchased || 0));
    await db
      .prepare(`
        UPDATE user_ai_credits
        SET
          gift_remaining = ROUND(${SQL_EFF_GIFT} + ?, 2),
          purchased_remaining = ROUND(${SQL_EFF_PAID} + ?, 2),
          credits_balance = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
          remaining_credits = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
          updated_at = datetime('now')
        WHERE user_id = ?
      `)
      .bind(heldGift, heldPaid, heldGift, heldPaid, heldGift, heldPaid, uid)
      .run()
      .catch(() => {});

    reclaimedCount++;
    reclaimedCredits = round2(reclaimedCredits + heldGift + heldPaid);
  }

  return { reclaimedCount, reclaimedCredits };
}

/**
 * Pré-réservation atomique SQL (avec gestion `gift_remaining IS NULL`,
 * récupération des holds orphelins expirés et 1 retry en cas de contention parallèle).
 */
export async function reserveCreditsAtomically(params: {
  db: any;
  userId: string;
  creationId?: string | null;
  actionType: string;
  isAgentCreationTask: boolean;
  purchasedOnly?: boolean;
}): Promise<ReserveCreditsResult> {
  const { db, userId, creationId = null, actionType, isAgentCreationTask, purchasedOnly = false } = params;
  if (!db || !userId || userId === "default-user") {
    return { ok: false, reason: "DB_UNAVAILABLE" };
  }

  await ensureCreditReservationTable(db);

  // Balayage paresseux (max 1x par minute par utilisateur) pour libérer tout hold orphelin > 12 min
  const lastSweep = lastOrphanSweepByUser.get(userId) || 0;
  if (Date.now() - lastSweep > 60_000) {
    lastOrphanSweepByUser.set(userId, Date.now());
    if (lastOrphanSweepByUser.size > 500) {
      const oldestKey = lastOrphanSweepByUser.keys().next().value;
      if (oldestKey) lastOrphanSweepByUser.delete(oldestKey);
    }
    await reclaimExpiredHeldReservations(db, userId).catch(() => {});
  }

  const targetHold = estimateHoldCredits(actionType, isAgentCreationTask);

  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await db
      .prepare(
        `SELECT credits_balance, remaining_credits, gift_remaining, purchased_remaining, is_blocked
         FROM user_ai_credits
         WHERE user_id = ?`
      )
      .bind(userId)
      .first()
      .catch(() => null);

    if (!row) {
      return { ok: false, reason: "DB_UNAVAILABLE" };
    }
    if (Number(row.is_blocked) === 1) {
      return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: 0 };
    }

    const paidAvail = round2(Math.max(0, Number(row.purchased_remaining || 0)));
    const rawTotal = round2(
      Math.max(
        Number(row.credits_balance !== undefined && row.credits_balance !== null ? row.credits_balance : 0) || 0,
        Number(row.remaining_credits !== undefined && row.remaining_credits !== null ? row.remaining_credits : 0) || 0
      )
    );
    const hasNullGift = row.gift_remaining === undefined || row.gift_remaining === null;
    const storedGift = hasNullGift ? 0 : round2(Math.max(0, Number(row.gift_remaining) || 0));
    const giftAvail = hasNullGift
      ? round2(Math.max(0, rawTotal - paidAvail))
      : round2(Math.max(storedGift, Math.max(0, rawTotal - paidAvail)));
    const totalAvail = round2(Math.max(rawTotal, giftAvail + paidAvail));

    const eligibleAvail = purchasedOnly ? paidAvail : round2(giftAvail + paidAvail);
    if (eligibleAvail < 0.01) {
      return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: totalAvail };
    }

    // Auto-réparation atomique si gift_remaining était NULL ou désynchronisé par rapport à credits_balance
    if (hasNullGift || round2(storedGift + paidAvail) + 0.005 < totalAvail) {
      await db
        .prepare(`
          UPDATE user_ai_credits
          SET
            gift_remaining = ?,
            purchased_remaining = ?,
            credits_balance = ?,
            remaining_credits = ?,
            updated_at = datetime('now')
          WHERE user_id = ?
            AND COALESCE(is_blocked, 0) = 0
            AND (gift_remaining IS NULL OR ROUND(COALESCE(gift_remaining, 0), 2) = ?)
            AND ROUND(COALESCE(purchased_remaining, 0), 2) = ?
        `)
        .bind(giftAvail, paidAvail, totalAvail, totalAvail, userId, storedGift, paidAvail)
        .run()
        .catch(() => null);
    }

    const actualHold = round2(Math.min(targetHold, eligibleAvail));
    if (actualHold < 0.01) {
      return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: totalAvail };
    }

    let holdFromGift = 0;
    let holdFromPurchased = 0;
    if (purchasedOnly) {
      holdFromPurchased = actualHold;
    } else if (giftAvail >= actualHold) {
      holdFromGift = actualHold;
    } else {
      holdFromGift = giftAvail;
      holdFromPurchased = round2(actualHold - giftAvail);
    }

    // UPDATE SQL atomique avec fallback SQL `gift_remaining IS NULL` (zéro échec sur comptes anciens)
    const upd = await db
      .prepare(`
        UPDATE user_ai_credits
        SET
          gift_remaining = ROUND(MAX(0, ${SQL_EFF_GIFT} - ?), 2),
          purchased_remaining = ROUND(MAX(0, ${SQL_EFF_PAID} - ?), 2),
          credits_balance = ROUND(MAX(0, ${SQL_EFF_GIFT} - ? + ${SQL_EFF_PAID} - ?), 2),
          remaining_credits = ROUND(MAX(0, ${SQL_EFF_GIFT} - ? + ${SQL_EFF_PAID} - ?), 2),
          updated_at = datetime('now')
        WHERE user_id = ?
          AND COALESCE(is_blocked, 0) = 0
          AND ROUND(${SQL_EFF_GIFT}, 2) >= ?
          AND ROUND(${SQL_EFF_PAID}, 2) >= ?
      `)
      .bind(
        holdFromGift,
        holdFromPurchased,
        holdFromGift,
        holdFromPurchased,
        holdFromGift,
        holdFromPurchased,
        userId,
        holdFromGift,
        holdFromPurchased
      )
      .run()
      .catch(() => null);

    const changes = Number(upd?.meta?.changes || 0);
    if (changes > 0) {
      const reservationId = `resv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const ins = await db
        .prepare(`
          INSERT INTO ai_credit_reservations (
            reservation_id, user_id, creation_id, action_type, held_credits, held_from_gift, held_from_purchased, status, created_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, 'held', ?)
        `)
        .bind(
          reservationId,
          userId,
          creationId,
          actionType,
          actualHold,
          holdFromGift,
          holdFromPurchased,
          Date.now()
        )
        .run()
        .catch(() => null);

      if (!ins) {
        // Si l'insertion du ticket de réservation échoue, restituer immédiatement les crédits retenus
        await db
          .prepare(`
            UPDATE user_ai_credits
            SET
              gift_remaining = ROUND(${SQL_EFF_GIFT} + ?, 2),
              purchased_remaining = ROUND(${SQL_EFF_PAID} + ?, 2),
              credits_balance = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
              remaining_credits = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
              updated_at = datetime('now')
            WHERE user_id = ?
          `)
          .bind(holdFromGift, holdFromPurchased, holdFromGift, holdFromPurchased, holdFromGift, holdFromPurchased, userId)
          .run()
          .catch(() => {});
        return { ok: false, reason: "DB_UNAVAILABLE" };
      }

      return {
        ok: true,
        remainingBalance: round2(totalAvail - actualHold),
        reservation: {
          reservationId,
          userId,
          creationId,
          actionType,
          heldCredits: actualHold,
          heldFromGift: holdFromGift,
          heldFromPurchased: holdFromPurchased,
          purchasedOnly,
          settled: false,
        },
      };
    }
  }

  return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: 0 };
}

/**
 * Règlement final exact après succès : ajuste la différence par delta SQL atomique
 * (sans lecture-réécriture périmée sous concurrence) et journalise dans `ai_usage_logs`
 * via `db.batch([...])`.
 */
export async function settleCreditReservation(params: {
  db: any;
  reservation: CreditReservation;
  actualCredits: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  actionType: string;
  modelLabel: string;
}): Promise<SettleCreditsResult> {
  const { db, reservation, totalTokens, promptTokens, completionTokens, actionType, modelLabel } = params;
  const actualCredits = round2(Math.max(0.01, params.actualCredits));

  if (!db || !reservation || reservation.settled) {
    return {
      settled: false,
      remainingCredits: 0,
      giftRemaining: 0,
      purchasedRemaining: 0,
      actualCredits,
    };
  }

  // Verrou d'idempotence SQL : une réservation ne peut être réglée qu'une seule fois
  const lockRes = await db
    .prepare(`
      UPDATE ai_credit_reservations
      SET status = 'captured', actual_credits = ?, settled_at = ?
      WHERE reservation_id = ? AND status = 'held'
    `)
    .bind(actualCredits, Date.now(), reservation.reservationId)
    .run()
    .catch(() => null);

  if (Number(lockRes?.meta?.changes || 0) === 0) {
    reservation.settled = true;
    return {
      settled: false,
      remainingCredits: 0,
      giftRemaining: 0,
      purchasedRemaining: 0,
      actualCredits,
    };
  }
  reservation.settled = true;

  const delta = Math.round((actualCredits - reservation.heldCredits) * 100) / 100;
  let balanceStmt: any;

  if (delta < 0) {
    // Coût réel INFÉRIEUR à la pré-réservation -> remboursement immédiat du trop-perçu (priorité au crédit acheté)
    const refundTotal = round2(Math.abs(delta));
    const refundPaid = round2(Math.min(refundTotal, reservation.heldFromPurchased));
    const refundGift = round2(Math.min(round2(refundTotal - refundPaid), reservation.heldFromGift));

    balanceStmt = db
      .prepare(`
        UPDATE user_ai_credits
        SET
          gift_remaining = ROUND(${SQL_EFF_GIFT} + ?, 2),
          purchased_remaining = ROUND(${SQL_EFF_PAID} + ?, 2),
          credits_balance = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
          remaining_credits = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
          total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
          total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
          last_usage_at = datetime('now'),
          updated_at = datetime('now')
        WHERE user_id = ?
      `)
      .bind(
        refundGift,
        refundPaid,
        refundGift,
        refundPaid,
        refundGift,
        refundPaid,
        totalTokens,
        actualCredits,
        reservation.userId
      );
  } else if (delta > 0) {
    // Coût réel SUPÉRIEUR à la pré-réservation -> delta SQL 100 % atomique (zéro race condition)
    if (reservation.purchasedOnly) {
      balanceStmt = db
        .prepare(`
          UPDATE user_ai_credits
          SET
            purchased_remaining = ROUND(MAX(0, ${SQL_EFF_PAID} - ?), 2),
            credits_balance = ROUND(${SQL_EFF_GIFT} + MAX(0, ${SQL_EFF_PAID} - ?), 2),
            remaining_credits = ROUND(${SQL_EFF_GIFT} + MAX(0, ${SQL_EFF_PAID} - ?), 2),
            total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
            total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
            last_usage_at = datetime('now'),
            updated_at = datetime('now')
          WHERE user_id = ?
        `)
        .bind(delta, delta, delta, totalTokens, actualCredits, reservation.userId);
    } else {
      // Déduit d'abord de gift_remaining, puis le surplus de purchased_remaining en une seule instruction SQL atomique
      balanceStmt = db
        .prepare(`
          UPDATE user_ai_credits
          SET
            gift_remaining = ROUND(MAX(0, ${SQL_EFF_GIFT} - ?), 2),
            purchased_remaining = ROUND(MAX(0, ${SQL_EFF_PAID} - MAX(0, ? - ${SQL_EFF_GIFT})), 2),
            credits_balance = ROUND(MAX(0, ${SQL_EFF_GIFT} + ${SQL_EFF_PAID} - ?), 2),
            remaining_credits = ROUND(MAX(0, ${SQL_EFF_GIFT} + ${SQL_EFF_PAID} - ?), 2),
            total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
            total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
            last_usage_at = datetime('now'),
            updated_at = datetime('now')
          WHERE user_id = ?
        `)
        .bind(delta, delta, delta, delta, totalTokens, actualCredits, reservation.userId);
    }
  } else {
    balanceStmt = db
      .prepare(`
        UPDATE user_ai_credits
        SET
          total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
          total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
          last_usage_at = datetime('now'),
          updated_at = datetime('now')
        WHERE user_id = ?
      `)
      .bind(totalTokens, actualCredits, reservation.userId);
  }

  const readAfterStmt = db
    .prepare(`SELECT credits_balance, gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ?`)
    .bind(reservation.userId);

  let afterRow: any = null;
  if (typeof db.batch === "function") {
    try {
      const batchRes = await db.batch([balanceStmt, readAfterStmt]);
      afterRow = batchRes?.[1]?.results?.[0] || null;
    } catch {
      await balanceStmt.run().catch(() => {});
      afterRow = await readAfterStmt.first().catch(() => null);
    }
  } else {
    await balanceStmt.run().catch(() => {});
    afterRow = await readAfterStmt.first().catch(() => null);
  }

  const remainingCredits = round2(Number(afterRow?.credits_balance || 0));
  const giftRemaining = round2(Number(afterRow?.gift_remaining || 0));
  const purchasedRemaining = round2(Number(afterRow?.purchased_remaining || 0));

  const logId = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  await db
    .prepare(`
      INSERT INTO ai_usage_logs (
        id, user_id, action_type, prompt_tokens, completion_tokens, total_tokens, credits_deducted, balance_after, model_used, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `)
    .bind(
      logId,
      reservation.userId,
      actionType,
      Math.max(1, promptTokens),
      Math.max(1, completionTokens),
      Math.max(1, totalTokens),
      actualCredits,
      remainingCredits,
      modelLabel
    )
    .run()
    .catch(() => {});

  return {
    settled: true,
    remainingCredits,
    giftRemaining,
    purchasedRemaining,
    actualCredits,
  };
}

/**
 * Remboursement automatique 100 % idempotent si la génération échoue, est annulée ou renvoie un repli saturé.
 * Supporte à la fois la signature positionnelle `(db, reservation, reason)` et l'objet `{ db, reservation, reason }`.
 */
export async function refundCreditReservation(
  dbOrParams:
    | any
    | { db: any; reservation: CreditReservation | null | undefined; reason?: string },
  reservationArg?: CreditReservation | null | undefined,
  reasonArg = "generation_failed"
): Promise<boolean> {
  const isObjCall =
    dbOrParams &&
    typeof dbOrParams === "object" &&
    "reservation" in dbOrParams &&
    "db" in dbOrParams &&
    typeof dbOrParams.prepare !== "function";

  const db = isObjCall ? dbOrParams.db : dbOrParams;
  const reservation = isObjCall ? dbOrParams.reservation : reservationArg;
  const reason = isObjCall ? (dbOrParams.reason || "generation_failed") : reasonArg;

  if (!db || !reservation || reservation.settled) return false;

  const lockRes = await db
    .prepare(`
      UPDATE ai_credit_reservations
      SET status = 'refunded', actual_credits = 0, reason = ?, settled_at = ?
      WHERE reservation_id = ? AND status = 'held'
    `)
    .bind(String(reason || "generation_failed").slice(0, 120), Date.now(), reservation.reservationId)
    .run()
    .catch(() => null);

  if (Number(lockRes?.meta?.changes || 0) === 0) {
    reservation.settled = true;
    return false;
  }
  reservation.settled = true;

  await db
    .prepare(`
      UPDATE user_ai_credits
      SET
        gift_remaining = ROUND(${SQL_EFF_GIFT} + ?, 2),
        purchased_remaining = ROUND(${SQL_EFF_PAID} + ?, 2),
        credits_balance = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
        remaining_credits = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
        updated_at = datetime('now')
      WHERE user_id = ?
    `)
    .bind(
      reservation.heldFromGift,
      reservation.heldFromPurchased,
      reservation.heldFromGift,
      reservation.heldFromPurchased,
      reservation.heldFromGift,
      reservation.heldFromPurchased,
      reservation.userId
    )
    .run()
    .catch(() => {});

  return true;
}

/**
 * Rembourse atomiquement toute réservation encore en état `held` pour un `creationId` + `userId` précis
 * (utilisé notamment lorsque `/api/ai/creation-status` détecte une génération interrompue / stale > 180s).
 */
export async function refundHeldReservationByCreationId(
  db: any,
  userId: string,
  creationId: string,
  reason = "stale_generation_timeout"
): Promise<{ refunded: boolean; refundedCredits: number }> {
  if (!db || !userId || !creationId) return { refunded: false, refundedCredits: 0 };
  await ensureCreditReservationTable(db);

  const row: any = await db
    .prepare(
      `SELECT reservation_id, held_credits, held_from_gift, held_from_purchased
       FROM ai_credit_reservations
       WHERE creation_id = ? AND user_id = ? AND status = 'held'
       LIMIT 1`
    )
    .bind(creationId, userId)
    .first()
    .catch(() => null);

  if (!row?.reservation_id) return { refunded: false, refundedCredits: 0 };

  const lockRes = await db
    .prepare(
      `UPDATE ai_credit_reservations
       SET status = 'refunded', actual_credits = 0, reason = ?, settled_at = ?
       WHERE reservation_id = ? AND user_id = ? AND status = 'held'`
    )
    .bind(String(reason || "stale_generation_timeout").slice(0, 120), Date.now(), row.reservation_id, userId)
    .run()
    .catch(() => null);

  if (Number(lockRes?.meta?.changes || 0) === 0) {
    return { refunded: false, refundedCredits: 0 };
  }

  const heldGift = round2(Number(row.held_from_gift || 0));
  const heldPaid = round2(Number(row.held_from_purchased || 0));
  await db
    .prepare(
      `UPDATE user_ai_credits
       SET
         gift_remaining = ROUND(${SQL_EFF_GIFT} + ?, 2),
         purchased_remaining = ROUND(${SQL_EFF_PAID} + ?, 2),
         credits_balance = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
         remaining_credits = ROUND(${SQL_EFF_GIFT} + ? + ${SQL_EFF_PAID} + ?, 2),
         updated_at = datetime('now')
       WHERE user_id = ?`
    )
    .bind(heldGift, heldPaid, heldGift, heldPaid, heldGift, heldPaid, userId)
    .run()
    .catch(() => {});

  return { refunded: true, refundedCredits: round2(heldGift + heldPaid) };
}
