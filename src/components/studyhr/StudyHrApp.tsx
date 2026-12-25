import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Building2,
  Calendar,
  CalendarOff,
  CheckCircle2,
  ChevronDown,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Users,
  Wallet,
  X,
  AlertCircle,
  Briefcase,
} from 'lucide-react';
import { studyHrApi } from '../../services/studyHrApi';
import { DelmasRobot } from '../DelmasRobot';
import { ViewerSuperExpandButton } from '../ViewerSuperExpandButton';
import {
  resetViewerExpand,
  setViewerExpandLevel,
  useViewerExpandLevel,
} from '../../utils/viewerExpandManager';
import { StudyHr3DIcon } from './StudyHr3DIcon';
import { AxioOverviewView } from './AxioOverviewView';
import { AxioEmployeesView } from './AxioEmployeesView';
import { AxioLeavesView, AxioPayrollView } from './AxioPayrollAndLeavesView';
import {
  AxioDocumentsVaultView,
  AxioPlanningView,
  AxioRemindersView,
} from './AxioVaultAndPlanningView';
import { AxioCashflowView, AxioContactsView } from './AxioFinanceAndContactsView';
import { AxioSettingsView } from './AxioSettingsView';
import { StudyHrAiChatView, type ActionExecutionResult } from './StudyHrAiChatView';
import { StudyHrDocumentPreviewModal } from './StudyHrDocumentPreviewModal';
import { CompanyLogo, Field, btnPrimary, btnSecondary, inputCls } from './StudyHrUi';
import type {
  AxioAiProposedAction,
  StudyHrDocument,
  StudyHrOrganization,
  StudyHrSection,
  StudyHrWorkspacePayload,
} from './types';

interface StudyHrAppProps {
  user: any;
  onBack: () => void;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
}

interface NavItem {
  id: StudyHrSection;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  isRobot?: boolean;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Pilotage',
    items: [
      { id: 'dashboard', label: "Vue d'ensemble", icon: LayoutDashboard },
      { id: 'ai_assistant', label: 'Assistant IA Delmas', isRobot: true },
    ],
  },
  {
    title: 'Équipe & Paie',
    items: [
      { id: 'employees', label: 'Employés', icon: Users },
      { id: 'payroll', label: 'Salaires & Paie', icon: Wallet },
      { id: 'leaves', label: 'Absences & Congés', icon: CalendarOff },
    ],
  },
  {
    title: 'Finances & Documents',
    items: [
      { id: 'cashflow', label: 'Caisse & Dépenses', icon: Briefcase },
      { id: 'contacts', label: 'Clients & Fournisseurs', icon: Building2 },
      { id: 'documents', label: 'Documents & Reçus', icon: FolderOpen },
    ],
  },
  {
    title: 'Organisation',
    items: [
      { id: 'planning', label: 'Planning & Visites', icon: Calendar },
      { id: 'reminders', label: 'Échéances & Checklists', icon: Bell },
      { id: 'settings', label: 'Paramètres société', icon: Settings },
    ],
  },
];

const ACTIVE_ORG_STORAGE_KEY = 'axio_active_org_id';

function normalizeSection(section: StudyHrSection): StudyHrSection {
  switch (section) {
    case 'dashboard':
    case 'employees':
    case 'payroll':
    case 'leaves':
    case 'cashflow':
    case 'contacts':
    case 'documents':
    case 'planning':
    case 'reminders':
    case 'ai_assistant':
    case 'settings':
      return section;
    case 'sections':
    case 'departments':
    case 'contracts':
      return 'employees';
    case 'settings_audit':
    case 'companies':
      return 'settings';
    default:
      return 'dashboard';
  }
}

export const StudyHrApp: React.FC<StudyHrAppProps> = ({ user, onBack, onOpenPricing }) => {
  const [organizations, setOrganizations] = useState<StudyHrOrganization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<StudyHrWorkspacePayload | null>(null);

  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [section, setSection] = useState<StudyHrSection>('dashboard');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<StudyHrDocument | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);

  // Instant search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  // StudyCloud native fullscreen / zoom level (0 = normal, 1 = sans en-tête, 2 = plein écran desktop, 3 = plein écran mobile)
  const viewerExpandLevel = useViewerExpandLevel();

  useEffect(() => {
    return () => {
      resetViewerExpand();
    };
  }, []);

  const handleExitApp = useCallback(() => {
    resetViewerExpand();
    onBack();
  }, [onBack]);

  // Toast
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' | 'info' } | null>(null);

  // Theme (synced with document.documentElement .dark class)
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  // First-time company creation form (only shown if organizations.length === 0)
  const [setupName, setSetupName] = useState('');
  const [setupCountry, setSetupCountry] = useState("Côte d'Ivoire");
  const [setupCurrency, setSetupCurrency] = useState('XOF');
  const [creatingFirstOrg, setCreatingFirstOrg] = useState(false);

  const notify = useCallback((msg: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next);
      }
      try {
        localStorage.setItem('studycloud_theme', next ? 'dark' : 'light');
      } catch {}
      return next;
    });
  };

  const loadOrganizations = useCallback(async () => {
    setLoadingOrgs(true);
    setLoadError(null);
    try {
      const res = await studyHrApi.listOrganizations();
      // Filter to manager-owned / admin organizations for internal company dashboard
      const allOrgs = res.organizations || [];
      setOrganizations(allOrgs);
      if (allOrgs.length > 0) {
        let savedId: string | null = null;
        try {
          savedId = localStorage.getItem(ACTIVE_ORG_STORAGE_KEY);
        } catch {}
        const preferred =
          allOrgs.find((o) => o.id === activeOrgId) ||
          allOrgs.find((o) => o.id === savedId) ||
          allOrgs.find((o) => o.myRole === 'owner') ||
          allOrgs[0];
        setActiveOrgId(preferred.id);
        try {
          localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, preferred.id);
        } catch {}
      } else {
        setActiveOrgId(null);
        setWorkspace(null);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Impossible de charger votre espace Axio.');
    } finally {
      setLoadingOrgs(false);
    }
  }, [activeOrgId]);

  const loadWorkspace = useCallback(
    async (orgId: string) => {
      setLoadingWorkspace(true);
      setLoadError(null);
      try {
        const data = await studyHrApi.getWorkspace(orgId);
        setWorkspace(data);
      } catch (err: any) {
        setLoadError(err?.message || 'Erreur lors du chargement de la société.');
      } finally {
        setLoadingWorkspace(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadOrganizations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeOrgId) {
      void loadWorkspace(activeOrgId);
    }
  }, [activeOrgId, loadWorkspace]);

  const handleSelectOrganization = (orgId: string) => {
    setActiveOrgId(orgId);
    setSelectedEmployeeId(null);
    setOrgMenuOpen(false);
    try {
      localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, orgId);
    } catch {}
  };

  const handleCreateFirstOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupName.trim()) return;
    setCreatingFirstOrg(true);
    try {
      const created = await studyHrApi.createOrganization({
        name: setupName.trim(),
        country: setupCountry.trim() || "Côte d'Ivoire",
        currency: setupCurrency,
      });
      await loadOrganizations();
      handleSelectOrganization(created.id);
      notify(`Bienvenue dans Axio · ${created.name}`);
    } catch (err: any) {
      notify(err?.message || 'Impossible de créer votre société.', 'error');
    } finally {
      setCreatingFirstOrg(false);
    }
  };

  const handleRefresh = useCallback(async () => {
    if (!activeOrgId) return;
    await loadWorkspace(activeOrgId);
  }, [activeOrgId, loadWorkspace]);

  // Execute AI proposed actions for internal company management
  const handleExecuteAiActions = useCallback(
    async (actions: AxioAiProposedAction[]): Promise<ActionExecutionResult[]> => {
      if (!activeOrgId || !workspace) return [];
      const results: ActionExecutionResult[] = [];
      const findDeptByName = (name?: string) => {
        if (!name) return null;
        const norm = name.trim().toLowerCase();
        return workspace.departments.find((d) => d.name.toLowerCase() === norm || d.name.toLowerCase().includes(norm)) || null;
      };
      const findEmpByName = (name?: string) => {
        if (!name) return null;
        const norm = name.trim().toLowerCase();
        return (
          workspace.employees.find((e) => `${e.firstName} ${e.lastName}`.toLowerCase() === norm) ||
          workspace.employees.find((e) => `${e.firstName} ${e.lastName}`.toLowerCase().includes(norm)) ||
          null
        );
      };

      for (const action of actions) {
        const p = action.payload || {};
        try {
          switch (action.type) {
            case 'CREATE_SECTION': {
              await studyHrApi.createDepartment(activeOrgId, {
                name: p.name,
                code: p.code || String(p.name || 'SRV').slice(0, 3).toUpperCase(),
                color: p.color || '#16242E',
              });
              results.push({ action, ok: true, message: `Service « ${p.name} » créé.`, targetSection: 'employees' });
              break;
            }
            case 'UPDATE_SECTION': {
              const target = workspace.departments.find((d) => d.id === p.id) || findDeptByName(p.targetName);
              if (!target) throw new Error('Service introuvable.');
              await studyHrApi.updateDepartment(activeOrgId, target.id, { name: p.name || target.name, code: p.code || target.code });
              results.push({ action, ok: true, message: `Service mis à jour.`, targetSection: 'employees' });
              break;
            }
            case 'DELETE_SECTION': {
              const target = workspace.departments.find((d) => d.id === p.id) || findDeptByName(p.name);
              if (!target) throw new Error('Service introuvable.');
              await studyHrApi.deleteDepartment(activeOrgId, target.id);
              results.push({ action, ok: true, message: `Service supprimé.`, targetSection: 'employees' });
              break;
            }
            case 'CREATE_EMPLOYEE': {
              const dept = findDeptByName(p.sectionName);
              await studyHrApi.createEmployee(activeOrgId, {
                firstName: p.firstName,
                lastName: p.lastName,
                jobTitle: p.jobTitle || '',
                departmentId: p.departmentId || dept?.id || null,
                status: p.status || 'active',
                email: p.email || '',
                phone: p.phone || '',
                hireDate: p.hireDate || new Date().toISOString().slice(0, 10),
                baseSalary: p.baseSalary ?? null,
              });
              results.push({ action, ok: true, message: `Employé ${p.firstName} ${p.lastName} créé.`, targetSection: 'employees' });
              break;
            }
            case 'UPDATE_EMPLOYEE': {
              const emp = workspace.employees.find((e) => e.id === p.id) || findEmpByName(p.employeeName);
              if (!emp) throw new Error('Employé introuvable.');
              const dept = p.sectionName ? findDeptByName(p.sectionName) : null;
              await studyHrApi.updateEmployee(activeOrgId, emp.id, {
                jobTitle: p.jobTitle ?? emp.jobTitle,
                departmentId: dept ? dept.id : emp.departmentId,
                status: p.status ?? emp.status,
                phone: p.phone ?? emp.phone,
                email: p.email ?? emp.email,
                baseSalary: p.baseSalary !== undefined ? p.baseSalary : emp.baseSalary,
              });
              results.push({ action, ok: true, message: `Dossier de ${emp.firstName} ${emp.lastName} mis à jour.`, targetSection: 'employees' });
              break;
            }
            case 'DELETE_EMPLOYEE': {
              const emp = workspace.employees.find((e) => e.id === p.id) || findEmpByName(p.employeeName);
              if (!emp) throw new Error('Employé introuvable.');
              await studyHrApi.deleteEmployee(activeOrgId, emp.id);
              results.push({ action, ok: true, message: `Employé supprimé.`, targetSection: 'employees' });
              break;
            }
            case 'CREATE_CONTRACT': {
              const emp = workspace.employees.find((e) => e.id === p.employeeId) || findEmpByName(p.employeeName);
              if (!emp) throw new Error('Employé introuvable.');
              await studyHrApi.createContract(activeOrgId, {
                employeeId: emp.id,
                contractType: p.contractType || 'CDI',
                title: p.title || `Contrat ${p.contractType || 'CDI'}`,
                startDate: p.startDate || new Date().toISOString().slice(0, 10),
                endDate: p.endDate || '',
                workHoursPerWeek: p.workHoursPerWeek || 40,
                salaryGross: p.salaryGross ?? emp.baseSalary,
                status: 'active',
              });
              results.push({ action, ok: true, message: `Contrat enregistré.`, targetSection: 'employees' });
              break;
            }
            case 'CREATE_LEAVE_REQUEST': {
              const emp = workspace.employees.find((e) => e.id === p.employeeId) || findEmpByName(p.employeeName);
              if (!emp) throw new Error('Employé introuvable.');
              let lt = workspace.leaveTypes[0];
              if (p.leaveTypeName) {
                const match = workspace.leaveTypes.find((x) => x.name.toLowerCase().includes(String(p.leaveTypeName).toLowerCase()));
                if (match) lt = match;
              }
              let ltId = lt?.id;
              if (!ltId) {
                const created = await studyHrApi.createLeaveType(activeOrgId, { name: p.leaveTypeName || 'Congé', code: 'CG', annualAllowanceDays: 30, paid: true });
                ltId = created.id;
              }
              await studyHrApi.submitLeaveRequest(activeOrgId, {
                employeeId: emp.id,
                leaveTypeId: ltId,
                startDate: p.startDate,
                endDate: p.endDate || p.startDate,
                reason: p.reason || '',
                autoApprove: true,
              });
              results.push({ action, ok: true, message: `Absence enregistrée pour ${emp.firstName}.`, targetSection: 'leaves' });
              break;
            }
            case 'SAVE_PAYROLL_VARIABLE': {
              const emp = workspace.employees.find((e) => e.id === p.employeeId) || findEmpByName(p.employeeName);
              if (!emp) throw new Error('Employé introuvable.');
              await studyHrApi.upsertPayroll(activeOrgId, {
                employeeId: emp.id,
                periodMonth: p.periodMonth || new Date().toISOString().slice(0, 7),
                baseSalary: p.baseSalary ?? emp.baseSalary ?? 0,
                bonusAmount: p.bonusAmount || 0,
                allowanceAmount: p.allowanceAmount || 0,
                overtimeAmount: p.overtimeAmount || 0,
                deductionAmount: p.deductionAmount || 0,
                notes: p.notes || '',
              });
              results.push({ action, ok: true, message: `Paie mise à jour pour ${emp.firstName}.`, targetSection: 'payroll' });
              break;
            }
            case 'CREATE_FINANCE_ENTRY': {
              await studyHrApi.createFinanceEntry(activeOrgId, {
                kind: p.kind === 'income' ? 'income' : 'expense',
                category: p.category || 'Autre',
                title: p.title,
                amount: Number(p.amount || 0),
                entryDate: p.entryDate || new Date().toISOString().slice(0, 10),
                paymentMethod: p.paymentMethod || 'Espèces',
                notes: p.notes || '',
              });
              results.push({ action, ok: true, message: `Mouvement « ${p.title} » enregistré en caisse.`, targetSection: 'cashflow' });
              break;
            }
            case 'CREATE_BUSINESS_CONTACT': {
              await studyHrApi.createBusinessContact(activeOrgId, {
                kind: p.kind === 'supplier' ? 'supplier' : 'client',
                name: p.name,
                companyName: p.companyName || '',
                phone: p.phone || '',
                email: p.email || '',
                address: p.address || '',
                category: p.category || '',
                notes: p.notes || '',
              });
              results.push({ action, ok: true, message: `Contact « ${p.name} » enregistré.`, targetSection: 'contacts' });
              break;
            }
            case 'CREATE_REMINDER': {
              await studyHrApi.createReminderChecklist(activeOrgId, {
                kind: p.kind === 'checklist' ? 'checklist' : 'reminder',
                title: p.title,
                category: p.category || 'Général',
                dueDate: p.dueDate || '',
                priority: p.priority || 'medium',
                notes: p.notes || '',
              });
              results.push({ action, ok: true, message: `Rappel « ${p.title} » créé.`, targetSection: 'reminders' });
              break;
            }
            case 'CREATE_CALENDAR_EVENT': {
              await studyHrApi.createCalendarEvent(activeOrgId, {
                title: p.title,
                eventDate: p.eventDate,
                startTime: p.startTime || '09:00',
                endTime: p.endTime || '10:00',
                category: p.category || 'visit',
                location: p.location || '',
                notes: p.notes || '',
              });
              results.push({ action, ok: true, message: `Activité « ${p.title} » planifiée.`, targetSection: 'planning' });
              break;
            }
            default:
              results.push({ action, ok: false, message: 'Action non prise en charge dans cet espace.' });
          }
        } catch (err: any) {
          results.push({ action, ok: false, message: err?.message || 'Erreur.' });
        }
      }

      await handleRefresh();
      return results;
    },
    [activeOrgId, workspace, handleRefresh]
  );

  // Instant global search results across employees, contacts, documents, planning
  const globalSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!workspace || q.length < 2) return [];
    const hits: Array<{ id: string; title: string; subtitle: string; badge: string; onSelect: () => void }> = [];

    for (const e of workspace.employees) {
      if (`${e.firstName} ${e.lastName} ${e.jobTitle} ${e.matricule} ${e.phone}`.toLowerCase().includes(q)) {
        hits.push({
          id: `emp_${e.id}`,
          title: `${e.firstName} ${e.lastName}`,
          subtitle: e.jobTitle || e.matricule,
          badge: 'Employé',
          onSelect: () => {
            setSelectedEmployeeId(e.id);
            setSection('employees');
          },
        });
      }
      if (hits.length >= 10) break;
    }

    for (const c of workspace.businessContacts || []) {
      if (`${c.name} ${c.companyName} ${c.phone}`.toLowerCase().includes(q)) {
        hits.push({
          id: `con_${c.id}`,
          title: c.name,
          subtitle: c.companyName || (c.kind === 'client' ? 'Client' : 'Fournisseur'),
          badge: c.kind === 'client' ? 'Client' : 'Fournisseur',
          onSelect: () => setSection('contacts'),
        });
      }
      if (hits.length >= 10) break;
    }

    for (const d of workspace.documents) {
      if (`${d.title} ${d.fileName} ${d.category}`.toLowerCase().includes(q)) {
        hits.push({
          id: `doc_${d.id}`,
          title: d.title,
          subtitle: `${d.category} · ${d.fileName}`,
          badge: 'Document',
          onSelect: () => setPreviewDoc(d),
        });
      }
      if (hits.length >= 10) break;
    }

    return hits;
  }, [workspace, searchQuery]);

  const activeNavTitle = useMemo(() => {
    for (const g of NAV_GROUPS) {
      const item = g.items.find((i) => i.id === section);
      if (item) return item.label;
    }
    return 'Axio';
  }, [section]);

  // 1. Loading screen (strictly fits parent host height)
  if (loadingOrgs) {
    return (
      <div className="h-full w-full flex-1 min-h-0 bg-[#F4F3EE] dark:bg-[#0B1116] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-[#6E7781] dark:text-[#8B9BB0]">
          <StudyHr3DIcon size={46} />
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#16242E] dark:text-[#D6A75E]" />
            <p className="text-[13px] font-medium">Ouverture de votre tableau de bord Axio…</p>
          </div>
        </div>
      </div>
    );
  }

  // 2. Clean 1-step company creation if user has 0 organizations
  if (!activeOrgId && organizations.length === 0) {
    return (
      <div className="h-full w-full flex-1 min-h-0 bg-[#F4F3EE] dark:bg-[#0B1116] text-[#14181F] dark:text-[#F2F5F8] flex flex-col overflow-hidden">
        <header className="px-4 sm:px-6 h-14 border-b border-[#E4E1D8] dark:border-[#1E2B38] bg-white dark:bg-[#141E28] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={handleExitApp} className={btnSecondary}>
              <ArrowLeft className="w-3.5 h-3.5" />
              Retour
            </button>
            <StudyHr3DIcon size={28} />
            <span className="font-bold text-[15px] tracking-[-0.02em]">Axio</span>
            <span className="text-[12px] text-[#6E7781] dark:text-[#8B9BB0] hidden sm:inline">
              · Tableau de bord Entreprise
            </span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 rounded-lg border border-[#E4E1D8] dark:border-[#243446] flex items-center justify-center text-[#6E7781] dark:text-[#8B9BB0] hover:bg-[#F4F3EE] dark:hover:bg-[#192532]"
            title="Changer de thème"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center p-5">
          <div className="w-full max-w-md bg-white dark:bg-[#141E28] border border-[#E4E1D8] dark:border-[#223040] rounded-2xl p-6 sm:p-7 shadow-sm space-y-5">
            <div className="flex items-center gap-3">
              <StudyHr3DIcon size={44} className="shrink-0" />
              <div>
                <h1 className="text-[18px] font-bold tracking-[-0.02em]">Créer mon espace entreprise</h1>
                <p className="text-[12.5px] text-[#6E7781] dark:text-[#8B9BB0]">
                  Employés, salaires, caisse, reçus, clients et planning dans un seul endroit.
                </p>
              </div>
            </div>

            {loadError && (
              <div className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#3A1619] text-[#B91C1C] dark:text-[#FCA5A5] text-[12.5px]">
                {loadError}
              </div>
            )}

            <form onSubmit={handleCreateFirstOrganization} className="space-y-4">
              <Field label="Nom de votre société" required>
                <input
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  required
                  placeholder="Ex: DKD Technologies, Atelier Horizon..."
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Pays">
                  <input value={setupCountry} onChange={(e) => setSetupCountry(e.target.value)} className={inputCls} />
                </Field>
                <Field label="Devise">
                  <select value={setupCurrency} onChange={(e) => setSetupCurrency(e.target.value)} className={inputCls}>
                    <option value="XOF">XOF (FCFA)</option>
                    <option value="XAF">XAF (FCFA)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="USD">USD ($)</option>
                    <option value="MAD">MAD</option>
                    <option value="GNF">GNF</option>
                  </select>
                </Field>
              </div>
              <button type="submit" disabled={creatingFirstOrg} className={`${btnPrimary} w-full py-2.5`}>
                {creatingFirstOrg ? 'Création en cours...' : 'Ouvrir mon tableau de bord Axio'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const currentOrgSummary = workspace?.organization || organizations.find((o) => o.id === activeOrgId) || null;

  // Sidebar content reused for desktop + mobile drawer (modern executive navy palette, zero bottom clipping)
  const renderSidebarContent = () => (
    <div className="flex flex-col h-full min-h-0 bg-gradient-to-b from-[#0E1A2B] via-[#122238] to-[#0B1524] border-r border-[#1F3552] text-[#EDF3FA]">
      {/* Brand + Company Switcher */}
      <div className="px-3.5 pt-3.5 pb-3 border-b border-[#1E334E] shrink-0">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <StudyHr3DIcon size={34} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-[15px] font-extrabold tracking-[-0.02em] text-white leading-none">
                Axio
              </div>
              <div className="text-[11px] text-[#8EA7C4] mt-0.5 truncate">
                Gestion Entreprise
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#9CB3CC] hover:bg-white/10 hover:text-white"
            aria-label="Fermer le menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Company switcher dropdown with Company Logo */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOrgMenuOpen((v) => !v)}
            className="w-full px-2.5 py-2 rounded-xl bg-[#182B42]/90 hover:bg-[#1E3552] border border-[#2B4668] flex items-center justify-between gap-2 text-left transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CompanyLogo
                name={currentOrgSummary?.name || 'Ma société'}
                logoUrl={currentOrgSummary?.logoUrl}
                size="xs"
                darkSurface
              />
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-white truncate">
                  {currentOrgSummary?.name || 'Ma société'}
                </div>
                <div className="text-[10.5px] text-[#8EA7C4] truncate">
                  {currentOrgSummary?.currency || 'XOF'} · Direction interne
                </div>
              </div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[#8EA7C4] shrink-0" />
          </button>

          {orgMenuOpen && (
            <div className="absolute left-0 right-0 mt-1.5 z-40 bg-[#13243B] border border-[#2B4668] rounded-xl shadow-2xl py-1.5">
              {organizations.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => handleSelectOrganization(o.id)}
                  className={`w-full text-left px-3 py-2 text-[12.5px] flex items-center justify-between gap-2 hover:bg-white/10 ${
                    o.id === activeOrgId ? 'font-bold text-[#F3CA7A]' : 'text-[#D6E2F0]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CompanyLogo name={o.name} logoUrl={o.logoUrl} size="xs" darkSurface />
                    <span className="truncate">{o.name}</span>
                  </div>
                  {o.id === activeOrgId && <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] shrink-0" />}
                </button>
              ))}
              <div className="border-t border-[#223957] mt-1 pt-1 px-2">
                <button
                  type="button"
                  onClick={() => {
                    setOrgMenuOpen(false);
                    setSection('settings');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-md text-[12px] font-semibold text-[#F3CA7A] hover:bg-white/10 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Logo & Paramètres / Nouvelle société
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-3.5">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#7292B5]">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-all ${
                      active
                        ? 'bg-gradient-to-r from-[#233F61] to-[#1B3350] text-white font-semibold border border-[#E2B86B]/40 shadow-sm'
                        : 'text-[#C6D6E8] font-medium border border-transparent hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    {item.isRobot ? (
                      <span className="w-5 h-5 flex items-center justify-center shrink-0">
                        <DelmasRobot size={20} variant="blue" floating />
                      </span>
                    ) : (
                      Icon && (
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[#E2B86B]' : 'text-[#84A2C2]'
                          }`}
                        />
                      )
                    )}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Utility Footer (compact & 100% visible inside host viewport) */}
      <div className="px-3 py-2.5 border-t border-[#1E334E] bg-[#0A1320]/60 space-y-1 shrink-0">
        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-[#C6D6E8] hover:bg-white/[0.08] hover:text-white transition-colors"
        >
          <span className="flex items-center gap-2">
            {isDark ? <Sun className="w-3.5 h-3.5 text-[#E2B86B]" /> : <Moon className="w-3.5 h-3.5 text-[#93B4D8]" />}
            {isDark ? 'Mode clair' : 'Mode sombre'}
          </span>
          <span className="text-[10.5px] text-[#7C9BBF]">{isDark ? 'Sombre' : 'Clair'}</span>
        </button>
        <button
          type="button"
          onClick={handleExitApp}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-[#C6D6E8] hover:bg-white/[0.08] hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#84A2C2]" />
          Retour à StudyCloud
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-full w-full flex-1 min-h-0 flex bg-[#F4F3EE] dark:bg-[#0B1116] text-[#14181F] dark:text-[#F2F5F8] overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[262px] shrink-0 h-full min-h-0">{renderSidebarContent()}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-[110] lg:hidden bg-black/50 backdrop-blur-[1px] flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-[278px] max-w-[85vw] h-full shadow-2xl">{renderSidebarContent()}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col h-full min-h-0 overflow-hidden">
        {/* Top Utility Bar */}
        <header className="h-12 sm:h-14 px-3 sm:px-5 bg-white dark:bg-[#101821] border-b border-[#E4E1D8] dark:border-[#1E2B38] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#0F1E32] text-white flex items-center justify-center shrink-0 hover:bg-[#192F4B]"
              aria-label="Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="lg:hidden shrink-0 flex items-center">
              <StudyHr3DIcon size={24} />
            </span>
            <span className="text-[13.5px] sm:text-[14px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
              {activeNavTitle}
            </span>
          </div>

          {/* Instant Global Search */}
          <div className="relative flex-1 max-w-md hidden sm:block">
            <Search className="w-3.5 h-3.5 text-[#8B95A1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              placeholder="Rechercher un employé, client, document…"
              className={`${inputCls} pl-8 py-1.5 text-[12.5px]`}
            />
            {searchFocused && globalSearchResults.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 z-50 bg-white dark:bg-[#141E28] border border-[#E4E1D8] dark:border-[#26384B] rounded-xl shadow-xl divide-y divide-[#EFECE4] dark:divide-[#1E2B38] overflow-hidden">
                {globalSearchResults.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onMouseDown={() => {
                      hit.onSelect();
                      setSearchQuery('');
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-[#FAF9F5] dark:hover:bg-[#192532] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
                        {hit.title}
                      </div>
                      <div className="text-[11px] text-[#6E7781] dark:text-[#8B9BB0] truncate">{hit.subtitle}</div>
                    </div>
                    <span className="text-[10.5px] font-semibold text-[#9A6F2A] dark:text-[#D6A75E] shrink-0">
                      {hit.badge}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Desktop Fullscreen / Zoom button (StudyCloud native) */}
            <ViewerSuperExpandButton
              expandLevel={viewerExpandLevel}
              onExpandChange={(lvl) => {
                if (viewerExpandLevel >= 2) {
                  resetViewerExpand();
                } else {
                  setViewerExpandLevel(lvl);
                }
              }}
            />

            {/* Mobile Fullscreen / Zoom button */}
            <button
              type="button"
              onClick={() => {
                if (viewerExpandLevel >= 1) resetViewerExpand();
                else setViewerExpandLevel(3);
              }}
              title={viewerExpandLevel >= 1 ? 'Réduire' : 'Plein écran'}
              className={`md:hidden w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                viewerExpandLevel >= 1
                  ? 'bg-[#16242E] text-[#E2B86B] border-[#16242E] dark:bg-[#D6A75E] dark:text-[#0B1116] dark:border-[#D6A75E]'
                  : 'border-[#E4E1D8] dark:border-[#243446] text-[#6E7781] dark:text-[#8B9BB0] hover:bg-[#F4F3EE] dark:hover:bg-[#192532]'
              }`}
            >
              {viewerExpandLevel >= 1 ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={loadingWorkspace}
              title="Actualiser les données"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#E4E1D8] dark:border-[#243446] flex items-center justify-center text-[#6E7781] dark:text-[#8B9BB0] hover:bg-[#F4F3EE] dark:hover:bg-[#192532]"
            >
              <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${loadingWorkspace ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#E4E1D8] dark:border-[#243446] flex items-center justify-center text-[#6E7781] dark:text-[#8B9BB0] hover:bg-[#F4F3EE] dark:hover:bg-[#192532]"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#D6A75E]" /> : <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
            <button
              type="button"
              onClick={handleExitApp}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E1D8] dark:border-[#243446] text-[12px] font-medium text-[#4B5563] dark:text-[#C4D0DC] hover:bg-[#F4F3EE] dark:hover:bg-[#192532]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Quitter
            </button>
          </div>
        </header>

        {/* Main Scrollable Content (AI chat is full-bleed with zero bottom clipping so mobile keyboard lifts cleanly) */}
        <main
          className={`flex-1 min-h-0 ${
            section === 'ai_assistant'
              ? 'overflow-hidden p-0 flex flex-col'
              : 'overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-8'
          }`}
        >
          {loadError ? (
            <div className="max-w-lg mx-auto my-12 p-5 rounded-xl bg-white dark:bg-[#141E28] border border-[#FECACA] dark:border-[#6B262C] text-center space-y-3">
              <AlertCircle className="w-7 h-7 text-[#B91C1C] mx-auto" />
              <div className="text-[14px] font-semibold">{loadError}</div>
              <button type="button" onClick={() => activeOrgId && void loadWorkspace(activeOrgId)} className={btnPrimary}>
                Réessayer
              </button>
            </div>
          ) : !workspace || !activeOrgId ? (
            <div className="flex items-center justify-center py-20 text-[#6E7781] dark:text-[#8B9BB0] gap-2.5">
              <Loader2 className="w-5 h-5 animate-spin text-[#16242E] dark:text-[#D6A75E]" />
              <span className="text-[13px]">Chargement de votre espace société…</span>
            </div>
          ) : (
            <div className={section === 'ai_assistant' ? 'flex-1 min-h-0 h-full w-full flex flex-col overflow-hidden' : 'max-w-[1440px] mx-auto w-full'}>
              {section === 'dashboard' && (
                <AxioOverviewView
                  workspace={workspace}
                  onNavigate={(s) => setSection(normalizeSection(s))}
                  onSelectEmployee={(empId) => {
                    setSelectedEmployeeId(empId);
                    setSection('employees');
                  }}
                />
              )}
              {section === 'employees' && (
                <AxioEmployeesView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  selectedEmployeeId={selectedEmployeeId}
                  onSelectEmployee={setSelectedEmployeeId}
                  onRefresh={handleRefresh}
                  onPreviewDocument={setPreviewDoc}
                  onNotify={notify}
                />
              )}
              {section === 'payroll' && (
                <AxioPayrollView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  onRefresh={handleRefresh}
                  onNotify={notify}
                />
              )}
              {section === 'leaves' && (
                <AxioLeavesView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  onRefresh={handleRefresh}
                  onNotify={notify}
                />
              )}
              {section === 'cashflow' && (
                <AxioCashflowView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  onRefresh={handleRefresh}
                  onPreviewDocument={setPreviewDoc}
                  onNotify={notify}
                />
              )}
              {section === 'contacts' && (
                <AxioContactsView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  onRefresh={handleRefresh}
                  onNotify={notify}
                />
              )}
              {section === 'documents' && (
                <AxioDocumentsVaultView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  onRefresh={handleRefresh}
                  onPreviewDocument={setPreviewDoc}
                  onNotify={notify}
                />
              )}
              {section === 'planning' && (
                <AxioPlanningView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  onRefresh={handleRefresh}
                  onNotify={notify}
                />
              )}
              {section === 'reminders' && (
                <AxioRemindersView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  onRefresh={handleRefresh}
                  onNotify={notify}
                />
              )}
              {section === 'settings' && (
                <AxioSettingsView
                  tenantId={activeOrgId}
                  workspace={workspace}
                  organizations={organizations}
                  onSelectOrganization={handleSelectOrganization}
                  onRefresh={handleRefresh}
                  onReloadOrganizations={loadOrganizations}
                  onNotify={notify}
                />
              )}
              {section === 'ai_assistant' && (
                <div className="flex-1 min-h-0 h-full w-full flex flex-col bg-white dark:bg-[#090E22] overflow-hidden">
                  <StudyHrAiChatView
                    tenantId={activeOrgId}
                    workspace={workspace}
                    onExecuteProposedActions={handleExecuteAiActions}
                    onNavigate={(s) => setSection(normalizeSection(s))}
                    onOpenPricing={onOpenPricing}
                    onToast={notify}
                  />
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Document / Receipt Preview Modal */}
      {previewDoc && (
        <StudyHrDocumentPreviewModal
          doc={previewDoc}
          canManage
          onClose={() => setPreviewDoc(null)}
          onDelete={async (doc) => {
            if (!activeOrgId) return;
            await studyHrApi.deleteDocument(activeOrgId, doc.id);
            setPreviewDoc(null);
            await handleRefresh();
            notify('Document supprimé.');
          }}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-[140] px-4 py-2.5 rounded-xl shadow-xl border text-[12.5px] font-medium flex items-center gap-2 max-w-sm ${
            toast.tone === 'error'
              ? 'bg-[#FEF2F2] dark:bg-[#3A1619] border-[#FECACA] dark:border-[#6B262C] text-[#B91C1C] dark:text-[#FCA5A5]'
              : 'bg-[#16242E] dark:bg-[#D6A75E] border-transparent text-white dark:text-[#0B1116]'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
};

export default StudyHrApp;
