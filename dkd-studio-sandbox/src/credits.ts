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
  purchasedOnly?: boolean;
  settled: boolean;
}

export interface ReserveResult {
  ok: boolean;
  reservation?: CreditReservation;
  remainingBalance?: number;
  reason?: "INSUFFICIENT_CREDITS" | "PURCHASED_CREDITS_REQUIRED" | "DB_UNAVAILABLE";
}

export interface SettleResult {
  settled: boolean;
  remainingCredits: number;
  giftRemaining: number;
  purchasedRemaining: number;
  actualCredits: number;
}

export interface ModelBillingRule {
  modelId: string;
  appId: string;
  enabled: boolean;
  paidCreditsOnly: boolean;
  billingMode: "fixed_per_call" | "sum_tokens" | "weighted_tokens" | "cost_multiplier";
  fixedCreditsPerCall: number;
  tokensPerCredit: number;
  minCreditsPerCall: number;
  inputWeight: number;
  outputWeight: number;
  providerInputPricePer1m: number;
  providerOutputPricePer1m: number;
  costMarginMultiplier: number;
  usdToFcfaRate: number;
  fcfaPerCreditValue: number;
}

let _resvTableReady = false;
const _lastReconcileByUser = new Map<string, number>();

function round2(n: number): number {
  return Math.max(0, Math.round((Number(n) || 0) * 100) / 100);
}

/**
 * Résout dynamiquement la règle de consommation en crédits d'un modèle pour une application donnée
 * depuis D1 (`ai_app_model_assignments` prioritaire -> `robot_rouge_models` / `openrouter_models_config` -> `ai_billing_config` -> défaut sûr).
 * Respecte aussi la désactivation explicite d'un modèle dans le Tableau de Bord ("Applications IA").
 */
export async function resolveModelBillingRule(
  db: D1Database | undefined,
  params: {
    appId: string;
    modelId: string;
    fallbackAppId?: string;
    fallbackAppIds?: string[];
    defaultBillingMode?: "fixed_per_call" | "sum_tokens" | "weighted_tokens" | "cost_multiplier";
    defaultFixedCredits?: number;
    defaultTokensPerCredit?: number;
    defaultMinCredits?: number;
  }
): Promise<ModelBillingRule> {
  const {
    appId,
    modelId,
    fallbackAppId,
    fallbackAppIds,
    defaultBillingMode = "fixed_per_call",
    defaultFixedCredits = 0.5,
    defaultTokensPerCredit = 1000,
    defaultMinCredits = 0.05,
  } = params;

  const baseRule: ModelBillingRule = {
    modelId,
    appId,
    enabled: true,
    paidCreditsOnly: false,
    billingMode: defaultBillingMode,
    fixedCreditsPerCall: round2(defaultFixedCredits),
    tokensPerCredit: Math.max(100, Math.round(defaultTokensPerCredit)),
    minCreditsPerCall: round2(Math.max(0.01, defaultMinCredits)),
    inputWeight: 1.0,
    outputWeight: 1.0,
    providerInputPricePer1m: 0,
    providerOutputPricePer1m: 0,
    costMarginMultiplier: 3.0,
    usdToFcfaRate: 610,
    fcfaPerCreditValue: 10,
  };

  if (!db || typeof db.prepare !== "function") {
    return baseRule;
  }

  const candidateApps = Array.from(
    new Set([appId, ...(Array.isArray(fallbackAppIds) ? fallbackAppIds : []), ...(fallbackAppId ? [fallbackAppId] : [])].filter(Boolean))
  );

  try {
    const [assignRows, modelRow, orModelRow, globalCfg, orGlobalCfg]: any[] = await Promise.all([
      Promise.all(
        candidateApps.map((candAppId) =>
          db
            .prepare(
              `SELECT is_enabled, paid_credits_only, custom_billing_mode, custom_tokens_per_credit, custom_min_credits, custom_fixed_credits
               FROM ai_app_model_assignments
               WHERE app_id = ? AND model_id = ?
               LIMIT 1`
            )
            .bind(candAppId, modelId)
            .first()
            .catch(() => null)
        )
      ),
      db
        .prepare(
          `SELECT is_active, billing_mode, tokens_per_credit, min_credits_per_call, fixed_credits_per_call, input_token_weight, output_token_weight, provider_input_price_per_1m, provider_output_price_per_1m
           FROM robot_rouge_models
           WHERE model_id = ? OR id = ?
           LIMIT 1`
        )
        .bind(modelId, modelId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT is_enabled AS is_active, billing_mode, tokens_per_credit, min_credits_per_call, fixed_credits_per_call, input_token_weight, output_token_weight, provider_input_price_per_1m, provider_output_price_per_1m, cost_margin_multiplier
           FROM openrouter_models_config
           WHERE model_id = ?
           LIMIT 1`
        )
        .bind(modelId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT tokens_per_credit, min_deduction_credit
           FROM ai_billing_config
           WHERE id IN ('default', 'global')
           ORDER BY CASE id WHEN 'default' THEN 0 ELSE 1 END
           LIMIT 1`
        )
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT usd_to_fcfa_rate, fcfa_per_credit_value
           FROM openrouter_global_config
           WHERE id = 'default'
           LIMIT 1`
        )
        .first()
        .catch(() => null),
    ]);

    const effectiveAssign = (Array.isArray(assignRows) ? assignRows.find(Boolean) : null) || null;
    const effectiveModel = modelRow || orModelRow || null;

    if (effectiveModel && Number(effectiveModel.is_active) === 0) {
      baseRule.enabled = false;
    }
    if (effectiveAssign && Number(effectiveAssign.is_enabled) === 0) {
      baseRule.enabled = false;
    }

    if (globalCfg && Number(globalCfg.tokens_per_credit) >= 1) {
      baseRule.tokensPerCredit = Math.round(Number(globalCfg.tokens_per_credit));
    }
    if (orGlobalCfg) {
      if (Number(orGlobalCfg.usd_to_fcfa_rate) >= 1) baseRule.usdToFcfaRate = Number(orGlobalCfg.usd_to_fcfa_rate);
      if (Number(orGlobalCfg.fcfa_per_credit_value) > 0) baseRule.fcfaPerCreditValue = Number(orGlobalCfg.fcfa_per_credit_value);
    }

    if (effectiveModel) {
      const mMode = String(effectiveModel.billing_mode || "").trim();
      if (mMode === "fixed_per_call" || mMode === "sum_tokens" || mMode === "weighted_tokens" || mMode === "cost_multiplier") {
        baseRule.billingMode = mMode;
      }
      if (Number(effectiveModel.tokens_per_credit) >= 1) {
        baseRule.tokensPerCredit = Math.round(Number(effectiveModel.tokens_per_credit));
      }
      if (Number(effectiveModel.min_credits_per_call) > 0) {
        baseRule.minCreditsPerCall = round2(Number(effectiveModel.min_credits_per_call));
      }
      if (Number(effectiveModel.fixed_credits_per_call) > 0) {
        baseRule.fixedCreditsPerCall = round2(Number(effectiveModel.fixed_credits_per_call));
      }
      if (Number(effectiveModel.input_token_weight) > 0) {
        baseRule.inputWeight = Number(effectiveModel.input_token_weight);
      }
      if (Number(effectiveModel.output_token_weight) > 0) {
        baseRule.outputWeight = Number(effectiveModel.output_token_weight);
      }
      if (Number(effectiveModel.provider_input_price_per_1m) > 0) {
        baseRule.providerInputPricePer1m = Number(effectiveModel.provider_input_price_per_1m);
      }
      if (Number(effectiveModel.provider_output_price_per_1m) > 0) {
        baseRule.providerOutputPricePer1m = Number(effectiveModel.provider_output_price_per_1m);
      }
      if (Number(effectiveModel.cost_margin_multiplier) > 0) {
        baseRule.costMarginMultiplier = Number(effectiveModel.cost_margin_multiplier);
      }
    }

    if (effectiveAssign) {
      if (effectiveAssign.paid_credits_only !== undefined && effectiveAssign.paid_credits_only !== null) {
        baseRule.paidCreditsOnly = Number(effectiveAssign.paid_credits_only || 0) === 1;
      }
      const aMode = String(effectiveAssign.custom_billing_mode || "").trim();
      if (aMode === "fixed_per_call" || aMode === "sum_tokens" || aMode === "weighted_tokens" || aMode === "cost_multiplier") {
        baseRule.billingMode = aMode;
      }
      if (Number(effectiveAssign.custom_tokens_per_credit) >= 1) {
        baseRule.tokensPerCredit = Math.round(Number(effectiveAssign.custom_tokens_per_credit));
      }
      if (Number(effectiveAssign.custom_min_credits) > 0) {
        baseRule.minCreditsPerCall = round2(Number(effectiveAssign.custom_min_credits));
      }
      if (Number(effectiveAssign.custom_fixed_credits) > 0) {
        baseRule.fixedCreditsPerCall = round2(Number(effectiveAssign.custom_fixed_credits));
      }
    }
  } catch {
    // Repli sur la règle par défaut sûre
  }

  return baseRule;
}

/**
 * Calcule le coût exact en crédits IA d'un appel selon la règle résolue du Tableau de Bord.
 */
export function computeCreditsFromRule(
  rule: ModelBillingRule,
  usage?: { promptTokens?: number; completionTokens?: number }
): number {
  const minFloor = round2(Math.max(0.01, Number(rule.minCreditsPerCall || 0.01)));
  if (rule.billingMode === "fixed_per_call") {
    const fixed = round2(Number(rule.fixedCreditsPerCall || 0));
    return round2(Math.max(minFloor, fixed > 0 ? fixed : minFloor));
  }
  const pTok = Math.max(0, Number(usage?.promptTokens || 0));
  const cTok = Math.max(0, Number(usage?.completionTokens || 0));
  const tpc = Math.max(1, Number(rule.tokensPerCredit || 1000));
  if (rule.billingMode === "cost_multiplier") {
    const inPrice = Math.max(0, Number(rule.providerInputPricePer1m || 0));
    const outPrice = Math.max(0, Number(rule.providerOutputPricePer1m || 0));
    const margin = Math.max(0.1, Number(rule.costMarginMultiplier || 3.0));
    const usdToFcfa = Math.max(1, Number(rule.usdToFcfaRate || 610));
    const fcfaPerCredit = Math.max(0.1, Number(rule.fcfaPerCreditValue || 10));
    if (inPrice > 0 || outPrice > 0) {
      const providerCostUsd = (pTok / 1_000_000) * inPrice + (cTok / 1_000_000) * outPrice;
      const creditValueUsd = fcfaPerCredit / usdToFcfa;
      return round2(Math.max(minFloor, (providerCostUsd * margin) / creditValueUsd));
    }
    const weighted = pTok * (rule.inputWeight || 1) + cTok * (rule.outputWeight || 1);
    return round2(Math.max(minFloor, weighted / tpc));
  }
  if (rule.billingMode === "weighted_tokens") {
    const weighted = pTok * (rule.inputWeight || 1) + cTok * (rule.outputWeight || 1);
    return round2(Math.max(minFloor, weighted / tpc));
  }
  return round2(Math.max(minFloor, (pTok + cTok) / tpc));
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

  const shortActionCutoffMs = nowMs - Math.min(maxAgeMs, 3 * 60_000);

  let staleRows: any[] = [];
  try {
    const stmt = scopeProjectId
      ? db
          .prepare(`
            SELECT reservation_id, creation_id, action_type, held_credits, held_from_gift, held_from_purchased
            FROM ai_credit_reservations
            WHERE user_id = ?
              AND creation_id = ?
              AND status = 'held'
              AND (
                (action_type = 'dkd_studio_agent' AND created_at < ?)
                OR (action_type != 'dkd_studio_agent' AND created_at < ?)
              )
            ORDER BY created_at ASC
            LIMIT 20
          `)
          .bind(userId, scopeProjectId, expiredBeforeMs, force ? expiredBeforeMs : shortActionCutoffMs)
      : db
          .prepare(`
            SELECT reservation_id, creation_id, action_type, held_credits, held_from_gift, held_from_purchased
            FROM ai_credit_reservations
            WHERE user_id = ?
              AND status = 'held'
              AND (
                (action_type = 'dkd_studio_agent' AND created_at < ?)
                OR (action_type != 'dkd_studio_agent' AND created_at < ?)
              )
            ORDER BY created_at ASC
            LIMIT 20
          `)
          .bind(userId, expiredBeforeMs, shortActionCutoffMs);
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
    const rowActionType = String(row.action_type || "");
    if (!reservationId) continue;

    // Vérifier qu'aucun job correspondant n'est encore activement en cours avant de rembourser
    if (projectId && rowActionType === "dkd_studio_agent") {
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
    } else if (projectId && (rowActionType === "creation_agent" || rowActionType === "study_creation")) {
      const activeRun: any = await db
        .prepare(`
          SELECT id FROM ai_creation_runs
          WHERE creation_id = ? AND user_id = ? AND status IN ('running', 'generating') AND updated_at > ?
          LIMIT 1
        `)
        .bind(projectId, userId, activeJobCutoffIso)
        .first()
        .catch(() => null);
      if (activeRun?.id) {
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
  actionType?: string;
  targetHold?: number;
  minRequiredBalance?: number;
  purchasedOnly?: boolean;
}): Promise<ReserveResult> {
  const {
    db,
    userId,
    projectId = null,
    actionType = "dkd_studio_agent",
    targetHold = 1.2,
    minRequiredBalance = 0.25,
    purchasedOnly = false,
  } = params;
  const safeActionType = String(actionType || "dkd_studio_agent").trim().slice(0, 64) || "dkd_studio_agent";
  if (!db || !userId || userId === "default-user") {
    return { ok: false, reason: "DB_UNAVAILABLE" };
  }
  await ensureReservationTable(db);
  await reconcileExpiredCreditReservations(db, userId, { force: true }).catch(() => {});

  // Vérifier le blocage d'abonnement IA / compte complet dans active_subscriptions
  const blockedSub: any = await db
    .prepare(
      "SELECT id FROM active_subscriptions WHERE user_id = ? AND status = 'blocked' AND (block_scope = 'full_account' OR product_type = 'ai') LIMIT 1"
    )
    .bind(userId)
    .first()
    .catch(() => null);
  if (blockedSub?.id) {
    return { ok: false, reason: "INSUFFICIENT_CREDITS", remainingBalance: 0 };
  }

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
    const eligibleAvail = purchasedOnly ? paidAvail : round2(giftAvail + paidAvail);
    if (eligibleAvail < safeMinRequired) {
      return {
        ok: false,
        reason: purchasedOnly ? "PURCHASED_CREDITS_REQUIRED" : "INSUFFICIENT_CREDITS",
        remainingBalance: purchasedOnly ? paidAvail : totalAvail,
      };
    }

    // Auto-réparation atomique protégée par verrou optimiste (évite d'écraser un débit concurrent)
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
    const holdFromGift = purchasedOnly ? 0 : (giftAvail >= actualHold ? actualHold : giftAvail);
    const holdFromPurchased = purchasedOnly
      ? actualHold
      : (giftAvail >= actualHold ? 0 : round2(actualHold - giftAvail));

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
      const reservationId = `${safeActionType.slice(0, 16)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const ins = await db
        .prepare(`
          INSERT INTO ai_credit_reservations (
            reservation_id, user_id, creation_id, action_type, held_credits, held_from_gift, held_from_purchased, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'held', ?)
        `)
        .bind(reservationId, userId, projectId, safeActionType, actualHold, holdFromGift, holdFromPurchased, Date.now())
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
          actionType: safeActionType,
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
      const isPurchasedOnly = Boolean(reservation.purchasedOnly);
      const extraGift = isPurchasedOnly ? 0 : (curGift >= delta ? delta : curGift);
      const extraPaid = isPurchasedOnly
        ? round2(Math.min(delta, curPaid))
        : (curGift >= delta ? 0 : round2(Math.min(round2(delta - curGift), curPaid)));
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

  const after = await getUserCreditsSnapshot(db, reservation.userId);

  await db
    .prepare(`
      INSERT INTO ai_usage_logs (
        id, user_id, action_type, prompt_tokens, completion_tokens, total_tokens, credits_deducted, balance_after, model_used, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `)
    .bind(
      `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      reservation.userId,
      reservation.actionType || "dkd_studio_agent",
      promptTokens,
      completionTokens,
      totalTokens,
      effectiveConsumed,
      after.balance,
      modelLabel
    )
    .run()
    .catch(() => {});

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
