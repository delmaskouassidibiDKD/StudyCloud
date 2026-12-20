import React, { useState, useMemo } from 'react';
import {
  UserPlus,
  Search,
  Copy,
  Check,
  KeyRound,
  Link2,
  RefreshCw,
  Edit3,
  Trash2,
  X,
  ShieldAlert,
  Share2,
  Ban,
  CheckCircle2,
} from 'lucide-react';
import { SchoolWorkspaceShell } from './SchoolWorkspaceShell';
import {
  createSchoolTeacher,
  updateSchoolTeacher,
  deleteSchoolTeacher,
  buildTeacherDropLinkUrl,
  type SchoolWorkspaceResponse,
  type SchoolTeacherItem,
} from '../../../services/noteflowSchoolsApi';

interface RevealedCredentials {
  teacherName: string;
  secretCode: string;
  dropLinkUrl: string | null;
  schoolName: string;
  schoolCode: string;
}

const InnerSchoolTeachersView: React.FC<{
  workspace: SchoolWorkspaceResponse;
  refreshWorkspace: () => Promise<void>;
}> = ({ workspace, refreshWorkspace }) => {
  const { school, myRole, teachers, structure } = workspace;
  const canManage = myRole === 'director' || myRole === 'censor';

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [revealed, setRevealed] = useState<RevealedCredentials | null>(null);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<SchoolTeacherItem | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [speciality, setSpeciality] = useState('');
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [customSecretCode, setCustomSecretCode] = useState('');
  const [saving, setSaving] = useState(false);

  // Custom secret code modal for existing teacher
  const [codeModalTeacher, setCodeModalTeacher] = useState<SchoolTeacherItem | null>(null);
  const [newCustomCodeInput, setNewCustomCodeInput] = useState('');
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const availableClasses = useMemo(
    () => Array.from(new Set(structure.filter((s) => s.kind === 'class').map((s) => s.name))),
    [structure]
  );
  const availableSubjects = useMemo(
    () => Array.from(new Set(structure.filter((s) => s.kind === 'subject').map((s) => s.name))),
    [structure]
  );

  const filteredTeachers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return teachers.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        t.speciality.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.assignedSubjects.some((s) => s.toLowerCase().includes(q)) ||
        t.assignedClasses.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [teachers, query, statusFilter]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2200);
  };

  const openAddModal = () => {
    setEditingTeacher(null);
    setFullName('');
    setEmail('');
    setPhone('');
    setSpeciality('');
    setSelectedClasses([]);
    setSelectedSubjects([]);
    setCustomSecretCode('');
    setModalOpen(true);
  };

  const openEditModal = (t: SchoolTeacherItem) => {
    setEditingTeacher(t);
    setFullName(t.fullName);
    setEmail(t.email);
    setPhone(t.phone);
    setSpeciality(t.speciality);
    setSelectedClasses(t.assignedClasses);
    setSelectedSubjects(t.assignedSubjects);
    setCustomSecretCode('');
    setModalOpen(true);
  };

  const toggleItem = (list: string[], val: string, setter: (v: string[]) => void) => {
    if (list.includes(val)) setter(list.filter((x) => x !== val));
    else setter([...list, val]);
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || fullName.trim().length < 2) return;
    setSaving(true);
    try {
      if (editingTeacher) {
        const res = await updateSchoolTeacher(school.id, editingTeacher.id, {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          speciality: speciality.trim(),
          assignedClasses: selectedClasses,
          assignedSubjects: selectedSubjects,
          customSecretCode: customSecretCode.trim() || undefined,
        });
        setModalOpen(false);
        await refreshWorkspace();
        if (res.issuedSecretCode) {
          setRevealed({
            teacherName: fullName.trim(),
            secretCode: res.issuedSecretCode,
            dropLinkUrl: res.dropLinkToken ? buildTeacherDropLinkUrl(res.dropLinkToken) : null,
            schoolName: school.name,
            schoolCode: school.schoolCode,
          });
        } else {
          notify('ok', 'Fiche professeur mise à jour.');
        }
      } else {
        const res = await createSchoolTeacher(school.id, {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          speciality: speciality.trim(),
          assignedClasses: selectedClasses,
          assignedSubjects: selectedSubjects,
          customSecretCode: customSecretCode.trim() || undefined,
        });
        setModalOpen(false);
        await refreshWorkspace();
        setRevealed({
          teacherName: res.teacher.fullName,
          secretCode: res.issuedSecretCode,
          dropLinkUrl: res.teacher.dropLinkToken ? buildTeacherDropLinkUrl(res.teacher.dropLinkToken) : null,
          schoolName: school.name,
          schoolCode: school.schoolCode,
        });
      }
    } catch (err: any) {
      notify('err', err?.message || "Impossible d'enregistrer ce professeur.");
    } finally {
      setSaving(false);
    }
  };

  const handleRotateCode = async (t: SchoolTeacherItem, customCode?: string) => {
    if (!canManage) return;
    setBusyActionId(t.id);
    try {
      const res = await updateSchoolTeacher(school.id, t.id, {
        rotateSecretCode: !customCode,
        customSecretCode: customCode || undefined,
      });
      setCodeModalTeacher(null);
      setNewCustomCodeInput('');
      await refreshWorkspace();
      if (res.issuedSecretCode) {
        setRevealed({
          teacherName: t.fullName,
          secretCode: res.issuedSecretCode,
          dropLinkUrl: res.dropLinkToken ? buildTeacherDropLinkUrl(res.dropLinkToken) : null,
          schoolName: school.name,
          schoolCode: school.schoolCode,
        });
      }
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de renouveler le code secret.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRotateLink = async (t: SchoolTeacherItem) => {
    if (!canManage) return;
    setBusyActionId(t.id);
    try {
      await updateSchoolTeacher(school.id, t.id, { rotateDropLink: true, dropLinkActive: true });
      await refreshWorkspace();
      notify('ok', `Nouveau lien de dépôt généré pour ${t.fullName}. L'ancien lien est révoqué.`);
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de renouveler le lien.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleSuspend = async (t: SchoolTeacherItem) => {
    if (!canManage) return;
    setBusyActionId(t.id);
    try {
      const nextStatus = t.status === 'active' ? 'suspended' : 'active';
      await updateSchoolTeacher(school.id, t.id, { status: nextStatus });
      await refreshWorkspace();
      notify('ok', nextStatus === 'suspended' ? `Accès de ${t.fullName} suspendu.` : `Accès de ${t.fullName} réactivé.`);
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de modifier le statut.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDelete = async (t: SchoolTeacherItem) => {
    if (!canManage) return;
    setBusyActionId(t.id);
    try {
      await deleteSchoolTeacher(school.id, t.id);
      await refreshWorkspace();
      notify('ok', `${t.fullName} a été retiré de l'annuaire.`);
    } catch (err: any) {
      notify('err', err?.message || 'Suppression impossible.');
    } finally {
      setBusyActionId(null);
    }
  };

  const buildShareMessage = (cred: RevealedCredentials) =>
    [
      `Bonjour ${cred.teacherName},`,
      `Voici vos accès personnels pour envoyer vos relevés de notes à ${cred.schoolName} (Code école : ${cred.schoolCode}) :`,
      cred.dropLinkUrl ? `• Lien de dépôt direct : ${cred.dropLinkUrl}` : '',
      `• Identifiant secret personnel : ${cred.secretCode}`,
      `Vous pouvez déposer directement via ce lien ou depuis NoteFlow ("Envoyer à l'école").`,
    ]
      .filter(Boolean)
      .join('\n');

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

      {/* One-time Secret Code Reveal Card */}
      {revealed && (
        <div className="bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-xl p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4" /> Identifiant secret généré — affiché une seule fois
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                Remettez ces accès à {revealed.teacherName}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setRevealed(null)}
              className="p-1 rounded-md text-amber-700 hover:bg-amber-200/50 dark:text-amber-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-white dark:bg-[#0c141b] border border-amber-200 dark:border-amber-900/60 rounded-lg p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 uppercase">Code secret personnel</div>
                <div className="text-lg font-bold font-mono tracking-wider text-slate-900 dark:text-white mt-0.5">
                  {revealed.secretCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyText(revealed.secretCode, 'revealed_code')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-teal-700 text-white"
              >
                {copiedId === 'revealed_code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Copier
              </button>
            </div>

            {revealed.dropLinkUrl && (
              <div className="bg-white dark:bg-[#0c141b] border border-amber-200 dark:border-amber-900/60 rounded-lg p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">Lien personnel de dépôt</div>
                  <div className="text-xs font-mono text-slate-700 dark:text-slate-300 truncate mt-1">
                    {revealed.dropLinkUrl}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(revealed.dropLinkUrl!, 'revealed_link')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#101a22] shrink-0"
                >
                  {copiedId === 'revealed_link' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                  Copier
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
            <span className="text-xs text-amber-900/80 dark:text-amber-200/80">
              Pour des raisons de sécurité, ce code est stocké chiffré et ne pourra plus être affiché en clair.
            </span>
            <button
              type="button"
              onClick={() => copyText(buildShareMessage(revealed), 'revealed_all')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white"
            >
              {copiedId === 'revealed_all' ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              {copiedId === 'revealed_all' ? 'Message copié !' : 'Copier le message complet (Lien + Code)'}
            </button>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un professeur, matière, classe..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101a22]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101a22]"
          >
            <option value="all">Tous ({teachers.length})</option>
            <option value="active">Actifs ({teachers.filter((t) => t.status === 'active').length})</option>
            <option value="suspended">Suspendus ({teachers.filter((t) => t.status === 'suspended').length})</option>
          </select>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white"
          >
            <UserPlus className="w-4 h-4" />
            Ajouter un professeur
          </button>
        )}
      </div>

      {/* Teachers Table */}
      <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredTeachers.length === 0 ? (
          <div className="p-10 text-center">
            <UserPlus className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {teachers.length === 0 ? 'Aucun professeur enregistré' : 'Aucun professeur ne correspond à votre recherche'}
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Ajoutez vos enseignants pour générer automatiquement leur identifiant secret et leur lien de dépôt
              personnalisé.
            </p>
            {canManage && teachers.length === 0 && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white"
              >
                <UserPlus className="w-4 h-4" /> Enregistrer mon premier professeur
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0c141b] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Professeur</th>
                  <th className="py-3 px-4">Affectations</th>
                  <th className="py-3 px-4">Code secret</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Actions & Lien</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {filteredTeachers.map((t) => {
                  const dropUrl = t.dropLinkToken ? buildTeacherDropLinkUrl(t.dropLinkToken) : null;
                  const busy = busyActionId === t.id;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{t.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {[t.speciality, t.phone, t.email].filter(Boolean).join(' • ') || 'Aucune coordonnée'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-semibold text-slate-500">Classes :</span>{' '}
                          {t.assignedClasses.length > 0 ? t.assignedClasses.join(', ') : 'Toutes'}
                        </div>
                        <div className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                          <span className="font-semibold text-slate-500">Matières :</span>{' '}
                          {t.assignedSubjects.length > 0 ? t.assignedSubjects.join(', ') : 'Toutes'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
                          <KeyRound className="w-3 h-3 text-slate-400" />
                          {t.secretCodeHint}
                        </div>
                        {t.isLinkedToAccount && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">
                            Lié à NoteFlow
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {t.status === 'active' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Actif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                            <Ban className="w-3.5 h-3.5" /> Suspendu
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {dropUrl && (
                            <button
                              type="button"
                              onClick={() => copyText(dropUrl, `link_${t.id}`)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] hover:bg-slate-50 dark:hover:bg-slate-800"
                              title="Copier le lien personnel de dépôt"
                            >
                              {copiedId === `link_${t.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Link2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                              )}
                              {copiedId === `link_${t.id}` ? 'Copié' : 'Copier lien'}
                            </button>
                          )}
                          {canManage && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setCodeModalTeacher(t);
                                  setNewCustomCodeInput('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                                title="Renouveler ou personnaliser l'identifiant secret"
                              >
                                <KeyRound className="w-3.5 h-3.5" /> Code
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRotateLink(t)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="Générer un nouveau lien (révoque l'ancien)"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openEditModal(t)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="Modifier la fiche"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleSuspend(t)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                                title={t.status === 'active' ? 'Suspendre accès' : 'Réactiver accès'}
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDelete(t)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                title="Supprimer le professeur"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Teacher Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingTeacher ? `Modifier ${editingTeacher.fullName}` : 'Ajouter un professeur'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTeacher} className="p-5 space-y-4 max-h-[76vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nom complet du professeur *
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ex : M. Kouassi Jean-Marc"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Spécialité principale
                  </label>
                  <input
                    type="text"
                    value={speciality}
                    onChange={(e) => setSpeciality(e.target.value)}
                    placeholder="Ex : Mathématiques"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Téléphone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+225..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="professeur@ecole.edu"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                </div>
              </div>

              {availableClasses.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Classes autorisées (laisser vide = toutes les classes)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {availableClasses.map((cls) => {
                      const active = selectedClasses.includes(cls);
                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => toggleItem(selectedClasses, cls, setSelectedClasses)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-[#00313d] text-white border-[#00313d]'
                              : 'bg-slate-50 dark:bg-[#0c141b] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {cls}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {availableSubjects.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Matières autorisées (laisser vide = toutes les matières)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {availableSubjects.map((subj) => {
                      const active = selectedSubjects.includes(subj);
                      return (
                        <button
                          key={subj}
                          type="button"
                          onClick={() => toggleItem(selectedSubjects, subj, setSelectedSubjects)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-slate-50 dark:bg-[#0c141b] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {subj}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {editingTeacher
                    ? 'Nouvel identifiant secret personnalisé (optionnel — laisser vide pour conserver)'
                    : 'Identifiant secret personnalisé (optionnel — généré automatiquement si vide)'}
                </label>
                <input
                  type="text"
                  value={customSecretCode}
                  onChange={(e) => setCustomSecretCode(e.target.value.toUpperCase())}
                  placeholder="Ex : PROF-MATH-2026 (min 6 caractères)"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                >
                  {saving ? 'Enregistrement...' : editingTeacher ? 'Mettre à jour' : 'Créer & générer le code'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Secret Code Renewal / Custom Edit Modal */}
      {codeModalTeacher && (
        <div className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Identifiant secret — {codeModalTeacher.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setCodeModalTeacher(null)}
                className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Le renouvellement invalide immédiatement l&apos;ancien code secret et déconnecte les sessions précédentes.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Définir un code personnalisé (ou laisser vide pour génération aléatoire sécurisée)
              </label>
              <input
                type="text"
                value={newCustomCodeInput}
                onChange={(e) => setNewCustomCodeInput(e.target.value.toUpperCase())}
                placeholder="Ex : NF-8492-KOUASSI"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCodeModalTeacher(null)}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busyActionId === codeModalTeacher.id}
                onClick={() => handleRotateCode(codeModalTeacher, newCustomCodeInput.trim() || undefined)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
              >
                {newCustomCodeInput.trim() ? 'Appliquer ce code' : 'Générer un nouveau code'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const SchoolTeachersView: React.FC = () => {
  return (
    <SchoolWorkspaceShell
      title="Professeurs & Accès"
      subtitle="Gérez les enseignants, leurs identifiants secrets personnels et leurs liens de dépôt sécurisés."
    >
      {({ workspace, refreshWorkspace }) => (
        <InnerSchoolTeachersView workspace={workspace} refreshWorkspace={refreshWorkspace} />
      )}
    </SchoolWorkspaceShell>
  );
};
