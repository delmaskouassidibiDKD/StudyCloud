import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FolderInput,
  FolderPlus,
  Home,
  LayoutGrid,
  List,
  Loader2,
  MoreVertical,
  RotateCcw,
  Search,
  Share2,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DriveProFileIcon, DriveProFolderIcon } from './DriveProFileIcons';
import { DriveProStyledFolderIcon } from './DriveProFolderCustomizer';
import {
  DriveProBreadcrumb,
  DriveProCategory,
  DriveProFile,
  DriveProFolder,
  DriveProSortBy,
  DriveProSortDir,
  DriveProTypeFilter,
  DriveProViewMode,
  formatDriveBytes,
  formatDriveDate,
} from './types';

export interface DriveProDateRange {
  preset: 'all' | 'today' | '7d' | '30d' | 'year' | 'custom';
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

interface DriveProFilesSectionProps {
  title: string;
  totalCount: number;
  scope: 'files' | 'favorites' | 'trash';
  category: DriveProCategory;
  currentFolderRole: 'owner' | 'editor' | 'viewer';
  canWrite: boolean;
  canBatchShare: boolean;
  canBatchModify: boolean;
  breadcrumbs: DriveProBreadcrumb[];
  folders: DriveProFolder[];
  files: DriveProFile[];
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  errorMsg: string | null;
  viewMode: DriveProViewMode;
  cardScale?: number;
  onChangeViewMode: (m: DriveProViewMode) => void;
  typeFilter: DriveProTypeFilter;
  onChangeTypeFilter: (t: DriveProTypeFilter) => void;
  dateRange: DriveProDateRange;
  onChangeDateRange: (r: DriveProDateRange) => void;
  sortBy: DriveProSortBy;
  sortDir: DriveProSortDir;
  onChangeSort: (by: DriveProSortBy, dir: DriveProSortDir) => void;
  localSearch: string;
  onChangeLocalSearch: (q: string) => void;
  selectedKeys: Set<string>;
  onToggleSelect: (type: 'file' | 'folder', id: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onResetToRoot: () => void;
  onOpenFolder: (folderId: string | null) => void;
  onPreviewFile: (file: DriveProFile) => void;
  onDownloadFile: (file: DriveProFile) => void;
  onOpenContextMenu: (
    e: React.MouseEvent,
    item: { type: 'folder'; data: DriveProFolder } | { type: 'file'; data: DriveProFile }
  ) => void;
  onToggleFavorite: (type: 'file' | 'folder', id: string) => void;
  onRestoreItem: (type: 'file' | 'folder', id: string) => void;
  onPermanentDeleteItem: (type: 'file' | 'folder', id: string, name: string) => void;
  onEmptyTrash: () => void;
  onBatchMove: () => void;
  onBatchDownload: () => void;
  onBatchShare: () => void;
  onBatchFavorite: () => void;
  onBatchTrash: () => void;
  onBatchRestore: () => void;
  onBatchPermanentDelete: () => void;
  onNewFolder: () => void;
  onUploadClick: () => void;
  onLoadMore: () => void;
  onRetry: () => void;
  lang: 'fr' | 'en';
}

const TYPE_OPTIONS: Array<{ value: DriveProTypeFilter; labelFr: string; labelEn: string }> = [
  { value: 'all', labelFr: 'Tous les types', labelEn: 'All Types' },
  { value: 'pdf', labelFr: 'PDF', labelEn: 'PDF' },
  { value: 'doc', labelFr: 'DOC / DOCX', labelEn: 'DOC / DOCX' },
  { value: 'xls', labelFr: 'XLS / XLSX / CSV', labelEn: 'XLS / XLSX / CSV' },
  { value: 'ppt', labelFr: 'PPT / PPTX', labelEn: 'PPT / PPTX' },
  { value: 'image', labelFr: 'Images', labelEn: 'Images' },
  { value: 'video', labelFr: 'Vidéo', labelEn: 'Video' },
  { value: 'audio', labelFr: 'Audio', labelEn: 'Audio' },
  { value: 'archive', labelFr: 'Archives (ZIP)', labelEn: 'Archives (ZIP)' },
  { value: 'text', labelFr: 'Texte / Code', labelEn: 'Text / Code' },
  { value: 'other', labelFr: 'Autres', labelEn: 'Other' },
];

function formatDateRangeLabel(range: DriveProDateRange, lang: 'fr' | 'en'): string {
  if (range.preset === 'all') return lang === 'fr' ? 'Toutes dates' : 'All dates';
  if (range.preset === 'today') return lang === 'fr' ? 'Aujourd’hui' : 'Today';
  if (range.preset === '7d') return lang === 'fr' ? '7 derniers jours' : 'Last 7 days';
  if (range.preset === '30d') return lang === 'fr' ? '30 derniers jours' : 'Last 30 days';
  if (range.preset === 'year') return lang === 'fr' ? 'Cette année' : 'This year';
  const fmt = (iso: string) => {
    if (!iso) return '…';
    const [y, m, d] = iso.split('-');
    return `${d}.${m}.${(y || '').slice(-2)}`;
  };
  return `${fmt(range.from)} / ${fmt(range.to)}`;
}

export const DriveProFilesSection: React.FC<DriveProFilesSectionProps> = ({
  title,
  totalCount,
  scope,
  category,
  currentFolderRole,
  canWrite,
  canBatchShare,
  canBatchModify,
  breadcrumbs,
  folders,
  files,
  isLoading,
  isLoadingMore,
  hasMore,
  errorMsg,
  viewMode,
  cardScale = 100,
  onChangeViewMode,
  typeFilter,
  onChangeTypeFilter,
  dateRange,
  onChangeDateRange,
  sortBy,
  sortDir,
  onChangeSort,
  localSearch,
  onChangeLocalSearch,
  selectedKeys,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onResetToRoot,
  onOpenFolder,
  onPreviewFile,
  onDownloadFile,
  onOpenContextMenu,
  onToggleFavorite,
  onRestoreItem,
  onPermanentDeleteItem,
  onEmptyTrash,
  onBatchMove,
  onBatchDownload,
  onBatchShare,
  onBatchFavorite,
  onBatchTrash,
  onBatchRestore,
  onBatchPermanentDelete,
  onNewFolder,
  onUploadClick,
  onLoadMore,
  onRetry,
  lang,
}) => {
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(dateRange.from);
  const [customTo, setCustomTo] = useState(dateRange.to);

  const dateMenuRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCustomFrom(dateRange.from);
    setCustomTo(dateRange.to);
  }, [dateRange.from, dateRange.to]);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (dateMenuRef.current && !dateMenuRef.current.contains(ev.target as Node)) {
        setDateMenuOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(ev.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selectedCount = selectedKeys.size;
  const totalVisibleItems = folders.length + files.length;

  // Échelle d'affichage des cartes bornée [50% .. 100%] (desktop & mobile)
  const clampedScale = Math.min(100, Math.max(50, Math.round(Number(cardScale) || 100)));
  const scaleRatio = clampedScale / 100;
  const gridIconSize = Math.round(24 + (scaleRatio - 0.5) * 44); // 24px à 50% -> 46px à 100%
  const listIconSize = Math.round(18 + (scaleRatio - 0.5) * 12); // 18px à 50% -> 24px à 100%
  const isCompactCard = clampedScale <= 65;
  const isMediumCard = clampedScale > 65 && clampedScale < 85;
  // Sur téléphone : toujours 2 fichiers/dossiers côte à côte (et 3 en mode très compact <= 60%)
  const gridColsClass =
    clampedScale <= 60
      ? 'grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8 gap-2 sm:gap-2.5'
      : clampedScale <= 75
      ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-2.5 sm:gap-3'
      : clampedScale <= 88
      ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3.5'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4';
  const cardTopBarClass = isCompactCard
    ? 'flex items-center justify-between px-2 pt-1.5'
    : isMediumCard
    ? 'flex items-center justify-between px-2.5 pt-2'
    : 'flex items-center justify-between px-2.5 sm:px-3 pt-2 sm:pt-2.5';
  const cardBodyClass = isCompactCard
    ? 'flex flex-col items-center px-2 pt-1 pb-2 min-w-0'
    : isMediumCard
    ? 'flex flex-col items-center px-2.5 pt-1.5 pb-2.5 min-w-0'
    : 'flex flex-col items-center px-2.5 sm:px-3 pt-1.5 pb-3 sm:pb-3.5 min-w-0';
  const cardIconMarginClass = isCompactCard ? 'mb-1.5' : isMediumCard ? 'mb-2' : 'mb-2.5 sm:mb-3';
  const cardTitleClass = isCompactCard
    ? 'text-[10.5px] sm:text-[11px] font-medium text-[#E7EDF2] text-center truncate whitespace-nowrap w-full block leading-tight'
    : isMediumCard
    ? 'text-[11.5px] sm:text-[12px] font-medium text-[#E7EDF2] text-center truncate whitespace-nowrap w-full block leading-tight'
    : 'text-[12px] sm:text-[12.5px] font-medium text-[#E7EDF2] text-center truncate whitespace-nowrap w-full block leading-tight';
  const cardFooterClass = isCompactCard
    ? 'flex items-center justify-between gap-1 px-2 py-1.5 border-t border-[#293746]/80 text-[9.5px] text-[#7E94A6]'
    : isMediumCard
    ? 'flex items-center justify-between gap-1 px-2.5 py-1.5 border-t border-[#293746]/80 text-[10px] sm:text-[10.5px] text-[#7E94A6]'
    : 'flex items-center justify-between gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 border-t border-[#293746]/80 text-[10px] sm:text-[11px] text-[#7E94A6]';
  const listCellPadClass = isCompactCard ? 'py-1.5' : isMediumCard ? 'py-2' : 'py-2.5';

  const isSelected = (type: 'file' | 'folder', id: string) => selectedKeys.has(`${type}:${id}`);

  const applyDatePreset = (preset: DriveProDateRange['preset']) => {
    onChangeDateRange({ preset, from: '', to: '' });
    setDateMenuOpen(false);
  };

  const applyCustomDate = () => {
    if (!customFrom && !customTo) {
      applyDatePreset('all');
      return;
    }
    onChangeDateRange({ preset: 'custom', from: customFrom, to: customTo });
    setDateMenuOpen(false);
  };

  return (
    <div className="flex flex-col min-w-0 w-full">
      {/* ================================================================= */}
      {/* EN-TÊTE : Titre + Compteur + Fil d'Ariane + Bascule Grille/Liste */}
      {/* ================================================================= */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-[22px] font-semibold tracking-tight text-[#E7EDF2] leading-tight">
              {title}
            </h1>
            <span className="text-[15px] font-normal text-[#7E94A6]">({totalCount})</span>
            {scope === 'files' && currentFolderRole !== 'owner' && (
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                  currentFolderRole === 'editor'
                    ? 'bg-[#18C76A]/15 border-[#18C76A]/30 text-[#18C76A]'
                    : 'bg-[#29B8D7]/15 border-[#29B8D7]/30 text-[#29B8D7]'
                }`}
              >
                {currentFolderRole === 'editor' ? 'Partagé · Éditeur' : 'Partagé · Lecture seule'}
              </span>
            )}
          </div>

          {/* Fil d'Ariane cliquable sans doublon */}
          <nav aria-label="Fil d'Ariane" className="flex items-center flex-wrap gap-1.5 mt-1.5 text-[12px] text-[#7E94A6]">
            <button
              type="button"
              onClick={onResetToRoot}
              className="inline-flex items-center gap-1 hover:text-[#E7EDF2] transition-colors cursor-pointer"
              title="Racine Mes fichiers"
            >
              <Home className="w-3.5 h-3.5" />
            </button>
            <ChevronRight className="w-3 h-3 text-[#526778]" />
            <button
              type="button"
              onClick={onResetToRoot}
              className={`transition-colors cursor-pointer ${
                scope === 'files' && breadcrumbs.length === 0 && category === 'files'
                  ? 'text-[#E7EDF2] font-medium'
                  : 'hover:text-[#E7EDF2]'
              }`}
            >
              {scope === 'trash'
                ? 'Corbeille'
                : scope === 'favorites'
                ? 'Favoris'
                : 'Mes fichiers'}
            </button>
            {scope === 'files' && breadcrumbs.length === 0 && category !== 'files' && (
              <>
                <ChevronRight className="w-3 h-3 text-[#526778]" />
                <span className="text-[#E7EDF2] font-medium">{title}</span>
              </>
            )}
            {scope === 'files' &&
              breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={crumb.id}>
                    <ChevronRight className="w-3 h-3 text-[#526778]" />
                    <button
                      type="button"
                      onClick={() => !isLast && onOpenFolder(crumb.id)}
                      className={`truncate max-w-[180px] transition-colors ${
                        isLast
                          ? 'text-[#E7EDF2] font-medium cursor-default'
                          : 'hover:text-[#E7EDF2] cursor-pointer'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                );
              })}
          </nav>
        </div>

        {/* Actions droites : Nouveau dossier / Vider corbeille + Bascule Grille / Liste */}
        <div className="flex items-center gap-2 shrink-0">
          {scope === 'trash' && totalVisibleItems > 0 && (
            <button
              type="button"
              onClick={onEmptyTrash}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#E85E55]/15 hover:bg-[#E85E55]/25 border border-[#E85E55]/40 text-[#FCA5A5] text-[12px] font-medium transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Vider la corbeille</span>
            </button>
          )}
          {scope === 'files' && canWrite && (
            <button
              type="button"
              onClick={onNewFolder}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[#E7EDF2] text-[12px] font-medium transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#F4B94F]" />
              <span className="hidden sm:inline">Nouveau dossier</span>
            </button>
          )}

          {/* Boutons Grille / Liste (identiques à la capture) */}
          <div className="inline-flex items-center rounded-md bg-[#18222D] border border-[#293746] p-0.5">
            <button
              type="button"
              onClick={() => onChangeViewMode('grid')}
              aria-label={lang === 'fr' ? 'Vue grille' : 'Grid view'}
              title={lang === 'fr' ? 'Vue grille' : 'Grid view'}
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-[#293746] text-[#E7EDF2]'
                  : 'text-[#7E94A6] hover:text-[#E7EDF2]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('list')}
              aria-label={lang === 'fr' ? 'Vue liste' : 'List view'}
              title={lang === 'fr' ? 'Vue liste' : 'List view'}
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[#293746] text-[#E7EDF2]'
                  : 'text-[#7E94A6] hover:text-[#E7EDF2]'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* BARRE DE FILTRES : Période | Type | Tri | Recherche locale        */}
      {/* ================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-4 mb-5 border-b border-[#243440]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Filtre Date Range */}
          <div ref={dateMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setDateMenuOpen((v) => !v)}
              className={`inline-flex items-center gap-2 h-9 px-3 rounded-md border text-[12.5px] transition-colors cursor-pointer ${
                dateRange.preset !== 'all'
                  ? 'bg-[#D96B27]/15 border-[#E37835]/50 text-[#E7EDF2]'
                  : 'bg-[#18222D] border-[#293746] text-[#C6D4DF] hover:border-[#3A4F60]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 text-[#7E94A6]" />
              <span>{formatDateRangeLabel(dateRange, lang)}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#7E94A6]" />
            </button>

            {dateMenuOpen && (
              <div className="absolute left-0 top-full mt-1.5 z-40 w-64 max-w-[calc(100vw-24px)] rounded-lg bg-[#1B2632] border border-[#293746] shadow-xl p-2.5 text-[12.5px]">
                <div className="grid grid-cols-2 gap-1 mb-2.5">
                  {(
                    [
                      ['all', lang === 'fr' ? 'Toutes dates' : 'All dates'],
                      ['today', lang === 'fr' ? 'Aujourd’hui' : 'Today'],
                      ['7d', lang === 'fr' ? '7 jours' : '7 days'],
                      ['30d', lang === 'fr' ? '30 jours' : '30 days'],
                      ['year', lang === 'fr' ? 'Cette année' : 'This year'],
                    ] as const
                  ).map(([key, lbl]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyDatePreset(key)}
                      className={`px-2.5 py-1.5 rounded text-left transition-colors cursor-pointer ${
                        dateRange.preset === key
                          ? 'bg-[#D96B27] text-white font-medium'
                          : 'text-[#C6D4DF] hover:bg-[#2A3B49]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="border-t border-[#293746] pt-2.5 space-y-2">
                  <div className="text-[11px] font-medium text-[#7E94A6] uppercase tracking-wider">
                    {lang === 'fr' ? 'Plage personnalisée' : 'Custom range'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="w-full h-8 px-2 rounded bg-[#141E27] border border-[#293746] text-[11.5px] text-[#E7EDF2] outline-none focus:border-[#E37835]"
                    />
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="w-full h-8 px-2 rounded bg-[#141E27] border border-[#293746] text-[11.5px] text-[#E7EDF2] outline-none focus:border-[#E37835]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={applyCustomDate}
                    className="w-full h-8 rounded bg-[#D96B27] hover:bg-[#E37835] text-white text-[12px] font-medium transition-colors cursor-pointer"
                  >
                    {lang === 'fr' ? 'Appliquer' : 'Apply'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Filtre Type de fichier */}
          <div className="relative">
            <select
              value={typeFilter}
              onChange={(e) => onChangeTypeFilter(e.target.value as DriveProTypeFilter)}
              aria-label={lang === 'fr' ? 'Filtrer par type' : 'Filter by type'}
              className={`appearance-none h-9 pl-3 pr-8 rounded-md border text-[12.5px] outline-none transition-colors cursor-pointer ${
                typeFilter !== 'all'
                  ? 'bg-[#D96B27]/15 border-[#E37835]/50 text-[#E7EDF2]'
                  : 'bg-[#18222D] border-[#293746] text-[#C6D4DF] hover:border-[#3A4F60]'
              }`}
            >
              {TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[#1B2632] text-[#E7EDF2]">
                  {lang === 'fr' ? opt.labelFr : opt.labelEn}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[#7E94A6] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>

          {/* Tri */}
          <div ref={sortMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setSortMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-[#18222D] border border-[#293746] hover:border-[#3A4F60] text-[12.5px] text-[#C6D4DF] transition-colors cursor-pointer"
              title={lang === 'fr' ? 'Trier' : 'Sort'}
            >
              <ArrowDownUp className="w-3.5 h-3.5 text-[#7E94A6]" />
              <span className="hidden sm:inline">
                {sortBy === 'name'
                  ? lang === 'fr'
                    ? 'Nom'
                    : 'Name'
                  : sortBy === 'size'
                  ? lang === 'fr'
                    ? 'Taille'
                    : 'Size'
                  : sortBy === 'type'
                  ? 'Type'
                  : lang === 'fr'
                  ? 'Date'
                  : 'Date'}
              </span>
            </button>
            {sortMenuOpen && (
              <div className="absolute right-0 sm:left-0 sm:right-auto top-full mt-1.5 z-40 w-44 rounded-lg bg-[#1B2632] border border-[#293746] shadow-xl py-1 text-[12.5px]">
                {(
                  [
                    ['updated_at', lang === 'fr' ? 'Dernière modification' : 'Last modified'],
                    ['name', lang === 'fr' ? 'Nom' : 'Name'],
                    ['size', lang === 'fr' ? 'Taille' : 'Size'],
                    ['type', lang === 'fr' ? 'Type' : 'Type'],
                  ] as const
                ).map(([col, lbl]) => {
                  const active = sortBy === col;
                  return (
                    <button
                      key={col}
                      type="button"
                      onClick={() => {
                        onChangeSort(col, active && sortDir === 'desc' ? 'asc' : 'desc');
                        setSortMenuOpen(false);
                      }}
                      className={`w-full px-3 py-1.5 flex items-center justify-between text-left transition-colors cursor-pointer ${
                        active ? 'text-[#E7EDF2] bg-[#263744] font-medium' : 'text-[#9AAAB6] hover:bg-[#263744]'
                      }`}
                    >
                      <span>{lbl}</span>
                      {active && (
                        <span className="text-[11px] text-[#29B8D7]">
                          {col === 'size'
                            ? sortDir === 'asc'
                              ? '↑ Petit'
                              : '↓ Grand'
                            : col === 'updated_at'
                            ? sortDir === 'asc'
                              ? '↑ Ancien'
                              : '↓ Récent'
                            : sortDir === 'asc'
                            ? 'A→Z'
                            : 'Z→A'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Recherche locale « Search files » (identique à la capture) */}
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#7E94A6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => onChangeLocalSearch(e.target.value)}
            placeholder={lang === 'fr' ? 'Rechercher un fichier' : 'Search files'}
            aria-label={lang === 'fr' ? 'Rechercher dans ce dossier' : 'Search files'}
            className="w-full h-9 pl-8 pr-8 rounded-md bg-[#18222D] border border-[#293746] focus:border-[#E37835] text-[12.5px] text-[#E7EDF2] placeholder-[#6C8090] outline-none transition-colors"
          />
          {localSearch && (
            <button
              type="button"
              onClick={() => onChangeLocalSearch('')}
              aria-label={lang === 'fr' ? 'Effacer la recherche' : 'Clear search'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* BARRE D'ACTIONS MULTI-SÉLECTION                                   */}
      {/* ================================================================= */}
      {selectedCount > 0 && (
        <div className="mb-5 px-3.5 py-2.5 rounded-lg bg-[#1B2632] border border-[#E37835]/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-[12.5px]">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-[#D96B27] text-white font-semibold text-[11.5px]">
              {selectedCount}
            </span>
            <span className="text-[#E7EDF2] font-medium">
              {lang === 'fr' ? 'élément(s) sélectionné(s)' : 'item(s) selected'}
            </span>
            <button
              type="button"
              onClick={selectedCount === totalVisibleItems ? onClearSelection : onSelectAll}
              className="text-[#29B8D7] hover:underline text-[12px] cursor-pointer"
            >
              {selectedCount === totalVisibleItems
                ? lang === 'fr'
                  ? 'Tout désélectionner'
                  : 'Deselect all'
                : lang === 'fr'
                ? 'Tout sélectionner'
                : 'Select all'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {scope === 'trash' ? (
              <>
                <button
                  type="button"
                  onClick={onBatchRestore}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#1F2C39] hover:bg-[#2B3D4B] border border-[#293746] text-[12px] text-[#29B8D7] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restaurer</span>
                </button>
                <button
                  type="button"
                  onClick={onBatchPermanentDelete}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#E85E55]/15 hover:bg-[#E85E55]/25 border border-[#E85E55]/35 text-[12px] text-[#FCA5A5] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Supprimer définitivement</span>
                </button>
              </>
            ) : (
              <>
                {canBatchModify && (
                  <button
                    type="button"
                    onClick={onBatchMove}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#1F2C39] hover:bg-[#2B3D4B] border border-[#293746] text-[12px] text-[#E7EDF2] cursor-pointer"
                  >
                    <FolderInput className="w-3.5 h-3.5 text-[#9AAAB6]" />
                    <span>Déplacer</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onBatchDownload}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#1F2C39] hover:bg-[#2B3D4B] border border-[#293746] text-[12px] text-[#E7EDF2] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#29B8D7]" />
                  <span>Télécharger</span>
                </button>
                {canBatchShare && (
                  <button
                    type="button"
                    onClick={onBatchShare}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#1F2C39] hover:bg-[#2B3D4B] border border-[#293746] text-[12px] text-[#E7EDF2] cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#18C76A]" />
                    <span>Partager</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onBatchFavorite}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#1F2C39] hover:bg-[#2B3B4B] border border-[#293746] text-[12px] text-[#E7EDF2] cursor-pointer"
                >
                  <Star className="w-3.5 h-3.5 text-[#F4B94F]" />
                  <span>{scope === 'favorites' ? 'Retirer des favoris' : 'Favoris'}</span>
                </button>
                {canBatchModify && (
                  <button
                    type="button"
                    onClick={onBatchTrash}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#E85E55]/15 hover:bg-[#E85E55]/25 border border-[#E85E55]/35 text-[12px] text-[#FCA5A5] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Supprimer</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Fermer la sélection"
              className="p-1.5 rounded text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ÉTATS ERREUR / CHARGEMENT / VIDE                                  */}
      {/* ================================================================= */}
      {errorMsg && (
        <div className="mb-5 p-4 rounded-lg bg-[#E85E55]/12 border border-[#E85E55]/35 flex items-center justify-between gap-3">
          <p className="text-[13px] text-[#FCA5A5]">{errorMsg}</p>
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded bg-[#1F2C39] hover:bg-[#2B3D4B] text-[12px] text-[#E7EDF2] border border-[#293746] cursor-pointer shrink-0"
          >
            {lang === 'fr' ? 'Réessayer' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-6">
          <div>
            <div className="h-4 w-20 rounded bg-[#1F2C39] animate-pulse mb-3" />
            <div className={`grid ${gridColsClass}`}>
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-[132px] sm:h-[158px] rounded-lg bg-[#1F2C39]/70 border border-[#293746] animate-pulse" />
              ))}
            </div>
          </div>
          <div>
            <div className="h-4 w-16 rounded bg-[#1F2C39] animate-pulse mb-3" />
            <div className={`grid ${gridColsClass}`}>
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-[136px] sm:h-[164px] rounded-lg bg-[#1F2C39]/70 border border-[#293746] animate-pulse" />
              ))}
            </div>
          </div>
        </div>
      ) : totalVisibleItems === 0 ? (
        <div className="py-16 px-6 rounded-lg bg-[#18222D]/70 border border-[#293746] text-center max-w-lg mx-auto my-6">
          <div className="flex justify-center mb-3 opacity-80">
            <DriveProFolderIcon size={46} />
          </div>
          <h3 className="text-[15px] font-semibold text-[#E7EDF2]">
            {localSearch || typeFilter !== 'all' || dateRange.preset !== 'all'
              ? lang === 'fr'
                ? 'Aucun résultat ne correspond aux filtres'
                : 'No matching files or folders'
              : scope === 'trash'
              ? lang === 'fr'
                ? 'La corbeille est vide'
                : 'Trash is empty'
              : scope === 'favorites'
              ? lang === 'fr'
                ? 'Aucun favori épinglé pour le moment'
                : 'No favorites yet'
              : lang === 'fr'
              ? 'Cet espace est prêt à recevoir vos fichiers'
              : 'This folder is empty'}
          </h3>
          <p className="text-[12.5px] text-[#9AAAB6] mt-1.5">
            {localSearch || typeFilter !== 'all' || dateRange.preset !== 'all'
              ? lang === 'fr'
                ? 'Essayez d’élargir la recherche ou de réinitialiser les filtres.'
                : 'Try clearing your search or filters.'
              : scope === 'files'
              ? lang === 'fr'
                ? 'Glissez-déposez vos documents ici ou utilisez Importer un fichier pour démarrer.'
                : 'Drag and drop files here or click Upload File to get started.'
              : ''}
          </p>
          {scope === 'files' && canWrite && !localSearch && typeFilter === 'all' && dateRange.preset === 'all' && (
            <div className="flex items-center justify-center gap-2.5 mt-5">
              <button
                type="button"
                onClick={onUploadClick}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12.5px] font-medium transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Importer un fichier</span>
              </button>
              <button
                type="button"
                onClick={onNewFolder}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#1F2C39] hover:bg-[#2B3D4B] border border-[#293746] text-[#E7EDF2] text-[12.5px] font-medium transition-colors cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#F4B94F]" />
                <span>Nouveau dossier</span>
              </button>
            </div>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        /* ================================================================= */
        /* VUE GRILLE — FIDÈLE À LA CAPTURE (Folders puis Files)             */
        /* ================================================================= */
        <div className="space-y-6 sm:space-y-7">
          {folders.length > 0 && (
            <section aria-label="Folders">
              <h2 className="text-[13.5px] font-medium text-[#9AAAB6] mb-3">
                {lang === 'fr' ? 'Dossiers' : 'Folders'}
              </h2>
              <div className={`grid ${gridColsClass}`}>
                {folders.map((folder) => {
                  const sel = isSelected('folder', folder.id);
                  return (
                    <div
                      key={folder.id}
                      onClick={() => scope !== 'trash' && onOpenFolder(folder.id)}
                      onContextMenu={(e) => {
                        if (scope === 'trash') return;
                        e.preventDefault();
                        onOpenContextMenu(e, { type: 'folder', data: folder });
                      }}
                      className={`group relative min-w-0 rounded-lg bg-[#1F2C39] border transition-all duration-150 select-none ${
                        sel
                          ? 'border-[#E37835] ring-1 ring-[#E37835]/40 bg-[#253644]'
                          : 'border-[#293746] hover:border-[#3A4F60] hover:bg-[#253542]'
                      } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                    >
                      {/* Ligne supérieure : Case de sélection + Favori + Menu ⋮ */}
                      <div className={cardTopBarClass}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSelect('folder', folder.id);
                          }}
                          aria-label={`Sélectionner ${folder.name}`}
                          className={`${isCompactCard ? 'w-3.5 h-3.5' : 'w-4 h-4'} rounded-[4px] border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                            sel
                              ? 'bg-[#D96B27] border-[#E37835] text-white'
                              : 'border-[#3A4D5D] bg-[#1C2A35] group-hover:border-[#556E82]'
                          }`}
                        >
                          {sel && <Check className="w-2.5 h-2.5 stroke-[2.8]" />}
                        </button>

                        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                          {folder.isFavorite && scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleFavorite('folder', folder.id);
                              }}
                              title="Retirer des favoris"
                              className="p-0.5 text-[#F4B94F] cursor-pointer"
                            >
                              <Star className={`${isCompactCard ? 'w-3 h-3' : 'w-3.5 h-3.5'} fill-[#F4B94F]`} />
                            </button>
                          )}
                          {scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenContextMenu(e, { type: 'folder', data: folder });
                              }}
                              aria-label={`Options pour ${folder.name}`}
                              className="p-1 -mr-1 rounded text-[#7E94A6] hover:text-[#E7EDF2] hover:bg-[#293746] transition-colors cursor-pointer"
                            >
                              <MoreVertical className={isCompactCard ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Centre : Grande icône dossier 3D (jaune classique ou modèle personnalisé) + Nom sur une seule ligne */}
                      <div className={cardBodyClass}>
                        <DriveProStyledFolderIcon
                          name={folder.name}
                          color={folder.color || '#F4B94F'}
                          folderStyle={folder.folderStyle}
                          dateText={formatDriveDate(folder.updatedAt)}
                          size={gridIconSize}
                          className={cardIconMarginClass}
                        />
                        <span
                          className={cardTitleClass}
                          title={folder.name}
                        >
                          {folder.name}
                        </span>
                      </div>

                      {/* Pied de carte : Taille à gauche, Date à droite (ou actions corbeille) */}
                      {scope === 'trash' ? (
                        <div className="flex items-center justify-between gap-1 px-2 py-1.5 border-t border-[#293746] text-[10px] sm:text-[11px]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRestoreItem('folder', folder.id);
                            }}
                            className="inline-flex items-center gap-1 text-[#29B8D7] hover:underline cursor-pointer truncate"
                          >
                            <RotateCcw className="w-3 h-3 shrink-0" />
                            <span className="truncate">{lang === 'fr' ? 'Restaurer' : 'Restore'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPermanentDeleteItem('folder', folder.id, folder.name);
                            }}
                            className="text-[#E85E55] hover:underline cursor-pointer shrink-0"
                          >
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <div className={cardFooterClass}>
                          <span className="truncate min-w-0">
                            {folder.sizeBytes > 0
                              ? formatDriveBytes(folder.sizeBytes)
                              : `${folder.itemsCount} ${lang === 'fr' ? 'élém.' : 'items'}`}
                          </span>
                          <span className={`shrink-0 ${isCompactCard ? 'hidden sm:inline' : ''}`}>
                            {formatDriveDate(folder.updatedAt)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {files.length > 0 && (
            <section aria-label="Files">
              <h2 className="text-[13.5px] font-medium text-[#9AAAB6] mb-3">
                {lang === 'fr' ? 'Fichiers' : 'Files'}
              </h2>
              <div className={`grid ${gridColsClass}`}>
                {files.map((file) => {
                  const sel = isSelected('file', file.id);
                  return (
                    <div
                      key={file.id}
                      onClick={() => scope !== 'trash' && onPreviewFile(file)}
                      onContextMenu={(e) => {
                        if (scope === 'trash') return;
                        e.preventDefault();
                        onOpenContextMenu(e, { type: 'file', data: file });
                      }}
                      className={`group relative min-w-0 rounded-lg bg-[#1F2C39] border transition-all duration-150 select-none ${
                        sel
                          ? 'border-[#E37835] ring-1 ring-[#E37835]/40 bg-[#253644]'
                          : 'border-[#293746] hover:border-[#3A4F60] hover:bg-[#253542]'
                      } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                    >
                      <div className={cardTopBarClass}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSelect('file', file.id);
                          }}
                          aria-label={`Sélectionner ${file.name}`}
                          className={`${isCompactCard ? 'w-3.5 h-3.5' : 'w-4 h-4'} rounded-[4px] border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                            sel
                              ? 'bg-[#D96B27] border-[#E37835] text-white'
                              : 'border-[#3A4D5D] bg-[#1C2A35] group-hover:border-[#556E82]'
                          }`}
                        >
                          {sel && <Check className="w-2.5 h-2.5 stroke-[2.8]" />}
                        </button>

                        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                          {file.isFavorite && scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleFavorite('file', file.id);
                              }}
                              title="Retirer des favoris"
                              className="p-0.5 text-[#F4B94F] cursor-pointer"
                            >
                              <Star className={`${isCompactCard ? 'w-3 h-3' : 'w-3.5 h-3.5'} fill-[#F4B94F]`} />
                            </button>
                          )}
                          {scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenContextMenu(e, { type: 'file', data: file });
                              }}
                              aria-label={`Options pour ${file.name}`}
                              className="p-1 -mr-1 rounded text-[#7E94A6] hover:text-[#E7EDF2] hover:bg-[#293746] transition-colors cursor-pointer"
                            >
                              <MoreVertical className={isCompactCard ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Centre : Icône colorée DOC/XLS/PDF + Nom sur une seule ligne */}
                      <div className={cardBodyClass}>
                        <DriveProFileIcon extension={file.extension} mimeType={file.mimeType} size={gridIconSize} className={cardIconMarginClass} />
                        <span
                          className={cardTitleClass}
                          title={file.name}
                        >
                          {file.name}
                        </span>
                      </div>

                      {scope === 'trash' ? (
                        <div className="flex items-center justify-between gap-1 px-2 py-1.5 border-t border-[#293746] text-[10px] sm:text-[11px]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRestoreItem('file', file.id);
                            }}
                            className="inline-flex items-center gap-1 text-[#29B8D7] hover:underline cursor-pointer truncate"
                          >
                            <RotateCcw className="w-3 h-3 shrink-0" />
                            <span className="truncate">{lang === 'fr' ? 'Restaurer' : 'Restore'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPermanentDeleteItem('file', file.id, file.name);
                            }}
                            className="text-[#E85E55] hover:underline cursor-pointer shrink-0"
                          >
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <div className={cardFooterClass}>
                          <span className="truncate min-w-0">{formatDriveBytes(file.sizeBytes)}</span>
                          <span className={`shrink-0 ${isCompactCard ? 'hidden sm:inline' : ''}`}>
                            {formatDriveDate(file.updatedAt)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* ================================================================= */
        /* VUE LISTE — TABLEAU PRO (Nom, Type, Taille, Modifié le, Propriétaire, Actions) */
        /* ================================================================= */
        <div className="rounded-lg bg-[#1B2632] border border-[#293746] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-[#293746] text-[11.5px] font-medium text-[#7E94A6] uppercase tracking-wider bg-[#18222D]">
                <th className="py-2.5 pl-3.5 pr-2 w-10">
                  <button
                    type="button"
                    onClick={selectedCount === totalVisibleItems ? onClearSelection : onSelectAll}
                    aria-label="Tout sélectionner"
                    className={`w-4 h-4 rounded-[4px] border flex items-center justify-center cursor-pointer ${
                      selectedCount > 0 && selectedCount === totalVisibleItems
                        ? 'bg-[#D96B27] border-[#E37835] text-white'
                        : 'border-[#3A4D5D] bg-[#141E27]'
                    }`}
                  >
                    {selectedCount > 0 && selectedCount === totalVisibleItems && <Check className="w-3 h-3" />}
                  </button>
                </th>
                <th className="py-2.5 px-3">{lang === 'fr' ? 'Nom' : 'Name'}</th>
                <th className="py-2.5 px-3 w-24">Type</th>
                <th className="py-2.5 px-3 w-28">{lang === 'fr' ? 'Taille' : 'Size'}</th>
                <th className="py-2.5 px-3 w-32">{lang === 'fr' ? 'Modifié le' : 'Modified'}</th>
                <th className="py-2.5 px-3 w-36">{lang === 'fr' ? 'Propriétaire' : 'Owner'}</th>
                <th className="py-2.5 pl-3 pr-3.5 w-28 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#293746]/60 text-[13px]">
              {folders.map((folder) => {
                const sel = isSelected('folder', folder.id);
                return (
                  <tr
                    key={`f-${folder.id}`}
                    onClick={() => scope !== 'trash' && onOpenFolder(folder.id)}
                    className={`transition-colors ${
                      sel ? 'bg-[#D96B27]/12' : 'hover:bg-[#1F2C39]'
                    } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                  >
                    <td className={`${listCellPadClass} pl-3.5 pr-2`} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onToggleSelect('folder', folder.id)}
                        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center cursor-pointer ${
                          sel ? 'bg-[#D96B27] border-[#E37835] text-white' : 'border-[#3A4D5D] bg-[#141E27]'
                        }`}
                      >
                        {sel && <Check className="w-3 h-3" />}
                      </button>
                    </td>
                    <td className={`${listCellPadClass} px-3`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <DriveProFolderIcon size={listIconSize} color={folder.folderStyle?.primaryColor || folder.color || '#F4B94F'} className="shrink-0" />
                        <span className="text-[#E7EDF2] font-medium truncate whitespace-nowrap">{folder.name}</span>
                        {folder.isFavorite && <Star className="w-3.5 h-3.5 text-[#F4B94F] fill-[#F4B94F] shrink-0" />}
                      </div>
                    </td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6]`}>{lang === 'fr' ? 'Dossier' : 'Folder'}</td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6]`}>
                      {folder.sizeBytes > 0 ? formatDriveBytes(folder.sizeBytes) : `${folder.itemsCount} élém.`}
                    </td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6]`}>
                      {formatDriveDate(scope === 'trash' ? folder.deletedAt : folder.updatedAt)}
                    </td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6] truncate max-w-[140px]`}>{folder.ownerName}</td>
                    <td className={`${listCellPadClass} pl-3 pr-3.5 text-right`} onClick={(e) => e.stopPropagation()}>
                      {scope === 'trash' ? (
                        <div className="inline-flex items-center gap-2 text-[12px]">
                          <button type="button" onClick={() => onRestoreItem('folder', folder.id)} className="text-[#29B8D7] hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Restaurer' : 'Restore'}
                          </button>
                          <button type="button" onClick={() => onPermanentDeleteItem('folder', folder.id, folder.name)} className="text-[#E85E55] hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => onOpenContextMenu(e, { type: 'folder', data: folder })}
                          className="p-1.5 rounded text-[#7E94A6] hover:text-[#E7EDF2] hover:bg-[#293746] cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}

              {files.map((file) => {
                const sel = isSelected('file', file.id);
                return (
                  <tr
                    key={`fi-${file.id}`}
                    onClick={() => scope !== 'trash' && onPreviewFile(file)}
                    className={`transition-colors ${
                      sel ? 'bg-[#D96B27]/12' : 'hover:bg-[#1F2C39]'
                    } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                  >
                    <td className={`${listCellPadClass} pl-3.5 pr-2`} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onToggleSelect('file', file.id)}
                        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center cursor-pointer ${
                          sel ? 'bg-[#D96B27] border-[#E37835] text-white' : 'border-[#3A4D5D] bg-[#141E27]'
                        }`}
                      >
                        {sel && <Check className="w-3 h-3" />}
                      </button>
                    </td>
                    <td className={`${listCellPadClass} px-3`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <DriveProFileIcon extension={file.extension} mimeType={file.mimeType} size={listIconSize} className="shrink-0" />
                        <span className="text-[#E7EDF2] font-medium truncate whitespace-nowrap">{file.name}</span>
                        {file.isFavorite && <Star className="w-3.5 h-3.5 text-[#F4B94F] fill-[#F4B94F] shrink-0" />}
                      </div>
                    </td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6] uppercase`}>{file.extension || 'FILE'}</td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6]`}>{formatDriveBytes(file.sizeBytes)}</td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6]`}>
                      {formatDriveDate(scope === 'trash' ? file.deletedAt : file.updatedAt)}
                    </td>
                    <td className={`${listCellPadClass} px-3 text-[12px] text-[#9AAAB6] truncate max-w-[140px]`}>{file.ownerName}</td>
                    <td className={`${listCellPadClass} pl-3 pr-3.5 text-right`} onClick={(e) => e.stopPropagation()}>
                      {scope === 'trash' ? (
                        <div className="inline-flex items-center gap-2 text-[12px]">
                          <button type="button" onClick={() => onRestoreItem('file', file.id)} className="text-[#29B8D7] hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Restaurer' : 'Restore'}
                          </button>
                          <button type="button" onClick={() => onPermanentDeleteItem('file', file.id, file.name)} className="text-[#E85E55] hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onPreviewFile(file)}
                            title={lang === 'fr' ? 'Aperçu' : 'Preview'}
                            className="p-1.5 rounded text-[#7E94A6] hover:text-[#E7EDF2] hover:bg-[#293746] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadFile(file)}
                            title={lang === 'fr' ? 'Télécharger' : 'Download'}
                            className="p-1.5 rounded text-[#7E94A6] hover:text-[#E7EDF2] hover:bg-[#293746] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => onOpenContextMenu(e, { type: 'file', data: file })}
                            className="p-1.5 rounded text-[#7E94A6] hover:text-[#E7EDF2] hover:bg-[#293746] cursor-pointer"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination progressive (Charger plus) */}
      {hasMore && !isLoading && (
        <div className="flex justify-center mt-6">
          <button
            type="button"
            disabled={isLoadingMore}
            onClick={onLoadMore}
            className="inline-flex items-center gap-2 h-9 px-5 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[12.5px] font-medium text-[#E7EDF2] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{lang === 'fr' ? 'Charger plus de fichiers' : 'Load more files'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
