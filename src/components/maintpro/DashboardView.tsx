import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckSquare,
  FileSpreadsheet,
  FileText,
  Plus,
  Wrench,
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
  formatFrDate,
  formatIsoDate,
  formatShortFrDate,
} from './types';

interface DashboardViewProps {
  state: MaintProState;
  onNavigate: (section: MaintSection) => void;
  onOpenUrgencyModal: () => void;
  onToggleTaskResolved: (taskId: string) => void;
  onOpenTaskDetail: (task: MaintTask) => void;
  onExportWeeklyPdf: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  onNavigate,
  onOpenUrgencyModal,
  onToggleTaskResolved,
  onOpenTaskDetail,
  onExportWeeklyPdf,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const teamMap = useMemo(
    () => Object.fromEntries(state.team.map((m) => [m.id, m.name])),
    [state.team]
  );

  // Tâches visibles aujourd'hui = prévues aujourd'hui + reportées non résolues des jours précédents
  const todayTasks = useMemo(() => {
    return state.tasks
      .filter((t) => {
        if (t.scheduledDate === todayIso) return true;
        if (t.scheduledDate < todayIso && t.status !== 'RESOLUE') return true;
        if (t.completedDate === todayIso) return true;
        return false;
      })
      .sort((a, b) => {
        if (a.status === 'RESOLUE' && b.status !== 'RESOLUE') return 1;
        if (a.status !== 'RESOLUE' && b.status === 'RESOLUE') return -1;
        const prioWeight = { URGENTE: 0, HAUTE: 1, NORMALE: 2 };
        return prioWeight[a.priority] - prioWeight[b.priority];
      });
  }, [state.tasks, todayIso]);

  const resolvedToday = todayTasks.filter((t) => t.status === 'RESOLUE').length;
  const carriedOverCount = todayTasks.filter(
    (t) => t.scheduledDate < todayIso && t.status !== 'RESOLUE'
  ).length;
  const stoppedAssets = state.assets.filter((a) => a.status === 'A_LARRET');
  const pendingVouchers = state.vouchers.filter((v) => v.step !== 'PIECES_RECUPEREES');
  const availabilityPct = state.assets.length
    ? Math.round(
        (state.assets.filter((a) => a.status === 'EN_MARCHE').length / state.assets.length) * 100
      )
    : 0;

  // Courbe 6 semaines 100% calculée depuis les vraies interventions enregistrées en base D1
  const chartData = useMemo(() => {
    const buckets: Array<{ semaine: string; startIso: string; endIso: string; resolues: number; pannes: number }> = [];
    for (let w = 5; w >= 0; w--) {
      const endIso = addDaysIso(todayIso, -w * 7);
      const startIso = addDaysIso(endIso, -6);
      buckets.push({
        semaine: w === 0 ? 'Actuelle' : `S-${w}`,
        startIso,
        endIso,
        resolues: 0,
        pannes: 0,
      });
    }

    for (const t of state.tasks) {
      const refDate = (t.status === 'RESOLUE' ? t.completedDate || t.scheduledDate : t.scheduledDate) || '';
      if (!refDate) continue;
      for (const b of buckets) {
        if (refDate >= b.startIso && refDate <= b.endIso) {
          if (t.status === 'RESOLUE') b.resolues += 1;
          else b.pannes += 1;
          break;
        }
      }
    }

    return buckets.map(({ semaine, resolues, pannes }) => ({ semaine, resolues, pannes }));
  }, [state.tasks, todayIso]);

  const hasAnyChartActivity = useMemo(
    () => chartData.some((b) => b.resolues > 0 || b.pannes > 0),
    [chartData]
  );

  const statusText = (status: MaintTask['status']) => {
    switch (status) {
      case 'RESOLUE':
        return { label: 'Résolue', cls: 'text-emerald-700 dark:text-emerald-400' };
      case 'EN_COURS':
        return { label: 'En cours', cls: 'text-[#0051c3] dark:text-blue-400' };
      case 'BLOQUEE_PIECE':
        return { label: 'Bloquée pièce', cls: 'text-amber-700 dark:text-amber-400' };
      default:
        return { label: 'À faire', cls: 'text-slate-600 dark:text-slate-300' };
    }
  };

  return (
    <div className="space-y-5">
      {/* 4 KPIs principaux sur une grille bordée style Moyennes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('schedule')}
          className="text-left p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 hover:border-[#0051c3] dark:hover:border-blue-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Programme du jour
            </span>
            <CheckSquare className="w-4 h-4 text-[#0051c3] dark:text-blue-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {resolvedToday}/{todayTasks.length}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">résolues</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {carriedOverCount > 0
              ? `${carriedOverCount} reportée${carriedOverCount > 1 ? 's' : ''} de la veille`
              : 'Aucun retard reporté'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('assets')}
          className="text-left p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 hover:border-red-500 dark:hover:border-red-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Machines à l’arrêt
            </span>
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span
              className={`text-2xl font-bold ${
                stoppedAssets.length > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {stoppedAssets.length}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              sur {state.assets.length} équipements
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
            {stoppedAssets.length > 0
              ? stoppedAssets[0].name
              : state.assets.length === 0
              ? 'Aucun équipement enregistré'
              : 'Toutes les machines tournent'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('vouchers')}
          className="text-left p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 hover:border-amber-500 dark:hover:border-amber-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Bons reçus & Caisse
            </span>
            <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {pendingVouchers.length}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">en cours</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {state.missingParts.filter((p) => p.status !== 'MONTEE').length} pièce(s) manquante(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 hover:border-emerald-600 dark:hover:border-emerald-400 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Disponibilité du parc
            </span>
            <Wrench className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {availabilityPct}%
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {state.assets.length === 0 ? 'aucune machine' : 'opérationnel'}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {state.billingDocs.length} devis & factures classés
          </div>
        </button>
      </div>

      {/* Actions rapides structurées sur une ligne propre */}
      <div className="flex flex-wrap items-center gap-2 pb-1">
        <button
          type="button"
          onClick={onOpenUrgencyModal}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Signaler une panne urgente</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('schedule')}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Ouvrir le programme du jour</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('vouchers')}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Camera className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
          <span>Enregistrer un bon papier</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('billing')}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
          <span>Créer un devis / facture</span>
        </button>
        <button
          type="button"
          onClick={onExportWeeklyPdf}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ml-auto"
        >
          <FileText className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400" />
          <span>Bilan Hebdo PDF</span>
        </button>
      </div>

      {/* Tableau du jour (gauche 7 cols) + Graphique 6 semaines (droite 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/90 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Pannes & activités du jour
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {formatFrDate(todayIso)} · Cochez directement ce qui est résolu
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0051c3] dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Tout gérer</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/90 bg-slate-50 dark:bg-[#0d1424] text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 pl-4 pr-2 w-10">Fait</th>
                  <th className="py-2.5 px-2">Machine & panne</th>
                  <th className="py-2.5 px-2 hidden sm:table-cell">Technicien</th>
                  <th className="py-2.5 px-2 whitespace-nowrap">Échéance</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {todayTasks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                      Aucune panne enregistrée pour aujourd’hui.
                    </td>
                  </tr>
                ) : (
                  todayTasks.map((task) => {
                    const isDone = task.status === 'RESOLUE';
                    const isCarried = task.scheduledDate < todayIso && !isDone;
                    const st = statusText(task.status);
                    const techNames = task.technicianIds
                      .map((id) => teamMap[id])
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <tr
                        key={task.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                          isDone ? 'opacity-65' : ''
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-2 align-middle">
                          <button
                            type="button"
                            onClick={() => onToggleTaskResolved(task.id)}
                            aria-label={isDone ? 'Marquer non résolue' : 'Marquer résolue'}
                            className={`w-5 h-5 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                              isDone
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white dark:bg-[#0b1120] border-slate-400 dark:border-slate-500 hover:border-[#0051c3]'
                            }`}
                          >
                            {isDone && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
                          </button>
                        </td>
                        <td
                          onClick={() => onOpenTaskDetail(task)}
                          className="py-2.5 px-2 cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            <span className={isDone ? 'line-through' : ''}>{task.title}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {task.assetName}
                            </span>
                            {task.priority === 'URGENTE' && !isDone && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-red-600 dark:text-red-400">
                                  Urgente
                                </span>
                              </>
                            )}
                            {isCarried && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-amber-700 dark:text-amber-400">
                                  Reportée du {formatShortFrDate(task.scheduledDate)}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-600 dark:text-slate-300 hidden sm:table-cell">
                          {techNames || 'Non assigné'}
                        </td>
                        <td className="py-2.5 px-2 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatShortFrDate(task.dueDate)}
                        </td>
                        <td className={`py-2.5 pl-2 pr-4 text-right font-semibold whitespace-nowrap ${st.cls}`}>
                          {st.label}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Graphique Interventions vs Pannes sur 6 semaines */}
        <section className="lg:col-span-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-700/90">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Activité atelier (6 semaines)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Interventions résolues vs Pannes signalées
              </p>
            </div>
          </div>

          <div className="flex-1 min-h-[220px] pt-4">
            {hasAnyChartActivity ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartData} margin={{ top: 6, right: 6, left: -22, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} vertical={false} />
                  <XAxis dataKey="semaine" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#f8fafc',
                    }}
                  />
                  <Bar dataKey="resolues" name="Résolues" fill="#0051c3" radius={[3, 3, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="pannes" name="Pannes ouvertes" fill="#dc2626" radius={[3, 3, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[220px] flex flex-col items-center justify-center text-center px-4 text-xs text-slate-500 dark:text-slate-400">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  Aucune donnée sur les 6 dernières semaines
                </p>
                <p className="mt-1">
                  Enregistrez vos premières pannes et interventions : le graphique se mettra à jour automatiquement.
                </p>
              </div>
            )}
          </div>

          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span>Bleu : Interventions résolues</span>
            <span>Rouge : Pannes ouvertes</span>
          </div>
        </section>
      </div>
    </div>
  );
};
