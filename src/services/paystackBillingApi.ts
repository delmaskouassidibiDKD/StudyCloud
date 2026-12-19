/**
 * StudyCloud — Client API Paiements Paystack, Configuration Passerelle & Accès Applications
 *
 * - Toutes les vérifications de prix et d'accès s'effectuent côté serveur (Cloudflare Worker + D1).
 * - Aucune clé secrète Paystack n'existe dans le frontend.
 * - Respecte strictement les interrupteurs administrateur (`paystackEnabled`, `manualReceiptEnabled`).
 */

import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';

export type ClientBillingMode = 'auto' | 'manual' | 'infinite';
export type PaymentProductType = 'storage' | 'ai' | 'app';

export interface PaymentGatewayConfig {
  provider: string;
  paystackEnabled: boolean;
  manualReceiptEnabled: boolean;
  defaultCurrency: string;
  callbackUrl: string;
  mode: 'test' | 'live' | 'unconfigured';
}

export interface MonetizedAppRecord {
  app_key: string;
  name: string;
  icon: string;
  description: string;
  is_paid: number;
  trial_days: number;
  grace_period_days: number;
  is_active: number;
  sort_order?: number;
}

export interface AppSubscriptionPlanRecord {
  id: string;
  app_key: string;
  name: string;
  badge?: string;
  description?: string;
  price: number;
  primary_currency: string;
  currencies_enabled: string | string[];
  currency_conversions: string | Record<string, number>;
  yearly_price?: number;
  yearly_discount_pct?: number;
  billing_mode: ClientBillingMode;
  duration_days: number;
  is_auto_billing: number;
  allow_auto?: number;
  allow_manual?: number;
  is_infinite?: number;
  features: string | Array<{ text: string; enabled?: boolean }>;
  is_active: number;
  sort_order?: number;
}

export interface UserAppEntitlementRecord {
  id: string;
  user_id: string;
  app_key: string;
  plan_id: string;
  plan_name: string;
  status: 'active' | 'trial' | 'grace' | 'expired' | 'revoked';
  access_type: string;
  starts_at: string;
  expires_at: string | null;
  grace_until: string | null;
  auto_renew: number;
  last_transaction_ref?: string;
}

export interface AppAccessResponse {
  success: boolean;
  allowed: boolean;
  isPaidApp: boolean;
  status: 'free' | 'active' | 'trial' | 'grace' | 'expired' | 'revoked' | 'none';
  reason?: string;
  app: MonetizedAppRecord | null;
  entitlement: UserAppEntitlementRecord | null;
  canStartTrial: boolean;
  daysRemaining: number | null;
  plans: AppSubscriptionPlanRecord[];
  paymentConfig: PaymentGatewayConfig;
}

export type MobileMoneyProvider = 'wave' | 'orange' | 'mtn';
export type SubscriptionRenewalMode = 'auto' | 'manual' | 'infinite';

export interface SubscriptionCountdown {
  isInfinite: boolean;
  expired: boolean;
  inGrace: boolean;
  daysRemaining: number | null;
  hoursRemaining: number | null;
  totalHoursRemaining: number | null;
  label: string;
}

export interface CardServicePermissions {
  autoStorage: boolean;
  autoAi: boolean;
  autoAiOnDepleted: boolean;
  autoApps: string[];
}

export interface MaskedPaymentMethodRecord {
  id: string;
  brand: string;
  cardBrand?: string;
  last4: string;
  expMonth: string;
  expYear: string;
  bank: string;
  channel: string;
  reusable: boolean;
  isDefault: boolean;
  label: string;
  autoStorage: boolean;
  autoAi: boolean;
  autoAiOnDepleted: boolean;
  autoApps: string[];
  createdAt?: string | null;
}

export interface ActiveSubscriptionRecord {
  id: string;
  user_id: string;
  product_type: PaymentProductType;
  app_key?: string;
  app_name?: string;
  plan_id: string;
  plan_name: string;
  status: string;
  is_infinite: number;
  plan_allows_auto: number;
  plan_allows_manual: number;
  renewal_mode: SubscriptionRenewalMode;
  user_confirmed_renewal?: number;
  payment_method_id?: string;
  last_channel?: string;
  last_network_label?: string;
  price_amount?: number;
  currency?: string;
  billing_cycle?: string;
  duration_days?: number;
  current_period_start?: string | null;
  current_period_end?: string | null;
  next_billing_at?: string | null;
  grace_until?: string | null;
  cancel_at_period_end?: number;
  data_retention_days?: number | null;
  data_purge_deadline_at?: string | null;
  excess_bytes_at_cancel?: number;
  data_purged_at?: string | null;
  cancel_reason?: string;
  countdown?: SubscriptionCountdown | null;
}

export interface RenewalUiConfig {
  renewalMode: SubscriptionRenewalMode;
  canChooseAutoOnSuccessScreen: boolean;
  defaultSelectedMode: SubscriptionRenewalMode;
  isInfinite: boolean;
  planAllowsAuto: boolean;
  planAllowsManual: boolean;
  hasReusableCard: boolean;
}

export type SuccessScreenRenewalVariant =
  | 'infinite'
  | 'interactive_auto_manual'
  | 'manual_can_link_card'
  | 'manual_only';

export interface ResolvedSuccessRenewalState {
  variant: SuccessScreenRenewalVariant;
  subscriptionId: string | null;
  initialMode: SubscriptionRenewalMode;
  canChooseAuto: boolean;
  isInfinite: boolean;
  planAllowsAuto: boolean;
  cardLabel: string;
  endsAtIso: string | null;
  durationDays: number;
}

export interface InitializePaystackPayload {
  productType: PaymentProductType;
  productId: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'infinite';
  currency?: string;
  preferAutoCard?: boolean;
  channelOnly?: 'card' | 'mobile_money';
  phone?: string;
  returnOrigin?: string;
  targetPaidMb?: number;
  downgradeRequestId?: string;
  adCampaignId?: string;
  customAmountFcfa?: number;
  useWalletBalance?: boolean;
}

export interface ChargeMobilePayload {
  productType: PaymentProductType;
  productId: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'infinite';
  provider: MobileMoneyProvider;
  phone: string;
  countryIso?: string;
  targetPaidMb?: number;
  downgradeRequestId?: string;
  adCampaignId?: string;
  customAmountFcfa?: number;
  useWalletBalance?: boolean;
}

export interface StorageMasterCardConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  stepValue: number;
  stepUnit: 'MB' | 'GB';
  stepMb: number;
  pricePerStep: number;
  pricePerStepFcfa: number;
  primaryCurrency: 'XOF' | 'USD' | 'EUR';
  durationDays: number;
  maxStorageMb: number;
  billingMode: 'manual' | 'auto';
  prorataEnabled: boolean;
  updatedAt?: string | null;
}

export interface StorageMasterUserState {
  welcomeMb: number;
  paidMb: number;
  bonusMb: number;
  totalAllowedMb: number;
  usedBytes: number;
  usedMb: number;
  usagePercent: number;
  hasActiveSubscription: boolean;
  isExpired: boolean;
  inGrace: boolean;
  isInfinite: boolean;
  subscriptionId: string | null;
  planId: string;
  planName: string;
  monthlyPriceFcfa: number;
  currency: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  graceUntil: string | null;
  durationDays: number;
  daysUsed: number;
  daysRemaining: number;
  remainingFraction: number;
  consumedCostFcfa: number;
  unusedCreditFcfa: number;
  renewalMode: 'manual' | 'auto' | 'infinite';
}

export interface StorageMasterStatusResponse {
  success: boolean;
  config: StorageMasterCardConfig;
  userState: StorageMasterUserState;
}

export interface ChargeMobileResponse {
  success: boolean;
  chargeStatus?: 'success' | 'send_otp' | 'open_url' | 'pay_offline' | 'checkout_inline' | 'failed';
  verified?: boolean;
  alreadyFulfilled?: boolean;
  reference?: string;
  accessCode?: string;
  provider?: MobileMoneyProvider;
  networkLabel?: string;
  amount?: number;
  currency?: string;
  displayText?: string;
  openUrl?: string;
  deliverySummary?: string;
  transaction?: VerifyPaystackResponse['transaction'];
  subscription?: ActiveSubscriptionRecord | null;
  paymentMethod?: MaskedPaymentMethodRecord | null;
  renewalUiConfig?: RenewalUiConfig | null;
  mode?: 'test' | 'live' | 'unconfigured';
  fallbackSuggested?: boolean;
  error?: string;
}

export interface InitializePaystackResponse {
  success: boolean;
  reference?: string;
  accessCode?: string;
  authorizationUrl?: string;
  amount?: number;
  amountMinor?: number;
  currency?: string;
  billingMode?: ClientBillingMode;
  durationDays?: number;
  mode?: 'test' | 'live' | 'unconfigured';
  error?: string;
}

export interface VerifyPaystackResponse {
  success: boolean;
  verified?: boolean;
  alreadyFulfilled?: boolean;
  status?: string;
  deliverySummary?: string;
  message?: string;
  error?: string;
  transaction?: {
    reference: string;
    product_type: PaymentProductType;
    product_id: string;
    product_name: string;
    app_key?: string;
    app_name?: string;
    billing_mode: ClientBillingMode;
    duration_days: number;
    expected_amount: number;
    paid_amount: number;
    currency: string;
    provider: string;
    channel?: string;
    network_label?: string;
    status: string;
    fulfilled_at?: string | null;
    granted_storage_mb?: number;
    granted_ai_credits?: number;
    entitlement_expires_at?: string | null;
  };
  subscription?: ActiveSubscriptionRecord | null;
  paymentMethod?: MaskedPaymentMethodRecord | null;
  renewalUiConfig?: RenewalUiConfig | null;
}

export interface PendingPaystackReturnContext {
  productType: PaymentProductType;
  productId: string;
  productName: string;
  appKey?: string;
  createdAt: number;
}

const PENDING_RETURN_CTX_KEY = 'studycloud_paystack_return_ctx_v1';
const PAYMENT_GATEWAY_CFG_STORAGE_KEY = 'sc_payment_gateway_cfg_v1';

export const DEFAULT_PAYMENT_GATEWAY_CONFIG: PaymentGatewayConfig = {
  provider: 'paystack',
  paystackEnabled: true,
  manualReceiptEnabled: false,
  defaultCurrency: 'XOF',
  callbackUrl: 'https://studycloud.dkd-technologies.com/?payment=paystack-return',
  mode: 'test',
};

export interface VerifyLivePricePayload {
  productType: PaymentProductType;
  productId: string;
  displayedAmountFcfa?: number;
  billingCycle?: string;
  targetPaidMb?: number;
  adCampaignId?: string;
  customAmountFcfa?: number;
  useWalletBalance?: boolean;
}

export interface VerifyLivePriceResponse {
  success: boolean;
  isActive?: boolean;
  unavailableReason?: string | null;
  liveAmountFcfa?: number;
  displayedAmountFcfa?: number;
  priceChanged?: boolean;
  liveProductName?: string;
  liveBillingMode?: ClientBillingMode;
  liveDurationDays?: number;
  paymentConfig?: PaymentGatewayConfig;
  error?: string;
}

export function readCachedPaymentGatewayConfig(): PaymentGatewayConfig {
  if (cachedConfig?.data) return cachedConfig.data;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PAYMENT_GATEWAY_CFG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            provider: String(parsed.provider || 'paystack'),
            paystackEnabled: parsed.paystackEnabled !== false,
            manualReceiptEnabled: parsed.manualReceiptEnabled === true,
            defaultCurrency: String(parsed.defaultCurrency || 'XOF').toUpperCase(),
            callbackUrl: String(parsed.callbackUrl || DEFAULT_PAYMENT_GATEWAY_CONFIG.callbackUrl),
            mode: parsed.mode || 'test',
          };
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_PAYMENT_GATEWAY_CONFIG;
}

// ============================================================================
// HELPERS PURS (TESTABLES UNITAIREMENT)
// ============================================================================

export function normalizeClientBillingMode(
  rawMode?: unknown,
  isAutoFallback?: unknown,
  pricingModelFallback?: unknown
): ClientBillingMode {
  const s = String(rawMode || '').trim().toLowerCase();
  if (s === 'auto' || s === 'automatic' || s === 'automatique') return 'auto';
  if (s === 'infinite' || s === 'infini' || s === 'lifetime' || s === 'illimite' || s === 'illimité') {
    return 'infinite';
  }
  if (s === 'manual' || s === 'manuel') return 'manual';
  if (Number(isAutoFallback) === 1 || isAutoFallback === true) return 'auto';
  const pm = String(pricingModelFallback || '').trim().toLowerCase();
  if (pm === 'one_time' || pm === 'pack' || pm === 'lifetime') return 'infinite';
  return 'manual';
}

export function formatDurationLabel(durationDays?: number | null): string {
  const d = Math.max(1, Math.round(Number(durationDays || 30)));
  if (d === 7) return '7 jours';
  if (d === 30) return '30 jours (1 mois)';
  if (d === 90) return '90 jours (Trimestre)';
  if (d === 180) return '180 jours (6 mois)';
  if (d === 365) return '365 jours (1 an)';
  return `${d} jour${d > 1 ? 's' : ''}`;
}

export function formatBillingDurationBadge(
  rawMode?: unknown,
  durationDays?: number | null,
  isAutoFallback?: unknown,
  pricingModelFallback?: unknown
): {
  mode: ClientBillingMode;
  label: string;
  shortLabel: string;
  tone: 'amber' | 'emerald' | 'sky';
} {
  const mode = normalizeClientBillingMode(rawMode, isAutoFallback, pricingModelFallback);
  if (mode === 'infinite') {
    return {
      mode,
      label: '♾️ Accès à vie (Infini)',
      shortLabel: '♾️ Infini',
      tone: 'amber',
    };
  }
  const safeDays = Math.max(1, Math.round(Number(durationDays || 30)));
  if (mode === 'auto') {
    return {
      mode,
      label: `⚡ Automatique · ${formatDurationLabel(safeDays)}`,
      shortLabel: `⚡ Auto · ${safeDays}j`,
      tone: 'emerald',
    };
  }
  return {
    mode,
    label: `🔄 Durée fixe · ${formatDurationLabel(safeDays)}`,
    shortLabel: `🔄 ${safeDays}j`,
    tone: 'sky',
  };
}

export function formatCurrencyAmount(amount: number, currency = 'XOF'): string {
  const cur = String(currency || 'XOF').toUpperCase();
  const safe = Number(amount) || 0;
  if (cur === 'XOF' || cur === 'FCFA') {
    return `${Math.round(safe).toLocaleString('fr-FR')} FCFA`;
  }
  if (cur === 'EUR') {
    return `${safe % 1 === 0 ? safe.toFixed(0) : safe.toFixed(2)} €`;
  }
  if (cur === 'USD') {
    return `$${safe % 1 === 0 ? safe.toFixed(0) : safe.toFixed(2)}`;
  }
  return `${safe.toLocaleString('fr-FR')} ${cur}`;
}

/**
 * Détermine si le bouton « Payer manuellement (envoyer un reçu) » doit être affiché.
 * Respecte strictement le bouton ON/OFF configuré par l'administrateur dans le Tableau de Bord.
 */
export function shouldShowManualReceiptButton(
  config: Pick<PaymentGatewayConfig, 'manualReceiptEnabled'> | null | undefined,
  hasManualFallback: boolean
): boolean {
  if (!hasManualFallback) return false;
  if (!config) return false;
  return config.manualReceiptEnabled === true;
}

/**
 * Extrait la référence Paystack depuis les paramètres d'URL lors du retour de paiement.
 */
export function extractPaystackReturnReference(search: string): string | null {
  try {
    const params = new URLSearchParams(search || '');
    const isPaystackReturn = params.get('payment') === 'paystack-return';
    const ref = (params.get('reference') || params.get('trxref') || '').trim();
    if (isPaystackReturn && ref) return ref;
    if (ref.startsWith('SC-PAY-')) return ref;
    return null;
  } catch {
    return null;
  }
}

export function savePendingPaystackReturnContext(ctx: PendingPaystackReturnContext): void {
  try {
    sessionStorage.setItem(PENDING_RETURN_CTX_KEY, JSON.stringify(ctx));
  } catch {
    // Ignore storage errors
  }
}

export function consumePendingPaystackReturnContext(): PendingPaystackReturnContext | null {
  try {
    const raw = sessionStorage.getItem(PENDING_RETURN_CTX_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_RETURN_CTX_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    // Ignorer si vieux de plus de 2 heures
    if (parsed.createdAt && Date.now() - Number(parsed.createdAt) > 2 * 3600 * 1000) {
      return null;
    }
    return parsed as PendingPaystackReturnContext;
  } catch {
    return null;
  }
}

// ============================================================================
// APPELS RÉSEAU AUTHENTIFIÉS VERS STUDYCLOUD-WORKER
// ============================================================================

function getAuthHeaders(tokenOverride?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = tokenOverride || getUnifiedAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function billingFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let res = await fetch(url, { credentials: 'include', ...init });
  if (res.status === 401) {
    const refreshedToken = await refreshStudyCloudSession(true);
    if (refreshedToken) {
      const nextHeaders = new Headers(init.headers || {});
      nextHeaders.set('Authorization', `Bearer ${refreshedToken}`);
      res = await fetch(url, { credentials: 'include', ...init, headers: nextHeaders });
    }
  }
  return res;
}

function getBaseApi(): string {
  return getWorkerApiUrl().replace(/\/+$/, '');
}

let cachedConfig: { data: PaymentGatewayConfig; fetchedAt: number } | null = null;

function persistPaymentGatewayConfig(cfg: PaymentGatewayConfig): void {
  cachedConfig = { data: cfg, fetchedAt: Date.now() };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PAYMENT_GATEWAY_CFG_STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // Ignore storage errors
  }
}

export async function getPaymentGatewayConfig(forceRefresh = false): Promise<PaymentGatewayConfig> {
  if (!forceRefresh && cachedConfig && Date.now() - cachedConfig.fetchedAt < 10_000) {
    return cachedConfig.data;
  }
  try {
    const resp = await billingFetch(`${getBaseApi()}/api/payments/config?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: getAuthHeaders(),
    });
    const json = await resp.json().catch(() => null);
    if (resp.ok && json?.success && json.config) {
      const cfg: PaymentGatewayConfig = {
        provider: String(json.config.provider || 'paystack'),
        paystackEnabled: Boolean(json.config.paystackEnabled),
        manualReceiptEnabled: Boolean(json.config.manualReceiptEnabled),
        defaultCurrency: String(json.config.defaultCurrency || 'XOF').toUpperCase(),
        callbackUrl: String(json.config.callbackUrl || DEFAULT_PAYMENT_GATEWAY_CONFIG.callbackUrl),
        mode: json.config.mode || 'test',
      };
      persistPaymentGatewayConfig(cfg);
      return cfg;
    }
  } catch (err) {
    console.warn('[PaystackBillingApi] Erreur chargement config passerelle:', err);
  }
  return readCachedPaymentGatewayConfig();
}

export async function verifyLiveProductPrice(
  payload: VerifyLivePricePayload
): Promise<VerifyLivePriceResponse> {
  try {
    const resp = await billingFetch(`${getBaseApi()}/api/payments/verify-price?_t=${Date.now()}`, {
      method: 'POST',
      cache: 'no-store',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await resp.json().catch(() => null);
    if (resp.ok && json?.success) {
      if (json.paymentConfig) {
        persistPaymentGatewayConfig({
          provider: String(json.paymentConfig.provider || 'paystack'),
          paystackEnabled: Boolean(json.paymentConfig.paystackEnabled),
          manualReceiptEnabled: Boolean(json.paymentConfig.manualReceiptEnabled),
          defaultCurrency: String(json.paymentConfig.defaultCurrency || 'XOF').toUpperCase(),
          callbackUrl: String(
            json.paymentConfig.callbackUrl || DEFAULT_PAYMENT_GATEWAY_CONFIG.callbackUrl
          ),
          mode: json.paymentConfig.mode || 'test',
        });
      }
      return json as VerifyLivePriceResponse;
    }
    return {
      success: false,
      error: json?.error || 'Impossible de vérifier le tarif en base de données.',
    };
  } catch (err: any) {
    console.warn('[PaystackBillingApi] Erreur vérification prix live:', err);
    return {
      success: false,
      error: err?.message || 'Erreur réseau lors de la vérification du prix.',
    };
  }
}

export async function getMonetizedApps(): Promise<Array<MonetizedAppRecord & { plans: AppSubscriptionPlanRecord[] }>> {
  const resp = await billingFetch(`${getBaseApi()}/api/monetized-apps?active_only=1&_t=${Date.now()}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    throw new Error(json?.error || 'Impossible de charger le catalogue des applications.');
  }
  return Array.isArray(json.apps) ? json.apps : [];
}

export async function checkAppAccess(appKey: string): Promise<AppAccessResponse> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/apps/access/${encodeURIComponent(appKey)}?_t=${Date.now()}`,
    {
      method: 'GET',
      headers: getAuthHeaders(),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    throw new Error(json?.error || "Impossible de vérifier l'accès à cette application.");
  }
  return json as AppAccessResponse;
}

export async function startAppFreeTrial(appKey: string): Promise<AppAccessResponse> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/apps/access/${encodeURIComponent(appKey)}/start-trial`,
    {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    throw new Error(json?.error || "Impossible d'activer l'essai gratuit.");
  }
  return json as AppAccessResponse;
}

export async function initializePaystackPayment(
  payload: InitializePaystackPayload
): Promise<InitializePaystackResponse> {
  const body = {
    ...payload,
    returnOrigin:
      payload.returnOrigin ||
      (typeof window !== 'undefined' ? window.location.origin : 'https://studycloud.dkd-technologies.com'),
  };
  const resp = await billingFetch(`${getBaseApi()}/api/payments/paystack/initialize`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return {
      success: false,
      error: json?.error || "Impossible d'initialiser le paiement Paystack.",
    };
  }
  return json as InitializePaystackResponse;
}

export async function verifyPaystackPayment(reference: string): Promise<VerifyPaystackResponse> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/payments/paystack/verify?reference=${encodeURIComponent(reference)}&_t=${Date.now()}`,
    {
      method: 'GET',
      headers: getAuthHeaders(),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!json) {
    return {
      success: false,
      verified: false,
      error: 'Réponse serveur invalide lors de la vérification du paiement.',
    };
  }
  return json as VerifyPaystackResponse;
}

export async function getMyPaymentTransactions(): Promise<any[]> {
  const resp = await billingFetch(`${getBaseApi()}/api/payments/my-transactions?_t=${Date.now()}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) return [];
  return Array.isArray(json.transactions) ? json.transactions : [];
}

export async function getStorageMasterCardStatus(): Promise<StorageMasterStatusResponse | null> {
  try {
    const resp = await billingFetch(`${getBaseApi()}/api/billing/storage-master-card/status?_t=${Date.now()}`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success || !json?.config || !json?.userState) return null;
    return json as StorageMasterStatusResponse;
  } catch (err) {
    console.warn('[PaystackBillingApi] Erreur chargement Carte Maîtresse Stockage:', err);
    return null;
  }
}

/**
 * Formate et valide côté client un numéro Mobile Money Côte d'Ivoire (+225 / 10 chiffres).
 */
export function normalizeClientCiPhone(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.startsWith('00225') && digits.length === 15) return digits.slice(5);
  if (digits.startsWith('225') && digits.length === 13) return digits.slice(3);
  return digits;
}

export async function chargeMobileMoneyWithPaystack(
  payload: ChargeMobilePayload
): Promise<ChargeMobileResponse> {
  const cleanPhone =
    !payload.countryIso || payload.countryIso.toUpperCase() === 'CI'
      ? normalizeClientCiPhone(payload.phone)
      : String(payload.phone || '').replace(/[^\d+]/g, '');
  const resp = await billingFetch(`${getBaseApi()}/api/payments/paystack/charge-mobile`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      ...payload,
      phone: cleanPhone,
    }),
  });
  const json = await resp.json().catch(() => null);
  if (!json) {
    return {
      success: false,
      error: 'Réponse serveur invalide lors du lancement Mobile Money.',
    };
  }
  return json as ChargeMobileResponse;
}

export async function submitPaystackMobileOtp(
  reference: string,
  otp: string
): Promise<ChargeMobileResponse> {
  const resp = await billingFetch(`${getBaseApi()}/api/payments/paystack/submit-otp`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ reference, otp: String(otp || '').trim() }),
  });
  const json = await resp.json().catch(() => null);
  if (!json) {
    return {
      success: false,
      error: 'Réponse serveur invalide lors de la vérification du code OTP.',
    };
  }
  return json as ChargeMobileResponse;
}

/**
 * Résout de manière pure et déterministe la carte d'état de renouvellement
 * à afficher sur l'écran vert de succès (`PaymentSuccessCelebration`).
 */
export function resolveSuccessScreenRenewalState(params: {
  subscription?: ActiveSubscriptionRecord | null;
  paymentMethod?: MaskedPaymentMethodRecord | null;
  renewalUiConfig?: RenewalUiConfig | null;
  billingMode?: ClientBillingMode;
  durationDays?: number;
  networkLabel?: string;
  entitlementExpiresAt?: string | null;
}): ResolvedSuccessRenewalState {
  const { subscription, paymentMethod, renewalUiConfig, billingMode, durationDays, networkLabel, entitlementExpiresAt } = params;

  const isInfinite = Boolean(
    renewalUiConfig?.isInfinite ||
      Number(subscription?.is_infinite) === 1 ||
      subscription?.renewal_mode === 'infinite' ||
      billingMode === 'infinite'
  );

  const planAllowsAuto = Boolean(
    !isInfinite &&
      (renewalUiConfig?.planAllowsAuto ??
        (subscription ? Number(subscription.plan_allows_auto) === 1 : billingMode === 'auto'))
  );

  const subscriptionId = subscription?.id ? String(subscription.id) : null;
  const endsAtIso =
    isInfinite
      ? null
      : subscription?.current_period_end ||
        subscription?.next_billing_at ||
        entitlementExpiresAt ||
        null;

  const resolvedDuration = isInfinite
    ? 0
    : Math.max(1, Math.round(Number(subscription?.duration_days || durationDays || 30)));

  const cardLabel = paymentMethod?.label
    ? paymentMethod.label
    : paymentMethod?.last4
    ? `${paymentMethod.brand || 'Carte'} •••• ${paymentMethod.last4}`
    : networkLabel && /visa|mastercard|card|carte/i.test(networkLabel)
    ? networkLabel
    : 'Visa / Mastercard';

  if (isInfinite) {
    return {
      variant: 'infinite',
      subscriptionId,
      initialMode: 'infinite',
      canChooseAuto: false,
      isInfinite: true,
      planAllowsAuto: false,
      cardLabel,
      endsAtIso: null,
      durationDays: 0,
    };
  }

  const canChooseAuto = Boolean(
    renewalUiConfig?.canChooseAutoOnSuccessScreen && subscriptionId && planAllowsAuto
  );

  if (canChooseAuto) {
    const initialMode: SubscriptionRenewalMode =
      renewalUiConfig?.defaultSelectedMode === 'manual' || subscription?.renewal_mode === 'manual'
        ? 'manual'
        : 'auto';
    return {
      variant: 'interactive_auto_manual',
      subscriptionId,
      initialMode,
      canChooseAuto: true,
      isInfinite: false,
      planAllowsAuto: true,
      cardLabel,
      endsAtIso,
      durationDays: resolvedDuration,
    };
  }

  if (planAllowsAuto) {
    return {
      variant: 'manual_can_link_card',
      subscriptionId,
      initialMode: 'manual',
      canChooseAuto: false,
      isInfinite: false,
      planAllowsAuto: true,
      cardLabel,
      endsAtIso,
      durationDays: resolvedDuration,
    };
  }

  return {
    variant: 'manual_only',
    subscriptionId,
    initialMode: 'manual',
    canChooseAuto: false,
    isInfinite: false,
    planAllowsAuto: false,
    cardLabel,
    endsAtIso,
    durationDays: resolvedDuration,
  };
}

export interface UpdateSubscriptionRenewalModeResponse {
  success: boolean;
  renewalMode?: SubscriptionRenewalMode;
  subscription?: ActiveSubscriptionRecord | null;
  paymentMethod?: MaskedPaymentMethodRecord | null;
  error?: string;
}

/**
 * Enregistre le choix de renouvellement de l'utilisateur (Automatique <-> Manuel)
 * directement depuis l'écran vert de succès ou le menu « Gérer mes abonnements ».
 */
export async function updateSubscriptionRenewalMode(
  subscriptionId: string,
  renewalMode: 'auto' | 'manual',
  paymentMethodId?: string
): Promise<UpdateSubscriptionRenewalModeResponse> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/renewal-mode`,
    {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        renewalMode,
        ...(paymentMethodId ? { paymentMethodId } : {}),
      }),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return {
      success: false,
      error: json?.error || 'Impossible de mettre à jour le mode de renouvellement.',
    };
  }
  return {
    success: true,
    renewalMode: (json.subscription?.renewal_mode || renewalMode) as SubscriptionRenewalMode,
    subscription: json.subscription || null,
    paymentMethod: json.paymentMethod || null,
  };
}

export interface MySubscriptionsResponse {
  success: boolean;
  subscriptions: ActiveSubscriptionRecord[];
  paymentMethods: MaskedPaymentMethodRecord[];
  recentEvents: Array<{
    id: string;
    subscription_id: string;
    event_type: string;
    actor: string;
    details_json?: string;
    created_at: string;
  }>;
  error?: string;
}

export interface StorageDowngradeRequestRecord {
  id: string;
  user_id: string;
  subscription_id?: string;
  current_paid_mb: number;
  target_paid_mb: number;
  current_monthly_price: number;
  target_monthly_price: number;
  consumed_prorata_amount: number;
  days_used: number;
  duration_days: number;
  currency: string;
  status: 'pending_payment' | 'completed' | 'superseded' | 'cancelled' | string;
  payment_reference?: string;
  admin_notes?: string;
  paid_at?: string | null;
  applied_at?: string | null;
  created_at?: string | null;
}

export interface PendingDowngradeBannerItem {
  id: string;
  currentPaidMb: number;
  targetPaidMb: number;
  currentMonthlyPrice: number;
  targetMonthlyPrice: number;
  consumedProrataAmount: number;
  daysUsed: number;
  durationDays: number;
  currency: string;
  createdAt: string | null;
}

export interface DataPurgeWarningRecord {
  subscriptionId: string;
  planName: string;
  excessBytes: number;
  retentionDays: number;
  purgeDeadlineAt: string;
  daysRemaining: number;
}

export interface CancellationRefundRecord {
  id: string;
  user_id: string;
  subscription_id: string;
  product_type: PaymentProductType;
  app_key?: string;
  app_name?: string;
  plan_name: string;
  cancel_scope: 'full_cancel' | 'revert_upgrade' | string;
  payment_reference?: string;
  payment_network_label?: string;
  payment_channel?: string;
  paid_amount: number;
  consumed_deduction_amount: number;
  gateway_fee_amount: number;
  gateway_fee_source?: string;
  net_refund_amount: number;
  currency: string;
  days_used: number;
  duration_days: number;
  credits_consumed?: number;
  credits_total?: number;
  restore_paid_mb?: number;
  restore_monthly_price?: number;
  restore_plan_name?: string;
  retention_days?: number;
  excess_bytes_preview?: number;
  status:
    | 'pending_confirmation'
    | 'refund_processing'
    | 'refunded'
    | 'manual_refund_required'
    | 'abandoned_by_user'
    | 'superseded'
    | string;
  admin_notes?: string;
  confirmed_at?: string | null;
  refunded_at?: string | null;
  abandoned_at?: string | null;
  created_at?: string | null;
}

export interface PendingCancellationRefundBannerItem {
  id: string;
  subscriptionId: string;
  productType: string;
  planName: string;
  cancelScope: string;
  paidAmount: number;
  consumedDeductionAmount: number;
  gatewayFeeAmount: number;
  netRefundAmount: number;
  restorePlanName: string;
  currency: string;
  createdAt: string | null;
}

export interface BillingStatusBannerResponse {
  success: boolean;
  fullAccountBlocked: boolean;
  readOnlyBlocked: boolean;
  blockedSubscriptions: Array<{
    id: string;
    productType: string;
    appKey: string;
    appName: string;
    planName: string;
    blockScope: 'service_only' | 'read_only' | 'full_account';
    blockedAt: string | null;
    priceAmount: number;
    currency: string;
  }>;
  graceSubscriptions: Array<{
    id: string;
    productType: string;
    appKey: string;
    appName: string;
    planName: string;
    status: string;
    graceUntil: string | null;
    currentPeriodEnd: string | null;
    blockScope: 'service_only' | 'read_only' | 'full_account';
    priceAmount: number;
    currency: string;
  }>;
  pendingDowngrades?: PendingDowngradeBannerItem[];
  dataPurgeWarnings?: DataPurgeWarningRecord[];
  pendingCancellationRefunds?: PendingCancellationRefundBannerItem[];
}

export async function getMyActiveSubscriptions(): Promise<MySubscriptionsResponse> {
  const resp = await billingFetch(`${getBaseApi()}/api/billing/my-subscriptions?_t=${Date.now()}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return {
      success: false,
      subscriptions: [],
      paymentMethods: [],
      recentEvents: [],
      error: json?.error || 'Impossible de charger vos abonnements.',
    };
  }
  return {
    success: true,
    subscriptions: Array.isArray(json.subscriptions) ? json.subscriptions : [],
    paymentMethods: Array.isArray(json.paymentMethods) ? json.paymentMethods : [],
    recentEvents: Array.isArray(json.recentEvents) ? json.recentEvents : [],
  };
}

export async function getMyBillingStatusBanner(): Promise<BillingStatusBannerResponse | null> {
  try {
    const resp = await billingFetch(`${getBaseApi()}/api/billing/status-banner?_t=${Date.now()}`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success) return null;
    return json as BillingStatusBannerResponse;
  } catch {
    return null;
  }
}

export async function getMyStorageDowngrades(): Promise<{
  success: boolean;
  requests: StorageDowngradeRequestRecord[];
  userState?: StorageMasterUserState | null;
  error?: string;
}> {
  try {
    const resp = await billingFetch(`${getBaseApi()}/api/billing/storage-downgrades?_t=${Date.now()}`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success) {
      return { success: false, requests: [], error: json?.error || 'Impossible de charger les réductions de stockage.' };
    }
    return {
      success: true,
      requests: Array.isArray(json.requests) ? json.requests : [],
      userState: json.userState || null,
    };
  } catch {
    return { success: false, requests: [], error: 'Erreur réseau lors du chargement des réductions de stockage.' };
  }
}

export async function applyFreeStorageDowngrade(
  downgradeRequestId: string
): Promise<{ success: boolean; deliverySummary?: string; error?: string }> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/storage-downgrades/${encodeURIComponent(downgradeRequestId)}/apply-free`,
    {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || "Impossible d'appliquer la réduction de stockage." };
  }
  return { success: true, deliverySummary: json.deliverySummary };
}

export async function abandonStorageDowngrade(
  downgradeRequestId: string
): Promise<{ success: boolean; error?: string }> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/storage-downgrades/${encodeURIComponent(downgradeRequestId)}/abandon`,
    {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || "Impossible d'abandonner la demande de réduction." };
  }
  return { success: true };
}

export async function getMyCancellationRefunds(): Promise<{
  success: boolean;
  requests: CancellationRefundRecord[];
  error?: string;
}> {
  try {
    const resp = await billingFetch(`${getBaseApi()}/api/billing/cancellation-refunds?_t=${Date.now()}`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success) {
      return { success: false, requests: [], error: json?.error || 'Impossible de charger vos demandes.' };
    }
    return { success: true, requests: Array.isArray(json.requests) ? json.requests : [] };
  } catch {
    return { success: false, requests: [], error: 'Erreur réseau lors du chargement.' };
  }
}

export async function confirmCancellationRefund(
  cancelRefundId: string
): Promise<{ success: boolean; message?: string; request?: CancellationRefundRecord; error?: string }> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/cancellation-refunds/${encodeURIComponent(cancelRefundId)}/confirm`,
    {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || "Impossible de confirmer l'annulation." };
  }
  return { success: true, message: json.message, request: json.request };
}

export async function abandonCancellationRefund(
  cancelRefundId: string
): Promise<{ success: boolean; error?: string }> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/cancellation-refunds/${encodeURIComponent(cancelRefundId)}/abandon`,
    {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || "Impossible d'abandonner le processus." };
  }
  return { success: true };
}

export async function cancelMySubscriptionAutoRenew(
  subscriptionId: string
): Promise<{ success: boolean; subscription?: ActiveSubscriptionRecord | null; error?: string }> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
    {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({}),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || "Impossible d'annuler le renouvellement automatique." };
  }
  return { success: true, subscription: json.subscription || null };
}

export async function deleteMyPaymentMethod(
  paymentMethodId: string
): Promise<{ success: boolean; switchedToManualCount?: number; error?: string }> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/payment-methods/${encodeURIComponent(paymentMethodId)}`,
    {
      method: 'DELETE',
      headers: getAuthHeaders(),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || 'Impossible de supprimer cette carte bancaire.' };
  }
  return { success: true, switchedToManualCount: Number(json.switchedToManualCount || 0) };
}

export async function updatePaymentMethodPermissions(
  paymentMethodId: string,
  permissions: Partial<CardServicePermissions> & { syncSubscriptions?: boolean }
): Promise<{
  success: boolean;
  paymentMethod?: MaskedPaymentMethodRecord | null;
  switchedToAutoCount?: number;
  switchedToManualCount?: number;
  error?: string;
}> {
  const resp = await billingFetch(
    `${getBaseApi()}/api/billing/payment-methods/${encodeURIComponent(paymentMethodId)}/permissions`,
    {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(permissions),
    }
  );
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || 'Impossible de mettre à jour les autorisations de cette carte.' };
  }
  return json;
}

export async function initLinkBankCard(
  subscriptionId?: string,
  enableAuto = true,
  permissions?: Partial<CardServicePermissions>
): Promise<{
  success: boolean;
  reference?: string;
  accessCode?: string;
  authorizationUrl?: string;
  verificationAmountFcfa?: number;
  autoRefundEnabled?: boolean;
  error?: string;
}> {
  const resp = await billingFetch(`${getBaseApi()}/api/billing/payment-methods/link-init`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      subscriptionId: subscriptionId || '',
      enableAuto,
      ...(permissions || {}),
    }),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || 'Impossible de préparer la liaison de carte.' };
  }
  return json;
}

export async function verifyLinkBankCard(
  reference: string,
  subscriptionId?: string,
  enableAuto = true,
  permissions?: Partial<CardServicePermissions>
): Promise<{
  success: boolean;
  paymentMethod?: MaskedPaymentMethodRecord | null;
  subscription?: ActiveSubscriptionRecord | null;
  autoLinkedCount?: number;
  refunded?: boolean;
  refundStatus?: string;
  refundMessage?: string;
  error?: string;
}> {
  const resp = await billingFetch(`${getBaseApi()}/api/billing/payment-methods/link-verify`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      reference,
      subscriptionId: subscriptionId || '',
      enableAuto,
      ...(permissions || {}),
    }),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.success) {
    return { success: false, error: json?.error || 'Impossible de vérifier votre carte bancaire.' };
  }
  return json;
}

let paystackInlineLoaderPromise: Promise<any> | null = null;

/**
 * Charge dynamiquement Paystack InlineJS V2 (`https://js.paystack.co/v2/inline.js`)
 * pour ouvrir uniquement le module Carte Bancaire (PCI-DSS) en fenêtre superposée sans quitter StudyCloud.
 */
export function loadPaystackInlinePop(): Promise<any> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Navigateur requis'));
  }
  const win = window as any;
  if (typeof win.PaystackPop === 'function') {
    return Promise.resolve(win.PaystackPop);
  }
  if (paystackInlineLoaderPromise) return paystackInlineLoaderPromise;

  paystackInlineLoaderPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-studycloud-paystack-inline="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve((window as any).PaystackPop));
      existing.addEventListener('error', () => reject(new Error('Impossible de charger Paystack InlineJS')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v2/inline.js';
    script.async = true;
    script.setAttribute('data-studycloud-paystack-inline', '1');
    script.onload = () => {
      if (typeof (window as any).PaystackPop === 'function') {
        resolve((window as any).PaystackPop);
      } else {
        paystackInlineLoaderPromise = null;
        reject(new Error('PaystackPop indisponible après chargement'));
      }
    };
    script.onerror = () => {
      paystackInlineLoaderPromise = null;
      reject(new Error('Impossible de charger le module sécurisé Paystack'));
    };
    document.head.appendChild(script);
  });

  return paystackInlineLoaderPromise;
}
