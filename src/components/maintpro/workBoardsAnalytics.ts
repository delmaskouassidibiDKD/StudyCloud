/**
 * MaintPro — Moteur analytique, calcul automatique des pourcentages,
 * suivi des délais & consolidation mensuelle des Tableaux de suivi.
 */

import type { MaintTask } from './types';
import {
  createBlankRow,
  createEmptyDailyTracker,
  createEmptyWeeklyTracker,
  createMonthlyBoardSheet,
  formatMonthKeyFr,
  getCurrentMonthKey,
  isCostColumn,
  isLocationColumn,
  isPriorityColumn,
  isRowContentFilled,
  isStatusColumn,
  parsePriorityRank,
  renumberSheetRows,
  type MonthlyWorkBoardArchive,
  type MonthlyWorkBoardEntry,
  type WorkBoardColumn,
  type WorkBoardRow,
  type WorkBoardSheet,
  type WorkBoardsWorkbook,
} from './workBoardsTypes';

export interface ParsedBoardDate {
  iso: string; // YYYY-MM-DD
  date: Date;
  dayKey: string; // 01..31
  monthKey: string; // YYYY-MM
  weekKey: 'S1' | 'S2' | 'S3' | 'S4' | 'S5';
}

export type DeadlineVerdict = 'ON_TIME' | 'LATE_DONE' | 'OVERDUE' | 'IN_PROGRESS' | 'NO_DEADLINE';

export interface RowDeadlineEvaluation {
  verdict: DeadlineVerdict;
  label: string;
  startIso?: string;
  deadlineIso?: string;
  completedIso?: string;
  plannedIntervalDays: number | null;
  actualIntervalDays: number | null;
  delayDays: number; // > 0 => retard (+X j), <= 0 => à temps / en avance
}

export interface ExtractedWorkBoardRow {
  rowId: string;
  date: string;
  zone: string;
  problem: string;
  action: string;
  priority: string;
  rValue: string;
  team: string;
  deadline: string;
  status: string;
  costFcfa: number;
  location: string;
  done: boolean;
  completedAt?: string;
  progressPct: number;
  parsedDate: ParsedBoardDate | null;
  deadlineEval: RowDeadlineEvaluation;
}

export interface AutoPercentResult {
  sheet: WorkBoardSheet;
  globalPercent: number;
  doneCount: number;
  totalCount: number;
  daysComputed: number;
  summaryMessage: string;
}

export interface RecurringProblemStat {
  problem: string;
  count: number;
  sharePct: number;
  machines: string[];
  totalCostFcfa: number;
  avgDelayDays: number;
}

export interface RecurringMachineStat {
  machine: string;
  count: number;
  sharePct: number;
  topProblems: string[];
  totalCostFcfa: number;
  isRecurring: boolean;
}

export interface LocationInterventionStat {
  location: string;
  count: number;
  doneCount: number;
  sharePct: number;
  totalCostFcfa: number;
  topProblems: string[];
}

export interface WorkBoardMonthlyAnalytics {
  monthKey: string;
  monthLabel: string;
  availableMonths: Array<{ monthKey: string; label: string; count: number }>;
  kpis: {
    totalActivities: number;
    doneActivities: number;
    completionRatePct: number;
    onTimeCount: number;
    lateDoneCount: number;
    overdueCount: number;
    punctualRatePct: number;
    avgResolutionDays: number | null;
    totalCostFcfa: number;
    pricedActivitiesCount: number;
    averageTaskCostFcfa: number;
    uniqueLocationsCount: number;
    recurringBreakdownsCount: number;
    recurringMachinesCount: number;
  };
  dailyProgressSeries: Array<{
    day: string;
    avancementPct: number | null;
    taches: number;
    terminees: number;
    coutFcfa: number;
  }>;
  weeklyCostVsProgress: Array<{
    semaine: string;
    avancementPct: number;
    coutFcfa: number;
    coutSharePct: number;
    taches: number;
    terminees: number;
  }>;
  monthlyTrendSeries: Array<{
    monthKey: string;
    label: string;
    avancementPct: number;
    totalTaches: number;
    pannesRecurrentes: number;
    ponctualitePct: number;
    coutFcfa: number;
  }>;
  recurringProblems: RecurringProblemStat[];
  recurringMachines: RecurringMachineStat[];
  locationStats: LocationInterventionStat[];
  deadlineRows: Array<{
    id: string;
    date: string;
    zone: string;
    location: string;
    problem: string;
    team: string;
    deadline: string;
    done: boolean;
    costFcfa: number;
    eval: RowDeadlineEvaluation;
  }>;
}

function normText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normEntityKey(raw: string): string {
  return normText(raw)
    .replace(/[.,;:/\-_'"()]+/g, ' ')
    .replace(/\bh\s+s\b/g, 'hs')
    .replace(/\s+/g, ' ')
    .trim();
}

function weekKeyForDay(day: number): 'S1' | 'S2' | 'S3' | 'S4' | 'S5' {
  if (day <= 7) return 'S1';
  if (day <= 14) return 'S2';
  if (day <= 21) return 'S3';
  if (day <= 28) return 'S4';
  return 'S5';
}

/**
 * Parse souplement une date issue d'un tableau maintenance :
 * - "15-12", "15/12" (utilise l'année du referenceMonthKey ou année courante)
 * - "15-12-26", "15/12/2026"
 * - "2026-12-15"
 */
export function parseWorkBoardDate(raw: string, referenceMonthKey?: string): ParsedBoardDate | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  const refYear =
    referenceMonthKey && /^(\d{4})-\d{2}$/.test(referenceMonthKey)
      ? Number(referenceMonthKey.slice(0, 4))
      : new Date().getFullYear();

  let year = refYear;
  let month = 0;
  let day = 0;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const dmyFull = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
    if (dmyFull) {
      day = Number(dmyFull[1]);
      month = Number(dmyFull[2]);
      const rawY = Number(dmyFull[3]);
      year = rawY < 100 ? 2000 + rawY : rawY;
    } else {
      const dmShort = /^(\d{1,2})[-/.](\d{1,2})$/.exec(s);
      if (dmShort) {
        day = Number(dmShort[1]);
        month = Number(dmShort[2]);
        year = refYear;
      } else {
        return null;
      }
    }
  }

  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return null;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(dt.getTime())) return null;

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return {
    iso: `${year}-${mm}-${dd}`,
    date: dt,
    dayKey: dd,
    monthKey: `${year}-${mm}`,
    weekKey: weekKeyForDay(day),
  };
}

function diffDaysUtc(a: Date, b: Date): number {
  const ms = b.getTime() - a.getTime();
  return Math.round(ms / 86_400_000);
}

function findColumnByKeysOrLabels(
  columns: WorkBoardColumn[],
  keys: string[],
  labelPatterns: RegExp[]
): WorkBoardColumn | undefined {
  for (const k of keys) {
    const found = columns.find((c) => c.key.toLowerCase() === k);
    if (found) return found;
  }
  for (const re of labelPatterns) {
    const found = columns.find((c) => re.test(normText(c.label)));
    if (found) return found;
  }
  return undefined;
}

export function parseNumericCost(raw: string | number | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  const cleaned = String(raw || '')
    .replace(/fcfa|cfa|xof|eur|€|\$/gi, '')
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const val = Number(cleaned);
  return Number.isFinite(val) && val >= 0 ? Math.round(val) : 0;
}

export function isRowMarkedDone(row: WorkBoardRow, statusVal: string): boolean {
  if (row.done) return true;
  const up = String(statusVal || '').trim().toUpperCase();
  return (
    up === 'OK' ||
    up === 'FAIT' ||
    up === 'CLOS' ||
    up === 'TERMINE' ||
    up === 'TERMINÉ' ||
    up === '100%' ||
    up === 'RESOLU' ||
    up === 'RÉSOLU'
  );
}

export function evaluateDeadlineRaw(params: {
  dateStr: string;
  deadlineStr: string;
  done: boolean;
  completedAt?: string;
  referenceMonthKey?: string;
  todayIso?: string;
}): RowDeadlineEvaluation {
  const refMk = params.referenceMonthKey || getCurrentMonthKey();
  const todayIso = params.todayIso || new Date().toISOString().slice(0, 10);
  const startParsed = parseWorkBoardDate(params.dateStr, refMk);
  const deadlineParsed = parseWorkBoardDate(params.deadlineStr, refMk);
  const completedParsed = params.completedAt ? parseWorkBoardDate(params.completedAt, refMk) : null;
  const todayParsed = parseWorkBoardDate(todayIso, refMk);

  const plannedIntervalDays =
    startParsed && deadlineParsed ? Math.max(0, diffDaysUtc(startParsed.date, deadlineParsed.date)) : null;

  if (!deadlineParsed) {
    const actualIntervalDays =
      startParsed && completedParsed ? Math.max(0, diffDaysUtc(startParsed.date, completedParsed.date)) : null;
    return {
      verdict: 'NO_DEADLINE',
      label: params.done ? 'Fait' : 'Sans délai',
      startIso: startParsed?.iso,
      completedIso: completedParsed?.iso,
      plannedIntervalDays,
      actualIntervalDays,
      delayDays: 0,
    };
  }

  if (params.done) {
    const endDate = completedParsed?.date || deadlineParsed.date;
    const delayDays = diffDaysUtc(deadlineParsed.date, endDate);
    const actualIntervalDays = startParsed ? Math.max(0, diffDaysUtc(startParsed.date, endDate)) : null;

    if (delayDays > 0) {
      return {
        verdict: 'LATE_DONE',
        label: `Fait (+${delayDays} j)`,
        startIso: startParsed?.iso,
        deadlineIso: deadlineParsed.iso,
        completedIso: completedParsed?.iso,
        plannedIntervalDays,
        actualIntervalDays,
        delayDays,
      };
    }
    return {
      verdict: 'ON_TIME',
      label: delayDays < 0 ? `Avance (${Math.abs(delayDays)} j)` : 'À temps',
      startIso: startParsed?.iso,
      deadlineIso: deadlineParsed.iso,
      completedIso: completedParsed?.iso,
      plannedIntervalDays,
      actualIntervalDays,
      delayDays,
    };
  }

  // Non terminée : comparer aujourd'hui au délai prévu
  if (todayParsed) {
    const overdueDays = diffDaysUtc(deadlineParsed.date, todayParsed.date);
    if (overdueDays > 0) {
      return {
        verdict: 'OVERDUE',
        label: `Retard +${overdueDays} j`,
        startIso: startParsed?.iso,
        deadlineIso: deadlineParsed.iso,
        plannedIntervalDays,
        actualIntervalDays: startParsed ? Math.max(0, diffDaysUtc(startParsed.date, todayParsed.date)) : null,
        delayDays: overdueDays,
      };
    }
  }

  return {
    verdict: 'IN_PROGRESS',
    label: 'Dans le délai',
    startIso: startParsed?.iso,
    deadlineIso: deadlineParsed.iso,
    plannedIntervalDays,
    actualIntervalDays: null,
    delayDays: 0,
  };
}

export function extractRowStructuredData(
  row: WorkBoardRow,
  sheet: WorkBoardSheet,
  fallbackMonthKey?: string
): ExtractedWorkBoardRow | null {
  // Ignore strictement toute ligne sans contenu métier écrit
  if (!isRowContentFilled(sheet, row)) return null;

  const dateCol = findColumnByKeysOrLabels(sheet.columns, ['date'], [/^date$/]);
  const zoneCol = findColumnByKeysOrLabels(sheet.columns, ['zone'], [/zon|mac|equip|machine|atelier/]);
  const problemCol = findColumnByKeysOrLabels(sheet.columns, ['problem'], [/prob|panne|defaut|anomalie/]);
  const actionCol = findColumnByKeysOrLabels(sheet.columns, ['action'], [/action|tache|travail|intervention/]);
  const pCol = findColumnByKeysOrLabels(sheet.columns, ['p'], [/^p$|priorit|prevu/]);
  const rCol = findColumnByKeysOrLabels(sheet.columns, ['r'], [/^r$|realis|rapport|report/]);
  const teamCol = findColumnByKeysOrLabels(sheet.columns, ['team'], [/equipe|resp|tech|intervenant/]);
  const deadlineCol = findColumnByKeysOrLabels(sheet.columns, ['deadline'], [/delai|echeance|fin|limite/]);
  const sCol = findColumnByKeysOrLabels(sheet.columns, ['s'], [/^s$|satisfait|statut/]);
  const costCol =
    sheet.columns.find((c) => isCostColumn(c)) ||
    findColumnByKeysOrLabels(sheet.columns, ['cost'], [/cout|montant|prix|budget|tarif|fcfa/]);
  const locationCol =
    sheet.columns.find((c) => isLocationColumn(c)) ||
    findColumnByKeysOrLabels(sheet.columns, ['location'], [/lieu|endroit|localisation|adresse|quartier|secteur/]);
  const pctCol = findColumnByKeysOrLabels(sheet.columns, ['pct', 'progress'], [/%|avancement|taux|pourcent/]);

  const date = dateCol ? String(row.cells[dateCol.id] || '').trim() : '';
  const zone = zoneCol ? String(row.cells[zoneCol.id] || '').trim() : '';
  const problem = problemCol ? String(row.cells[problemCol.id] || '').trim() : '';
  const action = actionCol ? String(row.cells[actionCol.id] || '').trim() : '';
  const priority = pCol ? String(row.cells[pCol.id] || '').trim() : '';
  const rValue = rCol ? String(row.cells[rCol.id] || '').trim() : '';
  const team = teamCol ? String(row.cells[teamCol.id] || '').trim() : '';
  const deadline = deadlineCol ? String(row.cells[deadlineCol.id] || '').trim() : '';
  const status = sCol ? String(row.cells[sCol.id] || '').trim() : '';
  const costFromCell = costCol ? parseNumericCost(row.cells[costCol.id]) : 0;
  const costFcfa = costFromCell > 0 ? costFromCell : row.costFcfa || 0;
  const locFromCell = locationCol ? String(row.cells[locationCol.id] || '').trim() : '';
  const location = locFromCell || String(row.location || '').trim();
  const done = isRowMarkedDone(row, status);

  // Calcul du pourcentage de la ligne
  let progressPct = 0;
  if (done) {
    progressPct = 100;
  } else if (pctCol && String(row.cells[pctCol.id] || '').trim()) {
    const rawPct = Number(String(row.cells[pctCol.id]).replace('%', '').replace(',', '.').trim());
    if (Number.isFinite(rawPct)) progressPct = Math.max(0, Math.min(100, Math.round(rawPct)));
  } else {
    const up = status.toUpperCase();
    if (up === 'EC' || up === 'EN COURS' || up === '50%') {
      progressPct = 50;
    } else if (up === 'ATT' || up === 'BLOQ') {
      progressPct = 25;
    } else if (action && team) {
      progressPct = 15;
    }
  }

  const refMk = sheet.monthKey || fallbackMonthKey || getCurrentMonthKey();
  const parsedDate = parseWorkBoardDate(date, refMk) || parseWorkBoardDate(deadline, refMk);
  const deadlineEval = evaluateDeadlineRaw({
    dateStr: date,
    deadlineStr: deadline,
    done,
    completedAt: row.completedAt,
    referenceMonthKey: refMk,
  });

  return {
    rowId: row.id,
    date,
    zone,
    problem,
    action,
    priority,
    rValue,
    team,
    deadline,
    status,
    costFcfa,
    location,
    done,
    completedAt: row.completedAt,
    progressPct,
    parsedDate,
    deadlineEval,
  };
}

/**
 * Bouton « Réfléchir & Calculer % » :
 * Analyse intelligemment toutes les tâches remplies dans le tableau (cases cochées,
 * statuts OK/EC, dates) pour renseigner automatiquement les pourcentages journaliers (01..31),
 * hebdomadaires (S1..S5) et, si présente, la colonne Avancement (%).
 */
export function autoComputeSheetPercentages(sheet: WorkBoardSheet): AutoPercentResult {
  const extracted: ExtractedWorkBoardRow[] = [];
  for (const row of sheet.rows) {
    const item = extractRowStructuredData(row, sheet);
    if (item) extracted.push(item);
  }

  const totalCount = extracted.length;
  const doneCount = extracted.filter((x) => x.done).length;
  const globalPercent =
    totalCount > 0
      ? Math.round(extracted.reduce((acc, x) => acc + x.progressPct, 0) / totalCount)
      : 0;

  const nextDailyTracker: Record<string, string> = {
    ...createEmptyDailyTracker(),
    ...(sheet.dailyTracker || {}),
  };
  const nextWeeklyTracker: Record<string, string> = {
    ...createEmptyWeeklyTracker(),
    ...(sheet.weeklyTracker || {}),
  };

  // Regroupement par jour (01..31) et par semaine (S1..S5)
  const byDay = new Map<string, number[]>();
  const byWeek = new Map<'S1' | 'S2' | 'S3' | 'S4' | 'S5', number[]>();
  const todayDay = String(new Date().getDate()).padStart(2, '0');
  const todayWeek = weekKeyForDay(new Date().getDate());

  for (const item of extracted) {
    const dk = item.parsedDate?.dayKey || todayDay;
    const wk = item.parsedDate?.weekKey || todayWeek;
    const dayArr = byDay.get(dk) || [];
    dayArr.push(item.progressPct);
    byDay.set(dk, dayArr);

    const weekArr = byWeek.get(wk) || [];
    weekArr.push(item.progressPct);
    byWeek.set(wk, weekArr);
  }

  let daysComputed = 0;
  for (const [dk, vals] of byDay.entries()) {
    const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    nextDailyTracker[dk] = `${avg}%`;
    daysComputed += 1;
  }

  for (const [wk, vals] of byWeek.entries()) {
    const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    nextWeeklyTracker[wk] = `${avg}%`;
  }

  // Si le tableau possède une colonne Avancement / %, on la renseigne automatiquement aussi
  const pctCol = findColumnByKeysOrLabels(sheet.columns, ['pct', 'progress'], [/%|avancement|taux|pourcent/]);
  const pctByRowId = new Map(extracted.map((e) => [e.rowId, e.progressPct]));

  const nextRows = pctCol
    ? sheet.rows.map((r) => {
        const pct = pctByRowId.get(r.id);
        if (pct === undefined) return r;
        return {
          ...r,
          cells: {
            ...r.cells,
            [pctCol.id]: `${pct}%`,
          },
        };
      })
    : sheet.rows;

  const updatedSheet: WorkBoardSheet = {
    ...sheet,
    rows: nextRows,
    dailyTracker: sheet.kind === 'daily' || sheet.kind === 'monthly' ? nextDailyTracker : sheet.dailyTracker,
    weeklyTracker: nextWeeklyTracker,
    updatedAt: new Date().toISOString(),
  };

  const summaryMessage =
    totalCount === 0
      ? 'Aucune activité renseignée à calculer pour le moment.'
      : `Calcul automatique terminé : ${globalPercent}% global (${doneCount}/${totalCount} terminées, ${daysComputed} jour(s) renseigné(s)).`;

  return {
    sheet: updatedSheet,
    globalPercent,
    doneCount,
    totalCount,
    daysComputed,
    summaryMessage,
  };
}

/**
 * Consolide automatiquement toutes les activités des tableaux Journaliers et Hebdo
 * dans l'archive mensuelle (`monthlyArchives[targetMonthKey]`) et dans l'onglet
 * "Activités du Mois" (sans jamais perdre les activités archivées précédemment).
 */
export function syncWorkbookToMonthly(
  workbook: WorkBoardsWorkbook,
  explicitMonthKey?: string
): { workbook: WorkBoardsWorkbook; monthKey: string; totalEntries: number } {
  const targetMonthKey = explicitMonthKey || getCurrentMonthKey();
  const existingArchives: Record<string, MonthlyWorkBoardArchive> = {
    ...(workbook.monthlyArchives || {}),
  };

  // Map des archives par mois (initialisée avec l'existant pour préserver l'historique)
  const entriesByMonth = new Map<string, Map<string, MonthlyWorkBoardEntry>>();
  const dailyTrackersByMonth = new Map<string, Record<string, string>>();
  const weeklyTrackersByMonth = new Map<string, Record<string, string>>();

  for (const [mk, arch] of Object.entries(existingArchives)) {
    const map = new Map<string, MonthlyWorkBoardEntry>();
    for (const e of arch.entries || []) {
      map.set(`${e.sourceSheetId}::${e.sourceRowId}`, e);
    }
    entriesByMonth.set(mk, map);
    dailyTrackersByMonth.set(mk, { ...createEmptyDailyTracker(), ...(arch.dailyTracker || {}) });
    weeklyTrackersByMonth.set(mk, { ...createEmptyWeeklyTracker(), ...(arch.weeklyTracker || {}) });
  }

  // Parcourir tous les tableaux daily & weekly et consolider dans leurs mois respectifs
  for (const sheet of workbook.sheets) {
    if (sheet.kind === 'monthly') continue;
    const sheetMonth = sheet.monthKey || targetMonthKey;

    if (sheet.dailyTracker) {
      const mergedDt = { ...(dailyTrackersByMonth.get(sheetMonth) || createEmptyDailyTracker()) };
      for (const [d, v] of Object.entries(sheet.dailyTracker)) {
        if (String(v || '').trim()) mergedDt[d] = String(v).trim();
      }
      dailyTrackersByMonth.set(sheetMonth, mergedDt);
    }
    if (sheet.weeklyTracker) {
      const mergedWt = { ...(weeklyTrackersByMonth.get(sheetMonth) || createEmptyWeeklyTracker()) };
      for (const [w, v] of Object.entries(sheet.weeklyTracker)) {
        if (String(v || '').trim()) mergedWt[w] = String(v).trim();
      }
      weeklyTrackersByMonth.set(sheetMonth, mergedWt);
    }

    for (const row of sheet.rows) {
      const item = extractRowStructuredData(row, sheet, sheetMonth);
      if (!item) continue;
      if (!item.zone && !item.problem && !item.action) continue;

      const rowMonth = item.parsedDate?.monthKey || sheetMonth;
      if (!entriesByMonth.has(rowMonth)) {
        entriesByMonth.set(rowMonth, new Map());
      }
      const mMap = entriesByMonth.get(rowMonth)!;
      const key = `${sheet.id}::${row.id}`;
      mMap.set(key, {
        id: `ment_${sheet.id}_${row.id}`.slice(0, 60),
        sourceSheetId: sheet.id,
        sourceRowId: row.id,
        sourceKind: sheet.kind,
        date: item.date,
        zone: item.zone,
        problem: item.problem,
        action: item.action,
        priority: item.priority,
        rValue: item.rValue,
        team: item.team,
        deadline: item.deadline,
        status: item.status || (item.done ? 'OK' : ''),
        done: item.done,
        completedAt: item.completedAt,
        costFcfa: item.costFcfa,
        ...(item.location ? { location: item.location } : {}),
        monthKey: rowMonth,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  // Aussi inclure les lignes saisies manuellement dans l'onglet mensuel
  const existingMonthlySheet = workbook.sheets.find((s) => s.kind === 'monthly');
  if (existingMonthlySheet) {
    const mSheetMonth = existingMonthlySheet.monthKey || targetMonthKey;
    for (const row of existingMonthlySheet.rows) {
      if (row.sourceSheetId && row.sourceRowId) continue; // déjà gérée par la source
      const item = extractRowStructuredData(row, existingMonthlySheet, mSheetMonth);
      if (!item || (!item.zone && !item.problem && !item.action)) continue;
      const rowMonth = item.parsedDate?.monthKey || mSheetMonth;
      if (!entriesByMonth.has(rowMonth)) entriesByMonth.set(rowMonth, new Map());
      entriesByMonth.get(rowMonth)!.set(`${existingMonthlySheet.id}::${row.id}`, {
        id: `ment_man_${row.id}`.slice(0, 60),
        sourceSheetId: existingMonthlySheet.id,
        sourceRowId: row.id,
        sourceKind: 'monthly',
        date: item.date,
        zone: item.zone,
        problem: item.problem,
        action: item.action,
        priority: item.priority,
        rValue: item.rValue,
        team: item.team,
        deadline: item.deadline,
        status: item.status || (item.done ? 'OK' : ''),
        done: item.done,
        completedAt: item.completedAt,
        costFcfa: item.costFcfa,
        ...(item.location ? { location: item.location } : {}),
        monthKey: rowMonth,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  // Reconstruire monthlyArchives propres
  const nextArchives: Record<string, MonthlyWorkBoardArchive> = { ...existingArchives };
  const allMonthKeys = new Set<string>([
    targetMonthKey,
    ...entriesByMonth.keys(),
    ...dailyTrackersByMonth.keys(),
  ]);

  for (const mk of allMonthKeys) {
    const entries = Array.from(entriesByMonth.get(mk)?.values() || []);
    const dt = dailyTrackersByMonth.get(mk) || createEmptyDailyTracker();
    const wt = weeklyTrackersByMonth.get(mk) || createEmptyWeeklyTracker();

    // Compléter automatiquement les jours/semaines vides depuis les entrées du mois
    const dayBucket = new Map<string, number[]>();
    const weekBucket = new Map<'S1' | 'S2' | 'S3' | 'S4' | 'S5', number[]>();
    for (const e of entries) {
      const p = parseWorkBoardDate(e.date, mk) || parseWorkBoardDate(e.deadline, mk);
      if (!p) continue;
      const pct = e.done ? 100 : e.status.toUpperCase() === 'EC' ? 50 : 0;
      const arr = dayBucket.get(p.dayKey) || [];
      arr.push(pct);
      dayBucket.set(p.dayKey, arr);
      const wArr = weekBucket.get(p.weekKey) || [];
      wArr.push(pct);
      weekBucket.set(p.weekKey, wArr);
    }
    for (const [dk, vals] of dayBucket.entries()) {
      if (!dt[dk]) dt[dk] = `${Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)}%`;
    }
    for (const [wk, vals] of weekBucket.entries()) {
      if (!wt[wk]) wt[wk] = `${Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)}%`;
    }

    nextArchives[mk] = {
      monthKey: mk,
      label: formatMonthKeyFr(mk),
      updatedAt: new Date().toISOString(),
      dailyTracker: dt,
      weeklyTracker: wt,
      entries,
    };
  }

  // Mettre à jour ou créer la feuille "Activités du Mois" pour targetMonthKey
  const activeArchive = nextArchives[targetMonthKey] || {
    monthKey: targetMonthKey,
    label: formatMonthKeyFr(targetMonthKey),
    updatedAt: new Date().toISOString(),
    dailyTracker: createEmptyDailyTracker(),
    weeklyTracker: createEmptyWeeklyTracker(),
    entries: [],
  };

  const baseMonthly =
    existingMonthlySheet || createMonthlyBoardSheet({ monthKey: targetMonthKey });

  const dateCol = findColumnByKeysOrLabels(baseMonthly.columns, ['date'], [/^date$/]);
  const zoneCol = findColumnByKeysOrLabels(baseMonthly.columns, ['zone'], [/zon|mac|equip/]);
  const problemCol = findColumnByKeysOrLabels(baseMonthly.columns, ['problem'], [/prob|panne/]);
  const actionCol = findColumnByKeysOrLabels(baseMonthly.columns, ['action'], [/action|tache/]);
  const pCol = findColumnByKeysOrLabels(baseMonthly.columns, ['p'], [/^p$|priorit/]);
  const rCol = findColumnByKeysOrLabels(baseMonthly.columns, ['r'], [/^r$|rapport|report/]);
  const teamCol = findColumnByKeysOrLabels(baseMonthly.columns, ['team'], [/equipe|resp/]);
  const deadlineCol = findColumnByKeysOrLabels(baseMonthly.columns, ['deadline'], [/delai|echeance/]);
  const costCol = findColumnByKeysOrLabels(baseMonthly.columns, ['cost'], [/cout|prix|montant|fcfa/]);
  const locationCol = baseMonthly.columns.find((c) => isLocationColumn(c));
  const sCol = findColumnByKeysOrLabels(baseMonthly.columns, ['s'], [/^s$|satisfait|statut/]);

  const syncedRows: WorkBoardRow[] = activeArchive.entries.map((entry, idx) => {
    const existingRow = baseMonthly.rows.find(
      (r) => r.sourceSheetId === entry.sourceSheetId && r.sourceRowId === entry.sourceRowId
    );
    const row = existingRow ? { ...existingRow, cells: { ...existingRow.cells } } : createBlankRow(baseMonthly.columns, idx + 1);
    if (dateCol) row.cells[dateCol.id] = entry.date;
    if (zoneCol) row.cells[zoneCol.id] = entry.zone;
    if (problemCol) row.cells[problemCol.id] = entry.problem;
    if (actionCol) row.cells[actionCol.id] = entry.action;
    if (pCol) row.cells[pCol.id] = entry.priority;
    if (rCol) row.cells[rCol.id] = entry.rValue;
    if (teamCol) row.cells[teamCol.id] = entry.team;
    if (deadlineCol) row.cells[deadlineCol.id] = entry.deadline;
    if (costCol && entry.costFcfa > 0) row.cells[costCol.id] = String(entry.costFcfa);
    if (locationCol && entry.location) row.cells[locationCol.id] = entry.location;
    if (sCol) row.cells[sCol.id] = entry.status || (entry.done ? 'OK' : '');
    row.done = entry.done;
    row.completedAt = entry.completedAt;
    row.costFcfa = entry.costFcfa;
    row.location = entry.location;
    row.sourceSheetId = entry.sourceSheetId;
    row.sourceRowId = entry.sourceRowId;
    return row;
  });

  // Compléter avec des lignes vides jusqu'à 10 minimum pour faciliter la saisie directe
  while (syncedRows.length < 10) {
    syncedRows.push(createBlankRow(baseMonthly.columns, syncedRows.length + 1));
  }

  const updatedMonthlySheet = renumberSheetRows({
    ...baseMonthly,
    monthKey: targetMonthKey,
    bannerTitle: `ACTIVITÉS DU MOIS — ${formatMonthKeyFr(targetMonthKey).toUpperCase()}`,
    rightTag: targetMonthKey,
    rows: syncedRows,
    dailyTracker: activeArchive.dailyTracker,
    weeklyTracker: activeArchive.weeklyTracker,
    updatedAt: new Date().toISOString(),
  });

  const nextSheets = existingMonthlySheet
    ? workbook.sheets.map((s) => (s.id === existingMonthlySheet.id ? updatedMonthlySheet : s))
    : [...workbook.sheets, updatedMonthlySheet];

  return {
    workbook: {
      ...workbook,
      sheets: nextSheets,
      monthlyArchives: nextArchives,
    },
    monthKey: targetMonthKey,
    totalEntries: activeArchive.entries.length,
  };
}

/**
 * Calcule toutes les statistiques, courbes mensuelles, pannes récurrentes,
 * machines à pannes répétitives, respect des délais et coûts en fonction des %.
 */
export function computeMonthlyAnalytics(
  workbook: WorkBoardsWorkbook,
  selectedMonthKey: string,
  maintTasks: MaintTask[] = [],
  todayIso?: string
): WorkBoardMonthlyAnalytics {
  // Synchroniser en mémoire (sans muter l'original) pour garantir des chiffres toujours à jour
  const synced = syncWorkbookToMonthly(workbook, selectedMonthKey).workbook;
  const archives = synced.monthlyArchives || {};

  // Enrichir la liste des mois disponibles avec les ordres de travail MaintPro
  const monthCountMap = new Map<string, number>();
  monthCountMap.set(selectedMonthKey, archives[selectedMonthKey]?.entries.length || 0);
  for (const [mk, arch] of Object.entries(archives)) {
    monthCountMap.set(mk, arch.entries.length);
  }
  for (const t of maintTasks) {
    const mk = String(t.scheduledDate || t.createdAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk) && !monthCountMap.has(mk)) {
      monthCountMap.set(mk, 0);
    }
  }

  const availableMonths = Array.from(monthCountMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([mk, count]) => ({
      monthKey: mk,
      label: formatMonthKeyFr(mk),
      count,
    }));

  const currentArchive = archives[selectedMonthKey];
  const entries: MonthlyWorkBoardEntry[] = [...(currentArchive?.entries || [])];

  // Associer les coûts MaintPro si une ligne du tableau n'a pas de coût saisi mais correspond à une machine+problème du même mois
  const monthTasks = maintTasks.filter((t) => String(t.scheduledDate || '').startsWith(selectedMonthKey));
  const taskCostByMachine = new Map<string, number>();
  for (const t of monthTasks) {
    const mKey = normText(t.assetName || '');
    if (mKey && Number(t.estimatedCostFcfa || 0) > 0) {
      taskCostByMachine.set(mKey, (taskCostByMachine.get(mKey) || 0) + Number(t.estimatedCostFcfa || 0));
    }
  }

  // Évaluer chaque entrée (délais, pannes, machines, coûts)
  let doneActivities = 0;
  let onTimeCount = 0;
  let lateDoneCount = 0;
  let overdueCount = 0;
  let totalCostFcfa = 0;
  let pricedActivitiesCount = 0;
  const resolutionDaysList: number[] = [];

  const problemAgg = new Map<
    string,
    { label: string; count: number; machines: Set<string>; cost: number; delays: number[] }
  >();
  const machineAgg = new Map<
    string,
    { label: string; count: number; problems: Map<string, number>; cost: number }
  >();
  const locationAgg = new Map<
    string,
    { label: string; count: number; doneCount: number; problems: Map<string, number>; cost: number }
  >();
  const dayStats = new Map<string, { taches: number; terminees: number; pctSum: number; cout: number }>();
  const weekStats: Record<'S1' | 'S2' | 'S3' | 'S4' | 'S5', { taches: number; terminees: number; pctSum: number; cout: number }> = {
    S1: { taches: 0, terminees: 0, pctSum: 0, cout: 0 },
    S2: { taches: 0, terminees: 0, pctSum: 0, cout: 0 },
    S3: { taches: 0, terminees: 0, pctSum: 0, cout: 0 },
    S4: { taches: 0, terminees: 0, pctSum: 0, cout: 0 },
    S5: { taches: 0, terminees: 0, pctSum: 0, cout: 0 },
  };

  const deadlineRows: WorkBoardMonthlyAnalytics['deadlineRows'] = [];

  for (const entry of entries) {
    const evalRes = evaluateDeadlineRaw({
      dateStr: entry.date,
      deadlineStr: entry.deadline,
      done: entry.done,
      completedAt: entry.completedAt,
      referenceMonthKey: selectedMonthKey,
      todayIso,
    });

    if (entry.done) doneActivities += 1;
    if (evalRes.verdict === 'ON_TIME') onTimeCount += 1;
    if (evalRes.verdict === 'LATE_DONE') lateDoneCount += 1;
    if (evalRes.verdict === 'OVERDUE') overdueCount += 1;
    if (evalRes.actualIntervalDays !== null && entry.done) {
      resolutionDaysList.push(evalRes.actualIntervalDays);
    }

    const rowCost = entry.costFcfa || 0;
    if (rowCost > 0) {
      totalCostFcfa += rowCost;
      pricedActivitiesCount += 1;
    }

    const rowLocation = String(entry.location || '').trim();

    deadlineRows.push({
      id: entry.id,
      date: entry.date,
      zone: entry.zone,
      location: rowLocation,
      problem: entry.problem,
      team: entry.team,
      deadline: entry.deadline,
      done: entry.done,
      costFcfa: rowCost,
      eval: evalRes,
    });

    const pKey = normEntityKey(entry.problem);
    if (pKey && pKey !== 'entretien') {
      const cur = problemAgg.get(pKey) || {
        label: entry.problem.trim(),
        count: 0,
        machines: new Set<string>(),
        cost: 0,
        delays: [],
      };
      cur.count += 1;
      if (entry.zone.trim()) cur.machines.add(entry.zone.trim());
      cur.cost += rowCost;
      if (evalRes.delayDays > 0) cur.delays.push(evalRes.delayDays);
      problemAgg.set(pKey, cur);
    }

    const mKey = normEntityKey(entry.zone);
    if (mKey) {
      const cur = machineAgg.get(mKey) || {
        label: entry.zone.trim(),
        count: 0,
        problems: new Map<string, number>(),
        cost: 0,
      };
      cur.count += 1;
      cur.cost += rowCost;
      if (entry.problem.trim()) {
        const pLbl = entry.problem.trim();
        cur.problems.set(pLbl, (cur.problems.get(pLbl) || 0) + 1);
      }
      machineAgg.set(mKey, cur);
    }

    const locKey = normEntityKey(rowLocation);
    if (locKey) {
      const cur = locationAgg.get(locKey) || {
        label: rowLocation,
        count: 0,
        doneCount: 0,
        problems: new Map<string, number>(),
        cost: 0,
      };
      cur.count += 1;
      if (entry.done) cur.doneCount += 1;
      cur.cost += rowCost;
      if (entry.problem.trim()) {
        const pLbl = entry.problem.trim();
        cur.problems.set(pLbl, (cur.problems.get(pLbl) || 0) + 1);
      }
      locationAgg.set(locKey, cur);
    }

    const parsed = parseWorkBoardDate(entry.date, selectedMonthKey) || parseWorkBoardDate(entry.deadline, selectedMonthKey);
    const dk = parsed?.dayKey || '01';
    const wk = parsed?.weekKey || 'S1';
    const pct = entry.done ? 100 : entry.status.toUpperCase() === 'EC' ? 50 : 0;

    const dCur = dayStats.get(dk) || { taches: 0, terminees: 0, pctSum: 0, cout: 0 };
    dCur.taches += 1;
    if (entry.done) dCur.terminees += 1;
    dCur.pctSum += pct;
    dCur.cout += rowCost;
    dayStats.set(dk, dCur);

    weekStats[wk].taches += 1;
    if (entry.done) weekStats[wk].terminees += 1;
    weekStats[wk].pctSum += pct;
    weekStats[wk].cout += rowCost;
  }

  // Fallback coût global depuis les ordres de travail du mois si le tableau n'a pas encore de coûts renseignés
  if (totalCostFcfa === 0 && monthTasks.length > 0) {
    for (const t of monthTasks) {
      const c = Number(t.estimatedCostFcfa || 0);
      if (c > 0) {
        totalCostFcfa += c;
        const p = parseWorkBoardDate(t.scheduledDate, selectedMonthKey);
        if (p) {
          weekStats[p.weekKey].cout += c;
          const dCur = dayStats.get(p.dayKey) || { taches: 0, terminees: 0, pctSum: 0, cout: 0 };
          dCur.cout += c;
          dayStats.set(p.dayKey, dCur);
        }
      }
    }
  }

  // Série journalière 01..31 : privilégie TOUJOURS le taux réel vérifié des lignes présentes ce jour
  const dailyTracker = currentArchive?.dailyTracker || {};
  const dailyProgressSeries: WorkBoardMonthlyAnalytics['dailyProgressSeries'] = [];
  for (let d = 1; d <= 31; d++) {
    const dk = String(d).padStart(2, '0');
    const st = dayStats.get(dk);
    const rawTracker = String(dailyTracker[dk] || '')
      .replace('%', '')
      .replace(',', '.')
      .trim();
    const trackerNum = rawTracker ? Number(rawTracker) : NaN;
    const computedPct =
      st && st.taches > 0
        ? Math.round(st.pctSum / st.taches)
        : Number.isFinite(trackerNum) && trackerNum >= 0 && trackerNum <= 100
        ? Math.round(trackerNum)
        : null;

    dailyProgressSeries.push({
      day: dk,
      avancementPct: computedPct,
      taches: st?.taches || 0,
      terminees: st?.terminees || 0,
      coutFcfa: st?.cout || 0,
    });
  }

  // Série hebdomadaire Coûts en fonction des pourcentages (S1..S5) : privilégie les données réelles vérifiées
  const weeklyTracker = currentArchive?.weeklyTracker || {};
  const weeklyCostVsProgress: WorkBoardMonthlyAnalytics['weeklyCostVsProgress'] = (
    ['S1', 'S2', 'S3', 'S4', 'S5'] as const
  ).map((wk) => {
    const st = weekStats[wk];
    const rawW = String(weeklyTracker[wk] || '')
      .replace('%', '')
      .replace(',', '.')
      .trim();
    const parsedW = rawW ? Number(rawW) : NaN;
    const pct =
      st.taches > 0
        ? Math.round(st.pctSum / st.taches)
        : Number.isFinite(parsedW) && parsedW >= 0 && parsedW <= 100
        ? Math.round(parsedW)
        : 0;
    const coutSharePct = totalCostFcfa > 0 ? Math.round((st.cout / totalCostFcfa) * 100) : 0;
    return {
      semaine: wk,
      avancementPct: pct,
      coutFcfa: st.cout,
      coutSharePct,
      taches: st.taches,
      terminees: st.terminees,
    };
  });

  // Top pannes récurrentes
  const totalProbEvents = Array.from(problemAgg.values()).reduce((s, p) => s + p.count, 0) || 1;
  const recurringProblems: RecurringProblemStat[] = Array.from(problemAgg.values())
    .sort((a, b) => b.count - a.count || b.cost - a.cost)
    .slice(0, 10)
    .map((p) => ({
      problem: p.label,
      count: p.count,
      sharePct: Math.round((p.count / totalProbEvents) * 100),
      machines: Array.from(p.machines).slice(0, 4),
      totalCostFcfa: p.cost,
      avgDelayDays:
        p.delays.length > 0
          ? Math.round((p.delays.reduce((a, b) => a + b, 0) / p.delays.length) * 10) / 10
          : 0,
    }));

  // Top machines à pannes répétitives
  const totalMachEvents = Array.from(machineAgg.values()).reduce((s, m) => s + m.count, 0) || 1;
  const recurringMachines: RecurringMachineStat[] = Array.from(machineAgg.values())
    .sort((a, b) => b.count - a.count || b.cost - a.cost)
    .slice(0, 10)
    .map((m) => {
      const topProbs = Array.from(m.problems.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([lbl, cnt]) => (cnt > 1 ? `${lbl} (×${cnt})` : lbl));
      const fallbackCost = m.cost > 0 ? m.cost : taskCostByMachine.get(normText(m.label)) || 0;
      return {
        machine: m.label,
        count: m.count,
        sharePct: Math.round((m.count / totalMachEvents) * 100),
        topProblems: topProbs,
        totalCostFcfa: fallbackCost,
        isRecurring: m.count >= 2,
      };
    });

  // Répartition par Lieu / Zone d'intervention (colonne optionnelle LIEU / ZONE)
  const totalLocEvents = Array.from(locationAgg.values()).reduce((s, l) => s + l.count, 0) || 1;
  const locationStats: LocationInterventionStat[] = Array.from(locationAgg.values())
    .sort((a, b) => b.count - a.count || b.cost - a.cost)
    .slice(0, 12)
    .map((loc) => ({
      location: loc.label,
      count: loc.count,
      doneCount: loc.doneCount,
      sharePct: Math.round((loc.count / totalLocEvents) * 100),
      totalCostFcfa: loc.cost,
      topProblems: Array.from(loc.problems.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([lbl, cnt]) => (cnt > 1 ? `${lbl} (×${cnt})` : lbl)),
    }));

  // Tendance multi-mois (jusqu'aux 12 derniers mois triés chronologiquement)
  const monthlyTrendSeries: WorkBoardMonthlyAnalytics['monthlyTrendSeries'] = availableMonths
    .slice(0, 12)
    .reverse()
    .map(({ monthKey: mk, label }) => {
      const arch = archives[mk];
      const mEntries = arch?.entries || [];
      const mDone = mEntries.filter((e) => e.done).length;
      const mCost = mEntries.reduce((s, e) => s + (e.costFcfa || 0), 0);
      const trackerVals = Object.values(arch?.dailyTracker || {})
        .map((v) => Number(String(v || '').replace('%', '').replace(',', '.').trim()))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
      const avgPct =
        trackerVals.length > 0
          ? Math.round(trackerVals.reduce((a, b) => a + b, 0) / trackerVals.length)
          : mEntries.length > 0
          ? Math.round((mDone / mEntries.length) * 100)
          : 0;

      const pCounts = new Map<string, number>();
      let mOnTime = 0;
      let mWithDeadline = 0;
      for (const e of mEntries) {
        const pk = normText(e.problem);
        if (pk) pCounts.set(pk, (pCounts.get(pk) || 0) + 1);
        const ev = evaluateDeadlineRaw({
          dateStr: e.date,
          deadlineStr: e.deadline,
          done: e.done,
          completedAt: e.completedAt,
          referenceMonthKey: mk,
        });
        if (ev.verdict !== 'NO_DEADLINE') {
          mWithDeadline += 1;
          if (ev.verdict === 'ON_TIME') mOnTime += 1;
        }
      }
      const pannesRecurrentes = Array.from(pCounts.values()).filter((c) => c >= 2).length;
      const ponctualitePct = mWithDeadline > 0 ? Math.round((mOnTime / mWithDeadline) * 100) : 100;

      return {
        monthKey: mk,
        label: label.replace(/^([A-Za-zéèêûîôàç]{3})[a-zéèêûîôàç]*\s+(\d{4})$/i, '$1 $2'),
        avancementPct: avgPct,
        totalTaches: mEntries.length,
        pannesRecurrentes,
        ponctualitePct,
        coutFcfa: mCost,
      };
    });

  const totalActivities = entries.length;
  const filledDayPcts = dailyProgressSeries
    .map((d) => d.avancementPct)
    .filter((v): v is number => v !== null);
  const completionRatePct =
    totalActivities > 0
      ? Math.round((doneActivities / totalActivities) * 100)
      : filledDayPcts.length > 0
      ? Math.round(filledDayPcts.reduce((a, b) => a + b, 0) / filledDayPcts.length)
      : 0;

  const deadlineEvaluatedCount = onTimeCount + lateDoneCount + overdueCount;
  const punctualRatePct =
    deadlineEvaluatedCount > 0 ? Math.round((onTimeCount / deadlineEvaluatedCount) * 100) : 100;
  const avgResolutionDays =
    resolutionDaysList.length > 0
      ? Math.round(
          (resolutionDaysList.reduce((a, b) => a + b, 0) / resolutionDaysList.length) * 10
        ) / 10
      : null;

  return {
    monthKey: selectedMonthKey,
    monthLabel: formatMonthKeyFr(selectedMonthKey),
    availableMonths,
    kpis: {
      totalActivities,
      doneActivities,
      completionRatePct,
      onTimeCount,
      lateDoneCount,
      overdueCount,
      punctualRatePct,
      avgResolutionDays,
      totalCostFcfa,
      pricedActivitiesCount,
      averageTaskCostFcfa:
        pricedActivitiesCount > 0 ? Math.round(totalCostFcfa / pricedActivitiesCount) : 0,
      uniqueLocationsCount: locationAgg.size,
      recurringBreakdownsCount: recurringProblems.filter((p) => p.count >= 2).length,
      recurringMachinesCount: recurringMachines.filter((m) => m.isRecurring).length,
    },
    dailyProgressSeries,
    weeklyCostVsProgress,
    monthlyTrendSeries,
    recurringProblems,
    recurringMachines,
    locationStats,
    deadlineRows,
  };
}

// ============================================================================
// AUDIT & CORRECTION INTELLIGENTE DES DONNÉES AVANT AFFICHAGE DES GRAPHIQUES
// ============================================================================

export interface WorkBoardAuditIssue {
  id: string;
  severity: 'warn' | 'error';
  sheetId: string;
  sheetLabel: string;
  rowNumber?: number;
  title: string;
  detail: string;
  autoFixable: boolean;
}

export interface WorkBoardDataAuditReport {
  verifiedRowsCount: number;
  scorePct: number;
  issues: WorkBoardAuditIssue[];
  fixableCount: number;
}

/**
 * Analyse les tableaux pour détecter les erreurs de saisie susceptibles de fausser
 * les courbes : lignes vides marquées OK, priorités en doublon, délais antérieurs à la date,
 * dates illisibles, ou pourcentages manuels décalés par rapport aux tâches réellement terminées.
 */
export function auditWorkBoardData(
  workbook: WorkBoardsWorkbook,
  selectedMonthKey?: string
): WorkBoardDataAuditReport {
  const issues: WorkBoardAuditIssue[] = [];
  let verifiedRowsCount = 0;

  for (const sheet of workbook.sheets) {
    if (sheet.kind === 'monthly') continue;
    const pCol = sheet.columns.find((c) => isPriorityColumn(c));
    const sCol = sheet.columns.find((c) => isStatusColumn(c));
    const dateCol = findColumnByKeysOrLabels(sheet.columns, ['date'], [/^date$/]);
    const deadlineCol = findColumnByKeysOrLabels(sheet.columns, ['deadline'], [/delai|echeance/]);
    const seenPriorities = new Map<number, number>();
    const refMk = sheet.monthKey || selectedMonthKey || getCurrentMonthKey();

    sheet.rows.forEach((row, idx) => {
      const rowNum = idx + 1;
      const filled = isRowContentFilled(sheet, row);
      const sVal = sCol ? String(row.cells[sCol.id] || '').trim().toUpperCase() : '';
      const markedOk = Boolean(row.done || sVal === 'OK' || sVal === 'FAIT' || sVal === 'CLOS');

      if (!filled) {
        if (markedOk) {
          issues.push({
            id: `empty_ok_${sheet.id}_${row.id}`,
            severity: 'error',
            sheetId: sheet.id,
            sheetLabel: sheet.tabLabel,
            rowNumber: rowNum,
            title: `Ligne ${rowNum} vide cochée OK`,
            detail: `La ligne ${rowNum} de « ${sheet.tabLabel} » est vide mais marquée OK. Elle est ignorée des courbes.`,
            autoFixable: true,
          });
        }
        return;
      }

      verifiedRowsCount += 1;

      if (pCol) {
        const rank = parsePriorityRank(row.cells[pCol.id]);
        if (rank !== null) {
          const firstRow = seenPriorities.get(rank);
          if (firstRow !== undefined) {
            issues.push({
              id: `dup_prio_${sheet.id}_${row.id}`,
              severity: 'warn',
              sheetId: sheet.id,
              sheetLabel: sheet.tabLabel,
              rowNumber: rowNum,
              title: `Priorité ${rank} en doublon`,
              detail: `« ${sheet.tabLabel} » : la priorité ${rank} figure sur les lignes ${firstRow} et ${rowNum}.`,
              autoFixable: true,
            });
          } else {
            seenPriorities.set(rank, rowNum);
          }
        }
      }

      const dRaw = dateCol ? String(row.cells[dateCol.id] || '').trim() : '';
      const dlRaw = deadlineCol ? String(row.cells[deadlineCol.id] || '').trim() : '';
      const dParsed = dRaw ? parseWorkBoardDate(dRaw, refMk) : null;
      const dlParsed = dlRaw ? parseWorkBoardDate(dlRaw, refMk) : null;

      if (dRaw && !dParsed) {
        issues.push({
          id: `bad_date_${sheet.id}_${row.id}`,
          severity: 'warn',
          sheetId: sheet.id,
          sheetLabel: sheet.tabLabel,
          rowNumber: rowNum,
          title: `Format de date inhabituel (ligne ${rowNum})`,
          detail: `Date « ${dRaw} » difficile à lire dans « ${sheet.tabLabel} » (format recommandé : JJ-MM).`,
          autoFixable: false,
        });
      }
      if (dlRaw && !dlParsed) {
        issues.push({
          id: `bad_dl_${sheet.id}_${row.id}`,
          severity: 'warn',
          sheetId: sheet.id,
          sheetLabel: sheet.tabLabel,
          rowNumber: rowNum,
          title: `Format de délai inhabituel (ligne ${rowNum})`,
          detail: `Délai « ${dlRaw} » difficile à lire dans « ${sheet.tabLabel} » (format recommandé : JJ-MM).`,
          autoFixable: false,
        });
      }
      if (dParsed && dlParsed && dlParsed.date.getTime() < dParsed.date.getTime()) {
        issues.push({
          id: `inv_dl_${sheet.id}_${row.id}`,
          severity: 'error',
          sheetId: sheet.id,
          sheetLabel: sheet.tabLabel,
          rowNumber: rowNum,
          title: `Délai antérieur à la date (ligne ${rowNum})`,
          detail: `Dans « ${sheet.tabLabel} », le délai (${dlRaw}) précède la date de début (${dRaw}).`,
          autoFixable: false,
        });
      }
    });

    // Vérifier l'écart entre le tracker manuel et le taux réel calculé
    if (sheet.kind === 'daily' && sheet.dailyTracker) {
      const computed = autoComputeSheetPercentages(sheet);
      let mismatchedDays = 0;
      for (const [dk, realVal] of Object.entries(computed.sheet.dailyTracker || {})) {
        const manualRaw = String(sheet.dailyTracker[dk] || '').trim();
        if (manualRaw && realVal && manualRaw !== realVal) {
          mismatchedDays += 1;
        }
      }
      if (mismatchedDays > 0) {
        issues.push({
          id: `pct_drift_${sheet.id}`,
          severity: 'warn',
          sheetId: sheet.id,
          sheetLabel: sheet.tabLabel,
          title: `Pourcentages décalés sur ${mismatchedDays} jour(s)`,
          detail: `Des taux saisis dans la bande 01→31 de « ${sheet.tabLabel} » diffèrent des tâches réellement cochées OK. Les graphiques utilisent déjà les vraies valeurs.`,
          autoFixable: true,
        });
      }
    }
  }

  const fixableCount = issues.filter((i) => i.autoFixable).length;
  const penalty = issues.reduce((acc, i) => acc + (i.severity === 'error' ? 14 : 7), 0);
  const scorePct = Math.max(25, 100 - penalty);

  return {
    verifiedRowsCount,
    scorePct,
    issues,
    fixableCount,
  };
}

/**
 * Corrige automatiquement les anomalies sûres (lignes vides cochées OK, doublons de priorités,
 * synchronisation des % journaliers/hebdo et consolidation mensuelle).
 */
export function autoFixWorkBoardAnomalies(
  workbook: WorkBoardsWorkbook,
  selectedMonthKey?: string
): { workbook: WorkBoardsWorkbook; fixedCount: number } {
  let fixedCount = 0;

  const cleanedSheets = workbook.sheets.map((sheet) => {
    if (sheet.kind === 'monthly') return sheet;
    const pCol = sheet.columns.find((c) => isPriorityColumn(c));
    const sCol = sheet.columns.find((c) => isStatusColumn(c));
    const usedPrios = new Set<number>();

    const nextRows = sheet.rows.map((row) => {
      const filled = isRowContentFilled(sheet, row);
      const nextCells = { ...row.cells };
      let nextDone = Boolean(row.done);
      let nextCompletedAt = row.completedAt;

      if (!filled) {
        if (nextDone || (sCol && String(nextCells[sCol.id] || '').trim())) {
          fixedCount += 1;
          nextDone = false;
          nextCompletedAt = undefined;
          if (sCol) nextCells[sCol.id] = '';
        }
        return { ...row, done: nextDone, completedAt: nextCompletedAt, cells: nextCells };
      }

      // Résoudre les doublons de priorité en décalant au prochain numéro libre
      if (pCol) {
        const rank = parsePriorityRank(nextCells[pCol.id]);
        if (rank !== null) {
          if (usedPrios.has(rank)) {
            let candidate = rank + 1;
            while (usedPrios.has(candidate)) candidate++;
            nextCells[pCol.id] = String(candidate);
            usedPrios.add(candidate);
            fixedCount += 1;
          } else {
            usedPrios.add(rank);
          }
        }
      }

      // Aligner SATISFAIT (OK / S) et done
      if (sCol) {
        const sVal = String(nextCells[sCol.id] || '').trim().toUpperCase();
        const isOkText = sVal === 'OK' || sVal === 'FAIT' || sVal === 'CLOS';
        if (nextDone && !isOkText) {
          nextCells[sCol.id] = 'OK';
          fixedCount += 1;
        } else if (!nextDone && isOkText) {
          nextDone = true;
          nextCompletedAt = nextCompletedAt || new Date().toISOString().slice(0, 10);
          fixedCount += 1;
        }
      }

      return { ...row, done: nextDone, completedAt: nextCompletedAt, cells: nextCells };
    });

    const recomputed = autoComputeSheetPercentages({
      ...sheet,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    });
    const prevDaily = sheet.dailyTracker || {};
    const nextDaily = recomputed.sheet.dailyTracker || {};
    let trackerChanged = false;
    for (const [k, v] of Object.entries(nextDaily)) {
      if (v && String(prevDaily[k] || '').trim() !== String(v).trim()) {
        trackerChanged = true;
        break;
      }
    }
    if (!trackerChanged) {
      const prevWeekly = sheet.weeklyTracker || {};
      const nextWeekly = recomputed.sheet.weeklyTracker || {};
      for (const [k, v] of Object.entries(nextWeekly)) {
        if (v && String(prevWeekly[k] || '').trim() !== String(v).trim()) {
          trackerChanged = true;
          break;
        }
      }
    }
    if (trackerChanged) fixedCount += 1;
    return recomputed.sheet;
  });

  const synced = syncWorkbookToMonthly(
    { ...workbook, sheets: cleanedSheets },
    selectedMonthKey || getCurrentMonthKey()
  ).workbook;

  return { workbook: synced, fixedCount };
}
