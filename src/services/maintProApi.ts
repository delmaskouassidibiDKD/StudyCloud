/**
 * StudyCloud Maintenance (MaintPro) — Client API Cloudflare D1 + R2
 * - Authentification stricte JWT (Authorization: Bearer + credentials: include)
 * - Rafraîchissement automatique sur 401 & gestion quota HTTP 413
 * - Retourne les identifiants canoniques serveur pour éviter toute désynchronisation optimiste
 */

import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';
import { consumeEdgeAiSseStream } from './edgeAiUploadService';
import type {
  BillingDocument,
  MaintAiAttachmentInput,
  MaintAiChatMessage,
  MaintAiConversation,
  MaintAiDraft,
  MaintAiModelOption,
  MaintAiProposedAction,
  MaintAiToolTrace,
  MaintAiWebSource,
  MaintAsset,
  MaintAuditEvent,
  MaintDocument,
  MaintInspection,
  MaintKpiBundle,
  MaintPmPlan,
  MaintProState,
  MaintProStorageSummary,
  MaintRequest,
  MaintSite,
  MaintSupplier,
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
  state: MaintProState;
  storageUsage?: MaintProStorageSummary;
}

export interface LiaAssistResponse {
  success: boolean;
  aiGenerated: boolean;
  blockedBySafety: boolean;
  intent?: string;
  language?: string;
  conversationId?: string;
  conversationTitle?: string;
  modelId?: string;
  modelLabel?: string;
  provider?: string;
  tokensUsed?: number;
  creditsUsed?: number;
  creditsRemaining?: number | null;
  answer: string;
  followUpQuestions?: string[];
  safetyNotice: string;
  uncertainty: 'FAIBLE' | 'MODEREE' | 'ELEVEE';
  sources: Array<{ type: string; ref: string; label: string }>;
  webSources?: MaintAiWebSource[];
  proposedActions?: MaintAiProposedAction[];
  toolTraces?: MaintAiToolTrace[];
  dataLimits: string[];
  draft: MaintAiDraft | null;
  truncated?: boolean;
  userMessage?: MaintAiChatMessage;
  assistantMessage?: MaintAiChatMessage;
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
        : res.status === 429
        ? 'Trop de requêtes. Patientez quelques secondes.'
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
  createAsset(
    asset: Omit<MaintAsset, 'id'> & { id?: string }
  ): Promise<{ success: boolean; id: string; qrToken?: string }> {
    return mpRequest('/api/maintpro/assets', {
      method: 'POST',
      body: asset,
      notifyStorage: true,
    });
  },

  importAssetsCsv(
    rows: Array<Record<string, any>>
  ): Promise<{
    success: boolean;
    importedCount: number;
    rejectedCount: number;
    imported: Array<{ id: string; code: string; name: string }>;
    rejected: Array<{ line: number; code: string; reason: string }>;
  }> {
    return mpRequest('/api/maintpro/assets/import', {
      method: 'POST',
      body: { rows },
      notifyStorage: true,
      immediateStorage: true,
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

  // Ordres de travail & Programme (Tasks)
  createTask(
    task: Omit<MaintTask, 'id' | 'createdAt'> & { id?: string }
  ): Promise<{ success: boolean; id: string; workOrderNumber?: string }> {
    return mpRequest('/api/maintpro/tasks', {
      method: 'POST',
      body: task,
      notifyStorage: true,
    });
  },

  updateTask(
    id: string,
    patch: Partial<MaintTask>
  ): Promise<{ success: boolean; completedDate?: string | null; validatedBy?: string | null }> {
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

  consumeTaskPart(
    taskId: string,
    payload: { stockPartId: string; quantity: number; technicianName?: string; reason?: string }
  ): Promise<{ success: boolean; quantityAfter: number; partsCostDelta: number; movementId: string }> {
    return mpRequest(`/api/maintpro/tasks/${encodeURIComponent(taskId)}/consume-part`, {
      method: 'POST',
      body: payload,
      notifyStorage: true,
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
  ): Promise<{ success: boolean; id: string; number?: string; photoDataUrl?: string }> {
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
  ): Promise<{
    success: boolean;
    signatureDataUrl?: string;
    signedAt?: string;
    depositedAt?: string;
    retrievedAt?: string;
  }> {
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

  updateMissingPart(
    id: string,
    patch: Partial<MissingPart>
  ): Promise<{ success: boolean; receivedDate?: string }> {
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
  createStockPart(
    part: Omit<StockPart, 'id'> & { id?: string }
  ): Promise<{ success: boolean; id: string; reference?: string }> {
    return mpRequest('/api/maintpro/stock-parts', {
      method: 'POST',
      body: part,
      notifyStorage: true,
    });
  },

  adjustStockPart(
    id: string,
    delta: number,
    reason?: string
  ): Promise<{ success: boolean; quantity: number }> {
    return mpRequest(`/api/maintpro/stock-parts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { delta, reason },
      notifyStorage: true,
    });
  },

  updateStockPart(id: string, patch: Partial<StockPart>): Promise<{ success: boolean; quantity: number }> {
    return mpRequest(`/api/maintpro/stock-parts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: patch,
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
  ): Promise<{ success: boolean; id: string; number?: string }> {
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

  // Sites & Emplacements
  createSite(site: Omit<MaintSite, 'id'>): Promise<{ success: boolean; id: string; item?: MaintSite }> {
    return mpRequest('/api/maintpro/sites', { method: 'POST', body: site, notifyStorage: true });
  },

  updateSite(id: string, patch: Partial<MaintSite>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/sites/${encodeURIComponent(id)}`, { method: 'PUT', body: patch, notifyStorage: true });
  },

  deleteSite(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/sites/${encodeURIComponent(id)}`, { method: 'DELETE', notifyStorage: true });
  },

  // Demandes d'intervention (DI)
  createRequest(
    req: Partial<MaintRequest> & { title: string }
  ): Promise<{ success: boolean; id: string; item?: MaintRequest }> {
    return mpRequest('/api/maintpro/requests', { method: 'POST', body: req, notifyStorage: true });
  },

  updateRequest(id: string, patch: Partial<MaintRequest>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/requests/${encodeURIComponent(id)}`, { method: 'PUT', body: patch, notifyStorage: true });
  },

  convertRequestToWo(
    id: string,
    options?: { priority?: string; scheduledDate?: string; dueDate?: string; technicianIds?: string[]; decisionNote?: string }
  ): Promise<{ success: boolean; taskId: string; workOrderNumber: string }> {
    return mpRequest(`/api/maintpro/requests/${encodeURIComponent(id)}/convert`, {
      method: 'POST',
      body: options || {},
      notifyStorage: true,
    });
  },

  deleteRequest(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/requests/${encodeURIComponent(id)}`, { method: 'DELETE', notifyStorage: true });
  },

  // Plans de maintenance préventive & compteurs
  createPmPlan(plan: Partial<MaintPmPlan> & { title: string }): Promise<{ success: boolean; id: string; code?: string }> {
    return mpRequest('/api/maintpro/pm-plans', { method: 'POST', body: plan, notifyStorage: true });
  },

  updatePmPlan(
    id: string,
    patch: Partial<MaintPmPlan> & { rescheduleReason?: string }
  ): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/pm-plans/${encodeURIComponent(id)}`, { method: 'PUT', body: patch, notifyStorage: true });
  },

  triggerPmPlan(id: string): Promise<{ success: boolean; taskId: string; workOrderNumber: string; nextDueDate: string }> {
    return mpRequest(`/api/maintpro/pm-plans/${encodeURIComponent(id)}/trigger`, { method: 'POST', notifyStorage: true });
  },

  deletePmPlan(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/pm-plans/${encodeURIComponent(id)}`, { method: 'DELETE', notifyStorage: true });
  },

  // Inspections & rondes
  createInspection(insp: Partial<MaintInspection> & { title: string }): Promise<{ success: boolean; id: string; code?: string }> {
    return mpRequest('/api/maintpro/inspections', { method: 'POST', body: insp, notifyStorage: true });
  },

  updateInspection(id: string, patch: Partial<MaintInspection>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/inspections/${encodeURIComponent(id)}`, { method: 'PUT', body: patch, notifyStorage: true });
  },

  deleteInspection(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/inspections/${encodeURIComponent(id)}`, { method: 'DELETE', notifyStorage: true });
  },

  // Fournisseurs
  createSupplier(sup: Partial<MaintSupplier> & { name: string }): Promise<{ success: boolean; id: string }> {
    return mpRequest('/api/maintpro/suppliers', { method: 'POST', body: sup, notifyStorage: true });
  },

  updateSupplier(id: string, patch: Partial<MaintSupplier>): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/suppliers/${encodeURIComponent(id)}`, { method: 'PUT', body: patch, notifyStorage: true });
  },

  deleteSupplier(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/suppliers/${encodeURIComponent(id)}`, { method: 'DELETE', notifyStorage: true });
  },

  // Documents techniques GED (R2 privé)
  uploadDocument(payload: {
    title: string;
    category: string;
    assetId?: string;
    assetName?: string;
    taskId?: string;
    fileName: string;
    dataUrl: string;
    notes?: string;
  }): Promise<{ success: boolean; id: string; item?: MaintDocument }> {
    return mpRequest('/api/maintpro/documents', {
      method: 'POST',
      body: payload,
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  deleteDocument(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  // Tableaux 3D synchronisés D1
  getWorkboards(): Promise<{ success: boolean; workbook: any | null; updatedAt: number | null }> {
    return mpRequest('/api/maintpro/workboards', { method: 'GET' });
  },

  saveWorkboards(workbook: any): Promise<{ success: boolean; updatedAt: number; sizeBytes: number }> {
    return mpRequest('/api/maintpro/workboards', {
      method: 'PUT',
      body: { workbook },
      notifyStorage: true,
    });
  },

  // KPIs & Journal d'audit
  getKpis(params?: { periodDays?: number; siteId?: string }): Promise<{ success: boolean; kpis: MaintKpiBundle }> {
    const qs = new URLSearchParams();
    if (params?.periodDays) qs.set('periodDays', String(params.periodDays));
    if (params?.siteId) qs.set('siteId', params.siteId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return mpRequest(`/api/maintpro/kpis${suffix}`, { method: 'GET' });
  },

  getAuditEvents(params?: { limit?: number; entityType?: string }): Promise<{ success: boolean; events: MaintAuditEvent[] }> {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.entityType) qs.set('entityType', params.entityType);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return mpRequest(`/api/maintpro/audit${suffix}`, { method: 'GET' });
  },

  // Notifications persistées D1 (suppression unitaire, tout vider, restauration)
  deleteNotification(id: string): Promise<{ success: boolean; deletedId?: string }> {
    return mpRequest(`/api/maintpro/notifications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  clearAllNotifications(): Promise<{ success: boolean; deletedCount: number }> {
    return mpRequest('/api/maintpro/notifications', {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  restoreNotifications(): Promise<{ success: boolean }> {
    return mpRequest('/api/maintpro/notifications/restore', {
      method: 'POST',
      notifyStorage: true,
    });
  },

  // IA Maintenance — Modèles configurés dans le Tableau de Bord + Discussions D1
  getAiModels(): Promise<{
    success: boolean;
    appId: string;
    hasExplicitAssignments: boolean;
    defaultModelId: string;
    creditsBalance: number | null;
    models: MaintAiModelOption[];
  }> {
    return mpRequest('/api/maintpro/ai/models', { method: 'GET' });
  },

  listAiConversations(): Promise<{ success: boolean; conversations: MaintAiConversation[] }> {
    return mpRequest('/api/maintpro/ai/conversations', { method: 'GET' });
  },

  createAiConversation(payload?: {
    title?: string;
    modelId?: string;
  }): Promise<{ success: boolean; conversation: MaintAiConversation }> {
    return mpRequest('/api/maintpro/ai/conversations', {
      method: 'POST',
      body: payload || {},
      notifyStorage: true,
    });
  },

  renameAiConversation(id: string, title: string): Promise<{ success: boolean; id: string; title: string }> {
    return mpRequest(`/api/maintpro/ai/conversations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { title },
      notifyStorage: true,
    });
  },

  deleteAiConversation(id: string): Promise<{ success: boolean }> {
    return mpRequest(`/api/maintpro/ai/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  clearAllAiConversations(): Promise<{ success: boolean; deletedCount: number }> {
    return mpRequest('/api/maintpro/ai/conversations', {
      method: 'DELETE',
      notifyStorage: true,
      immediateStorage: true,
    });
  },

  getAiConversationMessages(conversationId: string): Promise<{
    success: boolean;
    conversation: { id: string; title: string; modelId: string };
    messages: MaintAiChatMessage[];
  }> {
    return mpRequest(`/api/maintpro/ai/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'GET',
    });
  },

  logAiActionExecution(
    conversationId: string,
    payload: {
      status: 'applied' | 'partial' | 'failed' | 'cancelled';
      sourceMessageId?: string;
      replyContent: string;
      modelId?: string;
      modelLabel?: string;
      followUpQuestions?: string[];
      items: Array<{
        actionId: string;
        type?: string;
        label: string;
        ok: boolean;
        detail?: string;
        targetSection?: string;
        sheetName?: string;
        rowNumbers?: number[];
        entityRef?: string;
        unmappedFields?: string[];
      }>;
    }
  ): Promise<{ success: boolean; messageId?: string }> {
    return mpRequest(`/api/maintpro/ai/conversations/${encodeURIComponent(conversationId)}/action-log`, {
      method: 'POST',
      body: payload,
      notifyStorage: false,
    });
  },

  // Envoi d'un message à Agent Delmas (Maintenance) avec streaming temps réel SSE
  async askLia(
    payload: {
      prompt: string;
      mode?: 'ANALYSE' | 'DIAGNOSTIC' | 'DRAFT_OT';
      conversationId?: string;
      modelId?: string;
      powerLevel?: 'standard' | 'puissant' | 'ultra';
      language?: string;
      webSearch?: boolean;
      attachments?: MaintAiAttachmentInput[];
    },
    opts?: {
      onStreamDelta?: (chunk: string) => void;
      onStatus?: (status: { stage?: string; label?: string; trace?: MaintAiToolTrace }) => void;
    }
  ): Promise<LiaAssistResponse> {
    if (!opts?.onStreamDelta && !opts?.onStatus) {
      return mpRequest('/api/maintpro/ai/assist', {
        method: 'POST',
        body: payload,
        notifyStorage: true,
      });
    }

    const sendOnce = async (tokenOverride?: string | null): Promise<Response> => {
      const token = tokenOverride !== undefined ? tokenOverride : getMaintProAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      return fetch(`${getBaseUrl()}/api/maintpro/ai/assist`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ ...payload, stream: true }),
      });
    };

    let res = await sendOnce();
    if (res.status === 401) {
      const refreshedToken = await refreshStudyCloudSession(true);
      if (refreshedToken) res = await sendOnce(refreshedToken);
    }

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const message =
        data?.error ||
        data?.message ||
        (res.status === 401
          ? 'Votre session a expiré. Reconnectez-vous à StudyCloud.'
          : res.status === 429
            ? 'Trop de requêtes. Patientez quelques secondes.'
            : `Erreur serveur (${res.status}).`);
      throw new MaintProApiError(message, res.status, data);
    }

    const finalData = await consumeEdgeAiSseStream<LiaAssistResponse>(
      res,
      opts.onStreamDelta,
      opts.onStatus
    );
    notifyStudyCloudStorageChanged(false);
    return finalData;
  },
};
