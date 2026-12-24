/**
 * StudyCloud — NoteFlow École : Structure & Matières (+ IA) ET Paramètres & Équipe
 * S'intègre directement dans la barre latérale unique style MaintPro (zéro double-sidebar).
 * - viewMode = 'structure' :
 *     • Niveaux (6e..Tle, Université...) & création rapide de classes en lot (ex: 6e 1, 6e 2, 6e 3)
 *     • Matières : Catalogue Global avec affectation en masse par cases à cocher vers plusieurs niveaux/classes
 *       + création directe de matières dans le niveau sélectionné
 *     • Périodes (Trimestres / Semestres)
 *     • Bouton « Générer avec l'IA » (SchoolStructureAiDrawer)
 * - viewMode = 'settings' :
 *     • Identité complète de l'établissement (nom, code ministère, barème, année, logo)
 *     • Équipe administrative RBAC (Directeur, Censeur, Secrétaire)
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Layers,
  Loader2,
  Plus,
  Save,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addSchoolMember,
  addSchoolStructureItems,
  deleteSchoolSpace,
  deleteSchoolStructureItem,
  removeSchoolMember,
  resolveNoteFlowMediaUrl,
  updateSchoolMemberRole,
  updateSchoolSpace,
  type SchoolAdminRole,
  type SchoolWorkspaceResponse,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
import { SchoolStructureAiDrawer } from './SchoolStructureAiDrawer';
import {
  formatRoleLabelFr,
  getNfTokens,
  SCHOOL_BRAND_COLORS,
  useNoteFlowSchoolTheme,
} from './noteflowSchoolTheme';

interface SchoolProfileAndStructureViewProps {
  viewMode?: 'structure' | 'settings';
  workspace: SchoolWorkspaceResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onSchoolDeleted?: () => void;
  onOpenCreateSchool: () => void;
  onOpenMobileMenu: () => void;
}

export const SchoolProfileAndStructureView: React.FC<SchoolProfileAndStructureViewProps> = ({
  viewMode = 'structure',
  workspace,
  loading,
  onRefresh,
  onSchoolDeleted,
  onOpenCreateSchool,
  onOpenMobileMenu,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const school = workspace?.school || null;
  const myRole = workspace?.myRole || 'secretary';
  const canEdit = myRole === 'director' || myRole === 'censor';
  const isDirector = myRole === 'director';
  const structure = workspace?.structure || [];

  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // ---------- STRUCTURE STATE ----------
  const [selectedLevelId, setSelectedLevelId] = useState<string>('');
  const [newLevelName, setNewLevelName] = useState('');
  const [newClassInput, setNewClassInput] = useState('');
  const [batchClassCount, setBatchClassCount] = useState('3');
  const [newTermName, setNewTermName] = useState('');

  // Matières : création globale ou par niveau
  const [subjectTab, setSubjectTab] = useState<'global' | 'by_level'>('global');
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectCoeff, setNewSubjectCoeff] = useState('2');
  const [assignModalSubject, setAssignModalSubject] = useState<{
    name: string;
    coefficient: number;
  } | null>(null);
  const [assignTargetIds, setAssignTargetIds] = useState<string[]>([]);

  // ---------- SETTINGS STATE ----------
  const [editName, setEditName] = useState('');
  const [editShortName, setEditShortName] = useState('');
  const [editMotto, setEditMotto] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editDistrict, setEditDistrict] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editMinistryCode, setEditMinistryCode] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editScale, setEditScale] = useState('20');
  const [editBrandColor, setEditBrandColor] = useState('#0051c3');
  const [editLogoBase64, setEditLogoBase64] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<SchoolAdminRole>('censor');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!school) return;
    setEditName(school.name || '');
    setEditShortName(school.shortName || '');
    setEditMotto(school.motto || '');
    setEditCity(school.city || '');
    setEditCountry(school.country || '');
    setEditDistrict(school.district || '');
    setEditAddress(school.address || '');
    setEditPhone(school.phone || '');
    setEditEmail(school.email || '');
    setEditMinistryCode(school.ministryCode || '');
    setEditYear(school.activeAcademicYear || '2026 - 2027');
    setEditScale(String(school.gradingScale || 20));
    setEditBrandColor(school.brandColor || '#0051c3');
    setEditLogoBase64(null);
  }, [school?.id]);

  const levels = useMemo(() => structure.filter((i) => i.kind === 'level'), [structure]);
  const classes = useMemo(() => structure.filter((i) => i.kind === 'class'), [structure]);
  const terms = useMemo(() => structure.filter((i) => i.kind === 'term'), [structure]);
  const allSubjects = useMemo(() => structure.filter((i) => i.kind === 'subject'), [structure]);

  const globalSubjects = useMemo(
    () => allSubjects.filter((s) => !s.parent_id),
    [allSubjects]
  );

  useEffect(() => {
    if (levels.length === 0) {
      setSelectedLevelId('');
      return;
    }
    if (!selectedLevelId || !levels.some((l) => l.id === selectedLevelId)) {
      setSelectedLevelId(levels[0].id);
    }
  }, [levels, selectedLevelId]);

  const activeLevel = useMemo(
    () => levels.find((l) => l.id === selectedLevelId) || null,
    [levels, selectedLevelId]
  );

  const classesForActiveLevel = useMemo(
    () => classes.filter((c) => c.parent_id === selectedLevelId),
    [classes, selectedLevelId]
  );

  const orphanClasses = useMemo(
    () => classes.filter((c) => !c.parent_id || !levels.some((l) => l.id === c.parent_id)),
    [classes, levels]
  );

  const subjectsForActiveLevel = useMemo(
    () => allSubjects.filter((s) => s.parent_id === selectedLevelId),
    [allSubjects, selectedLevelId]
  );

  const levelAssignedCountBySubjectName = useMemo(() => {
    const map = new Map<string, string[]>();
    const levelMap = new Map(levels.map((l) => [l.id, l.name]));
    for (const s of allSubjects) {
      if (!s.parent_id) continue;
      const lvlName = levelMap.get(s.parent_id);
      if (!lvlName) continue;
      const key = s.name.trim().toLowerCase();
      const arr = map.get(key) || [];
      if (!arr.includes(lvlName)) arr.push(lvlName);
      map.set(key, arr);
    }
    return map;
  }, [allSubjects, levels]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    if (type === 'ok') {
      setTimeout(() => setFeedback((cur) => (cur?.text === text ? null : cur)), 4000);
    }
  };

  if (!school) {
    return (
      <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
        <NoteFlowSectionHeader
          title={viewMode === 'structure' ? 'Structure & Matières' : 'Paramètres & Équipe'}
          onOpenMobileMenu={onOpenMobileMenu}
          actions={
            <button
              type="button"
              onClick={onOpenCreateSchool}
              className={`h-8 px-3.5 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Créer mon école</span>
            </button>
          }
        />
        <div className="flex-1 flex items-center justify-center p-6">
          {loading ? (
            <Loader2 className="w-6 h-6 animate-spin text-[#0051c3]" />
          ) : (
            <div className={`max-w-md w-full rounded-xl border p-6 text-center space-y-3 ${tk.card}`}>
              <Building2 className="w-8 h-8 mx-auto text-[#0051c3]" />
              <h2 className={`text-sm font-bold ${tk.heading}`}>Aucun établissement sélectionné</h2>
              <p className={`text-xs ${tk.muted}`}>
                Créez d&apos;abord votre espace établissement pour configurer vos niveaux, classes et matières.
              </p>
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

  // ---------- ACTIONS STRUCTURE ----------
  const handleAddLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = newLevelName
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    setBusy(true);
    try {
      await addSchoolStructureItems(
        school.id,
        names.map((name, i) => ({
          kind: 'level',
          name,
          academicYear: school.activeAcademicYear,
          sortOrder: levels.length + i + 1,
        }))
      );
      setNewLevelName('');
      notify('ok', `${names.length} niveau(x) ajouté(s).`);
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || 'Erreur lors de la création du niveau.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddClassesManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLevelId) return;
    const names = newClassInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    setBusy(true);
    try {
      await addSchoolStructureItems(
        school.id,
        names.map((name, i) => ({
          kind: 'class',
          name,
          parentId: selectedLevelId,
          academicYear: school.activeAcademicYear,
          sortOrder: classesForActiveLevel.length + i + 1,
        }))
      );
      setNewClassInput('');
      notify('ok', `${names.length} classe(s) ajoutée(s) en ${activeLevel?.name}.`);
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || 'Erreur ajout classe.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateBatchClasses = async () => {
    if (!activeLevel) return;
    const n = Math.max(1, Math.min(15, Number(batchClassCount) || 3));
    const items = Array.from({ length: n }, (_, i) => ({
      kind: 'class' as const,
      name: `${activeLevel.name} ${i + 1}`,
      parentId: activeLevel.id,
      academicYear: school.activeAcademicYear,
      sortOrder: i + 1,
    }));
    setBusy(true);
    try {
      await addSchoolStructureItems(school.id, items);
      notify('ok', `Classes ${activeLevel.name} 1 à ${activeLevel.name} ${n} créées.`);
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || 'Ces classes existent peut-être déjà.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = newSubjectName
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    const coeff = Math.max(0.5, Math.min(20, Number(newSubjectCoeff.replace(',', '.')) || 1));
    const parentId = subjectTab === 'by_level' && selectedLevelId ? selectedLevelId : null;
    setBusy(true);
    try {
      await addSchoolStructureItems(
        school.id,
        names.map((name) => ({
          kind: 'subject',
          name,
          parentId,
          coefficient: coeff,
          academicYear: school.activeAcademicYear,
        }))
      );
      setNewSubjectName('');
      notify(
        'ok',
        parentId
          ? `${names.length} matière(s) ajoutée(s) en ${activeLevel?.name}.`
          : `${names.length} matière(s) ajoutée(s) au catalogue global.`
      );
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || 'Erreur ajout matière.');
    } finally {
      setBusy(false);
    }
  };

  const openAssignSubjectModal = (subjName: string, coefficient: number) => {
    const alreadyAssignedLevelIds = allSubjects
      .filter((s) => s.parent_id && s.name.trim().toLowerCase() === subjName.trim().toLowerCase())
      .map((s) => s.parent_id as string);
    setAssignTargetIds(alreadyAssignedLevelIds);
    setAssignModalSubject({ name: subjName, coefficient });
  };

  const handleConfirmAssignSubject = async () => {
    if (!assignModalSubject || assignTargetIds.length === 0) return;
    setBusy(true);
    try {
      await addSchoolStructureItems(
        school.id,
        assignTargetIds.map((lvlId) => ({
          kind: 'subject',
          name: assignModalSubject.name,
          parentId: lvlId,
          coefficient: assignModalSubject.coefficient,
          academicYear: school.activeAcademicYear,
        }))
      );
      notify('ok', `« ${assignModalSubject.name} » affectée aux niveaux sélectionnés.`);
      setAssignModalSubject(null);
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || "Impossible d'affecter cette matière (déjà présente).");
    } finally {
      setBusy(false);
    }
  };

  const handleAddTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTermName.trim()) return;
    setBusy(true);
    try {
      await addSchoolStructureItems(school.id, [
        {
          kind: 'term',
          name: newTermName.trim(),
          academicYear: school.activeAcademicYear,
          sortOrder: terms.length + 1,
        },
      ]);
      setNewTermName('');
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || 'Erreur ajout période.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickTerms = async (preset: string[]) => {
    setBusy(true);
    try {
      await addSchoolStructureItems(
        school.id,
        preset.map((name, i) => ({
          kind: 'term',
          name,
          academicYear: school.activeAcademicYear,
          sortOrder: i + 1,
        }))
      );
      notify('ok', 'Périodes enregistrées.');
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || 'Périodes déjà présentes.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStructItem = async (id: string) => {
    setBusy(true);
    try {
      await deleteSchoolStructureItem(school.id, id);
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || 'Suppression impossible.');
    } finally {
      setBusy(false);
    }
  };

  // ---------- ACTIONS SETTINGS ----------
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateSchoolSpace(school.id, {
        name: editName.trim(),
        shortName: editShortName.trim(),
        motto: editMotto.trim(),
        city: editCity.trim(),
        country: editCountry.trim(),
        district: editDistrict.trim(),
        address: editAddress.trim(),
        phone: editPhone.trim(),
        email: editEmail.trim(),
        ministryCode: editMinistryCode.trim(),
        activeAcademicYear: editYear.trim(),
        gradingScale: Number(editScale) || 20,
        brandColor: editBrandColor,
        ...(editLogoBase64 ? { logoBase64: editLogoBase64 } : {}),
      });
      notify('ok', "Paramètres de l'établissement enregistrés.");
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || "Erreur d'enregistrement.");
    } finally {
      setBusy(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusy(true);
    try {
      await addSchoolMember(school.id, { email: inviteEmail.trim(), role: inviteRole });
      setInviteEmail('');
      notify('ok', 'Collaborateur ajouté avec succès.');
      onRefresh();
    } catch (err: any) {
      notify('err', err?.message || "Impossible d'ajouter ce collaborateur.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSchool = async () => {
    setBusy(true);
    try {
      await deleteSchoolSpace(school.id);
      setConfirmDeleteOpen(false);
      onSchoolDeleted?.();
    } catch (err: any) {
      notify('err', err?.message || "Impossible de supprimer l'établissement.");
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // RENDER MODE 1 : STRUCTURE & MATIÈRES (+ ASSISTANT IA)
  // ============================================================================
  if (viewMode === 'structure') {
    return (
      <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
        <NoteFlowSectionHeader
          title="Structure & Matières"
          schoolName={school.name}
          academicYear={school.activeAcademicYear}
          onOpenMobileMenu={onOpenMobileMenu}
          actions={
            canEdit ? (
              <button
                type="button"
                onClick={() => setAiDrawerOpen(true)}
                className={`h-8 px-3.5 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Créer avec l&apos;IA</span>
              </button>
            ) : undefined
          }
        />

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 ${
                feedback.type === 'ok'
                  ? isBlack
                    ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : isBlack
                  ? 'bg-rose-950/40 border-rose-800 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              <span className="flex items-center gap-2">
                {feedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                {feedback.text}
              </span>
              <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Grille principale : Niveaux (gauche) + Classes & Matières (droite) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* COLONNE 1 : NIVEAUX & PÉRIODES */}
            <div className="lg:col-span-4 space-y-5">
              {/* Carte Niveaux */}
              <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
                <div className={`px-4 py-3 border-b flex items-center justify-between ${tk.border}`}>
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
                    <h2 className={`text-sm font-bold ${tk.heading}`}>Niveaux ({levels.length})</h2>
                  </div>
                </div>

                <div className="p-3.5 space-y-3">
                  {canEdit && (
                    <form onSubmit={handleAddLevel} className="flex gap-2">
                      <input
                        type="text"
                        value={newLevelName}
                        onChange={(e) => setNewLevelName(e.target.value)}
                        placeholder="Ex: 6e, 5e, 4e ou Licence 1"
                        className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                      />
                      <button
                        type="submit"
                        disabled={busy || !newLevelName.trim()}
                        className={`h-9 px-3 rounded-lg text-xs flex items-center gap-1 ${tk.btnPrimary}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Ajouter</span>
                      </button>
                    </form>
                  )}

                  {levels.length === 0 ? (
                    <div className={`p-4 rounded-lg border border-dashed text-center space-y-2 ${tk.border}`}>
                      <p className={`text-xs ${tk.muted}`}>
                        Aucun niveau créé. Ajoutez vos niveaux ci-dessus ou utilisez l&apos;Assistant IA.
                      </p>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setAiDrawerOpen(true)}
                          className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#0051c3]" />
                          <span>Générer mes niveaux avec l&apos;IA</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {levels.map((lvl) => {
                        const clsCount = classes.filter((c) => c.parent_id === lvl.id).length;
                        const subjCount = allSubjects.filter((s) => s.parent_id === lvl.id).length;
                        const active = lvl.id === selectedLevelId;
                        return (
                          <div
                            key={lvl.id}
                            onClick={() => setSelectedLevelId(lvl.id)}
                            className={`px-3 py-2.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition ${
                              active
                                ? isBlack
                                  ? 'bg-blue-600/20 border-blue-500/50 text-white'
                                  : 'bg-blue-50 border-[#0051c3]/50 text-[#0051c3]'
                                : isBlack
                                ? 'bg-[#0b1120] border-slate-800 hover:border-slate-700'
                                : 'bg-white border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className={`text-xs font-bold truncate ${active ? '' : tk.heading}`}>
                                {lvl.name}
                              </div>
                              <div className={`text-[11px] tabular-nums ${tk.muted}`}>
                                {clsCount} classe(s) · {subjCount} matière(s)
                              </div>
                            </div>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteStructItem(lvl.id);
                                }}
                                className="p-1 rounded text-slate-400 hover:text-rose-500 transition cursor-pointer"
                                title="Supprimer ce niveau"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Carte Périodes */}
              <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
                <div className={`px-4 py-3 border-b flex items-center justify-between ${tk.border}`}>
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
                    <h2 className={`text-sm font-bold ${tk.heading}`}>Périodes ({terms.length})</h2>
                  </div>
                </div>
                <div className="p-3.5 space-y-3">
                  {canEdit && (
                    <>
                      <form onSubmit={handleAddTerm} className="flex gap-2">
                        <input
                          type="text"
                          value={newTermName}
                          onChange={(e) => setNewTermName(e.target.value)}
                          placeholder="Ex: Trimestre 1, Semestre 1..."
                          className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                        />
                        <button
                          type="submit"
                          disabled={busy || !newTermName.trim()}
                          className={`h-9 px-3 rounded-lg text-xs ${tk.btnSecondary}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </form>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleQuickTerms(['Trimestre 1', 'Trimestre 2', 'Trimestre 3'])}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium ${tk.btnSecondary}`}
                        >
                          + 3 Trimestres
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickTerms(['Semestre 1', 'Semestre 2'])}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium ${tk.btnSecondary}`}
                        >
                          + 2 Semestres
                        </button>
                      </div>
                    </>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {terms.map((t) => (
                      <span
                        key={t.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium ${tk.cardMuted}`}
                      >
                        {t.name}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleDeleteStructItem(t.id)}
                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* COLONNE 2 : CLASSES DU NIVEAU + MATIÈRES (CATALOGUE GLOBAL & PAR NIVEAU) */}
            <div className="lg:col-span-8 space-y-5">
              {/* Classes du niveau sélectionné */}
              <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
                <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${tk.border}`}>
                  <div>
                    <h2 className={`text-sm font-bold ${tk.heading}`}>
                      Classes {activeLevel ? `— Niveau ${activeLevel.name}` : ''}
                    </h2>
                    <p className={`text-xs ${tk.muted}`}>
                      Créez vos divisions (ex: 6e 1, 6e 2, 6e 3 ou 2nde A1, 2nde C1)
                    </p>
                  </div>
                  {canEdit && activeLevel && (
                    <div className="flex items-center gap-1.5">
                      <span className={`text-[11px] ${tk.muted}`}>Générer :</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={batchClassCount}
                        onChange={(e) => setBatchClassCount(e.target.value)}
                        className={`w-14 h-8 px-2 rounded-lg text-xs text-center tabular-nums ${tk.input}`}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleGenerateBatchClasses}
                        className={`h-8 px-3 rounded-lg text-xs ${tk.btnSecondary}`}
                      >
                        {activeLevel.name} 1..{batchClassCount}
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-4 space-y-3">
                  {!activeLevel ? (
                    <p className={`text-xs ${tk.muted}`}>
                      Sélectionnez ou créez d&apos;abord un niveau à gauche pour y ajouter des classes.
                    </p>
                  ) : (
                    <>
                      {canEdit && (
                        <form onSubmit={handleAddClassesManual} className="flex gap-2">
                          <input
                            type="text"
                            value={newClassInput}
                            onChange={(e) => setNewClassInput(e.target.value)}
                            placeholder={`Ex: ${activeLevel.name} 1, ${activeLevel.name} 2, ${activeLevel.name} A`}
                            className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                          />
                          <button
                            type="submit"
                            disabled={busy || !newClassInput.trim()}
                            className={`h-9 px-4 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Ajouter classe(s)</span>
                          </button>
                        </form>
                      )}

                      {classesForActiveLevel.length === 0 ? (
                        <p className={`text-xs py-2 ${tk.muted}`}>
                          Aucune classe enregistrée pour {activeLevel.name}.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                          {classesForActiveLevel.map((cls) => (
                            <div
                              key={cls.id}
                              className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${tk.cardMuted}`}
                            >
                              <span className={`text-xs font-semibold truncate ${tk.heading}`}>
                                {cls.name}
                              </span>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStructItem(cls.id)}
                                  className="text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                                  title="Supprimer cette classe"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {orphanClasses.length > 0 && (
                    <div className={`pt-3 border-t ${tk.border}`}>
                      <div className={`text-[11px] font-semibold mb-2 ${tk.muted}`}>
                        Autres classes (sans niveau parent)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {orphanClasses.map((cls) => (
                          <span
                            key={cls.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs ${tk.cardMuted}`}
                          >
                            {cls.name}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleDeleteStructItem(cls.id)}
                                className="text-slate-400 hover:text-rose-500 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Matières : Catalogue global avec affectation multi-niveaux + Matières du niveau */}
              <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
                <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${tk.border}`}>
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
                    <h2 className={`text-sm font-bold ${tk.heading}`}>Gestion des Matières</h2>
                  </div>

                  <div
                    className={`inline-flex p-0.5 rounded-lg border text-xs ${
                      isBlack ? 'bg-[#0b1120] border-slate-800' : 'bg-slate-100 border-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSubjectTab('global')}
                      className={`px-3 py-1 rounded-md font-semibold transition cursor-pointer ${
                        subjectTab === 'global'
                          ? isBlack
                            ? 'bg-slate-800 text-white'
                            : 'bg-white text-[#0051c3] shadow-2xs'
                          : tk.muted
                      }`}
                    >
                      Catalogue global ({globalSubjects.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubjectTab('by_level')}
                      className={`px-3 py-1 rounded-md font-semibold transition cursor-pointer ${
                        subjectTab === 'by_level'
                          ? isBlack
                            ? 'bg-slate-800 text-white'
                            : 'bg-white text-[#0051c3] shadow-2xs'
                          : tk.muted
                      }`}
                    >
                      {activeLevel ? `Matières ${activeLevel.name} (${subjectsForActiveLevel.length})` : 'Par niveau'}
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-4">
                  {canEdit && (
                    <form onSubmit={handleAddSubject} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={newSubjectName}
                        onChange={(e) => setNewSubjectName(e.target.value)}
                        placeholder={
                          subjectTab === 'global'
                            ? 'Ex: Mathématiques, Français, Anglais (séparées par virgule)'
                            : `Ajouter une matière directement en ${activeLevel?.name || 'ce niveau'}`
                        }
                        className={`sm:col-span-7 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                      />
                      <div className="sm:col-span-2 flex items-center gap-1.5">
                        <span className={`text-[11px] shrink-0 ${tk.muted}`}>Coeff</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          max="20"
                          value={newSubjectCoeff}
                          onChange={(e) => setNewSubjectCoeff(e.target.value)}
                          className={`w-full h-9 px-2 rounded-lg text-xs text-center tabular-nums ${tk.input}`}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy || !newSubjectName.trim() || (subjectTab === 'by_level' && !activeLevel)}
                        className={`sm:col-span-3 h-9 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5 ${tk.btnPrimary}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Ajouter</span>
                      </button>
                    </form>
                  )}

                  {subjectTab === 'global' ? (
                    globalSubjects.length === 0 ? (
                      <p className={`text-xs py-3 text-center ${tk.muted}`}>
                        Créez vos matières ici puis cliquez sur « Affecter aux niveaux » pour les distribuer en 1 clic à la 6e, 5e, 4e, etc.
                      </p>
                    ) : (
                      <div className={`divide-y border rounded-lg overflow-hidden ${tk.border} ${tk.divide}`}>
                        {globalSubjects.map((subj) => {
                          const assignedLvls =
                            levelAssignedCountBySubjectName.get(subj.name.trim().toLowerCase()) || [];
                          return (
                            <div
                              key={subj.id}
                              className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${tk.tableRowHover}`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className={`text-xs font-bold ${tk.heading}`}>{subj.name}</span>
                                  <span className={`text-[11px] font-mono ${tk.muted}`}>
                                    Coeff {subj.coefficient ?? 1}
                                  </span>
                                </div>
                                <div className={`text-[11px] mt-0.5 ${tk.muted}`}>
                                  {assignedLvls.length > 0
                                    ? `Affectée à : ${assignedLvls.join(', ')}`
                                    : 'Non encore affectée à un niveau'}
                                </div>
                              </div>
                              {canEdit && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={levels.length === 0}
                                    onClick={() => openAssignSubjectModal(subj.name, subj.coefficient ?? 1)}
                                    className={`h-7 px-2.5 rounded-md text-[11px] flex items-center gap-1 ${tk.btnSecondary}`}
                                  >
                                    <Share2 className="w-3 h-3" />
                                    <span>Affecter aux niveaux</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStructItem(subj.id)}
                                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-500 cursor-pointer"
                                    title="Supprimer du catalogue"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )
                  ) : !activeLevel ? (
                    <p className={`text-xs ${tk.muted}`}>Sélectionnez un niveau à gauche.</p>
                  ) : subjectsForActiveLevel.length === 0 ? (
                    <p className={`text-xs py-3 text-center ${tk.muted}`}>
                      Aucune matière encore affectée au niveau {activeLevel.name}. Ajoutez-en ci-dessus ou affectez depuis le Catalogue global.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {subjectsForActiveLevel.map((subj) => (
                        <div
                          key={subj.id}
                          className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${tk.cardMuted}`}
                        >
                          <div className="min-w-0">
                            <span className={`text-xs font-semibold truncate block ${tk.heading}`}>
                              {subj.name}
                            </span>
                            <span className={`text-[11px] font-mono ${tk.muted}`}>
                              Coeff {subj.coefficient ?? 1}
                            </span>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleDeleteStructItem(subj.id)}
                              className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modale Affectation Matière -> Niveaux */}
        {assignModalSubject && (
          <div
            className="fixed inset-0 z-[100060] bg-slate-950/60 flex items-center justify-center p-4"
            onClick={() => setAssignModalSubject(null)}
          >
            <div
              className={`w-full max-w-md rounded-xl overflow-hidden ${tk.modalPanel}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-4 py-3 border-b flex items-center justify-between ${tk.modalHeader}`}>
                <div>
                  <h3 className={`text-sm font-bold ${tk.heading}`}>
                    Affecter « {assignModalSubject.name} »
                  </h3>
                  <p className={`text-[11px] ${tk.muted}`}>
                    Cochez les niveaux qui enseignent cette matière (Coeff {assignModalSubject.coefficient})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAssignModalSubject(null)}
                  className={`w-7 h-7 rounded-md flex items-center justify-center ${tk.btnSecondary}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium ${tk.muted}`}>
                    {assignTargetIds.length} / {levels.length} niveau(x) coché(s)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAssignTargetIds(
                        assignTargetIds.length === levels.length ? [] : levels.map((l) => l.id)
                      )
                    }
                    className="text-xs font-semibold text-[#0051c3] dark:text-blue-400 cursor-pointer"
                  >
                    {assignTargetIds.length === levels.length ? 'Tout décocher' : 'Tout cocher'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto">
                  {levels.map((lvl) => {
                    const checked = assignTargetIds.includes(lvl.id);
                    return (
                      <label
                        key={lvl.id}
                        className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                          checked
                            ? isBlack
                              ? 'bg-blue-950/40 border-blue-500 text-white'
                              : 'bg-blue-50 border-[#0051c3] text-[#0051c3]'
                            : tk.cardMuted
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAssignTargetIds((prev) =>
                              prev.includes(lvl.id)
                                ? prev.filter((id) => id !== lvl.id)
                                : [...prev, lvl.id]
                            )
                          }
                          className="accent-[#0051c3]"
                        />
                        <span className="truncate">{lvl.name}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignModalSubject(null)}
                    className={`h-8 px-3.5 rounded-lg text-xs ${tk.btnSecondary}`}
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={busy || assignTargetIds.length === 0}
                    onClick={handleConfirmAssignSubject}
                    className={`h-8 px-4 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>Appliquer</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Drawer Assistant IA */}
        <SchoolStructureAiDrawer
          open={aiDrawerOpen}
          onClose={() => setAiDrawerOpen(false)}
          schoolId={school.id}
          schoolName={school.name}
          academicYear={school.activeAcademicYear}
          onApplied={onRefresh}
        />
      </div>
    );
  }

  // ============================================================================
  // RENDER MODE 2 : PARAMÈTRES & ÉQUIPE ADMINISTRATIVE
  // ============================================================================
  return (
    <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
      <NoteFlowSectionHeader
        title="Paramètres & Équipe"
        schoolName={school.name}
        academicYear={school.activeAcademicYear}
        onOpenMobileMenu={onOpenMobileMenu}
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 max-w-5xl">
        {feedback && (
          <div
            className={`p-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
              feedback.type === 'ok'
                ? isBlack
                  ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : isBlack
                ? 'bg-rose-950/40 border-rose-800 text-rose-200'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Fiche établissement */}
        <form onSubmit={handleSaveSettings} className={`rounded-xl border overflow-hidden ${tk.card}`}>
          <div className={`px-5 py-3.5 border-b flex items-center justify-between ${tk.border}`}>
            <div>
              <h2 className={`text-sm font-bold ${tk.heading}`}>Identité de l&apos;établissement</h2>
              <p className={`text-xs ${tk.muted}`}>
                Code établissement : <span className="font-mono font-bold">{school.schoolCode}</span>
              </p>
            </div>
            {canEdit && (
              <button
                type="submit"
                disabled={busy}
                className={`h-8 px-4 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Enregistrer</span>
              </button>
            )}
          </div>

          <div className="p-5 grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-8">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Nom officiel</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Sigle</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editShortName}
                onChange={(e) => setEditShortName(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Année scolaire active</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editYear}
                onChange={(e) => setEditYear(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs font-mono ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Code Ministère / État</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editMinistryCode}
                onChange={(e) => setEditMinistryCode(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs font-mono ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Barème</label>
              <select
                disabled={!canEdit}
                value={editScale}
                onChange={(e) => setEditScale(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              >
                <option value="20">Sur 20</option>
                <option value="10">Sur 10</option>
                <option value="100">Sur 100</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Ville</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editCity}
                onChange={(e) => setEditCity(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Pays</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editCountry}
                onChange={(e) => setEditCountry(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Direction régionale / District</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editDistrict}
                onChange={(e) => setEditDistrict(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-6">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Devise</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editMotto}
                onChange={(e) => setEditMotto(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-3">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Téléphone</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>
            <div className="sm:col-span-3">
              <label className={`block text-xs font-semibold mb-1 ${tk.text}`}>Email officiel</label>
              <input
                type="email"
                disabled={!canEdit}
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className={`w-full h-9 px-3 rounded-lg text-xs ${tk.input}`}
              />
            </div>

            {/* Logo & Couleur */}
            <div className="sm:col-span-6 flex items-center gap-3">
              {editLogoBase64 || school.logoUrl ? (
                <img
                  src={editLogoBase64 || resolveNoteFlowMediaUrl(school.logoUrl)}
                  alt="Logo"
                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                />
              ) : (
                <div
                  className="w-11 h-11 rounded-lg flex items-center justify-center text-white font-bold text-sm"
                  style={{ backgroundColor: editBrandColor }}
                >
                  {(editShortName || editName || 'EC').slice(0, 2).toUpperCase()}
                </div>
              )}
              {canEdit && (
                <label className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer ${tk.btnSecondary}`}>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Changer le logo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') setEditLogoBase64(reader.result);
                      };
                      reader.readAsDataURL(f);
                    }}
                  />
                </label>
              )}
            </div>

            <div className="sm:col-span-6 flex items-center gap-2 flex-wrap">
              {SCHOOL_BRAND_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => setEditBrandColor(c.hex)}
                  style={{ backgroundColor: c.hex }}
                  className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${
                    editBrandColor === c.hex ? 'ring-2 ring-offset-1 ring-blue-500' : 'opacity-80'
                  }`}
                >
                  {editBrandColor === c.hex && <Check className="w-3 h-3 text-white stroke-[3]" />}
                </button>
              ))}
            </div>
          </div>
        </form>

        {/* Équipe administrative RBAC */}
        <div className={`rounded-xl border overflow-hidden ${tk.card}`}>
          <div className={`px-5 py-3.5 border-b flex items-center justify-between ${tk.border}`}>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
              <div>
                <h2 className={`text-sm font-bold ${tk.heading}`}>
                  Équipe administrative ({workspace?.members.length || 0})
                </h2>
                <p className={`text-xs ${tk.muted}`}>
                  Directeur (total), Censeur (structure, profs & validation), Secrétaire (exports & consultation)
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {isDirector && (
              <form onSubmit={handleInviteMember} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Email du compte StudyCloud du collaborateur"
                  className={`flex-1 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as SchoolAdminRole)}
                  className={`h-9 px-3 rounded-lg text-xs ${tk.input}`}
                >
                  <option value="censor">Censeur</option>
                  <option value="secretary">Secrétaire</option>
                  <option value="director">Co-Directeur</option>
                </select>
                <button
                  type="submit"
                  disabled={busy || !inviteEmail.trim()}
                  className={`h-9 px-4 rounded-lg text-xs flex items-center justify-center gap-1.5 ${tk.btnPrimary}`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Ajouter</span>
                </button>
              </form>
            )}

            <div className={`divide-y border rounded-lg overflow-hidden ${tk.border} ${tk.divide}`}>
              {(workspace?.members || []).map((m) => {
                const isOwner = m.userId === school.ownerUserId;
                return (
                  <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className={`text-xs font-bold truncate ${tk.heading}`}>{m.name}</div>
                      <div className={`text-[11px] truncate ${tk.muted}`}>{m.email}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isDirector && !isOwner ? (
                        <>
                          <select
                            value={m.role}
                            onChange={async (e) => {
                              await updateSchoolMemberRole(school.id, m.id, e.target.value as SchoolAdminRole);
                              onRefresh();
                            }}
                            className={`h-7 px-2 rounded-md text-xs ${tk.input}`}
                          >
                            <option value="director">Directeur</option>
                            <option value="censor">Censeur</option>
                            <option value="secretary">Secrétaire</option>
                          </select>
                          <button
                            type="button"
                            onClick={async () => {
                              await removeSchoolMember(school.id, m.id);
                              onRefresh();
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${tk.cardMuted}`}>
                          {formatRoleLabelFr(m.role)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Zone suppression (Directeur uniquement) */}
        {isDirector && (
          <div className={`rounded-xl border p-5 flex flex-wrap items-center justify-between gap-3 ${tk.card}`}>
            <div>
              <h3 className={`text-xs font-bold text-rose-600 dark:text-rose-400`}>
                Supprimer cet espace établissement
              </h3>
              <p className={`text-xs mt-0.5 ${tk.muted}`}>
                Action irréversible : supprime la structure, les professeurs et les relevés archivés de cette école.
              </p>
            </div>
            {confirmDeleteOpen ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className={`h-8 px-3 rounded-lg text-xs ${tk.btnSecondary}`}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDeleteSchool}
                  className={`h-8 px-3.5 rounded-lg text-xs ${tk.btnDanger}`}
                >
                  Confirmer la suppression
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className={`h-8 px-3.5 rounded-lg text-xs ${tk.btnDanger}`}
              >
                Supprimer l&apos;école
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
