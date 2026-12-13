import { Env, StudioModelConfig } from "./types";
import { normalizeAnthropicMessages, parseToolArgumentsWithTruncationCheck } from "./phase1Guards";
import { buildAnthropicCachedFields, computeEffectivePromptTokens } from "./phase4Parallel";

const DEFAULT_CF_ACCOUNT_ID = "c80164ed977e6535efd1b67a54741ed6";
const DASHBOARD_CONFIG_URL =
  "https://worker-tableaux-de-bord.delmaskouassidibi.workers.dev/api/public/robot-rouge-config";
export const LLM_CALL_TIMEOUT_MS = 45_000;
export const LLM_STREAM_TIMEOUT_MS = 80_000;
export const LLM_TURN_BUDGET_MS = 95_000;

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  timeoutMs = LLM_CALL_TIMEOUT_MS,
  maxRetries = 1,
  deadlineMs?: number
): Promise<Response> {
  let lastErr: any = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const remaining = deadlineMs !== undefined ? deadlineMs - Date.now() : timeoutMs;
    if (remaining < 3_000) {
      throw lastErr || new Error("Budget temps global du tour LLM atteint.");
    }
    const effectiveTimeout = Math.max(3_000, Math.min(timeoutMs, remaining));
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(effectiveTimeout),
      });
      // Réessayer uniquement sur erreurs transitoires (rate-limit / passerelle) s'il reste du budget temps
      if (
        (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) &&
        attempt < maxRetries &&
        (deadlineMs === undefined || deadlineMs - Date.now() > 6_000)
      ) {
        const delayMs = 1000 * (attempt + 1);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return res;
    } catch (err: any) {
      lastErr = err;
      const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError" || /timeout|aborted/i.test(String(err?.message || ""));
      // Ne jamais retenter un timeout sur le même provider : basculer immédiatement au modèle suivant
      if (isTimeout) break;
      if (attempt < maxRetries && (deadlineMs === undefined || deadlineMs - Date.now() > 6_000)) {
        const delayMs = 1000 * (attempt + 1);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
    }
  }
  throw lastErr || new Error("Délai dépassé lors de l'appel au modèle IA.");
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs = LLM_CALL_TIMEOUT_MS, label = "Workers AI"): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout ${label} (${Math.round(timeoutMs / 1000)}s)`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const WORKERS_AI_MODELS = {
  REASONING_CODE: "@cf/openai/gpt-oss-120b",
  TUTOR_VISION: "@cf/google/gemma-4-26b-a4b-it",
  STRUCTURED_FAST: "@cf/zai-org/glm-4.7-flash",
  FALLBACK_TEXT: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  FALLBACK_VISION: "@cf/meta/llama-4-scout-17b-16e-instruct",
} as const;

export interface AgentToolSpec {
  name: string;
  description: string;
  parameters: Record<string, any>;
}

export interface AgentToolCall {
  id: string;
  name: string;
  arguments: Record<string, any>;
  truncated?: boolean;
  parseError?: string | null;
}

export interface LlmTurnMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: any;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
}

export interface LlmStreamEvent {
  type: "thinking_delta" | "text_delta" | "tool_progress";
  text?: string;
  toolName?: string;
}

export interface LlmTurnResult {
  text: string;
  thinking?: string;
  toolCalls: AgentToolCall[];
  modelUsed: string;
  providerUsed: string;
  tokensPerCredit: number;
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens?: number;
}

let cachedDashboard: { fetchedAt: number; data: any } | null = null;
let cachedD1Catalog: { fetchedAt: number; data: { models: StudioModelConfig[]; maintenance: boolean; hasExplicitAssignments: boolean } } | null = null;

export function clearStudioCatalogCache(): void {
  cachedDashboard = null;
  cachedD1Catalog = null;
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
  if (p === "google" || p === "gemini" || u.includes("generativelanguage.googleapis.com") || (mid.startsWith("gemini-") && !mid.includes("/"))) return "google";
  if (p === "openai" || u.includes("api.openai.com") || /^(gpt-|o1-|o3-|o4-)/.test(mid)) return "openai";
  if (p === "groq" || u.includes("api.groq.com")) return "groq";
  if (p === "mistral" || u.includes("api.mistral.ai") || mid.startsWith("codestral") || mid.startsWith("mistral-")) return "mistral";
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
    case "cloudflare": return "Workers AI";
    case "openrouter": return "OpenRouter";
    case "anthropic": return "Claude";
    case "openai": return "OpenAI";
    case "google": return "Gemini";
    case "deepseek": return "DeepSeek";
    case "groq": return "Groq";
    case "mistral": return "Mistral";
    case "xai": return "xAI";
    case "together": return "Together";
    default: return "API Externe";
  }
}

/**
 * Lit directement la base D1 partagée `d1-studycloud` (zéro appel HTTP same-account / zéro 1042) :
 * - `robot_rouge_models` + `robot_rouge_global_config` (Cloudflare + clés externes)
 * - `openrouter_models_config` + `openrouter_global_config` (modèles OpenRouter + clé directe D1)
 * - `ai_app_model_assignments` pour `app_id = 'dkd-studio'` (affectations, surnoms et tarifs dédiés)
 */
async function loadStudioCatalogFromD1(env: Env): Promise<{
  models: StudioModelConfig[];
  maintenance: boolean;
  hasExplicitAssignments: boolean;
} | null> {
  if (!env?.DB || typeof env.DB.prepare !== "function") return null;
  if (cachedD1Catalog && Date.now() - cachedD1Catalog.fetchedAt < 15_000) {
    return cachedD1Catalog.data;
  }

  try {
    const [rrCfg, rrModelsRes, orCfg, orModelsRes, assignRes] = await Promise.all([
      env.DB.prepare("SELECT * FROM robot_rouge_global_config WHERE id = 'default' LIMIT 1").first<any>().catch(() => null),
      env.DB.prepare("SELECT * FROM robot_rouge_models ORDER BY is_default DESC, created_at ASC").all<any>().catch(() => ({ results: [] })),
      env.DB.prepare("SELECT * FROM openrouter_global_config WHERE id = 'default' LIMIT 1").first<any>().catch(() => null),
      env.DB.prepare("SELECT * FROM openrouter_models_config ORDER BY created_at ASC").all<any>().catch(() => ({ results: [] })),
      env.DB.prepare("SELECT * FROM ai_app_model_assignments WHERE app_id = 'dkd-studio' ORDER BY is_default DESC, sort_order ASC").all<any>().catch(() => ({ results: [] })),
    ]);

    const rrRows = Array.isArray(rrModelsRes?.results) ? rrModelsRes.results : [];
    const orRows = Array.isArray(orModelsRes?.results) ? orModelsRes.results : [];
    const assignRows = Array.isArray(assignRes?.results) ? assignRes.results : [];
    const defaultAccountId = String(rrCfg?.cf_account_id || env.CF_ACCOUNT_ID || DEFAULT_CF_ACCOUNT_ID).trim();

    if (rrRows.length === 0 && orRows.length === 0 && !rrCfg && !orCfg) {
      return null;
    }

    const pool = new Map<string, StudioModelConfig & { _active: boolean }>();

    for (const m of rrRows) {
      const modelId = String(m.model_id || m.id || "").trim();
      if (!modelId) continue;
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
        tokensPerCredit: Math.max(50, Number(m.tokens_per_credit || 1000)),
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
      if (!modelId) continue;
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
        tokensPerCredit: Math.max(50, Number(m.tokens_per_credit || 500)),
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
        const { _active, ...cleanFound } = found;
        pushUnique({
          ...cleanFound,
          name: customNick || cleanFound.nickname || cleanFound.name,
          nickname: customNick || cleanFound.nickname,
          tokensPerCredit: customTpc > 0 ? Math.max(50, customTpc) : cleanFound.tokensPerCredit,
          isDefault: Number(a.is_default || 0) === 1,
        });
      }
    } else {
      // Aucune affectation manuelle pour dkd-studio : exposer tous les modèles actifs configurés (externes + Workers AI)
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
    cachedD1Catalog = { fetchedAt: Date.now(), data: result };
    return result;
  } catch {
    return null;
  }
}

/**
 * Construit le catalogue unifié des moteurs IA actifs (lecture directe D1 `d1-studycloud`,
 * affectations `Applications IA -> dkd-studio`, surnoms admin, clés externes + Workers AI).
 */
export async function resolveStudioCatalog(env: Env): Promise<{
  models: StudioModelConfig[];
  maintenance: boolean;
}> {
  const d1Data = await loadStudioCatalogFromD1(env);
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

  // 1A. Catalogue prioritaire depuis D1 (partagé directement avec worker-tableaux-de-bord)
  if (d1Data) {
    for (const m of d1Data.models) pushUnique(m);
  } else if (Array.isArray(remote?.models)) {
    // 1B. Repli HTTP legacy uniquement si env.DB absent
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

  // Si l'admin a explicitement configuré les IA de `dkd-studio` dans Applications IA ET qu'au moins 1 IA est active,
  // respecter strictement sa sélection (sans réinjecter de modèles non souhaités) !
  const respectExplicitSelection = Boolean(d1Data?.hasExplicitAssignments && models.length > 0);

  // 2. Modèles Frontier additionnels si des clés secrètes Worker sont présentes (mode auto)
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

  // 3. Garantir toujours les modèles Workers AI actifs (si mode auto ou catalogue vide)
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

/**
 * Sélectionne la chaîne ordonnée de modèles candidats pour une étape d'agent.
 * Si un modèle Frontier externe (Claude / Gemini / DeepSeek / OpenRouter) est configuré,
 * Agent Delmas le priorise automatiquement puis bascule sur Workers AI 120B / Gemma 4.
 */
export type AgentTaskRole = "architect" | "coding" | "fast_fix";

export function selectCandidateModels(params: {
  catalog: StudioModelConfig[];
  requestedModelId: string;
  mode: string;
  hasImage: boolean;
  taskRole?: AgentTaskRole;
}): StudioModelConfig[] {
  const { catalog, requestedModelId, mode, hasImage, taskRole } = params;
  const req = String(requestedModelId || "agent-delmas").trim();

  if (req && req !== "agent-delmas") {
    const exact = catalog.find((m) => m.id === req || m.modelId === req);
    if (exact) {
      return [exact, ...catalog.filter((m) => m.id !== exact.id).slice(0, 2)];
    }
  }

  const defaultExplicit = catalog.find((m) => m.isDefault);
  const externals = catalog.filter((m) => m.provider !== "cloudflare");
  const cfCode = catalog.find((m) => m.modelId === WORKERS_AI_MODELS.REASONING_CODE);
  const cfVision = catalog.find((m) => m.modelId === WORKERS_AI_MODELS.TUTOR_VISION);
  const cfFast = catalog.find((m) => m.modelId === WORKERS_AI_MODELS.STRUCTURED_FAST);

  const ordered: StudioModelConfig[] = [];
  if (hasImage) {
    if (defaultExplicit?.supportsVision) ordered.push(defaultExplicit);
    ordered.push(...externals.filter((m) => m.supportsVision));
    if (cfVision) ordered.push(cfVision);
    if (cfCode) ordered.push(cfCode);
  } else if (mode === "lite" || taskRole === "fast_fix") {
    // Retouches rapides / corrections ciblées : rapide & économique en crédits
    if (cfFast) ordered.push(cfFast);
    if (defaultExplicit) ordered.push(defaultExplicit);
    if (cfCode) ordered.push(cfCode);
    ordered.push(...externals);
    if (cfVision) ordered.push(cfVision);
  } else {
    // Mode Agent Complet (architect / coding) :
    // 1. Modèle désigné par défaut par l'admin dans Applications IA -> DKD Studio (s'il existe)
    // 2. Modèles Frontier externes configurés (Claude / GPT / Gemini / DeepSeek / OpenRouter)
    // 3. Sur Workers AI : GPT-OSS 120B -> Gemma 4 26B -> GLM 4.7 Flash
    if (defaultExplicit) ordered.push(defaultExplicit);
    ordered.push(...externals);
    if (cfCode) ordered.push(cfCode);
    if (cfVision) ordered.push(cfVision);
    if (cfFast) ordered.push(cfFast);
    ordered.push(...catalog);
  }

  const seen = new Set<string>();
  return ordered.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
}

function safeParseJsonArgs(raw: any): Record<string, any> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  const str = String(raw || "").trim();
  if (!str) return {};
  try {
    const parsed = JSON.parse(str);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    // Tenter d'extraire un objet JSON entouré de texte
    const first = str.indexOf("{");
    const last = str.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        const parsed = JSON.parse(str.slice(first, last + 1));
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        return {};
      }
    }
    return {};
  }
}

const KNOWN_AGENT_TOOL_NAMES = new Set([
  "load_skill",
  "load_design_system",
  "list_public_apis",
  "search_media",
  "set_plan",
  "todo_write",
  "ask_user",
  "exit_plan_mode",
  "update_memory",
  "spawn_subagent",
  "list_files",
  "search_code",
  "read_file",
  "write_file",
  "edit_file",
  "multi_edit",
  "delete_file",
  "generate_image",
  "typecheck",
  "run_command",
  "get_server_logs",
  "start_preview",
  "inspect_and_test_preview",
  "finish",
]);

/**
 * Fallback robuste si un modèle Workers AI (GPT-OSS, Gemma 4, Llama...) renvoie des appels
 * d'outils dans le texte au lieu du champ natif `tool_calls` :
 *  - `<tool_call>{...}</tool_call>`
 *  - `<|tool_call>call:NAME{...}<|tool_call|>` (format natif Gemma 4)
 *  - JSON brut ou bloc ```json { "name": "write_file", "arguments": {...} } ``` (quirk connu GPT-OSS)
 */
function extractFallbackToolCalls(text: string): { cleanText: string; toolCalls: AgentToolCall[] } {
  const toolCalls: AgentToolCall[] = [];
  let clean = String(text || "");
  let idx = 0;

  const pushIfValid = (obj: any) => {
    if (!obj || typeof obj !== "object") return false;
    const name = String(obj.name || obj.function?.name || "").trim();
    if (!name || !KNOWN_AGENT_TOOL_NAMES.has(name)) return false;
    toolCalls.push({
      id: `tc_fb_${Date.now()}_${idx++}`,
      name,
      arguments: safeParseJsonArgs(obj.arguments ?? obj.args ?? obj.parameters ?? obj.function?.arguments ?? {}),
    });
    return true;
  };

  // 1. Balises <tool_call>...</tool_call>
  const tagRegex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(clean)) !== null) {
    pushIfValid(safeParseJsonArgs(m[1]));
  }
  if (toolCalls.length > 0) {
    return { cleanText: clean.replace(tagRegex, "").trim(), toolCalls };
  }

  // 2. Format Gemma 4 natif <|tool_call>call:NAME{...}<|tool_call|>
  const gemmaRegex = /<\|tool_call>call:([a-z_]+)(\{[\s\S]*?\})<\|tool_call\|>/gi;
  while ((m = gemmaRegex.exec(clean)) !== null) {
    const tName = String(m[1] || "").trim();
    if (KNOWN_AGENT_TOOL_NAMES.has(tName)) {
      toolCalls.push({
        id: `tc_g4_${Date.now()}_${idx++}`,
        name: tName,
        arguments: safeParseJsonArgs(m[2]),
      });
    }
  }
  if (toolCalls.length > 0) {
    return { cleanText: clean.replace(gemmaRegex, "").trim(), toolCalls };
  }

  // 3. Bloc JSON ou JSON brut fuité dans content (quirk GPT-OSS 120B)
  const fencedRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
  const candidates: string[] = [];
  while ((m = fencedRegex.exec(clean)) !== null) {
    if (m[1]) candidates.push(m[1].trim());
  }
  const trimmed = clean.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    candidates.push(trimmed);
  }
  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (Array.isArray(parsed)) {
        for (const item of parsed) pushIfValid(item);
      } else {
        pushIfValid(parsed);
      }
    } catch {
      // ignore non-JSON
    }
  }
  if (toolCalls.length > 0) {
    return { cleanText: "", toolCalls };
  }

  return { cleanText: clean, toolCalls };
}

/**
 * Parse universellement toutes les formes de réponses Cloudflare Workers AI `env.AI.run()` :
 *  - OpenAI Chat Completions (`choices[0].message`)
 *  - Objet enveloppé (`response: { role, content, tool_calls }`)
 *  - OpenAI Responses API (`output: [{ type: 'function_call' | 'message', ... }]`)
 *  - Format plat (`response: string`, `tool_calls: [...]`)
 */
function parseWorkersAiEnvelope(aiRes: any): {
  rawText: string;
  toolCalls: AgentToolCall[];
  promptTokens: number;
  completionTokens: number;
} {
  const toolCalls: AgentToolCall[] = [];
  const textParts: string[] = [];

  const pushRawTc = (tc: any, idx: number, finishReason?: string | null) => {
    const name = String(tc?.function?.name || tc?.name || "").trim();
    if (!name) return;
    const parsed = parseToolArgumentsWithTruncationCheck(
      tc?.function?.arguments ?? tc?.arguments ?? tc?.input ?? {},
      finishReason
    );
    toolCalls.push({
      id: String(tc?.id || tc?.call_id || `tc_ai_${Date.now()}_${idx}`),
      name,
      arguments: parsed.args,
      ...(parsed.truncated ? { truncated: true, parseError: parsed.parseError } : {}),
    });
  };

  const finishReason: string | null =
    aiRes?.status === "incomplete"
      ? "length"
      : aiRes?.choices?.[0]?.finish_reason || aiRes?.stop_reason || null;

  // Format A : OpenAI Responses API (`output: [...]`, ex: @cf/openai/gpt-oss-120b)
  if (Array.isArray(aiRes?.output)) {
    for (const item of aiRes.output) {
      if (item?.type === "function_call" && item?.name) {
        pushRawTc(item, toolCalls.length, finishReason);
      } else if (item?.type === "message" && Array.isArray(item.content)) {
        for (const part of item.content) {
          if ((part?.type === "output_text" || part?.type === "text") && typeof part?.text === "string") {
            textParts.push(part.text);
          }
        }
      }
    }
    if (typeof aiRes?.output_text === "string" && aiRes.output_text.trim() && textParts.length === 0) {
      textParts.push(aiRes.output_text);
    }
  }

  // Format B : Standard OpenAI `choices[0].message`
  const choiceMsg = aiRes?.choices?.[0]?.message;
  if (choiceMsg) {
    if (typeof choiceMsg.content === "string" && choiceMsg.content.trim()) {
      textParts.push(choiceMsg.content);
    }
    if (Array.isArray(choiceMsg.tool_calls)) {
      choiceMsg.tool_calls.forEach((tc: any, i: number) => pushRawTc(tc, i, finishReason));
    }
  }

  // Format C : `response` est un objet `{ role, content, tool_calls }` ou une chaîne
  if (aiRes?.response && typeof aiRes.response === "object" && !Array.isArray(aiRes.response)) {
    if (typeof aiRes.response.content === "string" && aiRes.response.content.trim()) {
      textParts.push(aiRes.response.content);
    }
    if (Array.isArray(aiRes.response.tool_calls)) {
      aiRes.response.tool_calls.forEach((tc: any, i: number) => pushRawTc(tc, i, finishReason));
    }
  } else if (typeof aiRes?.response === "string" && aiRes.response.trim()) {
    textParts.push(aiRes.response);
  }

  // Format D : `tool_calls` à la racine
  if (toolCalls.length === 0 && Array.isArray(aiRes?.tool_calls)) {
    aiRes.tool_calls.forEach((tc: any, i: number) => pushRawTc(tc, i, finishReason));
  }

  const promptTokens = Number(aiRes?.usage?.prompt_tokens || aiRes?.usage?.input_tokens || 0);
  const completionTokens = Number(aiRes?.usage?.completion_tokens || aiRes?.usage?.output_tokens || 0);

  return {
    rawText: textParts.join("\n").trim(),
    toolCalls,
    promptTokens,
    completionTokens,
  };
}

async function callAnthropicMessages(params: {
  model: StudioModelConfig;
  messages: LlmTurnMessage[];
  tools: AgentToolSpec[];
  temperature: number;
  onStreamEvent?: (ev: LlmStreamEvent) => void;
  deadlineMs?: number;
}): Promise<LlmTurnResult> {
  const { model, messages, tools, temperature, onStreamEvent, deadlineMs } = params;
  const systemText = messages
    .filter((m) => m.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))
    .join("\n\n");

  // Fusion stricte des `tool_result` consécutifs dans un seul message `user` (évite HTTP 400 Anthropic)
  const anthMessages = normalizeAnthropicMessages(messages, safeParseJsonArgs);
  const mappedTools = tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }));

  // Phase 4 — Prompt Caching Anthropic : met en cache systemPrompt + outils + préfixe conversationnel (-70 % à -90 % coût)
  const cachedFields = buildAnthropicCachedFields({
    systemText,
    tools: mappedTools,
    messages: anthMessages,
  });

  const wantStream = Boolean(onStreamEvent);
  const anthBody: Record<string, any> = {
    model: model.modelId,
    max_tokens: Math.min(model.outputLimit || 16384, 16384),
    temperature,
    system: cachedFields.system,
    messages: cachedFields.messages,
    ...(wantStream ? { stream: true } : {}),
  };
  if (cachedFields.tools && cachedFields.tools.length > 0) {
    anthBody.tools = cachedFields.tools;
  }

  const res = await fetchWithTimeoutAndRetry(
    model.apiUrl,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": model.apiToken,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(anthBody),
    },
    wantStream ? LLM_STREAM_TIMEOUT_MS : LLM_CALL_TIMEOUT_MS,
    1,
    deadlineMs
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Anthropic HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  // Phase 7 — Vrai streaming SSE token-par-token + thinking_delta + progression outils (niveau Claude Code)
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (wantStream && res.body && contentType.includes("text/event-stream")) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const textParts: string[] = [];
    const thinkingParts: string[] = [];
    const blockMap = new Map<
      number,
      { type: string; id: string; name: string; inputJson: string }
    >();
    let stopReason: string | null = null;
    let streamError: string | null = null;
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheCreationTokens = 0;

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) return;
      const payloadStr = line.slice(5).trim();
      if (!payloadStr || payloadStr === "[DONE]") return;
      let ev: any;
      try {
        ev = JSON.parse(payloadStr);
      } catch {
        return;
      }

      if (ev.type === "error") {
        streamError = String(ev.error?.message || ev.message || "Erreur SSE Anthropic");
        return;
      }
      if (ev.type === "message_start" && ev.message?.usage) {
        inputTokens = Number(ev.message.usage.input_tokens || 0);
        cacheReadTokens = Number(ev.message.usage.cache_read_input_tokens || 0);
        cacheCreationTokens = Number(ev.message.usage.cache_creation_input_tokens || 0);
      } else if (ev.type === "content_block_start" && ev.content_block) {
        const idx = Number(ev.index ?? 0);
        const cb = ev.content_block;
        blockMap.set(idx, {
          type: String(cb.type || ""),
          id: String(cb.id || `tc_${Date.now()}_${idx}`),
          name: String(cb.name || ""),
          inputJson: "",
        });
        if (cb.type === "tool_use" && cb.name) {
          onStreamEvent?.({ type: "tool_progress", toolName: String(cb.name) });
        }
      } else if (ev.type === "content_block_delta" && ev.delta) {
        const idx = Number(ev.index ?? 0);
        const delta = ev.delta;
        if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
          thinkingParts.push(delta.thinking);
          onStreamEvent?.({ type: "thinking_delta", text: delta.thinking });
        } else if (delta.type === "text_delta" && typeof delta.text === "string") {
          textParts.push(delta.text);
          onStreamEvent?.({ type: "text_delta", text: delta.text });
        } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
          const blk = blockMap.get(idx);
          if (blk) blk.inputJson += delta.partial_json;
        }
      } else if (ev.type === "message_delta") {
        if (ev.delta?.stop_reason) stopReason = String(ev.delta.stop_reason);
        if (ev.usage?.output_tokens) outputTokens = Number(ev.usage.output_tokens);
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const l of lines) processLine(l);
      }
      if (buffer.trim()) processLine(buffer);
    } finally {
      reader.releaseLock();
    }

    const hitMaxTokens = stopReason === "max_tokens";
    const toolCalls: AgentToolCall[] = [];
    for (const blk of blockMap.values()) {
      if (blk.type === "tool_use" && blk.name) {
        const parsed = parseToolArgumentsWithTruncationCheck(blk.inputJson || "{}", stopReason);
        toolCalls.push({
          id: blk.id,
          name: blk.name,
          arguments: parsed.args,
          ...(hitMaxTokens || parsed.truncated ? { truncated: true, parseError: parsed.parseError } : {}),
        });
      }
    }

    if (streamError && toolCalls.length === 0 && !stopReason) {
      throw new Error(`Anthropic SSE error: ${streamError}`);
    }

    const effectivePromptTokens = computeEffectivePromptTokens({
      inputTokens,
      cacheReadTokens,
      cacheCreationTokens,
    });

    return {
      text: textParts.join("").trim(),
      thinking: thinkingParts.join("").trim() || undefined,
      toolCalls,
      modelUsed: model.modelId,
      providerUsed: model.provider,
      tokensPerCredit: model.tokensPerCredit,
      promptTokens: effectivePromptTokens,
      completionTokens: outputTokens,
      cachedPromptTokens: cacheReadTokens,
    };
  }

  const data: any = await res.json();
  const hitMaxTokens = data?.stop_reason === "max_tokens";
  const blocks: any[] = Array.isArray(data?.content) ? data.content : [];
  const textParts: string[] = [];
  const thinkingParts: string[] = [];
  const toolCalls: AgentToolCall[] = [];
  for (const b of blocks) {
    if (b.type === "thinking" && b.thinking) thinkingParts.push(b.thinking);
    if (b.type === "text" && b.text) textParts.push(b.text);
    if (b.type === "tool_use" && b.name) {
      const parsed = parseToolArgumentsWithTruncationCheck(b.input, data?.stop_reason);
      toolCalls.push({
        id: b.id || `tc_${Date.now()}_${toolCalls.length}`,
        name: b.name,
        arguments: parsed.args,
        ...(hitMaxTokens || parsed.truncated ? { truncated: true, parseError: parsed.parseError } : {}),
      });
    }
  }

  const cacheReadTokens = Number(data?.usage?.cache_read_input_tokens || 0);
  const effectivePromptTokens = computeEffectivePromptTokens({
    inputTokens: Number(data?.usage?.input_tokens || 0),
    cacheReadTokens,
    cacheCreationTokens: Number(data?.usage?.cache_creation_input_tokens || 0),
  });

  return {
    text: textParts.join("\n").trim(),
    thinking: thinkingParts.join("\n").trim() || undefined,
    toolCalls,
    modelUsed: model.modelId,
    providerUsed: model.provider,
    tokensPerCredit: model.tokensPerCredit,
    promptTokens: effectivePromptTokens,
    completionTokens: Number(data?.usage?.output_tokens || 0),
    cachedPromptTokens: cacheReadTokens,
  };
}

/**
 * Exécute un tour d'appel LLM avec support complet du Tool-Calling natif
 * (OpenAI-compatible : Cloudflare Workers AI, OpenRouter, OpenAI, DeepSeek, Gemini ; + Anthropic).
 */
export async function runLlmAgentTurn(params: {
  env: Env;
  candidates: StudioModelConfig[];
  messages: LlmTurnMessage[];
  tools: AgentToolSpec[];
  temperature?: number;
  turnBudgetMs?: number;
  onStreamEvent?: (ev: LlmStreamEvent) => void;
}): Promise<LlmTurnResult> {
  const {
    env,
    candidates,
    messages,
    tools,
    temperature = 0.25,
    turnBudgetMs = LLM_TURN_BUDGET_MS,
    onStreamEvent,
  } = params;
  const turnDeadline = Date.now() + Math.max(10_000, turnBudgetMs);
  const openAiTools = tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  let lastErr = "Aucun modèle disponible";

  for (const model of candidates) {
    const remainingTurnMs = turnDeadline - Date.now();
    if (remainingTurnMs < 4_000) {
      lastErr = `Budget temps global (${Math.round(turnBudgetMs / 1000)}s) atteint (${lastErr})`;
      break;
    }
    const perCallTimeout = Math.max(4_000, Math.min(LLM_CALL_TIMEOUT_MS, remainingTurnMs));
    try {
      if (model.provider === "anthropic") {
        return await callAnthropicMessages({
          model,
          messages,
          tools,
          temperature,
          onStreamEvent,
          deadlineMs: turnDeadline,
        });
      }

      // Préparer messages texte pur si modèle non-vision
      const payloadMessages = model.supportsVision
        ? messages
        : messages.map((m) => {
            if (Array.isArray(m.content)) {
              const txt = m.content
                .filter((p: any) => p?.type === "text")
                .map((p: any) => p.text)
                .join("\n");
              return { ...m, content: txt || "(image jointe)" };
            }
            return m;
          });

      // Voie 1 : Binding natif Workers AI (`env.AI.run`) si pas de CF_AI_TOKEN REST
      if (model.provider === "cloudflare" && !model.apiToken && env.AI) {
        const isGptOss = model.modelId.includes("gpt-oss");
        let aiRes: any = null;

        if (isGptOss) {
          // @cf/openai/gpt-oss-120b utilise l'API Responses (`input` + `tools` plats + `reasoning`)
          const inputItems: any[] = [];
          for (const m of payloadMessages) {
            if (m.role === "tool") {
              inputItems.push({
                role: "user",
                content: `[Résultat outil ${m.name || "tool"}]: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
              });
            } else if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
              const summary = m.tool_calls
                .map((tc) => `${tc.function.name}(${tc.function.arguments.slice(0, 200)})`)
                .join(", ");
              inputItems.push({
                role: "assistant",
                content: `${typeof m.content === "string" ? m.content : ""}\n[Appels outils exécutés: ${summary}]`.trim(),
              });
            } else {
              inputItems.push({
                role: m.role === "system" ? "developer" : m.role,
                content: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
              });
            }
          }
          const respPayload: Record<string, any> = {
            input: inputItems,
            reasoning: { effort: "low" },
            max_output_tokens: Math.min(model.outputLimit || 8192, 12288),
          };
          if (tools.length > 0) {
            respPayload.tools = tools.map((t) => ({
              type: "function",
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            }));
          }
          aiRes = await runWithTimeout(env.AI.run(model.modelId, respPayload), perCallTimeout, model.modelId);
        } else {
          // Normaliser les messages multi-tours pour les templates Workers AI (Gemma 4 / GLM 4.7 / Llama)
          const normalizedMessages = payloadMessages.map((m) => {
            if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
              return {
                ...m,
                content: typeof m.content === "string" && m.content.trim() ? m.content : null,
              };
            }
            return m;
          });
          const cfPayload: Record<string, any> = {
            messages: normalizedMessages,
            temperature,
            max_tokens: Math.min(model.outputLimit || 8192, 12288),
          };
          if (openAiTools.length > 0) {
            cfPayload.tools = openAiTools;
          }
          try {
            aiRes = await runWithTimeout(env.AI.run(model.modelId, cfPayload), perCallTimeout, model.modelId);
          } catch (nativeErr: any) {
            const isTimeout = /timeout|aborted/i.test(String(nativeErr?.message || ""));
            if (isTimeout) throw nativeErr;
            // Si le template Jinja d'un modèle Workers AI rejette `role: "tool"` / `tool_calls`,
            // réessayer immédiatement avec un historique aplati propre en assistant/user.
            const hasToolRole = normalizedMessages.some((m) => m.role === "tool" || (m.role === "assistant" && m.tool_calls));
            if (!hasToolRole) throw nativeErr;
            const flatMessages = normalizedMessages.map((m) => {
              if (m.role === "tool") {
                return {
                  role: "user",
                  content: `[Résultat outil ${m.name || "tool"}]: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
                };
              }
              if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
                const callsDesc = m.tool_calls
                  .map((tc) => `${tc.function.name}(${tc.function.arguments.slice(0, 180)})`)
                  .join(", ");
                return {
                  role: "assistant",
                  content: `${typeof m.content === "string" && m.content ? m.content + "\n" : ""}[Outils appelés: ${callsDesc}]`,
                };
              }
              return {
                role: m.role,
                content: m.content ?? "",
              };
            });
            const retryTimeout = Math.max(4_000, Math.min(perCallTimeout, turnDeadline - Date.now()));
            aiRes = await runWithTimeout(
              env.AI.run(model.modelId, {
                ...cfPayload,
                messages: flatMessages,
              }),
              retryTimeout,
              model.modelId
            );
          }
        }

        const parsedEnv = parseWorkersAiEnvelope(aiRes);
        let finalText = parsedEnv.rawText;
        let toolCalls = parsedEnv.toolCalls;

        if (toolCalls.length === 0 && finalText) {
          const fb = extractFallbackToolCalls(finalText);
          finalText = fb.cleanText;
          toolCalls = fb.toolCalls;
        }

        if (finalText || toolCalls.length > 0) {
          return {
            text: finalText,
            toolCalls,
            modelUsed: model.modelId,
            providerUsed: "cloudflare-binding",
            tokensPerCredit: model.tokensPerCredit,
            promptTokens: parsedEnv.promptTokens,
            completionTokens: parsedEnv.completionTokens,
          };
        }
        lastErr = `Réponse vide Workers AI binding (${model.modelId})`;
        continue;
      }

      // Voie 2 : REST OpenAI-compatible (Cloudflare AI REST, OpenRouter, DeepSeek, OpenAI, Gemini, Custom)
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (model.apiToken) {
        headers.Authorization = `Bearer ${model.apiToken}`;
      }
      if (model.provider === "openrouter") {
        headers["HTTP-Referer"] = "https://studycloud.delmaskouassidibi.workers.dev";
        headers["X-Title"] = "DKD Studio — StudyCloud";
      }

      // Phase 4 — Activer le Prompt Caching Anthropic via OpenRouter pour les modèles Claude
      const isOpenRouterClaude = model.provider === "openrouter" && /claude/i.test(model.modelId);
      const restMessages = isOpenRouterClaude
        ? payloadMessages.map((m, idx) =>
            idx === 0 && m.role === "system" && typeof m.content === "string" && m.content.length >= 1024
              ? {
                  ...m,
                  content: [{ type: "text", text: m.content, cache_control: { type: "ephemeral" } }],
                }
              : m
          )
        : payloadMessages;

      const wantOpenAiStream =
        Boolean(onStreamEvent) &&
        (model.provider === "openrouter" ||
          model.provider === "openai" ||
          model.provider === "deepseek" ||
          model.provider === "google");

      const restPayload: Record<string, any> = {
        model: model.modelId,
        messages: restMessages,
        temperature,
        max_tokens: Math.min(model.outputLimit || 16384, 16384),
        ...(wantOpenAiStream ? { stream: true, stream_options: { include_usage: true } } : {}),
      };
      if (openAiTools.length > 0) {
        restPayload.tools = openAiTools;
        restPayload.tool_choice = "auto";
      }

      let res = await fetchWithTimeoutAndRetry(
        model.apiUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify(restPayload),
        },
        wantOpenAiStream ? Math.max(perCallTimeout, LLM_STREAM_TIMEOUT_MS) : perCallTimeout,
        1,
        turnDeadline
      );

      // Secours transparent si un fournisseur rejette `stream_options` ou `stream: true`
      if (!res.ok && wantOpenAiStream && (res.status === 400 || res.status === 422)) {
        const fallbackPayload = { ...restPayload };
        delete fallbackPayload.stream;
        delete fallbackPayload.stream_options;
        res = await fetchWithTimeoutAndRetry(
          model.apiUrl,
          {
            method: "POST",
            headers,
            body: JSON.stringify(fallbackPayload),
          },
          perCallTimeout,
          0,
          turnDeadline
        );
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        lastErr = `${model.provider}/${model.modelId} HTTP ${res.status}: ${errBody.slice(0, 180)}`;
        continue;
      }

      const resContentType = (res.headers.get("content-type") || "").toLowerCase();
      if (wantOpenAiStream && res.body && resContentType.includes("text/event-stream")) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuf = "";
        const textChunks: string[] = [];
        const thinkingChunks: string[] = [];
        const tcMap = new Map<number, { id: string; name: string; arguments: string }>();
        const announcedTools = new Set<number>();
        let finishReason: string | null = null;
        let streamError: string | null = null;
        let rawPromptTokens = 0;
        let completionTokens = 0;
        let cachedTokens = 0;

        const handleSseLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) return;
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === "[DONE]") return;
          let chunk: any;
          try {
            chunk = JSON.parse(dataStr);
          } catch {
            return;
          }
          if (chunk.error) {
            streamError = String(chunk.error?.message || chunk.error || "Erreur SSE fournisseur");
            return;
          }
          if (chunk.usage) {
            rawPromptTokens = Number(chunk.usage.prompt_tokens || rawPromptTokens);
            completionTokens = Number(chunk.usage.completion_tokens || completionTokens);
            cachedTokens = Number(
              chunk.usage.prompt_tokens_details?.cached_tokens ||
                chunk.usage.cache_read_input_tokens ||
                cachedTokens
            );
          }
          const choice = chunk.choices?.[0];
          if (!choice) return;
          if (choice.finish_reason) finishReason = String(choice.finish_reason);
          const delta = choice.delta || {};
          const rDelta =
            typeof delta.reasoning_content === "string"
              ? delta.reasoning_content
              : typeof delta.reasoning === "string"
                ? delta.reasoning
                : "";
          if (rDelta) {
            thinkingChunks.push(rDelta);
            onStreamEvent?.({ type: "thinking_delta", text: rDelta });
          }
          if (typeof delta.content === "string" && delta.content) {
            textChunks.push(delta.content);
            onStreamEvent?.({ type: "text_delta", text: delta.content });
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tcDelta of delta.tool_calls) {
              const idx = Number(tcDelta.index ?? 0);
              const existing = tcMap.get(idx) || {
                id: String(tcDelta.id || `tc_${Date.now()}_${idx}`),
                name: "",
                arguments: "",
              };
              if (tcDelta.id) existing.id = String(tcDelta.id);
              if (tcDelta.function?.name) {
                existing.name += String(tcDelta.function.name);
                if (!announcedTools.has(idx) && existing.name.trim()) {
                  announcedTools.add(idx);
                  onStreamEvent?.({ type: "tool_progress", toolName: existing.name.trim() });
                }
              }
              if (tcDelta.function?.arguments) {
                existing.arguments += String(tcDelta.function.arguments);
              }
              tcMap.set(idx, existing);
            }
          }
        };

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            sseBuf += decoder.decode(value, { stream: true });
            const lines = sseBuf.split("\n");
            sseBuf = lines.pop() || "";
            for (const l of lines) handleSseLine(l);
          }
          if (sseBuf.trim()) handleSseLine(sseBuf);
        } finally {
          reader.releaseLock();
        }

        const rawText = textChunks.join("").trim();
        const thinkingText = thinkingChunks.join("").trim();
        let toolCalls: AgentToolCall[] = Array.from(tcMap.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([, tc]) => {
            const parsed = parseToolArgumentsWithTruncationCheck(tc.arguments, finishReason);
            return {
              id: tc.id,
              name: tc.name.trim(),
              arguments: parsed.args,
              ...(parsed.truncated ? { truncated: true, parseError: parsed.parseError } : {}),
            };
          })
          .filter((tc) => Boolean(tc.name));

        let finalText = rawText;
        if (toolCalls.length === 0 && rawText) {
          const fb = extractFallbackToolCalls(rawText);
          finalText = fb.cleanText;
          toolCalls = fb.toolCalls;
        }

        if (streamError && toolCalls.length === 0 && !finishReason) {
          lastErr = `${model.provider}/${model.modelId} SSE error: ${String(streamError).slice(0, 180)}`;
          continue;
        }

        if (finalText || toolCalls.length > 0) {
          const uncachedTokens = Math.max(0, rawPromptTokens - cachedTokens);
          const effectivePromptTokens =
            cachedTokens > 0
              ? computeEffectivePromptTokens({ inputTokens: uncachedTokens, cacheReadTokens: cachedTokens })
              : rawPromptTokens;
          return {
            text: finalText,
            thinking: thinkingText || undefined,
            toolCalls,
            modelUsed: model.modelId,
            providerUsed: model.provider,
            tokensPerCredit: model.tokensPerCredit,
            promptTokens: effectivePromptTokens,
            completionTokens,
            cachedPromptTokens: cachedTokens,
          };
        }
        lastErr = `${model.modelId}: réponse stream vide`;
        continue;
      }

      const data: any = await res.json().catch(() => null);
      const choice = data?.choices?.[0] || {};
      const finishReason: string | null = choice?.finish_reason || null;
      const msg = choice?.message || {};
      const rawText = typeof msg.content === "string" ? msg.content.trim() : String(data?.result?.response || "").trim();
      const thinkingText =
        typeof msg.reasoning_content === "string"
          ? msg.reasoning_content.trim()
          : typeof msg.reasoning === "string"
            ? msg.reasoning.trim()
            : "";
      const rawToolCalls: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];

      let toolCalls: AgentToolCall[] = rawToolCalls
        .map((tc: any, i: number) => {
          const parsed = parseToolArgumentsWithTruncationCheck(
            tc.function?.arguments ?? tc.arguments,
            finishReason
          );
          return {
            id: String(tc.id || `tc_${Date.now()}_${i}`),
            name: String(tc.function?.name || tc.name || "").trim(),
            arguments: parsed.args,
            ...(parsed.truncated ? { truncated: true, parseError: parsed.parseError } : {}),
          };
        })
        .filter((tc) => Boolean(tc.name));

      let finalText = rawText;
      if (toolCalls.length === 0 && rawText) {
        const fb = extractFallbackToolCalls(rawText);
        finalText = fb.cleanText;
        toolCalls = fb.toolCalls;
      }

      if (finalText || toolCalls.length > 0) {
        const rawPromptTokens = Number(data?.usage?.prompt_tokens || 0);
        const cachedTokens = Number(
          data?.usage?.prompt_tokens_details?.cached_tokens || data?.usage?.cache_read_input_tokens || 0
        );
        const uncachedTokens = Math.max(0, rawPromptTokens - cachedTokens);
        const effectivePromptTokens =
          cachedTokens > 0
            ? computeEffectivePromptTokens({ inputTokens: uncachedTokens, cacheReadTokens: cachedTokens })
            : rawPromptTokens;
        return {
          text: finalText,
          thinking: thinkingText || undefined,
          toolCalls,
          modelUsed: model.modelId,
          providerUsed: model.provider,
          tokensPerCredit: model.tokensPerCredit,
          promptTokens: effectivePromptTokens,
          completionTokens: Number(data?.usage?.completion_tokens || 0),
          cachedPromptTokens: cachedTokens,
        };
      }
      lastErr = `${model.modelId}: réponse vide`;
    } catch (e: any) {
      lastErr = `${model.modelId}: ${e?.message || "erreur réseau"}`;
    }
  }

  throw new Error(`Tous les moteurs IA ont échoué (${lastErr})`);
}
