/**
 * ============================================================================
 * DKD STUDIO — PHASE 7 : ARCHITECTURE INTERNE CLAUDE CODE
 * ============================================================================
 * Apporte les 5 briques structurantes de l'architecture interne de Claude Code :
 *  1. Diff unifié chirurgical (`computeCompactUnifiedDiff`) avec compteurs + / -
 *  2. Mémoire persistante de projet (`STUDIO.md` / `CLAUDE.md`) auto-injectée
 *  3. Auto-Compact sémantique multi-tours (`runSemanticAutoCompact`)
 *  4. Sous-agent dynamique à contexte isolé (`runIsolatedSubagent` : Explore/Debug/Plan/Refactor)
 *  5. Checkpoints de workspace par tour pour Rewind 1-clic
 * ============================================================================
 */

import { Env, StudioModelConfig } from "./types";
import { AgentToolSpec, LlmTurnMessage, runLlmAgentTurn } from "./llmProvider";
import {
  CompactableMessage,
  compactAgentConversationHistory,
  computeTurnCredits,
  resolveOutputTokenMultiplier,
} from "./phase2Optimizer";

export interface FileDiffSummary {
  path: string;
  action: "create" | "edit" | "delete";
  addedLines: number;
  removedLines: number;
  preview: string;
}

export interface TurnCheckpointInfo {
  id: string;
  turn: number;
  label: string;
  createdAt: number;
  filesCount: number;
  touchedPaths: string[];
}

export type SubagentRole = "explore" | "debug" | "plan" | "refactor";

export interface SubagentRunResult {
  ok: boolean;
  role: SubagentRole;
  task: string;
  summary: string;
  filesInspected: string[];
  turnsUsed: number;
  promptTokens: number;
  completionTokens: number;
  creditsSpent?: number;
}

/**
 * Formate une tranche numérotée d'un fichier (`startLine`..`endLine`, 1-indexed)
 * à la manière de `Read(offset, limit)` dans Claude Code.
 */
export function sliceFileWithLineNumbers(
  content: string,
  startLine?: number,
  endLine?: number,
  maxChars = 26_000
): { text: string; totalLines: number; fromLine: number; toLine: number; truncated: boolean } {
  const lines = String(content ?? "").split("\n");
  const totalLines = lines.length;
  const from = Math.max(1, Math.min(totalLines || 1, Math.floor(Number(startLine) || 1)));
  const defaultTo = startLine ? Math.min(totalLines, from + 249) : totalLines;
  const to = Math.max(from, Math.min(totalLines || 1, Math.floor(Number(endLine) || defaultTo)));

  const numbered: string[] = [];
  let charCount = 0;
  let truncated = false;
  let lastLineIncluded = from - 1;

  for (let i = from; i <= to; i++) {
    const lineStr = `${i}: ${lines[i - 1] ?? ""}`;
    if (charCount + lineStr.length + 1 > maxChars && numbered.length > 0) {
      truncated = true;
      break;
    }
    numbered.push(lineStr);
    charCount += lineStr.length + 1;
    lastLineIncluded = i;
  }

  return {
    text: numbered.join("\n"),
    totalLines,
    fromLine: from,
    toLine: Math.max(from, lastLineIncluded),
    truncated: truncated || to < totalLines,
  };
}

/**
 * Calcule un diff unifié compact (+/-) entre deux versions d'un fichier.
 * Utilise un algorithme LCS borné sur la zone modifiée (O(n) sur les préfixes/suffixes communs)
 * pour tourner en < 2 ms dans un Cloudflare Worker.
 */
export function computeCompactUnifiedDiff(
  path: string,
  beforeContent: string | undefined | null,
  afterContent: string | undefined | null,
  action: "create" | "edit" | "delete" = "edit",
  maxPreviewLines = 42
): FileDiffSummary {
  const oldLines = beforeContent ? String(beforeContent).replace(/\r\n/g, "\n").split("\n") : [];
  const newLines = afterContent ? String(afterContent).replace(/\r\n/g, "\n").split("\n") : [];

  if (action === "delete") {
    const previewLines = oldLines.slice(0, maxPreviewLines).map((l) => `- ${l}`);
    if (oldLines.length > maxPreviewLines) {
      previewLines.push(`... (${oldLines.length - maxPreviewLines} lignes supprimées)`);
    }
    return {
      path,
      action,
      addedLines: 0,
      removedLines: oldLines.length,
      preview: previewLines.join("\n"),
    };
  }

  if (action === "create" || oldLines.length === 0) {
    const previewLines = newLines.slice(0, maxPreviewLines).map((l) => `+ ${l}`);
    if (newLines.length > maxPreviewLines) {
      previewLines.push(`... (+${newLines.length - maxPreviewLines} lignes)`);
    }
    return {
      path,
      action: "create",
      addedLines: newLines.length,
      removedLines: 0,
      preview: previewLines.join("\n"),
    };
  }

  // Rétrécir préfixe et suffixe identiques
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= prefix && newEnd >= prefix && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd--;
    newEnd--;
  }

  const oldMid = oldLines.slice(prefix, oldEnd + 1);
  const newMid = newLines.slice(prefix, newEnd + 1);

  const ops: Array<{ type: "ctx" | "del" | "add"; line: string }> = [];
  let addedLines = 0;
  let removedLines = 0;

  // LCS exact si la fenêtre modifiée reste raisonnable, sinon diff par hachage/fenêtre
  const m = oldMid.length;
  const n = newMid.length;
  if (m === 0 && n === 0) {
    return { path, action: "edit", addedLines: 0, removedLines: 0, preview: "" };
  }

  if (m * n <= 160_000) {
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (oldMid[i] === newMid[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const a = dp[(i + 1) * stride + j];
          const b = dp[i * stride + (j + 1)];
          dp[i * stride + j] = a >= b ? a : b;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (oldMid[i] === newMid[j]) {
        ops.push({ type: "ctx", line: oldMid[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        ops.push({ type: "del", line: oldMid[i] });
        removedLines++;
        i++;
      } else {
        ops.push({ type: "add", line: newMid[j] });
        addedLines++;
        j++;
      }
    }
    while (i < m) {
      ops.push({ type: "del", line: oldMid[i++] });
      removedLines++;
    }
    while (j < n) {
      ops.push({ type: "add", line: newMid[j++] });
      addedLines++;
    }
  } else {
    for (const l of oldMid) {
      ops.push({ type: "del", line: l });
      removedLines++;
    }
    for (const l of newMid) {
      ops.push({ type: "add", line: l });
      addedLines++;
    }
  }

  const outLines: string[] = [];
  outLines.push(`@@ -${prefix + 1},${oldMid.length} +${prefix + 1},${newMid.length} @@`);
  if (prefix > 0) {
    outLines.push(`  ${oldLines[prefix - 1]}`);
  }
  for (const op of ops) {
    if (outLines.length >= maxPreviewLines) break;
    if (op.type === "del") outLines.push(`- ${op.line}`);
    else if (op.type === "add") outLines.push(`+ ${op.line}`);
    else if (outLines.length < maxPreviewLines - 2) outLines.push(`  ${op.line}`);
  }
  if (oldEnd + 1 < oldLines.length && outLines.length < maxPreviewLines) {
    outLines.push(`  ${oldLines[oldEnd + 1]}`);
  }
  const hiddenCount = Math.max(0, ops.length - (outLines.length - 1));
  if (hiddenCount > 0) {
    outLines.push(`... (+${hiddenCount} lignes de diff)`);
  }

  return {
    path,
    action: "edit",
    addedLines,
    removedLines,
    preview: outLines.join("\n"),
  };
}

/**
 * Extrait la mémoire persistante du projet (`STUDIO.md` ou `CLAUDE.md`) depuis les fichiers du workspace.
 */
export function extractProjectMemoryFromFiles(files: Record<string, string>): string {
  const raw =
    files["STUDIO.md"] ||
    files["CLAUDE.md"] ||
    files[".dkd/MEMORY.md"] ||
    "";
  const cleaned = String(raw || "").trim();
  if (!cleaned) return "";
  return cleaned.slice(0, 3600);
}

/**
 * Construit ou met à jour `STUDIO.md` (équivalent `CLAUDE.md`) avec les décisions d'architecture,
 * conventions et préférences apprises sur le projet.
 */
export function mergeStudioMemoryDocument(params: {
  existingMemory: string;
  projectName: string;
  section: string;
  note: string;
}): string {
  const { existingMemory, projectName, section, note } = params;
  const cleanSection = String(section || "Conventions & Architecture").trim().slice(0, 80);
  const cleanNote = String(note || "").trim().slice(0, 1200);
  if (!cleanNote) return existingMemory;

  const base = existingMemory.trim()
    ? existingMemory.trim()
    : `# STUDIO.md — Mémoire Projet (${projectName})\n\nCe fichier est lu automatiquement par DKD Studio à chaque session pour préserver l'architecture, le design et les conventions du projet.`;

  const heading = `## ${cleanSection}`;
  const entry = `- ${cleanNote}`;

  if (base.includes(heading)) {
    if (base.includes(cleanNote)) return base.slice(0, 4500);
    return base.replace(heading, `${heading}\n${entry}`).slice(0, 4500);
  }

  return `${base}\n\n${heading}\n${entry}`.slice(0, 4500);
}

/**
 * Estime rapidement le nombre de tokens d'une conversation agentique (~3.6 car./token).
 */
export function estimateConversationTokens(messages: CompactableMessage[]): number {
  let chars = 0;
  for (const m of messages) {
    if (!m) continue;
    if (typeof m.content === "string") {
      chars += m.content.length;
    } else if (m.content != null) {
      try {
        chars += JSON.stringify(m.content).length;
      } catch {
        chars += 200;
      }
    }
    if (Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls) {
        chars += (tc.function?.name?.length || 0) + (tc.function?.arguments?.length || 0) + 24;
      }
    }
  }
  return Math.ceil(chars / 3.6);
}

/**
 * Auto-Compact sémantique (niveau Claude Code) :
 *  1. Applique d'abord la compaction mécanique (Phase 2).
 *  2. Si la conversation dépasse le seuil (`tokenThreshold` ou `minMessages`), résume
 *     sémantiquement tout l'historique intermédiaire via un appel LLM rapide (avec secours
 *     déterministe si l'appel échoue) et réinitialise proprement le tableau `messages` en place.
 */
export async function runSemanticAutoCompact(params: {
  env: Env;
  candidates: StudioModelConfig[];
  messages: LlmTurnMessage[];
  writtenFiles: string[];
  tokenThreshold?: number;
  keepRecent?: number;
  minCompressibleMessages?: number;
}): Promise<{
  compacted: boolean;
  beforeTokens: number;
  afterTokens: number;
  summary: string;
  usedLlm: boolean;
  promptTokens: number;
  completionTokens: number;
  tokensPerCredit: number;
  creditsSpent: number;
}> {
  const {
    env,
    candidates,
    messages,
    writtenFiles,
    tokenThreshold = 26_000,
    keepRecent = 6,
    minCompressibleMessages = 4,
  } = params;

  const beforeTokens = estimateConversationTokens(messages);
  compactAgentConversationHistory(messages, keepRecent);
  const afterMechanical = estimateConversationTokens(messages);

  const emptyResult = (afterTokens: number) => ({
    compacted: false,
    beforeTokens,
    afterTokens,
    summary: "",
    usedLlm: false,
    promptTokens: 0,
    completionTokens: 0,
    tokensPerCredit: 1000,
    creditsSpent: 0,
  });

  if (afterMechanical < tokenThreshold && messages.length < 24) {
    return emptyResult(afterMechanical);
  }

  // Identifier l'index du prompt utilisateur actif (situé après un éventuel history de chat)
  // afin de ne JAMAIS compacter ni perdre le cahier des charges / DESIGN.md du tour en cours !
  let headEnd = 2;
  for (let i = 1; i < messages.length; i++) {
    const msg = messages[i];
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      headEnd = Math.max(2, i);
      break;
    }
    if (msg.role === "tool") {
      headEnd = Math.max(2, i - 1);
      break;
    }
  }
  headEnd = Math.min(headEnd, Math.max(2, messages.length - keepRecent));

  // Garantir une frontière de coupe propre : ne jamais couper entre un assistant(tool_calls) et ses tool_results
  let cutIndex = Math.max(headEnd, messages.length - keepRecent);
  while (cutIndex > headEnd && messages[cutIndex]?.role === "tool") {
    cutIndex--;
  }
  const compressibleCount = cutIndex - headEnd;
  if (cutIndex <= headEnd + 1 || compressibleCount < minCompressibleMessages) {
    return emptyResult(afterMechanical);
  }

  const middleSlice = messages.slice(headEnd, cutIndex);
  // Éviter de re-compacter en boucle un bloc déjà compacté sans suffisamment de nouveaux messages
  const nonCompactedCount = middleSlice.filter(
    (m) => !(m.role === "user" && typeof m.content === "string" && m.content.includes("<compacted_session_state>"))
  ).length;
  if (nonCompactedCount < minCompressibleMessages) {
    return emptyResult(afterMechanical);
  }

  const transcriptLines: string[] = [];
  for (const m of middleSlice) {
    if (m.role === "assistant") {
      const text = typeof m.content === "string" ? m.content.trim().slice(0, 260) : "";
      const tools = Array.isArray(m.tool_calls)
        ? m.tool_calls.map((tc) => `${tc.function.name}`).join(", ")
        : "";
      if (text || tools) {
        transcriptLines.push(`ASSISTANT: ${text}${tools ? ` [outils: ${tools}]` : ""}`);
      }
    } else if (m.role === "tool") {
      const content = typeof m.content === "string" ? m.content.slice(0, 220) : "";
      transcriptLines.push(`TOOL(${m.name || "tool"}): ${content}`);
    } else if (m.role === "user") {
      const text = typeof m.content === "string" ? m.content.slice(0, 260) : "";
      if (text) transcriptLines.push(`USER: ${text}`);
    }
  }

  const transcript = transcriptLines.join("\n").slice(0, 9000);
  let summary = "";
  let usedLlm = false;
  let compactPromptTokens = 0;
  let compactCompletionTokens = 0;
  let compactTpc = 1000;
  let compactCreditsSpent = 0;

  if (candidates.length > 0 && transcript.length > 200) {
    try {
      const fastTurn = await runLlmAgentTurn({
        env,
        candidates: candidates.slice(0, 2),
        tools: [],
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content:
              "Tu es le moteur Auto-Compact de DKD Studio. Produis un résumé technique ultra-concis en français (max 12 lignes à puces) couvrant : (1) ce qui est déjà implémenté, (2) les fichiers modifiés, (3) les erreurs déjà corrigées, (4) ce qu'il reste à vérifier.",
          },
          {
            role: "user",
            content: `Fichiers touchés : ${writtenFiles.slice(0, 20).join(", ") || "aucun"}\n\nHistorique à compacter :\n${transcript}`,
          },
        ],
      });
      compactPromptTokens = fastTurn.promptTokens || Math.ceil(transcript.length / 4);
      compactCompletionTokens = fastTurn.completionTokens || Math.ceil((fastTurn.text?.length || 120) / 4);
      compactTpc = fastTurn.tokensPerCredit || 1000;
      compactCreditsSpent = computeTurnCredits(
        compactPromptTokens,
        compactCompletionTokens,
        compactTpc,
        resolveOutputTokenMultiplier(fastTurn.providerUsed)
      );
      if (fastTurn.text && fastTurn.text.trim().length > 40) {
        summary = fastTurn.text.trim().slice(0, 1800);
        usedLlm = true;
      }
    } catch {
      // Fallback déterministe ci-dessous
    }
  }

  if (!summary) {
    summary = [
      `• Fichiers déjà écrits/modifiés : ${writtenFiles.slice(0, 20).join(", ") || "aucun"}.`,
      `• ${middleSlice.length} messages intermédiaires compactés pour préserver la fenêtre de contexte.`,
      `• Consulte \`read_file\` avec \`start_line\`/\`end_line\` si tu dois vérifier un détail de code.`,
    ].join("\n");
  }

  const compactedBlock: LlmTurnMessage = {
    role: "user",
    content: `<compacted_session_state>\n${summary}\n</compacted_session_state>\nContinue exactement là où tu en étais sans refaire le travail déjà terminé.`,
  };

  const head = messages.slice(0, headEnd);
  const tail = messages.slice(cutIndex);
  messages.splice(0, messages.length, ...head, compactedBlock, ...tail);

  const afterTokens = estimateConversationTokens(messages);
  return {
    compacted: true,
    beforeTokens,
    afterTokens,
    summary,
    usedLlm,
    promptTokens: compactPromptTokens,
    completionTokens: compactCompletionTokens,
    tokensPerCredit: compactTpc,
    creditsSpent: compactCreditsSpent,
  };
}

const SUBAGENT_TOOLS: AgentToolSpec[] = [
  {
    name: "list_files",
    description: "Liste les fichiers présents dans /workspace.",
    parameters: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Sous-dossier optionnel (ex: src)." },
      },
    },
  },
  {
    name: "search_code",
    description: "Recherche un texte ou symbole dans les fichiers source de /workspace.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texte ou symbole à rechercher." },
        dir: { type: "string", description: "Sous-dossier optionnel." },
      },
      required: ["query"],
    },
  },
  {
    name: "read_file",
    description: "Lit un fichier (ou une plage de lignes start_line..end_line) en lecture seule.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif du fichier." },
        start_line: { type: "number", description: "Ligne de début (1-indexed, optionnel)." },
        end_line: { type: "number", description: "Ligne de fin (1-indexed, optionnel)." },
      },
      required: ["path"],
    },
  },
  {
    name: "typecheck",
    description: "Exécute npx tsc --noEmit pour lister les erreurs TypeScript exactes.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_server_logs",
    description: "Lit les dernières lignes de logs du serveur de développement.",
    parameters: { type: "object", properties: {} },
  },
];

/**
 * Exécute un sous-agent autonome à contexte isolé (style outil `Agent`/`Task` de Claude Code).
 * Il inspecte le codebase en lecture seule sur 1 à 5 tours et renvoie uniquement un rapport synthétique
 * à l'agent principal sans jamais polluer la fenêtre de contexte parente.
 */
export async function runIsolatedSubagent(params: {
  env: Env;
  candidates: StudioModelConfig[];
  role: SubagentRole;
  task: string;
  projectId: string;
  readOnlyBridge: {
    listFiles: (dir: string) => Promise<string[]>;
    searchCode: (query: string, dir: string) => Promise<any>;
    readFile: (path: string) => Promise<{ exists: boolean; content: string; size: number }>;
    typecheck: () => Promise<{ ok: boolean; output: string }>;
    getServerLogs: () => Promise<{ logs: string }>;
  };
  onProgress?: (statusText: string) => void;
}): Promise<SubagentRunResult> {
  const { env, candidates, role, task, readOnlyBridge, onProgress } = params;
  const filesInspected = new Set<string>();
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalCreditsSpent = 0;

  const roleInstructions: Record<SubagentRole, string> = {
    explore:
      "Tu es un sous-agent **Explore** en lecture seule. Localise rapidement les fichiers, composants, types et flux pertinents, puis rends un rapport précis avec chemins et numéros de lignes.",
    debug:
      "Tu es un sous-agent **Debug** en lecture seule. Diagnostique la cause racine exacte (TS, runtime, logs ou état) en lisant les fichiers ciblés, puis donne le correctif exact à appliquer.",
    plan:
      "Tu es un sous-agent **Plan** en lecture seule. Analyse l'existant et conçois un plan d'implémentation chirurgical fichier par fichier sans rien casser.",
    refactor:
      "Tu es un sous-agent **Refactor** en lecture seule. Audite les couplages, imports et types partagés et propose le découpage le plus propre et sûr.",
  };

  const subMessages: LlmTurnMessage[] = [
    {
      role: "system",
      content: `${roleInstructions[role]}\nRègles strictes :\n- Tu travailles dans un contexte isolé (max 4 tours d'outils).\n- Utilise \`list_files\`, \`search_code\` et \`read_file\` (avec \`start_line\`/\`end_line\`) de manière ciblée.\n- Dès que tu as assez d'informations, réponds directement sans outil avec un rapport structuré et concis en français (max 2000 car.) contenant les chemins exacts, lignes clés et recommandations.`,
    },
    {
      role: "user",
      content: `Mission (${role}) : ${task}`,
    },
  ];

  const MAX_SUB_TURNS = 5;
  let finalSummary = "";
  let turnsUsed = 0;

  for (let t = 1; t <= MAX_SUB_TURNS; t++) {
    turnsUsed = t;
    onProgress?.(`Sous-agent ${role} · tour ${t}/${MAX_SUB_TURNS}…`);

    const allowTools = t < MAX_SUB_TURNS;
    let turnResult;
    try {
      turnResult = await runLlmAgentTurn({
        env,
        candidates,
        messages: subMessages,
        tools: allowTools ? SUBAGENT_TOOLS : [],
        temperature: 0.15,
      });
    } catch (err: any) {
      return {
        ok: false,
        role,
        task,
        summary: `Sous-agent interrompu : ${err?.message || "erreur LLM"}`,
        filesInspected: Array.from(filesInspected),
        turnsUsed,
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        creditsSpent: totalCreditsSpent,
      };
    }

    const turnP = turnResult.promptTokens || 0;
    const turnC = turnResult.completionTokens || 0;
    totalPromptTokens += turnP;
    totalCompletionTokens += turnC;
    totalCreditsSpent += computeTurnCredits(
      turnP,
      turnC,
      turnResult.tokensPerCredit || 1000,
      resolveOutputTokenMultiplier(turnResult.providerUsed)
    );

    if (!turnResult.toolCalls || turnResult.toolCalls.length === 0) {
      finalSummary = (turnResult.text || "").trim();
      break;
    }

    // Toujours tronquer AVANT d'enregistrer assistant.tool_calls pour garantir une parité stricte 1-à-1
    // entre tool_calls et role: "tool" (zéro crash HTTP 400 Anthropic/OpenAI).
    const callsToRun = turnResult.toolCalls.slice(0, 6);

    subMessages.push({
      role: "assistant",
      content: turnResult.text || "",
      tool_calls: callsToRun.map((tc) => ({
        id: tc.id,
        type: "function",
        function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) },
      })),
    });

    for (const tc of callsToRun) {
      let outStr = "";
      try {
        if (tc.name === "list_files") {
          const list = await readOnlyBridge.listFiles(String(tc.arguments?.dir || ""));
          outStr = JSON.stringify({ ok: true, count: list.length, files: list.slice(0, 80) });
        } else if (tc.name === "search_code") {
          const found = await readOnlyBridge.searchCode(
            String(tc.arguments?.query || ""),
            String(tc.arguments?.dir || "")
          );
          outStr = JSON.stringify({ ok: true, ...found }).slice(0, 6000);
        } else if (tc.name === "read_file") {
          const path = String(tc.arguments?.path || "").trim();
          if (path) filesInspected.add(path);
          const f = await readOnlyBridge.readFile(path);
          if (f.exists) {
            const sliced = sliceFileWithLineNumbers(
              f.content,
              tc.arguments?.start_line,
              tc.arguments?.end_line,
              12_000
            );
            outStr = JSON.stringify({
              ok: true,
              path,
              totalLines: sliced.totalLines,
              range: `${sliced.fromLine}-${sliced.toLine}`,
              truncated: sliced.truncated,
              content: sliced.text,
            });
          } else {
            outStr = JSON.stringify({ ok: false, path, error: "Fichier introuvable" });
          }
        } else if (tc.name === "typecheck") {
          const tcRes = await readOnlyBridge.typecheck();
          outStr = JSON.stringify({ ok: tcRes.ok, output: tcRes.output.slice(0, 4000) });
        } else if (tc.name === "get_server_logs") {
          const lg = await readOnlyBridge.getServerLogs();
          outStr = JSON.stringify({ ok: true, logs: (lg.logs || "").slice(-2500) });
        } else {
          outStr = JSON.stringify({ ok: false, error: `Outil non autorisé en sous-agent : ${tc.name}` });
        }
      } catch (e: any) {
        outStr = JSON.stringify({ ok: false, error: e?.message || "Erreur outil" });
      }

      subMessages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: tc.name,
        content: outStr,
      });
    }
  }

  return {
    ok: true,
    role,
    task,
    summary:
      finalSummary.slice(0, 2400) ||
      `Analyse terminée sur ${filesInspected.size} fichier(s) (${Array.from(filesInspected).join(", ")}).`,
    filesInspected: Array.from(filesInspected),
    turnsUsed,
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    creditsSpent: totalCreditsSpent,
  };
}
