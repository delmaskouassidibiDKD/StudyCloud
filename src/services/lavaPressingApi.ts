/**
 * ============================================================================
 * LAVA PRESSING — CLIENT API TYPÉ (PROPRIÉTAIRE STUDYCLOUD / EMPLOYÉ / CLIENT)
 * ============================================================================
 */
import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';

export const PRESSING_PUBLIC_ORIGIN = 'https://pressing.dkd-technologies.com';
export const STUDYCLOUD_PUBLIC_ORIGIN = 'https://studycloud.dkd-technologies.com';

export function isPressingHost(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return /^pressing\.dkd-technologies\.com$/i.test(window.location.hostname || '');
  } catch {
    return false;
  }
}

export function getPressingPortalBaseUrl(): string {
  if (typeof window === 'undefined') return PRESSING_PUBLIC_ORIGIN;
  try {
    const host = (window.location.hostname || '').toLowerCase();
    if (
      host === 'pressing.dkd-technologies.com' ||
      host === 'studycloud.dkd-technologies.com' ||
      host.endsWith('.dkd-technologies.com')
    ) {
      return PRESSING_PUBLIC_ORIGIN;
    }
    const origin = (window.location.origin || '').replace(/\/+$/, '');
    if (origin && !origin.includes('api-worker.')) {
      return `${origin}/lava-pressing`;
    }
  } catch {}
  return PRESSING_PUBLIC_ORIGIN;
}

export function buildPressingPortalUrl(slug?: string): string {
  const cleanSlug = String(slug || '').trim().replace(/^\/+/, '');
  const base = getPressingPortalBaseUrl().replace(/\/+$/, '');
  return cleanSlug ? `${base}/${encodeURIComponent(cleanSlug)}` : base;
}

const LP_STAFF_TOKEN_KEY = 'lp_staff_session_token';
const LP_STAFF_TOKEN_KEY_PREFIX = 'lp_staff_session_token_';
const LP_CLIENT_UNIVERSAL_TOKEN_KEY = 'lp_client_universal_token';
const LP_CLIENT_TOKEN_KEY_PREFIX = 'lp_client_session_token_';

let activeLpStaffSlug: string | null = null;

export function setActiveLpStaffSlug(slug?: string | null): void {
  activeLpStaffSlug = slug ? String(slug).trim() : null;
}

export function getLpStaffToken(slug?: string): string {
  try {
    if (slug) {
      return localStorage.getItem(`${LP_STAFF_TOKEN_KEY_PREFIX}${slug}`) || '';
    }
    if (activeLpStaffSlug) {
      return localStorage.getItem(`${LP_STAFF_TOKEN_KEY_PREFIX}${activeLpStaffSlug}`) || '';
    }
    return '';
  } catch {
    return '';
  }
}

export function setLpStaffToken(tokenOrSlug: string | null, maybeToken?: string | null): void {
  try {
    if (maybeToken !== undefined) {
      const cleanSlug = String(tokenOrSlug || '').trim();
      if (!cleanSlug) return;
      const key = `${LP_STAFF_TOKEN_KEY_PREFIX}${cleanSlug}`;
      if (maybeToken) localStorage.setItem(key, maybeToken);
      else localStorage.removeItem(key);
      return;
    }
    if (tokenOrSlug) {
      if (activeLpStaffSlug) {
        localStorage.setItem(`${LP_STAFF_TOKEN_KEY_PREFIX}${activeLpStaffSlug}`, tokenOrSlug);
      } else {
        localStorage.setItem(LP_STAFF_TOKEN_KEY, tokenOrSlug);
      }
    } else {
      if (activeLpStaffSlug) {
        localStorage.removeItem(`${LP_STAFF_TOKEN_KEY_PREFIX}${activeLpStaffSlug}`);
      }
      localStorage.removeItem(LP_STAFF_TOKEN_KEY);
    }
  } catch {}
}

export function getLpClientToken(slug?: string): string {
  try {
    const universal = localStorage.getItem(LP_CLIENT_UNIVERSAL_TOKEN_KEY) || '';
    if (universal) return universal;
    if (slug) {
      const scoped = localStorage.getItem(`${LP_CLIENT_TOKEN_KEY_PREFIX}${slug}`) || '';
      if (scoped) {
        localStorage.setItem(LP_CLIENT_UNIVERSAL_TOKEN_KEY, scoped);
        return scoped;
      }
    }
    return '';
  } catch {
    return '';
  }
}

export function setLpUniversalClientToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(LP_CLIENT_UNIVERSAL_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(LP_CLIENT_UNIVERSAL_TOKEN_KEY);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith(LP_CLIENT_TOKEN_KEY_PREFIX)) {
          localStorage.removeItem(key);
        }
      }
    }
  } catch {}
}

export function setLpClientToken(slug: string, token: string | null): void {
  try {
    const key = `${LP_CLIENT_TOKEN_KEY_PREFIX}${slug}`;
    if (!token) localStorage.removeItem(key);
    else {
      localStorage.setItem(key, token);
      localStorage.setItem(LP_CLIENT_UNIVERSAL_TOKEN_KEY, token);
    }
  } catch {}
}

function notifyConnectionState(offline: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('lp-connection-state', { detail: { offline } }));
  } catch {}
}

export function sanitizeLpUserError(rawMessage?: string, status?: number): string {
  const msg = String(rawMessage || '').trim();
  const lower = msg.toLowerCase();
  if (
    !msg ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network request failed') ||
    lower.includes('err_internet') ||
    lower.includes('abort')
  ) {
    return 'Connexion momentanément indisponible. Vérifiez votre connexion internet et réessayez.';
  }
  if ((status && status >= 500) || /\b(d1|r2|sqlite|sql|cloudflare|worker|stack|syntaxerror|json|typeerror)\b/i.test(msg)) {
    return 'Le service est momentanément indisponible. Veuillez réessayer dans quelques instants.';
  }
  return msg.replace(/\s*\(\d{3}\)\s*/g, '').trim();
}

async function lpFetch<T = any>(
  path: string,
  opts: {
    method?: string;
    body?: any;
    mode?: 'owner_or_staff' | 'client' | 'public';
    slug?: string;
    isFormData?: boolean;
    includeClientToken?: boolean;
    includeCredentials?: boolean;
  } = {}
): Promise<T> {
  const mode = opts.mode || 'owner_or_staff';
  const base = getWorkerApiUrl().replace(/\/+$/, '');
  const url = `${base}${path}`;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyConnectionState(true);
    const offlineErr: any = new Error(
      'Connexion momentanément indisponible. Vérifiez votre connexion internet et réessayez.'
    );
    offlineErr.isOffline = true;
    throw offlineErr;
  }

  const doRequest = async (overrideToken?: string | null) => {
    const headers: Record<string, string> = {};
    if (!opts.isFormData) {
      headers['Content-Type'] = 'application/json';
    }

    if (mode === 'owner_or_staff') {
      const staffTok = getLpStaffToken();
      if (staffTok) {
        headers['X-LP-Staff-Token'] = staffTok;
      } else {
        const scTok = overrideToken ?? getUnifiedAuthToken();
        if (scTok) headers['Authorization'] = `Bearer ${scTok}`;
      }
    } else if (mode === 'client') {
      const clientTok = getLpClientToken(opts.slug);
      if (clientTok) headers['X-LP-Client-Token'] = clientTok;
      if (opts.slug) headers['X-LP-Pressing-Slug'] = opts.slug;
    } else if (opts.includeClientToken) {
      const clientTok = getLpClientToken(opts.slug);
      if (clientTok) headers['X-LP-Client-Token'] = clientTok;
    }

    try {
      return await fetch(url, {
        method: opts.method || 'GET',
        credentials: mode === 'owner_or_staff' || opts.includeCredentials ? 'include' : 'omit',
        headers,
        body: opts.body === undefined ? undefined : opts.isFormData ? opts.body : JSON.stringify(opts.body),
      });
    } catch {
      notifyConnectionState(true);
      const offlineErr: any = new Error(
        'Connexion momentanément indisponible. Vérifiez votre connexion internet et réessayez.'
      );
      offlineErr.isOffline = true;
      throw offlineErr;
    }
  };

  let res = await doRequest();
  if (res.status === 401 && mode === 'owner_or_staff' && !getLpStaffToken()) {
    const refreshed = await refreshStudyCloudSession().catch(() => null);
    if (refreshed) {
      res = await doRequest(refreshed);
    }
  }

  notifyConnectionState(false);

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const cleanMsg = sanitizeLpUserError(data?.error, res.status);
    const err: any = new Error(cleanMsg);
    err.status = res.status;
    err.code = data?.code;
    err.payload = data;
    if (res.status >= 502 && res.status <= 504) {
      err.isOffline = true;
    }
    throw err;
  }
  return data as T;
}

export const lavaPressingApi = {
  // ---- TENANT / PARAMÈTRES / BRANDING ----
  getTenant: () => lpFetch('/api/pressing/tenant'),
  createOwnerPreviewClientSession: () =>
    lpFetch('/api/pressing/tenant/preview-client-session', { method: 'POST', mode: 'owner_or_staff' }),
  updateTenant: (payload: Record<string, any>) => lpFetch('/api/pressing/tenant', { method: 'PUT', body: payload }),
  uploadMedia: (file: File, slot: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('slot', slot);
    return lpFetch('/api/pressing/tenant/media', { method: 'POST', body: fd, isFormData: true });
  },

  // ---- TABLEAU DE BORD & RECHERCHE ----
  getDashboard: (period = '30d', from?: string, to?: string) => {
    const p = new URLSearchParams({ period });
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    return lpFetch(`/api/pressing/dashboard?${p.toString()}`);
  },
  globalSearch: (q: string) => lpFetch(`/api/pressing/search?q=${encodeURIComponent(q)}`),
  getActivityLogs: (limit = 80) => lpFetch(`/api/pressing/activity-logs?limit=${limit}`),

  // ---- CLIENTS & QR CODES & LIENS D'ACTIVATION ----
  listCustomers: (params?: { q?: string; status?: string; debt_only?: boolean }) => {
    const p = new URLSearchParams();
    if (params?.q) p.set('q', params.q);
    if (params?.status) p.set('status', params.status);
    if (params?.debt_only) p.set('debt_only', '1');
    const qs = p.toString();
    return lpFetch(`/api/pressing/customers${qs ? '?' + qs : ''}`);
  },
  createCustomer: (payload: Record<string, any>) => lpFetch('/api/pressing/customers', { method: 'POST', body: payload }),
  getCustomerDetail: (id: string) => lpFetch(`/api/pressing/customers/${encodeURIComponent(id)}`),
  updateCustomer: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/customers/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  createActivationLink: (id: string) =>
    lpFetch(`/api/pressing/customers/${encodeURIComponent(id)}/activation-link`, { method: 'POST' }),
  regenerateCustomerQr: (id: string) =>
    lpFetch(`/api/pressing/customers/${encodeURIComponent(id)}/qr/regenerate`, { method: 'POST' }),
  setCustomerStatus: (id: string, status: 'active' | 'inactive') =>
    lpFetch(`/api/pressing/customers/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { status } }),
  scanQrCode: (code: string) => lpFetch('/api/pressing/qr/scan', { method: 'POST', body: { code } }),
  clientScanPressingQr: (code: string) =>
    lpFetch('/api/pressing/client/qr/scan', { method: 'POST', mode: 'client', body: { code } }),

  // ---- CATALOGUE VÊTEMENTS, SERVICES & TARIFS ----
  getCatalog: () => lpFetch('/api/pressing/catalog'),
  loadCatalogDefaults: () => lpFetch('/api/pressing/catalog/load-defaults', { method: 'POST' }),
  createCategory: (payload: { name: string; icon_key?: string }) =>
    lpFetch('/api/pressing/catalog/categories', { method: 'POST', body: payload }),
  updateCategory: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/catalog/categories/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteCategory: (id: string) =>
    lpFetch(`/api/pressing/catalog/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createGarment: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/catalog/garments', { method: 'POST', body: payload }),
  updateGarment: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/catalog/garments/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteGarment: (id: string) =>
    lpFetch(`/api/pressing/catalog/garments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createService: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/catalog/services', { method: 'POST', body: payload }),
  updateService: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/catalog/services/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteService: (id: string) =>
    lpFetch(`/api/pressing/catalog/services/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setMatrixPrice: (garment_id: string, service_id: string, price_xof: number | null) =>
    lpFetch('/api/pressing/catalog/prices', { method: 'PUT', body: { garment_id, service_id, price_xof } }),
  setMatrixPricesBulk: (entries: Array<{ garment_id: string; service_id: string; price_xof: number | null }>) =>
    lpFetch('/api/pressing/catalog/prices/bulk', { method: 'PUT', body: { entries } }),

  // ---- COMMANDES, TRAITEMENT, QUALITÉ & RETRAITS ----
  listOrders: (params?: { status?: string; payment_status?: string; q?: string; delayed?: boolean }) => {
    const p = new URLSearchParams();
    if (params?.status) p.set('status', params.status);
    if (params?.payment_status) p.set('payment_status', params.payment_status);
    if (params?.q) p.set('q', params.q);
    if (params?.delayed) p.set('delayed', '1');
    const qs = p.toString();
    return lpFetch(`/api/pressing/orders${qs ? '?' + qs : ''}`);
  },
  createOrder: (payload: Record<string, any>) => lpFetch('/api/pressing/orders', { method: 'POST', body: payload }),
  getOrderDetail: (id: string) => lpFetch(`/api/pressing/orders/${encodeURIComponent(id)}`),
  updateOrder: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/orders/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  changeOrderStatus: (id: string, status: string, comment?: string) =>
    lpFetch(`/api/pressing/orders/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status, comment } }),
  submitQualityCheck: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/orders/${encodeURIComponent(id)}/quality-check`, { method: 'POST', body: payload }),
  confirmPickup: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/orders/${encodeURIComponent(id)}/pickup`, { method: 'POST', body: payload }),
  cancelOrder: (id: string, reason: string) =>
    lpFetch(`/api/pressing/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason } }),

  // ---- PAIEMENTS, DETTES, REMBOURSEMENTS & CAISSE ----
  listPayments: () => lpFetch('/api/pressing/payments'),
  recordPayment: (payload: Record<string, any>) => lpFetch('/api/pressing/payments', { method: 'POST', body: payload }),
  listDebts: (filter = 'all') => lpFetch(`/api/pressing/debts?filter=${encodeURIComponent(filter)}`),
  listRefunds: () => lpFetch('/api/pressing/refunds'),
  recordRefund: (payload: Record<string, any>) => lpFetch('/api/pressing/refunds', { method: 'POST', body: payload }),
  listCashSessions: () => lpFetch('/api/pressing/cash-sessions'),
  openCashSession: (opening_float_xof: number) =>
    lpFetch('/api/pressing/cash-sessions', { method: 'POST', body: { opening_float_xof } }),
  addCashMovement: (sessionId: string, payload: { movement_type: 'in' | 'out'; amount_xof: number; reason: string }) =>
    lpFetch(`/api/pressing/cash-sessions/${encodeURIComponent(sessionId)}/movements`, { method: 'POST', body: payload }),
  closeCashSession: (sessionId: string, payload: { counted_cash_xof: number; discrepancy_note?: string }) =>
    lpFetch(`/api/pressing/cash-sessions/${encodeURIComponent(sessionId)}/close`, { method: 'POST', body: payload }),
  validateCashSession: (sessionId: string) =>
    lpFetch(`/api/pressing/cash-sessions/${encodeURIComponent(sessionId)}/validate`, { method: 'POST' }),

  // ---- BOUTIQUE POS, STOCKS & FOURNISSEURS ----
  listProducts: () => lpFetch('/api/pressing/products'),
  createProduct: (payload: Record<string, any>) => lpFetch('/api/pressing/products', { method: 'POST', body: payload }),
  updateProduct: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/products/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteProduct: (id: string) =>
    lpFetch(`/api/pressing/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listSuppliers: () => lpFetch('/api/pressing/suppliers'),
  createSupplier: (payload: Record<string, any>) => lpFetch('/api/pressing/suppliers', { method: 'POST', body: payload }),
  listStockMovements: () => lpFetch('/api/pressing/stock-movements'),
  recordStockMovement: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/stock-movements', { method: 'POST', body: payload }),
  listShopSales: () => lpFetch('/api/pressing/shop-sales'),
  createShopSale: (payload: Record<string, any>) => lpFetch('/api/pressing/shop-sales', { method: 'POST', body: payload }),
  updateShopSaleStatus: (id: string, order_status: string) =>
    lpFetch(`/api/pressing/shop-sales/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { order_status } }),

  // ---- DÉPENSES, RAPPORTS, LIVRAISONS, NOTIFICATIONS, EMPLOYÉS ----
  listExpenses: () => lpFetch('/api/pressing/expenses'),
  createExpense: (payload: Record<string, any>) => lpFetch('/api/pressing/expenses', { method: 'POST', body: payload }),
  deleteExpense: (id: string) => lpFetch(`/api/pressing/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getFinancialReport: (period = '30d', from?: string, to?: string) => {
    const p = new URLSearchParams({ period });
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    return lpFetch(`/api/pressing/reports?${p.toString()}`);
  },
  listDeliveries: () => lpFetch('/api/pressing/deliveries'),
  createDelivery: (payload: Record<string, any>) => lpFetch('/api/pressing/deliveries', { method: 'POST', body: payload }),
  updateDelivery: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/deliveries/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  listNotifications: () => lpFetch('/api/pressing/notifications'),
  sendNotification: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/notifications/send', { method: 'POST', body: payload }),
  listEmployees: () => lpFetch('/api/pressing/employees'),
  createEmployee: (payload: Record<string, any>) => lpFetch('/api/pressing/employees', { method: 'POST', body: payload }),
  updateEmployee: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/employees/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),

  // ---- ANNUAIRE PUBLIC, BOUTIQUE & PORTAIL CLIENT (pressing.dkd-technologies.com) ----
  getPublicDirectory: (params?: {
    q?: string;
    commune?: string;
    code?: string;
    service?: string;
    delivery?: boolean;
    boutique?: boolean;
  }) => {
    const p = new URLSearchParams();
    if (params?.q) p.set('q', params.q);
    if (params?.commune) p.set('commune', params.commune);
    if (params?.code) p.set('code', params.code);
    if (params?.service) p.set('service', params.service);
    if (params?.delivery) p.set('delivery', '1');
    if (params?.boutique) p.set('boutique', '1');
    const qs = p.toString();
    return lpFetch(`/api/pressing/public/directory${qs ? '?' + qs : ''}`, { mode: 'public' });
  },
  getPublicBoutique: (params?: {
    q?: string;
    category?: string;
    slug?: string;
    sort?: string;
    limit?: number;
  }) => {
    const p = new URLSearchParams();
    if (params?.q) p.set('q', params.q);
    if (params?.category) p.set('category', params.category);
    if (params?.slug) p.set('slug', params.slug);
    if (params?.sort) p.set('sort', params.sort);
    if (params?.limit) p.set('limit', String(params.limit));
    const qs = p.toString();
    return lpFetch(`/api/pressing/public/boutique${qs ? '?' + qs : ''}`, { mode: 'public' });
  },
  identifyClientGlobal: (identifier: string) =>
    lpFetch('/api/pressing/public/identify', {
      method: 'POST',
      mode: 'public',
      body: { identifier },
    }),
  loginClientGlobal: (identifier: string, password: string) =>
    lpFetch('/api/pressing/public/login', {
      method: 'POST',
      mode: 'public',
      body: { identifier, password },
    }),
  getPublicPressing: (slug: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}`, { mode: 'public' }),
  identifyClientAtPressing: (slug: string, identifier: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/identify`, {
      method: 'POST',
      mode: 'public',
      body: { identifier },
    }),
  activateClientByCode: (slug: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/activate-code`, {
      method: 'POST',
      mode: 'public',
      body: payload,
    }),
  inspectActivationToken: (slug: string, token: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/activate/${encodeURIComponent(token)}`, {
      mode: 'public',
    }),
  completeActivation: (slug: string, token: string, password: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/activate/${encodeURIComponent(token)}`, {
      method: 'POST',
      mode: 'public',
      body: { password },
    }),
  completeActivationWithSession: (slug: string, token: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/activate/${encodeURIComponent(token)}`, {
      method: 'POST',
      mode: 'public',
      slug,
      includeClientToken: true,
      body: { use_current_session: true },
    }),
  registerClientAutonomous: (slug: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/register`, {
      method: 'POST',
      mode: 'public',
      body: payload,
    }),
  loginClient: (slug: string, identifier: string, password: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/login`, {
      method: 'POST',
      mode: 'public',
      body: { identifier, password },
    }),
  exchangeOwnerPreviewToken: (slug: string, token: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/owner-preview-exchange`, {
      method: 'POST',
      mode: 'public',
      body: { token },
    }),
  loginStaff: (slug: string, identifier: string, password: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/staff-login`, {
      method: 'POST',
      mode: 'public',
      body: { identifier, password },
    }),
  logoutSession: (mode: 'client' | 'owner_or_staff', slug?: string) =>
    lpFetch('/api/pressing/auth/logout', { method: 'POST', mode, slug }),

  // ---- SSO STUDYCLOUD & HANDOFF ----
  studyCloudSso: (explicitToken?: string, slug?: string) => {
    const base = getWorkerApiUrl().replace(/\/+$/, '');
    const tok = explicitToken || getUnifiedAuthToken() || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (tok) headers['Authorization'] = `Bearer ${tok}`;
    return fetch(`${base}/api/pressing/auth/studycloud-sso`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(slug ? { slug } : {}),
    }).then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err: any = new Error(sanitizeLpUserError(data?.error || 'Connexion momentanément indisponible.', res.status));
        err.status = res.status;
        err.code = data?.code;
        throw err;
      }
      return data;
    });
  },
  createStudyCloudHandoff: (payload?: { slug?: string; activation_token?: string }) => {
    const base = getWorkerApiUrl().replace(/\/+$/, '');
    const tok = getUnifiedAuthToken() || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (tok) headers['Authorization'] = `Bearer ${tok}`;
    return fetch(`${base}/api/pressing/auth/studycloud-handoff`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload || {}),
    }).then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err: any = new Error(sanitizeLpUserError(data?.error || 'Connexion momentanément indisponible.', res.status));
        err.status = res.status;
        throw err;
      }
      return data;
    });
  },
  exchangeOwnerPreviewCookie: () =>
    lpFetch('/api/pressing/auth/owner-preview-cookie', {
      method: 'POST',
      mode: 'public',
      includeCredentials: true,
      body: {},
    }),
  exchangeStudyCloudHandoff: (token?: string) =>
    lpFetch('/api/pressing/auth/studycloud-handoff/exchange', {
      method: 'POST',
      mode: 'public',
      includeCredentials: true,
      body: token ? { token } : { check_cookie: true },
    }),

  // ---- ESPACE CLIENT UNIVERSEL & MULTI-PRESSINGS ----
  clientGetAccount: () => lpFetch('/api/pressing/client/account', { mode: 'client' }),
  clientUpdateGlobalAccount: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/account', { method: 'PUT', mode: 'client', body: payload }),
  clientGetCart: () => lpFetch('/api/pressing/client/cart', { mode: 'client' }),
  clientSaveCart: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/cart', { method: 'PUT', mode: 'client', body: payload }),
  clientGetPreferences: () => lpFetch('/api/pressing/client/preferences', { mode: 'client' }),
  clientSavePreferences: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/preferences', { method: 'PUT', mode: 'client', body: payload }),
  clientJoinPressing: (slug: string, payload?: Record<string, any>) =>
    lpFetch(`/api/pressing/client/pressings/${encodeURIComponent(slug)}/join`, {
      method: 'POST',
      mode: 'client',
      body: payload || {},
    }),
  clientGetMe: (slug: string) => lpFetch('/api/pressing/client/me', { mode: 'client', slug }),
  clientListOrders: (slug: string) => lpFetch('/api/pressing/client/orders', { mode: 'client', slug }),
  clientGetOrderDetail: (slug: string, orderId: string) =>
    lpFetch(`/api/pressing/client/orders/${encodeURIComponent(orderId)}`, { mode: 'client', slug }),
  clientGetPayments: (slug: string) => lpFetch('/api/pressing/client/payments', { mode: 'client', slug }),
  clientGetNotifications: (slug: string) => lpFetch('/api/pressing/client/notifications', { mode: 'client', slug }),
  clientMarkNotificationsRead: (slug: string) =>
    lpFetch('/api/pressing/client/notifications/read', { method: 'POST', mode: 'client', slug }),
  clientUpdateProfile: (slug: string, payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/profile', { method: 'PUT', mode: 'client', slug, body: payload }),
  clientChangePassword: (slug: string, current_password: string, new_password: string) =>
    lpFetch('/api/pressing/client/password', {
      method: 'POST',
      mode: 'client',
      slug,
      body: { current_password, new_password },
    }),
  clientSendSupport: (slug: string, subject: string, message: string) =>
    lpFetch('/api/pressing/client/support', {
      method: 'POST',
      mode: 'client',
      slug,
      body: { subject, message },
    }),
  clientListAllOrders: (params?: { status?: string; slug?: string }) => {
    const p = new URLSearchParams();
    if (params?.status) p.set('status', params.status);
    if (params?.slug) p.set('slug', params.slug);
    const qs = p.toString();
    return lpFetch(`/api/pressing/client/orders/all${qs ? '?' + qs : ''}`, { mode: 'client' });
  },
  clientCreateOrder: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/orders', { method: 'POST', mode: 'client', slug: payload.slug, body: payload }),
  clientCancelOrder: (slug: string, orderId: string, reason?: string) =>
    lpFetch(`/api/pressing/client/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      mode: 'client',
      slug,
      body: { reason: reason || '' },
    }),
  clientConfirmPriceRevision: (slug: string, orderId: string, action: string) =>
    lpFetch(`/api/pressing/client/orders/${encodeURIComponent(orderId)}/confirm-price`, {
      method: 'POST',
      mode: 'client',
      slug,
      body: { action },
    }),
  clientCreateShopOrder: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/shop-orders', { method: 'POST', mode: 'client', slug: payload.slug, body: payload }),
  clientListAllNotifications: () => lpFetch('/api/pressing/client/notifications/all', { mode: 'client' }),
  clientMarkAllNotificationsRead: () =>
    lpFetch('/api/pressing/client/notifications/read-all', { method: 'POST', mode: 'client' }),
  clientListAddresses: () => lpFetch('/api/pressing/client/addresses', { mode: 'client' }),
  clientCreateAddress: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/addresses', { method: 'POST', mode: 'client', body: payload }),
  clientUpdateAddress: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/client/addresses/${encodeURIComponent(id)}`, { method: 'PUT', mode: 'client', body: payload }),
  clientDeleteAddress: (id: string) =>
    lpFetch(`/api/pressing/client/addresses/${encodeURIComponent(id)}`, { method: 'DELETE', mode: 'client' }),
  clientListFavorites: () => lpFetch('/api/pressing/client/favorites', { mode: 'client' }),
  clientToggleFavorite: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/favorites/toggle', { method: 'POST', mode: 'client', body: payload }),
  clientGetMessages: (slug?: string) =>
    lpFetch(`/api/pressing/client/messages${slug ? '?slug=' + encodeURIComponent(slug) : ''}`, { mode: 'client' }),
  clientSendMessage: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/client/messages', { method: 'POST', mode: 'client', slug: payload.slug, body: payload }),
  clientMarkMessagesRead: (slug?: string) =>
    lpFetch('/api/pressing/client/messages/read', { method: 'POST', mode: 'client', body: { slug: slug || '' } }),

  // ---- MESSAGERIE PRO & RÉVISION DE TARIFS ----
  proListMessages: (customerId?: string) =>
    lpFetch(`/api/pressing/messages${customerId ? '?customer_id=' + encodeURIComponent(customerId) : ''}`),
  proSendMessage: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/messages', { method: 'POST', body: payload }),
  proMarkMessagesRead: (customerId?: string) =>
    lpFetch('/api/pressing/messages/read', { method: 'POST', body: { customer_id: customerId || '' } }),
  proReviseOrderPrice: (orderId: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/orders/${encodeURIComponent(orderId)}/revise-price`, { method: 'POST', body: payload }),
};

export async function openOwnerClientPortalPreview(portalUrl: string): Promise<void> {
  if (!portalUrl) return;
  let popup: Window | null = null;
  try {
    popup = window.open('about:blank', '_blank');
    if (popup && popup.document) {
      popup.document.title = 'Ouverture de votre site client...';
      popup.document.body.innerHTML =
        '<div style="font-family:system-ui,-apple-system,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F8FAFC;color:#0F172A;margin:0;padding:24px;"><div style="text-align:center;"><div style="font-weight:700;font-size:15px;">Ouverture de votre site client…</div><div style="font-size:12px;color:#64748B;margin-top:6px;">Connexion automatique au compte client propriétaire en cours.</div></div></div>';
    }
  } catch {
    popup = null;
  }

  const isPublicPressingDomain = /^https:\/\/pressing\.dkd-technologies\.com(\/|$)/i.test(portalUrl);
  const sep = portalUrl.includes('?') ? '&' : '?';
  let targetUrl = isPublicPressingDomain ? PRESSING_PUBLIC_ORIGIN : `${portalUrl}${sep}preview=owner`;

  try {
    const res = await lavaPressingApi.createOwnerPreviewClientSession();
    if (!isPublicPressingDomain && res?.token) {
      setLpUniversalClientToken(String(res.token));
    }
    if (!isPublicPressingDomain && res?.preview_handoff_token) {
      targetUrl = `${portalUrl}${sep}preview=owner&pt=${encodeURIComponent(String(res.preview_handoff_token))}`;
    }
  } catch {}

  if (popup && !popup.closed) {
    try {
      try {
        popup.opener = null;
      } catch {}
      popup.location.replace(targetUrl);
      return;
    } catch {}
  }

  if (!window.open(targetUrl, '_blank', 'noopener,noreferrer')) {
    window.location.href = targetUrl;
  }
}
