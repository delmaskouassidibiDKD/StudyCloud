import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { SHOP_SPECIALTIES_CATALOG } from './types';
import { StudyCloudAPI } from '../../services/api';

interface JoinCollabFormState {
  shop_name: string;
  owner_email: string;
  owner_name: string;
  secret_code: string;
}

interface ShopOnboardingPortalProps {
  mode: 'choose' | 'create' | 'join';
  onChangeMode: (mode: 'choose' | 'create' | 'join') => void;
  forceCreateShopMode: boolean;
  hasCollabAccess: boolean;
  onExit: () => void;
  onCancelForceCreate: () => void;

  // Shop creation state & handlers
  setupShopName: string;
  onChangeShopName: (val: string) => void;
  setupShopPhone: string;
  onChangeShopPhone: (val: string) => void;
  setupShopWhatsapp: string;
  onChangeShopWhatsapp: (val: string) => void;
  setupShopAvatarUrl: string;
  onClearAvatar: () => void;
  setupAvatarUploading: boolean;
  onSelectAvatarFile: (file: File) => void;
  setupShopCategory: string;
  onChangeShopCategory: (val: string) => void;
  setupShopSpecialties?: string[];
  onChangeShopSpecialties?: (vals: string[]) => void;
  setupCustomCategory: string;
  onChangeCustomCategory: (val: string) => void;
  isSubmittingSetup: boolean;
  onSubmitCreateShop: (e?: React.FormEvent) => void;

  // Collaborator join state & handlers
  joinCollabForm: JoinCollabFormState;
  onChangeJoinCollabForm: (next: JoinCollabFormState) => void;
  joiningCollab: boolean;
  joinCollabError: string;
  joinCollabSuccess: string;
  onClearJoinFeedback: () => void;
  onSubmitJoinCollab: (e: React.FormEvent) => void;
}

const CREATE_STEPS = [
  {
    num: '01',
    title: 'Identité commerciale',
    subtitle: 'Dénomination et visuel de profil',
  },
  {
    num: '02',
    title: "Secteur d'activité",
    subtitle: 'Classification sur StudyMarket',
  },
  {
    num: '03',
    title: 'Coordonnées clients',
    subtitle: 'Téléphone et contact WhatsApp',
  },
  {
    num: '04',
    title: 'Vérification et ouverture',
    subtitle: 'Contrôle final des informations',
  },
] as const;

const JOIN_STEPS = [
  {
    num: '01',
    title: 'Identification de la boutique',
    subtitle: 'Informations du titulaire',
  },
  {
    num: '02',
    title: "Clé d'autorisation",
    subtitle: 'Validation de votre accès',
  },
] as const;

export const ShopOnboardingPortal: React.FC<ShopOnboardingPortalProps> = ({
  mode,
  onChangeMode,
  forceCreateShopMode,
  hasCollabAccess,
  onExit,
  onCancelForceCreate,
  setupShopName,
  onChangeShopName,
  setupShopPhone,
  onChangeShopPhone,
  setupShopWhatsapp,
  onChangeShopWhatsapp,
  setupShopAvatarUrl,
  onClearAvatar,
  setupAvatarUploading,
  onSelectAvatarFile,
  setupShopCategory,
  onChangeShopCategory,
  setupShopSpecialties,
  onChangeShopSpecialties,
  setupCustomCategory,
  onChangeCustomCategory,
  isSubmittingSetup,
  onSubmitCreateShop,
  joinCollabForm,
  onChangeJoinCollabForm,
  joiningCollab,
  joinCollabError,
  joinCollabSuccess,
  onClearJoinFeedback,
  onSubmitJoinCollab,
}) => {
  const effectiveMode: 'choose' | 'create' | 'join' = forceCreateShopMode ? 'create' : mode;
  const [createStep, setCreateStep] = useState<1 | 2 | 3 | 4>(1);
  const [joinStep, setJoinStep] = useState<1 | 2>(1);
  const [stepError, setStepError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return (
      document.documentElement.classList.contains('dark') ||
      localStorage.getItem('unifolder_dark_mode') === 'true'
    );
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    setStepError('');
    try {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    }
  }, [effectiveMode, createStep, joinStep]);

  // Charger en direct les spécialités officielles depuis Cloudflare D1
  const [liveSpecialties, setLiveSpecialties] = useState<
    { id: string; label: string; shortLabel: string; description?: string }[]
  >(SHOP_SPECIALTIES_CATALOG);
  const [specialtySearch, setSpecialtySearch] = useState('');

  useEffect(() => {
    let active = true;
    StudyCloudAPI.getShopSpecialties()
      .then((res) => {
        if (!active || !res?.success || !Array.isArray(res.specialties) || res.specialties.length === 0) return;
        setLiveSpecialties(
          res.specialties.map((s) => ({
            id: String(s.id || s.slug),
            label: String(s.name || s.short_label || ''),
            shortLabel: String(s.short_label || s.name || ''),
            description: s.description || '',
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const selectedSpecialties = useMemo<string[]>(() => {
    if (Array.isArray(setupShopSpecialties)) return setupShopSpecialties;
    if (setupShopCategory && setupShopCategory !== 'Autre') return [setupShopCategory];
    if (setupShopCategory === 'Autre' && setupCustomCategory.trim()) return [setupCustomCategory.trim()];
    return [];
  }, [setupShopSpecialties, setupShopCategory, setupCustomCategory]);

  const updateSelectedSpecialties = (nextList: string[]) => {
    const clean = Array.from(new Set(nextList.map((s) => s.trim()).filter(Boolean))).slice(0, 5);
    if (onChangeShopSpecialties) {
      onChangeShopSpecialties(clean);
    }
    onChangeShopCategory(clean[0] || '');
    if (stepError) setStepError('');
  };

  const toggleSpecialty = (label: string) => {
    const exists = selectedSpecialties.some((s) => s.toLowerCase() === label.toLowerCase());
    if (exists) {
      updateSelectedSpecialties(selectedSpecialties.filter((s) => s.toLowerCase() !== label.toLowerCase()));
      return;
    }
    if (selectedSpecialties.length >= 5) {
      setStepError('Vous pouvez associer au maximum 5 spécialités à votre boutique.');
      return;
    }
    updateSelectedSpecialties([...selectedSpecialties, label]);
  };

  const handleAddCustomSpecialty = () => {
    const val = setupCustomCategory.trim();
    if (val.length < 2) return;
    if (selectedSpecialties.length >= 5) {
      setStepError('Maximum 5 spécialités atteint. Retirez-en une pour en ajouter une autre.');
      return;
    }
    updateSelectedSpecialties([...selectedSpecialties, val]);
    onChangeCustomCategory('');
  };

  const filteredSpecialtiesList = useMemo(() => {
    const q = specialtySearch
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!q) return liveSpecialties;
    return liveSpecialties.filter((sp) => {
      const hay = `${sp.label} ${sp.shortLabel} ${sp.description || ''}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return hay.includes(q);
    });
  }, [liveSpecialties, specialtySearch]);

  const resolvedCategory = selectedSpecialties[0] || '';

  const validateCreateStep = (step: 1 | 2 | 3): boolean => {
    if (step === 1) {
      if (setupShopName.trim().length < 2) {
        setStepError('Veuillez renseigner le nom commercial de votre boutique (2 caractères minimum).');
        return false;
      }
      if (setupAvatarUploading) {
        setStepError("Veuillez patienter pendant le chargement de l'image.");
        return false;
      }
    }
    if (step === 2) {
      if (selectedSpecialties.length === 0) {
        setStepError("Veuillez sélectionner au moins 1 spécialité pour votre boutique (5 maximum).");
        return false;
      }
    }
    if (step === 3) {
      if (setupShopPhone.trim().length < 6) {
        setStepError('Veuillez renseigner un numéro de téléphone professionnel valide.');
        return false;
      }
      if (setupShopWhatsapp.trim().length < 6) {
        setStepError('Veuillez renseigner un numéro WhatsApp commercial valide.');
        return false;
      }
    }
    setStepError('');
    return true;
  };

  const handleNextCreateStep = () => {
    if (createStep === 1 && validateCreateStep(1)) setCreateStep(2);
    else if (createStep === 2 && validateCreateStep(2)) setCreateStep(3);
    else if (createStep === 3 && validateCreateStep(3)) setCreateStep(4);
  };

  const handleJumpToCreateStep = (target: 1 | 2 | 3 | 4) => {
    if (target < createStep) {
      setStepError('');
      setCreateStep(target);
      return;
    }
    if (target === 2 && validateCreateStep(1)) setCreateStep(2);
    else if (target === 3 && validateCreateStep(1) && validateCreateStep(2)) setCreateStep(3);
    else if (target === 4 && validateCreateStep(1) && validateCreateStep(2) && validateCreateStep(3)) {
      setCreateStep(4);
    }
  };

  const handleFinalCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateCreateStep(1)) {
      setCreateStep(1);
      return;
    }
    if (!validateCreateStep(2)) {
      setCreateStep(2);
      return;
    }
    if (!validateCreateStep(3)) {
      setCreateStep(3);
      return;
    }
    onSubmitCreateShop(e);
  };

  const validateJoinStep1 = (): boolean => {
    if (!joinCollabForm.shop_name.trim()) {
      setStepError('Veuillez saisir le nom exact de la boutique à rejoindre.');
      return false;
    }
    if (!joinCollabForm.owner_email.trim() || !joinCollabForm.owner_email.includes('@')) {
      setStepError("Veuillez saisir l'adresse e-mail valide du titulaire de la boutique.");
      return false;
    }
    if (!joinCollabForm.owner_name.trim()) {
      setStepError("Veuillez saisir le nom d'utilisateur du titulaire de la boutique.");
      return false;
    }
    setStepError('');
    return true;
  };

  const handleTopBack = () => {
    if (forceCreateShopMode) {
      if (createStep > 1) {
        setCreateStep((prev) => (prev - 1) as 1 | 2 | 3 | 4);
        return;
      }
      if (hasCollabAccess) {
        onCancelForceCreate();
        return;
      }
      onExit();
      return;
    }

    if (effectiveMode === 'create') {
      if (createStep > 1) {
        setCreateStep((prev) => (prev - 1) as 1 | 2 | 3 | 4);
      } else {
        onChangeMode('choose');
      }
      return;
    }

    if (effectiveMode === 'join') {
      if (joinStep > 1) {
        setJoinStep(1);
      } else {
        onChangeMode('choose');
      }
      return;
    }

    onExit();
  };

  // Palette sobre et exécutive (indépendante des surcharges globales .dark .bg-white)
  const pageBg = isDark ? 'bg-[#090D16] text-[#F1F5F9]' : 'bg-[#F8FAFC] text-[#0F172A]';
  const topBarBg = isDark
    ? 'bg-[#0C111D] border-[#1E293B]'
    : 'bg-[#FFFFFF] border-[#E2E8F0]';
  const cardBg = isDark
    ? 'bg-[#0F1624] border-[#1E293B]'
    : 'bg-[#FFFFFF] border-[#E2E8F0] shadow-[0_1px_3px_rgba(15,23,42,0.04)]';
  const subtleBoxBg = isDark
    ? 'bg-[#0B101B] border-[#1E293B]'
    : 'bg-[#F8FAFC] border-[#E2E8F0]';
  const mutedText = isDark ? 'text-[#94A3B8]' : 'text-[#64748B]';
  const labelClass = `block text-xs font-semibold tracking-tight mb-1.5 ${
    isDark ? 'text-[#E2E8F0]' : 'text-[#1E293B]'
  }`;
  const inputClass = `w-full rounded-lg border px-3.5 py-2.5 text-sm font-medium outline-none transition-colors ${
    isDark
      ? 'bg-[#090D16] border-[#263248] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6]'
      : 'bg-[#FFFFFF] border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F172A]'
  }`;
  const primaryBtnClass = `px-5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
    isDark
      ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-[#FFFFFF]'
      : 'bg-[#0F172A] hover:bg-[#1E293B] text-[#FFFFFF]'
  }`;
  const secondaryBtnClass = `px-4 py-2.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
    isDark
      ? 'bg-[#131B2E] hover:bg-[#1A243B] border-[#263248] text-[#E2E8F0]'
      : 'bg-[#FFFFFF] hover:bg-[#F1F5F9] border-[#CBD5E1] text-[#334155]'
  }`;

  const content = (
    <div
      className={`fixed inset-0 z-[100005] pointer-events-auto flex flex-col h-[100dvh] w-screen overflow-hidden font-sans ${pageBg}`}
    >
      {/* BARRE SUPÉRIEURE DE NAVIGATION (SANS LOGO NI DESSIN) */}
      <div
        role="banner"
        className={`px-4 sm:px-8 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 min-h-14 sm:min-h-16 border-b flex items-center justify-between gap-3 shrink-0 ${topBarBg}`}
      >
        <div className="flex items-center gap-3 sm:gap-5 min-w-0">
          <button
            type="button"
            onClick={handleTopBack}
            className={`px-3 py-1.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              isDark
                ? 'bg-[#131B2E] hover:bg-[#1C2740] border-[#263248] text-[#E2E8F0]'
                : 'bg-[#F8FAFC] hover:bg-[#F1F5F9] border-[#CBD5E1] text-[#1E293B]'
            }`}
          >
            Retour
          </button>

          <div className="h-4 w-[1px] bg-[#CBD5E1] dark:bg-[#1E293B] hidden sm:block shrink-0" />

          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold tracking-tight truncate">
              Espace Commercial StudyMarket
            </div>
            <div className={`text-[11px] truncate hidden sm:block ${mutedText}`}>
              {effectiveMode === 'choose'
                ? "Sélection du mode d'accès professionnel"
                : effectiveMode === 'create'
                ? `Ouverture de boutique — Étape ${createStep} sur 4`
                : `Accès collaborateur — Étape ${joinStep} sur 2`}
            </div>
          </div>
        </div>

        {/* Menu segmenté sobre de changement de mode */}
        {!forceCreateShopMode ? (
          <div
            role="navigation"
            aria-label="Menu d'accès boutique"
            className={`hidden md:inline-flex items-center p-1 rounded-lg border ${
              isDark ? 'bg-[#090D16] border-[#1E293B]' : 'bg-[#F1F5F9] border-[#E2E8F0]'
            }`}
          >
            {[
              { id: 'choose' as const, label: "Vue d'accueil" },
              { id: 'create' as const, label: 'Créer une boutique' },
              { id: 'join' as const, label: 'Accès collaborateur' },
            ].map((tab) => {
              const active = effectiveMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    onClearJoinFeedback();
                    onChangeMode(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-[#1E293B] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] text-[#0F172A] shadow-2xs'
                      : isDark
                      ? 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : (
          <button
            type="button"
            onClick={hasCollabAccess ? onCancelForceCreate : onExit}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${mutedText} hover:underline`}
          >
            Fermer
          </button>
        )}

        {!forceCreateShopMode && (
          <button
            type="button"
            onClick={onExit}
            className={`md:hidden px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${mutedText}`}
          >
            Quitter
          </button>
        )}
      </div>

      {/* barre secondaire mobile pour basculer entre les menus */}
      {!forceCreateShopMode && (
        <div
          className={`md:hidden px-4 py-2 border-b flex items-center gap-1.5 shrink-0 ${topBarBg}`}
        >
          {[
            { id: 'choose' as const, label: 'Accueil' },
            { id: 'create' as const, label: 'Créer une boutique' },
            { id: 'join' as const, label: 'Collaborateur' },
          ].map((tab) => {
            const active = effectiveMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onClearJoinFeedback();
                  onChangeMode(tab.id);
                }}
                className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold text-center transition-colors cursor-pointer border ${
                  active
                    ? isDark
                      ? 'bg-[#1E293B] border-[#334155] text-[#FFFFFF]'
                      : 'bg-[#0F172A] border-[#0F172A] text-[#FFFFFF]'
                    : isDark
                    ? 'bg-transparent border-[#1E293B] text-[#94A3B8]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* CORPS DÉFILABLE */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-8 py-6 sm:py-10"
        style={{
          WebkitOverflowScrolling: 'touch',
          paddingBottom: 'calc(3.5rem + var(--sc-kb-h, 0px))',
        }}
      >
        <div className="max-w-5xl mx-auto">
          {/* ═══════════════════════════════════════════════════════════════════
              MODE 1 : ACCUEIL / SÉLECTION DU PROFIL D'ACCÈS
             ═══════════════════════════════════════════════════════════════════ */}
          {effectiveMode === 'choose' && (
            <div className="max-w-4xl mx-auto space-y-8">
              <div className="space-y-2 border-b pb-6 border-[#E2E8F0] dark:border-[#1E293B]">
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#2563EB] dark:text-[#60A5FA]">
                  Portail Vendeur
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  Ouvrir ou rejoindre un espace commercial
                </h1>
                <p className={`text-xs sm:text-sm leading-relaxed max-w-2xl ${mutedText}`}>
                  Sélectionnez l&apos;option correspondant à votre situation. La gestion de boutique sur StudyMarket fonctionne en totale autonomie, sans commission prélevée sur vos ventes.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Carte 01 : Créer une boutique */}
                <div className={`rounded-xl border p-6 sm:p-7 flex flex-col justify-between gap-6 ${cardBg}`}>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b pb-3 border-[#E2E8F0] dark:border-[#1E293B]">
                      <span className="font-mono text-xs font-bold tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                        OPTION 01
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded border ${subtleBoxBg} ${mutedText}`}
                      >
                        Compte Titulaire
                      </span>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-base sm:text-lg font-bold tracking-tight">
                        Créer ma propre boutique
                      </h2>
                      <p className={`text-xs sm:text-sm leading-relaxed ${mutedText}`}>
                        Configurez votre établissement commercial en quatre étapes structurées et accédez immédiatement à votre tableau de bord de gestion.
                      </p>
                    </div>

                    <ul className={`space-y-2 pt-1 text-xs leading-relaxed ${mutedText}`}>
                      <li className="flex items-start gap-2.5">
                        <span className="font-mono text-[#2563EB] dark:text-[#60A5FA] shrink-0">—</span>
                        <span>Publication de produits à l&apos;unité, en gros ou en tarification mixte</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="font-mono text-[#2563EB] dark:text-[#60A5FA] shrink-0">—</span>
                        <span>Suivi complet des commandes, stocks, factures et indicateurs financiers</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="font-mono text-[#2563EB] dark:text-[#60A5FA] shrink-0">—</span>
                        <span>Gestion autonome des livraisons, règlements clients et accès collaborateurs</span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setCreateStep(1);
                      onChangeMode('create');
                    }}
                    className={`w-full ${primaryBtnClass}`}
                  >
                    Commencer la création de boutique
                  </button>
                </div>

                {/* Carte 02 : Rejoindre une boutique en tant que collaborateur */}
                <div className={`rounded-xl border p-6 sm:p-7 flex flex-col justify-between gap-6 ${cardBg}`}>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b pb-3 border-[#E2E8F0] dark:border-[#1E293B]">
                      <span className="font-mono text-xs font-bold tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                        OPTION 02
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded border ${subtleBoxBg} ${mutedText}`}
                      >
                        Membre d&apos;équipe
                      </span>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-base sm:text-lg font-bold tracking-tight">
                        Rejoindre une boutique existante
                      </h2>
                      <p className={`text-xs sm:text-sm leading-relaxed ${mutedText}`}>
                        Accédez à l&apos;espace de gestion d&apos;un vendeur titulaire à l&apos;aide des informations de sa boutique et de la clé d&apos;accès individuelle qu&apos;il vous a remise.
                      </p>
                    </div>

                    <ul className={`space-y-2 pt-1 text-xs leading-relaxed ${mutedText}`}>
                      <li className="flex items-start gap-2.5">
                        <span className="font-mono shrink-0">—</span>
                        <span>Permissions strictement limitées aux sections autorisées par le titulaire</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="font-mono shrink-0">—</span>
                        <span>Isolation complète vis-à-vis de vos fichiers et données personnelles</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="font-mono shrink-0">—</span>
                        <span>Basculement simple entre votre propre boutique et vos espaces en collaboration</span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onClearJoinFeedback();
                      setJoinStep(1);
                      onChangeMode('join');
                    }}
                    className={`w-full ${secondaryBtnClass}`}
                  >
                    Accéder avec une clé collaborateur
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              MODE 2 : PARCOURS DE CRÉATION DE BOUTIQUE EN 4 ÉTAPES
             ═══════════════════════════════════════════════════════════════════ */}
          {effectiveMode === 'create' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
              {/* Menu latéral des étapes (Ordinateur) + Barre de progression (Mobile) */}
              <div className="lg:col-span-4 space-y-4">
                <div className={`rounded-xl border p-5 ${cardBg}`}>
                  <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#2563EB] dark:text-[#60A5FA] mb-1">
                    Parcours de configuration
                  </div>
                  <div className="text-sm font-bold mb-4">Ouverture de votre boutique</div>

                  {/* Barre compacte mobile */}
                  <div className="grid grid-cols-4 gap-1.5 lg:hidden mb-3">
                    {CREATE_STEPS.map((st, idx) => {
                      const stepNum = (idx + 1) as 1 | 2 | 3 | 4;
                      const isActive = createStep === stepNum;
                      const isDone = createStep > stepNum;
                      return (
                        <button
                          key={st.num}
                          type="button"
                          onClick={() => handleJumpToCreateStep(stepNum)}
                          className={`py-1.5 px-2 rounded-md border text-[11px] font-mono font-bold text-center cursor-pointer transition-colors ${
                            isActive
                              ? isDark
                                ? 'bg-[#2563EB] border-[#2563EB] text-[#FFFFFF]'
                                : 'bg-[#0F172A] border-[#0F172A] text-[#FFFFFF]'
                              : isDone
                              ? isDark
                                ? 'bg-[#132238] border-[#2563EB]/50 text-[#93C5FD]'
                                : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]'
                              : `${subtleBoxBg} ${mutedText}`
                          }`}
                        >
                          {st.num}
                        </button>
                      );
                    })}
                  </div>
                  <div className="lg:hidden text-xs font-semibold">
                    Étape {createStep} : {CREATE_STEPS[createStep - 1].title}
                  </div>

                  {/* Menu vertical détaillé sur grand écran */}
                  <div className="hidden lg:flex flex-col gap-2">
                    {CREATE_STEPS.map((st, idx) => {
                      const stepNum = (idx + 1) as 1 | 2 | 3 | 4;
                      const isActive = createStep === stepNum;
                      const isDone = createStep > stepNum;
                      return (
                        <button
                          key={st.num}
                          type="button"
                          onClick={() => handleJumpToCreateStep(stepNum)}
                          className={`w-full p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-start gap-3 ${
                            isActive
                              ? isDark
                                ? 'bg-[#152036] border-[#3B82F6] text-[#FFFFFF]'
                                : 'bg-[#F8FAFC] border-[#0F172A] text-[#0F172A]'
                              : isDone
                              ? isDark
                                ? 'bg-[#0C1322] border-[#1E293B] text-[#CBD5E1] hover:border-[#334155]'
                                : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#334155] hover:bg-[#F8FAFC]'
                              : `border-transparent ${mutedText} hover:bg-black/5 dark:hover:bg-white/5`
                          }`}
                        >
                          <span
                            className={`font-mono text-xs font-bold px-2 py-0.5 rounded border shrink-0 mt-0.5 ${
                              isActive
                                ? isDark
                                  ? 'bg-[#2563EB] border-[#2563EB] text-[#FFFFFF]'
                                  : 'bg-[#0F172A] border-[#0F172A] text-[#FFFFFF]'
                                : isDone
                                ? isDark
                                  ? 'bg-[#132238] border-[#2563EB]/40 text-[#93C5FD]'
                                  : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]'
                                : subtleBoxBg
                            }`}
                          >
                            {st.num}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold leading-snug">{st.title}</div>
                            <div className={`text-[11px] leading-snug mt-0.5 ${mutedText}`}>{st.subtitle}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={`rounded-xl border p-4 text-xs leading-relaxed hidden lg:block ${subtleBoxBg} ${mutedText}`}>
                  <div className="font-semibold text-[#0F172A] dark:text-[#E2E8F0] mb-1">
                    Fonctionnement autonome
                  </div>
                  Toutes les informations renseignées ici pourront être mises à jour ultérieurement depuis les paramètres de votre tableau de bord vendeur.
                </div>
              </div>

              {/* Panneau principal de l'étape active */}
              <form onSubmit={handleFinalCreateSubmit} className={`lg:col-span-8 rounded-xl border p-5 sm:p-8 space-y-6 ${cardBg}`}>
                <div className="border-b pb-4 border-[#E2E8F0] dark:border-[#1E293B] flex items-baseline justify-between gap-4">
                  <div>
                    <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                      Étape {CREATE_STEPS[createStep - 1].num} sur 04
                    </div>
                    <h2 className="text-lg sm:text-xl font-bold tracking-tight mt-0.5">
                      {CREATE_STEPS[createStep - 1].title}
                    </h2>
                    <p className={`text-xs mt-1 ${mutedText}`}>{CREATE_STEPS[createStep - 1].subtitle}</p>
                  </div>
                </div>

                {stepError && (
                  <div className="p-3.5 rounded-lg border bg-[#FEF2F2] dark:bg-[#2A1218] border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-xs font-semibold">
                    {stepError}
                  </div>
                )}

                {/* ÉTAPE 01 : IDENTITÉ COMMERCIALE */}
                {createStep === 1 && (
                  <div className="space-y-6">
                    <div>
                      <label className={labelClass}>
                        Nom commercial de la boutique <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        value={setupShopName}
                        onChange={(e) => {
                          onChangeShopName(e.target.value);
                          if (stepError) setStepError('');
                        }}
                        placeholder="Ex. : Établissement Kouassi, Librairie Centrale, Tech Pro CI"
                        maxLength={80}
                        className={inputClass}
                        autoFocus
                      />
                      <p className={`text-[11px] mt-1.5 ${mutedText}`}>
                        Ce nom sera affiché publiquement sur votre fiche boutique et sur l&apos;ensemble de vos articles publiés.
                      </p>
                    </div>

                    <div className={`rounded-lg border p-4 space-y-3 ${subtleBoxBg}`}>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="text-xs font-semibold">
                            Image de profil de la boutique <span className={`font-normal ${mutedText}`}>(facultatif)</span>
                          </div>
                          <p className={`text-[11px] leading-relaxed ${mutedText}`}>
                            Formats acceptés : JPG, PNG ou WebP. Vous pouvez également configurer ce visuel plus tard.
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                onSelectAvatarFile(file);
                                e.target.value = '';
                              }
                            }}
                          />
                          <button
                            type="button"
                            disabled={setupAvatarUploading}
                            onClick={() => fileInputRef.current?.click()}
                            className={secondaryBtnClass}
                          >
                            {setupAvatarUploading
                              ? 'Importation en cours...'
                              : setupShopAvatarUrl
                              ? "Remplacer l'image"
                              : 'Importer une image'}
                          </button>
                          {setupShopAvatarUrl && !setupAvatarUploading && (
                            <button
                              type="button"
                              onClick={onClearAvatar}
                              className="px-3 py-2.5 rounded-lg border border-[#FECACA] dark:border-[#7F1D1D] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-semibold cursor-pointer hover:bg-[#FEF2F2] dark:hover:bg-[#2A1218]"
                            >
                              Retirer
                            </button>
                          )}
                        </div>
                      </div>

                      {setupShopAvatarUrl && (
                        <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B] flex items-center gap-3">
                          <img
                            src={setupShopAvatarUrl}
                            alt="Aperçu profil boutique"
                            className="w-12 h-12 rounded-lg object-cover border border-[#CBD5E1] dark:border-[#334155] shrink-0"
                          />
                          <div className="text-xs">
                            <div className="font-semibold">Image sélectionnée et enregistrée</div>
                            <div className={`text-[11px] ${mutedText}`}>Prête à être associée à votre boutique</div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                      <button type="button" onClick={handleTopBack} className={secondaryBtnClass}>
                        Annuler
                      </button>
                      <button type="button" onClick={handleNextCreateStep} className={primaryBtnClass}>
                        Continuer vers le secteur d&apos;activité
                      </button>
                    </div>
                  </div>
                )}

                {/* ÉTAPE 02 : SPÉCIALITÉS DE LA BOUTIQUE (1 À 5 SPÉCIALITÉS MAX EN DIRECT D1) */}
                {createStep === 2 && (
                  <div className="space-y-5">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <label className={labelClass}>
                          Choisissez vos spécialités boutique <span className="text-[#DC2626]">*</span>
                        </label>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            selectedSpecialties.length >= 5
                              ? 'bg-orange-500/15 border-orange-500/40 text-orange-600 dark:text-orange-400'
                              : isDark
                              ? 'bg-[#152238] border-[#263248] text-[#93C5FD]'
                              : 'bg-slate-100 border-slate-200 text-slate-700'
                          }`}
                        >
                          {selectedSpecialties.length} / 5 max
                        </span>
                      </div>
                      <p className={`text-[11px] mb-3 ${mutedText}`}>
                        Associez jusqu&apos;à <strong>5 spécialités</strong> à votre boutique afin que les acheteurs vous trouvent facilement dans chaque rayon du répertoire Boutiques StudyMarket.
                      </p>

                      {/* Pastilles des spécialités déjà sélectionnées */}
                      {selectedSpecialties.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-3 p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0B101B]">
                          {selectedSpecialties.map((label, idx) => (
                            <span
                              key={`sel-sp-${label}`}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold border ${
                                idx === 0
                                  ? isDark
                                    ? 'bg-[#1D3557] border-[#3B82F6] text-white'
                                    : 'bg-[#0F172A] border-[#0F172A] text-white'
                                  : isDark
                                  ? 'bg-[#152238] border-[#334155] text-[#E2E8F0]'
                                  : 'bg-white border-slate-300 text-slate-800'
                              }`}
                            >
                              <span className="truncate max-w-[210px]">{label}</span>
                              {idx === 0 && (
                                <span className="text-[9px] uppercase tracking-wider opacity-75">Principale</span>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleSpecialty(label)}
                                className="ml-0.5 opacity-75 hover:opacity-100 cursor-pointer font-black"
                                title="Retirer cette spécialité"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Champ de recherche rapide dans les spécialités D1 */}
                      <div className="mb-3">
                        <input
                          type="text"
                          value={specialtySearch}
                          onChange={(e) => setSpecialtySearch(e.target.value)}
                          placeholder={`Rechercher parmi ${liveSpecialties.length} spécialités (ex. Informatique, Mode, Cosmétiques...)`}
                          className={inputClass}
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[300px] overflow-y-auto pr-1">
                        {filteredSpecialtiesList.map((spOpt) => {
                          const selected = selectedSpecialties.some(
                            (s) => s.toLowerCase() === spOpt.label.toLowerCase()
                          );
                          const disabledLimit = !selected && selectedSpecialties.length >= 5;
                          return (
                            <button
                              key={spOpt.id}
                              type="button"
                              disabled={disabledLimit}
                              onClick={() => toggleSpecialty(spOpt.label)}
                              className={`px-3 py-2.5 rounded-lg border text-left text-xs font-semibold flex items-start gap-2.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                selected
                                  ? isDark
                                    ? 'bg-[#152238] border-[#3B82F6] text-[#FFFFFF]'
                                    : 'bg-[#F8FAFC] border-[#0F172A] text-[#0F172A]'
                                  : isDark
                                  ? 'bg-[#0B101B] border-[#1E293B] text-[#CBD5E1] hover:border-[#334155]'
                                  : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#334155] hover:border-[#CBD5E1]'
                              }`}
                            >
                              <span
                                className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 text-[10px] font-black ${
                                  selected
                                    ? isDark
                                      ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                                      : 'bg-[#0F172A] border-[#0F172A] text-white'
                                    : 'border-[#94A3B8]'
                                }`}
                              >
                                {selected ? '✓' : ''}
                              </span>
                              <div className="min-w-0">
                                <div className="leading-snug">{spOpt.label}</div>
                                {spOpt.description && (
                                  <div className={`text-[10px] font-normal line-clamp-1 mt-0.5 ${mutedText}`}>
                                    {spOpt.description}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Ajout d'une spécialité personnalisée (dans la limite des 5) */}
                    <div className={`rounded-lg border p-3 space-y-2 ${subtleBoxBg}`}>
                      <label className={`text-[11px] font-semibold block ${isDark ? 'text-[#CBD5E1]' : 'text-[#334155]'}`}>
                        Votre spécialité n&apos;est pas dans la liste ? Ajoutez-la :
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={setupCustomCategory}
                          onChange={(e) => {
                            onChangeCustomCategory(e.target.value);
                            if (stepError) setStepError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCustomSpecialty();
                            }
                          }}
                          placeholder="Ex. : Imprimerie 3D, Librairie juridique..."
                          maxLength={80}
                          disabled={selectedSpecialties.length >= 5}
                          className={`${inputClass} flex-1`}
                        />
                        <button
                          type="button"
                          onClick={handleAddCustomSpecialty}
                          disabled={selectedSpecialties.length >= 5 || setupCustomCategory.trim().length < 2}
                          className={`${secondaryBtnClass} shrink-0 disabled:opacity-45`}
                        >
                          Ajouter
                        </button>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                      <button type="button" onClick={() => setCreateStep(1)} className={secondaryBtnClass}>
                        Étape précédente
                      </button>
                      <button type="button" onClick={handleNextCreateStep} className={primaryBtnClass}>
                        Continuer vers les coordonnées
                      </button>
                    </div>
                  </div>
                )}

                {/* ÉTAPE 03 : COORDONNÉES COMMERCIALES */}
                {createStep === 3 && (
                  <div className="space-y-6">
                    <div>
                      <label className={labelClass}>
                        Numéro de téléphone professionnel <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="tel"
                        value={setupShopPhone}
                        onChange={(e) => {
                          onChangeShopPhone(e.target.value);
                          if (stepError) setStepError('');
                        }}
                        placeholder="Ex. : +225 07 00 00 00 00"
                        className={inputClass}
                        autoFocus
                      />
                      <p className={`text-[11px] mt-1.5 ${mutedText}`}>
                        Numéro principal utilisé pour la confirmation et le suivi des commandes clients.
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className={`text-xs font-semibold tracking-tight ${isDark ? 'text-[#E2E8F0]' : 'text-[#1E293B]'}`}>
                          Numéro WhatsApp commercial <span className="text-[#DC2626]">*</span>
                        </label>
                        {setupShopPhone.trim().length >= 6 && setupShopWhatsapp !== setupShopPhone && (
                          <button
                            type="button"
                            onClick={() => {
                              onChangeShopWhatsapp(setupShopPhone.trim());
                              if (stepError) setStepError('');
                            }}
                            className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            Utiliser le même numéro
                          </button>
                        )}
                      </div>
                      <input
                        type="tel"
                        value={setupShopWhatsapp}
                        onChange={(e) => {
                          onChangeShopWhatsapp(e.target.value);
                          if (stepError) setStepError('');
                        }}
                        placeholder="Ex. : +225 07 00 00 00 00"
                        className={inputClass}
                      />
                      <p className={`text-[11px] mt-1.5 ${mutedText}`}>
                        Permet aux acheteurs d&apos;échanger directement avec votre boutique lors d&apos;une commande.
                      </p>
                    </div>

                    <div className={`rounded-lg border p-4 text-xs leading-relaxed ${subtleBoxBg} ${mutedText}`}>
                      <span className="font-semibold text-[#0F172A] dark:text-[#E2E8F0]">Note opérationnelle : </span>
                      StudyMarket transmet les commandes directement à votre tableau de bord vendeur. Les modalités d&apos;expédition et de règlement s&apos;effectuent directement entre votre boutique et vos clients.
                    </div>

                    <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                      <button type="button" onClick={() => setCreateStep(2)} className={secondaryBtnClass}>
                        Étape précédente
                      </button>
                      <button type="button" onClick={handleNextCreateStep} className={primaryBtnClass}>
                        Vérifier le récapitulatif
                      </button>
                    </div>
                  </div>
                )}

                {/* ÉTAPE 04 : VÉRIFICATION & VALIDATION FINALE */}
                {createStep === 4 && (
                  <div className="space-y-6">
                    <p className={`text-xs leading-relaxed ${mutedText}`}>
                      Vérifiez l&apos;exactitude des informations ci-dessous avant de valider l&apos;ouverture de votre boutique sur StudyMarket.
                    </p>

                    <div className={`rounded-lg border divide-y divide-[#E2E8F0] dark:divide-[#1E293B] ${subtleBoxBg}`}>
                      <div className="p-3.5 sm:p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className={`text-[11px] font-medium ${mutedText}`}>Nom commercial</div>
                          <div className="text-sm font-bold truncate mt-0.5">{setupShopName.trim() || '—'}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCreateStep(1)}
                          className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
                        >
                          Modifier
                        </button>
                      </div>

                      <div className="p-3.5 sm:p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0 flex items-center gap-3">
                          {setupShopAvatarUrl && (
                            <img
                              src={setupShopAvatarUrl}
                              alt=""
                              className="w-9 h-9 rounded-md object-cover border border-[#CBD5E1] dark:border-[#334155] shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className={`text-[11px] font-medium ${mutedText}`}>Image de profil</div>
                            <div className="text-xs font-semibold truncate mt-0.5">
                              {setupShopAvatarUrl ? 'Image personnalisée configurée' : 'Aucune image (initiales par défaut)'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCreateStep(1)}
                          className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
                        >
                          Modifier
                        </button>
                      </div>

                      <div className="p-3.5 sm:p-4 flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className={`text-[11px] font-medium ${mutedText}`}>
                            Spécialités boutique ({selectedSpecialties.length}/5)
                          </div>
                          {selectedSpecialties.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              {selectedSpecialties.map((spLabel) => (
                                <span
                                  key={`recap-sp-${spLabel}`}
                                  className={`px-2 py-0.5 rounded-md text-xs font-bold border ${
                                    isDark
                                      ? 'bg-[#152238] border-[#334155] text-white'
                                      : 'bg-white border-slate-300 text-slate-900'
                                  }`}
                                >
                                  {spLabel}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div className="text-sm font-bold truncate mt-0.5">{resolvedCategory || '—'}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setCreateStep(2)}
                          className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
                        >
                          Modifier
                        </button>
                      </div>

                      <div className="p-3.5 sm:p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className={`text-[11px] font-medium ${mutedText}`}>Téléphone professionnel</div>
                          <div className="text-sm font-mono font-semibold truncate mt-0.5">
                            {setupShopPhone.trim() || '—'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCreateStep(3)}
                          className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
                        >
                          Modifier
                        </button>
                      </div>

                      <div className="p-3.5 sm:p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className={`text-[11px] font-medium ${mutedText}`}>Numéro WhatsApp commercial</div>
                          <div className="text-sm font-mono font-semibold truncate mt-0.5">
                            {setupShopWhatsapp.trim() || setupShopPhone.trim() || '—'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCreateStep(3)}
                          className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
                        >
                          Modifier
                        </button>
                      </div>

                      <div className="p-3.5 sm:p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className={`text-[11px] font-medium ${mutedText}`}>Régime commercial</div>
                          <div className="text-xs font-semibold mt-0.5">
                            Gestion autonome par le vendeur — 0 % de commission sur les ventes
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={isSubmittingSetup}
                        onClick={() => setCreateStep(3)}
                        className={secondaryBtnClass}
                      >
                        Étape précédente
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingSetup || setupAvatarUploading}
                        className={primaryBtnClass}
                      >
                        {isSubmittingSetup
                          ? 'Ouverture de la boutique en cours...'
                          : 'Valider et accéder au tableau de bord'}
                      </button>
                    </div>
                  </div>
                )}
              </form>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              MODE 3 : PARCOURS D'ACCÈS COLLABORATEUR EN 2 ÉTAPES
             ═══════════════════════════════════════════════════════════════════ */}
          {effectiveMode === 'join' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
              {/* Menu latéral des étapes Collaborateur */}
              <div className="lg:col-span-4 space-y-4">
                <div className={`rounded-xl border p-5 ${cardBg}`}>
                  <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#2563EB] dark:text-[#60A5FA] mb-1">
                    Accès Équipe
                  </div>
                  <div className="text-sm font-bold mb-4">Connexion collaborateur</div>

                  <div className="flex flex-col gap-2">
                    {JOIN_STEPS.map((st, idx) => {
                      const sNum = (idx + 1) as 1 | 2;
                      const active = joinStep === sNum;
                      return (
                        <button
                          key={st.num}
                          type="button"
                          onClick={() => {
                            if (sNum === 1) {
                              setStepError('');
                              setJoinStep(1);
                            } else if (validateJoinStep1()) {
                              setJoinStep(2);
                            }
                          }}
                          className={`w-full p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-start gap-3 ${
                            active
                              ? isDark
                                ? 'bg-[#152036] border-[#3B82F6] text-[#FFFFFF]'
                                : 'bg-[#F8FAFC] border-[#0F172A] text-[#0F172A]'
                              : `border-transparent ${mutedText} hover:bg-black/5 dark:hover:bg-white/5`
                          }`}
                        >
                          <span
                            className={`font-mono text-xs font-bold px-2 py-0.5 rounded border shrink-0 mt-0.5 ${
                              active
                                ? isDark
                                  ? 'bg-[#2563EB] border-[#2563EB] text-[#FFFFFF]'
                                  : 'bg-[#0F172A] border-[#0F172A] text-[#FFFFFF]'
                                : subtleBoxBg
                            }`}
                          >
                            {st.num}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold leading-snug">{st.title}</div>
                            <div className={`text-[11px] leading-snug mt-0.5 ${mutedText}`}>{st.subtitle}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={`rounded-xl border p-4 text-xs leading-relaxed hidden lg:block ${subtleBoxBg} ${mutedText}`}>
                  <div className="font-semibold text-[#0F172A] dark:text-[#E2E8F0] mb-1">
                    Contrôle de sécurité
                  </div>
                  Saisissez exclusivement les informations communiquées par le titulaire de la boutique. Votre session collaborateur reste indépendante de votre compte personnel.
                </div>
              </div>

              {/* Formulaire Collaborateur */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!validateJoinStep1()) {
                    setJoinStep(1);
                    return;
                  }
                  if (!joinCollabForm.secret_code.trim()) {
                    setStepError("Veuillez saisir la clé d'accès unique remise par le titulaire.");
                    return;
                  }
                  setStepError('');
                  onSubmitJoinCollab(e);
                }}
                className={`lg:col-span-8 rounded-xl border p-5 sm:p-8 space-y-6 ${cardBg}`}
              >
                <div className="border-b pb-4 border-[#E2E8F0] dark:border-[#1E293B]">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                    Étape {JOIN_STEPS[joinStep - 1].num} sur 02
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight mt-0.5">
                    {JOIN_STEPS[joinStep - 1].title}
                  </h2>
                  <p className={`text-xs mt-1 ${mutedText}`}>{JOIN_STEPS[joinStep - 1].subtitle}</p>
                </div>

                {(stepError || joinCollabError) && (
                  <div className="p-3.5 rounded-lg border bg-[#FEF2F2] dark:bg-[#2A1218] border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-xs font-semibold">
                    {stepError || joinCollabError}
                  </div>
                )}

                {joinCollabSuccess && (
                  <div className="p-3.5 rounded-lg border bg-[#ECFDF5] dark:bg-[#0D281E] border-[#A7F3D0] dark:border-[#065F46] text-[#047857] dark:text-[#6EE7B7] text-xs font-semibold">
                    {joinCollabSuccess}
                  </div>
                )}

                {joinStep === 1 ? (
                  <div className="space-y-5">
                    <div>
                      <label className={labelClass}>
                        Nom exact de la boutique à rejoindre <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={joinCollabForm.shop_name}
                        onChange={(e) => {
                          onChangeJoinCollabForm({ ...joinCollabForm, shop_name: e.target.value });
                          if (stepError) setStepError('');
                          onClearJoinFeedback();
                        }}
                        placeholder="Nom exact de la boutique partenaire"
                        className={inputClass}
                        autoFocus
                      />
                    </div>

                    <div>
                      <label className={labelClass}>
                        Adresse e-mail du titulaire de la boutique <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="email"
                        autoComplete="off"
                        value={joinCollabForm.owner_email}
                        onChange={(e) => {
                          onChangeJoinCollabForm({ ...joinCollabForm, owner_email: e.target.value });
                          if (stepError) setStepError('');
                          onClearJoinFeedback();
                        }}
                        placeholder="exemple@domaine.com"
                        className={inputClass}
                      />
                    </div>

                    <div>
                      <label className={labelClass}>
                        Nom d&apos;utilisateur du titulaire <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={joinCollabForm.owner_name}
                        onChange={(e) => {
                          onChangeJoinCollabForm({ ...joinCollabForm, owner_name: e.target.value });
                          if (stepError) setStepError('');
                          onClearJoinFeedback();
                        }}
                        placeholder="Nom du compte titulaire sur StudyCloud"
                        className={inputClass}
                      />
                    </div>

                    <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => onChangeMode('choose')}
                        className={secondaryBtnClass}
                      >
                        Retour au menu
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (validateJoinStep1()) setJoinStep(2);
                        }}
                        className={primaryBtnClass}
                      >
                        Continuer vers la clé d&apos;accès
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className={`rounded-lg border p-3.5 flex items-center justify-between gap-3 text-xs ${subtleBoxBg}`}>
                      <div className="min-w-0">
                        <div className={`text-[11px] ${mutedText}`}>Boutique ciblée</div>
                        <div className="font-bold truncate mt-0.5">
                          {joinCollabForm.shop_name} — {joinCollabForm.owner_email}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setJoinStep(1)}
                        className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
                      >
                        Modifier
                      </button>
                    </div>

                    <div>
                      <label className={labelClass}>
                        Clé d&apos;accès collaborateur unique <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={joinCollabForm.secret_code}
                        onChange={(e) => {
                          onChangeJoinCollabForm({
                            ...joinCollabForm,
                            secret_code: e.target.value.toUpperCase(),
                          });
                          if (stepError) setStepError('');
                          onClearJoinFeedback();
                        }}
                        placeholder="XXXX-XXXX-XXXX-XXXX"
                        className={`${inputClass} font-mono tracking-widest uppercase`}
                        autoFocus
                      />
                      <p className={`text-[11px] mt-1.5 ${mutedText}`}>
                        Saisissez la clé confidentielle générée depuis la section Équipe et Collaborateurs de la boutique.
                      </p>
                    </div>

                    <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={joiningCollab}
                        onClick={() => setJoinStep(1)}
                        className={secondaryBtnClass}
                      >
                        Étape précédente
                      </button>
                      <button type="submit" disabled={joiningCollab} className={primaryBtnClass}>
                        {joiningCollab ? 'Vérification des accès...' : 'Vérifier et accéder à la boutique'}
                      </button>
                    </div>
                  </div>
                )}
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
};
