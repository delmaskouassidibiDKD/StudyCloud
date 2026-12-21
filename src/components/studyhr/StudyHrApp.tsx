import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  Building2,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  FolderLock,
  GitBranch,
  GitMerge,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Timer,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ROLE_LABELS_FR,
  type StudyHrOrganization,
  type StudyHrSection,
  type StudyHrWorkspacePayload,
} from './types';
import { StudyHr3DIcon } from './StudyHr3DIcon';
import {
  EmployeeAvatar,
  Field,
  hrBtnPrimary,
  hrBtnSecondary,
  hrInputClass,
  HrModal,
  StatusBadge,
} from './StudyHrUi';
import { StudyHrDashboardView } from './StudyHrDashboardView';
import { StudyHrMySpaceAndAlertsView } from './StudyHrMySpaceAndAlertsView';
import { StudyHrOrgAndPeopleView } from './StudyHrOrgAndPeopleView';
import { StudyHrTimeAndLeavesView } from './StudyHrTimeAndLeavesView';
import { StudyHrTalentsAndPayrollView } from './StudyHrTalentsAndPayrollView';
import { StudyHrAnalyticsAdminView } from './StudyHrAnalyticsAdminView';
import { StudyHrEntryView } from './StudyHrEntryView';
import { StudyHrEmployeePortal } from './StudyHrEmployeePortal';
import { studyHrApi } from '../../services/studyHrApi';

interface StudyHrAppProps {
  user?: { id?: string; email?: string; name?: string } | null;
  onBack: () => void;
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

export const StudyHrApp: React.FC<StudyHrAppProps> = ({ user, onBack }) => {
  const [orgs, setOrgs] = useState<StudyHrOrganization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('');
  const [workspace, setWorkspace] = useState<StudyHrWorkspacePayload | null>(null);
  const [face, setFace] = useState<'loading' | 'entry' | 'company' | 'employee'>('loading');
  const [entryMode, setEntryMode] = useState<'choose' | 'create' | 'join'>('choose');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [section, setSection] = useState<StudyHrSection>('dashboard');
  const [selectedSiteId, setSelectedSiteId] = useState<string>('all');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Recherche globale filtrée par permissions
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ type: string; id: string; title: string; subtitle: string; section: string }>>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  // Notifications & Quick Add & Nouvelle Organisation
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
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
      showToast(`Organisation RH « ${created.name} » créée et configurée.`, 'success');
      await bootstrap();
    } catch (err: any) {
      showToast(err?.message || 'Création impossible.', 'error');
    } finally {
      setNewOrgBusy(false);
    }
  };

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
        id: 'pilotage',
        label: 'PILOTAGE',
        items: [
          { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'alerts', label: 'Alertes & Échéances', icon: <AlertTriangle className="w-4 h-4" />, badge: pendingLeavesCount || undefined },
        ],
      },
      {
        id: 'organisation',
        label: 'ORGANISATION',
        items: [
          { id: 'companies', label: 'Sociétés & Sites', icon: <Building2 className="w-4 h-4" /> },
          { id: 'departments', label: 'Départements', icon: <Layers className="w-4 h-4" /> },
          { id: 'teams', label: 'Équipes', icon: <Users className="w-4 h-4" /> },
          { id: 'org_chart', label: 'Organigramme', icon: <GitBranch className="w-4 h-4" /> },
          { id: 'positions', label: 'Postes & Effectifs', icon: <Briefcase className="w-4 h-4" /> },
        ],
      },
      {
        id: 'personnel',
        label: 'PERSONNEL',
        items: [
          { id: 'employees', label: 'Employés & Stagiaires', icon: <Users className="w-4 h-4" /> },
          { id: 'contracts', label: 'Contrats & Avenants', icon: <FileText className="w-4 h-4" /> },
          { id: 'documents', label: 'Documents RH', icon: <FolderLock className="w-4 h-4" /> },
          { id: 'lifecycle', label: 'Intégration & Départs', icon: <UserCheck className="w-4 h-4" /> },
        ],
      },
      {
        id: 'temps',
        label: 'TEMPS & ABSENCES',
        items: [
          { id: 'attendance', label: 'Présences & Pointages', icon: <Clock className="w-4 h-4" /> },
          { id: 'schedules', label: 'Horaires & Plannings', icon: <CalendarDays className="w-4 h-4" /> },
          { id: 'overtime', label: 'Retards & Corrections', icon: <Timer className="w-4 h-4" /> },
          { id: 'leaves', label: 'Congés & Permissions', icon: <Calendar className="w-4 h-4" />, badge: pendingLeavesCount || undefined },
          { id: 'leave_balances', label: 'Soldes & Jours fériés', icon: <CalendarDays className="w-4 h-4" /> },
        ],
      },
      {
        id: 'talents',
        label: 'TALENTS & PAIE',
        items: [
          { id: 'recruitment', label: 'Recrutement', icon: <Briefcase className="w-4 h-4" /> },
          { id: 'performance', label: 'Objectifs & Évaluations', icon: <Award className="w-4 h-4" /> },
          { id: 'skills_training', label: 'Formations & Certifs', icon: <GraduationCap className="w-4 h-4" /> },
          { id: 'payroll', label: 'Préparation de paie', icon: <Wallet className="w-4 h-4" />, hidden: !perms?.canViewPayroll },
        ],
      },
      {
        id: 'analyse',
        label: 'ANALYSE & IA',
        items: [
          { id: 'reports', label: 'Rapports & Exports', icon: <BarChart3 className="w-4 h-4" /> },
          { id: 'ai_assistant', label: 'Assistant IA StudyHR', icon: <Bot className="w-4 h-4" /> },
        ],
      },
      {
        id: 'admin',
        label: 'ADMINISTRATION',
        items: [
          { id: 'workflows', label: 'Workflows', icon: <GitMerge className="w-4 h-4" /> },
          { id: 'users_roles', label: 'Utilisateurs & Rôles', icon: <UserCog className="w-4 h-4" /> },
          { id: 'settings_audit', label: 'Paramètres & Audit', icon: <Settings className="w-4 h-4" /> },
        ],
      },
    ];
  }, [workspace, pendingLeavesCount]);

  const handleSelectSection = (sec: StudyHrSection) => {
    setSection(sec);
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setQuickAddOpen(false);
  };

  // ==================== CHARGEMENT INITIAL (ACCÈS DIRECT SANS ÉCRAN D'ENTRÉE POUR LES UTILISATEURS DÉJÀ LIÉS) ====================
  if (face === 'loading') {
    return (
      <div className="studyhr-shell fixed inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-40 flex flex-col overflow-hidden bg-[#050817]">
        <header className="h-14 px-3.5 sm:px-6 border-b border-[#293451] bg-[#090E22] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button type="button" onClick={onBack} className={hrBtnSecondary}>
              <ArrowLeft className="w-4 h-4" />
              <span>Retour</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <StudyHr3DIcon size={28} />
              <span className="text-base font-bold tracking-tight text-[#F4F6FF] whitespace-nowrap">
                Study<span className="text-[#435BFF]">HR</span>
              </span>
            </div>
          </div>
        </header>
        <div className="flex-1 flex items-center justify-center p-6">
          {loading ? (
            <div className="text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#090E22] border border-[#293451] flex items-center justify-center">
                <RefreshCw className="w-5 h-5 text-[#435BFF] animate-spin" />
              </div>
              <div className="text-sm font-medium text-[#F4F6FF]">Ouverture de votre espace StudyHR...</div>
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
                Study<span className="text-[#435BFF]">HR</span>
              </div>
              <div className="text-[10px] text-[#6E7CA0] truncate mt-0.5">
                {workspace?.organization.name || 'Chargement...'}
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

      <nav className="flex-1 overflow-y-auto studyhr-scroll px-2.5 py-3 space-y-3" aria-label="Navigation StudyHR">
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
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#435BFF] text-white shadow-sm'
                            : 'text-[#A3AEC7] hover:bg-[#10172D] hover:text-[#F4F6FF]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="shrink-0">{item.icon}</span>
                          {(!sidebarCollapsed || isDrawer) && <span className="truncate">{item.label}</span>}
                        </div>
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
          onClick={onBack}
          className="w-full flex items-center justify-center gap-2 h-9 px-2.5 rounded-lg bg-[#10172D] hover:bg-[#151E38] border border-[#293451] text-xs font-medium text-[#A3AEC7] hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          {(!sidebarCollapsed || isDrawer) && <span>Retour au menu</span>}
        </button>
      </div>
    </div>
  );

  // ==================== SHELL PRINCIPAL DESKTOP + TABLETTE + MOBILE ====================
  return (
    <div className="studyhr-shell fixed inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-40 flex overflow-hidden">
      {/* Sidebar Desktop */}
      <aside
        className={`hidden lg:flex flex-col bg-[#090E22] border-r border-[#293451] shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {renderSidebarNav(false)}
      </aside>

      {/* Drawer Mobile / Tablette */}
      {mobileMenuOpen && (
        <div className="fixed inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-50 lg:hidden flex">
          <div className="w-[265px] max-w-[85vw] bg-[#090E22] border-r border-[#293451] h-full shadow-2xl">
            {renderSidebarNav(true)}
          </div>
          <button type="button" onClick={() => setMobileMenuOpen(false)} className="flex-1 bg-black/65" aria-label="Fermer le menu" />
        </div>
      )}

      {/* Colonne principale : Topbar + Contenu */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#050817]">
        {/* Topbar compacte fidèle à la capture */}
        <header className="h-14 px-3 sm:px-5 bg-[#090E22] border-b border-[#293451] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-9 h-9 rounded-lg bg-[#10172D] border border-[#293451] text-[#F4F6FF] flex items-center justify-center shrink-0"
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
                className="h-8 px-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-xs font-medium text-[#F4F6FF] max-w-[185px]"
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
                  className="h-8 px-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-xs text-[#A3AEC7] max-w-[140px]"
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
            <Search className="w-3.5 h-3.5 text-[#6E7CA0] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
              placeholder="Rechercher employé, matricule, service..."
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
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Bouton Ajouter rapide */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setQuickAddOpen((v) => !v)}
                className="h-8 px-2.5 sm:px-3 rounded-lg bg-[#435BFF] hover:bg-[#5268FF] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Ajouter</span>
              </button>
              {quickAddOpen && (
                <div className="absolute right-0 top-10 z-50 w-56 rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl p-1.5 space-y-0.5 text-xs">
                  <button type="button" onClick={() => handleSelectSection('employees')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Nouvel employé / stagiaire</button>
                  <button type="button" onClick={() => handleSelectSection('leaves')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Enregistrer un congé</button>
                  <button type="button" onClick={() => handleSelectSection('contracts')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Contrat / Avenant</button>
                  <button type="button" onClick={() => handleSelectSection('documents')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Déposer document RH</button>
                  <button type="button" onClick={() => handleSelectSection('recruitment')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#10172D] text-[#F4F6FF] cursor-pointer">Ouvrir un recrutement</button>
                </div>
              )}
            </div>

            {/* Rafraîchir */}
            <button
              type="button"
              onClick={() => activeOrgId && loadWorkspace(activeOrgId)}
              className="w-8 h-8 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
              title="Actualiser"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* Notifications */}
            <div className="relative">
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
                <div className="absolute right-0 top-10 z-50 w-80 max-w-[90vw] rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F4F6FF]">Notifications RH</span>
                    {unreadNotifsCount > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.markNotificationsRead(workspace.organization.id);
                          await loadWorkspace(workspace.organization.id);
                        }}
                        className="text-[11px] text-[#8DA0FF] hover:text-white cursor-pointer"
                      >
                        Tout marquer lu
                      </button>
                    )}
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1.5">
                    {workspace.notifications.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0] py-4 text-center">Aucune notification.</p>
                    ) : (
                      workspace.notifications.slice(0, 10).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            handleSelectSection(n.linkSection);
                          }}
                          className={`w-full text-left p-2.5 rounded-lg border text-xs cursor-pointer ${
                            n.isRead ? 'bg-[#050817] border-[#293451]/60' : 'bg-[#10172D] border-[#435BFF]/40'
                          }`}
                        >
                          <div className="font-semibold text-[#F4F6FF]">{n.title}</div>
                          <div className="text-[11px] text-[#A3AEC7] mt-0.5">{n.body}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profil utilisateur */}
            <div className="hidden md:flex items-center gap-2 pl-2 border-l border-[#293451]">
              <EmployeeAvatar name={user?.name || user?.email || 'RH'} size="sm" />
              <div className="leading-tight max-w-[130px]">
                <div className="text-xs font-semibold text-[#F4F6FF] truncate">{user?.name || 'Utilisateur'}</div>
                <div className="text-[10px] text-[#8DA0FF] truncate">
                  {workspace ? ROLE_LABELS_FR[workspace.myRole] : 'StudyHR'}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Bandeau Toast */}
        {toast && (
          <div
            className={`mx-4 sm:mx-6 mt-3 px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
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

        {/* Zone principale scrollable */}
        <main className="flex-1 overflow-y-auto studyhr-scroll px-3.5 py-4 pb-8 sm:p-6">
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
                  userName={user?.name || 'Responsable RH'}
                  selectedSiteId={selectedSiteId}
                  onNavigate={handleSelectSection}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {(section === 'my_space' || section === 'alerts') && (
                <StudyHrMySpaceAndAlertsView
                  mode={section}
                  workspace={workspace}
                  onNavigate={handleSelectSection}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {(section === 'companies' ||
                section === 'departments' ||
                section === 'teams' ||
                section === 'org_chart' ||
                section === 'positions' ||
                section === 'employees' ||
                section === 'contracts' ||
                section === 'documents' ||
                section === 'lifecycle') && (
                <StudyHrOrgAndPeopleView
                  section={section}
                  workspace={workspace}
                  selectedSiteId={selectedSiteId}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {(section === 'attendance' ||
                section === 'schedules' ||
                section === 'overtime' ||
                section === 'leaves' ||
                section === 'leave_balances') && (
                <StudyHrTimeAndLeavesView
                  section={section}
                  workspace={workspace}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {(section === 'recruitment' ||
                section === 'performance' ||
                section === 'skills_training' ||
                section === 'payroll') && (
                <StudyHrTalentsAndPayrollView
                  section={section}
                  workspace={workspace}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}

              {(section === 'reports' ||
                section === 'ai_assistant' ||
                section === 'workflows' ||
                section === 'users_roles' ||
                section === 'settings_audit') && (
                <StudyHrAnalyticsAdminView
                  section={section}
                  workspace={workspace}
                  userName={user?.name || user?.email || 'Utilisateur'}
                  onRefresh={() => loadWorkspace(workspace.organization.id)}
                  onToast={showToast}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Modale nouvelle organisation (multi-entreprises) */}
      <HrModal open={newOrgOpen} onClose={() => setNewOrgOpen(false)} title="Créer une nouvelle organisation StudyHR">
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
