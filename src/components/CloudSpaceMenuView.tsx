import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { computeSmartMenuStyle, useSmartContextMenuClose } from '../hooks/useContextMenuPosition';
import {
  ArrowLeft,
  Search,
  X,
  Cloud,
  FolderArchive,
  Folder,
  Download,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  LayoutGrid,
  Star,
  Lock,
  Unlock,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronRight as BreadcrumbChevron,
  Menu,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  FileCode,
  Clock,
  BookOpen,
  Pencil,
  Layers,
  CheckCircle2,
  Pin,
  Share2,
  Info,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Eye,
  EyeOff,
  AlertCircle
} from 'lucide-react';
import { CloudDataStore, FileItem, isItemDeleted, markItemDeleted, unmarkItemDeleted, isMesFichiersItem } from '../services/cloudDataStore';
import { useBackHandler } from '../services/backNavigation';
import { handleNativeShare } from '../utils/nativeShare';
import { CloudStorageAPI, clearSecureUnlockToken } from '../services/cloudStorageService';
import { ensureFileExtension } from '../utils/fileExtensionHelper';
import { invalidateCloudQueries } from '../services/queryClient';
import { getFileBlobUrl, deleteFileBlob } from '../services/localFileStorage';
import { parseSizeToBytes } from './HeaderMenuControls';
import { ClasseurCreatedFolder, Classeur3DFolderCard, TxtDocumentSVG } from './Folder3DModels';
import { DocumentCardPreview } from './DocumentCardPreview';
import { ImageCardPreview } from './ImageCardPreview';
import { VideoCardPreview } from './VideoCardPreview';
import { AudioCardPreview } from './AudioCardPreview';
import { SkeletonCardGrid, CloudTopLoaderBar } from './SkeletonWave';
import { useProgressiveGridReveal } from '../hooks/useProgressiveGridReveal';
import { ModernDocumentViewer } from './ModernDocumentViewer';
import { ModernImageViewer } from './ModernImageViewer';
import { ModernVideoPlayer } from './ModernVideoPlayer';
import { ModernAudioPlayer } from './ModernAudioPlayer';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { ViewerFitButton } from './ViewerFitButton';
import { ViewerHeaderActionsMenu } from './ViewerHeaderActionsMenu';
import { useViewerExpandLevel, setViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';

interface CloudSpaceMenuViewProps {
  onBack: () => void;
  onOpenPricing?: (tab?: 'storage' | 'ai' | 'renewal') => void;
  onNavigateToCategory?: (category: 'audio' | 'documents' | 'videos' | 'images' | 'trash' | 'classeur') => void;
  onOpenStudySpace?: (file?: any, folderName?: string, folderFiles?: any[]) => void;
  onOpenCreateShareLink?: (items: any[]) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export type CloudTabId =
  | 'classeur'
  | 'downloads'
  | 'images'
  | 'videos'
  | 'audio'
  | 'documents'
  | 'apps'
  | 'favorites'
  | 'secure-folder'
  | 'trash';



import { getDocumentTheme, resolveUnifiedMediaKind, resolveRealFileUrl, resolveDownloadableFileUrl, CLOUD_GRID, CLOUD_CARD } from '../utils/fileTypeTheme';
export { getDocumentTheme };

export const CloudSpaceMenuView: React.FC<CloudSpaceMenuViewProps> = ({
  onBack,
  onOpenPricing,
  onNavigateToCategory,
  onOpenStudySpace,
  onOpenCreateShareLink,
  isFullscreen,
  onToggleFullscreen
}) => {
  // Onglet actif : 'classeur' par défaut
  const [activeTab, setActiveTab] = useState<CloudTabId>('classeur');
  const [searchQuery, setSearchQuery] = useState('');

  // Navigation dans le classeur (dossier ouvert)
  const [openedClasseurFolderId, setOpenedClasseurFolderId] = useState<string | null>(null);

  // Données issues de CloudDataStore (miroir temps réel)
  const [storeData, setStoreData] = useState(() => CloudDataStore.getState());

  // Gestion du menu d'options 3 traits (fichiers et dossiers)
  const [activeMenuFileId, setActiveMenuFileId] = useState<string | null>(null);
  const [activeMenuFolderId, setActiveMenuFolderId] = useState<string | null>(null);

  // Gestion du dossier sécurisé (code PIN et filtre de catégorie)
  const [isSecureFolderUnlocked, setIsSecureFolderUnlocked] = useState(false);
  const [securePinInput, setSecurePinInput] = useState('');
  const [securePinConfirmInput, setSecurePinConfirmInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [hasServerPin, setHasServerPin] = useState<boolean | null>(null);
  const [isSubmittingPin, setIsSubmittingPin] = useState(false);
  const [securePinError, setSecurePinError] = useState<string | null>(null);
  const [secureCategoryFilter, setSecureCategoryFilter] = useState<'all' | 'documents' | 'images' | 'videos' | 'audio' | 'classeur'>('all');

  // Détection du code PIN : 100 % côté serveur Cloudflare D1 (zéro bypass localStorage)
  useEffect(() => {
    CloudStorageAPI.isSecureFolderConfigured()
      .then((configured) => {
        setHasServerPin(Boolean(configured));
      })
      .catch(() => {
        setHasServerPin(false);
      });
  }, []);

  // Éditeur de notes intégré (Bloc-notes)
  const [noteTextContent, setNoteTextContent] = useState<string>('');
  const [noteTitleContent, setNoteTitleContent] = useState<string>('');
  const [isNoteSavedIndicator, setIsNoteSavedIndicator] = useState<boolean>(true);
  const noteSaveTimeoutRef = useRef<any>(null);

  // Visionneuses / Lecteurs intégrés (Panneau latéral droit)
  const [viewerFile, setViewerFile] = useState<FileItem | null>(null);
  useBackHandler(Boolean(openedClasseurFolderId), () => setOpenedClasseurFolderId(null), 'cloudspace-classeur-folder');
  useBackHandler(Boolean(viewerFile), () => setViewerFile(null), 'cloudspace-viewer');
  const [isViewerMaximized, setIsViewerMaximized] = useState(false);
  const viewerExpandLevel = useViewerExpandLevel();
  const [viewerZoom, setViewerZoom] = useState(1);
  const [viewerRotation, setViewerRotation] = useState(0);
  const [resolvedBlobUrl, setResolvedBlobUrl] = useState<string | null>(null);

  // Réinitialiser le mode plein écran à la sortie
  useEffect(() => {
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Écoute de la touche Échap à paliers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewerExpandLevel > 1) {
          setViewerExpandLevel((viewerExpandLevel - 1) as any);
        } else if (isViewerMaximized || viewerExpandLevel === 1) {
          setIsViewerMaximized(false);
          resetViewerExpand();
        } else if (viewerFile) {
          setViewerFile(null);
          setIsViewerMaximized(false);
          resetViewerExpand();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerExpandLevel, isViewerMaximized, viewerFile]);

  // Résoudre l'URL Blob locale dès qu'un fichier est sélectionné
  useEffect(() => {
    let isMounted = true;
    if (viewerFile?.id) {
      getFileBlobUrl(viewerFile.id)
        .then((url) => {
          if (isMounted) setResolvedBlobUrl(url);
        })
        .catch(() => {
          if (isMounted) setResolvedBlobUrl(null);
        });
    } else {
      setResolvedBlobUrl(null);
    }
    return () => {
      isMounted = false;
    };
  }, [viewerFile?.id]);

  // Initialiser les champs d'écriture si le fichier sélectionné est une note
  useEffect(() => {
    if (viewerFile) {
      const isTxt = Boolean(
        viewerFile.isNotepad ||
        viewerFile.category === 'notes' ||
        viewerFile.extension?.toLowerCase() === 'txt' ||
        viewerFile.name.toLowerCase().endsWith('.txt') ||
        viewerFile.type === 'text/plain'
      );
      if (isTxt) {
        setNoteTextContent(viewerFile.content || '');
        setNoteTitleContent(viewerFile.noteTitle || viewerFile.name.replace(/\.txt$/i, ''));
        setIsNoteSavedIndicator(true);
      }
    }
  }, [viewerFile?.id]);

  // Sauvegarde automatique et fluide du contenu de la note
  const handleUpdateNoteContent = (newText: string, newTitle: string, fileId?: string) => {
    const targetId = fileId || viewerFile?.id;
    if (!targetId) return;

    const baseName = newTitle.trim() || 'Note sans titre';
    const finalName = baseName.toLowerCase().endsWith('.txt') ? baseName : `${baseName}.txt`;
    const byteSize = new Blob([newText]).size;
    const formattedSize = byteSize > 1024 ? `${(byteSize / 1024).toFixed(1)} Ko` : `${byteSize} o`;

    const updatedItem: Partial<FileItem> = {
      id: targetId,
      name: finalName,
      noteTitle: newTitle,
      content: newText,
      size: formattedSize,
      sizeBytes: byteSize,
      date: 'À l’instant'
    };

    CloudDataStore.updateFile(targetId, updatedItem as any, openedClasseurFolderId || undefined);

    if (viewerFile && viewerFile.id === targetId) {
      setViewerFile(prev => prev ? { ...prev, ...updatedItem } : null);
    }

    if (noteSaveTimeoutRef.current) clearTimeout(noteSaveTimeoutRef.current);
    noteSaveTimeoutRef.current = setTimeout(async () => {
      try {
        const fullFile: FileItem = {
          ...(viewerFile || {}),
          ...updatedItem,
          id: targetId,
          name: finalName,
          category: 'notes',
          extension: 'txt',
          isNotepad: true
        } as FileItem;

        if (openedClasseurFolderId) {
          await CloudStorageAPI.saveClasseurFile(fullFile as any, openedClasseurFolderId).catch(() => {});
        } else {
          await CloudStorageAPI.saveClasseurFile(fullFile as any, 'default').catch(() => {});
        }
        setIsNoteSavedIndicator(true);
      } catch {
        setIsNoteSavedIndicator(true);
      }
    }, 600);
  };

  // Audio en lecture
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  // Modales diverses (renommer, détails)
  const [renamingFile, setRenamingFile] = useState<FileItem | null>(null);
  const [renameInputValue, setRenameInputValue] = useState('');
  const [detailsFile, setDetailsFile] = useState<FileItem | null>(null);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Référence pour le défilement horizontal du carrousel de catégories
  const tabsScrollRef = useRef<HTMLDivElement>(null);
  const isDraggingTabsRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragScrollLeftRef = useRef(0);

  // Synchronisation légère multi-menus (respecte le cooldown 30s, sans rafales)
  useEffect(() => {
    const unsub = CloudDataStore.subscribe((state) => {
      setStoreData(state);
    });
    CloudDataStore.sync(false).catch(() => {});
    return () => {
      unsub();
      clearSecureUnlockToken();
      CloudDataStore.setSecureFiles([]);
    };
  }, []);

  // Dès qu'un dossier du classeur change (ouverture, fermeture ou changement de dossier), fermer le lecteur et rafraîchir
  useEffect(() => {
    setViewerFile(null);
    setIsViewerMaximized(false);
    if (openedClasseurFolderId) {
      CloudDataStore.syncFolder(openedClasseurFolderId).catch(() => {});
    }
  }, [openedClasseurFolderId]);

  // Fermer le lecteur et reverrouiller le coffre-fort dès qu'on quitte l'onglet Dossier Sécurisé
  useEffect(() => {
    setViewerFile(null);
    setIsViewerMaximized(false);
    if (activeTab !== 'secure-folder' && isSecureFolderUnlocked) {
      clearSecureUnlockToken();
      setIsSecureFolderUnlocked(false);
      CloudDataStore.setSecureFiles([]);
    }
  }, [activeTab]);

  // Fermeture intelligente des menus 3 traits (clic extérieur, défilement, Escape)
  useSmartContextMenuClose(
    Boolean(activeMenuFileId || activeMenuFolderId),
    () => {
      setActiveMenuFileId(null);
      setActiveMenuFolderId(null);
    }
  );

  // Gestion du glisser / défiler du carrousel d'onglets
  const handleTabsMouseDown = (e: React.MouseEvent) => {
    if (!tabsScrollRef.current) return;
    isDraggingTabsRef.current = true;
    dragStartXRef.current = e.pageX - tabsScrollRef.current.offsetLeft;
    dragScrollLeftRef.current = tabsScrollRef.current.scrollLeft;
  };

  const handleTabsMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingTabsRef.current || !tabsScrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - tabsScrollRef.current.offsetLeft;
    const walk = (x - dragStartXRef.current) * 1.5;
    tabsScrollRef.current.scrollLeft = dragScrollLeftRef.current - walk;
  };

  const handleTabsMouseUp = () => {
    isDraggingTabsRef.current = false;
  };

  // =========================================================================
  // ACTIONS DE FICHIER (TÉLÉCHARGEMENT, SUPPRESSION, FAVORIS, RENOMMER)
  // =========================================================================
  const handleDownloadFile = async (file: FileItem) => {
    showToast(`Téléchargement de "${file.name}" en cours...`);
    try {
      const resolved = await resolveDownloadableFileUrl(file, getFileBlobUrl);
      if (resolved) {
        const a = document.createElement('a');
        a.href = resolved.url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        if (resolved.revokeAfter) {
          setTimeout(() => URL.revokeObjectURL(resolved.url), 10000);
        }
        showToast(`"${file.name}" téléchargé avec succès`);
      } else {
        showToast(`Fichier "${file.name}" introuvable`);
      }
    } catch {
      showToast(`Erreur lors du téléchargement de "${file.name}"`);
    }
  };

  const handleToggleFavorite = (file: FileItem) => {
    const newFav = !file.isFavorite;
    CloudDataStore.toggleFavorite(file.id, newFav);
    CloudStorageAPI.toggleFavorite(file.id, newFav, file.category || 'documents').catch(() => {});
    showToast(newFav ? `"${file.name}" ajouté aux favoris` : `"${file.name}" retiré des favoris`);
  };

  const handleTogglePin = (file: FileItem) => {
    const newPin = !file.isPinned;
    CloudDataStore.togglePin(file.id, newPin);
    CloudStorageAPI.togglePin(file.id, newPin, file.category || 'documents').catch(() => {});
    showToast(newPin ? `"${file.name}" épinglé en tête` : `"${file.name}" désépinglé`);
  };

  const handleDeleteFile = (file: FileItem) => {
    if (!window.confirm(`Déplacer "${file.name}" dans la corbeille ?`)) return;
    const detectedKind = resolveUnifiedMediaKind(file);
    const preservedOrigCat = file.originalCategory || (detectedKind === 'image' ? 'images' : detectedKind === 'video' ? 'videos' : detectedKind === 'audio' ? 'audio' : (file.category && file.category !== 'classeur' ? file.category : 'documents'));
    const folderId = file.folderId || openedClasseurFolderId || undefined;
    const trashedFile: FileItem = {
      ...file,
      originalCategory: preservedOrigCat,
      originalFolderId: file.originalFolderId || folderId,
      sourceCategory: folderId ? 'classeur' : (file.category || preservedOrigCat),
      isTrash: true,
    };
    markItemDeleted(file.id);
    CloudDataStore.moveToTrash(trashedFile);
    CloudStorageAPI.moveToTrash(file.id, file.category || preservedOrigCat, folderId, file.name).catch(() => {});
    invalidateCloudQueries.all().catch(() => {});
    invalidateCloudQueries.trash().catch(() => {});
    invalidateCloudQueries.overview().catch(() => {});
    showToast(`"${file.name}" déplacé vers la corbeille`);
    if (viewerFile?.id === file.id) setViewerFile(null);
  };

  const handleRestoreFromTrash = (file: FileItem) => {
    const isFolder = file.category === 'folder' || file.category === 'classeur_folder' || (file as any).model || (file as any).isFolder || file.sourceCategory === 'classeur_folder';
    const folderId = isFolder ? file.id : null;
    const childFiles: FileItem[] = [];
    if (folderId) {
      (storeData.trash || []).forEach(f => {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId === folderId) childFiles.push(f);
      });
      if (file.metadata?.containedFiles && Array.isArray(file.metadata.containedFiles)) {
        file.metadata.containedFiles.forEach((cf: any) => {
          if (cf?.id && !childFiles.some(c => c.id === cf.id)) childFiles.push(cf);
        });
      }
    }
    const allIds = [file.id, ...childFiles.map(c => c.id)];
    allIds.forEach(id => unmarkItemDeleted(id));
    CloudDataStore.restoreFromTrash([file, ...childFiles]);
    CloudStorageAPI.restoreMultipleTrash(allIds).catch(() => {});
    invalidateCloudQueries.trash().catch(() => {});
    invalidateCloudQueries.all().catch(() => {});
    invalidateCloudQueries.overview().catch(() => {});
    window.dispatchEvent(new Event('unifolder_data_restored'));
    showToast(`"${file.name}" restauré avec succès`);
  };

  const handlePermanentDelete = (file: FileItem) => {
    if (!window.confirm(`Supprimer définitivement "${file.name}" ? Cette action est irréversible.`)) return;
    const isFolder = file.category === 'folder' || file.category === 'classeur_folder' || (file as any).model || (file as any).isFolder || file.sourceCategory === 'classeur_folder';
    const folderId = isFolder ? file.id : null;
    const childIds: string[] = [];
    if (folderId) {
      (storeData.trash || []).forEach(f => {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId === folderId) childIds.push(f.id);
      });
      if (file.metadata?.containedFiles && Array.isArray(file.metadata.containedFiles)) {
        file.metadata.containedFiles.forEach((cf: any) => {
          if (cf?.id && !childIds.includes(cf.id)) childIds.push(cf.id);
        });
      }
    }
    const allIds = [file.id, ...childIds];
    allIds.forEach(id => {
      CloudDataStore.permanentlyRemoveTrashFile(id);
      deleteFileBlob(id).catch(() => {});
    });
    CloudStorageAPI.deleteTrashPermanently(allIds).catch(() => {});
    invalidateCloudQueries.trash().catch(() => {});
    invalidateCloudQueries.overview().catch(() => {});
    if (viewerFile && allIds.includes(viewerFile.id)) setViewerFile(null);
    showToast(`"${file.name}" supprimé définitivement`);
  };

  const handleRestoreFromSecure = async (file: FileItem) => {
    const isFolder = file.category === 'folder' || file.category === 'classeur_folder' || (file as any).model || (file as any).isFolder || file.sourceCategory === 'classeur_folder' || (file as any).originalCategory === 'classeur_folder';
    const folderId = isFolder ? file.id : null;
    const childFiles: FileItem[] = [];
    if (folderId) {
      (storeData.secure || []).forEach(f => {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId === folderId) childFiles.push(f);
      });
      if (file.metadata?.containedFiles && Array.isArray(file.metadata.containedFiles)) {
        file.metadata.containedFiles.forEach((cf: any) => {
          if (cf?.id && !childFiles.some(c => c.id === cf.id)) childFiles.push(cf);
        });
      }
    }
    const allIds = [file.id, ...childFiles.map(c => c.id)];
    CloudDataStore.restoreFromSecure([file, ...childFiles]);
    try {
      await CloudStorageAPI.restoreFromSecureFolder(allIds);
    } catch (e) {}
    showToast(`"${file.name}" retiré du dossier sécurisé`);
  };

  const handleUnlockSecureFolder = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmittingPin) return;

    const trimmed = securePinInput.trim();
    if (!trimmed) {
      setSecurePinError('Veuillez saisir votre code secret.');
      return;
    }

    const isConfigured = Boolean(hasServerPin);
    setIsSubmittingPin(true);

    // 1. Si déjà configuré : vérification stricte 100 % serveur Cloudflare D1
    if (isConfigured) {
      let isWorkerOk = false;
      try {
        isWorkerOk = await CloudStorageAPI.verifySecurePin(trimmed);
      } catch {}

      if (isWorkerOk) {
        setHasServerPin(true);
        setIsSecureFolderUnlocked(true);
        setSecurePinInput('');
        setSecurePinConfirmInput('');
        setSecurePinError(null);
        setIsSubmittingPin(false);
        await CloudDataStore.syncSecureFiles().catch(() => {});
        invalidateCloudQueries.secure().catch(() => {});
        showToast('Dossier sécurisé déverrouillé ✅');
        return;
      }

      setIsSubmittingPin(false);
      setSecurePinError('Code incorrect ou serveur injoignable. Veuillez réessayer.');
      return;
    }

    // 2. Si non configuré (premier enregistrement sur D1)
    if (trimmed.length < 4) {
      setSecurePinError('Le code secret doit comporter au moins 4 caractères.');
      setIsSubmittingPin(false);
      return;
    }
    if (trimmed !== securePinConfirmInput.trim()) {
      setSecurePinError('La confirmation ne correspond pas au code saisi.');
      setIsSubmittingPin(false);
      return;
    }
    try {
      const res = await CloudStorageAPI.setSecurePin(trimmed);
      if (!res.success) {
        setSecurePinError(res.error || 'Impossible de configurer le code secret sur le serveur.');
        return;
      }
      setHasServerPin(true);
      setIsSecureFolderUnlocked(true);
      setSecurePinInput('');
      setSecurePinConfirmInput('');
      setSecurePinError(null);
      await CloudDataStore.syncSecureFiles().catch(() => {});
      invalidateCloudQueries.secure().catch(() => {});
      showToast('Code secret configuré avec succès ! Coffre-fort déverrouillé.');
    } catch (err: any) {
      setSecurePinError(err?.message || 'Erreur lors de la configuration.');
    } finally {
      setIsSubmittingPin(false);
    }
  };

  const handleShareFile = (file: FileItem) => {
    handleNativeShare(file, showToast);
  };

  const handleConfirmRename = () => {
    if (!renamingFile || !renameInputValue.trim()) {
      setRenamingFile(null);
      return;
    }
    const trimmed = renameInputValue.trim();
    const finalName = ensureFileExtension(trimmed, renamingFile);
    const targetFolderId = renamingFile.folderId || openedClasseurFolderId || undefined;
    CloudDataStore.updateFile(renamingFile.id, { name: finalName }, targetFolderId);
    if (viewerFile?.id === renamingFile.id) {
      setViewerFile(prev => (prev ? { ...prev, name: finalName } : null));
    }
    CloudStorageAPI.renameItem(renamingFile.id, finalName, renamingFile.category || 'documents', targetFolderId).catch(() => {});
    invalidateCloudQueries.all().catch(() => {});
    showToast(`Fichier renommé en "${finalName}"`);
    setRenamingFile(null);
  };

  // =========================================================================
  // LISTES DE FICHIERS FILTRÉES SELON LA RECHERCHE ET L'ONGLET SÉLECTIONNÉ
  // =========================================================================
  const q = searchQuery.trim().toLowerCase();

  const sortPinnedFirst = <T extends { isPinned?: boolean }>(arr: T[]): T[] => {
    return [...arr].sort((a, b) => (a.isPinned === b.isPinned ? 0 : a.isPinned ? -1 : 1));
  };

  const isActiveVisibleFile = (f: any): boolean => {
    if (!f || !f.id) return false;
    if (f.isTrash || f.isSecure || isItemDeleted(f.id)) return false;
    return true;
  };

  // Dossiers Classeur racine (sans parentId, épinglés en tête)
  const classeurRootFolders = useMemo(() => {
    return sortPinnedFirst((storeData.classeurFolders || []).filter(f => !f.parentId && !isItemDeleted(f.id)));
  }, [storeData.classeurFolders]);

  // Sous-dossiers du dossier ouvert (épinglés en tête)
  const classeurSubFolders = useMemo(() => {
    if (!openedClasseurFolderId) return [];
    return sortPinnedFirst((storeData.classeurFolders || []).filter(f => f.parentId === openedClasseurFolderId && !isItemDeleted(f.id)));
  }, [storeData.classeurFolders, openedClasseurFolderId]);

  // Fichiers dans le dossier ouvert
  const classeurFolderFiles = useMemo(() => {
    if (!openedClasseurFolderId) return [];
    const files = ((storeData.folderFilesMap || {})[openedClasseurFolderId] || []).filter(isActiveVisibleFile);
    return q ? files.filter(f => f.name.toLowerCase().includes(q)) : files;
  }, [storeData.folderFilesMap, openedClasseurFolderId, q]);

  // Dossiers filtrés par recherche (vue racine)
  const filteredClasseurFolders = useMemo(() => {
    return q
      ? classeurRootFolders.filter(f => f.name.toLowerCase().includes(q))
      : classeurRootFolders;
  }, [classeurRootFolders, q]);

  // Infos du dossier ouvert
  const openedFolder = useMemo(() => {
    if (!openedClasseurFolderId) return null;
    return (storeData.classeurFolders || []).find(f => f.id === openedClasseurFolderId) || null;
  }, [storeData.classeurFolders, openedClasseurFolderId]);

  const parentFolder = useMemo(() => {
    if (!openedFolder?.parentId) return null;
    return (storeData.classeurFolders || []).find(f => f.id === openedFolder.parentId) || null;
  }, [storeData.classeurFolders, openedFolder]);

  const filteredDownloads = useMemo(() => {
    const list = (storeData.downloads || []).filter((d: any) => d && d.id && !isItemDeleted(d.id));
    return list.filter((d: any) => !q || (d.name || d.title || '').toLowerCase().includes(q));
  }, [storeData.downloads, q]);

  const filteredImages = useMemo(() => {
    return (storeData.images || []).filter(img => isActiveVisibleFile(img) && (!q || img.name.toLowerCase().includes(q)));
  }, [storeData.images, q]);

  const filteredVideos = useMemo(() => {
    return (storeData.videos || []).filter(vid => isActiveVisibleFile(vid) && (!q || vid.name.toLowerCase().includes(q)));
  }, [storeData.videos, q]);

  const filteredAudio = useMemo(() => {
    return (storeData.audio || []).filter(aud => isActiveVisibleFile(aud) && (!q || aud.name.toLowerCase().includes(q) || (aud.artist && aud.artist.toLowerCase().includes(q))));
  }, [storeData.audio, q]);

  const filteredDocuments = useMemo(() => {
    return (storeData.documents || []).filter(doc => isActiveVisibleFile(doc) && (!q || doc.name.toLowerCase().includes(q)));
  }, [storeData.documents, q]);

  const isFolderItem = (item: any) => {
    if (!item) return false;
    const isTxtNote = (item.name || '').toLowerCase().endsWith('.txt');
    return (
      Boolean(item.isFolder) ||
      item.category === 'classeur_folder' ||
      item.category === 'folder' ||
      item.originalCategory === 'classeur_folder' ||
      item.sourceCategory === 'classeur_folder' ||
      Boolean(item.model) ||
      (item.category === 'classeur' && !isTxtNote)
    );
  };

  const filteredFavorites = useMemo(() => {
    const trashIds = new Set((storeData.trash || []).map(t => t.id));
    const secureIds = new Set((storeData.secure || []).map(s => s.id));
    const folderFiles = Object.values(storeData.folderFilesMap || {}).flat();
    const all = [
      ...(storeData.favorites || []),
      ...(storeData.documents || []),
      ...(storeData.images || []),
      ...(storeData.videos || []),
      ...(storeData.audio || []),
      ...(storeData.downloads || []),
      ...folderFiles,
    ];
    const seen = new Set<string>();
    const favs: FileItem[] = [];
    for (const f of all) {
      if (!f || !f.id || seen.has(f.id)) continue;
      seen.add(f.id);
      if (isFolderItem(f) || isMesFichiersItem(f)) continue;
      const fAny = f as any;
      if (fAny.isTrash || fAny.isSecure || trashIds.has(f.id) || secureIds.has(f.id) || isItemDeleted(f.id)) continue;
      const isFav = Boolean(fAny.isFavorite || storeData.favIdSet?.has(f.id));
      if (!isFav) continue;
      if (!q || (f.name || '').toLowerCase().includes(q)) {
        favs.push(f as FileItem);
      }
    }
    return favs;
  }, [storeData.favorites, storeData.documents, storeData.images, storeData.videos, storeData.audio, storeData.downloads, storeData.folderFilesMap, storeData.trash, storeData.secure, storeData.favIdSet, q]);

  const filteredTrash = useMemo(() => {
    return (storeData.trash || []).filter(t => !q || t.name.toLowerCase().includes(q));
  }, [storeData.trash, q]);

  const filteredSecure = useMemo(() => {
    return (storeData.secure || []).filter(s => !isFolderItem(s) && (!q || s.name.toLowerCase().includes(q)));
  }, [storeData.secure, q]);

  // Statistiques par catégorie dans le dossier sécurisé (reflète le vrai menu sécurisé)
  const secureCounts = useMemo(() => {
    const counts = { all: filteredSecure.length, documents: 0, images: 0, videos: 0, audio: 0, classeur: 0 };
    filteredSecure.forEach(f => {
      const cat = (f.category || '').toLowerCase();
      const ext = (f.extension || f.name.split('.').pop() || '').toLowerCase();
      if (cat === 'audio' || (f as any).isAudio || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'wma'].includes(ext)) {
        counts.audio++;
      } else if (cat === 'images' || (f as any).isImage || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) {
        counts.images++;
      } else if (cat === 'videos' || (f as any).isVideo || ['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext)) {
        counts.videos++;
      } else if (cat === 'classeur' || cat === 'notes' || (f as any).isFolder || ext === 'txt') {
        counts.classeur++;
      } else {
        counts.documents++;
      }
    });
    return counts;
  }, [filteredSecure]);

  // Fichiers filtrés selon la catégorie sélectionnée dans le dossier sécurisé
  const displayedSecureFiles = useMemo(() => {
    if (secureCategoryFilter === 'all') return filteredSecure;
    return filteredSecure.filter(f => {
      const cat = (f.category || '').toLowerCase();
      const ext = (f.extension || f.name.split('.').pop() || '').toLowerCase();
      if (secureCategoryFilter === 'audio') {
        return cat === 'audio' || (f as any).isAudio || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'wma'].includes(ext);
      }
      if (secureCategoryFilter === 'images') {
        return cat === 'images' || (f as any).isImage || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext);
      }
      if (secureCategoryFilter === 'videos') {
        return cat === 'videos' || (f as any).isVideo || ['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext);
      }
      if (secureCategoryFilter === 'classeur') {
        return (cat === 'classeur' || cat === 'notes' || ext === 'txt') && !isFolderItem(f);
      }
      if (secureCategoryFilter === 'documents') {
        return cat === 'documents' || (!['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'mp4', 'webm', 'mov', 'avi', 'mkv', 'mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'wma'].includes(ext) && cat !== 'classeur' && !['txt'].includes(ext));
      }
      return true;
    });
  }, [filteredSecure, secureCategoryFilter]);

  // Formatage lisible de l'espace occupé par chaque onglet
  const formatTabDisplaySize = (bytes: number) => {
    if (bytes > 0) {
      if (bytes < 1024) return `${bytes} octets`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
      if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} Go`;
    }
    return '0 Mo';
  };

  const calculateTabListBytes = (files: any[]) => {
    const delIds = new Set<string>();
    try {
      const raw = localStorage.getItem('studycloud_deleted_file_ids');
      if (raw) JSON.parse(raw).forEach((id: string) => delIds.add(id));
    } catch {}
    const trashIds = new Set((storeData.trash || []).map((t: any) => t.id));

    return (files || []).reduce((acc, f) => {
      if (!f || !f.id) return acc;
      if (f.isTrash || trashIds.has(f.id) || delIds.has(f.id) || isItemDeleted(f.id)) return acc;
      return acc + parseSizeToBytes(f?.size, f?.sizeBytes);
    }, 0);
  };

  const classeurAllFiles = useMemo(() => {
    return Object.values(storeData.folderFilesMap || {}).flat();
  }, [storeData.folderFilesMap]);

  const classeurTabBytes = useMemo(() => calculateTabListBytes(classeurAllFiles), [classeurAllFiles, storeData.trash]);
  const downloadsTabBytes = useMemo(() => calculateTabListBytes(storeData.downloads), [storeData.downloads, storeData.trash]);
  const imagesTabBytes = useMemo(() => calculateTabListBytes(storeData.images), [storeData.images, storeData.trash]);
  const videosTabBytes = useMemo(() => calculateTabListBytes(storeData.videos), [storeData.videos, storeData.trash]);
  const audioTabBytes = useMemo(() => calculateTabListBytes(storeData.audio), [storeData.audio, storeData.trash]);
  const docsTabBytes = useMemo(() => calculateTabListBytes(storeData.documents), [storeData.documents, storeData.trash]);
  const favoritesTabBytes = useMemo(() => calculateTabListBytes(filteredFavorites), [filteredFavorites, storeData.trash]);
  const secureTabBytes = useMemo(() => calculateTabListBytes(storeData.secure), [storeData.secure, storeData.trash]);
  const trashTabBytes = useMemo(() => {
    return (storeData.trash || []).reduce((acc, f) => {
      if (!f || !f.id) return acc;
      return acc + parseSizeToBytes(f?.size, f?.sizeBytes);
    }, 0);
  }, [storeData.trash]);

  // Éléments de la barre de carrousel horizontale de navigation (valeurs réelles de la base de données)
  const navTabs = [
    {
      id: 'classeur' as const,
      name: 'Classeur',
      countBadge: classeurTabBytes > 0
        ? formatTabDisplaySize(classeurTabBytes)
        : (classeurRootFolders.length > 0 ? `${classeurRootFolders.length} dossiers` : '0 Mo'),
      icon: FolderArchive,
      color: 'text-orange-400',
    },
    {
      id: 'downloads' as const,
      name: 'Téléchargements',
      countBadge: formatTabDisplaySize(downloadsTabBytes),
      icon: Download,
      color: 'text-cyan-400',
    },
    {
      id: 'images' as const,
      name: 'Images',
      countBadge: formatTabDisplaySize(imagesTabBytes),
      icon: ImageIcon,
      color: 'text-emerald-400',
    },
    {
      id: 'videos' as const,
      name: 'Vidéos',
      countBadge: formatTabDisplaySize(videosTabBytes),
      icon: Film,
      color: 'text-purple-400',
    },
    {
      id: 'audio' as const,
      name: 'Audio',
      countBadge: formatTabDisplaySize(audioTabBytes),
      icon: Music,
      color: 'text-amber-400',
    },
    {
      id: 'documents' as const,
      name: 'Documents',
      countBadge: formatTabDisplaySize(docsTabBytes),
      icon: FileText,
      color: 'text-blue-400',
    },
    {
      id: 'apps' as const,
      name: 'Applications',
      countBadge: '',
      icon: LayoutGrid,
      color: 'text-pink-400',
    },
    {
      id: 'favorites' as const,
      name: 'Favoris',
      countBadge: favoritesTabBytes > 0
        ? formatTabDisplaySize(favoritesTabBytes)
        : (filteredFavorites.length > 0 ? `${filteredFavorites.length} favoris` : '0 Mo'),
      icon: Star,
      color: 'text-amber-400',
    },
    {
      id: 'secure-folder' as const,
      name: 'Dossier sécurisé',
      countBadge: secureTabBytes > 0
        ? formatTabDisplaySize(secureTabBytes)
        : (storeData.secure?.length > 0 ? `${storeData.secure.length} fichiers` : '0 Mo'),
      icon: Lock,
      color: 'text-blue-400',
    },
    {
      id: 'trash' as const,
      name: 'Corbeille',
      countBadge: trashTabBytes > 0
        ? formatTabDisplaySize(trashTabBytes)
        : (storeData.trash?.length > 0 ? `${storeData.trash.length} éléments` : '0 Mo'),
      icon: Trash2,
      color: 'text-rose-400',
    }
  ];

  // =========================================================================
  // MENU D'OPTIONS 3 TRAITS FLOTTANT POUR LES FICHIERS
  // =========================================================================
  const renderOptionsMenu = (file: FileItem, triggerEl?: HTMLElement | null) => {
    if (activeMenuFileId !== file.id) return null;
    const el = triggerEl || (typeof document !== 'undefined' ? (document.getElementById(`cloud-doc-trigger-${file.id}`) || document.getElementById(`cloud-doc2-trigger-${file.id}`) || document.getElementById(`cloud-doc3-trigger-${file.id}`) || document.getElementById(`cloud-img-trigger-${file.id}`) || document.getElementById(`cloud-vid-trigger-${file.id}`) || document.getElementById(`cloud-aud-trigger-${file.id}`)) : null);
    const rect = el?.getBoundingClientRect();
    const smartStyle = computeSmartMenuStyle(rect, 400, 240);

    return createPortal(
      <div
        className="studycloud-file-menu-panel bg-[#0A0F1D] border-2 border-slate-600/90 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.98),0_0_20px_rgba(255,255,255,0.15)] text-slate-200 animate-in fade-in zoom-in-95 duration-150 overflow-y-auto flex flex-col p-0.5"
        style={smartStyle.style}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête : Nom du fichier et bouton de fermeture */}
        <div className="px-3 py-2 bg-slate-900 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-black text-white truncate" title={file.name}>
              {file.name}
            </p>
            <p className="text-[9px] font-semibold text-slate-400">
              {file.size} • <span className="uppercase text-orange-400">{file.extension || file.category || 'DOC'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveMenuFileId(null);
            }}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            title="Fermer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Liste déroulante des options */}
        <div className="max-h-[min(380px,calc(100vh-140px))] overflow-y-auto no-scrollbar py-1 divide-y divide-white/5">
          {/* Section 1 : Consulter / Ouvrir */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => {
                setActiveMenuFileId(null);
                setViewerFile(file);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-cyan-300 hover:bg-cyan-500/15 transition-colors cursor-pointer text-left"
            >
              <Maximize2 className="w-3.5 h-3.5 shrink-0" />
              <span>Aperçu / Ouvrir</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMenuFileId(null);
                handleDownloadFile(file);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer text-left"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Télécharger</span>
            </button>
          </div>

          {/* Section 2 : Favoris & Épingler */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => {
                setActiveMenuFileId(null);
                handleToggleFavorite(file);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
            >
              <Star className={`w-3.5 h-3.5 shrink-0 ${file.isFavorite ? 'fill-amber-400' : ''}`} />
              <span>{file.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMenuFileId(null);
                handleTogglePin(file);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-purple-400 hover:bg-purple-500/15 transition-colors cursor-pointer text-left"
            >
              <Pin className={`w-3.5 h-3.5 shrink-0 rotate-45 ${file.isPinned ? 'fill-purple-400' : ''}`} />
              <span>{file.isPinned ? 'Désépingler' : 'Épingler en tête'}</span>
            </button>
          </div>

          {/* Section 3 : Renommer & Partager */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => {
                setActiveMenuFileId(null);
                setRenamingFile(file);
                setRenameInputValue(file.name);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-blue-300 hover:bg-blue-500/15 transition-colors cursor-pointer text-left"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" />
              <span>Renommer</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMenuFileId(null);
                handleShareFile(file);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-sky-400 hover:bg-sky-500/15 transition-colors cursor-pointer text-left"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>Partager le lien</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMenuFileId(null);
                setDetailsFile(file);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-slate-300 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>Détails & Propriétés</span>
            </button>
          </div>

          {/* Option Dossier sécurisé : Déverrouiller / Sortir du dossier sécurisé */}
          {(activeTab === 'secure-folder' || file.isSecure) && (
            <div className="py-1">
              <button
                type="button"
                onClick={() => {
                  setActiveMenuFileId(null);
                  handleRestoreFromSecure(file);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
              >
                <Unlock className="w-3.5 h-3.5 shrink-0" />
                <span>Sortir du dossier sécurisé</span>
              </button>
            </div>
          )}

          {/* Section 4 : Supprimer / Déplacer à la corbeille */}
          <div className="py-1">
            {activeTab === 'trash' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActiveMenuFileId(null);
                    handleRestoreFromTrash(file);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer text-left"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Restaurer</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveMenuFileId(null);
                    handlePermanentDelete(file);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Supprimer définitivement</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveMenuFileId(null);
                  handleDeleteFile(file);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Mettre à la corbeille</span>
              </button>
            )}
          </div>
        </div>
      </div>,
      document.body
    );
  };

  // =========================================================================
  // ACTIONS ET MENU D'OPTIONS 3 TRAITS POUR LES DOSSIERS 3D DU CLASSEUR
  // =========================================================================
  const handleFolderAction = (action: string, folder: ClasseurCreatedFolder) => {
    setActiveMenuFolderId(null);

    switch (action) {
      case 'open':
        setOpenedClasseurFolderId(folder.id);
        break;

      case 'download': {
        const directFiles = (storeData.folderFilesMap || {})[folder.id] || [];
        if (directFiles.length === 0) {
          showToast(`Le dossier "${folder.name}" est vide.`);
        } else {
          showToast(`Téléchargement de ${directFiles.length} fichier(s)...`);
          directFiles.forEach((file, index) => {
            setTimeout(() => {
              handleDownloadFile(file);
            }, index * 200);
          });
        }
        break;
      }



      case 'pin': {
        const newPin = !folder.isPinned;
        CloudDataStore.setClasseurFolders(
          (storeData.classeurFolders || []).map(f => f.id === folder.id ? { ...f, isPinned: newPin } : f)
        );
        if (newPin) {
          CloudStorageAPI.addPinned(folder.id, 'classeur_folder').catch(() => {});
          showToast(`"${folder.name}" épinglé en tête !`);
        } else {
          CloudStorageAPI.removePinned(folder.id).catch(() => {});
          showToast(`"${folder.name}" désépinglé`);
        }
        break;
      }

      case 'rename': {
        const newName = window.prompt('Modifier le nom du dossier :', folder.name);
        if (newName && newName.trim() && newName.trim() !== folder.name) {
          const trimmed = newName.trim();
          CloudDataStore.renameFolder(folder.id, trimmed);
          CloudStorageAPI.renameItem(folder.id, trimmed, 'classeur_folder').catch(() => {});
          showToast(`Dossier renommé en "${trimmed}" !`);
        }
        break;
      }

      case 'share': {
        if (navigator.share) {
          navigator.share({
            title: folder.name,
            text: `Dossier StudyCloud : ${folder.name}`,
            url: window.location.href,
          }).catch(() => {});
        } else {
          try {
            navigator.clipboard?.writeText(`${window.location.origin}${window.location.pathname}#classeur-${folder.id}`);
            showToast('Lien du dossier copié dans le presse-papiers !');
          } catch {
            showToast(`Partage du dossier "${folder.name}"`);
          }
        }
        break;
      }

      case 'delete': {
        if (window.confirm(`Déplacer le dossier "${folder.name}" dans la corbeille ?`)) {
          const containedFiles = (storeData.folderFilesMap || {})[folder.id] || [];
          const trashedFolderItem: any = {
            id: folder.id,
            name: folder.name,
            category: 'classeur_folder',
            sourceCategory: 'classeur_folder',
            originalCategory: 'classeur_folder',
            source: 'Classeur',
            isFolder: true,
            isTrash: true,
            size: `${containedFiles.length} élément(s)`,
            sizeBytes: containedFiles.reduce((acc, f) => acc + parseSizeToBytes(f?.size, f?.sizeBytes), 0),
            date: folder.dateText || new Date().toLocaleDateString('fr-FR'),
            metadata: { ...folder, containedFiles },
          };
          CloudDataStore.moveToTrash(trashedFolderItem);
          CloudDataStore.removeFolder(folder.id);
          CloudStorageAPI.deleteClasseurFolder(folder.id).catch(() => {});
          invalidateCloudQueries.classeur().catch(() => {});
          invalidateCloudQueries.trash().catch(() => {});
          invalidateCloudQueries.overview().catch(() => {});
          if (openedClasseurFolderId === folder.id) {
            setOpenedClasseurFolderId(null);
          }
          showToast(`Dossier "${folder.name}" déplacé dans la corbeille 🗑️`);
        }
        break;
      }

      default:
        break;
    }
  };

  const renderFolder3DOptionsMenu = (folder: ClasseurCreatedFolder, triggerEl?: HTMLElement | null) => {
    if (activeMenuFolderId !== folder.id) return null;
    const el = triggerEl || (typeof document !== 'undefined' ? document.getElementById(`cloud-folder-trigger-${folder.id}`) : null);
    const rect = el?.getBoundingClientRect();
    const smartStyle = computeSmartMenuStyle(rect, 380, 240);

    return createPortal(
      <div 
        className="studycloud-file-menu-panel bg-[#0A0F1D] border-2 border-slate-500/90 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.98),0_0_0_1px_rgba(255,255,255,0.15)] text-slate-200 animate-in fade-in zoom-in-95 duration-150 overflow-y-auto flex flex-col"
        style={smartStyle.style}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête de menu dédié */}
        <div className="px-3 py-2 bg-slate-900 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-black text-white truncate" title={folder.name}>
              {folder.name}
            </p>
            <p className="text-[9px] font-semibold text-slate-400">
              {folder.dateText || 'Dossier 3D'} • <span className="uppercase text-amber-400">CLASSEUR</span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveMenuFolderId(null);
            }}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            title="Fermer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Options du dossier */}
        <div className="max-h-[min(380px,calc(100vh-140px))] overflow-y-auto no-scrollbar py-1 divide-y divide-white/5">
          <div className="py-1">
            <button
              type="button"
              onClick={() => handleFolderAction('open', folder)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-cyan-300 hover:bg-cyan-500/15 transition-colors cursor-pointer text-left"
            >
              <Folder className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span>Ouvrir le dossier</span>
            </button>
            <button
              type="button"
              onClick={() => handleFolderAction('download', folder)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-blue-400 hover:bg-blue-500/15 transition-colors cursor-pointer text-left"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Télécharger le dossier</span>
            </button>
          </div>

          <div className="py-1">
            <button
              type="button"
              onClick={() => handleFolderAction('pin', folder)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-purple-400 hover:bg-purple-500/15 transition-colors cursor-pointer text-left"
            >
              <Pin className={`w-3.5 h-3.5 shrink-0 rotate-45 ${folder.isPinned ? 'fill-purple-400' : ''}`} />
              <span>{folder.isPinned ? 'Désépingler' : 'Épingler en tête'}</span>
            </button>
          </div>

          <div className="py-1">
            <button
              type="button"
              onClick={() => handleFolderAction('rename', folder)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-blue-300 hover:bg-blue-500/15 transition-colors cursor-pointer text-left"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" />
              <span>Renommer</span>
            </button>
            <button
              type="button"
              onClick={() => handleFolderAction('share', folder)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-sky-400 hover:bg-sky-500/15 transition-colors cursor-pointer text-left"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>Partager</span>
            </button>
          </div>

          <div className="py-1">
            <button
              type="button"
              onClick={() => handleFolderAction('delete', folder)}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-[11px] sm:text-xs font-semibold text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Supprimer le dossier</span>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  // =========================================================================
  // CARTE DOSSIER CLASSEUR (UNIFIÉE CARRÉE 1:1)
  // =========================================================================
  const renderClasseurFolderCard = (folder: ClasseurCreatedFolder) => {
    const isFolderMenuOpen = activeMenuFolderId === folder.id;

    return (
      <div
        key={folder.id}
        onPointerEnter={() => {
          if (!storeData.loadedFolderIds?.[folder.id] && !storeData.loadingFolderIds?.[folder.id]) {
            CloudDataStore.syncFolder(folder.id).catch(() => {});
          }
        }}
        onPointerDown={() => {
          if (!storeData.loadedFolderIds?.[folder.id] && !storeData.loadingFolderIds?.[folder.id]) {
            CloudDataStore.syncFolder(folder.id).catch(() => {});
          }
        }}
        onClick={() => {
          setOpenedClasseurFolderId(folder.id);
          setActiveMenuFileId(null);
          setActiveMenuFolderId(null);
        }}
        className={`group relative ${CLOUD_CARD.squareRadius} p-2 sm:p-2.5 bg-[#0E1526]/90 hover:bg-[#141E34] border border-stone-300/60 dark:border-white/10 hover:border-orange-400/60 shadow-sm hover:shadow-md transition-all select-none cursor-pointer flex flex-col justify-between ${
          isFolderMenuOpen ? 'overflow-visible z-50 ring-2 ring-orange-400/60' : 'overflow-hidden z-10'
        }`}
        title={folder.name}
      >
        {/* Haut de carte : Badges et Bouton 3 traits */}
        <div className="flex items-center justify-between w-full z-20 relative">
          <div className="flex items-center gap-1">
            {folder.isPinned && (
              <span className="p-0.5 sm:p-1 rounded-md bg-black/80 border border-blue-400/60 shadow-sm flex items-center justify-center text-blue-400 backdrop-blur-sm" title="Épinglé">
                <Pin className="w-2.5 h-2.5 sm:w-3 sm:h-3 rotate-45" />
              </span>
            )}
          </div>

          <div
            className="relative studycloud-menu-trigger"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              id={`cloud-folder-trigger-${folder.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuFolderId(isFolderMenuOpen ? null : folder.id);
              }}
              className={`${CLOUD_CARD.menuBtn} ${
                isFolderMenuOpen
                  ? 'border-orange-400 ring-2 ring-orange-400/50 opacity-100 bg-black cursor-pointer active:scale-90'
                  : 'opacity-90 group-hover:opacity-100 hover:bg-black cursor-pointer active:scale-90'
              }`}
              title="Options du dossier (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>
            {renderFolder3DOptionsMenu(folder, document.getElementById(`cloud-folder-trigger-${folder.id}`))}
          </div>
        </div>

        {/* Le dossier 3D lui-même */}
        <div className="flex-1 flex items-center justify-center w-full min-h-0">
          <Classeur3DFolderCard folder={folder} />
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE FICHIER DANS UN DOSSIER CLASSEUR (UNIFIÉE VIA resolveUnifiedMediaKind)
  // =========================================================================
  const renderClasseurCard = (file: FileItem, index: number) => {
    const kind = resolveUnifiedMediaKind(file);
    if (kind === 'image') return renderImageCard(file, index);
    if (kind === 'video') return renderVideoCard(file, index);
    if (kind === 'audio') return renderAudioCard(file, index);
    return renderDocumentCard(file, index);
  };

  // =========================================================================
  // CARTE DOCUMENT STANDARD (UNIFIÉE CARRÉE 1:1 — IDENTIQUE AU CLASSEUR)
  // =========================================================================
  const renderDocumentCard = (doc: FileItem, index: number) => {
    const isMenuOpen = activeMenuFileId === doc.id;
    const isSelected = viewerFile?.id === doc.id;
    const theme = getDocumentTheme(doc);

    return (
      <div
        key={doc.id}
        onClick={() => {
          if (viewerFile?.id === doc.id) {
            handleCloseReader();
          } else {
            setViewerFile(doc);
          }
        }}
        className={`${CLOUD_CARD.squareRadius} ${isSelected ? '!border-sky-400' : theme.border} p-1.5 sm:p-2 flex flex-col justify-between ${theme.shadow} transition-all relative group select-none cursor-pointer ${
          isMenuOpen
            ? 'overflow-visible z-[100] ring-2 ring-amber-400 border-amber-300'
            : isSelected
            ? 'z-40 ring-2 ring-sky-400 shadow-[0_0_15px_rgba(56,189,248,0.45)] scale-[1.01] overflow-hidden'
            : 'hover:brightness-105 active:scale-98 overflow-hidden z-10'
        }`}
        style={{
          background: theme.bg
        }}
      >
        {/* Barre supérieure : Bouton 3 traits, Badges & Taille */}
        <div className="flex items-center justify-between gap-1 z-20 relative">
          <div className="flex items-center gap-1">
            <div className="relative studycloud-menu-trigger">
              <button
                type="button"
                id={`cloud-doc3-trigger-${doc.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenuFileId(prev => (prev === doc.id ? null : doc.id));
                }}
                className={`${CLOUD_CARD.menuBtn} hover:bg-black cursor-pointer active:scale-90`}
                title="Options du document (3 traits)"
              >
                <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
              </button>
              {renderOptionsMenu(doc, document.getElementById(`cloud-doc3-trigger-${doc.id}`))}
            </div>
            {doc.isPinned && (
              <span className="p-0.5 rounded bg-black/60 text-purple-300 border border-purple-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Épinglé">
                <Pin className="w-2.5 h-2.5 sm:w-3 sm:h-3 rotate-45" />
              </span>
            )}
            {doc.isFavorite && (
              <span className="p-0.5 rounded bg-black/60 text-amber-400 border border-amber-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Favori">
                <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-amber-400 text-amber-400" />
              </span>
            )}
          </div>
          <span className={CLOUD_CARD.sizeBadge}>
            {doc.size || 'DOC'}
          </span>
        </div>

        {/* Corps de carte / aperçu réel du document */}
        <div className="flex-1 w-full my-1 overflow-hidden rounded-md bg-white relative shadow-inner border border-black/15 flex flex-col justify-between pointer-events-none">
          <DocumentCardPreview doc={doc} />
        </div>

        {/* Titre unique : un seul nom en bas */}
        <div className="px-0.5 mb-0.5">
          <p className="text-[8.5px] sm:text-[10px] font-black text-white truncate drop-shadow-sm leading-tight" title={doc.name}>
            {doc.name}
          </p>
        </div>

        {/* Pied de carte : typeBadge et bouton télécharger */}
        <div className="flex items-center justify-between pt-0.5 sm:pt-1 border-t border-white/20 gap-1 relative z-10">
          <span className={`text-[6.5px] sm:text-[8px] font-black px-1 sm:px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0 border leading-none ${theme.badge}`}>
            {theme.typeBadge}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleDownloadFile(doc);
            }}
            className="p-1 sm:p-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-md border border-stone-900 shadow-xs transition-all cursor-pointer active:scale-95"
            title="Télécharger"
          >
            <Download className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
          </button>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE IMAGE (UNIFIÉE CARRÉE 1:1)
  // =========================================================================
  const renderImageCard = (img: FileItem, index: number) => {
    const isMenuOpen = activeMenuFileId === img.id;
    const isSelected = viewerFile?.id === img.id;

    return (
      <div
        key={img.id}
        onClick={() => {
          if (viewerFile?.id === img.id) {
            handleCloseReader();
          } else {
            setViewerFile(img);
          }
        }}
        className={`group relative ${CLOUD_CARD.squareRadius} bg-[#0A0E18] border transition-all duration-200 select-none cursor-pointer ${
          isSelected
            ? 'border-emerald-500 ring-2 ring-emerald-500/70 shadow-lg scale-[1.01]'
            : isMenuOpen
            ? 'border-emerald-400 ring-2 ring-emerald-400/60 shadow-lg'
            : 'border-stone-300/80 dark:border-white/10 hover:border-emerald-400/70 shadow-sm'
        } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
      >
        <div className={`absolute inset-0 ${CLOUD_CARD.innerRadius} overflow-hidden pointer-events-none`}>
          <ImageCardPreview img={img} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/15 group-hover:bg-black/5 transition-colors" />

          {/* Titre en bas avec fond gradient sombre */}
          <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/60 to-transparent">
            <p className="text-[8.5px] sm:text-[10.5px] font-bold text-white truncate drop-shadow-sm leading-tight">
              {img.name}
            </p>
          </div>
        </div>

        {/* Barre supérieure : 3 traits */}
        <div className="absolute top-1 sm:top-1.5 left-1 sm:left-1.5 z-20 flex items-center gap-1">
          <div className="relative studycloud-menu-trigger">
            <button
              type="button"
              id={`cloud-img-trigger-${img.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuFileId(prev => (prev === img.id ? null : img.id));
              }}
              className={`${CLOUD_CARD.menuBtn} cursor-pointer active:scale-90 hover:bg-black`}
              title="Options de l'image (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>
            {renderOptionsMenu(img, document.getElementById(`cloud-img-trigger-${img.id}`))}
          </div>
        </div>

        {/* Haut droit : taille */}
        <div className="absolute top-1 sm:top-1.5 right-1 sm:right-1.5 z-10">
          <span className={CLOUD_CARD.sizeBadge}>
            {img.size || 'HD'}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE VIDÉO (UNIFIÉE CARRÉE 1:1 COMPACTE)
  // =========================================================================
  const renderVideoCard = (vid: FileItem, index: number) => {
    const isMenuOpen = activeMenuFileId === vid.id;
    const isSelected = viewerFile?.id === vid.id;

    return (
      <div
        key={vid.id}
        onClick={() => {
          if (viewerFile?.id === vid.id) {
            handleCloseReader();
          } else {
            setViewerFile(vid);
          }
        }}
        className={`group relative ${CLOUD_CARD.squareRadius} bg-[#0A0E18] border transition-all duration-200 select-none cursor-pointer ${
          isSelected
            ? 'border-purple-500 ring-2 ring-purple-500/70 shadow-lg scale-[1.01]'
            : isMenuOpen
            ? 'border-purple-400 ring-2 ring-purple-400/60 shadow-lg'
            : 'border-stone-300/80 dark:border-white/10 hover:border-purple-400/70 shadow-sm'
        } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
      >
        <div className={`absolute inset-0 ${CLOUD_CARD.innerRadius} overflow-hidden pointer-events-none`}>
          <VideoCardPreview vid={vid} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/25 group-hover:bg-black/10 transition-colors" />

          {/* Bouton play blanc compact au centre */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-white/95 text-stone-950 flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform duration-200">
              <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-stone-950 translate-x-0.5" />
            </div>
          </div>

          {/* Titre en bas avec fond gradient sombre */}
          <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/60 to-transparent">
            <p className="text-[8.5px] sm:text-[10.5px] font-bold text-white truncate drop-shadow-sm leading-tight">
              {vid.name}
            </p>
          </div>
        </div>

        {/* Barre supérieure : 3 traits */}
        <div className="absolute top-1 sm:top-1.5 left-1 sm:left-1.5 z-20 flex items-center gap-1">
          <div className="relative studycloud-menu-trigger">
            <button
              type="button"
              id={`cloud-vid-trigger-${vid.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuFileId(prev => (prev === vid.id ? null : vid.id));
              }}
              className={`${CLOUD_CARD.menuBtn} cursor-pointer active:scale-90 hover:bg-black`}
              title="Options de la vidéo (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>
            {renderOptionsMenu(vid, document.getElementById(`cloud-vid-trigger-${vid.id}`))}
          </div>
        </div>

        {/* Haut droit : taille */}
        <div className="absolute top-1 sm:top-1.5 right-1 sm:right-1.5 z-10">
          <span className={CLOUD_CARD.sizeBadge}>
            {vid.size || 'HD'}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE AUDIO (UNIFIÉE CARRÉE 1:1 — IDENTIQUE AU CLASSEUR)
  // =========================================================================
  const renderAudioCard = (aud: FileItem, index: number) => {
    const isMenuOpen = activeMenuFileId === aud.id;
    const isSelected = viewerFile?.id === aud.id;
    const isPlaying = playingAudioId === aud.id;

    return (
      <div
        key={aud.id}
        onClick={() => {
          if (viewerFile?.id === aud.id) {
            handleCloseReader();
            setPlayingAudioId(null);
          } else {
            setViewerFile(aud);
            setPlayingAudioId(aud.id);
          }
        }}
        className={`group relative ${CLOUD_CARD.squareRadius} bg-gradient-to-br from-[#121929] via-[#0B0F19] to-black border transition-all shadow-sm select-none cursor-pointer ${
          isMenuOpen
            ? 'overflow-visible z-[100] ring-2 ring-amber-400 border-amber-400'
            : isSelected
            ? 'z-40 ring-2 ring-sky-400 border-sky-400 shadow-[0_0_15px_rgba(56,189,248,0.45)] scale-[1.01] overflow-hidden'
            : 'border-stone-300/80 dark:border-white/10 hover:border-amber-400/70 overflow-hidden z-10'
        }`}
      >
        <div className={`absolute inset-0 z-0 overflow-hidden ${CLOUD_CARD.innerRadius} pointer-events-none`}>
          <AudioCardPreview track={aud} className="w-full h-full object-cover opacity-45 group-hover:scale-105 group-hover:opacity-60 transition-all duration-300" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />

          {/* Badge musical ambre unifié */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center shadow-[0_6px_18px_rgba(245,158,11,0.45)] group-hover:scale-110 transition-transform duration-200 border border-white/30">
              {isPlaying ? (
                <Pause className="w-4 h-4 sm:w-5 sm:h-5 text-white fill-current" />
              ) : (
                <Music className="w-4 h-4 sm:w-5 sm:h-5 text-white drop-shadow-sm" />
              )}
            </div>
          </div>

          {/* Titre en bas sur dégradé sombre */}
          <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/65 to-transparent">
            <p className="text-[8.5px] sm:text-[10.5px] font-bold text-white truncate drop-shadow-sm leading-tight" title={aud.name}>
              {aud.name}
            </p>
            <p className="text-[7.5px] sm:text-[9px] font-semibold text-amber-300/90 truncate leading-tight">
              {aud.artist || 'Audio'}
            </p>
          </div>
        </div>

        {/* Haut gauche : 3 traits */}
        <div className="absolute top-1 sm:top-1.5 left-1 sm:left-1.5 z-20 flex items-center gap-1">
          <div className={`relative studycloud-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
            <button
              type="button"
              id={`cloud-aud-trigger-${aud.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuFileId(prev => (prev === aud.id ? null : aud.id));
              }}
              className={`${CLOUD_CARD.menuBtn} hover:bg-black cursor-pointer active:scale-90`}
              title="Options audio (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>
            {renderOptionsMenu(aud, document.getElementById(`cloud-aud-trigger-${aud.id}`))}
          </div>
        </div>

        {/* Haut droit : taille */}
        <div className="absolute top-1 sm:top-1.5 right-1 sm:right-1.5 z-10">
          <span className={CLOUD_CARD.sizeBadge}>
            {aud.size || 'MP3'}
          </span>
        </div>
      </div>
    );
  };


  const handleCloseReader = () => {
    setViewerFile(null);
    setIsViewerMaximized(false);
    resetViewerExpand();
    setViewerZoom(1);
    setViewerRotation(0);
  };

  const handleShare = (file: FileItem) => {
    handleNativeShare(file, showToast);
  };

  // Liste des fichiers ordonnée pour la navigation Précédent / Suivant
  const activeFileList = useMemo<FileItem[]>(() => {
    switch (activeTab) {
      case 'classeur':
        return openedClasseurFolderId ? classeurFolderFiles : (storeData.documents || []);
      case 'downloads':
        return filteredDownloads as FileItem[];
      case 'images':
        return filteredImages;
      case 'videos':
        return filteredVideos;
      case 'audio':
        return filteredAudio;
      case 'documents':
        return filteredDocuments;
      case 'favorites':
        return filteredFavorites;
      case 'secure-folder':
        return filteredSecure;
      case 'trash':
        return filteredTrash;
      default:
        return [];
    }
  }, [
    activeTab,
    openedClasseurFolderId,
    classeurFolderFiles,
    storeData.documents,
    filteredDownloads,
    filteredImages,
    filteredVideos,
    filteredAudio,
    filteredDocuments,
    filteredFavorites,
    filteredSecure,
    filteredTrash
  ]);

  const handleNavigateFile = (direction: 'prev' | 'next') => {
    if (!viewerFile || activeFileList.length === 0) return;
    const currentIndex = activeFileList.findIndex(f => f.id === viewerFile.id);
    if (currentIndex === -1) {
      setViewerFile(activeFileList[0]);
      return;
    }
    if (direction === 'prev') {
      const prevIndex = (currentIndex - 1 + activeFileList.length) % activeFileList.length;
      setViewerFile(activeFileList[prevIndex]);
    } else {
      const nextIndex = (currentIndex + 1) % activeFileList.length;
      setViewerFile(activeFileList[nextIndex]);
    }
  };

  const renderReader = (file: FileItem) => {
    const ext = (file.extension || '').toLowerCase();
    const name = file.name || 'Fichier';
    const isTxtNote = Boolean(
      file.isNotepad ||
      file.category === 'notes' ||
      ext === 'txt' ||
      file.name.toLowerCase().endsWith('.txt') ||
      file.type === 'text/plain'
    );
    const isVideo = file.category === 'videos' || (file as any).isVideo || ['mp4', 'webm', 'mkv', 'mov', 'avi'].includes(ext);
    const isImage = file.category === 'images' || (file as any).isImage || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp', 'ico'].includes(ext);
    const isAudio = file.category === 'audio' || (file as any).isAudio || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext);
    const isPdf = !isTxtNote && (ext === 'pdf' || (file.type && file.type.includes('pdf')) || (!isVideo && !isImage && !isAudio));

    const activeUrl = resolvedBlobUrl || file.url || file.previewUrl || (file as any).videoUrl || (file as any).audioUrl || '';

    // Si c'est une note, ouvrir la véritable page d'écriture interactive (sans PDF ni bouton horizontal)
    if (isTxtNote) {
      return (
        <div className={`w-full h-full flex flex-col bg-[#04060A] text-white overflow-hidden select-none max-md:pb-16 ${
          viewerExpandLevel >= 2
            ? 'fixed inset-0 z-50 w-screen h-screen'
            : ''
        }`}>
          {/* Barre supérieure de la page d'écriture */}
          <div className="sticky top-0 z-20 w-full bg-[#04060A]/95 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shadow-md shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 shrink-0">
                BLOC-NOTES
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white truncate max-w-[150px] sm:max-w-[220px]" title={name}>
                  {name}
                </p>
                <div className="flex items-center gap-1.5 text-[10px]">
                  {isNoteSavedIndicator ? (
                    <span className="text-emerald-400 font-semibold flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                      Enregistré
                    </span>
                  ) : (
                    <span className="text-amber-400 font-semibold flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block animate-ping" />
                      Enregistrement...
                    </span>
                  )}
                  {file.size && (
                    <span className="text-slate-400 font-medium hidden sm:inline">
                      • {file.size}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Actions de la note : Télécharger, Partager, Plein écran, Fermer */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const fullContent = (noteTitleContent ? `${noteTitleContent}\n\n` : '') + noteTextContent;
                  const blob = new Blob([fullContent], { type: 'text/plain;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = file.name.endsWith('.txt') ? file.name : `${file.name}.txt`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  showToast(`"${file.name}" téléchargé !`);
                }}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/60 hover:bg-orange-600 text-white flex items-center justify-center border border-white/10 transition-colors cursor-pointer"
                title="Télécharger la note (.txt)"
              >
                <Download className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => handleShare(file)}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/60 hover:bg-slate-800 text-white flex items-center justify-center border border-white/10 transition-colors cursor-pointer"
                title="Partager"
              >
                <Share2 className="w-3.5 h-3.5 text-blue-400" />
              </button>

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
                  (typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 ring-2 ring-blue-400/40' : 'bg-black/60 hover:bg-blue-600/80 text-white border-white/10'
                }`}
                title={(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? "Réduire la vue" : (typeof window !== 'undefined' && window.innerWidth < 768 ? "Agrandir en plein écran" : "Agrandir le document")}
              >
                {(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? <Minimize2 className="w-3.5 h-3.5 stroke-[2.2]" /> : <Maximize2 className="w-3.5 h-3.5 stroke-[2.2]" />}
              </button>

              <button
                type="button"
                onClick={handleCloseReader}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-rose-600/80 hover:bg-rose-600 text-white flex items-center justify-center border border-rose-400/40 transition-colors cursor-pointer shadow-sm active:scale-95"
                title={isViewerMaximized ? "Réduire la vue" : "Fermer la page d'écriture"}
              >
                <X className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* Corps de la page d'écriture : Titre en majuscules + Zone de texte libre */}
          <div className="flex-1 p-4 sm:p-6 overflow-hidden flex flex-col space-y-3 bg-[#070B14]/80 select-text">
            <textarea
              value={noteTitleContent}
              rows={2}
              placeholder="TITRE DE LA NOTE (EN MAJUSCULES)..."
              onChange={(e) => {
                const val = e.target.value.toUpperCase();
                const lines = val.split('\n');
                const limitedVal = lines.slice(0, 2).join('\n');
                setNoteTitleContent(limitedVal);
                setIsNoteSavedIndicator(false);
                handleUpdateNoteContent(noteTextContent, limitedVal, file.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const currentLines = noteTitleContent.split('\n');
                  if (currentLines.length >= 2) e.preventDefault();
                }
              }}
              className="w-full uppercase font-black text-sm sm:text-base md:text-lg text-cyan-300 placeholder:text-slate-500 placeholder:normal-case bg-transparent border-b border-white/10 pb-2 outline-none resize-none tracking-wide break-all [overflow-wrap:anywhere] [word-break:break-word] leading-snug selection:bg-cyan-500/30 shrink-0"
              style={{ maxHeight: '4.2rem', lineHeight: '1.4' }}
            />

            <textarea
              autoFocus
              value={noteTextContent}
              onChange={(e) => {
                const newText = e.target.value;
                setNoteTextContent(newText);
                setIsNoteSavedIndicator(false);
                handleUpdateNoteContent(newText, noteTitleContent, file.id);
              }}
              placeholder="Écrivez vos notes, cours ou réflexions ici..."
              className="w-full flex-1 bg-transparent text-slate-100 placeholder:text-slate-600 text-xs sm:text-sm md:text-base leading-relaxed resize-none outline-none font-sans no-scrollbar break-all [overflow-wrap:anywhere] [word-break:break-word] selection:bg-cyan-500/30"
            />
          </div>

          {/* Barre inférieure : Statistiques */}
          <div className="px-4 sm:px-6 py-2 bg-[#070B14] border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400 shrink-0 select-none">
            <div className="flex items-center gap-3">
              <span>{noteTextContent.length} caractères</span>
              <span>•</span>
              <span>{noteTextContent.trim() ? noteTextContent.trim().split(/\s+/).length : 0} mots</span>
              <span>•</span>
              <span>{noteTextContent.split('\n').length} lignes</span>
            </div>
            <span className="text-[10px] text-slate-500 hidden sm:inline">
              Sauvegardé automatiquement dans le dossier
            </span>
          </div>
        </div>
      );
    }

    return (
      <div className={`w-full h-full flex flex-col bg-[#04060A] text-white overflow-hidden select-none max-md:pb-16 ${
        viewerExpandLevel >= 2
          ? 'fixed inset-0 z-50 w-screen h-screen'
          : ''
      }`}>
        {/* Barre supérieure du lecteur ("l'écriture qui apparaît à droite") */}
        <div className="sticky top-0 z-20 w-full bg-[#04060A]/95 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shadow-md shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => handleNavigateFile('prev')}
              className="p-1 sm:p-1.5 rounded-full bg-black/60 hover:bg-slate-800 text-white border border-white/10 transition-colors cursor-pointer"
              title="Fichier précédent"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigateFile('next')}
              className="p-1 sm:p-1.5 rounded-full bg-black/60 hover:bg-slate-800 text-white border border-white/10 transition-colors cursor-pointer"
              title="Fichier suivant"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <div className="min-w-0 ml-1">
              <p className="text-xs sm:text-sm font-bold text-white truncate max-w-[150px] sm:max-w-[220px] md:max-w-xs" title={name}>
                {name}
              </p>
              <p className="text-[10px] text-slate-400 font-semibold truncate">
                {file.size || 'Fichier'} • <span className="uppercase text-sky-400">{file.extension || file.category || 'DOC'}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isPdf && (
              <>
                <button
                  type="button"
                  onClick={() => setViewerZoom(z => Math.max(0.5, Math.round((z - 0.2) * 10) / 10))}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/60 hover:bg-slate-800 text-white flex items-center justify-center border border-white/10 transition-colors cursor-pointer"
                  title="Zoom arrière"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>

                <span className="text-[10px] font-bold text-slate-300 w-10 text-center hidden sm:inline-block">
                  {Math.round(viewerZoom * 100)}%
                </span>

                <button
                  type="button"
                  onClick={() => setViewerZoom(z => Math.min(3, Math.round((z + 0.2) * 10) / 10))}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/60 hover:bg-slate-800 text-white flex items-center justify-center border border-white/10 transition-colors cursor-pointer"
                  title="Zoom avant"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setViewerRotation(r => (r + 90) % 360)}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/60 hover:bg-slate-800 text-white flex items-center justify-center border border-white/10 transition-colors cursor-pointer"
                  title="Faire pivoter"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {/* Bouton 3 traits remplaçant les 3 boutons pour désencombrer l'en-tête */}
            <ViewerHeaderActionsMenu
              onToggleFavorite={() => handleToggleFavorite(file)}
              isFavorite={file.isFavorite}
              onShare={() => handleShare(file)}
              onDownload={() => handleDownloadFile(file)}
              onOpenStudySpace={onOpenStudySpace ? () => onOpenStudySpace(file, 'Espace Cloud', activeFileList) : undefined}
            />

            {/* Bouton d'agrandissement de cadre (uniquement pour vidéo) */}
            {isVideo && <ViewerFitButton />}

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
                (typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 ring-2 ring-blue-400/40' : 'bg-black/60 hover:bg-blue-600/80 text-white border-white/10'
              }`}
              title={(typeof window !== 'undefined' && window.innerWidth < 768 ? viewerExpandLevel >= 2 : (isViewerMaximized || viewerExpandLevel >= 1)) ? 'Réduire la vue' : (typeof window !== 'undefined' && window.innerWidth < 768 ? "Agrandir en plein écran" : "Agrandir le document")}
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

        {/* Corps du lecteur selon le format (Images, Vidéos, Audio, Documents) */}
        <div className="flex-1 w-full h-full min-h-0 flex flex-col items-center justify-center relative overflow-hidden p-1 sm:p-2 bg-black/95">
          {isVideo ? (
            <ModernVideoPlayer
              fileId={file.id}
              src={activeUrl}
              fileName={name}
              fileSize={file.size}
              autoPlay={true}
              className="w-full h-full max-h-[calc(100vh-140px)] rounded-2xl"
            />
          ) : isImage ? (
            <ModernImageViewer
              fileId={file.id}
              r2Key={(file as any).r2Key}
              src={activeUrl}
              alt={name}
              fileName={name}
              fileSize={file.size}
              className="w-full h-full max-h-[calc(100vh-140px)] rounded-2xl"
            />
          ) : isAudio ? (
            <ModernAudioPlayer
              fileId={file.id}
              src={activeUrl}
              fileName={name}
              fileSize={file.size}
              artist={file.artist}
              autoPlay={true}
            />
          ) : (
            <ModernDocumentViewer
              fileId={file.id}
              url={activeUrl}
              fileName={name}
              fileSize={file.size}
              textContent={file.content}
              className="w-full h-full border-0 rounded-none shadow-none"
            />
          )}
        </div>
      </div>
    );
  };

  const gridColsClass = viewerFile ? CLOUD_GRID.split : CLOUD_GRID.full;
  const mediaGridColsClass = viewerFile ? CLOUD_GRID.mediaSplit : CLOUD_GRID.mediaFull;

  const activeTabItemCount = useMemo(() => {
    switch (activeTab) {
      case 'classeur':
        return openedClasseurFolderId ? classeurFolderFiles.length : filteredClasseurFolders.length;
      case 'downloads':
        return filteredDownloads.length;
      case 'images':
        return filteredImages.length;
      case 'videos':
        return filteredVideos.length;
      case 'audio':
        return filteredAudio.length;
      case 'documents':
        return filteredDocuments.length;
      case 'favorites':
        return filteredFavorites.length;
      case 'secure-folder':
        return displayedSecureFiles.length;
      case 'trash':
        return filteredTrash.length;
      default:
        return 0;
    }
  }, [
    activeTab,
    openedClasseurFolderId,
    classeurFolderFiles.length,
    filteredClasseurFolders.length,
    filteredDownloads.length,
    filteredImages.length,
    filteredVideos.length,
    filteredAudio.length,
    filteredDocuments.length,
    filteredFavorites.length,
    displayedSecureFiles.length,
    filteredTrash.length,
  ]);

  const isTabInitialLoading = useMemo(() => {
    const ld = storeData.loaded;
    switch (activeTab) {
      case 'classeur':
        if (openedClasseurFolderId) {
          const isFolderPending = Boolean(
            storeData.loadingFolderIds?.[openedClasseurFolderId] ||
            !storeData.loadedFolderIds?.[openedClasseurFolderId]
          );
          return isFolderPending && classeurFolderFiles.length === 0 && classeurSubFolders.length === 0;
        }
        return !ld?.classeur && filteredClasseurFolders.length === 0;
      case 'downloads':
        return !ld?.downloads && filteredDownloads.length === 0;
      case 'images':
        return !ld?.images && filteredImages.length === 0;
      case 'videos':
        return !ld?.videos && filteredVideos.length === 0;
      case 'audio':
        return !ld?.audio && filteredAudio.length === 0;
      case 'documents':
        return !ld?.documents && filteredDocuments.length === 0;
      case 'favorites':
        return !ld?.favorites && filteredFavorites.length === 0;
      case 'secure-folder':
        return isSecureFolderUnlocked && !ld?.secure && displayedSecureFiles.length === 0;
      case 'trash':
        return !ld?.trash && filteredTrash.length === 0;
      default:
        return false;
    }
  }, [
    activeTab,
    openedClasseurFolderId,
    storeData.loaded,
    storeData.loadingFolderIds,
    storeData.loadedFolderIds,
    classeurFolderFiles.length,
    classeurSubFolders.length,
    filteredClasseurFolders.length,
    filteredDownloads.length,
    filteredImages.length,
    filteredVideos.length,
    filteredAudio.length,
    filteredDocuments.length,
    filteredFavorites.length,
    isSecureFolderUnlocked,
    displayedSecureFiles.length,
    filteredTrash.length,
  ]);

  const {
    visibleCount,
    hasMore,
    remainingCount,
    sentinelRef,
    loadMore,
    getRevealStyle,
  } = useProgressiveGridReveal(activeTabItemCount, {
    initialBatch: 24,
    stepBatch: 24,
    resetKey: `${activeTab}|${openedClasseurFolderId || 'root'}|${searchQuery}|${secureCategoryFilter}`,
  });

  return (
    <div className={`flex-1 flex flex-col w-full min-h-screen ${CLOUD_CARD.pageSurface} text-stone-900 dark:text-slate-100 select-none animate-in fade-in duration-200`}>
      {/* =========================================================================
          1. EN-TÊTE FIXE DU MENU ESPACE CLOUD (NE BOUGE PAS LORS DU DÉFILEMENT)
          ========================================================================= */}
      <header className={`shrink-0 sticky top-0 z-30 w-full bg-white/95 dark:bg-[#0B101B]/95 backdrop-blur-md px-2 sm:px-6 md:px-10 lg:px-12 py-2 sm:py-3 ${CLOUD_CARD.headerBorder} shadow-xs ${(isViewerMaximized && viewerFile) ? 'hidden' : (viewerFile ? 'hidden md:block' : '')}`}>
        <div className="w-full flex items-center justify-between gap-1.5 sm:gap-4">
          {/* GAUCHE : Bouton Retour rond, Icône Nuage cyan et Titre Espace Cloud */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isViewerMaximized || viewerExpandLevel >= 1) {
                  setIsViewerMaximized(false);
                  resetViewerExpand();
                } else if (viewerFile) {
                  handleCloseReader();
                } else {
                  resetViewerExpand();
                  onBack();
                }
              }}
              className="p-1.5 sm:p-2.5 rounded-full bg-[#182032] hover:bg-[#222c44] text-white border border-stone-700/50 transition-all cursor-pointer active:scale-95 shadow-sm"
              title="Retour au gestionnaire de fichiers"
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.2]" />
            </button>

            <div className="hidden sm:block">
              <h1 className="text-xs sm:text-sm md:text-base font-black text-stone-900 dark:text-white leading-tight">
                Espace Cloud
              </h1>
              <p className="text-[10px] sm:text-[11px] font-semibold text-stone-500 dark:text-slate-400 leading-tight">
                StudyCloud
              </p>
            </div>
          </div>

          {/* DROITE : Barre de recherche intégrée "Rechercher dans Espace..." */}
          <div className="flex items-center gap-1.5 sm:gap-2 max-w-xs sm:max-w-md w-full justify-end min-w-0">
            <div className="relative w-full min-w-0 max-w-[260px] sm:max-w-[320px]">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher dans Espace..."
                className="w-full min-w-0 pl-8 sm:pl-9 pr-7 sm:pr-8 py-1 sm:py-2 text-[11px] sm:text-sm rounded-full bg-[#04060A] text-white placeholder-slate-400 border border-stone-700/50 focus:border-cyan-400/80 focus:ring-1 focus:ring-cyan-400/50 outline-none transition-all shadow-inner"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 sm:right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5 rounded-full"
                >
                  <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
              )}
            </div>

            {onToggleFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="flex items-center justify-center w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-[#04060A] hover:bg-[#0A0E18] text-white border border-stone-700/50 transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm"
                title={isFullscreen ? "Quitter le plein écran" : "Plein écran complet"}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* =========================================================================
          2. CARROUSEL HORIZONTAL DES CATÉGORIES & COLLECTIONS
          ========================================================================= */}
      <section className={`shrink-0 w-full bg-white/90 dark:bg-[#0B101B]/90 ${CLOUD_CARD.headerBorder} px-2 sm:px-6 md:px-10 lg:px-12 py-2 sm:py-2.5 select-none z-20`}>
        <div className="relative flex items-center group">
          {/* Flèche gauche pour défilement rapide sur grand écran */}
          <button
            type="button"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: -260, behavior: 'smooth' })}
            className="hidden md:flex absolute left-0 z-30 w-7 h-7 rounded-full bg-stone-800 hover:bg-stone-900 text-white items-center justify-center border border-stone-700 shadow-lg opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer -translate-x-1"
            title="Défiler vers la gauche"
          >
            <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
          </button>

          {/* Conteneur défilant et glissable avec la souris / tactile */}
          <div
            ref={tabsScrollRef}
            onMouseDown={handleTabsMouseDown}
            onMouseMove={handleTabsMouseMove}
            onMouseUp={handleTabsMouseUp}
            onMouseLeave={handleTabsMouseUp}
            onWheel={(e) => {
              if (tabsScrollRef.current && e.deltaY !== 0) {
                tabsScrollRef.current.scrollLeft += e.deltaY;
              }
            }}
            className="w-full overflow-x-auto no-scrollbar scroll-smooth flex items-center gap-2 sm:gap-2.5 py-1 px-1 cursor-grab active:cursor-grabbing"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            {navTabs.map((item) => {
              const isSelected = activeTab === item.id;
              const Icon = item.icon;

              // Onglet Classeur avec dégradé terracotta authentique
              if (item.id === 'classeur') {
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab('classeur');
                      setActiveMenuFileId(null);
                      setViewerFile(null);
                      setIsViewerMaximized(false);
                    }}
                    className={`group relative flex items-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl transition-all duration-200 cursor-pointer active:scale-95 shrink-0 ${
                      isSelected
                        ? 'bg-gradient-to-r from-[#C25416] via-[#B8480C] to-[#A03D07] text-white border border-orange-300 ring-2 ring-orange-400/60 shadow-[0_4px_22px_rgba(184,72,12,0.65)] scale-[1.02]'
                        : 'bg-[#182032] hover:bg-[#222c44] text-white border border-stone-700/50 hover:border-orange-400/40 opacity-90 hover:opacity-100'
                    }`}
                    title="Classeur d'études"
                  >
                    <div className="p-1 sm:p-1.5 rounded-lg sm:rounded-xl bg-black/40 border border-white/20 shrink-0">
                      <FolderArchive className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-400 stroke-[2.2]" />
                    </div>
                    <div className="text-left">
                      <span className="text-[11px] sm:text-xs font-black text-white tracking-wide block leading-tight">
                        Classeur
                      </span>
                      <span className="text-[9px] sm:text-[10px] text-orange-200 font-bold block leading-tight">
                        {item.countBadge}
                      </span>
                    </div>
                  </button>
                );
              }

              // Autres onglets (Téléchargements, Images, Vidéos, Audio, Documents, etc.)
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setActiveMenuFileId(null);
                    setViewerFile(null);
                    setIsViewerMaximized(false);
                  }}
                  className={`shrink-0 flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl transition-all duration-200 cursor-pointer select-none active:scale-95 border ${
                    isSelected
                      ? 'bg-[#0E1726] border-sky-400 text-white ring-2 ring-sky-400/80 shadow-[0_0_15px_rgba(56,189,248,0.35)] scale-[1.02]'
                      : 'bg-[#182032] hover:bg-[#222c44] border-stone-700/50 text-white hover:border-stone-500 shadow-sm'
                  }`}
                  title={item.name}
                >
                  <div className={`p-1 sm:p-1.5 rounded-lg sm:rounded-xl bg-black/50 border border-white/10 ${item.color} shrink-0`}>
                    <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                  </div>
                  <div className="text-left">
                    <span className="text-[11px] sm:text-xs font-bold text-white tracking-wide block leading-tight">
                      {item.name}
                    </span>
                    <span className="text-[9px] sm:text-[10px] text-slate-300 font-medium block leading-tight">
                      {item.countBadge}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Flèche droite pour défilement rapide sur grand écran */}
          <button
            type="button"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: 260, behavior: 'smooth' })}
            className="hidden md:flex absolute right-0 z-30 w-7 h-7 rounded-full bg-stone-800 hover:bg-stone-900 text-white items-center justify-center border border-stone-700 shadow-lg opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer translate-x-1"
            title="Défiler vers la droite"
          >
            <ChevronRight className="w-4 h-4 stroke-[2.2]" />
          </button>
        </div>
      </section>

      {/* =========================================================================
          3. DISPOSITION SPLIT-SCREEN : LISTE À GAUCHE & LECTEUR À DROITE
          ========================================================================= */}
      <div className={`flex-1 flex flex-col md:flex-row w-full overflow-hidden relative ${viewerFile ? 'h-full flex-1 min-h-0 max-md:bg-[#04060A] overscroll-none' : 'min-h-[calc(100vh-140px)]'}`}>
        {/* PANNEAU DE GAUCHE : CONTENU DYNAMIQUE SELON L'ONGLET */}
        <main className={`overflow-y-auto px-2.5 sm:px-6 py-4 pb-32 ${CLOUD_CARD.pageSurface} ${
          ((isViewerMaximized || viewerExpandLevel >= 1) && viewerFile)
            ? 'hidden'
            : viewerFile
              ? 'hidden md:block md:w-5/12 lg:w-5/12 xl:w-5/12 border-0 md:border-r border-stone-200/90 dark:border-white/10'
              : 'w-full md:px-10 lg:px-12'
        }`}>
          <CloudTopLoaderBar active={Boolean(storeData.isSyncing && !isTabInitialLoading)} colorClass="bg-cyan-400" />

          {/* ONGLET 1 : CLASSEUR — miroir fidèle du vrai menu Classeur */}
          {activeTab === 'classeur' && (
            <div className="space-y-4 animate-in fade-in duration-200">

              {/* Fil d'Ariane / breadcrumb quand un dossier est ouvert */}
              <div className={`flex items-center gap-2 flex-wrap ${CLOUD_CARD.sectionDivider}`}>
                <button
                  type="button"
                  onClick={() => {
                    setOpenedClasseurFolderId(null);
                    setViewerFile(null);
                    setIsViewerMaximized(false);
                  }}
                  className={`text-xs font-bold transition-colors ${
                    openedClasseurFolderId
                      ? 'text-orange-600 dark:text-orange-400 hover:text-orange-700 cursor-pointer'
                      : 'text-stone-700 dark:text-slate-200 cursor-default'
                  }`}
                >
                  Classeur
                </button>
                {parentFolder && (
                  <>
                    <BreadcrumbChevron className="w-3.5 h-3.5 text-stone-400" />
                    <button
                      type="button"
                      onClick={() => {
                        setOpenedClasseurFolderId(parentFolder.id);
                        setViewerFile(null);
                        setIsViewerMaximized(false);
                      }}
                      className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:text-orange-700 cursor-pointer"
                    >
                      {parentFolder.name}
                    </button>
                  </>
                )}
                {openedFolder && (
                  <>
                    <BreadcrumbChevron className="w-3.5 h-3.5 text-stone-400" />
                    <span
                      className="text-xs font-black px-2 py-0.5 rounded-lg border"
                      style={{
                        color: openedFolder.primaryColor,
                        borderColor: `${openedFolder.primaryColor}50`,
                        backgroundColor: `${openedFolder.primaryColor}18`
                      }}
                    >
                      {openedFolder.name}
                    </span>
                  </>
                )}

                <span className="ml-auto text-xs font-medium text-stone-500 dark:text-slate-400">
                  {openedClasseurFolderId
                    ? `${classeurFolderFiles.length + classeurSubFolders.length} élément${(classeurFolderFiles.length + classeurSubFolders.length) > 1 ? 's' : ''}`
                    : classeurRootFolders.length > 0
                      ? `${classeurRootFolders.length} dossier${classeurRootFolders.length > 1 ? 's' : ''}`
                      : ''}
                  {searchQuery && ` • "${searchQuery}"`}
                </span>
              </div>

              {/* VUE RACINE : liste des dossiers */}
              {!openedClasseurFolderId && (
                isTabInitialLoading ? (
                  <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
                ) : filteredClasseurFolders.length === 0 ? (
                  <div className="py-24 text-center text-stone-500 dark:text-slate-400 space-y-3">
                    <FolderArchive className="w-16 h-16 mx-auto text-stone-400 opacity-60" />
                    <p className="text-sm font-bold text-stone-800 dark:text-white">
                      {searchQuery ? 'Aucun dossier trouvé' : 'Le classeur est vide'}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-slate-400">
                      {searchQuery
                        ? `Aucun résultat pour "${searchQuery}"`
                        : 'Créez des dossiers dans le menu Classeur pour les voir ici'}
                    </p>
                  </div>
                ) : (
                  <div className={`${gridColsClass} items-start transition-all duration-200 w-full`}>
                    {filteredClasseurFolders.slice(0, visibleCount).map((folder, idx) => (
                      <div key={folder.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                        {renderClasseurFolderCard(folder)}
                      </div>
                    ))}
                  </div>
                )
              )}

              {/* VUE DOSSIER OUVERT : sous-dossiers + fichiers */}
              {openedClasseurFolderId && (
                isTabInitialLoading ? (
                  <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
                ) : (
                <div className="space-y-6">
                  {/* Sous-dossiers */}
                  {classeurSubFolders.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold text-stone-700 dark:text-slate-300 uppercase tracking-wider">Sous-dossiers</p>
                      <div className={`${gridColsClass} items-start transition-all duration-200 w-full`}>
                        {classeurSubFolders.map((f, idx) => (
                          <div key={f.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                            {renderClasseurFolderCard(f)}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Fichiers dans ce dossier */}
                  {classeurFolderFiles.length > 0 ? (
                    <div className="space-y-2">
                      {classeurSubFolders.length > 0 && (
                        <p className="text-[11px] font-bold text-stone-700 dark:text-slate-300 uppercase tracking-wider">Fichiers</p>
                      )}
                      <div className={`${gridColsClass} items-start transition-all duration-200 w-full`}>
                        {classeurFolderFiles.slice(0, visibleCount).map((doc, idx) => (
                          <div key={doc.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                            {renderClasseurCard(doc, idx)}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : classeurSubFolders.length === 0 ? (
                    <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                      <FileText className="w-12 h-12 mx-auto text-stone-400" />
                      <p className="text-sm font-bold text-stone-800 dark:text-white">Ce dossier est vide</p>
                      <p className="text-xs text-stone-500 dark:text-slate-400">Déplacez des documents ici depuis le menu Documents</p>
                    </div>
                  ) : null}
                </div>
                )
              )}
            </div>
          )}

          {/* ONGLET 2 : TÉLÉCHARGEMENTS */}
          {activeTab === 'downloads' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider}`}>
                <span className="text-xs sm:text-sm font-bold text-stone-700 dark:text-slate-300">
                  {filteredDownloads.length} fichier{filteredDownloads.length > 1 ? 's' : ''} téléchargé{filteredDownloads.length > 1 ? 's' : ''}
                </span>
              </div>

              {isTabInitialLoading ? (
                <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
              ) : filteredDownloads.length === 0 ? (
                <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                  <Download className="w-12 h-12 mx-auto text-stone-400" />
                  <p className="text-sm font-bold text-stone-800 dark:text-white">Aucun fichier téléchargé pour le moment</p>
                </div>
              ) : (
                <div className={`${gridColsClass} items-start`}>
                  {filteredDownloads.slice(0, visibleCount).map((doc: any, idx) => (
                    <div key={doc.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                      {renderClasseurCard(doc, idx)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ONGLET 3 : IMAGES */}
          {activeTab === 'images' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider}`}>
                <span className="text-xs sm:text-sm font-bold text-stone-700 dark:text-slate-300">
                  {filteredImages.length} image{filteredImages.length > 1 ? 's' : ''} dans l'espace cloud
                </span>
              </div>

              {isTabInitialLoading ? (
                <SkeletonCardGrid count={12} gridClassName={mediaGridColsClass} />
              ) : filteredImages.length === 0 ? (
                <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                  <ImageIcon className="w-12 h-12 mx-auto text-stone-400" />
                  <p className="text-sm font-bold text-stone-800 dark:text-white">Aucune image stockée pour le moment</p>
                </div>
              ) : (
                <div className={`${mediaGridColsClass} items-start`}>
                  {filteredImages.slice(0, visibleCount).map((img, idx) => (
                    <div key={img.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                      {renderImageCard(img, idx)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ONGLET 4 : VIDÉOS */}
          {activeTab === 'videos' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider}`}>
                <span className="text-xs sm:text-sm font-bold text-stone-700 dark:text-slate-300">
                  {filteredVideos.length} vidéo{filteredVideos.length > 1 ? 's' : ''} dans l'espace cloud
                </span>
              </div>

              {isTabInitialLoading ? (
                <SkeletonCardGrid count={12} gridClassName={mediaGridColsClass} />
              ) : filteredVideos.length === 0 ? (
                <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                  <Film className="w-12 h-12 mx-auto text-stone-400" />
                  <p className="text-sm font-bold text-stone-800 dark:text-white">Aucune vidéo enregistrée pour le moment</p>
                </div>
              ) : (
                <div className={`${mediaGridColsClass} items-start`}>
                  {filteredVideos.slice(0, visibleCount).map((vid, idx) => (
                    <div key={vid.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                      {renderVideoCard(vid, idx)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ONGLET 5 : AUDIO */}
          {activeTab === 'audio' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider}`}>
                <span className="text-xs sm:text-sm font-bold text-stone-700 dark:text-slate-300">
                  {filteredAudio.length} piste{filteredAudio.length > 1 ? 's' : ''} audio dans l'espace cloud
                </span>
              </div>

              {isTabInitialLoading ? (
                <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
              ) : filteredAudio.length === 0 ? (
                <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                  <Music className="w-12 h-12 mx-auto text-stone-400" />
                  <p className="text-sm font-bold text-stone-800 dark:text-white">Aucune piste audio enregistrée pour le moment</p>
                </div>
              ) : (
                <div className={`${gridColsClass} items-start`}>
                  {filteredAudio.slice(0, visibleCount).map((aud, idx) => (
                    <div key={aud.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                      {renderAudioCard(aud, idx)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ONGLET 6 : DOCUMENTS */}
          {activeTab === 'documents' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider}`}>
                <span className="text-xs sm:text-sm font-bold text-stone-700 dark:text-slate-300">
                  {filteredDocuments.length} document{filteredDocuments.length > 1 ? 's' : ''} dans l'espace cloud
                </span>
              </div>

              {isTabInitialLoading ? (
                <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
              ) : filteredDocuments.length === 0 ? (
                <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                  <FileText className="w-12 h-12 mx-auto text-stone-400" />
                  <p className="text-sm font-bold text-stone-800 dark:text-white">Aucun document publié pour le moment</p>
                </div>
              ) : (
                <div className={`${gridColsClass} items-start`}>
                  {filteredDocuments.slice(0, visibleCount).map((doc, idx) => (
                    <div key={doc.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                      {renderDocumentCard(doc, idx)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ONGLET 7 : APPLICATIONS */}
          {activeTab === 'apps' && (
            <div className="min-h-[460px] flex flex-col items-center justify-center text-center px-4 py-20 animate-in fade-in duration-200">
              <div className="max-w-lg mx-auto space-y-4">
                <h3 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-white tracking-tight">
                  Ce menu n'est pas disponible pour le moment
                </h3>
                <p className="text-xs sm:text-sm text-stone-600 dark:text-slate-300 leading-relaxed font-normal">
                  L'accès aux applications et aux outils intégrés est temporairement suspendu pour des travaux d'optimisation et de maintenance technique.
                </p>
                <p className="text-xs text-stone-500 dark:text-slate-400 font-medium">
                  Ce service sera prochainement réactivé. Nous vous remercions pour votre compréhension.
                </p>
              </div>
            </div>
          )}

          {/* ONGLET 8 : FAVORIS */}
          {activeTab === 'favorites' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider}`}>
                <span className="text-xs sm:text-sm font-bold text-stone-700 dark:text-slate-300">
                  {filteredFavorites.length} fichier{filteredFavorites.length > 1 ? 's' : ''} favori{filteredFavorites.length > 1 ? 's' : ''}
                </span>
              </div>

              {isTabInitialLoading ? (
                <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
              ) : filteredFavorites.length === 0 ? (
                <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                  <Star className="w-12 h-12 mx-auto text-stone-400" />
                  <p className="text-sm font-bold text-stone-800 dark:text-white">Aucun fichier favori pour le moment</p>
                  <p className="text-xs text-stone-500 dark:text-slate-400">Ajoutez des fichiers en favoris avec le menu 3 traits</p>
                </div>
              ) : (
                <div className={`${gridColsClass} items-start`}>
                  {filteredFavorites.slice(0, visibleCount).map((file, idx) => (
                    <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                      {renderClasseurCard(file, idx)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ONGLET 9 : DOSSIER SÉCURISÉ (REFLET STRICT DU VRAI MENU SÉCURISÉ) */}
          {activeTab === 'secure-folder' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              {!isSecureFolderUnlocked ? (
                <div className="w-full overflow-y-auto flex flex-col items-center justify-start sm:justify-center p-3 sm:p-4 pt-4 sm:pt-8 pb-80 sm:pb-8">
                  <div className="w-full max-w-md p-5 sm:p-8 rounded-3xl bg-[#090D16] border border-amber-500/30 shadow-[0_20px_60px_rgba(0,0,0,0.8),0_0_40px_rgba(245,158,11,0.15)] flex flex-col items-center text-center animate-in zoom-in-95 duration-200">
                    <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-amber-500/25 via-amber-600/15 to-transparent border border-amber-500/40 text-amber-400 flex items-center justify-center mb-3 sm:mb-5 shadow-[0_0_25px_rgba(245,158,11,0.25)]">
                      <Lock className="w-7 h-7 sm:w-10 sm:h-10 stroke-[2.2]" />
                    </div>

                    <h3 className="text-base sm:text-xl font-black text-white tracking-tight">
                      {hasServerPin === false ? "Définir votre code de sécurité" : "Dossier Sécurisé Verrouillé"}
                    </h3>

                    <p className="text-xs sm:text-sm text-slate-400 mt-1.5 sm:mt-2 max-w-xs leading-relaxed">
                      {hasServerPin === false
                        ? "Pour sécuriser vos fichiers, définissez un code secret. Le code doit comporter plus de 4 caractères."
                        : "Veuillez saisir votre code secret pour accéder à vos fichiers protégés."}
                    </p>

                    <form onSubmit={handleUnlockSecureFolder} className="w-full mt-4 sm:mt-6 space-y-3 sm:space-y-4">
                      <div className="w-full text-left">
                        <label className="text-[11px] font-bold text-slate-300 block mb-1">
                          {hasServerPin === false ? "Nouveau code (au moins 4 caractères)" : "Code secret"}
                        </label>
                        <div className="relative flex items-center">
                          <input
                            type={showPassword ? "text" : "password"}
                            value={securePinInput}
                            onChange={(e) => {
                              setSecurePinInput(e.target.value);
                              setSecurePinError(null);
                            }}
                            onFocus={(e) => {
                              const target = e.target;
                              setTimeout(() => {
                                target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }, 200);
                            }}
                            placeholder={hasServerPin === false ? "Au moins 4 caractères..." : "Entrez votre code..."}
                            autoFocus
                            className="w-full px-4 py-2.5 sm:py-3 rounded-xl bg-black/60 border border-white/15 text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30 text-sm tracking-wider pr-10"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
                            title={showPassword ? "Masquer le code" : "Afficher le code"}
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      {hasServerPin === false && (
                        <div className="w-full text-left">
                          <label className="text-[11px] font-bold text-slate-300 block mb-1">
                            Confirmer le code
                          </label>
                          <div className="relative flex items-center">
                            <input
                              type={showPassword ? "text" : "password"}
                              value={securePinConfirmInput}
                              onChange={(e) => {
                                setSecurePinConfirmInput(e.target.value);
                                setSecurePinError(null);
                              }}
                              onFocus={(e) => {
                                const target = e.target;
                                setTimeout(() => {
                                  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }, 200);
                              }}
                              placeholder="Retapez le code..."
                              className="w-full px-4 py-2.5 sm:py-3 rounded-xl bg-black/60 border border-white/15 text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30 text-sm tracking-wider"
                            />
                          </div>
                        </div>
                      )}

                      {securePinError && (
                        <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold text-left">
                          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                          <span>{securePinError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmittingPin}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 via-amber-600 to-orange-600 hover:from-amber-400 hover:via-amber-500 hover:to-orange-500 disabled:opacity-50 text-black font-black text-xs sm:text-sm tracking-wide shadow-[0_4px_20px_rgba(245,158,11,0.4)] transition-all active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                      >
                        <Lock className="w-4 h-4" />
                        <span>{isSubmittingPin ? "Vérification..." : (hasServerPin === false ? "Enregistrer et déverrouiller" : "Déverrouiller le dossier")}</span>
                      </button>
                    </form>
                  </div>
                </div>
              ) : (
                <>
                  {/* Barre supérieure : Filtres de catégorie & Compteur */}
                  <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${CLOUD_CARD.sectionDivider}`}>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                      {[
                        { id: 'all' as const, label: 'Tous', count: secureCounts.all, icon: Layers },
                        { id: 'documents' as const, label: 'Documents', count: secureCounts.documents, icon: FileText },
                        { id: 'images' as const, label: 'Images', count: secureCounts.images, icon: ImageIcon },
                        { id: 'videos' as const, label: 'Vidéos', count: secureCounts.videos, icon: Film },
                        { id: 'audio' as const, label: 'Audio', count: secureCounts.audio, icon: Music },
                        { id: 'classeur' as const, label: 'Classeur', count: secureCounts.classeur, icon: FolderArchive },
                      ].map((cat) => {
                        const Icon = cat.icon;
                        const isCatSelected = secureCategoryFilter === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setSecureCategoryFilter(cat.id)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs transition-all cursor-pointer shrink-0 border ${
                              isCatSelected
                                ? 'bg-amber-500 text-stone-950 border-amber-400 shadow-sm'
                                : 'bg-[#182032] text-stone-300 border-white/10 hover:border-amber-400/50 hover:text-white'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{cat.label}</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black leading-none ${
                              isCatSelected ? 'bg-stone-950/20 text-stone-950' : 'bg-black/40 text-stone-400'
                            }`}>
                              {cat.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <span className="text-xs sm:text-sm font-bold text-stone-600 dark:text-slate-400 shrink-0">
                      {displayedSecureFiles.length} fichier{displayedSecureFiles.length > 1 ? 's' : ''} protégé{displayedSecureFiles.length > 1 ? 's' : ''}
                    </span>
                  </div>

                  {isTabInitialLoading ? (
                    <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
                  ) : displayedSecureFiles.length === 0 ? (
                    <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                      <Lock className="w-12 h-12 mx-auto text-amber-400/50" />
                      <p className="text-sm font-bold text-stone-800 dark:text-white">
                        {secureCategoryFilter === 'all'
                          ? 'Dossier sécurisé vide'
                          : `Aucun fichier ${secureCategoryFilter} dans le dossier sécurisé`}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-slate-400">Déplacez des fichiers confidentiels ici avec le menu 3 traits</p>
                    </div>
                  ) : (
                    <div className={`${gridColsClass} items-start`}>
                      {displayedSecureFiles.slice(0, visibleCount).map((file, idx) => (
                        <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                          {renderClasseurCard(file, idx)}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ONGLET 10 : CORBEILLE */}
          {activeTab === 'trash' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className={`flex items-center justify-between ${CLOUD_CARD.sectionDivider}`}>
                <span className="text-xs sm:text-sm font-bold text-stone-600 dark:text-slate-400">
                  {filteredTrash.length} élément{filteredTrash.length > 1 ? 's' : ''} dans la corbeille
                </span>
              </div>

              {isTabInitialLoading ? (
                <SkeletonCardGrid count={12} gridClassName={gridColsClass} />
              ) : filteredTrash.length === 0 ? (
                <div className="py-20 text-center text-stone-500 dark:text-slate-400 space-y-2">
                  <Trash2 className="w-12 h-12 mx-auto text-stone-400 dark:text-slate-600" />
                  <p className="text-sm font-bold text-stone-800 dark:text-white">La corbeille est vide</p>
                </div>
              ) : (
                <div className={`${gridColsClass} items-start`}>
                  {filteredTrash.slice(0, visibleCount).map((file, idx) => (
                    <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                      {renderClasseurCard(file, idx)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {hasMore && !isTabInitialLoading && (
            <div ref={sentinelRef} className="pt-6 pb-10 flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                className="px-5 py-2 rounded-full bg-[#182032] hover:bg-[#222c44] text-cyan-300 border border-cyan-500/40 text-xs font-bold transition-all cursor-pointer shadow-lg active:scale-95"
              >
                Afficher la suite ({remainingCount} restants)
              </button>
            </div>
          )}
        </main>

        {/* =========================================================================
            PANNEAU DE DROITE : LECTEUR / VISIONNEUSE DÉDIÉE (SPLIT SCREEN)
            ========================================================================= */}
        {viewerFile && (
          <div className={`flex flex-col bg-[#04060A] text-white animate-in fade-in duration-150 ${
            viewerExpandLevel >= 2
              ? 'fixed inset-0 z-50 w-screen h-screen'
              : (isViewerMaximized || viewerExpandLevel >= 1)
                ? 'w-full flex-1 h-full min-h-0'
                : 'w-full flex-1 h-full min-h-0 md:w-7/12 lg:w-7/12 xl:w-7/12 border-0 md:border-l border-white/10'
          } ${(!isViewerMaximized && viewerExpandLevel < 1) ? 'md:w-7/12 md:border-l' : ''}`}>
            {renderReader(viewerFile)}
          </div>
        )}
      </div>

      {/* =========================================================================
          MODALE DE RENOMMAGE DU FICHIER
          ========================================================================= */}
      {renamingFile && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-[#0F172A] border border-white/20 rounded-3xl p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-black text-white">Renommer le fichier</h3>
            <input
              type="text"
              value={renameInputValue}
              onChange={(e) => setRenameInputValue(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-black/60 border border-white/20 text-white text-sm focus:border-cyan-400 outline-none"
              autoFocus
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRenamingFile(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white transition-colors"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmRename}
                className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-black transition-colors"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODALE DÉTAILS & PROPRIÉTÉS
          ========================================================================= */}
      {detailsFile && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-[#0F172A] border border-white/20 rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-base font-black text-white">Propriétés du fichier</h3>
              <button
                type="button"
                onClick={() => setDetailsFile(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1 border-b border-white/5">
                <span className="text-slate-400">Nom :</span>
                <span className="font-bold text-white truncate max-w-[240px]">{detailsFile.name}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span className="text-slate-400">Taille :</span>
                <span className="font-bold text-white">{detailsFile.size}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span className="text-slate-400">Format :</span>
                <span className="font-bold text-orange-400 uppercase">{detailsFile.extension || detailsFile.category || 'DOC'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span className="text-slate-400">Emplacement :</span>
                <span className="font-bold text-cyan-400">{detailsFile.source || 'Espace Cloud StudyCloud'}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-400">Date :</span>
                <span className="font-bold text-white">{detailsFile.date || "Aujourd'hui"}</span>
              </div>
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setDetailsFile(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          NOTIFICATION TOAST FLOTTANTE
          ========================================================================= */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-black/90 border border-white/20 shadow-2xl text-white text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};
