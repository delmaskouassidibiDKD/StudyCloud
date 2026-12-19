import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { computeSmartMenuStyle, useSmartContextMenuClose } from '../hooks/useContextMenuPosition';
import {
  ArrowLeft,
  Search,
  X,
  Lock,
  Unlock,
  KeyRound,
  ShieldCheck,
  Plus,
  Trash2,
  FileText,
  Image as ImageIcon,
  Film,
  Music,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  Download,
  CheckSquare,
  Square,
  Settings,
  AlertCircle,
  ExternalLink,
  Menu,
  Play,
  Share2,
  FolderArchive,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  FileEdit
} from 'lucide-react';
import { CloudStorageAPI, clearSecureUnlockToken } from '../services/cloudStorageService';
import { CloudDataStore } from '../services/cloudDataStore';
import { useSecureList } from '../hooks/useCloudQueries';
import { invalidateCloudQueries } from '../services/queryClient';
import { storeFileBlob, getFileBlobUrl, deleteFileBlob } from '../services/localFileStorage';
import { compressFile } from '../utils/fileCompressor';
import { FileItem } from './Page1FilesMenuView';
import { UploadQueue } from '../services/uploadQueue';
import { AudioCardPreview } from './AudioCardPreview';
import { DocumentCardPreview } from './DocumentCardPreview';
import { ImageCardPreview } from './ImageCardPreview';
import { VideoCardPreview } from './VideoCardPreview';
import { SkeletonCardGrid } from './SkeletonWave';
import { Classeur3DFolderCard } from './Folder3DModels';
import { ModernAudioPlayer } from './ModernAudioPlayer';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { ViewerFitButton } from './ViewerFitButton';
import { useViewerExpandLevel, setViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';
import { ModernDocumentViewer } from './ModernDocumentViewer';
import { ModernImageViewer } from './ModernImageViewer';
import { ModernVideoPlayer } from './ModernVideoPlayer';
import { ViewerHeaderActionsMenu } from './ViewerHeaderActionsMenu';
import { parseSizeToBytes } from './HeaderMenuControls';
import { IncompatibleFormatModal, IncompatibleAlertInfo } from './IncompatibleFormatModal';
import { validateFilesForStrictSafeMenuAsync } from '../services/fileTypeValidator';
import { useUploadLocks, UploadLockOverlay } from '../hooks/useUploadLocks';

const getDocumentTheme = (ext: string = 'PDF') => {
  const upper = (ext || 'PDF').toUpperCase();
  if (upper === 'PDF') {
    return {
      bg: 'linear-gradient(180deg, #dc2626 0%, #991b1b 100%)',
      border: 'border-2 border-red-500 hover:border-red-400',
      shadow: 'shadow-[2.5px_2.5px_0px_0px_#450a0a]',
      badge: 'bg-white text-red-700 border-white',
      typeBadge: 'PDF'
    };
  } else if (['DOC', 'DOCX'].includes(upper)) {
    return {
      bg: 'linear-gradient(180deg, #2563eb 0%, #1e40af 100%)',
      border: 'border-2 border-blue-500 hover:border-blue-400',
      shadow: 'shadow-[2.5px_2.5px_0px_0px_#172554]',
      badge: 'bg-white text-blue-700 border-white',
      typeBadge: 'DOCX'
    };
  } else if (['XLS', 'XLSX', 'CSV'].includes(upper)) {
    return {
      bg: 'linear-gradient(180deg, #0d9488 0%, #115e59 100%)',
      border: 'border-2 border-emerald-500 hover:border-emerald-400',
      shadow: 'shadow-[2.5px_2.5px_0px_0px_#022c22]',
      badge: 'bg-white text-emerald-700 border-white',
      typeBadge: 'XLSX'
    };
  } else if (['PPT', 'PPTX'].includes(upper)) {
    return {
      bg: 'linear-gradient(180deg, #ea580c 0%, #9a3412 100%)',
      border: 'border-2 border-orange-500 hover:border-orange-400',
      shadow: 'shadow-[2.5px_2.5px_0px_0px_#431407]',
      badge: 'bg-white text-orange-700 border-white',
      typeBadge: 'PPTX'
    };
  }
  return {
    bg: 'linear-gradient(180deg, #26272b 0%, #1c1c1f 100%)',
    border: 'border-2 border-stone-700 hover:border-stone-500',
    shadow: 'shadow-[2.5px_2.5px_0px_0px_#1c1917]',
    badge: 'bg-white text-stone-900 border-white',
    typeBadge: upper || 'DOC'
  };
};

interface SecureFolderMenuViewProps {
  onBack: () => void;
  onOpenStudySpace?: (file?: any, folderName?: string, folderFiles?: any[]) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const SecureFolderMenuView: React.FC<SecureFolderMenuViewProps> = ({
  onBack,
  onOpenStudySpace,
  isFullscreen,
  onToggleFullscreen
}) => {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [hasServerPin, setHasServerPin] = useState<boolean | null>(null);
  const [securePinInput, setSecurePinInput] = useState('');
  const [securePinConfirmInput, setSecurePinConfirmInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [isSubmittingPin, setIsSubmittingPin] = useState(false);

  // Fichiers sécurisés avec TanStack Query
  const { data: serverSecureFiles = [], isLoading: isSecureQueryLoading } = useSecureList({ enabled: isUnlocked });
  const [secureFiles, setSecureFiles] = useState<FileItem[]>(() => {
    return CloudDataStore.getState().secure || [];
  });

  // Pagination / Chargement par lots (24 fichiers par lot pour garder le DOM ultra-léger)
  const BATCH_SIZE = 24;
  const [visibleCount, setVisibleCount] = useState<number>(BATCH_SIZE);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Sélection multiple
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modal de changement de code PIN
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [oldPinInput, setOldPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmNewPinInput, setConfirmNewPinInput] = useState('');
  const [changePinError, setChangePinError] = useState<string | null>(null);
  const [isChangingPin, setIsChangingPin] = useState(false);

  // Prévisualisation multimédia latérale (comme dans la corbeille)
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);
  const [isViewerMaximized, setIsViewerMaximized] = useState(false);
  const viewerExpandLevel = useViewerExpandLevel();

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

  // Menu d'options 3 traits
  const [activeMenuFileId, setActiveMenuFileId] = useState<string | null>(null);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  // Filtre par catégorie
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'audio' | 'documents' | 'images' | 'videos'>('all');

  // Fermeture intelligente du menu 3 traits (clic extérieur, défilement, Escape)
  useSmartContextMenuClose(
    Boolean(activeMenuFileId),
    () => setActiveMenuFileId(null),
    '.studycloud-sec-menu-panel',
    '.studycloud-sec-menu-trigger',
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const inactivityTimerRef = useRef<any>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  // 1. Détection du code PIN : 100 % côté serveur Cloudflare D1 (zéro bypass localStorage)
  useEffect(() => {
    CloudStorageAPI.isSecureFolderConfigured()
      .then((configured) => {
        setHasServerPin(Boolean(configured));
      })
      .catch(() => {
        setHasServerPin(false);
      });
  }, []);

  // 2. Déverrouillage ou configuration initiale du code secret (100 % serveur D1)
  const handleUnlock = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmittingPin) return;

    const isConfigured = Boolean(hasServerPin);

    if (!isConfigured) {
      // Configuration initiale d'un nouveau code
      const trimmed = securePinInput.trim();
      if (trimmed.length < 4) {
        setPinError('Le code secret doit comporter au moins 4 caractères.');
        return;
      }
      if (trimmed !== securePinConfirmInput.trim()) {
        setPinError('La confirmation ne correspond pas au code saisi.');
        return;
      }

      setIsSubmittingPin(true);
      try {
        const res = await CloudStorageAPI.setSecurePin(trimmed);
        if (!res.success) {
          setPinError(res.error || 'Impossible de configurer le code secret sur le serveur.');
          return;
        }
        setHasServerPin(true);
        setIsUnlocked(true);
        setPinError(null);
        setSecurePinInput('');
        setSecurePinConfirmInput('');
        await CloudDataStore.syncSecureFiles().catch(() => {});
        invalidateCloudQueries.secure().catch(() => {});
        showToast('Code secret configuré avec succès ! Coffre-fort déverrouillé.');
      } catch (err: any) {
        setPinError(err?.message || 'Erreur lors de la configuration.');
      } finally {
        setIsSubmittingPin(false);
      }
    } else {
      // Déverrouillage avec code existant — vérification stricte côté serveur D1
      const trimmed = securePinInput.trim();
      if (!trimmed) {
        setPinError('Veuillez saisir votre code secret.');
        return;
      }

      setIsSubmittingPin(true);
      let isWorkerOk = false;
      try {
        isWorkerOk = await CloudStorageAPI.verifySecurePin(trimmed);
      } catch { }

      setIsSubmittingPin(false);

      if (isWorkerOk) {
        setHasServerPin(true);
        setIsUnlocked(true);
        setPinError(null);
        setSecurePinInput('');
        await CloudDataStore.syncSecureFiles().catch(() => {});
        invalidateCloudQueries.secure().catch(() => {});
        showToast('Dossier sécurisé déverrouillé ✅');
      } else {
        setPinError('Code incorrect ou serveur injoignable. Veuillez réessayer.');
      }
    }
  };

  // 3. Verrouillage automatique en cas d'inactivité (3 minutes), changement d'onglet ou sortie
  const lockVaultCleanly = useCallback((toastMsg?: string) => {
    clearSecureUnlockToken();
    setIsUnlocked(false);
    setSelectedIds(new Set());
    setSelectedFile(null);
    setSecureFiles([]);
    CloudDataStore.setSecureFiles([]);
    if (toastMsg) showToast(toastMsg);
  }, [showToast]);

  useEffect(() => {
    return () => {
      clearSecureUnlockToken();
      CloudDataStore.setSecureFiles([]);
    };
  }, []);

  useEffect(() => {
    if (!isUnlocked) return;

    const resetTimer = () => {
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = setTimeout(() => {
        lockVaultCleanly('Dossier sécurisé reverrouillé par inactivité 🔒');
      }, 3 * 60 * 1000); // 3 minutes
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        lockVaultCleanly();
      }
    };

    resetTimer();
    window.addEventListener('mousemove', resetTimer, { passive: true });
    window.addEventListener('keydown', resetTimer, { passive: true });
    window.addEventListener('touchstart', resetTimer, { passive: true });
    window.addEventListener('scroll', resetTimer, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('touchstart', resetTimer);
      window.removeEventListener('scroll', resetTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isUnlocked, lockVaultCleanly]);

  // 4. Synchronisation continue ultra-légère avec TanStack Query
  useEffect(() => {
    if (isUnlocked && serverSecureFiles && Array.isArray(serverSecureFiles)) {
      setSecureFiles(serverSecureFiles);
    }
  }, [isUnlocked, serverSecureFiles]);

  // 5. Modification du Code PIN
  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPinInput.trim().length < 4) {
      setChangePinError('Le nouveau code doit comporter au moins 4 caractères.');
      return;
    }
    if (newPinInput.trim() !== confirmNewPinInput.trim()) {
      setChangePinError('La confirmation ne correspond pas au nouveau code.');
      return;
    }

    setIsChangingPin(true);
    setChangePinError(null);

    try {
      const res = await CloudStorageAPI.setSecurePin(newPinInput.trim(), oldPinInput.trim() || undefined);
      if (res.success) {
        setShowChangePinModal(false);
        setOldPinInput('');
        setNewPinInput('');
        setConfirmNewPinInput('');
        showToast('Code secret modifié avec succès ! 🔑');
      } else {
        setChangePinError(res.error || 'Ancien code incorrect.');
      }
    } catch (err: any) {
      setChangePinError(err.message || 'Erreur lors de la modification du code.');
    } finally {
      setIsChangingPin(false);
    }
  };

  const [incompatibleAlert, setIncompatibleAlert] = useState<IncompatibleAlertInfo | null>(null);
  const { getLockInfo } = useUploadLocks();

  useEffect(() => {
    const onCancelled = (ev: Event) => {
      const fid = (ev as CustomEvent)?.detail?.fileId;
      if (!fid) return;
      setSecureFiles(prev => prev.filter(f => f.id !== fid));
      setSelectedFile(prev => (prev?.id === fid ? null : prev));
    };
    const onUploaded = (ev: Event) => {
      const d = (ev as CustomEvent)?.detail;
      if (!d?.fileId) return;
      setSecureFiles(prev => prev.map(f => f.id === d.fileId ? { ...f, url: d.uploadUrl || f.url, r2Key: d.r2Key || f.r2Key, isUploading: false, isSyncError: false } : f));
    };
    window.addEventListener('studycloud_upload_cancelled', onCancelled);
    window.addEventListener('studycloud_file_uploaded', onUploaded);
    return () => {
      window.removeEventListener('studycloud_upload_cancelled', onCancelled);
      window.removeEventListener('studycloud_file_uploaded', onUploaded);
    };
  }, []);

  // 6. Import direct dans le dossier sécurisé (avec détecteur strict)
  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const rawFiles = Array.from(e.target.files) as File[];
    const validationRes = await validateFilesForStrictSafeMenuAsync(rawFiles, 'Dossier sécurisé');
    if (validationRes.rejectedFiles.length > 0) {
      const first = validationRes.rejectedFiles[0];
      setIncompatibleAlert({
        fileName: first.file.name,
        detectedCategory: first.detectedLabel,
        menuLabel: 'Dossier sécurisé',
        dedicatedMenu: 'Dossier sécurisé',
        reason: first.reason,
      });
      if (validationRes.validFiles.length === 0) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
    }

    const MAX_IMPORT_FILES = 10;
    let files = validationRes.validFiles;
    if (files.length > MAX_IMPORT_FILES) {
      showToast(`⚠️ Limite de ${MAX_IMPORT_FILES} fichiers max à la fois : seuls les ${MAX_IMPORT_FILES} premiers sont importés.`);
      files = files.slice(0, MAX_IMPORT_FILES);
    }
    if (files.length === 0) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    showToast(`⏳ Envoi sécurisé de ${files.length} fichier(s) en cours...`);

    const newItemsWithFiles = await Promise.all(
      files.map(async (f, idx) => {
        const ext = f.name.includes('.') ? f.name.split('.').pop()?.toLowerCase() || '' : '';
        let category: FileItem['category'] = validationRes.fileCategories.get(f) || 'documents';
        if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(ext)) category = 'images';
        else if (['mp4', 'webm', 'mov', 'mkv', 'avi'].includes(ext)) category = 'videos';
        else if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) category = 'audio';

        const comp = await compressFile(f, category);
        const fileId = `sec-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`;
        const localBlobUrl = URL.createObjectURL(comp.file);

        await storeFileBlob(fileId, comp.file as any).catch(() => { });

        const item: FileItem = {
          id: fileId,
          name: f.name,
          category,
          originalCategory: category,
          source: 'Dossier sécurisé',
          size: comp.originalSizeFormatted,
          sizeBytes: comp.originalSizeBytes,
          date: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
          extension: ext.toUpperCase(),
          url: localBlobUrl,
          previewUrl: localBlobUrl,
          isSecure: true,
          isFavorite: false,
          isUploading: true,
          uploadProgress: 10,
        };

        return { file: comp.file, item };
      })
    );

    const newItems = newItemsWithFiles.map(x => x.item);
    setSecureFiles(prev => [...newItems, ...prev]);
    CloudDataStore.setSecureFiles([...newItems, ...secureFiles]);

    UploadQueue.enqueueExisting(newItemsWithFiles, { category: 'secure' });
    invalidateCloudQueries.secure().catch(() => { });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Helper pour identifier les fichiers enfants d'un ensemble de dossiers sécurisés
  const getSecureFolderChildIds = (folderIds: Set<string>, list: FileItem[]) => {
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

  // 7. Déverrouiller (Renvoyer vers l'emplacement d'origine)
  const handleRestore = async (file: FileItem) => {
    const isFolder = (file as any).isFolder || file.category === 'classeur_folder' || file.category === 'folder' || (file as any).sourceCategory === 'classeur_folder' || (file as any).originalCategory === 'classeur_folder' || (file as any).model;
    const folderIds = new Set(isFolder ? [file.id] : []);
    const { childIds, childFiles } = getSecureFolderChildIds(folderIds, secureFiles);

    const allRestoredIds = [file.id, ...Array.from(childIds)];
    const allRestoredIdSet = new Set(allRestoredIds);

    setSecureFiles(prev => prev.filter(f => {
      if (allRestoredIdSet.has(f.id)) return false;
      if (isFolder) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId === file.id) return false;
      }
      return true;
    }));

    setSelectedIds(prev => {
      const next = new Set(prev);
      allRestoredIds.forEach(id => next.delete(id));
      return next;
    });

    if (selectedFile && allRestoredIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
    }

    try { CloudDataStore.restoreFromSecure([file, ...childFiles]); } catch { }
    await CloudStorageAPI.restoreFromSecureFolder(allRestoredIds).catch(() => { });
    invalidateCloudQueries.secure().catch(() => { });
    invalidateCloudQueries.all().catch(() => { });
    showToast(`"${file.name}" déverrouillé et restauré dans son menu d'origine 🔓`);
  };

  // 8. Supprimer vers la corbeille
  const handleDeleteToTrash = async (file: FileItem) => {
    const isFolder = (file as any).isFolder || file.category === 'classeur_folder' || file.category === 'folder' || (file as any).sourceCategory === 'classeur_folder' || (file as any).originalCategory === 'classeur_folder' || (file as any).model;
    const folderIds = new Set(isFolder ? [file.id] : []);
    const { childIds, childFiles } = getSecureFolderChildIds(folderIds, secureFiles);

    const allTrashIds = [file.id, ...Array.from(childIds)];
    const allTrashIdSet = new Set(allTrashIds);

    setSecureFiles(prev => prev.filter(f => {
      if (allTrashIdSet.has(f.id)) return false;
      if (isFolder) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId === file.id) return false;
      }
      return true;
    }));

    setSelectedIds(prev => {
      const next = new Set(prev);
      allTrashIds.forEach(id => next.delete(id));
      return next;
    });

    if (selectedFile && allTrashIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
    }

    try { CloudDataStore.deleteSecureToTrash([file, ...childFiles]); } catch { }
    await CloudStorageAPI.deleteSecureFilesToTrash(allTrashIds).catch(() => { });
    invalidateCloudQueries.secure().catch(() => { });
    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
    showToast(`"${file.name}" déplacé dans la corbeille 🗑️`);
  };

  // 9. Télécharger un fichier déchiffré
  const handleDownload = async (file: FileItem) => {
    try {
      showToast(`Téléchargement de "${file.name}"...`);
      let downloadUrl = file.url || file.previewUrl || '';
      if (!downloadUrl || downloadUrl.startsWith('blob:')) {
        const localBlob = await getFileBlobUrl(file.id);
        if (localBlob) downloadUrl = localBlob;
      }

      if (!downloadUrl) {
        showToast('Impossible de télécharger le fichier (lien introuvable).');
        return;
      }

      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = file.name || 'fichier-securise';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      showToast('Erreur lors du téléchargement.');
    }
  };

  // 10. Actions Groupées (Sélection multiple)
  const toggleSelect = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveMenuFileId(null);
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    setActiveMenuFileId(null);
    if (selectedIds.size === displayedFiles.length && displayedFiles.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(displayedFiles.map(f => f.id)));
    }
  };

  const handleBatchRestore = async () => {
    const selectedList = secureFiles.filter(f => selectedIds.has(f.id));
    if (selectedList.length === 0) return;

    const folderIds = new Set(
      selectedList
        .filter(f => (f as any).isFolder || f.category === 'classeur_folder' || f.category === 'folder' || (f as any).sourceCategory === 'classeur_folder' || (f as any).originalCategory === 'classeur_folder' || (f as any).model)
        .map(f => f.id)
    );
    const { childIds, childFiles } = getSecureFolderChildIds(folderIds, secureFiles);

    const allRestoredIds = Array.from(new Set([...Array.from(selectedIds), ...Array.from(childIds)]));
    const allRestoredIdSet = new Set(allRestoredIds);

    setSecureFiles(prev => prev.filter(f => {
      if (allRestoredIdSet.has(f.id)) return false;
      if (folderIds.size > 0) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId && folderIds.has(pId)) return false;
      }
      return true;
    }));

    if (selectedFile && allRestoredIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
    }
    setSelectedIds(new Set());

    const allItemsToRestore = [...selectedList, ...childFiles.filter(c => !selectedIds.has(c.id))];
    try { CloudDataStore.restoreFromSecure(allItemsToRestore); } catch { }
    await CloudStorageAPI.restoreFromSecureFolder(allRestoredIds).catch(() => { });
    invalidateCloudQueries.secure().catch(() => { });
    invalidateCloudQueries.all().catch(() => { });
    showToast(`${selectedList.length} élément(s) déverrouillé(s) avec succès 🔓`);
  };

  const handleBatchTrash = async () => {
    const selectedList = secureFiles.filter(f => selectedIds.has(f.id));
    if (selectedList.length === 0) return;

    const folderIds = new Set(
      selectedList
        .filter(f => (f as any).isFolder || f.category === 'classeur_folder' || f.category === 'folder' || (f as any).sourceCategory === 'classeur_folder' || (f as any).originalCategory === 'classeur_folder' || (f as any).model)
        .map(f => f.id)
    );
    const { childIds, childFiles } = getSecureFolderChildIds(folderIds, secureFiles);

    const allTrashIds = Array.from(new Set([...Array.from(selectedIds), ...Array.from(childIds)]));
    const allTrashIdSet = new Set(allTrashIds);

    setSecureFiles(prev => prev.filter(f => {
      if (allTrashIdSet.has(f.id)) return false;
      if (folderIds.size > 0) {
        const pId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id || (f.metadata && (f.metadata.folderId || f.metadata.originalFolderId));
        if (pId && folderIds.has(pId)) return false;
      }
      return true;
    }));

    if (selectedFile && allTrashIdSet.has(selectedFile.id)) {
      setSelectedFile(null);
    }
    setSelectedIds(new Set());

    const allItemsToTrash = [...selectedList, ...childFiles.filter(c => !selectedIds.has(c.id))];
    try { CloudDataStore.deleteSecureToTrash(allItemsToTrash); } catch { }
    await CloudStorageAPI.deleteSecureFilesToTrash(allTrashIds).catch(() => { });
    invalidateCloudQueries.secure().catch(() => { });
    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
    showToast(`${selectedList.length} élément(s) déplacé(s) dans la corbeille 🗑️`);
  };

  // Calcul dynamique de l'espace occupé par le dossier sécurisé
  const totalSecureBytes = useMemo(() => {
    return (secureFiles || []).reduce((acc, f) => acc + parseSizeToBytes(f?.size, f?.sizeBytes), 0);
  }, [secureFiles]);

  const formattedSecureSize = useMemo(() => {
    if (totalSecureBytes > 0) {
      if (totalSecureBytes < 1024) return `${totalSecureBytes} o`;
      if (totalSecureBytes < 1024 * 1024) return `${(totalSecureBytes / 1024).toFixed(1)} Ko`;
      if (totalSecureBytes < 1024 * 1024 * 1024) return `${(totalSecureBytes / (1024 * 1024)).toFixed(1)} Mo`;
      return `${(totalSecureBytes / (1024 * 1024 * 1024)).toFixed(1)} Go`;
    }
    return '0 Mo';
  }, [totalSecureBytes]);

  const isSecureFolderItem = useCallback((f: any): boolean => {
    if (!f) return false;
    const isTxtNote = (f.name || '').toLowerCase().endsWith('.txt');
    const cat = (f.category || '').toLowerCase();
    const origCat = (f.originalCategory || f.original_category || '').toLowerCase();
    const srcCat = (f.sourceCategory || f.source_category || '').toLowerCase();
    return (
      Boolean(f.isFolder) ||
      cat === 'classeur_folder' ||
      cat === 'folder' ||
      origCat === 'classeur_folder' ||
      srcCat === 'classeur_folder' ||
      Boolean(f.model) ||
      (cat === 'classeur' && !isTxtNote)
    );
  }, []);

  // Restauration silencieuse vers le Classeur des anciens dossiers verrouillés (les dossiers ne vont plus dans le dossier sécurisé)
  const autoRestoredFolderIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isUnlocked || !secureFiles.length) return;
    const legacyFolders = secureFiles.filter(
      f => isSecureFolderItem(f) && !autoRestoredFolderIdsRef.current.has(f.id)
    );
    if (legacyFolders.length === 0) return;

    legacyFolders.forEach(f => autoRestoredFolderIdsRef.current.add(f.id));
    const folderIdSet = new Set(legacyFolders.map(f => f.id));
    const { childFiles } = getSecureFolderChildIds(folderIdSet, secureFiles);
    const itemsToRestore = [...legacyFolders, ...childFiles];
    const allRestoredIds = Array.from(new Set(itemsToRestore.map(item => item.id)));

    CloudDataStore.restoreFromSecure(itemsToRestore);
    CloudStorageAPI.restoreFromSecureFolder(allRestoredIds)
      .then(() => {
        invalidateCloudQueries.secure();
        invalidateCloudQueries.all();
      })
      .catch(() => {});
  }, [isUnlocked, secureFiles, isSecureFolderItem, getSecureFolderChildIds]);

  // 11. Filtrage par recherche et exclusion stricte de tout dossier (les dossiers n'appartiennent pas au dossier sécurisé)
  const filteredFiles = useMemo(() => {
    const securedFolderIds = new Set(
      secureFiles.filter(f => isSecureFolderItem(f)).map(f => f.id)
    );

    let list = secureFiles.filter(f => {
      if (isSecureFolderItem(f)) return false;
      const origFId = f.originalFolderId || (f as any).folderId || (f as any).original_folder_id;
      if (origFId && securedFolderIds.has(origFId)) return false;
      return true;
    });

    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase().trim();
    return list.filter(f =>
      (f.name || '').toLowerCase().includes(q) ||
      (f.extension || '').toLowerCase().includes(q)
    );
  }, [secureFiles, searchQuery, isSecureFolderItem]);

  // Détection du type de média
  const getFileType = (f: FileItem): 'audio' | 'video' | 'image' | 'folder' | 'document' => {
    const rawName = (f.name || '').toLowerCase();
    const origCat = ((f as any).originalCategory || (f as any).sourceCategory || f.category || '').toLowerCase();
    const fId = String(f.id || '').toLowerCase();
    const ext = String(f.extension || (f.name && f.name.includes('.') ? f.name.split('.').pop() : '') || '').toLowerCase();

    // 1. Audio prioritaire (ne jamais confondre avec une vidéo même si l'extension ou conteneur est mp4)
    if (
      origCat === 'audio' ||
      f.category === 'audio' ||
      (f as any).isAudio ||
      Boolean((f as any).audioUrl) ||
      fId.startsWith('aud-') ||
      fId.startsWith('aud_') ||
      rawName.includes('whatsapp audio') ||
      ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(ext) ||
      /\.(mp3|wav|ogg|m4a|aac|flac|opus|wma|amr|weba|aiff|alac|mid|midi|caf|3ga)$/i.test(f.name)
    ) return 'audio';

    // 2. Vidéo
    if (
      origCat === 'videos' ||
      f.category === 'videos' ||
      (f as any).isVideo ||
      Boolean((f as any).videoUrl) ||
      fId.startsWith('vid-') ||
      fId.startsWith('video_') ||
      rawName.includes('whatsapp video') ||
      ['mp4', 'webm', 'mkv', 'mov', 'avi', 'flv', 'wmv', 'm4v', '3gp'].includes(ext) ||
      /\.(mp4|webm|mkv|mov|avi|flv|wmv|m4v|3gp)$/i.test(f.name)
    ) return 'video';

    // 3. Image
    if (
      origCat === 'images' ||
      f.category === 'images' ||
      (f as any).isImage ||
      Boolean((f as any).imageUrl) ||
      fId.startsWith('img-') ||
      fId.startsWith('image_') ||
      rawName.includes('whatsapp image') ||
      ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'avif', 'ico', 'bmp', 'tiff'].includes(ext) ||
      /\.(jpe?g|png|webp|gif|svg|avif|ico|bmp|tiff)$/i.test(f.name)
    ) return 'image';

    if (
      (f as any).isFolder ||
      f.category === 'classeur' ||
      f.category === 'classeur_folder'
    ) return 'folder';
    return 'document';
  };

  // Compteurs par catégorie
  const categoryCounts = useMemo(() => {
    const counts = { all: filteredFiles.length, audio: 0, documents: 0, images: 0, videos: 0 };
    filteredFiles.forEach(f => {
      const t = getFileType(f);
      if (t === 'audio') counts.audio++;
      else if (t === 'image') counts.images++;
      else if (t === 'video') counts.videos++;
      else counts.documents++;
    });
    return counts;
  }, [filteredFiles]);

  // Fichiers affichés selon le filtre de catégorie actif
  const displayedFiles = useMemo(() => {
    if (categoryFilter === 'all') return filteredFiles;
    return filteredFiles.filter(f => {
      const t = getFileType(f);
      if (categoryFilter === 'audio') return t === 'audio';
      if (categoryFilter === 'images') return t === 'image';
      if (categoryFilter === 'videos') return t === 'video';
      if (categoryFilter === 'documents') return t === 'document' || t === 'folder';
      return true;
    });
  }, [filteredFiles, categoryFilter]);

  // Réinitialiser la pagination lors d'un changement de filtre ou de recherche
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [categoryFilter, searchQuery]);

  // Navigation vers l'élément précédent dans le lecteur
  const handlePrevFile = () => {
    if (!selectedFile || displayedFiles.length === 0) return;
    const currentIndex = displayedFiles.findIndex(f => f.id === selectedFile.id);
    if (currentIndex > 0) {
      setSelectedFile(displayedFiles[currentIndex - 1]);
    } else {
      setSelectedFile(displayedFiles[displayedFiles.length - 1]);
    }
  };

  // Navigation vers l'élément suivant dans le lecteur
  const handleNextFile = () => {
    if (!selectedFile || displayedFiles.length === 0) return;
    const currentIndex = displayedFiles.findIndex(f => f.id === selectedFile.id);
    if (currentIndex >= 0 && currentIndex < displayedFiles.length - 1) {
      setSelectedFile(displayedFiles[currentIndex + 1]);
    } else {
      setSelectedFile(displayedFiles[0]);
    }
  };

  // Menu d'options 3 traits
  const renderOptionsMenu = (file: FileItem, triggerEl?: HTMLElement | null) => {
    if (activeMenuFileId !== file.id) return null;
    const isChecked = selectedIds.has(file.id);
    const allChecked = displayedFiles.length > 0 && selectedIds.size === displayedFiles.length;
    const hasSelection = selectedIds.size > 0;
    const el = triggerEl || (typeof document !== 'undefined' ? document.getElementById(`sec-menu-trigger-${file.id}`) : null);
    const rect = el?.getBoundingClientRect();
    const smartStyle = computeSmartMenuStyle(rect, 420);

    return createPortal(
      <div
        className="studycloud-sec-menu-panel bg-[#0A0F1D] border-2 border-blue-500/90 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.98),0_0_25px_rgba(59,130,246,0.35)] text-white animate-in fade-in zoom-in-95 duration-150 overflow-y-auto flex flex-col p-0.5"
        style={smartStyle.style}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête : Titre du fichier et badge Dossier Sécurisé */}
        <div className="px-3 py-2 bg-[#0E1527] border-b border-blue-500/25 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] sm:text-xs font-black text-white truncate" title={file.name}>
              {file.name}
            </p>
            <p className="text-[9px] font-bold text-blue-400 uppercase tracking-wider flex items-center gap-1">
              <span>{file.size || '0 o'}</span>
              <span>•</span>
              <span className="flex items-center gap-0.5 text-emerald-400">
                <Lock className="w-2.5 h-2.5" /> SÉCURISÉ
              </span>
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

        {/* Options */}
        <div className="py-1 divide-y divide-white/5">
          {/* Option 0 : Ouvrir le lecteur sur le côté droit */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedFile(file);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-sky-400 hover:bg-sky-500/15 transition-colors cursor-pointer text-left"
          >
            <Eye className="w-4 h-4 shrink-0 text-sky-400" />
            <span>Lire / Aperçu à droite</span>
          </button>

          {/* Option 1 : Cocher / Décocher ce fichier */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleSelect(file.id);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
          >
            {isChecked ? <CheckSquare className="w-4 h-4 shrink-0 text-amber-400" /> : <Square className="w-4 h-4 shrink-0 text-amber-400" />}
            <span>{isChecked ? 'Décocher ce fichier' : 'Cocher ce fichier'}</span>
          </button>

          {/* Option 2 : Tout cocher (Sélectionner tout) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              selectAll();
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
          >
            <CheckSquare className="w-4 h-4 shrink-0 text-amber-300" />
            <span>{allChecked ? 'Tout décocher' : 'Tout cocher (Sélectionner tout)'}</span>
          </button>

          {/* Option 3 : Déverrouiller ce fichier */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleRestore(file);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer text-left"
          >
            <Unlock className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Déverrouiller ce fichier</span>
          </button>

          {/* Option 4 : Tout déverrouiller */}
          <button
            type="button"
            onClick={async (e) => {
              e.stopPropagation();
              setActiveMenuFileId(null);
              if (hasSelection) {
                await handleBatchRestore();
              } else {
                const toUnlock = [...displayedFiles];
                setSecureFiles(prev => prev.filter(f => !toUnlock.some(u => u.id === f.id)));
                setSelectedIds(new Set());
                if (selectedFile && toUnlock.some(u => u.id === selectedFile.id)) setSelectedFile(null);
                CloudDataStore.restoreFromSecure(toUnlock);
                await CloudStorageAPI.restoreFromSecureFolder(toUnlock.map(f => f.id)).catch(() => { });
                showToast(`${toUnlock.length} fichier(s) déverrouillé(s) avec succès 🔓`);
              }
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-teal-300 hover:bg-teal-500/15 transition-colors cursor-pointer text-left"
          >
            <Unlock className="w-4 h-4 shrink-0 text-teal-300" />
            <span>{hasSelection ? `Tout déverrouiller (${selectedIds.size} cochés)` : `Tout déverrouiller (${displayedFiles.length} fichiers)`}</span>
          </button>

          {/* Option 5 : Mettre à la corbeille */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteToTrash(file);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
          >
            <Trash2 className="w-4 h-4 shrink-0 text-rose-400" />
            <span>Mettre à la corbeille</span>
          </button>

          {/* Option 6 : Tout mettre à la corbeille */}
          <button
            type="button"
            onClick={async (e) => {
              e.stopPropagation();
              setActiveMenuFileId(null);
              if (hasSelection) {
                await handleBatchTrash();
              } else {
                const toTrash = [...displayedFiles];
                setSecureFiles(prev => prev.filter(f => !toTrash.some(t => t.id === f.id)));
                setSelectedIds(new Set());
                if (selectedFile && toTrash.some(t => t.id === selectedFile.id)) setSelectedFile(null);
                CloudDataStore.deleteSecureToTrash(toTrash);
                await CloudStorageAPI.deleteSecureFilesToTrash(toTrash.map(f => f.id)).catch(() => { });
                showToast(`${toTrash.length} fichier(s) déplacé(s) dans la corbeille 🗑️`);
              }
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-rose-500 hover:bg-rose-500/20 transition-colors cursor-pointer text-left"
          >
            <Trash2 className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{hasSelection ? `Tout mettre à la corbeille (${selectedIds.size} cochés)` : `Tout mettre à la corbeille (${displayedFiles.length} fichiers)`}</span>
          </button>

          {/* Option 7 : Espace d'étude */}
          {onOpenStudySpace && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenStudySpace(file, 'Dossier sécurisé');
                setActiveMenuFileId(null);
              }}
              className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-indigo-300 hover:bg-indigo-500/15 transition-colors cursor-pointer text-left"
            >
              <BookOpen className="w-4 h-4 shrink-0 text-indigo-400" />
              <span>Menu de création</span>
            </button>
          )}

          {/* Option 8 : Télécharger */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleDownload(file);
              setActiveMenuFileId(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2.5 text-xs font-bold text-purple-300 hover:bg-purple-500/15 transition-colors cursor-pointer text-left"
          >
            <Download className="w-4 h-4 shrink-0 text-purple-400" />
            <span>Télécharger</span>
          </button>
        </div>
      </div>,
      document.body
    );
  };

  // =========================================================================
  // PANNEAU DE DROITE : LECTEUR DÉDIÉ PAR TYPE DE FICHIER (DOSSIER SÉCURISÉ)
  // EXACTEMENT COMME CELUI DE LA CORBEILLE AVEC SORTIE SUR LE CÔTÉ DROIT
  // =========================================================================
  const renderDedicatedReader = (file: FileItem) => {
    const fileType = getFileType(file);

    return (
      <div className={`w-full h-full min-h-0 flex-1 flex flex-col bg-[#04060A] text-white overflow-hidden select-none max-md:pb-16 ${
        viewerExpandLevel >= 2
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
              {fileType === 'document' && <FileText className="w-3.5 h-3.5 text-blue-400" />}
            </div>

            <div className="min-w-0 ml-1">
              <p className="text-xs sm:text-sm font-bold text-white truncate max-w-[130px] sm:max-w-[200px] md:max-w-[260px]" title={file.name}>
                {file.name}
              </p>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-semibold truncate">
                <span>{file.size || '0 o'}</span>
                <span>•</span>
                <span className="px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-300 font-bold uppercase text-[9px] border border-blue-500/30 flex items-center gap-0.5">
                  <Lock className="w-2.5 h-2.5" /> Dossier Sécurisé
                </span>
              </div>
            </div>
          </div>

          {/* Outils du lecteur à droite */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Menu 3 traits : Rassemble Télécharger, Déverrouiller, Mettre à la corbeille et Espace d'étude */}
            <ViewerHeaderActionsMenu
              onDownload={() => handleDownload(file)}
              onOpenStudySpace={onOpenStudySpace ? () => onOpenStudySpace(file, 'Dossier sécurisé') : undefined}
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      handleRestore(file);
                      if (selectedFile?.id === file.id) setSelectedFile(null);
                      close();
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center gap-2.5 transition-colors border-t border-stone-100 dark:border-slate-800 cursor-pointer"
                  >
                    <Unlock className="w-4 h-4 text-emerald-500" />
                    <span>Déverrouiller le fichier</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteToTrash(file);
                      if (selectedFile?.id === file.id) setSelectedFile(null);
                      close();
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 transition-colors border-t border-stone-100 dark:border-slate-800 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 text-rose-500" />
                    <span>Mettre à la corbeille</span>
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
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-600/80 hover:bg-blue-600 text-white flex items-center justify-center border border-blue-400/40 transition-colors cursor-pointer shadow-sm active:scale-95"
              title="Fermer le lecteur"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Corps du lecteur selon le type */}
        <div className="flex-1 w-full h-full min-h-0 overflow-hidden flex flex-col relative bg-[#04060A]">
          {fileType === 'audio' && (
            <div className="w-full h-full min-h-0 flex-1 flex flex-col justify-center bg-[#070B14]">
              <ModernAudioPlayer
                fileId={file.id}
                src={file.url}
                fileName={file.name}
                fileSize={file.size}
                artist={file.artist || 'StudyCloud Sécurisé'}
                autoPlay={true}
                file={file}
                className="w-full h-full border-0 rounded-none shadow-none"
              />
            </div>
          )}

          {fileType === 'video' && (
            <div className="w-full h-full min-h-0 flex-1 flex flex-col justify-center bg-black">
              <ModernVideoPlayer
                fileId={file.id}
                src={file.url}
                fileName={file.name}
                fileSize={file.size}
                className="w-full h-full border-0 rounded-none shadow-none"
              />
            </div>
          )}

          {fileType === 'image' && (
            <div className="w-full h-full min-h-full flex-1 flex flex-col bg-[#070B14]">
              <ModernImageViewer
                fileId={file.id}
                src={file.url}
                fileName={file.name}
                fileSize={file.size}
                alt={file.name}
                className="w-full h-full border-0 rounded-none shadow-none"
              />
            </div>
          )}

          {fileType === 'document' && (
            <div className="w-full h-full min-h-full flex-1 flex flex-col bg-[#070B14] select-text">
              <ModernDocumentViewer
                fileId={file.id}
                url={file.url}
                fileName={file.name}
                fileSize={file.size}
                textContent={file.content || file.metadata?.notepadContent || file.metadata?.notepad_content || (file as any).notepadContent || ''}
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
                  primaryColor: file.metadata?.primary_color || file.metadata?.primaryColor || '#2563EB',
                  accentColor: file.metadata?.accent_color || file.metadata?.accentColor || '#3B82F6',
                  iconName: file.metadata?.icon_name || file.metadata?.iconName || 'Folder',
                  textDark: Boolean(file.metadata?.text_dark ?? file.metadata?.textDark),
                  displayOrder: file.metadata?.display_order || 0,
                  zoomLevel: file.metadata?.zoom_level || 10,
                  itemCount: 0,
                } as any} />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-2">{file.name}</h2>
              <p className="text-xs text-blue-400 font-bold uppercase tracking-wider mb-3 px-3 py-1 bg-blue-500/15 border border-blue-500/30 rounded-full inline-block">
                Dossier 3D • Dossier Sécurisé
              </p>
              <p className="text-xs text-slate-300 max-w-sm mb-6 leading-relaxed">
                Ce dossier du Classeur est conservé dans le dossier sécurisé. Déverrouillez-le pour retrouver l'intégralité de ses éléments.
              </p>
              <button
                type="button"
                onClick={() => {
                  handleRestore(file);
                  if (selectedFile?.id === file.id) setSelectedFile(null);
                }}
                className="px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center gap-2 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer active:scale-95"
              >
                <Unlock className="w-4 h-4" />
                <span>Déverrouiller dans le Classeur</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE AUDIO AUTHENTIQUE (aspect-[3/4] comme les documents, AudioCardPreview, logo mélodie)
  // =========================================================================
  const renderAudioCard = (file: FileItem, index?: number) => {
    const isChecked = selectedIds.has(file.id);
    const isMenuOpen = activeMenuFileId === file.id;
    const isCurrentViewer = selectedFile?.id === file.id;
    const uploadLock = getLockInfo(file);

    return (
      <div
        key={file.id}
        onClick={() => {
          if (uploadLock.isLocked) return;
          if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group relative aspect-[3/4] rounded-2xl bg-gradient-to-br from-[#121929] via-[#0B0F19] to-black border transition-all duration-200 select-none shadow-md ${uploadLock.isLocked ? 'opacity-50 pointer-events-none cursor-not-allowed' : 'cursor-pointer'} ${isChecked
          ? 'border-amber-400 ring-4 ring-amber-400/50 shadow-2xl scale-[1.02]'
          : isCurrentViewer
            ? 'border-blue-500 ring-4 ring-blue-500/80 shadow-2xl scale-[1.02]'
            : isMenuOpen
              ? 'border-amber-400 ring-2 ring-amber-400/40 shadow-2xl'
              : 'border-white/10 hover:border-amber-400/50 hover:scale-[1.01]'
          } ${isMenuOpen ? 'z-[100] relative overflow-visible' : isChecked ? 'z-20 relative overflow-hidden' : 'z-10 overflow-hidden'}`}
      >
        <UploadLockOverlay lock={uploadLock} />
        {/* Arrière-plan : aperçu audio haute fidélité */}
        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
          <AudioCardPreview
            track={file}
            className="w-full h-full object-cover opacity-45 group-hover:scale-105 group-hover:opacity-65 transition-all duration-300"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent" />

          {/* AU MILIEU : LE LOGO DE MUSIQUE / MÉLODIE DÉTAILLÉ & NET */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 flex items-center justify-center shadow-[0_8px_25px_rgba(245,158,11,0.55)] group-hover:scale-110 transition-all duration-300 border-2 border-white/30 ring-2 ring-black/40 relative">
              <div className="absolute inset-1.5 rounded-full border border-white/20 pointer-events-none" />
              <svg
                className="w-6 h-6 sm:w-7 sm:h-7 text-white filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)] relative z-10"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path d="M2.5 10.5C2.5 7.8 4.2 5.5 6.5 4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
                <path d="M21.5 10.5C21.5 7.8 19.8 5.5 17.5 4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
                <path d="M9 16.5V5.5L20 3.5V14.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M9 9.5L20 7.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                <ellipse cx="6" cy="16.5" rx="3" ry="2.2" fill="#FFFFFF" stroke="currentColor" strokeWidth="1.8" transform="rotate(-15 6 16.5)" />
                <ellipse cx="17" cy="14.5" rx="3" ry="2.2" fill="#FFFFFF" stroke="currentColor" strokeWidth="1.8" transform="rotate(-15 17 14.5)" />
              </svg>
            </div>
          </div>

          {/* Titre et Artiste en bas sur dégradé sombre */}
          <div className="absolute inset-x-0 bottom-0 p-2 sm:p-2.5 bg-gradient-to-t from-black/95 via-black/60 to-transparent">
            <p className="text-[10px] sm:text-xs font-bold text-white truncate drop-shadow-sm">{file.name}</p>
            <p className="text-[9px] text-amber-300/90 font-semibold truncate">{file.artist || file.source || 'Fichier Audio'}</p>
          </div>
        </div>

        {/* Barre supérieure : Bouton 3 traits, Checkbox & Badge Sécurisé */}
        <div className={`absolute top-1.5 sm:top-2 left-1.5 sm:left-2 flex items-center gap-1.5 ${isMenuOpen ? 'z-[80]' : 'z-20'}`}>
          <div className={`relative studycloud-sec-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
            <button
              type="button"
              id={`sec-menu-trigger-${file.id}`}
              disabled={selectedIds.size > 0}
              onClick={(e) => {
                e.stopPropagation();
                if (selectedIds.size > 0) return;
                setActiveMenuFileId(prev => prev === file.id ? null : file.id);
              }}
              className={`p-1 sm:p-1.2 rounded-lg bg-black/75 text-white border transition-all flex items-center justify-center shadow-lg backdrop-blur-sm ${selectedIds.size > 0
                ? 'opacity-20 cursor-not-allowed pointer-events-none'
                : 'hover:bg-black cursor-pointer active:scale-90'
                } ${isMenuOpen ? 'border-amber-400 ring-2 ring-amber-400/50 bg-black' : 'border-white/30'
                }`}
              title={selectedIds.size > 0 ? "Menu désactivé en mode sélection" : "Options (3 traits)"}
            >
              <Menu className="w-3.5 h-3.5 stroke-[2.2]" />
            </button>
            {isMenuOpen && selectedIds.size === 0 && renderOptionsMenu(file, document.getElementById(`sec-menu-trigger-${file.id}`))}
          </div>

          <button
            type="button"
            onClick={(e) => toggleSelect(file.id, e)}
            className="p-1 rounded-md bg-black/60 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
            title={isChecked ? "Désélectionner" : "Sélectionner"}
          >
            {isChecked ? (
              <CheckSquare className="w-4 h-4 fill-amber-400 text-stone-950" />
            ) : (
              <Square className="w-4 h-4 text-white" />
            )}
          </button>

          <span className="p-1 rounded-md bg-black/75 text-emerald-400 border border-emerald-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Protégé">
            <Lock className="w-3 h-3 text-blue-400" />
          </span>
        </div>

        {/* Haut droit : Taille */}
        <div className="absolute top-1.5 sm:top-2 right-1.5 sm:right-2 z-10">
          <span className="text-[10px] sm:text-xs font-black text-white bg-black/70 px-1.5 py-0.5 rounded border border-white/20 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] tracking-tight">
            {file.size || 'Audio'}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE IMAGE AUTHENTIQUE (aspect-[3/4] comme les documents, vignette réelle, bouton 3 traits)
  // =========================================================================
  // CARTE IMAGE SÉCURISÉE (aspect-[4/5], ImageCardPreview & Titre en dégradé)
  // =========================================================================
  const renderImageCard = (file: FileItem, index?: number) => {
    const isMenuOpen = activeMenuFileId === file.id;
    const isChecked = selectedIds.has(file.id);
    const isCurrentViewer = selectedFile?.id === file.id;
    const uploadLock = getLockInfo(file);

    return (
      <div
        key={file.id}
        onClick={() => {
          if (uploadLock.isLocked) return;
          if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group relative aspect-[4/5] rounded-xl sm:rounded-2xl bg-[#0A0E18] border transition-all duration-200 select-none ${uploadLock.isLocked ? 'opacity-50 pointer-events-none cursor-not-allowed' : 'cursor-pointer'} ${isChecked
          ? 'border-emerald-400 ring-4 ring-emerald-400/90 shadow-2xl scale-[1.02]'
          : isCurrentViewer
            ? 'border-blue-500 ring-4 ring-blue-500/80 shadow-2xl scale-[1.02]'
            : isMenuOpen
              ? 'border-blue-400 ring-2 ring-blue-400/40 shadow-2xl'
              : 'border-white/10 hover:border-emerald-500/50 shadow-md'
          } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
      >
        <UploadLockOverlay lock={uploadLock} />
        {/* Conteneur média interne : arrondit l'image sans couper le menu déroulant */}
        <div className="absolute inset-0 rounded-xl sm:rounded-2xl overflow-hidden pointer-events-none">
          <ImageCardPreview img={file as any} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/20 group-hover:bg-black/5 transition-colors" />

          {/* Titre en bas avec fond gradient sombre */}
          <div className="absolute inset-x-0 bottom-0 p-1 sm:p-2 bg-gradient-to-t from-black/95 via-black/50 to-transparent">
            <p className="text-[8.5px] sm:text-[11px] font-bold text-white truncate drop-shadow-sm">
              {file.name}
            </p>
          </div>
        </div>

        {/* Barre supérieure : Bouton 3 traits, Checkbox */}
        <div className="absolute top-1 sm:top-2 left-1 sm:left-2 z-20 flex items-center gap-1 sm:gap-1.5">
          <div className={`relative studycloud-sec-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
            <button
              type="button"
              id={`sec-menu-trigger-${file.id}`}
              disabled={selectedIds.size > 0}
              onClick={(e) => {
                e.stopPropagation();
                if (selectedIds.size > 0) return;
                setActiveMenuFileId(prev => prev === file.id ? null : file.id);
              }}
              className={`p-0.5 sm:p-1.2 rounded-md sm:rounded-lg bg-black/75 text-white border border-white/30 transition-all flex items-center justify-center shadow-lg backdrop-blur-sm cursor-pointer active:scale-90 hover:bg-black ${isMenuOpen ? 'border-blue-400 ring-2 ring-blue-400/50 bg-black' : ''
                }`}
              title="Options (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>
            {isMenuOpen && selectedIds.size === 0 && renderOptionsMenu(file, document.getElementById(`sec-menu-trigger-${file.id}`))}
          </div>

          <button
            type="button"
            onClick={(e) => toggleSelect(file.id, e)}
            className="p-0.5 sm:p-1 rounded-md bg-black/60 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
            title={isChecked ? "Désélectionner" : "Sélectionner"}
          >
            {isChecked ? (
              <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-emerald-400 text-stone-950" />
            ) : (
              <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
            )}
          </button>
        </div>

        {/* Haut droit : Badge Sécurisé / Taille */}
        <div className="absolute top-1 sm:top-2 right-1 sm:right-2 z-10 flex items-center gap-1">
          <span className="p-0.5 sm:p-1 rounded-md bg-black/75 text-emerald-400 border border-emerald-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Protégé">
            <Lock className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-blue-400" />
          </span>
          <span className="text-[8px] sm:text-xs font-black text-white bg-black/60 px-1 sm:px-1.5 py-0.5 rounded border border-white/20 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] tracking-tight">
            {file.size || 'HD'}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE VIDÉO AUTHENTIQUE (aspect-[4/5], VideoCardPreview, bouton play central)
  // =========================================================================
  const renderVideoCard = (file: FileItem, index?: number) => {
    const isMenuOpen = activeMenuFileId === file.id;
    const isChecked = selectedIds.has(file.id);
    const isCurrentViewer = selectedFile?.id === file.id;
    const uploadLock = getLockInfo(file);

    return (
      <div
        key={file.id}
        onClick={() => {
          if (uploadLock.isLocked) return;
          if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group relative aspect-[4/5] rounded-xl sm:rounded-2xl bg-[#0A0E18] border transition-all duration-200 select-none ${uploadLock.isLocked ? 'opacity-50 pointer-events-none cursor-not-allowed' : 'cursor-pointer'} ${isChecked
          ? 'border-purple-400 ring-4 ring-purple-400/90 shadow-2xl scale-[1.02]'
          : isCurrentViewer
            ? 'border-blue-500 ring-4 ring-blue-500/80 shadow-2xl scale-[1.02]'
            : isMenuOpen
              ? 'border-blue-400 ring-2 ring-blue-400/40 shadow-2xl'
              : 'border-white/10 hover:border-purple-500/50 shadow-md'
          } ${isMenuOpen ? 'z-50 relative overflow-visible' : 'z-10 overflow-hidden'}`}
      >
        <UploadLockOverlay lock={uploadLock} />
        {/* Conteneur média interne : arrondit la vignette sans couper le menu déroulant */}
        <div className="absolute inset-0 rounded-xl sm:rounded-2xl overflow-hidden pointer-events-none">
          <VideoCardPreview vid={file} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/30 group-hover:bg-black/15 transition-colors" />

          {/* Bouton play blanc circulaire avec triangle noir au centre */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-7 h-7 sm:w-11 sm:h-11 rounded-full bg-white/95 text-stone-950 flex items-center justify-center shadow-2xl group-hover:scale-115 transition-transform duration-200">
              <Play className="w-3.5 h-3.5 sm:w-5 sm:h-5 fill-stone-950 translate-x-0.5" />
            </div>
          </div>

          {/* Titre en bas avec fond gradient sombre */}
          <div className="absolute inset-x-0 bottom-0 p-1 sm:p-2 bg-gradient-to-t from-black/95 via-black/50 to-transparent">
            <p className="text-[8.5px] sm:text-[11px] font-bold text-white truncate drop-shadow-sm">
              {file.name}
            </p>
          </div>
        </div>

        {/* Barre supérieure : Bouton 3 traits, Checkbox */}
        <div className="absolute top-1 sm:top-2 left-1 sm:left-2 z-20 flex items-center gap-1 sm:gap-1.5">
          <div className={`relative studycloud-sec-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
            <button
              type="button"
              id={`sec-menu-trigger-${file.id}`}
              disabled={selectedIds.size > 0}
              onClick={(e) => {
                e.stopPropagation();
                if (selectedIds.size > 0) return;
                setActiveMenuFileId(prev => prev === file.id ? null : file.id);
              }}
              className={`p-0.5 sm:p-1.2 rounded-md sm:rounded-lg bg-black/75 text-white border border-white/30 transition-all flex items-center justify-center shadow-lg backdrop-blur-sm cursor-pointer active:scale-90 hover:bg-black ${isMenuOpen ? 'border-blue-400 ring-2 ring-blue-400/50 bg-black' : ''
                }`}
              title="Options (3 traits)"
            >
              <Menu className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2]" />
            </button>
            {isMenuOpen && selectedIds.size === 0 && renderOptionsMenu(file, document.getElementById(`sec-menu-trigger-${file.id}`))}
          </div>

          <button
            type="button"
            onClick={(e) => toggleSelect(file.id, e)}
            className="p-0.5 sm:p-1 rounded-md bg-black/60 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
            title={isChecked ? "Désélectionner" : "Sélectionner"}
          >
            {isChecked ? (
              <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-purple-400 text-stone-950" />
            ) : (
              <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
            )}
          </button>
        </div>

        {/* Haut droit : Badge Sécurisé / Taille */}
        <div className="absolute top-1 sm:top-2 right-1 sm:right-2 z-10 flex items-center gap-1">
          <span className="p-0.5 sm:p-1 rounded-md bg-black/75 text-emerald-400 border border-emerald-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Protégé">
            <Lock className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-blue-400" />
          </span>
          <span className="text-[8px] sm:text-xs font-black text-white bg-black/60 px-1 sm:px-1.5 py-0.5 rounded border border-white/20 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] tracking-tight">
            {file.size || 'HD'}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE DOCUMENT AUTHENTIQUE (aspect-[3/4], thème couleur, DocumentCardPreview)
  // =========================================================================
  const renderDocumentCard = (file: FileItem, index?: number) => {
    const isMenuOpen = activeMenuFileId === file.id;
    const isChecked = selectedIds.has(file.id);
    const isCurrentViewer = selectedFile?.id === file.id;
    const uploadLock = getLockInfo(file);
    const theme = getDocumentTheme(file.extension || (file.name.includes('.') ? file.name.split('.').pop() || 'PDF' : 'PDF'));

    return (
      <div
        key={file.id}
        style={{ background: theme.bg }}
        onClick={() => {
          if (uploadLock.isLocked) return;
          if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group aspect-[3/4] ${theme.border} rounded-2xl p-2 sm:p-2.5 flex flex-col justify-between ${theme.shadow} transition-all relative select-none ${uploadLock.isLocked ? 'opacity-50 pointer-events-none cursor-not-allowed' : 'cursor-pointer'} ${isChecked
          ? 'ring-4 ring-white/90 shadow-2xl scale-[1.02] z-20'
          : isCurrentViewer
            ? 'ring-4 ring-blue-400 shadow-2xl scale-[1.02] z-20'
            : isMenuOpen
              ? 'ring-4 ring-blue-400/80 shadow-2xl z-[100] relative overflow-visible'
              : 'hover:scale-[1.01] shadow-md active:scale-98 z-10 overflow-hidden'
          }`}
      >
        <UploadLockOverlay lock={uploadLock} />
        {/* Barre supérieure : Bouton 3 traits, Checkbox & Badge Sécurisé / Taille */}
        <div className={`${isMenuOpen ? 'relative z-[80]' : 'relative z-20'} flex items-center justify-between gap-1`}>
          <div className="flex items-center gap-1">
            <div className={`relative studycloud-sec-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
              <button
                type="button"
                id={`sec-menu-trigger-${file.id}`}
                disabled={selectedIds.size > 0}
                onClick={(e) => {
                  e.stopPropagation();
                  if (selectedIds.size > 0) return;
                  setActiveMenuFileId(prev => prev === file.id ? null : file.id);
                }}
                className={`p-1.5 rounded-lg bg-black/80 text-white border transition-all shadow-md ${selectedIds.size > 0
                  ? 'opacity-20 cursor-not-allowed pointer-events-none'
                  : 'hover:bg-black cursor-pointer active:scale-90'
                  } ${isMenuOpen ? 'border-blue-400 ring-2 ring-blue-400/50 bg-black' : 'border-white/20'
                  }`}
                title={selectedIds.size > 0 ? "Menu désactivé en mode sélection" : "Options"}
              >
                <Menu className="w-3.5 h-3.5 stroke-[2.2]" />
              </button>
              {isMenuOpen && selectedIds.size === 0 && renderOptionsMenu(file, document.getElementById(`sec-menu-trigger-${file.id}`))}
            </div>

            <button
              type="button"
              onClick={(e) => toggleSelect(file.id, e)}
              className="p-1 rounded-md bg-black/60 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
              title={isChecked ? "Désélectionner" : "Sélectionner"}
            >
              {isChecked ? (
                <CheckSquare className="w-4 h-4 fill-white text-stone-950" />
              ) : (
                <Square className="w-4 h-4 text-white" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <span className="p-0.5 rounded bg-black/60 text-blue-300 border border-blue-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Protégé">
              <Lock className="w-2.5 h-2.5 text-blue-300" />
            </span>
            <span className="text-[7.5px] sm:text-[8px] font-bold bg-black/40 text-white border border-black/20 px-1.5 py-0.5 rounded shadow-sm">
              {file.size || '0 o'}
            </span>
          </div>
        </div>

        {/* Cadre d'aperçu du document */}
        <div className="flex-1 w-full my-1.5 overflow-hidden rounded-lg bg-white relative shadow-inner border border-white/20 flex flex-col justify-between pointer-events-none">
          <DocumentCardPreview doc={file as any} />
        </div>

        {/* Titre unique en bas */}
        <div className="px-0.5 mb-1 relative z-10">
          <p className="text-[9px] sm:text-[10px] font-black text-white truncate drop-shadow-md" title={file.name}>
            {file.name}
          </p>
        </div>

        {/* Pied de carte : typeBadge et bouton de déverrouillage / téléchargement */}
        <div className="flex items-center justify-between pt-1 border-t border-white/20 gap-1 relative z-10">
          <span className={`text-[7px] sm:text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0 border ${theme.badge}`}>
            {theme.typeBadge}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleRestore(file);
              }}
              className="p-1 rounded-md bg-black/40 hover:bg-emerald-500/30 text-emerald-400 border border-white/20 transition-all cursor-pointer active:scale-95"
              title="Déverrouiller vers l'emplacement d'origine"
            >
              <Unlock className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDownload(file);
              }}
              className="p-1 rounded-md bg-black/40 hover:bg-white/20 text-white border border-white/20 transition-all cursor-pointer active:scale-95"
              title="Télécharger"
            >
              <Download className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // CARTE DOSSIER / CLASSEUR 3D AUTHENTIQUE (aspect-[3/4] comme les documents, Classeur3DFolderCard)
  // =========================================================================
  const renderClasseurCard = (file: FileItem, index?: number) => {
    const isMenuOpen = activeMenuFileId === file.id;
    const isChecked = selectedIds.has(file.id);
    const isCurrentViewer = selectedFile?.id === file.id;
    const meta = (file as any).metadata || {};
    const folderData = {
      id: file.id,
      name: file.name,
      model: Number(meta.model || meta.modelId || meta.model_id || 1),
      modelId: meta.model_id || meta.modelId || '1',
      primaryColor: meta.primary_color || meta.primaryColor || '#2563EB',
      accentColor: meta.accent_color || meta.accentColor || '#3B82F6',
      iconName: meta.icon_name || meta.iconName || 'Folder',
      textDark: Boolean(meta.text_dark ?? meta.textDark),
      displayOrder: meta.display_order || 0,
      zoomLevel: meta.zoom_level || 10,
      itemCount: meta.itemCount || meta.containedFiles?.length || 0,
    };

    return (
      <div
        key={file.id}
        onClick={() => {
          if (selectedFile?.id === file.id) {
            setSelectedFile(null);
            setIsViewerMaximized(false);
            resetViewerExpand();
          } else {
            setSelectedFile(file);
          }
        }}
        className={`group aspect-[3/4] rounded-2xl bg-[#0A0D18] border transition-all flex flex-col justify-between shadow-md select-none cursor-pointer ${isMenuOpen
          ? 'z-[100] relative overflow-visible'
          : isChecked
            ? 'z-20 relative overflow-hidden'
            : 'z-10 relative overflow-hidden'
          } ${isChecked
            ? 'border-orange-400 ring-4 ring-orange-400/90 shadow-2xl scale-[1.02]'
            : isCurrentViewer
              ? 'border-blue-500 ring-4 ring-blue-500/80 shadow-2xl scale-[1.02]'
              : isMenuOpen
                ? 'border-blue-400 ring-2 ring-blue-400/40 shadow-2xl'
                : 'border-white/10 hover:border-orange-400/50 hover:scale-[1.01]'
          }`}
      >
        {/* Barre supérieure : Bouton 3 traits, Checkbox & Badge Sécurisé */}
        <div className={`${isMenuOpen ? 'relative z-[80]' : 'relative z-20'} p-2 flex items-center justify-between gap-1`}>
          <div className="flex items-center gap-1.5">
            <div className={`relative studycloud-sec-menu-trigger ${isMenuOpen ? 'z-[90]' : 'z-10'}`}>
              <button
                type="button"
                id={`sec-menu-trigger-${file.id}`}
                disabled={selectedIds.size > 0}
                onClick={(e) => {
                  e.stopPropagation();
                  if (selectedIds.size > 0) return;
                  setActiveMenuFileId(prev => prev === file.id ? null : file.id);
                }}
                className={`p-1.5 rounded-lg bg-black/80 text-white border transition-all shadow-md ${selectedIds.size > 0
                  ? 'opacity-20 cursor-not-allowed pointer-events-none'
                  : 'hover:bg-black cursor-pointer active:scale-90'
                  } ${isMenuOpen ? 'border-orange-400 ring-2 ring-orange-400/50 bg-black' : 'border-white/20'
                  }`}
                title={selectedIds.size > 0 ? "Menu désactivé en mode sélection" : "Options"}
              >
                <Menu className="w-3.5 h-3.5 stroke-[2.2]" />
              </button>
              {isMenuOpen && selectedIds.size === 0 && renderOptionsMenu(file, document.getElementById(`sec-menu-trigger-${file.id}`))}
            </div>

            <button
              type="button"
              onClick={(e) => toggleSelect(file.id, e)}
              className="p-1 rounded-md bg-black/60 text-white hover:scale-110 transition-transform cursor-pointer backdrop-blur-sm border border-white/20"
              title={isChecked ? "Désélectionner" : "Sélectionner"}
            >
              {isChecked ? (
                <CheckSquare className="w-4 h-4 fill-orange-400 text-stone-950" />
              ) : (
                <Square className="w-4 h-4 text-white" />
              )}
            </button>
          </div>

          <span className="p-1 rounded-md bg-black/75 text-emerald-400 border border-emerald-400/40 shadow-sm flex items-center justify-center backdrop-blur-sm" title="Protégé">
            <Lock className="w-3 h-3 text-blue-400" />
          </span>
        </div>

        {/* Représentation 3D du dossier */}
        <div className="w-full flex-1 flex items-center justify-center py-1 pointer-events-none min-h-0 overflow-hidden">
          <div className="w-20 sm:w-24 drop-shadow-lg group-hover:scale-105 transition-transform duration-200">
            <Classeur3DFolderCard folder={folderData as any} />
          </div>
        </div>

        {/* Nom du dossier en bas (z-10 pour ne JAMAIS chevaucher le menu déroulant z-[150]) */}
        <div className="relative z-10 p-1.5 bg-black/70 backdrop-blur-md border-t border-white/10 text-center">
          <p className="text-xs font-bold text-white truncate" title={file.name}>
            {file.name}
          </p>
          <p className="text-[9px] text-slate-400">
            {file.size || (folderData.itemCount > 0 ? `${folderData.itemCount} élément${folderData.itemCount > 1 ? 's' : ''}` : 'Dossier sécurisé')}
          </p>
        </div>
      </div>
    );
  };

  // Icône selon catégorie
  const renderCategoryIcon = (category: string) => {
    switch (category) {
      case 'images':
        return <ImageIcon className="w-5 h-5 text-purple-400" />;
      case 'videos':
        return <Film className="w-5 h-5 text-amber-400" />;
      case 'audio':
        return <Music className="w-5 h-5 text-emerald-400" />;
      default:
        return <FileText className="w-5 h-5 text-blue-400" />;
    }
  };

  return (
    <div className={`flex-1 flex flex-col w-full ${selectedFile ? 'h-full min-h-full flex-1 overflow-hidden max-md:bg-[#04060A] bg-stone-100 overscroll-none' : 'min-h-screen bg-stone-100'} text-stone-900 select-none animate-in fade-in duration-200`}>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImport}
        multiple
        className="hidden"
      />

      {/* EN-TÊTE FIXE DU DOSSIER SÉCURISÉ */}
      <header className={`sticky top-0 z-30 w-full bg-stone-100/95 backdrop-blur-md px-2 sm:px-6 md:px-10 lg:px-12 py-2 sm:py-2.5 border-b border-stone-200 shadow-sm ${(isViewerMaximized && selectedFile) ? 'hidden' : (selectedFile ? 'hidden md:block' : '')}`}>
        <div className="w-full flex items-center justify-between gap-1.5 sm:gap-4">
          {/* Bloc Gauche : Retour et Titre */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isViewerMaximized) {
                  setIsViewerMaximized(false);
                } else if (selectedFile) {
                  setSelectedFile(null);
                } else {
                  onBack();
                }
              }}
              className="flex items-center gap-1.5 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-full bg-[#04060A] hover:bg-[#121826] text-white border border-stone-700/50 transition-all cursor-pointer active:scale-95 shadow-sm font-bold text-xs"
              title={isViewerMaximized ? "Réduire la vue" : selectedFile ? "Fermer le lecteur" : "Retour au gestionnaire de fichiers"}
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
              <span className="hidden xs:inline">{isViewerMaximized ? "Réduire" : selectedFile ? "Fermer" : "Retour"}</span>
            </button>

            <div className="hidden sm:block">
              <h1 className="text-xs sm:text-sm md:text-base font-black text-stone-900 leading-tight">
                Dossier sécurisé
              </h1>
              <p className={`text-[10px] sm:text-[11px] font-semibold leading-tight ${isUnlocked ? 'text-emerald-600' : 'text-blue-600'}`}>
                {isUnlocked ? `${secureFiles.length} fichier(s) protégé(s) • ${formattedSecureSize}` : 'Coffre-fort verrouillé'}
              </p>
            </div>
          </div>

          {/* Bloc Milieu : Barre de Recherche (visible quand déverrouillé) */}
          {isUnlocked && (
            <div className="flex-1 min-w-0 max-w-xs sm:max-w-sm md:max-w-md mx-auto relative flex items-center px-0.5 sm:px-2">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 absolute left-2.5 sm:left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un fichier protégé..."
                className="w-full min-w-0 bg-white border border-stone-300 focus:border-blue-500 rounded-full pl-7 sm:pl-9 pr-6 sm:pr-8 py-1 sm:py-1.5 text-[11px] sm:text-xs text-stone-800 placeholder:text-stone-400 focus:outline-none shadow-sm transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 sm:right-3.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                >
                  <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Bloc Droite : Actions */}
          <div className="shrink-0 flex items-center gap-1 sm:gap-2">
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

            {isUnlocked && (
              <>
                {/* Menu 3 traits général */}
                <div className="relative studycloud-sec-menu-trigger">
                  <button
                    type="button"
                    onClick={() => setIsHeaderMenuOpen(!isHeaderMenuOpen)}
                    className={`flex items-center justify-center w-7 h-7 sm:w-9 sm:h-9 rounded-full border transition-all cursor-pointer active:scale-95 shadow-sm ${isHeaderMenuOpen
                      ? 'bg-blue-600 text-white border-blue-400'
                      : 'bg-[#182032] hover:bg-[#222c44] text-white border-stone-700/50'
                      }`}
                    title="Options du dossier sécurisé (3 traits)"
                  >
                    <Menu className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                  </button>

                  {isHeaderMenuOpen && (
                    <div
                      className="studycloud-sec-menu-panel absolute right-0 top-11 z-[150] w-64 bg-[#0A0F1D] border-2 border-blue-500/90 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.98),0_0_25px_rgba(59,130,246,0.35)] text-white animate-in fade-in zoom-in-95 duration-150 overflow-hidden flex flex-col p-1 text-xs font-bold"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="px-3 py-2 bg-[#0E1527] border-b border-blue-500/25 flex items-center justify-between">
                        <span className="text-white font-black">Options du Dossier</span>
                        <button
                          type="button"
                          onClick={() => setIsHeaderMenuOpen(false)}
                          className="p-1 rounded text-slate-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="py-1 divide-y divide-white/5">
                        <button
                          type="button"
                          onClick={() => {
                            selectAll();
                            setIsHeaderMenuOpen(false);
                          }}
                          className="w-full px-3 py-2 flex items-center gap-2.5 text-amber-300 hover:bg-amber-500/15 transition-colors cursor-pointer text-left"
                        >
                          <CheckSquare className="w-4 h-4 text-amber-300" />
                          <span>{selectedIds.size === displayedFiles.length && displayedFiles.length > 0 ? 'Tout décocher' : 'Tout cocher (Sélectionner tout)'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            setIsHeaderMenuOpen(false);
                            if (selectedIds.size > 0) {
                              await handleBatchRestore();
                            } else {
                              const toUnlock = [...displayedFiles];
                              setSecureFiles(prev => prev.filter(f => !toUnlock.some(u => u.id === f.id)));
                              setSelectedIds(new Set());
                              if (selectedFile && toUnlock.some(u => u.id === selectedFile.id)) setSelectedFile(null);
                              CloudDataStore.restoreFromSecure(toUnlock);
                              await CloudStorageAPI.restoreFromSecureFolder(toUnlock.map(f => f.id)).catch(() => { });
                              showToast(`${toUnlock.length} fichier(s) déverrouillé(s) avec succès 🔓`);
                            }
                          }}
                          className="w-full px-3 py-2 flex items-center gap-2.5 text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer text-left"
                        >
                          <Unlock className="w-4 h-4 text-emerald-400" />
                          <span>{selectedIds.size > 0 ? `Tout déverrouiller (${selectedIds.size} cochés)` : `Tout déverrouiller (${displayedFiles.length} fichiers)`}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            setIsHeaderMenuOpen(false);
                            if (selectedIds.size > 0) {
                              await handleBatchTrash();
                            } else {
                              const toTrash = [...displayedFiles];
                              setSecureFiles(prev => prev.filter(f => !toTrash.some(t => t.id === f.id)));
                              setSelectedIds(new Set());
                              if (selectedFile && toTrash.some(t => t.id === selectedFile.id)) setSelectedFile(null);
                              CloudDataStore.deleteSecureToTrash(toTrash);
                              await CloudStorageAPI.deleteSecureFilesToTrash(toTrash.map(f => f.id)).catch(() => { });
                              showToast(`${toTrash.length} fichier(s) déplacé(s) dans la corbeille 🗑️`);
                            }
                          }}
                          className="w-full px-3 py-2 flex items-center gap-2.5 text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer text-left"
                        >
                          <Trash2 className="w-4 h-4 text-rose-400" />
                          <span>{selectedIds.size > 0 ? `Tout mettre à la corbeille (${selectedIds.size} cochés)` : `Tout mettre à la corbeille (${displayedFiles.length} fichiers)`}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsHeaderMenuOpen(false);
                            setShowChangePinModal(true);
                          }}
                          className="w-full px-3 py-2 flex items-center gap-2.5 text-slate-300 hover:bg-white/10 transition-colors cursor-pointer text-left"
                        >
                          <Settings className="w-4 h-4 text-slate-400" />
                          <span>Changer le code secret</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsHeaderMenuOpen(false);
                            setIsUnlocked(false);
                            setSelectedIds(new Set());
                            setSelectedFile(null);
                            showToast('Dossier sécurisé verrouillé 🔒');
                          }}
                          className="w-full px-3 py-2 flex items-center gap-2.5 text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer text-left"
                        >
                          <Lock className="w-4 h-4 text-red-400" />
                          <span>Verrouiller le coffre</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowChangePinModal(true)}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-200/80 hover:bg-stone-300 text-stone-700 text-xs font-bold transition-all cursor-pointer active:scale-95"
                  title="Modifier le code secret"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Changer de code</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsUnlocked(false);
                    setSelectedIds(new Set());
                    setSelectedFile(null);
                    showToast('Dossier sécurisé verrouillé 🔒');
                  }}
                  className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 rounded-full bg-red-500/15 text-red-600 hover:bg-red-500/25 border border-red-500/30 text-[11px] sm:text-xs font-bold transition-all cursor-pointer active:scale-95"
                  title="Verrouiller le coffre"
                >
                  <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span className="hidden sm:inline">Verrouiller</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* CONTENU PRINCIPAL */}
      {!isUnlocked ? (
        /* ÉCRAN DE VERROUILLAGE (Adapté mobile : défilement fluide et placement haut pour ne pas être masqué par le clavier) */
        <div className="flex-1 w-full overflow-y-auto flex flex-col items-center justify-start sm:justify-center p-3 sm:p-4 pt-4 sm:pt-6 pb-96 sm:pb-8">
          <div className="w-full max-w-sm rounded-3xl bg-white border border-stone-200 p-5 sm:p-8 shadow-xl text-center space-y-4 sm:space-y-5 transition-transform duration-200">
            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-2xl sm:rounded-3xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto shadow-sm">
              <KeyRound className="w-6 h-6 sm:w-8 sm:h-8 stroke-[2]" />
            </div>

            <div>
              <h2 className="text-base sm:text-lg font-black text-stone-800">
                {hasServerPin === false ? 'Créer votre code secret' : 'Déverrouiller le Dossier Sécurisé'}
              </h2>
              <p className="text-[11px] sm:text-xs text-stone-500 mt-1 leading-relaxed">
                {hasServerPin === false
                  ? 'Définissez un code secret à 4 caractères minimum pour protéger vos fichiers confidentiels.'
                  : 'Saisissez votre code secret pour accéder à votre coffre-fort confidentiel.'}
              </p>
            </div>

            <form onSubmit={handleUnlock} className="space-y-3 text-left">
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={securePinInput}
                  onChange={(e) => {
                    setSecurePinInput(e.target.value);
                    setPinError(null);
                  }}
                  onFocus={(e) => {
                    const target = e.target;
                    setTimeout(() => {
                      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 200);
                  }}
                  placeholder="Code secret (≥ 4 caractères)"
                  className="w-full bg-[#050812] border border-white/10 focus:border-blue-400 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none pr-10"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {hasServerPin === false && (
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={securePinConfirmInput}
                  onChange={(e) => {
                    setSecurePinConfirmInput(e.target.value);
                    setPinError(null);
                  }}
                  onFocus={(e) => {
                    const target = e.target;
                    setTimeout(() => {
                      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 200);
                  }}
                  placeholder="Confirmez le code secret"
                  className="w-full bg-[#050812] border border-white/10 focus:border-blue-400 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              )}

              {pinError && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-500">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{pinError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmittingPin}
                className="w-full py-2.5 rounded-xl bg-blue-500 hover:bg-blue-400 disabled:opacity-50 text-black font-black text-sm shadow-lg shadow-blue-500/20 transition-all active:scale-95 cursor-pointer"
              >
                {isSubmittingPin ? 'Vérification...' : (hasServerPin === false ? 'Enregistrer le code' : 'Déverrouiller')}
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* VUE DES FICHIERS PROTÉGÉS AVEC MODE SPLIT-SCREEN LATÉRAL (COMME DANS LA CORBEILLE) */
        <div className={`flex-1 flex flex-col md:flex-row w-full ${selectedFile ? 'h-full min-h-full flex-1 overflow-hidden max-md:bg-[#04060A]' : 'overflow-hidden flex-1'} relative`}>
          <main
            className={`overflow-y-auto bg-stone-100 py-4 pb-36 ${((isViewerMaximized || viewerExpandLevel >= 1) && selectedFile)
                ? 'hidden'
                : selectedFile
                  ? 'hidden md:block md:w-5/12 lg:w-5/12 xl:w-5/12 border-0 md:border-r border-stone-200 px-3 sm:px-4'
                  : 'flex-1 w-full px-3 sm:px-6 md:px-10 lg:px-12'
              }`}
          >
            {/* Filtres par catégorie et sélection */}
            {secureFiles.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${categoryFilter === 'all'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'bg-stone-200/80 hover:bg-stone-300 text-stone-700'
                      }`}
                  >
                    Tout ({categoryCounts.all})
                  </button>
                  {categoryCounts.audio > 0 && (
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('audio')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${categoryFilter === 'audio'
                        ? 'bg-amber-500 text-black shadow-md'
                        : 'bg-stone-200/80 hover:bg-stone-300 text-stone-700'
                        }`}
                    >
                      <Music className="w-3.5 h-3.5" />
                      <span>Audios ({categoryCounts.audio})</span>
                    </button>
                  )}
                  {categoryCounts.documents > 0 && (
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('documents')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${categoryFilter === 'documents'
                        ? 'bg-blue-500 text-white shadow-md'
                        : 'bg-stone-200/80 hover:bg-stone-300 text-stone-700'
                        }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Documents ({categoryCounts.documents})</span>
                    </button>
                  )}
                  {categoryCounts.images > 0 && (
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('images')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${categoryFilter === 'images'
                        ? 'bg-emerald-600 text-white shadow-md'
                        : 'bg-stone-200/80 hover:bg-stone-300 text-stone-700'
                        }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Images ({categoryCounts.images})</span>
                    </button>
                  )}
                  {categoryCounts.videos > 0 && (
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('videos')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${categoryFilter === 'videos'
                        ? 'bg-purple-600 text-white shadow-md'
                        : 'bg-stone-200/80 hover:bg-stone-300 text-stone-700'
                        }`}
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Vidéos ({categoryCounts.videos})</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectAll}
                    className="flex items-center gap-1.5 text-xs font-bold text-stone-600 hover:text-stone-900 px-2.5 py-1 rounded-lg hover:bg-stone-200 transition-colors"
                  >
                    {selectedIds.size === displayedFiles.length && displayedFiles.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                    ) : (
                      <Square className="w-4 h-4 text-stone-400" />
                    )}
                    <span>{selectedIds.size === displayedFiles.length && displayedFiles.length > 0 ? 'Tout désélectionner' : 'Tout sélectionner'}</span>
                  </button>
                </div>
              </div>
            )}

            {isSecureQueryLoading && secureFiles.length === 0 ? (
              <SkeletonCardGrid count={6} aspect="card" />
            ) : displayedFiles.length === 0 ? (
              <div className="py-24 flex flex-col items-center justify-center text-center max-w-md mx-auto">
                <div className="w-20 h-20 rounded-3xl bg-white border border-stone-200 flex items-center justify-center mb-4 shadow-sm">
                  <ShieldCheck className="w-10 h-10 text-blue-500 opacity-60 stroke-[1.5]" />
                </div>
                <h3 className="text-lg font-black text-stone-800 mb-1.5">
                  {searchQuery ? 'Aucun résultat trouvé' : 'Aucun fichier protégé dans cette catégorie'}
                </h3>
                <p className="text-xs sm:text-sm text-stone-500 mb-6 leading-relaxed">
                  {searchQuery
                    ? `Aucun fichier ne correspond à votre recherche "${searchQuery}".`
                    : 'Déplacez vos documents confidentiels, photos, vidéos ou notes secrètes ici depuis vos menus.'}
                </p>
              </div>
            ) : (
              <>
                <div
                  className={`grid gap-2 sm:gap-4 ${selectedFile
                    ? 'grid-cols-3 lg:grid-cols-3'
                    : 'grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
                    }`}
                >
                  {displayedFiles.slice(0, visibleCount).map((file, idx) => {
                    const fType = getFileType(file);
                    if (fType === 'audio') return renderAudioCard(file, idx);
                    if (fType === 'image') return renderImageCard(file, idx);
                    if (fType === 'video') return renderVideoCard(file, idx);
                    if (fType === 'folder') return renderClasseurCard(file, idx);
                    return renderDocumentCard(file, idx);
                  })}
                </div>

                {visibleCount < displayedFiles.length && (
                  <div className="flex justify-center pt-6 pb-4">
                    <button
                      type="button"
                      onClick={() => setVisibleCount(prev => prev + BATCH_SIZE)}
                      className="px-6 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-stone-200 text-sm font-semibold border border-stone-800 transition-all hover:scale-105 active:scale-95 shadow-md flex items-center gap-2 cursor-pointer"
                    >
                      <span>Charger plus de fichiers ({displayedFiles.length - visibleCount} restants)</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </main>

          {/* PANNEAU DE DROITE : LECTEUR / APERÇU DÉDIÉ (COMME DANS LA CORBEILLE) */}
          {selectedFile && (
            <aside
              className={`flex flex-col bg-[#04060A] text-white overflow-hidden shadow-2xl animate-in fade-in duration-150 ${viewerExpandLevel >= 2
                  ? 'fixed inset-0 z-50 w-screen h-screen'
                  : (isViewerMaximized || viewerExpandLevel >= 1)
                    ? 'w-full flex-1 h-full min-h-full min-h-0'
                    : 'w-full flex-1 h-full min-h-full min-h-0 md:w-7/12 lg:w-7/12 xl:w-7/12 border-0 md:border-l border-white/10'
                } ${(!isViewerMaximized && viewerExpandLevel < 1) ? 'md:w-7/12 md:border-l' : ''}`}
            >
              {renderDedicatedReader(selectedFile)}
            </aside>
          )}
        </div>
      )}

      {/* BARRE D'ACTIONS FLOTTANTE LORS DE LA SÉLECTION MULTIPLE */}
      {isUnlocked && selectedIds.size > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[95vw] bg-[#070A14] text-white border border-white/20 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 sm:gap-3 animate-in fade-in slide-in-from-bottom-4 duration-200 overflow-x-auto no-scrollbar">
          <span className="text-xs font-bold text-blue-400 shrink-0 whitespace-nowrap">
            {selectedIds.size} sélectionné{selectedIds.size > 1 ? 's' : ''}
          </span>

          <div className="h-4 w-px bg-white/20 shrink-0" />

          {/* Déverrouiller la sélection */}
          <button
            type="button"
            onClick={handleBatchRestore}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all cursor-pointer active:scale-95 shadow shrink-0 whitespace-nowrap"
            title="Restaurer vers les menus d'origine"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Tout déverrouiller</span>
          </button>

          {/* Supprimer vers la corbeille */}
          <button
            type="button"
            onClick={handleBatchTrash}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-all cursor-pointer active:scale-95 shadow shrink-0 whitespace-nowrap"
            title="Mettre dans la corbeille"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Tout à la corbeille</span>
          </button>

          {/* Annuler sélection */}
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="p-1.5 text-stone-400 hover:text-white shrink-0 cursor-pointer"
            title="Annuler la sélection"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MODAL DE MODIFICATION DU CODE PIN */}
      {showChangePinModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setShowChangePinModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white border border-stone-200 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                  <KeyRound className="w-5 h-5" />
                </div>
                <h3 className="text-base font-black text-stone-800">Modifier le code secret</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChangePinModal(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleChangePin} className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1">Ancien code secret</label>
                <input
                  type="password"
                  value={oldPinInput}
                  onChange={(e) => {
                    setOldPinInput(e.target.value);
                    setChangePinError(null);
                  }}
                  placeholder="Code actuel"
                  className="w-full bg-stone-50 border border-stone-300 focus:border-blue-500 rounded-xl px-3.5 py-2 text-xs text-stone-900 focus:outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1">Nouveau code secret (≥ 4 car.)</label>
                <input
                  type="password"
                  value={newPinInput}
                  onChange={(e) => {
                    setNewPinInput(e.target.value);
                    setChangePinError(null);
                  }}
                  placeholder="Nouveau code secret"
                  className="w-full bg-stone-50 border border-stone-300 focus:border-blue-500 rounded-xl px-3.5 py-2 text-xs text-stone-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1">Confirmez le nouveau code</label>
                <input
                  type="password"
                  value={confirmNewPinInput}
                  onChange={(e) => {
                    setConfirmNewPinInput(e.target.value);
                    setChangePinError(null);
                  }}
                  placeholder="Confirmez le nouveau code"
                  className="w-full bg-stone-50 border border-stone-300 focus:border-blue-500 rounded-xl px-3.5 py-2 text-xs text-stone-900 focus:outline-none"
                />
              </div>

              {changePinError && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{changePinError}</span>
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChangePinModal(false)}
                  className="flex-1 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-700 font-bold text-xs transition-colors"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isChangingPin}
                  className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs transition-all shadow-md active:scale-95"
                >
                  {isChangingPin ? 'Modification...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TOAST FLOTTANT */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0F1424] border border-blue-500/40 text-blue-300 px-4 py-2.5 rounded-full shadow-2xl text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <Check className="w-4 h-4 stroke-[3]" />
          <span>{toastMessage}</span>
        </div>
      )}
      <IncompatibleFormatModal
        info={incompatibleAlert}
        onClose={() => setIncompatibleAlert(null)}
      />
    </div>
  );
};
