import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Shirt,
  ShoppingBag,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import {
  LP_ASSETS,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  formatDateFr,
  formatFCFA,
} from './assets';
import { LpActorInfo, LpNavTab, LpTenant } from './types';

interface DashboardPanelProps {
  tenant: LpTenant;
  actor: LpActorInfo;
  period: string;
  onNavigate: (tab: LpNavTab, action?: string) => void;
  onOpenScanner: () => void;
}

const PIE_COLORS = ['#2563EB', '#F97316', '#0EA5E9', '#8B5CF6', '#16A34A', '#64748B', '#DC2626'];

export const DashboardPanel: React.FC<DashboardPanelProps> = ({
  tenant,
  actor,
  period,
  onNavigate,
  onOpenScanner,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await lavaPressingApi.getDashboard(period);
      setData(res);
    } catch (e: any) {
      setError(e?.message || 'Impossible de charger le tableau de bord.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [period]);

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-36 rounded-2xl bg-slate-200/70" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200/70" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
        <AlertTriangle className="w-8 h-8 text-red-600 mx-auto" />
        <p className="text-sm font-medium text-red-800">{error}</p>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Réessayer
        </button>
      </div>
    );
  }

  const kpis = data?.kpis || {};
  const alerts = data?.alerts || {};
  const revenueSeries = data?.charts?.revenue_series || [];
  const statusBreakdown = (data?.charts?.status_breakdown || []).map((s: any) => ({
    name: ORDER_STATUS_META[s.status]?.shortLabel || s.status,
    value: Number(s.cnt || 0),
  }));
  const recentOrders = data?.recent_orders || [];
  const recentActivity = data?.recent_activity || [];

  const totalAlertsCount =
    (alerts.delayed_orders?.length || 0) +
    (alerts.uncollected_ready?.length || 0) +
    (alerts.low_stock?.length || 0) +
    (alerts.pending_deliveries?.length || 0);

  const statCards = [
    {
      title: 'Commandes du jour',
      value: String(kpis.orders_today ?? 0),
      sub: `${kpis.orders_in_progress ?? 0} en cours actuellement`,
      icon: Package,
      accent: 'text-blue-600 bg-blue-50',
      tab: 'orders' as LpNavTab,
    },
    {
      title: 'Recettes encaissées aujourd’hui',
      value: kpis.revenue_today_xof !== null ? formatFCFA(kpis.revenue_today_xof, tenant.currency) : 'Accès restreint',
      sub:
        kpis.period_revenue_delta_pct !== null && kpis.period_revenue_delta_pct !== undefined
          ? `${kpis.period_revenue_delta_pct >= 0 ? '+' : ''}${kpis.period_revenue_delta_pct}% sur la période`
          : 'Paiements confirmés uniquement',
      icon: Wallet,
      accent: 'text-emerald-600 bg-emerald-50',
      tab: 'payments' as LpNavTab,
    },
    {
      title: 'Vêtements en traitement',
      value: `${kpis.garments_in_progress ?? 0} pcs`,
      sub: `${kpis.orders_in_progress ?? 0} commande(s) à l’atelier`,
      icon: Shirt,
      accent: 'text-[#F97316] bg-orange-50',
      tab: 'workflow' as LpNavTab,
    },
    {
      title: 'Vêtements prêts à récupérer',
      value: `${kpis.garments_ready ?? 0} pcs`,
      sub: `${kpis.orders_ready ?? 0} commande(s) prête(s)`,
      icon: CheckCircle2,
      accent: 'text-emerald-700 bg-emerald-50',
      tab: 'pickups' as LpNavTab,
    },
    {
      title: 'Dettes clients (créances)',
      value: kpis.customer_debts_xof !== null ? formatFCFA(kpis.customer_debts_xof, tenant.currency) : 'Accès restreint',
      sub: `${kpis.debts_orders_count ?? 0} commande(s) avec solde`,
      icon: CreditCard,
      accent: 'text-red-600 bg-red-50',
      tab: 'payments' as LpNavTab,
    },
    {
      title: 'Clients actifs',
      value: String(kpis.active_customers ?? 0),
      sub: 'Fichier clients du pressing',
      icon: Users,
      accent: 'text-slate-700 bg-slate-100',
      tab: 'customers' as LpNavTab,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Bannière de bienvenue professionnelle avec photographie IMG-02 */}
      <div className="relative overflow-hidden rounded-2xl bg-[#111827] border border-slate-800 shadow-sm">
        <img
          src={tenant.cover_url || LP_ASSETS.dashboardHero}
          alt={tenant.name}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = LP_ASSETS.dashboardHero;
          }}
          className="absolute inset-0 w-full h-full object-cover opacity-25"
        />
        <div className="relative p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-orange-300 backdrop-blur-sm">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Pilotage en temps réel • {tenant.name}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Bonjour, {actor.display_name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              Suivez vos dépôts, vos encaissements réels, vos créances et votre boutique en un coup d’œil.
            </p>
          </div>

          {/* Actions rapides */}
          <div className="flex flex-wrap gap-2">
            {actor.permissions.manage_orders && (
              <button
                type="button"
                onClick={() => onNavigate('orders', 'new')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-orange-600 shadow-sm transition"
              >
                <Plus className="w-4 h-4" />
                Nouvelle commande
              </button>
            )}
            <button
              type="button"
              onClick={onOpenScanner}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/20 transition"
            >
              <QrCode className="w-4 h-4 text-[#FB923C]" />
              Scanner QR
            </button>
            {actor.permissions.manage_customers && (
              <button
                type="button"
                onClick={() => onNavigate('customers', 'new')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/20 transition"
              >
                <UserPlus className="w-4 h-4 text-slate-200" />
                Nouveau client
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 6 Cartes statistiques réelles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigate(card.tab)}
              className="group text-left rounded-xl bg-white border border-slate-200/90 p-5 hover:border-[#F97316]/50 hover:shadow-md transition-all"
            >
              <div className="flex items-start justify-between gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${card.accent}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-[#F97316] transition" />
              </div>
              <div className="mt-3.5">
                <p className="text-xs font-medium text-slate-500">{card.title}</p>
                <p className="mt-1 text-2xl font-bold text-[#172033] tracking-tight">{card.value}</p>
                <p className="mt-1 text-xs text-slate-500">{card.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Barre d'actions rapides secondaires */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: 'Nouvelle commande', icon: Plus, tab: 'orders' as LpNavTab, act: 'new' },
          { label: 'Nouveau client', icon: UserPlus, tab: 'customers' as LpNavTab, act: 'new' },
          { label: 'Enregistrer paiement', icon: CreditCard, tab: 'payments' as LpNavTab, act: 'new' },
          { label: 'Scanner QR Code', icon: QrCode, onClick: onOpenScanner },
          { label: 'Nouvelle vente', icon: ShoppingBag, tab: 'boutique' as LpNavTab },
          { label: 'Suivi traitement', icon: Clock, tab: 'workflow' as LpNavTab },
        ].map((btn) => {
          const Icon = btn.icon;
          return (
            <button
              key={btn.label}
              type="button"
              onClick={() => (btn.onClick ? btn.onClick() : onNavigate(btn.tab!, btn.act))}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:border-[#F97316] hover:text-[#F97316] transition"
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{btn.label}</span>
            </button>
          );
        })}
      </div>

      {/* Graphiques : Évolution des encaissements Pressing vs Boutique + Répartition statuts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#172033]">Recettes encaissées (Pressing vs Boutique)</h2>
              <p className="text-xs text-slate-500">Uniquement les paiements réellement encaissés — hors dettes clients</p>
            </div>
            <button
              type="button"
              onClick={load}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          {revenueSeries.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              <TrendingUp className="w-8 h-8 mb-2 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">Aucun encaissement sur cette période</p>
              <p className="text-xs text-slate-400 mt-1">Créez votre première commande ou vente boutique pour alimenter ce graphique.</p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lpGradPressing" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F97316" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#F97316" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="lpGradBoutique" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip
                    formatter={(value: any, name: any) => [
                      formatFCFA(Number(value), tenant.currency),
                      name === 'pressing_xof' ? 'Pressing' : 'Boutique',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="pressing_xof"
                    name="pressing_xof"
                    stroke="#F97316"
                    strokeWidth={2.5}
                    fill="url(#lpGradPressing)"
                  />
                  <Area
                    type="monotone"
                    dataKey="boutique_xof"
                    name="boutique_xof"
                    stroke="#2563EB"
                    strokeWidth={2}
                    fill="url(#lpGradBoutique)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#172033]">Répartition des commandes</h2>
          <p className="text-xs text-slate-500 mb-3">Par étape de traitement</p>
          {statusBreakdown.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              <Package className="w-8 h-8 mb-2 text-slate-300" />
              <p className="text-xs text-slate-500">Aucune commande enregistrée</p>
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusBreakdown}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {statusBreakdown.map((_: any, i: number) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {statusBreakdown.map((s: any, i: number) => (
              <span
                key={s.name}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                {s.name}: <strong>{s.value}</strong>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Alertes opérationnelles + Commandes récentes + Activité */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Alertes importantes */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#172033] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#F97316]" />
              Alertes importantes
            </h2>
            <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-bold text-[#F97316]">
              {totalAlertsCount}
            </span>
          </div>

          {totalAlertsCount === 0 ? (
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-4 text-xs text-emerald-800 flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>Aucune alerte critique. Toutes les commandes et stocks sont à jour.</span>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {(alerts.delayed_orders || []).map((o: any) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="w-full text-left rounded-lg border border-red-200 bg-red-50/70 p-3 hover:bg-red-50 transition"
                >
                  <div className="text-xs font-bold text-red-700">Retard — {o.order_ref}</div>
                  <div className="text-xs text-red-600 mt-0.5">
                    {o.first_name} {o.last_name} • Prévu le {formatDateFr(o.expected_ready_at)}
                  </div>
                </button>
              ))}
              {(alerts.low_stock || []).map((p: any) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onNavigate('stock')}
                  className="w-full text-left rounded-lg border border-amber-200 bg-amber-50/70 p-3 hover:bg-amber-50 transition"
                >
                  <div className="text-xs font-bold text-amber-800">Stock faible — {p.name}</div>
                  <div className="text-xs text-amber-700 mt-0.5">
                    Reste {p.stock_qty} (seuil d’alerte : {p.alert_threshold})
                  </div>
                </button>
              ))}
              {(alerts.uncollected_ready || []).slice(0, 4).map((o: any) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onNavigate('pickups')}
                  className="w-full text-left rounded-lg border border-blue-200 bg-blue-50/70 p-3 hover:bg-blue-50 transition"
                >
                  <div className="text-xs font-bold text-blue-800">Prêt non retiré — {o.order_ref}</div>
                  <div className="text-xs text-blue-700 mt-0.5">
                    {o.first_name} {o.last_name} • Reste {formatFCFA(o.balance_xof, tenant.currency)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Commandes récentes */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#172033]">Commandes récentes</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-semibold text-[#F97316] hover:underline"
            >
              Tout voir
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Aucune commande pour le moment.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {recentOrders.map((o: any) => {
                const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.received;
                const pst = PAYMENT_STATUS_META[o.payment_status] || PAYMENT_STATUS_META.unpaid;
                return (
                  <div
                    key={o.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{o.order_ref}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {o.customer_first_name} {o.customer_last_name} • {o.items_count} pcs
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="text-xs font-bold text-slate-900">{formatFCFA(o.total_xof, tenant.currency)}</div>
                      <div className="flex gap-1 justify-end">
                        <span
                          className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: st.bg, color: st.text }}
                        >
                          {st.shortLabel}
                        </span>
                        <span
                          className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: pst.bg, color: pst.text }}
                        >
                          {pst.label}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Activité récente */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#172033]">Activité récente</h2>
          {recentActivity.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Le journal d’activité se remplira dès vos premières opérations.</p>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {recentActivity.map((log: any) => (
                <div key={log.id} className="border-l-2 border-[#F97316] pl-3 py-0.5">
                  <div className="text-xs font-medium text-slate-800">{log.summary}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {log.actor_name} • {formatDateFr(log.created_at, true)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
