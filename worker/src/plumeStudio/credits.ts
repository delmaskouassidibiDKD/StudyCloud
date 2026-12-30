/**
 * ============================================================================
 * PLUME STUDIO — FACTURATION ATOMIQUE DES CRÉDITS IA STUDYCLOUD
 * ============================================================================
 * Utilise strictement les tables de production StudyCloud (`user_ai_credits`,
 * `ai_billing_config`, `openrouter_global_config`, `ai_usage_logs`) sans
 * dépendance croisée vers Axio HR et sans double journalisation.
 */

export interface PlumeResolvedAiModel {
  id: string;
  model_id: string;
  source: 'robot_rouge' | 'openrouter' | string;
  provider: string;
  name: string;
  nickname: string;
  technical_name?: string;
  is_default: number;
  billing_mode: string;
  tokens_per_credit: number;
  min_credits_per_call: number;
  fixed_credits_per_call: number;
  input_token_weight: number;
  output_token_weight: number;
  provider_input_price_per_1m: number;
  provider_output_price_per_1m: number;
  cost_margin_multiplier: number;
  supports_power_levels?: boolean;
  direct_file_mode?: boolean;
  paid_credits_only?: boolean;
  _apiUrl: string;
  _apiToken: string;
}

export async function ensureAndGetPlumeAiCredits(db: any, userId: string): Promise<number> {
  if (!db || !userId) return 0;
  let welcomeCredits = 50;
  let dailyFreeCredits = 0;
  let isDailyActive = false;
  const todayStr = new Date().toISOString().slice(0, 10);

  try {
    const cfg: any = await db
      .prepare("SELECT welcome_credits, daily_free_credits, is_daily_renewal_active FROM ai_billing_config WHERE id = 'default' LIMIT 1")
      .first()
      .catch(() => null);
    if (cfg?.welcome_credits !== undefined) welcomeCredits = Math.max(0, Number(cfg.welcome_credits) || 0);
    if (cfg?.daily_free_credits !== undefined) dailyFreeCredits = Math.max(0, Number(cfg.daily_free_credits) || 0);
    isDailyActive = Number(cfg?.is_daily_renewal_active) === 1 && dailyFreeCredits > 0;
  } catch {}

  try {
    await db
      .prepare(
        `INSERT OR IGNORE INTO user_ai_credits (
          user_id, credits_balance, total_credits_purchased, total_tokens_consumed, total_credits_consumed,
          plan_tier, remaining_credits, total_credits, used_credits,
          gift_remaining, gift_initial, gift_type, purchased_remaining, last_daily_grant_date
        ) VALUES (?, ?, 0, 0, 0, 'free', ?, ?, 0, ?, ?, 'welcome', 0.0, ?)`
      )
      .bind(userId, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, todayStr)
      .run()
      .catch(() => {});

    if (isDailyActive) {
      await db
        .prepare(
          `UPDATE user_ai_credits
           SET
             gift_remaining = ?,
             gift_initial = ?,
             gift_type = 'daily',
             credits_balance = ROUND(? + MAX(0, COALESCE(purchased_remaining, 0)), 2),
             remaining_credits = ROUND(? + MAX(0, COALESCE(purchased_remaining, 0)), 2),
             last_daily_grant_date = ?,
             updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?
             AND COALESCE(last_daily_grant_date, '') != ?
             AND (COALESCE(gift_remaining, 0) <= 0 OR gift_type = 'daily')`
        )
        .bind(dailyFreeCredits, dailyFreeCredits, dailyFreeCredits, dailyFreeCredits, todayStr, userId, todayStr)
        .run()
        .catch(() => {});
    }

    const row: any = await db
      .prepare('SELECT credits_balance, gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first();
    if (!row) return 0;
    if (row.credits_balance !== null && row.credits_balance !== undefined) {
      return Math.max(0, Number(row.credits_balance) || 0);
    }
    return Math.max(0, (Number(row.gift_remaining) || 0) + (Number(row.purchased_remaining) || 0));
  } catch {
    return 0;
  }
}

export async function getPlumeAiCreditsBreakdown(
  db: any,
  userId: string
): Promise<{ creditsBalance: number; purchasedRemaining: number; giftRemaining: number }> {
  const total = await ensureAndGetPlumeAiCredits(db, userId);
  if (!db || !userId) return { creditsBalance: 0, purchasedRemaining: 0, giftRemaining: 0 };
  try {
    const row: any = await db
      .prepare('SELECT credits_balance, gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first();
    const purchased = Math.max(0, Number(row?.purchased_remaining || 0));
    const gift = Math.max(0, Number(row?.gift_remaining || 0));
    const bal =
      row?.credits_balance !== null && row?.credits_balance !== undefined
        ? Math.max(0, Number(row.credits_balance) || 0)
        : Math.max(total, purchased + gift);
    return { creditsBalance: bal, purchasedRemaining: purchased, giftRemaining: gift };
  } catch {
    return { creditsBalance: total, purchasedRemaining: 0, giftRemaining: total };
  }
}

export async function deductPlumeAiCreditsAtomic(
  db: any,
  userId: string,
  model: PlumeResolvedAiModel,
  action: string,
  promptTokens: number,
  completionTokens: number
): Promise<{ creditsDeducted: number; creditsRemaining: number | null }> {
  const totalTokens = Math.max(1, promptTokens + completionTokens);
  let usdToFcfa = 610;
  let fcfaPerCredit = 10;
  let welcomeCredits = 50;
  try {
    const [cfg, orCfg]: any[] = await Promise.all([
      db.prepare("SELECT welcome_credits FROM ai_billing_config WHERE id = 'default' LIMIT 1").first().catch(() => null),
      db.prepare("SELECT usd_to_fcfa_rate, fcfa_per_credit_value FROM openrouter_global_config WHERE id = 'default' LIMIT 1").first().catch(() => null),
    ]);
    if (cfg?.welcome_credits !== undefined) welcomeCredits = Number(cfg.welcome_credits) || 50;
    if (Number(orCfg?.usd_to_fcfa_rate) >= 1) usdToFcfa = Number(orCfg.usd_to_fcfa_rate);
    if (Number(orCfg?.fcfa_per_credit_value) > 0) fcfaPerCredit = Number(orCfg.fcfa_per_credit_value);
  } catch {}

  let computed = totalTokens / Math.max(1, model.tokens_per_credit || 1000);
  if (model.billing_mode === 'fixed_per_call') {
    computed = Math.max(model.min_credits_per_call, model.fixed_credits_per_call || model.min_credits_per_call);
  } else if (
    model.billing_mode === 'cost_multiplier' &&
    (model.provider_input_price_per_1m > 0 || model.provider_output_price_per_1m > 0)
  ) {
    const providerUsd =
      (promptTokens / 1_000_000) * model.provider_input_price_per_1m +
      (completionTokens / 1_000_000) * model.provider_output_price_per_1m;
    const creditUsd = fcfaPerCredit / usdToFcfa;
    computed = Math.max(model.min_credits_per_call, (providerUsd * (model.cost_margin_multiplier || 3)) / creditUsd);
  } else if (model.billing_mode === 'weighted_tokens') {
    computed = Math.max(
      model.min_credits_per_call,
      (promptTokens * model.input_token_weight + completionTokens * model.output_token_weight) / Math.max(1, model.tokens_per_credit)
    );
  } else {
    computed = Math.max(model.min_credits_per_call, totalTokens / Math.max(1, model.tokens_per_credit));
  }
  const creditsDeducted = Math.max(0.01, Math.min(50, +(Number.isFinite(computed) ? computed : 0.01).toFixed(2)));
  const todayStr = new Date().toISOString().slice(0, 10);

  try {
    await db
      .prepare(
        `INSERT OR IGNORE INTO user_ai_credits (
          user_id, credits_balance, total_credits_purchased, total_tokens_consumed, total_credits_consumed,
          plan_tier, remaining_credits, total_credits, used_credits,
          gift_remaining, gift_initial, gift_type, purchased_remaining, last_daily_grant_date
        ) VALUES (?, ?, 0, 0, 0, 'free', ?, ?, 0, ?, ?, 'welcome', 0.0, ?)`
      )
      .bind(userId, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, todayStr)
      .run()
      .catch(() => {});

    const paidOnlyDeduction = Boolean(model.paid_credits_only);
    const updated: any = paidOnlyDeduction
      ? await db
          .prepare(
            `UPDATE user_ai_credits
             SET
               purchased_remaining = MAX(0, ROUND(MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)),
               credits_balance = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, ROUND(MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)), 2)),
               remaining_credits = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, ROUND(MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)), 2)),
               total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
               total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
               last_usage_at = CURRENT_TIMESTAMP,
               updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?
             RETURNING credits_balance`
          )
          .bind(creditsDeducted, creditsDeducted, creditsDeducted, totalTokens, creditsDeducted, userId)
          .first()
          .catch(() => null)
      : await db
          .prepare(
            `UPDATE user_ai_credits
             SET
               gift_remaining = CASE
                 WHEN MAX(0, COALESCE(gift_remaining, 0)) >= ? THEN ROUND(MAX(0, COALESCE(gift_remaining, 0)) - ?, 2)
                 ELSE 0
               END,
               purchased_remaining = CASE
                 WHEN MAX(0, COALESCE(gift_remaining, 0)) >= ? THEN MAX(0, COALESCE(purchased_remaining, 0))
                 ELSE MAX(0, ROUND(MAX(0, COALESCE(purchased_remaining, 0)) - (? - MAX(0, COALESCE(gift_remaining, 0))), 2))
               END,
               credits_balance = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)),
               remaining_credits = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)),
               total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
               total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
               last_usage_at = CURRENT_TIMESTAMP,
               updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?
             RETURNING credits_balance`
          )
          .bind(
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            totalTokens,
            creditsDeducted,
            userId
          )
          .first()
          .catch(() => null);

    const remainingAfter =
      updated?.credits_balance !== undefined ? Number(updated.credits_balance) : await ensureAndGetPlumeAiCredits(db, userId);

    try {
      const logId = `plume_use_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await db
        .prepare(
          `INSERT INTO ai_usage_logs (id, user_id, action_type, prompt_tokens, completion_tokens, total_tokens, credits_deducted, balance_after, model_used, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
        )
        .bind(logId, userId, `plume_${action}`, promptTokens, completionTokens, totalTokens, creditsDeducted, remainingAfter, model.model_id)
        .run();
    } catch {}

    return { creditsDeducted, creditsRemaining: remainingAfter };
  } catch {
    return { creditsDeducted: 0, creditsRemaining: null };
  }
}
