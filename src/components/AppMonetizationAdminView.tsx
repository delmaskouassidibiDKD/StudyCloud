import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  CreditCard,
  Edit3,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Trash2,
  Unlock,
  User,
  X,
} from 'lucide-react';
import {
  adminCreateAppPlan,
  adminDeleteAppFeature,
  adminDeleteAppPlan,
  adminGetMonetizedAppDetail,
  adminGetMonetizedApps,
  adminRegisterMonetizedApp,
  adminUpdateAppPlan,
  adminUpdateMonetizedApp,
  adminUpsertAppFeature,
  AdminMonetizedAppRecord,
  AppBillingScope,
  AppSubscriptionPlanRecord,
  checkMonetizationAdminAuth,
  FeatureAccessMode,
  PlanTargetScope,
} from '../services/paystackBillingApi';
import { AppPaymentCard, PRICING_CARD_PAGE_BG_STYLE } from './AppPaymentCard';

interface AppMonetizationAdminViewProps {
  onBack: () => void;
}

type CatalogFilter = 'all' | 'paid' | 'free' | 'addons';
type AppHouseTab = 'cards' | 'settings' | 'features';

interface PlanDraft {
  id?: string;
  name: string;
  badge: string;
  description: string;
  price: string;
  primary_currency: 'XOF' | 'USD' | 'EUR';
  pricing_model: 'one_time' | 'subscription';
  allow_auto: boolean;
  duration_days: string;
  target_scope: PlanTargetScope;
  included_feature_keys: string[];
  features_lines: string;
  is_active: boolean;
}

const EMPTY_PLAN_DRAFT: PlanDraft = {
  name: '',
  badge: '',
  description: '',
  price: '5000',
  primary_currency: 'XOF',
  pricing_model: 'subscription',
  allow_auto: true,
  duration_days: '30',
  target_scope: 'app_full',
  included_feature_keys: [],
  features_lines: 'Accès complet à toutes les fonctionnalités\nSupport prioritaire StudyCloud',
  is_active: true,
};

function parseFeaturesToLines(raw: unknown): string {
  let arr: any[] = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {}
  }
  return arr
    .map((item) => (typeof item === 'string' ? item : String(item?.text || '')))
    .filter(Boolean)
    .join('\n');
}

function parseIncludedKeys(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((k) => String(k).trim()).filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((k) => String(k).trim()).filter(Boolean);
    } catch {}
  }
  return [];
}

function planToDraft(plan: AppSubscriptionPlanRecord): PlanDraft {
  const isOneTime =
    plan.pricing_model === 'one_time' ||
    plan.billing_mode === 'infinite' ||
    Number(plan.is_infinite) === 1;
  return {
    id: plan.id,
    name: plan.name || '',
    badge: plan.badge || '',
    description: plan.description || '',
    price: String(plan.price ?? 0),
    primary_currency: (['XOF', 'USD', 'EUR'].includes(String(plan.primary_currency || 'XOF').toUpperCase())
      ? String(plan.primary_currency || 'XOF').toUpperCase()
      : 'XOF') as 'XOF' | 'USD' | 'EUR',
    pricing_model: isOneTime ? 'one_time' : 'subscription',
    allow_auto: !isOneTime && (plan.billing_mode === 'auto' || Number(plan.allow_auto) === 1),
    duration_days: String(plan.duration_days || 30),
    target_scope: plan.target_scope === 'feature_pack' ? 'feature_pack' : 'app_full',
    included_feature_keys: parseIncludedKeys(plan.included_feature_keys),
    features_lines: parseFeaturesToLines(plan.features),
    is_active: Number(plan.is_active ?? 1) !== 0,
  };
}

export const AppMonetizationAdminView: React.FC<AppMonetizationAdminViewProps> = ({ onBack }) => {
  // Clé admin optionnelle gardée uniquement en mémoire React (jamais dans localStorage)
  const [adminKeyMemory, setAdminKeyMemory] = useState<string>('');
  const [adminKeyInput, setAdminKeyInput] = useState<string>('');
  const [authState, setAuthState] = useState<'checking' | 'authorized' | 'locked'>('checking');
  const [authError, setAuthError] = useState<string | null>(null);

  // Catalogue
  const [apps, setApps] = useState<AdminMonetizedAppRecord[]>([]);
  const [loadingApps, setLoadingApps] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>('all');
  const [showAddAppModal, setShowAddAppModal] = useState<boolean>(false);
  const [newAppForm, setNewAppForm] = useState({
    name: '',
    app_key: '',
    icon: 'IA',
    category: 'ia',
    billing_scope: 'user' as AppBillingScope,
    description: '',
  });

  // Vue "Maison" d'une application sélectionnée
  const [selectedAppKey, setSelectedAppKey] = useState<string | null>(null);
  const [selectedAppDetail, setSelectedAppDetail] = useState<AdminMonetizedAppRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [houseTab, setHouseTab] = useState<AppHouseTab>('cards');

  // Formulaire Réglages de l'application
  const [settingsDraft, setSettingsDraft] = useState({
    name: '',
    description: '',
    is_paid: false,
    billing_scope: 'user' as AppBillingScope,
    trial_days: '0',
    grace_period_days: '5',
    is_active: true,
  });

  // Éditeur de carte
  const [showPlanEditor, setShowPlanEditor] = useState<boolean>(false);
  const [planDraft, setPlanDraft] = useState<PlanDraft>(EMPTY_PLAN_DRAFT);

  // Formulaire nouvelle fonctionnalité interne
  const [newFeatureForm, setNewFeatureForm] = useState({
    name: '',
    feature_key: '',
    description: '',
    access_mode: 'paid_addon' as FeatureAccessMode,
  });

  // États de sauvegarde & retours utilisateur
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadCatalog = useCallback(
    async (sync = false, keyOverride?: string) => {
      setLoadingApps(true);
      try {
        const list = await adminGetMonetizedApps({
          sync,
          adminKey: keyOverride ?? adminKeyMemory,
        });
        setApps(list);
      } catch (err: any) {
        showToast('error', err?.message || 'Erreur lors du chargement du catalogue.');
      } finally {
        setLoadingApps(false);
      }
    },
    [adminKeyMemory, showToast]
  );

  const loadAppDetail = useCallback(
    async (appKey: string) => {
      setLoadingDetail(true);
      try {
        const detail = await adminGetMonetizedAppDetail(appKey, adminKeyMemory);
        setSelectedAppDetail(detail);
        setSettingsDraft({
          name: detail.name || '',
          description: detail.description || '',
          is_paid: Number(detail.is_paid) === 1,
          billing_scope: detail.billing_scope === 'organization' ? 'organization' : 'user',
          trial_days: String(detail.trial_days ?? 0),
          grace_period_days: String(detail.grace_period_days ?? 5),
          is_active: Number(detail.is_active ?? 1) !== 0,
        });
      } catch (err: any) {
        showToast('error', err?.message || "Impossible d'ouvrir cette application.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [adminKeyMemory, showToast]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await checkMonetizationAdminAuth(adminKeyMemory);
      if (!active) return;
      if (res.authorized) {
        setAuthState('authorized');
        setAuthError(null);
        await loadCatalog(true);
      } else {
        setAuthState('locked');
      }
    })();
    return () => {
      active = false;
    };
  }, [adminKeyMemory, loadCatalog]);

  const handleUnlockWithAdminKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = adminKeyInput.trim();
    if (!trimmed) return;
    setAuthError(null);
    setAuthState('checking');
    const res = await checkMonetizationAdminAuth(trimmed);
    if (res.authorized) {
      setAdminKeyMemory(trimmed);
      setAdminKeyInput('');
      setAuthState('authorized');
      await loadCatalog(true, trimmed);
    } else {
      setAuthState('locked');
      setAuthError(res.error || 'Clé administrateur invalide.');
    }
  };

  const openAppHouse = (appKey: string) => {
    setSelectedAppKey(appKey);
    setHouseTab('cards');
    setShowPlanEditor(false);
    loadAppDetail(appKey);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAppKey) return;
    setSaving(true);
    try {
      await adminUpdateMonetizedApp(
        selectedAppKey,
        {
          name: settingsDraft.name.trim(),
          description: settingsDraft.description.trim(),
          is_paid: settingsDraft.is_paid ? 1 : 0,
          billing_scope: settingsDraft.billing_scope,
          trial_days: Math.max(0, Number(settingsDraft.trial_days) || 0),
          grace_period_days: Math.max(0, Number(settingsDraft.grace_period_days) || 0),
          is_active: settingsDraft.is_active ? 1 : 0,
        },
        adminKeyMemory
      );
      await Promise.all([loadAppDetail(selectedAppKey), loadCatalog(false)]);
      showToast('success', "Réglages de monétisation enregistrés et appliqués immédiatement.");
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de sauvegarder les réglages.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickTogglePaid = async (app: AdminMonetizedAppRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextPaid = Number(app.is_paid) === 1 ? 0 : 1;
    try {
      await adminUpdateMonetizedApp(app.app_key, { is_paid: nextPaid }, adminKeyMemory);
      await loadCatalog(false);
      showToast(
        'success',
        nextPaid === 1
          ? `${app.name} est désormais protégée par paiement.`
          : `${app.name} est repassée en accès gratuit.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Erreur lors du changement de statut.');
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAppKey) return;
    const parsedPrice = Number(planDraft.price);
    if (!planDraft.name.trim() || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      showToast('error', 'Veuillez saisir un nom de carte et un prix valide.');
      return;
    }

    const isOneTime = planDraft.pricing_model === 'one_time';
    const durationDays = isOneTime ? 0 : Math.max(1, Number(planDraft.duration_days) || 30);
    const features = planDraft.features_lines
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text) => ({ text, enabled: true }));

    const payload = {
      name: planDraft.name.trim(),
      badge: planDraft.badge.trim(),
      description: planDraft.description.trim(),
      price: parsedPrice,
      primary_currency: planDraft.primary_currency,
      currencies_enabled: ['XOF', 'USD', 'EUR'],
      pricing_model: planDraft.pricing_model,
      billing_mode: (isOneTime ? 'infinite' : planDraft.allow_auto ? 'auto' : 'manual') as
        | 'auto'
        | 'manual'
        | 'infinite',
      allow_auto: !isOneTime && planDraft.allow_auto,
      allow_manual: !isOneTime,
      is_infinite: isOneTime,
      duration_days: durationDays,
      target_scope: planDraft.target_scope,
      included_feature_keys: planDraft.included_feature_keys,
      features,
      is_active: planDraft.is_active,
    };

    setSaving(true);
    try {
      if (planDraft.id) {
        await adminUpdateAppPlan(selectedAppKey, planDraft.id, payload, adminKeyMemory);
        showToast('success', 'Carte de paiement mise à jour.');
      } else {
        await adminCreateAppPlan(selectedAppKey, payload, adminKeyMemory);
        showToast('success', 'Nouvelle carte de paiement créée et publiée.');
      }
      setShowPlanEditor(false);
      setPlanDraft(EMPTY_PLAN_DRAFT);
      await Promise.all([loadAppDetail(selectedAppKey), loadCatalog(false)]);
    } catch (err: any) {
      showToast('error', err?.message || "Impossible d'enregistrer cette carte.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    if (!selectedAppKey) return;
    setSaving(true);
    try {
      await adminDeleteAppPlan(selectedAppKey, planId, adminKeyMemory);
      await Promise.all([loadAppDetail(selectedAppKey), loadCatalog(false)]);
      showToast('success', 'Carte supprimée.');
    } catch (err: any) {
      showToast('error', err?.message || 'Erreur lors de la suppression.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePlanActive = async (plan: AppSubscriptionPlanRecord) => {
    if (!selectedAppKey) return;
    const nextActive = Number(plan.is_active) === 0 ? 1 : 0;
    try {
      await adminUpdateAppPlan(selectedAppKey, plan.id, { is_active: nextActive }, adminKeyMemory);
      await Promise.all([loadAppDetail(selectedAppKey), loadCatalog(false)]);
      showToast('success', nextActive === 1 ? 'Carte activée.' : 'Carte masquée.');
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de modifier la visibilité.');
    }
  };

  const handleAddFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAppKey || !newFeatureForm.name.trim()) return;
    setSaving(true);
    try {
      await adminUpsertAppFeature(
        selectedAppKey,
        {
          name: newFeatureForm.name.trim(),
          feature_key: newFeatureForm.feature_key.trim() || undefined,
          description: newFeatureForm.description.trim(),
          access_mode: newFeatureForm.access_mode,
          is_active: true,
        },
        adminKeyMemory
      );
      setNewFeatureForm({ name: '', feature_key: '', description: '', access_mode: 'paid_addon' });
      await Promise.all([loadAppDetail(selectedAppKey), loadCatalog(false)]);
      showToast('success', 'Fonctionnalité enregistrée.');
    } catch (err: any) {
      showToast('error', err?.message || "Impossible d'enregistrer cette fonctionnalité.");
    } finally {
      setSaving(false);
    }
  };

  const handleChangeFeatureMode = async (
    featureKey: string,
    name: string,
    description: string,
    accessMode: FeatureAccessMode
  ) => {
    if (!selectedAppKey) return;
    try {
      await adminUpsertAppFeature(
        selectedAppKey,
        { feature_key: featureKey, name, description, access_mode: accessMode, is_active: true },
        adminKeyMemory
      );
      await Promise.all([loadAppDetail(selectedAppKey), loadCatalog(false)]);
      showToast('success', `Accès de « ${name} » mis à jour.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Erreur de mise à jour.');
    }
  };

  const handleDeleteFeature = async (featureKey: string) => {
    if (!selectedAppKey) return;
    try {
      await adminDeleteAppFeature(selectedAppKey, featureKey, adminKeyMemory);
      await Promise.all([loadAppDetail(selectedAppKey), loadCatalog(false)]);
      showToast('success', 'Fonctionnalité supprimée.');
    } catch (err: any) {
      showToast('error', err?.message || 'Erreur lors de la suppression.');
    }
  };

  const handleRegisterNewApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAppForm.name.trim()) return;
    setSaving(true);
    try {
      const created = await adminRegisterMonetizedApp(
        {
          app_key: newAppForm.app_key.trim() || newAppForm.name.trim(),
          name: newAppForm.name.trim(),
          icon: newAppForm.icon.trim() || 'IA',
          category: newAppForm.category,
          billing_scope: newAppForm.billing_scope,
          description: newAppForm.description.trim(),
          is_paid: false,
        },
        adminKeyMemory
      );
      setShowAddAppModal(false);
      setNewAppForm({ name: '', app_key: '', icon: 'IA', category: 'ia', billing_scope: 'user', description: '' });
      await loadCatalog(false);
      showToast('success', `${created.name} ajoutée dans Monétisation Applications.`);
      openAppHouse(created.app_key);
    } catch (err: any) {
      showToast('error', err?.message || "Impossible d'ajouter l'application.");
    } finally {
      setSaving(false);
    }
  };

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return apps.filter((app) => {
      if (catalogFilter === 'paid' && Number(app.is_paid) !== 1) return false;
      if (catalogFilter === 'free' && Number(app.is_paid) === 1) return false;
      if (catalogFilter === 'addons' && (app.stats?.paidFeaturesCount || 0) === 0) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.app_key.toLowerCase().includes(q) ||
        String(app.description || '').toLowerCase().includes(q)
      );
    });
  }, [apps, catalogFilter, searchQuery]);

  const globalKpis = useMemo(() => {
    const totalApps = apps.length;
    const paidApps = apps.filter((a) => Number(a.is_paid) === 1).length;
    const totalActivePlans = apps.reduce((sum, a) => sum + (a.stats?.activePlansCount || 0), 0);
    const totalRevenue = apps.reduce((sum, a) => sum + (a.stats?.totalRevenueFcfa || 0), 0);
    return { totalApps, paidApps, totalActivePlans, totalRevenue };
  }, [apps]);

  // Aperçu en direct pour le créateur de carte
  const livePreviewPlan: AppSubscriptionPlanRecord = useMemo(() => {
    const isOneTime = planDraft.pricing_model === 'one_time';
    return {
      id: planDraft.id || 'preview',
      app_key: selectedAppKey || 'app',
      name: planDraft.name.trim() || 'Nom de votre carte',
      badge: planDraft.badge.trim(),
      description: planDraft.description.trim() || 'Description concise de cette formule.',
      price: Math.max(0, Number(planDraft.price) || 0),
      primary_currency: planDraft.primary_currency,
      currencies_enabled: ['XOF', 'USD', 'EUR'],
      currency_conversions: {},
      pricing_model: planDraft.pricing_model,
      billing_mode: isOneTime ? 'infinite' : planDraft.allow_auto ? 'auto' : 'manual',
      duration_days: isOneTime ? 0 : Math.max(1, Number(planDraft.duration_days) || 30),
      is_auto_billing: !isOneTime && planDraft.allow_auto ? 1 : 0,
      allow_auto: !isOneTime && planDraft.allow_auto ? 1 : 0,
      allow_manual: isOneTime ? 0 : 1,
      is_infinite: isOneTime ? 1 : 0,
      target_scope: planDraft.target_scope,
      included_feature_keys: planDraft.included_feature_keys,
      features: planDraft.features_lines
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((text) => ({ text, enabled: true })),
      is_active: 1,
    };
  }, [planDraft, selectedAppKey]);

  // =========================================================================
  // ÉCRAN D'AUTHENTIFICATION ADMIN (SI NON SUPER-ADMIN)
  // =========================================================================
  if (authState === 'checking') {
    return (
      <div className="w-full min-h-screen bg-slate-50 dark:bg-[#0F172A] flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-slate-300">
        <Loader2 className="w-7 h-7 animate-spin text-[#FF6D29]" />
        <p className="text-xs font-semibold">Vérification des droits administrateur...</p>
      </div>
    );
  }

  if (authState === 'locked') {
    return (
      <div className="w-full min-h-screen bg-slate-50 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Retour</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="w-10 h-10 rounded-xl bg-[#FF6D29]/12 text-[#FF6D29] flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-bold tracking-tight">Accès Monétisation Applications</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Cet espace est réservé à l&apos;administrateur StudyCloud. Saisissez votre clé d&apos;administration serveur pour continuer.
            </p>
          </div>

          <form onSubmit={handleUnlockWithAdminKey} className="space-y-3">
            <input
              type="password"
              value={adminKeyInput}
              onChange={(e) => setAdminKeyInput(e.target.value)}
              placeholder="Clé administrateur (ADMIN_API_SECRET)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-[#FF6D29]"
            />
            {authError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{authError}</p>
            )}
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-xl bg-[#FF6D29] hover:bg-[#e55d1e] text-white font-semibold text-sm transition cursor-pointer"
            >
              Déverrouiller l&apos;espace
            </button>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VUE « MAISON » D'UNE APPLICATION SÉLECTIONNÉE
  // =========================================================================
  if (selectedAppKey) {
    const app = selectedAppDetail || apps.find((a) => a.app_key === selectedAppKey) || null;
    const plans = app?.plans || [];
    const features = app?.features || [];

    return (
      <div className="w-full min-h-screen bg-slate-50 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 pb-24">
        {/* Barre supérieure avec fil d'Ariane */}
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-10 py-3.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedAppKey(null);
                  setSelectedAppDetail(null);
                  setShowPlanEditor(false);
                }}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                aria-label="Retour au catalogue"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>Monétisation Applications</span>
                  <span>/</span>
                  <span className="truncate font-semibold text-slate-900 dark:text-white">
                    {app?.name || selectedAppKey}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <span className={Number(app?.is_paid) === 1 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                    {Number(app?.is_paid) === 1 ? 'Application payante' : 'Accès gratuit'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {app?.billing_scope === 'organization'
                      ? 'Créateur paie pour l’équipe'
                      : 'Facturation individuelle'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {plans.length} carte{plans.length > 1 ? 's' : ''}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {houseTab === 'cards' && !showPlanEditor && (
                <button
                  type="button"
                  onClick={() => {
                    setPlanDraft(EMPTY_PLAN_DRAFT);
                    setShowPlanEditor(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6D29] hover:bg-[#e55d1e] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Créer une carte</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 space-y-6">
          {feedback && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
              }`}
            >
              <span>{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Navigation interne par onglets segmentés */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setHouseTab('cards')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                houseTab === 'cards'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Cartes de paiement ({plans.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setHouseTab('settings');
                setShowPlanEditor(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                houseTab === 'settings'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Accès, Essai & Équipe</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setHouseTab('features');
                setShowPlanEditor(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                houseTab === 'features'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Fonctionnalités payantes ({features.length})</span>
            </button>
          </div>

          {loadingDetail && !selectedAppDetail ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-[#FF6D29]" />
              <span className="text-xs font-semibold">Chargement de l&apos;application...</span>
            </div>
          ) : houseTab === 'cards' ? (
            showPlanEditor ? (
              /* ÉDITEUR DE CARTE + APERÇU EN DIRECT IDENTIQUE AU MENU ABONNEMENTS */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleSavePlan}
                  className="lg:col-span-7 bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 sm:p-6 space-y-5"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
                    <h2 className="text-base font-bold">
                      {planDraft.id ? 'Modifier la carte de paiement' : 'Créer une carte de paiement'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowPlanEditor(false)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Nom de l&apos;offre *
                      </span>
                      <input
                        type="text"
                        required
                        value={planDraft.name}
                        onChange={(e) => setPlanDraft((d) => ({ ...d, name: e.target.value }))}
                        placeholder="Ex. Pack Mensuel Pro"
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-[#FF6D29]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Mention mise en avant (optionnel)
                      </span>
                      <input
                        type="text"
                        value={planDraft.badge}
                        onChange={(e) => setPlanDraft((d) => ({ ...d, badge: e.target.value }))}
                        placeholder="Ex. Populaire"
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-[#FF6D29]"
                      />
                    </label>
                  </div>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Description courte
                    </span>
                    <input
                      type="text"
                      value={planDraft.description}
                      onChange={(e) => setPlanDraft((d) => ({ ...d, description: e.target.value }))}
                      placeholder="Ex. Pour les équipes et professionnels qui souhaitent tout débloquer"
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-[#FF6D29]"
                    />
                  </label>

                  {/* Type de facturation : Abonnement vs Paiement fixe unique */}
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                      Modèle de facturation
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPlanDraft((d) => ({ ...d, pricing_model: 'subscription' }))}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          planDraft.pricing_model === 'subscription'
                            ? 'border-[#FF6D29] bg-[#FF6D29]/8 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">Abonnement périodique</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Mensuel, trimestriel ou annuel
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlanDraft((d) => ({ ...d, pricing_model: 'one_time', allow_auto: false }))}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          planDraft.pricing_model === 'one_time'
                            ? 'border-[#FF6D29] bg-[#FF6D29]/8 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">Paiement fixe unique</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Payé 1 seule fois, accès à vie
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Prix, Devise & Durée */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Prix *
                      </span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        required
                        value={planDraft.price}
                        onChange={(e) => setPlanDraft((d) => ({ ...d, price: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums focus:outline-none focus:border-[#FF6D29]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Devise principale
                      </span>
                      <select
                        value={planDraft.primary_currency}
                        onChange={(e) =>
                          setPlanDraft((d) => ({
                            ...d,
                            primary_currency: e.target.value as 'XOF' | 'USD' | 'EUR',
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-[#FF6D29]"
                      >
                        <option value="XOF">FCFA (XOF)</option>
                        <option value="EUR">Euro (€)</option>
                        <option value="USD">Dollar ($)</option>
                      </select>
                    </label>
                    {planDraft.pricing_model === 'subscription' && (
                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Durée (jours)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={planDraft.duration_days}
                          onChange={(e) => setPlanDraft((d) => ({ ...d, duration_days: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums focus:outline-none focus:border-[#FF6D29]"
                        />
                      </label>
                    )}
                  </div>

                  {planDraft.pricing_model === 'subscription' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {[
                        { label: '30j (Mensuel)', days: '30' },
                        { label: '90j (Trimestriel)', days: '90' },
                        { label: '365j (Annuel)', days: '365' },
                      ].map((preset) => (
                        <button
                          key={preset.days}
                          type="button"
                          onClick={() => setPlanDraft((d) => ({ ...d, duration_days: preset.days }))}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            planDraft.duration_days === preset.days
                              ? 'border-[#FF6D29] text-[#FF6D29] bg-[#FF6D29]/10'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                      <label className="ml-auto inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={planDraft.allow_auto}
                          onChange={(e) => setPlanDraft((d) => ({ ...d, allow_auto: e.target.checked }))}
                          className="rounded accent-[#FF6D29]"
                        />
                        <span>Autoriser le renouvellement automatique Paystack</span>
                      </label>
                    </div>
                  )}

                  {/* Portée de déblocage : Application complète vs Option/Fonctionnalité */}
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                      Ce que cette carte débloque
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPlanDraft((d) => ({ ...d, target_scope: 'app_full' }))}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          planDraft.target_scope === 'app_full'
                            ? 'border-[#FF6D29] bg-[#FF6D29]/8 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">Accès complet à l&apos;application</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Ouvre l&apos;application (+ options cochées ci-dessous)
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlanDraft((d) => ({ ...d, target_scope: 'feature_pack' }))}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          planDraft.target_scope === 'feature_pack'
                            ? 'border-[#FF6D29] bg-[#FF6D29]/8 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">Option / Fonctionnalité interne</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Débloque uniquement les options sélectionnées
                        </div>
                      </button>
                    </div>

                    {features.length > 0 && (
                      <div className="pt-2 space-y-1.5">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Fonctionnalités internes débloquées par cette carte :
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {features.map((feat) => {
                            const checked = planDraft.included_feature_keys.includes(feat.feature_key);
                            return (
                              <label
                                key={feat.feature_key}
                                className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer ${
                                  checked
                                    ? 'border-[#FF6D29] bg-[#FF6D29]/8'
                                    : 'border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setPlanDraft((d) => ({
                                      ...d,
                                      included_feature_keys: e.target.checked
                                        ? [...d.included_feature_keys, feat.feature_key]
                                        : d.included_feature_keys.filter((k) => k !== feat.feature_key),
                                    }));
                                  }}
                                  className="mt-0.5 accent-[#FF6D29]"
                                />
                                <span className="font-medium leading-snug">{feat.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Liste des avantages affichés sur la carte */}
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Avantages affichés sur la carte (1 par ligne)
                    </span>
                    <textarea
                      rows={4}
                      value={planDraft.features_lines}
                      onChange={(e) => setPlanDraft((d) => ({ ...d, features_lines: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:border-[#FF6D29]"
                    />
                  </label>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setShowPlanEditor(false)}
                      className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#FF6D29] hover:bg-[#e55d1e] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                    >
                      {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{planDraft.id ? 'Enregistrer les modifications' : 'Publier la carte'}</span>
                    </button>
                  </div>
                </form>

                {/* APERÇU EN DIRECT IDENTIQUE AU MENU ABONNEMENTS */}
                <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-3">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Aperçu en direct (rendu identique dans Abonnements et à l&apos;entrée de l&apos;application)
                  </p>
                  <div
                    style={PRICING_CARD_PAGE_BG_STYLE}
                    className="rounded-3xl p-5 border border-white/10"
                  >
                    <AppPaymentCard
                      app={{
                        app_key: app?.app_key || selectedAppKey,
                        name: app?.name || selectedAppKey,
                        description: app?.description || '',
                      }}
                      plan={livePreviewPlan}
                      previewMode={true}
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* LISTE DES CARTES EXISTANTES */
              <div className="space-y-4">
                {plans.length === 0 ? (
                  <div className="bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl p-10 text-center space-y-3">
                    <CreditCard className="w-8 h-8 text-[#FF6D29] mx-auto" />
                    <h3 className="text-base font-bold">Aucune carte de paiement configurée</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Créez une ou plusieurs cartes (paiement fixe à vie, abonnement mensuel/annuel ou option interne) pour définir les tarifs de {app?.name}.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setPlanDraft(EMPTY_PLAN_DRAFT);
                        setShowPlanEditor(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6D29] hover:bg-[#e55d1e] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Créer la première carte</span>
                    </button>
                  </div>
                ) : (
                  <div
                    style={PRICING_CARD_PAGE_BG_STYLE}
                    className="rounded-3xl p-5 sm:p-6 border border-white/10"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-stretch">
                      {plans.map((plan) => (
                        <div key={plan.id} className="flex flex-col gap-2.5">
                          <div className={Number(plan.is_active) === 0 ? 'opacity-55' : ''}>
                            <AppPaymentCard
                              app={{
                                app_key: app?.app_key || selectedAppKey,
                                name: app?.name || selectedAppKey,
                                description: app?.description || '',
                              }}
                              plan={plan}
                              previewMode={true}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/45 border border-white/12 text-xs text-white">
                            <span className="text-[11px] text-[#D6CFCB]">
                              {Number(plan.is_active) === 0 ? 'Masquée' : 'Active'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleTogglePlanActive(plan)}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold cursor-pointer"
                              >
                                {Number(plan.is_active) === 0 ? 'Activer' : 'Masquer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPlanDraft(planToDraft(plan));
                                  setShowPlanEditor(true);
                                }}
                                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                                title="Modifier"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePlan(plan.id)}
                                className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                                title="Supprimer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          ) : houseTab === 'settings' ? (
            /* ONGLET RÉGLAGES D'ACCÈS, ESSAI GRATUIT & PORTÉE ÉQUIPE */
            <form
              onSubmit={handleSaveSettings}
              className="max-w-3xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-6"
            >
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-700">
                <div>
                  <h2 className="text-base font-bold">Statut d&apos;accès de l&apos;application</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Si activé, le serveur bloque tout accès non réglé et affiche vos cartes de paiement. À l&apos;expiration, toutes les données utilisateur sont conservées.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsDraft((s) => ({ ...s, is_paid: !s.is_paid }))}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-semibold text-xs transition cursor-pointer shrink-0 ${
                    settingsDraft.is_paid
                      ? 'bg-[#FF6D29] text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  {settingsDraft.is_paid ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  <span>{settingsDraft.is_paid ? 'Payante (Paywall actif)' : 'Gratuite (Accès libre)'}</span>
                </button>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Portée de facturation (Qui paie l&apos;accès ?)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSettingsDraft((s) => ({ ...s, billing_scope: 'user' }))}
                    className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-start gap-3 ${
                      settingsDraft.billing_scope === 'user'
                        ? 'border-[#FF6D29] bg-[#FF6D29]/8'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <User className="w-4 h-4 text-[#FF6D29] mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Facturation individuelle</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Chaque compte utilisateur souscrit son propre accès.
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsDraft((s) => ({ ...s, billing_scope: 'organization' }))}
                    className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-start gap-3 ${
                      settingsDraft.billing_scope === 'organization'
                        ? 'border-[#FF6D29] bg-[#FF6D29]/8'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Building2 className="w-4 h-4 text-[#FF6D29] mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Créateur / Entreprise paie pour l&apos;équipe</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Les collaborateurs héritent automatiquement de la licence du créateur (ex. Axio).
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Essai gratuit avant blocage (jours, 0 = désactivé)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={settingsDraft.trial_days}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, trial_days: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums focus:outline-none focus:border-[#FF6D29]"
                  />
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Période de grâce après expiration (jours)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={settingsDraft.grace_period_days}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, grace_period_days: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums focus:outline-none focus:border-[#FF6D29]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nom affiché dans Abonnements
                  </span>
                  <input
                    type="text"
                    value={settingsDraft.name}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-[#FF6D29]"
                  />
                </label>
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Description affichée sur le paywall
                  </span>
                  <textarea
                    rows={3}
                    value={settingsDraft.description}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, description: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:border-[#FF6D29]"
                  />
                </label>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FF6D29] hover:bg-[#e55d1e] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Enregistrer les réglages</span>
                </button>
              </div>
            </form>
          ) : (
            /* ONGLET FONCTIONNALITÉS INTERNES MONÉTISABLES */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl divide-y divide-slate-200 dark:divide-slate-700">
                <div className="p-4 sm:p-5">
                  <h2 className="text-sm font-bold">Fonctionnalités & Options internes</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Choisissez pour chaque module s&apos;il est gratuit, inclus dans l&apos;abonnement global ou vendu via une carte d&apos;option dédiée.
                  </p>
                </div>
                {features.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Aucune fonctionnalité interne déclarée pour cette application.
                  </div>
                ) : (
                  features.map((feat) => (
                    <div
                      key={feat.feature_key}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{feat.name}</div>
                        {feat.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {feat.description}
                          </p>
                        )}
                        <div className="text-[11px] font-mono text-slate-400 mt-1">
                          Clé : {feat.feature_key}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={feat.access_mode}
                          onChange={(e) =>
                            handleChangeFeatureMode(
                              feat.feature_key,
                              feat.name,
                              feat.description,
                              e.target.value as FeatureAccessMode
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                        >
                          <option value="free">Gratuite</option>
                          <option value="included_in_app_plan">Incluse dans l&apos;app</option>
                          <option value="paid_addon">Option payante séparée</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleDeleteFeature(feat.feature_key)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={handleAddFeature}
                className="lg:col-span-5 bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4"
              >
                <h3 className="text-sm font-bold">Ajouter une fonctionnalité monétisable</h3>
                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nom de la fonctionnalité *
                  </span>
                  <input
                    type="text"
                    required
                    value={newFeatureForm.name}
                    onChange={(e) => setNewFeatureForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Ex. Export PDF illimité"
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-[#FF6D29]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Description
                  </span>
                  <textarea
                    rows={2}
                    value={newFeatureForm.description}
                    onChange={(e) => setNewFeatureForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="Décrivez brièvement ce que cette option apporte..."
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:border-[#FF6D29]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Mode d&apos;accès
                  </span>
                  <select
                    value={newFeatureForm.access_mode}
                    onChange={(e) =>
                      setNewFeatureForm((f) => ({
                        ...f,
                        access_mode: e.target.value as FeatureAccessMode,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                  >
                    <option value="paid_addon">Option payante séparée</option>
                    <option value="included_in_app_plan">Incluse dans l&apos;abonnement app</option>
                    <option value="free">Gratuite</option>
                  </select>
                </label>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#FF6D29] hover:bg-[#e55d1e] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                >
                  Ajouter cette fonctionnalité
                </button>
              </form>
            </div>
          )}
        </main>
      </div>
    );
  }

  // =========================================================================
  // VUE CATALOGUE PRINCIPAL : « MONÉTISATION APPLICATIONS »
  // =========================================================================
  return (
    <div className="w-full min-h-screen bg-slate-50 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 pb-24">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-10 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
              aria-label="Retour"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
                Monétisation Applications
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Synchronisé avec Applications IA · Cliquez sur une application pour configurer ses cartes Paystack
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadCatalog(true)}
              disabled={loadingApps}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingApps ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Synchroniser</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddAppModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FF6D29] hover:bg-[#e55d1e] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Ajouter une app</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 space-y-6">
        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Bandeau 4 KPIs tabulaires */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Applications synchronisées</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1">{globalKpis.totalApps}</div>
          </div>
          <div className="bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Applications payantes</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#FF6D29]">
              {globalKpis.paidApps}
            </div>
          </div>
          <div className="bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Cartes de paiement actives</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1">{globalKpis.totalActivePlans}</div>
          </div>
          <div className="bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Revenus Paystack vérifiés</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
              {globalKpis.totalRevenue.toLocaleString('fr-FR')} FCFA
            </div>
          </div>
        </section>

        {/* Recherche & filtres segmentés */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher une application..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:border-[#FF6D29]"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'Toutes' },
                { id: 'paid', label: 'Payantes' },
                { id: 'free', label: 'Gratuites' },
                { id: 'addons', label: 'Avec options payantes' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCatalogFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  catalogFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </section>

        {/* Grille des applications (cliquer pour entrer dans sa « maison ») */}
        {loadingApps && apps.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-44 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl p-10 text-center space-y-2">
            <p className="text-sm font-bold">Aucune application ne correspond à ce filtre</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Modifiez votre recherche ou ajoutez une nouvelle application au catalogue.
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredApps.map((app) => {
              const isPaid = Number(app.is_paid) === 1;
              const activePlans = app.stats?.activePlansCount || 0;
              const activeSubs = app.stats?.activeSubscribers || 0;
              const paidFeatures = app.stats?.paidFeaturesCount || 0;

              return (
                <div
                  key={app.app_key}
                  onClick={() => openAppHouse(app.app_key)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') openAppHouse(app.app_key);
                  }}
                  className="group bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 hover:border-[#FF6D29] rounded-2xl p-5 flex flex-col justify-between gap-4 transition cursor-pointer"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 flex items-center justify-center text-xs font-bold shrink-0">
                          {app.icon || app.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold truncate group-hover:text-[#FF6D29] transition">
                            {app.name}
                          </h3>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className={isPaid ? 'text-[#FF6D29] font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                              {isPaid ? 'Payante' : 'Gratuite'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {app.billing_scope === 'organization' ? 'Équipe / Créateur' : 'Individuel'}
                            </span>
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#FF6D29] group-hover:translate-x-0.5 transition shrink-0 mt-1" />
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {app.description || 'Configurez les tarifs, essais gratuits et cartes Paystack de cette application.'}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-1.5 font-mono tabular-nums min-w-0 truncate">
                      <span>{activePlans} carte{activePlans > 1 ? 's' : ''}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeSubs} actif{activeSubs > 1 ? 's' : ''}</span>
                      {paidFeatures > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{paidFeatures} option{paidFeatures > 1 ? 's' : ''}</span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleQuickTogglePaid(app, e)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer shrink-0 ${
                        isPaid
                          ? 'border-[#FF6D29]/40 bg-[#FF6D29]/10 text-[#FF6D29] hover:bg-[#FF6D29]/20'
                          : 'border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-[#FF6D29]'
                      }`}
                    >
                      {isPaid ? 'Passer gratuit' : 'Activer payant'}
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </main>

      {/* Modale d'ajout d'une nouvelle application dans la monétisation */}
      {showAddAppModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAddAppModal(false)}
        >
          <form
            onSubmit={handleRegisterNewApp}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Ajouter une nouvelle application</h2>
              <button
                type="button"
                onClick={() => setShowAddAppModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="space-y-1 block">
              <span className="text-xs font-semibold">Nom de l&apos;application *</span>
              <input
                type="text"
                required
                value={newAppForm.name}
                onChange={(e) => setNewAppForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ex. StudyCompta IA"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-xs font-semibold">Identifiant (slug)</span>
                <input
                  type="text"
                  value={newAppForm.app_key}
                  onChange={(e) => setNewAppForm((f) => ({ ...f, app_key: e.target.value }))}
                  placeholder="studycompta"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-semibold">Portée</span>
                <select
                  value={newAppForm.billing_scope}
                  onChange={(e) =>
                    setNewAppForm((f) => ({ ...f, billing_scope: e.target.value as AppBillingScope }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                >
                  <option value="user">Individuel</option>
                  <option value="organization">Créateur / Équipe</option>
                </select>
              </label>
            </div>
            <label className="space-y-1 block">
              <span className="text-xs font-semibold">Description</span>
              <textarea
                rows={2}
                value={newAppForm.description}
                onChange={(e) => setNewAppForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Courte description affichée sur les cartes d'abonnement..."
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddAppModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#FF6D29] hover:bg-[#e55d1e] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                Créer & Configurer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
