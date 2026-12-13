import { getAuthHeaders } from '../../services/cloudStorageService';
import { getCurrentUserId } from '../../services/userSync';
import {
  StudioCreditsState,
  StudioEnvSecret,
  StudioModelOption,
} from './types';

export const SANDBOX_WORKER_URL = 'https://dkd-studio-sandbox.delmaskouassidibi.workers.dev';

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
