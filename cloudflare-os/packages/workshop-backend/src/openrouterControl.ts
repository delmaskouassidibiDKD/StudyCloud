/**
 * ============================================================================
 * STUDYCLOUD - MOTEUR OPENROUTER MULTI-MODÈLES, GARDE-FOUS & FACTURATION D1
 * ============================================================================
 * - Utilise dynamiquement le secret Cloudflare configuré (défaut :
 *   `Studycloud_openrouteur_gemini_4_neon`) et préparé pour tout futur modèle.
 * - Supporte nativement texte, images haute précision, PDF et audio en 1 appel.
 * - Collecte les vrais tokens (entrée, sortie, cache, raisonnement) et le coût
 *   exact en USD retourné par OpenRouter (`usage.cost`).
 * - Applique des garde-fous stricts anti-explosion de facture (kill switch,
 *   plafonds USD jour/mois, quotas par utilisateur, auto-bascule Standard).
 * - Expose la télémétrie temps réel de la clé OpenRouter (/api/v1/auth/key).
 * ============================================================================
 */

import type { ChatCompletionRequester } from "./agent-loop/toolLoopCore.js";
import { OPTION_B_MODELS, sanitizeRetiredModelId } from "./ai-team/delmasRouter.js";

export const DEFAULT_OPENROUTER_SECRET_NAME = "Studycloud_openrouteur_gemini_4_neon";
export const DEFAULT_OPENROUTER_MODEL_ID = "google/gemini-4-neon";
export const DEFAULT_STANDARD_DELMAS_MODEL_ID = OPTION_B_MODELS.TUTOR_VISION;

export type OpenRouterReasoningEffort = "none" | "minimal" | "low" | "medium" | "high";
export type OpenRouterBillingMode = "weighted_tokens" | "sum_tokens" | "cost_multiplier" | "fixed_per_call";

export interface OpenRouterGlobalConfig {
  is_power_mode_enabled: number;
  active_power_model_id: string;
  standard_model_id: string;
  openrouter_api_key?: string;
  reasoning_effort: OpenRouterReasoningEffort;
  max_output_tokens: number;
  max_tool_steps: number;
  max_images_per_call: number;
  max_context_chars: number;
  enable_prompt_caching: number;
  enable_native_multimodal: number;
  enable_fast_tool_finish: number;
  daily_budget_usd: number;
  monthly_budget_usd: number;
  alert_threshold_pct: number;
  max_calls_per_user_per_day: number;
  max_cost_per_user_per_day_usd: number;
  min_user_credits_required: number;
  auto_fallback_to_standard: number;
  usd_to_fcfa_rate: number;
  fcfa_per_credit_value: number;
  updated_at?: string;
}

export interface OpenRouterModelConfig {
  model_id: string;
  display_name: string;
  nickname?: string;
  secret_env_name: string;
  api_token?: string;
  provider_input_price_per_1m: number;
  provider_output_price_per_1m: number;
  provider_cache_read_per_1m: number;
  billing_mode: OpenRouterBillingMode;
  tokens_per_credit: number;
  input_token_weight: number;
  output_token_weight: number;
  cost_margin_multiplier: number;
  min_credits_per_call: number;
  fixed_credits_per_call?: number;
  show_in_app?: number;
  is_enabled: number;
  supports_vision: number;
  supports_audio: number;
  supports_pdf: number;
  supports_tools: number;
  supports_reasoning: number;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface OpenRouterUsageAccumulator {
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd: number;
  costSource: "openrouter_live" | "estimated";
  generationIds: string[];
  callsCount: number;
}

export const DEFAULT_GLOBAL_CONFIG: OpenRouterGlobalConfig = {
  is_power_mode_enabled: 1,
  active_power_model_id: DEFAULT_OPENROUTER_MODEL_ID,
  standard_model_id: DEFAULT_STANDARD_DELMAS_MODEL_ID,
  reasoning_effort: "low",
  max_output_tokens: 4096,
  max_tool_steps: 3,
  max_images_per_call: 6,
  max_context_chars: 80000,
  enable_prompt_caching: 1,
  enable_native_multimodal: 1,
  enable_fast_tool_finish: 1,
  daily_budget_usd: 5.0,
  monthly_budget_usd: 50.0,
  alert_threshold_pct: 80,
  max_calls_per_user_per_day: 30,
  max_cost_per_user_per_day_usd: 0.5,
  min_user_credits_required: 0.5,
  auto_fallback_to_standard: 1,
  usd_to_fcfa_rate: 610.0,
  fcfa_per_credit_value: 6.25,
};

export const DEFAULT_GEMINI_4_NEON_MODEL: OpenRouterModelConfig = {
  model_id: DEFAULT_OPENROUTER_MODEL_ID,
  display_name: "Google Gemini 4 Neon",
  secret_env_name: DEFAULT_OPENROUTER_SECRET_NAME,
  provider_input_price_per_1m: 3.0,
  provider_output_price_per_1m: 15.0,
  provider_cache_read_per_1m: 0.15,
  billing_mode: "weighted_tokens",
  tokens_per_credit: 500,
  input_token_weight: 1.0,
  output_token_weight: 5.0,
  cost_margin_multiplier: 3.0,
  min_credits_per_call: 0.5,
  fixed_credits_per_call: 0.0,
  show_in_app: 0,
  is_enabled: 1,
  supports_vision: 1,
  supports_audio: 1,
  supports_pdf: 1,
  supports_tools: 1,
  supports_reasoning: 1,
  notes: "Modèle multimodal natif 1M contexte (texte, images, PDF, audio) — idéal pour le Mode Puissant Assistant Delmas.",
};

const ensuredOpenRouterDbs = new WeakSet<object>();

export async function ensureOpenRouterTables(db: any): Promise<void> {
  if (!db || ensuredOpenRouterDbs.has(db as object)) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS openrouter_global_config (
          id TEXT PRIMARY KEY DEFAULT 'default',
          is_power_mode_enabled INTEGER DEFAULT 1,
          active_power_model_id TEXT DEFAULT 'google/gemini-4-neon',
          standard_model_id TEXT DEFAULT '@cf/google/gemma-4-26b-a4b-it',
          reasoning_effort TEXT DEFAULT 'low',
          max_output_tokens INTEGER DEFAULT 4096,
          max_tool_steps INTEGER DEFAULT 3,
          max_images_per_call INTEGER DEFAULT 6,
          max_context_chars INTEGER DEFAULT 80000,
          enable_prompt_caching INTEGER DEFAULT 1,
          enable_native_multimodal INTEGER DEFAULT 1,
          enable_fast_tool_finish INTEGER DEFAULT 1,
          daily_budget_usd REAL DEFAULT 5.0,
          monthly_budget_usd REAL DEFAULT 50.0,
          alert_threshold_pct INTEGER DEFAULT 80,
          max_calls_per_user_per_day INTEGER DEFAULT 30,
          max_cost_per_user_per_day_usd REAL DEFAULT 0.50,
          min_user_credits_required REAL DEFAULT 0.5,
          auto_fallback_to_standard INTEGER DEFAULT 1,
          usd_to_fcfa_rate REAL DEFAULT 610.0,
          fcfa_per_credit_value REAL DEFAULT 10.0,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `)
      .run();

    await db
      .prepare(`
        INSERT OR IGNORE INTO openrouter_global_config (id) VALUES ('default')
      `)
      .run();

    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS openrouter_models_config (
          model_id TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          secret_env_name TEXT DEFAULT 'Studycloud_openrouteur_gemini_4_neon',
          provider_input_price_per_1m REAL DEFAULT 3.0,
          provider_output_price_per_1m REAL DEFAULT 15.0,
          provider_cache_read_per_1m REAL DEFAULT 0.15,
          billing_mode TEXT DEFAULT 'weighted_tokens',
          tokens_per_credit INTEGER DEFAULT 500,
          input_token_weight REAL DEFAULT 1.0,
          output_token_weight REAL DEFAULT 5.0,
          cost_margin_multiplier REAL DEFAULT 3.0,
          min_credits_per_call REAL DEFAULT 0.5,
          fixed_credits_per_call REAL DEFAULT 0.0,
          show_in_app INTEGER DEFAULT 0,
          is_enabled INTEGER DEFAULT 1,
          supports_vision INTEGER DEFAULT 1,
          supports_audio INTEGER DEFAULT 1,
          supports_pdf INTEGER DEFAULT 1,
          supports_tools INTEGER DEFAULT 1,
          supports_reasoning INTEGER DEFAULT 1,
          notes TEXT DEFAULT '',
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `)
      .run();

    await db.prepare("ALTER TABLE openrouter_global_config ADD COLUMN openrouter_api_key TEXT DEFAULT ''").run().catch(() => {});
    await db.prepare("ALTER TABLE openrouter_models_config ADD COLUMN show_in_app INTEGER DEFAULT 0").run().catch(() => {});
    await db.prepare("ALTER TABLE openrouter_models_config ADD COLUMN fixed_credits_per_call REAL DEFAULT 0.0").run().catch(() => {});
    await db.prepare("ALTER TABLE openrouter_models_config ADD COLUMN nickname TEXT DEFAULT ''").run().catch(() => {});
    await db.prepare("ALTER TABLE openrouter_models_config ADD COLUMN api_token TEXT DEFAULT ''").run().catch(() => {});

    await db
      .prepare(`
        INSERT OR IGNORE INTO openrouter_models_config (
          model_id, display_name, secret_env_name,
          provider_input_price_per_1m, provider_output_price_per_1m, provider_cache_read_per_1m,
          billing_mode, tokens_per_credit, input_token_weight, output_token_weight,
          cost_margin_multiplier, min_credits_per_call, is_enabled,
          supports_vision, supports_audio, supports_pdf, supports_tools, supports_reasoning, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 1, 1, 1, ?)
      `)
      .bind(
        DEFAULT_GEMINI_4_NEON_MODEL.model_id,
        DEFAULT_GEMINI_4_NEON_MODEL.display_name,
        DEFAULT_GEMINI_4_NEON_MODEL.secret_env_name,
        DEFAULT_GEMINI_4_NEON_MODEL.provider_input_price_per_1m,
        DEFAULT_GEMINI_4_NEON_MODEL.provider_output_price_per_1m,
        DEFAULT_GEMINI_4_NEON_MODEL.provider_cache_read_per_1m,
        DEFAULT_GEMINI_4_NEON_MODEL.billing_mode,
        DEFAULT_GEMINI_4_NEON_MODEL.tokens_per_credit,
        DEFAULT_GEMINI_4_NEON_MODEL.input_token_weight,
        DEFAULT_GEMINI_4_NEON_MODEL.output_token_weight,
        DEFAULT_GEMINI_4_NEON_MODEL.cost_margin_multiplier,
        DEFAULT_GEMINI_4_NEON_MODEL.min_credits_per_call,
        DEFAULT_GEMINI_4_NEON_MODEL.notes || ""
      )
      .run();

    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS openrouter_usage_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          conversation_id TEXT DEFAULT '',
          assistant_context TEXT DEFAULT 'teacher_gradebook',
          model_id TEXT NOT NULL,
          secret_env_name TEXT DEFAULT 'Studycloud_openrouteur_gemini_4_neon',
          reasoning_effort TEXT DEFAULT 'low',
          prompt_tokens INTEGER DEFAULT 0,
          completion_tokens INTEGER DEFAULT 0,
          cached_tokens INTEGER DEFAULT 0,
          reasoning_tokens INTEGER DEFAULT 0,
          total_tokens INTEGER DEFAULT 0,
          cost_usd REAL DEFAULT 0.0,
          cost_source TEXT DEFAULT 'openrouter_live',
          credits_deducted REAL DEFAULT 0.0,
          latency_ms INTEGER DEFAULT 0,
          tool_steps INTEGER DEFAULT 0,
          has_media INTEGER DEFAULT 0,
          status TEXT DEFAULT 'ok',
          error_detail TEXT DEFAULT '',
          prompt_preview TEXT DEFAULT '',
          openrouter_generation_id TEXT DEFAULT '',
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `)
      .run();

    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_or_logs_created ON openrouter_usage_logs(created_at)`)
      .run()
      .catch(() => {});
    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_or_logs_user_created ON openrouter_usage_logs(user_id, created_at)`)
      .run()
      .catch(() => {});

    ensuredOpenRouterDbs.add(db as object);
  } catch {
    // Non-blocking: retry on next call
  }
}

export async function getOpenRouterGlobalConfig(db: any): Promise<OpenRouterGlobalConfig> {
  if (!db) return { ...DEFAULT_GLOBAL_CONFIG };
  await ensureOpenRouterTables(db);
  try {
    const row: any = await db
      .prepare("SELECT * FROM openrouter_global_config WHERE id = 'default'")
      .first();
    if (!row) return { ...DEFAULT_GLOBAL_CONFIG };
    const effort = String(row.reasoning_effort || "low").toLowerCase();
    const validEffort: OpenRouterReasoningEffort =
      effort === "none" || effort === "minimal" || effort === "low" || effort === "medium" || effort === "high"
        ? effort
        : "low";
    return {
      is_power_mode_enabled: Number(row.is_power_mode_enabled ?? 1),
      active_power_model_id: String(row.active_power_model_id || DEFAULT_OPENROUTER_MODEL_ID).trim(),
      standard_model_id: sanitizeRetiredModelId(
        String(row.standard_model_id || DEFAULT_STANDARD_DELMAS_MODEL_ID).trim(),
        DEFAULT_STANDARD_DELMAS_MODEL_ID
      ),
      openrouter_api_key: String(row.openrouter_api_key || "").trim(),
      reasoning_effort: validEffort,
      max_output_tokens: Math.max(256, Math.min(32768, Number(row.max_output_tokens || 4096))),
      max_tool_steps: Math.max(1, Math.min(6, Number(row.max_tool_steps || 3))),
      max_images_per_call: Math.max(1, Math.min(12, Number(row.max_images_per_call || 6))),
      max_context_chars: Math.max(10000, Math.min(400000, Number(row.max_context_chars || 80000))),
      enable_prompt_caching: Number(row.enable_prompt_caching ?? 1),
      enable_native_multimodal: Number(row.enable_native_multimodal ?? 1),
      enable_fast_tool_finish: Number(row.enable_fast_tool_finish ?? 1),
      daily_budget_usd: Math.max(0, Number(row.daily_budget_usd ?? 5.0)),
      monthly_budget_usd: Math.max(0, Number(row.monthly_budget_usd ?? 50.0)),
      alert_threshold_pct: Math.max(10, Math.min(100, Number(row.alert_threshold_pct ?? 80))),
      max_calls_per_user_per_day: Math.max(0, Number(row.max_calls_per_user_per_day ?? 30)),
      max_cost_per_user_per_day_usd: Math.max(0, Number(row.max_cost_per_user_per_day_usd ?? 0.5)),
      min_user_credits_required: Math.max(0, Number(row.min_user_credits_required ?? 0.5)),
      auto_fallback_to_standard: Number(row.auto_fallback_to_standard ?? 1),
      usd_to_fcfa_rate: Math.max(1, Number(row.usd_to_fcfa_rate ?? 610.0)),
      fcfa_per_credit_value: Math.max(0.1, Number(row.fcfa_per_credit_value ?? 10.0)),
      updated_at: row.updated_at || undefined,
    };
  } catch {
    return { ...DEFAULT_GLOBAL_CONFIG };
  }
}

export async function getOpenRouterModelConfig(
  db: any,
  modelId?: string
): Promise<OpenRouterModelConfig> {
  const targetId = String(modelId || DEFAULT_OPENROUTER_MODEL_ID).trim();
  if (!db) {
    return { ...DEFAULT_GEMINI_4_NEON_MODEL, model_id: targetId };
  }
  await ensureOpenRouterTables(db);
  try {
    const row: any = await db
      .prepare("SELECT * FROM openrouter_models_config WHERE model_id = ?")
      .bind(targetId)
      .first();
    if (!row) {
      // FAIL-CLOSED : tout modèle OpenRouter non configuré explicitement en D1 est désactivé par défaut
      return {
        ...DEFAULT_GEMINI_4_NEON_MODEL,
        model_id: targetId,
        display_name: targetId,
        is_enabled: 0,
      };
    }
    const bm = String(row.billing_mode || "weighted_tokens");
    const validBillingMode: OpenRouterBillingMode =
      bm === "sum_tokens" || bm === "cost_multiplier" || bm === "fixed_per_call"
        ? bm
        : "weighted_tokens";
    return {
      model_id: String(row.model_id),
      display_name: String(row.display_name || row.model_id),
      nickname: String(row.nickname || "").trim(),
      secret_env_name: String(row.secret_env_name || DEFAULT_OPENROUTER_SECRET_NAME).trim(),
      api_token: String(row.api_token || "").trim(),
      provider_input_price_per_1m: Math.max(0, Number(row.provider_input_price_per_1m ?? 3.0)),
      provider_output_price_per_1m: Math.max(0, Number(row.provider_output_price_per_1m ?? 15.0)),
      provider_cache_read_per_1m: Math.max(0, Number(row.provider_cache_read_per_1m ?? 0.15)),
      billing_mode: validBillingMode,
      tokens_per_credit: Math.max(1, Number(row.tokens_per_credit || 500)),
      input_token_weight: Math.max(0, Number(row.input_token_weight ?? 1.0)),
      output_token_weight: Math.max(0, Number(row.output_token_weight ?? 5.0)),
      cost_margin_multiplier: Math.max(1, Number(row.cost_margin_multiplier ?? 3.0)),
      min_credits_per_call: Math.max(0, Number(row.min_credits_per_call ?? 0.5)),
      fixed_credits_per_call: Math.max(0, Number(row.fixed_credits_per_call ?? 0.0)),
      show_in_app: Number(row.show_in_app ?? 0),
      is_enabled: Number(row.is_enabled ?? 1),
      supports_vision: Number(row.supports_vision ?? 1),
      supports_audio: Number(row.supports_audio ?? 1),
      supports_pdf: Number(row.supports_pdf ?? 1),
      supports_tools: Number(row.supports_tools ?? 1),
      supports_reasoning: Number(row.supports_reasoning ?? 1),
      notes: String(row.notes || ""),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  } catch {
    return { ...DEFAULT_GEMINI_4_NEON_MODEL, model_id: targetId };
  }
}

export function resolveOpenRouterApiKey(
  env: Record<string, any>,
  preferredSecretName?: string,
  d1FallbackKeys?: Array<string | undefined>
): { apiKey: string; secretNameUsed: string } {
  const trimmedPref = String(preferredSecretName || "").trim();
  if (trimmedPref && /^sk-or-v1-/i.test(trimmedPref)) {
    return { apiKey: trimmedPref, secretNameUsed: "D1_OPENROUTER_KEY" };
  }
  const candidates = [
    preferredSecretName,
    DEFAULT_OPENROUTER_SECRET_NAME,
    "OPENROUTER_API_KEY",
    "OPENROUTER_KEY",
  ].filter((x): x is string => Boolean(x && typeof x === "string" && x.trim().length > 0));

  for (const name of candidates) {
    const val = env?.[name];
    if (typeof val === "string" && val.trim().length >= 12) {
      return { apiKey: val.trim(), secretNameUsed: name };
    }
  }
  if (Array.isArray(d1FallbackKeys)) {
    for (const k of d1FallbackKeys) {
      const clean = String(k || "").trim();
      if (clean.length >= 12) {
        return { apiKey: clean, secretNameUsed: "D1_OPENROUTER_KEY" };
      }
    }
  }
  return { apiKey: "", secretNameUsed: preferredSecretName || DEFAULT_OPENROUTER_SECRET_NAME };
}

export function listDetectedOpenRouterSecrets(env: Record<string, any>): string[] {
  if (!env || typeof env !== "object") return [];
  const names: string[] = [];
  for (const k of Object.keys(env)) {
    const val = env[k];
    if (
      typeof val === "string" &&
      val.trim().length >= 12 &&
      (/openrout/i.test(k) || /^sk-or-v1-/i.test(val.trim()))
    ) {
      names.push(k);
    }
  }
  return names;
}

export interface OpenRouterGuardrailCheck {
  allowed: boolean;
  blockCode?:
    | "power_mode_disabled"
    | "model_disabled"
    | "missing_api_key"
    | "insufficient_user_credits"
    | "purchased_credits_required"
    | "daily_budget_exceeded"
    | "monthly_budget_exceeded"
    | "user_daily_calls_exceeded"
    | "user_daily_cost_exceeded";
  reasonFr?: string;
  shouldFallbackToStandard: boolean;
  todayCostUsd: number;
  monthCostUsd: number;
  userTodayCalls: number;
  userTodayCostUsd: number;
  minPaidCreditsRequired?: number;
}

export async function checkOpenRouterGuardrails(params: {
  db: any;
  env: Record<string, any>;
  userId: string;
  userCreditsBalance: number;
  userPurchasedCredits: number;
  globalCfg: OpenRouterGlobalConfig;
  modelCfg: OpenRouterModelConfig;
  paidCreditsOnly?: boolean;
}): Promise<OpenRouterGuardrailCheck> {
  const { db, env, userId, userCreditsBalance, userPurchasedCredits, globalCfg, modelCfg } = params;
  const enforcePaidOnly = params.paidCreditsOnly !== undefined ? Boolean(params.paidCreditsOnly) : true;
  const fallback = globalCfg.auto_fallback_to_standard === 1;

  if (globalCfg.is_power_mode_enabled !== 1) {
    return {
      allowed: false,
      blockCode: "power_mode_disabled",
      reasonFr: "Le Mode Puissant est temporairement désactivé par l'administrateur.",
      shouldFallbackToStandard: fallback,
      todayCostUsd: 0,
      monthCostUsd: 0,
      userTodayCalls: 0,
      userTodayCostUsd: 0,
    };
  }

  if (modelCfg.is_enabled !== 1) {
    return {
      allowed: false,
      blockCode: "model_disabled",
      reasonFr: `Le modèle « ${modelCfg.display_name} » est actuellement désactivé.`,
      shouldFallbackToStandard: fallback,
      todayCostUsd: 0,
      monthCostUsd: 0,
      userTodayCalls: 0,
      userTodayCostUsd: 0,
    };
  }

  const paidBal = Math.max(0, Number(userPurchasedCredits || 0));
  const totalBal = Math.max(0, Number(userCreditsBalance || 0));
  const minRequired = Math.max(
    0.01,
    Number(globalCfg.min_user_credits_required || 0),
    Number(modelCfg.min_credits_per_call || 0.01)
  );
  if (enforcePaidOnly) {
    if (!userId || userId === "default-user" || paidBal <= 0 || paidBal < minRequired) {
      return {
        allowed: false,
        blockCode: "purchased_credits_required",
        reasonFr:
          "Vous n'avez pas de crédit acheté. Ce modèle IA est réservé aux crédits payants.",
        shouldFallbackToStandard: false,
        todayCostUsd: 0,
        monthCostUsd: 0,
        userTodayCalls: 0,
        userTodayCostUsd: 0,
        minPaidCreditsRequired: minRequired,
      };
    }
  } else if (userId && userId !== "default-user" && totalBal <= 0) {
    return {
      allowed: false,
      blockCode: "insufficient_user_credits",
      reasonFr: "Votre solde de crédits IA est épuisé. Rechargez vos crédits pour continuer.",
      shouldFallbackToStandard: false,
      todayCostUsd: 0,
      monthCostUsd: 0,
      userTodayCalls: 0,
      userTodayCostUsd: 0,
      minPaidCreditsRequired: minRequired,
    };
  }

  const { apiKey } = resolveOpenRouterApiKey(env, modelCfg.secret_env_name, [
    modelCfg.api_token,
    globalCfg.openrouter_api_key,
  ]);
  if (!apiKey) {
    return {
      allowed: false,
      blockCode: "missing_api_key",
      reasonFr: `Clé OpenRouter (${modelCfg.secret_env_name}) introuvable dans Cloudflare.`,
      shouldFallbackToStandard: fallback,
      todayCostUsd: 0,
      monthCostUsd: 0,
      userTodayCalls: 0,
      userTodayCostUsd: 0,
    };
  }

  let todayCostUsd = 0;
  let monthCostUsd = 0;
  let userTodayCalls = 0;
  let userTodayCostUsd = 0;

  if (db) {
    try {
      const spendRow: any = await db
        .prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN date(created_at) = date('now') AND status = 'ok' THEN cost_usd ELSE 0 END), 0) AS today_cost,
            COALESCE(SUM(CASE WHEN strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now') AND status = 'ok' THEN cost_usd ELSE 0 END), 0) AS month_cost
          FROM openrouter_usage_logs
        `)
        .first();
      todayCostUsd = Number(spendRow?.today_cost || 0);
      monthCostUsd = Number(spendRow?.month_cost || 0);

      if (userId && userId !== "default-user") {
        const userRow: any = await db
          .prepare(`
            SELECT
              COUNT(*) AS calls_today,
              COALESCE(SUM(cost_usd), 0) AS cost_today
            FROM openrouter_usage_logs
            WHERE user_id = ? AND date(created_at) = date('now') AND status = 'ok'
          `)
          .bind(userId)
          .first();
        userTodayCalls = Number(userRow?.calls_today || 0);
        userTodayCostUsd = Number(userRow?.cost_today || 0);
      }
    } catch {}
  }

  if (globalCfg.daily_budget_usd > 0 && todayCostUsd >= globalCfg.daily_budget_usd) {
    return {
      allowed: false,
      blockCode: "daily_budget_exceeded",
      reasonFr: "Le plafond journalier du Mode Puissant a été atteint — bascule automatique sur le Mode Standard.",
      shouldFallbackToStandard: fallback,
      todayCostUsd,
      monthCostUsd,
      userTodayCalls,
      userTodayCostUsd,
    };
  }

  if (globalCfg.monthly_budget_usd > 0 && monthCostUsd >= globalCfg.monthly_budget_usd) {
    return {
      allowed: false,
      blockCode: "monthly_budget_exceeded",
      reasonFr: "Le plafond mensuel du Mode Puissant a été atteint — bascule automatique sur le Mode Standard.",
      shouldFallbackToStandard: fallback,
      todayCostUsd,
      monthCostUsd,
      userTodayCalls,
      userTodayCostUsd,
    };
  }

  if (
    globalCfg.max_calls_per_user_per_day > 0 &&
    userTodayCalls >= globalCfg.max_calls_per_user_per_day
  ) {
    return {
      allowed: false,
      blockCode: "user_daily_calls_exceeded",
      reasonFr: `Limite quotidienne atteinte (${globalCfg.max_calls_per_user_per_day} requêtes Puissantes/jour) — bascule sur le Mode Standard.`,
      shouldFallbackToStandard: fallback,
      todayCostUsd,
      monthCostUsd,
      userTodayCalls,
      userTodayCostUsd,
    };
  }

  if (
    globalCfg.max_cost_per_user_per_day_usd > 0 &&
    userTodayCostUsd >= globalCfg.max_cost_per_user_per_day_usd
  ) {
    return {
      allowed: false,
      blockCode: "user_daily_cost_exceeded",
      reasonFr: "Plafond journalier personnel du Mode Puissant atteint — bascule sur le Mode Standard.",
      shouldFallbackToStandard: fallback,
      todayCostUsd,
      monthCostUsd,
      userTodayCalls,
      userTodayCostUsd,
    };
  }

  return {
    allowed: true,
    shouldFallbackToStandard: fallback,
    todayCostUsd,
    monthCostUsd,
    userTodayCalls,
    userTodayCostUsd,
  };
}

export function estimateOpenRouterCostUsd(
  modelCfg: OpenRouterModelConfig,
  promptTokens: number,
  completionTokens: number,
  cachedTokens = 0
): number {
  const safeCached = Math.max(0, Math.min(promptTokens, cachedTokens));
  const uncachedPrompt = Math.max(0, promptTokens - safeCached);
  const inputCost = (uncachedPrompt * modelCfg.provider_input_price_per_1m) / 1_000_000;
  const cacheCost = (safeCached * modelCfg.provider_cache_read_per_1m) / 1_000_000;
  const outputCost = (completionTokens * modelCfg.provider_output_price_per_1m) / 1_000_000;
  return Math.max(0, +(inputCost + cacheCost + outputCost).toFixed(6));
}

export function computeOpenRouterUserCredits(params: {
  modelCfg: OpenRouterModelConfig;
  globalCfg: OpenRouterGlobalConfig;
  usage: OpenRouterUsageAccumulator;
}): { creditsDeducted: number; effectiveTokens: number } {
  const { modelCfg, globalCfg, usage } = params;
  const promptT = Math.max(0, usage.promptTokens);
  const completionT = Math.max(0, usage.completionTokens);
  const cachedT = Math.max(0, Math.min(promptT, usage.cachedTokens));
  const uncachedPromptT = Math.max(0, promptT - cachedT);
  const totalT = Math.max(1, promptT + completionT);
  const minCredits = Math.max(0.01, modelCfg.min_credits_per_call);
  const tpc = Math.max(1, modelCfg.tokens_per_credit);

  if (modelCfg.billing_mode === "fixed_per_call") {
    const fixed = Math.max(0, Number(modelCfg.fixed_credits_per_call || 0));
    const finalFixed = fixed > 0 ? Math.max(minCredits, +fixed.toFixed(2)) : minCredits;
    return {
      creditsDeducted: finalFixed,
      effectiveTokens: totalT,
    };
  }

  if (modelCfg.billing_mode === "cost_multiplier") {
    const costFcfa = usage.costUsd * Math.max(1, globalCfg.usd_to_fcfa_rate);
    const targetRevenueFcfa = costFcfa * Math.max(1, modelCfg.cost_margin_multiplier);
    const creditsByCost = targetRevenueFcfa / Math.max(0.1, globalCfg.fcfa_per_credit_value);
    return {
      creditsDeducted: Math.max(minCredits, +creditsByCost.toFixed(2)),
      effectiveTokens: totalT,
    };
  }

  if (modelCfg.billing_mode === "sum_tokens") {
    const rawCredits = totalT / tpc;
    return {
      creditsDeducted: Math.max(minCredits, +rawCredits.toFixed(2)),
      effectiveTokens: totalT,
    };
  }

  // Défaut : 'weighted_tokens' (reflète le vrai ratio entrée vs sortie — ex: sortie x5 sur Gemini 4 Neon)
  const weightedTokens =
    uncachedPromptT * Math.max(0, modelCfg.input_token_weight) +
    cachedT * Math.max(0, modelCfg.input_token_weight * 0.1) +
    completionT * Math.max(0, modelCfg.output_token_weight);
  const rawCredits = weightedTokens / tpc;
  return {
    creditsDeducted: Math.max(minCredits, +rawCredits.toFixed(2)),
    effectiveTokens: Math.max(1, Math.round(weightedTokens)),
  };
}

function detectAudioFormat(mimeType?: string, fileName?: string): string {
  const m = String(mimeType || "").toLowerCase();
  const f = String(fileName || "").toLowerCase();
  if (m.includes("wav") || f.endsWith(".wav")) return "wav";
  if (m.includes("ogg") || m.includes("opus") || f.endsWith(".ogg") || f.endsWith(".opus")) return "ogg";
  if (m.includes("flac") || f.endsWith(".flac")) return "flac";
  if (m.includes("m4a") || m.includes("mp4") || m.includes("aac") || f.endsWith(".m4a") || f.endsWith(".aac")) return "m4a";
  return "mp3";
}

/**
 * Construit le contenu multimodal natif pour OpenRouter (texte + images haute résolution
 * + PDF natif + audio natif en un seul appel, sans passer par Llama Vision ni Whisper).
 */
export function buildOpenRouterMultimodalUserContent(params: {
  textContent: string;
  docName?: string;
  imageBase64?: string;
  mimeType?: string;
  documentImages?: Array<{ base64: string; mimeType?: string; name?: string }>;
  documentBase64?: string;
  documentMimeType?: string;
  audioBase64?: string;
  audioMimeType?: string;
  modelCfg: OpenRouterModelConfig;
  globalCfg: OpenRouterGlobalConfig;
}): string | Array<Record<string, any>> {
  const {
    textContent,
    docName,
    imageBase64,
    mimeType,
    documentImages = [],
    documentBase64,
    documentMimeType,
    audioBase64,
    audioMimeType,
    modelCfg,
    globalCfg,
  } = params;

  const parts: Array<Record<string, any>> = [{ type: "text", text: textContent }];
  let addedMediaCount = 0;
  const maxImages = Math.max(8, Math.min(12, globalCfg.max_images_per_call || 8));
  let imageAdded = 0;
  let pdfPageImagesAdded = 0;

  if (modelCfg.supports_vision === 1) {
    if (imageBase64 && imageBase64.length > 50 && imageAdded < maxImages) {
      const cleanB64 = imageBase64.includes("base64,") ? imageBase64.split("base64,")[1].trim() : imageBase64.trim();
      const imgMime = mimeType && mimeType.startsWith("image/") ? mimeType : "image/jpeg";
      parts.push({
        type: "image_url",
        image_url: { url: `data:${imgMime};base64,${cleanB64}` },
      });
      imageAdded++;
      addedMediaCount++;
    }

    for (const extraImg of documentImages) {
      if (imageAdded >= maxImages) break;
      if (!extraImg?.base64 || extraImg.base64.length <= 50) continue;
      const cleanB64 = extraImg.base64.includes("base64,")
        ? extraImg.base64.split("base64,")[1].trim()
        : extraImg.base64.trim();
      const imgMime = extraImg.mimeType && extraImg.mimeType.startsWith("image/") ? extraImg.mimeType : "image/jpeg";
      parts.push({
        type: "image_url",
        image_url: { url: `data:${imgMime};base64,${cleanB64}` },
      });
      imageAdded++;
      pdfPageImagesAdded++;
      addedMediaCount++;
    }
  }

  // Support PDF natif OpenRouter (si pas déjà couvert par des images de pages rendues, ou si PDF <= ~10 Mo)
  // Note : quand les pages visuelles d'un PDF scanné sont déjà envoyées en `image_url`, tous les modèles Vision
  // d'OpenRouter lisent 100 % des pixels sans risque que le parseur texte par défaut ignore les scans !
  if (
    modelCfg.supports_pdf === 1 &&
    pdfPageImagesAdded === 0 &&
    documentBase64 &&
    documentBase64.length > 100 &&
    documentBase64.length <= 14_000_000 &&
    (String(documentMimeType || "").toLowerCase().includes("pdf") ||
      String(docName || "").toLowerCase().endsWith(".pdf"))
  ) {
    const cleanPdf = documentBase64.includes("base64,")
      ? documentBase64.split("base64,")[1].trim()
      : documentBase64.trim();
    parts.push({
      type: "file",
      file: {
        filename: docName || "document.pdf",
        file_data: `data:application/pdf;base64,${cleanPdf}`,
      },
    });
    addedMediaCount++;
  }

  // Support Audio natif OpenRouter (évite l'étape Whisper supplémentaire)
  if (
    modelCfg.supports_audio === 1 &&
    audioBase64 &&
    audioBase64.length > 100 &&
    audioBase64.length <= 14_000_000
  ) {
    const cleanAudio = audioBase64.includes("base64,")
      ? audioBase64.split("base64,")[1].trim()
      : audioBase64.trim();
    parts.push({
      type: "input_audio",
      input_audio: {
        data: cleanAudio,
        format: detectAudioFormat(audioMimeType, docName),
      },
    });
    addedMediaCount++;
  }

  return addedMediaCount > 0 ? parts : textContent;
}

export function createEmptyUsageAccumulator(): OpenRouterUsageAccumulator {
  return {
    promptTokens: 0,
    completionTokens: 0,
    cachedTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    costSource: "estimated",
    generationIds: [],
    callsCount: 0,
  };
}

/**
 * Requester OpenRouter 100 % compatible avec `runAgentToolLoop` (toolLoopCore.ts).
 * - Active `usage: { include: true }` pour lire le vrai coût USD OpenRouter à chaque étape
 * - Supporte `reasoning.effort`, `cache_control`, multimodal natif et repli propre en cas de 400
 */
export function createOpenRouterRequester(params: {
  apiKey: string;
  modelCfg: OpenRouterModelConfig;
  globalCfg: OpenRouterGlobalConfig;
  usageAcc: OpenRouterUsageAccumulator;
  powerLevel?: "standard" | "puissant" | "ultra" | null;
  supportsPowerLevels?: boolean;
}): ChatCompletionRequester {
  const { apiKey, modelCfg, globalCfg, usageAcc, powerLevel, supportsPowerLevels } = params;

  const prepareMessagesForOpenRouter = (messages: any[], useCacheControl: boolean): any[] => {
    if (!useCacheControl) return messages;
    return messages.map((m, idx) => {
      if (idx === 0 && m?.role === "system" && typeof m.content === "string" && m.content.length >= 1200) {
        return {
          role: "system",
          content: [
            {
              type: "text",
              text: m.content,
              cache_control: { type: "ephemeral" },
            },
          ],
        };
      }
      return m;
    });
  };

  return async ({ model, messages, tools, toolChoice, maxTokens }) => {
    const hardCeiling = Math.max(globalCfg.max_output_tokens || 4096, 8192);
    const cappedMaxTokens = Math.min(maxTokens || 4096, hardCeiling);
    const useCaching = globalCfg.enable_prompt_caching === 1;
    const useReasoning = Boolean(supportsPowerLevels && powerLevel) || modelCfg.supports_reasoning === 1;

    const hasNativePdfPart = messages.some(
      (m: any) => Array.isArray(m?.content) && m.content.some((p: any) => p?.type === "file")
    );

    const executeFetch = async (opts: { includeReasoning: boolean; includeCacheControl: boolean; includePdfNativePlugin: boolean }) => {
      const bodyObj: Record<string, any> = {
        model,
        messages: prepareMessagesForOpenRouter(messages, opts.includeCacheControl),
        max_tokens: cappedMaxTokens,
        usage: { include: true },
      };

      if (opts.includePdfNativePlugin && hasNativePdfPart) {
        bodyObj.plugins = [{ id: "file-parser", pdf: { engine: "native" } }];
      }

      if (tools.length > 0 && modelCfg.supports_tools === 1) {
        bodyObj.tools = tools;
        if (toolChoice) {
          bodyObj.tool_choice = toolChoice;
        }
      }

      if (opts.includeReasoning && useReasoning) {
        if (supportsPowerLevels && powerLevel) {
          if (powerLevel === "ultra") {
            bodyObj.reasoning = { effort: "high" };
          } else if (powerLevel === "puissant") {
            bodyObj.reasoning = { effort: "medium" };
          } else {
            bodyObj.reasoning = { enabled: false };
          }
        } else if (globalCfg.reasoning_effort === "none") {
          bodyObj.reasoning = { enabled: false };
        } else {
          bodyObj.reasoning = { effort: globalCfg.reasoning_effort || "low" };
        }
      }

      const ctrl = new AbortController();
      const timeoutId = setTimeout(() => ctrl.abort(), 55_000);
      try {
        return await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://studycloud.delmaskouassidibi.workers.dev",
            "X-Title": "StudyCloud Assistant Delmas",
          },
          body: JSON.stringify(bodyObj),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }
    };

    let res: Response;
    try {
      res = await executeFetch({ includeReasoning: useReasoning, includeCacheControl: useCaching, includePdfNativePlugin: hasNativePdfPart });

      // Si un futur modèle OpenRouter rejette `reasoning`, `cache_control` ou `plugins` en 400/422, retente sans ces options
      if (!res.ok && (res.status === 400 || res.status === 422) && (useReasoning || useCaching || hasNativePdfPart)) {
        res = await executeFetch({ includeReasoning: false, includeCacheControl: false, includePdfNativePlugin: false });
      }
    } catch (fetchErr: any) {
      return {
        ok: false,
        status: 504,
        unsupportedTools: false,
        errorText: fetchErr?.name === "AbortError" ? "Timeout OpenRouter (55s)" : String(fetchErr?.message || fetchErr || "Erreur réseau OpenRouter").slice(0, 300),
      };
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      const lower = errText.toLowerCase();
      const unsupportedTools =
        (res.status === 400 || res.status === 422) &&
        (lower.includes("tool") || lower.includes("function") || lower.includes("unsupported"));
      return {
        ok: false,
        status: res.status,
        unsupportedTools,
        errorText: errText.slice(0, 500),
      };
    }

    const data: any = await res.json().catch(() => null);
    const msg = data?.choices?.[0]?.message;
    if (!msg) {
      return {
        ok: false,
        status: 502,
        errorText: "Réponse vide d'OpenRouter",
      };
    }

    // Accumulation précise des tokens & coûts réels sur chaque étape de la boucle
    const u = data?.usage || {};
    const stepPrompt = Math.max(0, Number(u.prompt_tokens || 0));
    const stepCompletion = Math.max(0, Number(u.completion_tokens || 0));
    const stepCached = Math.max(
      0,
      Number(u.prompt_tokens_details?.cached_tokens || u.cached_tokens || 0)
    );
    const stepReasoning = Math.max(
      0,
      Number(
        u.completion_tokens_details?.reasoning_tokens ||
          u.output_tokens_details?.reasoning_tokens ||
          0
      )
    );
    const stepTotal = Math.max(stepPrompt + stepCompletion, Number(u.total_tokens || 0));

    usageAcc.promptTokens += stepPrompt;
    usageAcc.completionTokens += stepCompletion;
    usageAcc.cachedTokens += stepCached;
    usageAcc.reasoningTokens += stepReasoning;
    usageAcc.totalTokens += stepTotal;
    usageAcc.callsCount += 1;

    if (typeof data?.id === "string" && data.id.trim()) {
      usageAcc.generationIds.push(data.id.trim());
    }

    const rawCost = typeof u.cost === "number" ? u.cost : typeof data?.cost === "number" ? data.cost : null;
    if (rawCost !== null && Number.isFinite(rawCost) && rawCost >= 0) {
      usageAcc.costUsd = +(usageAcc.costUsd + rawCost).toFixed(6);
      usageAcc.costSource = "openrouter_live";
    } else {
      const est = estimateOpenRouterCostUsd(modelCfg, stepPrompt, stepCompletion, stepCached);
      usageAcc.costUsd = +(usageAcc.costUsd + est).toFixed(6);
    }

    return {
      ok: true,
      status: res.status,
      message: msg,
    };
  };
}

export async function logOpenRouterUsage(params: {
  db: any;
  userId: string;
  conversationId?: string;
  assistantContext?: string;
  modelId: string;
  secretEnvName: string;
  reasoningEffort: string;
  usage: OpenRouterUsageAccumulator;
  creditsDeducted: number;
  latencyMs: number;
  toolSteps: number;
  hasMedia: boolean;
  status: "ok" | "fallback_budget" | "fallback_user_quota" | "fallback_error" | "blocked";
  errorDetail?: string;
  promptPreview?: string;
}): Promise<void> {
  const { db } = params;
  if (!db) return;
  await ensureOpenRouterTables(db);
  try {
    const id = `or-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await db
      .prepare(`
        INSERT INTO openrouter_usage_logs (
          id, user_id, conversation_id, assistant_context, model_id, secret_env_name, reasoning_effort,
          prompt_tokens, completion_tokens, cached_tokens, reasoning_tokens, total_tokens,
          cost_usd, cost_source, credits_deducted, latency_ms, tool_steps, has_media,
          status, error_detail, prompt_preview, openrouter_generation_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `)
      .bind(
        id,
        params.userId || "default-user",
        params.conversationId || "",
        params.assistantContext || "teacher_gradebook",
        params.modelId,
        params.secretEnvName || DEFAULT_OPENROUTER_SECRET_NAME,
        params.reasoningEffort || "low",
        params.usage.promptTokens,
        params.usage.completionTokens,
        params.usage.cachedTokens,
        params.usage.reasoningTokens,
        params.usage.totalTokens,
        params.usage.costUsd,
        params.usage.costSource,
        params.creditsDeducted,
        Math.max(0, Math.round(params.latencyMs)),
        Math.max(0, params.toolSteps),
        params.hasMedia ? 1 : 0,
        params.status,
        String(params.errorDetail || "").slice(0, 400),
        String(params.promptPreview || "").slice(0, 140),
        params.usage.generationIds.slice(0, 4).join(",")
      )
      .run();
  } catch {}
}

/**
 * Interroge en direct OpenRouter (/api/v1/auth/key + optionnellement /api/v1/credits)
 * sans JAMAIS exposer la valeur secrète de la clé API.
 */
export async function fetchLiveOpenRouterKeyTelemetry(
  env: Record<string, any>,
  preferredSecretName?: string
): Promise<{
  connected: boolean;
  secretNameUsed: string;
  detectedSecrets: string[];
  keyLabel?: string;
  isFreeTier?: boolean;
  usageTotalUsd?: number;
  usageDailyUsd?: number;
  usageWeeklyUsd?: number;
  usageMonthlyUsd?: number;
  limitUsd?: number | null;
  limitRemainingUsd?: number | null;
  limitReset?: string | null;
  accountTotalCreditsUsd?: number | null;
  accountTotalUsageUsd?: number | null;
  accountRemainingCreditsUsd?: number | null;
  error?: string;
}> {
  const detectedSecrets = listDetectedOpenRouterSecrets(env);
  const { apiKey, secretNameUsed } = resolveOpenRouterApiKey(env, preferredSecretName);
  if (!apiKey) {
    return {
      connected: false,
      secretNameUsed,
      detectedSecrets,
      error: `Secret Cloudflare « ${secretNameUsed} » introuvable dans workshop-backend.`,
    };
  }

  try {
    const telemetryCtrl = new AbortController();
    const telemetryTimer = setTimeout(() => telemetryCtrl.abort(), 12_000);
    let keyRes: Response;
    let creditsRes: Response | null = null;
    try {
      [keyRes, creditsRes] = await Promise.all([
        fetch("https://openrouter.ai/api/v1/auth/key", {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: telemetryCtrl.signal,
        }),
        fetch("https://openrouter.ai/api/v1/credits", {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: telemetryCtrl.signal,
        }).catch(() => null),
      ]);
    } finally {
      clearTimeout(telemetryTimer);
    }

    if (!keyRes.ok) {
      const txt = await keyRes.text().catch(() => "");
      return {
        connected: false,
        secretNameUsed,
        detectedSecrets,
        error: `OpenRouter HTTP ${keyRes.status}${txt ? ` : ${txt.slice(0, 180)}` : ""}`,
      };
    }

    const keyJson: any = await keyRes.json().catch(() => ({}));
    const d = keyJson?.data || keyJson || {};

    let accountTotalCreditsUsd: number | null = null;
    let accountTotalUsageUsd: number | null = null;
    let accountRemainingCreditsUsd: number | null = null;

    if (creditsRes && creditsRes.ok) {
      const cJson: any = await creditsRes.json().catch(() => ({}));
      const cd = cJson?.data || cJson || {};
      if (typeof cd.total_credits === "number") {
        accountTotalCreditsUsd = +cd.total_credits.toFixed(6);
      }
      if (typeof cd.total_usage === "number") {
        accountTotalUsageUsd = +cd.total_usage.toFixed(6);
      }
      if (accountTotalCreditsUsd !== null && accountTotalUsageUsd !== null) {
        accountRemainingCreditsUsd = +Math.max(0, accountTotalCreditsUsd - accountTotalUsageUsd).toFixed(6);
      }
    }

    return {
      connected: true,
      secretNameUsed,
      detectedSecrets,
      keyLabel: typeof d.label === "string" ? d.label : undefined,
      isFreeTier: Boolean(d.is_free_tier),
      usageTotalUsd: typeof d.usage === "number" ? +d.usage.toFixed(6) : 0,
      usageDailyUsd: typeof d.usage_daily === "number" ? +d.usage_daily.toFixed(6) : 0,
      usageWeeklyUsd: typeof d.usage_weekly === "number" ? +d.usage_weekly.toFixed(6) : 0,
      usageMonthlyUsd: typeof d.usage_monthly === "number" ? +d.usage_monthly.toFixed(6) : 0,
      limitUsd: typeof d.limit === "number" ? +d.limit.toFixed(6) : null,
      limitRemainingUsd: typeof d.limit_remaining === "number" ? +d.limit_remaining.toFixed(6) : null,
      limitReset: typeof d.limit_reset === "string" ? d.limit_reset : null,
      accountTotalCreditsUsd,
      accountTotalUsageUsd,
      accountRemainingCreditsUsd,
    };
  } catch (err: any) {
    return {
      connected: false,
      secretNameUsed,
      detectedSecrets,
      error: err?.message || "Erreur réseau OpenRouter",
    };
  }
}
