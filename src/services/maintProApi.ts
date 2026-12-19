/**
 * StudyCloud — Client API MaintPro (Cloudflare D1 + R2)
 *
 * Sécurité & facturation :
 * - Envoie exclusivement le jeton JWT (`Authorization: Bearer <sc_auth_token>`).
 * - L'identité (`user_id`) est toujours extraite côté Worker à partir du JWT vérifié.
 * - Tout média (photos pannes, scans bons papier, signatures tactiles, vocaux) est stocké sur R2
 *   sous `maintpro/<user_id>/...` et comptabilisé dans le quota et la facturation StudyCloud.
 */

import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';
import type {
  BillingDocument,
  MaintAsset,
  MaintProState,
  MaintProStorageSummary,
  MaintTask,
  MaintTaskPhoto,
  MaintVoucher,
  MissingPart,
  StockPart,
  TechnicianMember,
  WorkshopSettings,
} from '../components/maintpro/types';

export interface MaintProBootstrapResponse {
  success: boolean;
  userId: string;
  state: MaintProState;
  storageUsage?: MaintProStorageSummary;
}

export class MaintProApiError extends Error {
  status: number;
  code?: string;
  isQuotaExceeded: boolean;
  isAuthError: boolean;
  payload?: any;

  constructor(message: string, status: number, payload?: any) {
    super(message);
    this.name = 'MaintProApiError';
    this.status = status;
    this.payload = payload;
    this.code = payload?.code;
    this.isQuotaExceeded = status === 413 || payload?.code === 'STORAGE_QUOTA_EXCEEDED';
    this.isAuthError = status === 401 || status === 403;
  }
}

export function getMaintProAuthToken(): string | null {
  const t = getUnifiedAuthToken();
  return t || null;
}

function getBaseUrl(): string {
  return getWorkerApiUrl().replace(/\/+$/, '');
}

let lastQuotaEventAt = 0;

function notifyStudyCloudStorageChanged(immediate = false): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!immediate && now - lastQuotaEventAt < 4000) return;
  lastQuotaEventAt = now;
  try {
    window.dispatchEvent(new CustomEvent('studycloud_refresh_storage_quota'));
  } catch {
    // Ignore
  }
}

async function mpRequest<T = any>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: any;
    notifyStorage?: boolean;
    immediateStorage?: boolean;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const sendOnce = async (tokenOverride?: string | null): Promise<Response> => {
    const token = tokenOverride !== undefined ? tokenOverride : getMaintProAuthToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    return fetch(`${getBaseUrl()}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  };

  let res = await sendOnce();
  if (res.status === 401) {
    const refreshedToken = await refreshStudyCloudSession(true);
    if (refreshedToken) {
      res = await sendOnce(refreshedToken);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      data?.error ||
      data?.message ||
      (res.status === 413
        ? 'Quota de stockage StudyCloud atteint. Libérez de l’espace ou augmentez votre forfait dans Mon Stockage.'
        : res.status === 401
        ? 'Votre session a expiré. Reconnectez-vous à StudyCloud.'
        : `Erreur serveur (${res.status}).`);
    throw new MaintProApiError(message, res.status, data);
  }

  if (options.notifyStorage) {
    notifyStudyCloudStorageChanged(Boolean(options.immediateStorage));
  }

  return data as T;
}

export const MaintProAPI = {
  bootstrap(): Promise<MaintProBootstrapResponse> {
    return mpRequest<MaintProBootstrapResponse>('/api/maintpro/bootstrap', { method: 'GET' });
  },

  updateSettings(patch: Partial<WorkshopSettings>): Promise<{ success: boolean }> {
    return mpRequest('/api/maintpro/settings', {
      method: 'PUT',
      body: patch,
      notifyStorage: true,
    });
  },

  // Équipements (Assets)
  createAsset(asset: Omit<MaintAsset, 'id'> & { id?: string }): Promise<{ success: boolean; id: string }> {
    return mpRequest('/api/maintpro/assets', {
      method: 'POST',
      body: asset,
      notifyStorage: true,
    });
  },

  updateAsset(id: string, patch: Partial<MaintAsset>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/assets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
      notifyStorage: true,
    });
  },

  deleteAsset(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/assets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
    });
  },

  // Programme journalier & Pannes (Tasks)
  createTask(task: Omit<MaintTask, 'id' | 'createdAt'> & { id?: string }): Promise<{ success: boolean; id: string }> {
    return mpRequest('/api/maintpro/tasks', {
      method: 'POST',
      body: task,
      notifyStorage: true,
    });
  },

  updateTask(id: string, patch: Partial<MaintTask>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/tasks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
      notifyStorage: true,
    });
  },

  deleteTask(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  clearDayTasks(
    dateIso: string,
    mode: 'RESOLVED_ONLY' | 'ALL_FOR_DAY'
  ): Promise<{ success: boolean; deletedCount: number }> {
    return mpRequest('/api/maintpro/tasks/clear-day', {
      method: 'POST',
      body: { dateIso, mode },
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  uploadTaskPhoto(
    taskId: string,
    payload: { label: 'Avant' | 'Après' | 'Constat'; dataUrl: string }
  ): Promise<{ success: boolean; photo: MaintTaskPhoto }> {
    return mpRequest(`/api/maintpro/tasks/${encodeURIComponent(taskId)}/photos`, {
      method: 'POST',
      body: payload,
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  deleteTaskPhoto(taskId: string, photoId: string): Promise<{ success: boolean }> {
    return mpRequest(
      `/api/maintpro/tasks/${encodeURIComponent(taskId)}/photos/${encodeURIComponent(photoId)}`,
      {
        method: 'DELETE',
        notifyStorage: true,
        immediateStorage: true,
      }
    );
  },

  uploadTaskVoice(
    taskId: string,
    payload: { dataUrl: string; durationSec: number }
  ): Promise<{ success: boolean; voiceNoteDataUrl: string }> {
    return mpRequest(`/api/maintpro/tasks/${encodeURIComponent(taskId)}/voice`, {
      method: 'POST',
      body: payload,
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  deleteTaskVoice(taskId: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/tasks/${encodeURIComponent(taskId)}/voice`, {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  // Bons papier -> Signature -> Caisse
  createVoucher(
    voucher: Omit<MaintVoucher, 'id'> & { id?: string }
  ): Promise<{ success: boolean; id: string; photoDataUrl?: string }> {
    return mpRequest('/api/maintpro/vouchers', {
      method: 'POST',
      body: voucher,
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  updateVoucher(
    id: string,
    patch: Partial<MaintVoucher>
  ): Promise<{ success: boolean; signatureDataUrl?: string }> {
    return mpRequest(`/api/maintpro/vouchers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  deleteVoucher(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/vouchers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  // Pièces manquantes
  createMissingPart(part: Omit<MissingPart, 'id'> & { id?: string }): Promise<{ success: boolean; id: string }> {
    return mpRequest('/api/maintpro/missing-parts', {
      method: 'POST',
      body: part,
      notifyStorage: true,
    });
  },

  updateMissingPart(id: string, patch: Partial<MissingPart>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/missing-parts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
      notifyStorage: true,
    });
  },

  deleteMissingPart(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/missing-parts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
    });
  },

  // Stock magasin
  createStockPart(part: Omit<StockPart, 'id'> & { id?: string }): Promise<{ success: boolean; id: string }> {
    return mpRequest('/api/maintpro/stock-parts', {
      method: 'POST',
      body: part,
      notifyStorage: true,
    });
  },

  adjustStockPart(id: string, delta: number): Promise<{ success: boolean; quantity: number }> {
    return mpRequest(`/api/maintpro/stock-parts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { delta },
      notifyStorage: true,
    });
  },

  deleteStockPart(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/stock-parts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
    });
  },

  // Devis & Factures
  createBillingDoc(
    doc: Omit<BillingDocument, 'id'> & { id?: string }
  ): Promise<{ success: boolean; id: string }> {
    return mpRequest('/api/maintpro/billing', {
      method: 'POST',
      body: doc,
      notifyStorage: true,
    });
  },

  updateBillingDoc(id: string, patch: Partial<BillingDocument>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/billing/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
      notifyStorage: true,
    });
  },

  deleteBillingDoc(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/billing/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
    });
  },

  // Équipe maintenance
  createTeamMember(
    member: Omit<TechnicianMember, 'id'> & { id?: string }
  ): Promise<{ success: boolean; id: string }> {
    return mpRequest('/api/maintpro/team', {
      method: 'POST',
      body: member,
      notifyStorage: true,
    });
  },

  updateTeamMember(id: string, patch: Partial<TechnicianMember>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/team/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
      notifyStorage: true,
    });
  },

  deleteTeamMember(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/team/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
    });
  },
};
