/**
 * Facturation atomique des Crédits IA StudyCloud (pré-réservation -> règlement exact -> remboursement)
 * Synchronisée sur les tables D1 partagées `user_ai_credits`, `ai_credit_reservations`, `ai_usage_logs`.
 */

export interface CreditReservation {
  reservationId: string;
  userId: string;
  projectId: string | null;
  actionType: string;
  heldCredits: number;
  heldFromGift: number;
  heldFromPurchased: number;
  settled: boolean;
}

export interface ReserveResult {
  ok: boolean;
  reservation?: CreditReservation;
  remainingBalance?: number;
  reason?: "INSUFFICIENT_CREDITS" | "DB_UNAVAILABLE";
}

export interface SettleResult {
  settled: boolean;
  remainingCredits: number;
  giftRemaining: number;
  purchasedRemaining: number;
  actualCredits: number;
}

let _resvTableReady = false;
const _lastReconcileByUser = new Map<string, number>();

function round2(n: number): number {
  return Math.max(0, Math.round((Number(n) || 0) * 100) / 100);
}

/**
 * Rembourse automatiquement les réservations `held` orphelines (> 12 min sans job actif)
 * laissées par un crash ou redémarrage brutal du Worker Cloudflare.
 * Verrouillage atomique `WHERE status = 'held'` : impossible de rembourser deux fois.
 */
export async function reconcileExpiredCreditReservations(
  db: D1Database,
  userId: string,
  options?: { maxAgeMs?: number; activeJobWindowMs?: number; force?: boolean; projectId?: string }
): Promise<{ refundedCount: number; refundedCredits: number }> {
  if (!db || !userId || userId === "default-user") {
    return { refundedCount: 0, refundedCredits: 0 };
  }
  const nowMs = Date.now();
  const force = Boolean(options?.force);
  const scopeProjectId = options?.projectId ? String(options.projectId).trim() : "";
  const lastRun = _lastReconcileByUser.get(userId) || 0;
  if (!force && nowMs - lastRun < 60_000) {
    return { refundedCount: 0, refundedCredits: 0 };
  }
  _lastReconcileByUser.set(userId, nowMs);
  if (_lastReconcileByUser.size > 500) {
    const firstKey = _lastReconcileByUser.keys().next().value;
    if (firstKey) _lastReconcileByUser.delete(firstKey);
  }

  await ensureReservationTable(db);
  // En mode crash alarm (`force: true` + `projectId` précis), autoriser le remboursement immédiat (>= 1s)
  const minWindow = force && scopeProjectId ? 1_000 : 60_000;
  const maxAgeMs = Math.max(minWindow, Number(options?.maxAgeMs ?? 12 * 60_000));
  const activeJobWindowMs = Math.max(minWindow, Number(options?.activeJobWindowMs ?? 8 * 60_000));
  const expiredBeforeMs = nowMs - maxAgeMs;
  const activeJobCutoffIso = new Date(nowMs - activeJobWindowMs).toISOString();

  let staleRows: any[] = [];
  try {
    const stmt = scopeProjectId
      ? db
          .prepare(`
            SELECT reservation_id, creation_id, held_credits, held_from_gift, held_from_purchased
            FROM ai_credit_reservations
            WHERE user_id = ?
              AND creation_id = ?
              AND action_type = 'dkd_studio_agent'
              AND status = 'held'
              AND created_at < ?
            ORDER BY created_at ASC
            LIMIT 20
          `)
          .bind(userId, scopeProjectId, expiredBeforeMs)
      : db
          .prepare(`
            SELECT reservation_id, creation_id, held_credits, held_from_gift, held_from_purchased
            FROM ai_credit_reservations
            WHERE user_id = ?
              AND action_type = 'dkd_studio_agent'
              AND status = 'held'
              AND created_at < ?
            ORDER BY created_at ASC
            LIMIT 20
          `)
          .bind(userId, expiredBeforeMs);
    const res = await stmt.all();
    staleRows = Array.isArray(res?.results) ? res.results : [];
  } catch {
    return { refundedCount: 0, refundedCredits: 0 };
  }

  if (staleRows.length === 0) {
    return { refundedCount: 0, refundedCredits: 0 };
  }

  let refundedCount = 0;
  let refundedCredits = 0;

  for (const row of staleRows) {
    const reservationId = String(row.reservation_id || "");
    const projectId = row.creation_id ? String(row.creation_id) : null;
    if (!reservationId) continue;

    // Vérifier qu'aucun job n'est encore activement en cours sur ce projet
    if (projectId) {
      const activeJob: any = await db
        .prepare(`
          SELECT id FROM dkd_studio_agent_jobs
          WHERE project_id = ? AND user_id = ? AND status = 'running' AND updated_at > ?
          LIMIT 1
        `)
        .bind(projectId, userId, activeJobCutoffIso)
        .first()
        .catch(() => null);
      if (activeJob?.id) {
        continue;
      }
    }

    const lockRes: any = await db
      .prepare(`
        UPDATE ai_credit_reservations
        SET status = 'refunded', actual_credits = 0, reason = 'orphan_expired_auto_refund', settled_at = ?
        WHERE reservation_id = ? AND status = 'held'
      `)
      .bind(nowMs, reservationId)
      .run()
      .catch(() => null);

    if (Number(lockRes?.meta?.changes || 0) === 0) continue;

    const refundGift = round2(Number(row.held_from_gift || 0));
    const refundPaid = round2(Number(row.held_from_purchased || 0));
    const refundTotal = round2(refundGift + refundPaid || Number(row.held_credits || 0));
    const effGift = refundGift + refundPaid > 0 ? refundGift : refundTotal;
    const effPaid = refundGift + refundPaid > 0 ? refundPaid : 0;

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
      .bind(effGift, effPaid, effGift, effPaid, effGift, effPaid, userId)
      .run()
      .catch(() => {});

    refundedCount++;
    refundedCredits = round2(refundedCredits + effGift + effPaid);
  }

  return { refundedCount, refundedCredits };
}

async function ensureReservationTable(db: D1Database): Promise<void> {
  if (_resvTableReady) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_credit_reservations (
          reservation_id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          creation_id TEXT,
          action_type TEXT DEFAULT 'dkd_studio_agent',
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
    _resvTableReady = true;
  } catch {
    // Non-bloquant
  }
}

export async function getUserCreditsSnapshot(db: D1Database, userId: string) {
  await reconcileExpiredCreditReservations(db, userId).catch(() => {});
  const [creditRow, cfgRow]: any[] = await Promise.all([
    db
      .prepare(
        "SELECT credits_balance, remaining_credits, gift_remaining, purchased_remaining, total_credits_consumed, is_blocked FROM user_ai_credits WHERE user_id = ? LIMIT 1"
      )
      .bind(userId)
      .first()
      .catch(() => null),
    db
      .prepare(
        "SELECT tokens_per_credit FROM ai_billing_config WHERE id IN ('default', 'global') ORDER BY CASE id WHEN 'default' THEN 0 ELSE 1 END LIMIT 1"
      )
      .first()
      .catch(() => null),
  ]);
  const rawBalance = round2(
    Math.max(
      Number(creditRow?.credits_balance ?? 0) || 0,
      Number(creditRow?.remaining_credits ?? 0) || 0
    )
  );
  const purchased = round2(Math.max(0, Number(creditRow?.purchased_remaining ?? 0) || 0));
  const gift =
    creditRow?.gift_remaining != null
      ? round2(Math.max(0, Number(creditRow.gift_remaining) || 0))
      : round2(Math.max(0, rawBalance - purchased));
  const balance = round2(Math.max(rawBalance, gift + purchased));
  return {
    balance,
    giftRemaining: gift,
    purchasedRemaining: purchased,
    totalConsumed: round2(Number(creditRow?.total_credits_consumed || 0)),
    tokensPerCredit: Math.max(100, Number(cfgRow?.tokens_per_credit || 1000)),
    isBlocked: Number(creditRow?.is_blocked || 0) === 1,
  };
}

export async function reserveCreditsAtomically(params: {
  db: D1Database;
  userId: string;
  projectId?: string | null;
  targetHold?: number;
  minRequiredBalance?: number;
}): Promise<ReserveResult> {
  const { db, userId, projectId = null, targetHold = 1.2, minRequiredBalance = 0.25 } = params;
  if (!db || !userId || userId === "default-user") {
    return { ok: false, reason: "DB_UNAVAILABLE" };
  }
  await ensureReservationTable(db);
  await reconcileExpiredCreditReservations(db, userId, { force: true }).catch(() => {});

  const safeMinRequired = round2(Math.max(0.05, Number(minRequiredBalance) || 0.25));

  for (let attempt = 0; attempt < 2; attempt++) {
    const row: any = await db
      .prepare(
        "SELECT credits_balance, remaining_credits, gift_remaining, purchased_remaining, is_blocked FROM user_ai_credits WHERE user_id = ?"
      )
      .bind(userId)
      .first()
      .catch(() => null);

    if (!row) return { ok: false, reason: "DB_UNAVAILABLE" };
    if (Number(row.is_blocked) === 1) {
      return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: 0 };
    }

    const paidAvail = round2(Math.max(0, Number(row.purchased_remaining || 0)));
    const rawTotal = round2(
      Math.max(
        Number(row.credits_balance ?? 0) || 0,
        Number(row.remaining_credits ?? 0) || 0
      )
    );
    const hasNullGift = row.gift_remaining == null;
    const storedGift = hasNullGift ? 0 : round2(Math.max(0, Number(row.gift_remaining) || 0));
    const giftAvail = hasNullGift
      ? round2(Math.max(0, rawTotal - paidAvail))
      : round2(Math.max(storedGift, rawTotal - paidAvail));
    const totalAvail = round2(Math.max(rawTotal, giftAvail + paidAvail));
    const eligibleAvail = round2(giftAvail + paidAvail);
    if (eligibleAvail < safeMinRequired) {
      return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: totalAvail };
    }

    // Auto-réparation atomique si gift_remaining était NULL ou désynchronisé par rapport à credits_balance/remaining_credits
    // (sinon WHERE COALESCE(gift_remaining, 0) >= holdFromGift échouerait à tort et renverrait INSUFFICIENT_CREDITS)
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
          WHERE user_id = ? AND COALESCE(is_blocked, 0) = 0
        `)
        .bind(giftAvail, paidAvail, totalAvail, totalAvail, userId)
        .run()
        .catch(() => null);
    }

    const actualHold = round2(Math.min(targetHold, eligibleAvail));
    const holdFromGift = giftAvail >= actualHold ? actualHold : giftAvail;
    const holdFromPurchased = giftAvail >= actualHold ? 0 : round2(actualHold - giftAvail);

    const upd: any = await db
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

    if (Number(upd?.meta?.changes || 0) > 0) {
      const reservationId = `studio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const ins = await db
        .prepare(`
          INSERT INTO ai_credit_reservations (
            reservation_id, user_id, creation_id, action_type, held_credits, held_from_gift, held_from_purchased, status, created_at
          ) VALUES (?, ?, ?, 'dkd_studio_agent', ?, ?, ?, 'held', ?)
        `)
        .bind(reservationId, userId, projectId, actualHold, holdFromGift, holdFromPurchased, Date.now())
        .run()
        .catch(() => null);

      if (!ins) {
        // Rollback atomique immédiat si l'enregistrement de la réservation échoue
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
          .bind(holdFromGift, holdFromPurchased, holdFromGift, holdFromPurchased, holdFromGift, holdFromPurchased, userId)
          .run()
          .catch(() => {});
        return { ok: false, reason: "DB_UNAVAILABLE", remainingBalance: totalAvail };
      }

      return {
        ok: true,
        remainingBalance: round2(totalAvail - actualHold),
        reservation: {
          reservationId,
          userId,
          projectId,
          actionType: "dkd_studio_agent",
          heldCredits: actualHold,
          heldFromGift: holdFromGift,
          heldFromPurchased: holdFromPurchased,
          settled: false,
        },
      };
    }
  }

  return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: 0 };
}

export async function settleCreditReservation(params: {
  db: D1Database;
  reservation: CreditReservation;
  actualCredits: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  modelLabel: string;
}): Promise<SettleResult> {
  const { db, reservation, totalTokens, promptTokens, completionTokens, modelLabel } = params;
  const actualCredits = round2(Math.max(0.01, params.actualCredits));

  if (!db || !reservation || reservation.settled) {
    return { settled: false, remainingCredits: 0, giftRemaining: 0, purchasedRemaining: 0, actualCredits };
  }

  const lockRes: any = await db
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
    return { settled: false, remainingCredits: 0, giftRemaining: 0, purchasedRemaining: 0, actualCredits };
  }
  reservation.settled = true;

  const delta = Math.round((actualCredits - reservation.heldCredits) * 100) / 100;
  let effectiveConsumed = actualCredits;

  if (delta < 0) {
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
    // Débit atomique optimiste (2 essais) avec garde WHERE >= extraGift/extraPaid pour empêcher tout découvert concurrent
    let extraApplied = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const freshRow: any = await db
        .prepare("SELECT gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ?")
        .bind(reservation.userId)
        .first()
        .catch(() => null);
      const curGift = round2(Number(freshRow?.gift_remaining || 0));
      const curPaid = round2(Number(freshRow?.purchased_remaining || 0));
      const extraGift = curGift >= delta ? delta : curGift;
      const extraPaid = curGift >= delta ? 0 : round2(Math.min(round2(delta - curGift), curPaid));
      effectiveConsumed = round2(reservation.heldCredits + extraGift + extraPaid);

      const debitRes: any = await db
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
            AND ROUND(COALESCE(gift_remaining, 0), 2) >= ?
            AND ROUND(COALESCE(purchased_remaining, 0), 2) >= ?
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
          reservation.userId,
          extraGift,
          extraPaid
        )
        .run()
        .catch(() => null);

      if (Number(debitRes?.meta?.changes || 0) > 0) {
        extraApplied = true;
        break;
      }
    }
    if (!extraApplied) {
      effectiveConsumed = reservation.heldCredits;
    }
  } else {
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

  await db
    .prepare(`
      INSERT INTO ai_usage_logs (
        id, user_id, model_id, prompt_tokens, completion_tokens, total_tokens, credits_cost, action_type, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'dkd_studio_agent', datetime('now'))
    `)
    .bind(
      `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      reservation.userId,
      modelLabel,
      promptTokens,
      completionTokens,
      totalTokens,
      effectiveConsumed
    )
    .run()
    .catch(() => {});

  const after = await getUserCreditsSnapshot(db, reservation.userId);
  return {
    settled: true,
    remainingCredits: after.balance,
    giftRemaining: after.giftRemaining,
    purchasedRemaining: after.purchasedRemaining,
    actualCredits: effectiveConsumed,
  };
}

export async function refundCreditReservation(params: {
  db: D1Database;
  reservation: CreditReservation;
  reason: string;
}): Promise<void> {
  const { db, reservation, reason } = params;
  if (!db || !reservation || reservation.settled) return;

  const lockRes: any = await db
    .prepare(`
      UPDATE ai_credit_reservations
      SET status = 'refunded', actual_credits = 0, reason = ?, settled_at = ?
      WHERE reservation_id = ? AND status = 'held'
    `)
    .bind(String(reason || "error").slice(0, 120), Date.now(), reservation.reservationId)
    .run()
    .catch(() => null);

  reservation.settled = true;
  if (Number(lockRes?.meta?.changes || 0) === 0) return;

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
}
