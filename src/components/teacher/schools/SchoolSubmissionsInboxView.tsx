/**
 * StudyCloud — NoteFlow Établissements : Onglet « Réceptions »
 * Boîte de réception structurée côté Direction / Censeur :
 * - Barre latérale gauche : filtres de statut + arborescence des classes avec compteurs
 * - Barre de complétude de la classe + tableau borduré net des relevés reçus (v1, v2...)
 * - Tiroir d'inspection détaillé : grille des notes avec lignes nettes, téléchargement PDF/Word/Excel,
 *   et panneau de décision Valider / Demander correction avec motif
 */

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Inbox,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteGradeSubmission,
  resolveNoteFlowMediaUrl,
  reviewGradeSubmission,
  type GradeSubmissionItem,
  type SubmissionStatus,
} from '../../../services/noteflowSchoolsApi';
import { SchoolWorkspaceShell, type SchoolShellRenderProps } from './SchoolWorkspaceShell';
import { formatBytesCompact, formatDateTimeFr, getNfTokens } from './noteflowSchoolTheme';

export const SchoolSubmissionsInboxView: React.FC = () => {
  const [statusFilter, setStatusFilter] = useState<'all' | SubmissionStatus>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [termFilter, setTermFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((p) => (p?.text === text ? null : p)), 3800);
  };

  return (
    <SchoolWorkspaceShell
      sectionTitle="Réceptions de notes"
      sectionSubtitle="Inspectez les relevés transmis par vos professeurs, téléchargez les fichiers PDF/Word/Excel et validez-les avant l'export officiel."
      allowDirectoryView={false}
      renderSidebar={({ workspace, isBlack, closeMobileSidebar }) => {
        const tk = getNfTokens(isBlack);
        const subs = workspace.submissions;
        const classesList = Array.from(
          new Set([
            ...workspace.structure.filter((i) => i.kind === 'class').map((i) => i.name),
            ...subs.map((s) => s.className),
          ])
        ).filter(Boolean);

        const termsList = Array.from(
          new Set([
            ...workspace.structure.filter((i) => i.kind === 'term').map((i) => i.name),
            ...subs.map((s) => s.termLabel),
          ])
        ).filter(Boolean);

        const counts = {
          all: subs.length,
          submitted: subs.filter((s) => s.status === 'submitted').length,
          validated: subs.filter((s) => s.status === 'validated').length,
          needs_revision: subs.filter((s) => s.status === 'needs_revision').length,
        };

        const statusRows: Array<{ id: 'all' | SubmissionStatus; label: string; count: number; dot: string }> = [
          { id: 'all', label: 'Toutes les réceptions', count: counts.all, dot: 'bg-slate-400' },
          { id: 'submitted', label: 'En attente', count: counts.submitted, dot: 'bg-amber-500' },
          { id: 'validated', label: 'Validées', count: counts.validated, dot: 'bg-emerald-500' },
          { id: 'needs_revision', label: 'À corriger', count: counts.needs_revision, dot: 'bg-red-500' },
        ];

        return (
          <div className="p-2.5 space-y-4">
            <div className="space-y-1">
              <div className={`px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                Statut de validation
              </div>
              {statusRows.map((row) => {
                const active = statusFilter === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(row.id);
                      closeMobileSidebar();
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
                    <span className="flex items-center gap-2 truncate">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${row.dot}`} />
                      <span className="truncate">{row.label}</span>
                    </span>
                    <span className="text-[10.5px] font-bold tabular-nums">{row.count}</span>
                  </button>
                );
              })}
            </div>

            <div className={`pt-3 border-t space-y-1 ${tk.border}`}>
              <div className={`px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                Classes ({classesList.length})
              </div>
              <button
                type="button"
                onClick={() => {
                  setClassFilter('all');
                  closeMobileSidebar();
                }}
                className={`w-full h-8 px-2.5 rounded-lg border text-xs text-left cursor-pointer ${
                  classFilter === 'all'
                    ? isBlack
                      ? 'bg-white text-black border-white font-bold'
                      : 'bg-[#0a0c10] text-white border-black font-bold'
                    : tk.btnSecondary
                }`}
              >
                Toutes les classes
              </button>
              {classesList.map((cls) => {
                const active = classFilter === cls;
                const clsCount = subs.filter((s) => s.className === cls).length;
                const clsPending = subs.filter((s) => s.className === cls && s.status === 'submitted').length;
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => {
                      setClassFilter(cls);
                      closeMobileSidebar();
                    }}
                    className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between gap-1.5 cursor-pointer transition ${
                      active
                        ? isBlack
                          ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                          : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                        : isBlack
                        ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                        : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <GraduationCap className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <span className="truncate">{cls}</span>
                    </span>
                    <span className="flex items-center gap-1 text-[10.5px] font-bold tabular-nums shrink-0">
                      {clsPending > 0 && <span className="text-amber-500">{clsPending}·</span>}
                      <span>{clsCount}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {termsList.length > 0 && (
              <div className={`pt-3 border-t space-y-1.5 ${tk.border}`}>
                <div className={`px-1.5 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                  Période
                </div>
                <select
                  value={termFilter}
                  onChange={(e) => setTermFilter(e.target.value)}
                  className={`w-full h-8 px-2.5 rounded-lg text-xs font-bold ${tk.input}`}
                >
                  <option value="all">Toutes les périodes</option>
                  {termsList.map((tm) => (
                    <option key={tm} value={tm}>
                      {tm}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        );
      }}
    >
      {(shell) => (
        <SchoolSubmissionsBody
          shell={shell}
          statusFilter={statusFilter}
          classFilter={classFilter}
          termFilter={termFilter}
          search={search}
          setSearch={setSearch}
          inspectedId={inspectedId}
          setInspectedId={setInspectedId}
          reviewComment={reviewComment}
          setReviewComment={setReviewComment}
          reviewing={reviewing}
          setReviewing={setReviewing}
          toast={toast}
          showToast={showToast}
        />
      )}
    </SchoolWorkspaceShell>
  );
};

interface InboxBodyProps {
  shell: SchoolShellRenderProps;
  statusFilter: 'all' | SubmissionStatus;
  classFilter: string;
  termFilter: string;
  search: string;
  setSearch: (v: string) => void;
  inspectedId: string | null;
  setInspectedId: React.Dispatch<React.SetStateAction<string | null>>;
  reviewComment: string;
  setReviewComment: React.Dispatch<React.SetStateAction<string>>;
  reviewing: boolean;
  setReviewing: React.Dispatch<React.SetStateAction<boolean>>;
  toast: { kind: 'success' | 'error'; text: string } | null;
  showToast: (k: 'success' | 'error', t: string) => void;
}

const SchoolSubmissionsBody: React.FC<InboxBodyProps> = ({
  shell,
  statusFilter,
  classFilter,
  termFilter,
  search,
  setSearch,
  inspectedId,
  setInspectedId,
  reviewComment,
  setReviewComment,
  reviewing,
  setReviewing,
  toast,
  showToast,
}) => {
  const { workspace, isBlack, refreshWorkspace } = shell;
  const tk = getNfTokens(isBlack);
  const canReview = workspace.myRole === 'director' || workspace.myRole === 'censor';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.submissions.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (classFilter !== 'all' && s.className !== classFilter) return false;
      if (termFilter !== 'all' && s.termLabel !== termFilter) return false;
      if (!q) return true;
      return (
        s.teacherName.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.subjectName.toLowerCase().includes(q) ||
        s.termLabel.toLowerCase().includes(q)
      );
    });
  }, [workspace.submissions, statusFilter, classFilter, termFilter, search]);

  const inspected: GradeSubmissionItem | null = useMemo(
    () => workspace.submissions.find((s) => s.id === inspectedId) || null,
    [workspace.submissions, inspectedId]
  );

  const openInspect = (sub: GradeSubmissionItem) => {
    setInspectedId(sub.id);
    setReviewComment(sub.reviewComment || '');
  };

  const handleDecision = async (status: SubmissionStatus) => {
    if (!inspected || !canReview) return;
    if (status === 'needs_revision' && !reviewComment.trim()) {
      showToast('error', 'Veuillez préciser le motif de correction pour le professeur.');
      return;
    }
    setReviewing(true);
    try {
      await reviewGradeSubmission(workspace.school.id, inspected.id, {
        status,
        reviewComment: reviewComment.trim(),
      });
      await refreshWorkspace();
      showToast(
        'success',
        status === 'validated'
          ? `Relevé « ${inspected.subjectName} — ${inspected.className} » validé.`
          : 'Demande de correction envoyée au professeur.'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de mettre à jour le statut.');
    } finally {
      setReviewing(false);
    }
  };

  const handleDeleteSub = async (sub: GradeSubmissionItem) => {
    if (!canReview) return;
    try {
      await deleteGradeSubmission(workspace.school.id, sub.id);
      if (inspectedId === sub.id) setInspectedId(null);
      await refreshWorkspace();
      showToast('success', 'Réception supprimée.');
    } catch (err: any) {
      showToast('error', err?.message || 'Suppression impossible.');
    }
  };

  const renderStatusLabel = (status: SubmissionStatus) => {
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

  // Progression de validation pour la classe filtrée
  const classCompletion = useMemo(() => {
    if (classFilter === 'all') return null;
    const clsSubs = workspace.submissions.filter(
      (s) => s.className === classFilter && (termFilter === 'all' || s.termLabel === termFilter)
    );
    const validatedSubjects = new Set(clsSubs.filter((s) => s.status === 'validated').map((s) => s.subjectName));
    const expected = workspace.structure.filter((i) => i.kind === 'subject').length || validatedSubjects.size;
    return { validated: validatedSubjects.size, total: Math.max(expected, validatedSubjects.size, 1) };
  }, [classFilter, termFilter, workspace.submissions, workspace.structure]);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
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

      {/* Sous-en-tête */}
      <div className={`shrink-0 border-b px-3 sm:px-7 py-3 ${tk.subheader}`}>
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className={`text-base sm:text-lg font-extrabold tracking-tight ${tk.heading}`}>
              Boîte de réception des relevés ({filtered.length})
            </h2>
            <p className={`text-xs mt-0.5 ${tk.muted}`}>
              Vérifiez les moyennes et fichiers joints (PDF, Word, Excel) avant consolidation pour l’État.
            </p>
          </div>
          <div className="relative w-full sm:w-64 shrink-0">
            <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${tk.muted}`} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Professeur, classe, matière..."
              className={`w-full h-8 pl-8 pr-7 rounded-lg text-xs font-medium ${tk.input}`}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className={`absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer ${tk.muted}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Corps */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-7 py-5 pb-20 md:pb-8">
        <div className="max-w-6xl mx-auto space-y-4">
          {classCompletion && (
            <div className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${tk.card}`}>
              <div>
                <div className={`text-xs font-extrabold ${tk.heading}`}>
                  Avancement de validation — {classFilter}
                </div>
                <div className={`text-[11px] mt-0.5 tabular-nums ${tk.muted}`}>
                  {classCompletion.validated} matière{classCompletion.validated > 1 ? 's' : ''} validée
                  {classCompletion.validated > 1 ? 's' : ''} sur {classCompletion.total} attendue
                  {classCompletion.total > 1 ? 's' : ''}
                </div>
              </div>
              <div className="w-full sm:w-56">
                <div className={`h-2.5 rounded-full overflow-hidden border ${tk.border} ${isBlack ? 'bg-[#06070a]' : 'bg-slate-200'}`}>
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${Math.min(100, Math.round((classCompletion.validated / classCompletion.total) * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className={`rounded-2xl border-2 border-dashed p-10 text-center space-y-2.5 ${tk.card}`}>
              <div
                className={`w-12 h-12 mx-auto rounded-xl border flex items-center justify-center ${
                  isBlack ? 'bg-[#161b26] border-[#3a4458] text-blue-400' : 'bg-slate-100 border-slate-300 text-slate-800'
                }`}
              >
                <Inbox className="w-6 h-6" />
              </div>
              <h3 className={`text-sm font-extrabold ${tk.heading}`}>Aucune réception dans cette vue</h3>
              <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>
                Dès qu’un professeur clique sur « Envoyer à l’école » dans NoteFlow ou utilise son lien de dépôt rapide, son relevé apparaît ici instantanément.
              </p>
            </div>
          ) : (
            <div className={`rounded-2xl border overflow-hidden shadow-xs ${tk.card}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.tableHead}`}>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Classe & Matière</th>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Professeur</th>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Période / Ver.</th>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Moy. / Effectif</th>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Statut</th>
                      <th className="px-4 py-3 text-right">Inspection</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y text-xs ${tk.divide}`}>
                    {filtered.map((sub) => {
                      const avg = sub.structuredData?.classAverage;
                      const count = sub.structuredData?.studentCount ?? sub.structuredData?.students?.length ?? 0;

                      return (
                        <tr key={sub.id} className={tk.tableRowHover}>
                          <td className={`px-4 py-3 border-r ${tk.border}`}>
                            <div className={`font-extrabold ${tk.heading}`}>{sub.subjectName}</div>
                            <div className={`text-[11px] font-semibold ${tk.muted}`}>
                              {sub.className} {sub.subjectCoefficient ? `· Coeff. ${sub.subjectCoefficient}` : ''}
                            </div>
                          </td>
                          <td className={`px-4 py-3 border-r ${tk.border}`}>
                            <div className={`font-bold ${tk.text}`}>{sub.teacherName}</div>
                            <div className={`text-[10.5px] ${tk.subtle}`}>{formatDateTimeFr(sub.createdAt)}</div>
                          </td>
                          <td className={`px-4 py-3 border-r tabular-nums ${tk.border}`}>
                            <div className={`font-bold ${tk.text}`}>{sub.termLabel}</div>
                            <div className={`text-[10.5px] font-mono ${tk.muted}`}>
                              v{sub.version} · {sub.academicYear}
                            </div>
                          </td>
                          <td className={`px-4 py-3 border-r tabular-nums ${tk.border}`}>
                            <div className={`font-extrabold ${tk.heading}`}>
                              {avg !== null && avg !== undefined ? `${Number(avg).toFixed(2)} / ${sub.gradingScale}` : '—'}
                            </div>
                            <div className={`text-[10.5px] ${tk.muted}`}>{count} élève{count > 1 ? 's' : ''}</div>
                          </td>
                          <td className={`px-4 py-3 border-r ${tk.border}`}>
                            {renderStatusLabel(sub.status)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openInspect(sub)}
                                className={`h-7 px-3 rounded-lg text-[11px] inline-flex items-center gap-1 ${tk.btnPrimary}`}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Inspecter</span>
                              </button>
                              {canReview && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSub(sub)}
                                  className={`h-7 w-7 rounded-lg flex items-center justify-center ${tk.btnDanger}`}
                                  title="Supprimer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* TIROIR D'INSPECTION DÉTAILLÉ */}
      {inspected &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100045] bg-black/70 backdrop-blur-[2px] flex justify-end"
            onClick={() => !reviewing && setInspectedId(null)}
          >
            <div
              className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-full max-w-3xl h-full border-l flex flex-col overflow-hidden ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* En-tête tiroir */}
              <div className={`px-5 py-4 flex items-start justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className={`text-sm sm:text-base font-extrabold truncate ${tk.heading}`}>
                      {inspected.subjectName} — {inspected.className}
                    </h3>
                    {renderStatusLabel(inspected.status)}
                    <span
                      className={`text-[10.5px] font-mono font-bold px-2 py-0.5 rounded border ${
                        isBlack ? 'bg-[#141821] border-[#343e52] text-slate-200' : 'bg-white border-slate-300 text-slate-800'
                      }`}
                    >
                      v{inspected.version}
                    </span>
                  </div>
                  <p className={`text-xs mt-1 ${tk.muted}`}>
                    Transmis par <strong>{inspected.teacherName}</strong> · {inspected.termLabel} ({inspected.academicYear}) ·{' '}
                    {formatDateTimeFr(inspected.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedId(null)}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${tk.btnSecondary}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Contenu scrollable */}
              <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
                {/* Fichiers officiels joints (PDF / Word / Excel / Pièce libre) */}
                <div className={`rounded-xl border p-4 space-y-3 ${tk.cardMuted}`}>
                  <div className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                    Documents joints prêts à archiver
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {inspected.files.pdfUrl && (
                      <a
                        href={resolveNoteFlowMediaUrl(inspected.files.pdfUrl) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF ({formatBytesCompact(inspected.files.pdfSizeBytes)})</span>
                      </a>
                    )}
                    {inspected.files.wordUrl && (
                      <a
                        href={resolveNoteFlowMediaUrl(inspected.files.wordUrl) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-500" />
                        <span>Word ({formatBytesCompact(inspected.files.wordSizeBytes)})</span>
                      </a>
                    )}
                    {inspected.files.excelUrl && (
                      <a
                        href={resolveNoteFlowMediaUrl(inspected.files.excelUrl) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Excel ({formatBytesCompact(inspected.files.excelSizeBytes)})</span>
                      </a>
                    )}
                    {inspected.files.extraUrl && (
                      <a
                        href={resolveNoteFlowMediaUrl(inspected.files.extraUrl) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>
                          {inspected.files.extraFileName || 'Pièce jointe'} (
                          {formatBytesCompact(inspected.files.extraSizeBytes)})
                        </span>
                      </a>
                    )}
                    {!inspected.files.pdfUrl &&
                      !inspected.files.wordUrl &&
                      !inspected.files.excelUrl &&
                      !inspected.files.extraUrl && (
                        <span className={`text-xs ${tk.muted}`}>Aucun document binaire joint (données structurées uniquement).</span>
                      )}
                  </div>
                  {inspected.teacherNote && (
                    <div className={`p-3 rounded-lg border text-xs ${tk.card}`}>
                      <span className={`font-extrabold ${tk.heading}`}>Note du professeur : </span>
                      <span className={tk.text}>{inspected.teacherNote}</span>
                    </div>
                  )}
                </div>

                {/* Tableau structuré des notes avec lignes bien nettes */}
                <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
                  <div className={`px-4 py-2.5 border-b flex items-center justify-between text-xs font-extrabold ${tk.border} ${isBlack ? 'bg-[#0a0c11]' : 'bg-slate-50'}`}>
                    <span>Relevé structuré des élèves</span>
                    <span className="tabular-nums">
                      {inspected.structuredData?.students?.length || inspected.structuredData?.rows?.length || 0} ligne(s)
                    </span>
                  </div>
                  <div className="overflow-x-auto max-h-[340px]">
                    {inspected.structuredData?.headers && inspected.structuredData?.rows?.length ? (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className={tk.tableHead}>
                            {inspected.structuredData.headers.map((h, i) => (
                              <th key={i} className={`px-3 py-2 border-r font-extrabold whitespace-nowrap ${tk.border}`}>
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className={`divide-y ${tk.divide}`}>
                          {inspected.structuredData.rows.map((r, rIdx) => (
                            <tr key={rIdx} className={tk.tableRowHover}>
                              {r.map((cell, cIdx) => (
                                <td key={cIdx} className={`px-3 py-2 border-r tabular-nums whitespace-nowrap ${tk.border}`}>
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : inspected.structuredData?.students?.length ? (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className={tk.tableHead}>
                            <th className={`px-3 py-2 border-r ${tk.border}`}>#</th>
                            <th className={`px-3 py-2 border-r ${tk.border}`}>Matricule</th>
                            <th className={`px-3 py-2 border-r ${tk.border}`}>Nom & Prénoms</th>
                            <th className={`px-3 py-2 border-r text-right ${tk.border}`}>Moyenne</th>
                            <th className="px-3 py-2">Mention</th>
                          </tr>
                        </thead>
                        <tbody className={`divide-y ${tk.divide}`}>
                          {inspected.structuredData.students.map((st, idx) => (
                            <tr key={idx} className={tk.tableRowHover}>
                              <td className={`px-3 py-2 border-r tabular-nums ${tk.border}`}>{idx + 1}</td>
                              <td className={`px-3 py-2 border-r font-mono ${tk.border}`}>{st.matricule || '—'}</td>
                              <td className={`px-3 py-2 border-r font-bold ${tk.border}`}>{st.name}</td>
                              <td className={`px-3 py-2 border-r text-right font-extrabold tabular-nums ${tk.border}`}>
                                {st.average !== null && st.average !== undefined ? Number(st.average).toFixed(2) : '—'}
                              </td>
                              <td className="px-3 py-2">{st.mention || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div className={`p-6 text-center text-xs ${tk.muted}`}>
                        Dépôt de fichier externe uniquement — utilisez les boutons de téléchargement ci-dessus.
                      </div>
                    )}
                  </div>
                </div>

                {/* Panneau de décision Direction / Censeur */}
                {canReview && (
                  <div className={`rounded-xl border p-4 space-y-3 ${tk.cardMuted}`}>
                    <div className={`text-xs font-extrabold uppercase tracking-wider ${tk.heading}`}>
                      Décision de l’administration
                    </div>
                    <textarea
                      rows={3}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Commentaire de validation ou motif précis de correction à afficher au professeur..."
                      className={`w-full p-3 rounded-lg text-xs ${tk.input}`}
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() => handleDecision('needs_revision')}
                        className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnDanger}`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Demander correction</span>
                      </button>
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() => handleDecision('validated')}
                        className="h-9 px-5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-45"
                      >
                        {reviewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                        <span>Valider officiellement</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
