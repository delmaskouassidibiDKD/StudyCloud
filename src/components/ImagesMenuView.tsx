import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ImageIcon,
  Search,
  Plus,
  Star,
  Share2,
  Download,
  Trash2,
  Maximize2,
  Minimize2,
  X,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Check,
  Menu,
  CheckSquare,
  Square,
  Lock,
  Unlock,
  FolderInput,
  FolderArchive,
  Copy,
  Pin,
  Pencil,
  Link,
  AlertCircle,
  RotateCcw,
  RotateCw,
  UserCheck
} from 'lucide-react';
import { CloudStorageAPI } from '../services/cloudStorageService';
import { CloudDataStore, isItemDeleted, markItemDeleted, unmarkItemDeleted, isMesFichiersItem } from '../services/cloudDataStore';
import { LocalSyncReplication } from '../services/localSyncReplication';
import { useImagesList } from '../hooks/useCloudQueries';
import { invalidateCloudQueries } from '../services/queryClient';
import { storeFileBlob, getFileBlobUrl, getFileBlob, deleteFileBlob, storeThumbnailData } from '../services/localFileStorage';
import { compressFile, formatBytes } from '../utils/fileCompressor';
import { setCachedMediaThumbnail, getCachedMediaThumbnail } from '../services/mediaPreviewService';
import { FileItem } from './Page1FilesMenuView';
import { UploadQueue } from '../services/uploadQueue';
import { ImageCardPreview } from './ImageCardPreview';
import { SkeletonCardGrid } from './SkeletonWave';
import { ModernImageViewer } from './ModernImageViewer';
import { ClasseurCreatedFolder, lightenColor } from './Folder3DModels';
import { HeaderMenuControls, applyFileSorting, type SortOption, parseSizeToBytes, isItemPinned } from './HeaderMenuControls';
import { validateFilesForMenuAsync, CATEGORY_LABELS, isWhatsAppAudio } from '../services/fileTypeValidator';
import { IncompatibleFormatModal, IncompatibleAlertInfo } from './IncompatibleFormatModal';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { ViewerHeaderActionsMenu } from './ViewerHeaderActionsMenu';
import { useViewerExpandLevel, setViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';
import { handleNativeShare } from '../utils/nativeShare';
import { ensureFileExtension } from '../utils/fileExtensionHelper';
import { applyDashboardWallpaper } from '../utils/wallpaperHelper';
import { computeSmartMenuStyle, useSmartContextMenuClose } from '../hooks/useContextMenuPosition';

interface ImagesMenuViewProps {
  onBack: () => void;
  onOpenStudySpace?: (file?: any, folderName?: string, folderFiles?: any[]) => void;
  onOpenCreateShareLink?: (items: any[]) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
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

const isExcludedFromImages = (d: any): boolean => {
  if (!d) return true;
  if (isMesFichiersItem(d)) return true;
  // Exclusion stricte des fichiers importés pendant l'étude
  if (d.category === 'study' || d.isStudyImport || d.is_study_import || d.isLeftMenuImport) return true;
  if (d.uploadSource === 'left-menu-study' || (typeof d.uploadSource === 'string' && d.uploadSource.includes('study'))) return true;
  if (d.folderName === 'Fichiers importés' || d.source === 'Espace détude' || d.source === "Espace d'étude") return true;
  if (d.r2Key && d.r2Key.includes('/study/')) return true;
  if (typeof d.id === 'string') {
    try {
      const studyRaw = localStorage.getItem('unifolder_study_imported_files');
      if (studyRaw && studyRaw.includes(d.id)) return true;
      const lmRaw = localStorage.getItem('unifolder_left_menu_general_imports');
      if (lmRaw && lmRaw.includes(d.id)) return true;
    } catch (e) { }
  }
  if (d.category === 'classeur' || d.category === 'classeur_folder' || d.category === 'mes-fichiers' || d.category === 'trash' || d.category === 'secure') return true;
  const fId = d.folderId || d.folder_id || d.originalFolderId;
  if (fId && !['images', 'root', 'default-folder', 'menu-images'].includes(fId)) return true;
  if (typeof d.id === 'string' && (d.id.startsWith('folder_') || d.id.startsWith('cf_folder_') || d.id.startsWith('cf-folder-'))) return true;
  if (d.r2Key && (d.r2Key.includes('/classeur/') || d.r2Key.includes('/mes-fichiers/'))) return true;
  if ((d as any).uploadSource === 'mes-fichiers' || d.source === 'mes-fichiers' || d.source === 'Mes fichiers' || d.source === 'Classeur' || d.source === 'Dossier 3D') return true;
  if (d.matiere && d.matiere !== 'Images' && d.matiere !== 'menu-images') return true;
  if (d.matiereId && d.matiereId !== 'menu-images' && d.matiereId !== 'images' && !d.matiereId.startsWith('menu-images')) return true;
  if (d.folderName && !['Images', 'root', 'default-folder', 'menu-images'].includes(d.folderName)) return true;
  if (d.isFolder || d.is_folder || d.isClasseurFolder) return true;
  return false;
};

export const ImagesMenuView: React.FC<ImagesMenuViewProps> = ({
  onBack,
  onOpenStudySpace,
  onOpenCreateShareLink,
  isFullscreen = false,
  onToggleFullscreen
}) => {
  const { data: serverImages = [], isLoading: isImagesQueryLoading } = useImagesList();
  const [imagesList, setImagesList] = useState<FileItem[]>(() => {
    return (CloudDataStore.getState().images || []).filter(i => !isExcludedFromImages(i));
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('recent');

  // Lecteur d'image actif (split à droite - Image 5)
  const [selectedImage, setSelectedImage] = useState<FileItem | null>(null);
  const [isViewerMaximized, setIsViewerMaximized] = useState(false);
  const viewerExpandLevel = useViewerExpandLevel();
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [incompatibleAlertInfo, setIncompatibleAlertInfo] = useState<IncompatibleAlertInfo | null>(null);

  // Défilement Infini (12 images par lot avec mise en cache instantanée)
  const BATCH_SIZE = 12;
  const [visibleCount, setVisibleCount] = useState<number>(BATCH_SIZE);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  // Progression d'enregistrement et gestion d'erreurs en temps réel (comme dans Mes Fichiers et Vidéos)
  const [savingProgress, setSavingProgress] = useState<Record<string, number>>({});
  const [savingErrors, setSavingErrors] = useState<Record<string, string>>({});
  const savingIntervalsRef = useRef<Record<string, any>>({});

  // État du menu 3 traits dédié et indépendant pour chaque image (Image 2)
  const [activeMenuImageId, setActiveMenuImageId] = useState<string | null>(null);
  const duplicatingIdsRef = useRef<Set<string>>(new Set());

  // Mode sélection & éléments cochés
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);

  // États pour "Le déplacer / Créer une copie"
  const [isTransferPromptOpen, setIsTransferPromptOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferMode, setTransferMode] = useState<'move' | 'copy'>('move');
  const [itemsToTransfer, setItemsToTransfer] = useState<FileItem[]>([]);
  const [classeur3DFolders, setClasseur3DFolders] = useState<ClasseurCreatedFolder[]>([]);
  const [transferSelectedFolderIds, setTransferSelectedFolderIds] = useState<string[]>([]);
  const [transferNavFolderId, setTransferNavFolderId] = useState<string | null>(null);
  const [transferSearchQuery, setTransferSearchQuery] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Fermeture intelligente du menu 3 traits (clic extérieur, défilement, Escape)
  useSmartContextMenuClose(Boolean(activeMenuImageId), () => setActiveMenuImageId(null));

  // Animation et suivi en continu de la ligne de progression qui se remplit
  const startSavingAnimation = (fileIds: string[]) => {
    if (!fileIds || fileIds.length === 0) return;

    // 1. Initialisation immédiate visible (12%)
    setSavingProgress(prev => {
      const next = { ...prev };
      fileIds.forEach(id => {
        next[id] = 12;
      });
      return next;
    });

    // 2. Progression animée en continu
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

        current += Math.floor(Math.random() * 10) + 8;
        if (current >= 95) {
          current = 95;
          clearInterval(interval);
          delete savingIntervalsRef.current[id];
        }

        setSavingProgress(prev => {
          if (prev[id] === undefined) return prev;
          const higher = Math.max(prev[id], current);
          return { ...prev, [id]: higher };
        });
      }, 300);

      savingIntervalsRef.current[id] = interval;
    });
  };

  // Écoute en temps réel de la file d'attente d'upload liée au Cloudflare Worker (D1/R2)
  useEffect(() => {
    const unsubscribe = UploadQueue.subscribe((queueState) => {
      const activeProg: Record<string, number> = {};
      const activeErrs: Record<string, string> = {};

      queueState.tasks.forEach(task => {
        if (task.category === 'images' || task.id.startsWith('img-')) {
          if (task.status === 'uploading' || task.status === 'pending') {
            activeProg[task.id] = Math.max(task.progress || 12, 12);
          } else if (task.status === 'completed') {
            activeProg[task.id] = 100;
            if (savingIntervalsRef.current[task.id]) {
              clearInterval(savingIntervalsRef.current[task.id]);
              delete savingIntervalsRef.current[task.id];
            }
            // Mise à jour immédiate dès la confirmation d'enregistrement en base
            const uploadedUrl = task.fileItem?.url || (task as any).uploadUrl;
            const uploadedR2Key = task.fileItem?.r2Key || (task as any).r2Key;
            if (uploadedUrl || uploadedR2Key) {
              setImagesList(prev => prev.map(img => img.id === task.id ? {
                ...img,
                url: uploadedUrl || img.url,
                previewUrl: uploadedUrl || img.previewUrl,
                thumbnailUrl: uploadedUrl || (img as any).thumbnailUrl,
                r2Key: uploadedR2Key || img.r2Key,
              } : img));
            }
            CloudStorageAPI.getImagesList().then((data) => {
              if (data && Array.isArray(data)) {
                setImagesList(data);
                CloudDataStore.setImages(data as any);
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
            // Une fois bien enregistré (100%), la ligne d'enregistrement disparaît après 400ms
            setTimeout(() => {
              setSavingProgress(curr => {
                const clean = { ...curr };
                delete clean[id];
                return clean;
              });
            }, 400);
          } else {
            next[id] = Math.max(prev[id] || 0, pct);
          }
        });
        // Si une tâche a échoué, on la retire de la barre de progression pour afficher l'alerte rouge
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
      if (!detail || detail.category === 'images' || String(detail.fileId).startsWith('img-')) {
        CloudStorageAPI.getImagesList().then((data) => {
          if (data && Array.isArray(data)) {
            setImagesList(data);
            CloudDataStore.setImages(data as any);
          }
        }).catch(() => { });
      }
    };
    window.addEventListener('studycloud_file_uploaded', handleUploadedEvent);

    const handleCancelled = (ev: Event) => {
      const fid = (ev as CustomEvent)?.detail?.fileId;
      if (!fid) return;
      if (savingIntervalsRef.current[fid]) {
        clearInterval(savingIntervalsRef.current[fid]);
        delete savingIntervalsRef.current[fid];
      }
      setImagesList(prev => prev.filter(i => i.id !== fid));
      setSelectedImage(prev => (prev?.id === fid ? null : prev));
      setSavingProgress(prev => { const n = { ...prev }; delete n[fid]; return n; });
      setSavingErrors(prev => { const n = { ...prev }; delete n[fid]; return n; });
    };
    window.addEventListener('studycloud_upload_cancelled', handleCancelled);

    return () => {
      unsubscribe();
      window.removeEventListener('studycloud_file_uploaded', handleUploadedEvent);
      window.removeEventListener('studycloud_upload_cancelled', handleCancelled);
      Object.values(savingIntervalsRef.current).forEach(int => clearInterval(int as any));
    };
  }, []);

  // Réinitialiser le mode plein écran à la sortie
  useEffect(() => {
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Fonction universelle de fermeture du lecteur (ou réduction si plein écran/agrandi)
  const handleCloseReader = () => {
    setSelectedImage(null);
    setIsViewerMaximized(false);
    resetViewerExpand();
  };

  // Gestion de la touche Échap pour réduire ou fermer le lecteur d'image à paliers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewerExpandLevel > 1) {
          setViewerExpandLevel((viewerExpandLevel - 1) as any);
        } else if (isViewerMaximized || viewerExpandLevel === 1) {
          setIsViewerMaximized(false);
          resetViewerExpand();
        } else if (selectedImage) {
          setSelectedImage(null);
          setIsViewerMaximized(false);
          resetViewerExpand();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerExpandLevel, isViewerMaximized, selectedImage]);

  // Effacer une image dont l'enregistrement a échoué (Bouton Croix X)
  const handleDismissFailedUpload = (imgId: string) => {
    if (savingIntervalsRef.current[imgId]) {
      clearInterval(savingIntervalsRef.current[imgId]);
      delete savingIntervalsRef.current[imgId];
    }
    UploadQueue.removeTask(imgId);
    setSavingProgress(prev => {
      const next = { ...prev };
      delete next[imgId];
      return next;
    });
    setSavingErrors(prev => {
      const next = { ...prev };
      delete next[imgId];
      return next;
    });
    setImagesList(prev => prev.filter(i => i.id !== imgId));
    CloudDataStore.removeFile(imgId);
    deleteFileBlob(imgId).catch(() => { });
    if (selectedImage?.id === imgId) {
      setSelectedImage(null);
      setIsViewerMaximized(false);
    }
    showToast("Image non enregistrée retirée.");
  };

  // Réessayer l'enregistrement d'une image échouée
  const handleRetryUpload = (imgId: string) => {
    setSavingErrors(prev => {
      const next = { ...prev };
      delete next[imgId];
      return next;
    });
    startSavingAnimation([imgId]);
    UploadQueue.retryTask(imgId);
    showToast("Nouvelle tentative d'enregistrement...");
  };

  // Synchronisation continue ultra-légère avec TanStack Query
  useEffect(() => {
    if (serverImages && Array.isArray(serverImages)) {
      setImagesList(prev => {
        const st = CloudDataStore.getState();
        const blockedIds = new Set([
          ...(st.secure || []).map(s => s.id),
          ...(st.trash || []).map(t => t.id),
        ]);
        const blockedNames = new Set([
          ...(st.secure || []).map(s => (s.name || '').trim().toLowerCase()),
          ...(st.trash || []).map(t => (t.name || '').trim().toLowerCase()),
        ].filter(Boolean));
        const cleanServer = serverImages.filter(
          i => !isItemDeleted(i.id) && !isExcludedFromImages(i) && !blockedIds.has(i.id) && !blockedNames.has((i.name || '').trim().toLowerCase())
        );
        const serverIds = new Set(cleanServer.map(i => i.id));
        const pending = prev.filter(
          i => !serverIds.has(i.id) && Boolean(i.isUploading) && !isItemDeleted(i.id) && !isExcludedFromImages(i) && !blockedIds.has(i.id) && !blockedNames.has((i.name || '').trim().toLowerCase())
        );
        const merged = [...pending, ...cleanServer];
        const seenIds = new Set<string>();
        const seenSigs = new Set<string>();
        return merged.filter(i => {
          if (!i || !i.id || isItemDeleted(i.id) || blockedIds.has(i.id) || blockedNames.has((i.name || '').trim().toLowerCase())) return false;
          if (seenIds.has(i.id)) return false;
          const sig = `${(i.name || '').trim().toLowerCase()}_${i.sizeBytes || i.size || 0}`;
          if (seenSigs.has(sig)) return false;
          seenIds.add(i.id);
          seenSigs.add(sig);
          return true;
        });
      });
      setLoading(false);
    }
  }, [serverImages]);

  // Reconnexion automatique : rafraîchit immédiatement les images dès que le réseau revient
  useEffect(() => {
    const handleReconnected = () => {
      invalidateCloudQueries.images().catch(() => {});
      invalidateCloudQueries.overview().catch(() => {});
      CloudDataStore.syncFromCloud(true).then(() => {
        const storedImages = CloudDataStore.getState().images || [];
        if (storedImages.length > 0) {
          const cleanImages = storedImages.filter(i => !isItemDeleted(i.id) && !isExcludedFromImages(i));
          setImagesList(prev => {
            const map = new Map(cleanImages.map(img => [img.id, img]));
            const pending = prev.filter(img => Boolean(img.isUploading) && !map.has(img.id));
            return [...pending, ...cleanImages];
          });
        }
      }).catch(() => {});
    };
    window.addEventListener('studycloud_online_reconnected', handleReconnected);
    return () => window.removeEventListener('studycloud_online_reconnected', handleReconnected);
  }, []);

  // Navigation image dans le lecteur split
  const handleNavigateImage = (direction: 'prev' | 'next') => {
    if (filteredImages.length === 0) return;
    const currentIndex = selectedImage
      ? filteredImages.findIndex(img => img.id === selectedImage.id)
      : 0;
    let newIndex = direction === 'next' ? currentIndex + 1 : currentIndex - 1;
    if (newIndex < 0) newIndex = filteredImages.length - 1;
    if (newIndex >= filteredImages.length) newIndex = 0;
    const nextImage = filteredImages[newIndex];
    if (nextImage) {
      setSelectedImage(nextImage);
    }
  };

  // Import d'images : validation stricte par Magic Numbers (signature binaire infaillible)
  const handleImportImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const MAX_IMPORT_FILES = 10;
    let files = Array.from(e.target.files) as File[];
    if (files.length > MAX_IMPORT_FILES) {
      showToast(`⚠️ Limite de ${MAX_IMPORT_FILES} images max à la fois : seules les ${MAX_IMPORT_FILES} premières sont importées.`);
      files = files.slice(0, MAX_IMPORT_FILES);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';

    // Validation stricte par Magic Numbers & signatures binaires réelles
    const { validFiles, rejectedFiles } = await validateFilesForMenuAsync(files, 'images');

    if (rejectedFiles.length > 0) {
      const first = rejectedFiles[0];
      const isWa = isWhatsAppAudio(first.file.name, first.file.type);
      const detectedLabel = isWa ? 'Audio (WhatsApp / Vocal)' : (CATEGORY_LABELS[first.detectedCategory] || first.detectedCategory);

      // OUVERTURE IMMÉDIATE DU MODAL D'ALERTE ROUGE AU MILIEU DE L'ÉCRAN
      setIncompatibleAlertInfo({
        fileName: first.file.name,
        detectedCategory: detectedLabel,
        menuLabel: 'Images',
        reason: first.reason,
      });

      if (validFiles.length === 0) {
        return; // Blocage total : aucun upload ni apparition
      }
    }

    if (validFiles.length === 0) return;
    files = validFiles;

    const newItems: FileItem[] = [];
    const newFiles: { file: File; id: string }[] = [];
    const now = Date.now();

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const ext = f.name.includes('.') ? f.name.split('.').pop()?.toUpperCase() || 'JPEG' : 'JPEG';
      const fileId = `img-${now}-${i}-${Math.random().toString(36).substring(2, 6)}`;
      const localBlobUrl = URL.createObjectURL(f);

      // Sauvegarde immédiate du blob dans IndexedDB (0ms) pour affichage local instantané
      storeFileBlob(fileId, f).catch(() => { });

      const item: FileItem = {
        id: fileId,
        name: f.name,
        category: 'images',
        source: 'Images',
        size: formatBytes(f.size),
        sizeBytes: f.size,
        date: `Aujourd'hui, ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
        extension: ext,
        url: localBlobUrl,
        previewUrl: localBlobUrl,
        thumbnailUrl: localBlobUrl,
        isImage: true
      };

      newItems.push(item);
      newFiles.push({ file: f, id: fileId });

    }

    if (newItems.length === 0) return;

    // 1. AFFICHAGE IMMÉDIAT DANS LA GRILLE (0 milliseconde !)
    setImagesList(prev => [...newItems, ...prev]);

    // 2. Démarrage immédiat de la ligne de progression qui se remplit
    startSavingAnimation(newItems.map(it => it.id));

    // 3. Ajout optimiste dans CloudDataStore
    newItems.forEach(it => {
      CloudDataStore.addOptimisticFile(it as any);
    });

    if (fileInputRef.current) fileInputRef.current.value = '';
    showToast(`${newItems.length} image(s) ajoutée(s) — Enregistrement en cours...`);

    // 4. Traitement asynchrone en arrière-plan : compression transparente et upload Cloudflare Worker (D1 & R2)
    (async () => {
      const itemsWithFiles = await Promise.all(
        newFiles.map(async ({ file, id }) => {
          let fileToSend: File | Blob = file;
          let origBytes = file.size;
          let origFormatted = formatBytes(file.size);

          try {
            const comp = await compressFile(file, 'images');
            fileToSend = comp.file;
            origBytes = comp.originalSizeBytes;
            origFormatted = comp.originalSizeFormatted;
            if (comp.file !== file) {
              await storeFileBlob(id, comp.file as any).catch(() => { });
            }
          } catch (err) {
            console.warn('[ImagesMenuView] Compression image échouée, utilisation brute:', err);
          }

          const targetItem = newItems.find(it => it.id === id)!;
          const updatedItem = {
            ...targetItem,
            size: origFormatted,
            sizeBytes: origBytes
          };

          return {
            file: fileToSend,
            item: updatedItem,
            originalSizeBytes: origBytes,
            originalSizeFormatted: origFormatted
          };
        })
      );

      // Transmission à UploadQueue pour envoi sur Worker R2 et confirmation D1
      UploadQueue.enqueueExisting(itemsWithFiles, { category: 'images', uploadSource: 'images' });
    })();
  };

  // Favoris
  const handleToggleFavorite = async (img: FileItem) => {
    const nextState = !img.isFavorite;
    setImagesList(prev =>
      prev.map(i => (i.id === img.id ? { ...i, isFavorite: nextState } : i))
    );
    if (selectedImage?.id === img.id) {
      setSelectedImage(prev => (prev ? { ...prev, isFavorite: nextState } : null));
    }
    CloudDataStore.toggleFavorite(img.id, nextState);
    if (nextState) {
      await CloudStorageAPI.addFavorite(img.id, 'images').catch(() => { });
    } else {
      await CloudStorageAPI.removeFavorite(img.id).catch(() => { });
    }
    showToast(nextState ? `"${img.name}" ajoutée aux favoris ⭐` : `"${img.name}" retirée des favoris`);
  };

  // Déplacer vers la corbeille
  const handleDeleteImage = async (img: FileItem, skipConfirm: boolean = false) => {
    if (!skipConfirm && !window.confirm(`Déplacer "${img.name}" dans la corbeille ?`)) return;

    markItemDeleted(img.id);
    CloudDataStore.dismissRecent(img.id);
    const fileWithSource: FileItem = {
      ...img,
      isTrash: true,
      category: 'images',
      sourceCategory: 'images',
      source: 'Images'
    };

    const targetNameLower = (img.name || '').trim().toLowerCase();
    setImagesList(prev => prev.filter(i => i.id !== img.id && (i.name || '').trim().toLowerCase() !== targetNameLower));
    if (selectedImage?.id === img.id) {
      setSelectedImage(null);
    }
    setSelectedItemIds(prev => prev.filter(id => id !== img.id));

    CloudDataStore.moveToTrash(fileWithSource);
    LocalSyncReplication.recordLocalDeletion(img.id, 'images');
    await CloudStorageAPI.deleteImage(img.id, img.name).catch(() => { });
    invalidateCloudQueries.images().catch(() => { });
    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
    showToast(`"${img.name}" déplacée dans la corbeille 🗑️`);
  };

  // Téléchargement
  const handleDownload = async (img: FileItem) => {
    let url = img.previewUrl || img.url;
    if (!url || (!url.startsWith('http') && !url.startsWith('blob:') && !url.startsWith('data:'))) {
      url = await getFileBlobUrl(img.id);
    }
    if (!url) {
      showToast('Fichier introuvable');
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = img.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast(`Téléchargement de "${img.name}"`);
  };

  // Partager (Partage normal WhatsApp, Web Share ou réseaux)
  const handleShare = (img: FileItem) => {
    handleNativeShare(img, showToast);
  };

  // Calcul dynamique de l'espace occupé par les images
  const totalImagesBytes = useMemo(() => {
    return (imagesList || []).reduce((acc, f) => acc + parseSizeToBytes(f?.size, f?.sizeBytes), 0);
  }, [imagesList]);

  const formattedImagesSize = useMemo(() => {
    if (totalImagesBytes > 0) {
      if (totalImagesBytes < 1024) return `${totalImagesBytes} o`;
      if (totalImagesBytes < 1024 * 1024) return `${(totalImagesBytes / 1024).toFixed(1)} Ko`;
      if (totalImagesBytes < 1024 * 1024 * 1024) return `${(totalImagesBytes / (1024 * 1024)).toFixed(1)} Mo`;
      return `${(totalImagesBytes / (1024 * 1024 * 1024)).toFixed(1)} Go`;
    }
    return '0 Mo';
  }, [totalImagesBytes]);

  // Filtrage et tri (selon l'option sélectionnée)
  const filteredImages = useMemo(() => {
    const st = CloudDataStore.getState();
    const blockedIds = new Set([
      ...(st.secure || []).map(s => s.id),
      ...(st.trash || []).map(t => t.id),
    ]);
    const blockedNames = new Set([
      ...(st.secure || []).map(s => (s.name || '').trim().toLowerCase()),
      ...(st.trash || []).map(t => (t.name || '').trim().toLowerCase()),
    ].filter(Boolean));
    let list = imagesList.filter(i => !isItemDeleted(i.id) && !blockedIds.has(i.id) && !blockedNames.has((i.name || '').trim().toLowerCase()));
    const seenIds = new Set<string>();
    const seenSigs = new Set<string>();
    list = list.filter(item => {
      if (!item || !item.id || isItemDeleted(item.id) || blockedIds.has(item.id) || blockedNames.has((item.name || '').trim().toLowerCase())) return false;
      if (seenIds.has(item.id)) return false;
      const sig = `${(item.name || '').trim().toLowerCase()}_${item.sizeBytes || item.size || 0}`;
      if (seenSigs.has(sig)) return false;
      seenIds.add(item.id);
      seenSigs.add(sig);
      return true;
    });
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(i => i.name.toLowerCase().includes(q));
    }
    return applyFileSorting(list, sortOption);
  }, [imagesList, searchQuery, sortOption]);

  // Réinitialisation du défilement infini lors d'une nouvelle recherche ou tri
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [searchQuery, sortOption]);

  // Détection du défilement infini pour charger le lot suivant (12 images par lot)
  useEffect(() => {
    if (visibleCount >= filteredImages.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !isLoadingMore) {
          setIsLoadingMore(true);
          setTimeout(() => {
            setVisibleCount(prev => Math.min(prev + BATCH_SIZE, filteredImages.length));
            setIsLoadingMore(false);
          }, 200);
        }
      },
      { rootMargin: '300px' }
    );

    const el = loadMoreSentinelRef.current;
    if (el) observer.observe(el);

    return () => observer.disconnect();
  }, [visibleCount, filteredImages.length, isLoadingMore]);

  // Images affichées au fur et à mesure du défilement infini (12 par lot)
  const displayedImages = useMemo(() => {
    return filteredImages.slice(0, visibleCount);
  }, [filteredImages, visibleCount]);

  const isAllChecked = filteredImages.length > 0 && filteredImages.every(i => selectedItemIds.includes(i.id));

  // Traitement universel des 13 actions du menu 3 traits (Image 2)
  const handleMenuAction = async (action: string, img: FileItem) => {
    setActiveMenuImageId(null);

    switch (action) {
      case 'check': {
        const isChecked = selectedItemIds.includes(img.id);
        const newSelected = isChecked
          ? selectedItemIds.filter(id => id !== img.id)
          : [...selectedItemIds, img.id];
        setSelectedItemIds(newSelected);
        setIsSelectionMode(newSelected.length > 0);
        showToast(isChecked ? `"${img.name}" décochée` : `"${img.name}" cochée`);
        break;
      }

      case 'check_all': {
        if (isAllChecked) {
          setSelectedItemIds([]);
          setIsSelectionMode(false);
          showToast('Toutes les images décochées');
        } else {
          const allIds = filteredImages.map(i => i.id);
          setSelectedItemIds(allIds);
          setIsSelectionMode(true);
          showToast(`${allIds.length} image(s) cochée(s)`);
        }
        break;
      }

      case 'download': {
        await handleDownload(img);
        break;
      }

      case 'delete': {
        await handleDeleteImage(img);
        break;
      }

      case 'share': {
        handleShare(img);
        break;
      }

      case 'create_link': {
        if (onOpenCreateShareLink) {
          onOpenCreateShareLink([{
            id: img.id,
            name: img.name,
            size: img.sizeBytes || 0,
            type: img.extension || 'image',
            url: img.previewUrl || img.url,
            isImage: true,
            category: 'images',
            extension: img.extension,
            r2Key: (img as any).r2Key || (img as any).r2_key,
            file: (img as any).file,
          }]);
        } else {
          try {
            const shareUrl = `${window.location.origin}/?fileId=${encodeURIComponent(img.id)}&category=images`;
            await navigator.clipboard.writeText(shareUrl);
            showToast('Lien public copié dans le presse-papiers ! 🔗');
          } catch {
            showToast('Lien généré pour cette image');
          }
        }
        break;
      }

      case 'lock_file': {
        const securedFile: FileItem = {
          ...img,
          isSecure: true,
          originalSource: img.source || 'Images',
          source: 'Dossier Sécurisé'
        };
        const targetNameLower = (img.name || '').trim().toLowerCase();
        setImagesList(prev => prev.filter(i => i.id !== img.id && (i.name || '').trim().toLowerCase() !== targetNameLower));
        if (selectedImage?.id === img.id) {
          setSelectedImage(null);
        }
        CloudDataStore.moveToSecure(securedFile as any);
        showToast(`"${img.name}" verrouillée dans le dossier sécurisé !`);
        await CloudStorageAPI.moveToSecureFolder(img, 'images').catch(console.error);
        invalidateCloudQueries.images().catch(() => { });
        invalidateCloudQueries.secure().catch(() => { });
        break;
      }

      case 'move': {
        const items = isSelectionMode && selectedItemIds.includes(img.id) && selectedItemIds.length > 1
          ? filteredImages.filter(f => selectedItemIds.includes(f.id))
          : [img];
        setItemsToTransfer(items);
        setTransferSelectedFolderIds([]);
        setTransferNavFolderId(null);
        setTransferSearchQuery('');
        setIsTransferPromptOpen(true);
        break;
      }

      case 'duplicate': {
        if (duplicatingIdsRef.current.has(img.id)) {
          return;
        }
        duplicatingIdsRef.current.add(img.id);
        setTimeout(() => {
          duplicatingIdsRef.current.delete(img.id);
        }, 1200);

        const existingNames = imagesList.map(i => i.name);
        const newName = computeDuplicateName(img.name, existingNames);
        const newImgId = `img-dup-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
        const newImg: FileItem = {
          ...img,
          id: newImgId,
          name: newName,
          date: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
          isPinned: false
        };
        unmarkItemDeleted(newImgId);
        setImagesList(prev => [newImg, ...prev.filter(i => i.id !== newImgId)]);
        CloudDataStore.addOptimisticFile(newImg);
        LocalSyncReplication.recordLocalUpsert(newImg.id, 'images', newImg);

        // Cloner le blob IndexedDB de manière indépendante pour éviter toute suppression partagée
        getFileBlob(img.id).then(blob => {
          if (blob) storeFileBlob(newImgId, blob).catch(() => { });
        }).catch(() => { });

        CloudStorageAPI.duplicateItem(img.id, 'images', undefined, newName, newImgId).then((serverData) => {
          if (serverData && serverData.id && serverData.id !== newImgId) {
            const realId = serverData.id;
            unmarkItemDeleted(realId);
            CloudDataStore.reconcileFileId(newImgId, realId);
            setImagesList(prev => prev.map(i => i.id === newImgId ? { ...i, id: realId } : i));
            getFileBlob(newImgId).then(b => {
              if (b) {
                storeFileBlob(realId, b).catch(() => { });
                deleteFileBlob(newImgId).catch(() => { });
              }
            }).catch(() => { });
            LocalSyncReplication.recordLocalUpsert(realId, 'images', { ...newImg, id: realId });
          }
          invalidateCloudQueries.images().catch(() => { });
          invalidateCloudQueries.overview().catch(() => { });
        }).catch(console.error);
        showToast(`Image dupliquée : "${newName}" !`);
        break;
      }

      case 'favorite': {
        await handleToggleFavorite(img);
        break;
      }

      case 'pin': {
        const currentlyPinned = isItemPinned(img);
        const nextPinned = !currentlyPinned;

        // 1. Sauvegarde synchrone dans localStorage
        try {
          const rawLocal = localStorage.getItem('studycloud_pinned_ids');
          let pinnedIds: string[] = [];
          if (rawLocal) pinnedIds = JSON.parse(rawLocal);
          if (!Array.isArray(pinnedIds)) pinnedIds = [];
          if (nextPinned) {
            if (!pinnedIds.includes(img.id)) pinnedIds.push(img.id);
          } else {
            pinnedIds = pinnedIds.filter(id => id !== img.id);
          }
          localStorage.setItem('studycloud_pinned_ids', JSON.stringify(pinnedIds));
        } catch { }

        // 2. Mise à jour de l'état local
        setImagesList(prev => {
          const updated = prev.map(i => (i.id === img.id ? { ...i, isPinned: nextPinned } : i));
          return updated;
        });

        // 3. Mise à jour du store et de l'API
        CloudDataStore.togglePin(img.id, nextPinned);
        CloudDataStore.updateFile(img.id, { isPinned: nextPinned });

        if (nextPinned) {
          CloudStorageAPI.addPinned(img.id, 'images').catch(console.error);
          showToast(`"${img.name}" épinglée en tête !`);
        } else {
          CloudStorageAPI.removePinned(img.id).catch(console.error);
          showToast(`"${img.name}" désépinglée`);
        }
        break;
      }

      case 'rename': {
        const newName = window.prompt("Modifier le nom de l'image :", img.name);
        if (newName && newName.trim() && newName.trim() !== img.name) {
          // Préservation systématique de l'extension technique (.jpg, .png, etc.)
          const finalName = ensureFileExtension(newName.trim(), img);
          if (finalName === img.name) break;

          setImagesList(prev =>
            prev.map(i => (i.id === img.id ? { ...i, name: finalName } : i))
          );
          if (selectedImage?.id === img.id) {
            setSelectedImage(prev => (prev ? { ...prev, name: finalName } : null));
          }
          CloudDataStore.updateFile(img.id, { name: finalName });
          CloudStorageAPI.renameItem(img.id, finalName, 'images').catch(console.error);
          invalidateCloudQueries.images().catch(() => { });
          invalidateCloudQueries.overview().catch(() => { });
          showToast(`Image renommée en "${finalName}" !`);
        }
        break;
      }

      case 'set_as_profile_and_wallpaper': {
        const imageSource = img.previewUrl || img.url || '';
        showToast("Application du fond d'écran et photo de profil...");
        applyDashboardWallpaper(imageSource, img.name, img.id)
          .then(() => {
            showToast("Fond d'écran et photo de profil mis à jour !");
          })
          .catch((err) => {
            console.error('[ImagesMenuView] applyDashboardWallpaper error:', err);
            showToast("Erreur lors de la définition du fond d'écran.");
          });
        break;
      }

      default:
        break;
    }
  };

  // Exécution du transfert (Déplacer ou Copier) vers les dossiers sélectionnés du Classeur
  const handleExecuteTransfer = async () => {
    if (transferSelectedFolderIds.length === 0 || itemsToTransfer.length === 0 || isTransferring) return;
    setIsTransferring(true);

    try {
      await CloudStorageAPI.moveOrCopyItems(itemsToTransfer, transferSelectedFolderIds, transferMode);

      if (transferMode === 'move') {
        const idsToRemove = new Set(itemsToTransfer.map(i => i.id));
        setImagesList(prev => prev.filter(i => !idsToRemove.has(i.id)));
        CloudDataStore.setImages(imagesList.filter(i => !idsToRemove.has(i.id)) as any);

        setSelectedItemIds(prev => prev.filter(id => !idsToRemove.has(id)));
        if (selectedItemIds.length <= itemsToTransfer.length) {
          setIsSelectionMode(false);
        }
        if (selectedImage && idsToRemove.has(selectedImage.id)) {
          setSelectedImage(null);
        }
      }

      const successMsg = transferMode === 'move'
        ? `${itemsToTransfer.length} image(s) déplacée(s) avec succès !`
        : `${itemsToTransfer.length} image(s) copiée(s) avec succès !`;
      showToast(successMsg);

      setIsTransferModalOpen(false);
      setTransferSelectedFolderIds([]);
      setTransferNavFolderId(null);
      setTransferSearchQuery('');
      setItemsToTransfer([]);
    } catch (err: any) {
      console.error('Erreur lors du transfert:', err);
      showToast('Erreur lors du traitement du transfert');
    } finally {
      setIsTransferring(false);
    }
  };

  // =========================================================================
  // MODAL PROMPT DU CHOIX ENTRE "DÉPLACER" ET "CRÉER UNE COPIE"
  // =========================================================================
  const renderTransferPromptModal = () => {
    if (!isTransferPromptOpen) return null;

    const count = itemsToTransfer.length;
    const titleText = count === 1
      ? `Que souhaitez-vous faire avec "${itemsToTransfer[0]?.name}" ?`
      : `Que souhaitez-vous faire avec ces ${count} images ?`;

    const content = (
      <div
        className="fixed inset-0 z-[2700] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150 pointer-events-auto select-none"
        onClick={() => setIsTransferPromptOpen(false)}
      >
        <div
          className="relative w-full max-w-[420px] bg-[#0A0F1D] border-2 border-amber-500/40 rounded-3xl p-5 sm:p-6 shadow-[0_25px_60px_rgba(0,0,0,0.95),0_0_0_1px_rgba(255,255,255,0.1)] text-white animate-in zoom-in-95 duration-150 flex flex-col gap-4"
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
                    Retirée d'ici
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                  Transfère {count > 1 ? 'ces images' : 'cette image'} vers le(s) dossier(s) choisi(s) et la retire d'ici.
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
                  Garde l'original intact dans le menu Images et ajoute une copie dans le(s) dossier(s) choisi(s).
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

  // =========================================================================
  // MODAL DE SÉLECTION DU DOSSIER RÉCEPTEUR
  // =========================================================================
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
                {itemsToTransfer.length} image{itemsToTransfer.length > 1 ? 's' : ''} à {transferMode === 'move' ? 'déplacer' : 'copier'}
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

  // =========================================================================
  // RENDU DU MENU 3 TRAITS DÉDIÉ ET INDÉPENDANT POUR CHAQUE IMAGE (IMAGE 2)
  // =========================================================================
  const renderImageOptionsMenu = (img: FileItem, triggerEl?: HTMLElement | null) => {
    const isChecked = selectedItemIds.includes(img.id);

    // Positionnement intelligent : évite tout chevauchement sidebar/viewport
    const el = triggerEl || (typeof document !== 'undefined' ? document.getElementById(`img-menu-trigger-${img.id}`) : null);
    const rect = el?.getBoundingClientRect();
    const smartStyle = computeSmartMenuStyle(rect, 440);

    return createPortal(
      <div
        className="studycloud-file-menu-panel bg-[#0B101D] border-2 border-slate-600/90 shadow-[0_25px_60px_rgba(0,0,0,0.98),0_0_25px_rgba(16,185,129,0.25)] text-slate-200 rounded-xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
        style={smartStyle.style}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête de menu dédié avec nom du fichier et bouton fermeture (Image 2) */}
        <div className="px-3 py-2 bg-slate-900 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-black text-white truncate" title={img.name}>
              {img.name}
            </p>
            <p className="text-[9px] font-semibold text-slate-400">
              {img.size || 'Image'} • <span className="uppercase text-amber-400">{img.extension || 'JPEG'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveMenuImageId(null);
            }}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            title="Fermer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Liste déroulante des 13 options avec défilement fluide garanti (Image 2) */}
        <div className="max-h-[min(420px,calc(100vh-140px))] overflow-y-auto no-scrollbar py-1 divide-y divide-white/5">
          {/* Section 1 : Sélection (Cocher, Tout cocher, Télécharger) */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => handleMenuAction('check', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              <span>{isChecked ? 'Décocher' : 'Cocher'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('check_all', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              <span>{isAllChecked ? 'Tout décocher' : 'Tout cocher'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('download', img)}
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
              onClick={() => handleMenuAction('delete', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Supprimer le fichier</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('share', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0 text-blue-400" />
              <span>Partager</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('create_link', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Link className="w-3.5 h-3.5 shrink-0 text-sky-400" />
              <span>Créer un lien</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('lock_file', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-300 hover:bg-amber-400/15 transition-colors cursor-pointer text-left"
              title="Verrouiller ce fichier dans le dossier sécurisé"
            >
              <Lock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span>Verrouiller</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('move', img)}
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
              onClick={() => handleMenuAction('duplicate', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Copy className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>Dupliquer</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('favorite', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Star className={`w-3.5 h-3.5 shrink-0 ${img.isFavorite ? 'fill-yellow-400 text-yellow-400' : 'text-yellow-400'}`} />
              <span>{img.isFavorite ? 'Retirer des favoris' : 'Ajouter au favoris'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('pin', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Pin className="w-3.5 h-3.5 shrink-0 text-purple-400" />
              <span>{isItemPinned(img) ? 'Désépingler' : 'Épinglez'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMenuAction('rename', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span>Modifier le nom</span>
            </button>

            {/* Définir comme photo de profil (Image 2) */}
            <button
              type="button"
              onClick={() => handleMenuAction('set_as_profile_and_wallpaper', img)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer text-left border-t border-white/10 mt-1 pt-1.5"
              title="Définir comme photo de profil et fond d'écran du tableau de bord"
            >
              <UserCheck className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>Définir comme photo de profil</span>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  // =========================================================================
  // RENDU D'UNE CARTE IMAGE (IMAGE 1 & 2 AVEC SUIVI ENREGISTREMENT ET ERREUR ROUGE)
  // =========================================================================
  const renderImageCard = (img: FileItem, index: number) => {
    const isSelected = Boolean(
      selectedImage && (
        (selectedImage.id && img.id && selectedImage.id === img.id) ||
        (selectedImage.name && img.name && selectedImage.name === img.name) ||
        (selectedImage.url && img.url && selectedImage.url === img.url)
      )
    );
    const isMenuOpen = activeMenuImageId === img.id;
    const isChecked = selectedItemIds.includes(img.id);

    // Suivi d'enregistrement temps réel lié au Worker R2/D1 (comme Mes Fichiers et Vidéos)
    const isSaving = savingProgress[img.id] !== undefined;
    const progressVal = savingProgress[img.id] || 0;
    const saveError = savingErrors[img.id];
    const hasFailed = Boolean(saveError);

    return (
      <div
        key={img.id}
        onClick={() => {
          if (hasFailed) {
            showToast("Enregistrement échoué. Utilisez la croix pour effacer ou le bouton Réessayer.");
            return;
          }
          if (isSaving) {
            showToast("Enregistrement de l'image en cours... Veuillez patienter.");
            return;
          }
          if (isSelectionMode) {
            setActiveMenuImageId(null);
            const next = isChecked
              ? selectedItemIds.filter(id => id !== img.id)
              : [...selectedItemIds, img.id];
            setSelectedItemIds(next);
            if (next.length === 0) setIsSelectionMode(false);
          } else if (isSelected) {
            handleCloseReader();
          } else {
            setSelectedImage(img);
          }
        }}
        className={`group relative aspect-[4/5] rounded-xl sm:rounded-2xl bg-[#0A0E18] border transition-all duration-200 select-none ${hasFailed
            ? 'opacity-60 border-rose-500 ring-4 ring-rose-500/50 shadow-2xl bg-rose-950/40 cursor-not-allowed'
            : (isSaving || img.isUploading)
              ? 'opacity-50 pointer-events-none border-emerald-500/40 cursor-not-allowed'
              : isChecked
                ? 'border-amber-400 ring-4 ring-amber-400/50 shadow-2xl scale-[1.02] cursor-pointer'
                : isSelected
                  ? 'border-emerald-500 ring-4 ring-emerald-500/50 shadow-2xl scale-[1.02] cursor-pointer'
                  : 'border-white/10 hover:border-emerald-400/50 shadow-md cursor-pointer'
          } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
      >
        {/* 1. LIGNE DU HAUT QUI SE REMPLIT EN TEMPS RÉEL (OU DEVIENT ROUGE EN CAS D'ÉCHEC) */}
        {isSaving && !hasFailed && (
          <div className="absolute top-0 inset-x-0 h-1.5 bg-black/60 z-35 overflow-hidden pointer-events-none rounded-t-xl sm:rounded-t-2xl">
            <div
              className="h-full bg-emerald-400 transition-all duration-300 ease-out shadow-[0_0_10px_#34d399]"
              style={{ width: `${progressVal}%` }}
            />
          </div>
        )}
        {hasFailed && (
          <div className="absolute top-0 inset-x-0 h-1.5 bg-rose-500 z-35 overflow-hidden pointer-events-none rounded-t-xl sm:rounded-t-2xl shadow-[0_0_10px_#f43f5e]" />
        )}

        {/* 2. OVERLAY D'ENREGISTREMENT EN TEMPS RÉEL */}
        {isSaving && !hasFailed && (
          <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-[2px] flex flex-col items-center justify-center p-2 sm:p-3 text-white pointer-events-none rounded-xl sm:rounded-2xl animate-in fade-in duration-200">
            <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-full border-2 border-white/20 border-t-emerald-400 animate-spin mb-1 sm:mb-2" />
            <span className="text-[10px] sm:text-xs font-black text-emerald-300 tracking-wider">
              {progressVal}%
            </span>
            <span className="text-[8px] sm:text-[10px] font-bold text-white/90 text-center leading-tight mt-0.5 sm:mt-1">
              Enregistrement Cloud...
            </span>
            <span className="text-[7px] sm:text-[8px] text-emerald-400/80 mt-0.5 font-mono">
              Worker R2 en direct
            </span>
          </div>
        )}

        {/* 3. OVERLAY D'ÉCHEC : DEVIENT ROUGE, SIGNALE QUE C'EST PAS ENREGISTRÉ, AVEC BOUTON CROIX (X) POUR EFFACER */}
        {hasFailed && (
          <div className="absolute inset-0 z-30 bg-rose-950/92 backdrop-blur-[3px] border border-rose-500/50 flex flex-col items-center justify-between p-1.5 sm:p-3 text-white rounded-xl sm:rounded-2xl animate-in fade-in duration-200">
            {/* Haut de la carte d'échec : Badge et Bouton Croix (X) pour effacer */}
            <div className="w-full flex justify-between items-center">
              <span className="text-[8px] sm:text-[9px] font-black uppercase tracking-wider text-rose-300 bg-rose-900/70 px-1.5 sm:px-2 py-0.5 rounded-full border border-rose-500/40">
                Non enregistré
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDismissFailedUpload(img.id);
                }}
                className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-90 cursor-pointer"
                title="Effacer l'image non enregistrée (Croix)"
              >
                <X className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.5]" />
              </button>
            </div>

            {/* Centre : Message d'avertissement */}
            <div className="flex flex-col items-center text-center my-auto px-1">
              <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 mb-1 sm:mb-1.5 shadow-md">
                <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <p className="text-[9px] sm:text-[11px] font-black text-rose-200 leading-tight">
                Échec d'enregistrement
              </p>
              <p className="text-[8px] sm:text-[9px] text-rose-300/85 line-clamp-2 mt-0.5 sm:mt-1 leading-snug">
                {saveError || "Fichier non enregistré sur le Cloud"}
              </p>
            </div>

            {/* Bas : Boutons Réessayer et Effacer */}
            <div className="w-full flex items-center gap-1 sm:gap-1.5 pt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRetryUpload(img.id);
                }}
                className="flex-1 py-1 px-1.5 sm:px-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[8.5px] sm:text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all"
                title="Réessayer l'enregistrement"
              >
                <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-emerald-400" />
                <span>Réessayer</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDismissFailedUpload(img.id);
                }}
                className="py-1 px-1.5 sm:px-2 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white text-[8.5px] sm:text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all"
                title="Effacer"
              >
                <Trash2 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                <span>Effacer</span>
              </button>
            </div>
          </div>
        )}

        {/* Conteneur média interne : arrondit l'image sans couper le menu déroulant (Image 1) */}
        <div className="absolute inset-0 rounded-xl sm:rounded-2xl overflow-hidden pointer-events-none">
          <ImageCardPreview img={img} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/20 group-hover:bg-black/5 transition-colors" />

          {/* Titre en bas avec fond gradient sombre (Image 1) */}
          <div className="absolute inset-x-0 bottom-0 p-1 sm:p-2 bg-gradient-to-t from-black/95 via-black/50 to-transparent">
            <p className="text-[8.5px] sm:text-[11px] font-bold text-white truncate drop-shadow-sm">
              {img.name}
            </p>
          </div>
        </div>

        {/* Haut gauche : Bouton 3 traits & Checkbox & Badges (Image 1 & 2) */}
        <div className="absolute top-1 sm:top-2 left-1 sm:left-2 z-20 flex items-center gap-1 sm:gap-1.5">
          <div className="relative studycloud-menu-trigger">
            <button
              type="button"
              id={`img-menu-trigger-${img.id}`}
              disabled={isSelectionMode || selectedItemIds.length > 0}
              onClick={(e) => {
                e.stopPropagation();
                if (isSelectionMode || selectedItemIds.length > 0) return;
                setActiveMenuImageId(isMenuOpen ? null : img.id);
              }}
              className={`p-0.5 sm:p-1.2 rounded-md sm:rounded-lg bg-black/75 text-white border border-white/30 transition-all flex items-center justify-center shadow-lg backdrop-blur-sm ${isSelectionMode || selectedItemIds.length > 0
                  ? 'opacity-20 cursor-not-allowed pointer-events-none'
                  : 'hover:bg-black cursor-pointer active:scale-90'
                }`}
              title={isSelectionMode || selectedItemIds.length > 0 ? "Menu désactivé en mode sélection" : "Options de l'image (3 traits)"}
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>

            {isMenuOpen && !isSelectionMode && selectedItemIds.length === 0 && renderImageOptionsMenu(img, document.getElementById(`img-menu-trigger-${img.id}`))}
          </div>

          {isSelectionMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuImageId(null);
                const next = isChecked
                  ? selectedItemIds.filter(id => id !== img.id)
                  : [...selectedItemIds, img.id];
                setSelectedItemIds(next);
                if (next.length === 0) setIsSelectionMode(false);
              }}
              className="p-0.5 sm:p-1 rounded-md bg-black/60 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
              title={isChecked ? 'Décocher' : 'Cocher'}
            >
              {isChecked ? (
                <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-amber-400 text-stone-950" />
              ) : (
                <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
              )}
            </button>
          )}

          {/* Badges Épinglé et Favori */}
          {(img.isPinned || isItemPinned(img)) && (
            <span className="p-0.5 sm:p-1 rounded-md bg-black/75 text-purple-400 border border-purple-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Épinglée">
              <Pin className="w-2.5 h-2.5 sm:w-3 sm:h-3 rotate-45" />
            </span>
          )}
          {img.isFavorite && (
            <span className="p-0.5 sm:p-1 rounded-md bg-black/75 text-amber-400 border border-amber-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Favori">
              <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-amber-400 text-amber-400" />
            </span>
          )}
        </div>

        {/* Haut droit : Badge de taille (Image 1) */}
        <div className="absolute top-1 sm:top-2 right-1 sm:right-2 z-10">
          <span className="text-[8px] sm:text-xs font-black text-white bg-black/60 px-1 sm:px-1.5 py-0.5 rounded border border-white/20 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] tracking-tight">
            {img.size || 'HD'}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // RENDU DU LECTEUR IMAGE DÉDIÉ (IMAGE 5)
  // =========================================================================
  const renderImageViewer = (file: FileItem) => {
    return (
      <div className={`w-full h-full flex flex-col bg-[#04060A] text-white overflow-hidden select-none max-md:pb-16 ${
        viewerExpandLevel >= 2
          ? 'fixed inset-0 z-50 w-screen h-screen'
          : ''
        }`}>
        {/* Barre supérieure du lecteur image (Image 5) */}
        <div className="sticky top-0 z-20 w-full bg-[#04060A]/95 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shadow-md shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => handleNavigateImage('prev')}
              className="w-8 h-8 rounded-full bg-black/60 hover:bg-slate-800 text-white flex items-center justify-center border border-white/10 transition-colors cursor-pointer shrink-0"
              title="Image précédente"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigateImage('next')}
              className="w-8 h-8 rounded-full bg-black/60 hover:bg-slate-800 text-white flex items-center justify-center border border-white/10 transition-colors cursor-pointer shrink-0"
              title="Image suivante"
            >
              <ChevronRight className="w-4 h-4 stroke-[2.2]" />
            </button>

            <div className="min-w-0 ml-1">
              <p className="text-xs sm:text-sm font-bold text-white truncate max-w-[200px] sm:max-w-xs" title={file.name}>
                {file.name}
              </p>
              <p className="text-[10px] text-emerald-400 font-semibold truncate">
                {file.size || 'Image'} • {file.extension || 'IMG'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Bouton 3 traits remplaçant les 3 boutons pour désencombrer l'en-tête */}
            <ViewerHeaderActionsMenu
              onToggleFavorite={() => handleToggleFavorite(file)}
              isFavorite={file.isFavorite}
              onShare={() => handleShare(file)}
              onDownload={() => handleDownload(file)}
              onOpenStudySpace={onOpenStudySpace ? () => onOpenStudySpace(file, 'Images', imagesList) : undefined}
            />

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
              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-all cursor-pointer shadow-sm active:scale-95 ${
                (typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1))
                  ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 ring-2 ring-blue-400/40'
                  : 'bg-black/60 hover:bg-blue-600/80 text-white border-white/10'
              }`}
              title={(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? 'Réduire la vue' : (typeof window !== 'undefined' && window.innerWidth < 768 ? "Agrandir en plein écran" : "Agrandir l'image")}
            >
              {(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? <Minimize2 className="w-3.5 h-3.5 stroke-[2.2]" /> : <Maximize2 className="w-3.5 h-3.5 stroke-[2.2]" />}
            </button>
            <button
              type="button"
              onClick={handleCloseReader}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-rose-600/80 hover:bg-rose-600 text-white flex items-center justify-center border border-rose-400/40 transition-colors cursor-pointer shadow-sm active:scale-95"
              title="Fermer le lecteur d'image"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Corps du lecteur d'image (Image 5) */}
        <div className="flex-1 w-full h-full flex flex-col items-center justify-center relative overflow-hidden p-1 sm:p-2">
          <ModernImageViewer
            src={file.previewUrl || (file as any).url}
            alt={file.name}
            fileName={file.name}
            fileId={file.id}
            r2Key={(file as any).r2Key}
            fileSize={file.size}
            className="w-full h-full max-h-[calc(100vh-180px)] rounded-2xl"
          />
        </div>
      </div>
    );
  };

  return (
    <div className="w-full h-full flex flex-col bg-stone-50 dark:bg-[#070B14] overflow-hidden select-none">
      {/* Toast */}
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
        onChange={handleImportImages}
        accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.svg,.bmp,.ico"
        multiple
        className="hidden"
      />

      {/* Modals de transfert */}
      {renderTransferPromptModal()}
      {renderTransferFolderModal()}

      {/* EN-TÊTE FIXE DU MENU IMAGES (IMAGE 1) */}
      <header className={`sticky top-0 z-30 w-full bg-white backdrop-blur-md px-2 sm:px-6 md:px-10 lg:px-12 py-2 sm:py-2.5 border-b border-stone-200 shadow-sm ${(isViewerMaximized && selectedImage) ? 'hidden' : (selectedImage ? 'hidden md:block' : '')}`}>
        <div className="w-full flex items-center justify-between gap-1.5 sm:gap-4">
          {/* GAUCHE : Retour et Titre */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isViewerMaximized) {
                  setIsViewerMaximized(false);
                } else if (selectedImage) {
                  setSelectedImage(null);
                  setIsViewerMaximized(false);
                } else {
                  onBack();
                }
              }}
              className="flex items-center gap-1.5 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-full bg-[#04060A] hover:bg-[#121826] text-white border border-white/10 transition-all cursor-pointer active:scale-95 shadow-sm font-bold text-xs"
              title={isViewerMaximized ? "Réduire la vue" : selectedImage ? "Fermer l'image" : "Retour"}
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
              <span className="hidden xs:inline">{isViewerMaximized ? "Réduire" : "Retour"}</span>
            </button>

            <div className="hidden sm:block">
              <h1 className="text-xs sm:text-sm md:text-base font-black text-stone-900 leading-tight">
                Images
              </h1>
              <p className="text-[10px] sm:text-[11px] font-semibold text-stone-500 leading-tight">
                {imagesList.length} image{imagesList.length > 1 ? 's' : ''} • {formattedImagesSize}
              </p>
            </div>
          </div>

          {/* MILIEU : Barre de Recherche */}
          <div className="flex-1 min-w-0 max-w-xs sm:max-w-sm md:max-w-md mx-auto relative flex items-center px-0.5 sm:px-2">
            <div className="w-full flex items-center bg-[#04060A] hover:bg-[#0A0E18] focus-within:bg-[#0A0E18] focus-within:ring-2 focus-within:ring-emerald-500/50 border border-white/10 rounded-full px-2.5 sm:px-4 py-1 sm:py-1.5 transition-all shadow-inner gap-1.5 sm:gap-2">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400/80 shrink-0 stroke-[2.2]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher dans Images..."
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
                onClick={() => onOpenStudySpace(selectedImage || undefined, 'Images', imagesList)}
                className="hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#04060A] hover:bg-[#101827] text-emerald-400 border border-emerald-500/30 transition-all font-bold text-xs cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Menu de création</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-4 py-1 sm:py-2 rounded-full bg-[#04060A] hover:bg-[#0A0E18] text-emerald-400 border border-emerald-500/40 hover:border-emerald-400 transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm text-[11px] sm:text-sm font-black"
              title="Importer une image"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 stroke-[2.5]" />
              <span className="sm:hidden">Importer</span>
              <span className="hidden sm:inline">+ Importer</span>
            </button>

            {/* Bouton Plein écran (entouré en rouge) + Bouton 3 traits derrière lui */}
            <HeaderMenuControls
              isFullscreen={isFullscreen}
              onToggleFullscreen={onToggleFullscreen}
              sortOption={sortOption}
              onSortChange={setSortOption}
              isImageMenu={true}
              onRestoreWallpaper={() => showToast("Fond d'écran et photo de profil d'origine restaurés !")}
            />
          </div>
        </div>
      </header>

      {/* DISPOSITION SPLIT (IMAGE 5) */}
      <div className={`flex-1 flex flex-col md:flex-row w-full overflow-hidden relative ${selectedImage ? 'h-full flex-1 min-h-0 max-md:bg-[#04060A] overscroll-none' : 'min-h-[calc(100vh-120px)]'}`}>
        {/* PANNEAU DE GAUCHE : LISTE DES IMAGES (IMAGE 1) */}
        <div className={`overflow-y-auto px-3 sm:px-5 py-3 sm:py-4 pb-64 sm:pb-80 ${((isViewerMaximized || viewerExpandLevel >= 1) && selectedImage)
            ? 'hidden'
            : selectedImage
              ? 'hidden md:block md:w-5/12 lg:w-5/12 xl:w-5/12 border-0 md:border-r border-stone-300/80 dark:border-slate-800/80'
              : 'w-full px-3 sm:px-6 md:px-10 lg:px-12'
          }`}>
          <div className="space-y-3 sm:space-y-4">
            {/* SOUS-TITRE : NOMBRE D'IMAGES DISPONIBLES */}
            <div className="flex items-center justify-between border-b border-stone-200/60 dark:border-white/5 pb-2 mb-1">
              <div className="flex items-center gap-2">
                <span className="text-[11px] sm:text-xs font-bold text-stone-500 dark:text-slate-400">
                  {filteredImages.length} image{filteredImages.length > 1 ? 's' : ''} disponible{filteredImages.length > 1 ? 's' : ''}
                </span>
                {filteredImages.length > BATCH_SIZE && (
                  <span className="text-[10px] text-emerald-400 font-semibold">
                    ({displayedImages.length} affichée{displayedImages.length > 1 ? 's' : ''})
                  </span>
                )}
              </div>

              {isSelectionMode && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItemIds([]);
                    setIsSelectionMode(false);
                  }}
                  className="text-xs text-emerald-400 hover:text-emerald-300 font-bold cursor-pointer"
                >
                  Quitter la sélection
                </button>
              )}
            </div>

            {loading ? (
              <SkeletonCardGrid count={8} aspect="card" />
            ) : filteredImages.length === 0 ? (
              <div className="py-20 text-center text-stone-500 dark:text-slate-400">
                {sortOption === 'pinned' ? (
                  <Pin className="w-12 h-12 mx-auto mb-3 opacity-40 stroke-[1.5] text-amber-400" />
                ) : sortOption === 'duplicates' ? (
                  <Copy className="w-12 h-12 mx-auto mb-3 opacity-40 stroke-[1.5] text-rose-400" />
                ) : (
                  <ImageIcon className="w-12 h-12 mx-auto mb-3 opacity-30 stroke-[1.5] text-emerald-400" />
                )}
                <p className={`text-sm font-semibold ${sortOption === 'pinned' ? 'text-amber-400' : sortOption === 'duplicates' ? 'text-rose-400' : ''}`}>
                  {sortOption === 'pinned'
                    ? 'Aucune image épinglée'
                    : sortOption === 'duplicates'
                      ? 'Aucun résultat pour les doublons'
                      : 'Aucune image disponible'}
                </p>
                <p className="text-xs opacity-70 mt-1 max-w-sm mx-auto">
                  {sortOption === 'pinned'
                    ? 'Vous n\'avez pas encore d\'images épinglées. Utilisez l\'option "Épinglez" dans le menu à 3 traits pour en épingler.'
                    : sortOption === 'duplicates'
                      ? 'Toutes vos images sont uniques dans la base de données. Aucun doublon détecté.'
                      : 'Ce dossier ne contient aucune image pour le moment.'}
                </p>
                {(sortOption === 'duplicates' || sortOption === 'pinned') && (
                  <button
                    type="button"
                    onClick={() => setSortOption('recent')}
                    className={`mt-3 px-4 py-1.5 rounded-full text-white text-xs font-bold transition-all shadow-sm cursor-pointer ${sortOption === 'pinned' ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
                      }`}
                  >
                    Afficher toutes les images
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* GRILLE DES CARTES IMAGES AVEC DÉFILEMENT INFINI (12 PAR LOT) */}
                <div className={`grid gap-2 sm:gap-4 ${selectedImage
                    ? 'grid-cols-3 md:grid-cols-3 xl:grid-cols-3'
                    : 'grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
                  }`}>
                  {displayedImages.map((img, idx) => renderImageCard(img, idx))}
                </div>

                {/* Sentinelle de Défilement Infini (charge automatiquement le lot suivant de 12) */}
                {visibleCount < filteredImages.length && (
                  <div ref={loadMoreSentinelRef} className="pt-6 pb-12 flex flex-col items-center justify-center">
                    {isLoadingMore ? (
                      <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 text-xs font-semibold animate-pulse shadow-lg">
                        <div className="w-3.5 h-3.5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                        <span>Chargement des 12 images suivantes...</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setVisibleCount(prev => Math.min(prev + BATCH_SIZE, filteredImages.length));
                        }}
                        className="px-5 py-2 rounded-full bg-[#0A0E18] hover:bg-[#141B2D] text-emerald-300 hover:text-emerald-200 border border-emerald-500/40 hover:border-emerald-400 text-xs font-bold transition-all cursor-pointer shadow-lg active:scale-95 flex items-center gap-1.5"
                      >
                        <RotateCw className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Charger la suite (+{Math.min(BATCH_SIZE, filteredImages.length - visibleCount)})</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* PANNEAU DE DROITE : LECTEUR IMAGE DÉDIÉ (IMAGE 5) */}
        {selectedImage && (
          <div className={`animate-in fade-in duration-150 flex flex-col bg-[#04060A] ${
            viewerExpandLevel >= 2
              ? 'fixed inset-0 z-50 w-screen h-screen'
              : (isViewerMaximized || viewerExpandLevel >= 1)
                ? 'w-full flex-1 h-full min-h-0'
                : 'w-full flex-1 h-full min-h-0 md:w-7/12 lg:w-7/12 xl:w-7/12 border-0 md:border-l border-white/10'
            } ${(!isViewerMaximized && viewerExpandLevel < 1) ? 'md:w-7/12 md:border-l' : ''}`}>
            {renderImageViewer(selectedImage)}
          </div>
        )}
      </div>

      {/* BARRE D'ACTIONS FLOTTANTE EN MODE SÉLECTION */}
      {isSelectionMode && selectedItemIds.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[95vw] bg-[#0A0E1A]/95 backdrop-blur-md border border-emerald-500/40 rounded-full px-3.5 sm:px-6 py-2 sm:py-2.5 shadow-2xl flex items-center gap-2.5 sm:gap-4 text-white text-xs sm:text-sm animate-in slide-in-from-bottom-4 duration-200 overflow-x-auto no-scrollbar">
          <span className="font-bold text-emerald-300">
            {selectedItemIds.length} sélectionnée{selectedItemIds.length > 1 ? 's' : ''}
          </span>
          <div className="h-4 w-px bg-white/20" />
          <button
            type="button"
            onClick={() => {
              const toDownload = filteredImages.filter(i => selectedItemIds.includes(i.id));
              toDownload.forEach(handleDownload);
            }}
            className="flex items-center gap-1.5 hover:text-blue-400 font-semibold cursor-pointer transition-colors"
            title="Télécharger la sélection"
          >
            <Download className="w-4 h-4 text-blue-400" />
            <span className="hidden sm:inline">Télécharger</span>
          </button>
          {onOpenCreateShareLink && (
            <button
              type="button"
              onClick={() => {
                const items = filteredImages.filter(i => selectedItemIds.includes(i.id));
                if (items.length > 0) {
                  onOpenCreateShareLink(items.map(img => ({
                    id: img.id,
                    name: img.name,
                    size: img.sizeBytes || 0,
                    type: img.extension || 'image',
                    url: img.previewUrl || img.url,
                    isImage: true,
                    category: 'images',
                    extension: img.extension,
                    r2Key: (img as any).r2Key || (img as any).r2_key,
                    file: (img as any).file,
                  })));
                  setSelectedItemIds([]);
                  setIsSelectionMode(false);
                }
              }}
              className="flex items-center gap-1.5 hover:text-sky-400 font-semibold cursor-pointer transition-colors"
              title="Créer un lien de partage pour la sélection"
            >
              <Link className="w-4 h-4 text-sky-400" />
              <span className="hidden sm:inline">Créer un lien</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const items = filteredImages.filter(i => selectedItemIds.includes(i.id));
              setItemsToTransfer(items);
              setTransferSelectedFolderIds([]);
              setTransferNavFolderId(null);
              setTransferSearchQuery('');
              setIsTransferPromptOpen(true);
            }}
            className="flex items-center gap-1.5 hover:text-amber-400 font-semibold cursor-pointer transition-colors"
            title="Déplacer ou copier la sélection"
          >
            <FolderInput className="w-4 h-4 text-amber-400" />
            <span className="hidden sm:inline">Déplacer/Copier</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!window.confirm(`Déplacer les ${selectedItemIds.length} image(s) sélectionnée(s) dans la corbeille ?`)) return;
              const toDelete = filteredImages.filter(i => selectedItemIds.includes(i.id));
              const trashedItems: FileItem[] = toDelete.map(img => ({
                ...img,
                isTrash: true,
                category: 'images',
                sourceCategory: 'images',
                source: 'Images'
              }));
              toDelete.forEach(i => {
                markItemDeleted(i.id);
                CloudDataStore.dismissRecent(i.id);
                LocalSyncReplication.recordLocalDeletion(i.id, 'images');
                CloudStorageAPI.deleteImage(i.id, i.name).catch(() => { });
              });
              setImagesList(prev => prev.filter(i => !selectedItemIds.includes(i.id)));
              if (selectedImage && selectedItemIds.includes(selectedImage.id)) {
                setSelectedImage(null);
              }
              setSelectedItemIds([]);
              setIsSelectionMode(false);
              CloudDataStore.moveToTrash(trashedItems);
              invalidateCloudQueries.images().catch(() => { });
              invalidateCloudQueries.trash().catch(() => { });
              invalidateCloudQueries.overview().catch(() => { });
              showToast(`${toDelete.length} image(s) déplacée(s) dans la corbeille 🗑️`);
            }}
            className="flex items-center gap-1.5 hover:text-rose-400 font-semibold cursor-pointer transition-colors"
            title="Déplacer la sélection dans la corbeille"
          >
            <Trash2 className="w-4 h-4 text-rose-400" />
            <span className="hidden sm:inline">Supprimer</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedItemIds([]);
              setIsSelectionMode(false);
            }}
            className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Annuler la sélection"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* MODAL FORMAT NON COMPATIBLE AU MILIEU DE L'ÉCRAN */}
      <IncompatibleFormatModal
        info={incompatibleAlertInfo}
        onClose={() => setIncompatibleAlertInfo(null)}
      />
    </div>
  );
};
