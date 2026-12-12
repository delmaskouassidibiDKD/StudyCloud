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
        if ((name === "write_file" || name === "edit_file") && rawArgs.length > 500) {
          let filePath = "fichier";
          try {
            const parsed = JSON.parse(rawArgs);
            if (parsed?.path) filePath = String(parsed.path);
          } catch {}
          const nextArgs = JSON.stringify(
            name === "write_file"
              ? { path: filePath, content: `[Déjà écrit sur disque (${rawArgs.length} car.) — utilise read_file si besoin]` }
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
          replacement = JSON.stringify({
            ok: Boolean(parsed.ok),
            exitCode: parsed.exitCode,
            summary: (errText || outText).slice(-320) || "OK",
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
 */
export function resolveCreditBudgetCap(mode: string, userBalance: number): number {
  const normalized = String(mode || "agent").toLowerCase();
  const modeCap = normalized === "lite" || normalized === "fix" ? 12 : 35;
  const safeBalance = Number.isFinite(userBalance) && userBalance > 0 ? userBalance : modeCap;
  return Number(Math.min(modeCap, Math.max(2, safeBalance)).toFixed(2));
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

