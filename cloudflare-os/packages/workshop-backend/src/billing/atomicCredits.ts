/**
 * ============================================================================
 * STUDYCLOUD - RÉSERVATION ATOMIQUE DE CRÉDITS IA (PRE-HOLD -> CAPTURE / REFUND)
 * ============================================================================
 * Phase 1 (Sécurité Financière & Rentabilité Cloud) :
 *  - Empêche les soldes négatifs et les courses critiques lorsque 3 créations
 *    sont lancées en parallèle sur le même compte.
 *  - Étape 1 (Avant appel IA) : `reserveCreditsAtomically` bloque atomiquement
 *    en SQL conditionnel un montant estimatif (plafonné au solde disponible).
 *  - Étape 2 (Succès IA) : `settleCreditReservation` ajuste exactement au coût
 *    réel en jetons (rembourse le trop-perçu ou complète l'écart sans jamais
 *    passer sous 0) et journalise dans `ai_usage_logs`.
 *  - Étape 3 (Échec / Saturation / Annulation) : `refundCreditReservation`
 *    restitue 100 % des crédits réservés de manière idempotente.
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

let _reservationTableReady = false;

export async function ensureCreditReservationTable(db: any): Promise<void> {
  if (!db || _reservationTableReady) return;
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
    _reservationTableReady = true;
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
 * Pré-réservation atomique SQL (avec 1 tentative de relecture en cas de contention parallèle).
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

    const paidAvail = round2(Number(row.purchased_remaining || 0));
    const totalAvail = round2(
      Number(row.credits_balance !== undefined && row.credits_balance !== null ? row.credits_balance : row.remaining_credits || 0)
    );
    const giftAvail = round2(
      row.gift_remaining !== undefined && row.gift_remaining !== null
        ? Number(row.gift_remaining)
        : Math.max(0, totalAvail - paidAvail)
    );

    const eligibleAvail = purchasedOnly ? paidAvail : round2(giftAvail + paidAvail);
    if (eligibleAvail < 0.01) {
      return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: totalAvail };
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

    // UPDATE SQL atomique avec conditions strictes (zéro course critique si 3 créations arrivent au même ms !)
    const upd = await db
      .prepare(`
        UPDATE user_ai_credits
        SET
          gift_remaining = ROUND(MAX(0, COALESCE(gift_remaining, 0) - ?), 2),
          purchased_remaining = ROUND(MAX(0, COALESCE(purchased_remaining, 0) - ?), 2),
          credits_balance = ROUND(MAX(0, COALESCE(gift_remaining, 0) - ? + COALESCE(purchased_remaining, 0) - ?), 2),
          remaining_credits = ROUND(MAX(0, COALESCE(gift_remaining, 0) - ? + COALESCE(purchased_remaining, 0) - ?), 2),
          updated_at = datetime('now')
        WHERE user_id = ?
          AND COALESCE(is_blocked, 0) = 0
          AND ROUND(COALESCE(gift_remaining, 0), 2) >= ?
          AND ROUND(COALESCE(purchased_remaining, 0), 2) >= ?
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
      await db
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
        .catch(() => {});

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
 * Règlement final exact après succès : ajuste la différence (rembourse le trop-perçu ou déduit le surplus),
 * met à jour les compteurs totaux atomiquement et insère la ligne d'audit dans `ai_usage_logs`.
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

  if (delta < 0) {
    // Coût réel INFÉRIEUR à la pré-réservation -> remboursement immédiat du trop-perçu (priorité au crédit acheté !)
    const refundTotal = round2(Math.abs(delta));
    const refundPaid = round2(Math.min(refundTotal, reservation.heldFromPurchased));
    const refundGift = round2(Math.min(round2(refundTotal - refundPaid), reservation.heldFromGift));

    await db
      .prepare(`
        UPDATE user_ai_credits
        SET
          gift_remaining = ROUND(COALESCE(gift_remaining, 0) + ?, 2),
          purchased_remaining = ROUND(COALESCE(purchased_remaining, 0) + ?, 2),
          credits_balance = ROUND(COALESCE(gift_remaining, 0) + ? + COALESCE(purchased_remaining, 0) + ?, 2),
          remaining_credits = ROUND(COALESCE(gift_remaining, 0) + ? + COALESCE(purchased_remaining, 0) + ?, 2),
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
      )
      .run()
      .catch(() => {});
  } else if (delta > 0) {
    // Coût réel SUPÉRIEUR à la pré-réservation -> prélever l'écart sur le solde courant (plafonné à 0)
    const freshRow = await db
      .prepare(`SELECT gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ?`)
      .bind(reservation.userId)
      .first()
      .catch(() => null);

    const curGift = round2(Number(freshRow?.gift_remaining || 0));
    const curPaid = round2(Number(freshRow?.purchased_remaining || 0));
    let extraGift = 0;
    let extraPaid = 0;
    if (reservation.purchasedOnly) {
      extraPaid = round2(Math.min(delta, curPaid));
    } else if (curGift >= delta) {
      extraGift = delta;
    } else {
      extraGift = curGift;
      extraPaid = round2(Math.min(round2(delta - curGift), curPaid));
    }
    const effectiveConsumed = round2(reservation.heldCredits + extraGift + extraPaid);

    await db
      .prepare(`
        UPDATE user_ai_credits
        SET
          gift_remaining = ROUND(MAX(0, COALESCE(gift_remaining, 0) - ?), 2),
          purchased_remaining = ROUND(MAX(0, COALESCE(purchased_remaining, 0) - ?), 2),
          credits_balance = ROUND(MAX(0, COALESCE(gift_remaining, 0) - ? + COALESCE(purchased_remaining, 0) - ?), 2),
          remaining_credits = ROUND(MAX(0, COALESCE(gift_remaining, 0) - ? + COALESCE(purchased_remaining, 0) - ?), 2),
          total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
          total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
          last_usage_at = datetime('now'),
          updated_at = datetime('now')
        WHERE user_id = ?
      `)
      .bind(
        extraGift,
        extraPaid,
        extraGift,
        extraPaid,
        extraGift,
        extraPaid,
        totalTokens,
        effectiveConsumed,
        reservation.userId
      )
      .run()
      .catch(() => {});
  } else {
    // Coût réel == pré-réservation : incrémenter uniquement les totaux consommés
    await db
      .prepare(`
        UPDATE user_ai_credits
        SET
          total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
          total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
          last_usage_at = datetime('now'),
          updated_at = datetime('now')
        WHERE user_id = ?
      `)
      .bind(totalTokens, actualCredits, reservation.userId)
      .run()
      .catch(() => {});
  }

  const afterRow = await db
    .prepare(`SELECT credits_balance, gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ?`)
    .bind(reservation.userId)
    .first()
    .catch(() => null);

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
 */
export async function refundCreditReservation(
  db: any,
  reservation: CreditReservation | null | undefined,
  reason = "generation_failed"
): Promise<boolean> {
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
        gift_remaining = ROUND(COALESCE(gift_remaining, 0) + ?, 2),
        purchased_remaining = ROUND(COALESCE(purchased_remaining, 0) + ?, 2),
        credits_balance = ROUND(COALESCE(gift_remaining, 0) + ? + COALESCE(purchased_remaining, 0) + ?, 2),
        remaining_credits = ROUND(COALESCE(gift_remaining, 0) + ? + COALESCE(purchased_remaining, 0) + ?, 2),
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
