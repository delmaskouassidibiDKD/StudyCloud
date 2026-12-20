import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Columns,
  Copy,
  Download,
  Eraser,
  FileSpreadsheet,
  Filter,
  Italic,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  PaintBucket,
  Pencil,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Strikethrough,
  Table2,
  Trash2,
  Type,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { MaintProAPI } from '../../services/maintProApi';
import type { MaintProState } from './types';
import {
  WORKBOARD_FILL_COLORS,
  WORKBOARD_FONT_FAMILIES,
  WORKBOARD_FONT_SIZES,
  WORKBOARD_TEXT_COLORS,
  addColumnToSheet,
  addRowToSheet,
  applyStyleToColumnInSheet,
  applyStyleToRowInSheet,
  computeDailyTrackerAverage,
  countSheetMetrics,
  createBlankRow,
  createDailyBoardSheet,
  createDailyColumns,
  createWeeklyBoardSheet,
  createWeeklyColumns,
  deleteColumnFromSheet,
  deleteRowFromSheet,
  formatShortFrDate,
  getExcelColumnLetter,
  loadWorkBoardsFromStorage,
  makeWorkBoardId,
  renameColumnInSheet,
  renumberSheetRows,
  resizeColumnInSheet,
  saveWorkBoardsToStorage,
  updateCellStyleInSheet,
  updateCellValueInSheet,
  type CellAlign,
  type WorkBoardCellStyle,
  type WorkBoardColumn,
  type WorkBoardKind,
  type WorkBoardSheet,
  type WorkBoardsWorkbook,
} from './workBoardsTypes';

interface WorkBoards3DViewProps {
  state: MaintProState;
  userId?: string;
  onToast?: (msg: string, tone?: 'success' | 'info' | 'warn') => void;
}

type ActiveTarget =
  | { kind: 'cell'; sheetId: string; rowId: string; colId: string }
  | { kind: 'header'; sheetId: string; colId: string }
  | { kind: 'tracker'; sheetId: string; dayKey: string }
  | null;

type StatusFilter = 'ALL' | 'OPEN' | 'DONE' | 'P1';
type OpenPopover =
  | null
  | 'textColor'
  | 'fillColor'
  | 'addCol'
  | 'export'
  | 'templates'
  | 'newSheet';

const DAYS_31 = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getTrackerPercentClasses(rawVal: string): string {
  const cleaned = String(rawVal || '')
    .replace('%', '')
    .replace(',', '.')
    .trim();
  if (!cleaned) return 'text-slate-700';
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return 'text-slate-700';
  if (num >= 80) return 'text-blue-700 font-extrabold bg-emerald-50/80';
  if (num >= 50) return 'text-amber-700 font-extrabold bg-amber-50/80';
  return 'text-red-700 font-extrabold bg-red-50/90';
}

export const WorkBoards3DView: React.FC<WorkBoards3DViewProps> = ({
  state,
  userId,
  onToast,
}) => {
  const [workbook, setWorkbook] = useState<WorkBoardsWorkbook>(() =>
    loadWorkBoardsFromStorage(userId)
  );
  const [undoStack, setUndoStack] = useState<WorkBoardsWorkbook[]>([]);
  const [redoStack, setRedoStack] = useState<WorkBoardsWorkbook[]>([]);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [activeTarget, setActiveTarget] = useState<ActiveTarget>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(95);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [sideBySideMode, setSideBySideMode] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const [fillScope, setFillScope] = useState<'cell' | 'row' | 'col'>('cell');
  const [copiedBanner, setCopiedBanner] = useState<boolean>(false);

  // Add column popover state
  const [newColTitle, setNewColTitle] = useState<string>('');
  const [newColHeaderColor, setNewColHeaderColor] = useState<string>('#0f172a');

  // Inline header rename state
  const [renamingColKey, setRenamingColKey] = useState<string | null>(null);
  const [renamingColValue, setRenamingColValue] = useState<string>('');

  // Inline tab rename state
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renamingTabValue, setRenamingTabValue] = useState<string>('');

  // Column resize drag state
  const resizeDragRef = useRef<{
    sheetId: string;
    colId: string;
    startX: number;
    startWidth: number;
  } | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const workbookRef = useRef<WorkBoardsWorkbook>(workbook);
  workbookRef.current = workbook;

  // Synchronisation Cloud D1 (lecture initiale + fallback localStorage hors-ligne)
  useEffect(() => {
    const loaded = loadWorkBoardsFromStorage(userId);
    setWorkbook(loaded);
    setUndoStack([]);
    setRedoStack([]);
    setActiveTarget(null);

    let active = true;
    MaintProAPI.getWorkboards()
      .then((res) => {
        if (!active) return;
        if (res?.workbook && Array.isArray(res.workbook.sheets) && res.workbook.sheets.length > 0) {
          setWorkbook(res.workbook);
          saveWorkBoardsToStorage(res.workbook, userId);
        }
      })
      .catch(() => {
        // Offline fallback conservé via localStorage
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const cloudTimerRef = useRef<number | null>(null);
  const persistToCloud = useCallback((wb: WorkBoardsWorkbook) => {
    void MaintProAPI.saveWorkboards(wb)
      .then(() => setSaveState('saved'))
      .catch(() => setSaveState('saved'));
  }, []);

  // Auto-save localStorage + Cloud D1 debouncé
  const schedulePersist = useCallback(
    (nextWb: WorkBoardsWorkbook, immediate = false) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (cloudTimerRef.current !== null) {
        window.clearTimeout(cloudTimerRef.current);
        cloudTimerRef.current = null;
      }
      if (immediate) {
        saveWorkBoardsToStorage(nextWb, userId);
        persistToCloud(nextWb);
        return;
      }
      setSaveState('saving');
      saveTimerRef.current = window.setTimeout(() => {
        saveWorkBoardsToStorage(nextWb, userId);
        saveTimerRef.current = null;
      }, 280);
      cloudTimerRef.current = window.setTimeout(() => {
        persistToCloud(nextWb);
        cloudTimerRef.current = null;
      }, 1100);
    },
    [userId, persistToCloud]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveWorkBoardsToStorage(workbookRef.current, userId);
      }
      if (cloudTimerRef.current !== null) {
        window.clearTimeout(cloudTimerRef.current);
        void MaintProAPI.saveWorkboards(workbookRef.current).catch(() => {});
      }
    };
  }, [userId]);

  // Mutate workbook with Undo/Redo snapshot
  const commitWorkbook = useCallback(
    (
      updater: (prev: WorkBoardsWorkbook) => WorkBoardsWorkbook,
      options?: { recordHistory?: boolean; immediateSave?: boolean }
    ) => {
      const recordHistory = options?.recordHistory ?? true;
      setWorkbook((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordHistory) {
          setUndoStack((hist) => [...hist.slice(-39), prev]);
          setRedoStack([]);
        }
        schedulePersist(next, options?.immediateSave ?? false);
        return next;
      });
    },
    [schedulePersist]
  );

  const mutateSheet = useCallback(
    (
      sheetId: string,
      fn: (sheet: WorkBoardSheet) => WorkBoardSheet,
      options?: { recordHistory?: boolean; immediateSave?: boolean }
    ) => {
      commitWorkbook(
        (prev) => ({
          ...prev,
          sheets: prev.sheets.map((s) => (s.id === sheetId ? fn(s) : s)),
        }),
        options
      );
    },
    [commitWorkbook]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((hist) => {
      if (hist.length === 0) return hist;
      const previous = hist[hist.length - 1];
      setRedoStack((r) => [...r.slice(-39), workbookRef.current]);
      setWorkbook(previous);
      schedulePersist(previous, false);
      return hist.slice(0, -1);
    });
  }, [schedulePersist]);

  const handleRedo = useCallback(() => {
    setRedoStack((hist) => {
      if (hist.length === 0) return hist;
      const restored = hist[hist.length - 1];
      setUndoStack((u) => [...u.slice(-39), workbookRef.current]);
      setWorkbook(restored);
      schedulePersist(restored, false);
      return hist.slice(0, -1);
    });
  }, [schedulePersist]);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Y / Ctrl+S / Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          handleUndo();
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          handleRedo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveWorkBoardsToStorage(workbookRef.current, userId);
        setSaveState('saved');
        onToast?.('Tableaux enregistrés.', 'success');
      } else if (e.key === 'Escape') {
        if (openPopover) {
          setOpenPopover(null);
        } else if (renamingColKey) {
          setRenamingColKey(null);
        } else if (renamingTabId) {
          setRenamingTabId(null);
        } else if (isFullscreen) {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, userId, onToast, openPopover, renamingColKey, renamingTabId, isFullscreen]);

  // Close popovers on outside click
  useEffect(() => {
    if (!openPopover) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-wb-popover="true"]')) return;
      setOpenPopover(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openPopover]);

  // Active sheet resolution
  const activeSheet: WorkBoardSheet = useMemo(() => {
    const targetSheetId = activeTarget?.sheetId || workbook.activeSheetId;
    return (
      workbook.sheets.find((s) => s.id === targetSheetId) ||
      workbook.sheets.find((s) => s.id === workbook.activeSheetId) ||
      workbook.sheets[0]
    );
  }, [workbook, activeTarget]);

  // Sheets visible on the canvas (single or side-by-side weekly + daily)
  const visibleSheets: WorkBoardSheet[] = useMemo(() => {
    if (!sideBySideMode || workbook.sheets.length < 2) {
      return [activeSheet];
    }
    const weekly = workbook.sheets.find((s) => s.kind === 'weekly') || workbook.sheets[0];
    const daily =
      workbook.sheets.find((s) => s.kind === 'daily' && s.id !== weekly.id) ||
      workbook.sheets[1];
    return [weekly, daily];
  }, [sideBySideMode, workbook.sheets, activeSheet]);

  // Active cell / style info for ribbon & formula bar
  const activeStyle: WorkBoardCellStyle = useMemo(() => {
    if (!activeTarget || activeTarget.kind !== 'cell') return {};
    const sheet = workbook.sheets.find((s) => s.id === activeTarget.sheetId);
    const row = sheet?.rows.find((r) => r.id === activeTarget.rowId);
    return row?.styles?.[activeTarget.colId] || {};
  }, [activeTarget, workbook.sheets]);

  const formulaBarMeta = useMemo(() => {
    if (!activeTarget) {
      return { coord: '—', value: '', editable: false };
    }
    const sheet = workbook.sheets.find((s) => s.id === activeTarget.sheetId);
    if (!sheet) return { coord: '—', value: '', editable: false };

    if (activeTarget.kind === 'cell') {
      const rIdx = sheet.rows.findIndex((r) => r.id === activeTarget.rowId);
      const cIdx = sheet.columns.findIndex((c) => c.id === activeTarget.colId);
      if (rIdx < 0 || cIdx < 0) return { coord: '—', value: '', editable: false };
      const col = sheet.columns[cIdx];
      return {
        coord: `${getExcelColumnLetter(cIdx)}${rIdx + 1} · ${col.label}`,
        value: sheet.rows[rIdx].cells[col.id] ?? '',
        editable: !col.isRowIndex,
      };
    }
    if (activeTarget.kind === 'header') {
      const cIdx = sheet.columns.findIndex((c) => c.id === activeTarget.colId);
      const col = sheet.columns[cIdx];
      if (!col) return { coord: '—', value: '', editable: false };
      return {
        coord: `COL ${getExcelColumnLetter(cIdx)}`,
        value: col.label,
        editable: !col.isRowIndex,
      };
    }
    if (activeTarget.kind === 'tracker') {
      return {
        coord: `JOUR ${activeTarget.dayKey}`,
        value: sheet.dailyTracker?.[activeTarget.dayKey] ?? '',
        editable: true,
      };
    }
    return { coord: '—', value: '', editable: false };
  }, [activeTarget, workbook.sheets]);

  const handleFormulaBarChange = (val: string) => {
    if (!activeTarget) return;
    if (activeTarget.kind === 'cell') {
      mutateSheet(activeTarget.sheetId, (s) =>
        updateCellValueInSheet(s, activeTarget.rowId, activeTarget.colId, val)
      );
    } else if (activeTarget.kind === 'header') {
      mutateSheet(activeTarget.sheetId, (s) =>
        renameColumnInSheet(s, activeTarget.colId, val)
      );
    } else if (activeTarget.kind === 'tracker') {
      mutateSheet(activeTarget.sheetId, (s) => ({
        ...s,
        dailyTracker: {
          ...(s.dailyTracker || {}),
          [activeTarget.dayKey]: val,
        },
        updatedAt: new Date().toISOString(),
      }));
    }
  };

  // Style application helper
  const applyStylePatch = useCallback(
    (patch: Partial<WorkBoardCellStyle>, forceScope?: 'cell' | 'row' | 'col') => {
      if (!activeTarget) {
        onToast?.('Sélectionnez d’abord une cellule ou une colonne du tableau.', 'info');
        return;
      }
      if (activeTarget.kind === 'header') {
        mutateSheet(activeTarget.sheetId, (s) =>
          applyStyleToColumnInSheet(s, activeTarget.colId, patch)
        );
        return;
      }
      if (activeTarget.kind === 'cell') {
        const scope = forceScope || 'cell';
        if (scope === 'row') {
          mutateSheet(activeTarget.sheetId, (s) =>
            applyStyleToRowInSheet(s, activeTarget.rowId, patch)
          );
        } else if (scope === 'col') {
          mutateSheet(activeTarget.sheetId, (s) =>
            applyStyleToColumnInSheet(s, activeTarget.colId, patch)
          );
        } else {
          mutateSheet(activeTarget.sheetId, (s) =>
            updateCellStyleInSheet(s, activeTarget.rowId, activeTarget.colId, patch)
          );
        }
      }
    },
    [activeTarget, mutateSheet, onToast]
  );

  // Row actions
  const handleAddRow = useCallback(
    (sheetId: string, position: 'end' | 'above' | 'below' = 'end', refRowId?: string) => {
      const sheet = workbookRef.current.sheets.find((s) => s.id === sheetId);
      if (!sheet) return;
      let insertIdx: number | undefined = undefined;
      const targetRowId =
        refRowId ||
        (activeTarget?.kind === 'cell' && activeTarget.sheetId === sheetId
          ? activeTarget.rowId
          : undefined);
      if (targetRowId && position !== 'end') {
        const idx = sheet.rows.findIndex((r) => r.id === targetRowId);
        if (idx >= 0) {
          insertIdx = position === 'above' ? idx : idx + 1;
        }
      }
      const { sheet: nextSheet, newRowId } = addRowToSheet(sheet, insertIdx);
      mutateSheet(sheetId, () => nextSheet);
      const firstEditableCol = sheet.columns.find((c) => !c.isRowIndex);
      if (firstEditableCol) {
        setActiveTarget({ kind: 'cell', sheetId, rowId: newRowId, colId: firstEditableCol.id });
      }
    },
    [activeTarget, mutateSheet]
  );

  const handleDeleteSelectedRow = useCallback(
    (sheetId?: string, explicitRowId?: string) => {
      const sid = sheetId || activeSheet.id;
      const rid =
        explicitRowId ||
        (activeTarget?.kind === 'cell' && activeTarget.sheetId === sid
          ? activeTarget.rowId
          : undefined);
      if (!rid) {
        onToast?.('Cliquez sur une ligne à supprimer.', 'info');
        return;
      }
      mutateSheet(sid, (s) => deleteRowFromSheet(s, rid));
      if (activeTarget?.kind === 'cell' && activeTarget.rowId === rid) {
        setActiveTarget(null);
      }
      onToast?.('Ligne supprimée (Ctrl+Z pour annuler).', 'info');
    },
    [activeSheet.id, activeTarget, mutateSheet, onToast]
  );

  // Column actions
  const handleAddColumnConfirm = useCallback(
    (sheetId: string, title: string, headerColor?: string) => {
      const clean = title.trim();
      if (!clean) return;
      const afterColId =
        activeTarget &&
        (activeTarget.kind === 'cell' || activeTarget.kind === 'header') &&
        activeTarget.sheetId === sheetId
          ? activeTarget.colId
          : undefined;
      mutateSheet(sheetId, (s) =>
        addColumnToSheet(s, clean, {
          insertAfterColId: afterColId,
          headerColor: headerColor && headerColor !== '#0f172a' ? headerColor : undefined,
        }).sheet
      );
      setNewColTitle('');
      setNewColHeaderColor('#0f172a');
      setOpenPopover(null);
      onToast?.(`Colonne « ${clean.toUpperCase()} » ajoutée.`, 'success');
    },
    [activeTarget, mutateSheet, onToast]
  );

  const handleDeleteSelectedColumn = useCallback(() => {
    if (!activeTarget || (activeTarget.kind !== 'cell' && activeTarget.kind !== 'header')) {
      onToast?.('Cliquez sur un en-tête ou une cellule de la colonne à supprimer.', 'info');
      return;
    }
    const sheet = workbookRef.current.sheets.find((s) => s.id === activeTarget.sheetId);
    const col = sheet?.columns.find((c) => c.id === activeTarget.colId);
    if (!sheet || !col) return;
    if (col.isRowIndex) {
      onToast?.('La colonne de numérotation N° ne peut pas être supprimée.', 'warn');
      return;
    }
    if (sheet.columns.length <= 2) {
      onToast?.('Le tableau doit conserver au moins 2 colonnes.', 'warn');
      return;
    }
    mutateSheet(sheet.id, (s) => deleteColumnFromSheet(s, col.id));
    setActiveTarget(null);
    onToast?.(`Colonne « ${col.label} » supprimée (Ctrl+Z pour annuler).`, 'info');
  }, [activeTarget, mutateSheet, onToast]);

  const startRenameSelectedColumn = useCallback(() => {
    if (!activeTarget || (activeTarget.kind !== 'cell' && activeTarget.kind !== 'header')) {
      onToast?.('Sélectionnez une colonne à renommer.', 'info');
      return;
    }
    const sheet = workbookRef.current.sheets.find((s) => s.id === activeTarget.sheetId);
    const col = sheet?.columns.find((c) => c.id === activeTarget.colId);
    if (!sheet || !col || col.isRowIndex) return;
    setRenamingColKey(`${sheet.id}::${col.id}`);
    setRenamingColValue(col.label);
  }, [activeTarget, onToast]);

  const commitColumnRename = useCallback(
    (sheetId: string, colId: string, value: string) => {
      if (value.trim()) {
        mutateSheet(sheetId, (s) => renameColumnInSheet(s, colId, value));
      }
      setRenamingColKey(null);
    },
    [mutateSheet]
  );

  // Column pointer resize
  const handleColResizeMouseDown = useCallback(
    (e: React.MouseEvent, sheetId: string, col: WorkBoardColumn) => {
      e.preventDefault();
      e.stopPropagation();
      resizeDragRef.current = {
        sheetId,
        colId: col.id,
        startX: e.clientX,
        startWidth: col.width,
      };
      const scale = zoomPercent / 100;

      const onMove = (moveEvt: MouseEvent) => {
        const drag = resizeDragRef.current;
        if (!drag) return;
        const delta = (moveEvt.clientX - drag.startX) / scale;
        const nextWidth = Math.max(38, Math.min(560, Math.round(drag.startWidth + delta)));
        mutateSheet(
          drag.sheetId,
          (s) => resizeColumnInSheet(s, drag.colId, nextWidth),
          { recordHistory: false }
        );
      };

      const onUp = () => {
        resizeDragRef.current = null;
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        schedulePersist(workbookRef.current, false);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [zoomPercent, mutateSheet, schedulePersist]
  );

  // Copy active sheet as TSV
  const handleCopyTableTSV = useCallback(async () => {
    const headerLine = activeSheet.columns.map((c) => c.label).join('\t');
    const bodyLines = activeSheet.rows.map((r) =>
      activeSheet.columns.map((c) => String(r.cells[c.id] || '').replace(/\t|\n/g, ' ')).join('\t')
    );
    const tsv = [headerLine, ...bodyLines].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedBanner(true);
      window.setTimeout(() => setCopiedBanner(false), 1800);
      onToast?.('Tableau copié au format Excel / TSV.', 'success');
    } catch {
      onToast?.('Impossible d’accéder au presse-papiers.', 'warn');
    }
  }, [activeSheet, onToast]);

  // Paste TSV into active cell (supports multi-row / multi-column paste from Excel!)
  const handlePasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      const targetSheet = activeSheet;
      const startRowIdx =
        activeTarget?.kind === 'cell' && activeTarget.sheetId === targetSheet.id
          ? Math.max(
              0,
              targetSheet.rows.findIndex((r) => r.id === activeTarget.rowId)
            )
          : 0;
      const startColIdx =
        activeTarget?.kind === 'cell' && activeTarget.sheetId === targetSheet.id
          ? Math.max(
              0,
              targetSheet.columns.findIndex((c) => c.id === activeTarget.colId)
            )
          : targetSheet.columns.findIndex((c) => !c.isRowIndex);

      const pastedRows = text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .filter((line, idx, arr) => !(idx === arr.length - 1 && line === ''));
      if (pastedRows.length === 0) return;

      mutateSheet(targetSheet.id, (s) => {
        const nextRows = [...s.rows];
        while (nextRows.length < startRowIdx + pastedRows.length) {
          nextRows.push(createBlankRow(s.columns, nextRows.length + 1));
        }
        pastedRows.forEach((line, rOffset) => {
          const vals = line.split('\t');
          const row = nextRows[startRowIdx + rOffset];
          const updatedCells = { ...row.cells };
          vals.forEach((val, cOffset) => {
            const col = s.columns[startColIdx + cOffset];
            if (col && !col.isRowIndex) {
              updatedCells[col.id] = val.trim();
            }
          });
          nextRows[startRowIdx + rOffset] = { ...row, cells: updatedCells };
        });
        return renumberSheetRows({
          ...s,
          rows: nextRows,
          updatedAt: new Date().toISOString(),
        });
      });
      onToast?.(`${pastedRows.length} ligne(s) collée(s).`, 'success');
    } catch {
      onToast?.('Autorisez le presse-papiers ou utilisez Ctrl+V dans une case.', 'info');
    }
  }, [activeSheet, activeTarget, mutateSheet, onToast]);

  // Import existing MaintPro tasks directly into active board!
  const handleImportMaintProTasks = useCallback(() => {
    const tasks = state.tasks || [];
    if (tasks.length === 0) {
      onToast?.('Aucune panne ou tâche enregistrée dans « Programme & Pannes ».', 'info');
      return;
    }
    const assetsById = new Map((state.assets || []).map((a) => [a.id, a]));
    const teamById = new Map((state.team || []).map((m) => [m.id, m.name]));
    const targetSheet = activeSheet;
    const colDate = targetSheet.columns.find((c) => c.key === 'date');
    const colZone = targetSheet.columns.find((c) => c.key === 'zone');
    const colProblem = targetSheet.columns.find((c) => c.key === 'problem');
    const colAction = targetSheet.columns.find((c) => c.key === 'action');
    const colP = targetSheet.columns.find((c) => c.key === 'p');
    const colTeam = targetSheet.columns.find((c) => c.key === 'team');
    const colDeadline = targetSheet.columns.find((c) => c.key === 'deadline');
    const colS = targetSheet.columns.find((c) => c.key === 's');
    const colE = targetSheet.columns.find((c) => c.key === 'e');

    mutateSheet(targetSheet.id, (s) => {
      const nextRows = [...s.rows];
      const indexIds = new Set(s.columns.filter((c) => c.isRowIndex).map((c) => c.id));

      for (const task of tasks) {
        const asset = task.assetId ? assetsById.get(task.assetId) : undefined;
        const zoneLabel = asset?.name || task.assetName || task.title;
        const problemText = task.title;
        const actionText = task.description?.trim() || 'Inspecter & réparer';
        const dateLabel = formatShortFrDate(task.scheduledDate);
        const dueLabel = formatShortFrDate(task.dueDate || task.scheduledDate);
        const prioVal =
          task.priority === 'URGENTE'
            ? '1'
            : task.priority === 'HAUTE'
            ? '2'
            : task.priority === 'NORMALE'
            ? '3'
            : '';
        const statusVal =
          task.status === 'RESOLUE'
            ? 'OK'
            : task.status === 'EN_COURS'
            ? 'EC'
            : task.status === 'BLOQUEE_PIECE'
            ? 'ATT'
            : '';
        const techNames = (task.technicianIds || [])
          .map((tid) => teamById.get(tid))
          .filter(Boolean)
          .join(' - ');

        // Skip exact duplicate problem+zone already in sheet
        const alreadyExists = nextRows.some(
          (r) =>
            colProblem &&
            (r.cells[colProblem.id] || '').trim().toLowerCase() ===
              problemText.trim().toLowerCase() &&
            (!colZone ||
              (r.cells[colZone.id] || '').trim().toLowerCase() ===
                zoneLabel.trim().toLowerCase())
        );
        if (alreadyExists) continue;

        // Find first empty row or append
        let targetIdx = nextRows.findIndex((r) =>
          Object.entries(r.cells).every(
            ([cid, v]) => indexIds.has(cid) || String(v || '').trim() === ''
          )
        );
        if (targetIdx < 0) {
          nextRows.push(createBlankRow(s.columns, nextRows.length + 1));
          targetIdx = nextRows.length - 1;
        }
        const row = {
          ...nextRows[targetIdx],
          cells: { ...nextRows[targetIdx].cells },
          styles: { ...(nextRows[targetIdx].styles || {}) },
        };
        if (colDate) row.cells[colDate.id] = dateLabel;
        if (colZone) row.cells[colZone.id] = zoneLabel;
        if (colProblem) row.cells[colProblem.id] = problemText;
        if (colE && task.priority === 'URGENTE') {
          row.cells[colE.id] = 'A';
          row.styles[colE.id] = { color: '#dc2626', bold: true };
        }
        if (colAction) row.cells[colAction.id] = actionText;
        if (colP && prioVal) {
          row.cells[colP.id] = prioVal;
          if (prioVal === '1') row.styles[colP.id] = { color: '#dc2626', bold: true };
        }
        if (colTeam) row.cells[colTeam.id] = techNames;
        if (colDeadline) row.cells[colDeadline.id] = dueLabel;
        if (colS && statusVal) {
          row.cells[colS.id] = statusVal;
          if (statusVal === 'OK') {
            row.styles[colS.id] = { color: '#15803d', bgColor: '#dcfce7', bold: true };
          }
        }
        nextRows[targetIdx] = row;
      }

      return renumberSheetRows({
        ...s,
        rows: nextRows,
        updatedAt: new Date().toISOString(),
      });
    });

    onToast?.('Pannes et interventions importées dans le tableau.', 'success');
  }, [state.tasks, state.assets, state.team, activeSheet, mutateSheet, onToast]);

  // Export ALL sheets into a single multi-tab Excel (.xlsx) workbook!
  const handleExportExcel = useCallback(() => {
    try {
      const wb = XLSX.utils.book_new();
      const usedNames = new Set<string>();

      for (const sheet of workbook.sheets) {
        const aoa: (string | number)[][] = [];
        // Banner row
        aoa.push([
          sheet.leftTag ? `${sheet.leftTag} — ${sheet.bannerTitle}` : sheet.bannerTitle,
          ...Array(Math.max(0, sheet.columns.length - 2)).fill(''),
          sheet.rightTag || '',
        ]);
        aoa.push(sheet.columns.map((c) => c.label));
        for (const row of sheet.rows) {
          aoa.push(sheet.columns.map((c) => row.cells[c.id] ?? ''));
        }
        if (sheet.kind === 'daily' && sheet.dailyTracker) {
          aoa.push([]);
          aoa.push(['SUIVI JOURNALIER (%)', ...DAYS_31]);
          aoa.push(['TAUX', ...DAYS_31.map((d) => sheet.dailyTracker?.[d] || '')]);
        }
        if (sheet.footerNotes) {
          aoa.push([]);
          aoa.push(['NOTES / PERMANENCES', sheet.footerNotes]);
        }

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = sheet.columns.map((c) => ({ wch: Math.max(6, Math.round(c.width / 7.5)) }));

        let safeName = (sheet.tabLabel || 'Tableau')
          .replace(/[\\/?*[\]:]/g, ' ')
          .trim()
          .slice(0, 28);
        if (!safeName) safeName = 'Tableau';
        let finalName = safeName;
        let suffix = 2;
        while (usedNames.has(finalName.toLowerCase())) {
          finalName = `${safeName.slice(0, 25)} ${suffix++}`;
        }
        usedNames.add(finalName.toLowerCase());
        XLSX.utils.book_append_sheet(wb, ws, finalName);
      }

      const today = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `MaintPro_Tableaux_Travaux_${today}.xlsx`);
      setOpenPopover(null);
      onToast?.('Classeur Excel (.xlsx) exporté avec succès.', 'success');
    } catch {
      onToast?.('Erreur lors de l’export Excel.', 'warn');
    }
  }, [workbook.sheets, onToast]);

  // Clean landscape Print / PDF export using a hidden iframe (no window.open blocked in iframe)
  const handlePrintBoard = useCallback(() => {
    const sheetsToPrint = visibleSheets;
    const htmlSheets = sheetsToPrint
      .map((sheet) => {
        const thead = sheet.columns
          .map(
            (c) =>
              `<th style="border:1.5px solid #0f172a;padding:6px 5px;background:#f1f5f9;font-size:11px;font-weight:900;text-transform:uppercase;color:${
                c.headerColor || '#0f172a'
              };width:${c.width}px;">${escapeHtml(c.label)}</th>`
          )
          .join('');
        const tbody = sheet.rows
          .map(
            (r) =>
              `<tr>${sheet.columns
                .map((c) => {
                  const st = r.styles?.[c.id] || {};
                  const align = st.align || c.defaultAlign || 'left';
                  return `<td style="border:1px solid #334155;padding:5px 6px;font-size:11.5px;text-align:${align};font-weight:${
                    st.bold || c.isRowIndex ? 700 : 400
                  };font-style:${st.italic ? 'italic' : 'normal'};color:${
                    st.color || '#0f172a'
                  };background:${st.bgColor || '#ffffff'};height:26px;">${escapeHtml(
                    r.cells[c.id] || ''
                  )}</td>`;
                })
                .join('')}</tr>`
          )
          .join('');

        const trackerHtml =
          sheet.kind === 'daily' && sheet.dailyTracker
            ? `<table style="width:100%;border-collapse:collapse;margin-top:6px;">
                <tr>${DAYS_31.map(
                  (d) =>
                    `<th style="border:1px solid #334155;font-size:9px;padding:2px;background:#f8fafc;">${d}</th>`
                ).join('')}</tr>
                <tr>${DAYS_31.map(
                  (d) =>
                    `<td style="border:1px solid #334155;font-size:9px;padding:3px 1px;text-align:center;font-weight:700;">${escapeHtml(
                      sheet.dailyTracker?.[d] || ''
                    )}</td>`
                ).join('')}</tr>
              </table>`
            : '';

        const notesHtml = sheet.footerNotes
          ? `<div style="border:1.5px solid #0f172a;border-top:none;padding:8px 10px;font-size:11px;background:#f8fafc;"><strong>Notes / Permanences :</strong> ${escapeHtml(
              sheet.footerNotes
            )}</div>`
          : '';

        return `<section style="page-break-after:always;margin-bottom:18px;">
          <div style="border:2px solid #0f172a;border-bottom:none;padding:8px 12px;display:flex;align-items:center;justify-content:space-between;background:#f8fafc;">
            <span style="font-weight:900;color:#dc2626;font-size:13px;">${escapeHtml(
              sheet.leftTag
            )}</span>
            <span style="font-weight:900;font-size:16px;letter-spacing:0.06em;color:#0f172a;">${escapeHtml(
              sheet.bannerTitle
            )}</span>
            <span style="font-weight:800;color:#dc2626;font-size:13px;">${escapeHtml(
              sheet.rightTag
            )}</span>
          </div>
          <table style="width:100%;border-collapse:collapse;border:2px solid #0f172a;">
            <thead><tr>${thead}</tr></thead>
            <tbody>${tbody}</tbody>
          </table>
          ${trackerHtml}
          ${notesHtml}
        </section>`;
      })
      .join('');

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>MaintPro — Tableaux des Travaux</title>
      <style>@page { size: landscape; margin: 10mm; } body { font-family: Arial, sans-serif; margin: 0; color: #0f172a; }</style>
      </head><body>${htmlSheets}</body></html>`);
    doc.close();
    setOpenPopover(null);
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 1000);
    }, 150);
  }, [visibleSheets]);

  // Sheet management (add / duplicate / delete / rename tabs)
  const handleCreateSheet = useCallback(
    (kind: WorkBoardKind, mode: 'blank' | 'duplicate' = 'blank') => {
      const id = makeWorkBoardId('sheet');
      let created: WorkBoardSheet;
      if (mode === 'duplicate') {
        created = {
          ...JSON.parse(JSON.stringify(activeSheet)),
          id,
          tabLabel: `${activeSheet.tabLabel} (copie)`,
          updatedAt: new Date().toISOString(),
        };
      } else if (kind === 'daily') {
        const count = workbook.sheets.filter((s) => s.kind === 'daily').length + 1;
        created = createDailyBoardSheet({
          id,
          tabLabel: `Journaliers ${count}`,
        });
      } else {
        const count = workbook.sheets.filter((s) => s.kind === 'weekly').length + 1;
        created = createWeeklyBoardSheet({
          id,
          tabLabel: `Hebdo / Projets ${count}`,
        });
      }
      commitWorkbook((prev) => ({
        ...prev,
        activeSheetId: id,
        sheets: [...prev.sheets, created],
      }));
      setSideBySideMode(false);
      setOpenPopover(null);
      onToast?.(`Tableau « ${created.tabLabel} » créé.`, 'success');
    },
    [activeSheet, workbook.sheets, commitWorkbook, onToast]
  );

  const handleDeleteSheet = useCallback(
    (sheetId: string) => {
      if (workbook.sheets.length <= 1) {
        onToast?.('Vous devez conserver au moins un tableau.', 'warn');
        return;
      }
      commitWorkbook((prev) => {
        const remaining = prev.sheets.filter((s) => s.id !== sheetId);
        return {
          ...prev,
          activeSheetId:
            prev.activeSheetId === sheetId ? remaining[0].id : prev.activeSheetId,
          sheets: remaining,
        };
      });
      if (activeTarget?.sheetId === sheetId) setActiveTarget(null);
      onToast?.('Onglet supprimé (Ctrl+Z pour annuler).', 'info');
    },
    [workbook.sheets.length, commitWorkbook, activeTarget, onToast]
  );

  const handleLoadSampleIntoActive = useCallback(() => {
    const sampleSheet =
      activeSheet.kind === 'daily'
        ? createDailyBoardSheet({
            id: activeSheet.id,
            tabLabel: activeSheet.tabLabel,
            withSampleData: true,
          })
        : createWeeklyBoardSheet({
            id: activeSheet.id,
            tabLabel: activeSheet.tabLabel,
            withSampleData: true,
          });
    mutateSheet(activeSheet.id, () => sampleSheet);
    setOpenPopover(null);
    onToast?.('Exemple d’atelier chargé dans le tableau.', 'success');
  }, [activeSheet, mutateSheet, onToast]);

  const handleClearActiveRows = useCallback(() => {
    mutateSheet(activeSheet.id, (s) => ({
      ...s,
      rows: Array.from({ length: Math.max(10, s.rows.length) }, (_, idx) =>
        createBlankRow(s.columns, idx + 1)
      ),
      updatedAt: new Date().toISOString(),
    }));
    setOpenPopover(null);
    onToast?.('Toutes les lignes du tableau ont été vidées (Ctrl+Z pour annuler).', 'info');
  }, [activeSheet.id, mutateSheet, onToast]);

  const handleResetOriginalColumns = useCallback(() => {
    mutateSheet(activeSheet.id, (s) => {
      const origCols = s.kind === 'daily' ? createDailyColumns() : createWeeklyColumns();
      const nextRows = s.rows.map((r, idx) => {
        const cells: Record<string, string> = {};
        for (const c of origCols) {
          cells[c.id] = c.isRowIndex ? String(idx + 1) : r.cells[c.id] ?? '';
        }
        return { ...r, cells };
      });
      return {
        ...s,
        columns: origCols,
        rows: nextRows,
        updatedAt: new Date().toISOString(),
      };
    });
    setOpenPopover(null);
    onToast?.('Colonnes standard du tableau restaurées.', 'info');
  }, [activeSheet.id, mutateSheet, onToast]);

  // Suggestions from MaintPro assets & team
  const machineSuggestions = useMemo(
    () => Array.from(new Set((state.assets || []).map((a) => a.name).filter(Boolean))),
    [state.assets]
  );
  const teamSuggestions = useMemo(
    () => Array.from(new Set((state.team || []).map((t) => t.name).filter(Boolean))),
    [state.team]
  );

  // Metrics for footer bar
  const activeMetrics = useMemo(() => countSheetMetrics(activeSheet), [activeSheet]);
  const activeTrackerStats = useMemo(
    () =>
      activeSheet.kind === 'daily'
        ? computeDailyTrackerAverage(activeSheet.dailyTracker)
        : { average: null, filledDays: 0 },
    [activeSheet]
  );

  // Filter rows helper per sheet
  const getFilteredRows = useCallback(
    (sheet: WorkBoardSheet) => {
      const q = searchQuery.trim().toLowerCase();
      const sCol = sheet.columns.find((c) => c.key === 's' || c.label.toUpperCase() === 'S');
      const pCol = sheet.columns.find((c) => c.key === 'p' || c.label.toUpperCase() === 'P');
      const indexIds = new Set(sheet.columns.filter((c) => c.isRowIndex).map((c) => c.id));

      return sheet.rows.filter((row) => {
        if (q) {
          const matchesQuery = Object.entries(row.cells).some(
            ([cid, val]) => !indexIds.has(cid) && String(val || '').toLowerCase().includes(q)
          );
          if (!matchesQuery) return false;
        }
        if (statusFilter === 'ALL') return true;
        const hasAnyContent = Object.entries(row.cells).some(
          ([cid, val]) => !indexIds.has(cid) && String(val || '').trim().length > 0
        );
        if (!hasAnyContent) return false;

        const sVal = sCol ? String(row.cells[sCol.id] || '').trim().toUpperCase() : '';
        const pVal = pCol ? String(row.cells[pCol.id] || '').trim().toUpperCase() : '';
        const isDone =
          sVal === 'OK' || sVal === 'FAIT' || sVal === 'CLOS' || sVal === 'TERMINE' || sVal === 'TERMINÉ';

        if (statusFilter === 'DONE') return isDone;
        if (statusFilter === 'OPEN') return !isDone;
        if (statusFilter === 'P1') return pVal === '1' || pVal === 'P1' || pVal === 'URGENT';
        return true;
      });
    },
    [searchQuery, statusFilter]
  );

  // Keyboard navigation between cells
  const focusCellInput = useCallback((sheetId: string, rowId: string, colId: string) => {
    const el = document.querySelector<HTMLInputElement>(
      `input[data-wb-cell="${sheetId}::${rowId}::${colId}"]`
    );
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  const handleCellKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLInputElement>,
      sheet: WorkBoardSheet,
      visibleRows: WorkBoardSheet['rows'],
      rIdx: number,
      cIdx: number
    ) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const nextRow = visibleRows[rIdx + 1];
        if (nextRow) {
          const colId = sheet.columns[cIdx].id;
          setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: nextRow.id, colId });
          focusCellInput(sheet.id, nextRow.id, colId);
        } else {
          handleAddRow(sheet.id, 'end');
        }
      } else if (e.key === 'ArrowDown') {
        const nextRow = visibleRows[rIdx + 1];
        if (nextRow) {
          e.preventDefault();
          const colId = sheet.columns[cIdx].id;
          setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: nextRow.id, colId });
          focusCellInput(sheet.id, nextRow.id, colId);
        }
      } else if (e.key === 'ArrowUp') {
        const prevRow = visibleRows[rIdx - 1];
        if (prevRow) {
          e.preventDefault();
          const colId = sheet.columns[cIdx].id;
          setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: prevRow.id, colId });
          focusCellInput(sheet.id, prevRow.id, colId);
        }
      } else if (e.key === 'Tab') {
        const dir = e.shiftKey ? -1 : 1;
        let nextC = cIdx + dir;
        while (nextC >= 0 && nextC < sheet.columns.length && sheet.columns[nextC].isRowIndex) {
          nextC += dir;
        }
        if (nextC >= 0 && nextC < sheet.columns.length) {
          e.preventDefault();
          const rowId = visibleRows[rIdx].id;
          const colId = sheet.columns[nextC].id;
          setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId, colId });
          focusCellInput(sheet.id, rowId, colId);
        }
      }
    },
    [focusCellInput, handleAddRow]
  );

  // Render a single 3D maintenance whiteboard frame
  const renderBoardFrame = (sheet: WorkBoardSheet) => {
    const displayedRows = getFilteredRows(sheet);
    const totalBoardWidth = sheet.columns.reduce((sum, c) => sum + c.width, 0) + 46; // +46 for right quick-add/row controls
    const trackerStats =
      sheet.kind === 'daily' ? computeDailyTrackerAverage(sheet.dailyTracker) : null;
    const isThisSheetActive = activeSheet.id === sheet.id;

    return (
      <div
        key={sheet.id}
        onMouseDown={() => {
          if (workbook.activeSheetId !== sheet.id) {
            setWorkbook((prev) => ({ ...prev, activeSheetId: sheet.id }));
          }
        }}
        className={`mp-preserve-white relative shrink-0 border-2 bg-white transition-shadow ${
          isThisSheetActive && sideBySideMode
            ? 'border-blue-700 shadow-[0_18px_42px_-12px_rgba(37,99,235,0.28),0_4px_0_0_rgba(30,64,175,0.22)]'
            : 'border-slate-900 shadow-[0_18px_40px_-14px_rgba(15,23,42,0.32),0_4px_0_0_rgba(15,23,42,0.16)]'
        }`}
        style={{ width: `${totalBoardWidth}px` }}
      >
        {/* TOP INDUSTRIAL WHITEBOARD BANNER */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b-2 border-slate-900 bg-gradient-to-b from-slate-50 to-slate-100/90">
          {/* Left Accent Tag (e.g. PANNE ! on Daily Board) */}
          <div className="w-28 sm:w-36 shrink-0 flex items-center">
            {sheet.kind === 'daily' || sheet.leftTag ? (
              <input
                type="text"
                value={sheet.leftTag}
                onChange={(e) =>
                  mutateSheet(sheet.id, (s) => ({
                    ...s,
                    leftTag: e.target.value,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                placeholder="PANNE !"
                aria-label="Étiquette gauche du tableau"
                className="w-full bg-red-50/80 hover:bg-red-50 focus:bg-white border border-red-300/80 focus:border-red-500 rounded px-2 py-0.5 text-xs sm:text-sm font-black tracking-wider text-red-700 uppercase outline-none transition"
              />
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 select-none">
                MAINTPRO 3D
              </span>
            )}
          </div>

          {/* Main Editable Board Title */}
          <input
            type="text"
            value={sheet.bannerTitle}
            onChange={(e) =>
              mutateSheet(sheet.id, (s) => ({
                ...s,
                bannerTitle: e.target.value,
                updatedAt: new Date().toISOString(),
              }))
            }
            aria-label="Titre du tableau"
            className="flex-1 min-w-0 text-center bg-transparent hover:bg-white/70 focus:bg-white border border-transparent focus:border-blue-500 rounded px-2 py-0.5 text-base sm:text-xl font-black tracking-[0.06em] text-slate-900 uppercase outline-none transition"
          />

          {/* Right Accent Badge (e.g. 8H10 - 8H45 or ZERO) */}
          <div className="w-28 sm:w-36 shrink-0 flex items-center justify-end">
            <input
              type="text"
              value={sheet.rightTag}
              onChange={(e) =>
                mutateSheet(sheet.id, (s) => ({
                  ...s,
                  rightTag: e.target.value,
                  updatedAt: new Date().toISOString(),
                }))
              }
              placeholder={sheet.kind === 'daily' ? '8H10 - 8H45' : 'ZERO'}
              aria-label="Repère horaire ou compteur"
              className="w-full text-right bg-transparent hover:bg-white/80 focus:bg-white border border-slate-300/80 focus:border-red-500 rounded px-2 py-0.5 text-xs sm:text-sm font-black tracking-wider text-red-600 font-mono uppercase outline-none transition"
            />
          </div>
        </div>

        {/* COLUMN HEADERS ROW */}
        <div className="flex items-stretch border-b-2 border-slate-900 bg-[#f1f5f9] select-none">
          {sheet.columns.map((col, cIdx) => {
            const isHeaderSelected =
              activeTarget?.kind === 'header' &&
              activeTarget.sheetId === sheet.id &&
              activeTarget.colId === col.id;
            const isColOfActiveCell =
              activeTarget?.kind === 'cell' &&
              activeTarget.sheetId === sheet.id &&
              activeTarget.colId === col.id;
            const renameKey = `${sheet.id}::${col.id}`;
            const isRenamingThis = renamingColKey === renameKey;

            return (
              <div
                key={col.id}
                style={{
                  width: `${col.width}px`,
                  minWidth: `${col.width}px`,
                  maxWidth: `${col.width}px`,
                  backgroundColor: col.headerBg || undefined,
                }}
                onClick={() =>
                  setActiveTarget({ kind: 'header', sheetId: sheet.id, colId: col.id })
                }
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (col.isRowIndex) return;
                  setRenamingColKey(renameKey);
                  setRenamingColValue(col.label);
                }}
                title={
                  col.isRowIndex
                    ? 'Numéro de ligne automatique'
                    : `Colonne ${getExcelColumnLetter(cIdx)} (${col.label}) — Double-cliquez pour renommer, glissez le bord droit pour redimensionner`
                }
                className={`relative min-h-10 border-r border-slate-700 flex items-center justify-center px-1.5 py-1.5 text-center cursor-pointer transition-colors ${
                  isHeaderSelected
                    ? 'bg-blue-100 ring-2 ring-inset ring-blue-600 z-10'
                    : isColOfActiveCell
                    ? 'bg-sky-50/90'
                    : 'hover:bg-slate-200/70'
                }`}
              >
                {isRenamingThis ? (
                  <input
                    autoFocus
                    type="text"
                    value={renamingColValue}
                    onChange={(e) => setRenamingColValue(e.target.value)}
                    onBlur={() => commitColumnRename(sheet.id, col.id, renamingColValue)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitColumnRename(sheet.id, col.id, renamingColValue);
                      } else if (e.key === 'Escape') {
                        setRenamingColKey(null);
                      }
                    }}
                    className="w-full bg-white border border-blue-500 rounded px-1 py-0.5 text-xs font-black uppercase text-center text-slate-900 outline-none"
                  />
                ) : (
                  <span
                    style={{ color: col.headerColor || '#0f172a' }}
                    className="font-black text-xs sm:text-[13px] tracking-wider uppercase truncate"
                  >
                    {col.label}
                  </span>
                )}

                {/* Draggable right resize handle */}
                <div
                  onMouseDown={(e) => handleColResizeMouseDown(e, sheet.id, col)}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="absolute top-0 right-0 w-2 h-full cursor-col-resize hover:bg-blue-500/40 active:bg-blue-600/60 z-20"
                  title="Glisser pour ajuster la largeur de la colonne"
                />
              </div>
            );
          })}

          {/* Quick [+] Add Column Button (exact Gradebook model!) */}
          <div className="w-[46px] min-w-[46px] flex items-center justify-center bg-slate-100 hover:bg-blue-50 transition-colors">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setWorkbook((prev) => ({ ...prev, activeSheetId: sheet.id }));
                setOpenPopover('addCol');
              }}
              className="w-7 h-7 rounded-md border border-dashed border-slate-400 hover:border-blue-600 hover:bg-blue-600 hover:text-white text-slate-600 flex items-center justify-center transition cursor-pointer"
              title="Ajouter une nouvelle colonne"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* DATA ROWS */}
        <div className="divide-y divide-slate-600/85">
          {displayedRows.length === 0 ? (
            <div className="py-8 text-center text-xs font-semibold text-slate-500 bg-slate-50/70">
              Aucune ligne ne correspond à votre recherche ou filtre.
            </div>
          ) : (
            displayedRows.map((row, rIdx) => {
              const isRowActive =
                activeTarget?.kind === 'cell' &&
                activeTarget.sheetId === sheet.id &&
                activeTarget.rowId === row.id;

              return (
                <div
                  key={row.id}
                  className={`group flex items-stretch min-h-[38px] transition-colors ${
                    isRowActive ? 'bg-blue-50/35' : 'bg-white hover:bg-slate-50/70'
                  }`}
                >
                  {sheet.columns.map((col, cIdx) => {
                    const isCellActive =
                      activeTarget?.kind === 'cell' &&
                      activeTarget.sheetId === sheet.id &&
                      activeTarget.rowId === row.id &&
                      activeTarget.colId === col.id;
                    const cellStyle = row.styles?.[col.id] || {};
                    const align: CellAlign = cellStyle.align || col.defaultAlign || 'left';
                    const cellValue = row.cells[col.id] ?? '';

                    // Datalist ID per semantic column key
                    const listId =
                      col.key === 'zone'
                        ? 'wb-list-machines'
                        : col.key === 'team'
                        ? 'wb-list-team'
                        : col.key === 's'
                        ? 'wb-list-status'
                        : col.key === 'p'
                        ? 'wb-list-priority'
                        : col.key === 'e'
                        ? 'wb-list-e'
                        : undefined;

                    // Semantic default styling when user hasn't set custom colors
                    const upperVal = cellValue.trim().toUpperCase();
                    let semanticBg = cellStyle.bgColor;
                    let semanticColor = cellStyle.color;
                    let semanticBold = cellStyle.bold;

                    if (!semanticBg && !semanticColor) {
                      if (col.key === 's' && (upperVal === 'OK' || upperVal === 'FAIT')) {
                        semanticBg = '#dcfce7';
                        semanticColor = '#15803d';
                        semanticBold = true;
                      } else if (col.key === 's' && (upperVal === 'BLOQ' || upperVal === 'ATT')) {
                        semanticBg = '#fef3c7';
                        semanticColor = '#b45309';
                        semanticBold = true;
                      } else if (col.key === 'p' && (upperVal === '1' || upperVal === 'P1')) {
                        semanticColor = '#dc2626';
                        semanticBold = true;
                      } else if (col.key === 'e' && upperVal === 'A') {
                        semanticColor = '#dc2626';
                        semanticBold = true;
                      }
                    }

                    const textDecorationParts: string[] = [];
                    if (cellStyle.underline) textDecorationParts.push('underline');
                    if (cellStyle.strike) textDecorationParts.push('line-through');

                    return (
                      <div
                        key={col.id}
                        style={{
                          width: `${col.width}px`,
                          minWidth: `${col.width}px`,
                          maxWidth: `${col.width}px`,
                          backgroundColor: semanticBg || undefined,
                        }}
                        onClick={() =>
                          setActiveTarget({
                            kind: 'cell',
                            sheetId: sheet.id,
                            rowId: row.id,
                            colId: col.id,
                          })
                        }
                        className={`relative border-r border-slate-600/80 flex items-center ${
                          isCellActive
                            ? 'ring-2 ring-inset ring-blue-600 z-10'
                            : ''
                        } ${col.isRowIndex ? 'bg-slate-50/90' : ''}`}
                      >
                        {col.isRowIndex ? (
                          <span className="w-full text-center font-mono tabular-nums text-xs font-black text-slate-700 select-none">
                            {cellValue || rIdx + 1}
                          </span>
                        ) : (
                          <input
                            type="text"
                            list={listId}
                            data-wb-cell={`${sheet.id}::${row.id}::${col.id}`}
                            value={cellValue}
                            onFocus={() =>
                              setActiveTarget({
                                kind: 'cell',
                                sheetId: sheet.id,
                                rowId: row.id,
                                colId: col.id,
                              })
                            }
                            onChange={(e) =>
                              mutateSheet(sheet.id, (s) =>
                                updateCellValueInSheet(s, row.id, col.id, e.target.value)
                              )
                            }
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, sheet, displayedRows, rIdx, cIdx)
                            }
                            style={{
                              textAlign: align,
                              fontWeight: semanticBold ? 700 : 500,
                              fontStyle: cellStyle.italic ? 'italic' : 'normal',
                              textDecoration:
                                textDecorationParts.length > 0
                                  ? textDecorationParts.join(' ')
                                  : 'none',
                              color: semanticColor || '#0f172a',
                              fontSize: `${cellStyle.fontSize || 12.5}px`,
                              fontFamily: cellStyle.fontFamily || 'Inter, sans-serif',
                            }}
                            className={`w-full h-full min-h-[36px] px-2 py-1 bg-transparent outline-none ${
                              col.key === 'date' ||
                              col.key === 'deadline' ||
                              col.key === 'p' ||
                              col.key === 'r'
                                ? 'tabular-nums'
                                : ''
                            }`}
                          />
                        )}
                      </div>
                    );
                  })}

                  {/* Quick Row Controls (Insert below / Delete row) */}
                  <div className="w-[46px] min-w-[46px] flex items-center justify-center gap-0.5 px-1 bg-slate-50/70">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddRow(sheet.id, 'below', row.id);
                      }}
                      className="w-5 h-5 rounded hover:bg-blue-100 text-slate-400 hover:text-blue-700 flex items-center justify-center transition cursor-pointer opacity-60 group-hover:opacity-100"
                      title="Insérer une ligne en dessous"
                    >
                      <Plus className="w-3 h-3 stroke-[2.5]" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSelectedRow(sheet.id, row.id);
                      }}
                      className="w-5 h-5 rounded hover:bg-red-100 text-slate-400 hover:text-red-600 flex items-center justify-center transition cursor-pointer opacity-60 group-hover:opacity-100"
                      title="Supprimer cette ligne"
                    >
                      <X className="w-3 h-3 stroke-[2.5]" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* INLINE [+ AJOUTER UNE LIGNE] ROW BAR (Gradebook style) */}
        <div className="flex items-center justify-between px-3 py-1.5 border-t border-slate-300 bg-slate-50/90">
          <button
            type="button"
            onClick={() => handleAddRow(sheet.id, 'end')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold text-blue-700 hover:bg-blue-100/80 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Ajouter une ligne</span>
          </button>
          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
            {sheet.rows.length} lignes · {sheet.columns.length} colonnes
          </span>
        </div>

        {/* AUTHENTIC BOTTOM ZONE — DAILY 31-DAY PERFORMANCE TRACKER (01..31) */}
        {sheet.kind === 'daily' && (
          <div className="border-t-2 border-slate-900 bg-slate-50/80 px-2.5 py-2">
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-700">
                Suivi journalier du mois (01 → 31) — Taux de réalisation (%)
              </span>
              {trackerStats && trackerStats.average !== null && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600 text-white text-[10.5px] font-black font-mono tabular-nums">
                  Moy. mois : {trackerStats.average}% ({trackerStats.filledDays} j)
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <div className="grid grid-cols-[repeat(31,minmax(32px,1fr))] border border-slate-800 bg-white">
                {DAYS_31.map((day) => (
                  <div
                    key={`d-hdr-${day}`}
                    className="border-r last:border-r-0 border-b border-slate-700 bg-slate-100 text-center text-[10px] font-mono font-black text-slate-800 py-0.5 select-none"
                  >
                    {day}
                  </div>
                ))}
                {DAYS_31.map((day) => {
                  const val = sheet.dailyTracker?.[day] ?? '';
                  const isFocused =
                    activeTarget?.kind === 'tracker' &&
                    activeTarget.sheetId === sheet.id &&
                    activeTarget.dayKey === day;
                  return (
                    <input
                      key={`d-val-${day}`}
                      type="text"
                      value={val}
                      onFocus={() =>
                        setActiveTarget({ kind: 'tracker', sheetId: sheet.id, dayKey: day })
                      }
                      onChange={(e) =>
                        mutateSheet(sheet.id, (s) => ({
                          ...s,
                          dailyTracker: {
                            ...(s.dailyTracker || {}),
                            [day]: e.target.value,
                          },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      placeholder="—"
                      aria-label={`Taux jour ${day}`}
                      className={`w-full h-7 border-r last:border-r-0 border-slate-400 text-center text-[10px] font-mono tabular-nums outline-none px-0.5 ${getTrackerPercentClasses(
                        val
                      )} ${isFocused ? 'ring-2 ring-inset ring-blue-600 z-10' : ''}`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* AUTHENTIC BOTTOM ZONE — WEEKLY / PROJECTS NOTES & PERMANENCES */}
        {sheet.kind === 'weekly' && (
          <div className="border-t-2 border-slate-900 bg-slate-50/90 px-3 py-2">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10.5px] font-black uppercase tracking-wider text-red-700">
                Dépannages / Permanences &amp; Consignes d’atelier
              </span>
              <span className="text-[10px] font-medium text-slate-400">
                Zone libre modifiable
              </span>
            </div>
            <textarea
              rows={2}
              value={sheet.footerNotes || ''}
              onChange={(e) =>
                mutateSheet(sheet.id, (s) => ({
                  ...s,
                  footerNotes: e.target.value,
                  updatedAt: new Date().toISOString(),
                }))
              }
              placeholder="Ex: Dépannage Balayeuse — Djems / Séry (04-12 au 03-01) · Permanence Samedi..."
              className="w-full rounded border border-slate-300 focus:border-blue-500 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none resize-y"
            />
          </div>
        )}
      </div>
    );
  };

  // Excel background column count & row count around the 3D sheet frame
  const maxColsVisible = useMemo(() => {
    const sumCols = visibleSheets.reduce((acc, s) => acc + s.columns.length + 2, 0);
    return Math.max(22, sumCols + 6);
  }, [visibleSheets]);

  const maxRowsVisible = useMemo(() => {
    const maxR = Math.max(...visibleSheets.map((s) => s.rows.length), 13);
    return maxR + 8;
  }, [visibleSheets]);

  const workbookShell = (
    <div
      className={`flex flex-col bg-[#f3f4f6] text-slate-900 select-none ${
        isFullscreen
          ? 'fixed inset-0 z-[999999] w-screen h-screen'
          : 'w-full h-full min-h-0'
      }`}
    >
      {/* Shared MaintPro Datalists for fast workshop autocomplete */}
      <datalist id="wb-list-machines">
        {machineSuggestions.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <datalist id="wb-list-team">
        {teamSuggestions.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <datalist id="wb-list-status">
        <option value="OK" />
        <option value="EC" />
        <option value="ATT" />
        <option value="BLOQ" />
      </datalist>
      <datalist id="wb-list-priority">
        <option value="1" />
        <option value="2" />
        <option value="3" />
      </datalist>
      <datalist id="wb-list-e">
        <option value="A" />
        <option value="E" />
        <option value="M" />
        <option value="1" />
      </datalist>

      {/* =================================================================== */}
      {/* 1. BARRE SUPÉRIEURE STYLE TABLEUR 3D (SAUVEGARDE, UNDO, VUE, ZOOM)  */}
      {/* =================================================================== */}
      <header className="bg-white dark:bg-[#1B2632] border-b border-slate-300 dark:border-[#293746] px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 z-40">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          {/* Bouton Enregistrer (Local + Cloud D1) */}
          <button
            type="button"
            onClick={() => {
              saveWorkBoardsToStorage(workbook, userId);
              persistToCloud(workbook);
              setSaveState('saved');
              onToast?.('Tableaux enregistrés sur le Cloud StudyCloud.', 'success');
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold transition cursor-pointer shrink-0"
            title="Enregistrer maintenant sur le Cloud (Ctrl+S)"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Enregistrer</span>
          </button>

          {/* Undo / Redo */}
          <div className="flex items-center bg-slate-100 border border-slate-300 rounded-md p-0.5 shrink-0">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="p-1 rounded hover:bg-white text-slate-700 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition"
              title="Annuler (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              className="p-1 rounded hover:bg-white text-slate-700 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition"
              title="Rétablir (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Statut d'enregistrement */}
          <div
            className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0 ${
              saveState === 'saving'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{saveState === 'saving' ? 'Enregistrement...' : 'Enregistré'}</span>
          </div>

          {/* Titre du tableau actif */}
          <div className="flex items-center gap-1.5 min-w-0 ml-1">
            <div className="w-2.5 h-2.5 rounded-xs bg-amber-500 border border-amber-700 shrink-0" />
            <span className="text-xs font-black text-slate-800 truncate">
              {sideBySideMode
                ? 'Vue 2 Tableaux (Hebdo. + Journaliers)'
                : activeSheet.bannerTitle}
            </span>
          </div>
        </div>

        {/* CONTRÔLES DROITE : VUE 2 TABLEAUX, ZOOM, EXPORT, PLEIN ÉCRAN */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Toggle Vue 1 Tableau vs Côte à côte (2 Tableaux) */}
          {workbook.sheets.length >= 2 && (
            <button
              type="button"
              onClick={() => setSideBySideMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold transition cursor-pointer ${
                sideBySideMode
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300'
              }`}
              title="Afficher les 2 tableaux côte à côte comme sur le mur de l’atelier"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">
                {sideBySideMode ? 'Vue 1 tableau' : 'Vue 2 tableaux'}
              </span>
            </button>
          )}

          {/* Contrôle Zoom */}
          <div className="flex items-center bg-slate-100 border border-slate-300 rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.max(55, z - 10))}
              className="w-6 h-6 flex items-center justify-center rounded hover:bg-white text-slate-700 cursor-pointer transition"
              title="Zoom arrière (-10%)"
            >
              <Minus className="w-3 h-3 stroke-[2.5]" />
            </button>
            <button
              type="button"
              onClick={() => setZoomPercent(95)}
              className="px-1.5 text-[11px] font-mono font-black text-slate-800 hover:text-blue-600 cursor-pointer min-w-[38px] text-center"
              title="Réinitialiser le zoom"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.min(150, z + 10))}
              className="w-6 h-6 flex items-center justify-center rounded hover:bg-white text-slate-700 cursor-pointer transition"
              title="Zoom avant (+10%)"
            >
              <Plus className="w-3 h-3 stroke-[2.5]" />
            </button>
          </div>

          {/* Menu Export */}
          <div className="relative" data-wb-popover="true">
            <button
              type="button"
              onClick={() => setOpenPopover((p) => (p === 'export' ? null : 'export'))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
              title="Exporter en Excel ou Imprimer en PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exporter</span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {openPopover === 'export' && (
              <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-slate-300 rounded-lg shadow-xl py-1 z-[120] text-xs">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="w-full px-3 py-2 text-left hover:bg-emerald-50 flex items-center gap-2 font-semibold text-slate-800 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Excel (.xlsx) — Tous les tableaux</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintBoard}
                  className="w-full px-3 py-2 text-left hover:bg-blue-50 flex items-center gap-2 font-semibold text-slate-800 cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Imprimer / PDF paysage</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    handleCopyTableTSV();
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-slate-100 flex items-center gap-2 font-semibold text-slate-800 cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-slate-600 shrink-0" />
                  <span>Copier le tableau (TSV)</span>
                </button>
              </div>
            )}
          </div>

          {/* Bouton Plein Écran (Portal) */}
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center border transition cursor-pointer shadow-xs ${
              isFullscreen
                ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-500'
                : 'bg-slate-900 hover:bg-slate-800 text-white border-slate-700'
            }`}
            title={isFullscreen ? 'Quitter le plein écran (Échap)' : 'Afficher en plein écran'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* =================================================================== */}
      {/* 2. RUBAN D'OUTILS STYLE WPS / EXCEL (TOUTES FONCTIONS ACTIVES)      */}
      {/* =================================================================== */}
      <section className="bg-[#f3f4f6] dark:bg-[#18222D] border-b border-slate-300 dark:border-[#293746] px-2 py-1 flex items-stretch gap-2 text-slate-700 dark:text-[#C6D4DF] shrink-0 overflow-x-auto z-30">
        {/* GROUPE 1 : PRESSE-PAPIERS */}
        <div className="flex flex-col items-center justify-between px-1.5 border-r border-slate-300/80 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCopyTableTSV}
              className={`p-1.5 rounded transition cursor-pointer ${
                copiedBanner
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'hover:bg-slate-200 text-blue-700'
              }`}
              title="Copier tout le tableau (format Excel / TSV)"
            >
              {copiedBanner ? (
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              ) : (
                <Copy className="w-3.5 h-3.5 stroke-[2.2]" />
              )}
            </button>
            <button
              type="button"
              onClick={handlePasteFromClipboard}
              className="p-1.5 rounded hover:bg-slate-200 text-amber-700 transition cursor-pointer"
              title="Coller depuis Excel / Presse-papiers"
            >
              <Clipboard className="w-3.5 h-3.5 stroke-[2.2]" />
            </button>
          </div>
          <span className="text-[9px] text-slate-500 font-semibold leading-none mt-0.5">
            Presse-papiers
          </span>
        </div>

        {/* GROUPE 2 : POLICE & MISE EN FORME */}
        <div className="flex flex-col items-center justify-between px-1.5 border-r border-slate-300/80 shrink-0">
          <div className="flex items-center gap-1 flex-nowrap">
            <select
              value={activeStyle.fontFamily || 'Inter'}
              onChange={(e) => applyStylePatch({ fontFamily: e.target.value })}
              className="h-6 px-1.5 bg-white border border-slate-300 rounded text-[11px] font-medium text-slate-800 outline-none cursor-pointer max-w-[96px]"
              title="Police de la cellule"
            >
              {WORKBOARD_FONT_FAMILIES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <select
              value={activeStyle.fontSize || 12}
              onChange={(e) => applyStylePatch({ fontSize: Number(e.target.value) })}
              className="h-6 px-1 bg-white border border-slate-300 rounded text-[11px] font-mono font-bold text-slate-800 outline-none cursor-pointer"
              title="Taille de police"
            >
              {WORKBOARD_FONT_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => applyStylePatch({ bold: !activeStyle.bold })}
              className={`w-6 h-6 rounded flex items-center justify-center transition cursor-pointer ${
                activeStyle.bold
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-slate-200 text-slate-800'
              }`}
              title="Gras"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyStylePatch({ italic: !activeStyle.italic })}
              className={`w-6 h-6 rounded flex items-center justify-center transition cursor-pointer ${
                activeStyle.italic
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-slate-200 text-slate-800'
              }`}
              title="Italique"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyStylePatch({ underline: !activeStyle.underline })}
              className={`w-6 h-6 rounded flex items-center justify-center transition cursor-pointer ${
                activeStyle.underline
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-slate-200 text-slate-800'
              }`}
              title="Souligné"
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyStylePatch({ strike: !activeStyle.strike })}
              className={`w-6 h-6 rounded flex items-center justify-center transition cursor-pointer ${
                activeStyle.strike
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-slate-200 text-slate-800'
              }`}
              title="Barré"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            {/* Couleur du texte */}
            <div className="relative" data-wb-popover="true">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === 'textColor' ? null : 'textColor'))
                }
                className="h-6 px-1.5 rounded hover:bg-slate-200 flex items-center gap-0.5 text-slate-800 cursor-pointer"
                title="Couleur du texte"
              >
                <Type className="w-3.5 h-3.5" />
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-slate-400"
                  style={{ backgroundColor: activeStyle.color || '#0f172a' }}
                />
              </button>
              {openPopover === 'textColor' && (
                <div className="fixed sm:absolute left-2 sm:left-0 top-24 sm:top-full sm:mt-1.5 bg-white border border-slate-300 rounded-lg shadow-xl p-2 z-[150] w-48">
                  <div className="text-[10px] font-bold uppercase text-slate-500 mb-1.5">
                    Couleur du texte
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {WORKBOARD_TEXT_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => {
                          applyStylePatch({ color: c.value });
                          setOpenPopover(null);
                        }}
                        className="h-7 rounded border border-slate-300 hover:scale-105 transition cursor-pointer"
                        style={{ backgroundColor: c.value }}
                        title={c.label}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Couleur de fond (Cellule / Ligne / Colonne) */}
            <div className="relative" data-wb-popover="true">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === 'fillColor' ? null : 'fillColor'))
                }
                className="h-6 px-1.5 rounded hover:bg-slate-200 flex items-center gap-0.5 text-slate-800 cursor-pointer"
                title="Couleur de remplissage (cellule, ligne ou colonne)"
              >
                <PaintBucket className="w-3.5 h-3.5 text-amber-600" />
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-slate-400"
                  style={{ backgroundColor: activeStyle.bgColor || '#ffffff' }}
                />
              </button>
              {openPopover === 'fillColor' && (
                <div className="fixed sm:absolute left-2 sm:left-0 top-24 sm:top-full sm:mt-1.5 bg-white border border-slate-300 rounded-lg shadow-xl p-2.5 z-[150] w-56">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Appliquer sur :
                    </span>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'cell', label: 'Case' },
                          { id: 'row', label: 'Ligne' },
                          { id: 'col', label: 'Col.' },
                        ] as const
                      ).map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setFillScope(sc.id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                            fillScope === sc.id
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {WORKBOARD_FILL_COLORS.map((c) => (
                      <button
                        key={c.label}
                        type="button"
                        onClick={() => {
                          applyStylePatch({ bgColor: c.value || undefined }, fillScope);
                          setOpenPopover(null);
                        }}
                        className="h-7 rounded border border-slate-300 text-[10px] font-bold hover:scale-105 transition cursor-pointer flex items-center justify-center"
                        style={{
                          backgroundColor: c.value || '#ffffff',
                          color: c.value === '#1e293b' ? '#ffffff' : '#334155',
                        }}
                        title={c.label}
                      >
                        {c.value ? '' : 'Aucun'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Alignements */}
            <div className="flex items-center border-l border-slate-300 pl-1 gap-0.5">
              {(
                [
                  { id: 'left', icon: AlignLeft, label: 'Aligner à gauche' },
                  { id: 'center', icon: AlignCenter, label: 'Centrer' },
                  { id: 'right', icon: AlignRight, label: 'Aligner à droite' },
                ] as const
              ).map((al) => {
                const Icon = al.icon;
                const active = activeStyle.align === al.id;
                return (
                  <button
                    key={al.id}
                    type="button"
                    onClick={() => applyStylePatch({ align: al.id })}
                    className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer transition ${
                      active ? 'bg-blue-600 text-white' : 'hover:bg-slate-200 text-slate-700'
                    }`}
                    title={al.label}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  applyStylePatch({
                    bold: false,
                    italic: false,
                    underline: false,
                    strike: false,
                    color: undefined,
                    bgColor: undefined,
                    align: undefined,
                    fontSize: undefined,
                    fontFamily: undefined,
                  })
                }
                className="w-6 h-6 rounded hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                title="Effacer la mise en forme de la case"
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <span className="text-[9px] text-slate-500 font-semibold leading-none mt-0.5">
            Police &amp; Style
          </span>
        </div>

        {/* GROUPE 3 : LIGNES & COLONNES (AJOUT / SUPPRESSION / RENOMMAGE) */}
        <div className="flex flex-col items-center justify-between px-1.5 border-r border-slate-300/80 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleAddRow(activeSheet.id, 'below')}
              className="h-6 px-2 rounded bg-white hover:bg-blue-50 border border-slate-300 hover:border-blue-400 text-[11px] font-bold text-slate-800 inline-flex items-center gap-1 cursor-pointer transition"
              title="Ajouter une ligne sous la sélection (ou à la fin)"
            >
              <Plus className="w-3 h-3 text-blue-600 stroke-[2.6]" />
              <span>Ligne</span>
            </button>
            <button
              type="button"
              onClick={() => handleDeleteSelectedRow()}
              className="h-6 px-2 rounded bg-white hover:bg-red-50 border border-slate-300 hover:border-red-300 text-[11px] font-bold text-red-700 inline-flex items-center gap-1 cursor-pointer transition"
              title="Supprimer la ligne sélectionnée"
            >
              <Trash2 className="w-3 h-3" />
              <span>Suppr. ligne</span>
            </button>

            <div className="relative" data-wb-popover="true">
              <button
                type="button"
                onClick={() => setOpenPopover((p) => (p === 'addCol' ? null : 'addCol'))}
                className="h-6 px-2 rounded bg-white hover:bg-emerald-50 border border-slate-300 hover:border-emerald-400 text-[11px] font-bold text-slate-800 inline-flex items-center gap-1 cursor-pointer transition"
                title="Ajouter une nouvelle colonne au tableau"
              >
                <Columns className="w-3 h-3 text-emerald-600" />
                <span>+ Colonne</span>
              </button>

              {openPopover === 'addCol' && (
                <div className="fixed sm:absolute left-2 sm:left-0 top-24 sm:top-full sm:mt-1.5 bg-white border border-slate-300 rounded-lg shadow-xl p-3 z-[150] w-64">
                  <div className="text-[11px] font-black uppercase text-slate-800 mb-2">
                    Nouvelle colonne
                  </div>
                  <input
                    autoFocus
                    type="text"
                    value={newColTitle}
                    onChange={(e) => setNewColTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleAddColumnConfirm(
                          activeSheet.id,
                          newColTitle,
                          newColHeaderColor
                        );
                      }
                    }}
                    placeholder="Ex: OBSERVATION, PIÈCE, COÛT..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 focus:border-blue-500 rounded text-xs font-semibold text-slate-900 outline-none mb-2"
                  />
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-[10px] font-bold text-slate-500">
                      Couleur titre :
                    </span>
                    <div className="flex items-center gap-1.5">
                      {[
                        { label: 'Noir', val: '#0f172a' },
                        { label: 'Rouge', val: '#dc2626' },
                        { label: 'Bleu', val: '#1d4ed8' },
                        { label: 'Vert', val: '#15803d' },
                      ].map((c) => (
                        <button
                          key={c.val}
                          type="button"
                          onClick={() => setNewColHeaderColor(c.val)}
                          className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                            newColHeaderColor === c.val
                              ? 'border-blue-500 scale-110'
                              : 'border-slate-300'
                          }`}
                          style={{ backgroundColor: c.val }}
                          title={c.label}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOpenPopover(null)}
                      className="px-2.5 py-1 rounded text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleAddColumnConfirm(
                          activeSheet.id,
                          newColTitle,
                          newColHeaderColor
                        )
                      }
                      disabled={!newColTitle.trim()}
                      className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Ajouter
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={startRenameSelectedColumn}
              className="h-6 px-1.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer transition"
              title="Renommer la colonne sélectionnée"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={handleDeleteSelectedColumn}
              className="h-6 px-2 rounded bg-white hover:bg-red-50 border border-slate-300 hover:border-red-300 text-[11px] font-bold text-red-700 inline-flex items-center gap-1 cursor-pointer transition"
              title="Supprimer la colonne sélectionnée"
            >
              <Trash2 className="w-3 h-3" />
              <span>Suppr. col.</span>
            </button>
          </div>
          <span className="text-[9px] text-slate-500 font-semibold leading-none mt-0.5">
            Lignes &amp; Colonnes
          </span>
        </div>

        {/* GROUPE 4 : RECHERCHE, FILTRE & OUTILS ATELIER */}
        <div className="flex flex-col items-center justify-between px-1.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <div className="relative flex items-center">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrer machine, équipe..."
                className="h-6 pl-6 pr-5 w-36 sm:w-44 bg-white border border-slate-300 focus:border-blue-500 rounded text-[11px] text-slate-800 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center bg-white border border-slate-300 rounded overflow-hidden">
              <Filter className="w-3 h-3 text-slate-400 ml-1.5 shrink-0" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="h-6 px-1 text-[11px] font-bold text-slate-700 bg-transparent outline-none cursor-pointer"
                title="Filtrer les lignes par statut"
              >
                <option value="ALL">Tout afficher</option>
                <option value="OPEN">En cours</option>
                <option value="DONE">Terminés (OK)</option>
                <option value="P1">Priorité 1</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleImportMaintProTasks}
              className="h-6 px-2 rounded bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-300 dark:border-amber-600/50 text-[11px] font-bold text-amber-900 dark:text-amber-300 inline-flex items-center gap-1 cursor-pointer transition"
              title="Importer les ordres de travail dans ce tableau"
            >
              <Download className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span>Importer OT</span>
            </button>

            <div className="relative" data-wb-popover="true">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === 'templates' ? null : 'templates'))
                }
                className="h-6 px-2 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                title="Modèles et réinitialisation"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Options</span>
              </button>
              {openPopover === 'templates' && (
                <div className="fixed sm:absolute right-2 sm:right-0 top-24 sm:top-full sm:mt-1.5 w-60 bg-white border border-slate-300 rounded-lg shadow-xl py-1 z-[150] text-xs">
                  <button
                    type="button"
                    onClick={handleLoadSampleIntoActive}
                    className="w-full px-3 py-2 text-left hover:bg-blue-50 font-semibold text-slate-800 cursor-pointer"
                  >
                    Charger un exemple d’atelier
                  </button>
                  <button
                    type="button"
                    onClick={handleResetOriginalColumns}
                    className="w-full px-3 py-2 text-left hover:bg-slate-100 font-semibold text-slate-700 cursor-pointer"
                  >
                    Restaurer les colonnes d’origine
                  </button>
                  <div className="my-1 border-t border-slate-200" />
                  <button
                    type="button"
                    onClick={handleClearActiveRows}
                    className="w-full px-3 py-2 text-left hover:bg-red-50 font-semibold text-red-700 cursor-pointer"
                  >
                    Vider toutes les lignes du tableau
                  </button>
                </div>
              )}
            </div>
          </div>
          <span className="text-[9px] text-slate-500 font-semibold leading-none mt-0.5">
            Atelier &amp; Filtres
          </span>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 3. BARRE DE FORMULE EXCEL (COORDONNÉE | fx | CHAMP ÉDITABLE)        */}
      {/* =================================================================== */}
      <div className="bg-white dark:bg-[#1B2632] border-b border-slate-300 dark:border-[#293746] px-2.5 py-1 flex items-center gap-2 shrink-0 z-20">
        <div className="min-w-[105px] max-w-[165px] px-2 py-0.5 bg-slate-100 dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded text-[11px] font-mono font-black text-slate-800 dark:text-[#E7EDF2] text-center truncate">
          {formulaBarMeta.coord}
        </div>
        <div className="text-xs font-serif italic font-black text-slate-400 px-1 border-r border-slate-300 dark:border-[#293746] select-none">
          fx
        </div>
        <input
          type="text"
          value={formulaBarMeta.value}
          disabled={!formulaBarMeta.editable}
          onChange={(e) => handleFormulaBarChange(e.target.value)}
          placeholder="Cliquez sur une case du tableau pour éditer son contenu ou son en-tête..."
          className="flex-1 min-w-0 text-xs font-medium text-slate-900 dark:text-[#E7EDF2] bg-transparent outline-none disabled:text-slate-400"
        />
      </div>

      {/* =================================================================== */}
      {/* 4. ESPACE FEUILLE 3D STYLE EXCEL / MOYENNES                         */}
      {/* =================================================================== */}
      <div className="flex-1 min-h-0 overflow-auto bg-[#e2e8f0]/75 dark:bg-[#141E27] relative">
        <div
          className="inline-block min-w-full pb-16 pr-14"
          style={{ zoom: `${zoomPercent}%` }}
        >
          {/* En-têtes de colonnes Excel A, B, C, ... */}
          <div className="flex items-center sticky top-0 z-30 select-none bg-[#f8fafc] dark:bg-[#18222D] border-b border-slate-300 dark:border-[#293746] shadow-2xs">
            <div className="w-9 h-6 bg-[#f1f5f9] dark:bg-[#1B2632] border-r border-slate-300 dark:border-[#293746] text-[10px] flex items-center justify-center font-mono text-slate-500 dark:text-[#7E94A6] shrink-0 sticky left-0 z-40">
              ◢
            </div>
            {Array.from({ length: maxColsVisible }).map((_, c) => (
              <div
                key={`xl-c-${c}`}
                className="w-20 h-6 border-r border-slate-300 dark:border-[#293746] bg-[#f8fafc] dark:bg-[#18222D] text-slate-500 dark:text-[#7E94A6] font-mono text-[10.5px] font-semibold flex items-center justify-center shrink-0"
              >
                {getExcelColumnLetter(c)}
              </div>
            ))}
          </div>

          <div className="flex items-stretch">
            {/* Gouttière numéros de lignes Excel 1, 2, 3... */}
            <div className="flex flex-col shrink-0 self-stretch select-none sticky left-0 z-20 bg-[#f8fafc] dark:bg-[#18222D] border-r border-slate-300 dark:border-[#293746] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.16)]">
              {Array.from({ length: maxRowsVisible }).map((_, r) => (
                <div
                  key={`xl-r-${r}`}
                  className="w-9 h-10 border-b border-slate-300 dark:border-[#293746] bg-[#f8fafc] dark:bg-[#18222D] text-slate-500 dark:text-[#7E94A6] font-mono text-[10px] font-semibold flex items-center justify-center shrink-0"
                >
                  {r + 1}
                </div>
              ))}
            </div>

            {/* Plateau 3D accueillant le ou les 2 tableaux encadrés */}
            <div className="relative p-4 sm:p-6 flex items-start gap-6 shrink-0">
              {visibleSheets.map((sheet) => renderBoardFrame(sheet))}
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 5. BARRE D'ONGLETS EXCEL EN BAS + COMPTEURS D'ATELIER               */}
      {/* =================================================================== */}
      <footer className="bg-[#f1f5f9] dark:bg-[#18222D] border-t border-slate-300 dark:border-[#293746] px-2.5 py-1 flex items-center justify-between gap-2 shrink-0 z-30">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          {workbook.sheets.map((sheet) => {
            const isSelected = !sideBySideMode && workbook.activeSheetId === sheet.id;
            const stats = countSheetMetrics(sheet);
            const isRenaming = renamingTabId === sheet.id;

            return (
              <div
                key={sheet.id}
                onClick={() => {
                  setSideBySideMode(false);
                  setWorkbook((prev) => ({ ...prev, activeSheetId: sheet.id }));
                }}
                onDoubleClick={() => {
                  setRenamingTabId(sheet.id);
                  setRenamingTabValue(sheet.tabLabel);
                }}
                title="Cliquer pour ouvrir · Double-cliquer pour renommer l’onglet"
                className={`group inline-flex items-center gap-1.5 px-3 py-1 rounded-t-md border text-xs font-bold cursor-pointer shrink-0 transition ${
                  isSelected
                    ? 'bg-white text-slate-900 border-slate-300 border-b-white shadow-xs -mt-px'
                    : 'bg-slate-200/70 hover:bg-slate-200 text-slate-600 border-transparent'
                }`}
              >
                <Table2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    sheet.kind === 'daily' ? 'text-red-600' : 'text-blue-600'
                  }`}
                />
                {isRenaming ? (
                  <input
                    autoFocus
                    type="text"
                    value={renamingTabValue}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenamingTabValue(e.target.value)}
                    onBlur={() => {
                      if (renamingTabValue.trim()) {
                        mutateSheet(sheet.id, (s) => ({
                          ...s,
                          tabLabel: renamingTabValue.trim(),
                        }));
                      }
                      setRenamingTabId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (renamingTabValue.trim()) {
                          mutateSheet(sheet.id, (s) => ({
                            ...s,
                            tabLabel: renamingTabValue.trim(),
                          }));
                        }
                        setRenamingTabId(null);
                      } else if (e.key === 'Escape') {
                        setRenamingTabId(null);
                      }
                    }}
                    className="w-28 bg-white border border-blue-500 rounded px-1 text-xs font-bold text-slate-900 outline-none"
                  />
                ) : (
                  <span>{sheet.tabLabel}</span>
                )}
                <span className="px-1.5 py-0.2 rounded bg-slate-100 text-[10px] font-mono font-bold text-slate-600 tabular-nums">
                  {stats.filledRows}
                </span>
                {workbook.sheets.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSheet(sheet.id);
                    }}
                    className="w-4 h-4 rounded hover:bg-red-100 text-slate-400 hover:text-red-600 flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
                    title="Supprimer cet onglet"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {/* Bouton + Nouveau tableau */}
          <div className="relative" data-wb-popover="true">
            <button
              type="button"
              onClick={() =>
                setOpenPopover((p) => (p === 'newSheet' ? null : 'newSheet'))
              }
              className="w-7 h-7 rounded-md hover:bg-slate-200 text-slate-700 flex items-center justify-center transition cursor-pointer shrink-0"
              title="Créer un nouvel onglet de tableau"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </button>

            {openPopover === 'newSheet' && (
              <div className="fixed sm:absolute left-2 sm:left-0 bottom-12 sm:bottom-full sm:mb-1.5 w-60 bg-white border border-slate-300 rounded-lg shadow-xl py-1 z-[150] text-xs">
                <button
                  type="button"
                  onClick={() => handleCreateSheet('daily', 'blank')}
                  className="w-full px-3 py-2 text-left hover:bg-red-50 font-semibold text-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-red-600" />
                  <span>Nouveau Tableau Journaliers</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCreateSheet('weekly', 'blank')}
                  className="w-full px-3 py-2 text-left hover:bg-blue-50 font-semibold text-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-blue-600" />
                  <span>Nouveau Tableau Hebdo. / Projets</span>
                </button>
                <div className="my-1 border-t border-slate-200" />
                <button
                  type="button"
                  onClick={() => handleCreateSheet(activeSheet.kind, 'duplicate')}
                  className="w-full px-3 py-2 text-left hover:bg-slate-100 font-semibold text-slate-700 flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-slate-600" />
                  <span>Dupliquer le tableau actif</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Compteurs synthétiques de droite */}
        <div className="hidden md:flex items-center gap-3 text-[11px] font-bold text-slate-600 tabular-nums shrink-0">
          <span>
            Travaux : <strong className="text-slate-900">{activeMetrics.filledRows}</strong>
          </span>
          <span>
            OK : <strong className="text-emerald-700">{activeMetrics.doneRows}</strong>
          </span>
          <span>
            P1 : <strong className="text-red-600">{activeMetrics.priorityOneRows}</strong>
          </span>
          {activeTrackerStats.average !== null && (
            <span>
              Moy. mois :{' '}
              <strong className="text-blue-700">{activeTrackerStats.average}%</strong>
            </span>
          )}
        </div>
      </footer>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(workbookShell, document.body);
  }

  return workbookShell;
};
