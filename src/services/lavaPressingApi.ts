/**
 * ============================================================================
 * LAVA PRESSING — CLIENT API TYPÉ (PROPRIÉTAIRE STUDYCLOUD / EMPLOYÉ / CLIENT)
 * ============================================================================
 */
import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';

const LP_STAFF_TOKEN_KEY = 'lp_staff_session_token';
const LP_CLIENT_TOKEN_KEY_PREFIX = 'lp_client_session_token_';

export function getLpStaffToken(): string {
  try {
    return localStorage.getItem(LP_STAFF_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setLpStaffToken(token: string | null): void {
  try {
    if (!token) localStorage.removeItem(LP_STAFF_TOKEN_KEY);
    else localStorage.setItem(LP_STAFF_TOKEN_KEY, token);
  } catch {}
}

export function getLpClientToken(slug: string): string {
  try {
    return localStorage.getItem(`${LP_CLIENT_TOKEN_KEY_PREFIX}${slug}`) || '';
  } catch {
    return '';
  }
}

export function setLpClientToken(slug: string, token: string | null): void {
  try {
    const key = `${LP_CLIENT_TOKEN_KEY_PREFIX}${slug}`;
    if (!token) localStorage.removeItem(key);
    else localStorage.setItem(key, token);
  } catch {}
}

async function lpFetch<T = any>(
  path: string,
  opts: {
    method?: string;
    body?: any;
    mode?: 'owner_or_staff' | 'client' | 'public';
    slug?: string;
    isFormData?: boolean;
  } = {}
): Promise<T> {
  const mode = opts.mode || 'owner_or_staff';
  const base = getWorkerApiUrl().replace(/\/+$/, '');
  const url = `${base}${path}`;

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
    } else if (mode === 'client' && opts.slug) {
      const clientTok = getLpClientToken(opts.slug);
      if (clientTok) headers['X-LP-Client-Token'] = clientTok;
    }

    return fetch(url, {
      method: opts.method || 'GET',
      headers,
      body: opts.body === undefined ? undefined : opts.isFormData ? opts.body : JSON.stringify(opts.body),
    });
  };

  let res = await doRequest();
  if (res.status === 401 && mode === 'owner_or_staff' && !getLpStaffToken()) {
    const refreshed = await refreshStudyCloudSession().catch(() => null);
    if (refreshed) {
      res = await doRequest(refreshed);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.error || `Erreur serveur (${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data as T;
}

export const lavaPressingApi = {
  // ---- TENANT / PARAMÈTRES / BRANDING ----
  getTenant: () => lpFetch('/api/pressing/tenant'),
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
  scanQrCode: (token: string) => lpFetch(`/api/pressing/qr/scan/${encodeURIComponent(token)}`),

  // ---- CATALOGUE VÊTEMENTS, SERVICES & TARIFS ----
  getCatalog: () => lpFetch('/api/pressing/catalog'),
  createCategory: (payload: { name: string; icon_key?: string }) =>
    lpFetch('/api/pressing/catalog/categories', { method: 'POST', body: payload }),
  createGarment: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/catalog/garments', { method: 'POST', body: payload }),
  updateGarment: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/catalog/garments/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  createService: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/catalog/services', { method: 'POST', body: payload }),
  updateService: (id: string, payload: Record<string, any>) =>
    lpFetch(`/api/pressing/catalog/services/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  setMatrixPrice: (garment_id: string, service_id: string, price_xof: number) =>
    lpFetch('/api/pressing/catalog/prices', { method: 'PUT', body: { garment_id, service_id, price_xof } }),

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
  listSuppliers: () => lpFetch('/api/pressing/suppliers'),
  createSupplier: (payload: Record<string, any>) => lpFetch('/api/pressing/suppliers', { method: 'POST', body: payload }),
  listStockMovements: () => lpFetch('/api/pressing/stock-movements'),
  recordStockMovement: (payload: Record<string, any>) =>
    lpFetch('/api/pressing/stock-movements', { method: 'POST', body: payload }),
  listShopSales: () => lpFetch('/api/pressing/shop-sales'),
  createShopSale: (payload: Record<string, any>) => lpFetch('/api/pressing/shop-sales', { method: 'POST', body: payload }),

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

  // ---- PORTAIL PUBLIC & ESPACE CLIENT (/pressing/:slug) ----
  getPublicPressing: (slug: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}`, { mode: 'public' }),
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
  loginStaff: (slug: string, identifier: string, password: string) =>
    lpFetch(`/api/pressing/public/${encodeURIComponent(slug)}/staff-login`, {
      method: 'POST',
      mode: 'public',
      body: { identifier, password },
    }),
  logoutSession: (mode: 'client' | 'owner_or_staff', slug?: string) =>
    lpFetch('/api/pressing/auth/logout', { method: 'POST', mode, slug }),

  // Espace client connecté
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
};
