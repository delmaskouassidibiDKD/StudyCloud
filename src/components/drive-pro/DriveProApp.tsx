import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  ChevronDown,
  Clock,
  Folder,
  FolderPlus,
  FolderUp,
  Globe,
  HardDrive,
  HelpCircle,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Menu,
  Search,
  Settings,
  Share2,
  Shield,
  Star,
  Trash2,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import JSZip from 'jszip';
import { ViewerSuperExpandButton } from '../ViewerSuperExpandButton';
import { resetViewerExpand, setViewerExpandLevel, useViewerExpandLevel } from '../../utils/viewerExpandManager';
import { useAuth } from '../../context/AuthContext';
import { DriveProAPI, DriveProApiError } from '../../services/driveProApi';
import { DriveProTopLogo } from './DriveProAppIcon';
import { DriveProFileIcon, DriveProFolderIcon, DriveProMiniFolderIcon } from './DriveProFileIcons';
import { DriveProDateRange, DriveProFilesSection } from './DriveProFilesSection';
import {
  DriveProConfirmModal,
  DriveProContextMenu,
  DriveProContextMenuState,
  DriveProMoveModal,
  DriveProNameModal,
  DriveProShareModal,
} from './DriveProModals';
import { DriveProCollisionModal, DriveProUploadManager } from './DriveProUploadManager';
import { DriveProPreviewPanel } from './DriveProPreviewPanel';
import {
  DriveProDashboardView,
  DriveProRecentActivityView,
  DriveProSettingsView,
  DriveProSharesView,
} from './DriveProSecondaryViews';
import {
  DriveProBootstrapData,
  DriveProBreadcrumb,
  DriveProCategory,
  DriveProFile,
  DriveProFolder,
  DriveProPreferences,
  DriveProSection,
  DriveProSortBy,
  DriveProSortDir,
  DriveProTypeFilter,
  DriveProUploadTask,
  DriveProViewMode,
  formatDriveBytes,
} from './types';

interface DriveProAppProps {
  onBack: () => void;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
  user?: { id?: string; email?: string; name?: string; avatar_url?: string } | null;
}

const SIDEBAR_CATEGORIES: Array<{
  id: DriveProCategory;
  labelFr: string;
  labelEn: string;
  color: string;
}> = [
  { id: 'files', labelFr: 'Fichiers', labelEn: 'Files', color: '#8FA3B3' },
  { id: 'images', labelFr: 'Images', labelEn: 'Images', color: '#E14972' },
  { id: 'documents', labelFr: 'Documents', labelEn: 'Documents', color: '#7E94A6' },
  { id: 'projects', labelFr: 'Projets', labelEn: 'Projects', color: '#1FC28B' },
  { id: 'design', labelFr: 'Design', labelEn: 'Design', color: '#E86A4A' },
  { id: 'other', labelFr: 'Autres', labelEn: 'Other', color: '#7D8E9C' },
];

const VIEW_MODE_STORAGE_KEY = 'studycloud_drive_pro_view_mode';

function makeTaskId(): string {
  return `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function computeDateBounds(range: DriveProDateRange): { dateFrom?: number; dateTo?: number } {
  const now = Date.now();
  if (range.preset === 'today') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return { dateFrom: start.getTime() };
  }
  if (range.preset === '7d') return { dateFrom: now - 7 * 24 * 3600 * 1000 };
  if (range.preset === '30d') return { dateFrom: now - 30 * 24 * 3600 * 1000 };
  if (range.preset === 'year') {
    const start = new Date(new Date().getFullYear(), 0, 1);
    return { dateFrom: start.getTime() };
  }
  if (range.preset === 'custom') {
    const out: { dateFrom?: number; dateTo?: number } = {};
    if (range.from) out.dateFrom = new Date(`${range.from}T00:00:00`).getTime();
    if (range.to) out.dateTo = new Date(`${range.to}T23:59:59`).getTime();
    return out;
  }
  return {};
}

export const DriveProApp: React.FC<DriveProAppProps> = ({ onBack, onOpenPricing, user }) => {
  const auth = useAuth();
  const viewerExpandLevel = useViewerExpandLevel();

  // État global & navigation
  const [bootstrap, setBootstrap] = useState<DriveProBootstrapData | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [activeSection, setActiveSection] = useState<DriveProSection>('files');
  const [activeCategory, setActiveCategory] = useState<DriveProCategory>('files');
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<DriveProBreadcrumb[]>([]);

  // Panneaux responsive
  const [sidebarOpenDesktop, setSidebarOpenDesktop] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Données de la vue Files / Favorites / Trash
  const [folders, setFolders] = useState<DriveProFolder[]>([]);
  const [files, setFiles] = useState<DriveProFile[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [isLoadingItems, setIsLoadingItems] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [itemsError, setItemsError] = useState<string | null>(null);

  // Préférences, filtres et recherche locale
  const [preferences, setPreferences] = useState<DriveProPreferences>(() => {
    let savedMode: DriveProViewMode = 'grid';
    try {
      if (localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'list') savedMode = 'list';
    } catch {}
    return { viewMode: savedMode, language: 'fr', sortBy: 'updated_at', sortDir: 'desc' };
  });
  const [typeFilter, setTypeFilter] = useState<DriveProTypeFilter>('all');
  const [dateRange, setDateRange] = useState<DriveProDateRange>({ preset: 'all', from: '', to: '' });
  const [localSearch, setLocalSearch] = useState('');
  const [debouncedLocalSearch, setDebouncedLocalSearch] = useState('');

  // Recherche globale TopBar
  const [globalSearch, setGlobalSearch] = useState('');
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [globalResults, setGlobalResults] = useState<{
    folders: Array<{ id: string; name: string; parentFolderId: string | null; shared: boolean }>;
    files: Array<{ id: string; name: string; folderId: string | null; extension: string; mimeType: string; sizeBytes: number; shared: boolean }>;
  }>({ folders: [], files: [] });

  // Menus TopBar (Profil, Notifications, Upload dropdown, Aide)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  // Sélection multiple
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Modales & panneaux actifs
  const [contextMenu, setContextMenu] = useState<DriveProContextMenuState | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{
    type: 'file' | 'folder';
    id: string;
    name: string;
    categoryTag: string;
  } | null>(null);
  const [moveTargets, setMoveTargets] = useState<Array<{ type: 'file' | 'folder'; id: string }>>([]);
  const [shareTarget, setShareTarget] = useState<{ type: 'file' | 'folder'; id: string; name: string } | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ file: DriveProFile; showDetails: boolean } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Upload manager & collisions
  const [uploadTasks, setUploadTasks] = useState<DriveProUploadTask[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [pendingCollisionBatch, setPendingCollisionBatch] = useState<{
    files: File[];
    folderId: string | null;
    collisions: string[];
  } | null>(null);

  // Toast discret
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Refs DOM
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const globalSearchRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const uploadMenuRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);

  const lang = preferences.language;

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3400);
  }, []);

  // Plein écran automatique à l'entrée (comme MaintPro) pour profiter de tout l'espace pro
  useEffect(() => {
    setViewerExpandLevel(2);
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Fermer les popovers au clic extérieur
  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      const node = e.target as Node;
      if (globalSearchRef.current && !globalSearchRef.current.contains(node)) setGlobalSearchOpen(false);
      if (profileRef.current && !profileRef.current.contains(node)) setProfileMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(node)) setNotifPopoverOpen(false);
      if (uploadMenuRef.current && !uploadMenuRef.current.contains(node)) setUploadMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  // Debounce recherche locale
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedLocalSearch(localSearch.trim()), 220);
    return () => window.clearTimeout(t);
  }, [localSearch]);

  // Recherche globale debouncée
  useEffect(() => {
    const q = globalSearch.trim();
    if (!q) {
      setGlobalResults({ folders: [], files: [] });
      setGlobalSearching(false);
      return;
    }
    setGlobalSearching(true);
    const t = window.setTimeout(() => {
      DriveProAPI.globalSearch(q)
        .then((res) => setGlobalResults({ folders: res.folders || [], files: res.files || [] }))
        .catch(() => setGlobalResults({ folders: [], files: [] }))
        .finally(() => setGlobalSearching(false));
    }, 240);
    return () => window.clearTimeout(t);
  }, [globalSearch]);

  // Chargement Bootstrap (user, quota serveur, compteurs, préférences)
  const loadBootstrap = useCallback(async () => {
    try {
      const res = await DriveProAPI.bootstrap();
      setBootstrap(res);
      setAuthRequired(false);
      if (res.preferences) {
        setPreferences((prev) => ({
          ...prev,
          ...res.preferences,
        }));
      }
    } catch (err) {
      if (err instanceof DriveProApiError && err.isAuthError) {
        setAuthRequired(true);
      }
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Chargement des dossiers & fichiers selon section/catégorie/filtres actifs
  const loadItems = useCallback(
    async (append = false) => {
      if (activeSection !== 'files' && activeSection !== 'favorites' && activeSection !== 'trash') {
        return;
      }
      const reqOffset = append ? nextOffset : 0;
      if (append) setIsLoadingMore(true);
      else {
        setIsLoadingItems(true);
        setItemsError(null);
      }

      try {
        const bounds = computeDateBounds(dateRange);
        const res = await DriveProAPI.listItems({
          scope: activeSection,
          folderId: activeSection === 'files' ? currentFolderId : null,
          category: activeSection === 'files' ? activeCategory : 'files',
          type: typeFilter,
          q: debouncedLocalSearch,
          dateFrom: bounds.dateFrom,
          dateTo: bounds.dateTo,
          sortBy: preferences.sortBy,
          sortDir: preferences.sortDir,
          limit: 50,
          offset: reqOffset,
        });
        setAuthRequired(false);
        setBreadcrumbs(res.breadcrumbs || []);
        setTotalCount(Number(res.totalCount || 0));
        setHasMore(Boolean(res.hasMore));
        setNextOffset(Number(res.nextOffset || 0));

        if (append) {
          setFiles((prev) => {
            const seen = new Set(prev.map((f) => f.id));
            const extra = (res.files || []).filter((f) => !seen.has(f.id));
            return [...prev, ...extra];
          });
        } else {
          setFolders(res.folders || []);
          setFiles(res.files || []);
          setSelectedKeys(new Set());
        }
      } catch (err: any) {
        if (err instanceof DriveProApiError && err.isAuthError) {
          setAuthRequired(true);
        } else {
          setItemsError(err?.message || 'Impossible de charger les fichiers.');
        }
      } finally {
        setIsLoadingItems(false);
        setIsLoadingMore(false);
      }
    },
    [
      activeSection,
      activeCategory,
      currentFolderId,
      typeFilter,
      dateRange,
      debouncedLocalSearch,
      preferences.sortBy,
      preferences.sortDir,
      nextOffset,
    ]
  );

  useEffect(() => {
    void loadItems(false);
  }, [
    activeSection,
    activeCategory,
    currentFolderId,
    typeFilter,
    dateRange,
    debouncedLocalSearch,
    preferences.sortBy,
    preferences.sortDir,
  ]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadItems(false), loadBootstrap()]);
  }, [loadItems, loadBootstrap]);

  const updatePreferences = useCallback(async (patch: Partial<DriveProPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(VIEW_MODE_STORAGE_KEY, next.viewMode);
      } catch {}
      DriveProAPI.savePreferences(next).catch(() => {});
      return next;
    });
  }, []);

  const handleOpenUpgrade = useCallback(() => {
    if (onOpenPricing) {
      resetViewerExpand();
      onOpenPricing('storage');
      return;
    }
    resetViewerExpand();
    window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab: 'storage' } }));
  }, [onOpenPricing]);

  // ============================================================================
  // TELEVERSEMENT RÉEL (Fichiers, Dossiers avec arborescence, Drag & Drop, Collisions)
  // ============================================================================

  const runSingleUploadTask = useCallback(
    async (task: DriveProUploadTask) => {
      setUploadTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, status: 'uploading', progress: 2, error: undefined } : t))
      );
      try {
        await DriveProAPI.uploadFileWithProgress({
          file: task.file,
          name: task.name,
          folderId: task.folderId,
          collision: task.collision,
          onXhrReady: (xhr) => {
            setUploadTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, xhr } : t)));
          },
          onProgress: ({ loaded, percent, speedBps }) => {
            setUploadTasks((prev) =>
              prev.map((t) =>
                t.id === task.id
                  ? {
                      ...t,
                      loadedBytes: loaded,
                      progress: percent,
                      speedBps,
                      status: percent >= 99 ? 'verifying' : 'uploading',
                    }
                  : t
              )
            );
          },
        });

        setUploadTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, status: 'done', progress: 100, xhr: undefined } : t))
        );
        await refreshAll();
      } catch (err: any) {
        const isAbort = err?.code === 'ABORTED';
        setUploadTasks((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status: isAbort ? 'cancelled' : 'error',
                  error: isAbort ? undefined : err?.message || 'Erreur lors du téléversement.',
                  xhr: undefined,
                }
              : t
          )
        );
        if (!isAbort) {
          showToast(err?.message || `Échec d'import pour ${task.name}`, 'err');
        }
      }
    },
    [refreshAll, showToast]
  );

  const enqueueFilesForUpload = useCallback(
    async (rawFiles: File[], targetFolderId: string | null, skipCollisionCheck = false, collisionMode: 'replace' | 'keep_both' = 'keep_both') => {
      if (rawFiles.length === 0) return;

      if (!skipCollisionCheck) {
        try {
          const check = await DriveProAPI.checkCollisions(
            targetFolderId,
            rawFiles.map((f) => f.name)
          );
          if (check.collisions && check.collisions.length > 0) {
            setPendingCollisionBatch({
              files: rawFiles,
              folderId: targetFolderId,
              collisions: check.collisions.map((c) => c.name),
            });
            return;
          }
        } catch {
          // Si la pré-vérification échoue, laisser le serveur trancher
        }
      }

      const newTasks: DriveProUploadTask[] = rawFiles.map((file) => ({
        id: makeTaskId(),
        file,
        name: file.name,
        sizeBytes: file.size,
        folderId: targetFolderId,
        collision: collisionMode,
        status: 'queued',
        progress: 0,
        loadedBytes: 0,
        speedBps: 0,
      }));

      setUploadTasks((prev) => [...newTasks, ...prev]);

      // Exécuter séquentiellement par lots de 2 pour garder la stabilité réseau et le quota exact
      for (const task of newTasks) {
        await runSingleUploadTask(task);
      }
    },
    [runSingleUploadTask]
  );

  // Import d'un dossier complet avec sa hiérarchie réelle (`webkitRelativePath`)
  const handleFolderUploadSelected = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const allFiles = Array.from(fileList);
      const baseFolderId = activeSection === 'files' ? currentFolderId : null;
      const folderCache = new Map<string, string | null>();
      folderCache.set('', baseFolderId);

      const ensureFolderPath = async (relDir: string): Promise<string | null> => {
        if (folderCache.has(relDir)) return folderCache.get(relDir)!;
        const segments = relDir.split('/').filter(Boolean);
        let parentId = baseFolderId;
        let acc = '';
        for (const seg of segments) {
          acc = acc ? `${acc}/${seg}` : seg;
          if (folderCache.has(acc)) {
            parentId = folderCache.get(acc)!;
            continue;
          }
          try {
            const created = await DriveProAPI.createFolder({ name: seg, parentFolderId: parentId });
            parentId = created.folder.id;
            folderCache.set(acc, parentId);
          } catch (e: any) {
            // Si le dossier existe déjà (409), le retrouver dans le parent
            const listing = await DriveProAPI.listItems({ scope: 'files', folderId: parentId, limit: 100 }).catch(() => null);
            const found = listing?.folders.find((f) => f.name.toLowerCase() === seg.toLowerCase());
            if (found) {
              parentId = found.id;
              folderCache.set(acc, parentId);
            } else {
              throw e;
            }
          }
        }
        return parentId;
      };

      showToast(`Préparation de l'import du dossier (${allFiles.length} fichier(s))…`);
      for (const file of allFiles) {
        const rel = String((file as any).webkitRelativePath || '');
        const lastSlash = rel.lastIndexOf('/');
        const dirPart = lastSlash > 0 ? rel.slice(0, lastSlash) : '';
        try {
          const destId = await ensureFolderPath(dirPart);
          await enqueueFilesForUpload([file], destId, true, 'keep_both');
        } catch (err: any) {
          showToast(err?.message || `Erreur sur ${file.name}`, 'err');
        }
      }
    },
    [activeSection, currentFolderId, enqueueFilesForUpload, showToast]
  );

  // ============================================================================
  // TÉLÉCHARGEMENT (Fichier unique signé, Dossier ZIP, Sélection multiple ZIP)
  // ============================================================================

  const handleDownloadFile = useCallback(
    async (file: DriveProFile, versionId?: string) => {
      try {
        const res = await DriveProAPI.getSignedUrl(file.id, { download: true, versionId });
        const a = document.createElement('a');
        a.href = res.url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast(`Téléchargement lancé : ${file.name}`);
      } catch (err: any) {
        showToast(err?.message || 'Téléchargement impossible.', 'err');
      }
    },
    [showToast]
  );

  const handleDownloadFolderZip = useCallback(
    async (folder: DriveProFolder) => {
      try {
        showToast(`Préparation de l’archive ${folder.name}.zip…`);
        const manifest = await DriveProAPI.getFolderFilesManifest(folder.id);
        if (!manifest.files || manifest.files.length === 0) {
          showToast('Ce dossier ne contient aucun fichier à archiver.', 'err');
          return;
        }
        const zip = new JSZip();
        for (const entry of manifest.files) {
          const resp = await fetch(entry.url);
          if (resp.ok) {
            zip.file(entry.relativePath, await resp.arrayBuffer());
          }
        }
        const blob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${folder.name.replace(/[^a-z0-9_-]/gi, '_')}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        showToast(`Archive ${folder.name}.zip téléchargée.`);
      } catch (err: any) {
        showToast(err?.message || 'Impossible de générer l’archive ZIP.', 'err');
      }
    },
    [showToast]
  );

  // ============================================================================
  // ACTIONS CONTEXTUELLES & SÉLECTION MULTIPLE
  // ============================================================================

  const parseSelectedItems = useCallback((): Array<{ type: 'file' | 'folder'; id: string }> => {
    return Array.from(selectedKeys)
      .map((k) => {
        const [type, ...rest] = k.split(':');
        return { type: type === 'folder' ? ('folder' as const) : ('file' as const), id: rest.join(':') };
      })
      .filter((x) => Boolean(x.id));
  }, [selectedKeys]);

  const handleBatchDownload = useCallback(async () => {
    const items = parseSelectedItems();
    if (items.length === 0) return;
    if (items.length === 1 && items[0].type === 'file') {
      const f = files.find((x) => x.id === items[0].id);
      if (f) await handleDownloadFile(f);
      return;
    }
    if (items.length === 1 && items[0].type === 'folder') {
      const d = folders.find((x) => x.id === items[0].id);
      if (d) await handleDownloadFolderZip(d);
      return;
    }
    try {
      showToast(`Création de l’archive (${items.length} éléments)…`);
      const zip = new JSZip();
      for (const it of items) {
        if (it.type === 'file') {
          const f = files.find((x) => x.id === it.id);
          if (!f) continue;
          const signed = await DriveProAPI.getSignedUrl(f.id, { download: true });
          const resp = await fetch(signed.url);
          if (resp.ok) zip.file(f.name, await resp.arrayBuffer());
        } else {
          const manifest = await DriveProAPI.getFolderFilesManifest(it.id);
          for (const entry of manifest.files || []) {
            const resp = await fetch(entry.url);
            if (resp.ok) zip.file(`${manifest.folderName}/${entry.relativePath}`, await resp.arrayBuffer());
          }
        }
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studycloud_drive_selection_${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      showToast('Archive ZIP téléchargée.');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors du téléchargement groupé.', 'err');
    }
  }, [parseSelectedItems, files, folders, handleDownloadFile, handleDownloadFolderZip, showToast]);

  const handleToggleFavorite = useCallback(
    async (type: 'file' | 'folder', id: string) => {
      try {
        const res = await DriveProAPI.toggleFavorite(type, id);
        if (type === 'folder') {
          setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, isFavorite: res.isFavorite } : f)));
        } else {
          setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, isFavorite: res.isFavorite } : f)));
        }
        setPreviewTarget((prev) =>
          prev && type === 'file' && prev.file.id === id
            ? { ...prev, file: { ...prev.file, isFavorite: res.isFavorite } }
            : prev
        );
        showToast(res.isFavorite ? 'Ajouté aux favoris.' : 'Retiré des favoris.');
        void loadBootstrap();
      } catch (err: any) {
        showToast(err?.message || 'Action favoris impossible.', 'err');
      }
    },
    [loadBootstrap, showToast]
  );

  const handleContextAction = useCallback(
    async (action: string, target: DriveProContextMenuState['target']) => {
      const isFolder = target.type === 'folder';
      const id = target.data.id;
      const name = target.data.name;

      switch (action) {
        case 'open':
          if (isFolder) {
            setActiveSection('files');
            setActiveCategory('files');
            setCurrentFolderId(id);
          }
          break;
        case 'preview':
          if (!isFolder) setPreviewTarget({ file: target.data, showDetails: false });
          break;
        case 'details':
          if (!isFolder) setPreviewTarget({ file: target.data, showDetails: true });
          break;
        case 'download':
          if (isFolder) await handleDownloadFolderZip(target.data);
          else await handleDownloadFile(target.data);
          break;
        case 'rename':
        case 'tag':
          setRenameTarget({
            type: target.type,
            id,
            name,
            categoryTag: target.data.categoryTag || 'general',
          });
          break;
        case 'move':
          setMoveTargets([{ type: target.type, id }]);
          break;
        case 'copy':
          if (!isFolder) {
            try {
              await DriveProAPI.copyFile(id, target.data.folderId);
              showToast(`Copie créée pour « ${name} ».`);
              await refreshAll();
            } catch (err: any) {
              showToast(err?.message || 'Duplication impossible.', 'err');
            }
          }
          break;
        case 'share':
          setShareTarget({ type: target.type, id, name });
          break;
        case 'favorite':
          await handleToggleFavorite(target.type, id);
          break;
        case 'delete':
          try {
            if (isFolder) await DriveProAPI.deleteFolder(id, false);
            else await DriveProAPI.deleteFile(id, false);
            showToast(`« ${name} » déplacé dans la corbeille.`);
            await refreshAll();
          } catch (err: any) {
            showToast(err?.message || 'Suppression impossible.', 'err');
          }
          break;
      }
    },
    [handleDownloadFile, handleDownloadFolderZip, handleToggleFavorite, refreshAll, showToast]
  );

  // Titre courant de la vue Files / Favorites / Trash
  const currentViewTitle = useMemo(() => {
    if (activeSection === 'favorites') return lang === 'fr' ? 'Favoris' : 'Favorites';
    if (activeSection === 'trash') return lang === 'fr' ? 'Corbeille' : 'Trash';
    if (currentFolderId && breadcrumbs.length > 0) {
      return breadcrumbs[breadcrumbs.length - 1].name;
    }
    const cat = SIDEBAR_CATEGORIES.find((c) => c.id === activeCategory);
    return cat ? (lang === 'fr' ? cat.labelFr : cat.labelEn) : 'Files';
  }, [activeSection, activeCategory, currentFolderId, breadcrumbs, lang]);

  // Drag & Drop sur toute la zone de travail
  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      void enqueueFilesForUpload(dropped, activeSection === 'files' ? currentFolderId : null);
    }
  };

  const displayName = bootstrap?.user.name || user?.name || auth.user?.name || 'Utilisateur';
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'SC';

  const storagePercent = bootstrap?.storage.percentUsed ?? 0;
  const storageBarColor =
    storagePercent >= 95 ? '#E85E55' : storagePercent >= 80 ? '#F4B94F' : '#E37835';

  const railItems: Array<{
    id: DriveProSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'dashboard', label: lang === 'fr' ? 'Tableau de bord' : 'Dashboard', icon: <LayoutDashboard className="w-[18px] h-[18px]" /> },
    { id: 'recent', label: lang === 'fr' ? 'Activité / Récents' : 'Recent Activity', icon: <Clock className="w-[18px] h-[18px]" /> },
    { id: 'favorites', label: lang === 'fr' ? 'Favoris' : 'Favorites', icon: <Star className="w-[18px] h-[18px]" /> },
    {
      id: 'shared_with_me',
      label: lang === 'fr' ? 'Partagés avec moi' : 'Shared with me',
      icon: <Users className="w-[18px] h-[18px]" />,
      badge: bootstrap?.stats.sharedWithMeCount || 0,
    },
    { id: 'shared_by_me', label: lang === 'fr' ? 'Partagés par moi' : 'Shared by me', icon: <Share2 className="w-[18px] h-[18px]" /> },
    {
      id: 'trash',
      label: lang === 'fr' ? 'Corbeille' : 'Trash',
      icon: <Trash2 className="w-[18px] h-[18px]" />,
      badge: bootstrap?.stats.trashedItems || 0,
    },
    { id: 'files', label: lang === 'fr' ? 'Gestionnaire de fichiers' : 'File Manager', icon: <Folder className="w-[18px] h-[18px]" /> },
    { id: 'settings', label: lang === 'fr' ? 'Paramètres' : 'Settings', icon: <Settings className="w-[18px] h-[18px]" /> },
  ];

  const selectSection = (sec: DriveProSection) => {
    setActiveSection(sec);
    if (sec === 'files') {
      setActiveCategory('files');
      setCurrentFolderId(null);
    }
    setMobileDrawerOpen(false);
  };

  const selectCategory = (cat: DriveProCategory) => {
    setActiveSection('files');
    setActiveCategory(cat);
    setCurrentFolderId(null);
    setMobileDrawerOpen(false);
  };

  // Écran garde si utilisateur non authentifié StudyCloud
  if (authRequired) {
    return (
      <div className="w-full h-full bg-[#141E27] text-[#E7EDF2] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-xl bg-[#1B2632] border border-[#293746] flex items-center justify-center mb-4">
          <Lock className="w-6 h-6 text-[#29B8D7]" />
        </div>
        <h2 className="text-[18px] font-semibold">Connexion StudyCloud requise</h2>
        <p className="text-[13px] text-[#9AAAB6] max-w-md mt-1.5">
          Votre Espace Cloud Pro est isolé et sécurisé par votre compte StudyCloud. Reconnectez-vous pour accéder à vos fichiers privés.
        </p>
        <div className="flex items-center gap-3 mt-5">
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="h-9 px-4 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[13px] font-medium cursor-pointer"
          >
            Réessayer
          </button>
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-4 rounded-md bg-[#1F2C39] border border-[#293746] text-[13px] text-[#E7EDF2] cursor-pointer"
          >
            Retour à StudyCloud
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="w-full h-full flex flex-col bg-[#141E27] text-[#E7EDF2] overflow-hidden select-none relative"
      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}
      onDragEnter={handleDragEnter}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Inputs cachés pour Upload File & Upload Folder */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files || []);
          e.target.value = '';
          if (list.length > 0) {
            void enqueueFilesForUpload(list, activeSection === 'files' ? currentFolderId : null);
          }
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          void handleFolderUploadSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* =================================================================== */}
      {/* 1. BARRE SUPÉRIEURE (`h-16`, #1B2632, fidèle à la capture)          */}
      {/* =================================================================== */}
      <header className="h-16 bg-[#1B2632] border-b border-[#293746] flex items-center justify-between shrink-0 z-30">
        {/* Gauche : Logo + Bouton Menu + Recherche Globale */}
        <div className="flex items-center min-w-0 flex-1">
          {/* Bloc Logo aligné au-dessus du rail 64px */}
          <button
            type="button"
            onClick={() => selectSection('files')}
            title="Espace Cloud Pro — Accueil Files"
            className="w-14 sm:w-16 h-16 flex items-center justify-center border-r border-[#293746]/80 shrink-0 hover:bg-[#253543] transition-colors cursor-pointer"
          >
            <DriveProTopLogo size={26} />
          </button>

          {/* Bouton Menu (replie sidebar sur desktop/tablette, ouvre tiroir sur mobile) */}
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 1024) setMobileDrawerOpen((v) => !v);
              else setSidebarOpenDesktop((v) => !v);
            }}
            aria-label="Afficher ou masquer la navigation"
            className="ml-2.5 sm:ml-4 p-2 rounded-md text-[#9AAAB6] hover:text-[#E7EDF2] hover:bg-[#263744] transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-[18px] h-[18px]" />
          </button>

          {/* Recherche globale multi-espaces */}
          <div ref={globalSearchRef} className="relative ml-2 sm:ml-3 flex-1 max-w-md min-w-0">
            <Search className="w-4 h-4 text-[#7E94A6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalSearch}
              onFocus={() => setGlobalSearchOpen(true)}
              onChange={(e) => {
                setGlobalSearch(e.target.value);
                setGlobalSearchOpen(true);
              }}
              placeholder={lang === 'fr' ? 'Rechercher...' : 'Search...'}
              aria-label="Recherche globale dans Espace Cloud Pro"
              className="w-full h-9 pl-9 pr-8 rounded-md bg-[#16202A] border border-transparent focus:border-[#E37835] text-[13px] text-[#E7EDF2] placeholder-[#6C8090] outline-none transition-colors"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Dropdown résultats groupés (Dossiers & Fichiers) */}
            {globalSearchOpen && globalSearch.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl max-h-96 overflow-y-auto p-2 text-[12.5px]">
                {globalSearching ? (
                  <div className="py-6 flex justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-[#29B8D7]" />
                  </div>
                ) : globalResults.folders.length === 0 && globalResults.files.length === 0 ? (
                  <div className="py-5 text-center text-[#7E94A6]">
                    Aucun résultat pour « {globalSearch} »
                  </div>
                ) : (
                  <div className="space-y-3">
                    {globalResults.folders.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#7E94A6]">
                          Dossiers ({globalResults.folders.length})
                        </div>
                        {globalResults.folders.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setGlobalSearchOpen(false);
                              setActiveSection('files');
                              setActiveCategory('files');
                              setCurrentFolderId(f.id);
                            }}
                            className="w-full px-2.5 py-2 rounded hover:bg-[#263744] flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <DriveProFolderIcon size={18} />
                              <span className="text-[#E7EDF2] truncate">{f.name}</span>
                            </div>
                            {f.shared && <span className="text-[10px] text-[#29B8D7] shrink-0">Partagé</span>}
                          </button>
                        ))}
                      </div>
                    )}
                    {globalResults.files.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#7E94A6]">
                          Fichiers ({globalResults.files.length})
                        </div>
                        {globalResults.files.map((fi) => (
                          <button
                            key={fi.id}
                            type="button"
                            onClick={() => {
                              setGlobalSearchOpen(false);
                              setPreviewTarget({
                                file: {
                                  id: fi.id,
                                  folderId: fi.folderId,
                                  name: fi.name,
                                  extension: fi.extension,
                                  mimeType: fi.mimeType,
                                  categoryTag: 'general',
                                  sizeBytes: fi.sizeBytes,
                                  versionNumber: 1,
                                  isFavorite: false,
                                  ownerId: bootstrap?.user.id || '',
                                  ownerName: displayName,
                                  role: fi.shared ? 'viewer' : 'owner',
                                  createdAt: Date.now(),
                                  updatedAt: Date.now(),
                                  deletedAt: null,
                                },
                                showDetails: false,
                              });
                            }}
                            className="w-full px-2.5 py-2 rounded hover:bg-[#263744] flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <DriveProFileIcon extension={fi.extension} mimeType={fi.mimeType} size={20} />
                              <span className="text-[#E7EDF2] truncate">{fi.name}</span>
                            </div>
                            <span className="text-[11px] text-[#7E94A6] shrink-0">{formatDriveBytes(fi.sizeBytes)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Droite : Retour StudyCloud + Agrandir + Langue + Activité + Notifications + Profil */}
        <div className="flex items-center gap-1 sm:gap-2 pr-2.5 sm:pr-4 shrink-0">
          <button
            type="button"
            onClick={onBack}
            title="Retour à StudyCloud"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md bg-[#18222D] hover:bg-[#263744] border border-[#293746] text-[12px] text-[#C6D4DF] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden md:inline">StudyCloud</span>
          </button>

          <div className="hidden sm:flex items-center">
            <ViewerSuperExpandButton
              expandLevel={viewerExpandLevel}
              onExpandChange={(lvl) => setViewerExpandLevel(lvl)}
            />
          </div>

          {/* Langue / Région */}
          <button
            type="button"
            onClick={() => void updatePreferences({ language: lang === 'fr' ? 'en' : 'fr' })}
            title={lang === 'fr' ? 'Langue : Français (cliquer pour EN)' : 'Language: English (click for FR)'}
            className="hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-md text-[#9AAAB6] hover:text-[#E7EDF2] hover:bg-[#263744] text-[12px] transition-colors cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            <span className="uppercase text-[11px] font-medium">{lang}</span>
          </button>

          {/* Activité / Messages */}
          <button
            type="button"
            onClick={() => selectSection('recent')}
            title={lang === 'fr' ? 'Journal d’activité' : 'Activity log'}
            className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-md text-[#9AAAB6] hover:text-[#E7EDF2] hover:bg-[#263744] transition-colors cursor-pointer"
          >
            <Mail className="w-4 h-4" />
          </button>

          {/* Notifications / Partages entrants */}
          <div ref={notifRef} className="relative">
            <button
              type="button"
              onClick={() => setNotifPopoverOpen((v) => !v)}
              title={lang === 'fr' ? 'Notifications' : 'Notifications'}
              className="relative inline-flex items-center justify-center w-8 h-8 rounded-md text-[#9AAAB6] hover:text-[#E7EDF2] hover:bg-[#263744] transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {(bootstrap?.stats.sharedWithMeCount || 0) > 0 && (
                <span className="w-2 h-2 rounded-full bg-[#E85E55] absolute top-1.5 right-1.5" />
              )}
            </button>
            {notifPopoverOpen && (
              <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl p-3 text-[12.5px]">
                <div className="flex items-center justify-between pb-2 border-b border-[#293746]">
                  <span className="font-semibold text-[#E7EDF2]">Notifications</span>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifPopoverOpen(false);
                      selectSection('recent');
                    }}
                    className="text-[11px] text-[#29B8D7] hover:underline cursor-pointer"
                  >
                    Tout voir
                  </button>
                </div>
                <div className="mt-2 space-y-2 max-h-60 overflow-y-auto">
                  {(bootstrap?.stats.sharedWithMeCount || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setNotifPopoverOpen(false);
                        selectSection('shared_with_me');
                      }}
                      className="w-full p-2 rounded bg-[#D96B27]/15 border border-[#E37835]/35 text-left hover:bg-[#D96B27]/25 cursor-pointer"
                    >
                      <div className="font-medium text-[#E7EDF2]">
                        {bootstrap!.stats.sharedWithMeCount} élément(s) partagé(s) avec vous
                      </div>
                      <div className="text-[11px] text-[#9AAAB6]">Cliquez pour consulter</div>
                    </button>
                  )}
                  {(bootstrap?.recentActivities || []).slice(0, 4).map((a) => (
                    <div key={a.id} className="p-2 rounded bg-[#18222D] text-[12px]">
                      <div className="text-[#E7EDF2] truncate">{a.resourceName}</div>
                      <div className="text-[11px] text-[#7E94A6]">{a.action}</div>
                    </div>
                  ))}
                  {(!bootstrap?.recentActivities || bootstrap.recentActivities.length === 0) &&
                    !(bootstrap?.stats.sharedWithMeCount) && (
                      <p className="text-center text-[#7E94A6] py-4">Aucune notification récente.</p>
                    )}
                </div>
              </div>
            )}
          </div>

          {/* Profil utilisateur avec menu déroulant */}
          <div ref={profileRef} className="relative pl-1 sm:pl-2 border-l border-[#293746]">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              className="flex items-center gap-2 py-1 px-1.5 rounded-md hover:bg-[#263744] transition-colors cursor-pointer"
            >
              {bootstrap?.user.avatarUrl || user?.avatar_url ? (
                <img
                  src={bootstrap?.user.avatarUrl || user?.avatar_url || ''}
                  alt={displayName}
                  className="w-7 h-7 rounded-full object-cover border border-[#364B5A]"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#D96B27] text-white text-[11px] font-semibold flex items-center justify-center">
                  {initials}
                </div>
              )}
              <span className="hidden lg:inline text-[12.5px] font-medium text-[#E7EDF2] max-w-[130px] truncate">
                {displayName}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#7E94A6]" />
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 top-full mt-2 z-50 w-56 rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl py-1.5 text-[12.5px]">
                <div className="px-3.5 py-2 border-b border-[#293746]">
                  <div className="font-semibold text-[#E7EDF2] truncate">{displayName}</div>
                  <div className="text-[11px] text-[#7E94A6] truncate">{bootstrap?.user.email || user?.email || ''}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    selectSection('settings');
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#D6E1EA] hover:bg-[#263744] cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-[#8FA3B3]" />
                  <span>Mon profil</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    selectSection('settings');
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#D6E1EA] hover:bg-[#263744] cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 text-[#8FA3B3]" />
                  <span>Paramètres</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    handleOpenUpgrade();
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#D6E1EA] hover:bg-[#263744] cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5 text-[#29B8D7]" />
                  <span>Stockage & Forfaits</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setHelpModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#D6E1EA] hover:bg-[#263744] cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#8FA3B3]" />
                  <span>Aide et support</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    selectSection('settings');
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#D6E1EA] hover:bg-[#263744] cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5 text-[#18C76A]" />
                  <span>Politique de confidentialité</span>
                </button>
                <div className="my-1 border-t border-[#293746]" />
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    onBack();
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#C6D4DF] hover:bg-[#263744] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-[#8FA3B3]" />
                  <span>Retour à StudyCloud</span>
                </button>
                {auth.logout && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      resetViewerExpand();
                      auth.logout();
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#FCA5A5] hover:bg-[#E85E55]/15 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 text-[#E85E55]" />
                    <span>Déconnexion</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* =================================================================== */}
      {/* 2. CORPS PRINCIPAL : IconRail + Sidebar Catégories + Zone Centrale  */}
      {/* =================================================================== */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* RAIL VERTICAL D'ICÔNES (64px desktop, #18222D) */}
        <aside
          aria-label="Navigation principale"
          className="hidden lg:flex w-16 bg-[#18222D] border-r border-[#293746] flex-col items-center py-3 gap-1.5 shrink-0"
        >
          {railItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                title={item.label}
                aria-label={item.label}
                className={`relative w-11 h-10 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#D96B27]/20 text-[#E37835]'
                    : 'text-[#7E94A6] hover:text-[#E7EDF2] hover:bg-[#243440]'
                }`}
              >
                {active && <span className="absolute -left-2.5 top-2 bottom-2 w-[3px] rounded-r bg-[#E37835]" />}
                {item.icon}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#D96B27] text-white text-[9.5px] font-bold flex items-center justify-center">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* PANNEAU LATÉRAL DES CATÉGORIES & STORAGE (236px desktop, repliable) */}
        {sidebarOpenDesktop && (
          <aside
            aria-label="Catégories et stockage"
            className="hidden lg:flex w-[236px] bg-[#1B2632] border-r border-[#293746] flex-col justify-between p-4 shrink-0 overflow-y-auto"
          >
            <div>
              {/* Bouton principal bleu Upload File + sous-actions (Upload Folder / New Folder) */}
              <div ref={uploadMenuRef} className="relative mb-6 flex items-stretch">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 h-10 px-3 rounded-l-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{lang === 'fr' ? 'Importer un fichier' : 'Upload File'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadMenuOpen((v) => !v)}
                  aria-label="Plus d'options d'import"
                  className="w-8 h-10 rounded-r-md bg-[#C25C1D] hover:bg-[#E37835] border-l border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {uploadMenuOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-lg bg-[#1F2C39] border border-[#293746] shadow-xl py-1 text-[12.5px]">
                    <button
                      type="button"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2 text-[#E7EDF2] hover:bg-[#2A3B49] cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#29B8D7]" />
                      <span>Importer des fichiers</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        folderInputRef.current?.click();
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2 text-[#E7EDF2] hover:bg-[#2A3B49] cursor-pointer"
                    >
                      <FolderUp className="w-3.5 h-3.5 text-[#18C76A]" />
                      <span>Importer un dossier</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        setNewFolderOpen(true);
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2 text-[#E7EDF2] hover:bg-[#2A3B49] cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-[#F4B94F]" />
                      <span>Nouveau dossier</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Section FOLDERS (vues filtrées fidèles à la capture) */}
              <div className="flex items-center justify-between px-2 mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7E94A6]">
                  {lang === 'fr' ? 'DOSSIERS' : 'FOLDERS'}
                </span>
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(true)}
                  title="Créer un dossier"
                  className="text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              <nav className="space-y-0.5">
                {SIDEBAR_CATEGORIES.map((cat) => {
                  const active = activeSection === 'files' && activeCategory === cat.id;
                  const count = bootstrap?.stats.categoryCounts?.[cat.id] ?? 0;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => selectCategory(cat.id)}
                      className={`w-full px-3 py-2 rounded-md flex items-center justify-between text-[13px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#263744] text-[#E7EDF2] font-medium'
                          : 'text-[#9AAAB6] hover:text-[#E7EDF2] hover:bg-[#243440]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <DriveProMiniFolderIcon color={cat.color} />
                        <span className="truncate">{lang === 'fr' ? cat.labelFr : cat.labelEn}</span>
                      </span>
                      {count > 0 && <span className="text-[11px] text-[#6C8090]">{count}</span>}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Jauge Storage + bouton Upgrade (identique à la capture) */}
            <div className="pt-4 mt-6 border-t border-[#293746]/80">
              <div className="flex items-center justify-between text-[12px] mb-2">
                <span className="text-[#9AAAB6] font-medium">{lang === 'fr' ? 'Stockage' : 'Storage'}</span>
                <span className="text-[#E7EDF2] font-semibold">{storagePercent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#141E27] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, storagePercent)}%`, backgroundColor: storageBarColor }}
                />
              </div>
              {bootstrap && (
                <div className="text-[11px] text-[#6C8090] mt-1.5 mb-3">
                  {formatDriveBytes(bootstrap.storage.totalUsedBytes)} / {formatDriveBytes(bootstrap.storage.totalAllowedBytes)}
                </div>
              )}
              <button
                type="button"
                onClick={handleOpenUpgrade}
                className="w-full h-9 rounded-md bg-[#18222D] hover:bg-[#263744] border border-[#354857] text-[#E7EDF2] text-[12.5px] font-medium transition-colors cursor-pointer"
              >
                {lang === 'fr' ? 'Augmenter' : 'Upgrade'}
              </button>
            </div>
          </aside>
        )}

        {/* TIROIR MOBILE / TABLETTE (Combine Rail + Catégories + Storage) */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="absolute inset-0 bg-black/65" onClick={() => setMobileDrawerOpen(false)} />
            <div className="relative z-10 w-[280px] max-w-[85vw] h-full bg-[#1B2632] border-r border-[#293746] flex flex-col justify-between p-4 overflow-y-auto shadow-2xl">
              <div className="space-y-5">
                <div className="flex items-center justify-between pb-3 border-b border-[#293746]">
                  <div className="flex items-center gap-2.5">
                    <DriveProTopLogo size={22} />
                    <span className="text-[14px] font-semibold text-[#E7EDF2]">Espace Cloud Pro</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    className="p-1.5 rounded bg-[#18222D] text-[#9AAAB6] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex-1 h-9 rounded-md bg-[#D96B27] text-white text-[12.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'fr' ? 'Importer un fichier' : 'Upload File'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      setNewFolderOpen(true);
                    }}
                    className="h-9 px-3 rounded-md bg-[#1F2C39] border border-[#293746] text-[#F4B94F] cursor-pointer"
                    title="Nouveau dossier"
                  >
                    <FolderPlus className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#7E94A6] px-2 mb-1.5">
                    Navigation
                  </div>
                  <div className="space-y-0.5">
                    {railItems.map((it) => {
                      const active = activeSection === it.id;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => selectSection(it.id)}
                          className={`w-full px-2.5 py-2 rounded-md flex items-center justify-between text-[13px] cursor-pointer ${
                            active ? 'bg-[#D96B27]/20 text-[#E7EDF2] font-medium' : 'text-[#9AAAB6] hover:bg-[#263744]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <span className={active ? 'text-[#E37835]' : 'text-[#7E94A6]'}>{it.icon}</span>
                            <span>{it.label}</span>
                          </span>
                          {it.badge !== undefined && it.badge > 0 && (
                            <span className="text-[11px] px-1.5 rounded bg-[#D96B27] text-white">{it.badge}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#7E94A6] px-2 mb-1.5">
                    {lang === 'fr' ? 'DOSSIERS' : 'FOLDERS'}
                  </div>
                  <div className="space-y-0.5">
                    {SIDEBAR_CATEGORIES.map((cat) => {
                      const active = activeSection === 'files' && activeCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => selectCategory(cat.id)}
                          className={`w-full px-2.5 py-2 rounded-md flex items-center gap-2.5 text-[13px] cursor-pointer ${
                            active ? 'bg-[#263744] text-[#E7EDF2] font-medium' : 'text-[#9AAAB6] hover:bg-[#243440]'
                          }`}
                        >
                          <DriveProMiniFolderIcon color={cat.color} />
                          <span>{lang === 'fr' ? cat.labelFr : cat.labelEn}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="pt-4 mt-6 border-t border-[#293746]">
                <div className="flex items-center justify-between text-[12px] mb-1.5">
                  <span className="text-[#9AAAB6]">{lang === 'fr' ? 'Stockage' : 'Storage'}</span>
                  <span className="text-[#E7EDF2] font-semibold">{storagePercent}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#141E27] overflow-hidden mb-3">
                  <div className="h-full" style={{ width: `${Math.min(100, storagePercent)}%`, backgroundColor: storageBarColor }} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    handleOpenUpgrade();
                  }}
                  className="w-full h-9 rounded-md bg-[#18222D] border border-[#354857] text-[#E7EDF2] text-[12.5px] font-medium cursor-pointer"
                >
                  {lang === 'fr' ? 'Augmenter' : 'Upgrade'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* ZONE DE TRAVAIL PRINCIPALE                                        */}
        {/* ================================================================= */}
        <main className="flex-1 min-w-0 h-full overflow-y-auto overflow-x-hidden p-4 sm:p-6 lg:p-7">
          <div className="max-w-[1440px] mx-auto w-full">
            {activeSection === 'dashboard' ? (
              <DriveProDashboardView
                bootstrap={bootstrap}
                onUpload={() => fileInputRef.current?.click()}
                onNewFolder={() => setNewFolderOpen(true)}
                onOpenFiles={() => selectSection('files')}
                onOpenShares={() => selectSection('shared_by_me')}
                onOpenRecent={() => selectSection('recent')}
                onOpenUpgrade={handleOpenUpgrade}
                onPreviewRecentFile={(f) => setPreviewTarget({ file: f, showDetails: false })}
                lang={lang}
              />
            ) : activeSection === 'recent' ? (
              <DriveProRecentActivityView lang={lang} />
            ) : activeSection === 'shared_with_me' || activeSection === 'shared_by_me' ? (
              <DriveProSharesView
                mode={activeSection}
                onOpenSharedFolder={(fid) => {
                  setActiveSection('files');
                  setActiveCategory('files');
                  setCurrentFolderId(fid);
                }}
                onPreviewSharedFile={(f) => setPreviewTarget({ file: f, showDetails: false })}
                onDownloadSharedFile={(f) => void handleDownloadFile(f)}
                onSharesChanged={() => void loadBootstrap()}
                lang={lang}
              />
            ) : activeSection === 'settings' ? (
              <DriveProSettingsView
                bootstrap={bootstrap}
                preferences={preferences}
                onUpdatePreferences={updatePreferences}
                onOpenUpgrade={handleOpenUpgrade}
              />
            ) : (
              <DriveProFilesSection
                title={currentViewTitle}
                totalCount={totalCount}
                scope={activeSection}
                category={activeCategory}
                breadcrumbs={breadcrumbs}
                folders={folders}
                files={files}
                isLoading={isLoadingItems}
                isLoadingMore={isLoadingMore}
                hasMore={hasMore}
                errorMsg={itemsError}
                viewMode={preferences.viewMode}
                onChangeViewMode={(m) => void updatePreferences({ viewMode: m })}
                typeFilter={typeFilter}
                onChangeTypeFilter={setTypeFilter}
                dateRange={dateRange}
                onChangeDateRange={setDateRange}
                sortBy={preferences.sortBy}
                sortDir={preferences.sortDir}
                onChangeSort={(by, dir) => void updatePreferences({ sortBy: by, sortDir: dir })}
                localSearch={localSearch}
                onChangeLocalSearch={setLocalSearch}
                selectedKeys={selectedKeys}
                onToggleSelect={(type, id) => {
                  const key = `${type}:${id}`;
                  setSelectedKeys((prev) => {
                    const next = new Set(prev);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  });
                }}
                onSelectAll={() => {
                  const all = new Set<string>();
                  folders.forEach((f) => all.add(`folder:${f.id}`));
                  files.forEach((f) => all.add(`file:${f.id}`));
                  setSelectedKeys(all);
                }}
                onClearSelection={() => setSelectedKeys(new Set())}
                onOpenFolder={(fid) => {
                  setActiveSection('files');
                  if (!fid) setActiveCategory(activeCategory);
                  setCurrentFolderId(fid);
                }}
                onPreviewFile={(f) => setPreviewTarget({ file: f, showDetails: false })}
                onDownloadFile={(f) => void handleDownloadFile(f)}
                onOpenContextMenu={(e, target) => {
                  setContextMenu({ x: e.clientX, y: e.clientY, target });
                }}
                onToggleFavorite={(type, id) => void handleToggleFavorite(type, id)}
                onRestoreItem={async (type, id) => {
                  try {
                    if (type === 'folder') await DriveProAPI.restoreFolder(id);
                    else await DriveProAPI.restoreFile(id);
                    showToast('Élément restauré.');
                    await refreshAll();
                  } catch (err: any) {
                    showToast(err?.message || 'Restauration impossible.', 'err');
                  }
                }}
                onPermanentDeleteItem={(type, id, name) => {
                  setConfirmState({
                    title: 'Supprimer définitivement ?',
                    description: `« ${name} » et toutes ses versions seront supprimés de manière irréversible du stockage cloud.`,
                    confirmLabel: 'Supprimer définitivement',
                    onConfirm: async () => {
                      if (type === 'folder') await DriveProAPI.deleteFolder(id, true);
                      else await DriveProAPI.deleteFile(id, true);
                      showToast(`« ${name} » supprimé définitivement.`);
                      await refreshAll();
                    },
                  });
                }}
                onEmptyTrash={() => {
                  setConfirmState({
                    title: 'Vider la corbeille définitivement ?',
                    description: 'Tous les dossiers, fichiers et versions présents dans la corbeille seront purgés et l’espace sera libéré.',
                    confirmLabel: 'Vider la corbeille',
                    onConfirm: async () => {
                      await DriveProAPI.emptyTrash();
                      showToast('Corbeille vidée et espace libéré.');
                      await refreshAll();
                    },
                  });
                }}
                onBatchMove={() => setMoveTargets(parseSelectedItems())}
                onBatchDownload={() => void handleBatchDownload()}
                onBatchShare={() => {
                  const first = parseSelectedItems()[0];
                  if (!first) return;
                  const foundName =
                    first.type === 'folder'
                      ? folders.find((f) => f.id === first.id)?.name || 'Dossier'
                      : files.find((f) => f.id === first.id)?.name || 'Fichier';
                  setShareTarget({ type: first.type, id: first.id, name: foundName });
                }}
                onBatchFavorite={async () => {
                  const items = parseSelectedItems();
                  await DriveProAPI.batchAction({ action: 'favorite', items });
                  setSelectedKeys(new Set());
                  showToast(`${items.length} élément(s) ajouté(s) aux favoris.`);
                  await refreshAll();
                }}
                onBatchTrash={async () => {
                  const items = parseSelectedItems();
                  await DriveProAPI.batchAction({ action: 'trash', items });
                  setSelectedKeys(new Set());
                  showToast(`${items.length} élément(s) déplacé(s) dans la corbeille.`);
                  await refreshAll();
                }}
                onNewFolder={() => setNewFolderOpen(true)}
                onUploadClick={() => fileInputRef.current?.click()}
                onLoadMore={() => void loadItems(true)}
                onRetry={() => void loadItems(false)}
                lang={lang}
              />
            )}
          </div>
        </main>

        {/* Overlay glisser-déposer */}
        {isDragOver && (
          <div className="absolute inset-0 z-50 bg-[#D96B27]/20 backdrop-blur-[2px] border-2 border-dashed border-[#29B8D7] m-3 rounded-xl flex flex-col items-center justify-center pointer-events-none">
            <div className="w-14 h-14 rounded-xl bg-[#1B2632] border border-[#29B8D7] flex items-center justify-center mb-3 shadow-xl">
              <Upload className="w-7 h-7 text-[#29B8D7]" />
            </div>
            <div className="text-[16px] font-semibold text-white">Déposez vos fichiers ici</div>
            <div className="text-[12.5px] text-[#C6D4DF] mt-1">
              Import sécurisé vers votre Espace Cloud Pro ({currentViewTitle})
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* 3. PANNEAUX & MODALES ACTIFS                                        */}
      {/* =================================================================== */}

      <DriveProContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onAction={(action, target) => void handleContextAction(action, target)}
        lang={lang}
      />

      {/* Modale Nouveau dossier */}
      <DriveProNameModal
        open={newFolderOpen}
        title="Nouveau dossier"
        initialValue=""
        placeholder="Ex : Contrats 2026, Maquettes, Factures…"
        submitLabel="Créer le dossier"
        showCategoryPicker
        initialCategory={activeCategory !== 'files' ? activeCategory : 'general'}
        onClose={() => setNewFolderOpen(false)}
        onSubmit={async (name, categoryTag) => {
          await DriveProAPI.createFolder({
            name,
            parentFolderId: activeSection === 'files' ? currentFolderId : null,
            categoryTag: categoryTag || 'general',
          });
          showToast(`Dossier « ${name} » créé.`);
          await refreshAll();
        }}
      />

      {/* Modale Renommer / Étiquette */}
      <DriveProNameModal
        open={Boolean(renameTarget)}
        title={renameTarget?.type === 'folder' ? 'Modifier le dossier' : 'Modifier le fichier'}
        initialValue={renameTarget?.name || ''}
        submitLabel="Enregistrer"
        showCategoryPicker
        initialCategory={renameTarget?.categoryTag || 'general'}
        onClose={() => setRenameTarget(null)}
        onSubmit={async (name, categoryTag) => {
          if (!renameTarget) return;
          if (renameTarget.type === 'folder') {
            await DriveProAPI.updateFolder(renameTarget.id, { name, categoryTag });
          } else {
            await DriveProAPI.updateFile(renameTarget.id, { name, categoryTag });
          }
          showToast('Modifications enregistrées.');
          await refreshAll();
        }}
      />

      {/* Modale Déplacer */}
      <DriveProMoveModal
        open={moveTargets.length > 0}
        itemsCount={moveTargets.length}
        excludedFolderIds={new Set(moveTargets.filter((t) => t.type === 'folder').map((t) => t.id))}
        onClose={() => setMoveTargets([])}
        onConfirmMove={async (targetFolderId) => {
          if (moveTargets.length === 1) {
            const it = moveTargets[0];
            if (it.type === 'folder') await DriveProAPI.updateFolder(it.id, { parentFolderId: targetFolderId });
            else await DriveProAPI.updateFile(it.id, { folderId: targetFolderId });
          } else {
            await DriveProAPI.batchAction({ action: 'move', items: moveTargets, targetFolderId });
          }
          setSelectedKeys(new Set());
          showToast('Déplacement effectué.');
          await refreshAll();
        }}
      />

      {/* Modale Partage */}
      <DriveProShareModal
        target={shareTarget}
        onClose={() => setShareTarget(null)}
        onChanged={() => void loadBootstrap()}
      />

      {/* Modale Prévisualisation + Détails & Versions */}
      <DriveProPreviewPanel
        file={previewTarget?.file || null}
        initialShowDetails={Boolean(previewTarget?.showDetails)}
        onClose={() => setPreviewTarget(null)}
        onDownload={(f, versionId) => void handleDownloadFile(f, versionId)}
        onShare={(f) => setShareTarget({ type: 'file', id: f.id, name: f.name })}
        onToggleFavorite={(f) => void handleToggleFavorite('file', f.id)}
        onDelete={async (f) => {
          await DriveProAPI.deleteFile(f.id, false);
          showToast(`« ${f.name} » déplacé dans la corbeille.`);
          await refreshAll();
        }}
        onVersionRestored={() => {
          showToast('Version restaurée.');
          void refreshAll();
        }}
      />

      {/* Modale de résolution de collision */}
      <DriveProCollisionModal
        collisions={pendingCollisionBatch?.collisions || []}
        onChoice={(choice) => {
          const batch = pendingCollisionBatch;
          setPendingCollisionBatch(null);
          if (!batch || choice === 'cancel') return;
          void enqueueFilesForUpload(batch.files, batch.folderId, true, choice);
        }}
      />

      {/* Modale de confirmation destructive */}
      <DriveProConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirmer'}
        onClose={() => setConfirmState(null)}
        onConfirm={async () => {
          if (confirmState) await confirmState.onConfirm();
        }}
      />

      {/* Modale Aide et support */}
      {helpModalOpen && (
        <div className="fixed inset-0 z-[96] bg-black/65 flex items-center justify-center p-4" onClick={() => setHelpModalOpen(false)}>
          <div className="w-full max-w-md rounded-lg bg-[#1B2632] border border-[#293746] p-5 space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#E7EDF2]">Aide — Espace Cloud Pro</h3>
              <button type="button" onClick={() => setHelpModalOpen(false)} className="text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="text-[12.5px] text-[#9AAAB6] space-y-2 list-disc pl-5">
              <li>Glissez-déposez vos fichiers directement dans la fenêtre pour les importer instantanément.</li>
              <li>Remplacer un fichier portant le même nom conserve automatiquement la version précédente dans <strong className="text-[#E7EDF2]">Détails → Versions</strong>.</li>
              <li>Les catégories latérales (Images, Documents, Projets, Design, Autres) filtrent votre espace sans dupliquer les fichiers.</li>
              <li>Tous les fichiers sont stockés en privé sur Cloudflare R2 et reliés à votre quota StudyCloud.</li>
            </ul>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setHelpModalOpen(false)}
                className="h-8 px-4 rounded-md bg-[#D96B27] text-white text-[12.5px] font-medium cursor-pointer"
              >
                Compris
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gestionnaire d'uploads en direct */}
      <DriveProUploadManager
        tasks={uploadTasks}
        onCancelTask={(id) => {
          const found = uploadTasks.find((t) => t.id === id);
          if (found?.xhr) found.xhr.abort();
          setUploadTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: 'cancelled', xhr: undefined } : t)));
        }}
        onRetryTask={(id) => {
          const found = uploadTasks.find((t) => t.id === id);
          if (found) void runSingleUploadTask({ ...found, status: 'queued', progress: 0, error: undefined });
        }}
        onDismissCompleted={() => setUploadTasks((prev) => prev.filter((t) => t.status !== 'done'))}
        onCloseAll={() => setUploadTasks([])}
      />

      {/* Toast discret bas gauche */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 left-4 z-[99] max-w-sm px-3.5 py-2.5 rounded-lg border shadow-xl text-[12.5px] font-medium flex items-center gap-2 ${
            toast.type === 'err'
              ? 'bg-[#2A1F24] border-[#E85E55]/50 text-[#FCA5A5]'
              : 'bg-[#1B2632] border-[#293746] text-[#E7EDF2]'
          }`}
        >
          {toast.type === 'err' && <AlertCircle className="w-4 h-4 text-[#E85E55] shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
};
