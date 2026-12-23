import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { MaintProAPI } from '../../services/maintProApi';
import { useStudyCloudTheme } from '../../utils/studyCloudTheme';
import type { MaintTask } from './types';
import type { WorkBoardsWorkbook } from './workBoardsTypes';
import {
  auditWorkBoardData,
  computeMonthlyAnalytics,
  type DeadlineVerdict,
} from './workBoardsAnalytics';

interface WorkBoardsAnalyticsPanelProps {
  workbook: WorkBoardsWorkbook;
  selectedMonthKey: string;
  onChangeMonthKey: (monthKey: string) => void;
  maintTasks: MaintTask[];
  onSyncMonth: () => void;
  onAutoFixAnomalies?: () => void;
  onBackToBoards: () => void;
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  const year = m ? Number(m[1]) : new Date().getFullYear();
  const month = m ? Number(m[2]) - 1 : new Date().getMonth();
  const d = new Date(Date.UTC(year, month + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatFcfa(val: number): string {
  if (!val || !Number.isFinite(val)) return '0 FCFA';
  return `${Math.round(val).toLocaleString('fr-FR')} FCFA`;
}

function verdictBadgeClasses(verdict: DeadlineVerdict, isDark: boolean): string {
  if (verdict === 'ON_TIME') {
    return isDark
      ? 'text-emerald-300 bg-emerald-950/60 border-emerald-800/60'
      : 'text-emerald-700 bg-emerald-50 border-emerald-200';
  }
  if (verdict === 'LATE_DONE') {
    return isDark
      ? 'text-amber-300 bg-amber-950/60 border-amber-800/60'
      : 'text-amber-700 bg-amber-50 border-amber-200';
  }
  if (verdict === 'OVERDUE') {
    return isDark
      ? 'text-red-300 bg-red-950/60 border-red-800/60'
      : 'text-red-700 bg-red-50 border-red-200';
  }
  return isDark
    ? 'text-slate-300 bg-slate-800/70 border-slate-700'
    : 'text-slate-600 bg-slate-100 border-slate-200';
}

export const WorkBoardsAnalyticsPanel: React.FC<WorkBoardsAnalyticsPanelProps> = ({
  workbook,
  selectedMonthKey,
  onChangeMonthKey,
  maintTasks,
  onSyncMonth,
  onAutoFixAnomalies,
  onBackToBoards,
}) => {
  const { isDark } = useStudyCloudTheme();
  const [progressScope, setProgressScope] = useState<'daily' | 'monthly'>('daily');
  const [costScope, setCostScope] = useState<'weekly' | 'monthly'>('weekly');
  const [deadlineFilter, setDeadlineFilter] = useState<'ALL' | 'LATE' | 'ON_TIME' | 'OPEN'>('ALL');
  const [showAuditDetails, setShowAuditDetails] = useState<boolean>(false);
  const [aiAuditLoading, setAiAuditLoading] = useState<boolean>(false);
  const [aiAuditText, setAiAuditText] = useState<string | null>(null);
  const [aiAuditError, setAiAuditError] = useState<string | null>(null);

  const analytics = useMemo(
    () => computeMonthlyAnalytics(workbook, selectedMonthKey, maintTasks),
    [workbook, selectedMonthKey, maintTasks]
  );

  const auditReport = useMemo(
    () => auditWorkBoardData(workbook, selectedMonthKey),
    [workbook, selectedMonthKey]
  );

  const handleRunAiAudit = async () => {
    setAiAuditLoading(true);
    setAiAuditError(null);
    try {
      const topProblems = analytics.recurringProblems
        .slice(0, 5)
        .map((p) => `- ${p.problem} : ${p.count} fois (machines : ${p.machines.join(', ') || 'non précisé'})`)
        .join('\n');
      const topMachines = analytics.recurringMachines
        .slice(0, 5)
        .map((m) => `- ${m.machine} : ${m.count} intervention(s)${m.totalCostFcfa > 0 ? ` (${formatFcfa(m.totalCostFcfa)})` : ''}`)
        .join('\n');
      const topLocations = analytics.locationStats
        .slice(0, 6)
        .map((l) => `- ${l.location} : ${l.count} tâche(s) (${l.doneCount} OK)${l.totalCostFcfa > 0 ? ` · ${formatFcfa(l.totalCostFcfa)}` : ''}`)
        .join('\n');
      const detectedIssues = auditReport.issues
        .slice(0, 8)
        .map((i) => `- [${i.sheetLabel}${i.rowNumber ? ` · L${i.rowNumber}` : ''}] ${i.title} : ${i.detail}`)
        .join('\n');

      const prompt = [
        `Tu es l'assistant maintenance d'atelier. Vérifie les chiffres réels du mois de ${analytics.monthLabel} pour t'assurer que nos courbes et graphiques reposent sur des données fiables, puis donne un bilan clair, court et concret en français simple (sans jargon technique).`,
        '',
        `Indicateurs calculés (${analytics.monthLabel}) :`,
        `- Tâches remplies : ${analytics.kpis.totalActivities} (${analytics.kpis.doneActivities} terminées = ${analytics.kpis.completionRatePct}%)`,
        `- Respect des délais : ${analytics.kpis.punctualRatePct}% (${analytics.kpis.onTimeCount} à temps, ${analytics.kpis.lateDoneCount} faites en retard, ${analytics.kpis.overdueCount} en retard non clôturées)`,
        `- Coût / Prix total des tâches : ${formatFcfa(analytics.kpis.totalCostFcfa)}${
          analytics.kpis.pricedActivitiesCount > 0
            ? ` (${analytics.kpis.pricedActivitiesCount} tâche(s) chiffrée(s), moyenne ${formatFcfa(analytics.kpis.averageTaskCostFcfa)}/tâche)`
            : ''
        }`,
        `- Pannes récurrentes (>= 2 fois) : ${analytics.kpis.recurringBreakdownsCount}`,
        '',
        topProblems ? `Pannes les plus fréquentes :\n${topProblems}` : 'Pannes les plus fréquentes : aucune enregistrée.',
        topMachines ? `Machines les plus sollicitées :\n${topMachines}` : '',
        topLocations ? `Lieux / zones d'intervention renseignés :\n${topLocations}` : '',
        detectedIssues
          ? `Anomalies détectées lors du contrôle automatique :\n${detectedIssues}`
          : 'Contrôle automatique des tableaux : 0 anomalie détectée.',
        '',
        'Réponds en 3 parties courtes : 1) Fiabilité des chiffres affichés (y compris prix et zones si renseignés), 2) Ce qu’il faut éventuellement corriger dans les tableaux, 3) Points prioritaires pour le mois.',
      ]
        .filter(Boolean)
        .join('\n');

      const res = await MaintProAPI.askLia({ prompt, mode: 'ANALYSE' });
      const answer = String(res?.answer || '').trim();
      if (!answer) {
        setAiAuditError('Aucune réponse reçue de l’assistant IA pour le moment.');
      } else {
        setAiAuditText(answer);
      }
    } catch (err: any) {
      setAiAuditError(
        err?.message || 'Impossible de contacter l’assistant IA. Vérifiez votre connexion puis réessayez.'
      );
    } finally {
      setAiAuditLoading(false);
    }
  };

  const filteredDeadlineRows = useMemo(() => {
    return analytics.deadlineRows.filter((r) => {
      if (deadlineFilter === 'LATE') {
        return r.eval.verdict === 'LATE_DONE' || r.eval.verdict === 'OVERDUE';
      }
      if (deadlineFilter === 'ON_TIME') {
        return r.eval.verdict === 'ON_TIME';
      }
      if (deadlineFilter === 'OPEN') {
        return !r.done;
      }
      return true;
    });
  }, [analytics.deadlineRows, deadlineFilter]);

  const axisStroke = isDark ? '#8FA1B2' : '#64748b';
  const gridStroke = isDark ? '#263544' : '#e2e8f0';
  const tooltipStyle = {
    backgroundColor: isDark ? '#141E27' : '#ffffff',
    borderColor: isDark ? '#2A3948' : '#cbd5e1',
    borderRadius: 10,
    fontSize: 12,
    color: isDark ? '#E7EDF2' : '#0f172a',
  };

  const hasDailyCurveData = analytics.dailyProgressSeries.some((d) => d.avancementPct !== null);
  const totalCostForStrip = analytics.kpis.totalCostFcfa;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#101820] p-4 sm:p-5 space-y-5">
      {/* Header & sélecteur de mois */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBackToBoards}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold border border-slate-200 dark:border-[#304254] bg-slate-50 dark:bg-[#141E27] text-slate-700 dark:text-[#E7EDF2] hover:bg-slate-100 dark:hover:bg-[#223242] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Tableaux
          </button>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-[#E7EDF2] leading-tight">
              Statistiques & Courbes — {analytics.monthLabel}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Suivi mensuel consolidé : avancement, pannes récurrentes, respect des délais et coûts
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#304254] bg-slate-50 dark:bg-[#141E27] p-0.5">
            <button
              type="button"
              onClick={() => onChangeMonthKey(shiftMonthKey(selectedMonthKey, -1))}
              title="Mois précédent"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-600 dark:text-[#C5D1DC] hover:bg-white dark:hover:bg-[#223242] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="inline-flex items-center gap-1.5 px-2">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedMonthKey}
                onChange={(e) => onChangeMonthKey(e.target.value)}
                aria-label="Choisir le mois"
                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-[#E7EDF2] focus:outline-none cursor-pointer"
              >
                {analytics.availableMonths.map((m) => (
                  <option
                    key={m.monthKey}
                    value={m.monthKey}
                    className="bg-white dark:bg-[#1B2632] text-slate-800 dark:text-[#E7EDF2]"
                  >
                    {m.label} ({m.count})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => onChangeMonthKey(shiftMonthKey(selectedMonthKey, 1))}
              title="Mois suivant"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-600 dark:text-[#C5D1DC] hover:bg-white dark:hover:bg-[#223242] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onSyncMonth}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Synchroniser le mois
          </button>
        </div>
      </div>

      {/* Bandeau Contrôle Qualité des Données & Vérification IA */}
      <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                auditReport.issues.length === 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400'
              }`}
            >
              {auditReport.issues.length === 0 ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <AlertTriangle className="w-4 h-4" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-[#E7EDF2]">
                  {auditReport.issues.length === 0
                    ? `Données vérifiées · Fiabilité ${auditReport.scorePct}%`
                    : `${auditReport.issues.length} point(s) à vérifier · Fiabilité ${auditReport.scorePct}%`}
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-[#9AAAB6]">
                  ({auditReport.verifiedRowsCount} ligne(s) réelle(s) contrôlée(s) — les lignes vides sont exclues)
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6] mt-0.5">
                {auditReport.issues.length === 0
                  ? 'Toutes les courbes et statistiques ci-dessous reposent uniquement sur vos tâches réelles.'
                  : 'Les graphiques écartent déjà les lignes vides et privilégient vos tâches réellement cochées OK.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {auditReport.issues.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAuditDetails((v) => !v)}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-[#304254] bg-slate-50 dark:bg-[#141E27] text-slate-700 dark:text-[#E7EDF2] hover:bg-slate-100 dark:hover:bg-[#223242] transition-colors cursor-pointer"
              >
                <span>{showAuditDetails ? 'Masquer détails' : 'Voir détails'}</span>
                {showAuditDetails ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            {auditReport.fixableCount > 0 && onAutoFixAnomalies && (
              <button
                type="button"
                onClick={onAutoFixAnomalies}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Corriger automatiquement ({auditReport.fixableCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleRunAiAudit()}
              disabled={aiAuditLoading}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/80 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {aiAuditLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              <span>{aiAuditLoading ? 'Examen en cours...' : 'Examiner avec l’IA'}</span>
            </button>
          </div>
        </div>

        {/* Liste détaillée des anomalies détectées */}
        {showAuditDetails && auditReport.issues.length > 0 && (
          <div className="border-t border-slate-200 dark:border-[#2A3948] pt-2.5 space-y-1.5">
            {auditReport.issues.map((issue) => (
              <div
                key={issue.id}
                className={`flex flex-wrap items-start justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                  issue.severity === 'error'
                    ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div>
                  <span className="font-bold">{issue.title}</span>
                  <span className="mx-1.5 opacity-60">·</span>
                  <span>{issue.detail}</span>
                </div>
                {issue.autoFixable && (
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/80 dark:bg-[#141E27]/80 border border-current/20 shrink-0">
                    Corrigeable
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Erreur ou résultat de l'examen IA */}
        {aiAuditError && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            <span>{aiAuditError}</span>
            <button
              type="button"
              onClick={() => setAiAuditError(null)}
              className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
              aria-label="Fermer le message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {aiAuditText && (
          <div className="border-t border-slate-200 dark:border-[#2A3948] pt-3">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700 dark:text-blue-300">
                <Bot className="w-4 h-4" />
                <span>Rapport d’examen IA — {analytics.monthLabel}</span>
              </div>
              <button
                type="button"
                onClick={() => setAiAuditText(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-0.5 rounded cursor-pointer"
                aria-label="Fermer le rapport IA"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="text-xs leading-relaxed text-slate-700 dark:text-[#D4DFE8] whitespace-pre-wrap bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#2A3948] rounded-lg p-3">
              {aiAuditText}
            </div>
          </div>
        )}
      </div>

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Avancement du mois</span>
            <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-[#E7EDF2] tabular-nums">
            {analytics.kpis.completionRatePct}%
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9AAAB6] tabular-nums">
            {analytics.kpis.doneActivities} / {analytics.kpis.totalActivities} tâche(s) terminée(s)
          </div>
        </div>

        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Respect des délais</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-[#E7EDF2] tabular-nums">
            {analytics.kpis.punctualRatePct}%
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9AAAB6] tabular-nums">
            {analytics.kpis.onTimeCount} à temps · {analytics.kpis.lateDoneCount + analytics.kpis.overdueCount} retard(s)
          </div>
        </div>

        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Pannes récurrentes</span>
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-[#E7EDF2] tabular-nums">
            {analytics.kpis.recurringBreakdownsCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9AAAB6] tabular-nums">
            {analytics.kpis.recurringMachinesCount} machine(s) à pannes répétées
          </div>
        </div>

        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Intervalle moyen</span>
            <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-[#9AAAB6]" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-[#E7EDF2] tabular-nums">
            {analytics.kpis.avgResolutionDays !== null ? `${analytics.kpis.avgResolutionDays} j` : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9AAAB6]">
            Temps réel début → fin
          </div>
        </div>

        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-3.5 col-span-2 md:col-span-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
            <span>Coût / Prix total du mois</span>
            <Wrench className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-[#E7EDF2] tabular-nums truncate">
            {formatFcfa(analytics.kpis.totalCostFcfa)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9AAAB6] tabular-nums">
            {analytics.kpis.pricedActivitiesCount > 0
              ? `${analytics.kpis.pricedActivitiesCount} tâche(s) chiffrée(s) · moy. ${formatFcfa(analytics.kpis.averageTaskCostFcfa)}`
              : 'Cumul activités & ordres'}
          </div>
        </div>
      </div>

      {/* Ligne 1 : Courbe d'avancement + Coûts en fonction des % */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Courbe d'avancement dans le temps */}
        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E7EDF2]">
                Courbe d’avancement (%)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                {progressScope === 'daily'
                  ? `Évolution jour par jour (01 → 31) pour ${analytics.monthLabel}`
                  : 'Comparaison mois par mois : avancement et respect des délais'}
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#304254] bg-slate-50 dark:bg-[#141E27] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setProgressScope('daily')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  progressScope === 'daily'
                    ? 'bg-white dark:bg-[#223242] text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-[#9AAAB6]'
                }`}
              >
                Jours (01-31)
              </button>
              <button
                type="button"
                onClick={() => setProgressScope('monthly')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  progressScope === 'monthly'
                    ? 'bg-white dark:bg-[#223242] text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-[#9AAAB6]'
                }`}
              >
                Multi-mois
              </button>
            </div>
          </div>

          <div className="h-64 w-full">
            {progressScope === 'daily' ? (
              hasDailyCurveData ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.dailyProgressSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="wbProgressGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis dataKey="day" stroke={axisStroke} fontSize={11} tickLine={false} />
                    <YAxis
                      stroke={axisStroke}
                      fontSize={11}
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val: any, name: any) => [
                        val !== null && val !== undefined ? `${val}%` : '—',
                        name === 'avancementPct' ? 'Avancement' : String(name),
                      ]}
                      labelFormatter={(lbl) => `Jour ${lbl}`}
                    />
                    <Area
                      type="monotone"
                      dataKey="avancementPct"
                      name="Avancement (%)"
                      stroke="#2563eb"
                      strokeWidth={2.5}
                      fill="url(#wbProgressGrad)"
                      connectNulls
                      dot={{ r: 3, fill: '#2563eb' }}
                      activeDot={{ r: 5 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-[#9AAAB6] px-4">
                  <p className="font-semibold text-slate-700 dark:text-[#C5D1DC]">
                    Aucun pourcentage journalier calculé pour ce mois.
                  </p>
                  <p className="mt-1">
                    Cochez vos tâches réalisées puis cliquez sur « Réfléchir & calculer % » en bas du tableau.
                  </p>
                </div>
              )
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={analytics.monthlyTrendSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="label" stroke={axisStroke} fontSize={11} tickLine={false} />
                  <YAxis
                    stroke={axisStroke}
                    fontSize={11}
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(val: any, name: any) => [`${val}%`, String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="avancementPct"
                    name="Avancement (%)"
                    fill="#2563eb"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                  />
                  <Line
                    type="monotone"
                    dataKey="ponctualitePct"
                    name="Respect délais (%)"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Coûts en fonction des pourcentages */}
        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E7EDF2]">
                Coûts en fonction des pourcentages
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                Mise en regard des dépenses (FCFA) et du taux d’avancement (%)
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#304254] bg-slate-50 dark:bg-[#141E27] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setCostScope('weekly')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  costScope === 'weekly'
                    ? 'bg-white dark:bg-[#223242] text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-[#9AAAB6]'
                }`}
              >
                Semaines (S1-S5)
              </button>
              <button
                type="button"
                onClick={() => setCostScope('monthly')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  costScope === 'monthly'
                    ? 'bg-white dark:bg-[#223242] text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-[#9AAAB6]'
                }`}
              >
                Mois
              </button>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={
                  costScope === 'weekly'
                    ? analytics.weeklyCostVsProgress.map((w) => ({
                        periode: w.semaine,
                        coutFcfa: w.coutFcfa,
                        avancementPct: w.avancementPct,
                      }))
                    : analytics.monthlyTrendSeries.map((m) => ({
                        periode: m.label,
                        coutFcfa: m.coutFcfa,
                        avancementPct: m.avancementPct,
                      }))
                }
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="periode"
                  stroke={axisStroke}
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="cost"
                  stroke={axisStroke}
                  fontSize={11}
                  tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="pct"
                  orientation="right"
                  stroke="#10b981"
                  fontSize={11}
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val: any, name: any) =>
                    String(name).includes('Coût') ? [formatFcfa(Number(val)), String(name)] : [`${val}%`, String(name)]
                  }
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  yAxisId="cost"
                  dataKey="coutFcfa"
                  name="Coût (FCFA)"
                  fill="#0f766e"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                />
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="avancementPct"
                  name="Avancement (%)"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  dot={{ r: 3.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Barre récapitulative des % par semaine en bas */}
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-[#2A3948] grid grid-cols-5 gap-2">
            {analytics.weeklyCostVsProgress.map((w) => (
              <div
                key={w.semaine}
                className="rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200/80 dark:border-[#263544] px-2 py-1.5 text-center"
              >
                <div className="text-[10px] font-bold text-slate-500 dark:text-[#9AAAB6]">{w.semaine}</div>
                <div className="text-xs font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                  {w.avancementPct}%
                </div>
                <div className="text-[10px] text-slate-500 dark:text-[#9AAAB6] tabular-nums truncate">
                  {totalCostForStrip > 0 ? `${w.coutSharePct}% coût` : `${w.terminees}/${w.taches}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Ligne 2 : Pannes récurrentes & Machines les plus touchées */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Pannes qui reviennent souvent */}
        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-4">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#E7EDF2]">
              Pannes qui reviennent souvent
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Classement des anomalies les plus fréquentes sur {analytics.monthLabel}
            </p>
          </div>

          {analytics.recurringProblems.length > 0 ? (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.recurringProblems.slice(0, 6)}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                    <XAxis type="number" allowDecimals={false} stroke={axisStroke} fontSize={11} />
                    <YAxis
                      type="category"
                      dataKey="problem"
                      width={130}
                      stroke={axisStroke}
                      fontSize={11}
                      tickFormatter={(v) => (String(v).length > 18 ? `${String(v).slice(0, 17)}…` : String(v))}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val: any) => [`${val} occurrence(s)`, 'Fréquence']}
                    />
                    <Bar dataKey="count" fill="#dc2626" radius={[0, 4, 4, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-[#263544]">
                {analytics.recurringProblems.slice(0, 5).map((p) => (
                  <div key={p.problem} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 dark:text-[#E7EDF2] truncate">
                        {p.problem}
                      </div>
                      {p.machines.length > 0 && (
                        <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] truncate">
                          Machines : {p.machines.join(', ')}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <span className="font-bold text-red-600 dark:text-red-400">×{p.count}</span>
                      <span className="text-[11px] text-slate-500 dark:text-[#9AAAB6] w-9 text-right">
                        {p.sharePct}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
              Aucune panne enregistrée pour {analytics.monthLabel}.
            </div>
          )}
        </div>

        {/* Machines les plus touchées */}
        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-4">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#E7EDF2]">
              Machines & zones les plus touchées
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Équipements présentant des interventions répétitives (≥ 2 sur le mois)
            </p>
          </div>

          {analytics.recurringMachines.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2A3948] text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
                    <th className="py-2 pr-3">Machine / Zone</th>
                    <th className="py-2 px-2 text-center">Pannes</th>
                    <th className="py-2 px-2 text-right">Part</th>
                    <th className="py-2 pl-3">Anomalies fréquentes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#263544]">
                  {analytics.recurringMachines.map((m) => (
                    <tr key={m.machine}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-800 dark:text-[#E7EDF2]">
                        <div className="flex items-center gap-2">
                          <span className="truncate max-w-[140px]">{m.machine}</span>
                          {m.isRecurring && (
                            <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 rounded px-1.5 py-0.5 shrink-0">
                              Récurrente
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-center font-bold text-slate-900 dark:text-[#E7EDF2] tabular-nums">
                        {m.count}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-500 dark:text-[#9AAAB6] tabular-nums">
                        {m.sharePct}%
                      </td>
                      <td className="py-2.5 pl-3 text-[11px] text-slate-600 dark:text-[#C5D1DC]">
                        {m.topProblems.join(' · ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
              Aucune machine renseignée dans les tableaux de ce mois.
            </div>
          )}
        </div>
      </div>

      {/* Répartition par Lieu / Zone d'intervention (affiché si renseigné dans la colonne optionnelle LIEU / ZONE) */}
      {analytics.locationStats.length > 0 && (
        <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E7EDF2] flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Répartition par Lieu / Zone d’intervention</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                Zones et endroits où les interventions ont été réalisées ou planifiées sur {analytics.monthLabel}
              </p>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6] tabular-nums">
              {analytics.kpis.uniqueLocationsCount} zone(s) renseignée(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2A3948] text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
                  <th className="py-2 pr-3">Lieu / Zone</th>
                  <th className="py-2 px-2 text-center">Tâches</th>
                  <th className="py-2 px-2 text-center">Terminées</th>
                  <th className="py-2 px-2 text-right">Prix cumulé</th>
                  <th className="py-2 pl-3">Interventions principales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#263544]">
                {analytics.locationStats.map((loc) => (
                  <tr key={loc.location}>
                    <td className="py-2.5 pr-3 font-semibold text-slate-800 dark:text-[#E7EDF2] whitespace-nowrap">
                      {loc.location}
                    </td>
                    <td className="py-2.5 px-2 text-center font-bold text-slate-900 dark:text-[#E7EDF2] tabular-nums">
                      {loc.count} <span className="text-[10px] font-medium text-slate-500 dark:text-[#9AAAB6]">({loc.sharePct}%)</span>
                    </td>
                    <td className="py-2.5 px-2 text-center text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">
                      {loc.doneCount} / {loc.count}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">
                      {loc.totalCostFcfa > 0 ? formatFcfa(loc.totalCostFcfa) : '—'}
                    </td>
                    <td className="py-2.5 pl-3 text-[11px] text-slate-600 dark:text-[#C5D1DC]">
                      {loc.topProblems.join(' · ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ligne 3 : Respect des délais & intervalles */}
      <div className="bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#2A3948] rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#E7EDF2]">
              Respect des délais & intervalles
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Comparaison entre la date de début, le délai fixé et la date réelle de fin (jours ajoutés / retards)
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#304254] bg-slate-50 dark:bg-[#141E27] p-0.5 text-[11px] font-semibold">
            {(
              [
                ['ALL', `Toutes (${analytics.deadlineRows.length})`],
                ['LATE', `Retards (${analytics.kpis.lateDoneCount + analytics.kpis.overdueCount})`],
                ['ON_TIME', `À temps (${analytics.kpis.onTimeCount})`],
                ['OPEN', `En cours (${analytics.kpis.totalActivities - analytics.kpis.doneActivities})`],
              ] as const
            ).map(([key, lbl]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDeadlineFilter(key)}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  deadlineFilter === key
                    ? 'bg-white dark:bg-[#223242] text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-[#9AAAB6]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {filteredDeadlineRows.length > 0 ? (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white dark:bg-[#1B2632] z-10">
                <tr className="border-b border-slate-200 dark:border-[#2A3948] text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 px-2">Machine / Atelier</th>
                  {analytics.locationStats.length > 0 && <th className="py-2 px-2">Lieu / Zone</th>}
                  <th className="py-2 px-2">Problème</th>
                  <th className="py-2 px-2">Équipe</th>
                  {analytics.kpis.pricedActivitiesCount > 0 && <th className="py-2 px-2 text-right">Prix</th>}
                  <th className="py-2 px-2 text-center">Délai</th>
                  <th className="py-2 px-2 text-center">Intervalle prévu / réel</th>
                  <th className="py-2 pl-2 text-right">Statut délai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#263544]">
                {filteredDeadlineRows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2 pr-3 text-slate-600 dark:text-[#C5D1DC] tabular-nums whitespace-nowrap">
                      {row.date || '—'}
                    </td>
                    <td className="py-2 px-2 font-semibold text-slate-800 dark:text-[#E7EDF2] whitespace-nowrap">
                      {row.zone || '—'}
                    </td>
                    {analytics.locationStats.length > 0 && (
                      <td className="py-2 px-2 text-blue-700 dark:text-blue-300 font-medium whitespace-nowrap">
                        {row.location || '—'}
                      </td>
                    )}
                    <td className="py-2 px-2 text-slate-700 dark:text-[#C5D1DC] max-w-[220px] truncate">
                      {row.problem || '—'}
                    </td>
                    <td className="py-2 px-2 text-slate-500 dark:text-[#9AAAB6] whitespace-nowrap">
                      {row.team || '—'}
                    </td>
                    {analytics.kpis.pricedActivitiesCount > 0 && (
                      <td className="py-2 px-2 text-right font-semibold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">
                        {row.costFcfa > 0 ? formatFcfa(row.costFcfa) : '—'}
                      </td>
                    )}
                    <td className="py-2 px-2 text-center font-medium text-slate-700 dark:text-[#E7EDF2] tabular-nums whitespace-nowrap">
                      {row.deadline || '—'}
                    </td>
                    <td className="py-2 px-2 text-center text-slate-500 dark:text-[#9AAAB6] tabular-nums whitespace-nowrap">
                      {row.eval.plannedIntervalDays !== null ? `${row.eval.plannedIntervalDays} j` : '—'}
                      {' / '}
                      {row.eval.actualIntervalDays !== null ? `${row.eval.actualIntervalDays} j` : '—'}
                    </td>
                    <td className="py-2 pl-2 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold tabular-nums ${verdictBadgeClasses(
                          row.eval.verdict,
                          isDark
                        )}`}
                      >
                        {row.eval.label}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
            Aucune activité dans ce filtre pour {analytics.monthLabel}.
          </div>
        )}
      </div>
    </div>
  );
};

export default WorkBoardsAnalyticsPanel;
