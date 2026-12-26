import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Music,
  Search,
  Plus,
  Star,
  Share2,
  Download,
  Trash2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Volume2,
  VolumeX,
  RotateCcw,
  RotateCw,
  X,
  Menu,
  BookOpen,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Check,
  Link,
  Lock,
  FolderInput,
  Copy,
  Pin,
  Pencil,
  FolderArchive,
  LayoutGrid,
  List
} from 'lucide-react';
import { CloudStorageAPI } from '../services/cloudStorageService';
import { useBackHandler } from '../services/backNavigation';
import { CloudDataStore, isItemDeleted, markItemDeleted, unmarkItemDeleted, isMesFichiersItem } from '../services/cloudDataStore';
import { LocalSyncReplication } from '../services/localSyncReplication';
import { useAudioList } from '../hooks/useCloudQueries';
import { invalidateCloudQueries } from '../services/queryClient';
import { storeFileBlob, getFileBlobUrl, getFileBlob, deleteFileBlob, storeThumbnailData } from '../services/localFileStorage';
import { compressFile } from '../utils/fileCompressor';
import { extractAudioCover, generateAudioCreatorCover, extractAudioMetadataWithTags, getCachedMediaThumbnail, setCachedMediaThumbnail, isRealEmbeddedArtwork, probeAudioDuration, getAudioBlobDuration } from '../services/mediaPreviewService';

import { FileItem } from './Page1FilesMenuView';
import { UploadQueue } from '../services/uploadQueue';
import { AudioCardPreview } from './AudioCardPreview';
import { SkeletonAudioList, SkeletonCardGrid, CloudTopLoaderBar } from './SkeletonWave';
import { getWorkerApiUrl } from '../services/api';
import { ClasseurCreatedFolder, lightenColor } from './Folder3DModels';
import { HeaderMenuControls, applyFileSorting, type SortOption, parseSizeToBytes, isItemPinned } from './HeaderMenuControls';
import { validateFilesForMenuAsync, CATEGORY_LABELS, isWhatsAppAudio } from '../services/fileTypeValidator';
import { IncompatibleFormatModal, IncompatibleAlertInfo } from './IncompatibleFormatModal';
import { handleNativeShare } from '../utils/nativeShare';
import { ensureFileExtension } from '../utils/fileExtensionHelper';
import { computeSmartMenuStyle, useSmartContextMenuClose } from '../hooks/useContextMenuPosition';
import { useGlobalAudio } from '../context/GlobalAudioContext';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { ViewerHeaderActionsMenu } from './ViewerHeaderActionsMenu';
import { useViewerExpandLevel, setViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';
import { resolveRealFileUrl, resolveDownloadableFileUrl, CLOUD_GRID, CLOUD_CARD } from '../utils/fileTypeTheme';

interface AudioMenuViewProps {
  onBack: () => void;
  onOpenStudySpace?: (file?: any, folderName?: string, folderFiles?: any[]) => void;
  onOpenCreateShareLink?: (items: any[]) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

function formatAudioTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

// Fonction utilitaire pour calculer le nom d'un doublon
const computeDuplicateName = (originalName: string, existingNames: string[]): string => {
  const hasExt = originalName.includes('.');
  const ext = hasExt ? originalName.substring(originalName.lastIndexOf('.')) : '';
  const base = hasExt ? originalName.substring(0, originalName.lastIndexOf('.')) : originalName;

  const regex = /^(.*?)(?:\s+(?:(?:\()?(\d+)(?:\))?|\(Copie\)))?$/;
  const match = base.match(regex);
  const cleanBase = (match && match[1]) ? match[1].trim() : base;

  let counter = 2;
  let candidate = `${cleanBase} ${counter}${ext}`;
  const lowerNames = existingNames.map(n => n.toLowerCase());
  while (lowerNames.includes(candidate.toLowerCase())) {
    counter++;
    candidate = `${cleanBase} ${counter}${ext}`;
  }
  return candidate;
};

const isExcludedFromAudio = (d: any): boolean => {
  if (!d || !d.id) return true;
  if (isMesFichiersItem(d)) return true;
  if (isItemDeleted(d.id)) return true;
  if (d.category === 'trash' || d.category === 'secure' || Boolean(d.isTrash) || Boolean(d.isSecure)) return true;
  if (d.isFolder || d.is_folder || d.isClasseurFolder) return true;
  if (typeof d.id === 'string' && (d.id.startsWith('folder_') || d.id.startsWith('cf_folder_') || d.id.startsWith('cf-folder-'))) return true;

  // Fichiers rattachés explicitement à un dossier du Classeur 3D
  const fId = d.folderId || d.folder_id || d.originalFolderId;
  if (fId && !['audio', 'root', 'default-folder', 'menu-audio', 'default'].includes(fId)) return true;
  if (d.r2Key && d.r2Key.includes('/classeur/')) return true;
  if (d.category === 'classeur' || d.category === 'classeur_folder') return true;

  // Si c'est un fichier d'étude spécifique
  if (d.category === 'study' || d.isStudyImport || d.is_study_import || d.isLeftMenuImport) return true;
  if (d.r2Key && d.r2Key.includes('/study/')) return true;
  if (d.folderName === 'Fichiers importés' || d.source === 'Espace détude' || d.source === "Espace d'étude") return true;

  // Reconnaissance directe d'un son : extension, mime type ou catégorie
  const ext = (d.extension || (d.name && d.name.includes('.') ? d.name.split('.').pop() : '') || '').toLowerCase();
  const isAudioExt = /^(mp3|wav|ogg|m4a|aac|flac|opus|wma|amr|weba|aiff|alac|mid|midi|caf|3ga)$/i.test(ext);
  const isAudioMime = typeof d.type === 'string' && d.type.startsWith('audio/');
  const isAudioNamed = typeof d.name === 'string' && /whatsapp audio/i.test(d.name);

  if (d.category === 'audio' || d.isAudio || isAudioExt || isAudioMime || isAudioNamed) {
    return false;
  }

  return true;
};

export const AudioMenuView: React.FC<AudioMenuViewProps> = ({
  onBack,
  onOpenStudySpace,
  onOpenCreateShareLink,
  isFullscreen = false,
  onToggleFullscreen
}) => {
  const { data: serverAudio, isLoading: isAudioQueryLoading, isFetching: isAudioFetching } = useAudioList();
  const [audioList, setAudioList] = useState<FileItem[]>(() => {
    return (CloudDataStore.getState().audio || []).filter(a => !isExcludedFromAudio(a));
  });
  const [loading, setLoading] = useState(() => !CloudDataStore.getState().loaded.audio && (CloudDataStore.getState().audio || []).length === 0);
  const [incompatibleAlertInfo, setIncompatibleAlertInfo] = useState<IncompatibleAlertInfo | null>(null);

  // ─── SOURCE PRINCIPALE : CloudDataStore (RAM, 0ms) ─────────────────────────
  useEffect(() => {
    const unsub = CloudDataStore.subscribe((state) => {
      if (state.audio) {
        setAudioList(prev => mergeAudioWithPending(state.audio, prev));
        if (state.loaded.audio || state.audio.length > 0) setLoading(false);
      }
    });
    return unsub;
  }, []);

  // Pagination / Chargement par lots (30 sons à la fois pour un DOM ultra-léger et zéro OOM)
  const BATCH_SIZE = 30;
  const [visibleCount, setVisibleCount] = useState<number>(BATCH_SIZE);
  const [audioViewMode, setAudioViewMode] = useState<'list' | 'grid'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('recent');
  const {
    currentTrack: globalCurrentTrack,
    isAudioPlaying,
    currentTime,
    duration,
    isAudioRepeat,
    isAudioShuffle,
    playTrack: globalPlayTrack,
    updateCurrentTrack,
    togglePlayPause,
    playAudio,
    pauseAudio,
    handleAudioNext,
    handleAudioPrev,
    toggleAudioRepeat,
    toggleAudioShuffle,
    seek: globalSeek,
    seekDelta: handleSeekDelta,
    stopAndClose: globalStopAndClose,
  } = useGlobalAudio();

  const selectedTrack = globalCurrentTrack;
  const setSelectedTrack = (t: FileItem | null | ((prev: FileItem | null) => FileItem | null)) => {
    const next = typeof t === 'function' ? t(globalCurrentTrack) : t;
    if (!next) {
      globalStopAndClose();
    } else if (
      globalCurrentTrack &&
      (globalCurrentTrack.id === next.id ||
        (globalCurrentTrack.name && globalCurrentTrack.name === next.name && globalCurrentTrack.size === next.size))
    ) {
      updateCurrentTrack(next);
    } else {
      globalPlayTrack(next, filteredAudio);
    }
  };
  const [isMobilePlayerOpen, setIsMobilePlayerOpen] = useState(false);
  const [isPlayerMenuOpen, setIsPlayerMenuOpen] = useState(false);
  const [isViewerMaximized, setIsViewerMaximized] = useState(false);
  const viewerExpandLevel = useViewerExpandLevel();
  const [isMobileScreen, setIsMobileScreen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 768 : false));
  useEffect(() => {
    const onResize = () => setIsMobileScreen(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const isPlayerExpanded = isMobileScreen ? viewerExpandLevel >= 2 : Boolean(isViewerMaximized || viewerExpandLevel >= 1);

  const handleCloseReader = useCallback(() => {
    setSelectedTrack(null);
    setIsMobilePlayerOpen(false);
    setIsViewerMaximized(false);
    resetViewerExpand();
    pauseAudio();
  }, [setSelectedTrack, pauseAudio]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isViewerMaximized || viewerExpandLevel >= 1) {
          setIsViewerMaximized(false);
          resetViewerExpand();
        } else if (selectedTrack && isMobilePlayerOpen) {
          handleCloseReader();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerExpandLevel, isViewerMaximized, selectedTrack, isMobilePlayerOpen, handleCloseReader]);

  // Mode sélection & menu 3 traits
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [activeMenuTrackId, setActiveMenuTrackId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modales de transfert (Déplacer / Créer une copie) vers le Classeur
  const [itemsToTransfer, setItemsToTransfer] = useState<FileItem[]>([]);
  const [isTransferPromptOpen, setIsTransferPromptOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  useBackHandler(isMobilePlayerOpen, () => setIsMobilePlayerOpen(false), 'audio-mobile-player');
  useBackHandler(isTransferModalOpen, () => setIsTransferModalOpen(false), 'audio-transfer-modal');
  useBackHandler(isSelectionMode, () => { setIsSelectionMode(false); setSelectedItemIds([]); }, 'audio-selection');
  const [transferMode, setTransferMode] = useState<'move' | 'copy'>('move');
  const [transferSelectedFolderIds, setTransferSelectedFolderIds] = useState<string[]>([]);
  const [transferNavFolderId, setTransferNavFolderId] = useState<string | null>(null);
  const [transferSearchQuery, setTransferSearchQuery] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);
  const [classeur3DFolders, setClasseur3DFolders] = useState<ClasseurCreatedFolder[]>([]);

  // Progression d'enregistrement et gestion d'erreurs en temps réel (comme dans Vidéos et Images)
  const [savingProgress, setSavingProgress] = useState<Record<string, number>>({});
  const [savingErrors, setSavingErrors] = useState<Record<string, string>>({});
  const savingIntervalsRef = useRef<Record<string, any>>({});
  const pendingAudioItemsRef = useRef<Map<string, FileItem>>(new Map());
  const duplicatingIdsRef = useRef<Set<string>>(new Set());

  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Helper pour fusionner les données serveur avec les sons en cours d'enregistrement (identique à Vidéos et Images)
  const mergeAudioWithPending = (serverList: any[], currentList: FileItem[]): FileItem[] => {
    if (!serverList || !Array.isArray(serverList)) return currentList || [];
    const cleanServer = serverList.filter(t => !isItemDeleted(t.id) && !isExcludedFromAudio(t));
    const serverIds = new Set(cleanServer.map(t => t.id));
    const pending = (currentList || []).filter(item =>
      !serverIds.has(item.id) &&
      !isItemDeleted(item.id) &&
      !isExcludedFromAudio(item) && (
        item.isUploading ||
        (savingProgress[item.id] !== undefined && savingProgress[item.id] < 100) ||
        pendingAudioItemsRef.current.has(item.id) ||
        cleanServer.length === 0
      )
    );
    const merged = cleanServer.length > 0 ? [...pending, ...(cleanServer as FileItem[])] : (pending.length > 0 ? pending : (cleanServer as FileItem[]));
    const seenIds = new Set<string>();
    return merged.filter(item => {
      if (!item || !item.id || isItemDeleted(item.id)) return false;
      if (seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    });
  };

  // Fermeture intelligente du menu 3 traits (clic extérieur, défilement, Escape)
  useSmartContextMenuClose(Boolean(activeMenuTrackId), () => setActiveMenuTrackId(null));

  // Animation et suivi en continu de la ligne de progression qui se remplit (comme dans Mes fichiers)
  const startSavingAnimation = (fileIds: string[]) => {
    if (!fileIds || fileIds.length === 0) return;

    setSavingProgress(prev => {
      const next = { ...prev };
      fileIds.forEach(id => {
        next[id] = Math.max(next[id] || 0, 12);
      });
      return next;
    });

    fileIds.forEach(id => {
      if (savingIntervalsRef.current[id]) {
        clearInterval(savingIntervalsRef.current[id]);
      }

      let current = 12;
      const interval = setInterval(() => {
        if (savingErrors[id]) {
          clearInterval(interval);
          delete savingIntervalsRef.current[id];
          return;
        }

        current += Math.floor(Math.random() * 15) + 12;
        if (current >= 100) {
          current = 100;
          clearInterval(interval);
          delete savingIntervalsRef.current[id];

          setSavingProgress(prev => ({ ...prev, [id]: 100 }));
          setTimeout(() => {
            setSavingProgress(curr => {
              const clean = { ...curr };
              delete clean[id];
              return clean;
            });
          }, 450);
        } else {
          setSavingProgress(prev => {
            if (prev[id] === undefined) return prev;
            return { ...prev, [id]: Math.max(prev[id], current) };
          });
        }
      }, 350);

      savingIntervalsRef.current[id] = interval;
    });
  };

  // Écoute en temps réel de la file d'attente d'upload liée au Cloudflare Worker (D1/R2)
  useEffect(() => {
    const unsubscribe = UploadQueue.subscribe((queueState) => {
      const activeProg: Record<string, number> = {};
      const activeErrs: Record<string, string> = {};

      queueState.tasks.forEach(task => {
        if (task.category === 'audio' || task.id.startsWith('aud-')) {
          if (task.status === 'uploading' || task.status === 'pending') {
            activeProg[task.id] = Math.max(task.progress || 12, 12);
          } else if (task.status === 'completed') {
            activeProg[task.id] = 100;
            if (savingIntervalsRef.current[task.id]) {
              clearInterval(savingIntervalsRef.current[task.id]);
              delete savingIntervalsRef.current[task.id];
            }
            // Mise à jour immédiate dès confirmation d'enregistrement en base en conservant les sons en cours
            CloudStorageAPI.getAudioList().then((data) => {
              if (data && Array.isArray(data)) {
                setAudioList(prev => mergeAudioWithPending(data, prev));
                CloudDataStore.setAudio(data as any);
                if (globalCurrentTrack) {
                  const updated = data.find(x => x.id === globalCurrentTrack.id || x.name === globalCurrentTrack.name);
                  if (updated) {
                    updateCurrentTrack(updated);
                  }
                }
              }
            }).catch(() => { });
          } else if (task.status === 'error') {
            activeErrs[task.id] = task.error || "Non enregistré sur le Cloud";
            if (savingIntervalsRef.current[task.id]) {
              clearInterval(savingIntervalsRef.current[task.id]);
              delete savingIntervalsRef.current[task.id];
            }
          }
        }
      });

      setSavingProgress(prev => {
        const next = { ...prev };
        Object.entries(activeProg).forEach(([id, pct]) => {
          if (pct >= 100) {
            next[id] = 100;
            setTimeout(() => {
              setSavingProgress(curr => {
                const clean = { ...curr };
                delete clean[id];
                return clean;
              });
            }, 450);
          } else {
            next[id] = Math.max(prev[id] || 0, pct);
          }
        });
        Object.keys(activeErrs).forEach(id => {
          delete next[id];
        });
        return next;
      });

      setSavingErrors(prev => {
        const next = { ...prev, ...activeErrs };
        queueState.tasks.forEach(task => {
          if ((task.status === 'uploading' || task.status === 'completed') && next[task.id]) {
            delete next[task.id];
          }
        });
        return next;
      });
    });

    const handleUploadedEvent = (e: any) => {
      const detail = e.detail;
      if (!detail || detail.category === 'audio' || String(detail.fileId).startsWith('aud-')) {
        CloudStorageAPI.getAudioList().then((data) => {
          if (data && Array.isArray(data)) {
            setAudioList(prev => mergeAudioWithPending(data, prev));
            CloudDataStore.setAudio(data as any);
            if (globalCurrentTrack) {
              const updated = data.find(x => x.id === globalCurrentTrack.id || x.name === globalCurrentTrack.name);
              if (updated) {
                updateCurrentTrack(updated);
              }
            }
          }
        }).catch(() => { });
      }
    };
    window.addEventListener('studycloud_file_uploaded', handleUploadedEvent);

    const handleReconnected = () => {
      CloudStorageAPI.getAudioList().then((data) => {
        if (data && Array.isArray(data)) {
          setAudioList(prev => mergeAudioWithPending(data, prev));
          CloudDataStore.setAudio(data as any);
        }
      }).catch(() => { });
    };
    window.addEventListener('studycloud_online_reconnected', handleReconnected);

    const handleCancelled = (ev: Event) => {
      const fid = (ev as CustomEvent)?.detail?.fileId;
      if (!fid) return;
      if (savingIntervalsRef.current[fid]) {
        clearInterval(savingIntervalsRef.current[fid]);
        delete savingIntervalsRef.current[fid];
      }
      setAudioList(prev => prev.filter(a => a.id !== fid));
      setSavingProgress(prev => { const n = { ...prev }; delete n[fid]; return n; });
      setSavingErrors(prev => { const n = { ...prev }; delete n[fid]; return n; });
    };
    window.addEventListener('studycloud_upload_cancelled', handleCancelled);

    return () => {
      unsubscribe();
      window.removeEventListener('studycloud_file_uploaded', handleUploadedEvent);
      window.removeEventListener('studycloud_online_reconnected', handleReconnected);
      window.removeEventListener('studycloud_upload_cancelled', handleCancelled);
      Object.values(savingIntervalsRef.current).forEach(int => clearInterval(int as any));
    };
  }, []);

  // Retirer un son dont l'enregistrement a échoué
  const handleDismissFailedUpload = (audId: string) => {
    if (savingIntervalsRef.current[audId]) {
      clearInterval(savingIntervalsRef.current[audId]);
      delete savingIntervalsRef.current[audId];
    }
    pendingAudioItemsRef.current.delete(audId);
    UploadQueue.removeTask(audId);
    setSavingProgress(prev => {
      const next = { ...prev };
      delete next[audId];
      return next;
    });
    setSavingErrors(prev => {
      const next = { ...prev };
      delete next[audId];
      return next;
    });
    setAudioList(prev => prev.filter(t => t.id !== audId));
    CloudDataStore.removeFile(audId);
    deleteFileBlob(audId).catch(() => { });
    if (selectedTrack?.id === audId) {
      setSelectedTrack(null);
      pauseAudio();
    }
    showToast("Son non enregistré retiré.");
  };

  // Réessayer l'enregistrement d'un son échoué
  const handleRetryUpload = (audId: string) => {
    setSavingErrors(prev => {
      const next = { ...prev };
      delete next[audId];
      return next;
    });
    startSavingAnimation([audId]);
    UploadQueue.retryTask(audId);
    showToast("Nouvelle tentative d'enregistrement...");
  };

  // Synchronisation continue ultra-légère avec TanStack Query
  useEffect(() => {
    if (serverAudio && Array.isArray(serverAudio)) {
      setAudioList(prev => mergeAudioWithPending(serverAudio, prev));
      setLoading(false);
    } else if (!isAudioQueryLoading) {
      setLoading(false);
    }
  }, [serverAudio, isAudioQueryLoading]);

  // Auto-guérison intelligente des pistes audio sans pochette réelle (ex: importations précédentes)
  useEffect(() => {
    if (!audioList || audioList.length === 0) return;

    let isMounted = true;
    const tracksToHeal = audioList.filter(t => !isRealEmbeddedArtwork(t.coverUrl, t) && !isRealEmbeddedArtwork(t.thumbnailUrl, t));

    if (tracksToHeal.length === 0) return;

    (async () => {
      for (const track of tracksToHeal.slice(0, 15)) {
        if (!isMounted) break;
        try {
          const blob = await getFileBlob(track.id);
          if (blob) {
            const meta = await extractAudioMetadataWithTags(blob);
            if (meta.coverUrl && isRealEmbeddedArtwork(meta.coverUrl, track)) {
              if (!isMounted) break;
              setCachedMediaThumbnail(track.id, meta.coverUrl);
              storeThumbnailData(track.id, meta.coverUrl).catch(() => { });
              CloudStorageAPI.saveMediaThumbnail(track.id, 'audio', meta.coverUrl, meta.title || track.name).catch(() => { });

              setAudioList(prev => prev.map(item => {
                if (item.id === track.id) {
                  return {
                    ...item,
                    name: meta.title || item.name,
                    artist: meta.artist || item.artist,
                    album: meta.album || item.album,
                    coverUrl: meta.coverUrl,
                    thumbnailUrl: meta.coverUrl,
                    previewUrl: meta.coverUrl,
                  };
                }
                return item;
              }));

              CloudDataStore.updateFile(track.id, {
                name: meta.title || track.name,
                artist: meta.artist || track.artist,
                album: meta.album || track.album,
                coverUrl: meta.coverUrl,
                thumbnailUrl: meta.coverUrl,
                previewUrl: meta.coverUrl,
              });
            }
          }
        } catch { }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [audioList.length]);

  // Auto-guérison intelligente des durées des sons (ex: sons importés précédemment avec 00:00)
  const probedDurationRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!audioList || audioList.length === 0) return;

    let isMounted = true;
    const tracksNeedDuration = audioList.filter(
      t => (!t.durationSec || t.durationSec <= 0) && !probedDurationRef.current.has(t.id)
    );

    if (tracksNeedDuration.length === 0) return;

    const batch = tracksNeedDuration.slice(0, 10);
    batch.forEach(t => probedDurationRef.current.add(t.id));

    (async () => {
      for (const track of batch) {
        if (!isMounted) break;
        try {
          let dur = 0;
          const blob = await getFileBlob(track.id);
          if (blob) {
            dur = await getAudioBlobDuration(blob);
          }
          if (dur <= 0) {
            const probeSrc = track.audioUrl || track.url || CloudStorageAPI.getFileUrl(track.id);
            if (probeSrc) {
              dur = await probeAudioDuration(probeSrc);
            }
          }
          if (dur > 0 && isMounted) {
            const roundedDur = Math.round(dur * 100) / 100;
            setAudioList(prev => prev.map(item => item.id === track.id ? { ...item, durationSec: roundedDur } : item));
            CloudDataStore.updateFile(track.id, { durationSec: roundedDur });
            CloudStorageAPI.saveAudioDuration(track.id, roundedDur).catch(() => {});
          }
        } catch { }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [audioList]);


  // Lecture et contrôles audio synchronisés universellement via GlobalAudioProvider

  // Import audio avec validation stricte par Magic Numbers (signature binaire infaillible)
  const handleImportAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const MAX_IMPORT_FILES = 10;
    let files = Array.from(e.target.files) as File[];
    if (files.length > MAX_IMPORT_FILES) {
      showToast(`⚠️ Limite de ${MAX_IMPORT_FILES} fichiers audio max à la fois : seuls les ${MAX_IMPORT_FILES} premiers sont importés.`);
      files = files.slice(0, MAX_IMPORT_FILES);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';

    // Validation stricte par Magic Numbers & signatures binaires réelles
    const { validFiles, rejectedFiles } = await validateFilesForMenuAsync(files, 'audio');

    if (rejectedFiles.length > 0) {
      const first = rejectedFiles[0];
      const isWa = isWhatsAppAudio(first.file.name, first.file.type);
      const detectedLabel = isWa ? 'Audio (WhatsApp / Vocal)' : (CATEGORY_LABELS[first.detectedCategory] || first.detectedCategory);

      // OUVERTURE IMMÉDIATE DU MODAL D'ALERTE ROUGE AU MILIEU DE L'ÉCRAN
      setIncompatibleAlertInfo({
        fileName: first.file.name,
        detectedCategory: detectedLabel,
        menuLabel: 'Audio',
        reason: first.reason,
      });

      if (validFiles.length === 0) {
        return; // Blocage total : aucun upload ni apparition
      }
    }

    if (validFiles.length === 0) return;
    files = validFiles;

    const now = Date.now();
    const newItems: FileItem[] = [];
    const itemsWithFiles: { file: File | Blob; item: any; originalSizeBytes?: number; originalSizeFormatted?: string }[] = [];

    for (let idx = 0; idx < files.length; idx++) {
      const f = files[idx];
      const ext = f.name.includes('.') ? f.name.split('.').pop()?.toUpperCase() || 'MP3' : 'MP3';
      const fileId = `aud-${now}-${idx}-${Math.random().toString(36).substring(2, 7)}`;
      const localBlobUrl = URL.createObjectURL(f);

      // 1. Sauvegarde locale IndexedDB (accès instantané 0ms)
      storeFileBlob(fileId, f as any).catch(() => { });

      const sizeFormatted = f.size > 1048576
        ? `${(f.size / (1024 * 1024)).toFixed(1)} Mo`
        : `${Math.round(f.size / 1024)} Ko`;

      // 2. Extraction ultra-rapide des tags réels (titre, artiste, pochette chanteur) et durée réelle
      let meta: any = {};
      try {
        meta = await extractAudioMetadataWithTags(f);
      } catch { }

      let probedDur = meta.durationSec || 0;
      if (!probedDur) {
        try {
          probedDur = await getAudioBlobDuration(f);
        } catch { }
      }
      if (!probedDur) {
        try {
          probedDur = await probeAudioDuration(localBlobUrl);
        } catch { }
      }

      const hasRealCover = meta.coverUrl && isRealEmbeddedArtwork(meta.coverUrl);
      const songTitle = meta.title || f.name;
      const songArtist = meta.artist || 'Artiste inconnu';
      const initialCover = hasRealCover
        ? meta.coverUrl
        : generateAudioCreatorCover(songTitle, songArtist);

      if (hasRealCover) {
        setCachedMediaThumbnail(fileId, meta.coverUrl);
        setCachedMediaThumbnail(localBlobUrl, meta.coverUrl);
        storeThumbnailData(fileId, meta.coverUrl).catch(() => { });
        CloudStorageAPI.saveMediaThumbnail(fileId, 'audio', meta.coverUrl, songTitle).catch(() => { });
      } else {
        setCachedMediaThumbnail(fileId, initialCover);
        setCachedMediaThumbnail(localBlobUrl, initialCover);
      }

      const item: FileItem = {
        id: fileId,
        name: songTitle,
        category: 'audio',

        source: 'Audio',
        artist: songArtist,
        album: meta.album,
        durationSec: probedDur > 0 ? Math.round(probedDur * 100) / 100 : undefined,
        size: sizeFormatted,
        sizeBytes: f.size,
        date: "Aujourd'hui",
        extension: ext,
        url: localBlobUrl,
        audioUrl: localBlobUrl,
        coverUrl: hasRealCover ? meta.coverUrl : initialCover,
        thumbnailUrl: hasRealCover ? meta.coverUrl : initialCover,
        previewUrl: hasRealCover ? meta.coverUrl : undefined,
        isAudio: true,
        isUploading: true
      };

      newItems.push(item);
      pendingAudioItemsRef.current.set(fileId, item);
      itemsWithFiles.push({
        file: f,
        item,
        originalSizeBytes: f.size,
        originalSizeFormatted: sizeFormatted
      });
    }

    if (newItems.length === 0) return;

    // 1. AFFICHAGE IMMÉDIAT DANS LA LISTE AVEC LA POCHETTE DU CHANTEUR
    setAudioList(prev => [...newItems, ...prev]);

    // 2. DÉMARRAGE IMMÉDIAT DE LA LIGNE QUI SE REMPLIT EN CONTINU
    startSavingAnimation(newItems.map(x => x.id));

    // 3. SYNCHRONISATION MULTI-MAGASIN IMMÉDIATE (CloudDataStore)
    newItems.forEach(item => {
      CloudDataStore.addOptimisticFile(item as any);
    });

    // 4. Aucune lecture automatique pendant l'enregistrement : la musique ne doit pas chanter
    // (L'utilisateur choisira lui-même s'il souhaite écouter le son une fois disponible)

    if (fileInputRef.current) fileInputRef.current.value = '';
    showToast(`${newItems.length} son(s) en cours d'enregistrement...`);

    // 5. Enqueue dans l'UploadQueue vers R2 + D1
    UploadQueue.enqueueExisting(itemsWithFiles, { category: 'audio' });
  };


  // Favoris
  const handleToggleFavorite = async (track: FileItem) => {
    const nextState = !track.isFavorite;
    setAudioList(prev =>
      prev.map(t => (t.id === track.id ? { ...t, isFavorite: nextState } : t))
    );
    if (selectedTrack?.id === track.id) {
      setSelectedTrack(prev => (prev ? { ...prev, isFavorite: nextState } : null));
    }
    CloudDataStore.toggleFavorite(track.id, nextState);
    if (nextState) {
      await CloudStorageAPI.addFavorite(track.id, 'audio').catch(() => { });
    } else {
      await CloudStorageAPI.removeFavorite(track.id).catch(() => { });
    }
    showToast(nextState ? 'Ajouté aux favoris ⭐' : 'Retiré des favoris');
    setActiveMenuTrackId(null);
  };

  // Renommer
  const handleRenameAudio = async (track: FileItem) => {
    const newName = window.prompt('Nouveau nom du son :', track.name);
    if (!newName || !newName.trim() || newName.trim() === track.name) return;

    // Préservation systématique de l'extension technique (.mp3, etc.)
    const finalName = ensureFileExtension(newName.trim(), track);
    if (finalName === track.name) return;

    setAudioList(prev =>
      prev.map(t => (t.id === track.id ? { ...t, name: finalName } : t))
    );
    if (selectedTrack?.id === track.id) {
      setSelectedTrack(prev => (prev ? { ...prev, name: finalName } : null));
    }
    CloudDataStore.updateFile(track.id, { name: finalName });
    await CloudStorageAPI.renameItem(track.id, finalName, 'audio').catch(console.error);
    invalidateCloudQueries.audio().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
    showToast(`Son renommé en "${finalName}" !`);
    setActiveMenuTrackId(null);
  };

  // Déplacer vers la corbeille
  const handleDeleteAudio = async (track: FileItem) => {
    if (!window.confirm(`Déplacer "${track.name}" dans la corbeille ?`)) return;

    markItemDeleted(track.id);
    CloudDataStore.dismissRecent(track.id);
    const fileWithSource: FileItem = {
      ...track,
      isTrash: true,
      category: 'audio',
      sourceCategory: 'audio',
      source: 'Audio'
    };

    pendingAudioItemsRef.current.delete(track.id);
    setAudioList(prev => prev.filter(t => t.id !== track.id));
    if (selectedTrack?.id === track.id) {
      setSelectedTrack(null);
      pauseAudio();
    }
    setSelectedItemIds(prev => prev.filter(id => id !== track.id));

    LocalSyncReplication.recordLocalDeletion(track.id, 'audio');
    CloudDataStore.moveToTrash(fileWithSource as any);
    await CloudStorageAPI.deleteAudio(track.id, track.name).catch(() => { });
    invalidateCloudQueries.audio().catch(() => { });
    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
    showToast(`"${track.name}" déplacé dans la corbeille 🗑️`);
    setActiveMenuTrackId(null);
  };

  // Télécharger (priorité stricte au flux audio original)
  const handleDownload = async (track: FileItem) => {
    const resolved = await resolveDownloadableFileUrl(track, getFileBlobUrl);
    if (!resolved) {
      showToast('Fichier introuvable');
      return;
    }
    const a = document.createElement('a');
    a.href = resolved.url;
    a.download = track.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (resolved.revokeAfter) {
      setTimeout(() => URL.revokeObjectURL(resolved.url), 10000);
    }
    showToast(`Téléchargement de "${track.name}"`);
  };

  // Partager (Partage normal WhatsApp, Web Share ou réseaux)
  const handleShare = (track: FileItem) => {
    handleNativeShare(track, showToast);
  };

  // Filtrage et tri (par ID uniquement pour préserver la détection de doublons)
  const filteredAudio = useMemo(() => {
    const seenIds = new Set<string>();
    let list = audioList.filter(item => {
      if (!item || !item.id || isItemDeleted(item.id)) return false;
      if (seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    });
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        t => t.name.toLowerCase().includes(q) || (t.artist && t.artist.toLowerCase().includes(q))
      );
    }
    return applyFileSorting(list, sortOption);
  }, [audioList, searchQuery, sortOption]);

  // Calcul dynamique de l'espace occupé par les fichiers audio affichés
  const totalAudioBytes = useMemo(() => {
    return filteredAudio.reduce((acc, f) => acc + parseSizeToBytes(f?.size, f?.sizeBytes), 0);
  }, [filteredAudio]);

  const formattedAudioSize = useMemo(() => {
    if (totalAudioBytes > 0) {
      if (totalAudioBytes < 1024) return `${totalAudioBytes} o`;
      if (totalAudioBytes < 1024 * 1024) return `${(totalAudioBytes / 1024).toFixed(1)} Ko`;
      if (totalAudioBytes < 1024 * 1024 * 1024) return `${(totalAudioBytes / (1024 * 1024)).toFixed(1)} Mo`;
      return `${(totalAudioBytes / (1024 * 1024 * 1024)).toFixed(1)} Go`;
    }
    return '0 Mo';
  }, [totalAudioBytes]);

  const isAllChecked = filteredAudio.length > 0 && filteredAudio.every(t => selectedItemIds.includes(t.id));

  // Traitement universel des 12 actions du menu 3 traits (conforme à l'image envoyée)
  const handleMenuAction = async (action: string, track: FileItem) => {
    setActiveMenuTrackId(null);

    switch (action) {
      case 'check': {
        const isChecked = selectedItemIds.includes(track.id);
        const newSelected = isChecked
          ? selectedItemIds.filter(id => id !== track.id)
          : [...selectedItemIds, track.id];
        setSelectedItemIds(newSelected);
        setIsSelectionMode(newSelected.length > 0);
        showToast(isChecked ? `"${track.name}" décoché` : `"${track.name}" coché`);
        break;
      }

      case 'check_all': {
        if (isAllChecked) {
          setSelectedItemIds([]);
          setIsSelectionMode(false);
          showToast('Tous les sons décochés');
        } else {
          setIsSelectionMode(true);
          setSelectedItemIds(filteredAudio.map(t => t.id));
          showToast(`Tous les ${filteredAudio.length} sons cochés`);
        }
        break;
      }

      case 'download': {
        await handleDownload(track);
        break;
      }

      case 'delete': {
        await handleDeleteAudio(track);
        break;
      }

      case 'share': {
        handleShare(track);
        break;
      }

      case 'create_link': {
        if (onOpenCreateShareLink) {
          onOpenCreateShareLink([{
            id: track.id,
            name: track.name,
            size: track.sizeBytes || 0,
            type: track.extension || 'MP3',
            url: resolveRealFileUrl(track),
            category: 'audio',
            extension: track.extension,
            r2Key: (track as any).r2Key || (track as any).r2_key,
            file: (track as any).file,
          }]);
        } else {
          const link = `${window.location.origin}${window.location.pathname}#audio-${track.id}`;
          try {
            await navigator.clipboard?.writeText(link);
            showToast('Lien copié dans le presse-papiers !');
          } catch {
            showToast(`Lien créé pour "${track.name}"`);
          }
        }
        break;
      }

      case 'lock_file': {
        const cachedCover = getCachedMediaThumbnail(track.id || track.audioUrl || track.url || '');
        const validCover = (track.coverUrl && isRealEmbeddedArtwork(track.coverUrl, track) ? track.coverUrl : null)
          || (track.thumbnailUrl && isRealEmbeddedArtwork(track.thumbnailUrl, track) ? track.thumbnailUrl : null)
          || (cachedCover && isRealEmbeddedArtwork(cachedCover, track) ? cachedCover : null)
          || (track.previewUrl && isRealEmbeddedArtwork(track.previewUrl, track) ? track.previewUrl : null)
          || undefined;

        const securedFile: FileItem = {
          ...track,
          isSecure: true,
          originalCategory: 'audio',
          originalSource: track.source || 'Audio',
          source: 'Dossier Sécurisé',
          coverUrl: validCover,
          thumbnailUrl: validCover,
          previewUrl: validCover || track.previewUrl
        };
        pendingAudioItemsRef.current.delete(track.id);
        setAudioList(prev => prev.filter(t => t.id !== track.id));
        if (selectedTrack?.id === track.id) {
          setSelectedTrack(null);
          pauseAudio();
        }
        setSelectedItemIds(prev => prev.filter(id => id !== track.id));

        CloudDataStore.moveToSecure(securedFile as any);
        showToast(`"${track.name}" verrouillé dans le dossier sécurisé !`);
        await CloudStorageAPI.moveToSecureFolder(securedFile, 'audio').catch(console.error);
        invalidateCloudQueries.audio().catch(() => { });
        invalidateCloudQueries.secure().catch(() => { });
        break;
      }

      case 'move': {
        const items = isSelectionMode && selectedItemIds.includes(track.id) && selectedItemIds.length > 1
          ? filteredAudio.filter(f => selectedItemIds.includes(f.id))
          : [track];
        setItemsToTransfer(items);
        setTransferSelectedFolderIds([]);
        setTransferNavFolderId(null);
        setTransferSearchQuery('');
        setIsTransferPromptOpen(true);
        break;
      }

      case 'duplicate': {
        if (duplicatingIdsRef.current.has(track.id)) {
          return;
        }
        duplicatingIdsRef.current.add(track.id);
        setTimeout(() => {
          duplicatingIdsRef.current.delete(track.id);
        }, 1200);

        const existingNames = audioList.map(t => t.name);
        const newName = computeDuplicateName(track.name, existingNames);
        const newTrackId = `aud-dup-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
        const newTrack: FileItem = {
          ...track,
          id: newTrackId,
          name: newName,
          date: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
          isPinned: false
        };
        unmarkItemDeleted(newTrackId);
        setAudioList(prev => [newTrack, ...prev.filter(t => t.id !== newTrackId)]);
        CloudDataStore.addOptimisticFile(newTrack);
        LocalSyncReplication.recordLocalUpsert(newTrack.id, 'audio', newTrack);

        // Cloner le blob IndexedDB de manière indépendante pour éviter toute suppression partagée
        getFileBlob(track.id).then(blob => {
          if (blob) storeFileBlob(newTrackId, blob).catch(() => { });
        }).catch(() => { });

        CloudStorageAPI.duplicateItem(track.id, 'audio', undefined, newName, newTrackId).then((serverData) => {
          if (serverData && serverData.id && serverData.id !== newTrackId) {
            const realId = serverData.id;
            unmarkItemDeleted(realId);
            CloudDataStore.reconcileFileId(newTrackId, realId);
            setAudioList(prev => prev.map(t => t.id === newTrackId ? { ...t, id: realId } : t));
            getFileBlob(newTrackId).then(b => {
              if (b) {
                storeFileBlob(realId, b).catch(() => { });
                deleteFileBlob(newTrackId).catch(() => { });
              }
            }).catch(() => { });
            LocalSyncReplication.recordLocalUpsert(realId, 'audio', { ...newTrack, id: realId });
          }
          invalidateCloudQueries.audio().catch(() => { });
          invalidateCloudQueries.overview().catch(() => { });
        }).catch(console.error);
        showToast(`Son dupliqué : "${newName}" !`);
        break;
      }

      case 'favorite': {
        await handleToggleFavorite(track);
        break;
      }

      case 'pin': {
        const currentlyPinned = isItemPinned(track);
        const nextPinned = !currentlyPinned;

        // 1. Mise à jour immédiate de l'état RAM
        setAudioList(prev => {
          const updated = prev.map(t => (t.id === track.id ? { ...t, isPinned: nextPinned } : t));
          return updated;
        });

        // 2. Mise à jour du store mémoire et persistance 100 % D1
        CloudDataStore.togglePin(track.id, nextPinned);
        CloudDataStore.updateFile(track.id, { isPinned: nextPinned });

        if (nextPinned) {
          CloudStorageAPI.addPinned(track.id, 'audio').catch(console.error);
          showToast(`"${track.name}" épinglé en tête !`);
        } else {
          CloudStorageAPI.removePinned(track.id).catch(console.error);
          showToast(`"${track.name}" désépinglé`);
        }
        break;
      }

      case 'rename': {
        await handleRenameAudio(track);
        break;
      }

      default:
        break;
    }
  };

  // Exécution du transfert vers les dossiers du classeur
  const handleExecuteTransfer = async () => {
    if (transferSelectedFolderIds.length === 0 || itemsToTransfer.length === 0 || isTransferring) return;
    setIsTransferring(true);

    try {
      await CloudStorageAPI.moveOrCopyItems(itemsToTransfer, transferSelectedFolderIds, transferMode);

      if (transferMode === 'move') {
        const idsToRemove = new Set(itemsToTransfer.map(i => i.id));
        setAudioList(prev => {
          const next = prev.filter(t => !idsToRemove.has(t.id));
          CloudDataStore.setAudio(next as any);
          return next;
        });

        setSelectedItemIds(prev => prev.filter(id => !idsToRemove.has(id)));
        if (selectedItemIds.length <= itemsToTransfer.length) {
          setIsSelectionMode(false);
        }
        if (selectedTrack && idsToRemove.has(selectedTrack.id)) {
          setSelectedTrack(null);
          setIsViewerMaximized(false);
          resetViewerExpand();
          pauseAudio();
        }
      }

      invalidateCloudQueries.audio().catch(() => { });
      invalidateCloudQueries.classeur().catch(() => { });
      invalidateCloudQueries.overview().catch(() => { });

      showToast(
        transferMode === 'move'
          ? `${itemsToTransfer.length} son(s) déplacé(s) vers ${transferSelectedFolderIds.length} dossier(s) avec succès !`
          : `${itemsToTransfer.length} copie(s) créée(s) dans ${transferSelectedFolderIds.length} dossier(s) avec succès !`
      );

      setIsTransferModalOpen(false);
      setTransferSelectedFolderIds([]);
      setTransferNavFolderId(null);
      setTransferSearchQuery('');
      setItemsToTransfer([]);
    } catch (err) {
      console.error('[AudioMenuView] Transfer error:', err);
      showToast('Erreur lors du transfert. Veuillez réessayer.');
    } finally {
      setIsTransferring(false);
    }
  };

  // Modale initiale Déplacer vs Créer une copie
  const renderTransferPromptModal = () => {
    if (!isTransferPromptOpen) return null;
    const count = itemsToTransfer.length;
    const titleText = count > 1 ? `${count} sons sélectionnés` : itemsToTransfer[0]?.name || 'Ce son';

    const content = (
      <div
        className="fixed inset-0 z-[2600] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 pointer-events-auto select-none"
        onClick={() => setIsTransferPromptOpen(false)}
      >
        <div
          className="relative w-full max-w-sm bg-[#0B101D] border-2 border-amber-500/40 rounded-3xl p-5 shadow-[0_25px_60px_rgba(0,0,0,0.95)] text-slate-200 space-y-4 animate-in zoom-in-95 duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          {/* En-tête */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shadow-inner shrink-0">
                <FolderInput className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-black text-white leading-tight">Déplacer ou Copier</h3>
                <p className="text-[11px] text-slate-400 font-medium truncate mt-0.5" title={titleText}>
                  {titleText}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsTransferPromptOpen(false)}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Choix 1 : Déplacer */}
          <div className="grid grid-cols-1 gap-3">
            <button
              type="button"
              onClick={() => {
                setTransferMode('move');
                setIsTransferPromptOpen(false);
                setIsTransferModalOpen(true);
                CloudStorageAPI.getClasseurFolders().then(folders => {
                  if (folders && Array.isArray(folders)) setClasseur3DFolders(folders);
                }).catch(() => { });
              }}
              className="group p-4 rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 hover:border-amber-400/60 transition-all text-left flex items-start gap-3.5 cursor-pointer shadow-md active:scale-98"
            >
              <div className="w-10 h-10 rounded-xl bg-amber-500/25 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <FolderInput className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-amber-200 group-hover:text-amber-100">Déplacer</span>
                  <span className="text-[10px] font-bold text-rose-400 bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 rounded-full">
                    Retiré d'ici
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                  Transfère {count > 1 ? 'ces sons' : 'ce son'} vers le(s) dossier(s) choisi(s) et le retire d'ici.
                </p>
              </div>
            </button>

            {/* Choix 2 : Créer une copie */}
            <button
              type="button"
              onClick={() => {
                setTransferMode('copy');
                setIsTransferPromptOpen(false);
                setIsTransferModalOpen(true);
                CloudStorageAPI.getClasseurFolders().then(folders => {
                  if (folders && Array.isArray(folders)) setClasseur3DFolders(folders);
                }).catch(() => { });
              }}
              className="group p-4 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 hover:border-emerald-400/60 transition-all text-left flex items-start gap-3.5 cursor-pointer shadow-md active:scale-98"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-500/25 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Copy className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-emerald-200 group-hover:text-emerald-100">Créer une copie</span>
                  <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                    Conserve l'original
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                  Garde l'original intact dans le menu Audio et ajoute une copie dans le(s) dossier(s) choisi(s).
                </p>
              </div>
            </button>
          </div>

          {/* Bouton Annuler */}
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => setIsTransferPromptOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              Annuler
            </button>
          </div>
        </div>
      </div>
    );

    return typeof document !== 'undefined' ? createPortal(content, document.body) : null;
  };

  // Modale de sélection des dossiers cibles dans le Classeur
  const renderTransferFolderModal = () => {
    if (!isTransferModalOpen) return null;

    let displayedFolders = classeur3DFolders;
    if (transferSearchQuery.trim()) {
      const q = transferSearchQuery.trim().toLowerCase();
      displayedFolders = classeur3DFolders.filter(f => f.name.toLowerCase().includes(q));
    } else if (transferNavFolderId) {
      displayedFolders = classeur3DFolders.filter(f => f.parentId === transferNavFolderId);
    } else {
      displayedFolders = classeur3DFolders.filter(f => !f.parentId);
    }

    const currentNavFolder = transferNavFolderId ? classeur3DFolders.find(f => f.id === transferNavFolderId) : null;
    const parentNavFolder = currentNavFolder?.parentId ? classeur3DFolders.find(f => f.id === currentNavFolder.parentId) : null;

    const toggleFolderCheck = (folderId: string) => {
      setTransferSelectedFolderIds(prev =>
        prev.includes(folderId) ? prev.filter(id => id !== folderId) : [...prev, folderId]
      );
    };

    const isSelectionActive = transferSelectedFolderIds.length > 0;

    const content = (
      <div
        className="fixed inset-0 z-[2700] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200 pointer-events-auto select-none"
        onClick={() => {
          setIsTransferModalOpen(false);
          setTransferNavFolderId(null);
          setTransferSearchQuery('');
        }}
      >
        <div
          className="relative w-full max-w-[440px] max-h-[82vh] bg-[#0A0F1D] border-2 border-amber-500/40 rounded-3xl shadow-[0_25px_60px_rgba(0,0,0,0.95),0_0_0_1px_rgba(255,255,255,0.1)] flex flex-col overflow-hidden text-white animate-in zoom-in-95 duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          {/* En-tête : Titre & Bouton de fermeture */}
          <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-[#070B14] shrink-0">
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-xl ${transferMode === 'move' ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'} border flex items-center justify-center`}>
                {transferMode === 'move' ? <FolderInput className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </div>
              <h3 className="text-sm sm:text-base font-black text-white">
                {transferMode === 'move' ? 'Déplacer vers un dossier' : 'Créer une copie dans...'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsTransferModalOpen(false);
                setTransferNavFolderId(null);
                setTransferSearchQuery('');
              }}
              className="p-1 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Barre de recherche et compteurs */}
          <div className="p-3.5 border-b border-white/10 bg-[#0E1526] space-y-2.5 shrink-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={transferSearchQuery}
                onChange={(e) => setTransferSearchQuery(e.target.value)}
                placeholder="Trouver un dossier rapidement..."
                className="w-full bg-[#0A0F1D] border border-white/10 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition-colors"
              />
              {transferSearchQuery && (
                <button
                  type="button"
                  onClick={() => setTransferSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Compteurs */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold flex items-center gap-1.5">
                <CheckSquare className="w-3.5 h-3.5 text-amber-400" />
                {transferSelectedFolderIds.length} dossier{transferSelectedFolderIds.length > 1 ? 's' : ''} coché{transferSelectedFolderIds.length > 1 ? 's' : ''}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300 font-semibold flex items-center gap-1.5">
                {itemsToTransfer.length} son{itemsToTransfer.length > 1 ? 's' : ''} à {transferMode === 'move' ? 'déplacer' : 'copier'}
              </span>
            </div>

            {/* Fil d'Ariane */}
            {!transferSearchQuery && (
              <div className="flex items-center gap-2 pt-1 border-t border-white/5 text-xs overflow-x-auto no-scrollbar">
                {transferNavFolderId && (
                  <button
                    type="button"
                    onClick={() => setTransferNavFolderId(currentNavFolder?.parentId || null)}
                    className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-amber-400 transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                    title="Retour"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span className="text-[11px] font-bold">Retour</span>
                  </button>
                )}

                <div className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
                  {parentNavFolder ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setTransferNavFolderId(parentNavFolder.id)}
                        className="text-[11px] font-semibold text-white/40 hover:text-white/60 truncate cursor-pointer transition-colors"
                        title={parentNavFolder.name}
                      >
                        {parentNavFolder.name}
                      </button>
                      <span className="text-white/30 text-xs">/</span>
                    </>
                  ) : currentNavFolder ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setTransferNavFolderId(null)}
                        className="text-[11px] font-semibold text-white/40 hover:text-white/60 truncate cursor-pointer transition-colors"
                      >
                        Classeur
                      </button>
                      <span className="text-white/30 text-xs">/</span>
                    </>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">Racine du Classeur</span>
                  )}

                  {currentNavFolder && (
                    <span
                      className="text-[11px] font-black px-2 py-0.5 rounded-md border truncate shadow-xs"
                      style={{
                        color: currentNavFolder.primaryColor || '#F59E0B',
                        borderColor: `${currentNavFolder.primaryColor || '#F59E0B'}40`,
                        backgroundColor: `${currentNavFolder.primaryColor || '#F59E0B'}15`
                      }}
                    >
                      {currentNavFolder.name}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Liste des dossiers */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-[220px] max-h-[380px]">
            {displayedFolders.length === 0 ? (
              <div className="py-12 text-center text-slate-400 space-y-1">
                <FolderArchive className="w-8 h-8 mx-auto text-slate-600 mb-2" />
                <p className="text-xs font-semibold text-slate-300">Aucun dossier trouvé</p>
                <p className="text-[11px] text-slate-500">
                  {transferSearchQuery ? 'Aucun résultat pour cette recherche' : 'Ce dossier ne contient aucun sous-dossier'}
                </p>
              </div>
            ) : (
              displayedFolders.map(folder => {
                const isChecked = transferSelectedFolderIds.includes(folder.id);
                const subCount = classeur3DFolders.filter(f => f.parentId === folder.id).length;

                return (
                  <div
                    key={folder.id}
                    onClick={() => {
                      if (!transferSearchQuery) {
                        setTransferNavFolderId(folder.id);
                      }
                    }}
                    className={`group flex items-center justify-between gap-2.5 p-2.5 rounded-2xl transition-all border cursor-pointer ${isChecked
                        ? 'bg-amber-500/15 border-amber-500/40 shadow-sm'
                        : 'bg-slate-900/60 hover:bg-slate-800/80 border-white/5 hover:border-white/15'
                      }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFolderCheck(folder.id);
                        }}
                        className="p-1 rounded-lg hover:bg-white/10 transition-colors text-slate-400 hover:text-white shrink-0 cursor-pointer"
                        title={isChecked ? 'Décocher ce dossier' : 'Cocher ce dossier'}
                      >
                        {isChecked ? (
                          <CheckSquare className="w-5 h-5 text-amber-400 fill-amber-400/20" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-400 hover:text-white" />
                        )}
                      </button>

                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-sm border"
                        style={{
                          backgroundColor: folder.primaryColor || '#E76239',
                          borderColor: lightenColor(folder.primaryColor || '#E76239', 20),
                          color: folder.textDark ? '#0F172A' : '#FFFFFF'
                        }}
                      >
                        <FolderArchive className="w-4 h-4 stroke-[2.2]" />
                      </div>

                      <span className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-amber-200 transition-colors">
                        {folder.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {subCount > 0 ? (
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] sm:text-[11px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full">
                            {subCount} sous-dossier{subCount > 1 ? 's' : ''}
                          </span>
                          {!transferSearchQuery && (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-amber-300 transition-colors" />
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 px-1">
                          0 sous-dossier
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Boutons d'action en bas */}
          <div className="p-3.5 border-t border-white/10 bg-[#070B14] shrink-0 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setIsTransferModalOpen(false);
                setTransferNavFolderId(null);
                setTransferSearchQuery('');
              }}
              className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
            >
              Annuler
            </button>

            <button
              type="button"
              disabled={!isSelectionActive || isTransferring}
              onClick={handleExecuteTransfer}
              className={`px-4 sm:px-5 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center gap-2 transition-all shadow-lg ${isSelectionActive && !isTransferring
                  ? transferMode === 'move'
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer shadow-amber-500/20 active:scale-95'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shadow-emerald-500/20 active:scale-95'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-white/5'
                }`}
            >
              {isTransferring ? (
                <>
                  <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  <span>Transfert en cours...</span>
                </>
              ) : (
                <>
                  {transferMode === 'move' ? <FolderInput className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>
                    {transferMode === 'move' ? 'Déplacer ici' : 'Copier ici'} ({transferSelectedFolderIds.length})
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );

    return typeof document !== 'undefined' ? createPortal(content, document.body) : null;
  };

  // Menu déroulant 3 traits avec les 12 options exactement conforme à la capture envoyée
  const renderAudioOptionsMenu = (track: FileItem, triggerEl?: HTMLElement | null) => {
    const isChecked = selectedItemIds.includes(track.id);
    const isAllChecked = filteredAudio.length > 0 && selectedItemIds.length >= filteredAudio.length;

    const el = triggerEl || (typeof document !== 'undefined' ? document.getElementById(`audio-menu-trigger-${track.id}`) : null);
    const rect = el?.getBoundingClientRect();
    const smartStyle = computeSmartMenuStyle(rect, 420);

    return createPortal(
      <div
        className="studycloud-file-menu-panel bg-[#0B101D] border-2 border-slate-600/90 shadow-[0_25px_60px_rgba(0,0,0,0.98),0_0_25px_rgba(245,158,11,0.25)] text-slate-200 rounded-xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
        style={smartStyle.style}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête de menu dédié avec nom du fichier et bouton fermeture (Image de l'utilisateur) */}
        <div className="px-3 py-2 bg-slate-900 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-black text-white truncate" title={track.name}>
              {track.name}
            </p>
            <p className="text-[9px] font-semibold text-slate-400">
              {track.size || 'Audio'} • <span className="uppercase text-amber-400">{track.extension || 'MP3'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveMenuTrackId(null);
            }}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            title="Fermer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Liste déroulante des 12 options avec défilement fluide garanti */}
        <div className="max-h-[min(380px,calc(100vh-140px))] overflow-y-auto no-scrollbar py-1 divide-y divide-white/5">
          {/* Section 1 : Sélection (Cocher, Tout cocher, Télécharger) */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => handleMenuAction('check', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              <span>{isChecked ? 'Décocher' : 'Cocher'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('check_all', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              <span>{isAllChecked ? 'Tout décocher' : 'Tout cocher'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('download', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-blue-400 hover:bg-blue-500/15 transition-colors cursor-pointer text-left"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Télécharger</span>
            </button>
          </div>

          {/* Section 2 : Actions principales de gestion */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => handleMenuAction('delete', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Supprimer le fichier</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('share', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0 text-blue-400" />
              <span>Partager</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('create_link', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Link className="w-3.5 h-3.5 shrink-0 text-sky-400" />
              <span>Créer un lien</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('lock_file', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-300 hover:bg-amber-400/15 transition-colors cursor-pointer text-left"
              title="Verrouiller ce son dans le dossier sécurisé"
            >
              <Lock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span>Verrouiller</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('move', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <FolderInput className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span>Le déplacer / Créer une copie</span>
            </button>
          </div>

          {/* Section 3 : Organisation & Édition */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => handleMenuAction('duplicate', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Copy className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>Dupliquer</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('favorite', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Star className={`w-3.5 h-3.5 shrink-0 ${track.isFavorite ? 'fill-yellow-400 text-yellow-400' : 'text-yellow-400'}`} />
              <span>{track.isFavorite ? 'Retirer des favoris' : 'Ajouter au favoris'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('pin', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Pin className="w-3.5 h-3.5 shrink-0 text-purple-400" />
              <span>{isItemPinned(track) ? 'Désépingler' : 'Épinglez'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('rename', track)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span>Modifier le nom</span>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  // Rendu du lecteur indépendant (Image 2)
  const renderAudioPlayer = (track: FileItem) => {
    return (
      <div className="relative w-full h-full flex-1 flex flex-col justify-between p-3 pb-24 sm:p-6 sm:pb-8 md:p-8 bg-[#090D1A] text-white overflow-hidden select-none">
        {/* L'élément audio est maintenu actif de façon permanente par GlobalAudioProvider au niveau racine */}

        {/* Halo ambré chaleureux */}
        <div
          className="absolute inset-0 pointer-events-none opacity-35"
          style={{
            background: 'radial-gradient(circle at 45% 30%, rgba(245, 158, 11, 0.45) 0%, rgba(217, 119, 6, 0.18) 40%, transparent 75%)'
          }}
        />

        {/* En-tête compact et harmonieux du lecteur audio (sans titre redondant qui prenait de la place) */}
        <div className="w-full flex items-center justify-between pb-2 sm:pb-3 border-b border-white/10 relative z-10 shrink-0">
          {/* Bouton retour vers la liste */}
          <button
            type="button"
            onClick={() => {
              setIsMobilePlayerOpen(false);
              setIsViewerMaximized(false);
              resetViewerExpand();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/40 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all cursor-pointer active:scale-95"
            title="Retour à la liste"
          >
            <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
            <span className="text-[11px] sm:text-xs">Retour</span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Bouton 3 traits unifié désencombrant l'en-tête */}
            <ViewerHeaderActionsMenu
              onToggleFavorite={() => handleToggleFavorite(track)}
              isFavorite={track.isFavorite}
              onShare={() => handleShare(track)}
              onDownload={() => handleDownload(track)}
              onOpenStudySpace={onOpenStudySpace ? () => onOpenStudySpace(track, 'Audio', audioList) : undefined}
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    onClick={() => { handleRenameAudio(track); close(); }}
                    className="w-full text-left px-3.5 py-2 hover:bg-stone-100 dark:hover:bg-slate-800/80 flex items-center gap-2.5 text-stone-700 dark:text-stone-200 transition-colors border-t border-stone-100 dark:border-slate-800 cursor-pointer"
                  >
                    <Pencil className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                    <span>Renommer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleDeleteAudio(track); close(); }}
                    className="w-full text-left px-3.5 py-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 transition-colors border-t border-stone-100 dark:border-slate-800 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 text-rose-500" />
                    <span>Supprimer ce son</span>
                  </button>
                </>
              )}
            </ViewerHeaderActionsMenu>

            {/* Super Agrandissement Progressif (Desktop uniquement) */}
            <ViewerSuperExpandButton
              expandLevel={viewerExpandLevel}
              onExpandChange={(lvl) => {
                if (lvl >= 1) {
                  setIsViewerMaximized(true);
                } else {
                  setIsViewerMaximized(false);
                }
                setViewerExpandLevel(lvl);
              }}
            />

            {/* Bouton Agrandir / Réduire (Agrandissement central) */}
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
              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-all cursor-pointer shadow-sm active:scale-95 ${
                isPlayerExpanded
                  ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 ring-2 ring-blue-400/40'
                  : 'bg-black/60 hover:bg-blue-600/80 text-white border-white/10'
              }`}
              title={isPlayerExpanded ? "Réduire la vue" : (typeof window !== 'undefined' && window.innerWidth < 768 ? "Agrandir en plein écran" : "Agrandir le lecteur audio")}
            >
              {isPlayerExpanded ? (
                <Minimize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
              )}
            </button>

            {/* Fermer */}
            <button
              type="button"
              onClick={handleCloseReader}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-rose-600/80 hover:bg-rose-600 text-white flex items-center justify-center border border-rose-400/40 transition-colors cursor-pointer shadow-sm active:scale-95"
              title="Fermer le lecteur audio"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Centre : Pochette MESSAGE, waveform et détails */}
        <div className="relative z-10 w-full flex items-center justify-center max-w-sm mx-auto my-auto pt-2 sm:pt-4">
          <div className="relative w-36 sm:w-52 md:w-64 aspect-square rounded-2xl overflow-hidden shrink-0 shadow-[0_20px_45px_rgba(0,0,0,0.85)] border border-white/20 bg-black group">
            <AudioCardPreview
              track={track}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <div className="absolute bottom-2 left-2 px-1.5 py-0.5 bg-black/85 border border-white/25 rounded text-[7px] font-black uppercase tracking-wider text-white">
              Parental Advisory
            </div>
          </div>
        </div>

        <div className="relative z-10 w-full text-center space-y-1 my-2 sm:my-3">
          <h2 className="text-base sm:text-2xl md:text-3xl font-black text-white tracking-tight drop-shadow-md truncate px-2">
            {track.name}
          </h2>
          <p className="text-xs sm:text-sm font-semibold text-slate-300 truncate px-2">
            {track.artist || track.source || 'StudyCloud Audio'}
          </p>
        </div>

        {/* Section temporelle */}
        <div className="relative z-10 w-full max-w-md mx-auto space-y-1.5 py-1">
          <div className="flex items-center justify-between px-3">
            <button
              type="button"
              onClick={() => handleSeekDelta(-10)}
              className="relative w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/10 transition-all active:scale-90 cursor-pointer"
              title="Reculer de 10s"
            >
              <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2]" />
              <span className="absolute text-[7px] sm:text-[8px] font-black text-white">10</span>
            </button>

            <div className="px-3 py-0.5 sm:px-3.5 sm:py-1 rounded-full bg-white text-stone-950 font-black text-[11px] sm:text-xs shadow-md tracking-wider">
              {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
            </div>

            <button
              type="button"
              onClick={() => handleSeekDelta(10)}
              className="relative w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/10 transition-all active:scale-90 cursor-pointer"
              title="Avancer de 10s"
            >
              <RotateCw className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2]" />
              <span className="absolute text-[7px] sm:text-[8px] font-black text-white">10</span>
            </button>
          </div>

          <div className="w-full px-2">
            <input
              type="range"
              min="0"
              max={duration || 1}
              value={currentTime}
              onChange={(e) => {
                const val = Number(e.target.value);
                globalSeek(val);
              }}
              className="w-full h-1 bg-white/20 rounded-full appearance-none cursor-pointer accent-white hover:accent-amber-400 transition-all"
            />
          </div>
        </div>

        {/* Contrôles principaux (surélevés pour ne pas être cachés par la barre de navigation du bas) */}
        <div className="relative z-10 w-full max-w-xs sm:max-w-sm mx-auto flex items-center justify-between px-2 pt-1 pb-1">
          <button
            type="button"
            onClick={() => {
              toggleAudioShuffle();
              showToast(!isAudioShuffle ? 'Lecture aléatoire activée' : 'Lecture aléatoire désactivée');
            }}
            className={`p-1.5 sm:p-2 rounded-full hover:bg-white/10 transition-all active:scale-90 cursor-pointer ${isAudioShuffle ? 'text-amber-400 ring-1 ring-amber-400/40 bg-amber-400/10' : 'text-white/60 hover:text-white'
              }`}
            title={isAudioShuffle ? 'Désactiver mode aléatoire' : 'Mode aléatoire'}
          >
            <Shuffle className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          <button
            type="button"
            onClick={handleAudioPrev}
            className="p-1.5 sm:p-2 text-white hover:text-amber-400 transition-all active:scale-90 cursor-pointer"
            title="Piste précédente"
          >
            <SkipBack className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
          </button>

          <button
            type="button"
            onClick={togglePlayPause}
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white text-stone-950 flex items-center justify-center hover:scale-105 active:scale-95 shadow-[0_8px_25px_rgba(255,255,255,0.3)] transition-all cursor-pointer shrink-0"
            title={isAudioPlaying ? 'Mettre en pause' : 'Lire'}
          >
            {isAudioPlaying ? (
              <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
            ) : (
              <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleAudioNext}
            className="p-1.5 sm:p-2 text-white hover:text-amber-400 transition-all active:scale-90 cursor-pointer"
            title="Piste suivante"
          >
            <SkipForward className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
          </button>

          <button
            type="button"
            onClick={toggleAudioRepeat}
            className={`p-1.5 sm:p-2 rounded-full hover:bg-white/10 transition-all active:scale-90 cursor-pointer relative ${isAudioRepeat !== 'off' ? 'text-amber-400 ring-1 ring-amber-400/40 bg-amber-400/10' : 'text-white/60 hover:text-white'
              }`}
            title={isAudioRepeat === 'one' ? 'Boucle 1 titre' : isAudioRepeat === 'all' ? 'Boucle tous les titres' : 'Boucle désactivée'}
          >
            <Repeat className="w-4 h-4 sm:w-5 sm:h-5" />
            {isAudioRepeat === 'one' && (
              <span className="absolute -top-0.5 -right-0.5 text-[8px] sm:text-[9px] font-black text-amber-400">1</span>
            )}
          </button>
        </div>
      </div>
    );
  };

  // Rendu de l'état vide (Image 1)
  const renderAudioEmptyState = () => (
    <div className="flex flex-1 flex-col items-center justify-center p-8 text-center select-none bg-[#090D1A] border-0 md:border-l border-white/10 animate-in fade-in duration-200 h-full min-h-[500px]">
      <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center shadow-[0_8px_30px_rgba(245,158,11,0.45)] border-2 border-white/30 ring-4 ring-black/40 relative mb-4">
        <div className="absolute inset-2 rounded-full border border-white/20 pointer-events-none" />
        <svg className="w-10 h-10 sm:w-12 sm:h-12 text-white filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)] relative z-10" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M2.5 10.5C2.5 7.8 4.2 5.5 6.5 4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
          <path d="M21.5 10.5C21.5 7.8 19.8 5.5 17.5 4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
          <path d="M9 16.5V5.5L20 3.5V14.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M9 9.5L20 7.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="6" cy="16.5" rx="3" ry="2.2" fill="#FFFFFF" stroke="currentColor" strokeWidth="1.8" transform="rotate(-15 6 16.5)" />
          <ellipse cx="17" cy="14.5" rx="3" ry="2.2" fill="#FFFFFF" stroke="currentColor" strokeWidth="1.8" transform="rotate(-15 17 14.5)" />
        </svg>
      </div>

      <h3 className="text-base sm:text-lg font-bold text-slate-200">
        Aucun son sélectionné
      </h3>
      <p className="text-xs text-slate-400 mt-1 max-w-xs">
        Sélectionnez une piste musicale dans la liste de gauche pour lancer la lecture.
      </p>
    </div>
  );

  return (
    <div className={`w-full h-full flex flex-col ${CLOUD_CARD.pageSurface} overflow-hidden select-none`}>
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 px-4 py-2.5 bg-black/90 text-white border border-white/20 rounded-xl shadow-2xl text-xs sm:text-sm font-semibold flex items-center gap-2 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Input de sélection de fichier */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImportAudio}
        accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.weba,.amr,.3ga"
        multiple
        className="hidden"
      />

      {/* EN-TÊTE FIXE DU MENU AUDIO */}
      <header className={`sticky top-0 z-30 w-full bg-white/95 dark:bg-[#0B101B]/95 backdrop-blur-md px-2 sm:px-6 md:px-10 lg:px-12 py-2 sm:py-2.5 ${CLOUD_CARD.headerBorder} shadow-xs ${((isViewerMaximized || viewerExpandLevel >= 1) && selectedTrack) ? 'hidden' : ((selectedTrack && isMobilePlayerOpen) ? 'hidden md:block' : '')}`}>
        <div className="w-full flex items-center justify-between gap-1.5 sm:gap-4">
          {/* GAUCHE : Bouton Retour et Titre Audio */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isViewerMaximized || viewerExpandLevel >= 1) {
                  setIsViewerMaximized(false);
                  resetViewerExpand();
                } else if (selectedTrack && isMobilePlayerOpen) {
                  handleCloseReader();
                } else {
                  resetViewerExpand();
                  onBack();
                }
              }}
              className="flex items-center gap-1.5 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-full bg-[#04060A] hover:bg-[#121826] text-white border border-white/10 transition-all cursor-pointer active:scale-95 shadow-sm font-bold text-xs"
              title={isViewerMaximized ? "Réduire la vue" : (selectedTrack && isMobilePlayerOpen) ? "Fermer le lecteur" : "Retour au gestionnaire de fichiers"}
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
              <span className="hidden xs:inline">{isViewerMaximized ? "Réduire" : "Retour"}</span>
            </button>

            <div className="hidden sm:block">
              <h1 className="text-xs sm:text-sm md:text-base font-black text-stone-900 dark:text-white leading-tight">
                Audio
              </h1>
              <p className="text-[10px] sm:text-[11px] font-semibold text-stone-500 dark:text-slate-400 leading-tight">
                {filteredAudio.length} piste{filteredAudio.length > 1 ? 's' : ''} • {formattedAudioSize}
              </p>
            </div>
          </div>

          {/* MILIEU : Barre de Recherche Audio */}
          <div className="flex-1 min-w-0 max-w-xs sm:max-w-sm md:max-w-md mx-auto relative flex items-center px-0.5 sm:px-2">
            <div className="w-full flex items-center bg-[#04060A] hover:bg-[#0A0E18] focus-within:bg-[#0A0E18] focus-within:ring-2 focus-within:ring-amber-500/50 border border-white/10 rounded-full px-2.5 sm:px-4 py-1 sm:py-1.5 transition-all shadow-inner gap-1.5 sm:gap-2">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400/80 shrink-0 stroke-[2.2]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher dans Audio..."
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

          {/* DROITE : Espace d'étude & + Importer */}
          <div className="shrink-0 flex items-center gap-1 sm:gap-2">
            {onOpenStudySpace && (
              <button
                type="button"
                onClick={() => onOpenStudySpace(selectedTrack || undefined, 'Audio', audioList)}
                className="hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#04060A] hover:bg-[#101827] text-emerald-400 border border-emerald-500/30 transition-all font-bold text-xs"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Menu de création</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-4 py-1 sm:py-2 rounded-full bg-[#04060A] hover:bg-[#0A0E18] text-amber-400 border border-amber-500/40 hover:border-amber-400 transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm text-[11px] sm:text-sm font-black"
              title="Importer un fichier audio"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 stroke-[2.5]" />
              <span className="sm:hidden">Importer</span>
              <span className="hidden sm:inline">+ Importer</span>
            </button>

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

      {/* DISPOSITION SPLIT EN DEUX COLONNES */}
      <div className="flex-1 flex flex-col md:flex-row w-full overflow-hidden relative min-h-0 h-full">
        {/* PANNEAU DE GAUCHE : LISTE OU GRILLE CARRÉE DES SONS */}
        <div className={`overflow-y-auto px-2.5 sm:px-5 py-3 sm:py-4 pb-24 ${
          (isViewerMaximized || viewerExpandLevel >= 1) && selectedTrack && isMobilePlayerOpen
            ? 'hidden'
            : (selectedTrack && isMobilePlayerOpen)
              ? 'hidden md:block md:w-5/12 lg:w-5/12 xl:w-5/12 border-0 md:border-r border-stone-200/90 dark:border-white/10'
              : 'w-full md:w-5/12 lg:w-5/12 xl:w-5/12 border-0 md:border-r border-stone-200/90 dark:border-white/10'
        }`}>
          <div className="w-full space-y-3">
            {/* En-tête de la liste avec bascule Liste / Grille carrée unifiée */}
            <div className={`flex items-center justify-between px-0.5 ${CLOUD_CARD.sectionDivider}`}>
              <div className="flex items-center gap-2">
                <Music className="w-4 h-4 text-amber-500 dark:text-amber-400 stroke-[2.2]" />
                <span className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white tracking-wide">
                  Les sons ({filteredAudio.length})
                </span>
              </div>
              <div className="flex items-center gap-1 bg-stone-200/80 dark:bg-slate-900 border border-stone-300/80 dark:border-white/10 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => setAudioViewMode('list')}
                  className={`p-1 rounded-md transition-colors cursor-pointer ${audioViewMode === 'list' ? 'bg-amber-500 text-stone-950 shadow-xs' : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'}`}
                  title="Vue liste"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAudioViewMode('grid')}
                  className={`p-1 rounded-md transition-colors cursor-pointer ${audioViewMode === 'grid' ? 'bg-amber-500 text-stone-950 shadow-xs' : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'}`}
                  title="Vue grille carrée unifiée"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Pistes audio */}
            <CloudTopLoaderBar active={isAudioFetching && !(loading && filteredAudio.length === 0)} colorClass="bg-amber-500" />

            {(loading || (isAudioQueryLoading && filteredAudio.length === 0)) ? (
              audioViewMode === 'grid'
                ? <SkeletonCardGrid count={12} gridClassName={selectedTrack ? CLOUD_GRID.split : CLOUD_GRID.full} />
                : <SkeletonAudioList count={6} />
            ) : filteredAudio.length === 0 ? (
              <div className="py-20 text-center text-stone-500 dark:text-slate-400">
                {sortOption === 'pinned' ? (
                  <Pin className="w-12 h-12 mx-auto mb-3 opacity-40 stroke-[1.5] text-amber-400" />
                ) : sortOption === 'duplicates' ? (
                  <Copy className="w-12 h-12 mx-auto mb-3 opacity-40 stroke-[1.5] text-rose-400" />
                ) : (
                  <Music className="w-12 h-12 mx-auto mb-3 opacity-30 stroke-[1.5] text-amber-400" />
                )}
                <p className={`text-sm font-semibold ${sortOption === 'pinned' ? 'text-amber-400' : sortOption === 'duplicates' ? 'text-rose-400' : ''}`}>
                  {sortOption === 'pinned'
                    ? 'Aucun fichier audio épinglé'
                    : sortOption === 'duplicates'
                      ? 'Aucun résultat pour les doublons'
                      : 'Aucun son disponible'}
                </p>
                <p className="text-xs opacity-70 mt-1 max-w-sm mx-auto">
                  {sortOption === 'pinned'
                    ? 'Vous n\'avez pas encore de pistes audio épinglées. Utilisez l\'option "Épinglez" dans le menu à 3 traits pour en épingler.'
                    : sortOption === 'duplicates'
                      ? 'Tous vos fichiers audio sont uniques dans la base de données. Aucun doublon détecté.'
                      : 'Ce dossier ne contient aucun fichier audio pour le moment.'}
                </p>
                {(sortOption === 'duplicates' || sortOption === 'pinned') && (
                  <button
                    type="button"
                    onClick={() => setSortOption('recent')}
                    className={`mt-3 px-4 py-1.5 rounded-full text-white text-xs font-bold transition-all shadow-sm cursor-pointer ${sortOption === 'pinned' ? 'bg-amber-600 hover:bg-amber-500' : 'bg-amber-600 hover:bg-amber-500'
                      }`}
                  >
                    Afficher tous les sons
                  </button>
                )}
              </div>
            ) : audioViewMode === 'grid' ? (
              <>
                <div className={selectedTrack ? CLOUD_GRID.split : CLOUD_GRID.full}>
                  {filteredAudio.slice(0, visibleCount).map((track, idx) => {
                    const isSelected = selectedTrack?.id === track.id;
                    const isMenuOpen = activeMenuTrackId === track.id;
                    const isChecked = selectedItemIds.includes(track.id);
                    const isSaving = savingProgress[track.id] !== undefined;
                    const saveError = savingErrors[track.id];
                    const hasFailed = Boolean(saveError);

                    return (
                      <div
                        key={track.id}
                        style={{ animationDelay: `${Math.min(idx % BATCH_SIZE, 11) * 32}ms` }}
                        onClick={() => {
                          if (isSelectionMode) {
                            setActiveMenuTrackId(null);
                            handleMenuAction('check', track);
                            return;
                          }
                          if (hasFailed || isSaving || track.isUploading) return;
                          if (isSelected) {
                            setIsMobilePlayerOpen(true);
                            if (!isAudioPlaying) playAudio();
                            return;
                          }
                          globalPlayTrack(track, filteredAudio);
                          setIsMobilePlayerOpen(true);
                        }}
                        className={`cloud-card-reveal group relative ${CLOUD_CARD.squareRadius} bg-gradient-to-br from-[#121929] via-[#0B0F19] to-black border transition-all duration-200 select-none ${
                          hasFailed
                            ? 'opacity-60 border-rose-500 ring-2 ring-rose-500/60 cursor-not-allowed'
                            : (isSaving || track.isUploading)
                              ? 'opacity-50 pointer-events-none border-amber-400/40 cursor-not-allowed'
                              : isChecked || isSelected
                                ? 'border-amber-400 ring-2 ring-amber-400/75 shadow-lg scale-[1.01] cursor-pointer'
                                : 'border-stone-300/80 dark:border-white/10 hover:border-amber-400/70 shadow-sm cursor-pointer'
                        } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
                      >
                        <div className={`absolute inset-0 ${CLOUD_CARD.innerRadius} overflow-hidden pointer-events-none`}>
                          <AudioCardPreview track={track} className="w-full h-full object-cover opacity-45 group-hover:scale-105 group-hover:opacity-60 transition-all duration-300" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center shadow-[0_6px_18px_rgba(245,158,11,0.45)] group-hover:scale-110 transition-transform duration-200 border border-white/30">
                              {isSelected && isAudioPlaying ? (
                                <Pause className="w-4 h-4 sm:w-5 sm:h-5 text-white fill-current" />
                              ) : (
                                <Music className="w-4 h-4 sm:w-5 sm:h-5 text-white drop-shadow-sm" />
                              )}
                            </div>
                          </div>
                          <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/65 to-transparent">
                            <p className="text-[8.5px] sm:text-[10.5px] font-bold text-white truncate drop-shadow-sm leading-tight" title={track.name}>{track.name}</p>
                            <p className="text-[7.5px] sm:text-[9px] text-amber-300/90 font-semibold truncate leading-tight">{track.artist || 'Audio'}</p>
                          </div>
                        </div>

                        <div className="absolute top-1 sm:top-1.5 left-1 sm:left-1.5 z-20 flex items-center gap-1">
                          <div className="relative">
                            <button
                              type="button"
                              id={`audio-menu-trigger-${track.id}`}
                              disabled={isSelectionMode || selectedItemIds.length > 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isSelectionMode || selectedItemIds.length > 0) return;
                                setActiveMenuTrackId(isMenuOpen ? null : track.id);
                              }}
                              className={`studycloud-menu-trigger ${CLOUD_CARD.menuBtn} ${isSelectionMode || selectedItemIds.length > 0 ? 'opacity-20 cursor-not-allowed pointer-events-none' : 'hover:bg-black cursor-pointer active:scale-90'}`}
                              title="Options"
                            >
                              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
                            </button>
                            {isMenuOpen && !isSelectionMode && selectedItemIds.length === 0 && renderAudioOptionsMenu(track, document.getElementById(`audio-menu-trigger-${track.id}`))}
                          </div>
                          {track.isFavorite && (
                            <span className="p-0.5 sm:p-1 rounded-md bg-black/75 text-amber-400 border border-amber-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm">
                              <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-amber-400 text-amber-400" />
                            </span>
                          )}
                        </div>

                        <div className="absolute top-1 sm:top-1.5 right-1 sm:right-1.5 z-10 pointer-events-none">
                          <span className={CLOUD_CARD.sizeBadge}>{track.size || 'MP3'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {visibleCount < filteredAudio.length && (
                  <div className="pt-4 pb-6 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleCount(c => c + 30)}
                      className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                    >
                      Afficher plus ({filteredAudio.length - visibleCount} restants)
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-1.5">
                {filteredAudio.slice(0, visibleCount).map((track) => {
                  const isSelected = selectedTrack?.id === track.id;
                  const isMenuOpen = activeMenuTrackId === track.id;
                  const isChecked = selectedItemIds.includes(track.id);
                  const isSaving = savingProgress[track.id] !== undefined;
                  const progressVal = savingProgress[track.id] || 0;
                  const saveError = savingErrors[track.id];
                  const hasFailed = Boolean(saveError);

                  return (
                    <div
                      key={track.id}
                      onClick={() => {
                        if (isSelectionMode) {
                          setActiveMenuTrackId(null);
                          handleMenuAction('check', track);
                          return;
                        }
                        if (hasFailed) {
                          showToast("Enregistrement échoué. Utilisez la croix pour retirer ou le bouton Réessayer.");
                          return;
                        }
                        if (isSaving || track.isUploading) {
                          showToast("Ce son est encore en cours d'enregistrement, veuillez patienter...");
                          return;
                        }
                        if (isSelected) {
                          setIsMobilePlayerOpen(true);
                          if (!isAudioPlaying) {
                            playAudio();
                          }
                          return;
                        }
                        globalPlayTrack(track, filteredAudio);
                        // Clic sur la carte/le son : ouvre le lecteur complet
                        setIsMobilePlayerOpen(true);
                      }}
                      className={`group flex items-center justify-between gap-2.5 p-2.5 rounded-lg sm:rounded-xl transition-all select-none border relative overflow-hidden ${isMenuOpen ? 'z-50 overflow-visible' : 'z-10'
                        } ${hasFailed
                          ? 'opacity-60 border-rose-500 bg-rose-950/20 shadow-sm ring-1 ring-rose-500/40 cursor-not-allowed'
                          : (isSaving || track.isUploading)
                            ? 'opacity-50 pointer-events-none border-amber-400/40 bg-amber-500/5 cursor-not-allowed'
                            : isChecked
                              ? 'bg-amber-500/15 dark:bg-amber-950/40 border-amber-400 dark:border-amber-500 shadow-xs ring-1 ring-amber-400/40 cursor-pointer'
                              : isSelected
                                ? 'bg-amber-500/10 dark:bg-amber-950/30 border-amber-400 dark:border-amber-500 shadow-xs ring-1 ring-amber-400/30 cursor-pointer'
                                : 'bg-white dark:bg-slate-900/80 border-stone-200/90 dark:border-white/10 hover:border-amber-400/70 hover:shadow-sm cursor-pointer'
                        }`}
                    >
                      {/* Ligne de progression en temps réel collée en haut qui se remplit (comme dans Mes fichiers) */}
                      {isSaving && !hasFailed && (
                        <div className="absolute top-0 inset-x-0 h-1.5 bg-stone-900/40 dark:bg-black/60 z-30 overflow-hidden pointer-events-none rounded-t-2xl">
                          <div
                            className="h-full bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 transition-all duration-300 ease-out shadow-[0_0_12px_#f59e0b]"
                            style={{ width: `${Math.min(100, Math.max(10, progressVal))}%` }}
                          />
                        </div>
                      )}
                      {hasFailed && (
                        <div className="absolute top-0 inset-x-0 h-1.5 bg-rose-500 z-30 overflow-hidden pointer-events-none rounded-t-2xl shadow-[0_0_10px_#f43f5e]" />
                      )}

                      {/* Vignette album + Titre + Artiste + Métadonnées */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {isSelectionMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMenuAction('check', track);
                            }}
                            className="p-1 rounded-lg text-amber-400 hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                          >
                            {isChecked ? (
                              <CheckSquare className="w-5 h-5 fill-amber-400/20" />
                            ) : (
                              <Square className="w-5 h-5 text-slate-400" />
                            )}
                          </button>
                        )}

                        <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-stone-900 border border-stone-200 dark:border-white/10 relative shadow-sm">
                          <AudioCardPreview
                            track={track}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                          {track.isFavorite && (
                            <div className="absolute top-1 left-1 z-20 p-0.5 rounded bg-black/75 text-amber-400 border border-amber-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Favori">
                              <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                            </div>
                          )}
                          {isSaving && !hasFailed && (
                            <div className="absolute inset-0 bg-black/35 backdrop-blur-[0.5px] flex items-center justify-center pointer-events-none">
                              <div className="w-4 h-4 border-2 border-amber-400 border-t-transparent rounded-full animate-spin shadow-sm" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h4 className={`text-xs sm:text-sm font-bold truncate leading-tight ${isSelected ? 'text-amber-600 dark:text-amber-300 font-black' : 'text-stone-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-300 transition-colors'
                              }`}>
                              {track.name}
                            </h4>
                            {track.isFavorite && (
                              <span title="Favori" className="inline-flex">
                                <Star className="w-3.5 h-3.5 shrink-0 fill-amber-400 text-amber-400 drop-shadow-sm" />
                              </span>
                            )}
                            {(track.isPinned || isItemPinned(track)) && (
                              <span title="Épinglé" className="inline-flex">
                                <Pin className="w-3 h-3 shrink-0 rotate-45 text-purple-400" />
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] sm:text-xs text-stone-500 dark:text-slate-400 font-medium truncate mt-0.5">
                            {track.artist || 'Artiste inconnu'}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-stone-400 dark:text-slate-500 font-medium">
                            <span>{track.size}</span>
                            <span>•</span>
                            <span>{formatAudioTime((isSelected && duration > 0) ? duration : (track.durationSec || 0))}</span>
                          </div>
                        </div>
                      </div>

                      {/* Droite : Bouton Play/Pause + Animation d'égaliseur + Date + Menu 3 traits */}
                      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                        {isSelected && (
                          <div
                            className="flex items-end gap-1 h-5 px-1 py-0.5 shrink-0"
                            title={isAudioPlaying ? 'Lecture en cours' : 'En pause'}
                          >
                            <span
                              className={`w-1 rounded-full bg-amber-400 ${isAudioPlaying ? 'music-bar-1' : ''}`}
                              style={{
                                height: isAudioPlaying ? undefined : '5px',
                                animation: isAudioPlaying ? undefined : 'none',
                                animationPlayState: isAudioPlaying ? 'running' : 'paused'
                              }}
                            />
                            <span
                              className={`w-1 rounded-full bg-amber-300 ${isAudioPlaying ? 'music-bar-2' : ''}`}
                              style={{
                                height: isAudioPlaying ? undefined : '14px',
                                animation: isAudioPlaying ? undefined : 'none',
                                animationPlayState: isAudioPlaying ? 'running' : 'paused'
                              }}
                            />
                            <span
                              className={`w-1 rounded-full bg-yellow-400 ${isAudioPlaying ? 'music-bar-3' : ''}`}
                              style={{
                                height: isAudioPlaying ? undefined : '9px',
                                animation: isAudioPlaying ? undefined : 'none',
                                animationPlayState: isAudioPlaying ? 'running' : 'paused'
                              }}
                            />
                            <span
                              className={`w-1 rounded-full bg-amber-400 ${isAudioPlaying ? 'music-bar-4' : ''}`}
                              style={{
                                height: isAudioPlaying ? undefined : '4px',
                                animation: isAudioPlaying ? undefined : 'none',
                                animationPlayState: isAudioPlaying ? 'running' : 'paused'
                              }}
                            />
                          </div>
                        )}

                        {/* Bouton favori direct */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFavorite(track);
                          }}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${track.isFavorite
                              ? 'text-amber-400 hover:bg-amber-400/10'
                              : 'text-stone-300 dark:text-slate-600 hover:text-amber-400 hover:bg-white/10'
                            }`}
                          title={track.isFavorite ? 'Retirer des favoris' : 'Mettre en favori'}
                        >
                          <Star className={`w-4 h-4 ${track.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                        </button>

                        {/* Bouton lecture rapide : lance la lecture SANS ouvrir le lecteur plein écran de l'Image 1 */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isSaving || track.isUploading) {
                              showToast("Ce son est encore en cours d'enregistrement, veuillez patienter...");
                              return;
                            }
                            if (isSelected) {
                              togglePlayPause();
                            } else {
                              globalPlayTrack(track, filteredAudio);
                              // Ne pas ouvrir setIsMobilePlayerOpen ici (lecture directe dans la liste)
                            }
                          }}
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${isSelected && isAudioPlaying
                              ? 'bg-amber-500 text-stone-950 shadow-md'
                              : 'bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 hover:bg-amber-500 hover:text-stone-950'
                            }`}
                          title={isSelected && isAudioPlaying ? 'Pause' : 'Reprendre la lecture'}
                        >
                          {isSelected && isAudioPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          )}
                        </button>

                        {hasFailed ? (
                          <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleRetryUpload(track.id)}
                              className="px-2 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/40 rounded-lg text-[10px] font-bold cursor-pointer"
                            >
                              Réessayer
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDismissFailedUpload(track.id)}
                              className="p-1 hover:bg-rose-500/20 text-rose-400 rounded-lg cursor-pointer"
                              title="Retirer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : isSaving ? (
                          <span className="text-[10px] text-amber-500 dark:text-amber-400 font-black animate-pulse whitespace-nowrap bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-400/30">
                            Enregistrement {Math.round(progressVal)}%
                          </span>
                        ) : (
                          <span className="hidden sm:inline text-[11px] text-stone-400 dark:text-slate-500 whitespace-nowrap">
                            {track.date || "Aujourd'hui, 11:34"}
                          </span>
                        )}

                        {/* Bouton 3 traits menu avec 12 options complètes */}
                        <div className="relative">
                          <button
                            type="button"
                            id={`audio-menu-trigger-${track.id}`}
                            disabled={isSelectionMode || selectedItemIds.length > 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isSelectionMode || selectedItemIds.length > 0) return;
                              setActiveMenuTrackId(isMenuOpen ? null : track.id);
                            }}
                            className={`studycloud-menu-trigger p-1.5 rounded-lg transition-colors ${isSelectionMode || selectedItemIds.length > 0
                                ? 'opacity-20 cursor-not-allowed pointer-events-none text-stone-400'
                                : 'text-stone-400 hover:text-stone-700 dark:hover:text-white hover:bg-stone-200 dark:hover:bg-slate-800 cursor-pointer'
                              }`}
                            title={isSelectionMode || selectedItemIds.length > 0 ? "Menu désactivé en mode sélection" : "Options"}
                          >
                            <Menu className="w-4 h-4 stroke-[2]" />
                          </button>
                          {isMenuOpen && !isSelectionMode && selectedItemIds.length === 0 && renderAudioOptionsMenu(track, document.getElementById(`audio-menu-trigger-${track.id}`))}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {visibleCount < filteredAudio.length && (
                  <div className="pt-4 pb-6 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleCount(c => c + 30)}
                      className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                    >
                      Afficher plus ({filteredAudio.length - visibleCount} restants)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* PANNEAU DE DROITE : LECTEUR AUDIO DÉDIÉ OU ÉTAT VIDE (IMAGES 1 & 2) */}
        {selectedTrack ? (
          <div className={`flex flex-col bg-[#090D1A] animate-in fade-in duration-150 ${
            viewerExpandLevel >= 2
              ? 'fixed inset-0 z-50 w-screen h-screen'
              : (isViewerMaximized || viewerExpandLevel >= 1)
                ? 'w-full flex-1 h-full min-h-0'
                : isMobilePlayerOpen
                  ? 'flex w-full flex-1 h-full md:w-7/12 lg:w-7/12 xl:w-7/12 md:border-l border-0 border-white/10'
                  : 'hidden md:flex md:w-7/12 lg:w-7/12 xl:w-7/12 md:min-h-0 flex-1 border-0 md:border-l border-white/10'
          } ${(!isViewerMaximized && viewerExpandLevel < 1) ? 'md:w-7/12 md:border-l md:border-t-0' : ''}`}>
            {renderAudioPlayer(selectedTrack)}
          </div>
        ) : (
          <div className="hidden md:flex md:w-7/12 lg:w-7/12 xl:w-7/12 flex-col">
            {renderAudioEmptyState()}
          </div>
        )}
      </div>

      {/* Barre d'actions flottante de multi-sélection */}
      {isSelectionMode && selectedItemIds.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[95vw] bg-[#0B101D] border-2 border-amber-500/40 rounded-2xl shadow-2xl px-3 sm:px-4 py-2 sm:py-2.5 flex items-center gap-2 sm:gap-3 text-xs text-white backdrop-blur-md animate-in slide-in-from-bottom-3 duration-200 overflow-x-auto no-scrollbar">
          <span className="font-bold text-amber-300">
            {selectedItemIds.length} sélectionné{selectedItemIds.length > 1 ? 's' : ''}
          </span>
          <div className="h-4 w-px bg-white/20" />
          <button
            type="button"
            onClick={() => {
              const selected = filteredAudio.filter(t => selectedItemIds.includes(t.id));
              selected.forEach(t => handleDownload(t));
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Télécharger
          </button>
          {onOpenCreateShareLink && (
            <button
              type="button"
              onClick={() => {
                const selected = filteredAudio.filter(t => selectedItemIds.includes(t.id));
                if (selected.length > 0) {
                  onOpenCreateShareLink(selected.map(track => ({
                    id: track.id,
                    name: track.name,
                    size: track.sizeBytes || 0,
                    type: track.extension || 'MP3',
                    url: track.audioUrl || track.url,
                    category: 'audio',
                    extension: track.extension,
                    r2Key: (track as any).r2Key || (track as any).r2_key,
                    file: (track as any).file,
                  })));
                  setSelectedItemIds([]);
                  setIsSelectionMode(false);
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 font-semibold cursor-pointer"
              title="Créer un lien de partage pour la sélection"
            >
              <Link className="w-3.5 h-3.5" /> Créer un lien
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const selected = filteredAudio.filter(t => selectedItemIds.includes(t.id));
              if (selected.length > 0) {
                handleMenuAction('move', selected[0]);
              }
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 font-semibold cursor-pointer"
          >
            <FolderInput className="w-3.5 h-3.5" /> Déplacer / Copier
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm(`Déplacer les ${selectedItemIds.length} son(s) sélectionné(s) dans la corbeille ?`)) return;
              const toDelete = filteredAudio.filter(t => selectedItemIds.includes(t.id));
              const ids = toDelete.map(t => t.id);

              // 1. Retrait immédiat de l'UI
              setAudioList(prev => prev.filter(t => !ids.includes(t.id)));
              if (selectedTrack && ids.includes(selectedTrack.id)) {
                setSelectedTrack(null);
                pauseAudio();
              }
              setSelectedItemIds([]);
              setIsSelectionMode(false);

              // 2. Persister les IDs pour éviter toute réapparition dans la liste active
              ids.forEach(id => {
                markItemDeleted(id);
                CloudDataStore.dismissRecent(id);
                LocalSyncReplication.recordLocalDeletion(id, 'audio');
                pendingAudioItemsRef.current.delete(id);
              });

              // 3. Déplacer vers la corbeille dans CloudDataStore
              const trashedFiles = toDelete.map(t => ({ ...t, isTrash: true, category: 'audio', sourceCategory: 'audio', source: 'Audio' }));
              CloudDataStore.moveToTrash(trashedFiles as any);

              // 4. Synchroniser avec le serveur
              for (const t of toDelete) {
                CloudStorageAPI.deleteAudio(t.id, t.name).catch(() => { });
              }
              invalidateCloudQueries.audio().catch(() => { });
              invalidateCloudQueries.trash().catch(() => { });
              invalidateCloudQueries.overview().catch(() => { });
              showToast(`${toDelete.length} son(s) déplacé(s) dans la corbeille 🗑️`);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Supprimer
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedItemIds([]);
              setIsSelectionMode(false);
            }}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            title="Annuler sélection"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Modales de transfert classeur */}
      {renderTransferPromptModal()}
      {renderTransferFolderModal()}

      {/* MODAL FORMAT NON COMPATIBLE AU MILIEU DE L'ÉCRAN */}
      <IncompatibleFormatModal
        info={incompatibleAlertInfo}
        onClose={() => setIncompatibleAlertInfo(null)}
      />
    </div>
  );
};
