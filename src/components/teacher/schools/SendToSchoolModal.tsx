/**
 * StudyCloud — NoteFlow Établissements : Bouton & Modale « Envoyer à l'école »
 * Déclenchée directement depuis les 3 tableurs NoteFlow (Matière, Moyenne Trimestrielle, Moyenne Annuelle).
 * - Mode Clair haute lisibilité & Mode Sombre Noir pur (bouton dédié dans la modale)
 * - Étape 1 : Sélectionner une école reliée OU rechercher/coller le lien + saisir le code secret
 * - Étape 2 : Confirmer Classe, Période, Matière, Coefficient et envoyer automatiquement
 *   les notes structurées + pack PDF / Word / Excel généré à la volée.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Building2,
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
  buildGradebookMultiFormatPack,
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

  // Choix école reliée
  const [selectedLinkId, setSelectedLinkId] = useState<string>('');

  // Recherche ou lien direct
  const [schoolQuery, setSchoolQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SchoolSpaceSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [pickedSchool, setPickedSchool] = useState<SchoolSpaceSummary | null>(null);
  const [dropLinkInput, setDropLinkInput] = useState('');
  const [secretCode, setSecretCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  // École vérifiée prête à recevoir
  const [verifiedTarget, setVerifiedTarget] = useState<{
    schoolId: string;
    schoolName: string;
    schoolCode: string;
    teacherId: string;
    teacherName: string;
    structure: SchoolStructureItem[];
    secretCodeUsed?: string;
  } | null>(null);

  // Métadonnées d'envoi
  const [academicYear, setAcademicYear] = useState(defaultContext.academicYear || '2026 - 2027');
  const [levelName, setLevelName] = useState(defaultContext.levelName || 'Général');
  const [className, setClassName] = useState(defaultContext.className || '');
  const [termLabel, setTermLabel] = useState(defaultContext.termLabel || 'Trimestre 1');
  const [subjectName, setSubjectName] = useState(defaultContext.subjectName || '');
  const [subjectCoeff, setSubjectCoeff] = useState<string>(
    defaultContext.subjectCoefficient !== undefined && defaultContext.subjectCoefficient !== null
      ? String(defaultContext.subjectCoefficient)
      : '1'
  );
  const [teacherNote, setTeacherNote] = useState('');
  const [includeMultiFormat, setIncludeMultiFormat] = useState(true);

  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<{ version: number; schoolName: string; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSentInfo(null);
    setVerifiedTarget(null);
    setAcademicYear(defaultContext.academicYear || '2026 - 2027');
    setLevelName(defaultContext.levelName || 'Général');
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

  const activeStructure = verifiedTarget?.structure || activeLinkedObj?.structure || [];
  const schoolClasses = useMemo(
    () => Array.from(new Set(activeStructure.filter((i) => i.kind === 'class').map((i) => i.name))),
    [activeStructure]
  );
  const schoolTerms = useMemo(
    () => Array.from(new Set(activeStructure.filter((i) => i.kind === 'term').map((i) => i.name))),
    [activeStructure]
  );
  const schoolSubjects = useMemo(
    () => Array.from(new Set(activeStructure.filter((i) => i.kind === 'subject').map((i) => i.name))),
    [activeStructure]
  );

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
      setVerifiedTarget({
        schoolId: res.school.id,
        schoolName: res.school.name,
        schoolCode: res.school.schoolCode,
        teacherId: res.teacher.id,
        teacherName: res.teacher.fullName,
        structure: res.structure || [],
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
    setVerifiedTarget({
      schoolId: activeLinkedObj.school.id,
      schoolName: activeLinkedObj.school.name,
      schoolCode: activeLinkedObj.school.schoolCode,
      teacherId: activeLinkedObj.teacherId,
      teacherName: activeLinkedObj.teacherName,
      structure: activeLinkedObj.structure || [],
    });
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

      const numericAvgs = students.map((s) => s.average).filter((v): v is number => v !== null && Number.isFinite(v));
      const scale = defaultContext.gradingScale || 20;
      const classAverage =
        numericAvgs.length > 0 ? numericAvgs.reduce((a, b) => a + b, 0) / numericAvgs.length : null;
      const passRate =
        numericAvgs.length > 0 ? (numericAvgs.filter((v) => v >= scale / 2).length / numericAvgs.length) * 100 : null;

      let pdfBase64: string | undefined;
      let wordBase64: string | undefined;
      let excelBase64: string | undefined;
      if (includeMultiFormat) {
        const pack = await buildGradebookMultiFormatPack(dataset);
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

      setSentInfo({
        version: res.submission.version,
        schoolName: verifiedTarget.schoolName,
        message: res.message || 'Notes transmises avec succès.',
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
      className="fixed inset-0 z-[100050] bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={() => !sending && !verifying && onClose()}
    >
      <div
        className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-full max-w-xl max-h-[92vh] rounded-2xl overflow-hidden flex flex-col ${tk.modalPanel}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête */}
        <div className={`px-5 py-4 flex items-center justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                isBlack ? 'bg-[#171c26] border-[#3a4458] text-blue-400' : 'bg-[#0a0c10] border-black text-white'
              }`}
            >
              <Send className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className={`text-sm font-extrabold truncate ${tk.heading}`}>Envoyer à l’établissement</h2>
              <p className={`text-[11px] truncate ${tk.muted}`}>
                Transmission sécurisée des moyennes + PDF, Word et Excel.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <NoteFlowThemeToggleButton isBlack={isBlack} onToggle={toggleBlack} compact />
            <button
              type="button"
              onClick={() => !sending && onClose()}
              className={`w-8 h-8 rounded-lg border flex items-center justify-center ${tk.btnSecondary}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Indicateur 2 étapes */}
        {!sentInfo && (
          <div className={`px-5 py-2.5 border-b grid grid-cols-2 gap-2 text-xs font-bold ${tk.border} ${isBlack ? 'bg-[#090b10]' : 'bg-slate-50'}`}>
            <div className={`flex items-center gap-2 ${!verifiedTarget ? tk.heading : tk.muted}`}>
              <span
                className={`w-5 h-5 rounded-md border flex items-center justify-center text-[11px] font-black ${
                  !verifiedTarget
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : 'bg-emerald-600 text-white border-emerald-700'
                }`}
              >
                {verifiedTarget ? '✓' : '1'}
              </span>
              <span>Établissement & Code</span>
            </div>
            <div className={`flex items-center gap-2 ${verifiedTarget ? tk.heading : tk.subtle}`}>
              <span
                className={`w-5 h-5 rounded-md border flex items-center justify-center text-[11px] font-black ${
                  verifiedTarget
                    ? isBlack
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0a0c10] text-white border-black'
                    : tk.border
                }`}
              >
                2
              </span>
              <span>Classement & Envoi</span>
            </div>
          </div>
        )}

        {/* Corps */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                isBlack ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]' : 'bg-red-50 border-red-300 text-red-800'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {sentInfo ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h3 className={`text-base font-extrabold ${tk.heading}`}>
                  Relevé transmis à {sentInfo.schoolName} !
                </h3>
                <p className={`text-xs max-w-sm mx-auto ${tk.muted}`}>
                  Version <strong>v{sentInfo.version}</strong> enregistrée dans la boîte de réception officielle de l’établissement (données structurées + PDF / Word / Excel).
                </p>
              </div>
              <button type="button" onClick={onClose} className={`h-9 px-6 rounded-lg text-xs ${tk.btnPrimary}`}>
                Fermer
              </button>
            </div>
          ) : !verifiedTarget ? (
            /* ÉTAPE 1 : CHOIX ÉCOLE */
            <div className="space-y-4">
              <div className={`grid grid-cols-3 gap-1.5 p-1 rounded-xl border ${tk.cardMuted}`}>
                <button
                  type="button"
                  onClick={() => setMode('linked')}
                  className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    mode === 'linked'
                      ? isBlack
                        ? 'bg-white text-black'
                        : 'bg-[#0a0c10] text-white'
                      : tk.muted
                  }`}
                >
                  Mes écoles ({linkedSchools.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMode('search')}
                  className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    mode === 'search'
                      ? isBlack
                        ? 'bg-white text-black'
                        : 'bg-[#0a0c10] text-white'
                      : tk.muted
                  }`}
                >
                  Rechercher
                </button>
                <button
                  type="button"
                  onClick={() => setMode('link')}
                  className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    mode === 'link'
                      ? isBlack
                        ? 'bg-white text-black'
                        : 'bg-[#0a0c10] text-white'
                      : tk.muted
                  }`}
                >
                  Coller un lien
                </button>
              </div>

              {mode === 'linked' ? (
                loadingLinks ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs font-bold">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0051c3]" />
                    <span>Chargement de vos écoles reliées...</span>
                  </div>
                ) : linkedSchools.length === 0 ? (
                  <div className={`p-5 rounded-xl border border-dashed text-center space-y-2 ${tk.cardMuted}`}>
                    <Building2 className={`w-7 h-7 mx-auto ${tk.muted}`} />
                    <div className={`text-xs font-extrabold ${tk.heading}`}>Aucune école encore reliée</div>
                    <p className={`text-[11px] ${tk.muted}`}>
                      Utilisez l’onglet « Rechercher » ou « Coller un lien » avec votre code secret pour relier votre établissement une seule fois.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      {linkedSchools.map((lk) => {
                        const active = selectedLinkId === lk.school.id;
                        const logo = resolveNoteFlowMediaUrl(lk.school.logoUrl);
                        return (
                          <button
                            key={lk.teacherId}
                            type="button"
                            onClick={() => setSelectedLinkId(lk.school.id)}
                            className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer transition ${
                              active
                                ? isBlack
                                  ? 'bg-[#172554]/55 border-[#3b82f6] text-white'
                                  : 'bg-[#eff6ff] border-[#0051c3] text-slate-950'
                                : tk.card
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className="w-9 h-9 rounded-lg border overflow-hidden shrink-0 flex items-center justify-center text-white font-black text-xs"
                                style={{ backgroundColor: logo ? '#ffffff' : lk.school.brandColor || '#0051c3' }}
                              >
                                {logo ? (
                                  <img src={logo} alt={lk.school.name} className="w-full h-full object-cover" />
                                ) : (
                                  <span>{(lk.school.shortName || lk.school.name).slice(0, 2).toUpperCase()}</span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold truncate">{lk.school.name}</div>
                                <div className={`text-[11px] truncate ${tk.muted}`}>
                                  {lk.teacherName} · {lk.school.schoolCode}
                                </div>
                              </div>
                            </div>
                            {active && <CheckCircle2 className="w-4 h-4 text-[#0051c3] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                    <div className={`pt-3 border-t ${tk.border} flex justify-end gap-2`}>
                      <button type="button" onClick={onClose} className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}>
                        Annuler
                      </button>
                      <button
                        type="button"
                        disabled={!activeLinkedObj}
                        onClick={handleSelectLinkedAndContinue}
                        className={`h-9 px-5 rounded-lg text-xs ${tk.btnPrimary}`}
                      >
                        Continuer →
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <form onSubmit={handleVerifyNewSchool} className="space-y-3.5">
                  {mode === 'link' ? (
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>
                        Lien de dépôt reçu de l’établissement
                      </label>
                      <input
                        type="text"
                        value={dropLinkInput}
                        onChange={(e) => setDropLinkInput(e.target.value)}
                        placeholder="https://.../?noteflow_depot=..."
                        className={`w-full h-9 px-3 rounded-lg text-xs font-mono ${tk.input}`}
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className={`block text-xs font-bold ${tk.text}`}>Rechercher l’établissement</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={schoolQuery}
                          onChange={(e) => setSchoolQuery(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleSearchSchools())}
                          placeholder="Nom ou code établissement..."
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
                        <div className={`max-h-36 overflow-y-auto rounded-xl border divide-y ${tk.border} ${tk.divide}`}>
                          {searchResults.map((sc) => {
                            const picked = pickedSchool?.id === sc.id;
                            return (
                              <button
                                key={sc.id}
                                type="button"
                                onClick={() => setPickedSchool(sc)}
                                className={`w-full px-3 py-2 text-left flex items-center justify-between text-xs cursor-pointer ${
                                  picked
                                    ? isBlack
                                      ? 'bg-[#172554]/60 text-white font-bold'
                                      : 'bg-[#eff6ff] text-[#0051c3] font-bold'
                                    : tk.tableRowHover
                                }`}
                              >
                                <span className="truncate font-bold">
                                  {sc.name} ({sc.schoolCode})
                                </span>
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

                  <div className={`pt-3 border-t ${tk.border} flex justify-end gap-2`}>
                    <button type="button" onClick={onClose} className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}>
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={verifying || !secretCode.trim()}
                      className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                    >
                      {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      <span>Vérifier & continuer</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            /* ÉTAPE 2 : CLASSEMENT & ENVOI MULTI-FORMATS */
            <form onSubmit={handleSendGrades} className="space-y-4">
              <div className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${tk.cardMuted}`}>
                <div className="min-w-0">
                  <div className={`text-xs font-extrabold truncate ${tk.heading}`}>{verifiedTarget.schoolName}</div>
                  <div className={`text-[11px] truncate ${tk.muted}`}>
                    Professeur identifié : <strong>{verifiedTarget.teacherName}</strong> ({verifiedTarget.schoolCode})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVerifiedTarget(null)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] shrink-0 ${tk.btnSecondary}`}
                >
                  Changer
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Classe</label>
                  <input
                    type="text"
                    list="nf-send-classes"
                    required
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    placeholder="Ex : 3ème A"
                    className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                  />
                  <datalist id="nf-send-classes">
                    {schoolClasses.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Période / Trimestre</label>
                  <input
                    type="text"
                    list="nf-send-terms"
                    required
                    value={termLabel}
                    onChange={(e) => setTermLabel(e.target.value)}
                    placeholder="Ex : Trimestre 1"
                    className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                  />
                  <datalist id="nf-send-terms">
                    {schoolTerms.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-3">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Matière / Relevé</label>
                  <input
                    type="text"
                    list="nf-send-subjects"
                    required
                    value={subjectName}
                    onChange={(e) => setSubjectName(e.target.value)}
                    placeholder="Ex : Mathématiques"
                    className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                  />
                  <datalist id="nf-send-subjects">
                    {schoolSubjects.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Coefficient</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={subjectCoeff}
                    onChange={(e) => setSubjectCoeff(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg text-xs font-bold tabular-nums ${tk.input}`}
                  />
                </div>
              </div>

              <div>
                <label className={`block text-xs font-bold mb-1 ${tk.text}`}>
                  Message à l’administration (optionnel)
                </label>
                <textarea
                  rows={2}
                  value={teacherNote}
                  onChange={(e) => setTeacherNote(e.target.value)}
                  placeholder="Ex : Notes complètes du 1er trimestre vérifiées."
                  className={`w-full p-2.5 rounded-lg text-xs ${tk.input}`}
                />
              </div>

              <label className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${tk.cardMuted}`}>
                <input
                  type="checkbox"
                  checked={includeMultiFormat}
                  onChange={(e) => setIncludeMultiFormat(e.target.checked)}
                  className="mt-0.5 accent-[#0051c3]"
                />
                <div className="text-xs">
                  <div className={`font-extrabold ${tk.heading}`}>
                    Générer et joindre automatiquement PDF + Word + Excel
                  </div>
                  <div className={`${tk.muted} mt-0.5`}>
                    L’établissement recevra à la fois les moyennes structurées (pour consolidation État) et les 3 fichiers officiels archivés.
                  </div>
                </div>
              </label>

              <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2`}>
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
        title="Transmettre automatiquement ces notes et moyennes à votre établissement (PDF + Word + Excel)"
        className={`h-8 px-2.5 sm:px-3 rounded-lg bg-[#0a0c10] hover:bg-black dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-black border border-black dark:border-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95 shadow-xs whitespace-nowrap ${className}`}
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
