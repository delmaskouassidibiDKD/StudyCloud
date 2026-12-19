/**
 * DKD Seller Center — Client API, Uploads R2, Exports PDF/Excel/CSV, QR Code & Convertisseur d'unités
 */
import * as XLSX from 'xlsx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import {
  getWorkerApiUrl,
  StudyCloudAPI,
  sendChatMessageToAi,
} from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';
import type {
  CollabWorkspaceItem,
  SellerBootstrapData,
  SellerOrder,
  SellerPeriodId,
  SellerProduct,
} from '../components/seller-center/types';

let _activeSellerShopId = '';
let _activeCollabSessionToken = '';

export function setActiveSellerShopContext(shopId: string, sessionToken?: string) {
  _activeSellerShopId = String(shopId || '').trim();
  if (sessionToken !== undefined) {
    _activeCollabSessionToken = String(sessionToken || '').trim();
  }
  try {
    if (_activeSellerShopId) localStorage.setItem('dkd_active_seller_shop_id', _activeSellerShopId);
    else localStorage.removeItem('dkd_active_seller_shop_id');
    if (_activeCollabSessionToken) localStorage.setItem('dkd_collab_session_token', _activeCollabSessionToken);
    else if (sessionToken !== undefined) localStorage.removeItem('dkd_collab_session_token');
  } catch {}
}

export function getActiveSellerShopContext(): { shopId: string; sessionToken: string } {
  if (!_activeSellerShopId && typeof localStorage !== 'undefined') {
    _activeSellerShopId = localStorage.getItem('dkd_active_seller_shop_id') || '';
  }
  if (!_activeCollabSessionToken && typeof localStorage !== 'undefined') {
    _activeCollabSessionToken = localStorage.getItem('dkd_collab_session_token') || '';
  }
  return { shopId: _activeSellerShopId, sessionToken: _activeCollabSessionToken };
}

function resolveStoredUserId(): string {
  if (typeof localStorage === 'undefined') return '';
  const direct = (localStorage.getItem('unifolder_user_id') || '').trim();
  if (direct && direct !== 'default-user' && direct !== 'user_anonymous') return direct;
  try {
    const raw = localStorage.getItem('sc_auth_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id && parsed.id !== 'default-user' && parsed.id !== 'user_anonymous') {
        return String(parsed.id).trim();
      }
    }
  } catch {}
  return direct;
}

function getAuthHeaders(tokenOverride?: string): Record<string, string> {
  const token = tokenOverride || getUnifiedAuthToken();
  const userId = resolveStoredUserId();
  const ctx = getActiveSellerShopContext();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(userId ? { 'x-user-id': userId } : {}),
    ...(ctx.shopId ? { 'X-Seller-Shop-Id': ctx.shopId } : {}),
    ...(ctx.sessionToken ? { 'X-Collab-Session-Token': ctx.sessionToken } : {}),
  };
}

async function sellerFetch<T = any>(path: string, method: 'GET' | 'POST' | 'DELETE' = 'GET', body?: any): Promise<T> {
  const baseUrl = getWorkerApiUrl().replace(/\/+$/, '');
  const executeFetch = async (tokenOverride?: string): Promise<Response> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 22000);
    try {
      return await fetch(`${baseUrl}${path}`, {
        method,
        credentials: 'include',
        headers: getAuthHeaders(tokenOverride),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        const err: any = new Error('Délai de réponse dépassé. Vérifiez votre connexion et réessayez.');
        err.status = 408;
        throw err;
      }
      throw e;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  let res = await executeFetch();
  if (res.status === 401) {
    const refreshedToken = await refreshStudyCloudSession(true);
    if (refreshedToken) {
      res = await executeFetch(refreshedToken);
    }
  }
  const data = await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` }));
  if (!res.ok || data?.success === false) {
    const err: any = new Error(data?.error || data?.message || `Erreur serveur (${res.status})`);
    err.status = res.status;
    err.code = data?.code || '';
    err.isStorageLimitExceeded = Boolean(data?.isStorageLimitExceeded || res.status === 413 || data?.code === 'STORAGE_LIMIT_EXCEEDED');
    if (err.isStorageLimitExceeded && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_storage_quota_exceeded', { detail: { message: err.message } }));
    }
    throw err;
  }
  return data as T;
}

export const SellerCenterAPI = {
  getBootstrap: (period: SellerPeriodId = '30d', start = '', end = '') => {
    const q = new URLSearchParams({ period, _t: String(Date.now()) });
    if (start) q.set('start', start);
    if (end) q.set('end', end);
    return sellerFetch<SellerBootstrapData & { success: boolean }>(`/api/seller/bootstrap?${q.toString()}`, 'GET');
  },

  saveProduct: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string; sku: string; quality_score: number; compare_at_price?: number; discount_pct?: number }>('/api/seller/products', 'POST', payload),

  bulkProducts: (action: string, ids: string[], extra?: { mode?: string; value?: number }) =>
    sellerFetch<{ success: boolean; affected: number }>('/api/seller/products/bulk', 'POST', { action, ids, ...extra }),

  saveShopCategory: (payload: { id?: string; name: string; description?: string; display_order?: number }) =>
    sellerFetch<{ success: boolean; category: { id: string; name: string; description?: string; display_order?: number } }>(
      '/api/seller/shop-categories',
      'POST',
      payload
    ),

  deleteShopCategory: (id: string) =>
    sellerFetch<{ success: boolean }>(`/api/seller/shop-categories/${encodeURIComponent(id)}`, 'DELETE'),

  orderAction: (orderId: string, payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; status: string; tracking_number?: string; shipping_label_ref?: string; payment_status?: string; events?: any[] }>(
      `/api/seller/orders/${encodeURIComponent(orderId)}/action`,
      'POST',
      payload
    ),

  createManualOrder: (payload: {
    product_id: string;
    variant_id?: string;
    variant_label?: string;
    quantity: number;
    unit_price?: number;
    buyer_name?: string;
    buyer_phone?: string;
    shipping_city?: string;
    shipping_address?: string;
    payment_method?: string;
    shipping_fee?: number;
    status?: 'delivered' | 'confirmed';
    note?: string;
  }) =>
    sellerFetch<{ success: boolean; order: any }>('/api/seller/orders/manual', 'POST', payload),

  adjustStock: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; next_stock: number; movement_id: string }>('/api/seller/inventory/adjust', 'POST', payload),

  adjustVariantStock: (payload: {
    product_id: string;
    variant_id: string;
    stock?: number;
    price?: number;
    sync_total_stock?: boolean;
    reason?: string;
  }) =>
    sellerFetch<{ success: boolean; variant: any; total_stock: number }>('/api/seller/inventory/variant-adjust', 'POST', payload),

  getAdsDashboard: () =>
    sellerFetch<{
      success: boolean;
      config: {
        welcome_ad_credit_fcfa: number;
        default_cpc_fcfa: number;
        default_cpm_fcfa: number;
        min_daily_budget_fcfa: number;
        max_daily_budget_fcfa: number;
        moderation_mode: string;
        auto_approve_verified_shops: number;
      };
      currencies: Record<string, { code: string; symbol: string; name: string; rateFromXof: number; decimals: number }>;
      wallet: {
        user_id: string;
        card_bin: string;
        card_number_last4: string;
        gift_balance_fcfa: number;
        paid_balance_fcfa: number;
        available_balance_fcfa: number;
        reserved_balance_fcfa: number;
        total_card_value_fcfa: number;
        total_gifted_fcfa: number;
        total_recharged_fcfa: number;
        total_spent_fcfa: number;
        welcome_credit_granted: boolean;
        welcome_credit_granted_at: string;
        preferred_currency: string;
        is_free_ads_enabled?: boolean;
        active_allocations: Array<{
          id: string;
          name: string;
          ad_format: string;
          billing_model: string;
          approval_status: string;
          status: string;
          total_budget: number;
          spent: number;
          remaining_budget_fcfa: number;
          end_date: string;
        }>;
      };
      campaigns: any[];
      ledger: Array<{
        id: string;
        entry_type: string;
        amount_fcfa: number;
        balance_type: string;
        campaign_id: string;
        payment_reference: string;
        note: string;
        created_at: string;
      }>;
      plans: Array<{
        id: string;
        app_key: string;
        name: string;
        badge: string;
        description: string;
        price: number;
        primary_currency: string;
        duration_days: number;
        billing_mode: string;
        features: Array<{ text: string; enabled?: boolean }>;
        ad_format: string;
        ad_billing_model: string;
        target_impressions: number;
      }>;
      dailyStats: Array<{
        day: string;
        impressions: number;
        clicks: number;
        add_to_cart: number;
        cliptok_leads: number;
        orders: number;
        revenue: number;
        spent: number;
      }>;
    }>(`/api/seller/ads/dashboard?_t=${Date.now()}`, 'GET'),

  setAdCardCurrency: (currency: string) =>
    sellerFetch<{ success: boolean; preferred_currency: string }>('/api/seller/ads/currency', 'POST', { currency }),

  saveAdCampaign: (payload: Record<string, any>) =>
    sellerFetch<{
      success: boolean;
      id: string;
      payment_status?: string;
      approval_status?: string;
      requiresPayment?: boolean;
      totalBudgetFcfa?: number;
      walletBalanceFcfa?: number;
      amountDueFcfa?: number;
      useWalletBalance?: boolean;
      is_free_privileged_ad?: boolean;
    }>('/api/seller/ads', 'POST', payload),

  setAdStatus: (id: string, status: string) =>
    sellerFetch<{ success: boolean; id: string; status: string; refunded_fcfa?: number }>('/api/seller/ads/status', 'POST', { id, status }),

  deleteAdDraft: (id: string) =>
    sellerFetch<{ success: boolean; id: string }>('/api/seller/ads/delete-draft', 'POST', { id }),

  updateAdCampaignProducts: (payload: {
    id: string;
    creative_mode?: 'global' | 'per_product';
    exclude_product_id?: string;
    restore_product_id?: string;
    per_product_overrides?: Record<string, any>;
  }) =>
    sellerFetch<{
      success: boolean;
      id: string;
      creative_mode?: 'global' | 'per_product';
      target_ids: string[];
      excluded_ids: string[];
      per_product_overrides: Record<string, any>;
    }>('/api/seller/ads/update-products', 'POST', payload),

  savePromotion: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string; code?: string }>('/api/seller/promotions', 'POST', payload),

  togglePromotionStatus: (id: string, status: 'active' | 'paused') =>
    sellerFetch<{ success: boolean; id: string; status: string }>('/api/seller/promotions/status', 'POST', { id, status }),

  deletePromotion: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/promotions/delete', 'POST', { id }),

  savePayoutMethod: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string }>('/api/seller/wallet/payout-methods', 'POST', payload),

  setDefaultPayoutMethod: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/wallet/payout-methods/default', 'POST', { id }),

  deletePayoutMethod: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/wallet/payout-methods/delete', 'POST', { id }),

  addWalletEntry: (payload: { kind: 'expense' | 'manual_income'; amount: number; category: string; note?: string }) =>
    sellerFetch<{ success: boolean; id: string; reference: string }>('/api/seller/wallet/entry', 'POST', payload),

  deleteWalletEntry: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/wallet/entry/delete', 'POST', { id }),

  reviewAction: (reviewId: string, payload: { action: 'reply' | 'report' | 'verify'; reply?: string; reason?: string }) =>
    sellerFetch<{ success: boolean }>(`/api/seller/reviews/${encodeURIComponent(reviewId)}/action`, 'POST', payload),

  saveCustomerGroup: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string }>('/api/seller/crm/groups', 'POST', payload),

  deleteCustomerGroup: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/crm/groups/delete', 'POST', { id }),

  saveQuickReply: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string }>('/api/seller/crm/quick-replies', 'POST', payload),

  deleteQuickReply: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/crm/quick-replies/delete', 'POST', { id }),

  publishAnnouncement: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string }>('/api/seller/community/announcements', 'POST', payload),

  deleteAnnouncement: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/community/announcements/delete', 'POST', { id }),

  saveCollection: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string }>('/api/seller/collections', 'POST', payload),

  saveVideo: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string; video_url?: string; product_id?: string }>('/api/seller/media/videos', 'POST', payload),

  deleteVideo: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/media/videos/delete', 'POST', { id }),

  saveShopSettings: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean }>('/api/seller/settings/profile', 'POST', payload),

  getCollabWorkspaces: () =>
    sellerFetch<{
      success: boolean;
      actor: { id: string; name: string; email: string; phone: string };
      ownShop: CollabWorkspaceItem | null;
      collaborations: CollabWorkspaceItem[];
    }>('/api/seller/collab/workspaces', 'GET'),

  joinCollabShop: (payload: { shop_name: string; owner_email: string; owner_name: string; secret_code: string }) =>
    sellerFetch<{
      success: boolean;
      message: string;
      sessionToken: string;
      shop: CollabWorkspaceItem;
    }>('/api/seller/collab/join', 'POST', payload),

  checkCollabMenu: (menu_id: string, menu_label: string) =>
    sellerFetch<{ success: boolean; allowed: boolean; permissions: string[] }>('/api/seller/collab/check-menu', 'POST', {
      menu_id,
      menu_label,
    }),

  collabHeartbeat: () =>
    sellerFetch<{ success: boolean; isCollaborator: boolean; permissions: string[]; status: string }>(
      '/api/seller/collab/heartbeat',
      'POST',
      {}
    ),

  collabLogout: () => sellerFetch<{ success: boolean }>('/api/seller/collab/logout', 'POST', {}),

  lookupStudyCloudUser: (email: string) =>
    sellerFetch<{
      success: boolean;
      found: boolean;
      user: { id: string; name: string; email: string; phone: string; avatar_url: string };
    }>('/api/seller/settings/team/lookup-user', 'POST', { email }),

  saveTeamMember: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean; id: string; invite_code: string; live_phone?: string }>('/api/seller/settings/team', 'POST', payload),

  manageTeamCode: (id: string, action: 'regenerate' | 'delete') =>
    sellerFetch<{ success: boolean; invite_code: string }>('/api/seller/settings/team/code', 'POST', { id, action }),

  toggleTeamBlock: (id: string, reason = '') =>
    sellerFetch<{ success: boolean; status: string }>('/api/seller/settings/team/toggle-block', 'POST', { id, reason }),

  deleteTeamMember: (id: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/settings/team/delete', 'POST', { id }),

  getTeamMemberActivity: (memberId: string) =>
    sellerFetch<{
      success: boolean;
      member: any;
      summary: { totalSessions: number; daysActive: string[]; monthsActive: string[]; menusVisited: string[] };
      sessions: any[];
      activities: any[];
    }>(`/api/seller/settings/team/activity?memberId=${encodeURIComponent(memberId)}`, 'GET'),

  requestShopVerification: (note = '') =>
    sellerFetch<{ success: boolean; id: string; status: string }>('/api/seller/settings/verification-request', 'POST', { note }),

  markAdminMessageRead: (id?: string) =>
    sellerFetch<{ success: boolean }>('/api/seller/admin-messages/read', 'POST', id ? { id } : {}),

  saveMetaSettings: (payload: Record<string, any>) =>
    sellerFetch<{ success: boolean }>('/api/seller/settings/meta', 'POST', payload),

  // Assistant IA Vendeur (Conversations, Messages & Dossier Fichiers persistés en base)
  listAiConversations: () =>
    sellerFetch<{
      success: boolean;
      conversations: Array<{
        id: string;
        title: string;
        language: string;
        isPinned: boolean;
        lastMessagePreview: string;
        messageCount: number;
        createdAt: number;
        updatedAt: number;
      }>;
    }>('/api/seller/ai/conversations', 'GET'),

  saveAiConversation: (payload: { id?: string; title?: string; language?: string; isPinned?: boolean }) =>
    sellerFetch<{ success: boolean; conversation: any }>('/api/seller/ai/conversations', 'POST', payload),

  getAiConversation: (conversationId: string) =>
    sellerFetch<{
      success: boolean;
      conversation: any;
      messages: any[];
      files: any[];
    }>(`/api/seller/ai/conversations/${encodeURIComponent(conversationId)}`, 'GET'),

  deleteAiConversation: (conversationId: string) =>
    sellerFetch<{ success: boolean }>(`/api/seller/ai/conversations/${encodeURIComponent(conversationId)}`, 'DELETE'),

  saveAiMessages: (
    conversationId: string,
    payload: { conversationTitle?: string; language?: string; messages: any[] }
  ) =>
    sellerFetch<{ success: boolean; messageCount: number }>(
      `/api/seller/ai/conversations/${encodeURIComponent(conversationId)}/messages`,
      'POST',
      payload
    ),

  reactAiMessage: (messageId: string, reaction: 'like' | 'dislike' | null) =>
    sellerFetch<{ success: boolean }>(
      `/api/seller/ai/messages/${encodeURIComponent(messageId)}/reaction`,
      'POST',
      { reaction: reaction || '' }
    ),

  saveAiFile: (
    conversationId: string,
    payload: {
      id?: string;
      fileName: string;
      fileType: string;
      mimeType?: string;
      sizeBytes?: number;
      r2Key?: string;
      url?: string;
      previewDataUrl?: string;
      extractedText?: string;
      conversationTitle?: string;
      language?: string;
    }
  ) =>
    sellerFetch<{ success: boolean; file: any }>(
      `/api/seller/ai/conversations/${encodeURIComponent(conversationId)}/files`,
      'POST',
      payload
    ),

  deleteAiFile: (fileId: string) =>
    sellerFetch<{ success: boolean }>(`/api/seller/ai/files/${encodeURIComponent(fileId)}`, 'DELETE'),
};

// ============================================================================
// UPLOAD FICHIERS BOUTIQUE (IMAGES PRODUITS, VARIANTES, LOGOS, BANNIÈRES, VIDÉOS <= 60s, PIÈCES IA)
// ============================================================================
export async function uploadSellerFileToR2(
  file: File,
  folder: 'products' | 'videos' | 'branding' | 'proofs' | 'ai_files'
): Promise<{ url: string; key: string }> {
  const shopCtx = getActiveSellerShopContext();
  const ownerId =
    shopCtx.shopId ||
    resolveStoredUserId() ||
    (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) ||
    'seller';
  const cleanUser = ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'seller';
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const key = `marketplace/seller/${cleanUser}/${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const uploaded = await StudyCloudAPI.uploadFileToR2(file, key, file.type || undefined, file.size);
  if (uploaded?.url) {
    return { url: uploaded.url, key: uploaded.key || key };
  }
  throw new Error('Échec du téléversement du fichier');
}

export async function analyzeImageQuality(file: File): Promise<{
  width: number;
  height: number;
  qualityLabel: 'Excellente' | 'Correcte' | 'Faible';
  warning?: string;
  previewUrl: string;
}> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target?.result || '');
      const img = new Image();
      img.onload = () => {
        const minSide = Math.min(img.width, img.height);
        const qualityLabel = minSide >= 800 ? 'Excellente' : minSide >= 450 ? 'Correcte' : 'Faible';
        const warning =
          minSide < 450
            ? `Résolution faible (${img.width}×${img.height}px) — préférez au moins 800×800px.`
            : undefined;
        resolve({ width: img.width, height: img.height, qualityLabel, warning, previewUrl: dataUrl });
      };
      img.onerror = () => resolve({ width: 0, height: 0, qualityLabel: 'Correcte', previewUrl: dataUrl });
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export async function getVideoDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error('Impossible de lire la durée de cette vidéo. Utilisez un fichier MP4/WebM valide de 60 secondes maximum.'));
    }, 10000);
    v.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = v.duration;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(dur) || dur <= 0) {
        reject(new Error('Durée vidéo non lisible. Choisissez une vidéo MP4/WebM valide de 60 secondes maximum.'));
        return;
      }
      resolve(Math.ceil(dur));
    };
    v.onerror = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      reject(new Error('Format vidéo non pris en charge. Utilisez un fichier MP4 ou WebM (60 secondes max).'));
    };
    v.src = url;
  });
}

// ============================================================================
// CONVERTISSEUR D'UNITÉS AUTOMATIQUE (g <-> kg, mm <-> cm, cm <-> m, ml <-> L, W <-> kW)
// ============================================================================
export function convertMeasurementUnit(value: number, fromUnit: string, toUnit: string): number {
  if (!Number.isFinite(value)) return 0;
  const key = `${fromUnit}->${toUnit}`;
  switch (key) {
    case 'g->kg': return +(value / 1000).toFixed(4);
    case 'kg->g': return +(value * 1000).toFixed(2);
    case 'mm->cm': return +(value / 10).toFixed(3);
    case 'cm->mm': return +(value * 10).toFixed(2);
    case 'cm->m': return +(value / 100).toFixed(4);
    case 'm->cm': return +(value * 100).toFixed(2);
    case 'ml->L': return +(value / 1000).toFixed(4);
    case 'L->ml': return +(value * 1000).toFixed(2);
    case 'W->kW': return +(value / 1000).toFixed(4);
    case 'kW->W': return +(value * 1000).toFixed(1);
    default: return value;
  }
}

export function formatFcfa(amount: number): string {
  return `${Math.round(Number(amount || 0)).toLocaleString('fr-FR')} FCFA`;
}

// ============================================================================
// EXPORTS RÉELS : EXCEL (.xlsx), CSV & PDF (pdf-lib)
// ============================================================================
export function exportRowsToExcel(rows: Record<string, any>[], filename: string, sheetName = 'DKD_Export') {
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: 'Aucune donnée pour cette période' }]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportRowsToCsv(rows: Record<string, any>[], filename: string) {
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: 'Aucune donnée' }]);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

export async function parseSpreadsheetFile(file: File): Promise<Record<string, any>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet) as Record<string, any>[];
}

function sanitizePdfText(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
}

export async function generateSellerPdfDocument(params: {
  title: string;
  subtitle: string;
  shopName: string;
  reference: string;
  lines: { label: string; value: string }[];
  tableHeaders?: string[];
  tableRows?: string[][];
  footerNote?: string;
  filename: string;
}) {
  const pdfDoc = await PDFDocument.create();
  let page = pdfDoc.addPage([595, 842]);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Header band DKD Graphite + Orange accent
  page.drawRectangle({ x: 0, y: 760, width: 595, height: 82, color: rgb(0.06, 0.08, 0.12) });
  page.drawRectangle({ x: 0, y: 756, width: 595, height: 4, color: rgb(0.97, 0.45, 0.09) });

  page.drawText(sanitizePdfText(params.title.toUpperCase()), {
    x: 40,
    y: 806,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(sanitizePdfText(`${params.shopName}  |  Ref: ${params.reference}`), {
    x: 40,
    y: 782,
    size: 10,
    font: fontReg,
    color: rgb(0.85, 0.88, 0.92),
  });
  page.drawText(sanitizePdfText(params.subtitle), {
    x: 40,
    y: 768,
    size: 9,
    font: fontReg,
    color: rgb(0.97, 0.55, 0.2),
  });

  let y = 728;
  for (const item of params.lines) {
    if (y < 70) {
      page = pdfDoc.addPage([595, 842]);
      y = 790;
    }
    page.drawText(sanitizePdfText(`${item.label} :`), {
      x: 40,
      y,
      size: 10,
      font: fontBold,
      color: rgb(0.2, 0.24, 0.3),
    });
    page.drawText(sanitizePdfText(item.value), {
      x: 210,
      y,
      size: 10,
      font: fontReg,
      color: rgb(0.1, 0.12, 0.16),
    });
    y -= 18;
  }

  if (params.tableHeaders && params.tableRows) {
    y -= 12;
    const colW = Math.floor(515 / Math.max(1, params.tableHeaders.length));
    page.drawRectangle({ x: 40, y: y - 4, width: 515, height: 22, color: rgb(0.94, 0.95, 0.97) });
    params.tableHeaders.forEach((h, idx) => {
      page.drawText(sanitizePdfText(h).slice(0, 22), {
        x: 46 + idx * colW,
        y: y + 3,
        size: 9,
        font: fontBold,
        color: rgb(0.12, 0.14, 0.2),
      });
    });
    y -= 24;

    for (const row of params.tableRows) {
      if (y < 70) {
        page = pdfDoc.addPage([595, 842]);
        y = 790;
      }
      row.forEach((cell, idx) => {
        page.drawText(sanitizePdfText(cell).slice(0, 26), {
          x: 46 + idx * colW,
          y,
          size: 8.5,
          font: fontReg,
          color: rgb(0.18, 0.2, 0.25),
        });
      });
      page.drawLine({
        start: { x: 40, y: y - 5 },
        end: { x: 555, y: y - 5 },
        thickness: 0.4,
        color: rgb(0.86, 0.88, 0.9),
      });
      y -= 18;
    }
  }

  page.drawText(
    sanitizePdfText(params.footerNote || `Genere via DKD Seller Center le ${new Date().toLocaleDateString('fr-FR')}`),
    { x: 40, y: 32, size: 8, font: fontReg, color: rgb(0.45, 0.48, 0.55) }
  );

  const bytes = await pdfDoc.save();
  const blob = new Blob([bytes as any], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function formatPaymentStatusLabel(status?: string, method?: string): string {
  const s = String(status || '').toLowerCase();
  if (s === 'paid') return 'Paye';
  if (s === 'refunded') return 'Rembourse';
  if (s === 'cod' || String(method || '').toLowerCase().includes('livraison')) return 'A payer a la livraison';
  return 'En attente de paiement';
}

export async function generateOrderPdf(
  order: SellerOrder,
  docKind: 'invoice' | 'purchase_order' | 'receipt' | 'shipping_label',
  shopName: string,
  shopMeta?: {
    phone?: string;
    city?: string;
    address?: string;
    paymentAccounts?: Array<{ provider: string; account_label: string; account_number: string; is_default?: number }>;
  }
) {
  const titles: Record<typeof docKind, string> = {
    invoice: 'Facture de Vente',
    purchase_order: 'Bon de Commande',
    receipt: 'Recu de Paiement',
    shipping_label: "Etiquette d'Expedition",
  };
  const payLabel = formatPaymentStatusLabel(order.payment_status, order.payment_method);
  const shippingFee = Math.max(0, Number(order.shipping_fee || 0));
  const grandTotal = Number(order.total_amount || 0) + shippingFee;
  const shopLine = [shopName, shopMeta?.phone, shopMeta?.city || shopMeta?.address].filter(Boolean).join(' • ');
  const addrText = [order.shipping_address, order.shipping_city, order.shipping_country].filter(Boolean).join(', ') || 'A confirmer';
  const carrierText = order.carrier
    ? `${order.carrier}${order.courier_phone ? ` (Tel: ${order.courier_phone})` : ''}${order.tracking_number ? ` — Ref: ${order.tracking_number}` : ''}`
    : order.tracking_number
    ? `Ref: ${order.tracking_number}`
    : 'A attribuer';
  const paymentAccountsText =
    Array.isArray(shopMeta?.paymentAccounts) && shopMeta!.paymentAccounts.length > 0
      ? shopMeta!.paymentAccounts
          .slice(0, 3)
          .map((a) => `${a.provider}: ${a.account_number}${a.account_label ? ` (${a.account_label})` : ''}`)
          .join(' | ')
      : '';

  const lines =
    docKind === 'shipping_label'
      ? [
          { label: 'Expediteur (Boutique)', value: shopLine || shopName },
          { label: 'Destinataire', value: order.buyer_name || 'Client StudyMarket' },
          { label: 'Telephone client', value: order.buyer_phone || 'Non renseigne' },
          { label: 'Adresse de livraison', value: addrText },
          { label: 'Livreur / Transporteur', value: carrierText },
          { label: 'Paiement', value: `${order.payment_method || 'Paiement a la livraison'} (${payLabel})` },
          { label: 'Frais de livraison', value: shippingFee > 0 ? formatFcfa(shippingFee) : 'Gratuite / Inclus' },
          ...(order.note ? [{ label: 'Note client', value: order.note }] : []),
        ]
      : [
          { label: 'Boutique', value: shopLine || shopName },
          { label: 'Client', value: order.buyer_name || 'Client StudyMarket' },
          { label: 'Telephone client', value: order.buyer_phone || 'Non renseigne' },
          { label: 'Adresse de livraison', value: addrText },
          { label: 'Livreur / Suivi', value: carrierText },
          { label: 'Mode de paiement', value: `${order.payment_method || 'Paiement a la livraison'} (${payLabel})` },
          ...(paymentAccountsText && (docKind === 'invoice' || docKind === 'purchase_order')
            ? [{ label: 'Reglement boutique', value: paymentAccountsText }]
            : []),
          { label: 'Date commande', value: new Date(order.created_at).toLocaleString('fr-FR') },
        ];

  await generateSellerPdfDocument({
    title: titles[docKind],
    subtitle: `StudyMarket — Commande #${order.order_ref || order.id.slice(-6)}`,
    shopName,
    reference: order.order_ref || order.id,
    lines,
    tableHeaders: ['Produit', 'Variante', 'Qte', 'Sous-total', 'Total + Livr.'],
    tableRows: [
      [
        order.product_title,
        order.variant_label || 'Standard',
        String(order.quantity),
        formatFcfa(order.total_amount),
        formatFcfa(grandTotal),
      ],
    ],
    footerNote: `Commission DKD: ${order.commission_amount > 0 ? formatFcfa(order.commission_amount) : '0 FCFA (0%)'} | Net vendeur: ${formatFcfa(order.net_seller_amount)} | Frais livraison: ${formatFcfa(shippingFee)}`,
    filename: `${docKind}_${order.order_ref || order.id}.pdf`,
  });
}

export async function generateDigitalCatalogPdf(shopName: string, products: SellerProduct[]) {
  await generateSellerPdfDocument({
    title: 'Catalogue Digital Produits',
    subtitle: `${products.length} article(s) — Boutique officielle sur DKD-Market`,
    shopName,
    reference: `CAT-${new Date().toISOString().slice(0, 10)}`,
    lines: [
      { label: 'Boutique', value: shopName },
      { label: 'Articles actifs', value: String(products.filter((p) => p.status === 'published').length) },
      { label: 'Date edition', value: new Date().toLocaleDateString('fr-FR') },
    ],
    tableHeaders: ['Produit', 'SKU', 'Categorie', 'Prix', 'Stock'],
    tableRows: products.slice(0, 60).map((p) => [
      p.title,
      p.sku || '-',
      p.category || '-',
      p.promo_price && p.promo_price > 0 ? `${formatFcfa(p.promo_price)} (Promo)` : formatFcfa(p.price_num),
      `${p.stock_qty} u.`,
    ]),
    filename: `catalogue_${shopName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.pdf`,
  });
}

// ============================================================================
// VRAI QR CODE SCANNABLE ISO/IEC 18004 (SVG + PNG HAUTE RÉSOLUTION)
// ============================================================================
export async function generateRealQrSvg(text: string, width = 220): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#0b0d13', light: '#ffffff' },
  });
}

export async function generateRealQrPngDataUrl(text: string, width = 1000): Promise<string> {
  return QRCode.toDataURL(text, {
    width,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: '#0b0d13', light: '#ffffff' },
  });
}

// ============================================================================
// ASSISTANT IA VENDEUR (MODE MOYEN WORKERS AI + MODE PUISSANT OPENROUTER — CRÉDITS IA STRICTS)
// ============================================================================
export async function optimizeSellerProductWithAi(params: {
  mode: 'standard' | 'powerful';
  action: 'optimize' | 'translate_en';
  title: string;
  description: string;
  category: string;
  price?: string;
  activePowerModelId?: string;
}): Promise<{
  title?: string;
  description?: string;
  tags?: string[];
  keywords?: string;
  creditsDeducted?: number;
  modelUsed?: string;
}> {
  const userId = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || 'default-user';
  const isEn = params.action === 'translate_en';
  const systemPrompt = isEn
    ? `You are a professional e-commerce copywriter for StudyMarket. Translate the product listing into clear, natural, persuasive English.
Respond EXCLUSIVELY with a strict JSON object inside \`\`\`json ... \`\`\` with keys: "title" (max 90 chars), "description" (detailed, structured with clear benefits, 150-450 chars), "tags" (array of 4-6 short lowercase tags), "keywords" (comma-separated string).`
    : `Tu es un expert en rédaction de fiches produits e-commerce sur StudyMarket. Optimise le titre, la description, les tags et mots-clés de ce produit en français clair, vendeur, honnête et structuré (sans inventer de fausses caractéristiques).
Réponds EXCLUSIVEMENT avec un objet JSON strict entouré de \`\`\`json ... \`\`\` contenant : "title" (max 90 car., clair et descriptif), "description" (150 à 500 car., structurée avec puces courtes), "tags" (tableau de 4 à 6 mots-clés courts), "keywords" (chaîne séparée par des virgules).`;

  const userPrompt = `Catégorie : ${params.category || 'Général'}
Prix : ${params.price || 'Non précisé'}
Titre actuel : ${params.title}
Description actuelle : ${params.description || '(vide)'}`;

  const res = await sendChatMessageToAi({
    userId,
    prompt: userPrompt,
    message: userPrompt,
    delmasMode: params.mode,
    assistantContext: 'seller_center',
    model:
      params.mode === 'powerful'
        ? params.activePowerModelId || 'google/gemini-4-neon'
        : '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    selectedModel:
      params.mode === 'powerful'
        ? params.activePowerModelId || 'google/gemini-4-neon'
        : '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    skipChatHistory: true,
    useAgentToolLoop: false,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  });

  const raw = String(res?.response || (res as any)?.chat_response || '').trim();
  const blockMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = blockMatch ? blockMatch[1] : (raw.match(/\{[\s\S]*\}/)?.[0] || '');
  let parsed: any = null;
  try {
    if (candidate) parsed = JSON.parse(candidate);
  } catch {}

  if (!parsed || typeof parsed !== 'object') {
    throw new Error("L'IA n'a pas pu structurer la fiche. Réessayez dans un instant.");
  }

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 120) : undefined,
    description: typeof parsed.description === 'string' && parsed.description.trim() ? parsed.description.trim() : undefined,
    tags: Array.isArray(parsed.tags) ? parsed.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 10) : undefined,
    keywords: typeof parsed.keywords === 'string' ? parsed.keywords.trim() : undefined,
    creditsDeducted: Number(res?.credits_deducted || res?.credits || 0),
    modelUsed: res?.model || undefined,
  };
}
