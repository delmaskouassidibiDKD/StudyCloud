/**
 * MaintPro — Modèle de données & moteur logique des Tableaux 3D des Travaux
 *
 * Fidèle aux deux tableaux industriels de suivi maintenance :
 *  1. POINT DES TRAVAUX JOURNALIERS (avec colonne E + bande mensuelle 01..31 %)
 *  2. POINT DES TRAVAUX HEBDO. / PROJETS (avec bloc Notes / Permanences & Dépannages)
 *
 * Conçu sur le modèle du tableur 3D StudyCloud (Moyennes) :
 *  - Ajout / insertion / suppression de lignes et de colonnes
 *  - Redimensionnement de colonnes, renommage d'en-têtes
 *  - Mise en forme par cellule (police, taille, gras, italique, souligné, barré,
 *    couleur du texte, couleur de remplissage, alignement)
 *  - Historique Annuler / Rétablir (Undo / Redo)
 */

export type WorkBoardKind = 'daily' | 'weekly' | 'monthly';

export type CellAlign = 'left' | 'center' | 'right';

export interface WorkBoardCellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  bgColor?: string;
  align?: CellAlign;
  fontSize?: number;
  fontFamily?: string;
}

export interface WorkBoardColumn {
  id: string;
  key: string; // e.g. 'num', 'date', 'zone', 'problem', 'e', 'action', 'p', 'r', 'team', 'deadline', 's', 'cost', or 'custom_...'
  label: string;
  width: number;
  headerColor?: string; // e.g. '#dc2626' for P and DELAI
  headerBg?: string;
  defaultAlign?: CellAlign;
  isRowIndex?: boolean;
  isCustom?: boolean;
}

export interface WorkBoardRow {
  id: string;
  cells: Record<string, string>;
  styles?: Record<string, WorkBoardCellStyle>;
  rowBg?: string;
  /** Hauteur personnalisée de la ligne en pixels (30..320), comme dans le menu Moyennes */
  height?: number;
  /** Case à cocher "Tâche faite" (gérée uniquement via le menu supérieur protégé) */
  done?: boolean;
  /** Date réelle de fin ISO YYYY-MM-DD (horodatée automatiquement lors du cochage) */
  completedAt?: string;
  /** Coût estimé ou réel en FCFA (optionnel) */
  costFcfa?: number;
  /** Lieu / zone géographique où réaliser l'intervention (optionnel, ex: Yopougon, Zone industrielle) */
  location?: string;
  /** Référence de synchronisation automatique vers le tableau mensuel */
  sourceSheetId?: string;
  sourceRowId?: string;
}

export interface MonthlyWorkBoardEntry {
  id: string;
  sourceSheetId: string;
  sourceRowId: string;
  sourceKind: 'daily' | 'weekly' | 'monthly';
  date: string;
  zone: string;
  problem: string;
  action: string;
  priority: string;
  rValue: string;
  team: string;
  deadline: string;
  status: string;
  done: boolean;
  completedAt?: string;
  costFcfa: number;
  location?: string;
  monthKey: string;
  updatedAt: string;
}

export interface MonthlyWorkBoardArchive {
  monthKey: string; // YYYY-MM
  label: string;
  updatedAt: string;
  dailyTracker: Record<string, string>;
  weeklyTracker?: Record<string, string>;
  entries: MonthlyWorkBoardEntry[];
}

export interface WorkBoardSheet {
  id: string;
  kind: WorkBoardKind;
  tabLabel: string;
  bannerTitle: string;
  leftTag: string; // e.g. 'PANNE !' on daily board
  rightTag: string; // e.g. '8H10 - 8H45' on daily board, 'ZERO' on weekly board
  columns: WorkBoardColumn[];
  rows: WorkBoardRow[];
  /** Affiche la colonne protégée de cases à cocher "Fait" (modifiable uniquement via le menu en haut) */
  showDoneColumn?: boolean;
  /** Mois de référence YYYY-MM (ex: "2026-12") */
  monthKey?: string;
  /** Bande mensuelle 01..31 (pourcentage journalier ex: "100%", "84%") */
  dailyTracker?: Record<string, string>;
  /** Bande hebdomadaire S1..S5 (pourcentage d'avancement par semaine) */
  weeklyTracker?: Record<string, string>;
  /** Notes de bas de tableau (Dépannages / Permanences / Consignes) */
  footerNotes?: string;
  updatedAt: string;
}

export interface WorkBoardsWorkbook {
  version: number;
  activeSheetId: string;
  sheets: WorkBoardSheet[];
  /** Archives mensuelles consolidées par clé YYYY-MM (historique durable pour courbes & comparaisons) */
  monthlyArchives?: Record<string, MonthlyWorkBoardArchive>;
}

export const WORKBOARD_STORAGE_PREFIX = 'maintpro_workboards_v1_';

export const WORKBOARD_FONT_FAMILIES = [
  'Inter',
  'Arial',
  'Calibri',
  'Segoe UI',
  'Trebuchet MS',
  'Verdana',
  'Georgia',
  'JetBrains Mono',
];

export const WORKBOARD_FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20];

export const WORKBOARD_TEXT_COLORS = [
  { label: 'Noir industriel', value: '#0f172a' },
  { label: 'Bleu marqueur', value: '#1d4ed8' },
  { label: 'Rouge urgence', value: '#dc2626' },
  { label: 'Vert validé', value: '#15803d' },
  { label: 'Orange alerte', value: '#c2410c' },
  { label: 'Violet', value: '#6d28d9' },
  { label: 'Gris ardoise', value: '#475569' },
  { label: 'Blanc', value: '#ffffff' },
];

export const WORKBOARD_FILL_COLORS = [
  { label: 'Aucun fond', value: '' },
  { label: 'Jaune surligneur', value: '#fef9c3' },
  { label: 'Vert OK', value: '#dcfce7' },
  { label: 'Rouge panne', value: '#fee2e2' },
  { label: 'Orange priorité', value: '#ffedd5' },
  { label: 'Bleu ciel', value: '#dbeafe' },
  { label: 'Violet doux', value: '#ede9fe' },
  { label: 'Gris clair', value: '#f1f5f9' },
  { label: 'Ardoise foncé', value: '#1e293b' },
];

export function makeWorkBoardId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getExcelColumnLetter(index: number): string {
  let n = index;
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

export function createEmptyDailyTracker(): Record<string, string> {
  const tracker: Record<string, string> = {};
  for (let d = 1; d <= 31; d++) {
    tracker[String(d).padStart(2, '0')] = '';
  }
  return tracker;
}

export function createEmptyWeeklyTracker(): Record<string, string> {
  return { S1: '', S2: '', S3: '', S4: '', S5: '' };
}

export function getCurrentMonthKey(refDate: Date = new Date()): string {
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

const FR_MONTH_NAMES = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

export function formatMonthKeyFr(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey || '').trim());
  if (!m) return monthKey || 'Mois en cours';
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const label = FR_MONTH_NAMES[monthIdx] || m[2];
  return `${label} ${year}`;
}

/**
 * Colonnes officielles du tableau "POINT DES TRAVAUX JOURNALIERS"
 * Ordre exact : N° | DATE | ZON./MAC. | PROBLEME | E | ACTION | P | R | EQUIPE | DELAI | S
 */
export function createDailyColumns(): WorkBoardColumn[] {
  return [
    { id: 'col_num', key: 'num', label: 'N°', width: 46, defaultAlign: 'center', isRowIndex: true },
    { id: 'col_date', key: 'date', label: 'DATE', width: 84, defaultAlign: 'center' },
    { id: 'col_zone', key: 'zone', label: 'ZON./MAC.', width: 138, defaultAlign: 'left' },
    { id: 'col_problem', key: 'problem', label: 'PROBLEME', width: 235, defaultAlign: 'left' },
    { id: 'col_e', key: 'e', label: 'ÉTAT MACHINE (E)', width: 132, defaultAlign: 'center' },
    { id: 'col_action', key: 'action', label: 'ACTION', width: 250, defaultAlign: 'left' },
    { id: 'col_p', key: 'p', label: 'PRIORITÉ (P)', width: 112, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_r', key: 'r', label: 'RAPPORTER (R)', width: 118, defaultAlign: 'center' },
    { id: 'col_team', key: 'team', label: 'EQUIPE', width: 155, defaultAlign: 'left' },
    { id: 'col_deadline', key: 'deadline', label: 'DELAI', width: 92, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_s', key: 's', label: 'SATISFAIT (OK / S)', width: 146, defaultAlign: 'center' },
  ];
}

/**
 * Colonnes officielles du tableau "POINT DES TRAVAUX HEBDO. / PROJETS"
 */
export function createWeeklyColumns(): WorkBoardColumn[] {
  return [
    { id: 'col_num', key: 'num', label: 'N°', width: 46, defaultAlign: 'center', isRowIndex: true },
    { id: 'col_date', key: 'date', label: 'DATE', width: 86, defaultAlign: 'center' },
    { id: 'col_zone', key: 'zone', label: 'ZON./MAC.', width: 145, defaultAlign: 'left' },
    { id: 'col_problem', key: 'problem', label: 'PROBLEME', width: 255, defaultAlign: 'left' },
    { id: 'col_action', key: 'action', label: 'ACTION', width: 295, defaultAlign: 'left' },
    { id: 'col_p', key: 'p', label: 'PRIORITÉ (P)', width: 112, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_r', key: 'r', label: 'RAPPORTER (R)', width: 118, defaultAlign: 'center' },
    { id: 'col_team', key: 'team', label: 'EQUIPE', width: 165, defaultAlign: 'left' },
    { id: 'col_deadline', key: 'deadline', label: 'DELAI', width: 96, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_s', key: 's', label: 'SATISFAIT (OK / S)', width: 146, defaultAlign: 'center' },
  ];
}

/**
 * Colonnes officielles du tableau mensuel consolidé "ACTIVITÉS DU MOIS"
 */
export function createMonthlyColumns(): WorkBoardColumn[] {
  return [
    { id: 'col_num', key: 'num', label: 'N°', width: 46, defaultAlign: 'center', isRowIndex: true },
    { id: 'col_date', key: 'date', label: 'DATE', width: 84, defaultAlign: 'center' },
    { id: 'col_zone', key: 'zone', label: 'ZON./MAC.', width: 142, defaultAlign: 'left' },
    { id: 'col_problem', key: 'problem', label: 'PROBLEME', width: 235, defaultAlign: 'left' },
    { id: 'col_action', key: 'action', label: 'ACTION', width: 250, defaultAlign: 'left' },
    { id: 'col_p', key: 'p', label: 'PRIORITÉ (P)', width: 112, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_r', key: 'r', label: 'RAPPORTER (R)', width: 118, defaultAlign: 'center' },
    { id: 'col_team', key: 'team', label: 'EQUIPE', width: 150, defaultAlign: 'left' },
    { id: 'col_deadline', key: 'deadline', label: 'DELAI', width: 92, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_cost', key: 'cost', label: 'COÛT (FCFA)', width: 108, defaultAlign: 'right' },
    { id: 'col_s', key: 's', label: 'SATISFAIT (OK / S)', width: 146, defaultAlign: 'center' },
  ];
}

export function createBlankRow(columns: WorkBoardColumn[], rowNumber?: number): WorkBoardRow {
  const cells: Record<string, string> = {};
  for (const col of columns) {
    cells[col.id] = col.isRowIndex && rowNumber !== undefined ? String(rowNumber) : '';
  }
  return {
    id: makeWorkBoardId('row'),
    cells,
    styles: {},
  };
}

export function renumberSheetRows(sheet: WorkBoardSheet): WorkBoardSheet {
  const indexCol = sheet.columns.find((c) => c.isRowIndex);
  if (!indexCol) return sheet;
  return {
    ...sheet,
    rows: sheet.rows.map((row, idx) => ({
      ...row,
      cells: {
        ...row.cells,
        [indexCol.id]: String(idx + 1),
      },
    })),
  };
}

export function createDailyBoardSheet(options?: {
  id?: string;
  tabLabel?: string;
  rowCount?: number;
  withSampleData?: boolean;
}): WorkBoardSheet {
  const columns = createDailyColumns();
  const rowCount = options?.rowCount ?? 13;
  const rows: WorkBoardRow[] = Array.from({ length: rowCount }, (_, i) =>
    createBlankRow(columns, i + 1)
  );
  const tracker = createEmptyDailyTracker();

  if (options?.withSampleData) {
    const sample: Array<Record<string, string>> = [
      { date: '15-12', zone: 'Schnell 2', problem: 'Couvercles abîmés', e: '', action: 'Remettre en état', p: '', r: '', team: 'Djems', deadline: '15-12', s: '' },
      { date: '15-12', zone: 'Schnell 1 & 2', problem: 'Palan HS', e: '', action: 'Inspecter & réparer', p: '', r: '', team: 'Akessé - Soum', deadline: '15-12', s: '' },
      { date: '15-12', zone: 'DEM 3', problem: 'Savonnière HS', e: '', action: 'Inspecter & réparer', p: '', r: '', team: "N'Goran - Siallou", deadline: '15-12', s: '' },
      { date: '12-12', zone: 'Schnell 2', problem: 'Roue métrique HS', e: '', action: 'Remplacer', p: '', r: '2', team: 'Diouf', deadline: '15-12', s: '' },
      { date: '15-12', zone: 'DEM 3 & 5', problem: 'Entretien', e: '', action: 'Faire entretien', p: '', r: '', team: 'Bleu', deadline: '15-12', s: '' },
      { date: '14-12', zone: 'DEM 3', problem: 'Tête de crantage HS', e: 'A', action: 'Régler tête', p: '2', r: '', team: "N'Goran - Soum", deadline: '15-12', s: '' },
      { date: '15-12', zone: 'Palan 82', problem: 'Chariot connecteur HS', e: 'A', action: 'Inspecter & réparer', p: '1', r: '', team: 'Ehui - Yapo', deadline: '15-12', s: '' },
      { date: '15-12', zone: 'Refendeuse', problem: 'Moteur HS', e: 'A', action: 'Faire retour sur livraison', p: '', r: '', team: 'Elvis', deadline: '15-12', s: '' },
      { date: '12-12', zone: 'FAB', problem: 'Pompe de graissage HS', e: '', action: 'Faire réparer', p: '', r: '2', team: 'Janis', deadline: '15-12', s: '' },
      { date: '15-12', zone: 'Filtra 1', problem: "Pression d'eau faible", e: '', action: 'Inspecter & réparer', p: '', r: '', team: "Yapo - M'Bé", deadline: '15-12', s: '' },
      { date: '15-12', zone: 'BAC ALU 2', problem: 'Rouleau descendu', e: 'A', action: 'Inspecter & réparer', p: '3', r: '', team: 'Séry', deadline: '15-12', s: 'OK' },
    ];
    sample.forEach((item, idx) => {
      if (!rows[idx]) return;
      rows[idx].cells = {
        col_num: String(idx + 1),
        col_date: item.date,
        col_zone: item.zone,
        col_problem: item.problem,
        col_e: item.e,
        col_action: item.action,
        col_p: item.p,
        col_r: item.r,
        col_team: item.team,
        col_deadline: item.deadline,
        col_s: item.s,
      };
      if (item.e === 'A') {
        rows[idx].styles = {
          ...(rows[idx].styles || {}),
          col_e: { color: '#dc2626', bold: true },
        };
      }
      if (item.p) {
        rows[idx].styles = {
          ...(rows[idx].styles || {}),
          col_p: { color: '#dc2626', bold: true },
        };
      }
      if (item.s === 'OK') {
        rows[idx].styles = {
          ...(rows[idx].styles || {}),
          col_s: { color: '#15803d', bgColor: '#dcfce7', bold: true },
        };
      }
    });
    tracker['04'] = '87%';
    tracker['05'] = '100%';
    tracker['08'] = '100%';
    tracker['09'] = '70%';
    tracker['10'] = '75%';
    tracker['11'] = '50%';
    tracker['12'] = '84%';
    tracker['14'] = '76%';
  }

  return {
    id: options?.id || 'sheet_daily_main',
    kind: 'daily',
    tabLabel: options?.tabLabel || 'Travaux Journaliers',
    bannerTitle: 'POINT DES TRAVAUX JOURNALIERS',
    leftTag: 'PANNE !',
    rightTag: '8H10 - 8H45',
    columns,
    rows,
    showDoneColumn: true,
    monthKey: getCurrentMonthKey(),
    dailyTracker: tracker,
    weeklyTracker: createEmptyWeeklyTracker(),
    updatedAt: new Date().toISOString(),
  };
}

export function createWeeklyBoardSheet(options?: {
  id?: string;
  tabLabel?: string;
  rowCount?: number;
  withSampleData?: boolean;
}): WorkBoardSheet {
  const columns = createWeeklyColumns();
  const rowCount = options?.rowCount ?? 11;
  const rows: WorkBoardRow[] = Array.from({ length: rowCount }, (_, i) =>
    createBlankRow(columns, i + 1)
  );

  let footerNotes = '';

  if (options?.withSampleData) {
    const sample: Array<{ idx: number; data: Record<string, string> }> = [
      {
        idx: 1,
        data: {
          date: '14-10',
          zone: 'Planeuse',
          problem: 'Vérin H.S',
          action: 'Remplacer vérin et flexible',
          p: '',
          r: '',
          team: 'C. PAUL',
          deadline: '25-12',
          s: '',
        },
      },
      {
        idx: 3,
        data: {
          date: '30-11',
          zone: 'BAC Alu 2',
          problem: 'Tendeur HS',
          action: 'Remplacer',
          p: '',
          r: '',
          team: 'D. Yoin - Sery',
          deadline: '18-12',
          s: '',
        },
      },
      {
        idx: 4,
        data: {
          date: '17-11',
          zone: 'A.D.M',
          problem: "Défaut d'éclairage",
          action: 'Attendre livraison',
          p: '',
          r: '',
          team: 'Elvis',
          deadline: '23-12',
          s: '',
        },
      },
      {
        idx: 7,
        data: {
          date: '08-12',
          zone: 'Filtra',
          problem: 'Réducteur HS',
          action: 'Réduction de la chaîne du convoyeur',
          p: '',
          r: '',
          team: 'Ch. Paul - Siallou',
          deadline: '04-01-27',
          s: '',
        },
      },
      {
        idx: 8,
        data: {
          date: '19-11',
          zone: 'Schnell 1',
          problem: 'Poste à souder HS',
          action: 'Attendre livraison alimentation stabilisée',
          p: '',
          r: '',
          team: 'Ch. Elvis',
          deadline: '23-12',
          s: '',
        },
      },
    ];
    for (const entry of sample) {
      if (!rows[entry.idx]) continue;
      rows[entry.idx].cells = {
        col_num: String(entry.idx + 1),
        col_date: entry.data.date,
        col_zone: entry.data.zone,
        col_problem: entry.data.problem,
        col_action: entry.data.action,
        col_p: entry.data.p,
        col_r: entry.data.r,
        col_team: entry.data.team,
        col_deadline: entry.data.deadline,
        col_s: entry.data.s,
      };
    }
    footerNotes =
      'Dépannage Balayeuse — Djems / Séry (04-12 au 03-01) · Samedi : Permanence atelier';
  }

  return {
    id: options?.id || 'sheet_weekly_main',
    kind: 'weekly',
    tabLabel: options?.tabLabel || 'Travaux Hebdo. / Projets',
    bannerTitle: 'POINT DES TRAVAUX HEBDO. / PROJETS',
    leftTag: '',
    rightTag: 'ZERO',
    columns,
    rows,
    showDoneColumn: true,
    monthKey: getCurrentMonthKey(),
    weeklyTracker: createEmptyWeeklyTracker(),
    footerNotes,
    updatedAt: new Date().toISOString(),
  };
}

export function createMonthlyBoardSheet(options?: {
  id?: string;
  tabLabel?: string;
  monthKey?: string;
  rowCount?: number;
}): WorkBoardSheet {
  const mk = options?.monthKey || getCurrentMonthKey();
  const columns = createMonthlyColumns();
  const rowCount = options?.rowCount ?? 10;
  const rows: WorkBoardRow[] = Array.from({ length: rowCount }, (_, i) =>
    createBlankRow(columns, i + 1)
  );
  return {
    id: options?.id || 'sheet_monthly_main',
    kind: 'monthly',
    tabLabel: options?.tabLabel || 'Activités du Mois',
    bannerTitle: `ACTIVITÉS DU MOIS — ${formatMonthKeyFr(mk).toUpperCase()}`,
    leftTag: 'BILAN MOIS',
    rightTag: mk,
    columns,
    rows,
    showDoneColumn: true,
    monthKey: mk,
    dailyTracker: createEmptyDailyTracker(),
    weeklyTracker: createEmptyWeeklyTracker(),
    footerNotes: '',
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultWorkbook(withSampleData = false): WorkBoardsWorkbook {
  const daily = createDailyBoardSheet({ withSampleData });
  const weekly = createWeeklyBoardSheet({ withSampleData });
  const monthly = createMonthlyBoardSheet({ monthKey: getCurrentMonthKey() });
  return {
    version: 1,
    activeSheetId: daily.id,
    sheets: [daily, weekly, monthly],
    monthlyArchives: {},
  };
}

// ============================================================================
// MUTATIONS PURES (TESTABLES & RÉVERSIBLES POUR UNDO / REDO)
// ============================================================================

export function addRowToSheet(
  sheet: WorkBoardSheet,
  insertAtIndex?: number
): { sheet: WorkBoardSheet; newRowId: string } {
  const newRow = createBlankRow(sheet.columns, sheet.rows.length + 1);
  const nextRows = [...sheet.rows];
  if (
    typeof insertAtIndex === 'number' &&
    insertAtIndex >= 0 &&
    insertAtIndex <= nextRows.length
  ) {
    nextRows.splice(insertAtIndex, 0, newRow);
  } else {
    nextRows.push(newRow);
  }
  const updated = renumberSheetRows({
    ...sheet,
    rows: nextRows,
    updatedAt: new Date().toISOString(),
  });
  return { sheet: updated, newRowId: newRow.id };
}

export function deleteRowFromSheet(sheet: WorkBoardSheet, rowId: string): WorkBoardSheet {
  if (sheet.rows.length <= 1) {
    // Garde au moins 1 ligne propre (vidée)
    const blank = createBlankRow(sheet.columns, 1);
    return {
      ...sheet,
      rows: [blank],
      updatedAt: new Date().toISOString(),
    };
  }
  return renumberSheetRows({
    ...sheet,
    rows: sheet.rows.filter((r) => r.id !== rowId),
    updatedAt: new Date().toISOString(),
  });
}

export function addColumnToSheet(
  sheet: WorkBoardSheet,
  label: string,
  options?: {
    insertAfterColId?: string;
    width?: number;
    headerColor?: string;
    defaultAlign?: CellAlign;
  }
): { sheet: WorkBoardSheet; newColId: string } {
  const cleanLabel = label.trim() || `COL ${sheet.columns.length + 1}`;
  const newColId = makeWorkBoardId('col');
  const newCol: WorkBoardColumn = {
    id: newColId,
    key: `custom_${newColId}`,
    label: cleanLabel.toUpperCase(),
    width: options?.width ?? 120,
    headerColor: options?.headerColor,
    defaultAlign: options?.defaultAlign ?? 'left',
    isCustom: true,
  };
  const nextCols = [...sheet.columns];
  if (options?.insertAfterColId) {
    const idx = nextCols.findIndex((c) => c.id === options.insertAfterColId);
    if (idx >= 0) {
      nextCols.splice(idx + 1, 0, newCol);
    } else {
      nextCols.push(newCol);
    }
  } else {
    nextCols.push(newCol);
  }

  const nextRows = sheet.rows.map((r) => ({
    ...r,
    cells: { ...r.cells, [newColId]: '' },
  }));

  return {
    sheet: {
      ...sheet,
      columns: nextCols,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    },
    newColId,
  };
}

export function renameColumnInSheet(
  sheet: WorkBoardSheet,
  colId: string,
  newLabel: string
): WorkBoardSheet {
  const trimmed = newLabel.trim();
  if (!trimmed) return sheet;
  return {
    ...sheet,
    columns: sheet.columns.map((c) =>
      c.id === colId ? { ...c, label: trimmed.toUpperCase() } : c
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function isStatusColumn(col: WorkBoardColumn): boolean {
  const lbl = col.label.trim().toUpperCase();
  return col.key === 's' || lbl === 'S' || lbl.startsWith('SATISFAIT');
}

export function isPriorityColumn(col: WorkBoardColumn): boolean {
  const lbl = col.label.trim().toUpperCase();
  return col.key === 'p' || lbl === 'P' || lbl.startsWith('PRIORIT');
}

export function isMachineStateColumn(col: WorkBoardColumn): boolean {
  const lbl = col.label.trim().toUpperCase();
  return col.key === 'e' || lbl === 'E' || lbl.includes('ETAT MACHINE') || lbl.includes('ÉTAT MACHINE');
}

export function isPostponedColumn(col: WorkBoardColumn): boolean {
  const lbl = col.label.trim().toUpperCase();
  return col.key === 'r' || lbl === 'R' || lbl.startsWith('RAPPORTER') || lbl.startsWith('REPORT');
}

export function isCostColumn(col: WorkBoardColumn): boolean {
  const lbl = col.label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return (
    col.key === 'cost' ||
    lbl.includes('PRIX') ||
    lbl.includes('COUT') ||
    lbl.includes('MONTANT') ||
    lbl.includes('TARIF') ||
    lbl.includes('FCFA')
  );
}

export function isLocationColumn(col: WorkBoardColumn): boolean {
  if (col.key === 'zone') return false;
  const lbl = col.label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return (
    col.key === 'location' ||
    lbl.includes('LIEU') ||
    lbl.includes('ENDROIT') ||
    lbl.includes('LOCALISATION') ||
    lbl.includes('ADRESSE') ||
    lbl.includes('SECTEUR') ||
    lbl.includes('QUARTIER')
  );
}

export function hasPriceColumn(sheet: WorkBoardSheet): boolean {
  return sheet.columns.some((c) => isCostColumn(c));
}

export function hasLocationColumn(sheet: WorkBoardSheet): boolean {
  return sheet.columns.some((c) => isLocationColumn(c));
}

export function createOptionalPriceColumn(): WorkBoardColumn {
  return {
    id: 'col_cost',
    key: 'cost',
    label: 'PRIX (FCFA)',
    width: 124,
    headerColor: '#0f766e',
    defaultAlign: 'right',
    isCustom: true,
  };
}

export function createOptionalLocationColumn(): WorkBoardColumn {
  return {
    id: 'col_location',
    key: 'location',
    label: 'LIEU / ZONE',
    width: 178,
    headerColor: '#2457D6',
    defaultAlign: 'left',
    isCustom: true,
  };
}

export function parseCostCellValue(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  const cleaned = String(raw ?? '')
    .replace(/fcfa|cfa|xof|eur|€|\$/gi, '')
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const val = Number(cleaned);
  return Number.isFinite(val) && val >= 0 ? Math.min(1_000_000_000, Math.round(val)) : 0;
}

/**
 * Active ou masque la colonne optionnelle "PRIX (FCFA)" juste derrière SATISFAIT (OK / S).
 * Les montants saisis sont préservés sur chaque ligne pour les statistiques et l'IA.
 */
export function toggleOptionalPriceColumnInSheet(
  sheet: WorkBoardSheet,
  visible?: boolean
): { sheet: WorkBoardSheet; active: boolean } {
  const existing = sheet.columns.find((c) => isCostColumn(c));
  const shouldShow = visible !== undefined ? visible : !existing;

  if (shouldShow) {
    if (existing) return { sheet, active: true };
    const newCol = createOptionalPriceColumn();
    const nextCols = [...sheet.columns];
    const statusIdx = nextCols.findIndex((c) => isStatusColumn(c));
    if (statusIdx >= 0) {
      nextCols.splice(statusIdx + 1, 0, newCol);
    } else {
      nextCols.push(newCol);
    }
    const nextRows = sheet.rows.map((r) => ({
      ...r,
      cells: {
        ...r.cells,
        [newCol.id]: r.costFcfa && r.costFcfa > 0 ? String(r.costFcfa) : '',
      },
    }));
    return {
      sheet: {
        ...sheet,
        columns: nextCols,
        rows: nextRows,
        updatedAt: new Date().toISOString(),
      },
      active: true,
    };
  }

  if (!existing) return { sheet, active: false };
  const nextCols = sheet.columns.filter((c) => c.id !== existing.id);
  const nextRows = sheet.rows.map((r) => {
    const parsedCost = parseCostCellValue(r.cells[existing.id]);
    const nextCells = { ...r.cells };
    delete nextCells[existing.id];
    const nextStyles = r.styles ? { ...r.styles } : undefined;
    if (nextStyles) delete nextStyles[existing.id];
    return {
      ...r,
      costFcfa: parsedCost > 0 ? parsedCost : r.costFcfa,
      cells: nextCells,
      styles: nextStyles,
    };
  });
  return {
    sheet: {
      ...sheet,
      columns: nextCols,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    },
    active: false,
  };
}

/**
 * Active ou masque la colonne optionnelle "LIEU / ZONE" derrière la colonne PRIX (FCFA)
 * (ou juste derrière SATISFAIT (OK / S) si la colonne PRIX n'est pas affichée).
 */
export function toggleOptionalLocationColumnInSheet(
  sheet: WorkBoardSheet,
  visible?: boolean
): { sheet: WorkBoardSheet; active: boolean } {
  const existing = sheet.columns.find((c) => isLocationColumn(c));
  const shouldShow = visible !== undefined ? visible : !existing;

  if (shouldShow) {
    if (existing) return { sheet, active: true };
    const newCol = createOptionalLocationColumn();
    const nextCols = [...sheet.columns];
    const statusIdx = nextCols.findIndex((c) => isStatusColumn(c));
    const costIdx = nextCols.findIndex((c) => isCostColumn(c));
    if (costIdx >= 0 && (statusIdx < 0 || costIdx > statusIdx)) {
      nextCols.splice(costIdx + 1, 0, newCol);
    } else if (statusIdx >= 0) {
      nextCols.splice(statusIdx + 1, 0, newCol);
    } else {
      nextCols.push(newCol);
    }
    const nextRows = sheet.rows.map((r) => ({
      ...r,
      cells: {
        ...r.cells,
        [newCol.id]: r.location ? String(r.location) : '',
      },
    }));
    return {
      sheet: {
        ...sheet,
        columns: nextCols,
        rows: nextRows,
        updatedAt: new Date().toISOString(),
      },
      active: true,
    };
  }

  if (!existing) return { sheet, active: false };
  const nextCols = sheet.columns.filter((c) => c.id !== existing.id);
  const nextRows = sheet.rows.map((r) => {
    const locVal = String(r.cells[existing.id] || '').trim();
    const nextCells = { ...r.cells };
    delete nextCells[existing.id];
    const nextStyles = r.styles ? { ...r.styles } : undefined;
    if (nextStyles) delete nextStyles[existing.id];
    return {
      ...r,
      location: locVal || r.location,
      cells: nextCells,
      styles: nextStyles,
    };
  });
  return {
    sheet: {
      ...sheet,
      columns: nextCols,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    },
    active: false,
  };
}

/**
 * Vérifie si une ligne possède au moins une vraie donnée métier écrite
 * (hors colonne N° et hors colonne SATISFAIT (OK / S)).
 * Tant qu'il n'y a aucune écriture dans la ligne, on ne peut pas la cocher OK.
 */
export function isRowContentFilled(sheet: WorkBoardSheet, row: WorkBoardRow): boolean {
  const ignoredIds = new Set(
    sheet.columns.filter((c) => c.isRowIndex || isStatusColumn(c)).map((c) => c.id)
  );
  return Object.entries(row.cells).some(
    ([colId, val]) => !ignoredIds.has(colId) && String(val || '').trim().length > 0
  );
}

export function parsePriorityRank(raw: unknown): number | null {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return null;
  const cleaned = s.replace(/^P/, '').trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isInteger(num) && num >= 1 && num <= 999 ? num : null;
}

export function getUsedPrioritiesInSheet(sheet: WorkBoardSheet, excludeRowId?: string): Set<number> {
  const pCol = sheet.columns.find((c) => isPriorityColumn(c));
  const used = new Set<number>();
  if (!pCol) return used;
  for (const r of sheet.rows) {
    if (excludeRowId && r.id === excludeRowId) continue;
    const rank = parsePriorityRank(r.cells[pCol.id]);
    if (rank !== null) used.add(rank);
  }
  return used;
}

export function getNextAvailablePriority(sheet: WorkBoardSheet, excludeRowId?: string): number {
  const used = getUsedPrioritiesInSheet(sheet, excludeRowId);
  let candidate = 1;
  while (used.has(candidate)) candidate++;
  return candidate;
}

/**
 * Définit une priorité unique (1, 2, 3...) sur une ligne.
 * Empêche deux tâches d'avoir le même numéro de priorité dans un même tableau.
 */
export function setUniquePriorityInSheet(
  sheet: WorkBoardSheet,
  rowId: string,
  colId: string,
  rawValue: string
): { ok: boolean; sheet: WorkBoardSheet; conflictRowNumber?: number; error?: string } {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed) {
    return {
      ok: true,
      sheet: updateCellValueInSheet(sheet, rowId, colId, ''),
    };
  }
  const rank = parsePriorityRank(trimmed);
  if (rank === null) {
    return {
      ok: false,
      sheet,
      error: 'Saisissez un numéro de priorité entier (1, 2, 3...).',
    };
  }
  const conflictIdx = sheet.rows.findIndex(
    (r) => r.id !== rowId && parsePriorityRank(r.cells[colId]) === rank
  );
  if (conflictIdx >= 0) {
    return {
      ok: false,
      sheet,
      conflictRowNumber: conflictIdx + 1,
      error: `La priorité ${rank} est déjà attribuée à la ligne ${conflictIdx + 1}. Choisissez un autre numéro.`,
    };
  }
  const updated = updateCellValueInSheet(sheet, rowId, colId, String(rank));
  return { ok: true, sheet: updated };
}

/**
 * Trie les lignes du tableau par ordre de priorité croissant (1, 2, 3...),
 * suivi des tâches remplies sans priorité, puis des lignes vides en bas,
 * et renumérote automatiquement N°.
 */
export function sortSheetRowsByPriority(sheet: WorkBoardSheet): {
  sheet: WorkBoardSheet;
  prioritizedCount: number;
} {
  const pCol = sheet.columns.find((c) => isPriorityColumn(c));
  if (!pCol) return { sheet, prioritizedCount: 0 };

  const indexed = sheet.rows.map((row, idx) => ({
    row,
    idx,
    rank: parsePriorityRank(row.cells[pCol.id]),
    filled: isRowContentFilled(sheet, row),
  }));

  const prioritized = indexed
    .filter((item) => item.rank !== null)
    .sort((a, b) => (a.rank! - b.rank!) || (a.idx - b.idx));
  const filledNoPrio = indexed.filter((item) => item.rank === null && item.filled);
  const blanks = indexed.filter((item) => item.rank === null && !item.filled);

  const sortedRows = [...prioritized, ...filledNoPrio, ...blanks].map((x) => x.row);
  const nextSheet = renumberSheetRows({
    ...sheet,
    rows: sortedRows,
    updatedAt: new Date().toISOString(),
  });
  return { sheet: nextSheet, prioritizedCount: prioritized.length };
}

export type WorkBoardDateSortMode = 'date_asc' | 'deadline_urgent';

function parseBoardDateTimestamp(raw: unknown, referenceMonthKey?: string): number | null {
  const s = String(raw ?? '').trim();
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
  const ts = Date.UTC(year, month - 1, day);
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Trie les lignes du tableau par date de manière croissante :
 * - mode 'date_asc' : ordre chronologique croissant (dates déjà arrivées / dépassées en haut → aujourd'hui → dates à venir en bas)
 * - mode 'deadline_urgent' : tâches non terminées d'abord par échéance (retards & aujourd'hui en haut → à venir), puis tâches terminées (OK) classées par date en dessous
 * Les lignes vides restent toujours en bas et la colonne N° est renumérotée.
 */
export function sortSheetRowsByDate(
  sheet: WorkBoardSheet,
  mode: WorkBoardDateSortMode = 'date_asc',
  todayIso?: string
): {
  sheet: WorkBoardSheet;
  datedCount: number;
  arrivedCount: number;
  upcomingCount: number;
} {
  const dateCol = sheet.columns.find(
    (c) => c.key === 'date' || c.label.trim().toUpperCase() === 'DATE'
  );
  const deadlineCol = sheet.columns.find(
    (c) =>
      c.key === 'deadline' ||
      c.label
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase()
        .includes('DELAI')
  );
  const statusCol = sheet.columns.find((c) => isStatusColumn(c));
  if (!dateCol && !deadlineCol) {
    return { sheet, datedCount: 0, arrivedCount: 0, upcomingCount: 0 };
  }

  const refMk = sheet.monthKey || getCurrentMonthKey();
  const todayStr = todayIso || new Date().toISOString().slice(0, 10);
  const todayTs = parseBoardDateTimestamp(todayStr, refMk) ?? Date.now();

  const indexed = sheet.rows.map((row, idx) => {
    const dateTs = dateCol ? parseBoardDateTimestamp(row.cells[dateCol.id], refMk) : null;
    const deadlineTs = deadlineCol ? parseBoardDateTimestamp(row.cells[deadlineCol.id], refMk) : null;
    const effectiveTs =
      mode === 'deadline_urgent' ? (deadlineTs ?? dateTs) : (dateTs ?? deadlineTs);
    const sVal = statusCol ? String(row.cells[statusCol.id] || '').trim().toUpperCase() : '';
    const isDone = Boolean(
      row.done ||
        sVal === 'OK' ||
        sVal === 'FAIT' ||
        sVal === 'CLOS' ||
        sVal === 'TERMINE' ||
        sVal === 'TERMINÉ' ||
        sVal === 'SATISFAIT'
    );
    const filled = isRowContentFilled(sheet, row);
    return { row, idx, effectiveTs, isDone, filled };
  });

  const datedFilled = indexed.filter((item) => item.filled && item.effectiveTs !== null);
  const arrivedCount = datedFilled.filter((item) => item.effectiveTs! <= todayTs).length;
  const upcomingCount = datedFilled.filter((item) => item.effectiveTs! > todayTs).length;

  let sortedRows: WorkBoardRow[];
  if (mode === 'deadline_urgent') {
    const openArrived = indexed
      .filter((item) => item.filled && !item.isDone && item.effectiveTs !== null && item.effectiveTs <= todayTs)
      .sort((a, b) => (a.effectiveTs! - b.effectiveTs!) || (a.idx - b.idx));
    const openUpcoming = indexed
      .filter((item) => item.filled && !item.isDone && item.effectiveTs !== null && item.effectiveTs > todayTs)
      .sort((a, b) => (a.effectiveTs! - b.effectiveTs!) || (a.idx - b.idx));
    const openNoDate = indexed.filter(
      (item) => item.filled && !item.isDone && item.effectiveTs === null
    );
    const doneRows = indexed
      .filter((item) => item.filled && item.isDone)
      .sort((a, b) => {
        if (a.effectiveTs !== null && b.effectiveTs !== null) {
          return (a.effectiveTs - b.effectiveTs) || (a.idx - b.idx);
        }
        if (a.effectiveTs !== null) return -1;
        if (b.effectiveTs !== null) return 1;
        return a.idx - b.idx;
      });
    const blanks = indexed.filter((item) => !item.filled);
    sortedRows = [...openArrived, ...openUpcoming, ...openNoDate, ...doneRows, ...blanks].map(
      (x) => x.row
    );
  } else {
    const dated = indexed
      .filter((item) => item.filled && item.effectiveTs !== null)
      .sort((a, b) => (a.effectiveTs! - b.effectiveTs!) || (a.idx - b.idx));
    const filledNoDate = indexed.filter((item) => item.filled && item.effectiveTs === null);
    const blanks = indexed.filter((item) => !item.filled);
    sortedRows = [...dated, ...filledNoDate, ...blanks].map((x) => x.row);
  }

  const nextSheet = renumberSheetRows({
    ...sheet,
    rows: sortedRows,
    updatedAt: new Date().toISOString(),
  });
  return {
    sheet: nextSheet,
    datedCount: datedFilled.length,
    arrivedCount,
    upcomingCount,
  };
}

export function deleteColumnFromSheet(sheet: WorkBoardSheet, colId: string): WorkBoardSheet {
  // Empêche de supprimer la dernière colonne restante, la colonne N° ou la colonne protégée SATISFAIT (OK / S)
  const target = sheet.columns.find((c) => c.id === colId);
  if (!target || target.isRowIndex || isStatusColumn(target) || sheet.columns.length <= 2) {
    return sheet;
  }
  const nextCols = sheet.columns.filter((c) => c.id !== colId);
  const nextRows = sheet.rows.map((r) => {
    const nextCells = { ...r.cells };
    delete nextCells[colId];
    const nextStyles = r.styles ? { ...r.styles } : undefined;
    if (nextStyles) delete nextStyles[colId];
    return {
      ...r,
      cells: nextCells,
      styles: nextStyles,
    };
  });
  return {
    ...sheet,
    columns: nextCols,
    rows: nextRows,
    updatedAt: new Date().toISOString(),
  };
}

export function resizeColumnInSheet(
  sheet: WorkBoardSheet,
  colId: string,
  width: number
): WorkBoardSheet {
  const clamped = Math.max(38, Math.min(560, Math.round(width)));
  return {
    ...sheet,
    columns: sheet.columns.map((c) => (c.id === colId ? { ...c, width: clamped } : c)),
    updatedAt: new Date().toISOString(),
  };
}

export function resizeRowInSheet(
  sheet: WorkBoardSheet,
  rowId: string,
  height: number
): WorkBoardSheet {
  const clamped = Math.max(30, Math.min(320, Math.round(height)));
  return {
    ...sheet,
    rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, height: clamped } : r)),
    updatedAt: new Date().toISOString(),
  };
}

export function resizeAllRowsInSheet(
  sheet: WorkBoardSheet,
  height: number
): WorkBoardSheet {
  const clamped = Math.max(30, Math.min(320, Math.round(height)));
  return {
    ...sheet,
    rows: sheet.rows.map((r) => ({ ...r, height: clamped })),
    updatedAt: new Date().toISOString(),
  };
}

export function autoFitColumnWidthInSheet(
  sheet: WorkBoardSheet,
  colId: string
): WorkBoardSheet {
  const col = sheet.columns.find((c) => c.id === colId);
  if (!col) return sheet;
  let longest = col.label.length;
  for (const r of sheet.rows) {
    const val = String(r.cells[colId] || '');
    for (const line of val.split('\n')) {
      if (line.length > longest) longest = line.length;
    }
  }
  const idealWidth = Math.max(col.isRowIndex ? 44 : 64, Math.min(480, Math.round(longest * 8.4 + 28)));
  return resizeColumnInSheet(sheet, colId, idealWidth);
}

/**
 * Neutralise les formules Excel/CSV malveillantes (=, +, -, @, tab, CR) lors d'un export tableur.
 */
export function sanitizeSpreadsheetFormulaCell(raw: unknown): string {
  const s = String(raw ?? '');
  if (!s) return '';
  if (/^[\t\r\n]*[=+\-@]/.test(s)) {
    // Préserver les dates courtes type "15-12" ou nombres négatifs simples (-12.5)
    if (/^-\d+(?:[.,]\d+)?$/.test(s.trim())) return s;
    return `'${s}`;
  }
  return s;
}

/**
 * Valide une couleur hexadécimale avant injection dans du CSS/HTML imprimé (anti-XSS).
 */
export function sanitizeCssHexColor(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
}

export function updateCellValueInSheet(
  sheet: WorkBoardSheet,
  rowId: string,
  colId: string,
  value: string
): WorkBoardSheet {
  const col = sheet.columns.find((c) => c.id === colId);
  const isStatCol = Boolean(col && isStatusColumn(col));
  const isPriceCol = Boolean(col && isCostColumn(col));
  const isLocCol = Boolean(col && isLocationColumn(col));
  const upper = value.trim().toUpperCase();
  const isNowDoneStatus =
    upper === 'OK' || upper === 'FAIT' || upper === 'CLOS' || upper === 'TERMINE' || upper === 'TERMINÉ';
  const todayIso = new Date().toISOString().slice(0, 10);

  return {
    ...sheet,
    rows: sheet.rows.map((r) => {
      if (r.id !== rowId) return r;
      // Tant qu'il n'y a aucune écriture dans la ligne, impossible de mettre OK / Satisfait
      if (isStatCol && isNowDoneStatus && !isRowContentFilled(sheet, r)) {
        return r;
      }
      const nextCells = {
        ...r.cells,
        [colId]: value,
      };
      const rowAfterEdit: WorkBoardRow = { ...r, cells: nextCells };
      const stillHasContent = isRowContentFilled(sheet, rowAfterEdit);

      // Si l'utilisateur efface tout le texte d'une ligne déjà cochée, on décoche automatiquement OK
      if (!stillHasContent) {
        const sCol = sheet.columns.find((c) => isStatusColumn(c));
        if (sCol) nextCells[sCol.id] = '';
        return {
          ...r,
          done: false,
          completedAt: undefined,
          costFcfa: undefined,
          location: undefined,
          cells: nextCells,
        };
      }

      const nextDone = isStatCol ? (isNowDoneStatus ? true : upper === '' ? false : r.done) : r.done;
      const nextCompletedAt =
        isStatCol && isNowDoneStatus
          ? r.completedAt || todayIso
          : isStatCol && upper === ''
          ? undefined
          : r.completedAt;
      const nextCostFcfa = isPriceCol
        ? parseCostCellValue(value) || undefined
        : r.costFcfa;
      const nextLocation = isLocCol ? value.trim() || undefined : r.location;
      return {
        ...r,
        done: nextDone,
        completedAt: nextCompletedAt,
        costFcfa: nextCostFcfa,
        location: nextLocation,
        cells: nextCells,
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Coche ou décoche une tâche dans la colonne protégée SATISFAIT (OK / S).
 * Refuse automatiquement si la ligne ne contient encore aucune écriture.
 */
export function toggleRowDoneInSheet(
  sheet: WorkBoardSheet,
  rowId: string,
  explicitDone?: boolean
): WorkBoardSheet {
  const sCol = sheet.columns.find((c) => isStatusColumn(c));
  const todayIso = new Date().toISOString().slice(0, 10);

  return {
    ...sheet,
    rows: sheet.rows.map((r) => {
      if (r.id !== rowId) return r;
      const curS = sCol ? String(r.cells[sCol.id] || '').trim().toUpperCase() : '';
      const currentlyDone = Boolean(
        r.done || curS === 'OK' || curS === 'FAIT' || curS === 'CLOS' || curS === 'TERMINE' || curS === 'TERMINÉ'
      );
      const nextDone = explicitDone !== undefined ? explicitDone : !currentlyDone;

      // Règle métier : impossible de cocher OK sur une ligne totalement vide
      if (nextDone && !isRowContentFilled(sheet, r)) {
        return r;
      }

      const nextCells = { ...r.cells };
      if (sCol) {
        if (nextDone) {
          nextCells[sCol.id] = 'OK';
        } else if (curS === 'OK' || curS === 'FAIT' || curS === 'CLOS' || curS === 'TERMINE' || curS === 'TERMINÉ') {
          nextCells[sCol.id] = '';
        }
      }
      return {
        ...r,
        done: nextDone,
        completedAt: nextDone ? r.completedAt || todayIso : undefined,
        cells: nextCells,
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Active ou désactive l'affichage de la colonne protégée de cases à cocher ("Fait").
 * Seul ce contrôle dédié (menu en haut) permet de la masquer ou la réafficher.
 */
export function toggleSheetDoneColumn(sheet: WorkBoardSheet, visible?: boolean): WorkBoardSheet {
  const current = sheet.showDoneColumn !== false;
  const next = visible !== undefined ? visible : !current;
  return {
    ...sheet,
    showDoneColumn: next,
    updatedAt: new Date().toISOString(),
  };
}

export function updateCellStyleInSheet(
  sheet: WorkBoardSheet,
  rowId: string,
  colId: string,
  patch: Partial<WorkBoardCellStyle>
): WorkBoardSheet {
  return {
    ...sheet,
    rows: sheet.rows.map((r) => {
      if (r.id !== rowId) return r;
      const existing = r.styles?.[colId] || {};
      return {
        ...r,
        styles: {
          ...(r.styles || {}),
          [colId]: {
            ...existing,
            ...patch,
          },
        },
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function applyStyleToRowInSheet(
  sheet: WorkBoardSheet,
  rowId: string,
  patch: Partial<WorkBoardCellStyle>
): WorkBoardSheet {
  return {
    ...sheet,
    rows: sheet.rows.map((r) => {
      if (r.id !== rowId) return r;
      const nextStyles: Record<string, WorkBoardCellStyle> = { ...(r.styles || {}) };
      for (const col of sheet.columns) {
        if (col.isRowIndex) continue;
        nextStyles[col.id] = { ...(nextStyles[col.id] || {}), ...patch };
      }
      return { ...r, styles: nextStyles };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function applyStyleToColumnInSheet(
  sheet: WorkBoardSheet,
  colId: string,
  patch: Partial<WorkBoardCellStyle>
): WorkBoardSheet {
  return {
    ...sheet,
    rows: sheet.rows.map((r) => ({
      ...r,
      styles: {
        ...(r.styles || {}),
        [colId]: {
          ...(r.styles?.[colId] || {}),
          ...patch,
        },
      },
    })),
    updatedAt: new Date().toISOString(),
  };
}

export function computeDailyTrackerAverage(tracker?: Record<string, string>): {
  average: number | null;
  filledDays: number;
} {
  if (!tracker) return { average: null, filledDays: 0 };
  const nums: number[] = [];
  for (const raw of Object.values(tracker)) {
    const cleaned = String(raw || '')
      .replace('%', '')
      .replace(',', '.')
      .trim();
    if (!cleaned) continue;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      nums.push(parsed);
    }
  }
  if (nums.length === 0) return { average: null, filledDays: 0 };
  const avg = nums.reduce((acc, v) => acc + v, 0) / nums.length;
  return {
    average: Math.round(avg * 10) / 10,
    filledDays: nums.length,
  };
}

export function countSheetMetrics(sheet: WorkBoardSheet): {
  filledRows: number;
  doneRows: number;
  priorityOneRows: number;
  percentDone: number;
} {
  const sCol = sheet.columns.find((c) => isStatusColumn(c));
  const pCol = sheet.columns.find((c) => isPriorityColumn(c));

  let filledRows = 0;
  let doneRows = 0;
  let priorityOneRows = 0;

  for (const row of sheet.rows) {
    if (!isRowContentFilled(sheet, row)) continue;
    filledRows += 1;

    const sVal = sCol ? String(row.cells[sCol.id] || '').trim().toUpperCase() : '';
    if (
      row.done ||
      sVal === 'OK' ||
      sVal === 'FAIT' ||
      sVal === 'CLOS' ||
      sVal === 'TERMINE' ||
      sVal === 'TERMINÉ'
    ) {
      doneRows += 1;
    }
    if (pCol) {
      const rank = parsePriorityRank(row.cells[pCol.id]);
      if (rank === 1) {
        priorityOneRows += 1;
      }
    }
  }

  const percentDone = filledRows > 0 ? Math.round((doneRows / filledRows) * 100) : 0;
  return { filledRows, doneRows, priorityOneRows, percentDone };
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_WB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function stripDangerousKeysDeep<T>(input: T, depth = 0): T {
  if (depth > 8 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeysDeep(item, depth + 1)) as unknown as T;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input as Record<string, any>)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = stripDangerousKeysDeep(v, depth + 1);
  }
  return out as T;
}

function upgradeLegacyColumnMeta(col: WorkBoardColumn): WorkBoardColumn {
  const upper = String(col.label || '').trim().toUpperCase();
  if (col.key === 'e' || upper === 'E') {
    return {
      ...col,
      key: 'e',
      label: upper === 'E' ? 'ÉTAT MACHINE (E)' : col.label,
      width: col.width < 118 ? 132 : col.width,
    };
  }
  if (col.key === 'p' || upper === 'P') {
    return {
      ...col,
      key: 'p',
      label: upper === 'P' ? 'PRIORITÉ (P)' : col.label,
      width: col.width < 104 ? 112 : col.width,
      headerColor: col.headerColor || '#dc2626',
    };
  }
  if (col.key === 'r' || upper === 'R') {
    return {
      ...col,
      key: 'r',
      label: upper === 'R' ? 'RAPPORTER (R)' : col.label,
      width: col.width < 108 ? 118 : col.width,
    };
  }
  if (col.key === 's' || upper === 'S') {
    return {
      ...col,
      key: 's',
      label: upper === 'S' ? 'SATISFAIT (OK / S)' : col.label,
      width: col.width < 136 ? 146 : col.width,
    };
  }
  return col;
}

export function sanitizeLoadedWorkbook(parsed: unknown): WorkBoardsWorkbook | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const clean = stripDangerousKeysDeep(parsed as WorkBoardsWorkbook);
  if (!Array.isArray(clean.sheets) || clean.sheets.length === 0) return null;
  const safeSheets: WorkBoardSheet[] = clean.sheets
    .filter((s) => s && typeof s === 'object' && Array.isArray(s.columns) && Array.isArray(s.rows))
    .slice(0, 20)
    .map((s) => {
      const upgradedCols: WorkBoardColumn[] = s.columns
        .filter((c) => c && typeof c === 'object' && !FORBIDDEN_KEYS.has(String(c.id || '')))
        .slice(0, 40)
        .map((c) =>
          upgradeLegacyColumnMeta({
            ...c,
            id: SAFE_WB_ID_RE.test(String(c.id || '')) ? String(c.id) : makeWorkBoardId('col'),
            width: Math.max(38, Math.min(560, Math.round(Number(c.width) || 100))),
            headerColor: c.headerColor ? sanitizeCssHexColor(c.headerColor, '') || undefined : undefined,
            headerBg: c.headerBg ? sanitizeCssHexColor(c.headerBg, '') || undefined : undefined,
          })
        );

      const ignoredForContent = new Set(
        upgradedCols.filter((c) => c.isRowIndex || isStatusColumn(c)).map((c) => c.id)
      );
      const sCol = upgradedCols.find((c) => isStatusColumn(c));

      const safeRows: WorkBoardRow[] = s.rows
        .filter((r) => r && typeof r === 'object' && !FORBIDDEN_KEYS.has(String(r.id || '')))
        .slice(0, 400)
        .map((r) => {
          const cells = r.cells && typeof r.cells === 'object' ? { ...r.cells } : {};
          const hasRealContent = Object.entries(cells).some(
            ([cid, val]) => !ignoredForContent.has(cid) && String(val || '').trim().length > 0
          );
          if (!hasRealContent && sCol) {
            cells[sCol.id] = '';
          }
          return {
            ...r,
            id: SAFE_WB_ID_RE.test(String(r.id || '')) ? String(r.id) : makeWorkBoardId('row'),
            height: r.height ? Math.max(30, Math.min(320, Math.round(Number(r.height) || 38))) : undefined,
            done: hasRealContent ? Boolean(r.done) : false,
            completedAt:
              hasRealContent && typeof r.completedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.completedAt)
                ? r.completedAt
                : undefined,
            costFcfa:
              r.costFcfa !== undefined && Number.isFinite(Number(r.costFcfa))
                ? Math.max(0, Math.min(1_000_000_000, Math.round(Number(r.costFcfa))))
                : undefined,
            location:
              typeof r.location === 'string' && r.location.trim()
                ? r.location.trim().slice(0, 140)
                : undefined,
            sourceSheetId:
              typeof r.sourceSheetId === 'string' && SAFE_WB_ID_RE.test(r.sourceSheetId)
                ? r.sourceSheetId
                : undefined,
            sourceRowId:
              typeof r.sourceRowId === 'string' && SAFE_WB_ID_RE.test(r.sourceRowId) ? r.sourceRowId : undefined,
            cells,
            styles: r.styles && typeof r.styles === 'object' ? r.styles : {},
          };
        });

      return {
        ...s,
        id: SAFE_WB_ID_RE.test(String(s.id || '')) ? String(s.id) : makeWorkBoardId('sheet'),
        kind: s.kind === 'weekly' ? 'weekly' : s.kind === 'monthly' ? 'monthly' : 'daily',
        showDoneColumn: s.showDoneColumn !== false,
        monthKey: SAFE_MONTH_KEY_RE.test(String(s.monthKey || '')) ? String(s.monthKey) : getCurrentMonthKey(),
        columns: upgradedCols,
        rows: safeRows,
      };
    });
  if (safeSheets.length === 0) return null;

  // Garantir la présence d'un onglet "Activités du Mois" même sur les anciens classeurs sauvegardés
  if (!safeSheets.some((s) => s.kind === 'monthly')) {
    safeSheets.push(createMonthlyBoardSheet({ monthKey: getCurrentMonthKey() }));
  }

  const safeArchives: Record<string, MonthlyWorkBoardArchive> = {};
  if (clean.monthlyArchives && typeof clean.monthlyArchives === 'object' && !Array.isArray(clean.monthlyArchives)) {
    for (const [mk, arch] of Object.entries(clean.monthlyArchives).slice(0, 36)) {
      if (!SAFE_MONTH_KEY_RE.test(mk) || !arch || typeof arch !== 'object') continue;
      const entries: MonthlyWorkBoardEntry[] = Array.isArray(arch.entries)
        ? arch.entries.slice(0, 400).map((e, idx) => ({
            id: SAFE_WB_ID_RE.test(String(e?.id || '')) ? String(e.id) : `ment_${mk}_${idx}`,
            sourceSheetId: SAFE_WB_ID_RE.test(String(e?.sourceSheetId || '')) ? String(e.sourceSheetId) : 'sheet_daily_main',
            sourceRowId: SAFE_WB_ID_RE.test(String(e?.sourceRowId || '')) ? String(e.sourceRowId) : `row_${idx}`,
            sourceKind: e?.sourceKind === 'weekly' ? 'weekly' : e?.sourceKind === 'monthly' ? 'monthly' : 'daily',
            date: String(e?.date || '').slice(0, 24),
            zone: String(e?.zone || '').slice(0, 120),
            problem: String(e?.problem || '').slice(0, 240),
            action: String(e?.action || '').slice(0, 280),
            priority: String(e?.priority || '').slice(0, 20),
            rValue: String(e?.rValue || '').slice(0, 20),
            team: String(e?.team || '').slice(0, 120),
            deadline: String(e?.deadline || '').slice(0, 24),
            status: String(e?.status || '').slice(0, 24),
            done: Boolean(e?.done),
            completedAt: typeof e?.completedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.completedAt) ? e.completedAt : undefined,
            costFcfa: Number.isFinite(Number(e?.costFcfa)) ? Math.max(0, Math.min(1_000_000_000, Math.round(Number(e.costFcfa)))) : 0,
            location: typeof e?.location === 'string' && e.location.trim() ? e.location.trim().slice(0, 140) : undefined,
            monthKey: mk,
            updatedAt: String(e?.updatedAt || new Date().toISOString()).slice(0, 40),
          }))
        : [];
      const dt: Record<string, string> = {};
      if (arch.dailyTracker && typeof arch.dailyTracker === 'object') {
        for (const [d, v] of Object.entries(arch.dailyTracker)) {
          if (/^(0[1-9]|[12][0-9]|3[01])$/.test(d)) dt[d] = String(v || '').slice(0, 12);
        }
      }
      const wt: Record<string, string> = {};
      if (arch.weeklyTracker && typeof arch.weeklyTracker === 'object') {
        for (const [w, v] of Object.entries(arch.weeklyTracker)) {
          if (/^S[1-5]$/.test(w)) wt[w] = String(v || '').slice(0, 12);
        }
      }
      safeArchives[mk] = {
        monthKey: mk,
        label: String(arch.label || formatMonthKeyFr(mk)).slice(0, 40),
        updatedAt: String(arch.updatedAt || new Date().toISOString()).slice(0, 40),
        dailyTracker: dt,
        weeklyTracker: wt,
        entries,
      };
    }
  }

  const activeId = safeSheets.some((s) => s.id === clean.activeSheetId) ? clean.activeSheetId : safeSheets[0].id;
  return { version: 1, activeSheetId: activeId, sheets: safeSheets, monthlyArchives: safeArchives };
}

export function formatShortFrDate(dateIso?: string): string {
  if (!dateIso) {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  const parts = dateIso.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}`;
  }
  return dateIso;
}
