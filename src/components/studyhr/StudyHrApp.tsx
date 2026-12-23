import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderOpen,
  HelpCircle,
  Layers,
  LayoutDashboard,
  LogOut,
  Maximize2,
  Megaphone,
  Menu,
  Minimize2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ROLE_LABELS_FR,
  type AxioAiProposedAction,
  type StudyHrOrganization,
  type StudyHrSection,
  type StudyHrWorkspacePayload,
} from './types';
import { StudyHr3DIcon } from './StudyHr3DIcon';
import {
  Field,
  hrBtnPrimary,
  hrBtnSecondary,
  hrInputClass,
  HrModal,
} from './StudyHrUi';
import { StudyHrDashboardView } from './StudyHrDashboardView';
import { StudyHrOrgAndPeopleView } from './StudyHrOrgAndPeopleView';
import { StudyHrTimeAndLeavesView } from './StudyHrTimeAndLeavesView';
import { StudyHrTalentsAndPayrollView } from './StudyHrTalentsAndPayrollView';
import { StudyHrAnalyticsAdminView } from './StudyHrAnalyticsAdminView';
import { StudyHrSectionsAndFilesView } from './StudyHrSectionsAndFilesView';
import { StudyHrEntryView } from './StudyHrEntryView';
import { StudyHrEmployeePortal } from './StudyHrEmployeePortal';
import { StudyHrAiChatView } from './StudyHrAiChatView';
import { StudyHrGuideView } from './StudyHrGuideView';
import { DelmasRobot } from '../DelmasRobot';
import { AiBreathingLoader } from '../AiBreathingLoader';
import {
  buildUserScopedAiKey,
  getRunningTaskCount,
  getSessionAppSection,
  setSessionAppSection,
  subscribeAiScope,
} from '../../services/aiBackgroundSessionStore';
import { studyHrApi } from '../../services/studyHrApi';
import { useAuth } from '../../context/AuthContext';
import { useStudyCloudTheme } from '../../utils/studyCloudTheme';
import {
  resetViewerExpand,
  setViewerExpandLevel,
  useViewerExpandLevel,
} from '../../utils/viewerExpandManager';
import { getWorkerApiUrl } from '../../services/api';
import { isWallpaperAvatarPollution } from '../../utils/wallpaperHelper';
import proLogo from '../../assets/pro-logo.jpg';

interface StudyHrAppProps {
  user?: { id?: string; email?: string; name?: string; avatar_url?: string } | null;
  onBack: () => void;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
}

interface NavGroup {
  id: string;
  label: string;
  items: Array<{
    id: StudyHrSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    hidden?: boolean;
  }>;
}

function normalizeLookup(val: string | undefined | null): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export const StudyHrApp: React.FC<StudyHrAppProps> = ({ user, onBack, onOpenPricing }) => {
  const auth = useAuth();
  const viewerExpandLevel = useViewerExpandLevel();
  const { isDark, toggleDark } = useStudyCloudTheme();

  // Plein écran automatique à l'entrée (comme MaintPro) + réinitialisation propre à la sortie
  useEffect(() => {
    setViewerExpandLevel(2);
    return () => {
      resetViewerExpand();
    };
  }, []);

  const [orgs, setOrgs] = useState<StudyHrOrganization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('');
  const [workspace, setWorkspace] = useState<StudyHrWorkspacePayload | null>(null);
  const [face, setFace] = useState<'loading' | 'entry' | 'company' | 'employee'>('loading');
  const [entryMode, setEntryMode] = useState<'choose' | 'create' | 'join'>('choose');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const axioSectionKey = buildUserScopedAiKey('axio', auth.user?.id);
  const [section, setSection] = useState<StudyHrSection>(
    () => (getSessionAppSection(axioSectionKey) as StudyHrSection) || 'dashboard'
  );
  const activeAxioOrgId = workspace?.organization.id || activeOrgId || '';
  const axioAiScopeKey = activeAxioOrgId ? buildUserScopedAiKey(`axio:${activeAxioOrgId}`, auth.user?.id) : '';
  const [axioAiRunningCount, setAxioAiRunningCount] = useState<number>(() =>
    axioAiScopeKey ? getRunningTaskCount(axioAiScopeKey) : 0
  );
  useEffect(() => {
    setSessionAppSection(axioSectionKey, section);
  }, [axioSectionKey, section]);
  useEffect(() => {
    if (!axioAiScopeKey) {
      setAxioAiRunningCount(0);
      return;
    }
    setAxioAiRunningCount(getRunningTaskCount(axioAiScopeKey));
    return subscribeAiScope(axioAiScopeKey, () => {
      setAxioAiRunningCount(getRunningTaskCount(axioAiScopeKey));
    });
  }, [axioAiScopeKey]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('all');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Recherche globale filtrée par permissions
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ type: string; id: string; title: string; subtitle: string; section: string }>>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  // Notifications, Quick Add, Profil & Nouvelle Organisation
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [newOrgBusy, setNewOrgBusy] = useState(false);
  const [newOrgForm, setNewOrgForm] = useState({
    name: '',
    legalName: '',
    country: "Côte d'Ivoire",
    city: 'Abidjan',
    currency: 'XOF',
    timezone: 'Africa/Abidjan',
    matriculePrefix: 'EMP',
  });

  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const quickAddRef = useRef<HTMLDivElement>(null);

  // Avatar StudyCloud cohérent avec MaintPro / Espace Cloud Pro
  const displayName = user?.name || auth.user?.name || 'Utilisateur';
  const accountEmail = user?.email || auth.user?.email || '';
  const defaultProfileLogo = proLogo;

  const resolvedAvatarUrl = useMemo(() => {
    const raw = (auth.user?.avatar_url || user?.avatar_url || '').trim();
    if (!raw || isWallpaperAvatarPollution(raw)) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(raw)) return raw;
    if (raw.startsWith('/')) return `${getWorkerApiUrl().replace(/\/+$/, '')}${raw}`;
    return '';
  }, [auth.user?.avatar_url, user?.avatar_url]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [resolvedAvatarUrl]);

  const effectiveAvatarSrc = !avatarLoadError && resolvedAvatarUrl ? resolvedAvatarUrl : defaultProfileLogo;

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (profileOpen && profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (quickAddOpen && quickAddRef.current && !quickAddRef.current.contains(target)) {
        setQuickAddOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [profileOpen, notifOpen, quickAddOpen]);

  // Toast
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const showToast = useCallback((msg: string, tone: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 4200);
  }, []);

  const loadWorkspace = useCallback(async (tenantId: string, preferredFace?: 'company' | 'employee') => {
    if (!tenantId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const ws = await studyHrApi.getWorkspace(tenantId);
      setWorkspace(ws);
      if (ws.myRole === 'employee') {
        setFace('employee');
      } else if (preferredFace) {
        setFace(preferredFace);
      } else {
        setFace('company');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Pas de connexion internet ou service momentanément indisponible.');
    } finally {
      setLoading(false);
    }
  }, []);

  const bootstrap = useCallback(async (preferredOrgId?: string, preferredFace?: 'company' | 'employee') => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await studyHrApi.listOrganizations();
      const list = res.organizations || [];
      setOrgs(list);
      if (list.length > 0) {
        const stored = preferredOrgId || localStorage.getItem('studyhr_last_org_id');
        const chosenOrg = list.find((o) => o.id === stored) || list[0];
        setActiveOrgId(chosenOrg.id);
        localStorage.setItem('studyhr_last_org_id', chosenOrg.id);
        const initialFace = chosenOrg.myRole === 'employee' ? 'employee' : (preferredFace || 'company');
        await loadWorkspace(chosenOrg.id, initialFace);
      } else {
        setWorkspace(null);
        setEntryMode('choose');
        setFace('entry');
        setLoading(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Pas de connexion internet ou service momentanément indisponible.');
      setLoading(false);
    }
  }, [loadWorkspace]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Recherche globale débouncée
  useEffect(() => {
    if (!activeOrgId || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await studyHrApi.search(activeOrgId, searchQuery.trim());
        setSearchResults(res.results || []);
        setSearchOpen(true);
      } catch {
        setSearchResults([]);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [activeOrgId, searchQuery]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgForm.name.trim()) return;
    setNewOrgBusy(true);
    try {
      const created = await studyHrApi.createOrganization(newOrgForm);
      localStorage.setItem('studyhr_last_org_id', created.id);
      setNewOrgOpen(false);
      setNewOrgForm({ name: '', legalName: '', country: "Côte d'Ivoire", city: 'Abidjan', currency: 'XOF', timezone: 'Africa/Abidjan', matriculePrefix: 'EMP' });
      showToast(`Entreprise « ${created.name} » créée et prête.`, 'success');
      await bootstrap();
    } catch (err: any) {
      showToast(err?.message || 'Création impossible.', 'error');
    } finally {
      setNewOrgBusy(false);
    }
  };

  // ==================== EXÉCUTION CONFIRMÉE DES ACTIONS PROPOSÉES PAR L'ASSISTANT IA ====================
  const handleExecuteAiActions = useCallback(
    async (
      actions: AxioAiProposedAction[]
    ): Promise<Array<{ action: AxioAiProposedAction; ok: boolean; message: string; targetSection?: StudyHrSection }>> => {
      if (!workspace) {
        return actions.map((action) => ({
          action,
          ok: false,
          message: 'Aucun espace entreprise actif.',
        }));
      }
      const tenantId = workspace.organization.id;
      const results: Array<{ action: AxioAiProposedAction; ok: boolean; message: string; targetSection?: StudyHrSection }> = [];

      // Maps de résolution (workspace existant + éléments créés dans le même lot)
      const sectionByName = new Map<string, string>();
      const sectionById = new Set<string>();
      for (const d of workspace.departments) {
        sectionByName.set(normalizeLookup(d.name), d.id);
        if (d.code) sectionByName.set(normalizeLookup(d.code), d.id);
        sectionById.add(d.id);
      }

      const employeeByLookup = new Map<string, string>();
      const employeeById = new Set<string>();
      for (const e of workspace.employees) {
        employeeById.add(e.id);
        employeeByLookup.set(normalizeLookup(`${e.firstName} ${e.lastName}`), e.id);
        employeeByLookup.set(normalizeLookup(`${e.lastName} ${e.firstName}`), e.id);
        if (e.matricule) employeeByLookup.set(normalizeLookup(e.matricule), e.id);
        if (e.email) employeeByLookup.set(normalizeLookup(e.email), e.id);
      }

      const leaveTypeByName = new Map<string, string>();
      for (const lt of workspace.leaveTypes) {
        leaveTypeByName.set(normalizeLookup(lt.name), lt.id);
        if (lt.code) leaveTypeByName.set(normalizeLookup(lt.code), lt.id);
      }

      const resolveSectionId = (id?: string, name?: string): string | null => {
        if (id && sectionById.has(id)) return id;
        const key = normalizeLookup(name);
        if (!key) return null;
        if (sectionByName.has(key)) return sectionByName.get(key) || null;
        for (const [k, v] of sectionByName.entries()) {
          if (k.includes(key) || key.includes(k)) return v;
        }
        return null;
      };

      const resolveEmployeeId = (id?: string, name?: string, matricule?: string): string | null => {
        if (id && employeeById.has(id)) return id;
        const mKey = normalizeLookup(matricule);
        if (mKey && employeeByLookup.has(mKey)) return employeeByLookup.get(mKey) || null;
        const nKey = normalizeLookup(name);
        if (!nKey) return null;
        if (employeeByLookup.has(nKey)) return employeeByLookup.get(nKey) || null;
        for (const [k, v] of employeeByLookup.entries()) {
          if (k.includes(nKey) || nKey.includes(k)) return v;
        }
        return null;
      };

      const resolveLeaveTypeId = (id?: string, name?: string): string | null => {
        if (id && workspace.leaveTypes.some((lt) => lt.id === id)) return id;
        const key = normalizeLookup(name);
        if (!key) return workspace.leaveTypes[0]?.id || null;
        if (leaveTypeByName.has(key)) return leaveTypeByName.get(key) || null;
        for (const [k, v] of leaveTypeByName.entries()) {
          if (k.includes(key) || key.includes(k)) return v;
        }
        return workspace.leaveTypes[0]?.id || null;
      };

      let anySucceeded = false;

      for (const action of actions) {
        const p = action.payload || {};
        try {
          switch (action.type) {
            case 'CREATE_SECTION': {
              const parentDepartmentId =
                resolveSectionId(p.parentDepartmentId, p.parentSectionName) || null;
              const created = await studyHrApi.createDepartment(tenantId, {
                name: p.name,
                code: p.code,
                color: p.color,
                parentDepartmentId,
              });
              sectionById.add(created.id);
              sectionByName.set(normalizeLookup(p.name), created.id);
              if (p.code) sectionByName.set(normalizeLookup(p.code), created.id);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Section « ${p.name} » créée.`,
                targetSection: 'sections',
              });
              break;
            }
            case 'UPDATE_SECTION': {
              const targetId = resolveSectionId(p.id, p.targetName || p.name);
              if (!targetId) throw new Error(`Section « ${p.targetName || p.id || ''} » introuvable.`);
              const parentDepartmentId =
                p.parentDepartmentId !== undefined || p.parentSectionName !== undefined
                  ? resolveSectionId(p.parentDepartmentId, p.parentSectionName)
                  : undefined;
              await studyHrApi.updateDepartment(tenantId, targetId, {
                ...(p.name ? { name: p.name } : {}),
                ...(p.code !== undefined ? { code: p.code } : {}),
                ...(p.color !== undefined ? { color: p.color } : {}),
                ...(parentDepartmentId !== undefined ? { parentDepartmentId } : {}),
              });
              if (p.name) sectionByName.set(normalizeLookup(p.name), targetId);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Section « ${p.name || p.targetName} » mise à jour.`,
                targetSection: 'sections',
              });
              break;
            }
            case 'DELETE_SECTION': {
              const targetId = resolveSectionId(p.id, p.name);
              if (!targetId) throw new Error(`Section « ${p.name || p.id || ''} » introuvable.`);
              await studyHrApi.deleteDepartment(tenantId, targetId);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Section « ${p.name || targetId} » supprimée.`,
                targetSection: 'sections',
              });
              break;
            }
            case 'CREATE_EMPLOYEE': {
              const departmentId = resolveSectionId(p.departmentId, p.sectionName);
              const created = await studyHrApi.createEmployee(tenantId, {
                firstName: p.firstName,
                lastName: p.lastName,
                jobTitle: p.jobTitle,
                email: p.email,
                phone: p.phone,
                status: p.status || 'active',
                hireDate: p.hireDate,
                departmentId,
                workMode: p.workMode || 'onsite',
                baseSalary: p.baseSalary,
                generateAccessCode: Boolean(p.generateAccessCode),
              });
              employeeById.add(created.id);
              employeeByLookup.set(normalizeLookup(`${p.firstName} ${p.lastName}`), created.id);
              if (created.matricule) employeeByLookup.set(normalizeLookup(created.matricule), created.id);
              const codeInfo = created.initialAccessCode?.code
                ? ` · Code d'accès : ${created.initialAccessCode.code}`
                : '';
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `${p.firstName} ${p.lastName} enregistré (${created.matricule})${codeInfo}.`,
                targetSection: 'employees',
              });
              break;
            }
            case 'UPDATE_EMPLOYEE': {
              const empId = resolveEmployeeId(p.id, p.employeeName, p.matricule);
              if (!empId) throw new Error(`Employé « ${p.employeeName || p.matricule || p.id || ''} » introuvable.`);
              const departmentId =
                p.departmentId || p.sectionName ? resolveSectionId(p.departmentId, p.sectionName) : undefined;
              await studyHrApi.updateEmployee(tenantId, empId, {
                ...(p.firstName ? { firstName: p.firstName } : {}),
                ...(p.lastName ? { lastName: p.lastName } : {}),
                ...(p.jobTitle ? { jobTitle: p.jobTitle } : {}),
                ...(p.email ? { email: p.email } : {}),
                ...(p.phone ? { phone: p.phone } : {}),
                ...(p.status ? { status: p.status } : {}),
                ...(departmentId !== undefined ? { departmentId } : {}),
                ...(p.baseSalary !== undefined ? { baseSalary: p.baseSalary } : {}),
                changeReason: p.changeReason || 'Mise à jour validée via Assistant Axio',
              });
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Fiche de ${p.employeeName || empId} mise à jour.`,
                targetSection: 'employees',
              });
              break;
            }
            case 'DELETE_EMPLOYEE': {
              const empId = resolveEmployeeId(p.id, p.employeeName, p.matricule);
              if (!empId) throw new Error(`Employé « ${p.employeeName || p.matricule || p.id || ''} » introuvable.`);
              await studyHrApi.deleteEmployee(tenantId, empId);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Fiche de ${p.employeeName || empId} supprimée.`,
                targetSection: 'employees',
              });
              break;
            }
            case 'RECORD_ATTENDANCE': {
              const empId =
                resolveEmployeeId(p.employeeId, p.employeeName) || workspace.myEmployeeId || null;
              if (!empId) throw new Error(`Employé « ${p.employeeName || ''} » introuvable pour le pointage.`);
              const rec = await studyHrApi.recordAttendance(tenantId, {
                employeeId: empId,
                eventType: p.eventType,
                workDate: p.workDate,
                note: p.note,
                isHrBackup: p.isHrBackup !== false,
              });
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Pointage enregistré (${rec.localTime || rec.workDate}).`,
                targetSection: 'attendance',
              });
              break;
            }
            case 'UPDATE_ATTENDANCE_POLICY': {
              await studyHrApi.updateAttendancePolicy(tenantId, p);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: 'Horaires et plages de pointage mis à jour.',
                targetSection: 'attendance',
              });
              break;
            }
            case 'CREATE_LEAVE_TYPE': {
              const created = await studyHrApi.createLeaveType(tenantId, p);
              leaveTypeByName.set(normalizeLookup(p.name), created.id);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Type de congé « ${p.name} » créé.`,
                targetSection: 'leaves',
              });
              break;
            }
            case 'CREATE_LEAVE_REQUEST': {
              const empId =
                resolveEmployeeId(p.employeeId, p.employeeName) || workspace.myEmployeeId || null;
              if (!empId) throw new Error(`Employé « ${p.employeeName || ''} » introuvable.`);
              const leaveTypeId = resolveLeaveTypeId(p.leaveTypeId, p.leaveTypeName);
              if (!leaveTypeId) throw new Error('Aucun type de congé configuré dans l’entreprise.');
              const created = await studyHrApi.submitLeaveRequest(tenantId, {
                employeeId: empId,
                leaveTypeId,
                startDate: p.startDate,
                endDate: p.endDate,
                reason: p.reason || 'Demande enregistrée via Assistant Axio',
              });
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Demande de congé créée (${created.daysCount} jour(s)).`,
                targetSection: 'leaves',
              });
              break;
            }
            case 'DECIDE_LEAVE_REQUEST': {
              await studyHrApi.decideLeaveRequest(tenantId, p.id, p.decision, p.comment);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Décision enregistrée (${p.decision === 'approved' ? 'Approuvée' : p.decision === 'rejected' ? 'Refusée' : 'Complément demandé'}).`,
                targetSection: 'leaves',
              });
              break;
            }
            case 'CREATE_HOLIDAY': {
              await studyHrApi.createHoliday(tenantId, p);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Jour férié « ${p.name} » ajouté.`,
                targetSection: 'leaves',
              });
              break;
            }
            case 'CREATE_CONTRACT': {
              const empId = resolveEmployeeId(p.employeeId, p.employeeName);
              if (!empId) throw new Error(`Employé « ${p.employeeName || ''} » introuvable.`);
              await studyHrApi.createContract(tenantId, {
                employeeId: empId,
                contractType: p.contractType || 'CDI',
                title: p.title,
                startDate: p.startDate,
                endDate: p.endDate,
                workHoursPerWeek: p.workHoursPerWeek || 40,
                workLocation: p.workLocation,
                salaryGross: p.salaryGross,
              });
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Contrat « ${p.title} » enregistré.`,
                targetSection: 'documents',
              });
              break;
            }
            case 'SAVE_PAYROLL_VARIABLE': {
              const empId = resolveEmployeeId(p.employeeId, p.employeeName);
              if (!empId) throw new Error(`Employé « ${p.employeeName || ''} » introuvable.`);
              await studyHrApi.upsertPayroll(tenantId, {
                employeeId: empId,
                periodMonth: p.periodMonth,
                baseSalary: p.baseSalary,
                bonusAmount: p.bonusAmount,
                allowanceAmount: p.allowanceAmount,
                overtimeAmount: p.overtimeAmount,
                deductionAmount: p.deductionAmount,
                notes: p.notes,
              });
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Paie ${p.periodMonth} enregistrée pour ${p.employeeName || empId}.`,
                targetSection: 'payroll',
              });
              break;
            }
            case 'CREATE_ANNOUNCEMENT': {
              const targetDepartmentId =
                p.targetScope === 'section'
                  ? resolveSectionId(p.targetDepartmentId, p.sectionName)
                  : null;
              const targetEmployeeId =
                p.targetScope === 'employee'
                  ? resolveEmployeeId(p.targetEmployeeId, p.employeeName)
                  : null;
              const created = await studyHrApi.createAnnouncement(tenantId, {
                title: p.title,
                message: p.message,
                kind: p.kind || 'info',
                targetScope: p.targetScope || 'all',
                targetDepartmentId,
                targetEmployeeId,
                eventDate: p.eventDate,
                eventTime: p.eventTime,
                location: p.location,
              });
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Annonce « ${p.title} » publiée (${created.notifiedCount} notification(s)).`,
                targetSection: 'announcements',
              });
              break;
            }
            case 'DELETE_ANNOUNCEMENT': {
              const ann =
                workspace.announcements.find((a) => a.id === p.id) ||
                workspace.announcements.find((a) => normalizeLookup(a.title) === normalizeLookup(p.title));
              if (!ann) throw new Error(`Annonce « ${p.title || p.id || ''} » introuvable.`);
              await studyHrApi.deleteAnnouncement(tenantId, ann.id);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Annonce « ${ann.title} » supprimée.`,
                targetSection: 'announcements',
              });
              break;
            }
            case 'CREATE_CALENDAR_EVENT': {
              await studyHrApi.createCalendarEvent(tenantId, p);
              anySucceeded = true;
              results.push({
                action,
                ok: true,
                message: `Événement « ${p.title} » ajouté au calendrier.`,
                targetSection: 'dashboard',
              });
              break;
            }
            default:
              results.push({
                action,
                ok: false,
                message: 'Type d’action non reconnu.',
              });
          }
        } catch (err: any) {
          results.push({
            action,
            ok: false,
            message: err?.message || 'Exécution impossible pour cette action.',
          });
        }
      }

      if (anySucceeded) {
        await loadWorkspace(tenantId);
      }

      return results;
    },
    [workspace, loadWorkspace]
  );

  const pendingLeavesCount = useMemo(
    () => (workspace?.leaveRequests || []).filter((l) => l.status === 'pending').length,
    [workspace]
  );
  const unreadNotifsCount = useMemo(
    () => (workspace?.notifications || []).filter((n) => !n.isRead).length,
    [workspace]
  );

  const navGroups: NavGroup[] = useMemo(() => {
    const perms = workspace?.permissions;
    return [
      {
        id: 'gestion',
        label: 'GESTION',
        items: [
          { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'sections', label: 'Sections & Catégories', icon: <Layers className="w-4 h-4" /> },
          { id: 'employees', label: 'Employés & Stagiaires', icon: <Users className="w-4 h-4" /> },
          {
            id: 'announcements',
            label: 'Annonces & Convocations',
            icon: <Megaphone className="w-4 h-4" />,
            badge: (workspace?.announcements?.length || 0) > 0 ? workspace?.announcements.length : undefined,
          },
        ],
      },
      {
        id: 'quotidien',
        label: 'SUIVI QUOTIDIEN',
        items: [
          { id: 'attendance', label: 'Présences & Horaires', icon: <Clock className="w-4 h-4" /> },
          { id: 'leaves', label: 'Congés & Permissions', icon: <Calendar className="w-4 h-4" />, badge: pendingLeavesCount || undefined },
          { id: 'payroll', label: 'Salaires & Paie', icon: <Wallet className="w-4 h-4" />, hidden: !perms?.canViewPayroll },
        ],
      },
      {
        id: 'fichiers',
        label: 'FICHIERS & OUTILS',
        items: [
          { id: 'documents', label: 'Fichiers & Contrats', icon: <FolderOpen className="w-4 h-4" /> },
          { id: 'ai_assistant', label: 'Assistant IA', icon: <DelmasRobot size={18} variant="blue" floating /> },
          { id: 'guide', label: 'Guide d’utilisation', icon: <HelpCircle className="w-4 h-4" /> },
        ],
      },
      {
        id: 'admin',
        label: 'ADMINISTRATION',
        items: [
          { id: 'users_roles', label: 'Responsables & Accès', icon: <UserCog className="w-4 h-4" /> },
          { id: 'settings_audit', label: 'Paramètres & Journal', icon: <Settings className="w-4 h-4" /> },
        ],
      },
    ];
  }, [workspace, pendingLeavesCount]);

  const handleSelectSection = (sec: StudyHrSection) => {
    const redirectMap: Partial<Record<StudyHrSection, StudyHrSection>> = {
      alerts: 'leaves',
      departments: 'sections',
      teams: 'sections',
      org_chart: 'sections',
      positions: 'sections',
      companies: 'settings_audit',
      contracts: 'documents',
      lifecycle: 'employees',
      schedules: 'attendance',
      overtime: 'attendance',
      leave_balances: 'leaves',
      recruitment: 'employees',
      performance: 'employees',
      skills_training: 'employees',
      reports: 'payroll',
      workflows: 'settings_audit',
      my_space: 'dashboard',
    };
    setSection(redirectMap[sec] || sec);
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setQuickAddOpen(false);
  };

  // ==================== CHARGEMENT INITIAL (ACCÈS DIRECT SANS ÉCRAN D'ENTRÉE POUR LES UTILISATEURS DÉJÀ LIÉS) ====================
  if (face === 'loading') {
    return (
      <div className="studyhr-shell w-full h-full flex flex-col overflow-hidden bg-[#050817]">
        <header className="h-14 px-3.5 sm:px-6 border-b border-[#293451] bg-[#090E22] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                resetViewerExpand();
                onBack();
              }}
              className={hrBtnSecondary}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Retour</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <StudyHr3DIcon size={28} />
              <span className="text-base font-bold tracking-tight text-[#F4F6FF] whitespace-nowrap">
                Ax<span className="text-[#435BFF]">io</span>
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleDark}
              title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setViewerExpandLevel(viewerExpandLevel >= 2 ? 1 : 2)}
              title={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran (masquer la barre latérale StudyCloud)'}
              aria-label={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran'}
              className="hidden sm:inline-flex w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white items-center justify-center cursor-pointer"
            >
              {viewerExpandLevel >= 2 ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
            <img
              src={effectiveAvatarSrc}
              alt={displayName}
              onError={(e) => {
                if (resolvedAvatarUrl && !avatarLoadError) {
                  setAvatarLoadError(true);
                } else if (e.currentTarget.src !== defaultProfileLogo) {
                  e.currentTarget.src = defaultProfileLogo;
                }
              }}
              className="w-7 h-7 rounded-md object-cover border border-[#293451] bg-white shrink-0"
            />
          </div>
        </header>
        <div className="flex-1 flex items-center justify-center p-6">
          {loading ? (
            <div className="text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#090E22] border border-[#293451] flex items-center justify-center">
                <RefreshCw className="w-5 h-5 text-[#435BFF] animate-spin" />
              </div>
              <div className="text-sm font-medium text-[#F4F6FF]">Ouverture de votre espace Axio...</div>
              <p className="text-xs text-[#6E7CA0]">Vérification de votre entreprise et de vos accès.</p>
            </div>
          ) : (
            <div className="max-w-md w-full rounded-2xl bg-[#090E22] border border-[#293451] p-6 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-xl bg-[#10172D] border border-[#293451] flex items-center justify-center text-[#8DA0FF]">
                <WifiOff className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#F4F6FF]">Pas de connexion pour le moment</h2>
                <p className="text-xs text-[#A3AEC7] leading-relaxed">
                  {errorMsg || 'Connexion impossible. Vérifiez votre connexion internet puis réessayez.'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button type="button" onClick={onBack} className={hrBtnSecondary}>
                  Retour
                </button>
                <button type="button" onClick={() => bootstrap()} className={hrBtnPrimary}>
                  Réessayer
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== FACE 0 : ÉCRAN D'ENTRÉE (UNIQUEMENT 1ère VISITE OU CHANGEMENT VOLONTAIRE) ====================
  if (face === 'entry') {
    return (
      <StudyHrEntryView
        user={user}
        existingOrgs={orgs}
        initialMode={entryMode}
        errorMsg={errorMsg}
        onRetry={() => bootstrap()}
        onBack={() => {
          if (workspace) {
            setFace(workspace.myRole === 'employee' ? 'employee' : 'company');
          } else {
            onBack();
          }
        }}
        onSelectExistingOrg={async (org, targetFace) => {
          setActiveOrgId(org.id);
          localStorage.setItem('studyhr_last_org_id', org.id);
          setSelectedSiteId('all');
          await loadWorkspace(org.id, org.myRole === 'employee' ? 'employee' : targetFace);
        }}
        onCreatedOrg={async (tenantId, name) => {
          localStorage.setItem('studyhr_last_org_id', tenantId);
          showToast(`Espace entreprise « ${name} » créé et prêt.`, 'success');
          await bootstrap(tenantId, 'company');
        }}
        onJoinedCompany={async (tenantId, organizationName, employeeName) => {
          localStorage.setItem('studyhr_last_org_id', tenantId);
          showToast(`Bienvenue ${employeeName} ! Vous êtes connecté à ${organizationName}.`, 'success');
          await bootstrap(tenantId, 'employee');
        }}
      />
    );
  }

  // ==================== FACE 2 : PORTAIL EMPLOYÉ / STAGIAIRE ====================
  if (workspace && (face === 'employee' || workspace.myRole === 'employee')) {
    return (
      <StudyHrEmployeePortal
        user={user}
        workspace={workspace}
        orgs={orgs}
        canSwitchToCompanyFace={workspace.myRole !== 'employee'}
        loading={loading}
        toast={toast}
        onDismissToast={() => setToast(null)}
        onBack={onBack}
        onRefresh={() => loadWorkspace(workspace.organization.id, 'employee')}
        onToast={showToast}
        onSwitchToCompanyFace={() => setFace('company')}
        onOpenSpaceSwitcher={() => {
          setEntryMode('choose');
          setFace('entry');
        }}
      />
    );
  }

  // ==================== CONTENU SIDEBAR RÉUTILISABLE ====================
  const renderSidebarNav = (isDrawer = false) => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-3.5 border-b border-[#293451] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <StudyHr3DIcon size={30} />
          {(!sidebarCollapsed || isDrawer) && (
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-[#F4F6FF] leading-none">
                Ax<span className="text-[#435BFF]">io</span>
              </div>
              <div className="text-[10px] text-[#6E7CA0] truncate mt-0.5">
                {workspace?.organization.name || 'Gestion d’entreprise'}
              </div>
            </div>
          )}
        </div>
        {isDrawer ? (
          <button type="button" onClick={() => setMobileMenuOpen(false)} className="w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="w-7 h-7 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
            title={sidebarCollapsed ? 'Déplier le menu' : 'Replier le menu'}
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto studyhr-scroll px-2.5 py-3 space-y-3" aria-label="Navigation Axio">
        {navGroups.map((group) => {
          const visibleItems = group.items.filter((i) => !i.hidden);
          if (visibleItems.length === 0) return null;
          const isGroupCollapsed = Boolean(collapsedGroups[group.id]) && !sidebarCollapsed;
          return (
            <div key={group.id} className="space-y-1">
              {(!sidebarCollapsed || isDrawer) && (
                <button
                  type="button"
                  onClick={() => setCollapsedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                  className="w-full px-2 py-1 flex items-center justify-between text-[10px] font-semibold tracking-wider text-[#6E7CA0] hover:text-[#A3AEC7] cursor-pointer"
                >
                  <span>{group.label}</span>
                  {isGroupCollapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              )}
              {!isGroupCollapsed && (
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const active = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectSection(item.id)}
                        title={sidebarCollapsed && !isDrawer ? item.label : undefined}
                        className={`relative w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#435BFF] text-white shadow-sm'
                            : 'text-[#A3AEC7] hover:bg-[#10172D] hover:text-[#F4F6FF]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="shrink-0">{item.icon}</span>
                          {(!sidebarCollapsed || isDrawer) && <span className="truncate">{item.label}</span>}
                        </div>
                        {(!sidebarCollapsed || isDrawer) && item.id === 'ai_assistant' && axioAiRunningCount > 0 && (
                          <span
                            className="inline-flex items-center gap-1.5 shrink-0"
                            title={`${axioAiRunningCount} tâche(s) IA en cours en arrière-plan`}
                          >
                            <AiBreathingLoader size="sm" tone={active ? 'white' : 'indigo'} />
                            {axioAiRunningCount > 1 && (
                              <span className={`text-[10px] font-bold tabular-nums ${active ? 'text-white' : 'text-[#8DA0FF]'}`}>
                                {axioAiRunningCount}
                              </span>
                            )}
                          </span>
                        )}
                        {sidebarCollapsed && !isDrawer && item.id === 'ai_assistant' && axioAiRunningCount > 0 && (
                          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-400 ai-breathe-core" />
                        )}
                        {(!sidebarCollapsed || isDrawer) && item.badge ? (
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${active ? 'bg-white/20 text-white' : 'bg-[#435BFF]/20 text-[#8DA0FF]'}`}>
                            {item.badge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Pied sidebar : Portail employé (si lié) + Changer d'espace + Retour */}
      <div className="p-2.5 border-t border-[#293451] shrink-0 space-y-1.5">
        {workspace?.myEmployeeId && (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setFace('employee');
            }}
            className="w-full flex items-center justify-center gap-2 h-9 px-2.5 rounded-lg bg-[#435BFF]/15 hover:bg-[#435BFF]/25 border border-[#435BFF]/40 text-xs font-medium text-[#8DA0FF] hover:text-white transition-colors cursor-pointer"
            title="Ouvrir mon portail personnel"
          >
            <UserCheck className="w-3.5 h-3.5 shrink-0" />
            {(!sidebarCollapsed || isDrawer) && <span>Mon portail employé</span>}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setEntryMode('choose');
            setFace('entry');
          }}
          className="w-full flex items-center justify-center gap-2 h-8 px-2.5 rounded-lg bg-[#10172D] hover:bg-[#151E38] border border-[#293451] text-[11px] font-medium text-[#A3AEC7] hover:text-white transition-colors cursor-pointer"
          title="Créer ou rejoindre une entreprise"
        >
          <Building2 className="w-3.5 h-3.5 shrink-0" />
          {(!sidebarCollapsed || isDrawer) && <span>Changer / Rejoindre</span>}
        </button>
        <button
          type="button"
          onClick={() => {
            resetViewerExpand();
            onBack();
          }}
          className="w-full flex items-center justify-center gap-2 h-9 px-2.5 rounded-lg bg-[#10172D] hover:bg-[#151E38] border border-[#293451] text-xs font-medium text-[#A3AEC7] hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          {(!sidebarCollapsed || isDrawer) && <span>Retour au menu</span>}
        </button>
      </div>
    </div>
  );

  const isAiSection = section === 'ai_assistant';

  // ==================== SHELL PRINCIPAL DESKTOP + TABLETTE + MOBILE ====================
  return (
    <div className="studyhr-shell w-full h-full flex overflow-hidden">
      {/* Sidebar Desktop */}
      <aside
        className={`hidden lg:flex flex-col bg-[#090E22] border-r border-[#293451] shrink-0 h-full transition-all duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {renderSidebarNav(false)}
      </aside>

      {/* Drawer Mobile / Tablette */}
      {mobileMenuOpen && (
        <div
          className={`fixed inset-x-0 top-0 ${
            viewerExpandLevel >= 3
              ? 'bottom-0'
              : 'bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0'
          } z-[110] lg:hidden flex`}
        >
          <div className="w-[265px] max-w-[85vw] bg-[#090E22] border-r border-[#293451] h-full shadow-2xl">
            {renderSidebarNav(true)}
          </div>
          <button type="button" onClick={() => setMobileMenuOpen(false)} className="flex-1 bg-black/65" aria-label="Fermer le menu" />
        </div>
      )}

      {/* Colonne principale : Topbar + Contenu */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[#050817]">
        {/* Topbar compacte harmonisée MaintPro */}
        <header className="h-14 px-2.5 sm:px-5 bg-[#090E22] border-b border-[#293451] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#10172D] border border-[#293451] text-[#F4F6FF] flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Ouvrir la navigation"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Sélecteur d'organisation + site */}
            <div className="hidden sm:flex items-center gap-1.5">
              <select
                value={activeOrgId}
                onChange={async (e) => {
                  const val = e.target.value;
                  if (val === '__new__') {
                    setNewOrgOpen(true);
                    return;
                  }
                  if (val === '__join__') {
                    setEntryMode('join');
                    setFace('entry');
                    return;
                  }
                  const targetOrg = orgs.find((o) => o.id === val);
                  setActiveOrgId(val);
                  localStorage.setItem('studyhr_last_org_id', val);
                  setSelectedSiteId('all');
                  await loadWorkspace(val, targetOrg?.myRole === 'employee' ? 'employee' : 'company');
                }}
                aria-label="Organisation active"
                className="h-8 px-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-xs font-medium text-[#F4F6FF] max-w-[180px]"
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}{o.myRole === 'employee' ? ' (Employé)' : ''}
                  </option>
                ))}
                <option value="__new__">+ Nouvelle entreprise</option>
                <option value="__join__">Rejoindre avec un code employé</option>
              </select>

              {workspace && workspace.sites.length > 1 && (
                <select
                  value={selectedSiteId}
                  onChange={(e) => setSelectedSiteId(e.target.value)}
                  aria-label="Filtrer par site"
                  className="h-8 px-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-xs text-[#A3AEC7] max-w-[135px]"
                >
                  <option value="all">Tous les sites</option>
                  {workspace.sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Barre de recherche globale */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-[#6E7CA0] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
              placeholder="Rechercher employé, matricule, section..."
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#050817] border border-[#293451] text-xs text-[#F4F6FF] placeholder-[#6E7CA0] focus:outline-none focus:border-[#435BFF]"
            />
            {searchOpen && searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-10 z-50 rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl p-1.5 max-h-72 overflow-y-auto">
                {searchResults.map((r) => (
                  <button
                    key={`${r.type}_${r.id}`}
                    type="button"
                    onClick={() => handleSelectSection(r.section as StudyHrSection)}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F4F6FF] truncate">{r.title}</div>
                      <div className="text-[11px] text-[#6E7CA0] truncate">{r.subtitle}</div>
                    </div>
                    <span className="text-[10px] uppercase text-[#8DA0FF] shrink-0">{r.type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Actions droites Topbar */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Bouton Ajouter rapide */}
            <div ref={quickAddRef} className="relative">
              <button
                type="button"
                onClick={() => setQuickAddOpen((v) => !v)}
                className="h-8 px-2 sm:px-2.5 rounded-lg bg-[#435BFF] hover:bg-[#5268FF] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                title="Création rapide"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Ajouter</span>
              </button>
              {quickAddOpen && (
                <div className="absolute right-0 top-10 z-50 w-56 rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl p-1.5 space-y-0.5 text-xs">
                  <button type="button" onClick={() => handleSelectSection('sections')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Nouvelle section / catégorie</button>
                  <button type="button" onClick={() => handleSelectSection('employees')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Nouvel employé / stagiaire</button>
                  <button type="button" onClick={() => handleSelectSection('announcements')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Envoyer une annonce / convocation</button>
                  <button type="button" onClick={() => handleSelectSection('documents')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Importer un fichier / contrat</button>
                  <button type="button" onClick={() => handleSelectSection('leaves')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Enregistrer un congé</button>
                </div>
              )}
            </div>

            {/* Guide d'utilisation */}
            <button
              type="button"
              onClick={() => handleSelectSection('guide')}
              title="Guide d'utilisation Axio"
              aria-label="Guide d'utilisation"
              className={`inline-flex items-center gap-1 h-8 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                section === 'guide'
                  ? 'bg-[#435BFF] border-[#435BFF] text-white'
                  : 'bg-[#10172D] border-[#293451] text-[#A3AEC7] hover:text-white'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Guide</span>
            </button>

            {/* Bouton Sombre / Clair synchronisé avec StudyCloud */}
            <button
              type="button"
              onClick={toggleDark}
              title={isDark ? 'Passer en mode clair (synchronisé avec StudyCloud)' : 'Passer en mode sombre (synchronisé avec StudyCloud)'}
              aria-label={isDark ? 'Mode clair' : 'Mode sombre'}
              className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white text-xs font-medium transition-colors cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              )}
              <span className="hidden xl:inline">{isDark ? 'Clair' : 'Sombre'}</span>
            </button>

            {/* Rafraîchir */}
            <button
              type="button"
              onClick={() => activeOrgId && loadWorkspace(activeOrgId)}
              className="hidden sm:flex w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white items-center justify-center cursor-pointer"
              title="Actualiser"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-3.5 h-3.5" />
                {unreadNotifsCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#F16B78] text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadNotifsCount}
                  </span>
                )}
              </button>
              {notifOpen && workspace && (
                <div className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-[60px] sm:top-10 z-50 sm:w-88 rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F4F6FF]">
                      Notifications ({workspace.notifications.length})
                    </span>
                    <div className="flex items-center gap-2">
                      {unreadNotifsCount > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await studyHrApi.markNotificationsRead(workspace.organization.id);
                            await loadWorkspace(workspace.organization.id);
                          }}
                          className="text-[11px] font-medium text-[#8DA0FF] hover:text-[#F4F6FF] cursor-pointer"
                        >
                          Tout lu
                        </button>
                      )}
                      {workspace.notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await studyHrApi.clearAllNotifications(workspace.organization.id);
                            showToast('Toutes vos notifications ont été supprimées.', 'info');
                            await loadWorkspace(workspace.organization.id);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F16B78]/15 hover:bg-[#F16B78]/25 border border-[#F16B78]/35 text-[11px] font-semibold text-[#F16B78] cursor-pointer"
                          title="Supprimer toutes vos notifications"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Tout effacer</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto studyhr-scroll space-y-1.5">
                    {workspace.notifications.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0] py-4 text-center">Aucune notification.</p>
                    ) : (
                      workspace.notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs ${
                            n.isRead ? 'bg-[#050817] border-[#293451]/60' : 'bg-[#10172D] border-[#435BFF]/40'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              handleSelectSection(n.linkSection);
                            }}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="font-semibold text-[#F4F6FF]">{n.title}</div>
                            <div className="text-[11px] text-[#A3AEC7] mt-0.5">{n.body}</div>
                          </button>
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await studyHrApi.deleteNotification(workspace.organization.id, n.id);
                              await loadWorkspace(workspace.organization.id);
                            }}
                            title="Supprimer cette notification"
                            aria-label="Supprimer cette notification"
                            className="shrink-0 w-7 h-7 rounded-md bg-[#151E38] hover:bg-[#F16B78]/20 border border-[#293451] text-[#A3AEC7] hover:text-[#F16B78] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Retour StudyCloud (harmonisé MaintPro) */}
            <button
              type="button"
              onClick={() => {
                resetViewerExpand();
                onBack();
              }}
              title="Retour à StudyCloud"
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">StudyCloud</span>
            </button>

            {/* Bouton Zoom / Plein écran (masque ou réaffiche complètement la barre latérale StudyCloud comme MaintPro) */}
            <button
              type="button"
              onClick={() => setViewerExpandLevel(viewerExpandLevel >= 2 ? 1 : 2)}
              title={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran (masquer la barre latérale StudyCloud)'}
              aria-label={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran'}
              className="hidden sm:inline-flex w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {viewerExpandLevel >= 2 ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            {/* Profil utilisateur StudyCloud (visible sur mobile & desktop avec photo de profil ou logo par défaut) */}
            <div ref={profileRef} className="relative pl-1.5 border-l border-[#293451]">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-1.5 py-0.5 px-1 rounded-lg hover:bg-[#10172D] transition-colors cursor-pointer"
                aria-label="Menu du profil"
              >
                <img
                  src={effectiveAvatarSrc}
                  alt={displayName}
                  onError={(e) => {
                    if (resolvedAvatarUrl && !avatarLoadError) {
                      setAvatarLoadError(true);
                    } else if (e.currentTarget.src !== defaultProfileLogo) {
                      e.currentTarget.src = defaultProfileLogo;
                    }
                  }}
                  className="w-7 h-7 rounded-md object-cover border border-[#293451] dark:border-[#435BFF]/60 bg-white shrink-0"
                />
                <div className="hidden lg:block text-left leading-tight max-w-[110px]">
                  <div className="text-[11.5px] font-semibold text-[#F4F6FF] truncate">{displayName}</div>
                  <div className="text-[10px] text-[#8DA0FF] truncate">
                    {workspace ? ROLE_LABELS_FR[workspace.myRole] : 'Axio'}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-[#6E7CA0] hidden sm:block shrink-0" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-50 w-60 rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl py-1.5 text-xs">
                  <div className="px-3 py-2 border-b border-[#293451] flex items-center gap-2.5">
                    <img
                      src={effectiveAvatarSrc}
                      alt={displayName}
                      onError={(e) => {
                        if (e.currentTarget.src !== defaultProfileLogo) {
                          e.currentTarget.src = defaultProfileLogo;
                        }
                      }}
                      className="w-8 h-8 rounded-md object-cover border border-[#293451] bg-white shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F4F6FF] truncate">{displayName}</div>
                      {accountEmail && (
                        <div className="text-[11px] text-[#A3AEC7] truncate">{accountEmail}</div>
                      )}
                      {workspace && (
                        <div className="text-[10px] text-[#8DA0FF] truncate">{ROLE_LABELS_FR[workspace.myRole]}</div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      handleSelectSection('settings_audit');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#A3AEC7]" />
                    <span>Paramètres entreprise</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      handleSelectSection('guide');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-[#A3AEC7]" />
                    <span>Guide d’utilisation</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      toggleDark();
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setEntryMode('choose');
                      setFace('entry');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
                  >
                    <Building2 className="w-3.5 h-3.5 text-[#A3AEC7]" />
                    <span>Changer / Rejoindre entreprise</span>
                  </button>

                  {auth.logout && (
                    <>
                      <div className="my-1 border-t border-[#293451]" />
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          auth.logout();
                        }}
                        className="w-full px-3 py-2 flex items-center gap-2 text-[#F16B78] hover:bg-[#F16B78]/15 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Déconnexion</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Bandeau Toast */}
        {toast && (
          <div
            className={`mx-4 sm:mx-6 mt-3 px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 shrink-0 ${
              toast.tone === 'error'
                ? 'bg-[#F16B78]/15 border-[#F16B78]/40 text-[#F16B78]'
                : toast.tone === 'success'
                ? 'bg-[#27C58A]/15 border-[#27C58A]/40 text-[#27C58A]'
                : 'bg-[#435BFF]/15 border-[#435BFF]/40 text-[#8DA0FF]'
            }`}
          >
            <span>{toast.msg}</span>
            <button type="button" onClick={() => setToast(null)} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {/* Zone principale : plein cadre pour l'Assistant IA (lift clavier mobile), scrollable pour les autres vues */}
        <main
          className={
            isAiSection
              ? 'flex-1 min-h-0 overflow-hidden axio-native-theme'
              : 'flex-1 overflow-y-auto overflow-x-hidden studyhr-scroll px-3.5 py-4 pb-8 sm:p-6'
          }
        >
          {loading && !workspace ? (
            <div className="h-64 flex items-center justify-center text-xs text-[#A3AEC7]">
              Ouverture de votre espace entreprise...
            </div>
          ) : errorMsg && !workspace ? (
            <div className="max-w-md mx-auto mt-8 rounded-2xl bg-[#090E22] border border-[#293451] p-6 text-center space-y-3.5">
              <div className="w-12 h-12 mx-auto rounded-xl bg-[#10172D] border border-[#293451] flex items-center justify-center text-[#8DA0FF]">
                <WifiOff className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#F4F6FF]">Pas de connexion pour le moment</h2>
                <p className="text-xs text-[#A3AEC7] leading-relaxed">{errorMsg}</p>
              </div>
              <button type="button" onClick={() => bootstrap()} className={hrBtnPrimary}>Réessayer</button>
            </div>
          ) : workspace ? (
            <>
              {section === 'dashboard' && (
                <StudyHrDashboardView
                  workspace={workspace}
                  userName={displayName}
                  selectedSiteId={selectedSiteId}
                  onNavigate={handleSelectSection}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {(section === 'sections' || section === 'announcements' || section === 'documents') && (
                <StudyHrSectionsAndFilesView
                  section={section}
                  workspace={workspace}
                  onNavigate={handleSelectSection}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {section === 'employees' && (
                <StudyHrOrgAndPeopleView
                  section="employees"
                  workspace={workspace}
                  selectedSiteId={selectedSiteId}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {(section === 'attendance' || section === 'leaves') && (
                <StudyHrTimeAndLeavesView
                  section={section}
                  workspace={workspace}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {section === 'payroll' && (
                <StudyHrTalentsAndPayrollView
                  section="payroll"
                  workspace={workspace}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {section === 'ai_assistant' && (
                <StudyHrAiChatView
                  tenantId={workspace.organization.id}
                  workspace={workspace}
                  onExecuteProposedActions={handleExecuteAiActions}
                  onNavigate={handleSelectSection}
                  onOpenPricing={onOpenPricing}
                  onToast={showToast}
                />
              )}

              {section === 'guide' && (
                <div className="axio-native-theme">
                  <StudyHrGuideView
                    organizationName={workspace.organization.name}
                    onNavigate={handleSelectSection}
                  />
                </div>
              )}

              {(section === 'users_roles' || section === 'settings_audit') && (
                <StudyHrAnalyticsAdminView
                  section={section}
                  workspace={workspace}
                  userName={displayName}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Modale nouvelle organisation (multi-entreprises) */}
      <HrModal open={newOrgOpen} onClose={() => setNewOrgOpen(false)} title="Créer une nouvelle entreprise">
        <form onSubmit={handleCreateOrg} className="space-y-3">
          <Field label="Nom de l'entreprise" required>
            <input required value={newOrgForm.name} onChange={(e) => setNewOrgForm({ ...newOrgForm, name: e.target.value })} className={hrInputClass} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pays"><input value={newOrgForm.country} onChange={(e) => setNewOrgForm({ ...newOrgForm, country: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Devise"><input value={newOrgForm.currency} onChange={(e) => setNewOrgForm({ ...newOrgForm, currency: e.target.value })} className={hrInputClass} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewOrgOpen(false)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" disabled={newOrgBusy} className={hrBtnPrimary}>Créer</button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};

export default StudyHrApp;
