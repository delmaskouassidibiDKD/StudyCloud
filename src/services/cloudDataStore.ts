/**
 * StudyCloud - Store Mémoire Pur (100 % Cloudflare D1/R2 — Zéro IndexedDB, Zéro stockage local lourd)
 *
 * TIER 1: RAM (0ms)          - currentState singleton volatil
 * TIER 2: Réseau à la demande - Cloudflare D1/R2, source de vérité multi-appareils
 */

import { CloudStorageAPI, CloudOverviewData, hasSecureUnlockToken, clearSecureUnlockToken } from './cloudStorageService';
import { getWorkerApiUrl } from './api';
import { ClasseurCreatedFolder } from '../components/Folder3DModels';
import { DownloadedItem } from './downloadsManager';
import { getCurrentUserId } from './userSync';
import { detectFileCategory } from './fileTypeValidator';
import { invalidateCloudQueries } from './queryClient';

export interface FileItem {
  id: string;
  name: string;
  size: string;
  sizeBytes?: number;
  date: string;
  timestamp?: number;
  type?: string;
  category?: 'classeur' | 'downloads' | 'images' | 'videos' | 'audio' | 'documents' | 'trash' | 'secure' | 'folder' | 'classeur_folder' | 'apps' | 'mes-fichiers' | string;
  originalCategory?: 'classeur' | 'downloads' | 'images' | 'videos' | 'audio' | 'documents' | 'trash' | 'secure' | 'folder' | 'classeur_folder' | 'apps' | 'mes-fichiers' | string;
  url?: string;
  fileUrl?: string;
  previewUrl?: string;
  thumbnailUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  coverUrl?: string;
  artist?: string;
  album?: string;
  durationSec?: number;
  extension?: string;
  content?: string;
  noteTitle?: string;
  isNotepad?: boolean;
  isPdf?: boolean;
  isVideo?: boolean;
  isAudio?: boolean;
  isImage?: boolean;
  source?: string;
  color?: string;
  displayOrder?: number;
  positionX?: number;
  positionY?: number;
  isFavorite?: boolean;
  isPinned?: boolean;
  folderId?: string;
  r2Key?: string;
  isUploading?: boolean;
  uploadProgress?: number;
  isTrash?: boolean;
  isSecure?: boolean;
  originalFolderId?: string;
  sourceCategory?: string;
  metadata?: any;
  isSyncError?: boolean;
  uploadError?: string;
}

export interface CloudLoadedFlags {
  overview: boolean;
  classeur: boolean;
  documents: boolean;
  images: boolean;
  videos: boolean;
  audio: boolean;
  downloads: boolean;
  favorites: boolean;
  trash: boolean;
  secure: boolean;
}

export interface CloudDataState {
  overview: CloudOverviewData | null;
  classeurFolders: ClasseurCreatedFolder[];
  folderFilesMap: Record<string, FileItem[]>;
  loadedFolderIds: Record<string, boolean>;
  loadingFolderIds: Record<string, boolean>;
  loaded: CloudLoadedFlags;
  documents: FileItem[];
  images: FileItem[];
  videos: FileItem[];
  audio: FileItem[];
  downloads: DownloadedItem[];
  secure: FileItem[];
  trash: FileItem[];
  favorites: FileItem[];
  favIdSet: Set<string>;
  pinIdSet: Set<string>;
  recentFiles: FileItem[];
  isLoaded: boolean;
  isSyncing: boolean;
  lastSyncTime: number;
}

const SYNC_COOLDOWN_MS = 30000;
const FORCE_SYNC_DEDUP_MS = 2500;

export const isStudyItem = (item: any): boolean => {
  if (!item) return false;
  if (item.category === 'study' || item.isStudyImport || item.is_study_import || item.isLeftMenuImport) return true;
  if (item.uploadSource === 'left-menu-study' || (typeof item.uploadSource === 'string' && item.uploadSource.includes('study'))) return true;
  if (item.folderName === 'Fichiers importés' || item.source === 'Espace détude' || item.source === "Espace d'étude") return true;
  if (item.r2Key && item.r2Key.includes('/study/')) return true;
  return false;
};

export const isMesFichiersItem = (item: any): boolean => {
  if (!item) return false;
  if (item.category === 'mes-fichiers' || item.uploadSource === 'mes-fichiers') return true;
  if (item.source === 'Mes fichiers' || item.source === 'WhatsApp Images' || item.source === 'Classeur StudyCloud') return true;
  if (item.r2Key && item.r2Key.includes('/mes-fichiers/')) return true;
  if (item.folderName === 'Mes fichiers') return true;
  if (item.matiere && !['Documents', 'Images', 'Vidéos', 'Audio', 'menu-documents', 'menu-images', 'menu-videos', 'menu-audio'].includes(item.matiere)) return true;
  if (item.id && typeof item.id === 'string') {
    if (item.id.startsWith('mat-') || item.id.startsWith('mf-')) return true;
  }
  return false;
};

export const isRecentEligible = (file: any): boolean => {
  if (!file || !file.name) return false;
  if (isStudyItem(file)) return false;
  if (isMesFichiersItem(file)) return false;

  // 1. Exclure formellement les dossiers (3D, classeur, etc.)
  if (file.isFolder || file.is_folder || file.isClasseurFolder) return false;
  if (file.size === 'Dossier 3D' || file.size === '1 dossier 3D') return false;
  if (file.source === 'Dossier 3D' || file.source === 'Classeur') return false;
  if (file.id && typeof file.id === 'string' && (file.id.startsWith('folder_') || file.id.startsWith('cf_folder_') || file.id.startsWith('cf-folder-'))) return false;

  // 2. Exclure tout fichier appartenant à un dossier ou classeur
  if (file.folderId && !['documents', 'images', 'videos', 'audio', 'default-folder', 'root'].includes(file.folderId)) return false;
  if (file.folderName) return false;
  if (file.originalFolderId) return false;

  // 3. Exclure les matières et chemins R2 dédiés
  if (file.matiere && !['menu-audio', 'menu-videos', 'menu-images', 'menu-documents', 'Audio', 'Vidéos', 'Images', 'Documents'].includes(file.matiere)) return false;
  if (file.matiereId && !file.matiereId.startsWith('menu-')) return false;
  if (file.r2Key && (file.r2Key.includes('/mes-fichiers/') || file.r2Key.includes('/classeur/'))) return false;

  // 4. Exclure notes, bloc-notes et fichiers textes
  if (file.isNotepad || file.is_notepad) return false;
  const ext = (file.extension || (file.name ? file.name.split('.').pop() : '') || '').toLowerCase();
  if (ext === 'txt') return false;
  if (typeof file.name === 'string' && file.name.toLowerCase().endsWith('.txt')) return false;
  if (file.type === 'text/plain') return false;

  // 5. Filtrage strict par catégorie : SEULEMENT images, vidéos, audio, documents
  const cat = String(file.category || '').toLowerCase().trim();
  const FORBIDDEN_CATS = ['classeur', 'folder', 'classeur_folder', 'dossier', 'notes', 'trash', 'corbeille', 'secure', 'apps', 'downloads', 'telechargements', 'mes-fichiers', 'study'];
  if (FORBIDDEN_CATS.includes(cat)) return false;

  const ALLOWED_CATS = new Set(['images', 'image', 'photos', 'videos', 'video', 'audio', 'musique', 'documents', 'document', 'docs']);
  if (cat && !ALLOWED_CATS.has(cat)) return false;

  // Si pas de catégorie renseignée explicitement, vérifier l'extension autorisée
  if (!cat) {
    const isDocExt = /^(pdf|docx?|xlsx?|pptx?|odt|rtf|csv)$/i.test(ext);
    const isImgExt = /^(jpe?g|png|webp|gif|svg|avif)$/i.test(ext);
    const isVidExt = /^(mp4|mov|avi|webm|mkv)$/i.test(ext);
    const isAudExt = /^(mp3|wav|ogg|m4a|aac|flac|wma|opus|amr|weba|aiff|alac)$/i.test(ext);
    if (!isDocExt && !isImgExt && !isVidExt && !isAudExt) return false;
  }

  return true;
};

export const isFolderBoundItem = (item: any): boolean => {
  if (!item) return false;
  if (isStudyItem(item)) return true;
  if (isMesFichiersItem(item)) return true;
  if (item.category === 'classeur' || item.category === 'classeur_folder') return true;
  const fId = item.folderId || item.folder_id || item.originalFolderId;
  if (fId && !['documents', 'images', 'videos', 'audio', 'default-folder', 'root'].includes(fId)) return true;
  if (typeof item.id === 'string' && (item.id.startsWith('cf-') || item.id.startsWith('cf_'))) return true;
  if (item.r2Key && item.r2Key.includes('/classeur/')) return true;
  if (item.source === 'Classeur' || item.source === 'Dossier 3D') return true;
  if (item.folderName && !['Documents', 'Images', 'Vidéos', 'Audio', 'root', 'default-folder'].includes(item.folderName)) return true;
  if (item.isFolder || item.is_folder || item.isClasseurFolder) return true;
  return false;
};

// Fabrique d'état initial propre (nouveaux Set() à chaque reset — zéro contamination inter-comptes)
function createDefaultState(): CloudDataState {
  return {
    overview: null,
    classeurFolders: [],
    folderFilesMap: {},
    loadedFolderIds: {},
    loadingFolderIds: {},
    loaded: {
      overview: false,
      classeur: false,
      documents: false,
      images: false,
      videos: false,
      audio: false,
      downloads: false,
      favorites: false,
      trash: false,
      secure: false,
    },
    documents: [],
    images: [],
    videos: [],
    audio: [],
    downloads: [],
    secure: [],
    trash: [],
    favorites: [],
    favIdSet: new Set<string>(),
    pinIdSet: new Set<string>(),
    recentFiles: [],
    isLoaded: false,
    isSyncing: false,
    lastSyncTime: 0,
  };
}

let currentState: CloudDataState = createDefaultState();
const listeners = new Set<(state: CloudDataState) => void>();
let inFlightSyncPromise: Promise<void> | null = null;

const dismissedRecentSet = new Set<string>();
const sessionDeletedIds = new Set<string>();
const permanentlyDeletedTrashIds = new Set<string>();

export function getDeletedRecentIds(): Set<string> {
  return dismissedRecentSet;
}

export function isRecentDismissed(id: string): boolean {
  if (!id) return false;
  return dismissedRecentSet.has(id);
}

// Stockage local IndexedDB supprimé : 100 % RAM + Cloudflare D1/R2 en direct
const hydrationComplete = Promise.resolve();

async function persistToIndexedDB(): Promise<void> {
  return Promise.resolve();
}

let tombstoneChecker: ((id: string) => boolean) | null = null;
export function setTombstoneChecker(fn: (id: string) => boolean) {
  tombstoneChecker = fn;
}

const deletionListeners = new Set<(id: string, category?: string) => void>();

function getLocallyDeletedFileIds(): Set<string> {
  return sessionDeletedIds;
}

let tombstoneRemover: ((id: string) => void) | null = null;
export function setTombstoneRemover(fn: (id: string) => void) {
  tombstoneRemover = fn;
}

let restoreUpsertNotifier: ((id: string, category: string, content: any) => void) | null = null;
export function setRestoreUpsertNotifier(fn: (id: string, category: string, content: any) => void) {
  restoreUpsertNotifier = fn;
}

let favoriteSyncNotifier: ((favId: string, itemId: string, isFav: boolean, category?: string) => void) | null = null;
export function setFavoriteSyncNotifier(fn: (favId: string, itemId: string, isFav: boolean, category?: string) => void) {
  favoriteSyncNotifier = fn;
}

export function notifyFavoriteChange(itemId: string, isFav: boolean, category?: string) {
  if (!itemId) return;
  const userId = getCurrentUserId() || (typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') : null) || 'default-user';
  const favId = `fav_${userId}_${itemId}`;

  if (isFav) {
    currentState.favIdSet.add(itemId);
  } else {
    currentState.favIdSet.delete(itemId);
    currentState.favorites = (currentState.favorites || []).filter(f => f.id !== itemId);
  }

  if (favoriteSyncNotifier) {
    try { favoriteSyncNotifier(favId, itemId, isFav, category); } catch { }
  }

  // Persistance Cloudflare D1 en arrière-plan
  if (isFav) {
    CloudStorageAPI.addFavorite(itemId, category || 'documents').catch(() => { });
  } else {
    CloudStorageAPI.removeFavorite(itemId).catch(() => { });
  }
}

export function markItemDeleted(id: string) {
  if (id) sessionDeletedIds.add(id);
}

export function unmarkItemDeleted(id: string) {
  if (id) sessionDeletedIds.delete(id);
}

export function markTrashItemPermanentlyDeleted(id: string) {
  if (id) {
    permanentlyDeletedTrashIds.add(id);
    sessionDeletedIds.add(id);
  }
}

export function unmarkTrashItemPermanentlyDeleted(id: string) {
  if (id) {
    permanentlyDeletedTrashIds.delete(id);
    sessionDeletedIds.delete(id);
  }
}

export function isTrashItemPermanentlyDeleted(id: string): boolean {
  if (!id) return false;
  return permanentlyDeletedTrashIds.has(id);
}

export function isItemDeleted(id: string): boolean {
  if (!id) return false;
  if (tombstoneChecker && tombstoneChecker(id)) return true;
  return sessionDeletedIds.has(id);
}

function notify() {
  listeners.forEach(fn => { try { fn(currentState); } catch (e) { console.error('[CloudDataStore]', e); } });
}

export const CloudDataStore = {
  getState(): CloudDataState { return currentState; },

  update(fn: (state: CloudDataState) => Partial<CloudDataState> | CloudDataState) {
    try {
      const res = fn(currentState);
      if (res && typeof res === 'object') {
        currentState = { ...currentState, ...res };
        notify();
      }
    } catch (e) {
      console.warn('[CloudDataStore] update error:', e);
    }
  },

  subscribe(listener: (state: CloudDataState) => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },

  onDelete(listener: (id: string, category?: string) => void): () => void {
    deletionListeners.add(listener);
    return () => { deletionListeners.delete(listener); };
  },

  isRecentDismissed(id: string): boolean {
    return isRecentDismissed(id);
  },

  hasData(): boolean {
    if (currentState.isLoaded) return true;
    return (
      currentState.documents.length > 0 ||
      currentState.images.length > 0 ||
      currentState.videos.length > 0 ||
      currentState.audio.length > 0 ||
      currentState.classeurFolders.length > 0
    );
  },

  whenReady(): Promise<void> { return hydrationComplete; },

  async syncFromCloud(force: boolean = false): Promise<void> {
    return this.sync(force);
  },

  async syncFolder(folderId: string): Promise<FileItem[]> {
    if (!folderId) return [];
    currentState = {
      ...currentState,
      loadingFolderIds: { ...currentState.loadingFolderIds, [folderId]: true },
    };
    notify();
    try {
      const files = await CloudStorageAPI.getClasseurFiles(folderId).catch(() => null);
      if (files !== null) {
        const flagged = (files || []).map((f: any) => ({
          ...f,
          isFavorite: currentState.favIdSet.has(f.id) || Boolean(f.isFavorite) || Boolean(f.is_favorite),
          isPinned: currentState.pinIdSet.has(f.id) || Boolean(f.isPinned) || Boolean(f.is_pinned),
        })).filter((f: any) => !isItemDeleted(f.id));
        const nextLoading = { ...currentState.loadingFolderIds, [folderId]: false };
        currentState = {
          ...currentState,
          folderFilesMap: {
            ...currentState.folderFilesMap,
            [folderId]: flagged,
          },
          loadedFolderIds: { ...currentState.loadedFolderIds, [folderId]: true },
          loadingFolderIds: nextLoading,
        };
        notify();
        return flagged;
      }
      currentState = {
        ...currentState,
        loadedFolderIds: { ...currentState.loadedFolderIds, [folderId]: true },
        loadingFolderIds: { ...currentState.loadingFolderIds, [folderId]: false },
      };
      notify();
      return currentState.folderFilesMap[folderId] || [];
    } catch {
      currentState = {
        ...currentState,
        loadedFolderIds: { ...currentState.loadedFolderIds, [folderId]: true },
        loadingFolderIds: { ...currentState.loadingFolderIds, [folderId]: false },
      };
      notify();
      return currentState.folderFilesMap[folderId] || [];
    }
  },

  async syncSecureFiles(): Promise<FileItem[]> {
    if (!hasSecureUnlockToken()) {
      if (currentState.secure.length > 0) {
        currentState = { ...currentState, secure: [], loaded: { ...currentState.loaded, secure: true } };
        notify();
      }
      return [];
    }
    const sec = await CloudStorageAPI.getSecureFiles().catch(() => null);
    if (sec !== null) {
      const flagged = (sec || []).map((f: any) => ({
        ...f,
        isFavorite: currentState.favIdSet.has(f.id) || Boolean(f.isFavorite) || Boolean(f.is_favorite),
        isPinned: currentState.pinIdSet.has(f.id) || Boolean(f.isPinned) || Boolean(f.is_pinned),
      })).filter((f: any) => !isItemDeleted(f.id));
      currentState = { ...currentState, secure: flagged, loaded: { ...currentState.loaded, secure: true } };
      notify();
      return flagged;
    }
    return currentState.secure;
  },

  async sync(force: boolean = false): Promise<void> {
    const now = Date.now();
    if (inFlightSyncPromise) return inFlightSyncPromise;
    if (currentState.isLoaded) {
      const elapsed = now - currentState.lastSyncTime;
      if (!force && elapsed < SYNC_COOLDOWN_MS) return;
      if (force && elapsed < FORCE_SYNC_DEDUP_MS) return;
    }

    // Ne pas déclencher de notify() synchrone à t=0 avant les réponses D1 (évite de tuer les skeletons avant le chargement)
    currentState = { ...currentState, isSyncing: true };

    inFlightSyncPromise = (async () => {
      try {
        const isNotLocallyDeleted = (f: any) => !isItemDeleted(f.id);

        const flag = (arr: any[]) => (arr || []).map((f: any) => ({
          ...f,
          isFavorite: currentState.favIdSet.has(f.id),
          isPinned: currentState.pinIdSet.has(f.id),
        }));

        // Déduplication stricte par ID uniquement (ne masque jamais les vrais doublons portant le même nom)
        const mergeOptimistic = (serverList: FileItem[] | null, currentList: FileItem[]) => {
          if (serverList === null) return (currentList || []).filter(c => !isItemDeleted(c.id));
          const serverIds = new Set(serverList.map(s => s.id));
          const pending = (currentList || []).filter(c =>
            !serverIds.has(c.id) &&
            Boolean(c.isUploading) &&
            !isItemDeleted(c.id)
          );
          const combined = [...pending, ...serverList.filter(s => !isItemDeleted(s.id))];
          const seenIds = new Set<string>();
          return combined.filter(item => {
            if (!item || !item.id) return false;
            if (seenIds.has(item.id)) return false;
            seenIds.add(item.id);
            return true;
          });
        };

        const sortDesc = (a: any, b: any) => {
          const tA = a.timestamp || (a.date ? new Date(String(a.date).replace(' ', 'T')).getTime() : 0) || 0;
          const tB = b.timestamp || (b.date ? new Date(String(b.date).replace(' ', 'T')).getTime() : 0) || 0;
          return tB - tA;
        };


        // Recalcul des récents et favoris au fur et à mesure de l'arrivée des données
        const refreshDerived = () => {
          const allCurrent = [
            ...(currentState.favorites || []),
            ...currentState.documents,
            ...currentState.images,
            ...currentState.videos,
            ...currentState.audio,
            ...currentState.classeurFolders.map(cf => ({
              id: cf.id,
              name: cf.name,
              category: 'classeur' as const,
              size: 'Dossier 3D',
              date: 'Favori',
              isFolder: true,
              isFavorite: cf.isFavorite,
              metadata: {
                modelId: cf.modelId,
                primaryColor: cf.primaryColor,
                accentColor: cf.accentColor,
                iconName: cf.iconName,
                isFavorite: cf.isFavorite
              }
            } as any as FileItem)),
            ...Object.values(currentState.folderFilesMap).flat()
          ];
          // Agrégation intelligente et universelle des fichiers récents (cross-device, toutes catégories)
          const parseTimeMs = (f: any): number => {
            if (!f) return 0;
            if (f.id && typeof f.id === 'string' && f.id.startsWith('cf-')) {
              const parts = f.id.split('-');
              for (const p of parts) {
                const num = Number(p);
                if (!isNaN(num) && num > 1000000000000) return num;
              }
            }
            if (f.createdAt) {
              const t = new Date(String(f.createdAt).replace(' ', 'T')).getTime();
              if (!isNaN(t)) return t;
            }
            if (f.created_at) {
              const t = new Date(String(f.created_at).replace(' ', 'T')).getTime();
              if (!isNaN(t)) return t;
            }
            if (f.updatedAt) {
              const t = new Date(String(f.updatedAt).replace(' ', 'T')).getTime();
              if (!isNaN(t)) return t;
            }
            if (f.updated_at) {
              const t = new Date(String(f.updated_at).replace(' ', 'T')).getTime();
              if (!isNaN(t)) return t;
            }
            if (f.lastImported && typeof f.lastImported === 'number') return f.lastImported;
            if (f.last_imported && typeof f.last_imported === 'number') return f.last_imported;
            return 0;
          };

          // Fichiers actifs qui existent RÉELLEMENT dans le compte de l'utilisateur (4 catégories autorisées)
          const activeExistingIdSet = new Set<string>([
            ...currentState.documents.map(f => f.id),
            ...currentState.images.map(f => f.id),
            ...currentState.videos.map(f => f.id),
            ...currentState.audio.map(f => f.id),
          ]);
          const currentTrashIdSet = new Set<string>(currentState.trash.map(t => t.id));

          const candidates = [
            ...(currentState.recentFiles || []),
            ...(currentState.overview?.recentFiles || []),
            ...currentState.documents,
            ...currentState.images,
            ...currentState.videos,
            ...currentState.audio
          ];

          const seenRecents = new Set<string>();
          const dedupedRecents: FileItem[] = [];
          for (const file of candidates) {
            if (!file || !file.id) continue;
            if (seenRecents.has(file.id)) continue;
            if (!isRecentEligible(file)) continue;
            if (isItemDeleted(file.id)) continue;
            if (currentTrashIdSet.has(file.id)) continue;
            if (dismissedRecentSet.has(file.id) || getDeletedRecentIds().has(file.id)) continue;
            // RÈGLE STRICTE : Un fichier qui n'existe pas ne doit JAMAIS apparaître dans les récents
            if (activeExistingIdSet.size > 0 && !activeExistingIdSet.has(file.id)) continue;
            seenRecents.add(file.id);
            dedupedRecents.push(file);
          }

          currentState.recentFiles = dedupedRecents
            .sort((a, b) => parseTimeMs(b) - parseTimeMs(a))
            .slice(0, 6);
          const seen = new Set<string>();
          currentState.favorites = allCurrent
            .filter(f => currentState.favIdSet.has(f.id) || Boolean(f.isFavorite))
            .filter(f => {
              if (seen.has(f.id)) return false;
              seen.add(f.id);
              return true;
            });
        };

        // ── HYDRATATION PROGRESSIVE EN 2 VAGUES ATOMIQUES (ZÉRO CASCADE DE 13 RE-RENDERS) ──
        // VAGUE 1 (Prioritaire — 1 seul notify() atomique) : Favoris, Épinglés, Dossiers Classeur, Vue d'ensemble, Récents masqués
        const [favRes, pinRes, foldersRes, dismissedRes, overviewRes] = await Promise.allSettled([
          CloudStorageAPI.getFavoritesList(),
          CloudStorageAPI.getPinned(),
          CloudStorageAPI.getClasseurFolders(),
          CloudStorageAPI.getDismissedRecents(),
          CloudStorageAPI.getOverview(),
        ]);

        if (favRes.status === 'fulfilled' && favRes.value && Array.isArray(favRes.value.favIds)) {
          currentState.favIdSet = new Set<string>(favRes.value.favIds);
          // Vérité stricte du serveur (multi-appareils : un favori retiré sur l'appareil B disparaît sur l'appareil A)
          const markFav = (list: FileItem[]) => list.map(item => ({
            ...item,
            isFavorite: currentState.favIdSet.has(item.id),
          }));
          currentState.documents = markFav(currentState.documents);
          currentState.images = markFav(currentState.images);
          currentState.videos = markFav(currentState.videos);
          currentState.audio = markFav(currentState.audio);
          currentState.favorites = Array.isArray(favRes.value.items)
            ? favRes.value.items.map(it => ({ ...it, isFavorite: true }))
            : [];
          currentState.loaded = { ...currentState.loaded, favorites: true };
        }

        if (pinRes.status === 'fulfilled' && Array.isArray(pinRes.value)) {
          const ids = pinRes.value.map((p: any) => p.itemId || p.item_id || p.id).filter(Boolean);
          currentState.pinIdSet = new Set<string>(ids);
          const markPin = (list: FileItem[]) => list.map(item => ({
            ...item,
            isPinned: currentState.pinIdSet.has(item.id),
          }));
          currentState.documents = markPin(currentState.documents);
          currentState.images = markPin(currentState.images);
          currentState.videos = markPin(currentState.videos);
          currentState.audio = markPin(currentState.audio);
        }

        if (foldersRes.status === 'fulfilled' && Array.isArray(foldersRes.value)) {
          const serverList = foldersRes.value.map((f: any) => ({
            ...f,
            isFavorite: currentState.favIdSet.has(f.id),
            isPinned: currentState.pinIdSet.has(f.id),
          }));
          // Multi-appareils : un dossier supprimé sur un autre appareil n'est plus retenu en RAM
          const serverIds = new Set(serverList.map((s: any) => s.id));
          const uploadingFolders = (currentState.classeurFolders || []).filter(
            (c: any) => !serverIds.has(c.id) && Boolean(c.isUploading) && !isItemDeleted(c.id)
          );
          currentState.classeurFolders = [...uploadingFolders, ...serverList.filter((s: any) => !isItemDeleted(s.id))];
          currentState.loaded = { ...currentState.loaded, classeur: true };
        }

        if (dismissedRes.status === 'fulfilled' && Array.isArray(dismissedRes.value)) {
          dismissedRecentSet.clear();
          dismissedRes.value.forEach(id => dismissedRecentSet.add(id));
        }

        if (overviewRes.status === 'fulfilled' && overviewRes.value !== null) {
          currentState.overview = overviewRes.value;
          currentState.loaded = { ...currentState.loaded, overview: true };
        }

        refreshDerived();
        notify();

        // VAGUE 2 (Médias & Collections — 1 seul notify() atomique au lieu de 8 re-renders en cascade)
        const [docsRes, audsRes, imgsRes, vidsRes, dlsRes, trashRes, secRes] = await Promise.allSettled([
          CloudStorageAPI.getDocumentsList(),
          CloudStorageAPI.getAudioList(),
          CloudStorageAPI.getImagesList(),
          CloudStorageAPI.getVideosList(),
          CloudStorageAPI.getDownloadsList(),
          CloudStorageAPI.getTrashFiles(),
          hasSecureUnlockToken() ? CloudStorageAPI.getSecureFiles() : Promise.resolve(null),
        ]);

        // Synchroniser la liste des IDs confirmés supprimés pour permettre les restaurations faites depuis un autre appareil
        const returnedActiveIds = new Set<string>();
        const collectIds = (res: PromiseSettledResult<any>) => {
          if (res.status === 'fulfilled' && Array.isArray(res.value)) {
            res.value.forEach((it: any) => { if (it?.id) returnedActiveIds.add(it.id); });
          }
        };
        collectIds(docsRes); collectIds(audsRes); collectIds(imgsRes); collectIds(vidsRes);
        for (const delId of Array.from(sessionDeletedIds)) {
          if (!returnedActiveIds.has(delId)) {
            sessionDeletedIds.delete(delId);
          }
        }

        if (docsRes.status === 'fulfilled' && docsRes.value !== null) {
          const cleanDocs = flag(docsRes.value).filter(f => isNotLocallyDeleted(f) && !isStudyItem(f));
          const currentClean = currentState.documents.filter(f => isNotLocallyDeleted(f) && !isStudyItem(f));
          currentState.documents = mergeOptimistic(cleanDocs, currentClean);
          currentState.loaded = { ...currentState.loaded, documents: true };
        }

        if (audsRes.status === 'fulfilled' && audsRes.value !== null) {
          currentState.audio = mergeOptimistic(flag(audsRes.value).filter(isNotLocallyDeleted), currentState.audio.filter(isNotLocallyDeleted));
          currentState.loaded = { ...currentState.loaded, audio: true };
        }

        if (imgsRes.status === 'fulfilled' && imgsRes.value !== null) {
          currentState.images = mergeOptimistic(flag(imgsRes.value).filter(isNotLocallyDeleted), currentState.images.filter(isNotLocallyDeleted));
          currentState.loaded = { ...currentState.loaded, images: true };
        }

        if (vidsRes.status === 'fulfilled' && vidsRes.value !== null) {
          currentState.videos = mergeOptimistic(flag(vidsRes.value).filter(isNotLocallyDeleted), currentState.videos.filter(isNotLocallyDeleted));
          currentState.loaded = { ...currentState.loaded, videos: true };
        }

        if (dlsRes.status === 'fulfilled' && dlsRes.value !== null) {
          currentState.downloads = (dlsRes.value || []).map((dl: any) => ({
            id: dl.id, name: dl.name, category: dl.category || 'downloads',
            size: dl.size || '0 o', sizeBytes: dl.sizeBytes,
            date: dl.date || dl.downloadedAt || "Aujourd'hui",
            timestamp: dl.timestamp || Date.now(),
            url: dl.url || dl.file_url,
            extension: dl.extension || (dl.name?.includes('.') ? dl.name.split('.').pop()?.toUpperCase() || 'FICHIER' : 'FICHIER'),
            type: dl.type, previewUrl: dl.previewUrl || dl.url,
            videoUrl: dl.videoUrl || dl.url, audioUrl: dl.audioUrl || dl.url,
            documentCategory: dl.documentCategory || 'COURS',
            isFavorite: currentState.favIdSet.has(dl.id), isPinned: currentState.pinIdSet.has(dl.id),
          }));
          currentState.loaded = { ...currentState.loaded, downloads: true };
        }

        if (hasSecureUnlockToken()) {
          if (secRes.status === 'fulfilled' && secRes.value !== null) {
            currentState.secure = flag(secRes.value).filter(isNotLocallyDeleted);
            currentState.loaded = { ...currentState.loaded, secure: true };
          }
        } else if (currentState.secure.length > 0) {
          currentState.secure = [];
        }

        if (trashRes.status === 'fulfilled' && trashRes.value !== null) {
          currentState.trash = flag(trashRes.value).filter(f => !isTrashItemPermanentlyDeleted(f.id));
          currentState.loaded = { ...currentState.loaded, trash: true };
        }

        refreshDerived();

        currentState = {
          ...currentState,
          loaded: {
            overview: true,
            classeur: true,
            documents: true,
            images: true,
            videos: true,
            audio: true,
            downloads: true,
            favorites: true,
            trash: true,
            secure: hasSecureUnlockToken(),
          },
          isLoaded: true,
          isSyncing: false,
          lastSyncTime: Date.now(),
        };

        persistToIndexedDB().catch(() => { });
        notify();
      } catch (err) {
        console.warn('[CloudDataStore] Sync warning:', err);
        currentState = { ...currentState, isLoaded: true, isSyncing: false };
        notify();
      } finally {
        inFlightSyncPromise = null;
      }
    })();

    return inFlightSyncPromise;
  },

  setDocuments(docs: FileItem[]) {
    const cleanDocs = docs.filter(d => !isFolderBoundItem(d) && !isStudyItem(d));
    const serverIds = new Set(cleanDocs.map(s => s.id));
    const pending = (currentState.documents || []).filter(c => !serverIds.has(c.id) && Boolean(c.isUploading) && !isFolderBoundItem(c) && !isStudyItem(c));
    currentState = { ...currentState, documents: [...pending, ...cleanDocs], loaded: { ...currentState.loaded, documents: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setVideos(videos: FileItem[]) {
    const cleanVideos = videos.filter(v => !isFolderBoundItem(v) && !isStudyItem(v));
    const serverIds = new Set(cleanVideos.map(s => s.id));
    const pending = (currentState.videos || []).filter(c => !serverIds.has(c.id) && Boolean(c.isUploading) && !isFolderBoundItem(c) && !isStudyItem(c));
    currentState = { ...currentState, videos: [...pending, ...cleanVideos], loaded: { ...currentState.loaded, videos: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setImages(images: FileItem[]) {
    const cleanImages = images.filter(i => !isFolderBoundItem(i) && !isStudyItem(i));
    const serverIds = new Set(cleanImages.map(s => s.id));
    const pending = (currentState.images || []).filter(c => !serverIds.has(c.id) && Boolean(c.isUploading) && !isFolderBoundItem(c) && !isStudyItem(c));
    currentState = { ...currentState, images: [...pending, ...cleanImages], loaded: { ...currentState.loaded, images: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setAudio(audio: FileItem[]) {
    const cleanAudio = audio.filter(a => !isFolderBoundItem(a) && !isStudyItem(a));
    const serverIds = new Set(cleanAudio.map(s => s.id));
    const pending = (currentState.audio || []).filter(c => !serverIds.has(c.id) && Boolean(c.isUploading) && !isFolderBoundItem(c) && !isStudyItem(c));
    currentState = { ...currentState, audio: [...pending, ...cleanAudio], loaded: { ...currentState.loaded, audio: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setDownloads(downloads: DownloadedItem[]) {
    currentState = { ...currentState, downloads, loaded: { ...currentState.loaded, downloads: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setClasseurFolders(folders: ClasseurCreatedFolder[]) {
    currentState = { ...currentState, classeurFolders: folders, loaded: { ...currentState.loaded, classeur: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  addClasseurFolder(folder: ClasseurCreatedFolder) {
    if (isItemDeleted(folder.id)) return;
    const exists = currentState.classeurFolders.some(f => f.id === folder.id);
    const updated = exists
      ? currentState.classeurFolders.map(f => f.id === folder.id ? { ...f, ...folder } : f)
      : [folder, ...currentState.classeurFolders.filter(f => f.id !== folder.id)];
    currentState = {
      ...currentState,
      classeurFolders: updated,
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setFolderFilesMap(map: Record<string, FileItem[]>) {
    const cleanedMap: Record<string, FileItem[]> = {};
    for (const [fId, list] of Object.entries(map || {})) {
      const seenIds = new Set<string>();
      cleanedMap[fId] = (list || []).filter(item => {
        if (!item || !item.id) return false;
        if (seenIds.has(item.id)) return false;
        seenIds.add(item.id);
        return true;
      });
    }
    currentState = { ...currentState, folderFilesMap: cleanedMap };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setTrashFiles(trash: FileItem[]) {
    currentState = { ...currentState, trash: trash || [], loaded: { ...currentState.loaded, trash: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setSecureFiles(secure: FileItem[]) {
    currentState = { ...currentState, secure, loaded: { ...currentState.loaded, secure: true } };
    persistToIndexedDB().catch(() => { });
    notify();
  },
  setRecentFiles(recent: FileItem[]) { currentState = { ...currentState, recentFiles: (recent || []).slice(0, 6) }; persistToIndexedDB().catch(() => { }); notify(); },
  syncFavoritesFromServer(favIds: string[], items: FileItem[]) {
    const trashIds = new Set((currentState.trash || []).map(t => t.id));
    const nextFavSet = new Set<string>();
    (favIds || []).forEach(id => {
      if (id && !trashIds.has(id) && !isItemDeleted(id)) {
        nextFavSet.add(id);
      }
    });
    const cleanItems = (items || [])
      .filter(it => it && it.id && !trashIds.has(it.id) && !isItemDeleted(it.id) && !isMesFichiersItem(it))
      .map(it => {
        const existingAudio = currentState.audio?.find(a => a.id === it.id);
        const resolvedCover = it.coverUrl || it.thumbnailUrl || existingAudio?.coverUrl || existingAudio?.thumbnailUrl;
        return {
          ...it,
          isFavorite: true,
          isTrash: false,
          coverUrl: resolvedCover,
          thumbnailUrl: resolvedCover || it.thumbnailUrl,
          artist: it.artist || existingAudio?.artist,
          title: (it as any).title || (existingAudio as any)?.title || it.name,
        };
      });
    const markFav = (list: FileItem[]) => list.map(item => ({
      ...item,
      isFavorite: nextFavSet.has(item.id),
    }));
    const updatedMap: Record<string, FileItem[]> = {};
    for (const [fId, list] of Object.entries(currentState.folderFilesMap || {})) {
      updatedMap[fId] = markFav(list);
    }
    currentState = {
      ...currentState,
      favIdSet: nextFavSet,
      favorites: cleanItems,
      documents: markFav(currentState.documents),
      images: markFav(currentState.images),
      videos: markFav(currentState.videos),
      audio: markFav(currentState.audio),
      folderFilesMap: updatedMap,
      loaded: { ...currentState.loaded, favorites: true },
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  getAllFiles(): FileItem[] {
    const seen = new Set<string>();
    const list: FileItem[] = [];
    const add = (items?: any[]) => {
      if (!Array.isArray(items)) return;
      for (const item of items) {
        if (item && item.id && !seen.has(item.id)) {
          seen.add(item.id);
          list.push(item);
        }
      }
    };
    add(currentState.documents);
    add(currentState.images);
    add(currentState.videos);
    add(currentState.audio);
    add(currentState.downloads as any[]);
    add(currentState.secure);
    add(currentState.trash);
    add(currentState.recentFiles);
    if (currentState.folderFilesMap) {
      for (const folderList of Object.values(currentState.folderFilesMap)) {
        add(folderList);
      }
    }
    return list;
  },

  addOptimisticFile(file: FileItem, folderId?: string) {
    if (isStudyItem(file) || file.category === 'study') return;
    const targetFolder = folderId || file.folderId || (file as any).folder_id || (file as any).originalFolderId;
    const isFolder = Boolean(targetFolder && !['documents', 'images', 'videos', 'audio', 'default-folder', 'root'].includes(targetFolder));
    const cat = isFolder ? 'classeur' : (file.category || 'documents');
    // STRICT: Seuls les fichiers des 4 menus (images, vidéos, audio, documents) et NON rattachés à un dossier peuvent aller dans les récents
    const isEligible = !isFolder && !targetFolder && isRecentEligible(file);
    const recent = isEligible
      ? [file, ...currentState.recentFiles.filter(f => f.id !== file.id && isRecentEligible(f))].slice(0, 6)
      : currentState.recentFiles.filter(f => isRecentEligible(f));

    if (file.isSecure || cat === 'secure') {
      currentState = {
        ...currentState,
        secure: [file, ...currentState.secure.filter(f => f.id !== file.id)]
      };
      persistToIndexedDB().catch(() => { });
      notify();
      try { invalidateCloudQueries.secure(); } catch {}
      return;
    }

    if (file.isTrash || cat === 'trash') {
      currentState = {
        ...currentState,
        trash: [file, ...currentState.trash.filter(f => f.id !== file.id)]
      };
      persistToIndexedDB().catch(() => { });
      notify();
      try { invalidateCloudQueries.trash(); } catch {}
      return;
    }

    if (isFolder && targetFolder) {
      const currentList = currentState.folderFilesMap[targetFolder] || [];
      const itemWithFolder = {
        ...file,
        category: 'classeur' as const,
        folderId: targetFolder,
        originalFolderId: targetFolder
      };
      currentState = {
        ...currentState,
        recentFiles: recent,
        folderFilesMap: {
          ...currentState.folderFilesMap,
          [targetFolder]: [itemWithFolder, ...currentList.filter(f => f.id !== file.id)]
        }
      };
    } else if (cat === 'images') {
      currentState = {
        ...currentState,
        recentFiles: recent,
        images: [file, ...currentState.images.filter(f => f.id !== file.id)]
      };
    } else if (cat === 'videos') {
      currentState = {
        ...currentState,
        recentFiles: recent,
        videos: [file, ...currentState.videos.filter(f => f.id !== file.id)]
      };
    } else if (cat === 'audio') {
      const existingAudio = currentState.audio.find(f => f.id === file.id);
      const mergedAudio = existingAudio ? {
        ...existingAudio,
        ...file,
        coverUrl: file.coverUrl || (file as any).thumbnailUrl || existingAudio.coverUrl,
        thumbnailUrl: (file as any).thumbnailUrl || file.coverUrl || existingAudio.thumbnailUrl,
        previewUrl: file.previewUrl || existingAudio.previewUrl,
        artist: file.artist || existingAudio.artist,
        title: (file as any).title || (existingAudio as any).title || file.name,
        isAudio: true,
        isVideo: false,
        category: 'audio' as const
      } : file;
      currentState = {
        ...currentState,
        recentFiles: recent,
        audio: [mergedAudio, ...currentState.audio.filter(f => f.id !== file.id)]
      };
    } else if (cat === 'mes-fichiers') {
      // mes-fichiers n'apparaît JAMAIS dans les récents
      currentState = {
        ...currentState,
        recentFiles: recent
      };
    } else if (cat === 'documents' || !cat) {
      currentState = {
        ...currentState,
        recentFiles: recent,
        documents: [file, ...currentState.documents.filter(f => f.id !== file.id)]
      };
    } else {
      currentState = {
        ...currentState,
        recentFiles: recent
      };
    }
    persistToIndexedDB().catch(() => { });
    notify();
    try {
      if (cat === 'audio') invalidateCloudQueries.audio();
      else if (cat === 'videos') invalidateCloudQueries.videos();
      else if (cat === 'images') invalidateCloudQueries.images();
      else if (cat === 'documents') invalidateCloudQueries.documents();
      if (folderId) invalidateCloudQueries.classeurFiles(folderId);
      invalidateCloudQueries.overview();
    } catch { }
  },

  updateFile(fileIdOrItem: string | (Partial<FileItem> & { id: string }), maybeUpdates?: Partial<FileItem>, maybeFolderId?: string) {
    let targetId: string;
    let patch: Partial<FileItem>;
    let targetFolderId: string | undefined = maybeFolderId;

    if (typeof fileIdOrItem === 'object' && fileIdOrItem !== null) {
      targetId = fileIdOrItem.id;
      patch = fileIdOrItem;
      if (!targetFolderId) targetFolderId = (fileIdOrItem as any).folderId;
    } else {
      targetId = String(fileIdOrItem);
      patch = maybeUpdates || {};
    }

    if (patch.isFavorite !== undefined) {
      if (patch.isFavorite) {
        currentState.favIdSet.add(targetId);
      } else {
        currentState.favIdSet.delete(targetId);
      }
    }
    if (patch.isPinned !== undefined) {
      if (patch.isPinned) {
        currentState.pinIdSet.add(targetId);
      } else {
        currentState.pinIdSet.delete(targetId);
      }
    }

    const updateFn = (list: FileItem[]) => list.map(f => (f.id === targetId || (patch.id && f.id === patch.id)) ? { ...f, ...patch } : f);
    const updatedMap = { ...currentState.folderFilesMap };
    if (targetFolderId && updatedMap[targetFolderId]) {
      updatedMap[targetFolderId] = updateFn(updatedMap[targetFolderId]);
    } else {
      for (const k of Object.keys(updatedMap)) {
        updatedMap[k] = updateFn(updatedMap[k]);
      }
    }

    const allCurrentCandidates = [
      ...updateFn(currentState.documents),
      ...updateFn(currentState.images),
      ...updateFn(currentState.videos),
      ...updateFn(currentState.audio),
      ...currentState.classeurFolders.map(cf => ({
        id: cf.id,
        name: cf.name,
        category: 'classeur' as const,
        size: 'Dossier 3D',
        date: 'Favori',
        isFolder: true,
        isFavorite: cf.isFavorite,
        metadata: {
          modelId: cf.modelId,
          primaryColor: cf.primaryColor,
          accentColor: cf.accentColor,
          iconName: cf.iconName,
          isFavorite: cf.isFavorite
        }
      } as any as FileItem)),
      ...Object.values(updatedMap).flat()
    ];

    const isTargetFolder = Boolean(targetFolderId && !['documents', 'images', 'videos', 'audio', 'default-folder', 'root'].includes(targetFolderId));
    const cleanFilter = (list: FileItem[]) => {
      const updated = updateFn(list);
      return updated.filter(f => {
        if (isTargetFolder && (f.id === targetId || (patch.id && f.id === patch.id))) return false;
        return !isFolderBoundItem(f);
      });
    };

    currentState = {
      ...currentState,
      folderFilesMap: updatedMap,
      documents: cleanFilter(currentState.documents),
      images: cleanFilter(currentState.images),
      videos: cleanFilter(currentState.videos),
      audio: cleanFilter(currentState.audio),
      secure: updateFn(currentState.secure),
      trash: updateFn(currentState.trash),
      favorites: allCurrentCandidates.filter(f => currentState.favIdSet.has(f.id) || Boolean(f.isFavorite)),
      recentFiles: updateFn(currentState.recentFiles).filter(f => !isFolderBoundItem(f)),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  removeFile(fileId: string, folderId?: string, category?: string) {
    if (!fileId) return;
    markItemDeleted(fileId);
    notifyFavoriteChange(fileId, false, category);
    const cat = category ||
      (currentState.documents.some(d => d.id === fileId) ? 'documents' :
        currentState.images.some(i => i.id === fileId) ? 'images' :
          currentState.videos.some(v => v.id === fileId) ? 'videos' :
            currentState.audio.some(a => a.id === fileId) ? 'audio' :
              (currentState.downloads || []).some((d: any) => d.id === fileId) ? 'downloads' :
                folderId ? 'classeur' : 'documents');
    deletionListeners.forEach(fn => { try { fn(fileId, cat); } catch { } });
    const filterFn = (list: FileItem[]) => list.filter(f => f.id !== fileId);
    const updatedMap = { ...currentState.folderFilesMap };
    if (folderId && updatedMap[folderId]) {
      updatedMap[folderId] = filterFn(updatedMap[folderId]);
    } else {
      for (const k of Object.keys(updatedMap)) {
        updatedMap[k] = filterFn(updatedMap[k]);
      }
    }
    currentState = {
      ...currentState,
      folderFilesMap: updatedMap,
      documents: filterFn(currentState.documents),
      images: filterFn(currentState.images),
      videos: filterFn(currentState.videos),
      audio: filterFn(currentState.audio),
      downloads: (currentState.downloads || []).filter(d => d.id !== fileId) as any,
      secure: filterFn(currentState.secure),
      recentFiles: filterFn(currentState.recentFiles),
      trash: filterFn(currentState.trash),
      favorites: filterFn(currentState.favorites),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  removeFiles(fileIds: string[], category?: string) {
    if (!fileIds || fileIds.length === 0) return;
    fileIds.forEach(id => {
      markItemDeleted(id);
      dismissedRecentSet.add(id);
      CloudStorageAPI.dismissRecent(id).catch(() => { });
      notifyFavoriteChange(id, false, category);
      const cat = category ||
        (currentState.documents.some(d => d.id === id) ? 'documents' :
          currentState.images.some(i => i.id === id) ? 'images' :
            currentState.videos.some(v => v.id === id) ? 'videos' :
              currentState.audio.some(a => a.id === id) ? 'audio' :
                (currentState.downloads || []).some((d: any) => d.id === id) ? 'downloads' :
                  'documents');
      deletionListeners.forEach(fn => { try { fn(id, cat); } catch { } });
    });
    const idSet = new Set(fileIds);
    const filterFn = (list: FileItem[]) => list.filter(f => !idSet.has(f.id));
    const updatedMap = { ...currentState.folderFilesMap };
    for (const k of Object.keys(updatedMap)) {
      updatedMap[k] = filterFn(updatedMap[k]);
    }
    currentState = {
      ...currentState,
      folderFilesMap: updatedMap,
      documents: filterFn(currentState.documents),
      images: filterFn(currentState.images),
      videos: filterFn(currentState.videos),
      audio: filterFn(currentState.audio),
      downloads: (currentState.downloads || []).filter(d => !idSet.has(d.id)) as any,
      secure: filterFn(currentState.secure),
      recentFiles: filterFn(currentState.recentFiles),
      trash: filterFn(currentState.trash),
      favorites: filterFn(currentState.favorites),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  reconcileFileId(tempId: string, realId: string, folderId?: string) {
    if (!tempId || !realId || tempId === realId) return;
    unmarkItemDeleted(realId);
    const replaceId = (list: FileItem[]) => list.map(f => f.id === tempId ? { ...f, id: realId } : f);
    const updatedMap = { ...currentState.folderFilesMap };
    if (folderId && updatedMap[folderId]) {
      updatedMap[folderId] = replaceId(updatedMap[folderId]);
    } else {
      for (const k of Object.keys(updatedMap)) {
        updatedMap[k] = replaceId(updatedMap[k]);
      }
    }
    currentState = {
      ...currentState,
      folderFilesMap: updatedMap,
      documents: replaceId(currentState.documents),
      images: replaceId(currentState.images),
      videos: replaceId(currentState.videos),
      audio: replaceId(currentState.audio),
      downloads: (currentState.downloads || []).map((d: any) => d.id === tempId ? { ...d, id: realId } : d) as any,
      recentFiles: replaceId(currentState.recentFiles),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  removeFileFromCategory(fileId: string, category?: string, folderId?: string) {
    notifyFavoriteChange(fileId, false, category);
    dismissedRecentSet.add(fileId);
    CloudStorageAPI.dismissRecent(fileId).catch(() => { });
    const filterFn = (list: FileItem[]) => list.filter(f => f.id !== fileId);
    const updatedMap = { ...currentState.folderFilesMap };
    if (folderId && updatedMap[folderId]) {
      updatedMap[folderId] = filterFn(updatedMap[folderId]);
    } else if (!category || category === 'classeur' || category === 'folder') {
      for (const k of Object.keys(updatedMap)) {
        updatedMap[k] = filterFn(updatedMap[k]);
      }
    }
    currentState = {
      ...currentState,
      folderFilesMap: updatedMap,
      documents: (!category || category === 'documents') ? filterFn(currentState.documents) : currentState.documents,
      images: (!category || category === 'images') ? filterFn(currentState.images) : currentState.images,
      videos: (!category || category === 'videos') ? filterFn(currentState.videos) : currentState.videos,
      audio: (!category || category === 'audio') ? filterFn(currentState.audio) : currentState.audio,
      downloads: (!category || category === 'downloads') ? (currentState.downloads || []).filter(d => d.id !== fileId) as any : currentState.downloads,
      secure: (!category || category === 'secure') ? filterFn(currentState.secure) : currentState.secure,
      recentFiles: filterFn(currentState.recentFiles),
      trash: (!category || category === 'trash') ? filterFn(currentState.trash) : currentState.trash,
      favorites: filterFn(currentState.favorites),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  permanentlyRemoveTrashFile(fileId: string) {
    markTrashItemPermanentlyDeleted(fileId);
    dismissedRecentSet.add(fileId);
    CloudStorageAPI.dismissRecent(fileId).catch(() => { });

    // Trouver tous les fichiers enfants si c'est un dossier
    const childIds: string[] = [];
    currentState.trash.forEach(t => {
      const pId = t.originalFolderId || (t as any).folderId || (t as any).original_folder_id || (t.metadata && (t.metadata.folderId || t.metadata.originalFolderId));
      if (pId === fileId) {
        childIds.push(t.id);
      }
    });

    const allIds = [fileId, ...childIds];
    allIds.forEach(id => {
      markTrashItemPermanentlyDeleted(id);
      dismissedRecentSet.add(id);
    });

    // Notifier le tombstoneChecker (localSyncReplication) si disponible
    if (tombstoneChecker) {
      allIds.forEach(id => {
        deletionListeners.forEach(fn => { try { fn(id, 'trash'); } catch { } });
      });
    }

    const removeSet = new Set(allIds);
    const updatedMap = { ...currentState.folderFilesMap };
    delete updatedMap[fileId];

    currentState = {
      ...currentState,
      trash: currentState.trash.filter(f => !removeSet.has(f.id)),
      folderFilesMap: updatedMap,
      recentFiles: (currentState.recentFiles || []).filter(f => !removeSet.has(f.id)),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  removeTrashFileQuietly(fileId: string) {
    currentState = {
      ...currentState,
      trash: currentState.trash.filter(f => f.id !== fileId),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  moveToTrash(items: FileItem | FileItem[]) {
    const arr = (Array.isArray(items) ? items : [items]).filter(Boolean);
    if (arr.length === 0) return;
    const idSet = new Set(arr.map(f => f.id));

    // Supprimer définitivement et immédiatement tous les éléments mis en corbeille des Favoris
    // ET effacer définitivement leur aperçu des récents (ne doit JAMAIS réapparaître même après restauration)
    arr.forEach(f => {
      unmarkTrashItemPermanentlyDeleted(f.id);
      notifyFavoriteChange(f.id, false, f.category);
      dismissedRecentSet.add(f.id);
      CloudStorageAPI.dismissRecent(f.id).catch(() => { });
      if (f.category === 'classeur_folder' || f.category === 'folder' || (f as any).model) {
        const childFiles = currentState.folderFilesMap[f.id] || [];
        childFiles.forEach(cf => {
          notifyFavoriteChange(cf.id, false, cf.category);
          dismissedRecentSet.add(cf.id);
          CloudStorageAPI.dismissRecent(cf.id).catch(() => { });
        });
      }
    });

    const nonFolderItems = arr.filter(f => f.category !== 'classeur_folder' && f.category !== 'folder' && !(f as any).model && f.sourceCategory !== 'classeur_folder');
    const nonFolderIdSet = new Set(nonFolderItems.map(f => f.id));
    const filterFn = (list: FileItem[]) => list.filter(f => !nonFolderIdSet.has(f.id));
    const clearFavFn = (list: FileItem[]) => list.map(f => idSet.has(f.id) ? { ...f, isFavorite: false } : f);

    const updatedMap = { ...currentState.folderFilesMap };
    for (const k of Object.keys(updatedMap)) {
      updatedMap[k] = updatedMap[k].filter(f => !idSet.has(f.id));
    }
    const trashedItems = arr.map(f => ({ ...f, isTrash: true, isFavorite: false }));
    const existingTrash = currentState.trash.filter(t => !idSet.has(t.id));
    currentState = {
      ...currentState,
      folderFilesMap: updatedMap,
      documents: filterFn(clearFavFn(currentState.documents)),
      images: filterFn(clearFavFn(currentState.images)),
      videos: filterFn(clearFavFn(currentState.videos)),
      audio: filterFn(clearFavFn(currentState.audio)),
      downloads: (currentState.downloads || []).filter(d => !idSet.has(d.id)) as any,
      classeurFolders: (currentState.classeurFolders || []).filter(cf => !idSet.has(cf.id)),
      secure: filterFn(currentState.secure),
      recentFiles: filterFn(currentState.recentFiles),
      favorites: currentState.favorites.filter(f => !idSet.has(f.id)),
      trash: [...trashedItems, ...existingTrash],
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  restoreFromTrash(items: FileItem | FileItem[]) {
    const arr = (Array.isArray(items) ? items : [items]).filter(Boolean);
    if (arr.length === 0) return;
    const initialIdSet = new Set(arr.map(f => f.id));

    // 1. Si un dossier est restauré, identifier et restaurer simultanément tous les fichiers
    // qui étaient contenus dans ce dossier et qui se trouvent dans la corbeille
    const folderIds = new Set(
      arr.filter(f => f.category === 'classeur_folder' || f.category === 'folder' || (f as any).isFolder || (f as any).sourceCategory === 'classeur_folder').map(f => f.id)
    );
    const childFilesInTrash: FileItem[] = [];
    if (folderIds.size > 0) {
      currentState.trash.forEach(t => {
        const pId = t.originalFolderId || (t as any).folderId || (t as any).original_folder_id || (t.metadata && (t.metadata.folderId || t.metadata.originalFolderId));
        if (pId && folderIds.has(pId)) {
          childFilesInTrash.push(t);
        }
      });
    }

    arr.forEach(file => {
      const meta = (file as any).metadata || {};
      if (meta.containedFiles && Array.isArray(meta.containedFiles)) {
        meta.containedFiles.forEach((cf: any) => {
          if (cf?.id && !initialIdSet.has(cf.id) && !childFilesInTrash.some(c => c.id === cf.id)) {
            const fromTrash = currentState.trash.find(t => t.id === cf.id);
            if (fromTrash) childFilesInTrash.push(fromTrash);
            else childFilesInTrash.push({ ...cf, isTrash: false, originalFolderId: file.id });
          }
        });
      }
    });

    const allToRestore = [...arr, ...childFilesInTrash.filter(c => !initialIdSet.has(c.id))];
    const allIdSet = new Set(allToRestore.map(f => f.id));

    // 2. Dégager activement les tombstones et marques de suppression locale
    allToRestore.forEach(file => {
      unmarkItemDeleted(file.id);
      unmarkTrashItemPermanentlyDeleted(file.id);
    });

    const newTrash = currentState.trash.filter(t => !allIdSet.has(t.id));
    let newDocs = [...currentState.documents];
    let newImgs = [...currentState.images];
    let newVids = [...currentState.videos];
    let newAuds = [...currentState.audio];
    let newDls = [...currentState.downloads];
    let newFolders = [...currentState.classeurFolders];
    const updatedMap = { ...currentState.folderFilesMap };

    allToRestore.forEach(file => {
      const isFolder = file.category === 'classeur_folder' || file.category === 'folder' || (file as any).isFolder || (file as any).sourceCategory === 'classeur_folder';
      const meta = (file as any).metadata || {};
      const restored: FileItem = {
        ...file,
        isTrash: false,
        isFavorite: false, // Définitivement non-favori lors de la restauration
      };
      currentState.favIdSet.delete(file.id);

      if (isFolder) {
        const folderModel = Number(meta.model || meta.modelId || meta.model_id || 1);
        const validModel: 1 | 2 | 3 | 4 = (folderModel >= 1 && folderModel <= 4) ? (folderModel as 1 | 2 | 3 | 4) : 1;
        const restoredFolder: ClasseurCreatedFolder = {
          id: file.id,
          name: file.name || 'Dossier',
          model: validModel,
          modelId: meta.modelId || meta.model_id || String(validModel),
          primaryColor: meta.primaryColor || meta.primary_color || '#EA580C',
          accentColor: meta.accentColor || meta.accent_color || '#F97316',
          secondaryColor: meta.secondaryColor || meta.secondary_color,
          badge: meta.badge,
          iconType: meta.iconType || meta.icon_type,
          iconName: meta.iconName || meta.icon_name || 'Folder',
          textDark: Boolean(meta.textDark ?? meta.text_dark),
          dateText: meta.dateText || meta.date_text || file.date || new Date().toLocaleDateString('fr-FR'),
          createdAt: Number(meta.createdAt || Date.now()),
          positionX: Number(meta.positionX ?? meta.position_x ?? 0),
          positionY: Number(meta.positionY ?? meta.position_y ?? 0),
          displayOrder: Number(meta.displayOrder ?? meta.display_order ?? 0),
          zoomLevel: Number(meta.zoomLevel ?? meta.zoom_level ?? 10),
          parentId: meta.parentId || meta.parent_id || undefined,
          isPinned: Boolean(meta.isPinned ?? meta.is_pinned),
          isFavorite: false, // Définitivement non-favori
        };
        newFolders = [restoredFolder, ...newFolders.filter(f => f.id !== file.id)];
        if (meta.containedFiles && Array.isArray(meta.containedFiles) && meta.containedFiles.length > 0) {
          updatedMap[file.id] = meta.containedFiles;
        }
        if (restoreUpsertNotifier) {
          try { restoreUpsertNotifier(file.id, 'classeur_folder', restoredFolder); } catch { }
        }
      } else {
        const targetFolderId = file.originalFolderId || (file as any).folderId;
        const rawCat = (file.sourceCategory || file.originalCategory || file.category || '').toLowerCase();
        const fileExtStr = String((file as any).extension || (file.name && file.name.includes('.') ? file.name.split('.').pop() : '') || '').toLowerCase().replace(/^\./, '');
        const rawNameLower = (file.name || '').toLowerCase();
        const detectedByExt = detectFileCategory({ name: file.name, type: file.type, extension: fileExtStr });
        const isMediaExt =
          /\.(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name || '') ||
          /^(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(fileExtStr) ||
          rawNameLower.includes('whatsapp image') ||
          rawNameLower.includes('whatsapp video') ||
          rawNameLower.includes('whatsapp audio') ||
          rawNameLower.startsWith('img-') ||
          rawNameLower.startsWith('vid-') ||
          rawNameLower.startsWith('aud-');

        const isRealClasseurFolder =
          Boolean(targetFolderId) &&
          !['images', 'videos', 'audio', 'documents', 'default-folder', 'root', 'menu-images', 'menu-videos', 'menu-audio', 'menu-documents', 'default'].includes(targetFolderId!) &&
          rawCat === 'classeur' &&
          !isMediaExt;

        // Débloquer le fichier des ensembles de suppression mémoire (100 % D1)
        unmarkItemDeleted(file.id);
        unmarkTrashItemPermanentlyDeleted(file.id);

        if (isRealClasseurFolder && targetFolderId) {
          restored.category = 'classeur';
          restored.originalFolderId = targetFolderId;
          restored.folderId = targetFolderId;
          if (!updatedMap[targetFolderId]) updatedMap[targetFolderId] = [];
          updatedMap[targetFolderId] = [restored, ...updatedMap[targetFolderId].filter(f => f.id !== file.id)];
          if (restoreUpsertNotifier) {
            try { restoreUpsertNotifier(file.id, 'classeur', restored); } catch { }
          }
        } else {
          const fileIdStr = String(file.id || '').toLowerCase();
          let detectedCat = rawCat;
          if (
            rawCat === 'audio' ||
            fileIdStr.startsWith('aud-') ||
            fileIdStr.startsWith('aud_') ||
            (file as any).isAudio ||
            Boolean((file as any).audioUrl) ||
            rawNameLower.includes('whatsapp audio') ||
            ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(fileExtStr)
          ) {
            detectedCat = 'audio';
          } else if (
            rawCat === 'videos' ||
            fileIdStr.startsWith('vid-') ||
            fileIdStr.startsWith('video_') ||
            (file as any).isVideo ||
            Boolean((file as any).videoUrl) ||
            rawNameLower.includes('whatsapp video') ||
            ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(fileExtStr)
          ) {
            detectedCat = 'videos';
          } else if (
            rawCat === 'images' ||
            fileIdStr.startsWith('img-') ||
            fileIdStr.startsWith('image_') ||
            (file as any).isImage ||
            Boolean((file as any).imageUrl) ||
            rawNameLower.includes('whatsapp image') ||
            ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(fileExtStr)
          ) {
            detectedCat = 'images';
          } else if (isMediaExt && detectedByExt) {
            detectedCat = detectedByExt;
          } else if (!detectedCat || detectedCat === 'trash' || detectedCat === 'folder' || detectedCat === 'secure' || (detectedByExt !== 'documents' && detectedCat === 'documents')) {
            detectedCat = detectedByExt || 'documents';
          }

          const baseUrl = getWorkerApiUrl().replace(/\/+$/, '');
          let cleanR2Key = String((file as any).r2Key || (file as any).r2_key || meta.r2Key || '').trim();
          try {
            while (cleanR2Key.includes('%')) {
              const next = decodeURIComponent(cleanR2Key);
              if (next === cleanR2Key) break;
              cleanR2Key = next;
            }
          } catch { }
          const streamFallback = file.id ? `${baseUrl}/api/cloud/stream/${encodeURIComponent(file.id)}` : '';
          const r2Fallback = cleanR2Key ? `${baseUrl}/api/cloud/file/${detectedCat}/${encodeURIComponent(cleanR2Key)}` : '';

          let workingUrl = String((file as any).url || '').trim().replace(/%252F/gi, '%2F');
          if (
            !workingUrl ||
            workingUrl.startsWith('blob:') ||
            workingUrl.includes('localhost') ||
            workingUrl.includes('/api/cloud/file/trash/') ||
            workingUrl.includes('/api/cloud/file/secure/')
          ) {
            workingUrl = r2Fallback || streamFallback || workingUrl || '';
          }

          let workingPreview = String((file as any).previewUrl || '').trim().replace(/%252F/gi, '%2F');
          if (
            !workingPreview ||
            workingPreview.startsWith('blob:') ||
            workingPreview.includes('localhost') ||
            workingPreview.includes('/api/cloud/file/trash/') ||
            workingPreview.includes('/api/cloud/file/secure/')
          ) {
            workingPreview = workingUrl || streamFallback;
          }

          restored.r2Key = cleanR2Key || undefined;
          restored.url = workingUrl;
          restored.previewUrl = workingPreview;
          restored.thumbnailUrl = workingPreview;
          if (fileExtStr) restored.extension = fileExtStr;

          if (detectedCat === 'audio' || (file as any).isAudio || (file.id && String(file.id).toLowerCase().startsWith('aud-'))) {
            const rawCover = String((file as any).coverUrl || (file as any).thumbnailUrl || meta.coverUrl || meta.thumbnailUrl || '').trim();
            const validCover = rawCover && !rawCover.startsWith('blob:') && !rawCover.includes('localhost')
              ? rawCover
              : undefined;
            restored.category = 'audio';
            restored.sourceCategory = 'audio';
            restored.originalCategory = 'audio';
            (restored as any).isAudio = true;
            (restored as any).isVideo = false;
            (restored as any).isImage = false;
            delete (restored as any).videoUrl;
            restored.audioUrl = workingUrl;
            restored.coverUrl = validCover;
            restored.thumbnailUrl = validCover;
            restored.previewUrl = validCover || workingUrl;
            restored.artist = (file as any).artist || meta.artist || 'Artiste inconnu';
            restored.album = (file as any).album || meta.album || '';
            (restored as any).durationSec = Number((file as any).durationSec || meta.durationSec || 0);
            newAuds = [restored, ...newAuds.filter(f => f.id !== file.id)];
            newVids = newVids.filter(f => f.id !== file.id);
            newDocs = newDocs.filter(f => f.id !== file.id);
            if (restoreUpsertNotifier) {
              try { restoreUpsertNotifier(file.id, 'audio', restored); } catch { }
            }
          } else if (detectedCat === 'images' || (file as any).isImage) {
            restored.category = 'images';
            (restored as any).isImage = true;
            (restored as any).isVideo = false;
            (restored as any).isAudio = false;
            newImgs = [restored, ...newImgs.filter(f => f.id !== file.id)];
            newDocs = newDocs.filter(f => f.id !== file.id);
            if (restoreUpsertNotifier) {
              try { restoreUpsertNotifier(file.id, 'images', restored); } catch { }
            }
          } else if (detectedCat === 'videos' || !!file.videoUrl || (file as any).isVideo) {
            const rawVidThumb = String((file as any).thumbnailUrl || meta.thumbnailUrl || '').trim();
            const isValidVidThumb = rawVidThumb && !rawVidThumb.startsWith('blob:') && !rawVidThumb.includes('localhost') && (rawVidThumb.startsWith('data:image') || (rawVidThumb.includes('/api/cloud/thumbnail') && rawVidThumb.includes('st=')) || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawVidThumb));
            restored.category = 'videos';
            (restored as any).isVideo = true;
            (restored as any).isAudio = false;
            restored.videoUrl = workingUrl;
            restored.thumbnailUrl = isValidVidThumb ? rawVidThumb : undefined;
            restored.previewUrl = restored.thumbnailUrl || workingUrl;
            newVids = [restored, ...newVids.filter(f => f.id !== file.id)];
            newDocs = newDocs.filter(f => f.id !== file.id);
            if (restoreUpsertNotifier) {
              try { restoreUpsertNotifier(file.id, 'videos', restored); } catch { }
            }
          } else if (detectedCat === 'downloads') {
            restored.category = 'downloads';
            newDls = [restored as any, ...newDls.filter(f => f.id !== file.id)];
            if (restoreUpsertNotifier) {
              try { restoreUpsertNotifier(file.id, 'downloads', restored); } catch { }
            }
          } else {
            const rawDocThumb = String((file as any).thumbnailUrl || meta.thumbnailUrl || '').trim();
            const isValidDocThumb = rawDocThumb && !rawDocThumb.startsWith('blob:') && !rawDocThumb.includes('localhost') && (rawDocThumb.startsWith('data:image') || (rawDocThumb.includes('/api/cloud/thumbnail') && rawDocThumb.includes('st=')) || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawDocThumb));
            const finalDocThumb = isValidDocThumb ? rawDocThumb : undefined;
            restored.category = 'documents';
            restored.thumbnailUrl = finalDocThumb;
            restored.previewUrl = finalDocThumb || workingPreview;
            newDocs = [restored, ...newDocs.filter(f => f.id !== file.id)];
            if (restoreUpsertNotifier) {
              try { restoreUpsertNotifier(file.id, 'documents', restored); } catch { }
            }
          }
        }
      }
    });

    currentState = {
      ...currentState,
      trash: newTrash,
      classeurFolders: newFolders,
      documents: newDocs,
      images: newImgs,
      videos: newVids,
      audio: newAuds,
      downloads: newDls,
      folderFilesMap: updatedMap,
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  emptyTrash() {
    currentState.trash.forEach(t => {
      markTrashItemPermanentlyDeleted(t.id);
      deletionListeners.forEach(fn => { try { fn(t.id, 'trash'); } catch { } });
    });
    currentState = {
      ...currentState,
      trash: [],
    };
    notify();
  },

  moveToSecure(items: FileItem | FileItem[]) {
    const arr = (Array.isArray(items) ? items : [items]).filter(Boolean);
    if (arr.length === 0) return;
    const idSet = new Set(arr.map(f => f.id));
    const filterFn = (list: FileItem[]) => list.filter(f => !idSet.has(f.id));
    const updatedMap = { ...currentState.folderFilesMap };
    for (const k of Object.keys(updatedMap)) {
      updatedMap[k] = updatedMap[k].filter(f => !idSet.has(f.id));
    }
    const lockedItems = arr.map(f => {
      const fileExtStr = String((f as any).extension || (f.name && f.name.includes('.') ? f.name.split('.').pop() : '') || '').toLowerCase().replace(/^\./, '');
      const rawNameLower = (f.name || '').toLowerCase();
      const rawOrig = ((f as any).originalCategory || (f as any).sourceCategory || f.category || '').toLowerCase();
      const fIdStr = String(f.id || '').toLowerCase();
      const detectedByExt = detectFileCategory({ name: f.name, type: (f as any).type, extension: fileExtStr });
      const isMediaExt =
        /\.(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(f.name || '') ||
        /^(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(fileExtStr) ||
        rawNameLower.includes('whatsapp image') ||
        rawNameLower.includes('whatsapp video') ||
        rawNameLower.includes('whatsapp audio') ||
        rawNameLower.startsWith('img-') ||
        rawNameLower.startsWith('vid-') ||
        rawNameLower.startsWith('aud-');

      let origCat = rawOrig;
      if (
        rawOrig === 'audio' ||
        fIdStr.startsWith('aud-') ||
        fIdStr.startsWith('aud_') ||
        (f as any).isAudio ||
        Boolean((f as any).audioUrl) ||
        rawNameLower.includes('whatsapp audio') ||
        ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(fileExtStr)
      ) {
        origCat = 'audio';
      } else if (
        rawOrig === 'videos' ||
        fIdStr.startsWith('vid-') ||
        fIdStr.startsWith('video_') ||
        (f as any).isVideo ||
        Boolean((f as any).videoUrl) ||
        rawNameLower.includes('whatsapp video') ||
        ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(fileExtStr)
      ) {
        origCat = 'videos';
      } else if (
        rawOrig === 'images' ||
        fIdStr.startsWith('img-') ||
        fIdStr.startsWith('image_') ||
        (f as any).isImage ||
        Boolean((f as any).imageUrl) ||
        rawNameLower.includes('whatsapp image') ||
        ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(fileExtStr)
      ) {
        origCat = 'images';
      } else if (isMediaExt && detectedByExt) {
        origCat = detectedByExt;
      } else if (!origCat || origCat === 'secure' || origCat === 'trash' || (detectedByExt !== 'documents' && origCat === 'documents')) {
        origCat = detectedByExt || 'documents';
      }
      const isAud = origCat === 'audio';
      const isVid = origCat === 'videos';
      const isImg = origCat === 'images';
      const isDoc = origCat === 'documents';
      const resolvedCover = (f as any).coverUrl
        || (f as any).thumbnailUrl
        || (f as any).metadata?.coverUrl
        || (isAud && f.previewUrl && !f.previewUrl.startsWith('blob:') && !f.previewUrl.includes('.mp3') ? f.previewUrl : '')
        || '';
      const rawVidThumb = String((f as any).thumbnailUrl || (f as any).metadata?.thumbnailUrl || '').trim();
      const isValidVidThumb = rawVidThumb && !rawVidThumb.startsWith('blob:') && !rawVidThumb.includes('localhost') && (rawVidThumb.startsWith('data:image') || (rawVidThumb.includes('/api/cloud/thumbnail') && rawVidThumb.includes('st=')) || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawVidThumb));
      const vidThumb = isVid ? (isValidVidThumb ? rawVidThumb : undefined) : undefined;

      const rawDocThumb = String((f as any).thumbnailUrl || (f as any).metadata?.thumbnailUrl || ((f as any).previewUrl && !f.previewUrl?.endsWith('.pdf') && !f.previewUrl?.endsWith('.docx') ? f.previewUrl : '') || '').trim();
      const isValidDocThumb = rawDocThumb && !rawDocThumb.startsWith('blob:') && !rawDocThumb.includes('localhost') && (rawDocThumb.startsWith('data:image') || (rawDocThumb.includes('/api/cloud/thumbnail') && rawDocThumb.includes('st=')) || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawDocThumb));
      const docThumb = isDoc ? (isValidDocThumb ? rawDocThumb : undefined) : undefined;

      return {
        ...f,
        category: 'secure',
        originalCategory: origCat,
        sourceCategory: origCat,
        isSecure: true,
        isAudio: isAud,
        isVideo: isVid,
        isImage: isImg,
        audioUrl: isAud ? ((f as any).audioUrl || f.url) : undefined,
        videoUrl: isVid ? ((f as any).videoUrl || f.url) : undefined,
        coverUrl: isAud ? (resolvedCover || (f as any).coverUrl || undefined) : (f as any).coverUrl,
        thumbnailUrl: isAud ? (resolvedCover || (f as any).thumbnailUrl || undefined) : isVid ? (vidThumb || (f as any).thumbnailUrl) : isDoc ? (docThumb || (f as any).thumbnailUrl) : (f as any).thumbnailUrl,
        previewUrl: isAud ? (resolvedCover || f.previewUrl) : isVid ? (vidThumb || f.previewUrl) : isDoc ? (docThumb || f.previewUrl) : f.previewUrl,
        artist: (f as any).artist || (f as any).metadata?.artist,
        title: (f as any).title || (f as any).metadata?.title || f.name,
        album: (f as any).album || (f as any).metadata?.album,
        durationSec: (f as any).durationSec || (f as any).metadata?.durationSec || 0,
        lyricsSnippet: (f as any).lyricsSnippet || '',
        fullLyrics: (f as any).fullLyrics || []
      };
    });
    const existingSecure = currentState.secure.filter(s => !idSet.has(s.id));
    currentState = {
      ...currentState,
      folderFilesMap: updatedMap,
      documents: filterFn(currentState.documents),
      images: filterFn(currentState.images),
      videos: filterFn(currentState.videos),
      audio: filterFn(currentState.audio),
      downloads: (currentState.downloads || []).filter(d => !idSet.has(d.id)) as any,
      recentFiles: filterFn(currentState.recentFiles),
      favorites: filterFn(currentState.favorites),
      secure: [...lockedItems, ...existingSecure],
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  restoreFromSecure(items: FileItem | FileItem[]) {
    const arr = (Array.isArray(items) ? items : [items]).filter(Boolean);
    if (arr.length === 0) return;
    const initialIdSet = new Set(arr.map(f => f.id));

    // Si un dossier est déverrouillé, identifier et restaurer simultanément tous les fichiers enfants contenus dans le dossier sécurisé
    const folderIds = new Set(
      arr.filter(f => f.category === 'classeur_folder' || f.category === 'folder' || (f as any).isFolder || (f as any).sourceCategory === 'classeur_folder' || (f as any).originalCategory === 'classeur_folder').map(f => f.id)
    );
    const childFilesInSecure: FileItem[] = [];
    if (folderIds.size > 0) {
      currentState.secure.forEach(s => {
        const pId = s.originalFolderId || (s as any).folderId || (s as any).original_folder_id || (s.metadata && (s.metadata.folderId || s.metadata.originalFolderId));
        if (pId && folderIds.has(pId)) {
          childFilesInSecure.push(s);
        }
      });
    }

    arr.forEach(file => {
      const meta = (file as any).metadata || {};
      if (meta.containedFiles && Array.isArray(meta.containedFiles)) {
        meta.containedFiles.forEach((cf: any) => {
          if (cf?.id && !initialIdSet.has(cf.id) && !childFilesInSecure.some(c => c.id === cf.id)) {
            const fromSec = currentState.secure.find(s => s.id === cf.id);
            if (fromSec) childFilesInSecure.push(fromSec);
            else childFilesInSecure.push({ ...cf, isSecure: false, originalFolderId: file.id });
          }
        });
      }
    });

    const allToRestore = [...arr, ...childFilesInSecure.filter(c => !initialIdSet.has(c.id))];
    const allIdSet = new Set(allToRestore.map(f => f.id));
    const newSecure = currentState.secure.filter(s => !allIdSet.has(s.id));
    let newFolders = [...currentState.classeurFolders];
    let newDocs = [...currentState.documents];
    let newImgs = [...currentState.images];
    let newVids = [...currentState.videos];
    let newAuds = [...currentState.audio];
    let newDls = [...currentState.downloads];
    const updatedMap = { ...currentState.folderFilesMap };

    allToRestore.forEach(file => {
      const fileExtStr = String((file as any).extension || (file.name && file.name.includes('.') ? file.name.split('.').pop() : '') || '').toLowerCase().replace(/^\./, '');
      const rawNameLower = (file.name || '').toLowerCase();
      const rawOrig = ((file as any).originalCategory || (file as any).sourceCategory || file.category || '').toLowerCase();
      const fIdStr = String(file.id || '').toLowerCase();

      const isFolder = rawOrig === 'classeur_folder' || file.category === 'classeur_folder' || (file as any).isFolder || (file as any).model;
      if (isFolder) {
        const meta = (file as any).metadata || {};
        const folderModel = Number(meta.model || meta.modelId || meta.model_id || 1);
        const validModel: 1 | 2 | 3 | 4 = (folderModel >= 1 && folderModel <= 4) ? (folderModel as 1 | 2 | 3 | 4) : 1;
        const restoredFolder: ClasseurCreatedFolder = {
          id: file.id,
          name: file.name || 'Dossier',
          model: validModel,
          modelId: meta.modelId || meta.model_id || String(validModel),
          primaryColor: meta.primaryColor || meta.primary_color || '#EA580C',
          accentColor: meta.accentColor || meta.accent_color || '#F97316',
          secondaryColor: meta.secondaryColor || meta.secondary_color,
          badge: meta.badge,
          iconType: meta.iconType || meta.icon_type,
          iconName: meta.iconName || meta.icon_name || 'Folder',
          textDark: Boolean(meta.textDark ?? meta.text_dark),
          dateText: meta.dateText || meta.date_text || file.date || new Date().toLocaleDateString('fr-FR'),
          createdAt: Number(meta.createdAt || Date.now()),
          positionX: Number(meta.positionX ?? meta.position_x ?? 0),
          positionY: Number(meta.positionY ?? meta.position_y ?? 0),
          displayOrder: Number(meta.displayOrder ?? meta.display_order ?? 0),
          zoomLevel: Number(meta.zoomLevel ?? meta.zoom_level ?? 10),
          parentId: meta.parentId || meta.parent_id || undefined,
          isPinned: Boolean(meta.isPinned ?? meta.is_pinned),
          isFavorite: false,
        };
        newFolders = [restoredFolder, ...newFolders.filter(f => f.id !== file.id)];
        if (meta.containedFiles && Array.isArray(meta.containedFiles) && meta.containedFiles.length > 0) {
          updatedMap[file.id] = meta.containedFiles;
        }
        if (restoreUpsertNotifier) {
          try { restoreUpsertNotifier(file.id, 'classeur_folder', restoredFolder); } catch { }
        }
        return;
      }

      const detectedByExt = detectFileCategory({ name: file.name, type: (file as any).type, extension: fileExtStr });
      const isMediaExt =
        /\.(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name || '') ||
        /^(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(fileExtStr) ||
        rawNameLower.includes('whatsapp image') ||
        rawNameLower.includes('whatsapp video') ||
        rawNameLower.includes('whatsapp audio') ||
        rawNameLower.startsWith('img-') ||
        rawNameLower.startsWith('vid-') ||
        rawNameLower.startsWith('aud-');

      let origCat = rawOrig;
      if (
        rawOrig === 'audio' ||
        fIdStr.startsWith('aud-') ||
        fIdStr.startsWith('aud_') ||
        (file as any).isAudio ||
        Boolean((file as any).audioUrl) ||
        rawNameLower.includes('whatsapp audio') ||
        ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(fileExtStr)
      ) {
        origCat = 'audio';
      } else if (
        rawOrig === 'videos' ||
        fIdStr.startsWith('vid-') ||
        fIdStr.startsWith('video_') ||
        (file as any).isVideo ||
        Boolean((file as any).videoUrl) ||
        rawNameLower.includes('whatsapp video') ||
        ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(fileExtStr)
      ) {
        origCat = 'videos';
      } else if (
        rawOrig === 'images' ||
        fIdStr.startsWith('img-') ||
        fIdStr.startsWith('image_') ||
        (file as any).isImage ||
        Boolean((file as any).imageUrl) ||
        rawNameLower.includes('whatsapp image') ||
        ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(fileExtStr)
      ) {
        origCat = 'images';
      } else if (isMediaExt && detectedByExt) {
        origCat = detectedByExt;
      } else if (!origCat || origCat === 'secure' || origCat === 'trash' || (detectedByExt !== 'documents' && origCat === 'documents')) {
        origCat = detectedByExt || 'documents';
      }
      const meta = (file as any).metadata || {};
      const isAud = origCat === 'audio';
      const baseUrl = getWorkerApiUrl().replace(/\/+$/, '');
      const resolvedCover = (file as any).coverUrl
        || (file as any).thumbnailUrl
        || meta.coverUrl
        || meta.thumbnailUrl
        || (isAud && (file as any).previewUrl && !(file as any).previewUrl.startsWith('blob:') && !(file as any).previewUrl.includes('.mp3') ? (file as any).previewUrl : '')
        || (isAud && file.id ? `${baseUrl}/api/cloud/thumbnail/${encodeURIComponent(file.id)}` : '')
        || '';

      const streamFallback = file.id ? `${baseUrl}/api/cloud/stream/${encodeURIComponent(file.id)}` : '';
      let r2Key = String((file as any).r2Key || (file as any).r2_key || meta.r2Key || '').trim();
      try {
        while (r2Key.includes('%')) {
          const next = decodeURIComponent(r2Key);
          if (next === r2Key) break;
          r2Key = next;
        }
      } catch { }
      const r2Fallback = r2Key ? `${baseUrl}/api/cloud/file/${origCat}/${encodeURIComponent(r2Key)}` : '';

      let workingUrl = String((file as any).url || '').trim().replace(/%252F/gi, '%2F');
      if (!workingUrl || workingUrl.startsWith('blob:') || workingUrl.includes('localhost') || workingUrl.includes('/api/cloud/file/secure/') || workingUrl.includes('/api/cloud/file/trash/')) {
        workingUrl = r2Fallback || streamFallback || workingUrl || '';
      }

      let workingPreview = String((file as any).previewUrl || '').trim().replace(/%252F/gi, '%2F');
      if (!workingPreview || workingPreview.startsWith('blob:') || workingPreview.includes('localhost') || workingPreview.includes('/api/cloud/file/secure/') || workingPreview.includes('/api/cloud/file/trash/')) {
        workingPreview = workingUrl || streamFallback;
      }

      const isVid = origCat === 'videos';
      const isDoc = origCat === 'documents';
      const rawVidThumb = String((file as any).thumbnailUrl || meta.thumbnailUrl || '').trim();
      const isValidVidThumb = rawVidThumb && !rawVidThumb.startsWith('blob:') && !rawVidThumb.includes('localhost') && (rawVidThumb.startsWith('data:image') || rawVidThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawVidThumb));
      const resolvedVidThumb = isVid ? (isValidVidThumb ? rawVidThumb : (file.id ? `${baseUrl}/api/cloud/thumbnail/${encodeURIComponent(file.id)}` : workingPreview)) : '';

      const rawDocThumb = String((file as any).thumbnailUrl || meta.thumbnailUrl || '').trim();
      const isValidDocThumb = rawDocThumb && !rawDocThumb.startsWith('blob:') && !rawDocThumb.includes('localhost') && (rawDocThumb.startsWith('data:image') || rawDocThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawDocThumb));
      const resolvedDocThumb = isDoc ? (isValidDocThumb ? rawDocThumb : (file.id ? `${baseUrl}/api/cloud/thumbnail/${encodeURIComponent(file.id)}` : workingPreview)) : '';

      const restored: any = {
        ...file,
        isSecure: false,
        category: origCat,
        originalCategory: origCat,
        sourceCategory: origCat,
        extension: fileExtStr || (file as any).extension,
        r2Key: r2Key || undefined,
        url: workingUrl,
        previewUrl: isAud ? (resolvedCover || workingPreview) : isVid ? (resolvedVidThumb || workingPreview) : isDoc ? (resolvedDocThumb || workingPreview) : workingPreview,
        thumbnailUrl: isAud ? (resolvedCover || undefined) : isVid ? (resolvedVidThumb || undefined) : isDoc ? (resolvedDocThumb || undefined) : ((file as any).thumbnailUrl || workingPreview),
        coverUrl: isAud ? (resolvedCover || (file as any).coverUrl || undefined) : (file as any).coverUrl,
        videoUrl: origCat === 'videos' ? workingUrl : undefined,
        audioUrl: origCat === 'audio' ? workingUrl : undefined,
        isImage: origCat === 'images',
        isVideo: origCat === 'videos',
        isAudio: origCat === 'audio',
        artist: (file as any).artist || meta.artist || undefined,
        title: (file as any).title || meta.title || file.name,
        album: (file as any).album || meta.album || undefined,
        durationSec: (file as any).durationSec || meta.durationSec || 0,
        lyricsSnippet: (file as any).lyricsSnippet || meta.lyricsSnippet || '',
        fullLyrics: (file as any).fullLyrics || meta.fullLyrics || []
      };

      // Débloquer le fichier des ensembles de suppression mémoire (100 % D1)
      unmarkItemDeleted(file.id);
      unmarkTrashItemPermanentlyDeleted(file.id);

      const targetFId = (file as any).originalFolderId || (file as any).folderId || (file as any).original_folder_id;
      if (origCat === 'classeur' && targetFId) {
        if (!updatedMap[targetFId]) updatedMap[targetFId] = [];
        updatedMap[targetFId] = [restored, ...updatedMap[targetFId].filter(f => f.id !== file.id)];
      } else if (origCat === 'images') {
        newImgs = [restored, ...newImgs.filter(f => f.id !== file.id)];
        newDocs = newDocs.filter(f => f.id !== file.id);
        newVids = newVids.filter(f => f.id !== file.id);
      } else if (origCat === 'videos') {
        newVids = [restored, ...newVids.filter(f => f.id !== file.id)];
        newDocs = newDocs.filter(f => f.id !== file.id);
        newAuds = newAuds.filter(f => f.id !== file.id);
      } else if (origCat === 'audio') {
        newAuds = [restored, ...newAuds.filter(f => f.id !== file.id)];
        newDocs = newDocs.filter(f => f.id !== file.id);
        newVids = newVids.filter(f => f.id !== file.id);
      } else if (origCat === 'downloads') {
        newDls = [restored as any, ...newDls.filter(f => f.id !== file.id)];
      } else {
        newDocs = [restored, ...newDocs.filter(f => f.id !== file.id)];
      }
    });

    currentState = {
      ...currentState,
      secure: newSecure,
      classeurFolders: newFolders,
      documents: newDocs,
      images: newImgs,
      videos: newVids,
      audio: newAuds,
      downloads: newDls,
      folderFilesMap: updatedMap,
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  deleteSecureToTrash(items: FileItem | FileItem[]) {
    const arr = (Array.isArray(items) ? items : [items]).filter(Boolean);
    if (arr.length === 0) return;
    const initialIdSet = new Set(arr.map(f => f.id));

    // Identifier les dossiers et tous leurs fichiers enfants dans le dossier sécurisé
    const folderIds = new Set(
      arr.filter(f => f.category === 'classeur_folder' || f.category === 'folder' || (f as any).isFolder || (f as any).sourceCategory === 'classeur_folder' || (f as any).originalCategory === 'classeur_folder').map(f => f.id)
    );
    const childFilesInSecure: FileItem[] = [];
    if (folderIds.size > 0) {
      currentState.secure.forEach(s => {
        const pId = s.originalFolderId || (s as any).folderId || (s as any).original_folder_id || (s.metadata && (s.metadata.folderId || s.metadata.originalFolderId));
        if (pId && folderIds.has(pId)) {
          childFilesInSecure.push(s);
        }
      });
    }

    arr.forEach(file => {
      const meta = (file as any).metadata || {};
      if (meta.containedFiles && Array.isArray(meta.containedFiles)) {
        meta.containedFiles.forEach((cf: any) => {
          if (cf?.id && !initialIdSet.has(cf.id) && !childFilesInSecure.some(c => c.id === cf.id)) {
            const fromSec = currentState.secure.find(s => s.id === cf.id);
            if (fromSec) childFilesInSecure.push(fromSec);
            else childFilesInSecure.push({ ...cf, isSecure: false, originalFolderId: file.id });
          }
        });
      }
    });

    const allToTrash = [...arr, ...childFilesInSecure.filter(c => !initialIdSet.has(c.id))];
    const allIdSet = new Set(allToTrash.map(f => f.id));
    const newSecure = currentState.secure.filter(s => !allIdSet.has(s.id));
    const trashedItems = allToTrash.map(f => {
      const fileExtStr = String((f as any).extension || (f.name && f.name.includes('.') ? f.name.split('.').pop() : '') || '').toLowerCase().replace(/^\./, '');
      const rawNameLower = (f.name || '').toLowerCase();
      const rawOrig = ((f as any).originalCategory || (f as any).sourceCategory || f.category || '').toLowerCase();
      const fIdStr = String(f.id || '').toLowerCase();
      const detectedByExt = detectFileCategory({ name: f.name, type: (f as any).type, extension: fileExtStr });
      const isMediaExt =
        /\.(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(f.name || '') ||
        /^(jpe?g|png|gif|webp|bmp|svg|heic|mp4|mkv|avi|mov|webm|mp3|wav|ogg|m4a|aac|flac)$/i.test(fileExtStr) ||
        rawNameLower.includes('whatsapp image') ||
        rawNameLower.includes('whatsapp video') ||
        rawNameLower.includes('whatsapp audio') ||
        rawNameLower.startsWith('img-') ||
        rawNameLower.startsWith('vid-') ||
        rawNameLower.startsWith('aud-');

      let realCategory = rawOrig;
      if (
        rawOrig === 'audio' ||
        fIdStr.startsWith('aud-') ||
        fIdStr.startsWith('aud_') ||
        (f as any).isAudio ||
        Boolean((f as any).audioUrl) ||
        rawNameLower.includes('whatsapp audio') ||
        ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(fileExtStr)
      ) {
        realCategory = 'audio';
      } else if (
        rawOrig === 'videos' ||
        fIdStr.startsWith('vid-') ||
        fIdStr.startsWith('video_') ||
        (f as any).isVideo ||
        Boolean((f as any).videoUrl) ||
        rawNameLower.includes('whatsapp video') ||
        ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(fileExtStr)
      ) {
        realCategory = 'videos';
      } else if (
        rawOrig === 'images' ||
        fIdStr.startsWith('img-') ||
        fIdStr.startsWith('image_') ||
        (f as any).isImage ||
        Boolean((f as any).imageUrl) ||
        rawNameLower.includes('whatsapp image') ||
        ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(fileExtStr)
      ) {
        realCategory = 'images';
      } else if (isMediaExt && detectedByExt) {
        realCategory = detectedByExt;
      } else if (!realCategory || realCategory === 'secure' || realCategory === 'trash' || (detectedByExt !== 'documents' && realCategory === 'documents')) {
        realCategory = detectedByExt || 'documents';
      }

      const isAud = realCategory === 'audio';
      const isVid = realCategory === 'videos';
      const isImg = realCategory === 'images';
      const isDoc = realCategory === 'documents';
      const validCover = (f as any).coverUrl || (f as any).thumbnailUrl || (f as any).metadata?.coverUrl || undefined;

      const rawDocThumb = String((f as any).thumbnailUrl || (f as any).metadata?.thumbnailUrl || ((f as any).previewUrl && !f.previewUrl?.endsWith('.pdf') && !f.previewUrl?.endsWith('.docx') ? f.previewUrl : '') || '').trim();
      const isValidDocThumb = rawDocThumb && !rawDocThumb.startsWith('blob:') && !rawDocThumb.includes('localhost') && (rawDocThumb.startsWith('data:image') || (rawDocThumb.includes('/api/cloud/thumbnail') && rawDocThumb.includes('st=')) || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawDocThumb));
      const docThumb = isDoc ? (isValidDocThumb ? rawDocThumb : undefined) : undefined;

      return {
        ...f,
        category: realCategory,
        sourceCategory: realCategory,
        originalCategory: realCategory,
        extension: fileExtStr || (f as any).extension,
        isTrash: true,
        isFavorite: false,
        isSecure: false,
        isAudio: isAud,
        isVideo: isVid,
        isImage: isImg,
        audioUrl: isAud ? ((f as any).audioUrl || f.url) : undefined,
        videoUrl: isVid ? ((f as any).videoUrl || f.url) : undefined,
        coverUrl: isAud ? (validCover || (f as any).coverUrl) : (f as any).coverUrl,
        thumbnailUrl: isAud ? (validCover || (f as any).thumbnailUrl) : isDoc ? (docThumb || (f as any).thumbnailUrl) : (f as any).thumbnailUrl,
        previewUrl: isAud ? (validCover || f.previewUrl) : isDoc ? (docThumb || f.previewUrl) : f.previewUrl,
        date: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
        metadata: {
          ...((f as any).metadata || {}),
          originalCategory: realCategory,
          sourceCategory: realCategory,
          coverUrl: isAud ? validCover : ((f as any).metadata?.coverUrl),
          thumbnailUrl: isAud ? validCover : isDoc ? docThumb : ((f as any).metadata?.thumbnailUrl),
          artist: (f as any).artist || (f as any).metadata?.artist,
          title: (f as any).title || (f as any).metadata?.title || f.name,
          durationSec: (f as any).durationSec || (f as any).metadata?.durationSec || 0
        }
      };
    });
    const newTrash = [...trashedItems, ...currentState.trash.filter(t => !allIdSet.has(t.id))];

    currentState = {
      ...currentState,
      secure: newSecure,
      trash: newTrash,
    };
    persistToIndexedDB().catch(() => { });
    notify();
    invalidateCloudQueries.secure().catch(() => { });
    invalidateCloudQueries.trash().catch(() => { });
    invalidateCloudQueries.overview().catch(() => { });
  },

  removeFolder(folderId: string) {
    notifyFavoriteChange(folderId, false, 'classeur_folder');
    const childFiles = currentState.folderFilesMap[folderId] || [];
    childFiles.forEach(cf => notifyFavoriteChange(cf.id, false, cf.category));
    deletionListeners.forEach(fn => { try { fn(folderId, 'classeur_folder'); } catch { } });
    const updatedFolders = currentState.classeurFolders.filter(f => f.id !== folderId && f.parentId !== folderId);
    const updatedMap = { ...currentState.folderFilesMap };
    delete updatedMap[folderId];
    currentState = {
      ...currentState,
      classeurFolders: updatedFolders,
      folderFilesMap: updatedMap,
      favorites: currentState.favorites.filter(f => f.id !== folderId && !childFiles.some(cf => cf.id === f.id)),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  renameFolder(folderId: string, newName: string) {
    const updatedFolders = currentState.classeurFolders.map(f => f.id === folderId ? { ...f, name: newName } : f);
    currentState = {
      ...currentState,
      classeurFolders: updatedFolders,
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  toggleFavorite(itemId: string, isFav: boolean) {
    notifyFavoriteChange(itemId, isFav);
    const favSet = new Set(currentState.favIdSet);
    if (isFav) favSet.add(itemId);
    else favSet.delete(itemId);

    const updateFav = (list: FileItem[]) => list.map(f => f.id === itemId ? { ...f, isFavorite: isFav } : f);
    const updatedMap = { ...currentState.folderFilesMap };
    for (const k of Object.keys(updatedMap)) {
      updatedMap[k] = updateFav(updatedMap[k]);
    }
    const updatedFolders = (currentState.classeurFolders || []).map(f =>
      f.id === itemId ? { ...f, isFavorite: isFav } : f
    );
    const trashIds = new Set((currentState.trash || []).map(t => t.id));
    const allFiles = [
      ...updateFav(currentState.documents),
      ...updateFav(currentState.images),
      ...updateFav(currentState.videos),
      ...updateFav(currentState.audio),
      ...((currentState.downloads || []) as FileItem[]).map(f => f.id === itemId ? { ...f, isFavorite: isFav } : f),
      ...updatedFolders.map(cf => ({
        id: cf.id,
        name: cf.name,
        category: 'classeur' as const,
        size: 'Dossier 3D',
        date: 'Favori',
        isFolder: true,
        isFavorite: cf.isFavorite,
        metadata: {
          modelId: cf.modelId,
          primaryColor: cf.primaryColor,
          accentColor: cf.accentColor,
          iconName: cf.iconName,
          isFavorite: cf.isFavorite
        }
      } as any as FileItem)),
      ...Object.values(updatedMap).flat()
    ];
    currentState = {
      ...currentState,
      favIdSet: favSet,
      classeurFolders: updatedFolders,
      documents: updateFav(currentState.documents),
      images: updateFav(currentState.images),
      videos: updateFav(currentState.videos),
      audio: updateFav(currentState.audio),
      downloads: (currentState.downloads || []).map(f => f.id === itemId ? { ...f, isFavorite: isFav } : f) as any,
      folderFilesMap: updatedMap,
      favorites: allFiles.filter(f => (favSet.has(f.id) || Boolean(f.isFavorite)) && !trashIds.has(f.id) && !isItemDeleted(f.id)),
    };
    persistToIndexedDB().catch(() => { });
    notify();
  },

  togglePin(itemId: string, isPinned: boolean) {
    const pinSet = new Set(currentState.pinIdSet);
    if (isPinned) pinSet.add(itemId);
    else pinSet.delete(itemId);

    const updatePin = (list: FileItem[]) => list.map(f => f.id === itemId ? { ...f, isPinned } : f);
    const updatedMap = { ...currentState.folderFilesMap };
    for (const k of Object.keys(updatedMap)) {
      updatedMap[k] = updatePin(updatedMap[k]);
    }
    currentState = {
      ...currentState,
      pinIdSet: pinSet,
      documents: updatePin(currentState.documents),
      images: updatePin(currentState.images),
      videos: updatePin(currentState.videos),
      audio: updatePin(currentState.audio),
      folderFilesMap: updatedMap,
    };
    notify();
  },

  dismissRecent(fileId: string) {
    if (!fileId) return;
    dismissedRecentSet.add(fileId);
    currentState = {
      ...currentState,
      recentFiles: (currentState.recentFiles || []).filter(f => f.id !== fileId)
    };
    notify();
    CloudStorageAPI.dismissRecent(fileId).catch(() => { });
  },

  async resetAndSyncForUser(_userId: string): Promise<void> {
    clearSecureUnlockToken();
    dismissedRecentSet.clear();
    sessionDeletedIds.clear();
    permanentlyDeletedTrashIds.clear();
    currentState = createDefaultState();
    notify();
    await this.sync(true);
  },

  async clearCache(): Promise<void> {
    clearSecureUnlockToken();
    dismissedRecentSet.clear();
    sessionDeletedIds.clear();
    permanentlyDeletedTrashIds.clear();
    currentState = createDefaultState();
    try {
      localStorage.removeItem('sc_idb_has_data');
      if (typeof window !== 'undefined' && window.indexedDB) {
        window.indexedDB.deleteDatabase('StudyCloudCacheDB');
      }
    } catch { }
    notify();
  },
};
