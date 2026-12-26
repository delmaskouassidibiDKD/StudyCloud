/**
 * ============================================================================
 * STUDYCLOUD — CLIENT CREATIONAGENT (CLOUDFLARE AGENTS SDK + TÉLÉCHARGEMENT RAPIDE)
 * ============================================================================
 * Communique avec le Durable Object `CreationAgent` (hébergé sur le même
 * Worker Cloudflare Agents SDK que DKD Studio) pour :
 *  - Indexer une seule fois les fichiers dans la mémoire SQLite de la conversation
 *  - Gérer la priorité (fichier en tête + catalogue complet des fichiers passés)
 *  - Purger intégralement la mémoire DO lors de la suppression d'une conversation
 *  - Télécharger un fichier individuel en 0 ms depuis IndexedDB ou stream R2 direct
 * ============================================================================
 */

import { SANDBOX_WORKER_URL, getStudyCloudSessionToken } from '../components/dkd-studio/sandboxClient';
import { getAuthHeaders } from './cloudStorageService';
import { getFileBlob } from './localFileStorage';
import { StudyCloudAPI } from './api';
import { recordDownloadedFile } from './downloadsManager';

export interface CreationAgentFileSummary {
  fileId: string;
  fileName: string;
  mimeType: string;
  charCount: number;
  pageCount: number;
  isPriority: boolean;
  summary: string;
  keywords: string[];
  addedAt: number;
  lastUsedAt: number;
}

export interface CreationAgentArtifact {
  id: string;
  conversationId: string;
  toolType: string;
  title: string;
  sourceFileName: string;
  content: any;
  createdAt: string;
}

function buildAgentHeaders(includeJson = true): Record<string, string> {
  const base = getAuthHeaders() as Record<string, string>;
  const token = getStudyCloudSessionToken();
  const out: Record<string, string> = {};
  if (includeJson) out['Content-Type'] = 'application/json';
  if (token) {
    out['Authorization'] = `Bearer ${token}`;
  } else if (base['Authorization'] || base['authorization']) {
    out['Authorization'] = base['Authorization'] || base['authorization'];
  }
  return out;
}

export async function syncFileToCreationAgent(
  conversationId: string,
  file: {
    fileId: string;
    fileName: string;
    mimeType?: string;
    extractedText?: string;
    imageBase64?: string;
    documentImages?: Array<{ base64: string; mimeType?: string; name?: string; pageNumber?: number }>;
    pageCount?: number;
    setAsPriority?: boolean;
  }
): Promise<{
  success: boolean;
  files?: CreationAgentFileSummary[];
  priorityFileId?: string | null;
  extractedText?: string;
  analyzedBy?: string;
  error?: string;
}> {
  const convId = String(conversationId || '').trim();
  if (!convId || !file.fileId) return { success: false, error: 'Identifiant de conversation ou fichier manquant.' };
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/creation-agent/${encodeURIComponent(convId)}/files`,
      {
        method: 'POST',
        headers: buildAgentHeaders(true),
        body: JSON.stringify(file),
      }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return {
        success: false,
        error: typeof data?.error === 'string' ? data.error : `Erreur serveur (${res.status})`,
      };
    }
    return {
      success: true,
      files: Array.isArray(data.files) ? data.files : [],
      priorityFileId: data.priorityFileId || null,
      extractedText: typeof data.extractedText === 'string' ? data.extractedText : undefined,
      analyzedBy: typeof data.analyzedBy === 'string' ? data.analyzedBy : undefined,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Connexion impossible avec le moteur IA.' };
  }
}

export async function setPriorityFileInCreationAgent(
  conversationId: string,
  fileId: string
): Promise<boolean> {
  const convId = String(conversationId || '').trim();
  if (!convId || !fileId) return false;
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/creation-agent/${encodeURIComponent(convId)}/priority`,
      {
        method: 'POST',
        headers: buildAgentHeaders(true),
        body: JSON.stringify({ fileId }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function listCreationAgentFiles(
  conversationId: string
): Promise<CreationAgentFileSummary[]> {
  const convId = String(conversationId || '').trim();
  if (!convId) return [];
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/creation-agent/${encodeURIComponent(convId)}/files`,
      {
        method: 'GET',
        headers: buildAgentHeaders(false),
      }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !Array.isArray(data.files)) return [];
    return data.files;
  } catch {
    return [];
  }
}

export async function getCreationAgentFileText(
  conversationId: string,
  fileId: string
): Promise<{ found: boolean; fileName?: string; content: string }> {
  const convId = String(conversationId || '').trim();
  const fid = String(fileId || '').trim();
  if (!convId || !fid) return { found: false, content: '' };
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/creation-agent/${encodeURIComponent(convId)}/files/${encodeURIComponent(fid)}/text`,
      {
        method: 'GET',
        headers: buildAgentHeaders(false),
      }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.found) return { found: false, content: '' };
    return {
      found: true,
      fileName: typeof data.fileName === 'string' ? data.fileName : undefined,
      content: String(data.content || ''),
    };
  } catch {
    return { found: false, content: '' };
  }
}

export async function removeFileFromCreationAgent(
  conversationId: string,
  fileId: string
): Promise<boolean> {
  const convId = String(conversationId || '').trim();
  if (!convId || !fileId) return false;
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/creation-agent/${encodeURIComponent(convId)}/files/${encodeURIComponent(fileId)}`,
      {
        method: 'DELETE',
        headers: buildAgentHeaders(false),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function purgeCreationAgentConversation(conversationId: string): Promise<boolean> {
  const convId = String(conversationId || '').trim();
  if (!convId) return false;
  try {
    const res = await fetch(
      `${SANDBOX_WORKER_URL}/api/creation-agent/${encodeURIComponent(convId)}`,
      {
        method: 'DELETE',
        headers: buildAgentHeaders(false),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Téléchargement instantané d'un fichier d'étude :
 * 1. Lit d'abord le Blob local en cache IndexedDB (0 ms, zéro latence réseau).
 * 2. Sinon télécharge en flux direct authentifié depuis Cloudflare R2 (`/api/study-files/:id/download`).
 */
export async function downloadStudyFileFast(file: {
  id?: string;
  fileId?: string;
  name?: string;
  fileName?: string;
  url?: string;
  downloadUrl?: string;
  type?: string;
  size?: number;
}): Promise<boolean> {
  const fileId = String(file?.id || file?.fileId || '').trim();
  const fileName = String(file?.name || file?.fileName || 'document').trim();

  const triggerBlobDownload = (blob: Blob) => {
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
    recordDownloadedFile({
      name: fileName,
      sizeBytes: blob.size || file?.size || 0,
      type: blob.type || file?.type,
    });
  };

  try {
    // 1. Cache local IndexedDB : téléchargement quasi instantané
    if (fileId) {
      const localBlob = await getFileBlob(fileId).catch(() => null);
      if (localBlob && localBlob.size > 0) {
        triggerBlobDownload(localBlob);
        return true;
      }
    }

    // 2. Flux direct Cloudflare R2 authentifié
    const candidateUrls: string[] = [];
    if (fileId) {
      candidateUrls.push(StudyCloudAPI.getStudyFileDownloadUrl(fileId, false));
    }
    if (file?.downloadUrl && /^https?:\/\//i.test(file.downloadUrl)) {
      candidateUrls.push(file.downloadUrl);
    }
    if (file?.url && /^(?:https?:\/\/|blob:)/i.test(file.url)) {
      candidateUrls.push(file.url);
    }

    const authHeaders = getAuthHeaders() as Record<string, string>;
    for (const targetUrl of candidateUrls) {
      try {
        const res = await fetch(targetUrl, {
          method: 'GET',
          headers: targetUrl.startsWith('blob:') ? undefined : authHeaders,
          credentials: targetUrl.startsWith('blob:') ? 'omit' : 'include',
        });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob && blob.size > 0) {
          triggerBlobDownload(blob);
          return true;
        }
      } catch {
        continue;
      }
    }
    return false;
  } catch {
    return false;
  }
}
