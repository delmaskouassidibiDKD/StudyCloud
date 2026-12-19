/**
 * Service de gestion des fichiers téléchargés pour StudyCloud
 * Enregistre et synchronise tous les types de fichiers téléchargés dans l'application
 */

export interface DownloadedItem {
  id: string;
  name: string;
  category: 'documents' | 'images' | 'videos' | 'audio' | 'downloads' | 'apps';
  size: string;
  sizeBytes?: number;
  date: string;
  timestamp: number;
  url?: string;
  extension: string;
  type?: string;
  previewUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  isImage?: boolean;
  documentCategory?: 'COURS' | 'TD' | 'DEVOIRS' | "PAS D'INF...";
  isFavorite?: boolean;
  isPinned?: boolean;
}

const STORAGE_KEY = 'studycloud_downloaded_files';

// Stockage RAM léger synchronisé avec Cloudflare D1 (zéro duplication lourde dans localStorage)
let memoryDownloadedItems: DownloadedItem[] = [];

// Purger tout reliquat historique stocké dans localStorage
if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch { }
}

export function getDownloadedFiles(): DownloadedItem[] {
  return memoryDownloadedItems;
}

export function setMemoryDownloadedFiles(items: DownloadedItem[]): void {
  memoryDownloadedItems = Array.isArray(items) ? items : [];
}

export function clearLegacyDownloadedFiles(): void {
  memoryDownloadedItems = [];
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent('studycloud_download_updated', { detail: null }));
  } catch (e) {}
}

export function recordDownloadedFile(item: {
  name: string;
  size?: string;
  sizeBytes?: number;
  category?: 'documents' | 'images' | 'videos' | 'audio' | 'downloads' | 'apps';
  url?: string;
  extension?: string;
  type?: string;
  previewUrl?: string;
}): DownloadedItem {
  const current = getDownloadedFiles();
  const ext = item.extension || (item.name.includes('.') ? item.name.split('.').pop()?.toUpperCase() || 'FICHIER' : 'FICHIER');
  
  let cat = item.category;
  if (!cat) {
    const lowerExt = ext.toLowerCase();
    if (['pdf', 'doc', 'docx', 'txt', 'rtf', 'ppt', 'pptx', 'xls', 'xlsx'].includes(lowerExt)) {
      cat = 'documents';
    } else if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(lowerExt)) {
      cat = 'images';
    } else if (['mp4', 'mov', 'webm', 'mkv', 'avi'].includes(lowerExt)) {
      cat = 'videos';
    } else if (['mp3', 'm4a', 'wav', 'ogg', 'aac'].includes(lowerExt)) {
      cat = 'audio';
    } else {
      cat = 'downloads';
    }
  }

  const now = new Date();
  const dateStr = `Aujourd'hui, ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  const newItem: DownloadedItem = {
    id: `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: item.name,
    category: cat,
    size: item.size || (item.sizeBytes ? `${(item.sizeBytes / (1024 * 1024)).toFixed(1)} Mo` : '1.5 Mo'),
    sizeBytes: item.sizeBytes || 1500000,
    date: dateStr,
    timestamp: Date.now(),
    url: item.url,
    extension: ext,
    type: item.type,
    previewUrl: item.previewUrl
  };

  memoryDownloadedItems = [newItem, ...current.filter(f => f.id !== newItem.id)].slice(0, 200);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('studycloud_download_updated', { detail: newItem }));
    } catch { }
  }

  return newItem;
}

/**
 * Supprime un fichier téléchargé de la mémoire de session (la source de vérité est D1)
 */
export function removeDownloadedFile(idOrName: string): void {
  memoryDownloadedItems = memoryDownloadedItems.filter(f => f.id !== idOrName && f.name !== idOrName);
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent('studycloud_download_updated', { detail: { id: idOrName, deleted: true } }));
  } catch (e) {
    console.error('[downloadsManager] Erreur suppression:', e);
  }
}

