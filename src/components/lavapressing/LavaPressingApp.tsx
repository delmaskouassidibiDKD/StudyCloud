import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Coins,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  HelpCircle,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  Moon,
  PackageCheck,
  Plus,
  QrCode,
  Receipt,
  Search,
  Settings,
  Shirt,
  ShoppingBag,
  Sun,
  Truck,
  UserCog,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import {
  resetViewerExpand,
  setViewerExpandLevel,
  useViewerExpandLevel,
} from '../../utils/viewerExpandManager';
import { useStudyCloudTheme } from '../../utils/studyCloudTheme';
import {
  buildPressingPortalUrl,
  lavaPressingApi,
  openOwnerClientPortalPreview,
  setActiveLpStaffSlug,
  setLpStaffToken,
} from '../../services/lavaPressingApi';
import { LP_ASSETS, LP_CURRENCY_PRESETS, ROLE_LABELS, formatFCFA, resolveTenantCurrency } from './assets';
import { BoutiqueStockPanel } from './BoutiqueStockPanel';
import { CatalogServicesPanel } from './CatalogServicesPanel';
import { CustomersPanel } from './CustomersPanel';
import { DashboardPanel } from './DashboardPanel';
import { DeliveryNotificationsPanel } from './DeliveryNotificationsPanel';
import { EmployeesSettingsPanel } from './EmployeesSettingsPanel';
import { LpBanner, LpCurrencyProvider } from './LpUi';
import { MessagesPanel } from './MessagesPanel';
import { OnlineTrackingPanel } from './OnlineTrackingPanel';
import { OrdersPanel } from './OrdersPanel';
import { PaymentsDebtsCashPanel } from './PaymentsDebtsCashPanel';
import { QrScannerModal } from './QrScannerModal';
import { ReportsExpensesPanel } from './ReportsExpensesPanel';
import { LpActorInfo, LpCustomer, LpNavTab, LpTenant } from './types';
import { WorkflowPickupPanel } from './WorkflowPickupPanel';

interface LavaPressingAppProps {
  onBack?: () => void;
  onStaffLogout?: () => void;
  standaloneStaffMode?: boolean;
  staffSlug?: string;
}

interface NavItemConfig {
  id: LpNavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  show: boolean;
  count?: number;
  countTone?: 'neutral' | 'warning';
}

interface NavGroupConfig {
  title: string;
  badge?: string;
  highlightTone?: 'public';
  items: NavItemConfig[];
}

interface SidebarCounts {
  ordersInProgress: number;
  ordersReady: number;
  debtsCount: number;
  lowStockCount: number;
  alertsCount: number;
  unreadMessages: number;
}

export const LavaPressingApp: React.FC<LavaPressingAppProps> = ({
  onBack,
  onStaffLogout,
  standaloneStaffMode = false,
  staffSlug,
}) => {
  const viewerExpandLevel = useViewerExpandLevel();
  const { isDark, toggleDark } = useStudyCloudTheme();
  const expandDirectionRef = useRef<'up' | 'down'>('up');

  const shellCacheKey = `lp_shell_cache_v1_${standaloneStaffMode ? staffSlug || 'staff' : 'owner'}`;
  const tabCacheKey = `lp_active_tab_v1_${standaloneStaffMode ? staffSlug || 'staff' : 'owner'}`;

  const readCachedShell = (): { tenant: LpTenant; actor: LpActorInfo; publicPortalUrl: string } | null => {
    try {
      const raw = localStorage.getItem(shellCacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.tenant?.id && parsed?.actor?.permissions) {
        return {
          tenant: { ...parsed.tenant, currency: resolveTenantCurrency(parsed.tenant) },
          actor: parsed.actor,
          publicPortalUrl: String(parsed.publicPortalUrl || buildPressingPortalUrl(parsed.tenant.slug)),
        };
      }
    } catch {}
    return null;
  };

  const initialCache = useMemo(() => readCachedShell(), [shellCacheKey]);

  const [tenant, setTenant] = useState<LpTenant | null>(() => initialCache?.tenant || null);
  const [actor, setActor] = useState<LpActorInfo | null>(() => initialCache?.actor || null);
  const [publicPortalUrl, setPublicPortalUrl] = useState(() => initialCache?.publicPortalUrl || '');
  const [loading, setLoading] = useState(() => !initialCache);
  const [bootError, setBootError] = useState('');

  const [activeTab, setActiveTab] = useState<LpNavTab>(() => {
    try {
      const saved = sessionStorage.getItem(tabCacheKey) as LpNavTab | null;
      if (saved) return saved;
    } catch {}
    return 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [period, setPeriod] = useState('30d');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | undefined>(undefined);
  const [preselectedCustomer, setPreselectedCustomer] = useState<LpCustomer | null>(null);
  const [copiedPortal, setCopiedPortal] = useState(false);

  const [sidebarCounts, setSidebarCounts] = useState<SidebarCounts>({
    ordersInProgress: 0,
    ordersReady: 0,
    debtsCount: 0,
    lowStockCount: 0,
    alertsCount: 0,
    unreadMessages: 0,
  });
  const [isOffline, setIsOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );

  // Recherche globale
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scanBanner, setScanBanner] = useState<string>('');
  const [savingCurrency, setSavingCurrency] = useState(false);
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState(false);
  const [customCurrencyInput, setCustomCurrencyInput] = useState('');
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const currencyBoxRef = useRef<HTMLDivElement | null>(null);
  const currencySaveTimerRef = useRef<number | null>(null);

  const normalizeTenant = (raw: LpTenant): LpTenant => ({
    ...raw,
    currency: resolveTenantCurrency(raw),
  });

  const persistShellCache = (t: LpTenant, a: LpActorInfo | null, url: string) => {
    if (!t || !a) return;
    try {
      localStorage.setItem(shellCacheKey, JSON.stringify({ tenant: t, actor: a, publicPortalUrl: url }));
    } catch {}
  };

  const applyUpdatedTenant = (raw: LpTenant, nextUrl?: string) => {
    const normalized = normalizeTenant(raw);
    const resolvedUrl = nextUrl || buildPressingPortalUrl(normalized.slug) || publicPortalUrl;
    setTenant(normalized);
    if (nextUrl) setPublicPortalUrl(nextUrl);
    persistShellCache(normalized, actor, resolvedUrl);
  };

  const handleChangeCurrency = (nextRaw: string, immediate = false) => {
    const nextCurrency = String(nextRaw || '').trim().slice(0, 12);
    if (!nextCurrency || !tenant) return;
    const nextTenant: LpTenant = {
      ...tenant,
      currency: nextCurrency,
      settings: {
        ...tenant.settings,
        currency: nextCurrency,
      },
    };
    setTenant(nextTenant);
    persistShellCache(nextTenant, actor, publicPortalUrl);

    if (!actor?.permissions?.manage_settings) return;
    if (currencySaveTimerRef.current) {
      window.clearTimeout(currencySaveTimerRef.current);
      currencySaveTimerRef.current = null;
    }
    const persistToDb = async () => {
      setSavingCurrency(true);
      try {
        const res = await lavaPressingApi.updateTenant({
          currency: nextCurrency,
          settings: {
            ...nextTenant.settings,
            currency: nextCurrency,
          },
        });
        if (res?.tenant) {
          applyUpdatedTenant(res.tenant, res.public_portal_url);
        }
      } catch {}
      finally {
        setSavingCurrency(false);
      }
    };
    if (immediate) {
      void persistToDb();
    } else {
      currencySaveTimerRef.current = window.setTimeout(persistToDb, 450);
    }
  };

  useEffect(() => {
    return () => {
      if (currencySaveTimerRef.current) {
        window.clearTimeout(currencySaveTimerRef.current);
      }
    };
  }, []);

  // Restaure l'affichage normal StudyCloud à la fermeture du module
  useEffect(() => {
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Zoom progressif réversible à 2 paliers :
  // 0 -> 1 (masque barre haute robot bleu) -> 2 (masque barre latérale gauche StudyCloud) -> 1 -> 0
  const handleStepZoom = () => {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    if (isMobile) {
      if (viewerExpandLevel >= 1) {
        resetViewerExpand();
      } else {
        setViewerExpandLevel(3);
      }
      return;
    }

    if (viewerExpandLevel === 0) {
      expandDirectionRef.current = 'up';
      setViewerExpandLevel(1);
    } else if (viewerExpandLevel === 1) {
      if (expandDirectionRef.current === 'up') {
        expandDirectionRef.current = 'down';
        setViewerExpandLevel(2);
      } else {
        expandDirectionRef.current = 'up';
        setViewerExpandLevel(0);
      }
    } else {
      expandDirectionRef.current = 'down';
      setViewerExpandLevel(1);
    }
  };

  const handleExitToStudyCloud = () => {
    resetViewerExpand();
    onBack?.();
  };

  const refreshSidebarCounts = async () => {
    try {
      const [dash, msgRes] = await Promise.all([
        lavaPressingApi.getDashboard('30d'),
        lavaPressingApi.proListMessages().catch(() => ({ unread_count: 0 })),
      ]);
      const kpis = dash?.kpis || {};
      const alerts = dash?.alerts || {};
      const lowStockLen = Array.isArray(alerts.low_stock) ? alerts.low_stock.length : 0;
      const totalAlerts =
        (Array.isArray(alerts.delayed_orders) ? alerts.delayed_orders.length : 0) +
        (Array.isArray(alerts.uncollected_ready) ? alerts.uncollected_ready.length : 0) +
        lowStockLen +
        (Array.isArray(alerts.pending_deliveries) ? alerts.pending_deliveries.length : 0);
      setSidebarCounts({
        ordersInProgress: Number(kpis.orders_in_progress || 0),
        ordersReady: Number(kpis.orders_ready || 0),
        debtsCount: Number(kpis.debts_orders_count || 0),
        lowStockCount: lowStockLen,
        alertsCount: totalAlerts,
        unreadMessages: Number(msgRes?.unread_count || 0),
      });
    } catch {}
  };

  const loadBootstrap = async () => {
    if (!tenant) setLoading(true);
    setBootError('');
    try {
      setActiveLpStaffSlug(standaloneStaffMode && staffSlug ? staffSlug : null);
      const res = await lavaPressingApi.getTenant();
      const normalized = normalizeTenant(res.tenant);
      const portalUrl = buildPressingPortalUrl(normalized.slug);
      setTenant(normalized);
      setActor(res.actor);
      setPublicPortalUrl(portalUrl);
      persistShellCache(normalized, res.actor, portalUrl);
      if (res.actor?.role === 'driver') {
        setActiveTab('delivery');
      } else if (res.actor?.permissions?.view_dashboard) {
        refreshSidebarCounts();
      }
    } catch (err: any) {
      if (!tenant) {
        setBootError(err?.message || 'Impossible de démarrer Lava Pressing.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveLpStaffSlug(standaloneStaffMode && staffSlug ? staffSlug : null);
    loadBootstrap();
    return () => {
      if (standaloneStaffMode) setActiveLpStaffSlug(null);
    };
  }, [standaloneStaffMode, staffSlug]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      loadBootstrap();
    };
    const handleOffline = () => setIsOffline(true);
    const handleConnEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ offline?: boolean }>)?.detail;
      if (detail && typeof detail.offline === 'boolean') {
        setIsOffline(detail.offline);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('lp-connection-state', handleConnEvent);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('lp-connection-state', handleConnEvent);
    };
  }, []);

  useEffect(() => {
    if (!tenant || !actor?.permissions?.view_dashboard) return;
    if (activeTab === 'dashboard' || activeTab === 'messages') {
      refreshSidebarCounts();
    }
  }, [activeTab]);

  useEffect(() => {
    const trimmed = globalQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults(null);
      setSearchOpen(false);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        const res = await lavaPressingApi.globalSearch(trimmed);
        setSearchResults(res);
        setSearchOpen(true);
      } catch {}
    }, 220);
    return () => window.clearTimeout(t);
  }, [globalQuery]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (currencyBoxRef.current && !currencyBoxRef.current.contains(e.target as Node)) {
        setCurrencyMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setCurrencyMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const navigate = (tab: LpNavTab, action?: string) => {
    setActiveTab(tab);
    try {
      sessionStorage.setItem(tabCacheKey, tab);
    } catch {}
    setPendingAction(action);
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setSearchResults(null);
  };

  const handleCopyPortalUrl = () => {
    if (!publicPortalUrl) return;
    navigator.clipboard?.writeText(publicPortalUrl).catch(() => {});
    setCopiedPortal(true);
    window.setTimeout(() => setCopiedPortal(false), 2000);
  };

  const handleQrDetected = (res: { type: 'customer' | 'garment_tag' | 'order'; data: any }) => {
    if (res.type === 'customer') {
      const c = res.data.customer;
      setPreselectedCustomer(c);
      setScanBanner(
        `Client identifié par QR : ${c.first_name} ${c.last_name} (${c.customer_code}) — ${(res.data.active_orders || []).length} commande(s) active(s).`
      );
      setActiveTab('orders');
    } else if (res.type === 'garment_tag') {
      setScanBanner(
        `Étiquette détectée : ${res.data.item_tag_code} (${res.data.garment_name}) — Commande ${res.data.order_ref} (${res.data.first_name} ${res.data.last_name}).`
      );
      setActiveTab('workflow');
    } else if (res.type === 'order') {
      setScanBanner(`Commande identifiée : ${res.data.order_ref} — Statut : ${res.data.status}.`);
      setActiveTab('pickups');
    }
  };

  const navGroups: NavGroupConfig[] = useMemo(() => {
    if (!tenant || !actor) return [];
    const p = actor.permissions;
    const rawGroups: NavGroupConfig[] = [
      {
        title: 'Activité & Comptoir',
        items: [
          { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, show: p.view_dashboard },
          {
            id: 'orders',
            label: 'Commandes',
            icon: ClipboardList,
            show: p.manage_orders || p.view_dashboard,
            count: sidebarCounts.ordersInProgress,
          },
          { id: 'workflow', label: 'Suivi atelier', icon: CheckCircle2, show: p.update_workflow },
          {
            id: 'pickups',
            label: 'Retraits',
            icon: PackageCheck,
            show: p.manage_pickups,
            count: sidebarCounts.ordersReady,
          },
          {
            id: 'delivery',
            label: 'Livraisons',
            icon: Truck,
            show: Boolean(tenant.settings.enable_delivery) && p.manage_deliveries,
          },
          { id: 'customers', label: 'Clients', icon: Users, show: p.manage_customers || p.manage_orders },
        ],
      },
      {
        title: 'Votre pressing en ligne',
        highlightTone: 'public',
        items: [
          { id: 'storefront', label: 'Vitrine & infos site', icon: Globe, show: p.manage_settings },
          { id: 'garments', label: 'Services & tarifs', icon: Shirt, show: p.manage_catalog || p.manage_orders },
          {
            id: 'boutique',
            label: 'Boutique Marketplace',
            icon: ShoppingBag,
            show: Boolean(tenant.settings.enable_boutique) && p.manage_boutique,
          },
          {
            id: 'online_tracking',
            label: 'Suivi client en ligne',
            icon: ListChecks,
            show: p.manage_orders || p.update_workflow || p.manage_notifications,
            count: sidebarCounts.ordersInProgress,
          },
          {
            id: 'messages',
            label: 'Messagerie clients',
            icon: MessageSquare,
            show: p.manage_notifications || p.manage_customers || p.manage_orders,
            count: sidebarCounts.unreadMessages,
            countTone: sidebarCounts.unreadMessages > 0 ? 'warning' : 'neutral',
          },
          {
            id: 'notifications',
            label: 'Notifications clients',
            icon: Bell,
            show: p.manage_notifications || p.manage_customers,
          },
        ],
      },
      {
        title: 'Finances, Factures & Stocks',
        items: [
          { id: 'cash', label: 'Caisse & clôture', icon: Wallet, show: p.manage_cash || p.view_finances },
          {
            id: 'payments',
            label: 'Factures & paiements',
            icon: CreditCard,
            show: p.manage_payments || p.view_finances,
            count: sidebarCounts.debtsCount,
            countTone: 'warning',
          },
          {
            id: 'stock',
            label: 'Stocks & fournisseurs',
            icon: Boxes,
            show: p.manage_stock || p.manage_boutique,
            count: sidebarCounts.lowStockCount,
            countTone: 'warning',
          },
          { id: 'expenses', label: 'Dépenses', icon: Receipt, show: p.manage_expenses || p.view_finances },
          { id: 'reports', label: 'Rapports financiers', icon: BarChart3, show: p.view_finances },
        ],
      },
      {
        title: 'Administration',
        items: [
          { id: 'employees', label: 'Employés & audit', icon: UserCog, show: p.manage_employees || p.view_audit },
          { id: 'settings', label: 'Paramètres internes', icon: Settings, show: p.manage_settings },
          { id: 'support', label: 'Guide rapide', icon: HelpCircle, show: true },
        ],
      },
    ];

    return rawGroups
      .map((group) => ({ ...group, items: group.items.filter((item) => item.show) }))
      .filter((group) => group.items.length > 0);
  }, [tenant, actor, sidebarCounts]);

  const activeNavMeta = useMemo(() => {
    for (const group of navGroups) {
      const found = group.items.find((i) => i.id === activeTab);
      if (found) return { groupTitle: group.title, label: found.label };
    }
    return { groupTitle: 'Espace', label: 'Tableau de bord' };
  }, [navGroups, activeTab]);

  if (loading && (!tenant || !actor)) {
    return (
      <div className="lavapressing-shell h-full w-full flex overflow-hidden">
        {/* Squelette persistant de la barre latérale (évite toute disparition visuelle des menus) */}
        <aside className="hidden lg:flex flex-col w-60 shrink-0 h-full bg-[#13293D] border-r border-[#21405C] text-[#E6EEF5]">
          <div className="px-3.5 h-14 border-b border-[#21405C] flex items-center gap-2.5">
            <img src={LP_ASSETS.logoCompact} alt="Lava Pressing" className="w-8 h-8 rounded-md bg-white/15 p-1" />
            <div className="space-y-1.5 flex-1">
              <div className="h-3 w-28 rounded bg-white/20 animate-pulse" />
              <div className="h-2 w-16 rounded bg-white/10 animate-pulse" />
            </div>
          </div>
          <div className="flex-1 p-3 space-y-2.5">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="h-8 rounded-md bg-white/10 animate-pulse" />
            ))}
          </div>
        </aside>
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          <header className="h-14 shrink-0 bg-white border-b border-slate-300 px-4 flex items-center justify-between">
            <div className="h-7 w-56 rounded-md bg-slate-200 animate-pulse" />
            <div className="flex items-center gap-2">
              <div className="h-8 w-24 rounded-md bg-slate-200 animate-pulse" />
              <div className="h-8 w-8 rounded-md bg-slate-200 animate-pulse" />
            </div>
          </header>
          <main className="flex-1 p-6 space-y-4">
            <div className="h-8 w-64 rounded-md bg-slate-200 animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="h-28 rounded-md bg-white border border-slate-200 animate-pulse" />
              ))}
            </div>
          </main>
        </div>
      </div>
    );
  }

  if (bootError || !tenant || !actor) {
    const looksOffline = isOffline || /connexion|indisponible|réseau|hors ligne/i.test(bootError || '');
    return (
      <div className="lavapressing-shell h-full w-full flex items-center justify-center p-6">
        <div className="bg-white rounded-md border border-slate-300 max-w-md w-full p-6 text-center space-y-4 shadow-sm">
          <img src={LP_ASSETS.logoLight} alt="Lava Pressing" className="h-9 mx-auto" />
          {looksOffline && (
            <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <WifiOff className="w-5 h-5" />
            </div>
          )}
          <div className="space-y-1">
            <div className="text-sm font-bold text-slate-900">
              {looksOffline ? 'Connexion non disponible' : 'Accès momentanément indisponible'}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {looksOffline
                ? 'Vérifiez votre connexion internet puis cliquez sur Réessayer.'
                : bootError || 'Veuillez réessayer dans un instant.'}
            </p>
          </div>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={loadBootstrap}
              className="rounded-md border border-[#C2410C] bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors cursor-pointer"
            >
              Réessayer
            </button>
            {onBack && (
              <button
                type="button"
                onClick={handleExitToStudyCloud}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Retour StudyCloud
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const canViewNotifications = Boolean(actor.permissions.manage_notifications || actor.permissions.manage_customers);
  const isZoomReducing =
    viewerExpandLevel >= 2 || (viewerExpandLevel === 1 && expandDirectionRef.current === 'down');
  const zoomTooltip =
    viewerExpandLevel === 0
      ? 'Agrandir (étape 1/2 : masquer la barre supérieure StudyCloud)'
      : viewerExpandLevel === 1
      ? expandDirectionRef.current === 'up'
        ? 'Plein écran total (étape 2/2 : masquer aussi la barre latérale StudyCloud)'
        : 'Réduire (réafficher la barre supérieure StudyCloud)'
      : 'Réduire (réafficher la barre latérale StudyCloud)';

  const SidebarContent = (
    <div className="lp-sidebar flex flex-col h-full bg-[#13293D] text-[#E6EEF5] select-none">
      {/* Identité du pressing */}
      <div className="px-3.5 h-14 border-b border-[#21405C] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={tenant.logo_url || LP_ASSETS.logoCompact}
            alt={tenant.name}
            className="w-8 h-8 rounded-md object-contain bg-white/15 border border-white/15 p-1 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate leading-tight">{tenant.name}</div>
            <div className="text-[11px] font-medium text-[#9BB9D3] truncate mt-0.5">
              {ROLE_LABELS[actor.role] || actor.role}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden w-8 h-8 rounded-md border border-[#2C5273] text-[#BDD3E6] hover:bg-[#1C3A54] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          aria-label="Fermer le menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation structurée par pôles métiers */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-3.5" aria-label="Navigation Lava Pressing">
        {navGroups.map((group, gIdx) => {
          const isPublicGroup = group.highlightTone === 'public';
          return (
            <div
              key={group.title}
              className={
                isPublicGroup
                  ? 'rounded-md border border-[#C9A26B]/35 bg-[#19354E]/75 p-1.5 space-y-1'
                  : `space-y-1 ${gIdx > 0 ? 'pt-3 border-t border-[#21405C]/80' : ''}`
              }
            >
              <div className="px-2 pb-1 flex items-center justify-between gap-1.5">
                <span
                  className={`text-[11px] font-semibold tracking-wide truncate ${
                    isPublicGroup ? 'text-[#E7C692]' : 'text-[#8FB1CC]'
                  }`}
                >
                  {group.title}
                </span>
                {group.badge && (
                  <span className="px-1.5 py-0.5 rounded-[3px] text-[9.5px] font-bold tracking-wider bg-[#C9A26B]/20 text-[#F0D3A1] border border-[#C9A26B]/45 shrink-0 leading-none">
                    {group.badge}
                  </span>
                )}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const showCount = typeof item.count === 'number' && item.count > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap border cursor-pointer ${
                      active
                        ? 'bg-[#EA580C] text-white border-[#FB923C]/70 shadow-[0_1px_4px_rgba(234,88,12,0.35)]'
                        : 'border-transparent text-[#D6E3EE] hover:bg-[#1C3A54] hover:border-[#2C5273] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-white' : isPublicGroup ? 'text-[#E7C692]' : 'text-[#8FB1CC]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showCount && (
                      <span
                        className={`px-1.5 py-0.5 rounded-[3px] text-[10.5px] font-mono tabular-nums shrink-0 leading-none ${
                          active
                            ? 'bg-white/20 text-white font-bold'
                            : item.countTone === 'warning'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/35 font-semibold'
                            : 'bg-[#1D3B56] text-[#C5D9EA] border border-[#2C5273]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Portail client et sortie */}
      <div className="p-2.5 border-t border-[#21405C] space-y-2 shrink-0 bg-[#0F2233]/70">
        <div className="flex items-center gap-1.5">
          <a
            href={publicPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (!standaloneStaffMode && actor?.kind === 'owner' && publicPortalUrl) {
                e.preventDefault();
                openOwnerClientPortalPreview(publicPortalUrl);
              }
            }}
            className="flex-1 min-w-0 h-8 flex items-center justify-center gap-1.5 rounded-md bg-[#1C3A54] border border-[#2C5273] px-2.5 text-xs font-semibold text-white hover:bg-[#244868] transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#FB923C] shrink-0" />
            <span className="truncate">Site client</span>
          </a>
          <button
            type="button"
            onClick={handleCopyPortalUrl}
            title="Copier le lien du site client"
            aria-label="Copier le lien du site client"
            className="w-8 h-8 rounded-md bg-[#1C3A54] border border-[#2C5273] text-[#D6E3EE] hover:bg-[#244868] hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            {copiedPortal ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>

        {standaloneStaffMode ? (
          <button
            type="button"
            onClick={async () => {
              await lavaPressingApi.logoutSession('owner_or_staff').catch(() => {});
              setLpStaffToken(null);
              onStaffLogout?.();
            }}
            className="w-full h-8 flex items-center justify-center gap-2 rounded-md border border-[#2C5273] bg-[#13293D] px-3 text-xs font-medium text-[#D6E3EE] hover:bg-[#1C3A54] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion employé
          </button>
        ) : (
          onBack && (
            <button
              type="button"
              onClick={handleExitToStudyCloud}
              className="w-full h-8 flex items-center justify-center gap-2 rounded-md border border-[#2C5273] bg-[#13293D] px-3 text-xs font-medium text-[#D6E3EE] hover:bg-[#1C3A54] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Retour à StudyCloud
            </button>
          )
        )}
      </div>
    </div>
  );

  const hasSearchItems =
    Boolean(searchResults?.customers?.length) ||
    Boolean(searchResults?.orders?.length) ||
    Boolean(searchResults?.products?.length);

  return (
    <LpCurrencyProvider
      value={{
        currency: tenant.currency,
        setCurrency: handleChangeCurrency,
        canEditCurrency: Boolean(actor.permissions.manage_settings),
        savingCurrency,
      }}
    >
      <div className="lavapressing-shell h-full w-full flex overflow-hidden">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:block w-60 shrink-0 h-full border-r border-[#21405C]">{SidebarContent}</aside>

      {/* Drawer Mobile via Portal (évite tout découpage z-index) */}
      {mobileMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="lp-portal fixed inset-0 z-[99985] bg-slate-950/60 lg:hidden flex"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div className="w-72 max-w-[85vw] h-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
              {SidebarContent}
            </div>
          </div>,
          document.body
        )}

      {/* Zone de travail principale */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Barre supérieure professionnelle, carrée, alignée et 100% opaque */}
        <header className="lp-topbar h-14 shrink-0 bg-white border-b border-slate-300 px-3 sm:px-4 flex items-center justify-between gap-2.5 z-20">
          {/* Gauche : Menu mobile + Fil d'Ariane + Recherche */}
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-8 h-8 rounded-md border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="hidden xl:flex items-center gap-1.5 text-xs shrink-0 pr-1 border-r border-slate-300 h-6">
              <span className="text-slate-500 font-medium truncate max-w-[125px]">{activeNavMeta.groupTitle}</span>
              <span className="text-slate-400" aria-hidden="true">/</span>
              <span className="font-bold text-slate-900 whitespace-nowrap pr-2">{activeNavMeta.label}</span>
            </div>

            {/* Recherche globale */}
            <div ref={searchBoxRef} className="relative flex-1 max-w-xs sm:max-w-sm min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalQuery}
                onFocus={() => {
                  if (searchResults) setSearchOpen(true);
                }}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Rechercher client, commande, produit..."
                className="w-full h-8 rounded-md border border-slate-300 bg-slate-50 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-[#EA580C] focus:ring-2 focus:ring-orange-500/20 focus:outline-none transition-colors"
              />
              {globalQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setGlobalQuery('');
                    setSearchResults(null);
                    setSearchOpen(false);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                  aria-label="Effacer la recherche"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              {searchOpen && searchResults && (
                <div className="absolute left-0 right-0 top-full mt-1.5 rounded-md bg-white border border-slate-300 shadow-[0_16px_40px_-8px_rgba(15,23,42,0.24)] p-2.5 space-y-2.5 z-50 max-h-80 overflow-y-auto text-xs">
                  {searchResults.customers?.length > 0 && (
                    <div>
                      <div className="text-[11px] font-bold text-slate-500 px-2 pb-1">Clients</div>
                      {searchResults.customers.map((c: any) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setGlobalQuery('');
                            navigate('customers');
                          }}
                          className="w-full text-left py-1.5 px-2 rounded-md border border-transparent hover:border-slate-300 hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <span className="font-semibold text-slate-900 truncate">
                            {c.first_name} {c.last_name}
                          </span>
                          <span className="text-slate-600 font-mono tabular-nums shrink-0">{c.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.orders?.length > 0 && (
                    <div>
                      <div className="text-[11px] font-bold text-slate-500 px-2 pb-1">Commandes</div>
                      {searchResults.orders.map((o: any) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => {
                            setGlobalQuery('');
                            navigate('orders');
                          }}
                          className="w-full text-left py-1.5 px-2 rounded-md border border-transparent hover:border-slate-300 hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <span className="font-mono font-semibold text-[#EA580C]">{o.order_ref}</span>
                          <span className="font-medium text-slate-800 tabular-nums">
                            {formatFCFA(o.total_xof, tenant.currency)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.products?.length > 0 && (
                    <div>
                      <div className="text-[11px] font-bold text-slate-500 px-2 pb-1">Produits et stock</div>
                      {searchResults.products.map((prod: any) => (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => {
                            setGlobalQuery('');
                            navigate(prod.item_kind === 'boutique' && tenant.settings.enable_boutique ? 'boutique' : 'stock');
                          }}
                          className="w-full text-left py-1.5 px-2 rounded-md border border-transparent hover:border-slate-300 hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <span className="font-semibold text-slate-900 truncate">{prod.name}</span>
                          <span className="text-slate-600 tabular-nums shrink-0">
                            Stock : {prod.stock_qty} · {formatFCFA(prod.sale_price_xof, tenant.currency)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {!hasSearchItems && (
                    <div className="text-center text-slate-500 py-3">Aucun résultat pour « {globalQuery.trim()} »</div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Droite : Outils métier + Contrôles rapides (Cloche, Mode sombre, Zoom 2 niveaux, Retour) */}
          <div className="flex items-center gap-1.5 shrink-0">
            {(activeTab === 'dashboard' || activeTab === 'reports') && (
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                aria-label="Période d’analyse"
                className="hidden lg:block h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-[#EA580C] focus:outline-none cursor-pointer"
              >
                <option value="today">Aujourd’hui</option>
                <option value="7d">7 derniers jours</option>
                <option value="30d">30 derniers jours</option>
                <option value="3m">3 derniers mois</option>
                <option value="12m">12 derniers mois</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="h-8 inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Scanner un QR Code"
              aria-label="Scanner un QR Code"
            >
              <QrCode className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
              <span className="hidden xl:inline">Scanner</span>
            </button>

            {actor.permissions.manage_orders && (
              <button
                type="button"
                onClick={() => navigate('orders', 'new')}
                className="h-8 inline-flex items-center justify-center gap-1.5 rounded-md border border-[#C2410C] bg-[#EA580C] px-3 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors shadow-[0_1px_2px_rgba(234,88,12,0.28)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Nouveau dépôt</span>
              </button>
            )}

            {/* Sélecteur global de devise par défaut (s'applique immédiatement dans tous les menus) */}
            <div ref={currencyBoxRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCustomCurrencyInput(tenant.currency || 'FCFA');
                  setCurrencyMenuOpen((prev) => !prev);
                }}
                title="Changer la devise par défaut dans tous les menus"
                aria-label="Changer la devise par défaut"
                className={`h-8 inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  currencyMenuOpen
                    ? 'bg-[#13293D] text-white border-[#13293D]'
                    : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100 hover:border-slate-400'
                }`}
              >
                <Coins className={`w-3.5 h-3.5 shrink-0 ${currencyMenuOpen ? 'text-[#FB923C]' : 'text-[#EA580C]'}`} />
                <span className="max-w-[54px] truncate">{tenant.currency || 'FCFA'}</span>
                <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
              </button>

              {currencyMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-80 max-w-[92vw] rounded-md bg-white border border-slate-300 shadow-[0_16px_40px_-8px_rgba(15,23,42,0.24)] p-3 z-50 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-200">
                    <div>
                      <div className="font-bold text-slate-900">Devise par défaut</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        S’applique aussitôt à tous les menus et au site client.
                      </div>
                    </div>
                    {savingCurrency && (
                      <span className="text-[10px] font-semibold text-[#EA580C] whitespace-nowrap">
                        Enregistrement…
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                    {LP_CURRENCY_PRESETS.map((preset) => {
                      const active = (tenant.currency || 'FCFA') === preset.code;
                      return (
                        <button
                          key={preset.code}
                          type="button"
                          onClick={() => {
                            handleChangeCurrency(preset.code, true);
                            setCurrencyMenuOpen(false);
                          }}
                          title={preset.label}
                          className={`h-8 px-2 rounded-md border text-xs font-semibold truncate transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#EA580C] text-white border-[#C2410C]'
                              : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100 hover:border-slate-400'
                          }`}
                        >
                          {preset.code}
                        </button>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = customCurrencyInput.trim().slice(0, 12);
                      if (clean) {
                        handleChangeCurrency(clean, true);
                        setCurrencyMenuOpen(false);
                      }
                    }}
                    className="pt-2 border-t border-slate-200 space-y-1.5"
                  >
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Autre devise (écrire soi-même)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={12}
                        value={customCurrencyInput}
                        onChange={(e) => setCustomCurrencyInput(e.target.value)}
                        placeholder="Ex : €, $, F, USD, MAD..."
                        className="flex-1 min-w-0 h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!customCurrencyInput.trim()}
                        className="h-8 px-3 rounded-md border border-[#C2410C] bg-[#EA580C] text-white text-xs font-semibold hover:bg-[#C2410C] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Appliquer
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>

            {/* Séparateur vertical */}
            <div className="hidden sm:block h-5 w-px bg-slate-300 mx-0.5 shrink-0" aria-hidden="true" />

            {/* Accès rapide Messagerie clients & Notifications */}
            {canViewNotifications && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('messages')}
                  title="Messagerie directe clients"
                  aria-label="Ouvrir la messagerie clients"
                  className={`relative w-8 h-8 rounded-md border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    activeTab === 'messages'
                      ? 'bg-[#13293D] text-white border-[#13293D]'
                      : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100 hover:border-slate-400'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  {sidebarCounts.unreadMessages > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-[3px] bg-[#EA580C] text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums leading-none shadow-xs">
                      {sidebarCounts.unreadMessages > 9 ? '9+' : sidebarCounts.unreadMessages}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('notifications')}
                  title="Notifications et alertes pressing"
                  aria-label="Ouvrir les notifications"
                  className={`relative w-8 h-8 rounded-md border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    activeTab === 'notifications'
                      ? 'bg-[#13293D] text-white border-[#13293D]'
                      : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100 hover:border-slate-400'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  {sidebarCounts.alertsCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-[3px] bg-red-600 text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums leading-none shadow-xs">
                      {sidebarCounts.alertsCount > 9 ? '9+' : sidebarCounts.alertsCount}
                    </span>
                  )}
                </button>
              </>
            )}

            {/* Mode Sombre / Clair connecté à StudyCloud */}
            <button
              type="button"
              onClick={toggleDark}
              title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="h-8 inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 hover:border-slate-400 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-700 shrink-0" />
              )}
              <span className="hidden lg:inline">{isDark ? 'Clair' : 'Sombre'}</span>
            </button>

            {/* Bouton Zoom réversible à 2 paliers (masque barre robot bleu puis barre latérale StudyCloud) */}
            {!standaloneStaffMode && (
              <button
                type="button"
                onClick={handleStepZoom}
                title={zoomTooltip}
                aria-label={zoomTooltip}
                className={`h-8 inline-flex items-center justify-center gap-1.5 px-2 rounded-md border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewerExpandLevel >= 2
                    ? 'bg-[#EA580C] text-white border-[#C2410C] hover:bg-[#C2410C]'
                    : viewerExpandLevel === 1
                    ? 'bg-[#13293D] text-white border-[#13293D] hover:bg-[#1C3A54]'
                    : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100 hover:border-slate-400'
                }`}
              >
                {isZoomReducing ? (
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="hidden md:flex items-center gap-1" aria-hidden="true">
                  <span
                    className={`w-1.5 h-1.5 rounded-[1px] transition-colors ${
                      viewerExpandLevel >= 1
                        ? viewerExpandLevel >= 2
                          ? 'bg-white'
                          : 'bg-[#FB923C]'
                        : 'bg-slate-400'
                    }`}
                  />
                  <span
                    className={`w-1.5 h-1.5 rounded-[1px] transition-colors ${
                      viewerExpandLevel >= 2 ? 'bg-white' : viewerExpandLevel === 1 ? 'bg-white/35' : 'bg-slate-400'
                    }`}
                  />
                </span>
              </button>
            )}

            {/* Bouton Retour en haut (accès immédiat sans défiler la barre latérale) */}
            {!standaloneStaffMode && onBack && (
              <button
                type="button"
                onClick={handleExitToStudyCloud}
                title="Retour à StudyCloud"
                aria-label="Retour à StudyCloud"
                className="h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 hover:border-slate-400 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">Retour</span>
              </button>
            )}
          </div>
        </header>

        {/* Contenu scrollable isolé — occupe 100% de la largeur disponible (y compris en plein écran zoomé) */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="w-full space-y-6">
            {isOffline && (
              <LpBanner
                tone="offline"
                message="Connexion internet non disponible. Vos données se synchroniseront dès le retour de la connexion."
                action={
                  <button
                    type="button"
                    onClick={loadBootstrap}
                    className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
                  >
                    Réessayer
                  </button>
                }
              />
            )}
            {scanBanner && (
              <LpBanner tone="info" message={scanBanner} onClose={() => setScanBanner('')} />
            )}

            {activeTab === 'dashboard' && (
              <DashboardPanel
                tenant={tenant}
                actor={actor}
                period={period}
                onPeriodChange={setPeriod}
                onNavigate={navigate}
              />
            )}
            {activeTab === 'customers' && (
              <CustomersPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                initialOpenNew={pendingAction === 'new'}
                onCreateOrderForCustomer={(cust) => {
                  setPreselectedCustomer(cust);
                  navigate('orders', 'new');
                }}
              />
            )}
            {activeTab === 'garments' && <CatalogServicesPanel tenant={tenant} />}
            {activeTab === 'orders' && (
              <OrdersPanel
                tenant={tenant}
                initialOpenNew={pendingAction === 'new'}
                preselectedCustomer={preselectedCustomer}
                onClearPreselect={() => setPreselectedCustomer(null)}
                onRequestCreateCustomer={() => navigate('customers', 'new')}
                onTenantUpdated={(t) => applyUpdatedTenant(t)}
              />
            )}
            {activeTab === 'workflow' && (
              <WorkflowPickupPanel tenant={tenant} mode="workflow" onOpenScanner={() => setScannerOpen(true)} />
            )}
            {activeTab === 'pickups' && (
              <WorkflowPickupPanel tenant={tenant} mode="pickups" onOpenScanner={() => setScannerOpen(true)} />
            )}
            {activeTab === 'payments' && <PaymentsDebtsCashPanel tenant={tenant} actor={actor} mode="payments" />}
            {activeTab === 'cash' && <PaymentsDebtsCashPanel tenant={tenant} actor={actor} mode="cash" />}
            {activeTab === 'boutique' && (
              <BoutiqueStockPanel
                tenant={tenant}
                mode="boutique"
                onTenantUpdated={(t) => applyUpdatedTenant(t)}
              />
            )}
            {activeTab === 'online_tracking' && (
              <OnlineTrackingPanel
                tenant={tenant}
                onTenantUpdated={(t) => applyUpdatedTenant(t)}
                onRequestCreateCustomer={() => navigate('customers', 'new')}
                onRequestCreateOrder={(cust) => {
                  if (cust) setPreselectedCustomer(cust);
                  navigate('orders', 'new');
                }}
              />
            )}
            {activeTab === 'stock' && (
              <BoutiqueStockPanel
                tenant={tenant}
                mode="stock"
                onTenantUpdated={(t) => applyUpdatedTenant(t)}
              />
            )}
            {activeTab === 'delivery' && (
              <DeliveryNotificationsPanel
                tenant={tenant}
                actor={actor}
                mode="delivery"
                onRequestCreateCustomer={() => navigate('customers', 'new')}
              />
            )}
            {activeTab === 'messages' && (
              <MessagesPanel
                tenant={tenant}
                onUnreadCountChange={(cnt) =>
                  setSidebarCounts((prev) => ({ ...prev, unreadMessages: cnt }))
                }
                onRequestCreateCustomer={() => navigate('customers', 'new')}
              />
            )}
            {activeTab === 'notifications' && (
              <DeliveryNotificationsPanel
                tenant={tenant}
                actor={actor}
                mode="notifications"
                onRequestCreateCustomer={() => navigate('customers', 'new')}
              />
            )}
            {activeTab === 'expenses' && <ReportsExpensesPanel tenant={tenant} period={period} mode="expenses" />}
            {activeTab === 'reports' && <ReportsExpensesPanel tenant={tenant} period={period} mode="reports" />}
            {activeTab === 'employees' && (
              <EmployeesSettingsPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                mode="employees"
                isOwner={actor.kind === 'owner'}
                onOpenStorefront={() => navigate('storefront')}
                onTenantUpdated={(t, u) => applyUpdatedTenant(t, u)}
              />
            )}
            {activeTab === 'storefront' && (
              <EmployeesSettingsPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                mode="storefront"
                isOwner={actor.kind === 'owner'}
                onOpenStorefront={() => navigate('storefront')}
                onTenantUpdated={(t, u) => applyUpdatedTenant(t, u)}
              />
            )}
            {activeTab === 'settings' && (
              <EmployeesSettingsPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                mode="settings"
                isOwner={actor.kind === 'owner'}
                onOpenStorefront={() => navigate('storefront')}
                onTenantUpdated={(t, u) => applyUpdatedTenant(t, u)}
              />
            )}
            {activeTab === 'support' && (
              <EmployeesSettingsPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                mode="support"
                isOwner={actor.kind === 'owner'}
                onOpenStorefront={() => navigate('storefront')}
                onTenantUpdated={(t, u) => applyUpdatedTenant(t, u)}
              />
            )}
          </div>
        </main>
      </div>

      <QrScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={handleQrDetected} />
    </div>
    </LpCurrencyProvider>
  );
};
