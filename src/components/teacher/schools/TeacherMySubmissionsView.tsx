import React, { useState, useEffect, useCallback } from 'react';
import {
  Send,
  Search,
  Link2,
  KeyRound,
  Building2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileText,
  FileSpreadsheet,
  ArrowRight,
} from 'lucide-react';
import {
  fetchTeacherLinkedSchools,
  fetchTeacherMySubmissions,
  searchRegisteredSchools,
  verifyTeacherSchoolAccess,
  extractDropTokenFromInput,
  resolveNoteFlowMediaUrl,
  type TeacherLinkedSchool,
  type GradeSubmissionItem,
  type SchoolSpaceSummary,
} from '../../../services/noteflowSchoolsApi';
import { StatusIndicator } from './SchoolSubmissionsInboxView';

interface TeacherMySubmissionsViewProps {
  initialDropToken?: string | null;
  onGoToDashboard?: () => void;
}

export const TeacherMySubmissionsView: React.FC<TeacherMySubmissionsViewProps> = ({
  initialDropToken,
  onGoToDashboard,
}) => {
  const [linkedSchools, setLinkedSchools] = useState<TeacherLinkedSchool[]>([]);
  const [submissions, setSubmissions] = useState<GradeSubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Connect new school form
  const [connectMode, setConnectMode] = useState<'search' | 'link'>(initialDropToken ? 'link' : 'search');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SchoolSpaceSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedSchool, setSelectedSchool] = useState<SchoolSpaceSummary | null>(null);
  const [dropLinkInput, setDropLinkInput] = useState(initialDropToken || '');
  const [secretCode, setSecretCode] = useState('');
  const [linking, setLinking] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [links, subs] = await Promise.all([fetchTeacherLinkedSchools(), fetchTeacherMySubmissions()]);
      setLinkedSchools(links);
      setSubmissions(subs);
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Impossible de charger vos envois.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (initialDropToken) {
      setConnectMode('link');
      setDropLinkInput(initialDropToken);
    }
  }, [initialDropToken]);

  const handleSearch = async () => {
    setSearching(true);
    try {
      const res = await searchRegisteredSchools(searchQuery);
      setSearchResults(res);
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Erreur lors de la recherche.' });
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (connectMode === 'search') {
      const timer = setTimeout(() => {
        searchRegisteredSchools(searchQuery)
          .then(setSearchResults)
          .catch(() => {});
      }, 260);
      return () => clearTimeout(timer);
    }
  }, [searchQuery, connectMode]);

  const handleLinkSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretCode.trim()) return;
    if (connectMode === 'search' && !selectedSchool) {
      setToast({ type: 'err', text: 'Sélectionnez d’abord votre établissement dans la liste.' });
      return;
    }
    if (connectMode === 'link' && !dropLinkInput.trim()) {
      setToast({ type: 'err', text: "Collez le lien de dépôt remis par l'établissement." });
      return;
    }

    setLinking(true);
    setToast(null);
    try {
      const res = await verifyTeacherSchoolAccess({
        schoolSpaceId: connectMode === 'search' ? selectedSchool?.id : undefined,
        dropToken: connectMode === 'link' ? extractDropTokenFromInput(dropLinkInput) : undefined,
        secretCode: secretCode.trim(),
        rememberLink: true,
      });
      setSecretCode('');
      setDropLinkInput('');
      setSelectedSchool(null);
      await loadData();
      setToast({
        type: 'ok',
        text: `Accès vérifié et relié à ${res.school.name} (${res.teacher.fullName}). Vous pouvez maintenant envoyer vos relevés en un clic !`,
      });
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Code secret ou lien invalide.' });
    } finally {
      setLinking(false);
    }
  };

  const revisionCount = submissions.filter((s) => s.status === 'needs_revision').length;

  return (
    <div className="w-full h-full flex flex-col bg-[#f8fafc] dark:bg-[#0b1218] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-white dark:bg-[#101a22] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#00313d] text-white flex items-center justify-center shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Mes Envois aux Établissements
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reliez vos écoles avec votre identifiant secret et suivez la validation de tous vos relevés transmis.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualiser
            </button>
            {onGoToDashboard && (
              <button
                type="button"
                onClick={onGoToDashboard}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white"
              >
                Ouvrir mes cahiers <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-7xl mx-auto space-y-6">
          {toast && (
            <div
              className={`px-4 py-3 rounded-lg text-sm font-medium border ${
                toast.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
              }`}
            >
              {toast.text}
            </div>
          )}

          {revisionCount > 0 && (
            <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  <strong>{revisionCount} relevé(s)</strong> demandent une correction de la part de votre école.
                  Consultez les remarques ci-dessous puis renvoyez une nouvelle version depuis votre cahier.
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            {/* Connect a School Panel */}
            <div className="lg:col-span-2 bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Relier un établissement</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cherchez votre école ou collez le lien envoyé par la direction, puis saisissez votre code secret.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0c141b]">
                <button
                  type="button"
                  onClick={() => setConnectMode('search')}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                    connectMode === 'search'
                      ? 'bg-white dark:bg-[#101a22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  Rechercher une école
                </button>
                <button
                  type="button"
                  onClick={() => setConnectMode('link')}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                    connectMode === 'link'
                      ? 'bg-white dark:bg-[#101a22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  Coller un lien reçu
                </button>
              </div>

              <form onSubmit={handleLinkSchool} className="space-y-3.5">
                {connectMode === 'search' ? (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSearch();
                          }
                        }}
                        placeholder="Nom, sigle, ville ou code école..."
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {searching ? (
                        <div className="p-3 text-xs text-slate-500 text-center">Recherche...</div>
                      ) : searchResults.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500 text-center">Aucun établissement trouvé.</div>
                      ) : (
                        searchResults.map((s) => {
                          const picked = selectedSchool?.id === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSelectedSchool(s)}
                              className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                                picked
                                  ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold truncate">{s.name}</div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {s.schoolCode} {s.city ? `• ${s.city}` : ''}
                                </div>
                              </div>
                              {picked && <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Lien personnel de dépôt envoyé par l&apos;école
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

                <button
                  type="submit"
                  disabled={linking}
                  className="w-full py-2.5 px-4 rounded-lg text-xs sm:text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                >
                  {linking ? 'Vérification...' : 'Vérifier & mémoriser cet établissement'}
                </button>
              </form>
            </div>

            {/* Linked Schools Cards */}
            <div className="lg:col-span-3 bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Établissements reliés à mon compte ({linkedSchools.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ces écoles apparaissent automatiquement lorsque vous cliquez sur « Envoyer à l&apos;école » dans vos
                    tableaux de notes.
                  </p>
                </div>
              </div>

              {linkedSchools.length === 0 ? (
                <div className="p-8 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                  <Building2 className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Aucun établissement encore relié
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Utilisez le formulaire à gauche pour enregistrer votre code secret une seule fois.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {linkedSchools.map((link) => {
                    const logo = resolveNoteFlowMediaUrl(link.school.logoUrl);
                    return (
                      <div
                        key={link.teacherId}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0c141b] flex items-start gap-3"
                      >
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
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {link.school.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {link.school.schoolCode} • {link.school.activeAcademicYear}
                          </div>
                          <div className="text-xs text-teal-700 dark:text-teal-400 font-medium mt-1.5 truncate">
                            Connecté en tant que {link.teacherName}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Sent Submissions History */}
          <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Historique de mes transmissions ({submissions.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Suivez en temps réel l&apos;état de validation et les demandes de correction de la direction.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Chargement de votre historique...</div>
            ) : submissions.length === 0 ? (
              <div className="p-10 text-center">
                <Send className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                <div className="text-sm font-bold text-slate-800 dark:text-slate-200">Aucun envoi effectué</div>
                <p className="text-xs text-slate-500 mt-1">
                  Ouvrez un tableau de notes dans « Mon Espace » puis cliquez sur « Envoyer à l&apos;école ».
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {submissions.map((sub) => (
                  <div key={sub.id} className="p-4 sm:px-5 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {sub.subjectName} — {sub.className}
                          </span>
                          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                            v{sub.version}
                          </span>
                          <StatusIndicator status={sub.status} />
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {sub.schoolName} ({sub.schoolCode}) • {sub.academicYear} • {sub.termLabel} •{' '}
                          {new Date(sub.createdAt).toLocaleString('fr-FR')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {sub.files.pdfUrl && (
                          <a
                            href={resolveNoteFlowMediaUrl(sub.files.pdfUrl) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <FileText className="w-3.5 h-3.5 text-rose-600" /> PDF
                          </a>
                        )}
                        {sub.files.wordUrl && (
                          <a
                            href={resolveNoteFlowMediaUrl(sub.files.wordUrl) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <FileText className="w-3.5 h-3.5 text-sky-600" /> Word
                          </a>
                        )}
                        {sub.files.excelUrl && (
                          <a
                            href={resolveNoteFlowMediaUrl(sub.files.excelUrl) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Excel
                          </a>
                        )}
                      </div>
                    </div>

                    {sub.reviewComment && (
                      <div
                        className={`p-3 rounded-lg text-xs border ${
                          sub.status === 'needs_revision'
                            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                            : 'bg-slate-50 dark:bg-[#0c141b] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <strong className="font-semibold">
                          Commentaire de la direction ({sub.reviewedByName || 'Administration'}) :
                        </strong>{' '}
                        {sub.reviewComment}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
