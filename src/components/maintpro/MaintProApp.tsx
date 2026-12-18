import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarCheck2,
  ClipboardList,
  Cog,
  FileSpreadsheet,
  HardDrive,
  LayoutDashboard,
  Loader2,
  Lock,
  Menu,
  RefreshCw,
  Settings,
  Table2,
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
  MaintProStorageSummary,
  MaintSection,
  MaintTask,
  MaintVoucher,
  MissingPart,
  StockPart,
  TechnicianMember,
  WorkshopSettings,
  formatIsoDate,
  getEmptyMaintProState,
} from './types';
import { MaintPro3DIcon } from './MaintPro3DIcon';
import { DashboardView } from './DashboardView';
import { DailyScheduleView } from './DailyScheduleView';
import { AssetsView } from './AssetsView';
import { VouchersPartsView } from './VouchersPartsView';
import { BillingView } from './BillingView';
import { ReportsView, SettingsView, TeamView } from './TeamReportsSettingsViews';
import { WorkBoards3DView } from './WorkBoards3DView';
import { exportWeeklyReportPdf } from '../../utils/maintproExport';
import {
  MaintProAPI,
  MaintProApiError,
} from '../../services/maintProApi';

interface MaintProAppProps {
  onBack: () => void;
  user?: { id?: string; email?: string; name?: string } | null;
}

function makeClientId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export const MaintProApp: React.FC<MaintProAppProps> = ({ onBack, user }) => {
  const viewerExpandLevel = useViewerExpandLevel();

  const [state, setState] = useState<MaintProState>(() => getEmptyMaintProState());
  const [storageUsage, setStorageUsage] = useState<MaintProStorageSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quotaBanner, setQuotaBanner] = useState<string | null>(null);
  const [pendingOps, setPendingOps] = useState<number>(0);

  const [activeSection, setActiveSection] = useState<MaintSection>('dashboard');
  const [selectedDate, setSelectedDate] = useState<string>(() => formatIsoDate(new Date()));
  const [activeDetailTaskId, setActiveDetailTaskId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modale Urgence Panne accessible partout
  const [isUrgencyOpen, setIsUrgencyOpen] = useState(false);
  const [urgAssetId, setUrgAssetId] = useState<string>('CUSTOM');
  const [urgCustomMachine, setUrgCustomMachine] = useState('');
  const [urgTitle, setUrgTitle] = useState('');
  const [urgDueDate, setUrgDueDate] = useState(() => formatIsoDate(new Date()));
  const [urgTechId, setUrgTechId] = useState<string>('');

  const settingsTimerRef = useRef<number | null>(null);
  const pendingSettingsPatchRef = useRef<Partial<WorkshopSettings>>({});

  // Masquer automatiquement la barre latérale gauche de StudyCloud à l'entrée pour prendre tout l'écran
  useEffect(() => {
    setViewerExpandLevel(2);
    return () => {
      resetViewerExpand();
      if (settingsTimerRef.current) {
        window.clearTimeout(settingsTimerRef.current);
      }
    };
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

  // Chargement exclusif depuis Cloudflare D1 + R2 lié au compte StudyCloud déjà connecté (Bearer ou Cookie session)
  const loadFromCloud = useCallback(
    async (silent = false) => {
      if (!silent) {
        setIsLoading(true);
        setLoadError(null);
      }
      try {
        const res = await MaintProAPI.bootstrap();
        setState(res.state);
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
              : 'Impossible de charger votre atelier MaintPro depuis le serveur.';
          setLoadError(msg);
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    loadFromCloud(false);
  }, [loadFromCloud, user?.id]);

  const runMutation = useCallback(
    async <T,>(fn: () => Promise<T>, fallbackMsg: string, onRollback?: () => void): Promise<T | null> => {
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

  /* ------------------------------------------------------------------------ */
  /* HANDLERS MÉTIER 100% CONNECTÉS D1 + R2                                   */
  /* ------------------------------------------------------------------------ */

  const handleAddTask = (taskData: Omit<MaintTask, 'id' | 'createdAt'>) => {
    const id = makeClientId('tsk');
    const newTask: MaintTask = {
      ...taskData,
      id,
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
      () => MaintProAPI.createTask({ ...taskData, id }),
      'Impossible d’enregistrer cette panne en base.',
      () => setState(prevSnapshot)
    );
  };

  const handleUpdateTask = (taskId: string, patch: Partial<MaintTask>) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
    }));
    void runMutation(
      () => MaintProAPI.updateTask(taskId, patch),
      'Impossible de mettre à jour cette intervention.',
      () => setState(prevSnapshot)
    );
  };

  const handleToggleTaskResolved = (taskId: string) => {
    const target = state.tasks.find((t) => t.id === taskId);
    if (!target) return;
    const willResolve = target.status !== 'RESOLUE';
    const patch: Partial<MaintTask> = {
      status: willResolve ? 'RESOLUE' : 'A_FAIRE',
      completedDate: willResolve ? selectedDate : undefined,
      timerRunning: false,
    };
    const prevSnapshot = state;

    setState((prev) => {
      const updatedTasks = prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t));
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

    void runMutation(
      () => MaintProAPI.updateTask(taskId, patch),
      'Impossible de mettre à jour le statut de cette panne.',
      () => setState(prevSnapshot)
    );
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
        showToast('Ligne supprimée de la base Cloud.');
      },
      'Impossible de supprimer cette ligne.',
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
          (t.scheduledDate < dateIso && (t.status !== 'RESOLUE' || t.completedDate === dateIso));
        if (!belongsToDay) return true;
        if (mode === 'RESOLVED_ONLY') return t.status !== 'RESOLUE';
        return t.scheduledDate !== dateIso && t.completedDate !== dateIso;
      }),
    }));

    void runMutation(
      async () => {
        await MaintProAPI.clearDayTasks(dateIso, mode);
        showToast(mode === 'RESOLVED_ONLY' ? 'Lignes résolues effacées.' : 'Tableau du jour vidé.');
      },
      'Impossible de vider le tableau du jour.',
      () => setState(prevSnapshot)
    );
  };

  const handleUploadTaskPhoto = async (
    taskId: string,
    label: 'Avant' | 'Après' | 'Constat',
    dataUrl: string
  ): Promise<boolean> => {
    const res = await runMutation(
      () => MaintProAPI.uploadTaskPhoto(taskId, { label, dataUrl }),
      'Échec de l’envoi de la photo sur le stockage R2.'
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
      'Échec de l’envoi de la note vocale sur le stockage R2.'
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
    const id = makeClientId('ast');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      assets: [{ ...asset, id }, ...prev.assets],
    }));
    void runMutation(
      () => MaintProAPI.createAsset({ ...asset, id }),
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
        showToast('Équipement supprimé.');
      },
      'Impossible de supprimer cet équipement.',
      () => setState(prevSnapshot)
    );
  };

  const flushSettingsSave = useCallback(() => {
    const patch = { ...pendingSettingsPatchRef.current };
    pendingSettingsPatchRef.current = {};
    if (Object.keys(patch).length === 0) return;
    void runMutation(
      () => MaintProAPI.updateSettings(patch),
      'Impossible d’enregistrer les paramètres de l’atelier.'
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
    settingsTimerRef.current = window.setTimeout(flushSettingsSave, 550);
  };

  const handleAddCategory = (category: string) => {
    if (state.settings.categories.includes(category)) return;
    handleUpdateSettings({ categories: [...state.settings.categories, category] });
  };

  const handleAddVoucher = (v: Omit<MaintVoucher, 'id'>) => {
    const id = makeClientId('vch');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      vouchers: [{ ...v, id }, ...prev.vouchers],
    }));
    void runMutation(
      async () => {
        const res = await MaintProAPI.createVoucher({ ...v, id });
        if (res.photoDataUrl) {
          setState((curr) => ({
            ...curr,
            vouchers: curr.vouchers.map((item) =>
              item.id === id ? { ...item, photoDataUrl: res.photoDataUrl } : item
            ),
          }));
        }
      },
      'Impossible d’enregistrer ce bon dans la base Cloud.',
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
        if (res.signatureDataUrl) {
          setState((curr) => ({
            ...curr,
            vouchers: curr.vouchers.map((item) =>
              item.id === id ? { ...item, signatureDataUrl: res.signatureDataUrl } : item
            ),
          }));
        }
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
    const id = makeClientId('mp');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      missingParts: [{ ...p, id }, ...prev.missingParts],
    }));
    void runMutation(
      () => MaintProAPI.createMissingPart({ ...p, id }),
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
          showToast('Pièce marquée reçue — la tâche bloquée est débloquée.');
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
    const id = makeClientId('stk');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      stockParts: [{ ...s, id }, ...prev.stockParts],
    }));
    void runMutation(
      () => MaintProAPI.createStockPart({ ...s, id }),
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
      () => MaintProAPI.adjustStockPart(id, delta),
      'Impossible de mettre à jour la quantité en stock.',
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
    const id = makeClientId('bil');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      billingDocs: [{ ...doc, id }, ...prev.billingDocs],
    }));
    void runMutation(
      () => MaintProAPI.createBillingDoc({ ...doc, id }),
      'Impossible d’enregistrer ce devis/facture.',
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
      'Impossible de mettre à jour ce document.',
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
      'Impossible de supprimer ce document.',
      () => setState(prevSnapshot)
    );
  };

  const handleAddMember = (m: Omit<TechnicianMember, 'id'>) => {
    const id = makeClientId('tech');
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      team: [...prev.team, { ...m, id }],
    }));
    void runMutation(
      () => MaintProAPI.createTeamMember({ ...m, id }),
      'Impossible d’ajouter ce membre à l’équipe.',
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

  const navItems: Array<{
    id: MaintSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
    { id: 'schedule', label: 'Programme & Pannes', icon: CalendarCheck2, count: openTasksCount },
    { id: 'workboards', label: 'Tableaux Travaux 3D', icon: Table2 },
    { id: 'assets', label: 'Équipements & QR', icon: Cog, count: stoppedMachinesCount || undefined },
    { id: 'vouchers', label: 'Bons & Pièces', icon: ClipboardList, count: pendingVouchersCount || undefined },
    { id: 'billing', label: 'Devis & Factures', icon: FileSpreadsheet },
    { id: 'team', label: 'Équipe', icon: Users },
    { id: 'reports', label: 'Rapports PDF', icon: BarChart3 },
  ];

  const sectionMeta: Record<MaintSection, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'Tableau de bord atelier',
      subtitle: `${state.settings.workshopName} · Données temps réel`,
    },
    schedule: {
      title: 'Programme & Emploi du temps des pannes',
      subtitle: 'Suivi jour par jour avec report automatique des pannes non résolues',
    },
    workboards: {
      title: 'Tableaux 3D — Point des Travaux Journaliers & Hebdo. / Projets',
      subtitle: 'Tableur 3D atelier : ajout/suppression de lignes & colonnes, suivi mensuel 01→31, export Excel & PDF',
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
      subtitle: 'Identité atelier, catégories libres, sécurité HSE et stockage Cloud',
    },
  };

  /* ------------------------------------------------------------------------ */
  /* ÉCRAN D'AUTHENTIFICATION OBLIGATOIRE (ISOLATION PAR COMPTE)              */
  /* ------------------------------------------------------------------------ */
  if (authRequired) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 dark:bg-[#070b14] p-4">
        <div className="max-w-md w-full rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-lg bg-[#eff6ff] dark:bg-blue-500/15 border border-[#0051c3]/30 flex items-center justify-center text-[#0051c3] dark:text-blue-400">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Connexion StudyCloud requise
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              Votre espace MaintPro (machines, pannes, bons, photos et factures) est isolé et protégé par votre compte StudyCloud. Connectez-vous pour y accéder.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                resetViewerExpand();
                onBack();
              }}
              className="px-4 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer"
            >
              Retour à StudyCloud
            </button>
          </div>
        </div>
      </div>
    );
  }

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
        {/* Barre supérieure structurée */}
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
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate leading-tight">
                  {sectionMeta[activeSection].title}
                </h1>
                {pendingOps > 0 && (
                  <Loader2 className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400 animate-spin shrink-0" />
                )}
              </div>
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

        {/* Alerte Quota Stockage StudyCloud (HTTP 413) */}
        {quotaBanner && (
          <div className="shrink-0 px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-300 dark:border-amber-800 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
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

        {/* Corps principal — mode plein cadre pour le tableur 3D des travaux */}
        {activeSection === 'workboards' && !isLoading && !loadError ? (
          <main className="flex-1 min-h-0 overflow-hidden">
            <WorkBoards3DView
              state={state}
              userId={user?.id}
              onToast={showToast}
            />
          </main>
        ) : (
        <main className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
          <div className="max-w-[1440px] mx-auto pb-8">
            {isLoading ? (
              <div className="py-20 flex flex-col items-center justify-center text-center gap-3">
                <Loader2 className="w-7 h-7 text-[#0051c3] dark:text-blue-400 animate-spin" />
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Chargement de votre espace MaintPro sécurisé...
                </div>
              </div>
            ) : loadError ? (
              <div className="max-w-lg mx-auto my-12 p-5 rounded-lg bg-white dark:bg-[#111827] border border-red-300 dark:border-red-800 text-center space-y-3">
                <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 mx-auto" />
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  Connexion base de données indisponible
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{loadError}</p>
                <button
                  type="button"
                  onClick={() => loadFromCloud(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer"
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
                    onUploadTaskPhoto={handleUploadTaskPhoto}
                    onDeleteTaskPhoto={handleDeleteTaskPhoto}
                    onUploadTaskVoice={handleUploadTaskVoice}
                    onDeleteTaskVoice={handleDeleteTaskVoice}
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
                    storageUsage={storageUsage}
                    accountEmail={user?.email}
                    onUpdateSettings={handleUpdateSettings}
                    onReloadCloud={() => {
                      void loadFromCloud(false);
                      showToast('Données synchronisées depuis le Cloud.');
                    }}
                    onToast={showToast}
                  />
                )}
              </>
            )}
          </div>
        </main>
        )}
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
              <button
                type="button"
                onClick={() => setIsUrgencyOpen(false)}
                className="text-white/85 hover:text-white cursor-pointer"
              >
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
