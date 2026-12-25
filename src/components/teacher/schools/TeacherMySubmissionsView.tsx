/**
 * StudyCloud — NoteFlow Professeur : Gérer mes envois (Style MaintPro)
 * Strictement rattaché au mode PROFESSEUR (jamais dans les menus École).
 * Permet au professeur de :
 *  - Relier son compte à ses établissements (par recherche + code secret ou lien personnel)
 *  - Voir ses affectations (classes & matières) dans chaque école
 *  - Suivre l'historique complet de ses envois, le statut de validation et les demandes de correction
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { DriveProFileIcon } from '../../drive-pro/DriveProFileIcons';
import {
  buildNoteFlowDownloadUrl,
  extractDropTokenFromInput,
  fetchTeacherLinkedSchools,
  fetchTeacherMySubmissions,
  resolveNoteFlowMediaUrl,
  searchRegisteredSchools,
  verifyTeacherSchoolAccess,
  type GradeSubmissionItem,
  type SchoolSpaceSummary,
  type TeacherLinkedSchool,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
import {
  formatDateTimeFr,
  getNfTokens,
  useNoteFlowSchoolTheme,
} from './noteflowSchoolTheme';

interface TeacherMySubmissionsViewProps {
  initialDropToken?: string | null;
  onGoToDashboard?: () => void;
  onOpenMobileMenu?: () => void;
}

export const TeacherMySubmissionsView: React.FC<TeacherMySubmissionsViewProps> = ({
  initialDropToken = null,
  onGoToDashboard,
  onOpenMobileMenu,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const [loading, setLoading] = useState(true);
  const [links, setLinks] = useState<TeacherLinkedSchool[]>([]);
  const [submissions, setSubmissions] = useState<GradeSubmissionItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Formulaire de liaison d'un nouvel établissement
  const [showLinkForm, setShowLinkForm] = useState(Boolean(initialDropToken));
  const [linkMode, setLinkMode] = useState<'link' | 'search'>(initialDropToken ? 'link' : 'search');
  const [dropLinkInput, setDropLinkInput] = useState(initialDropToken || '');
  const [schoolQuery, setSchoolQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SchoolSpaceSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [pickedSchool, setPickedSchool] = useState<SchoolSpaceSummary | null>(null);
  const [secretCode, setSecretCode] = useState('');
  const [linking, setLinking] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [l, s] = await Promise.all([fetchTeacherLinkedSchools(), fetchTeacherMySubmissions()]);
      setLinks(l);
      setSubmissions(s);
    } catch (e: any) {
      setError(e?.message || 'Impossible de charger vos envois.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSearch = async () => {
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

  const handleConnectSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretCode.trim()) {
      setError("Saisissez l'identifiant secret remis par l'école.");
      return;
    }
    const token = linkMode === 'link' ? extractDropTokenFromInput(dropLinkInput) : '';
    if (linkMode === 'link' && !token) {
      setError('Collez le lien de dépôt complet reçu de votre établissement.');
      return;
    }
    if (linkMode === 'search' && !pickedSchool) {
      setError('Sélectionnez votre établissement dans la liste.');
      return;
    }

    setLinking(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await verifyTeacherSchoolAccess({
        dropToken: linkMode === 'link' ? token : undefined,
        schoolSpaceId: linkMode === 'search' ? pickedSchool?.id : undefined,
        secretCode: secretCode.trim(),
        rememberLink: true,
      });
      setSuccessMsg(`Compte relié avec succès à ${res.school.name} !`);
      setSecretCode('');
      setDropLinkInput('');
      setShowLinkForm(false);
      await loadAll();
    } catch (e: any) {
      setError(e?.message || 'Code secret invalide ou lien expiré.');
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
      <NoteFlowSectionHeader
        title="Gérer mes envois"
        subtitle="Vos établissements reliés et le suivi de vos relevés transmis"
        onOpenMobileMenu={onOpenMobileMenu || (() => {})}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLinkForm((v) => !v)}
              className={`h-8 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Relier une école</span>
            </button>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 pb-20 md:pb-6 space-y-6">
        {error && (
          <div
            className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
              isBlack ? 'bg-rose-950/40 border-rose-800 text-rose-200' : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div
            className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
              isBlack
                ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Formulaire pour relier une école avec lien ou code secret */}
        {showLinkForm && (
          <form onSubmit={handleConnectSchool} className={`p-5 rounded-xl border space-y-4 ${tk.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className={`text-sm font-bold ${tk.heading}`}>Relier mon compte à un établissement</h2>
                <p className={`text-xs ${tk.muted}`}>
                  Une fois reliée, vous pourrez envoyer vos moyennes en 1 clic directement depuis vos cahiers de notes.
                </p>
              </div>
              <div
                className={`inline-flex p-0.5 rounded-lg border text-xs ${
                  isBlack ? 'bg-[#0b1120] border-slate-800' : 'bg-slate-100 border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setLinkMode('search')}
                  className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                    linkMode === 'search'
                      ? isBlack
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-[#0051c3] shadow-2xs'
                      : tk.muted
                  }`}
                >
                  Rechercher l&apos;école
                </button>
                <button
                  type="button"
                  onClick={() => setLinkMode('link')}
                  className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                    linkMode === 'link'
                      ? isBlack
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-[#0051c3] shadow-2xs'
                      : tk.muted
                  }`}
                >
                  Coller mon lien de dépôt
                </button>
              </div>
            </div>

            {linkMode === 'search' ? (
              <div className="space-y-2.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={schoolQuery}
                    onChange={(e) => setSchoolQuery(e.target.value)}
                    placeholder="Tapez le nom de l'école ou son code..."
                    className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                  />
                  <button
                    type="button"
                    onClick={handleSearch}
                    disabled={searching}
                    className={`h-9 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                  >
                    {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>Rechercher</span>
                  </button>
                </div>
                {searchResults.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                    {searchResults.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setPickedSchool(s)}
                        className={`p-2.5 rounded-lg border text-left flex items-center justify-between text-xs cursor-pointer ${
                          pickedSchool?.id === s.id
                            ? isBlack
                              ? 'bg-blue-600/20 border-blue-500 text-white'
                              : 'bg-blue-50 border-[#0051c3] text-[#0051c3]'
                            : tk.cardMuted
                        }`}
                      >
                        <span className="font-semibold truncate">{s.name}</span>
                        <span className="font-mono text-[10px] opacity-75">{s.schoolCode}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="relative">
                <Link2 className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${tk.subtle}`} />
                <input
                  type="text"
                  value={dropLinkInput}
                  onChange={(e) => setDropLinkInput(e.target.value)}
                  placeholder="Collez le lien de dépôt reçu par WhatsApp ou email..."
                  className={`w-full h-9 pl-9 pr-3 rounded-lg text-xs ${tk.input}`}
                />
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <KeyRound className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${tk.subtle}`} />
                <input
                  type="text"
                  required
                  value={secretCode}
                  onChange={(e) => setSecretCode(e.target.value)}
                  placeholder="Votre code secret professeur (ex: NF-4821-K7P)"
                  className={`w-full h-9 pl-9 pr-3 rounded-lg text-xs font-mono uppercase ${tk.input}`}
                />
              </div>
              <button
                type="submit"
                disabled={linking}
                className={`h-9 px-5 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 ${tk.btnPrimary}`}
              >
                {linking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>Valider & Relier</span>
              </button>
            </div>
          </form>
        )}

        {/* 1. Mes établissements reliés */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className={`text-sm font-bold ${tk.heading}`}>
              Mes établissements reliés ({links.length})
            </h2>
            {onGoToDashboard && (
              <button
                type="button"
                onClick={onGoToDashboard}
                className="text-xs font-semibold text-[#0051c3] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Ouvrir mes classes & notes</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#0051c3]" />
            </div>
          ) : links.length === 0 ? (
            <div className={`p-6 rounded-xl border text-center space-y-2 ${tk.card}`}>
              <Building2 className={`w-7 h-7 mx-auto ${tk.subtle}`} />
              <p className={`text-xs ${tk.muted}`}>
                Vous n&apos;êtes encore relié à aucun établissement. Cliquez sur « Relier une école » avec le lien ou code remis par votre direction.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {links.map((link) => (
                <div key={link.school.id} className={`p-4 rounded-xl border space-y-3 ${tk.card}`}>
                  <div className="flex items-center gap-3">
                    {link.school.logoUrl ? (
                      <img
                        src={resolveNoteFlowMediaUrl(link.school.logoUrl)}
                        alt=""
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div
                        className="w-10 h-10 rounded-lg text-white font-bold text-xs flex items-center justify-center shrink-0"
                        style={{ backgroundColor: link.school.brandColor || '#0051c3' }}
                      >
                        {(link.school.shortName || link.school.name).slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className={`text-xs font-bold truncate ${tk.heading}`}>{link.school.name}</div>
                      <div className={`text-[11px] truncate ${tk.muted}`}>
                        {link.school.activeAcademicYear} · {link.school.schoolCode}
                      </div>
                    </div>
                  </div>

                  {link.assignments && link.assignments.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {link.assignments.slice(0, 6).map((a, idx) => (
                        <span
                          key={`${a.className}-${a.subjectName}-${idx}`}
                          className={`px-2 py-0.5 rounded border text-[10px] font-medium ${tk.cardMuted}`}
                        >
                          <strong>{a.className}</strong> · {a.subjectName}
                        </span>
                      ))}
                      {link.assignments.length > 6 && (
                        <span className={`text-[10px] px-1.5 py-0.5 ${tk.muted}`}>
                          +{link.assignments.length - 6} autres
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className={`text-[11px] ${tk.muted}`}>
                      Affectations libres · Prêt à envoyer depuis vos tableurs
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 2. Historique des envois */}
        <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
          <div className={`px-4 py-3.5 border-b flex items-center justify-between ${tk.border}`}>
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
              <h2 className={`text-sm font-bold ${tk.heading}`}>
                Historique de mes envois ({submissions.length})
              </h2>
            </div>
          </div>

          {submissions.length === 0 ? (
            <div className={`p-8 text-center text-xs ${tk.muted}`}>
              Aucun relevé encore transmis. Ouvrez une matière dans « Mes classes & notes » puis cliquez sur « Envoyer à l’école ».
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className={`text-[11px] font-semibold uppercase tracking-wide ${tk.tableHead}`}>
                    <th className="py-2.5 px-4">Établissement</th>
                    <th className="py-2.5 px-3">Classe & Matière</th>
                    <th className="py-2.5 px-3">Période</th>
                    <th className="py-2.5 px-3">Statut & Retour</th>
                    <th className="py-2.5 px-4 text-right">Fichiers</th>
                  </tr>
                </thead>
                <tbody className={`divide-y text-xs ${tk.divide}`}>
                  {submissions.map((sub) => (
                    <tr key={sub.id} className={tk.tableRowHover}>
                      <td className="py-3 px-4">
                        <div className={`font-semibold ${tk.heading}`}>{sub.schoolName || 'Établissement'}</div>
                        <div className={`text-[10px] ${tk.muted}`}>{formatDateTimeFr(sub.createdAt)}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className={`font-bold ${tk.heading}`}>
                          {sub.className} · {sub.subjectName}
                        </div>
                        <div className={`text-[10px] ${tk.muted}`}>
                          v{sub.version} · Moy :{' '}
                          {sub.structuredData?.classAverage !== undefined &&
                          sub.structuredData?.classAverage !== null
                            ? `${Number(sub.structuredData.classAverage).toFixed(2)}/${sub.gradingScale}`
                            : '—'}
                        </div>
                      </td>
                      <td className={`py-3 px-3 ${tk.muted}`}>{sub.termLabel}</td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                            sub.status === 'validated'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : sub.status === 'needs_revision'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {sub.status === 'validated' ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> Validé
                            </>
                          ) : sub.status === 'needs_revision' ? (
                            <>
                              <XCircle className="w-3 h-3" /> Correction demandée
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3" /> En attente
                            </>
                          )}
                        </span>
                        {sub.reviewComment && (
                          <div className={`text-[11px] mt-1 ${tk.text}`}>« {sub.reviewComment} »</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          {sub.files.pdfUrl && (
                            <a
                              href={buildNoteFlowDownloadUrl(
                                sub.files.pdfUrl,
                                `${sub.className}_${sub.subjectName}_${sub.termLabel}.pdf`
                              )}
                              download={`${sub.className}_${sub.subjectName}_${sub.termLabel}.pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Télécharger ${sub.className} — ${sub.subjectName} (PDF)`}
                              className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                            >
                              <DriveProFileIcon extension="pdf" size={16} />
                              <span>PDF</span>
                            </a>
                          )}
                          {sub.files.wordUrl && (
                            <a
                              href={buildNoteFlowDownloadUrl(
                                sub.files.wordUrl,
                                `${sub.className}_${sub.subjectName}_${sub.termLabel}.docx`
                              )}
                              download={`${sub.className}_${sub.subjectName}_${sub.termLabel}.docx`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Télécharger ${sub.className} — ${sub.subjectName} (Word)`}
                              className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                            >
                              <DriveProFileIcon extension="docx" size={16} />
                              <span>Word</span>
                            </a>
                          )}
                          {sub.files.excelUrl && (
                            <a
                              href={buildNoteFlowDownloadUrl(
                                sub.files.excelUrl,
                                `${sub.className}_${sub.subjectName}_${sub.termLabel}.xlsx`
                              )}
                              download={`${sub.className}_${sub.subjectName}_${sub.termLabel}.xlsx`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Télécharger ${sub.className} — ${sub.subjectName} (Excel)`}
                              className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                            >
                              <DriveProFileIcon extension="xlsx" size={16} />
                              <span>Excel</span>
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
