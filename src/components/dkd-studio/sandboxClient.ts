import { getAuthHeaders } from '../../services/cloudStorageService';
import { getCurrentUserId } from '../../services/userSync';
import {
  StudioCompactInfo,
  StudioCreditsState,
  StudioCrewAgentState,
  StudioEnvSecret,
  StudioFileDiff,
  StudioHookEvent,
  StudioMcpServerConfig,
  StudioMcpServerStatus,
  StudioModelOption,
  StudioPendingInteraction,
  StudioPermissionMode,
  StudioPlanStep,
  StudioQaReport,
  StudioSubagentState,
  StudioTodoItem,
} from './types';

export const SANDBOX_WORKER_URL = 'https://dkd-studio-sandbox.delmaskouassidibi.workers.dev';

/**
 * Extrait le jeton de session StudyCloud courant pour authentifier la connexion
 * WebSocket native vers `StudioAgent` (`/agents/studio-agent/:projectId`).
 */
export function getStudyCloudSessionToken(): string {
  const base = getAuthHeaders() as Record<string, string>;
  const auth = base['Authorization'] || base['authorization'] || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return (base['X-StudyCloud-Token'] || base['x-studycloud-token'] || '').trim();
}

function buildHeaders(includeJson = true): Record<string, string> {
  const base = getAuthHeaders() as Record<string, string>;
  const uid = getCurrentUserId();
  const out: Record<string, string> = {};
  // Ne propager QUE les en-têtes attendus par le Sandbox (jamais x-secure-token ni doublon x-user-id / Content-Type sur GET)
  const authHeader = base['Authorization'] || base['authorization'];
  const scToken = base['X-StudyCloud-Token'] || base['x-studycloud-token'];
  const effectiveUid = uid || base['X-User-Id'] || base['x-user-id'] || '';
  if (includeJson) out['Content-Type'] = 'application/json';
  if (authHeader) out['Authorization'] = authHeader;
  if (scToken) out['X-StudyCloud-Token'] = scToken;
  if (effectiveUid) out['X-User-Id'] = effectiveUid;
  return out;
}

export async function fetchSandboxModelsAndCredits(): Promise<{
  models: StudioModelOption[];
  defaultModel: string;
  credits: StudioCreditsState | null;
  sandboxOnline: boolean;
}> {
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/models`, {
    method: 'GET',
    headers: buildHeaders(false),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Sandbox indisponible (HTTP ${res.status})`);
  }
  return {
    models: Array.isArray(data.models) ? data.models : [],
    defaultModel: data.defaultModel || 'agent-delmas',
    credits: data.credits || null,
    sandboxOnline: true,
  };
}

export async function hydrateSandboxProject(
  projectId: string,
  files?: Record<string, string>,
  force = false
): Promise<{ filesCount: number; previewUrl: string | null; serverRunning: boolean }> {
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/hydrate`, {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({ files: files || {}, force }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Hydratation Linux échouée (HTTP ${res.status})`);
  }
  return {
    filesCount: Number(data.filesCount || 0),
    previewUrl: data.previewUrl || null,
    serverRunning: Boolean(data.server?.running),
  };
}

export async function writeSandboxFile(projectId: string, path: string, content: string): Promise<void> {
  await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/file`, {
    method: 'PUT',
    headers: buildHeaders(true),
    body: JSON.stringify({ path, content }),
  });
}

export async function deleteSandboxFile(projectId: string, path: string): Promise<void> {
  await fetch(
    `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(path)}`,
    {
      method: 'DELETE',
      headers: buildHeaders(false),
    }
  );
}

export async function execSandboxCommand(
  projectId: string,
  command: string
): Promise<{
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  filesCount: number;
}> {
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/exec`, {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({ command }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const err: any = new Error(data?.error || `Exécution échouée (HTTP ${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return {
    ok: Boolean(data.ok),
    exitCode: Number(data.exitCode ?? 1),
    stdout: String(data.stdout || ''),
    stderr: String(data.stderr || ''),
    durationMs: Number(data.durationMs || 0),
    filesCount: Number(data.filesCount || 0),
  };
}

export async function fetchSandboxFiles(projectId: string): Promise<Record<string, string>> {
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/files`, {
    method: 'GET',
    headers: buildHeaders(false),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) return {};
  return data.files && typeof data.files === 'object' ? data.files : {};
}

export async function startSandboxPreview(
  projectId: string,
  files?: Record<string, string>,
  command?: string,
  port?: number
): Promise<{ ok: boolean; previewUrl: string | null; port: number; command: string; logs: string }> {
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/preview/start`, {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({ files, command, port }),
  });
  const data = await res.json().catch(() => null);
  if (!data) {
    throw new Error(`Impossible de démarrer le serveur d'aperçu (HTTP ${res.status})`);
  }
  return {
    ok: Boolean(data.success),
    previewUrl: data.previewUrl || null,
    port: Number(data.port || 5173),
    command: String(data.command || ''),
    logs: String(data.logs || data.error || ''),
  };
}

export async function refreshSandboxPreviewToken(projectId: string): Promise<string | null> {
  try {
    const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/preview/token`, {
      method: 'GET',
      headers: buildHeaders(false),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.success && typeof data.previewUrl === 'string' ? data.previewUrl : null;
  } catch {
    return null;
  }
}

export async function stopSandboxPreview(projectId: string): Promise<void> {
  await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/preview/stop`, {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({}),
  }).catch(() => {});
}

export async function publishSandboxProductionSite(
  projectId: string,
  slug: string,
  files?: Record<string, string>,
  options?: {
    title?: string;
    accessType?: 'public' | 'private';
    accessKey?: string;
  }
): Promise<{
  slug: string;
  publishedUrl: string;
  filesPublished: number;
  sizeBytes: number;
  publishedAt?: string;
  publishHistory?: any[];
  buildLog: string;
}> {
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/publish`, {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({
      slug,
      files,
      title: options?.title,
      accessType: options?.accessType || 'public',
      accessKey: options?.accessKey || '',
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const err: any = new Error(data?.error || `Publication échouée (HTTP ${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    err.buildLog = String(data?.buildLog || '');
    throw err;
  }
  return {
    slug: data.slug,
    publishedUrl: data.publishedUrl,
    filesPublished: Number(data.filesPublished || 0),
    sizeBytes: Number(data.sizeBytes || 0),
    publishedAt: data.publishedAt,
    publishHistory: Array.isArray(data.publishHistory) ? data.publishHistory : undefined,
    buildLog: String(data.buildLog || ''),
  };
}

export interface AgentSseCallbacks {
  onStatus?: (phase: string, message: string) => void;
  onPlan?: (title: string, steps: StudioPlanStep[]) => void;
  onTodoUpdate?: (todos: StudioTodoItem[]) => void;
  onThought?: (text: string) => void;
  onThinkingDelta?: (ev: { text: string; step?: number }) => void;
  onTextDelta?: (ev: { text: string; step?: number }) => void;
  onToolProgress?: (ev: { tool: string; step?: number }) => void;
  onSubagentUpdate?: (ev: StudioSubagentState) => void;
  onCompact?: (ev: StudioCompactInfo) => void;
  onCheckpoint?: (ev: { id: string; label: string; createdAt: number; filesCount: number }) => void;
  onAskUser?: (ev: StudioPendingInteraction) => void;
  onPlanApproval?: (ev: StudioPendingInteraction) => void;
  onPermissionRequest?: (ev: StudioPendingInteraction) => void;
  onHookEvent?: (ev: StudioHookEvent) => void;
  onMcpStatus?: (ev: { servers: StudioMcpServerStatus[]; toolsCount: number }) => void;
  onToolStart?: (ev: { id: string; tool: string; label: string; path?: string; command?: string }) => void;
  onToolEnd?: (ev: { id: string; tool: string; ok: boolean; summary: string }) => void;
  onFileWrite?: (ev: {
    path: string;
    content: string;
    action: 'create' | 'edit' | 'delete';
    size?: number;
    diff?: StudioFileDiff;
  }) => void;
  onTerminal?: (ev: { stream: 'cmd' | 'stdout' | 'stderr'; text: string }) => void;
  onPreviewReady?: (ev: { url: string; port: number; command?: string }) => void;
  onQaReport?: (report: StudioQaReport) => void;
  onCreditsProgress?: (ev: { spent: number; budgetCap: number; step: number; maxSteps: number }) => void;
  onCrewUpdate?: (agents: StudioCrewAgentState[]) => void;
  onDone?: (ev: {
    summary: string;
    filesCount: number;
    sizeBytes: number;
    stepsExecuted: number;
    modelDisplay: string;
    previewUrl: string | null;
    previewPort: number | null;
    hasUnresolvedError?: boolean;
    files: Record<string, string>;
    qaReport?: StudioQaReport | null;
    credits: {
      spent: number;
      remaining: number;
      giftRemaining: number;
      purchasedRemaining: number;
    };
  }) => void;
  onError?: (message: string, code?: string) => void;
}

/**
 * Ouvre le flux SSE en temps réel de la boucle Agent autonome (jusqu'à 20 étapes Linux réelles).
 */
export async function streamSandboxAgent(
  params: {
    projectId: string;
    projectName: string;
    template: string;
    prompt: string;
    mode: 'agent' | 'lite' | 'plan' | 'fix';
    permissionMode?: StudioPermissionMode;
    designPresetId?: string | null;
    modelId: string;
    files: Record<string, string>;
    history: Array<{ role: string; content: string }>;
    imageDataUrl?: string | null;
  },
  callbacks: AgentSseCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(params.projectId)}/agent`, {
    method: 'POST',
    headers: buildHeaders(true),
    signal,
    body: JSON.stringify({
      projectName: params.projectName,
      template: params.template,
      prompt: params.prompt,
      mode: params.mode,
      permissionMode: params.permissionMode || 'full_auto',
      designPresetId: params.designPresetId || null,
      modelId: params.modelId,
      files: params.files,
      history: params.history,
      imageDataUrl: params.imageDataUrl || null,
    }),
  });

  const contentType = res.headers.get('Content-Type') || '';
  if (!res.ok || !contentType.includes('text/event-stream')) {
    const data = await res.json().catch(() => null);
    const err: any = new Error(data?.error || `Erreur serveur Agent Linux (HTTP ${res.status})`);
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Flux SSE indisponible.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchFrame = (rawFrame: string) => {
    const lines = rawFrame.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    let payload: any = {};
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }

    switch (eventName) {
      case 'status':
        callbacks.onStatus?.(String(payload.phase || 'coding'), String(payload.message || ''));
        break;
      case 'plan':
        callbacks.onPlan?.(String(payload.title || ''), Array.isArray(payload.steps) ? payload.steps : []);
        break;
      case 'todo_update':
        if (Array.isArray(payload.todos)) {
          callbacks.onTodoUpdate?.(payload.todos as StudioTodoItem[]);
        }
        break;
      case 'ask_user':
        if (payload.interactionId) {
          callbacks.onAskUser?.({
            interactionId: String(payload.interactionId),
            kind: 'ask_user',
            title: String(payload.title || 'Question'),
            question: String(payload.question || ''),
            options: Array.isArray(payload.options) ? payload.options.map(String) : [],
          });
        }
        break;
      case 'plan_approval':
        if (payload.interactionId) {
          callbacks.onPlanApproval?.({
            interactionId: String(payload.interactionId),
            kind: 'plan_approval',
            title: String(payload.title || 'Validation du plan'),
            question: 'Approuvez-vous ce plan pour lancer le code ?',
            options: Array.isArray(payload.options)
              ? payload.options.map(String)
              : ['Approuver et lancer le code', 'Modifier le plan'],
            planMarkdown: String(payload.planMarkdown || ''),
          });
        }
        break;
      case 'permission_request':
        if (payload.interactionId) {
          callbacks.onPermissionRequest?.({
            interactionId: String(payload.interactionId),
            kind: 'permission',
            title: `Permission : ${String(payload.tool || 'action')}`,
            question: String(payload.reason || payload.label || 'Autoriser cette action ?'),
            options: Array.isArray(payload.options)
              ? payload.options.map(String)
              : ['Autoriser une fois', 'Tout autoriser (session)', 'Refuser'],
            tool: String(payload.tool || ''),
            riskLevel: payload.riskLevel || 'moderate',
            argsPreview: String(payload.argsPreview || ''),
          });
        }
        break;
      case 'hook_event':
        if (payload.hookId) {
          callbacks.onHookEvent?.(payload as StudioHookEvent);
        }
        break;
      case 'mcp_status':
        callbacks.onMcpStatus?.({
          servers: Array.isArray(payload.servers) ? payload.servers : [],
          toolsCount: Number(payload.toolsCount || 0),
        });
        break;
      case 'thought':
        if (payload.text) callbacks.onThought?.(String(payload.text));
        break;
      case 'thinking_delta':
        if (payload.text) callbacks.onThinkingDelta?.({ text: String(payload.text), step: payload.step });
        break;
      case 'text_delta':
        if (payload.text) callbacks.onTextDelta?.({ text: String(payload.text), step: payload.step });
        break;
      case 'tool_progress':
        if (payload.tool) callbacks.onToolProgress?.({ tool: String(payload.tool), step: payload.step });
        break;
      case 'subagent_update':
        if (payload.id) callbacks.onSubagentUpdate?.(payload as StudioSubagentState);
        break;
      case 'compact':
        callbacks.onCompact?.({
          beforeTokens: Number(payload.beforeTokens || 0),
          afterTokens: Number(payload.afterTokens || 0),
          savedTokens: Number(payload.savedTokens || 0),
          usedLlm: Boolean(payload.usedLlm),
          summary: payload.summary ? String(payload.summary) : undefined,
        });
        break;
      case 'checkpoint':
        if (payload.id) callbacks.onCheckpoint?.(payload);
        break;
      case 'tool_start':
        callbacks.onToolStart?.(payload);
        break;
      case 'tool_end':
        callbacks.onToolEnd?.(payload);
        break;
      case 'file_write':
        callbacks.onFileWrite?.(payload);
        break;
      case 'terminal':
        callbacks.onTerminal?.(payload);
        break;
      case 'preview_ready':
        callbacks.onPreviewReady?.(payload);
        break;
      case 'qa_report':
        callbacks.onQaReport?.(payload as StudioQaReport);
        break;
      case 'credits_progress':
        callbacks.onCreditsProgress?.({
          spent: Number(payload.spent || 0),
          budgetCap: Number(payload.budgetCap || 0),
          step: Number(payload.step || 0),
          maxSteps: Number(payload.maxSteps || 0),
        });
        break;
      case 'crew_update':
        if (Array.isArray(payload.agents)) {
          callbacks.onCrewUpdate?.(payload.agents as StudioCrewAgentState[]);
        }
        break;
      case 'done':
        callbacks.onDone?.(payload);
        break;
      case 'error':
        callbacks.onError?.(String(payload.message || 'Erreur Agent'), payload.code);
        break;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || '';
    for (const part of parts) {
      if (part.trim()) dispatchFrame(part);
    }
  }

  if (buffer.trim()) {
    dispatchFrame(buffer);
  }
}

export interface SandboxAgentJobStatus {
  id: string;
  projectId: string;
  projectName: string;
  prompt: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  phase: string;
  statusMessage: string;
  planTitle: string;
  planSteps: StudioPlanStep[];
  activities: Array<{
    id: string;
    tool: string;
    label: string;
    status: 'running' | 'done' | 'error';
    summary?: string;
    path?: string;
    command?: string;
  }>;
  terminalLines: Array<{ stream: 'cmd' | 'stdout' | 'stderr'; text: string }>;
  lastThought: string;
  qaReport: StudioQaReport | null;
  summary: string;
  previewUrl: string | null;
  previewPort: number | null;
  filesCount: number;
  sizeBytes: number;
  stepsExecuted: number;
  modelDisplay: string;
  credits: {
    spent: number;
    remaining: number;
    giftRemaining: number;
    purchasedRemaining: number;
  } | null;
  errorMessage: string;
  updatedAt: string;
}

export interface ActiveSandboxJobSummary {
  jobId: string;
  projectId: string;
  projectName: string;
  status: string;
  phase: string;
  statusMessage: string;
  updatedAt: string;
}

/**
 * Interroge l'état en temps réel d'une création en arrière-plan (survit aux rechargements & mises à jour).
 */
export async function fetchSandboxAgentStatus(
  projectId: string,
  includeFiles = false
): Promise<{
  job: SandboxAgentJobStatus | null;
  files: Record<string, string> | null;
  pendingInteraction?: StudioPendingInteraction | null;
}> {
  const qs = includeFiles ? '?includeFiles=1' : '';
  const res = await fetch(
    `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/agent/status${qs}`,
    {
      method: 'GET',
      headers: buildHeaders(false),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    return { job: null, files: null, pendingInteraction: null };
  }
  const rawPi = data.pendingInteraction;
  const pendingInteraction: StudioPendingInteraction | null = rawPi?.id
    ? {
        interactionId: String(rawPi.id),
        kind: rawPi.kind,
        title: String(rawPi.title || ''),
        question: String(rawPi.question || ''),
        options: Array.isArray(rawPi.options) ? rawPi.options.map(String) : [],
        planMarkdown: rawPi.planMarkdown ? String(rawPi.planMarkdown) : undefined,
        tool: rawPi.toolName ? String(rawPi.toolName) : undefined,
        argsPreview: rawPi.toolArgsPreview ? String(rawPi.toolArgsPreview) : undefined,
      }
    : null;
  return {
    job: data.job || null,
    files: data.files && typeof data.files === 'object' ? data.files : null,
    pendingInteraction,
  };
}

/**
 * Répond à une demande interactive en pause (ask_user, plan_approval, permission_request).
 */
export async function respondToSandboxAgentInteraction(
  projectId: string,
  params: {
    interactionId: string;
    decision: 'approved' | 'rejected' | 'answered';
    answer?: string;
  }
): Promise<boolean> {
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/agent/respond`,
      {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify(params),
      }
    );
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.success);
  } catch {
    return false;
  }
}

/**
 * Charge la configuration MCP (.dkd/mcp.json) et teste optionnellement la découverte d'outils.
 */
export async function fetchProjectMcpServers(
  projectId: string,
  test = false
): Promise<{
  servers: StudioMcpServerConfig[];
  serverStatuses: StudioMcpServerStatus[];
  toolsCount: number;
}> {
  const qs = test ? '?test=1' : '';
  const res = await fetch(
    `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/mcp${qs}`,
    {
      method: 'GET',
      headers: buildHeaders(false),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    return { servers: [], serverStatuses: [], toolsCount: 0 };
  }
  return {
    servers: Array.isArray(data.servers) ? data.servers : [],
    serverStatuses: Array.isArray(data.serverStatuses) ? data.serverStatuses : [],
    toolsCount: Array.isArray(data.tools) ? data.tools.length : 0,
  };
}

/**
 * Enregistre la configuration MCP (.dkd/mcp.json) et vérifie la connexion aux serveurs.
 */
export async function saveProjectMcpServers(
  projectId: string,
  servers: StudioMcpServerConfig[],
  test = true
): Promise<{
  ok: boolean;
  servers: StudioMcpServerConfig[];
  serverStatuses: StudioMcpServerStatus[];
  toolsCount: number;
  error?: string;
}> {
  const res = await fetch(
    `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/mcp`,
    {
      method: 'PUT',
      headers: buildHeaders(true),
      body: JSON.stringify({ servers, test }),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    return {
      ok: false,
      servers,
      serverStatuses: [],
      toolsCount: 0,
      error: data?.error || `Erreur MCP (HTTP ${res.status})`,
    };
  }
  return {
    ok: true,
    servers: Array.isArray(data.servers) ? data.servers : servers,
    serverStatuses: Array.isArray(data.serverStatuses) ? data.serverStatuses : [],
    toolsCount: Number(data.toolsCount || 0),
  };
}

/**
 * Annule EXPLICITEMENT la création en arrière-plan sur le serveur (appelé UNIQUEMENT par le bouton Stop).
 */
export async function cancelSandboxAgentJob(projectId: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/agent/cancel`,
      {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({}),
      }
    );
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.success);
  } catch {
    return false;
  }
}

/**
 * Charge les variables d'environnement / secrets (.env) privés du projet depuis le sandbox.
 * Retourne explicitement `{ ok, secrets, error }` pour ne JAMAIS confondre une panne réseau avec une liste vide !
 */
export async function fetchProjectSecrets(
  projectId: string
): Promise<{ ok: boolean; secrets: StudioEnvSecret[]; error?: string }> {
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/secrets`,
      {
        method: 'GET',
        headers: buildHeaders(false),
      }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return {
        ok: false,
        secrets: [],
        error: data?.error || `Impossible de charger les secrets (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      secrets: Array.isArray(data.secrets) ? data.secrets : [],
    };
  } catch (err: any) {
    return {
      ok: false,
      secrets: [],
      error: err?.message || 'Erreur réseau lors du chargement des secrets.',
    };
  }
}

/**
 * Enregistre les variables d'environnement / secrets (.env) dans R2 privé + Durable Object + conteneur Linux.
 */
export async function saveProjectSecrets(
  projectId: string,
  secrets: Array<{ key: string; value: string }>
): Promise<{ ok: boolean; secrets: StudioEnvSecret[]; error?: string }> {
  const res = await fetch(
    `${SANDBOX_WORKER_URL}/api/sandbox/${encodeURIComponent(projectId)}/secrets`,
    {
      method: 'PUT',
      headers: buildHeaders(true),
      body: JSON.stringify({ secrets }),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    return {
      ok: false,
      secrets: [],
      error: data?.error || `Impossible d'enregistrer les secrets (HTTP ${res.status})`,
    };
  }
  return {
    ok: true,
    secrets: Array.isArray(data.secrets) ? data.secrets : [],
  };
}

/**
 * Liste les créations actuellement en cours en arrière-plan pour l'utilisateur connecté.
 */
export async function fetchActiveSandboxJobs(): Promise<ActiveSandboxJobSummary[]> {
  try {
    const res = await fetch(`${SANDBOX_WORKER_URL}/api/sandbox/active-jobs`, {
      method: 'GET',
      headers: buildHeaders(false),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !Array.isArray(data.jobs)) return [];
    return data.jobs;
  } catch {
    return [];
  }
}
