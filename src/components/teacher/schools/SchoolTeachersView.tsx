/**
 * StudyCloud — NoteFlow École : Professeurs & Affectations précises (Style MaintPro)
 * - Zéro double barre latérale
 * - Constructeur d'affectations Niveau -> Classe(s) -> Matière(s) par professeur
 *   (ex: M. Koné -> 5e 1 · Mathématiques, 5e 2 · Mathématiques, 6e 1 · Physique)
 * - Génération & partage du lien de dépôt personnel + code secret (copie / WhatsApp / renouvellement)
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
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  buildTeacherDropLinkUrl,
  createSchoolTeacher,
  deleteSchoolTeacher,
  updateSchoolTeacher,
  type SchoolTeacherItem,
  type SchoolWorkspaceResponse,
  type TeacherAssignmentItem,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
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

  // Modale ajout / édition professeur
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<SchoolTeacherItem | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [speciality, setSpeciality] = useState('');
  const [customSecretCode, setCustomSecretCode] = useState('');
  const [assignments, setAssignments] = useState<TeacherAssignmentItem[]>([]);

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
    // Si le prof a des affectations structurées on les charge, sinon on convertit les anciens tableaux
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
    setError(null);
    setModalOpen(true);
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
      setError('Saisissez le nom complet du professeur.');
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
          email: email.trim(),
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
          email: email.trim(),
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

  const handleDelete = async (t: SchoolTeacherItem) => {
    if (!school) return;
    setBusy(true);
    try {
      await deleteSchoolTeacher(school.id, t.id);
      onRefresh();
    } finally {
      setBusy(false);
    }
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
      `Voici votre lien personnel pour envoyer vos moyennes à ${school?.name || 'notre établissement'} sur StudyCloud NoteFlow :`,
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

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        {/* Barre de recherche & stats rapides */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-md">
            <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${tk.subtle}`} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un professeur, une classe (ex: 5e 1) ou une matière..."
              className={`w-full h-9 pl-9 pr-3 rounded-lg text-xs ${tk.input}`}
            />
          </div>
          <div className={`text-xs font-medium tabular-nums ${tk.muted}`}>
            {teachers.filter((t) => t.status === 'active').length} actif(s) ·{' '}
            {teachers.filter((t) => t.isLinkedToAccount).length} connecté(s) sur StudyCloud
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
              Ajoutez vos enseignants, affectez-leur précisément leurs classes et matières (ex: 5e 1 · Maths), puis partagez leur lien de dépôt personnel.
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
                  <tr className={`text-[11px] font-semibold uppercase tracking-wide ${tk.tableHead}`}>
                    <th className="py-3 px-4">Professeur</th>
                    <th className="py-3 px-4">Affectations (Classe · Matière)</th>
                    <th className="py-3 px-4">Accès & Lien</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y text-xs ${tk.divide}`}>
                  {filteredTeachers.map((t) => {
                    const dropUrl = t.dropLinkToken ? buildTeacherDropLinkUrl(t.dropLinkToken) : '';
                    const structuredAssigns = t.assignments || [];
                    return (
                      <tr key={t.id} className={tk.tableRowHover}>
                        <td className="py-3 px-4 align-top">
                          <div className="flex items-start gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                                t.status === 'active'
                                  ? isBlack
                                    ? 'bg-blue-600/20 text-blue-300'
                                    : 'bg-blue-50 text-[#0051c3]'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {t.fullName.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className={`font-bold ${tk.heading}`}>{t.fullName}</span>
                                {t.isLinkedToAccount && (
                                  <span
                                    title="Relié à son compte StudyCloud"
                                    className="text-emerald-600 dark:text-emerald-400"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </div>
                              <div className={`text-[11px] ${tk.muted}`}>
                                {[t.speciality, t.phone, t.email].filter(Boolean).join(' · ') || 'Aucune coordonnée'}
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
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(t)}
                                className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${tk.btnSecondary}`}
                                title="Modifier & gérer les affectations"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Modifier</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRotateCode(t)}
                                className={`h-7 w-7 rounded-md inline-flex items-center justify-center ${tk.btnSecondary}`}
                                title="Générer un nouveau code secret"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleStatus(t)}
                                className={`h-7 w-7 rounded-md inline-flex items-center justify-center ${tk.btnSecondary}`}
                                title={t.status === 'active' ? 'Suspendre' : 'Réactiver'}
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDelete(t)}
                                className="h-7 w-7 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-rose-500 cursor-pointer"
                                title="Supprimer ce professeur"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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

      {/* MODALE AJOUT / MODIFICATION PROFESSEUR + AFFECTATIONS PRÉCISES */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100060] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
            onClick={() => !busy && setModalOpen(false)}
          >
            <div
              className={`w-full max-w-2xl max-h-[92vh] rounded-xl overflow-hidden flex flex-col ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-5 py-3.5 border-b flex items-center justify-between ${tk.modalHeader}`}>
                <div>
                  <h2 className={`text-sm font-bold ${tk.heading}`}>
                    {editingTeacher ? `Modifier ${editingTeacher.fullName}` : 'Nouveau professeur'}
                  </h2>
                  <p className={`text-[11px] ${tk.muted}`}>
                    Renseignez l&apos;identité et affectez-le à ses niveaux, classes et matières exactes.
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
                        ? 'bg-rose-950/40 border-rose-800 text-rose-200'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Nom complet *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ex: M. Kouassi Jean-Marc"
                      className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                  </div>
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
                  <div>
                    <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Email (facultatif)</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="professeur@ecole.ci"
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
                                    : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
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

                  {/* Liste des affectations enregistrées */}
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
                              isBlack ? 'bg-[#111827] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-800'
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
                    disabled={busy || fullName.trim().length < 2}
                    className={`h-9 px-5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>{editingTeacher ? 'Enregistrer les modifications' : 'Créer & Générer le lien'}</span>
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
                    Accès prêt pour {issuedCredentials.teacherName}
                  </h3>
                  <p className={`text-[11px] ${tk.muted}`}>
                    Transmettez ce lien et ce code secret au professeur (affiché une seule fois).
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
    </div>
  );
};
