import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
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
import {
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
  publicPortalUrl: string;
  onNavigate: (tab: LpNavTab, action?: string) => void;
}

const PIE_COLORS = ['#2563EB', '#EA580C', '#0EA5E9', '#7C3AED', '#16A34A', '#64748B', '#DC2626'];

const PERIOD_LABELS: Record<string, string> = {
  today: 'Aujourd’hui',
  '7d': '7 derniers jours',
  '30d': '30 derniers jours',
  '3m': '3 derniers mois',
  '12m': '12 derniers mois',
};

export const DashboardPanel: React.FC<DashboardPanelProps> = ({
  tenant,
  actor,
  period,
  publicPortalUrl,
  onNavigate,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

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
        <div className="h-24 rounded-xl bg-slate-200/70" />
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
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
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

  // Raccourcis métier uniques (filtrés par permissions, sans dupliquer le bouton Dépôt / Scanner du header)
  const rawQuickShortcuts: Array<{
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tab: LpNavTab;
    action?: string;
    show: boolean;
  }> = [
    { label: 'Nouveau client', icon: UserPlus, tab: 'customers', action: 'new', show: actor.permissions.manage_customers },
    { label: 'Suivi atelier', icon: Clock, tab: 'workflow', show: actor.permissions.update_workflow },
    { label: 'Remettre un retrait', icon: PackageCheck, tab: 'pickups', show: actor.permissions.manage_pickups },
    { label: 'Encaisser un solde', icon: CreditCard, tab: 'payments', show: actor.permissions.manage_payments },
    {
      label: 'Vente boutique',
      icon: ShoppingBag,
      tab: 'boutique',
      show: Boolean(tenant.settings.enable_boutique) && actor.permissions.manage_boutique,
    },
    { label: 'Personnaliser mon site', icon: Globe, tab: 'settings', show: actor.permissions.manage_settings },
  ];
  const quickShortcuts = rawQuickShortcuts.filter((item) => item.show);

  return (
    <div className="space-y-5">
      {/* En-tête sobre : identité, période et accès direct au site client */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>{tenant.name}</span>
            <span aria-hidden="true">·</span>
            <span>{PERIOD_LABELS[period] || period}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Bonjour, {actor.display_name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Vue synthétique de vos dépôts, recettes encaissées, retraits prêts et portail client.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden max-w-full">
            <a
              href={publicPortalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#EA580C]" />
              Ouvrir mon site client
            </a>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(publicPortalUrl).catch(() => {});
                setCopiedLink(true);
                window.setTimeout(() => setCopiedLink(false), 1800);
              }}
              className="border-l border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
              title="Copier le lien du site client"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Copié' : 'Copier'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
            title="Actualiser les données"
            aria-label="Actualiser les données"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 6 Indicateurs clés */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigate(card.tab)}
              className="group text-left rounded-xl bg-white border border-slate-200 p-5 hover:border-slate-300 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${card.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-[#EA580C] transition-colors" />
              </div>
              <div className="mt-3.5">
                <p className="text-xs font-medium text-slate-500">{card.title}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tracking-tight tabular-nums">{card.value}</p>
                <p className="mt-1 text-xs text-slate-500">{card.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Raccourcis opérationnels uniques (sans doublon avec la barre supérieure) */}
      {quickShortcuts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {quickShortcuts.map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.label}
                type="button"
                onClick={() => onNavigate(btn.tab, btn.action)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C] transition-colors whitespace-nowrap"
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Graphiques : Encaissements Pressing vs Boutique + Répartition des statuts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 p-5">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Recettes encaissées (Pressing et Boutique)</h2>
              <p className="text-xs text-slate-500 mt-0.5">Paiements réellement encaissés, hors créances clients</p>
            </div>
            <div className="hidden sm:flex items-center gap-4 text-xs text-slate-500 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-[#EA580C] inline-block" />
                Pressing
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-[#2563EB] inline-block" />
                Boutique
              </span>
            </div>
          </div>
          {revenueSeries.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center text-slate-400 bg-slate-50 rounded-lg border border-dashed border-slate-200 p-4">
              <TrendingUp className="w-7 h-7 mb-2 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">Aucun encaissement sur cette période</p>
              <p className="text-xs text-slate-400 mt-1">
                Enregistrez un dépôt ou une vente boutique pour alimenter ce suivi.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lpGradPressing" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#EA580C" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#EA580C" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="lpGradBoutique" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.18} />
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
                    stroke="#EA580C"
                    strokeWidth={2}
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

        <div className="rounded-xl bg-white border border-slate-200 p-5 flex flex-col">
          <h2 className="text-base font-bold text-slate-900">Répartition des commandes</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">Par étape de traitement</p>
          {statusBreakdown.length === 0 ? (
            <div className="flex-1 min-h-[210px] flex flex-col items-center justify-center text-center text-slate-400 bg-slate-50 rounded-lg border border-dashed border-slate-200 p-4">
              <Package className="w-7 h-7 mb-2 text-slate-300" />
              <p className="text-xs text-slate-500">Aucune commande enregistrée</p>
            </div>
          ) : (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={2}
                    >
                      {statusBreakdown.map((_: any, i: number) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                {statusBreakdown.map((s: any, i: number) => (
                  <div key={s.name} className="flex items-center justify-between gap-2 min-w-0">
                    <span className="flex items-center gap-1.5 text-slate-600 truncate">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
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
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Alertes importantes */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#EA580C]" />
              Alertes importantes
            </h2>
            <span className="text-xs font-mono font-semibold text-slate-500 tabular-nums">
              {totalAlertsCount} alerte{totalAlertsCount > 1 ? 's' : ''}
            </span>
          </div>

          {totalAlertsCount === 0 ? (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200/80 p-3.5 text-xs text-emerald-800 flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Aucune alerte critique. Commandes et stocks sont à jour.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {(alerts.delayed_orders || []).map((o: any) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="w-full text-left py-2.5 hover:bg-slate-50 px-1.5 rounded-lg transition-colors"
                >
                  <div className="text-xs font-semibold text-red-700">Retard · {o.order_ref}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {o.first_name} {o.last_name} · Prévu le {formatDateFr(o.expected_ready_at)}
                  </div>
                </button>
              ))}
              {(alerts.low_stock || []).map((p: any) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onNavigate('stock')}
                  className="w-full text-left py-2.5 hover:bg-slate-50 px-1.5 rounded-lg transition-colors"
                >
                  <div className="text-xs font-semibold text-amber-800">Stock faible · {p.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Reste {p.stock_qty} (seuil : {p.alert_threshold})
                  </div>
                </button>
              ))}
              {(alerts.uncollected_ready || []).slice(0, 4).map((o: any) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onNavigate('pickups')}
                  className="w-full text-left py-2.5 hover:bg-slate-50 px-1.5 rounded-lg transition-colors"
                >
                  <div className="text-xs font-semibold text-blue-700">Prêt non retiré · {o.order_ref}</div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {o.first_name} {o.last_name} · Reste {formatFCFA(o.balance_xof, tenant.currency)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Commandes récentes */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Commandes récentes</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-semibold text-[#EA580C] hover:underline"
            >
              Tout voir
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Aucune commande pour le moment.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {recentOrders.map((o: any) => {
                const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.received;
                const pst = PAYMENT_STATUS_META[o.payment_status] || PAYMENT_STATUS_META.unpaid;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => onNavigate('orders')}
                    className="w-full text-left py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 px-1.5 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-bold text-slate-900 truncate">{o.order_ref}</div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {o.customer_first_name} {o.customer_last_name} · {o.items_count} pcs
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-bold text-slate-900 tabular-nums">
                        {formatFCFA(o.total_xof, tenant.currency)}
                      </div>
                      <div className="text-[11px] font-medium mt-0.5 flex items-center justify-end gap-1.5">
                        <span style={{ color: st.text }}>{st.shortLabel}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span style={{ color: pst.text }}>{pst.label}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Activité récente */}
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">Activité récente</h2>
          {recentActivity.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Le journal d’activité se remplira dès vos premières opérations.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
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
