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
  UploadCloud,
  X,
} from 'lucide-react';
import { DriveProFileIcon, DriveProFolderIcon } from './DriveProFileIcons';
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
  breadcrumbs: DriveProBreadcrumb[];
  folders: DriveProFolder[];
  files: DriveProFile[];
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  errorMsg: string | null;
  viewMode: DriveProViewMode;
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
  { value: 'image', labelFr: 'Médias & Images', labelEn: 'Images' },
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
  breadcrumbs,
  folders,
  files,
  isLoading,
  isLoadingMore,
  hasMore,
  errorMsg,
  viewMode,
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
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h1 className="text-[22px] font-semibold tracking-tight text-[#F3F6FB] leading-tight">
              {title}
            </h1>
            <span className="text-[13.5px] font-medium px-2 py-0.5 rounded-2xl bg-white/[0.05] text-[#8E9DB5]">
              {totalCount}
            </span>
          </div>

          {/* Fil d'Ariane cliquable */}
          <nav aria-label="Fil d'Ariane" className="flex items-center flex-wrap gap-1.5 mt-1.5 text-[12px] text-[#7C8BA3]">
            <button
              type="button"
              onClick={() => onOpenFolder(null)}
              className="inline-flex items-center gap-1 hover:text-orange-400 transition-colors cursor-pointer"
              title={lang === 'fr' ? 'Racine' : 'Home'}
            >
              <Home className="w-3.5 h-3.5" />
            </button>
            <ChevronRight className="w-3 h-3 text-[#475569]" />
            <button
              type="button"
              onClick={() => onOpenFolder(null)}
              className={`transition-colors cursor-pointer ${
                breadcrumbs.length === 0 ? 'text-[#CBD5E1] font-medium' : 'hover:text-[#F3F6FB]'
              }`}
            >
              {scope === 'trash'
                ? lang === 'fr'
                  ? 'Corbeille'
                  : 'Trash'
                : scope === 'favorites'
                ? lang === 'fr'
                  ? 'Favoris'
                  : 'Favorites'
                : lang === 'fr'
                ? 'Espace Cloud Pro'
                : 'Cloud Pro'}
            </button>
            {scope === 'files' && (
              <>
                <ChevronRight className="w-3 h-3 text-[#475569]" />
                <button
                  type="button"
                  onClick={() => onOpenFolder(null)}
                  className={`transition-colors cursor-pointer ${
                    breadcrumbs.length === 0 ? 'text-[#F3F6FB] font-medium' : 'hover:text-[#F3F6FB]'
                  }`}
                >
                  {title}
                </button>
              </>
            )}
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  <ChevronRight className="w-3 h-3 text-[#475569]" />
                  <button
                    type="button"
                    onClick={() => !isLast && onOpenFolder(crumb.id)}
                    className={`truncate max-w-[180px] transition-colors ${
                      isLast
                        ? 'text-[#F3F6FB] font-medium cursor-default'
                        : 'hover:text-[#F3F6FB] cursor-pointer'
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
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-[12px] font-medium transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{lang === 'fr' ? 'Vider la corbeille' : 'Empty trash'}</span>
            </button>
          )}
          {scope === 'files' && (
            <button
              type="button"
              onClick={onNewFolder}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#161E2E] hover:bg-[#1D273B] border border-white/[0.08] hover:border-orange-500/35 text-[#F3F6FB] text-[12px] font-medium transition-all cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-orange-400" />
              <span className="hidden sm:inline">{lang === 'fr' ? 'Nouveau dossier' : 'New Folder'}</span>
            </button>
          )}

          {/* Boutons Grille / Liste */}
          <div className="inline-flex items-center rounded-xl bg-[#121826] border border-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => onChangeViewMode('grid')}
              aria-label={lang === 'fr' ? 'Vue grille' : 'Grid view'}
              title={lang === 'fr' ? 'Vue grille' : 'Grid view'}
              className={`p-1.5 rounded-2xl transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-orange-500/20 text-orange-400'
                  : 'text-[#7C8BA3] hover:text-[#F3F6FB]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('list')}
              aria-label={lang === 'fr' ? 'Vue liste' : 'List view'}
              title={lang === 'fr' ? 'Vue liste' : 'List view'}
              className={`p-1.5 rounded-2xl transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-orange-500/20 text-orange-400'
                  : 'text-[#7C8BA3] hover:text-[#F3F6FB]'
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
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-4 mb-5 border-b border-white/[0.07]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Filtre Période */}
          <div ref={dateMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setDateMenuOpen((v) => !v)}
              className={`inline-flex items-center gap-2 h-9 px-3 rounded-xl border text-[12.5px] transition-all cursor-pointer ${
                dateRange.preset !== 'all'
                  ? 'bg-orange-500/12 border-orange-500/40 text-orange-200'
                  : 'bg-[#121826] border-white/[0.08] text-[#CBD5E1] hover:border-orange-500/30'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 text-orange-400/80" />
              <span>{formatDateRangeLabel(dateRange, lang)}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#7C8BA3]" />
            </button>

            {dateMenuOpen && (
              <div className="absolute left-0 top-full mt-2 z-40 w-64 rounded-2xl bg-[#141B2B] border border-white/[0.1] shadow-2xl p-2.5 text-[12.5px]">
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
                      className={`px-2.5 py-1.5 rounded-xl text-left transition-colors cursor-pointer ${
                        dateRange.preset === key
                          ? 'bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white font-medium'
                          : 'text-[#CBD5E1] hover:bg-white/[0.06]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="border-t border-white/[0.08] pt-2.5 space-y-2">
                  <div className="text-[11px] font-medium text-[#7C8BA3] uppercase tracking-wider">
                    {lang === 'fr' ? 'Plage personnalisée' : 'Custom range'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="w-full h-8 px-2 rounded-2xl bg-[#0B0F17] border border-white/[0.08] text-[11.5px] text-[#F3F6FB] outline-none focus:border-orange-500/70"
                    />
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="w-full h-8 px-2 rounded-2xl bg-[#0B0F17] border border-white/[0.08] text-[11.5px] text-[#F3F6FB] outline-none focus:border-orange-500/70"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={applyCustomDate}
                    className="w-full h-8 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#FB923C] hover:to-[#F97316] text-white text-[12px] font-semibold transition-all cursor-pointer"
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
              className={`appearance-none h-9 pl-3 pr-8 rounded-xl border text-[12.5px] outline-none transition-all cursor-pointer ${
                typeFilter !== 'all'
                  ? 'bg-orange-500/12 border-orange-500/40 text-orange-200'
                  : 'bg-[#121826] border-white/[0.08] text-[#CBD5E1] hover:border-orange-500/30'
              }`}
            >
              {TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[#141B2B] text-[#F3F6FB]">
                  {lang === 'fr' ? opt.labelFr : opt.labelEn}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[#7C8BA3] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>

          {/* Tri */}
          <div ref={sortMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setSortMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#121826] border border-white/[0.08] hover:border-orange-500/30 text-[12.5px] text-[#CBD5E1] transition-all cursor-pointer"
              title={lang === 'fr' ? 'Trier' : 'Sort'}
            >
              <ArrowDownUp className="w-3.5 h-3.5 text-[#7C8BA3]" />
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
              <div className="absolute left-0 top-full mt-2 z-40 w-48 rounded-2xl bg-[#141B2B] border border-white/[0.1] shadow-2xl py-1.5 text-[12.5px]">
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
                        active ? 'text-[#F3F6FB] bg-orange-500/12 font-medium' : 'text-[#9CA9BE] hover:bg-white/[0.06]'
                      }`}
                    >
                      <span>{lbl}</span>
                      {active && <span className="text-[11px] text-orange-400">{sortDir === 'asc' ? 'A→Z' : 'Z→A'}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Recherche locale dans le dossier courant */}
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#7C8BA3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => onChangeLocalSearch(e.target.value)}
            placeholder={lang === 'fr' ? 'Filtrer les fichiers...' : 'Filter files...'}
            aria-label={lang === 'fr' ? 'Rechercher dans ce dossier' : 'Filter files'}
            className="w-full h-9 pl-8 pr-8 rounded-xl bg-[#121826] border border-white/[0.08] focus:border-orange-500/70 focus:ring-2 focus:ring-orange-500/15 text-[12.5px] text-[#F3F6FB] placeholder-[#64748B] outline-none transition-all"
          />
          {localSearch && (
            <button
              type="button"
              onClick={() => onChangeLocalSearch('')}
              aria-label={lang === 'fr' ? 'Effacer la recherche' : 'Clear search'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7C8BA3] hover:text-[#F3F6FB] cursor-pointer"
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
        <div className="mb-5 px-3.5 py-2.5 rounded-2xl bg-[#121826] border border-orange-500/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-[12.5px]">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-[#F97316] text-white font-semibold text-[11.5px]">
              {selectedCount}
            </span>
            <span className="text-[#F3F6FB] font-medium">
              {lang === 'fr' ? 'élément(s) sélectionné(s)' : 'item(s) selected'}
            </span>
            <button
              type="button"
              onClick={selectedCount === totalVisibleItems ? onClearSelection : onSelectAll}
              className="text-orange-400 hover:underline text-[12px] cursor-pointer"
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
            {scope !== 'trash' && (
              <>
                <button
                  type="button"
                  onClick={onBatchMove}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#151D2C] hover:bg-[#222E46] border border-white/[0.08] text-[12px] text-[#F3F6FB] cursor-pointer"
                >
                  <FolderInput className="w-3.5 h-3.5 text-[#9CA9BE]" />
                  <span>{lang === 'fr' ? 'Déplacer' : 'Move'}</span>
                </button>
                <button
                  type="button"
                  onClick={onBatchDownload}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#151D2C] hover:bg-[#222E46] border border-white/[0.08] text-[12px] text-[#F3F6FB] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-orange-400" />
                  <span>{lang === 'fr' ? 'Télécharger' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  onClick={onBatchShare}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#151D2C] hover:bg-[#222E46] border border-white/[0.08] text-[12px] text-[#F3F6FB] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#18C76A]" />
                  <span>{lang === 'fr' ? 'Partager' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={onBatchFavorite}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#151D2C] hover:bg-[#2B3B4B] border border-white/[0.08] text-[12px] text-[#F3F6FB] cursor-pointer"
                >
                  <Star className="w-3.5 h-3.5 text-[#F4B94F]" />
                  <span>{lang === 'fr' ? 'Favoris' : 'Favorite'}</span>
                </button>
                <button
                  type="button"
                  onClick={onBatchTrash}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-[#E85E55]/15 hover:bg-[#E85E55]/25 border border-[#E85E55]/35 text-[12px] text-[#FCA5A5] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{lang === 'fr' ? 'Supprimer' : 'Delete'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Fermer la sélection"
              className="p-1.5 rounded text-[#7C8BA3] hover:text-[#F3F6FB] cursor-pointer"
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
        <div className="mb-5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3">
          <p className="text-[13px] text-rose-200">{errorMsg}</p>
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-xl bg-[#161E2E] hover:bg-[#1D273B] text-[12px] text-[#F3F6FB] border border-white/[0.08] cursor-pointer shrink-0"
          >
            {lang === 'fr' ? 'Réessayer' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-6">
          <div>
            <div className="h-4 w-24 rounded-2xl bg-[#161E2E] animate-pulse mb-3" />
            <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-[164px] rounded-2xl bg-[#161E2E]/70 border border-white/[0.06] animate-pulse" />
              ))}
            </div>
          </div>
          <div>
            <div className="h-4 w-20 rounded-2xl bg-[#161E2E] animate-pulse mb-3" />
            <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-[172px] rounded-2xl bg-[#161E2E]/70 border border-white/[0.06] animate-pulse" />
              ))}
            </div>
          </div>
        </div>
      ) : totalVisibleItems === 0 ? (
        <div className="py-16 px-6 rounded-2xl bg-[#121826]/80 border border-white/[0.07] text-center max-w-lg mx-auto my-6">
          <div className="flex justify-center mb-4">
            <DriveProFolderIcon size={54} />
          </div>
          <h3 className="text-[15.5px] font-semibold text-[#F3F6FB]">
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
          <p className="text-[12.5px] text-[#9CA9BE] mt-1.5">
            {localSearch || typeFilter !== 'all' || dateRange.preset !== 'all'
              ? lang === 'fr'
                ? 'Essayez d’élargir la recherche ou de réinitialiser les filtres.'
                : 'Try clearing your search or filters.'
              : scope === 'files'
              ? lang === 'fr'
                ? 'Glissez-déposez vos documents ici ou cliquez sur Ajouter des fichiers.'
                : 'Drag and drop files here or click Add Files to get started.'
              : ''}
          </p>
          {scope === 'files' && !localSearch && typeFilter === 'all' && dateRange.preset === 'all' && (
            <div className="flex items-center justify-center gap-2.5 mt-5">
              <button
                type="button"
                onClick={onUploadClick}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#FB923C] hover:to-[#F97316] text-white text-[12.5px] font-semibold shadow-md shadow-orange-500/20 transition-all cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>{lang === 'fr' ? 'Ajouter des fichiers' : 'Add Files'}</span>
              </button>
              <button
                type="button"
                onClick={onNewFolder}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#161E2E] hover:bg-[#1D273B] border border-white/[0.08] text-[#F3F6FB] text-[12.5px] font-medium transition-colors cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-orange-400" />
                <span>{lang === 'fr' ? 'Nouveau dossier' : 'New Folder'}</span>
              </button>
            </div>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        /* ================================================================= */
        /* VUE GRILLE — STYLE STUDYCLOUD (Dossiers épurés & Fichiers 3D)     */
        /* ================================================================= */
        <div className="space-y-7">
          {folders.length > 0 && (
            <section aria-label="Dossiers">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-[#7C8BA3] mb-3.5">
                {lang === 'fr' ? 'Dossiers' : 'Folders'}
              </h2>
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {folders.map((folder) => {
                  const sel = isSelected('folder', folder.id);
                  return (
                    <div
                      key={folder.id}
                      onClick={() => scope !== 'trash' && onOpenFolder(folder.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onOpenContextMenu(e, { type: 'folder', data: folder });
                      }}
                      className={`group relative rounded-2xl bg-[#141C2B] border transition-all duration-200 select-none ${
                        sel
                          ? 'border-orange-500 ring-1 ring-orange-500/35 bg-orange-500/[0.08]'
                          : 'border-white/[0.07] hover:border-orange-500/35 hover:bg-[#192336] hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-14px_rgba(249,115,22,0.35)]'
                      } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                    >
                      {/* Ligne supérieure : Case de sélection + Favori + Menu ⋮ */}
                      <div className="flex items-center justify-between px-3 pt-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSelect('folder', folder.id);
                          }}
                          aria-label={`Sélectionner ${folder.name}`}
                          className={`w-4 h-4 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                            sel
                              ? 'bg-orange-500 border-orange-400 text-white'
                              : 'border-white/15 bg-[#0E1420] group-hover:border-orange-400/50'
                          }`}
                        >
                          {sel && <Check className="w-3 h-3 stroke-[2.8]" />}
                        </button>

                        <div className="flex items-center gap-1">
                          {folder.isFavorite && scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleFavorite('folder', folder.id);
                              }}
                              title={lang === 'fr' ? 'Retirer des favoris' : 'Remove favorite'}
                              className="p-0.5 text-amber-400 cursor-pointer"
                            >
                              <Star className="w-3.5 h-3.5 fill-amber-400" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenContextMenu(e, { type: 'folder', data: folder });
                            }}
                            aria-label={`Options pour ${folder.name}`}
                            className="p-1 -mr-1 rounded-2xl text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-white/[0.08] transition-colors cursor-pointer"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Centre : Icône dossier épurée Lucide + Nom centré */}
                      <div className="flex flex-col items-center px-3 pt-2 pb-3.5">
                        <DriveProFolderIcon size={48} color={folder.color || '#F97316'} className="mb-3 transition-transform duration-200 group-hover:scale-105" />
                        <span
                          className="text-[12.5px] font-medium text-[#F3F6FB] text-center truncate w-full"
                          title={folder.name}
                        >
                          {folder.name}
                        </span>
                      </div>

                      {/* Pied de carte : Taille à gauche, Date à droite (ou actions corbeille) */}
                      {scope === 'trash' ? (
                        <div className="flex items-center justify-between gap-1 px-3 py-2 border-t border-white/[0.06] text-[11px]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRestoreItem('folder', folder.id);
                            }}
                            className="inline-flex items-center gap-1 text-orange-400 hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{lang === 'fr' ? 'Restaurer' : 'Restore'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPermanentDeleteItem('folder', folder.id, folder.name);
                            }}
                            className="text-rose-400 hover:underline cursor-pointer"
                          >
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between px-3 py-2 border-t border-white/[0.06] text-[11px] text-[#7C8BA3]">
                          <span className="truncate">
                            {folder.sizeBytes > 0
                              ? formatDriveBytes(folder.sizeBytes)
                              : `${folder.itemsCount} ${lang === 'fr' ? 'élém.' : 'items'}`}
                          </span>
                          <span className="shrink-0">{formatDriveDate(folder.updatedAt)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {files.length > 0 && (
            <section aria-label="Fichiers">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-[#7C8BA3] mb-3.5">
                {lang === 'fr' ? 'Fichiers' : 'Files'}
              </h2>
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {files.map((file) => {
                  const sel = isSelected('file', file.id);
                  return (
                    <div
                      key={file.id}
                      onClick={() => scope !== 'trash' && onPreviewFile(file)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onOpenContextMenu(e, { type: 'file', data: file });
                      }}
                      className={`group relative rounded-2xl bg-[#141C2B] border transition-all duration-200 select-none ${
                        sel
                          ? 'border-orange-500 ring-1 ring-orange-500/35 bg-orange-500/[0.08]'
                          : 'border-white/[0.07] hover:border-orange-500/35 hover:bg-[#192336] hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-14px_rgba(249,115,22,0.35)]'
                      } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                    >
                      <div className="flex items-center justify-between px-3 pt-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSelect('file', file.id);
                          }}
                          aria-label={`Sélectionner ${file.name}`}
                          className={`w-4 h-4 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                            sel
                              ? 'bg-orange-500 border-orange-400 text-white'
                              : 'border-white/15 bg-[#0E1420] group-hover:border-orange-400/50'
                          }`}
                        >
                          {sel && <Check className="w-3 h-3 stroke-[2.8]" />}
                        </button>

                        <div className="flex items-center gap-1">
                          {file.isFavorite && scope !== 'trash' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleFavorite('file', file.id);
                              }}
                              title={lang === 'fr' ? 'Retirer des favoris' : 'Remove favorite'}
                              className="p-0.5 text-amber-400 cursor-pointer"
                            >
                              <Star className="w-3.5 h-3.5 fill-amber-400" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenContextMenu(e, { type: 'file', data: file });
                            }}
                            aria-label={`Options pour ${file.name}`}
                            className="p-1 -mr-1 rounded-2xl text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-white/[0.08] transition-colors cursor-pointer"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Centre : Icône fichier 3D colorée + Nom centré */}
                      <div className="flex flex-col items-center px-3 pt-1.5 pb-3.5">
                        <DriveProFileIcon
                          extension={file.extension}
                          mimeType={file.mimeType}
                          size={50}
                          className="mb-2.5 transition-transform duration-200 group-hover:scale-105 group-hover:-translate-y-0.5"
                        />
                        <span
                          className="text-[12.5px] font-medium text-[#F3F6FB] text-center truncate w-full"
                          title={file.name}
                        >
                          {file.name}
                        </span>
                      </div>

                      {scope === 'trash' ? (
                        <div className="flex items-center justify-between gap-1 px-3 py-2 border-t border-white/[0.06] text-[11px]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRestoreItem('file', file.id);
                            }}
                            className="inline-flex items-center gap-1 text-orange-400 hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{lang === 'fr' ? 'Restaurer' : 'Restore'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPermanentDeleteItem('file', file.id, file.name);
                            }}
                            className="text-rose-400 hover:underline cursor-pointer"
                          >
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between px-3 py-2 border-t border-white/[0.06] text-[11px] text-[#7C8BA3]">
                          <span>{formatDriveBytes(file.sizeBytes)}</span>
                          <span>{formatDriveDate(file.updatedAt)}</span>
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
        /* VUE LISTE — TABLEAU PRO STUDYCLOUD                                */
        /* ================================================================= */
        <div className="rounded-2xl bg-[#121826] border border-white/[0.08] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-white/[0.07] text-[11px] font-semibold text-[#7C8BA3] uppercase tracking-wider bg-[#0F1420]">
                <th className="py-3 pl-3.5 pr-2 w-10">
                  <button
                    type="button"
                    onClick={selectedCount === totalVisibleItems ? onClearSelection : onSelectAll}
                    aria-label="Tout sélectionner"
                    className={`w-4 h-4 rounded-xl border flex items-center justify-center cursor-pointer ${
                      selectedCount > 0 && selectedCount === totalVisibleItems
                        ? 'bg-orange-500 border-orange-400 text-white'
                        : 'border-white/15 bg-[#0B0F17]'
                    }`}
                  >
                    {selectedCount > 0 && selectedCount === totalVisibleItems && <Check className="w-3 h-3" />}
                  </button>
                </th>
                <th className="py-3 px-3">{lang === 'fr' ? 'Nom' : 'Name'}</th>
                <th className="py-3 px-3 w-24">Type</th>
                <th className="py-3 px-3 w-28">{lang === 'fr' ? 'Taille' : 'Size'}</th>
                <th className="py-3 px-3 w-32">{lang === 'fr' ? 'Modifié le' : 'Modified'}</th>
                <th className="py-3 px-3 w-36">{lang === 'fr' ? 'Propriétaire' : 'Owner'}</th>
                <th className="py-3 pl-3 pr-3.5 w-28 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-[13px]">
              {folders.map((folder) => {
                const sel = isSelected('folder', folder.id);
                return (
                  <tr
                    key={`f-${folder.id}`}
                    onClick={() => scope !== 'trash' && onOpenFolder(folder.id)}
                    className={`transition-colors ${
                      sel ? 'bg-orange-500/10' : 'hover:bg-white/[0.03]'
                    } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                  >
                    <td className="py-2.5 pl-3.5 pr-2" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onToggleSelect('folder', folder.id)}
                        className={`w-4 h-4 rounded-xl border flex items-center justify-center cursor-pointer ${
                          sel ? 'bg-orange-500 border-orange-400 text-white' : 'border-white/15 bg-[#0B0F17]'
                        }`}
                      >
                        {sel && <Check className="w-3 h-3" />}
                      </button>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <DriveProFolderIcon size={22} color={folder.color || '#F97316'} className="shrink-0" />
                        <span className="text-[#F3F6FB] font-medium truncate">{folder.name}</span>
                        {folder.isFavorite && <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE]">{lang === 'fr' ? 'Dossier' : 'Folder'}</td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE]">
                      {folder.sizeBytes > 0 ? formatDriveBytes(folder.sizeBytes) : `${folder.itemsCount} élém.`}
                    </td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE]">
                      {formatDriveDate(scope === 'trash' ? folder.deletedAt : folder.updatedAt)}
                    </td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE] truncate max-w-[140px]">{folder.ownerName}</td>
                    <td className="py-2.5 pl-3 pr-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                      {scope === 'trash' ? (
                        <div className="inline-flex items-center gap-2 text-[12px]">
                          <button type="button" onClick={() => onRestoreItem('folder', folder.id)} className="text-orange-400 hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Restaurer' : 'Restore'}
                          </button>
                          <button type="button" onClick={() => onPermanentDeleteItem('folder', folder.id, folder.name)} className="text-rose-400 hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => onOpenContextMenu(e, { type: 'folder', data: folder })}
                          className="p-1.5 rounded-2xl text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-white/[0.08] cursor-pointer"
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
                      sel ? 'bg-orange-500/10' : 'hover:bg-white/[0.03]'
                    } ${scope !== 'trash' ? 'cursor-pointer' : ''}`}
                  >
                    <td className="py-2.5 pl-3.5 pr-2" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onToggleSelect('file', file.id)}
                        className={`w-4 h-4 rounded-xl border flex items-center justify-center cursor-pointer ${
                          sel ? 'bg-orange-500 border-orange-400 text-white' : 'border-white/15 bg-[#0B0F17]'
                        }`}
                      >
                        {sel && <Check className="w-3 h-3" />}
                      </button>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <DriveProFileIcon extension={file.extension} mimeType={file.mimeType} size={26} className="shrink-0" />
                        <span className="text-[#F3F6FB] font-medium truncate">{file.name}</span>
                        {file.isFavorite && <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE] uppercase">{file.extension || 'FILE'}</td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE]">{formatDriveBytes(file.sizeBytes)}</td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE]">
                      {formatDriveDate(scope === 'trash' ? file.deletedAt : file.updatedAt)}
                    </td>
                    <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE] truncate max-w-[140px]">{file.ownerName}</td>
                    <td className="py-2.5 pl-3 pr-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                      {scope === 'trash' ? (
                        <div className="inline-flex items-center gap-2 text-[12px]">
                          <button type="button" onClick={() => onRestoreItem('file', file.id)} className="text-orange-400 hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Restaurer' : 'Restore'}
                          </button>
                          <button type="button" onClick={() => onPermanentDeleteItem('file', file.id, file.name)} className="text-rose-400 hover:underline cursor-pointer">
                            {lang === 'fr' ? 'Purger' : 'Delete'}
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onPreviewFile(file)}
                            title={lang === 'fr' ? 'Aperçu' : 'Preview'}
                            className="p-1.5 rounded-2xl text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-white/[0.08] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadFile(file)}
                            title={lang === 'fr' ? 'Télécharger' : 'Download'}
                            className="p-1.5 rounded-2xl text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-white/[0.08] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => onOpenContextMenu(e, { type: 'file', data: file })}
                            className="p-1.5 rounded-2xl text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-white/[0.08] cursor-pointer"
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
            className="inline-flex items-center gap-2 h-9 px-5 rounded-xl bg-[#161E2E] hover:bg-[#1D273B] border border-white/[0.08] hover:border-orange-500/35 text-[12.5px] font-medium text-[#F3F6FB] disabled:opacity-50 transition-all cursor-pointer"
          >
            {isLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" />}
            <span>{lang === 'fr' ? 'Charger plus de fichiers' : 'Load more files'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
