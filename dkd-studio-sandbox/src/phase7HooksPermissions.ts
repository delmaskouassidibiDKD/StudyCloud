/**
 * ============================================================================
 * DKD STUDIO — PHASE 7B : HOOKS DÉTERMINISTES, PERMISSIONS GRADUÉES,
 * MULTI-EDIT ATOMIQUE, RECHERCHE REGEX/GLOB & INTERACTION HUMAINE (PLAN/ASK)
 * ============================================================================
 * Aligne l'architecture interne de DKD Studio sur Claude Code :
 *  1. Permissions graduées : `plan` | `ask` | `auto_edit` | `full_auto`
 *  2. Moteur de Hooks déterministes : `PreToolUse` | `PostToolUse` | `Stop`
 *     (règles intégrées sécurité/qualité + `.dkd/hooks.json` personnalisable)
 *  3. `applyMultiEdit()` : éditions multiples atomiques sur un fichier (rollback
 *     complet si une cible échoue) + `replace_all`
 *  4. `searchWorkspaceFiles()` : recherche Regex + filtre Glob + lignes de contexte
 *  5. Pont D1 Human-in-the-Loop (`dkd_studio_agent_interactions`) pour
 *     `ask_user`, `exit_plan_mode` et demandes d'approbation `permission_request`
 * ============================================================================
 */

import { isProtectedWorkspacePath, normalizeWorkspaceRelPath } from "./phase1Guards";

export type PermissionMode = "plan" | "ask" | "auto_edit" | "full_auto";

export interface TodoItem {
  id: string;
  content: string;
  status: "pending" | "in_progress" | "completed";
  priority?: "high" | "medium" | "low";
}

export interface PermissionEvaluation {
  decision: "allow" | "ask" | "deny";
  reason: string;
  riskLevel: "safe" | "moderate" | "high";
}

export type HookPhase = "PreToolUse" | "PostToolUse" | "Stop";

export interface HookRule {
  id: string;
  matcher?: string;
  pathPattern?: string;
  commandPattern?: string;
  check?: "json_syntax" | "secret_scan" | "todos_complete" | "build_clean";
  action: "allow" | "deny" | "warn";
  message?: string;
}

export interface HooksConfigDocument {
  PreToolUse?: HookRule[];
  PostToolUse?: HookRule[];
  Stop?: HookRule[];
}

export interface HookExecutionEvent {
  phase: HookPhase;
  hookId: string;
  tool?: string;
  outcome: "allow" | "warn" | "deny";
  message: string;
}

export interface MultiEditOperation {
  target: string;
  replacement: string;
  replace_all?: boolean;
}

export interface MultiEditResult {
  ok: boolean;
  content: string;
  appliedCount: number;
  failedIndex?: number;
  error?: string;
}

export interface RegexSearchMatch {
  path: string;
  line: number;
  text: string;
  contextBefore?: string[];
  contextAfter?: string[];
}

export interface AgentInteractionRecord {
  id: string;
  jobId: string;
  projectId: string;
  userId: string;
  kind: "ask_user" | "plan_approval" | "permission";
  title: string;
  question: string;
  options: string[];
  planMarkdown?: string;
  toolName?: string;
  toolArgsPreview?: string;
  status: "pending" | "approved" | "rejected" | "answered" | "timed_out";
  answer?: string;
  createdAt: string;
  resolvedAt?: string | null;
}

const READ_ONLY_SAFE_TOOLS = new Set([
  "read_file",
  "list_files",
  "search_code",
  "spawn_subagent",
  "get_server_logs",
  "load_skill",
  "list_public_apis",
  "set_plan",
  "todo_write",
  "ask_user",
  "exit_plan_mode",
  "finish",
]);

const EDIT_MUTATION_TOOLS = new Set([
  "write_file",
  "edit_file",
  "multi_edit",
  "update_memory",
  "search_media",
  "generate_image",
  "typecheck",
  "start_preview",
  "inspect_and_test_preview",
  "load_design_system",
]);

const CATASTROPHIC_SHELL_PATTERNS: RegExp[] = [
  /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+\/(?:\s|$|\*)/i,
  /\brm\s+-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*\s+\/(?:\s|$|\*)/i,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
  /\bmkfs\.[a-z0-9]+\b/i,
  /\bdd\s+if=\/dev\/(?:zero|random|urandom)\s+of=\/dev\//i,
  /\b(?:curl|wget)\b[^|\n]+\|\s*(?:sh|bash|zsh)\b/i,
];

const RISKY_SHELL_PATTERNS: RegExp[] = [
  /\brm\s+-[a-zA-Z]*r/i,
  /\b(?:curl|wget)\b/i,
  /\b(?:chmod|chown|kill|pkill|killall)\b/i,
  /\bgit\s+(?:push|reset\s+--hard|clean\s+-fd)/i,
  /\b(?:npm|pnpm|yarn)\s+(?:uninstall|remove)\b/i,
];

const SAFE_AUTO_SHELL_PATTERNS: RegExp[] = [
  /^(?:npm|npx)\s+(?:run\s+(?:build|dev|lint|test|typecheck)|tsc\b|vite\b|vitest\b|test\b)/i,
  /^npm\s+(?:install|i|ci)\b/i,
  /^python3?\s+-m\s+(?:py_compile|pytest|unittest)\b/i,
  /^python3?\s+[A-Za-z0-9._/-]+\.py$/i,
  /^node\s+(?:--check\s+)?[A-Za-z0-9._/-]+\.(?:m?js|cjs)$/i,
  /^(?:ls|pwd|head|tail|wc|find|grep|rg)\b/i,
];

const SHELL_CHAIN_OR_METACHAR_RE = /[;&|`$<>\r\n]/;
const SHELL_PROTECTED_FILE_RE = /(?:^|[\s"'=/])(?:\.env(?:\.(?!example\b|sample\b)[\w.-]+)?|\.dkd\/(?:mcp|hooks)\.json|\.git\/config)(?:$|[\s"'/;])/i;

const SECRET_LEAK_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "GitHub Token", regex: /\bgh[pousr]_[A-Za-z0-9]{24,}\b/ },
  { label: "Cloudflare User Token", regex: /\bcfut_[A-Za-z0-9_-]{24,}\b/ },
  { label: "OpenAI/Anthropic Key", regex: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/ },
  { label: "AWS Access Key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "Private Key PEM", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

export function normalizePermissionMode(rawMode: unknown, agentMode?: string): PermissionMode {
  if (String(agentMode || "").toLowerCase() === "plan") return "plan";
  const v = String(rawMode || "").toLowerCase().trim();
  if (v === "plan" || v === "ask" || v === "auto_edit" || v === "full_auto") {
    return v;
  }
  return "full_auto";
}

export function normalizeTodoItems(raw: unknown): TodoItem[] {
  if (!Array.isArray(raw)) return [];
  const out: TodoItem[] = [];
  for (let i = 0; i < raw.length && out.length < 20; i++) {
    const it = raw[i] as any;
    if (!it || typeof it !== "object") continue;
    const content = String(it.content || it.label || it.task || "").trim().slice(0, 220);
    if (!content) continue;
    const rawStatus = String(it.status || "pending").toLowerCase();
    const status: TodoItem["status"] =
      rawStatus === "completed" || rawStatus === "done"
        ? "completed"
        : rawStatus === "in_progress" || rawStatus === "running"
          ? "in_progress"
          : "pending";
    const rawPrio = String(it.priority || "").toLowerCase();
    const priority: TodoItem["priority"] =
      rawPrio === "high" || rawPrio === "medium" || rawPrio === "low" ? rawPrio : undefined;
    out.push({
      id: String(it.id || `todo_${i + 1}`).slice(0, 40),
      content,
      status,
      ...(priority ? { priority } : {}),
    });
  }
  return out;
}

/**
 * Évalue la politique de permission graduée avant chaque appel d'outil.
 */
export function evaluateToolPermission(params: {
  mode: PermissionMode;
  toolName: string;
  args: Record<string, any>;
  mcpReadOnly?: boolean;
}): PermissionEvaluation {
  const { mode, toolName, args, mcpReadOnly = false } = params;
  const cmd = String(args?.command || "").trim();

  // Garde-fou absolu quel que soit le mode : aucune commande destructrice système
  if (toolName === "run_command" && CATASTROPHIC_SHELL_PATTERNS.some((re) => re.test(cmd))) {
    return {
      decision: "deny",
      riskLevel: "high",
      reason: "Commande système destructrice bloquée par la politique de sécurité.",
    };
  }

  const isMcpTool = toolName.startsWith("mcp__");
  const isReadOnly = READ_ONLY_SAFE_TOOLS.has(toolName) || (isMcpTool && mcpReadOnly);

  if (mode === "plan") {
    if (isReadOnly) {
      return { decision: "allow", riskLevel: "safe", reason: "Outil lecture seule autorisé en mode Plan." };
    }
    return {
      decision: "deny",
      riskLevel: "moderate",
      reason: `Mode Plan actif (lecture seule) : l'outil '${toolName}' est bloqué. Analyse le projet, rédige le plan puis appelle exit_plan_mode() pour demander la validation de l'utilisateur.`,
    };
  }

  if (isReadOnly) {
    return { decision: "allow", riskLevel: "safe", reason: "Outil lecture seule." };
  }

  if (mode === "full_auto") {
    return { decision: "allow", riskLevel: "safe", reason: "Mode Autonome complet." };
  }

  if (mode === "auto_edit") {
    if (EDIT_MUTATION_TOOLS.has(toolName)) {
      return { decision: "allow", riskLevel: "safe", reason: "Édition auto-approuvée (mode Auto-Édition)." };
    }
    if (toolName === "delete_file") {
      return {
        decision: "ask",
        riskLevel: "moderate",
        reason: `Confirmer la suppression du fichier ${String(args?.path || "")} ?`,
      };
    }
    if (toolName === "run_command") {
      if (RISKY_SHELL_PATTERNS.some((re) => re.test(cmd))) {
        return {
          decision: "ask",
          riskLevel: "high",
          reason: `Confirmer l'exécution de la commande sensible : ${cmd.slice(0, 120)} ?`,
        };
      }
      if (
        !SHELL_CHAIN_OR_METACHAR_RE.test(cmd) &&
        !SHELL_PROTECTED_FILE_RE.test(cmd) &&
        SAFE_AUTO_SHELL_PATTERNS.some((re) => re.test(cmd))
      ) {
        return { decision: "allow", riskLevel: "safe", reason: "Commande de build/test standard autorisée." };
      }
      return {
        decision: "ask",
        riskLevel: "moderate",
        reason: `Confirmer la commande shell : ${cmd.slice(0, 120)} ?`,
      };
    }
    if (isMcpTool) {
      return {
        decision: "ask",
        riskLevel: "moderate",
        reason: `Confirmer l'appel MCP externe '${toolName}' ?`,
      };
    }
    return { decision: "allow", riskLevel: "safe", reason: "Autorisé par défaut." };
  }

  // Mode "ask" : demander confirmation sur toute mutation ou commande shell
  if (toolName === "delete_file") {
    return {
      decision: "ask",
      riskLevel: "high",
      reason: `Autoriser la suppression de ${String(args?.path || "ce fichier")} ?`,
    };
  }
  if (toolName === "run_command") {
    return {
      decision: "ask",
      riskLevel: RISKY_SHELL_PATTERNS.some((re) => re.test(cmd)) ? "high" : "moderate",
      reason: `Autoriser la commande : ${cmd.slice(0, 140)} ?`,
    };
  }
  if (isMcpTool) {
    return {
      decision: "ask",
      riskLevel: "moderate",
      reason: `Autoriser l'appel MCP externe '${toolName}' ?`,
    };
  }
  if (toolName === "write_file" || toolName === "edit_file" || toolName === "multi_edit") {
    return {
      decision: "ask",
      riskLevel: "moderate",
      reason: `Autoriser la modification de ${String(args?.path || "ce fichier")} ?`,
    };
  }
  return { decision: "allow", riskLevel: "safe", reason: "Outil auxiliaire autorisé." };
}

export function parseHooksConfig(rawJson: string | undefined | null): HooksConfigDocument {
  if (!rawJson || !rawJson.trim()) return {};
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object") return {};
    return {
      PreToolUse: Array.isArray(parsed.PreToolUse) ? parsed.PreToolUse : [],
      PostToolUse: Array.isArray(parsed.PostToolUse) ? parsed.PostToolUse : [],
      Stop: Array.isArray(parsed.Stop) ? parsed.Stop : [],
    };
  } catch {
    return {};
  }
}

function matchesHookPattern(matcher: string | undefined, value: string): boolean {
  if (!matcher || matcher === "*") return true;
  if (matcher.length > 160 || /(\([^)]*[+*][^)]*\))[+*]/.test(matcher)) {
    return value.toLowerCase().includes(matcher.toLowerCase());
  }
  try {
    return new RegExp(matcher, "i").test(value.slice(0, 2000));
  } catch {
    return value.toLowerCase().includes(matcher.toLowerCase());
  }
}

/**
 * Exécute les hooks déterministes PreToolUse (intégrés + `.dkd/hooks.json`).
 */
export function runPreToolUseHooks(params: {
  toolName: string;
  args: Record<string, any>;
  config?: HooksConfigDocument;
}): { allowed: boolean; events: HookExecutionEvent[]; denyReason?: string } {
  const { toolName, args, config } = params;
  const events: HookExecutionEvent[] = [];
  const rawFilePath = String(args?.path || "").trim();
  const filePath = normalizeWorkspaceRelPath(rawFilePath);
  const command = String(args?.command || "").trim();

  // 1. Built-in PreToolUse: protection chemins critiques après normalisation canonique (.git/, ../.env, .dkd/mcp.json, .dkd/hooks.json)
  if (toolName === "read_file" && rawFilePath && isProtectedWorkspacePath(rawFilePath, "read")) {
    const msg = `Lecture directe de ${filePath || rawFilePath} bloquée par le hook PreToolUse (données secrètes protégées).`;
    events.push({ phase: "PreToolUse", hookId: "builtin-protected-secret-read", tool: toolName, outcome: "deny", message: msg });
    return { allowed: false, events, denyReason: msg };
  }
  if (
    (toolName === "write_file" || toolName === "edit_file" || toolName === "multi_edit" || toolName === "delete_file") &&
    rawFilePath &&
    isProtectedWorkspacePath(rawFilePath, "write")
  ) {
    const msg = `Chemin protégé bloqué par le hook PreToolUse : ${filePath || rawFilePath}`;
    events.push({ phase: "PreToolUse", hookId: "builtin-protected-path", tool: toolName, outcome: "deny", message: msg });
    return { allowed: false, events, denyReason: msg };
  }
  if (toolName === "run_command" && SHELL_PROTECTED_FILE_RE.test(command)) {
    const msg = "Accès shell direct aux fichiers protégés (.env, .dkd/mcp.json, .dkd/hooks.json) bloqué par le hook PreToolUse.";
    events.push({ phase: "PreToolUse", hookId: "builtin-shell-protected-file", tool: toolName, outcome: "deny", message: msg });
    return { allowed: false, events, denyReason: msg };
  }

  // 2. Built-in PreToolUse: scan anti-fuite de tokens/clés avant écriture
  if (toolName === "write_file" || toolName === "edit_file" || toolName === "multi_edit") {
    const payloadText =
      toolName === "write_file"
        ? String(args?.content || "")
        : toolName === "edit_file"
          ? String(args?.replacement || "")
          : Array.isArray(args?.edits)
            ? args.edits.map((e: any) => String(e?.replacement || "")).join("\n")
            : "";
    for (const pat of SECRET_LEAK_PATTERNS) {
      if (pat.regex.test(payloadText)) {
        const msg = `Secret détecté (${pat.label}) dans ${filePath || toolName} — écriture bloquée. Utilise une variable d'environnement.`;
        events.push({ phase: "PreToolUse", hookId: "builtin-secret-guard", tool: toolName, outcome: "deny", message: msg });
        return { allowed: false, events, denyReason: msg };
      }
    }
  }

  // 3. Built-in PreToolUse: commandes destructrices
  if (toolName === "run_command" && CATASTROPHIC_SHELL_PATTERNS.some((re) => re.test(command))) {
    const msg = "Commande destructrice bloquée par le hook PreToolUse.";
    events.push({ phase: "PreToolUse", hookId: "builtin-shell-guard", tool: toolName, outcome: "deny", message: msg });
    return { allowed: false, events, denyReason: msg };
  }

  // 4. Règles utilisateur `.dkd/hooks.json`
  for (const rule of config?.PreToolUse || []) {
    if (!matchesHookPattern(rule.matcher, toolName)) continue;
    if (rule.pathPattern && !matchesHookPattern(rule.pathPattern, filePath)) continue;
    if (rule.commandPattern && !matchesHookPattern(rule.commandPattern, command)) continue;
    const msg = rule.message || `Hook PreToolUse '${rule.id}' déclenché sur ${toolName}`;
    events.push({
      phase: "PreToolUse",
      hookId: rule.id || "custom-pre",
      tool: toolName,
      outcome: rule.action === "deny" ? "deny" : rule.action === "warn" ? "warn" : "allow",
      message: msg,
    });
    if (rule.action === "deny") {
      return { allowed: false, events, denyReason: msg };
    }
  }

  return { allowed: true, events };
}

/**
 * Exécute les hooks déterministes PostToolUse (validation JSON, audit secret, règles projet).
 */
export function runPostToolUseHooks(params: {
  toolName: string;
  args: Record<string, any>;
  writtenPath?: string;
  writtenContent?: string;
  config?: HooksConfigDocument;
}): { events: HookExecutionEvent[]; warnings: string[]; blocked?: boolean; denyReason?: string } {
  const { toolName, writtenPath, writtenContent, config } = params;
  const normWrittenPath = writtenPath ? normalizeWorkspaceRelPath(writtenPath) : "";
  const events: HookExecutionEvent[] = [];
  const warnings: string[] = [];
  let blocked = false;
  let denyReason: string | undefined;

  if (
    normWrittenPath &&
    typeof writtenContent === "string" &&
    (toolName === "write_file" || toolName === "edit_file" || toolName === "multi_edit")
  ) {
    // Validation déterministe JSON sur tout fichier .json modifié
    if (/\.json$/i.test(normWrittenPath)) {
      try {
        JSON.parse(writtenContent);
        events.push({
          phase: "PostToolUse",
          hookId: "builtin-json-validator",
          tool: toolName,
          outcome: "allow",
          message: `JSON valide : ${normWrittenPath}`,
        });
      } catch (err: any) {
        const msg = `JSON invalide dans ${normWrittenPath} : ${err?.message || "erreur de syntaxe"}`;
        events.push({
          phase: "PostToolUse",
          hookId: "builtin-json-validator",
          tool: toolName,
          outcome: "warn",
          message: msg,
        });
        warnings.push(msg);
      }
    }
  }

  for (const rule of config?.PostToolUse || []) {
    if (!matchesHookPattern(rule.matcher, toolName)) continue;
    if (rule.pathPattern && !matchesHookPattern(rule.pathPattern, normWrittenPath || "")) continue;
    const isDeny = rule.action === "deny";
    if (rule.check === "secret_scan" && typeof writtenContent === "string") {
      const hit = SECRET_LEAK_PATTERNS.find((p) => p.regex.test(writtenContent));
      if (hit) {
        const msg = rule.message || `Secret potentiel (${hit.label}) détecté dans ${normWrittenPath}`;
        events.push({ phase: "PostToolUse", hookId: rule.id || "custom-secret", tool: toolName, outcome: isDeny ? "deny" : "warn", message: msg });
        warnings.push(msg);
        if (isDeny) {
          blocked = true;
          denyReason = denyReason || msg;
        }
      }
    } else if (rule.check === "json_syntax" && typeof writtenContent === "string") {
      try {
        JSON.parse(writtenContent);
      } catch (err: any) {
        const msg = rule.message || `Syntaxe JSON invalide dans ${normWrittenPath} : ${err?.message || "erreur"}`;
        events.push({ phase: "PostToolUse", hookId: rule.id || "custom-json", tool: toolName, outcome: isDeny ? "deny" : "warn", message: msg });
        warnings.push(msg);
        if (isDeny) {
          blocked = true;
          denyReason = denyReason || msg;
        }
      }
    } else if (rule.message) {
      const outcome = isDeny ? "deny" : rule.action === "warn" ? "warn" : "allow";
      events.push({ phase: "PostToolUse", hookId: rule.id || "custom-post", tool: toolName, outcome, message: rule.message });
      if (outcome === "warn" || outcome === "deny") warnings.push(rule.message);
      if (isDeny) {
        blocked = true;
        denyReason = denyReason || rule.message;
      }
    }
  }

  return { events, warnings, ...(blocked ? { blocked: true, denyReason } : {}) };
}

/**
 * Exécute les hooks déterministes Stop avant de clôturer la session agent.
 */
export function runStopHooks(params: {
  todos: TodoItem[];
  buildVerified: boolean;
  filesWrittenCount: number;
  config?: HooksConfigDocument;
}): { shouldBlock: boolean; events: HookExecutionEvent[]; feedback: string } {
  const { todos, buildVerified, filesWrittenCount, config } = params;
  const events: HookExecutionEvent[] = [];
  const feedbackParts: string[] = [];
  let shouldBlock = false;

  const unfinished = todos.filter((t) => t.status !== "completed");
  if (todos.length > 0 && unfinished.length > 0) {
    const msg = `${unfinished.length} tâche(s) de la liste Todo restent non terminée(s) : ${unfinished
      .slice(0, 3)
      .map((t) => t.content)
      .join(" · ")}`;
    events.push({ phase: "Stop", hookId: "builtin-todos-gate", outcome: "warn", message: msg });
    feedbackParts.push(msg);
  }

  for (const rule of config?.Stop || []) {
    if (rule.check === "todos_complete" && unfinished.length > 0) {
      const msg = rule.message || `Termine d'abord les tâches restantes (${unfinished.length}).`;
      const outcome = rule.action === "deny" ? "deny" : "warn";
      events.push({ phase: "Stop", hookId: rule.id || "custom-stop-todos", outcome, message: msg });
      feedbackParts.push(msg);
      if (rule.action === "deny") shouldBlock = true;
    }
    if (rule.check === "build_clean" && filesWrittenCount > 0 && !buildVerified) {
      const msg = rule.message || "Le build de vérification n'a pas encore réussi.";
      const outcome = rule.action === "deny" ? "deny" : "warn";
      events.push({ phase: "Stop", hookId: rule.id || "custom-stop-build", outcome, message: msg });
      feedbackParts.push(msg);
      if (rule.action === "deny") shouldBlock = true;
    }
  }

  return {
    shouldBlock,
    events,
    feedback: feedbackParts.join("\n"),
  };
}

/**
 * Applique plusieurs remplacements ordonnés de façon 100 % ATOMIQUE sur un fichier.
 * Si un seul bloc `target` est introuvable, aucune modification n'est conservée.
 */
export function applyMultiEdit(content: string, edits: MultiEditOperation[]): MultiEditResult {
  if (!Array.isArray(edits) || edits.length === 0) {
    return { ok: false, content, appliedCount: 0, error: "Liste 'edits' vide." };
  }

  let working = String(content ?? "");
  let applied = 0;

  for (let i = 0; i < edits.length; i++) {
    const op = edits[i];
    const target = String(op?.target ?? "");
    const replacement = String(op?.replacement ?? "");
    if (!target) {
      return {
        ok: false,
        content,
        appliedCount: 0,
        failedIndex: i,
        error: `Édition #${i + 1} invalide : 'target' vide.`,
      };
    }

    if (!working.includes(target)) {
      return {
        ok: false,
        content,
        appliedCount: 0,
        failedIndex: i,
        error: `Édition #${i + 1} échouée : le bloc cible est introuvable (rollback atomique appliqué).`,
      };
    }

    if (op.replace_all) {
      working = working.split(target).join(replacement);
    } else {
      const idx = working.indexOf(target);
      working = working.slice(0, idx) + replacement + working.slice(idx + target.length);
    }
    applied++;
  }

  return {
    ok: true,
    content: working,
    appliedCount: applied,
  };
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "___DOUBLE_STAR___")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/___DOUBLE_STAR___/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

/**
 * Recherche avancée façon Claude Code Grep/Glob :
 *  - Mode Regex (`regex: true`) ou texte exact
 *  - Filtre de sous-dossier (`dir`) et motif glob (`include_glob`, ex: `src/components/*.tsx`)
 *  - Lignes de contexte avant/après (`context_lines`, max 3)
 */
export function searchWorkspaceFiles(
  files: Record<string, string>,
  options: {
    query: string;
    dir?: string;
    regex?: boolean;
    include_glob?: string;
    case_sensitive?: boolean;
    context_lines?: number;
    max_matches?: number;
  }
): { total: number; matches: RegexSearchMatch[]; truncated: boolean; error?: string } {
  const query = String(options.query || "").trim();
  if (!query) return { total: 0, matches: [], truncated: false };

  const cleanDir = String(options.dir || "")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  const globRe = options.include_glob ? globToRegExp(String(options.include_glob).trim()) : null;
  const ctxLines = Math.max(0, Math.min(3, Math.floor(Number(options.context_lines || 0))));
  const maxMatches = Math.max(1, Math.min(80, Math.floor(Number(options.max_matches || 40))));

  let matcher: RegExp | null = null;
  if (options.regex) {
    try {
      matcher = new RegExp(query, options.case_sensitive ? "" : "i");
    } catch (err: any) {
      return { total: 0, matches: [], truncated: false, error: `Expression régulière invalide : ${err?.message || query}` };
    }
  }
  const needleLower = query.toLowerCase();

  const matches: RegexSearchMatch[] = [];
  let total = 0;

  const paths = Object.keys(files || {}).sort();
  for (const relPath of paths) {
    if (
      relPath.startsWith("node_modules/") ||
      relPath.startsWith("dist/") ||
      relPath.startsWith(".git/") ||
      /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|zip)$/i.test(relPath)
    ) {
      continue;
    }
    if (cleanDir && relPath !== cleanDir && !relPath.startsWith(`${cleanDir}/`)) continue;
    if (globRe && !globRe.test(relPath)) continue;

    const lines = String(files[relPath] || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const hit = matcher
        ? matcher.test(line)
        : options.case_sensitive
          ? line.includes(query)
          : line.toLowerCase().includes(needleLower);
      if (!hit) continue;
      total++;
      if (matches.length < maxMatches) {
        const entry: RegexSearchMatch = {
          path: relPath,
          line: i + 1,
          text: line.slice(0, 240),
        };
        if (ctxLines > 0) {
          entry.contextBefore = lines.slice(Math.max(0, i - ctxLines), i).map((l) => l.slice(0, 180));
          entry.contextAfter = lines.slice(i + 1, Math.min(lines.length, i + 1 + ctxLines)).map((l) => l.slice(0, 180));
        }
        matches.push(entry);
      }
    }
  }

  return {
    total,
    matches,
    truncated: total > matches.length,
  };
}

// ============================================================================
// PONT HUMAN-IN-THE-LOOP EN D1 (ask_user, plan_approval, permission_request)
// ============================================================================

let _interactionsTableReady = false;

export async function ensureAgentInteractionsTable(db: D1Database): Promise<void> {
  if (_interactionsTableReady) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS dkd_studio_agent_interactions (
          id TEXT PRIMARY KEY,
          job_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          question TEXT NOT NULL,
          options_json TEXT NOT NULL DEFAULT '[]',
          plan_markdown TEXT DEFAULT '',
          tool_name TEXT DEFAULT '',
          tool_args_preview TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending',
          answer TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          resolved_at TEXT
        )
      `)
      .run();
    _interactionsTableReady = true;
  } catch {
    // Non-bloquant
  }
}

export async function createAgentInteraction(
  db: D1Database,
  input: Omit<AgentInteractionRecord, "status" | "createdAt" | "resolvedAt" | "answer">
): Promise<AgentInteractionRecord> {
  await ensureAgentInteractionsTable(db);
  const now = new Date().toISOString();
  await db
    .prepare(`
      INSERT INTO dkd_studio_agent_interactions (
        id, job_id, project_id, user_id, kind, title, question, options_json,
        plan_markdown, tool_name, tool_args_preview, status, answer, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', ?)
    `)
    .bind(
      input.id,
      input.jobId,
      input.projectId,
      input.userId,
      input.kind,
      input.title.slice(0, 200),
      input.question.slice(0, 2000),
      JSON.stringify(input.options || []),
      String(input.planMarkdown || "").slice(0, 12000),
      String(input.toolName || "").slice(0, 120),
      String(input.toolArgsPreview || "").slice(0, 800),
      now
    )
    .run();

  return {
    ...input,
    status: "pending",
    createdAt: now,
    resolvedAt: null,
  };
}

export async function resolveAgentInteraction(
  db: D1Database,
  params: {
    interactionId: string;
    projectId: string;
    userId: string;
    decision: "approved" | "rejected" | "answered";
    answer?: string;
  }
): Promise<boolean> {
  await ensureAgentInteractionsTable(db);
  const now = new Date().toISOString();
  const res = await db
    .prepare(`
      UPDATE dkd_studio_agent_interactions
      SET status = ?, answer = ?, resolved_at = ?
      WHERE id = ? AND project_id = ? AND user_id = ? AND status = 'pending'
    `)
    .bind(
      params.decision,
      String(params.answer || "").slice(0, 4000),
      now,
      params.interactionId,
      params.projectId,
      params.userId
    )
    .run();
  return Number(res?.meta?.changes || 0) > 0;
}

export async function getPendingProjectInteraction(
  db: D1Database,
  projectId: string,
  userId: string
): Promise<AgentInteractionRecord | null> {
  await ensureAgentInteractionsTable(db);
  const row: any = await db
    .prepare(`
      SELECT * FROM dkd_studio_agent_interactions
      WHERE project_id = ? AND user_id = ? AND status = 'pending'
      ORDER BY created_at DESC LIMIT 1
    `)
    .bind(projectId, userId)
    .first()
    .catch(() => null);
  if (!row) return null;
  let options: string[] = [];
  try {
    const parsed = JSON.parse(String(row.options_json || "[]"));
    if (Array.isArray(parsed)) options = parsed.map(String);
  } catch {}
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    projectId: String(row.project_id),
    userId: String(row.user_id),
    kind: row.kind as AgentInteractionRecord["kind"],
    title: String(row.title || ""),
    question: String(row.question || ""),
    options,
    planMarkdown: String(row.plan_markdown || ""),
    toolName: String(row.tool_name || ""),
    toolArgsPreview: String(row.tool_args_preview || ""),
    status: row.status as AgentInteractionRecord["status"],
    answer: String(row.answer || ""),
    createdAt: String(row.created_at || ""),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  };
}

export async function waitForAgentInteractionResolution(params: {
  db: D1Database;
  interactionId: string;
  isCancelled: () => Promise<boolean>;
  timeoutMs?: number;
  pollIntervalMs?: number;
}): Promise<{ status: "approved" | "rejected" | "answered" | "timed_out" | "cancelled"; answer: string }> {
  const { db, interactionId, isCancelled, timeoutMs = 110_000, pollIntervalMs = 1800 } = params;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await isCancelled()) {
      return { status: "cancelled", answer: "" };
    }
    const row: any = await db
      .prepare(`SELECT status, answer FROM dkd_studio_agent_interactions WHERE id = ? LIMIT 1`)
      .bind(interactionId)
      .first()
      .catch(() => null);

    if (row && row.status && row.status !== "pending") {
      return {
        status: row.status as "approved" | "rejected" | "answered",
        answer: String(row.answer || ""),
      };
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  await db
    .prepare(`UPDATE dkd_studio_agent_interactions SET status = 'timed_out', resolved_at = ? WHERE id = ? AND status = 'pending'`)
    .bind(new Date().toISOString(), interactionId)
    .run()
    .catch(() => {});

  return { status: "timed_out", answer: "" };
}
