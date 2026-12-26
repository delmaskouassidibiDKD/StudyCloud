import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useBackHandler } from '../services/backNavigation';
import { createPortal } from 'react-dom';
import { computeSmartMenuStyle, useSmartContextMenuClose } from '../hooks/useContextMenuPosition';
import {
  ArrowLeft,
  Search,
  X,
  Trash2,
  RotateCcw,
  AlertTriangle,
  FileText,
  Image as ImageIcon,
  Film,
  Music,
  FolderArchive,
  Check,
  CheckSquare,
  Square,
  Menu,
  Play,
  FileEdit,
  Eye,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  Copy
} from 'lucide-react';
import { CloudStorageAPI } from '../services/cloudStorageService';
import {
  CloudDataStore,
  unmarkItemDeleted,
  markItemDeleted,
  isTrashItemPermanentlyDeleted,
  markTrashItemPermanentlyDeleted,
  unmarkTrashItemPermanentlyDeleted
} from '../services/cloudDataStore';
import { LocalSyncReplication } from '../services/localSyncReplication';
import { useTrashFiles } from '../hooks/useCloudQueries';
import { invalidateCloudQueries, queryClient, QUERY_KEYS } from '../services/queryClient';
import { deleteFileBlob } from '../services/localFileStorage';
import { FileItem } from './Page1FilesMenuView';
import { AudioCardPreview } from './AudioCardPreview';
import { DocumentCardPreview } from './DocumentCardPreview';
import { ImageCardPreview } from './ImageCardPreview';
import { VideoCardPreview } from './VideoCardPreview';
import { SkeletonCardGrid, CloudTopLoaderBar } from './SkeletonWave';
import { useProgressiveGridReveal } from '../hooks/useProgressiveGridReveal';
import { Classeur3DFolderCard, TxtDocumentSVG } from './Folder3DModels';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { ViewerFitButton } from './ViewerFitButton';
import { useViewerExpandLevel, setViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';
import { ModernAudioPlayer } from './ModernAudioPlayer';
import { ModernDocumentViewer } from './ModernDocumentViewer';
import { ModernImageViewer } from './ModernImageViewer';
import { ModernVideoPlayer } from './ModernVideoPlayer';
import { ViewerHeaderActionsMenu } from './ViewerHeaderActionsMenu';
import { HeaderMenuControls, applyFileSorting, type SortOption, parseSizeToBytes } from './HeaderMenuControls';

import { getDocumentTheme, resolveUnifiedMediaKind, resolveRealFileUrl, CLOUD_GRID, CLOUD_CARD } from '../utils/fileTypeTheme';

interface TrashMenuViewProps {
  onBack: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const TrashMenuView: React.FC<TrashMenuViewProps> = ({
  onBack,
  isFullscreen = false,
  onToggleFullscreen
}) => {
  const { data: serverTrash, isLoading: isTrashQueryLoading, isFetching: isTrashFetching } = useTrashFiles();
  const [trashList, setTrashList] = useState<FileItem[]>(() => {
    return CloudDataStore.getState().trash || [];
  });
  const [loading, setLoading] = useState(() => {
    const state = CloudDataStore.getState();
    return !(state.loaded.trash || (state.trash && state.trash.length > 0));
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('recent');
  const [activeFilter, setActiveFilter] = useState<'all' | 'audio' | 'documents' | 'images' | 'videos' | 'classeur'>('all');

  // Lecteur / visualiseur actif sur le panneau droit (split screen comme dans les autres menus)
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);
  const [isViewerMaximized, setIsViewerMaximized] = useState(false);
  const viewerExpandLevel = useViewerExpandLevel();

  // UN SEUL menu 3-traits actif à la fois (ferme automatiquement tout autre menu)
  const [activeMenuFileId, setActiveMenuFileId] = useState<string | null>(null);

  // Mode sélection
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const deletedTrashIdsRef = useRef<Set<string>>(new Set());

  // Modale de confirmation "Vider la corbeille"
  const [isConfirmEmptyOpen, setIsConfirmEmptyOpen] = useState(false);
  useBackHandler(Boolean(selectedFile), () => setSelectedFile(null), 'trash-viewer');
  useBackHandler(isConfirmEmptyOpen, () => setIsConfirmEmptyOpen(false), 'trash-confirm-empty');
  useBackHandler(isSelectionMode, () => { setIsSelectionMode(false); setSelectedIds([]); }, 'trash-selection');
  const [isProcessing, setIsProcessing] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Fermeture intelligente du menu 3 traits (clic extérieur, défilement, Escape)
  useSmartContextMenuClose(
    Boolean(activeMenuFileId),
    () => setActiveMenuFileId(null),
    '.studycloud-trash-menu-panel',
    '.studycloud-trash-menu-trigger',
  );

  // Réinitialiser le mode plein écran à la sortie
  useEffect(() => {
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Écoute de la touche Échap pour fermer le lecteur ou réduire le plein écran à paliers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewerExpandLevel > 1) {
          setViewerExpandLevel((viewerExpandLevel - 1) as any);
        } else if (isViewerMaximized || viewerExpandLevel === 1) {
          setIsViewerMaximized(false);
          resetViewerExpand();
        } else if (selectedFile) {
          setSelectedFile(null);
          setIsViewerMaximized(false);
          resetViewerExpand();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerExpandLevel, isViewerMaximized, selectedFile]);

  // ─── SOURCE PRINCIPALE : CloudDataStore (RAM, 0ms) ─────────────────────────
  // Abonnement direct pour des mises à jour optimistes instantanées
  useEffect(() => {
    const initial = CloudDataStore.getState();
    if (initial.trash && initial.trash.length > 0) {
      const filtered = initial.trash.filter(f => !deletedTrashIdsRef.current.has(f.id) && !isTrashItemPermanentlyDeleted(f.id));
      if (filtered.length > 0) {
        setTrashList(filtered);
        setLoading(false);
      }
    }
    const unsub = CloudDataStore.subscribe((state) => {
      // Ne mettre à jour depuis le store que si des données réelles sont présentes
      // et que les éléments ont réellement changé pour préserver la stabilité référentielle
      if (state.trash) {
        setTrashList(prev => {
          const filtered = state.trash.filter(f => !deletedTrashIdsRef.current.has(f.id) && !isTrashItemPermanentlyDeleted(f.id));
          if (
            prev.length === filtered.length &&
            prev.every((item, i) => item.id === filtered[i]?.id && item.name === filtered[i]?.name)
          ) {
            return prev;
          }
          return filtered;
        });
      }
      if (state.loaded.trash) setLoading(false);
    });
    return unsub;
  }, []);

  // ─── SYNCHRONISATION VÉRITÉ SERVEUR (TanStack Query -> D1 multi-appareils) ───
  useEffect(() => {
    if (!serverTrash || !Array.isArray(serverTrash)) {
      if (!isTrashQueryLoading) setLoading(false);
      return;
    }
    const validServer = serverTrash.filter(f => !deletedTrashIdsRef.current.has(f.id) && !isTrashItemPermanentlyDeleted(f.id));
    setTrashList(prev => {
      const prevById = new Map(prev.map(f => [f.id, f]));
      const updated = validServer.map(srv => {
        const localItem = prevById.get(srv.id);
        if (!localItem) return srv;
        return {
          ...localItem,
          ...srv,
          r2Key: (srv as any).r2Key || (localItem as any).r2Key,
          url: srv.url || localItem.url,
          previewUrl: srv.previewUrl || srv.url || localItem.previewUrl,
          category: srv.category || localItem.category,
          sourceCategory: srv.sourceCategory || localItem.sourceCategory,
          extension: srv.extension || localItem.extension,
        };
      });
      const changed =
        prev.length !== updated.length ||
        prev.some((item, i) => item.id !== updated[i]?.id || item.name !== updated[i]?.name);
      if (changed) {
        queueMicrotask(() => CloudDataStore.setTrashFiles(updated));
        return updated;
      }
      return prev;
    });
    setLoading(false);
  }, [serverTrash, isTrashQueryLoading]);

  // Helper pour identifier les fichiers enfants d'un ensemble de dossiers dans la corbeille
  const getFolderChildIds = (folderIds: Set<string>, list: FileItem[]) => {
    const childIds = new Set<string>();
    const childFiles: FileItem[] = [];
    list.forEach(f => {
      const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
      if (pId && folderIds.has(pId)) {
        childIds.add(f.id);
        childFiles.push(f);
      }
    });
    list.forEach(f => {
      if (folderIds.has(f.id)) {
        const meta = (f as any).metadata || {};
        if (meta.containedFiles && Array.isArray(meta.containedFiles)) {
          meta.containedFiles.forEach((cf: any) => {
            if (cf?.id && !childIds.has(cf.id)) {
              childIds.add(cf.id);
              childFiles.push(cf);
            }
          });
        }
      }
    });
    return { childIds, childFiles };
  };

  // Restaurer un fichier individuel
  const handleRestore = async (file: FileItem) => {
    const isFolder = file.category === 'folder' || file.category === 'classeur_folder' || (file as any).model || (file as any).isFolder || file.sourceCategory === 'classeur_folder';
    const folderIds = new Set(isFolder ? [file.id] : []);
    const { childIds, childFiles } = getFolderChildIds(folderIds, trashList);

    const allRestoredIds = [file.id, ...Array.from(childIds)];
    const allRestoredIdSet = new Set(allRestoredIds);

    if (selectedFile && allRestoredIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
      setIsViewerMaximized(false);
    }

    allRestoredIds.forEach(id => {
      deletedTrashIdsRef.current.delete(id);
      unmarkTrashItemPermanentlyDeleted(id);
      unmarkItemDeleted(id);
    });

    setTrashList(prev => prev.filter(f => {
      if (allRestoredIdSet.has(f.id)) return false;
      if (isFolder) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId === file.id) return false;
      }
      return true;
    }));

    queryClient.setQueryData<FileItem[]>(QUERY_KEYS.trash, (old) =>
      Array.isArray(old) ? old.filter(f => {
        if (allRestoredIdSet.has(f.id)) return false;
        if (isFolder) {
          const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
          if (pId === file.id) return false;
        }
        return true;
      }) : []
    );

    CloudDataStore.restoreFromTrash([file as any, ...childFiles]);
    await CloudStorageAPI.restoreMultipleTrash(allRestoredIds).catch(() => { });
    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.all().catch(() => { });
    window.dispatchEvent(new Event('unifolder_data_restored'));
    showToast(`"${file.name}" a été restauré dans son menu d'origine`);
  };

  // Supprimer définitivement un fichier
  const handleDeletePermanently = async (file: FileItem) => {
    const isFolder = file.category === 'folder' || file.category === 'classeur_folder' || (file as any).model || (file as any).isFolder || file.sourceCategory === 'classeur_folder';
    const folderIds = new Set(isFolder ? [file.id] : []);
    const { childIds } = getFolderChildIds(folderIds, trashList);

    const allDeleteIds = [file.id, ...Array.from(childIds)];
    const allDeleteIdSet = new Set(allDeleteIds);

    if (selectedFile && allDeleteIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
      setIsViewerMaximized(false);
    }

    // 1. Bloquer définitivement toute résurrection immédiate ou future
    allDeleteIds.forEach(id => {
      deletedTrashIdsRef.current.add(id);
      markTrashItemPermanentlyDeleted(id);
      markItemDeleted(id);
      CloudDataStore.permanentlyRemoveTrashFile(id);
      deleteFileBlob(id).catch(() => { });
    });
    LocalSyncReplication.recordLocalDeletions(allDeleteIds, 'trash');

    // 2. Retirer instantanément de la vue sans impacter les autres fichiers
    setTrashList(prev => prev.filter(f => {
      if (allDeleteIdSet.has(f.id)) return false;
      if (isFolder) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId === file.id) return false;
      }
      return true;
    }));

    // 3. Mettre à jour directement le cache TanStack Query
    queryClient.setQueryData<FileItem[]>(QUERY_KEYS.trash, (old) =>
      Array.isArray(old) ? old.filter(f => {
        if (allDeleteIdSet.has(f.id)) return false;
        if (isFolder) {
          const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
          if (pId === file.id) return false;
        }
        return true;
      }) : []
    );

    showToast(`"${file.name}" a été supprimé définitivement`);

    // 4. Envoyer la suppression permanente sur le serveur Cloudflare D1/R2
    try {
      await CloudStorageAPI.deleteTrashPermanently(allDeleteIds);
    } catch (e) {
      console.warn('[Trash] deleteTrashPermanently error:', e);
    }

    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
  };

  // Vider toute la corbeille
  const handleEmptyTrash = async () => {
    setIsProcessing(true);
    try {
      setSelectedFile(null);
      setIsViewerMaximized(false);
      const allIds = trashList.map(f => f.id);
      allIds.forEach(id => {
        deletedTrashIdsRef.current.add(id);
        markTrashItemPermanentlyDeleted(id);
        markItemDeleted(id);
      });
      setTrashList([]);
      queryClient.setQueryData<FileItem[]>(QUERY_KEYS.trash, []);

      if (allIds.length > 0) {
        LocalSyncReplication.recordLocalDeletions(allIds, 'trash');
      }
      CloudDataStore.emptyTrash();
      allIds.forEach(id => deleteFileBlob(id).catch(() => { }));

      try {
        await CloudStorageAPI.deleteTrashPermanently(allIds);
      } catch (e) {
        console.warn('[Trash] emptyTrash error:', e);
      }

      invalidateCloudQueries.trash().catch(() => { });
      invalidateCloudQueries.overview().catch(() => { });
      showToast('La corbeille a été vidée avec succès');
      setIsConfirmEmptyOpen(false);
    } catch (e) {
      showToast('Erreur lors du vidage de la corbeille');
    } finally {
      setIsProcessing(false);
    }
  };

  // Restaurer les éléments sélectionnés
  const handleRestoreSelected = async () => {
    const toRestore = trashList.filter(f => selectedIds.includes(f.id));
    if (toRestore.length === 0) return;

    const folderIds = new Set(
      toRestore
        .filter(f => f.category === 'folder' || f.category === 'classeur_folder' || (f as any).model || (f as any).isFolder || f.sourceCategory === 'classeur_folder')
        .map(f => f.id)
    );
    const { childIds, childFiles } = getFolderChildIds(folderIds, trashList);

    const allRestoredIds = Array.from(new Set([...selectedIds, ...Array.from(childIds)]));
    const allRestoredIdSet = new Set(allRestoredIds);

    if (selectedFile && allRestoredIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
      setIsViewerMaximized(false);
    }

    allRestoredIds.forEach(id => {
      deletedTrashIdsRef.current.delete(id);
      unmarkTrashItemPermanentlyDeleted(id);
      unmarkItemDeleted(id);
    });

    setTrashList(prev => prev.filter(f => {
      if (allRestoredIdSet.has(f.id)) return false;
      if (folderIds.size > 0) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId && folderIds.has(pId)) return false;
      }
      return true;
    }));

    queryClient.setQueryData<FileItem[]>(QUERY_KEYS.trash, (old) =>
      Array.isArray(old) ? old.filter(f => {
        if (allRestoredIdSet.has(f.id)) return false;
        if (folderIds.size > 0) {
          const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
          if (pId && folderIds.has(pId)) return false;
        }
        return true;
      }) : []
    );

    const allToRestoreItems = [...toRestore, ...childFiles.filter(c => !selectedIds.includes(c.id))];
    CloudDataStore.restoreFromTrash(allToRestoreItems as any);
    await CloudStorageAPI.restoreMultipleTrash(allRestoredIds).catch(() => { });
    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.all().catch(() => { });
    window.dispatchEvent(new Event('unifolder_data_restored'));
    showToast(`${toRestore.length} élément(s) restauré(s) dans leur menu d'origine`);
    setSelectedIds([]);
    setIsSelectionMode(false);
  };

  // Supprimer définitivement les éléments sélectionnés
  const handleDeleteSelected = async () => {
    const toDelete = trashList.filter(f => selectedIds.includes(f.id));
    if (toDelete.length === 0) return;

    const folderIds = new Set(
      toDelete
        .filter(f => f.category === 'folder' || f.category === 'classeur_folder' || (f as any).model || (f as any).isFolder || f.sourceCategory === 'classeur_folder')
        .map(f => f.id)
    );
    const { childIds } = getFolderChildIds(folderIds, trashList);

    const allDeleteIds = Array.from(new Set([...selectedIds, ...Array.from(childIds)]));
    const allDeleteIdSet = new Set(allDeleteIds);

    if (selectedFile && allDeleteIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
      setIsViewerMaximized(false);
    }

    allDeleteIds.forEach(id => {
      deletedTrashIdsRef.current.add(id);
      markTrashItemPermanentlyDeleted(id);
      markItemDeleted(id);
      CloudDataStore.permanentlyRemoveTrashFile(id);
      deleteFileBlob(id).catch(() => { });
    });
    LocalSyncReplication.recordLocalDeletions(allDeleteIds, 'trash');

    setTrashList(prev => prev.filter(f => {
      if (allDeleteIdSet.has(f.id)) return false;
      if (folderIds.size > 0) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId && folderIds.has(pId)) return false;
      }
      return true;
    }));

    queryClient.setQueryData<FileItem[]>(QUERY_KEYS.trash, (old) =>
      Array.isArray(old) ? old.filter(f => {
        if (allDeleteIdSet.has(f.id)) return false;
        if (folderIds.size > 0) {
          const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
          if (pId && folderIds.has(pId)) return false;
        }
        return true;
      }) : []
    );

    setSelectedIds([]);
    setIsSelectionMode(false);
    showToast(`${toDelete.length} élément(s) supprimé(s) définitivement`);

    try {
      await CloudStorageAPI.deleteTrashPermanently(allDeleteIds);
    } catch (e) {
      console.warn('[Trash] deleteTrashPermanently selected error:', e);
    }

    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
  };

  // Sélectionner / désélectionner un élément
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
  };

  const selectAll = () => {
    setSelectedIds(filteredTrash.map(f => f.id));
  };

  // Éléments racine visibles dans la corbeille (les fichiers enfants d'un dossier supprimé restent regroupés dans leur dossier)
  const rootTrashList = useMemo(() => {
    const trashedFolderIds = new Set(
      trashList
        .filter(f => f.category === 'folder' || f.category === 'classeur_folder' || (f as any).model || (f.sourceCategory === 'classeur_folder'))
        .map(f => f.id)
    );
    return trashList.filter(f => {
      const origFId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id;
      if (origFId && trashedFolderIds.has(origFId)) return false;
      return true;
    });
  }, [trashList]);

  const totalTrashBytes = useMemo(() => {
    return trashList.reduce((acc, f) => acc + parseSizeToBytes(f?.size, f?.sizeBytes), 0);
  }, [trashList]);

  const formattedTrashSize = useMemo(() => {
    if (totalTrashBytes > 0) {
      if (totalTrashBytes < 1024) return `${totalTrashBytes} o`;
      if (totalTrashBytes < 1024 * 1024) return `${(totalTrashBytes / 1024).toFixed(1)} Ko`;
      if (totalTrashBytes < 1024 * 1024 * 1024) return `${(totalTrashBytes / (1024 * 1024)).toFixed(1)} Mo`;
      return `${(totalTrashBytes / (1024 * 1024 * 1024)).toFixed(1)} Go`;
    }
    return '0 Mo';
  }, [totalTrashBytes]);

  // Filtrage selon catégorie et recherche
  const filteredTrash = useMemo(() => {
    let list = [...rootTrashList];

    if (activeFilter !== 'all') {
      list = list.filter(f => {
        const cat = (f.sourceCategory || f.originalCategory || f.category || '').toLowerCase();
        const ext = (f.extension || (f.name.includes('.') ? f.name.split('.').pop() || '' : '')).toLowerCase();
        const isNote = Boolean(f.isNotepad || f.category === 'notes' || f.name.endsWith('.txt') || ext === 'txt' || (f.metadata && f.metadata.isNotepad));
        const isFolder = Boolean(cat === 'classeur_folder' || f.category === 'folder' || (f as any).isFolder || (f as any).isClasseurFolder || (f.metadata && (f.metadata.model_id || f.metadata.modelId)));

        if (activeFilter === 'classeur') return cat === 'classeur' || cat === 'classeur_folder' || isNote || isFolder;
        if (activeFilter === 'audio') return cat === 'audio' || Boolean(f.isAudio) || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext);
        if (activeFilter === 'documents') return (cat === 'documents' || Boolean(f.isDocument) || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(ext)) && !isNote && !isFolder;
        if (activeFilter === 'images') return cat === 'images' || Boolean(f.isImage) || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp'].includes(ext);
        if (activeFilter === 'videos') return cat === 'videos' || Boolean(f.isVideo) || ['mp4', 'mov', 'mkv', 'webm', 'avi', '3gp'].includes(ext);
        return true;
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(f => f.name.toLowerCase().includes(q) || (f.artist && f.artist.toLowerCase().includes(q)));
    }

    return applyFileSorting(list, sortOption);
  }, [trashList, activeFilter, searchQuery, sortOption]);

  const {
    visibleCount,
    hasMore,
    remainingCount,
    sentinelRef,
    loadMore,
    getRevealStyle,
  } = useProgressiveGridReveal(filteredTrash.length, {
    initialBatch: 24,
    stepBatch: 24,
    resetKey: `${activeFilter}|${searchQuery}|${sortOption}`,
  });

  const visibleTrash = useMemo(
    () => filteredTrash.slice(0, visibleCount),
    [filteredTrash, visibleCount]
  );

  // Groupement par catégorie pour affichage fidèle avec titres de sections
  const categorized = useMemo(() => {
    const audios: FileItem[] = [];
    const documents: FileItem[] = [];
    const images: FileItem[] = [];
    const videos: FileItem[] = [];
    const classeur: FileItem[] = [];
    const others: FileItem[] = [];

    visibleTrash.forEach(file => {
      const cat = (file.sourceCategory || file.originalCategory || file.category || '').toLowerCase();
      const ext = (file.extension || (file.name.includes('.') ? file.name.split('.').pop() || '' : '')).toLowerCase();
      const isNote = Boolean(file.isNotepad || file.category === 'notes' || file.name.endsWith('.txt') || ext === 'txt' || (file.metadata && file.metadata.isNotepad));
      const isFolder = Boolean(cat === 'classeur_folder' || file.category === 'folder' || (file as any).isFolder || (file as any).isClasseurFolder || (file.metadata && (file.metadata.model_id || file.metadata.modelId)));

      if (isFolder || isNote || cat === 'classeur' || cat === 'classeur_folder') {
        classeur.push(file);
      } else if (cat === 'audio' || file.isAudio || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)) {
        audios.push(file);
      } else if (cat === 'images' || file.isImage || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp'].includes(ext)) {
        images.push(file);
      } else if (cat === 'videos' || file.isVideo || ['mp4', 'mov', 'mkv', 'webm', 'avi', '3gp'].includes(ext)) {
        videos.push(file);
      } else if (cat === 'documents' || file.isDocument || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(ext)) {
        documents.push(file);
      } else {
        others.push(file);
      }
    });

    return { audios, documents, images, videos, classeur, others };
  }, [visibleTrash]);

  // Détection précise du type pour charger le bon lecteur
  const getFileType = (file: FileItem): 'audio' | 'video' | 'image' | 'folder' | 'note' | 'document' => {
    const cat = (file.sourceCategory || file.originalCategory || file.category || '').toLowerCase();
    const ext = (file.extension || (file.name.includes('.') ? file.name.split('.').pop() || '' : '')).toLowerCase();
    const isFolder = Boolean(cat === 'classeur_folder' || file.category === 'folder' || (file as any).isFolder || (file as any).isClasseurFolder || (file.metadata && (file.metadata.model_id || file.metadata.modelId)));
    const isNote = Boolean(file.isNotepad || file.category === 'notes' || file.name.endsWith('.txt') || ext === 'txt' || (file.metadata && file.metadata.isNotepad));

    if (isFolder) return 'folder';
    if (isNote) return 'note';
    if (cat === 'audio' || file.isAudio || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)) return 'audio';
    if (cat === 'videos' || file.isVideo || ['mp4', 'mov', 'mkv', 'webm', 'avi', '3gp'].includes(ext)) return 'video';
    if (cat === 'images' || file.isImage || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp'].includes(ext)) return 'image';
    return 'document';
  };

  // Navigation vers l'élément précédent dans le lecteur
  const handlePrevFile = () => {
    if (!selectedFile) return;
    const currentIndex = filteredTrash.findIndex(f => f.id === selectedFile.id);
    if (currentIndex > 0) {
      setSelectedFile(filteredTrash[currentIndex - 1]);
    } else {
      setSelectedFile(filteredTrash[filteredTrash.length - 1]);
    }
  };

  // Navigation vers l'élément suivant dans le lecteur
  const handleNextFile = () => {
    if (!selectedFile) return;
    const currentIndex = filteredTrash.findIndex(f => f.id === selectedFile.id);
    if (currentIndex >= 0 && currentIndex < filteredTrash.length - 1) {
      setSelectedFile(filteredTrash[currentIndex + 1]);
    } else {
      setSelectedFile(filteredTrash[0]);
    }
  };

  // =========================================================================
  // MENU DÉDIÉ 3 TRAITS FLOTTANT AU-DESSUS DE LA CARTE (SANS ÊTRE CONFONDU)
  // =========================================================================
  const renderOptionsMenu = (file: FileItem, triggerEl?: HTMLElement | null) => {
    if (activeMenuFileId !== file.id) return null;
    const isChecked = selectedIds.includes(file.id);
    const el = triggerEl || (typeof document !== 'undefined' ? document.getElementById(`trash-menu-trigger-${file.id}`) : null);
    const rect = el?.getBoundingClientRect();
    const smartStyle = computeSmartMenuStyle(rect, 380);

    return createPortal(
      <div
        className="studycloud-trash-menu-panel bg-[#0A0F1D] border-2 border-rose-500/90 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.98),0_0_25px_rgba(244,63,94,0.35)] text-white animate-in fade-in zoom-in-95 duration-150 overflow-y-auto flex flex-col p-0.5"
        style={smartStyle.style}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête : Titre du fichier, Sous-titre rouge CORBEILLE, et Croix de fermeture */}
        <div className="px-3 py-2 bg-[#0E1527] border-b border-rose-500/25 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] sm:text-xs font-black text-white truncate" title={file.name}>
              {file.name}
            </p>
            <p className="text-[9px] font-bold text-rose-400 uppercase tracking-wider">
              {file.size || '0 o'} • CORBEILLE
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

        {/* Options déroulantes */}
        <div className="py-1 divide-y divide-white/5">
          {/* Option 0 : Ouvrir le lecteur / Lire l'aperçu */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedFile(file);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-blue-400 hover:bg-blue-500/15 transition-colors cursor-pointer text-left"
          >
            <Eye className="w-4 h-4 shrink-0 text-blue-400" />
            <span>Lire / Aperçu</span>
          </button>

          {/* Option 1 : Cocher / Décocher */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleSelect(file.id);
              setIsSelectionMode(true);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
          >
            <CheckSquare className="w-4 h-4 shrink-0" />
            <span>{isChecked ? 'Décocher' : 'Cocher'}</span>
          </button>

          {/* Option 2 : Tout cocher */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              selectAll();
              setIsSelectionMode(true);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
          >
            <CheckSquare className="w-4 h-4 shrink-0" />
            <span>Tout cocher</span>
          </button>

          {/* Option 3 : Restaurer */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleRestore(file);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer text-left"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Restaurer</span>
          </button>

          {/* Option 4 : Supprimer définitivement */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleDeletePermanently(file);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>Supprimer définitivement</span>
          </button>
        </div>
      </div>,
      document.body
    );
  };

  // =========================================================================
  // =========================================================================
  // CARTE AUDIO CARRÉE UNIFIÉE 1:1
  // =========================================================================
  const renderAudioCard = (file: FileItem, index: number) => {
    const isChecked = selectedIds.includes(file.id);
    const isMenuOpen = activeMenuFileId === file.id;
    const isSelected = selectedFile?.id === file.id;

    return (
      <div
        key={file.id}
        onClick={() => {
          if (isSelectionMode) {
            toggleSelect(file.id);
          } else if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group relative ${CLOUD_CARD.squareRadius} bg-gradient-to-br from-[#121929] via-[#0B0F19] to-black border transition-all duration-200 flex flex-col justify-between shadow-sm select-none cursor-pointer ${isMenuOpen
          ? 'z-[100] relative overflow-visible'
          : isSelected
            ? 'z-20 relative overflow-hidden'
            : 'z-10 relative overflow-hidden'
          } ${isChecked
            ? 'border-amber-400 ring-2 ring-amber-400/70 shadow-lg scale-[1.01]'
            : isSelected
              ? 'border-amber-400 ring-2 ring-amber-400/80 shadow-lg scale-[1.01]'
              : isMenuOpen
                ? 'border-rose-500 ring-2 ring-rose-500/50 shadow-lg'
                : 'border-stone-300/80 dark:border-white/10 hover:border-amber-400/70'
          }`}
      >
        <div className={`absolute inset-0 z-0 overflow-hidden ${CLOUD_CARD.innerRadius} pointer-events-none`}>
          <AudioCardPreview track={file} className="w-full h-full object-cover opacity-45 group-hover:scale-105 group-hover:opacity-60 transition-all duration-300" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent pointer-events-none" />
        </div>

        {/* Badge musical ambre unifié */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center shadow-[0_6px_18px_rgba(245,158,11,0.45)] group-hover:scale-110 transition-transform duration-200 border border-white/30">
            <Music className="w-4 h-4 sm:w-5 sm:h-5 text-white drop-shadow-sm" />
          </div>
        </div>

        {/* Barre supérieure : Bouton 3 traits & badge taille */}
        <div className={`${isMenuOpen ? 'relative z-[80]' : 'relative z-20'} p-1 sm:p-1.5 flex items-center justify-between gap-1`}>
          <div className="flex items-center gap-1">
            <div className={`relative studycloud-trash-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
              <button
                type="button"
                id={`trash-menu-trigger-${file.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenuFileId(prev => prev === file.id ? null : file.id);
                }}
                className={`${CLOUD_CARD.menuBtn} hover:bg-black cursor-pointer active:scale-90 ${isMenuOpen ? 'border-rose-400 ring-2 ring-rose-400/50 bg-black' : ''}`}
                title="Options corbeille"
              >
                <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
              </button>
              {isMenuOpen && renderOptionsMenu(file, document.getElementById(`trash-menu-trigger-${file.id}`))}
            </div>
            {isSelectionMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSelect(file.id);
                }}
                className="p-0.5 sm:p-1 rounded-md bg-black/65 text-white border border-white/20 cursor-pointer"
                title={isChecked ? 'Décocher' : 'Cocher'}
              >
                {isChecked ? (
                  <CheckSquare className="w-3.5 h-3.5 fill-amber-400 text-stone-950" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-white" />
                )}
              </button>
            )}
          </div>

          <span className={CLOUD_CARD.sizeBadge}>
            {file.size || 'MP3'}
          </span>
        </div>

        {/* Barre inférieure alignée sans chevauchement */}
        <div className="relative z-20 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent flex items-center justify-between gap-1">
          <div className="min-w-0 flex-1">
            <p className="text-[8.5px] sm:text-[10px] font-bold text-white truncate group-hover:text-amber-300 transition-colors leading-tight" title={file.name}>
              {file.name}
            </p>
            <p className="text-[7px] sm:text-[8.5px] font-semibold text-amber-300/90 truncate leading-tight">
              {file.artist || 'Audio'}
            </p>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleRestore(file);
            }}
            className="p-1 sm:p-1.5 rounded-md bg-emerald-500/85 hover:bg-emerald-500 text-white border border-emerald-400/50 transition-all cursor-pointer active:scale-95 shrink-0 shadow-sm"
            title="Restaurer immédiatement"
          >
            <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
          </button>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE DOCUMENT UNIFIÉE 1:1 (IDENTIQUE AU CLASSEUR & DOCUMENTS)
  // =========================================================================
  const renderDocumentCard = (file: FileItem, index: number) => {
    const isChecked = selectedIds.includes(file.id);
    const isMenuOpen = activeMenuFileId === file.id;
    const isSelected = selectedFile?.id === file.id;
    const theme = getDocumentTheme(file);

    return (
      <div
        key={file.id}
        style={{ background: theme.bg }}
        onClick={() => {
          if (isSelectionMode) {
            toggleSelect(file.id);
          } else if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group ${CLOUD_CARD.squareRadius} ${isSelected ? '!border-amber-400' : theme.border} p-1.5 sm:p-2 flex flex-col justify-between ${theme.shadow} transition-all relative select-none cursor-pointer ${isChecked
          ? 'ring-2 ring-amber-400 shadow-lg scale-[1.01]'
          : isSelected
            ? 'ring-2 ring-white/90 shadow-lg scale-[1.01] z-20'
            : isMenuOpen
              ? 'ring-2 ring-rose-500/80 shadow-lg z-[100] relative overflow-visible'
              : 'hover:brightness-105 active:scale-98 z-10 overflow-hidden'
          }`}
      >
        {/* Barre supérieure : Bouton 3 traits, Checkbox & Badge taille */}
        <div className={`${isMenuOpen ? 'relative z-[80]' : 'relative z-20'} flex items-center justify-between gap-1`}>
          <div className="flex items-center gap-1">
            <div className={`relative studycloud-trash-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
              <button
                type="button"
                id={`trash-menu-trigger-${file.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenuFileId(prev => prev === file.id ? null : file.id);
                }}
                className={`${CLOUD_CARD.menuBtn} hover:bg-black cursor-pointer active:scale-90 ${isMenuOpen ? 'border-rose-400 ring-2 ring-rose-400/50 bg-black' : ''}`}
                title="Options corbeille"
              >
                <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
              </button>
              {isMenuOpen && renderOptionsMenu(file, document.getElementById(`trash-menu-trigger-${file.id}`))}
            </div>

            {isSelectionMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSelect(file.id);
                }}
                className="p-0.5 text-white cursor-pointer"
                title={isChecked ? 'Décocher' : 'Cocher'}
              >
                {isChecked ? (
                  <CheckSquare className="w-3.5 h-3.5 fill-amber-400 text-stone-950" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-white/90" />
                )}
              </button>
            )}
          </div>

          <span className={CLOUD_CARD.sizeBadge}>
            {file.size || 'DOC'}
          </span>
        </div>

        {/* Cadre d'aperçu du document */}
        <div className="flex-1 w-full my-1 overflow-hidden rounded-md bg-white relative shadow-inner border border-black/15 flex flex-col justify-between pointer-events-none">
          <DocumentCardPreview doc={file as any} />
        </div>

        {/* Titre unique en bas */}
        <div className="px-0.5 mb-0.5 relative z-10">
          <p className="text-[8.5px] sm:text-[10px] font-black text-white truncate drop-shadow-sm leading-tight" title={file.name}>
            {file.name}
          </p>
        </div>

        {/* Pied de carte : typeBadge et bouton restauration directe */}
        <div className="flex items-center justify-between pt-0.5 sm:pt-1 border-t border-white/20 gap-1 relative z-10">
          <span className={`text-[6.5px] sm:text-[8px] font-black px-1 sm:px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0 border leading-none ${theme.badge}`}>
            {theme.typeBadge}
          </span>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleRestore(file);
            }}
            className="p-1 sm:p-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-md border border-stone-900 shadow-xs transition-all cursor-pointer active:scale-95"
            title="Restaurer immédiatement"
          >
            <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
          </button>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE IMAGE UNIFIÉE 1:1 (RESTAURER ALIGNÉ DANS LE PIED, ZÉRO CHEVAUCHEMENT)
  // =========================================================================
  const renderImageCard = (file: FileItem, index: number) => {
    const isChecked = selectedIds.includes(file.id);
    const isMenuOpen = activeMenuFileId === file.id;
    const isSelected = selectedFile?.id === file.id;

    return (
      <div
        key={file.id}
        onClick={() => {
          if (isSelectionMode) {
            toggleSelect(file.id);
          } else if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group relative ${CLOUD_CARD.squareRadius} bg-[#0A0E18] border transition-all duration-200 select-none ${isChecked
          ? 'border-amber-400 ring-2 ring-amber-400/70 shadow-lg scale-[1.01] cursor-pointer'
          : isSelected
            ? 'border-emerald-500 ring-2 ring-emerald-500/70 shadow-lg scale-[1.01] cursor-pointer'
            : 'border-stone-300/80 dark:border-white/10 hover:border-emerald-400/70 shadow-sm cursor-pointer'
          } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
      >
        <div className={`absolute inset-0 ${CLOUD_CARD.innerRadius} overflow-hidden pointer-events-none`}>
          <ImageCardPreview img={file as any} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/15 group-hover:bg-black/5 transition-colors" />
        </div>

        {/* Haut gauche : Bouton 3 traits & Checkbox */}
        <div className="absolute top-1 sm:top-1.5 left-1 sm:left-1.5 z-20 flex items-center gap-1">
          <div className="relative studycloud-trash-menu-trigger">
            <button
              type="button"
              id={`trash-menu-trigger-${file.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuFileId(prev => prev === file.id ? null : file.id);
              }}
              className={`${CLOUD_CARD.menuBtn} cursor-pointer active:scale-90 hover:bg-black ${isMenuOpen ? 'border-rose-400 ring-2 ring-rose-400/50 bg-black' : ''}`}
              title="Options corbeille (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>

            {isMenuOpen && renderOptionsMenu(file, document.getElementById(`trash-menu-trigger-${file.id}`))}
          </div>

          {isSelectionMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSelect(file.id);
              }}
              className="p-0.5 sm:p-1 rounded-md bg-black/65 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
              title={isChecked ? 'Décocher' : 'Cocher'}
            >
              {isChecked ? (
                <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-amber-400 text-stone-950" />
              ) : (
                <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
              )}
            </button>
          )}
        </div>

        {/* Haut droit : Badge de taille */}
        <div className="absolute top-1 sm:top-1.5 right-1 sm:right-1.5 z-10 pointer-events-none">
          <span className={CLOUD_CARD.sizeBadge}>
            {file.size || 'HD'}
          </span>
        </div>

        {/* Pied aligné : Titre tronqué + bouton Restaurer sans chevauchement */}
        <div className={`absolute inset-x-0 bottom-0 z-20 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent flex items-center justify-between gap-1 rounded-b-lg sm:rounded-b-xl`}>
          <p className="text-[8.5px] sm:text-[10px] font-bold text-white truncate drop-shadow-sm min-w-0 flex-1 leading-tight" title={file.name}>
            {file.name}
          </p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleRestore(file);
            }}
            className="p-1 sm:p-1.5 rounded-md bg-emerald-500/90 hover:bg-emerald-500 text-white shadow-sm active:scale-95 transition-all cursor-pointer shrink-0"
            title="Restaurer immédiatement"
          >
            <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
          </button>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE VIDÉO UNIFIÉE 1:1 COMPACTE (RESTAURER ALIGNÉ SANS CHEVAUCHEMENT)
  // =========================================================================
  const renderVideoCard = (file: FileItem, index: number) => {
    const isChecked = selectedIds.includes(file.id);
    const isMenuOpen = activeMenuFileId === file.id;
    const isSelected = selectedFile?.id === file.id;

    return (
      <div
        key={file.id}
        onClick={() => {
          if (isSelectionMode) {
            toggleSelect(file.id);
          } else if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group relative ${CLOUD_CARD.squareRadius} bg-[#0A0E18] border transition-all duration-200 select-none ${isChecked
          ? 'border-amber-400 ring-2 ring-amber-400/70 shadow-lg scale-[1.01] cursor-pointer'
          : isSelected
            ? 'border-purple-500 ring-2 ring-purple-500/70 shadow-lg scale-[1.01] cursor-pointer'
            : 'border-stone-300/80 dark:border-white/10 hover:border-purple-400/70 shadow-sm cursor-pointer'
          } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
      >
        <div className={`absolute inset-0 ${CLOUD_CARD.innerRadius} overflow-hidden pointer-events-none`}>
          <VideoCardPreview vid={file as any} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/25 group-hover:bg-black/10 transition-colors" />

          {/* Centre : Bouton Play blanc compact */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-white/95 text-stone-950 flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform duration-200">
              <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-stone-950 translate-x-0.5" />
            </div>
          </div>
        </div>

        {/* Haut gauche : Bouton 3 traits & Checkbox */}
        <div className="absolute top-1 sm:top-1.5 left-1 sm:left-1.5 z-20 flex items-center gap-1">
          <div className="relative studycloud-trash-menu-trigger">
            <button
              type="button"
              id={`trash-menu-trigger-${file.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuFileId(prev => prev === file.id ? null : file.id);
              }}
              className={`${CLOUD_CARD.menuBtn} cursor-pointer active:scale-90 hover:bg-black ${isMenuOpen ? 'border-rose-400 ring-2 ring-rose-400/50 bg-black' : ''}`}
              title="Options corbeille (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>

            {isMenuOpen && renderOptionsMenu(file, document.getElementById(`trash-menu-trigger-${file.id}`))}
          </div>

          {isSelectionMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSelect(file.id);
              }}
              className="p-0.5 sm:p-1 rounded-md bg-black/65 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
              title={isChecked ? 'Décocher' : 'Cocher'}
            >
              {isChecked ? (
                <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-amber-400 text-stone-950" />
              ) : (
                <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
              )}
            </button>
          )}
        </div>

        {/* Haut droit : Badge de taille */}
        <div className="absolute top-1 sm:top-1.5 right-1 sm:right-1.5 z-10 pointer-events-none">
          <span className={CLOUD_CARD.sizeBadge}>
            {file.size || 'HD'}
          </span>
        </div>

        {/* Pied aligné : Titre tronqué + bouton Restaurer sans chevauchement */}
        <div className={`absolute inset-x-0 bottom-0 z-20 px-1.5 py-1 sm:px-2 sm:py-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent flex items-center justify-between gap-1 rounded-b-lg sm:rounded-b-xl`}>
          <p className="text-[8.5px] sm:text-[10px] font-bold text-white truncate drop-shadow-sm min-w-0 flex-1 leading-tight" title={file.name}>
            {file.name}
          </p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleRestore(file);
            }}
            className="p-1 sm:p-1.5 rounded-md bg-emerald-500/90 hover:bg-emerald-500 text-white shadow-sm active:scale-95 transition-all cursor-pointer shrink-0"
            title="Restaurer immédiatement"
          >
            <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
          </button>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE CLASSEUR / DOSSIER / FICHIER (DISPATCH UNIFIÉ PAR TYPE RÉEL)
  // =========================================================================
  const renderClasseurCard = (file: FileItem, index: number) => {
    const isChecked = selectedIds.includes(file.id);
    const isSelected = selectedFile?.id === file.id;
    const isMenuOpen = activeMenuFileId === file.id;
    const srcCat = (file.sourceCategory || file.originalCategory || file.category || '').toLowerCase();
    const isFolder = Boolean(srcCat === 'classeur_folder' || file.category === 'folder' || (file as any).isFolder || (file as any).isClasseurFolder || (file.metadata && (file.metadata.model_id || file.metadata.modelId)));

    // 1. Rendu authentique du Dossier 3D du Classeur (carré 1:1)
    if (isFolder) {
      const folderData = {
        id: file.id,
        name: file.name,
        model: Number(file.metadata?.model || file.metadata?.modelId || file.metadata?.model_id || 1),
        modelId: file.metadata?.model_id || file.metadata?.modelId || '1',
        primaryColor: file.metadata?.primary_color || file.metadata?.primaryColor || '#EA580C',
        accentColor: file.metadata?.accent_color || file.metadata?.accentColor || '#F97316',
        iconName: file.metadata?.icon_name || file.metadata?.iconName || 'Folder',
        textDark: Boolean(file.metadata?.text_dark ?? file.metadata?.textDark),
        displayOrder: file.metadata?.display_order || 0,
        zoomLevel: file.metadata?.zoom_level || 10,
        itemCount: file.metadata?.itemCount || file.metadata?.containedFiles?.length || 0,
      };

      return (
        <div
          key={file.id}
          onClick={() => {
            if (isSelectionMode) {
              toggleSelect(file.id);
            } else {
              setSelectedFile(file);
            }
          }}
          className={`group relative ${CLOUD_CARD.squareRadius} transition-all duration-200 flex flex-col justify-between shadow-sm select-none cursor-pointer bg-[#0E1526]/90 border p-1.5 sm:p-2 ${isChecked
            ? 'border-amber-400 ring-2 ring-amber-400/70 shadow-lg'
            : isSelected
              ? 'border-orange-400 ring-2 ring-orange-400/80 shadow-lg scale-[1.01] z-20'
              : isMenuOpen
                ? 'border-rose-500 ring-2 ring-rose-500/50 shadow-lg z-[100] relative overflow-visible'
                : 'border-stone-300/60 dark:border-white/10 hover:border-orange-500/60 z-10 overflow-hidden'
            }`}
        >
          {/* Barre haute : Bouton 3 traits & Badge Dossier */}
          <div className={`${isMenuOpen ? 'relative z-[80]' : 'relative z-20'} flex items-center justify-between gap-1`}>
            <div className={`relative studycloud-trash-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
              <button
                type="button"
                id={`trash-menu-trigger-${file.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenuFileId(prev => prev === file.id ? null : file.id);
                }}
                className={`${CLOUD_CARD.menuBtn} hover:bg-black cursor-pointer active:scale-90 ${isMenuOpen ? 'border-rose-400 ring-2 ring-rose-400/50 bg-black' : ''}`}
                title="Options corbeille"
              >
                <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
              </button>
              {isMenuOpen && renderOptionsMenu(file, document.getElementById(`trash-menu-trigger-${file.id}`))}
            </div>

            <span className="text-[7px] sm:text-[8px] font-black uppercase px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 border border-orange-500/30 leading-none">
              Dossier
            </span>
          </div>

          {/* Rendu 3D conforme du dossier */}
          <div className="w-full flex-1 flex items-center justify-center py-0.5 pointer-events-none min-h-0 overflow-hidden">
            <div className="w-16 sm:w-20 drop-shadow-md group-hover:scale-105 transition-transform duration-200">
              <Classeur3DFolderCard folder={folderData as any} />
            </div>
          </div>

          {/* Barre basse : Nom & Bouton restaurer */}
          <div className="relative z-10 px-1.5 py-1 bg-black/75 backdrop-blur-md border border-white/10 rounded-md flex items-center justify-between gap-1">
            <div className="min-w-0 flex-1">
              <p className="text-[8.5px] sm:text-[10px] font-bold text-white truncate group-hover:text-orange-300 transition-colors leading-tight" title={file.name}>
                {file.name}
              </p>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleRestore(file);
              }}
              className="p-1 rounded-md bg-emerald-500/85 hover:bg-emerald-500 text-white transition-all cursor-pointer active:scale-95 shrink-0"
              title="Restaurer immédiatement"
            >
              <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
          </div>
        </div>
      );
    }

    // 2. Fichiers issus du Classeur : dispatch selon leur type média réel (image / vidéo / audio / document)
    const kind = resolveUnifiedMediaKind(file);
    if (kind === 'image') return renderImageCard(file, index);
    if (kind === 'video') return renderVideoCard(file, index);
    if (kind === 'audio') return renderAudioCard(file, index);
    return renderDocumentCard(file, index);
  };

  // =========================================================================
  // PANNEAU DE DROITE : LECTEUR DÉDIÉ PAR TYPE DE FICHIER (CORBEILLE)
  // =========================================================================
  const renderDedicatedReader = (file: FileItem) => {
    const fileType = getFileType(file);

    return (
      <div className={`w-full h-full flex flex-col bg-[#04060A] text-white overflow-hidden select-none max-md:pb-16 ${viewerExpandLevel >= 2
          ? 'fixed inset-0 z-50 w-screen h-screen'
          : ''
        }`}>
        {/* Barre supérieure du lecteur */}
        <div className="sticky top-0 z-30 w-full bg-[#0A0E1A]/95 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shadow-md shrink-0">
          {/* Navigation Précédent / Suivant et Titre du fichier */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={handlePrevFile}
              className="p-1.5 rounded-full bg-black/60 hover:bg-[#1A2338] text-white border border-white/10 transition-colors cursor-pointer active:scale-95 shrink-0"
              title="Élément précédent"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleNextFile}
              className="p-1.5 rounded-full bg-black/60 hover:bg-[#1A2338] text-white border border-white/10 transition-colors cursor-pointer active:scale-95 shrink-0"
              title="Élément suivant"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {/* Icône du type */}
            <div className="p-1.5 rounded-lg bg-black/80 border border-white/10 shrink-0">
              {fileType === 'audio' && <Music className="w-3.5 h-3.5 text-amber-400" />}
              {fileType === 'video' && <Film className="w-3.5 h-3.5 text-purple-400" />}
              {fileType === 'image' && <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />}
              {fileType === 'folder' && <FolderArchive className="w-3.5 h-3.5 text-orange-400" />}
              {fileType === 'note' && <FileEdit className="w-3.5 h-3.5 text-cyan-400" />}
              {fileType === 'document' && <FileText className="w-3.5 h-3.5 text-blue-400" />}
            </div>

            <div className="min-w-0 ml-1">
              <p className="text-xs sm:text-sm font-bold text-white truncate max-w-[130px] sm:max-w-[220px] md:max-w-[280px]" title={file.name}>
                {file.name}
              </p>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-semibold truncate">
                <span>{file.size || '0 o'}</span>
                <span>•</span>
                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold uppercase text-[9px] border border-rose-500/30 leading-none">
                  Corbeille
                </span>
              </div>
            </div>
          </div>

          {/* Outils du lecteur à droite */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Menu 3 traits : Rassemble Restaurer et Supprimer définitivement */}
            <ViewerHeaderActionsMenu>
              {(close) => (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      handleRestore(file);
                      close();
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 text-emerald-500" />
                    <span>Restaurer l'élément</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDeletePermanently(file);
                      close();
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 transition-colors border-t border-stone-100 dark:border-slate-800 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 text-rose-500" />
                    <span>Supprimer définitivement</span>
                  </button>
                </>
              )}
            </ViewerHeaderActionsMenu>

            {/* Bouton d'agrandissement de cadre (uniquement pour vidéo) */}
            {fileType === 'video' && <ViewerFitButton />}

            {/* Super Agrandissement Progressif (Desktop uniquement) */}
            <ViewerSuperExpandButton
              expandLevel={viewerExpandLevel}
              onExpandChange={(lvl) => {
                if (lvl >= 1) setIsViewerMaximized(true);
                else setIsViewerMaximized(false);
                setViewerExpandLevel(lvl);
              }}
            />

            {/* Bouton Agrandir / Réduire */}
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

            {/* Bouton Fermer le lecteur */}
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setIsViewerMaximized(false);
                resetViewerExpand();
              }}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-rose-600/80 hover:bg-rose-600 text-white flex items-center justify-center border border-rose-400/40 transition-colors cursor-pointer shadow-sm active:scale-95"
              title="Fermer le lecteur"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Corps du lecteur selon le type */}
        <div className="flex-1 w-full h-full min-h-0 overflow-hidden flex flex-col relative bg-[#04060A]">
          {fileType === 'audio' && (
            <div className="w-full h-full flex flex-col justify-center bg-[#090D1A]">
              <ModernAudioPlayer
                file={file}
                fileId={file.id}
                src={resolveRealFileUrl(file)}
                fileName={file.name}
                fileSize={file.size}
                artist={file.artist || 'StudyCloud Corbeille'}
                autoPlay={true}
                className="w-full h-full border-0 rounded-none shadow-none"
                onPrev={handlePrevFile}
                onNext={handleNextFile}
              />
            </div>
          )}

          {fileType === 'video' && (
            <div className="w-full h-full min-h-0 flex flex-col justify-center bg-black">
              <ModernVideoPlayer
                fileId={file.id}
                src={resolveRealFileUrl(file)}
                fileName={file.name}
                fileSize={file.size}
                className="w-full h-full border-0 rounded-none shadow-none"
              />
            </div>
          )}

          {fileType === 'image' && (
            <div className="w-full h-full flex flex-col bg-[#070B14]">
              <ModernImageViewer
                fileId={file.id}
                r2Key={(file as any).r2Key}
                src={resolveRealFileUrl(file)}
                fileName={file.name}
                fileSize={file.size}
                alt={file.name}
                className="w-full h-full border-0 rounded-none shadow-none"
              />
            </div>
          )}

          {fileType === 'note' && (
            <div className="w-full h-full flex flex-col bg-[#070B14] select-text">
              <ModernDocumentViewer
                fileId={file.id}
                url={resolveRealFileUrl(file)}
                fileName={file.name.endsWith('.txt') ? file.name : `${file.name}.txt`}
                fileSize={file.size}
                textContent={file.content || file.metadata?.notepadContent || file.metadata?.notepad_content || (file as any).notepadContent || ''}
                className="w-full h-full border-0 rounded-none shadow-none"
              />
            </div>
          )}

          {fileType === 'document' && (
            <div className="w-full h-full flex flex-col bg-[#070B14] select-text">
              <ModernDocumentViewer
                fileId={file.id}
                url={resolveRealFileUrl(file)}
                fileName={file.name}
                fileSize={file.size}
                className="w-full h-full border-0 rounded-none shadow-none"
              />
            </div>
          )}

          {fileType === 'folder' && (
            <div className="w-full h-full overflow-y-auto bg-gradient-to-b from-[#0D1424] via-[#080B14] to-[#04060A] flex flex-col items-center justify-center p-6 text-center">
              <div className="w-48 sm:w-56 drop-shadow-2xl mb-6 hover:scale-105 transition-transform duration-300 pointer-events-none">
                <Classeur3DFolderCard folder={{
                  id: file.id,
                  name: file.name,
                  modelId: file.metadata?.model_id || file.metadata?.modelId || '1',
                  primaryColor: file.metadata?.primary_color || file.metadata?.primaryColor || '#EA580C',
                  accentColor: file.metadata?.accent_color || file.metadata?.accentColor || '#F97316',
                  iconName: file.metadata?.icon_name || file.metadata?.iconName || 'Folder',
                  textDark: Boolean(file.metadata?.text_dark ?? file.metadata?.textDark),
                  displayOrder: file.metadata?.display_order || 0,
                  zoomLevel: file.metadata?.zoom_level || 10,
                  itemCount: 0,
                } as any} />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-2">{file.name}</h2>
              <p className="text-xs text-orange-400 font-bold uppercase tracking-wider mb-3 px-3 py-1 bg-orange-500/15 border border-orange-500/30 rounded-full inline-block">
                Dossier 3D • Corbeille
              </p>
              <p className="text-xs text-slate-300 max-w-sm mb-6 leading-relaxed">
                Ce dossier du Classeur est conservé dans la corbeille avec ses configurations 3D. Restaurez-le pour retrouver l'intégralité de ses éléments.
              </p>
              <button
                type="button"
                onClick={() => handleRestore(file)}
                className="px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center gap-2 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer active:scale-95"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restaurer dans le Classeur</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className={`w-full h-full flex flex-col ${selectedFile ? `max-md:bg-[#04060A] ${CLOUD_CARD.pageSurface}` : CLOUD_CARD.pageSurface} text-stone-900 dark:text-slate-100 select-none overflow-hidden animate-in fade-in duration-200`}>
      {/* EN-TÊTE FIXE DU MENU CORBEILLE (TOUJOURS ANCRÉ EN HAUT, NE BOUGE PAS AU DÉFILEMENT) */}
      <header className={`shrink-0 z-30 w-full bg-white/95 dark:bg-[#0B101B]/95 backdrop-blur-md px-1.5 sm:px-6 md:px-10 lg:px-12 py-1.5 sm:py-3 ${CLOUD_CARD.headerBorder} shadow-xs ${(isViewerMaximized && selectedFile) ? 'hidden' : (selectedFile ? 'hidden md:block' : '')}`}>
        <div className="w-full flex items-center justify-between gap-1 sm:gap-4">
          {/* GAUCHE : Bouton Retour rond, Icône Corbeille rouge et Titre StudyCloud */}
          <div className="flex items-center gap-1 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isViewerMaximized || viewerExpandLevel >= 1) {
                  setIsViewerMaximized(false);
                  resetViewerExpand();
                } else if (selectedFile) {
                  setSelectedFile(null);
                  setIsViewerMaximized(false);
                  resetViewerExpand();
                } else {
                  resetViewerExpand();
                  onBack();
                }
              }}
              className="p-1 sm:p-2.5 rounded-full bg-[#182032] hover:bg-[#222c44] text-white border border-stone-700/50 transition-all cursor-pointer active:scale-95 shadow-sm"
              title={isViewerMaximized ? "Réduire la vue" : selectedFile ? "Fermer le lecteur" : "Retour"}
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.2]" />
            </button>

            <div className="hidden sm:block">
              <h1 className="text-sm sm:text-base md:text-lg font-black text-stone-900 dark:text-white leading-tight">
                Corbeille
              </h1>
              <p className="text-[11px] font-semibold text-stone-500 dark:text-slate-400 leading-tight">
                {filteredTrash.length} élément{filteredTrash.length > 1 ? 's' : ''} • {formattedTrashSize}
              </p>
            </div>
          </div>

          {/* MILIEU : Barre de Recherche Corbeille */}
          <div className="flex-1 min-w-0 max-w-xs sm:max-w-sm md:max-w-md mx-auto relative flex items-center px-0.5 sm:px-2">
            <div className="w-full flex items-center bg-[#04060A] hover:bg-[#0A0E18] focus-within:bg-[#0A0E18] focus-within:ring-2 focus-within:ring-rose-500/50 border border-stone-700/50 rounded-full px-2 sm:px-4 py-0.5 sm:py-1.5 transition-all shadow-inner gap-1.5 sm:gap-2">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-400/80 shrink-0 stroke-[2.2]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher..."
                className="w-full min-w-0 bg-transparent text-[10px] sm:text-sm text-white placeholder:text-slate-400 focus:outline-none"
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

          {/* DROITE : Bouton Vider la corbeille & Mode sélection */}
          <div className="shrink-0 flex items-center gap-1 sm:gap-2">
            {trashList.length > 0 && (
              <button
                type="button"
                onClick={() => setIsConfirmEmptyOpen(true)}
                className="flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-4 py-1 sm:py-2 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 border border-rose-500/40 transition-all cursor-pointer active:scale-95 shadow-sm text-[9.5px] sm:text-sm font-bold"
                title="Vider définitivement tous les éléments"
              >
                <Trash2 className="w-3 h-3 sm:w-4 sm:h-4" />
                <span className="hidden sm:inline">Vider la corbeille</span>
                <span className="sm:hidden">Vider</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsSelectionMode(!isSelectionMode)}
              className={`flex items-center justify-center w-7 h-7 sm:w-9 sm:h-9 rounded-full border transition-all cursor-pointer shrink-0 active:scale-95 ${isSelectionMode
                ? 'bg-rose-500 text-white border-rose-400 font-bold'
                : 'bg-[#182032] hover:bg-[#222c44] text-white border-stone-700/50'
                }`}
              title={isSelectionMode ? 'Quitter la sélection' : 'Sélection multiple'}
            >
              <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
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

        {/* ONGLETS DE FILTRAGE RAPIDE FIXES DANS L'EN-TÊTE */}
        <div className="flex items-center gap-1 sm:gap-2 mt-1.5 sm:mt-2.5 overflow-x-auto pb-0.5 scrollbar-none">
          {[
            { id: 'all', label: 'TOUS' },
            { id: 'audio', label: 'AUDIO' },
            { id: 'documents', label: 'DOCUMENTS' },
            { id: 'images', label: 'IMAGES' },
            { id: 'videos', label: 'VIDÉOS' },
            { id: 'classeur', label: 'CLASSEUR' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveFilter(tab.id as any)}
              className={`px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${activeFilter === tab.id
                ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30'
                : 'bg-[#182032] text-slate-200 hover:text-white hover:bg-[#222c44] border border-stone-700/50'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* BANDEAU DE SÉLECTION MULTIPLE FLOTTANT FIXE SOUS L'EN-TÊTE */}
      {isSelectionMode && (
        <div className="shrink-0 z-20 w-full bg-[#0F1424] border-b border-rose-500/30 px-2 sm:px-6 py-1 sm:py-2 flex items-center justify-between gap-1.5 sm:gap-3 text-[10px] sm:text-xs shadow-md overflow-x-auto scrollbar-none">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-bold text-rose-400 whitespace-nowrap">
              {selectedIds.length} sél.
            </span>
            <button
              type="button"
              onClick={() => {
                if (selectedIds.length === filteredTrash.length) {
                  setSelectedIds([]);
                } else {
                  setSelectedIds(filteredTrash.map(f => f.id));
                }
              }}
              className="text-stone-300 hover:text-white underline ml-1 cursor-pointer whitespace-nowrap"
            >
              {selectedIds.length === filteredTrash.length ? 'Désélect.' : 'Tout'}
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleRestoreSelected}
                  className="px-2 py-0.5 sm:px-3 sm:py-1 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/40 rounded-md sm:rounded-lg flex items-center gap-1 font-bold whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
                >
                  <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Restaurer ({selectedIds.length})</span>
                </button>

                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  className="px-2 py-0.5 sm:px-3 sm:py-1 bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 border border-rose-500/40 rounded-md sm:rounded-lg flex items-center gap-1 font-bold whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
                >
                  <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Supprimer ({selectedIds.length})</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setIsSelectionMode(false);
                setSelectedIds([]);
              }}
              className="px-1.5 py-0.5 sm:px-2.5 sm:py-1 bg-white/10 hover:bg-white/20 text-white rounded-md sm:rounded-lg cursor-pointer whitespace-nowrap"
            >
              <X className="w-3 h-3 sm:hidden" />
              <span className="hidden sm:inline">Fermer</span>
            </button>
          </div>
        </div>
      )}

      {/* CONTENU PRINCIPAL DE LA CORBEILLE AVEC MODE SPLIT-SCREEN LORSQU'UN FICHIER EST SÉLECTIONNÉ */}
      <div className={`flex-1 flex flex-col md:flex-row w-full overflow-hidden relative ${selectedFile ? 'h-full flex-1 min-h-0 max-md:bg-[#04060A] overscroll-none' : 'min-h-[calc(100vh-120px)]'}`}>
        <main
          className={`overflow-y-auto ${CLOUD_CARD.pageSurface} py-4 pb-64 sm:pb-80 ${((isViewerMaximized || viewerExpandLevel >= 1) && selectedFile)
            ? 'hidden'
            : selectedFile
              ? 'hidden md:block md:w-5/12 lg:w-5/12 xl:w-5/12 border-0 md:border-r border-stone-200/90 dark:border-white/10 px-2.5 sm:px-4'
              : 'flex-1 w-full px-2.5 sm:px-6 md:px-10 lg:px-12'
            }`}
        >
          <CloudTopLoaderBar active={isTrashFetching && !(loading && filteredTrash.length === 0)} colorClass="bg-rose-500" />
          {(loading || (isTrashQueryLoading && filteredTrash.length === 0)) ? (
            <SkeletonCardGrid count={12} gridClassName={selectedFile ? CLOUD_GRID.split : CLOUD_GRID.full} />
          ) : filteredTrash.length === 0 ? (
            <div className="py-24 flex flex-col items-center justify-center text-center max-w-md mx-auto">
              <div className="w-20 h-20 rounded-3xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 flex items-center justify-center mb-4 shadow-sm">
                {sortOption === 'duplicates' ? (
                  <Copy className="w-10 h-10 text-rose-500 opacity-60 stroke-[1.5]" />
                ) : (
                  <Trash2 className="w-10 h-10 text-rose-500 opacity-60 stroke-[1.5]" />
                )}
              </div>
              <h3 className="text-lg font-black text-stone-800 dark:text-white mb-1.5">
                {sortOption === 'duplicates'
                  ? 'Aucun résultat pour les doublons'
                  : searchQuery
                    ? 'Aucun élément trouvé'
                    : 'La corbeille est vide'}
              </h3>
              <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 leading-relaxed">
                {sortOption === 'duplicates'
                  ? 'Aucun fichier doublon dans la corbeille. Tous les éléments sont uniques.'
                  : searchQuery
                    ? `Aucun élément de la corbeille ne correspond à "${searchQuery}".`
                    : 'Les fichiers supprimés depuis vos différents menus apparaîtront ici. Vous pourrez les restaurer à tout moment.'}
              </p>
              {sortOption === 'duplicates' && (
                <button
                  type="button"
                  onClick={() => setSortOption('recent')}
                  className="mt-4 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs shadow-md transition-all active:scale-95 cursor-pointer"
                >
                  Afficher tous les éléments
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-7">
              {/* 1. SECTION FICHIERS AUDIO */}
              {categorized.audios.length > 0 && (
                <section className="space-y-2.5">
                  <div className={`flex items-center gap-2 text-sm sm:text-base font-black text-amber-600 dark:text-amber-400 ${CLOUD_CARD.sectionDivider}`}>
                    <Music className="w-4 h-4" />
                    <span>Fichiers Audio ({categorized.audios.length})</span>
                  </div>
                  <div className={selectedFile ? CLOUD_GRID.split : CLOUD_GRID.full}>
                    {categorized.audios.map((file, idx) => (
                      <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                        {renderAudioCard(file, idx)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 2. SECTION CLASSEUR & DOSSIERS 3D */}
              {categorized.classeur.length > 0 && (
                <section className="space-y-2.5">
                  <div className={`flex items-center gap-2 text-sm sm:text-base font-black text-orange-600 dark:text-orange-400 ${CLOUD_CARD.sectionDivider}`}>
                    <FolderArchive className="w-4 h-4" />
                    <span>Classeur & Dossiers ({categorized.classeur.length})</span>
                  </div>
                  <div className={selectedFile ? CLOUD_GRID.split : CLOUD_GRID.full}>
                    {categorized.classeur.map((file, idx) => (
                      <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                        {renderClasseurCard(file, idx)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 3. SECTION DOCUMENTS */}
              {categorized.documents.length > 0 && (
                <section className="space-y-2.5">
                  <div className={`flex items-center gap-2 text-sm sm:text-base font-black text-blue-600 dark:text-blue-400 ${CLOUD_CARD.sectionDivider}`}>
                    <FileText className="w-4 h-4" />
                    <span>Documents ({categorized.documents.length})</span>
                  </div>
                  <div className={selectedFile ? CLOUD_GRID.split : CLOUD_GRID.full}>
                    {categorized.documents.map((file, idx) => (
                      <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                        {renderDocumentCard(file, idx)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 4. SECTION IMAGES */}
              {categorized.images.length > 0 && (
                <section className="space-y-2.5">
                  <div className={`flex items-center gap-2 text-sm sm:text-base font-black text-emerald-600 dark:text-emerald-400 ${CLOUD_CARD.sectionDivider}`}>
                    <ImageIcon className="w-4 h-4" />
                    <span>Images ({categorized.images.length})</span>
                  </div>
                  <div className={selectedFile ? CLOUD_GRID.mediaSplit : CLOUD_GRID.mediaFull}>
                    {categorized.images.map((file, idx) => (
                      <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                        {renderImageCard(file, idx)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 5. SECTION VIDÉOS */}
              {categorized.videos.length > 0 && (
                <section className="space-y-2.5">
                  <div className={`flex items-center gap-2 text-sm sm:text-base font-black text-purple-600 dark:text-purple-400 ${CLOUD_CARD.sectionDivider}`}>
                    <Film className="w-4 h-4" />
                    <span>Vidéos ({categorized.videos.length})</span>
                  </div>
                  <div className={selectedFile ? CLOUD_GRID.mediaSplit : CLOUD_GRID.mediaFull}>
                    {categorized.videos.map((file, idx) => (
                      <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                        {renderVideoCard(file, idx)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 6. AUTRES FICHIERS */}
              {categorized.others.length > 0 && (
                <section className="space-y-2.5">
                  <div className={`flex items-center gap-2 text-sm sm:text-base font-black text-stone-700 dark:text-slate-300 ${CLOUD_CARD.sectionDivider}`}>
                    <FileText className="w-4 h-4" />
                    <span>Autres Fichiers ({categorized.others.length})</span>
                  </div>
                  <div className={selectedFile ? CLOUD_GRID.split : CLOUD_GRID.full}>
                    {categorized.others.map((file, idx) => (
                      <div key={file.id} className="cloud-card-reveal" style={getRevealStyle(idx)}>
                        {renderDocumentCard(file, idx)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {hasMore && (
                <div ref={sentinelRef} className="pt-4 pb-8 flex justify-center">
                  <button
                    type="button"
                    onClick={loadMore}
                    className="px-5 py-2 rounded-full bg-[#0F1424] hover:bg-[#182036] text-rose-300 border border-rose-500/40 text-xs font-bold transition-all cursor-pointer shadow-lg active:scale-95"
                  >
                    Afficher la suite ({remainingCount} restants)
                  </button>
                </div>
              )}
            </div>
          )}
        </main>

        {/* PANNEAU DE DROITE : LECTEUR / APERÇU DÉDIÉ PAR TYPE DE FICHIER */}
        {selectedFile && (
          <aside
            className={`flex flex-col bg-[#04060A] text-white overflow-hidden shadow-2xl ${viewerExpandLevel >= 2
                ? 'fixed inset-0 z-50 w-screen h-screen'
                : (isViewerMaximized || viewerExpandLevel >= 1)
                  ? 'w-full flex-1 h-full min-h-0'
                  : 'w-full flex-1 h-full min-h-0 md:w-7/12 lg:w-7/12 xl:w-7/12 border-0 md:border-l border-white/10'
              } ${(!isViewerMaximized && viewerExpandLevel < 1) ? 'md:w-7/12 md:border-l' : ''}`}
          >
            {renderDedicatedReader(selectedFile)}
          </aside>
        )}
      </div>

      {/* MODAL DE CONFIRMATION VIDER LA CORBEILLE */}
      {isConfirmEmptyOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-3xl bg-[#0D1222] border border-rose-500/40 p-6 shadow-2xl text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center mx-auto shadow-lg">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-base font-black text-white">Vider toute la corbeille ?</h3>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                Cette action supprimera définitivement les <span className="font-bold text-white">{rootTrashList.length}</span> élément(s). Ils seront effacés du stockage et ne pourront plus jamais être restaurés.
              </p>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmEmptyOpen(false)}
                disabled={isProcessing}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleEmptyTrash}
                disabled={isProcessing}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-lg shadow-rose-600/30 flex items-center gap-1.5 cursor-pointer"
              >
                {isProcessing ? 'Suppression...' : 'Oui, vider définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION FLOTTANT */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0F1424] border border-rose-500/40 text-rose-300 px-4 py-2.5 rounded-full shadow-2xl text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <Check className="w-4 h-4 stroke-[3]" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};
