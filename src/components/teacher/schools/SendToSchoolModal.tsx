/**
 * StudyCloud — NoteFlow : Modale « Envoyer à l'école » (Style MaintPro)
 * Déclenchée depuis les tableurs NoteFlow (Matière, Moyenne Trimestrielle, Moyenne Annuelle).
 * - Étape 1 : Sélectionner une école déjà reliée OU rechercher l'école / coller le lien + code secret
 * - Étape 2 : Sélection guidée en cascade Niveau -> Classe -> Matière (filtrée selon les affectations
 *   exactes du professeur dans cette école) + choix des formats à joindre :
 *   Word (.docx), PDF, Excel (.xlsx), ou « Tout envoyer en même temps ».
 */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildGradebookSelectivePack,
  type GradebookExportDataset,
} from '../../../utils/gradebookExportUtils';
import {
  extractDropTokenFromInput,
  fetchTeacherLinkedSchools,
  resolveNoteFlowMediaUrl,
  searchRegisteredSchools,
  submitGradesAsTeacher,
  verifyTeacherSchoolAccess,
  type SchoolSpaceSummary,
  type SchoolStructureItem,
  type StructuredStudentRecord,
  type SubmissionType,
  type TeacherAssignmentItem,
  type TeacherLinkedSchool,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowThemeToggleButton } from './SchoolWorkspaceShell';
import { getNfTokens, useNoteFlowSchoolTheme } from './noteflowSchoolTheme';

export interface SendToSchoolDefaultContext {
  academicYear: string;
  levelName: string;
  className: string;
  termLabel: string;
  subjectName: string;
  subjectCoefficient?: number | null;
  gradingScale?: number;
  submissionType: SubmissionType;
  students?: StructuredStudentRecord[];
}

interface SendToSchoolModalProps {
  open: boolean;
  onClose: () => void;
  getExportDataset: () => GradebookExportDataset;
  defaultContext: SendToSchoolDefaultContext;
}

function parseStudentsFromDataset(ds: GradebookExportDataset): StructuredStudentRecord[] {
  const nameIdx = Number.isFinite(ds.nameColumnIndex) ? ds.nameColumnIndex : 1;
  const headersLower = ds.headers.map((h) => String(h || '').toLowerCase());
  const matIdx = headersLower.findIndex((h) => h.includes('mat'));
  const avgIdx = headersLower.findIndex((h) => h.includes('moy'));
  const rankIdx = headersLower.findIndex((h) => h.includes('rang'));
  const mentionIdx = headersLower.findIndex((h) => h.includes('appr') || h.includes('mention'));

  const out: StructuredStudentRecord[] = [];
  for (const row of ds.rows || []) {
    const name = String(row[nameIdx] ?? '').trim();
    if (!name) continue;
    const rawAvg = avgIdx >= 0 ? String(row[avgIdx] ?? '').replace(',', '.').trim() : '';
    const parsed = rawAvg ? Number(rawAvg) : NaN;
    out.push({
      name,
      matricule: matIdx >= 0 ? String(row[matIdx] ?? '').trim() : '',
      average: Number.isFinite(parsed) ? parsed : null,
      rank: rankIdx >= 0 ? String(row[rankIdx] ?? '').trim() : '',
      mention: mentionIdx >= 0 ? String(row[mentionIdx] ?? '').trim() : '',
    });
  }
  return out;
}

export const SendToSchoolModal: React.FC<SendToSchoolModalProps> = ({
  open,
  onClose,
  getExportDataset,
  defaultContext,
}) => {
  const { isBlack, toggleBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const [loadingLinks, setLoadingLinks] = useState(false);
  const [linkedSchools, setLinkedSchools] = useState<TeacherLinkedSchool[]>([]);
  const [mode, setMode] = useState<'linked' | 'search' | 'link'>('linked');

  const [selectedLinkId, setSelectedLinkId] = useState<string>('');
  const [schoolQuery, setSchoolQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SchoolSpaceSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [pickedSchool, setPickedSchool] = useState<SchoolSpaceSummary | null>(null);
  const [dropLinkInput, setDropLinkInput] = useState('');
  const [secretCode, setSecretCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [verifiedTarget, setVerifiedTarget] = useState<{
    schoolId: string;
    schoolName: string;
    schoolCode: string;
    teacherId: string;
    teacherName: string;
    structure: SchoolStructureItem[];
    assignments: TeacherAssignmentItem[];
    assignedClasses: string[];
    assignedSubjects: string[];
    secretCodeUsed?: string;
  } | null>(null);

  // Métadonnées d'envoi
  const [academicYear, setAcademicYear] = useState(defaultContext.academicYear || '2026 - 2027');
  const [levelName, setLevelName] = useState(defaultContext.levelName || '');
  const [className, setClassName] = useState(defaultContext.className || '');
  const [termLabel, setTermLabel] = useState(defaultContext.termLabel || 'Trimestre 1');
  const [subjectName, setSubjectName] = useState(defaultContext.subjectName || '');
  const [subjectCoeff, setSubjectCoeff] = useState<string>(
    defaultContext.subjectCoefficient !== undefined && defaultContext.subjectCoefficient !== null
      ? String(defaultContext.subjectCoefficient)
      : '1'
  );
  const [teacherNote, setTeacherNote] = useState('');

  // Choix explicite des formats à envoyer
  const [sendPdf, setSendPdf] = useState(true);
  const [sendWord, setSendWord] = useState(true);
  const [sendExcel, setSendExcel] = useState(true);

  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<{
    version: number;
    schoolName: string;
    formatsLabel: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSentInfo(null);
    setVerifiedTarget(null);
    setSendPdf(true);
    setSendWord(true);
    setSendExcel(true);
    setAcademicYear(defaultContext.academicYear || '2026 - 2027');
    setLevelName(defaultContext.levelName || '');
    setClassName(defaultContext.className || '');
    setTermLabel(defaultContext.termLabel || 'Trimestre 1');
    setSubjectName(defaultContext.subjectName || '');
    setSubjectCoeff(
      defaultContext.subjectCoefficient !== undefined && defaultContext.subjectCoefficient !== null
        ? String(defaultContext.subjectCoefficient)
        : '1'
    );

    let cancelled = false;
    setLoadingLinks(true);
    fetchTeacherLinkedSchools()
      .then((list) => {
        if (cancelled) return;
        setLinkedSchools(list);
        if (list.length > 0) {
          setMode('linked');
          setSelectedLinkId(list[0].school.id);
        } else {
          setMode('search');
        }
      })
      .catch(() => {
        if (!cancelled) setMode('search');
      })
      .finally(() => {
        if (!cancelled) setLoadingLinks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, defaultContext]);

  const activeLinkedObj = useMemo(
    () => linkedSchools.find((l) => l.school.id === selectedLinkId) || null,
    [linkedSchools, selectedLinkId]
  );

  // Suggestions en cascade Niveau -> Classe -> Matière (guidées par les affectations du prof)
  const cascadeOptions = useMemo(() => {
    const struct = verifiedTarget?.structure || [];
    const assigns = verifiedTarget?.assignments || [];
    const levelById = new Map(struct.filter((i) => i.kind === 'level').map((l) => [l.id, l.name]));
    const structLevels = struct.filter((i) => i.kind === 'level');
    const structClasses = struct.filter((i) => i.kind === 'class');
    const structTerms = Array.from(new Set(struct.filter((i) => i.kind === 'term').map((i) => i.name)));
    const structSubjects = struct.filter((i) => i.kind === 'subject');

    const hasStructuredAssigns = assigns.length > 0;

    // 1. Niveaux disponibles
    let levelsList: string[] = [];
    if (hasStructuredAssigns) {
      levelsList = Array.from(new Set(assigns.map((a) => a.levelName).filter(Boolean)));
    }
    if (levelsList.length === 0) {
      levelsList = Array.from(new Set(structLevels.map((l) => l.name)));
    }

    // 2. Classes disponibles (filtrées par niveau si choisi)
    let classesList: string[] = [];
    if (hasStructuredAssigns) {
      const byLvl = levelName
        ? assigns.filter((a) => !a.levelName || a.levelName.toLowerCase() === levelName.toLowerCase())
        : assigns;
      classesList = Array.from(new Set((byLvl.length > 0 ? byLvl : assigns).map((a) => a.className).filter(Boolean)));
    } else if (verifiedTarget?.assignedClasses && verifiedTarget.assignedClasses.length > 0) {
      classesList = verifiedTarget.assignedClasses;
    } else {
      const matchedLevel = structLevels.find((l) => l.name.toLowerCase() === levelName.toLowerCase());
      const filteredCls = matchedLevel
        ? structClasses.filter((c) => c.parent_id === matchedLevel.id)
        : structClasses;
      classesList = Array.from(
        new Set((filteredCls.length > 0 ? filteredCls : structClasses).map((c) => c.name))
      );
    }

    // 3. Matières disponibles (filtrées par classe si affectations précises)
    let subjectsList: string[] = [];
    if (hasStructuredAssigns) {
      const byClass = className
        ? assigns.filter((a) => a.className.toLowerCase() === className.toLowerCase())
        : assigns;
      subjectsList = Array.from(
        new Set((byClass.length > 0 ? byClass : assigns).map((a) => a.subjectName).filter(Boolean))
      );
    } else if (verifiedTarget?.assignedSubjects && verifiedTarget.assignedSubjects.length > 0) {
      subjectsList = verifiedTarget.assignedSubjects;
    } else {
      const matchedLevel = structLevels.find((l) => l.name.toLowerCase() === levelName.toLowerCase());
      const lvlSubjs = matchedLevel
        ? structSubjects.filter((s) => s.parent_id === matchedLevel.id || !s.parent_id)
        : structSubjects;
      subjectsList = Array.from(new Set(lvlSubjs.map((s) => s.name)));
    }

    return {
      hasStructuredAssigns,
      levelsList,
      classesList,
      subjectsList,
      termsList: structTerms,
      levelById,
      structClasses,
    };
  }, [verifiedTarget, levelName, className]);

  // Pré-remplir intelligemment quand l'école est sélectionnée
  const hydrateTargetAndDefaults = (target: NonNullable<typeof verifiedTarget>) => {
    setVerifiedTarget(target);
    const assigns = target.assignments || [];
    if (assigns.length > 0) {
      // Chercher une correspondance avec le contexte actuel, sinon prendre la 1ère affectation du prof
      const exact =
        assigns.find(
          (a) =>
            a.className.toLowerCase() === defaultContext.className.toLowerCase() &&
            a.subjectName.toLowerCase() === defaultContext.subjectName.toLowerCase()
        ) ||
        assigns.find((a) => a.className.toLowerCase() === defaultContext.className.toLowerCase()) ||
        assigns[0];
      if (exact) {
        if (exact.levelName) setLevelName(exact.levelName);
        if (exact.className) setClassName(exact.className);
        if (exact.subjectName && defaultContext.submissionType === 'subject') {
          setSubjectName(exact.subjectName);
        }
      }
    }
  };

  const handleSearchSchools = async () => {
    setSearching(true);
    setError(null);
    try {
      const res = await searchRegisteredSchools(schoolQuery);
      setSearchResults(res);
    } catch (e: any) {
      setError(e?.message || 'Recherche impossible.');
    } finally {
      setSearching(false);
    }
  };

  const handleVerifyNewSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretCode.trim()) {
      setError("Veuillez saisir le code secret fourni par l'école.");
      return;
    }
    const token = mode === 'link' ? extractDropTokenFromInput(dropLinkInput) : '';
    if (mode === 'link' && !token) {
      setError("Collez le lien de dépôt complet envoyé par votre établissement.");
      return;
    }
    if (mode === 'search' && !pickedSchool) {
      setError("Sélectionnez d'abord votre école dans la liste.");
      return;
    }

    setVerifying(true);
    setError(null);
    try {
      const res = await verifyTeacherSchoolAccess({
        dropToken: mode === 'link' ? token : undefined,
        schoolSpaceId: mode === 'search' ? pickedSchool?.id : undefined,
        secretCode: secretCode.trim(),
        rememberLink: true,
      });
      hydrateTargetAndDefaults({
        schoolId: res.school.id,
        schoolName: res.school.name,
        schoolCode: res.school.schoolCode,
        teacherId: res.teacher.id,
        teacherName: res.teacher.fullName,
        structure: res.structure || [],
        assignments: res.teacher.assignments || [],
        assignedClasses: res.teacher.assignedClasses || [],
        assignedSubjects: res.teacher.assignedSubjects || [],
        secretCodeUsed: secretCode.trim(),
      });
    } catch (err: any) {
      setError(err?.message || 'Code secret invalide.');
    } finally {
      setVerifying(false);
    }
  };

  const handleSelectLinkedAndContinue = () => {
    if (!activeLinkedObj) return;
    hydrateTargetAndDefaults({
      schoolId: activeLinkedObj.school.id,
      schoolName: activeLinkedObj.school.name,
      schoolCode: activeLinkedObj.school.schoolCode,
      teacherId: activeLinkedObj.teacherId,
      teacherName: activeLinkedObj.teacherName,
      structure: activeLinkedObj.structure || [],
      assignments: activeLinkedObj.assignments || [],
      assignedClasses: activeLinkedObj.assignedClasses || [],
      assignedSubjects: activeLinkedObj.assignedSubjects || [],
    });
  };

  const allFormatsSelected = sendPdf && sendWord && sendExcel;
  const toggleAllFormats = () => {
    const next = !allFormatsSelected;
    setSendPdf(next);
    setSendWord(next);
    setSendExcel(next);
  };

  const handleSendGrades = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedTarget) return;
    if (!className.trim() || !subjectName.trim() || !termLabel.trim()) {
      setError('Veuillez renseigner la classe, la période et la matière.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      const dataset = getExportDataset();
      const students =
        defaultContext.students && defaultContext.students.length > 0
          ? defaultContext.students
          : parseStudentsFromDataset(dataset);

      const numericAvgs = students
        .map((s) => s.average)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const scale = defaultContext.gradingScale || 20;
      const classAverage =
        numericAvgs.length > 0 ? numericAvgs.reduce((a, b) => a + b, 0) / numericAvgs.length : null;
      const passRate =
        numericAvgs.length > 0
          ? (numericAvgs.filter((v) => v >= scale / 2).length / numericAvgs.length) * 100
          : null;

      let pdfBase64: string | undefined;
      let wordBase64: string | undefined;
      let excelBase64: string | undefined;
      if (sendPdf || sendWord || sendExcel) {
        const pack = await buildGradebookSelectivePack(dataset, {
          pdf: sendPdf,
          word: sendWord,
          excel: sendExcel,
        });
        pdfBase64 = pack.pdfBase64;
        wordBase64 = pack.wordBase64;
        excelBase64 = pack.excelBase64;
      }

      const parsedCoeff = Number(String(subjectCoeff).replace(',', '.'));
      const res = await submitGradesAsTeacher({
        schoolSpaceId: verifiedTarget.schoolId,
        teacherId: verifiedTarget.teacherId,
        secretCode: verifiedTarget.secretCodeUsed,
        academicYear: academicYear.trim() || '2026 - 2027',
        levelName: levelName.trim() || 'Général',
        className: className.trim(),
        termLabel: termLabel.trim(),
        subjectName: subjectName.trim(),
        subjectCoefficient: Number.isFinite(parsedCoeff) && parsedCoeff > 0 ? parsedCoeff : 1,
        gradingScale: scale,
        submissionType: defaultContext.submissionType,
        teacherNote: teacherNote.trim() || undefined,
        structuredData: {
          title: dataset.title,
          subtitle: dataset.subtitle,
          headers: dataset.headers,
          rows: dataset.rows,
          footerRow: dataset.footerRow,
          nameColumnIndex: dataset.nameColumnIndex,
          students,
          classAverage,
          studentCount: students.length,
          passRate,
        },
        pdfBase64,
        wordBase64,
        excelBase64,
      });

      const chosen = [sendPdf && 'PDF', sendWord && 'Word', sendExcel && 'Excel'].filter(Boolean);
      setSentInfo({
        version: res.submission.version,
        schoolName: verifiedTarget.schoolName,
        formatsLabel:
          chosen.length > 0 ? `Données structurées + ${chosen.join(', ')}` : 'Données structurées uniquement',
      });
    } catch (err: any) {
      setError(err?.message || "Impossible d'envoyer les notes à l'établissement.");
    } finally {
      setSending(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100050] bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={() => !sending && !verifying && onClose()}
    >
      <div
        className={`w-full max-w-xl max-h-[92vh] rounded-xl overflow-hidden flex flex-col ${tk.modalPanel}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`px-5 py-3.5 flex items-center justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0051c3] text-white flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className={`text-sm font-bold truncate ${tk.heading}`}>Envoyer mes moyennes à l’école</h2>
              <p className={`text-[11px] truncate ${tk.muted}`}>
                Choisissez votre école, votre classe/matière et vos formats (Word, PDF, Excel).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <NoteFlowThemeToggleButton isBlack={isBlack} onToggle={toggleBlack} compact />
            <button
              type="button"
              onClick={() => !sending && onClose()}
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Stepper */}
        {!sentInfo && (
          <div className={`px-5 py-2.5 border-b grid grid-cols-2 gap-2 text-xs font-semibold ${tk.border} ${tk.cardMuted}`}>
            <div className={`flex items-center gap-2 ${!verifiedTarget ? tk.heading : tk.muted}`}>
              <span
                className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-bold ${
                  !verifiedTarget ? 'bg-[#0051c3] text-white' : 'bg-emerald-600 text-white'
                }`}
              >
                {verifiedTarget ? '✓' : '1'}
              </span>
              <span>Établissement & Code</span>
            </div>
            <div className={`flex items-center gap-2 ${verifiedTarget ? tk.heading : tk.subtle}`}>
              <span
                className={`w-5 h-5 rounded-md border flex items-center justify-center text-[11px] font-bold ${
                  verifiedTarget ? 'bg-[#0051c3] text-white border-[#0051c3]' : tk.border
                }`}
              >
                2
              </span>
              <span>Classe, Matière & Formats</span>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                isBlack
                  ? 'bg-rose-950/50 border-rose-800 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {sentInfo ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className={`text-base font-bold ${tk.heading}`}>
                  Moyennes transmises à {sentInfo.schoolName}
                </h3>
                <p className={`text-xs max-w-sm mx-auto ${tk.muted}`}>
                  Version <strong>v{sentInfo.version}</strong> enregistrée ({sentInfo.formatsLabel}).
                </p>
              </div>
              <button type="button" onClick={onClose} className={`h-9 px-6 rounded-lg text-xs ${tk.btnPrimary}`}>
                Fermer
              </button>
            </div>
          ) : !verifiedTarget ? (
            /* ÉTAPE 1 : CONNEXION À L'ÉCOLE */
            <div className="space-y-4">
              <div
                className={`grid grid-cols-3 p-1 rounded-lg border text-xs font-semibold ${
                  isBlack ? 'bg-[#0b1120] border-slate-800' : 'bg-slate-100 border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setMode('linked')}
                  className={`h-8 rounded-md transition cursor-pointer ${
                    mode === 'linked'
                      ? isBlack
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-[#0051c3] shadow-2xs'
                      : tk.muted
                  }`}
                >
                  Mes écoles ({linkedSchools.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMode('search')}
                  className={`h-8 rounded-md transition cursor-pointer ${
                    mode === 'search'
                      ? isBlack
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-[#0051c3] shadow-2xs'
                      : tk.muted
                  }`}
                >
                  Rechercher
                </button>
                <button
                  type="button"
                  onClick={() => setMode('link')}
                  className={`h-8 rounded-md transition cursor-pointer ${
                    mode === 'link'
                      ? isBlack
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-[#0051c3] shadow-2xs'
                      : tk.muted
                  }`}
                >
                  Lien de dépôt
                </button>
              </div>

              {mode === 'linked' ? (
                loadingLinks ? (
                  <div className="py-10 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[#0051c3]" />
                  </div>
                ) : linkedSchools.length === 0 ? (
                  <div className={`p-5 rounded-xl border text-center space-y-2 ${tk.cardMuted}`}>
                    <Building2 className={`w-7 h-7 mx-auto ${tk.subtle}`} />
                    <p className={`text-xs ${tk.muted}`}>
                      Aucune école encore reliée. Utilisez « Rechercher » ou « Lien de dépôt » avec votre code secret.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {linkedSchools.map((link) => {
                      const active = link.school.id === selectedLinkId;
                      return (
                        <button
                          key={link.school.id}
                          type="button"
                          onClick={() => setSelectedLinkId(link.school.id)}
                          className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                            active
                              ? isBlack
                                ? 'bg-blue-600/15 border-blue-500'
                                : 'bg-blue-50/70 border-[#0051c3]'
                              : tk.cardMuted
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {link.school.logoUrl ? (
                              <img
                                src={resolveNoteFlowMediaUrl(link.school.logoUrl)}
                                alt=""
                                className="w-9 h-9 rounded-lg object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-[#0051c3] text-white font-bold text-xs flex items-center justify-center shrink-0">
                                {(link.school.shortName || link.school.name).slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className={`text-xs font-bold truncate ${tk.heading}`}>{link.school.name}</div>
                              <div className={`text-[11px] truncate ${tk.muted}`}>
                                {link.teacherName} · {link.school.schoolCode}
                              </div>
                            </div>
                          </div>
                          {active && <CheckCircle2 className="w-4 h-4 text-[#0051c3] dark:text-blue-400 shrink-0" />}
                        </button>
                      );
                    })}
                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        disabled={!activeLinkedObj}
                        onClick={handleSelectLinkedAndContinue}
                        className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                      >
                        <span>Continuer</span>
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <form onSubmit={handleVerifyNewSchool} className="space-y-3.5">
                  {mode === 'search' ? (
                    <div className="space-y-2.5">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={schoolQuery}
                          onChange={(e) => setSchoolQuery(e.target.value)}
                          placeholder="Nom de l'école, ville ou code (ex: SC-LYC-...)"
                          className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                        />
                        <button
                          type="button"
                          onClick={handleSearchSchools}
                          disabled={searching}
                          className={`h-9 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                        >
                          {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                          <span>Chercher</span>
                        </button>
                      </div>

                      {searchResults.length > 0 && (
                        <div className="max-h-40 overflow-y-auto space-y-1.5">
                          {searchResults.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setPickedSchool(s)}
                              className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between text-xs cursor-pointer ${
                                pickedSchool?.id === s.id
                                  ? isBlack
                                    ? 'bg-blue-600/20 border-blue-500 text-white'
                                    : 'bg-blue-50 border-[#0051c3] text-[#0051c3]'
                                  : tk.cardMuted
                              }`}
                            >
                              <span className="font-semibold truncate">{s.name}</span>
                              <span className="text-[11px] font-mono opacity-75">{s.schoolCode}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>
                        Lien de dépôt remis par l&apos;école
                      </label>
                      <div className="relative">
                        <Link2 className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${tk.subtle}`} />
                        <input
                          type="text"
                          value={dropLinkInput}
                          onChange={(e) => setDropLinkInput(e.target.value)}
                          placeholder="https://studycloud.dkd-technologies.com/?noteflow_depot=..."
                          className={`w-full h-9 pl-9 pr-3 rounded-lg text-xs ${tk.input}`}
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>
                      Identifiant secret professeur *
                    </label>
                    <div className="relative">
                      <KeyRound className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${tk.subtle}`} />
                      <input
                        type="text"
                        required
                        value={secretCode}
                        onChange={(e) => setSecretCode(e.target.value)}
                        placeholder="Ex: NF-4821-K7P"
                        className={`w-full h-9 pl-9 pr-3 rounded-lg text-xs font-mono uppercase ${tk.input}`}
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={verifying}
                      className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                    >
                      {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                      <span>Vérifier & Continuer</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            /* ÉTAPE 2 : AFFECTATIONS EN CASCADE + CHOIX DES FORMATS (WORD / PDF / EXCEL / TOUT) */
            <form onSubmit={handleSendGrades} className="space-y-4">
              <div className={`p-3 rounded-lg border flex items-center justify-between gap-2 ${tk.cardMuted}`}>
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${tk.heading}`}>{verifiedTarget.schoolName}</div>
                  <div className={`text-[11px] truncate ${tk.muted}`}>
                    Professeur : <strong>{verifiedTarget.teacherName}</strong>
                    {cascadeOptions.hasStructuredAssigns && (
                      <span> · {verifiedTarget.assignments.length} affectation(s) reconnue(s)</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVerifiedTarget(null)}
                  className={`h-7 px-2.5 rounded-md text-[11px] ${tk.btnSecondary}`}
                >
                  Changer
                </button>
              </div>

              {/* Sélection guidée Niveau -> Classe -> Matière */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Niveau</label>
                  {cascadeOptions.levelsList.length > 0 ? (
                    <select
                      value={levelName}
                      onChange={(e) => {
                        const nextLvl = e.target.value;
                        setLevelName(nextLvl);
                        if (cascadeOptions.hasStructuredAssigns) {
                          const firstForLvl = verifiedTarget.assignments.find(
                            (a) => a.levelName.toLowerCase() === nextLvl.toLowerCase()
                          );
                          if (firstForLvl) {
                            setClassName(firstForLvl.className);
                            if (defaultContext.submissionType === 'subject') {
                              setSubjectName(firstForLvl.subjectName);
                            }
                          }
                        }
                      }}
                      className={`w-full h-9 px-2.5 rounded-lg text-xs ${tk.input}`}
                    >
                      {!cascadeOptions.levelsList.includes(levelName) && levelName && (
                        <option value={levelName}>{levelName}</option>
                      )}
                      {cascadeOptions.levelsList.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={levelName}
                      onChange={(e) => setLevelName(e.target.value)}
                      placeholder="Ex: 5e"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  )}
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Classe *</label>
                  {cascadeOptions.classesList.length > 0 ? (
                    <select
                      value={className}
                      onChange={(e) => {
                        const nextCls = e.target.value;
                        setClassName(nextCls);
                        if (cascadeOptions.hasStructuredAssigns) {
                          const firstForCls = verifiedTarget.assignments.find(
                            (a) => a.className.toLowerCase() === nextCls.toLowerCase()
                          );
                          if (firstForCls) {
                            if (firstForCls.levelName) setLevelName(firstForCls.levelName);
                            if (defaultContext.submissionType === 'subject') {
                              setSubjectName(firstForCls.subjectName);
                            }
                          }
                        }
                      }}
                      className={`w-full h-9 px-2.5 rounded-lg text-xs ${tk.input}`}
                    >
                      {!cascadeOptions.classesList.includes(className) && className && (
                        <option value={className}>{className}</option>
                      )}
                      {cascadeOptions.classesList.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                      placeholder="Ex: 5e 1"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  )}
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Matière *</label>
                  {cascadeOptions.subjectsList.length > 0 && defaultContext.submissionType === 'subject' ? (
                    <select
                      value={subjectName}
                      onChange={(e) => setSubjectName(e.target.value)}
                      className={`w-full h-9 px-2.5 rounded-lg text-xs ${tk.input}`}
                    >
                      {!cascadeOptions.subjectsList.includes(subjectName) && subjectName && (
                        <option value={subjectName}>{subjectName}</option>
                      )}
                      {cascadeOptions.subjectsList.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={subjectName}
                      onChange={(e) => setSubjectName(e.target.value)}
                      placeholder="Ex: Mathématiques"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  )}
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Période *</label>
                  {cascadeOptions.termsList.length > 0 ? (
                    <select
                      value={termLabel}
                      onChange={(e) => setTermLabel(e.target.value)}
                      className={`w-full h-9 px-2.5 rounded-lg text-xs ${tk.input}`}
                    >
                      {!cascadeOptions.termsList.includes(termLabel) && termLabel && (
                        <option value={termLabel}>{termLabel}</option>
                      )}
                      {cascadeOptions.termsList.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={termLabel}
                      onChange={(e) => setTermLabel(e.target.value)}
                      placeholder="Trimestre 1"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  )}
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Année scolaire</label>
                  <input
                    type="text"
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg text-xs font-mono ${tk.input}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Coefficient</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="20"
                    value={subjectCoeff}
                    onChange={(e) => setSubjectCoeff(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg text-xs tabular-nums ${tk.input}`}
                  />
                </div>
              </div>

              {/* Formats de fichiers à transmettre */}
              <div className={`p-3.5 rounded-xl border space-y-2.5 ${tk.cardMuted}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold ${tk.heading}`}>
                    Formats à envoyer à l&apos;établissement
                  </span>
                  <button
                    type="button"
                    onClick={toggleAllFormats}
                    className="text-[11px] font-semibold text-[#0051c3] dark:text-blue-400 cursor-pointer"
                  >
                    {allFormatsSelected ? 'Tout décocher' : 'Tout envoyer en même temps'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      id: 'word',
                      label: 'Word (.docx)',
                      checked: sendWord,
                      toggle: () => setSendWord((v) => !v),
                      icon: FileText,
                      color: 'text-blue-600',
                    },
                    {
                      id: 'pdf',
                      label: 'PDF',
                      checked: sendPdf,
                      toggle: () => setSendPdf((v) => !v),
                      icon: FileText,
                      color: 'text-rose-500',
                    },
                    {
                      id: 'excel',
                      label: 'Excel (.xlsx)',
                      checked: sendExcel,
                      toggle: () => setSendExcel((v) => !v),
                      icon: FileSpreadsheet,
                      color: 'text-emerald-600',
                    },
                  ].map((fmt) => {
                    const Icon = fmt.icon;
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={fmt.toggle}
                        className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs font-semibold transition cursor-pointer ${
                          fmt.checked
                            ? isBlack
                              ? 'bg-blue-600/20 border-blue-500 text-white'
                              : 'bg-blue-50 border-[#0051c3] text-[#0051c3]'
                            : isBlack
                            ? 'bg-[#111827] border-slate-800 text-slate-400'
                            : 'bg-white border-slate-200 text-slate-500'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${fmt.color}`} />
                          <span className="truncate">{fmt.label}</span>
                        </span>
                        {fmt.checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <p className={`text-[11px] ${tk.muted}`}>
                  Les moyennes structurées des élèves sont toujours incluses automatiquement pour les calculs de l&apos;école.
                </p>
              </div>

              <div>
                <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>
                  Message à la direction (optionnel)
                </label>
                <textarea
                  rows={2}
                  value={teacherNote}
                  onChange={(e) => setTeacherNote(e.target.value)}
                  placeholder="Ex: Notes vérifiées, 2 élèves absents justifiés."
                  className={`w-full p-2.5 rounded-lg text-xs resize-none ${tk.input}`}
                />
              </div>

              <div className={`pt-3 border-t ${tk.border} flex items-center justify-end gap-2`}>
                <button
                  type="button"
                  disabled={sending}
                  onClick={onClose}
                  className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-2 ${tk.btnPrimary}`}
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{sending ? 'Génération & envoi...' : "Envoyer à l'école"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

interface SendToSchoolTriggerButtonProps {
  getExportDataset: () => GradebookExportDataset;
  getDefaultContext: () => SendToSchoolDefaultContext;
  className?: string;
}

export const SendToSchoolTriggerButton: React.FC<SendToSchoolTriggerButtonProps> = ({
  getExportDataset,
  getDefaultContext,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [ctxSnapshot, setCtxSnapshot] = useState<SendToSchoolDefaultContext | null>(null);

  const handleOpen = () => {
    setCtxSnapshot(getDefaultContext());
    setOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        title="Transmettre ces moyennes à votre établissement (Word, PDF, Excel)"
        className={`h-8 px-2.5 sm:px-3 rounded-lg bg-[#0051c3] hover:bg-[#003f99] text-white border border-[#0051c3] text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95 shadow-xs whitespace-nowrap ${className}`}
      >
        <Send className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">Envoyer à l’école</span>
        <span className="sm:hidden">École</span>
      </button>

      {open && ctxSnapshot && (
        <SendToSchoolModal
          open={open}
          onClose={() => setOpen(false)}
          getExportDataset={getExportDataset}
          defaultContext={ctxSnapshot}
        />
      )}
    </>
  );
};
