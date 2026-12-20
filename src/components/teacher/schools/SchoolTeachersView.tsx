/**
 * StudyCloud — NoteFlow Établissements : Onglet « Professeurs »
 * - Barre latérale gauche : filtres par statut, classe et matière + bouton d'ajout
 * - Tableau haute précision à lignes/colonnes bien visibles (Clair & Mode Sombre Noir)
 * - Carte d'accès sécurisée (Code secret affiché 1 fois, lien de dépôt rapide, copie WhatsApp/SMS)
 * - Modale soignée de création/édition avec sélecteur multi-classes & multi-matières
 */

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Ban,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  GraduationCap,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  buildTeacherDropLinkUrl,
  createSchoolTeacher,
  deleteSchoolTeacher,
  updateSchoolTeacher,
  type SchoolTeacherItem,
} from '../../../services/noteflowSchoolsApi';
import { SchoolWorkspaceShell, type SchoolShellRenderProps } from './SchoolWorkspaceShell';
import { getNfTokens } from './noteflowSchoolTheme';

interface IssuedCredentialCard {
  teacherName: string;
  schoolName: string;
  schoolCode: string;
  secretCode: string;
  dropLinkUrl: string;
}

export const SchoolTeachersView: React.FC = () => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'linked'>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Carte de remise unique d'identifiants
  const [issuedCard, setIssuedCard] = useState<IssuedCredentialCard | null>(null);

  // Modale ajout / édition professeur
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<SchoolTeacherItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    speciality: '',
    assignedClasses: [] as string[],
    assignedSubjects: [] as string[],
    customSecretCode: '',
    rotateSecretCode: false,
    rotateDropLink: false,
  });

  // Modale de rotation rapide de code secret
  const [codeModalTeacher, setCodeModalTeacher] = useState<SchoolTeacherItem | null>(null);
  const [customRotateCode, setCustomRotateCode] = useState('');
  const [rotatingCode, setRotatingCode] = useState(false);

  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((p) => (p?.text === text ? null : p)), 3800);
  };

  const copyText = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast('success', `${label} copié dans le presse-papiers.`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      showToast('error', 'Copie automatique refusée par le navigateur.');
    }
  };

  const openCreateModal = () => {
    setEditingTeacher(null);
    setFormError(null);
    setForm({
      fullName: '',
      email: '',
      phone: '',
      speciality: '',
      assignedClasses: [],
      assignedSubjects: [],
      customSecretCode: '',
      rotateSecretCode: false,
      rotateDropLink: false,
    });
    setModalOpen(true);
  };

  const openEditModal = (t: SchoolTeacherItem) => {
    setEditingTeacher(t);
    setFormError(null);
    setForm({
      fullName: t.fullName,
      email: t.email || '',
      phone: t.phone || '',
      speciality: t.speciality || '',
      assignedClasses: [...(t.assignedClasses || [])],
      assignedSubjects: [...(t.assignedSubjects || [])],
      customSecretCode: '',
      rotateSecretCode: false,
      rotateDropLink: false,
    });
    setModalOpen(true);
  };

  return (
    <SchoolWorkspaceShell
      sectionTitle="Professeurs & Accès"
      sectionSubtitle="Enregistrez vos professeurs, générez leurs codes secrets individuels et partagez leurs liens directs de dépôt de notes."
      allowDirectoryView={false}
      renderTopRightAction={({ workspace, isBlack }) => {
        const tk = getNfTokens(isBlack);
        const canManage = workspace.myRole === 'director' || workspace.myRole === 'censor';
        if (!canManage) return null;
        return (
          <button
            type="button"
            onClick={openCreateModal}
            className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnPrimary}`}
          >
            <UserPlus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span className="hidden sm:inline">Nouveau professeur</span>
            <span className="sm:hidden">Ajouter</span>
          </button>
        );
      }}
      renderSidebar={({ workspace, isBlack, closeMobileSidebar }) => {
        const tk = getNfTokens(isBlack);
        const teachers = workspace.teachers;
        const classes = workspace.structure.filter((i) => i.kind === 'class');
        const canManage = workspace.myRole === 'director' || workspace.myRole === 'censor';

        const counts = {
          all: teachers.length,
          active: teachers.filter((t) => t.status === 'active').length,
          suspended: teachers.filter((t) => t.status === 'suspended').length,
          linked: teachers.filter((t) => t.isLinkedToAccount).length,
        };

        const filterRows: Array<{ id: 'all' | 'active' | 'suspended' | 'linked'; label: string; count: number }> = [
          { id: 'all', label: 'Tous les professeurs', count: counts.all },
          { id: 'active', label: 'Actifs', count: counts.active },
          { id: 'linked', label: 'Liés à NoteFlow', count: counts.linked },
          { id: 'suspended', label: 'Suspendus', count: counts.suspended },
        ];

        return (
          <div className="flex flex-col h-full min-h-0">
            <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
              {/* Filtres de statut */}
              <div className="space-y-1">
                <div className={`px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                  Statut d’accès
                </div>
                {filterRows.map((row) => {
                  const active = statusFilter === row.id;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => {
                        setStatusFilter(row.id);
                        closeMobileSidebar();
                      }}
                      className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                        active
                          ? isBlack
                            ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                            : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                          : isBlack
                          ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                          : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                      }`}
                    >
                      <span className="truncate">{row.label}</span>
                      <span
                        className={`text-[10.5px] font-bold px-1.5 py-0.2 rounded border tabular-nums ${
                          active
                            ? isBlack
                              ? 'bg-blue-950 border-blue-500/60 text-blue-200'
                              : 'bg-white border-blue-300 text-[#0051c3]'
                            : isBlack
                            ? 'bg-[#080a0f] border-[#2c3342] text-slate-300'
                            : 'bg-slate-100 border-slate-300 text-slate-700'
                        }`}
                      >
                        {row.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Filtre par classe */}
              <div className={`pt-3 border-t space-y-1 ${tk.border}`}>
                <div className={`px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                  Filtrer par classe
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setClassFilter('all');
                    closeMobileSidebar();
                  }}
                  className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between cursor-pointer ${
                    classFilter === 'all'
                      ? isBlack
                        ? 'bg-white text-black border-white font-bold'
                        : 'bg-[#0a0c10] text-white border-black font-bold'
                      : tk.btnSecondary
                  }`}
                >
                  <span>Toutes les classes</span>
                </button>
                {classes.map((cls) => {
                  const active = classFilter === cls.name;
                  const count = teachers.filter((t) => t.assignedClasses.includes(cls.name)).length;
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => {
                        setClassFilter(cls.name);
                        closeMobileSidebar();
                      }}
                      className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                        active
                          ? isBlack
                            ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                            : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                          : isBlack
                          ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                          : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                      }`}
                    >
                      <span className="truncate">{cls.name}</span>
                      <span className="text-[10.5px] font-bold tabular-nums opacity-80">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {canManage && (
              <div className={`p-2.5 border-t shrink-0 ${tk.border} ${isBlack ? 'bg-[#06070a]' : 'bg-slate-50'}`}>
                <button
                  type="button"
                  onClick={() => {
                    openCreateModal();
                    closeMobileSidebar();
                  }}
                  className={`w-full h-9 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 ${tk.btnPrimary}`}
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Ajouter un professeur</span>
                </button>
              </div>
            )}
          </div>
        );
      }}
    >
      {(shell) => (
        <SchoolTeachersBody
          shell={shell}
          statusFilter={statusFilter}
          classFilter={classFilter}
          search={search}
          setSearch={setSearch}
          toast={toast}
          showToast={showToast}
          copiedKey={copiedKey}
          copyText={copyText}
          issuedCard={issuedCard}
          setIssuedCard={setIssuedCard}
          modalOpen={modalOpen}
          setModalOpen={setModalOpen}
          editingTeacher={editingTeacher}
          saving={saving}
          setSaving={setSaving}
          formError={formError}
          setFormError={setFormError}
          form={form}
          setForm={setForm}
          openCreateModal={openCreateModal}
          openEditModal={openEditModal}
          codeModalTeacher={codeModalTeacher}
          setCodeModalTeacher={setCodeModalTeacher}
          customRotateCode={customRotateCode}
          setCustomRotateCode={setCustomRotateCode}
          rotatingCode={rotatingCode}
          setRotatingCode={setRotatingCode}
        />
      )}
    </SchoolWorkspaceShell>
  );
};

interface TeachersBodyProps {
  shell: SchoolShellRenderProps;
  statusFilter: 'all' | 'active' | 'suspended' | 'linked';
  classFilter: string;
  search: string;
  setSearch: (v: string) => void;
  toast: { kind: 'success' | 'error'; text: string } | null;
  showToast: (k: 'success' | 'error', t: string) => void;
  copiedKey: string | null;
  copyText: (k: string, val: string, label: string) => Promise<void>;
  issuedCard: IssuedCredentialCard | null;
  setIssuedCard: React.Dispatch<React.SetStateAction<IssuedCredentialCard | null>>;
  modalOpen: boolean;
  setModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  editingTeacher: SchoolTeacherItem | null;
  saving: boolean;
  setSaving: React.Dispatch<React.SetStateAction<boolean>>;
  formError: string | null;
  setFormError: React.Dispatch<React.SetStateAction<string | null>>;
  form: {
    fullName: string;
    email: string;
    phone: string;
    speciality: string;
    assignedClasses: string[];
    assignedSubjects: string[];
    customSecretCode: string;
    rotateSecretCode: boolean;
    rotateDropLink: boolean;
  };
  setForm: React.Dispatch<React.SetStateAction<TeachersBodyProps['form']>>;
  openCreateModal: () => void;
  openEditModal: (t: SchoolTeacherItem) => void;
  codeModalTeacher: SchoolTeacherItem | null;
  setCodeModalTeacher: React.Dispatch<React.SetStateAction<SchoolTeacherItem | null>>;
  customRotateCode: string;
  setCustomRotateCode: React.Dispatch<React.SetStateAction<string>>;
  rotatingCode: boolean;
  setRotatingCode: React.Dispatch<React.SetStateAction<boolean>>;
}

const SchoolTeachersBody: React.FC<TeachersBodyProps> = ({
  shell,
  statusFilter,
  classFilter,
  search,
  setSearch,
  toast,
  showToast,
  copiedKey,
  copyText,
  issuedCard,
  setIssuedCard,
  modalOpen,
  setModalOpen,
  editingTeacher,
  saving,
  setSaving,
  formError,
  setFormError,
  form,
  setForm,
  openCreateModal,
  openEditModal,
  codeModalTeacher,
  setCodeModalTeacher,
  customRotateCode,
  setCustomRotateCode,
  rotatingCode,
  setRotatingCode,
}) => {
  const { workspace, isBlack, refreshWorkspace } = shell;
  const tk = getNfTokens(isBlack);
  const school = workspace.school;
  const canManage = workspace.myRole === 'director' || workspace.myRole === 'censor';

  const schoolClasses = useMemo(
    () => Array.from(new Set(workspace.structure.filter((i) => i.kind === 'class').map((i) => i.name))),
    [workspace.structure]
  );
  const schoolSubjects = useMemo(
    () => Array.from(new Set(workspace.structure.filter((i) => i.kind === 'subject').map((i) => i.name))),
    [workspace.structure]
  );

  const filteredTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.teachers.filter((t) => {
      if (statusFilter === 'active' && t.status !== 'active') return false;
      if (statusFilter === 'suspended' && t.status !== 'suspended') return false;
      if (statusFilter === 'linked' && !t.isLinkedToAccount) return false;
      if (classFilter !== 'all' && !t.assignedClasses.includes(classFilter)) return false;
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        (t.email || '').toLowerCase().includes(q) ||
        (t.speciality || '').toLowerCase().includes(q) ||
        t.assignedClasses.some((c) => c.toLowerCase().includes(q)) ||
        t.assignedSubjects.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [workspace.teachers, statusFilter, classFilter, search]);

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) {
      setFormError('Veuillez saisir le nom complet du professeur.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (!editingTeacher) {
        const res = await createSchoolTeacher(school.id, {
          fullName: form.fullName.trim(),
          email: form.email.trim() || undefined,
          phone: form.phone.trim() || undefined,
          speciality: form.speciality.trim() || undefined,
          assignedClasses: form.assignedClasses,
          assignedSubjects: form.assignedSubjects,
          customSecretCode: form.customSecretCode.trim() || undefined,
        });
        setModalOpen(false);
        await refreshWorkspace();
        setIssuedCard({
          teacherName: res.teacher.fullName,
          schoolName: school.name,
          schoolCode: school.schoolCode,
          secretCode: res.issuedSecretCode,
          dropLinkUrl: res.teacher.dropLinkToken ? buildTeacherDropLinkUrl(res.teacher.dropLinkToken) : '',
        });
        showToast('success', `Professeur « ${res.teacher.fullName} » créé avec son code secret.`);
      } else {
        const res = await updateSchoolTeacher(school.id, editingTeacher.id, {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          speciality: form.speciality.trim(),
          assignedClasses: form.assignedClasses,
          assignedSubjects: form.assignedSubjects,
          customSecretCode: form.customSecretCode.trim() || undefined,
          rotateSecretCode: form.rotateSecretCode || undefined,
          rotateDropLink: form.rotateDropLink || undefined,
        });
        setModalOpen(false);
        await refreshWorkspace();
        if (res.issuedSecretCode) {
          setIssuedCard({
            teacherName: form.fullName.trim(),
            schoolName: school.name,
            schoolCode: school.schoolCode,
            secretCode: res.issuedSecretCode,
            dropLinkUrl: res.dropLinkToken ? buildTeacherDropLinkUrl(res.dropLinkToken) : '',
          });
        }
        showToast('success', `Fiche de ${form.fullName.trim()} mise à jour.`);
      }
    } catch (err: any) {
      setFormError(err?.message || "Erreur lors de l'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSuspend = async (t: SchoolTeacherItem) => {
    if (!canManage) return;
    try {
      const nextStatus = t.status === 'active' ? 'suspended' : 'active';
      await updateSchoolTeacher(school.id, t.id, { status: nextStatus });
      await refreshWorkspace();
      showToast(
        'success',
        nextStatus === 'suspended' ? `Accès suspendu pour ${t.fullName}.` : `Accès réactivé pour ${t.fullName}.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Action impossible.');
    }
  };

  const handleDeleteTeacher = async (t: SchoolTeacherItem) => {
    if (!canManage) return;
    try {
      await deleteSchoolTeacher(school.id, t.id);
      await refreshWorkspace();
      showToast('success', `Professeur ${t.fullName} supprimé.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Suppression impossible.');
    }
  };

  const handleRotateCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeModalTeacher) return;
    setRotatingCode(true);
    try {
      const res = await updateSchoolTeacher(school.id, codeModalTeacher.id, {
        rotateSecretCode: !customRotateCode.trim(),
        customSecretCode: customRotateCode.trim() || undefined,
      });
      const tName = codeModalTeacher.fullName;
      setCodeModalTeacher(null);
      setCustomRotateCode('');
      await refreshWorkspace();
      if (res.issuedSecretCode) {
        setIssuedCard({
          teacherName: tName,
          schoolName: school.name,
          schoolCode: school.schoolCode,
          secretCode: res.issuedSecretCode,
          dropLinkUrl: res.dropLinkToken ? buildTeacherDropLinkUrl(res.dropLinkToken) : '',
        });
      }
      showToast('success', `Nouveau code secret généré pour ${tName}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Impossible de renouveler le code.');
    } finally {
      setRotatingCode(false);
    }
  };

  const toggleSelection = (list: string[], item: string): string[] =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {toast && (
        <div
          className={`shrink-0 px-4 sm:px-6 py-2 border-b text-xs font-bold flex items-center gap-2 ${
            toast.kind === 'success'
              ? isBlack
                ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                : 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : isBlack
              ? 'bg-red-950/70 border-red-800 text-red-300'
              : 'bg-red-50 border-red-300 text-red-800'
          }`}
        >
          {toast.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Sous-en-tête recherche + stats */}
      <div className={`shrink-0 border-b px-3 sm:px-7 py-3 ${tk.subheader}`}>
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className={`text-base sm:text-lg font-extrabold tracking-tight ${tk.heading}`}>
              Corps professoral & Liens de dépôt
            </h2>
            <p className={`text-xs mt-0.5 ${tk.muted}`}>
              Chaque professeur reçoit son code secret individuel et son lien de dépôt sécurisé vers {school.name}.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative flex-1 sm:w-64">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${tk.muted}`} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nom, matière, classe, email..."
                className={`w-full h-8 pl-8 pr-7 rounded-lg text-xs font-medium ${tk.input}`}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer ${tk.muted}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Corps principal */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-7 py-5 pb-20 md:pb-8">
        <div className="max-w-6xl mx-auto space-y-5">
          {/* Carte de remise unique d'identifiants (Code secret + Lien de dépôt) */}
          {issuedCard && (
            <div
              className={`rounded-2xl border-2 p-5 space-y-4 ${
                isBlack
                  ? 'bg-[#0a1628] border-[#3b82f6] text-white'
                  : 'bg-[#eff6ff] border-[#0051c3] text-slate-950 shadow-sm'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#0051c3] text-white flex items-center justify-center shrink-0">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold">
                      Identifiants de dépôt générés pour {issuedCard.teacherName}
                    </div>
                    <p className={`text-xs mt-0.5 ${isBlack ? 'text-blue-200' : 'text-blue-900'}`}>
                      Pour la sécurité de l’établissement, ce code secret en clair n’est affiché qu’une seule fois. Copiez-le et transmettez-le au professeur.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIssuedCard(null)}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${tk.btnSecondary}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-3">
                <div className={`p-3.5 rounded-xl border ${tk.card}`}>
                  <div className={`text-[10.5px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                    Code secret individuel
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-base font-black tracking-widest select-text">
                      {issuedCard.secretCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('issued_code', issuedCard.secretCode, 'Code secret')}
                      className={`h-7 px-2.5 rounded-md text-xs inline-flex items-center gap-1 ${tk.btnPrimary}`}
                    >
                      {copiedKey === 'issued_code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>Copier</span>
                    </button>
                  </div>
                </div>

                <div className={`p-3.5 rounded-xl border ${tk.card}`}>
                  <div className={`text-[10.5px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                    Lien sécurisé de dépôt (NoteFlow & Portail web rapide)
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs truncate select-text">{issuedCard.dropLinkUrl}</span>
                    <button
                      type="button"
                      onClick={() => copyText('issued_link', issuedCard.dropLinkUrl, 'Lien de dépôt')}
                      className={`h-7 px-2.5 rounded-md text-xs inline-flex items-center gap-1 shrink-0 ${tk.btnSecondary}`}
                    >
                      {copiedKey === 'issued_link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                      <span>Copier le lien</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const msg = [
                      `Bonjour ${issuedCard.teacherName},`,
                      `Voici votre accès sécurisé pour transmettre vos notes et moyennes à ${issuedCard.schoolName} (${issuedCard.schoolCode}) sur NoteFlow :`,
                      `• Lien de dépôt : ${issuedCard.dropLinkUrl}`,
                      `• Votre code secret personnel : ${issuedCard.secretCode}`,
                      `Vous pouvez l'ouvrir directement dans votre navigateur ou le coller dans NoteFlow > Mes Envois.`,
                    ].join('\n');
                    copyText('issued_full', msg, 'Message complet (WhatsApp/SMS)');
                  }}
                  className={`h-8 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Copier le message prêt à envoyer (WhatsApp / SMS)</span>
                </button>
              </div>
            </div>
          )}

          {/* Tableau borduré haute lisibilité des professeurs */}
          {filteredTeachers.length === 0 ? (
            <div className={`rounded-2xl border-2 border-dashed p-10 text-center space-y-3 ${tk.card}`}>
              <div
                className={`w-12 h-12 mx-auto rounded-xl border flex items-center justify-center ${
                  isBlack ? 'bg-[#161b26] border-[#3a4458] text-blue-400' : 'bg-slate-100 border-slate-300 text-slate-800'
                }`}
              >
                <Users className="w-6 h-6" />
              </div>
              <h3 className={`text-sm font-extrabold ${tk.heading}`}>
                {workspace.teachers.length === 0
                  ? 'Aucun professeur enregistré dans cet établissement'
                  : 'Aucun professeur ne correspond à vos filtres'}
              </h3>
              <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>
                Ajoutez vos enseignants afin que chacun dispose d’un lien personnel et d’un code secret pour transmettre ses notes en PDF, Word et Excel.
              </p>
              {canManage && workspace.teachers.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Ajouter mon premier professeur</span>
                </button>
              )}
            </div>
          ) : (
            <div className={`rounded-2xl border overflow-hidden shadow-xs ${tk.card}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[780px]">
                  <thead>
                    <tr className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.tableHead}`}>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Professeur</th>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Classes & Matières</th>
                      <th className={`px-4 py-3 border-r ${tk.border}`}>Accès & Statut</th>
                      <th className="px-4 py-3 text-right">Actions & Lien</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y text-xs ${tk.divide}`}>
                    {filteredTeachers.map((t) => {
                      const dropUrl = t.dropLinkToken ? buildTeacherDropLinkUrl(t.dropLinkToken) : '';
                      const isSuspended = t.status === 'suspended';

                      return (
                        <tr key={t.id} className={tk.tableRowHover}>
                          <td className={`px-4 py-3.5 border-r align-top ${tk.border}`}>
                            <div className="flex items-start gap-2.5">
                              <div
                                className={`w-8 h-8 rounded-lg border flex items-center justify-center font-black text-xs shrink-0 ${
                                  isSuspended
                                    ? isBlack
                                      ? 'bg-red-950/60 border-red-800 text-red-300'
                                      : 'bg-red-50 border-red-300 text-red-700'
                                    : isBlack
                                    ? 'bg-[#171c26] border-[#3a4458] text-white'
                                    : 'bg-[#0a0c10] border-black text-white'
                                }`}
                              >
                                {t.fullName.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className={`font-extrabold truncate ${tk.heading}`}>{t.fullName}</div>
                                {t.speciality && <div className={`text-[11px] font-semibold ${tk.muted}`}>{t.speciality}</div>}
                                {(t.email || t.phone) && (
                                  <div className={`text-[11px] mt-0.5 ${tk.subtle} truncate`}>
                                    {[t.email, t.phone].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className={`px-4 py-3.5 border-r align-top ${tk.border}`}>
                            <div className="space-y-1.5">
                              <div className="flex items-center flex-wrap gap-1">
                                {t.assignedClasses.length > 0 ? (
                                  t.assignedClasses.map((cls) => (
                                    <span
                                      key={cls}
                                      className={`px-2 py-0.5 rounded border text-[10.5px] font-bold ${
                                        isBlack
                                          ? 'bg-[#0a0c11] border-[#343e52] text-slate-200'
                                          : 'bg-slate-100 border-slate-300 text-slate-800'
                                      }`}
                                    >
                                      {cls}
                                    </span>
                                  ))
                                ) : (
                                  <span className={`text-[11px] ${tk.subtle}`}>Toutes classes</span>
                                )}
                              </div>
                              {t.assignedSubjects.length > 0 && (
                                <div className={`text-[11px] font-medium ${tk.muted}`}>
                                  Matières : {t.assignedSubjects.join(', ')}
                                </div>
                              )}
                            </div>
                          </td>

                          <td className={`px-4 py-3.5 border-r align-top ${tk.border}`}>
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold ${
                                    isSuspended
                                      ? isBlack
                                        ? 'bg-red-950/60 border-red-700 text-red-300'
                                        : 'bg-red-50 border-red-300 text-red-700'
                                      : isBlack
                                      ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
                                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                  }`}
                                >
                                  {isSuspended ? 'Suspendu' : 'Actif'}
                                </span>
                                {t.isLinkedToAccount && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-bold ${
                                      isBlack
                                        ? 'bg-blue-950/60 border-blue-600/60 text-blue-300'
                                        : 'bg-blue-50 border-blue-300 text-blue-800'
                                    }`}
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    NoteFlow lié
                                  </span>
                                )}
                              </div>
                              <div className={`text-[11px] font-mono ${tk.muted}`}>
                                Code : <strong>{t.secretCodeHint || '••••'}</strong>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              {dropUrl && (
                                <button
                                  type="button"
                                  onClick={() => copyText(`link_${t.id}`, dropUrl, `Lien de ${t.fullName}`)}
                                  className={`h-7 px-2.5 rounded-lg text-[11px] inline-flex items-center gap-1 whitespace-nowrap ${tk.btnPrimary}`}
                                  title="Copier le lien de dépôt"
                                >
                                  {copiedKey === `link_${t.id}` ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Link2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>Lien</span>
                                </button>
                              )}

                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCodeModalTeacher(t);
                                      setCustomRotateCode('');
                                    }}
                                    className={`h-7 px-2.5 rounded-lg text-[11px] inline-flex items-center gap-1 whitespace-nowrap ${tk.btnSecondary}`}
                                    title="Renouveler ou personnaliser le code secret"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                    <span>Code</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openEditModal(t)}
                                    className={`h-7 w-7 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
                                    title="Modifier"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleSuspend(t)}
                                    className={`h-7 w-7 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
                                    title={isSuspended ? 'Réactiver' : 'Suspendre'}
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTeacher(t)}
                                    className={`h-7 w-7 rounded-lg flex items-center justify-center ${tk.btnDanger}`}
                                    title="Supprimer"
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
            </div>
          )}
        </div>
      </div>

      {/* MODALE CRÉATION / ÉDITION PROFESSEUR */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100045] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
            onClick={() => !saving && setModalOpen(false)}
          >
            <div
              className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-full max-w-2xl max-h-[92vh] rounded-2xl overflow-hidden flex flex-col ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-5 py-4 flex items-center justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                      isBlack ? 'bg-[#171c26] border-[#3a4458] text-blue-400' : 'bg-[#0a0c10] border-black text-white'
                    }`}
                  >
                    <UserPlus className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className={`text-sm font-extrabold truncate ${tk.heading}`}>
                      {editingTeacher ? `Modifier — ${editingTeacher.fullName}` : 'Nouveau professeur'}
                    </h3>
                    <p className={`text-[11px] truncate ${tk.muted}`}>
                      Attribuez ses classes, matières et son code secret individuel.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !saving && setModalOpen(false)}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center ${tk.btnSecondary}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveTeacher} className="flex-1 overflow-y-auto p-5 space-y-4">
                {formError && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      isBlack ? 'bg-[#2a1215] border-[#7f1d1d] text-[#fda4af]' : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${tk.text}`}>
                      Nom complet <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={form.fullName}
                      onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                      placeholder="Ex : M. Konan Yves"
                      className={`w-full h-9 px-3 rounded-lg text-xs font-semibold ${tk.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Spécialité / Discipline</label>
                    <input
                      type="text"
                      value={form.speciality}
                      onChange={(e) => setForm((p) => ({ ...p, speciality: e.target.value }))}
                      placeholder="Ex : Mathématiques"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Email</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="professeur@ecole.edu"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${tk.text}`}>Téléphone / WhatsApp</label>
                    <input
                      type="text"
                      value={form.phone}
                      onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="+225 07..."
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  </div>
                </div>

                {/* Classes assignées */}
                <div className={`p-3.5 rounded-xl border space-y-2 ${tk.cardMuted}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                      Classes assignées ({form.assignedClasses.length})
                    </span>
                    {form.assignedClasses.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, assignedClasses: [] }))}
                        className="text-[11px] font-bold text-[#0051c3] cursor-pointer hover:underline"
                      >
                        Tout décocher
                      </button>
                    )}
                  </div>
                  {schoolClasses.length === 0 ? (
                    <p className={`text-xs ${tk.subtle}`}>
                      Créez d’abord vos classes dans l’onglet École (sinon le professeur pourra choisir librement).
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {schoolClasses.map((cls) => {
                        const selected = form.assignedClasses.includes(cls);
                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() =>
                              setForm((p) => ({ ...p, assignedClasses: toggleSelection(p.assignedClasses, cls) }))
                            }
                            className={`h-7 px-2.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
                              selected
                                ? isBlack
                                  ? 'bg-white text-black border-white'
                                  : 'bg-[#0a0c10] text-white border-black'
                                : tk.btnSecondary
                            }`}
                          >
                            {cls}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Matières assignées */}
                <div className={`p-3.5 rounded-xl border space-y-2 ${tk.cardMuted}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                      Matières enseignées ({form.assignedSubjects.length})
                    </span>
                    {form.assignedSubjects.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, assignedSubjects: [] }))}
                        className="text-[11px] font-bold text-[#0051c3] cursor-pointer hover:underline"
                      >
                        Tout décocher
                      </button>
                    )}
                  </div>
                  {schoolSubjects.length === 0 ? (
                    <p className={`text-xs ${tk.subtle}`}>Aucune matière configurée pour le moment.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {schoolSubjects.map((subj) => {
                        const selected = form.assignedSubjects.includes(subj);
                        return (
                          <button
                            key={subj}
                            type="button"
                            onClick={() =>
                              setForm((p) => ({ ...p, assignedSubjects: toggleSelection(p.assignedSubjects, subj) }))
                            }
                            className={`h-7 px-2.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
                              selected
                                ? isBlack
                                  ? 'bg-white text-black border-white'
                                  : 'bg-[#0a0c10] text-white border-black'
                                : tk.btnSecondary
                            }`}
                          >
                            {subj}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Code secret personnalisé optionnel */}
                <div className={`p-3.5 rounded-xl border space-y-2 ${tk.cardMuted}`}>
                  <label className={`block text-xs font-bold ${tk.text}`}>
                    Code secret personnalisé (optionnel)
                  </label>
                  <input
                    type="text"
                    value={form.customSecretCode}
                    onChange={(e) => setForm((p) => ({ ...p, customSecretCode: e.target.value.toUpperCase() }))}
                    placeholder={
                      editingTeacher
                        ? 'Laisser vide pour conserver le code actuel'
                        : 'Laisser vide pour génération automatique sécurisée (ex : PROF-7K4M)'
                    }
                    className={`w-full h-9 px-3 rounded-lg text-xs font-mono font-bold tracking-wider ${tk.input}`}
                  />
                  {editingTeacher && (
                    <div className="flex flex-wrap gap-4 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.rotateSecretCode}
                          onChange={(e) => setForm((p) => ({ ...p, rotateSecretCode: e.target.checked }))}
                          className="accent-[#0051c3]"
                        />
                        <span>Générer un nouveau code secret</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.rotateDropLink}
                          onChange={(e) => setForm((p) => ({ ...p, rotateDropLink: e.target.checked }))}
                          className="accent-[#0051c3]"
                        />
                        <span>Révoquer et régénérer le lien de dépôt</span>
                      </label>
                    </div>
                  )}
                </div>

                <div className={`pt-4 border-t ${tk.border} flex items-center justify-end gap-2`}>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setModalOpen(false)}
                    className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={saving || !form.fullName.trim()}
                    className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                    <span>{editingTeacher ? 'Enregistrer' : 'Créer & générer le code'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODALE ROTATION RAPIDE DU CODE SECRET */}
      {codeModalTeacher &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100045] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
            onClick={() => !rotatingCode && setCodeModalTeacher(null)}
          >
            <div
              className={`nf-school-shell ${isBlack ? 'nf-dark' : ''} w-full max-w-md rounded-2xl overflow-hidden ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-5 py-3.5 flex items-center justify-between ${tk.modalHeader}`}>
                <div className="flex items-center gap-2 font-extrabold text-sm">
                  <KeyRound className="w-4 h-4 text-[#0051c3]" />
                  <span>Renouveler le code secret</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCodeModalTeacher(null)}
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center ${tk.btnSecondary}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <form onSubmit={handleRotateCodeSubmit} className="p-5 space-y-4">
                <p className={`text-xs leading-relaxed ${tk.muted}`}>
                  L’ancien code de <strong className={tk.heading}>{codeModalTeacher.fullName}</strong> sera immédiatement révoqué. Laissez le champ vide pour générer un code aléatoire sécurisé.
                </p>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${tk.text}`}>
                    Nouveau code personnalisé (optionnel)
                  </label>
                  <input
                    type="text"
                    value={customRotateCode}
                    onChange={(e) => setCustomRotateCode(e.target.value.toUpperCase())}
                    placeholder="Ex : MATH-2026 (ou vide = auto)"
                    className={`w-full h-9 px-3 rounded-lg text-xs font-mono font-bold tracking-wider ${tk.input}`}
                  />
                </div>
                <div className={`pt-3 border-t ${tk.border} flex items-center justify-end gap-2`}>
                  <button
                    type="button"
                    onClick={() => setCodeModalTeacher(null)}
                    className={`h-8 px-3.5 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={rotatingCode}
                    className={`h-8 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    {rotatingCode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    <span>Générer le nouveau code</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
