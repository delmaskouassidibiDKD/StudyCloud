import React, { useState, useEffect, useCallback } from 'react';
import {
  Building2,
  Plus,
  RefreshCw,
  Upload,
  X,
  Check,
  Shield,
  MapPin,
  Sparkles,
  ChevronDown,
  AlertCircle,
} from 'lucide-react';
import {
  listMySchoolSpaces,
  fetchSchoolWorkspace,
  createSchoolSpace,
  resolveNoteFlowMediaUrl,
  type SchoolSpaceSummary,
  type SchoolWorkspaceResponse,
  type SchoolAdminRole,
} from '../../../services/noteflowSchoolsApi';

const ACTIVE_SCHOOL_STORAGE_KEY = 'studycloud_noteflow_active_school_id';

export function formatSchoolRoleLabel(role?: SchoolAdminRole | null): string {
  if (role === 'director') return 'Directeur';
  if (role === 'censor') return 'Censeur';
  if (role === 'secretary') return 'Secrétaire';
  return 'Membre';
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.readAsDataURL(file);
  });
}

interface SchoolWorkspaceShellProps {
  title: string;
  subtitle: string;
  children: (ctx: {
    schools: SchoolSpaceSummary[];
    workspace: SchoolWorkspaceResponse;
    refreshWorkspace: () => Promise<void>;
    refreshSchools: () => Promise<void>;
    openCreateModal: () => void;
  }) => React.ReactNode;
}

const BRAND_PRESETS = ['#00313d', '#0f3d56', '#1e3a5f', '#14532d', '#7c2d12', '#4c1d95', '#1f2937'];

export const SchoolWorkspaceShell: React.FC<SchoolWorkspaceShellProps> = ({
  title,
  subtitle,
  children,
}) => {
  const [schools, setSchools] = useState<SchoolSpaceSummary[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(() => {
    try {
      return localStorage.getItem(ACTIVE_SCHOOL_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [workspace, setWorkspace] = useState<SchoolWorkspaceResponse | null>(null);
  const [loadingSchools, setLoadingSchools] = useState(true);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [motto, setMotto] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [ministryCode, setMinistryCode] = useState('');
  const [activeAcademicYear, setActiveAcademicYear] = useState('2026 - 2027');
  const [gradingScale, setGradingScale] = useState(20);
  const [brandColor, setBrandColor] = useState('#00313d');
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoBase64, setLogoBase64] = useState<string | null>(null);
  const [seedDefaultStructure, setSeedDefaultStructure] = useState(true);

  const loadSchools = useCallback(async (preferredId?: string) => {
    setLoadingSchools(true);
    setError(null);
    try {
      const list = await listMySchoolSpaces();
      setSchools(list);
      setSelectedSchoolId((prev) => {
        const candidate = preferredId || prev;
        if (candidate && list.some((s) => s.id === candidate)) {
          try {
            localStorage.setItem(ACTIVE_SCHOOL_STORAGE_KEY, candidate);
          } catch {}
          return candidate;
        }
        const first = list[0]?.id || '';
        try {
          if (first) localStorage.setItem(ACTIVE_SCHOOL_STORAGE_KEY, first);
        } catch {}
        return first;
      });
    } catch (e: any) {
      setError(e?.message || 'Impossible de charger vos établissements.');
    } finally {
      setLoadingSchools(false);
    }
  }, []);

  const loadWorkspace = useCallback(async (schoolId: string) => {
    if (!schoolId) {
      setWorkspace(null);
      return;
    }
    setLoadingWorkspace(true);
    setError(null);
    try {
      const ws = await fetchSchoolWorkspace(schoolId);
      setWorkspace(ws);
    } catch (e: any) {
      setError(e?.message || "Impossible de charger l'espace établissement.");
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    loadSchools();
  }, [loadSchools]);

  useEffect(() => {
    if (selectedSchoolId) {
      loadWorkspace(selectedSchoolId);
    } else {
      setWorkspace(null);
    }
  }, [selectedSchoolId, loadWorkspace]);

  const handleSelectSchool = (id: string) => {
    setSelectedSchoolId(id);
    try {
      localStorage.setItem(ACTIVE_SCHOOL_STORAGE_KEY, id);
    } catch {}
  };

  const resetCreateForm = () => {
    setName('');
    setShortName('');
    setMotto('');
    setCountry('');
    setCity('');
    setDistrict('');
    setAddress('');
    setPhone('');
    setEmail('');
    setMinistryCode('');
    setActiveAcademicYear('2026 - 2027');
    setGradingScale(20);
    setBrandColor('#00313d');
    setLogoPreview(null);
    setLogoBase64(null);
    setSeedDefaultStructure(true);
    setCreateError(null);
  };

  const handleLogoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 600 * 1024) {
      setCreateError('Le logo ne doit pas dépasser 600 Ko (PNG, JPG ou WebP).');
      return;
    }
    try {
      const b64 = await fileToBase64(file);
      setLogoBase64(b64);
      setLogoPreview(URL.createObjectURL(file));
      setCreateError(null);
    } catch (err: any) {
      setCreateError(err?.message || 'Erreur lors de la lecture du logo.');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setCreateError("Veuillez saisir le nom complet de l'établissement.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const { school } = await createSchoolSpace({
        name: name.trim(),
        shortName: shortName.trim(),
        motto: motto.trim(),
        country: country.trim(),
        city: city.trim(),
        district: district.trim(),
        address: address.trim(),
        phone: phone.trim(),
        email: email.trim(),
        ministryCode: ministryCode.trim(),
        activeAcademicYear: activeAcademicYear.trim() || '2026 - 2027',
        gradingScale,
        brandColor,
        logoBase64,
        seedDefaultStructure,
      });
      setCreateOpen(false);
      resetCreateForm();
      await loadSchools(school.id);
      await loadWorkspace(school.id);
    } catch (err: any) {
      setCreateError(err?.message || "Impossible de créer l'espace établissement.");
    } finally {
      setCreating(false);
    }
  };

  const activeSchoolSummary = schools.find((s) => s.id === selectedSchoolId) || workspace?.school || null;
  const activeLogoUrl = resolveNoteFlowMediaUrl(workspace?.school?.logoUrl || activeSchoolSummary?.logoUrl);

  return (
    <div className="w-full h-full flex flex-col bg-[#f8fafc] dark:bg-[#0b1218] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top School Bar */}
      <div className="shrink-0 bg-white dark:bg-[#101a22] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            {activeLogoUrl ? (
              <img
                src={activeLogoUrl}
                alt={activeSchoolSummary?.name || 'École'}
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div
                className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-semibold text-sm shrink-0"
                style={{ backgroundColor: activeSchoolSummary?.brandColor || '#00313d' }}
              >
                <Building2 className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
                  {title}
                </h1>
                {workspace?.myRole && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300">
                    <Shield className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                    {formatSchoolRoleLabel(workspace.myRole)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {schools.length > 0 && (
              <div className="relative">
                <select
                  value={selectedSchoolId}
                  onChange={(e) => handleSelectSchool(e.target.value)}
                  aria-label="Sélectionner un établissement"
                  className="appearance-none bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-700 rounded-lg pl-3 pr-8 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 max-w-[230px] truncate cursor-pointer"
                >
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.activeAcademicYear})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
              </div>
            )}

            {selectedSchoolId && (
              <button
                type="button"
                onClick={() => loadWorkspace(selectedSchoolId)}
                disabled={loadingWorkspace}
                title="Actualiser les données"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${loadingWorkspace ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Nouvel établissement</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-7xl mx-auto">
          {error && (
            <div className="mb-4 flex items-center gap-2.5 px-4 py-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loadingSchools ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-xl bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 animate-pulse"
                  />
                ))}
              </div>
              <div className="h-64 rounded-xl bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 animate-pulse" />
            </div>
          ) : schools.length === 0 ? (
            <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-8 sm:p-12 text-center max-w-2xl mx-auto mt-6">
              <div className="w-14 h-14 rounded-xl bg-[#00313d]/10 dark:bg-teal-500/15 text-[#00313d] dark:text-teal-300 flex items-center justify-center mx-auto mb-4">
                <Building2 className="w-7 h-7" />
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
                Créez l&apos;espace officiel de votre établissement
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
                Centralisez les relevés de notes et moyennes de tous vos professeurs par année, niveau, classe et
                matière. Validez chaque envoi et générez en un clic vos tableaux consolidés pour l&apos;État.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left mb-7">
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-900 dark:text-white mb-1">1. Identité & Classes</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Logo, localisation, niveaux, classes, trimestres et matières.
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-900 dark:text-white mb-1">2. Professeurs & Liens</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Code secret personnel + lien de dépôt rapide pour chaque enseignant.
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-900 dark:text-white mb-1">3. Validation & État</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Contrôle Soumis / Validé / À corriger et exports officiels Excel, PDF, Word, CSV.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetCreateForm();
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#00313d] hover:bg-[#004455] text-white text-sm font-semibold transition-colors"
              >
                <Plus className="w-4 h-4" />
                Créer mon espace établissement
              </button>
            </div>
          ) : loadingWorkspace && !workspace ? (
            <div className="space-y-4">
              <div className="h-28 rounded-xl bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 animate-pulse" />
              <div className="h-80 rounded-xl bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 animate-pulse" />
            </div>
          ) : workspace ? (
            children({
              schools,
              workspace,
              refreshWorkspace: () => loadWorkspace(workspace.school.id),
              refreshSchools: () => loadSchools(workspace.school.id),
              openCreateModal: () => {
                resetCreateForm();
                setCreateOpen(true);
              },
            })
          ) : null}
        </div>
      </div>

      {/* Modal Création Espace École */}
      {createOpen && (
        <div className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#00313d] text-white flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Créer un espace établissement officiel
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Vous serez automatiquement enregistré comme Directeur principal.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
              {createError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200">
                  {createError}
                </div>
              )}

              {/* Logo + Brand color */}
              <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-800">
                <label className="relative w-16 h-16 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center overflow-hidden cursor-pointer hover:border-teal-600 transition-colors bg-white dark:bg-[#101a22] shrink-0">
                  {logoPreview ? (
                    <img src={logoPreview} alt="Logo" className="w-full h-full object-cover" />
                  ) : (
                    <Upload className="w-5 h-5 text-slate-400" />
                  )}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoPick} />
                </label>
                <div className="flex-1 min-w-[200px]">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                    Logo officiel de l&apos;école (optionnel, max 600 Ko)
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2.5">
                    Affiché sur le portail de dépôt des professeurs et dans votre espace direction.
                  </p>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 mr-1">Couleur :</span>
                    {BRAND_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setBrandColor(hex)}
                        className={`w-5 h-5 rounded-full flex items-center justify-center transition-transform ${
                          brandColor === hex ? 'ring-2 ring-offset-2 ring-teal-500 scale-110' : ''
                        }`}
                        style={{ backgroundColor: hex }}
                      >
                        {brandColor === hex && <Check className="w-3 h-3 text-white" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nom officiel de l&apos;établissement *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex : Lycée Moderne d'Abidjan"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Sigle / Abréviation
                  </label>
                  <input
                    type="text"
                    value={shortName}
                    onChange={(e) => setShortName(e.target.value)}
                    placeholder="Ex : LMA"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Année scolaire active
                  </label>
                  <input
                    type="text"
                    value={activeAcademicYear}
                    onChange={(e) => setActiveAcademicYear(e.target.value)}
                    placeholder="2026 - 2027"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Barème officiel
                  </label>
                  <select
                    value={gradingScale}
                    onChange={(e) => setGradingScale(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  >
                    <option value={20}>Sur 20 (/20)</option>
                    <option value={10}>Sur 10 (/10)</option>
                    <option value={100}>Sur 100 (/100)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Code Ministère / État
                  </label>
                  <input
                    type="text"
                    value={ministryCode}
                    onChange={(e) => setMinistryCode(e.target.value)}
                    placeholder="Ex : MEN-04582"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" /> Pays
                    </span>
                  </label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="Ex : Côte d'Ivoire"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Ville</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Ex : Abidjan"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Commune / Quartier
                  </label>
                  <input
                    type="text"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="Ex : Cocody"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Téléphone secrétariat
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+225 01 02 03 04 05"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email officiel
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="direction@etablissement.edu"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Adresse / Localisation précise
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Boulevard Latrille, Lot 14"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Devise de l&apos;école
                  </label>
                  <input
                    type="text"
                    value={motto}
                    onChange={(e) => setMotto(e.target.value)}
                    placeholder="Discipline • Travail • Excellence"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-900/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seedDefaultStructure}
                  onChange={(e) => setSeedDefaultStructure(e.target.checked)}
                  className="mt-0.5 rounded border-teal-400 text-teal-700 focus:ring-teal-600"
                />
                <div className="text-xs">
                  <div className="font-semibold text-teal-950 dark:text-teal-200 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" /> Pré-remplir la structure scolaire standard
                  </div>
                  <div className="text-teal-800/80 dark:text-teal-300/80">
                    Crée automatiquement les 3 trimestres et les matières de base (modifiables à tout moment).
                  </div>
                </div>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                >
                  {creating ? 'Création en cours...' : "Créer l'espace école"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
