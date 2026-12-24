/**
 * StudyCloud — NoteFlow Établissements : Portail Public de Dépôt Rapide (?noteflow_depot=...)
 * Permet à un professeur ayant reçu le lien d'une école de :
 * 1. S'authentifier directement avec son code secret individuel (sans compte obligatoire)
 * 2. Déposer un fichier PDF / Word / Excel OU saisir rapidement ses élèves & moyennes
 * 3. Consulter l'historique de ses dépôts et les retours de la Direction
 * 4. Ou basculer vers l'application NoteFlow complète
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  FileUp,
  KeyRound,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchPublicDropInfo,
  resolveNoteFlowMediaUrl,
  submitGradesViaPublicDrop,
  verifyPublicDropAccess,
  type PublicDropInfoResponse,
  type PublicDropVerifiedResponse,
  type SubmissionStatus,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowThemeToggleButton } from './SchoolWorkspaceShell';
import { formatDateTimeFr, getNfTokens, useNoteFlowSchoolTheme } from './noteflowSchoolTheme';
import { NoteFlow3DIcon } from '../../HomeApp3DIcons';

interface SchoolDropPortalViewProps {
  dropToken: string;
  onOpenInNoteFlow: (dropToken: string) => void;
}

export const SchoolDropPortalView: React.FC<SchoolDropPortalViewProps> = ({
  dropToken,
  onOpenInNoteFlow,
}) => {
  const { isBlack, toggleBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const [info, setInfo] = useState<PublicDropInfoResponse | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [infoError, setInfoError] = useState<string | null>(null);

  const [secretCode, setSecretCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [session, setSession] = useState<PublicDropVerifiedResponse | null>(null);

  // Formulaire de dépôt rapide
  const [className, setClassName] = useState('');
  const [termLabel, setTermLabel] = useState('Trimestre 1');
  const [subjectName, setSubjectName] = useState('');
  const [subjectCoeff, setSubjectCoeff] = useState('2');
  const [teacherNote, setTeacherNote] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileBase64, setFileBase64] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingInfo(true);
    setInfoError(null);
    fetchPublicDropInfo(dropToken)
      .then((res) => {
        if (!cancelled) setInfo(res);
      })
      .catch((err: any) => {
        if (!cancelled) setInfoError(err?.message || 'Ce lien de dépôt est invalide ou a été révoqué.');
      })
      .finally(() => {
        if (!cancelled) setLoadingInfo(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dropToken]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretCode.trim()) return;
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await verifyPublicDropAccess(dropToken, secretCode.trim());
      setSession(res);
      const firstCls = res.teacher.assignedClasses[0] || res.structure.find((i) => i.kind === 'class')?.name || '';
      const firstSubj = res.teacher.assignedSubjects[0] || res.structure.find((i) => i.kind === 'subject')?.name || '';
      const firstTerm = res.structure.find((i) => i.kind === 'term')?.name || 'Trimestre 1';
      setClassName(firstCls);
      setSubjectName(firstSubj);
      setTermLabel(firstTerm);
    } catch (err: any) {
      setVerifyError(err?.message || 'Code secret incorrect.');
    } finally {
      setVerifying(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx') && !lower.endsWith('.xlsx')) {
      setSubmitError('Formats acceptés uniquement : PDF (.pdf), Word (.docx) ou Excel (.xlsx).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setSubmitError('Le fichier ne doit pas dépasser 8 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSubmitError(null);
      setFileName(file.name);
      setFileBase64(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    if (!className.trim() || !subjectName.trim() || !termLabel.trim()) {
      setSubmitError('Veuillez indiquer la classe, la période et la matière.');
      return;
    }
    if (!fileBase64) {
      setSubmitError('Veuillez sélectionner un fichier PDF, Word ou Excel à déposer.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      const lower = fileName.toLowerCase();
      const isPdf = lower.endsWith('.pdf');
      const isWord = lower.endsWith('.docx');
      const isExcel = lower.endsWith('.xlsx');

      const res = await submitGradesViaPublicDrop(dropToken, {
        dropSessionToken: session.dropSessionToken,
        academicYear: session.school.activeAcademicYear || '2026 - 2027',
        levelName: 'Général',
        className: className.trim(),
        termLabel: termLabel.trim(),
        subjectName: subjectName.trim(),
        subjectCoefficient: Number(subjectCoeff) || 1,
        gradingScale: session.school.gradingScale || 20,
        submissionType: 'external_upload',
        teacherNote: teacherNote.trim() || undefined,
        structuredData: {
          title: `${subjectName.trim()} — ${className.trim()}`,
          subtitle: termLabel.trim(),
          students: [],
        },
        pdfBase64: isPdf ? fileBase64 : undefined,
        wordBase64: isWord ? fileBase64 : undefined,
        excelBase64: isExcel ? fileBase64 : undefined,
        extraFileBase64: !isPdf && !isWord && !isExcel ? fileBase64 : undefined,
        extraFileName: !isPdf && !isWord && !isExcel ? fileName : undefined,
      });

      setSubmitSuccess(`Relevé déposé avec succès (version v${res.submission.version}).`);
      setFileName('');
      setFileBase64('');
      setTeacherNote('');
      setSession((prev) => (prev ? { ...prev, submissions: [res.submission, ...prev.submissions] } : prev));
    } catch (err: any) {
      setSubmitError(err?.message || 'Erreur lors du dépôt.');
    } finally {
      setSubmitting(false);
    }
  };

  const school = session?.school || info?.school || null;
  const logoUrl = resolveNoteFlowMediaUrl(school?.logoUrl);

  const renderStatus = (status: SubmissionStatus) => {
    if (status === 'validated') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold bg-emerald-600/15 border-emerald-500/50 text-emerald-600 dark:text-emerald-300">
          <CheckCircle2 className="w-3 h-3" />
          Validé
        </span>
      );
    }
    if (status === 'needs_revision') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold bg-red-600/15 border-red-500/50 text-red-600 dark:text-red-300">
          <AlertTriangle className="w-3 h-3" />
          À corriger
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300">
        <Clock className="w-3 h-3" />
        Soumis
      </span>
    );
  };

  return (
    <div className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} min-h-screen w-full flex flex-col ${tk.canvas}`}>
      {/* Barre supérieure */}
      <header className={`h-14 border-b px-4 sm:px-8 flex items-center justify-between gap-3 ${tk.topbar}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-xl border overflow-hidden shrink-0 flex items-center justify-center text-white font-black text-xs"
            style={{ backgroundColor: logoUrl ? '#ffffff' : school?.brandColor || '#0051c3' }}
          >
            {logoUrl ? (
              <img src={logoUrl} alt={school?.name || ''} className="w-full h-full object-cover" />
            ) : (
              <Building2 className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className={`text-sm font-extrabold truncate ${tk.heading}`}>
              {school?.name || 'Portail de dépôt NoteFlow'}
            </div>
            <div className={`text-[11px] truncate ${tk.muted}`}>
              Portail officiel de dépôt sécurisé des notes et moyennes
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 mr-1">
            <NoteFlow3DIcon className="w-6 h-6" />
            <span className={`text-xs font-extrabold tracking-tight ${tk.heading}`}>NoteFlow</span>
          </div>
          <NoteFlowThemeToggleButton isBlack={isBlack} onToggle={toggleBlack} />
          <button
            type="button"
            onClick={() => onOpenInNoteFlow(dropToken)}
            className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnSecondary}`}
          >
            <NoteFlow3DIcon className="w-4 h-4 md:hidden shrink-0" />
            <span className="hidden sm:inline">Ouvrir dans NoteFlow</span>
            <span className="sm:hidden">NoteFlow</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Contenu */}
      <main className="flex-1 px-4 sm:px-8 py-8 flex items-start justify-center">
        <div className="w-full max-w-3xl space-y-6">
          {loadingInfo ? (
            <div className={`rounded-2xl border p-8 flex items-center justify-center gap-3 text-xs font-bold ${tk.card}`}>
              <Loader2 className="w-5 h-5 animate-spin text-[#0051c3]" />
              <span>Vérification du lien de dépôt sécurisé...</span>
            </div>
          ) : infoError ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${tk.card}`}>
              <AlertCircle className="w-9 h-9 text-red-500 mx-auto" />
              <h1 className={`text-base font-extrabold ${tk.heading}`}>Lien de dépôt indisponible</h1>
              <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>{infoError}</p>
            </div>
          ) : !session ? (
            /* Écran d'authentification par code secret */
            <div className={`rounded-2xl border overflow-hidden shadow-md max-w-lg mx-auto ${tk.card}`}>
              <div className="h-2 w-full" style={{ backgroundColor: school?.brandColor || '#0051c3' }} />
              <div className="p-6 space-y-5">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                      isBlack ? 'bg-[#171c26] border-[#3a4458] text-blue-400' : 'bg-[#0a0c10] border-black text-white'
                    }`}
                  >
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h1 className={`text-base font-extrabold ${tk.heading}`}>
                      Bonjour {info?.teacherPreview.fullName}
                    </h1>
                    <p className={`text-xs ${tk.muted}`}>
                      Saisissez votre code secret personnel pour déposer vos relevés à{' '}
                      <strong>{school?.name}</strong>.
                    </p>
                  </div>
                </div>

                {verifyError && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      isBlack ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]' : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{verifyError}</span>
                  </div>
                )}

                <form onSubmit={handleVerify} className="space-y-4">
                  <div>
                    <label className={`block text-xs font-bold mb-1.5 ${tk.text}`}>
                      Code secret professeur (indice : {info?.teacherPreview.secretCodeHint || '••••'})
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={secretCode}
                      onChange={(e) => setSecretCode(e.target.value.toUpperCase())}
                      placeholder="Ex : PROF-8K2M"
                      className={`w-full h-10 px-3.5 rounded-xl text-sm font-mono font-black tracking-widest ${tk.input}`}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={verifying || !secretCode.trim()}
                    className={`w-full h-10 rounded-xl text-xs inline-flex items-center justify-center gap-2 ${tk.btnPrimary}`}
                  >
                    {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                    <span>Déverrouiller mon espace de dépôt</span>
                  </button>
                </form>
              </div>
            </div>
          ) : (
            /* Espace de dépôt déverrouillé */
            <div className="space-y-6">
              <div className={`rounded-2xl border p-5 space-y-4 ${tk.card}`}>
                <div className={`pb-3 border-b flex flex-wrap items-center justify-between gap-2 ${tk.border}`}>
                  <div>
                    <h2 className={`text-sm sm:text-base font-extrabold ${tk.heading}`}>
                      Déposer un relevé de notes — {session.teacher.fullName}
                    </h2>
                    <p className={`text-xs ${tk.muted}`}>
                      Année scolaire {session.school.activeAcademicYear} · Formats acceptés : PDF (.pdf), Word (.docx), Excel (.xlsx)
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="w-4 h-4" />
                    Session vérifiée
                  </span>
                </div>

                {submitError && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      isBlack ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]' : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}

                {submitSuccess && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      isBlack
                        ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{submitSuccess}</span>
                  </div>
                )}

                <form onSubmit={handleSubmitFile} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Classe</label>
                      <input
                        type="text"
                        required
                        value={className}
                        onChange={(e) => setClassName(e.target.value)}
                        placeholder="Ex : 3ème A"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Période</label>
                      <input
                        type="text"
                        required
                        value={termLabel}
                        onChange={(e) => setTermLabel(e.target.value)}
                        placeholder="Trimestre 1"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Matière</label>
                      <input
                        type="text"
                        required
                        value={subjectName}
                        onChange={(e) => setSubjectName(e.target.value)}
                        placeholder="Ex : Mathématiques"
                        className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-3">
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
                    <div>
                      <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Note à la Direction (optionnel)</label>
                      <input
                        type="text"
                        value={teacherNote}
                        onChange={(e) => setTeacherNote(e.target.value)}
                        placeholder="Ex : Relevé vérifié et complet"
                        className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                      />
                    </div>
                  </div>

                  <label
                    className={`block rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition ${
                      isBlack
                        ? 'border-[#475569] hover:border-white bg-[#0a0c11]'
                        : 'border-slate-400 hover:border-black bg-slate-50'
                    }`}
                  >
                    <FileUp className={`w-7 h-7 mx-auto mb-2 ${tk.muted}`} />
                    <div className={`text-xs font-extrabold ${tk.heading}`}>
                      {fileName ? `Fichier sélectionné : ${fileName}` : 'Cliquez pour choisir votre relevé (PDF, Word ou Excel)'}
                    </div>
                    <div className={`text-[11px] mt-0.5 ${tk.muted}`}>Taille maximale : 8 Mo (PDF, .docx, .xlsx)</div>
                    <input
                      type="file"
                      accept=".pdf,.docx,.xlsx"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submitting || !fileBase64}
                      className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-2 ${tk.btnPrimary}`}
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      <span>{submitting ? 'Envoi en cours...' : 'Envoyer à la Direction'}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Historique des dépôts de ce professeur */}
              <div className={`rounded-2xl border overflow-hidden ${tk.card}`}>
                <div className={`px-4 py-3 border-b text-xs font-extrabold ${tk.border} ${isBlack ? 'bg-[#0a0c11]' : 'bg-slate-50'}`}>
                  Mes dépôts récents ({session.submissions.length})
                </div>
                {session.submissions.length === 0 ? (
                  <div className={`p-6 text-center text-xs ${tk.muted}`}>Aucun dépôt enregistré pour le moment.</div>
                ) : (
                  <div className={`divide-y ${tk.divide}`}>
                    {session.submissions.map((sub) => (
                      <div key={sub.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className={`font-extrabold ${tk.heading}`}>
                            {sub.subjectName} — {sub.className} (v{sub.version})
                          </div>
                          <div className={`text-[11px] ${tk.muted}`}>
                            {sub.termLabel} · {formatDateTimeFr(sub.createdAt)}
                          </div>
                          {sub.reviewComment && (
                            <div className="text-[11px] text-amber-600 dark:text-amber-300 mt-1">
                              Retour Direction : {sub.reviewComment}
                            </div>
                          )}
                        </div>
                        {renderStatus(sub.status)}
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
