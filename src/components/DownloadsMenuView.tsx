import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Search,
  X,
  Download,
  FileText,
  Image as ImageIcon,
  Film,
  Music,
  Play,
  Trash2,
  Check,
  BookOpen,
  Maximize2,
  Minimize2,
  Copy
} from 'lucide-react';
import { getDownloadedFiles, removeDownloadedFile, DownloadedItem } from '../services/downloadsManager';
import { useBackHandler } from '../services/backNavigation';
import { getFileBlobUrl } from '../services/localFileStorage';
import { CloudDataStore } from '../services/cloudDataStore';
import { CloudStorageAPI } from '../services/cloudStorageService';
import { useDownloadsList } from '../hooks/useCloudQueries';
import { invalidateCloudQueries } from '../services/queryClient';
import { getWorkerApiUrl } from '../services/api';
import { ModernVideoPlayer } from './ModernVideoPlayer';
import { ModernImageViewer } from './ModernImageViewer';
import { ModernDocumentViewer } from './ModernDocumentViewer';
import { ModernAudioPlayer } from './ModernAudioPlayer';
import { DocumentCardPreview } from './DocumentCardPreview';
import { ImageCardPreview } from './ImageCardPreview';
import { VideoCardPreview } from './VideoCardPreview';
import { AudioCardPreview } from './AudioCardPreview';
import { SkeletonCardGrid, CloudTopLoaderBar } from './SkeletonWave';
import { useProgressiveGridReveal } from '../hooks/useProgressiveGridReveal';
import { HeaderMenuControls, applyFileSorting, type SortOption, parseSizeToBytes } from './HeaderMenuControls';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { ViewerFitButton } from './ViewerFitButton';
import { useViewerExpandLevel, setViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';
import { getDocumentTheme, resolveUnifiedMediaKind, CLOUD_GRID, CLOUD_CARD } from '../utils/fileTypeTheme';

interface DownloadsMenuViewProps {
  onBack: () => void;
  onOpenStudySpace?: (file?: any, folderName?: string, folderFiles?: any[]) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const DownloadsMenuView: React.FC<DownloadsMenuViewProps> = ({
  onBack,
  onOpenStudySpace,
  isFullscreen = false,
  onToggleFullscreen
}) => {
  const { data: serverDownloads, isLoading: isDownloadsQueryLoading, isFetching: isDownloadsFetching } = useDownloadsList();
  const [downloadedList, setDownloadedList] = useState<DownloadedItem[]>(() => {
    const storeDls = CloudDataStore.getState().downloads;
    return Array.isArray(storeDls) && storeDls.length > 0 ? storeDls : getDownloadedFiles();
  });
  const [loading, setLoading] = useState(() => {
    const s = CloudDataStore.getState();
    return !s.loaded.downloads && (!Array.isArray(s.downloads) || s.downloads.length === 0) && getDownloadedFiles().length === 0;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('recent');
  const [selectedItem, setSelectedItem] = useState<DownloadedItem | null>(null);
  useBackHandler(Boolean(selectedItem), () => setSelectedItem(null), 'downloads-viewer');
  const [resolvedBlobUrl, setResolvedBlobUrl] = useState<string>('');
  const [isViewerMaximized, setIsViewerMaximized] = useState(false);
  const viewerExpandLevel = useViewerExpandLevel();
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    if (serverDownloads && Array.isArray(serverDownloads)) {
      setDownloadedList(serverDownloads);
      CloudDataStore.setDownloads(serverDownloads);
      setLoading(false);
    } else if (!isDownloadsQueryLoading) {
      setLoading(false);
    }
  }, [serverDownloads, isDownloadsQueryLoading]);

  // Résolution du blob URL
  useEffect(() => {
    if (!selectedItem) {
      setResolvedBlobUrl('');
      return;
    }
    let isMounted = true;
    if (selectedItem.id) {
      getFileBlobUrl(selectedItem.id)
        .then((url) => {
          if (isMounted && url) {
            setResolvedBlobUrl(url);
          }
        })
        .catch(() => { });
    }
    return () => {
      isMounted = false;
    };
  }, [selectedItem?.id]);

  // Réinitialiser le mode plein écran à la sortie
  useEffect(() => {
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Fonction universelle de fermeture du lecteur (ou réduction si agrandi)
  const handleCloseReader = () => {
    setSelectedItem(null);
    setIsViewerMaximized(false);
    resetViewerExpand();
  };

  // Gestion de la touche Échap pour réduire ou fermer le lecteur à paliers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewerExpandLevel > 1) {
          setViewerExpandLevel((viewerExpandLevel - 1) as any);
        } else if (isViewerMaximized || viewerExpandLevel === 1) {
          setIsViewerMaximized(false);
          resetViewerExpand();
        } else if (selectedItem) {
          setSelectedItem(null);
          setIsViewerMaximized(false);
          resetViewerExpand();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerExpandLevel, isViewerMaximized, selectedItem]);

  const handleDeleteItem = async (id: string) => {
    const target = downloadedList.find(item => item.id === id);
    if (!window.confirm(`Retirer "${target?.name || 'cet élément'}" de vos téléchargements ?`)) return;
    removeDownloadedFile(id);
    CloudDataStore.setDownloads((CloudDataStore.getState().downloads || []).filter((d: any) => d.id !== id) as any);
    setDownloadedList(prev => prev.filter(item => item.id !== id));
    if (selectedItem?.id === id) {
      setSelectedItem(null);
      setIsViewerMaximized(false);
      resetViewerExpand();
    }
    showToast('Élément retiré de vos téléchargements');
    await CloudStorageAPI.deleteDownload(id).catch(() => { });
    invalidateCloudQueries.downloads().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
  };

  const filteredItems = useMemo(() => {
    let list = downloadedList;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(d => (d.name || '').toLowerCase().includes(q));
    }
    return applyFileSorting(list, sortOption);
  }, [downloadedList, searchQuery, sortOption]);

  const {
    visibleCount,
    hasMore,
    remainingCount,
    sentinelRef,
    loadMore,
    getRevealStyle,
  } = useProgressiveGridReveal(filteredItems.length, {
    initialBatch: 24,
    stepBatch: 24,
    resetKey: `${searchQuery}|${sortOption}`,
  });

  const displayedItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const totalDownloadBytes = useMemo(() => {
    return filteredItems.reduce((acc, f) => acc + parseSizeToBytes(f?.size, f?.sizeBytes), 0);
  }, [filteredItems]);

  const formattedDownloadSize = useMemo(() => {
    if (totalDownloadBytes > 0) {
      if (totalDownloadBytes < 1024) return `${totalDownloadBytes} o`;
      if (totalDownloadBytes < 1024 * 1024) return `${(totalDownloadBytes / 1024).toFixed(1)} Ko`;
      if (totalDownloadBytes < 1024 * 1024 * 1024) return `${(totalDownloadBytes / (1024 * 1024)).toFixed(1)} Mo`;
      return `${(totalDownloadBytes / (1024 * 1024 * 1024)).toFixed(1)} Go`;
    }
    return '0 Mo';
  }, [totalDownloadBytes]);

  const renderReader = (item: DownloadedItem) => {
    const name = item.name || 'Fichier';
    const mediaKind = resolveUnifiedMediaKind(item);
    const isVid = mediaKind === 'video';
    const isImg = mediaKind === 'image';
    const isAud = mediaKind === 'audio';
    const baseUrl = getWorkerApiUrl().replace(/\/+$/, '');
    const cleanUrl = (item.url && !item.url.startsWith('blob:')) ? item.url : '';
    const fallbackStream = item.id ? `${baseUrl}/api/cloud/stream/${encodeURIComponent(item.id)}` : '';
    const url = resolvedBlobUrl || cleanUrl || fallbackStream;

    return (
      <div className={`w-full h-full flex flex-col bg-[#04060A] text-white overflow-hidden select-none max-md:pb-16 ${viewerExpandLevel >= 2
        ? 'fixed inset-0 z-50 w-screen h-screen'
        : ''
        }`}>
        <div className="sticky top-0 z-20 w-full bg-[#04060A]/95 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shadow-md shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <p className="text-xs sm:text-sm font-bold text-white truncate max-w-[200px]" title={name}>
              {name}
            </p>
            {item.size && (
              <span className="text-[10px] text-sky-400 font-semibold truncate">
                {item.size}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenStudySpace && (
              <button
                type="button"
                onClick={() => onOpenStudySpace(item as any, 'Téléchargements', downloadedList as any[])}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-all cursor-pointer shadow-sm active:scale-95 bg-[#04060A] hover:bg-emerald-950 text-emerald-400 border-white/10 hover:border-emerald-500/50"
                title="Ouvrir dans le Menu de création"
              >
                <BookOpen className="w-3.5 h-3.5 stroke-[2.2]" />
              </button>
            )}

            {/* Bouton d'agrandissement de cadre (uniquement pour vidéo) */}
            {isVid && <ViewerFitButton />}

            {/* Super Agrandissement Progressif (Desktop uniquement) */}
            <ViewerSuperExpandButton
              expandLevel={viewerExpandLevel}
              onExpandChange={(lvl) => {
                if (lvl >= 1) setIsViewerMaximized(true);
                else setIsViewerMaximized(false);
                setViewerExpandLevel(lvl);
              }}
            />

            <button
              type="button"
              onClick={() => {
                const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
                const isExpanded = isMobile ? viewerExpandLevel >= 2 : Boolean(isViewerMaximized || viewerExpandLevel >= 1);
                if (isExpanded) {
                  setIsViewerMaximized(false);
                  resetViewerExpand();
                } else {
                  setIsViewerMaximized(true);
                  setViewerExpandLevel(isMobile ? 2 : 1);
                }
              }}
              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-all cursor-pointer shadow-sm active:scale-95 ${(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 ring-2 ring-blue-400/40' : 'bg-black/60 hover:bg-blue-600/80 text-white border-white/10'
                }`}
              title={(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? 'Réduire la vue' : (typeof window !== 'undefined' && window.innerWidth < 768 ? 'Agrandir en plein écran' : 'Agrandir le document')}
            >
              {(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? <Minimize2 className="w-3.5 h-3.5 stroke-[2.2]" /> : <Maximize2 className="w-3.5 h-3.5 stroke-[2.2]" />}
            </button>
            <button
              type="button"
              onClick={handleCloseReader}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-rose-600/80 hover:bg-rose-600 text-white flex items-center justify-center border border-rose-400/40 transition-colors cursor-pointer shadow-sm active:scale-95"
              title="Fermer le lecteur"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        <div className="flex-1 w-full h-full min-h-0 flex items-center justify-center p-2 overflow-hidden">
          {isVid ? (
            <ModernVideoPlayer
              src={url}
              fileName={name}
              fileId={item.id}
              fileSize={item.size}
              autoPlay={true}
              className="w-full h-full max-h-[calc(100vh-180px)] rounded-2xl"
            />
          ) : isImg ? (
            <ModernImageViewer
              src={url}
              alt={name}
              fileName={name}
              fileId={item.id}
              fileSize={item.size}
              className="w-full h-full max-h-[calc(100vh-180px)] rounded-2xl"
            />
          ) : isAud ? (
            <ModernAudioPlayer
              fileId={item.id}
              src={url}
              fileName={name}
              fileSize={item.size}
              autoPlay={true}
              className="w-full h-full border-0 rounded-none shadow-none"
            />
          ) : (
            <ModernDocumentViewer
              fileId={item.id}
              url={url}
              fileName={name}
              fileSize={item.size}
              className="w-full h-full border-0 rounded-none shadow-none"
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`flex-1 flex flex-col w-full min-h-screen ${CLOUD_CARD.pageSurface} text-stone-900 dark:text-slate-100 select-none animate-in fade-in duration-200`}>
      {/* Toast */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 px-4 py-2.5 bg-black/90 text-white border border-white/20 rounded-xl shadow-2xl text-xs sm:text-sm font-semibold flex items-center gap-2 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* EN-TÊTE FIXE DU MENU TÉLÉCHARGEMENTS */}
      <header className={`sticky top-0 z-30 w-full bg-white/95 dark:bg-[#0B101B]/95 backdrop-blur-md px-2 sm:px-6 md:px-10 lg:px-12 py-2 sm:py-2.5 ${CLOUD_CARD.headerBorder} shadow-xs ${(isViewerMaximized && selectedItem) ? 'hidden' : (selectedItem ? 'hidden md:block' : '')}`}>
        <div className="w-full flex items-center justify-between gap-1.5 sm:gap-4">
          {/* GAUCHE : Bouton Retour et Titre */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isViewerMaximized || viewerExpandLevel >= 1) {
                  setIsViewerMaximized(false);
                  resetViewerExpand();
                } else if (selectedItem) {
                  setSelectedItem(null);
                  setIsViewerMaximized(false);
                  resetViewerExpand();
                } else {
                  resetViewerExpand();
                  onBack();
                }
              }}
              className="flex items-center gap-1.5 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-full bg-[#04060A] hover:bg-[#121826] text-white border border-stone-700/50 transition-all cursor-pointer active:scale-95 shadow-sm font-bold text-xs"
              title={isViewerMaximized ? "Réduire la vue" : selectedItem ? "Fermer la vue" : "Retour au gestionnaire de fichiers"}
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
              <span className="hidden xs:inline">{isViewerMaximized ? "Réduire" : "Retour"}</span>
            </button>

            <div className="hidden sm:block">
              <h1 className="text-xs sm:text-sm md:text-base font-black text-stone-900 dark:text-white leading-tight">
                Téléchargements
              </h1>
              <p className="text-[10px] sm:text-[11px] font-semibold text-sky-600 dark:text-sky-400 leading-tight">
                {filteredItems.length} fichier{filteredItems.length > 1 ? 's' : ''} • {formattedDownloadSize}
              </p>
            </div>
          </div>

          {/* MILIEU : Barre de Recherche */}
          <div className="flex-1 min-w-0 max-w-xs sm:max-w-sm md:max-w-md mx-auto relative flex items-center px-0.5 sm:px-2">
            <div className="w-full flex items-center bg-[#04060A] hover:bg-[#0A0E18] focus-within:bg-[#0A0E18] focus-within:ring-2 focus-within:ring-sky-500/50 border border-stone-700/50 rounded-full px-2.5 sm:px-4 py-1 sm:py-1.5 transition-all shadow-inner gap-1.5 sm:gap-2">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400/80 shrink-0 stroke-[2.2]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher dans Téléchargements..."
                className="w-full min-w-0 bg-transparent text-[11px] sm:text-sm text-white placeholder:text-slate-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-0.5 sm:p-1 text-slate-300 hover:text-white rounded-full hover:bg-slate-800 transition-colors shrink-0"
                >
                  <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* DROITE : Espace d'étude & Fullscreen & 3 traits */}
          <div className="shrink-0 flex items-center gap-1 sm:gap-2">
            {onOpenStudySpace && (
              <button
                type="button"
                onClick={() => onOpenStudySpace(selectedItem || undefined, 'Téléchargements', downloadedList as any[])}
                className="hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#04060A] hover:bg-[#101827] text-emerald-400 border border-emerald-500/30 transition-all font-bold text-xs cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Menu de création</span>
              </button>
            )}

            {/* Bouton Plein écran (entouré en rouge) + Bouton 3 traits derrière lui */}
            <HeaderMenuControls
              isFullscreen={isFullscreen}
              onToggleFullscreen={onToggleFullscreen}
              sortOption={sortOption}
              onSortChange={setSortOption}
            />
          </div>
        </div>
      </header>

      {/* DISPOSITION SPLIT */}
      <div className={`flex-1 flex flex-col md:flex-row w-full overflow-hidden relative ${selectedItem ? 'h-full flex-1 min-h-0 max-md:bg-[#04060A] overscroll-none' : 'min-h-[calc(100vh-120px)]'}`}>
        {/* PANNEAU DE GAUCHE : GRILLE CARRÉE UNIFIÉE DES TÉLÉCHARGEMENTS */}
        <div className={`overflow-y-auto px-2.5 sm:px-6 py-4 pb-64 ${((isViewerMaximized || viewerExpandLevel >= 1) && selectedItem)
          ? 'hidden'
          : selectedItem
            ? 'hidden md:block md:w-5/12 lg:w-5/12 xl:w-5/12 border-0 md:border-r border-stone-200/90 dark:border-white/10'
            : 'w-full px-2.5 sm:px-6 md:px-10 lg:px-12'
          }`}>
          {!loading && filteredItems.length > 0 && (
            <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider} mb-3`}>
              <span className="text-[11px] sm:text-xs font-bold text-stone-600 dark:text-slate-400">
                {filteredItems.length} fichier{filteredItems.length > 1 ? 's' : ''} téléchargé{filteredItems.length > 1 ? 's' : ''}
              </span>
            </div>
          )}

          <CloudTopLoaderBar active={isDownloadsFetching && !(loading && filteredItems.length === 0)} colorClass="bg-sky-500" />

          {(loading || (isDownloadsQueryLoading && filteredItems.length === 0)) ? (
            <SkeletonCardGrid count={12} gridClassName={selectedItem ? CLOUD_GRID.split : CLOUD_GRID.full} />
          ) : filteredItems.length === 0 ? (
            <div className="py-20 text-center text-stone-500 dark:text-slate-400">
              {sortOption === 'duplicates' ? (
                <Copy className="w-12 h-12 mx-auto mb-3 opacity-40 stroke-[1.5] text-rose-500" />
              ) : (
                <Download className="w-12 h-12 mx-auto mb-3 opacity-30 stroke-[1.5] text-sky-500" />
              )}
              <p className={`text-sm font-bold ${sortOption === 'duplicates' ? 'text-rose-500' : 'text-stone-800 dark:text-white'}`}>
                {sortOption === 'duplicates'
                  ? 'Aucun résultat pour les doublons'
                  : 'Aucun fichier téléchargé'}
              </p>
              <p className="text-xs text-stone-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                {sortOption === 'duplicates'
                  ? 'Tous vos fichiers téléchargés sont uniques dans la base de données. Aucun doublon détecté.'
                  : "Les fichiers téléchargés s'afficheront ici avec leur aperçu unifié."}
              </p>
              {sortOption === 'duplicates' && (
                <button
                  type="button"
                  onClick={() => setSortOption('recent')}
                  className="mt-3 px-4 py-1.5 rounded-full bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
                >
                  Afficher tous les téléchargements
                </button>
              )}
            </div>
          ) : (
            <>
            <div className={selectedItem ? CLOUD_GRID.split : CLOUD_GRID.full}>
              {displayedItems.map((item, idx) => {
                const isSelected = selectedItem?.id === item.id;
                const name = item.name || 'Fichier';
                const mediaKind = resolveUnifiedMediaKind(item);
                const isDoc = mediaKind === 'document';
                const theme = isDoc ? getDocumentTheme(item) : null;

                if (isDoc && theme) {
                  return (
                    <div
                      key={item.id}
                      style={{ background: theme.bg, ...getRevealStyle(idx) }}
                      onClick={() => {
                        if (selectedItem?.id === item.id) handleCloseReader();
                        else setSelectedItem(item);
                      }}
                      className={`cloud-card-reveal group relative ${CLOUD_CARD.squareRadius} ${isSelected ? '!border-sky-400 ring-2 ring-sky-400/80 scale-[1.01]' : theme.border} p-1.5 sm:p-2 flex flex-col justify-between ${theme.shadow} transition-all cursor-pointer select-none overflow-hidden hover:brightness-105`}
                    >
                      <div className="flex items-center justify-between gap-1 z-20 relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteItem(item.id);
                          }}
                          className={`${CLOUD_CARD.menuBtn} hover:bg-rose-600 hover:border-rose-400 cursor-pointer active:scale-90`}
                          title="Retirer des téléchargements"
                        >
                          <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <span className={CLOUD_CARD.sizeBadge}>
                          {item.size || 'DOC'}
                        </span>
                      </div>

                      <div className="flex-1 w-full my-1 overflow-hidden rounded-md bg-white relative shadow-inner border border-black/15 pointer-events-none">
                        <DocumentCardPreview doc={item as any} />
                      </div>

                      <div className="px-0.5 mb-0.5">
                        <p className="text-[8.5px] sm:text-[10px] font-black text-white truncate drop-shadow-sm leading-tight" title={name}>
                          {name}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-0.5 sm:pt-1 border-t border-white/20 gap-1">
                        <span className={`text-[6.5px] sm:text-[8px] font-black px-1 sm:px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0 border leading-none ${theme.badge}`}>
                          {theme.typeBadge}
                        </span>
                        <span className="text-[7px] sm:text-[8px] font-bold text-white/80 truncate">
                          {item.date || 'Téléchargé'}
                        </span>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={item.id}
                    style={getRevealStyle(idx)}
                    onClick={() => {
                      if (selectedItem?.id === item.id) handleCloseReader();
                      else setSelectedItem(item);
                    }}
                    className={`cloud-card-reveal group relative ${CLOUD_CARD.squareRadius} bg-[#0A0E18] border transition-all duration-200 cursor-pointer select-none overflow-hidden ${isSelected
                      ? 'border-sky-400 ring-2 ring-sky-400/80 shadow-lg scale-[1.01]'
                      : 'border-stone-300/80 dark:border-white/10 hover:border-sky-400/70 shadow-sm'
                      }`}
                  >
                    <div className={`absolute inset-0 ${CLOUD_CARD.innerRadius} overflow-hidden pointer-events-none`}>
                      {mediaKind === 'image' ? (
                        <>
                          <ImageCardPreview img={item as any} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-black/15 group-hover:bg-black/5 transition-colors" />
                        </>
                      ) : mediaKind === 'video' ? (
                        <>
                          <VideoCardPreview vid={item as any} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-black/25 group-hover:bg-black/10 transition-colors" />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-white/95 text-stone-950 flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform duration-200">
                              <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-stone-950 translate-x-0.5" />
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <AudioCardPreview track={item as any} className="w-full h-full object-cover opacity-45 group-hover:scale-105 transition-transform duration-300" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center shadow-lg border border-white/30">
                              <Music className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
                            </div>
                          </div>
                        </>
                      )}

                      <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/60 to-transparent">
                        <p className="text-[8.5px] sm:text-[10.5px] font-bold text-white truncate drop-shadow-sm leading-tight" title={name}>
                          {name}
                        </p>
                      </div>
                    </div>

                    <div className="absolute top-1 sm:top-1.5 left-1 sm:left-1.5 z-20">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteItem(item.id);
                        }}
                        className={`${CLOUD_CARD.menuBtn} hover:bg-rose-600 hover:border-rose-400 cursor-pointer active:scale-90`}
                        title="Retirer des téléchargements"
                      >
                        <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>

                    <div className="absolute top-1 sm:top-1.5 right-1 sm:right-1.5 z-10 pointer-events-none">
                      <span className={CLOUD_CARD.sizeBadge}>
                        {item.size || 'HD'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            {hasMore && (
              <div ref={sentinelRef} className="pt-4 pb-8 flex justify-center">
                <button
                  type="button"
                  onClick={loadMore}
                  className="px-5 py-2 rounded-full bg-[#0A0E18] hover:bg-[#141B2D] text-sky-300 border border-sky-500/40 text-xs font-bold transition-all cursor-pointer shadow-lg active:scale-95"
                >
                  Afficher la suite ({remainingCount} restants)
                </button>
              </div>
            )}
            </>
          )}
        </div>

        {/* PANNEAU DE DROITE : LECTEUR */}
        {selectedItem && (
          <div className={`animate-in fade-in duration-150 flex flex-col bg-[#04060A] ${
            viewerExpandLevel >= 2
              ? 'fixed inset-0 z-50 w-screen h-screen'
              : (isViewerMaximized || viewerExpandLevel >= 1)
                ? 'w-full flex-1 h-full min-h-0'
                : 'w-full flex-1 h-full min-h-0 md:w-7/12 lg:w-7/12 xl:w-7/12 border-0 md:border-l border-white/10'
          } ${(!isViewerMaximized && viewerExpandLevel < 1) ? 'md:w-7/12 md:border-l' : ''}`}>
            {renderReader(selectedItem)}
          </div>
        )}
      </div>
    </div>
  );
};

