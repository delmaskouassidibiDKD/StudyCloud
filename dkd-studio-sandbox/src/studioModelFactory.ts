/**
 * ============================================================================
 * DKD STUDIO — PHASE 2 : FABRIQUE UNIFIÉE DE MODÈLES AI SDK v7
 * ============================================================================
 * Relie le catalogue dynamique D1 du Tableau de Bord StudyCloud (`resolveStudioCatalog`)
 * aux providers officiels AI SDK v7 / Cloudflare Agents SDK :
 *  - Workers AI natif : `createAI({ binding: env.AI })` de `agents/models/ai-sdk`
 *    (avec `sessionAffinity` pour optimiser le cache de préfixe KV)
 *  - Anthropic direct : `@ai-sdk/anthropic`
 *  - OpenRouter & OpenAI-compatibles (OpenAI, DeepSeek, Gemini, Groq, Mistral, xAI, Together) :
 *    `@ai-sdk/openai-compatible` avec `includeUsage: true`
 * ============================================================================
 */

import type { LanguageModelV4 } from "@ai-sdk/provider";
import { createAI } from "agents/models/ai-sdk";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Env, StudioModelConfig } from "./types";
import { resolveStudioCatalog, WORKERS_AI_MODELS } from "./llmProvider";
import { resolveProviderBaseUrl } from "./studioAgentPolicy";

export type StudioPowerLevel = "standard" | "puissant" | "ultra";

export function normalizeStudioPowerLevel(raw: unknown): StudioPowerLevel {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "ultra" || val === "high" || val === "max" || val === "3") return "ultra";
  if (val === "puissant" || val === "powerful" || val === "medium" || val === "2") return "puissant";
  return "standard";
}

export interface ResolvedStudioModel {
  model: LanguageModelV4;
  config: StudioModelConfig;
  displayName: string;
  fallbackModel?: LanguageModelV4;
  fallbackConfig?: StudioModelConfig;
}

/**
 * Construit un `LanguageModelV4` AI SDK v7 depuis une entrée `StudioModelConfig`.
 */
export function instantiateLanguageModelFromConfig(
  env: Env,
  config: StudioModelConfig,
  options?: { sessionAffinity?: string; powerLevel?: StudioPowerLevel }
): LanguageModelV4 {
  if (config.provider === "cloudflare") {
    const cfAi = createAI({ binding: env.AI });
    const fallbackIds: string[] = [];
    if (config.modelId !== WORKERS_AI_MODELS.TUTOR_VISION) {
      fallbackIds.push(WORKERS_AI_MODELS.TUTOR_VISION);
    }
    if (config.modelId !== WORKERS_AI_MODELS.FALLBACK_TEXT) {
      fallbackIds.push(WORKERS_AI_MODELS.FALLBACK_TEXT);
    }
    return cfAi.languageModel(config.modelId, {
      ...(options?.sessionAffinity ? { sessionAffinity: options.sessionAffinity } : {}),
      ...(fallbackIds.length > 0 ? { fallback: fallbackIds as any } : {}),
    });
  }

  const baseURL = resolveProviderBaseUrl(config);
  const apiKey = String(config.apiToken || "").trim();

  if (config.provider === "anthropic") {
    const anthropic = createAnthropic({
      apiKey,
      baseURL,
    });
    return anthropic.languageModel(config.modelId);
  }

  const extraHeaders: Record<string, string> = {};
  if (config.provider === "openrouter") {
    extraHeaders["HTTP-Referer"] = "https://studycloud.dkd-technologies.com";
    extraHeaders["X-Title"] = "StudyCloud DKD Studio";
  }

  const shouldInjectOpenRouterReasoning =
    config.provider === "openrouter" && Boolean(config.supportsPowerLevels) && Boolean(options?.powerLevel);

  const openRouterReasoningFetch: typeof fetch | undefined = shouldInjectOpenRouterReasoning
    ? async (input, init) => {
        if (init && typeof init.body === "string") {
          try {
            const parsed = JSON.parse(init.body);
            const lvl = normalizeStudioPowerLevel(options?.powerLevel);
            if (lvl === "ultra") {
              parsed.reasoning = { effort: "high" };
            } else if (lvl === "puissant") {
              parsed.reasoning = { effort: "medium" };
            } else {
              parsed.reasoning = { enabled: false };
            }
            return fetch(input, { ...init, body: JSON.stringify(parsed) });
          } catch {
            // Repli sûr si body non-JSON
          }
        }
        return fetch(input, init);
      }
    : undefined;

  const provider = createOpenAICompatible({
    name: config.provider,
    baseURL,
    apiKey,
    headers: Object.keys(extraHeaders).length > 0 ? extraHeaders : undefined,
    includeUsage: true,
    ...(openRouterReasoningFetch ? { fetch: openRouterReasoningFetch } : {}),
  });

  return provider.chatModel(config.modelId);
}

/**
 * Sélectionne le modèle actif dans le catalogue D1 StudyCloud (respecte strictement
 * les IA activées dans « Applications IA » + surnoms admin + Agent Delmas par défaut).
 */
export async function resolveStudioLanguageModel(
  env: Env,
  requestedModelId?: string | null,
  options?: {
    sessionAffinity?: string;
    appId?: string;
    fallbackAppIds?: string[];
    strictDashboardOnly?: boolean;
    powerLevel?: StudioPowerLevel;
  }
): Promise<ResolvedStudioModel> {
  const catalog = await resolveStudioCatalog(env, {
    appId: options?.appId,
    fallbackAppIds: options?.fallbackAppIds,
    strictDashboardOnly: options?.strictDashboardOnly,
  });
  const reqId = String(requestedModelId || "").trim();

  const usable = catalog.models.filter((m) => {
    if (m.provider === "cloudflare") return Boolean(env.AI);
    return Boolean(String(m.apiToken || "").trim());
  });

  let selected: StudioModelConfig | undefined;
  if (reqId && reqId !== "auto" && reqId !== "agent-delmas") {
    selected = usable.find(
      (m) => m.id === reqId || m.modelId === reqId || (m.nickname && m.nickname === reqId)
    );
  }

  if (!selected) {
    selected =
      usable.find((m) => m.isDefault) ||
      usable.find((m) => m.provider !== "cloudflare" && m.supportsTools !== false) ||
      usable.find((m) => m.modelId === WORKERS_AI_MODELS.REASONING_CODE) ||
      usable[0];
  }

  if (!selected) {
    if (options?.strictDashboardOnly) {
      throw new Error("NO_ENABLED_MODEL_IN_DASHBOARD: Aucun modèle IA n'est actuellement activé dans le tableau de bord pour ce menu.");
    }
    selected = {
      id: WORKERS_AI_MODELS.REASONING_CODE,
      modelId: WORKERS_AI_MODELS.REASONING_CODE,
      name: "Agent Delmas (GPT-OSS 120B)",
      provider: "cloudflare",
      apiUrl: "",
      apiToken: "",
      accountId: env.CF_ACCOUNT_ID || "",
      contextWindow: 128000,
      outputLimit: 16384,
      tokensPerCredit: 2000,
      isDefault: true,
      supportsVision: false,
      supportsTools: true,
    };
  }

  const fallbackConfig =
    usable.find((m) => m.id !== selected!.id && m.provider === "cloudflare") ||
    (!options?.strictDashboardOnly && selected.provider !== "cloudflare"
      ? {
          id: WORKERS_AI_MODELS.TUTOR_VISION,
          modelId: WORKERS_AI_MODELS.TUTOR_VISION,
          name: "Agent Delmas (Secours Workers AI)",
          provider: "cloudflare" as const,
          apiUrl: "",
          apiToken: "",
          accountId: env.CF_ACCOUNT_ID || "",
          contextWindow: 128000,
          outputLimit: 16384,
          tokensPerCredit: 2000,
          supportsVision: true,
          supportsTools: true,
        }
      : undefined);

  const displayName = String(selected.nickname || selected.name || "Agent Delmas").trim();

  return {
    model: instantiateLanguageModelFromConfig(env, selected, options),
    config: selected,
    displayName,
    fallbackConfig,
    fallbackModel: fallbackConfig
      ? instantiateLanguageModelFromConfig(env, fallbackConfig, options)
      : undefined,
  };
}

/**
 * Modèle rapide Workers AI dédié au sous-agent de diagnostic (`delegate_debugger`).
 */
export function buildDebugSubagentModel(env: Env, sessionAffinity?: string): LanguageModelV4 {
  const cfAi = createAI({ binding: env.AI });
  return cfAi.languageModel(WORKERS_AI_MODELS.STRUCTURED_FAST, {
    ...(sessionAffinity ? { sessionAffinity } : {}),
    fallback: [WORKERS_AI_MODELS.TUTOR_VISION, WORKERS_AI_MODELS.FALLBACK_TEXT] as any,
  });
}
