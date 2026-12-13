/**
 * ============================================================================
 * DKD STUDIO — PHASE 2 COST OPTIMIZER & BUDGET GUARD
 * ============================================================================
 * Divise par 2 à 3 le coût en crédits par création tout en améliorant la
 * cohérence du contexte LLM :
 *  1. Compression intelligente de l'historique (write_file, read_file, logs,
 *     rapports QA, skills déjà lus) au-delà des 6 derniers messages.
 *  2. Plafond de sécurité de crédits par création (évite toute boucle folle
 *     qui vide 100+ crédits) avec livraison propre dès que le seuil est atteint.
 * ============================================================================
 */

export interface CompactableMessage {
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

export interface CompactionStats {
  compactedCount: number;
  charsSaved: number;
}

/**
 * Compresse en place les anciens messages volumineux (hors système, prompt initial
 * et les `keepRecent` derniers messages) pour éviter de refacturer 30K–60K tokens
 * identiques à chaque tour de la boucle agent.
 */
export function compactAgentConversationHistory(
  messages: CompactableMessage[],
  keepRecent = 6
): CompactionStats {
  let compactedCount = 0;
  let charsSaved = 0;

  const safeCutoff = messages.length - Math.max(2, keepRecent);
  if (safeCutoff <= 2) return { compactedCount: 0, charsSaved: 0 };

  for (let i = 2; i < safeCutoff; i++) {
    const m = messages[i];
    if (!m) continue;

    // 1. Compresser les anciens arguments volumineux de write_file / edit_file
    if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls) {
        const name = tc.function?.name || "";
        const rawArgs = String(tc.function?.arguments || "");
        if ((name === "write_file" || name === "edit_file" || name === "multi_edit") && rawArgs.length > 500) {
          let filePath = "fichier";
          try {
            const parsed = JSON.parse(rawArgs);
            if (parsed?.path) filePath = String(parsed.path);
          } catch {}
          const nextArgs = JSON.stringify(
            name === "write_file"
              ? { path: filePath, content: `[Déjà écrit sur disque (${rawArgs.length} car.) — utilise read_file si besoin]` }
              : name === "multi_edit"
                ? { path: filePath, edits: [{ target: "[déjà appliqué]", replacement: "[déjà appliqué]" }] }
                : { path: filePath, target: "[déjà appliqué]", replacement: "[déjà appliqué]" }
          );
          if (nextArgs.length < rawArgs.length) {
            charsSaved += rawArgs.length - nextArgs.length;
            tc.function.arguments = nextArgs;
            compactedCount++;
          }
        }
      }
      continue;
    }

    // 2. Compresser les anciens résultats d'outils volumineux (read_file, run_command, QA, load_skill)
    if (m.role === "tool" && typeof m.content === "string" && m.content.length > 500) {
      const beforeLen = m.content.length;
      const toolName = String(m.name || "");
      let replacement: string | null = null;

      try {
        const parsed = JSON.parse(m.content);
        if (toolName === "read_file" && parsed && typeof parsed === "object") {
          replacement = JSON.stringify({
            ok: Boolean(parsed.ok),
            path: parsed.path || "",
            note: `[Contenu déjà lu (${beforeLen} car.) — rappelle read_file si tu dois relire]`,
          });
        } else if (
          (toolName === "run_command" || toolName === "typecheck" || toolName === "get_server_logs") &&
          parsed &&
          typeof parsed === "object"
        ) {
          const outText = String(parsed.output || parsed.stdout || parsed.logs || "");
          const errText = String(parsed.stderr || "");
          const combined = (errText ? `${errText}\n${outText}` : outText).trim();
          const summaryText =
            combined.length > 560
              ? `${combined.slice(0, 220)}\n…\n${combined.slice(-320)}`
              : combined;
          replacement = JSON.stringify({
            ok: Boolean(parsed.ok),
            exitCode: parsed.exitCode,
            summary: summaryText || "OK",
          });
        } else if (toolName === "inspect_and_test_preview" && parsed && typeof parsed === "object") {
          replacement = JSON.stringify({
            ok: Boolean(parsed.ok),
            hasJsCrash: Boolean(parsed.hasJsCrash),
            visualScore: parsed.visualScore ?? null,
            brokenImages: Array.isArray(parsed.brokenImages) ? parsed.brokenImages.slice(0, 3) : [],
            note: "[Rapport QA précédent déjà traité]",
          });
        } else if (
          (toolName === "load_skill" || toolName === "load_design_system" || toolName === "list_public_apis") &&
          parsed &&
          typeof parsed === "object"
        ) {
          replacement = JSON.stringify({
            ok: true,
            id: parsed.skillId || parsed.id || toolName,
            note: "[Guide déjà chargé et pris en compte]",
          });
        }
      } catch {
        // Non-JSON tool output
      }

      if (!replacement && beforeLen > 900) {
        replacement = `${m.content.slice(0, 480)}… [compacté, ${beforeLen} car.]`;
      }

      if (replacement && replacement.length < beforeLen) {
        charsSaved += beforeLen - replacement.length;
        m.content = replacement;
        compactedCount++;
      }
    }
  }

  return { compactedCount, charsSaved };
}

/**
 * Coûts unitaires réels des services Cloudflare annexes (marge protégée) :
 * - Image Flux Workers AI : 0.15 crédit / image générée
 * - Passe QA Navigateur Chromium + Vision Gemma 4 : 0.25 crédit / passe
 */
export const FLUX_IMAGE_CREDITS = 0.15;
export const BROWSER_QA_CREDITS = 0.25;

/**
 * Multiplicateur des tokens de sortie (`completionTokens`) selon le fournisseur :
 * sur Anthropic/OpenAI/OpenRouter/Gemini, 1 token généré coûte 3× à 5× plus cher qu'1 token d'entrée.
 */
export function resolveOutputTokenMultiplier(provider?: string): number {
  const p = String(provider || "").toLowerCase();
  if (p.includes("anthropic") || p.includes("claude")) return 3.5;
  if (p.includes("openai") || p.includes("openrouter") || p.includes("google") || p.includes("gemini")) return 2.5;
  if (p.includes("deepseek")) return 2.0;
  return 1.0;
}

/**
 * Calcule le coût exact en crédits d'UN seul appel LLM selon SON propre tarif (`tokensPerCredit`)
 * et la pondération réelle des tokens de sortie (`outputMultiplier`).
 * Précision 4 décimales pour accumuler tour par tour sans erreur d'arrondi ni facturation rétroactive.
 */
export function computeTurnCredits(
  promptTokens: number,
  completionTokens: number,
  tokensPerCredit = 1000,
  outputMultiplier = 1.0
): number {
  const safeTpc = Math.max(100, Number(tokensPerCredit) || 1000);
  const safeMult = Math.max(1, Number(outputMultiplier) || 1);
  const weightedTotal =
    Math.max(0, Number(promptTokens || 0)) + Math.max(0, Number(completionTokens || 0)) * safeMult;
  if (weightedTotal === 0) return 0;
  return Math.round((weightedTotal / safeTpc) * 10_000) / 10_000;
}

/**
 * Estime en temps réel les crédits consommés à partir des compteurs de tokens cumulés.
 */
export function estimateLiveCreditsSpent(
  promptTokens: number,
  completionTokens: number,
  tokensPerCredit = 1000
): number {
  const safeTpc = Math.max(100, Number(tokensPerCredit) || 1000);
  const total = Math.max(0, Number(promptTokens || 0)) + Math.max(0, Number(completionTokens || 0));
  if (total === 0) return 0;
  return Number((total / safeTpc).toFixed(2));
}

/**
 * Retourne le plafond de sécurité en crédits pour une création donnée afin d'empêcher
 * toute boucle anormale de vider le solde d'un utilisateur.
 * Toujours strictement borné au solde réel de l'utilisateur (jamais forcé au-dessus).
 */
export function resolveCreditBudgetCap(mode: string, userBalance: number): number {
  const normalized = String(mode || "agent").toLowerCase();
  const modeCap = normalized === "lite" || normalized === "fix" ? 12 : 35;
  if (!Number.isFinite(userBalance)) return modeCap;
  if (userBalance <= 0) return 0;
  return Number(Math.min(modeCap, Math.max(0.05, userBalance)).toFixed(2));
}

export interface ToolLoopGuardDecision {
  blocked: boolean;
  shouldAbortLoop: boolean;
  reason?: string;
  directive?: string;
}

/**
 * Coupe-circuit anti-boucle « agent bloqué sur le même outil » :
 *  - Détecte 3 appels identiques (même outil + mêmes arguments normalisés) -> bloque l'outil répétitif
 *    et impose un changement immédiat de stratégie (`write_file` complet, autre approche...).
 *  - Détecte 4 échecs d'outils consécutifs -> injecte une directive de reprise ou arrête proprement la boucle
 *    après 2 blocages répétés / 6 échecs d'affilée au lieu de brûler 20 étapes.
 */
const WORKSPACE_MUTATION_TOOLS = new Set(["write_file", "edit_file", "multi_edit", "delete_file"]);
const RESETTABLE_VERIFICATION_TOOLS = new Set([
  "run_command",
  "typecheck",
  "start_preview",
  "inspect_and_test_preview",
  "read_file",
  "list_files",
  "search_code",
  "get_server_logs",
  "finish",
]);

function compactArgFingerprint(raw: string): string {
  const norm = raw.trim().replace(/\s+/g, " ");
  if (norm.length <= 320) return `${norm.length}:${norm}`;
  const midStart = Math.floor(norm.length / 2) - 40;
  // Hash FNV-1a 32-bit de la chaîne entière + extrait début/milieu/fin (zéro collision sur les 260 premiers car. d'imports)
  let h = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16);
  return `${norm.length}:${hex}:${norm.slice(0, 100)}|${norm.slice(midStart, midStart + 80)}|${norm.slice(-100)}`;
}

export class AgentToolLoopGuard {
  private readonly callCounts = new Map<string, number>();
  private consecutiveErrors = 0;
  private blockedCount = 0;
  private readonly maxIdenticalCalls: number;
  private readonly maxConsecutiveErrors: number;
  private readonly maxBlocksBeforeAbort: number;

  constructor(opts?: {
    maxIdenticalCalls?: number;
    maxConsecutiveErrors?: number;
    maxBlocksBeforeAbort?: number;
  }) {
    this.maxIdenticalCalls = Math.max(2, opts?.maxIdenticalCalls ?? 3);
    this.maxConsecutiveErrors = Math.max(2, opts?.maxConsecutiveErrors ?? 4);
    this.maxBlocksBeforeAbort = Math.max(2, opts?.maxBlocksBeforeAbort ?? 3);
  }

  static buildSignature(toolName: string, args: Record<string, any>): string {
    const cleanName = String(toolName || "").trim();
    const keys = Object.keys(args || {}).sort();
    const parts: string[] = [];
    for (const k of keys) {
      const val = args[k];
      const rawStr = typeof val === "string" ? val : JSON.stringify(val ?? "");
      parts.push(`${k}=${compactArgFingerprint(rawStr)}`);
    }
    return `${cleanName}|${parts.join("&")}`;
  }

  resetVerificationCounts(): void {
    for (const sig of Array.from(this.callCounts.keys())) {
      const toolName = sig.split("|")[0];
      if (RESETTABLE_VERIFICATION_TOOLS.has(toolName)) {
        this.callCounts.delete(sig);
      }
    }
  }

  checkBeforeCall(toolName: string, args: Record<string, any>): ToolLoopGuardDecision {
    const sig = AgentToolLoopGuard.buildSignature(toolName, args);
    const nextCount = (this.callCounts.get(sig) || 0) + 1;
    this.callCounts.set(sig, nextCount);

    if (nextCount >= this.maxIdenticalCalls) {
      this.blockedCount++;
      const shouldAbortLoop = this.blockedCount >= this.maxBlocksBeforeAbort;
      const altHint =
        toolName === "edit_file" || toolName === "multi_edit"
          ? "Remplace cet appel répétitif par `write_file` avec le fichier complet (ou passe à la vérification build/preview)."
          : toolName === "read_file" || toolName === "list_files" || toolName === "search_code"
            ? "Tu possèdes déjà ces informations : cesse de relire en boucle et écris/corrige le code directement."
            : "Change immédiatement de stratégie ou finalise l'étape en cours.";
      return {
        blocked: true,
        shouldAbortLoop,
        reason: `Appel identique répété ${nextCount}× sur ${toolName}`,
        directive: `COUPE-CIRCUIT ANTI-BOUCLE : tu as répété exactement le même appel \`${toolName}\` ${nextCount} fois. Cet appel est bloqué. ${altHint}`,
      };
    }

    return { blocked: false, shouldAbortLoop: false };
  }

  recordOutcome(ok: boolean, toolName: string): ToolLoopGuardDecision {
    if (ok) {
      this.consecutiveErrors = 0;
      // Après toute modification réelle du workspace, un nouveau cycle build/typecheck/QA/finish est légitime !
      if (WORKSPACE_MUTATION_TOOLS.has(toolName)) {
        this.resetVerificationCounts();
      }
      return { blocked: false, shouldAbortLoop: false };
    }
    this.consecutiveErrors++;
    if (this.consecutiveErrors >= this.maxConsecutiveErrors + 2) {
      return {
        blocked: false,
        shouldAbortLoop: true,
        reason: `${this.consecutiveErrors} erreurs d'outil consécutives`,
        directive: `COUPE-CIRCUIT : ${this.consecutiveErrors} erreurs consécutives d'outils (dernier : ${toolName}). Arrêt propre de la boucle pour finalisation.`,
      };
    }
    if (this.consecutiveErrors === this.maxConsecutiveErrors) {
      return {
        blocked: false,
        shouldAbortLoop: false,
        reason: `${this.consecutiveErrors} erreurs d'outil consécutives`,
        directive: `ALERTE STRATÉGIE : ${this.consecutiveErrors} appels d'outils consécutifs ont échoué (dernier : ${toolName}). Ne répète PAS la même opération : utilise \`write_file\` pour réécrire proprement le fichier concerné, ou lance \`run_command("npm run build")\` pour vérifier l'état réel.`,
      };
    }
    return { blocked: false, shouldAbortLoop: false };
  }

  getStats() {
    return {
      consecutiveErrors: this.consecutiveErrors,
      blockedCount: this.blockedCount,
    };
  }
}

const NODE_BUILTINS = new Set([
  "fs",
  "path",
  "os",
  "crypto",
  "http",
  "https",
  "url",
  "util",
  "stream",
  "events",
  "buffer",
  "child_process",
  "net",
  "tls",
  "zlib",
  "timers",
  "process",
  "node:fs",
  "node:path",
  "node:crypto",
  "node:url",
]);

/**
 * Extrait les noms de packages npm tiers manquants depuis une sortie d'erreur Vite/Rollup/TypeScript
 * (ex: `Rollup failed to resolve import "zod"`, `Cannot find module 'zustand'`).
 * Filtre strictement les chemins relatifs, alias `@/`, modules Node et caractères dangereux.
 */
export function extractMissingNpmPackages(errorOutput: string): string[] {
  const text = String(errorOutput || "");
  if (!text) return [];

  const found = new Set<string>();
  const patterns = [
    /Rollup failed to resolve import ["']([^"']+)["']/gi,
    /Failed to resolve import ["']([^"']+)["']/gi,
    /Cannot find module ["']([^"']+)["']/gi,
    /Cannot find package ["']([^"']+)["']/gi,
  ];

  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const raw = String(m[1] || "").trim();
      if (!raw) continue;
      if (
        raw.startsWith(".") ||
        raw.startsWith("/") ||
        raw.startsWith("@/") ||
        raw.startsWith("~/") ||
        raw.startsWith("http://") ||
        raw.startsWith("https://") ||
        raw.startsWith("virtual:") ||
        raw.startsWith("node:") ||
        NODE_BUILTINS.has(raw)
      ) {
        continue;
      }
      // Normaliser les sous-chemins (ex: "date-fns/locale" -> "date-fns", "@radix-ui/react-dialog/foo" -> "@radix-ui/react-dialog")
      let pkg = raw;
      if (raw.startsWith("@")) {
        const parts = raw.split("/");
        if (parts.length < 2) continue;
        pkg = `${parts[0]}/${parts[1]}`;
      } else {
        pkg = raw.split("/")[0];
      }
      if (/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(pkg) && !NODE_BUILTINS.has(pkg)) {
        found.add(pkg);
      }
      if (found.size >= 5) break;
    }
  }

  return Array.from(found);
}

/**
 * Extrait les chemins de fichiers `src/...` mentionnés dans une erreur TypeScript/Vite/Runtime
 * pour fournir les bons fichiers sources lors d'une passe d'auto-réparation.
 */
export function extractReferencedSrcFiles(errorOutput: string): string[] {
  const text = String(errorOutput || "");
  if (!text) return [];
  const found = new Set<string>();
  const re = /(?:\/workspace\/)?(src\/[A-Za-z0-9_./-]+\.(?:tsx|ts|jsx|js|css))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const rel = String(m[1] || "").replace(/^\/+/, "");
    if (rel && !rel.includes("..") && !rel.startsWith("src/components/ui/")) {
      found.add(rel);
    }
    if (found.size >= 4) break;
  }
  return Array.from(found);
}

