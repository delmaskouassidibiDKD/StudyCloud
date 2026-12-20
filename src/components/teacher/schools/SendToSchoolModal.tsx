import React, { useState, useEffect, useMemo } from 'react';
import {
  Send,
  X,
  Search,
  Link2,
  KeyRound,
  Building2,
  CheckCircle2,
  FileText,
  FileSpreadsheet,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import {
  fetchTeacherLinkedSchools,
  searchRegisteredSchools,
  verifyTeacherSchoolAccess,
  submitGradesAsTeacher,
  extractDropTokenFromInput,
  resolveNoteFlowMediaUrl,
  type TeacherLinkedSchool,
  type SchoolSpaceSummary,
  type SchoolStructureItem,
  type SubmissionType,
  type StructuredStudentRecord,
} from '../../../services/noteflowSchoolsApi';
import {
  buildGradebookMultiFormatPack,
  type GradebookExportDataset,
} from '../../../utils/gradebookExportUtils';

export interface SendToSchoolDefaultContext {
  academicYear?: string;
  levelName?: string;
  className?: string;
  termLabel?: string;
  subjectName?: string;
  subjectCoefficient?: number | null;
  gradingScale?: number;
  submissionType: SubmissionType;
  students?: StructuredStudentRecord[];
}

interface SendToSchoolModalProps {
  isOpen: boolean;
  onClose: () => void;
  getExportDataset: () => GradebookExportDataset;
  defaultContext: SendToSchoolDefaultContext;
}

export const SendToSchoolModal: React.FC<SendToSchoolModalProps> = ({
  isOpen,
  onClose,
  getExportDataset,
  defaultContext,
}) => {
  const [step, setStep] = useState<'school' | 'classify' | 'done'>('school');
  const [linkedSchools, setLinkedSchools] = useState<TeacherLinkedSchool[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);

  // Auth / selection mode
  const [authTab, setAuthTab] = useState<'linked' | 'search' | 'link'>('linked');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SchoolSpaceSummary[]>([]);
  const [pickedSchool, setPickedSchool] = useState<SchoolSpaceSummary | null>(null);
  const [dropLinkInput, setDropLinkInput] = useState('');
  const [secretCode, setSecretCode] = useState('');
  const [rememberLink, setRememberLink] = useState(true);
  const [verifying, setVerifying] = useState(false);

  // Verified target school + teacher
  const [target, setTarget] = useState<{
    school: TeacherLinkedSchool['school'];
    teacherId: string;
    teacherName: string;
    assignedClasses: string[];
    assignedSubjects: string[];
    structure: SchoolStructureItem[];
    secretCodeUsed?: string;
  } | null>(null);

  // Classification fields
  const [academicYear, setAcademicYear] = useState(defaultContext.academicYear || '2026 - 2027');
  const [levelName, setLevelName] = useState(defaultContext.levelName || 'Général');
  const [className, setClassName] = useState(defaultContext.className || '');
  const [termLabel, setTermLabel] = useState(defaultContext.termLabel || 'Trimestre 1');
  const [subjectName, setSubjectName] = useState(defaultContext.subjectName || '');
  const [subjectCoefficient, setSubjectCoefficient] = useState<string>(
    defaultContext.subjectCoefficient !== null && defaultContext.subjectCoefficient !== undefined
      ? String(defaultContext.subjectCoefficient)
      : '1'
  );
  const [teacherNote, setTeacherNote] = useState('');

  // Submit state
  const [submitting, setSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [doneResult, setDoneResult] = useState<{ message: string; version: number; schoolName: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep('school');
    setError(null);
    setDoneResult(null);
    setAcademicYear(defaultContext.academicYear || '2026 - 2027');
    setLevelName(defaultContext.levelName || 'Général');
    setClassName(defaultContext.className || '');
    setTermLabel(defaultContext.termLabel || 'Trimestre 1');
    setSubjectName(defaultContext.subjectName || '');
    setSubjectCoefficient(
      defaultContext.subjectCoefficient !== null && defaultContext.subjectCoefficient !== undefined
        ? String(defaultContext.subjectCoefficient)
        : '1'
    );
    setTeacherNote('');

    setLoadingLinks(true);
    fetchTeacherLinkedSchools()
      .then((links) => {
        setLinkedSchools(links);
        setAuthTab(links.length > 0 ? 'linked' : 'search');
      })
      .catch(() => setAuthTab('search'))
      .finally(() => setLoadingLinks(false));
  }, [isOpen, defaultContext]);

  useEffect(() => {
    if (!isOpen || authTab !== 'search') return;
    const t = setTimeout(() => {
      searchRegisteredSchools(searchQuery)
        .then(setSearchResults)
        .catch(() => {});
    }, 240);
    return () => clearTimeout(t);
  }, [isOpen, authTab, searchQuery]);

  const schoolClasses = useMemo(() => {
    if (!target) return [];
    const fromStruct = target.structure.filter((s) => s.kind === 'class').map((s) => s.name);
    const merged = Array.from(new Set([...target.assignedClasses, ...fromStruct]));
    return target.assignedClasses.length > 0 ? target.assignedClasses : merged;
  }, [target]);

  const schoolLevels = useMemo(() => {
    if (!target) return [];
    return Array.from(new Set(target.structure.filter((s) => s.kind === 'level').map((s) => s.name)));
  }, [target]);

  const schoolTerms = useMemo(() => {
    if (!target) return [];
    return Array.from(new Set(target.structure.filter((s) => s.kind === 'term').map((s) => s.name)));
  }, [target]);

  const schoolSubjects = useMemo(() => {
    if (!target) return [];
    const fromStruct = target.structure.filter((s) => s.kind === 'subject').map((s) => s.name);
    const merged = Array.from(new Set([...target.assignedSubjects, ...fromStruct]));
    return target.assignedSubjects.length > 0 ? target.assignedSubjects : merged;
  }, [target]);

  if (!isOpen) return null;

  const applyVerifiedTarget = (next: NonNullable<typeof target>) => {
    setTarget(next);
    if (next.school.activeAcademicYear) setAcademicYear(next.school.activeAcademicYear);
    if (!className && next.assignedClasses[0]) setClassName(next.assignedClasses[0]);
    if (!subjectName && next.assignedSubjects[0]) setSubjectName(next.assignedSubjects[0]);
    setError(null);
    setStep('classify');
  };

  const handleSelectLinked = (link: TeacherLinkedSchool) => {
    applyVerifiedTarget({
      school: link.school,
      teacherId: link.teacherId,
      teacherName: link.teacherName,
      assignedClasses: link.assignedClasses,
      assignedSubjects: link.assignedSubjects,
      structure: link.structure,
    });
  };

  const handleVerifyNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretCode.trim()) {
      setError('Saisissez votre identifiant secret personnel.');
      return;
    }
    if (authTab === 'search' && !pickedSchool) {
      setError('Sélectionnez un établissement dans la liste.');
      return;
    }
    if (authTab === 'link' && !dropLinkInput.trim()) {
      setError("Collez le lien de dépôt reçu de l'établissement.");
      return;
    }

    setVerifying(true);
    setError(null);
    try {
      const res = await verifyTeacherSchoolAccess({
        schoolSpaceId: authTab === 'search' ? pickedSchool?.id : undefined,
        dropToken: authTab === 'link' ? extractDropTokenFromInput(dropLinkInput) : undefined,
        secretCode: secretCode.trim(),
        rememberLink,
      });
      applyVerifiedTarget({
        school: res.school,
        teacherId: res.teacher.id,
        teacherName: res.teacher.fullName,
        assignedClasses: res.teacher.assignedClasses,
        assignedSubjects: res.teacher.assignedSubjects,
        structure: res.structure,
        secretCodeUsed: secretCode.trim(),
      });
    } catch (err: any) {
      setError(err?.message || 'Code secret ou lien non reconnu.');
    } finally {
      setVerifying(false);
    }
  };

  const handleSendPack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (!className.trim() || !subjectName.trim()) {
      setError('Veuillez renseigner la classe et la matière.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      setSubmitProgress('Génération automatique PDF, Word (.docx) et Excel (.xlsx)...');
      const dataset = getExportDataset();
      const pack = await buildGradebookMultiFormatPack(dataset);

      setSubmitProgress(`Transmission sécurisée vers ${target.school.name}...`);
      const res = await submitGradesAsTeacher({
        schoolSpaceId: target.school.id,
        teacherId: target.teacherId,
        secretCode: target.secretCodeUsed,
        academicYear: academicYear.trim() || target.school.activeAcademicYear,
        levelName: levelName.trim() || 'Général',
        className: className.trim(),
        termLabel: termLabel.trim() || 'Trimestre 1',
        subjectName: subjectName.trim(),
        subjectCoefficient: Number(subjectCoefficient) || null,
        gradingScale: defaultContext.gradingScale || target.school.gradingScale || 20,
        submissionType: defaultContext.submissionType,
        teacherNote: teacherNote.trim(),
        structuredData: {
          title: dataset.title,
          subtitle: dataset.subtitle,
          headers: dataset.headers,
          rows: dataset.rows,
          footerRow: dataset.footerRow,
          nameColumnIndex: dataset.nameColumnIndex,
          students: defaultContext.students,
          studentCount: defaultContext.students?.length || dataset.rows.length,
        },
        pdfBase64: pack.pdfBase64,
        wordBase64: pack.wordBase64,
        excelBase64: pack.excelBase64,
      });

      setDoneResult({
        message: res.message,
        version: res.submission.version,
        schoolName: target.school.name,
      });
      setStep('done');
    } catch (err: any) {
      setError(err?.message || "Échec de l'envoi du relevé.");
    } finally {
      setSubmitting(false);
      setSubmitProgress('');
    }
  };

  return (
    <div className="fixed inset-0 z-[150] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-xl bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#00313d] text-white flex items-center justify-center">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Envoyer à l&apos;école</h3>
              <p className="text-xs text-slate-500">
                Transmet automatiquement les notes structurées + PDF, Word et Excel.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 max-h-[78vh] overflow-y-auto">
          {error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: SELECT OR VERIFY SCHOOL */}
          {step === 'school' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0c141b] text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setAuthTab('linked')}
                  className={`py-1.5 px-2 rounded-md transition-colors ${
                    authTab === 'linked'
                      ? 'bg-white dark:bg-[#101a22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  Mes écoles ({linkedSchools.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab('search')}
                  className={`py-1.5 px-2 rounded-md transition-colors ${
                    authTab === 'search'
                      ? 'bg-white dark:bg-[#101a22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  Rechercher
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab('link')}
                  className={`py-1.5 px-2 rounded-md transition-colors ${
                    authTab === 'link'
                      ? 'bg-white dark:bg-[#101a22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  Coller un lien
                </button>
              </div>

              {authTab === 'linked' ? (
                loadingLinks ? (
                  <div className="py-8 text-center text-xs text-slate-500">Chargement de vos écoles reliées...</div>
                ) : linkedSchools.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 space-y-2">
                    <Building2 className="w-7 h-7 text-slate-400 mx-auto" />
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Aucune école encore reliée
                    </div>
                    <p className="text-xs text-slate-500">
                      Cliquez sur « Rechercher » ou « Coller un lien » pour saisir votre identifiant secret une fois.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {linkedSchools.map((link) => {
                      const logo = resolveNoteFlowMediaUrl(link.school.logoUrl);
                      return (
                        <button
                          key={link.teacherId}
                          type="button"
                          onClick={() => handleSelectLinked(link)}
                          className="w-full text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-600 dark:hover:border-teal-500 bg-slate-50/70 dark:bg-[#0c141b] flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {logo ? (
                              <img src={logo} alt={link.school.name} className="w-10 h-10 rounded-lg object-cover shrink-0" />
                            ) : (
                              <div
                                className="w-10 h-10 rounded-lg text-white flex items-center justify-center shrink-0"
                                style={{ backgroundColor: link.school.brandColor || '#00313d' }}
                              >
                                <Building2 className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {link.school.name}
                              </div>
                              <div className="text-xs text-slate-500 truncate">
                                {link.teacherName} • {link.school.schoolCode} • {link.school.activeAcademicYear}
                              </div>
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                            Choisir →
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <form onSubmit={handleVerifyNew} className="space-y-3.5">
                  {authTab === 'search' ? (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Nom, sigle, ville ou code de votre établissement..."
                          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        />
                      </div>
                      <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                        {searchResults.length === 0 ? (
                          <div className="p-3 text-xs text-slate-500 text-center">Aucun établissement trouvé.</div>
                        ) : (
                          searchResults.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setPickedSchool(s)}
                              className={`w-full text-left px-3 py-2 flex items-center justify-between text-xs ${
                                pickedSchool?.id === s.id
                                  ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold truncate">{s.name}</div>
                                <div className="text-[11px] text-slate-500">
                                  {s.schoolCode} {s.city ? `• ${s.city}` : ''}
                                </div>
                              </div>
                              {pickedSchool?.id === s.id && <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Lien personnel remis par l&apos;école
                      </label>
                      <div className="relative">
                        <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={dropLinkInput}
                          onChange={(e) => setDropLinkInput(e.target.value)}
                          placeholder="https://.../?noteflow_depot=..."
                          className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Votre identifiant secret professeur *
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={secretCode}
                        onChange={(e) => setSecretCode(e.target.value.toUpperCase())}
                        placeholder="Ex : NF-XXXX-XXXX"
                        className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberLink}
                      onChange={(e) => setRememberLink(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Mémoriser cette école pour mes prochains envois (sans ressaisir le code)
                  </label>

                  <button
                    type="submit"
                    disabled={verifying}
                    className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                  >
                    {verifying ? 'Vérification...' : "Vérifier mon accès et continuer"}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* STEP 2: CLASSIFY & SEND */}
          {step === 'classify' && target && (
            <form onSubmit={handleSendPack} className="space-y-4">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{target.school.name}</div>
                  <div className="text-[11px] text-slate-500">
                    Connecté en tant que <strong>{target.teacherName}</strong> ({target.school.schoolCode})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('school')}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Changer
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Année scolaire
                  </label>
                  <input
                    type="text"
                    required
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Niveau</label>
                  <input
                    type="text"
                    list="nf-send-levels"
                    value={levelName}
                    onChange={(e) => setLevelName(e.target.value)}
                    placeholder="Ex : 6e, 3e, Terminale"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                  <datalist id="nf-send-levels">
                    {schoolLevels.map((l) => (
                      <option key={l} value={l} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Classe *</label>
                  {target.assignedClasses.length > 0 ? (
                    <select
                      required
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                    >
                      <option value="">Sélectionner...</option>
                      {target.assignedClasses.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <input
                        type="text"
                        required
                        list="nf-send-classes"
                        value={className}
                        onChange={(e) => setClassName(e.target.value)}
                        placeholder="Ex : 6e A"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                      />
                      <datalist id="nf-send-classes">
                        {schoolClasses.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Période / Trimestre *
                  </label>
                  <input
                    type="text"
                    required
                    list="nf-send-terms"
                    value={termLabel}
                    onChange={(e) => setTermLabel(e.target.value)}
                    placeholder="Ex : Trimestre 1"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                  <datalist id="nf-send-terms">
                    {schoolTerms.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Matière / Relevé *
                  </label>
                  {target.assignedSubjects.length > 0 && defaultContext.submissionType === 'subject' ? (
                    <select
                      required
                      value={subjectName}
                      onChange={(e) => setSubjectName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                    >
                      <option value="">Sélectionner...</option>
                      {target.assignedSubjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <input
                        type="text"
                        required
                        list="nf-send-subjects"
                        value={subjectName}
                        onChange={(e) => setSubjectName(e.target.value)}
                        placeholder="Ex : Mathématiques"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                      />
                      <datalist id="nf-send-subjects">
                        {schoolSubjects.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    </>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Coefficient
                  </label>
                  <input
                    type="number"
                    min="0.5"
                    max="20"
                    step="0.5"
                    value={subjectCoefficient}
                    onChange={(e) => setSubjectCoefficient(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Note pour la direction (optionnel)
                </label>
                <textarea
                  rows={2}
                  value={teacherNote}
                  onChange={(e) => setTeacherNote(e.target.value)}
                  placeholder="Ex : Relevé complet après devoir de rattrapage..."
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                />
              </div>

              <div className="p-3 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-900/60 text-xs text-teal-900 dark:text-teal-200 flex items-center gap-3 flex-wrap">
                <span className="font-semibold">Pack généré automatiquement :</span>
                <span className="inline-flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5" /> PDF
                </span>
                <span className="inline-flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5" /> Word (.docx)
                </span>
                <span className="inline-flex items-center gap-1">
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (.xlsx)
                </span>
                <span>+ Notes structurées</span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{submitProgress || 'Envoi en cours...'}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>Envoyer le relevé complet</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: SUCCESS */}
          {step === 'done' && doneResult && (
            <div className="py-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h4 className="text-base font-bold text-slate-900 dark:text-white">
                  Relevé transmis à {doneResult.schoolName} !
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  {doneResult.message} Vous pouvez suivre sa validation dans l&apos;onglet « Mes Envois ».
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white"
              >
                Fermer
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export interface SendToSchoolTriggerButtonProps {
  getExportDataset: () => GradebookExportDataset;
  getDefaultContext: () => SendToSchoolDefaultContext;
}

export const SendToSchoolTriggerButton: React.FC<SendToSchoolTriggerButtonProps> = ({
  getExportDataset,
  getDefaultContext,
}) => {
  const [open, setOpen] = useState(false);
  const [ctx, setCtx] = useState<SendToSchoolDefaultContext | null>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setCtx(getDefaultContext());
          setOpen(true);
        }}
        title="Envoyer ce relevé de notes (PDF, Word, Excel + données structurées) à votre établissement"
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white border border-teal-800/40 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Send className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Envoyer à l&apos;école</span>
        <span className="sm:hidden">École</span>
      </button>

      {open && ctx && (
        <SendToSchoolModal
          isOpen={open}
          onClose={() => setOpen(false)}
          getExportDataset={getExportDataset}
          defaultContext={ctx}
        />
      )}
    </>
  );
};

