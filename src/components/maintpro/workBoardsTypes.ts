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

export type WorkBoardKind = 'daily' | 'weekly';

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
  key: string; // e.g. 'num', 'date', 'zone', 'problem', 'e', 'action', 'p', 'r', 'team', 'deadline', 's', or 'custom_...'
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
  /** Bande mensuelle 01..31 (pourcentage journalier ex: "100%", "84%") — utilisée sur les tableaux journaliers */
  dailyTracker?: Record<string, string>;
  /** Notes de bas de tableau (Dépannages / Permanences / Consignes) — utilisée sur les tableaux hebdo/projets */
  footerNotes?: string;
  updatedAt: string;
}

export interface WorkBoardsWorkbook {
  version: number;
  activeSheetId: string;
  sheets: WorkBoardSheet[];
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

/**
 * Colonnes officielles du tableau "POINT DES TRAVAUX JOURNALIERS"
 * Ordre exact : N° | DATE | ZON./MAC. | PROBLEME | E | ACTION | P | R | EQUIPE | DELAI | S
 */
export function createDailyColumns(): WorkBoardColumn[] {
  return [
    { id: 'col_num', key: 'num', label: 'N°', width: 46, defaultAlign: 'center', isRowIndex: true },
    { id: 'col_date', key: 'date', label: 'DATE', width: 82, defaultAlign: 'center' },
    { id: 'col_zone', key: 'zone', label: 'ZON./MAC.', width: 138, defaultAlign: 'left' },
    { id: 'col_problem', key: 'problem', label: 'PROBLEME', width: 235, defaultAlign: 'left' },
    { id: 'col_e', key: 'e', label: 'E', width: 44, defaultAlign: 'center' },
    { id: 'col_action', key: 'action', label: 'ACTION', width: 250, defaultAlign: 'left' },
    { id: 'col_p', key: 'p', label: 'P', width: 44, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_r', key: 'r', label: 'R', width: 44, defaultAlign: 'center' },
    { id: 'col_team', key: 'team', label: 'EQUIPE', width: 155, defaultAlign: 'left' },
    { id: 'col_deadline', key: 'deadline', label: 'DELAI', width: 88, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_s', key: 's', label: 'S', width: 52, defaultAlign: 'center' },
  ];
}

/**
 * Colonnes officielles du tableau "POINT DES TRAVAUX HEBDO. / PROJETS"
 * Ordre exact : N° | DATE | ZON./MAC. | PROBLEME | ACTION | P | R | EQUIPE | DELAI | S
 */
export function createWeeklyColumns(): WorkBoardColumn[] {
  return [
    { id: 'col_num', key: 'num', label: 'N°', width: 46, defaultAlign: 'center', isRowIndex: true },
    { id: 'col_date', key: 'date', label: 'DATE', width: 86, defaultAlign: 'center' },
    { id: 'col_zone', key: 'zone', label: 'ZON./MAC.', width: 145, defaultAlign: 'left' },
    { id: 'col_problem', key: 'problem', label: 'PROBLEME', width: 255, defaultAlign: 'left' },
    { id: 'col_action', key: 'action', label: 'ACTION', width: 295, defaultAlign: 'left' },
    { id: 'col_p', key: 'p', label: 'P', width: 46, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_r', key: 'r', label: 'R', width: 46, defaultAlign: 'center' },
    { id: 'col_team', key: 'team', label: 'EQUIPE', width: 165, defaultAlign: 'left' },
    { id: 'col_deadline', key: 'deadline', label: 'DELAI', width: 96, headerColor: '#dc2626', defaultAlign: 'center' },
    { id: 'col_s', key: 's', label: 'S', width: 52, defaultAlign: 'center' },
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
    dailyTracker: tracker,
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
    footerNotes,
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultWorkbook(withSampleData = false): WorkBoardsWorkbook {
  const daily = createDailyBoardSheet({ withSampleData });
  const weekly = createWeeklyBoardSheet({ withSampleData });
  return {
    version: 1,
    activeSheetId: daily.id,
    sheets: [daily, weekly],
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

export function deleteColumnFromSheet(sheet: WorkBoardSheet, colId: string): WorkBoardSheet {
  // Empêche de supprimer la dernière colonne restante ou la colonne N°
  const target = sheet.columns.find((c) => c.id === colId);
  if (!target || target.isRowIndex || sheet.columns.length <= 2) {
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
  return {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === rowId
        ? {
            ...r,
            cells: {
              ...r.cells,
              [colId]: value,
            },
          }
        : r
    ),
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
} {
  const indexIds = new Set(sheet.columns.filter((c) => c.isRowIndex).map((c) => c.id));
  const sCol = sheet.columns.find((c) => c.key === 's' || c.label.trim().toUpperCase() === 'S');
  const pCol = sheet.columns.find((c) => c.key === 'p' || c.label.trim().toUpperCase() === 'P');

  let filledRows = 0;
  let doneRows = 0;
  let priorityOneRows = 0;

  for (const row of sheet.rows) {
    const hasContent = Object.entries(row.cells).some(
      ([colId, val]) => !indexIds.has(colId) && String(val || '').trim().length > 0
    );
    if (!hasContent) continue;
    filledRows += 1;

    if (sCol) {
      const sVal = String(row.cells[sCol.id] || '').trim().toUpperCase();
      if (sVal === 'OK' || sVal === 'FAIT' || sVal === 'CLOS' || sVal === 'TERMINE' || sVal === 'TERMINÉ') {
        doneRows += 1;
      }
    }
    if (pCol) {
      const pVal = String(row.cells[pCol.id] || '').trim().toUpperCase();
      if (pVal === '1' || pVal === 'P1' || pVal === 'URGENT') {
        priorityOneRows += 1;
      }
    }
  }

  return { filledRows, doneRows, priorityOneRows };
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_WB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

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

export function sanitizeLoadedWorkbook(parsed: unknown): WorkBoardsWorkbook | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const clean = stripDangerousKeysDeep(parsed as WorkBoardsWorkbook);
  if (!Array.isArray(clean.sheets) || clean.sheets.length === 0) return null;
  const safeSheets: WorkBoardSheet[] = clean.sheets
    .filter((s) => s && typeof s === 'object' && Array.isArray(s.columns) && Array.isArray(s.rows))
    .slice(0, 20)
    .map((s) => ({
      ...s,
      id: SAFE_WB_ID_RE.test(String(s.id || '')) ? String(s.id) : makeWorkBoardId('sheet'),
      columns: s.columns
        .filter((c) => c && typeof c === 'object' && !FORBIDDEN_KEYS.has(String(c.id || '')))
        .slice(0, 40)
        .map((c) => ({
          ...c,
          id: SAFE_WB_ID_RE.test(String(c.id || '')) ? String(c.id) : makeWorkBoardId('col'),
          width: Math.max(38, Math.min(560, Math.round(Number(c.width) || 100))),
          headerColor: c.headerColor ? sanitizeCssHexColor(c.headerColor, '') || undefined : undefined,
          headerBg: c.headerBg ? sanitizeCssHexColor(c.headerBg, '') || undefined : undefined,
        })),
      rows: s.rows
        .filter((r) => r && typeof r === 'object' && !FORBIDDEN_KEYS.has(String(r.id || '')))
        .slice(0, 400)
        .map((r) => ({
          ...r,
          id: SAFE_WB_ID_RE.test(String(r.id || '')) ? String(r.id) : makeWorkBoardId('row'),
          height: r.height ? Math.max(30, Math.min(320, Math.round(Number(r.height) || 38))) : undefined,
          cells: r.cells && typeof r.cells === 'object' ? r.cells : {},
          styles: r.styles && typeof r.styles === 'object' ? r.styles : {},
        })),
    }));
  if (safeSheets.length === 0) return null;
  const activeId = safeSheets.some((s) => s.id === clean.activeSheetId) ? clean.activeSheetId : safeSheets[0].id;
  return { version: 1, activeSheetId: activeId, sheets: safeSheets };
}

export function loadWorkBoardsFromStorage(userId?: string): WorkBoardsWorkbook {
  const key = `${WORKBOARD_STORAGE_PREFIX}${userId || 'default'}`;
  try {
    if (typeof window === 'undefined') return createDefaultWorkbook(false);
    const raw = window.localStorage.getItem(key);
    if (!raw) return createDefaultWorkbook(false);
    const sanitized = sanitizeLoadedWorkbook(JSON.parse(raw));
    return sanitized || createDefaultWorkbook(false);
  } catch {
    return createDefaultWorkbook(false);
  }
}

export function saveWorkBoardsToStorage(workbook: WorkBoardsWorkbook, userId?: string): boolean {
  const key = `${WORKBOARD_STORAGE_PREFIX}${userId || 'default'}`;
  try {
    if (typeof window === 'undefined') return false;
    window.localStorage.setItem(key, JSON.stringify(workbook));
    return true;
  } catch {
    return false;
  }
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
