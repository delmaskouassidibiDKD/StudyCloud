/**
 * StudyCloud — NoteFlow École : Réception hiérarchique des moyennes (Style MaintPro)
 * - Fichiers joints compacts style Espace Cloud Pro (vrais logos PDF/Word/Excel, taille réduite et nette)
 * - Menu 3 traits (≡) pour modifier les notes d'élèves directement ou supprimer un relevé
 * - Sélection multiple (« Tout cocher » + « Supprimer (N) ») + confirmation « OK, supprimer » obligatoire
 */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Inbox,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  bulkDeleteGradeSubmissions,
  deleteGradeSubmission,
  resolveNoteFlowMediaUrl,
  reviewGradeSubmission,
  updateSubmissionStudents,
  type GradeSubmissionItem,
  type SchoolWorkspaceResponse,
  type StructuredStudentRecord,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
import {
  NoteFlowCompactFileCard,
  NoteFlowConfirmModal,
  NoteFlowRowActionMenu,
} from './NoteFlowActionComponents';
import {
  formatDateTimeFr,
  getNfTokens,
  useNoteFlowSchoolTheme,
} from './noteflowSchoolTheme';

interface SchoolSubmissionsInboxViewProps {
  workspace: SchoolWorkspaceResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenCreateSchool: () => void;
  onOpenMobileMenu: () => void;
}

interface ExpectedClassTeacherSlot {
  key: string;
  teacherName: string;
  subjectName: string;
  submission: GradeSubmissionItem | null;
  allVersions: GradeSubmissionItem[];
}

export const SchoolSubmissionsInboxView: React.FC<SchoolSubmissionsInboxViewProps> = ({
  workspace,
  loading,
  onRefresh,
  onOpenCreateSchool,
  onOpenMobileMenu,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const school = workspace?.school || null;
  const myRole = workspace?.myRole || 'secretary';
  const canReview = myRole === 'director' || myRole === 'censor';
  const isDirector = myRole === 'director';
  const structure = workspace?.structure || [];
  const teachers = workspace?.teachers || [];
  const submissions = workspace?.submissions || [];

  const [selectedTerm, setSelectedTerm] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'submitted' | 'validated' | 'needs_revision'>('all');
  const [selectedLevelName, setSelectedLevelName] = useState<string>('');
  const [selectedClassName, setSelectedClassName] = useState<string>('');
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [reviewComment, setReviewComment] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Sélection multiple + confirmation OK avant suppression
  const [checkedSubIds, setCheckedSubIds] = useState<string[]>([]);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Modale modification des élèves/moyennes d'un relevé reçu
  const [editingStudentsSub, setEditingStudentsSub] = useState<GradeSubmissionItem | null>(null);
  const [draftStudents, setDraftStudents] = useState<StructuredStudentRecord[]>([]);

  const terms = useMemo(() => {
    const s1 = structure.filter((i) => i.kind === 'term').map((i) => i.name);
    const s2 = submissions.map((s) => s.termLabel).filter(Boolean);
    return Array.from(new Set([...s1, ...s2]));
  }, [structure, submissions]);

  const filteredSubs = useMemo(() => {
    return submissions.filter((s) => {
      if (selectedTerm !== 'ALL' && s.termLabel !== selectedTerm) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${s.teacherName} ${s.className} ${s.subjectName} ${s.levelName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [submissions, selectedTerm, statusFilter, search]);

  // Arbre Niveaux -> Classes
  const hierarchy = useMemo(() => {
    const levelById = new Map(structure.filter((i) => i.kind === 'level').map((l) => [l.id, l.name]));
    const levelMap = new Map<string, Set<string>>();

    for (const lvl of structure.filter((i) => i.kind === 'level')) {
      levelMap.set(lvl.name, new Set());
    }
    for (const cls of structure.filter((i) => i.kind === 'class')) {
      const lName = (cls.parent_id && levelById.get(cls.parent_id)) || 'Autres classes';
      if (!levelMap.has(lName)) levelMap.set(lName, new Set());
      levelMap.get(lName)!.add(cls.name);
    }
    for (const s of filteredSubs) {
      const lName = s.levelName?.trim() || 'Autres classes';
      if (!levelMap.has(lName)) levelMap.set(lName, new Set());
      if (s.className) levelMap.get(lName)!.add(s.className);
    }

    return Array.from(levelMap.entries()).map(([levelName, classSet]) => {
      const classes = Array.from(classSet).map((className) => {
        const subsForClass = filteredSubs.filter(
          (s) => s.className.toLowerCase() === className.toLowerCase()
        );
        const pending = subsForClass.filter((s) => s.status === 'submitted').length;
        const validated = subsForClass.filter((s) => s.status === 'validated').length;
        return {
          className,
          subs: subsForClass,
          pending,
          validated,
        };
      });
      const totalSubs = classes.reduce((acc, c) => acc + c.subs.length, 0);
      const totalPending = classes.reduce((acc, c) => acc + c.pending, 0);
      return { levelName, classes, totalSubs, totalPending };
    });
  }, [structure, filteredSubs]);

  useEffect(() => {
    if (hierarchy.length === 0) {
      setSelectedLevelName('');
      setSelectedClassName('');
      return;
    }
    const lvl = hierarchy.find((h) => h.levelName === selectedLevelName) || hierarchy[0];
    if (lvl.levelName !== selectedLevelName) {
      setSelectedLevelName(lvl.levelName);
    }
    const cls = lvl.classes.find((c) => c.className === selectedClassName) || lvl.classes[0];
    if (cls && cls.className !== selectedClassName) {
      setSelectedClassName(cls.className);
    } else if (!cls) {
      setSelectedClassName('');
    }
  }, [hierarchy, selectedLevelName, selectedClassName]);

  const activeLevelObj = useMemo(
    () => hierarchy.find((h) => h.levelName === selectedLevelName) || null,
    [hierarchy, selectedLevelName]
  );

  // Liste des créneaux (professeurs attendus + reçus) pour la classe active
  const classTeacherSlots = useMemo<ExpectedClassTeacherSlot[]>(() => {
    if (!selectedClassName) return [];
    const clsSubs = filteredSubs.filter(
      (s) => s.className.toLowerCase() === selectedClassName.toLowerCase()
    );

    const byKey = new Map<string, ExpectedClassTeacherSlot>();

    for (const t of teachers) {
      if (t.status !== 'active') continue;
      if (t.assignments && t.assignments.length > 0) {
        for (const a of t.assignments) {
          if (a.className.toLowerCase() !== selectedClassName.toLowerCase()) continue;
          const k = `${t.fullName.toLowerCase()}|${a.subjectName.toLowerCase()}`;
          if (!byKey.has(k)) {
            byKey.set(k, {
              key: k,
              teacherName: t.fullName,
              subjectName: a.subjectName,
              submission: null,
              allVersions: [],
            });
          }
        }
      }
    }

    for (const sub of clsSubs) {
      const k = `${sub.teacherName.toLowerCase()}|${sub.subjectName.toLowerCase()}`;
      const existing = byKey.get(k);
      if (!existing) {
        byKey.set(k, {
          key: k,
          teacherName: sub.teacherName,
          subjectName: sub.subjectName,
          submission: sub,
          allVersions: [sub],
        });
      } else {
        existing.allVersions.push(sub);
        if (
          !existing.submission ||
          sub.version > existing.submission.version ||
          (sub.version === existing.submission.version && sub.createdAt > existing.submission.createdAt)
        ) {
          existing.submission = sub;
        }
      }
    }

    return Array.from(byKey.values()).sort((a, b) => {
      if (a.submission && !b.submission) return -1;
      if (!a.submission && b.submission) return 1;
      return a.subjectName.localeCompare(b.subjectName);
    });
  }, [selectedClassName, teachers, filteredSubs]);

  const classReceivedSubIds = useMemo(
    () =>
      classTeacherSlots
        .map((slot) => slot.submission?.id)
        .filter((id): id is string => Boolean(id)),
    [classTeacherSlots]
  );

  const activeSubmission = useMemo(
    () => submissions.find((s) => s.id === selectedSubId) || null,
    [submissions, selectedSubId]
  );

  useEffect(() => {
    if (activeSubmission && activeSubmission.className.toLowerCase() === selectedClassName.toLowerCase()) {
      return;
    }
    const firstWithSub = classTeacherSlots.find((slot) => slot.submission);
    setSelectedSubId(firstWithSub?.submission?.id || null);
  }, [selectedClassName, classTeacherSlots]);

  const handleReview = async (nextStatus: 'validated' | 'needs_revision') => {
    if (!school || !activeSubmission) return;
    if (nextStatus === 'needs_revision' && reviewComment.trim().length < 3) {
      setFeedback('Indiquez brièvement ce que le professeur doit corriger.');
      return;
    }
    setReviewing(true);
    setFeedback(null);
    try {
      await reviewGradeSubmission(school.id, activeSubmission.id, {
        status: nextStatus,
        reviewComment: reviewComment.trim(),
      });
      setReviewComment('');
      onRefresh();
    } catch (e: any) {
      setFeedback(e?.message || 'Action impossible.');
    } finally {
      setReviewing(false);
    }
  };

  const askDeleteSingleSub = (sub: GradeSubmissionItem) => {
    if (!school) return;
    setConfirmState({
      title: 'Supprimer ce relevé ?',
      message: `Voulez-vous vraiment supprimer le relevé ${sub.className} · ${sub.subjectName} (v${sub.version}) de ${sub.teacherName} ?`,
      confirmLabel: 'OK, supprimer',
      onConfirm: async () => {
        setReviewing(true);
        try {
          await deleteGradeSubmission(school.id, sub.id);
          setCheckedSubIds((prev) => prev.filter((id) => id !== sub.id));
          if (selectedSubId === sub.id) setSelectedSubId(null);
          setConfirmState(null);
          onRefresh();
        } finally {
          setReviewing(false);
        }
      },
    });
  };

  const askBulkDeleteSubs = () => {
    if (!school || checkedSubIds.length === 0) return;
    const idsToDelete = [...checkedSubIds];
    setConfirmState({
      title: `Supprimer ${idsToDelete.length} relevé(s) ?`,
      message: `Vous êtes sur le point de supprimer ${idsToDelete.length} relevé(s) sélectionné(s) ainsi que leurs fichiers joints.`,
      confirmLabel: `OK, supprimer (${idsToDelete.length})`,
      onConfirm: async () => {
        setReviewing(true);
        try {
          await bulkDeleteGradeSubmissions(school.id, idsToDelete);
          setCheckedSubIds([]);
          if (selectedSubId && idsToDelete.includes(selectedSubId)) setSelectedSubId(null);
          setConfirmState(null);
          onRefresh();
        } finally {
          setReviewing(false);
        }
      },
    });
  };

  const openEditStudentsModal = (sub: GradeSubmissionItem) => {
    setEditingStudentsSub(sub);
    setDraftStudents(
      (sub.structuredData?.students || []).map((st) => ({
        matricule: st.matricule || '',
        name: st.name || '',
        average: st.average ?? null,
        rank: st.rank || '',
        mention: st.mention || '',
      }))
    );
  };

  const handleSaveEditedStudents = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!school || !editingStudentsSub) return;
    const cleaned = draftStudents.filter((st) => st.name.trim().length > 0);
    setReviewing(true);
    setFeedback(null);
    try {
      await updateSubmissionStudents(school.id, editingStudentsSub.id, cleaned);
      setEditingStudentsSub(null);
      onRefresh();
    } catch (err: any) {
      setFeedback(err?.message || 'Impossible de modifier les moyennes.');
    } finally {
      setReviewing(false);
    }
  };

  const getFileExtension = (urlOrName?: string | null, fallback = 'pdf') => {
    const raw = String(urlOrName || '').split('?')[0];
    const ext = raw.includes('.') ? raw.split('.').pop()?.toLowerCase() : '';
    return ext || fallback;
  };

  if (!school) {
    return (
      <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
        <NoteFlowSectionHeader title="Réception des moyennes" onOpenMobileMenu={onOpenMobileMenu} />
        <div className="flex-1 flex items-center justify-center p-6">
          {loading ? (
            <Loader2 className="w-6 h-6 animate-spin text-[#0051c3]" />
          ) : (
            <div className={`max-w-md w-full rounded-xl border p-6 text-center space-y-3 ${tk.card}`}>
              <Inbox className="w-8 h-8 mx-auto text-[#0051c3]" />
              <h2 className={`text-sm font-bold ${tk.heading}`}>Aucun établissement sélectionné</h2>
              <button
                type="button"
                onClick={onOpenCreateSchool}
                className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Créer mon école</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const allClassSubsChecked =
    classReceivedSubIds.length > 0 &&
    classReceivedSubIds.every((id) => checkedSubIds.includes(id));

  return (
    <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
      <NoteFlowSectionHeader
        title="Réception des moyennes"
        schoolName={school.name}
        academicYear={school.activeAcademicYear}
        onOpenMobileMenu={onOpenMobileMenu}
        actions={
          <div className="flex items-center gap-2">
            <select
              value={selectedTerm}
              onChange={(e) => setSelectedTerm(e.target.value)}
              className={`h-8 px-2.5 rounded-lg text-xs ${tk.input}`}
            >
              <option value="ALL">Toutes périodes</option>
              {terms.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
          </div>
        }
      />

      {/* Filtres compacts */}
      <div className={`px-4 sm:px-6 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 ${tk.subheader}`}>
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'all', label: 'Tous' },
            { id: 'submitted', label: 'En attente' },
            { id: 'validated', label: 'Validés' },
            { id: 'needs_revision', label: 'À corriger' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id as any)}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-[#0051c3] text-white'
                  : isBlack
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${tk.subtle}`} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer prof, matière, classe..."
            className={`w-full h-8 pl-8 pr-3 rounded-lg text-xs ${tk.input}`}
          />
        </div>
      </div>

      {/* Corps en 3 zones hiérarchiques : Niveaux -> Classes & Profs -> Détail relevé */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-6 pb-20 md:pb-6 space-y-5">
        {hierarchy.length === 0 ? (
          <div className={`rounded-xl border p-10 text-center space-y-2 ${tk.card}`}>
            <Inbox className={`w-8 h-8 mx-auto ${tk.subtle}`} />
            <h3 className={`text-sm font-bold ${tk.heading}`}>Aucun niveau ni relevé disponible</h3>
            <p className={`text-xs ${tk.muted}`}>
              Configurez vos niveaux et classes puis invitez vos professeurs à transmettre leurs moyennes.
            </p>
          </div>
        ) : (
          <>
            {/* 1. Bandeau des Niveaux */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <span className={`text-[11px] font-bold uppercase tracking-wider shrink-0 flex items-center gap-1 ${tk.subtle}`}>
                <Layers className="w-3.5 h-3.5" /> Niveaux :
              </span>
              {hierarchy.map((lvl) => {
                const active = lvl.levelName === selectedLevelName;
                return (
                  <button
                    key={lvl.levelName}
                    type="button"
                    onClick={() => {
                      setSelectedLevelName(lvl.levelName);
                      setSelectedClassName(lvl.classes[0]?.className || '');
                    }}
                    className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold shrink-0 flex items-center gap-2 transition cursor-pointer ${
                      active
                        ? 'bg-[#0051c3] border-[#0051c3] text-white'
                        : isBlack
                        ? 'bg-[#111827] border-slate-700 text-slate-200 hover:border-slate-500'
                        : 'bg-white border-slate-300 text-slate-800 hover:border-slate-400'
                    }`}
                  >
                    <span>{lvl.levelName}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                        active
                          ? 'bg-white/20 text-white'
                          : isBlack
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {lvl.totalSubs}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 2. Classes du niveau sélectionné */}
            {activeLevelObj && activeLevelObj.classes.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <span className={`text-[11px] font-bold uppercase tracking-wider shrink-0 ${tk.subtle}`}>
                  Classes ({activeLevelObj.levelName}) :
                </span>
                {activeLevelObj.classes.map((cls) => {
                  const active = cls.className === selectedClassName;
                  return (
                    <button
                      key={cls.className}
                      type="button"
                      onClick={() => setSelectedClassName(cls.className)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold shrink-0 flex items-center gap-2 transition cursor-pointer ${
                        active
                          ? isBlack
                            ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                            : 'bg-blue-50 border-[#0051c3] text-[#0051c3]'
                          : isBlack
                          ? 'bg-[#111827] border-slate-700 text-slate-200 hover:border-slate-500'
                          : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <span>{cls.className}</span>
                      <span className={`text-[10px] tabular-nums ${tk.muted}`}>
                        {cls.validated} val. / {cls.subs.length} reçu(s)
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 3. Split Professeurs de la classe (gauche) + Inspecteur de relevé (droite) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Liste Professeurs & Matières de la classe */}
              <div className={`lg:col-span-4 rounded-xl border overflow-hidden ${tk.card}`}>
                <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${tk.border}`}>
                  <div>
                    <h2 className={`text-sm font-bold ${tk.heading}`}>
                      Classe {selectedClassName || '—'}
                    </h2>
                    <p className={`text-[11px] ${tk.muted}`}>
                      {classTeacherSlots.filter((s) => s.submission).length} reçu(s) sur{' '}
                      {classTeacherSlots.length} matière(s)
                    </p>
                  </div>

                  {isDirector && classReceivedSubIds.length > 0 && (
                    <div className="flex items-center gap-2">
                      <label className={`inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer ${tk.muted}`}>
                        <input
                          type="checkbox"
                          checked={allClassSubsChecked}
                          onChange={() =>
                            setCheckedSubIds(allClassSubsChecked ? [] : classReceivedSubIds)
                          }
                          className="accent-[#0051c3] w-3.5 h-3.5 cursor-pointer"
                        />
                        <span>Tout</span>
                      </label>
                      {checkedSubIds.length > 0 && (
                        <button
                          type="button"
                          onClick={askBulkDeleteSubs}
                          className={`h-6 px-2 rounded text-[11px] inline-flex items-center gap-1 ${tk.btnDanger}`}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>({checkedSubIds.length})</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {classTeacherSlots.length === 0 ? (
                  <div className={`p-6 text-center text-xs ${tk.muted}`}>
                    Aucun professeur affecté ni relevé reçu pour cette classe.
                  </div>
                ) : (
                  <div className={`divide-y max-h-[540px] overflow-y-auto ${tk.divide}`}>
                    {classTeacherSlots.map((slot) => {
                      const sub = slot.submission;
                      const isSelected = sub && sub.id === selectedSubId;
                      return (
                        <div
                          key={slot.key}
                          onClick={() => sub && setSelectedSubId(sub.id)}
                          className={`w-full px-3.5 py-3 text-left flex items-center justify-between gap-2 transition ${
                            sub ? 'cursor-pointer' : 'opacity-65 cursor-default'
                          } ${
                            isSelected
                              ? isBlack
                                ? 'bg-blue-600/20'
                                : 'bg-blue-50'
                              : sub
                              ? tk.tableRowHover
                              : ''
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            {isDirector && sub && (
                              <input
                                type="checkbox"
                                checked={checkedSubIds.includes(sub.id)}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() =>
                                  setCheckedSubIds((prev) =>
                                    prev.includes(sub.id)
                                      ? prev.filter((id) => id !== sub.id)
                                      : [...prev, sub.id]
                                  )
                                }
                                className="accent-[#0051c3] w-3.5 h-3.5 mt-0.5 shrink-0 cursor-pointer"
                              />
                            )}
                            <div className="min-w-0">
                              <div className={`text-xs font-bold truncate ${tk.heading}`}>
                                {slot.subjectName}
                              </div>
                              <div className={`text-[11px] truncate flex items-center gap-1 mt-0.5 ${tk.muted}`}>
                                <User className="w-3 h-3 shrink-0" />
                                <span className="truncate">{slot.teacherName}</span>
                              </div>
                              {sub && (
                                <div className={`text-[10px] mt-0.5 tabular-nums ${tk.subtle}`}>
                                  {sub.termLabel} · v{sub.version} · Moy:{' '}
                                  {sub.structuredData?.classAverage !== undefined &&
                                  sub.structuredData?.classAverage !== null
                                    ? `${Number(sub.structuredData.classAverage).toFixed(2)}/${sub.gradingScale}`
                                    : '—'}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5">
                            {!sub ? (
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${tk.cardMuted}`}>
                                Non envoyé
                              </span>
                            ) : sub.status === 'validated' ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                Validé
                              </span>
                            ) : sub.status === 'needs_revision' ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                                À corriger
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                                En attente
                              </span>
                            )}
                            {sub && <ChevronRight className={`w-3.5 h-3.5 ${tk.subtle}`} />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Détail du relevé sélectionné */}
              <div className={`lg:col-span-8 rounded-xl border overflow-hidden ${tk.card}`}>
                {!activeSubmission ? (
                  <div className="p-12 text-center space-y-2">
                    <Inbox className={`w-8 h-8 mx-auto ${tk.subtle}`} />
                    <p className={`text-xs font-medium ${tk.muted}`}>
                      Sélectionnez un relevé reçu à gauche pour inspecter les moyennes des élèves, télécharger les fichiers et valider.
                    </p>
                  </div>
                ) : (
                  <div className={`divide-y ${tk.divide}`}>
                    {/* En-tête du relevé + Menu 3 traits + Fichiers compacts style Espace Cloud Pro */}
                    <div className="p-4 sm:p-5 space-y-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className={`text-base font-bold ${tk.heading}`}>
                              {activeSubmission.className} · {activeSubmission.subjectName}
                            </h3>
                            <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${tk.cardMuted}`}>
                              v{activeSubmission.version}
                            </span>
                            <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${tk.cardMuted}`}>
                              {activeSubmission.termLabel}
                            </span>
                          </div>
                          <p className={`text-xs ${tk.muted}`}>
                            Envoyé par <strong className={tk.heading}>{activeSubmission.teacherName}</strong> le{' '}
                            {formatDateTimeFr(activeSubmission.createdAt)} · Coeff{' '}
                            {activeSubmission.subjectCoefficient ?? 1} · Barème /{activeSubmission.gradingScale}
                          </p>
                          {activeSubmission.teacherNote && (
                            <p className={`text-xs italic mt-1 ${tk.text}`}>
                              Note du professeur : « {activeSubmission.teacherNote} »
                            </p>
                          )}
                        </div>

                        {canReview && (
                          <NoteFlowRowActionMenu
                            label="Options du relevé"
                            onEdit={() => openEditStudentsModal(activeSubmission)}
                            onDelete={
                              isDirector ? () => askDeleteSingleSub(activeSubmission) : undefined
                            }
                          />
                        )}
                      </div>

                      {/* Fichiers joints compacts style Espace Cloud Pro (demi-taille, vrais logos PDF/Word/Excel) */}
                      {(activeSubmission.files.pdfUrl ||
                        activeSubmission.files.wordUrl ||
                        activeSubmission.files.excelUrl ||
                        activeSubmission.files.extraUrl) && (
                        <div className="flex items-center gap-2 flex-wrap">
                          {activeSubmission.files.pdfUrl && (
                            <NoteFlowCompactFileCard
                              extension="pdf"
                              title={`${activeSubmission.className} — ${activeSubmission.subjectName}`}
                              fileName={`${activeSubmission.className}_${activeSubmission.subjectName}_${activeSubmission.termLabel}.pdf`}
                              meta="PDF officiel"
                              href={resolveNoteFlowMediaUrl(activeSubmission.files.pdfUrl) || '#'}
                            />
                          )}
                          {activeSubmission.files.wordUrl && (
                            <NoteFlowCompactFileCard
                              extension="docx"
                              title={`${activeSubmission.className} — ${activeSubmission.subjectName}`}
                              fileName={`${activeSubmission.className}_${activeSubmission.subjectName}_${activeSubmission.termLabel}.docx`}
                              meta="Document Word"
                              href={resolveNoteFlowMediaUrl(activeSubmission.files.wordUrl) || '#'}
                            />
                          )}
                          {activeSubmission.files.excelUrl && (
                            <NoteFlowCompactFileCard
                              extension="xlsx"
                              title={`${activeSubmission.className} — ${activeSubmission.subjectName}`}
                              fileName={`${activeSubmission.className}_${activeSubmission.subjectName}_${activeSubmission.termLabel}.xlsx`}
                              meta="Tableur Excel"
                              href={resolveNoteFlowMediaUrl(activeSubmission.files.excelUrl) || '#'}
                            />
                          )}
                          {activeSubmission.files.extraUrl && (
                            <NoteFlowCompactFileCard
                              extension={getFileExtension(
                                activeSubmission.files.extraFileName || activeSubmission.files.extraUrl,
                                'pdf'
                              )}
                              title={
                                activeSubmission.files.extraFileName ||
                                `${activeSubmission.className} — ${activeSubmission.subjectName}`
                              }
                              fileName={
                                activeSubmission.files.extraFileName ||
                                `${activeSubmission.className}_${activeSubmission.subjectName}_${activeSubmission.termLabel}.${getFileExtension(
                                  activeSubmission.files.extraUrl,
                                  'pdf'
                                )}`
                              }
                              meta="Fichier joint"
                              href={resolveNoteFlowMediaUrl(activeSubmission.files.extraUrl) || '#'}
                            />
                          )}
                        </div>
                      )}
                    </div>

                    {/* Statistiques rapides du relevé */}
                    <div className={`px-4 sm:px-5 py-3 grid grid-cols-3 gap-3 ${tk.cardMuted}`}>
                      <div>
                        <div className={`text-[11px] ${tk.muted}`}>Effectif</div>
                        <div className={`text-sm font-bold tabular-nums ${tk.heading}`}>
                          {activeSubmission.structuredData?.studentCount ??
                            activeSubmission.structuredData?.students?.length ??
                            '—'}{' '}
                          élève(s)
                        </div>
                      </div>
                      <div>
                        <div className={`text-[11px] ${tk.muted}`}>Moyenne de classe</div>
                        <div className={`text-sm font-bold tabular-nums ${tk.heading}`}>
                          {activeSubmission.structuredData?.classAverage !== undefined &&
                          activeSubmission.structuredData?.classAverage !== null
                            ? `${Number(activeSubmission.structuredData.classAverage).toFixed(2)} / ${activeSubmission.gradingScale}`
                            : '—'}
                        </div>
                      </div>
                      <div>
                        <div className={`text-[11px] ${tk.muted}`}>Taux de réussite</div>
                        <div className={`text-sm font-bold tabular-nums ${tk.heading}`}>
                          {activeSubmission.structuredData?.passRate !== undefined &&
                          activeSubmission.structuredData?.passRate !== null
                            ? `${Math.round(Number(activeSubmission.structuredData.passRate))}%`
                            : '—'}
                        </div>
                      </div>
                    </div>

                    {/* Tableau des élèves reçus */}
                    <div className="max-h-80 overflow-auto">
                      {Array.isArray(activeSubmission.structuredData?.students) &&
                      activeSubmission.structuredData.students.length > 0 ? (
                        <table className="w-full text-left border-collapse">
                          <thead className="sticky top-0 z-10">
                            <tr className={`text-[11px] font-bold uppercase tracking-wide ${tk.tableHead}`}>
                              <th className="py-2 px-4 w-12">#</th>
                              <th className="py-2 px-3">Matricule</th>
                              <th className="py-2 px-3">Nom & Prénoms</th>
                              <th className="py-2 px-3 text-right">Moyenne</th>
                              <th className="py-2 px-3 text-center">Rang</th>
                              <th className="py-2 px-4">Appréciation</th>
                            </tr>
                          </thead>
                          <tbody className={`divide-y text-xs ${tk.divide}`}>
                            {activeSubmission.structuredData.students.map((st, idx) => (
                              <tr key={`${st.name}-${idx}`} className={tk.tableRowHover}>
                                <td className={`py-2 px-4 tabular-nums ${tk.subtle}`}>{idx + 1}</td>
                                <td className={`py-2 px-3 font-mono text-[11px] ${tk.muted}`}>
                                  {st.matricule || '—'}
                                </td>
                                <td className={`py-2 px-3 font-semibold ${tk.heading}`}>{st.name}</td>
                                <td className="py-2 px-3 text-right font-bold tabular-nums">
                                  {st.average !== null && st.average !== undefined
                                    ? Number(st.average).toFixed(2)
                                    : '—'}
                                </td>
                                <td className={`py-2 px-3 text-center tabular-nums ${tk.muted}`}>
                                  {st.rank || '—'}
                                </td>
                                <td className={`py-2 px-4 ${tk.muted}`}>{st.mention || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <div className={`p-6 text-center text-xs ${tk.muted}`}>
                          Détail ligne par ligne non joint (consultez le fichier PDF/Excel/Word ci-dessus).
                        </div>
                      )}
                    </div>

                    {/* Barre de validation Direction / Censeur */}
                    {canReview && (
                      <div className="p-4 sm:p-5 space-y-3">
                        {feedback && (
                          <div className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>{feedback}</span>
                          </div>
                        )}
                        {activeSubmission.reviewComment && (
                          <div className={`p-2.5 rounded-lg border text-xs ${tk.cardMuted}`}>
                            <strong>Dernier avis direction ({activeSubmission.reviewedByName}) :</strong>{' '}
                            {activeSubmission.reviewComment}
                          </div>
                        )}
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={reviewComment}
                            onChange={(e) => setReviewComment(e.target.value)}
                            placeholder="Commentaire pour le professeur (obligatoire pour demander une correction)..."
                            className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                          />
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={reviewing}
                              onClick={() => handleReview('validated')}
                              className="h-9 px-4 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Valider</span>
                            </button>
                            <button
                              type="button"
                              disabled={reviewing}
                              onClick={() => handleReview('needs_revision')}
                              className={`h-9 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnDanger}`}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Correction</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Modale d'édition rapide des élèves/moyennes d'un relevé */}
      {editingStudentsSub &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100080] bg-slate-950/65 backdrop-blur-[1px] flex items-center justify-center p-4"
            onClick={() => !reviewing && setEditingStudentsSub(null)}
          >
            <div
              className={`w-full max-w-3xl max-h-[88vh] rounded-xl overflow-hidden flex flex-col ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-5 py-3.5 border-b flex items-center justify-between ${tk.modalHeader}`}>
                <div className="flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
                  <div>
                    <h3 className={`text-sm font-bold ${tk.heading}`}>
                      Modifier les moyennes — {editingStudentsSub.className} · {editingStudentsSub.subjectName}
                    </h3>
                    <p className={`text-[11px] ${tk.muted}`}>
                      Corrigez directement un nom, matricule ou moyenne (les statistiques de classe sont recalculées automatiquement).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !reviewing && setEditingStudentsSub(null)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEditedStudents} className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 overflow-y-auto p-4 space-y-2">
                  {draftStudents.map((st, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={st.matricule || ''}
                        onChange={(e) =>
                          setDraftStudents((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, matricule: e.target.value } : row))
                          )
                        }
                        placeholder="Matricule"
                        className={`col-span-3 h-8 px-2.5 rounded-lg text-xs font-mono ${tk.input}`}
                      />
                      <input
                        type="text"
                        value={st.name}
                        onChange={(e) =>
                          setDraftStudents((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                          )
                        }
                        placeholder="Nom & Prénoms"
                        className={`col-span-5 h-8 px-2.5 rounded-lg text-xs ${tk.input}`}
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={editingStudentsSub.gradingScale || 20}
                        value={st.average ?? ''}
                        onChange={(e) => {
                          const v = e.target.value === '' ? null : Number(e.target.value);
                          setDraftStudents((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, average: Number.isFinite(v as number) ? v : null } : row
                            )
                          );
                        }}
                        placeholder="Moy."
                        className={`col-span-2 h-8 px-2 rounded-lg text-xs text-right tabular-nums ${tk.input}`}
                      />
                      <input
                        type="text"
                        value={st.mention || ''}
                        onChange={(e) =>
                          setDraftStudents((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, mention: e.target.value } : row))
                          )
                        }
                        placeholder="Mention"
                        className={`col-span-2 h-8 px-2 rounded-lg text-xs ${tk.input}`}
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setDraftStudents((prev) => [
                        ...prev,
                        { matricule: '', name: '', average: null, rank: '', mention: '' },
                      ])
                    }
                    className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 mt-2 ${tk.btnSecondary}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Ajouter un élève</span>
                  </button>
                </div>

                <div className={`px-5 py-3 border-t flex justify-end gap-2 ${tk.border}`}>
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => setEditingStudentsSub(null)}
                    className={`h-8 px-3.5 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={reviewing}
                    className={`h-8 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    {reviewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>Enregistrer les moyennes</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      <NoteFlowConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || 'Confirmer'}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'OK, supprimer'}
        busy={reviewing}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
      />
    </div>
  );
};
