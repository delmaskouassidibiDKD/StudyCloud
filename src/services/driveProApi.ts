/**
 * StudyCloud — Client API Espace Cloud Pro (StudyCloud Drive)
 * Communique exclusivement avec Cloudflare Worker D1 + R2 privé via JWT vérifié StudyCloud.
 * Gère l'auto-refresh de session, l'upload binaire XHR avec progression/vitesse/annulation,
 * la détection de collisions, le partage, le versioning et la synchronisation du quota StudyCloud.
 */

import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';
import type {
  DriveProActivity,
  DriveProBootstrapData,
  DriveProFile,
  DriveProFileDetails,
  DriveProFolder,
  DriveProFolderStyle,
  DriveProFolderTreeNode,
  DriveProItemsResponse,
  DriveProLinkShare,
  DriveProPreferences,
  DriveProUserShare,
} from '../components/drive-pro/types';

export class DriveProApiError extends Error {
  status: number;
  code?: string;
  isAuthError: boolean;
  isQuotaExceeded: boolean;
  payload?: any;

  constructor(message: string, status: number, payload?: any) {
    super(message);
    this.name = 'DriveProApiError';
    this.status = status;
    this.payload = payload;
    this.code = payload?.code;
    this.isAuthError = status === 401;
    this.isQuotaExceeded = status === 413 || payload?.code === 'STORAGE_QUOTA_EXCEEDED';
  }
}

function getBaseUrl(): string {
  return getWorkerApiUrl().replace(/\/+$/, '');
}

function getAuthToken(): string | null {
  return getUnifiedAuthToken() || null;
}

let lastQuotaEventAt = 0;
function notifyStudyCloudQuotaChanged(immediate = false): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!immediate && now - lastQuotaEventAt < 3000) return;
  lastQuotaEventAt = now;
  try {
    window.dispatchEvent(new CustomEvent('studycloud_refresh_storage_quota'));
  } catch {
    // Ignore
  }
}

async function dpRequest<T = any>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: any;
    notifyStorage?: boolean;
    immediateStorage?: boolean;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';

  const sendOnce = async (tokenOverride?: string | null): Promise<Response> => {
    const token = tokenOverride !== undefined ? tokenOverride : getAuthToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(`${getBaseUrl()}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  };

  let res = await sendOnce();
  if (res.status === 401) {
    const refreshed = await refreshStudyCloudSession(true);
    if (refreshed) {
      res = await sendOnce(refreshed);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data?.error ||
      data?.message ||
      (res.status === 413
        ? 'Quota de stockage StudyCloud dépassé.'
        : res.status === 401
        ? 'Session expirée. Veuillez vous reconnecter à StudyCloud.'
        : res.status === 403
        ? 'Accès refusé à cette ressource.'
        : `Erreur serveur (${res.status}).`);
    throw new DriveProApiError(msg, res.status, data);
  }

  if (options.notifyStorage) {
    notifyStudyCloudQuotaChanged(Boolean(options.immediateStorage));
  }
  return data as T;
}

export const DriveProAPI = {
  bootstrap(): Promise<DriveProBootstrapData & { success: boolean }> {
    return dpRequest('/api/drive-pro/bootstrap');
  },

  listItems(params: {
    scope?: string;
    folderId?: string | null;
    category?: string;
    type?: string;
    q?: string;
    dateFrom?: number;
    dateTo?: number;
    sortBy?: string;
    sortDir?: string;
    limit?: number;
    offset?: number;
  }): Promise<DriveProItemsResponse> {
    const qs = new URLSearchParams();
    if (params.scope) qs.set('scope', params.scope);
    if (params.folderId) qs.set('folderId', params.folderId);
    if (params.category) qs.set('category', params.category);
    if (params.type && params.type !== 'all') qs.set('type', params.type);
    if (params.q) qs.set('q', params.q);
    if (params.dateFrom) qs.set('dateFrom', String(params.dateFrom));
    if (params.dateTo) qs.set('dateTo', String(params.dateTo));
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset) qs.set('offset', String(params.offset));
    return dpRequest(`/api/drive-pro/items?${qs.toString()}`);
  },

  globalSearch(q: string): Promise<{
    success: boolean;
    folders: Array<{ id: string; name: string; parentFolderId: string | null; categoryTag: string; color?: string; updatedAt: number; shared: boolean; permission?: 'viewer' | 'editor' }>;
    files: Array<{ id: string; name: string; folderId: string | null; extension: string; mimeType: string; sizeBytes: number; categoryTag: string; updatedAt: number; shared: boolean; permission?: 'viewer' | 'editor' }>;
  }> {
    return dpRequest(`/api/drive-pro/search?q=${encodeURIComponent(q)}`);
  },

  getFolderTree(): Promise<{ success: boolean; folders: DriveProFolderTreeNode[] }> {
    return dpRequest('/api/drive-pro/folders/tree');
  },

  createFolder(params: {
    name: string;
    parentFolderId?: string | null;
    categoryTag?: string;
    color?: string;
    folderStyle?: DriveProFolderStyle | null;
  }): Promise<{ success: boolean; folder: DriveProFolder }> {
    return dpRequest('/api/drive-pro/folders', {
      method: 'POST',
      body: params,
      notifyStorage: true,
    });
  },

  updateFolder(
    folderId: string,
    patch: {
      name?: string;
      parentFolderId?: string | null;
      categoryTag?: string;
      color?: string;
      folderStyle?: DriveProFolderStyle | null;
    }
  ): Promise<{ success: boolean; folder: Partial<DriveProFolder> }> {
    return dpRequest(`/api/drive-pro/folders/${encodeURIComponent(folderId)}`, {
      method: 'PATCH',
      body: patch,
      notifyStorage: true,
    });
  },

  deleteFolder(folderId: string, permanent = false): Promise<{ success: boolean }> {
    return dpRequest(`/api/drive-pro/folders/${encodeURIComponent(folderId)}${permanent ? '?permanent=1' : ''}`, {
      method: 'DELETE',
      notifyStorage: permanent,
      immediateStorage: permanent,
    });
  },

  restoreFolder(folderId: string): Promise<{ success: boolean }> {
    return dpRequest(`/api/drive-pro/folders/${encodeURIComponent(folderId)}/restore`, {
      method: 'POST',
    });
  },

  getFolderFilesManifest(folderId: string): Promise<{
    success: boolean;
    folderName: string;
    files: Array<{ id: string; relativePath: string; name: string; sizeBytes: number; url: string }>;
  }> {
    return dpRequest(`/api/drive-pro/folders/${encodeURIComponent(folderId)}/files-manifest`);
  },

  checkCollisions(
    folderId: string | null,
    names: string[]
  ): Promise<{ success: boolean; collisions: Array<{ name: string; existingId: string }> }> {
    return dpRequest('/api/drive-pro/files/check-collision', {
      method: 'POST',
      body: { folderId, names },
    });
  },

  /**
   * Upload binaire réel vers R2 via XMLHttpRequest avec progression en octets, vitesse et annulation.
   * Ne résout qu'après confirmation HTTP 200/201 réelle du serveur !
   */
  uploadFileWithProgress(params: {
    file: File;
    name?: string;
    folderId?: string | null;
    collision?: 'replace' | 'keep_both' | 'fail';
    categoryTag?: string;
    onProgress?: (info: { loaded: number; total: number; percent: number; speedBps: number }) => void;
    onXhrReady?: (xhr: XMLHttpRequest) => void;
  }): Promise<{ success: boolean; file: DriveProFile; replaced?: boolean }> {
    return new Promise((resolve, reject) => {
      const execute = (token: string | null, retried = false) => {
        const xhr = new XMLHttpRequest();
        params.onXhrReady?.(xhr);

        const startedAt = Date.now();
        let lastLoaded = 0;
        let lastTime = startedAt;

        xhr.open('POST', `${getBaseUrl()}/api/drive-pro/files/upload`, true);
        xhr.withCredentials = true;
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

        xhr.upload.onprogress = (ev) => {
          if (!ev.lengthComputable) return;
          const now = Date.now();
          const dtSec = Math.max(0.1, (now - lastTime) / 1000);
          const deltaBytes = Math.max(0, ev.loaded - lastLoaded);
          const speedBps = deltaBytes / dtSec;
          lastLoaded = ev.loaded;
          lastTime = now;
          const percent = Math.min(99, Math.round((ev.loaded / Math.max(1, ev.total)) * 100));
          params.onProgress?.({ loaded: ev.loaded, total: ev.total, percent, speedBps });
        };

        xhr.onabort = () => {
          reject(new DriveProApiError('Téléversement annulé.', 0, { code: 'ABORTED' }));
        };

        xhr.onerror = () => {
          reject(new DriveProApiError('Erreur réseau pendant le téléversement.', 0, { code: 'NETWORK_ERROR' }));
        };

        xhr.onload = async () => {
          if (xhr.status === 401 && !retried) {
            const refreshed = await refreshStudyCloudSession(true).catch(() => null);
            if (refreshed) {
              execute(refreshed, true);
              return;
            }
          }

          let data: any = {};
          try {
            data = JSON.parse(xhr.responseText || '{}');
          } catch {
            data = {};
          }

          if (xhr.status >= 200 && xhr.status < 300 && data?.success) {
            params.onProgress?.({
              loaded: params.file.size,
              total: params.file.size,
              percent: 100,
              speedBps: 0,
            });
            notifyStudyCloudQuotaChanged(true);
            resolve(data);
            return;
          }

          const msg =
            data?.error ||
            (xhr.status === 413
              ? 'Quota de stockage StudyCloud dépassé ou fichier trop volumineux.'
              : xhr.status === 409
              ? 'Un fichier portant ce nom existe déjà.'
              : `Échec du téléversement (HTTP ${xhr.status}).`);
          reject(new DriveProApiError(msg, xhr.status, data));
        };

        const fd = new FormData();
        fd.append('file', params.file, params.name || params.file.name);
        if (params.name) fd.append('name', params.name);
        if (params.folderId) fd.append('folderId', params.folderId);
        fd.append('collision', params.collision || 'keep_both');
        if (params.categoryTag) fd.append('categoryTag', params.categoryTag);

        xhr.send(fd);
      };

      execute(getAuthToken(), false);
    });
  },

  getSignedUrl(fileId: string, options?: { download?: boolean; versionId?: string }): Promise<{ success: boolean; url: string; expiresInSeconds: number }> {
    const qs = new URLSearchParams();
    if (options?.download) qs.set('download', '1');
    if (options?.versionId) qs.set('versionId', options.versionId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return dpRequest(`/api/drive-pro/files/${encodeURIComponent(fileId)}/signed-url${suffix}`);
  },

  getFileDetails(fileId: string): Promise<{ success: boolean } & DriveProFileDetails> {
    return dpRequest(`/api/drive-pro/files/${encodeURIComponent(fileId)}/details`);
  },

  updateFile(
    fileId: string,
    patch: { name?: string; folderId?: string | null; categoryTag?: string }
  ): Promise<{ success: boolean; file: Partial<DriveProFile> }> {
    return dpRequest(`/api/drive-pro/files/${encodeURIComponent(fileId)}`, {
      method: 'PATCH',
      body: patch,
    });
  },

  copyFile(fileId: string, folderId?: string | null): Promise<{ success: boolean; file: Partial<DriveProFile> }> {
    return dpRequest(`/api/drive-pro/files/${encodeURIComponent(fileId)}/copy`, {
      method: 'POST',
      body: folderId !== undefined ? { folderId } : {},
      notifyStorage: true,
    });
  },

  deleteFile(fileId: string, permanent = false): Promise<{ success: boolean }> {
    return dpRequest(`/api/drive-pro/files/${encodeURIComponent(fileId)}${permanent ? '?permanent=1' : ''}`, {
      method: 'DELETE',
      notifyStorage: permanent,
      immediateStorage: permanent,
    });
  },

  restoreFile(fileId: string): Promise<{ success: boolean }> {
    return dpRequest(`/api/drive-pro/files/${encodeURIComponent(fileId)}/restore`, {
      method: 'POST',
    });
  },

  restoreFileVersion(fileId: string, versionId: string): Promise<{ success: boolean; versionNumber: number }> {
    return dpRequest(
      `/api/drive-pro/files/${encodeURIComponent(fileId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' }
    );
  },

  emptyTrash(): Promise<{ success: boolean; purged: number }> {
    return dpRequest('/api/drive-pro/trash/empty', {
      method: 'POST',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  batchAction(params: {
    action: 'move' | 'trash' | 'favorite' | 'unfavorite' | 'restore' | 'delete_permanent';
    items: Array<{ type: 'file' | 'folder'; id: string }>;
    targetFolderId?: string | null;
  }): Promise<{ success: boolean; affected: number }> {
    const permanent = params.action === 'delete_permanent';
    return dpRequest('/api/drive-pro/batch', {
      method: 'POST',
      body: params,
      notifyStorage: permanent,
      immediateStorage: permanent,
    });
  },

  toggleFavorite(resourceType: 'file' | 'folder', resourceId: string): Promise<{ success: boolean; isFavorite: boolean }> {
    return dpRequest('/api/drive-pro/favorites/toggle', {
      method: 'POST',
      body: { resourceType, resourceId },
    });
  },

  listShares(): Promise<{
    success: boolean;
    sharedWithMe: DriveProUserShare[];
    sharedByMeUsers: DriveProUserShare[];
    sharedByMeLinks: DriveProLinkShare[];
  }> {
    return dpRequest('/api/drive-pro/shares');
  },

  shareWithUser(params: {
    resourceType: 'file' | 'folder';
    resourceId: string;
    recipient: string;
    recipientName: string;
    permission: 'viewer' | 'editor';
    expiresAt?: number | null;
  }): Promise<{ success: boolean; id?: string; share?: DriveProUserShare; updated?: boolean }> {
    return dpRequest('/api/drive-pro/shares/user', {
      method: 'POST',
      body: params,
      notifyStorage: true,
    });
  },

  updateUserShare(shareRecId: string, patch: { permission: 'viewer' | 'editor' }): Promise<{ success: boolean }> {
    return dpRequest(`/api/drive-pro/shares/user/${encodeURIComponent(shareRecId)}`, {
      method: 'PATCH',
      body: patch,
      notifyStorage: true,
    });
  },

  revokeUserShare(shareRecId: string): Promise<{ success: boolean }> {
    return dpRequest(`/api/drive-pro/shares/user/${encodeURIComponent(shareRecId)}`, {
      method: 'DELETE',
      notifyStorage: true,
    });
  },

  createShareLink(params: {
    resourceType: 'file' | 'folder';
    resourceId: string;
    password?: string;
    expiresAt?: number | null;
  }): Promise<{ success: boolean; link: DriveProLinkShare }> {
    return dpRequest('/api/drive-pro/shares/link', {
      method: 'POST',
      body: params,
      notifyStorage: true,
    });
  },

  revokeShareLink(linkId: string): Promise<{ success: boolean }> {
    return dpRequest(`/api/drive-pro/shares/link/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
      notifyStorage: true,
    });
  },

  listActivities(params?: { action?: string; period?: string; limit?: number }): Promise<{
    success: boolean;
    activities: DriveProActivity[];
  }> {
    const qs = new URLSearchParams();
    if (params?.action) qs.set('action', params.action);
    if (params?.period) qs.set('period', params.period);
    if (params?.limit) qs.set('limit', String(params.limit));
    return dpRequest(`/api/drive-pro/activities?${qs.toString()}`);
  },

  clearActivities(): Promise<{ success: boolean; cleared: number; clearedBefore: number }> {
    return dpRequest('/api/drive-pro/activities', {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  savePreferences(prefs: DriveProPreferences): Promise<{ success: boolean; preferences: DriveProPreferences }> {
    return dpRequest('/api/drive-pro/preferences', {
      method: 'PUT',
      body: prefs,
      notifyStorage: true,
    });
  },
};
