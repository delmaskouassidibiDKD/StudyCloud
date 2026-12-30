/**
 * ============================================================================
 * PLUME STUDIO — CLIENT API STUDYCLOUD (100 % D1 + R2 + SDK IA + CRÉDITS)
 * ============================================================================
 */
import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';
import type {
  CreativeDocument,
  PlumeAiProposedAction,
  PlumeServerRenderResult,
  StudioAsset,
  StudioProject,
} from '../components/plumestudio/types/studio';

export interface PlumeCreditsInfo {
  remaining: number | null;
  paid: number;
  free: number;
}

export interface PlumeReviewNote {
  id: string;
  page: number;
  text: string;
  resolved: boolean;
  createdAt: string;
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getWorkerApiUrl().replace(/\/+$/, '');
  const url = `${base}${path}`;

  const run = (tok: string | null) => {
    const headers = new Headers(init.headers || {});
    if (tok) headers.set('Authorization', `Bearer ${tok}`);
    return fetch(url, { ...init, headers });
  };

  let res = await run(getUnifiedAuthToken());
  if (res.status === 401) {
    const refreshed = await refreshStudyCloudSession().catch(() => null);
    if (refreshed) res = await run(refreshed);
  }
  return res;
}

async function jsonFetch<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  const res = await authedFetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.error || `Erreur serveur (${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data as T;
}

export const plumeStudioApi = {
  getAiModels: () =>
    jsonFetch<{ app_id: string; models: any[]; credits: PlumeCreditsInfo }>('/api/plume/ai/models'),

  listProjects: () =>
    jsonFetch<{ projects: StudioProject[]; credits: PlumeCreditsInfo }>('/api/plume/projects'),

  getProject: (id: string) =>
    jsonFetch<{ project: StudioProject }>(`/api/plume/projects/${encodeURIComponent(id)}`),

  saveProject: (project: StudioProject) =>
    jsonFetch<{ project: StudioProject }>('/api/plume/projects', {
      method: 'POST',
      body: project,
    }),

  updateProject: (id: string, patch: Partial<StudioProject>) =>
    jsonFetch<{ project: StudioProject }>(`/api/plume/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
    }),

  deleteProject: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/plume/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  uploadProjectBinary: async (projectId: string, file: File): Promise<{ ok: boolean; size_bytes: number; format: string }> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await authedFetch(`/api/plume/projects/${encodeURIComponent(projectId)}/binary`, {
      method: 'POST',
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data?.error || `Échec import fichier (${res.status})`);
      err.status = res.status;
      err.code = data?.code;
      throw err;
    }
    return data;
  },

  downloadProjectBinary: async (projectId: string): Promise<Uint8Array | null> => {
    const res = await authedFetch(`/api/plume/projects/${encodeURIComponent(projectId)}/binary`, {
      method: 'GET',
    });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  },

  uploadProjectAsset: async (
    projectId: string,
    file: File,
    aspectRatio: '3:4' | '16:9' | '1:1' = '16:9',
    label?: string
  ): Promise<{ asset: StudioAsset }> => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('aspectRatio', aspectRatio);
    if (label) fd.append('label', label);
    const res = await authedFetch(`/api/plume/projects/${encodeURIComponent(projectId)}/assets`, {
      method: 'POST',
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data?.error || `Échec import image (${res.status})`);
      err.status = res.status;
      err.code = data?.code;
      throw err;
    }
    return data;
  },

  loadChatHistory: (projectId: string) =>
    jsonFetch<{ messages: any[] }>(`/api/plume/projects/${encodeURIComponent(projectId)}/chat`),

  clearChatHistory: (projectId: string) =>
    jsonFetch<{ ok: boolean }>(`/api/plume/projects/${encodeURIComponent(projectId)}/chat`, {
      method: 'DELETE',
    }),

  loadNotes: (projectId: string) =>
    jsonFetch<{ notes: PlumeReviewNote[] }>(`/api/plume/projects/${encodeURIComponent(projectId)}/notes`),

  saveNotes: (projectId: string, notes: PlumeReviewNote[]) =>
    jsonFetch<{ ok: boolean }>(`/api/plume/projects/${encodeURIComponent(projectId)}/notes`, {
      method: 'PUT',
      body: { notes },
    }),

  extractProjectMedia: (projectId: string) =>
    jsonFetch<{ extractedCount: number; assets: StudioAsset[] }>(
      `/api/plume/projects/${encodeURIComponent(projectId)}/extract-media`,
      { method: 'POST', body: {} }
    ),

  renderProject: (
    projectId: string,
    payload: {
      format?: 'both' | 'pdf' | 'docx';
      document?: CreativeDocument;
      runVisionQa?: boolean;
      modelId?: string;
      powerLevel?: string;
    } = {}
  ) =>
    jsonFetch<PlumeServerRenderResult>(
      `/api/plume/projects/${encodeURIComponent(projectId)}/render`,
      { method: 'POST', body: payload }
    ),

  // ---- 5 ACTIONS IA SDK STUDYCLOUD ----
  generateDoc: (payload: {
    prompt: string;
    category?: string;
    modelId?: string;
    powerLevel?: string;
  }) =>
    jsonFetch<{
      document: CreativeDocument;
      summaryNote: string;
      creditsDeducted?: number;
      creditsRemaining?: number | null;
      engineLabel?: string;
    }>('/api/plume/studio/generate-doc', { method: 'POST', body: payload }),

  editDoc: (payload: {
    instruction: string;
    document: CreativeDocument;
    modelId?: string;
    powerLevel?: string;
  }) =>
    jsonFetch<{
      document: CreativeDocument;
      summaryNote: string;
      creditsDeducted?: number;
      creditsRemaining?: number | null;
      engineLabel?: string;
    }>('/api/plume/studio/edit-doc', { method: 'POST', body: payload }),

  createVersion: (payload: {
    instruction: string;
    versionLabel?: string;
    document?: CreativeDocument;
    sourceTitle?: string;
    sourceOutline?: string;
    sourceExcerpt?: string;
    modelId?: string;
    powerLevel?: string;
  }) =>
    jsonFetch<{
      versionLabel: string;
      document: CreativeDocument;
      summaryNote: string;
      creditsDeducted?: number;
      creditsRemaining?: number | null;
      engineLabel?: string;
    }>('/api/plume/studio/create-version', { method: 'POST', body: payload }),

  generateVisual: (payload: {
    prompt: string;
    aspectRatio: '3:4' | '16:9' | '1:1';
    documentTitle?: string;
    projectId?: string;
    modelId?: string;
    powerLevel?: string;
  }) =>
    jsonFetch<{
      id: string;
      dataUrl: string;
      inlineDataUrl?: string;
      aspectRatio: '3:4' | '16:9' | '1:1';
      label: string;
      creditsDeducted?: number;
      creditsRemaining?: number | null;
      engineLabel?: string;
    }>('/api/plume/studio/generate-visual', { method: 'POST', body: payload }),

  streamAssistantChat: async (
    payload: {
      projectId?: string;
      documentMode?: 'pdf-faithful' | 'docx-faithful' | 'creative';
      isViewingOriginal?: boolean;
      messages: Array<{ role: 'user' | 'assistant'; text: string }>;
      documentTitle: string;
      currentPage: number;
      totalPages: number;
      documentOutline: string;
      pageText: string;
      imageAttachment?: { mimeType: string; data: string; label?: string } | null;
      modelId?: string;
      powerLevel?: string;
    },
    callbacks: {
      onDelta: (text: string) => void;
      onActions?: (actions: PlumeAiProposedAction[]) => void;
      onDone?: (meta: { creditsDeducted?: number; creditsRemaining?: number | null; engineLabel?: string }) => void;
      onError?: (error: string, code?: string) => void;
    },
    signal?: AbortSignal
  ): Promise<void> => {
    const res = await authedFetch('/api/plume/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      callbacks.onError?.(errData?.error || `Erreur IA (${res.status})`, errData?.code);
      return;
    }

    const reader = res.body?.getReader();
    if (!reader) {
      callbacks.onError?.('Flux de réponse IA indisponible.');
      return;
    }

    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';
      for (const frame of frames) {
        const line = frame.trim();
        if (!line.startsWith('data:')) continue;
        try {
          const evt = JSON.parse(line.slice(5).trim());
          if (evt.type === 'delta' && typeof evt.text === 'string') {
            callbacks.onDelta(evt.text);
          } else if (evt.type === 'actions' && Array.isArray(evt.actions)) {
            callbacks.onActions?.(evt.actions as PlumeAiProposedAction[]);
          } else if (evt.type === 'error') {
            callbacks.onError?.(String(evt.error || 'Erreur IA'), evt.code);
          } else if (evt.type === 'done') {
            callbacks.onDone?.({
              creditsDeducted: evt.creditsDeducted,
              creditsRemaining: evt.creditsRemaining,
              engineLabel: evt.engineLabel,
            });
          }
        } catch {}
      }
    }
  },
};
