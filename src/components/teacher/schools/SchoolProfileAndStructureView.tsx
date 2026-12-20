import React, { useState, useEffect } from 'react';
import {
  Building2,
  Layers,
  Users,
  Save,
  Upload,
  Trash2,
  Plus,
  Check,
  Copy,
  Shield,
  BookOpen,
  Calendar,
  GraduationCap,
  AlertTriangle,
} from 'lucide-react';
import {
  SchoolWorkspaceShell,
  fileToBase64,
  formatSchoolRoleLabel,
} from './SchoolWorkspaceShell';
import {
  updateSchoolSpace,
  deleteSchoolSpace,
  addSchoolStructureItems,
  deleteSchoolStructureItem,
  addSchoolMember,
  updateSchoolMemberRole,
  removeSchoolMember,
  resolveNoteFlowMediaUrl,
  type SchoolWorkspaceResponse,
  type SchoolAdminRole,
} from '../../../services/noteflowSchoolsApi';

const BRAND_COLORS = ['#00313d', '#0f3d56', '#1e3a5f', '#14532d', '#7c2d12', '#4c1d95', '#1f2937'];

const InnerSchoolProfileAndStructure: React.FC<{
  workspace: SchoolWorkspaceResponse;
  refreshWorkspace: () => Promise<void>;
  refreshSchools: () => Promise<void>;
}> = ({ workspace, refreshWorkspace, refreshSchools }) => {
  const { school, myRole, structure, members } = workspace;
  const canEdit = myRole === 'director' || myRole === 'censor';
  const isDirector = myRole === 'director';

  const [subTab, setSubTab] = useState<'profile' | 'structure' | 'team'>('profile');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Profile form state
  const [name, setName] = useState(school.name);
  const [shortName, setShortName] = useState(school.shortName);
  const [motto, setMotto] = useState(school.motto);
  const [country, setCountry] = useState(school.country);
  const [city, setCity] = useState(school.city);
  const [district, setDistrict] = useState(school.district);
  const [address, setAddress] = useState(school.address);
  const [phone, setPhone] = useState(school.phone);
  const [email, setEmail] = useState(school.email);
  const [ministryCode, setMinistryCode] = useState(school.ministryCode);
  const [activeAcademicYear, setActiveAcademicYear] = useState(school.activeAcademicYear);
  const [gradingScale, setGradingScale] = useState(school.gradingScale);
  const [brandColor, setBrandColor] = useState(school.brandColor);
  const [savingProfile, setSavingProfile] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Structure state
  const [newLevelName, setNewLevelName] = useState('');
  const [newClassName, setNewClassName] = useState('');
  const [selectedLevelId, setSelectedLevelId] = useState('');
  const [newTermName, setNewTermName] = useState('');
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectCoeff, setNewSubjectCoeff] = useState('2');
  const [busyStruct, setBusyStruct] = useState(false);

  // Team state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<SchoolAdminRole>('censor');
  const [busyTeam, setBusyTeam] = useState(false);

  // Delete confirmation
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [deletingSchool, setDeletingSchool] = useState(false);

  useEffect(() => {
    setName(school.name);
    setShortName(school.shortName);
    setMotto(school.motto);
    setCountry(school.country);
    setCity(school.city);
    setDistrict(school.district);
    setAddress(school.address);
    setPhone(school.phone);
    setEmail(school.email);
    setMinistryCode(school.ministryCode);
    setActiveAcademicYear(school.activeAcademicYear);
    setGradingScale(school.gradingScale);
    setBrandColor(school.brandColor);
  }, [school]);

  const levels = structure.filter((s) => s.kind === 'level');
  const classes = structure.filter((s) => s.kind === 'class');
  const terms = structure.filter((s) => s.kind === 'term');
  const subjects = structure.filter((s) => s.kind === 'subject');

  useEffect(() => {
    if (!selectedLevelId && levels[0]?.id) {
      setSelectedLevelId(levels[0].id);
    } else if (selectedLevelId && !levels.some((l) => l.id === selectedLevelId)) {
      setSelectedLevelId(levels[0]?.id || '');
    }
  }, [levels, selectedLevelId]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSavingProfile(true);
    try {
      await updateSchoolSpace(school.id, {
        name: name.trim(),
        shortName: shortName.trim(),
        motto: motto.trim(),
        country: country.trim(),
        city: city.trim(),
        district: district.trim(),
        address: address.trim(),
        phone: phone.trim(),
        email: email.trim(),
        ministryCode: ministryCode.trim(),
        activeAcademicYear: activeAcademicYear.trim(),
        gradingScale,
        brandColor,
      });
      await Promise.all([refreshWorkspace(), refreshSchools()]);
      notify('ok', "Informations de l'établissement enregistrées.");
    } catch (err: any) {
      notify('err', err?.message || 'Erreur lors de la sauvegarde.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canEdit) return;
    if (file.size > 600 * 1024) {
      notify('err', 'Le logo doit faire moins de 600 Ko (PNG, JPG ou WebP).');
      return;
    }
    try {
      const b64 = await fileToBase64(file);
      await updateSchoolSpace(school.id, { logoBase64: b64 });
      await Promise.all([refreshWorkspace(), refreshSchools()]);
      notify('ok', 'Logo officiel mis à jour.');
    } catch (err: any) {
      notify('err', err?.message || 'Erreur de mise à jour du logo.');
    }
  };

  const handleRemoveLogo = async () => {
    if (!canEdit) return;
    try {
      await updateSchoolSpace(school.id, { removeLogo: true });
      await Promise.all([refreshWorkspace(), refreshSchools()]);
      notify('ok', 'Logo supprimé.');
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de supprimer le logo.');
    }
  };

  const handleAddStructure = async (
    items: Array<{ kind: 'level' | 'class' | 'term' | 'subject'; name: string; parentId?: string | null; coefficient?: number | null }>
  ) => {
    if (!canEdit || items.length === 0) return;
    setBusyStruct(true);
    try {
      await addSchoolStructureItems(
        school.id,
        items.map((it) => ({ ...it, academicYear: school.activeAcademicYear }))
      );
      await refreshWorkspace();
      notify('ok', items.length > 1 ? `${items.length} éléments ajoutés à la structure.` : 'Élément ajouté.');
    } catch (err: any) {
      notify('err', err?.message || "Impossible d'ajouter à la structure.");
    } finally {
      setBusyStruct(false);
    }
  };

  const handleDeleteStructure = async (itemId: string) => {
    if (!canEdit) return;
    setBusyStruct(true);
    try {
      await deleteSchoolStructureItem(school.id, itemId);
      await refreshWorkspace();
      notify('ok', 'Élément retiré de la structure.');
    } catch (err: any) {
      notify('err', err?.message || 'Suppression impossible.');
    } finally {
      setBusyStruct(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirector || !inviteEmail.trim()) return;
    setBusyTeam(true);
    try {
      await addSchoolMember(school.id, { email: inviteEmail.trim(), role: inviteRole });
      setInviteEmail('');
      await refreshWorkspace();
      notify('ok', 'Collaborateur ajouté à l’équipe administrative.');
    } catch (err: any) {
      notify('err', err?.message || "Impossible d'ajouter ce collaborateur.");
    } finally {
      setBusyTeam(false);
    }
  };

  const handleRoleUpdate = async (memberId: string, role: SchoolAdminRole) => {
    if (!isDirector) return;
    setBusyTeam(true);
    try {
      await updateSchoolMemberRole(school.id, memberId, role);
      await refreshWorkspace();
      notify('ok', 'Rôle mis à jour.');
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de modifier ce rôle.');
    } finally {
      setBusyTeam(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!isDirector) return;
    setBusyTeam(true);
    try {
      await removeSchoolMember(school.id, memberId);
      await refreshWorkspace();
      notify('ok', 'Collaborateur retiré.');
    } catch (err: any) {
      notify('err', err?.message || 'Suppression impossible.');
    } finally {
      setBusyTeam(false);
    }
  };

  const handleDeleteSchool = async () => {
    if (!isDirector || confirmDeleteText.trim().toLowerCase() !== school.name.trim().toLowerCase()) return;
    setDeletingSchool(true);
    try {
      await deleteSchoolSpace(school.id);
      setConfirmDeleteOpen(false);
      await refreshSchools();
    } catch (err: any) {
      notify('err', err?.message || 'Suppression impossible.');
    } finally {
      setDeletingSchool(false);
    }
  };

  const logoUrl = resolveNoteFlowMediaUrl(school.logoUrl);

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-lg text-sm font-medium border flex items-center justify-between ${
            toast.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{toast.text}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Code Établissement
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="text-lg font-bold font-mono tracking-tight text-slate-900 dark:text-white">
              {school.schoolCode}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(school.schoolCode);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              title="Copier le code école"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Classes configurées
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {classes.length}
            <span className="ml-2 text-xs font-medium text-slate-500">{levels.length} niveau(x)</span>
          </div>
        </div>
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Professeurs actifs
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {workspace.teachers.filter((t) => t.status === 'active').length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Relevés validés
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {workspace.submissions.filter((s) => s.status === 'validated').length}
            <span className="ml-2 text-xs font-medium text-slate-500">
              / {workspace.submissions.length} reçu(s)
            </span>
          </div>
        </div>
      </div>

      {/* Sub-navigation bar */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {[
          { id: 'profile' as const, label: 'Identité & Coordonnées', icon: Building2 },
          { id: 'structure' as const, label: 'Structure scolaire', icon: Layers },
          { id: 'team' as const, label: `Équipe administrative (${members.length})`, icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#00313d] dark:border-teal-400 text-[#00313d] dark:text-teal-300'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PROFILE */}
      {subTab === 'profile' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveProfile}
            className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5"
          >
            {/* Logo row */}
            <div className="flex flex-wrap items-center gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
              <div className="w-16 h-16 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-[#0c141b] flex items-center justify-center shrink-0">
                {logoUrl ? (
                  <img src={logoUrl} alt={school.name} className="w-full h-full object-cover" />
                ) : (
                  <Building2 className="w-7 h-7 text-slate-400" />
                )}
              </div>
              <div className="flex-1 min-w-[200px]">
                <div className="text-sm font-bold text-slate-900 dark:text-white">{school.name}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  PNG, JPG ou WebP — 600 Ko maximum. Stocké dans votre espace StudyCloud.
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Changer le logo
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoChange} />
                    </label>
                    {logoUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Retirer
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">Couleur établissement</div>
                <div className="flex items-center gap-1.5">
                  {BRAND_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setBrandColor(hex)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center ${
                        brandColor === hex ? 'ring-2 ring-offset-2 ring-teal-500' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    >
                      {brandColor === hex && <Check className="w-3.5 h-3.5 text-white" />}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nom officiel de l&apos;établissement
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Sigle</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={shortName}
                  onChange={(e) => setShortName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Année scolaire active
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={activeAcademicYear}
                  onChange={(e) => setActiveAcademicYear(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Barème</label>
                <select
                  disabled={!canEdit}
                  value={gradingScale}
                  onChange={(e) => setGradingScale(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                >
                  <option value={20}>Sur 20 (/20)</option>
                  <option value={10}>Sur 10 (/10)</option>
                  <option value={100}>Sur 100 (/100)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Code Ministère / Immatriculation
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={ministryCode}
                  onChange={(e) => setMinistryCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Pays</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Ville</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Commune / Quartier
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Adresse</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Téléphone</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email officiel</label>
                <input
                  type="email"
                  disabled={!canEdit}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Devise</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={motto}
                  onChange={(e) => setMotto(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] disabled:opacity-60"
                />
              </div>
            </div>

            {canEdit && (
              <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingProfile ? 'Enregistrement...' : 'Enregistrer les modifications'}
                </button>
              </div>
            )}
          </form>

          {isDirector && (
            <div className="bg-white dark:bg-[#101a22] border border-rose-200/80 dark:border-rose-900/60 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Supprimer cet espace établissement
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Action irréversible : supprime les classes, professeurs, liens de dépôt et relevés archivés.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteText('');
                  setConfirmDeleteOpen(true);
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                Supprimer l&apos;espace
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STRUCTURE */}
      {subTab === 'structure' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Niveaux & Classes */}
          <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Niveaux & Classes</h3>
              </div>
              {canEdit && levels.length === 0 && (
                <button
                  type="button"
                  disabled={busyStruct}
                  onClick={() =>
                    handleAddStructure([
                      { kind: 'level', name: '6e' },
                      { kind: 'level', name: '5e' },
                      { kind: 'level', name: '4e' },
                      { kind: 'level', name: '3e' },
                    ])
                  }
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  + Modèle Collège (6e-3e)
                </button>
              )}
            </div>

            {canEdit && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newLevelName}
                  onChange={(e) => setNewLevelName(e.target.value)}
                  placeholder="Nouveau niveau (ex : 6e, 2nde C, Terminale D...)"
                  className="flex-1 px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                />
                <button
                  type="button"
                  disabled={busyStruct || !newLevelName.trim()}
                  onClick={async () => {
                    await handleAddStructure([{ kind: 'level', name: newLevelName.trim() }]);
                    setNewLevelName('');
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}

            {levels.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Ajoutez d&apos;abord vos niveaux (6e, 5e, 2nde...) puis créez les classes correspondantes.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {levels.map((lvl) => (
                    <div
                      key={lvl.id}
                      onClick={() => setSelectedLevelId(lvl.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                        selectedLevelId === lvl.id
                          ? 'bg-[#00313d] text-white border-[#00313d]'
                          : 'bg-slate-50 dark:bg-[#0c141b] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-500'
                      }`}
                    >
                      <span>{lvl.name}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteStructure(lvl.id);
                          }}
                          className="opacity-70 hover:opacity-100"
                          title="Supprimer le niveau"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {selectedLevelId && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Classes du niveau « {levels.find((l) => l.id === selectedLevelId)?.name} »
                    </div>
                    {canEdit && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newClassName}
                          onChange={(e) => setNewClassName(e.target.value)}
                          placeholder="Nom de la classe (ex : 6e A, 6e B...)"
                          className="flex-1 px-3 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        />
                        <button
                          type="button"
                          disabled={busyStruct || !newClassName.trim()}
                          onClick={async () => {
                            await handleAddStructure([
                              { kind: 'class', name: newClassName.trim(), parentId: selectedLevelId },
                            ]);
                            setNewClassName('');
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-50"
                        >
                          Ajouter
                        </button>
                      </div>
                    )}
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {classes.filter((c) => c.parent_id === selectedLevelId).length === 0 ? (
                        <div className="px-3 py-4 text-xs text-slate-500 text-center">Aucune classe dans ce niveau.</div>
                      ) : (
                        classes
                          .filter((c) => c.parent_id === selectedLevelId)
                          .map((cls) => (
                            <div key={cls.id} className="px-3 py-2 flex items-center justify-between text-sm">
                              <span className="font-medium text-slate-800 dark:text-slate-200">{cls.name}</span>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStructure(cls.id)}
                                  className="text-slate-400 hover:text-rose-600 p-1"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Périodes & Matières */}
          <div className="space-y-5">
            {/* Périodes */}
            <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Périodes / Trimestres</h3>
                </div>
                {canEdit && terms.length === 0 && (
                  <button
                    type="button"
                    disabled={busyStruct}
                    onClick={() =>
                      handleAddStructure([
                        { kind: 'term', name: 'Trimestre 1' },
                        { kind: 'term', name: 'Trimestre 2' },
                        { kind: 'term', name: 'Trimestre 3' },
                      ])
                    }
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    + 3 Trimestres
                  </button>
                )}
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTermName}
                    onChange={(e) => setNewTermName(e.target.value)}
                    placeholder="Ex : Trimestre 1, Semestre 2..."
                    className="flex-1 px-3 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                  <button
                    type="button"
                    disabled={busyStruct || !newTermName.trim()}
                    onClick={async () => {
                      await handleAddStructure([{ kind: 'term', name: newTermName.trim() }]);
                      setNewTermName('');
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                  >
                    Ajouter
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {terms.map((t) => (
                  <span
                    key={t.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-700"
                  >
                    {t.name}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleDeleteStructure(t.id)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>

            {/* Matières officielles */}
            <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Matières officielles ({subjects.length})
                  </h3>
                </div>
                {canEdit && subjects.length === 0 && (
                  <button
                    type="button"
                    disabled={busyStruct}
                    onClick={() =>
                      handleAddStructure([
                        { kind: 'subject', name: 'Mathématiques', coefficient: 4 },
                        { kind: 'subject', name: 'Français', coefficient: 3 },
                        { kind: 'subject', name: 'Anglais', coefficient: 2 },
                        { kind: 'subject', name: 'Physique-Chimie', coefficient: 3 },
                        { kind: 'subject', name: 'SVT', coefficient: 2 },
                        { kind: 'subject', name: 'Histoire-Géographie', coefficient: 2 },
                      ])
                    }
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    + Matières classiques
                  </button>
                )}
              </div>

              {canEdit && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubjectName}
                    onChange={(e) => setNewSubjectName(e.target.value)}
                    placeholder="Nom de la matière (ex : Mathématiques)"
                    className="flex-1 px-3 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                  />
                  <input
                    type="number"
                    min="0.5"
                    max="20"
                    step="0.5"
                    value={newSubjectCoeff}
                    onChange={(e) => setNewSubjectCoeff(e.target.value)}
                    title="Coefficient"
                    className="w-20 px-2.5 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={busyStruct || !newSubjectName.trim()}
                    onClick={async () => {
                      await handleAddStructure([
                        {
                          kind: 'subject',
                          name: newSubjectName.trim(),
                          coefficient: Number(newSubjectCoeff) || 1,
                        },
                      ]);
                      setNewSubjectName('');
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
                  >
                    Ajouter
                  </button>
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-72 overflow-y-auto">
                {subjects.length === 0 ? (
                  <div className="px-3 py-4 text-xs text-slate-500 text-center">Aucune matière configurée.</div>
                ) : (
                  subjects.map((subj) => (
                    <div key={subj.id} className="px-3 py-2 flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{subj.name}</span>
                        {subj.coefficient !== null && (
                          <span className="text-[11px] font-mono text-slate-500 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                            Coeff {subj.coefficient}
                          </span>
                        )}
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleDeleteStructure(subj.id)}
                          className="text-slate-400 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ADMIN TEAM */}
      {subTab === 'team' && (
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Administration de l&apos;établissement
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Directeur (contrôle total), Censeur (classes, professeurs, validation et exports), Secrétaire (consultation et exports).
            </p>
          </div>

          {isDirector && (
            <form onSubmit={handleInviteMember} className="flex flex-wrap gap-2.5 p-4 rounded-lg bg-slate-50 dark:bg-[#0c141b] border border-slate-200 dark:border-slate-800">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Email du compte StudyCloud du collaborateur"
                className="flex-1 min-w-[220px] px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101a22]"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as SchoolAdminRole)}
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101a22]"
              >
                <option value="censor">Censeur</option>
                <option value="secretary">Secrétaire</option>
                <option value="director">Co-Directeur</option>
              </select>
              <button
                type="submit"
                disabled={busyTeam}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-50"
              >
                Ajouter
              </button>
            </form>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {members.map((m) => {
              const isOwner = m.userId === school.ownerUserId;
              return (
                <div key={m.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {m.name} {isOwner && <span className="text-xs font-normal text-teal-700 dark:text-teal-400">(Créateur)</span>}
                    </div>
                    <div className="text-xs text-slate-500">{m.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isDirector && !isOwner ? (
                      <>
                        <select
                          value={m.role}
                          disabled={busyTeam}
                          onChange={(e) => handleRoleUpdate(m.id, e.target.value as SchoolAdminRole)}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
                        >
                          <option value="director">Directeur</option>
                          <option value="censor">Censeur</option>
                          <option value="secretary">Secrétaire</option>
                        </select>
                        <button
                          type="button"
                          disabled={busyTeam}
                          onClick={() => handleRemoveMember(m.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          title="Retirer de l'équipe"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800">
                        {formatSchoolRoleLabel(m.role)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {confirmDeleteOpen && (
        <div className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-rose-700 dark:text-rose-400">Confirmer la suppression définitive</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Saisissez le nom exact <strong className="text-slate-900 dark:text-white">{school.name}</strong> pour
              supprimer l&apos;espace et tous ses relevés reçus.
            </p>
            <input
              type="text"
              value={confirmDeleteText}
              onChange={(e) => setConfirmDeleteText(e.target.value)}
              placeholder={school.name}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deletingSchool || confirmDeleteText.trim().toLowerCase() !== school.name.trim().toLowerCase()}
                onClick={handleDeleteSchool}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-40"
              >
                {deletingSchool ? 'Suppression...' : 'Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const SchoolProfileAndStructureView: React.FC = () => {
  return (
    <SchoolWorkspaceShell
      title="Espace Établissement"
      subtitle="Identité officielle, structure pédagogique (niveaux, classes, matières) et équipe administrative."
    >
      {({ workspace, refreshWorkspace, refreshSchools }) => (
        <InnerSchoolProfileAndStructure
          workspace={workspace}
          refreshWorkspace={refreshWorkspace}
          refreshSchools={refreshSchools}
        />
      )}
    </SchoolWorkspaceShell>
  );
};
