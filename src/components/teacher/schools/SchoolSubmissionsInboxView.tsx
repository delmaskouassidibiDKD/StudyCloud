/**
 * StudyCloud — NoteFlow École : Réception hiérarchique des moyennes (Style MaintPro)
 * Navigation naturelle en cascade :
 *   1. Niveaux (ex: 6e, 5e, 4e...)
 *   2. Classes du niveau (ex: 5e 1, 5e 2, 5e 3) avec avancement reçus/attendus
 *   3. Liste des professeurs & matières de la classe (envoyés + en attente d'envoi)
 *   4. Inspection détaillée du relevé (tableau des élèves, fichiers PDF/Word/Excel, Valider / Demander correction)
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Inbox,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import {
  deleteGradeSubmission,
  resolveNoteFlowMediaUrl,
  reviewGradeSubmission,
  type GradeSubmissionItem,
  type SchoolWorkspaceResponse,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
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

  // Construire l'arbre Niveaux -> Classes en combinant la structure officielle ET les soumissions reçues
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

  // Construire la liste des créneaux (professeurs attendus + reçus) pour la classe active
  const classTeacherSlots = useMemo<ExpectedClassTeacherSlot[]>(() => {
    if (!selectedClassName) return [];
    const clsSubs = filteredSubs.filter(
      (s) => s.className.toLowerCase() === selectedClassName.toLowerCase()
    );

    const byKey = new Map<string, ExpectedClassTeacherSlot>();

    // 1. Ajouter d'abord les professeurs affectés à cette classe (même s'ils n'ont pas encore envoyé !)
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

    // 2. Fusionner toutes les soumissions reçues pour cette classe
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

  const activeSubmission = useMemo(
    () => submissions.find((s) => s.id === selectedSubId) || null,
    [submissions, selectedSubId]
  );

  // Sélectionner automatiquement le premier relevé reçu de la classe active si rien n'est sélectionné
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

  const handleDeleteSub = async (subId: string) => {
    if (!school) return;
    setReviewing(true);
    try {
      await deleteGradeSubmission(school.id, subId);
      setSelectedSubId(null);
      onRefresh();
    } finally {
      setReviewing(false);
    }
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
                  ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100'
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
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
        {/* 1. Bandeau des Niveaux */}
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
                        ? 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-600'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span>{lvl.levelName}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                        active ? 'bg-white/20 text-white' : isBlack ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'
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
                          ? 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-700'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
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
                <div className={`px-4 py-3 border-b flex items-center justify-between ${tk.border}`}>
                  <div>
                    <h2 className={`text-sm font-bold ${tk.heading}`}>
                      Classe {selectedClassName || '—'}
                    </h2>
                    <p className={`text-[11px] ${tk.muted}`}>
                      {classTeacherSlots.filter((s) => s.submission).length} reçu(s) sur{' '}
                      {classTeacherSlots.length} matière(s)
                    </p>
                  </div>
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
                        <button
                          key={slot.key}
                          type="button"
                          disabled={!sub}
                          onClick={() => sub && setSelectedSubId(sub.id)}
                          className={`w-full px-4 py-3 text-left flex items-center justify-between gap-2 transition ${
                            sub ? 'cursor-pointer' : 'opacity-65 cursor-default'
                          } ${
                            isSelected
                              ? isBlack
                                ? 'bg-blue-600/15'
                                : 'bg-blue-50/80'
                              : sub
                              ? tk.tableRowHover
                              : ''
                          }`}
                        >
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

                          <div className="shrink-0 flex items-center gap-1.5">
                            {!sub ? (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${tk.cardMuted}`}>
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
                        </button>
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
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {/* En-tête du relevé */}
                    <div className="p-4 sm:p-5 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className={`text-base font-bold ${tk.heading}`}>
                            {activeSubmission.className} · {activeSubmission.subjectName}
                          </h3>
                          <span className={`px-2 py-0.5 rounded text-[11px] font-mono ${tk.cardMuted}`}>
                            v{activeSubmission.version}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${tk.cardMuted}`}>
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

                      {/* Fichiers joints téléchargeables */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {activeSubmission.files.pdfUrl && (
                          <a
                            href={resolveNoteFlowMediaUrl(activeSubmission.files.pdfUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                          >
                            <FileText className="w-3.5 h-3.5 text-rose-500" />
                            <span>PDF</span>
                          </a>
                        )}
                        {activeSubmission.files.wordUrl && (
                          <a
                            href={resolveNoteFlowMediaUrl(activeSubmission.files.wordUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                          >
                            <FileText className="w-3.5 h-3.5 text-blue-600" />
                            <span>Word</span>
                          </a>
                        )}
                        {activeSubmission.files.excelUrl && (
                          <a
                            href={resolveNoteFlowMediaUrl(activeSubmission.files.excelUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Excel</span>
                          </a>
                        )}
                        {activeSubmission.files.extraUrl && (
                          <a
                            href={resolveNoteFlowMediaUrl(activeSubmission.files.extraUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{activeSubmission.files.extraFileName || 'Pièce jointe'}</span>
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Statistiques rapides du relevé */}
                    <div className="px-4 sm:px-5 py-3 grid grid-cols-3 gap-3 bg-slate-50/70 dark:bg-[#0b1120]/60">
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
                            <tr className={`text-[11px] font-semibold uppercase tracking-wide ${tk.tableHead}`}>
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
                            {isDirector && (
                              <button
                                type="button"
                                disabled={reviewing}
                                onClick={() => handleDeleteSub(activeSubmission.id)}
                                className={`h-9 w-9 rounded-lg inline-flex items-center justify-center ${tk.btnSecondary}`}
                                title="Supprimer ce relevé"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                              </button>
                            )}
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
    </div>
  );
};
