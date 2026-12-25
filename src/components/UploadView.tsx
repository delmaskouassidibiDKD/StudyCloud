import React from 'react';
import { Upload, FolderPlus, Share2, Plus, X, MoreVertical, Link, Folder, FileText, Image as ImageIcon, Music, ChevronRight, Eye, Check, Play, ShieldCheck } from 'lucide-react';
import { NavigationTab } from '../types';
import { FileIconBadge } from './FileIconBadge';
import { useUploadLocks, UploadLockOverlay } from '../hooks/useUploadLocks';
import { SkeletonCardGrid, CloudTopLoaderBar, SkeletonWaveBox } from './SkeletonWave';

interface UploadItemEntry {
  id: string;
  name: string;
  size: number;
  type: string;
  url?: string;
  r2Key?: string;
  isImage?: boolean;
  isUploading?: boolean;
  isSyncError?: boolean;
  uploadError?: string;
}

interface UploadViewProps {
  currentTab: NavigationTab;
  setTab: (tab: NavigationTab) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  onOpenUploadModal: () => void;
  onOpenAddMenu: () => void;
  onOpenClearConfirm: (targetIds?: string[]) => void;
  onOpenCreateShareLink: (items?: any[]) => void;
  uploadedItems: UploadItemEntry[];
  setUploadedItems: React.Dispatch<React.SetStateAction<UploadItemEntry[]>>;
  selectedItemIds: string[];
  setSelectedItemIds: React.Dispatch<React.SetStateAction<string[]>>;
  setActivePreviewItem: (item: any) => void;
  activeLongPressItem: any;
  setActiveLongPressItem: (item: any) => void;
  handleFilesSelected: (e: React.ChangeEvent<HTMLInputElement>, category: string) => void;
  handleReplaceFileSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  replaceInputRef: React.RefObject<HTMLInputElement | null>;
  handleTouchStart: (item: any) => void;
  handleTouchMove: () => void;
  handleTouchEnd: () => void;
  handleSelectAll: () => void;
  setReplacingItemId: (id: string | null) => void;
  onFilesDropped?: (files: File[]) => void;
  isLoading?: boolean;
}

export const UploadView: React.FC<UploadViewProps> = ({
  setTab,
  searchQuery,
  setSearchQuery,
  onOpenUploadModal,
  onOpenAddMenu,
  onOpenClearConfirm,
  onOpenCreateShareLink,
  uploadedItems,
  setUploadedItems,
  selectedItemIds,
  setSelectedItemIds,
  setActivePreviewItem,
  activeLongPressItem,
  setActiveLongPressItem,
  handleFilesSelected,
  handleReplaceFileSelected,
  replaceInputRef,
  handleTouchStart,
  handleTouchMove,
  handleTouchEnd,
  handleSelectAll,
  setReplacingItemId,
  onFilesDropped,
  isLoading,
}) => {
  const [isDragging, setIsDragging] = React.useState(false);
  const [failedImageIds, setFailedImageIds] = React.useState<Record<string, boolean>>({});
  const [loadedImageIds, setLoadedImageIds] = React.useState<Record<string, boolean>>({});
  const { getLockInfo } = useUploadLocks();
  const readyUploadedItems = React.useMemo(
    () => uploadedItems.filter((item) => !getLockInfo(item).isLocked),
    [uploadedItems, getLockInfo]
  );

  const resolvePreviewUrl = (rawUrl?: string) => {
    if (!rawUrl) return '';
    if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) return rawUrl;
    if (rawUrl.includes('/api/storage/file/') && !rawUrl.includes('v=2')) {
      return rawUrl + (rawUrl.includes('?') ? '&' : '?') + 'v=2';
    }
    return rawUrl;
  };

  const formatFileSize = (bytes: number) => {
    const b = Number(bytes || 0);
    if (b < 1024) return `${b} o`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} Ko`;
    if (b < 1073741824) return `${(b / 1048576).toFixed(1)} Mo`;
    return `${(b / 1073741824).toFixed(2)} Go`;
  };

  const isVideoEntry = (item: UploadItemEntry) => {
    const t = String(item.type || '').toLowerCase();
    const n = String(item.name || '').toLowerCase();
    return t.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(n);
  };

  const isImageEntry = (item: UploadItemEntry) => {
    if (item.isImage) return true;
    const t = String(item.type || '').toLowerCase();
    const n = String(item.name || '').toLowerCase();
    return t.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(n);
  };

  const handleOpenPreview = (item: UploadItemEntry) => {
    const lock = getLockInfo(item);
    if (lock.isLocked) return;
    const resolvedUrl = resolvePreviewUrl(item.url);
    setActivePreviewItem({
      ...item,
      url: resolvedUrl,
      isImage: isImageEntry(item),
      folderName: 'Partager',
      lockFullscreen: true,
    });
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      if (onFilesDropped) {
        onFilesDropped(Array.from(e.dataTransfer.files));
      }
    }
  };

  return (
    <div 
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex flex-col space-y-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] ${uploadedItems.length > 0 ? 'pt-[calc(104px+env(safe-area-inset-top,0px))] sm:pt-[calc(110px+env(safe-area-inset-top,0px))]' : 'pt-[calc(70px+env(safe-area-inset-top,0px))]'} md:pt-[74px] animate-fadeIn min-h-dvh relative transition-colors bg-transparent ${
        isDragging ? 'ring-4 ring-orange-500 ring-inset bg-orange-50/20' : ''
      }`}
    >
      {/* Fullscreen Drag & Drop Overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 bg-stone-900/85 backdrop-blur-sm border-4 border-dashed border-orange-500 flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-150 pointer-events-none">
          <div className="w-20 h-20 rounded-3xl bg-orange-500/20 border-2 border-orange-500 text-orange-400 flex items-center justify-center mb-4 shadow-xl animate-bounce">
            <Upload className="w-10 h-10 stroke-[2.5]" />
          </div>
          <h2 className="text-2xl font-black text-white drop-shadow-md">Déposez vos fichiers autorisés ici</h2>
          <p className="text-sm font-bold text-stone-300 mt-1">Images, vidéos, musique/audio et documents (PDF, Word, Excel, PowerPoint...). Logiciels, APK et archives bloqués.</p>
        </div>
      )}

      {/* Bande d'en-tête professionnelle moderne pour le menu Partager (verre perle-slate / nuit profonde + boutons 3D modèle image 4) */}
      <div className="fixed top-0 left-0 right-0 md:left-64 z-40 bg-gradient-to-r from-[#EBF0F8]/95 via-[#F4F7FC]/95 to-[#E8EEF7]/95 dark:from-[#0B1222]/95 dark:via-[#111B33]/95 dark:to-[#0B1222]/95 backdrop-blur-xl pt-[calc(0.625rem+env(safe-area-inset-top,0px))] pb-2.5 md:py-2.5 px-3 sm:px-5 md:px-8 border-b border-slate-200/90 dark:border-slate-700/60 shadow-[0_10px_30px_-14px_rgba(15,23,42,0.18)] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.72)] transition-all">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 sm:gap-2.5 max-w-7xl mx-auto w-full">
          {/* Ligne 1 sur mobile / Gauche sur desktop : 4 Boutons d'importation 3D flottants + Compteur moderne */}
          <div className="flex items-center justify-between md:justify-start gap-2 sm:gap-3 w-full md:w-auto min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              <label className="flex-1 sm:flex-initial justify-center h-9 px-2 sm:px-3.5 rounded-xl bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 hover:text-[#EF4B34] dark:hover:text-orange-400 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.11),0_2px_5px_-1px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_22px_-4px_rgba(15,23,42,0.15)] hover:-translate-y-[1px] active:translate-y-0 text-[10.5px] sm:text-xs font-bold cursor-pointer select-none transition-all flex items-center gap-1 sm:gap-1.5">
                <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">Dossier</span>
                <input
                  type="file"
                  className="hidden"
                  {...({ webkitdirectory: '', directory: '' } as any)}
                  multiple
                  onChange={(e) => handleFilesSelected(e, 'Dossier')}
                />
              </label>

              <label className="flex-1 sm:flex-initial justify-center h-9 px-2 sm:px-3.5 rounded-xl bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 hover:text-[#EF4B34] dark:hover:text-orange-400 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.11),0_2px_5px_-1px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_22px_-4px_rgba(15,23,42,0.15)] hover:-translate-y-[1px] active:translate-y-0 text-[10.5px] sm:text-xs font-bold cursor-pointer select-none transition-all flex items-center gap-1 sm:gap-1.5">
                <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span className="truncate">Fichier</span>
                <input
                  type="file"
                  className="hidden"
                  multiple
                  onChange={(e) => handleFilesSelected(e, 'Fichiers')}
                />
              </label>

              <label className="flex-1 sm:flex-initial justify-center h-9 px-2 sm:px-3.5 rounded-xl bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 hover:text-[#EF4B34] dark:hover:text-orange-400 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.11),0_2px_5px_-1px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_22px_-4px_rgba(15,23,42,0.15)] hover:-translate-y-[1px] active:translate-y-0 text-[10.5px] sm:text-xs font-bold cursor-pointer select-none transition-all flex items-center gap-1 sm:gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                <span className="truncate">Images</span>
                <input
                  type="file"
                  className="hidden"
                  accept="image/*"
                  multiple
                  onChange={(e) => handleFilesSelected(e, 'Images')}
                />
              </label>

              <label className="flex-1 sm:flex-initial justify-center h-9 px-2 sm:px-3.5 rounded-xl bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 hover:text-[#EF4B34] dark:hover:text-orange-400 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.11),0_2px_5px_-1px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_22px_-4px_rgba(15,23,42,0.15)] hover:-translate-y-[1px] active:translate-y-0 text-[10.5px] sm:text-xs font-bold cursor-pointer select-none transition-all flex items-center gap-1 sm:gap-1.5">
                <Music className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <span className="truncate">Son</span>
                <input
                  type="file"
                  className="hidden"
                  accept="audio/*"
                  multiple
                  onChange={(e) => handleFilesSelected(e, 'Son')}
                />
              </label>
            </div>

            {uploadedItems.length > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[10.5px] sm:text-xs font-extrabold text-slate-600 dark:text-slate-200 uppercase tracking-wider px-3 py-1.5 rounded-xl bg-[#FFFFFF]/80 dark:bg-[#16213b] border border-slate-200/80 dark:border-slate-700/70 shadow-2xs shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#EF4B34]" />
                <span>Éléments importés ({uploadedItems.length})</span>
              </span>
            )}
          </div>

          {/* Ligne 2 sur mobile / Droite sur desktop : Actions 3D (Nouveau partage obsidienne + Créer le lien corail lumineux) */}
          <div className={`flex items-center gap-2 ${uploadedItems.length > 0 ? 'w-full md:w-auto' : 'w-auto'} justify-end shrink-0`}>
            <button
              type="button"
              onClick={uploadedItems.length > 0 ? () => onOpenClearConfirm() : undefined}
              disabled={uploadedItems.length === 0}
              className={`h-9 flex items-center justify-center gap-1.5 font-bold text-[11px] sm:text-xs px-3 sm:px-4 rounded-xl transition-all shrink-0 select-none ${
                uploadedItems.length > 0 ? 'flex-1 md:flex-initial' : ''
              } ${
                uploadedItems.length === 0
                  ? 'bg-slate-200/70 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 border border-slate-300/60 dark:border-slate-700 cursor-not-allowed opacity-65'
                  : 'bg-gradient-to-b from-[#2B303C] to-[#1D2029] hover:from-[#343B49] hover:to-[#242834] text-white shadow-[0_8px_18px_-4px_rgba(15,23,42,0.38),inset_0_1px_0_rgba(255,255,255,0.16)] hover:-translate-y-[1px] active:translate-y-0 cursor-pointer'
              }`}
              title={uploadedItems.length === 0 ? "Aucun élément importé pour créer un nouveau partage" : "Commencer un nouveau partage"}
            >
              <FolderPlus className="w-3.5 h-3.5 shrink-0" />
              <span className="whitespace-nowrap">Nouveau partage</span>
            </button>

            {uploadedItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (readyUploadedItems.length > 0) onOpenCreateShareLink(readyUploadedItems);
                }}
                disabled={readyUploadedItems.length === 0}
                className={`h-9 flex-1 md:flex-initial flex items-center justify-center gap-1.5 font-extrabold text-[11px] sm:text-xs px-3 sm:px-4 rounded-xl transition-all shrink-0 ${
                  readyUploadedItems.length === 0
                    ? 'bg-orange-400/50 text-white/75 border border-orange-300/30 cursor-not-allowed opacity-65'
                    : 'bg-gradient-to-r from-[#FF7654] to-[#EF4B34] hover:from-[#FF6540] hover:to-[#E03B24] text-white border border-orange-300/40 shadow-[0_10px_22px_-5px_rgba(239,75,52,0.48),inset_0_1px_0_rgba(255,255,255,0.34)] hover:-translate-y-[1px] active:translate-y-0 cursor-pointer'
                }`}
                title={readyUploadedItems.length === 0 ? "Attendez la fin du téléversement des fichiers..." : "Créer un lien de partage"}
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">Créer le lien de partage</span>
                <ChevronRight className="hidden sm:inline w-3.5 h-3.5 opacity-90 shrink-0" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className={`flex-1 w-full overflow-y-auto px-4 md:px-8 pt-2 pb-4 ${!isLoading && uploadedItems.length === 0 ? 'flex flex-col items-center justify-center min-h-[70vh]' : ''}`}>
        <CloudTopLoaderBar active={Boolean(isLoading && uploadedItems.length > 0)} colorClass="bg-orange-500" />
        {isLoading && uploadedItems.length === 0 ? (
          <div className="w-full max-w-7xl mx-auto pt-2">
            <div className="flex items-center gap-2 mb-3">
              <SkeletonWaveBox className="h-4 w-52 rounded-md" />
            </div>
            <SkeletonCardGrid
              count={8}
              aspect="square"
              gridClassName="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3"
            />
          </div>
        ) : uploadedItems.length === 0 ? (
          <div className="w-full flex flex-col items-center justify-center my-auto">
            <button
              onClick={onOpenAddMenu}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0 && onFilesDropped) {
                  onFilesDropped(Array.from(e.dataTransfer.files));
                }
              }}
              className="w-36 h-36 sm:w-48 sm:h-48 border-3 border-dashed border-stone-400 hover:border-orange-500 bg-white hover:bg-orange-50/20 rounded-3xl flex flex-col items-center justify-center text-stone-600 hover:text-orange-600 transition-all group cursor-pointer shadow-[6px_6px_0px_0px_#1c1917]"
            >
              <Plus className="w-10 h-10 sm:w-12 sm:h-12 transition-transform group-hover:scale-110 mb-2" />
              <span className="text-sm sm:text-base font-extrabold">Ajouter</span>
            </button>
          </div>
        ) : (
          <div className="w-full max-w-7xl mx-auto">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/85 dark:bg-[#111B33]/85 border border-slate-200/80 dark:border-slate-700/60 backdrop-blur-md text-[11px] font-semibold text-slate-600 dark:text-slate-300 shadow-2xs">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Synchronisés sur votre espace StudyCloud — vos fichiers restent disponibles ici même après la création d’un lien pour en créer d’autres ou en ajouter.</span>
              </span>
              <span className="text-[10.5px] text-orange-600 dark:text-orange-400 font-bold shrink-0">
                Cliquez sur l’œil pour lire un fichier
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3 mt-1">
            {uploadedItems.map((item) => {
              const lock = getLockInfo(item);
              const isSelected = selectedItemIds.includes(item.id);
              const isImg = isImageEntry(item);
              const isVid = !isImg && isVideoEntry(item);
              const resolvedUrl = resolvePreviewUrl(item.url);
              const imgKey = `${item.id}:${resolvedUrl}`;
              const imgLoaded = Boolean(loadedImageIds[imgKey]);
              return (
              <div
                key={item.id}
                onClick={() => {
                  if (lock.isLocked) return;
                  setSelectedItemIds((prev) =>
                    prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                  );
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  handleOpenPreview(item);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (lock.isLocked) return;
                  setActiveLongPressItem(item);
                }}
                onTouchStart={() => { if (!lock.isLocked) handleTouchStart(item); }}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onMouseDown={() => { if (!lock.isLocked) handleTouchStart(item); }}
                onMouseUp={handleTouchEnd}
                onMouseLeave={handleTouchEnd}
                style={{ WebkitTouchCallout: 'none' }}
                className={`aspect-square bg-[#2A2B2E] border rounded-2xl p-2 flex flex-col justify-between shadow-md transition-all relative group select-none ${
                  lock.isLocked
                    ? 'opacity-50 pointer-events-none cursor-not-allowed border-stone-700'
                    : isSelected
                      ? 'border-orange-500 ring-2 ring-orange-500 bg-orange-950/30 hover:shadow-xl cursor-pointer'
                      : 'border-stone-800 hover:border-stone-600 hover:shadow-xl cursor-pointer'
                }`}
              >
                <UploadLockOverlay lock={lock} />
                <div className="flex-1 w-full h-full flex items-center justify-center overflow-hidden rounded-xl bg-[#1E1F22] relative mb-1.5">
                  {/* Top-left: Selection checkbox (zero overlap with options/delete!) */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (lock.isLocked) return;
                      setSelectedItemIds((prev) =>
                        prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                      );
                    }}
                    className={`absolute top-1.5 left-1.5 z-20 w-5 h-5 rounded-md border flex items-center justify-center transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-orange-500 border-white text-white shadow-md'
                        : 'bg-black/55 border-white/60 text-transparent hover:border-orange-400'
                    }`}
                    title={isSelected ? 'Désélectionner' : 'Sélectionner'}
                  >
                    <Check className="w-3 h-3 stroke-[3]" />
                  </button>

                  {/* Preview media */}
                  {isImg && resolvedUrl && !failedImageIds[imgKey] ? (
                    <>
                      {!imgLoaded && <SkeletonWaveBox className="absolute inset-0 w-full h-full rounded-xl" />}
                      <img
                        src={resolvedUrl}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        className={`w-full h-full object-cover transition-opacity duration-300 ${imgLoaded ? 'opacity-100' : 'opacity-0'}`}
                        onLoad={() => {
                          setLoadedImageIds((prev) => (prev[imgKey] ? prev : { ...prev, [imgKey]: true }));
                        }}
                        onError={() => {
                          setFailedImageIds((prev) => (prev[imgKey] ? prev : { ...prev, [imgKey]: true }));
                        }}
                      />
                    </>
                  ) : isVid && resolvedUrl ? (
                    <div className="w-full h-full relative bg-black flex items-center justify-center">
                      <video
                        src={`${resolvedUrl}#t=0.5`}
                        preload="metadata"
                        muted
                        playsInline
                        className="w-full h-full object-cover opacity-85"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                        <div className="w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center shadow-lg">
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-stone-300">
                      <FileIconBadge fileName={item.name} size={36} />
                    </div>
                  )}

                  {/* Top-right: Options button (and Delete hover button beside it without overlapping checkbox) */}
                  <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenClearConfirm([item.id]);
                      }}
                      className="w-5 h-5 bg-black/70 hover:bg-red-600 text-red-300 hover:text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                      title="Supprimer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveLongPressItem(activeLongPressItem?.id === item.id ? null : item);
                      }}
                      className="w-5 h-5 bg-black/70 hover:bg-black text-stone-200 shadow-sm rounded-full flex items-center justify-center transition-colors cursor-pointer"
                      title="Options"
                    >
                      <MoreVertical className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Bottom-right: Direct File Preview / Reader Button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenPreview(item);
                    }}
                    className="absolute bottom-1.5 right-1.5 z-20 h-6 px-2 rounded-lg bg-black/75 hover:bg-orange-500 text-white text-[10px] font-bold flex items-center gap-1 shadow-md transition-colors cursor-pointer"
                    title="Aperçu / Lire ce fichier"
                  >
                    <Eye className="w-3 h-3 shrink-0" />
                    <span className="hidden sm:inline">Aperçu</span>
                  </button>
                </div>
                <div className="px-0.5">
                  <p className="text-[10px] font-semibold text-stone-100 line-clamp-2 break-all leading-tight" title={item.name}>
                    {item.name}
                  </p>
                  <p className="text-[8.5px] text-stone-400">
                    {formatFileSize(item.size)}
                  </p>
                </div>

                {/* Lightweight popover context menu attached to item */}
                {activeLongPressItem?.id === item.id && (
                  <>
                    <div 
                      className="fixed inset-0 z-20" 
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveLongPressItem(null);
                      }} 
                    />
                    <div 
                      className="absolute z-30 top-10 right-2 w-44 bg-stone-900 rounded-xl shadow-2xl border border-stone-800 p-1 flex flex-col gap-0.5 text-stone-100 animate-in fade-in zoom-in-95 duration-150"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="px-2.5 py-1.5 border-b border-stone-800 flex items-center justify-between">
                        <span className="text-[10px] font-bold text-stone-200 truncate">{item.name}</span>
                        <button type="button" onClick={() => setActiveLongPressItem(null)} className="text-stone-400 hover:text-stone-200">
                          <X className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveLongPressItem(null);
                          handleOpenPreview(item);
                        }}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-stone-800 rounded-lg transition-colors cursor-pointer text-left"
                      >
                        <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Aperçu / Lire</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          handleSelectAll();
                          setActiveLongPressItem(null);
                        }}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-medium text-stone-200 hover:bg-stone-800 rounded-lg transition-colors cursor-pointer text-left"
                      >
                        <span className="w-3.5 h-3.5 flex items-center justify-center bg-orange-950 text-orange-400 rounded text-[9px] font-bold">✓</span>
                        <span>Tout cocher</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReplacingItemId(item.id);
                          setActiveLongPressItem(null);
                          if (replaceInputRef.current) {
                            replaceInputRef.current.click();
                          }
                        }}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-medium text-stone-200 hover:bg-stone-800 rounded-lg transition-colors cursor-pointer text-left"
                      >
                        <span className="w-3.5 h-3.5 flex items-center justify-center bg-blue-950 text-blue-400 rounded text-[9px] font-bold">↻</span>
                        <span>Remplacer</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveLongPressItem(null);
                          onOpenClearConfirm([item.id]);
                        }}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-medium text-red-400 hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer text-left"
                      >
                        <span className="w-3.5 h-3.5 flex items-center justify-center bg-red-950 text-red-400 rounded text-[9px] font-bold">✕</span>
                        <span>Supprimer</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
              );
            })}

            <button
              type="button"
              onClick={onOpenAddMenu}
              className="aspect-square border border-dashed border-stone-300 hover:border-orange-500 bg-stone-50/50 hover:bg-orange-50/20 rounded-xl flex flex-col items-center justify-center text-stone-500 hover:text-orange-600 transition-all group cursor-pointer"
            >
              <Plus className="w-5 h-5 transition-transform group-hover:scale-110 mb-0.5" />
              <span className="text-[10px] font-medium">Ajouter</span>
            </button>
          </div>
          </div>
        )}

        <input
          type="file"
          ref={replaceInputRef}
          className="hidden"
          onChange={handleReplaceFileSelected}
        />

        {/* Selection Action Floating Menu */}
        {selectedItemIds.length > 0 && (
          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 bg-stone-900 text-stone-100 border border-stone-800 shadow-2xl rounded-2xl px-4 py-3 flex items-center gap-4 animate-in fade-in slide-in-from-bottom-4 duration-200">
            <span className="text-xs font-bold text-stone-300">
              {selectedItemIds.length} sélectionné{selectedItemIds.length > 1 ? 's' : ''}
            </span>
            <div className="h-4 w-px bg-stone-700"></div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelectedItemIds([])}
                className="px-3 py-1.5 bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Décocher
              </button>
              <button
                onClick={() => {
                  const items = uploadedItems.filter((i) => selectedItemIds.includes(i.id));
                  if (items.length > 0) {
                    onOpenCreateShareLink(items);
                    setSelectedItemIds([]);
                  }
                }}
                className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                title="Créer un lien"
              >
                <Link className="w-3.5 h-3.5" />
                <span>Créer un lien</span>
              </button>
              <button
                onClick={() => {
                  onOpenClearConfirm(selectedItemIds);
                }}
                className="px-3 py-1.5 bg-red-950 hover:bg-red-900 text-red-300 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                {selectedItemIds.length > 1 ? 'Tout supprimer' : 'Supprimer'}
              </button>
            </div>
          </div>
        )}

        <div className="h-48 w-full shrink-0"></div>
      </div>
    </div>
  );
};
