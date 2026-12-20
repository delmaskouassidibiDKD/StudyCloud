/**
 * StudyCloud - UploadQueue (File d'attente d'importation côté client)
 *
 * Architecture type Google Drive :
 * 1. UI Optimiste : Sauvegarde immédiate dans IndexedDB (0ms) -> disponible instantanément.
 * 2. Concurrence maîtrisée : 2 téléversements simultanés max pour éviter la saturation réseau/navigateur.
 * 3. Auto-Retry : En cas de coupure réseau, retente automatiquement (jusqu'à 3 fois) avec délai progressif.
 * 4. État observable : Notifie l'UI (badge/widget flottant Google Drive) de la progression globale.
 */

import { CloudDataStore, FileItem } from './cloudDataStore';
import { CloudStorageAPI } from './cloudStorageService';
import { storeFileBlob, deleteFileBlob } from './localFileStorage';
import { invalidateCloudQueries } from './queryClient';
import { StudyCloudAPI } from './api';
import { getCurrentUserId } from './userSync';
import {
  generatePdfThumbnail,
  generateDocumentThumbnail,
  generateVideoThumbnail,
  extractAudioCover,
  extractAudioMetadataWithTags,
  setCachedMediaThumbnail,
  getCachedMediaThumbnail,
  isRealEmbeddedArtwork,
} from './mediaPreviewService';


export interface UploadTask {
  id: string; // Identifiant unique du fichier (cf-...)
  file: File;
  fileName: string;
  category: FileItem['category'] | 'share';
  folderId?: string;
  folderName?: string;
  uploadSource?: string;
  r2Key?: string;
  shareMeta?: {
    userId: string;
    r2Key: string;
    defaultType: string;
    isImage: boolean;
  };
  status: 'pending' | 'uploading' | 'completed' | 'error';
  progress: number; // 0 - 100
  error?: string;
  retries: number;
  fileItem: FileItem;
  originalSizeBytes?: number;
  originalSizeFormatted?: string;
  addedAt: number;
  completedAt?: number;
}

export interface UploadQueueState {
  tasks: UploadTask[];
  activeCount: number;
  pendingCount: number;
  completedCount: number;
  errorCount: number;
  totalCount: number;
  isProcessing: boolean;
}

const MAX_CONCURRENT_UPLOADS = 2;
const MAX_RETRIES = 1;

class UploadQueueManager {
  private queue: UploadTask[] = [];
  private activeTasks = new Set<string>();
  private abortControllers = new Map<string, AbortController>();
  private cancelledIds = new Set<string>();
  private listeners = new Set<(state: UploadQueueState) => void>();
  private autoClearTimeout: any = null;

  public getTaskById(taskId: string): UploadTask | undefined {
    return this.queue.find(t => t.id === taskId);
  }

  public isFileLocked(fileId: string): boolean {
    const t = this.queue.find(x => x.id === fileId);
    return Boolean(t && (t.status === 'pending' || t.status === 'uploading' || t.status === 'error'));
  }

  public getState(): UploadQueueState {
    const activeCount = this.activeTasks.size;
    const pendingCount = this.queue.filter(t => t.status === 'pending').length;
    const completedCount = this.queue.filter(t => t.status === 'completed').length;
    const errorCount = this.queue.filter(t => t.status === 'error').length;
    return {
      tasks: [...this.queue],
      activeCount,
      pendingCount,
      completedCount,
      errorCount,
      totalCount: this.queue.length,
      isProcessing: activeCount > 0 || pendingCount > 0,
    };
  }

  public subscribe(listener: (state: UploadQueueState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach(fn => {
      try {
        fn(state);
      } catch (err) {
        console.error('[UploadQueue] Listener error:', err);
      }
    });

    // Auto-masquer les fichiers terminés après 30 secondes pour laisser le temps de consulter les liens
    if (!state.isProcessing && state.completedCount > 0) {
      if (this.autoClearTimeout) clearTimeout(this.autoClearTimeout);
      this.autoClearTimeout = setTimeout(() => {
        this.clearCompleted();
      }, 30000);
    }
  }

  /**
   * Enfile une liste de fichiers pour téléversement en arrière-plan
   */
  public enqueue(
    files: File[],
    options: {
      category?: FileItem['category'];
      folderId?: string;
      folderName?: string;
      onOptimisticItem?: (item: FileItem) => void;
    } = {}
  ): FileItem[] {
    const now = Date.now();
    const newItems: FileItem[] = [];

    files.forEach((file, idx) => {
      const ext = file.name.includes('.')
        ? file.name.split('.').pop()?.toLowerCase() || ''
        : '';

      let cat: FileItem['category'] = options.category || 'documents';
      if (!options.category || options.category === 'documents') {
        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif'].includes(ext)) cat = 'images';
        else if (['mp4', 'webm', 'mkv', 'avi', 'mov', 'flv', 'wmv'].includes(ext)) cat = 'videos';
        else if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'wma', 'opus'].includes(ext)) cat = 'audio';
      }

      const k = 1024;
      const sizes = ['o', 'Ko', 'Mo', 'Go'];
      const i = file.size > 0 ? Math.floor(Math.log(file.size) / Math.log(k)) : 0;
      const sizeStr = file.size > 0 ? parseFloat((file.size / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i] : '0 o';
      const fileId = `cf-${options.folderId || cat}-${now}-${idx}-${Math.random().toString(36).substring(2, 6)}`;
      const localBlobUrl = URL.createObjectURL(file);

      // 1. Stocker le binaire immédiatement dans IndexedDB (accès 0ms)
      storeFileBlob(fileId, file).catch(() => { });

      const item: FileItem = {
        id: fileId,
        name: file.name,
        category: cat,
        source: options.folderName || 'StudyCloud',
        size: sizeStr,
        sizeBytes: file.size,
        date: "Aujourd'hui",
        extension: ext.toUpperCase() || 'FICHIER',
        url: localBlobUrl,
        previewUrl: localBlobUrl,
        videoUrl: cat === 'videos' ? localBlobUrl : undefined,
        audioUrl: cat === 'audio' ? localBlobUrl : undefined,
        positionX: idx * 25,
        positionY: 0,
        displayOrder: idx,
        folderId: options.folderId,
        isUploading: true,
        uploadProgress: 10,
      };

      // 2. Ajouter immédiatement à CloudDataStore (UI optimiste)
      CloudDataStore.addOptimisticFile(item, options.folderId);
      if (options.onOptimisticItem) {
        options.onOptimisticItem(item);
      }

      newItems.push(item);

      // 3. Ajouter à la file d'attente
      const task: UploadTask = {
        id: fileId,
        file,
        fileName: file.name,
        category: cat,
        folderId: options.folderId,
        folderName: options.folderName,
        status: 'pending',
        progress: 10,
        retries: 0,
        fileItem: item,
        addedAt: now,
      };

      this.queue.push(task);
    });

    this.notify();
    this.processQueue();
    return newItems;
  }

  /**
   * Enfile des éléments déjà créés avec prévisualisation locale
   */
  public enqueueExisting(
    itemsWithFiles: { file: File | Blob; item: any; originalSizeBytes?: number; originalSizeFormatted?: string }[],
    options: {
      category?: FileItem['category'];
      folderId?: string;
      folderName?: string;
      uploadSource?: string;
    } = {}
  ): void {
    const now = Date.now();
    itemsWithFiles.forEach(({ file, item, originalSizeBytes, originalSizeFormatted }) => {
      const effectiveFolderId = options.folderId || item.folderId || (item as any).folder_id;
      const effectiveFolderName = options.folderName || item.folderName || item.source;
      const isFolderTarget = Boolean(effectiveFolderId && !['documents', 'images', 'videos', 'audio', 'default-folder', 'root'].includes(effectiveFolderId));
      const effectiveCategory = (isFolderTarget || options.category === 'classeur') ? 'classeur' : (options.category || item.category || 'documents');

      item.category = effectiveCategory;
      if (effectiveFolderId) {
        item.folderId = effectiveFolderId;
        item.originalFolderId = effectiveFolderId;
      }
      if (effectiveFolderName) {
        item.folderName = effectiveFolderName;
      }

      // 1. Sauvegarde binaire IndexedDB (accès 0ms)
      storeFileBlob(item.id, file as any).catch(() => { });
      // 2. Ajout optimiste immédiat dans CloudDataStore (uniquement pour les fichiers généraux, JAMAIS pour les imports d'étude)
      if (effectiveCategory !== 'study' && options.uploadSource !== 'left-menu-study' && !item.isStudyImport && !item.isLeftMenuImport) {
        CloudDataStore.addOptimisticFile(item, effectiveFolderId);
      }

      const task: UploadTask = {
        id: item.id,
        file: file as any,
        fileName: item.name || (file as any).name || 'fichier',
        category: effectiveCategory as any,
        folderId: effectiveFolderId,
        folderName: effectiveFolderName,
        uploadSource: options.uploadSource || (item as any).uploadSource || `btn-${effectiveCategory || 'auto'}`,
        status: 'pending',
        progress: 10,
        retries: 0,
        fileItem: item,
        originalSizeBytes: originalSizeBytes || item.sizeBytes,
        originalSizeFormatted: originalSizeFormatted || item.size,
        addedAt: now,
      };
      this.cancelledIds.delete(item.id);
      this.queue.push(task);
    });
    this.notify();
    this.processQueue();
  }

  /**
   * Enfile des fichiers du menu Partager (UploadView) dans le gestionnaire unifié
   * pour offrir progression temps réel, transparence de verrouillage, Annuler, Réessayer et Abandonner.
   */
  public enqueueShareFiles(
    items: Array<{
      id: string;
      file: File;
      userId: string;
      r2Key: string;
      defaultType: string;
      isImage: boolean;
      previewUrl?: string;
    }>
  ): void {
    const now = Date.now();
    items.forEach(({ id, file, userId, r2Key, defaultType, isImage, previewUrl }) => {
      this.cancelledIds.delete(id);
      storeFileBlob(id, file as any).catch(() => {});
      const k = 1024;
      const sizes = ['o', 'Ko', 'Mo', 'Go'];
      const i = file.size > 0 ? Math.floor(Math.log(file.size) / Math.log(k)) : 0;
      const sizeStr = file.size > 0 ? parseFloat((file.size / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i] : '0 o';
      const ext = file.name.includes('.') ? (file.name.split('.').pop()?.toUpperCase() || 'FICHIER') : 'FICHIER';

      const fileItem: FileItem = {
        id,
        name: file.name,
        category: 'documents',
        source: 'Partager',
        size: sizeStr,
        sizeBytes: file.size,
        date: "Aujourd'hui",
        extension: ext,
        url: previewUrl || '',
        previewUrl: previewUrl || '',
        r2Key,
        isImage,
        isUploading: true,
        uploadProgress: 5,
      };

      const task: UploadTask = {
        id,
        file,
        fileName: file.name,
        category: 'share',
        uploadSource: 'share-menu',
        r2Key,
        shareMeta: { userId, r2Key, defaultType, isImage },
        status: 'pending',
        progress: 5,
        retries: 0,
        fileItem,
        originalSizeBytes: file.size,
        originalSizeFormatted: sizeStr,
        addedAt: now,
      };
      this.queue.push(task);
    });
    this.notify();
    this.processQueue();
  }

  /**
   * Traitement séquentiel / contrôlé de la file
   */
  private async processQueue() {
    if (this.activeTasks.size >= MAX_CONCURRENT_UPLOADS) return;

    const nextTask = this.queue.find(t => t.status === 'pending' && !this.cancelledIds.has(t.id));
    if (!nextTask) return;

    this.activeTasks.add(nextTask.id);
    nextTask.status = 'uploading';
    nextTask.progress = Math.max(nextTask.progress || 10, 12);
    this.notify();

    // Lancer la tâche de manière asynchrone
    this.executeTask(nextTask).finally(() => {
      this.activeTasks.delete(nextTask.id);
      this.abortControllers.delete(nextTask.id);
      this.notify();
      // Enchaîner sur la tâche suivante
      this.processQueue();
    });

    // Si on a encore du slot disponible pour une 2ème tâche simultanée
    if (this.activeTasks.size < MAX_CONCURRENT_UPLOADS) {
      this.processQueue();
    }
  }

  /**
   * Exécution d'un téléversement avec support d'annulation réelle (AbortController), aperçus et retry
   */
  private async executeTask(task: UploadTask): Promise<void> {
    const { file, category, folderId, id, fileName } = task;
    const normName = fileName.toLowerCase();

    if (this.cancelledIds.has(id)) return;
    const controller = new AbortController();
    this.abortControllers.set(id, controller);

    try {
      // Étape 0 : Vérification proactive UNIQUEMENT sur un cliché D1 récent (< 60s) lié au bon utilisateur (jamais de défaut 100 Mo en dur)
      try {
        let uid = '';
        try {
          const rawU = localStorage.getItem('sc_auth_user');
          if (rawU) uid = String(JSON.parse(rawU)?.id || '');
        } catch {}
        if (!uid) uid = localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id') || '';
        const cached = uid ? localStorage.getItem(`studycloud_cached_user_storage_${uid}`) : null;
        if (cached) {
          const envelope = JSON.parse(cached);
          const isFresh = Number(envelope?.ts || 0) > 0 && Date.now() - Number(envelope.ts) < 60_000;
          const parsed = envelope?.data;
          if (isFresh && parsed && !parsed.isUnlimited && Number(parsed.totalAllowedMb) > 0) {
            const totalAllowedMb = Number(parsed.totalAllowedMb);
            const totalAllowedBytes = totalAllowedMb * 1024 * 1024;
            const totalUsedBytes = Number(parsed.totalUsedBytes || 0);
            const remainingBytes = Math.max(0, totalAllowedBytes - totalUsedBytes);

            if (file.size > remainingBytes) {
              const formatSizeShort = (b: number) => b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} Ko` : `${(b / (1024 * 1024)).toFixed(2)} Mo`;
              const err: any = new Error(`Espace de stockage insuffisant. Ce fichier (${formatSizeShort(file.size)}) dépasse votre quota disponible (${formatSizeShort(remainingBytes)} restants sur ${parsed.totalAllowedFormatted || `${totalAllowedMb} Mo`}).`);
              err.isStorageLimitExceeded = true;
              err.storageMessage = err.message;
              throw err;
            }
          }
        }
      } catch (checkErr: any) {
        if (checkErr?.isStorageLimitExceeded) throw checkErr;
      }

      if (this.cancelledIds.has(id) || controller.signal.aborted) return;

      // ─── CAS DÉDIÉ : MENU PARTAGER (R2 + Staging D1) ──────────────────────
      if (category === 'share' && task.shareMeta) {
        const { userId, r2Key: shareKey, defaultType, isImage } = task.shareMeta;
        const r2Res = await StudyCloudAPI.uploadFileToR2WithProgress(
          file,
          shareKey,
          file.type || 'application/octet-stream',
          file.size,
          (pct) => {
            if (this.cancelledIds.has(id)) return;
            task.progress = Math.max(8, Math.min(96, pct));
            this.notify();
          },
          controller.signal
        );

        if (r2Res.aborted || this.cancelledIds.has(id)) {
          StudyCloudAPI.purgeAbortedUpload(id, shareKey, 'share').catch(() => {});
          return;
        }
        if (!r2Res.success || !r2Res.url) {
          const err: any = new Error(r2Res.message || r2Res.error || "Échec de l'envoi vers Cloudflare R2");
          err.isStorageLimitExceeded = r2Res.isStorageLimitExceeded || r2Res.status === 413;
          err.isForbiddenFormat = r2Res.isForbiddenFormat;
          err.storageMessage = r2Res.message;
          throw err;
        }

        if (this.cancelledIds.has(id)) {
          StudyCloudAPI.purgeAbortedUpload(id, shareKey, 'share').catch(() => {});
          return;
        }

        const stageRes = await StudyCloudAPI.stageShareFile({
          userId,
          id,
          name: file.name,
          size: file.size,
          type: file.type || defaultType,
          r2Key: shareKey,
          url: r2Res.url,
        });

        if (this.cancelledIds.has(id)) {
          StudyCloudAPI.purgeAbortedUpload(id, shareKey, 'share').catch(() => {});
          return;
        }

        if (stageRes && (stageRes as any).success === false) {
          throw new Error((stageRes as any).error || "Impossible d'enregistrer le fichier en base D1.");
        }

        const finalSignedShareUrl =
          (stageRes && typeof (stageRes as any).url === 'string' && (stageRes as any).url) || r2Res.url;
        const prevTempUrl = task.fileItem?.url;
        if (typeof prevTempUrl === 'string' && prevTempUrl.startsWith('blob:')) {
          try { URL.revokeObjectURL(prevTempUrl); } catch {}
        }
        deleteFileBlob(id).catch(() => {});

        task.status = 'completed';
        task.progress = 100;
        task.completedAt = Date.now();
        task.r2Key = shareKey;
        if (task.fileItem) {
          task.fileItem.url = finalSignedShareUrl;
          task.fileItem.r2Key = shareKey;
          task.fileItem.isUploading = false;
          task.fileItem.uploadProgress = 100;
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('studycloud_share_file_uploaded', {
            detail: { id, url: finalSignedShareUrl, r2Key: shareKey, name: file.name, size: file.size, type: file.type || defaultType, isImage }
          }));
        }
        try { invalidateCloudQueries.stagingShareFiles(); } catch {}
        return;
      }

      // Étape A (parallèle) : la miniature est générée en arrière-plan PENDANT
      // l'upload réseau au lieu de bloquer son démarrage (gros gain perçu sur
      // les PDF/vidéos : l'upload démarre immédiatement). Elle est ensuite
      // sauvegardée pareil après l'upload — aucun résultat n'est perdu,
      // seul l'ordre change.
      let previewDataUrl: string | null = task.fileItem?.thumbnailUrl || task.fileItem?.previewUrl || task.fileItem?.coverUrl || null;
      const isAudio = category === 'audio' || normName.match(/\.(mp3|wav|ogg|m4a|aac|flac|wma|opus|m4b)$/i);

      const previewPromise: Promise<string | null> = (async () => {
        let generated: string | null = previewDataUrl;
        if (isAudio) {
          if (!isRealEmbeddedArtwork(generated, task.fileItem)) {
            const cached = getCachedMediaThumbnail(id);
            if (isRealEmbeddedArtwork(cached, task.fileItem)) {
              generated = cached;
            } else {
              const meta = await extractAudioMetadataWithTags(file).catch(() => ({} as any));
              if (meta.coverUrl && isRealEmbeddedArtwork(meta.coverUrl)) {
                generated = meta.coverUrl;
                if (meta.artist && (!task.fileItem?.artist || task.fileItem.artist === 'Artiste inconnu' || task.fileItem.artist.includes('Enregistrement'))) {
                  if (task.fileItem) task.fileItem.artist = meta.artist;
                }
              } else {
                generated = await extractAudioCover(file, fileName, task.fileItem?.artist).catch(() => null);
              }
            }
          }
        } else {
          if (!generated || !generated.startsWith('data:image')) {
            generated = null;
            if (category === 'videos' || normName.match(/\.(mp4|mov|webm|avi|mkv)$/i)) {
              generated = await generateVideoThumbnail(file, id, fileName).catch(() => null);
            } else if (category === 'documents' || normName.match(/\.(pdf|docx?|xlsx?|pptx?|txt|csv|rtf|odt|ods|odp)$/i)) {
              generated = await generateDocumentThumbnail(file, id, fileName).catch(() => null);
            }
          }
        }
        return generated;
      })();
      const settledPreviewPromise = previewPromise.catch(() => previewDataUrl);

      if (this.cancelledIds.has(id) || controller.signal.aborted) return;

      task.progress = 20;
      this.notify();

      // Étape B : Upload vers Cloudflare R2 + Enregistrement D1
      let uploadUrl = '';
      let r2Key = '';
      let serverFileId: string | undefined = undefined;

      const resolvedFolderId = folderId || task.folderId || (task.fileItem as any)?.folderId || (task.fileItem as any)?.folder_id;
      const isFolderUpload = Boolean(
        category === 'classeur' ||
        (resolvedFolderId && !['documents', 'images', 'videos', 'audio', 'default-folder', 'root'].includes(resolvedFolderId))
      );

      if (isFolderUpload && resolvedFolderId) {
        const uploadRes = await CloudStorageAPI.uploadFileToCategoryR2(
          file,
          'classeur',
          fileName,
          resolvedFolderId,
          task.uploadSource,
          task.originalSizeBytes,
          task.originalSizeFormatted,
          (pct) => {
            if (this.cancelledIds.has(id)) return;
            task.progress = Math.max(10, Math.min(98, pct));
            this.notify();
          },
          id,
          controller.signal
        );
        if (uploadRes?.aborted || this.cancelledIds.has(id)) {
          StudyCloudAPI.purgeAbortedUpload(uploadRes?.id || id, uploadRes?.key, 'classeur').catch(() => {});
          return;
        }
        if (!uploadRes || uploadRes.success === false) {
          const err: any = new Error((uploadRes as any)?.message || (uploadRes as any)?.error || "Échec de l'envoi du classeur");
          err.isStorageLimitExceeded = (uploadRes as any)?.isStorageLimitExceeded || (uploadRes as any)?.error === 'STORAGE_LIMIT_EXCEEDED';
          err.isForbiddenFormat = (uploadRes as any)?.isForbiddenFormat || (uploadRes as any)?.error === 'FORBIDDEN_FILE_TYPE';
          err.storageMessage = (uploadRes as any)?.message;
          throw err;
        }
        uploadUrl = uploadRes.url || '';
        r2Key = uploadRes.key || '';
        serverFileId = uploadRes.id || id;
        task.r2Key = r2Key;

        if (this.cancelledIds.has(id)) {
          StudyCloudAPI.purgeAbortedUpload(serverFileId || id, r2Key, 'classeur').catch(() => {});
          return;
        }

        const fileToSave = {
          ...task.fileItem,
          id: serverFileId || id,
          category: 'classeur',
          folderId: resolvedFolderId,
          originalFolderId: resolvedFolderId,
          folderName: task.folderName || task.fileItem?.source,
          url: uploadUrl,
          r2Key: r2Key,
          previewUrl: previewDataUrl || uploadUrl,
          isUploading: false,
        };
        await CloudStorageAPI.saveClasseurFile(fileToSave as any, resolvedFolderId);
      } else {
        const extLower = (fileName.includes('.') ? fileName.split('.').pop() || '' : '').toLowerCase();
        let detectedMediaCat: 'images' | 'videos' | 'audio' | 'documents' = 'documents';
        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff'].includes(extLower) || (file.type && file.type.startsWith('image/'))) {
          detectedMediaCat = 'images';
        } else if (['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv'].includes(extLower) || (file.type && file.type.startsWith('video/'))) {
          detectedMediaCat = 'videos';
        } else if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'].includes(extLower) || (file.type && file.type.startsWith('audio/'))) {
          detectedMediaCat = 'audio';
        }

        const uploadCat = category === 'secure'
          ? detectedMediaCat
          : (category === 'classeur' || category === 'downloads' || category === 'trash' ? 'documents' : category) as any;
        const res = await CloudStorageAPI.uploadFile(
          file,
          uploadCat,
          fileName,
          folderId,
          previewDataUrl || undefined,
          task.uploadSource,
          task.originalSizeBytes,
          task.originalSizeFormatted,
          id,
          (pct) => {
            if (this.cancelledIds.has(id)) return;
            task.progress = Math.max(10, Math.min(98, pct));
            this.notify();
          },
          Number((task.fileItem as any)?.durationSec || 0) || undefined,
          controller.signal
        );

        if (res?.aborted || this.cancelledIds.has(id)) {
          const maybeKey = (res?.file as any)?.r2Key || (res as any)?.r2Key || '';
          StudyCloudAPI.purgeAbortedUpload(res?.file?.id || id, maybeKey, category).catch(() => {});
          return;
        }

        if (!res || res.success === false) {
          const err: any = new Error(res?.message || res?.error || "Échec de l'envoi");
          err.isStorageLimitExceeded = (res as any)?.isStorageLimitExceeded || res?.error === 'STORAGE_LIMIT_EXCEEDED';
          err.isForbiddenFormat = (res as any)?.isForbiddenFormat || res?.error === 'FORBIDDEN_FILE_TYPE';
          err.storageMessage = (res as any)?.message;
          throw err;
        }

        if (res.file) {
          uploadUrl = res.file.url || '';
          r2Key = (res.file as any).r2Key || (res.file as any).key || (res as any).r2Key || (res as any).key || '';
          serverFileId = res.file.id;
        } else if ((res as any)?.url) {
          uploadUrl = (res as any).url;
          r2Key = (res as any).r2Key || (res as any).key || '';
          serverFileId = (res as any).id;
        }

        if (!r2Key && uploadUrl && !uploadUrl.startsWith('blob:') && !uploadUrl.startsWith('data:')) {
          const match = uploadUrl.match(/\/api\/cloud\/file\/[^/]+\/([^?#]+)/);
          if (match && match[1]) {
            try {
              r2Key = decodeURIComponent(match[1]);
            } catch {
              r2Key = match[1];
            }
          }
        }
        task.r2Key = r2Key;

        if (this.cancelledIds.has(id)) {
          StudyCloudAPI.purgeAbortedUpload(serverFileId || id, r2Key, category).catch(() => {});
          return;
        }

        // Si importé directement dans le dossier sécurisé, persister immédiatement dans secure_files sur D1
        if (category === 'secure') {
          const secureFileItem: FileItem = {
            ...task.fileItem,
            id: serverFileId || id,
            name: fileName,
            category: detectedMediaCat,
            originalCategory: detectedMediaCat,
            url: uploadUrl || task.fileItem?.url || '',
            previewUrl: previewDataUrl || uploadUrl || task.fileItem?.previewUrl || '',
            r2Key: r2Key || task.fileItem?.r2Key || '',
            isSecure: true,
            isFavorite: false,
          };
          await CloudStorageAPI.moveToSecureFolder(secureFileItem, detectedMediaCat).catch(console.error);
        }
      }

      if (this.cancelledIds.has(id)) {
        StudyCloudAPI.purgeAbortedUpload(serverFileId || id, r2Key, category).catch(() => {});
        return;
      }

      // Miniature générée en parallèle pendant l'upload : la récupérer et la
      // sauvegarder maintenant (même résultat qu'avant, upload non bloqué).
      previewDataUrl = await settledPreviewPromise.catch(() => previewDataUrl);
      if (category !== 'images' && previewDataUrl && previewDataUrl.startsWith('data:image')) {
        CloudStorageAPI.saveMediaThumbnail(id, category, previewDataUrl, fileName).catch(() => { });
      }

      // Identification stricte des imports d'étude, création et Mes fichiers (qui ne doivent JAMAIS polluer CloudDataStore / Espace Cloud)
      const isStudyOrCreationImport = task.uploadSource === 'left-menu-study' ||
        category === 'study' ||
        task.uploadSource === 'study' ||
        Boolean((task.fileItem as any)?.isLeftMenuImport) ||
        Boolean((task.fileItem as any)?.isStudyImport) ||
        Boolean((task.fileItem as any)?.isStudySession);

      // NOTE : Ne PAS injecter automatiquement un fichier nouvellement importé dans la session de chat active.
      // L'utilisateur choisit manuellement jusqu'à 2 fichiers maximum dans le panneau gauche, et AssistantChat
      // lance alors immédiatement l'indexation du fichier sélectionné.

      if (this.cancelledIds.has(id)) {
        StudyCloudAPI.purgeAbortedUpload(serverFileId || id, r2Key, category).catch(() => {});
        return;
      }

      // Étape C : Succès - mise à jour définitive du CloudDataStore et nettoyage du tampon local
      task.status = 'completed';
      task.progress = 100;
      task.completedAt = Date.now();
      if (task.fileItem) {
        task.fileItem.id = serverFileId || id;
        if (uploadUrl) task.fileItem.url = uploadUrl;
        if (r2Key) task.fileItem.r2Key = r2Key;
        if (category === 'secure') {
          task.fileItem.isSecure = true;
          task.fileItem.category = (task.fileItem as any).originalCategory || task.fileItem.category;
        }
        task.fileItem.isUploading = false;
        task.fileItem.uploadProgress = 100;
      }

      // Une fois le fichier sécurisé sur Cloudflare R2, purger le tampon IndexedDB après 60s pour ne jamais surcharger l'appareil
      if (uploadUrl && !uploadUrl.startsWith('blob:')) {
        setTimeout(() => {
          deleteFileBlob(id).catch(() => { });
          if (serverFileId && serverFileId !== id) {
            deleteFileBlob(serverFileId).catch(() => { });
          }
        }, 60000);
      }

      const isMesFichiersUpload = !isStudyOrCreationImport && (
        category === 'mes-fichiers' ||
        task.uploadSource === 'mes-fichiers' ||
        Boolean((task.fileItem as any)?.matiere) ||
        (task.folderId && !['documents', 'images', 'videos', 'audio', 'default-folder', 'root'].includes(task.folderId))
      );

      if (!isStudyOrCreationImport && category !== 'study' && !isMesFichiersUpload) {
        const isSec = category === 'secure';
        const effectiveMediaCat = (task.fileItem as any)?.originalCategory || task.fileItem?.category || 'documents';
        CloudDataStore.updateFile(id, {
          id: serverFileId || id,
          url: uploadUrl || task.fileItem.url,
          r2Key: r2Key || task.fileItem.r2Key,
          category: isSec ? effectiveMediaCat : task.fileItem?.category,
          originalCategory: isSec ? effectiveMediaCat : (task.fileItem as any)?.originalCategory,
          isSecure: isSec ? true : task.fileItem?.isSecure,
          previewUrl: (category === 'images' || (isSec && effectiveMediaCat === 'images'))
            ? (uploadUrl || task.fileItem.url)
            : ((category === 'audio' || (isSec && effectiveMediaCat === 'audio'))
              ? (previewDataUrl || task.fileItem?.coverUrl || undefined)
              : (previewDataUrl || uploadUrl || task.fileItem.previewUrl)),
          thumbnailUrl: (category === 'images' || (isSec && effectiveMediaCat === 'images'))
            ? (uploadUrl || task.fileItem.url)
            : (previewDataUrl || task.fileItem?.thumbnailUrl || undefined),
          coverUrl: (category === 'audio' || (isSec && effectiveMediaCat === 'audio')) ? (previewDataUrl || task.fileItem?.coverUrl) : undefined,
          artist: task.fileItem?.artist || ((category === 'audio' || (isSec && effectiveMediaCat === 'audio')) ? 'Artiste inconnu' : undefined),
          videoUrl: (category === 'videos' || (isSec && effectiveMediaCat === 'videos')) ? (uploadUrl || task.fileItem.videoUrl) : undefined,
          audioUrl: (category === 'audio' || (isSec && effectiveMediaCat === 'audio')) ? (uploadUrl || task.fileItem.audioUrl) : undefined,
          isUploading: false,
          uploadProgress: 100,
        }, folderId);
      }

      // Si audio, sauvegarder également la métadonnée complète (artiste, album, pochette réelle, etc.) dans D1
      if (category === 'audio' && !isMesFichiersUpload) {
        const audioToSave = {
          ...task.fileItem,
          id: serverFileId || id,
          url: uploadUrl || task.fileItem?.url,
          audioUrl: uploadUrl || task.fileItem?.audioUrl || uploadUrl,
          r2Key: r2Key || task.fileItem?.r2Key,
          coverUrl: previewDataUrl || task.fileItem?.coverUrl || undefined,
          thumbnailUrl: previewDataUrl || task.fileItem?.thumbnailUrl || undefined,
          previewUrl: previewDataUrl || task.fileItem?.coverUrl || undefined,
          artist: task.fileItem?.artist || 'Artiste inconnu',
          isUploading: false,
        };
        CloudStorageAPI.saveAudio(audioToSave as any).catch(() => { });
      }

      // Synchronisation directe et EXCLUSIVE dans la table files de D1 (pour Mes Fichiers et Matières)
      if (uploadUrl && r2Key && isMesFichiersUpload) {
        const currentUserId = getCurrentUserId() || localStorage.getItem('unifolder_user_id') || 'default-user';
        const extVal = (task.fileItem as any)?.extension || (fileName.includes('.') ? fileName.split('.').pop()?.toUpperCase() : 'FICHIER');
        const resolvedMatiereId = (task.fileItem as any)?.matiereId ||
          (task.folderId && task.folderId !== 'root' && task.folderId !== 'mes-fichiers' ? task.folderId : null) ||
          ((task.fileItem as any)?.matiere && (task.fileItem as any).matiere !== 'Mes fichiers' ? (task.fileItem as any).matiere : null);

        const isImgFile = Boolean(file.type?.startsWith('image/') || /\.(jpe?g|png|webp|gif|svg|avif|bmp)$/i.test(fileName));
        const cleanCandidateThumb = [
          previewDataUrl,
          task.fileItem?.thumbnailUrl,
          (task.fileItem as any)?.coverUrl,
          (task.fileItem as any)?.previewUrl,
        ].find((u) => typeof u === 'string' && u.trim() && !u.startsWith('blob:'));

        const fileMetaPayload = {
          id: serverFileId || id,
          userId: currentUserId,
          matiereId: resolvedMatiereId || undefined,
          name: fileName,
          size: task.fileItem?.sizeBytes || file.size,
          type: file.type || 'application/octet-stream',
          extension: extVal,
          r2Key: r2Key,
          fileUrl: uploadUrl,
          thumbnailUrl: isImgFile ? uploadUrl : (cleanCandidateThumb || undefined),
          isFavorite: !!task.fileItem?.isFavorite,
          isImported: true,
          isStudySession: false,
          lastImported: Date.now()
        };
        try {
          const regRes: any = await StudyCloudAPI.registerFileMetadata(fileMetaPayload);
          if (regRes && regRes.success === false) {
            throw new Error(regRes.message || regRes.error || 'Échec enregistrement D1');
          }
        } catch (firstErr) {
          await new Promise((r) => setTimeout(r, 600));
          const retryRes: any = await StudyCloudAPI.registerFileMetadata(fileMetaPayload);
          if (retryRes && retryRes.success === false) {
            throw firstErr;
          }
        }
      }

      // Synchronisation fiable et attendue dans study_imported_files (D1) avant de confirmer l'import
      // Garantit que mobile et ordinateur voient exactement les mêmes fichiers importés sans fantômes locaux
      if (uploadUrl && isStudyOrCreationImport) {
        const currentUserId = getCurrentUserId() || localStorage.getItem('unifolder_user_id') || 'default-user';
        const extVal = (task.fileItem as any)?.extension || (fileName.includes('.') ? fileName.split('.').pop()?.toUpperCase() : 'FICHIER');
        const convId =
          (task.fileItem as any)?.conversationId ||
          (task.fileItem as any)?.conversation_id ||
          (typeof localStorage !== 'undefined' ? localStorage.getItem('studycloud_active_conv_id') : null) ||
          null;
        const studyPayload = {
          id: serverFileId || id,
          userId: currentUserId,
          conversationId: convId,
          name: fileName,
          size: task.fileItem?.sizeBytes || file.size,
          type: file.type || 'application/octet-stream',
          extension: extVal,
          r2Key: r2Key,
          fileUrl: uploadUrl,
          isFavorite: !!task.fileItem?.isFavorite,
          importedAt: Date.now()
        };
        try {
          const regStudyRes: any = await StudyCloudAPI.registerStudyFile(studyPayload);
          if (regStudyRes && regStudyRes.success === false) {
            throw new Error(regStudyRes.message || regStudyRes.error || 'Échec enregistrement fichier étude D1');
          }
        } catch (firstStudyErr) {
          await new Promise((r) => setTimeout(r, 600));
          const retryStudyRes: any = await StudyCloudAPI.registerStudyFile(studyPayload);
          if (retryStudyRes && retryStudyRes.success === false) {
            throw firstStudyErr;
          }
        }
      }

      // Purger d'éventuelles anciennes clés locales d'étude et mettre à jour uniquement les menus généraux non-étude
      try {
        localStorage.removeItem('unifolder_study_imported_files');
        localStorage.removeItem('unifolder_left_menu_general_imports');
        const updateLocalKey = (k: string) => {
          const raw = localStorage.getItem(k);
          if (!raw) return;
          try {
            const list = JSON.parse(raw);
            if (Array.isArray(list)) {
              if (k === 'unifolder_files_menu_items' && isStudyOrCreationImport) {
                const cleaned = list.filter((f: any) => f && f.id !== id && f.id !== serverFileId && !f.isStudyImport && !f.isLeftMenuImport && f.folderName !== 'Fichiers importés');
                if (cleaned.length !== list.length) {
                  localStorage.setItem(k, JSON.stringify(cleaned));
                }
                return;
              }
              let changed = false;
              const updated = list.map((f: any) => {
                if (f && (f.id === id || (serverFileId && f.id === serverFileId))) {
                  changed = true;
                  return {
                    ...f,
                    id: serverFileId || id,
                    url: uploadUrl,
                    fileUrl: uploadUrl,
                    r2Key: r2Key || f.r2Key,
                    r2_key: r2Key || f.r2_key,
                    previewUrl: previewDataUrl || uploadUrl,
                    thumbnailUrl: previewDataUrl || uploadUrl,
                    isUploading: false,
                    isSyncError: false,
                  };
                }
                return f;
              });
              if (changed) {
                localStorage.setItem(k, JSON.stringify(updated));
              }
            }
          } catch (e) { }
        };
        const keysToUpdate = ['unifolder_files_menu_items'];
        for (let i = 0; i < localStorage.length; i++) {
          const lsKey = localStorage.key(i);
          if (lsKey && lsKey.startsWith('unifolder_matiere_files_')) {
            keysToUpdate.push(lsKey);
          }
        }
        keysToUpdate.forEach(updateLocalKey);
        window.dispatchEvent(new Event('unifolder_files_updated'));
      } catch (err) { }

      // Invalider immédiatement le cache TanStack Query ciblé pour préserver l'isolation
      try {
        if (category === 'audio') invalidateCloudQueries.audio();
        else if (category === 'videos') invalidateCloudQueries.videos();
        else if (category === 'images') invalidateCloudQueries.images();
        else if (category === 'documents') invalidateCloudQueries.documents();
        else if (category === 'classeur' || isFolderUpload) invalidateCloudQueries.classeurFiles(resolvedFolderId || folderId);
        else if (category === 'mes-fichiers') invalidateCloudQueries.filesMenu();

        invalidateCloudQueries.overview();
        if (category !== 'mes-fichiers' && category !== 'documents' && category !== 'classeur' && !isFolderUpload) {
          invalidateCloudQueries.all();
        }
      } catch { }

      // Déclencher un événement global pour tout listener de mise à jour
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('studycloud_file_uploaded', {
          detail: { fileId: id, serverFileId: serverFileId || id, folderId, category, name: fileName, uploadUrl, r2Key }
        }));
      }

      // Libérer l'URL blob temporaire de prévisualisation une fois le fichier persisté sur Cloudflare R2 (zéro fuite RAM)
      try {
        const blobUrl = task.fileItem?.url;
        if (uploadUrl && typeof blobUrl === 'string' && blobUrl.startsWith('blob:')) {
          setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch {} }, 4000);
        }
        const prevBlob = task.fileItem?.previewUrl;
        if (uploadUrl && typeof prevBlob === 'string' && prevBlob.startsWith('blob:') && prevBlob !== blobUrl) {
          setTimeout(() => { try { URL.revokeObjectURL(prevBlob); } catch {} }, 4000);
        }
      } catch { }
    } catch (err: any) {
      if (this.cancelledIds.has(id) || err?.aborted || err?.message === 'UPLOAD_CANCELLED') {
        return;
      }
      console.warn(`[UploadQueue] Échec sur "${fileName}":`, err);

      if (err?.isForbiddenFormat || err?.message?.includes('FORBIDDEN_FILE_TYPE')) {
        await this.cancelTask(id);
        return;
      }

      const isQuotaExceeded = err?.isStorageLimitExceeded ||
        err?.code === 'STORAGE_LIMIT_EXCEEDED' ||
        err?.message?.includes('STORAGE_LIMIT_EXCEEDED') ||
        err?.message?.includes('insuffisant') ||
        (err?.message?.includes('413') && !err?.message?.includes('> 100 Mo'));

      if (isQuotaExceeded) {
        task.retries = MAX_RETRIES;
        task.status = 'error';
        const errorMsg = err?.storageMessage || err?.message || 'Votre espace de stockage est insuffisant pour enregistrer ce fichier.';
        task.error = errorMsg;

        // Détruire / supprimer le fichier temporaire du store pour ne rien laisser consommer d'espace
        try {
          CloudDataStore.removeFile(id);
          deleteFileBlob(id).catch(() => {});
        } catch (e) { }

        this.notify();

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('studycloud_storage_limit_exceeded', {
            detail: { fileId: id, fileName, message: errorMsg }
          }));
        }
        return;
      }

      if (task.retries < MAX_RETRIES) {
        task.retries++;
        task.status = 'pending'; // Re-placer dans la file pour 1 tentative auto rapide
        task.progress = 10;
        task.error = `Nouvelle tentative (${task.retries}/${MAX_RETRIES})...`;
        this.notify();
        await new Promise(res => setTimeout(res, 1200));
        if (this.cancelledIds.has(id)) return;
      } else {
        task.status = 'error';
        const errorMsg = err?.message?.includes('413')
          ? 'Fichier trop volumineux (> 100 Mo)'
          : err?.message?.includes('timeout')
            ? "Délai d'envoi dépassé (connexion trop lente)"
            : (err?.message || 'Erreur réseau ou connexion interrompue');
        task.error = errorMsg;
        if (task.fileItem) {
          task.fileItem.isUploading = false;
          (task.fileItem as any).isSyncError = true;
          (task.fileItem as any).uploadError = errorMsg;
        }
        CloudDataStore.updateFile(id, {
          isUploading: false,
          isSyncError: true,
          uploadError: errorMsg
        } as any, folderId);
        this.notify();

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('studycloud_upload_error', {
            detail: { fileId: id, fileName, error: errorMsg, category, folderId }
          }));
        }
      }
    }
  }

  /**
   * Annule un téléversement en cours OU abandonne un téléversement échoué :
   * 1. Stoppe immédiatement la requête XHR en cours (AbortController)
   * 2. Supprime le fichier de l'UI (CloudDataStore, localStorage, IndexedDB et événement global)
   * 3. Nettoie proprement Cloudflare D1 + R2 + quota pour qu'aucune trace ne reste cachée
   */
  public async cancelTask(taskId: string): Promise<void> {
    const task = this.queue.find(t => t.id === taskId);
    const wasActive = this.activeTasks.has(taskId);

    this.cancelledIds.add(taskId);
    const ctrl = this.abortControllers.get(taskId);
    if (ctrl) {
      try { ctrl.abort(); } catch {}
      this.abortControllers.delete(taskId);
    }

    this.activeTasks.delete(taskId);
    this.queue = this.queue.filter(t => t.id !== taskId);

    // Libérer les éventuelles URLs blob en mémoire
    try {
      const u = task?.fileItem?.url;
      if (u && u.startsWith('blob:')) URL.revokeObjectURL(u);
    } catch {}

    // Nettoyage local complet : CloudDataStore + IndexedDB + localStorage
    try { CloudDataStore.removeFile(taskId); } catch {}
    try { deleteFileBlob(taskId).catch(() => {}); } catch {}
    try {
      const localKeys = [
        'unifolder_study_imported_files',
        'unifolder_left_menu_general_imports',
        'unifolder_files_menu_items',
      ];
      for (let i = 0; i < localStorage.length; i++) {
        const lsKey = localStorage.key(i);
        if (lsKey && lsKey.startsWith('unifolder_matiere_files_')) {
          localKeys.push(lsKey);
        }
      }
      for (const k of localKeys) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        try {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            const filtered = arr.filter((f: any) => f && f.id !== taskId);
            if (filtered.length !== arr.length) {
              localStorage.setItem(k, JSON.stringify(filtered));
            }
          }
        } catch {}
      }
    } catch {}

    // Notifier immédiatement toutes les vues pour faire disparaître la carte du fichier
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_upload_cancelled', {
        detail: { fileId: taskId, category: task?.category, folderId: task?.folderId }
      }));
      window.dispatchEvent(new Event('unifolder_files_updated'));
    }

    this.notify();
    this.processQueue();

    // Nettoyage serveur D1 + R2 + quota (garantit zéro fichier caché en base)
    const r2Key = task?.r2Key || task?.shareMeta?.r2Key || task?.fileItem?.r2Key || '';
    const cat = task?.category || '';
    StudyCloudAPI.purgeAbortedUpload(taskId, r2Key, cat).catch(() => {});
    if (wasActive) {
      // Seconde passe de sécurité 1,5s plus tard au cas où le Worker venait tout juste d'écrire avant coupure XHR
      setTimeout(() => {
        StudyCloudAPI.purgeAbortedUpload(taskId, r2Key, cat).catch(() => {});
      }, 1500);
    }

    try {
      if (cat === 'share') invalidateCloudQueries.stagingShareFiles();
      else if (cat === 'classeur') invalidateCloudQueries.classeurFiles(task?.folderId);
      else if (cat === 'mes-fichiers') invalidateCloudQueries.filesMenu();
      else if (cat === 'audio') invalidateCloudQueries.audio();
      else if (cat === 'videos') invalidateCloudQueries.videos();
      else if (cat === 'images') invalidateCloudQueries.images();
      else if (cat === 'documents') invalidateCloudQueries.documents();
      invalidateCloudQueries.overview();
    } catch {}
  }

  public async cancelAllFailed(): Promise<void> {
    const failedIds = this.queue.filter(t => t.status === 'error').map(t => t.id);
    for (const fid of failedIds) {
      await this.cancelTask(fid);
    }
  }

  public retryTask(taskId: string) {
    const task = this.queue.find(t => t.id === taskId);
    if (task && task.status === 'error') {
      this.cancelledIds.delete(taskId);
      task.status = 'pending';
      task.retries = 0;
      task.error = undefined;
      task.progress = 15;
      if (task.fileItem) {
        task.fileItem.isUploading = true;
        (task.fileItem as any).isSyncError = false;
        (task.fileItem as any).uploadError = undefined;
      }
      CloudDataStore.updateFile(task.id, {
        isUploading: true,
        isSyncError: false,
        uploadError: undefined
      } as any, task.folderId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('studycloud_upload_retrying', {
          detail: { fileId: task.id, category: task.category, folderId: task.folderId }
        }));
      }
      this.notify();
      this.processQueue();
    }
  }

  public retryAllFailed() {
    this.queue.forEach(task => {
      if (task.status === 'error') {
        this.cancelledIds.delete(task.id);
        task.status = 'pending';
        task.retries = 0;
        task.error = undefined;
        task.progress = 15;
        if (task.fileItem) {
          task.fileItem.isUploading = true;
          (task.fileItem as any).isSyncError = false;
          (task.fileItem as any).uploadError = undefined;
        }
        CloudDataStore.updateFile(task.id, {
          isUploading: true,
          isSyncError: false,
          uploadError: undefined
        } as any, task.folderId);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('studycloud_upload_retrying', {
            detail: { fileId: task.id, category: task.category, folderId: task.folderId }
          }));
        }
      }
    });
    this.notify();
    this.processQueue();
  }

  public clearCompleted() {
    this.queue = this.queue.filter(t => t.status !== 'completed');
    this.notify();
  }

  public removeTask(taskId: string) {
    this.cancelTask(taskId);
  }
}

export const UploadQueue = new UploadQueueManager();
