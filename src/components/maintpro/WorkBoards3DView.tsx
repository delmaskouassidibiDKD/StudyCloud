import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowUpDown,
  Banknote,
  BarChart3,
  Bold,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Clock,
  Columns,
  Copy,
  Download,
  Eraser,
  FileSpreadsheet,
  Filter,
  Italic,
  LayoutGrid,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  MoveHorizontal,
  MoveVertical,
  PaintBucket,
  Pencil,
  Plus,
  Printer,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Strikethrough,
  Table2,
  Trash2,
  Type,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { MaintProAPI } from '../../services/maintProApi';
import { useStudyCloudTheme } from '../../utils/studyCloudTheme';
import { SmartFloatingPopover } from '../teacher/SmartFloatingPopover';
import { useTablePinchZoom } from '../../hooks/useTablePinchZoom';
import { isTaskClosedStatus, type MaintProState } from './types';
import {
  WORKBOARD_FILL_COLORS,
  WORKBOARD_FONT_FAMILIES,
  WORKBOARD_FONT_SIZES,
  WORKBOARD_TEXT_COLORS,
  addColumnToSheet,
  addRowToSheet,
  applyStyleToColumnInSheet,
  applyStyleToRowInSheet,
  autoFitColumnWidthInSheet,
  computeDailyTrackerAverage,
  countSheetMetrics,
  createBlankRow,
  createDailyBoardSheet,
  createDailyColumns,
  createDefaultWorkbook,
  createMonthlyBoardSheet,
  createMonthlyColumns,
  createWeeklyBoardSheet,
  createWeeklyColumns,
  deleteColumnFromSheet,
  deleteRowFromSheet,
  formatMonthKeyFr,
  formatShortFrDate,
  getCurrentMonthKey,
  getExcelColumnLetter,
  getNextAvailablePriority,
  getUsedPrioritiesInSheet,
  hasLocationColumn,
  hasPriceColumn,
  isCostColumn,
  isLocationColumn,
  isMachineStateColumn,
  isPostponedColumn,
  isPriorityColumn,
  isRowContentFilled,
  isStatusColumn,
  makeWorkBoardId,
  parseCostCellValue,
  parsePriorityRank,
  renameColumnInSheet,
  renumberSheetRows,
  resizeAllRowsInSheet,
  resizeColumnInSheet,
  resizeRowInSheet,
  sanitizeCssHexColor,
  sanitizeLoadedWorkbook,
  sanitizeSpreadsheetFormulaCell,
  setUniquePriorityInSheet,
  sortSheetRowsByDate,
  sortSheetRowsByPriority,
  toggleOptionalLocationColumnInSheet,
  toggleOptionalPriceColumnInSheet,
  toggleRowDoneInSheet,
  toggleSheetDoneColumn,
  updateCellStyleInSheet,
  updateCellValueInSheet,
  type CellAlign,
  type WorkBoardCellStyle,
  type WorkBoardColumn,
  type WorkBoardDateSortMode,
  type WorkBoardKind,
  type WorkBoardRow,
  type WorkBoardSheet,
  type WorkBoardsWorkbook,
} from './workBoardsTypes';
import {
  autoComputeSheetPercentages,
  autoFixWorkBoardAnomalies,
  evaluateDeadlineRaw,
  syncWorkbookToMonthly,
} from './workBoardsAnalytics';
import { WorkBoardsAnalyticsPanel } from './WorkBoardsAnalyticsPanel';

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
  | 'dimensions'
  | 'addCol'
  | 'doneColumn'
  | 'optionalCols'
  | 'sortMenu'
  | 'export'
  | 'templates'
  | 'newSheet';

type SelectedResizeLine =
  | { type: 'col'; sheetId: string; colId: string }
  | { type: 'row'; sheetId: string; rowId: string }
  | null;

const DAYS_31 = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));
const WEEKS_5 = ['S1', 'S2', 'S3', 'S4', 'S5'] as const;
const DEFAULT_ROW_HEIGHT = 38;

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTrackerPercentClasses(rawVal: string, isDark: boolean): string {
  const cleaned = String(rawVal || '')
    .replace('%', '')
    .replace(',', '.')
    .trim();
  if (!cleaned) return isDark ? 'text-[#9AAAB6] bg-[#141E27]' : 'text-slate-700 bg-white';
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return isDark ? 'text-[#E7EDF2] bg-[#141E27]' : 'text-slate-700 bg-white';
  if (num >= 80) {
    return isDark
      ? 'text-emerald-300 font-extrabold bg-emerald-950/60'
      : 'text-emerald-700 font-extrabold bg-emerald-50';
  }
  if (num >= 50) {
    return isDark
      ? 'text-amber-300 font-extrabold bg-amber-950/55'
      : 'text-amber-700 font-extrabold bg-amber-50';
  }
  return isDark
    ? 'text-red-300 font-extrabold bg-red-950/60'
    : 'text-red-700 font-extrabold bg-red-50';
}

function isLightFillHex(hex?: string): boolean {
  if (!hex) return false;
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return false;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

export const WorkBoards3DView: React.FC<WorkBoards3DViewProps> = ({
  state,
  userId,
  onToast,
}) => {
  const { isDark } = useStudyCloudTheme();
  const [workbook, setWorkbook] = useState<WorkBoardsWorkbook>(() =>
    createDefaultWorkbook(false)
  );
  const [isCloudLoading, setIsCloudLoading] = useState<boolean>(true);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<WorkBoardsWorkbook[]>([]);
  const [redoStack, setRedoStack] = useState<WorkBoardsWorkbook[]>([]);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [activeTarget, setActiveTarget] = useState<ActiveTarget>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(95);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [sideBySideMode, setSideBySideMode] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'boards' | 'analytics'>('boards');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => getCurrentMonthKey());
  const selectedMonthKeyRef = useRef<string>(selectedMonthKey);
  selectedMonthKeyRef.current = selectedMonthKey;
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  // Floating popover state (SmartFloatingPopover via Portal — NEVER clipped inside overflow-x-auto!)
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const [popoverAnchorEl, setPopoverAnchorEl] = useState<HTMLElement | null>(null);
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

  // Menu Moyennes–grade resize state (Desktop mouse + Mobile 500ms touch hold)
  const [selectedLine, setSelectedLine] = useState<SelectedResizeLine>(null);
  const [resizingLine, setResizingLine] = useState<SelectedResizeLine>(null);
  const selectedLineRef = useRef<SelectedResizeLine>(null);
  selectedLineRef.current = selectedLine;
  const zoomPercentRef = useRef<number>(zoomPercent);
  zoomPercentRef.current = zoomPercent;
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const touchHoldTimerRef = useRef<number | null>(null);
  const activeTouchCleanupRef = useRef<(() => void) | null>(null);
  const lastTouchHandleTsRef = useRef<number>(0);
  const justFinishedDragRef = useRef<boolean>(false);
  const scrollHoldIntervalRef = useRef<number | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const cloudTimerRef = useRef<number | null>(null);
  const workbookRef = useRef<WorkBoardsWorkbook>(workbook);
  workbookRef.current = workbook;

  const stopContinuousScroll = useCallback(() => {
    if (scrollHoldIntervalRef.current !== null) {
      window.clearInterval(scrollHoldIntervalRef.current);
      scrollHoldIntervalRef.current = null;
    }
  }, []);

  const scrollGridBy = useCallback((deltaX: number) => {
    const el = gridContainerRef.current;
    if (!el) return;
    el.scrollBy({ left: deltaX, behavior: 'smooth' });
  }, []);

  const startContinuousScroll = useCallback(
    (direction: -1 | 1) => {
      stopContinuousScroll();
      const el = gridContainerRef.current;
      if (!el) return;
      el.scrollLeft += direction * 48;
      scrollHoldIntervalRef.current = window.setInterval(() => {
        const target = gridContainerRef.current;
        if (!target) {
          stopContinuousScroll();
          return;
        }
        target.scrollLeft += direction * 36;
      }, 36);
    },
    [stopContinuousScroll]
  );

  // Two-finger pinch-to-zoom like Menu Moyennes!
  useTablePinchZoom(gridContainerRef, zoomPercent, setZoomPercent, {
    min: 50,
    max: 150,
    onPinchStart: () => {
      if (touchHoldTimerRef.current !== null) {
        window.clearTimeout(touchHoldTimerRef.current);
        touchHoldTimerRef.current = null;
      }
      activeTouchCleanupRef.current?.();
      activeTouchCleanupRef.current = null;
    },
  });

  const closePopover = useCallback(() => {
    setOpenPopover(null);
    setPopoverAnchorEl(null);
  }, []);

  const togglePopover = useCallback(
    (name: Exclude<OpenPopover, null>, anchor: HTMLElement | null) => {
      setOpenPopover((prev) => {
        if (prev === name) {
          setPopoverAnchorEl(null);
          return null;
        }
        setPopoverAnchorEl(anchor);
        return name;
      });
    },
    []
  );

  const hasUnsavedChangesRef = useRef<boolean>(false);

  // Synchronisation 100 % Cloud (base de données StudyCloud, aucun stockage local)
  const reloadFromCloud = useCallback(() => {
    setIsCloudLoading(true);
    setCloudError(null);
    setUndoStack([]);
    setRedoStack([]);
    setActiveTarget(null);
    hasUnsavedChangesRef.current = false;

    return MaintProAPI.getWorkboards()
      .then((res) => {
        const safeWb = sanitizeLoadedWorkbook(res?.workbook);
        setWorkbook(safeWb || createDefaultWorkbook(false));
        setCloudError(null);
      })
      .catch((err: any) => {
        setCloudError(err?.message || 'Impossible de charger vos tableaux depuis le serveur.');
      })
      .finally(() => {
        setIsCloudLoading(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    setIsCloudLoading(true);
    setCloudError(null);
    setUndoStack([]);
    setRedoStack([]);
    setActiveTarget(null);
    hasUnsavedChangesRef.current = false;

    MaintProAPI.getWorkboards()
      .then((res) => {
        if (!active) return;
        const safeWb = sanitizeLoadedWorkbook(res?.workbook);
        setWorkbook(safeWb || createDefaultWorkbook(false));
        setCloudError(null);
      })
      .catch((err: any) => {
        if (!active) return;
        setCloudError(err?.message || 'Impossible de charger vos tableaux depuis le serveur.');
      })
      .finally(() => {
        if (active) setIsCloudLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const onExternalUpdate = () => {
      void reloadFromCloud();
    };
    window.addEventListener('maintpro-workboards-updated', onExternalUpdate);
    return () => {
      window.removeEventListener('maintpro-workboards-updated', onExternalUpdate);
    };
  }, [reloadFromCloud]);

  const persistToCloud = useCallback(
    (wb: WorkBoardsWorkbook) => {
      const consolidated = syncWorkbookToMonthly(wb, selectedMonthKeyRef.current).workbook;
      setSaveState('saving');
      void MaintProAPI.saveWorkboards(consolidated)
        .then(() => {
          hasUnsavedChangesRef.current = false;
          setSaveState('saved');
          setCloudError(null);
        })
        .catch((err: any) => {
          setSaveState('error');
          const msg = err?.message || 'Échec de l’enregistrement sur le serveur.';
          setCloudError(msg);
          onToast?.(msg, 'warn');
        });
    },
    [onToast]
  );

  const schedulePersist = useCallback(
    (nextWb: WorkBoardsWorkbook, immediate = false) => {
      hasUnsavedChangesRef.current = true;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (cloudTimerRef.current !== null) {
        window.clearTimeout(cloudTimerRef.current);
        cloudTimerRef.current = null;
      }
      if (immediate) {
        persistToCloud(nextWb);
        return;
      }
      setSaveState('saving');
      cloudTimerRef.current = window.setTimeout(() => {
        persistToCloud(nextWb);
        cloudTimerRef.current = null;
      }, 900);
    },
    [persistToCloud]
  );

  useEffect(() => {
    return () => {
      stopContinuousScroll();
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (cloudTimerRef.current !== null) {
        window.clearTimeout(cloudTimerRef.current);
        if (hasUnsavedChangesRef.current) {
          const consolidated = syncWorkbookToMonthly(
            workbookRef.current,
            selectedMonthKeyRef.current
          ).workbook;
          void MaintProAPI.saveWorkboards(consolidated).catch(() => {});
        }
      }
      if (touchHoldTimerRef.current !== null) {
        window.clearTimeout(touchHoldTimerRef.current);
      }
      activeTouchCleanupRef.current?.();
    };
  }, [userId, stopContinuousScroll]);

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
        persistToCloud(workbookRef.current);
        onToast?.('Enregistrement des tableaux sur votre compte...', 'info');
      } else if (e.key === 'Escape') {
        if (openPopover) {
          closePopover();
        } else if (selectedLineRef.current) {
          setSelectedLine(null);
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
  }, [
    handleUndo,
    handleRedo,
    userId,
    persistToCloud,
    onToast,
    openPopover,
    closePopover,
    renamingColKey,
    renamingTabId,
    isFullscreen,
  ]);

  // Active sheet resolution — en vue 1 tableau, l'onglet actif fait toujours foi
  const activeSheet: WorkBoardSheet = useMemo(() => {
    const targetSheetId =
      sideBySideMode && activeTarget?.sheetId ? activeTarget.sheetId : workbook.activeSheetId;
    return (
      workbook.sheets.find((s) => s.id === targetSheetId) ||
      workbook.sheets.find((s) => s.id === workbook.activeSheetId) ||
      workbook.sheets[0]
    );
  }, [workbook, activeTarget, sideBySideMode]);

  // Active column & active row (for Dimensions popover)
  const activeColumnObj = useMemo(() => {
    if (activeTarget && (activeTarget.kind === 'cell' || activeTarget.kind === 'header')) {
      const sh = workbook.sheets.find((s) => s.id === activeTarget.sheetId);
      return sh?.columns.find((c) => c.id === activeTarget.colId) || null;
    }
    return activeSheet.columns.find((c) => !c.isRowIndex) || activeSheet.columns[0] || null;
  }, [activeTarget, workbook.sheets, activeSheet]);

  const activeRowObj = useMemo(() => {
    if (activeTarget?.kind === 'cell') {
      const sh = workbook.sheets.find((s) => s.id === activeTarget.sheetId);
      return sh?.rows.find((r) => r.id === activeTarget.rowId) || null;
    }
    return activeSheet.rows[0] || null;
  }, [activeTarget, workbook.sheets, activeSheet]);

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

  const handleCellValueEdit = useCallback(
    (sheetId: string, rowId: string, colId: string, rawVal: string) => {
      const sheet = workbookRef.current.sheets.find((s) => s.id === sheetId);
      const col = sheet?.columns.find((c) => c.id === colId);
      const row = sheet?.rows.find((r) => r.id === rowId);
      if (!sheet || !col || !row) return;

      if (isPriorityColumn(col)) {
        const res = setUniquePriorityInSheet(sheet, rowId, colId, rawVal);
        if (!res.ok) {
          onToast?.(
            res.error || 'Ce numéro de priorité est déjà attribué à une autre tâche dans ce tableau.',
            'warn'
          );
          return;
        }
        mutateSheet(sheetId, () => res.sheet);
        return;
      }

      if (isStatusColumn(col)) {
        const upper = rawVal.trim().toUpperCase();
        const isMarkingOk =
          upper === 'OK' ||
          upper === 'FAIT' ||
          upper === 'CLOS' ||
          upper === 'TERMINE' ||
          upper === 'TERMINÉ' ||
          upper === 'SATISFAIT';
        if (isMarkingOk && !isRowContentFilled(sheet, row)) {
          onToast?.('Écrivez d’abord une tâche sur cette ligne avant de la valider OK.', 'warn');
          return;
        }
      }

      mutateSheet(sheetId, (s) => updateCellValueInSheet(s, rowId, colId, rawVal));
    },
    [mutateSheet, onToast]
  );

  const handleSortActiveByPriority = useCallback(() => {
    let count = 0;
    mutateSheet(activeSheet.id, (s) => {
      const res = sortSheetRowsByPriority(s);
      count = res.prioritizedCount;
      return res.sheet;
    });
    closePopover();
    onToast?.(
      count > 0
        ? `${count} tâche(s) classée(s) dans l’ordre des priorités (1, 2, 3…).`
        : 'Aucune priorité numérotée à trier dans ce tableau.',
      count > 0 ? 'success' : 'info'
    );
  }, [activeSheet.id, mutateSheet, closePopover, onToast]);

  const handleSortActiveByDate = useCallback(
    (mode: WorkBoardDateSortMode) => {
      let dated = 0;
      let arrived = 0;
      let upcoming = 0;
      mutateSheet(activeSheet.id, (s) => {
        const res = sortSheetRowsByDate(s, mode);
        dated = res.datedCount;
        arrived = res.arrivedCount;
        upcoming = res.upcomingCount;
        return res.sheet;
      });
      closePopover();
      if (dated === 0) {
        onToast?.('Aucune date valide (ex : 15-12 ou 2026-12-15) à trier dans ce tableau.', 'info');
        return;
      }
      onToast?.(
        mode === 'deadline_urgent'
          ? `${dated} tâche(s) classée(s) par urgence de délai (${arrived} arrivée(s)/retard, ${upcoming} à venir).`
          : `${dated} tâche(s) triée(s) par date croissante (${arrived} déjà arrivée(s), ${upcoming} à venir).`,
        'success'
      );
    },
    [activeSheet.id, mutateSheet, closePopover, onToast]
  );

  const handleToggleOptionalPriceColumn = useCallback(
    (scope: 'active' | 'all', visible?: boolean) => {
      let nowActive = false;
      commitWorkbook((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) => {
          if (scope === 'active' && s.id !== activeSheet.id) return s;
          const res = toggleOptionalPriceColumnInSheet(s, visible);
          if (s.id === activeSheet.id) nowActive = res.active;
          return res.sheet;
        }),
      }));
      onToast?.(
        scope === 'all'
          ? visible
            ? 'Colonne PRIX (FCFA) ajoutée sur tous les tableaux.'
            : 'Colonne PRIX (FCFA) masquée sur tous les tableaux.'
          : nowActive
          ? 'Colonne PRIX (FCFA) ajoutée derrière SATISFAIT (OK / S).'
          : 'Colonne PRIX (FCFA) masquée (les montants restent mémorisés).',
        nowActive || visible ? 'success' : 'info'
      );
    },
    [activeSheet.id, commitWorkbook, onToast]
  );

  const handleToggleOptionalLocationColumn = useCallback(
    (scope: 'active' | 'all', visible?: boolean) => {
      let nowActive = false;
      commitWorkbook((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) => {
          if (scope === 'active' && s.id !== activeSheet.id) return s;
          const res = toggleOptionalLocationColumnInSheet(s, visible);
          if (s.id === activeSheet.id) nowActive = res.active;
          return res.sheet;
        }),
      }));
      onToast?.(
        scope === 'all'
          ? visible
            ? 'Colonne LIEU / ZONE ajoutée sur tous les tableaux.'
            : 'Colonne LIEU / ZONE masquée sur tous les tableaux.'
          : nowActive
          ? 'Colonne LIEU / ZONE ajoutée pour indiquer l’endroit d’intervention.'
          : 'Colonne LIEU / ZONE masquée (les lieux restent mémorisés).',
        nowActive || visible ? 'success' : 'info'
      );
    },
    [activeSheet.id, commitWorkbook, onToast]
  );

  const handleSelectSheetTab = useCallback(
    (sheet: WorkBoardSheet) => {
      setActiveTarget(null);
      setSelectedLine(null);
      setRenamingColKey(null);
      closePopover();
      setViewMode('boards');
      setSideBySideMode(false);
      setWorkbook((prev) => {
        if (sheet.kind === 'monthly') {
          const synced = syncWorkbookToMonthly(
            prev,
            sheet.monthKey || selectedMonthKeyRef.current
          ).workbook;
          return { ...synced, activeSheetId: sheet.id };
        }
        return { ...prev, activeSheetId: sheet.id };
      });
      if (gridContainerRef.current) {
        gridContainerRef.current.scrollLeft = 0;
      }
    },
    [closePopover]
  );

  const handleFormulaBarChange = (val: string) => {
    if (!activeTarget) return;
    if (activeTarget.kind === 'cell') {
      handleCellValueEdit(activeTarget.sheetId, activeTarget.rowId, activeTarget.colId, val);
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
      closePopover();
      onToast?.(`Colonne « ${clean.toUpperCase()} » ajoutée.`, 'success');
    },
    [activeTarget, mutateSheet, closePopover, onToast]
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
    if (isStatusColumn(col)) {
      onToast?.(
        'La colonne SATISFAIT (OK / S) est protégée. Utilisez le menu « Cases » en haut pour afficher ou masquer les cases à cocher.',
        'warn'
      );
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

  // ============================================================================
  // REDIMENSIONNEMENT COLONNES & LIGNES (MODÈLE EXACT MENU MOYENNES : SOURIS + TACTILE)
  // ============================================================================
  const isColResizeActive = (sheetId: string, colId: string) =>
    (resizingLine?.type === 'col' && resizingLine.sheetId === sheetId && resizingLine.colId === colId) ||
    (selectedLine?.type === 'col' && selectedLine.sheetId === sheetId && selectedLine.colId === colId);

  const isRowResizeActive = (sheetId: string, rowId: string) =>
    (resizingLine?.type === 'row' && resizingLine.sheetId === sheetId && resizingLine.rowId === rowId) ||
    (selectedLine?.type === 'row' && selectedLine.sheetId === sheetId && selectedLine.rowId === rowId);

  const handleStartColResizeMouse = useCallback(
    (e: React.MouseEvent, sheetId: string, col: WorkBoardColumn) => {
      if (Date.now() - lastTouchHandleTsRef.current < 700) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startWidth = col.width;
      const zoomScale = Math.max(0.3, zoomPercentRef.current / 100);
      let hasMoved = false;

      const onMove = (moveEvt: MouseEvent) => {
        const deltaX = (moveEvt.clientX - startX) / zoomScale;
        if (Math.abs(deltaX) > 2) {
          if (!hasMoved) {
            hasMoved = true;
            setSelectedLine({ type: 'col', sheetId, colId: col.id });
            setResizingLine({ type: 'col', sheetId, colId: col.id });
          }
          moveEvt.preventDefault();
          const nextWidth = Math.max(38, Math.min(560, Math.round(startWidth + deltaX)));
          mutateSheet(sheetId, (s) => resizeColumnInSheet(s, col.id, nextWidth), {
            recordHistory: false,
          });
        }
      };

      const onUp = () => {
        if (hasMoved) {
          justFinishedDragRef.current = true;
          setSelectedLine(null);
          schedulePersist(workbookRef.current, false);
          window.setTimeout(() => {
            justFinishedDragRef.current = false;
          }, 60);
        }
        setResizingLine(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove, { passive: false });
      window.addEventListener('mouseup', onUp);
    },
    [mutateSheet, schedulePersist]
  );

  const handleStartRowResizeMouse = useCallback(
    (e: React.MouseEvent, sheetId: string, row: WorkBoardRow) => {
      if (Date.now() - lastTouchHandleTsRef.current < 700) return;
      e.preventDefault();
      e.stopPropagation();

      const startY = e.clientY;
      const startHeight = row.height || DEFAULT_ROW_HEIGHT;
      const zoomScale = Math.max(0.3, zoomPercentRef.current / 100);
      let hasMoved = false;

      const onMove = (moveEvt: MouseEvent) => {
        const deltaY = (moveEvt.clientY - startY) / zoomScale;
        if (Math.abs(deltaY) > 2) {
          if (!hasMoved) {
            hasMoved = true;
            setSelectedLine({ type: 'row', sheetId, rowId: row.id });
            setResizingLine({ type: 'row', sheetId, rowId: row.id });
          }
          moveEvt.preventDefault();
          const nextHeight = Math.max(30, Math.min(320, Math.round(startHeight + deltaY)));
          mutateSheet(sheetId, (s) => resizeRowInSheet(s, row.id, nextHeight), {
            recordHistory: false,
          });
        }
      };

      const onUp = () => {
        if (hasMoved) {
          justFinishedDragRef.current = true;
          setSelectedLine(null);
          schedulePersist(workbookRef.current, false);
          window.setTimeout(() => {
            justFinishedDragRef.current = false;
          }, 60);
        }
        setResizingLine(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove, { passive: false });
      window.addEventListener('mouseup', onUp);
    },
    [mutateSheet, schedulePersist]
  );

  // Recherche tactile en pixels réels de la bordure la plus proche du doigt (modèle Menu Moyennes)
  const findNearestTouchResizeTarget = (
    clientX: number,
    clientY: number,
    maxDistPx: number,
    onlyTarget?: SelectedResizeLine
  ): {
    type: 'col' | 'row';
    sheetId: string;
    colId?: string;
    rowId?: string;
    dist: number;
  } | null => {
    const container = gridContainerRef.current;
    if (!container) return null;
    const handles = container.querySelectorAll<HTMLElement>('[data-wb-resize-handle="true"]');
    let best: {
      type: 'col' | 'row';
      sheetId: string;
      colId?: string;
      rowId?: string;
      dist: number;
    } | null = null;

    handles.forEach((el) => {
      const hType = el.dataset.resizeType as 'col' | 'row' | undefined;
      const hSheet = el.dataset.resizeSheet;
      const hCol = el.dataset.resizeCol;
      const hRow = el.dataset.resizeRow;
      if (!hType || !hSheet) return;
      if (onlyTarget) {
        if (onlyTarget.type !== hType || onlyTarget.sheetId !== hSheet) return;
        if (onlyTarget.type === 'col' && onlyTarget.colId !== hCol) return;
        if (onlyTarget.type === 'row' && onlyTarget.rowId !== hRow) return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      let dist = Infinity;
      if (hType === 'col') {
        if (clientY >= rect.top - 14 && clientY <= rect.bottom + 14) {
          dist = Math.abs(clientX - (rect.left + rect.right) / 2);
        }
      } else {
        if (clientX >= rect.left - 14 && clientX <= rect.right + 14) {
          dist = Math.abs(clientY - (rect.top + rect.bottom) / 2);
        }
      }

      if (dist <= maxDistPx && (!best || dist < best.dist)) {
        best = { type: hType, sheetId: hSheet, colId: hCol, rowId: hRow, dist };
      }
    });

    return best;
  };

  const handleGridTouchStartForResize = (e: React.TouchEvent<HTMLDivElement>) => {
    if (openPopover) return;
    if (e.touches.length !== 1) {
      if (touchHoldTimerRef.current !== null) {
        window.clearTimeout(touchHoldTimerRef.current);
        touchHoldTimerRef.current = null;
      }
      activeTouchCleanupRef.current?.();
      activeTouchCleanupRef.current = null;
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-wb-resize-pill="true"]')) return;

    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const touchStartTs = Date.now();
    const zoomScale = Math.max(0.3, zoomPercentRef.current / 100);
    const currentSelected = selectedLineRef.current;

    const hitSelected = currentSelected
      ? findNearestTouchResizeTarget(startX, startY, 38, currentSelected)
      : null;
    const hitCandidate = hitSelected || findNearestTouchResizeTarget(startX, startY, 22, null);

    if (!currentSelected && !hitCandidate) return;

    activeTouchCleanupRef.current?.();
    if (touchHoldTimerRef.current !== null) {
      window.clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }

    const resolveSize = (target: SelectedResizeLine): number => {
      if (!target) return DEFAULT_ROW_HEIGHT;
      const sh = workbookRef.current.sheets.find((s) => s.id === target.sheetId);
      if (!sh) return DEFAULT_ROW_HEIGHT;
      if (target.type === 'col') {
        return sh.columns.find((c) => c.id === target.colId)?.width || 120;
      }
      return sh.rows.find((r) => r.id === target.rowId)?.height || DEFAULT_ROW_HEIGHT;
    };

    let activeTargetLine: SelectedResizeLine = hitSelected
      ? hitSelected.type === 'col' && hitSelected.colId
        ? { type: 'col', sheetId: hitSelected.sheetId, colId: hitSelected.colId }
        : hitSelected.type === 'row' && hitSelected.rowId
        ? { type: 'row', sheetId: hitSelected.sheetId, rowId: hitSelected.rowId }
        : null
      : null;

    let isArmed = Boolean(hitSelected && activeTargetLine);
    let activatedNow = false;
    let hasDragged = false;
    let maxMoveDist = 0;
    let dragOriginX = startX;
    let dragOriginY = startY;
    let latestX = startX;
    let latestY = startY;
    let initialVal = resolveSize(activeTargetLine);

    if (hitSelected) {
      lastTouchHandleTsRef.current = Date.now();
    } else if (hitCandidate) {
      const candLine: SelectedResizeLine =
        hitCandidate.type === 'col' && hitCandidate.colId
          ? { type: 'col', sheetId: hitCandidate.sheetId, colId: hitCandidate.colId }
          : hitCandidate.type === 'row' && hitCandidate.rowId
          ? { type: 'row', sheetId: hitCandidate.sheetId, rowId: hitCandidate.rowId }
          : null;
      if (candLine) {
        touchHoldTimerRef.current = window.setTimeout(() => {
          touchHoldTimerRef.current = null;
          activeTargetLine = candLine;
          isArmed = true;
          activatedNow = true;
          dragOriginX = latestX;
          dragOriginY = latestY;
          initialVal = resolveSize(candLine);
          lastTouchHandleTsRef.current = Date.now();
          setSelectedLine(candLine);
          try {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              navigator.vibrate(25);
            }
          } catch {}
        }, 500);
      }
    }

    const cleanup = () => {
      if (touchHoldTimerRef.current !== null) {
        window.clearTimeout(touchHoldTimerRef.current);
        touchHoldTimerRef.current = null;
      }
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
      if (activeTouchCleanupRef.current === cleanup) {
        activeTouchCleanupRef.current = null;
      }
    };
    activeTouchCleanupRef.current = cleanup;

    const onTouchCancel = () => {
      setResizingLine(null);
      cleanup();
    };

    const onTouchMove = (moveEvt: TouchEvent) => {
      if (moveEvt.touches.length !== 1) {
        setResizingLine(null);
        cleanup();
        return;
      }
      const cur = moveEvt.touches[0];
      latestX = cur.clientX;
      latestY = cur.clientY;
      const dist = Math.hypot(cur.clientX - startX, cur.clientY - startY);
      if (dist > maxMoveDist) maxMoveDist = dist;

      if (!isArmed || !activeTargetLine) {
        if (dist > 22 && touchHoldTimerRef.current !== null) {
          window.clearTimeout(touchHoldTimerRef.current);
          touchHoldTimerRef.current = null;
        }
        return;
      }

      const axisDelta =
        activeTargetLine.type === 'col' ? cur.clientX - dragOriginX : cur.clientY - dragOriginY;
      if (!hasDragged && Math.abs(axisDelta) > 3) {
        hasDragged = true;
        setResizingLine(activeTargetLine);
      }
      if (hasDragged) {
        moveEvt.preventDefault();
        moveEvt.stopPropagation();
        lastTouchHandleTsRef.current = Date.now();
        if (activeTargetLine.type === 'col') {
          const { sheetId, colId } = activeTargetLine;
          const nextW = Math.max(38, Math.min(560, Math.round(initialVal + axisDelta / zoomScale)));
          mutateSheet(
            sheetId,
            (s) => resizeColumnInSheet(s, colId, nextW),
            { recordHistory: false }
          );
        } else {
          const { sheetId, rowId } = activeTargetLine;
          const nextH = Math.max(30, Math.min(320, Math.round(initialVal + axisDelta / zoomScale)));
          mutateSheet(
            sheetId,
            (s) => resizeRowInSheet(s, rowId, nextH),
            { recordHistory: false }
          );
        }
      }
    };

    const onTouchEnd = () => {
      const elapsed = Date.now() - touchStartTs;
      if (hasDragged) {
        lastTouchHandleTsRef.current = Date.now();
        setResizingLine(null);
        schedulePersist(workbookRef.current, false);
      } else if (activatedNow) {
        lastTouchHandleTsRef.current = Date.now();
      } else if (currentSelected && maxMoveDist < 14 && elapsed < 350) {
        lastTouchHandleTsRef.current = Date.now();
        setSelectedLine(null);
      }
      cleanup();
    };

    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchCancel);
  };

  // Copy active sheet as TSV (formula-sanitized)
  const handleCopyTableTSV = useCallback(async () => {
    const headerLine = activeSheet.columns.map((c) => sanitizeSpreadsheetFormulaCell(c.label)).join('\t');
    const bodyLines = activeSheet.rows.map((r) =>
      activeSheet.columns
        .map((c) => sanitizeSpreadsheetFormulaCell(String(r.cells[c.id] || '').replace(/\t|\n/g, ' ')))
        .join('\t')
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

  const handlePasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      const targetSheet = activeSheet;
      const startRowIdx =
        activeTarget?.kind === 'cell' && activeTarget.sheetId === targetSheet.id
          ? Math.max(0, targetSheet.rows.findIndex((r) => r.id === activeTarget.rowId))
          : 0;
      const startColIdx =
        activeTarget?.kind === 'cell' && activeTarget.sheetId === targetSheet.id
          ? Math.max(0, targetSheet.columns.findIndex((c) => c.id === activeTarget.colId))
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
              updatedCells[col.id] = val.trim().slice(0, 500);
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

  const handleImportMaintProTasks = useCallback(() => {
    const tasks = state.tasks || [];
    if (tasks.length === 0) {
      onToast?.('Aucun ordre de travail enregistré pour le moment.', 'info');
      return;
    }
    const assetsById = new Map((state.assets || []).map((a) => [a.id, a]));
    const teamById = new Map((state.team || []).map((m) => [m.id, m.name]));
    const targetSheet = activeSheet;
    const colDate = targetSheet.columns.find((c) => c.key === 'date');
    const colZone = targetSheet.columns.find((c) => c.key === 'zone');
    const colProblem = targetSheet.columns.find((c) => c.key === 'problem');
    const colAction = targetSheet.columns.find((c) => c.key === 'action');
    const colP = targetSheet.columns.find((c) => isPriorityColumn(c));
    const colTeam = targetSheet.columns.find((c) => c.key === 'team');
    const colDeadline = targetSheet.columns.find((c) => c.key === 'deadline');
    const colS = targetSheet.columns.find((c) => isStatusColumn(c));
    const colE = targetSheet.columns.find((c) => isMachineStateColumn(c));

    mutateSheet(targetSheet.id, (s) => {
      const nextRows = [...s.rows];
      const usedPrios = new Set<number>(getUsedPrioritiesInSheet(s));

      for (const task of tasks) {
        const asset = task.assetId ? assetsById.get(task.assetId) : undefined;
        const zoneLabel = asset?.name || task.assetName || task.title;
        const problemText = task.title;
        const actionText = task.description?.trim() || 'Inspecter & réparer';
        const dateLabel = formatShortFrDate(task.scheduledDate);
        const dueLabel = formatShortFrDate(task.dueDate || task.scheduledDate);
        const preferredRank =
          task.priority === 'URGENTE' ? 1 : task.priority === 'HAUTE' ? 2 : task.priority === 'NORMALE' ? 3 : null;
        let assignedRank: number | null = null;
        if (preferredRank !== null) {
          let candidate = preferredRank;
          while (usedPrios.has(candidate)) candidate += 1;
          usedPrios.add(candidate);
          assignedRank = candidate;
        }
        const prioVal = assignedRank !== null ? String(assignedRank) : '';
        const statusVal = isTaskClosedStatus(task.status)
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

        const alreadyExists = nextRows.some(
          (r) =>
            colProblem &&
            (r.cells[colProblem.id] || '').trim().toLowerCase() === problemText.trim().toLowerCase() &&
            (!colZone || (r.cells[colZone.id] || '').trim().toLowerCase() === zoneLabel.trim().toLowerCase())
        );
        if (alreadyExists) continue;

        let targetIdx = nextRows.findIndex((r) => !isRowContentFilled(s, r));
        if (targetIdx < 0) {
          nextRows.push(createBlankRow(s.columns, nextRows.length + 1));
          targetIdx = nextRows.length - 1;
        }
        const row = {
          ...nextRows[targetIdx],
          cells: { ...nextRows[targetIdx].cells },
          styles: { ...(nextRows[targetIdx].styles || {}) },
          done: statusVal === 'OK',
          completedAt: statusVal === 'OK' ? new Date().toISOString().slice(0, 10) : undefined,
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

    onToast?.('Ordres de travail importés dans le tableau.', 'success');
  }, [state.tasks, state.assets, state.team, activeSheet, mutateSheet, onToast]);

  // Export ALL sheets into Excel (.xlsx) with CSV/Formula Injection protection!
  const handleExportExcel = useCallback(() => {
    try {
      const wb = XLSX.utils.book_new();
      const usedNames = new Set<string>();

      for (const sheet of workbook.sheets) {
        const aoa: (string | number)[][] = [];
        aoa.push([
          sanitizeSpreadsheetFormulaCell(
            sheet.leftTag ? `${sheet.leftTag} — ${sheet.bannerTitle}` : sheet.bannerTitle
          ),
          ...Array(Math.max(0, sheet.columns.length - 2)).fill(''),
          sanitizeSpreadsheetFormulaCell(sheet.rightTag || ''),
        ]);
        aoa.push(sheet.columns.map((c) => sanitizeSpreadsheetFormulaCell(c.label)));
        for (const row of sheet.rows) {
          aoa.push(sheet.columns.map((c) => sanitizeSpreadsheetFormulaCell(row.cells[c.id] ?? '')));
        }
        if (sheet.kind === 'daily' && sheet.dailyTracker) {
          aoa.push([]);
          aoa.push(['SUIVI JOURNALIER (%)', ...DAYS_31]);
          aoa.push(['TAUX', ...DAYS_31.map((d) => sanitizeSpreadsheetFormulaCell(sheet.dailyTracker?.[d] || ''))]);
        }
        if (sheet.footerNotes) {
          aoa.push([]);
          aoa.push(['NOTES / PERMANENCES', sanitizeSpreadsheetFormulaCell(sheet.footerNotes)]);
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
      closePopover();
      onToast?.('Classeur Excel (.xlsx) exporté avec succès.', 'success');
    } catch {
      onToast?.('Erreur lors de l’export Excel.', 'warn');
    }
  }, [workbook.sheets, closePopover, onToast]);

  // Hardened Landscape Print / PDF export (strict CSS hex color & HTML escaping)
  const handlePrintBoard = useCallback(() => {
    const sheetsToPrint = visibleSheets;
    const htmlSheets = sheetsToPrint
      .map((sheet) => {
        const thead = sheet.columns
          .map((c) => {
            const safeW = Math.max(38, Math.min(560, Math.round(Number(c.width) || 100)));
            const safeColor = sanitizeCssHexColor(c.headerColor, '#0f172a');
            return `<th style="border:1.5px solid #0f172a;padding:6px 5px;background:#f1f5f9;font-size:11px;font-weight:900;text-transform:uppercase;color:${safeColor};width:${safeW}px;">${escapeHtml(c.label)}</th>`;
          })
          .join('');
        const tbody = sheet.rows
          .map((r) => {
            const safeH = Math.max(26, Math.min(320, Math.round(Number(r.height) || 28)));
            return `<tr>${sheet.columns
              .map((c) => {
                const st = r.styles?.[c.id] || {};
                const rawAlign = st.align || c.defaultAlign || 'left';
                const safeAlign = rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left';
                const safeColor = sanitizeCssHexColor(st.color, '#0f172a');
                const safeBg = sanitizeCssHexColor(st.bgColor, '#ffffff');
                return `<td style="border:1px solid #334155;padding:5px 6px;font-size:11.5px;text-align:${safeAlign};font-weight:${
                  st.bold || c.isRowIndex ? 700 : 400
                };font-style:${st.italic ? 'italic' : 'normal'};color:${safeColor};background:${safeBg};height:${safeH}px;white-space:pre-wrap;word-break:break-word;">${escapeHtml(
                  r.cells[c.id] || ''
                )}</td>`;
              })
              .join('')}</tr>`;
          })
          .join('');

        const trackerHtml =
          sheet.kind === 'daily' && sheet.dailyTracker
            ? `<table style="width:100%;border-collapse:collapse;margin-top:6px;">
                <tr>${DAYS_31.map((d) => `<th style="border:1px solid #334155;font-size:9px;padding:2px;background:#f8fafc;">${d}</th>`).join('')}</tr>
                <tr>${DAYS_31.map((d) => `<td style="border:1px solid #334155;font-size:9px;padding:3px 1px;text-align:center;font-weight:700;">${escapeHtml(sheet.dailyTracker?.[d] || '')}</td>`).join('')}</tr>
              </table>`
            : '';

        const notesHtml = sheet.footerNotes
          ? `<div style="border:1.5px solid #0f172a;border-top:none;padding:8px 10px;font-size:11px;background:#f8fafc;white-space:pre-wrap;"><strong>Notes / Permanences :</strong> ${escapeHtml(sheet.footerNotes)}</div>`
          : '';

        return `<section style="page-break-after:always;margin-bottom:18px;">
          <div style="border:2px solid #0f172a;border-bottom:none;padding:8px 12px;display:flex;align-items:center;justify-content:space-between;background:#f8fafc;">
            <span style="font-weight:900;color:#dc2626;font-size:13px;">${escapeHtml(sheet.leftTag)}</span>
            <span style="font-weight:900;font-size:16px;letter-spacing:0.06em;color:#0f172a;">${escapeHtml(sheet.bannerTitle)}</span>
            <span style="font-weight:800;color:#dc2626;font-size:13px;">${escapeHtml(sheet.rightTag)}</span>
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
    iframe.setAttribute('sandbox', 'allow-modals allow-same-origin');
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
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline';"><title>StudyCloud Maintenance — Tableaux des Travaux</title>
      <style>@page { size: landscape; margin: 10mm; } body { font-family: Arial, sans-serif; margin: 0; color: #0f172a; }</style>
      </head><body>${htmlSheets}</body></html>`);
    doc.close();
    closePopover();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 1000);
    }, 150);
  }, [visibleSheets, closePopover]);

  const handleSyncToMonthly = useCallback(
    (explicitMonthKey?: string, silent = false) => {
      const targetMk = explicitMonthKey || selectedMonthKeyRef.current;
      let syncedCount = 0;
      commitWorkbook(
        (prev) => {
          const res = syncWorkbookToMonthly(prev, targetMk);
          syncedCount = res.totalEntries;
          return res.workbook;
        },
        { recordHistory: false, immediateSave: !silent }
      );
      if (!silent) {
        onToast?.(
          `Tableau du mois (${formatMonthKeyFr(targetMk)}) synchronisé : ${syncedCount} activité(s).`,
          'success'
        );
      }
    },
    [commitWorkbook, onToast]
  );

  const handleAutoComputePercentages = useCallback(
    (sheetId: string) => {
      const targetSheet = workbookRef.current.sheets.find((s) => s.id === sheetId);
      if (!targetSheet) return;
      const result = autoComputeSheetPercentages(targetSheet);
      commitWorkbook((prev) => {
        const updatedSheets = prev.sheets.map((s) => (s.id === sheetId ? result.sheet : s));
        return syncWorkbookToMonthly(
          { ...prev, sheets: updatedSheets },
          selectedMonthKeyRef.current
        ).workbook;
      });
      onToast?.(result.summaryMessage, 'success');
    },
    [commitWorkbook, onToast]
  );

  const handleToggleDoneColumn = useCallback(
    (scope: 'active' | 'all', visible?: boolean) => {
      commitWorkbook((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) => {
          if (scope === 'active' && s.id !== activeSheet.id) return s;
          return toggleSheetDoneColumn(s, visible);
        }),
      }));
      closePopover();
    },
    [activeSheet.id, commitWorkbook, closePopover]
  );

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
        created = createDailyBoardSheet({ id, tabLabel: `Journaliers ${count}` });
      } else if (kind === 'monthly') {
        created = createMonthlyBoardSheet({
          id,
          monthKey: selectedMonthKeyRef.current,
          tabLabel: `Mois — ${formatMonthKeyFr(selectedMonthKeyRef.current)}`,
        });
      } else {
        const count = workbook.sheets.filter((s) => s.kind === 'weekly').length + 1;
        created = createWeeklyBoardSheet({ id, tabLabel: `Hebdo / Projets ${count}` });
      }
      commitWorkbook((prev) => ({
        ...prev,
        activeSheetId: id,
        sheets: [...prev.sheets, created],
      }));
      setActiveTarget(null);
      setSideBySideMode(false);
      setViewMode('boards');
      closePopover();
      onToast?.(`Tableau « ${created.tabLabel} » créé.`, 'success');
    },
    [activeSheet, workbook.sheets, commitWorkbook, closePopover, onToast]
  );

  const handleAutoFixAnomalies = useCallback(() => {
    let fixed = 0;
    commitWorkbook(
      (prev) => {
        const res = autoFixWorkBoardAnomalies(prev, selectedMonthKeyRef.current);
        fixed = res.fixedCount;
        return res.workbook;
      },
      { recordHistory: true, immediateSave: true }
    );
    if (fixed > 0) {
      onToast?.(`${fixed} correction(s) appliquée(s) sur les tableaux.`, 'success');
    } else {
      onToast?.('Aucune anomalie à corriger dans les tableaux.', 'info');
    }
  }, [commitWorkbook, onToast]);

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
          activeSheetId: prev.activeSheetId === sheetId ? remaining[0].id : prev.activeSheetId,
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
        ? createDailyBoardSheet({ id: activeSheet.id, tabLabel: activeSheet.tabLabel, withSampleData: true })
        : createWeeklyBoardSheet({ id: activeSheet.id, tabLabel: activeSheet.tabLabel, withSampleData: true });
    mutateSheet(activeSheet.id, () => sampleSheet);
    closePopover();
    onToast?.('Exemple d’atelier chargé dans le tableau.', 'success');
  }, [activeSheet, mutateSheet, closePopover, onToast]);

  const handleClearActiveRows = useCallback(() => {
    mutateSheet(activeSheet.id, (s) => ({
      ...s,
      rows: Array.from({ length: Math.max(10, s.rows.length) }, (_, idx) => createBlankRow(s.columns, idx + 1)),
      updatedAt: new Date().toISOString(),
    }));
    closePopover();
    onToast?.('Toutes les lignes du tableau ont été vidées (Ctrl+Z pour annuler).', 'info');
  }, [activeSheet.id, mutateSheet, closePopover, onToast]);

  const handleResetOriginalColumns = useCallback(() => {
    mutateSheet(activeSheet.id, (s) => {
      const origCols =
        s.kind === 'daily'
          ? createDailyColumns()
          : s.kind === 'monthly'
          ? createMonthlyColumns()
          : createWeeklyColumns();
      const nextRows = s.rows.map((r, idx) => {
        const cells: Record<string, string> = {};
        for (const c of origCols) {
          cells[c.id] = c.isRowIndex ? String(idx + 1) : r.cells[c.id] ?? '';
        }
        return { ...r, cells, height: undefined };
      });
      return { ...s, columns: origCols, rows: nextRows, updatedAt: new Date().toISOString() };
    });
    closePopover();
    onToast?.('Colonnes et dimensions d’origine restaurées.', 'info');
  }, [activeSheet.id, mutateSheet, closePopover, onToast]);

  const machineSuggestions = useMemo(
    () => Array.from(new Set((state.assets || []).map((a) => a.name).filter(Boolean))),
    [state.assets]
  );
  const teamSuggestions = useMemo(
    () => Array.from(new Set((state.team || []).map((t) => t.name).filter(Boolean))),
    [state.team]
  );
  const locationSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const site of state.sites || []) {
      if (site.name) set.add(site.name.trim());
      if (site.zone) set.add(site.zone.trim());
    }
    for (const s of workbook.sheets) {
      const locCol = s.columns.find((c) => isLocationColumn(c));
      for (const r of s.rows) {
        const v = (locCol ? r.cells[locCol.id] : '') || r.location || '';
        if (v.trim()) set.add(v.trim());
      }
    }
    return Array.from(set).slice(0, 40);
  }, [state.sites, workbook.sheets]);

  const activeHasPriceCol = useMemo(() => hasPriceColumn(activeSheet), [activeSheet]);
  const activeHasLocationCol = useMemo(() => hasLocationColumn(activeSheet), [activeSheet]);
  const activeOptionalColsCount = (activeHasPriceCol ? 1 : 0) + (activeHasLocationCol ? 1 : 0);
  const activeTotalPriceFcfa = useMemo(() => {
    const costCol = activeSheet.columns.find((c) => isCostColumn(c));
    if (!costCol) return 0;
    return activeSheet.rows.reduce((sum, r) => {
      const val = parseCostCellValue(r.cells[costCol.id]);
      return sum + (val > 0 ? val : 0);
    }, 0);
  }, [activeSheet]);

  const activeMetrics = useMemo(() => countSheetMetrics(activeSheet), [activeSheet]);
  const activeTrackerStats = useMemo(
    () =>
      activeSheet.kind === 'daily' || activeSheet.kind === 'monthly'
        ? computeDailyTrackerAverage(activeSheet.dailyTracker)
        : { average: null, filledDays: 0 },
    [activeSheet]
  );

  const availablePrioritySuggestions = useMemo(() => {
    const used = getUsedPrioritiesInSheet(activeSheet);
    const out: string[] = [];
    for (let n = 1; n <= 20 && out.length < 10; n += 1) {
      if (!used.has(n)) out.push(String(n));
    }
    return out;
  }, [activeSheet]);

  const getFilteredRows = useCallback(
    (sheet: WorkBoardSheet) => {
      const q = searchQuery.trim().toLowerCase();
      const sCol = sheet.columns.find((c) => isStatusColumn(c));
      const pCol = sheet.columns.find((c) => isPriorityColumn(c));
      const indexIds = new Set(sheet.columns.filter((c) => c.isRowIndex).map((c) => c.id));

      return sheet.rows.filter((row) => {
        if (q) {
          const matchesQuery = Object.entries(row.cells).some(
            ([cid, val]) => !indexIds.has(cid) && String(val || '').toLowerCase().includes(q)
          );
          if (!matchesQuery) return false;
        }
        if (statusFilter === 'ALL') return true;
        if (!isRowContentFilled(sheet, row)) return false;

        const sVal = sCol ? String(row.cells[sCol.id] || '').trim().toUpperCase() : '';
        const pVal = pCol ? String(row.cells[pCol.id] || '').trim().toUpperCase() : '';
        const isDone =
          Boolean(row.done) ||
          sVal === 'OK' ||
          sVal === 'FAIT' ||
          sVal === 'CLOS' ||
          sVal === 'TERMINE' ||
          sVal === 'TERMINÉ' ||
          sVal === 'SATISFAIT';

        if (statusFilter === 'DONE') return isDone;
        if (statusFilter === 'OPEN') return !isDone;
        if (statusFilter === 'P1') return parsePriorityRank(pVal) === 1 || pVal === 'URGENT';
        return true;
      });
    },
    [searchQuery, statusFilter]
  );

  const focusCellInput = useCallback((sheetId: string, rowId: string, colId: string) => {
    const rawKey = `${sheetId}::${rowId}::${colId}`;
    const escapedKey = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(rawKey) : rawKey.replace(/"/g, '\\"');
    const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-wb-cell="${escapedKey}"]`
    );
    if (el) {
      el.focus();
      if ('select' in el) el.select();
    }
  }, []);

  const handleCellKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
      sheet: WorkBoardSheet,
      visibleRows: WorkBoardSheet['rows'],
      rIdx: number,
      cIdx: number
    ) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const nextRow = visibleRows[rIdx + 1];
        if (nextRow) {
          const colId = sheet.columns[cIdx].id;
          setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: nextRow.id, colId });
          focusCellInput(sheet.id, nextRow.id, colId);
        } else {
          handleAddRow(sheet.id, 'end');
        }
      } else if (e.key === 'ArrowDown' && e.currentTarget.tagName === 'INPUT') {
        const nextRow = visibleRows[rIdx + 1];
        if (nextRow) {
          e.preventDefault();
          const colId = sheet.columns[cIdx].id;
          setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: nextRow.id, colId });
          focusCellInput(sheet.id, nextRow.id, colId);
        }
      } else if (e.key === 'ArrowUp' && e.currentTarget.tagName === 'INPUT') {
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

  // Poignée verticale de redimensionnement colonne (Header + chaque cellule — modèle Menu Moyennes)
  const renderColResizeHandle = (sheet: WorkBoardSheet, col: WorkBoardColumn, showThumb: boolean) => {
    const active = isColResizeActive(sheet.id, col.id);
    const inverseScale = Math.min(2, Math.max(1, 100 / Math.max(40, zoomPercent)));
    return (
      <div
        data-wb-resize-handle="true"
        data-resize-type="col"
        data-resize-sheet={sheet.id}
        data-resize-col={col.id}
        onMouseDown={(e) => handleStartColResizeMouse(e, sheet.id, col)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          mutateSheet(sheet.id, (s) => autoFitColumnWidthInSheet(s, col.id));
          onToast?.(`Largeur de « ${col.label} » ajustée au contenu.`, 'info');
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (Date.now() - lastTouchHandleTsRef.current < 700 || justFinishedDragRef.current) return;
        }}
        className={`absolute top-0 h-full cursor-col-resize z-30 select-none flex items-center justify-center transition-colors ${
          active
            ? '-right-3 w-6 sm:-right-1.5 sm:w-3 touch-none'
            : '-right-1.5 w-3 hover:bg-blue-500/25'
        } ${openPopover ? 'pointer-events-none' : 'pointer-events-auto'}`}
        title="Glisser pour élargir/réduire la colonne · Double-clic pour ajustement automatique"
      >
        {active && (
          <>
            <div className="w-[2.5px] h-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.85)] pointer-events-none" />
            {showThumb && (
              <div
                style={{ transform: `translateY(-50%) scale(${inverseScale})` }}
                className="sm:hidden absolute top-1/2 w-3.5 h-7 rounded-full bg-blue-600 border-2 border-white shadow-lg pointer-events-none"
              />
            )}
          </>
        )}
      </div>
    );
  };

  // Poignée horizontale de redimensionnement ligne (bord inférieur de chaque ligne — modèle Menu Moyennes)
  const renderRowResizeHandle = (sheet: WorkBoardSheet, row: WorkBoardRow) => {
    const active = isRowResizeActive(sheet.id, row.id);
    const inverseScale = Math.min(2, Math.max(1, 100 / Math.max(40, zoomPercent)));
    return (
      <div
        data-wb-resize-handle="true"
        data-resize-type="row"
        data-resize-sheet={sheet.id}
        data-resize-row={row.id}
        onMouseDown={(e) => handleStartRowResizeMouse(e, sheet.id, row)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          mutateSheet(sheet.id, (s) => resizeRowInSheet(s, row.id, DEFAULT_ROW_HEIGHT));
          onToast?.('Hauteur de la ligne réinitialisée.', 'info');
        }}
        className={`absolute left-0 w-full cursor-row-resize z-20 select-none flex items-center justify-center transition-colors ${
          active
            ? '-bottom-3 h-6 sm:-bottom-1.5 sm:h-3 touch-none'
            : '-bottom-1.5 h-3 hover:bg-blue-500/25'
        } ${openPopover ? 'pointer-events-none' : 'pointer-events-auto'}`}
        title="Glisser pour allonger/réduire la hauteur de la ligne · Double-clic pour hauteur standard"
      >
        {active && (
          <>
            <div className="h-[2.5px] w-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.85)] pointer-events-none" />
            <div
              style={{ transform: `translateX(-50%) scale(${inverseScale})` }}
              className="sm:hidden absolute left-1/2 h-3.5 w-8 rounded-full bg-blue-600 border-2 border-white shadow-lg pointer-events-none"
            />
          </>
        )}
      </div>
    );
  };

  // Render a single maintenance board frame (100% Light + True Dark Mode!)
  const renderBoardFrame = (sheet: WorkBoardSheet) => {
    const displayedRows = getFilteredRows(sheet);
    const showDoneCol = sheet.showDoneColumn !== false;
    const totalBoardWidth = sheet.columns.reduce((sum, c) => sum + c.width, 0) + 48;
    const trackerStats =
      sheet.kind === 'daily' || sheet.kind === 'monthly'
        ? computeDailyTrackerAverage(sheet.dailyTracker)
        : null;
    const sheetMetrics = countSheetMetrics(sheet);
    const dateCol = sheet.columns.find((c) => c.key === 'date');
    const deadlineCol = sheet.columns.find((c) => c.key === 'deadline');
    const sCol = sheet.columns.find((c) => isStatusColumn(c));
    const nextFreePrio = getNextAvailablePriority(sheet);
    const isThisSheetActive = activeSheet.id === sheet.id;

    return (
      <div
        key={sheet.id}
        onMouseDown={() => {
          if (workbook.activeSheetId !== sheet.id) {
            setWorkbook((prev) => ({ ...prev, activeSheetId: sheet.id }));
          }
        }}
        className={`relative shrink-0 border-2 rounded-sm bg-white dark:bg-[#1B2632] transition-shadow ${
          isThisSheetActive && sideBySideMode
            ? 'border-[#2457D6] dark:border-blue-500 shadow-lg'
            : 'border-slate-800 dark:border-[#354857] shadow-md dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)]'
        }`}
        style={{ width: `${totalBoardWidth}px` }}
      >
        {/* TOP INDUSTRIAL BANNER */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b-2 border-slate-800 dark:border-[#354857] bg-slate-50 dark:bg-[#141E27]">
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
                className="mp-wb-cell w-full bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800/70 focus:border-red-500 rounded px-2 py-0.5 text-xs sm:text-sm font-black tracking-wider text-red-700 dark:text-red-300 uppercase outline-none transition"
              />
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-[#6C8090] select-none">
                MAINTENANCE
              </span>
            )}
          </div>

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
            className="mp-wb-cell flex-1 min-w-0 text-center bg-transparent hover:bg-slate-200/40 dark:hover:bg-[#1F2C39] focus:bg-white dark:focus:bg-[#1B2632] border border-transparent focus:border-[#2457D6] rounded px-2 py-0.5 text-base sm:text-xl font-black tracking-[0.06em] text-slate-900 dark:text-[#E7EDF2] uppercase outline-none transition"
          />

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
              className="mp-wb-cell w-full text-right bg-transparent hover:bg-slate-200/40 dark:hover:bg-[#1F2C39] focus:bg-white dark:focus:bg-[#1B2632] border border-slate-300 dark:border-[#354857] focus:border-red-500 rounded px-2 py-0.5 text-xs sm:text-sm font-black tracking-wider text-red-600 dark:text-red-400 font-mono uppercase outline-none transition"
            />
          </div>
        </div>

        {/* COLUMN HEADERS ROW */}
        <div className="flex items-stretch border-b-2 border-slate-800 dark:border-[#354857] bg-slate-100 dark:bg-[#18222D] select-none">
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

            const resolvedHeaderColor =
              col.headerColor === '#dc2626'
                ? isDark
                  ? '#f87171'
                  : '#dc2626'
                : col.headerColor
                ? isDark && col.headerColor === '#0f172a'
                  ? '#E7EDF2'
                  : col.headerColor
                : isDark
                ? '#E7EDF2'
                : '#0f172a';

            return (
              <React.Fragment key={col.id}>
                <div
                  style={{
                    width: `${col.width}px`,
                    minWidth: `${col.width}px`,
                    maxWidth: `${col.width}px`,
                    backgroundColor: col.headerBg || undefined,
                  }}
                  onClick={() => setActiveTarget({ kind: 'header', sheetId: sheet.id, colId: col.id })}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (col.isRowIndex) return;
                    setRenamingColKey(renameKey);
                    setRenamingColValue(col.label);
                  }}
                  title={
                    col.isRowIndex
                      ? 'Numéro de ligne automatique'
                      : `Colonne ${getExcelColumnLetter(cIdx)} (${col.label}) — Double-clic pour renommer · Glisser le bord droit pour agrandir/réduire`
                  }
                  className={`relative min-h-10 border-r border-slate-300 dark:border-[#293746] flex items-center justify-center px-1.5 py-1.5 text-center cursor-pointer transition-colors ${
                    isHeaderSelected
                      ? 'bg-blue-100 dark:bg-blue-500/25 ring-2 ring-inset ring-blue-500 z-10'
                      : isColOfActiveCell
                      ? 'bg-sky-50 dark:bg-blue-500/10'
                      : 'hover:bg-slate-200/70 dark:hover:bg-[#223140]'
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
                      className="mp-wb-cell w-full bg-white dark:bg-[#141E27] border border-blue-500 rounded px-1 py-0.5 text-xs font-black uppercase text-center text-slate-900 dark:text-[#E7EDF2] outline-none"
                    />
                  ) : (
                    <span
                      style={{ color: resolvedHeaderColor }}
                      className="font-black text-xs sm:text-[12.5px] tracking-wider uppercase truncate"
                    >
                      {col.label}
                    </span>
                  )}

                  {renderColResizeHandle(sheet, col, true)}
                </div>
              </React.Fragment>
            );
          })}

          {/* Quick [+] Add Column Button */}
          <div className="w-[48px] min-w-[48px] flex items-center justify-center bg-slate-100 dark:bg-[#18222D]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setWorkbook((prev) => ({ ...prev, activeSheetId: sheet.id }));
                togglePopover('addCol', e.currentTarget);
              }}
              className="w-7 h-7 rounded-md border border-dashed border-slate-400 dark:border-[#354857] hover:border-[#2457D6] hover:bg-[#2457D6] hover:text-white text-slate-600 dark:text-[#9AAAB6] flex items-center justify-center transition cursor-pointer"
              title="Ajouter une nouvelle colonne"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* DATA ROWS */}
        <div className="divide-y divide-slate-300 dark:divide-[#293746]">
          {displayedRows.length === 0 ? (
            <div className="py-8 text-center text-xs font-semibold text-slate-500 dark:text-[#9AAAB6] bg-slate-50 dark:bg-[#141E27]">
              Aucune ligne ne correspond à votre recherche ou filtre.
            </div>
          ) : (
            displayedRows.map((row, rIdx) => {
              const isRowActive =
                activeTarget?.kind === 'cell' &&
                activeTarget.sheetId === sheet.id &&
                activeTarget.rowId === row.id;
              const rowHeight = Math.max(30, Math.min(320, row.height || DEFAULT_ROW_HEIGHT));
              const useMultiline = rowHeight > 44;

              const rowHasContent = isRowContentFilled(sheet, row);
              const rowSVal = sCol ? String(row.cells[sCol.id] || '').trim().toUpperCase() : '';
              const isRowDone =
                rowHasContent &&
                Boolean(
                  row.done ||
                    rowSVal === 'OK' ||
                    rowSVal === 'FAIT' ||
                    rowSVal === 'CLOS' ||
                    rowSVal === 'TERMINE' ||
                    rowSVal === 'TERMINÉ' ||
                    rowSVal === 'SATISFAIT'
                );
              const rowDateVal = dateCol ? String(row.cells[dateCol.id] || '').trim() : '';
              const rowDeadlineVal = deadlineCol ? String(row.cells[deadlineCol.id] || '').trim() : '';
              const deadlineEval = rowDeadlineVal
                ? evaluateDeadlineRaw({
                    dateStr: rowDateVal,
                    deadlineStr: rowDeadlineVal,
                    done: isRowDone,
                    completedAt: row.completedAt,
                    referenceMonthKey: sheet.monthKey || selectedMonthKey,
                  })
                : null;

              return (
                <div
                  key={row.id}
                  style={{ height: `${rowHeight}px` }}
                  className={`group relative flex items-stretch transition-colors ${
                    isRowActive
                      ? 'bg-blue-50/40 dark:bg-blue-500/10'
                      : isRowDone
                      ? 'bg-emerald-50/35 dark:bg-emerald-950/15 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/25'
                      : 'bg-white dark:bg-[#1B2632] hover:bg-slate-50/80 dark:hover:bg-[#1F2C39]'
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
                    const isCellMultiline = useMultiline || cellValue.includes('\n');
                    const isColStatus = isStatusColumn(col);
                    const isColPrio = isPriorityColumn(col);
                    const isColMachineState = isMachineStateColumn(col);
                    const isColPostponed = isPostponedColumn(col);
                    const isColCost = isCostColumn(col);
                    const isColLocation = isLocationColumn(col);

                    const listId =
                      col.key === 'zone'
                        ? 'wb-list-machines'
                        : col.key === 'team'
                        ? 'wb-list-team'
                        : isColLocation
                        ? 'wb-list-locations'
                        : isColStatus
                        ? 'wb-list-status'
                        : isColPrio
                        ? 'wb-list-priority'
                        : isColMachineState
                        ? 'wb-list-e'
                        : undefined;

                    const upperVal = cellValue.trim().toUpperCase();
                    let semanticBg = cellStyle.bgColor;
                    let semanticColor = cellStyle.color;
                    let semanticBold = cellStyle.bold;

                    // Semantic default colors adapted cleanly to BOTH Light & Dark modes
                    if (!semanticBg && !semanticColor) {
                      if (
                        isColStatus &&
                        rowHasContent &&
                        (upperVal === 'OK' || upperVal === 'FAIT' || upperVal === 'SATISFAIT' || isRowDone)
                      ) {
                        semanticBg = isDark ? '#14532d' : '#dcfce7';
                        semanticColor = isDark ? '#86efac' : '#15803d';
                        semanticBold = true;
                      } else if (isColStatus && (upperVal === 'BLOQ' || upperVal === 'ATT')) {
                        semanticBg = isDark ? '#78350f' : '#fef3c7';
                        semanticColor = isDark ? '#fde68a' : '#b45309';
                        semanticBold = true;
                      } else if (isColPrio && parsePriorityRank(upperVal) === 1) {
                        semanticColor = isDark ? '#f87171' : '#dc2626';
                        semanticBold = true;
                      } else if (
                        isColMachineState &&
                        (upperVal === 'A' || upperVal === 'ARRET' || upperVal === 'ARRÊT' || upperVal === 'PANNE')
                      ) {
                        semanticColor = isDark ? '#f87171' : '#dc2626';
                        semanticBold = true;
                      } else if (
                        isColMachineState &&
                        (upperVal === 'M' || upperVal === 'MARCHE')
                      ) {
                        semanticColor = isDark ? '#4ade80' : '#15803d';
                        semanticBold = true;
                      }
                    }

                    // Ensure readable text color in Dark Mode when user didn't pick a custom fill or picked a dark/light fill
                    let resolvedTextColor = semanticColor;
                    if (!resolvedTextColor) {
                      if (semanticBg) {
                        resolvedTextColor = isLightFillHex(semanticBg) ? '#0f172a' : '#f8fafc';
                      } else {
                        resolvedTextColor = isDark ? '#E7EDF2' : '#0f172a';
                      }
                    } else if (isDark && !semanticBg && resolvedTextColor === '#0f172a') {
                      resolvedTextColor = '#E7EDF2';
                    } else if (!isDark && !semanticBg && resolvedTextColor === '#ffffff') {
                      resolvedTextColor = '#0f172a';
                    }

                    const textDecorationParts: string[] = [];
                    if (cellStyle.underline) textDecorationParts.push('underline');
                    if (cellStyle.strike) textDecorationParts.push('line-through');

                    const sharedStyle: React.CSSProperties = {
                      textAlign: align,
                      fontWeight: semanticBold ? 700 : 500,
                      fontStyle: cellStyle.italic ? 'italic' : 'normal',
                      textDecoration: textDecorationParts.length > 0 ? textDecorationParts.join(' ') : 'none',
                      color: resolvedTextColor,
                      fontSize: `${cellStyle.fontSize || 12.5}px`,
                      fontFamily: cellStyle.fontFamily || 'Inter, sans-serif',
                    };

                    const showDeadlineTag =
                      col.key === 'deadline' &&
                      deadlineEval &&
                      (deadlineEval.verdict === 'LATE_DONE' ||
                        deadlineEval.verdict === 'OVERDUE' ||
                        deadlineEval.verdict === 'ON_TIME');

                    return (
                      <React.Fragment key={col.id}>
                        <div
                          style={{
                            width: `${col.width}px`,
                            minWidth: `${col.width}px`,
                            maxWidth: `${col.width}px`,
                            backgroundColor: semanticBg || undefined,
                          }}
                          onClick={() =>
                            setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: row.id, colId: col.id })
                          }
                          title={
                            showDeadlineTag && deadlineEval
                              ? `${deadlineEval.label}${
                                  deadlineEval.plannedIntervalDays !== null
                                    ? ` · Prévu : ${deadlineEval.plannedIntervalDays} j`
                                    : ''
                                }${
                                  deadlineEval.actualIntervalDays !== null
                                    ? ` · Réel : ${deadlineEval.actualIntervalDays} j`
                                    : ''
                                }`
                              : isColPrio
                              ? `Priorité unique (1, 2, 3…) — Prochain numéro libre : ${nextFreePrio}`
                              : isColPostponed
                              ? 'Indiquer la nouvelle date ou mention si la tâche est rapportée'
                              : isColCost
                              ? 'Prix / coût de la tâche en FCFA (pris en compte dans l’analyse et par l’IA)'
                              : isColLocation
                              ? 'Lieu, quartier ou zone où effectuer cette intervention (ex : Abidjan, Yopougon, Zone industrielle)'
                              : isColStatus && !rowHasContent
                              ? 'Écrivez d’abord une tâche sur cette ligne avant de cocher OK'
                              : undefined
                          }
                          className={`relative border-r border-slate-300 dark:border-[#293746] flex items-center ${
                            isCellActive ? 'ring-2 ring-inset ring-blue-500 z-10' : ''
                          } ${col.isRowIndex ? 'bg-slate-50 dark:bg-[#141E27]' : ''}`}
                        >
                          {col.isRowIndex ? (
                            <span className="w-full text-center font-mono tabular-nums text-xs font-black text-slate-600 dark:text-[#9AAAB6] select-none">
                              {cellValue || rIdx + 1}
                            </span>
                          ) : isColStatus && showDoneCol ? (
                            <div className="w-full h-full flex items-center justify-center gap-1.5 px-1.5">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={isRowDone}
                                aria-disabled={!rowHasContent}
                                aria-label={
                                  !rowHasContent
                                    ? 'Ligne vide — écrivez une tâche avant de cocher OK'
                                    : isRowDone
                                    ? 'Tâche satisfaite (OK)'
                                    : 'Cocher OK lorsque la tâche est faite'
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!rowHasContent) {
                                    onToast?.(
                                      'Écrivez d’abord une tâche sur cette ligne avant de cocher OK.',
                                      'warn'
                                    );
                                    return;
                                  }
                                  mutateSheet(sheet.id, (s) => toggleRowDoneInSheet(s, row.id));
                                }}
                                title={
                                  !rowHasContent
                                    ? 'Écrivez d’abord une tâche sur cette ligne avant de cocher OK'
                                    : isRowDone
                                    ? `Satisfait (OK)${row.completedAt ? ` le ${row.completedAt}` : ''} — Cliquer pour décocher`
                                    : 'Cocher lorsque la tâche est satisfaite (OK)'
                                }
                                className={`w-4.5 h-4.5 shrink-0 rounded-xs border-2 flex items-center justify-center transition ${
                                  !rowHasContent
                                    ? 'bg-slate-100 dark:bg-[#141E27] border-slate-300 dark:border-[#304254] opacity-45 cursor-not-allowed'
                                    : isRowDone
                                    ? 'bg-emerald-600 border-emerald-600 text-white cursor-pointer'
                                    : 'bg-white dark:bg-[#1B2632] border-slate-400 dark:border-[#52687C] hover:border-emerald-500 cursor-pointer'
                                }`}
                              >
                                {isRowDone && <Check className="w-3 h-3 stroke-[3]" />}
                              </button>
                              <input
                                type="text"
                                list={listId}
                                data-wb-cell={`${sheet.id}::${row.id}::${col.id}`}
                                value={cellValue}
                                placeholder={rowHasContent ? 'OK' : ''}
                                onFocus={() =>
                                  setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: row.id, colId: col.id })
                                }
                                onChange={(e) =>
                                  handleCellValueEdit(sheet.id, row.id, col.id, e.target.value)
                                }
                                onKeyDown={(e) => handleCellKeyDown(e, sheet, displayedRows, rIdx, cIdx)}
                                style={{ ...sharedStyle, textAlign: 'left' }}
                                className="mp-wb-cell min-w-0 flex-1 h-full px-1 py-1 bg-transparent outline-none uppercase"
                              />
                            </div>
                          ) : isCellMultiline ? (
                            <textarea
                              data-wb-cell={`${sheet.id}::${row.id}::${col.id}`}
                              value={cellValue}
                              onFocus={() =>
                                setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: row.id, colId: col.id })
                              }
                              onChange={(e) =>
                                handleCellValueEdit(sheet.id, row.id, col.id, e.target.value)
                              }
                              onKeyDown={(e) => handleCellKeyDown(e, sheet, displayedRows, rIdx, cIdx)}
                              style={sharedStyle}
                              className="mp-wb-cell w-full h-full px-2 py-1.5 bg-transparent outline-none resize-none leading-snug overflow-y-auto"
                            />
                          ) : (
                            <input
                              type="text"
                              list={listId}
                              data-wb-cell={`${sheet.id}::${row.id}::${col.id}`}
                              value={cellValue}
                              placeholder={
                                isColPrio && rowHasContent && !cellValue
                                  ? String(nextFreePrio)
                                  : isColCost && rowHasContent && !cellValue
                                  ? 'Prix FCFA'
                                  : isColLocation && rowHasContent && !cellValue
                                  ? 'Ex: Yopougon, Zone ind...'
                                  : undefined
                              }
                              onFocus={() =>
                                setActiveTarget({ kind: 'cell', sheetId: sheet.id, rowId: row.id, colId: col.id })
                              }
                              onChange={(e) =>
                                handleCellValueEdit(sheet.id, row.id, col.id, e.target.value)
                              }
                              onKeyDown={(e) => handleCellKeyDown(e, sheet, displayedRows, rIdx, cIdx)}
                              style={sharedStyle}
                              className={`mp-wb-cell w-full h-full px-2 py-1 bg-transparent outline-none ${
                                col.key === 'date' || col.key === 'deadline' || isColPrio || isColPostponed
                                  ? 'tabular-nums'
                                  : ''
                              }`}
                            />
                          )}

                          {showDeadlineTag && deadlineEval && (
                            <span
                              className={`pointer-events-none absolute right-1 top-0.5 text-[9px] font-bold px-1 rounded tabular-nums ${
                                deadlineEval.verdict === 'ON_TIME'
                                  ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-100/90 dark:bg-emerald-950/80'
                                  : deadlineEval.verdict === 'LATE_DONE'
                                  ? 'text-amber-700 dark:text-amber-300 bg-amber-100/90 dark:bg-amber-950/80'
                                  : 'text-red-700 dark:text-red-300 bg-red-100/90 dark:bg-red-950/80'
                              }`}
                            >
                              {deadlineEval.verdict === 'ON_TIME'
                                ? '✓'
                                : `+${deadlineEval.delayDays}j`}
                            </span>
                          )}

                          {/* Poignée verticale de redimensionnement directement sur la bordure de chaque case ! */}
                          {renderColResizeHandle(sheet, col, false)}
                        </div>
                      </React.Fragment>
                    );
                  })}

                  {/* Quick Row Controls */}
                  <div className="w-[48px] min-w-[48px] flex items-center justify-center gap-0.5 px-1 bg-slate-50 dark:bg-[#18222D]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddRow(sheet.id, 'below', row.id);
                      }}
                      className="w-5 h-5 rounded hover:bg-blue-100 dark:hover:bg-blue-500/20 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center transition cursor-pointer opacity-70 group-hover:opacity-100"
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
                      className="w-5 h-5 rounded hover:bg-red-100 dark:hover:bg-red-500/20 text-slate-400 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center transition cursor-pointer opacity-70 group-hover:opacity-100"
                      title="Supprimer cette ligne"
                    >
                      <X className="w-3 h-3 stroke-[2.5]" />
                    </button>
                  </div>

                  {/* Poignée horizontale pour allonger / réduire la hauteur de cette ligne */}
                  {renderRowResizeHandle(sheet, row)}
                </div>
              );
            })
          )}
        </div>

        {/* INLINE [+ AJOUTER UNE LIGNE] BAR */}
        <div className="flex items-center justify-between px-3 py-1.5 border-t border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#18222D]">
          <button
            type="button"
            onClick={() => handleAddRow(sheet.id, 'end')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold text-[#2457D6] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/15 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Ajouter une ligne</span>
          </button>
          <span className="text-[11px] font-medium text-slate-500 dark:text-[#9AAAB6] tabular-nums">
            {sheet.rows.length} lignes · {sheet.columns.length} colonnes · Glissez les bordures pour redimensionner
          </span>
        </div>

        {/* DAILY / MONTHLY 31-DAY PERFORMANCE TRACKER (01..31) + BOUTON RÉFLÉCHIR & CALCULER % */}
        {(sheet.kind === 'daily' || sheet.kind === 'monthly') && (
          <div className="border-t-2 border-slate-800 dark:border-[#354857] bg-slate-50 dark:bg-[#141E27] px-2.5 py-2">
            <div className="flex flex-wrap items-center justify-between mb-1.5 gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-700 dark:text-[#C6D4DF]">
                  Suivi journalier du mois (01 → 31) — Taux de réalisation (%)
                </span>
                <span className="text-[10.5px] font-semibold text-slate-500 dark:text-[#9AAAB6] tabular-nums">
                  ({sheetMetrics.doneRows}/{sheetMetrics.filledRows} faites · {sheetMetrics.percentDone}%)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAutoComputePercentages(sheet.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition cursor-pointer"
                  title="Analyser les tâches cochées et remplir automatiquement les pourcentages du tableau"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Réfléchir &amp; calculer %</span>
                </button>
                {sheet.kind === 'monthly' && (
                  <button
                    type="button"
                    onClick={() => handleSyncToMonthly(sheet.monthKey || selectedMonthKey)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-[11px] font-semibold transition cursor-pointer"
                    title="Consolider automatiquement les travaux journaliers et hebdo dans ce mois"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Actualiser le mois</span>
                  </button>
                )}
                {trackerStats && trackerStats.average !== null && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 dark:bg-[#223242] text-white text-[10.5px] font-black font-mono tabular-nums">
                    Moy. mois : {trackerStats.average}% ({trackerStats.filledDays} j)
                  </span>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <div className="grid grid-cols-[repeat(31,minmax(32px,1fr))] border border-slate-700 dark:border-[#354857] bg-white dark:bg-[#141E27]">
                {DAYS_31.map((day) => (
                  <div
                    key={`d-hdr-${day}`}
                    className="border-r last:border-r-0 border-b border-slate-300 dark:border-[#293746] bg-slate-100 dark:bg-[#18222D] text-center text-[10px] font-mono font-black text-slate-800 dark:text-[#C6D4DF] py-0.5 select-none"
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
                      onFocus={() => setActiveTarget({ kind: 'tracker', sheetId: sheet.id, dayKey: day })}
                      onChange={(e) =>
                        mutateSheet(sheet.id, (s) => ({
                          ...s,
                          dailyTracker: { ...(s.dailyTracker || {}), [day]: e.target.value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      placeholder="—"
                      aria-label={`Taux jour ${day}`}
                      className={`mp-wb-cell w-full h-7 border-r last:border-r-0 border-slate-300 dark:border-[#293746] text-center text-[10px] font-mono tabular-nums outline-none px-0.5 ${getTrackerPercentClasses(
                        val,
                        isDark
                      )} ${isFocused ? 'ring-2 ring-inset ring-blue-500 z-10' : ''}`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* WEEKLY PERCENTAGE BAR (S1..S5) + NOTES & PERMANENCES */}
        {sheet.kind === 'weekly' && (
          <div className="border-t-2 border-slate-800 dark:border-[#354857] bg-slate-50 dark:bg-[#141E27] px-3 py-2 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-700 dark:text-[#C6D4DF]">
                  Avancement hebdomadaire (S1 → S5)
                </span>
                <span className="text-[10.5px] font-semibold text-slate-500 dark:text-[#9AAAB6] tabular-nums">
                  {sheetMetrics.doneRows}/{sheetMetrics.filledRows} faites · {sheetMetrics.percentDone}%
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleAutoComputePercentages(sheet.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition cursor-pointer"
                title="Analyser les tâches cochées et remplir automatiquement les pourcentages S1..S5"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Réfléchir &amp; calculer %</span>
              </button>
            </div>
            <div className="grid grid-cols-5 border border-slate-700 dark:border-[#354857] bg-white dark:bg-[#141E27]">
              {WEEKS_5.map((wk) => {
                const val = sheet.weeklyTracker?.[wk] ?? '';
                return (
                  <div
                    key={`wk-${wk}`}
                    className="border-r last:border-r-0 border-slate-300 dark:border-[#293746] flex flex-col"
                  >
                    <div className="border-b border-slate-300 dark:border-[#293746] bg-slate-100 dark:bg-[#18222D] text-center text-[10px] font-mono font-black text-slate-800 dark:text-[#C6D4DF] py-0.5 select-none">
                      {wk}
                    </div>
                    <input
                      type="text"
                      value={val}
                      onChange={(e) =>
                        mutateSheet(sheet.id, (s) => ({
                          ...s,
                          weeklyTracker: { ...(s.weeklyTracker || {}), [wk]: e.target.value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      placeholder="—"
                      aria-label={`Avancement ${wk}`}
                      className={`mp-wb-cell w-full h-7 text-center text-[11px] font-mono tabular-nums outline-none px-1 ${getTrackerPercentClasses(
                        val,
                        isDark
                      )}`}
                    />
                  </div>
                );
              })}
            </div>

            <div className="pt-1 border-t border-slate-200 dark:border-[#293746]">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10.5px] font-black uppercase tracking-wider text-red-700 dark:text-red-400">
                  Dépannages / Permanences &amp; Consignes d’atelier
                </span>
                <span className="text-[10px] font-medium text-slate-500 dark:text-[#7E94A6]">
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
                placeholder="Ex: Dépannage Balayeuse — Équipe A · Permanence Samedi..."
                className="mp-wb-cell w-full rounded border border-slate-300 dark:border-[#293746] focus:border-[#2457D6] bg-white dark:bg-[#1B2632] px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-[#E7EDF2] outline-none resize-y"
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  const maxColsVisible = useMemo(() => {
    const sumCols = visibleSheets.reduce((acc, s) => acc + s.columns.length + 2, 0);
    return Math.max(20, sumCols + 5);
  }, [visibleSheets]);

  const maxRowsVisible = useMemo(() => {
    const maxR = Math.max(...visibleSheets.map((s) => s.rows.length), 13);
    return maxR + 6;
  }, [visibleSheets]);

  const ribbonBtn =
    'h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#1B2632] hover:bg-slate-100 dark:hover:bg-[#263744] text-[11px] font-semibold text-slate-800 dark:text-[#E7EDF2] inline-flex items-center gap-1 cursor-pointer transition shrink-0';
  const ribbonIconBtn = (active = false) =>
    `w-7 h-7 rounded-md flex items-center justify-center cursor-pointer transition shrink-0 ${
      active
        ? 'bg-[#2457D6] text-white'
        : 'text-slate-700 dark:text-[#C6D4DF] hover:bg-slate-200 dark:hover:bg-[#263744]'
    }`;

  const workbookShell = (
    <div
      ref={rootContainerRef}
      className={`maintpro-shell flex flex-col bg-[#F4F6F9] dark:bg-[#141E27] text-slate-900 dark:text-[#E7EDF2] select-none ${
        isFullscreen ? 'fixed inset-0 z-[99990] w-screen h-screen' : 'w-full h-full min-h-0'
      }`}
    >
      {/* Datalists pour saisie rapide */}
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
        {availablePrioritySuggestions.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="wb-list-e">
        <option value="A" label="Arrêt" />
        <option value="M" label="Marche" />
        <option value="Arrêt" />
        <option value="Marche" />
        <option value="Dégradé" />
      </datalist>
      <datalist id="wb-list-locations">
        {locationSuggestions.map((loc) => (
          <option key={loc} value={loc} />
        ))}
      </datalist>

      {/* =================================================================== */}
      {/* 1. BARRE SUPÉRIEURE (SAUVEGARDE, UNDO/REDO, VUE 2 TABLEAUX, ZOOM)   */}
      {/* =================================================================== */}
      <header className="bg-white dark:bg-[#1B2632] border-b border-slate-200 dark:border-[#293746] px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 z-30">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            disabled={isCloudLoading}
            onClick={() => {
              persistToCloud(workbook);
              onToast?.('Enregistrement des tableaux sur votre compte...', 'info');
            }}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer shrink-0"
            title="Enregistrer maintenant (Ctrl+S)"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Enregistrer</span>
          </button>

          <div className="flex items-center bg-slate-100 dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded-md p-0.5 shrink-0">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="w-6 h-6 rounded flex items-center justify-center hover:bg-white dark:hover:bg-[#263744] text-slate-700 dark:text-[#C6D4DF] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition"
              title="Annuler (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              className="w-6 h-6 rounded flex items-center justify-center hover:bg-white dark:hover:bg-[#263744] text-slate-700 dark:text-[#C6D4DF] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition"
              title="Rétablir (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div
            className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0 ${
              isCloudLoading || saveState === 'saving'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-300'
                : saveState === 'error' || cloudError
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/50 text-red-700 dark:text-red-300'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isCloudLoading
                ? 'Chargement...'
                : saveState === 'saving'
                ? 'Enregistrement...'
                : saveState === 'error' || cloudError
                ? 'Erreur synchro'
                : 'Enregistré'}
            </span>
            {cloudError && (
              <button
                type="button"
                onClick={() => void reloadFromCloud()}
                className="ml-1 underline font-bold cursor-pointer"
              >
                Réessayer
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 min-w-0 ml-1">
            <div className="w-2.5 h-2.5 rounded-xs bg-[#D96B27] shrink-0" />
            <span className="text-xs font-bold text-slate-800 dark:text-[#E7EDF2] truncate">
              {sideBySideMode ? 'Vue 2 Tableaux (Hebdo. + Journaliers)' : activeSheet.bannerTitle}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Switch Tableaux | Statistiques & Courbes */}
          <div className="inline-flex items-center bg-slate-100 dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('boards')}
              className={`inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] font-semibold transition cursor-pointer ${
                viewMode === 'boards'
                  ? 'bg-white dark:bg-[#223242] text-[#2457D6] dark:text-blue-400 shadow-2xs'
                  : 'text-slate-600 dark:text-[#9AAAB6] hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Vue Tableaux de suivi"
            >
              <Table2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tableaux</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handleSyncToMonthly(selectedMonthKey, true);
                setViewMode('analytics');
              }}
              className={`inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] font-semibold transition cursor-pointer ${
                viewMode === 'analytics'
                  ? 'bg-[#2457D6] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-[#9AAAB6] hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Voir les courbes d’avancement, pannes récurrentes, coûts et délais"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Statistiques</span>
            </button>
          </div>

          {viewMode === 'boards' && (
            <>
              {/* Boutons de défilement horizontal gauche / droite (clic ou appui maintenu) */}
              <div className="flex items-center bg-slate-100 dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded-md p-0.5">
                <button
                  type="button"
                  onClick={() => scrollGridBy(-280)}
                  onMouseDown={() => startContinuousScroll(-1)}
                  onMouseUp={stopContinuousScroll}
                  onMouseLeave={stopContinuousScroll}
                  onTouchStart={() => startContinuousScroll(-1)}
                  onTouchEnd={stopContinuousScroll}
                  className="w-6 h-6 flex items-center justify-center rounded hover:bg-white dark:hover:bg-[#263744] text-slate-700 dark:text-[#C6D4DF] cursor-pointer transition"
                  title="Glisser le tableau vers la gauche (clic ou maintenir)"
                >
                  <ChevronLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollGridBy(280)}
                  onMouseDown={() => startContinuousScroll(1)}
                  onMouseUp={stopContinuousScroll}
                  onMouseLeave={stopContinuousScroll}
                  onTouchStart={() => startContinuousScroll(1)}
                  onTouchEnd={stopContinuousScroll}
                  className="w-6 h-6 flex items-center justify-center rounded hover:bg-white dark:hover:bg-[#263744] text-slate-700 dark:text-[#C6D4DF] cursor-pointer transition"
                  title="Glisser le tableau vers la droite (clic ou maintenir)"
                >
                  <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>

              {workbook.sheets.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setSideBySideMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-semibold transition cursor-pointer ${
                    sideBySideMode
                      ? 'bg-[#2457D6] text-white border-[#2457D6]'
                      : 'bg-slate-100 dark:bg-[#141E27] hover:bg-slate-200 dark:hover:bg-[#263744] text-slate-800 dark:text-[#E7EDF2] border-slate-300 dark:border-[#293746]'
                  }`}
                  title="Afficher les 2 tableaux côte à côte"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">{sideBySideMode ? 'Vue 1 tableau' : 'Vue 2 tableaux'}</span>
                </button>
              )}

              {/* Contrôle Zoom */}
              <div className="flex items-center bg-slate-100 dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded-md p-0.5">
                <button
                  type="button"
                  onClick={() => setZoomPercent((z) => Math.max(50, z - 10))}
                  className="w-6 h-6 flex items-center justify-center rounded hover:bg-white dark:hover:bg-[#263744] text-slate-700 dark:text-[#C6D4DF] cursor-pointer transition"
                  title="Zoom arrière (-10%)"
                >
                  <Minus className="w-3 h-3 stroke-[2.5]" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPercent(95)}
                  className="px-1.5 text-[11px] font-mono font-bold text-slate-800 dark:text-[#E7EDF2] hover:text-[#2457D6] dark:hover:text-blue-400 cursor-pointer min-w-[38px] text-center"
                  title="Réinitialiser le zoom"
                >
                  {zoomPercent}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPercent((z) => Math.min(150, z + 10))}
                  className="w-6 h-6 flex items-center justify-center rounded hover:bg-white dark:hover:bg-[#263744] text-slate-700 dark:text-[#C6D4DF] cursor-pointer transition"
                  title="Zoom avant (+10%)"
                >
                  <Plus className="w-3 h-3 stroke-[2.5]" />
                </button>
              </div>
            </>
          )}

          {/* Bouton Export (SmartFloatingPopover au-dessus de tout !) */}
          <button
            type="button"
            onClick={(e) => togglePopover('export', e.currentTarget)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer"
            title="Exporter en Excel ou Imprimer en PDF"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exporter</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {/* Bouton Plein Écran */}
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className={`w-7 h-7 rounded-md flex items-center justify-center border transition cursor-pointer ${
              isFullscreen
                ? 'bg-[#2457D6] hover:bg-[#1D46B3] text-white border-[#2457D6]'
                : 'bg-slate-100 dark:bg-[#141E27] hover:bg-slate-200 dark:hover:bg-[#263744] text-slate-700 dark:text-[#E7EDF2] border-slate-300 dark:border-[#293746]'
            }`}
            title={isFullscreen ? 'Quitter le plein écran (Échap)' : 'Afficher en plein écran'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {viewMode === 'analytics' ? (
        <WorkBoardsAnalyticsPanel
          workbook={workbook}
          selectedMonthKey={selectedMonthKey}
          onChangeMonthKey={(mk) => {
            setSelectedMonthKey(mk);
            handleSyncToMonthly(mk, true);
          }}
          maintTasks={state.tasks || []}
          onSyncMonth={() => handleSyncToMonthly(selectedMonthKey)}
          onAutoFixAnomalies={handleAutoFixAnomalies}
          onBackToBoards={() => setViewMode('boards')}
        />
      ) : (
        <>
          {/* =================================================================== */}
          {/* 2. RUBAN D'OUTILS PRO (ZÉRO CHEVAUCHEMENT, MENUS PORTAL FLOTTANTS)  */}
          {/* =================================================================== */}
          <section className="bg-slate-100 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] px-2.5 py-1.5 flex items-center gap-2.5 text-slate-700 dark:text-[#C6D4DF] shrink-0 overflow-x-auto z-20">
            {/* GROUPE 1 : PRESSE-PAPIERS */}
            <div className="flex items-center gap-1 pr-2.5 border-r border-slate-300 dark:border-[#293746] shrink-0">
              <button
                type="button"
                onClick={handleCopyTableTSV}
                className={ribbonIconBtn(copiedBanner)}
                title="Copier le tableau (format Excel / TSV)"
              >
                {copiedBanner ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handlePasteFromClipboard}
                className={ribbonIconBtn(false)}
                title="Coller depuis Excel / Presse-papiers"
              >
                <Clipboard className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* GROUPE 2 : POLICE & MISE EN FORME */}
            <div className="flex items-center gap-1 pr-2.5 border-r border-slate-300 dark:border-[#293746] shrink-0">
              <select
                value={activeStyle.fontFamily || 'Inter'}
                onChange={(e) => applyStylePatch({ fontFamily: e.target.value })}
                className="h-7 px-1.5 bg-white dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded-md text-[11px] font-medium text-slate-800 dark:text-[#E7EDF2] outline-none cursor-pointer max-w-[96px]"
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
                className="h-7 px-1 bg-white dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded-md text-[11px] font-mono font-bold text-slate-800 dark:text-[#E7EDF2] outline-none cursor-pointer"
                title="Taille de police"
              >
                {WORKBOARD_FONT_SIZES.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>

              <button type="button" onClick={() => applyStylePatch({ bold: !activeStyle.bold })} className={ribbonIconBtn(Boolean(activeStyle.bold))} title="Gras">
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => applyStylePatch({ italic: !activeStyle.italic })} className={ribbonIconBtn(Boolean(activeStyle.italic))} title="Italique">
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => applyStylePatch({ underline: !activeStyle.underline })} className={ribbonIconBtn(Boolean(activeStyle.underline))} title="Souligné">
                <Underline className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => applyStylePatch({ strike: !activeStyle.strike })} className={ribbonIconBtn(Boolean(activeStyle.strike))} title="Barré">
                <Strikethrough className="w-3.5 h-3.5" />
              </button>

              {/* Couleur du texte (SmartFloatingPopover) */}
              <button
                type="button"
                onClick={(e) => togglePopover('textColor', e.currentTarget)}
                className={`${ribbonBtn} ${openPopover === 'textColor' ? 'ring-2 ring-blue-500' : ''}`}
                title="Couleur du texte"
              >
                <Type className="w-3.5 h-3.5" />
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-slate-400"
                  style={{ backgroundColor: activeStyle.color || (isDark ? '#E7EDF2' : '#0f172a') }}
                />
              </button>

              {/* Couleur de fond (SmartFloatingPopover) */}
              <button
                type="button"
                onClick={(e) => togglePopover('fillColor', e.currentTarget)}
                className={`${ribbonBtn} ${openPopover === 'fillColor' ? 'ring-2 ring-blue-500' : ''}`}
                title="Couleur de remplissage (case, ligne ou colonne)"
              >
                <PaintBucket className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-slate-400"
                  style={{ backgroundColor: activeStyle.bgColor || (isDark ? '#1B2632' : '#ffffff') }}
                />
              </button>

              {/* Alignements */}
              <div className="flex items-center border-l border-slate-300 dark:border-[#293746] pl-1 gap-0.5">
                {(
                  [
                    { id: 'left', icon: AlignLeft, label: 'Aligner à gauche' },
                    { id: 'center', icon: AlignCenter, label: 'Centrer' },
                    { id: 'right', icon: AlignRight, label: 'Aligner à droite' },
                  ] as const
                ).map((al) => {
                  const Icon = al.icon;
                  return (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => applyStylePatch({ align: al.id })}
                      className={ribbonIconBtn(activeStyle.align === al.id)}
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
                  className={ribbonIconBtn(false)}
                  title="Effacer la mise en forme de la case"
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* GROUPE 3 : DIMENSIONS, CASES PROTÉGÉES, TRI PRIORITÉS, LIGNES & COLONNES */}
            <div className="flex items-center gap-1 pr-2.5 border-r border-slate-300 dark:border-[#293746] shrink-0">
              <button
                type="button"
                onClick={(e) => togglePopover('doneColumn', e.currentTarget)}
                className={`h-7 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition shrink-0 ${
                  activeSheet.showDoneColumn !== false
                    ? 'border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                    : 'border-slate-300 dark:border-[#293746] bg-white dark:bg-[#1B2632] text-slate-700 dark:text-[#C6D4DF]'
                } ${openPopover === 'doneColumn' ? 'ring-2 ring-blue-500' : ''}`}
                title="Afficher ou masquer les cases à cocher dans la colonne SATISFAIT (OK / S)"
              >
                <CheckSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Cases</span>
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>
              <button
                type="button"
                onClick={(e) => togglePopover('optionalCols', e.currentTarget)}
                className={`h-7 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition shrink-0 ${
                  activeOptionalColsCount > 0
                    ? 'border-teal-300 dark:border-teal-700/60 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                    : 'border-slate-300 dark:border-[#293746] bg-white dark:bg-[#1B2632] text-slate-700 dark:text-[#C6D4DF] hover:bg-slate-100 dark:hover:bg-[#263744]'
                } ${openPopover === 'optionalCols' ? 'ring-2 ring-blue-500' : ''}`}
                title="Ajouter ou masquer les colonnes optionnelles Prix (FCFA) et Lieu / Zone d'intervention derrière SATISFAIT (OK / S)"
              >
                <Banknote className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>Prix &amp; Lieu</span>
                {activeOptionalColsCount > 0 && (
                  <span className="px-1 rounded bg-teal-600 text-white text-[9.5px] font-bold leading-4 tabular-nums">
                    {activeOptionalColsCount}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>
              <button
                type="button"
                onClick={(e) => togglePopover('sortMenu', e.currentTarget)}
                className={`${ribbonBtn} ${openPopover === 'sortMenu' ? 'ring-2 ring-blue-500' : ''}`}
                title="Trier les tâches par priorité (1, 2, 3…) ou par date (déjà arrivées → à venir)"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                <span>Trier</span>
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>
              <button
                type="button"
                onClick={(e) => togglePopover('dimensions', e.currentTarget)}
                className={`${ribbonBtn} ${openPopover === 'dimensions' ? 'ring-2 ring-blue-500' : ''}`}
                title="Agrandir ou réduire la largeur d’une colonne ou la hauteur d’une ligne"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
                <span>Taille case</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddRow(activeSheet.id, 'below')}
                className={ribbonBtn}
                title="Ajouter une ligne sous la sélection"
              >
                <Plus className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
                <span>Ligne</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSelectedRow()}
                className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#1B2632] hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] font-semibold text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer transition shrink-0"
                title="Supprimer la ligne sélectionnée"
              >
                <Trash2 className="w-3 h-3" />
                <span>Suppr. ligne</span>
              </button>
              <button
                type="button"
                onClick={(e) => togglePopover('addCol', e.currentTarget)}
                className={`${ribbonBtn} ${openPopover === 'addCol' ? 'ring-2 ring-blue-500' : ''}`}
                title="Ajouter une nouvelle colonne"
              >
                <Columns className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>+ Colonne</span>
              </button>
              <button
                type="button"
                onClick={startRenameSelectedColumn}
                className={ribbonBtn}
                title="Renommer la colonne sélectionnée"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleDeleteSelectedColumn}
                className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#1B2632] hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] font-semibold text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer transition shrink-0"
                title="Supprimer la colonne sélectionnée"
              >
                <Trash2 className="w-3 h-3" />
                <span>Suppr. col.</span>
              </button>
            </div>

            {/* GROUPE 4 : RECHERCHE, FILTRE & OUTILS ATELIER */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative flex items-center">
                <Search className="w-3 h-3 text-slate-400 dark:text-[#7E94A6] absolute left-2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrer machine, équipe..."
                  className="h-7 pl-6 pr-5 w-36 sm:w-44 bg-white dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] focus:border-[#2457D6] rounded-md text-[11px] text-slate-800 dark:text-[#E7EDF2] outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="inline-flex items-center bg-white dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded-md overflow-hidden">
                <Filter className="w-3 h-3 text-slate-400 dark:text-[#7E94A6] ml-1.5 shrink-0" />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="mp-status-select h-7 px-1.5 text-[11px] font-semibold text-slate-700 dark:text-[#E7EDF2] bg-transparent outline-none cursor-pointer"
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
                className="h-7 px-2.5 rounded-md bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-300 dark:border-amber-600/50 text-[11px] font-semibold text-amber-900 dark:text-amber-300 inline-flex items-center gap-1 cursor-pointer transition shrink-0"
                title="Importer les ordres de travail dans ce tableau"
              >
                <Download className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                <span>Importer OT</span>
              </button>

              <button
                type="button"
                onClick={(e) => togglePopover('templates', e.currentTarget)}
                className={`${ribbonBtn} ${openPopover === 'templates' ? 'ring-2 ring-blue-500' : ''}`}
                title="Modèles et réinitialisation"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Options</span>
              </button>
            </div>
          </section>

          {/* =================================================================== */}
          {/* 3. BARRE DE FORMULE (COORDONNÉE | fx | CHAMP ÉDITABLE)              */}
          {/* =================================================================== */}
          <div className="bg-white dark:bg-[#1B2632] border-b border-slate-200 dark:border-[#293746] px-2.5 py-1 flex items-center gap-2 shrink-0 z-10">
            <div className="min-w-[105px] max-w-[165px] px-2 py-0.5 bg-slate-100 dark:bg-[#141E27] border border-slate-300 dark:border-[#293746] rounded text-[11px] font-mono font-bold text-slate-800 dark:text-[#E7EDF2] text-center truncate">
              {formulaBarMeta.coord}
            </div>
            <div className="text-xs font-serif italic font-black text-slate-400 dark:text-[#7E94A6] px-1 border-r border-slate-300 dark:border-[#293746] select-none">
              fx
            </div>
            <input
              type="text"
              value={formulaBarMeta.value}
              disabled={!formulaBarMeta.editable}
              onChange={(e) => handleFormulaBarChange(e.target.value)}
              placeholder="Cliquez sur une case du tableau pour éditer son contenu ou son en-tête..."
              className="mp-wb-cell flex-1 min-w-0 text-xs font-medium text-slate-900 dark:text-[#E7EDF2] bg-transparent outline-none disabled:text-slate-400 dark:disabled:text-[#6C8090]"
            />
          </div>

          {/* =================================================================== */}
          {/* 4. ESPACE FEUILLE TABLEUR + BOUTONS FLOTTANTS GAUCHE / DROITE       */}
          {/* =================================================================== */}
          <div className="flex-1 min-h-0 relative flex flex-col">
            <div
              ref={gridContainerRef}
              onTouchStart={handleGridTouchStartForResize}
              className="flex-1 min-h-0 overflow-auto bg-[#e2e8f0]/75 dark:bg-[#141E27] relative"
            >
              {/* Bandeau flottant mobile lorsqu'une ligne de redimensionnement est sélectionnée */}
              {selectedLine && (
                <div
                  data-wb-resize-pill="true"
                  className="sticky top-2 left-1/2 -translate-x-1/2 z-50 w-fit mx-auto mb-1 px-3 py-1 rounded-md bg-[#2457D6] text-white text-xs font-semibold shadow-lg flex items-center gap-2"
                >
                  <span>
                    {selectedLine.type === 'col'
                      ? 'Glissez la ligne bleue pour élargir/réduire la colonne'
                      : 'Glissez la ligne bleue pour allonger/réduire la ligne'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedLine(null)}
                    className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-[11px] font-bold cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              )}

              <div className="inline-block min-w-full pb-16 pr-14" style={{ zoom: `${zoomPercent}%` }}>
                {/* En-têtes de colonnes A, B, C... */}
                <div className="flex items-center sticky top-0 z-20 select-none bg-[#f8fafc] dark:bg-[#18222D] border-b border-slate-300 dark:border-[#293746]">
                  <div className="w-9 h-6 bg-[#f1f5f9] dark:bg-[#1B2632] border-r border-slate-300 dark:border-[#293746] text-[10px] flex items-center justify-center font-mono text-slate-500 dark:text-[#7E94A6] shrink-0 sticky left-0 z-30">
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
                  {/* Gouttière numéros de lignes 1, 2, 3... */}
                  <div className="flex flex-col shrink-0 self-stretch select-none sticky left-0 z-10 bg-[#f8fafc] dark:bg-[#18222D] border-r border-slate-300 dark:border-[#293746]">
                    {Array.from({ length: maxRowsVisible }).map((_, r) => (
                      <div
                        key={`xl-r-${r}`}
                        className="w-9 h-10 border-b border-slate-300 dark:border-[#293746] bg-[#f8fafc] dark:bg-[#18222D] text-slate-500 dark:text-[#7E94A6] font-mono text-[10px] font-semibold flex items-center justify-center shrink-0"
                      >
                        {r + 1}
                      </div>
                    ))}
                  </div>

                  <div className="relative p-4 sm:p-6 flex items-start gap-6 shrink-0">
                    {visibleSheets.map((sheet) => renderBoardFrame(sheet))}
                  </div>
                </div>
              </div>
            </div>

            {/* Boutons flottants rapides Gauche / Droite pour glisser facilement sur PC */}
            <div className="absolute bottom-3 right-4 z-30 flex items-center gap-1 rounded-lg bg-white/95 dark:bg-[#1B2632]/95 border border-slate-300 dark:border-[#354857] shadow-lg p-1 backdrop-blur-xs">
              <button
                type="button"
                onClick={() => scrollGridBy(-320)}
                onMouseDown={() => startContinuousScroll(-1)}
                onMouseUp={stopContinuousScroll}
                onMouseLeave={stopContinuousScroll}
                onTouchStart={() => startContinuousScroll(-1)}
                onTouchEnd={stopContinuousScroll}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-slate-100 dark:bg-[#141E27] hover:bg-[#2457D6] hover:text-white text-slate-700 dark:text-[#E7EDF2] text-[11px] font-semibold transition cursor-pointer"
                title="Glisser le tableau vers la gauche (clic ou appui maintenu)"
              >
                <ChevronLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Gauche</span>
              </button>
              <button
                type="button"
                onClick={() => scrollGridBy(320)}
                onMouseDown={() => startContinuousScroll(1)}
                onMouseUp={stopContinuousScroll}
                onMouseLeave={stopContinuousScroll}
                onTouchStart={() => startContinuousScroll(1)}
                onTouchEnd={stopContinuousScroll}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-slate-100 dark:bg-[#141E27] hover:bg-[#2457D6] hover:text-white text-slate-700 dark:text-[#E7EDF2] text-[11px] font-semibold transition cursor-pointer"
                title="Glisser le tableau vers la droite (clic ou appui maintenu)"
              >
                <span>Droite</span>
                <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* =================================================================== */}
      {/* 5. BARRE D'ONGLETS EN BAS + COMPTEURS D'ATELIER                     */}
      {/* =================================================================== */}
      <footer className="bg-slate-100 dark:bg-[#18222D] border-t border-slate-200 dark:border-[#293746] px-2.5 py-1 flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          {workbook.sheets.map((sheet) => {
            const isSelected = viewMode === 'boards' && !sideBySideMode && workbook.activeSheetId === sheet.id;
            const stats = countSheetMetrics(sheet);
            const isRenaming = renamingTabId === sheet.id;

            return (
              <div
                key={sheet.id}
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectSheetTab(sheet)}
                onDoubleClick={() => {
                  setRenamingTabId(sheet.id);
                  setRenamingTabValue(sheet.tabLabel);
                }}
                title="Cliquer pour ouvrir · Double-cliquer pour renommer l’onglet"
                className={`group inline-flex items-center gap-1.5 px-3 py-1 rounded-md border text-xs font-semibold cursor-pointer shrink-0 transition ${
                  isSelected
                    ? 'bg-white dark:bg-[#1B2632] text-slate-900 dark:text-[#E7EDF2] border-slate-300 dark:border-[#354857] shadow-2xs'
                    : 'bg-slate-200/60 dark:bg-[#141E27] hover:bg-slate-200 dark:hover:bg-[#1F2C39] text-slate-600 dark:text-[#9AAAB6] border-transparent'
                }`}
              >
                {sheet.kind === 'monthly' ? (
                  <Calendar className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Table2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      sheet.kind === 'daily'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-[#2457D6] dark:text-blue-400'
                    }`}
                  />
                )}
                {isRenaming ? (
                  <input
                    autoFocus
                    type="text"
                    value={renamingTabValue}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenamingTabValue(e.target.value)}
                    onBlur={() => {
                      if (renamingTabValue.trim()) {
                        mutateSheet(sheet.id, (s) => ({ ...s, tabLabel: renamingTabValue.trim() }));
                      }
                      setRenamingTabId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (renamingTabValue.trim()) {
                          mutateSheet(sheet.id, (s) => ({ ...s, tabLabel: renamingTabValue.trim() }));
                        }
                        setRenamingTabId(null);
                      } else if (e.key === 'Escape') {
                        setRenamingTabId(null);
                      }
                    }}
                    className="mp-wb-cell w-28 bg-white dark:bg-[#141E27] border border-blue-500 rounded px-1 text-xs font-bold text-slate-900 dark:text-[#E7EDF2] outline-none"
                  />
                ) : (
                  <span>{sheet.tabLabel}</span>
                )}
                <span className="px-1.5 py-0.2 rounded bg-slate-200/80 dark:bg-[#141E27] text-[10px] font-mono font-bold text-slate-600 dark:text-[#9AAAB6] tabular-nums">
                  {stats.filledRows}
                </span>
                {workbook.sheets.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSheet(sheet.id);
                    }}
                    className="w-4 h-4 rounded hover:bg-red-100 dark:hover:bg-red-950/50 text-slate-400 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
                    title="Supprimer cet onglet"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={(e) => togglePopover('newSheet', e.currentTarget)}
            className="w-7 h-7 rounded-md hover:bg-slate-200 dark:hover:bg-[#263744] text-slate-700 dark:text-[#C6D4DF] flex items-center justify-center transition cursor-pointer shrink-0"
            title="Créer un nouvel onglet de tableau"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        <div className="hidden md:flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-[#9AAAB6] tabular-nums shrink-0">
          <span>
            Travaux : <strong className="text-slate-900 dark:text-[#E7EDF2]">{activeMetrics.filledRows}</strong>
          </span>
          <span>
            OK : <strong className="text-emerald-600 dark:text-emerald-400">{activeMetrics.doneRows}</strong>
          </span>
          <span>
            P1 : <strong className="text-red-600 dark:text-red-400">{activeMetrics.priorityOneRows}</strong>
          </span>
          {(activeHasPriceCol || activeTotalPriceFcfa > 0) && (
            <span>
              Total prix :{' '}
              <strong className="text-teal-700 dark:text-teal-300">
                {Math.round(activeTotalPriceFcfa).toLocaleString('fr-FR')} FCFA
              </strong>
            </span>
          )}
          {activeTrackerStats.average !== null && (
            <span>
              Moy. mois :{' '}
              <strong className="text-[#2457D6] dark:text-blue-400">{activeTrackerStats.average}%</strong>
            </span>
          )}
        </div>
      </footer>

      {/* =================================================================== */}
      {/* 6. MENUS FLOTTANTS PORTAL (SmartFloatingPopover — ZÉRO COUPURE !)   */}
      {/* =================================================================== */}
      <SmartFloatingPopover
        open={openPopover === 'export'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="end"
        zIndex={99999}
        dataPopoverId="wb-export"
        className="w-60 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl py-1 text-xs text-slate-800 dark:text-[#E7EDF2]"
      >
        <button
          type="button"
          onClick={handleExportExcel}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center gap-2 font-semibold cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Excel (.xlsx) — Tous les tableaux</span>
        </button>
        <button
          type="button"
          onClick={handlePrintBoard}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center gap-2 font-semibold cursor-pointer"
        >
          <Printer className="w-4 h-4 text-[#2457D6] dark:text-blue-400 shrink-0" />
          <span>Imprimer / PDF paysage</span>
        </button>
        <button
          type="button"
          onClick={() => {
            closePopover();
            handleCopyTableTSV();
          }}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center gap-2 font-semibold cursor-pointer"
        >
          <Copy className="w-4 h-4 text-slate-500 dark:text-[#9AAAB6] shrink-0" />
          <span>Copier le tableau (TSV)</span>
        </button>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'textColor'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-text-color"
        className="w-52 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl p-2.5 text-xs text-slate-800 dark:text-[#E7EDF2]"
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10.5px] font-bold uppercase text-slate-500 dark:text-[#9AAAB6]">
            Couleur du texte
          </span>
          <button
            type="button"
            onClick={() => {
              applyStylePatch({ color: undefined });
              closePopover();
            }}
            className="text-[10.5px] font-semibold text-[#2457D6] dark:text-blue-400 hover:underline cursor-pointer"
          >
            Auto
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {WORKBOARD_TEXT_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => {
                applyStylePatch({ color: c.value });
                closePopover();
              }}
              className="h-7 rounded border border-slate-300 dark:border-[#354857] hover:scale-105 transition cursor-pointer"
              style={{ backgroundColor: c.value }}
              title={c.label}
            />
          ))}
        </div>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'fillColor'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-fill-color"
        className="w-60 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl p-2.5 text-xs text-slate-800 dark:text-[#E7EDF2]"
      >
        <div className="flex items-center justify-between mb-2 gap-1">
          <span className="text-[10.5px] font-bold uppercase text-slate-500 dark:text-[#9AAAB6]">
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
                    ? 'bg-[#2457D6] text-white'
                    : 'bg-slate-100 dark:bg-[#141E27] text-slate-600 dark:text-[#9AAAB6] hover:bg-slate-200 dark:hover:bg-[#263744]'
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
                closePopover();
              }}
              className="h-7 rounded border border-slate-300 dark:border-[#354857] text-[10px] font-bold hover:scale-105 transition cursor-pointer flex items-center justify-center"
              style={{
                backgroundColor: c.value || (isDark ? '#141E27' : '#ffffff'),
                color: c.value ? (isLightFillHex(c.value) ? '#0f172a' : '#ffffff') : isDark ? '#9AAAB6' : '#334155',
              }}
              title={c.label}
            >
              {c.value ? '' : 'Aucun'}
            </button>
          ))}
        </div>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'dimensions'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-dimensions"
        className="w-72 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl p-3 text-xs text-slate-800 dark:text-[#E7EDF2] space-y-3"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#293746] pb-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide">Dimensions des cases</span>
          <button type="button" onClick={closePopover} className="text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Largeur colonne sélectionnée */}
        {activeColumnObj && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold flex items-center gap-1">
                <MoveHorizontal className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
                Largeur ({activeColumnObj.label})
              </span>
              <span className="font-mono font-bold tabular-nums">{activeColumnObj.width} px</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  mutateSheet(activeSheet.id, (s) =>
                    resizeColumnInSheet(s, activeColumnObj.id, activeColumnObj.width - 24)
                  )
                }
                className="w-7 h-7 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <input
                type="range"
                min={38}
                max={560}
                step={4}
                value={activeColumnObj.width}
                onChange={(e) =>
                  mutateSheet(activeSheet.id, (s) =>
                    resizeColumnInSheet(s, activeColumnObj.id, Number(e.target.value))
                  )
                }
                className="flex-1 accent-[#2457D6] cursor-pointer"
              />
              <button
                type="button"
                onClick={() =>
                  mutateSheet(activeSheet.id, (s) =>
                    resizeColumnInSheet(s, activeColumnObj.id, activeColumnObj.width + 24)
                  )
                }
                className="w-7 h-7 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                mutateSheet(activeSheet.id, (s) => autoFitColumnWidthInSheet(s, activeColumnObj.id))
              }
              className="w-full h-7 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[11px] font-semibold cursor-pointer"
            >
              Ajuster automatiquement au texte
            </button>
          </div>
        )}

        {/* Hauteur ligne sélectionnée */}
        {activeRowObj && (
          <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-[#293746]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold flex items-center gap-1">
                <MoveVertical className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Hauteur de la ligne
              </span>
              <span className="font-mono font-bold tabular-nums">
                {activeRowObj.height || DEFAULT_ROW_HEIGHT} px
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  mutateSheet(activeSheet.id, (s) =>
                    resizeRowInSheet(s, activeRowObj.id, (activeRowObj.height || DEFAULT_ROW_HEIGHT) - 14)
                  )
                }
                className="w-7 h-7 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <input
                type="range"
                min={30}
                max={320}
                step={2}
                value={activeRowObj.height || DEFAULT_ROW_HEIGHT}
                onChange={(e) =>
                  mutateSheet(activeSheet.id, (s) =>
                    resizeRowInSheet(s, activeRowObj.id, Number(e.target.value))
                  )
                }
                className="flex-1 accent-emerald-600 cursor-pointer"
              />
              <button
                type="button"
                onClick={() =>
                  mutateSheet(activeSheet.id, (s) =>
                    resizeRowInSheet(s, activeRowObj.id, (activeRowObj.height || DEFAULT_ROW_HEIGHT) + 14)
                  )
                }
                className="w-7 h-7 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
            <div className="pt-1">
              <div className="text-[10px] font-semibold text-slate-500 dark:text-[#9AAAB6] mb-1">
                Appliquer à toutes les lignes :
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[
                  { label: 'Compact', h: 32 },
                  { label: 'Normal', h: 38 },
                  { label: 'Grand', h: 64 },
                  { label: 'XL', h: 96 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => mutateSheet(activeSheet.id, (s) => resizeAllRowsInSheet(s, preset.h))}
                    className="h-6 rounded border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[10.5px] font-semibold cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <p className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] leading-snug pt-1 border-t border-slate-200 dark:border-[#293746]">
          Astuce : glissez directement la bordure droite d’une case (colonne) ou sa bordure basse (ligne). Sur téléphone, maintenez 0,5 s sur la bordure.
        </p>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'addCol'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-add-col"
        className="w-64 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl p-3 text-xs text-slate-800 dark:text-[#E7EDF2]"
      >
        <div className="text-[11px] font-bold uppercase mb-2">Nouvelle colonne</div>
        <input
          autoFocus
          type="text"
          value={newColTitle}
          onChange={(e) => setNewColTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              handleAddColumnConfirm(activeSheet.id, newColTitle, newColHeaderColor);
            }
          }}
          placeholder="Ex: OBSERVATION, PIÈCE, COÛT..."
          className="w-full h-8 px-2.5 border border-slate-300 dark:border-[#293746] focus:border-[#2457D6] bg-white dark:bg-[#141E27] rounded-md text-xs font-medium text-slate-900 dark:text-[#E7EDF2] outline-none mb-2.5"
        />
        <div className="flex items-center justify-between mb-3">
          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-[#9AAAB6]">Couleur titre :</span>
          <div className="flex items-center gap-1.5">
            {[
              { label: 'Défaut', val: '#0f172a' },
              { label: 'Rouge', val: '#dc2626' },
              { label: 'Bleu', val: '#2457D6' },
              { label: 'Vert', val: '#15803d' },
            ].map((c) => (
              <button
                key={c.val}
                type="button"
                onClick={() => setNewColHeaderColor(c.val)}
                className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                  newColHeaderColor === c.val ? 'border-blue-500 scale-110' : 'border-slate-400'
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
            onClick={closePopover}
            className="h-7 px-2.5 rounded-md text-[11px] font-semibold text-slate-600 dark:text-[#9AAAB6] hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => handleAddColumnConfirm(activeSheet.id, newColTitle, newColHeaderColor)}
            disabled={!newColTitle.trim()}
            className="h-7 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
          >
            Ajouter
          </button>
        </div>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'templates'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="end"
        zIndex={99999}
        dataPopoverId="wb-templates"
        className="w-60 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl py-1 text-xs text-slate-800 dark:text-[#E7EDF2]"
      >
        <button
          type="button"
          onClick={handleLoadSampleIntoActive}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] font-semibold cursor-pointer"
        >
          Charger un exemple d’atelier
        </button>
        <button
          type="button"
          onClick={handleResetOriginalColumns}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] font-semibold cursor-pointer"
        >
          Restaurer colonnes &amp; tailles d’origine
        </button>
        <div className="my-1 border-t border-slate-200 dark:border-[#293746]" />
        <button
          type="button"
          onClick={handleClearActiveRows}
          className="w-full px-3 py-2 text-left hover:bg-red-50 dark:hover:bg-red-950/40 font-semibold text-red-600 dark:text-red-400 cursor-pointer"
        >
          Vider toutes les lignes du tableau
        </button>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'doneColumn'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-done-column"
        className="w-72 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl p-3 text-xs text-slate-800 dark:text-[#E7EDF2] space-y-2.5"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#293746] pb-2">
          <span className="font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Cases à cocher — SATISFAIT (OK / S)
          </span>
          <span
            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
              activeSheet.showDoneColumn !== false
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-[#141E27] text-slate-500 dark:text-[#9AAAB6]'
            }`}
          >
            {activeSheet.showDoneColumn !== false ? 'Activé' : 'Masqué'}
          </span>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6] leading-relaxed">
          Les cases à cocher apparaissent dans la colonne protégée <strong>SATISFAIT (OK / S)</strong>. Une ligne vide ne peut pas être cochée tant qu’aucune tâche n’y est écrite. Seul ce menu permet d’afficher ou masquer ces cases.
        </p>

        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => handleToggleDoneColumn('active')}
            className="w-full h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>
              {activeSheet.showDoneColumn !== false
                ? 'Masquer sur ce tableau'
                : 'Afficher sur ce tableau'}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => handleToggleDoneColumn('all', true)}
              className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[11px] font-semibold cursor-pointer"
            >
              Activer partout
            </button>
            <button
              type="button"
              onClick={() => handleToggleDoneColumn('all', false)}
              className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[11px] font-semibold cursor-pointer"
            >
              Masquer partout
            </button>
          </div>
        </div>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'optionalCols'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-optional-cols"
        className="w-80 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl p-3 text-xs text-slate-800 dark:text-[#E7EDF2] space-y-3"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#293746] pb-2">
          <span className="font-bold flex items-center gap-1.5">
            <Columns className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            Colonnes optionnelles (après OK)
          </span>
          <button
            type="button"
            onClick={closePopover}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Option 1 : Colonne PRIX (FCFA) */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2C3C4C] bg-slate-50/70 dark:bg-[#141E27] p-2.5 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-bold flex items-center gap-1.5 text-slate-900 dark:text-[#E7EDF2]">
                <Banknote className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>Prix de la tâche (FCFA)</span>
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] leading-snug mt-0.5">
                Ajoute la colonne <strong>PRIX (FCFA)</strong> juste derrière SATISFAIT (OK / S). Les montants sont inclus automatiquement dans l’analyse et par l’IA.
              </p>
            </div>
            <span
              className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                activeHasPriceCol
                  ? 'bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300'
                  : 'bg-slate-200/80 dark:bg-[#1F2D3A] text-slate-600 dark:text-[#9AAAB6]'
              }`}
            >
              {activeHasPriceCol ? 'Activée' : 'Masquée'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleToggleOptionalPriceColumn('active')}
              className={`flex-1 h-7 px-2.5 rounded-md font-semibold text-[11px] cursor-pointer transition ${
                activeHasPriceCol
                  ? 'border border-slate-300 dark:border-[#354857] bg-white dark:bg-[#1B2632] hover:bg-slate-100 dark:hover:bg-[#263744] text-slate-700 dark:text-[#E7EDF2]'
                  : 'bg-teal-600 hover:bg-teal-700 text-white'
              }`}
            >
              {activeHasPriceCol ? 'Masquer sur ce tableau' : '+ Ajouter la colonne Prix'}
            </button>
            <button
              type="button"
              onClick={() => handleToggleOptionalPriceColumn('all', !activeHasPriceCol)}
              className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[10.5px] font-semibold cursor-pointer shrink-0"
              title="Appliquer sur tous les tableaux du classeur"
            >
              Partout
            </button>
          </div>
        </div>

        {/* Option 2 : Colonne LIEU / ZONE */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2C3C4C] bg-slate-50/70 dark:bg-[#141E27] p-2.5 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-bold flex items-center gap-1.5 text-slate-900 dark:text-[#E7EDF2]">
                <MapPin className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400 shrink-0" />
                <span>Lieu / Zone d’intervention</span>
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] leading-snug mt-0.5">
                Ajoute la colonne <strong>LIEU / ZONE</strong> derrière le prix pour noter l’endroit où se rendre (ex : Abidjan, Yopougon, Zone industrielle…).
              </p>
            </div>
            <span
              className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                activeHasLocationCol
                  ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                  : 'bg-slate-200/80 dark:bg-[#1F2D3A] text-slate-600 dark:text-[#9AAAB6]'
              }`}
            >
              {activeHasLocationCol ? 'Activée' : 'Masquée'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleToggleOptionalLocationColumn('active')}
              className={`flex-1 h-7 px-2.5 rounded-md font-semibold text-[11px] cursor-pointer transition ${
                activeHasLocationCol
                  ? 'border border-slate-300 dark:border-[#354857] bg-white dark:bg-[#1B2632] hover:bg-slate-100 dark:hover:bg-[#263744] text-slate-700 dark:text-[#E7EDF2]'
                  : 'bg-[#2457D6] hover:bg-[#1D46B3] text-white'
              }`}
            >
              {activeHasLocationCol ? 'Masquer sur ce tableau' : '+ Ajouter la colonne Lieu / Zone'}
            </button>
            <button
              type="button"
              onClick={() => handleToggleOptionalLocationColumn('all', !activeHasLocationCol)}
              className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[10.5px] font-semibold cursor-pointer shrink-0"
              title="Appliquer sur tous les tableaux du classeur"
            >
              Partout
            </button>
          </div>
        </div>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'sortMenu'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="bottom"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-sort-menu"
        className="w-76 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl p-2 text-xs text-slate-800 dark:text-[#E7EDF2] space-y-1"
      >
        <div className="px-2 pt-1 pb-1.5 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-[#9AAAB6]">
            Classer les lignes du tableau
          </span>
          <button
            type="button"
            onClick={closePopover}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleSortActiveByPriority}
          className="w-full px-2.5 py-2 rounded-md text-left hover:bg-slate-100 dark:hover:bg-[#263744] transition cursor-pointer flex items-start gap-2.5"
        >
          <ArrowUpDown className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-bold text-slate-900 dark:text-[#E7EDF2]">
              Lister par priorité (1, 2, 3…)
            </div>
            <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] leading-snug">
              Classe les tâches urgentes P1, P2, P3… en haut du tableau.
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSortActiveByDate('date_asc')}
          className="w-full px-2.5 py-2 rounded-md text-left hover:bg-slate-100 dark:hover:bg-[#263744] transition cursor-pointer flex items-start gap-2.5"
        >
          <Calendar className="w-4 h-4 text-[#2457D6] dark:text-blue-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-bold text-slate-900 dark:text-[#E7EDF2]">
              Lister par date (croissant)
            </div>
            <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] leading-snug">
              Dates déjà arrivées en haut, puis aujourd’hui et dates à venir du haut vers le bas.
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSortActiveByDate('deadline_urgent')}
          className="w-full px-2.5 py-2 rounded-md text-left hover:bg-slate-100 dark:hover:bg-[#263744] transition cursor-pointer flex items-start gap-2.5"
        >
          <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-bold text-slate-900 dark:text-[#E7EDF2]">
              Par échéance &amp; retards d’abord
            </div>
            <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] leading-snug">
              Met les tâches non terminées en retard ou du jour tout en haut, puis les prochaines, et les tâches OK en bas.
            </div>
          </div>
        </button>
      </SmartFloatingPopover>

      <SmartFloatingPopover
        open={openPopover === 'newSheet'}
        anchorEl={popoverAnchorEl}
        onClose={closePopover}
        preferredSide="top"
        preferredAlign="start"
        zIndex={99999}
        dataPopoverId="wb-new-sheet"
        className="w-60 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#354857] shadow-2xl py-1 text-xs text-slate-800 dark:text-[#E7EDF2]"
      >
        <button
          type="button"
          onClick={() => handleCreateSheet('daily', 'blank')}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
          <span>Nouveau Tableau Journaliers</span>
        </button>
        <button
          type="button"
          onClick={() => handleCreateSheet('weekly', 'blank')}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
          <span>Nouveau Tableau Hebdo. / Projets</span>
        </button>
        <button
          type="button"
          onClick={() => handleCreateSheet('monthly', 'blank')}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Nouveau Tableau du Mois</span>
        </button>
        <div className="my-1 border-t border-slate-200 dark:border-[#293746]" />
        <button
          type="button"
          onClick={() => handleCreateSheet(activeSheet.kind, 'duplicate')}
          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#263744] font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-[#9AAAB6]" />
          <span>Dupliquer le tableau actif</span>
        </button>
      </SmartFloatingPopover>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(workbookShell, document.body);
  }

  return workbookShell;
};
