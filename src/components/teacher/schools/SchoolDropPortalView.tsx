import React, { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  Building2,
  KeyRound,
  Upload,
  Send,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  FileText,
  ArrowUpRight,
  Lock,
  Loader2,
} from 'lucide-react';
import {
  fetchPublicDropInfo,
  verifyPublicDropAccess,
  submitGradesViaPublicDrop,
  resolveNoteFlowMediaUrl,
  type PublicDropInfoResponse,
  type PublicDropVerifiedResponse,
  type SubmissionStructuredData,
} from '../../../services/noteflowSchoolsApi';
import { fileToBase64 } from './SchoolWorkspaceShell';
import { StatusIndicator } from './SchoolSubmissionsInboxView';

interface SchoolDropPortalViewProps {
  dropToken: string;
  onOpenInNoteFlow?: (token: string) => void;
}

export const SchoolDropPortalView: React.FC<SchoolDropPortalViewProps> = ({
  dropToken,
  onOpenInNoteFlow,
}) => {
  const [info, setInfo] = useState<PublicDropInfoResponse | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);

  // Step 1: secret code unlock
  const [secretCode, setSecretCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [session, setSession] = useState<PublicDropVerifiedResponse | null>(null);

  // Step 2: upload form
  const [academicYear, setAcademicYear] = useState('');
  const [levelName, setLevelName] = useState('Général');
  const [className, setClassName] = useState('');
  const [termLabel, setTermLabel] = useState('Trimestre 1');
  const [subjectName, setSubjectName] = useState('');
  const [subjectCoefficient, setSubjectCoefficient] = useState('1');
  const [teacherNote, setTeacherNote] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedStructured, setParsedStructured] = useState<SubmissionStructuredData | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  useEffect(() => {
    setLoadingInfo(true);
    setFatalError(null);
    fetchPublicDropInfo(dropToken)
      .then((res) => {
        setInfo(res);
        setAcademicYear(res.school.activeAcademicYear || '2026 - 2027');
      })
      .catch((err: any) => {
        setFatalError(err?.message || "Ce lien de dépôt est invalide ou a été révoqué par l'établissement.");
      })
      .finally(() => setLoadingInfo(false));
  }, [dropToken]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretCode.trim()) return;
    setVerifying(true);
    setAuthError(null);
    try {
      const res = await verifyPublicDropAccess(dropToken, secretCode.trim());
      setSession(res);
      setAcademicYear(res.school.activeAcademicYear || '2026 - 2027');
      const classes = res.teacher.assignedClasses.length > 0
        ? res.teacher.assignedClasses
        : res.structure.filter((s) => s.kind === 'class').map((s) => s.name);
      const subjects = res.teacher.assignedSubjects.length > 0
        ? res.teacher.assignedSubjects
        : res.structure.filter((s) => s.kind === 'subject').map((s) => s.name);
      const terms = res.structure.filter((s) => s.kind === 'term').map((s) => s.name);
      const levels = res.structure.filter((s) => s.kind === 'level').map((s) => s.name);
      if (classes[0]) setClassName(classes[0]);
      if (subjects[0]) setSubjectName(subjects[0]);
      if (terms[0]) setTermLabel(terms[0]);
      if (levels[0]) setLevelName(levels[0]);
    } catch (err: any) {
      setAuthError(err?.message || 'Identifiant secret incorrect.');
    } finally {
      setVerifying(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx') && !lower.endsWith('.xlsx')) {
      setSubmitError('Formats acceptés uniquement : PDF (.pdf), Word (.docx) ou Excel (.xlsx).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setSubmitError('Le fichier dépasse la taille maximale autorisée (8 Mo).');
      return;
    }
    setSubmitError(null);
    setSelectedFile(file);
    setParsedStructured(null);

    // If Excel (.xlsx), automatically parse sheet into structured rows for State consolidation!
    if (lower.endsWith('.xlsx')) {
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (firstSheet) {
          const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[firstSheet], { header: 1, defval: '' });
          const nonEmpty = aoa
            .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
            .filter((r) => r.some((cell) => cell.length > 0));
          // Find header row (first row with >= 2 filled cells)
          const headerIdx = nonEmpty.findIndex((r) => r.filter(Boolean).length >= 2);
          if (headerIdx >= 0 && nonEmpty.length > headerIdx + 1) {
            const headers = nonEmpty[headerIdx];
            const rows = nonEmpty.slice(headerIdx + 1, headerIdx + 201);
            setParsedStructured({
              title: file.name.replace(/\.xlsx$/i, ''),
              headers,
              rows,
              studentCount: rows.length,
            });
          }
        }
      } catch {
        // Fallback: upload raw Excel file even if sheet structure is unusual
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    if (!className.trim() || !subjectName.trim()) {
      setSubmitError('Précisez la classe et la matière.');
      return;
    }
    if (!selectedFile) {
      setSubmitError('Sélectionnez votre relevé au format PDF, Word (.docx) ou Excel (.xlsx).');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      const b64 = await fileToBase64(selectedFile);
      const lower = selectedFile.name.toLowerCase();
      const payload: any = {
        dropSessionToken: session.dropSessionToken,
        academicYear: academicYear.trim() || session.school.activeAcademicYear,
        levelName: levelName.trim() || 'Général',
        className: className.trim(),
        termLabel: termLabel.trim() || 'Trimestre 1',
        subjectName: subjectName.trim(),
        subjectCoefficient: Number(subjectCoefficient) || null,
        gradingScale: session.school.gradingScale || 20,
        submissionType: 'external_upload',
        teacherNote: teacherNote.trim(),
        structuredData: parsedStructured || {},
      };
      if (lower.endsWith('.pdf')) payload.pdfBase64 = b64;
      else if (lower.endsWith('.docx')) payload.wordBase64 = b64;
      else if (lower.endsWith('.xlsx')) payload.excelBase64 = b64;
      else {
        payload.extraFileBase64 = b64;
        payload.extraFileName = selectedFile.name;
      }

      const res = await submitGradesViaPublicDrop(dropToken, payload);
      setSubmitSuccess(res.message);
      setSelectedFile(null);
      setParsedStructured(null);
      setTeacherNote('');
      setSession((prev) => (prev ? { ...prev, submissions: [res.submission, ...prev.submissions] } : prev));
    } catch (err: any) {
      setSubmitError(err?.message || "Impossible d'envoyer le relevé.");
    } finally {
      setSubmitting(false);
    }
  };

  const school = session?.school || info?.school || null;
  const logoUrl = resolveNoteFlowMediaUrl(school?.logoUrl);
  const brandColor = school?.brandColor || '#00313d';

  return (
    <div className="min-h-screen bg-[#f4f7f9] dark:bg-[#0a1016] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Official School Banner */}
      <header className="text-white px-4 sm:px-6 py-5 shadow-xs" style={{ backgroundColor: brandColor }}>
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={school?.name || 'École'}
                className="w-12 h-12 rounded-xl object-cover bg-white/10 border border-white/20 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <Building2 className="w-6 h-6" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                Portail Sécurisé de Dépôt de Notes • NoteFlow
              </div>
              <h1 className="text-lg sm:text-xl font-bold truncate">
                {school?.name || 'Portail Établissement'}
              </h1>
              {school && (
                <div className="text-xs text-white/80 truncate">
                  {[school.schoolCode, school.city, school.country, school.activeAcademicYear].filter(Boolean).join(' • ')}
                </div>
              )}
            </div>
          </div>

          {onOpenInNoteFlow && (
            <button
              type="button"
              onClick={() => onOpenInNoteFlow(dropToken)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white/15 hover:bg-white/25 border border-white/25 text-white transition-colors"
            >
              Ouvrir dans NoteFlow <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 px-4 sm:px-6 py-8">
        <div className="max-w-4xl mx-auto">
          {loadingInfo ? (
            <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
              <div className="text-sm text-slate-500">Chargement du portail établissement...</div>
            </div>
          ) : fatalError ? (
            <div className="bg-white dark:bg-[#101a22] border border-rose-200 dark:border-rose-900 rounded-xl p-8 text-center max-w-lg mx-auto">
              <AlertCircle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white mb-1">Lien indisponible</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">{fatalError}</p>
            </div>
          ) : !session ? (
            /* AUTH GATE WITH SECRET CODE */
            <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 max-w-md mx-auto shadow-xs space-y-5">
              <div className="text-center">
                <div className="w-12 h-12 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400 flex items-center justify-center mx-auto mb-3">
                  <Lock className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Bonjour {info?.teacherPreview.fullName}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Saisissez l&apos;identifiant secret remis par la direction de <strong>{info?.school.name}</strong> pour
                  déposer vos relevés de notes.
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200">
                  {authError}
                </div>
              )}

              <form onSubmit={handleVerify} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Identifiant secret personnel ({info?.teacherPreview.secretCodeHint || 'Code secret'})
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      autoFocus
                      value={secretCode}
                      onChange={(e) => setSecretCode(e.target.value.toUpperCase())}
                      placeholder="Saisissez votre code secret..."
                      className="w-full pl-9 pr-3 py-2.5 text-sm font-mono tracking-wider rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={verifying}
                  className="w-full py-2.5 rounded-lg text-sm font-semibold text-white transition-opacity disabled:opacity-50"
                  style={{ backgroundColor: brandColor }}
                >
                  {verifying ? 'Vérification...' : 'Accéder au dépôt sécurisé'}
                </button>
              </form>
            </div>
          ) : (
            /* VERIFIED DROP PORTAL */
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              {/* Upload Form */}
              <div className="lg:col-span-3 bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Déposer un relevé de notes — {session.teacher.fullName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Formats acceptés : PDF, Word (.docx) ou Excel (.xlsx). Les fichiers Excel sont automatiquement
                    analysés pour le calcul consolidé de l&apos;école.
                  </p>
                </div>

                {submitError && (
                  <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200">
                    {submitError}
                  </div>
                )}
                {submitSuccess && (
                  <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{submitSuccess}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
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
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Niveau
                      </label>
                      <input
                        type="text"
                        value={levelName}
                        onChange={(e) => setLevelName(e.target.value)}
                        placeholder="Ex : 6e, 3e, Terminale"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Classe *
                      </label>
                      {session.teacher.assignedClasses.length > 0 ? (
                        <select
                          required
                          value={className}
                          onChange={(e) => setClassName(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        >
                          {session.teacher.assignedClasses.map((c) => (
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
                          placeholder="Ex : 6e A"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Période / Trimestre *
                      </label>
                      <input
                        type="text"
                        required
                        value={termLabel}
                        onChange={(e) => setTermLabel(e.target.value)}
                        placeholder="Ex : Trimestre 1"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Matière *
                      </label>
                      {session.teacher.assignedSubjects.length > 0 ? (
                        <select
                          required
                          value={subjectName}
                          onChange={(e) => setSubjectName(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        >
                          {session.teacher.assignedSubjects.map((s) => (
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
                          placeholder="Ex : Mathématiques"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        />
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
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                      />
                    </div>
                  </div>

                  {/* Dropzone */}
                  <label className="block p-5 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-600 transition-colors text-center cursor-pointer bg-slate-50/70 dark:bg-[#0c141b]">
                    <Upload className="w-7 h-7 text-teal-600 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      {selectedFile ? selectedFile.name : 'Choisir un fichier PDF, Word (.docx) ou Excel (.xlsx)'}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {selectedFile
                        ? `${(selectedFile.size / 1024).toFixed(1)} Ko${
                            parsedStructured?.rows?.length
                              ? ` • ${parsedStructured.rows.length} ligne(s) extraites automatiquement`
                              : ''
                          }`
                        : 'Taille maximale : 8 Mo'}
                    </div>
                    <input
                      type="file"
                      accept=".pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                  </label>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Note à la direction (optionnel)
                    </label>
                    <textarea
                      rows={2}
                      value={teacherNote}
                      onChange={(e) => setTeacherNote(e.target.value)}
                      placeholder="Précision éventuelle pour le Directeur ou Censeur..."
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold text-white disabled:opacity-50"
                    style={{ backgroundColor: brandColor }}
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {submitting ? 'Transmission en cours...' : `Envoyer à ${session.school.name}`}
                  </button>
                </form>
              </div>

              {/* Teacher Past Submissions on this School */}
              <div className="lg:col-span-2 bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 h-fit">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Mes envois précédents ({session.submissions.length})
                </h3>
                {session.submissions.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucun relevé encore déposé sur ce portail.</p>
                ) : (
                  <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
                    {session.submissions.map((sub) => (
                      <div
                        key={sub.id}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0c141b] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {sub.subjectName} • {sub.className} (v{sub.version})
                          </div>
                          <StatusIndicator status={sub.status} />
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {sub.termLabel} • {new Date(sub.createdAt).toLocaleDateString('fr-FR')}
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          {sub.files.pdfUrl && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                              <FileText className="w-3 h-3" /> PDF
                            </span>
                          )}
                          {sub.files.wordUrl && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                              <FileText className="w-3 h-3" /> Word
                            </span>
                          )}
                          {sub.files.excelUrl && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <FileSpreadsheet className="w-3 h-3" /> Excel
                            </span>
                          )}
                        </div>
                        {sub.reviewComment && (
                          <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200">
                            <strong>Direction :</strong> {sub.reviewComment}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
