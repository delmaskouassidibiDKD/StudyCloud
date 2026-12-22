/**
 * StudyCloud Espace Cloud — Système visuel unifié (Lot 3)
 * Source unique de vérité pour :
 * - L'extraction sécurisée des extensions (zéro fallback PDF erroné)
 * - La détection fiable du type réel (image / video / audio / document) même depuis Classeur ou Corbeille
 * - La palette de couleurs cohérente par type de fichier dans tous les 10 menus
 * - Les grilles responsives carrées et compactes (notamment Vidéos & Images sur mobile)
 */

export type UnifiedMediaKind = 'image' | 'video' | 'audio' | 'document';

export interface UnifiedDocumentTheme {
  bg: string;
  border: string;
  shadow: string;
  badge: string;
  typeBadge: string;
  iconColor: string;
  accentHex: string;
}

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'avif', 'bmp', 'heic', 'heif', 'ico', 'tiff']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'avi', 'webm', 'mkv', 'm4v', '3gp', 'flv', 'wmv', 'mpeg', 'mpg']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'wma', 'opus', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga']);
const WORD_EXTS = new Set(['doc', 'docx', 'odt', 'rtf']);
const EXCEL_EXTS = new Set(['xls', 'xlsx', 'csv', 'ods']);
const PPT_EXTS = new Set(['ppt', 'pptx', 'odp', 'key']);
const TEXT_EXTS = new Set(['txt', 'md', 'markdown', 'log']);
const CODE_EXTS = new Set(['js', 'jsx', 'ts', 'tsx', 'py', 'json', 'css', 'scss', 'html', 'sql', 'c', 'cpp', 'h', 'java', 'go', 'rs', 'php', 'yaml', 'yml', 'sh']);
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz']);

/**
 * Extrait proprement l'extension réelle en majuscules depuis `file.extension` ou `file.name`.
 * Ne retombe jamais arbitrairement sur `'PDF'` lorsqu'une autre extension existe.
 */
export function resolveFileExtension(input: string | { extension?: string; name?: string; isNotepad?: boolean; type?: string } | null | undefined): string {
  if (!input) return 'DOC';
  if (typeof input === 'string') {
    const cleaned = input.trim().replace(/^\./, '').toUpperCase();
    return cleaned || 'DOC';
  }
  if (input.isNotepad || (input as any).is_notepad) return 'TXT';
  const rawExt = String(input.extension || '').trim().replace(/^\./, '');
  if (rawExt && rawExt.toUpperCase() !== 'FICHIER' && rawExt.toUpperCase() !== 'FILE') {
    return rawExt.toUpperCase();
  }
  const name = String(input.name || '').trim();
  if (name.includes('.')) {
    const part = name.split('.').pop()?.trim() || '';
    if (part && part.length <= 8) return part.toUpperCase();
  }
  const mime = String(input.type || '').toLowerCase();
  if (mime.includes('pdf')) return 'PDF';
  if (mime.includes('word') || mime.includes('wordprocessingml')) return 'DOCX';
  if (mime.includes('spreadsheet') || mime.includes('excel')) return 'XLSX';
  if (mime.includes('csv')) return 'CSV';
  if (mime.includes('presentation') || mime.includes('powerpoint')) return 'PPTX';
  if (mime.includes('text/plain')) return 'TXT';
  if (mime.startsWith('image/')) return mime.split('/')[1]?.replace('+xml', '').toUpperCase() || 'IMG';
  if (mime.startsWith('video/')) return mime.split('/')[1]?.toUpperCase() || 'MP4';
  if (mime.startsWith('audio/')) return mime.split('/')[1]?.toUpperCase() || 'MP3';
  return 'DOC';
}

/**
 * Détermine le type média visuel réel d'un fichier, même s'il provient du Classeur,
 * de la Corbeille, du Dossier Sécurisé, des Favoris ou des Téléchargements.
 */
export function resolveUnifiedMediaKind(file: any): UnifiedMediaKind {
  if (!file) return 'document';
  const ext = resolveFileExtension(file).toLowerCase();
  const mime = String(file.type || '').toLowerCase();
  const nameLower = String(file.name || '').toLowerCase();
  const origCat = String(file.originalCategory || file.sourceCategory || file.category || '').toLowerCase();

  if (
    file.isAudio ||
    Boolean(file.audioUrl) ||
    mime.startsWith('audio/') ||
    AUDIO_EXTS.has(ext) ||
    origCat === 'audio' ||
    nameLower.includes('whatsapp audio') ||
    nameLower.startsWith('ptt-')
  ) {
    return 'audio';
  }
  if (
    file.isVideo ||
    Boolean(file.videoUrl) ||
    mime.startsWith('video/') ||
    VIDEO_EXTS.has(ext) ||
    origCat === 'videos' ||
    nameLower.includes('whatsapp video')
  ) {
    return 'video';
  }
  if (
    file.isImage ||
    mime.startsWith('image/') ||
    IMAGE_EXTS.has(ext) ||
    origCat === 'images' ||
    nameLower.includes('whatsapp image')
  ) {
    return 'image';
  }
  return 'document';
}

/**
 * Palette de couleurs uniforme pour toutes les cartes documents (Classeur + 9 sous-menus).
 * Accepte soit une extension (`string`), soit un objet `FileItem` complet.
 */
export function getDocumentTheme(extOrFile?: string | { extension?: string; name?: string; isNotepad?: boolean; type?: string } | null): UnifiedDocumentTheme {
  const upper = resolveFileExtension(extOrFile);
  const lower = upper.toLowerCase();

  if (lower === 'pdf') {
    return {
      bg: 'linear-gradient(180deg, #DC2626 0%, #991B1B 100%)',
      border: 'border border-red-500/90 hover:border-red-400',
      shadow: 'shadow-[0_2px_8px_rgba(127,29,29,0.28)]',
      badge: 'bg-white text-red-700 border-white/90',
      typeBadge: 'PDF',
      iconColor: 'text-red-600',
      accentHex: '#DC2626',
    };
  }
  if (WORD_EXTS.has(lower)) {
    return {
      bg: 'linear-gradient(180deg, #2563EB 0%, #1E40AF 100%)',
      border: 'border border-blue-500/90 hover:border-blue-400',
      shadow: 'shadow-[0_2px_8px_rgba(30,64,175,0.28)]',
      badge: 'bg-white text-blue-700 border-white/90',
      typeBadge: lower === 'doc' ? 'DOC' : lower === 'rtf' ? 'RTF' : lower === 'odt' ? 'ODT' : 'DOCX',
      iconColor: 'text-blue-600',
      accentHex: '#2563EB',
    };
  }
  if (EXCEL_EXTS.has(lower)) {
    return {
      bg: 'linear-gradient(180deg, #0D9488 0%, #115E59 100%)',
      border: 'border border-teal-500/90 hover:border-teal-400',
      shadow: 'shadow-[0_2px_8px_rgba(17,94,89,0.28)]',
      badge: 'bg-white text-teal-700 border-white/90',
      typeBadge: lower === 'csv' ? 'CSV' : lower === 'xls' ? 'XLS' : 'XLSX',
      iconColor: 'text-teal-600',
      accentHex: '#0D9488',
    };
  }
  if (PPT_EXTS.has(lower)) {
    return {
      bg: 'linear-gradient(180deg, #EA580C 0%, #9A3412 100%)',
      border: 'border border-orange-500/90 hover:border-orange-400',
      shadow: 'shadow-[0_2px_8px_rgba(154,52,18,0.28)]',
      badge: 'bg-white text-orange-700 border-white/90',
      typeBadge: lower === 'ppt' ? 'PPT' : 'PPTX',
      iconColor: 'text-orange-600',
      accentHex: '#EA580C',
    };
  }
  if (TEXT_EXTS.has(lower)) {
    return {
      bg: 'linear-gradient(180deg, #D97706 0%, #92400E 100%)',
      border: 'border border-amber-500/90 hover:border-amber-400',
      shadow: 'shadow-[0_2px_8px_rgba(146,64,14,0.28)]',
      badge: 'bg-white text-amber-800 border-white/90',
      typeBadge: upper === 'MD' || upper === 'MARKDOWN' ? 'MD' : 'TXT',
      iconColor: 'text-amber-600',
      accentHex: '#D97706',
    };
  }
  if (ARCHIVE_EXTS.has(lower)) {
    return {
      bg: 'linear-gradient(180deg, #6D28D9 0%, #4C1D95 100%)',
      border: 'border border-violet-500/90 hover:border-violet-400',
      shadow: 'shadow-[0_2px_8px_rgba(76,29,149,0.28)]',
      badge: 'bg-white text-violet-800 border-white/90',
      typeBadge: upper,
      iconColor: 'text-violet-600',
      accentHex: '#6D28D9',
    };
  }
  if (CODE_EXTS.has(lower)) {
    return {
      bg: 'linear-gradient(180deg, #334155 0%, #1E293B 100%)',
      border: 'border border-slate-500/90 hover:border-sky-400',
      shadow: 'shadow-[0_2px_8px_rgba(15,23,42,0.32)]',
      badge: 'bg-white text-slate-900 border-white/90',
      typeBadge: upper,
      iconColor: 'text-sky-500',
      accentHex: '#334155',
    };
  }
  return {
    bg: 'linear-gradient(180deg, #27272A 0%, #18181B 100%)',
    border: 'border border-stone-600/90 hover:border-stone-400',
    shadow: 'shadow-[0_2px_8px_rgba(24,24,27,0.3)]',
    badge: 'bg-white text-stone-900 border-white/90',
    typeBadge: upper || 'DOC',
    iconColor: 'text-stone-600',
    accentHex: '#27272A',
  };
}

/**
 * Grilles responsives unifiées & compactes (Lot 3) :
 * - Carré strict (`aspect-square`) sur tous les menus et tous les types de fichiers
 * - Vidéos & Images réduits et bien calibrés sur téléphone (`grid-cols-3 min-[420px]:grid-cols-4 sm:grid-cols-4`)
 * - Mode split tablette (`md:grid-cols-2 lg:grid-cols-3`) pour éviter l'écrasement des cartes
 */
export const CLOUD_GRID = {
  /** Grille standard plein écran (Classeur, Documents, Favoris, Corbeille, Sécurisé, Espace Cloud, Téléchargements, Recherche) */
  full: 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-6 gap-2 sm:gap-2.5 md:gap-3',
  /** Grille média compacte plein écran (Images & Vidéos — plus compacte et pro sur téléphone) */
  mediaFull: 'grid grid-cols-3 min-[420px]:grid-cols-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-6 gap-1.5 sm:gap-2.5 md:gap-3',
  /** Grille standard en vue partagée (lecteur ouvert à droite) */
  split: 'grid grid-cols-3 md:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-2.5',
  /** Grille média compacte en vue partagée */
  mediaSplit: 'grid grid-cols-3 min-[420px]:grid-cols-4 md:grid-cols-2 lg:grid-cols-3 gap-1.5 sm:gap-2.5',
  /** Grille Récents sur l'accueil Espace Cloud (strictement 3 éléments sur 1 ligne sur téléphone, 6 sur 1 ligne sur desktop) */
  recents: 'grid grid-cols-3 sm:grid-cols-3 md:grid-cols-6 gap-2 sm:gap-2.5 md:gap-3',
} as const;

/**
 * Classes visuelles unifiées pour toutes les cartes fichiers (lignes nettes, coins carrés-propres).
 */
export const CLOUD_CARD = {
  /** Coque carrée uniforme 1:1 avec coins propres et structurés */
  squareRadius: 'aspect-square rounded-lg sm:rounded-xl',
  innerRadius: 'rounded-lg sm:rounded-xl',
  progressRadius: 'rounded-t-lg sm:rounded-t-xl',
  /** Bouton menu 3 traits uniforme (corrige sm:p-1.2 invalide) */
  menuBtn: 'p-1 sm:p-1.5 rounded-md bg-black/75 text-white border border-white/25 transition-all flex items-center justify-center shadow-sm backdrop-blur-sm',
  /** Pastille taille compacte */
  sizeBadge: 'text-[7.5px] sm:text-[9px] font-bold bg-black/70 text-white border border-white/15 px-1.5 py-0.5 rounded leading-none tracking-tight shadow-xs',
  /** Surface de page cohérente clair / sombre avec lignes de séparation nettes */
  pageSurface: 'bg-[#F4F6F8] dark:bg-[#090D16]',
  headerBorder: 'border-b border-stone-200/90 dark:border-white/10',
  sectionDivider: 'border-b border-stone-200/80 dark:border-white/10 pb-2 mb-2.5',
} as const;

/**
 * Détecte si une URL pointe uniquement vers une miniature/aperçu image plutôt que vers le fichier original.
 */
export function isThumbnailOnlyUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) return true;
  const withoutQuery = trimmed.split('?')[0].split('#')[0];
  if (
    withoutQuery.includes('/api/cloud/thumbnail/') ||
    withoutQuery.includes('/api/storage/thumbnail/') ||
    withoutQuery.includes('/thumbnails/') ||
    withoutQuery.includes('media_thumbnails') ||
    trimmed.includes('/thumbnail?')
  ) {
    return true;
  }
  return false;
}

function isUsableRemoteOrBlobUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.includes('localhost') || trimmed.includes('127.0.0.1')) return false;
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:')
  );
}

/**
 * Résout l'URL RÉELLE du fichier original pour le téléchargement, le partage, la création de lien ou les lecteurs.
 * Priorise toujours le média original (`audioUrl` / `videoUrl` / `url`) avant `previewUrl`,
 * et refuse de renvoyer une miniature JPEG/PNG pour un document, une vidéo ou un audio.
 */
export function resolveRealFileUrl(file: any): string {
  if (!file) return '';
  const kind = resolveUnifiedMediaKind(file);

  const primaryCandidates: Array<string | undefined> =
    kind === 'audio'
      ? [file.audioUrl, file.url]
      : kind === 'video'
        ? [file.videoUrl, file.url]
        : [file.url, file.videoUrl, file.audioUrl];

  for (const candidate of primaryCandidates) {
    if (!isUsableRemoteOrBlobUrl(candidate)) continue;
    if (kind !== 'image' && isThumbnailOnlyUrl(candidate)) continue;
    return candidate.trim();
  }

  // Repli contrôlé sur previewUrl uniquement s'il ne s'agit pas d'une miniature sur un fichier non-image
  const preview = typeof file.previewUrl === 'string' ? file.previewUrl.trim() : '';
  if (isUsableRemoteOrBlobUrl(preview)) {
    if (kind === 'image') {
      if (!isThumbnailOnlyUrl(preview)) return preview;
      return preview;
    }
    const cleanPreviewPath = preview.toLowerCase().split('?')[0].split('#')[0];
    const looksLikeImageFile = /\.(jpe?g|png|webp|gif|svg|avif|bmp)$/i.test(cleanPreviewPath);
    if (!isThumbnailOnlyUrl(preview) && !looksLikeImageFile) {
      return preview;
    }
  }

  return '';
}

/**
 * Résout une URL téléchargeable fiable pour tout type de fichier (y compris Notes TXT sans URL R2).
 * Si `revokeAfter` est vrai, l'appelant peut libérer le Blob URL après déclenchement du clic.
 */
export async function resolveDownloadableFileUrl(
  file: any,
  fallbackBlobResolver?: (id: string) => Promise<string | null>
): Promise<{ url: string; revokeAfter?: boolean } | null> {
  if (!file) return null;

  const direct = resolveRealFileUrl(file);
  if (direct) {
    return { url: direct, revokeAfter: false };
  }

  // Notes TXT / Bloc-notes stockées en texte brut dans D1
  const textContent =
    typeof file.content === 'string'
      ? file.content
      : typeof file.metadata?.notepadContent === 'string'
        ? file.metadata.notepadContent
        : typeof file.metadata?.notepad_content === 'string'
          ? file.metadata.notepad_content
          : typeof file.notepadContent === 'string'
            ? file.notepadContent
            : null;

  if (textContent !== null && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    return { url: URL.createObjectURL(blob), revokeAfter: true };
  }

  if (fallbackBlobResolver && file.id) {
    try {
      const localUrl = await fallbackBlobResolver(file.id);
      if (localUrl) return { url: localUrl, revokeAfter: false };
    } catch {}
  }

  return null;
}
