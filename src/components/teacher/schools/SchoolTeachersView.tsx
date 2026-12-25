/**
 * StudyCloud — NoteFlow École : Professeurs & Affectations précises (Style MaintPro)
 * - Compte StudyCloud obligatoire (Nom complet StudyCloud + Email StudyCloud vérifiés en base avant création/édition)
 * - Menu 3 traits (≡) par professeur (Modifier, Nouveau code secret, Suspendre/Réactiver, Supprimer)
 * - Confirmation « OK, supprimer » obligatoire avant toute suppression
 * - Sélection multiple (« Tout cocher » + « Supprimer la sélection »)
 */

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  buildTeacherDropLinkUrl,
  bulkDeleteSchoolTeachers,
  createSchoolTeacher,
  deleteSchoolTeacher,
  updateSchoolTeacher,
  verifyStudyCloudTeacherAccount,
  type SchoolTeacherItem,
  type SchoolWorkspaceResponse,
  type TeacherAssignmentItem,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
import { NoteFlowConfirmModal, NoteFlowRowActionMenu } from './NoteFlowActionComponents';
import { getNfTokens, useNoteFlowSchoolTheme } from './noteflowSchoolTheme';

interface SchoolTeachersViewProps {
  workspace: SchoolWorkspaceResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenCreateSchool: () => void;
  onOpenMobileMenu: () => void;
}

export const SchoolTeachersView: React.FC<SchoolTeachersViewProps> = ({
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
  const canEdit = myRole === 'director' || myRole === 'censor';
  const structure = workspace?.structure || [];
  const teachers = workspace?.teachers || [];

  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Sélection multiple + confirmation suppression
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Modale ajout / édition professeur
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<SchoolTeacherItem | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [speciality, setSpeciality] = useState('');
  const [customSecretCode, setCustomSecretCode] = useState('');
  const [assignments, setAssignments] = useState<TeacherAssignmentItem[]>([]);

  // Vérification en direct du compte StudyCloud
  const [verifyingAccount, setVerifyingAccount] = useState(false);
  const [verifyStatus, setVerifyStatus] = useState<{
    ok: boolean;
    message: string;
    studyCloudName?: string;
  } | null>(null);

  // Sélecteur en cascade pour ajouter une affectation dans la modale
  const [pickLevelId, setPickLevelId] = useState<string>('');
  const [pickClassIds, setPickClassIds] = useState<string[]>([]);
  const [pickSubjectName, setPickSubjectName] = useState<string>('');

  // Fenêtre d'affichage unique du code secret fraîchement généré
  const [issuedCredentials, setIssuedCredentials] = useState<{
    teacherName: string;
    secretCode: string;
    dropUrl: string;
  } | null>(null);

  const levels = useMemo(() => structure.filter((i) => i.kind === 'level'), [structure]);
  const allClasses = useMemo(() => structure.filter((i) => i.kind === 'class'), [structure]);
  const allSubjects = useMemo(() => structure.filter((i) => i.kind === 'subject'), [structure]);

  const classesForPickedLevel = useMemo(() => {
    if (!pickLevelId) return allClasses;
    return allClasses.filter((c) => c.parent_id === pickLevelId);
  }, [allClasses, pickLevelId]);

  const subjectsForPickedLevel = useMemo(() => {
    const specific = pickLevelId ? allSubjects.filter((s) => s.parent_id === pickLevelId) : [];
    const global = allSubjects.filter((s) => !s.parent_id);
    const merged = [...specific, ...global];
    const seen = new Set<string>();
    return merged.filter((s) => {
      const k = s.name.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [allSubjects, pickLevelId]);

  const filteredTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter((t) => {
      const inBasic =
        t.fullName.toLowerCase().includes(q) ||
        t.speciality.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q);
      const inAssign = (t.assignments || []).some(
        (a) =>
          a.className.toLowerCase().includes(q) ||
          a.subjectName.toLowerCase().includes(q) ||
          a.levelName.toLowerCase().includes(q)
      );
      const inLegacy =
        t.assignedClasses.some((c) => c.toLowerCase().includes(q)) ||
        t.assignedSubjects.some((s) => s.toLowerCase().includes(q));
      return inBasic || inAssign || inLegacy;
    });
  }, [teachers, search]);

  const visibleTeacherIds = filteredTeachers.map((t) => t.id);
  const allVisibleSelected =
    visibleTeacherIds.length > 0 && visibleTeacherIds.every((id) => selectedTeacherIds.includes(id));

  const openCreateModal = () => {
    setEditingTeacher(null);
    setFullName('');
    setEmail('');
    setPhone('');
    setSpeciality('');
    setCustomSecretCode('');
    setAssignments([]);
    setPickLevelId(levels[0]?.id || '');
    setPickClassIds([]);
    setPickSubjectName('');
    setVerifyStatus(null);
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (t: SchoolTeacherItem) => {
    setEditingTeacher(t);
    setFullName(t.fullName);
    setEmail(t.email || '');
    setPhone(t.phone || '');
    setSpeciality(t.speciality || '');
    setCustomSecretCode('');
    if (t.assignments && t.assignments.length > 0) {
      setAssignments(t.assignments);
    } else if (t.assignedClasses.length > 0 && t.assignedSubjects.length > 0) {
      const converted: TeacherAssignmentItem[] = [];
      for (const cName of t.assignedClasses) {
        const clsObj = allClasses.find((c) => c.name.toLowerCase() === cName.toLowerCase());
        const lvlObj = clsObj?.parent_id ? levels.find((l) => l.id === clsObj.parent_id) : null;
        for (const sName of t.assignedSubjects) {
          converted.push({
            levelName: lvlObj?.name || '',
            classId: clsObj?.id,
            className: cName,
            subjectName: sName,
          });
        }
      }
      setAssignments(converted);
    } else {
      setAssignments([]);
    }
    setPickLevelId(levels[0]?.id || '');
    setPickClassIds([]);
    setPickSubjectName('');
    setVerifyStatus(
      t.isLinkedToAccount && t.email
        ? { ok: true, message: 'Compte StudyCloud déjà vérifié et relié.', studyCloudName: t.fullName }
        : null
    );
    setError(null);
    setModalOpen(true);
  };

  const handleVerifyStudyCloud = async () => {
    if (!school) return;
    if (!email.trim() || !email.includes('@')) {
      setVerifyStatus({ ok: false, message: 'Saisissez une adresse email StudyCloud valide.' });
      return;
    }
    setVerifyingAccount(true);
    setVerifyStatus(null);
    setError(null);
    try {
      const res = await verifyStudyCloudTeacherAccount(school.id, {
        email: email.trim(),
        fullName: fullName.trim(),
      });
      if (res.verified) {
        if (res.studyCloudName && !fullName.trim()) {
          setFullName(res.studyCloudName);
        }
        setVerifyStatus({
          ok: true,
          message: `Compte StudyCloud vérifié (${res.studyCloudName || res.studyCloudEmail}).`,
          studyCloudName: res.studyCloudName,
        });
      } else {
        setVerifyStatus({
          ok: false,
          message: `Compte trouvé, mais le nom StudyCloud exact est « ${res.studyCloudName} ». Corrigez le nom pour qu'il soit identique.`,
          studyCloudName: res.studyCloudName,
        });
      }
    } catch (err: any) {
      setVerifyStatus({
        ok: false,
        message:
          err?.message ||
          "Aucun compte StudyCloud trouvé avec cet email. Le professeur doit créer son compte StudyCloud d'abord.",
      });
    } finally {
      setVerifyingAccount(false);
    }
  };

  const handleAddPickedAssignments = () => {
    const subj = pickSubjectName.trim();
    if (!subj || pickClassIds.length === 0) return;
    const lvl = levels.find((l) => l.id === pickLevelId);

    setAssignments((prev) => {
      const next = [...prev];
      for (const cid of pickClassIds) {
        const cls = allClasses.find((c) => c.id === cid);
        if (!cls) continue;
        const levelName =
          lvl?.name ||
          (cls.parent_id ? levels.find((l) => l.id === cls.parent_id)?.name || '' : '');
        const exists = next.some(
          (a) =>
            a.className.toLowerCase() === cls.name.toLowerCase() &&
            a.subjectName.toLowerCase() === subj.toLowerCase()
        );
        if (!exists) {
          next.push({
            levelName,
            classId: cls.id,
            className: cls.name,
            subjectName: subj,
          });
        }
      }
      return next;
    });
    setPickClassIds([]);
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!school || fullName.trim().length < 2) {
      setError('Saisissez le nom complet StudyCloud du professeur.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError("L'adresse email du compte StudyCloud du professeur est obligatoire.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const assignedClasses = Array.from(new Set(assignments.map((a) => a.className).filter(Boolean)));
      const assignedSubjects = Array.from(new Set(assignments.map((a) => a.subjectName).filter(Boolean)));

      if (editingTeacher) {
        const res = await updateSchoolTeacher(school.id, editingTeacher.id, {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim(),
          speciality: speciality.trim(),
          assignments,
          assignedClasses,
          assignedSubjects,
          ...(customSecretCode.trim() ? { customSecretCode: customSecretCode.trim() } : {}),
        });
        setModalOpen(false);
        if (res.issuedSecretCode) {
          setIssuedCredentials({
            teacherName: fullName.trim(),
            secretCode: res.issuedSecretCode,
            dropUrl: buildTeacherDropLinkUrl(res.dropLinkToken),
          });
        }
      } else {
        const res = await createSchoolTeacher(school.id, {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim(),
          speciality: speciality.trim(),
          assignments,
          assignedClasses,
          assignedSubjects,
          ...(customSecretCode.trim() ? { customSecretCode: customSecretCode.trim() } : {}),
        });
        setModalOpen(false);
        setIssuedCredentials({
          teacherName: res.teacher.fullName,
          secretCode: res.issuedSecretCode,
          dropUrl: res.teacher.dropLinkToken ? buildTeacherDropLinkUrl(res.teacher.dropLinkToken) : '',
        });
      }
      onRefresh();
    } catch (err: any) {
      setError(err?.message || "Impossible d'enregistrer le professeur.");
    } finally {
      setBusy(false);
    }
  };

  const handleRotateCode = async (t: SchoolTeacherItem) => {
    if (!school) return;
    setBusy(true);
    try {
      const res = await updateSchoolTeacher(school.id, t.id, { rotateSecretCode: true });
      if (res.issuedSecretCode) {
        setIssuedCredentials({
          teacherName: t.fullName,
          secretCode: res.issuedSecretCode,
          dropUrl: buildTeacherDropLinkUrl(res.dropLinkToken),
        });
      }
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Erreur lors du renouvellement du code.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (t: SchoolTeacherItem) => {
    if (!school) return;
    setBusy(true);
    try {
      await updateSchoolTeacher(school.id, t.id, {
        status: t.status === 'active' ? 'suspended' : 'active',
      });
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const askDeleteTeacher = (t: SchoolTeacherItem) => {
    if (!school) return;
    setConfirmDelete({
      title: `Supprimer ${t.fullName} ?`,
      message: `Voulez-vous vraiment retirer « ${t.fullName} » et désactiver son lien de dépôt ? Confirmez avec OK.`,
      confirmLabel: 'OK, supprimer',
      onConfirm: async () => {
        setBusy(true);
        try {
          await deleteSchoolTeacher(school.id, t.id);
          setSelectedTeacherIds((prev) => prev.filter((id) => id !== t.id));
          setConfirmDelete(null);
          onRefresh();
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const askBulkDeleteTeachers = () => {
    if (!school || selectedTeacherIds.length === 0) return;
    const count = selectedTeacherIds.length;
    setConfirmDelete({
      title: `Supprimer ${count} professeur(s) ?`,
      message: `Vous êtes sur le point de supprimer ${count} professeur(s) sélectionné(s) et de révoquer leurs liens d'accès.`,
      confirmLabel: `OK, supprimer (${count})`,
      onConfirm: async () => {
        setBusy(true);
        try {
          await bulkDeleteSchoolTeachers(school.id, selectedTeacherIds);
          setSelectedTeacherIds([]);
          setConfirmDelete(null);
          onRefresh();
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
    } catch {}
  };

  const buildShareText = (teacherName: string, dropUrl: string, secretCode?: string) => {
    const lines = [
      `Bonjour ${teacherName},`,
      `Connectez-vous à votre compte StudyCloud puis ouvrez votre lien personnel pour envoyer vos moyennes à ${school?.name || 'notre établissement'} :`,
      dropUrl,
    ];
    if (secretCode) lines.push(`Votre identifiant secret personnel : ${secretCode}`);
    return lines.join('\n');
  };

  if (!school) {
    return (
      <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
        <NoteFlowSectionHeader title="Professeurs & Accès" onOpenMobileMenu={onOpenMobileMenu} />
        <div className="flex-1 flex items-center justify-center p-6">
          {loading ? (
            <Loader2 className="w-6 h-6 animate-spin text-[#0051c3]" />
          ) : (
            <div className={`max-w-md w-full rounded-xl border p-6 text-center space-y-3 ${tk.card}`}>
              <Users className="w-8 h-8 mx-auto text-[#0051c3]" />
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
        title="Professeurs & Affectations"
        schoolName={school.name}
        academicYear={school.activeAcademicYear}
        onOpenMobileMenu={onOpenMobileMenu}
        actions={
          canEdit ? (
            <button
              type="button"
              onClick={openCreateModal}
              className={`h-8 px-3.5 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter un professeur</span>
            </button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 pb-20 md:pb-6 space-y-4">
        {/* Barre de recherche & actions groupées */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-md">
            <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${tk.subtle}`} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un professeur, email StudyCloud, classe ou matière..."
              className={`w-full h-9 pl-9 pr-3 rounded-lg text-xs ${tk.input}`}
            />
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {canEdit && selectedTeacherIds.length > 0 && (
              <button
                type="button"
                onClick={askBulkDeleteTeachers}
                className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnDanger}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Supprimer la sélection ({selectedTeacherIds.length})</span>
              </button>
            )}
            <div className={`text-xs font-semibold tabular-nums ${tk.muted}`}>
              {teachers.filter((t) => t.status === 'active').length} actif(s) ·{' '}
              {teachers.filter((t) => t.isLinkedToAccount).length} relié(s) StudyCloud
            </div>
          </div>
        </div>

        {/* Liste des professeurs */}
        {filteredTeachers.length === 0 ? (
          <div className={`rounded-xl border p-10 text-center space-y-3 ${tk.card}`}>
            <Users className={`w-8 h-8 mx-auto ${tk.subtle}`} />
            <h3 className={`text-sm font-bold ${tk.heading}`}>
              {teachers.length === 0 ? 'Aucun professeur enregistré' : 'Aucun résultat pour cette recherche'}
            </h3>
            <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>
              Ajoutez vos enseignants avec leur nom et email StudyCloud exacts, affectez-leur leurs classes et matières, puis partagez leur lien sécurisé.
            </p>
            {canEdit && teachers.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter mon premier professeur</span>
              </button>
            )}
          </div>
        ) : (
          <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className={`text-[11px] font-bold uppercase tracking-wide ${tk.tableHead}`}>
                    {canEdit && (
                      <th className="py-3 pl-4 pr-2 w-9">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={() =>
                            setSelectedTeacherIds(allVisibleSelected ? [] : visibleTeacherIds)
                          }
                          title="Tout cocher"
                          className="accent-[#0051c3] w-3.5 h-3.5 cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="py-3 px-4">Professeur & Compte StudyCloud</th>
                    <th className="py-3 px-4">Affectations (Classe · Matière)</th>
                    <th className="py-3 px-4">Accès & Lien</th>
                    <th className="py-3 px-4 text-right">Menu</th>
                  </tr>
                </thead>
                <tbody className={`divide-y text-xs ${tk.divide}`}>
                  {filteredTeachers.map((t) => {
                    const dropUrl = t.dropLinkToken ? buildTeacherDropLinkUrl(t.dropLinkToken) : '';
                    const structuredAssigns = t.assignments || [];
                    const checked = selectedTeacherIds.includes(t.id);
                    return (
                      <tr key={t.id} className={tk.tableRowHover}>
                        {canEdit && (
                          <td className="py-3 pl-4 pr-2 align-top">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedTeacherIds((prev) =>
                                  prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                                )
                              }
                              className="accent-[#0051c3] w-3.5 h-3.5 mt-1 cursor-pointer"
                            />
                          </td>
                        )}
                        <td className="py-3 px-4 align-top">
                          <div className="flex items-start gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 border ${
                                t.status === 'active'
                                  ? isBlack
                                    ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                                    : 'bg-blue-50 text-[#0051c3] border-blue-300'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500 border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {t.fullName.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`font-bold ${tk.heading}`}>{t.fullName}</span>
                                {t.isLinkedToAccount && (
                                  <span
                                    title="Relié à son compte StudyCloud vérifié"
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      isBlack
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-300'
                                    }`}
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    <span>StudyCloud</span>
                                  </span>
                                )}
                              </div>
                              <div className={`text-[11px] mt-0.5 ${tk.muted}`}>
                                {[t.email, t.speciality, t.phone].filter(Boolean).join(' · ') || 'Aucune coordonnée'}
                              </div>
                              {t.status !== 'active' && (
                                <span className="inline-block mt-1 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                                  Accès suspendu
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top">
                          {structuredAssigns.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 max-w-md">
                              {structuredAssigns.map((a, i) => (
                                <span
                                  key={`${a.className}-${a.subjectName}-${i}`}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${tk.cardMuted}`}
                                >
                                  <strong className={tk.heading}>{a.className}</strong>
                                  <span className={tk.subtle}>·</span>
                                  <span>{a.subjectName}</span>
                                </span>
                              ))}
                            </div>
                          ) : t.assignedClasses.length > 0 || t.assignedSubjects.length > 0 ? (
                            <div className={`text-[11px] space-y-0.5 ${tk.muted}`}>
                              {t.assignedClasses.length > 0 && (
                                <div>Classes : {t.assignedClasses.join(', ')}</div>
                              )}
                              {t.assignedSubjects.length > 0 && (
                                <div>Matières : {t.assignedSubjects.join(', ')}</div>
                              )}
                            </div>
                          ) : (
                            <span className={`text-[11px] italic ${tk.subtle}`}>
                              Libre (toutes classes de l&apos;école)
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 align-top">
                          <div className="space-y-1.5">
                            <div className={`text-[11px] font-mono ${tk.muted}`}>
                              Code : <strong className={tk.heading}>{t.secretCodeHint}</strong>
                            </div>
                            {dropUrl && (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => copyText(dropUrl, `link-${t.id}`)}
                                  className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${tk.btnSecondary}`}
                                >
                                  {copiedId === `link-${t.id}` ? (
                                    <Check className="w-3 h-3 text-emerald-500" />
                                  ) : (
                                    <Link2 className="w-3 h-3" />
                                  )}
                                  <span>{copiedId === `link-${t.id}` ? 'Copié' : 'Copier lien'}</span>
                                </button>
                                <a
                                  href={`https://wa.me/?text=${encodeURIComponent(
                                    buildShareText(t.fullName, dropUrl)
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${tk.btnSecondary}`}
                                  title="Partager sur WhatsApp"
                                >
                                  <MessageCircle className="w-3 h-3 text-emerald-600" />
                                  <span>WhatsApp</span>
                                </a>
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top text-right">
                          {canEdit && (
                            <div className="inline-flex justify-end">
                              <NoteFlowRowActionMenu
                                label={`Actions pour ${t.fullName}`}
                                onEdit={() => openEditModal(t)}
                                onDelete={() => askDeleteTeacher(t)}
                                extraItems={[
                                  {
                                    label: 'Nouveau code secret',
                                    icon: <KeyRound className="w-3.5 h-3.5" />,
                                    onClick: () => handleRotateCode(t),
                                  },
                                  {
                                    label: t.status === 'active' ? "Suspendre l'accès" : "Réactiver l'accès",
                                    icon: <ShieldAlert className="w-3.5 h-3.5" />,
                                    onClick: () => handleToggleStatus(t),
                                  },
                                ]}
                              />
                            </div>
                          )}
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

      {/* MODALE AJOUT / MODIFICATION PROFESSEUR + VÉRIFICATION STUDYCLOUD OBLIGATOIRE */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100060] bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
            onClick={() => !busy && setModalOpen(false)}
          >
            <div
              className={`w-full max-w-2xl max-h-[92vh] rounded-xl overflow-hidden flex flex-col ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-5 py-3.5 border-b flex items-center justify-between ${tk.modalHeader}`}>
                <div>
                  <h2 className={`text-sm font-bold ${tk.heading}`}>
                    {editingTeacher ? `Modifier ${editingTeacher.fullName}` : 'Nouveau professeur (Compte StudyCloud requis)'}
                  </h2>
                  <p className={`text-[11px] ${tk.muted}`}>
                    Saisissez le nom exact et l&apos;email StudyCloud du professeur pour sécuriser la liaison avant de générer son lien.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !busy && setModalOpen(false)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveTeacher} className="flex-1 overflow-y-auto p-5 space-y-5">
                {error && (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                      isBlack
                        ? 'bg-rose-950/40 border-rose-700 text-rose-200'
                        : 'bg-rose-50 border-rose-300 text-rose-700'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Bloc Vérification Compte StudyCloud */}
                <div className={`p-4 rounded-xl border space-y-3 ${tk.cardMuted}`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
                      <h3 className={`text-xs font-bold ${tk.heading}`}>
                        Identité StudyCloud obligatoire
                      </h3>
                    </div>
                    <button
                      type="button"
                      disabled={verifyingAccount || !email.trim()}
                      onClick={handleVerifyStudyCloud}
                      className={`h-7 px-3 rounded-md text-[11px] inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                    >
                      {verifyingAccount ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <UserCheck className="w-3 h-3 text-[#0051c3] dark:text-blue-400" />
                      )}
                      <span>Vérifier le compte StudyCloud</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>
                        Email du compte StudyCloud *
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setVerifyStatus(null);
                        }}
                        placeholder="professeur@gmail.com"
                        className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>
                        Nom exact sur StudyCloud *
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          setVerifyStatus(null);
                        }}
                        placeholder="Identique au nom du compte StudyCloud"
                        className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                      />
                    </div>
                  </div>

                  {verifyStatus && (
                    <div
                      className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                        verifyStatus.ok
                          ? isBlack
                            ? 'bg-emerald-950/40 border-emerald-700 text-emerald-200'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : isBlack
                          ? 'bg-amber-950/40 border-amber-700 text-amber-200'
                          : 'bg-amber-50 border-amber-300 text-amber-900'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {verifyStatus.ok ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
                        )}
                        <span>{verifyStatus.message}</span>
                      </span>
                      {!verifyStatus.ok && verifyStatus.studyCloudName && (
                        <button
                          type="button"
                          onClick={() => {
                            setFullName(verifyStatus.studyCloudName || '');
                            setVerifyStatus({
                              ok: true,
                              message: `Nom aligné sur le profil StudyCloud (${verifyStatus.studyCloudName}).`,
                              studyCloudName: verifyStatus.studyCloudName,
                            });
                          }}
                          className={`h-7 px-2.5 rounded-md text-[11px] shrink-0 ${tk.btnPrimary}`}
                        >
                          Appliquer ce nom
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Spécialité principale</label>
                    <input
                      type="text"
                      value={speciality}
                      onChange={(e) => setSpeciality(e.target.value)}
                      placeholder="Ex: Professeur de Mathématiques"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Téléphone / WhatsApp</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+225 07..."
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  </div>
                </div>

                {/* Constructeur d'affectations Niveau -> Classe(s) -> Matière */}
                <div className={`p-4 rounded-xl border space-y-3.5 ${tk.cardMuted}`}>
                  <div>
                    <h3 className={`text-xs font-bold ${tk.heading}`}>
                      Affectations exactes (Niveau → Classe(s) → Matière)
                    </h3>
                    <p className={`text-[11px] ${tk.muted}`}>
                      Lors de l&apos;envoi de ses moyennes, ce professeur verra uniquement ses classes et matières attribuées.
                    </p>
                  </div>

                  {allClasses.length === 0 ? (
                    <p className={`text-xs ${tk.muted}`}>
                      Créez d&apos;abord vos niveaux, classes et matières dans « Structure & Matières » pour activer l&apos;affectation guidée.
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className={`block text-[11px] font-semibold mb-1 ${tk.muted}`}>
                            1. Choisir un niveau
                          </label>
                          <select
                            value={pickLevelId}
                            onChange={(e) => {
                              setPickLevelId(e.target.value);
                              setPickClassIds([]);
                            }}
                            className={`w-full h-9 px-2.5 rounded-lg text-xs ${tk.input}`}
                          >
                            <option value="">Tous les niveaux</option>
                            {levels.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className={`block text-[11px] font-semibold mb-1 ${tk.muted}`}>
                            2. Choisir la matière enseignée
                          </label>
                          <select
                            value={pickSubjectName}
                            onChange={(e) => setPickSubjectName(e.target.value)}
                            className={`w-full h-9 px-2.5 rounded-lg text-xs ${tk.input}`}
                          >
                            <option value="">— Sélectionner une matière —</option>
                            {subjectsForPickedLevel.map((s) => (
                              <option key={s.id} value={s.name}>
                                {s.name} (Coeff {s.coefficient ?? 1})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className={`text-[11px] font-semibold ${tk.muted}`}>
                            3. Cocher la ou les classe(s) concernée(s)
                          </span>
                          {classesForPickedLevel.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPickClassIds(
                                  pickClassIds.length === classesForPickedLevel.length
                                    ? []
                                    : classesForPickedLevel.map((c) => c.id)
                                )
                              }
                              className="text-[11px] font-semibold text-[#0051c3] dark:text-blue-400 cursor-pointer"
                            >
                              {pickClassIds.length === classesForPickedLevel.length
                                ? 'Tout décocher'
                                : 'Toutes les classes du niveau'}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {classesForPickedLevel.map((cls) => {
                            const checked = pickClassIds.includes(cls.id);
                            return (
                              <button
                                key={cls.id}
                                type="button"
                                onClick={() =>
                                  setPickClassIds((prev) =>
                                    prev.includes(cls.id)
                                      ? prev.filter((id) => id !== cls.id)
                                      : [...prev, cls.id]
                                  )
                                }
                                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                                  checked
                                    ? 'bg-[#0051c3] text-white border-[#0051c3]'
                                    : isBlack
                                    ? 'bg-[#111827] border-slate-700 text-slate-200 hover:border-slate-500'
                                    : 'bg-white border-slate-400 text-slate-800 hover:border-slate-600'
                                }`}
                              >
                                {cls.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={!pickSubjectName.trim() || pickClassIds.length === 0}
                          onClick={handleAddPickedAssignments}
                          className={`h-8 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Ajouter ces affectations ({pickClassIds.length})</span>
                        </button>
                      </div>
                    </>
                  )}

                  {assignments.length > 0 && (
                    <div className={`pt-3 border-t space-y-1.5 ${tk.border}`}>
                      <div className={`text-[11px] font-bold ${tk.heading}`}>
                        Affectations attribuées ({assignments.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {assignments.map((a, idx) => (
                          <span
                            key={`${a.className}-${a.subjectName}-${idx}`}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium ${
                              isBlack
                                ? 'bg-[#111827] border-slate-700 text-slate-100'
                                : 'bg-white border-slate-300 text-slate-900'
                            }`}
                          >
                            {a.levelName && <span className={`text-[10px] ${tk.muted}`}>{a.levelName} /</span>}
                            <strong>{a.className}</strong>
                            <span>· {a.subjectName}</span>
                            <button
                              type="button"
                              onClick={() => setAssignments((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Code secret personnalisé optionnel */}
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>
                    Code secret personnalisé (facultatif — laissé vide = généré automatiquement)
                  </label>
                  <input
                    type="text"
                    value={customSecretCode}
                    onChange={(e) => setCustomSecretCode(e.target.value)}
                    placeholder="Ex: PROF-MATHS-2026 (min 6 caractères)"
                    className={`w-full h-9 px-3 rounded-lg text-xs font-mono ${tk.input}`}
                  />
                </div>

                <div className={`pt-3 border-t flex justify-end gap-2 ${tk.border}`}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setModalOpen(false)}
                    className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={busy || fullName.trim().length < 2 || !email.trim()}
                    className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>{editingTeacher ? 'Enregistrer les modifications' : 'Vérifier & Créer le lien'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODALE AFFICHAGE UNIQUE DES IDENTIFIANTS GÉNÉRÉS */}
      {issuedCredentials &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100070] bg-slate-950/65 flex items-center justify-center p-4"
            onClick={() => setIssuedCredentials(null)}
          >
            <div
              className={`w-full max-w-md rounded-xl overflow-hidden ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-5 py-4 border-b flex items-center gap-2.5 ${tk.modalHeader}`}>
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                <div>
                  <h3 className={`text-sm font-bold ${tk.heading}`}>
                    Accès sécurisé prêt pour {issuedCredentials.teacherName}
                  </h3>
                  <p className={`text-[11px] ${tk.muted}`}>
                    Compte StudyCloud lié. Transmettez ce lien et ce code secret au professeur.
                  </p>
                </div>
              </div>
              <div className="p-5 space-y-4">
                <div className={`p-3 rounded-lg border space-y-1 ${tk.cardMuted}`}>
                  <div className={`text-[11px] font-semibold ${tk.muted}`}>Code secret personnel</div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-base font-mono font-bold tracking-wider ${tk.heading}`}>
                      {issuedCredentials.secretCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(issuedCredentials.secretCode, 'issued-code')}
                      className={`h-7 px-2.5 rounded-md text-xs inline-flex items-center gap-1 ${tk.btnSecondary}`}
                    >
                      {copiedId === 'issued-code' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === 'issued-code' ? 'Copié' : 'Copier'}</span>
                    </button>
                  </div>
                </div>

                {issuedCredentials.dropUrl && (
                  <div className={`p-3 rounded-lg border space-y-1.5 ${tk.cardMuted}`}>
                    <div className={`text-[11px] font-semibold ${tk.muted}`}>Lien de dépôt personnel</div>
                    <div className={`text-xs font-mono break-all ${tk.text}`}>{issuedCredentials.dropUrl}</div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        buildShareText(
                          issuedCredentials.teacherName,
                          issuedCredentials.dropUrl,
                          issuedCredentials.secretCode
                        ),
                        'issued-all'
                      )
                    }
                    className={`h-9 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                  >
                    {copiedId === 'issued-all' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copier le message complet</span>
                  </button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      buildShareText(
                        issuedCredentials.teacherName,
                        issuedCredentials.dropUrl,
                        issuedCredentials.secretCode
                      )
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`h-9 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Envoyer sur WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setIssuedCredentials(null)}
                    className={`h-9 px-3.5 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      <NoteFlowConfirmModal
        open={Boolean(confirmDelete)}
        title={confirmDelete?.title || 'Confirmer'}
        message={confirmDelete?.message || ''}
        confirmLabel={confirmDelete?.confirmLabel || 'OK, supprimer'}
        busy={busy}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete?.onConfirm()}
      />
    </div>
  );
};
