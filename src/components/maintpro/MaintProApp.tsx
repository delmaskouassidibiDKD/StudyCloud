import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarCheck2,
  ClipboardList,
  Cog,
  FileSpreadsheet,
  LayoutDashboard,
  Menu,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { ViewerSuperExpandButton } from '../ViewerSuperExpandButton';
import {
  resetViewerExpand,
  setViewerExpandLevel,
  useViewerExpandLevel,
} from '../../utils/viewerExpandManager';
import {
  BillingDocument,
  MaintAsset,
  MaintProState,
  MaintSection,
  MaintTask,
  MaintVoucher,
  MissingPart,
  StockPart,
  TechnicianMember,
  WorkshopSettings,
  formatIsoDate,
  getDefaultMaintProState,
} from './types';
import { MaintPro3DIcon } from './MaintPro3DIcon';
import { DashboardView } from './DashboardView';
import { DailyScheduleView } from './DailyScheduleView';
import { AssetsView } from './AssetsView';
import { VouchersPartsView } from './VouchersPartsView';
import { BillingView } from './BillingView';
import { ReportsView, SettingsView, TeamView } from './TeamReportsSettingsViews';
import { exportWeeklyReportPdf } from '../../utils/maintproExport';

interface MaintProAppProps {
  onBack: () => void;
  user?: { id?: string; email?: string; name?: string } | null;
}

const STORAGE_PREFIX = 'studycloud_maintpro_v1_';

function loadInitialState(storageKey: string): MaintProState {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as MaintProState;
      if (parsed && parsed.settings && Array.isArray(parsed.assets) && Array.isArray(parsed.tasks)) {
        return parsed;
      }
    }
  } catch {
    // Fallback sur les données d'exemple
  }
  return getDefaultMaintProState();
}

export const MaintProApp: React.FC<MaintProAppProps> = ({ onBack, user }) => {
  const storageKey = `${STORAGE_PREFIX}${user?.id || 'local'}`;
  const viewerExpandLevel = useViewerExpandLevel();

  const [state, setState] = useState<MaintProState>(() => loadInitialState(storageKey));
  const [activeSection, setActiveSection] = useState<MaintSection>('dashboard');
  const [selectedDate, setSelectedDate] = useState<string>(() => formatIsoDate(new Date()));
  const [activeDetailTaskId, setActiveDetailTaskId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modale Urgence Panne accessible partout
  const [isUrgencyOpen, setIsUrgencyOpen] = useState(false);
  const [urgAssetId, setUrgAssetId] = useState<string>(state.assets[0]?.id || 'CUSTOM');
  const [urgCustomMachine, setUrgCustomMachine] = useState('');
  const [urgTitle, setUrgTitle] = useState('');
  const [urgDueDate, setUrgDueDate] = useState(() => formatIsoDate(new Date()));
  const [urgTechId, setUrgTechId] = useState<string>(state.team[0]?.id || '');

  // Masquer automatiquement la barre latérale gauche de StudyCloud à l'entrée pour prendre tout l'écran
  useEffect(() => {
    setViewerExpandLevel(2);
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Persistance locale immédiate
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state, storageKey]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const openTasksCount = useMemo(
    () => state.tasks.filter((t) => t.status !== 'RESOLUE').length,
    [state.tasks]
  );
  const stoppedMachinesCount = useMemo(
    () => state.assets.filter((a) => a.status === 'A_LARRET').length,
    [state.assets]
  );
  const pendingVouchersCount = useMemo(
    () => state.vouchers.filter((v) => v.step !== 'PIECES_RECUPEREES').length,
    [state.vouchers]
  );

  // Handlers métier
  const handleAddTask = (taskData: Omit<MaintTask, 'id' | 'createdAt'>) => {
    const newTask: MaintTask = {
      ...taskData,
      id: `tsk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      tasks: [newTask, ...prev.tasks],
      assets:
        newTask.priority === 'URGENTE' && newTask.assetId !== 'custom'
          ? prev.assets.map((a) => (a.id === newTask.assetId ? { ...a, status: 'A_LARRET' } : a))
          : prev.assets,
    }));
  };

  const handleUpdateTask = (taskId: string, patch: Partial<MaintTask>) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
    }));
  };

  const handleToggleTaskResolved = (taskId: string) => {
    setState((prev) => {
      const target = prev.tasks.find((t) => t.id === taskId);
      if (!target) return prev;
      const willResolve = target.status !== 'RESOLUE';
      const updatedTasks = prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: willResolve ? ('RESOLUE' as const) : ('A_FAIRE' as const),
              completedDate: willResolve ? selectedDate : undefined,
              timerRunning: false,
            }
          : t
      );
      // Si résolue et plus aucune panne urgente ouverte sur cette machine -> remettre la machine EN_MARCHE
      let updatedAssets = prev.assets;
      if (willResolve && target.assetId !== 'custom') {
        const stillHasOpen = updatedTasks.some(
          (t) => t.assetId === target.assetId && t.status !== 'RESOLUE'
        );
        if (!stillHasOpen) {
          updatedAssets = prev.assets.map((a) =>
            a.id === target.assetId ? { ...a, status: 'EN_MARCHE', lastMaintenanceDate: todayIso } : a
          );
        }
      }
      return { ...prev, tasks: updatedTasks, assets: updatedAssets };
    });
  };

  const handleDeleteTask = (taskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }));
    showToast('Ligne supprimée du tableau.');
  };

  const handleClearDayTasks = (dateIso: string, mode: 'RESOLVED_ONLY' | 'ALL_FOR_DAY') => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => {
        const belongsToDay =
          t.scheduledDate === dateIso ||
          (t.scheduledDate < dateIso && (t.status !== 'RESOLUE' || t.completedDate === dateIso));
        if (!belongsToDay) return true;
        if (mode === 'RESOLVED_ONLY') {
          return t.status !== 'RESOLUE';
        }
        // ALL_FOR_DAY : efface les lignes programmées sur cette date (et les résolues de cette date)
        return t.scheduledDate !== dateIso && t.completedDate !== dateIso;
      }),
    }));
    showToast(mode === 'RESOLVED_ONLY' ? 'Lignes résolues effacées.' : 'Tableau du jour vidé.');
  };

  const openUrgencyForAsset = (asset?: MaintAsset) => {
    setUrgAssetId(asset?.id || state.assets[0]?.id || 'CUSTOM');
    setUrgCustomMachine('');
    setUrgTitle('');
    setUrgDueDate(todayIso);
    setUrgTechId(state.team[0]?.id || '');
    setIsUrgencyOpen(true);
  };

  const handleSubmitUrgency = (e: React.FormEvent) => {
    e.preventDefault();
    const asset = state.assets.find((a) => a.id === urgAssetId);
    const assetName = asset ? asset.name : urgCustomMachine.trim();
    if (!assetName || !urgTitle.trim()) {
      showToast('Indiquez la machine et la panne urgente.');
      return;
    }
    handleAddTask({
      scheduledDate: todayIso,
      dueDate: urgDueDate || todayIso,
      assetId: asset ? asset.id : 'custom',
      assetName,
      title: urgTitle.trim(),
      description: 'Panne urgente déclarée depuis le bouton Urgence.',
      priority: 'URGENTE',
      status: 'A_FAIRE',
      technicianIds: urgTechId ? [urgTechId] : [],
      hseChecks: {},
      timerRunning: false,
      elapsedSeconds: 0,
      downtimeMinutes: 0,
      estimatedCostFcfa: 0,
      photos: [],
    });
    setIsUrgencyOpen(false);
    setSelectedDate(todayIso);
    setActiveSection('schedule');
    showToast(`Panne urgente ajoutée au programme d’aujourd’hui (${assetName}).`);
  };

  const handleAddAsset = (asset: Omit<MaintAsset, 'id'>) => {
    setState((prev) => ({
      ...prev,
      assets: [{ ...asset, id: `ast-${Date.now()}` }, ...prev.assets],
    }));
  };

  const handleUpdateAsset = (assetId: string, patch: Partial<MaintAsset>) => {
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === assetId ? { ...a, ...patch } : a)),
    }));
  };

  const handleDeleteAsset = (assetId: string) => {
    setState((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== assetId),
    }));
    showToast('Équipement supprimé.');
  };

  const handleAddCategory = (category: string) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        categories: prev.settings.categories.includes(category)
          ? prev.settings.categories
          : [...prev.settings.categories, category],
      },
    }));
  };

  const handleAddVoucher = (v: Omit<MaintVoucher, 'id'>) => {
    setState((prev) => ({
      ...prev,
      vouchers: [{ ...v, id: `vch-${Date.now()}` }, ...prev.vouchers],
    }));
  };

  const handleUpdateVoucher = (id: string, patch: Partial<MaintVoucher>) => {
    setState((prev) => ({
      ...prev,
      vouchers: prev.vouchers.map((v) => (v.id === id ? { ...v, ...patch } : v)),
    }));
  };

  const handleDeleteVoucher = (id: string) => {
    setState((prev) => ({
      ...prev,
      vouchers: prev.vouchers.filter((v) => v.id !== id),
    }));
    showToast('Bon supprimé.');
  };

  const handleAddMissingPart = (p: Omit<MissingPart, 'id'>) => {
    setState((prev) => ({
      ...prev,
      missingParts: [{ ...p, id: `mp-${Date.now()}` }, ...prev.missingParts],
    }));
  };

  const handleUpdateMissingPart = (id: string, patch: Partial<MissingPart>) => {
    setState((prev) => {
      const target = prev.missingParts.find((p) => p.id === id);
      const nextParts = prev.missingParts.map((p) => (p.id === id ? { ...p, ...patch } : p));
      // Si la pièce est marquée reçue, débloquer la tâche associée si elle était BLOQUEE_PIECE
      let nextTasks = prev.tasks;
      if (target?.taskId && (patch.status === 'RECUE' || patch.status === 'MONTEE')) {
        nextTasks = prev.tasks.map((t) =>
          t.id === target.taskId && t.status === 'BLOQUEE_PIECE' ? { ...t, status: 'EN_COURS' } : t
        );
      }
      return { ...prev, missingParts: nextParts, tasks: nextTasks };
    });
    if (patch.status === 'RECUE') {
      showToast('Pièce marquée reçue — la tâche bloquée est débloquée.');
    }
  };

  const handleDeleteMissingPart = (id: string) => {
    setState((prev) => ({
      ...prev,
      missingParts: prev.missingParts.filter((p) => p.id !== id),
    }));
  };

  const handleAddStockPart = (s: Omit<StockPart, 'id'>) => {
    setState((prev) => ({
      ...prev,
      stockParts: [{ ...s, id: `stk-${Date.now()}` }, ...prev.stockParts],
    }));
  };

  const handleAdjustStock = (id: string, delta: number) => {
    setState((prev) => ({
      ...prev,
      stockParts: prev.stockParts.map((s) =>
        s.id === id ? { ...s, quantity: Math.max(0, s.quantity + delta) } : s
      ),
    }));
  };

  const handleDeleteStockPart = (id: string) => {
    setState((prev) => ({
      ...prev,
      stockParts: prev.stockParts.filter((s) => s.id !== id),
    }));
  };

  const handleAddBillingDoc = (doc: Omit<BillingDocument, 'id'>) => {
    setState((prev) => ({
      ...prev,
      billingDocs: [{ ...doc, id: `bil-${Date.now()}` }, ...prev.billingDocs],
    }));
  };

  const handleUpdateBillingDoc = (id: string, patch: Partial<BillingDocument>) => {
    setState((prev) => ({
      ...prev,
      billingDocs: prev.billingDocs.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  };

  const handleDeleteBillingDoc = (id: string) => {
    setState((prev) => ({
      ...prev,
      billingDocs: prev.billingDocs.filter((d) => d.id !== id),
    }));
    showToast('Document supprimé.');
  };

  const handleAddMember = (m: Omit<TechnicianMember, 'id'>) => {
    setState((prev) => ({
      ...prev,
      team: [...prev.team, { ...m, id: `tech-${Date.now()}` }],
    }));
  };

  const handleUpdateMember = (id: string, patch: Partial<TechnicianMember>) => {
    setState((prev) => ({
      ...prev,
      team: prev.team.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  };

  const handleDeleteMember = (id: string) => {
    setState((prev) => ({
      ...prev,
      team: prev.team.filter((m) => m.id !== id),
    }));
  };

  const handleUpdateSettings = (patch: Partial<WorkshopSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const navItems: Array<{
    id: MaintSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
    { id: 'schedule', label: 'Programme & Pannes', icon: CalendarCheck2, count: openTasksCount },
    { id: 'assets', label: 'Équipements & QR', icon: Cog, count: stoppedMachinesCount || undefined },
    { id: 'vouchers', label: 'Bons & Pièces', icon: ClipboardList, count: pendingVouchersCount || undefined },
    { id: 'billing', label: 'Devis & Factures', icon: FileSpreadsheet },
    { id: 'team', label: 'Équipe', icon: Users },
    { id: 'reports', label: 'Rapports PDF', icon: BarChart3 },
  ];

  const sectionMeta: Record<MaintSection, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'Tableau de bord atelier',
      subtitle: `${state.settings.workshopName} · Vue d’ensemble`,
    },
    schedule: {
      title: 'Programme & Emploi du temps des pannes',
      subtitle: 'Suivi jour par jour avec report automatique des pannes non résolues',
    },
    assets: {
      title: 'Parc équipements & QR Codes',
      subtitle: 'Catégories libres, carnet de santé machine et planches QR imprimables',
    },
    vouchers: {
      title: 'Bons papier, Caisse & Pièces',
      subtitle: 'Réception opérateur → signature maintenancier → dépôt caisse',
    },
    billing: {
      title: 'Devis & Factures d’intervention',
      subtitle: 'Classement, conversion et édition PDF prête à imprimer',
    },
    team: {
      title: 'Équipe maintenance',
      subtitle: 'Présences, spécialités et suivi des tâches assignées',
    },
    reports: {
      title: 'Rapports & Bilan Direction',
      subtitle: 'Disponibilité, MTTR, export PDF, Excel et partage WhatsApp',
    },
    settings: {
      title: 'Paramètres de l’atelier',
      subtitle: 'Identité atelier, catégories libres et check-list sécurité HSE',
    },
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white dark:bg-[#0d1424] border-r border-slate-200 dark:border-slate-800 select-none">
      {/* En-tête barre latérale style Moyennes */}
      <div className="px-3 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            resetViewerExpand();
            onBack();
          }}
          className="w-full flex items-center gap-2 px-2.5 h-8 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Retour à StudyCloud</span>
        </button>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161f33] p-0.5 flex items-center justify-center shrink-0">
            <MaintPro3DIcon className="w-full h-full" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white truncate leading-tight">
              MaintPro
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
              {state.settings.workshopName}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            className="md:hidden w-7 h-7 rounded-md border border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
            aria-label="Fermer le menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Navigation principale */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveSection(item.id);
                setIsMobileSidebarOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 h-9 rounded-md border text-xs transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#eff6ff] dark:bg-blue-500/20 border-[#0051c3]/70 dark:border-blue-400/70 text-[#0051c3] dark:text-blue-200 font-semibold'
                  : 'bg-white dark:bg-[#111827]/70 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-medium'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-[#0051c3] dark:text-blue-300' : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`text-[10.5px] font-bold tabular-nums ${
                    isActive ? 'text-[#0051c3] dark:text-blue-200' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Paramètres ancrés en bas */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setActiveSection('settings');
            setIsMobileSidebarOpen(false);
          }}
          className={`w-full flex items-center gap-2 px-2.5 h-9 rounded-md border text-xs transition-colors cursor-pointer ${
            activeSection === 'settings'
              ? 'bg-[#eff6ff] dark:bg-blue-500/20 border-[#0051c3]/70 dark:border-blue-400/70 text-[#0051c3] dark:text-blue-200 font-semibold'
              : 'bg-white dark:bg-[#111827]/70 border-slate-200 dark:border-slate-800 hover:border-slate-400 text-slate-700 dark:text-slate-200 font-medium'
          }`}
        >
          <Settings className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Paramètres atelier</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full h-full flex bg-slate-100 dark:bg-[#070b14] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Barre latérale Desktop */}
      <aside className="hidden md:block w-[236px] shrink-0 h-full">
        {renderSidebarContent()}
      </aside>

      {/* Drawer Mobile */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-[110] md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <div className="relative z-10 w-[260px] max-w-[82vw] h-full">
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Zone de contenu principale */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        {/* Barre supérieure structurée (style Moyennes + bouton Zoom/Plein écran + Urgence Panne) */}
        <header className="shrink-0 h-14 px-3.5 sm:px-5 bg-white dark:bg-[#0d1424] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden w-8 h-8 rounded-md border border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate leading-tight">
                {sectionMeta[activeSection].title}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block leading-tight mt-0.5">
                {sectionMeta[activeSection].subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openUrgencyForAsset()}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Urgence Panne</span>
              <span className="xs:hidden">Urgence</span>
            </button>

            <ViewerSuperExpandButton
              expandLevel={viewerExpandLevel}
              onExpandChange={(lvl) => setViewerExpandLevel(lvl)}
            />
          </div>
        </header>

        {/* Corps défilable */}
        <main className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
          <div className="max-w-[1440px] mx-auto pb-8">
            {activeSection === 'dashboard' && (
              <DashboardView
                state={state}
                onNavigate={setActiveSection}
                onOpenUrgencyModal={() => openUrgencyForAsset()}
                onToggleTaskResolved={handleToggleTaskResolved}
                onOpenTaskDetail={(task) => {
                  setSelectedDate(todayIso);
                  setActiveSection('schedule');
                  setActiveDetailTaskId(task.id);
                }}
                onExportWeeklyPdf={async () => {
                  await exportWeeklyReportPdf(state);
                  showToast('Bilan Hebdomadaire PDF téléchargé.');
                }}
              />
            )}

            {activeSection === 'schedule' && (
              <DailyScheduleView
                state={state}
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onToggleTaskResolved={handleToggleTaskResolved}
                onDeleteTask={handleDeleteTask}
                onClearDayTasks={handleClearDayTasks}
                activeDetailTaskId={activeDetailTaskId}
                onSelectDetailTaskId={setActiveDetailTaskId}
                onToast={showToast}
              />
            )}

            {activeSection === 'assets' && (
              <AssetsView
                state={state}
                onAddAsset={handleAddAsset}
                onUpdateAsset={handleUpdateAsset}
                onDeleteAsset={handleDeleteAsset}
                onAddCategory={handleAddCategory}
                onQuickReportBreakdown={(asset) => openUrgencyForAsset(asset)}
                onToast={showToast}
              />
            )}

            {activeSection === 'vouchers' && (
              <VouchersPartsView
                state={state}
                onAddVoucher={handleAddVoucher}
                onUpdateVoucher={handleUpdateVoucher}
                onDeleteVoucher={handleDeleteVoucher}
                onAddMissingPart={handleAddMissingPart}
                onUpdateMissingPart={handleUpdateMissingPart}
                onDeleteMissingPart={handleDeleteMissingPart}
                onAddStockPart={handleAddStockPart}
                onAdjustStock={handleAdjustStock}
                onDeleteStockPart={handleDeleteStockPart}
                onToast={showToast}
              />
            )}

            {activeSection === 'billing' && (
              <BillingView
                state={state}
                onAddDoc={handleAddBillingDoc}
                onUpdateDoc={handleUpdateBillingDoc}
                onDeleteDoc={handleDeleteBillingDoc}
                onToast={showToast}
              />
            )}

            {activeSection === 'team' && (
              <TeamView
                state={state}
                onAddMember={handleAddMember}
                onUpdateMember={handleUpdateMember}
                onDeleteMember={handleDeleteMember}
                onToast={showToast}
              />
            )}

            {activeSection === 'reports' && (
              <ReportsView state={state} onToast={showToast} />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                settings={state.settings}
                onUpdateSettings={handleUpdateSettings}
                onResetDemoData={() => setState(getDefaultMaintProState())}
                onToast={showToast}
              />
            )}
          </div>
        </main>
      </div>

      {/* MODALE GLOBALE URGENCE PANNE */}
      {isUrgencyOpen && (
        <div className="fixed inset-0 z-[130] bg-slate-950/55 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitUrgency}
            className="w-full max-w-md rounded-lg bg-white dark:bg-[#0f172a] border border-red-300 dark:border-red-800 overflow-hidden"
          >
            <div className="px-4 py-3 bg-red-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <AlertTriangle className="w-4 h-4" />
                <span>Déclarer une panne urgente</span>
              </div>
              <button type="button" onClick={() => setIsUrgencyOpen(false)} className="text-white/85 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Machine en panne</label>
                <select
                  value={urgAssetId}
                  onChange={(e) => setUrgAssetId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
                >
                  {state.assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.code})
                    </option>
                  ))}
                  <option value="CUSTOM">Autre machine (saisie libre)</option>
                </select>
                {urgAssetId === 'CUSTOM' && (
                  <input
                    type="text"
                    value={urgCustomMachine}
                    onChange={(e) => setUrgCustomMachine(e.target.value)}
                    placeholder="Nom de la machine..."
                    className="mt-1.5 w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Description de la panne</label>
                <input
                  type="text"
                  value={urgTitle}
                  onChange={(e) => setUrgTitle(e.target.value)}
                  required
                  placeholder="Ex : Arrêt moteur principal, fuite hydraulique..."
                  className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Fin souhaitée</label>
                  <input
                    type="date"
                    value={urgDueDate}
                    onChange={(e) => setUrgDueDate(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Technicien</label>
                  <select
                    value={urgTechId}
                    onChange={(e) => setUrgTechId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
                  >
                    <option value="">Non assigné</option>
                    {state.team.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                La machine passera automatiquement en statut « À l’arrêt » et la panne sera placée en tête du programme d’aujourd’hui.
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsUrgencyOpen(false)}
                  className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Enregistrer l’urgence
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Toast discret en bas à droite */}
      {toastMessage && (
        <div className="fixed bottom-4 right-4 z-[140] px-4 py-2.5 rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold border border-slate-700 dark:border-slate-200 shadow-lg">
          {toastMessage}
        </div>
      )}
    </div>
  );
};
