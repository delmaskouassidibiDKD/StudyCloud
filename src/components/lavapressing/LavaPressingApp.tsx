import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  CreditCard,
  ExternalLink,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  QrCode,
  Receipt,
  Search,
  Settings,
  Shirt,
  ShoppingBag,
  Truck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { lavaPressingApi, setLpStaffToken } from '../../services/lavaPressingApi';
import { LP_ASSETS, ROLE_LABELS, formatFCFA } from './assets';
import { BoutiqueStockPanel } from './BoutiqueStockPanel';
import { CatalogServicesPanel } from './CatalogServicesPanel';
import { CustomersPanel } from './CustomersPanel';
import { DashboardPanel } from './DashboardPanel';
import { DeliveryNotificationsPanel } from './DeliveryNotificationsPanel';
import { EmployeesSettingsPanel } from './EmployeesSettingsPanel';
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
  items: NavItemConfig[];
}

interface SidebarCounts {
  ordersInProgress: number;
  ordersReady: number;
  debtsCount: number;
  lowStockCount: number;
}

export const LavaPressingApp: React.FC<LavaPressingAppProps> = ({
  onBack,
  onStaffLogout,
  standaloneStaffMode = false,
}) => {
  const [tenant, setTenant] = useState<LpTenant | null>(null);
  const [actor, setActor] = useState<LpActorInfo | null>(null);
  const [publicPortalUrl, setPublicPortalUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState('');

  const [activeTab, setActiveTab] = useState<LpNavTab>('dashboard');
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
  });

  // Recherche globale
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scanBanner, setScanBanner] = useState<string>('');
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const refreshSidebarCounts = async () => {
    try {
      const dash = await lavaPressingApi.getDashboard('30d');
      const kpis = dash?.kpis || {};
      const alerts = dash?.alerts || {};
      setSidebarCounts({
        ordersInProgress: Number(kpis.orders_in_progress || 0),
        ordersReady: Number(kpis.orders_ready || 0),
        debtsCount: Number(kpis.debts_orders_count || 0),
        lowStockCount: Array.isArray(alerts.low_stock) ? alerts.low_stock.length : 0,
      });
    } catch {}
  };

  const loadBootstrap = async () => {
    setLoading(true);
    setBootError('');
    try {
      const res = await lavaPressingApi.getTenant();
      setTenant(res.tenant);
      setActor(res.actor);
      const frontendOrigin =
        typeof window !== 'undefined' && window.location.origin && !window.location.origin.includes('api-worker.')
          ? window.location.origin
          : 'https://studycloud.dkd-technologies.com';
      setPublicPortalUrl(`${frontendOrigin}/pressing/${res.tenant.slug}`);
      if (res.actor?.role === 'driver') {
        setActiveTab('delivery');
      } else if (res.actor?.permissions?.view_dashboard) {
        refreshSidebarCounts();
      }
    } catch (err: any) {
      setBootError(err?.message || 'Impossible de démarrer Lava Pressing.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBootstrap();
  }, []);

  useEffect(() => {
    if (!tenant || !actor?.permissions?.view_dashboard) return;
    if (activeTab === 'dashboard') {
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
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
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
        title: 'Comptoir et atelier',
        items: [
          { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, show: p.view_dashboard },
          {
            id: 'orders',
            label: 'Commandes',
            icon: ClipboardList,
            show: p.manage_orders || p.view_dashboard,
            count: sidebarCounts.ordersInProgress,
          },
          { id: 'workflow', label: 'Suivi traitement', icon: CheckCircle2, show: p.update_workflow },
          {
            id: 'pickups',
            label: 'Retraits',
            icon: PackageCheck,
            show: p.manage_pickups,
            count: sidebarCounts.ordersReady,
          },
          { id: 'customers', label: 'Clients', icon: Users, show: p.manage_customers || p.manage_orders },
          {
            id: 'delivery',
            label: 'Livraison',
            icon: Truck,
            show: Boolean(tenant.settings.enable_delivery) && p.manage_deliveries,
          },
        ],
      },
      {
        title: 'Catalogue et stock',
        items: [
          { id: 'garments', label: 'Vêtements et tarifs', icon: Shirt, show: p.manage_catalog || p.manage_orders },
          {
            id: 'boutique',
            label: 'Boutique et ventes',
            icon: ShoppingBag,
            show: Boolean(tenant.settings.enable_boutique) && p.manage_boutique,
          },
          {
            id: 'stock',
            label: 'Stock',
            icon: Boxes,
            show: p.manage_stock || p.manage_boutique,
            count: sidebarCounts.lowStockCount,
            countTone: 'warning',
          },
        ],
      },
      {
        title: 'Finances et caisse',
        items: [
          { id: 'cash', label: 'Caisse et clôture', icon: Wallet, show: p.manage_cash || p.view_finances },
          {
            id: 'payments',
            label: 'Paiements et dettes',
            icon: CreditCard,
            show: p.manage_payments || p.view_finances,
            count: sidebarCounts.debtsCount,
            countTone: 'warning',
          },
          { id: 'expenses', label: 'Dépenses', icon: Receipt, show: p.manage_expenses || p.view_finances },
          { id: 'reports', label: 'Rapports financiers', icon: BarChart3, show: p.view_finances },
        ],
      },
      {
        title: 'Portail et équipe',
        items: [
          { id: 'notifications', label: 'Notifications', icon: Bell, show: p.manage_notifications || p.manage_customers },
          { id: 'employees', label: 'Employés et audit', icon: UserCog, show: p.manage_employees || p.view_audit },
          { id: 'settings', label: 'Site client et réglages', icon: Settings, show: p.manage_settings },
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

  if (loading) {
    return (
      <div className="h-full w-full bg-[#F8FAFC] flex flex-col items-center justify-center gap-4 p-6">
        <img src={LP_ASSETS.logoCompact} alt="Lava Pressing" className="w-12 h-12" />
        <div className="text-sm font-semibold text-slate-700">Ouverture de votre espace Lava Pressing...</div>
      </div>
    );
  }

  if (bootError || !tenant || !actor) {
    return (
      <div className="h-full w-full bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 text-center space-y-4">
          <img src={LP_ASSETS.logoLight} alt="Lava Pressing" className="h-9 mx-auto" />
          <div className="text-sm font-semibold text-red-700">{bootError || 'Accès indisponible.'}</div>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={loadBootstrap}
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
            >
              Réessayer
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Retour StudyCloud
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-200 select-none">
      {/* Identité du pressing */}
      <div className="px-4 h-16 border-b border-slate-800/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={tenant.logo_url || LP_ASSETS.logoCompact}
            alt={tenant.name}
            className="w-8 h-8 rounded-lg object-contain bg-white/10 p-1 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate leading-tight">{tenant.name}</div>
            <div className="text-[11px] font-medium text-slate-400 truncate mt-0.5">
              {ROLE_LABELS[actor.role] || actor.role}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          aria-label="Fermer le menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation structurée par pôles métiers */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Navigation Lava Pressing">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 tracking-wide">
              {group.title}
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
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#EA580C] text-white'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {showCount && (
                    <span
                      className={`text-[11px] font-mono tabular-nums shrink-0 ${
                        active
                          ? 'text-white/90 font-semibold'
                          : item.countTone === 'warning'
                          ? 'text-amber-400 font-semibold'
                          : 'text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Portail client et sortie */}
      <div className="p-3 border-t border-slate-800/90 space-y-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <a
            href={publicPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-w-0 flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#FB923C] shrink-0" />
            <span className="truncate">Site client</span>
          </a>
          <button
            type="button"
            onClick={handleCopyPortalUrl}
            title="Copier le lien du site client"
            aria-label="Copier le lien du site client"
            className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors shrink-0"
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
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-700/80 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion employé
          </button>
        ) : (
          onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-700/80 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap"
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
    <div className="h-full w-full flex bg-[#F8FAFC] text-[#0F172A] overflow-hidden">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:block w-64 shrink-0 h-full border-r border-slate-800">{SidebarContent}</aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-[9980] bg-slate-950/60 lg:hidden flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="w-72 max-w-[85vw] h-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Zone de travail principale */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Barre supérieure sobre et cohérente */}
        <header className="h-16 shrink-0 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 z-20">
          {/* Gauche : Menu mobile + Fil d'Ariane */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-1.5 text-sm min-w-0">
              <span className="text-slate-400 font-medium truncate max-w-[140px]">{activeNavMeta.groupTitle}</span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 whitespace-nowrap">{activeNavMeta.label}</span>
            </div>
          </div>

          {/* Centre : Recherche globale */}
          <div ref={searchBoxRef} className="relative flex-1 max-w-md min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalQuery}
              onFocus={() => {
                if (searchResults) setSearchOpen(true);
              }}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Rechercher un client, une commande ou un produit..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-8 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#EA580C] focus:outline-none transition-colors"
            />
            {globalQuery && (
              <button
                type="button"
                onClick={() => {
                  setGlobalQuery('');
                  setSearchResults(null);
                  setSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Effacer la recherche"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {searchOpen && searchResults && (
              <div className="absolute left-0 right-0 top-full mt-1.5 rounded-xl bg-white border border-slate-200 shadow-lg p-3 space-y-3 z-50 max-h-80 overflow-y-auto text-xs">
                {searchResults.customers?.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400 px-2 pb-1">Clients</div>
                    {searchResults.customers.map((c: any) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setGlobalQuery('');
                          navigate('customers');
                        }}
                        className="w-full text-left py-1.5 px-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2"
                      >
                        <span className="font-semibold text-slate-900 truncate">
                          {c.first_name} {c.last_name}
                        </span>
                        <span className="text-slate-500 font-mono tabular-nums shrink-0">{c.phone}</span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.orders?.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400 px-2 pb-1">Commandes</div>
                    {searchResults.orders.map((o: any) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          setGlobalQuery('');
                          navigate('orders');
                        }}
                        className="w-full text-left py-1.5 px-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2"
                      >
                        <span className="font-mono font-semibold text-[#EA580C]">{o.order_ref}</span>
                        <span className="font-medium text-slate-700 tabular-nums">
                          {formatFCFA(o.total_xof, tenant.currency)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.products?.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400 px-2 pb-1">Produits et stock</div>
                    {searchResults.products.map((prod: any) => (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => {
                          setGlobalQuery('');
                          navigate(prod.item_kind === 'boutique' && tenant.settings.enable_boutique ? 'boutique' : 'stock');
                        }}
                        className="w-full text-left py-1.5 px-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2"
                      >
                        <span className="font-semibold text-slate-900 truncate">{prod.name}</span>
                        <span className="text-slate-500 tabular-nums shrink-0">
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

          {/* Droite : Période (si utile) + Scanner + Action principale */}
          <div className="flex items-center gap-2 shrink-0">
            {(activeTab === 'dashboard' || activeTab === 'reports') && (
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                aria-label="Période d’analyse"
                className="hidden md:block rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#EA580C] focus:outline-none"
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              title="Scanner un QR Code"
            >
              <QrCode className="w-4 h-4 text-[#EA580C]" />
              <span className="hidden md:inline">Scanner</span>
            </button>
            {actor.permissions.manage_orders && (
              <button
                type="button"
                onClick={() => navigate('orders', 'new')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Nouveau dépôt</span>
              </button>
            )}
          </div>
        </header>

        {/* Contenu scrollable isolé */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-7xl mx-auto space-y-5">
            {scanBanner && (
              <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-orange-900">
                <span>{scanBanner}</span>
                <button
                  type="button"
                  onClick={() => setScanBanner('')}
                  className="p-1 text-orange-700 hover:text-orange-950"
                  aria-label="Fermer la notification"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeTab === 'dashboard' && (
              <DashboardPanel
                tenant={tenant}
                actor={actor}
                period={period}
                publicPortalUrl={publicPortalUrl}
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
            {activeTab === 'boutique' && <BoutiqueStockPanel tenant={tenant} mode="boutique" />}
            {activeTab === 'stock' && <BoutiqueStockPanel tenant={tenant} mode="stock" />}
            {activeTab === 'delivery' && (
              <DeliveryNotificationsPanel tenant={tenant} actor={actor} mode="delivery" />
            )}
            {activeTab === 'notifications' && (
              <DeliveryNotificationsPanel tenant={tenant} actor={actor} mode="notifications" />
            )}
            {activeTab === 'expenses' && <ReportsExpensesPanel tenant={tenant} period={period} mode="expenses" />}
            {activeTab === 'reports' && <ReportsExpensesPanel tenant={tenant} period={period} mode="reports" />}
            {activeTab === 'employees' && (
              <EmployeesSettingsPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                mode="employees"
                onTenantUpdated={(t, u) => {
                  setTenant(t);
                  setPublicPortalUrl(u);
                }}
              />
            )}
            {activeTab === 'settings' && (
              <EmployeesSettingsPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                mode="settings"
                onTenantUpdated={(t, u) => {
                  setTenant(t);
                  setPublicPortalUrl(u);
                }}
              />
            )}
            {activeTab === 'support' && (
              <EmployeesSettingsPanel
                tenant={tenant}
                publicPortalUrl={publicPortalUrl}
                mode="support"
                onTenantUpdated={(t, u) => {
                  setTenant(t);
                  setPublicPortalUrl(u);
                }}
              />
            )}
          </div>
        </main>
      </div>

      <QrScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={handleQrDetected} />
    </div>
  );
};
