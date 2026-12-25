import React, { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft,
  Gift,
  Lock,
  ShieldCheck,
  Clock,
  Loader2,
  RefreshCw,
  Building2,
  Database,
  Layers,
} from 'lucide-react';
import {
  AppAccessResponse,
  AppSubscriptionPlanRecord,
  checkAppAccess,
  DEFAULT_PAYMENT_GATEWAY_CONFIG,
  startAppFreeTrial,
} from '../services/paystackBillingApi';
import { SubscriptionFormView, SelectedPlan } from './SubscriptionFormView';
import { StudyCloudPaymentView, StudyCloudPaymentTarget } from './StudyCloudPaymentView';
import {
  AppPaymentCard,
  buildPaymentPayloadForAppPlan,
  PRICING_CARD_PAGE_BG_STYLE,
} from './AppPaymentCard';

interface AppAccessGateProps {
  appKey: string;
  orgId?: string;
  onBack: () => void;
  fallbackTitle?: string;
  children: React.ReactNode;
}

function getCacheKey(appKey: string, orgId?: string): string {
  let uid = 'anon';
  try {
    const raw = localStorage.getItem('sc_auth_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id) uid = String(parsed.id);
    }
  } catch {
    // Ignore
  }
  const orgSuffix = orgId ? `_${orgId}` : '';
  return `studycloud_app_access_v2_${uid}_${appKey}${orgSuffix}`;
}

export const AppAccessGate: React.FC<AppAccessGateProps> = ({
  appKey,
  orgId,
  onBack,
  fallbackTitle = 'Application StudyCloud',
  children,
}) => {
  const [access, setAccess] = useState<AppAccessResponse | null>(() => {
    try {
      const cacheKey = getCacheKey(appKey, orgId);
      const cached = sessionStorage.getItem(cacheKey) || localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed.allowed === 'boolean') return parsed;
      }
    } catch {
      // Ignore
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(() => !access);
  const [error, setError] = useState<string | null>(null);
  const [startingTrial, setStartingTrial] = useState<boolean>(false);
  const [activeCustomPayment, setActiveCustomPayment] = useState<{
    target: StudyCloudPaymentTarget;
    manualPlan: SelectedPlan;
    plan: AppSubscriptionPlanRecord;
  } | null>(null);
  const [manualFallbackPlan, setManualFallbackPlan] = useState<SelectedPlan | null>(null);

  const loadAccess = useCallback(
    async (silent = false) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await checkAppAccess(appKey, orgId);
        setAccess(res);
        try {
          const cacheKey = getCacheKey(appKey, orgId);
          const serialized = JSON.stringify(res);
          sessionStorage.setItem(cacheKey, serialized);
          localStorage.setItem(cacheKey, serialized);
        } catch {
          // Ignore
        }
      } catch (err: any) {
        console.warn('[AppAccessGate] Erreur vérification accès:', err);
        setError(err?.message || "Impossible de vérifier l'accès.");
      } finally {
        setLoading(false);
      }
    },
    [appKey, orgId]
  );

  useEffect(() => {
    loadAccess(Boolean(access));
    const onPaymentVerified = () => {
      loadAccess(true);
    };
    window.addEventListener('studycloud_payment_verified', onPaymentVerified);
    window.addEventListener('studycloud_subscription_updated', onPaymentVerified);
    return () => {
      window.removeEventListener('studycloud_payment_verified', onPaymentVerified);
      window.removeEventListener('studycloud_subscription_updated', onPaymentVerified);
    };
  }, [loadAccess]);

  const handleStartTrial = async () => {
    if (startingTrial) return;
    setStartingTrial(true);
    setError(null);
    try {
      const res = await startAppFreeTrial(appKey);
      setAccess((prev) => ({
        ...(prev || ({} as AppAccessResponse)),
        ...res,
        plans: prev?.plans || [],
        paymentConfig: prev?.paymentConfig || res.paymentConfig,
      }));
      await loadAccess(true);
    } catch (err: any) {
      setError(err?.message || "Impossible de démarrer l'essai gratuit.");
    } finally {
      setStartingTrial(false);
    }
  };

  const resolvedAppMeta = {
    app_key: access?.app?.app_key || appKey,
    name: access?.app?.name || fallbackTitle,
    description:
      access?.app?.description ||
      "Choisissez une formule ci-dessous pour activer votre accès à cette application StudyCloud.",
  };

  const openCustomCheckoutForPlan = (plan: AppSubscriptionPlanRecord) => {
    const { target, manualPlan } = buildPaymentPayloadForAppPlan(resolvedAppMeta, plan);
    setActiveCustomPayment({ plan, target, manualPlan });
  };

  // Écran de paiement 100 % sur mesure StudyCloud (Paystack)
  if (activeCustomPayment) {
    return (
      <div
        style={PRICING_CARD_PAGE_BG_STYLE}
        className="w-full h-full overflow-y-auto text-white"
      >
        <StudyCloudPaymentView
          target={activeCustomPayment.target}
          paymentConfig={access?.paymentConfig || DEFAULT_PAYMENT_GATEWAY_CONFIG}
          onBack={() => setActiveCustomPayment(null)}
          onSuccess={() => {
            setActiveCustomPayment(null);
            loadAccess(false);
          }}
          onFallbackManual={() => {
            const mp = activeCustomPayment.manualPlan;
            setActiveCustomPayment(null);
            setManualFallbackPlan(mp);
          }}
        />
      </div>
    );
  }

  // Paiement manuel par reçu (si autorisé par l'administrateur)
  if (manualFallbackPlan) {
    return (
      <div
        style={PRICING_CARD_PAGE_BG_STYLE}
        className="w-full h-full overflow-y-auto text-white pb-20"
      >
        <SubscriptionFormView
          plan={manualFallbackPlan}
          onBack={() => setManualFallbackPlan(null)}
          onSuccess={() => {
            setManualFallbackPlan(null);
            loadAccess(false);
          }}
        />
      </div>
    );
  }

  // Chargement initial sans cache
  if (loading && !access) {
    return (
      <div
        style={PRICING_CARD_PAGE_BG_STYLE}
        className="w-full h-full min-h-[60vh] flex flex-col items-center justify-center gap-3 text-[#BABABA]"
      >
        <Loader2 className="w-8 h-8 text-[#FF6D29] animate-spin" />
        <span className="text-xs font-semibold text-white">Vérification de votre accès...</span>
      </div>
    );
  }

  // Erreur réseau sans cache
  if (!access && error) {
    return (
      <div
        style={PRICING_CARD_PAGE_BG_STYLE}
        className="w-full h-full min-h-[60vh] flex flex-col items-center justify-center gap-3 p-6 text-center text-white"
      >
        <p className="text-sm text-[#BABABA] max-w-md">{error}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 rounded-full bg-white/[0.08] border border-white/15 text-xs font-bold cursor-pointer hover:bg-white/[0.14] transition"
          >
            Retour
          </button>
          <button
            type="button"
            onClick={() => loadAccess(false)}
            className="px-4 py-2 rounded-full bg-gradient-to-r from-[#FF6D29] to-[#E05015] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Réessayer</span>
          </button>
        </div>
      </div>
    );
  }

  // ACCÈS AUTORISÉ : rendre l'application directement (+ bandeau discret si grâce ou fin d'essai)
  if (access?.allowed) {
    const showGraceNotice =
      access.isPaidApp &&
      (access.status === 'grace' ||
        (access.status === 'trial' && access.daysRemaining !== null && access.daysRemaining <= 2));

    const firstRenewablePlan =
      (access.appPlans && access.appPlans.length > 0 ? access.appPlans[0] : null) ||
      (access.plans && access.plans.length > 0 ? access.plans[0] : null);

    return (
      <div className="w-full h-full flex flex-col min-h-0">
        {showGraceNotice && (
          <div className="shrink-0 px-4 py-2 bg-[#1B120F] border-b border-[#FF6D29]/35 text-[#FFE2D1] text-xs flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 font-semibold">
              <Clock className="w-4 h-4 text-[#FF8D52] shrink-0" />
              <span>
                {access.status === 'grace'
                  ? `Votre accès à ${resolvedAppMeta.name} est en période de grâce. Renouvelez pour continuer sans coupure (vos données sont conservées).`
                  : `Votre essai gratuit expire dans ${access.daysRemaining} jour(s).`}
              </span>
            </div>
            {firstRenewablePlan && !access.coveredByOrganization && (
              <button
                type="button"
                onClick={() => openCustomCheckoutForPlan(firstRenewablePlan)}
                className="px-3.5 py-1 rounded-full bg-gradient-to-r from-[#FF6D29] to-[#E05015] hover:from-[#FF7D3D] hover:to-[#EC5B1F] text-white font-bold text-[11px] cursor-pointer"
              >
                Renouveler maintenant
              </button>
            )}
          </div>
        )}
        <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">{children}</div>
      </div>
    );
  }

  // PAYWALL : Design strictement harmonisé avec Abonnements (#161316 / #FF6D29)
  const appMeta = access?.app;
  const appPlans: AppSubscriptionPlanRecord[] = Array.isArray(access?.appPlans)
    ? access!.appPlans!
    : Array.isArray(access?.plans)
    ? access!.plans.filter((p) => p.target_scope !== 'feature_pack')
    : [];
  const featurePlans: AppSubscriptionPlanRecord[] = Array.isArray(access?.featurePlans)
    ? access!.featurePlans!
    : Array.isArray(access?.plans)
    ? access!.plans.filter((p) => p.target_scope === 'feature_pack')
    : [];

  const paymentConfig = access?.paymentConfig || DEFAULT_PAYMENT_GATEWAY_CONFIG;
  const isOrgBillingRequired = Boolean(access?.organizationBillingRequired);
  const isExpired = access?.status === 'expired';

  return (
    <div
      style={PRICING_CARD_PAGE_BG_STYLE}
      className="w-full h-full overflow-y-auto text-white p-4 sm:p-6 pb-28 select-none"
    >
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Barre supérieure */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-semibold text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Retour</span>
          </button>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF6D29]/15 border border-[#FF6D29]/35 text-[#FFB085] text-[11px] font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Activation instantanée après paiement sécurisé</span>
          </span>
        </div>

        {/* En-tête de l'application */}
        <div className="rounded-[24px] p-6 sm:p-7 bg-[#161316]/85 backdrop-blur-xl border border-[#FF6D29]/30 shadow-[0_22px_54px_-14px_rgba(0,0,0,0.82)] relative overflow-hidden">
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6D29]/18 border border-[#FF6D29]/40 text-[#FFB085] text-[11px] font-bold uppercase tracking-wider">
                <Lock className="w-3.5 h-3.5" />
                <span>Accès Payant</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
                <span className="text-3xl">{appMeta?.icon || '📱'}</span>
                <span>{resolvedAppMeta.name}</span>
              </h1>

              <p className="text-xs sm:text-sm text-[#BABABA] leading-relaxed">
                {resolvedAppMeta.description}
              </p>

              {/* Notice : Expiration avec conservation garantie des données */}
              {isExpired && (
                <div className="mt-2 p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-100 text-xs flex items-start gap-2.5">
                  <Database className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">Votre précédent abonnement a expiré</div>
                    <p className="text-[11.5px] text-amber-100/85 mt-0.5 leading-relaxed">
                      Toutes vos données existantes restent intégralement conservées en sécurité. Renouvelez votre accès ci-dessous pour reprendre immédiatement là où vous vous êtes arrêté.
                    </p>
                  </div>
                </div>
              )}

              {/* Notice : Facturation gérée par l'entreprise / le créateur de l'espace */}
              {isOrgBillingRequired && (
                <div className="mt-2 p-3 rounded-xl bg-sky-500/12 border border-sky-400/35 text-sky-100 text-xs flex items-start gap-2.5">
                  <Building2 className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">
                      Licence gérée par votre entreprise
                      {access?.organizationName ? ` (${access.organizationName})` : ''}
                    </div>
                    <p className="text-[11.5px] text-sky-100/85 mt-0.5 leading-relaxed">
                      L&apos;accès à cette application est rattaché à l&apos;abonnement du créateur ou administrateur de votre espace. Demandez-lui d&apos;activer une formule pour débloquer toute l&apos;équipe, ou souscrivez une licence personnelle ci-dessous.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {access?.canStartTrial && Number(appMeta?.trial_days || 0) > 0 && (
              <button
                type="button"
                disabled={startingTrial}
                onClick={handleStartTrial}
                className="shrink-0 px-5 py-3 rounded-full bg-gradient-to-r from-[#FF6D29] to-[#E05015] hover:from-[#FF7D3D] hover:to-[#EC5B1F] border border-white/25 text-white font-bold text-xs sm:text-sm shadow-[0_12px_28px_-8px_rgba(255,109,41,0.55)] flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-60"
              >
                {startingTrial ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Gift className="w-4 h-4" />
                )}
                <span>Essai gratuit ({appMeta?.trial_days} jours)</span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200 font-semibold">
            {error}
          </div>
        )}

        {/* Cartes d'accès à l'application (identiques au menu Abonnements) */}
        {appPlans.length === 0 ? (
          <div className="p-10 rounded-[24px] bg-[#161316]/82 border border-white/12 text-center space-y-2">
            <Lock className="w-7 h-7 text-[#FF8D52] mx-auto" />
            <h3 className="text-base font-extrabold text-white">Aucune offre active configurée</h3>
            <p className="text-xs text-[#BABABA] max-w-md mx-auto">
              L&apos;administrateur n&apos;a pas encore publié de carte de paiement pour cette application.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
            {appPlans.map((plan) => (
              <AppPaymentCard
                key={plan.id}
                app={resolvedAppMeta}
                plan={plan}
                paymentConfig={paymentConfig}
                onSelectPaystack={(target, manualPlan, p) =>
                  setActiveCustomPayment({ target, manualPlan, plan: p })
                }
                onSelectManual={(manualPlan) => setManualFallbackPlan(manualPlan)}
              />
            ))}
          </div>
        )}

        {/* Options & Fonctionnalités additionnelles (si configurées par l'admin) */}
        {featurePlans.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FFB085]">
              <Layers className="w-4 h-4" />
              <span>Options &amp; modules additionnels disponibles</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
              {featurePlans.map((plan) => (
                <AppPaymentCard
                  key={plan.id}
                  app={resolvedAppMeta}
                  plan={plan}
                  paymentConfig={paymentConfig}
                  onSelectPaystack={(target, manualPlan, p) =>
                    setActiveCustomPayment({ target, manualPlan, plan: p })
                  }
                  onSelectManual={(manualPlan) => setManualFallbackPlan(manualPlan)}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
