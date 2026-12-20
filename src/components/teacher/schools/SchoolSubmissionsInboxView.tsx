import React, { useState, useMemo } from 'react';
import {
  Inbox,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FileText,
  FileSpreadsheet,
  Download,
  Eye,
  X,
  Trash2,
  Search,
  History,
  MessageSquare,
} from 'lucide-react';
import { SchoolWorkspaceShell } from './SchoolWorkspaceShell';
import {
  reviewGradeSubmission,
  deleteGradeSubmission,
  resolveNoteFlowMediaUrl,
  type SchoolWorkspaceResponse,
  type GradeSubmissionItem,
  type SubmissionStatus,
} from '../../../services/noteflowSchoolsApi';

function formatDateTime(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function StatusIndicator({ status }: { status: SubmissionStatus }) {
  if (status === 'validated') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5" /> Validé
      </span>
    );
  }
  if (status === 'needs_revision') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
        <AlertTriangle className="w-3.5 h-3.5" /> À corriger
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 dark:text-sky-400">
      <Clock className="w-3.5 h-3.5" /> Soumis
    </span>
  );
}

const InnerSchoolSubmissionsInbox: React.FC<{
  workspace: SchoolWorkspaceResponse;
  refreshWorkspace: () => Promise<void>;
}> = ({ workspace, refreshWorkspace }) => {
  const { school, myRole, submissions, structure } = workspace;
  const canReview = myRole === 'director' || myRole === 'censor';
  const isDirector = myRole === 'director';

  const [yearFilter, setYearFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [termFilter, setTermFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SubmissionStatus>('all');
  const [search, setSearch] = useState('');

  const [activeSub, setActiveSub] = useState<GradeSubmissionItem | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const years = useMemo(
    () => Array.from(new Set([school.activeAcademicYear, ...submissions.map((s) => s.academicYear)])).filter(Boolean),
    [school.activeAcademicYear, submissions]
  );
  const classes = useMemo(
    () =>
      Array.from(
        new Set([
          ...structure.filter((s) => s.kind === 'class').map((s) => s.name),
          ...submissions.map((s) => s.className),
        ])
      ).filter(Boolean),
    [structure, submissions]
  );
  const terms = useMemo(
    () =>
      Array.from(
        new Set([
          ...structure.filter((s) => s.kind === 'term').map((s) => s.name),
          ...submissions.map((s) => s.termLabel),
        ])
      ).filter(Boolean),
    [structure, submissions]
  );
  const subjects = useMemo(
    () =>
      Array.from(
        new Set([
          ...structure.filter((s) => s.kind === 'subject').map((s) => s.name),
          ...submissions.map((s) => s.subjectName),
        ])
      ).filter(Boolean),
    [structure, submissions]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (yearFilter !== 'all' && s.academicYear !== yearFilter) return false;
      if (classFilter !== 'all' && s.className !== classFilter) return false;
      if (termFilter !== 'all' && s.termLabel !== termFilter) return false;
      if (subjectFilter !== 'all' && s.subjectName !== subjectFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.teacherName.toLowerCase().includes(q) ||
        s.subjectName.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.levelName.toLowerCase().includes(q)
      );
    });
  }, [submissions, yearFilter, classFilter, termFilter, subjectFilter, statusFilter, search]);

  const counts = useMemo(
    () => ({
      total: submissions.length,
      submitted: submissions.filter((s) => s.status === 'submitted').length,
      validated: submissions.filter((s) => s.status === 'validated').length,
      needs_revision: submissions.filter((s) => s.status === 'needs_revision').length,
    }),
    [submissions]
  );

  // Class completion tracking when a class is selected
  const classCompletion = useMemo(() => {
    if (classFilter === 'all') return null;
    const configuredSubjects = structure.filter((s) => s.kind === 'subject').map((s) => s.name);
    if (configuredSubjects.length === 0) return null;
    const matching = submissions.filter(
      (s) =>
        s.className === classFilter &&
        (termFilter === 'all' || s.termLabel === termFilter) &&
        (yearFilter === 'all' || s.academicYear === yearFilter)
    );
    const validatedSubjects = new Set(
      matching.filter((m) => m.status === 'validated').map((m) => m.subjectName.toLowerCase())
    );
    const done = configuredSubjects.filter((subj) => validatedSubjects.has(subj.toLowerCase())).length;
    return { done, total: configuredSubjects.length, pct: Math.round((done / configuredSubjects.length) * 100) };
  }, [classFilter, termFilter, yearFilter, structure, submissions]);

  const relatedVersions = useMemo(() => {
    if (!activeSub) return [];
    return submissions
      .filter(
        (s) =>
          s.academicYear === activeSub.academicYear &&
          s.className.toLowerCase() === activeSub.className.toLowerCase() &&
          s.termLabel.toLowerCase() === activeSub.termLabel.toLowerCase() &&
          s.subjectName.toLowerCase() === activeSub.subjectName.toLowerCase()
      )
      .sort((a, b) => b.version - a.version);
  }, [activeSub, submissions]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const handleReview = async (status: SubmissionStatus) => {
    if (!activeSub || !canReview) return;
    if (status === 'needs_revision' && reviewComment.trim().length < 3) {
      notify('err', 'Précisez ce que le professeur doit corriger dans le champ de commentaire.');
      return;
    }
    setReviewBusy(true);
    try {
      const res = await reviewGradeSubmission(school.id, activeSub.id, {
        status,
        reviewComment: reviewComment.trim(),
      });
      await refreshWorkspace();
      setActiveSub((prev) =>
        prev
          ? {
              ...prev,
              status: res.status,
              reviewComment: res.reviewComment,
              reviewedAt: res.reviewedAt,
            }
          : null
      );
      notify(
        'ok',
        status === 'validated'
          ? 'Relevé validé officiellement. Il est désormais disponible pour les Exports État.'
          : 'Demande de correction envoyée au professeur.'
      );
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de mettre à jour le statut.');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleDelete = async (sub: GradeSubmissionItem) => {
    if (!isDirector) return;
    setReviewBusy(true);
    try {
      await deleteGradeSubmission(school.id, sub.id);
      setActiveSub(null);
      await refreshWorkspace();
      notify('ok', 'Relevé supprimé définitivement.');
    } catch (err: any) {
      notify('err', err?.message || 'Suppression impossible.');
    } finally {
      setReviewBusy(false);
    }
  };

  const renderStructuredPreviewTable = (sub: GradeSubmissionItem) => {
    const sd = sub.structuredData || {};
    if (Array.isArray(sd.headers) && sd.headers.length > 0 && Array.isArray(sd.rows) && sd.rows.length > 0) {
      return (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-[#0c141b] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                {sd.headers.map((h, i) => (
                  <th key={i} className="py-2 px-3 font-semibold whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
              {sd.rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  {sd.headers!.map((_, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 whitespace-nowrap text-slate-800 dark:text-slate-200">
                      {r[cIdx] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
              {sd.footerRow && sd.footerRow.length > 0 && (
                <tr className="bg-teal-50/70 dark:bg-teal-950/30 font-bold text-teal-950 dark:text-teal-200">
                  {sd.headers.map((_, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 whitespace-nowrap">
                      {sd.footerRow?.[cIdx] ?? ''}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      );
    }

    if (Array.isArray(sd.students) && sd.students.length > 0) {
      return (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-[#0c141b] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <th className="py-2 px-3 font-semibold">Rang</th>
                <th className="py-2 px-3 font-semibold">Matricule</th>
                <th className="py-2 px-3 font-semibold">Élève</th>
                <th className="py-2 px-3 font-semibold">Moyenne /{sub.gradingScale}</th>
                <th className="py-2 px-3 font-semibold">Mention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
              {sd.students.map((st, idx) => (
                <tr key={idx}>
                  <td className="py-2 px-3">{st.rank || idx + 1}</td>
                  <td className="py-2 px-3 font-mono text-slate-500">{st.matricule || '—'}</td>
                  <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">{st.name}</td>
                  <td className="py-2 px-3 font-bold">
                    {st.average !== null && st.average !== undefined ? Number(st.average).toFixed(2) : '—'}
                  </td>
                  <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{st.mention || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    return (
      <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
        Ce dépôt contient des fichiers joints (PDF, Word ou Excel) téléchargeables ci-dessus.
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-lg text-sm font-medium border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Status KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          { key: 'all' as const, label: 'Total reçus', value: counts.total, tone: 'text-slate-900 dark:text-white' },
          { key: 'submitted' as const, label: 'En attente de validation', value: counts.submitted, tone: 'text-sky-700 dark:text-sky-400' },
          { key: 'validated' as const, label: 'Validés', value: counts.validated, tone: 'text-emerald-700 dark:text-emerald-400' },
          { key: 'needs_revision' as const, label: 'À corriger', value: counts.needs_revision, tone: 'text-amber-700 dark:text-amber-400' },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setStatusFilter(card.key)}
            className={`text-left bg-white dark:bg-[#101a22] border rounded-xl p-4 transition-colors ${
              statusFilter === card.key
                ? 'border-[#00313d] dark:border-teal-400 ring-1 ring-[#00313d]/20'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{card.label}</div>
            <div className={`mt-1.5 text-2xl font-bold tabular-nums ${card.tone}`}>{card.value}</div>
          </button>
        ))}
      </div>

      {/* Hierarchical Filter Bar */}
      <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Professeur, matière..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
            />
          </div>
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
          >
            <option value="all">Toutes les années</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
          >
            <option value="all">Toutes les classes</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
            className="px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
          >
            <option value="all">Toutes les périodes</option>
            {terms.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
          >
            <option value="all">Toutes les matières</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {classCompletion && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Avancement de validation — {classFilter} :{' '}
              <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {classCompletion.done}/{classCompletion.total} matières validées ({classCompletion.pct} %)
              </span>
            </div>
            <div className="w-40 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{ width: `${classCompletion.pct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Submissions Table */}
      <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <Inbox className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {submissions.length === 0
                ? 'Aucun relevé reçu pour le moment'
                : 'Aucun relevé ne correspond à ces filtres'}
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Dès qu&apos;un professeur envoie ses moyennes depuis NoteFlow ou via son lien de dépôt, le relevé apparaît
              automatiquement classé ici.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0c141b] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Classe & Matière</th>
                  <th className="py-3 px-4">Période / Année</th>
                  <th className="py-3 px-4">Professeur</th>
                  <th className="py-3 px-4">Documents</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4">Reçu le</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {filtered.map((sub) => (
                  <tr
                    key={sub.id}
                    onClick={() => {
                      setActiveSub(sub);
                      setReviewComment(sub.reviewComment || '');
                    }}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{sub.subjectName}</span>
                        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          v{sub.version}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {sub.levelName} • {sub.className}
                        {sub.subjectCoefficient ? ` • Coeff ${sub.subjectCoefficient}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">{sub.termLabel}</div>
                      <div className="text-slate-500">{sub.academicYear}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {sub.teacherName}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                        {sub.files.pdfUrl && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-900/50">
                            PDF
                          </span>
                        )}
                        {sub.files.wordUrl && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-900/50">
                            Word
                          </span>
                        )}
                        {sub.files.excelUrl && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/50">
                            Excel
                          </span>
                        )}
                        {sub.files.extraUrl && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            Fichier
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusIndicator status={sub.status} />
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(sub.createdAt)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveSub(sub);
                          setReviewComment(sub.reviewComment || '');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-3.5 h-3.5" /> Inspecter
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Submission Detail & Validation Drawer/Modal */}
      {activeSub && (
        <div className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-3xl h-full bg-white dark:bg-[#101a22] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            {/* Drawer Header */}
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {activeSub.subjectName} — {activeSub.className}
                  </h3>
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    Version v{activeSub.version}
                  </span>
                  <StatusIndicator status={activeSub.status} />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {activeSub.academicYear} • {activeSub.levelName} • {activeSub.termLabel} • Envoyé par{' '}
                  <strong className="text-slate-700 dark:text-slate-300">{activeSub.teacherName}</strong> le{' '}
                  {formatDateTime(activeSub.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSub(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Downloadable Official Attachments */}
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Documents joints téléchargeables
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeSub.files.pdfUrl && (
                    <a
                      href={resolveNoteFlowMediaUrl(activeSub.files.pdfUrl) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                    >
                      <FileText className="w-3.5 h-3.5" /> Télécharger PDF
                    </a>
                  )}
                  {activeSub.files.wordUrl && (
                    <a
                      href={resolveNoteFlowMediaUrl(activeSub.files.wordUrl) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-950/60"
                    >
                      <FileText className="w-3.5 h-3.5" /> Télécharger Word (.docx)
                    </a>
                  )}
                  {activeSub.files.excelUrl && (
                    <a
                      href={resolveNoteFlowMediaUrl(activeSub.files.excelUrl) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Télécharger Excel (.xlsx)
                    </a>
                  )}
                  {activeSub.files.extraUrl && (
                    <a
                      href={resolveNoteFlowMediaUrl(activeSub.files.extraUrl) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b] text-slate-800 dark:text-slate-200"
                    >
                      <Download className="w-3.5 h-3.5" /> {activeSub.files.extraFileName || 'Fichier joint'}
                    </a>
                  )}
                </div>
              </div>

              {activeSub.teacherNote && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="font-semibold text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5" /> Note du professeur
                  </div>
                  <p className="text-slate-800 dark:text-slate-200">{activeSub.teacherNote}</p>
                </div>
              )}

              {/* Structured Table Preview */}
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Aperçu structuré des notes et moyennes
                </div>
                {renderStructuredPreviewTable(activeSub)}
              </div>

              {/* Version history */}
              {relatedVersions.length > 1 && (
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" /> Historique des versions ({relatedVersions.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {relatedVersions.map((ver) => (
                      <button
                        key={ver.id}
                        type="button"
                        onClick={() => {
                          setActiveSub(ver);
                          setReviewComment(ver.reviewComment || '');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                          ver.id === activeSub.id
                            ? 'bg-[#00313d] text-white border-[#00313d]'
                            : 'bg-slate-50 dark:bg-[#0c141b] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        v{ver.version} • {ver.status === 'validated' ? 'Validé' : ver.status === 'needs_revision' ? 'À corriger' : 'Soumis'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Review Decision Panel */}
              {canReview && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Décision de la direction
                  </div>
                  <textarea
                    rows={2}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Commentaire pour le professeur (obligatoire en cas de demande de correction : ex. note manquante pour l'élève Kouamé...)"
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101a22]"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => handleReview('validated')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Valider ce relevé
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => handleReview('needs_revision')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                      >
                        <AlertTriangle className="w-4 h-4" /> Demander une correction
                      </button>
                    </div>
                    {isDirector && (
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => handleDelete(activeSub)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Supprimer
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const SchoolSubmissionsInboxView: React.FC = () => {
  return (
    <SchoolWorkspaceShell
      title="Réceptions des Notes"
      subtitle="Consultez, vérifiez et validez les relevés envoyés par vos professeurs, classés par année, classe et matière."
    >
      {({ workspace, refreshWorkspace }) => (
        <InnerSchoolSubmissionsInbox workspace={workspace} refreshWorkspace={refreshWorkspace} />
      )}
    </SchoolWorkspaceShell>
  );
};
