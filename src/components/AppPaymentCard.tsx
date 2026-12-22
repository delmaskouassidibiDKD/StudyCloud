import React from 'react';
import {
  ArrowUpRight,
  Check,
  Clock,
  Infinity as InfinityIcon,
  Layers,
  Loader2,
  Receipt,
} from 'lucide-react';
import {
  AppSubscriptionPlanRecord,
  ClientBillingMode,
  MonetizedAppRecord,
  normalizeClientBillingMode,
  PaymentGatewayConfig,
  shouldShowManualReceiptButton,
} from '../services/paystackBillingApi';
import { StudyCloudPaymentTarget } from './StudyCloudPaymentView';
import { SelectedPlan } from './SubscriptionFormView';

export const PRICING_CARD_PAGE_BG_STYLE: React.CSSProperties = {
  background: [
    'radial-gradient(ellipse 68% 58% at 12% 48%, rgba(255, 109, 41, 0.72) 0%, rgba(186, 68, 20, 0.42) 34%, rgba(69, 48, 39, 0.16) 62%, transparent 82%)',
    'radial-gradient(ellipse 75% 65% at 88% 12%, rgba(69, 48, 39, 0.42) 0%, rgba(22, 19, 22, 0.86) 60%, #161316 100%)',
    'radial-gradient(ellipse 62% 52% at 30% 94%, rgba(168, 63, 18, 0.56) 0%, rgba(69, 48, 39, 0.28) 45%, transparent 78%)',
    'linear-gradient(160deg, #161316 0%, #261610 38%, #3B1F14 68%, #161316 100%)',
  ].join(', '),
};

export const APP_STANDARD_CARD_STYLE: React.CSSProperties = {
  background:
    'radial-gradient(ellipse 95% 32% at 50% 0%, rgba(255, 109, 41, 0.16) 0%, rgba(69, 48, 39, 0.08) 46%, transparent 78%), #121012',
};

export const APP_POPULAR_CARD_STYLE: React.CSSProperties = {
  background:
    'linear-gradient(180deg, rgba(255, 114, 41, 0.94) 0%, rgba(196, 68, 19, 0.68) 18%, rgba(84, 30, 14, 0.48) 36%, rgba(20, 15, 15, 0.97) 58%, #121012 100%)',
};

export const APP_CAPSULE_CTA_STYLE: React.CSSProperties = {
  background:
    'linear-gradient(90deg, #1E1110 0%, #5A2413 38%, #C74919 72%, #FF6D29 90%, #FFA366 100%)',
};

const CARD_FEATURES_SCROLL_CLS =
  'flex-initial min-h-0 overflow-y-auto pr-1.5 space-y-2.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/15 hover:[&::-webkit-scrollbar-thumb]:bg-[#FF6D29]/60';

function parsePlanFeatures(raw: unknown): { text: string; enabled: boolean }[] {
  if (Array.isArray(raw)) {
    return raw.map((item: any) =>
      typeof item === 'string'
        ? { text: item, enabled: true }
        : { text: String(item?.text || ''), enabled: item?.enabled !== false }
    );
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item: any) =>
          typeof item === 'string'
            ? { text: item, enabled: true }
            : { text: String(item?.text || ''), enabled: item?.enabled !== false }
        );
      }
    } catch {
      return [];
    }
  }
  return [];
}

function parsePlanCurrencies(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((c) => String(c).toUpperCase());
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((c) => String(c).toUpperCase());
    } catch {}
  }
  return ['XOF', 'USD', 'EUR'];
}

function getCurrencySymbol(curr: string): string {
  const c = String(curr || 'XOF').toUpperCase();
  if (c === 'USD') return '$';
  if (c === 'EUR') return '€';
  if (c === 'XOF' || c === 'FCFA') return 'FCFA';
  return c;
}

function computeCurrencyConversions(price: number, primaryCurr: string) {
  let usd = price;
  let xof = price * 650;
  let eur = price * 0.92;
  if (primaryCurr === 'USD') {
    usd = price;
    xof = Math.round(price * 650);
    eur = Math.round(price * 0.92 * 100) / 100;
  } else if (primaryCurr === 'XOF') {
    xof = price;
    usd = Math.round((price / 650) * 100) / 100;
    eur = Math.round((price / 655.957) * 100) / 100;
  } else if (primaryCurr === 'EUR') {
    eur = price;
    usd = Math.round((price / 0.92) * 100) / 100;
    xof = Math.round(price * 655.957);
  }
  return { USD: usd, XOF: xof, EUR: eur };
}

export function resolveAppCardPricing(plan: AppSubscriptionPlanRecord) {
  const primaryCurr = String(plan.primary_currency || 'XOF').toUpperCase();
  const activePrice = Math.max(0, Number(plan.price) || 0);
  let convObj: Record<string, number> = {};
  if (typeof plan.currency_conversions === 'string' && plan.currency_conversions.trim()) {
    try {
      convObj = JSON.parse(plan.currency_conversions);
    } catch {}
  } else if (typeof plan.currency_conversions === 'object' && plan.currency_conversions !== null) {
    convObj = plan.currency_conversions as Record<string, number>;
  }

  const enabledCurrs = parsePlanCurrencies(plan.currencies_enabled);
  const secondaryParts: Array<{ curr: string; finalVal: number; formatted: string }> = [];

  for (const curr of ['XOF', 'USD', 'EUR']) {
    if (enabledCurrs.includes(curr) && curr !== primaryCurr) {
      let rawVal = Number(convObj[curr] || 0);
      if (!rawVal) {
        const fallback = computeCurrencyConversions(activePrice, primaryCurr);
        rawVal = fallback[curr as keyof typeof fallback];
      }
      const suffix = getCurrencySymbol(curr);
      const formatted =
        curr === 'XOF' ? `${Math.round(rawVal).toLocaleString('fr-FR')} ${suffix}` : `${rawVal} ${suffix}`;
      secondaryParts.push({ curr, finalVal: rawVal, formatted });
    }
  }

  const priceFcfa =
    primaryCurr === 'XOF'
      ? Math.round(activePrice)
      : Math.round(Number(convObj.XOF) || computeCurrencyConversions(activePrice, primaryCurr).XOF);

  const formattedPrimary =
    primaryCurr === 'XOF'
      ? `${Math.round(activePrice).toLocaleString('fr-FR')} FCFA`
      : `${getCurrencySymbol(primaryCurr)} ${activePrice}`;

  return {
    primaryCurr,
    activePrice,
    priceFcfa,
    formattedPrimary,
    secondaryParts,
    secondaryString: secondaryParts.map((p) => p.formatted).join(' / '),
  };
}

export function buildPaymentPayloadForAppPlan(
  app: Pick<MonetizedAppRecord, 'app_key' | 'name' | 'description'>,
  plan: AppSubscriptionPlanRecord
): { target: StudyCloudPaymentTarget; manualPlan: SelectedPlan; billingMode: ClientBillingMode } {
  const pricing = resolveAppCardPricing(plan);
  const billingMode = normalizeClientBillingMode(plan.billing_mode, plan.is_auto_billing, plan.is_infinite);
  const isInfinite = billingMode === 'infinite' || plan.pricing_model === 'one_time';
  const durationDays = Math.max(1, Number(plan.duration_days) || 30);
  const isFeaturePack = plan.target_scope === 'feature_pack';
  const durationSummary = isFeaturePack
    ? isInfinite
      ? `Option « ${plan.name} » · Accès permanent`
      : `Option « ${plan.name} » · ${durationDays} jours`
    : isInfinite
    ? `Accès à vie à ${app.name}`
    : `Accès complet ${durationDays} jours à ${app.name}`;

  const activeFeatures = parsePlanFeatures(plan.features)
    .filter((f) => f.enabled !== false && f.text.trim().length > 0)
    .map((f) => f.text.trim());

  const target: StudyCloudPaymentTarget = {
    productType: 'app',
    productId: plan.id,
    productName: `${app.name} — ${plan.name}`,
    appKey: app.app_key,
    subtitle: durationSummary,
    description: plan.description || app.description || undefined,
    features: activeFeatures,
    periodLabel: isInfinite
      ? undefined
      : durationDays === 30
      ? '/ mois'
      : durationDays === 365
      ? '/ an'
      : `/ ${durationDays} jours`,
    amountFcfa: pricing.priceFcfa,
    secondaryPriceDisplay:
      pricing.primaryCurr !== 'XOF'
        ? pricing.formattedPrimary
        : pricing.secondaryString || undefined,
    billingCycle: isInfinite ? 'infinite' : durationDays >= 360 ? 'annual' : 'monthly',
    billingMode: isInfinite ? 'infinite' : billingMode,
    durationDays: isInfinite ? 0 : durationDays,
  };

  const manualPlan: SelectedPlan = {
    id: plan.id,
    name: `${app.name} — ${plan.name}`,
    type: 'storage',
    storageDisplay: durationSummary,
    priceDisplay: isInfinite
      ? `${pricing.formattedPrimary}${pricing.secondaryString ? ` (${pricing.secondaryString})` : ''}`
      : `${pricing.formattedPrimary} / ${durationDays === 30 ? 'mois' : durationDays === 365 ? 'an' : `${durationDays} jours`}`,
    price: pricing.activePrice,
    priceFcfa: pricing.priceFcfa,
    currency: getCurrencySymbol(pricing.primaryCurr),
    billingCycle: isInfinite ? 'one_time' : 'monthly',
  };

  return { target, manualPlan, billingMode: isInfinite ? 'infinite' : billingMode };
}

export interface AppPaymentCardProps {
  app: Pick<MonetizedAppRecord, 'app_key' | 'name' | 'description'>;
  plan: AppSubscriptionPlanRecord;
  paymentConfig?: PaymentGatewayConfig;
  isBusy?: boolean;
  isOwned?: boolean;
  previewMode?: boolean;
  onSelectPaystack?: (
    target: StudyCloudPaymentTarget,
    manualPlan: SelectedPlan,
    plan: AppSubscriptionPlanRecord
  ) => void;
  onSelectManual?: (manualPlan: SelectedPlan, plan: AppSubscriptionPlanRecord) => void;
}

/**
 * Carte de paiement / d'abonnement unifiée StudyCloud.
 * Design 100 % identique à celui du menu « Abonnements » (Obsidienne & Ambre Brûlé #FF6D29),
 * partagé entre Abonnements, AppAccessGate, modale d'option payante et aperçu Tableau de bord.
 */
export const AppPaymentCard: React.FC<AppPaymentCardProps> = ({
  app,
  plan,
  paymentConfig,
  isBusy = false,
  isOwned = false,
  previewMode = false,
  onSelectPaystack,
  onSelectManual,
}) => {
  const pricing = resolveAppCardPricing(plan);
  const { target, manualPlan, billingMode } = buildPaymentPayloadForAppPlan(app, plan);
  const isInfinite = billingMode === 'infinite' || plan.pricing_model === 'one_time';
  const isAuto = !isInfinite && (billingMode === 'auto' || Number(plan.allow_auto) === 1);
  const durationDays = Math.max(1, Number(plan.duration_days) || 30);
  const isPopular = Boolean(plan.badge && plan.badge.trim().length > 0);
  const isFeaturePack = plan.target_scope === 'feature_pack';

  const activeFeatures = parsePlanFeatures(plan.features).filter(
    (f) => f && f.enabled !== false && f.text.trim().length > 0
  );

  const isPaystackAvailable =
    previewMode ||
    (Boolean(paymentConfig?.paystackEnabled) && paymentConfig?.mode !== 'unconfigured');
  const showManualUnderneath = !previewMode && shouldShowManualReceiptButton(paymentConfig, true);

  const cadenceText = isInfinite
    ? 'Paiement fixe unique · Accès permanent'
    : isAuto
    ? `Abonnement ${durationDays === 30 ? 'mensuel' : durationDays === 365 ? 'annuel' : `${durationDays} jours`} · Auto ou Manuel`
    : `Pass ${durationDays === 30 ? '30 jours' : durationDays === 365 ? '1 an' : `${durationDays} jours`} · Sans engagement`;

  return (
    <div
      style={isPopular ? APP_POPULAR_CARD_STYLE : APP_STANDARD_CARD_STYLE}
      className={`rounded-[24px] p-5 sm:p-6 flex flex-col relative w-full max-h-[540px] overflow-hidden text-white transition-transform duration-200 hover:-translate-y-0.5 ${
        isPopular
          ? 'border border-[#FF8E53]/50 hover:border-[#FF8E53]/80 shadow-[0_22px_54px_-14px_rgba(0,0,0,0.84),0_0_32px_-10px_rgba(255,109,41,0.34)]'
          : 'border border-[#FF6D29]/24 hover:border-[#FF6D29]/50 shadow-[0_18px_44px_-14px_rgba(0,0,0,0.8)]'
      }`}
    >
      <div className="shrink-0">
        {/* En-tête : Titre & mention mise en avant */}
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="min-w-0">
            {isFeaturePack && (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#FFB085] mb-1">
                <Layers className="w-3 h-3 shrink-0" />
                <span>Option / Fonctionnalité interne</span>
              </div>
            )}
            <h3 className="text-lg sm:text-[20px] font-extrabold tracking-tight text-white uppercase leading-tight">
              {plan.name || 'Nouvelle offre'}
            </h3>
          </div>
          {isPopular && (
            <span className="shrink-0 bg-[#161316]/60 backdrop-blur-sm text-white border border-white/25 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider whitespace-nowrap">
              {plan.badge}
            </span>
          )}
        </div>

        {/* Description */}
        {plan.description && (
          <p
            className={`text-xs sm:text-[13px] mb-3.5 leading-relaxed ${
              isPopular ? 'text-[#FFF1E8]/85' : 'text-[#BABABA]'
            }`}
          >
            {plan.description}
          </p>
        )}

        {/* Prix principal + conversions secondaires en chiffres tabulaires */}
        <div className="mb-4">
          <div className="flex items-baseline flex-wrap gap-x-2 gap-y-1 text-white">
            <span className="text-2xl sm:text-[32px] font-extrabold tracking-tight font-mono tabular-nums leading-none">
              {pricing.primaryCurr === 'XOF'
                ? `${Math.round(pricing.activePrice).toLocaleString('fr-FR')} FCFA`
                : `${getCurrencySymbol(pricing.primaryCurr)} ${pricing.activePrice}`}
            </span>
            {!isInfinite && (
              <span
                className={`text-xs sm:text-sm font-medium ${
                  isPopular ? 'text-[#FFE2D1]/85' : 'text-[#BABABA]'
                }`}
              >
                {durationDays === 30 ? '/ mois' : durationDays === 365 ? '/ an' : `/ ${durationDays}j`}
              </span>
            )}
          </div>

          {pricing.secondaryParts.length > 0 && (
            <div
              className={`text-[11px] font-mono tabular-nums font-medium mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
                isPopular ? 'text-[#FFE2D1]/75' : 'text-[#BABABA]/85'
              }`}
            >
              {pricing.secondaryParts.map((sec, idx) => (
                <span key={sec.curr} className="inline-flex items-center gap-1">
                  {idx > 0 && <span className="opacity-45">·</span>}
                  <span>= {sec.formatted}</span>
                </span>
              ))}
            </div>
          )}

          {/* Cadence en texte épuré */}
          <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-[#FFB085]">
            {isInfinite ? (
              <InfinityIcon className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Clock className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{cadenceText}</span>
          </div>
        </div>

        <div className="h-px w-full mb-3.5 bg-white/12" />

        <p className="text-[11px] font-bold uppercase tracking-wider mb-2.5 text-white/90">
          Ce qui est inclus
        </p>
      </div>

      {/* Liste des avantages */}
      <ul className={CARD_FEATURES_SCROLL_CLS}>
        <li className="flex items-start gap-2.5">
          <div className="w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0 mt-0.5 border border-[#FF8D52]/70 bg-[#FF6D29]/20 text-[#FFA370]">
            <Check className="w-2.5 h-2.5 stroke-[2.8]" />
          </div>
          <span className="text-xs sm:text-[13px] font-bold text-white leading-snug">
            {target.subtitle}
          </span>
        </li>

        {activeFeatures.map((feature, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <div className="w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0 mt-0.5 border border-white/25 bg-white/[0.04] text-[#BABABA]">
              <Check className="w-2.5 h-2.5 stroke-[2.5]" />
            </div>
            <span className="text-xs sm:text-[13px] text-[#E6E2E0] leading-snug">
              {feature.text}
            </span>
          </li>
        ))}
      </ul>

      {/* Actions de paiement */}
      <div className="shrink-0 mt-4 pt-3.5 border-t border-white/[0.08] space-y-2">
        {isOwned ? (
          <div className="w-full py-2.5 px-4 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-bold flex items-center justify-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>Accès actif sur votre compte</span>
          </div>
        ) : isPaystackAvailable ? (
          <button
            type="button"
            disabled={isBusy || previewMode}
            onClick={() => onSelectPaystack?.(target, manualPlan, plan)}
            style={APP_CAPSULE_CTA_STYLE}
            className="group/cta w-full pl-4 pr-1.5 py-1.5 rounded-full border border-white/25 hover:border-white/50 text-white font-bold text-xs sm:text-[13px] shadow-[0_10px_24px_-8px_rgba(255,109,41,0.45)] hover:shadow-[0_14px_30px_-8px_rgba(255,109,41,0.7)] transition-all cursor-pointer active:scale-[0.98] disabled:opacity-70 flex items-center justify-between gap-2 whitespace-nowrap"
          >
            <span className="flex-1 text-center truncate px-1">
              {isBusy
                ? 'Vérification du tarif...'
                : isInfinite
                ? 'Débloquer définitivement'
                : isAuto
                ? "S'abonner maintenant"
                : 'Choisir cette offre'}
            </span>
            <span className="w-8 h-8 rounded-full bg-[#161316] border-2 border-[#FFF1E6]/90 text-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover/cta:translate-x-0.5 group-hover/cta:-translate-y-0.5">
              {isBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
              )}
            </span>
          </button>
        ) : showManualUnderneath ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onSelectManual?.(manualPlan, plan)}
            style={APP_CAPSULE_CTA_STYLE}
            className="group/cta w-full pl-4 pr-1.5 py-1.5 rounded-full border border-white/25 hover:border-white/50 text-white font-bold text-xs sm:text-[13px] shadow-[0_10px_24px_-8px_rgba(255,109,41,0.45)] transition-all cursor-pointer active:scale-[0.98] disabled:opacity-65 flex items-center justify-between gap-2 whitespace-nowrap"
          >
            <span className="flex-1 text-center truncate px-1">Payer manuellement (reçu)</span>
            <span className="w-8 h-8 rounded-full bg-[#161316] border-2 border-[#FFF1E6]/90 text-white flex items-center justify-center shrink-0">
              <Receipt className="w-3.5 h-3.5" />
            </span>
          </button>
        ) : (
          <div className="w-full py-2.5 px-3 rounded-full bg-white/5 border border-white/10 text-[#BABABA] text-xs font-semibold text-center">
            Paiement temporairement indisponible
          </div>
        )}

        {!isOwned && isPaystackAvailable && showManualUnderneath && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onSelectManual?.(manualPlan, plan)}
            className="w-full py-2 px-3 rounded-full text-[11px] font-semibold transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5 border bg-white/[0.05] hover:bg-white/[0.1] text-[#BABABA] hover:text-white border-white/12 whitespace-nowrap"
          >
            <Receipt className="w-3.5 h-3.5 text-[#FF8D52] shrink-0" />
            <span>Payer manuellement (envoyer un reçu)</span>
          </button>
        )}
      </div>
    </div>
  );
};
