/**
 * ============================================================================
 * DKD STUDIO — CATALOGUE DYNAMIQUE DES MODÈLES IA STUDYCLOUD (D1 + ENV)
 * ============================================================================
 * Résout le catalogue actif depuis `d1-studycloud` (`robot_rouge_models`,
 * `openrouter_models_config`, `ai_app_model_assignments` pour `dkd-studio`),
 * les surnoms administrateur, les tarifs `tokens_per_credit` et les modèles
 * Workers AI par défaut.
 *
 * Les appels LLM streaming / tool-calling eux-mêmes sont désormais assurés
 * 100 % nativement par AI SDK v7 + `agents/models/ai-sdk` dans `studioModelFactory.ts`.
 * ============================================================================
 */

import { Env, StudioModelConfig } from "./types";

const DEFAULT_CF_ACCOUNT_ID = "c80164ed977e6535efd1b67a54741ed6";
const DASHBOARD_CONFIG_URL =
  "https://worker-tableaux-de-bord.delmaskouassidibi.workers.dev/api/public/robot-rouge-config";

export const WORKERS_AI_MODELS = {
  REASONING_CODE: "@cf/openai/gpt-oss-120b",
  TUTOR_VISION: "@cf/google/gemma-4-26b-a4b-it",
  STRUCTURED_FAST: "@cf/zai-org/glm-4.7-flash",
  FALLBACK_TEXT: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  FALLBACK_VISION: "@cf/meta/llama-4-scout-17b-16e-instruct",
} as const;

let cachedDashboard: { fetchedAt: number; data: any } | null = null;
const cachedD1CatalogByApp = new Map<
  string,
  {
    fetchedAt: number;
    data: { models: StudioModelConfig[]; maintenance: boolean; hasExplicitAssignments: boolean };
  }
>();

export function clearStudioCatalogCache(): void {
  cachedDashboard = null;
  cachedD1CatalogByApp.clear();
}

export async function fetchDashboardConfig(): Promise<any | null> {
  if (cachedDashboard && Date.now() - cachedDashboard.fetchedAt < 45_000) {
    return cachedDashboard.data;
  }
  try {
    const res = await fetch(DASHBOARD_CONFIG_URL, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return cachedDashboard?.data || null;
    const data: any = await res.json().catch(() => null);
    if (data?.success) {
      cachedDashboard = { fetchedAt: Date.now(), data };
      return data;
    }
  } catch {
    // Fallback to cached
  }
  return cachedDashboard?.data || null;
}

function normalizeProvider(raw: string, modelId: string, apiUrl: string): StudioModelConfig["provider"] {
  const p = String(raw || "").toLowerCase().trim();
  const mid = String(modelId || "").toLowerCase().trim();
  const u = String(apiUrl || "").toLowerCase().trim();
  if (p === "openrouter" || u.includes("openrouter.ai")) return "openrouter";
  if (p === "anthropic" || u.includes("anthropic.com") || mid.startsWith("claude-")) return "anthropic";
  if (p === "deepseek" || u.includes("deepseek.com") || mid.startsWith("deepseek-")) return "deepseek";
  if (
    p === "google" ||
    p === "gemini" ||
    u.includes("generativelanguage.googleapis.com") ||
    (mid.startsWith("gemini-") && !mid.includes("/"))
  ) {
    return "google";
  }
  if (p === "openai" || u.includes("api.openai.com") || /^(gpt-|o1-|o3-|o4-)/.test(mid)) return "openai";
  if (p === "groq" || u.includes("api.groq.com")) return "groq";
  if (p === "mistral" || u.includes("api.mistral.ai") || mid.startsWith("codestral") || mid.startsWith("mistral-")) {
    return "mistral";
  }
  if (p === "xai" || u.includes("api.x.ai") || mid.startsWith("grok-")) return "xai";
  if (p === "together" || u.includes("api.together.xyz")) return "together";
  if (mid.startsWith("@cf/") || mid.startsWith("@hf/")) return "cloudflare";
  if (p === "cloudflare") return "cloudflare";
  if (!u && mid.includes("/")) return "openrouter";
  if (p === "custom" || (u && !u.includes("api.cloudflare.com"))) return "custom";
  if (mid.includes("/")) return "openrouter";
  return "cloudflare";
}

function resolveDefaultApiUrl(provider: StudioModelConfig["provider"], accountId: string): string {
  switch (provider) {
    case "openrouter":
      return "https://openrouter.ai/api/v1/chat/completions";
    case "openai":
      return "https://api.openai.com/v1/chat/completions";
    case "deepseek":
      return "https://api.deepseek.com/v1/chat/completions";
    case "google":
      return "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    case "anthropic":
      return "https://api.anthropic.com/v1/messages";
    case "groq":
      return "https://api.groq.com/openai/v1/chat/completions";
    case "mistral":
      return "https://api.mistral.ai/v1/chat/completions";
    case "xai":
      return "https://api.x.ai/v1/chat/completions";
    case "together":
      return "https://api.together.xyz/v1/chat/completions";
    case "cloudflare":
    default:
      return `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
  }
}

const TRUSTED_LLM_API_HOSTS = new Set([
  "api.cloudflare.com",
  "openrouter.ai",
  "api.openai.com",
  "api.anthropic.com",
  "api.deepseek.com",
  "generativelanguage.googleapis.com",
  "api.groq.com",
  "api.together.xyz",
  "api.mistral.ai",
  "api.x.ai",
  "dashscope.aliyuncs.com",
  "api.moonshot.cn",
  "open.bigmodel.cn",
]);

export function validateTrustedLlmApiUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return "";
    const host = parsed.hostname.toLowerCase();
    if (TRUSTED_LLM_API_HOSTS.has(host) || host.endsWith(".openai.azure.com")) {
      return parsed.toString();
    }
  } catch {}
  return "";
}

function resolveProviderToken(
  provider: StudioModelConfig["provider"],
  explicitToken: string,
  env: Env,
  globalD1Config: any,
  openRouterGlobalConfig?: any,
  secretEnvName?: string
): string {
  const cleanExplicit = String(explicitToken || "").trim();
  const dynamicEnvSecret = secretEnvName ? String((env as any)?.[secretEnvName] || "").trim() : "";

  if (provider === "openrouter") {
    return String(
      cleanExplicit ||
        openRouterGlobalConfig?.openrouter_api_key ||
        dynamicEnvSecret ||
        env.OPENROUTER_API_KEY ||
        globalD1Config?.openrouter_api_key ||
        ""
    ).trim();
  }
  if (provider === "openai") {
    return String(cleanExplicit || globalD1Config?.openai_api_key || env.OPENAI_API_KEY || "").trim();
  }
  if (provider === "deepseek") {
    return String(cleanExplicit || globalD1Config?.deepseek_api_key || env.DEEPSEEK_API_KEY || "").trim();
  }
  if (provider === "google") {
    return String(cleanExplicit || globalD1Config?.gemini_api_key || env.GEMINI_API_KEY || "").trim();
  }
  if (provider === "anthropic") {
    return String(cleanExplicit || globalD1Config?.anthropic_api_key || env.ANTHROPIC_API_KEY || "").trim();
  }
  if (provider === "cloudflare") {
    return String(cleanExplicit || globalD1Config?.cf_ai_token || env.CF_AI_TOKEN || "").trim();
  }
  return String(cleanExplicit || dynamicEnvSecret || "").trim();
}

function detectSupportsVision(modelId: string, explicitFlag?: any): boolean {
  if (explicitFlag !== undefined && explicitFlag !== null) return Number(explicitFlag) === 1;
  const mid = String(modelId || "").toLowerCase();
  return (
    mid.includes("gemma-4") ||
    mid.includes("scout") ||
    mid.includes("gemini") ||
    mid.includes("claude") ||
    mid.includes("gpt-4") ||
    mid.includes("gpt-5") ||
    mid.includes("vision")
  );
}

function formatProviderBadge(provider: StudioModelConfig["provider"]): string {
  switch (provider) {
    case "cloudflare":
      return "Workers AI";
    case "openrouter":
      return "OpenRouter";
    case "anthropic":
      return "Claude";
    case "openai":
      return "OpenAI";
    case "google":
      return "Gemini";
    case "deepseek":
      return "DeepSeek";
    case "groq":
      return "Groq";
    case "mistral":
      return "Mistral";
    case "xai":
      return "xAI";
    case "together":
      return "Together";
    default:
      return "API Externe";
  }
}

/**
 * Lit directement la base D1 partagée `d1-studycloud` (zéro appel HTTP same-account / zéro 1042) :
 * - `robot_rouge_models` + `robot_rouge_global_config` (Cloudflare + clés externes)
 * - `openrouter_models_config` + `openrouter_global_config` (modèles OpenRouter + clé directe D1)
 * - `ai_app_model_assignments` pour `app_id = 'dkd-studio'` (affectations, surnoms et tarifs dédiés)
 */
async function loadStudioCatalogFromD1(
  env: Env,
  appIds: string[] = ["dkd-studio"]
): Promise<{
  models: StudioModelConfig[];
  maintenance: boolean;
  hasExplicitAssignments: boolean;
} | null> {
  if (!env?.DB || typeof env.DB.prepare !== "function") return null;
  const cleanAppIds = appIds.map((id) => String(id || "").trim()).filter(Boolean);
  const cacheKey = cleanAppIds.join(",") || "dkd-studio";
  const cachedEntry = cachedD1CatalogByApp.get(cacheKey);
  if (cachedEntry && Date.now() - cachedEntry.fetchedAt < 15_000) {
    return cachedEntry.data;
  }

  try {
    const [rrCfg, rrModelsRes, orCfg, orModelsRes, ...assignResults] = await Promise.all([
      env.DB.prepare("SELECT * FROM robot_rouge_global_config WHERE id = 'default' LIMIT 1").first<any>().catch(() => null),
      env.DB.prepare("SELECT * FROM robot_rouge_models ORDER BY is_default DESC, created_at ASC").all<any>().catch(() => ({ results: [] })),
      env.DB.prepare("SELECT * FROM openrouter_global_config WHERE id = 'default' LIMIT 1").first<any>().catch(() => null),
      env.DB.prepare("SELECT * FROM openrouter_models_config ORDER BY created_at ASC").all<any>().catch(() => ({ results: [] })),
      ...(cleanAppIds.length > 0 ? cleanAppIds : ["dkd-studio"]).map((appId) =>
        env.DB.prepare("SELECT * FROM ai_app_model_assignments WHERE app_id = ? ORDER BY is_default DESC, sort_order ASC")
          .bind(appId)
          .all<any>()
          .catch(() => ({ results: [] }))
      ),
    ]);

    const rrRows = Array.isArray(rrModelsRes?.results) ? rrModelsRes.results : [];
    const orRows = Array.isArray(orModelsRes?.results) ? orModelsRes.results : [];
    // Prend le premier appId qui possède des affectations explicites dans le Tableau de Bord
    let assignRows: any[] = [];
    for (const res of assignResults) {
      const rows = Array.isArray(res?.results) ? res.results : [];
      if (rows.length > 0) {
        assignRows = rows;
        break;
      }
    }
    const defaultAccountId = String(rrCfg?.cf_account_id || env.CF_ACCOUNT_ID || DEFAULT_CF_ACCOUNT_ID).trim();

    if (rrRows.length === 0 && orRows.length === 0 && !rrCfg && !orCfg) {
      return null;
    }

    const isNonChatSpecializedModel = (mid: string): boolean => {
      const id = String(mid || "").toLowerCase();
      return (
        id.includes("whisper") ||
        id.includes("melotts") ||
        id.includes("aura-2") ||
        id.includes("tts") ||
        id.includes("flux") ||
        id.includes("stable-diffusion") ||
        id.includes("lucid-origin") ||
        id.includes("img2img") ||
        id.startsWith("pipeline:")
      );
    };

    const normalizeBillingMode = (raw: unknown): StudioModelConfig["billingMode"] => {
      const s = String(raw || "").trim();
      if (s === "fixed_per_call" || s === "weighted_tokens" || s === "sum_tokens" || s === "cost_multiplier") return s;
      return "sum_tokens";
    };
    const usdToFcfaRate = Math.max(1, Number(orCfg?.usd_to_fcfa_rate || 610));
    const fcfaPerCreditValue = Math.max(0.1, Number(orCfg?.fcfa_per_credit_value || 10));

    const pool = new Map<string, StudioModelConfig & { _active: boolean }>();

    for (const m of rrRows) {
      const modelId = String(m.model_id || m.id || "").trim();
      if (!modelId || isNonChatSpecializedModel(modelId)) continue;
      const rawUrl = String(m.api_url || "").trim();
      const provider = normalizeProvider(m.provider, modelId, rawUrl);
      const token = resolveProviderToken(provider, String(m.api_token || "").trim(), env, rrCfg, orCfg);
      if (provider !== "cloudflare" && !token) continue;
      const validatedUrl = rawUrl ? validateTrustedLlmApiUrl(rawUrl) : "";
      if (rawUrl && !validatedUrl) continue;
      const acct = String(m.account_id || defaultAccountId).trim();
      const nick = String(m.nickname || "").trim();
      const baseName = String(m.name || modelId).trim();
      const resolvedName = nick || baseName;

      const entry: StudioModelConfig & { _active: boolean } = {
        id: String(m.id || modelId),
        modelId,
        name: resolvedName,
        nickname: nick || undefined,
        provider,
        source: "robot_rouge",
        apiUrl: validatedUrl || resolveDefaultApiUrl(provider, acct),
        apiToken: token,
        accountId: acct,
        contextWindow: Number(m.context_window || 131072),
        outputLimit: Math.max(4096, Number(m.output_limit || 16384)),
        tokensPerCredit: Math.max(1, Number(m.tokens_per_credit || 1000)),
        billingMode: normalizeBillingMode(m.billing_mode),
        fixedCreditsPerCall: Math.max(0, Number(m.fixed_credits_per_call || 0)),
        minCreditsPerCall: Math.max(0.01, Number(m.min_credits_per_call ?? 0.01)),
        inputTokenWeight: Math.max(0, Number(m.input_token_weight ?? 1.0)),
        outputTokenWeight: Math.max(0, Number(m.output_token_weight ?? 1.0)),
        providerInputPricePer1m: Math.max(0, Number(m.provider_input_price_per_1m || 0)),
        providerOutputPricePer1m: Math.max(0, Number(m.provider_output_price_per_1m || 0)),
        costMarginMultiplier: Math.max(0.1, Number(m.cost_margin_multiplier || 3.0)),
        usdToFcfaRate,
        fcfaPerCreditValue,
        isDefault: Number(m.is_default || 0) === 1,
        badge: formatProviderBadge(provider),
        supportsVision: detectSupportsVision(modelId),
        supportsTools: true,
        _active: Number(m.is_active ?? 1) === 1,
      };
      pool.set(`robot_rouge:${entry.id}`, entry);
      pool.set(`robot_rouge:${entry.modelId}`, entry);
    }

    for (const m of orRows) {
      const modelId = String(m.model_id || "").trim();
      if (!modelId || isNonChatSpecializedModel(modelId)) continue;
      const token = resolveProviderToken(
        "openrouter",
        String(m.api_token || "").trim(),
        env,
        rrCfg,
        orCfg,
        String(m.secret_env_name || "").trim()
      );
      if (!token) continue;
      const nick = String(m.nickname || "").trim();
      const baseName = String(m.display_name || modelId).trim();
      const resolvedName = nick || baseName;

      const entry: StudioModelConfig & { _active: boolean } = {
        id: modelId,
        modelId,
        name: resolvedName,
        nickname: nick || undefined,
        provider: "openrouter",
        source: "openrouter",
        apiUrl: "https://openrouter.ai/api/v1/chat/completions",
        apiToken: token,
        accountId: "",
        contextWindow: 200000,
        outputLimit: 16384,
        tokensPerCredit: Math.max(1, Number(m.tokens_per_credit || 500)),
        billingMode: normalizeBillingMode(m.billing_mode),
        fixedCreditsPerCall: Math.max(0, Number(m.fixed_credits_per_call || 0)),
        minCreditsPerCall: Math.max(0.01, Number(m.min_credits_per_call ?? 0.01)),
        inputTokenWeight: Math.max(0, Number(m.input_token_weight ?? 1.0)),
        outputTokenWeight: Math.max(0, Number(m.output_token_weight ?? 1.0)),
        providerInputPricePer1m: Math.max(0, Number(m.provider_input_price_per_1m || 0)),
        providerOutputPricePer1m: Math.max(0, Number(m.provider_output_price_per_1m || 0)),
        costMarginMultiplier: Math.max(0.1, Number(m.cost_margin_multiplier || 3.0)),
        usdToFcfaRate,
        fcfaPerCreditValue,
        isDefault: orCfg?.active_power_model_id === modelId,
        badge: "OpenRouter",
        supportsVision: detectSupportsVision(modelId, m.supports_vision),
        supportsTools: Number(m.supports_tools ?? 1) === 1,
        _active: Number(m.is_enabled ?? 1) === 1,
      };
      pool.set(`openrouter:${modelId}`, entry);
    }

    const models: StudioModelConfig[] = [];
    const seen = new Set<string>();
    const pushUnique = (cfg: StudioModelConfig) => {
      if (!cfg.id || seen.has(cfg.id)) return;
      seen.add(cfg.id);
      models.push(cfg);
    };

    const hasExplicitAssignments = assignRows.length > 0;
    if (hasExplicitAssignments) {
      for (const a of assignRows) {
        if (Number(a.is_enabled) !== 1) continue;
        const source = a.source === "openrouter" ? "openrouter" : "robot_rouge";
        const found = pool.get(`${source}:${String(a.model_id || "").trim()}`);
        if (!found || !found._active) continue;
        const customNick = String(a.custom_nickname || "").trim();
        const customTpc = Number(a.custom_tokens_per_credit || 0);
        const customModeRaw = String(a.custom_billing_mode || "").trim();
        const customMode =
          customModeRaw === "fixed_per_call" ||
          customModeRaw === "weighted_tokens" ||
          customModeRaw === "sum_tokens" ||
          customModeRaw === "cost_multiplier"
            ? customModeRaw
            : undefined;
        const customFixed = Number(a.custom_fixed_credits || 0);
        const customMin = Number(a.custom_min_credits || 0);
        const { _active, ...cleanFound } = found;
        pushUnique({
          ...cleanFound,
          name: customNick || cleanFound.nickname || cleanFound.name,
          nickname: customNick || cleanFound.nickname,
          tokensPerCredit: customTpc > 0 ? Math.max(1, customTpc) : cleanFound.tokensPerCredit,
          billingMode: customMode || cleanFound.billingMode,
          fixedCreditsPerCall: customFixed > 0 ? customFixed : cleanFound.fixedCreditsPerCall,
          minCreditsPerCall: customMin > 0 ? customMin : cleanFound.minCreditsPerCall,
          isDefault: Number(a.is_default || 0) === 1,
          supportsPowerLevels: Number(a.supports_power_levels || 0) === 1,
          directFileMode:
            a.direct_file_mode !== undefined && a.direct_file_mode !== null
              ? Number(a.direct_file_mode) === 1
              : Boolean(cleanFound.supportsVision),
          paidCreditsOnly: Number(a.paid_credits_only || 0) === 1,
          supportsVision:
            a.direct_file_mode !== undefined && a.direct_file_mode !== null
              ? Number(a.direct_file_mode) === 1
              : cleanFound.supportsVision,
        });
      }
    } else {
      for (const entry of pool.values()) {
        if (!entry._active) continue;
        const { _active, ...cleanEntry } = entry;
        pushUnique(cleanEntry);
      }
    }

    const result = {
      models,
      maintenance: Boolean(rrCfg?.is_maintenance === 1 || rrCfg?.is_maintenance === true),
      hasExplicitAssignments,
    };
    cachedD1CatalogByApp.set(cacheKey, { fetchedAt: Date.now(), data: result });
    return result;
  } catch {
    return null;
  }
}

/**
 * Construit le catalogue unifié des moteurs IA actifs (lecture directe D1 `d1-studycloud`,
 * affectations `Applications IA -> appId`, surnoms admin, clés externes + Workers AI).
 */
export async function resolveStudioCatalog(
  env: Env,
  options?: { appId?: string; fallbackAppIds?: string[]; strictDashboardOnly?: boolean }
): Promise<{
  models: StudioModelConfig[];
  maintenance: boolean;
}> {
  const appIds = [
    options?.appId || "dkd-studio",
    ...(Array.isArray(options?.fallbackAppIds) ? options!.fallbackAppIds : []),
  ].filter(Boolean);
  const d1Data = await loadStudioCatalogFromD1(env, appIds);
  const remote = d1Data ? null : await fetchDashboardConfig();
  const remoteCfg = remote?.config || {};
  const defaultAccountId = String(remoteCfg.cf_account_id || env.CF_ACCOUNT_ID || DEFAULT_CF_ACCOUNT_ID).trim();

  const models: StudioModelConfig[] = [];
  const seen = new Set<string>();

  const pushUnique = (cfg: StudioModelConfig) => {
    if (!cfg.id || seen.has(cfg.id)) return;
    seen.add(cfg.id);
    models.push(cfg);
  };

  if (d1Data) {
    for (const m of d1Data.models) pushUnique(m);
  } else if (Array.isArray(remote?.models)) {
    for (const m of remote.models) {
      if (m.enabled === false || m.is_active === 0 || m.active === false) continue;
      const modelId = String(m.model_id || m.id || "").trim();
      if (!modelId) continue;
      const rawUrl = String(m.api_url || "").trim();
      const provider = normalizeProvider(m.provider, modelId, rawUrl);
      const token = resolveProviderToken(provider, String(m.api_token || "").trim(), env, remoteCfg);
      if (provider !== "cloudflare" && !token) continue;
      const acct = String(m.account_id || defaultAccountId).trim();
      const validatedRemoteUrl = rawUrl ? validateTrustedLlmApiUrl(rawUrl) : "";
      if (rawUrl && !validatedRemoteUrl) continue;
      const apiUrl = validatedRemoteUrl || resolveDefaultApiUrl(provider, acct);
      const nick = String(m.nickname || "").trim();

      pushUnique({
        id: String(m.id || modelId),
        modelId,
        name: nick || String(m.name || modelId),
        nickname: nick || undefined,
        provider,
        apiUrl,
        apiToken: token,
        accountId: acct,
        contextWindow: Number(m.context_window || 131072),
        outputLimit: Math.max(4096, Number(m.output_limit || 16384)),
        tokensPerCredit: Math.max(50, Number(m.tokens_per_credit || 1000)),
        badge: formatProviderBadge(provider),
        supportsVision: detectSupportsVision(modelId),
        supportsTools: true,
      });
    }
  }

  // FAIL-CLOSED : dès que le Tableau de Bord impose des assignations explicites (ou strictDashboardOnly),
  // ne JAMAIS réinjecter de modèles de secours codés en dur même si l'administrateur a tout désactivé.
  const respectExplicitSelection = Boolean(
    d1Data?.hasExplicitAssignments || options?.strictDashboardOnly
  );

  if (!respectExplicitSelection && env.OPENROUTER_API_KEY) {
    pushUnique({
      id: "anthropic/claude-sonnet-4",
      modelId: "anthropic/claude-sonnet-4",
      name: "Claude Sonnet 4 (OpenRouter Code)",
      provider: "openrouter",
      source: "env",
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiToken: env.OPENROUTER_API_KEY.trim(),
      accountId: "",
      contextWindow: 200000,
      outputLimit: 16384,
      tokensPerCredit: 400,
      badge: "Frontier",
      description: "Architecture full-stack, design haut niveau et correction autonome multi-étapes.",
      supportsVision: true,
      supportsTools: true,
    });
    pushUnique({
      id: "deepseek/deepseek-chat-v3-0324",
      modelId: "deepseek/deepseek-chat-v3-0324",
      name: "DeepSeek V3 Code (OpenRouter)",
      provider: "openrouter",
      source: "env",
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiToken: env.OPENROUTER_API_KEY.trim(),
      accountId: "",
      contextWindow: 128000,
      outputLimit: 16384,
      tokensPerCredit: 1200,
      badge: "Code Pro",
      description: "Excellent rapport qualité/crédits pour coder des applications complètes.",
      supportsVision: false,
      supportsTools: true,
    });
  }
  if (!respectExplicitSelection && env.DEEPSEEK_API_KEY) {
    pushUnique({
      id: "deepseek-chat",
      modelId: "deepseek-chat",
      name: "DeepSeek V3 (API Directe)",
      provider: "deepseek",
      source: "env",
      apiUrl: "https://api.deepseek.com/v1/chat/completions",
      apiToken: env.DEEPSEEK_API_KEY.trim(),
      accountId: "",
      contextWindow: 128000,
      outputLimit: 8192,
      tokensPerCredit: 1200,
      badge: "Code Pro",
      supportsVision: false,
      supportsTools: true,
    });
  }
  if (!respectExplicitSelection && env.GEMINI_API_KEY) {
    pushUnique({
      id: "gemini-2.5-pro",
      modelId: "gemini-2.5-pro",
      name: "Gemini 2.5 Pro (Code & Vision)",
      provider: "google",
      source: "env",
      apiUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      apiToken: env.GEMINI_API_KEY.trim(),
      accountId: "",
      contextWindow: 1000000,
      outputLimit: 16384,
      tokensPerCredit: 600,
      badge: "Frontier",
      supportsVision: true,
      supportsTools: true,
    });
  }
  if (!respectExplicitSelection && env.ANTHROPIC_API_KEY) {
    pushUnique({
      id: "claude-sonnet-4-20250514",
      modelId: "claude-sonnet-4-20250514",
      name: "Claude Sonnet 4 (Anthropic)",
      provider: "anthropic",
      source: "env",
      apiUrl: "https://api.anthropic.com/v1/messages",
      apiToken: env.ANTHROPIC_API_KEY.trim(),
      accountId: "",
      contextWindow: 200000,
      outputLimit: 16384,
      tokensPerCredit: 400,
      badge: "Frontier",
      supportsVision: true,
      supportsTools: true,
    });
  }

  if (!respectExplicitSelection || models.length === 0) {
    const cfToken = resolveProviderToken("cloudflare", "", env, remoteCfg);
    const cfDefaults: StudioModelConfig[] = [
      {
        id: WORKERS_AI_MODELS.REASONING_CODE,
        modelId: WORKERS_AI_MODELS.REASONING_CODE,
        name: "GPT-OSS 120B (Code & Architecture)",
        provider: "cloudflare",
        apiUrl: resolveDefaultApiUrl("cloudflare", defaultAccountId),
        apiToken: cfToken,
        accountId: defaultAccountId,
        contextWindow: 131072,
        outputLimit: 16384,
        tokensPerCredit: 1000,
        badge: "Workers AI",
        description: "Puissant pour l'architecture React/TypeScript, Tailwind et Python.",
        supportsVision: false,
        supportsTools: true,
      },
      {
        id: WORKERS_AI_MODELS.TUTOR_VISION,
        modelId: WORKERS_AI_MODELS.TUTOR_VISION,
        name: "Gemma 4 26B (Vision & Design UI)",
        provider: "cloudflare",
        apiUrl: resolveDefaultApiUrl("cloudflare", defaultAccountId),
        apiToken: cfToken,
        accountId: defaultAccountId,
        contextWindow: 262144,
        outputLimit: 12288,
        tokensPerCredit: 1500,
        badge: "Vision",
        description: "Idéal avec maquette/image ou grand contexte.",
        supportsVision: true,
        supportsTools: true,
      },
      {
        id: WORKERS_AI_MODELS.STRUCTURED_FAST,
        modelId: WORKERS_AI_MODELS.STRUCTURED_FAST,
        name: "GLM 4.7 Flash (Rapide & Éco)",
        provider: "cloudflare",
        apiUrl: resolveDefaultApiUrl("cloudflare", defaultAccountId),
        apiToken: cfToken,
        accountId: defaultAccountId,
        contextWindow: 131072,
        outputLimit: 8192,
        tokensPerCredit: 1500,
        badge: "Éco",
        description: "Éditions rapides et économiques en crédits.",
        supportsVision: false,
        supportsTools: true,
      },
    ];
    for (const d of cfDefaults) pushUnique(d);
  }

  return {
    models,
    maintenance: d1Data
      ? d1Data.maintenance
      : Boolean(remoteCfg.is_maintenance === 1 || remoteCfg.is_maintenance === true),
  };
}
