import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addColumnToSheet,
  createDailyBoardSheet,
  createDefaultWorkbook,
  deleteColumnFromSheet,
  sanitizeLoadedWorkbook,
  setUniquePriorityInSheet,
  sortSheetRowsByPriority,
  toggleRowDoneInSheet,
  toggleSheetDoneColumn,
  updateCellValueInSheet,
} from '../src/components/maintpro/workBoardsTypes';
import {
  auditWorkBoardData,
  autoComputeSheetPercentages,
  autoFixWorkBoardAnomalies,
  computeMonthlyAnalytics,
  evaluateDeadlineRaw,
  parseWorkBoardDate,
  syncWorkbookToMonthly,
} from '../src/components/maintpro/workBoardsAnalytics';
import {
  sanitizeProposedMaintActions,
  sanitizeWorkboardPayload,
} from '../worker/src/maintProSecurity';

test('1. Protected task checkbox column: toggles done/S=OK, controlled only by toggleSheetDoneColumn, cannot be deleted by deleteColumnFromSheet', () => {
  let sheet = createDailyBoardSheet({ withSampleData: false, rowCount: 3 });
  assert.equal(sheet.showDoneColumn, true);

  const row1 = sheet.rows[0];
  sheet = updateCellValueInSheet(sheet, row1.id, 'col_problem', 'Palan HS');
  sheet = toggleRowDoneInSheet(sheet, row1.id);
  assert.equal(sheet.rows[0].done, true);
  assert.equal(sheet.rows[0].cells.col_s, 'OK');
  assert.match(String(sheet.rows[0].completedAt || ''), /^\d{4}-\d{2}-\d{2}$/);

  // Untoggle clears S=OK and completedAt
  sheet = toggleRowDoneInSheet(sheet, row1.id, false);
  assert.equal(sheet.rows[0].done, false);
  assert.equal(sheet.rows[0].cells.col_s, '');
  assert.equal(sheet.rows[0].completedAt, undefined);

  // deleteColumnFromSheet cannot remove N° nor affect showDoneColumn
  const afterDeleteNum = deleteColumnFromSheet(sheet, 'col_num');
  assert.equal(afterDeleteNum.columns.length, sheet.columns.length);
  assert.equal(afterDeleteNum.showDoneColumn, true);

  // Only dedicated top toggle hides/shows the protected checkbox column
  const hidden = toggleSheetDoneColumn(sheet, false);
  assert.equal(hidden.showDoneColumn, false);
  const shown = toggleSheetDoneColumn(hidden, true);
  assert.equal(shown.showDoneColumn, true);
});

test('2. Deadline & interval evaluation: ON_TIME, LATE_DONE (+X j), OVERDUE, planned vs actual interval', () => {
  // Done on time (started 10-12, deadline 15-12, completed 14-12 => planned 5j, actual 4j, delay -1j)
  const onTime = evaluateDeadlineRaw({
    dateStr: '10-12',
    deadlineStr: '15-12',
    done: true,
    completedAt: '2026-12-14',
    referenceMonthKey: '2026-12',
    todayIso: '2026-12-20',
  });
  assert.equal(onTime.verdict, 'ON_TIME');
  assert.equal(onTime.plannedIntervalDays, 5);
  assert.equal(onTime.actualIntervalDays, 4);
  assert.ok(onTime.delayDays <= 0);

  // Done late (started 10-12, deadline 12-12, completed 15-12 => +3 j)
  const lateDone = evaluateDeadlineRaw({
    dateStr: '10-12',
    deadlineStr: '12-12',
    done: true,
    completedAt: '2026-12-15',
    referenceMonthKey: '2026-12',
    todayIso: '2026-12-20',
  });
  assert.equal(lateDone.verdict, 'LATE_DONE');
  assert.equal(lateDone.delayDays, 3);
  assert.match(lateDone.label, /\+3\s*j/);

  // Overdue not done (deadline 15-12, today 20-12 => +5 j)
  const overdue = evaluateDeadlineRaw({
    dateStr: '10-12',
    deadlineStr: '15-12',
    done: false,
    referenceMonthKey: '2026-12',
    todayIso: '2026-12-20',
  });
  assert.equal(overdue.verdict, 'OVERDUE');
  assert.equal(overdue.delayDays, 5);

  const parsed = parseWorkBoardDate('15-12', '2026-12');
  assert.equal(parsed?.iso, '2026-12-15');
  assert.equal(parsed?.weekKey, 'S3');
});

test('3. Auto percentage engine: computes daily (01..31), weekly (S1..S5), and custom % column', () => {
  let sheet = createDailyBoardSheet({ withSampleData: false, rowCount: 4 });
  sheet.monthKey = '2026-12';
  const added = addColumnToSheet(sheet, 'Avancement %');
  sheet = added.sheet;
  const pctColId = added.newColId;

  // Day 05: 2 tasks -> 1 done (100%), 1 EC (50%) => day 05 = 75%
  sheet = updateCellValueInSheet(sheet, sheet.rows[0].id, 'col_date', '05-12');
  sheet = updateCellValueInSheet(sheet, sheet.rows[0].id, 'col_zone', 'Schnell 2');
  sheet = updateCellValueInSheet(sheet, sheet.rows[0].id, 'col_problem', 'Palan HS');
  sheet = toggleRowDoneInSheet(sheet, sheet.rows[0].id, true);

  sheet = updateCellValueInSheet(sheet, sheet.rows[1].id, 'col_date', '05-12');
  sheet = updateCellValueInSheet(sheet, sheet.rows[1].id, 'col_zone', 'DEM 3');
  sheet = updateCellValueInSheet(sheet, sheet.rows[1].id, 'col_problem', 'Fuite huile');
  sheet = updateCellValueInSheet(sheet, sheet.rows[1].id, 'col_s', 'EC');

  // Day 18: 1 task done => day 18 = 100%
  sheet = updateCellValueInSheet(sheet, sheet.rows[2].id, 'col_date', '18-12');
  sheet = updateCellValueInSheet(sheet, sheet.rows[2].id, 'col_zone', 'Schnell 2');
  sheet = updateCellValueInSheet(sheet, sheet.rows[2].id, 'col_problem', 'Palan HS');
  sheet = toggleRowDoneInSheet(sheet, sheet.rows[2].id, true);

  const res = autoComputeSheetPercentages(sheet);
  assert.equal(res.totalCount, 3);
  assert.equal(res.doneCount, 2);
  assert.equal(res.sheet.dailyTracker?.['05'], '75%');
  assert.equal(res.sheet.dailyTracker?.['18'], '100%');
  assert.equal(res.sheet.weeklyTracker?.S1, '75%');
  assert.equal(res.sheet.weeklyTracker?.S3, '100%');
  assert.equal(res.sheet.rows[0].cells[pctColId], '100%');
  assert.equal(res.sheet.rows[1].cells[pctColId], '50%');
  assert.equal(res.sheet.rows[2].cells[pctColId], '100%');
});

test('4. Monthly consolidation & analytics: recurring breakdowns, recurring machines, costs vs %, multi-month archives', () => {
  const wb = createDefaultWorkbook(false);
  const daily = wb.sheets.find((s) => s.kind === 'daily')!;
  daily.monthKey = '2026-12';

  // Populate 3 rows across December (2 recurring "Palan HS" on "Schnell 2", 1 "Fuite air" on "Compresseur")
  daily.rows[0].cells.col_date = '04-12';
  daily.rows[0].cells.col_zone = 'Schnell 2';
  daily.rows[0].cells.col_problem = 'Palan HS';
  daily.rows[0].cells.col_action = 'Remplacer câble';
  daily.rows[0].cells.col_deadline = '05-12';
  daily.rows[0].done = true;
  daily.rows[0].completedAt = '2026-12-05';
  daily.rows[0].costFcfa = 45000;

  daily.rows[1].cells.col_date = '12-12';
  daily.rows[1].cells.col_zone = 'Schnell 2';
  daily.rows[1].cells.col_problem = 'Palan HS';
  daily.rows[1].cells.col_action = 'Réparer moteur palan';
  daily.rows[1].cells.col_deadline = '13-12';
  daily.rows[1].done = true;
  daily.rows[1].completedAt = '2026-12-15'; // +2j late
  daily.rows[1].costFcfa = 60000;

  daily.rows[2].cells.col_date = '18-12';
  daily.rows[2].cells.col_zone = 'Compresseur';
  daily.rows[2].cells.col_problem = 'Fuite air';
  daily.rows[2].cells.col_action = 'Joint torique';
  daily.rows[2].cells.col_deadline = '20-12';
  daily.rows[2].done = false;
  daily.rows[2].costFcfa = 15000;

  const consolidated = syncWorkbookToMonthly(wb, '2026-12').workbook;
  const monthlySheet = consolidated.sheets.find((s) => s.kind === 'monthly');
  assert.ok(monthlySheet, 'Monthly consolidated sheet must exist');
  assert.ok(consolidated.monthlyArchives?.['2026-12'], 'Monthly archive 2026-12 must be populated');
  assert.equal(consolidated.monthlyArchives?.['2026-12'].entries.length, 3);

  const analytics = computeMonthlyAnalytics(consolidated, '2026-12', [], '2026-12-19');
  assert.equal(analytics.kpis.totalActivities, 3);
  assert.equal(analytics.kpis.doneActivities, 2);
  assert.equal(analytics.kpis.totalCostFcfa, 120000);
  assert.equal(analytics.kpis.onTimeCount, 1);
  assert.equal(analytics.kpis.lateDoneCount, 1);
  assert.equal(analytics.recurringProblems[0].problem, 'Palan HS');
  assert.equal(analytics.recurringProblems[0].count, 2);
  assert.equal(analytics.recurringMachines[0].machine, 'Schnell 2');
  assert.equal(analytics.recurringMachines[0].count, 2);
  assert.equal(analytics.recurringMachines[0].isRecurring, true);
  assert.equal(analytics.weeklyCostVsProgress.length, 5);
});

test('5. Backend sanitizeWorkboardPayload preserves monthly sheets, done, costs, weeklyTracker, monthlyArchives & blocks prototype pollution', () => {
  const wb = createDefaultWorkbook(false);
  const daily = wb.sheets[0];
  daily.monthKey = '2026-12';
  daily.rows[0].cells.col_date = '15-12';
  daily.rows[0].cells.col_zone = 'DEM 3';
  daily.rows[0].cells.col_problem = 'Savonnière HS';
  daily.rows[0].done = true;
  daily.rows[0].completedAt = '2026-12-15';
  daily.rows[0].costFcfa = 32500;
  daily.rows[0].rowBg = '#dcfce7';
  const synced = syncWorkbookToMonthly(wb, '2026-12').workbook;

  // Inject malicious fields to ensure sanitizer strips them
  const rawPayload: any = JSON.parse(JSON.stringify(synced));
  rawPayload.sheets[0].rows[0].rowBg = 'javascript:alert(1)';
  rawPayload.monthlyArchives['__proto__'] = { polluted: true };

  const res = sanitizeWorkboardPayload(rawPayload);
  assert.equal(res.ok, true);
  const cleanDaily = res.workbook.sheets.find((s: any) => s.kind === 'daily');
  const cleanMonthly = res.workbook.sheets.find((s: any) => s.kind === 'monthly');
  assert.ok(cleanMonthly, 'monthly sheet kind must be preserved');
  assert.equal(cleanDaily.showDoneColumn, true);
  assert.equal(cleanDaily.monthKey, '2026-12');
  assert.equal(cleanDaily.rows[0].done, true);
  assert.equal(cleanDaily.rows[0].completedAt, '2026-12-15');
  assert.equal(cleanDaily.rows[0].costFcfa, 32500);
  assert.equal(cleanDaily.rows[0].rowBg, undefined, 'Invalid hex rowBg must be stripped');
  assert.ok(res.workbook.monthlyArchives?.['2026-12'], 'monthlyArchives must be preserved');
  assert.equal(Object.prototype.hasOwnProperty.call(res.workbook.monthlyArchives, '__proto__'), false);
});

test('6. Backend sanitizeProposedMaintActions validates all 6 workboard AI actions and rejects destructive types', () => {
  const actions = sanitizeProposedMaintActions([
    {
      type: 'CREATE_WORKBOARD_SHEET',
      payload: { title: 'Suivi Décembre', kind: 'monthly', monthKey: '2026-12', columns: ['N°', 'Machine', 'Panne'], rows: [['1', 'Schnell 2', 'Palan HS']] },
    },
    {
      type: 'ADD_WORKBOARD_ROWS',
      payload: {
        sheetName: 'Travaux Journaliers',
        syncToMonth: true,
        rows: [{ DATE: '15-12', 'ZON./MAC.': 'DEM 3', PROBLEME: 'Palan HS', done: true, costFcfa: 25000, rowBg: '#dcfce7' }],
      },
    },
    {
      type: 'UPDATE_WORKBOARD_CELLS',
      payload: {
        sheetName: 'Travaux Journaliers',
        updates: [{ rowNumber: 1, done: true, costFcfa: 30000, cells: { S: 'OK', ACTION: 'Réparé' } }],
      },
    },
    {
      type: 'FORMAT_WORKBOARD',
      payload: {
        sheetName: 'Travaux Journaliers',
        target: 'row',
        rowNumber: 1,
        style: { bold: true, color: '#dc2626', bgColor: '#fee2e2', fontSize: 13 },
        height: 46,
      },
    },
    {
      type: 'ADD_WORKBOARD_COLUMN',
      payload: { sheetName: 'Travaux Journaliers', label: 'COÛT (FCFA)', width: 120, headerColor: '#1d4ed8' },
    },
    {
      type: 'SYNC_WORKBOARD_MONTH',
      payload: { monthKey: '2026-12', autoComputePercentages: true },
    },
    {
      type: 'DELETE_WORKBOARD_SHEET',
      payload: { sheetName: 'Travaux Journaliers' },
    },
  ]);

  assert.equal(actions.length, 6, 'All 6 safe workboard actions accepted; destructive DELETE_WORKBOARD_SHEET rejected');
  assert.deepEqual(
    actions.map((a) => a.type),
    [
      'CREATE_WORKBOARD_SHEET',
      'ADD_WORKBOARD_ROWS',
      'UPDATE_WORKBOARD_CELLS',
      'FORMAT_WORKBOARD',
      'ADD_WORKBOARD_COLUMN',
      'SYNC_WORKBOARD_MONTH',
    ]
  );
  assert.equal(actions[1].payload.rows[0].done, true);
  assert.equal(actions[1].payload.rows[0].costFcfa, 25000);
  assert.equal(actions[1].payload.rows[0].rowBg, '#dcfce7');
});

test('7. Clear French column headers & legacy migration: E/P/R/S upgraded to explicit headers + SATISFAIT protected from deletion', () => {
  const sheet = createDailyBoardSheet({ withSampleData: false, rowCount: 3 });
  const labels = sheet.columns.map((c) => c.label);
  assert.ok(labels.includes('ÉTAT MACHINE (E)'), 'Must label E clearly');
  assert.ok(labels.includes('PRIORITÉ (P)'), 'Must label P clearly');
  assert.ok(labels.includes('RAPPORTER (R)'), 'Must label R clearly');
  assert.ok(labels.includes('SATISFAIT (OK / S)'), 'Must label S clearly');

  // Cannot delete SATISFAIT (OK / S) column via deleteColumnFromSheet
  const afterDelS = deleteColumnFromSheet(sheet, 'col_s');
  assert.equal(afterDelS.columns.length, sheet.columns.length);

  // Legacy saved workbook with E/P/R/S headers and no monthly sheet gets upgraded automatically
  const legacyRaw: any = {
    version: 1,
    activeSheetId: 'legacy_daily',
    updatedAt: new Date().toISOString(),
    sheets: [
      {
        id: 'legacy_daily',
        kind: 'daily',
        tabLabel: 'Travaux Journaliers',
        bannerTitle: 'POINT DES TRAVAUX JOURNALIERS',
        leftTag: 'PANNE !',
        rightTag: '',
        columns: [
          { id: 'col_num', key: 'num', label: 'N°', width: 42, isRowIndex: true },
          { id: 'col_e', key: 'e', label: 'E', width: 40 },
          { id: 'col_p', key: 'p', label: 'P', width: 40 },
          { id: 'col_r', key: 'r', label: 'R', width: 42 },
          { id: 'col_s', key: 's', label: 'S', width: 52 },
        ],
        rows: [
          {
            id: 'r1',
            cells: { col_num: '1', col_e: '', col_p: '', col_r: '', col_s: 'OK' },
            done: true,
          },
        ],
        updatedAt: new Date().toISOString(),
      },
    ],
  };

  const migrated = sanitizeLoadedWorkbook(legacyRaw);
  const migratedDaily = migrated.sheets.find((s) => s.id === 'legacy_daily')!;
  assert.equal(migratedDaily.columns.find((c) => c.id === 'col_e')?.label, 'ÉTAT MACHINE (E)');
  assert.equal(migratedDaily.columns.find((c) => c.id === 'col_p')?.label, 'PRIORITÉ (P)');
  assert.equal(migratedDaily.columns.find((c) => c.id === 'col_r')?.label, 'RAPPORTER (R)');
  assert.equal(migratedDaily.columns.find((c) => c.id === 'col_s')?.label, 'SATISFAIT (OK / S)');
  // Phantom OK on empty row is cleaned on load
  assert.equal(migratedDaily.rows[0].done, false);
  assert.equal(migratedDaily.rows[0].cells.col_s, '');
  // Monthly sheet is guaranteed to exist
  assert.ok(migrated.sheets.some((s) => s.kind === 'monthly'));
});

test('8. Empty rows cannot be checked OK; erasing row text automatically unchecks OK', () => {
  let sheet = createDailyBoardSheet({ withSampleData: false, rowCount: 3 });
  const row1 = sheet.rows[0];

  // Empty row refuses toggleRowDoneInSheet
  sheet = toggleRowDoneInSheet(sheet, row1.id, true);
  assert.equal(Boolean(sheet.rows[0].done), false);
  assert.equal(sheet.rows[0].cells.col_s, '');

  // Empty row refuses typing OK into SATISFAIT
  sheet = updateCellValueInSheet(sheet, row1.id, 'col_s', 'OK');
  assert.equal(Boolean(sheet.rows[0].done), false);
  assert.equal(sheet.rows[0].cells.col_s, '');

  // Writing content allows checking OK
  sheet = updateCellValueInSheet(sheet, row1.id, 'col_problem', 'Courroie cassée');
  sheet = toggleRowDoneInSheet(sheet, row1.id, true);
  assert.equal(sheet.rows[0].done, true);
  assert.equal(sheet.rows[0].cells.col_s, 'OK');

  // Erasing the text automatically unchecks OK
  sheet = updateCellValueInSheet(sheet, row1.id, 'col_problem', '');
  assert.equal(Boolean(sheet.rows[0].done), false);
  assert.equal(sheet.rows[0].cells.col_s, '');
});

test('9. Unique priorities: blocks duplicate rank in same sheet & sorts priorities in order (1, 2, 3...)', () => {
  let sheet = createDailyBoardSheet({ withSampleData: false, rowCount: 4 });
  sheet = updateCellValueInSheet(sheet, sheet.rows[0].id, 'col_problem', 'Tâche C');
  sheet = updateCellValueInSheet(sheet, sheet.rows[1].id, 'col_problem', 'Tâche A');
  sheet = updateCellValueInSheet(sheet, sheet.rows[2].id, 'col_problem', 'Tâche B');

  const r0 = setUniquePriorityInSheet(sheet, sheet.rows[0].id, 'col_p', '3');
  assert.equal(r0.ok, true);
  sheet = r0.sheet;

  const r1 = setUniquePriorityInSheet(sheet, sheet.rows[1].id, 'col_p', '1');
  assert.equal(r1.ok, true);
  sheet = r1.sheet;

  // Duplicate priority 1 on row 2 must be rejected
  const dup = setUniquePriorityInSheet(sheet, sheet.rows[2].id, 'col_p', '1');
  assert.equal(dup.ok, false);
  assert.match(String(dup.error || ''), /déjà attribuée|déjà utilisée/i);

  // Unique priority 2 succeeds
  const r2 = setUniquePriorityInSheet(sheet, sheet.rows[2].id, 'col_p', '2');
  assert.equal(r2.ok, true);
  sheet = r2.sheet;

  // Sort orders 1, 2, 3 followed by empty row, and renumbers N°
  const { sheet: sorted, prioritizedCount } = sortSheetRowsByPriority(sheet);
  assert.equal(prioritizedCount, 3);
  assert.equal(sorted.rows[0].cells.col_problem, 'Tâche A');
  assert.equal(sorted.rows[0].cells.col_p, '1');
  assert.equal(sorted.rows[0].cells.col_num, '1');
  assert.equal(sorted.rows[1].cells.col_problem, 'Tâche B');
  assert.equal(sorted.rows[1].cells.col_p, '2');
  assert.equal(sorted.rows[1].cells.col_num, '2');
  assert.equal(sorted.rows[2].cells.col_problem, 'Tâche C');
  assert.equal(sorted.rows[2].cells.col_p, '3');
  assert.equal(sorted.rows[2].cells.col_num, '3');
  assert.equal(sorted.rows[3].cells.col_problem, '');
  assert.equal(sorted.rows[3].cells.col_num, '4');
});

test('10. Data audit, auto-fix & true verified analytics: detects empty-OK, duplicate prio, inverted deadline, tracker drift & prioritizes real task %', () => {
  const wb = createDefaultWorkbook(false);
  const daily = wb.sheets.find((s) => s.kind === 'daily')!;
  daily.monthKey = '2026-12';

  // Row 0: real done task on 05-12, priority 1, punctuation variant "Palan H.S."
  daily.rows[0].cells.col_date = '05-12';
  daily.rows[0].cells.col_zone = 'Schnell 2';
  daily.rows[0].cells.col_problem = 'Palan H.S.';
  daily.rows[0].cells.col_p = '1';
  daily.rows[0].cells.col_deadline = '06-12';
  daily.rows[0].cells.col_s = 'OK';
  daily.rows[0].done = true;

  // Row 1: duplicate priority 1 + inverted deadline (deadline 03-12 < date 05-12), not done, variant "Palan HS"
  daily.rows[1].cells.col_date = '05-12';
  daily.rows[1].cells.col_zone = 'Schnell 2';
  daily.rows[1].cells.col_problem = 'Palan HS';
  daily.rows[1].cells.col_p = '1';
  daily.rows[1].cells.col_deadline = '03-12';
  daily.rows[1].done = false;

  // Row 2: empty row falsely marked OK
  daily.rows[2].cells.col_s = 'OK';
  daily.rows[2].done = true;

  // Mistyped manual tracker says 100% on day 05 even though real tasks are 1/2 = 50%
  daily.dailyTracker = { ...(daily.dailyTracker || {}), '05': '100%' };

  const report = auditWorkBoardData(wb, '2026-12');
  assert.equal(report.verifiedRowsCount, 2);
  assert.ok(report.issues.some((i) => i.id.startsWith('empty_ok_')), 'Should flag empty row marked OK');
  assert.ok(report.issues.some((i) => i.id.startsWith('dup_prio_')), 'Should flag duplicate priority');
  assert.ok(report.issues.some((i) => i.id.startsWith('inv_dl_')), 'Should flag inverted deadline');
  assert.ok(report.issues.some((i) => i.id.startsWith('pct_drift_')), 'Should flag tracker % drift');

  // Analytics prioritizes real 50% on day 05 over mistyped 100% and merges "Palan H.S." + "Palan HS"
  const analytics = computeMonthlyAnalytics(wb, '2026-12', [], '2026-12-10');
  const day05 = analytics.dailyProgressSeries.find((d) => d.day === '05')!;
  assert.equal(day05.avancementPct, 50);
  assert.equal(analytics.recurringProblems[0].count, 2);

  // Auto-fix cleans empty OK, shifts duplicate priority to 2, and aligns dailyTracker['05'] to '50%'
  const fixed = autoFixWorkBoardAnomalies(wb, '2026-12');
  assert.ok(fixed.fixedCount >= 2);
  const fixedDaily = fixed.workbook.sheets.find((s) => s.kind === 'daily')!;
  assert.equal(fixedDaily.rows[2].done, false);
  assert.equal(fixedDaily.rows[2].cells.col_s, '');
  assert.equal(fixedDaily.rows[1].cells.col_p, '2');
  assert.equal(fixedDaily.dailyTracker?.['05'], '50%');
});

test('11. AI WorkBoards smart semantic mapping, numeric preservation, formula-injection neutralization & error-correction intent routing', async () => {
  const { findWorkBoardColumnSemantic, formatWorkBoardCellValue } = await import(
    '../src/components/maintpro/maintAiActionExecutor'
  );
  const { classifyMaintAiIntent } = await import('../worker/src/maintProAi');

  let sheet = createDailyBoardSheet({ withSampleData: false, rowCount: 3 });
  sheet = addColumnToSheet(sheet, 'PRIX (FCFA)').sheet;
  sheet = addColumnToSheet(sheet, 'LIEU').sheet;

  // Semantic synonym matching across common French/English column labels
  assert.equal(findWorkBoardColumnSemantic(sheet, 'Machine')?.id, 'col_zone');
  assert.equal(findWorkBoardColumnSemantic(sheet, 'Équipement')?.id, 'col_zone');
  assert.equal(findWorkBoardColumnSemantic(sheet, 'Panne')?.id, 'col_problem');
  assert.equal(findWorkBoardColumnSemantic(sheet, 'Technicien')?.id, 'col_team');
  assert.equal(findWorkBoardColumnSemantic(sheet, 'Montant')?.label, 'PRIX (FCFA)');
  assert.equal(findWorkBoardColumnSemantic(sheet, 'Emplacement')?.label, 'LIEU');
  assert.equal(findWorkBoardColumnSemantic(sheet, 'Statut')?.id, 'col_s');
  assert.equal(findWorkBoardColumnSemantic(sheet, 'ColonneInconnueXYZ'), undefined);

  // Numeric preservation (including 0) & spreadsheet formula injection neutralization
  assert.equal(formatWorkBoardCellValue(0), '0');
  assert.equal(formatWorkBoardCellValue(45000), '45000');
  assert.equal(formatWorkBoardCellValue('=CMD|"/C calc"!A0'), '\'=CMD|"/C calc"!A0');
  assert.equal(formatWorkBoardCellValue('+2+3'), "'+2+3");
  assert.equal(formatWorkBoardCellValue(null), '');

  // Error/correction/table follow-ups route to ACTION_PROPOSAL (never SMALL_TALK)
  assert.equal(classifyMaintAiIntent({ prompt: 'Tu as fait une erreur sur la ligne 2' }), 'ACTION_PROPOSAL');
  assert.equal(classifyMaintAiIntent({ prompt: 'Corrige le prix de la pompe' }), 'ACTION_PROPOSAL');
  assert.equal(classifyMaintAiIntent({ prompt: 'C est faux, rectifie le montant' }), 'ACTION_PROPOSAL');
  assert.equal(
    classifyMaintAiIntent({ prompt: 'Tu t es trompe, c est pas bon', hasPriorHistory: true }),
    'ACTION_PROPOSAL'
  );
});

test('12. External Vision/Tool Brain readiness: multimodal detection, unfinished-promise guard, zero hardcoded follow-ups & SSRF allowlist', async () => {
  const { isModelVisionCapable } = await import('../worker/src/edgeAiPipeline');
  const { extractStructuredBlocks, looksLikeUnfinishedPromise } = await import('../worker/src/maintProAi');
  const { validateMaintAiProviderUrl } = await import('../worker/src/maintProSecurity');

  // External multimodal models recognized natively for direct Vision + Tool Calling
  assert.equal(isModelVisionCapable({ model_id: 'gemini-2.5-pro', provider: 'google' }), true);
  assert.equal(isModelVisionCapable({ model_id: 'claude-sonnet-4-20250514', provider: 'anthropic' }), true);
  assert.equal(isModelVisionCapable({ model_id: 'gpt-4.1', provider: 'openai' }), true);
  assert.equal(isModelVisionCapable({ model_id: 'grok-4', provider: 'xai' }), true);
  assert.equal(isModelVisionCapable({ model_id: 'pixtral-large-latest', provider: 'mistral' }), true);
  assert.equal(isModelVisionCapable({ model_id: 'qwen/qwen3-vl-72b', provider: 'openrouter' }), true);
  assert.equal(isModelVisionCapable({ model_id: 'z-ai/glm-4.5v', provider: 'openrouter' }), true);
  assert.equal(isModelVisionCapable({ model_id: 'custom-model', provider: 'custom', _supportsVision: true }), true);
  // Text-only models remain properly flagged as non-vision
  assert.equal(isModelVisionCapable({ model_id: '@cf/zai-org/glm-4.7-flash', provider: 'cloudflare' }), false);
  assert.equal(isModelVisionCapable({ model_id: 'deepseek-chat', provider: 'deepseek' }), false);

  // Empty-promise dead-end detector catches cut-off "Laissez-moi vérifier..." loops
  assert.equal(
    looksLikeUnfinishedPromise(
      'Laissez-moi vérifier le contenu exact du tableau "Travaux Hebdo. / Projets" pour prépa'
    ),
    true
  );
  assert.equal(
    looksLikeUnfinishedPromise('Je dois vérifier les colonnes exactes du tableau avant de continuer.'),
    true
  );
  assert.equal(
    looksLikeUnfinishedPromise('Voici les 3 lignes extraites de votre photo et prêtes à être enregistrées.'),
    false
  );

  // Live mode (ensureFallbacks: false) never injects fake hardcoded follow-ups & filters placeholder text
  const noFollowups = extractStructuredBlocks('Voici votre analyse du compresseur CP-01.', {
    langCode: 'fr',
    ensureFallbacks: false,
  });
  assert.deepEqual(noFollowups.followUpQuestions, []);

  const filteredPlaceholder = extractStructuredBlocks(
    'Analyse terminée.\n```followups\n["Question de suivi 1 ?", "Voulez-vous créer un OT pour le palan HS ?"]\n```',
    { langCode: 'fr', ensureFallbacks: false }
  );
  assert.deepEqual(filteredPlaceholder.followUpQuestions, ['Voulez-vous créer un OT pour le palan HS ?']);

  // Expanded SSRF-safe external provider allowlist
  assert.ok(validateMaintAiProviderUrl('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions'));
  assert.ok(validateMaintAiProviderUrl('https://api.moonshot.ai/v1/chat/completions'));
  assert.ok(validateMaintAiProviderUrl('https://api.z.ai/api/paas/v4/chat/completions'));
  assert.equal(validateMaintAiProviderUrl('http://api.openai.com/v1/chat/completions'), '');
  assert.equal(validateMaintAiProviderUrl('https://169.254.169.254/latest/meta-data'), '');
  assert.equal(validateMaintAiProviderUrl('https://evil.example.com/v1/chat'), '');
});



