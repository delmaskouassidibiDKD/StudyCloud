import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckSquare,
  Clock,
  Cog,
  Inbox,
  Package,
  RotateCcw,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  MaintProState,
  MaintSection,
  MaintTask,
  addDaysIso,
  formatFcfa,
  formatFrDate,
  formatIsoDate,
  formatShortFrDate,
  isTaskClosedStatus,
} from './types';

interface DashboardViewProps {
  state: MaintProState;
  selectedSiteId?: string;
  onNavigate: (section: MaintSection) => void;
  onOpenUrgencyModal: () => void;
  onToggleTaskResolved: (taskId: string) => void;
  onOpenTaskDetail: (task: MaintTask) => void;
  onExportWeeklyPdf: () => void;
  onDeleteNotification?: (id: string) => void;
  onClearAllNotifications?: () => void;
  onRestoreNotifications?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  selectedSiteId = '',
  onNavigate,
  onToggleTaskResolved,
  onOpenTaskDetail,
  onDeleteNotification,
  onClearAllNotifications,
  onRestoreNotifications,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const teamMap = useMemo(
    () => Object.fromEntries(state.team.map((m) => [m.id, m.name])),
    [state.team]
  );

  const scopedAssets = useMemo(
    () => state.assets.filter((a) => !selectedSiteId || a.siteId === selectedSiteId),
    [state.assets, selectedSiteId]
  );
  const scopedAssetIds = useMemo(() => new Set(scopedAssets.map((a) => a.id)), [scopedAssets]);

  const scopedTasks = useMemo(
    () =>
      state.tasks.filter(
        (t) => !selectedSiteId || t.siteId === selectedSiteId || scopedAssetIds.has(t.assetId)
      ),
    [state.tasks, selectedSiteId, scopedAssetIds]
  );

  const todayTasks = useMemo(() => {
    return scopedTasks
      .filter((t) => {
        if (t.status === 'ANNULEE') return false;
        if (t.scheduledDate === todayIso) return true;
        if (t.scheduledDate < todayIso && !isTaskClosedStatus(t.status)) return true;
        if (t.completedDate === todayIso) return true;
        return false;
      })
      .sort((a, b) => {
        const aDone = isTaskClosedStatus(a.status);
        const bDone = isTaskClosedStatus(b.status);
        if (aDone && !bDone) return 1;
        if (!aDone && bDone) return -1;
        const prioWeight = { URGENTE: 0, HAUTE: 1, NORMALE: 2 };
        return (prioWeight[a.priority] ?? 2) - (prioWeight[b.priority] ?? 2);
      });
  }, [scopedTasks, todayIso]);

  const operationalCount = scopedAssets.filter((a) => a.status === 'EN_MARCHE').length;
  const stoppedAssets = scopedAssets.filter((a) => a.status === 'A_LARRET');
  const openTasks = scopedTasks.filter((t) => !isTaskClosedStatus(t.status) && t.status !== 'ANNULEE');
  const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < todayIso);
  const availabilityPct = scopedAssets.length > 0 ? Math.round((operationalCount / scopedAssets.length) * 1000) / 10 : null;
  const duePmCount = state.pmPlans.filter(
    (p) => p.active && (!selectedSiteId || !p.siteId || p.siteId === selectedSiteId) && p.nextDueDate <= todayIso
  ).length;
  const openRequests = state.requests.filter(
    (r) =>
      (!selectedSiteId || !r.siteId || r.siteId === selectedSiteId) &&
      (r.status === 'SOUMISE' || r.status === 'A_QUALIFIER')
  );
  const lowStockCount = state.stockParts.filter((s) => s.quantity <= s.minQuantity).length;

  const mttrMetric = state.kpis?.metrics.mttrMinutes;
  const mtbfMetric = state.kpis?.metrics.mtbfHours;
  const periodCost = state.kpis?.metrics.periodCostFcfa?.value ?? scopedTasks.reduce((s, t) => s + (t.estimatedCostFcfa || 0), 0);

  // Graphique 6 semaines depuis les données réelles D1
  const chartData = useMemo(() => {
    const buckets: Array<{ semaine: string; startIso: string; endIso: string; clotures: number; ouverts: number }> = [];
    for (let w = 5; w >= 0; w--) {
      const endIso = addDaysIso(todayIso, -w * 7);
      const startIso = addDaysIso(endIso, -6);
      buckets.push({
        semaine: w === 0 ? 'Actuelle' : `S-${w}`,
        startIso,
        endIso,
        clotures: 0,
        ouverts: 0,
      });
    }
    for (const t of scopedTasks) {
      if (t.status === 'ANNULEE') continue;
      const closed = isTaskClosedStatus(t.status);
      const refDate = (closed ? t.completedDate || t.scheduledDate : t.scheduledDate) || '';
      if (!refDate) continue;
      for (const b of buckets) {
        if (refDate >= b.startIso && refDate <= b.endIso) {
          if (closed) b.clotures += 1;
          else b.ouverts += 1;
          break;
        }
      }
    }
    return buckets.map(({ semaine, clotures, ouverts }) => ({ semaine, clotures, ouverts }));
  }, [scopedTasks, todayIso]);

  const hasAnyChartActivity = useMemo(
    () => chartData.some((b) => b.clotures > 0 || b.ouverts > 0),
    [chartData]
  );

  const statusBadge = (status: MaintTask['status']) => {
    switch (status) {
      case 'RESOLUE':
      case 'CLOTUREE':
        return { label: status === 'CLOTUREE' ? 'Clôturé' : 'Résolu', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' };
      case 'EN_COURS':
        return { label: 'En cours', cls: 'bg-blue-50 text-[#2457D6] border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30' };
      case 'BLOQUEE_PIECE':
        return { label: 'Attente pièce', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' };
      case 'EN_ATTENTE_VALIDATION':
        return { label: 'À valider', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30' };
      case 'PLANIFIE':
        return { label: 'Planifié', cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' };
      default:
        return { label: 'À faire', cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' };
    }
  };

  return (
    <div className="space-y-4">
      {/* 6 KPI cards industrielles compactes, sans boutons dupliqués (§6) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('assets')}
          title="Formule : (Actifs opérationnels / Total actifs) × 100"
          className="text-left p-3.5 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] hover:border-[#2457D6] dark:hover:border-blue-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Disponibilité</span>
            <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums">
            {availabilityPct !== null ? `${availabilityPct}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-[#7E94A6] truncate">
            {scopedAssets.length > 0
              ? `${operationalCount}/${scopedAssets.length} opérationnels`
              : 'Aucun équipement'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('assets')}
          className="text-left p-3.5 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] hover:border-red-500 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>À l’arrêt</span>
            <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
          </div>
          <div
            className={`mt-1.5 text-xl font-bold tabular-nums ${
              stoppedAssets.length > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {stoppedAssets.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-[#7E94A6] truncate">
            {stoppedAssets.length > 0 ? stoppedAssets[0].name : 'Parc nominal'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('schedule')}
          className="text-left p-3.5 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] hover:border-[#2457D6] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>OT ouverts</span>
            <CheckSquare className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums">{openTasks.length}</div>
          <div className={`mt-1 text-[11px] truncate ${overdueTasks.length > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-500 dark:text-[#7E94A6]'}`}>
            {overdueTasks.length > 0 ? `${overdueTasks.length} en retard` : 'Aucun retard'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('preventive')}
          className="text-left p-3.5 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] hover:border-amber-500 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Préventifs dus</span>
            <CalendarClock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums">{duePmCount}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-[#7E94A6] truncate">
            {state.pmPlans.filter((p) => p.active).length} plan(s) actif(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          title={mttrMetric?.formula || 'Temps moyen de réparation sur 30 jours'}
          className="text-left p-3.5 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] hover:border-[#2457D6] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>MTTR (30j)</span>
            <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-[#9AAAB6] shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums">
            {mttrMetric && !mttrMetric.insufficientData && mttrMetric.value !== null
              ? `${mttrMetric.value} min`
              : 'N/D'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-[#7E94A6] truncate">
            {mtbfMetric && !mtbfMetric.insufficientData && mtbfMetric.value !== null
              ? `MTBF : ${mtbfMetric.value} h`
              : 'Données insuffisantes'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('vouchers')}
          className="text-left p-3.5 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] hover:border-[#2457D6] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Coût 30j</span>
            <TrendingUp className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-lg font-bold tabular-nums truncate">
            {formatFcfa(periodCost, state.settings.currency)}
          </div>
          <div className={`mt-1 text-[11px] truncate ${lowStockCount > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-500 dark:text-[#7E94A6]'}`}>
            {lowStockCount > 0 ? `${lowStockCount} alerte(s) stock` : `${openRequests.length} DI en attente`}
          </div>
        </button>
      </div>

      {/* Corps principal : Tableau OT du jour (7 cols) + Graphique & Alertes (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wide">
                Ordres de travail du jour ({todayTasks.length})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6] mt-0.5">
                {formatFrDate(todayIso)} · Inclus les interventions reportées non clôturées
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2457D6] dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              <span>Ouvrir les OT</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#18222D] text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
                  <th className="py-2.5 pl-4 pr-2 w-10">Fait</th>
                  <th className="py-2.5 px-2">Ordre & Équipement</th>
                  <th className="py-2.5 px-2 hidden sm:table-cell">Technicien</th>
                  <th className="py-2.5 px-2 whitespace-nowrap">Échéance</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#293746] text-xs">
                {todayTasks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-slate-500 dark:text-[#9AAAB6]">
                      Aucun ordre de travail planifié ou reporté pour aujourd’hui.
                    </td>
                  </tr>
                ) : (
                  todayTasks.map((task) => {
                    const isDone = isTaskClosedStatus(task.status);
                    const isCarried = task.scheduledDate < todayIso && !isDone;
                    const st = statusBadge(task.status);
                    const techNames = task.technicianIds.map((id) => teamMap[id]).filter(Boolean).join(', ');
                    return (
                      <tr
                        key={task.id}
                        className={`hover:bg-slate-50 dark:hover:bg-[#1F2C39]/70 transition-colors ${
                          isDone ? 'opacity-65' : ''
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-2 align-middle">
                          <button
                            type="button"
                            onClick={() => onToggleTaskResolved(task.id)}
                            aria-label={isDone ? 'Rouvrir l’OT' : 'Clôturer l’OT'}
                            className={`w-5 h-5 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                              isDone
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white dark:bg-[#141E27] border-slate-400 dark:border-[#354857] hover:border-[#2457D6]'
                            }`}
                          >
                            {isDone && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
                          </button>
                        </td>
                        <td onClick={() => onOpenTaskDetail(task)} className="py-2.5 px-2 cursor-pointer">
                          <div className="font-semibold leading-snug flex items-center gap-1.5">
                            {task.workOrderNumber && (
                              <span className="font-mono text-[10.5px] text-[#2457D6] dark:text-blue-400 shrink-0">
                                {task.workOrderNumber}
                              </span>
                            )}
                            <span className={isDone ? 'line-through' : ''}>{task.title}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] mt-0.5 flex flex-wrap items-center gap-x-1.5">
                            <span className="font-medium">{task.assetName}</span>
                            {task.priority === 'URGENTE' && !isDone && (
                              <>
                                <span>·</span>
                                <span className="font-bold text-red-600 dark:text-red-400">Urgente</span>
                              </>
                            )}
                            {isCarried && (
                              <>
                                <span>·</span>
                                <span className="font-semibold text-amber-600 dark:text-amber-400">
                                  Reporté du {formatShortFrDate(task.scheduledDate)}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-600 dark:text-[#9AAAB6] hidden sm:table-cell">
                          {techNames || 'Non assigné'}
                        </td>
                        <td className="py-2.5 px-2 tabular-nums whitespace-nowrap text-slate-600 dark:text-[#9AAAB6]">
                          {formatShortFrDate(task.dueDate)}
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                          <span className={`inline-flex px-2 py-0.5 rounded border text-[10.5px] font-semibold ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Colonne droite : Graphique 6 semaines + Alertes & Demandes */}
        <div className="lg:col-span-5 space-y-4">
          <section className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#293746]">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wide">Activité atelier (6 semaines)</h2>
                <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">OT clôturés vs OT ouverts</p>
              </div>
            </div>
            <div className="min-h-[195px] pt-3">
              {hasAnyChartActivity ? (
                <ResponsiveContainer width="100%" height={195}>
                  <BarChart data={chartData} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} vertical={false} />
                    <XAxis dataKey="semaine" tick={{ fontSize: 11, fill: '#7E94A6' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#7E94A6' }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#18222D',
                        border: '1px solid #293746',
                        borderRadius: '6px',
                        fontSize: '12px',
                        color: '#E7EDF2',
                      }}
                    />
                    <Bar dataKey="clotures" name="Clôturés" fill="#2457D6" radius={[3, 3, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="ouverts" name="Ouverts" fill="#DC2626" radius={[3, 3, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[195px] flex flex-col items-center justify-center text-center px-4 text-xs text-slate-500 dark:text-[#9AAAB6]">
                  <p className="font-semibold">Aucune activité sur les 6 dernières semaines</p>
                  <p className="text-[11px] mt-1">Créez votre premier ordre de travail pour alimenter les indicateurs.</p>
                </div>
              )}
            </div>
          </section>

          {/* Panneau Alertes prioritaires & Demandes récentes */}
          <section className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#293746] pb-2">
              <h2 className="text-xs font-bold uppercase tracking-wide">
                Notifications & alertes ({state.alerts.length})
              </h2>
              <div className="flex items-center gap-2">
                {state.alerts.length > 0 && onClearAllNotifications && (
                  <button
                    type="button"
                    onClick={onClearAllNotifications}
                    title="Supprimer toutes les notifications enregistrées et libérer votre stockage"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Tout supprimer</span>
                  </button>
                )}
                {(state.dismissedAlertsCount || 0) > 0 && onRestoreNotifications && (
                  <button
                    type="button"
                    onClick={onRestoreNotifications}
                    title="Réafficher les alertes système masquées"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6] hover:text-[#2457D6] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Réafficher ({state.dismissedAlertsCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('requests')}
                  className="text-[11px] font-semibold text-[#2457D6] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Demandes ({openRequests.length})
                </button>
              </div>
            </div>
            {state.alerts.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
                {state.settings.notificationsEnabled === false
                  ? 'Les notifications sont désactivées dans les paramètres.'
                  : 'Aucune notification active. Tout est nominal.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {state.alerts.slice(0, 6).map((al) => (
                  <div
                    key={al.id}
                    className="w-full p-2.5 rounded-md bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#243442] border border-slate-200 dark:border-[#293746] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate(al.section)}
                      className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
                    >
                      {al.category === 'STOCK' ? (
                        <Package className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      ) : al.category === 'DEMANDE' ? (
                        <Inbox className="w-3.5 h-3.5 text-[#2457D6] shrink-0" />
                      ) : al.category === 'PANNE' ? (
                        <Cog className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{al.title}</div>
                        <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] truncate">{al.detail}</div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          al.severity === 'CRITIQUE'
                            ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                        }`}
                      >
                        {al.severity}
                      </span>
                      {onDeleteNotification && (
                        <button
                          type="button"
                          onClick={() => onDeleteNotification(al.id)}
                          title="Supprimer cette notification"
                          aria-label="Supprimer cette notification"
                          className="w-6 h-6 rounded border border-slate-200 dark:border-[#293746] hover:border-red-300 hover:text-red-600 dark:hover:text-red-400 text-slate-400 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
