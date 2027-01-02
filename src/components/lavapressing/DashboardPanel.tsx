import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Globe,
  Package,
  PackageCheck,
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
import { ORDER_STATUS_META, PAYMENT_STATUS_META, formatDateFr, formatFCFA } from './assets';
import { LP_BTN_DARK, LP_CARD, LP_SELECT, LpChartTooltip, LpPageHeader } from './LpUi';
import { LpActorInfo, LpNavTab, LpTenant } from './types';

interface DashboardPanelProps {
  tenant: LpTenant;
  actor: LpActorInfo;
  period: string;
  onPeriodChange?: (period: string) => void;
  onNavigate: (tab: LpNavTab, action?: string) => void;
}

const PIE_COLORS = ['#EA580C', '#0EA5E9', '#10B981', '#6366F1', '#F59E0B', '#64748B', '#DC2626'];

const PERIOD_LABELS: Record<string, string> = {
  today: 'Aujourd’hui',
  '7d': '7 derniers jours',
  '30d': '30 derniers jours',
  '3m': '3 derniers mois',
  '12m': '12 derniers mois',
};

const formatCompactAxis = (val: number) => {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
  return String(val);
};

export const DashboardPanel: React.FC<DashboardPanelProps> = ({
  tenant,
  actor,
  period,
  onPeriodChange,
  onNavigate,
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
      <div className="space-y-5 animate-pulse">
        <div className="h-14 rounded-md bg-slate-200 border border-slate-300" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-32 rounded-md bg-slate-200 border border-slate-300" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-red-300 bg-red-50 p-6 text-center space-y-3">
        <AlertTriangle className="w-8 h-8 text-red-600 mx-auto" />
        <p className="text-sm font-medium text-red-800">{error}</p>
        <button type="button" onClick={load} className={LP_BTN_DARK}>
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
  const totalStatusCount = statusBreakdown.reduce((acc: number, item: any) => acc + Number(item.value || 0), 0);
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
      title: 'Vêtements à l’atelier',
      value: `${kpis.garments_in_progress ?? 0} pcs`,
      sub: `${kpis.orders_in_progress ?? 0} commande(s) en traitement`,
      icon: Shirt,
      accent: 'text-[#EA580C] bg-orange-50',
      tab: 'workflow' as LpNavTab,
    },
    {
      title: 'Prêts à récupérer',
      value: `${kpis.garments_ready ?? 0} pcs`,
      sub: `${kpis.orders_ready ?? 0} commande(s) prête(s)`,
      icon: CheckCircle2,
      accent: 'text-emerald-700 bg-emerald-50',
      tab: 'pickups' as LpNavTab,
    },
    {
      title: 'Créances clients',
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

  const quickShortcuts = [
    { label: 'Nouveau client', icon: UserPlus, tab: 'customers' as LpNavTab, action: 'new', show: actor.permissions.manage_customers },
    { label: 'Suivi atelier', icon: Clock, tab: 'workflow' as LpNavTab, show: actor.permissions.update_workflow },
    { label: 'Remettre un retrait', icon: PackageCheck, tab: 'pickups' as LpNavTab, show: actor.permissions.manage_pickups },
    { label: 'Encaisser un solde', icon: CreditCard, tab: 'payments' as LpNavTab, show: actor.permissions.manage_payments },
    {
      label: 'Vente boutique',
      icon: ShoppingBag,
      tab: 'boutique' as LpNavTab,
      show: Boolean(tenant.settings.enable_boutique) && actor.permissions.manage_boutique,
    },
    { label: 'Site client', icon: Globe, tab: 'settings' as LpNavTab, show: actor.permissions.manage_settings },
  ].filter((item) => item.show);

  return (
    <div className="space-y-6">
      <LpPageHeader
        title={`Bonjour, ${actor.display_name}`}
        subtitle={`${tenant.name} · ${PERIOD_LABELS[period] || period} · Vue d’ensemble de l’activité`}
        actions={
          <>
            {onPeriodChange && (
              <select
                value={period}
                onChange={(e) => onPeriodChange(e.target.value)}
                aria-label="Période d’analyse"
                className={`md:hidden ${LP_SELECT} w-auto py-2 text-xs`}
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
              onClick={load}
              className="w-9 h-9 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-400 flex items-center justify-center transition-colors cursor-pointer"
              title="Actualiser les données"
              aria-label="Actualiser les données"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {/* 6 Indicateurs clés */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigate(card.tab)}
              className={`group text-left ${LP_CARD} p-4 sm:p-5 hover:border-[#EA580C] hover:shadow-sm transition-all cursor-pointer`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className={`w-9 h-9 rounded-md border border-slate-200 flex items-center justify-center ${card.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#EA580C] transition-colors" />
              </div>
              <div className="mt-3.5">
                <p className="text-xs font-semibold text-slate-600">{card.title}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tracking-tight tabular-nums">{card.value}</p>
                <p className="mt-1 text-xs text-slate-500">{card.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Raccourcis opérationnels */}
      {quickShortcuts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {quickShortcuts.map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.label}
                type="button"
                onClick={() => onNavigate(btn.tab, btn.action)}
                className="h-9 inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:border-[#EA580C] hover:text-[#EA580C] hover:bg-orange-50/40 transition-colors whitespace-nowrap shadow-[0_1px_2px_rgba(15,23,42,0.04)] cursor-pointer"
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Graphiques : Encaissements + Répartition des commandes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`lg:col-span-2 ${LP_CARD} p-5`}>
          <div className="flex items-start justify-between gap-3 mb-5 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">Recettes encaissées (Pressing & Boutique)</h2>
              <p className="text-xs text-slate-600 mt-0.5">Paiements réellement encaissés, hors créances clients</p>
            </div>
            <div className="hidden sm:flex items-center gap-4 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#EA580C] inline-block" />
                Pressing
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0EA5E9] inline-block" />
                Boutique
              </span>
            </div>
          </div>

          {revenueSeries.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-slate-500 bg-slate-50 rounded-md border border-dashed border-slate-300 p-4">
              <TrendingUp className="w-7 h-7 mb-2 text-slate-400" />
              <p className="text-sm font-semibold text-slate-700">Aucun encaissement sur cette période</p>
              <p className="text-xs text-slate-500 mt-1">
                Enregistrez un dépôt ou une vente boutique pour alimenter ce graphique.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueSeries} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lpGradPressing" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#EA580C" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#EA580C" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="lpGradBoutique" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0EA5E9" stopOpacity={0.18} />
                      <stop offset="100%" stopColor="#0EA5E9" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="day"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    dy={8}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatCompactAxis}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <Tooltip
                    content={
                      <LpChartTooltip
                        labelMap={{ pressing_xof: 'Pressing', boutique_xof: 'Boutique' }}
                        formatValue={(v) => formatFCFA(v, tenant.currency)}
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="pressing_xof"
                    name="pressing_xof"
                    stroke="#EA580C"
                    strokeWidth={2.5}
                    fill="url(#lpGradPressing)"
                    activeDot={{ r: 5, strokeWidth: 2, stroke: '#FFFFFF' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="boutique_xof"
                    name="boutique_xof"
                    stroke="#0EA5E9"
                    strokeWidth={2.5}
                    fill="url(#lpGradBoutique)"
                    activeDot={{ r: 5, strokeWidth: 2, stroke: '#FFFFFF' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Donut des statuts avec compteur central */}
        <div className={`${LP_CARD} p-5 flex flex-col`}>
          <div className="pb-3 mb-3 border-b border-slate-200">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">Répartition des commandes</h2>
            <p className="text-xs text-slate-600 mt-0.5">Par étape de traitement</p>
          </div>
          {statusBreakdown.length === 0 ? (
            <div className="flex-1 min-h-[210px] flex flex-col items-center justify-center text-center text-slate-500 bg-slate-50 rounded-md border border-dashed border-slate-300 p-4">
              <Package className="w-7 h-7 mb-2 text-slate-400" />
              <p className="text-xs text-slate-600">Aucune commande enregistrée</p>
            </div>
          ) : (
            <>
              <div className="h-52 w-full relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={78}
                      paddingAngle={3}
                      cornerRadius={3}
                      stroke="none"
                    >
                      {statusBreakdown.map((_: any, i: number) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<LpChartTooltip formatValue={(v) => `${v} cmd`} />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                  <span className="text-2xl font-extrabold text-slate-900 tabular-nums leading-none">
                    {totalStatusCount}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 mt-1">Commandes</span>
                </div>
              </div>
              <div className="mt-3 pt-3 border-t border-slate-200 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                {statusBreakdown.map((s: any, i: number) => (
                  <div key={s.name} className="flex items-center justify-between gap-2 min-w-0">
                    <span className="flex items-center gap-1.5 text-slate-700 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                        style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }}
                      />
                      <span className="truncate">{s.name}</span>
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums shrink-0">{s.value}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Suivi opérationnel : Alertes + Commandes récentes + Journal */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${LP_CARD} p-5 space-y-3`}>
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#EA580C]" />
              Alertes importantes
            </h2>
            <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
              {totalAlertsCount} alerte{totalAlertsCount > 1 ? 's' : ''}
            </span>
          </div>

          {totalAlertsCount === 0 ? (
            <div className="rounded-md bg-emerald-50 border border-emerald-300 p-3 text-xs text-emerald-900 flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Aucune alerte critique. Commandes et stocks sont à jour.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
              {(alerts.delayed_orders || []).map((o: any) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="w-full text-left py-2.5 hover:bg-slate-50 px-2 rounded-md transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-red-700">Retard · {o.order_ref}</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {o.first_name} {o.last_name} · Prévu le {formatDateFr(o.expected_ready_at)}
                  </div>
                </button>
              ))}
              {(alerts.low_stock || []).map((p: any) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onNavigate('stock')}
                  className="w-full text-left py-2.5 hover:bg-slate-50 px-2 rounded-md transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-amber-800">Stock faible · {p.name}</div>
                  <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    Reste {p.stock_qty} (seuil : {p.alert_threshold})
                  </div>
                </button>
              ))}
              {(alerts.uncollected_ready || []).slice(0, 4).map((o: any) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onNavigate('pickups')}
                  className="w-full text-left py-2.5 hover:bg-slate-50 px-2 rounded-md transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-blue-700">Prêt non retiré · {o.order_ref}</div>
                  <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    {o.first_name} {o.last_name} · Reste {formatFCFA(o.balance_xof, tenant.currency)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={`${LP_CARD} p-5 space-y-3`}>
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Commandes récentes</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-semibold text-[#EA580C] hover:underline cursor-pointer"
            >
              Tout voir
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Aucune commande pour le moment.</p>
          ) : (
            <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
              {recentOrders.map((o: any) => {
                const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.received;
                const pst = PAYMENT_STATUS_META[o.payment_status] || PAYMENT_STATUS_META.unpaid;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => onNavigate('orders')}
                    className="w-full text-left py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 px-2 rounded-md transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-bold text-slate-900 truncate">{o.order_ref}</div>
                      <div className="text-xs text-slate-600 truncate mt-0.5">
                        {o.customer_first_name} {o.customer_last_name} · {o.items_count} pcs
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-bold text-slate-900 tabular-nums">
                        {formatFCFA(o.total_xof, tenant.currency)}
                      </div>
                      <div className="text-[11px] font-medium mt-0.5 flex items-center justify-end gap-1.5">
                        <span style={{ color: st.text }}>{st.shortLabel}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span style={{ color: pst.text }}>{pst.label}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className={`${LP_CARD} p-5 space-y-3`}>
          <div className="pb-2.5 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Activité récente</h2>
          </div>
          {recentActivity.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Le journal d’activité se remplira dès vos premières opérations.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
              {recentActivity.map((log: any) => (
                <div key={log.id} className="py-2.5">
                  <div className="text-xs font-medium text-slate-800">{log.summary}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    {log.actor_name} · {formatDateFr(log.created_at, true)}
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
