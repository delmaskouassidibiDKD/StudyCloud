import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  Building,
  Building2,
  CalendarCheck2,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Cog,
  FileSpreadsheet,
  FileText,
  HardDrive,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Table2,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  resetViewerExpand,
  setViewerExpandLevel,
  useViewerExpandLevel,
} from '../../utils/viewerExpandManager';
import { useStudyCloudTheme } from '../../utils/studyCloudTheme';
import { useAuth } from '../../context/AuthContext';
import { getWorkerApiUrl } from '../../services/api';
import { isWallpaperAvatarPollution } from '../../utils/wallpaperHelper';
import proLogo from '../../assets/pro-logo.jpg';
import { DelmasRobot } from '../DelmasRobot';
import { AiBreathingLoader } from '../AiBreathingLoader';
import {
  buildUserScopedAiKey,
  getRunningTaskCount,
  getSessionAppSection,
  setSessionAppSection,
  subscribeAiScope,
} from '../../services/aiBackgroundSessionStore';
import {
  BillingDocument,
  DocCategory,
  InspectionPoint,
  MaintAiProposedAction,
  MaintAsset,
  MaintInspection,
  MaintPmPlan,
  MaintProState,
  MaintProStorageSummary,
  MaintRequest,
  MaintSection,
  MaintSite,
  MaintSupplier,
  MaintTask,
  MaintVoucher,
  MissingPart,
  StockPart,
  TaskPriority,
  TechnicianMember,
  WorkshopSettings,
  formatIsoDate,
  formatStorageBytesFr,
  getEmptyMaintProState,
  isTaskClosedStatus,
} from './types';
import {
  addColumnToSheet,
  applyStyleToColumnInSheet,
  applyStyleToRowInSheet,
  createDefaultWorkbook,
  createEmptyDailyTracker,
  createEmptyWeeklyTracker,
  getCurrentMonthKey,
  makeWorkBoardId,
  renumberSheetRows,
  resizeColumnInSheet,
  resizeRowInSheet,
  sanitizeLoadedWorkbook,
  toggleRowDoneInSheet,
  updateCellStyleInSheet,
  updateCellValueInSheet,
  type WorkBoardColumn,
  type WorkBoardRow,
  type WorkBoardSheet,
  type WorkBoardsWorkbook,
} from './workBoardsTypes';
import {
  autoComputeSheetPercentages,
  syncWorkbookToMonthly,
} from './workBoardsAnalytics';
import { MaintPro3DIcon } from './MaintPro3DIcon';
import { DashboardView } from './DashboardView';
import { DailyScheduleView } from './DailyScheduleView';
import { AssetsView } from './AssetsView';
import { VouchersPartsView } from './VouchersPartsView';
import { BillingView } from './BillingView';
import { ReportsView, SettingsView, TeamView } from './TeamReportsSettingsViews';
import { WorkBoards3DView } from './WorkBoards3DView';
import {
  InspectionsView,
  PreventiveView,
  RequestsView,
  SitesView,
} from './CmmsOperationsViews';
import {
  DocumentsAuditView,
  SuppliersView,
} from './CmmsEnterpriseViews';
import { MaintAiChatView, type MaintAiActionExecResult } from './MaintAiChatView';
import { MaintGuideView } from './MaintGuideView';
import { exportWeeklyReportPdf } from '../../utils/maintproExport';
import { MaintProAPI, MaintProApiError } from '../../services/maintProApi';

interface MaintProAppProps {
  onBack: () => void;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
  user?: { id?: string; email?: string; name?: string; avatar_url?: string } | null;
}

type NavGroupId = 'PILOTAGE' | 'MAINTENANCE' | 'RESSOURCES' | 'ANALYSE' | 'ADMINISTRATION';

interface NavEntry {
  id: MaintSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  useDelmasRobot?: boolean;
  count?: number;
  countTone?: 'danger' | 'warn' | 'neutral';
}

function makeClientId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_tmp_${Date.now().toString(36)}_${rand}`;
}

export const MaintProApp: React.FC<MaintProAppProps> = ({ onBack, onOpenPricing, user }) => {
  const auth = useAuth();
  const viewerExpandLevel = useViewerExpandLevel();
  const { isDark, toggleDark } = useStudyCloudTheme();

  const [state, setState] = useState<MaintProState>(() => getEmptyMaintProState());
  const [storageUsage, setStorageUsage] = useState<MaintProStorageSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quotaBanner, setQuotaBanner] = useState<string | null>(null);
  const [pendingOps, setPendingOps] = useState<number>(0);

  const maintAiScopeKey = buildUserScopedAiKey('maintpro', auth.user?.id || user?.id);
  const [activeSection, setActiveSection] = useState<MaintSection>(
    () => (getSessionAppSection(maintAiScopeKey) as MaintSection) || 'dashboard'
  );
  const [maintAiRunningCount, setMaintAiRunningCount] = useState<number>(() =>
    getRunningTaskCount(maintAiScopeKey)
  );
  useEffect(() => {
    setSessionAppSection(maintAiScopeKey, activeSection);
  }, [maintAiScopeKey, activeSection]);
  useEffect(() => {
    setMaintAiRunningCount(getRunningTaskCount(maintAiScopeKey));
    return subscribeAiScope(maintAiScopeKey, () => {
      setMaintAiRunningCount(getRunningTaskCount(maintAiScopeKey));
    });
  }, [maintAiScopeKey]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(() => formatIsoDate(new Date()));
  const [activeDetailTaskId, setActiveDetailTaskId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<NavGroupId, boolean>>({
    PILOTAGE: false,
    MAINTENANCE: false,
    RESSOURCES: false,
    ANALYSE: false,
    ADMINISTRATION: false,
  });

  // Popovers Topbar
  const [globalSearch, setGlobalSearch] = useState('');
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modale Urgence Panne
  const [isUrgencyOpen, setIsUrgencyOpen] = useState(false);
  const [urgAssetId, setUrgAssetId] = useState<string>('CUSTOM');
  const [urgCustomMachine, setUrgCustomMachine] = useState('');
  const [urgTitle, setUrgTitle] = useState('');
  const [urgDueDate, setUrgDueDate] = useState(() => formatIsoDate(new Date()));
  const [urgTechId, setUrgTechId] = useState<string>('');

  const settingsTimerRef = useRef<number | null>(null);
  const pendingSettingsPatchRef = useRef<Partial<WorkshopSettings>>({});
  const searchRef = useRef<HTMLDivElement>(null);
  const quickCreateRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  // Plein écran automatique à l'entrée + flush paramètres non sauvegardés à la sortie
  useEffect(() => {
    setViewerExpandLevel(2);
    return () => {
      resetViewerExpand();
      if (settingsTimerRef.current) {
        window.clearTimeout(settingsTimerRef.current);
        settingsTimerRef.current = null;
      }
      const pending = pendingSettingsPatchRef.current;
      if (Object.keys(pending).length > 0) {
        pendingSettingsPatchRef.current = {};
        void MaintProAPI.updateSettings(pending).catch(() => {});
      }
    };
  }, []);

  // Fermer popovers au clic extérieur
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const node = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(node)) setGlobalSearchOpen(false);
      if (quickCreateRef.current && !quickCreateRef.current.contains(node)) setQuickCreateOpen(false);
      if (notifRef.current && !notifRef.current.contains(node)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(node)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3400);
  }, []);

  const handleApiError = useCallback(
    (err: unknown, fallbackMsg: string) => {
      if (err instanceof MaintProApiError) {
        if (err.isAuthError) {
          setAuthRequired(true);
          return;
        }
        if (err.isQuotaExceeded) {
          setQuotaBanner(err.message);
          showToast('Quota de stockage StudyCloud atteint.');
          return;
        }
        showToast(err.message || fallbackMsg);
        return;
      }
      showToast(fallbackMsg);
    },
    [showToast]
  );

  const loadFromCloud = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }
    try {
      const res = await MaintProAPI.bootstrap();
      const empty = getEmptyMaintProState();
      setState({
        ...empty,
        ...res.state,
        settings: { ...empty.settings, ...(res.state?.settings || {}) },
        sites: res.state?.sites || [],
        requests: res.state?.requests || [],
        pmPlans: res.state?.pmPlans || [],
        inspections: res.state?.inspections || [],
        suppliers: res.state?.suppliers || [],
        stockMovements: res.state?.stockMovements || [],
        documents: res.state?.documents || [],
        auditEvents: res.state?.auditEvents || [],
        alerts: res.state?.alerts || [],
        dismissedAlertsCount: Number(res.state?.dismissedAlertsCount || 0),
      });
      if (res.storageUsage) {
        setStorageUsage(res.storageUsage);
      }
      setAuthRequired(false);
      setLoadError(null);
    } catch (err) {
      if (err instanceof MaintProApiError && err.isAuthError) {
        setAuthRequired(true);
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Impossible de charger StudyCloud Maintenance depuis le serveur.';
        setLoadError(msg);
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFromCloud(false);
  }, [loadFromCloud, user?.id]);

  const runMutation = useCallback(
    async <T,>(
      fn: () => Promise<T>,
      fallbackMsg: string,
      onRollback?: () => void
    ): Promise<T | null> => {
      setPendingOps((n) => n + 1);
      try {
        const result = await fn();
        setQuotaBanner(null);
        return result;
      } catch (err) {
        if (onRollback) onRollback();
        handleApiError(err, fallbackMsg);
        return null;
      } finally {
        setPendingOps((n) => Math.max(0, n - 1));
      }
    },
    [handleApiError]
  );

  // Avatar StudyCloud cohérent avec Espace Cloud Pro
  const displayName = user?.name || auth.user?.name || state.settings.chiefName || 'Responsable Maintenance';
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

  const effectiveAvatarSrc = !avatarLoadError && resolvedAvatarUrl ? resolvedAvatarUrl : defaultProfileLogo;

  const todayIso = useMemo(() => formatIsoDate(new Date()), []);

  // Compteurs temps réel pour badges sidebar
  const openTasksCount = useMemo(
    () => state.tasks.filter((t) => !isTaskClosedStatus(t.status) && t.status !== 'ANNULEE').length,
    [state.tasks]
  );
  const stoppedMachinesCount = useMemo(
    () => state.assets.filter((a) => a.status === 'A_LARRET').length,
    [state.assets]
  );
  const pendingVouchersAndLowStockCount = useMemo(() => {
    const v = state.vouchers.filter((x) => x.step !== 'PIECES_RECUPEREES').length;
    const low = state.stockParts.filter((s) => s.quantity <= s.minQuantity).length;
    return v + low;
  }, [state.vouchers, state.stockParts]);
  const openRequestsCount = useMemo(
    () => state.requests.filter((r) => r.status === 'SOUMISE' || r.status === 'A_QUALIFIER').length,
    [state.requests]
  );
  const duePmCount = useMemo(
    () => state.pmPlans.filter((p) => p.active && p.nextDueDate <= todayIso).length,
    [state.pmPlans, todayIso]
  );

  // Recherche globale multi-entités (Équipements, OT, DI, Pièces, Documents)
  const globalSearchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return null;
    const assets = state.assets
      .filter((a) => a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.location.toLowerCase().includes(q))
      .slice(0, 4);
    const tasks = state.tasks
      .filter((t) => (t.workOrderNumber || '').toLowerCase().includes(q) || t.title.toLowerCase().includes(q) || t.assetName.toLowerCase().includes(q))
      .slice(0, 4);
    const requests = state.requests
      .filter((r) => r.number.toLowerCase().includes(q) || r.title.toLowerCase().includes(q) || r.assetName.toLowerCase().includes(q))
      .slice(0, 3);
    const stock = state.stockParts
      .filter((s) => s.reference.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
      .slice(0, 3);
    const docs = state.documents
      .filter((d) => d.title.toLowerCase().includes(q) || d.fileName.toLowerCase().includes(q))
      .slice(0, 3);
    return {
      assets,
      tasks,
      requests,
      stock,
      docs,
      total: assets.length + tasks.length + requests.length + stock.length + docs.length,
    };
  }, [globalSearch, state.assets, state.tasks, state.requests, state.stockParts, state.documents]);

  /* ------------------------------------------------------------------------ */
  /* HANDLERS MÉTIER 100% D1 + R2 AVEC RÉCONCILIATION CANONIQUE DES IDs       */
  /* ------------------------------------------------------------------------ */

  const handleAddTask = (taskData: Omit<MaintTask, 'id' | 'createdAt'>) => {
    const tempId = makeClientId('tsk');
    const newTask: MaintTask = {
      ...taskData,
      id: tempId,
      createdAt: new Date().toISOString(),
    };
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      tasks: [newTask, ...prev.tasks],
      assets:
        newTask.priority === 'URGENTE' && newTask.assetId !== 'custom'
          ? prev.assets.map((a) => (a.id === newTask.assetId ? { ...a, status: 'A_LARRET' } : a))
          : prev.assets,
    }));

    void runMutation(
      async () => {
        const res = await MaintProAPI.createTask(taskData);
        // Réconciliation immédiate avec l'ID canonique serveur (évite les 404 sur édition/photo immédiate)
        setState((curr) => ({
          ...curr,
          tasks: curr.tasks.map((t) =>
            t.id === tempId
              ? { ...t, id: res.id, workOrderNumber: res.workOrderNumber || t.workOrderNumber }
              : t
          ),
        }));
        setActiveDetailTaskId((curr) => (curr === tempId ? res.id : curr));
        return res;
      },
      'Impossible d’enregistrer cet ordre de travail.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateTask = (taskId: string, patch: Partial<MaintTask>) => {
    const prevSnapshot = state;
    setState((prev) => {
      const updatedTasks = prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t));
      let updatedAssets = prev.assets;
      const target = prev.tasks.find((t) => t.id === taskId);
      if (target && isTaskClosedStatus(patch.status) && target.assetId !== 'custom') {
        const stillOpen = updatedTasks.some(
          (t) => t.assetId === target.assetId && !isTaskClosedStatus(t.status) && t.status !== 'ANNULEE'
        );
        if (!stillOpen) {
          updatedAssets = prev.assets.map((a) =>
            a.id === target.assetId ? { ...a, status: 'EN_MARCHE', lastMaintenanceDate: todayIso } : a
          );
        }
      }
      return { ...prev, tasks: updatedTasks, assets: updatedAssets };
    });
    void runMutation(
      async () => {
        const res = await MaintProAPI.updateTask(taskId, patch);
        if (res.completedDate !== undefined) {
          setState((curr) => ({
            ...curr,
            tasks: curr.tasks.map((t) =>
              t.id === taskId ? { ...t, completedDate: res.completedDate || undefined } : t
            ),
          }));
        }
      },
      'Impossible de mettre à jour cet ordre de travail.',
      () => setState(prevSnapshot)
    );
  };

  const handleToggleTaskResolved = (taskId: string) => {
    const target = state.tasks.find((t) => t.id === taskId);
    if (!target) return;
    const willResolve = !isTaskClosedStatus(target.status);
    handleUpdateTask(taskId, {
      status: willResolve ? 'RESOLUE' : 'A_FAIRE',
      completedDate: willResolve ? todayIso : undefined,
      timerRunning: false,
    });
  };

  const handleDeleteTask = (taskId: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }));
    void runMutation(
      async () => {
        await MaintProAPI.deleteTask(taskId);
        showToast('Ordre de travail supprimé.');
      },
      'Impossible de supprimer cet ordre de travail.',
      () => setState(prevSnapshot)
    );
  };

  const handleClearDayTasks = (dateIso: string, mode: 'RESOLVED_ONLY' | 'ALL_FOR_DAY') => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => {
        const belongsToDay =
          t.scheduledDate === dateIso ||
          (t.scheduledDate < dateIso && (!isTaskClosedStatus(t.status) || t.completedDate === dateIso));
        if (!belongsToDay) return true;
        if (mode === 'RESOLVED_ONLY') return !isTaskClosedStatus(t.status) && t.status !== 'ANNULEE';
        if (t.status === 'EN_COURS' || t.timerRunning) return true;
        return t.scheduledDate !== dateIso && t.completedDate !== dateIso;
      }),
    }));

    void runMutation(
      async () => {
        const res = await MaintProAPI.clearDayTasks(dateIso, mode);
        showToast(`${res.deletedCount} ligne(s) nettoyée(s).`);
      },
      'Impossible de nettoyer le programme du jour.',
      () => setState(prevSnapshot)
    );
  };

  const handleConsumeTaskPart = async (
    taskId: string,
    payload: { stockPartId: string; quantity: number; technicianName?: string; reason?: string }
  ): Promise<boolean> => {
    const res = await runMutation(
      () => MaintProAPI.consumeTaskPart(taskId, payload),
      'Impossible d’enregistrer cette sortie de pièce.'
    );
    if (!res) return false;
    await loadFromCloud(true);
    showToast('Pièce sortie du magasin et imputée sur l’OT.');
    return true;
  };

  const handleUploadTaskPhoto = async (
    taskId: string,
    label: 'Avant' | 'Après' | 'Constat',
    dataUrl: string
  ): Promise<boolean> => {
    const res = await runMutation(
      () => MaintProAPI.uploadTaskPhoto(taskId, { label, dataUrl }),
      'Échec de l’enregistrement de la photo.'
    );
    if (!res?.photo) return false;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? { ...t, photos: [...t.photos, res.photo] } : t
      ),
    }));
    return true;
  };

  const handleDeleteTaskPhoto = async (taskId: string, photoId: string): Promise<void> => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? { ...t, photos: t.photos.filter((p) => p.id !== photoId) } : t
      ),
    }));
    await runMutation(
      () => MaintProAPI.deleteTaskPhoto(taskId, photoId),
      'Impossible de supprimer cette photo.',
      () => setState(prevSnapshot)
    );
  };

  const handleUploadTaskVoice = async (
    taskId: string,
    dataUrl: string,
    durationSec: number
  ): Promise<boolean> => {
    const res = await runMutation(
      () => MaintProAPI.uploadTaskVoice(taskId, { dataUrl, durationSec }),
      'Échec de l’enregistrement de la note vocale.'
    );
    if (!res?.voiceNoteDataUrl) return false;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? { ...t, voiceNoteDataUrl: res.voiceNoteDataUrl, voiceNoteDurationSec: durationSec }
          : t
      ),
    }));
    return true;
  };

  const handleDeleteTaskVoice = async (taskId: string): Promise<void> => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? { ...t, voiceNoteDataUrl: undefined, voiceNoteDurationSec: undefined } : t
      ),
    }));
    await runMutation(
      () => MaintProAPI.deleteTaskVoice(taskId),
      'Impossible de supprimer la note vocale.',
      () => setState(prevSnapshot)
    );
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
      showToast('Indiquez l’équipement et la panne urgente.');
      return;
    }
    handleAddTask({
      scheduledDate: todayIso,
      dueDate: urgDueDate || todayIso,
      assetId: asset ? asset.id : 'custom',
      assetName,
      siteId: asset?.siteId || selectedSiteId || undefined,
      maintenanceType: 'CORRECTIF',
      title: urgTitle.trim(),
      description: 'Intervention urgente déclarée depuis le raccourci création rapide.',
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
    showToast(`OT urgent créé pour ${assetName}.`);
  };

  const handleAddAsset = (asset: Omit<MaintAsset, 'id'>) => {
    const tempId = makeClientId('ast');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      assets: [{ ...asset, id: tempId }, ...prev.assets],
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.createAsset(asset);
        setState((curr) => ({
          ...curr,
          assets: curr.assets.map((a) =>
            a.id === tempId ? { ...a, id: res.id, qrToken: res.qrToken || a.qrToken } : a
          ),
        }));
      },
      'Impossible d’enregistrer cet équipement.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateAsset = (assetId: string, patch: Partial<MaintAsset>) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === assetId ? { ...a, ...patch } : a)),
    }));
    void runMutation(
      () => MaintProAPI.updateAsset(assetId, patch),
      'Impossible de modifier cet équipement.',
      () => setState(prevSnapshot)
    );
  };

  const handleDeleteAsset = (assetId: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== assetId),
    }));
    void runMutation(
      async () => {
        await MaintProAPI.deleteAsset(assetId);
        showToast('Équipement archivé (historique conservé).');
      },
      'Impossible d’archiver cet équipement.',
      () => setState(prevSnapshot)
    );
  };

  const flushSettingsSave = useCallback(() => {
    const patch = { ...pendingSettingsPatchRef.current };
    pendingSettingsPatchRef.current = {};
    if (Object.keys(patch).length === 0) return;
    void runMutation(
      () => MaintProAPI.updateSettings(patch),
      'Impossible d’enregistrer les paramètres.'
    );
  }, [runMutation]);

  const handleUpdateSettings = (patch: Partial<WorkshopSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
    pendingSettingsPatchRef.current = { ...pendingSettingsPatchRef.current, ...patch };
    if (settingsTimerRef.current) {
      window.clearTimeout(settingsTimerRef.current);
    }
    settingsTimerRef.current = window.setTimeout(flushSettingsSave, 450);
  };

  const handleAddCategory = (category: string) => {
    if (state.settings.categories.includes(category)) return;
    handleUpdateSettings({ categories: [...state.settings.categories, category] });
  };

  const handleAddVoucher = (v: Omit<MaintVoucher, 'id'>) => {
    const tempId = makeClientId('vch');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      vouchers: [{ ...v, id: tempId }, ...prev.vouchers],
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.createVoucher(v);
        setState((curr) => ({
          ...curr,
          vouchers: curr.vouchers.map((item) =>
            item.id === tempId
              ? {
                  ...item,
                  id: res.id,
                  number: res.number || item.number,
                  photoDataUrl: res.photoDataUrl || item.photoDataUrl,
                }
              : item
          ),
        }));
      },
      'Impossible d’enregistrer ce bon.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateVoucher = (id: string, patch: Partial<MaintVoucher>) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      vouchers: prev.vouchers.map((v) => (v.id === id ? { ...v, ...patch } : v)),
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.updateVoucher(id, patch);
        setState((curr) => ({
          ...curr,
          vouchers: curr.vouchers.map((item) =>
            item.id === id
              ? {
                  ...item,
                  signatureDataUrl: res.signatureDataUrl || item.signatureDataUrl,
                  signedAt: res.signedAt || item.signedAt,
                  depositedAt: res.depositedAt || item.depositedAt,
                  retrievedAt: res.retrievedAt || item.retrievedAt,
                }
              : item
          ),
        }));
      },
      'Impossible de mettre à jour ce bon.',
      () => setState(prevSnapshot)
    );
  };

  const handleDeleteVoucher = (id: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      vouchers: prev.vouchers.filter((v) => v.id !== id),
    }));
    void runMutation(
      async () => {
        await MaintProAPI.deleteVoucher(id);
        showToast('Bon supprimé.');
      },
      'Impossible de supprimer ce bon.',
      () => setState(prevSnapshot)
    );
  };

  const handleAddMissingPart = (p: Omit<MissingPart, 'id'>) => {
    const tempId = makeClientId('mp');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      missingParts: [{ ...p, id: tempId }, ...prev.missingParts],
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.createMissingPart(p);
        setState((curr) => ({
          ...curr,
          missingParts: curr.missingParts.map((x) => (x.id === tempId ? { ...x, id: res.id } : x)),
        }));
      },
      'Impossible d’enregistrer cette pièce manquante.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateMissingPart = (id: string, patch: Partial<MissingPart>) => {
    const target = state.missingParts.find((p) => p.id === id);
    const prevSnapshot = state;
    setState((prev) => {
      const nextParts = prev.missingParts.map((p) => (p.id === id ? { ...p, ...patch } : p));
      let nextTasks = prev.tasks;
      if (target?.taskId && (patch.status === 'RECUE' || patch.status === 'MONTEE')) {
        nextTasks = prev.tasks.map((t) =>
          t.id === target.taskId && t.status === 'BLOQUEE_PIECE' ? { ...t, status: 'EN_COURS' } : t
        );
      }
      return { ...prev, missingParts: nextParts, tasks: nextTasks };
    });

    void runMutation(
      async () => {
        await MaintProAPI.updateMissingPart(id, patch);
        if (patch.status === 'RECUE') {
          showToast('Pièce marquée reçue — l’OT bloqué est débloqué.');
        }
      },
      'Impossible de mettre à jour cette pièce.',
      () => setState(prevSnapshot)
    );
  };

  const handleDeleteMissingPart = (id: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      missingParts: prev.missingParts.filter((p) => p.id !== id),
    }));
    void runMutation(
      () => MaintProAPI.deleteMissingPart(id),
      'Impossible de supprimer cette pièce manquante.',
      () => setState(prevSnapshot)
    );
  };

  const handleAddStockPart = (s: Omit<StockPart, 'id'>) => {
    const tempId = makeClientId('stk');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      stockParts: [{ ...s, id: tempId }, ...prev.stockParts],
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.createStockPart(s);
        setState((curr) => ({
          ...curr,
          stockParts: curr.stockParts.map((x) =>
            x.id === tempId ? { ...x, id: res.id, reference: res.reference || x.reference } : x
          ),
        }));
      },
      'Impossible d’ajouter cette référence au stock.',
      () => setState(prevSnapshot)
    );
  };

  const handleAdjustStock = (id: string, delta: number) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      stockParts: prev.stockParts.map((s) =>
        s.id === id ? { ...s, quantity: Math.max(0, s.quantity + delta) } : s
      ),
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.adjustStockPart(id, delta);
        setState((curr) => ({
          ...curr,
          stockParts: curr.stockParts.map((s) => (s.id === id ? { ...s, quantity: res.quantity } : s)),
        }));
      },
      'Impossible de mettre à jour le stock.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateStockPart = (id: string, patch: Partial<StockPart>) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      stockParts: prev.stockParts.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
    void runMutation(
      () => MaintProAPI.updateStockPart(id, patch),
      'Impossible de modifier cet article stock.',
      () => setState(prevSnapshot)
    );
  };

  const handleDeleteStockPart = (id: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      stockParts: prev.stockParts.filter((s) => s.id !== id),
    }));
    void runMutation(
      () => MaintProAPI.deleteStockPart(id),
      'Impossible de supprimer cette référence.',
      () => setState(prevSnapshot)
    );
  };

  const handleAddBillingDoc = (doc: Omit<BillingDocument, 'id'>) => {
    const tempId = makeClientId('bil');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      billingDocs: [{ ...doc, id: tempId }, ...prev.billingDocs],
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.createBillingDoc(doc);
        setState((curr) => ({
          ...curr,
          billingDocs: curr.billingDocs.map((d) =>
            d.id === tempId ? { ...d, id: res.id, number: res.number || d.number } : d
          ),
        }));
      },
      'Impossible d’enregistrer ce document.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateBillingDoc = (id: string, patch: Partial<BillingDocument>) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      billingDocs: prev.billingDocs.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
    void runMutation(
      () => MaintProAPI.updateBillingDoc(id, patch),
      'Impossible de mettre à jour ce document (vérifiez s’il est verrouillé).',
      () => setState(prevSnapshot)
    );
  };

  const handleDeleteBillingDoc = (id: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      billingDocs: prev.billingDocs.filter((d) => d.id !== id),
    }));
    void runMutation(
      async () => {
        await MaintProAPI.deleteBillingDoc(id);
        showToast('Document supprimé.');
      },
      'Suppression refusée (un document validé ou payé est verrouillé).',
      () => setState(prevSnapshot)
    );
  };

  const handleAddMember = (m: Omit<TechnicianMember, 'id'>) => {
    const tempId = makeClientId('tech');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      team: [...prev.team, { ...m, id: tempId }],
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.createTeamMember(m);
        setState((curr) => ({
          ...curr,
          team: curr.team.map((t) => (t.id === tempId ? { ...t, id: res.id } : t)),
        }));
      },
      'Impossible d’ajouter ce membre.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateMember = (id: string, patch: Partial<TechnicianMember>) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      team: prev.team.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
    void runMutation(
      () => MaintProAPI.updateTeamMember(id, patch),
      'Impossible de mettre à jour ce membre.',
      () => setState(prevSnapshot)
    );
  };

  const handleDeleteMember = (id: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      team: prev.team.filter((m) => m.id !== id),
    }));
    void runMutation(
      () => MaintProAPI.deleteTeamMember(id),
      'Impossible de supprimer ce membre.',
      () => setState(prevSnapshot)
    );
  };

  // Handlers CMMS étendus (rechargent silencieusement pour garder KPIs, alertes et audit 100% synchronisés)
  const handleCreateSite = async (site: Omit<MaintSite, 'id'>) => {
    const res = await runMutation(() => MaintProAPI.createSite(site), 'Impossible de créer ce site.');
    if (res) {
      await loadFromCloud(true);
      showToast(`Site « ${site.name} » ajouté.`);
    }
  };

  const handleDeleteSite = async (id: string) => {
    const res = await runMutation(() => MaintProAPI.deleteSite(id), 'Impossible de supprimer ce site.');
    if (res) {
      if (selectedSiteId === id) setSelectedSiteId('');
      await loadFromCloud(true);
      showToast('Site supprimé.');
    }
  };

  const handleCreateRequest = async (req: Partial<MaintRequest> & { title: string }) => {
    const res = await runMutation(() => MaintProAPI.createRequest(req), 'Impossible de créer cette demande.');
    if (res) {
      await loadFromCloud(true);
      showToast('Demande d’intervention enregistrée.');
    }
  };

  const handleUpdateRequest = async (id: string, patch: Partial<MaintRequest>) => {
    const res = await runMutation(() => MaintProAPI.updateRequest(id, patch), 'Impossible de mettre à jour la demande.');
    if (res) await loadFromCloud(true);
  };

  const handleConvertRequest = async (
    id: string,
    opts?: { priority?: TaskPriority; technicianIds?: string[]; decisionNote?: string }
  ) => {
    const res = await runMutation(
      () => MaintProAPI.convertRequestToWo(id, opts),
      'Impossible de convertir cette demande en OT.'
    );
    if (res) {
      await loadFromCloud(true);
      showToast(`Demande convertie en ${res.workOrderNumber}.`);
    }
  };

  const handleDeleteRequest = async (id: string) => {
    const res = await runMutation(() => MaintProAPI.deleteRequest(id), 'Impossible de supprimer la demande.');
    if (res) {
      await loadFromCloud(true);
      showToast('Demande supprimée.');
    }
  };

  const handleCreatePmPlan = async (plan: Partial<MaintPmPlan> & { title: string }) => {
    const res = await runMutation(() => MaintProAPI.createPmPlan(plan), 'Impossible de créer le plan préventif.');
    if (res) {
      await loadFromCloud(true);
      showToast('Plan de maintenance préventive enregistré.');
    }
  };

  const handleUpdatePmPlan = async (id: string, patch: Partial<MaintPmPlan> & { rescheduleReason?: string }) => {
    const res = await runMutation(() => MaintProAPI.updatePmPlan(id, patch), 'Impossible de modifier le plan préventif.');
    if (res) await loadFromCloud(true);
  };

  const handleTriggerPmPlan = async (id: string) => {
    const res = await runMutation(() => MaintProAPI.triggerPmPlan(id), 'Impossible de générer l’OT préventif.');
    if (res) {
      await loadFromCloud(true);
      showToast(`OT préventif ${res.workOrderNumber} généré.`);
    }
  };

  const handleDeletePmPlan = async (id: string) => {
    const res = await runMutation(() => MaintProAPI.deletePmPlan(id), 'Impossible de supprimer ce plan.');
    if (res) {
      await loadFromCloud(true);
      showToast('Plan préventif supprimé.');
    }
  };

  const handleCreateInspection = async (insp: Partial<MaintInspection> & { title: string }) => {
    const res = await runMutation(() => MaintProAPI.createInspection(insp), 'Impossible de créer cette inspection.');
    if (res) {
      await loadFromCloud(true);
      showToast('Fiche d’inspection créée.');
    }
  };

  const handleUpdateInspection = async (id: string, patch: Partial<MaintInspection>) => {
    const res = await runMutation(() => MaintProAPI.updateInspection(id, patch), 'Impossible de mettre à jour l’inspection.');
    if (res) await loadFromCloud(true);
  };

  const handleDeleteInspection = async (id: string) => {
    const res = await runMutation(() => MaintProAPI.deleteInspection(id), 'Impossible de supprimer l’inspection.');
    if (res) {
      await loadFromCloud(true);
      showToast('Inspection supprimée.');
    }
  };

  const handleCreateRequestFromAnomaly = async (insp: MaintInspection, point: InspectionPoint) => {
    await handleCreateRequest({
      title: `Anomalie inspection ${insp.code} : ${point.label}`,
      assetId: insp.assetId,
      assetName: insp.assetName,
      siteId: insp.siteId,
      category: 'Inspection / Ronde',
      priority: 'HAUTE',
      requesterName: insp.inspectorName || displayName,
      description: `Point contrôlé : ${point.label}. Valeur attendue : ${point.expected} ${point.unit}. Mesurée : ${point.measured || 'Non renseignée'}. ${point.comment || ''}`,
    });
  };

  const handleCreateSupplier = async (sup: Partial<MaintSupplier> & { name: string }) => {
    const res = await runMutation(() => MaintProAPI.createSupplier(sup), 'Impossible d’enregistrer ce fournisseur.');
    if (res) {
      await loadFromCloud(true);
      showToast(`Fournisseur « ${sup.name} » ajouté.`);
    }
  };

  const handleDeleteSupplier = async (id: string) => {
    const res = await runMutation(() => MaintProAPI.deleteSupplier(id), 'Impossible de supprimer ce fournisseur.');
    if (res) {
      await loadFromCloud(true);
      showToast('Fournisseur supprimé.');
    }
  };

  const handleUploadDocument = async (payload: {
    title: string;
    category: DocCategory;
    assetId?: string;
    assetName?: string;
    fileName: string;
    dataUrl: string;
    notes?: string;
  }) => {
    const res = await runMutation(() => MaintProAPI.uploadDocument(payload), 'Impossible d’importer ce document technique.');
    if (res) {
      await loadFromCloud(true);
      showToast('Document technique enregistré dans la GED privée.');
    }
  };

  const handleDeleteDocument = async (id: string) => {
    const res = await runMutation(() => MaintProAPI.deleteDocument(id), 'Impossible de supprimer ce document.');
    if (res) {
      await loadFromCloud(true);
      showToast('Document supprimé.');
    }
  };

  const handleDeleteNotification = async (id: string) => {
    const prevAlerts = state.alerts;
    setState((s) => ({
      ...s,
      alerts: s.alerts.filter((a) => a.id !== id),
      dismissedAlertsCount: (s.dismissedAlertsCount || 0) + 1,
    }));
    const res = await runMutation(
      () => MaintProAPI.deleteNotification(id),
      'Impossible de supprimer cette notification.',
      () => setState((s) => ({ ...s, alerts: prevAlerts }))
    );
    if (res) {
      void loadFromCloud(true);
      showToast('Notification supprimée et stockage mis à jour.');
    }
  };

  const handleClearAllNotifications = async () => {
    const prevAlerts = state.alerts;
    if (prevAlerts.length === 0) return;
    setState((s) => ({
      ...s,
      alerts: [],
      dismissedAlertsCount: (s.dismissedAlertsCount || 0) + prevAlerts.length,
    }));
    const res = await runMutation(
      () => MaintProAPI.clearAllNotifications(),
      'Impossible de vider les notifications.',
      () => setState((s) => ({ ...s, alerts: prevAlerts }))
    );
    if (res) {
      void loadFromCloud(true);
      showToast('Toutes les notifications ont été supprimées.');
    }
  };

  const handleRestoreNotifications = async () => {
    const res = await runMutation(
      () => MaintProAPI.restoreNotifications(),
      'Impossible de restaurer les alertes.'
    );
    if (res) {
      await loadFromCloud(true);
      showToast('Alertes actives réaffichées.');
    }
  };

  /**
   * Exécute UNIQUEMENT après clic explicite "Accepter et enregistrer" les actions additives sûres
   * proposées par Agent Delmas (tableaux de suivi, planning/OT, travailleurs, équipements, devis brouillon, stocks, alertes).
   */
  const handleExecuteAiActions = async (
    actions: MaintAiProposedAction[]
  ): Promise<MaintAiActionExecResult[]> => {
    const results: MaintAiActionExecResult[] = [];
    let mutated = false;

    const normKey = (s: string) =>
      String(s || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

    const findTargetSheet = (wb: WorkBoardsWorkbook, rawName: unknown): WorkBoardSheet => {
      const targetName = normKey(String(rawName || ''));
      if (targetName) {
        const direct = wb.sheets.find(
          (s) => normKey(s.tabLabel).includes(targetName) || normKey(s.bannerTitle).includes(targetName)
        );
        if (direct) return direct;
        if (targetName.includes('journal') || targetName.includes('jour')) {
          const daily = wb.sheets.find((s) => s.kind === 'daily');
          if (daily) return daily;
        }
        if (targetName.includes('hebdo') || targetName.includes('projet')) {
          const weekly = wb.sheets.find((s) => s.kind === 'weekly');
          if (weekly) return weekly;
        }
        if (targetName.includes('mois') || targetName.includes('mensuel') || targetName.includes('activite')) {
          const monthly = wb.sheets.find((s) => s.kind === 'monthly');
          if (monthly) return monthly;
        }
      }
      return wb.sheets.find((s) => s.id === wb.activeSheetId) || wb.sheets[0];
    };

    const findTargetColumn = (sheet: WorkBoardSheet, rawColName: unknown): WorkBoardColumn | undefined => {
      const cNorm = normKey(String(rawColName || ''));
      if (!cNorm) return undefined;
      return sheet.columns.find((col) => {
        const lNorm = normKey(col.label);
        const kNorm = normKey(col.key);
        return (
          lNorm === cNorm ||
          kNorm === cNorm ||
          (lNorm.length >= 2 && (cNorm.includes(lNorm) || lNorm.includes(cNorm)))
        );
      });
    };

    const notifyWorkboardsUpdated = () => {
      try {
        window.dispatchEvent(new CustomEvent('maintpro-workboards-updated'));
      } catch {
        // ignore in non-browser environment
      }
    };

    for (const act of actions) {
      try {
        const p = act.payload || {};
        if (act.type === 'CREATE_WORKBOARD_SHEET') {
          const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
          const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
          const colLabels: string[] =
            Array.isArray(p.columns) && p.columns.length > 0
              ? p.columns.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 14)
              : ['N°', 'Élément', 'Responsable', 'Statut', 'Observation'];
          const columns: WorkBoardColumn[] = colLabels.map((lbl, idx) => ({
            id: makeWorkBoardId('col'),
            key: `col_${idx + 1}`,
            label: lbl,
            width: idx === 0 && lbl.length <= 4 ? 58 : 155,
            defaultAlign: idx === 0 && lbl.length <= 4 ? 'center' : 'left',
            ...(idx === 0 && lbl.length <= 4 ? { isRowIndex: true } : {}),
          }));
          const rawRows: any[] = Array.isArray(p.rows) ? p.rows : [];
          const rows: WorkBoardRow[] = (rawRows.length > 0 ? rawRows : [[]]).map((r) => {
            const cells: Record<string, string> = {};
            columns.forEach((col, ci) => {
              const val = Array.isArray(r) ? r[ci] : r?.[col.label] ?? '';
              cells[col.id] = String(val ?? '');
            });
            return { id: makeWorkBoardId('row'), cells, styles: {} };
          });
          const title = String(p.title || 'Tableau Agent Delmas').trim().slice(0, 80);
          const kind = p.kind === 'daily' || p.kind === 'monthly' || p.kind === 'weekly' ? p.kind : 'weekly';
          const monthKey = typeof p.monthKey === 'string' ? p.monthKey : getCurrentMonthKey();
          const newSheet: WorkBoardSheet = renumberSheetRows({
            id: makeWorkBoardId('sheet'),
            kind,
            tabLabel: title.slice(0, 26),
            bannerTitle: title,
            leftTag: kind === 'monthly' ? 'BILAN MOIS' : 'SUIVI',
            rightTag: kind === 'monthly' ? monthKey : todayIso,
            columns,
            rows,
            showDoneColumn: true,
            monthKey,
            ...(kind === 'daily' || kind === 'monthly' ? { dailyTracker: createEmptyDailyTracker() } : {}),
            weeklyTracker: createEmptyWeeklyTracker(),
            footerNotes: '',
            updatedAt: new Date().toISOString(),
          });
          const syncedWb = syncWorkbookToMonthly({
            ...currentWb,
            activeSheetId: newSheet.id,
            sheets: [...currentWb.sheets, newSheet],
          }).workbook;
          await MaintProAPI.saveWorkboards(syncedWb);
          notifyWorkboardsUpdated();
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Tableau « ${title} » créé (${rows.length} ligne(s)).`,
            targetSection: 'workboards',
          });
        } else if (act.type === 'ADD_WORKBOARD_ROWS') {
          const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
          const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
          const targetSheet = findTargetSheet(currentWb, p.sheetName);

          const rawRows: Array<Record<string, any>> = Array.isArray(p.rows) ? p.rows : [];
          const addedRows: WorkBoardRow[] = rawRows.map((rowObj, rIdx) => {
            const cells: Record<string, string> = {};
            const metaKeys = new Set(['done', 'costFcfa', 'location', 'rowBg', 'completedAt']);
            const objEntries = Object.entries(rowObj || {})
              .filter(([k]) => !metaKeys.has(k))
              .map(([k, v]) => [normKey(k), String(v ?? '')] as const);
            let statusIsDone = false;
            targetSheet.columns.forEach((col, cIdx) => {
              const cNorm = normKey(col.label);
              const kNorm = normKey(col.key);
              const found = objEntries.find(
                ([ek]) => ek === cNorm || ek === kNorm || (cNorm.length >= 3 && (ek.includes(cNorm) || cNorm.includes(ek)))
              );
              if (found) {
                cells[col.id] = found[1];
                if ((kNorm === 's' || cNorm === 's') && ['OK', 'FAIT', 'CLOS'].includes(found[1].trim().toUpperCase())) {
                  statusIsDone = true;
                }
              } else if (cIdx === 0 && (cNorm === 'n' || cNorm === 'no' || kNorm === 'num')) {
                cells[col.id] = String(targetSheet.rows.length + rIdx + 1);
              } else {
                cells[col.id] = '';
              }
            });
            const isDone = rowObj?.done !== undefined ? Boolean(rowObj.done) : statusIsDone;
            const sCol = targetSheet.columns.find((c) => c.key === 's' || c.label.trim().toUpperCase() === 'S');
            if (isDone && sCol && !cells[sCol.id]) {
              cells[sCol.id] = 'OK';
            }
            const costNum = Number(rowObj?.costFcfa || 0);
            const costCol = targetSheet.columns.find(
              (c) => c.key === 'cost' || normKey(c.label).includes('cout') || normKey(c.label).includes('prix')
            );
            if (costNum > 0 && costCol && !cells[costCol.id]) {
              cells[costCol.id] = String(Math.round(costNum));
            }
            const locText = typeof rowObj?.location === 'string' ? rowObj.location.trim() : '';
            const locCol = targetSheet.columns.find(
              (c) => c.key === 'location' || normKey(c.label).includes('lieu') || normKey(c.label).includes('endroit')
            );
            if (locText && locCol && !cells[locCol.id]) {
              cells[locCol.id] = locText;
            }
            const finalLoc = locText || (locCol ? String(cells[locCol.id] || '').trim() : '');
            return {
              id: makeWorkBoardId('row'),
              cells,
              styles: {},
              ...(isDone ? { done: true, completedAt: rowObj?.completedAt || todayIso } : {}),
              ...(costNum > 0 ? { costFcfa: Math.round(costNum) } : {}),
              ...(finalLoc ? { location: finalLoc.slice(0, 140) } : {}),
              ...(typeof rowObj?.rowBg === 'string' && rowObj.rowBg ? { rowBg: rowObj.rowBg } : {}),
            };
          });

          // Remplace d'abord les lignes complètement vides en bas si nécessaire ou ajoute proprement
          const indexIds = new Set(targetSheet.columns.filter((c) => c.isRowIndex).map((c) => c.id));
          const isRowBlank = (r: WorkBoardRow) =>
            !r.done &&
            !Object.entries(r.cells).some(([cid, v]) => !indexIds.has(cid) && String(v || '').trim().length > 0);
          const mergedRows = [...targetSheet.rows];
          for (const newRow of addedRows) {
            const firstBlankIdx = mergedRows.findIndex(isRowBlank);
            if (firstBlankIdx >= 0) {
              mergedRows[firstBlankIdx] = newRow;
            } else {
              mergedRows.push(newRow);
            }
          }

          const updatedTarget = renumberSheetRows({
            ...targetSheet,
            rows: mergedRows,
            updatedAt: new Date().toISOString(),
          });
          let nextWb: WorkBoardsWorkbook = {
            ...currentWb,
            activeSheetId: targetSheet.id,
            sheets: currentWb.sheets.map((s) => (s.id === targetSheet.id ? updatedTarget : s)),
          };
          if (p.syncToMonth !== false) {
            nextWb = syncWorkbookToMonthly(nextWb).workbook;
          }
          await MaintProAPI.saveWorkboards(nextWb);
          notifyWorkboardsUpdated();
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `${addedRows.length} ligne(s) ajoutée(s) dans « ${targetSheet.tabLabel} »${p.syncToMonth !== false ? ' et consolidées dans Activités du Mois' : ''}.`,
            targetSection: 'workboards',
          });
        } else if (act.type === 'UPDATE_WORKBOARD_CELLS') {
          const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
          const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
          let targetSheet = findTargetSheet(currentWb, p.sheetName);
          const updates: Array<any> = Array.isArray(p.updates) ? p.updates : [];
          let touched = 0;

          for (const upd of updates) {
            const rowIdx = Math.max(0, Number(upd?.rowNumber || 1) - 1);
            const row = targetSheet.rows[rowIdx];
            if (!row) continue;
            if (upd.cells && typeof upd.cells === 'object') {
              for (const [colKey, val] of Object.entries(upd.cells as Record<string, string>)) {
                const col = findTargetColumn(targetSheet, colKey);
                if (col && !col.isRowIndex) {
                  targetSheet = updateCellValueInSheet(targetSheet, row.id, col.id, String(val ?? ''));
                }
              }
            }
            if (upd.done !== undefined) {
              targetSheet = toggleRowDoneInSheet(targetSheet, row.id, Boolean(upd.done));
            }
            if (upd.costFcfa !== undefined || upd.location !== undefined || upd.completedAt) {
              const costVal = upd.costFcfa !== undefined ? Math.max(0, Math.round(Number(upd.costFcfa))) : undefined;
              const locVal = upd.location !== undefined ? String(upd.location || '').trim().slice(0, 140) : undefined;
              const costCol = targetSheet.columns.find(
                (c) => c.key === 'cost' || normKey(c.label).includes('cout') || normKey(c.label).includes('prix')
              );
              const locCol = targetSheet.columns.find(
                (c) => c.key === 'location' || normKey(c.label).includes('lieu') || normKey(c.label).includes('endroit')
              );
              targetSheet = {
                ...targetSheet,
                rows: targetSheet.rows.map((r) => {
                  if (r.id !== row.id) return r;
                  const nextCells = { ...r.cells };
                  if (costVal !== undefined && costCol) {
                    nextCells[costCol.id] = costVal > 0 ? String(costVal) : '';
                  }
                  if (locVal !== undefined && locCol) {
                    nextCells[locCol.id] = locVal;
                  }
                  return {
                    ...r,
                    ...(costVal !== undefined ? { costFcfa: costVal } : {}),
                    ...(locVal !== undefined ? { location: locVal || undefined } : {}),
                    ...(upd.completedAt ? { completedAt: String(upd.completedAt) } : {}),
                    cells: nextCells,
                  };
                }),
                updatedAt: new Date().toISOString(),
              };
            }
            touched++;
          }

          const syncedWb = syncWorkbookToMonthly({
            ...currentWb,
            activeSheetId: targetSheet.id,
            sheets: currentWb.sheets.map((s) => (s.id === targetSheet.id ? targetSheet : s)),
          }).workbook;
          await MaintProAPI.saveWorkboards(syncedWb);
          notifyWorkboardsUpdated();
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `${touched} ligne(s) mise(s) à jour dans « ${targetSheet.tabLabel} ».`,
            targetSection: 'workboards',
          });
        } else if (act.type === 'FORMAT_WORKBOARD') {
          const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
          const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
          let targetSheet = findTargetSheet(currentWb, p.sheetName);
          const target: 'cell' | 'row' | 'column' =
            p.target === 'cell' || p.target === 'column' ? p.target : 'row';
          const rowIdx = p.rowNumber ? Math.max(0, Number(p.rowNumber) - 1) : -1;
          const targetRow = rowIdx >= 0 ? targetSheet.rows[rowIdx] : undefined;
          const targetCol = p.columnName ? findTargetColumn(targetSheet, p.columnName) : undefined;
          const stylePatch = p.style && typeof p.style === 'object' ? p.style : undefined;

          if (target === 'cell' && targetRow && targetCol && stylePatch) {
            targetSheet = updateCellStyleInSheet(targetSheet, targetRow.id, targetCol.id, stylePatch);
          } else if (target === 'row' && targetRow) {
            if (stylePatch) {
              targetSheet = applyStyleToRowInSheet(targetSheet, targetRow.id, stylePatch);
              if (stylePatch.bgColor) {
                targetSheet = {
                  ...targetSheet,
                  rows: targetSheet.rows.map((r) =>
                    r.id === targetRow.id ? { ...r, rowBg: stylePatch.bgColor } : r
                  ),
                };
              }
            }
            if (p.height !== undefined) {
              targetSheet = resizeRowInSheet(targetSheet, targetRow.id, Number(p.height));
            }
          } else if (target === 'column' && targetCol) {
            if (stylePatch) {
              targetSheet = applyStyleToColumnInSheet(targetSheet, targetCol.id, stylePatch);
            }
            if (p.width !== undefined) {
              targetSheet = resizeColumnInSheet(targetSheet, targetCol.id, Number(p.width));
            }
          }

          await MaintProAPI.saveWorkboards({
            ...currentWb,
            activeSheetId: targetSheet.id,
            sheets: currentWb.sheets.map((s) => (s.id === targetSheet.id ? targetSheet : s)),
          });
          notifyWorkboardsUpdated();
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Mise en forme appliquée sur « ${targetSheet.tabLabel} ».`,
            targetSection: 'workboards',
          });
        } else if (act.type === 'ADD_WORKBOARD_COLUMN') {
          const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
          const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
          const targetSheet = findTargetSheet(currentWb, p.sheetName);
          const colLabel = String(p.label || 'NOUVELLE COL.').trim();
          const { sheet: updatedSheet } = addColumnToSheet(targetSheet, colLabel, {
            width: p.width ? Number(p.width) : 120,
            headerColor: p.headerColor || undefined,
          });
          await MaintProAPI.saveWorkboards({
            ...currentWb,
            activeSheetId: updatedSheet.id,
            sheets: currentWb.sheets.map((s) => (s.id === updatedSheet.id ? updatedSheet : s)),
          });
          notifyWorkboardsUpdated();
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Colonne « ${colLabel.toUpperCase()} » ajoutée dans « ${updatedSheet.tabLabel} ».`,
            targetSection: 'workboards',
          });
        } else if (act.type === 'SYNC_WORKBOARD_MONTH') {
          const wbRes = await MaintProAPI.getWorkboards().catch(() => ({ workbook: null }));
          const currentWb = sanitizeLoadedWorkbook(wbRes?.workbook) || createDefaultWorkbook(false);
          let nextWb: WorkBoardsWorkbook = currentWb;
          if (p.autoComputePercentages !== false) {
            nextWb = {
              ...nextWb,
              sheets: nextWb.sheets.map((sh) => autoComputeSheetPercentages(sh).sheet),
            };
          }
          nextWb = syncWorkbookToMonthly(nextWb, typeof p.monthKey === 'string' ? p.monthKey : undefined).workbook;
          await MaintProAPI.saveWorkboards(nextWb);
          notifyWorkboardsUpdated();
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: 'Bilan Activités du Mois consolidé et pourcentages recalculés.',
            targetSection: 'workboards',
          });
        } else if (act.type === 'CREATE_TASK') {
          const res = await MaintProAPI.createTask({
            scheduledDate: p.scheduledDate || todayIso,
            dueDate: p.dueDate || p.scheduledDate || todayIso,
            assetId: p.assetId || 'custom',
            assetName: p.assetName || 'Équipement atelier',
            maintenanceType: p.maintenanceType || 'CORRECTIF',
            title: p.title,
            description: p.description || '',
            priority: p.priority || 'NORMALE',
            status: 'A_FAIRE',
            technicianIds: [],
            hseChecks: {},
            timerRunning: false,
            elapsedSeconds: 0,
            downtimeMinutes: 0,
            estimatedCostFcfa: Number(p.estimatedCostFcfa || 0),
            photos: [],
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Ordre de travail ${res.workOrderNumber || ''} créé.`,
            targetSection: 'schedule',
          });
        } else if (act.type === 'CREATE_REQUEST') {
          const res = await MaintProAPI.createRequest({
            assetId: p.assetId,
            assetName: p.assetName || 'Équipement à préciser',
            location: p.location || '',
            title: p.title,
            category: p.category || 'Correctif',
            priority: p.priority || 'HAUTE',
            description: p.description || '',
            requesterName: displayName,
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Demande ${res.item?.number || ''} enregistrée.`,
            targetSection: 'requests',
          });
        } else if (act.type === 'CREATE_TEAM_MEMBER') {
          await MaintProAPI.createTeamMember({
            name: p.name,
            role: p.role || 'TECHNICIEN',
            specialty: p.specialty || 'Maintenance générale',
            phone: p.phone || '',
            email: p.email || '',
            presence: p.presence || 'PRESENT',
            hourlyRateFcfa: Number(p.hourlyRateFcfa || 0),
            skills: Array.isArray(p.skills) ? p.skills : [],
            certifications: Array.isArray(p.certifications) ? p.certifications : [],
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `${p.name} ajouté(e) dans l’équipe.`,
            targetSection: 'team',
          });
        } else if (act.type === 'CREATE_ASSET') {
          await MaintProAPI.createAsset({
            code: p.code || 'EQ-NEW',
            name: p.name,
            category: p.category || 'Équipements',
            brandModel: p.brandModel || '',
            serialNumber: p.serialNumber || '',
            location: p.location || '',
            status: p.status || 'EN_MARCHE',
            criticality: p.criticality || 'B',
            preventiveEveryDays: Number(p.preventiveEveryDays || 30),
            lastMaintenanceDate: '',
            notes: p.notes || '',
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Équipement ${p.code || ''} enregistré.`,
            targetSection: 'assets',
          });
        } else if (act.type === 'CREATE_BILLING_DOC') {
          const res = await MaintProAPI.createBillingDoc({
            type: p.type === 'FACTURE' ? 'FACTURE' : 'DEVIS',
            status: 'BROUILLON',
            number: '',
            date: p.date || todayIso,
            validUntil: p.validUntil || undefined,
            clientOrService: p.clientOrService || 'Service interne',
            contactPhone: p.contactPhone || '',
            assetName: p.assetName || '',
            subject: p.subject || 'Document importé',
            applyVat: Boolean(p.applyVat),
            vatRate: Number(p.vatRate ?? state.settings.defaultVatRate ?? 18),
            notes: p.notes || '',
            lines: Array.isArray(p.lines) ? p.lines : [],
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Document ${res.number || ''} enregistré en Brouillon.`,
            targetSection: 'billing',
          });
        } else if (act.type === 'CREATE_STOCK_PART') {
          await MaintProAPI.createStockPart({
            reference: p.reference || 'REF-NEW',
            name: p.name,
            category: p.category || 'Pièces détachées',
            quantity: Number(p.quantity || 0),
            minQuantity: Number(p.minQuantity || 1),
            unit: p.unit || 'unité',
            unitCostFcfa: Number(p.unitCostFcfa || 0),
            location: p.location || '',
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Pièce « ${p.name} » ajoutée au magasin.`,
            targetSection: 'vouchers',
          });
        } else if (act.type === 'CREATE_MISSING_PART') {
          await MaintProAPI.createMissingPart({
            name: p.name,
            reference: p.reference || '',
            quantity: Number(p.quantity || 1),
            unitCostFcfa: Number(p.unitCostFcfa || 0),
            assetName: p.assetName || '',
            urgency: p.urgency || 'HAUTE',
            status: 'A_ACHETER',
            requestedDate: todayIso,
            supplier: p.supplier || '',
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Pièce manquante « ${p.name} » enregistrée.`,
            targetSection: 'vouchers',
          });
        } else if (act.type === 'CREATE_PM_PLAN') {
          const res = await MaintProAPI.createPmPlan({
            title: p.title,
            assetName: p.assetName || '',
            triggerType: p.triggerType || 'CALENDAIRE',
            intervalDays: Number(p.intervalDays || 30),
            estimatedMinutes: Number(p.estimatedMinutes || 60),
            nextDueDate: p.nextDueDate || todayIso,
            checklist: Array.isArray(p.checklist) ? p.checklist : [],
            notes: p.notes || '',
          });
          mutated = true;
          results.push({
            actionId: act.id,
            label: act.label,
            ok: true,
            detail: `Plan préventif ${res.code || ''} créé.`,
            targetSection: 'preventive',
          });
        }
      } catch (err: any) {
        results.push({
          actionId: act.id,
          label: act.label,
          ok: false,
          detail: err?.message || 'Erreur lors de l’enregistrement.',
          targetSection: act.targetSection,
        });
      }
    }

    if (mutated) {
      await loadFromCloud(true);
    }
    return results;
  };

  /* ------------------------------------------------------------------------ */
  /* ARCHITECTURE DE NAVIGATION PROFESSIONNELLE EN 5 RUBRIQUES (§4)          */
  /* ------------------------------------------------------------------------ */

  const navGroups: Array<{ id: NavGroupId; label: string; items: NavEntry[] }> = [
    {
      id: 'PILOTAGE',
      label: 'PILOTAGE',
      items: [
        { id: 'dashboard', label: 'Vue d’ensemble', icon: LayoutDashboard },
        { id: 'lia', label: 'IA Maintenance', icon: Bot, useDelmasRobot: true },
      ],
    },
    {
      id: 'MAINTENANCE',
      label: 'MAINTENANCE',
      items: [
        { id: 'requests', label: 'Demandes (DI)', icon: Inbox, count: openRequestsCount || undefined, countTone: 'warn' },
        { id: 'schedule', label: 'Ordres de travail', icon: CalendarCheck2, count: openTasksCount || undefined, countTone: 'neutral' },
        { id: 'preventive', label: 'Préventif & compteurs', icon: CalendarClock, count: duePmCount || undefined, countTone: 'warn' },
        { id: 'inspections', label: 'Inspections & rondes', icon: ClipboardCheck },
        { id: 'workboards', label: 'Tableaux de suivi', icon: Table2 },
      ],
    },
    {
      id: 'RESSOURCES',
      label: 'RESSOURCES',
      items: [
        { id: 'assets', label: 'Parc équipements', icon: Cog, count: stoppedMachinesCount || undefined, countTone: 'danger' },
        { id: 'sites', label: 'Sites & zones', icon: Building2 },
        { id: 'vouchers', label: 'Magasin & stocks', icon: Package, count: pendingVouchersAndLowStockCount || undefined, countTone: 'warn' },
        { id: 'suppliers', label: 'Fournisseurs', icon: Building },
        { id: 'team', label: 'Équipes & habilitations', icon: Users },
      ],
    },
    {
      id: 'ANALYSE',
      label: 'ANALYSE',
      items: [
        { id: 'billing', label: 'Devis & factures', icon: FileSpreadsheet },
        { id: 'reports', label: 'Rapports & KPIs', icon: BarChart3 },
      ],
    },
    {
      id: 'ADMINISTRATION',
      label: 'ADMINISTRATION',
      items: [
        { id: 'documents', label: 'Documents & audit', icon: FileText },
        { id: 'settings', label: 'Paramètres', icon: Settings },
        { id: 'guide', label: 'Guide d’utilisation', icon: HelpCircle },
      ],
    },
  ];

  const sectionMeta: Record<MaintSection, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'Vue d’ensemble maintenance',
      subtitle: `${state.settings.workshopName} · Indicateurs temps réel & alertes prioritaires`,
    },
    lia: {
      title: 'IA Maintenance',
      subtitle: 'Agent Delmas — Votre assistant technique StudyCloud Maintenance',
    },
    requests: {
      title: 'Demandes d’intervention (DI)',
      subtitle: 'Signalements web & QR, qualification des priorités et conversion en Ordres de Travail',
    },
    schedule: {
      title: 'Ordres de travail & planning',
      subtitle: 'Suivi opérationnel, consignation HSE, chronomètre, consommation stock, photos et notes vocales',
    },
    preventive: {
      title: 'Maintenance préventive & compteurs',
      subtitle: 'Gammes calendaires, par compteur ou conditionnelles avec déclenchement d’OT préventifs',
    },
    inspections: {
      title: 'Inspections & rondes terrain',
      subtitle: 'Checklists mesurées, détection d’anomalies et remontée directe en Demande d’Intervention',
    },
    workboards: {
      title: 'Tableaux de suivi atelier (synchronisés Cloud)',
      subtitle: 'Suivi journalier & hebdomadaire synchronisé sur votre compte, export Excel et PDF paysage',
    },
    assets: {
      title: 'Parc équipements & QR Codes',
      subtitle: 'Hiérarchie multi-sites, criticité A/B/C, historique non effaçable, import CSV et étiquettes QR',
    },
    sites: {
      title: 'Sites, bâtiments & zones',
      subtitle: 'Organisation multi-sites et filtrage global des équipements et indicateurs',
    },
    vouchers: {
      title: 'Magasin, bons papier & stocks',
      subtitle: 'Stock transactionnel avec journal des mouvements, bons signés caisse et pièces manquantes',
    },
    suppliers: {
      title: 'Fournisseurs & contrats SAV',
      subtitle: 'Annuaire technique, délais d’approvisionnement, contrats et évaluations',
    },
    team: {
      title: 'Équipes, compétences & habilitations',
      subtitle: 'Techniciens, spécialités, taux horaires, présences et suivi d’expiration des habilitations',
    },
    billing: {
      title: 'Coûts, devis & factures',
      subtitle: 'Devis, conversion facture, verrouillage comptable des documents validés/payés et PDF',
    },
    reports: {
      title: 'Rapports Direction & KPIs',
      subtitle: 'Disponibilité, MTTR, MTBF explicables, analyse coûts/arrêts, export PDF et Excel',
    },
    documents: {
      title: 'Documents techniques (GED) & Journal d’audit',
      subtitle: 'Notices, schémas, certificats versionnés dans votre espace privé et historique immuable',
    },
    settings: {
      title: 'Paramètres & stockage Cloud',
      subtitle: 'Identité organisation, budget, catégories, checklist HSE, thème et espace de stockage',
    },
    guide: {
      title: 'Guide d’utilisation & Formation',
      subtitle: 'Apprenez tous les sigles (OT, DI, GMAO, MTTR, HSE…), chaque menu, chaque bouton et des exemples pas à pas',
    },
  };

  /* ------------------------------------------------------------------------ */
  /* ÉCRAN D'AUTHENTIFICATION OBLIGATOIRE                                     */
  /* ------------------------------------------------------------------------ */
  if (authRequired) {
    return (
      <div className="maintpro-shell w-full h-full flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-6 text-center space-y-4">
          <div className="w-11 h-11 mx-auto rounded-md bg-[#EFF4FF] dark:bg-blue-500/15 border border-[#2457D6]/30 flex items-center justify-center text-[#2457D6] dark:text-blue-400">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold">Connexion StudyCloud requise</h2>
            <p className="text-xs text-slate-600 dark:text-[#9AAAB6] mt-1.5 leading-relaxed">
              Votre espace StudyCloud Maintenance est isolé sur votre compte et protégé. Connectez-vous pour y accéder.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetViewerExpand();
              onBack();
            }}
            className="h-9 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
          >
            Retour à StudyCloud
          </button>
        </div>
      </div>
    );
  }

  const selectSection = (sec: MaintSection) => {
    setActiveSection(sec);
    setIsMobileSidebarOpen(false);
  };

  const renderSidebarInner = (isMobile = false) => {
    const compact = !isMobile && sidebarCollapsed;
    return (
      <div className="flex flex-col h-full bg-white dark:bg-[#18222D] border-r border-slate-200 dark:border-[#293746] select-none">
        {/* En-tête Brand compact (identique Espace Cloud Pro) */}
        <div className={`h-14 px-3 border-b border-slate-200 dark:border-[#293746] flex items-center ${compact ? 'justify-center' : 'justify-between'} gap-2 shrink-0`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] p-0.5 flex items-center justify-center shrink-0">
              <MaintPro3DIcon className="w-full h-full" />
            </div>
            {!compact && (
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold tracking-tight leading-tight truncate">
                  StudyCloud <span className="text-[#2457D6] dark:text-[#E37835]">Maintenance</span>
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-[#7E94A6] truncate leading-tight">
                  {state.settings.workshopName}
                </div>
              </div>
            )}
          </div>
          {isMobile && (
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(false)}
              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] flex items-center justify-center text-slate-500 dark:text-[#9AAAB6] cursor-pointer"
              aria-label="Fermer le menu"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation 5 rubriques repliables au clic */}
        <nav className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3">
          {navGroups.map((group) => {
            const isGroupClosed = !compact && collapsedGroups[group.id];
            return (
              <div key={group.id} className="space-y-0.5">
                {!compact ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                    }
                    className="w-full px-2 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#6C8090] hover:text-slate-600 dark:hover:text-[#9AAAB6] cursor-pointer"
                  >
                    <span>{group.label}</span>
                    {isGroupClosed ? (
                      <ChevronRight className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                ) : (
                  <div className="mx-2 my-1 border-t border-slate-200/70 dark:border-[#293746]/70 first:hidden" />
                )}

                {!isGroupClosed &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={item.label}
                        onClick={() => selectSection(item.id)}
                        className={`relative w-full flex items-center ${
                          compact ? 'justify-center px-0' : 'justify-between px-2.5'
                        } h-8 rounded-md text-[12.5px] transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#EFF4FF] dark:bg-[#243442] text-[#2457D6] dark:text-[#E7EDF2] font-semibold'
                            : 'text-slate-600 dark:text-[#9AAAB6] hover:text-slate-900 dark:hover:text-[#E7EDF2] hover:bg-slate-100/80 dark:hover:bg-[#1F2C39] font-medium'
                        }`}
                      >
                        {isActive && (
                          <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#2457D6] dark:bg-[#E37835]" />
                        )}
                        <span className="flex items-center gap-2.5 min-w-0">
                          {item.useDelmasRobot ? (
                            <DelmasRobot size={19} variant="blue" floating />
                          ) : (
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isActive
                                  ? 'text-[#2457D6] dark:text-[#E37835]'
                                  : 'text-slate-400 dark:text-[#7E94A6]'
                              }`}
                            />
                          )}
                          {!compact && <span className="truncate">{item.label}</span>}
                        </span>
                        {!compact && item.id === 'lia' && maintAiRunningCount > 0 && (
                          <span
                            className="inline-flex items-center gap-1.5 shrink-0"
                            title={`${maintAiRunningCount} tâche(s) IA en cours en arrière-plan`}
                          >
                            <AiBreathingLoader size="sm" tone="blue" />
                            {maintAiRunningCount > 1 && (
                              <span className="text-[10px] font-bold tabular-nums text-[#2457D6] dark:text-blue-400">
                                {maintAiRunningCount}
                              </span>
                            )}
                          </span>
                        )}
                        {!compact && typeof item.count === 'number' && item.count > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                              item.countTone === 'danger'
                                ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                                : item.countTone === 'warn'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-[#141E27] dark:text-[#9AAAB6]'
                            }`}
                          >
                            {item.count > 99 ? '99+' : item.count}
                          </span>
                        )}
                        {compact && item.id === 'lia' && maintAiRunningCount > 0 && (
                          <span className="absolute top-1 right-1.5 w-2 h-2 rounded-full bg-[#2457D6] dark:bg-blue-400 ai-breathe-core" />
                        )}
                        {compact && typeof item.count === 'number' && item.count > 0 && (
                          <span className="absolute top-1 right-1.5 w-1.5 h-1.5 rounded-full bg-[#D96B27]" />
                        )}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        {/* Pied de barre latérale : Stockage Cloud compact (style Espace Cloud Pro) */}
        <div className="p-2.5 border-t border-slate-200 dark:border-[#293746] shrink-0">
          {compact ? (
            <button
              type="button"
              onClick={() => selectSection('settings')}
              title={`Stockage Maintenance : ${formatStorageBytesFr(storageUsage?.totalBytes || 0)}`}
              className="w-full h-8 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#1F2C39] flex items-center justify-center text-slate-500 dark:text-[#9AAAB6] cursor-pointer"
            >
              <HardDrive className="w-4 h-4" />
            </button>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-[#9AAAB6] font-medium flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5" />
                  Stockage total
                </span>
                <span className="font-semibold tabular-nums">
                  {formatStorageBytesFr(storageUsage?.totalBytes || 0)}
                </span>
              </div>
              {onOpenPricing && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    onOpenPricing('storage');
                  }}
                  className="w-full h-8 rounded-md bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] border border-slate-300 dark:border-[#354857] text-[11.5px] font-medium transition-colors cursor-pointer"
                >
                  Gérer le forfait stockage
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="maintpro-shell w-full h-full flex overflow-hidden">
      {/* Barre latérale Desktop fixe et repliable */}
      <aside
        aria-label="Navigation StudyCloud Maintenance"
        className={`hidden lg:block shrink-0 h-full transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-16' : 'w-[244px]'
        }`}
      >
        {renderSidebarInner(false)}
      </aside>

      {/* Tiroir Mobile / Tablette dégagé au-dessus de la barre basse StudyCloud */}
      {isMobileSidebarOpen && (
        <div
          className={`fixed inset-x-0 top-0 ${
            viewerExpandLevel >= 3
              ? 'bottom-0'
              : 'bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0'
          } z-[110] lg:hidden flex`}
        >
          <div
            className="absolute inset-0 bg-slate-950/60"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <div className="relative z-10 w-[272px] max-w-[84vw] h-full shadow-2xl">
            {renderSidebarInner(true)}
          </div>
        </div>
      )}

      {/* Zone de travail principale */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        {/* Barre supérieure professionnelle compacte (style Espace Cloud Pro) */}
        <header className="shrink-0 h-14 px-3 sm:px-4 bg-white dark:bg-[#1B2632] border-b border-slate-200 dark:border-[#293746] flex items-center justify-between gap-2">
          {/* Gauche : Menu / Replier + Sélecteur Site + Recherche globale */}
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="lg:hidden w-8 h-8 rounded-md border border-slate-300 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              title={sidebarCollapsed ? 'Déplier la barre latérale' : 'Replier la barre latérale'}
              className="hidden lg:inline-flex w-8 h-8 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#263744] items-center justify-center text-slate-600 dark:text-[#9AAAB6] shrink-0 cursor-pointer"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>

            {state.sites.length > 0 && (
              <select
                value={selectedSiteId}
                onChange={(e) => setSelectedSiteId(e.target.value)}
                aria-label="Filtrer par site"
                className="hidden sm:block h-8 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] text-xs max-w-[160px] shrink-0"
              >
                <option value="">Tous les sites</option>
                {state.sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            )}

            {/* Recherche globale */}
            <div ref={searchRef} className="relative flex-1 max-w-sm min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#7E94A6] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalSearch}
                onFocus={() => setGlobalSearchOpen(true)}
                onChange={(e) => {
                  setGlobalSearch(e.target.value);
                  setGlobalSearchOpen(true);
                }}
                placeholder="Rechercher équipement, OT, DI, pièce..."
                aria-label="Recherche globale Maintenance"
                className="w-full h-8 pl-8 pr-7 rounded-md border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] focus:border-[#2457D6] dark:focus:border-[#E37835] text-xs outline-none transition-colors"
              />
              {globalSearch && (
                <button
                  type="button"
                  onClick={() => setGlobalSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {globalSearchOpen && globalSearchResults && (
                <div className="fixed sm:absolute left-2 right-2 sm:left-0 sm:right-0 top-[60px] sm:top-full sm:mt-1.5 z-50 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] shadow-2xl max-h-[60dvh] overflow-y-auto p-2 text-xs">
                  {globalSearchResults.total === 0 ? (
                    <div className="py-5 text-center text-slate-500 dark:text-[#9AAAB6]">
                      Aucun résultat pour « {globalSearch} »
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {globalSearchResults.assets.length > 0 && (
                        <div>
                          <div className="px-2 py-0.5 text-[10px] font-bold uppercase text-slate-400">Équipements</div>
                          {globalSearchResults.assets.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                setGlobalSearchOpen(false);
                                setActiveSection('assets');
                              }}
                              className="w-full px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="truncate font-medium">{a.code} — {a.name}</span>
                              <span className="text-[10.5px] text-slate-500 shrink-0">{a.location}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {globalSearchResults.tasks.length > 0 && (
                        <div>
                          <div className="px-2 py-0.5 text-[10px] font-bold uppercase text-slate-400">Ordres de travail</div>
                          {globalSearchResults.tasks.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setGlobalSearchOpen(false);
                                setSelectedDate(t.scheduledDate || todayIso);
                                setActiveSection('schedule');
                                setActiveDetailTaskId(t.id);
                              }}
                              className="w-full px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="truncate font-medium">{t.workOrderNumber ? `${t.workOrderNumber} · ` : ''}{t.title}</span>
                              <span className="text-[10.5px] text-slate-500 shrink-0">{t.assetName}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {globalSearchResults.requests.length > 0 && (
                        <div>
                          <div className="px-2 py-0.5 text-[10px] font-bold uppercase text-slate-400">Demandes (DI)</div>
                          {globalSearchResults.requests.map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                setGlobalSearchOpen(false);
                                setActiveSection('requests');
                              }}
                              className="w-full px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="truncate font-medium">{r.number} — {r.title}</span>
                              <span className="text-[10.5px] text-slate-500 shrink-0">{r.status}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {globalSearchResults.stock.length > 0 && (
                        <div>
                          <div className="px-2 py-0.5 text-[10px] font-bold uppercase text-slate-400">Stock magasin</div>
                          {globalSearchResults.stock.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                setGlobalSearchOpen(false);
                                setActiveSection('vouchers');
                              }}
                              className="w-full px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="truncate font-medium">{s.reference} — {s.name}</span>
                              <span className="text-[10.5px] text-slate-500 shrink-0">Qté {s.quantity}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {pendingOps > 0 && (
              <Loader2 className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400 animate-spin shrink-0" />
            )}
          </div>

          {/* Droite : IA Maintenance + ? Guide + Création rapide + Sombre/Clair StudyCloud + Alertes + Retour + Expand + Profil */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Bouton IA Maintenance avec robot bleu animé (Desktop uniquement : sur téléphone, il est déjà dans le menu latéral gauche) */}
            <button
              type="button"
              onClick={() => selectSection('lia')}
              title="Ouvrir IA Maintenance — Agent Delmas"
              aria-label="Ouvrir IA Maintenance"
              className={`hidden lg:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSection === 'lia'
                  ? 'bg-[#EFF4FF] dark:bg-blue-500/20 border-[#2457D6] dark:border-blue-500 text-[#2457D6] dark:text-blue-300'
                  : 'border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] text-slate-700 dark:text-[#E7EDF2]'
              }`}
            >
              <DelmasRobot size={18} variant="blue" floating />
              <span className="hidden xl:inline">IA Maintenance</span>
            </button>

            {/* Bouton ? Guide placé juste devant + Intervention */}
            <button
              type="button"
              onClick={() => selectSection('guide')}
              title="Apprendre comment fonctionne StudyCloud Maintenance (sigles, menus, boutons et exemples)"
              aria-label="Guide d’utilisation StudyCloud Maintenance"
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSection === 'guide'
                  ? 'bg-[#EFF4FF] dark:bg-blue-500/20 border-[#2457D6] dark:border-blue-500 text-[#2457D6] dark:text-blue-300'
                  : 'border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] text-slate-700 dark:text-[#E7EDF2]'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400 shrink-0" />
              <span className="hidden sm:inline">Guide</span>
            </button>

            {/* Bouton Création Rapide (carré, sans doublon) */}
            <div ref={quickCreateRef} className="relative flex items-stretch">
              <button
                type="button"
                onClick={() => openUrgencyForAsset()}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-l-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                title="Déclarer une intervention urgente"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Intervention</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickCreateOpen((v) => !v)}
                aria-label="Menu création rapide"
                className="w-7 h-8 rounded-r-md bg-[#1D46B3] hover:bg-[#173A96] border-l border-white/15 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {quickCreateOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] shadow-2xl py-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      openUrgencyForAsset();
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-[#263744] font-semibold cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Panne urgente (arrêt machine)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      selectSection('requests');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#263744] cursor-pointer"
                  >
                    <Inbox className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
                    <span>Demande d’intervention (DI)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      selectSection('schedule');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#263744] cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5 text-slate-500" />
                    <span>Ordre de travail (OT)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      selectSection('preventive');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#263744] cursor-pointer"
                  >
                    <CalendarClock className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Plan préventif</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      selectSection('assets');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#263744] cursor-pointer"
                  >
                    <Cog className="w-3.5 h-3.5 text-slate-500" />
                    <span>Nouvel équipement</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      selectSection('vouchers');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#263744] cursor-pointer"
                  >
                    <Package className="w-3.5 h-3.5 text-amber-600" />
                    <span>Bon magasin / pièce</span>
                  </button>
                </div>
              )}
            </div>

            {/* Bouton Sombre / Clair connecté bidirectionnellement au thème StudyCloud */}
            <button
              type="button"
              onClick={toggleDark}
              title={isDark ? 'Passer en mode clair (synchronisé avec StudyCloud)' : 'Passer en mode sombre (synchronisé avec StudyCloud)'}
              aria-label={isDark ? 'Mode clair' : 'Mode sombre'}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] text-xs font-medium transition-colors cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              )}
              <span className="hidden md:inline">{isDark ? 'Clair' : 'Sombre'}</span>
            </button>

            {/* Centre de notifications / alertes réelles */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                title="Alertes et notifications maintenance"
                aria-label="Alertes maintenance"
                className="relative w-8 h-8 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#263744] inline-flex items-center justify-center text-slate-600 dark:text-[#9AAAB6] cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {state.alerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded bg-red-600 text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums">
                    {state.alerts.length > 9 ? '9+' : state.alerts.length}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-[60px] sm:top-full sm:mt-1.5 z-50 sm:w-80 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] shadow-2xl p-3 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-[#293746]">
                    <span className="font-bold">Notifications ({state.alerts.length})</span>
                    <div className="flex items-center gap-2">
                      {state.alerts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleClearAllNotifications()}
                          title="Supprimer toutes les notifications et libérer votre stockage"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Tout vider</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void handleUpdateSettings({
                            notificationsEnabled: state.settings.notificationsEnabled === false,
                          });
                        }}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                          state.settings.notificationsEnabled === false
                            ? 'border-slate-300 dark:border-[#293746] text-slate-500'
                            : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {state.settings.notificationsEnabled === false ? 'Désactivées' : 'Actives'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 space-y-1.5 max-h-64 overflow-y-auto">
                    {state.alerts.length === 0 ? (
                      <div className="py-5 text-center space-y-2 text-slate-500 dark:text-[#9AAAB6]">
                        <div>
                          {state.settings.notificationsEnabled === false
                            ? 'Les notifications sont désactivées.'
                            : 'Aucune notification active. Tout est nominal.'}
                        </div>
                        {(state.dismissedAlertsCount || 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleRestoreNotifications()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#293746] text-[11px] font-semibold text-[#2457D6] dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-[#141E27] cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Réafficher les alertes masquées ({state.dismissedAlertsCount})</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      state.alerts.slice(0, 12).map((al) => (
                        <div
                          key={al.id}
                          className="w-full p-2 rounded-md bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] border border-slate-200 dark:border-[#293746] flex items-start justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              selectSection(al.section);
                            }}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[10px] font-bold uppercase ${
                                  al.severity === 'CRITIQUE'
                                    ? 'text-red-600 dark:text-red-400'
                                    : al.severity === 'ATTENTION'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-[#2457D6] dark:text-blue-400'
                                }`}
                              >
                                {al.category}
                              </span>
                            </div>
                            <div className="font-semibold text-[11.5px] truncate mt-0.5">{al.title}</div>
                            <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] truncate">{al.detail}</div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteNotification(al.id)}
                            title="Supprimer cette notification"
                            aria-label="Supprimer cette notification"
                            className="w-6 h-6 rounded border border-slate-200 dark:border-[#293746] hover:border-red-300 text-slate-400 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center shrink-0 cursor-pointer mt-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                  {(state.dismissedAlertsCount || 0) > 0 && state.alerts.length > 0 && (
                    <div className="pt-2 mt-2 border-t border-slate-200 dark:border-[#293746] flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => void handleRestoreNotifications()}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-[#9AAAB6] hover:text-[#2457D6] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Réafficher masquées ({state.dismissedAlertsCount})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          void loadFromCloud(true);
                        }}
                        className="text-[11px] text-[#2457D6] dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Actualiser
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Retour StudyCloud (style Espace Cloud Pro) */}
            <button
              type="button"
              onClick={() => {
                resetViewerExpand();
                onBack();
              }}
              title="Retour à StudyCloud"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] text-xs font-medium cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden md:inline">StudyCloud</span>
            </button>

            {/* Bouton plein écran carré (remplace la pilule dégradée) */}
            <button
              type="button"
              onClick={() => setViewerExpandLevel(viewerExpandLevel >= 2 ? 1 : 2)}
              title={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran'}
              aria-label={viewerExpandLevel >= 2 ? 'Réduire' : 'Plein écran'}
              className="hidden sm:inline-flex w-8 h-8 rounded-md border border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] items-center justify-center text-slate-600 dark:text-[#9AAAB6] cursor-pointer"
            >
              {viewerExpandLevel >= 2 ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            {/* Profil StudyCloud */}
            <div ref={profileRef} className="relative pl-1.5 border-l border-slate-200 dark:border-[#293746]">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-1.5 py-0.5 px-1 rounded-md hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer"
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
                  className="w-7 h-7 rounded-md object-cover border border-slate-300 dark:border-[#E37835]/60 bg-white shrink-0"
                />
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
              </button>
              {profileOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] shadow-2xl py-1.5 text-xs">
                  <div className="px-3 py-2 border-b border-slate-200 dark:border-[#293746]">
                    <div className="font-bold truncate">{displayName}</div>
                    {accountEmail && (
                      <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] truncate">{accountEmail}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      selectSection('settings');
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#263744] cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-slate-500" />
                    <span>Paramètres atelier</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      toggleDark();
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#263744] cursor-pointer"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}</span>
                  </button>
                  {auth.logout && (
                    <>
                      <div className="my-1 border-t border-slate-200 dark:border-[#293746]" />
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          resetViewerExpand();
                          auth.logout();
                        }}
                        className="w-full px-3 py-2 flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/15 cursor-pointer"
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

        {/* Alerte Quota Stockage StudyCloud (HTTP 413) */}
        {quotaBanner && (
          <div className="shrink-0 px-4 py-2 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-300 dark:border-amber-800 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <HardDrive className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="font-medium truncate">{quotaBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setQuotaBanner(null)}
              className="p-1 rounded hover:bg-amber-200/50 dark:hover:bg-amber-900/50 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Corps principal */}
        {activeSection === 'workboards' && !isLoading && !loadError ? (
          <main className="flex-1 min-h-0 overflow-hidden">
            <WorkBoards3DView state={state} userId={user?.id} onToast={showToast} />
          </main>
        ) : activeSection === 'lia' && !isLoading && !loadError ? (
          <main className="flex-1 min-h-0 overflow-hidden">
            <MaintAiChatView
              onExecuteActions={handleExecuteAiActions}
              onNavigate={selectSection}
              onOpenAiCredits={onOpenPricing ? () => onOpenPricing('ai') : undefined}
              onStorageChanged={() => void loadFromCloud(true)}
              onToast={showToast}
            />
          </main>
        ) : (
          <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3.5 sm:p-5">
            <div className="max-w-[1440px] mx-auto pb-8 space-y-4">
              {/* PageHeader homogène (§4) */}
              <div className="flex flex-wrap items-end justify-between gap-2 pb-1">
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-bold tracking-tight leading-tight">
                    {sectionMeta[activeSection].title}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-[#9AAAB6] mt-0.5">
                    {sectionMeta[activeSection].subtitle}
                  </p>
                </div>
                {selectedSiteId && (
                  <button
                    type="button"
                    onClick={() => setSelectedSiteId('')}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[#EFF4FF] dark:bg-blue-500/15 border border-[#2457D6]/30 text-[11px] font-semibold text-[#2457D6] dark:text-blue-300 cursor-pointer"
                  >
                    <span>Site : {state.sites.find((s) => s.id === selectedSiteId)?.name}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {isLoading ? (
                <div className="py-20 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-6 h-6 text-[#2457D6] dark:text-blue-400 animate-spin" />
                  <div className="text-xs font-semibold text-slate-600 dark:text-[#9AAAB6]">
                    Chargement de StudyCloud Maintenance...
                  </div>
                </div>
              ) : loadError ? (
                <div className="max-w-lg mx-auto my-12 p-5 rounded-lg bg-white dark:bg-[#1B2632] border border-red-300 dark:border-red-800 text-center space-y-3">
                  <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 mx-auto" />
                  <div className="text-sm font-bold">Service temporairement indisponible</div>
                  <p className="text-xs text-slate-600 dark:text-[#9AAAB6]">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => void loadFromCloud(false)}
                    className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Réessayer</span>
                  </button>
                </div>
              ) : (
                <>
                  {activeSection === 'dashboard' && (
                    <DashboardView
                      state={state}
                      selectedSiteId={selectedSiteId}
                      onNavigate={selectSection}
                      onOpenUrgencyModal={() => openUrgencyForAsset()}
                      onToggleTaskResolved={handleToggleTaskResolved}
                      onOpenTaskDetail={(task) => {
                        setSelectedDate(task.scheduledDate || todayIso);
                        setActiveSection('schedule');
                        setActiveDetailTaskId(task.id);
                      }}
                      onExportWeeklyPdf={async () => {
                        await exportWeeklyReportPdf(state);
                        showToast('Bilan Hebdomadaire PDF téléchargé.');
                      }}
                      onDeleteNotification={(id) => void handleDeleteNotification(id)}
                      onClearAllNotifications={() => void handleClearAllNotifications()}
                      onRestoreNotifications={() => void handleRestoreNotifications()}
                    />
                  )}

                  {activeSection === 'requests' && (
                    <RequestsView
                      state={state}
                      selectedSiteId={selectedSiteId}
                      onCreateRequest={handleCreateRequest}
                      onUpdateRequest={handleUpdateRequest}
                      onConvertRequest={handleConvertRequest}
                      onDeleteRequest={handleDeleteRequest}
                      onOpenWorkOrder={(taskId) => {
                        setActiveSection('schedule');
                        setActiveDetailTaskId(taskId);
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
                      onConsumeTaskPart={handleConsumeTaskPart}
                      onUploadTaskPhoto={handleUploadTaskPhoto}
                      onDeleteTaskPhoto={handleDeleteTaskPhoto}
                      onUploadTaskVoice={handleUploadTaskVoice}
                      onDeleteTaskVoice={handleDeleteTaskVoice}
                      activeDetailTaskId={activeDetailTaskId}
                      onSelectDetailTaskId={setActiveDetailTaskId}
                      onToast={showToast}
                    />
                  )}

                  {activeSection === 'preventive' && (
                    <PreventiveView
                      state={state}
                      selectedSiteId={selectedSiteId}
                      onCreatePlan={handleCreatePmPlan}
                      onUpdatePlan={handleUpdatePmPlan}
                      onTriggerPlan={handleTriggerPmPlan}
                      onDeletePlan={handleDeletePmPlan}
                    />
                  )}

                  {activeSection === 'inspections' && (
                    <InspectionsView
                      state={state}
                      selectedSiteId={selectedSiteId}
                      onCreateInspection={handleCreateInspection}
                      onUpdateInspection={handleUpdateInspection}
                      onDeleteInspection={handleDeleteInspection}
                      onCreateRequestFromAnomaly={handleCreateRequestFromAnomaly}
                    />
                  )}

                  {activeSection === 'assets' && (
                    <AssetsView
                      state={state}
                      selectedSiteId={selectedSiteId}
                      onAddAsset={handleAddAsset}
                      onUpdateAsset={handleUpdateAsset}
                      onDeleteAsset={handleDeleteAsset}
                      onAddCategory={handleAddCategory}
                      onQuickReportBreakdown={(asset) => openUrgencyForAsset(asset)}
                      onReloadCloud={() => void loadFromCloud(true)}
                      onToast={showToast}
                    />
                  )}

                  {activeSection === 'sites' && (
                    <SitesView
                      state={state}
                      selectedSiteId={selectedSiteId}
                      onSelectSiteFilter={setSelectedSiteId}
                      onCreateSite={handleCreateSite}
                      onDeleteSite={handleDeleteSite}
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
                      onUpdateStockPart={handleUpdateStockPart}
                      onDeleteStockPart={handleDeleteStockPart}
                      onToast={showToast}
                    />
                  )}

                  {activeSection === 'suppliers' && (
                    <SuppliersView
                      state={state}
                      onCreateSupplier={handleCreateSupplier}
                      onDeleteSupplier={handleDeleteSupplier}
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

                  {activeSection === 'documents' && (
                    <DocumentsAuditView
                      state={state}
                      onUploadDocument={handleUploadDocument}
                      onDeleteDocument={handleDeleteDocument}
                      onRefreshAudit={async () => {
                        await loadFromCloud(true);
                        showToast('Journal d’audit actualisé.');
                      }}
                    />
                  )}

                  {activeSection === 'settings' && (
                    <SettingsView
                      settings={state.settings}
                      storageUsage={storageUsage}
                      accountEmail={accountEmail}
                      isDark={isDark}
                      onToggleDark={toggleDark}
                      onUpdateSettings={handleUpdateSettings}
                      onReloadCloud={() => {
                        void loadFromCloud(false);
                        showToast('Données synchronisées depuis votre compte.');
                      }}
                      onToast={showToast}
                    />
                  )}

                  {activeSection === 'guide' && (
                    <MaintGuideView onNavigate={selectSection} />
                  )}
                </>
              )}
            </div>
          </main>
        )}
      </div>

      {/* MODALE GLOBALE URGENCE PANNE */}
      {isUrgencyOpen && (
        <div className="fixed inset-0 z-[130] bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitUrgency}
            className="w-full max-w-md rounded-lg bg-white dark:bg-[#1B2632] border border-red-300 dark:border-red-800 overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 bg-red-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide">
                <AlertTriangle className="w-4 h-4" />
                <span>Déclarer une panne urgente (OT)</span>
              </div>
              <button
                type="button"
                onClick={() => setIsUrgencyOpen(false)}
                className="text-white/85 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Équipement en panne</label>
                <select
                  value={urgAssetId}
                  onChange={(e) => setUrgAssetId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                >
                  {state.assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                  <option value="CUSTOM">Autre équipement (saisie libre)</option>
                </select>
                {urgAssetId === 'CUSTOM' && (
                  <input
                    type="text"
                    value={urgCustomMachine}
                    onChange={(e) => setUrgCustomMachine(e.target.value)}
                    placeholder="Nom de l’équipement..."
                    className="mt-2 w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                  />
                )}
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Symptôme / Panne constatée *</label>
                <input
                  type="text"
                  required
                  value={urgTitle}
                  onChange={(e) => setUrgTitle(e.target.value)}
                  placeholder="Ex : Disjonction moteur principal + surchauffe..."
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Échéance souhaitée</label>
                  <input
                    type="date"
                    value={urgDueDate}
                    onChange={(e) => setUrgDueDate(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Technicien affecté</label>
                  <select
                    value={urgTechId}
                    onChange={(e) => setUrgTechId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                  >
                    <option value="">À affecter</option>
                    {state.team.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 dark:bg-[#18222D] border-t border-slate-200 dark:border-[#293746] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsUrgencyOpen(false)}
                className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Créer l’OT urgent
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast discret dégagé au-dessus de la barre mobile StudyCloud */}
      {toastMessage && (
        <div className="fixed bottom-[calc(76px+env(safe-area-inset-bottom,0px))] md:bottom-4 right-4 z-[140] px-3.5 py-2.5 rounded-md bg-slate-900 dark:bg-[#243442] text-white border border-slate-700 dark:border-[#354857] text-xs font-medium shadow-xl max-w-sm">
          {toastMessage}
        </div>
      )}
    </div>
  );
};
