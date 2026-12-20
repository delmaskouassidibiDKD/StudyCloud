/**
 * StudyCloud — NoteFlow Établissements : Onglet « Mes Envois » (Côté Professeur)
 * - Mode Clair haute lisibilité & Mode Sombre Noir pur (bouton dédié dans l'en-tête)
 * - Barre latérale gauche : mes écoles reliées + filtres d'envois + bouton Relier une école
 * - Cartes 3D tactiles pour les écoles reliées
 * - Modale structurée pour relier une école (par lien de dépôt collé OU par recherche d'école + code secret)
 * - Tableau borduré net de l'historique des transmissions avec retours de l'école et téléchargements
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  extractDropTokenFromInput,
  fetchTeacherLinkedSchools,
  fetchTeacherMySubmissions,
  resolveNoteFlowMediaUrl,
  searchRegisteredSchools,
  verifyTeacherSchoolAccess,
  type GradeSubmissionItem,
  type SchoolSpaceSummary,
  type SubmissionStatus,
  type TeacherLinkedSchool,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowThemeToggleButton } from './SchoolWorkspaceShell';
import {
  formatDateTimeFr,
  getNfTokens,
  useNoteFlowSchoolTheme,
} from './noteflowSchoolTheme';

interface TeacherMySubmissionsViewProps {
  initialDropToken?: string | null;
  onGoToDashboard?: () => void;
}

export const TeacherMySubmissionsView: React.FC<TeacherMySubmissionsViewProps> = ({
  initialDropToken,
  onGoToDashboard,
}) => {
  const { isBlack, toggleBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const [links, setLinks] = useState<TeacherLinkedSchool[]>([]);
  const [submissions, setSubmissions] = useState<GradeSubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Filtres
  const [selectedSchoolFilter, setSelectedSchoolFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SubmissionStatus>('all');
  const [search, setSearch] = useState('');

  // Modale de liaison à une école
  const [linkModalOpen, setLinkModalOpen] = useState(Boolean(initialDropToken));
  const [linkMode, setLinkMode] = useState<'link' | 'search'>(initialDropToken ? 'link' : 'search');
  const [dropLinkInput, setDropLinkInput] = useState(initialDropToken || '');
  const [schoolQuery, setSchoolQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SchoolSpaceSummary[]>([]);
  const [searchingSchools, setSearchingSchools] = useState(false);
  const [pickedSchool, setPickedSchool] = useState<SchoolSpaceSummary | null>(null);
  const [secretCode, setSecretCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((p) => (p?.text === text ? null : p)), 3800);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [l, s] = await Promise.all([fetchTeacherLinkedSchools(), fetchTeacherMySubmissions()]);
      setLinks(l);
      setSubmissions(s);
    } catch (e: any) {
      setError(e?.message || 'Impossible de charger vos écoles et transmissions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (initialDropToken) {
      setLinkMode('link');
      setDropLinkInput(initialDropToken);
      setLinkModalOpen(true);
    }
  }, [initialDropToken]);

  const handleSearchSchools = async () => {
    setSearchingSchools(true);
    setLinkError(null);
    try {
      const res = await searchRegisteredSchools(schoolQuery);
      setSearchResults(res);
    } catch (e: any) {
      setLinkError(e?.message || 'Recherche impossible.');
    } finally {
      setSearchingSchools(false);
    }
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretCode.trim()) {
      setLinkError("Veuillez saisir votre code secret fourni par l'école.");
      return;
    }
    const token = linkMode === 'link' ? extractDropTokenFromInput(dropLinkInput) : '';
    if (linkMode === 'link' && !token) {
      setLinkError("Collez le lien de dépôt complet ou le jeton envoyé par votre établissement.");
      return;
    }
    if (linkMode === 'search' && !pickedSchool) {
      setLinkError("Sélectionnez d'abord votre établissement dans les résultats.");
      return;
    }

    setVerifying(true);
    setLinkError(null);
    try {
      const res = await verifyTeacherSchoolAccess({
        dropToken: linkMode === 'link' ? token : undefined,
        schoolSpaceId: linkMode === 'search' ? pickedSchool?.id : undefined,
        secretCode: secretCode.trim(),
        rememberLink: true,
      });
      setLinkModalOpen(false);
      setSecretCode('');
      setDropLinkInput('');
      setPickedSchool(null);
      await loadData();
      showToast('success', `Connecté à ${res.school.name} en tant que ${res.teacher.fullName}.`);
    } catch (err: any) {
      setLinkError(err?.message || 'Code secret invalide ou lien expiré.');
    } finally {
      setVerifying(false);
    }
  };

  const filteredSubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (selectedSchoolFilter !== 'all' && s.schoolSpaceId !== selectedSchoolFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (s.schoolName || '').toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.subjectName.toLowerCase().includes(q) ||
        s.termLabel.toLowerCase().includes(q)
      );
    });
  }, [submissions, selectedSchoolFilter, statusFilter, search]);

  const counts = {
    all: submissions.length,
    submitted: submissions.filter((s) => s.status === 'submitted').length,
    validated: submissions.filter((s) => s.status === 'validated').length,
    needs_revision: submissions.filter((s) => s.status === 'needs_revision').length,
  };

  const renderStatus = (status: SubmissionStatus) => {
    if (status === 'validated') {
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold ${
            isBlack
              ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
              : 'bg-emerald-50 border-emerald-300 text-emerald-800'
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          Validé
        </span>
      );
    }
    if (status === 'needs_revision') {
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold ${
            isBlack ? 'bg-red-950/60 border-red-700 text-red-300' : 'bg-red-50 border-red-300 text-red-700'
          }`}
        >
          <AlertTriangle className="w-3 h-3" />
          À corriger
        </span>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold ${
          isBlack ? 'bg-amber-950/60 border-amber-700 text-amber-300' : 'bg-amber-50 border-amber-300 text-amber-800'
        }`}
      >
        <Clock className="w-3 h-3" />
        Soumis
      </span>
    );
  };

  const sidebarBody = (closeMobile: () => void) => (
    <div className="flex flex-col h-full min-h-0">
      <div className={`p-3 border-b space-y-2 shrink-0 ${tk.border}`}>
        <div className="flex items-center gap-2">
          <div
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
              isBlack ? 'bg-[#171c26] border-[#3a4458] text-blue-400' : 'bg-[#0a0c10] border-black text-white'
            }`}
          >
            <Send className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className={`text-xs font-extrabold truncate ${tk.heading}`}>Mes Envois École</div>
            <div className={`text-[10.5px] truncate ${tk.muted}`}>{links.length} établissement(s) relié(s)</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setLinkError(null);
            setLinkModalOpen(true);
            closeMobile();
          }}
          className={`w-full h-8 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 ${tk.btnPrimary}`}
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Relier une école</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        <div className="space-y-1">
          <div className={`px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
            Statut des envois
          </div>
          {(
            [
              { id: 'all', label: 'Tous mes envois', count: counts.all },
              { id: 'submitted', label: 'En attente de validation', count: counts.submitted },
              { id: 'validated', label: 'Validés par l’école', count: counts.validated },
              { id: 'needs_revision', label: 'Correction demandée', count: counts.needs_revision },
            ] as const
          ).map((r) => {
            const active = statusFilter === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setStatusFilter(r.id);
                  closeMobile();
                }}
                className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                  active
                    ? isBlack
                      ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                      : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                    : isBlack
                    ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                    : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                }`}
              >
                <span className="truncate">{r.label}</span>
                <span className="text-[10.5px] font-bold tabular-nums">{r.count}</span>
              </button>
            );
          })}
        </div>

        <div className={`pt-3 border-t space-y-1 ${tk.border}`}>
          <div className={`px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
            Filtrer par école
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedSchoolFilter('all');
              closeMobile();
            }}
            className={`w-full h-8 px-2.5 rounded-lg border text-xs text-left cursor-pointer ${
              selectedSchoolFilter === 'all'
                ? isBlack
                  ? 'bg-white text-black border-white font-bold'
                  : 'bg-[#0a0c10] text-white border-black font-bold'
                : tk.btnSecondary
            }`}
          >
            Toutes mes écoles
          </button>
          {links.map((lk) => {
            const active = selectedSchoolFilter === lk.school.id;
            return (
              <button
                key={lk.teacherId}
                type="button"
                onClick={() => {
                  setSelectedSchoolFilter(lk.school.id);
                  closeMobile();
                }}
                className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer ${
                  active
                    ? isBlack
                      ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                      : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                    : isBlack
                    ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                    : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                }`}
              >
                <span className="truncate">{lk.school.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {onGoToDashboard && (
        <div className={`p-2.5 border-t shrink-0 ${tk.border} ${isBlack ? 'bg-[#06070a]' : 'bg-slate-50'}`}>
          <button
            type="button"
            onClick={() => {
              closeMobile();
              onGoToDashboard();
            }}
            className={`w-full h-8 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-between cursor-pointer ${tk.btnSecondary}`}
          >
            <span className="truncate">Ouvrir mes cahiers de notes</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} flex flex-1 w-full h-full min-h-0 overflow-hidden ${tk.canvas}`}>
      <aside className={`hidden md:flex w-[252px] lg:w-[264px] shrink-0 flex-col border-r h-full min-h-0 z-20 ${tk.sidebar}`}>
        {sidebarBody(() => {})}
      </aside>

      {typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`md:hidden fixed inset-0 z-[100020] flex transition-opacity duration-200 ${
              mobileSidebarOpen ? 'opacity-100 pointer-events-auto bg-black/65' : 'opacity-0 pointer-events-none'
            }`}
            onClick={() => setMobileSidebarOpen(false)}
          >
            <div
              className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-[276px] max-w-[85vw] h-full border-r shadow-2xl transition-transform duration-200 ${tk.sidebar} ${
                mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {sidebarBody(() => setMobileSidebarOpen(false))}
            </div>
          </div>,
          document.body
        )}

      <div className={`flex-1 flex flex-col min-w-0 h-full min-h-0 overflow-hidden ${tk.canvas}`}>
        <header className={`h-12 shrink-0 border-b px-3 sm:px-5 flex items-center justify-between gap-2 ${tk.topbar}`}>
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className={`md:hidden w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${tk.btnSecondary}`}
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className={`text-sm font-extrabold truncate ${tk.heading}`}>
              Mes Envois aux Établissements
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center ${tk.btnSecondary}`}
              title="Actualiser"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <NoteFlowThemeToggleButton isBlack={isBlack} onToggle={toggleBlack} />
            <button
              type="button"
              onClick={() => {
                setLinkError(null);
                setLinkModalOpen(true);
              }}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnPrimary}`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Relier une école</span>
              <span className="sm:hidden">Relier</span>
            </button>
          </div>
        </header>

        {toast && (
          <div
            className={`shrink-0 px-4 sm:px-6 py-2 border-b text-xs font-bold flex items-center gap-2 ${
              toast.kind === 'success'
                ? isBlack
                  ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : isBlack
                ? 'bg-red-950/70 border-red-800 text-red-300'
                : 'bg-red-50 border-red-300 text-red-800'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-7 py-5 pb-20 md:pb-8">
          <div className="max-w-6xl mx-auto space-y-6">
            {error && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  isBlack ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]' : 'bg-red-50 border-red-300 text-red-800'
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Section 1 : Cartes 3D des écoles reliées */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className={`text-xs font-extrabold uppercase tracking-wider ${tk.muted}`}>
                  Établissements reliés à votre compte ({links.length})
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setLinkError(null);
                    setLinkModalOpen(true);
                  }}
                  className={`min-h-[128px] rounded-xl border-2 border-dashed p-4 flex flex-col items-center justify-center text-center cursor-pointer transition hover:-translate-y-0.5 ${
                    isBlack
                      ? 'border-[#475569] hover:border-white bg-[#0b0e14] hover:bg-[#121722]'
                      : 'border-slate-400 hover:border-black bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center mb-2 ${
                      isBlack ? 'bg-white text-black border-white' : 'bg-[#0a0c10] text-white border-black'
                    }`}
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <span className={`text-xs font-extrabold ${tk.heading}`}>Relier un établissement</span>
                  <span className={`text-[10.5px] mt-0.5 ${tk.muted}`}>Avec votre lien ou code secret</span>
                </button>

                {links.map((lk) => {
                  const logo = resolveNoteFlowMediaUrl(lk.school.logoUrl);
                  return (
                    <div
                      key={lk.teacherId}
                      className={`rounded-xl overflow-hidden flex flex-col justify-between min-h-[128px] ${tk.card3d}`}
                    >
                      <div className="h-1.5 w-full" style={{ backgroundColor: lk.school.brandColor || '#0051c3' }} />
                      <div className="p-3.5 flex items-start gap-3">
                        <div
                          className={`w-10 h-10 rounded-lg border overflow-hidden shrink-0 flex items-center justify-center font-black text-xs text-white ${tk.border}`}
                          style={{ backgroundColor: logo ? '#ffffff' : lk.school.brandColor || '#0051c3' }}
                        >
                          {logo ? (
                            <img src={logo} alt={lk.school.name} className="w-full h-full object-cover" />
                          ) : (
                            <span>{(lk.school.shortName || lk.school.name).slice(0, 2).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className={`text-xs font-extrabold truncate ${tk.heading}`}>{lk.school.name}</div>
                          <div className={`text-[11px] font-semibold mt-0.5 truncate ${tk.muted}`}>
                            Profil : {lk.teacherName}
                          </div>
                          <div className={`text-[10.5px] mt-1 font-mono ${tk.subtle}`}>
                            {lk.school.schoolCode} · {lk.school.activeAcademicYear}
                          </div>
                        </div>
                      </div>
                      <div className={`px-3.5 py-2 border-t flex items-center justify-between text-[11px] ${tk.border}`}>
                        <span className={`truncate ${tk.muted}`}>
                          {lk.assignedClasses.length > 0 ? lk.assignedClasses.join(', ') : 'Toutes classes'}
                        </span>
                        {onGoToDashboard && (
                          <button
                            type="button"
                            onClick={onGoToDashboard}
                            className="font-bold text-[#0051c3] hover:underline shrink-0 cursor-pointer ml-2"
                          >
                            Envoyer →
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section 2 : Historique des transmissions */}
            <section className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className={`text-xs font-extrabold uppercase tracking-wider ${tk.muted}`}>
                  Historique de mes transmissions ({filteredSubs.length})
                </h2>
                <div className="relative w-full sm:w-64">
                  <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${tk.muted}`} />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Rechercher classe, matière, école..."
                    className={`w-full h-8 pl-8 pr-7 rounded-lg text-xs ${tk.input}`}
                  />
                </div>
              </div>

              {loading ? (
                <div className={`rounded-2xl border p-8 flex items-center justify-center gap-2 text-xs font-bold ${tk.card}`}>
                  <Loader2 className="w-4 h-4 animate-spin text-[#0051c3]" />
                  <span>Chargement de vos transmissions...</span>
                </div>
              ) : filteredSubs.length === 0 ? (
                <div className={`rounded-2xl border-2 border-dashed p-8 text-center space-y-2 ${tk.card}`}>
                  <p className={`text-sm font-extrabold ${tk.heading}`}>Aucun relevé envoyé pour le moment</p>
                  <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>
                    Ouvrez un cahier de notes dans « Mon Espace », puis cliquez sur « Envoyer à l’école » pour transmettre automatiquement vos moyennes + PDF, Word et Excel.
                  </p>
                </div>
              ) : (
                <div className={`rounded-2xl border overflow-hidden shadow-xs ${tk.card}`}>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[760px]">
                      <thead>
                        <tr className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.tableHead}`}>
                          <th className={`px-4 py-3 border-r ${tk.border}`}>Établissement</th>
                          <th className={`px-4 py-3 border-r ${tk.border}`}>Classe & Matière</th>
                          <th className={`px-4 py-3 border-r ${tk.border}`}>Période / Ver.</th>
                          <th className={`px-4 py-3 border-r ${tk.border}`}>Statut & Retour</th>
                          <th className="px-4 py-3 text-right">Fichiers transmis</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y text-xs ${tk.divide}`}>
                        {filteredSubs.map((sub) => (
                          <tr key={sub.id} className={tk.tableRowHover}>
                            <td className={`px-4 py-3 border-r align-top ${tk.border}`}>
                              <div className={`font-extrabold ${tk.heading}`}>{sub.schoolName || 'Établissement'}</div>
                              <div className={`text-[10.5px] ${tk.subtle}`}>{formatDateTimeFr(sub.createdAt)}</div>
                            </td>
                            <td className={`px-4 py-3 border-r align-top ${tk.border}`}>
                              <div className={`font-bold ${tk.heading}`}>{sub.subjectName}</div>
                              <div className={`text-[11px] ${tk.muted}`}>{sub.className}</div>
                            </td>
                            <td className={`px-4 py-3 border-r align-top tabular-nums ${tk.border}`}>
                              <div className={`font-bold ${tk.text}`}>{sub.termLabel}</div>
                              <div className={`text-[10.5px] font-mono ${tk.muted}`}>v{sub.version}</div>
                            </td>
                            <td className={`px-4 py-3 border-r align-top ${tk.border}`}>
                              <div className="space-y-1">
                                {renderStatus(sub.status)}
                                {sub.reviewComment && (
                                  <div
                                    className={`text-[11px] p-2 rounded-lg border mt-1 ${
                                      sub.status === 'needs_revision'
                                        ? isBlack
                                          ? 'bg-red-950/50 border-red-800 text-red-200'
                                          : 'bg-red-50 border-red-200 text-red-800'
                                        : tk.cardMuted
                                    }`}
                                  >
                                    <strong>Direction :</strong> {sub.reviewComment}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 align-top text-right">
                              <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                                {sub.files.pdfUrl && (
                                  <a
                                    href={resolveNoteFlowMediaUrl(sub.files.pdfUrl) || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${tk.btnSecondary}`}
                                  >
                                    <Download className="w-3 h-3" />
                                    PDF
                                  </a>
                                )}
                                {sub.files.wordUrl && (
                                  <a
                                    href={resolveNoteFlowMediaUrl(sub.files.wordUrl) || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${tk.btnSecondary}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    Word
                                  </a>
                                )}
                                {sub.files.excelUrl && (
                                  <a
                                    href={resolveNoteFlowMediaUrl(sub.files.excelUrl) || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${tk.btnSecondary}`}
                                  >
                                    <FileSpreadsheet className="w-3 h-3" />
                                    Excel
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* MODALE RELIER UNE ÉCOLE */}
      {linkModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100045] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
            onClick={() => !verifying && setLinkModalOpen(false)}
          >
            <div
              className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-full max-w-lg rounded-2xl overflow-hidden ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-5 py-4 flex items-center justify-between ${tk.modalHeader}`}>
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                      isBlack ? 'bg-[#171c26] border-[#3a4458] text-blue-400' : 'bg-[#0a0c10] border-black text-white'
                    }`}
                  >
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className={`text-sm font-extrabold ${tk.heading}`}>Relier mon compte à une école</h3>
                    <p className={`text-[11px] ${tk.muted}`}>
                      Utilisez le lien envoyé par la Direction ou recherchez l’école + votre code secret.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLinkModalOpen(false)}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center ${tk.btnSecondary}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleLinkSubmit} className="p-5 space-y-4">
                <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${tk.cardMuted}`}>
                  <button
                    type="button"
                    onClick={() => setLinkMode('search')}
                    className={`h-8 rounded-lg text-xs font-bold cursor-pointer transition ${
                      linkMode === 'search'
                        ? isBlack
                          ? 'bg-white text-black'
                          : 'bg-[#0a0c10] text-white'
                        : tk.muted
                    }`}
                  >
                    Rechercher l’école
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkMode('link')}
                    className={`h-8 rounded-lg text-xs font-bold cursor-pointer transition ${
                      linkMode === 'link'
                        ? isBlack
                          ? 'bg-white text-black'
                          : 'bg-[#0a0c10] text-white'
                        : tk.muted
                    }`}
                  >
                    Coller un lien reçu
                  </button>
                </div>

                {linkError && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      isBlack ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]' : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{linkError}</span>
                  </div>
                )}

                {linkMode === 'link' ? (
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Lien de dépôt envoyé par l’école</label>
                    <input
                      type="text"
                      value={dropLinkInput}
                      onChange={(e) => setDropLinkInput(e.target.value)}
                      placeholder="https://.../?noteflow_depot=..."
                      className={`w-full h-9 px-3 rounded-lg text-xs font-mono ${tk.input}`}
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <label className={`block text-xs font-bold ${tk.text}`}>Nom ou code établissement</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={schoolQuery}
                        onChange={(e) => setSchoolQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleSearchSchools())}
                        placeholder="Ex : Lycée Moderne, ECO-..."
                        className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                      />
                      <button
                        type="button"
                        onClick={handleSearchSchools}
                        disabled={searchingSchools}
                        className={`h-9 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                      >
                        {searchingSchools ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                        <span>Chercher</span>
                      </button>
                    </div>

                    {searchResults.length > 0 && (
                      <div className={`max-h-40 overflow-y-auto rounded-xl border divide-y ${tk.border} ${tk.divide}`}>
                        {searchResults.map((sc) => {
                          const picked = pickedSchool?.id === sc.id;
                          return (
                            <button
                              key={sc.id}
                              type="button"
                              onClick={() => setPickedSchool(sc)}
                              className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs cursor-pointer ${
                                picked
                                  ? isBlack
                                    ? 'bg-[#172554]/60 text-white font-bold'
                                    : 'bg-[#eff6ff] text-[#0051c3] font-bold'
                                  : tk.tableRowHover
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate font-bold">{sc.name}</div>
                                <div className={`text-[10.5px] ${tk.muted}`}>
                                  {sc.schoolCode} {sc.city ? `· ${sc.city}` : ''}
                                </div>
                              </div>
                              {picked && <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0051c3]" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Votre code secret professeur</label>
                  <input
                    type="text"
                    required
                    value={secretCode}
                    onChange={(e) => setSecretCode(e.target.value.toUpperCase())}
                    placeholder="Ex : PROF-8K2M"
                    className={`w-full h-9 px-3 rounded-lg text-xs font-mono font-bold tracking-widest ${tk.input}`}
                  />
                </div>

                <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2`}>
                  <button
                    type="button"
                    onClick={() => setLinkModalOpen(false)}
                    className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={verifying || !secretCode.trim()}
                    className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                    <span>Valider & Relier</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
