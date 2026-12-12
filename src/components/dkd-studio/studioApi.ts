import { getWorkerApiUrl, getAiWorkerUrl } from '../../services/api';
import {
  StudioChatMessage,
  StudioCreditsState,
  StudioFileOperation,
  StudioModelOption,
  StudioProjectFull,
  StudioProjectSummary,
  StudioPublishHistoryEntry,
} from './types';

function getAuthToken(): string {
  if (typeof localStorage === 'undefined') return '';
  return (
    localStorage.getItem('sc_auth_token') ||
    localStorage.getItem('unifolder_auth_token') ||
    localStorage.getItem('auth_token') ||
    ''
  ).trim();
}

function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function listStudioProjects(): Promise<StudioProjectSummary[]> {
  const base = getWorkerApiUrl();
  const res = await fetch(`${base}/api/studio/projects`, {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Impossible de charger vos projets DKD Studio.');
  }
  return data.projects || [];
}

export async function getStudioProject(projectId: string): Promise<StudioProjectFull> {
  const base = getWorkerApiUrl();
  const res = await fetch(`${base}/api/studio/projects/${encodeURIComponent(projectId)}`, {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.project) {
    throw new Error(data?.error || 'Projet introuvable.');
  }
  return data.project;
}

export async function saveStudioProject(payload: {
  id: string;
  name: string;
  description?: string;
  template?: string;
  files: Record<string, string>;
  chatHistory?: StudioChatMessage[];
  plannerHtml?: string;
}): Promise<{ projectId: string; sizeBytes: number; updatedAt: string }> {
  const base = getWorkerApiUrl();
  const res = await fetch(`${base}/api/studio/projects`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify({
      ...payload,
      // Conserver 100 % des conversations IA (stockées sur R2 sans troncature) — retirer uniquement snapshotBefore
      chatHistory: (payload.chatHistory || []).map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        mode: m.mode,
        modelDisplay: m.modelDisplay,
        operations: m.operations,
        commands: m.commands,
        creditsSpent: m.creditsSpent,
        planTitle: m.planTitle,
        planSteps: m.planSteps,
        activities: m.activities,
        stepsExecuted: m.stepsExecuted,
      })),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const err: any = new Error(data?.error || 'Échec de sauvegarde du projet.');
    err.code = data?.code || (res.status === 413 ? 'STORAGE_QUOTA_EXCEEDED' : 'SAVE_ERROR');
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function deleteStudioProject(projectId: string): Promise<void> {
  const base = getWorkerApiUrl();
  const res = await fetch(`${base}/api/studio/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Impossible de supprimer ce projet.');
  }
}

export async function publishStudioSite(payload: {
  projectId: string;
  slug: string;
  title: string;
  logo: string;
  compiledHtml: string;
  accessType: 'public' | 'private';
  accessKey?: string;
}): Promise<{
  slug: string;
  publishedUrl: string;
  sizeBytes: number;
  publishedAt: string;
  publishHistory: StudioPublishHistoryEntry[];
}> {
  const base = getWorkerApiUrl();
  const res = await fetch(`${base}/api/studio/publish`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Impossible de publier votre site.');
  }
  return data;
}

export async function unpublishStudioSite(projectId: string): Promise<{
  publishHistory: StudioPublishHistoryEntry[];
}> {
  const base = getWorkerApiUrl();
  const res = await fetch(`${base}/api/studio/unpublish`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify({ projectId }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Impossible de retirer ce site.');
  }
  return data;
}

export async function fetchStudioModelsAndCredits(): Promise<{
  models: StudioModelOption[];
  defaultModel: string;
  credits: StudioCreditsState | null;
  maintenance: boolean;
}> {
  const aiBase = getAiWorkerUrl();
  const res = await fetch(`${aiBase}/api/ai/studio-models`, {
    method: 'GET',
    headers: authHeaders(),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    return {
      models: [
        {
          id: 'agent-delmas',
          name: 'Agent Delmas (Auto Code & Design)',
          badge: 'Recommandé',
        },
      ],
      defaultModel: 'agent-delmas',
      credits: null,
      maintenance: false,
    };
  }
  return {
    models: data.models || [],
    defaultModel: data.defaultModel || 'agent-delmas',
    credits: data.credits || null,
    maintenance: Boolean(data.maintenance),
  };
}

export async function runStudioCoderAgent(payload: {
  prompt: string;
  mode: 'agent' | 'lite' | 'plan' | 'fix';
  modelId: string;
  projectName: string;
  template: string;
  activeFile: string;
  files: Record<string, string>;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  imageDataUrl?: string | null;
  consoleErrors?: string[];
}): Promise<{
  summary: string;
  operations: StudioFileOperation[];
  commands?: string[];
  modelDisplay: string;
  credits?: {
    spent: number;
    remaining: number;
    giftRemaining: number;
    purchasedRemaining: number;
  };
}> {
  const aiBase = getAiWorkerUrl();
  const res = await fetch(`${aiBase}/api/ai/studio-coder`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const err: any = new Error(data?.error || 'Erreur lors de la génération IA.');
    err.code = data?.code || (res.status === 402 ? 'INSUFFICIENT_CREDITS' : 'AI_ERROR');
    err.status = res.status;
    throw err;
  }
  return data;
}
