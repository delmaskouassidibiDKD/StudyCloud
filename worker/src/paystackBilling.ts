/**
 * StudyCloud — Module de Paiement Paystack, Abonnements & Monétisation Multi-Applications
 *
 * Sécurité & fiabilité :
 * - Clé secrète Paystack lue uniquement depuis le secret Cloudflare `STUDYCLOUD_PAYSTACK_SECRET_KEY` (jamais exposée au frontend).
 * - Prix TOUJOURS calculé côté serveur depuis D1 (`storage_subscription_plans`, `ai_subscription_plans`, `app_subscription_plans`).
 * - Double vérification indépendante : Webhook signé HMAC-SHA512 (`x-paystack-signature`) + vérification API serveur `/transaction/verify/:reference`.
 * - Verrou SQL atomique `WHERE reference = ? AND status = 'pending'` empêchant tout double crédit en cas d'arrivée simultanée webhook + retour client.
 * - Prise en charge des 3 modes durables : `auto` (Automatique), `manual` (Durée fixe manuelle), `infinite` (Accès à vie / illimité).
 * - Règle officielle Paystack XOF : les montants envoyés à l'API sont toujours multipliés par 100 (ex: 5 000 FCFA -> 500000).
 */

import {
  sendAndLogBillingEmail,
  processResendWebhookEvent,
  evaluateUserBillingGuard,
  verifyResendSvixSignature,
  computeResendSvixSignature,
  insertBillingInAppNotification,
  BillingEmailType,
} from './billingEmailAndPolicy';
import { runBillingCronCycle, BillingCronSummary } from './billingCron';
import {
  ensureStudyMarketAdTables,
  ensureStudyMarketAppSeeded,
  creditSellerAdWalletFromPaystack,
} from './adEngine';
import {
  ensureAppMonetizationSchema,
  evaluateAppAndFeaturesAccess,
  fulfillFeaturePackEntitlements,
  getUserFeatureEntitlementsAndTeamApps,
  handleAdminMonetizedAppsRoutes,
  parseJsonStringArray,
  AppBillingScope,
  EvaluatedFeatureAccess,
} from './appMonetization';

export {
  evaluateUserBillingGuard,
  verifyResendSvixSignature,
  computeResendSvixSignature,
  evaluateAppAndFeaturesAccess,
  ensureAppMonetizationSchema,
};

export type BillingMode = 'auto' | 'manual' | 'infinite';
export type RenewalMode = 'auto' | 'manual' | 'infinite';
export type BlockScope = 'service_only' | 'read_only' | 'full_account';
export type SubscriptionStatus =
  | 'active'
  | 'trial'
  | 'past_due'
  | 'grace'
  | 'blocked'
  | 'expired'
  | 'cancelled'
  | 'revoked';
export type PaymentProductType = 'storage' | 'ai' | 'app';

export interface NormalizedPlanBillingFlags {
  allowAuto: 0 | 1;
  allowManual: 0 | 1;
  isInfinite: 0 | 1;
  billingMode: BillingMode;
  isAutoBilling: 0 | 1;
}

export interface InitialRenewalResolution {
  renewalMode: RenewalMode;
  canChooseAutoOnSuccessScreen: boolean;
  defaultSelectedMode: RenewalMode;
}

export interface SubscriptionCountdown {
  isInfinite: boolean;
  remainingMs: number | null;
  daysRemaining: number | null;
  hoursRemaining: number | null;
  minutesRemaining: number | null;
  isExpired: boolean;
  isInGrace: boolean;
  graceDaysRemaining: number | null;
  labelFr: string;
}

export interface EffectiveBillingPolicy {
  scopeType: 'global' | 'product_type' | 'app' | 'subscription';
  scopeKey: string;
  preExpiryDays: number[];
  autoNoticeDays: number;
  overdueIntervalHours: number;
  overdueMaxReminders: number;
  gracePeriodDays: number;
  dataRetentionGraceDays: number;
  blockScope: BlockScope;
  retryIntervalsHours: number[];
  emailOnPurchase: boolean;
  emailOnFail: boolean;
  emailOnBlock: boolean;
  autoUnblockOnPayment: boolean;
}

export interface PaystackBillingContext {
  db: any;
  rawEnv: Record<string, any>;
  origin: string;
  getAuthUser: (req: Request) => Promise<any | null>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  fetchFn?: typeof fetch;
}

export interface PaymentGatewayConfig {
  provider: string;
  paystackEnabled: boolean;
  manualReceiptEnabled: boolean;
  defaultCurrency: string;
  callbackUrl: string;
  mode: 'test' | 'live' | 'unconfigured';
}

export interface AppAccessCheckResult {
  allowed: boolean;
  isPaidApp: boolean;
  billingScope?: AppBillingScope;
  status: 'free' | 'active' | 'trial' | 'grace' | 'expired' | 'revoked' | 'none';
  reason?: string;
  app: any | null;
  entitlement: any | null;
  canStartTrial: boolean;
  daysRemaining: number | null;
  coveredByOrganization?: boolean;
  coveredByOwnerId?: string | null;
  coveredByOrgName?: string | null;
  organizationBillingRequired?: boolean;
  features?: EvaluatedFeatureAccess[];
  unlockedFeatures?: string[];
}

const DEFAULT_CALLBACK_URL = 'https://studycloud.dkd-technologies.com/?payment=paystack-return';
const PAYSTACK_API_BASE = 'https://api.paystack.co';

// ============================================================================
// UTILITAIRES PURS (CRYPTO, PRIX, RÉSEAUX, DURÉES)
// ============================================================================

export function getPaystackSecretKey(rawEnv: Record<string, any>): string {
  return String(
    rawEnv?.STUDYCLOUD_PAYSTACK_SECRET_KEY ||
      rawEnv?.PAYSTACK_SECRET_KEY ||
      ''
  ).trim();
}

export function detectPaystackMode(secretKey: string): 'test' | 'live' | 'unconfigured' {
  if (!secretKey) return 'unconfigured';
  if (secretKey.startsWith('sk_live_')) return 'live';
  if (secretKey.startsWith('sk_test_')) return 'test';
  return 'test';
}

export function normalizeBillingMode(
  rawMode?: unknown,
  isAutoFallback?: unknown,
  pricingModelFallback?: unknown
): BillingMode {
  const s = String(rawMode || '').trim().toLowerCase();
  if (s === 'auto' || s === 'automatic' || s === 'automatique') return 'auto';
  if (s === 'infinite' || s === 'infini' || s === 'lifetime' || s === 'illimite' || s === 'illimité') {
    return 'infinite';
  }
  if (s === 'manual' || s === 'manuel') return 'manual';

  if (Number(isAutoFallback) === 1 || isAutoFallback === true) return 'auto';
  const pm = String(pricingModelFallback || '').trim().toLowerCase();
  if (pm === 'one_time' || pm === 'pack' || pm === 'lifetime' || pm === 'infinite') {
    return 'infinite';
  }
  return 'manual';
}

export function normalizeDurationDays(rawDays: unknown, billingMode: BillingMode): number {
  if (billingMode === 'infinite') return 0;
  const n = Math.round(Number(rawDays));
  if (!Number.isFinite(n) || n <= 0) return 30;
  return Math.max(1, Math.min(3650, n));
}

/**
 * Normalise de façon stricte les 3 cases de configuration d'un plan d'abonnement :
 * - Infini / À vie (`isInfinite = 1`) -> exclusif (`allowAuto = 0, allowManual = 0`)
 * - Automatique coché (`allowAuto = 1`) -> force OBLIGATOIREMENT `allowManual = 1` (les deux ensemble)
 * - Manuel seul (`allowManual = 1, allowAuto = 0`) -> valeur sûre par défaut
 */
export function normalizePlanBillingFlags(input: {
  allow_auto?: unknown;
  allowAuto?: unknown;
  allow_manual?: unknown;
  allowManual?: unknown;
  is_infinite?: unknown;
  isInfinite?: unknown;
  billing_mode?: unknown;
  billingMode?: unknown;
  is_auto_billing?: unknown;
  isAutoBilling?: unknown;
  pricing_model?: unknown;
  pricingModel?: unknown;
}): NormalizedPlanBillingFlags {
  const rawInfinite = input?.is_infinite ?? input?.isInfinite;
  const rawAuto = input?.allow_auto ?? input?.allowAuto;
  const rawMode = input?.billing_mode ?? input?.billingMode;
  const rawIsAuto = input?.is_auto_billing ?? input?.isAutoBilling;
  const rawPricingModel = input?.pricing_model ?? input?.pricingModel;

  const explicitInfinite =
    rawInfinite === true ||
    Number(rawInfinite) === 1 ||
    String(rawMode || '').trim().toLowerCase() === 'infinite' ||
    String(rawMode || '').trim().toLowerCase() === 'infini' ||
    String(rawMode || '').trim().toLowerCase() === 'lifetime';

  const inferredMode = normalizeBillingMode(rawMode, rawIsAuto, rawPricingModel);

  if (explicitInfinite || (rawAuto === undefined && rawInfinite === undefined && inferredMode === 'infinite')) {
    return {
      allowAuto: 0,
      allowManual: 0,
      isInfinite: 1,
      billingMode: 'infinite',
      isAutoBilling: 0,
    };
  }

  const explicitAuto =
    rawAuto === true ||
    Number(rawAuto) === 1 ||
    (rawAuto === undefined && inferredMode === 'auto');

  if (explicitAuto) {
    // Règle métier impérative : cocher Automatique impose toujours Manuel coché avec lui
    return {
      allowAuto: 1,
      allowManual: 1,
      isInfinite: 0,
      billingMode: 'auto',
      isAutoBilling: 1,
    };
  }

  return {
    allowAuto: 0,
    allowManual: 1,
    isInfinite: 0,
    billingMode: 'manual',
    isAutoBilling: 0,
  };
}

/**
 * Détermine le mode de renouvellement initial enregistré en D1 juste après un paiement vérifié :
 * - Plan Infini -> 'infinite'
 * - Plan Auto+Manuel + payé par carte bancaire réutilisable -> 'auto' par défaut (modifiable en 'manual' sur l'écran vert)
 * - Plan Manuel seul OU payé par Wave/Orange/MTN -> 'manual'
 */
export function resolveInitialRenewalMode(params: {
  isInfinite: boolean | number;
  allowAuto: boolean | number;
  channel?: string;
  reusable?: boolean | number;
}): InitialRenewalResolution {
  if (params.isInfinite === true || Number(params.isInfinite) === 1) {
    return {
      renewalMode: 'infinite',
      canChooseAutoOnSuccessScreen: false,
      defaultSelectedMode: 'infinite',
    };
  }
  const allowsAuto = params.allowAuto === true || Number(params.allowAuto) === 1;
  const isCard = String(params.channel || '').trim().toLowerCase() === 'card';
  const isReusable = params.reusable === true || Number(params.reusable) === 1;

  if (allowsAuto && isCard && isReusable) {
    return {
      renewalMode: 'auto',
      canChooseAutoOnSuccessScreen: true,
      defaultSelectedMode: 'auto',
    };
  }

  return {
    renewalMode: 'manual',
    canChooseAutoOnSuccessScreen: false,
    defaultSelectedMode: 'manual',
  };
}

export function normalizeBlockScope(raw: unknown): BlockScope {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'read_only' || s === 'readonly' || s === 'lecture_seule') return 'read_only';
  if (s === 'full_account' || s === 'all' || s === 'tout' || s === 'compte_entier') return 'full_account';
  return 'service_only';
}

export function computeSubscriptionCountdown(
  currentPeriodEnd: string | null | undefined,
  isInfinite: boolean | number,
  graceUntil?: string | null,
  nowMs = Date.now()
): SubscriptionCountdown {
  if (isInfinite === true || Number(isInfinite) === 1 || !currentPeriodEnd) {
    return {
      isInfinite: true,
      remainingMs: null,
      daysRemaining: null,
      hoursRemaining: null,
      minutesRemaining: null,
      isExpired: false,
      isInGrace: false,
      graceDaysRemaining: null,
      labelFr: 'À vie (Infini)',
    };
  }

  const endMs = Date.parse(currentPeriodEnd);
  if (!Number.isFinite(endMs)) {
    return {
      isInfinite: false,
      remainingMs: 0,
      daysRemaining: 0,
      hoursRemaining: 0,
      minutesRemaining: 0,
      isExpired: true,
      isInGrace: false,
      graceDaysRemaining: 0,
      labelFr: 'Expiré',
    };
  }

  const diff = endMs - nowMs;
  if (diff > 0) {
    const days = Math.floor(diff / (24 * 60 * 60 * 1000));
    const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
    const minutes = Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000));
    const labelFr =
      days > 0
        ? `${days} j ${hours} h`
        : hours > 0
        ? `${hours} h ${minutes} min`
        : `${Math.max(1, minutes)} min`;
    return {
      isInfinite: false,
      remainingMs: diff,
      daysRemaining: days,
      hoursRemaining: hours,
      minutesRemaining: minutes,
      isExpired: false,
      isInGrace: false,
      graceDaysRemaining: null,
      labelFr,
    };
  }

  const graceMs = graceUntil ? Date.parse(graceUntil) : NaN;
  if (Number.isFinite(graceMs) && graceMs > nowMs) {
    const gDays = Math.max(1, Math.ceil((graceMs - nowMs) / (24 * 60 * 60 * 1000)));
    return {
      isInfinite: false,
      remainingMs: 0,
      daysRemaining: 0,
      hoursRemaining: 0,
      minutesRemaining: 0,
      isExpired: true,
      isInGrace: true,
      graceDaysRemaining: gDays,
      labelFr: `Grâce (${gDays} j restant${gDays > 1 ? 's' : ''})`,
    };
  }

  return {
    isInfinite: false,
    remainingMs: 0,
    daysRemaining: 0,
    hoursRemaining: 0,
    minutesRemaining: 0,
    isExpired: true,
    isInGrace: false,
    graceDaysRemaining: 0,
    labelFr: 'Expiré',
  };
}

export function parseAutoAppsJson(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((x) => {
            const s = String(x || '').trim();
            return s === '*' ? '*' : sanitizeAppKey(s);
          })
          .filter(Boolean)
      )
    );
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .map((x) => {
                const s = String(x || '').trim();
                return s === '*' ? '*' : sanitizeAppKey(s);
              })
              .filter(Boolean)
          )
        );
      }
    } catch {}
  }
  return [];
}

export function isCardAuthorizedForSubscription(
  pmRow: any,
  sub: { product_type?: string; app_key?: string; payment_method_id?: string; renewal_mode?: string }
): boolean {
  if (!pmRow || Number(pmRow.is_active) === 0 || Number(pmRow.reusable) === 0) return false;
  const autoStorage = Number(pmRow.auto_storage) === 1;
  const autoAi = Number(pmRow.auto_ai) === 1;
  const autoApps = parseAutoAppsJson(pmRow.auto_apps_json);

  // Rétrocompatibilité pour les cartes legacy (antérieures aux permissions par service) déjà liées en auto
  const hasExplicitFlags = autoStorage || autoAi || autoApps.length > 0;
  if (
    !hasExplicitFlags &&
    sub.renewal_mode === 'auto' &&
    sub.payment_method_id &&
    String(sub.payment_method_id) === String(pmRow.id)
  ) {
    return true;
  }

  const pType = String(sub.product_type || '').toLowerCase();
  if (pType === 'storage') return autoStorage;
  if (pType === 'ai') return autoAi;
  if (pType === 'app') {
    if (autoApps.includes('*')) return true;
    const key = sanitizeAppKey(sub.app_key || '');
    return Boolean(key && autoApps.includes(key));
  }
  return false;
}

export function maskPaymentMethodForClient(row: any) {
  if (!row) return null;
  const brand = String(row.card_brand || 'Carte');
  const last4 = String(row.last4 || '••••');
  const autoApps = parseAutoAppsJson(row.auto_apps_json);
  return {
    id: String(row.id || ''),
    provider: String(row.provider || 'paystack'),
    cardBrand: brand,
    brand,
    cardType: String(row.card_type || ''),
    last4,
    expMonth: String(row.exp_month || ''),
    expYear: String(row.exp_year || ''),
    bank: String(row.bank || ''),
    countryCode: String(row.country_code || ''),
    channel: 'card',
    reusable: Number(row.reusable ?? 1) === 1,
    isDefault: Number(row.is_default) === 1,
    isActive: Number(row.is_active) !== 0,
    label: `${brand} •••• ${last4}`,
    autoStorage: Number(row.auto_storage) === 1,
    autoAi: Number(row.auto_ai) === 1,
    autoAiOnDepleted: Number(row.auto_ai_on_depleted) === 1,
    autoApps,
    createdAt: row.created_at || null,
  };
}

export function sanitizeAppKey(raw: unknown): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export type MobileMoneyProviderCode = 'wave' | 'orange' | 'mtn';

export function normalizeMobileMoneyProvider(raw: unknown): MobileMoneyProviderCode | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'wave') return 'wave';
  if (s === 'orange' || s === 'om' || s === 'orange_money') return 'orange';
  if (s === 'mtn' || s === 'momo' || s === 'mtn_momo') return 'mtn';
  return null;
}

export function getMobileProviderLabel(provider: MobileMoneyProviderCode): string {
  if (provider === 'wave') return 'Wave';
  if (provider === 'orange') return 'Orange Money';
  return 'MTN Mobile Money';
}

/**
 * Normalise un numéro Mobile Money pour la Charge API Paystack :
 * - Côte d'Ivoire (+225) : format local 10 chiffres (ex: "+225 07 00 00 00 00" -> "0700000000").
 * - Autres pays : conserve le format E.164 international propre (ex: "+221771234567").
 */
export function normalizeIvoryCoastPhone(raw: unknown, countryIso?: unknown): string {
  const str = String(raw || '').trim();
  const digits = str.replace(/[^\d]/g, '');
  if (!digits) return '';
  const iso = String(countryIso || '').trim().toUpperCase();

  // Côte d'Ivoire explicite ou préfixe 225 / 00225
  if (iso === 'CI' || (!iso && (digits.startsWith('00225') || digits.startsWith('225') || (digits.length === 10 && digits.startsWith('0'))))) {
    if (digits.startsWith('00225') && digits.length === 15) return digits.slice(5);
    if (digits.startsWith('225') && digits.length === 13) return digits.slice(3);
    return digits;
  }

  // Autres pays : conserver l'indicatif international `+...`
  if (str.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  return digits;
}

/**
 * Paystack exige tous les montants en sous-unités (× 100), y compris pour le XOF (FCFA).
 * Exemple : 5 000 FCFA -> 500000.
 */
export function toPaystackAmountMinor(amountMajor: number): number {
  const safe = Number(amountMajor);
  if (!Number.isFinite(safe) || safe <= 0) return 0;
  return Math.round(safe * 100);
}

export function resolvePlanPriceMajor(
  plan: any,
  _billingCycle: 'monthly' | 'annual' | 'one_time' | 'custom' | 'infinite',
  targetCurrency = 'XOF'
): { amountMajor: number; currency: string; durationDays: number } {
  const billingMode = normalizeBillingMode(
    plan?.billing_mode,
    plan?.is_auto_billing,
    plan?.pricing_model
  );
  const baseDuration = normalizeDurationDays(plan?.duration_days, billingMode);
  const primaryCurr = String(plan?.primary_currency || 'XOF').toUpperCase();
  const basePrice = Number(plan?.price) || 0;

  let convObj: Record<string, number> = {};
  if (typeof plan?.currency_conversions === 'string') {
    try {
      const parsed = JSON.parse(plan.currency_conversions);
      if (parsed && typeof parsed === 'object') convObj = parsed;
    } catch {
      convObj = {};
    }
  } else if (plan?.currency_conversions && typeof plan.currency_conversions === 'object') {
    convObj = plan.currency_conversions;
  }

  const wantedCurr = String(targetCurrency || 'XOF').toUpperCase();
  let finalAmount: number;

  if (primaryCurr === wantedCurr) {
    finalAmount = basePrice;
  } else if (Number(convObj[wantedCurr]) > 0) {
    finalAmount = Number(convObj[wantedCurr]);
  } else if (wantedCurr === 'XOF') {
    if (primaryCurr === 'USD') finalAmount = Math.round(basePrice * 650);
    else if (primaryCurr === 'EUR') finalAmount = Math.round(basePrice * 655.957);
    else finalAmount = Math.round(basePrice);
  } else if (wantedCurr === 'USD') {
    if (primaryCurr === 'XOF') finalAmount = Math.round((basePrice / 650) * 100) / 100;
    else if (primaryCurr === 'EUR') finalAmount = Math.round((basePrice / 0.92) * 100) / 100;
    else finalAmount = basePrice;
  } else {
    finalAmount = basePrice;
  }

  if (wantedCurr === 'XOF') {
    finalAmount = Math.round(finalAmount);
  }

  return {
    amountMajor: Math.max(0, finalAmount),
    currency: wantedCurr,
    durationDays: billingMode === 'infinite' ? 0 : baseDuration,
  };
}

export function resolvePaystackIntervalFromDays(
  durationDays: number
): 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'biannually' | 'annually' | null {
  if (durationDays === 1) return 'daily';
  if (durationDays === 7) return 'weekly';
  if (durationDays >= 28 && durationDays <= 31) return 'monthly';
  if (durationDays >= 88 && durationDays <= 93) return 'quarterly';
  if (durationDays >= 178 && durationDays <= 186) return 'biannually';
  if (durationDays >= 360 && durationDays <= 366) return 'annually';
  return null;
}

/**
 * Calcule la nouvelle date d'expiration en préservant les jours restants si l'utilisateur renouvelle avant expiration.
 * Retourne `null` pour le mode `infinite` (accès à vie).
 */
export function computeEntitlementExpiration(
  billingMode: BillingMode,
  durationDays: number,
  existingExpiresAt?: string | null,
  nowMs = Date.now()
): string | null {
  if (billingMode === 'infinite' || durationDays <= 0) return null;
  let baseMs = nowMs;
  if (existingExpiresAt) {
    const parsed = Date.parse(existingExpiresAt);
    if (Number.isFinite(parsed) && parsed > nowMs) {
      baseMs = parsed;
    }
  }
  return new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Identifie proprement le réseau / opérateur réellement utilisé depuis la réponse vérifiée Paystack
 * (Wave, Orange Money, MTN MoMo, Moov Money, Visa, Mastercard, etc.).
 */
export function extractPaystackNetworkLabel(txData: any): {
  channel: string;
  networkLabel: string;
} {
  const channel = String(txData?.channel || '').trim().toLowerCase();
  const auth = txData?.authorization || {};
  const bank = String(auth?.bank || '').trim();
  const brand = String(auth?.brand || auth?.card_type || '').trim();
  const combined = `${bank} ${brand} ${channel}`.toLowerCase();

  if (combined.includes('wave')) {
    return { channel: channel || 'mobile_money', networkLabel: 'Wave' };
  }
  if (combined.includes('orange')) {
    return { channel: channel || 'mobile_money', networkLabel: 'Orange Money' };
  }
  if (combined.includes('mtn') || combined.includes('momo')) {
    return { channel: channel || 'mobile_money', networkLabel: 'MTN MoMo' };
  }
  if (combined.includes('moov') || combined.includes('flooz')) {
    return { channel: channel || 'mobile_money', networkLabel: 'Moov Money' };
  }
  if (combined.includes('visa')) {
    return { channel: channel || 'card', networkLabel: 'Carte Visa' };
  }
  if (combined.includes('mastercard') || combined.includes('master')) {
    return { channel: channel || 'card', networkLabel: 'Mastercard' };
  }
  if (combined.includes('verve')) {
    return { channel: channel || 'card', networkLabel: 'Verve' };
  }
  if (combined.includes('amex') || combined.includes('american express')) {
    return { channel: channel || 'card', networkLabel: 'American Express' };
  }
  if (channel === 'mobile_money') {
    return { channel, networkLabel: bank || 'Mobile Money' };
  }
  if (channel === 'card') {
    return { channel, networkLabel: brand || bank || 'Carte Bancaire' };
  }
  if (channel === 'bank' || channel === 'bank_transfer') {
    return { channel, networkLabel: bank || 'Virement Bancaire' };
  }
  return {
    channel: channel || 'paystack',
    networkLabel: bank || brand || 'Paystack',
  };
}

/**
 * Calcule le HMAC SHA-512 hexadécimal sur le corps brut pour vérifier `x-paystack-signature`.
 */
export async function computePaystackHmacSha512Hex(
  secret: string,
  rawBody: string
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Comparaison en temps constant (résistante aux timing attacks).
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  if (!left || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Comparaison en temps constant sensible à la casse (pour clés API / secrets).
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  const left = String(a || '');
  const right = String(b || '');
  if (!left || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Vérification stricte de l'authentification serveur-à-serveur des routes Admin.
 * Refuse systématiquement (fail-closed) si `ADMIN_API_SECRET` est absent ou ne correspond pas.
 */
export function verifyAdminApiAuth(
  request: Request,
  rawEnv: Record<string, any>
): { ok: boolean; status?: number; error?: string } {
  const expectedSecret = String(
    rawEnv?.ADMIN_API_SECRET || rawEnv?.STUDYCLOUD_ADMIN_SECRET || ''
  ).trim();
  if (!expectedSecret) {
    return {
      ok: false,
      status: 503,
      error: 'Clé administrateur serveur (ADMIN_API_SECRET) non configurée.',
    };
  }
  const providedKey = String(
    request.headers.get('X-Admin-Key') ||
      request.headers.get('x-admin-key') ||
      request.headers.get('X-StudyCloud-Admin-Key') ||
      ''
  ).trim();
  if (!providedKey || !timingSafeEqualString(providedKey, expectedSecret)) {
    const reqIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';
    console.warn(JSON.stringify({
      ts: new Date().toISOString(),
      event: 'admin_auth_failed',
      ip: reqIp,
      path: new URL(request.url).pathname,
    }));
    return {
      ok: false,
      status: 401,
      error: 'Accès administrateur refusé (clé manquante ou invalide).',
    };
  }
  return { ok: true };
}

/**
 * Traduit TOUS les messages d'erreur anglais renvoyés par la passerelle en français clair,
 * poli et personnalisé StudyCloud (ne laisse jamais passer d'anglais brut ni de mention technique).
 */
export function translatePaystackErrorFr(
  rawMsg: unknown,
  fallback = 'Impossible de finaliser ce paiement pour le moment. Veuillez réessayer ou choisir un autre moyen.',
  networkLabel = 'Mobile Money'
): string {
  const msg = String(rawMsg || '').trim();
  if (!msg) return fallback;
  const lower = msg.toLowerCase();

  if (lower.includes('test mobile money number') || lower.includes('doing a test transaction')) {
    return 'Mode Test actif : utilisez le numéro de test officiel (07 00 00 00 00) ou finalisez via le bouton ci-dessous.';
  }
  if (lower.includes('insufficient funds') || lower.includes('not sufficient') || lower.includes('low balance')) {
    return `Solde insuffisant sur votre compte ${networkLabel}. Rechargez votre compte ou utilisez un autre moyen de paiement.`;
  }
  if (lower.includes('expired card')) {
    return 'Votre carte bancaire est expirée. Vérifiez la date ou utilisez une autre carte.';
  }
  if (
    lower.includes('invalid phone') ||
    lower.includes('phone number is invalid') ||
    lower.includes('invalid mobile') ||
    lower.includes('not registered') ||
    lower.includes('subscriber not found') ||
    lower.includes('msisdn')
  ) {
    return `Ce numéro ne semble pas associé à un compte ${networkLabel} actif. Vérifiez le numéro saisi ou changez d’opérateur.`;
  }
  if (
    lower.includes('minimum') ||
    lower.includes('amount too small') ||
    lower.includes('invalid amount') ||
    lower.includes('below limit')
  ) {
    return `Ce montant n’est pas accepté par ${networkLabel} en paiement direct. Utilisez le portail sécurisé ou un autre moyen.`;
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return `Le délai de confirmation auprès de ${networkLabel} a expiré. Relancez le paiement et validez rapidement sur votre téléphone.`;
  }
  if (lower.includes('invalid otp') || lower.includes('incorrect otp') || lower.includes('otp expired')) {
    return 'Code de confirmation invalide ou expiré. Vérifiez le code reçu par SMS et réessayez.';
  }
  if (lower.includes('transaction reference not found') || lower.includes('transaction not found')) {
    return 'Transaction introuvable ou expirée. Veuillez relancer un nouveau paiement.';
  }
  if (lower.includes('declined') || lower.includes('do not honor') || lower.includes('rejected') || lower.includes('cancelled') || lower.includes('canceled')) {
    return `La demande de paiement a été refusée ou annulée par ${networkLabel}. Vérifiez votre solde et réessayez.`;
  }
  if (
    lower.includes('error occured') ||
    lower.includes('error occurred') ||
    lower.includes('could not process') ||
    lower.includes('unable to process') ||
    lower.includes('service unavailable') ||
    lower.includes('channel') ||
    lower.includes('not enabled') ||
    lower.includes('unsupported')
  ) {
    return `${networkLabel} n’a pas pu traiter la demande directe pour le moment. Finalisez en toute sécurité via le bouton ci-dessous ou choisissez un autre moyen.`;
  }

  // Garde anti-anglais : ne jamais exposer un message technique anglais brut à l'utilisateur
  if (
    /\b(error|occured|occurred|failed|invalid|unable|cannot|could not|processing|request|gateway|paystack|server|charge|provider|merchant)\b/i.test(
      msg
    )
  ) {
    return `${networkLabel} n’a pas pu valider cette opération pour le moment. Finalisez via le portail sécurisé ci-dessous ou essayez un autre moyen.`;
  }

  return msg;
}

// ============================================================================
// SCHÉMA D1 & MIGRATIONS IDEMPOTENTES
// ============================================================================

const ensuredDbSet = new WeakSet<object>();

export async function ensurePaystackBillingTables(db: any): Promise<void> {
  if (!db) return;
  if (ensuredDbSet.has(db)) return;

  // 1. Configuration passerelle de paiement (Paystack exclusif ; paiements manuels par reçu désactivés)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS payment_gateway_config (
      id TEXT PRIMARY KEY DEFAULT 'default',
      provider TEXT DEFAULT 'paystack',
      paystack_enabled INTEGER DEFAULT 1,
      manual_receipt_enabled INTEGER DEFAULT 0,
      default_currency TEXT DEFAULT 'XOF',
      callback_url TEXT DEFAULT 'https://studycloud.dkd-technologies.com/?payment=paystack-return',
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  await db.prepare(`
    INSERT OR IGNORE INTO payment_gateway_config (
      id, provider, paystack_enabled, manual_receipt_enabled, default_currency, callback_url
    ) VALUES ('default', 'paystack', 1, 0, 'XOF', ?)
  `).bind(DEFAULT_CALLBACK_URL).run().catch(() => {});

  // 2. S'assurer que storage_subscription_plans & ai_subscription_plans existent + nouvelles colonnes billing_mode / duration_days / paystack_plan_code
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS storage_subscription_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      badge TEXT DEFAULT '',
      description TEXT DEFAULT '',
      storage_amount TEXT NOT NULL,
      storage_mb REAL DEFAULT 0,
      price REAL NOT NULL,
      primary_currency TEXT DEFAULT 'XOF',
      currencies_enabled TEXT DEFAULT '["XOF","USD","EUR"]',
      currency_conversions TEXT DEFAULT '{}',
      features TEXT DEFAULT '[]',
      is_auto_billing INTEGER DEFAULT 0,
      billing_mode TEXT DEFAULT 'manual',
      duration_days INTEGER DEFAULT 30,
      paystack_plan_code TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS ai_subscription_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      badge TEXT DEFAULT '',
      description TEXT DEFAULT '',
      credits_or_words TEXT NOT NULL,
      credits_count REAL DEFAULT 0,
      price REAL NOT NULL,
      primary_currency TEXT DEFAULT 'XOF',
      currencies_enabled TEXT DEFAULT '["XOF","USD","EUR"]',
      currency_conversions TEXT DEFAULT '{}',
      features TEXT DEFAULT '[]',
      is_auto_billing INTEGER DEFAULT 0,
      billing_mode TEXT DEFAULT 'manual',
      duration_days INTEGER DEFAULT 30,
      paystack_plan_code TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      pricing_model TEXT DEFAULT 'subscription',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  for (const sql of [
    "ALTER TABLE storage_subscription_plans ADD COLUMN billing_mode TEXT DEFAULT 'manual'",
    'ALTER TABLE storage_subscription_plans ADD COLUMN duration_days INTEGER DEFAULT 30',
    "ALTER TABLE storage_subscription_plans ADD COLUMN paystack_plan_code TEXT DEFAULT ''",
    'ALTER TABLE storage_subscription_plans ADD COLUMN allow_auto INTEGER DEFAULT 0',
    'ALTER TABLE storage_subscription_plans ADD COLUMN allow_manual INTEGER DEFAULT 1',
    'ALTER TABLE storage_subscription_plans ADD COLUMN is_infinite INTEGER DEFAULT 0',
    "ALTER TABLE ai_subscription_plans ADD COLUMN billing_mode TEXT DEFAULT 'manual'",
    'ALTER TABLE ai_subscription_plans ADD COLUMN duration_days INTEGER DEFAULT 30',
    "ALTER TABLE ai_subscription_plans ADD COLUMN paystack_plan_code TEXT DEFAULT ''",
    'ALTER TABLE ai_subscription_plans ADD COLUMN allow_auto INTEGER DEFAULT 0',
    'ALTER TABLE ai_subscription_plans ADD COLUMN allow_manual INTEGER DEFAULT 1',
    'ALTER TABLE ai_subscription_plans ADD COLUMN is_infinite INTEGER DEFAULT 0',
  ]) {
    try {
      await db.prepare(sql).run();
    } catch {
      // Déjà migré
    }
  }

  // 3. Catalogue extensible des applications monétisables (`monetized_apps`)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS monetized_apps (
      app_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT DEFAULT '📱',
      description TEXT DEFAULT '',
      is_paid INTEGER DEFAULT 0,
      trial_days INTEGER DEFAULT 0,
      grace_period_days INTEGER DEFAULT 5,
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  // Seed initial de l'application Moyennes en mode Gratuit par défaut (l'admin active le paywall quand il veut)
  await db.prepare(`
    INSERT OR IGNORE INTO monetized_apps (
      app_key, name, icon, description, is_paid, trial_days, grace_period_days, is_active, sort_order
    ) VALUES (
      'moyennes',
      'Moyennes (Espace Enseignant)',
      '📊',
      'Gestion complète des écoles, classes, trimestres, relevés de notes, moyennes générales automatiques, exports PDF/Word/Excel et Assistant Delmas.',
      0,
      0,
      5,
      1,
      1
    )
  `).run().catch(() => {});

  // Seed initial de StudyCloud Maintenance (MaintPro) en mode Gratuit par défaut (monétisable par l'admin à tout moment)
  await db.prepare(`
    INSERT OR IGNORE INTO monetized_apps (
      app_key, name, icon, description, is_paid, trial_days, grace_period_days, is_active, sort_order
    ) VALUES (
      'maintpro',
      'StudyCloud Maintenance (MaintPro)',
      'MP',
      'GMAO industrielle complète : équipements, QR codes, DI/OT, préventif, magasin, facturation, tableaux de suivi et IA Maintenance.',
      0,
      0,
      5,
      1,
      3
    )
  `).run().catch(() => {});

  // 4. Cartes d'abonnement / prix par application (`app_subscription_plans`) — illimitées par app !
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS app_subscription_plans (
      id TEXT PRIMARY KEY,
      app_key TEXT NOT NULL,
      name TEXT NOT NULL,
      badge TEXT DEFAULT '',
      description TEXT DEFAULT '',
      price REAL NOT NULL,
      primary_currency TEXT DEFAULT 'XOF',
      currencies_enabled TEXT DEFAULT '["XOF","USD","EUR"]',
      currency_conversions TEXT DEFAULT '{}',
      billing_mode TEXT DEFAULT 'manual',
      duration_days INTEGER DEFAULT 30,
      is_auto_billing INTEGER DEFAULT 0,
      allow_auto INTEGER DEFAULT 0,
      allow_manual INTEGER DEFAULT 1,
      is_infinite INTEGER DEFAULT 0,
      paystack_plan_code TEXT DEFAULT '',
      features TEXT DEFAULT '[]',
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  for (const sql of [
    'ALTER TABLE app_subscription_plans ADD COLUMN allow_auto INTEGER DEFAULT 0',
    'ALTER TABLE app_subscription_plans ADD COLUMN allow_manual INTEGER DEFAULT 1',
    'ALTER TABLE app_subscription_plans ADD COLUMN is_infinite INTEGER DEFAULT 0',
    'ALTER TABLE storage_subscription_plans DROP COLUMN yearly_price',
    'ALTER TABLE storage_subscription_plans DROP COLUMN yearly_discount_pct',
    'ALTER TABLE ai_subscription_plans DROP COLUMN yearly_price',
    'ALTER TABLE ai_subscription_plans DROP COLUMN yearly_discount_pct',
    'ALTER TABLE app_subscription_plans DROP COLUMN yearly_price',
    'ALTER TABLE app_subscription_plans DROP COLUMN yearly_discount_pct',
  ]) {
    try {
      await db.prepare(sql).run();
    } catch {}
  }
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_app_plans_key ON app_subscription_plans(app_key, is_active, sort_order)'
  ).run().catch(() => {});

  // Enregistrement officiel de StudyMarket + offres publicitaires dans Applications Monétisées
  await ensureStudyMarketAdTables(db).catch(() => {});
  await ensureStudyMarketAppSeeded(db).catch(() => {});
  // Catalogue unifié multi-applications, fonctionnalités payantes & portée organisation
  await ensureAppMonetizationSchema(db).catch(() => {});

  // Synchronisation rétroactive douce des drapeaux allow_auto / allow_manual / is_infinite sur les anciens plans
  for (const tbl of ['storage_subscription_plans', 'ai_subscription_plans', 'app_subscription_plans']) {
    await db.prepare(
      `UPDATE ${tbl}
       SET is_infinite = 1, allow_auto = 0, allow_manual = 0
       WHERE LOWER(COALESCE(billing_mode, '')) = 'infinite' AND COALESCE(is_infinite, 0) = 0`
    ).run().catch(() => {});
    await db.prepare(
      `UPDATE ${tbl}
       SET allow_auto = 1, allow_manual = 1, is_infinite = 0
       WHERE (LOWER(COALESCE(billing_mode, '')) = 'auto' OR COALESCE(is_auto_billing, 0) = 1)
         AND COALESCE(is_infinite, 0) = 0
         AND (COALESCE(allow_auto, 0) = 0 OR COALESCE(allow_manual, 0) = 0)`
    ).run().catch(() => {});
  }

  // 5. Droits d'accès par utilisateur et par application (`user_app_entitlements`)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS user_app_entitlements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      app_key TEXT NOT NULL,
      plan_id TEXT DEFAULT '',
      plan_name TEXT DEFAULT '',
      status TEXT DEFAULT 'active',
      access_type TEXT DEFAULT 'manual',
      starts_at TEXT DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT DEFAULT NULL,
      grace_until TEXT DEFAULT NULL,
      auto_renew INTEGER DEFAULT 0,
      paystack_subscription_code TEXT DEFAULT '',
      paystack_email_token TEXT DEFAULT '',
      last_transaction_ref TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, app_key)
    )
  `).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_user_app_ent_uid ON user_app_entitlements(user_id, app_key, status)'
  ).run().catch(() => {});

  // 6. Table maîtresse de toutes les transactions financières (`payment_transactions`)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT DEFAULT '',
      user_email TEXT DEFAULT '',
      user_phone TEXT DEFAULT '',
      product_type TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      app_key TEXT DEFAULT '',
      app_name TEXT DEFAULT '',
      billing_mode TEXT DEFAULT 'manual',
      billing_cycle TEXT DEFAULT 'monthly',
      duration_days INTEGER DEFAULT 30,
      expected_amount REAL NOT NULL,
      expected_amount_minor INTEGER NOT NULL,
      paid_amount REAL DEFAULT 0,
      paid_amount_minor INTEGER DEFAULT 0,
      currency TEXT DEFAULT 'XOF',
      provider TEXT DEFAULT 'paystack',
      channel TEXT DEFAULT '',
      network_label TEXT DEFAULT '',
      paystack_tx_id TEXT DEFAULT '',
      paystack_access_code TEXT DEFAULT '',
      paystack_authorization_code TEXT DEFAULT '',
      paystack_subscription_code TEXT DEFAULT '',
      reusable INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending',
      fulfilled_at TEXT DEFAULT NULL,
      granted_storage_mb REAL DEFAULT 0,
      granted_ai_credits REAL DEFAULT 0,
      entitlement_expires_at TEXT DEFAULT NULL,
      failure_reason TEXT DEFAULT '',
      raw_verify_json TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_pay_tx_user ON payment_transactions(user_id, created_at)'
  ).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_pay_tx_status ON payment_transactions(status, created_at)'
  ).run().catch(() => {});

  for (const sql of [
    'ALTER TABLE payment_transactions ADD COLUMN target_storage_mb REAL DEFAULT 0',
    'ALTER TABLE payment_transactions ADD COLUMN recurring_price_amount REAL DEFAULT 0',
    "ALTER TABLE payment_transactions ADD COLUMN master_action TEXT DEFAULT ''",
    'ALTER TABLE payment_transactions ADD COLUMN prorata_credit_amount REAL DEFAULT 0',
    "ALTER TABLE payment_transactions ADD COLUMN downgrade_request_id TEXT DEFAULT ''",
    'ALTER TABLE payment_transactions ADD COLUMN gateway_fee_amount REAL DEFAULT 0',
    "ALTER TABLE payment_transactions ADD COLUMN ad_campaign_id TEXT DEFAULT ''",
  ]) {
    try {
      await db.prepare(sql).run();
    } catch {}
  }

  // 6b. Configuration D1 de la Carte Maîtresse de Stockage Évolutif (`storage_master_card_config`)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS storage_master_card_config (
      id TEXT PRIMARY KEY DEFAULT 'default',
      enabled INTEGER DEFAULT 1,
      title TEXT DEFAULT 'Mon Stockage Évolutif',
      subtitle TEXT DEFAULT 'Augmentez votre espace à tout moment selon vos besoins',
      step_value REAL DEFAULT 100,
      step_unit TEXT DEFAULT 'MB',
      price_per_step REAL DEFAULT 100,
      primary_currency TEXT DEFAULT 'XOF',
      duration_days INTEGER DEFAULT 30,
      max_storage_mb REAL DEFAULT 0,
      billing_mode TEXT DEFAULT 'manual',
      prorata_enabled INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  await db.prepare(
    `INSERT OR IGNORE INTO storage_master_card_config (id) VALUES ('default')`
  ).run().catch(() => {});

  // 7. Journal d'audit des webhooks Paystack (`payment_webhook_events`)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id TEXT PRIMARY KEY,
      provider TEXT DEFAULT 'paystack',
      event_type TEXT NOT NULL,
      reference TEXT DEFAULT '',
      signature_valid INTEGER DEFAULT 0,
      processed INTEGER DEFAULT 0,
      processing_note TEXT DEFAULT '',
      payload_json TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  // 7b. Compteurs persistants KPI (préservent Revenus du mois / Cumulés même si la table transactions est vidée)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS billing_kpi_archive_counters (
      id TEXT PRIMARY KEY DEFAULT 'default',
      archived_month_key TEXT DEFAULT '',
      archived_month_revenue_xof REAL DEFAULT 0,
      archived_month_paid_count INTEGER DEFAULT 0,
      archived_total_revenue_xof REAL DEFAULT 0,
      archived_total_paid_count INTEGER DEFAULT 0,
      archived_network_json TEXT DEFAULT '{}',
      month_reset_after TEXT DEFAULT '',
      total_reset_after TEXT DEFAULT '',
      active_reset_after TEXT DEFAULT '',
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  await db.prepare("INSERT OR IGNORE INTO billing_kpi_archive_counters (id) VALUES ('default')").run().catch(() => {});

  // S'assurer que les tables de livraison liées existent aussi (pour tests isolés ou DB neuve)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS user_storage_quotas (
      user_id TEXT PRIMARY KEY,
      welcome_total_mb REAL DEFAULT 100.0,
      welcome_r2_mb REAL DEFAULT 33.0,
      welcome_d1_mb REAL DEFAULT 67.0,
      paid_total_mb REAL DEFAULT 0.0,
      paid_r2_mb REAL DEFAULT 0.0,
      paid_d1_mb REAL DEFAULT 0.0,
      bonus_total_mb REAL DEFAULT 0.0,
      bonus_r2_mb REAL DEFAULT 0.0,
      bonus_d1_mb REAL DEFAULT 0.0,
      plan_name TEXT DEFAULT 'gratuit',
      is_unlimited INTEGER DEFAULT 0,
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS user_ai_credits (
      user_id TEXT PRIMARY KEY,
      credits_balance REAL DEFAULT 50.0,
      remaining_credits REAL DEFAULT 50.0,
      gift_remaining REAL DEFAULT 50.0,
      gift_initial REAL DEFAULT 50.0,
      gift_type TEXT DEFAULT 'welcome',
      purchased_remaining REAL DEFAULT 0.0,
      total_tokens_consumed INTEGER DEFAULT 0,
      total_credits_purchased REAL DEFAULT 0.0,
      total_credits_consumed REAL DEFAULT 0.0,
      plan_tier TEXT DEFAULT 'gratuit',
      is_blocked INTEGER DEFAULT 0,
      last_daily_grant_date TEXT DEFAULT '',
      last_usage_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS user_ai_purchases (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      credits_amount REAL NOT NULL,
      price_paid REAL DEFAULT 0,
      currency TEXT DEFAULT 'XOF',
      payment_method TEXT DEFAULT 'paystack',
      payment_reference TEXT DEFAULT '',
      reason TEXT DEFAULT 'Achat Paystack',
      status TEXT DEFAULT 'completed',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      confirmed_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS user_purchases_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT DEFAULT '',
      user_email TEXT DEFAULT '',
      user_phone TEXT DEFAULT '',
      pack_name TEXT NOT NULL,
      storage_bought_mb REAL DEFAULT 0,
      total_storage_mb REAL DEFAULT 30,
      price_paid REAL DEFAULT 0,
      currency TEXT DEFAULT 'XOF',
      payment_method TEXT DEFAULT 'Paystack',
      payment_reference TEXT DEFAULT '',
      billing_cycle TEXT DEFAULT 'monthly',
      renewal_date TEXT DEFAULT '',
      status TEXT DEFAULT 'confirmed',
      purchased_at TEXT DEFAULT CURRENT_TIMESTAMP,
      confirmed_at TEXT DEFAULT CURRENT_TIMESTAMP,
      user_deleted_at TEXT DEFAULT '',
      purge_scheduled_at TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS user_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT DEFAULT '',
      user_phone TEXT DEFAULT '',
      user_email TEXT DEFAULT '',
      plan_name TEXT DEFAULT 'Standard',
      total_storage_mb REAL DEFAULT 1024,
      monthly_price REAL DEFAULT 0,
      currency TEXT DEFAULT 'XOF',
      status TEXT DEFAULT 'active',
      start_date TEXT DEFAULT CURRENT_TIMESTAMP,
      end_date TEXT DEFAULT '',
      cancelled_at TEXT DEFAULT '',
      previous_storage_mb REAL DEFAULT 0,
      cancel_reason TEXT DEFAULT '',
      request_id TEXT DEFAULT '',
      grace_period_days INTEGER DEFAULT 5,
      payment_due_date TEXT DEFAULT '',
      is_blocked INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  try {
    await db.prepare("ALTER TABLE payment_transactions ADD COLUMN subscription_id TEXT DEFAULT ''").run();
  } catch {}

  // 8. Cartes bancaires tokenisées (PCI-DSS : uniquement authorization_code Paystack + 4 derniers chiffres)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS user_payment_methods (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      provider TEXT DEFAULT 'paystack',
      authorization_code TEXT NOT NULL,
      auth_email TEXT NOT NULL,
      card_brand TEXT DEFAULT 'Carte',
      card_type TEXT DEFAULT '',
      last4 TEXT DEFAULT '',
      exp_month TEXT DEFAULT '',
      exp_year TEXT DEFAULT '',
      bank TEXT DEFAULT '',
      country_code TEXT DEFAULT '',
      signature TEXT DEFAULT '',
      reusable INTEGER DEFAULT 1,
      is_default INTEGER DEFAULT 1,
      is_active INTEGER DEFAULT 1,
      auto_storage INTEGER DEFAULT 0,
      auto_ai INTEGER DEFAULT 0,
      auto_ai_on_depleted INTEGER DEFAULT 0,
      auto_apps_json TEXT DEFAULT '[]',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  for (const pmColSql of [
    'ALTER TABLE user_payment_methods ADD COLUMN auto_storage INTEGER DEFAULT 0',
    'ALTER TABLE user_payment_methods ADD COLUMN auto_ai INTEGER DEFAULT 0',
    'ALTER TABLE user_payment_methods ADD COLUMN auto_ai_on_depleted INTEGER DEFAULT 0',
    "ALTER TABLE user_payment_methods ADD COLUMN auto_apps_json TEXT DEFAULT '[]'",
  ]) {
    await db.prepare(pmColSql).run().catch(() => {});
  }
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_user_pm_uid ON user_payment_methods(user_id, is_active, is_default)'
  ).run().catch(() => {});

  // 8b. Registre anti-rejeu des empreintes de liaison de carte (100 FCFA remboursés 1 seule fois)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS card_link_verifications (
      reference TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      payment_method_id TEXT DEFAULT '',
      refunded INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});

  // 9. Table maîtresse unifiée de TOUS les abonnements (Stockage, Crédits IA, Moyennes & toutes futures apps)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS active_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT DEFAULT '',
      user_email TEXT DEFAULT '',
      user_phone TEXT DEFAULT '',
      product_type TEXT NOT NULL,
      app_key TEXT NOT NULL,
      app_name TEXT DEFAULT '',
      plan_id TEXT DEFAULT '',
      plan_name TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      is_infinite INTEGER DEFAULT 0,
      plan_allows_auto INTEGER DEFAULT 0,
      plan_allows_manual INTEGER DEFAULT 1,
      renewal_mode TEXT DEFAULT 'manual',
      user_confirmed_renewal INTEGER DEFAULT 0,
      payment_method_id TEXT DEFAULT '',
      last_channel TEXT DEFAULT '',
      last_network_label TEXT DEFAULT '',
      price_amount REAL DEFAULT 0,
      currency TEXT DEFAULT 'XOF',
      billing_cycle TEXT DEFAULT 'monthly',
      duration_days INTEGER DEFAULT 30,
      granted_storage_mb REAL DEFAULT 0,
      granted_ai_credits REAL DEFAULT 0,
      started_at TEXT NOT NULL,
      current_period_start TEXT NOT NULL,
      current_period_end TEXT DEFAULT NULL,
      next_billing_at TEXT DEFAULT NULL,
      grace_until TEXT DEFAULT NULL,
      blocked_at TEXT DEFAULT NULL,
      block_scope TEXT DEFAULT 'service_only',
      cancel_at_period_end INTEGER DEFAULT 0,
      cancelled_at TEXT DEFAULT NULL,
      retry_count INTEGER DEFAULT 0,
      last_charge_attempt_at TEXT DEFAULT NULL,
      last_charge_error TEXT DEFAULT '',
      last_reminder_sent_at TEXT DEFAULT NULL,
      reminder_count INTEGER DEFAULT 0,
      last_transaction_ref TEXT DEFAULT '',
      last_email_at TEXT DEFAULT NULL,
      last_email_type TEXT DEFAULT '',
      last_email_status TEXT DEFAULT '',
      admin_notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  for (const colSql of [
    'ALTER TABLE active_subscriptions ADD COLUMN last_email_at TEXT DEFAULT NULL',
    "ALTER TABLE active_subscriptions ADD COLUMN last_email_type TEXT DEFAULT ''",
    "ALTER TABLE active_subscriptions ADD COLUMN last_email_status TEXT DEFAULT ''",
    'ALTER TABLE active_subscriptions ADD COLUMN data_retention_days INTEGER DEFAULT NULL',
    'ALTER TABLE active_subscriptions ADD COLUMN data_purge_deadline_at TEXT DEFAULT NULL',
    'ALTER TABLE active_subscriptions ADD COLUMN excess_bytes_at_cancel INTEGER DEFAULT 0',
    'ALTER TABLE active_subscriptions ADD COLUMN data_purged_at TEXT DEFAULT NULL',
    "ALTER TABLE active_subscriptions ADD COLUMN cancel_reason TEXT DEFAULT ''",
  ]) {
    await db.prepare(colSql).run().catch(() => {});
  }
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_active_subs_user ON active_subscriptions(user_id, status, product_type)'
  ).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_active_subs_billing ON active_subscriptions(status, renewal_mode, next_billing_at)'
  ).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_active_subs_scope ON active_subscriptions(product_type, app_key, status)'
  ).run().catch(() => {});

  // 10. Journal d'audit des événements d'abonnements (changement auto/manuel, ajout carte, échecs, actions admin)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS subscription_events (
      id TEXT PRIMARY KEY,
      subscription_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      actor TEXT DEFAULT 'system',
      details_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_sub_events_sub ON subscription_events(subscription_id, created_at)'
  ).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_sub_events_user ON subscription_events(user_id, created_at)'
  ).run().catch(() => {});

  // 11. Politiques configurables de relances, délais de grâce & blocages (global / produit / app / abonnement)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS billing_policy_rules (
      id TEXT PRIMARY KEY,
      scope_type TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      label TEXT DEFAULT '',
      pre_expiry_days_json TEXT DEFAULT '[7,3,1]',
      auto_notice_days INTEGER DEFAULT 3,
      overdue_interval_hours INTEGER DEFAULT 48,
      overdue_max_reminders INTEGER DEFAULT 5,
      grace_period_days INTEGER DEFAULT 5,
      block_scope TEXT DEFAULT 'service_only',
      retry_intervals_hours_json TEXT DEFAULT '[48,96]',
      email_on_purchase INTEGER DEFAULT 1,
      email_on_fail INTEGER DEFAULT 1,
      email_on_block INTEGER DEFAULT 1,
      auto_unblock_on_payment INTEGER DEFAULT 1,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(scope_type, scope_key)
    )
  `).run().catch(() => {});

  for (const seed of [
    ['policy_global_default', 'global', 'default', 'Règle globale par défaut', 5, 'service_only', 48],
    ['policy_product_storage', 'product_type', 'storage', 'Stockage Cloud', 7, 'read_only', 48],
    ['policy_product_ai', 'product_type', 'ai', 'Crédits IA StudyCloud', 3, 'service_only', 48],
    ['policy_app_moyennes', 'app', 'moyennes', 'Application Moyennes', 5, 'service_only', 48],
  ]) {
    await db.prepare(
      `INSERT OR IGNORE INTO billing_policy_rules (
         id, scope_type, scope_key, label, grace_period_days, block_scope, overdue_interval_hours
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(...seed).run().catch(() => {});
  }

  // 12. Journal des emails de facturation & suivi Resend (envoyé / délivré / ouvert / échec)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS billing_email_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      subscription_id TEXT DEFAULT '',
      transaction_ref TEXT DEFAULT '',
      email_to TEXT NOT NULL,
      email_type TEXT NOT NULL,
      trigger_source TEXT DEFAULT 'auto',
      subject TEXT DEFAULT '',
      body_preview TEXT DEFAULT '',
      resend_message_id TEXT DEFAULT '',
      delivery_status TEXT DEFAULT 'sent',
      error_message TEXT DEFAULT '',
      sent_at TEXT DEFAULT CURRENT_TIMESTAMP,
      delivered_at TEXT DEFAULT NULL,
      opened_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_bill_email_user ON billing_email_logs(user_id, sent_at)'
  ).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_bill_email_sub ON billing_email_logs(subscription_id, sent_at)'
  ).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_bill_email_resend ON billing_email_logs(resend_message_id)'
  ).run().catch(() => {});

  // 12b. Délai global de récupération des données payantes après annulation sur billing_policy_rules
  await db
    .prepare('ALTER TABLE billing_policy_rules ADD COLUMN data_retention_grace_days INTEGER DEFAULT 14')
    .run()
    .catch(() => {});

  // 13. Demandes de réduction de stockage (Carte Maîtresse Admin -> Prorata consommé -> Changement auto)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS storage_downgrade_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT DEFAULT '',
      user_email TEXT DEFAULT '',
      user_phone TEXT DEFAULT '',
      subscription_id TEXT DEFAULT '',
      current_paid_mb REAL NOT NULL,
      target_paid_mb REAL NOT NULL,
      current_monthly_price REAL NOT NULL,
      target_monthly_price REAL NOT NULL,
      consumed_prorata_amount REAL NOT NULL,
      days_used INTEGER DEFAULT 0,
      duration_days INTEGER DEFAULT 30,
      currency TEXT DEFAULT 'XOF',
      status TEXT DEFAULT 'pending_payment',
      payment_reference TEXT DEFAULT '',
      admin_notes TEXT DEFAULT '',
      paid_at TEXT DEFAULT NULL,
      applied_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_storage_downgrade_user ON storage_downgrade_requests(user_id, status, created_at)'
  ).run().catch(() => {});

  // 14. Propositions d'annulation & remboursement net automatique (Annulation totale OU retour au forfait précédent)
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS subscription_cancellation_refunds (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT DEFAULT '',
      user_email TEXT DEFAULT '',
      user_phone TEXT DEFAULT '',
      subscription_id TEXT NOT NULL,
      product_type TEXT NOT NULL,
      app_key TEXT DEFAULT '',
      app_name TEXT DEFAULT '',
      plan_name TEXT DEFAULT '',
      cancel_scope TEXT DEFAULT 'full_cancel',
      payment_reference TEXT DEFAULT '',
      payment_network_label TEXT DEFAULT '',
      payment_channel TEXT DEFAULT '',
      paid_amount REAL NOT NULL DEFAULT 0,
      consumed_deduction_amount REAL NOT NULL DEFAULT 0,
      gateway_fee_amount REAL NOT NULL DEFAULT 0,
      gateway_fee_source TEXT DEFAULT 'exact',
      net_refund_amount REAL NOT NULL DEFAULT 0,
      currency TEXT DEFAULT 'XOF',
      days_used INTEGER DEFAULT 0,
      duration_days INTEGER DEFAULT 30,
      credits_consumed REAL DEFAULT 0,
      credits_total REAL DEFAULT 0,
      restore_paid_mb REAL DEFAULT 0,
      restore_monthly_price REAL DEFAULT 0,
      restore_plan_name TEXT DEFAULT '',
      retention_days INTEGER DEFAULT 14,
      excess_bytes_preview INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending_confirmation',
      refund_mode TEXT DEFAULT 'auto_paystack',
      paystack_refund_id TEXT DEFAULT '',
      paystack_refund_status TEXT DEFAULT '',
      refund_error TEXT DEFAULT '',
      admin_notes TEXT DEFAULT '',
      confirmed_at TEXT DEFAULT NULL,
      refunded_at TEXT DEFAULT NULL,
      abandoned_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_sub_cancel_refund_user ON subscription_cancellation_refunds(user_id, status, created_at)'
  ).run().catch(() => {});
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_sub_cancel_refund_ref ON subscription_cancellation_refunds(payment_reference, status)'
  ).run().catch(() => {});

  ensuredDbSet.add(db);
}

function parseIntArrayJson(raw: unknown, fallback: number[]): number[] {
  if (Array.isArray(raw)) {
    const nums = raw.map((x) => Math.round(Number(x))).filter((n) => Number.isFinite(n) && n >= 0);
    return nums.length > 0 ? nums : fallback;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const nums = parsed.map((x) => Math.round(Number(x))).filter((n) => Number.isFinite(n) && n >= 0);
        if (nums.length > 0) return nums;
      }
    } catch {}
  }
  return fallback;
}

/**
 * Résout la politique effective selon la hiérarchie à 3 niveaux :
 * 1. Surcharge individuelle sur l'abonnement (`subscription:<subId>`)
 * 2. Règle spécifique à l'application (`app:<appKey>`)
 * 3. Règle du type de produit (`product_type:<storage|ai|app>`)
 * 4. Règle globale par défaut (`global:default`)
 */
export async function resolveEffectiveBillingPolicy(
  db: any,
  params: { productType?: string; appKey?: string; subscriptionId?: string }
): Promise<EffectiveBillingPolicy> {
  await ensurePaystackBillingTables(db);
  const candidates: Array<{ scopeType: 'subscription' | 'app' | 'product_type' | 'global'; scopeKey: string }> = [];
  if (params.subscriptionId) {
    candidates.push({ scopeType: 'subscription', scopeKey: String(params.subscriptionId) });
  }
  if (params.appKey) {
    candidates.push({ scopeType: 'app', scopeKey: sanitizeAppKey(params.appKey) });
  }
  if (params.productType) {
    candidates.push({ scopeType: 'product_type', scopeKey: String(params.productType).toLowerCase() });
  }
  candidates.push({ scopeType: 'global', scopeKey: 'default' });

  let matched: any = null;
  for (const c of candidates) {
    const row = await db
      .prepare('SELECT * FROM billing_policy_rules WHERE scope_type = ? AND scope_key = ? AND is_active = 1 LIMIT 1')
      .bind(c.scopeType, c.scopeKey)
      .first()
      .catch(() => null);
    if (row) {
      matched = row;
      break;
    }
  }

  return {
    scopeType: (matched?.scope_type || 'global') as EffectiveBillingPolicy['scopeType'],
    scopeKey: String(matched?.scope_key || 'default'),
    preExpiryDays: parseIntArrayJson(matched?.pre_expiry_days_json, [7, 3, 1]),
    autoNoticeDays: Math.max(0, Math.min(30, Number(matched?.auto_notice_days ?? 3))),
    overdueIntervalHours: Math.max(1, Math.min(720, Number(matched?.overdue_interval_hours ?? 48))),
    overdueMaxReminders: Math.max(0, Math.min(30, Number(matched?.overdue_max_reminders ?? 5))),
    gracePeriodDays: Math.max(0, Math.min(90, Number(matched?.grace_period_days ?? 5))),
    dataRetentionGraceDays: Math.max(1, Math.min(365, Number(matched?.data_retention_grace_days ?? 14))),
    blockScope: normalizeBlockScope(matched?.block_scope),
    retryIntervalsHours: parseIntArrayJson(matched?.retry_intervals_hours_json, [48, 96]),
    emailOnPurchase: matched ? Number(matched.email_on_purchase) !== 0 : true,
    emailOnFail: matched ? Number(matched.email_on_fail) !== 0 : true,
    emailOnBlock: matched ? Number(matched.email_on_block) !== 0 : true,
    autoUnblockOnPayment: matched ? Number(matched.auto_unblock_on_payment) !== 0 : true,
  };
}

export async function recordSubscriptionEvent(
  db: any,
  params: {
    subscriptionId: string;
    userId: string;
    eventType: string;
    actor?: 'user' | 'admin' | 'cron' | 'webhook' | 'system';
    details?: Record<string, any>;
  }
): Promise<void> {
  const evId = `subev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await db
    .prepare(
      `INSERT INTO subscription_events (id, subscription_id, user_id, event_type, actor, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
    )
    .bind(
      evId,
      String(params.subscriptionId || ''),
      String(params.userId || ''),
      String(params.eventType || 'updated'),
      String(params.actor || 'system'),
      JSON.stringify(params.details || {}).slice(0, 4000)
    )
    .run()
    .catch(() => {});
}

interface CardServicePermissionsInput {
  mode: 'replace' | 'merge';
  autoStorage?: boolean;
  autoAi?: boolean;
  autoAiOnDepleted?: boolean;
  autoApps?: string[];
}

async function upsertUserPaymentMethodFromPaystack(
  db: any,
  params: {
    userId: string;
    authEmail: string;
    channel: string;
    paystackData: any;
    servicePermissions?: CardServicePermissionsInput;
  }
): Promise<any | null> {
  const auth = params.paystackData?.authorization || {};
  const authCode = String(auth?.authorization_code || '').trim();
  const reusable = auth?.reusable === true || Number(auth?.reusable) === 1;
  if (params.channel !== 'card' || !reusable || !authCode) return null;

  const signature = String(auth?.signature || '').trim();
  const brand = String(auth?.brand || auth?.card_type || 'Carte').trim();
  const cardType = String(auth?.card_type || '').trim();
  const last4 = String(auth?.last4 || '').trim().slice(-4);
  const expMonth = String(auth?.exp_month || '').trim();
  const expYear = String(auth?.exp_year || '').trim();
  const bank = String(auth?.bank || '').trim();
  const countryCode = String(auth?.country_code || '').trim().toUpperCase();
  const authEmail = String(params.paystackData?.customer?.email || params.authEmail || '').trim().toLowerCase();

  let existing: any = null;
  if (signature) {
    existing = await db
      .prepare('SELECT * FROM user_payment_methods WHERE user_id = ? AND signature = ? LIMIT 1')
      .bind(params.userId, signature)
      .first()
      .catch(() => null);
  }
  if (!existing) {
    existing = await db
      .prepare('SELECT * FROM user_payment_methods WHERE user_id = ? AND authorization_code = ? LIMIT 1')
      .bind(params.userId, authCode)
      .first()
      .catch(() => null);
  }

  // Définir cette carte comme carte par défaut de l'utilisateur
  await db
    .prepare('UPDATE user_payment_methods SET is_default = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
    .bind(params.userId)
    .run()
    .catch(() => {});

  const perms = params.servicePermissions;
  let nextAutoStorage = existing ? Number(existing.auto_storage || 0) : 0;
  let nextAutoAi = existing ? Number(existing.auto_ai || 0) : 0;
  let nextAutoAiOnDepleted = existing ? Number(existing.auto_ai_on_depleted || 0) : 0;
  let nextAutoApps = existing ? parseAutoAppsJson(existing.auto_apps_json) : [];

  if (perms) {
    if (perms.mode === 'replace') {
      nextAutoStorage = perms.autoStorage ? 1 : 0;
      nextAutoAi = perms.autoAi ? 1 : 0;
      nextAutoAiOnDepleted = nextAutoAi === 1 && perms.autoAiOnDepleted ? 1 : 0;
      nextAutoApps = parseAutoAppsJson(perms.autoApps || []);
    } else {
      if (perms.autoStorage) nextAutoStorage = 1;
      if (perms.autoAi) nextAutoAi = 1;
      if (nextAutoAi === 1 && perms.autoAiOnDepleted) nextAutoAiOnDepleted = 1;
      if (nextAutoAi === 0) nextAutoAiOnDepleted = 0;
      const addApps = parseAutoAppsJson(perms.autoApps || []);
      if (addApps.length > 0) {
        nextAutoApps =
          nextAutoApps.includes('*') || addApps.includes('*')
            ? ['*']
            : Array.from(new Set([...nextAutoApps, ...addApps]));
      }
    }
  }
  const nextAutoAppsJson = JSON.stringify(nextAutoApps);

  if (existing) {
    await db
      .prepare(
        `UPDATE user_payment_methods
         SET authorization_code = ?, auth_email = ?, card_brand = ?, card_type = ?,
             last4 = ?, exp_month = ?, exp_year = ?, bank = ?, country_code = ?,
             reusable = 1, is_default = 1, is_active = 1,
             auto_storage = ?, auto_ai = ?, auto_ai_on_depleted = ?, auto_apps_json = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(
        authCode,
        authEmail,
        brand,
        cardType,
        last4,
        expMonth,
        expYear,
        bank,
        countryCode,
        nextAutoStorage,
        nextAutoAi,
        nextAutoAiOnDepleted,
        nextAutoAppsJson,
        existing.id
      )
      .run()
      .catch(() => {});
    return await db.prepare('SELECT * FROM user_payment_methods WHERE id = ? LIMIT 1').bind(existing.id).first();
  }

  const pmId = `pm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await db
    .prepare(
      `INSERT INTO user_payment_methods (
         id, user_id, provider, authorization_code, auth_email, card_brand, card_type,
         last4, exp_month, exp_year, bank, country_code, signature, reusable, is_default, is_active,
         auto_storage, auto_ai, auto_ai_on_depleted, auto_apps_json
       ) VALUES (?, ?, 'paystack', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?, ?, ?)`
    )
    .bind(
      pmId,
      params.userId,
      authCode,
      authEmail,
      brand,
      cardType,
      last4,
      expMonth,
      expYear,
      bank,
      countryCode,
      signature,
      nextAutoStorage,
      nextAutoAi,
      nextAutoAiOnDepleted,
      nextAutoAppsJson
    )
    .run()
    .catch(() => {});

  return await db.prepare('SELECT * FROM user_payment_methods WHERE id = ? LIMIT 1').bind(pmId).first();
}

async function findPreAuthorizedCardForService(
  db: any,
  userId: string,
  productType: string,
  appKey: string
): Promise<any | null> {
  const res = await db
    .prepare(
      `SELECT * FROM user_payment_methods
       WHERE user_id = ? AND is_active = 1 AND reusable = 1
       ORDER BY is_default DESC, updated_at DESC`
    )
    .bind(userId)
    .all()
    .catch(() => ({ results: [] }));
  for (const pm of res.results || []) {
    const pType = String(productType || '').toLowerCase();
    if (pType === 'storage' && Number(pm.auto_storage) === 1) return pm;
    if (pType === 'ai' && Number(pm.auto_ai) === 1) return pm;
    if (pType === 'app') {
      const apps = parseAutoAppsJson(pm.auto_apps_json);
      const cleanKey = sanitizeAppKey(appKey);
      if (apps.includes('*') || (cleanKey && apps.includes(cleanKey))) return pm;
    }
  }
  return null;
}

async function syncCardPermissionFlagForService(
  db: any,
  pmId: string,
  userId: string,
  productType: string,
  appKey: string,
  enable: boolean
): Promise<any | null> {
  if (!pmId) return null;
  const pm: any = await db
    .prepare('SELECT * FROM user_payment_methods WHERE id = ? AND user_id = ? AND is_active = 1 LIMIT 1')
    .bind(pmId, userId)
    .first()
    .catch(() => null);
  if (!pm) return null;

  let nextStorage = Number(pm.auto_storage || 0);
  let nextAi = Number(pm.auto_ai || 0);
  let nextAiDep = Number(pm.auto_ai_on_depleted || 0);
  let nextApps = parseAutoAppsJson(pm.auto_apps_json);
  const pType = String(productType || '').toLowerCase();

  if (pType === 'storage') {
    nextStorage = enable ? 1 : 0;
  } else if (pType === 'ai') {
    nextAi = enable ? 1 : 0;
    if (nextAi === 0) nextAiDep = 0;
  } else if (pType === 'app') {
    const cleanKey = sanitizeAppKey(appKey);
    if (enable) {
      if (cleanKey && !nextApps.includes('*') && !nextApps.includes(cleanKey)) {
        nextApps = [...nextApps, cleanKey];
      }
    } else if (cleanKey && !nextApps.includes('*')) {
      nextApps = nextApps.filter((k) => k !== cleanKey);
    }
  }

  await db
    .prepare(
      `UPDATE user_payment_methods
       SET auto_storage = ?, auto_ai = ?, auto_ai_on_depleted = ?, auto_apps_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ?`
    )
    .bind(nextStorage, nextAi, nextAiDep, JSON.stringify(nextApps), pmId, userId)
    .run()
    .catch(() => {});

  return await db.prepare('SELECT * FROM user_payment_methods WHERE id = ? LIMIT 1').bind(pmId).first();
}

// ============================================================================
// LECTURE CONFIGURATION & CONTRÔLE D'ACCÈS APPLICATION
// ============================================================================

export async function readPaymentGatewayConfig(
  db: any,
  rawEnv: Record<string, any>
): Promise<PaymentGatewayConfig> {
  await ensurePaystackBillingTables(db);
  const row: any = await db
    .prepare("SELECT * FROM payment_gateway_config WHERE id = 'default' LIMIT 1")
    .first()
    .catch(() => null);
  const secretKey = getPaystackSecretKey(rawEnv);
  return {
    provider: row?.provider || 'paystack',
    paystackEnabled: row ? Number(row.paystack_enabled) !== 0 : true,
    manualReceiptEnabled: false,
    defaultCurrency: String(row?.default_currency || 'XOF').toUpperCase(),
    callbackUrl: String(row?.callback_url || DEFAULT_CALLBACK_URL).trim() || DEFAULT_CALLBACK_URL,
    mode: detectPaystackMode(secretKey),
  };
}

/**
 * Vérifie côté serveur si `userId` a le droit d'accéder à l'application `appKey` (ex: 'moyennes').
 * Utilisé aussi bien par `GET /api/apps/access/:appKey` que par les gardes-fous backend (`/api/teacher/*`).
 */
export async function checkUserAppAccess(
  db: any,
  userId: string,
  appKey: string,
  nowMs = Date.now(),
  orgIdHint?: string | null
): Promise<AppAccessCheckResult> {
  await ensurePaystackBillingTables(db);
  return evaluateAppAndFeaturesAccess(db, userId, appKey, { nowMs, orgIdHint });
}

// ============================================================================
// CARTE MAÎTRESSE DE STOCKAGE ÉVOLUTIF & CALCUL AU PRORATA (100 % D1)
// ============================================================================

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

export interface StorageMasterQuote {
  ok: boolean;
  error?: string;
  action: 'upgrade' | 'renew';
  currentPaidMb: number;
  targetPaidMb: number;
  addedMb: number;
  addedSteps: number;
  oldMonthlyPriceFcfa: number;
  newMonthlyPriceFcfa: number;
  prorataApplied: boolean;
  daysUsed: number;
  daysRemaining: number;
  consumedCostFcfa: number;
  unusedCreditFcfa: number;
  amountDueFcfa: number;
  durationDays: number;
  billingMode: 'manual' | 'auto';
}

export function formatStorageMbFr(mb: number): string {
  const val = Math.max(0, Number(mb) || 0);
  if (val >= 1024) {
    const gb = val / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1).replace(/\.0$/, '')} Go`;
  }
  return `${Math.round(val * 10) / 10} Mo`;
}

function convertPriceToFcfa(price: number, currency: string): number {
  const p = Math.max(0, Number(price) || 0);
  const c = String(currency || 'XOF').toUpperCase();
  if (c === 'USD') return Math.round(p * 650);
  if (c === 'EUR') return Math.round(p * 655.957);
  return Math.round(p);
}

export async function readStorageMasterCardConfig(db: any): Promise<StorageMasterCardConfig> {
  const row: any = await db
    .prepare("SELECT * FROM storage_master_card_config WHERE id = 'default' LIMIT 1")
    .first()
    .catch(() => null);

  const stepUnit: 'MB' | 'GB' = String(row?.step_unit || 'MB').toUpperCase() === 'GB' ? 'GB' : 'MB';
  const rawStep = Number(row?.step_value ?? 100);
  const stepValue = Number.isFinite(rawStep) && rawStep > 0 ? rawStep : 100;
  const stepMb = stepUnit === 'GB' ? stepValue * 1024 : stepValue;
  const rawCurr = String(row?.primary_currency || 'XOF').toUpperCase();
  const primaryCurrency: 'XOF' | 'USD' | 'EUR' =
    rawCurr === 'USD' ? 'USD' : rawCurr === 'EUR' ? 'EUR' : 'XOF';
  const rawPrice = Number(row?.price_per_step ?? 100);
  const pricePerStep = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 100;
  const pricePerStepFcfa = Math.max(1, convertPriceToFcfa(pricePerStep, primaryCurrency));
  const durationDays = Math.max(1, Math.min(3650, Math.round(Number(row?.duration_days ?? 30) || 30)));
  const maxStorageMb = Math.max(0, Number(row?.max_storage_mb ?? 0) || 0);
  const billingMode: 'manual' | 'auto' =
    String(row?.billing_mode || 'manual').toLowerCase() === 'auto' ? 'auto' : 'manual';

  return {
    enabled: row ? Number(row.enabled ?? 1) !== 0 : true,
    title: String(row?.title || 'Mon Stockage Évolutif').trim() || 'Mon Stockage Évolutif',
    subtitle:
      String(row?.subtitle || 'Augmentez votre espace à tout moment selon vos besoins').trim() ||
      'Augmentez votre espace à tout moment selon vos besoins',
    stepValue,
    stepUnit,
    stepMb,
    pricePerStep,
    pricePerStepFcfa,
    primaryCurrency,
    durationDays,
    maxStorageMb,
    billingMode,
    prorataEnabled: row ? Number(row.prorata_enabled ?? 1) !== 0 : true,
    updatedAt: row?.updated_at || null,
  };
}

export async function readStorageMasterUserState(
  db: any,
  userId: string,
  config: StorageMasterCardConfig
): Promise<StorageMasterUserState> {
  let welcomeMb = 100;
  const globalCfg: any = await db
    .prepare(
      "SELECT default_welcome_total_mb, welcome_storage_mb FROM storage_global_config WHERE id IN ('global', 'default') ORDER BY updated_at DESC LIMIT 1"
    )
    .first()
    .catch(() => null);
  if (globalCfg) {
    welcomeMb = Number(globalCfg.default_welcome_total_mb ?? globalCfg.welcome_storage_mb ?? 100);
  }

  let paidMb = 0;
  let bonusMb = 0;
  let usedBytes = 0;
  let quotaPlanName = '';

  if (userId && userId !== 'default-user') {
    const quotaRow: any = await db
      .prepare('SELECT * FROM user_storage_quotas WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    if (quotaRow) {
      if (quotaRow.welcome_total_mb !== null && quotaRow.welcome_total_mb !== undefined) {
        welcomeMb = Number(quotaRow.welcome_total_mb);
      }
      paidMb = Math.max(0, Number(quotaRow.paid_total_mb || 0));
      bonusMb = Math.max(0, Number(quotaRow.bonus_total_mb || 0));
      quotaPlanName = String(quotaRow.plan_name || '');
    }

    const usageRow: any = await db
      .prepare('SELECT total_r2_compressed_bytes, total_d1_database_bytes FROM user_storage_usage WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    if (usageRow) {
      usedBytes = Math.max(
        0,
        Number(usageRow.total_r2_compressed_bytes || 0) + Number(usageRow.total_d1_database_bytes || 0)
      );
    } else {
      const fStat: any = await db
        .prepare('SELECT COALESCE(SUM(size), 0) AS totalBytes FROM files WHERE user_id = ?')
        .bind(userId)
        .first()
        .catch(() => null);
      usedBytes = Math.max(0, Number(fStat?.totalBytes || 0));
    }
  }

  const activeSub: any =
    userId && userId !== 'default-user'
      ? await db
          .prepare(
            `SELECT * FROM active_subscriptions
             WHERE user_id = ? AND product_type = 'storage'
             ORDER BY updated_at DESC LIMIT 1`
          )
          .bind(userId)
          .first()
          .catch(() => null)
      : null;

  const nowMs = Date.now();
  const isInfinite = Boolean(
    activeSub && (Number(activeSub.is_infinite) === 1 || activeSub.renewal_mode === 'infinite')
  );
  const endMs = activeSub?.current_period_end ? Date.parse(activeSub.current_period_end) : NaN;
  const graceMs = activeSub?.grace_until ? Date.parse(activeSub.grace_until) : NaN;
  const subDurationDays = Math.max(1, Number(activeSub?.duration_days || config.durationDays || 30));
  const rawStartMs = activeSub?.current_period_start
    ? Date.parse(activeSub.current_period_start)
    : activeSub?.started_at
    ? Date.parse(activeSub.started_at)
    : NaN;

  const isActiveStatus = Boolean(activeSub && ['active', 'trial'].includes(String(activeSub.status || '')));
  const isNotExpiredByTime = isInfinite || (Number.isFinite(endMs) && endMs > nowMs);
  const hasActiveSubscription = Boolean(isActiveStatus && isNotExpiredByTime);
  const inGrace = Boolean(
    activeSub &&
      !hasActiveSubscription &&
      !isInfinite &&
      ((Number.isFinite(graceMs) && graceMs > nowMs) || String(activeSub.status) === 'grace')
  );
  const isExpired = Boolean(
    activeSub && !hasActiveSubscription && !isInfinite && (!Number.isFinite(endMs) || endMs <= nowMs)
  );

  if (paidMb === 0 && activeSub && Number(activeSub.granted_storage_mb || 0) > 0 && (hasActiveSubscription || inGrace)) {
    paidMb = Number(activeSub.granted_storage_mb || 0);
  }

  const fallbackMonthlyFcfa =
    paidMb > 0 ? Math.max(1, Math.round((paidMb / config.stepMb) * config.pricePerStepFcfa)) : 0;
  const subPriceFcfa = activeSub ? convertPriceToFcfa(Number(activeSub.price_amount || 0), activeSub.currency || 'XOF') : 0;
  const monthlyPriceFcfa = paidMb > 0 ? (subPriceFcfa > 0 ? subPriceFcfa : fallbackMonthlyFcfa) : 0;

  let daysRemaining = 0;
  let daysUsed = 0;
  let remainingFraction = 0;
  let consumedCostFcfa = 0;
  let unusedCreditFcfa = 0;

  if (hasActiveSubscription && !isInfinite && Number.isFinite(endMs) && endMs > nowMs) {
    const cycleMs = subDurationDays * 24 * 60 * 60 * 1000;
    const remainingMs = Math.max(0, endMs - nowMs);
    const remainingCyclesExact = remainingMs / cycleMs;
    daysRemaining = Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
    if (remainingCyclesExact <= 1.001) {
      remainingFraction = Math.min(1, Math.max(0, remainingCyclesExact));
      daysUsed = Math.max(0, subDurationDays - daysRemaining);
      consumedCostFcfa = Math.round(monthlyPriceFcfa * (1 - remainingFraction));
      unusedCreditFcfa = Math.max(0, monthlyPriceFcfa - consumedCostFcfa);
    } else {
      // L'utilisateur a renouvelé en avance (plusieurs cycles prépayés restants) :
      // on conserve 100 % de la valeur monétaire de tous les jours prépayés !
      remainingFraction = 1;
      daysUsed = 0;
      consumedCostFcfa = 0;
      unusedCreditFcfa = Math.max(0, Math.round(remainingCyclesExact * monthlyPriceFcfa));
    }
  }

  const totalAllowedMb = Math.max(0, welcomeMb + paidMb + bonusMb);
  const usedMb = Math.round((usedBytes / (1024 * 1024)) * 100) / 100;
  const usagePercent =
    totalAllowedMb > 0 ? Math.min(100, Math.round((usedMb / totalAllowedMb) * 1000) / 10) : 0;

  return {
    welcomeMb,
    paidMb,
    bonusMb,
    totalAllowedMb,
    usedBytes,
    usedMb,
    usagePercent,
    hasActiveSubscription,
    isExpired,
    inGrace,
    isInfinite,
    subscriptionId: activeSub?.id || null,
    planId: String(activeSub?.plan_id || ''),
    planName:
      String(activeSub?.plan_name || '').trim() ||
      (paidMb > 0 ? `Stockage ${formatStorageMbFr(paidMb)}` : quotaPlanName || 'Plan Étudiant Gratuit'),
    monthlyPriceFcfa,
    currency: String(activeSub?.currency || config.primaryCurrency || 'XOF'),
    currentPeriodStart: activeSub?.current_period_start || activeSub?.started_at || null,
    currentPeriodEnd: activeSub?.current_period_end || null,
    graceUntil: activeSub?.grace_until || null,
    durationDays: subDurationDays,
    daysUsed,
    daysRemaining,
    remainingFraction,
    consumedCostFcfa,
    unusedCreditFcfa,
    renewalMode: isInfinite
      ? 'infinite'
      : String(activeSub?.renewal_mode || config.billingMode) === 'auto'
      ? 'auto'
      : 'manual',
  };
}

export function computeStorageMasterQuote(
  config: StorageMasterCardConfig,
  userState: StorageMasterUserState,
  action: 'upgrade' | 'renew',
  targetPaidMbInput?: number
): StorageMasterQuote {
  const currentPaidMb = Math.max(0, Number(userState.paidMb || 0));

  if (action === 'renew') {
    if (currentPaidMb <= 0) {
      return {
        ok: false,
        error: "Vous n'avez pas encore d'abonnement stockage actif à renouveler. Ajoutez du stockage avec le bouton +.",
        action: 'renew',
        currentPaidMb,
        targetPaidMb: currentPaidMb,
        addedMb: 0,
        addedSteps: 0,
        oldMonthlyPriceFcfa: 0,
        newMonthlyPriceFcfa: 0,
        prorataApplied: false,
        daysUsed: 0,
        daysRemaining: 0,
        consumedCostFcfa: 0,
        unusedCreditFcfa: 0,
        amountDueFcfa: 0,
        durationDays: config.durationDays,
        billingMode: config.billingMode,
      };
    }

    const renewAmount =
      userState.monthlyPriceFcfa > 0
        ? userState.monthlyPriceFcfa
        : Math.max(1, Math.round((currentPaidMb / config.stepMb) * config.pricePerStepFcfa));

    return {
      ok: true,
      action: 'renew',
      currentPaidMb,
      targetPaidMb: currentPaidMb,
      addedMb: 0,
      addedSteps: 0,
      oldMonthlyPriceFcfa: renewAmount,
      newMonthlyPriceFcfa: renewAmount,
      prorataApplied: false,
      daysUsed: userState.daysUsed,
      daysRemaining: userState.daysRemaining,
      consumedCostFcfa: 0,
      unusedCreditFcfa: 0,
      amountDueFcfa: renewAmount,
      durationDays: config.durationDays,
      billingMode: config.billingMode,
    };
  }

  const targetPaidMb = Number(targetPaidMbInput || 0);
  if (!Number.isFinite(targetPaidMb) || targetPaidMb <= currentPaidMb) {
    return {
      ok: false,
      error: 'Impossible de diminuer le stockage : sélectionnez un quota supérieur à votre stockage actuel.',
      action: 'upgrade',
      currentPaidMb,
      targetPaidMb: currentPaidMb,
      addedMb: 0,
      addedSteps: 0,
      oldMonthlyPriceFcfa: userState.monthlyPriceFcfa,
      newMonthlyPriceFcfa: userState.monthlyPriceFcfa,
      prorataApplied: false,
      daysUsed: userState.daysUsed,
      daysRemaining: userState.daysRemaining,
      consumedCostFcfa: 0,
      unusedCreditFcfa: 0,
      amountDueFcfa: 0,
      durationDays: config.durationDays,
      billingMode: config.billingMode,
    };
  }

  const addedMb = Math.round((targetPaidMb - currentPaidMb) * 100) / 100;
  const rawSteps = addedMb / config.stepMb;
  const addedSteps = Math.round(rawSteps);
  if (addedSteps < 1 || Math.abs(rawSteps - addedSteps) > 0.02) {
    return {
      ok: false,
      error: `L'augmentation doit avancer par paliers de ${config.stepValue} ${config.stepUnit === 'GB' ? 'Go' : 'Mo'}.`,
      action: 'upgrade',
      currentPaidMb,
      targetPaidMb,
      addedMb,
      addedSteps: 0,
      oldMonthlyPriceFcfa: userState.monthlyPriceFcfa,
      newMonthlyPriceFcfa: userState.monthlyPriceFcfa,
      prorataApplied: false,
      daysUsed: userState.daysUsed,
      daysRemaining: userState.daysRemaining,
      consumedCostFcfa: 0,
      unusedCreditFcfa: 0,
      amountDueFcfa: 0,
      durationDays: config.durationDays,
      billingMode: config.billingMode,
    };
  }

  const exactTargetMb = Math.round((currentPaidMb + addedSteps * config.stepMb) * 100) / 100;
  if (config.maxStorageMb > 0 && exactTargetMb > config.maxStorageMb) {
    return {
      ok: false,
      error: `Le quota maximal autorisé est de ${formatStorageMbFr(config.maxStorageMb)}.`,
      action: 'upgrade',
      currentPaidMb,
      targetPaidMb: exactTargetMb,
      addedMb: addedSteps * config.stepMb,
      addedSteps,
      oldMonthlyPriceFcfa: userState.monthlyPriceFcfa,
      newMonthlyPriceFcfa: userState.monthlyPriceFcfa,
      prorataApplied: false,
      daysUsed: userState.daysUsed,
      daysRemaining: userState.daysRemaining,
      consumedCostFcfa: 0,
      unusedCreditFcfa: 0,
      amountDueFcfa: 0,
      durationDays: config.durationDays,
      billingMode: config.billingMode,
    };
  }

  const oldMonthlyPriceFcfa =
    currentPaidMb > 0
      ? userState.monthlyPriceFcfa > 0
        ? userState.monthlyPriceFcfa
        : Math.round((currentPaidMb / config.stepMb) * config.pricePerStepFcfa)
      : 0;
  const addedMonthlyFcfa = Math.round(addedSteps * config.pricePerStepFcfa);
  const newMonthlyPriceFcfa = oldMonthlyPriceFcfa + addedMonthlyFcfa;

  const canApplyProrata = Boolean(
    config.prorataEnabled &&
      currentPaidMb > 0 &&
      userState.hasActiveSubscription &&
      !userState.isExpired &&
      !userState.isInfinite &&
      userState.unusedCreditFcfa > 0
  );
  const rawUnusedCreditFcfa = canApplyProrata ? Math.max(0, userState.unusedCreditFcfa) : 0;
  const minPayable = newMonthlyPriceFcfa >= 100 ? 100 : 1;
  const maxDeductible = Math.max(0, newMonthlyPriceFcfa - minPayable);
  const unusedCreditFcfa = Math.min(rawUnusedCreditFcfa, maxDeductible);
  const leftoverPrepaidCreditFcfa = Math.max(0, rawUnusedCreditFcfa - unusedCreditFcfa);
  const extraCoveredDays =
    leftoverPrepaidCreditFcfa > 0 && newMonthlyPriceFcfa > 0
      ? Math.floor((leftoverPrepaidCreditFcfa / newMonthlyPriceFcfa) * config.durationDays)
      : 0;
  const consumedCostFcfa = canApplyProrata ? userState.consumedCostFcfa : 0;
  const rawNet = Math.max(0, newMonthlyPriceFcfa - unusedCreditFcfa);
  const amountDueFcfa =
    newMonthlyPriceFcfa >= 100 ? Math.max(100, rawNet) : Math.max(1, rawNet);

  return {
    ok: true,
    action: 'upgrade',
    currentPaidMb,
    targetPaidMb: exactTargetMb,
    addedMb: Math.round(addedSteps * config.stepMb * 100) / 100,
    addedSteps,
    oldMonthlyPriceFcfa,
    newMonthlyPriceFcfa,
    prorataApplied: canApplyProrata && unusedCreditFcfa > 0,
    daysUsed: canApplyProrata ? userState.daysUsed : 0,
    daysRemaining: canApplyProrata ? userState.daysRemaining : 0,
    consumedCostFcfa,
    unusedCreditFcfa,
    amountDueFcfa,
    durationDays: config.durationDays + extraCoveredDays,
    billingMode: config.billingMode,
  };
}

/**
 * Calcule le tarif exact (avec prorata anti-abus) lorsqu'un utilisateur déjà abonné au stockage
 * clique sur une carte secondaire à côté (mode Booster) en milieu de mois, 1 ou plusieurs fois.
 * - Si l'utilisateur n'a pas d'abonnement actif (ou expiré / infini) : prix standard de la carte.
 * - Si la carte est à vie (infinite) : paiement unique sans prorata mensuel.
 * - Si l'utilisateur a un abonnement actif en cours de cycle :
 *   nouveau forfait mensuel = ancien mensuel + prix carte secondaire,
 *   crédit des jours non consommés déduit automatiquement, nouveau cycle complet démarré aujourd'hui.
 */
export function computeStorageBoosterQuote(
  config: StorageMasterCardConfig,
  userState: StorageMasterUserState,
  cardPriceFcfa: number,
  cardStorageMb: number,
  cardDurationDays: number,
  cardBillingMode: BillingMode
): {
  mode: 'initial_card' | 'booster';
  currentPaidMb: number;
  targetPaidMb: number;
  addedMb: number;
  oldMonthlyPriceFcfa: number;
  newMonthlyPriceFcfa: number;
  prorataApplied: boolean;
  unusedCreditFcfa: number;
  consumedCostFcfa: number;
  amountDueFcfa: number;
  durationDays: number;
} {
  const safeCardPrice = Math.max(1, Math.round(Number(cardPriceFcfa || 0)));
  const safeCardMb = Math.max(0, Number(cardStorageMb || 0));
  const safeDur = cardBillingMode === 'infinite' ? 0 : Math.max(1, Number(cardDurationDays || 30));

  const hasLivePaidPlan = Boolean(
    userState.paidMb > 0 &&
      (userState.hasActiveSubscription || userState.inGrace) &&
      !userState.isExpired
  );

  if (!hasLivePaidPlan) {
    return {
      mode: 'initial_card',
      currentPaidMb: 0,
      targetPaidMb: safeCardMb,
      addedMb: safeCardMb,
      oldMonthlyPriceFcfa: 0,
      newMonthlyPriceFcfa: safeCardPrice,
      prorataApplied: false,
      unusedCreditFcfa: 0,
      consumedCostFcfa: 0,
      amountDueFcfa: safeCardPrice,
      durationDays: safeDur,
    };
  }

  // Carte à vie ajoutée par-dessus un stockage actif : paiement unique de la carte, pas de récurrence
  if (cardBillingMode === 'infinite' || userState.isInfinite) {
    return {
      mode: 'booster',
      currentPaidMb: userState.paidMb,
      targetPaidMb: Math.round((userState.paidMb + safeCardMb) * 100) / 100,
      addedMb: safeCardMb,
      oldMonthlyPriceFcfa: userState.monthlyPriceFcfa,
      newMonthlyPriceFcfa: safeCardPrice,
      prorataApplied: false,
      unusedCreditFcfa: 0,
      consumedCostFcfa: 0,
      amountDueFcfa: safeCardPrice,
      durationDays: 0,
    };
  }

  const oldMonthlyPriceFcfa = Math.max(0, Math.round(userState.monthlyPriceFcfa || 0));
  const newMonthlyPriceFcfa = oldMonthlyPriceFcfa + safeCardPrice;
  const canApplyProrata = Boolean(
    config.prorataEnabled &&
      userState.hasActiveSubscription &&
      !userState.isExpired &&
      userState.unusedCreditFcfa > 0
  );
  const rawUnusedCreditFcfa = canApplyProrata ? Math.max(0, userState.unusedCreditFcfa) : 0;
  const minPayable = newMonthlyPriceFcfa >= 100 ? 100 : 1;
  const maxDeductible = Math.max(0, newMonthlyPriceFcfa - minPayable);
  const unusedCreditFcfa = Math.min(rawUnusedCreditFcfa, maxDeductible);
  const leftoverPrepaidCreditFcfa = Math.max(0, rawUnusedCreditFcfa - unusedCreditFcfa);
  const extraCoveredDays =
    leftoverPrepaidCreditFcfa > 0 && newMonthlyPriceFcfa > 0
      ? Math.floor((leftoverPrepaidCreditFcfa / newMonthlyPriceFcfa) * safeDur)
      : 0;
  const consumedCostFcfa = canApplyProrata ? userState.consumedCostFcfa : 0;
  const rawNet = Math.max(0, newMonthlyPriceFcfa - unusedCreditFcfa);
  const amountDueFcfa =
    newMonthlyPriceFcfa >= 100 ? Math.max(100, rawNet) : Math.max(1, rawNet);

  return {
    mode: 'booster',
    currentPaidMb: userState.paidMb,
    targetPaidMb: Math.round((userState.paidMb + safeCardMb) * 100) / 100,
    addedMb: safeCardMb,
    oldMonthlyPriceFcfa,
    newMonthlyPriceFcfa,
    prorataApplied: canApplyProrata && unusedCreditFcfa > 0,
    unusedCreditFcfa,
    consumedCostFcfa,
    amountDueFcfa,
    durationDays: safeDur + extraCoveredDays,
  };
}

// ============================================================================
// ANALYSE & PURGE FIFO DES DONNÉES PAYANTES AU-DELÀ DU QUOTA GRATUIT
// Règle d'or : les plus anciens fichiers situés dans le quota gratuit sont
// TOUJOURS protégés ; seuls les fichiers enregistrés APRÈS le quota gratuit
// (sur l'espace payant) sont ciblés si l'abonnement annulé dépasse le délai.
// ============================================================================

export function formatBytesShortFr(bytes: number): string {
  const b = Math.max(0, Number(bytes || 0));
  if (b < 1024) return `${Math.round(b)} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1).replace('.', ',')} Ko`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2).replace('.', ',')} Mo`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} Go`;
}

export interface UserStorageFileEntry {
  table: string;
  id: string;
  sizeBytes: number;
  r2Key: string;
  bucketKeys: string[];
  createdAt: string;
  sortMs: number;
}

export interface UserStorageOverflowAnalysis {
  welcomeMb: number;
  bonusMb: number;
  freeQuotaMb: number;
  freeQuotaBytes: number;
  totalUsedBytes: number;
  totalUsedMb: number;
  excessBytes: number;
  excessMb: number;
  totalFilesCount: number;
  protectedFilesCount: number;
  overflowFilesCount: number;
  overflowFiles: UserStorageFileEntry[];
  usedFormatted: string;
  welcomeFormatted: string;
  excessFormatted: string;
}

const USER_STORAGE_FILE_SOURCES: Array<{
  table: string;
  sizeCol: string;
  altSizeCol?: string;
  keyCol: string;
  bucketKeys: string[];
}> = [
  { table: 'files', sizeCol: 'size', keyCol: 'r2_key', bucketKeys: ['BUCKET_MES_FICHIERS', 'BUCKET'] },
  { table: 'video_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET_VIDEOS', 'BUCKET'] },
  { table: 'audio_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET_AUDIO', 'BUCKET'] },
  { table: 'image_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET_IMAGES', 'BUCKET'] },
  { table: 'document_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET_DOCUMENTS', 'BUCKET'] },
  { table: 'classeur_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET_CLASSEUR', 'BUCKET'] },
  { table: 'study_files', sizeCol: 'size_bytes', altSizeCol: 'size', keyCol: 'r2_key', bucketKeys: ['BUCKET'] },
  { table: 'download_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET_DOWNLOADS', 'BUCKET'] },
  { table: 'secure_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET_SECURE', 'BUCKET'] },
  { table: 'trash_files', sizeCol: 'size_bytes', keyCol: 'r2_key', bucketKeys: ['BUCKET'] },
];

function parseSqliteDateMs(raw: unknown, fallbackSeq: number): number {
  const s = String(raw || '').trim();
  if (!s) return fallbackSeq;
  const iso = s.includes('T') ? s : s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : fallbackSeq;
}

export async function analyzeUserStorageOverflow(
  db: any,
  userId: string
): Promise<UserStorageOverflowAnalysis> {
  let welcomeMb = 100;
  let bonusMb = 0;

  const globalCfg: any = await db
    .prepare(
      "SELECT default_welcome_total_mb, welcome_storage_mb FROM storage_global_config WHERE id IN ('global', 'default') ORDER BY updated_at DESC LIMIT 1"
    )
    .first()
    .catch(() => null);
  if (globalCfg) {
    welcomeMb = Number(globalCfg.default_welcome_total_mb ?? globalCfg.welcome_storage_mb ?? 100);
  }

  const quotaRow: any = await db
    .prepare('SELECT welcome_total_mb, bonus_total_mb FROM user_storage_quotas WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first()
    .catch(() => null);
  if (quotaRow) {
    if (quotaRow.welcome_total_mb !== null && quotaRow.welcome_total_mb !== undefined) {
      welcomeMb = Number(quotaRow.welcome_total_mb);
    }
    bonusMb = Math.max(0, Number(quotaRow.bonus_total_mb || 0));
  }

  const freeQuotaMb = Math.max(0, welcomeMb + bonusMb);
  const freeQuotaBytes = Math.round(freeQuotaMb * 1024 * 1024);

  const allFiles: UserStorageFileEntry[] = [];
  let seq = 0;
  for (const src of USER_STORAGE_FILE_SOURCES) {
    let rows: any[] = [];
    try {
      const res = await db
        .prepare(
          `SELECT id, COALESCE(${src.sizeCol}, 0) AS sz, COALESCE(${src.keyCol}, '') AS rk, created_at
           FROM ${src.table}
           WHERE user_id = ?
           ORDER BY created_at ASC`
        )
        .bind(userId)
        .all();
      rows = res?.results || [];
    } catch {
      if (src.altSizeCol) {
        try {
          const res2 = await db
            .prepare(
              `SELECT id, COALESCE(${src.altSizeCol}, 0) AS sz, COALESCE(${src.keyCol}, '') AS rk, created_at
               FROM ${src.table}
               WHERE user_id = ?
               ORDER BY created_at ASC`
            )
            .bind(userId)
            .all();
          rows = res2?.results || [];
        } catch {
          rows = [];
        }
      }
    }
    for (const r of rows) {
      seq++;
      const sz = Math.max(0, Number(r.sz || 0));
      allFiles.push({
        table: src.table,
        id: String(r.id || ''),
        sizeBytes: sz,
        r2Key: String(r.rk || ''),
        bucketKeys: src.bucketKeys,
        createdAt: String(r.created_at || ''),
        sortMs: parseSqliteDateMs(r.created_at, seq),
      });
    }
  }

  // Tri chronologique strict : les plus anciens (dans l'espace gratuit) en premier !
  allFiles.sort((a, b) => a.sortMs - b.sortMs);

  let runningBytes = 0;
  let filesSumBytes = 0;
  let protectedFilesCount = 0;
  const overflowFiles: UserStorageFileEntry[] = [];

  for (const f of allFiles) {
    filesSumBytes += f.sizeBytes;
    if (runningBytes + f.sizeBytes <= freeQuotaBytes) {
      runningBytes += f.sizeBytes;
      protectedFilesCount++;
    } else {
      overflowFiles.push(f);
    }
  }

  let usageTableBytes = 0;
  const usageRow: any = await db
    .prepare('SELECT total_bytes_used, r2_bytes_used, d1_bytes_used FROM user_storage_usage WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first()
    .catch(() => null);
  if (usageRow) {
    usageTableBytes = Math.max(
      0,
      Number(usageRow.total_bytes_used ?? (Number(usageRow.r2_bytes_used || 0) + Number(usageRow.d1_bytes_used || 0)))
    );
  }

  const totalUsedBytes = Math.max(filesSumBytes, usageTableBytes);
  const excessBytes = Math.max(0, totalUsedBytes - freeQuotaBytes);
  const totalUsedMb = Math.round((totalUsedBytes / (1024 * 1024)) * 100) / 100;
  const excessMb = Math.round((excessBytes / (1024 * 1024)) * 100) / 100;

  return {
    welcomeMb,
    bonusMb,
    freeQuotaMb,
    freeQuotaBytes,
    totalUsedBytes,
    totalUsedMb,
    excessBytes,
    excessMb,
    totalFilesCount: allFiles.length,
    protectedFilesCount,
    overflowFilesCount: overflowFiles.length,
    overflowFiles,
    usedFormatted: formatBytesShortFr(totalUsedBytes),
    welcomeFormatted: formatStorageMbFr(freeQuotaMb),
    excessFormatted: formatBytesShortFr(excessBytes),
  };
}

/**
 * Supprime UNIQUEMENT les fichiers enregistrés après l'espace gratuit (espace payant)
 * en R2 + D1, sans jamais toucher aux premiers fichiers protégés dans le quota gratuit.
 */
export async function purgeUserPaidOverflowFiles(
  db: any,
  rawEnv: Record<string, any>,
  userId: string
): Promise<{
  purgedCount: number;
  purgedBytes: number;
  purgedFormatted: string;
  remainingBytes: number;
  welcomeFormatted: string;
}> {
  const analysis = await analyzeUserStorageOverflow(db, userId);
  if (analysis.excessBytes <= 0 || analysis.overflowFiles.length === 0) {
    return {
      purgedCount: 0,
      purgedBytes: 0,
      purgedFormatted: '0 o',
      remainingBytes: analysis.totalUsedBytes,
      welcomeFormatted: analysis.welcomeFormatted,
    };
  }

  let purgedCount = 0;
  let purgedBytes = 0;

  for (const f of analysis.overflowFiles) {
    // 1. Suppression physique R2 (si clé R2 présente et bucket configuré)
    if (f.r2Key && rawEnv) {
      for (const bKey of f.bucketKeys) {
        const bucket = rawEnv[bKey];
        if (bucket && typeof bucket.delete === 'function') {
          try {
            await bucket.delete(f.r2Key);
            break;
          } catch {}
        }
      }
    }
    // 2. Suppression métadonnées D1
    try {
      await db
        .prepare(`DELETE FROM ${f.table} WHERE id = ? AND user_id = ?`)
        .bind(f.id, userId)
        .run();
      purgedCount++;
      purgedBytes += f.sizeBytes;
    } catch {}
  }

  // 3. Recalculer user_storage_usage pour refléter immédiatement la libération d'espace
  if (purgedBytes > 0) {
    await db
      .prepare(
        `UPDATE user_storage_usage
         SET total_bytes_used = MAX(0, COALESCE(total_bytes_used, 0) - ?),
             r2_bytes_used = MAX(0, COALESCE(r2_bytes_used, 0) - ?),
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ?`
      )
      .bind(purgedBytes, purgedBytes, userId)
      .run()
      .catch(() => {});
  }

  return {
    purgedCount,
    purgedBytes,
    purgedFormatted: formatBytesShortFr(purgedBytes),
    remainingBytes: Math.max(0, analysis.totalUsedBytes - purgedBytes),
    welcomeFormatted: analysis.welcomeFormatted,
  };
}

// ============================================================================
// CALCUL EXACT DES FRAIS RÉSEAU/CARTE & REMBOURSEMENT AUTOMATIQUE PARTIEL
// ============================================================================

export async function extractExactGatewayFeeFromTx(
  db: any,
  txRow: any,
  rawEnv?: Record<string, any>,
  fetchFn?: typeof fetch
): Promise<{ feeMajor: number; source: 'exact' | 'estimated'; feeRatePct: number }> {
  const paidMajor = Math.max(0, Number(txRow?.paid_amount || txRow?.expected_amount || 0));
  if (paidMajor <= 0) {
    return { feeMajor: 0, source: 'exact', feeRatePct: 0 };
  }

  // 1. Déjà indexé dans payment_transactions.gateway_fee_amount
  const cachedFee = Number(txRow?.gateway_fee_amount || 0);
  if (Number.isFinite(cachedFee) && cachedFee > 0) {
    return {
      feeMajor: Math.ceil(cachedFee),
      source: 'exact',
      feeRatePct: Math.round((cachedFee / paidMajor) * 10000) / 100,
    };
  }

  // 2. Lire le champ officiel `fees` (en sous-unités ×100) dans `raw_verify_json`
  if (txRow?.raw_verify_json) {
    try {
      const parsed = JSON.parse(String(txRow.raw_verify_json));
      const feesMinor = Number(parsed?.fees || 0);
      if (Number.isFinite(feesMinor) && feesMinor > 0) {
        const feeMajor = Math.ceil(feesMinor / 100);
        if (db && txRow.reference) {
          await db
            .prepare('UPDATE payment_transactions SET gateway_fee_amount = ? WHERE reference = ?')
            .bind(feeMajor, String(txRow.reference))
            .run()
            .catch(() => {});
        }
        return {
          feeMajor,
          source: 'exact',
          feeRatePct: Math.round((feeMajor / paidMajor) * 10000) / 100,
        };
      }
    } catch {}
  }

  // 3. Requête directe Paystack /transaction/verify/:ref si disponible pour obtenir le montant exact au franc près
  const secretKey = rawEnv ? getPaystackSecretKey(rawEnv) : '';
  const ref = String(txRow?.reference || '').trim();
  if (secretKey && ref && String(txRow?.provider || 'paystack') === 'paystack' && fetchFn) {
    try {
      const psRes = await fetchFn(`${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(ref)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      const psJson: any = await psRes.json().catch(() => null);
      const feesMinor = Number(psJson?.data?.fees || 0);
      if (psRes.ok && psJson?.status && Number.isFinite(feesMinor) && feesMinor > 0) {
        const feeMajor = Math.ceil(feesMinor / 100);
        if (db) {
          await db
            .prepare('UPDATE payment_transactions SET gateway_fee_amount = ? WHERE reference = ?')
            .bind(feeMajor, ref)
            .run()
            .catch(() => {});
        }
        return {
          feeMajor,
          source: 'exact',
          feeRatePct: Math.round((feeMajor / paidMajor) * 10000) / 100,
        };
      }
    } catch {}
  }

  // 4. Estimation de secours selon le canal (Côte d'Ivoire XOF : ~1.95%-2% Mobile Money, ~3.2%-3.8% Carte)
  const channel = String(txRow?.channel || '').toLowerCase();
  const net = String(txRow?.network_label || '').toLowerCase();
  const isCard = channel === 'card' || net.includes('visa') || net.includes('master') || net.includes('carte');
  const ratePct = isCard ? 3.5 : 2.0;
  const est = Math.ceil((paidMajor * ratePct) / 100);
  return { feeMajor: est, source: 'estimated', feeRatePct: ratePct };
}

export async function computeCancellationRefundCalculation(params: {
  db: any;
  rawEnv: Record<string, any>;
  fetchFn: typeof fetch;
  subscriptionId: string;
  cancelScope?: 'full_cancel' | 'revert_upgrade';
  paymentReference?: string;
  restorePaidMb?: number;
  restoreMonthlyPrice?: number;
}): Promise<{ ok: true; preview: any } | { ok: false; error: string }> {
  const { db, rawEnv, fetchFn, subscriptionId } = params;
  const sub: any = await db
    .prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1')
    .bind(subscriptionId)
    .first()
    .catch(() => null);
  if (!sub) return { ok: false, error: 'Abonnement introuvable.' };

  const userId = String(sub.user_id);
  const productType = String(sub.product_type || 'storage') as PaymentProductType;
  const cancelScope: 'full_cancel' | 'revert_upgrade' =
    params.cancelScope === 'revert_upgrade' && productType === 'storage' ? 'revert_upgrade' : 'full_cancel';

  // Transactions payées récentes de cet utilisateur pour ce service
  const txListRes = await db
    .prepare(
      `SELECT id, reference, product_type, product_id, product_name, app_key, paid_amount, expected_amount,
              currency, provider, channel, network_label, gateway_fee_amount, raw_verify_json,
              granted_storage_mb, target_storage_mb, recurring_price_amount, master_action,
              granted_ai_credits, duration_days, fulfilled_at, created_at
       FROM payment_transactions
       WHERE user_id = ? AND product_type = ? AND status = 'paid'
       ORDER BY COALESCE(fulfilled_at, created_at) DESC
       LIMIT 15`
    )
    .bind(userId, productType)
    .all()
    .catch(() => ({ results: [] }));

  const paidTransactions: any[] = txListRes.results || [];
  let selectedTx: any = null;
  if (params.paymentReference) {
    selectedTx =
      paidTransactions.find((t) => String(t.reference) === String(params.paymentReference)) ||
      (await db
        .prepare('SELECT * FROM payment_transactions WHERE reference = ? AND user_id = ? LIMIT 1')
        .bind(String(params.paymentReference), userId)
        .first()
        .catch(() => null));
  }
  if (!selectedTx && sub.last_transaction_ref) {
    selectedTx = paidTransactions.find((t) => String(t.reference) === String(sub.last_transaction_ref)) || null;
  }
  if (!selectedTx && paidTransactions.length > 0) {
    selectedTx = paidTransactions[0];
  }

  const paidAmount = Math.max(
    0,
    Math.round(Number(selectedTx?.paid_amount || selectedTx?.expected_amount || sub.price_amount || 0))
  );
  const currency = String(selectedTx?.currency || sub.currency || 'XOF').toUpperCase();
  const durationDays = Math.max(1, Number(selectedTx?.duration_days || sub.duration_days || 30));

  // Calcul exact des frais bancaires / réseau prélevés sur cette transaction
  const feeInfo = selectedTx
    ? await extractExactGatewayFeeFromTx(db, selectedTx, rawEnv, fetchFn)
    : { feeMajor: Math.ceil((paidAmount * 2.0) / 100), source: 'estimated' as const, feeRatePct: 2.0 };

  const nowMs = Date.now();
  const baseDateRaw =
    cancelScope === 'revert_upgrade'
      ? selectedTx?.fulfilled_at || selectedTx?.created_at || sub.current_period_start
      : sub.current_period_start || selectedTx?.fulfilled_at || sub.started_at;
  const startMs = parseSqliteDateMs(baseDateRaw, nowMs);
  const elapsedMs = Math.max(0, nowMs - startMs);
  const daysUsed = Math.min(durationDays, Math.floor(elapsedMs / (24 * 60 * 60 * 1000)));

  let consumedDeduction = 0;
  let creditsTotal = 0;
  let creditsConsumed = 0;

  if (productType === 'ai') {
    creditsTotal = Math.max(0, Number(selectedTx?.granted_ai_credits || sub.granted_ai_credits || 0));
    const aiRow: any = await db
      .prepare('SELECT purchased_remaining, credits_balance FROM user_ai_credits WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const purchasedRem = Math.max(0, Number(aiRow?.purchased_remaining ?? aiRow?.credits_balance ?? 0));
    if (creditsTotal > 0) {
      const remainingFromPack = Math.min(creditsTotal, purchasedRem);
      creditsConsumed = Math.max(0, Math.round((creditsTotal - remainingFromPack) * 100) / 100);
      const ratioConsumed = Math.min(1, creditsConsumed / creditsTotal);
      consumedDeduction = Math.round(paidAmount * ratioConsumed);
    } else {
      consumedDeduction = Math.round((paidAmount * daysUsed) / durationDays);
    }
  } else {
    consumedDeduction =
      daysUsed <= 0 ? 0 : Math.min(paidAmount, Math.round((paidAmount * daysUsed) / durationDays));
  }

  const netRefundAmount = Math.max(0, Math.round(paidAmount - consumedDeduction - feeInfo.feeMajor));

  // Pour revert_upgrade sur Stockage : déduire automatiquement le forfait précédent de l'utilisateur
  let currentPaidMb = Math.max(0, Number(sub.granted_storage_mb || 0));
  let suggestedRestorePaidMb = 0;
  let suggestedRestoreMonthlyPrice = 0;
  let suggestedRestorePlanName = '';
  let overflowPreview: any = null;

  const masterCfg = await readStorageMasterCardConfig(db);
  const policy = await resolveEffectiveBillingPolicy(db, {
    productType,
    appKey: sub.app_key,
    subscriptionId,
  });

  if (productType === 'storage') {
    const uState = await readStorageMasterUserState(db, userId, masterCfg);
    currentPaidMb = uState.paidMb;

    if (cancelScope === 'revert_upgrade') {
      // Chercher la transaction payée juste AVANT la transaction d'augmentation sélectionnée
      const selIdx = selectedTx
        ? paidTransactions.findIndex((t) => String(t.reference) === String(selectedTx.reference))
        : 0;
      const prevTx = selIdx >= 0 ? paidTransactions[selIdx + 1] : null;
      const addedByUpgrade = Math.max(0, Number(selectedTx?.granted_storage_mb || 0));

      if (params.restorePaidMb !== undefined && params.restorePaidMb !== null) {
        suggestedRestorePaidMb = Math.max(0, Number(params.restorePaidMb));
      } else if (prevTx && Number(prevTx.target_storage_mb || prevTx.granted_storage_mb || 0) > 0) {
        suggestedRestorePaidMb = Math.max(0, Number(prevTx.target_storage_mb || prevTx.granted_storage_mb || 0));
      } else if (addedByUpgrade > 0 && currentPaidMb > addedByUpgrade) {
        suggestedRestorePaidMb = Math.max(0, currentPaidMb - addedByUpgrade);
      } else {
        suggestedRestorePaidMb = Math.max(0, Math.floor(currentPaidMb / 2));
      }

      if (params.restoreMonthlyPrice !== undefined && params.restoreMonthlyPrice !== null) {
        suggestedRestoreMonthlyPrice = Math.max(0, Math.round(Number(params.restoreMonthlyPrice)));
      } else if (prevTx && Number(prevTx.recurring_price_amount || prevTx.paid_amount || 0) > 0) {
        suggestedRestoreMonthlyPrice = Math.round(Number(prevTx.recurring_price_amount || prevTx.paid_amount || 0));
      } else if (suggestedRestorePaidMb > 0) {
        suggestedRestoreMonthlyPrice = Math.max(
          1,
          Math.round((suggestedRestorePaidMb / Math.max(1, masterCfg.stepMb)) * masterCfg.pricePerStepFcfa)
        );
      }

      suggestedRestorePlanName =
        suggestedRestorePaidMb > 0
          ? `Stockage ${formatStorageMbFr(suggestedRestorePaidMb)} (${suggestedRestoreMonthlyPrice.toLocaleString('fr-FR')} FCFA/mois)`
          : 'Plan Étudiant Gratuit';
    }

    const rawOverflow = await analyzeUserStorageOverflow(db, userId);
    const futureQuotaBytes =
      cancelScope === 'revert_upgrade'
        ? rawOverflow.freeQuotaBytes + Math.round(suggestedRestorePaidMb * 1024 * 1024)
        : rawOverflow.freeQuotaBytes;
    const futureExcessBytes = Math.max(0, rawOverflow.totalUsedBytes - futureQuotaBytes);
    overflowPreview = {
      usedBytes: rawOverflow.totalUsedBytes,
      usedFormatted: rawOverflow.usedFormatted,
      freeQuotaMb: rawOverflow.freeQuotaMb,
      welcomeFormatted: rawOverflow.welcomeFormatted,
      futureQuotaMb: Math.round((futureQuotaBytes / (1024 * 1024)) * 100) / 100,
      excessBytes: futureExcessBytes,
      excessFormatted: formatBytesShortFr(futureExcessBytes),
      hasOverflow: futureExcessBytes > 0,
      protectedFilesCount: rawOverflow.protectedFilesCount,
      overflowFilesCount: cancelScope === 'full_cancel' ? rawOverflow.overflowFilesCount : 0,
    };
  }

  return {
    ok: true,
    preview: {
      subscriptionId: String(sub.id),
      userId,
      userName: String(sub.user_name || ''),
      userEmail: String(sub.user_email || ''),
      productType,
      appKey: String(sub.app_key || ''),
      appName: String(sub.app_name || ''),
      planName: String(sub.plan_name || ''),
      cancelScope,
      paymentReference: String(selectedTx?.reference || ''),
      paymentNetworkLabel: String(selectedTx?.network_label || sub.last_network_label || ''),
      paymentChannel: String(selectedTx?.channel || sub.last_channel || ''),
      paymentProvider: String(selectedTx?.provider || 'paystack'),
      paidAmount,
      currency,
      daysUsed,
      durationDays,
      creditsTotal,
      creditsConsumed,
      consumedDeduction,
      gatewayFeeAmount: feeInfo.feeMajor,
      gatewayFeeSource: feeInfo.source,
      gatewayFeeRatePct: feeInfo.feeRatePct,
      netRefundAmount,
      currentPaidMb,
      suggestedRestorePaidMb,
      suggestedRestoreMonthlyPrice,
      suggestedRestorePlanName,
      defaultRetentionDays: policy.dataRetentionGraceDays,
      overflowPreview,
      transactions: paidTransactions.map((t) => ({
        reference: String(t.reference || ''),
        productName: String(t.product_name || ''),
        masterAction: String(t.master_action || ''),
        paidAmount: Number(t.paid_amount || t.expected_amount || 0),
        currency: String(t.currency || 'XOF'),
        channel: String(t.channel || ''),
        networkLabel: String(t.network_label || ''),
        grantedStorageMb: Number(t.granted_storage_mb || 0),
        targetStorageMb: Number(t.target_storage_mb || 0),
        recurringPriceAmount: Number(t.recurring_price_amount || 0),
        grantedAiCredits: Number(t.granted_ai_credits || 0),
        fulfilledAt: t.fulfilled_at || t.created_at || null,
      })),
    },
  };
}

async function triggerAutomaticPaystackRefund(params: {
  rawEnv: Record<string, any>;
  fetchFn: typeof fetch;
  reference: string;
  netRefundAmount: number;
  currency: string;
  customerNote: string;
  merchantNote: string;
}): Promise<{
  ok: boolean;
  status: 'refunded' | 'refund_processing' | 'manual_refund_required';
  refundId: string;
  paystackStatus: string;
  error: string;
}> {
  const { rawEnv, fetchFn, reference, netRefundAmount, currency, customerNote, merchantNote } = params;
  if (netRefundAmount <= 0) {
    return {
      ok: true,
      status: 'refunded',
      refundId: 'zero_net',
      paystackStatus: 'processed',
      error: '',
    };
  }
  const secretKey = getPaystackSecretKey(rawEnv);
  if (!secretKey || !reference) {
    return {
      ok: false,
      status: 'manual_refund_required',
      refundId: '',
      paystackStatus: '',
      error: !reference
        ? 'Aucune référence de transaction en ligne associée (remboursement manuel requis).'
        : 'Clé passerelle de paiement non configurée sur le serveur.',
    };
  }

  // Règle officielle Paystack Create Refund : montant toujours en sous-unités (×100 y compris pour XOF)
  const amountMinor = toPaystackAmountMinor(netRefundAmount);
  try {
    const resp = await fetchFn(`${PAYSTACK_API_BASE}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transaction: reference,
        amount: amountMinor,
        currency: String(currency || 'XOF').toUpperCase(),
        customer_note: customerNote.slice(0, 240),
        merchant_note: merchantNote.slice(0, 240),
      }),
    });
    const json: any = await resp.json().catch(() => null);
    if (resp.ok && json?.status) {
      const psSt = String(json?.data?.status || 'pending').toLowerCase();
      return {
        ok: true,
        status: psSt === 'processed' ? 'refunded' : 'refund_processing',
        refundId: String(json?.data?.id || ''),
        paystackStatus: psSt,
        error: '',
      };
    }
    return {
      ok: false,
      status: 'manual_refund_required',
      refundId: '',
      paystackStatus: String(json?.data?.status || 'failed'),
      error: String(json?.message || `Refus passerelle HTTP ${resp.status}`),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 'manual_refund_required',
      refundId: '',
      paystackStatus: 'network_error',
      error: String(err?.message || 'Erreur réseau lors du remboursement automatique.'),
    };
  }
}

// ============================================================================
// LIVRAISON ATOMIQUE ANTI-DOUBLE CRÉDIT (STORAGE / AI / APPS)
// ============================================================================

async function loadSubscriptionBundleForTx(db: any, txRow: any): Promise<{
  subscription: any | null;
  paymentMethod: any | null;
  renewalUiConfig: {
    renewalMode: RenewalMode;
    canChooseAutoOnSuccessScreen: boolean;
    defaultSelectedMode: RenewalMode;
    isInfinite: boolean;
    planAllowsAuto: boolean;
    planAllowsManual: boolean;
    hasReusableCard: boolean;
  };
}> {
  const subId = String(txRow?.subscription_id || '').trim();
  const sub: any = subId
    ? await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subId).first().catch(() => null)
    : await db
        .prepare('SELECT * FROM active_subscriptions WHERE last_transaction_ref = ? ORDER BY updated_at DESC LIMIT 1')
        .bind(String(txRow?.reference || ''))
        .first()
        .catch(() => null);

  let pmRow: any = null;
  if (sub?.payment_method_id) {
    pmRow = await db
      .prepare('SELECT * FROM user_payment_methods WHERE id = ? AND is_active = 1 LIMIT 1')
      .bind(String(sub.payment_method_id))
      .first()
      .catch(() => null);
  }
  const isInfinite = Number(sub?.is_infinite) === 1 || String(txRow?.billing_mode) === 'infinite';
  const planAllowsAuto = Number(sub?.plan_allows_auto) === 1;
  const planAllowsManual = sub ? Number(sub.plan_allows_manual) === 1 : !isInfinite;
  const hasReusableCard = Boolean(pmRow && Number(pmRow.reusable) === 1);
  const renewalMode = (sub?.renewal_mode || (isInfinite ? 'infinite' : 'manual')) as RenewalMode;

  return {
    subscription: sub
      ? {
          ...sub,
          countdown: computeSubscriptionCountdown(sub.current_period_end, sub.is_infinite, sub.grace_until),
        }
      : null,
    paymentMethod: maskPaymentMethodForClient(pmRow),
    renewalUiConfig: {
      renewalMode,
      canChooseAutoOnSuccessScreen:
        !isInfinite &&
        planAllowsAuto &&
        hasReusableCard &&
        (String(txRow?.channel || sub?.last_channel || '') === 'card' || renewalMode === 'auto'),
      defaultSelectedMode: renewalMode,
      isInfinite,
      planAllowsAuto,
      planAllowsManual,
      hasReusableCard,
    },
  };
}

async function fulfillPaidTransaction(
  db: any,
  txRow: any,
  paystackData: any,
  runtimeOpts?: { rawEnv?: Record<string, any>; fetchFn?: typeof fetch }
): Promise<{
  alreadyFulfilled: boolean;
  transaction: any;
  deliverySummary: string;
  subscription: any | null;
  paymentMethod: any | null;
  renewalUiConfig: any;
}> {
  const nowIso = new Date().toISOString();
  const paidMinor = Number(paystackData?.amount || txRow.expected_amount_minor || 0);
  const paidMajor = Math.round((paidMinor / 100) * 100) / 100;
  const { channel, networkLabel } = extractPaystackNetworkLabel(paystackData);
  const auth = paystackData?.authorization || {};
  const authCode = String(auth?.authorization_code || '');
  const reusable = auth?.reusable === true ? 1 : 0;
  const paystackTxId = String(paystackData?.id || '');
  const subCode = String(
    paystackData?.subscription_code ||
      paystackData?.plan_object?.plan_code ||
      txRow.paystack_subscription_code ||
      ''
  );

  const rawGatewayFeesMinor = Number(paystackData?.fees || 0);
  const gatewayFeeMajor =
    Number.isFinite(rawGatewayFeesMinor) && rawGatewayFeesMinor > 0
      ? Math.ceil(rawGatewayFeesMinor / 100)
      : 0;

  // ANTI-REJEU POST-REMBOURSEMENT / LITIGE : une transaction remboursée, contestée, annulée ou révoquée ne peut JAMAIS être re-livrée
  const currentTxStatus = String(txRow.status || '').toLowerCase().trim();
  if (['refunded', 'disputed', 'cancelled', 'revoked'].includes(currentTxStatus)) {
    const bundle = await loadSubscriptionBundleForTx(db, txRow);
    return {
      alreadyFulfilled: true,
      transaction: txRow,
      deliverySummary: `Transaction déjà clôturée (${currentTxStatus}) — livraison refusée.`,
      ...bundle,
    };
  }

  // VERROU ATOMIQUE D1 : seul l'appel qui fait passer status de 'pending'/'initialized' -> 'paid' (avec fulfilled_at IS NULL) livre la marchandise !
  const lockRes = await db
    .prepare(
      `UPDATE payment_transactions
       SET status = 'paid',
           paid_amount = ?,
           paid_amount_minor = ?,
           gateway_fee_amount = ?,
           channel = ?,
           network_label = ?,
           paystack_tx_id = ?,
           paystack_authorization_code = ?,
           paystack_subscription_code = CASE WHEN ? != '' THEN ? ELSE paystack_subscription_code END,
           reusable = ?,
           fulfilled_at = ?,
           raw_verify_json = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE reference = ? AND status IN ('pending', 'initialized') AND fulfilled_at IS NULL`
    )
    .bind(
      paidMajor,
      paidMinor,
      gatewayFeeMajor,
      channel,
      networkLabel,
      paystackTxId,
      authCode,
      subCode,
      subCode,
      reusable,
      nowIso,
      JSON.stringify(paystackData || {}).slice(0, 16000),
      txRow.reference
    )
    .run();

  const changedRows = Number(lockRes?.meta?.changes || 0);
  if (changedRows === 0) {
    const existing = await db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .bind(txRow.reference)
      .first();
    const bundle = await loadSubscriptionBundleForTx(db, existing || txRow);
    return {
      alreadyFulfilled: true,
      transaction: existing || txRow,
      deliverySummary: 'Transaction déjà validée et livrée.',
      ...bundle,
    };
  }

  const userId = String(txRow.user_id);
  const billingMode = normalizeBillingMode(txRow.billing_mode);
  const durationDays = normalizeDurationDays(txRow.duration_days, billingMode);
  let deliverySummary = 'Paiement confirmé.';
  let grantedStorageMb = 0;
  let grantedAiCredits = 0;
  let entitlementExpiresAt: string | null = null;
  let loadedPlanRow: any = null;
  let resolvedAppKey = sanitizeAppKey(txRow.app_key || txRow.product_type || '');
  let resolvedAppName = String(txRow.app_name || '');

  let masterRecurringPriceOverride: number | null = null;
  let masterGrantedStorageOverride: number | null = null;
  let masterPlanNameOverride: string | null = null;
  let downgradeEmailExtraData: Record<string, any> | null = null;

  if (txRow.product_type === 'storage') {
    const masterAction = String(txRow.master_action || '').trim();
    const isMasterTx =
      txRow.product_id === 'storage_master_upgrade' ||
      txRow.product_id === 'storage_master_renew' ||
      txRow.product_id === 'storage_master_downgrade' ||
      masterAction === 'upgrade' ||
      masterAction === 'renew' ||
      masterAction === 'downgrade';

    const plan: any = !isMasterTx
      ? await db
          .prepare('SELECT * FROM storage_subscription_plans WHERE id = ? LIMIT 1')
          .bind(txRow.product_id)
          .first()
          .catch(() => null)
      : null;
    loadedPlanRow = plan;
    resolvedAppKey = 'storage';
    resolvedAppName = 'Stockage Cloud';

    const existingStorageSub: any = await db
      .prepare(
        `SELECT * FROM active_subscriptions
         WHERE user_id = ? AND product_type = 'storage'
         ORDER BY updated_at DESC LIMIT 1`
      )
      .bind(userId)
      .first()
      .catch(() => null);

    const currentQuota: any = await db
      .prepare('SELECT * FROM user_storage_quotas WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const currentPaid = currentQuota ? Math.max(0, Number(currentQuota.paid_total_mb || 0)) : 0;
    const wTotal = currentQuota ? Number(currentQuota.welcome_total_mb || 100) : 100;

    let newPaid = currentPaid;
    let newRecurringPrice = Number(txRow.recurring_price_amount || 0);
    const txTargetMb = Math.max(0, Number(txRow.target_storage_mb || 0));

    const prevActiveRecurring =
      existingStorageSub && ['active', 'grace'].includes(String(existingStorageSub.status || ''))
        ? Math.max(0, Number(existingStorageSub.price_amount || 0))
        : 0;
    const isExistingStorageAlive = Boolean(
      existingStorageSub &&
        (['active', 'grace'].includes(String(existingStorageSub.status || '')) &&
          (Number(existingStorageSub.is_infinite) === 1 ||
            !existingStorageSub.current_period_end ||
            Date.parse(String(existingStorageSub.current_period_end)) > Date.now() ||
            String(existingStorageSub.status) === 'grace'))
    );

    if (masterAction === 'downgrade' || txRow.product_id === 'storage_master_downgrade') {
      // Réduction de stockage (prorata consommé réglé -> bascule automatique vers le nouveau quota et prix mensuel réduit)
      const dgId = String(txRow.downgrade_request_id || '').trim();
      const dgRow: any = dgId
        ? await db
            .prepare('SELECT * FROM storage_downgrade_requests WHERE id = ? LIMIT 1')
            .bind(dgId)
            .first()
            .catch(() => null)
        : null;
      const prevPaidForLabel = dgRow ? Number(dgRow.current_paid_mb || currentPaid) : currentPaid;
      newPaid = Math.max(0, Number(dgRow?.target_paid_mb ?? txTargetMb));
      newRecurringPrice = Math.max(0, Number(dgRow?.target_monthly_price ?? newRecurringPrice));
      grantedStorageMb = 0;
      entitlementExpiresAt = computeEntitlementExpiration(billingMode, durationDays, null);
      masterPlanNameOverride =
        newPaid > 0 ? `Stockage ${formatStorageMbFr(newPaid)}` : 'Plan Étudiant Gratuit';
      deliverySummary = `Réduction de stockage appliquée : ${formatStorageMbFr(prevPaidForLabel)} → ${formatStorageMbFr(newPaid)} (${newRecurringPrice.toLocaleString('fr-FR')} FCFA/mois).`;

      if (dgId) {
        await db
          .prepare(
            `UPDATE storage_downgrade_requests
             SET status = 'completed',
                 payment_reference = ?,
                 paid_at = ?,
                 applied_at = ?,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`
          )
          .bind(txRow.reference, nowIso, nowIso, dgId)
          .run()
          .catch(() => {});
      }

      downgradeEmailExtraData = {
        downgradeRequestId: dgId,
        currentStorageLabel: formatStorageMbFr(prevPaidForLabel),
        targetStorageLabel: newPaid > 0 ? formatStorageMbFr(newPaid) : 'Plan Gratuit (0 Mo payant)',
        targetMonthlyPrice: newRecurringPrice,
        consumedProrataAmount: paidMajor,
      };

      await insertBillingInAppNotification(
        db,
        userId,
        '✅ Changement de stockage confirmé',
        `Votre consommation prorata (${Math.round(paidMajor).toLocaleString('fr-FR')} FCFA) a été validée. Votre abonnement est passé de ${formatStorageMbFr(prevPaidForLabel)} à ${formatStorageMbFr(newPaid)} (${Math.round(newRecurringPrice).toLocaleString('fr-FR')} FCFA/mois).`,
        dgId || txRow.reference,
        'billing_downgrade_completed'
      );
    } else if (masterAction === 'renew' || txRow.product_id === 'storage_master_renew') {
      // Renouvellement pur : on conserve le quota actuel SANS le doubler, on prolonge la date d'échéance !
      grantedStorageMb = 0;
      newPaid = currentPaid > 0 ? currentPaid : Math.max(0, txTargetMb);
      if (newRecurringPrice <= 0) newRecurringPrice = prevActiveRecurring > 0 ? prevActiveRecurring : paidMajor;
      const baseEnd =
        existingStorageSub?.status === 'active' ? existingStorageSub.current_period_end : null;
      entitlementExpiresAt = computeEntitlementExpiration(billingMode, durationDays, baseEnd);
      masterPlanNameOverride = `Stockage ${formatStorageMbFr(newPaid)}`;
      deliverySummary = `Abonnement stockage (${formatStorageMbFr(newPaid)}) renouvelé avec succès.`;
    } else if (masterAction === 'upgrade' || txRow.product_id === 'storage_master_upgrade') {
      // Montée en gamme Carte Maîtresse : remplace l'ancien forfait principal (avec prorata déjà déduit au paiement)
      const addedMb = Math.max(0, Number(txRow.granted_storage_mb || 0));
      if (txTargetMb > currentPaid) {
        newPaid = txTargetMb;
      } else {
        // Réconciliation sûre si 2 onglets d'upgrade ont été payés en parallèle
        newPaid = currentPaid + addedMb;
        const masterCfg = await readStorageMasterCardConfig(db);
        const addedMonthly = Math.round((addedMb / Math.max(1, masterCfg.stepMb)) * masterCfg.pricePerStepFcfa);
        newRecurringPrice = Math.max(newRecurringPrice, prevActiveRecurring + addedMonthly);
      }
      grantedStorageMb = Math.max(0, newPaid - currentPaid);
      if (newRecurringPrice <= 0) newRecurringPrice = Math.max(prevActiveRecurring, paidMajor);
      entitlementExpiresAt = computeEntitlementExpiration(billingMode, durationDays, null);
      masterPlanNameOverride = `Stockage ${formatStorageMbFr(newPaid)}`;
      const prorataCred = Math.max(0, Number(txRow.prorata_credit_amount || 0));
      deliverySummary =
        prorataCred > 0
          ? `Stockage augmenté à ${formatStorageMbFr(newPaid)} (prorata -${prorataCred.toLocaleString('fr-FR')} FCFA déduit).`
          : `Stockage augmenté à ${formatStorageMbFr(newPaid)} avec succès.`;
    } else {
      // Carte secondaire D1 (premier abonnement ou booster synchronisé avec prorata unifié)
      grantedStorageMb = Math.max(0, Number(plan?.storage_mb || txRow.granted_storage_mb || 0));
      const isBoosterActive = Boolean(
        (masterAction === 'booster' || isExistingStorageAlive) && currentPaid > 0 && isExistingStorageAlive
      );
      if (isBoosterActive) {
        newPaid = currentPaid + grantedStorageMb;
        const cardStdPrice = plan ? resolvePlanPriceMajor(plan, 'monthly', txRow.currency || 'XOF').amountMajor : paidMajor;
        newRecurringPrice = Math.max(
          newRecurringPrice,
          prevActiveRecurring + cardStdPrice
        );
      } else {
        // Premier achat OU ancien abonnement expiré/bloqué : remplace proprement sans offrir le quota expiré
        newPaid = grantedStorageMb;
        if (newRecurringPrice <= 0) newRecurringPrice = paidMajor;
      }
      entitlementExpiresAt = computeEntitlementExpiration(billingMode, durationDays, null);
      masterPlanNameOverride =
        isBoosterActive
          ? `Stockage ${formatStorageMbFr(newPaid)}`
          : String(txRow.product_name || plan?.name || `Stockage ${formatStorageMbFr(newPaid)}`);
      const goLabel = formatStorageMbFr(grantedStorageMb);
      const prorataCred = Math.max(0, Number(txRow.prorata_credit_amount || 0));
      deliverySummary =
        isBoosterActive
          ? prorataCred > 0
            ? `+${goLabel} ajoutés à votre forfait (prorata -${prorataCred.toLocaleString('fr-FR')} FCFA déduit) ! Total payant : ${formatStorageMbFr(newPaid)}.`
            : `+${goLabel} ajoutés à votre forfait ! Stockage payant total : ${formatStorageMbFr(newPaid)}.`
          : `+${goLabel} ajoutés à votre stockage Cloud.`;
    }

    masterRecurringPriceOverride = newRecurringPrice;
    masterGrantedStorageOverride = newPaid;
    const newTotal = wTotal + newPaid;

    await db
      .prepare(
        `INSERT INTO user_storage_quotas (
           user_id, welcome_total_mb, welcome_r2_mb, welcome_d1_mb,
           paid_total_mb, paid_r2_mb, paid_d1_mb, plan_name, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id) DO UPDATE SET
           paid_total_mb = excluded.paid_total_mb,
           paid_r2_mb = excluded.paid_r2_mb,
           paid_d1_mb = excluded.paid_d1_mb,
           plan_name = excluded.plan_name,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        userId,
        wTotal,
        Math.round(wTotal / 3),
        Math.round((wTotal * 2) / 3),
        newPaid,
        Math.round(newPaid / 2),
        Math.round(newPaid / 2),
        masterPlanNameOverride || txRow.product_name || 'Stockage Payant'
      )
      .run()
      .catch(() => {});

    // Remplacer proprement tout ancien abonnement stockage dans user_subscriptions (zéro doublon)
    await db
      .prepare(
        "UPDATE user_subscriptions SET status = 'replaced', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND status = 'active'"
      )
      .bind(userId)
      .run()
      .catch(() => {});

    const subId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await db
      .prepare(
        `INSERT INTO user_subscriptions (
           id, user_id, user_name, user_phone, user_email, plan_name,
           total_storage_mb, monthly_price, currency, status, start_date, end_date,
           request_id, grace_period_days, payment_due_date, is_blocked, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 5, ?, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .bind(
        subId,
        userId,
        txRow.user_name || '',
        txRow.user_phone || '',
        txRow.user_email || '',
        masterPlanNameOverride || txRow.product_name || 'Pack Stockage',
        newTotal,
        newRecurringPrice,
        txRow.currency || 'XOF',
        nowIso,
        entitlementExpiresAt || '',
        txRow.reference,
        entitlementExpiresAt || ''
      )
      .run()
      .catch(() => {});

    await db
      .prepare(
        `INSERT INTO user_purchases_history (
           id, user_id, user_name, user_email, user_phone, pack_name,
           storage_bought_mb, total_storage_mb, price_paid, currency,
           payment_method, payment_reference, billing_cycle, renewal_date,
           status, purchased_at, confirmed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
      )
      .bind(
        `pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        userId,
        txRow.user_name || '',
        txRow.user_email || '',
        txRow.user_phone || '',
        masterPlanNameOverride || txRow.product_name || 'Pack Stockage',
        grantedStorageMb,
        newTotal,
        paidMajor,
        txRow.currency || 'XOF',
        `${networkLabel} (Paystack)`,
        txRow.reference,
        txRow.billing_cycle || billingMode,
        entitlementExpiresAt || 'Infini',
        nowIso,
        nowIso
      )
      .run()
      .catch(() => {});
  } else if (txRow.product_type === 'ai') {
    const plan: any = await db
      .prepare('SELECT * FROM ai_subscription_plans WHERE id = ? LIMIT 1')
      .bind(txRow.product_id)
      .first()
      .catch(() => null);
    loadedPlanRow = plan;
    resolvedAppKey = 'ai';
    resolvedAppName = 'Crédits IA StudyCloud';
    grantedAiCredits = Math.max(0, Number(plan?.credits_count || txRow.granted_ai_credits || 0));

    // LIVRAISON ATOMIQUE D1 : garantit l'absence de lost update concurrent et préserve gift_remaining (y compris comptes legacy NULL)
    await db
      .prepare(
        `INSERT OR IGNORE INTO user_ai_credits (
           user_id, credits_balance, remaining_credits, gift_remaining, gift_initial,
           gift_type, purchased_remaining, total_credits_purchased, plan_tier, updated_at
         ) VALUES (?, 50, 50, 50, 50, 'welcome', 0, 0, 'payant', CURRENT_TIMESTAMP)`
      )
      .bind(userId)
      .run();

    const creditUpdateRes = await db
      .prepare(
        `UPDATE user_ai_credits
         SET gift_remaining = ROUND(MAX(0, COALESCE(gift_remaining, MAX(0, COALESCE(credits_balance, 0) - COALESCE(purchased_remaining, 0)))), 2),
             purchased_remaining = ROUND(COALESCE(purchased_remaining, 0) + ?, 2),
             credits_balance = ROUND(MAX(0, COALESCE(gift_remaining, MAX(0, COALESCE(credits_balance, 0) - COALESCE(purchased_remaining, 0)))) + COALESCE(purchased_remaining, 0) + ?, 2),
             remaining_credits = ROUND(MAX(0, COALESCE(gift_remaining, MAX(0, COALESCE(credits_balance, 0) - COALESCE(purchased_remaining, 0)))) + COALESCE(purchased_remaining, 0) + ?, 2),
             total_credits_purchased = ROUND(COALESCE(total_credits_purchased, 0) + ?, 2),
             plan_tier = 'payant',
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ?`
      )
      .bind(grantedAiCredits, grantedAiCredits, grantedAiCredits, grantedAiCredits, userId)
      .run();

    if (Number(creditUpdateRes?.meta?.changes || 0) === 0) {
      throw new Error(`Échec de la livraison atomique des crédits IA pour ${userId}`);
    }

    entitlementExpiresAt = computeEntitlementExpiration(billingMode, durationDays, null);

    await db
      .prepare(
        `INSERT INTO user_ai_purchases (
           id, user_id, credits_amount, price_paid, currency,
           payment_method, payment_reference, reason, status, created_at, confirmed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .bind(
        `aipur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        userId,
        grantedAiCredits,
        paidMajor,
        txRow.currency || 'XOF',
        `${networkLabel} (Paystack)`,
        txRow.reference,
        `Achat Paystack : ${txRow.product_name}`
      )
      .run()
      .catch(() => {});

    await db
      .prepare(
        `INSERT INTO user_purchases_history (
           id, user_id, user_name, user_email, user_phone, pack_name,
           storage_bought_mb, total_storage_mb, price_paid, currency,
           payment_method, payment_reference, billing_cycle, renewal_date,
           status, purchased_at, confirmed_at
         ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
      )
      .bind(
        `pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        userId,
        txRow.user_name || '',
        txRow.user_email || '',
        txRow.user_phone || '',
        `${txRow.product_name} (+${grantedAiCredits.toLocaleString('fr-FR')} crédits IA)`,
        paidMajor,
        txRow.currency || 'XOF',
        `${networkLabel} (Paystack)`,
        txRow.reference,
        txRow.billing_cycle || billingMode,
        entitlementExpiresAt || 'Infini',
        nowIso,
        nowIso
      )
      .run()
      .catch(() => {});

    deliverySummary = `+${grantedAiCredits.toLocaleString('fr-FR')} crédits IA crédités sur votre compte.`;
  } else if (txRow.product_type === 'app') {
    const appKey = sanitizeAppKey(txRow.app_key || txRow.product_id);
    resolvedAppKey = appKey;
    loadedPlanRow = await db
      .prepare('SELECT * FROM app_subscription_plans WHERE id = ? LIMIT 1')
      .bind(txRow.product_id)
      .first()
      .catch(() => null);
    const appRow: any = await db
      .prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1')
      .bind(appKey)
      .first()
      .catch(() => null);
    resolvedAppName = String(appRow?.name || txRow.app_name || appKey);
    const graceDays = Math.max(0, Number(appRow?.grace_period_days ?? 5));

    const targetScope = String(loadedPlanRow?.target_scope || 'app_full').toLowerCase();
    const includedFeatureKeys = parseJsonStringArray(loadedPlanRow?.included_feature_keys);
    const isFeaturePackOnly = targetScope === 'feature_pack' && includedFeatureKeys.length > 0;

    if (isFeaturePackOnly) {
      // Déblocage ciblé d'une ou plusieurs fonctionnalités internes sans écraser l'entitlement global de l'app
      resolvedAppKey = `${appKey}::feature::${String(txRow.product_id || includedFeatureKeys[0])}`;
      entitlementExpiresAt =
        billingMode === 'infinite'
          ? null
          : computeEntitlementExpiration(billingMode, durationDays, null);
      const featGraceUntil = entitlementExpiresAt
        ? new Date(Date.parse(entitlementExpiresAt) + graceDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

      await fulfillFeaturePackEntitlements(db, {
        userId,
        appKey,
        planId: String(txRow.product_id || ''),
        planName: String(txRow.product_name || ''),
        featureKeys: includedFeatureKeys,
        accessType: billingMode === 'infinite' ? 'infinite' : billingMode,
        expiresAt: entitlementExpiresAt,
        graceUntil: featGraceUntil,
        transactionRef: String(txRow.reference || ''),
        nowIso,
      });

      await db
        .prepare(
          `INSERT INTO user_purchases_history (
             id, user_id, user_name, user_email, user_phone, pack_name,
             storage_bought_mb, total_storage_mb, price_paid, currency,
             payment_method, payment_reference, billing_cycle, renewal_date,
             status, purchased_at, confirmed_at
           ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
        )
        .bind(
          `pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId,
          txRow.user_name || '',
          txRow.user_email || '',
          txRow.user_phone || '',
          `${appRow?.name || txRow.app_name || appKey} (Option) — ${txRow.product_name}`,
          paidMajor,
          txRow.currency || 'XOF',
          `${networkLabel} (Paystack)`,
          txRow.reference,
          txRow.billing_cycle || billingMode,
          entitlementExpiresAt || 'Infini',
          nowIso,
          nowIso
        )
        .run()
        .catch(() => {});

      deliverySummary = entitlementExpiresAt
        ? `Option « ${txRow.product_name} » débloquée sur ${appRow?.name || txRow.app_name || appKey} jusqu'au ${new Date(entitlementExpiresAt).toLocaleDateString('fr-FR')}.`
        : `Option « ${txRow.product_name} » débloquée définitivement (à vie) sur ${appRow?.name || txRow.app_name || appKey}.`;
    } else {
      const existingEnt: any = await db
        .prepare('SELECT * FROM user_app_entitlements WHERE user_id = ? AND app_key = ? LIMIT 1')
        .bind(userId, appKey)
        .first()
        .catch(() => null);

      // Si l'utilisateur avait déjà un accès infini, on le préserve !
      const isAlreadyInfinite =
        existingEnt &&
        existingEnt.status === 'active' &&
        (existingEnt.access_type === 'infinite' || !existingEnt.expires_at);

      if (billingMode === 'infinite' || isAlreadyInfinite) {
        entitlementExpiresAt = null;
      } else {
        entitlementExpiresAt = computeEntitlementExpiration(
          billingMode,
          durationDays,
          existingEnt?.status === 'active' ? existingEnt.expires_at : null
        );
      }

      const graceUntil = entitlementExpiresAt
        ? new Date(Date.parse(entitlementExpiresAt) + graceDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

      const entId = existingEnt?.id || `ent_${appKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const finalAccessType = billingMode === 'infinite' || isAlreadyInfinite ? 'infinite' : billingMode;
      const autoRenew = billingMode === 'auto' && reusable === 1 ? 1 : 0;

      await db
        .prepare(
          `INSERT INTO user_app_entitlements (
             id, user_id, app_key, plan_id, plan_name, status, access_type,
             starts_at, expires_at, grace_until, auto_renew,
             paystack_subscription_code, last_transaction_ref, updated_at
           ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(user_id, app_key) DO UPDATE SET
             plan_id = excluded.plan_id,
             plan_name = excluded.plan_name,
             status = 'active',
             access_type = excluded.access_type,
             starts_at = COALESCE(user_app_entitlements.starts_at, excluded.starts_at),
             expires_at = excluded.expires_at,
             grace_until = excluded.grace_until,
             auto_renew = excluded.auto_renew,
             paystack_subscription_code = CASE WHEN excluded.paystack_subscription_code != '' THEN excluded.paystack_subscription_code ELSE user_app_entitlements.paystack_subscription_code END,
             last_transaction_ref = excluded.last_transaction_ref,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind(
          entId,
          userId,
          appKey,
          txRow.product_id || '',
          txRow.product_name || '',
          finalAccessType,
          nowIso,
          entitlementExpiresAt,
          graceUntil,
          autoRenew,
          subCode,
          txRow.reference
        )
        .run();

      // Si cette formule inclut explicitement des options payantes, les débloquer automatiquement aussi
      if (includedFeatureKeys.length > 0) {
        await fulfillFeaturePackEntitlements(db, {
          userId,
          appKey,
          planId: String(txRow.product_id || ''),
          planName: String(txRow.product_name || ''),
          featureKeys: includedFeatureKeys,
          accessType: finalAccessType,
          expiresAt: entitlementExpiresAt,
          graceUntil,
          transactionRef: String(txRow.reference || ''),
          nowIso,
        });
      }

      await db
        .prepare(
          `INSERT INTO user_purchases_history (
             id, user_id, user_name, user_email, user_phone, pack_name,
             storage_bought_mb, total_storage_mb, price_paid, currency,
             payment_method, payment_reference, billing_cycle, renewal_date,
             status, purchased_at, confirmed_at
           ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
        )
        .bind(
          `pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId,
          txRow.user_name || '',
          txRow.user_email || '',
          txRow.user_phone || '',
          `${appRow?.name || txRow.app_name || appKey} — ${txRow.product_name}`,
          paidMajor,
          txRow.currency || 'XOF',
          `${networkLabel} (Paystack)`,
          txRow.reference,
          txRow.billing_cycle || billingMode,
          entitlementExpiresAt || 'Infini',
          nowIso,
          nowIso
        )
        .run()
        .catch(() => {});

      if (appKey === 'studymarket') {
        const adCreditRes = await creditSellerAdWalletFromPaystack(db, {
          userId,
          amountFcfa: paidMajor,
          reference: txRow.reference,
          planId: String(txRow.product_id || ''),
          planName: String(txRow.product_name || 'Crédit Pub StudyMarket'),
          campaignId: String(txRow.ad_campaign_id || ''),
        });
        deliverySummary = adCreditRes.campaignActivated
          ? `Paiement validé : ${paidMajor.toLocaleString('fr-FR')} FCFA crédités sur votre Carte Pub Visa et campagne soumise à validation.`
          : `${paidMajor.toLocaleString('fr-FR')} FCFA crédités immédiatement sur votre Carte Pub Visa StudyMarket.`;
      } else {
        deliverySummary = entitlementExpiresAt
          ? `Accès activé pour ${appRow?.name || txRow.app_name || appKey} jusqu'au ${new Date(entitlementExpiresAt).toLocaleDateString('fr-FR')}.`
          : `Accès illimité (à vie) activé pour ${appRow?.name || txRow.app_name || appKey}.`;
      }
    }
  }

  // =========================================================================
  // ENREGISTREMENT UNIFIÉ DANS LA TABLE MAÎTRESSE `active_subscriptions`
  // =========================================================================
  const planFlags = normalizePlanBillingFlags(
    loadedPlanRow || { billing_mode: billingMode, is_auto_billing: billingMode === 'auto' ? 1 : 0 }
  );
  const existingMasterSub: any = await db
    .prepare(
      `SELECT * FROM active_subscriptions
       WHERE user_id = ? AND product_type = ? AND app_key = ?
       ORDER BY updated_at DESC LIMIT 1`
    )
    .bind(userId, String(txRow.product_type), resolvedAppKey)
    .first()
    .catch(() => null);

  const alreadyInfiniteMaster =
    existingMasterSub &&
    existingMasterSub.status === 'active' &&
    Number(existingMasterSub.is_infinite) === 1;
  const finalIsInfinite = planFlags.isInfinite === 1 || alreadyInfiniteMaster ? 1 : 0;

  const effectivePolicy = await resolveEffectiveBillingPolicy(db, {
    productType: String(txRow.product_type),
    appKey: resolvedAppKey,
    subscriptionId: existingMasterSub?.id,
  });

  // Enregistrer la carte tokenisée (PCI-DSS) avec permission UNIQUEMENT pour CE service si paiement par carte sur offre Auto+Manuel
  const shouldAutoScopeThisService = finalIsInfinite === 0 && planFlags.allowAuto === 1 && channel === 'card' && reusable === 1;
  const savedPaymentMethod = await upsertUserPaymentMethodFromPaystack(db, {
    userId,
    authEmail: String(txRow.user_email || ''),
    channel,
    paystackData,
    servicePermissions: shouldAutoScopeThisService
      ? {
          mode: 'merge',
          autoStorage: txRow.product_type === 'storage',
          autoAi: txRow.product_type === 'ai',
          autoApps: txRow.product_type === 'app' && resolvedAppKey ? [resolvedAppKey] : [],
        }
      : undefined,
  });

  // Si l'utilisateur n'a pas payé par carte cette fois mais possède DÉJÀ une carte enregistrée qui autorise CE service non-infini :
  // on rattache automatiquement cette carte pour les échéances futures !
  const preAuthorizedCard =
    !savedPaymentMethod && finalIsInfinite === 0 && planFlags.allowAuto === 1
      ? await findPreAuthorizedCardForService(db, userId, String(txRow.product_type), resolvedAppKey)
      : null;
  const effectivePaymentMethod = savedPaymentMethod || preAuthorizedCard;

  let initialRenewal = resolveInitialRenewalMode({
    isInfinite: finalIsInfinite === 1,
    allowAuto: planFlags.allowAuto === 1,
    channel,
    reusable: Boolean(savedPaymentMethod && Number(savedPaymentMethod.reusable) === 1),
  });
  if (!savedPaymentMethod && preAuthorizedCard && finalIsInfinite === 0 && planFlags.allowAuto === 1) {
    initialRenewal = {
      renewalMode: 'auto',
      canChooseAutoOnSuccessScreen: true,
      defaultSelectedMode: 'auto',
    };
  }

  // Synchroniser user_app_entitlements.auto_renew si carte pré-autorisée sur une app
  if (txRow.product_type === 'app' && resolvedAppKey && initialRenewal.renewalMode === 'auto') {
    await db
      .prepare('UPDATE user_app_entitlements SET auto_renew = 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
      .bind(userId, resolvedAppKey)
      .run()
      .catch(() => {});
  }

  // Calculer la période de l'abonnement unifié (préserve les jours restants si renouvellement anticipé)
  const finalPeriodEnd =
    finalIsInfinite === 1
      ? null
      : entitlementExpiresAt ||
        computeEntitlementExpiration(
          planFlags.billingMode,
          durationDays,
          existingMasterSub?.status === 'active' ? existingMasterSub.current_period_end : null
        );
  const finalGraceUntil = finalPeriodEnd
    ? new Date(Date.parse(finalPeriodEnd) + effectivePolicy.gracePeriodDays * 24 * 60 * 60 * 1000).toISOString()
    : null;
  const nextBillingAt = finalIsInfinite === 1 ? null : finalPeriodEnd;
  const masterSubId = existingMasterSub?.id || `asub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const wasBlockedOrPastDue = Boolean(
    existingMasterSub &&
      ['past_due', 'grace', 'blocked', 'expired'].includes(String(existingMasterSub.status || ''))
  );

  const storedMasterPrice =
    downgradeEmailExtraData && masterRecurringPriceOverride !== null
      ? Math.max(0, masterRecurringPriceOverride)
      : masterRecurringPriceOverride !== null && masterRecurringPriceOverride > 0
      ? masterRecurringPriceOverride
      : paidMajor;
  const storedMasterStorageMb =
    masterGrantedStorageOverride !== null ? masterGrantedStorageOverride : grantedStorageMb;
  const storedMasterPlanName = masterPlanNameOverride || txRow.product_name || 'Forfait StudyCloud';
  const nextSubStatus =
    downgradeEmailExtraData && storedMasterStorageMb <= 0 ? 'cancelled' : 'active';

  if (existingMasterSub) {
    await db
      .prepare(
        `UPDATE active_subscriptions
         SET user_name = ?, user_email = ?, user_phone = ?,
             app_name = ?, plan_id = ?, plan_name = ?,
             status = ?,
             is_infinite = ?,
             plan_allows_auto = ?,
             plan_allows_manual = ?,
             renewal_mode = ?,
             user_confirmed_renewal = 0,
             payment_method_id = CASE WHEN ? != '' THEN ? ELSE payment_method_id END,
             last_channel = ?,
             last_network_label = ?,
             price_amount = ?,
             currency = ?,
             billing_cycle = ?,
             duration_days = ?,
             granted_storage_mb = ?,
             granted_ai_credits = ?,
             current_period_start = ?,
             current_period_end = ?,
             next_billing_at = ?,
             grace_until = ?,
             blocked_at = NULL,
             block_scope = ?,
             cancel_at_period_end = 0,
             cancelled_at = NULL,
             data_retention_days = NULL,
             data_purge_deadline_at = NULL,
             excess_bytes_at_cancel = 0,
             data_purged_at = NULL,
             retry_count = 0,
             last_charge_error = '',
             reminder_count = 0,
             last_transaction_ref = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(
        txRow.user_name || '',
        txRow.user_email || '',
        txRow.user_phone || '',
        resolvedAppName,
        txRow.product_id || '',
        storedMasterPlanName,
        nextSubStatus,
        finalIsInfinite,
        planFlags.allowAuto,
        planFlags.allowManual,
        initialRenewal.renewalMode,
        effectivePaymentMethod?.id || '',
        effectivePaymentMethod?.id || '',
        channel,
        networkLabel,
        storedMasterPrice,
        txRow.currency || 'XOF',
        txRow.billing_cycle || planFlags.billingMode,
        finalIsInfinite === 1 ? 0 : durationDays,
        storedMasterStorageMb,
        grantedAiCredits,
        nowIso,
        finalPeriodEnd,
        nextBillingAt,
        finalGraceUntil,
        effectivePolicy.blockScope,
        txRow.reference,
        masterSubId
      )
      .run()
      .catch(() => {});
  } else {
    await db
      .prepare(
        `INSERT INTO active_subscriptions (
           id, user_id, user_name, user_email, user_phone,
           product_type, app_key, app_name, plan_id, plan_name,
           status, is_infinite, plan_allows_auto, plan_allows_manual,
           renewal_mode, user_confirmed_renewal, payment_method_id,
           last_channel, last_network_label, price_amount, currency,
           billing_cycle, duration_days, granted_storage_mb, granted_ai_credits,
           started_at, current_period_start, current_period_end,
           next_billing_at, grace_until, block_scope, last_transaction_ref
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        masterSubId,
        userId,
        txRow.user_name || '',
        txRow.user_email || '',
        txRow.user_phone || '',
        String(txRow.product_type),
        resolvedAppKey,
        resolvedAppName,
        txRow.product_id || '',
        storedMasterPlanName,
        finalIsInfinite,
        planFlags.allowAuto,
        planFlags.allowManual,
        initialRenewal.renewalMode,
        effectivePaymentMethod?.id || '',
        channel,
        networkLabel,
        storedMasterPrice,
        txRow.currency || 'XOF',
        txRow.billing_cycle || planFlags.billingMode,
        finalIsInfinite === 1 ? 0 : durationDays,
        storedMasterStorageMb,
        grantedAiCredits,
        nowIso,
        nowIso,
        finalPeriodEnd,
        nextBillingAt,
        finalGraceUntil,
        effectivePolicy.blockScope,
        txRow.reference
      )
      .run()
      .catch(() => {});
  }

  // Journalisation des événements d'abonnement (pour la visibilité temps réel du tableau de bord)
  await recordSubscriptionEvent(db, {
    subscriptionId: masterSubId,
    userId,
    eventType: existingMasterSub ? 'renewed_manual' : 'created',
    actor: 'system',
    details: {
      reference: txRow.reference,
      planName: txRow.product_name,
      amount: paidMajor,
      currency: txRow.currency || 'XOF',
      channel,
      networkLabel,
      renewalMode: initialRenewal.renewalMode,
      isInfinite: finalIsInfinite === 1,
      currentPeriodEnd: finalPeriodEnd,
    },
  });
  if (savedPaymentMethod) {
    await recordSubscriptionEvent(db, {
      subscriptionId: masterSubId,
      userId,
      eventType: 'card_attached',
      actor: 'user',
      details: {
        paymentMethodId: savedPaymentMethod.id,
        cardBrand: savedPaymentMethod.card_brand,
        last4: savedPaymentMethod.last4,
      },
    });
  }
  if (wasBlockedOrPastDue) {
    await recordSubscriptionEvent(db, {
      subscriptionId: masterSubId,
      userId,
      eventType: 'reactivated',
      actor: 'system',
      details: { reference: txRow.reference },
    });
  }

  // Mettre à jour les champs de livraison + lien subscription_id dans payment_transactions
  await db
    .prepare(
      `UPDATE payment_transactions
       SET granted_storage_mb = ?,
           granted_ai_credits = ?,
           entitlement_expires_at = ?,
           subscription_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE reference = ?`
    )
    .bind(grantedStorageMb, grantedAiCredits, finalPeriodEnd, masterSubId, txRow.reference)
    .run()
    .catch(() => {});

  const refreshed = await db
    .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
    .bind(txRow.reference)
    .first();
  const bundle = await loadSubscriptionBundleForTx(db, refreshed || { ...txRow, subscription_id: masterSubId });

  // ÉTAPE 4 : Envoi automatique d'email de confirmation via Resend (non-bloquant)
  if ((effectivePolicy.emailOnPurchase || downgradeEmailExtraData) && runtimeOpts?.rawEnv && bundle.subscription) {
    const emailType: BillingEmailType = downgradeEmailExtraData
      ? 'storage_downgrade_completed'
      : finalIsInfinite === 1
      ? 'infinite_confirmed'
      : wasBlockedOrPastDue
      ? 'service_reactivated'
      : 'purchase_confirmed';
    await sendAndLogBillingEmail({
      db,
      rawEnv: runtimeOpts.rawEnv,
      fetchFn: runtimeOpts.fetchFn,
      subscription: bundle.subscription,
      emailType,
      triggeredBy: 'system',
      reference: String(txRow.reference || ''),
      extraData: downgradeEmailExtraData || undefined,
      recordEventFn: recordSubscriptionEvent,
    }).catch(() => {});
  }

  return {
    alreadyFulfilled: false,
    transaction: refreshed || txRow,
    deliverySummary,
    ...bundle,
  };
}

/**
 * Vérifie strictement la cohérence entre ce que Paystack confirme et ce que le serveur attendait.
 */
function validatePaystackVerificationPayload(
  txRow: any,
  paystackData: any
): { ok: true } | { ok: false; reason: string; newStatus: 'failed' | 'abandoned' | 'pending' } {
  const status = String(paystackData?.status || '').toLowerCase();
  if (status === 'abandoned') {
    return { ok: false, reason: 'Paiement abandonné par le client.', newStatus: 'abandoned' };
  }
  if (status === 'failed' || status === 'reversed') {
    return {
      ok: false,
      reason: String(paystackData?.gateway_response || 'Paiement refusé par le réseau.'),
      newStatus: 'failed',
    };
  }
  if (status !== 'success') {
    return { ok: false, reason: `Statut Paystack en attente (${status || 'unknown'}).`, newStatus: 'pending' };
  }

  const paidMinor = Number(paystackData?.amount || 0);
  const expectedMinor = Number(txRow.expected_amount_minor || 0);
  if (!Number.isFinite(paidMinor) || paidMinor < expectedMinor) {
    return {
      ok: false,
      reason: `Montant payé insuffisant (${paidMinor} < ${expectedMinor}).`,
      newStatus: 'failed',
    };
  }

  const paidCurr = String(paystackData?.currency || '').trim().toUpperCase();
  const expectedCurr = String(txRow.currency || 'XOF').trim().toUpperCase();
  if (!paidCurr || (expectedCurr && paidCurr !== expectedCurr)) {
    return {
      ok: false,
      reason: `Devise manquante ou incohérente (${paidCurr || 'NONE'} ≠ ${expectedCurr}).`,
      newStatus: 'failed',
    };
  }

  const paidRef = String(paystackData?.reference || '').trim();
  const expectedRef = String(txRow.reference || '').trim();
  if (paidRef && expectedRef && paidRef !== expectedRef) {
    return {
      ok: false,
      reason: `Référence Paystack incohérente (${paidRef} ≠ ${expectedRef}).`,
      newStatus: 'failed',
    };
  }

  return { ok: true };
}

/**
 * Crée ou récupère un plan récurrent Paystack (`POST /plan`) pour les cartes en mode `auto` payées par carte bancaire.
 */
async function ensurePaystackNativePlan(params: {
  secretKey: string;
  fetchFn: typeof fetch;
  db: any;
  tableName: 'storage_subscription_plans' | 'ai_subscription_plans' | 'app_subscription_plans';
  planRow: any;
  amountMinor: number;
  currency: string;
  durationDays: number;
}): Promise<string | null> {
  const existingCode = String(params.planRow?.paystack_plan_code || '').trim();
  if (existingCode) return existingCode;

  const interval = resolvePaystackIntervalFromDays(params.durationDays);
  if (!interval) return null;

  try {
    const res = await params.fetchFn(`${PAYSTACK_API_BASE}/plan`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: `StudyCloud - ${params.planRow.name || params.planRow.id}`,
        interval,
        amount: params.amountMinor,
        currency: params.currency,
      }),
    });
    const json: any = await res.json().catch(() => null);
    const planCode = String(json?.data?.plan_code || '').trim();
    if (res.ok && json?.status && planCode) {
      await params.db
        .prepare(`UPDATE ${params.tableName} SET paystack_plan_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .bind(planCode, params.planRow.id)
        .run()
        .catch(() => {});
      return planCode;
    }
  } catch {
    // Fallback silencieux sur initialisation standard si la création de plan échoue
  }
  return null;
}

// ============================================================================
// ROUTEUR PRINCIPAL PAYSTACK & MONÉTISATION
// ============================================================================

export async function handlePaystackBillingRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  ctx: PaystackBillingContext
): Promise<Response | null> {
  const { db, rawEnv, origin, getAuthUser, jsonResponse, errorResponse } = ctx;
  const fetchFn = ctx.fetchFn || fetch;

  if (
    !path.startsWith('/api/payments/') &&
    !path.startsWith('/api/billing/') &&
    !path.startsWith('/api/admin/billing/') &&
    !path.startsWith('/api/webhooks/resend') &&
    !path.startsWith('/api/monetized-apps') &&
    !path.startsWith('/api/apps/access/')
  ) {
    return null;
  }

  if (!db) {
    return errorResponse('Base de données D1 indisponible.', 500, origin);
  }

  await ensurePaystackBillingTables(db);

  // --------------------------------------------------------------------------
  // 1. GET /api/payments/config — Configuration publique (Paystack + toggle Payer manuellement)
  // --------------------------------------------------------------------------
  if (path === '/api/payments/config' && method === 'GET') {
    const config = await readPaymentGatewayConfig(db, rawEnv);
    return jsonResponse({ success: true, config }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 1a. POST /api/payments/verify-price — Vérification instantanée du prix réel en base D1 avant achat
  // --------------------------------------------------------------------------
  if (path === '/api/payments/verify-price' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const productType = String(body.productType || '').trim().toLowerCase() as PaymentProductType;
    const productId = String(body.productId || '').trim();
    const displayedAmountFcfa = Number(body.displayedAmountFcfa ?? body.amountFcfa ?? 0);
    const billingCycle = String(body.billingCycle || 'monthly').trim().toLowerCase();
    const paymentConfig = await readPaymentGatewayConfig(db, rawEnv);

    if (!productType || !productId) {
      return errorResponse('productType et productId requis.', 400, origin);
    }

    if (productType === 'storage' && (productId === 'storage_master_upgrade' || productId === 'storage_master_renew')) {
      const masterCfg = await readStorageMasterCardConfig(db);
      const authUser = await getAuthUser(request).catch(() => null);
      const uid = String(authUser?.userId || '').trim();
      const userState = await readStorageMasterUserState(db, uid, masterCfg);
      const action: 'upgrade' | 'renew' = productId === 'storage_master_renew' ? 'renew' : 'upgrade';
      const targetPaidMb = Number(body.targetPaidMb || userState.paidMb || 0);
      const quote = computeStorageMasterQuote(masterCfg, userState, action, targetPaidMb);
      if (!quote.ok) {
        return jsonResponse(
          {
            success: true,
            isActive: masterCfg.enabled,
            unavailableReason: quote.error,
            paymentConfig,
          },
          200,
          origin
        );
      }
      const liveAmountFcfa = Math.max(0, Math.round(Number(quote.amountDueFcfa || 0)));
      return jsonResponse(
        {
          success: true,
          isActive: masterCfg.enabled,
          liveAmountFcfa,
          displayedAmountFcfa,
          priceChanged: displayedAmountFcfa > 0 && Math.abs(liveAmountFcfa - Math.round(displayedAmountFcfa)) >= 1,
          liveProductName: action === 'renew' ? `Renouvellement Stockage ${formatStorageMbFr(userState.paidMb)}` : `Stockage ${formatStorageMbFr(targetPaidMb)}`,
          masterQuote: quote,
          masterConfig: masterCfg,
          userState,
          paymentConfig,
        },
        200,
        origin
      );
    }

    if (productType === 'app' && (productId === 'studymarket_ad_custom_topup' || productId === 'studymarket_ad_campaign_pay')) {
      await ensureStudyMarketAdTables(db);
      if (productId === 'studymarket_ad_campaign_pay') {
        const authUser = await getAuthUser(request).catch(() => null);
        const uid = String(authUser?.userId || '').trim();
        const campId = String(body.adCampaignId || body.ad_campaign_id || '').trim();
        if (!uid || !campId) {
          return jsonResponse({ success: true, isActive: false, unavailableReason: 'Campagne introuvable.', paymentConfig }, 200, origin);
        }
        const camp: any = await db
          .prepare("SELECT id, name, total_budget, duration_days FROM seller_ad_campaigns WHERE id = ? AND seller_id = ? AND payment_status = 'pending_payment' LIMIT 1")
          .bind(campId, uid)
          .first()
          .catch(() => null);
        if (!camp) {
          return jsonResponse({ success: true, isActive: false, unavailableReason: 'Campagne déjà payée ou introuvable.', paymentConfig }, 200, origin);
        }
        const wallet: any = await db.prepare('SELECT gift_balance_fcfa, paid_balance_fcfa FROM seller_ad_wallets WHERE user_id = ? LIMIT 1').bind(uid).first().catch(() => null);
        const avail = Math.max(0, Number(wallet?.gift_balance_fcfa || 0) + Number(wallet?.paid_balance_fcfa || 0));
        const total = Math.max(500, Math.round(Number(camp.total_budget || 0)));
        const useWallet = body.useWalletBalance !== false;
        const liveAmountFcfa = Math.max(100, useWallet ? Math.max(100, Math.round(total - avail)) : total);
        return jsonResponse(
          {
            success: true,
            isActive: true,
            liveAmountFcfa,
            displayedAmountFcfa,
            priceChanged: displayedAmountFcfa > 0 && Math.abs(liveAmountFcfa - Math.round(displayedAmountFcfa)) >= 1,
            liveProductName: `Campagne StudyMarket — ${String(camp.name || '')}`,
            liveBillingMode: 'manual',
            liveDurationDays: Math.max(1, Number(camp.duration_days || 7)),
            paymentConfig,
          },
          200,
          origin
        );
      }
      const customAmt = Math.round(Number(body.customAmountFcfa || displayedAmountFcfa || 0));
      if (!Number.isFinite(customAmt) || customAmt < 500 || customAmt > 2000000) {
        return jsonResponse(
          { success: true, isActive: false, unavailableReason: 'Montant de recharge invalide (entre 500 FCFA et 2 000 000 FCFA).', paymentConfig },
          200,
          origin
        );
      }
      return jsonResponse(
        {
          success: true,
          isActive: true,
          liveAmountFcfa: customAmt,
          displayedAmountFcfa,
          priceChanged: false,
          liveProductName: `Recharge Carte Pub StudyMarket (${customAmt.toLocaleString('fr-FR')} FCFA)`,
          liveBillingMode: 'manual',
          liveDurationDays: 30,
          paymentConfig,
        },
        200,
        origin
      );
    }

    let planRow: any = null;
    let appRow: any = null;
    if (productType === 'storage') {
      planRow = await db.prepare('SELECT * FROM storage_subscription_plans WHERE id = ? LIMIT 1').bind(productId).first().catch(() => null);
    } else if (productType === 'ai') {
      planRow = await db.prepare('SELECT * FROM ai_subscription_plans WHERE id = ? LIMIT 1').bind(productId).first().catch(() => null);
    } else if (productType === 'app') {
      planRow = await db.prepare('SELECT * FROM app_subscription_plans WHERE id = ? LIMIT 1').bind(productId).first().catch(() => null);
      if (planRow?.app_key) {
        appRow = await db.prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1').bind(String(planRow.app_key)).first().catch(() => null);
      }
    }

    if (!planRow) {
      return jsonResponse(
        {
          success: true,
          isActive: false,
          unavailableReason: "Cette offre n'est plus disponible dans la base de données.",
          paymentConfig,
        },
        200,
        origin
      );
    }

    const isActive = Number(planRow.is_active ?? 1) !== 0 && (!appRow || Number(appRow.is_active ?? 1) !== 0);
    const flags = normalizePlanBillingFlags(planRow);
    const resolved = resolvePlanPriceMajor(
      planRow,
      (flags.billingMode === 'infinite' ? 'infinite' : billingCycle) as any,
      'XOF'
    );
    let liveAmountFcfa = Math.max(0, Math.round(Number(resolved.amountMajor || 0)));
    let boosterQuote: any = null;

    // Pour le stockage secondaire : si l'utilisateur a déjà un abonnement stockage actif, calculer le net exact prorata booster
    if (productType === 'storage' && flags.billingMode !== 'infinite') {
      const authUser = await getAuthUser(request).catch(() => null);
      const uid = String(authUser?.userId || '').trim();
      if (uid) {
        const masterCfg = await readStorageMasterCardConfig(db);
        const uState = await readStorageMasterUserState(db, uid, masterCfg);
        if (uState.paidMb > 0 && (uState.hasActiveSubscription || uState.inGrace) && !uState.isExpired) {
          const addedMb = Math.max(0, Number(planRow.storage_mb || 0));
          boosterQuote = computeStorageBoosterQuote(
            masterCfg,
            uState,
            liveAmountFcfa,
            addedMb,
            resolved.durationDays,
            flags.billingMode
          );
          liveAmountFcfa = Math.max(0, Math.round(Number(boosterQuote.amountDueFcfa || liveAmountFcfa)));
        }
      }
    }

    return jsonResponse(
      {
        success: true,
        isActive,
        unavailableReason: isActive ? null : 'Cette offre vient d’être désactivée par l’administrateur.',
        liveAmountFcfa,
        displayedAmountFcfa,
        priceChanged: displayedAmountFcfa > 0 && Math.abs(liveAmountFcfa - Math.round(displayedAmountFcfa)) >= 1,
        liveProductName: String(planRow.name || ''),
        liveBillingMode: flags.billingMode,
        liveDurationDays: resolved.durationDays,
        livePlan: planRow,
        boosterQuote,
        paymentConfig,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 1b. GET /api/billing/storage-master-card/status — État D1 en direct de la Carte Maîtresse Stockage
  // --------------------------------------------------------------------------
  if (path === '/api/billing/storage-master-card/status' && method === 'GET') {
    const config = await readStorageMasterCardConfig(db);
    const authUser = await getAuthUser(request).catch(() => null);
    const uid = String(authUser?.userId || '').trim();
    const userState = await readStorageMasterUserState(db, uid, config);
    return jsonResponse({ success: true, config, userState }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 1c. POST /api/billing/storage-master-card/quote — Devis serveur exact (avec prorata)
  // --------------------------------------------------------------------------
  if (path === '/api/billing/storage-master-card/quote' && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const body: any = await request.json().catch(() => ({}));
    const action: 'upgrade' | 'renew' = body.action === 'renew' ? 'renew' : 'upgrade';
    const targetPaidMb = Number(body.targetPaidMb || 0);
    const config = await readStorageMasterCardConfig(db);
    const userState = await readStorageMasterUserState(db, String(authUser.userId), config);
    const quote = computeStorageMasterQuote(config, userState, action, targetPaidMb);
    if (!quote.ok) {
      return errorResponse(quote.error || 'Calcul impossible.', 400, origin);
    }
    return jsonResponse({ success: true, config, userState, quote }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 2. GET /api/monetized-apps — Catalogue unifié des applications + cartes + fonctionnalités
  // --------------------------------------------------------------------------
  if (path === '/api/monetized-apps' && method === 'GET') {
    const onlyActive = url.searchParams.get('active_only') === '1';
    const [appsRes, plansRes, featuresRes] = await Promise.all([
      db
        .prepare(
          onlyActive
            ? 'SELECT * FROM monetized_apps WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'
            : 'SELECT * FROM monetized_apps ORDER BY sort_order ASC, created_at ASC'
        )
        .all(),
      db
        .prepare(
          onlyActive
            ? 'SELECT * FROM app_subscription_plans WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'
            : 'SELECT * FROM app_subscription_plans ORDER BY sort_order ASC, created_at ASC'
        )
        .all(),
      db
        .prepare(
          onlyActive
            ? 'SELECT * FROM app_monetized_features WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'
            : 'SELECT * FROM app_monetized_features ORDER BY sort_order ASC, created_at ASC'
        )
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const plansByApp = new Map<string, any[]>();
    for (const p of plansRes.results || []) {
      const k = String(p.app_key);
      const list = plansByApp.get(k) || [];
      list.push(p);
      plansByApp.set(k, list);
    }

    const featuresByApp = new Map<string, any[]>();
    for (const f of featuresRes.results || []) {
      const k = String(f.app_key);
      const list = featuresByApp.get(k) || [];
      list.push(f);
      featuresByApp.set(k, list);
    }

    // Si l'utilisateur est authentifié, joindre son statut d'accès réel par application (pour Abonnements)
    const authUser = await getAuthUser(request).catch(() => null);
    const uid = authUser?.userId ? String(authUser.userId) : '';
    const apps = await Promise.all(
      (appsRes.results || []).map(async (a: any) => {
        const key = String(a.app_key);
        let userAccess: any = null;
        if (uid) {
          const check = await evaluateAppAndFeaturesAccess(db, uid, key).catch(() => null);
          if (check) {
            userAccess = {
              allowed: check.allowed,
              status: check.status,
              daysRemaining: check.daysRemaining,
              canStartTrial: check.canStartTrial,
              coveredByOrganization: check.coveredByOrganization,
              coveredByOrgName: check.coveredByOrgName || null,
              unlockedFeatures: check.unlockedFeatures,
            };
          }
        }
        return {
          ...a,
          billing_scope: String(a.billing_scope || 'user'),
          category: String(a.category || 'application'),
          plans: plansByApp.get(key) || [],
          features: featuresByApp.get(key) || [],
          userAccess,
        };
      })
    );

    return jsonResponse({ success: true, apps }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 3. GET /api/apps/access/:appKey — Contrôle d'accès réel (Application + Fonctionnalités + Équipe)
  // --------------------------------------------------------------------------
  const accessMatch = path.match(/^\/api\/apps\/access\/([^/]+)$/);
  if (accessMatch && method === 'GET') {
    const appKey = sanitizeAppKey(decodeURIComponent(accessMatch[1]));
    const orgIdHint = url.searchParams.get('orgId') || url.searchParams.get('org_id') || null;
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }

    const access = await checkUserAppAccess(db, String(authUser.userId), appKey, Date.now(), orgIdHint);
    const guard = await evaluateUserBillingGuard(db, String(authUser.userId));
    const appExplicitlyBlocked = guard.blockedSubscriptions.some(
      (b) => b.productType === 'app' && b.appKey === appKey
    );
    const enforcedAccess =
      guard.fullAccountBlocked || appExplicitlyBlocked
        ? {
            ...access,
            allowed: false,
            status: 'expired' as const,
            billingBlocked: true,
            blockScope: guard.fullAccountBlocked ? 'full_account' : 'service_only',
            reason: guard.fullAccountBlocked
              ? 'Votre compte est temporairement suspendu suite à un abonnement impayé. Régularisez votre paiement pour retrouver l’accès immédiatement.'
              : 'L’accès à cette application est suspendu suite à un impayé. Régularisez votre abonnement pour le débloquer.',
          }
        : access;
    const plansRes = await db
      .prepare(
        'SELECT * FROM app_subscription_plans WHERE app_key = ? AND is_active = 1 ORDER BY sort_order ASC, created_at ASC'
      )
      .bind(appKey)
      .all()
      .catch(() => ({ results: [] }));
    const allPlans: any[] = plansRes.results || [];
    const appPlans = allPlans.filter((p) => String(p.target_scope || 'app_full') !== 'feature_pack');
    const featurePlans = allPlans.filter((p) => String(p.target_scope || 'app_full') === 'feature_pack');
    const config = await readPaymentGatewayConfig(db, rawEnv);

    return jsonResponse(
      {
        success: true,
        ...enforcedAccess,
        plans: appPlans.length > 0 ? appPlans : allPlans,
        allPlans,
        appPlans,
        featurePlans,
        paymentConfig: config,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 3b. GET /api/apps/access/:appKey/features/:featureKey — Contrôle ciblé d'une fonctionnalité interne
  // --------------------------------------------------------------------------
  const featAccessMatch = path.match(/^\/api\/apps\/access\/([^/]+)\/features\/([^/]+)$/);
  if (featAccessMatch && method === 'GET') {
    const appKey = sanitizeAppKey(decodeURIComponent(featAccessMatch[1]));
    const featureKey = sanitizeAppKey(decodeURIComponent(featAccessMatch[2]));
    const orgIdHint = url.searchParams.get('orgId') || url.searchParams.get('org_id') || null;
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }

    const access = await checkUserAppAccess(db, String(authUser.userId), appKey, Date.now(), orgIdHint);
    const feature = (access.features || []).find((f) => f.feature_key === featureKey) || null;
    const allPlansRes = await db
      .prepare(
        'SELECT * FROM app_subscription_plans WHERE app_key = ? AND is_active = 1 ORDER BY sort_order ASC, created_at ASC'
      )
      .bind(appKey)
      .all()
      .catch(() => ({ results: [] }));
    const allPlans: any[] = allPlansRes.results || [];
    const unlockingPlans = feature
      ? allPlans.filter((p) => feature.unlocking_plan_ids.includes(String(p.id)))
      : allPlans;
    const config = await readPaymentGatewayConfig(db, rawEnv);

    const isUnlocked = feature ? feature.unlocked : access.allowed;
    return jsonResponse(
      {
        success: true,
        appKey,
        featureKey,
        app: access.app,
        unlocked: isUnlocked,
        allowed: isUnlocked,
        status: feature ? feature.status : access.status,
        feature,
        plans: unlockingPlans.length > 0 ? unlockingPlans : allPlans,
        paymentConfig: config,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 4. POST /api/apps/access/:appKey/start-trial — Activer l'essai gratuit (1 seule fois)
  // --------------------------------------------------------------------------
  const trialMatch = path.match(/^\/api\/apps\/access\/([^/]+)\/start-trial$/);
  if (trialMatch && method === 'POST') {
    const appKey = sanitizeAppKey(decodeURIComponent(trialMatch[1]));
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);

    const app: any = await db
      .prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1')
      .bind(appKey)
      .first();
    if (!app) return errorResponse('Application introuvable.', 404, origin);
    const trialDays = Math.max(0, Number(app.trial_days) || 0);
    if (trialDays <= 0) {
      return errorResponse("Aucun essai gratuit n'est actif pour cette application.", 400, origin);
    }

    const existingEnt: any = await db
      .prepare('SELECT * FROM user_app_entitlements WHERE user_id = ? AND app_key = ? LIMIT 1')
      .bind(userId, appKey)
      .first();
    if (existingEnt) {
      return errorResponse("Vous avez déjà utilisé ou activé un accès pour cette application.", 409, origin);
    }

    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString();
    const entId = `ent_trial_${appKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    await db
      .prepare(
        `INSERT INTO user_app_entitlements (
           id, user_id, app_key, plan_id, plan_name, status, access_type,
           starts_at, expires_at, auto_renew, notes, updated_at
         ) VALUES (?, ?, ?, 'trial', ?, 'trial', 'trial', ?, ?, 0, 'Essai gratuit', CURRENT_TIMESTAMP)`
      )
      .bind(entId, userId, appKey, `Essai gratuit (${trialDays}j)`, nowIso, expiresAt)
      .run();

    const trialSubId = `asub_trial_${appKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await db
      .prepare(
        `INSERT INTO active_subscriptions (
           id, user_id, user_email, product_type, app_key, app_name, plan_id, plan_name,
           status, is_infinite, plan_allows_auto, plan_allows_manual, renewal_mode,
           price_amount, currency, billing_cycle, duration_days,
           started_at, current_period_start, current_period_end, next_billing_at
         ) VALUES (?, ?, ?, 'app', ?, ?, 'trial', ?, 'trial', 0, 0, 1, 'manual', 0, 'XOF', 'trial', ?, ?, ?, ?, ?)`
      )
      .bind(
        trialSubId,
        userId,
        String(authUser.email || ''),
        appKey,
        String(app.name || appKey),
        `Essai gratuit (${trialDays}j)`,
        trialDays,
        nowIso,
        nowIso,
        expiresAt,
        expiresAt
      )
      .run()
      .catch(() => {});

    await recordSubscriptionEvent(db, {
      subscriptionId: trialSubId,
      userId,
      eventType: 'trial_started',
      actor: 'user',
      details: { appKey, trialDays, expiresAt },
    });

    const access = await checkUserAppAccess(db, userId, appKey);
    return jsonResponse({ success: true, ...access }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 5. POST /api/payments/paystack/initialize — Initialisation 100 % serveur
  // --------------------------------------------------------------------------
  if (path === '/api/payments/paystack/initialize' && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Connexion requise pour effectuer un paiement.', 401, origin);
    }

    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) {
      return errorResponse(
        'Passerelle Paystack non configurée sur le serveur (STUDYCLOUD_PAYSTACK_SECRET_KEY manquant).',
        503,
        origin
      );
    }

    const config = await readPaymentGatewayConfig(db, rawEnv);
    if (!config.paystackEnabled) {
      return errorResponse('Le paiement Paystack est temporairement désactivé par l’administrateur.', 503, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const productType = String(body.productType || '').trim().toLowerCase() as PaymentProductType;
    const productId = String(body.productId || '').trim();
    const billingCycle = (
      body.billingCycle === 'annual'
        ? 'annual'
        : body.billingCycle === 'one_time'
        ? 'one_time'
        : body.billingCycle === 'infinite'
        ? 'infinite'
        : 'monthly'
    ) as 'monthly' | 'annual' | 'one_time' | 'infinite';
    const preferAutoCard = Boolean(body.preferAutoCard);
    const requestedCurrency = String(body.currency || config.defaultCurrency || 'XOF').toUpperCase();

    if (!['storage', 'ai', 'app'].includes(productType) || !productId) {
      return errorResponse('Type de produit ou identifiant de forfait manquant.', 400, origin);
    }

    // Charger le profil utilisateur réel depuis D1
    const userId = String(authUser.userId);
    const userRow: any = await db
      .prepare('SELECT id, name, email, phone FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);

    const userEmail = String(userRow?.email || authUser.email || '').trim();
    if (!userEmail || !userEmail.includes('@')) {
      return errorResponse(
        'Une adresse e-mail valide sur votre compte StudyCloud est requise par Paystack.',
        400,
        origin
      );
    }
    const userName = String(userRow?.name || authUser.name || 'Utilisateur StudyCloud').trim();
    const userPhone = String(userRow?.phone || body.phone || '').trim();

    // Lire le forfait officiel depuis D1 (JAMAIS faire confiance au prix envoyé par le frontend !)
    let planRow: any = null;
    let planTable: 'storage_subscription_plans' | 'ai_subscription_plans' | 'app_subscription_plans' =
      'storage_subscription_plans';
    let appKey = '';
    let appName = '';
    let grantedStorageMb = 0;
    let grantedAiCredits = 0;
    let targetStorageMb = 0;
    let recurringPriceAmount = 0;
    let masterAction = '';
    let prorataCreditAmount = 0;
    let downgradeRequestId = '';
    let masterPriceOverrideMajor: number | null = null;
    let masterDurationOverride: number | null = null;
    let masterBillingModeOverride: BillingMode | null = null;
    let linkedAdCampaignId = '';

    if (productType === 'storage') {
      planTable = 'storage_subscription_plans';
      appKey = 'storage';
      appName = 'Stockage Cloud';

      if (productId === 'storage_master_downgrade') {
        const reqId = String(body.downgradeRequestId || body.downgrade_request_id || '').trim();
        if (!reqId) {
          return errorResponse('Identifiant de demande de réduction requis.', 400, origin);
        }
        const dgRow: any = await db
          .prepare(
            "SELECT * FROM storage_downgrade_requests WHERE id = ? AND user_id = ? AND status = 'pending_payment' LIMIT 1"
          )
          .bind(reqId, userId)
          .first()
          .catch(() => null);
        if (!dgRow) {
          return errorResponse('Demande de réduction introuvable, expirée ou déjà traitée.', 404, origin);
        }
        const dueAmount = Math.max(0, Math.round(Number(dgRow.consumed_prorata_amount || 0)));
        if (dueAmount <= 0) {
          return errorResponse('Aucun montant prorata à régler : utilisez le bouton d’activation directe.', 400, origin);
        }
        masterAction = 'downgrade';
        downgradeRequestId = String(dgRow.id);
        grantedStorageMb = 0;
        targetStorageMb = Math.max(0, Number(dgRow.target_paid_mb || 0));
        recurringPriceAmount = Math.max(0, Number(dgRow.target_monthly_price || 0));
        prorataCreditAmount = 0;
        masterPriceOverrideMajor = dueAmount;
        masterDurationOverride = Math.max(1, Number(dgRow.duration_days || 30));
        masterBillingModeOverride = 'manual';
        planRow = {
          id: productId,
          name: `Réduction Stockage → ${formatStorageMbFr(targetStorageMb)}`,
          storage_mb: 0,
          price: dueAmount,
          primary_currency: String(dgRow.currency || 'XOF').toUpperCase(),
          billing_mode: 'manual',
          duration_days: masterDurationOverride,
          is_auto_billing: 0,
        };
      } else if (productId === 'storage_master_upgrade' || productId === 'storage_master_renew') {
        const masterCfg = await readStorageMasterCardConfig(db);
        if (!masterCfg.enabled) {
          return errorResponse('La Carte Maîtresse de stockage est temporairement désactivée.', 400, origin);
        }
        const userState = await readStorageMasterUserState(db, userId, masterCfg);
        const actionType: 'upgrade' | 'renew' =
          productId === 'storage_master_renew' ? 'renew' : 'upgrade';
        const quote = computeStorageMasterQuote(
          masterCfg,
          userState,
          actionType,
          Number(body.targetPaidMb || 0)
        );
        if (!quote.ok) {
          return errorResponse(quote.error || 'Opération stockage invalide.', 400, origin);
        }
        masterAction = actionType;
        grantedStorageMb = quote.addedMb;
        targetStorageMb = quote.targetPaidMb;
        recurringPriceAmount = quote.newMonthlyPriceFcfa;
        prorataCreditAmount = quote.unusedCreditFcfa;
        masterPriceOverrideMajor = quote.amountDueFcfa;
        masterDurationOverride = quote.durationDays;
        masterBillingModeOverride = quote.billingMode;
        planRow = {
          id: productId,
          name:
            actionType === 'renew'
              ? `Renouvellement Stockage ${formatStorageMbFr(quote.targetPaidMb)}`
              : `Stockage ${formatStorageMbFr(quote.targetPaidMb)}`,
          storage_mb: quote.addedMb,
          price: quote.amountDueFcfa,
          primary_currency: 'XOF',
          billing_mode: quote.billingMode,
          duration_days: quote.durationDays,
          is_auto_billing: quote.billingMode === 'auto' ? 1 : 0,
        };
      } else {
        planRow = await db
          .prepare('SELECT * FROM storage_subscription_plans WHERE id = ? AND (is_active = 1 OR is_active IS NULL) LIMIT 1')
          .bind(productId)
          .first();
        if (planRow) {
          grantedStorageMb = Math.max(0, Number(planRow?.storage_mb || 0));
          const masterCfg = await readStorageMasterCardConfig(db);
          const userState = await readStorageMasterUserState(db, userId, masterCfg);
          if (
            userState.hasActiveSubscription &&
            !userState.isExpired &&
            userState.planId === String(planRow.id) &&
            userState.paidMb >= grantedStorageMb
          ) {
            return errorResponse(
              'Vous êtes déjà abonné à ce forfait de stockage. Utilisez la Carte Maîtresse pour le renouveler ou augmenter votre quota.',
              409,
              origin
            );
          }
          if (userState.paidMb > 0) {
            masterAction = 'booster';
            targetStorageMb = userState.paidMb + grantedStorageMb;
          } else {
            masterAction = 'initial_card';
            targetStorageMb = grantedStorageMb;
          }
        }
      }
    } else if (productType === 'ai') {
      planTable = 'ai_subscription_plans';
      planRow = await db
        .prepare('SELECT * FROM ai_subscription_plans WHERE id = ? AND (is_active = 1 OR is_active IS NULL) LIMIT 1')
        .bind(productId)
        .first();
      appKey = 'ai';
      appName = 'Crédits IA StudyCloud';
      grantedAiCredits = Math.max(0, Number(planRow?.credits_count || 0));
    } else {
      planTable = 'app_subscription_plans';
      if (productId === 'studymarket_ad_custom_topup' || productId === 'studymarket_ad_campaign_pay') {
        await ensureStudyMarketAdTables(db);
        appKey = 'studymarket';
        appName = 'StudyMarket — Publicités & Boost';
        if (productId === 'studymarket_ad_campaign_pay') {
          const campId = String(body.adCampaignId || body.ad_campaign_id || '').trim();
          const camp: any = campId
            ? await db
                .prepare("SELECT id, name, total_budget, duration_days FROM seller_ad_campaigns WHERE id = ? AND seller_id = ? AND payment_status = 'pending_payment' LIMIT 1")
                .bind(campId, userId)
                .first()
                .catch(() => null)
            : null;
          if (!camp) {
            return errorResponse('Campagne publicitaire introuvable ou déjà réglée.', 404, origin);
          }
          const wallet: any = await db
            .prepare('SELECT gift_balance_fcfa, paid_balance_fcfa FROM seller_ad_wallets WHERE user_id = ? LIMIT 1')
            .bind(userId)
            .first()
            .catch(() => null);
          const avail = Math.max(0, Number(wallet?.gift_balance_fcfa || 0) + Number(wallet?.paid_balance_fcfa || 0));
          const total = Math.max(500, Math.round(Number(camp.total_budget || 0)));
          const useWallet = body.useWalletBalance !== false;
          const dueFcfa = Math.max(100, useWallet ? Math.max(100, Math.round(total - avail)) : total);
          linkedAdCampaignId = String(camp.id);
          masterPriceOverrideMajor = dueFcfa;
          masterDurationOverride = Math.max(1, Number(camp.duration_days || 7));
          masterBillingModeOverride = 'manual';
          planRow = {
            id: productId,
            app_key: 'studymarket',
            name: `Campagne Pub — ${String(camp.name || '')}`,
            price: dueFcfa,
            primary_currency: 'XOF',
            billing_mode: 'manual',
            duration_days: masterDurationOverride,
            is_auto_billing: 0,
          };
        } else {
          const customAmt = Math.round(Number(body.customAmountFcfa || 0));
          if (!Number.isFinite(customAmt) || customAmt < 500 || customAmt > 2000000) {
            return errorResponse('Montant de recharge invalide (entre 500 FCFA et 2 000 000 FCFA).', 400, origin);
          }
          masterPriceOverrideMajor = customAmt;
          masterDurationOverride = 30;
          masterBillingModeOverride = 'manual';
          planRow = {
            id: productId,
            app_key: 'studymarket',
            name: `Recharge Carte Pub Visa (${customAmt.toLocaleString('fr-FR')} FCFA)`,
            price: customAmt,
            primary_currency: 'XOF',
            billing_mode: 'manual',
            duration_days: 30,
            is_auto_billing: 0,
          };
        }
      } else {
        planRow = await db
          .prepare('SELECT * FROM app_subscription_plans WHERE id = ? AND is_active = 1 LIMIT 1')
          .bind(productId)
          .first();
        if (planRow) {
          appKey = sanitizeAppKey(planRow.app_key);
          const appRow: any = await db
            .prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1')
            .bind(appKey)
            .first()
            .catch(() => null);
          appName = String(appRow?.name || appKey);
          if (appKey === 'studymarket' && body.adCampaignId) {
            const campCheck: any = await db
              .prepare("SELECT id FROM seller_ad_campaigns WHERE id = ? AND seller_id = ? AND payment_status = 'pending_payment' LIMIT 1")
              .bind(String(body.adCampaignId).trim(), userId)
              .first()
              .catch(() => null);
            if (campCheck?.id) linkedAdCampaignId = String(campCheck.id);
          }
        }
      }
    }

    if (!planRow) {
      return errorResponse('Forfait introuvable ou désactivé.', 404, origin);
    }

    const billingMode =
      masterBillingModeOverride ||
      normalizeBillingMode(
        planRow.billing_mode,
        planRow.is_auto_billing,
        planRow.pricing_model
      );
    const resolvedPricing = resolvePlanPriceMajor(
      planRow,
      billingMode === 'infinite' ? 'infinite' : billingCycle,
      requestedCurrency
    );
    const amountMajor =
      masterPriceOverrideMajor !== null ? masterPriceOverrideMajor : resolvedPricing.amountMajor;
    const currency = masterPriceOverrideMajor !== null ? 'XOF' : resolvedPricing.currency;
    const durationDays =
      masterDurationOverride !== null ? masterDurationOverride : resolvedPricing.durationDays;
    if (productType === 'storage' && recurringPriceAmount <= 0) {
      if (masterAction === 'booster') {
        const masterCfg = await readStorageMasterCardConfig(db);
        const uState = await readStorageMasterUserState(db, userId, masterCfg);
        const boosterQuote = computeStorageBoosterQuote(
          masterCfg,
          uState,
          amountMajor,
          grantedStorageMb,
          durationDays,
          billingMode
        );
        masterAction = boosterQuote.mode;
        targetStorageMb = boosterQuote.targetPaidMb;
        recurringPriceAmount = boosterQuote.newMonthlyPriceFcfa;
        prorataCreditAmount = boosterQuote.unusedCreditFcfa;
        masterPriceOverrideMajor = boosterQuote.amountDueFcfa;
        masterDurationOverride = boosterQuote.durationDays;
      } else {
        recurringPriceAmount = amountMajor;
      }
    }
    const finalAmountMajor =
      masterPriceOverrideMajor !== null ? masterPriceOverrideMajor : amountMajor;
    const finalCurrency = masterPriceOverrideMajor !== null ? 'XOF' : currency;
    const finalDurationDays =
      masterDurationOverride !== null ? masterDurationOverride : durationDays;
    const amountMinor = toPaystackAmountMinor(finalAmountMajor);

    if (amountMinor <= 0) {
      return errorResponse('Montant du forfait invalide.', 400, origin);
    }

    const reference = `SC-PAY-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // URL de rappel sécurisée (autorise le retour vers l'origine StudyCloud si valide)
    let callbackUrl = config.callbackUrl || DEFAULT_CALLBACK_URL;
    if (typeof body.returnOrigin === 'string') {
      try {
        const parsedOrigin = new URL(body.returnOrigin);
        if (
          parsedOrigin.hostname === 'studycloud.dkd-technologies.com' ||
          parsedOrigin.hostname.endsWith('.dkd-technologies.com') ||
          parsedOrigin.hostname.endsWith('.delmaskouassidibi.workers.dev') ||
          parsedOrigin.hostname === 'localhost' ||
          parsedOrigin.hostname === '127.0.0.1'
        ) {
          callbackUrl = `${parsedOrigin.origin}/?payment=paystack-return`;
        }
      } catch {
        // Garder le callbackUrl par défaut
      }
    }

    // Construire la requête Paystack /transaction/initialize
    // IMPORTANT : en Côte d'Ivoire, passer `plan` masque Mobile Money sur Paystack.
    // On n'active donc le `plan` natif Paystack QUE lorsque l'utilisateur choisit explicitement
    // le prélèvement automatique par carte (`preferAutoCard === true` sur une carte en mode `auto`).
    const initPayload: Record<string, any> = {
      email: userEmail,
      amount: amountMinor,
      currency: finalCurrency,
      reference,
      callback_url: callbackUrl,
      metadata: {
        user_id: userId,
        user_name: userName,
        product_type: productType,
        product_id: productId,
        product_name: String(planRow.name || ''),
        app_key: appKey,
        app_name: appName,
        billing_mode: billingMode,
        billing_cycle: billingMode === 'infinite' ? 'infinite' : billingCycle,
        duration_days: finalDurationDays,
      },
    };

    const channelOnly =
      body.channelOnly === 'card'
        ? 'card'
        : body.channelOnly === 'mobile_money'
        ? 'mobile_money'
        : null;

    // Ne jamais attacher un plan natif Paystack sur un paiement proratisé (sinon Paystack récurerait le montant réduit !)
    if (
      billingMode === 'auto' &&
      preferAutoCard &&
      prorataCreditAmount <= 0 &&
      masterAction !== 'upgrade' &&
      masterAction !== 'booster' &&
      masterAction !== 'downgrade'
    ) {
      const planCode = await ensurePaystackNativePlan({
        secretKey,
        fetchFn,
        db,
        tableName: planTable,
        planRow,
        amountMinor,
        currency: finalCurrency,
        durationDays: finalDurationDays,
      });
      if (planCode) {
        initPayload.plan = planCode;
        initPayload.channels = ['card'];
      } else {
        initPayload.channels = channelOnly ? [channelOnly] : ['card', 'mobile_money'];
      }
    } else if (channelOnly) {
      initPayload.channels = [channelOnly];
    } else {
      initPayload.channels = ['mobile_money', 'card'];
    }

    // Enregistrer d'abord la transaction en status = 'pending' dans D1
    await db
      .prepare(
        `INSERT INTO payment_transactions (
           id, reference, user_id, user_name, user_email, user_phone,
           product_type, product_id, product_name, app_key, app_name,
           billing_mode, billing_cycle, duration_days,
           expected_amount, expected_amount_minor, currency,
           provider, status, granted_storage_mb, granted_ai_credits,
           target_storage_mb, recurring_price_amount, master_action, prorata_credit_amount, downgrade_request_id, ad_campaign_id,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paystack', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .bind(
        txId,
        reference,
        userId,
        userName,
        userEmail,
        userPhone,
        productType,
        productId,
        String(planRow.name || 'Forfait StudyCloud'),
        appKey,
        appName,
        billingMode,
        billingMode === 'infinite' ? 'infinite' : billingCycle,
        finalDurationDays,
        finalAmountMajor,
        amountMinor,
        finalCurrency,
        grantedStorageMb,
        grantedAiCredits,
        targetStorageMb,
        recurringPriceAmount,
        masterAction,
        prorataCreditAmount,
        downgradeRequestId,
        linkedAdCampaignId
      )
      .run();

    // Appeler l'API Paystack /transaction/initialize
    let psRes: Response;
    let psJson: any = null;
    try {
      psRes = await fetchFn(`${PAYSTACK_API_BASE}/transaction/initialize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(initPayload),
      });
      psJson = await psRes.json().catch(() => null);
    } catch (netErr: any) {
      await db
        .prepare(
          "UPDATE payment_transactions SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ?"
        )
        .bind(String(netErr?.message || 'Erreur réseau Paystack'), reference)
        .run()
        .catch(() => {});
      return errorResponse('Impossible de joindre Paystack pour le moment. Réessayez.', 502, origin);
    }

    if (!psRes.ok || !psJson?.status || !psJson?.data?.authorization_url) {
      const errMsg = String(psJson?.message || 'Paystack a refusé l’initialisation du paiement.');
      await db
        .prepare(
          "UPDATE payment_transactions SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ?"
        )
        .bind(errMsg, reference)
        .run()
        .catch(() => {});
      return errorResponse(errMsg, 502, origin);
    }

    const accessCode = String(psJson.data.access_code || '');
    const authorizationUrl = String(psJson.data.authorization_url);

    await db
      .prepare(
        'UPDATE payment_transactions SET paystack_access_code = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ?'
      )
      .bind(accessCode, reference)
      .run()
      .catch(() => {});

    return jsonResponse(
      {
        success: true,
        reference,
        accessCode,
        authorizationUrl,
        amount: finalAmountMajor,
        amountMinor,
        currency: finalCurrency,
        billingMode,
        durationDays: finalDurationDays,
        mode: detectPaystackMode(secretKey),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 6. GET /api/payments/paystack/verify?reference=... — Vérification serveur directe
  // --------------------------------------------------------------------------
  if (path === '/api/payments/paystack/verify' && method === 'GET') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }

    const reference = String(url.searchParams.get('reference') || url.searchParams.get('trxref') || '').trim();
    if (!reference) {
      return errorResponse('Paramètre reference requis.', 400, origin);
    }

    // Anti-IDOR strict : l'utilisateur ne peut vérifier que SES propres transactions
    const txRow: any = await db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? AND user_id = ? LIMIT 1')
      .bind(reference, String(authUser.userId))
      .first();
    if (!txRow) {
      return errorResponse('Transaction introuvable ou non autorisée.', 404, origin);
    }

    const txStatusLower = String(txRow.status || '').toLowerCase().trim();
    if (['refunded', 'disputed', 'cancelled', 'revoked'].includes(txStatusLower)) {
      return jsonResponse(
        {
          success: false,
          verified: false,
          status: txStatusLower,
          error: 'Cette transaction a été remboursée, contestée ou annulée et ne peut plus être appliquée.',
        },
        200,
        origin
      );
    }

    if (txRow.status === 'paid' && txRow.fulfilled_at) {
      const bundle = await loadSubscriptionBundleForTx(db, txRow);
      return jsonResponse(
        {
          success: true,
          verified: true,
          alreadyFulfilled: true,
          transaction: txRow,
          subscription: bundle.subscription,
          paymentMethod: bundle.paymentMethod,
          renewalUiConfig: bundle.renewalUiConfig,
          message: 'Paiement déjà vérifié et appliqué à votre compte.',
        },
        200,
        origin
      );
    }

    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) {
      return errorResponse('Clé secrète Paystack non configurée.', 503, origin);
    }

    let psRes: Response;
    let psJson: any = null;
    try {
      psRes = await fetchFn(
        `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${secretKey}` },
        }
      );
      psJson = await psRes.json().catch(() => null);
    } catch {
      return errorResponse('Erreur réseau lors de la vérification auprès de Paystack.', 502, origin);
    }

    if (!psRes.ok || !psJson?.status || !psJson?.data) {
      return errorResponse(
        String(psJson?.message || 'Impossible de vérifier cette transaction auprès de Paystack.'),
        502,
        origin
      );
    }

    const check = validatePaystackVerificationPayload(txRow, psJson.data);
    if (!check.ok) {
      if (check.newStatus !== 'pending') {
        await db
          .prepare(
            'UPDATE payment_transactions SET status = ?, failure_reason = ?, raw_verify_json = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ? AND status = ?'
          )
          .bind(
            check.newStatus,
            check.reason,
            JSON.stringify(psJson.data).slice(0, 16000),
            reference,
            'pending'
          )
          .run()
          .catch(() => {});
      }
      return jsonResponse(
        {
          success: false,
          verified: false,
          status: check.newStatus,
          error: check.reason,
        },
        200,
        origin
      );
    }

    const fulfillment = await fulfillPaidTransaction(db, txRow, psJson.data, { rawEnv, fetchFn });
    return jsonResponse(
      {
        success: true,
        verified: true,
        alreadyFulfilled: fulfillment.alreadyFulfilled,
        deliverySummary: fulfillment.deliverySummary,
        transaction: fulfillment.transaction,
        subscription: fulfillment.subscription,
        paymentMethod: fulfillment.paymentMethod,
        renewalUiConfig: fulfillment.renewalUiConfig,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 7. POST /api/payments/paystack/webhook — Webhook signé HMAC-SHA512
  // --------------------------------------------------------------------------
  if (path === '/api/payments/paystack/webhook' && method === 'POST') {
    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) {
      return errorResponse('Webhook Paystack non configuré.', 503, origin);
    }

    const rawBody = await request.text();
    const signature =
      request.headers.get('x-paystack-signature') ||
      request.headers.get('X-Paystack-Signature') ||
      '';

    const expectedSig = await computePaystackHmacSha512Hex(secretKey, rawBody);
    const sigValid = timingSafeEqualHex(signature, expectedSig);

    let eventPayload: any = null;
    try {
      eventPayload = JSON.parse(rawBody);
    } catch {
      eventPayload = null;
    }

    const eventType = String(eventPayload?.event || 'unknown');
    const eventRef = String(eventPayload?.data?.reference || '');
    const eventId = `wh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    await db
      .prepare(
        `INSERT INTO payment_webhook_events (
           id, provider, event_type, reference, signature_valid, processed, payload_json
         ) VALUES (?, 'paystack', ?, ?, ?, 0, ?)`
      )
      .bind(eventId, eventType, eventRef, sigValid ? 1 : 0, rawBody.slice(0, 32000))
      .run()
      .catch(() => {});

    if (!sigValid) {
      return errorResponse('Signature Paystack invalide.', 401, origin);
    }

    let processingNote = 'ignored';

    if (eventType === 'charge.success' && eventPayload?.data) {
      const data = eventPayload.data;
      const ref = String(data.reference || '').trim();
      let txRow: any = ref
        ? await db
            .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
            .bind(ref)
            .first()
        : null;

      // Cas d'un renouvellement automatique récurrent Paystack (nouvelle référence générée par Paystack pour une souscription existante !)
      if (!txRow && data?.plan?.plan_code) {
        const planCode = String(data.plan.plan_code || '').trim();
        const subCode = String(data.subscription_code || '').trim();
        const customerEmail = String(data?.customer?.email || '').trim().toLowerCase();

        // Résolution stricte par plan_code D1 (jamais fallback aveugle sur le dernier paiement de l'email si plusieurs abonnements existent)
        let resolvedPlanTable: 'storage' | 'ai' | 'app' | null = null;
        let resolvedPlan: any = null;
        if (planCode) {
          resolvedPlan = await db
            .prepare('SELECT * FROM app_subscription_plans WHERE paystack_plan_code = ? LIMIT 1')
            .bind(planCode)
            .first()
            .catch(() => null);
          if (resolvedPlan) resolvedPlanTable = 'app';
          if (!resolvedPlan) {
            resolvedPlan = await db
              .prepare('SELECT * FROM ai_subscription_plans WHERE paystack_plan_code = ? LIMIT 1')
              .bind(planCode)
              .first()
              .catch(() => null);
            if (resolvedPlan) resolvedPlanTable = 'ai';
          }
          if (!resolvedPlan) {
            resolvedPlan = await db
              .prepare('SELECT * FROM storage_subscription_plans WHERE paystack_plan_code = ? LIMIT 1')
              .bind(planCode)
              .first()
              .catch(() => null);
            if (resolvedPlan) resolvedPlanTable = 'storage';
          }
        }

        let prevTx: any = null;
        if (subCode) {
          prevTx = await db
            .prepare('SELECT * FROM payment_transactions WHERE paystack_subscription_code = ? ORDER BY created_at DESC LIMIT 1')
            .bind(subCode)
            .first()
            .catch(() => null);
        }
        if (!prevTx && customerEmail && resolvedPlan && resolvedPlanTable) {
          prevTx = await db
            .prepare(
              `SELECT * FROM payment_transactions
               WHERE LOWER(user_email) = ? AND status = 'paid' AND billing_mode = 'auto'
                 AND product_type = ? AND product_id = ?
               ORDER BY created_at DESC LIMIT 1`
            )
            .bind(customerEmail, resolvedPlanTable, String(resolvedPlan.id || ''))
            .first()
            .catch(() => null);
        }

        if (prevTx && ref) {
          const renewId = `tx_ren_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const isStorageRecurring = String(prevTx.product_type || '') === 'storage';
          // Prix attendu strictement imposé côté serveur (depuis la table de plans D1 ou la transaction initiale) — jamais copié aveuglément du webhook
          const expectedMajor = Math.max(
            0,
            Number(
              resolvedPlan?.price ??
                (isStorageRecurring ? prevTx.recurring_price_amount : prevTx.expected_amount) ??
                prevTx.expected_amount ??
                0
            )
          );
          const expectedMinor = Math.round(expectedMajor * 100);
          await db
            .prepare(
              `INSERT OR IGNORE INTO payment_transactions (
                 id, reference, user_id, user_name, user_email, user_phone,
                 product_type, product_id, product_name, app_key, app_name,
                 billing_mode, billing_cycle, duration_days,
                 expected_amount, expected_amount_minor, currency,
                 provider, paystack_subscription_code, status,
                 granted_storage_mb, granted_ai_credits,
                 target_storage_mb, recurring_price_amount, master_action
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?, ?, ?, ?, ?, 'paystack', ?, 'pending', ?, ?, ?, ?, ?)`
            )
            .bind(
              renewId,
              ref,
              prevTx.user_id,
              prevTx.user_name,
              prevTx.user_email,
              prevTx.user_phone,
              prevTx.product_type,
              prevTx.product_id,
              prevTx.product_name,
              prevTx.app_key,
              prevTx.app_name,
              prevTx.billing_cycle,
              prevTx.duration_days,
              expectedMajor,
              expectedMinor,
              String(prevTx.currency || data.currency || 'XOF').toUpperCase(),
              subCode || prevTx.paystack_subscription_code || '',
              isStorageRecurring ? 0 : prevTx.granted_storage_mb || 0,
              prevTx.granted_ai_credits || 0,
              isStorageRecurring ? Number(prevTx.target_storage_mb || prevTx.granted_storage_mb || 0) : 0,
              isStorageRecurring ? expectedMajor : 0,
              isStorageRecurring ? 'renew' : ''
            )
            .run()
            .catch(() => {});

          txRow = await db
            .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
            .bind(ref)
            .first();
        }
      }

      if (txRow) {
        const txSt = String(txRow.status || '').toLowerCase().trim();
        if (['refunded', 'disputed', 'cancelled', 'revoked'].includes(txSt)) {
          processingNote = `ignored_terminal_status:${txSt}`;
        } else {
          const check = validatePaystackVerificationPayload(txRow, data);
          if (check.ok) {
            const res = await fulfillPaidTransaction(db, txRow, data, { rawEnv, fetchFn });
            processingNote = res.alreadyFulfilled ? 'already_fulfilled' : `fulfilled:${res.deliverySummary}`;
          } else {
            processingNote = `rejected:${check.reason}`;
            await db
              .prepare(
                "UPDATE payment_transactions SET status = ?, failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ? AND status = 'pending'"
              )
              .bind(check.newStatus, check.reason, txRow.reference)
              .run()
              .catch(() => {});
          }
        }
      } else {
        processingNote = 'unknown_reference';
      }
    } else if (eventType === 'subscription.create' && eventPayload?.data) {
      const subCode = String(eventPayload.data.subscription_code || '').trim();
      const emailToken = String(eventPayload.data.email_token || '').trim();
      const planCode = String(eventPayload.data?.plan?.plan_code || '').trim();
      const customerEmail = String(eventPayload.data?.customer?.email || '').trim().toLowerCase();
      if (subCode && customerEmail && planCode) {
        const matchedAppPlan: any = await db
          .prepare('SELECT app_key FROM app_subscription_plans WHERE paystack_plan_code = ? LIMIT 1')
          .bind(planCode)
          .first()
          .catch(() => null);
        const targetAppKey = String(matchedAppPlan?.app_key || '').trim();
        if (targetAppKey) {
          await db
            .prepare(
              `UPDATE user_app_entitlements
               SET auto_renew = 1, paystack_subscription_code = ?, paystack_email_token = ?, updated_at = CURRENT_TIMESTAMP
               WHERE user_id IN (SELECT id FROM users WHERE LOWER(email) = ?)
                 AND app_key = ?`
            )
            .bind(subCode, emailToken, customerEmail, targetAppKey)
            .run()
            .catch(() => {});
          processingNote = `subscription_linked:${subCode}:${targetAppKey}`;
        } else {
          processingNote = `subscription_plan_unmatched:${planCode}`;
        }
      }
    } else if (
      (eventType === 'subscription.disable' || eventType === 'subscription.not_renew') &&
      eventPayload?.data?.subscription_code
    ) {
      const subCode = String(eventPayload.data.subscription_code);
      await db
        .prepare(
          'UPDATE user_app_entitlements SET auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE paystack_subscription_code = ?'
        )
        .bind(subCode)
        .run()
        .catch(() => {});
      processingNote = `auto_renew_disabled:${subCode}`;
    } else if (eventType === 'invoice.payment_failed' && eventPayload?.data) {
      processingNote = 'invoice_payment_failed_logged';
    } else if (
      (eventType === 'charge.dispute.create' ||
        eventType === 'charge.dispute.remind' ||
        eventType === 'refund.processed') &&
      eventPayload?.data
    ) {
      const disputeRef = String(
        eventPayload.data?.transaction?.reference ||
          eventPayload.data?.transaction_reference ||
          eventPayload.data?.reference ||
          ''
      ).trim();

      // Ne jamais bloquer d'abonnement suite au remboursement automatique de l'empreinte de liaison de carte (100 FCFA)
      // NI suite à un remboursement légitime initié depuis StudyCloud (`subscription_cancellation_refunds`) !
      if (!disputeRef || disputeRef.startsWith('SC-CARD-')) {
        processingNote = disputeRef ? 'ignored_card_verification_refund' : 'dispute_or_refund_missing_ref';
      } else {
        const isRefund = eventType.startsWith('refund.');
        const nowIso = new Date().toISOString();

        const legitCancelRefund: any = isRefund
          ? await db
              .prepare(
                `SELECT * FROM subscription_cancellation_refunds
                 WHERE payment_reference = ?
                   AND status IN ('refund_processing', 'refunded', 'manual_refund_required')
                 ORDER BY updated_at DESC LIMIT 1`
              )
              .bind(disputeRef)
              .first()
              .catch(() => null)
          : null;

        if (legitCancelRefund) {
          await db
            .prepare(
              `UPDATE subscription_cancellation_refunds
               SET status = 'refunded',
                   paystack_refund_status = 'processed',
                   refunded_at = COALESCE(refunded_at, ?),
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = ?`
            )
            .bind(nowIso, legitCancelRefund.id)
            .run()
            .catch(() => {});
          processingNote = `legit_cancel_refund_processed:${legitCancelRefund.id}`;
        } else {
        const reasonLabel = isRefund
          ? 'Remboursement Paystack effectué — accès suspendu'
          : 'Litige bancaire / Chargeback Paystack détecté';

        const txRow: any = await db
          .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
          .bind(disputeRef)
          .first()
          .catch(() => null);

        if (txRow) {
          await db
            .prepare(
              'UPDATE payment_transactions SET status = ?, failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ?'
            )
            .bind(isRefund ? 'refunded' : 'disputed', reasonLabel, disputeRef)
            .run()
            .catch(() => {});

          const linkedSub: any = await db
            .prepare(
              `SELECT * FROM active_subscriptions
               WHERE (id = ? AND ? != '') OR last_transaction_ref = ?
               ORDER BY updated_at DESC LIMIT 1`
            )
            .bind(String(txRow.subscription_id || ''), String(txRow.subscription_id || ''), disputeRef)
            .first()
            .catch(() => null);

          if (linkedSub) {
            await db
              .prepare(
                `UPDATE active_subscriptions
                 SET status = 'blocked',
                     blocked_at = COALESCE(blocked_at, ?),
                     renewal_mode = CASE WHEN renewal_mode = 'auto' THEN 'manual' ELSE renewal_mode END,
                     last_charge_error = ?,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`
              )
              .bind(nowIso, reasonLabel, linkedSub.id)
              .run()
              .catch(() => {});

            if (linkedSub.product_type === 'app' && linkedSub.app_key) {
              await db
                .prepare(
                  "UPDATE user_app_entitlements SET status = 'revoked', auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?"
                )
                .bind(linkedSub.user_id, linkedSub.app_key)
                .run()
                .catch(() => {});
            } else if (linkedSub.product_type === 'storage') {
              const revokeMb = Math.max(0, Number(txRow.granted_storage_mb || 0));
              if (revokeMb > 0) {
                await db
                  .prepare(
                    `UPDATE user_storage_quotas
                     SET paid_total_mb = MAX(0, COALESCE(paid_total_mb, 0) - ?),
                         paid_r2_mb = MAX(0, ROUND((MAX(0, COALESCE(paid_total_mb, 0) - ?)) / 2)),
                         paid_d1_mb = MAX(0, ROUND((MAX(0, COALESCE(paid_total_mb, 0) - ?)) / 2)),
                         updated_at = CURRENT_TIMESTAMP
                     WHERE user_id = ?`
                  )
                  .bind(revokeMb, revokeMb, revokeMb, linkedSub.user_id)
                  .run()
                  .catch(() => {});
              }
              await db
                .prepare(
                  "UPDATE user_subscriptions SET status = 'blocked', is_blocked = 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND status = 'active'"
                )
                .bind(linkedSub.user_id)
                .run()
                .catch(() => {});
            } else if (linkedSub.product_type === 'ai') {
              const revokeCredits = Math.max(0, Number(txRow.granted_ai_credits || 0));
              if (revokeCredits > 0) {
                await db
                  .prepare(
                    `UPDATE user_ai_credits
                     SET purchased_remaining = MAX(0, COALESCE(purchased_remaining, 0) - ?),
                         credits_balance = MAX(0, COALESCE(gift_remaining, 0) + MAX(0, COALESCE(purchased_remaining, 0) - ?)),
                         remaining_credits = MAX(0, COALESCE(gift_remaining, 0) + MAX(0, COALESCE(purchased_remaining, 0) - ?)),
                         updated_at = CURRENT_TIMESTAMP
                     WHERE user_id = ?`
                  )
                  .bind(revokeCredits, revokeCredits, revokeCredits, linkedSub.user_id)
                  .run()
                  .catch(() => {});
              }
            }

            await recordSubscriptionEvent(db, {
              subscriptionId: String(linkedSub.id),
              userId: String(linkedSub.user_id),
              eventType: 'chargeback_or_refund_revoked',
              actor: 'paystack_webhook',
              details: {
                webhookEvent: eventType,
                reference: disputeRef,
                reason: reasonLabel,
              },
            }).catch(() => {});

            processingNote = `revoked_by_${eventType}:${linkedSub.id}`;
          } else {
            processingNote = `tx_marked_${isRefund ? 'refunded' : 'disputed'}_no_sub:${disputeRef}`;
          }
        } else {
          processingNote = `dispute_or_refund_unknown_ref:${disputeRef}`;
        }
        }
      }
    }

    await db
      .prepare('UPDATE payment_webhook_events SET processed = 1, processing_note = ? WHERE id = ?')
      .bind(processingNote, eventId)
      .run()
      .catch(() => {});

    return jsonResponse({ success: true, received: true, event: eventType }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 8. POST /api/payments/admin/reverify — Revérification Paystack d'une transaction (appelé depuis le tableau de bord)
  // --------------------------------------------------------------------------
  if (path === '/api/payments/admin/reverify' && method === 'POST') {
    const adminAuth = verifyAdminApiAuth(request, rawEnv);
    if (!adminAuth.ok) {
      return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
    }
    const body: any = await request.json().catch(() => ({}));
    const reference = String(body.reference || '').trim();
    if (!reference) return errorResponse('reference requise.', 400, origin);

    const txRow: any = await db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .bind(reference)
      .first();
    if (!txRow) return errorResponse('Transaction introuvable.', 404, origin);

    const reverifyStatus = String(txRow.status || '').toLowerCase().trim();
    if (['refunded', 'disputed', 'cancelled', 'revoked'].includes(reverifyStatus)) {
      return jsonResponse(
        {
          success: false,
          verified: false,
          status: reverifyStatus,
          reason: `Transaction clôturée (${reverifyStatus}) — impossible de re-créditer.`,
        },
        200,
        origin
      );
    }

    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) return errorResponse('STUDYCLOUD_PAYSTACK_SECRET_KEY manquant.', 503, origin);

    const psRes = await fetchFn(
      `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${secretKey}` },
      }
    );
    const psJson: any = await psRes.json().catch(() => null);
    if (!psRes.ok || !psJson?.status || !psJson?.data) {
      return errorResponse(String(psJson?.message || 'Erreur Paystack verify.'), 502, origin);
    }

    const check = validatePaystackVerificationPayload(txRow, psJson.data);
    if (!check.ok) {
      await db
        .prepare(
          "UPDATE payment_transactions SET status = ?, failure_reason = ?, raw_verify_json = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ? AND status != 'paid'"
        )
        .bind(check.newStatus, check.reason, JSON.stringify(psJson.data).slice(0, 16000), reference)
        .run()
        .catch(() => {});
      return jsonResponse({ success: true, verified: false, status: check.newStatus, reason: check.reason }, 200, origin);
    }

    const fulfillment = await fulfillPaidTransaction(db, txRow, psJson.data, { rawEnv, fetchFn });
    return jsonResponse(
      {
        success: true,
        verified: true,
        alreadyFulfilled: fulfillment.alreadyFulfilled,
        deliverySummary: fulfillment.deliverySummary,
        transaction: fulfillment.transaction,
        subscription: fulfillment.subscription,
        paymentMethod: fulfillment.paymentMethod,
        renewalUiConfig: fulfillment.renewalUiConfig,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 9. GET /api/payments/my-transactions — Historique personnel de l'utilisateur connecté
  // --------------------------------------------------------------------------
  if (path === '/api/payments/my-transactions' && method === 'GET') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const res = await db
      .prepare(
        `SELECT id, reference, product_type, product_id, product_name, app_key, app_name,
                billing_mode, billing_cycle, duration_days, expected_amount, paid_amount,
                currency, provider, channel, network_label, status, fulfilled_at,
                granted_storage_mb, granted_ai_credits, entitlement_expires_at,
                failure_reason, created_at
         FROM payment_transactions
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 100`
      )
      .bind(String(authUser.userId))
      .all();

    return jsonResponse({ success: true, transactions: res.results || [] }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 10. POST /api/payments/paystack/charge-mobile — Interface 100 % StudyCloud (Charge API Wave / Orange / MTN)
  // --------------------------------------------------------------------------
  if (path === '/api/payments/paystack/charge-mobile' && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Connexion requise pour effectuer un paiement.', 401, origin);
    }

    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) {
      return errorResponse(
        'Passerelle Paystack non configurée sur le serveur (STUDYCLOUD_PAYSTACK_SECRET_KEY manquant).',
        503,
        origin
      );
    }

    const config = await readPaymentGatewayConfig(db, rawEnv);
    if (!config.paystackEnabled) {
      return errorResponse('Le paiement Paystack est temporairement désactivé par l’administrateur.', 503, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const productType = String(body.productType || '').trim().toLowerCase() as PaymentProductType;
    const productId = String(body.productId || '').trim();
    const provider = normalizeMobileMoneyProvider(body.provider);
    const countryIso = String(body.countryIso || '').trim().toUpperCase();
    const normalizedPhone = normalizeIvoryCoastPhone(body.phone, countryIso);
    const billingCycle = (
      body.billingCycle === 'annual'
        ? 'annual'
        : body.billingCycle === 'one_time'
        ? 'one_time'
        : body.billingCycle === 'infinite'
        ? 'infinite'
        : 'monthly'
    ) as 'monthly' | 'annual' | 'one_time' | 'infinite';

    if (!['storage', 'ai', 'app'].includes(productType) || !productId) {
      return errorResponse('Type de produit ou identifiant de forfait manquant.', 400, origin);
    }
    if (!provider) {
      return errorResponse('Opérateur Mobile Money invalide (Wave, Orange Money ou MTN MoMo requis).', 400, origin);
    }
    if (!normalizedPhone || normalizedPhone.length < 8 || normalizedPhone.length > 15) {
      return errorResponse('Veuillez saisir un numéro Mobile Money valide (ex : 07 00 00 00 00).', 400, origin);
    }

    const userId = String(authUser.userId);
    const userRow: any = await db
      .prepare('SELECT id, name, email, phone FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);

    const userEmail = String(userRow?.email || authUser.email || '').trim();
    if (!userEmail || !userEmail.includes('@')) {
      return errorResponse('Une adresse e-mail valide sur votre compte StudyCloud est requise.', 400, origin);
    }
    const userName = String(userRow?.name || authUser.name || 'Utilisateur StudyCloud').trim();

    let planRow: any = null;
    let appKey = '';
    let appName = '';
    let grantedStorageMb = 0;
    let grantedAiCredits = 0;
    let targetStorageMb = 0;
    let recurringPriceAmount = 0;
    let masterAction = '';
    let prorataCreditAmount = 0;
    let downgradeRequestId = '';
    let masterPriceOverrideMajor: number | null = null;
    let masterDurationOverride: number | null = null;
    let masterBillingModeOverride: BillingMode | null = null;
    let linkedAdCampaignId = '';

    if (productType === 'storage') {
      appKey = 'storage';
      appName = 'Stockage Cloud';

      if (productId === 'storage_master_downgrade') {
        const reqId = String(body.downgradeRequestId || body.downgrade_request_id || '').trim();
        if (!reqId) {
          return errorResponse('Identifiant de demande de réduction requis.', 400, origin);
        }
        const dgRow: any = await db
          .prepare(
            "SELECT * FROM storage_downgrade_requests WHERE id = ? AND user_id = ? AND status = 'pending_payment' LIMIT 1"
          )
          .bind(reqId, userId)
          .first()
          .catch(() => null);
        if (!dgRow) {
          return errorResponse('Demande de réduction introuvable, expirée ou déjà traitée.', 404, origin);
        }
        const dueAmount = Math.max(0, Math.round(Number(dgRow.consumed_prorata_amount || 0)));
        if (dueAmount <= 0) {
          return errorResponse('Aucun montant prorata à régler : utilisez le bouton d’activation directe.', 400, origin);
        }
        masterAction = 'downgrade';
        downgradeRequestId = String(dgRow.id);
        grantedStorageMb = 0;
        targetStorageMb = Math.max(0, Number(dgRow.target_paid_mb || 0));
        recurringPriceAmount = Math.max(0, Number(dgRow.target_monthly_price || 0));
        prorataCreditAmount = 0;
        masterPriceOverrideMajor = dueAmount;
        masterDurationOverride = Math.max(1, Number(dgRow.duration_days || 30));
        masterBillingModeOverride = 'manual';
        planRow = {
          id: productId,
          name: `Réduction Stockage → ${formatStorageMbFr(targetStorageMb)}`,
          storage_mb: 0,
          price: dueAmount,
          primary_currency: String(dgRow.currency || 'XOF').toUpperCase(),
          billing_mode: 'manual',
          duration_days: masterDurationOverride,
          is_auto_billing: 0,
        };
      } else if (productId === 'storage_master_upgrade' || productId === 'storage_master_renew') {
        const masterCfg = await readStorageMasterCardConfig(db);
        if (!masterCfg.enabled) {
          return errorResponse('La Carte Maîtresse de stockage est temporairement désactivée.', 400, origin);
        }
        const userState = await readStorageMasterUserState(db, userId, masterCfg);
        const actionType: 'upgrade' | 'renew' =
          productId === 'storage_master_renew' ? 'renew' : 'upgrade';
        const quote = computeStorageMasterQuote(
          masterCfg,
          userState,
          actionType,
          Number(body.targetPaidMb || 0)
        );
        if (!quote.ok) {
          return errorResponse(quote.error || 'Opération stockage invalide.', 400, origin);
        }
        masterAction = actionType;
        grantedStorageMb = quote.addedMb;
        targetStorageMb = quote.targetPaidMb;
        recurringPriceAmount = quote.newMonthlyPriceFcfa;
        prorataCreditAmount = quote.unusedCreditFcfa;
        masterPriceOverrideMajor = quote.amountDueFcfa;
        masterDurationOverride = quote.durationDays;
        masterBillingModeOverride = quote.billingMode;
        planRow = {
          id: productId,
          name:
            actionType === 'renew'
              ? `Renouvellement Stockage ${formatStorageMbFr(quote.targetPaidMb)}`
              : `Stockage ${formatStorageMbFr(quote.targetPaidMb)}`,
          storage_mb: quote.addedMb,
          price: quote.amountDueFcfa,
          primary_currency: 'XOF',
          billing_mode: quote.billingMode,
          duration_days: quote.durationDays,
          is_auto_billing: quote.billingMode === 'auto' ? 1 : 0,
        };
      } else {
        planRow = await db
          .prepare('SELECT * FROM storage_subscription_plans WHERE id = ? AND (is_active = 1 OR is_active IS NULL) LIMIT 1')
          .bind(productId)
          .first();
        if (planRow) {
          grantedStorageMb = Math.max(0, Number(planRow?.storage_mb || 0));
          const masterCfg = await readStorageMasterCardConfig(db);
          const userState = await readStorageMasterUserState(db, userId, masterCfg);
          if (
            userState.hasActiveSubscription &&
            !userState.isExpired &&
            userState.planId === String(planRow.id) &&
            userState.paidMb >= grantedStorageMb
          ) {
            return errorResponse(
              'Vous êtes déjà abonné à ce forfait de stockage. Utilisez la Carte Maîtresse pour le renouveler ou augmenter votre quota.',
              409,
              origin
            );
          }
          if (userState.paidMb > 0) {
            masterAction = 'booster';
            targetStorageMb = userState.paidMb + grantedStorageMb;
          } else {
            masterAction = 'initial_card';
            targetStorageMb = grantedStorageMb;
          }
        }
      }
    } else if (productType === 'ai') {
      planRow = await db
        .prepare('SELECT * FROM ai_subscription_plans WHERE id = ? AND (is_active = 1 OR is_active IS NULL) LIMIT 1')
        .bind(productId)
        .first();
      appKey = 'ai';
      appName = 'Crédits IA StudyCloud';
      grantedAiCredits = Math.max(0, Number(planRow?.credits_count || 0));
    } else {
      if (productId === 'studymarket_ad_custom_topup' || productId === 'studymarket_ad_campaign_pay') {
        await ensureStudyMarketAdTables(db);
        appKey = 'studymarket';
        appName = 'StudyMarket — Publicités & Boost';
        if (productId === 'studymarket_ad_campaign_pay') {
          const campId = String(body.adCampaignId || body.ad_campaign_id || '').trim();
          const camp: any = campId
            ? await db
                .prepare("SELECT id, name, total_budget, duration_days FROM seller_ad_campaigns WHERE id = ? AND seller_id = ? AND payment_status = 'pending_payment' LIMIT 1")
                .bind(campId, userId)
                .first()
                .catch(() => null)
            : null;
          if (!camp) {
            return errorResponse('Campagne publicitaire introuvable ou déjà réglée.', 404, origin);
          }
          const wallet: any = await db
            .prepare('SELECT gift_balance_fcfa, paid_balance_fcfa FROM seller_ad_wallets WHERE user_id = ? LIMIT 1')
            .bind(userId)
            .first()
            .catch(() => null);
          const avail = Math.max(0, Number(wallet?.gift_balance_fcfa || 0) + Number(wallet?.paid_balance_fcfa || 0));
          const total = Math.max(500, Math.round(Number(camp.total_budget || 0)));
          const useWallet = body.useWalletBalance !== false;
          const dueFcfa = Math.max(100, useWallet ? Math.max(100, Math.round(total - avail)) : total);
          linkedAdCampaignId = String(camp.id);
          masterPriceOverrideMajor = dueFcfa;
          masterDurationOverride = Math.max(1, Number(camp.duration_days || 7));
          masterBillingModeOverride = 'manual';
          planRow = {
            id: productId,
            app_key: 'studymarket',
            name: `Campagne Pub — ${String(camp.name || '')}`,
            price: dueFcfa,
            primary_currency: 'XOF',
            billing_mode: 'manual',
            duration_days: masterDurationOverride,
            is_auto_billing: 0,
          };
        } else {
          const customAmt = Math.round(Number(body.customAmountFcfa || 0));
          if (!Number.isFinite(customAmt) || customAmt < 500 || customAmt > 2000000) {
            return errorResponse('Montant de recharge invalide (entre 500 FCFA et 2 000 000 FCFA).', 400, origin);
          }
          masterPriceOverrideMajor = customAmt;
          masterDurationOverride = 30;
          masterBillingModeOverride = 'manual';
          planRow = {
            id: productId,
            app_key: 'studymarket',
            name: `Recharge Carte Pub Visa (${customAmt.toLocaleString('fr-FR')} FCFA)`,
            price: customAmt,
            primary_currency: 'XOF',
            billing_mode: 'manual',
            duration_days: 30,
            is_auto_billing: 0,
          };
        }
      } else {
        planRow = await db
          .prepare('SELECT * FROM app_subscription_plans WHERE id = ? AND is_active = 1 LIMIT 1')
          .bind(productId)
          .first();
        if (planRow) {
          appKey = sanitizeAppKey(planRow.app_key);
          const appRow: any = await db
            .prepare('SELECT * FROM monetized_apps WHERE app_key = ? LIMIT 1')
            .bind(appKey)
            .first()
            .catch(() => null);
          appName = String(appRow?.name || appKey);
          if (appKey === 'studymarket' && body.adCampaignId) {
            const campCheck: any = await db
              .prepare("SELECT id FROM seller_ad_campaigns WHERE id = ? AND seller_id = ? AND payment_status = 'pending_payment' LIMIT 1")
              .bind(String(body.adCampaignId).trim(), userId)
              .first()
              .catch(() => null);
            if (campCheck?.id) linkedAdCampaignId = String(campCheck.id);
          }
        }
      }
    }

    if (!planRow) {
      return errorResponse('Forfait introuvable ou désactivé.', 404, origin);
    }

    const billingMode =
      masterBillingModeOverride ||
      normalizeBillingMode(
        planRow.billing_mode,
        planRow.is_auto_billing,
        planRow.pricing_model
      );
    const resolvedPricing = resolvePlanPriceMajor(
      planRow,
      billingMode === 'infinite' ? 'infinite' : billingCycle,
      'XOF'
    );
    const amountMajor =
      masterPriceOverrideMajor !== null ? masterPriceOverrideMajor : resolvedPricing.amountMajor;
    const currency = masterPriceOverrideMajor !== null ? 'XOF' : resolvedPricing.currency;
    const durationDays =
      masterDurationOverride !== null ? masterDurationOverride : resolvedPricing.durationDays;
    if (productType === 'storage' && recurringPriceAmount <= 0) {
      if (masterAction === 'booster') {
        const masterCfg = await readStorageMasterCardConfig(db);
        const uState = await readStorageMasterUserState(db, userId, masterCfg);
        const boosterQuote = computeStorageBoosterQuote(
          masterCfg,
          uState,
          amountMajor,
          grantedStorageMb,
          durationDays,
          billingMode
        );
        masterAction = boosterQuote.mode;
        targetStorageMb = boosterQuote.targetPaidMb;
        recurringPriceAmount = boosterQuote.newMonthlyPriceFcfa;
        prorataCreditAmount = boosterQuote.unusedCreditFcfa;
        masterPriceOverrideMajor = boosterQuote.amountDueFcfa;
        masterDurationOverride = boosterQuote.durationDays;
      } else {
        recurringPriceAmount = amountMajor;
      }
    }
    const finalAmountMajor =
      masterPriceOverrideMajor !== null ? masterPriceOverrideMajor : amountMajor;
    const finalCurrency = masterPriceOverrideMajor !== null ? 'XOF' : currency;
    const finalDurationDays =
      masterDurationOverride !== null ? masterDurationOverride : durationDays;
    const amountMinor = toPaystackAmountMinor(finalAmountMajor);
    if (amountMinor <= 0) {
      return errorResponse('Montant du forfait invalide.', 400, origin);
    }

    const reference = `SC-PAY-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const networkLabel = getMobileProviderLabel(provider);

    await db
      .prepare(
        `INSERT INTO payment_transactions (
           id, reference, user_id, user_name, user_email, user_phone,
           product_type, product_id, product_name, app_key, app_name,
           billing_mode, billing_cycle, duration_days,
           expected_amount, expected_amount_minor, currency,
           provider, channel, network_label, status, granted_storage_mb, granted_ai_credits,
           target_storage_mb, recurring_price_amount, master_action, prorata_credit_amount, downgrade_request_id, ad_campaign_id,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paystack', 'mobile_money', ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .bind(
        txId,
        reference,
        userId,
        userName,
        userEmail,
        normalizedPhone,
        productType,
        productId,
        String(planRow.name || 'Forfait StudyCloud'),
        appKey,
        appName,
        billingMode,
        billingMode === 'infinite' ? 'infinite' : billingCycle,
        finalDurationDays,
        finalAmountMajor,
        amountMinor,
        finalCurrency,
        networkLabel,
        grantedStorageMb,
        grantedAiCredits,
        targetStorageMb,
        recurringPriceAmount,
        masterAction,
        prorataCreditAmount,
        downgradeRequestId,
        linkedAdCampaignId
      )
      .run();

    const isCiLocal10 = /^0\d{9}$/.test(normalizedPhone);
    const e164CiPhone = isCiLocal10 ? `+225${normalizedPhone}` : normalizedPhone;
    const primaryChargePhone = provider === 'wave' && isCiLocal10 ? e164CiPhone : normalizedPhone;
    const altChargePhone =
      isCiLocal10 ? (primaryChargePhone === e164CiPhone ? normalizedPhone : e164CiPhone) : '';
    const effectiveCallbackUrl = config.callbackUrl || DEFAULT_CALLBACK_URL;

    const buildChargePayload = (refCode: string, phoneToUse: string) => ({
      email: userEmail,
      amount: amountMinor,
      currency: finalCurrency,
      reference: refCode,
      callback_url: effectiveCallbackUrl,
      mobile_money: {
        phone: phoneToUse,
        provider,
      },
      metadata: {
        user_id: userId,
        user_name: userName,
        product_type: productType,
        product_id: productId,
        product_name: String(planRow.name || ''),
        app_key: appKey,
        app_name: appName,
        billing_mode: billingMode,
        billing_cycle: billingMode === 'infinite' ? 'infinite' : billingCycle,
        duration_days: finalDurationDays,
        mobile_provider: provider,
      },
    });

    const sendPaystackCharge = async (refCode: string, phoneToUse: string) => {
      const r = await fetchFn(`${PAYSTACK_API_BASE}/charge`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildChargePayload(refCode, phoneToUse)),
      });
      const j = await r.json().catch(() => null);
      return { res: r, json: j };
    };

    let activeRef = reference;
    let psRes: Response;
    let psJson: any = null;
    try {
      const attempt1 = await sendPaystackCharge(activeRef, primaryChargePhone);
      psRes = attempt1.res;
      psJson = attempt1.json;

      // Si le format téléphone (+225 vs 10 chiffres local) échoue en Côte d'Ivoire, retenter 1 fois avec l'autre format
      if ((!psRes.ok || !psJson?.status || !psJson?.data) && altChargePhone) {
        const retryRef = `${reference}-R1`;
        await db
          .prepare('UPDATE payment_transactions SET reference = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .bind(retryRef, txId)
          .run()
          .catch(() => {});
        activeRef = retryRef;
        const attempt2 = await sendPaystackCharge(activeRef, altChargePhone);
        psRes = attempt2.res;
        psJson = attempt2.json;
      }
    } catch (netErr: any) {
      await db
        .prepare(
          "UPDATE payment_transactions SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        )
        .bind(String(netErr?.message || 'Erreur réseau passerelle'), txId)
        .run()
        .catch(() => {});
      return errorResponse(
        `Impossible de joindre ${networkLabel} pour le moment. Vérifiez votre connexion et réessayez.`,
        502,
        origin
      );
    }

    if (!psRes.ok || !psJson?.status || !psJson?.data) {
      const rawErrMsg = String(
        psJson?.data?.message ||
          psJson?.message ||
          `Initialisation ${networkLabel} refusée.`
      );

      // Pour Wave (flux redirection app-to-app en Côte d'Ivoire), si /charge direct est rejeté par la passerelle,
      // basculer automatiquement et de manière transparente sur le portail sécurisé Paystack (channels: mobile_money) !
      if (provider === 'wave') {
        try {
          const checkoutRef = `${reference}-W1`;
          const initRes = await fetchFn(`${PAYSTACK_API_BASE}/transaction/initialize`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${secretKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              email: userEmail,
              amount: amountMinor,
              currency: finalCurrency,
              reference: checkoutRef,
              callback_url: effectiveCallbackUrl,
              channels: ['mobile_money'],
              metadata: {
                user_id: userId,
                user_name: userName,
                product_type: productType,
                product_id: productId,
                product_name: String(planRow.name || ''),
                app_key: appKey,
                app_name: appName,
                billing_mode: billingMode,
                billing_cycle: billingMode === 'infinite' ? 'infinite' : billingCycle,
                duration_days: finalDurationDays,
                mobile_provider: 'wave',
                wave_charge_fallback_from: rawErrMsg.slice(0, 200),
              },
            }),
          });
          const initJson: any = await initRes.json().catch(() => null);
          if (initRes.ok && initJson?.status && initJson?.data?.access_code) {
            await db
              .prepare(
                "UPDATE payment_transactions SET reference = ?, paystack_access_code = ?, status = 'pending', failure_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
              )
              .bind(checkoutRef, String(initJson.data.access_code), txId)
              .run()
              .catch(() => {});
            return jsonResponse(
              {
                success: true,
                chargeStatus: 'checkout_inline',
                reference: checkoutRef,
                accessCode: String(initJson.data.access_code),
                openUrl: String(initJson.data.authorization_url || ''),
                provider,
                networkLabel,
                amount: finalAmountMajor,
                currency: finalCurrency,
                displayText: 'Finalisez votre paiement Wave en toute sécurité.',
                mode: detectPaystackMode(secretKey),
              },
              200,
              origin
            );
          }
        } catch {
          // Si le fallback checkout échoue aussi, renvoyer l'erreur française propre ci-dessous
        }
      }

      const errMsg = translatePaystackErrorFr(
        rawErrMsg,
        `${networkLabel} n’a pas pu traiter votre paiement pour le moment. Essayez via le bouton ci-dessous ou un autre moyen.`,
        networkLabel
      );
      await db
        .prepare(
          "UPDATE payment_transactions SET status = 'failed', failure_reason = ?, raw_verify_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        )
        .bind(rawErrMsg, JSON.stringify(psJson || {}).slice(0, 16000), txId)
        .run()
        .catch(() => {});
      return jsonResponse(
        {
          success: false,
          error: errMsg,
          reference: activeRef,
          provider,
          fallbackSuggested: true,
        },
        200,
        origin
      );
    }

    const data = psJson.data;
    const chargeStatus = String(data.status || 'pending').toLowerCase();
    const displayText = String(data.display_text || data.message || '').trim();
    const openUrl = String(data.url || '').trim();

    if (chargeStatus === 'success') {
      const txRow: any = await db
        .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
        .bind(activeRef)
        .first();
      const check = validatePaystackVerificationPayload(txRow, data);
      if (check.ok) {
        const fulfillment = await fulfillPaidTransaction(db, txRow, data, { rawEnv, fetchFn });
        return jsonResponse(
          {
            success: true,
            chargeStatus: 'success',
            verified: true,
            reference: activeRef,
            provider,
            networkLabel,
            amount: finalAmountMajor,
            currency: finalCurrency,
            deliverySummary: fulfillment.deliverySummary,
            transaction: fulfillment.transaction,
            subscription: fulfillment.subscription,
            paymentMethod: fulfillment.paymentMethod,
            renewalUiConfig: fulfillment.renewalUiConfig,
          },
          200,
          origin
        );
      }
    }

    if (chargeStatus === 'failed') {
      const reason = translatePaystackErrorFr(
        displayText,
        `Paiement refusé par ${networkLabel}. Vérifiez votre solde ou choisissez un autre moyen.`,
        networkLabel
      );
      await db
        .prepare(
          "UPDATE payment_transactions SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        )
        .bind(displayText || reason, txId)
        .run()
        .catch(() => {});
      return jsonResponse(
        {
          success: false,
          chargeStatus: 'failed',
          reference: activeRef,
          error: reason,
          fallbackSuggested: true,
        },
        200,
        origin
      );
    }

    return jsonResponse(
      {
        success: true,
        chargeStatus:
          chargeStatus === 'send_otp'
            ? 'send_otp'
            : chargeStatus === 'open_url' || openUrl
            ? 'open_url'
            : 'pay_offline',
        reference: activeRef,
        provider,
        networkLabel,
        amount: finalAmountMajor,
        currency: finalCurrency,
        displayText:
          displayText ||
          (provider === 'wave'
            ? 'Ouvrez votre application Wave pour confirmer le paiement.'
            : `Validez la demande ${networkLabel} sur votre téléphone (${normalizedPhone}).`),
        openUrl: openUrl || undefined,
        mode: detectPaystackMode(secretKey),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 11. POST /api/payments/paystack/submit-otp — Validation du code OTP Mobile Money
  // --------------------------------------------------------------------------
  if (path === '/api/payments/paystack/submit-otp' && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }

    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) {
      return errorResponse('Passerelle Paystack non configurée.', 503, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const reference = String(body.reference || '').trim();
    const otp = String(body.otp || '').trim();
    if (!reference || !otp) {
      return errorResponse('Référence et code OTP requis.', 400, origin);
    }

    // Anti-IDOR strict
    const txRow: any = await db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? AND user_id = ? LIMIT 1')
      .bind(reference, String(authUser.userId))
      .first();
    if (!txRow) {
      return errorResponse('Transaction introuvable ou non autorisée.', 404, origin);
    }

    const txStatusLower = String(txRow.status || '').toLowerCase().trim();
    if (['refunded', 'disputed', 'cancelled', 'revoked'].includes(txStatusLower)) {
      return jsonResponse(
        {
          success: false,
          verified: false,
          status: txStatusLower,
          error: 'Cette transaction a été remboursée, contestée ou annulée et ne peut plus être appliquée.',
        },
        200,
        origin
      );
    }

    if (txRow.status === 'paid' && txRow.fulfilled_at) {
      return jsonResponse(
        {
          success: true,
          chargeStatus: 'success',
          verified: true,
          alreadyFulfilled: true,
          transaction: txRow,
        },
        200,
        origin
      );
    }

    let psRes: Response;
    let psJson: any = null;
    try {
      psRes = await fetchFn(`${PAYSTACK_API_BASE}/charge/submit_otp`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ otp, reference }),
      });
      psJson = await psRes.json().catch(() => null);
    } catch {
      return errorResponse('Erreur réseau lors de la soumission du code OTP.', 502, origin);
    }

    if (!psRes.ok || !psJson?.status || !psJson?.data) {
      return jsonResponse(
        {
          success: false,
          chargeStatus: 'send_otp',
          error: String(psJson?.data?.message || psJson?.message || 'Code OTP invalide ou expiré.'),
        },
        200,
        origin
      );
    }

    const data = psJson.data;
    const chargeStatus = String(data.status || 'pending').toLowerCase();
    const displayText = String(data.display_text || data.message || '').trim();
    const openUrl = String(data.url || '').trim();

    if (chargeStatus === 'success') {
      const check = validatePaystackVerificationPayload(txRow, data);
      if (!check.ok) {
        return jsonResponse({ success: false, verified: false, error: check.reason }, 200, origin);
      }
      const fulfillment = await fulfillPaidTransaction(db, txRow, data, { rawEnv, fetchFn });
      return jsonResponse(
        {
          success: true,
          chargeStatus: 'success',
          verified: true,
          alreadyFulfilled: fulfillment.alreadyFulfilled,
          deliverySummary: fulfillment.deliverySummary,
          transaction: fulfillment.transaction,
          subscription: fulfillment.subscription,
          paymentMethod: fulfillment.paymentMethod,
          renewalUiConfig: fulfillment.renewalUiConfig,
        },
        200,
        origin
      );
    }

    if (chargeStatus === 'failed') {
      await db
        .prepare(
          "UPDATE payment_transactions SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ? AND status = 'pending'"
        )
        .bind(displayText || 'Code OTP refusé', reference)
        .run()
        .catch(() => {});
      return jsonResponse(
        {
          success: false,
          chargeStatus: 'failed',
          error: displayText || 'Paiement refusé après validation OTP.',
        },
        200,
        origin
      );
    }

    return jsonResponse(
      {
        success: true,
        chargeStatus: openUrl || chargeStatus === 'open_url' ? 'open_url' : 'pay_offline',
        verified: false,
        reference,
        displayText: displayText || 'Veuillez finaliser la confirmation sur votre téléphone.',
        openUrl: openUrl || undefined,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 12. GET /api/billing/my-subscriptions — Tous les abonnements & cartes masquées de l'utilisateur
  // --------------------------------------------------------------------------
  if (path === '/api/billing/my-subscriptions' && method === 'GET') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);

    const subsRes = await db
      .prepare('SELECT * FROM active_subscriptions WHERE user_id = ? ORDER BY updated_at DESC, created_at DESC LIMIT 100')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    const pmRes = await db
      .prepare('SELECT * FROM user_payment_methods WHERE user_id = ? AND is_active = 1 ORDER BY is_default DESC, updated_at DESC')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    const evRes = await db
      .prepare(
        `SELECT id, subscription_id, event_type, actor, details_json, created_at
         FROM subscription_events
         WHERE user_id = ?
           AND LOWER(COALESCE(actor, '')) != 'admin'
           AND event_type NOT IN ('admin_updated', 'admin_created', 'email_sent', 'updated')
         ORDER BY created_at DESC LIMIT 50`
      )
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));

    const pmById = new Map<string, any>();
    const maskedPaymentMethods: any[] = [];
    for (const pm of pmRes.results || []) {
      const masked = maskPaymentMethodForClient(pm);
      if (masked) {
        pmById.set(masked.id, masked);
        maskedPaymentMethods.push(masked);
      }
    }

    const subscriptions = (subsRes.results || []).map((s: any) => ({
      ...s,
      countdown: computeSubscriptionCountdown(s.current_period_end, s.is_infinite, s.grace_until),
      paymentMethod: s.payment_method_id ? pmById.get(String(s.payment_method_id)) || null : null,
      canEnableAuto: Number(s.is_infinite) !== 1 && Number(s.plan_allows_auto) === 1 && maskedPaymentMethods.length > 0,
    }));

    const { featureEntitlements, teamCoveredApps } = await getUserFeatureEntitlementsAndTeamApps(
      db,
      userId
    ).catch(() => ({ featureEntitlements: [], teamCoveredApps: [] }));

    return jsonResponse(
      {
        success: true,
        subscriptions,
        paymentMethods: maskedPaymentMethods,
        recentEvents: evRes.results || [],
        featureEntitlements,
        teamCoveredApps,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 13. PATCH /api/billing/subscriptions/:id/renewal-mode — Choix utilisateur Auto <-> Manuel (Anti-IDOR)
  // --------------------------------------------------------------------------
  const renewalMatch = path.match(/^\/api\/billing\/subscriptions\/([^/]+)\/renewal-mode$/);
  if (renewalMatch && (method === 'PATCH' || method === 'POST')) {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const subId = decodeURIComponent(renewalMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const requestedMode = String(body.renewalMode || body.renewal_mode || '').trim().toLowerCase();

    if (requestedMode !== 'auto' && requestedMode !== 'manual') {
      return errorResponse('Mode de renouvellement invalide (auto ou manual attendu).', 400, origin);
    }

    // Anti-IDOR strict : l'utilisateur ne peut modifier QUE ses propres abonnements
    const sub: any = await db
      .prepare('SELECT * FROM active_subscriptions WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(subId, userId)
      .first();
    if (!sub) {
      return errorResponse('Abonnement introuvable ou non autorisé.', 404, origin);
    }

    if (Number(sub.is_infinite) === 1 || sub.renewal_mode === 'infinite') {
      return errorResponse('Un abonnement à vie (Infini) ne nécessite aucun renouvellement.', 400, origin);
    }

    let linkedPaymentMethodId = String(sub.payment_method_id || '');
    let maskedCard: any = null;

    if (requestedMode === 'auto') {
      if (Number(sub.plan_allows_auto) !== 1) {
        return errorResponse('Ce forfait autorise uniquement le renouvellement manuel.', 400, origin);
      }
      const wantedPmId = String(body.paymentMethodId || body.payment_method_id || linkedPaymentMethodId || '').trim();
      let pmRow: any = null;
      if (wantedPmId) {
        pmRow = await db
          .prepare('SELECT * FROM user_payment_methods WHERE id = ? AND user_id = ? AND is_active = 1 AND reusable = 1 LIMIT 1')
          .bind(wantedPmId, userId)
          .first()
          .catch(() => null);
      }
      if (!pmRow) {
        pmRow = await db
          .prepare('SELECT * FROM user_payment_methods WHERE user_id = ? AND is_active = 1 AND reusable = 1 ORDER BY is_default DESC, updated_at DESC LIMIT 1')
          .bind(userId)
          .first()
          .catch(() => null);
      }
      if (!pmRow) {
        return errorResponse(
          'Aucune carte bancaire enregistrée sur votre compte. Ajoutez une carte Visa ou Mastercard pour activer le paiement automatique.',
          400,
          origin
        );
      }
      linkedPaymentMethodId = String(pmRow.id);
      const updatedCard = await syncCardPermissionFlagForService(
        db,
        linkedPaymentMethodId,
        userId,
        String(sub.product_type || ''),
        String(sub.app_key || ''),
        true
      );
      maskedCard = maskPaymentMethodForClient(updatedCard || pmRow);
    } else if (linkedPaymentMethodId) {
      // Si l'utilisateur bascule en manuel et n'a plus d'autre abonnement auto actif pour ce même service sur cette carte,
      // on décoche proprement ce service sur la carte.
      const otherAuto = await db
        .prepare(
          `SELECT id FROM active_subscriptions
           WHERE user_id = ? AND payment_method_id = ? AND product_type = ? AND app_key = ?
             AND renewal_mode = 'auto' AND status IN ('active', 'grace', 'past_due') AND id != ?
           LIMIT 1`
        )
        .bind(userId, linkedPaymentMethodId, String(sub.product_type || ''), String(sub.app_key || ''), subId)
        .first()
        .catch(() => null);
      if (!otherAuto) {
        await syncCardPermissionFlagForService(
          db,
          linkedPaymentMethodId,
          userId,
          String(sub.product_type || ''),
          String(sub.app_key || ''),
          false
        );
      }
    }

    await db
      .prepare(
        `UPDATE active_subscriptions
         SET renewal_mode = ?,
             user_confirmed_renewal = 1,
             payment_method_id = ?,
             cancel_at_period_end = CASE WHEN ? = 'auto' THEN 0 ELSE cancel_at_period_end END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`
      )
      .bind(requestedMode, linkedPaymentMethodId, requestedMode, subId, userId)
      .run();

    // Synchroniser user_app_entitlements.auto_renew si abonnement application
    if (sub.product_type === 'app' && sub.app_key) {
      await db
        .prepare('UPDATE user_app_entitlements SET auto_renew = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
        .bind(requestedMode === 'auto' ? 1 : 0, userId, sub.app_key)
        .run()
        .catch(() => {});
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: subId,
      userId,
      eventType: requestedMode === 'auto' ? 'switched_to_auto' : 'switched_to_manual',
      actor: 'user',
      details: {
        previousMode: sub.renewal_mode,
        newMode: requestedMode,
        paymentMethodId: linkedPaymentMethodId || null,
      },
    });

    const updatedSub = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subId).first();
    return jsonResponse(
      {
        success: true,
        subscription: updatedSub
          ? {
              ...updatedSub,
              countdown: computeSubscriptionCountdown(updatedSub.current_period_end, updatedSub.is_infinite, updatedSub.grace_until),
              paymentMethod: maskedCard,
            }
          : null,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 14. DELETE /api/billing/payment-methods/:id — Retirer une carte enregistrée (bascule auto -> manuel)
  // --------------------------------------------------------------------------
  const pmDeleteMatch = path.match(/^\/api\/billing\/payment-methods\/([^/]+)$/);
  if (pmDeleteMatch && method === 'DELETE') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const pmId = decodeURIComponent(pmDeleteMatch[1]);

    const pmRow: any = await db
      .prepare('SELECT * FROM user_payment_methods WHERE id = ? AND user_id = ? AND is_active = 1 LIMIT 1')
      .bind(pmId, userId)
      .first();
    if (!pmRow) {
      return errorResponse('Carte introuvable ou non autorisée.', 404, origin);
    }

    await db
      .prepare('UPDATE user_payment_methods SET is_active = 0, is_default = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
      .bind(pmId, userId)
      .run();

    // Basculer en mode manuel tous les abonnements automatiques qui reposaient sur cette carte
    const affectedRes = await db
      .prepare("SELECT id, product_type, app_key FROM active_subscriptions WHERE user_id = ? AND payment_method_id = ? AND renewal_mode = 'auto'")
      .bind(userId, pmId)
      .all()
      .catch(() => ({ results: [] }));

    await db
      .prepare(
        `UPDATE active_subscriptions
         SET renewal_mode = CASE WHEN renewal_mode = 'auto' THEN 'manual' ELSE renewal_mode END,
             payment_method_id = '',
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND payment_method_id = ?`
      )
      .bind(userId, pmId)
      .run()
      .catch(() => {});

    for (const sub of affectedRes.results || []) {
      if (sub.product_type === 'app' && sub.app_key) {
        await db
          .prepare('UPDATE user_app_entitlements SET auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
          .bind(userId, sub.app_key)
          .run()
          .catch(() => {});
      }
      await recordSubscriptionEvent(db, {
        subscriptionId: String(sub.id),
        userId,
        eventType: 'switched_to_manual',
        actor: 'user',
        details: { reason: 'card_removed', removedCardLast4: pmRow.last4 || '' },
      });
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: String((affectedRes.results || [])[0]?.id || ''),
      userId,
      eventType: 'card_removed',
      actor: 'user',
      details: { paymentMethodId: pmId, cardBrand: pmRow.card_brand, last4: pmRow.last4 },
    });

    return jsonResponse(
      {
        success: true,
        removedId: pmId,
        switchedToManualCount: (affectedRes.results || []).length,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 14B. PATCH /api/billing/payment-methods/:id/permissions — Permissions par service (Anti-IDOR)
  // --------------------------------------------------------------------------
  const pmPermMatch = path.match(/^\/api\/billing\/payment-methods\/([^/]+)\/permissions$/);
  if (pmPermMatch && (method === 'PATCH' || method === 'POST')) {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const pmId = decodeURIComponent(pmPermMatch[1]);

    const pmRow: any = await db
      .prepare('SELECT * FROM user_payment_methods WHERE id = ? AND user_id = ? AND is_active = 1 LIMIT 1')
      .bind(pmId, userId)
      .first();
    if (!pmRow) {
      return errorResponse('Carte introuvable ou non autorisée.', 404, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const nextAutoStorage =
      body.autoStorage !== undefined ? (body.autoStorage ? 1 : 0) : Number(pmRow.auto_storage || 0);
    const nextAutoAi = body.autoAi !== undefined ? (body.autoAi ? 1 : 0) : Number(pmRow.auto_ai || 0);
    const nextAutoAiOnDepleted =
      nextAutoAi === 1
        ? body.autoAiOnDepleted !== undefined
          ? body.autoAiOnDepleted
            ? 1
            : 0
          : Number(pmRow.auto_ai_on_depleted || 0)
        : 0;
    const nextAutoApps =
      body.autoApps !== undefined
        ? parseAutoAppsJson(body.autoApps)
        : body.autoAllApps !== undefined
        ? body.autoAllApps
          ? ['*']
          : []
        : parseAutoAppsJson(pmRow.auto_apps_json);
    const nextAutoAppsJson = JSON.stringify(nextAutoApps);

    await db
      .prepare(
        `UPDATE user_payment_methods
         SET auto_storage = ?, auto_ai = ?, auto_ai_on_depleted = ?, auto_apps_json = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`
      )
      .bind(nextAutoStorage, nextAutoAi, nextAutoAiOnDepleted, nextAutoAppsJson, pmId, userId)
      .run();

    const updatedPm: any = await db
      .prepare('SELECT * FROM user_payment_methods WHERE id = ? LIMIT 1')
      .bind(pmId)
      .first();

    // Synchroniser les abonnements actifs non-infinis de l'utilisateur
    const syncSubs = body.syncSubscriptions !== false;
    let switchedToAutoCount = 0;
    let switchedToManualCount = 0;

    if (syncSubs && updatedPm) {
      const userSubsRes = await db
        .prepare(
          `SELECT * FROM active_subscriptions
           WHERE user_id = ? AND status IN ('active', 'trial', 'grace', 'past_due')
             AND COALESCE(is_infinite, 0) = 0`
        )
        .bind(userId)
        .all()
        .catch(() => ({ results: [] }));

      for (const sub of userSubsRes.results || []) {
        const pType = String(sub.product_type || '').toLowerCase();
        const appKey = sanitizeAppKey(sub.app_key || '');
        const isServiceAuthorized =
          (pType === 'storage' && nextAutoStorage === 1) ||
          (pType === 'ai' && nextAutoAi === 1) ||
          (pType === 'app' && (nextAutoApps.includes('*') || (appKey && nextAutoApps.includes(appKey))));

        if (!isServiceAuthorized && sub.renewal_mode === 'auto' && String(sub.payment_method_id || '') === pmId) {
          await db
            .prepare(
              `UPDATE active_subscriptions
               SET renewal_mode = 'manual', updated_at = CURRENT_TIMESTAMP
               WHERE id = ? AND user_id = ?`
            )
            .bind(sub.id, userId)
            .run()
            .catch(() => {});
          if (pType === 'app' && appKey) {
            await db
              .prepare('UPDATE user_app_entitlements SET auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
              .bind(userId, appKey)
              .run()
              .catch(() => {});
          }
          switchedToManualCount++;
        } else if (
          isServiceAuthorized &&
          Number(sub.plan_allows_auto) === 1 &&
          Number(sub.cancel_at_period_end) !== 1 &&
          (sub.renewal_mode !== 'auto' || !sub.payment_method_id)
        ) {
          await db
            .prepare(
              `UPDATE active_subscriptions
               SET payment_method_id = ?, renewal_mode = 'auto', user_confirmed_renewal = 1, updated_at = CURRENT_TIMESTAMP
               WHERE id = ? AND user_id = ?`
            )
            .bind(pmId, sub.id, userId)
            .run()
            .catch(() => {});
          if (pType === 'app' && appKey) {
            await db
              .prepare('UPDATE user_app_entitlements SET auto_renew = 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
              .bind(userId, appKey)
              .run()
              .catch(() => {});
          }
          switchedToAutoCount++;
        }
      }
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: '',
      userId,
      eventType: 'card_permissions_updated',
      actor: 'user',
      details: {
        paymentMethodId: pmId,
        last4: updatedPm?.last4 || '',
        autoStorage: nextAutoStorage === 1,
        autoAi: nextAutoAi === 1,
        autoAiOnDepleted: nextAutoAiOnDepleted === 1,
        autoApps: nextAutoApps,
        switchedToAutoCount,
        switchedToManualCount,
      },
    });

    return jsonResponse(
      {
        success: true,
        paymentMethod: maskPaymentMethodForClient(updatedPm),
        switchedToAutoCount,
        switchedToManualCount,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 15. GET /api/billing/policies — Lecture des règles de relances & délais par service
  // --------------------------------------------------------------------------
  if (path === '/api/billing/policies' && method === 'GET') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const rulesRes = await db
      .prepare('SELECT * FROM billing_policy_rules WHERE is_active = 1 ORDER BY scope_type ASC, scope_key ASC')
      .all()
      .catch(() => ({ results: [] }));
    return jsonResponse({ success: true, policies: rulesRes.results || [] }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 16. GET /api/billing/status-banner — Alertes impayés / grâce / blocage pour l'utilisateur connecté
  // --------------------------------------------------------------------------
  if (path === '/api/billing/status-banner' && method === 'GET') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const guard = await evaluateUserBillingGuard(db, String(authUser.userId));
    return jsonResponse({ success: true, ...guard }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 16b. GET /api/billing/storage-downgrades — Demandes de réduction de stockage de l'utilisateur
  // --------------------------------------------------------------------------
  if (path === '/api/billing/storage-downgrades' && method === 'GET') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const config = await readStorageMasterCardConfig(db);
    const userState = await readStorageMasterUserState(db, userId, config);
    const reqsRes = await db
      .prepare('SELECT * FROM storage_downgrade_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    return jsonResponse(
      {
        success: true,
        requests: reqsRes.results || [],
        userState,
        config,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 16c. POST /api/billing/storage-downgrades/:id/apply-free — Activer directement si prorata = 0 FCFA
  // --------------------------------------------------------------------------
  const applyFreeDgMatch = path.match(/^\/api\/billing\/storage-downgrades\/([^/]+)\/apply-free$/);
  if (applyFreeDgMatch && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const dgId = decodeURIComponent(applyFreeDgMatch[1]);
    const dgRow: any = await db
      .prepare("SELECT * FROM storage_downgrade_requests WHERE id = ? AND user_id = ? AND status = 'pending_payment' LIMIT 1")
      .bind(dgId, userId)
      .first()
      .catch(() => null);
    if (!dgRow) {
      return errorResponse('Demande de réduction introuvable ou déjà appliquée.', 404, origin);
    }
    if (Math.round(Number(dgRow.consumed_prorata_amount || 0)) > 0) {
      return errorResponse('Un règlement prorata est requis avant l’activation de cette réduction.', 400, origin);
    }

    const nowIso = new Date().toISOString();
    const newPaid = Math.max(0, Number(dgRow.target_paid_mb || 0));
    const newPrice = Math.max(0, Number(dgRow.target_monthly_price || 0));
    const durDays = Math.max(1, Number(dgRow.duration_days || 30));
    const nextEnd = newPaid > 0 ? new Date(Date.now() + durDays * 86400 * 1000).toISOString() : null;
    const planName = newPaid > 0 ? `Stockage ${formatStorageMbFr(newPaid)}` : 'Plan Étudiant Gratuit';

    const curQuota: any = await db
      .prepare('SELECT welcome_total_mb FROM user_storage_quotas WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const wTotal = curQuota ? Number(curQuota.welcome_total_mb ?? 100) : 100;

    await db
      .prepare(
        `INSERT INTO user_storage_quotas (
           user_id, welcome_total_mb, welcome_r2_mb, welcome_d1_mb,
           paid_total_mb, paid_r2_mb, paid_d1_mb, plan_name, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id) DO UPDATE SET
           paid_total_mb = excluded.paid_total_mb,
           paid_r2_mb = excluded.paid_r2_mb,
           paid_d1_mb = excluded.paid_d1_mb,
           plan_name = excluded.plan_name,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(userId, wTotal, Math.round(wTotal / 3), Math.round((wTotal * 2) / 3), newPaid, Math.round(newPaid / 2), Math.round(newPaid / 2), planName)
      .run()
      .catch(() => {});

    const subRow: any = await db
      .prepare("SELECT * FROM active_subscriptions WHERE user_id = ? AND product_type = 'storage' ORDER BY updated_at DESC LIMIT 1")
      .bind(userId)
      .first()
      .catch(() => null);
    if (subRow) {
      await db
        .prepare(
          `UPDATE active_subscriptions
           SET plan_name = ?,
               status = CASE WHEN ? > 0 THEN 'active' ELSE 'cancelled' END,
               price_amount = ?,
               granted_storage_mb = ?,
               current_period_start = ?,
               current_period_end = ?,
               next_billing_at = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(planName, newPaid, newPrice, newPaid, nowIso, nextEnd, nextEnd, subRow.id)
        .run()
        .catch(() => {});
    }

    await db
      .prepare(
        `UPDATE storage_downgrade_requests
         SET status = 'completed', paid_at = ?, applied_at = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(nowIso, nowIso, dgId)
      .run();

    const prevLabel = formatStorageMbFr(Number(dgRow.current_paid_mb || 0));
    const targetLabel = newPaid > 0 ? formatStorageMbFr(newPaid) : 'Plan Gratuit (0 Mo payant)';

    await insertBillingInAppNotification(
      db,
      userId,
      '✅ Changement de stockage confirmé',
      `Votre abonnement de stockage est passé de ${prevLabel} à ${targetLabel} (${Math.round(newPrice).toLocaleString('fr-FR')} FCFA/mois).`,
      dgId,
      'billing_downgrade_completed'
    );

    const updatedSub = subRow
      ? await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subRow.id).first().catch(() => subRow)
      : { id: dgId, user_id: userId, user_email: dgRow.user_email, user_name: dgRow.user_name, product_type: 'storage', plan_name: planName, price_amount: newPrice, currency: dgRow.currency || 'XOF' };

    await sendAndLogBillingEmail({
      db,
      rawEnv,
      fetchFn,
      subscription: updatedSub,
      emailType: 'storage_downgrade_completed',
      triggeredBy: 'system',
      extraData: {
        currentStorageLabel: prevLabel,
        targetStorageLabel: targetLabel,
        targetMonthlyPrice: newPrice,
        consumedProrataAmount: 0,
      },
      recordEventFn: recordSubscriptionEvent,
    }).catch(() => {});

    return jsonResponse(
      {
        success: true,
        deliverySummary: `Réduction de stockage appliquée : ${prevLabel} → ${targetLabel}.`,
        subscription: updatedSub,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 16d. POST /api/billing/storage-downgrades/:id/abandon — L'utilisateur abandonne sa réduction (Anti-IDOR)
  // --------------------------------------------------------------------------
  const abandonDgMatch = path.match(/^\/api\/billing\/storage-downgrades\/([^/]+)\/abandon$/);
  if (abandonDgMatch && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const dgId = decodeURIComponent(abandonDgMatch[1]);
    const dgRow: any = await db
      .prepare("SELECT * FROM storage_downgrade_requests WHERE id = ? AND user_id = ? AND status = 'pending_payment' LIMIT 1")
      .bind(dgId, userId)
      .first()
      .catch(() => null);
    if (!dgRow) {
      return errorResponse('Demande de réduction introuvable ou déjà traitée.', 404, origin);
    }

    await db
      .prepare(
        "UPDATE storage_downgrade_requests SET status = 'abandoned_by_user', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?"
      )
      .bind(dgId, userId)
      .run();

    await recordSubscriptionEvent(db, {
      subscriptionId: String(dgRow.subscription_id || ''),
      userId,
      eventType: 'storage_downgrade_abandoned',
      actor: 'user',
      details: { downgradeRequestId: dgId, keptPaidMb: dgRow.current_paid_mb },
    });

    await insertBillingInAppNotification(
      db,
      userId,
      '↩️ Réduction de stockage abandonnée',
      'Vous avez annulé la demande de réduction de stockage. Votre abonnement actuel reste actif sans aucun changement.',
      dgId,
      'billing_downgrade_abandoned'
    );

    return jsonResponse({ success: true, abandonedId: dgId, status: 'abandoned_by_user' }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 16e. ROUTES UTILISATEUR ANNULATION & REMBOURSEMENT AUTOMATIQUE (Anti-IDOR)
  // GET /api/billing/cancellation-refunds
  // POST /api/billing/cancellation-refunds/:id/abandon
  // POST /api/billing/cancellation-refunds/:id/confirm
  // --------------------------------------------------------------------------
  if (path === '/api/billing/cancellation-refunds' && method === 'GET') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const res = await db
      .prepare('SELECT * FROM subscription_cancellation_refunds WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    return jsonResponse({ success: true, requests: res.results || [] }, 200, origin);
  }

  const abandonCrMatch = path.match(/^\/api\/billing\/cancellation-refunds\/([^/]+)\/abandon$/);
  if (abandonCrMatch && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const crId = decodeURIComponent(abandonCrMatch[1]);
    const nowIso = new Date().toISOString();
    const lockRes: any = await db
      .prepare(
        `UPDATE subscription_cancellation_refunds
         SET status = 'abandoned_by_user', abandoned_at = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ? AND status = 'pending_confirmation'`
      )
      .bind(nowIso, crId, userId)
      .run();
    if (Number(lockRes?.meta?.changes || 0) === 0) {
      return errorResponse('Proposition introuvable ou déjà traitée.', 404, origin);
    }

    const row: any = await db
      .prepare('SELECT * FROM subscription_cancellation_refunds WHERE id = ? LIMIT 1')
      .bind(crId)
      .first()
      .catch(() => null);

    await recordSubscriptionEvent(db, {
      subscriptionId: String(row?.subscription_id || ''),
      userId,
      eventType: 'cancellation_refund_abandoned',
      actor: 'user',
      details: { cancelRefundId: crId },
    });

    await insertBillingInAppNotification(
      db,
      userId,
      '✅ Processus d’annulation abandonné',
      'Vous avez choisi d’abandonner la demande d’annulation et de remboursement. Votre abonnement actuel continue normalement sans aucune interruption.',
      crId,
      'billing_cancel_abandoned'
    );

    return jsonResponse({ success: true, abandonedId: crId, status: 'abandoned_by_user' }, 200, origin);
  }

  const confirmCrMatch = path.match(/^\/api\/billing\/cancellation-refunds\/([^/]+)\/confirm$/);
  if (confirmCrMatch && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const crId = decodeURIComponent(confirmCrMatch[1]);
    const nowIso = new Date().toISOString();

    // Verrou atomique anti-double remboursement
    const lockRes: any = await db
      .prepare(
        `UPDATE subscription_cancellation_refunds
         SET status = 'refund_processing', confirmed_at = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ? AND status = 'pending_confirmation'`
      )
      .bind(nowIso, crId, userId)
      .run();
    if (Number(lockRes?.meta?.changes || 0) === 0) {
      return errorResponse('Cette proposition d’annulation a déjà été confirmée ou abandonnée.', 409, origin);
    }

    const cr: any = await db
      .prepare('SELECT * FROM subscription_cancellation_refunds WHERE id = ? LIMIT 1')
      .bind(crId)
      .first();
    if (!cr) return errorResponse('Proposition introuvable.', 404, origin);

    const subId = String(cr.subscription_id || '');
    const productType = String(cr.product_type || 'storage');
    const isRevert = String(cr.cancel_scope || 'full_cancel') === 'revert_upgrade' && productType === 'storage';
    const retentionDays = Math.max(1, Math.min(365, Number(cr.retention_days || 14)));
    let hasOverflow = false;
    let purgeDeadlineIso: string | null = null;
    let excessFormatted = '0 o';
    let restorePlanLabel = String(cr.restore_plan_name || '');

    // 1. Appliquer immédiatement la modification d'abonnement / quota
    if (isRevert) {
      const restoreMb = Math.max(0, Number(cr.restore_paid_mb || 0));
      const restorePrice = Math.max(0, Number(cr.restore_monthly_price || 0));
      const nextPlanName =
        restoreMb > 0 ? `Stockage ${formatStorageMbFr(restoreMb)}` : 'Plan Étudiant Gratuit';
      if (!restorePlanLabel) {
        restorePlanLabel =
          restoreMb > 0
            ? `${nextPlanName} (${Math.round(restorePrice).toLocaleString('fr-FR')} FCFA/mois)`
            : 'Plan Étudiant Gratuit';
      }

      const curQuota: any = await db
        .prepare('SELECT welcome_total_mb FROM user_storage_quotas WHERE user_id = ? LIMIT 1')
        .bind(userId)
        .first()
        .catch(() => null);
      const wTotal = curQuota ? Number(curQuota.welcome_total_mb ?? 100) : 100;

      await db
        .prepare(
          `INSERT INTO user_storage_quotas (
             user_id, welcome_total_mb, welcome_r2_mb, welcome_d1_mb,
             paid_total_mb, paid_r2_mb, paid_d1_mb, plan_name, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(user_id) DO UPDATE SET
             paid_total_mb = excluded.paid_total_mb,
             paid_r2_mb = excluded.paid_r2_mb,
             paid_d1_mb = excluded.paid_d1_mb,
             plan_name = excluded.plan_name,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind(
          userId,
          wTotal,
          Math.round(wTotal / 3),
          Math.round((wTotal * 2) / 3),
          restoreMb,
          Math.round(restoreMb / 2),
          Math.round(restoreMb / 2),
          nextPlanName
        )
        .run()
        .catch(() => {});

      await db
        .prepare(
          `UPDATE active_subscriptions
           SET status = CASE WHEN ? > 0 THEN 'active' ELSE 'cancelled' END,
               plan_name = ?,
               price_amount = ?,
               granted_storage_mb = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND user_id = ?`
        )
        .bind(restoreMb, nextPlanName, restorePrice, restoreMb, subId, userId)
        .run()
        .catch(() => {});

      await db
        .prepare(
          `UPDATE user_subscriptions
           SET plan_name = ?, total_storage_mb = ?, monthly_price = ?, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND status = 'active'`
        )
        .bind(nextPlanName, wTotal + restoreMb, restorePrice, userId)
        .run()
        .catch(() => {});
    } else {
      // Annulation TOTALE du service (storage / app / ai)
      let excessBytes = 0;
      if (productType === 'storage') {
        const overflow = await analyzeUserStorageOverflow(db, userId);
        excessBytes = overflow.excessBytes;
        hasOverflow = excessBytes > 0;
        excessFormatted = overflow.excessFormatted;
        if (hasOverflow) {
          purgeDeadlineIso = new Date(Date.now() + retentionDays * 86400 * 1000).toISOString();
        }
        await db
          .prepare(
            "UPDATE user_storage_quotas SET paid_total_mb = 0, paid_r2_mb = 0, paid_d1_mb = 0, plan_name = 'gratuit', updated_at = CURRENT_TIMESTAMP WHERE user_id = ?"
          )
          .bind(userId)
          .run()
          .catch(() => {});
        await db
          .prepare(
            "UPDATE user_subscriptions SET status = 'cancelled', cancelled_at = ?, is_blocked = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND status = 'active'"
          )
          .bind(nowIso, userId)
          .run()
          .catch(() => {});
      } else if (productType === 'app' && cr.app_key) {
        await db
          .prepare(
            "UPDATE user_app_entitlements SET status = 'revoked', auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?"
          )
          .bind(userId, cr.app_key)
          .run()
          .catch(() => {});
      } else if (productType === 'ai') {
        const unconsumedCredits = Math.max(
          0,
          Number(cr.credits_total || 0) - Number(cr.credits_consumed || 0)
        );
        if (unconsumedCredits > 0) {
          await db
            .prepare(
              `UPDATE user_ai_credits
               SET purchased_remaining = MAX(0, COALESCE(purchased_remaining, 0) - ?),
                   credits_balance = MAX(0, COALESCE(gift_remaining, 0) + MAX(0, COALESCE(purchased_remaining, 0) - ?)),
                   remaining_credits = MAX(0, COALESCE(gift_remaining, 0) + MAX(0, COALESCE(purchased_remaining, 0) - ?)),
                   updated_at = CURRENT_TIMESTAMP
               WHERE user_id = ?`
            )
            .bind(unconsumedCredits, unconsumedCredits, unconsumedCredits, userId)
            .run()
            .catch(() => {});
        }
      }

      await db
        .prepare(
          `UPDATE active_subscriptions
           SET status = 'cancelled',
               renewal_mode = 'manual',
               cancel_at_period_end = 0,
               cancelled_at = ?,
               cancel_reason = 'Annulation avec remboursement confirmée par l’utilisateur',
               data_retention_days = ?,
               data_purge_deadline_at = ?,
               excess_bytes_at_cancel = ?,
               data_purged_at = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND user_id = ?`
        )
        .bind(nowIso, hasOverflow ? retentionDays : null, purgeDeadlineIso, excessBytes, subId, userId)
        .run()
        .catch(() => {});
    }

    // 2. Déclencher le remboursement PARTIEL AUTOMATIQUE (montant net après déduction consommation + frais bancaires exacts)
    const netRefund = Math.max(0, Math.round(Number(cr.net_refund_amount || 0)));
    const refundOutcome = await triggerAutomaticPaystackRefund({
      rawEnv,
      fetchFn,
      reference: String(cr.payment_reference || ''),
      netRefundAmount: netRefund,
      currency: String(cr.currency || 'XOF'),
      customerNote: isRevert
        ? `Remboursement suite au retour au forfait initial (${restorePlanLabel})`
        : `Remboursement suite à l'annulation de ${cr.plan_name || 'votre abonnement'}`,
      merchantNote: `StudyCloud ${isRevert ? 'revert_upgrade' : 'full_cancel'} ${crId} (user ${userId})`,
    });

    await db
      .prepare(
        `UPDATE subscription_cancellation_refunds
         SET status = ?,
             paystack_refund_id = ?,
             paystack_refund_status = ?,
             refund_error = ?,
             refunded_at = CASE WHEN ? = 'refunded' THEN ? ELSE refunded_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(
        refundOutcome.status,
        refundOutcome.refundId,
        refundOutcome.paystackStatus,
        refundOutcome.error,
        refundOutcome.status,
        nowIso,
        crId
      )
      .run();

    await recordSubscriptionEvent(db, {
      subscriptionId: subId,
      userId,
      eventType: isRevert ? 'upgrade_reverted_refunded' : 'cancelled_with_refund',
      actor: 'user',
      details: {
        cancelRefundId: crId,
        cancelScope: cr.cancel_scope,
        netRefundAmount: netRefund,
        refundStatus: refundOutcome.status,
        paystackRefundId: refundOutcome.refundId || null,
        restorePlanLabel: isRevert ? restorePlanLabel : null,
      },
    });

    const refundStatusLabel =
      refundOutcome.status === 'refunded'
        ? 'Remboursement validé automatiquement'
        : refundOutcome.status === 'refund_processing'
        ? 'Remboursement automatique en cours de traitement bancaire/mobile'
        : 'Annulation confirmée — remboursement pris en charge par notre service financier';

    await insertBillingInAppNotification(
      db,
      userId,
      isRevert
        ? `✅ Retour au forfait initial & remboursement de ${netRefund.toLocaleString('fr-FR')} FCFA`
        : `✅ Annulation confirmée — Remboursement de ${netRefund.toLocaleString('fr-FR')} FCFA`,
      `${refundStatusLabel}.${hasOverflow ? ` Vous disposez de ${retentionDays} jour(s) pour récupérer vos ${excessFormatted} dépassant le quota gratuit (vos premiers fichiers gratuits restent protégés).` : ''}`,
      crId,
      'billing_cancel_refund_confirmed'
    );

    const subRow: any = await db
      .prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1')
      .bind(subId)
      .first()
      .catch(() => null);

    await sendAndLogBillingEmail({
      db,
      rawEnv,
      fetchFn,
      subscription: subRow || {
        id: subId,
        user_id: userId,
        user_name: cr.user_name,
        user_email: cr.user_email,
        product_type: productType,
        app_key: cr.app_key,
        app_name: cr.app_name,
        plan_name: cr.plan_name,
        currency: cr.currency || 'XOF',
      },
      emailType: 'cancellation_refund_confirmed',
      triggeredBy: 'system',
      reference: String(cr.payment_reference || ''),
      extraData: {
        cancelScope: cr.cancel_scope,
        netRefundAmount: netRefund,
        restorePlanLabel,
        refundStatusLabel,
        hasOverflow,
        retentionDays,
        purgeDeadlineIso,
        excessFormatted,
      },
      recordEventFn: recordSubscriptionEvent,
    }).catch(() => {});

    const updatedRow = await db
      .prepare('SELECT * FROM subscription_cancellation_refunds WHERE id = ? LIMIT 1')
      .bind(crId)
      .first();

    return jsonResponse(
      {
        success: true,
        request: updatedRow,
        refundOutcome,
        hasOverflow,
        purgeDeadlineIso,
        message: isRevert
          ? `Retour sur ${restorePlanLabel} appliqué ! Remboursement net de ${netRefund.toLocaleString('fr-FR')} FCFA lancé.`
          : `Abonnement annulé ! Remboursement net de ${netRefund.toLocaleString('fr-FR')} FCFA lancé.`,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 17. POST /api/billing/subscriptions/:id/cancel — Annuler le renouvellement auto en fin de période (Anti-IDOR)
  // --------------------------------------------------------------------------
  const userCancelMatch = path.match(/^\/api\/billing\/subscriptions\/([^/]+)\/cancel$/);
  if (userCancelMatch && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const userId = String(authUser.userId);
    const subId = decodeURIComponent(userCancelMatch[1]);
    const sub: any = await db
      .prepare('SELECT * FROM active_subscriptions WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(subId, userId)
      .first();
    if (!sub) return errorResponse('Abonnement introuvable ou non autorisé.', 404, origin);
    if (Number(sub.is_infinite) === 1) {
      return errorResponse('Un abonnement à vie (Infini) ne peut pas être annulé.', 400, origin);
    }

    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `UPDATE active_subscriptions
         SET cancel_at_period_end = 1,
             renewal_mode = 'manual',
             cancelled_at = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`
      )
      .bind(nowIso, subId, userId)
      .run();

    if (sub.product_type === 'app' && sub.app_key) {
      await db
        .prepare('UPDATE user_app_entitlements SET auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
        .bind(userId, sub.app_key)
        .run()
        .catch(() => {});
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: subId,
      userId,
      eventType: 'user_cancelled_auto',
      actor: 'user',
      details: { cancelAtPeriodEnd: true, currentPeriodEnd: sub.current_period_end },
    });

    const refreshed: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ?').bind(subId).first();
    return jsonResponse(
      {
        success: true,
        subscription: refreshed
          ? { ...refreshed, countdown: computeSubscriptionCountdown(refreshed.current_period_end, refreshed.is_infinite, refreshed.grace_until) }
          : null,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 18. POST /api/billing/payment-methods/link-init & link-verify — Associer une carte Visa/Mastercard plus tard
  // --------------------------------------------------------------------------
  if (path === '/api/billing/payment-methods/link-init' && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) return errorResponse('Passerelle Paystack non configurée.', 503, origin);

    const userId = String(authUser.userId);
    const body: any = await request.json().catch(() => ({}));
    const targetSubId = String(body.subscriptionId || '').trim();
    const enableAutoAfterLink = body.enableAuto !== false;
    const hasExplicitPerms =
      body.autoStorage !== undefined ||
      body.autoAi !== undefined ||
      body.autoAiOnDepleted !== undefined ||
      body.autoApps !== undefined ||
      body.autoAllApps !== undefined;
    const permAutoStorage = Boolean(body.autoStorage);
    const permAutoAi = Boolean(body.autoAi);
    const permAutoAiOnDepleted = permAutoAi && Boolean(body.autoAiOnDepleted);
    const permAutoApps =
      body.autoApps !== undefined
        ? parseAutoAppsJson(body.autoApps)
        : body.autoAllApps
        ? ['*']
        : [];

    const uRow: any = await db
      .prepare('SELECT id, name, email FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const email = String(uRow?.email || authUser.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return errorResponse('Adresse email de compte requise pour lier une carte bancaire.', 400, origin);
    }

    // Paystack exige une empreinte minimale (100 FCFA) pour tokeniser une carte Visa/Mastercard réutilisable.
    // Cette empreinte est automatiquement remboursée dès validation dans /link-verify (0 FCFA net).
    const linkAmountMajor = 100;
    const linkAmountMinor = linkAmountMajor * 100;
    const reference = `SC-CARD-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    const psRes = await fetchFn(`${PAYSTACK_API_BASE}/transaction/initialize`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        amount: linkAmountMinor,
        currency: 'XOF',
        reference,
        channels: ['card'],
        metadata: {
          purpose: 'card_link',
          user_id: userId,
          subscription_id: targetSubId,
          enable_auto: enableAutoAfterLink,
          has_explicit_perms: hasExplicitPerms,
          auto_storage: permAutoStorage,
          auto_ai: permAutoAi,
          auto_ai_on_depleted: permAutoAiOnDepleted,
          auto_apps: permAutoApps,
        },
      }),
    });
    const psJson: any = await psRes.json().catch(() => null);
    if (!psRes.ok || !psJson?.status || !psJson?.data?.access_code) {
      return errorResponse(String(psJson?.message || 'Impossible d’initialiser la liaison de carte.'), 502, origin);
    }

    return jsonResponse(
      {
        success: true,
        reference,
        accessCode: psJson.data.access_code,
        authorizationUrl: psJson.data.authorization_url,
        verificationAmountFcfa: linkAmountMajor,
        autoRefundEnabled: true,
      },
      200,
      origin
    );
  }

  if (path === '/api/billing/payment-methods/link-verify' && method === 'POST') {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return errorResponse('Authentification requise.', 401, origin);
    }
    const secretKey = getPaystackSecretKey(rawEnv);
    if (!secretKey) return errorResponse('Passerelle Paystack non configurée.', 503, origin);

    const userId = String(authUser.userId);
    const body: any = await request.json().catch(() => ({}));
    const reference = String(body.reference || '').trim();
    const targetSubId = String(body.subscriptionId || '').trim();
    const enableAuto = body.enableAuto !== false;
    if (!reference) return errorResponse('reference requise.', 400, origin);

    // Sécurité critique anti-remboursement abusif :
    // Seule une empreinte de liaison de carte (`SC-CARD-...`), absente de `payment_transactions`,
    // peut être vérifiée et remboursée ici (interdiction absolue de passer une référence d'achat `SC-PAY-...`).
    if (!reference.startsWith('SC-CARD-')) {
      return errorResponse('Référence de vérification de carte invalide.', 400, origin);
    }
    const realPurchaseTx: any = await db
      .prepare('SELECT id FROM payment_transactions WHERE reference = ? LIMIT 1')
      .bind(reference)
      .first()
      .catch(() => null);
    if (realPurchaseTx) {
      return errorResponse('Cette référence correspond à un achat existant et ne peut pas être remboursée ici.', 400, origin);
    }

    const psRes = await fetchFn(`${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${secretKey}` },
    });
    const psJson: any = await psRes.json().catch(() => null);
    if (!psRes.ok || !psJson?.status || !psJson?.data || psJson.data.status !== 'success') {
      return errorResponse(
        translatePaystackErrorFr(psJson?.data?.gateway_response || psJson?.message, 'Vérification de carte échouée.'),
        400,
        origin
      );
    }

    // Anti-IDOR + contrôle strict d'intention, montant (100 FCFA exact) et devise (XOF)
    const meta = psJson.data?.metadata || {};
    const metaUserId = String(meta?.user_id || '').trim();
    if (!metaUserId || metaUserId !== userId) {
      return errorResponse('Référence non autorisée pour ce compte.', 403, origin);
    }
    if (String(meta?.purpose || '').trim() !== 'card_link') {
      return errorResponse('Cette transaction n’est pas une empreinte de vérification de carte.', 400, origin);
    }
    if (Number(psJson.data?.amount) !== 10000 || String(psJson.data?.currency || '').trim().toUpperCase() !== 'XOF') {
      return errorResponse('Montant ou devise d’empreinte de vérification invalide.', 400, origin);
    }
    if (String(psJson.data?.channel || '').trim().toLowerCase() !== 'card') {
      return errorResponse('Seule une carte bancaire peut être vérifiée via cette procédure.', 400, origin);
    }

    const subIdToLink = targetSubId || String(meta?.subscription_id || '').trim();
    let targetSubRow: any = null;
    if (subIdToLink) {
      targetSubRow = await db
        .prepare('SELECT * FROM active_subscriptions WHERE id = ? AND user_id = ? LIMIT 1')
        .bind(subIdToLink, userId)
        .first()
        .catch(() => null);
    }

    // Déterminer les permissions par service choisies dans la modale StudyCloud (ou déduites de l'abonnement cible)
    const bodyHasPerms =
      body.autoStorage !== undefined ||
      body.autoAi !== undefined ||
      body.autoAiOnDepleted !== undefined ||
      body.autoApps !== undefined ||
      body.autoAllApps !== undefined;
    const metaHasPerms = Boolean(meta?.has_explicit_perms);

    let permAutoStorage = false;
    let permAutoAi = false;
    let permAutoAiOnDepleted = false;
    let permAutoApps: string[] = [];

    if (bodyHasPerms) {
      permAutoStorage = Boolean(body.autoStorage);
      permAutoAi = Boolean(body.autoAi);
      permAutoAiOnDepleted = permAutoAi && Boolean(body.autoAiOnDepleted);
      permAutoApps =
        body.autoApps !== undefined
          ? parseAutoAppsJson(body.autoApps)
          : body.autoAllApps
          ? ['*']
          : [];
    } else if (metaHasPerms) {
      permAutoStorage = Boolean(meta.auto_storage);
      permAutoAi = Boolean(meta.auto_ai);
      permAutoAiOnDepleted = permAutoAi && Boolean(meta.auto_ai_on_depleted);
      permAutoApps = parseAutoAppsJson(meta.auto_apps);
    } else if (targetSubRow && enableAuto) {
      const pType = String(targetSubRow.product_type || '').toLowerCase();
      if (pType === 'storage') permAutoStorage = true;
      else if (pType === 'ai') permAutoAi = true;
      else if (pType === 'app' && targetSubRow.app_key) permAutoApps = [sanitizeAppKey(targetSubRow.app_key)];
    }

    const savedCard = await upsertUserPaymentMethodFromPaystack(db, {
      userId,
      authEmail: String(psJson.data?.customer?.email || authUser.email || ''),
      channel: 'card',
      paystackData: psJson.data,
      servicePermissions: {
        mode: bodyHasPerms || metaHasPerms ? 'replace' : 'merge',
        autoStorage: permAutoStorage,
        autoAi: permAutoAi,
        autoAiOnDepleted: permAutoAiOnDepleted,
        autoApps: permAutoApps,
      },
    });
    if (!savedCard) {
      return errorResponse('Cette carte ne permet pas le prélèvement récurrent sécurisé (non réutilisable).', 400, origin);
    }

    // Verrou anti-rejeu atomique : le remboursement automatique de l'empreinte (100 FCFA)
    // ne peut être déclenché qu'une SEULE fois par référence `SC-CARD-...`
    const verifLockRes: any = await db
      .prepare(
        'INSERT OR IGNORE INTO card_link_verifications (reference, user_id, payment_method_id, refunded) VALUES (?, ?, ?, 0)'
      )
      .bind(reference, userId, savedCard.id)
      .run()
      .catch(() => ({ meta: { changes: 0 } }));
    const isFirstCardLinkVerification = Number(verifLockRes?.meta?.changes || 0) === 1;

    // REMBOURSEMENT AUTOMATIQUE IMMÉDIAT DE L'EMPREINTE DE 100 FCFA (0 FCFA NET POUR L'UTILISATEUR)
    let refunded = false;
    let refundStatus = 'skipped';
    let refundMessage = '';
    if (!isFirstCardLinkVerification) {
      refundStatus = 'already_processed';
      refundMessage = 'Empreinte de vérification déjà traitée.';
    } else {
      try {
        const refundResp = await fetchFn(`${PAYSTACK_API_BASE}/refund`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            transaction: reference,
            customer_note: 'Remboursement automatique empreinte de vérification carte StudyCloud (0 FCFA net)',
            merchant_note: `Auto-refund card link ${reference} (user ${userId})`,
          }),
        });
        const refundJson: any = await refundResp.json().catch(() => null);
        if (refundResp.ok && refundJson?.status) {
          refunded = true;
          refundStatus = String(refundJson?.data?.status || 'processed');
          refundMessage = 'Empreinte de vérification de 100 FCFA remboursée automatiquement.';
          await db
            .prepare('UPDATE card_link_verifications SET refunded = 1 WHERE reference = ?')
            .bind(reference)
            .run()
            .catch(() => {});
        } else {
          refundStatus = 'pending_bank';
          refundMessage = String(refundJson?.message || 'Empreinte en cours de libération par la banque.');
        }
      } catch (refErr: any) {
        refundStatus = 'deferred';
        refundMessage = String(refErr?.message || 'Libération de l’empreinte différée.');
      }
    }

    let updatedSub: any = null;
    let autoLinkedCount = 0;

    if (targetSubRow && Number(targetSubRow.is_infinite) !== 1) {
      const shouldAuto = enableAuto && Number(targetSubRow.plan_allows_auto) === 1;
      await db
        .prepare(
          `UPDATE active_subscriptions
           SET payment_method_id = ?,
               renewal_mode = CASE WHEN ? = 1 THEN 'auto' ELSE renewal_mode END,
               user_confirmed_renewal = 1,
               cancel_at_period_end = CASE WHEN ? = 1 THEN 0 ELSE cancel_at_period_end END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND user_id = ?`
        )
        .bind(savedCard.id, shouldAuto ? 1 : 0, shouldAuto ? 1 : 0, subIdToLink, userId)
        .run();
      if (shouldAuto) {
        autoLinkedCount++;
        if (targetSubRow.product_type === 'app' && targetSubRow.app_key) {
          await db
            .prepare('UPDATE user_app_entitlements SET auto_renew = 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
            .bind(userId, targetSubRow.app_key)
            .run()
            .catch(() => {});
        }
      }
      updatedSub = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ?').bind(subIdToLink).first();
    }

    // Rattacher automatiquement cette carte aux abonnements actifs non-infinis compatibles avec les services cochés
    if (enableAuto) {
      const existingSubsRes = await db
        .prepare(
          `SELECT * FROM active_subscriptions
           WHERE user_id = ?
             AND status IN ('active', 'trial', 'grace', 'past_due')
             AND COALESCE(is_infinite, 0) = 0
             AND COALESCE(plan_allows_auto, 0) = 1
             AND COALESCE(cancel_at_period_end, 0) = 0`
        )
        .bind(userId)
        .all()
        .catch(() => ({ results: [] }));

      for (const s of existingSubsRes.results || []) {
        if (subIdToLink && String(s.id) === subIdToLink) continue;
        const pType = String(s.product_type || '').toLowerCase();
        const aKey = sanitizeAppKey(s.app_key || '');
        const matchesPerm =
          (pType === 'storage' && Number(savedCard.auto_storage) === 1) ||
          (pType === 'ai' && Number(savedCard.auto_ai) === 1) ||
          (pType === 'app' && (permAutoApps.includes('*') || (aKey && permAutoApps.includes(aKey))));
        if (!matchesPerm) continue;

        await db
          .prepare(
            `UPDATE active_subscriptions
             SET payment_method_id = ?, renewal_mode = 'auto', user_confirmed_renewal = 1, updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND user_id = ?`
          )
          .bind(savedCard.id, s.id, userId)
          .run()
          .catch(() => {});
        if (pType === 'app' && aKey) {
          await db
            .prepare('UPDATE user_app_entitlements SET auto_renew = 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
            .bind(userId, aKey)
            .run()
            .catch(() => {});
        }
        autoLinkedCount++;
      }
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: subIdToLink || '',
      userId,
      eventType: 'card_linked',
      actor: 'user',
      details: {
        paymentMethodId: savedCard.id,
        cardBrand: savedCard.card_brand,
        last4: savedCard.last4,
        linkedSubscriptionId: subIdToLink || null,
        switchedToAuto: Boolean(updatedSub && updatedSub.renewal_mode === 'auto') || autoLinkedCount > 0,
        autoLinkedCount,
        autoStorage: Number(savedCard.auto_storage) === 1,
        autoAi: Number(savedCard.auto_ai) === 1,
        autoAiOnDepleted: Number(savedCard.auto_ai_on_depleted) === 1,
        autoApps: parseAutoAppsJson(savedCard.auto_apps_json),
        refunded,
        refundStatus,
      },
    });

    return jsonResponse(
      {
        success: true,
        paymentMethod: maskPaymentMethodForClient(savedCard),
        subscription: updatedSub
          ? { ...updatedSub, countdown: computeSubscriptionCountdown(updatedSub.current_period_end, updatedSub.is_infinite, updatedSub.grace_until) }
          : null,
        autoLinkedCount,
        refunded,
        refundStatus,
        refundMessage,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 19. POST /api/webhooks/resend — Suivi temps réel des emails (reçu / ouvert / rebondi)
  // --------------------------------------------------------------------------
  if (path === '/api/webhooks/resend' && method === 'POST') {
    const rawBody = await request.text();
    const resendWebhookSecret = String(rawEnv?.RESEND_WEBHOOK_SECRET || '').trim();
    if (!resendWebhookSecret) {
      return errorResponse('Webhook Resend non configuré côté serveur.', 503, origin);
    }
    const svixCheck = await verifyResendSvixSignature(rawBody, request.headers, resendWebhookSecret);
    if (!svixCheck.valid) {
      return errorResponse('Signature webhook Resend invalide ou expirée.', 401, origin);
    }
    let body: any = {};
    try {
      body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      body = {};
    }
    const result = await processResendWebhookEvent(db, body);
    return jsonResponse({ success: true, ...result }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 19b. ROUTES ADMIN MONÉTISATION APPLICATIONS (/api/admin/billing/monetized-apps*)
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/admin/billing/monetized-apps')) {
    const adminAppsResp = await handleAdminMonetizedAppsRoutes(request, url, path, method, {
      db,
      rawEnv,
      origin,
      getAuthUser,
      verifyAdminApiAuth,
      jsonResponse,
      errorResponse,
    });
    if (adminAppsResp) return adminAppsResp;
  }

  // --------------------------------------------------------------------------
  // 20. ROUTES ADMIN ABONNEMENTS, EMAILS, POLITIQUES & CRON (/api/admin/billing/*)
  // Toutes strictement protégées par clé serveur-à-serveur (`ADMIN_API_SECRET`)
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/admin/')) {
    const adminAuth = verifyAdminApiAuth(request, rawEnv);
    if (!adminAuth.ok) {
      return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
    }
  }

  if (path === '/api/admin/billing/subscriptions' && method === 'GET') {
    const subsRes = await db
      .prepare('SELECT * FROM active_subscriptions ORDER BY updated_at DESC LIMIT 500')
      .all()
      .catch(() => ({ results: [] }));
    const pmRes = await db
      .prepare(
        `SELECT pm.*, u.name AS u_name, u.email AS u_email, u.phone AS u_phone
         FROM user_payment_methods pm
         LEFT JOIN users u ON u.id = pm.user_id
         WHERE pm.is_active = 1
         ORDER BY pm.updated_at DESC LIMIT 500`
      )
      .all()
      .catch(async () =>
        db.prepare('SELECT * FROM user_payment_methods WHERE is_active = 1 ORDER BY updated_at DESC LIMIT 500').all().catch(() => ({ results: [] }))
      );

    const pmMap = new Map<string, any>();
    const activeSubsByPmId = new Map<string, any[]>();
    const activeSubsByUserId = new Map<string, any[]>();

    for (const s of subsRes.results || []) {
      const uid = String(s.user_id || '');
      if (['active', 'trial', 'grace', 'past_due'].includes(String(s.status || ''))) {
        const uArr = activeSubsByUserId.get(uid) || [];
        uArr.push(s);
        activeSubsByUserId.set(uid, uArr);
        if (s.payment_method_id) {
          const pArr = activeSubsByPmId.get(String(s.payment_method_id)) || [];
          pArr.push(s);
          activeSubsByPmId.set(String(s.payment_method_id), pArr);
        }
      }
    }

    const adminPaymentMethods: any[] = [];
    for (const pm of pmRes.results || []) {
      const masked = maskPaymentMethodForClient(pm);
      if (!masked) continue;
      pmMap.set(masked.id, masked);
      const linkedSubs = activeSubsByPmId.get(masked.id) || [];
      const userAllActive = activeSubsByUserId.get(String(pm.user_id || '')) || [];
      adminPaymentMethods.push({
        ...masked,
        userId: String(pm.user_id || ''),
        userName: String(pm.u_name || linkedSubs[0]?.user_name || userAllActive[0]?.user_name || ''),
        userEmail: String(pm.u_email || pm.auth_email || linkedSubs[0]?.user_email || ''),
        userPhone: String(pm.u_phone || linkedSubs[0]?.user_phone || ''),
        linkedActiveCount: linkedSubs.length,
        userActiveSubsCount: userAllActive.length,
        linkedSubscriptions: linkedSubs.map((ls: any) => ({
          id: ls.id,
          productType: ls.product_type,
          appKey: ls.app_key,
          planName: ls.plan_name,
          status: ls.status,
          renewalMode: ls.renewal_mode,
        })),
      });
    }

    const list = (subsRes.results || []).map((s: any) => ({
      ...s,
      countdown: computeSubscriptionCountdown(s.current_period_end, s.is_infinite, s.grace_until),
      paymentMethod: s.payment_method_id ? pmMap.get(String(s.payment_method_id)) || null : null,
      hasSavedCardOnAccount: (pmRes.results || []).some((pm: any) => String(pm.user_id) === String(s.user_id)),
    }));

    const stats = {
      total: list.length,
      active: list.filter((s: any) => s.status === 'active').length,
      auto: list.filter((s: any) => s.status === 'active' && s.renewal_mode === 'auto' && Number(s.is_infinite) !== 1).length,
      manual: list.filter((s: any) => s.status === 'active' && s.renewal_mode === 'manual' && Number(s.is_infinite) !== 1).length,
      infinite: list.filter((s: any) => Number(s.is_infinite) === 1 && s.status === 'active').length,
      grace: list.filter((s: any) => s.status === 'grace' || s.status === 'past_due').length,
      blocked: list.filter((s: any) => s.status === 'blocked').length,
      savedCards: adminPaymentMethods.length,
    };

    return jsonResponse(
      { success: true, stats, subscriptions: list, paymentMethods: adminPaymentMethods },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 20b. GET/POST /api/admin/billing/storage-master-config — Réglages Carte Maîtresse Stockage D1
  // --------------------------------------------------------------------------
  if (path === '/api/admin/billing/storage-master-config' && method === 'GET') {
    const config = await readStorageMasterCardConfig(db);
    return jsonResponse({ success: true, config }, 200, origin);
  }

  if (path === '/api/admin/billing/storage-master-config' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const enabled = body.enabled === false || body.enabled === 0 ? 0 : 1;
    const title = String(body.title || 'Mon Stockage Évolutif').trim().slice(0, 80) || 'Mon Stockage Évolutif';
    const subtitle =
      String(body.subtitle || 'Augmentez votre espace à tout moment selon vos besoins').trim().slice(0, 180) ||
      'Augmentez votre espace à tout moment selon vos besoins';
    const stepValue = Number(body.stepValue ?? body.step_value ?? 100);
    if (!Number.isFinite(stepValue) || stepValue <= 0 || stepValue > 1000000) {
      return errorResponse('Pas d’incrémentation invalide (doit être supérieur à 0).', 400, origin);
    }
    const stepUnit = String(body.stepUnit ?? body.step_unit ?? 'MB').toUpperCase() === 'GB' ? 'GB' : 'MB';
    const pricePerStep = Number(body.pricePerStep ?? body.price_per_step ?? 100);
    if (!Number.isFinite(pricePerStep) || pricePerStep <= 0) {
      return errorResponse('Prix par palier invalide (doit être supérieur à 0).', 400, origin);
    }
    const rawCurr = String(body.primaryCurrency ?? body.primary_currency ?? 'XOF').toUpperCase();
    const primaryCurrency = rawCurr === 'USD' ? 'USD' : rawCurr === 'EUR' ? 'EUR' : 'XOF';
    const durationDays = Math.max(1, Math.min(3650, Math.round(Number(body.durationDays ?? body.duration_days ?? 30) || 30)));
    const maxStorageMb = Math.max(0, Number(body.maxStorageMb ?? body.max_storage_mb ?? 0) || 0);
    const billingMode =
      String(body.billingMode ?? body.billing_mode ?? 'manual').toLowerCase() === 'auto' ? 'auto' : 'manual';
    const prorataEnabled = body.prorataEnabled === false || body.prorataEnabled === 0 || body.prorata_enabled === 0 ? 0 : 1;

    await db
      .prepare(
        `INSERT INTO storage_master_card_config (
           id, enabled, title, subtitle, step_value, step_unit, price_per_step,
           primary_currency, duration_days, max_storage_mb, billing_mode, prorata_enabled, updated_at
         ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(id) DO UPDATE SET
           enabled = excluded.enabled,
           title = excluded.title,
           subtitle = excluded.subtitle,
           step_value = excluded.step_value,
           step_unit = excluded.step_unit,
           price_per_step = excluded.price_per_step,
           primary_currency = excluded.primary_currency,
           duration_days = excluded.duration_days,
           max_storage_mb = excluded.max_storage_mb,
           billing_mode = excluded.billing_mode,
           prorata_enabled = excluded.prorata_enabled,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        enabled,
        title,
        subtitle,
        stepValue,
        stepUnit,
        pricePerStep,
        primaryCurrency,
        durationDays,
        maxStorageMb,
        billingMode,
        prorataEnabled
      )
      .run();

    const config = await readStorageMasterCardConfig(db);
    return jsonResponse({ success: true, config }, 200, origin);
  }

  const adminSubDetailsMatch = path.match(/^\/api\/admin\/billing\/subscriptions\/([^/]+)\/details$/);
  if (adminSubDetailsMatch && method === 'GET') {
    const subId = decodeURIComponent(adminSubDetailsMatch[1]);
    const sub: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subId).first();
    if (!sub) return errorResponse('Abonnement introuvable.', 404, origin);

    const [pmRow, eventsRes, emailsRes, userCardsRes, policy] = await Promise.all([
      sub.payment_method_id
        ? db.prepare('SELECT * FROM user_payment_methods WHERE id = ? LIMIT 1').bind(sub.payment_method_id).first().catch(() => null)
        : Promise.resolve(null),
      db.prepare('SELECT * FROM subscription_events WHERE subscription_id = ? ORDER BY created_at DESC LIMIT 80').bind(subId).all().catch(() => ({ results: [] })),
      db.prepare('SELECT * FROM billing_email_logs WHERE subscription_id = ? ORDER BY sent_at DESC LIMIT 50').bind(subId).all().catch(() => ({ results: [] })),
      db.prepare('SELECT * FROM user_payment_methods WHERE user_id = ? AND is_active = 1 ORDER BY is_default DESC, updated_at DESC').bind(sub.user_id).all().catch(() => ({ results: [] })),
      resolveEffectiveBillingPolicy(db, { productType: sub.product_type, appKey: sub.app_key, subscriptionId: subId }),
    ]);

    return jsonResponse(
      {
        success: true,
        subscription: {
          ...sub,
          countdown: computeSubscriptionCountdown(sub.current_period_end, sub.is_infinite, sub.grace_until),
          paymentMethod: maskPaymentMethodForClient(pmRow),
        },
        userPaymentMethods: (userCardsRes.results || []).map(maskPaymentMethodForClient).filter(Boolean),
        events: eventsRes.results || [],
        emails: emailsRes.results || [],
        effectivePolicy: policy,
      },
      200,
      origin
    );
  }

  const adminSubUpdateMatch = path.match(/^\/api\/admin\/billing\/subscriptions\/([^/]+)\/update$/);
  if (adminSubUpdateMatch && method === 'POST') {
    const subId = decodeURIComponent(adminSubUpdateMatch[1]);
    const sub: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subId).first();
    if (!sub) return errorResponse('Abonnement introuvable.', 404, origin);

    const body: any = await request.json().catch(() => ({}));
    const nextIsInfinite =
      body.is_infinite !== undefined
        ? body.is_infinite ? 1 : 0
        : body.renewal_mode === 'infinite'
        ? 1
        : Number(sub.is_infinite) === 1 && body.renewal_mode && body.renewal_mode !== 'infinite'
        ? 0
        : Number(sub.is_infinite || 0);

    const nextRenewalMode =
      nextIsInfinite === 1
        ? 'infinite'
        : body.renewal_mode === 'auto' || body.renewal_mode === 'manual'
        ? body.renewal_mode
        : sub.renewal_mode === 'infinite'
        ? 'manual'
        : sub.renewal_mode || 'manual';

    const validStatuses = ['active', 'trial', 'past_due', 'grace', 'blocked', 'expired', 'cancelled', 'revoked'];
    const nextStatus =
      body.status && validStatuses.includes(String(body.status))
        ? String(body.status)
        : String(sub.status || 'active');

    const nextBlockScope = body.block_scope ? normalizeBlockScope(body.block_scope) : normalizeBlockScope(sub.block_scope);
    const nextStart = body.current_period_start !== undefined ? (body.current_period_start || sub.current_period_start) : sub.current_period_start;
    const nextEnd =
      nextIsInfinite === 1
        ? null
        : body.current_period_end !== undefined
        ? body.current_period_end || null
        : sub.current_period_end;
    const nextBillingAt =
      nextIsInfinite === 1
        ? null
        : body.next_billing_at !== undefined
        ? body.next_billing_at || nextEnd
        : nextEnd;
    const nextGraceUntil =
      nextIsInfinite === 1
        ? null
        : body.grace_until !== undefined
        ? body.grace_until || null
        : sub.grace_until;
    const nextCancelAtPeriodEnd =
      body.cancel_at_period_end !== undefined
        ? body.cancel_at_period_end ? 1 : 0
        : Number(sub.cancel_at_period_end || 0);
    const nextPrice = body.price_amount !== undefined ? Math.max(0, Number(body.price_amount) || 0) : Number(sub.price_amount || 0);
    const nextNotes =
      body.admin_notes !== undefined
        ? String(body.admin_notes || '')
        : body.notes !== undefined
        ? String(body.notes || '')
        : String(sub.admin_notes || '');
    const nowIso = new Date().toISOString();
    const nextBlockedAt = nextStatus === 'blocked' ? sub.blocked_at || nowIso : null;

    await db
      .prepare(
        `UPDATE active_subscriptions
         SET status = ?,
             is_infinite = ?,
             renewal_mode = ?,
             block_scope = ?,
             blocked_at = ?,
             current_period_start = ?,
             current_period_end = ?,
             next_billing_at = ?,
             grace_until = ?,
             cancel_at_period_end = ?,
             price_amount = ?,
             admin_notes = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(
        nextStatus,
        nextIsInfinite,
        nextRenewalMode,
        nextBlockScope,
        nextBlockedAt,
        nextStart,
        nextEnd,
        nextBillingAt,
        nextGraceUntil,
        nextCancelAtPeriodEnd,
        nextPrice,
        nextNotes,
        subId
      )
      .run();

    // Synchroniser user_app_entitlements si abonnement d'application
    if (sub.product_type === 'app' && sub.app_key) {
      const entStatus =
        nextStatus === 'active' || nextStatus === 'trial'
          ? nextStatus
          : nextStatus === 'grace' || nextStatus === 'past_due'
          ? 'grace'
          : nextStatus === 'revoked' || nextStatus === 'cancelled'
          ? 'revoked'
          : 'expired';
      await db
        .prepare(
          `UPDATE user_app_entitlements
           SET status = ?,
               access_type = ?,
               expires_at = ?,
               grace_until = ?,
               auto_renew = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND app_key = ?`
        )
        .bind(
          entStatus,
          nextIsInfinite === 1 ? 'infinite' : nextRenewalMode,
          nextEnd,
          nextGraceUntil,
          nextRenewalMode === 'auto' ? 1 : 0,
          sub.user_id,
          sub.app_key
        )
        .run()
        .catch(() => {});
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: subId,
      userId: String(sub.user_id),
      eventType: 'admin_updated',
      actor: 'admin',
      details: {
        previousStatus: sub.status,
        nextStatus,
        previousMode: sub.renewal_mode,
        nextRenewalMode,
        nextIsInfinite: nextIsInfinite === 1,
        nextEnd,
        nextBlockScope,
      },
    });

    const refreshed: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ?').bind(subId).first();

    // Envoi email optionnel demandé par l'admin lors d'un blocage / réactivation
    if (body.notifyByEmail && refreshed) {
      const mailType: BillingEmailType =
        nextStatus === 'blocked'
          ? 'service_blocked'
          : nextStatus === 'active' && sub.status === 'blocked'
          ? 'service_reactivated'
          : 'admin_manual_notice';
      await sendAndLogBillingEmail({
        db,
        rawEnv,
        fetchFn,
        subscription: refreshed,
        emailType: mailType,
        triggeredBy: 'admin',
        customMessage: body.customMessage ? String(body.customMessage) : undefined,
        recordEventFn: recordSubscriptionEvent,
      }).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        subscription: refreshed
          ? { ...refreshed, countdown: computeSubscriptionCountdown(refreshed.current_period_end, refreshed.is_infinite, refreshed.grace_until) }
          : null,
      },
      200,
      origin
    );
  }

  if (path === '/api/admin/billing/subscriptions/create' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const userQuery = String(body.user_query || body.user_email || body.user_id || '').trim();
    if (!userQuery) return errorResponse('Email ou ID utilisateur requis.', 400, origin);

    const userRow: any = await db
      .prepare('SELECT id, name, email, phone FROM users WHERE id = ? OR LOWER(email) = LOWER(?) LIMIT 1')
      .bind(userQuery, userQuery)
      .first()
      .catch(() => null);
    if (!userRow) return errorResponse('Utilisateur introuvable dans la base D1.', 404, origin);

    const productType = ['storage', 'ai', 'app'].includes(String(body.product_type)) ? String(body.product_type) : 'app';
    const appKey = productType === 'app' ? sanitizeAppKey(body.app_key || 'moyennes') : '';
    const appName = String(body.app_name || (productType === 'storage' ? 'Stockage Cloud' : productType === 'ai' ? 'Crédits IA' : appKey)).trim();
    const planName = String(body.plan_name || 'Abonnement attribué par admin').trim();
    const isInfinite = body.is_infinite ? 1 : body.renewal_mode === 'infinite' ? 1 : 0;
    const renewalMode = isInfinite === 1 ? 'infinite' : body.renewal_mode === 'auto' ? 'auto' : 'manual';
    const durationDays = isInfinite === 1 ? 0 : Math.max(1, parseInt(String(body.duration_days || '30'), 10) || 30);
    const nowIso = new Date().toISOString();
    const startIso = body.current_period_start ? String(body.current_period_start) : nowIso;
    const endIso =
      isInfinite === 1
        ? null
        : body.current_period_end
        ? String(body.current_period_end)
        : new Date(Date.parse(startIso) + durationDays * 86400 * 1000).toISOString();
    const policy = await resolveEffectiveBillingPolicy(db, { productType, appKey });
    const graceUntil = endIso ? new Date(Date.parse(endIso) + policy.gracePeriodDays * 86400 * 1000).toISOString() : null;
    const subId = `asub_adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    await db
      .prepare(
        `INSERT INTO active_subscriptions (
           id, user_id, user_name, user_email, user_phone,
           product_type, app_key, app_name, plan_id, plan_name,
           status, is_infinite, plan_allows_auto, plan_allows_manual,
           renewal_mode, user_confirmed_renewal, last_channel, last_network_label,
           price_amount, currency, billing_cycle, duration_days,
           started_at, current_period_start, current_period_end,
           next_billing_at, grace_until, block_scope, admin_notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 1, 'admin', 'Attribution Admin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        subId,
        String(userRow.id),
        String(userRow.name || ''),
        String(userRow.email || ''),
        String(userRow.phone || ''),
        productType,
        appKey,
        appName,
        String(body.plan_id || 'admin_grant'),
        planName,
        isInfinite,
        renewalMode === 'auto' ? 1 : 0,
        isInfinite === 1 ? 0 : 1,
        renewalMode,
        Math.max(0, Number(body.price_amount) || 0),
        String(body.currency || 'XOF').toUpperCase(),
        isInfinite === 1 ? 'infinite' : 'manual',
        durationDays,
        startIso,
        startIso,
        endIso,
        endIso,
        graceUntil,
        normalizeBlockScope(body.block_scope || policy.blockScope),
        String(body.notes || 'Créé manuellement par l’administrateur')
      )
      .run();

    if (productType === 'app' && appKey) {
      await db
        .prepare(
          `INSERT INTO user_app_entitlements (id, user_id, app_key, plan_id, plan_name, status, access_type, starts_at, expires_at, grace_until, auto_renew)
           VALUES (?, ?, ?, 'admin_grant', ?, 'active', ?, ?, ?, ?, 0)
           ON CONFLICT(user_id, app_key) DO UPDATE SET
             plan_name = excluded.plan_name,
             status = 'active',
             access_type = excluded.access_type,
             expires_at = excluded.expires_at,
             grace_until = excluded.grace_until,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind(`ent_adm_${Date.now()}`, String(userRow.id), appKey, planName, isInfinite === 1 ? 'infinite' : 'manual', startIso, endIso, graceUntil)
        .run()
        .catch(() => {});
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: subId,
      userId: String(userRow.id),
      eventType: 'admin_created',
      actor: 'admin',
      details: { productType, appKey, planName, isInfinite: isInfinite === 1, endIso },
    });

    const created: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ?').bind(subId).first();
    if (body.sendEmail && created) {
      await sendAndLogBillingEmail({
        db,
        rawEnv,
        fetchFn,
        subscription: created,
        emailType: isInfinite === 1 ? 'infinite_confirmed' : 'purchase_confirmed',
        triggeredBy: 'admin',
        recordEventFn: recordSubscriptionEvent,
      }).catch(() => {});
    }

    return jsonResponse({ success: true, subscription: created }, 200, origin);
  }

  const adminSendEmailMatch = path.match(/^\/api\/admin\/billing\/subscriptions\/([^/]+)\/send-email$/);
  if (adminSendEmailMatch && method === 'POST') {
    const subId = decodeURIComponent(adminSendEmailMatch[1]);
    const sub: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subId).first();
    if (!sub) return errorResponse('Abonnement introuvable.', 404, origin);

    const body: any = await request.json().catch(() => ({}));
    const allowedTypes: BillingEmailType[] = [
      'purchase_confirmed',
      'infinite_confirmed',
      'pre_renewal_notice',
      'payment_failed',
      'overdue_reminder',
      'service_blocked',
      'service_reactivated',
      'admin_manual_notice',
    ];
    const emailType: BillingEmailType = allowedTypes.includes(body.emailType)
      ? body.emailType
      : 'overdue_reminder';
    const customMessage = body.customMessage ? String(body.customMessage).trim() : undefined;

    const graceEndMs = sub.grace_until ? Date.parse(String(sub.grace_until)) : NaN;
    const graceDaysRemaining = Number.isFinite(graceEndMs)
      ? Math.max(0, Math.ceil((graceEndMs - Date.now()) / (24 * 3600 * 1000)))
      : null;

    const sendRes = await sendAndLogBillingEmail({
      db,
      rawEnv,
      fetchFn,
      subscription: sub,
      emailType,
      triggeredBy: 'admin',
      customMessage,
      graceDaysRemaining,
      recordEventFn: recordSubscriptionEvent,
    });

    return jsonResponse({ ...sendRes }, sendRes.success ? 200 : 200, origin);
  }

  if (path === '/api/admin/billing/policies' && method === 'GET') {
    const rulesRes = await db
      .prepare('SELECT * FROM billing_policy_rules ORDER BY scope_type ASC, scope_key ASC')
      .all()
      .catch(() => ({ results: [] }));
    return jsonResponse({ success: true, policies: rulesRes.results || [] }, 200, origin);
  }

  if (path === '/api/admin/billing/policies/save' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const validScopes = ['global', 'product_type', 'app', 'subscription'];
    const scopeType = validScopes.includes(String(body.scope_type)) ? String(body.scope_type) : 'global';
    const scopeKey = String(body.scope_key || 'default').trim();
    if (!scopeKey) return errorResponse('scope_key requis.', 400, origin);

    const ruleId = String(body.id || `bpol_${scopeType}_${scopeKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
    const label = String(body.label || `${scopeType}:${scopeKey}`).trim();
    const autoNoticeDays = Math.max(
      0,
      Math.min(30, parseInt(String(body.auto_notice_days ?? body.pre_renewal_days ?? 3), 10) || 0)
    );
    const preExpiryDaysJson =
      typeof body.pre_expiry_days_json === 'string' && body.pre_expiry_days_json.trim().startsWith('[')
        ? body.pre_expiry_days_json.trim()
        : JSON.stringify([autoNoticeDays > 0 ? autoNoticeDays : 3, 1]);
    const gracePeriodDays = Math.max(0, Math.min(90, parseInt(String(body.grace_period_days ?? 5), 10) || 0));
    const dataRetentionGraceDays = Math.max(
      1,
      Math.min(365, parseInt(String(body.data_retention_grace_days ?? 14), 10) || 14)
    );
    const overdueIntervalHours = Math.max(1, Math.min(720, parseInt(String(body.overdue_interval_hours ?? 48), 10) || 48));
    const overdueMaxReminders = Math.max(
      0,
      Math.min(30, parseInt(String(body.overdue_max_reminders ?? body.max_overdue_reminders ?? 5), 10) || 0)
    );
    const rawRetry = body.retry_intervals_hours_json ?? body.retry_schedule_hours ?? '[24,72]';
    const retryArr = Array.isArray(rawRetry)
      ? rawRetry.map((x: any) => Math.max(1, parseInt(String(x), 10) || 24))
      : String(rawRetry).trim().startsWith('[')
      ? parseIntArrayJson(rawRetry, [24, 72])
      : String(rawRetry)
          .split(',')
          .map((s) => Math.max(1, parseInt(s.trim(), 10) || 0))
          .filter((n) => n > 0);
    const retryIntervalsJson = JSON.stringify(retryArr.length > 0 ? retryArr : [24, 72]);
    const blockScope = normalizeBlockScope(body.block_scope || 'service_only');
    const emailOnPurchase =
      body.email_on_purchase === false || Number(body.email_on_purchase) === 0 || body.send_purchase_email === false ? 0 : 1;
    const emailOnFail =
      body.email_on_fail === false || Number(body.email_on_fail) === 0 || body.send_failure_email === false ? 0 : 1;
    const emailOnBlock =
      body.email_on_block === false || Number(body.email_on_block) === 0 || body.send_block_email === false ? 0 : 1;
    const isActive = body.is_active === false || Number(body.is_active) === 0 ? 0 : 1;

    await db
      .prepare(
        `INSERT INTO billing_policy_rules (
           id, scope_type, scope_key, label, pre_expiry_days_json, auto_notice_days,
           overdue_interval_hours, overdue_max_reminders, grace_period_days, data_retention_grace_days,
           block_scope, retry_intervals_hours_json, email_on_purchase,
           email_on_fail, email_on_block, is_active, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(scope_type, scope_key) DO UPDATE SET
           label = excluded.label,
           pre_expiry_days_json = excluded.pre_expiry_days_json,
           auto_notice_days = excluded.auto_notice_days,
           overdue_interval_hours = excluded.overdue_interval_hours,
           overdue_max_reminders = excluded.overdue_max_reminders,
           grace_period_days = excluded.grace_period_days,
           data_retention_grace_days = excluded.data_retention_grace_days,
           block_scope = excluded.block_scope,
           retry_intervals_hours_json = excluded.retry_intervals_hours_json,
           email_on_purchase = excluded.email_on_purchase,
           email_on_fail = excluded.email_on_fail,
           email_on_block = excluded.email_on_block,
           is_active = excluded.is_active,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        ruleId,
        scopeType,
        scopeKey,
        label,
        preExpiryDaysJson,
        autoNoticeDays,
        overdueIntervalHours,
        overdueMaxReminders,
        gracePeriodDays,
        dataRetentionGraceDays,
        blockScope,
        retryIntervalsJson,
        emailOnPurchase,
        emailOnFail,
        emailOnBlock,
        isActive
      )
      .run();

    const saved = await db
      .prepare('SELECT * FROM billing_policy_rules WHERE scope_type = ? AND scope_key = ? LIMIT 1')
      .bind(scopeType, scopeKey)
      .first();
    return jsonResponse({ success: true, policy: saved }, 200, origin);
  }

  if (path === '/api/admin/billing/email-logs' && method === 'GET') {
    const subFilter = url.searchParams.get('subscription_id') || '';
    const logsRes = subFilter
      ? await db
          .prepare('SELECT * FROM billing_email_logs WHERE subscription_id = ? ORDER BY sent_at DESC LIMIT 100')
          .bind(subFilter)
          .all()
          .catch(() => ({ results: [] }))
      : await db
          .prepare('SELECT * FROM billing_email_logs ORDER BY sent_at DESC LIMIT 200')
          .all()
          .catch(() => ({ results: [] }));
    return jsonResponse({ success: true, emails: logsRes.results || [] }, 200, origin);
  }

  if (path === '/api/admin/billing/cron/run' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const summary = await executeBillingCronJob(db, rawEnv, {
      fetchFn,
      nowIso: body?.nowIso ? String(body.nowIso) : undefined,
    });
    return jsonResponse({ success: true, summary }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 20c. ANNULATION ADMIN + ANALYSE DONNÉES PAYANTES + DÉLAI DE RÉCUPÉRATION
  // --------------------------------------------------------------------------
  const adminCancelPreviewMatch = path.match(/^\/api\/admin\/billing\/subscriptions\/([^/]+)\/cancellation-preview$/);
  if (adminCancelPreviewMatch && method === 'GET') {
    const subId = decodeURIComponent(adminCancelPreviewMatch[1]);
    const sub: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subId).first();
    if (!sub) return errorResponse('Abonnement introuvable.', 404, origin);

    const policy = await resolveEffectiveBillingPolicy(db, {
      productType: sub.product_type,
      appKey: sub.app_key,
      subscriptionId: subId,
    });
    const overflow =
      sub.product_type === 'storage'
        ? await analyzeUserStorageOverflow(db, String(sub.user_id))
        : null;

    return jsonResponse(
      {
        success: true,
        subscription: sub,
        defaultRetentionDays: policy.dataRetentionGraceDays,
        hasOverflow: Boolean(overflow && overflow.excessBytes > 0),
        overflow: overflow
          ? {
              welcomeMb: overflow.welcomeMb,
              bonusMb: overflow.bonusMb,
              freeQuotaMb: overflow.freeQuotaMb,
              totalUsedBytes: overflow.totalUsedBytes,
              totalUsedMb: overflow.totalUsedMb,
              excessBytes: overflow.excessBytes,
              excessMb: overflow.excessMb,
              totalFilesCount: overflow.totalFilesCount,
              protectedFilesCount: overflow.protectedFilesCount,
              overflowFilesCount: overflow.overflowFilesCount,
              usedFormatted: overflow.usedFormatted,
              welcomeFormatted: overflow.welcomeFormatted,
              excessFormatted: overflow.excessFormatted,
            }
          : null,
      },
      200,
      origin
    );
  }

  const adminCancelSubMatch = path.match(/^\/api\/admin\/billing\/subscriptions\/([^/]+)\/cancel$/);
  if (adminCancelSubMatch && method === 'POST') {
    const subId = decodeURIComponent(adminCancelSubMatch[1]);
    const sub: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1').bind(subId).first();
    if (!sub) return errorResponse('Abonnement introuvable.', 404, origin);

    const body: any = await request.json().catch(() => ({}));
    const mode = body.mode === 'end_of_period' ? 'end_of_period' : 'immediate';
    const reason = String(body.reason || '').trim().slice(0, 400);
    const notifyByEmail = body.notifyByEmail !== false;
    const policy = await resolveEffectiveBillingPolicy(db, {
      productType: sub.product_type,
      appKey: sub.app_key,
      subscriptionId: subId,
    });
    const retentionDays = Math.max(
      1,
      Math.min(365, parseInt(String(body.retentionDays ?? body.data_retention_days ?? policy.dataRetentionGraceDays ?? 14), 10) || 14)
    );
    const nowIso = new Date().toISOString();

    if (mode === 'end_of_period') {
      await db
        .prepare(
          `UPDATE active_subscriptions
           SET cancel_at_period_end = 1,
               renewal_mode = 'manual',
               cancel_reason = ?,
               data_retention_days = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(reason, retentionDays, subId)
        .run();

      if (sub.product_type === 'app' && sub.app_key) {
        await db
          .prepare('UPDATE user_app_entitlements SET auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?')
          .bind(sub.user_id, sub.app_key)
          .run()
          .catch(() => {});
      }

      await recordSubscriptionEvent(db, {
        subscriptionId: subId,
        userId: String(sub.user_id),
        eventType: 'admin_scheduled_cancel',
        actor: 'admin',
        details: { mode, retentionDays, reason, currentPeriodEnd: sub.current_period_end },
      });

      const refreshed: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ?').bind(subId).first();
      let emailResult: any = null;
      if (notifyByEmail && refreshed) {
        emailResult = await sendAndLogBillingEmail({
          db,
          rawEnv,
          fetchFn,
          subscription: refreshed,
          emailType: 'subscription_cancelled',
          triggeredBy: 'admin',
          customMessage: `L’annulation prendra effet à la fin de la période en cours (${refreshed.current_period_end || 'échéance'}).`,
          extraData: { reason },
          recordEventFn: recordSubscriptionEvent,
        }).catch(() => null);
      }

      await insertBillingInAppNotification(
        db,
        String(sub.user_id),
        '🚫 Annulation programmée de votre abonnement',
        `Votre abonnement ${sub.plan_name || ''} ne sera pas renouvelé à la fin de la période en cours.${reason ? ' Motif : ' + reason : ''}`,
        subId,
        'billing_cancelled'
      );

      return jsonResponse({ success: true, mode, subscription: refreshed, emailResult }, 200, origin);
    }

    // Mode IMMÉDIAT
    const overflow =
      sub.product_type === 'storage'
        ? await analyzeUserStorageOverflow(db, String(sub.user_id))
        : null;
    const hasOverflow = Boolean(overflow && overflow.excessBytes > 0);
    const purgeDeadlineIso = hasOverflow
      ? new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

    await db
      .prepare(
        `UPDATE active_subscriptions
         SET status = 'cancelled',
             renewal_mode = 'manual',
             cancel_at_period_end = 0,
             cancelled_at = ?,
             cancel_reason = ?,
             data_retention_days = ?,
             data_purge_deadline_at = ?,
             excess_bytes_at_cancel = ?,
             data_purged_at = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(
        nowIso,
        reason,
        hasOverflow ? retentionDays : null,
        purgeDeadlineIso,
        hasOverflow && overflow ? overflow.excessBytes : 0,
        subId
      )
      .run();

    if (sub.product_type === 'storage') {
      await db
        .prepare(
          `UPDATE user_storage_quotas
           SET paid_total_mb = 0, paid_r2_mb = 0, paid_d1_mb = 0, plan_name = 'gratuit', updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        )
        .bind(sub.user_id)
        .run()
        .catch(() => {});
      await db
        .prepare(
          `UPDATE user_subscriptions
           SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, is_blocked = 0, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND status = 'active'`
        )
        .bind(nowIso, reason, sub.user_id)
        .run()
        .catch(() => {});
    } else if (sub.product_type === 'app' && sub.app_key) {
      await db
        .prepare(
          "UPDATE user_app_entitlements SET status = 'revoked', auto_renew = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND app_key = ?"
        )
        .bind(sub.user_id, sub.app_key)
        .run()
        .catch(() => {});
    }

    await recordSubscriptionEvent(db, {
      subscriptionId: subId,
      userId: String(sub.user_id),
      eventType: 'admin_cancelled',
      actor: 'admin',
      details: {
        mode: 'immediate',
        reason,
        hasOverflow,
        excessBytes: overflow?.excessBytes || 0,
        overflowFilesCount: overflow?.overflowFilesCount || 0,
        retentionDays: hasOverflow ? retentionDays : null,
        purgeDeadlineIso,
      },
    });

    const refreshed: any = await db.prepare('SELECT * FROM active_subscriptions WHERE id = ?').bind(subId).first();
    let emailResult: any = null;

    if (hasOverflow && overflow) {
      await insertBillingInAppNotification(
        db,
        String(sub.user_id),
        `⚠️ Abonnement annulé — ${retentionDays}j pour récupérer ${overflow.excessFormatted}`,
        `Votre consommation actuelle (${overflow.usedFormatted}) dépasse votre quota gratuit (${overflow.welcomeFormatted}) de ${overflow.excessFormatted}. Vous avez ${retentionDays} jour(s) pour récupérer vos fichiers et revenir en zone gratuite. Vos premiers fichiers dans l’espace gratuit sont protégés ; seuls les fichiers enregistrés sur l’espace payant seront supprimés après ce délai.`,
        subId,
        'billing_data_purge_warning'
      );
      if (notifyByEmail && refreshed) {
        emailResult = await sendAndLogBillingEmail({
          db,
          rawEnv,
          fetchFn,
          subscription: refreshed,
          emailType: 'subscription_cancelled_data_warning',
          triggeredBy: 'admin',
          graceDaysRemaining: retentionDays,
          extraData: {
            retentionDays,
            purgeDeadlineIso,
            usedFormatted: overflow.usedFormatted,
            welcomeFormatted: overflow.welcomeFormatted,
            excessFormatted: overflow.excessFormatted,
            overflowFilesCount: overflow.overflowFilesCount,
            reason,
          },
          recordEventFn: recordSubscriptionEvent,
        }).catch(() => null);
      }
    } else {
      await insertBillingInAppNotification(
        db,
        String(sub.user_id),
        '🚫 Abonnement annulé',
        `Votre abonnement ${sub.plan_name || ''} a été annulé.${reason ? ' Motif : ' + reason : ''}`,
        subId,
        'billing_cancelled'
      );
      if (notifyByEmail && refreshed) {
        emailResult = await sendAndLogBillingEmail({
          db,
          rawEnv,
          fetchFn,
          subscription: refreshed,
          emailType: 'subscription_cancelled',
          triggeredBy: 'admin',
          extraData: { reason },
          recordEventFn: recordSubscriptionEvent,
        }).catch(() => null);
      }
    }

    return jsonResponse(
      {
        success: true,
        mode: 'immediate',
        subscription: refreshed,
        hasOverflow,
        retentionDays: hasOverflow ? retentionDays : null,
        purgeDeadlineIso,
        overflow: overflow
          ? {
              totalUsedBytes: overflow.totalUsedBytes,
              freeQuotaMb: overflow.freeQuotaMb,
              excessBytes: overflow.excessBytes,
              overflowFilesCount: overflow.overflowFilesCount,
              usedFormatted: overflow.usedFormatted,
              welcomeFormatted: overflow.welcomeFormatted,
              excessFormatted: overflow.excessFormatted,
            }
          : null,
        emailResult,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 20d. SUPPRESSION DE DONNÉES ADMIN (ABONNEMENTS, TRANSACTIONS, LOGS EMAILS)
  // Accepte DELETE et POST (.../delete) pour une fiabilité 100 % sur tous réseaux/proxies
  // --------------------------------------------------------------------------
  const archivePaidRowsBeforeDelete = async (rows: any[]) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const nowMonth = new Date().toISOString().slice(0, 7);
    const toXof = (amt: number, cur?: string) => {
      const c = String(cur || 'XOF').toUpperCase();
      if (c === 'USD') return Math.round(amt * 650);
      if (c === 'EUR') return Math.round(amt * 655.957);
      return Math.round(amt);
    };
    const kpiRow: any =
      (await db.prepare("SELECT * FROM billing_kpi_archive_counters WHERE id = 'default' LIMIT 1").first().catch(() => null)) ||
      {};
    let archMonthKey = String(kpiRow.archived_month_key || '');
    let archMonthRev = archMonthKey === nowMonth ? Number(kpiRow.archived_month_revenue_xof || 0) : 0;
    let archMonthCnt = archMonthKey === nowMonth ? Number(kpiRow.archived_month_paid_count || 0) : 0;
    let archTotalRev = Number(kpiRow.archived_total_revenue_xof || 0);
    let archTotalCnt = Number(kpiRow.archived_total_paid_count || 0);
    const monthResetAfter = String(kpiRow.month_reset_after || '');
    const totalResetAfter = String(kpiRow.total_reset_after || '');
    let netObj: Record<string, { count: number; total_xof: number }> = {};
    try {
      netObj = JSON.parse(String(kpiRow.archived_network_json || '{}')) || {};
    } catch {
      netObj = {};
    }

    let changed = false;
    for (const r of rows) {
      const st = String(r.status || '').toLowerCase();
      if (st !== 'paid' && st !== 'completed' && st !== 'approved') continue;
      const amt = Number(r.paid_amount > 0 ? r.paid_amount : r.expected_amount || r.amount || r.price_paid || 0);
      const xof = toXof(amt, r.currency);
      const paidAt = String(r.fulfilled_at || r.updated_at || r.created_at || '');
      const netKey = String(r.network_label || (r.provider === 'manual_receipt' ? 'Reçu manuel' : 'Paystack'));

      if (!totalResetAfter || paidAt >= totalResetAfter) {
        archTotalRev += xof;
        archTotalCnt += 1;
        if (!netObj[netKey]) netObj[netKey] = { count: 0, total_xof: 0 };
        netObj[netKey].count += 1;
        netObj[netKey].total_xof += xof;
        changed = true;
      }
      if (paidAt.startsWith(nowMonth) && (!monthResetAfter || paidAt >= monthResetAfter)) {
        archMonthKey = nowMonth;
        archMonthRev += xof;
        archMonthCnt += 1;
        changed = true;
      }
    }

    if (changed) {
      await db
        .prepare(
          `INSERT INTO billing_kpi_archive_counters (
             id, archived_month_key, archived_month_revenue_xof, archived_month_paid_count,
             archived_total_revenue_xof, archived_total_paid_count, archived_network_json,
             month_reset_after, total_reset_after, active_reset_after, updated_at
           ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(id) DO UPDATE SET
             archived_month_key = excluded.archived_month_key,
             archived_month_revenue_xof = excluded.archived_month_revenue_xof,
             archived_month_paid_count = excluded.archived_month_paid_count,
             archived_total_revenue_xof = excluded.archived_total_revenue_xof,
             archived_total_paid_count = excluded.archived_total_paid_count,
             archived_network_json = excluded.archived_network_json,
             updated_at = CURRENT_TIMESTAMP`
        )
        .bind(
          archMonthKey || nowMonth,
          archMonthRev,
          archMonthCnt,
          archTotalRev,
          archTotalCnt,
          JSON.stringify(netObj),
          monthResetAfter,
          totalResetAfter,
          String(kpiRow.active_reset_after || '')
        )
        .run()
        .catch(() => {});
    }
  };

  const adminDeleteSubMatch = path.match(/^\/api\/admin\/billing\/subscriptions\/([^/]+?)(?:\/delete)?$/);
  if (
    adminDeleteSubMatch &&
    ((method === 'DELETE' && !path.endsWith('/delete')) || (method === 'POST' && path.endsWith('/delete')))
  ) {
    const subId = decodeURIComponent(adminDeleteSubMatch[1]);
    await db.prepare('DELETE FROM subscription_events WHERE subscription_id = ?').bind(subId).run().catch(() => {});
    const delRes: any = await db.prepare('DELETE FROM active_subscriptions WHERE id = ?').bind(subId).run();
    const deletedCount = Number(delRes?.meta?.changes || 0);
    if (deletedCount === 0) return errorResponse('Abonnement introuvable.', 404, origin);
    return jsonResponse({ success: true, deletedId: subId, deletedCount }, 200, origin);
  }

  if (path === '/api/admin/billing/subscriptions/bulk-delete' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map((x: any) => String(x || '').trim()).filter(Boolean) : [];
    const statuses: string[] = Array.isArray(body.statuses)
      ? body.statuses
          .map((x: any) => String(x || '').trim().toLowerCase())
          .filter((s: string) => ['cancelled', 'expired', 'revoked', 'blocked'].includes(s))
      : [];

    let deletedCount = 0;
    if (ids.length > 0) {
      for (const id of ids.slice(0, 200)) {
        await db.prepare('DELETE FROM subscription_events WHERE subscription_id = ?').bind(id).run().catch(() => {});
        const r: any = await db.prepare('DELETE FROM active_subscriptions WHERE id = ?').bind(id).run().catch(() => null);
        deletedCount += Number(r?.meta?.changes || 0);
      }
    } else if (statuses.length > 0) {
      const ph = statuses.map(() => '?').join(',');
      const toDel = await db
        .prepare(`SELECT id FROM active_subscriptions WHERE status IN (${ph})`)
        .bind(...statuses)
        .all()
        .catch(() => ({ results: [] }));
      for (const row of toDel.results || []) {
        await db.prepare('DELETE FROM subscription_events WHERE subscription_id = ?').bind(row.id).run().catch(() => {});
      }
      const r: any = await db
        .prepare(`DELETE FROM active_subscriptions WHERE status IN (${ph})`)
        .bind(...statuses)
        .run();
      deletedCount = Number(r?.meta?.changes || 0);
    } else {
      return errorResponse('Précisez des IDs ou des statuts à nettoyer (cancelled, expired, revoked).', 400, origin);
    }
    return jsonResponse({ success: true, deletedCount }, 200, origin);
  }

  const adminDeleteTxMatch = path.match(/^\/api\/admin\/billing\/transactions\/([^/]+?)(?:\/delete)?$/);
  if (
    adminDeleteTxMatch &&
    adminDeleteTxMatch[1] !== 'bulk-delete' &&
    ((method === 'DELETE' && !path.endsWith('/delete')) || (method === 'POST' && path.endsWith('/delete')))
  ) {
    const refOrId = decodeURIComponent(adminDeleteTxMatch[1]);
    let deletedCount = 0;

    // 1. Cas transaction issue de storage_upgrade_requests (`MANUAL_...`)
    if (refOrId.startsWith('MANUAL_')) {
      const reqId = refOrId.slice('MANUAL_'.length);
      const mr: any = await db
        .prepare('SELECT * FROM storage_upgrade_requests WHERE id = ? LIMIT 1')
        .bind(reqId)
        .first()
        .catch(() => null);
      if (mr) {
        await archivePaidRowsBeforeDelete([
          {
            status: mr.status,
            paid_amount: Number(mr.amount || mr.price_paid || mr.price || 0),
            currency: mr.currency || 'XOF',
            provider: 'manual_receipt',
            network_label: mr.payment_method ? `Manuel · ${mr.payment_method}` : 'Reçu manuel',
            updated_at: mr.updated_at,
            created_at: mr.created_at,
          },
        ]);
        const delM: any = await db.prepare('DELETE FROM storage_upgrade_requests WHERE id = ?').bind(reqId).run();
        deletedCount += Number(delM?.meta?.changes || 0);
      }
    }

    // 2. Cas transaction Paystack dans `payment_transactions` (archive les revenus AVANT suppression)
    const txRows = await db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? OR id = ?')
      .bind(refOrId, refOrId)
      .all()
      .catch(() => ({ results: [] }));
    if ((txRows.results || []).length > 0) {
      await archivePaidRowsBeforeDelete(txRows.results || []);
      const delRes: any = await db
        .prepare('DELETE FROM payment_transactions WHERE reference = ? OR id = ?')
        .bind(refOrId, refOrId)
        .run();
      deletedCount += Number(delRes?.meta?.changes || 0);
    }

    if (deletedCount === 0) return errorResponse('Transaction introuvable.', 404, origin);
    return jsonResponse({ success: true, deletedRef: refOrId, deletedCount }, 200, origin);
  }

  if (path === '/api/admin/billing/transactions/bulk-delete' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const mode = String(body.mode || '').trim().toLowerCase();
    const refs: string[] = Array.isArray(body.references)
      ? body.references.map((x: any) => String(x || '').trim()).filter(Boolean)
      : [];
    const statuses: string[] = Array.isArray(body.statuses)
      ? body.statuses
          .map((x: any) => String(x || '').trim().toLowerCase())
          .filter((s: string) => ['failed', 'abandoned', 'pending', 'cancelled', 'initialized', 'rejected'].includes(s))
      : [];
    let deletedCount = 0;

    if (mode === 'all') {
      // Vider TOUTE la liste des transactions en bas tout en conservant intacts les KPIs Revenus en haut !
      const allPaid = await db
        .prepare("SELECT * FROM payment_transactions WHERE LOWER(status) IN ('paid', 'completed', 'approved')")
        .all()
        .catch(() => ({ results: [] }));
      await archivePaidRowsBeforeDelete(allPaid.results || []);
      const r1: any = await db.prepare('DELETE FROM payment_transactions').run().catch(() => null);
      deletedCount += Number(r1?.meta?.changes || 0);

      const allManual = await db
        .prepare("SELECT * FROM storage_upgrade_requests WHERE LOWER(status) IN ('approved', 'completed', 'paid')")
        .all()
        .catch(() => ({ results: [] }));
      await archivePaidRowsBeforeDelete(
        (allManual.results || []).map((mr: any) => ({
          status: mr.status,
          paid_amount: Number(mr.amount || mr.price_paid || mr.price || 0),
          currency: mr.currency || 'XOF',
          provider: 'manual_receipt',
          network_label: mr.payment_method ? `Manuel · ${mr.payment_method}` : 'Reçu manuel',
          updated_at: mr.updated_at,
          created_at: mr.created_at,
        }))
      );
      const r2: any = await db.prepare('DELETE FROM storage_upgrade_requests').run().catch(() => null);
      deletedCount += Number(r2?.meta?.changes || 0);
    } else if (refs.length > 0) {
      for (const ref of refs.slice(0, 200)) {
        if (ref.startsWith('MANUAL_')) {
          const reqId = ref.slice('MANUAL_'.length);
          const mr: any = await db.prepare('SELECT * FROM storage_upgrade_requests WHERE id = ?').bind(reqId).first().catch(() => null);
          if (mr) {
            await archivePaidRowsBeforeDelete([mr]);
            const rm: any = await db.prepare('DELETE FROM storage_upgrade_requests WHERE id = ?').bind(reqId).run().catch(() => null);
            deletedCount += Number(rm?.meta?.changes || 0);
          }
          continue;
        }
        const existing = await db
          .prepare('SELECT * FROM payment_transactions WHERE reference = ? OR id = ?')
          .bind(ref, ref)
          .all()
          .catch(() => ({ results: [] }));
        await archivePaidRowsBeforeDelete(existing.results || []);
        const r: any = await db
          .prepare('DELETE FROM payment_transactions WHERE reference = ? OR id = ?')
          .bind(ref, ref)
          .run()
          .catch(() => null);
        deletedCount += Number(r?.meta?.changes || 0);
      }
    } else if (statuses.length > 0) {
      const ph = statuses.map(() => '?').join(',');
      const r: any = await db
        .prepare(`DELETE FROM payment_transactions WHERE LOWER(status) IN (${ph})`)
        .bind(...statuses)
        .run();
      deletedCount += Number(r?.meta?.changes || 0);
      const manualStatuses = statuses.filter((s) => ['pending', 'rejected', 'cancelled', 'failed'].includes(s));
      if (manualStatuses.length > 0) {
        const mph = manualStatuses.map(() => '?').join(',');
        const rm: any = await db
          .prepare(`DELETE FROM storage_upgrade_requests WHERE LOWER(status) IN (${mph})`)
          .bind(...manualStatuses)
          .run()
          .catch(() => null);
        deletedCount += Number(rm?.meta?.changes || 0);
      }
    } else {
      return errorResponse('Précisez des références, des statuts ou mode="all" à nettoyer.', 400, origin);
    }
    return jsonResponse({ success: true, deletedCount }, 200, origin);
  }

  if (
    (path === '/api/admin/billing/email-logs' && method === 'DELETE') ||
    (path === '/api/admin/billing/email-logs/delete' && method === 'POST')
  ) {
    const body: any = method === 'POST' ? await request.json().catch(() => ({})) : {};
    const logId = String(url.searchParams.get('id') || body.id || '').trim();
    const statusFilter = String(url.searchParams.get('status') || body.status || '').trim().toLowerCase();
    let delRes: any;
    if (logId) {
      delRes = await db.prepare('DELETE FROM billing_email_logs WHERE id = ?').bind(logId).run();
    } else if (statusFilter === 'failed' || statusFilter === 'bounced') {
      delRes = await db
        .prepare('DELETE FROM billing_email_logs WHERE delivery_status = ?')
        .bind(statusFilter)
        .run();
    } else {
      delRes = await db.prepare('DELETE FROM billing_email_logs').run();
    }
    return jsonResponse({ success: true, deletedCount: Number(delRes?.meta?.changes || 0) }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 20e. CARTE MAÎTRESSE ADMIN DE RÉDUCTION DE STOCKAGE (DOWNGRADE PRORATA)
  // --------------------------------------------------------------------------
  if (path === '/api/admin/billing/storage-downgrades' && method === 'GET') {
    const config = await readStorageMasterCardConfig(db);
    const reqsRes = await db
      .prepare('SELECT * FROM storage_downgrade_requests ORDER BY created_at DESC LIMIT 200')
      .all()
      .catch(() => ({ results: [] }));
    const activeStorageSubsRes = await db
      .prepare(
        `SELECT * FROM active_subscriptions
         WHERE product_type = 'storage' AND status IN ('active', 'grace')
         ORDER BY updated_at DESC LIMIT 200`
      )
      .all()
      .catch(() => ({ results: [] }));

    const eligibleSubscribers: any[] = [];
    const seenUsers = new Set<string>();
    for (const s of activeStorageSubsRes.results || []) {
      const uid = String(s.user_id || '').trim();
      if (!uid || seenUsers.has(uid)) continue;
      seenUsers.add(uid);
      const userState = await readStorageMasterUserState(db, uid, config);
      if (userState.paidMb <= 0) continue;
      eligibleSubscribers.push({
        subscriptionId: String(s.id),
        userId: uid,
        userName: String(s.user_name || ''),
        userEmail: String(s.user_email || ''),
        userPhone: String(s.user_phone || ''),
        status: String(s.status || 'active'),
        planName: userState.planName,
        paidMb: userState.paidMb,
        welcomeMb: userState.welcomeMb,
        usedMb: userState.usedMb,
        usedBytes: userState.usedBytes,
        monthlyPriceFcfa: userState.monthlyPriceFcfa,
        currency: userState.currency,
        daysUsed: userState.daysUsed,
        daysRemaining: userState.daysRemaining,
        durationDays: userState.durationDays,
        consumedCostFcfa: userState.consumedCostFcfa,
        currentPeriodStart: userState.currentPeriodStart,
        currentPeriodEnd: userState.currentPeriodEnd,
      });
    }

    return jsonResponse(
      {
        success: true,
        config,
        requests: reqsRes.results || [],
        eligibleSubscribers,
      },
      200,
      origin
    );
  }

  if (path === '/api/admin/billing/storage-downgrades/create' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const userId = String(body.userId || body.user_id || '').trim();
    if (!userId) return errorResponse('Utilisateur requis.', 400, origin);

    const config = await readStorageMasterCardConfig(db);
    const userState = await readStorageMasterUserState(db, userId, config);
    if (userState.paidMb <= 0) {
      return errorResponse('Cet utilisateur ne possède aucun stockage payant actif à réduire.', 400, origin);
    }

    const targetPaidMb = Math.max(0, Math.round(Number(body.targetPaidMb ?? body.target_paid_mb ?? 0) * 100) / 100);
    if (targetPaidMb >= userState.paidMb) {
      return errorResponse(
        `Le nouveau stockage (${formatStorageMbFr(targetPaidMb)}) doit être strictement inférieur au stockage payant actuel (${formatStorageMbFr(userState.paidMb)}).`,
        400,
        origin
      );
    }

    const userRow: any = await db
      .prepare('SELECT id, name, email, phone FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const activeSub: any = await db
      .prepare("SELECT * FROM active_subscriptions WHERE user_id = ? AND product_type = 'storage' ORDER BY updated_at DESC LIMIT 1")
      .bind(userId)
      .first()
      .catch(() => null);

    const userName = String(userRow?.name || activeSub?.user_name || 'Utilisateur').trim();
    const userEmail = String(userRow?.email || activeSub?.user_email || '').trim();
    const userPhone = String(userRow?.phone || activeSub?.user_phone || '').trim();
    const currency = String(userState.currency || config.primaryCurrency || 'XOF').toUpperCase();

    const computedTargetPrice =
      targetPaidMb <= 0
        ? 0
        : Math.max(1, Math.round((targetPaidMb / Math.max(1, config.stepMb)) * config.pricePerStepFcfa));
    const targetMonthlyPrice =
      body.customTargetMonthlyPrice !== undefined && body.customTargetMonthlyPrice !== null && body.customTargetMonthlyPrice !== ''
        ? Math.max(0, Math.round(Number(body.customTargetMonthlyPrice)))
        : computedTargetPrice;

    const consumedProrataAmount =
      body.customProrataAmount !== undefined && body.customProrataAmount !== null && body.customProrataAmount !== ''
        ? Math.max(0, Math.round(Number(body.customProrataAmount)))
        : Math.max(0, Math.round(Number(userState.consumedCostFcfa || 0)));

    const adminNotes = String(body.adminNotes || body.admin_notes || '').trim().slice(0, 500);
    const reqId = `sdg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Annuler toute ancienne proposition en attente pour ce même utilisateur afin d'éviter les doublons
    await db
      .prepare(
        "UPDATE storage_downgrade_requests SET status = 'superseded', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND status = 'pending_payment'"
      )
      .bind(userId)
      .run()
      .catch(() => {});

    await db
      .prepare(
        `INSERT INTO storage_downgrade_requests (
           id, user_id, user_name, user_email, user_phone, subscription_id,
           current_paid_mb, target_paid_mb, current_monthly_price, target_monthly_price,
           consumed_prorata_amount, days_used, duration_days, currency, status, admin_notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', ?)`
      )
      .bind(
        reqId,
        userId,
        userName,
        userEmail,
        userPhone,
        String(activeSub?.id || userState.subscriptionId || ''),
        userState.paidMb,
        targetPaidMb,
        userState.monthlyPriceFcfa,
        targetMonthlyPrice,
        consumedProrataAmount,
        userState.daysUsed,
        userState.durationDays,
        currency,
        adminNotes
      )
      .run();

    const curLabel = formatStorageMbFr(userState.paidMb);
    const targetLabel = targetPaidMb > 0 ? formatStorageMbFr(targetPaidMb) : 'Plan Gratuit (0 Mo payant)';

    // Notification in-app en haut de l'application StudyCloud
    await insertBillingInAppNotification(
      db,
      userId,
      `📉 Réduction de stockage prête (${curLabel} → ${targetLabel})`,
      `Votre nouveau tarif mensuel sera de ${targetMonthlyPrice.toLocaleString('fr-FR')} FCFA/mois (au lieu de ${userState.monthlyPriceFcfa.toLocaleString('fr-FR')} FCFA). Ouvrez « Mes abonnements → Réduction de stockage » pour régler votre consommation écoulée (${consumedProrataAmount.toLocaleString('fr-FR')} FCFA) et activer le changement automatiquement.`,
      reqId,
      'billing_downgrade_proposed'
    );

    const subCtx = activeSub || {
      id: reqId,
      user_id: userId,
      user_name: userName,
      user_email: userEmail,
      product_type: 'storage',
      app_name: 'Stockage Cloud',
      plan_name: userState.planName,
      price_amount: userState.monthlyPriceFcfa,
      currency,
    };

    const emailResult = await sendAndLogBillingEmail({
      db,
      rawEnv,
      fetchFn,
      subscription: subCtx,
      emailType: 'storage_downgrade_proposed',
      triggeredBy: 'admin',
      customMessage: adminNotes || undefined,
      extraData: {
        currentStorageLabel: curLabel,
        targetStorageLabel: targetLabel,
        currentMonthlyPrice: userState.monthlyPriceFcfa,
        targetMonthlyPrice,
        consumedProrataAmount,
        daysUsed: userState.daysUsed,
        durationDays: userState.durationDays,
      },
      recordEventFn: recordSubscriptionEvent,
    }).catch(() => null);

    const created = await db.prepare('SELECT * FROM storage_downgrade_requests WHERE id = ? LIMIT 1').bind(reqId).first();
    return jsonResponse({ success: true, request: created, emailResult }, 200, origin);
  }

  if (
    (path === '/api/admin/billing/storage-downgrades' && method === 'DELETE') ||
    (path === '/api/admin/billing/storage-downgrades/bulk-delete' && method === 'POST')
  ) {
    const body: any = method === 'POST' ? await request.json().catch(() => ({})) : {};
    const statusFilter = String(url.searchParams.get('status') || body.status || '').trim().toLowerCase();
    let delRes: any;
    if (statusFilter && statusFilter !== 'all') {
      delRes = await db
        .prepare('DELETE FROM storage_downgrade_requests WHERE LOWER(status) = ?')
        .bind(statusFilter)
        .run();
    } else {
      delRes = await db.prepare('DELETE FROM storage_downgrade_requests').run();
    }
    return jsonResponse({ success: true, deletedCount: Number(delRes?.meta?.changes || 0) }, 200, origin);
  }

  const adminDeleteDgMatch = path.match(/^\/api\/admin\/billing\/storage-downgrades\/([^/]+?)(?:\/delete)?$/);
  if (
    adminDeleteDgMatch &&
    adminDeleteDgMatch[1] !== 'create' &&
    adminDeleteDgMatch[1] !== 'bulk-delete' &&
    ((method === 'DELETE' && !path.endsWith('/delete')) || (method === 'POST' && path.endsWith('/delete')))
  ) {
    const reqId = decodeURIComponent(adminDeleteDgMatch[1]);
    const delRes: any = await db.prepare('DELETE FROM storage_downgrade_requests WHERE id = ?').bind(reqId).run();
    const deletedCount = Number(delRes?.meta?.changes || 0);
    if (deletedCount === 0) return errorResponse('Demande de réduction introuvable.', 404, origin);
    return jsonResponse({ success: true, deletedId: reqId, deletedCount }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 20f. ADMIN — ANNULATIONS & REMBOURSEMENTS NETS AUTOMATIQUES (STOCKAGE / IA / APPS)
  // --------------------------------------------------------------------------
  if (path === '/api/admin/billing/cancellation-refunds' && method === 'GET') {
    const [reqsRes, subsRes] = await Promise.all([
      db
        .prepare('SELECT * FROM subscription_cancellation_refunds ORDER BY created_at DESC LIMIT 200')
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT * FROM active_subscriptions
           WHERE status IN ('active', 'trial', 'grace', 'past_due')
           ORDER BY updated_at DESC LIMIT 250`
        )
        .all()
        .catch(() => ({ results: [] })),
    ]);

    return jsonResponse(
      {
        success: true,
        requests: reqsRes.results || [],
        eligibleSubscriptions: (subsRes.results || []).map((s: any) => ({
          id: String(s.id),
          userId: String(s.user_id || ''),
          userName: String(s.user_name || ''),
          userEmail: String(s.user_email || ''),
          userPhone: String(s.user_phone || ''),
          productType: String(s.product_type || 'storage'),
          appKey: String(s.app_key || ''),
          appName: String(s.app_name || ''),
          planName: String(s.plan_name || ''),
          status: String(s.status || 'active'),
          priceAmount: Number(s.price_amount || 0),
          currency: String(s.currency || 'XOF'),
          grantedStorageMb: Number(s.granted_storage_mb || 0),
          grantedAiCredits: Number(s.granted_ai_credits || 0),
          lastTransactionRef: String(s.last_transaction_ref || ''),
        })),
      },
      200,
      origin
    );
  }

  if (path === '/api/admin/billing/cancellation-refunds/preview' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const subscriptionId = String(body.subscriptionId || body.subscription_id || '').trim();
    if (!subscriptionId) return errorResponse('subscriptionId requis.', 400, origin);
    const calc = await computeCancellationRefundCalculation({
      db,
      rawEnv,
      fetchFn,
      subscriptionId,
      cancelScope: body.cancelScope === 'revert_upgrade' ? 'revert_upgrade' : 'full_cancel',
      paymentReference: body.paymentReference ? String(body.paymentReference).trim() : undefined,
      restorePaidMb: body.restorePaidMb !== undefined && body.restorePaidMb !== '' ? Number(body.restorePaidMb) : undefined,
      restoreMonthlyPrice:
        body.restoreMonthlyPrice !== undefined && body.restoreMonthlyPrice !== ''
          ? Number(body.restoreMonthlyPrice)
          : undefined,
    });
    if (!calc.ok) return errorResponse(calc.error, 404, origin);
    return jsonResponse({ success: true, preview: calc.preview }, 200, origin);
  }

  if (path === '/api/admin/billing/cancellation-refunds/create' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const subscriptionId = String(body.subscriptionId || body.subscription_id || '').trim();
    if (!subscriptionId) return errorResponse('Abonnement requis.', 400, origin);

    const cancelScope: 'full_cancel' | 'revert_upgrade' =
      body.cancelScope === 'revert_upgrade' ? 'revert_upgrade' : 'full_cancel';

    const calc = await computeCancellationRefundCalculation({
      db,
      rawEnv,
      fetchFn,
      subscriptionId,
      cancelScope,
      paymentReference: body.paymentReference ? String(body.paymentReference).trim() : undefined,
      restorePaidMb: body.restorePaidMb !== undefined && body.restorePaidMb !== '' ? Number(body.restorePaidMb) : undefined,
      restoreMonthlyPrice:
        body.restoreMonthlyPrice !== undefined && body.restoreMonthlyPrice !== ''
          ? Number(body.restoreMonthlyPrice)
          : undefined,
    });
    if (!calc.ok) return errorResponse(calc.error, 404, origin);
    const p = calc.preview;

    const paidAmount =
      body.customPaidAmount !== undefined && body.customPaidAmount !== ''
        ? Math.max(0, Math.round(Number(body.customPaidAmount)))
        : p.paidAmount;
    const consumedDeduction =
      body.customConsumedDeduction !== undefined && body.customConsumedDeduction !== ''
        ? Math.max(0, Math.round(Number(body.customConsumedDeduction)))
        : p.consumedDeduction;
    const gatewayFeeAmount =
      body.customGatewayFee !== undefined && body.customGatewayFee !== ''
        ? Math.max(0, Math.round(Number(body.customGatewayFee)))
        : p.gatewayFeeAmount;
    const gatewayFeeSource =
      body.customGatewayFee !== undefined && body.customGatewayFee !== '' ? 'custom' : p.gatewayFeeSource;
    const netRefundAmount = Math.max(0, Math.round(paidAmount - consumedDeduction - gatewayFeeAmount));

    const restorePaidMb =
      cancelScope === 'revert_upgrade'
        ? Math.max(0, Number(body.restorePaidMb ?? p.suggestedRestorePaidMb ?? 0))
        : 0;
    const restoreMonthlyPrice =
      cancelScope === 'revert_upgrade'
        ? Math.max(0, Math.round(Number(body.restoreMonthlyPrice ?? p.suggestedRestoreMonthlyPrice ?? 0)))
        : 0;
    const restorePlanName =
      cancelScope === 'revert_upgrade'
        ? String(
            body.restorePlanName ||
              (restorePaidMb > 0
                ? `Stockage ${formatStorageMbFr(restorePaidMb)} (${restoreMonthlyPrice.toLocaleString('fr-FR')} FCFA/mois)`
                : 'Plan Étudiant Gratuit')
          ).trim()
        : '';
    const retentionDays = Math.max(1, Math.min(365, parseInt(String(body.retentionDays ?? p.defaultRetentionDays ?? 14), 10) || 14));
    const adminNotes = String(body.adminNotes || body.admin_notes || '').trim().slice(0, 500);

    // Remplacer toute ancienne proposition en attente sur ce même abonnement
    await db
      .prepare(
        "UPDATE subscription_cancellation_refunds SET status = 'superseded', updated_at = CURRENT_TIMESTAMP WHERE subscription_id = ? AND status = 'pending_confirmation'"
      )
      .bind(subscriptionId)
      .run()
      .catch(() => {});

    const crId = `scr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await db
      .prepare(
        `INSERT INTO subscription_cancellation_refunds (
           id, user_id, user_name, user_email, user_phone, subscription_id,
           product_type, app_key, app_name, plan_name, cancel_scope,
           payment_reference, payment_network_label, payment_channel,
           paid_amount, consumed_deduction_amount, gateway_fee_amount, gateway_fee_source,
           net_refund_amount, currency, days_used, duration_days, credits_consumed, credits_total,
           restore_paid_mb, restore_monthly_price, restore_plan_name,
           retention_days, excess_bytes_preview, status, refund_mode, admin_notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_confirmation', 'auto_paystack', ?)`
      )
      .bind(
        crId,
        p.userId,
        p.userName,
        p.userEmail,
        '',
        subscriptionId,
        p.productType,
        p.appKey,
        p.appName,
        p.planName,
        cancelScope,
        p.paymentReference,
        p.paymentNetworkLabel,
        p.paymentChannel,
        paidAmount,
        consumedDeduction,
        gatewayFeeAmount,
        gatewayFeeSource,
        netRefundAmount,
        p.currency,
        p.daysUsed,
        p.durationDays,
        p.creditsConsumed,
        p.creditsTotal,
        restorePaidMb,
        restoreMonthlyPrice,
        restorePlanName,
        retentionDays,
        Number(p.overflowPreview?.excessBytes || 0),
        adminNotes
      )
      .run();

    const isRevert = cancelScope === 'revert_upgrade';
    await insertBillingInAppNotification(
      db,
      p.userId,
      isRevert
        ? `💸 Retour au forfait initial & remboursement (${netRefundAmount.toLocaleString('fr-FR')} FCFA) prêt`
        : `💸 Proposition d’annulation & remboursement (${netRefundAmount.toLocaleString('fr-FR')} FCFA) prête`,
      `Ouvrez « Mes abonnements → Annulation & Remboursement » pour consulter le détail (après déduction de la période utilisée et des frais bancaires non récupérables) et confirmer ou abandonner le processus.`,
      crId,
      'billing_cancel_refund_proposed'
    );

    const subRow: any = await db
      .prepare('SELECT * FROM active_subscriptions WHERE id = ? LIMIT 1')
      .bind(subscriptionId)
      .first()
      .catch(() => null);

    const emailResult = await sendAndLogBillingEmail({
      db,
      rawEnv,
      fetchFn,
      subscription: subRow || {
        id: subscriptionId,
        user_id: p.userId,
        user_name: p.userName,
        user_email: p.userEmail,
        product_type: p.productType,
        app_key: p.appKey,
        app_name: p.appName,
        plan_name: p.planName,
        currency: p.currency,
      },
      emailType: 'cancellation_refund_proposed',
      triggeredBy: 'admin',
      customMessage: adminNotes || undefined,
      extraData: {
        cancelScope,
        paidAmount,
        consumedDeduction,
        gatewayFeeAmount,
        netRefundAmount,
        restorePlanLabel: restorePlanName,
        hasOverflow: Boolean(p.overflowPreview?.hasOverflow),
        retentionDays,
        excessFormatted: p.overflowPreview?.excessFormatted || '0 o',
      },
      recordEventFn: recordSubscriptionEvent,
    }).catch(() => null);

    const created = await db
      .prepare('SELECT * FROM subscription_cancellation_refunds WHERE id = ? LIMIT 1')
      .bind(crId)
      .first();

    return jsonResponse({ success: true, request: created, emailResult }, 200, origin);
  }

  const adminRetryRefundMatch = path.match(/^\/api\/admin\/billing\/cancellation-refunds\/([^/]+)\/retry-refund$/);
  if (adminRetryRefundMatch && method === 'POST') {
    const crId = decodeURIComponent(adminRetryRefundMatch[1]);
    const cr: any = await db
      .prepare('SELECT * FROM subscription_cancellation_refunds WHERE id = ? LIMIT 1')
      .bind(crId)
      .first();
    if (!cr) return errorResponse('Demande de remboursement introuvable.', 404, origin);

    if (String(cr.status || '').toLowerCase().trim() === 'refunded') {
      return jsonResponse(
        {
          success: false,
          alreadyRefunded: true,
          request: cr,
          error: 'Cette demande a déjà été remboursée (protection anti-double remboursement).',
        },
        409,
        origin
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const nowIso = new Date().toISOString();

    if (body.mode === 'manual') {
      await db
        .prepare(
          `UPDATE subscription_cancellation_refunds
           SET status = 'refunded',
               refund_mode = 'manual',
               paystack_refund_status = 'manual_confirmed',
               refund_error = '',
               refunded_at = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(nowIso, crId)
        .run();
      await insertBillingInAppNotification(
        db,
        String(cr.user_id),
        `✅ Remboursement effectué (${Math.round(Number(cr.net_refund_amount || 0)).toLocaleString('fr-FR')} FCFA)`,
        `Votre remboursement de ${Math.round(Number(cr.net_refund_amount || 0)).toLocaleString('fr-FR')} FCFA a bien été effectué.`,
        crId,
        'billing_refund_manual_done'
      );
      const updated = await db.prepare('SELECT * FROM subscription_cancellation_refunds WHERE id = ?').bind(crId).first();
      return jsonResponse({ success: true, request: updated }, 200, origin);
    }

    const outcome = await triggerAutomaticPaystackRefund({
      rawEnv,
      fetchFn,
      reference: String(cr.payment_reference || ''),
      netRefundAmount: Math.max(0, Math.round(Number(cr.net_refund_amount || 0))),
      currency: String(cr.currency || 'XOF'),
      customerNote: `Remboursement StudyCloud (${cr.plan_name || ''})`,
      merchantNote: `Admin retry refund ${crId}`,
    });

    await db
      .prepare(
        `UPDATE subscription_cancellation_refunds
         SET status = ?,
             paystack_refund_id = CASE WHEN ? != '' THEN ? ELSE paystack_refund_id END,
             paystack_refund_status = ?,
             refund_error = ?,
             refunded_at = CASE WHEN ? = 'refunded' THEN ? ELSE refunded_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(outcome.status, outcome.refundId, outcome.refundId, outcome.paystackStatus, outcome.error, outcome.status, nowIso, crId)
      .run();

    const updated = await db.prepare('SELECT * FROM subscription_cancellation_refunds WHERE id = ?').bind(crId).first();
    return jsonResponse({ success: outcome.ok, request: updated, refundOutcome: outcome, error: outcome.error || undefined }, 200, origin);
  }

  if (
    (path === '/api/admin/billing/cancellation-refunds' && method === 'DELETE') ||
    (path === '/api/admin/billing/cancellation-refunds/bulk-delete' && method === 'POST')
  ) {
    const body: any = method === 'POST' ? await request.json().catch(() => ({})) : {};
    const statusFilter = String(url.searchParams.get('status') || body.status || '').trim().toLowerCase();
    let delRes: any;
    if (statusFilter && statusFilter !== 'all') {
      delRes = await db
        .prepare('DELETE FROM subscription_cancellation_refunds WHERE LOWER(status) = ?')
        .bind(statusFilter)
        .run();
    } else {
      delRes = await db.prepare('DELETE FROM subscription_cancellation_refunds').run();
    }
    return jsonResponse({ success: true, deletedCount: Number(delRes?.meta?.changes || 0) }, 200, origin);
  }

  const adminDeleteCrMatch = path.match(/^\/api\/admin\/billing\/cancellation-refunds\/([^/]+?)(?:\/delete)?$/);
  if (
    adminDeleteCrMatch &&
    adminDeleteCrMatch[1] !== 'create' &&
    adminDeleteCrMatch[1] !== 'preview' &&
    adminDeleteCrMatch[1] !== 'bulk-delete' &&
    ((method === 'DELETE' && !path.endsWith('/delete')) || (method === 'POST' && path.endsWith('/delete')))
  ) {
    const crId = decodeURIComponent(adminDeleteCrMatch[1]);
    const delRes: any = await db
      .prepare('DELETE FROM subscription_cancellation_refunds WHERE id = ?')
      .bind(crId)
      .run();
    const deletedCount = Number(delRes?.meta?.changes || 0);
    if (deletedCount === 0) return errorResponse('Demande introuvable.', 404, origin);
    return jsonResponse({ success: true, deletedId: crId, deletedCount }, 200, origin);
  }

  return null;
}

/**
 * Recharge automatiquement le forfait de Crédits IA lorsque le solde atteint 0,
 * si l'utilisateur a explicitement coché `auto_ai = 1` et `auto_ai_on_depleted = 1`
 * sur sa carte enregistrée.
 * Garde-fou anti-boucle strict : 1 seule recharge automatique maximum par 24 heures.
 */
export async function tryAutoRechargeDepletedAiCredits(
  db: any,
  rawEnv: Record<string, any>,
  userId: string,
  opts?: { fetchFn?: typeof fetch; nowIso?: string }
): Promise<{ triggered: boolean; recharged?: boolean; reason?: string; reference?: string }> {
  if (!db || !userId) return { triggered: false, reason: 'invalid_args' };
  await ensurePaystackBillingTables(db);

  const creditRow: any = await db
    .prepare('SELECT credits_balance FROM user_ai_credits WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first()
    .catch(() => null);
  if (!creditRow || Number(creditRow.credits_balance || 0) > 0) {
    return { triggered: false, reason: 'balance_positive' };
  }

  // Chercher une carte active autorisant la recharge auto IA quand solde = 0
  const pm: any = await db
    .prepare(
      `SELECT * FROM user_payment_methods
       WHERE user_id = ? AND is_active = 1 AND reusable = 1
         AND COALESCE(auto_ai, 0) = 1 AND COALESCE(auto_ai_on_depleted, 0) = 1
       ORDER BY is_default DESC, updated_at DESC LIMIT 1`
    )
    .bind(userId)
    .first()
    .catch(() => null);
  if (!pm || !pm.authorization_code) {
    return { triggered: false, reason: 'no_authorized_card' };
  }

  // Chercher l'abonnement / pack IA non-infini de référence pour connaître le montant & plan
  const aiSub: any = await db
    .prepare(
      `SELECT * FROM active_subscriptions
       WHERE user_id = ?
         AND product_type = 'ai'
         AND status IN ('active', 'grace', 'past_due')
         AND COALESCE(is_infinite, 0) = 0
         AND COALESCE(cancel_at_period_end, 0) = 0
       ORDER BY updated_at DESC LIMIT 1`
    )
    .bind(userId)
    .first()
    .catch(() => null);
  if (!aiSub || Number(aiSub.price_amount || 0) <= 0) {
    return { triggered: false, reason: 'no_eligible_ai_subscription' };
  }

  const secretKey = getPaystackSecretKey(rawEnv);
  if (!secretKey) return { triggered: false, reason: 'paystack_unconfigured' };

  const nowMs = opts?.nowIso ? Date.parse(opts.nowIso) : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dayKey = nowIso.slice(0, 10).replace(/-/g, '');
  const cleanUid = String(userId).replace(/[^a-zA-Z0-9]/g, '').slice(-10) || 'USR';
  const rechargeRef = `SC-AIRECH-${cleanUid}-${dayKey}`;

  // GARDE-FOU ANTI-BOUCLE STRICT : max 1 recharge auto IA / 24h (et clé unique par jour)
  const recentAutoRecharges = await db
    .prepare(
      `SELECT id, reference, status, fulfilled_at, created_at
       FROM payment_transactions
       WHERE user_id = ? AND reference LIKE 'SC-AIRECH-%'
       ORDER BY created_at DESC LIMIT 5`
    )
    .bind(userId)
    .all()
    .catch(() => ({ results: [] }));

  for (const prev of recentAutoRecharges.results || []) {
    if (String(prev.reference) === rechargeRef) {
      return { triggered: false, reason: 'cooldown_24h_same_day', reference: rechargeRef };
    }
    const tsRaw = String(prev.fulfilled_at || prev.created_at || '');
    const parsedMs = Date.parse(tsRaw.includes('T') ? tsRaw : tsRaw.replace(' ', 'T') + 'Z');
    if (Number.isFinite(parsedMs) && nowMs - parsedMs < 24 * 60 * 60 * 1000) {
      return { triggered: false, reason: 'cooldown_24h', reference: String(prev.reference) };
    }
  }

  const amountMajor = Number(aiSub.price_amount || 0);
  const currency = String(aiSub.currency || 'XOF').toUpperCase();
  const amountMinor = Math.round(amountMajor * 100);
  const email = String(pm.auth_email || aiSub.user_email || '').trim();
  if (!email) return { triggered: false, reason: 'missing_email' };

  const txId = `tx_airech_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await db
    .prepare(
      `INSERT INTO payment_transactions (
         id, reference, user_id, user_name, user_email, user_phone,
         product_type, product_id, product_name, app_key, app_name,
         billing_mode, billing_cycle, duration_days,
         expected_amount, expected_amount_minor, currency,
         provider, channel, status, subscription_id
       ) VALUES (?, ?, ?, ?, ?, ?, 'ai', ?, ?, 'ai', 'Crédits IA StudyCloud', 'auto', ?, ?, ?, ?, ?, 'paystack', 'card', 'pending', ?)`
    )
    .bind(
      txId,
      rechargeRef,
      userId,
      String(aiSub.user_name || ''),
      email,
      String(aiSub.user_phone || ''),
      String(aiSub.plan_id || ''),
      String(aiSub.plan_name || 'Recharge Auto Crédits IA'),
      String(aiSub.billing_cycle || 'monthly'),
      Math.max(1, Number(aiSub.duration_days || 30)),
      amountMajor,
      amountMinor,
      currency,
      String(aiSub.id)
    )
    .run();

  const fetchFn = opts?.fetchFn || fetch;
  let psOk = false;
  let psJson: any = {};
  let failReason = '';
  try {
    const resp = await fetchFn(`${PAYSTACK_API_BASE}/transaction/charge_authorization`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        authorization_code: pm.authorization_code,
        email,
        amount: amountMinor,
        currency,
        reference: rechargeRef,
        metadata: {
          user_id: userId,
          subscription_id: aiSub.id,
          product_type: 'ai',
          product_id: aiSub.plan_id,
          auto_ai_depleted_recharge: true,
        },
      }),
    });
    psJson = await resp.json().catch(() => ({}));
    psOk = Boolean(resp.ok && psJson?.status && psJson?.data?.status === 'success');
    if (!psOk) {
      failReason = String(psJson?.data?.gateway_response || psJson?.message || `HTTP ${resp.status}`);
    }
  } catch (err: any) {
    failReason = String(err?.message || 'Erreur réseau Paystack');
  }

  if (psOk) {
    const pendingTxRow = await db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .bind(rechargeRef)
      .first();
    await fulfillPaidTransaction(db, pendingTxRow, psJson.data, { rawEnv, fetchFn });
    await recordSubscriptionEvent(db, {
      subscriptionId: String(aiSub.id),
      userId,
      eventType: 'ai_auto_recharged',
      actor: 'system',
      details: {
        reference: rechargeRef,
        amount: amountMajor,
        currency,
        cardLast4: pm.last4 || '',
        trigger: 'credits_depleted',
      },
    });
    return { triggered: true, recharged: true, reference: rechargeRef };
  }

  await db
    .prepare("UPDATE payment_transactions SET status = 'failed', raw_verify_json = ?, updated_at = CURRENT_TIMESTAMP WHERE reference = ?")
    .bind(JSON.stringify(psJson || { error: failReason }).slice(0, 8000), rechargeRef)
    .run()
    .catch(() => {});

  await recordSubscriptionEvent(db, {
    subscriptionId: String(aiSub.id),
    userId,
    eventType: 'ai_auto_recharge_failed',
    actor: 'system',
    details: { reference: rechargeRef, reason: failReason },
  });

  const policy = await resolveEffectiveBillingPolicy(db, {
    productType: 'ai',
    appKey: 'ai',
    subscriptionId: String(aiSub.id),
  });
  if (policy.emailOnFail) {
    await sendAndLogBillingEmail({
      db,
      rawEnv,
      fetchFn,
      subscription: { ...aiSub, last_charge_error: failReason },
      emailType: 'payment_failed',
      triggeredBy: 'auto',
      reference: rechargeRef,
      nowIso,
      recordEventFn: recordSubscriptionEvent,
    }).catch(() => {});
  }

  return { triggered: true, recharged: false, reason: failReason, reference: rechargeRef };
}

/**
 * Exécute le cycle horaire complet de facturation / relance / blocage (Étape 7).
 * Appelé automatiquement par `scheduled()` dans `worker/src/index.ts` et manuellement par l'admin.
 */
export async function executeBillingCronJob(
  db: any,
  rawEnv: Record<string, any>,
  opts?: { fetchFn?: typeof fetch; nowIso?: string }
): Promise<BillingCronSummary> {
  await ensurePaystackBillingTables(db);
  return runBillingCronCycle({
    db,
    rawEnv,
    fetchFn: opts?.fetchFn,
    nowIso: opts?.nowIso,
    getPaystackSecretKey,
    resolveEffectiveBillingPolicy,
    recordSubscriptionEvent,
    fulfillAutoRenewalTransaction: (d, txRow, psData) =>
      fulfillPaidTransaction(d, txRow, psData, { rawEnv, fetchFn: opts?.fetchFn }),
    isCardAuthorizedForSubscription,
    tryAutoRechargeDepletedAiCredits,
    analyzeUserStorageOverflow,
    purgeUserPaidOverflowFiles,
  });
}
