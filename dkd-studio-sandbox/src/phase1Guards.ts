/**
 * ============================================================================
 * DKD STUDIO — PHASE 1 RELIABILITY & SECURITY GUARDS
 * ============================================================================
 * Fonctions pures et testables pour :
 *  1. Extraction sécurisée du jeton d'aperçu depuis le Referer same-origin (anti-blocage cookies tiers Safari/Brave/Incognito)
 *  2. Shim `localStorage` / `sessionStorage` sans crash sous `CSP: sandbox` pour les sites publiés
 *  3. Normalisation stricte des messages Anthropic (regroupement des `tool_result` consécutifs → zéro HTTP 400)
 *  4. Détection explicite des arguments JSON tronqués par `max_tokens` (zéro boucle d'erreur silencieuse)
 *  5. Portail de protection par clé pour les sites publiés en mode Privé
 * ============================================================================
 */

export interface LlmGenericMessage {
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

export interface ParsedToolArgsResult {
  args: Record<string, any>;
  truncated: boolean;
  parseError: string | null;
  rawLength: number;
}

/**
 * Extrait le jeton d'aperçu `?pt=...` depuis l'en-tête `Referer` UNIQUEMENT si
 * l'origine est strictement identique au Worker et que le chemin appartient au même projet.
 * Permet aux sous-ressources Vite (JS/CSS/images) de charger même lorsque Safari, Brave
 * ou la navigation privée bloquent les cookies tiers dans les iframes.
 */
export function extractPreviewTokenFromReferer(
  refererHeader: string | null | undefined,
  expectedOrigin: string,
  projectId: string
): string {
  if (!refererHeader || !expectedOrigin || !projectId) return "";
  try {
    const refUrl = new URL(refererHeader);
    if (refUrl.origin !== expectedOrigin) return "";
    const requiredPrefix = `/preview/${projectId}/`;
    if (refUrl.pathname !== `/preview/${projectId}` && !refUrl.pathname.startsWith(requiredPrefix)) {
      return "";
    }
    return (refUrl.searchParams.get("pt") || "").trim();
  } catch {
    return "";
  }
}

/**
 * Échappe les caractères HTML sensibles pour prévenir toute injection XSS.
 */
export function escapeHtmlText(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Script minimal injecté dans les pages HTML publiées sous `CSP: sandbox` (origine opaque) :
 * si le navigateur lève `SecurityError` à l'accès à `localStorage` ou `sessionStorage`,
 * un stockage mémoire compatible `Storage` prend automatiquement le relais pour empêcher
 * tout écran blanc React.
 */
export const PUBLISHED_STORAGE_SHIM_TAG = `<script>(function(){function mk(){var m=Object.create(null);return{get length(){return Object.keys(m).length;},key:function(i){return Object.keys(m)[i]||null;},getItem:function(k){return Object.prototype.hasOwnProperty.call(m,String(k))?m[String(k)]:null;},setItem:function(k,v){m[String(k)]=String(v);},removeItem:function(k){delete m[String(k)];},clear:function(){m=Object.create(null);}};}['localStorage','sessionStorage'].forEach(function(n){try{var s=window[n];s.setItem('__dkd_t','1');s.removeItem('__dkd_t');}catch(e){try{Object.defineProperty(window,n,{configurable:true,enumerable:true,value:mk()});}catch(_){}}});})();</script>`;

/**
 * Injecte le shim Storage en tête de `<head>` (une seule fois) dans un HTML publié.
 */
export function injectPublishedSiteShims(html: string): string {
  const src = String(html || "");
  if (!src || src.includes("__dkd_t")) return src;
  if (/<head[^>]*>/i.test(src)) {
    return src.replace(/<head[^>]*>/i, (m) => `${m}\n  ${PUBLISHED_STORAGE_SHIM_TAG}`);
  }
  if (/<html[^>]*>/i.test(src)) {
    return src.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${PUBLISHED_STORAGE_SHIM_TAG}</head>`);
  }
  return `${PUBLISHED_STORAGE_SHIM_TAG}\n${src}`;
}

/**
 * Parse les arguments JSON d'un appel d'outil en détectant explicitement les troncatures
 * (ex: `finish_reason === "length"` ou JSON coupé en plein milieu d'un gros fichier).
 */
export function parseToolArgumentsWithTruncationCheck(
  raw: any,
  finishReason?: string | null
): ParsedToolArgsResult {
  const hitTokenLimit = finishReason === "length" || finishReason === "max_tokens";
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { args: raw, truncated: hitTokenLimit, parseError: null, rawLength: JSON.stringify(raw).length };
  }
  const str = String(raw ?? "").trim();
  if (!str) {
    return { args: {}, truncated: hitTokenLimit, parseError: null, rawLength: 0 };
  }
  try {
    const parsed = JSON.parse(str);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { args: parsed, truncated: hitTokenLimit, parseError: null, rawLength: str.length };
    }
    return { args: {}, truncated: hitTokenLimit, parseError: "Arguments JSON non-objet", rawLength: str.length };
  } catch (err: any) {
    const first = str.indexOf("{");
    const last = str.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        const parsed = JSON.parse(str.slice(first, last + 1));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return { args: parsed, truncated: hitTokenLimit, parseError: null, rawLength: str.length };
        }
      } catch {
        // Fall through to truncation detection
      }
    }
    const looksTruncated =
      hitTokenLimit ||
      (str.startsWith("{") && !str.endsWith("}")) ||
      str.length >= 400;
    return {
      args: {},
      truncated: looksTruncated,
      parseError: err?.message || "JSON invalide",
      rawLength: str.length,
    };
  }
}

/**
 * Convertit l'historique OpenAI-style vers le format strict Anthropic Messages API :
 *  - Tous les `role: "tool"` consécutifs sont fusionnés dans UN SEUL message `role: "user"`
 *    contenant un tableau de blocs `{ type: "tool_result", tool_use_id, content }`.
 *  - Les messages consécutifs de même rôle (`user` + `user` ou `assistant` + `assistant`)
 *    sont fusionnés pour garantir l'alternance stricte exigée par Anthropic (zéro HTTP 400).
 */
export function normalizeAnthropicMessages(
  messages: LlmGenericMessage[],
  parseArgs: (raw: any) => Record<string, any> = (raw) => parseToolArgumentsWithTruncationCheck(raw).args
): Array<{ role: "user" | "assistant"; content: any[] }> {
  const out: Array<{ role: "user" | "assistant"; content: any[] }> = [];

  const pushMerged = (role: "user" | "assistant", blocks: any[]) => {
    const validBlocks = blocks.filter(Boolean);
    if (validBlocks.length === 0) return;
    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      prev.content.push(...validBlocks);
    } else {
      out.push({ role, content: [...validBlocks] });
    }
  };

  for (const m of messages) {
    if (m.role === "system") continue;

    if (m.role === "tool") {
      pushMerged("user", [
        {
          type: "tool_result",
          tool_use_id: m.tool_call_id || "tool_0",
          content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
        },
      ]);
      continue;
    }

    if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
      const blocks: any[] = [];
      if (typeof m.content === "string" && m.content.trim()) {
        blocks.push({ type: "text", text: m.content });
      }
      for (const tc of m.tool_calls) {
        blocks.push({
          type: "tool_use",
          id: tc.id || "tool_0",
          name: tc.function.name,
          input: parseArgs(tc.function.arguments),
        });
      }
      pushMerged("assistant", blocks);
      continue;
    }

    const role: "user" | "assistant" = m.role === "assistant" ? "assistant" : "user";
    if (Array.isArray(m.content)) {
      const blocks: any[] = [];
      for (const part of m.content) {
        if (part?.type === "text" && typeof part.text === "string" && part.text.trim()) {
          blocks.push({ type: "text", text: part.text });
        } else if (part?.type === "image_url" && typeof part.image_url?.url === "string") {
          const match = part.image_url.url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (match) {
            blocks.push({
              type: "image",
              source: { type: "base64", media_type: match[1], data: match[2] },
            });
          }
        }
      }
      if (blocks.length > 0) pushMerged(role, blocks);
    } else {
      const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
      if (text.trim()) {
        pushMerged(role, [{ type: "text", text }]);
      }
    }
  }

  return out;
}

/**
 * Page HTML propre de déverrouillage par clé pour les sites publiés en mode Privé.
 */
export function renderPrivateSiteGateHtml(title: string, slug: string, wrongKey: boolean): string {
  const safeTitle = escapeHtmlText(title || slug || "Application privée");
  const safeAction = `/sites/${encodeURIComponent(slug)}/`;
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — Accès protégé</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: #0b0e17; color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      padding: 24px;
    }
    .card {
      max-width: 400px; width: 100%; background: #131826; border: 1px solid rgba(255,255,255,0.1);
      border-radius: 20px; padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,0.45);
    }
    .head { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
    .logo {
      width: 46px; height: 46px; border-radius: 14px; background: rgba(255,72,1,0.14);
      border: 1px solid rgba(255,72,1,0.35); color: #ff6b2c; font-weight: 800; font-size: 16px;
      display: flex; align-items: center; justify-content: center; shrink: 0;
    }
    h1 { font-size: 17px; }
    .sub { font-size: 12px; color: #94a3b8; margin-top: 2px; }
    input {
      width: 100%; padding: 11px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.15);
      background: #0b0f1c; color: #fff; font-size: 14px; outline: none; margin-bottom: 12px;
    }
    input:focus { border-color: #ff6b2c; }
    button {
      width: 100%; padding: 11px 16px; border: 0; border-radius: 12px;
      background: #ff4801; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer;
    }
    button:hover { background: #e64000; }
    .err { color: #fb7185; font-size: 12px; margin-bottom: 10px; }
  </style>
</head>
<body>
  <form class="card" method="POST" action="${safeAction}">
    <div class="head">
      <div class="logo">DKD</div>
      <div>
        <h1>${safeTitle}</h1>
        <div class="sub">Application privée — Clé d'accès requise</div>
      </div>
    </div>
    ${wrongKey ? '<div class="err">Clé d&#39;accès incorrecte. Veuillez réessayer.</div>' : ""}
    <input type="password" name="key" placeholder="Entrez la clé d'accès..." required autofocus autocomplete="current-password" />
    <button type="submit">Déverrouiller l'application</button>
  </form>
</body>
</html>`;
}

export function assertSafeShellCommand(
  command: string,
  options?: { userTerminal?: boolean }
): void {
  const cmd = String(command || "");
  if (cmd.length > 8000) {
    throw new Error("Commande shell trop longue (max 8 000 caractères).");
  }
  const blockedPatterns: Array<{ re: RegExp; reason: string }> = [
    {
      re: /169\.254\.169\.254|169\.254\.170\.2|2852039166|0xa9fea9fe|metadata\.google\.internal|metadata\.azure\.com/i,
      reason: "Accès aux métadonnées cloud bloqué par sécurité.",
    },
    { re: /:\s*\(\s*\)\s*\{[^}]*:\s*\|\s*:/, reason: "Commande de déni de service (fork bomb) bloquée." },
    {
      re: /\b(xmrig|cpuminer|minerd|ethminer|lolminer|stratum\+tcp|stratum\+ssl)\b/i,
      reason: "Logiciel de minage crypto strictement interdit dans le conteneur.",
    },
    {
      re: /\/dev\/(?:tcp|udp)\/|\bnc\s+[^|\n]*-e\b|\bmkfifo\b[^|\n]*\b(?:nc|bash|sh)\b/i,
      reason: "Reverse shell bloqué par sécurité.",
    },
  ];
  for (const rule of blockedPatterns) {
    if (rule.re.test(cmd)) {
      throw new Error(rule.reason);
    }
  }
  if (options?.userTerminal) {
    if (/\b(?:nohup|setsid|disown|screen|tmux)\b/i.test(cmd)) {
      throw new Error("Les démons persistants en arrière-plan (nohup/setsid/screen) ne sont pas autorisés dans le terminal utilisateur.");
    }
  }
}

export function validateSafeDevCommand(rawCmd?: string): { ok: true; command?: string } | { ok: false; error: string } {
  const cmd = String(rawCmd || "").trim();
  if (!cmd) return { ok: true, command: undefined };
  if (cmd.length > 260) {
    return { ok: false, error: "Commande serveur trop longue (max 260 caractères)." };
  }
  if (/[;&|`$<>()\r\n]/.test(cmd)) {
    return { ok: false, error: "Métacaractères shell interdits dans la commande de démarrage serveur." };
  }
  const allowedPrefixes = [
    /^npm\s+run\s+(dev|start|preview)\b/i,
    /^npm\s+start\b/i,
    /^npx\s+(?:--yes\s+|-y\s+)?(?:vite|serve|http-server)\b/i,
    /^python3?\s+-m\s+(?:http\.server|uvicorn|flask)\b/i,
    /^node\s+(?:server\/index\.mjs|index\.mjs|index\.js|server\.js)\b/i,
  ];
  if (!allowedPrefixes.some((re) => re.test(cmd))) {
    return {
      ok: false,
      error: "Commande serveur non autorisée. Utilisez uniquement npm run dev/start/preview, npx vite, npx serve, python3 -m http.server ou node server/index.mjs.",
    };
  }
  try {
    assertSafeShellCommand(cmd, { userTerminal: true });
  } catch (e: any) {
    return { ok: false, error: e?.message || "Commande bloquée par sécurité." };
  }
  return { ok: true, command: cmd };
}

export function sanitizeDevPort(rawPort?: number): number | undefined {
  if (rawPort === undefined || rawPort === null || !Number.isFinite(Number(rawPort))) return undefined;
  const p = Math.trunc(Number(rawPort));
  if (p < 1024 || p > 65535 || p === 3001) return undefined;
  return p;
}

export function escapeHtmlBasic(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Normalisation canonique UNIQUE des chemins relatifs de `/workspace`, partagée
 * entre `PreToolUse`, `@lock`, `.dkd/ignore`, `phase4Parallel` et `sandboxDo`.
 * Empêche les contournements du type `.dkd//hooks.json`, `.env/`, `./.env`,
 * `workspace/src/index.css` ou `.git\config`.
 */
export function normalizeWorkspaceRelPath(raw: unknown): string {
  const s = String(raw ?? "")
    .replace(/\0/g, "")
    .replace(/\\/g, "/")
    .trim();
  if (!s) return "";
  let cleaned = s.replace(/^\/+/, "");
  while (cleaned.startsWith("./")) cleaned = cleaned.slice(2);
  if (cleaned === "workspace" || cleaned.startsWith("workspace/")) {
    cleaned = cleaned.replace(/^workspace\/?/, "");
  }
  const segments = cleaned
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== ".");
  return segments.join("/");
}

/**
 * Vérifie si un chemin (après normalisation canonique) cible un fichier sensible
 * protégé (`.env*`, `.dkd/mcp.json`, `.dkd/hooks.json`, `.git/*`, traversal `..`).
 */
export function isProtectedWorkspacePath(raw: unknown, access: "read" | "write"): boolean {
  const rawStr = String(raw ?? "");
  if (rawStr.includes("\0")) return true;
  const norm = normalizeWorkspaceRelPath(rawStr);
  if (!norm) return false;
  const segments = norm.split("/");
  if (segments.some((p) => p === "..")) return true;

  const isEnvSecret = /(?:^|\/)\.env(?:\.(?!example$|sample$)[^/]+)?$/i.test(norm);
  const isMcpJson = /(?:^|\/)\.dkd\/mcp\.json$/i.test(norm);
  const isHooksJson = /(?:^|\/)\.dkd\/hooks\.json$/i.test(norm);
  const isGitMeta = /(?:^|\/)\.git(?:\/|$)/i.test(norm);

  if (access === "read") {
    return isEnvSecret || isMcpJson;
  }
  return isEnvSecret || isMcpJson || isHooksJson || isGitMeta;
}
