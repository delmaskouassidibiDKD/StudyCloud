import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { ROLE_LABELS_FR, type StudyHrOrganization } from './types';
import { StudyHr3DIcon } from './StudyHr3DIcon';
import { Field, hrBtnPrimary, hrBtnSecondary, hrInputClass } from './StudyHrUi';
import { studyHrApi } from '../../services/studyHrApi';
import { useAuth } from '../../context/AuthContext';
import { useStudyCloudTheme } from '../../utils/studyCloudTheme';
import { setViewerExpandLevel, useViewerExpandLevel } from '../../utils/viewerExpandManager';
import { getWorkerApiUrl } from '../../services/api';
import { isWallpaperAvatarPollution } from '../../utils/wallpaperHelper';
import proLogo from '../../assets/pro-logo.jpg';

interface StudyHrEntryViewProps {
  user?: { id?: string; email?: string; name?: string; avatar_url?: string } | null;
  existingOrgs: StudyHrOrganization[];
  initialMode?: 'choose' | 'create' | 'join';
  errorMsg?: string;
  onRetry?: () => void;
  onBack: () => void;
  onSelectExistingOrg: (org: StudyHrOrganization, face: 'company' | 'employee') => void;
  onCreatedOrg: (tenantId: string, name: string) => Promise<void>;
  onJoinedCompany: (tenantId: string, organizationName: string, employeeName: string) => Promise<void>;
}

export const StudyHrEntryView: React.FC<StudyHrEntryViewProps> = ({
  user,
  existingOrgs,
  initialMode = 'choose',
  errorMsg,
  onRetry,
  onBack,
  onSelectExistingOrg,
  onCreatedOrg,
  onJoinedCompany,
}) => {
  const auth = useAuth();
  const viewerExpandLevel = useViewerExpandLevel();
  const { isDark, toggleDark } = useStudyCloudTheme();
  const [mode, setMode] = useState<'choose' | 'create' | 'join'>(initialMode);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const displayName = user?.name || auth.user?.name || 'Utilisateur';
  const resolvedAvatarUrl = useMemo(() => {
    const raw = (auth.user?.avatar_url || user?.avatar_url || '').trim();
    if (!raw || isWallpaperAvatarPollution(raw)) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(raw)) return raw;
    if (raw.startsWith('/')) return `${getWorkerApiUrl().replace(/\/+$/, '')}${raw}`;
    return '';
  }, [auth.user?.avatar_url, user?.avatar_url]);
  const effectiveAvatarSrc = !avatarLoadError && resolvedAvatarUrl ? resolvedAvatarUrl : proLogo;

  // Formulaire Recherche d'entreprise + Code Employé / Stagiaire
  const [companyQuery, setCompanyQuery] = useState('');
  const [companyResults, setCompanyResults] = useState<Array<{ id: string; name: string; country: string; city: string }>>([]);
  const [companySearching, setCompanySearching] = useState(false);
  const [companySearchDone, setCompanySearchDone] = useState(false);
  const [selectedCompany, setSelectedCompany] = useState<{ id: string; name: string; country: string; city: string } | null>(null);
  const [accessCode, setAccessCode] = useState('');

  // Formulaire Création Entreprise
  const [orgForm, setOrgForm] = useState({
    name: '',
    legalName: '',
    country: "Côte d'Ivoire",
    city: 'Abidjan',
    currency: 'XOF',
    timezone: 'Africa/Abidjan',
    matriculePrefix: 'EMP',
  });

  // Recherche d'entreprise par nom (toutes les sociétés StudyHR)
  useEffect(() => {
    if (mode !== 'join' || selectedCompany) return;
    const q = companyQuery.trim();
    if (q.length < 2) {
      setCompanyResults([]);
      setCompanySearchDone(false);
      setCompanySearching(false);
      return;
    }
    let cancelled = false;
    setCompanySearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await studyHrApi.searchOrganizationsDirectory(q);
        if (!cancelled) {
          setCompanyResults(res.companies || []);
          setCompanySearchDone(true);
        }
      } catch {
        if (!cancelled) {
          setCompanyResults([]);
          setCompanySearchDone(true);
        }
      } finally {
        if (!cancelled) setCompanySearching(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, companyQuery, selectedCompany]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCompany) {
      setLocalError('Recherchez puis sélectionnez d\'abord votre entreprise.');
      return;
    }
    const trimmed = accessCode.trim();
    if (trimmed.length < 8) {
      setLocalError('Veuillez saisir le code complet remis par votre entreprise (ex : SHR-4K7M-9P2Q-6W8N).');
      return;
    }
    setBusy(true);
    setLocalError('');
    try {
      const res = await studyHrApi.joinByAccessCode(selectedCompany.id, trimmed);
      setAccessCode('');
      await onJoinedCompany(res.tenantId, res.organizationName, res.employeeName);
    } catch (err: any) {
      setLocalError(err?.message || 'Code invalide pour cette entreprise ou expiré. Vérifiez auprès de votre employeur.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgForm.name.trim()) return;
    setBusy(true);
    setLocalError('');
    try {
      const created = await studyHrApi.createOrganization(orgForm);
      await onCreatedOrg(created.id, created.name);
    } catch (err: any) {
      setLocalError(err?.message || 'Création impossible pour le moment.');
    } finally {
      setBusy(false);
    }
  };

  const formatCodeInput = (val: string) => {
    const clean = val.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 22);
    setAccessCode(clean);
  };

  return (
    <div className="studyhr-shell w-full h-full flex flex-col overflow-hidden bg-[#050817]">
      {/* Topbar épurée */}
      <header className="h-14 px-3.5 sm:px-6 border-b border-[#293451] bg-[#090E22] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (mode !== 'choose' && initialMode === 'choose') {
                setMode('choose');
                setLocalError('');
              } else {
                onBack();
              }
            }}
            className={hrBtnSecondary}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{mode !== 'choose' && initialMode === 'choose' ? 'Choix de l\'espace' : 'Retour'}</span>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <StudyHr3DIcon size={28} />
            <span className="text-base font-bold tracking-tight text-[#F4F6FF] whitespace-nowrap">
              Ax<span className="text-[#435BFF]">io</span>
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:inline text-xs text-[#A3AEC7] whitespace-nowrap mr-1">
            Gestion d’entreprise & Portail Employé
          </span>
          <button
            type="button"
            onClick={toggleDark}
            title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
            aria-label={isDark ? 'Mode clair' : 'Mode sombre'}
            className="w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
          </button>
          <button
            type="button"
            onClick={() => setViewerExpandLevel(viewerExpandLevel >= 2 ? 1 : 2)}
            title={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran (masquer la barre latérale StudyCloud)'}
            aria-label={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran'}
            className="hidden sm:inline-flex w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white items-center justify-center cursor-pointer"
          >
            {viewerExpandLevel >= 2 ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <img
            src={effectiveAvatarSrc}
            alt={displayName}
            onError={(e) => {
              if (resolvedAvatarUrl && !avatarLoadError) {
                setAvatarLoadError(true);
              } else if (e.currentTarget.src !== proLogo) {
                e.currentTarget.src = proLogo;
              }
            }}
            className="w-7 h-7 rounded-md object-cover border border-[#293451] bg-white shrink-0"
          />
        </div>
      </header>

      {/* Contenu scrollable */}
      <div className="flex-1 overflow-y-auto studyhr-scroll px-3.5 py-5 sm:p-8">
        <div className="max-w-4xl mx-auto space-y-6 pb-6">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-[#090E22] border border-[#F3B64B]/40 flex items-center justify-between gap-3 text-xs text-[#F3B64B]">
              <div className="flex items-center gap-2.5">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              {onRetry && (
                <button type="button" onClick={onRetry} className="px-3 py-1.5 rounded-lg bg-[#435BFF] text-white font-medium shrink-0 cursor-pointer">
                  Réessayer
                </button>
              )}
            </div>
          )}

          {/* Mode Choix : Deux faces claires */}
          {mode === 'choose' && (
            <>
              <div className="text-center max-w-2xl mx-auto space-y-2 pt-1">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#090E22] border border-[#293451] flex items-center justify-center">
                  <StudyHr3DIcon size={42} />
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F6FF] tracking-tight">
                  Bienvenue dans Axio
                </h1>
                <p className="text-xs sm:text-sm text-[#A3AEC7] leading-relaxed">
                  Choisissez l'espace qui correspond à votre rôle : créez le poste de gestion privé de votre entreprise ou connectez-vous en tant qu'employé / stagiaire grâce au code remis par votre employeur.
                </p>
              </div>

              {/* Espaces déjà liés (si existants) */}
              {existingOrgs.length > 0 && (
                <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#F4F6FF]">Vos espaces actifs</h2>
                    <span className="text-xs text-[#6E7CA0] tabular-nums">{existingOrgs.length} espace(s)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {existingOrgs.map((org) => {
                      const isCompanyManager = org.myRole !== 'employee';
                      return (
                        <div
                          key={org.id}
                          className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] flex flex-col justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#F4F6FF] truncate">{org.name}</div>
                            <div className="text-xs text-[#A3AEC7] mt-0.5">
                              {ROLE_LABELS_FR[org.myRole]} · {org.country || 'Entreprise'}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {isCompanyManager && (
                              <button
                                type="button"
                                onClick={() => onSelectExistingOrg(org, 'company')}
                                className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#435BFF] hover:bg-[#5268FF] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Building2 className="w-3.5 h-3.5" />
                                <span>Tableau Entreprise</span>
                              </button>
                            )}
                            {(org.myRole === 'employee' || org.myEmployeeId) && (
                              <button
                                type="button"
                                onClick={() => onSelectExistingOrg(org, 'employee')}
                                className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#151E38] hover:bg-[#1D2849] border border-[#293451] text-[#F4F6FF] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <UserCheck className="w-3.5 h-3.5 text-[#27C58A]" />
                                <span>Portail Employé</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Les deux cartes principales */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-stretch">
                {/* Face 1 : Espace Entreprise */}
                <div className="rounded-2xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-5 sm:p-6 flex flex-col justify-between gap-5 transition-colors">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="w-11 h-11 rounded-xl bg-[#435BFF]/15 border border-[#435BFF]/35 flex items-center justify-center text-[#8DA0FF]">
                        <Building2 className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-medium text-[#8DA0FF]">Direction & Gestion d'entreprise</span>
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-[#F4F6FF]">Espace Entreprise</h2>
                      <p className="text-xs sm:text-sm text-[#A3AEC7] mt-1.5 leading-relaxed">
                        Créez le tableau de bord privé de votre société pour classer vos employés et stagiaires en sections, surveiller les présences, gérer la paie, diffuser des annonces et archiver leurs fichiers.
                      </p>
                    </div>
                    <ul className="space-y-2 text-xs text-[#A3AEC7] pt-1">
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#435BFF] shrink-0 mt-0.5" />
                        <span>Sections & catégories, fiches complètes imprimables, fichiers et paie</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#435BFF] shrink-0 mt-0.5" />
                        <span>Génération de codes personnels uniques pour chaque employé et stagiaire</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#435BFF] shrink-0 mt-0.5" />
                        <span>Suivi temps réel des présences, congés, convocations et annonces</span>
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError('');
                      setMode('create');
                    }}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#435BFF] hover:bg-[#5268FF] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>Créer mon espace entreprise</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Face 2 : Portail Employé / Stagiaire */}
                <div className="rounded-2xl bg-[#090E22] border border-[#293451] hover:border-[#27C58A]/70 p-5 sm:p-6 flex flex-col justify-between gap-5 transition-colors">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="w-11 h-11 rounded-xl bg-[#27C58A]/15 border border-[#27C58A]/35 flex items-center justify-center text-[#27C58A]">
                        <KeyRound className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-medium text-[#27C58A]">Employé & Stagiaire</span>
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-[#F4F6FF]">Rejoindre mon entreprise</h2>
                      <p className="text-xs sm:text-sm text-[#A3AEC7] mt-1.5 leading-relaxed">
                        Connectez votre compte une seule fois avec le code remis par votre employeur pour accéder à votre portail personnel sur téléphone ou ordinateur.
                      </p>
                    </div>
                    <ul className="space-y-2 text-xs text-[#A3AEC7] pt-1">
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#27C58A] shrink-0 mt-0.5" />
                        <span>Pointage d'arrivée et de départ en un geste selon les horaires de l'entreprise</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#27C58A] shrink-0 mt-0.5" />
                        <span>Demandes de congés, permissions horaires et régularisations suivies en direct</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#27C58A] shrink-0 mt-0.5" />
                        <span>Annonces de l'entreprise, alertes salaires, convocations, contrat et fichiers</span>
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError('');
                      setMode('join');
                    }}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#10172D] hover:bg-[#151E38] border border-[#27C58A]/60 text-[#F4F6FF] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4 text-[#27C58A]" />
                    <span>J'ai un code d'accès entreprise</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Mode Rejoindre une entreprise (Étape 1 : Recherche entreprise -> Étape 2 : Code personnel) */}
          {mode === 'join' && (
            <div className="max-w-lg mx-auto rounded-2xl bg-[#090E22] border border-[#293451] p-5 sm:p-7 space-y-5 shadow-2xl">
              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-[#27C58A]/15 border border-[#27C58A]/35 flex items-center justify-center text-[#27C58A] shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg sm:text-xl font-semibold text-[#F4F6FF]">
                    Rejoindre mon entreprise
                  </h1>
                  <p className="text-xs sm:text-sm text-[#A3AEC7] mt-1">
                    Recherchez d'abord votre entreprise, puis saisissez le code personnel remis par votre responsable.
                  </p>
                </div>
              </div>

              {localError && (
                <div className="p-3 rounded-xl bg-[#F16B78]/12 border border-[#F16B78]/40 text-xs text-[#F16B78]">
                  {localError}
                </div>
              )}

              <form onSubmit={handleJoin} className="space-y-4">
                {/* Étape 1 : Recherche et sélection de l'entreprise */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F4F6FF]">1. Votre entreprise</span>
                    {selectedCompany && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCompany(null);
                          setLocalError('');
                        }}
                        className="text-[11px] text-[#8DA0FF] hover:text-white cursor-pointer inline-flex items-center gap-1"
                      >
                        <X className="w-3 h-3" />
                        <span>Changer d'entreprise</span>
                      </button>
                    )}
                  </div>

                  {selectedCompany ? (
                    <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#27C58A]/50 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#27C58A]/15 border border-[#27C58A]/35 flex items-center justify-center text-[#27C58A] shrink-0">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F4F6FF] truncate">{selectedCompany.name}</div>
                          <div className="text-[11px] text-[#A3AEC7] flex items-center gap-1 truncate">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>
                              {[selectedCompany.city, selectedCompany.country].filter(Boolean).join(', ') || 'Entreprise enregistrée'}
                            </span>
                          </div>
                        </div>
                      </div>
                      <CheckCircle2 className="w-5 h-5 text-[#27C58A] shrink-0" />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#6E7CA0] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          autoFocus
                          value={companyQuery}
                          onChange={(e) => {
                            setCompanyQuery(e.target.value);
                            setLocalError('');
                          }}
                          placeholder="Tapez le nom de votre entreprise (ex : DKD Technologies)..."
                          className={`${hrInputClass} h-11 pl-9`}
                        />
                      </div>

                      {companyQuery.trim().length > 0 && companyQuery.trim().length < 2 && (
                        <p className="text-[11px] text-[#6E7CA0]">Saisissez au moins 2 lettres pour lancer la recherche.</p>
                      )}

                      {companySearching && (
                        <div className="p-3 rounded-xl bg-[#10172D] border border-[#293451] text-xs text-[#A3AEC7]">
                          Recherche d'entreprises en cours...
                        </div>
                      )}

                      {!companySearching && companyResults.length > 0 && (
                        <div className="rounded-xl bg-[#050817] border border-[#293451] divide-y divide-[#293451]/70 max-h-56 overflow-y-auto studyhr-scroll">
                          {companyResults.map((comp) => (
                            <button
                              key={comp.id}
                              type="button"
                              onClick={() => {
                                setSelectedCompany(comp);
                                setLocalError('');
                              }}
                              className="w-full text-left px-3.5 py-3 hover:bg-[#10172D] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-lg bg-[#435BFF]/15 border border-[#435BFF]/30 flex items-center justify-center text-[#8DA0FF] shrink-0">
                                  <Building2 className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-semibold text-[#F4F6FF] truncate">{comp.name}</div>
                                  <div className="text-[11px] text-[#6E7CA0] truncate">
                                    {[comp.city, comp.country].filter(Boolean).join(' · ') || 'Entreprise enregistrée'}
                                  </div>
                                </div>
                              </div>
                              <span className="text-[11px] font-medium text-[#27C58A] shrink-0">Choisir</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {!companySearching && companySearchDone && companyResults.length === 0 && (
                        <div className="p-3 rounded-xl bg-[#10172D] border border-[#293451] text-xs text-[#A3AEC7]">
                          Aucune entreprise trouvée pour « <strong className="text-[#F4F6FF]">{companyQuery.trim()}</strong> ». Vérifiez le nom exact auprès de votre employeur.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Étape 2 : Code personnel lié à l'entreprise choisie */}
                <div className={`space-y-2 transition-opacity ${selectedCompany ? 'opacity-100' : 'opacity-45 pointer-events-none'}`}>
                  <Field
                    label="2. Code d'accès personnel"
                    required
                    hint="Format : SHR-XXXX-XXXX-XXXX · Code unique valable uniquement pour cette entreprise"
                  >
                    <input
                      required
                      type="text"
                      disabled={!selectedCompany}
                      value={accessCode}
                      onChange={(e) => formatCodeInput(e.target.value)}
                      placeholder="Ex : SHR-4K7M-9P2Q-6W8N"
                      className={`${hrInputClass} h-12 text-center font-mono text-sm sm:text-base tracking-[0.14em] uppercase`}
                    />
                  </Field>
                </div>

                <div className="p-3 rounded-xl bg-[#10172D] border border-[#293451] flex items-start gap-2.5 text-xs text-[#A3AEC7]">
                  <ShieldCheck className="w-4 h-4 text-[#27C58A] shrink-0 mt-0.5" />
                  <span>
                    Votre code est vérifié pour l'entreprise sélectionnée, lié une seule fois à votre compte, puis désactivé automatiquement.
                  </span>
                </div>

                <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError('');
                      if (initialMode === 'choose') setMode('choose');
                      else onBack();
                    }}
                    className={`${hrBtnSecondary} w-full sm:w-auto min-h-[44px]`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !selectedCompany || accessCode.trim().length < 8}
                    className="flex-1 min-h-[44px] px-4 rounded-lg bg-[#27C58A] hover:bg-[#22B07B] text-[#050817] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <span>{busy ? 'Vérification en cours...' : 'Valider et accéder à mon portail'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Mode Création Entreprise */}
          {mode === 'create' && (
            <div className="max-w-xl mx-auto rounded-2xl bg-[#090E22] border border-[#293451] p-5 sm:p-7 space-y-5 shadow-2xl">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-[#10172D] border border-[#293451] flex items-center justify-center shrink-0">
                  <StudyHr3DIcon size={36} />
                </div>
                <div>
                  <h1 className="text-lg sm:text-xl font-semibold text-[#F4F6FF]">
                    Créer l'espace de votre entreprise
                  </h1>
                  <p className="text-xs sm:text-sm text-[#A3AEC7] mt-0.5">
                    Configurez votre société en quelques secondes. Vous pourrez ensuite enregistrer vos collaborateurs et leur remettre leurs codes d'accès.
                  </p>
                </div>
              </div>

              {localError && (
                <div className="p-3 rounded-xl bg-[#F16B78]/12 border border-[#F16B78]/40 text-xs text-[#F16B78]">
                  {localError}
                </div>
              )}

              <form onSubmit={handleCreate} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Field label="Nom de l'entreprise" required>
                    <input
                      required
                      value={orgForm.name}
                      onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                      placeholder="Ex : DKD Technologies SARL"
                      className={hrInputClass}
                    />
                  </Field>
                  <Field label="Raison sociale">
                    <input
                      value={orgForm.legalName}
                      onChange={(e) => setOrgForm({ ...orgForm, legalName: e.target.value })}
                      placeholder="Nom juridique officiel"
                      className={hrInputClass}
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <Field label="Pays">
                    <input
                      value={orgForm.country}
                      onChange={(e) => setOrgForm({ ...orgForm, country: e.target.value })}
                      className={hrInputClass}
                    />
                  </Field>
                  <Field label="Ville siège">
                    <input
                      value={orgForm.city}
                      onChange={(e) => setOrgForm({ ...orgForm, city: e.target.value })}
                      className={hrInputClass}
                    />
                  </Field>
                  <Field label="Devise">
                    <select
                      value={orgForm.currency}
                      onChange={(e) => setOrgForm({ ...orgForm, currency: e.target.value })}
                      className={hrInputClass}
                    >
                      <option value="XOF">XOF (FCFA)</option>
                      <option value="XAF">XAF (FCFA)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="USD">USD ($)</option>
                      <option value="MAD">MAD</option>
                      <option value="CAD">CAD</option>
                    </select>
                  </Field>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Field label="Fuseau horaire">
                    <input
                      value={orgForm.timezone}
                      onChange={(e) => setOrgForm({ ...orgForm, timezone: e.target.value })}
                      className={hrInputClass}
                    />
                  </Field>
                  <Field label="Préfixe matricule">
                    <input
                      value={orgForm.matriculePrefix}
                      onChange={(e) => setOrgForm({ ...orgForm, matriculePrefix: e.target.value })}
                      className={hrInputClass}
                    />
                  </Field>
                </div>
                <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError('');
                      if (initialMode === 'choose') setMode('choose');
                      else onBack();
                    }}
                    className={`${hrBtnSecondary} w-full sm:w-auto min-h-[44px]`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 min-h-[44px] rounded-lg bg-[#435BFF] hover:bg-[#5268FF] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {busy ? 'Initialisation sécurisée...' : 'Créer l\'espace de mon entreprise'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
