/**
 * ============================================================================
 * DKD STUDIO — PHASE 2 : POLITIQUES PURES DE STUDIOAGENT (HITL, PROVIDERS, CRÉDITS)
 * ============================================================================
 * Module pur sans aucun import `cloudflare:workers` :
 *  - 100 % testable unitairement sous Node (`tsx --test`)
 *  - Définit la matrice native Human-in-the-Loop (`needsApproval`) pour
 *    `delete_file` et `run_command` selon le `permissionMode`
 *  - Résout les URLs canoniques de base pour `@ai-sdk/openai-compatible` / `@ai-sdk/anthropic`
 *  - Calcule exactement les crédits consommés par tour selon le modèle réel
 * ============================================================================
 */

import { StudioModelConfig } from "./types";
import { assertSafeShellCommand } from "./phase1Guards";

export type StudioPermissionMode = "plan" | "ask" | "auto_edit" | "full_auto";

export const STUDIO_FLUX_IMAGE_CREDITS = 0.35;
export const STUDIO_BROWSER_QA_CREDITS = 0.25;

export function normalizeStudioPermissionMode(raw: unknown): StudioPermissionMode {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "plan" || s === "ask" || s === "auto_edit" || s === "full_auto") {
    return s;
  }
  return "auto_edit";
}

/**
 * Indique si `delete_file` doit suspendre le flux via AI SDK `needsApproval`
 * pour demander une approbation explicite à l'utilisateur dans l'interface.
 */
export function shouldRequireDeleteApproval(mode: StudioPermissionMode): boolean {
  return mode !== "full_auto";
}

const ALWAYS_CONFIRM_SHELL_PATTERNS: RegExp[] = [
  /\brm\s+-[a-z]*[rf][a-z]*\b/i,
  /\brm\s+/i,
  /\bgit\s+(?:push|reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--\s+\.)\b/i,
  /\b(?:wrangler|vercel|netlify)\s+deploy\b/i,
  /\b(?:curl|wget)\b/i,
  /\bchmod\b|\bchown\b|\bkillall\b|\bpkill\b/i,
  /\bnpm\s+(?:publish|unpublish)\b/i,
];

const SAFE_AUTO_EDIT_SHELL_PREFIXES: RegExp[] = [
  /^(?:ls|pwd|cat|head|tail|wc|find|grep|rg|which|echo)\b/i,
  /^npm\s+run\s+(?:build|typecheck|check|lint|test)\b/i,
  /^npm\s+(?:test|-v|--version)\b/i,
  /^npx\s+(?:tsc\s+--noEmit|vite\s+build|vitest\s+run)\b/i,
  /^node\s+(?:-v|--version)\b/i,
  /^python3?\s+(?:--version|-V|main\.py)\b/i,
  /^git\s+(?:status|diff|log|branch|show)\b/i,
];

/**
 * Détermine si `run_command` doit passer par la validation humaine native (`needsApproval`).
 * - Mode `plan` ou `ask` : TOUTE commande shell requiert validation humaine.
 * - Mode `auto_edit` : les commandes de lecture/build/test sûres (sans chaînage `;`, `&&`, `|`, `>`)
 *   s'exécutent sans friction ; toute installation (`npm install`), suppression (`rm`), réseau (`curl`)
 *   ou chaînage complexe demande approbation.
 * - Mode `full_auto` : exécution autonome sauf commandes destructrices/réseau/déploiement critiques.
 */
export function shouldRequireCommandApproval(command: string, mode: StudioPermissionMode): boolean {
  const cmd = String(command || "").trim();
  if (!cmd) return false;

  // Vérification de sécurité dure (si bloquée, execute() renverra l'erreur dure)
  try {
    assertSafeShellCommand(cmd);
  } catch {
    return true;
  }

  if (mode === "plan" || mode === "ask") {
    return true;
  }

  if (ALWAYS_CONFIRM_SHELL_PATTERNS.some((re) => re.test(cmd))) {
    return true;
  }

  if (mode === "full_auto") {
    return false;
  }

  // En mode auto_edit : refuser l'auto-approbation si la commande contient des métacaractères shell
  if (/[;&|`$<>()\r\n]/.test(cmd)) {
    return true;
  }

  return !SAFE_AUTO_EDIT_SHELL_PREFIXES.some((re) => re.test(cmd));
}

const TRUSTED_PROVIDER_BASE_HOSTS = new Set([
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

function isTrustedHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    return TRUSTED_PROVIDER_BASE_HOSTS.has(h) || h.endsWith(".openai.azure.com");
  } catch {
    return false;
  }
}

/**
 * Convertit l'URL endpoint stockée dans `StudioModelConfig.apiUrl`
 * (ex: `https://openrouter.ai/api/v1/chat/completions`) en `baseURL` propre
 * attendue par `@ai-sdk/openai-compatible` ou `@ai-sdk/anthropic`
 * (ex: `https://openrouter.ai/api/v1`).
 */
export function resolveProviderBaseUrl(config: Pick<StudioModelConfig, "provider" | "apiUrl">): string {
  const raw = String(config.apiUrl || "").trim();
  if (raw && isTrustedHttpsUrl(raw)) {
    const stripped = raw
      .replace(/\/chat\/completions\/?$/i, "")
      .replace(/\/completions\/?$/i, "")
      .replace(/\/messages\/?$/i, "")
      .replace(/\/+$/, "");
    if (stripped) return stripped;
  }

  switch (config.provider) {
    case "openrouter":
      return "https://openrouter.ai/api/v1";
    case "openai":
      return "https://api.openai.com/v1";
    case "deepseek":
      return "https://api.deepseek.com/v1";
    case "google":
      return "https://generativelanguage.googleapis.com/v1beta/openai";
    case "anthropic":
      return "https://api.anthropic.com/v1";
    case "groq":
      return "https://api.groq.com/openai/v1";
    case "mistral":
      return "https://api.mistral.ai/v1";
    case "xai":
      return "https://api.x.ai/v1";
    case "together":
      return "https://api.together.xyz/v1";
    default:
      return "https://openrouter.ai/api/v1";
  }
}

/**
 * Multiplicateur de coût output (cohérent avec `phase2Optimizer.ts`).
 */
export function resolveProviderOutputMultiplier(provider: StudioModelConfig["provider"]): number {
  switch (provider) {
    case "openrouter":
    case "anthropic":
    case "openai":
    case "google":
    case "xai":
      return 3.0;
    case "deepseek":
    case "groq":
    case "mistral":
    case "together":
      return 1.5;
    case "cloudflare":
    default:
      return 1.0;
  }
}

/**
 * Calcule les crédits exacts d'un tour à partir des tokens mesurés + outils coûteux (Flux / QA).
 */
export function computeStudioTurnCredits(params: {
  inputTokens: number;
  outputTokens: number;
  tokensPerCredit: number;
  provider: StudioModelConfig["provider"];
  extraToolCredits?: number;
  billingMode?: "sum_tokens" | "weighted_tokens" | "fixed_per_call" | "cost_multiplier";
  fixedCreditsPerCall?: number;
  minCreditsPerCall?: number;
  inputTokenWeight?: number;
  outputTokenWeight?: number;
  providerInputPricePer1m?: number;
  providerOutputPricePer1m?: number;
  costMarginMultiplier?: number;
  usdToFcfaRate?: number;
  fcfaPerCreditValue?: number;
}): number {
  const inTok = Math.max(0, Number(params.inputTokens) || 0);
  const outTok = Math.max(0, Number(params.outputTokens) || 0);
  const tpc = Math.max(1, Number(params.tokensPerCredit) || 2000);
  const toolCredits = Math.max(0, Number(params.extraToolCredits) || 0);
  const hasUsage = inTok > 0 || outTok > 0;
  const minFloor = Math.max(0.01, Number(params.minCreditsPerCall || 0.01));

  let llmCredits = 0;
  if (hasUsage) {
    if (params.billingMode === "fixed_per_call") {
      const fixed = Math.max(0, Number(params.fixedCreditsPerCall || 0));
      llmCredits = Math.max(minFloor, fixed > 0 ? fixed : minFloor);
    } else if (params.billingMode === "cost_multiplier") {
      const inPrice = Math.max(0, Number(params.providerInputPricePer1m || 0));
      const outPrice = Math.max(0, Number(params.providerOutputPricePer1m || 0));
      const margin = Math.max(0.1, Number(params.costMarginMultiplier || 3.0));
      const usdToFcfa = Math.max(1, Number(params.usdToFcfaRate || 610));
      const fcfaPerCredit = Math.max(0.1, Number(params.fcfaPerCreditValue || 10));
      if (inPrice > 0 || outPrice > 0) {
        const providerCostUsd = (inTok / 1_000_000) * inPrice + (outTok / 1_000_000) * outPrice;
        const creditValueUsd = fcfaPerCredit / usdToFcfa;
        llmCredits = Math.max(minFloor, (providerCostUsd * margin) / creditValueUsd);
      } else {
        const inW = Math.max(0, Number(params.inputTokenWeight ?? 1.0));
        const outW = Math.max(0, Number(params.outputTokenWeight ?? 1.0));
        llmCredits = Math.max(minFloor, (inTok * inW + outTok * outW) / tpc);
      }
    } else if (params.billingMode === "weighted_tokens") {
      const inW = Math.max(0, Number(params.inputTokenWeight ?? 1.0));
      const outW = Math.max(0, Number(params.outputTokenWeight ?? 1.0));
      llmCredits = Math.max(minFloor, (inTok * inW + outTok * outW) / tpc);
    } else if (params.billingMode === "sum_tokens") {
      llmCredits = Math.max(minFloor, (inTok + outTok) / tpc);
    } else {
      const mult = resolveProviderOutputMultiplier(params.provider);
      const weightedTokens = inTok + outTok * mult;
      llmCredits = weightedTokens > 0 ? weightedTokens / tpc : 0;
    }
  }

  const total = llmCredits + toolCredits;
  if (total <= 0) return 0;
  return Math.max(0.01, Math.round(total * 100) / 100);
}

/**
 * Extrait le dernier texte saisi par l'utilisateur dans les `UIMessage[]` AI SDK v7.
 */
export function extractLatestUserPromptFromMessages(
  messages: ReadonlyArray<{ role?: string; parts?: ReadonlyArray<any>; content?: unknown }>
): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.role !== "user") continue;
    if (Array.isArray(msg.parts)) {
      const text = msg.parts
        .filter((p) => p && p.type === "text" && typeof p.text === "string")
        .map((p) => p.text)
        .join("\n")
        .trim();
      if (text) return text;
    }
    if (typeof msg.content === "string" && msg.content.trim()) {
      return msg.content.trim();
    }
  }
  return "";
}

/**
 * Détermine si un projet a besoin du bootstrap Golden Template avant que StudioAgent ne code.
 */
export function shouldBootstrapGoldenTemplate(params: {
  existingPaths: string[];
  template: string;
  prompt: string;
}): boolean {
  const tpl = String(params.template || "web-react").toLowerCase();
  if (tpl.includes("python")) return false;
  const lowerPrompt = String(params.prompt || "").toLowerCase();
  if (/\b(script python|programme python|python uniquement|pure python)\b/i.test(lowerPrompt)) {
    return false;
  }
  const hasPkg = params.existingPaths.some((p) => p === "package.json");
  const hasUiBarrel = params.existingPaths.some((p) => p === "src/components/ui/index.ts");
  return !hasPkg || !hasUiBarrel;
}

const PRIVATE_MCP_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /^localhost\./i,
  /^0\./,
  /^127\./,
  /^10\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\d+$/,
  /^0x[0-9a-f]+$/i,
  /^\[?::\]?$/,
  /^\[?::1\]?$/,
  /^\[?::ffff:/i,
  /^\[?0:0:0:0:0:(?:0|ffff):/i,
  /^\[?fc[0-9a-f]{2}:/i,
  /^\[?fd[0-9a-f]{2}:/i,
  /^\[?fe[89ab][0-9a-f]:/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
  /metadata\.google\.internal$/i,
  /^dkd-studio-sandbox\./i,
];

/**
 * Validation anti-SSRF stricte pour les URLs de serveurs MCP distants
 * ajoutés via `StudioAgent.connectMcpServer` (`this.addMcpServer`).
 */
export function validateStudioMcpServerUrl(rawUrl: string): { ok: boolean; normalized?: string; error?: string } {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return { ok: false, error: "URL MCP vide." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "URL MCP invalide." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Seules les URLs HTTPS sécurisées sont autorisées pour MCP." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Les identifiants intégrés dans l'URL MCP sont interdits." };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".") || PRIVATE_MCP_HOST_PATTERNS.some((re) => re.test(host))) {
    return { ok: false, error: `Hôte privé ou local interdit pour MCP (${host}).` };
  }
  return { ok: true, normalized: parsed.toString() };
}

