import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Boxes,
  CheckCircle2,
  ClipboardList,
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

  // Recherche globale
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [scanBanner, setScanBanner] = useState<string>('');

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
    if (globalQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        const res = await lavaPressingApi.globalSearch(globalQuery.trim());
        setSearchResults(res);
      } catch {}
    }, 220);
    return () => window.clearTimeout(t);
  }, [globalQuery]);

  const navigate = (tab: LpNavTab, action?: string) => {
    setActiveTab(tab);
    setPendingAction(action);
    setMobileMenuOpen(false);
    setSearchResults(null);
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

  if (loading) {
    return (
      <div className="h-full w-full bg-[#F3F4F6] flex flex-col items-center justify-center gap-4 p-6">
        <img src={LP_ASSETS.logoCompact} alt="Lava Pressing" className="w-14 h-14 animate-pulse" />
        <div className="text-sm font-semibold text-slate-700">Ouverture de votre espace Lava Pressing...</div>
      </div>
    );
  }

  if (bootError || !tenant || !actor) {
    return (
      <div className="h-full w-full bg-[#F3F4F6] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 text-center space-y-4 shadow-sm">
          <img src={LP_ASSETS.logoLight} alt="Lava Pressing" className="h-9 mx-auto" />
          <div className="text-sm font-semibold text-red-700">{bootError || 'Accès indisponible.'}</div>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={loadBootstrap}
              className="rounded-xl bg-[#F97316] px-4 py-2 text-xs font-semibold text-white"
            >
              Réessayer
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Retour StudyCloud
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const p = actor.permissions;
  const navItems: Array<{ id: LpNavTab; label: string; icon: any; show: boolean }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, show: p.view_dashboard },
    { id: 'customers', label: 'Clients', icon: Users, show: p.manage_customers || p.manage_orders },
    { id: 'garments', label: 'Vêtements & tarifs', icon: Shirt, show: p.manage_catalog || p.manage_orders },
    { id: 'orders', label: 'Commandes', icon: ClipboardList, show: p.manage_orders || p.view_dashboard },
    { id: 'workflow', label: 'Suivi traitement', icon: CheckCircle2, show: p.update_workflow },
    { id: 'pickups', label: 'Retraits', icon: PackageCheck, show: p.manage_pickups },
    { id: 'payments', label: 'Paiements & dettes', icon: CreditCard, show: p.manage_payments || p.view_finances },
    { id: 'cash', label: 'Caisse & clôture', icon: Wallet, show: p.manage_cash || p.view_finances },
    { id: 'boutique', label: 'Boutique & ventes', icon: ShoppingBag, show: Boolean(tenant.settings.enable_boutique) && p.manage_boutique },
    { id: 'stock', label: 'Stock', icon: Boxes, show: p.manage_stock || p.manage_boutique },
    { id: 'delivery', label: 'Livraison', icon: Truck, show: Boolean(tenant.settings.enable_delivery) && p.manage_deliveries },
    { id: 'notifications', label: 'Notifications', icon: Bell, show: p.manage_notifications || p.manage_customers },
    { id: 'expenses', label: 'Dépenses', icon: Receipt, show: p.manage_expenses || p.view_finances },
    { id: 'reports', label: 'Rapports financiers', icon: BarChart3, show: p.view_finances },
    { id: 'employees', label: 'Employés & audit', icon: UserCog, show: p.manage_employees || p.view_audit },
    { id: 'settings', label: 'Paramètres & Site', icon: Settings, show: p.manage_settings },
    { id: 'support', label: 'Assistance', icon: HelpCircle, show: true },
  ].filter((item) => item.show);

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#111827] text-slate-200 select-none">
      {/* Brand header */}
      <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={tenant.logo_url || LP_ASSETS.logoCompact}
            alt={tenant.name}
            className="w-9 h-9 rounded-lg object-contain bg-white/10 p-1 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">{tenant.name}</div>
            <div className="text-[10px] font-medium text-[#FB923C] truncate">{ROLE_LABELS[actor.role] || actor.role}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation sans emojis */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                active
                  ? 'bg-[#F97316] text-white shadow-sm'
                  : 'text-slate-300 hover:bg-[#1F2937] hover:text-white'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Pied de barre latérale */}
      <div className="p-3 border-t border-slate-800 space-y-1.5">
        <a
          href={publicPortalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#1F2937] px-3 py-2 text-xs font-semibold text-orange-300 hover:bg-slate-700 transition"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Voir mon site client
        </a>
        {standaloneStaffMode ? (
          <button
            type="button"
            onClick={async () => {
              await lavaPressingApi.logoutSession('owner_or_staff').catch(() => {});
              setLpStaffToken(null);
              onStaffLogout?.();
            }}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion employé
          </button>
        ) : (
          onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Retour à StudyCloud
            </button>
          )
        )}
      </div>
    </div>
  );

  return (
    <div className="h-full w-full flex bg-[#F3F4F6] text-[#172033] overflow-hidden">
      {/* Sidebar Desktop permanente */}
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
        {/* Barre supérieure fixe */}
        <header className="h-16 shrink-0 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-700"
              aria-label="Menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Recherche globale */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Rechercher client, commande, produit..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#F97316] focus:outline-none"
              />
              {searchResults && (
                <div className="absolute left-0 right-0 top-full mt-1.5 rounded-xl bg-white border border-slate-200 shadow-xl p-3 space-y-2.5 z-50 max-h-80 overflow-y-auto text-xs">
                  {searchResults.customers?.length > 0 && (
                    <div>
                      <div className="font-bold uppercase text-[10px] text-slate-400 mb-1">Clients</div>
                      {searchResults.customers.map((c: any) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setGlobalQuery('');
                            navigate('customers');
                          }}
                          className="w-full text-left py-1.5 px-2 rounded-lg hover:bg-slate-50 flex justify-between"
                        >
                          <span className="font-semibold">
                            {c.first_name} {c.last_name}
                          </span>
                          <span className="text-slate-400">{c.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.orders?.length > 0 && (
                    <div>
                      <div className="font-bold uppercase text-[10px] text-slate-400 mb-1">Commandes</div>
                      {searchResults.orders.map((o: any) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => {
                            setGlobalQuery('');
                            navigate('orders');
                          }}
                          className="w-full text-left py-1.5 px-2 rounded-lg hover:bg-slate-50 flex justify-between"
                        >
                          <span className="font-mono font-bold text-[#F97316]">{o.order_ref}</span>
                          <span>{formatFCFA(o.total_xof, tenant.currency)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.customers?.length === 0 &&
                    searchResults.orders?.length === 0 &&
                    searchResults.products?.length === 0 && (
                      <div className="text-center text-slate-400 py-3">Aucun résultat</div>
                    )}
                </div>
              )}
            </div>
          </div>

          {/* Contrôles droite : période + Scanner + Nouvelle commande */}
          <div className="flex items-center gap-2 shrink-0">
            {(activeTab === 'dashboard' || activeTab === 'reports') && (
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="hidden sm:block rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="today">Aujourd’hui</option>
                <option value="7d">7 jours</option>
                <option value="30d">30 jours</option>
                <option value="3m">3 mois</option>
                <option value="12m">12 mois</option>
              </select>
            )}
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#F97316]"
              title="Scanner QR Code"
            >
              <QrCode className="w-4 h-4 text-[#F97316]" />
              <span className="hidden md:inline">Scanner</span>
            </button>
            {actor.permissions.manage_orders && (
              <button
                type="button"
                onClick={() => navigate('orders', 'new')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-600 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Dépôt</span>
              </button>
            )}
          </div>
        </header>

        {/* Contenu scrollable isolé */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-7xl mx-auto space-y-4">
            {scanBanner && (
              <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-orange-900">
                <span>{scanBanner}</span>
                <button type="button" onClick={() => setScanBanner('')} className="p-1">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeTab === 'dashboard' && (
              <DashboardPanel
                tenant={tenant}
                actor={actor}
                period={period}
                onNavigate={navigate}
                onOpenScanner={() => setScannerOpen(true)}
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
