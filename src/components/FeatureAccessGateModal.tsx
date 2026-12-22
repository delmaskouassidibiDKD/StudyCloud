import React, { useCallback, useEffect, useState } from 'react';
import { Lock, ShieldCheck, X, Loader2 } from 'lucide-react';
import {
  AppFeatureAccessResponse,
  AppSubscriptionPlanRecord,
  checkAppFeatureAccess,
  DEFAULT_PAYMENT_GATEWAY_CONFIG,
} from '../services/paystackBillingApi';
import { AppPaymentCard, PRICING_CARD_PAGE_BG_STYLE } from './AppPaymentCard';
import { StudyCloudPaymentTarget, StudyCloudPaymentView } from './StudyCloudPaymentView';
import { SelectedPlan, SubscriptionFormView } from './SubscriptionFormView';

export interface FeatureAccessGateModalProps {
  isOpen: boolean;
  appKey: string;
  featureKey: string;
  featureTitle?: string;
  orgId?: string | null;
  onClose: () => void;
  onUnlocked?: () => void;
}

/**
 * Modale de monétisation d'une fonctionnalité interne à une application.
 * S'ouvre au-dessus de l'application sans perdre le travail en cours et présente
 * les cartes de paiement (design identique au menu Abonnements) reliées à Paystack.
 */
export const FeatureAccessGateModal: React.FC<FeatureAccessGateModalProps> = ({
  isOpen,
  appKey,
  featureKey,
  featureTitle,
  orgId,
  onClose,
  onUnlocked,
}) => {
  const [data, setData] = useState<AppFeatureAccessResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activePayment, setActivePayment] = useState<{
    target: StudyCloudPaymentTarget;
    manualPlan: SelectedPlan;
  } | null>(null);
  const [manualFallback, setManualFallback] = useState<SelectedPlan | null>(null);

  const loadFeatureStatus = useCallback(async () => {
    if (!appKey || !featureKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = await checkAppFeatureAccess(appKey, featureKey, orgId || undefined);
      setData(res);
      if (res.unlocked) {
        onUnlocked?.();
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || "Impossible de vérifier l'accès à cette option.");
    } finally {
      setLoading(false);
    }
  }, [appKey, featureKey, orgId, onClose, onUnlocked]);

  useEffect(() => {
    if (!isOpen) return;
    loadFeatureStatus();
  }, [isOpen, loadFeatureStatus]);

  useEffect(() => {
    if (!isOpen) return;
    const onPaymentVerified = () => {
      loadFeatureStatus();
    };
    window.addEventListener('studycloud_payment_verified', onPaymentVerified);
    return () => window.removeEventListener('studycloud_payment_verified', onPaymentVerified);
  }, [isOpen, loadFeatureStatus]);

  if (!isOpen) return null;

  if (activePayment) {
    return (
      <div className="fixed inset-0 z-[120] bg-[#0b0f19]/95 overflow-y-auto">
        <StudyCloudPaymentView
          target={activePayment.target}
          paymentConfig={data?.paymentConfig || DEFAULT_PAYMENT_GATEWAY_CONFIG}
          onBack={() => setActivePayment(null)}
          onSuccess={() => {
            setActivePayment(null);
            loadFeatureStatus();
          }}
          onFallbackManual={() => {
            const mp = activePayment.manualPlan;
            setActivePayment(null);
            setManualFallback(mp);
          }}
        />
      </div>
    );
  }

  if (manualFallback) {
    return (
      <div className="fixed inset-0 z-[120] bg-[#0b0f19]/95 overflow-y-auto pb-20">
        <SubscriptionFormView
          plan={manualFallback}
          onBack={() => setManualFallback(null)}
          onSuccess={() => {
            setManualFallback(null);
            loadFeatureStatus();
          }}
        />
      </div>
    );
  }

  const plans: AppSubscriptionPlanRecord[] = Array.isArray(data?.plans) ? data!.plans : [];
  const appMeta = data?.app || {
    app_key: appKey,
    name: appKey,
    description: '',
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        style={PRICING_CARD_PAGE_BG_STYLE}
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-[28px] border border-[#FF6D29]/30 shadow-2xl text-white p-5 sm:p-7 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#FFB085]">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Option Premium</span>
              <span aria-hidden="true">·</span>
              <span>{appMeta.name}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              {data?.feature?.name || featureTitle || 'Débloquer cette fonctionnalité'}
            </h2>
            <p className="text-xs sm:text-sm text-[#D6CFCB] max-w-2xl">
              {data?.feature?.description ||
                data?.feature?.reason ||
                'Choisissez une offre ci-dessous pour débloquer instantanément cette option sans perdre votre travail en cours.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] text-white border border-white/15 cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading && !data ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-[#D6CFCB]">
            <Loader2 className="w-7 h-7 animate-spin text-[#FF6D29]" />
            <span className="text-xs font-semibold">Chargement des offres disponibles...</span>
          </div>
        ) : error ? (
          <div className="p-4 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 font-semibold">
            {error}
          </div>
        ) : plans.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#121012]/85 border border-white/12 text-center space-y-2">
            <p className="text-sm font-bold text-white">Aucune carte configurée pour cette option</p>
            <p className="text-xs text-[#BABABA]">
              L&apos;administrateur n&apos;a pas encore publié de formule associée à cette fonctionnalité.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
            {plans.map((plan) => (
              <AppPaymentCard
                key={plan.id}
                app={appMeta}
                plan={plan}
                paymentConfig={data?.paymentConfig || DEFAULT_PAYMENT_GATEWAY_CONFIG}
                onSelectPaystack={(target, manualPlan) =>
                  setActivePayment({ target, manualPlan })
                }
                onSelectManual={(manualPlan) => setManualFallback(manualPlan)}
              />
            ))}
          </div>
        )}

        <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-3 text-[11px] text-[#BABABA]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FF8D52]" />
            <span>Paiement sécurisé Paystack · Activation immédiate après validation serveur</span>
          </span>
        </div>
      </div>
    </div>
  );
};
