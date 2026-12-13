/**
 * ============================================================================
 * DKD STUDIO — PHASE 4 PARALLEL TOOL EXECUTION & PROMPT CACHING HELPERS
 * ============================================================================
 * 1. `partitionToolCallsIntoBatches` : regroupe en toute sécurité les appels
 *    d'outils indépendants (lectures, search_media, generate_image, write_file
 *    sur des chemins distincts) en lots parallèles (max 4 simultanés pour
 *    respecter la limite de 6 connexions sortantes Cloudflare Workers), tout en
 *    garantissant des barrières strictement séquentielles pour edit_file,
 *    run_command, typecheck, start_preview, inspect_and_test_preview et finish.
 * 2. `computeEffectivePromptTokens` : applique la remise réelle du Prompt
 *    Caching (les tokens lus depuis le cache coûtent 10 % du tarif normal).
 * 3. `applyAnthropicPromptCaching` : ajoute les marqueurs `cache_control:
 *    { type: "ephemeral" }` sur le system prompt, le schéma d'outils et
 *    l'historique multi-tours (Anthropic & OpenRouter Claude).
 * ============================================================================
 */

export interface BatchableToolCall {
  id: string;
  name: string;
  arguments: Record<string, any>;
  truncated?: boolean;
  parseError?: string | null;
}

export interface ToolExecutionBatch<T extends BatchableToolCall = BatchableToolCall> {
  parallel: boolean;
  calls: Array<{ index: number; call: T }>;
}

import { normalizeWorkspaceRelPath } from "./phase1Guards";

const PARALLEL_READ_AND_MEDIA_TOOLS = new Set([
  "read_file",
  "list_files",
  "search_code",
  "search_media",
  "generate_image",
  "list_public_apis",
  "get_server_logs",
  // Note Lot 6A : load_skill (qui écrit src/index.css + DESIGN.md) et spawn_subagent
  // (qui exécute tsc --noEmit) sont des barrières séquentielles pour éviter toute race avec write_file.
]);

function normalizePathKey(raw: unknown): string {
  return normalizeWorkspaceRelPath(raw).toLowerCase();
}

/**
 * Découpe une liste d'appels d'outils d'un même tour LLM en lots ordonnés :
 *  - Lots parallèles (`parallel: true`, max `maxConcurrency` appels) sans aucun
 *    conflit de chemin de fichier.
 *  - Barrières séquentielles (`parallel: false`) pour tout outil à effet de bord
 *    global (commandes shell, build, preview, QA, edit_file, delete_file, finish).
 *
 * L'indice original `index` est conservé sur chaque item afin de réinjecter les
 * réponses `role: "tool"` dans l'ordre EXACT attendu par OpenAI/Anthropic.
 */
export function partitionToolCallsIntoBatches<T extends BatchableToolCall>(
  toolCalls: T[],
  maxConcurrency = 4,
  options?: { serializeWrites?: boolean }
): ToolExecutionBatch<T>[] {
  const limit = Math.max(1, Math.min(6, Math.floor(maxConcurrency) || 4));
  const serializeWrites = Boolean(options?.serializeWrites);
  const batches: ToolExecutionBatch<T>[] = [];

  let currentParallel: Array<{ index: number; call: T }> = [];
  let currentWritePaths = new Set<string>();
  let currentReadPaths = new Set<string>();

  const flushParallel = () => {
    if (currentParallel.length === 0) return;
    batches.push({
      parallel: currentParallel.length > 1,
      calls: currentParallel,
    });
    currentParallel = [];
    currentWritePaths = new Set<string>();
    currentReadPaths = new Set<string>();
  };

  for (let index = 0; index < toolCalls.length; index++) {
    const call = toolCalls[index];
    const name = String(call.name || "");

    const isReadOrMedia = PARALLEL_READ_AND_MEDIA_TOOLS.has(name);
    const isWriteFile = name === "write_file" && !serializeWrites;

    if (!isReadOrMedia && !isWriteFile) {
      // Barrière strictement séquentielle (run_command, edit_file, delete_file, set_plan, start_preview, QA, finish, ou write_file en mode ask…)
      flushParallel();
      batches.push({ parallel: false, calls: [{ index, call }] });
      continue;
    }

    const pathKey = normalizePathKey(call.arguments?.path);

    // Vérifier absence de conflit lecture/écriture ou double écriture sur le même chemin
    const hasConflict =
      (isWriteFile && Boolean(pathKey) && (currentWritePaths.has(pathKey) || currentReadPaths.has(pathKey))) ||
      (name === "read_file" && Boolean(pathKey) && currentWritePaths.has(pathKey));

    if (hasConflict || currentParallel.length >= limit) {
      flushParallel();
    }

    currentParallel.push({ index, call });
    if (isWriteFile && pathKey) currentWritePaths.add(pathKey);
    if (name === "read_file" && pathKey) currentReadPaths.add(pathKey);
  }

  flushParallel();
  return batches;
}

/**
 * Calcule le nombre effectif de tokens d'entrée facturables en tenant compte du
 * Prompt Caching : les tokens lus depuis le cache (`cacheReadTokens`) ne pèsent
 * que 10 % du coût normal, tandis que l'écriture cache (`cacheCreationTokens`) pèse 125 % (tarif Anthropic).
 */
export function computeEffectivePromptTokens(usage: {
  inputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
}): number {
  const baseInput = Math.max(0, Number(usage.inputTokens || 0));
  const cacheRead = Math.max(0, Number(usage.cacheReadTokens || 0));
  const cacheCreate = Math.max(0, Number(usage.cacheCreationTokens || 0));
  return Math.round(baseInput + cacheCreate * 1.25 + cacheRead * 0.1);
}

/**
 * Ajoute les points de mise en cache éphémère Anthropic (`cache_control: { type: "ephemeral" }`)
 * sur :
 *  1. Le bloc `system` (si >= 1024 car.)
 *  2. Le dernier outil de `tools` (met en cache l'ensemble du schéma des 18 outils)
 *  3. Le dernier message `user` précédent dans la conversation multi-tours
 */
export function buildAnthropicCachedFields(params: {
  systemText: string;
  tools: Array<{ name: string; description: string; input_schema: Record<string, any> }>;
  messages: Array<{ role: "user" | "assistant"; content: any }>;
}): {
  system: string | Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  tools?: Array<{
    name: string;
    description: string;
    input_schema: Record<string, any>;
    cache_control?: { type: "ephemeral" };
  }>;
  messages: Array<{ role: "user" | "assistant"; content: any }>;
} {
  const { systemText, tools, messages } = params;

  const system =
    systemText.length >= 1024
      ? [{ type: "text" as const, text: systemText, cache_control: { type: "ephemeral" as const } }]
      : systemText;

  let cachedTools:
    | Array<{
        name: string;
        description: string;
        input_schema: Record<string, any>;
        cache_control?: { type: "ephemeral" };
      }>
    | undefined;

  if (tools.length > 0) {
    cachedTools = tools.map((t, idx) =>
      idx === tools.length - 1 ? { ...t, cache_control: { type: "ephemeral" as const } } : t
    );
  }

  // Cloner superficiellement les messages et poser un point de cache sur l'avant-dernier message user
  // (ou le dernier si 2+ tours), ce qui met en cache tout le préfixe conversationnel.
  const clonedMessages = messages.map((m) => ({
    ...m,
    content: Array.isArray(m.content) ? m.content.map((b: any) => (b && typeof b === "object" ? { ...b } : b)) : m.content,
  }));

  if (clonedMessages.length >= 3) {
    for (let i = clonedMessages.length - 2; i >= 0; i--) {
      const msg = clonedMessages[i];
      if (msg.role !== "user") continue;
      if (typeof msg.content === "string" && msg.content.length >= 200) {
        msg.content = [{ type: "text", text: msg.content, cache_control: { type: "ephemeral" } }];
        break;
      }
      if (Array.isArray(msg.content) && msg.content.length > 0) {
        const lastBlock = msg.content[msg.content.length - 1];
        if (lastBlock && typeof lastBlock === "object") {
          lastBlock.cache_control = { type: "ephemeral" };
          break;
        }
      }
    }
  }

  return {
    system,
    ...(cachedTools ? { tools: cachedTools } : {}),
    messages: clonedMessages,
  };
}
