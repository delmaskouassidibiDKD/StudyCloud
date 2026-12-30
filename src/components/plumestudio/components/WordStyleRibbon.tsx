import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  FilePlus2,
  ImagePlus,
  Italic,
  Loader2,
  Lock,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Minus,
  PaintBucket,
  PanelLeft,
  Plus,
  Printer,
  Redo2,
  RemoveFormatting,
  Search,
  Strikethrough,
  Table2,
  Trash2,
  Type,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import type { WorkspaceTheme } from '../types/studio';
import { PdfFileIcon, WordFileIcon } from './FileFormatIcons';

export const WORD_FONT_FAMILIES = [
  'Calibri',
  'Arial',
  'Times New Roman',
  'Georgia',
  'Cambria',
  'Inter',
  'Verdana',
  'Courier New',
] as const;

export const WORD_FONT_SIZES = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36] as const;

const TEXT_COLORS = [
  '#0F172A',
  '#1E3A8A',
  '#2563EB',
  '#0F766E',
  '#15803D',
  '#B45309',
  '#DC2626',
  '#7C3AED',
  '#475569',
  '#FFFFFF',
];

const BG_COLORS = [
  'transparent',
  '#FFFFFF',
  '#FEF08A',
  '#BAE6FD',
  '#BBF7D0',
  '#FED7AA',
  '#FECACA',
  '#E9D5FF',
  '#F1F5F9',
  '#E2E8F0',
];

export interface WordRibbonFormatState {
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  bgColor: string;
  align: 'left' | 'center' | 'right' | 'justify';
}

export interface WordStyleRibbonProps {
  theme?: WorkspaceTheme;
  formatKind: 'pdf' | 'docx' | 'creative';
  title: string;
  editableTitle?: boolean;
  onChangeTitle?: (next: string) => void;
  cloudStatus?: 'idle' | 'saving' | 'saved' | 'error';
  isViewingOriginal?: boolean;
  onSwitchToModified?: () => void;
  versionBar?: React.ReactNode;

  // Historique
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;

  // Formatage texte Word (Police, Taille, B/I/U/S, Couleurs, Alignement)
  formatEnabled: boolean;
  formatState: WordRibbonFormatState;
  onFormatChange: (patch: Partial<WordRibbonFormatState>) => void;
  onClearFormat?: () => void;

  // Insertion
  canInsert?: boolean;
  onInsertText?: () => void;
  onInsertImage?: () => void;
  onInsertTable?: () => void;
  onInsertPage?: () => void;
  onInsertCover?: () => void;
  canDeleteSelected?: boolean;
  onDeleteSelected?: () => void;

  // Zoom & Export
  zoomPercent: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset?: () => void;
  onExportPdf?: () => void;
  exportingPdf?: boolean;
  pdfButtonLabel?: string;
  onExportWord?: () => void;
  exportingWord?: boolean;
  onPrint?: () => void;
  isExpanded?: boolean;
  onToggleExpand?: () => void;

  // Navigation PDF (optionnel)
  showPageNav?: boolean;
  currentPage?: number;
  totalPages?: number;
  onPrevPage?: () => void;
  onNextPage?: () => void;
  onJumpPage?: (page: number) => void;
  viewMode?: 'single' | 'continuous';
  onViewModeChange?: (m: 'single' | 'continuous') => void;
  onOpenNav?: () => void;
  showNavBtn?: boolean;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  onSearchSubmit?: () => void;
  searchStatusText?: string;
  onSearchPrev?: () => void;
  onSearchNext?: () => void;
  onToggleNotes?: () => void;
  notesCount?: number;
  notesActive?: boolean;

  // Extra status / save button (Word direct edits)
  extraHeaderActions?: React.ReactNode;
}

/**
 * En-tête + Ruban Microsoft Word professionnel (aligné visuellement sur le Menu Moyenne de StudyCloud) :
 * - Barre de titre claire avec statut Cloud, Titre, Versions (Modifiée à gauche, Original à droite), Zoom et Export
 * - Ruban d'outils organisé en groupes nommés séparés par des filets verticaux :
 *   Historique | Police & Couleurs | Alignement | Insertion | Navigation
 */
export function WordStyleRibbon({
  theme = 'light',
  formatKind,
  title,
  editableTitle = false,
  onChangeTitle,
  cloudStatus = 'saved',
  isViewingOriginal = false,
  onSwitchToModified,
  versionBar,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  formatEnabled,
  formatState,
  onFormatChange,
  onClearFormat,
  canInsert = true,
  onInsertText,
  onInsertImage,
  onInsertTable,
  onInsertPage,
  onInsertCover,
  canDeleteSelected = false,
  onDeleteSelected,
  zoomPercent,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onExportPdf,
  exportingPdf = false,
  pdfButtonLabel,
  onExportWord,
  exportingWord = false,
  onPrint,
  isExpanded = false,
  onToggleExpand,
  showPageNav = false,
  currentPage = 1,
  totalPages = 1,
  onPrevPage,
  onNextPage,
  onJumpPage,
  viewMode = 'single',
  onViewModeChange,
  onOpenNav,
  showNavBtn = false,
  searchQuery = '',
  onSearchQueryChange,
  onSearchSubmit,
  searchStatusText,
  onSearchPrev,
  onSearchNext,
  onToggleNotes,
  notesCount = 0,
  notesActive = false,
  extraHeaderActions,
}: WordStyleRibbonProps) {
  const isDark = theme === 'dark';
  const [openPicker, setOpenPicker] = useState<'text' | 'bg' | null>(null);
  const [pageDraft, setPageDraft] = useState(String(currentPage));
  const pickerWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPageDraft(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!openPicker) return;
    const onDocDown = (e: MouseEvent) => {
      if (pickerWrapRef.current && !pickerWrapRef.current.contains(e.target as Node)) {
        setOpenPicker(null);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, [openPicker]);

  const headerCls = isDark
    ? 'bg-[#111827] border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-800';
  const ribbonCls = isDark
    ? 'bg-[#182132] border-slate-700 text-slate-200'
    : 'bg-[#f8fafc] border-slate-300 text-slate-700';
  const dividerCls = isDark ? 'border-slate-700' : 'border-slate-300/80';
  const groupLabelCls = isDark ? 'text-slate-400' : 'text-slate-400';

  const btnBase = isDark
    ? 'bg-[#1f2937] hover:bg-slate-700 border-slate-600 text-slate-100'
    : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700';
  const btnActive = isDark
    ? 'bg-blue-600/30 border-blue-400 text-blue-200'
    : 'bg-blue-100 border-blue-400 text-blue-800';

  return (
    <div className="shrink-0 select-none z-20">
      {/* ===================================================================== */}
      {/* 1. BARRE DE TITRE DOCUMENT STYLE MICROSOFT WORD / MENU MOYENNE        */}
      {/* ===================================================================== */}
      <header className={`border-b px-2.5 sm:px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 ${headerCls}`}>
        {/* Gauche : Sommaire + Badge Cloud + Titre document */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {showNavBtn && onOpenNav && (
            <button
              type="button"
              onClick={onOpenNav}
              title="Afficher le sommaire / les pages"
              className={`h-7 px-2 flex items-center gap-1 rounded border text-[11px] font-bold transition cursor-pointer shrink-0 ${btnBase}`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Pages</span>
            </button>
          )}

          {/* Badge statut Cloud style Menu Moyenne */}
          <div
            className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border shrink-0 ${
              cloudStatus === 'error'
                ? 'bg-red-50 text-red-700 border-red-200'
                : cloudStatus === 'saving'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : isDark
                    ? 'bg-emerald-950/50 text-emerald-300 border-emerald-700/60'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {cloudStatus === 'saving' ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Enregistrement…</span>
              </>
            ) : cloudStatus === 'error' ? (
              <>
                <CloudOff className="w-3 h-3" />
                <span>Hors sync</span>
              </>
            ) : cloudStatus === 'saved' ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>Enregistré</span>
              </>
            ) : (
              <>
                <Cloud className="w-3 h-3" />
                <span>Cloud</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {formatKind === 'pdf' ? (
              <PdfFileIcon className="w-4 h-4 shrink-0" />
            ) : (
              <WordFileIcon className="w-4 h-4 shrink-0" />
            )}

            {editableTitle && onChangeTitle ? (
              <input
                type="text"
                value={title}
                onChange={(e) => onChangeTitle(e.target.value)}
                aria-label="Titre du document"
                className={`text-xs sm:text-[13px] font-extrabold tracking-tight bg-transparent focus:outline-none rounded px-1.5 py-0.5 truncate w-full max-w-[260px] border border-transparent ${
                  isDark
                    ? 'text-white focus:border-blue-400 focus:bg-slate-800'
                    : 'text-slate-900 focus:border-blue-400 focus:bg-blue-50/40'
                }`}
              />
            ) : (
              <span
                className={`text-xs sm:text-[13px] font-extrabold tracking-tight truncate max-w-[220px] ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {title}
              </span>
            )}

            {isViewingOriginal && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold shrink-0">
                <Lock className="w-2.5 h-2.5" />
                <span>Original intact</span>
              </span>
            )}
          </div>
        </div>

        {/* Droite : Versions + Actions extra + Zoom + Exports + Agrandir */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {versionBar}
          {extraHeaderActions}

          {/* Zoom style Menu Moyenne */}
          <div
            className={`flex items-center border rounded-lg p-0.5 ${
              isDark ? 'bg-slate-800 border-slate-600' : 'bg-slate-100 border-slate-300'
            }`}
            title="Zoom du document"
          >
            <button
              type="button"
              onClick={onZoomOut}
              className={`w-6 h-6 flex items-center justify-center rounded transition cursor-pointer ${
                isDark ? 'hover:bg-slate-700 text-slate-200' : 'hover:bg-white text-slate-700'
              }`}
              title="Zoom arrière"
              aria-label="Zoom arrière"
            >
              <Minus className="w-3 h-3 stroke-[2.5]" />
            </button>
            <button
              type="button"
              onClick={onZoomReset}
              className={`text-[11px] font-mono font-black px-1.5 min-w-[38px] text-center cursor-pointer ${
                isDark ? 'text-slate-100 hover:text-blue-300' : 'text-slate-800 hover:text-blue-700'
              }`}
              title="Réinitialiser le zoom"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              className={`w-6 h-6 flex items-center justify-center rounded transition cursor-pointer ${
                isDark ? 'hover:bg-slate-700 text-slate-200' : 'hover:bg-white text-slate-700'
              }`}
              title="Zoom avant"
              aria-label="Zoom avant"
            >
              <Plus className="w-3 h-3 stroke-[2.5]" />
            </button>
          </div>

          {onExportWord && (
            <button
              type="button"
              onClick={onExportWord}
              disabled={exportingWord}
              className="h-7 px-2.5 flex items-center gap-1.5 rounded-lg bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-[11px] font-bold shadow-2xs disabled:opacity-50 transition cursor-pointer shrink-0"
              title="Télécharger en document Word (.docx)"
            >
              {exportingWord ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WordFileIcon className="w-3.5 h-3.5 shrink-0" />}
              <span className="hidden sm:inline">Word</span>
            </button>
          )}

          {onExportPdf && (
            <button
              type="button"
              onClick={onExportPdf}
              disabled={exportingPdf}
              className="h-7 px-2.5 flex items-center gap-1.5 rounded-lg bg-[#B91C1C] hover:bg-[#DC2626] text-white text-[11px] font-bold shadow-2xs disabled:opacity-50 transition cursor-pointer shrink-0"
              title="Télécharger en PDF"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PdfFileIcon className="w-3.5 h-3.5 shrink-0" />}
              <span>{exportingPdf ? 'Export…' : pdfButtonLabel || 'PDF'}</span>
            </button>
          )}

          {onPrint && (
            <button
              type="button"
              onClick={onPrint}
              className={`w-7 h-7 flex items-center justify-center rounded-lg border transition cursor-pointer shrink-0 ${btnBase}`}
              title="Imprimer"
              aria-label="Imprimer"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          )}

          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              className={`w-7 h-7 flex items-center justify-center rounded-lg border transition cursor-pointer shrink-0 ${
                isExpanded
                  ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-500'
                  : 'bg-[#101827] hover:bg-[#1e293b] text-white border-slate-700'
              }`}
              title={isExpanded ? 'Réduire' : 'Plein écran document'}
              aria-label={isExpanded ? 'Réduire' : 'Agrandir'}
            >
              {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </header>

      {/* ===================================================================== */}
      {/* 2. RUBAN D'OUTILS MICROSOFT WORD (EXACT STYLE MENU MOYENNE)           */}
      {/* ===================================================================== */}
      {isViewingOriginal ? (
        <div
          className={`border-b px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
            isDark
              ? 'bg-amber-950/30 border-amber-700/40 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              Vous consultez l’<strong>Original intact</strong> (lecture seule). Passez sur{' '}
              <strong>Version modifiée</strong> (à gauche) pour éditer comme dans Word.
            </span>
          </span>
          {onSwitchToModified && (
            <button
              type="button"
              onClick={onSwitchToModified}
              className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] cursor-pointer shrink-0"
            >
              Modifier (Version modifiée)
            </button>
          )}
        </div>
      ) : (
        <section
          ref={pickerWrapRef}
          className={`border-b px-2 sm:px-3 py-1.5 flex items-center gap-2 sm:gap-3 overflow-x-auto scrollbar-none relative ${ribbonCls}`}
        >
          {/* GROUPE 1 : HISTORIQUE */}
          {(onUndo || onRedo) && (
            <div className={`flex flex-col items-center pr-2.5 border-r shrink-0 ${dividerCls}`}>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${btnBase}`}
                  title="Annuler (Ctrl+Z)"
                  aria-label="Annuler"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${btnBase}`}
                  title="Rétablir (Ctrl+Y)"
                  aria-label="Rétablir"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className={`text-[9px] font-semibold mt-0.5 ${groupLabelCls}`}>Historique</span>
            </div>
          )}

          {/* GROUPE 2 : POLICE & COULEURS (EXACT MENU MOYENNE / WORD) */}
          <div className={`flex flex-col items-center pr-2.5 border-r shrink-0 ${dividerCls}`}>
            <div className="flex items-center gap-1">
              <select
                value={formatState.fontFamily}
                onChange={(e) => onFormatChange({ fontFamily: e.target.value })}
                disabled={!formatEnabled}
                className={`h-6 px-1.5 text-[11px] font-semibold border rounded outline-none disabled:opacity-45 cursor-pointer ${btnBase}`}
                title="Police d'écriture"
              >
                {WORD_FONT_FAMILIES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>

              <select
                value={formatState.fontSize}
                onChange={(e) => onFormatChange({ fontSize: Number(e.target.value) })}
                disabled={!formatEnabled}
                className={`h-6 w-12 px-1 text-[11px] font-semibold border rounded outline-none disabled:opacity-45 cursor-pointer ${btnBase}`}
                title="Taille de police"
              >
                {WORD_FONT_SIZES.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!formatEnabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onFormatChange({ bold: !formatState.bold })}
                className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${
                  formatState.bold ? btnActive : btnBase
                }`}
                title="Gras (Ctrl+B)"
                aria-label="Gras"
              >
                <Bold className="w-3 h-3 stroke-[2.5]" />
              </button>
              <button
                type="button"
                disabled={!formatEnabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onFormatChange({ italic: !formatState.italic })}
                className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${
                  formatState.italic ? btnActive : btnBase
                }`}
                title="Italique (Ctrl+I)"
                aria-label="Italique"
              >
                <Italic className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={!formatEnabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onFormatChange({ underline: !formatState.underline })}
                className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${
                  formatState.underline ? btnActive : btnBase
                }`}
                title="Souligné (Ctrl+U)"
                aria-label="Souligné"
              >
                <Underline className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={!formatEnabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onFormatChange({ strikethrough: !formatState.strikethrough })}
                className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${
                  formatState.strikethrough ? btnActive : btnBase
                }`}
                title="Barré"
                aria-label="Barré"
              >
                <Strikethrough className="w-3 h-3" />
              </button>

              {/* Couleur de fond / surlignage */}
              <div className="relative">
                <button
                  type="button"
                  disabled={!formatEnabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setOpenPicker((p) => (p === 'bg' ? null : 'bg'))}
                  className={`h-6 px-1.5 flex items-center gap-1 rounded border transition cursor-pointer disabled:opacity-35 ${btnBase}`}
                  title="Surlignage / Couleur de fond"
                >
                  <PaintBucket className="w-3 h-3" />
                  <span
                    className="w-2.5 h-2.5 rounded-xs border border-slate-400"
                    style={{
                      backgroundColor:
                        formatState.bgColor && formatState.bgColor !== 'transparent'
                          ? formatState.bgColor
                          : '#FEF08A',
                    }}
                  />
                </button>
                {openPicker === 'bg' && (
                  <div
                    className={`fixed sm:absolute left-2 sm:left-0 top-auto mt-1.5 z-50 p-2 rounded-lg border shadow-xl grid grid-cols-5 gap-1.5 w-[156px] ${
                      isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  >
                    {BG_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onFormatChange({ bgColor: c });
                          setOpenPicker(null);
                        }}
                        title={c === 'transparent' ? 'Aucun fond' : c}
                        className="w-6 h-6 rounded border border-slate-300 hover:scale-110 transition cursor-pointer flex items-center justify-center text-[10px] font-bold text-slate-500"
                        style={{ backgroundColor: c === 'transparent' ? '#ffffff' : c }}
                      >
                        {c === 'transparent' ? '×' : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Couleur du texte (A souligné) */}
              <div className="relative">
                <button
                  type="button"
                  disabled={!formatEnabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setOpenPicker((p) => (p === 'text' ? null : 'text'))}
                  className={`h-6 px-1.5 flex items-center justify-center rounded border font-black text-[11px] transition cursor-pointer disabled:opacity-35 ${btnBase}`}
                  title="Couleur du texte"
                >
                  <span
                    className="underline decoration-2"
                    style={{ color: formatState.color || '#0F172A' }}
                  >
                    A
                  </span>
                </button>
                {openPicker === 'text' && (
                  <div
                    className={`fixed sm:absolute left-2 sm:left-0 top-auto mt-1.5 z-50 p-2 rounded-lg border shadow-xl grid grid-cols-5 gap-1.5 w-[156px] ${
                      isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  >
                    {TEXT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onFormatChange({ color: c });
                          setOpenPicker(null);
                        }}
                        title={c}
                        className="w-6 h-6 rounded border border-slate-300 hover:scale-110 transition cursor-pointer"
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
            <span className={`text-[9px] font-semibold mt-0.5 ${groupLabelCls}`}>
              Police & Couleurs
            </span>
          </div>

          {/* GROUPE 3 : ALIGNEMENT */}
          <div className={`flex flex-col items-center pr-2.5 border-r shrink-0 ${dividerCls}`}>
            <div className="flex items-center gap-1">
              {(
                [
                  ['left', AlignLeft, 'Aligner à gauche'],
                  ['center', AlignCenter, 'Centrer'],
                  ['right', AlignRight, 'Aligner à droite'],
                  ['justify', AlignJustify, 'Justifier'],
                ] as const
              ).map(([al, Icon, label]) => (
                <button
                  key={al}
                  type="button"
                  disabled={!formatEnabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onFormatChange({ align: al })}
                  className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${
                    formatState.align === al ? btnActive : btnBase
                  }`}
                  title={label}
                  aria-label={label}
                >
                  <Icon className="w-3 h-3" />
                </button>
              ))}
              {onClearFormat && (
                <button
                  type="button"
                  disabled={!formatEnabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onClearFormat}
                  className={`w-6 h-6 flex items-center justify-center rounded border transition cursor-pointer disabled:opacity-35 ${btnBase}`}
                  title="Effacer la mise en forme"
                  aria-label="Effacer la mise en forme"
                >
                  <RemoveFormatting className="w-3 h-3" />
                </button>
              )}
            </div>
            <span className={`text-[9px] font-semibold mt-0.5 ${groupLabelCls}`}>Alignement</span>
          </div>

          {/* GROUPE 4 : INSERTION (TEXTE, IMAGE, TABLEAU, PAGE) */}
          {canInsert && (onInsertText || onInsertImage || onInsertTable || onInsertPage) && (
            <div className={`flex flex-col items-center pr-2.5 border-r shrink-0 ${dividerCls}`}>
              <div className="flex items-center gap-1">
                {onInsertText && (
                  <button
                    type="button"
                    onClick={onInsertText}
                    className={`h-6 px-2 flex items-center gap-1 rounded border text-[11px] font-bold transition cursor-pointer ${btnBase}`}
                    title="Ajouter un paragraphe de texte sur la page"
                  >
                    <Type className="w-3 h-3 text-blue-600" />
                    <span>Texte</span>
                  </button>
                )}
                {onInsertImage && (
                  <button
                    type="button"
                    onClick={onInsertImage}
                    className={`h-6 px-2 flex items-center gap-1 rounded border text-[11px] font-bold transition cursor-pointer ${btnBase}`}
                    title="Insérer une image (ou Ctrl+V)"
                  >
                    <ImagePlus className="w-3 h-3 text-emerald-600" />
                    <span>Image</span>
                  </button>
                )}
                {onInsertTable && (
                  <button
                    type="button"
                    onClick={onInsertTable}
                    className={`h-6 px-2 flex items-center gap-1 rounded border text-[11px] font-bold transition cursor-pointer ${btnBase}`}
                    title="Insérer un tableau structuré"
                  >
                    <Table2 className="w-3 h-3 text-indigo-600" />
                    <span>Tableau</span>
                  </button>
                )}
                {onInsertPage && (
                  <button
                    type="button"
                    onClick={onInsertPage}
                    className={`h-6 px-2 flex items-center gap-1 rounded border text-[11px] font-bold transition cursor-pointer ${btnBase}`}
                    title="Insérer une nouvelle page après celle-ci"
                  >
                    <FilePlus2 className="w-3 h-3 text-amber-600" />
                    <span>+ Page</span>
                  </button>
                )}
                {onInsertCover && (
                  <button
                    type="button"
                    onClick={onInsertCover}
                    className={`h-6 px-2 hidden xl:flex items-center gap-1 rounded border text-[11px] font-bold transition cursor-pointer ${btnBase}`}
                    title="Ajouter une page de garde devant le document"
                  >
                    <span>Garde</span>
                  </button>
                )}
                {canDeleteSelected && onDeleteSelected && (
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    className="h-6 px-2 flex items-center gap-1 rounded border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold transition cursor-pointer"
                    title="Supprimer l'élément sélectionné"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Supprimer</span>
                  </button>
                )}
              </div>
              <span className={`text-[9px] font-semibold mt-0.5 ${groupLabelCls}`}>Insertion</span>
            </div>
          )}

          {/* GROUPE 5 : NAVIGATION & RECHERCHE (PDF) */}
          {showPageNav && (
            <div className="flex flex-col items-center shrink-0">
              <div className="flex items-center gap-1.5">
                <div className={`flex items-center border rounded h-6 ${btnBase}`}>
                  <button
                    type="button"
                    onClick={onPrevPage}
                    disabled={currentPage <= 1}
                    className="px-1 h-full disabled:opacity-30 cursor-pointer"
                    aria-label="Page précédente"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = parseInt(pageDraft, 10);
                      if (!Number.isNaN(n) && onJumpPage) onJumpPage(n);
                      else setPageDraft(String(currentPage));
                    }}
                    className={`flex items-center px-1 border-x text-[11px] ${dividerCls}`}
                  >
                    <input
                      type="text"
                      inputMode="numeric"
                      value={pageDraft}
                      onChange={(e) => setPageDraft(e.target.value)}
                      className="w-6 text-center font-mono font-bold bg-transparent focus:outline-none"
                    />
                    <span className="font-mono opacity-60 pr-0.5">/{totalPages}</span>
                  </form>
                  <button
                    type="button"
                    onClick={onNextPage}
                    disabled={currentPage >= totalPages}
                    className="px-1 h-full disabled:opacity-30 cursor-pointer"
                    aria-label="Page suivante"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {onSearchQueryChange && onSearchSubmit && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onSearchSubmit();
                    }}
                    className="flex items-center gap-1"
                  >
                    <div className="relative">
                      <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchQueryChange(e.target.value)}
                        placeholder="Rechercher…"
                        className={`h-6 w-28 sm:w-36 pl-6 pr-5 text-[11px] rounded border focus:outline-none focus:border-blue-500 ${btnBase}`}
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => onSearchQueryChange('')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {searchStatusText && (
                      <div className="flex items-center gap-0.5 text-[10px] font-mono">
                        <span>{searchStatusText}</span>
                        {onSearchPrev && (
                          <button type="button" onClick={onSearchPrev} className="p-0.5 cursor-pointer">
                            <ChevronLeft className="w-3 h-3" />
                          </button>
                        )}
                        {onSearchNext && (
                          <button type="button" onClick={onSearchNext} className="p-0.5 cursor-pointer">
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </form>
                )}

                {onViewModeChange && (
                  <div className={`hidden xl:flex items-center border rounded h-6 overflow-hidden ${dividerCls}`}>
                    <button
                      type="button"
                      onClick={() => onViewModeChange('single')}
                      className={`px-2 h-full text-[10.5px] font-bold cursor-pointer ${
                        viewMode === 'single' ? btnActive : btnBase
                      }`}
                    >
                      Page
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewModeChange('continuous')}
                      className={`px-2 h-full text-[10.5px] font-bold border-l cursor-pointer ${dividerCls} ${
                        viewMode === 'continuous' ? btnActive : btnBase
                      }`}
                    >
                      Continu
                    </button>
                  </div>
                )}

                {onToggleNotes && (
                  <button
                    type="button"
                    onClick={onToggleNotes}
                    className={`h-6 px-2 flex items-center gap-1 rounded border text-[11px] font-bold transition cursor-pointer ${
                      notesActive ? btnActive : btnBase
                    }`}
                    title="Notes de révision"
                  >
                    <MessageSquarePlus className="w-3 h-3" />
                    <span className="hidden sm:inline">Notes{notesCount > 0 ? ` (${notesCount})` : ''}</span>
                  </button>
                )}
              </div>
              <span className={`text-[9px] font-semibold mt-0.5 ${groupLabelCls}`}>
                Pages & Recherche
              </span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
