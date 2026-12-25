/**
 * StudyCloud — NoteFlow Établissements (Shell Logiciel Unifié & Annuaire 3D)
 * - Mode Clair haute lisibilité (bordures nettes, boutons sombres/noirs)
 * - Mode Sombre Noir pur (bouton dédié inspiré d'Espace Cloud Pro)
 * - Vue Annuaire : Cartes d'établissements 3D tactiles (modèle NoteFlow)
 * - Vue Espace École : Barre latérale gauche structurée + En-tête + Zone principale
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  FileSpreadsheet,
  GraduationCap,
  Inbox,
  Loader2,
  MapPin,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  createSchoolSpace,
  fetchSchoolWorkspace,
  listMySchoolSpaces,
  resolveNoteFlowMediaUrl,
  type SchoolSpaceSummary,
  type SchoolWorkspaceResponse,
} from '../../../services/noteflowSchoolsApi';
import {
  formatRoleLabelFr,
  getBrandDarkBorder,
  getNfTokens,
  SCHOOL_BRAND_COLORS,
  useNoteFlowSchoolTheme,
} from './noteflowSchoolTheme';

const ACTIVE_SCHOOL_STORAGE_KEY = 'studycloud_noteflow_active_school_id';
const ACTIVE_SCHOOL_EVENT = 'studycloud:noteflow-active-school-change';

export function getSavedActiveSchoolId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_SCHOOL_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setSavedActiveSchoolId(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(ACTIVE_SCHOOL_STORAGE_KEY, id);
    else window.localStorage.removeItem(ACTIVE_SCHOOL_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(ACTIVE_SCHOOL_EVENT, { detail: { schoolId: id } }));
  } catch {}
}

/**
 * Bouton dédié Mode Sombre Noir / Mode Clair (visible dans l'en-tête de chaque vue)
 */
export const NoteFlowThemeToggleButton: React.FC<{
  isBlack: boolean;
  onToggle: () => void;
  compact?: boolean;
}> = ({ isBlack, onToggle, compact = false }) => {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={isBlack ? 'Passer en mode clair' : 'Activer le mode sombre noir'}
      aria-label={isBlack ? 'Passer en mode clair' : 'Activer le mode sombre noir'}
      className={`h-8 ${compact ? 'w-8 px-0 justify-center' : 'px-2.5 sm:px-3 gap-1.5'} rounded-lg border text-xs font-bold inline-flex items-center transition cursor-pointer shrink-0 active:scale-95 ${
        isBlack
          ? 'bg-[#171c26] hover:bg-[#222938] border-[#475569] text-amber-300 shadow-xs'
          : 'bg-[#0a0c10] hover:bg-black border-black text-white shadow-xs'
      }`}
    >
      {isBlack ? (
        <>
          <Sun className="w-3.5 h-3.5 shrink-0 text-amber-300" />
          {!compact && <span className="hidden sm:inline whitespace-nowrap nf-preserve-color">Mode clair</span>}
        </>
      ) : (
        <>
          <Moon className="w-3.5 h-3.5 shrink-0 text-white" />
          {!compact && <span className="hidden sm:inline whitespace-nowrap nf-preserve-color">Mode noir</span>}
        </>
      )}
    </button>
  );
};

export interface SchoolShellRenderProps {
  workspace: SchoolWorkspaceResponse;
  schools: SchoolSpaceSummary[];
  isBlack: boolean;
  toggleBlack: () => void;
  refreshWorkspace: () => Promise<void>;
  refreshSchools: () => Promise<void>;
  openCreateSchoolModal: () => void;
  exitToDirectory: () => void;
  selectSchool: (schoolId: string) => void;
}

interface SchoolWorkspaceShellProps {
  sectionTitle: string;
  sectionSubtitle?: string;
  /** Permet de rester sur l'annuaire 3D des écoles avant d'entrer (par défaut vrai sur l'onglet École si aucune sélection) */
  allowDirectoryView?: boolean;
  /** Contenu personnalisé dans la barre latérale gauche (ex: Niveaux, Filtres profs, Arbre classes...) */
  renderSidebar?: (props: SchoolShellRenderProps & { closeMobileSidebar: () => void }) => React.ReactNode;
  /** Fil d'Ariane personnalisé dans la barre supérieure */
  renderBreadcrumb?: (props: SchoolShellRenderProps) => React.ReactNode;
  /** Action principale à droite de la barre supérieure */
  renderTopRightAction?: (props: SchoolShellRenderProps) => React.ReactNode;
  /** Contenu principal à droite */
  children: (props: SchoolShellRenderProps) => React.ReactNode;
}

export const SchoolWorkspaceShell: React.FC<SchoolWorkspaceShellProps> = ({
  sectionTitle,
  sectionSubtitle,
  allowDirectoryView = true,
  renderSidebar,
  renderBreadcrumb,
  renderTopRightAction,
  children,
}) => {
  const { isBlack, toggleBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const [schools, setSchools] = useState<SchoolSpaceSummary[]>([]);
  const [activeSchoolId, setActiveSchoolId] = useState<string | null>(() => getSavedActiveSchoolId());
  const [inDirectory, setInDirectory] = useState<boolean>(() => !getSavedActiveSchoolId() && allowDirectoryView);
  const [workspace, setWorkspace] = useState<SchoolWorkspaceResponse | null>(null);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [loadingWorkspace, setLoadingWorkspace] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [directorySearch, setDirectorySearch] = useState<string>('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  // Modale de création d'établissement
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    shortName: '',
    motto: '',
    country: "Côte d'Ivoire",
    city: '',
    district: '',
    address: '',
    phone: '',
    email: '',
    ministryCode: '',
    activeAcademicYear: '2026 - 2027',
    gradingScale: 20,
    brandColor: '#0051c3',
    seedDefaultStructure: true,
    logoBase64: '' as string,
  });
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const loadSchools = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const list = await listMySchoolSpaces();
      setSchools(list);
      setActiveSchoolId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        if (!allowDirectoryView && list.length > 0) {
          setSavedActiveSchoolId(list[0].id);
          return list[0].id;
        }
        return list.length > 0 ? prev : null;
      });
    } catch (e: any) {
      setError(e?.message || 'Impossible de charger vos espaces établissement.');
    } finally {
      setLoadingList(false);
    }
  }, [allowDirectoryView]);

  const loadWorkspace = useCallback(async (schoolId: string | null) => {
    if (!schoolId) {
      setWorkspace(null);
      return;
    }
    setLoadingWorkspace(true);
    setError(null);
    try {
      const data = await fetchSchoolWorkspace(schoolId);
      setWorkspace(data);
    } catch (e: any) {
      setError(e?.message || "Impossible de charger l'espace de cet établissement.");
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    loadSchools();
  }, [loadSchools]);

  useEffect(() => {
    if (!inDirectory && activeSchoolId) {
      loadWorkspace(activeSchoolId);
    }
  }, [activeSchoolId, inDirectory, loadWorkspace]);

  // Synchronisation de l'école active entre les onglets
  useEffect(() => {
    const onActiveChange = (ev: Event) => {
      const nextId = (ev as CustomEvent<{ schoolId?: string | null }>).detail?.schoolId ?? getSavedActiveSchoolId();
      setActiveSchoolId(nextId);
      if (nextId) setInDirectory(false);
    };
    window.addEventListener(ACTIVE_SCHOOL_EVENT, onActiveChange);
    return () => window.removeEventListener(ACTIVE_SCHOOL_EVENT, onActiveChange);
  }, []);

  const handleSelectSchool = useCallback((id: string) => {
    setActiveSchoolId(id);
    setSavedActiveSchoolId(id);
    setInDirectory(false);
    setMobileSidebarOpen(false);
  }, []);

  const handleExitToDirectory = useCallback(() => {
    setInDirectory(true);
    setMobileSidebarOpen(false);
  }, []);

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setCreateError('Format de logo invalide. Utilisez une image PNG, JPG, WebP ou GIF.');
      return;
    }
    if (file.size > 600 * 1024) {
      setCreateError('Le logo ne doit pas dépasser 600 Ko.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCreateError(null);
      setForm((prev) => ({ ...prev, logoBase64: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const resetCreateForm = () => {
    setForm({
      name: '',
      shortName: '',
      motto: '',
      country: "Côte d'Ivoire",
      city: '',
      district: '',
      address: '',
      phone: '',
      email: '',
      ministryCode: '',
      activeAcademicYear: '2026 - 2027',
      gradingScale: 20,
      brandColor: '#0051c3',
      seedDefaultStructure: true,
      logoBase64: '',
    });
    setCreateError(null);
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setCreateError("Veuillez saisir le nom officiel de l'établissement.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const { school } = await createSchoolSpace({
        name: form.name.trim(),
        shortName: form.shortName.trim() || undefined,
        motto: form.motto.trim() || undefined,
        country: form.country.trim() || undefined,
        city: form.city.trim() || undefined,
        district: form.district.trim() || undefined,
        address: form.address.trim() || undefined,
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        ministryCode: form.ministryCode.trim() || undefined,
        activeAcademicYear: form.activeAcademicYear.trim() || '2026 - 2027',
        gradingScale: Number(form.gradingScale) || 20,
        brandColor: form.brandColor,
        seedDefaultStructure: form.seedDefaultStructure,
        logoBase64: form.logoBase64 || null,
      });
      setCreateOpen(false);
      resetCreateForm();
      await loadSchools();
      handleSelectSchool(school.id);
    } catch (err: any) {
      setCreateError(err?.message || "Erreur lors de la création de l'établissement.");
    } finally {
      setCreating(false);
    }
  };

  const filteredDirectorySchools = schools.filter((s) => {
    const q = directorySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.shortName || '').toLowerCase().includes(q) ||
      (s.schoolCode || '').toLowerCase().includes(q) ||
      (s.city || '').toLowerCase().includes(q)
    );
  });

  // =========================================================================
  // MODALE DE CRÉATION D'ÉTABLISSEMENT (Portail propre, structuré, lignes nettes)
  // =========================================================================
  const createSchoolModal =
    createOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[100040] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
            onClick={() => !creating && setCreateOpen(false)}
          >
            <div
              className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-full max-w-2xl max-h-[92vh] rounded-2xl overflow-hidden flex flex-col ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* En-tête modale */}
              <div className={`px-5 py-4 flex items-center justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-black shrink-0 border-2 border-black/15 shadow-xs"
                    style={{ backgroundColor: form.brandColor }}
                  >
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className={`text-sm sm:text-base font-extrabold tracking-tight ${tk.heading}`}>
                      Créer un espace établissement
                    </h2>
                    <p className={`text-xs ${tk.muted} truncate`}>
                      Configurez l’identité officielle, la couleur, le logo et la rentrée scolaire.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !creating && setCreateOpen(false)}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${tk.btnSecondary}`}
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Corps formulaire */}
              <form onSubmit={handleCreateSchool} className="flex-1 overflow-y-auto p-5 space-y-5">
                {createError && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      isBlack
                        ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]'
                        : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{createError}</span>
                  </div>
                )}

                {/* Aperçu 3D en direct + Logo + Couleur */}
                <div className={`rounded-xl border p-4 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-center ${tk.cardMuted}`}>
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      onClick={() => logoInputRef.current?.click()}
                      className="w-16 h-16 rounded-2xl border-2 border-b-4 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer transition hover:scale-[1.03]"
                      style={{
                        backgroundColor: form.logoBase64 ? '#ffffff' : form.brandColor,
                        borderColor: getBrandDarkBorder(form.brandColor),
                      }}
                      title="Cliquer pour importer le logo de l'établissement"
                    >
                      {form.logoBase64 ? (
                        <img src={form.logoBase64} alt="Logo" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-white font-black text-lg tracking-wider">
                          {(form.shortName || form.name || 'EC').trim().slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className={`text-sm font-extrabold truncate ${tk.heading}`}>
                        {form.name.trim() || 'Nom de votre établissement'}
                      </div>
                      <div className={`text-xs truncate ${tk.muted} mt-0.5`}>
                        {[form.city.trim(), form.country.trim()].filter(Boolean).join(', ') || 'Ville, Pays'} · Rentrée{' '}
                        <span className="font-bold tabular-nums">{form.activeAcademicYear || '2026 - 2027'}</span>
                      </div>
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className={`h-7 px-2.5 rounded-lg text-[11px] inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{form.logoBase64 ? 'Changer le logo' : 'Importer un logo'}</span>
                        </button>
                        {form.logoBase64 && (
                          <button
                            type="button"
                            onClick={() => setForm((p) => ({ ...p, logoBase64: '' }))}
                            className={`h-7 px-2 rounded-lg text-[11px] ${tk.btnDanger}`}
                          >
                            Retirer
                          </button>
                        )}
                      </div>
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoFile}
                        className="hidden"
                      />
                    </div>
                  </div>

                  {/* Palette couleurs */}
                  <div className="space-y-1.5">
                    <div className={`text-[10.5px] font-bold uppercase tracking-wider ${tk.muted}`}>
                      Couleur officielle
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {SCHOOL_BRAND_COLORS.map((c) => {
                        const selected = form.brandColor === c.hex;
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => setForm((p) => ({ ...p, brandColor: c.hex }))}
                            title={c.label}
                            className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center cursor-pointer transition ${
                              selected
                                ? isBlack
                                  ? 'border-white scale-110 ring-2 ring-blue-400'
                                  : 'border-black scale-110 ring-2 ring-slate-400'
                                : 'border-black/20 hover:scale-105'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          >
                            {selected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Section 1 : Identité */}
                <div className="space-y-3">
                  <div className={`text-[11px] font-extrabold uppercase tracking-wider pb-1.5 border-b ${tk.border} ${tk.muted}`}>
                    1. Identité officielle
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>
                        Nom complet de l'établissement <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={form.name}
                        onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                        placeholder="Ex : Lycée Moderne d'Excellence d'Abidjan"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Sigle / Abréviation</label>
                      <input
                        type="text"
                        value={form.shortName}
                        onChange={(e) => setForm((p) => ({ ...p, shortName: e.target.value }))}
                        placeholder="Ex : LMEA"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Devise / Slogan officiel</label>
                      <input
                        type="text"
                        value={form.motto}
                        onChange={(e) => setForm((p) => ({ ...p, motto: e.target.value }))}
                        placeholder="Ex : Discipline · Travail · Réussite"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Code Ministère / DREN</label>
                      <input
                        type="text"
                        value={form.ministryCode}
                        onChange={(e) => setForm((p) => ({ ...p, ministryCode: e.target.value }))}
                        placeholder="Ex : DREN-ABJ-041"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 2 : Localisation & Contacts */}
                <div className="space-y-3">
                  <div className={`text-[11px] font-extrabold uppercase tracking-wider pb-1.5 border-b ${tk.border} ${tk.muted}`}>
                    2. Localisation & Coordonnées
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Pays</label>
                      <input
                        type="text"
                        value={form.country}
                        onChange={(e) => setForm((p) => ({ ...p, country: e.target.value }))}
                        placeholder="Côte d'Ivoire"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Ville</label>
                      <input
                        type="text"
                        value={form.city}
                        onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                        placeholder="Abidjan"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Commune / Quartier</label>
                      <input
                        type="text"
                        value={form.district}
                        onChange={(e) => setForm((p) => ({ ...p, district: e.target.value }))}
                        placeholder="Cocody"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Téléphone Direction</label>
                      <input
                        type="text"
                        value={form.phone}
                        onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                        placeholder="+225 07 00 00 00 00"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Email officiel</label>
                      <input
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                        placeholder="direction@ecole.edu"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-medium ${tk.input}`}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3 : Paramètres scolaires */}
                <div className="space-y-3">
                  <div className={`text-[11px] font-extrabold uppercase tracking-wider pb-1.5 border-b ${tk.border} ${tk.muted}`}>
                    3. Rentrée scolaire & Barème
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Année scolaire active</label>
                      <input
                        type="text"
                        value={form.activeAcademicYear}
                        onChange={(e) => setForm((p) => ({ ...p, activeAcademicYear: e.target.value }))}
                        placeholder="2026 - 2027"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-semibold tabular-nums ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Barème de notation</label>
                      <select
                        value={form.gradingScale}
                        onChange={(e) => setForm((p) => ({ ...p, gradingScale: Number(e.target.value) }))}
                        className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                      >
                        <option value={20}>Sur 20 (/20)</option>
                        <option value={100}>Sur 100 (/100)</option>
                        <option value={10}>Sur 10 (/10)</option>
                      </select>
                    </div>
                  </div>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${tk.cardMuted}`}
                  >
                    <input
                      type="checkbox"
                      checked={form.seedDefaultStructure}
                      onChange={(e) => setForm((p) => ({ ...p, seedDefaultStructure: e.target.checked }))}
                      className="mt-0.5 w-4 h-4 accent-[#0051c3] cursor-pointer"
                    />
                    <div className="text-xs">
                      <div className={`font-bold ${tk.heading}`}>
                        Pré-remplir la structure standard (6ème à Terminale, 3 trimestres, matières principales)
                      </div>
                      <div className={`${tk.muted} mt-0.5`}>
                        Vous pourrez renommer, ajouter ou supprimer librement chaque niveau, classe et matière ensuite.
                      </div>
                    </div>
                  </label>
                </div>

                {/* Pied de modale */}
                <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2.5`}>
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => setCreateOpen(false)}
                    className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={creating || !form.name.trim()}
                    className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-2 ${tk.btnPrimary}`}
                  >
                    {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4 stroke-[2.5]" />}
                    <span>{creating ? 'Création en cours...' : "Créer l'établissement"}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )
      : null;

  // =========================================================================
  // ÉCRAN 1 : ANNUAIRE 3D DES ÉTABLISSEMENTS (si aucune école ouverte ou retour annuaire)
  // =========================================================================
  const showDirectory = !loadingList && (schools.length === 0 || (allowDirectoryView && inDirectory) || !activeSchoolId);

  if (loadingList) {
    return (
      <div className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} flex-1 flex flex-col h-full min-h-0 ${tk.canvas}`}>
        <div className={`h-12 border-b px-4 sm:px-6 flex items-center justify-between ${tk.topbar}`}>
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <Building2 className="w-4 h-4" />
            <span>{sectionTitle}</span>
          </div>
          <NoteFlowThemeToggleButton isBlack={isBlack} onToggle={toggleBlack} />
        </div>
        <div className="flex-1 flex items-center justify-center p-6">
          <div className={`px-6 py-5 rounded-xl border flex items-center gap-3 text-xs font-bold ${tk.card}`}>
            <Loader2 className="w-4 h-4 animate-spin text-[#0051c3]" />
            <span>Chargement de vos espaces établissement...</span>
          </div>
        </div>
        {createSchoolModal}
      </div>
    );
  }

  if (showDirectory) {
    return (
      <div className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} flex-1 flex flex-col h-full min-h-0 overflow-hidden ${tk.canvas}`}>
        {/* Barre supérieure de l'annuaire */}
        <header className={`h-12 shrink-0 border-b px-3 sm:px-6 flex items-center justify-between gap-2 ${tk.topbar}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                isBlack ? 'bg-[#161b26] border-[#3a4458] text-blue-400' : 'bg-[#0a0c10] border-black text-white'
              }`}
            >
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className={`text-sm font-extrabold tracking-tight truncate ${tk.heading}`}>
                {sectionTitle}
              </h1>
            </div>
            <span
              className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold tabular-nums ${
                isBlack
                  ? 'bg-[#151a24] border-[#343e52] text-slate-200'
                  : 'bg-slate-100 border-slate-300 text-slate-700'
              }`}
            >
              {schools.length} établissement{schools.length > 1 ? 's' : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadSchools}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center ${tk.btnSecondary}`}
              title="Actualiser la liste"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <NoteFlowThemeToggleButton isBlack={isBlack} onToggle={toggleBlack} />
            <button
              type="button"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnPrimary}`}
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Nouvel établissement</span>
            </button>
          </div>
        </header>

        {/* Sous-barre titre + recherche */}
        <div className={`shrink-0 border-b px-3 sm:px-8 py-3.5 ${tk.subheader}`}>
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className={`text-base sm:text-lg font-extrabold tracking-tight ${tk.heading}`}>
                Mes espaces établissements officiels
              </h2>
              <p className={`text-xs mt-0.5 ${tk.muted}`}>
                {sectionSubtitle ||
                  'Sélectionnez un établissement pour gérer ses niveaux, classes, matières, professeurs, réceptions de notes et exports officiels.'}
              </p>
            </div>
            {schools.length > 0 && (
              <div className="relative w-full sm:w-64 shrink-0">
                <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${tk.muted}`} />
                <input
                  type="text"
                  value={directorySearch}
                  onChange={(e) => setDirectorySearch(e.target.value)}
                  placeholder="Rechercher une école, un code..."
                  className={`w-full h-8 pl-8 pr-7 rounded-lg text-xs font-medium ${tk.input}`}
                />
                {directorySearch && (
                  <button
                    type="button"
                    onClick={() => setDirectorySearch('')}
                    className={`absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer ${tk.muted}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Grille 3D des Établissements */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-8 py-5 pb-20 md:pb-8">
          <div className="max-w-6xl mx-auto space-y-4">
            {error && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                  isBlack ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]' : 'bg-red-50 border-red-300 text-red-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </span>
                <button type="button" onClick={loadSchools} className={`h-7 px-3 rounded-lg text-xs ${tk.btnSecondary}`}>
                  Réessayer
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Carte 3D pointillée d'ajout (identique au modèle NoteFlow) */}
              <button
                type="button"
                onClick={() => {
                  resetCreateForm();
                  setCreateOpen(true);
                }}
                className={`group min-h-[208px] rounded-2xl border-2 border-dashed p-5 flex flex-col items-center justify-center text-center transition-all duration-200 cursor-pointer hover:-translate-y-1 active:translate-y-0 ${
                  isBlack
                    ? 'border-[#475569] hover:border-white bg-[#0b0e14] hover:bg-[#111622] text-white'
                    : 'border-slate-400 hover:border-black bg-white hover:bg-slate-50 text-slate-900 shadow-xs'
                }`}
              >
                <div
                  className={`w-12 h-12 rounded-xl border-2 flex items-center justify-center mb-3 transition group-hover:scale-105 ${
                    isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black shadow-sm'
                  }`}
                >
                  <Plus className="w-6 h-6 stroke-[2.5]" />
                </div>
                <span className={`text-sm font-extrabold ${tk.heading}`}>Créer un établissement</span>
                <p className={`text-xs mt-1 max-w-[230px] leading-relaxed ${tk.muted}`}>
                  Nom, logo, niveaux, classes, matières, professeurs et collecte officielle des notes.
                </p>
              </button>

              {/* Cartes 3D des établissements existants */}
              {filteredDirectorySchools.map((s) => {
                const brand = s.brandColor || '#0051c3';
                const logoSrc = resolveNoteFlowMediaUrl(s.logoUrl);
                const pending = s.stats?.pendingCount ?? 0;
                const classesCount = s.stats?.classesCount ?? 0;
                const teachersCount = s.stats?.teachersCount ?? 0;

                return (
                  <div
                    key={s.id}
                    onClick={() => handleSelectSchool(s.id)}
                    className={`group relative rounded-2xl overflow-hidden flex flex-col justify-between min-h-[208px] cursor-pointer transition-all duration-200 hover:-translate-y-1 active:translate-y-0 ${tk.card3d}`}
                  >
                    {/* Bandeau couleur supérieure nette */}
                    <div className="h-2 w-full shrink-0" style={{ backgroundColor: brand }} />

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      {/* Ligne haute : Logo rond + Identité + Code */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-12 h-12 rounded-xl border-2 shrink-0 overflow-hidden flex items-center justify-center font-black text-sm shadow-xs ${
                              isBlack ? 'border-[#3a4458]' : 'border-slate-300'
                            }`}
                            style={{
                              backgroundColor: logoSrc ? '#ffffff' : brand,
                              color: '#ffffff',
                            }}
                          >
                            {logoSrc ? (
                              <img src={logoSrc} alt={s.name} className="w-full h-full object-cover" />
                            ) : (
                              <span>{(s.shortName || s.name).slice(0, 2).toUpperCase()}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <h3
                              className={`text-sm font-extrabold leading-snug line-clamp-2 transition-colors ${
                                isBlack
                                  ? 'text-white group-hover:text-blue-300'
                                  : 'text-slate-950 group-hover:text-[#0051c3]'
                              }`}
                            >
                              {s.name}
                            </h3>
                            <div className={`flex items-center gap-1.5 text-[11px] mt-1 ${tk.muted} truncate`}>
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                {[s.city, s.country].filter(Boolean).join(', ') || 'Localisation non définie'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Ligne métadonnées : Code + Année + Rôle */}
                      <div className="flex items-center flex-wrap gap-1.5 text-[10.5px] font-bold">
                        <span
                          className={`px-2 py-0.5 rounded border tabular-nums ${
                            isBlack
                              ? 'bg-[#080a0f] border-[#343e52] text-slate-200'
                              : 'bg-slate-100 border-slate-300 text-slate-800'
                          }`}
                        >
                          {s.schoolCode}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border tabular-nums ${
                            isBlack
                              ? 'bg-[#080a0f] border-[#343e52] text-slate-300'
                              : 'bg-slate-50 border-slate-300 text-slate-700'
                          }`}
                        >
                          {s.activeAcademicYear}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            isBlack
                              ? 'bg-blue-950/60 border-blue-700/60 text-blue-300'
                              : 'bg-blue-50 border-blue-300 text-blue-800'
                          }`}
                        >
                          {formatRoleLabelFr(s.myRole)}
                        </span>
                      </div>

                      {/* 3 compteurs séparés par des lignes nettes */}
                      <div
                        className={`grid grid-cols-3 border rounded-xl overflow-hidden divide-x ${tk.border} ${tk.divide} ${
                          isBlack ? 'bg-[#0a0c11]' : 'bg-slate-50'
                        }`}
                      >
                        <div className="px-2 py-2 text-center">
                          <div className={`text-xs font-extrabold tabular-nums ${tk.heading}`}>{classesCount}</div>
                          <div className={`text-[10px] font-semibold ${tk.muted}`}>Classes</div>
                        </div>
                        <div className="px-2 py-2 text-center">
                          <div className={`text-xs font-extrabold tabular-nums ${tk.heading}`}>{teachersCount}</div>
                          <div className={`text-[10px] font-semibold ${tk.muted}`}>Profs</div>
                        </div>
                        <div className="px-2 py-2 text-center">
                          <div
                            className={`text-xs font-extrabold tabular-nums ${
                              pending > 0 ? 'text-amber-500' : tk.heading
                            }`}
                          >
                            {pending}
                          </div>
                          <div className={`text-[10px] font-semibold ${tk.muted}`}>En attente</div>
                        </div>
                      </div>
                    </div>

                    {/* Pied de carte avec bordure franche */}
                    <div
                      className={`px-4 py-2.5 border-t flex items-center justify-between text-xs font-bold ${tk.border} ${
                        isBlack ? 'bg-[#0b0e14]' : 'bg-slate-50/90'
                      }`}
                    >
                      <span className={tk.muted}>Barème /{s.gradingScale || 20}</span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          isBlack ? 'text-blue-400 group-hover:text-blue-300' : 'text-[#0051c3]'
                        }`}
                      >
                        <span>Ouvrir l’espace</span>
                        <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {createSchoolModal}
      </div>
    );
  }

  // =========================================================================
  // ÉCRAN 2 : INTÉRIEUR D'UN ÉTABLISSEMENT (Architecture 2 colonnes NoteFlow)
  // =========================================================================
  const activeSchoolSummary = schools.find((s) => s.id === activeSchoolId) || workspace?.school || null;
  const activeLogo = resolveNoteFlowMediaUrl(workspace?.school.logoUrl || activeSchoolSummary?.logoUrl);
  const activeBrand = workspace?.school.brandColor || activeSchoolSummary?.brandColor || '#0051c3';

  const renderProps: SchoolShellRenderProps | null = workspace
    ? {
        workspace,
        schools,
        isBlack,
        toggleBlack,
        refreshWorkspace: async () => {
          await loadWorkspace(workspace.school.id);
        },
        refreshSchools: loadSchools,
        openCreateSchoolModal: () => {
          resetCreateForm();
          setCreateOpen(true);
        },
        exitToDirectory: handleExitToDirectory,
        selectSchool: handleSelectSchool,
      }
    : null;

  const renderLeftSidebarBody = (closeMobileSidebar: () => void) => (
    <div className="flex flex-col h-full min-h-0 select-none">
      {/* En-tête de la barre latérale : Retour Annuaire + Carte École */}
      <div className={`p-3 border-b space-y-2.5 shrink-0 ${tk.border}`}>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleExitToDirectory}
            className={`h-7 px-2 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${tk.btnSecondary}`}
            title="Retour à la liste de vos établissements"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Établissements</span>
          </button>

          <button
            type="button"
            onClick={() => {
              closeMobileSidebar();
              resetCreateForm();
              setCreateOpen(true);
            }}
            className={`w-7 h-7 rounded-md border flex items-center justify-center cursor-pointer ${tk.btnPrimary}`}
            title="Créer un autre établissement"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          </button>
        </div>

        {/* Sélecteur rapide d'école si plusieurs écoles */}
        {schools.length > 1 ? (
          <select
            value={activeSchoolId || ''}
            onChange={(e) => handleSelectSchool(e.target.value)}
            className={`w-full h-8 px-2.5 rounded-lg text-xs font-bold ${tk.input}`}
            aria-label="Changer d'établissement"
          >
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.schoolCode})
              </option>
            ))}
          </select>
        ) : null}

        {/* Carte d'identité compacte de l'école active */}
        <div
          className={`p-2.5 rounded-xl border flex items-center gap-2.5 ${
            isBlack ? 'bg-[#10141d] border-[#2f3747]' : 'bg-slate-50 border-slate-300'
          }`}
        >
          <div
            className="w-9 h-9 rounded-lg border overflow-hidden shrink-0 flex items-center justify-center text-white font-black text-xs"
            style={{
              backgroundColor: activeLogo ? '#ffffff' : activeBrand,
              borderColor: isBlack ? '#3a4458' : '#cbd5e1',
            }}
          >
            {activeLogo ? (
              <img src={activeLogo} alt={activeSchoolSummary?.name || ''} className="w-full h-full object-cover" />
            ) : (
              <span>{(activeSchoolSummary?.shortName || activeSchoolSummary?.name || 'EC').slice(0, 2).toUpperCase()}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className={`text-xs font-extrabold truncate ${tk.heading}`}>
              {workspace?.school.name || activeSchoolSummary?.name || 'Établissement'}
            </div>
            <div className={`text-[10.5px] font-semibold truncate flex items-center gap-1.5 mt-0.5 ${tk.muted}`}>
              <span className="tabular-nums">{workspace?.school.schoolCode || activeSchoolSummary?.schoolCode}</span>
              <span>·</span>
              <span>{formatRoleLabelFr(workspace?.myRole || activeSchoolSummary?.myRole)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Corps contextuel scrollable fourni par la vue active */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {renderProps && renderSidebar ? (
          renderSidebar({ ...renderProps, closeMobileSidebar })
        ) : (
          <div className="p-3 space-y-2">
            {workspace && (
              <div className={`p-3 rounded-xl border space-y-2 text-xs ${tk.cardMuted}`}>
                <div className="flex items-center justify-between">
                  <span className={tk.muted}>Rentrée</span>
                  <span className={`font-bold tabular-nums ${tk.heading}`}>{workspace.school.activeAcademicYear}</span>
                </div>
                <div className={`border-t pt-2 flex items-center justify-between ${tk.border}`}>
                  <span className={tk.muted}>Classes</span>
                  <span className={`font-bold tabular-nums ${tk.heading}`}>
                    {workspace.structure.filter((i) => i.kind === 'class').length}
                  </span>
                </div>
                <div className={`border-t pt-2 flex items-center justify-between ${tk.border}`}>
                  <span className={tk.muted}>Professeurs</span>
                  <span className={`font-bold tabular-nums ${tk.heading}`}>{workspace.teachers.length}</span>
                </div>
                <div className={`border-t pt-2 flex items-center justify-between ${tk.border}`}>
                  <span className={tk.muted}>Réceptions</span>
                  <span className={`font-bold tabular-nums ${tk.heading}`}>{workspace.submissions.length}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} flex flex-1 w-full h-full min-h-0 overflow-hidden ${tk.canvas}`}>
      {/* BARRE LATÉRALE DESKTOP (>= md) — Bordure droite bien visible */}
      <aside className={`hidden md:flex w-[252px] lg:w-[264px] shrink-0 flex-col border-r h-full min-h-0 z-20 ${tk.sidebar}`}>
        {renderLeftSidebarBody(() => {})}
      </aside>

      {/* TIROIR LATÉRAL MOBILE (< md) — au-dessus de la barre basse avec safe-area iPhone & Android */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`md:hidden fixed inset-0 z-[100040] flex transition-opacity duration-200 ${
              mobileSidebarOpen
                ? 'opacity-100 pointer-events-auto bg-black/65 backdrop-blur-[1.5px]'
                : 'opacity-0 pointer-events-none bg-black/0'
            }`}
            onClick={() => setMobileSidebarOpen(false)}
          >
            <div
              className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-[276px] max-w-[85vw] h-full border-r shadow-2xl pt-[env(safe-area-inset-top,0px)] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] transition-transform duration-200 ${tk.sidebar} ${
                mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {renderLeftSidebarBody(() => setMobileSidebarOpen(false))}
            </div>
          </div>,
          document.body
        )}

      {/* ZONE PRINCIPALE À DROITE */}
      <div className={`flex-1 flex flex-col min-w-0 h-full min-h-0 overflow-hidden ${tk.canvas}`}>
        {/* EN-TÊTE UNIFIÉ DU LOGICIEL */}
        <header className={`h-12 shrink-0 border-b px-3 sm:px-5 flex items-center justify-between gap-2 z-10 ${tk.topbar}`}>
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className={`md:hidden w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${tk.btnSecondary}`}
              aria-label="Ouvrir le panneau latéral"
            >
              <Menu className="w-4 h-4" />
            </button>

            {renderProps && renderBreadcrumb ? (
              renderBreadcrumb(renderProps)
            ) : (
              <nav className="flex items-center gap-1.5 text-xs min-w-0 overflow-hidden" aria-label="Fil d'Ariane">
                <button
                  type="button"
                  onClick={handleExitToDirectory}
                  className={`font-semibold truncate cursor-pointer hover:underline ${tk.muted}`}
                >
                  Établissements
                </button>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${tk.subtle}`} />
                <span className={`font-extrabold truncate ${tk.heading}`}>
                  {workspace?.school.name || activeSchoolSummary?.name || sectionTitle}
                </span>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 hidden sm:inline ${tk.subtle}`} />
                <span className={`font-semibold truncate hidden sm:inline ${tk.muted}`}>{sectionTitle}</span>
              </nav>
            )}
          </div>

          {/* Contrôles droite : Actualiser + Bouton Mode Sombre Noir + Action contextuelle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => activeSchoolId && loadWorkspace(activeSchoolId)}
              disabled={loadingWorkspace}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 ${tk.btnSecondary}`}
              title="Actualiser les données"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`} />
            </button>

            <NoteFlowThemeToggleButton isBlack={isBlack} onToggle={toggleBlack} />

            {renderProps && renderTopRightAction ? renderTopRightAction(renderProps) : null}
          </div>
        </header>

        {/* CONTENU DE LA VUE */}
        {loadingWorkspace && !workspace ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className={`px-6 py-5 rounded-xl border flex items-center gap-3 text-xs font-bold ${tk.card}`}>
              <Loader2 className="w-4 h-4 animate-spin text-[#0051c3]" />
              <span>Chargement de l’espace établissement...</span>
            </div>
          </div>
        ) : error && !workspace ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className={`max-w-md w-full rounded-2xl border p-6 text-center space-y-3 ${tk.card}`}>
              <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
              <div className={`text-sm font-extrabold ${tk.heading}`}>Erreur de chargement</div>
              <p className={`text-xs ${tk.muted}`}>{error}</p>
              <button
                type="button"
                onClick={() => activeSchoolId && loadWorkspace(activeSchoolId)}
                className={`h-8 px-4 rounded-lg text-xs ${tk.btnPrimary}`}
              >
                Réessayer
              </button>
            </div>
          </div>
        ) : renderProps ? (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">{children(renderProps)}</div>
        ) : null}
      </div>

      {createSchoolModal}
    </div>
  );
};
