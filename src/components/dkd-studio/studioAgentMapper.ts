/**
 * ============================================================================
 * DKD STUDIO — PHASE 3 : MAPPER PUR UIMessage (AI SDK v7) -> ÉTAT IDE STUDIO
 * ============================================================================
 * Module 100 % pur (sans dépendance DOM/React) testable unitairement sous Node :
 *  - Traduit les messages AI SDK v7 (`UIMessage[]`) + l'état durable `StudioAgent`
 *    en `StudioChatMessage[]`, `StudioLiveAgentState` et `StudioToolApprovalItem`
 *  - Extrait automatiquement toute demande `approval-requested` (`needsApproval`)
 *    vers la carte interactive Autoriser / Refuser de `AgentChatPane`
 *  - Produit des libellés d'outils propres en français sans jamais exposer de
 *    gros blocs de code brut dans le fil de conversation.
 * ============================================================================
 */

import {
  StudioActivityItem,
  StudioChatMessage,
  StudioLiveAgentState,
  StudioPendingInteraction,
  StudioPermissionMode,
  StudioPlanStep,
  StudioQaReport,
} from './types';

export interface StudioAgentRemoteState {
  projectId: string;
  projectName: string;
  status: 'idle' | 'running' | 'waiting_approval' | 'error';
  activeModelId: string;
  activeModelName: string;
  permissionMode: StudioPermissionMode;
  designPresetId: string;
  previewUrl: string | null;
  previewPort: number | null;
  planTitle: string;
  planSteps: StudioPlanStep[];
  filesRevision: number;
  lastBuildOk: boolean | null;
  lastQaScore: number | null;
  creditsSpentSession: number;
  creditsRemaining: number | null;
  lastError: string | null;
  lastTurnTruncated?: boolean;
  updatedAt: string;
}

export interface StudioToolApprovalItem {
  approvalId: string;
  toolCallId: string;
  toolName: string;
  title: string;
  question: string;
  argsPreview: string;
  riskLevel: 'safe' | 'moderate' | 'high';
}

export interface UIMessageLike {
  id: string;
  role: 'user' | 'assistant' | 'system' | string;
  parts?: ReadonlyArray<any>;
  metadata?: Record<string, any>;
  createdAt?: string | Date;
}

export interface MappedStudioChatView {
  messages: StudioChatMessage[];
  liveState: StudioLiveAgentState | null;
  pendingApproval: StudioToolApprovalItem | null;
  latestPreviewUrl: string | null;
  latestPreviewPort: number | null;
  activeWritingPath: string | null;
  terminalLines: Array<{ level: 'cmd' | 'log' | 'error'; text: string }>;
}

/**
 * Extrait le nom d'outil normalisé depuis une part AI SDK v7 (`tool-<name>` ou `dynamic-tool`).
 */
export function extractToolNameFromPart(part: any): string | null {
  if (!part || typeof part !== 'object') return null;
  if (typeof part.type === 'string' && part.type.startsWith('tool-') && part.type.length > 5) {
    return part.type.slice(5);
  }
  if (part.type === 'dynamic-tool' && typeof part.toolName === 'string' && part.toolName) {
    return part.toolName;
  }
  if (typeof part.toolName === 'string' && part.toolName && 'toolCallId' in part) {
    return part.toolName;
  }
  return null;
}

export function formatStudioToolLabel(toolName: string, input: any): {
  label: string;
  path?: string;
  command?: string;
} {
  const args = input && typeof input === 'object' ? input : {};
  const path = typeof args.path === 'string' ? args.path : undefined;
  const command = typeof args.command === 'string' ? args.command : undefined;

  switch (toolName) {
    case 'set_plan':
      return { label: args.title ? `Plan : ${String(args.title).slice(0, 60)}` : 'Mise à jour du plan' };
    case 'list_files':
      return { label: args.dir ? `Exploration : ${args.dir}` : 'Exploration du workspace' };
    case 'read_file':
      return { label: path ? `Lecture : ${path}` : 'Lecture de fichier', path };
    case 'search_code':
      return { label: args.query ? `Recherche : « ${String(args.query).slice(0, 40)} »` : 'Recherche dans le code' };
    case 'write_file':
      return { label: path ? `Écriture : ${path}` : 'Écriture de fichier', path };
    case 'edit_file':
      return { label: path ? `Édition : ${path}` : 'Édition ciblée', path };
    case 'delete_file':
      return { label: path ? `Suppression : ${path}` : 'Suppression de fichier', path };
    case 'run_command':
      return { label: command ? `$ ${command.slice(0, 64)}` : 'Commande terminal', command };
    case 'build_and_preview':
      return { label: 'Compilation TypeScript, Build & Aperçu live' };
    case 'inspect_and_test_preview':
      return { label: 'QA Navigateur & Audit Visuel IA' };
    case 'search_media':
      return { label: args.query ? `Photos HD : ${String(args.query).slice(0, 44)}` : 'Recherche de photos HD' };
    case 'generate_image':
      return { label: args.filename ? `Image Flux : ${args.filename}` : 'Génération d’image Flux IA' };
    case 'delegate_debugger':
      return { label: 'Sous-agent Debug (analyse d’erreurs)' };
    default:
      return { label: `Outil MCP : ${toolName}`, path, command };
  }
}

function summarizeToolOutput(toolName: string, state: string, output: any, errorText?: string): string | undefined {
  if (state === 'output-error') {
    return errorText ? String(errorText).slice(0, 140) : 'Erreur d’exécution';
  }
  if (state === 'output-denied') {
    return 'Refusé par l’utilisateur';
  }
  if (state === 'approval-requested') {
    return 'En attente de votre validation';
  }
  if (state !== 'output-available') {
    return undefined;
  }
  if (!output || typeof output !== 'object') return undefined;
  if (output.ok === false && output.error) {
    return String(output.error).slice(0, 140);
  }
  switch (toolName) {
    case 'write_file':
      return typeof output.size === 'number' ? `${output.size} octets` : 'Écrit';
    case 'edit_file':
      return 'Modifié';
    case 'delete_file':
      return 'Supprimé';
    case 'list_files':
      return typeof output.count === 'number' ? `${output.count} fichier(s)` : undefined;
    case 'search_code':
      return typeof output.total === 'number' ? `${output.total} résultat(s)` : undefined;
    case 'run_command':
      return output.ok ? `OK (code 0)` : `Échec (code ${output.exitCode ?? 1})`;
    case 'build_and_preview':
      return output.ok ? `Build OK · Port ${output.port || 5173}` : `Échec étape ${output.stage || 'build'}`;
    case 'inspect_and_test_preview':
      if (output.infraError) return 'QA navigateur indisponible temporairement';
      return output.visualScore != null
        ? `Note visuelle ${output.visualScore}/10 · ${output.buttonsReacted ?? 0}/${output.buttonsTested ?? 0} boutons`
        : output.ok
          ? 'QA validée'
          : 'Défauts détectés';
    case 'search_media':
      return typeof output.count === 'number' ? `${output.count} photo(s) téléchargée(s)` : undefined;
    case 'generate_image':
      return output.path ? String(output.path) : 'Image prête';
    default:
      return output.ok === true ? 'Terminé' : undefined;
  }
}

function mapToolApprovalItem(part: any, toolName: string): StudioToolApprovalItem | null {
  const state = String(part?.state || '');
  if (state !== 'approval-requested') return null;
  const approvalId = String(part?.approval?.id || part?.toolCallId || '').trim();
  if (!approvalId) return null;

  const input = part?.input && typeof part.input === 'object' ? part.input : {};
  const isDelete = toolName === 'delete_file';
  const isCmd = toolName === 'run_command';
  const cmdStr = typeof input.command === 'string' ? input.command : '';
  const pathStr = typeof input.path === 'string' ? input.path : '';

  const isHighRisk =
    isDelete ||
    /\b(rm|git\s+push|git\s+reset|curl|wget|deploy|chmod|chown|kill)\b/i.test(cmdStr);

  const title = isDelete
    ? `Autoriser la suppression de fichier ?`
    : isCmd
      ? `Autoriser l’exécution dans le terminal ?`
      : `Autoriser l’outil ${toolName} ?`;

  const question = isDelete
    ? `Agent Delmas souhaite supprimer définitivement « ${pathStr || 'ce fichier'} » dans votre projet.`
    : isCmd
      ? `Agent Delmas demande la permission d’exécuter cette commande dans votre conteneur Linux :`
      : `Agent Delmas demande votre confirmation avant d’exécuter « ${toolName} ».`;

  const argsPreview = isCmd
    ? `$ ${cmdStr}`
    : isDelete
      ? `rm ${pathStr}`
      : JSON.stringify(input, null, 2).slice(0, 400);

  return {
    approvalId,
    toolCallId: String(part?.toolCallId || approvalId),
    toolName,
    title,
    question,
    argsPreview,
    riskLevel: isHighRisk ? 'high' : 'moderate',
  };
}

function buildPendingInteractionFromApproval(approval: StudioToolApprovalItem): StudioPendingInteraction {
  return {
    interactionId: approval.approvalId,
    kind: 'permission',
    title: approval.title,
    question: approval.question,
    options: ['Autoriser', 'Refuser'],
    tool: approval.toolName,
    riskLevel: approval.riskLevel,
    argsPreview: approval.argsPreview,
  };
}

function extractQaReportFromToolOutput(output: any): StudioQaReport | null {
  if (!output || typeof output !== 'object' || output.infraError) return null;
  if (typeof output.ok !== 'boolean') return null;
  return {
    ok: Boolean(output.ok),
    consoleErrorsCount: Array.isArray(output.consoleErrors) ? output.consoleErrors.length : 0,
    brokenImagesCount: Array.isArray(output.brokenImages) ? output.brokenImages.length : 0,
    mobileOverflow: Boolean(output.mobileOverflow),
    buttonsTested: Number(output.buttonsTested || 0),
    buttonsReacted: Number(output.buttonsReacted || 0),
    visualScore: typeof output.visualScore === 'number' ? output.visualScore : null,
    visualCritique: String(output.visualCritique || ''),
    visualFixes: Array.isArray(output.visualFixes) ? output.visualFixes.map(String) : undefined,
  };
}

/**
 * Convertit les `UIMessage[]` persistés/streamés par `StudioAgent` + son état Durable Object
 * en structures d'affichage directement consommées par `DkdReplitStudio` et `AgentChatPane`.
 */
export function mapUIMessagesToStudioView(params: {
  uiMessages: ReadonlyArray<UIMessageLike>;
  remoteState: StudioAgentRemoteState | null;
  isStreaming: boolean;
  isRecovering: boolean;
  fallbackModelName?: string;
}): MappedStudioChatView {
  const { uiMessages, remoteState, isStreaming, isRecovering, fallbackModelName = 'Agent Delmas' } = params;

  const mappedMessages: StudioChatMessage[] = [];
  let pendingApproval: StudioToolApprovalItem | null = null;
  let latestPreviewUrl: string | null = remoteState?.previewUrl || null;
  let latestPreviewPort: number | null = remoteState?.previewPort || null;
  let activeWritingPath: string | null = null;
  const terminalLines: Array<{ level: 'cmd' | 'log' | 'error'; text: string }> = [];

  const lastMsgIdx = uiMessages.length - 1;
  let liveState: StudioLiveAgentState | null = null;

  for (let i = 0; i < uiMessages.length; i++) {
    const msg = uiMessages[i];
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue;

    const parts = Array.isArray(msg.parts) ? msg.parts : [];
    const timestamp =
      typeof msg.createdAt === 'string'
        ? msg.createdAt
        : msg.createdAt instanceof Date
          ? msg.createdAt.toISOString()
          : new Date().toISOString();

    if (msg.role === 'user') {
      const text = parts
        .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
        .map((p) => p.text)
        .join('\n')
        .trim();
      const imagePart = parts.find(
        (p) => p && p.type === 'file' && typeof p.mediaType === 'string' && p.mediaType.startsWith('image/') && p.url
      );
      mappedMessages.push({
        id: msg.id,
        role: 'user',
        content: text || (imagePart ? 'Maquette jointe' : ''),
        timestamp,
        imagePreview: imagePart ? String(imagePart.url) : undefined,
      });
      continue;
    }

    // Message assistant : extraire texte, réflexion, activités outils, opérations fichiers, QA, approvals
    const textChunks: string[] = [];
    const thinkingChunks: string[] = [];
    const activities: StudioActivityItem[] = [];
    const operations: Array<{ action: 'write' | 'delete'; path: string }> = [];
    const commands: Array<{ cmd: string; ok: boolean; output: string }> = [];
    let qaReport: StudioQaReport | null = null;
    let planTitle: string | undefined;
    let planSteps: StudioPlanStep[] | undefined;
    let msgPendingApproval: StudioToolApprovalItem | null = null;

    for (let pIdx = 0; pIdx < parts.length; pIdx++) {
      const part = parts[pIdx];
      if (!part || typeof part !== 'object') continue;

      if (part.type === 'text' && typeof part.text === 'string') {
        textChunks.push(part.text);
        continue;
      }
      if (part.type === 'reasoning' && typeof part.text === 'string') {
        thinkingChunks.push(part.text);
        continue;
      }

      const toolName = extractToolNameFromPart(part);
      if (!toolName) continue;

      const state = String(part.state || 'input-available');
      const input = part.input && typeof part.input === 'object' ? part.input : {};
      const output = part.output;
      const { label, path, command } = formatStudioToolLabel(toolName, input);

      const approval = mapToolApprovalItem(part, toolName);
      if (approval) {
        msgPendingApproval = approval;
        pendingApproval = approval;
      }

      const isDone = state === 'output-available';
      const isErr = state === 'output-error' || state === 'output-denied' || (isDone && output?.ok === false);
      const actStatus: StudioActivityItem['status'] = isErr
        ? 'error'
        : isDone
          ? 'done'
          : 'running';

      if (actStatus === 'running' && (toolName === 'write_file' || toolName === 'edit_file') && path) {
        activeWritingPath = path;
      }

      activities.push({
        id: String(part.toolCallId || `${msg.id}_t_${pIdx}`),
        tool: toolName,
        label,
        status: actStatus,
        summary: summarizeToolOutput(toolName, state, output, part.errorText),
        path,
        command,
      });

      if (isDone && (toolName === 'write_file' || toolName === 'edit_file') && path && output?.ok !== false) {
        operations.push({ action: 'write', path });
      } else if (isDone && toolName === 'delete_file' && path && output?.ok !== false) {
        operations.push({ action: 'delete', path });
      } else if (toolName === 'set_plan' && Array.isArray(input.steps)) {
        planTitle = typeof input.title === 'string' ? input.title : undefined;
        planSteps = input.steps.map((s: any, idx: number) => ({
          id: `step_${idx + 1}`,
          label: typeof s === 'string' ? s : String(s?.label || `Étape ${idx + 1}`),
          status: (s?.status as StudioPlanStep['status']) || (isDone ? 'done' : 'in_progress'),
        }));
      } else if (isDone && toolName === 'run_command' && command) {
        const outStr = [output?.stdout, output?.stderr].filter(Boolean).join('\n').trim();
        commands.push({ cmd: command, ok: Boolean(output?.ok), output: outStr.slice(0, 1200) });
        if (i === lastMsgIdx) {
          terminalLines.push({ level: 'cmd', text: `$ ${command}` });
          if (outStr) {
            terminalLines.push({ level: output?.ok ? 'log' : 'error', text: outStr.slice(-1500) });
          }
        }
      } else if (isDone && toolName === 'build_and_preview' && output && typeof output === 'object') {
        if (output.previewUrl) {
          latestPreviewUrl = String(output.previewUrl);
          latestPreviewPort = Number(output.port || 5173);
        }
        if (i === lastMsgIdx && output.errors) {
          terminalLines.push({ level: 'error', text: String(output.errors).slice(-2000) });
        }
      } else if (isDone && toolName === 'inspect_and_test_preview' && output) {
        qaReport = extractQaReportFromToolOutput(output);
      }
    }

    const fullText = textChunks.join('').trim();
    const fullThinking = thinkingChunks.join('\n').trim();
    const isActiveAssistantTail = i === lastMsgIdx && (isStreaming || isRecovering || Boolean(msgPendingApproval));

    if (isActiveAssistantTail) {
      const runningAct = [...activities].reverse().find((a) => a.status === 'running');
      const statusMessage = msgPendingApproval
        ? `Validation requise : ${msgPendingApproval.toolName}`
        : isRecovering
          ? 'Reconnexion WebSocket et reprise du tour…'
          : runningAct
            ? `${runningAct.label}…`
            : 'Agent Delmas rédige sa réponse…';

      liveState = {
        phase: msgPendingApproval ? 'permission_request' : isRecovering ? 'recovering' : runningAct ? 'coding' : 'thinking',
        statusMessage,
        planTitle: remoteState?.planTitle || planTitle || remoteState?.projectName || 'Projet',
        planSteps:
          remoteState?.planSteps && remoteState.planSteps.length > 0
            ? remoteState.planSteps
            : planSteps || [],
        activities,
        lastThought: '',
        streamingThinking: fullThinking ? fullThinking.slice(-3000) : undefined,
        streamingText: fullText ? fullText.slice(-2000) : undefined,
        activeToolProgress: runningAct?.tool,
        pendingInteraction: msgPendingApproval ? buildPendingInteractionFromApproval(msgPendingApproval) : null,
        latestQa: qaReport,
        liveCreditsSpent: remoteState?.creditsSpentSession || undefined,
      };
      // Ne pas dupliquer le message en cours de stream dans l'historique figé : la carte vivante l'affiche !
      continue;
    }

    mappedMessages.push({
      id: msg.id,
      role: 'assistant',
      content: fullText || (activities.length > 0 ? 'Actions exécutées dans votre espace Linux.' : ''),
      timestamp,
      modelDisplay: remoteState?.activeModelName || fallbackModelName,
      operations: operations.length > 0 ? operations : undefined,
      commands: commands.length > 0 ? commands : undefined,
      planTitle,
      planSteps,
      activities: activities.length > 0 ? activities : undefined,
      thinkingSummary: fullThinking ? fullThinking.slice(0, 1200) : undefined,
      qaReport,
      stepsExecuted: activities.length || undefined,
      truncated: i === lastMsgIdx && Boolean(remoteState?.lastTurnTruncated),
    });
  }

  // Si un stream ou une récupération démarre avant l'arrivée du premier message assistant
  if (!liveState && (isStreaming || isRecovering || remoteState?.status === 'running')) {
    liveState = {
      phase: isRecovering ? 'recovering' : 'booting',
      statusMessage: isRecovering
        ? 'Reprise automatique du flux après reconnexion…'
        : 'Agent Delmas analyse votre demande…',
      planTitle: remoteState?.planTitle || remoteState?.projectName || 'Projet',
      planSteps: remoteState?.planSteps || [],
      activities: [],
      lastThought: '',
      pendingInteraction: pendingApproval ? buildPendingInteractionFromApproval(pendingApproval) : null,
      liveCreditsSpent: remoteState?.creditsSpentSession || undefined,
    };
  }

  return {
    messages: mappedMessages,
    liveState,
    pendingApproval,
    latestPreviewUrl,
    latestPreviewPort,
    activeWritingPath,
    terminalLines,
  };
}
