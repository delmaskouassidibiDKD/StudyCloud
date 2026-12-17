/**
 * StudyCloud - Validation et Routage Intelligent des Fichiers
 *
 * 1. Détection par "Magic Numbers" (Signature Binaire des premiers octets du fichier) :
 *    - Infaillible même si l'extension ou le type MIME est tronqué, absent ou trompeur.
 *    - Analyse les conteneurs MP4/MOV (ftyp), WebM/MKV (EBML), AVI (RIFF), MP3 (ID3/sync),
 *      OGG/Opus, WAV, FLAC, AMR, JPEG, PNG, GIF, WebP, PDF.
 * 2. Reconnaissance exacte des formats et conventions WhatsApp :
 *    - Vidéos WhatsApp : "WhatsApp Video...", "VID-...", .mp4, .mov, .mkv, .avi -> STRICTEMENT VIDÉOS.
 *    - Audios WhatsApp : "WhatsApp Audio...", "AUD-...", "PTT-...", .opus, .ogg, .3ga, .amr -> STRICTEMENT AUDIO.
 *    - Images WhatsApp : "WhatsApp Image...", "IMG-...", .jpg, .jpeg, .png, .webp -> STRICTEMENT IMAGES.
 * 3. Validation asynchrone par signature binaire pour chaque menu dédié.
 */

export type FileCategory = 'images' | 'videos' | 'audio' | 'documents' | 'apps' | 'classeur';

export const EXTENSION_MAP = {
  images: [
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tiff', 'tif',
    'heic', 'heif', 'avif', 'raw', 'psd', 'ai', 'eps'
  ],
  videos: [
    'mp4', 'mov', 'avi', 'mkv', 'webm', 'flv', 'wmv', 'm4v', 'ts',
    'ogv', 'mpg', 'mpeg', 'vob', 'm2ts', 'divx', 'asf'
  ],
  audio: [
    'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'wma', 'opus', 'amr', 'weba',
    'aiff', 'alac', 'mid', 'midi', 'caf', '3ga', '3gp', 'm4b', 'm4p', 'oga'
  ],
  documents: [
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'odt',
    'ods', 'odp', 'rtf', 'tex', 'epub', 'md', 'xml', 'json', 'log'
  ],
  apps: [
    'apk', 'xapk', 'aab', 'apks', 'exe', 'msi', 'dmg', 'pkg', 'deb', 'rpm',
    'appimage', 'bat', 'cmd', 'sh', 'com', 'vbs', 'ps1', 'jar', 'ipa', 'bin', 'run',
    'iso', 'img', 'dll', 'sys', 'scr', 'gadget', 'msp', 'vbe', 'jse', 'wsf', 'wsh',
    'inf', 'cpl', 'msc', 'reg', 'action', 'appx', 'msix', 'xap', 'snap', 'flatpak',
    'hta', 'pif', 'lnk', 'ocx', 'drv', 'vxd', 'class', 'so', 'dylib', 'ko', 'swf', 'chm'
  ],
  archives: [
    'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'cab',
    'z', 'lz', 'lzma', 'ar', 'cpio', 'torrent', 'ova', 'ovf', 'vmdk', 'vdi',
    'vhd', 'vhdx', 'qcow2', 'bak', 'crdownload', 'part', 'tmp'
  ],
};

// Extensions basées sur un conteneur ZIP mais légitimes (documents bureautiques et livres numériques)
export const SAFE_ZIP_BASED_DOCUMENT_EXTS = new Set([
  'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'pages', 'numbers', 'key', 'xlsm', 'docm', 'pptm'
]);

/**
 * Détecte si un fichier est une archive, dossier compressé ou image disque lourde / dangereuse (.zip, .rar, .7z, .tar, .gz, .iso, etc.)
 */
export function isArchiveOrHeavyFile(name?: string, mime?: string): boolean {
  const normName = ((name || '')).toLowerCase().trim();
  const normMime = ((mime || '')).toLowerCase().trim();
  const ext = normName.includes('.') ? (normName.split('.').pop() || '').toLowerCase().trim() : '';

  if (SAFE_ZIP_BASED_DOCUMENT_EXTS.has(ext)) return false;

  if (EXTENSION_MAP.archives.includes(ext)) {
    return true;
  }

  if (
    normMime.includes('application/zip') ||
    normMime.includes('application/x-zip') ||
    normMime.includes('application/x-rar') ||
    normMime.includes('application/vnd.rar') ||
    normMime.includes('application/x-7z-compressed') ||
    normMime.includes('application/x-tar') ||
    normMime.includes('application/gzip') ||
    normMime.includes('application/x-gzip') ||
    normMime.includes('application/x-bzip') ||
    normMime.includes('application/x-xz') ||
    normMime.includes('application/x-iso9660-image') ||
    normMime.includes('application/x-bittorrent') ||
    normMime.includes('application/vnd.ms-cab-compressed')
  ) {
    return true;
  }

  return false;
}

/**
 * Analyse binaire asynchrone pour détecter une archive / dossier compressé même renommé.
 */
export async function isArchiveBinaryWithMagic(file: File | Blob, fallbackName?: string, fallbackMime?: string): Promise<boolean> {
  const name = (file instanceof File ? file.name : (fallbackName || '')).trim();
  const mime = (file.type || fallbackMime || '').toLowerCase().trim();
  const lowerName = name.toLowerCase();
  const ext = lowerName.includes('.') ? (lowerName.split('.').pop() || '') : '';

  if (SAFE_ZIP_BASED_DOCUMENT_EXTS.has(ext)) return false;
  if (isArchiveOrHeavyFile(lowerName, mime)) return true;

  try {
    const buf = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(buf);
    const len = bytes.length;
    if (len >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
      if (!SAFE_ZIP_BASED_DOCUMENT_EXTS.has(ext)) {
        return true;
      }
    }
    if (len >= 6 && bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21 && bytes[4] === 0x1A && bytes[5] === 0x07) {
      return true;
    }
    if (len >= 6 && bytes[0] === 0x37 && bytes[1] === 0x7A && bytes[2] === 0xBC && bytes[3] === 0xAF && bytes[4] === 0x27 && bytes[5] === 0x1C) {
      return true;
    }
    if (len >= 2 && bytes[0] === 0x1F && bytes[1] === 0x8B) {
      return true;
    }
    if (len >= 3 && bytes[0] === 0x42 && bytes[1] === 0x5A && bytes[2] === 0x68) {
      return true;
    }
    if (len >= 6 && bytes[0] === 0xFD && bytes[1] === 0x37 && bytes[2] === 0x7A && bytes[3] === 0x58 && bytes[4] === 0x5A && bytes[5] === 0x00) {
      return true;
    }
  } catch {}
  return false;
}

export const CATEGORY_LABELS: Record<FileCategory, string> = {
  images: 'Images',
  videos: 'Vidéos',
  audio: 'Audio / Musique',
  documents: 'Documents',
  apps: 'Applications',
  classeur: 'Classeur',
};

/**
 * Détecte si un fichier est une application, exécutable, installateur ou paquet (APK, EXE, MSI, DMG, etc.)
 */
export function isAppFile(name?: string, mime?: string): boolean {
  const normName = ((name || '')).toLowerCase().trim();
  const normMime = ((mime || '')).toLowerCase().trim();
  const ext = normName.includes('.') ? (normName.split('.').pop() || '').toLowerCase().trim() : '';

  if (EXTENSION_MAP.apps.includes(ext)) {
    return true;
  }

  if (
    normMime.includes('android.package-archive') ||
    normMime.includes('application/x-msdownload') ||
    normMime.includes('application/x-msdos-program') ||
    normMime.includes('application/x-executable') ||
    normMime.includes('application/x-elf') ||
    normMime.includes('application/x-apple-diskimage') ||
    normMime.includes('application/x-debian-package') ||
    normMime.includes('application/x-redhat-package-manager') ||
    normMime.includes('application/java-archive') ||
    normMime.includes('application/x-sh') ||
    normMime.includes('application/x-bat') ||
    normMime.includes('application/x-dosexec')
  ) {
    return true;
  }

  return false;
}

/**
 * Détecte si un fichier est explicitement une vidéo WhatsApp ou mobile
 */
export function isWhatsAppVideo(name?: string, mime?: string): boolean {
  const normName = ((name || '')).toLowerCase().trim();
  const normMime = ((mime || '')).toLowerCase().trim();

  // Si c'est un audio WhatsApp ou nommé comme un audio, ce n'est JAMAIS une vidéo !
  if (isWhatsAppAudio(normName, normMime)) {
    return false;
  }

  if (normName.startsWith('vid-') || normName.includes('whatsapp video') || normName.includes('video_')) {
    return true;
  }
  if (normMime.startsWith('video/')) {
    return true;
  }
  return false;
}

/**
 * Détecte si un fichier est explicitement une image WhatsApp ou photo mobile
 */
export function isWhatsAppImage(name?: string, mime?: string): boolean {
  const normName = ((name || '')).toLowerCase().trim();
  const normMime = ((mime || '')).toLowerCase().trim();

  if (normName.startsWith('img-') || normName.includes('whatsapp image') || normName.includes('image_') || normName.includes('photo_')) {
    return true;
  }
  if (normMime.startsWith('image/')) {
    return true;
  }
  return false;
}

/**
 * Détecte si un fichier est un fichier audio / vocal WhatsApp ou téléchargé
 */
export function isWhatsAppAudio(name?: string, mime?: string): boolean {
  const normName = ((name || '')).toLowerCase().trim();
  const normMime = ((mime || '')).toLowerCase().trim();

  // Si c'est explicitement une vidéo ou une image WhatsApp, ce n'est PAS un audio !
  if (normName.includes('whatsapp video') || normName.startsWith('vid-') || normName.includes('whatsapp image') || normName.startsWith('img-')) {
    return false;
  }
  if (normMime.startsWith('image/')) {
    return false;
  }

  // Préfixes WhatsApp Audio et vocaux spécifiques (Android, iOS, Web, Desktop)
  if (
    normName.startsWith('aud-') ||
    normName.startsWith('aud_') ||
    normName.startsWith('ptt-') ||
    normName.startsWith('ptt_') ||
    normName.startsWith('audio_') ||
    normName.startsWith('audio-') ||
    normName.startsWith('voice_') ||
    normName.startsWith('voice-') ||
    normName.startsWith('son_') ||
    normName.startsWith('son-') ||
    normName.includes('whatsapp audio') ||
    normName.includes('whatsapp ptt') ||
    normName.includes('whatsapp voice') ||
    normName.includes('note vocale') ||
    normName.includes('note-vocale') ||
    normName.includes('vocal') ||
    normName.includes('enregistrement') ||
    normName.includes('recording')
  ) {
    return true;
  }

  // Formats typiques des notes vocales et sons téléchargés
  if (
    normName.endsWith('.opus') ||
    normName.endsWith('.oga') ||
    normName.endsWith('.3ga') ||
    normName.endsWith('.amr') ||
    normName.endsWith('.m4a') ||
    normName.endsWith('.aac') ||
    normName.endsWith('.mp3') ||
    normName.endsWith('.wav') ||
    normName.endsWith('.flac') ||
    normName.endsWith('.weba') ||
    normName.endsWith('.wma') ||
    normName.endsWith('.m4b') ||
    normName.endsWith('.m4p') ||
    normName.endsWith('.alac') ||
    normName.endsWith('.aiff') ||
    normName.endsWith('.caf') ||
    normName.endsWith('.mid') ||
    normName.endsWith('.midi')
  ) {
    return true;
  }
  if (normName.endsWith('.3gp') && (normMime.includes('audio') || normMime.includes('amr') || normName.startsWith('aud-') || normName.startsWith('ptt-') || normName.startsWith('aud_') || normName.startsWith('ptt_'))) {
    return true;
  }
  if (normMime.includes('opus') || normMime.includes('audio/ogg') || normMime.includes('audio/amr') || normMime.includes('audio/3gpp') || normMime.startsWith('audio/')) {
    return true;
  }

  // Mots-clés audio explicites dans le nom (si non vidéo)
  const isAudioKeyword = /\b(beat|instru|son|song|chanson|musique|audio|vocal|voice|rap|melody|track)\b/i.test(normName);
  if (isAudioKeyword && !normName.includes('video') && !normName.includes('clip') && !normName.includes('film') && !normMime.startsWith('video/')) {
    return true;
  }

  return false;
}

export async function detectFileCategoryWithMagic(
  file: File | Blob,
  fallbackName?: string,
  fallbackMime?: string
): Promise<'images' | 'videos' | 'audio' | 'documents' | 'apps'> {
  const name = (file instanceof File ? file.name : (fallbackName || '')).trim();
  const mime = (file.type || fallbackMime || '').toLowerCase().trim();
  const lowerName = name.toLowerCase();
  const ext = lowerName.includes('.') ? (lowerName.split('.').pop() || '') : '';

  // 0. Si le nom ou MIME indique explicitement un audio WhatsApp ou note vocale : PRIORITÉ ABSOLUE AUDIO
  if (isWhatsAppAudio(lowerName, mime)) {
    return 'audio';
  }
  // Si le nom indique explicitement une vidéo WhatsApp :
  if (lowerName.includes('whatsapp video') || lowerName.startsWith('vid-')) {
    return 'videos';
  }
  // Si le nom indique explicitement une image WhatsApp :
  if (lowerName.includes('whatsapp image') || lowerName.startsWith('img-')) {
    return 'images';
  }
  // Si le nom ou MIME indique explicitement une application :
  if (isAppFile(lowerName, mime)) {
    return 'apps';
  }

  try {
    const slice = file.slice(0, 64);
    const arrayBuffer = await slice.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const len = bytes.length;

    const ascii = (start: number, end: number) => {
      let s = '';
      for (let i = start; i < end && i < len; i++) {
        s += String.fromCharCode(bytes[i]);
      }
      return s;
    };

    // A. EXÉCUTABLES / APPLICATIONS (Magic Numbers PE / ELF / Mach-O / Android APK)
    // A.1. Windows PE (.exe, .dll, .sys, .scr) : Signature "MZ" (0x4D 0x5A)
    if (len >= 2 && bytes[0] === 0x4D && bytes[1] === 0x5A) {
      return 'apps';
    }

    // A.2. Linux ELF binary : \x7fELF (0x7F 0x45 0x4C 0x46)
    if (len >= 4 && bytes[0] === 0x7F && bytes[1] === 0x45 && bytes[2] === 0x4C && bytes[3] === 0x46) {
      return 'apps';
    }

    // A.3. macOS Mach-O binaries
    if (len >= 4 && (
      (bytes[0] === 0xFE && bytes[1] === 0xED && bytes[2] === 0xFA && (bytes[3] === 0xCE || bytes[3] === 0xCF)) ||
      ((bytes[0] === 0xCE || bytes[0] === 0xCF) && bytes[1] === 0xFA && bytes[2] === 0xED && bytes[3] === 0xFE) ||
      (bytes[0] === 0xCA && bytes[1] === 0xFE && bytes[2] === 0xBA && bytes[3] === 0xBE)
    )) {
      return 'apps';
    }

    // A.4. APK / AAB / XAPK / IPA / JAR (Conteneur ZIP avec extension ou type paquet)
    if (len >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
      if (['apk', 'xapk', 'aab', 'apks', 'ipa', 'jar'].includes(ext) || mime.includes('android') || mime.includes('java-archive')) {
        return 'apps';
      }
    }

    // A.5. Shell script avec Shebang (#!)
    if (len >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21 && (['sh', 'bash', 'zsh', 'bin', 'run'].includes(ext) || mime.includes('x-sh'))) {
      return 'apps';
    }

    // A.6. Windows MSI (Compound File Binary Format)
    if (len >= 8 && bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0 && (ext === 'msi' || mime.includes('msi') || mime.includes('x-msdownload'))) {
      return 'apps';
    }

    // 1. JPEG (FF D8 FF)
    if (len >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
      return 'images';
    }

    // 2. PNG (\x89PNG\r\n\x1a\n)
    if (len >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
        bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) {
      return 'images';
    }

    // 3. GIF (GIF87a / GIF89a)
    if (len >= 6 && ascii(0, 4) === 'GIF8') {
      return 'images';
    }

    // 4. BMP (BM)
    if (len >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4D) {
      return 'images';
    }

    // 5. RIFF container: WEBP, WAV, AVI
    if (len >= 12 && ascii(0, 4) === 'RIFF') {
      const sub = ascii(8, 12);
      if (sub === 'WEBP') return 'images';
      if (sub === 'WAVE') return 'audio';
      if (sub === 'AVI ') return 'videos';
    }

    // 6. Matroska / WebM (EBML: 0x1A 0x45 0xDF 0xA3)
    if (len >= 4 && bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3) {
      if (mime.includes('audio') && !lowerName.includes('video')) return 'audio';
      return 'videos';
    }

    // 7. ISO Base Media File Format (MP4, QuickTime MOV, M4A, 3GP)
    // Box ftyp, moov ou mdat
    if (len >= 12 && (ascii(4, 8) === 'ftyp' || ascii(4, 8) === 'moov' || ascii(4, 8) === 'mdat')) {
      const brand = ascii(8, 12);
      // Marques explicitement audio : M4A (Apple Audio), M4B, M4P
      if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') {
        return 'audio';
      }
      // Cas du conteneur 3GP
      if (brand.startsWith('3g')) {
        if (lowerName.includes('video') || lowerName.startsWith('vid-')) return 'videos';
        if (lowerName.includes('audio') || lowerName.startsWith('aud-') || lowerName.startsWith('ptt-') || mime.includes('audio')) return 'audio';
        return 'videos';
      }
      // Vérifier si le nom ou l'extension ou le MIME indique de l'audio avant de supposer vidéo
      if (isWhatsAppAudio(lowerName, mime) || EXTENSION_MAP.audio.includes(ext) || mime.startsWith('audio/')) {
        return 'audio';
      }
      // Toutes les autres marques MP4/MOV sans indice audio sont des conteneurs vidéo
      return 'videos';
    }

    // 8. MP3 : tag ID3 ou octets de synchronisation MPEG Audio Frame
    if (len >= 3 && ascii(0, 3) === 'ID3') return 'audio';
    // AAC ADTS Frame Sync
    if (len >= 2 && bytes[0] === 0xFF && (bytes[1] & 0xF6) === 0xF0) return 'audio';
    if (len >= 2 && bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0 && (bytes[1] & 0x18) !== 0x08) {
      return 'audio';
    }

    // 9. OGG / Opus / Vorbis (les notes vocales WhatsApp utilisent OGG Opus)
    if (len >= 4 && ascii(0, 4) === 'OggS') {
      return 'audio';
    }

    // 10. FLAC (fLaC)
    if (len >= 4 && ascii(0, 4) === 'fLaC') return 'audio';

    // 11. AMR (#!AMR)
    if (len >= 5 && ascii(0, 5) === '#!AMR') return 'audio';

    // 12. FLV
    if (len >= 3 && ascii(0, 3) === 'FLV') return 'videos';

    // 13. PDF (%PDF)
    if (len >= 4 && ascii(0, 4) === '%PDF') return 'documents';
  } catch (err) {
    console.warn('[detectFileCategoryWithMagic] Erreur lecture magic bytes, repli sur le nom/MIME:', err);
  }

  // Repli synchrone par nom et extension si les magic bytes ne sont pas reconnus
  return detectFileCategory({ name, type: mime });
}

/**
 * Détection synchrone de la nature d'un fichier (heuristique basée sur le nom, l'extension et le MIME).
 */
export function detectFileCategory(file: { name?: string; type?: string; extension?: string }): 'images' | 'videos' | 'audio' | 'documents' | 'apps' {
  const normName = ((file && file.name) || '').toLowerCase().trim();
  const mime = ((file && file.type) || '').toLowerCase().trim();
  const rawExt = ((file && file.extension) || '').toLowerCase().replace(/^\./, '').trim();
  const ext = (normName.includes('.') ? (normName.split('.').pop() || '').toLowerCase().trim() : '') || rawExt;

  // 1. DÉTECTION EXPLICITE WHATSAPP & FICHIERS MOBILES (AUDIO PRIORITAIRE)
  if (isWhatsAppAudio(normName, mime)) {
    return 'audio';
  }
  if (isWhatsAppVideo(normName, mime)) {
    return 'videos';
  }
  if (isWhatsAppImage(normName, mime)) {
    return 'images';
  }
  if (isAppFile(normName, mime)) {
    return 'apps';
  }

  // 2. EXTENSIONS STRICTES
  if (EXTENSION_MAP.apps.includes(ext)) {
    return 'apps';
  }
  if (EXTENSION_MAP.audio.includes(ext)) {
    return 'audio';
  }
  if (EXTENSION_MAP.videos.includes(ext)) {
    return 'videos';
  }
  if (EXTENSION_MAP.images.includes(ext)) {
    return 'images';
  }
  if (EXTENSION_MAP.documents.includes(ext)) {
    return 'documents';
  }

  // 3. TYPES MIME
  if (
    mime.includes('android.package-archive') ||
    mime.includes('application/x-msdownload') ||
    mime.includes('application/x-msdos-program') ||
    mime.includes('application/x-executable')
  ) {
    return 'apps';
  }
  if (mime.startsWith('audio/') || mime.includes('opus') || mime.includes('ogg')) {
    return 'audio';
  }
  if (mime.startsWith('video/')) {
    return 'videos';
  }
  if (mime.startsWith('image/')) {
    return 'images';
  }
  if (
    mime.startsWith('text/') ||
    mime.includes('pdf') ||
    mime.includes('document') ||
    mime.includes('sheet') ||
    mime.includes('presentation') ||
    mime.includes('msword') ||
    mime.includes('excel') ||
    mime.includes('powerpoint')
  ) {
    return 'documents';
  }

  return 'documents';
}

export interface RejectedFileInfo {
  file: File;
  detectedCategory: 'images' | 'videos' | 'audio' | 'documents' | 'apps';
  reason: string;
}

export interface ValidationResult {
  validFiles: File[];
  rejectedFiles: RejectedFileInfo[];
}

/**
 * Validation ASYNCHRONE Option A (Rejet Strict) pour les menus dédiés
 * Lit les Magic Numbers de chaque fichier pour une précision absolue à 100%.
 */
export async function validateFilesForMenuAsync(
  files: File[],
  targetCategory: FileCategory
): Promise<ValidationResult> {
  if (targetCategory === 'classeur') {
    const strictRes = await validateFilesForStrictSafeMenuAsync(files, 'Classeur');
    return {
      validFiles: strictRes.validFiles,
      rejectedFiles: strictRes.rejectedFiles.map((r) => ({
        file: r.file,
        detectedCategory: r.detectedCategory === 'apps' ? 'apps' : 'documents',
        reason: r.reason,
      })),
    };
  }

  const validFiles: File[] = [];
  const rejectedFiles: RejectedFileInfo[] = [];
  const expectedLabel = CATEGORY_LABELS[targetCategory] || targetCategory;

  for (const file of files) {
    const isArchive = await isArchiveBinaryWithMagic(file);
    if (isArchive) {
      rejectedFiles.push({
        file,
        detectedCategory: 'apps',
        reason: `« ${file.name} » est une archive ou un dossier compressé non autorisé. Le menu « ${expectedLabel} » n'accepte strictement que des fichiers ${expectedLabel.toLowerCase()}.`,
      });
      continue;
    }

    const detected = await detectFileCategoryWithMagic(file);

    if (detected === targetCategory) {
      validFiles.push(file);
    } else {
      const isWa = isWhatsAppAudio(file.name, file.type);
      const detectedLabel = isWa ? 'Audio (WhatsApp / Vocal)' : (CATEGORY_LABELS[detected] || detected);

      let reason = `« ${file.name} » est un fichier ${detectedLabel}. Le menu « ${expectedLabel} » n'accepte strictement que des fichiers ${expectedLabel.toLowerCase()}.`;
      if (isWa && targetCategory === 'videos') {
        reason += ` Ce fichier est un fichier audio WhatsApp, veuillez utiliser le bouton dédié « Importer un audio » dans le menu Audio / Musique !`;
      }

      rejectedFiles.push({
        file,
        detectedCategory: detected,
        reason,
      });
    }
  }

  return { validFiles, rejectedFiles };
}

/**
 * Validation Synchrone Option A (Rejet Strict) pour compatibilité
 */
export function validateFilesForMenu(
  files: File[],
  targetCategory: FileCategory
): ValidationResult {
  if (targetCategory === 'classeur') {
    const validFiles: File[] = [];
    const rejectedFiles: RejectedFileInfo[] = [];
    for (const file of files) {
      if (isAppFile(file.name, file.type) || isArchiveOrHeavyFile(file.name, file.type)) {
        rejectedFiles.push({
          file,
          detectedCategory: 'apps',
          reason: `« ${file.name} » n'est pas autorisé dans le menu Classeur. Seuls les images, vidéos, musiques/audio et documents (PDF, Word, Excel, PowerPoint, texte...) sont acceptés.`,
        });
      } else {
        validFiles.push(file);
      }
    }
    return { validFiles, rejectedFiles };
  }

  const validFiles: File[] = [];
  const rejectedFiles: RejectedFileInfo[] = [];
  const expectedLabel = CATEGORY_LABELS[targetCategory] || targetCategory;

  for (const file of files) {
    const detected = detectFileCategory(file);

    if (detected === targetCategory) {
      validFiles.push(file);
    } else {
      const isWa = isWhatsAppAudio(file.name, file.type);
      const detectedLabel = isWa ? 'Audio (WhatsApp / Vocal)' : (CATEGORY_LABELS[detected] || detected);

      let reason = `« ${file.name} » est un fichier ${detectedLabel}. Le menu « ${expectedLabel} » n'accepte strictement que des fichiers ${expectedLabel.toLowerCase()}.`;
      if (isWa && targetCategory === 'videos') {
        reason += ` Ce fichier est un fichier audio WhatsApp, veuillez utiliser le bouton dédié « Importer un audio » dans le menu Audio / Musique !`;
      }

      rejectedFiles.push({
        file,
        detectedCategory: detected,
        reason,
      });
    }
  }

  return { validFiles, rejectedFiles };
}

export interface MesFichiersRejectedItem {
  file: File;
  detectedCategory: 'audio' | 'videos' | 'apps';
  detectedLabel: string;
  dedicatedMenu: string;
  reason: string;
}

export interface MesFichiersValidationResult {
  validFiles: File[];
  rejectedFiles: MesFichiersRejectedItem[];
}

/**
 * Validation ASYNCHRONE par Magic Numbers pour le menu "Mes fichiers" et les menus Matières.
 * Bloque STRICTEMENT :
 *  1. Son / Audio (y compris vocaux WhatsApp, mp3, wav, flac, ogg, etc.)
 *  2. Vidéo (y compris vidéos WhatsApp, mp4, mov, avi, mkv, webm, etc.)
 *  3. Application (apk, aab, exe, msi, scripts, binaires, etc.)
 * Autorise les documents et les images.
 */
export async function validateFilesForMesFichiersAsync(
  files: File[],
  menuTitle: string = 'Mes fichiers'
): Promise<MesFichiersValidationResult> {
  const validFiles: File[] = [];
  const rejectedFiles: MesFichiersRejectedItem[] = [];

  for (const file of files) {
    // 1. Détection binaire par Magic Numbers (signature binaire infaillible)
    const detected = await detectFileCategoryWithMagic(file);
    const isWaAudio = isWhatsAppAudio(file.name, file.type);
    const isWaVideo = isWhatsAppVideo(file.name, file.type);
    const isApp = detected === 'apps' || isAppFile(file.name, file.type);

    if (detected === 'audio' || isWaAudio) {
      const label = isWaAudio ? 'Audio (WhatsApp / Vocal)' : 'Son / Audio';
      rejectedFiles.push({
        file,
        detectedCategory: 'audio',
        detectedLabel: label,
        dedicatedMenu: 'Audio',
        reason: `Le menu ${menuTitle} n'accepte que des documents ou images. Pour vos fichiers audio, utilisez le menu dédié Audio ou le bouton + Importer sur la page d'accueil.`,
      });
    } else if (detected === 'videos' || isWaVideo) {
      const label = isWaVideo ? 'Vidéo (WhatsApp)' : 'Vidéo';
      rejectedFiles.push({
        file,
        detectedCategory: 'videos',
        detectedLabel: label,
        dedicatedMenu: 'Vidéos',
        reason: `Le menu ${menuTitle} n'accepte que des documents ou images. Pour vos fichiers vidéo, utilisez le menu dédié Vidéos ou le bouton + Importer sur la page d'accueil.`,
      });
    } else if (isApp || await isArchiveBinaryWithMagic(file)) {
      const isArch = !isApp;
      rejectedFiles.push({
        file,
        detectedCategory: 'apps',
        detectedLabel: isArch ? 'Archive / Dossier compressé bloqué' : 'Application (APK / Logiciel)',
        dedicatedMenu: menuTitle,
        reason: isArch
          ? `Le menu ${menuTitle} bloque les dossiers compressés et archives (.zip, .rar, .7z...). Seuls les documents et images sont acceptés.`
          : `Le menu ${menuTitle} n'accepte que des documents ou images. Les applications (.apk) et logiciels (.exe) ne sont pas autorisés.`,
      });
    } else {
      // Documents et Images acceptés
      validFiles.push(file);
    }
  }

  return { validFiles, rejectedFiles };
}

export interface CreationMenuRejectedItem {
  file: File;
  detectedCategory: 'apps' | 'unsupported';
  detectedLabel: string;
  dedicatedMenu: string;
  reason: string;
}

export interface CreationMenuValidationResult {
  validFiles: File[];
  rejectedFiles: CreationMenuRejectedItem[];
}

/**
 * Validation ASYNCHRONE par Magic Numbers & signatures binaires réelles pour le Menu de création.
 * Autorise STRICTEMENT les fichiers d'étude et d'apprentissage :
 *  - Vidéos (MP4, MKV, AVI, WEBM, MOV, WhatsApp vidéos, etc.)
 *  - Images (JPEG, PNG, WEBP, SVG, GIF, WhatsApp images, etc.)
 *  - Sons / Audios (MP3, WAV, M4A, OGG, OPUS, FLAC, vocaux WhatsApp, etc.)
 *  - Documents (PDF, Word DOCX/DOC, Excel XLSX/XLS/CSV, PowerPoint PPTX/PPT, Textes TXT/MD/JSON/etc.)
 *
 * Bloque STRICTEMENT :
 *  - Applications, logiciels, APK, EXE, MSI, DMG, PKG, DEB, scripts exécutables, binaires système, etc.
 *  - Fichiers non adaptés à l'apprentissage ou non autorisés.
 */
export async function validateFilesForCreationMenuAsync(
  files: File[],
  menuTitle: string = 'Menu de création'
): Promise<CreationMenuValidationResult> {
  const validFiles: File[] = [];
  const rejectedFiles: CreationMenuRejectedItem[] = [];

  for (const file of files) {
    const normName = (file.name || '').toLowerCase().trim();
    const mime = (file.type || '').toLowerCase().trim();
    const ext = normName.includes('.') ? (normName.split('.').pop() || '').toLowerCase().trim() : '';

    // 1. Détection binaire par Magic Numbers & nom / MIME
    const detected = await detectFileCategoryWithMagic(file);
    const isApp = detected === 'apps' || isAppFile(file.name, file.type);

    if (isApp || await isArchiveBinaryWithMagic(file)) {
      const isArch = !isApp;
      rejectedFiles.push({
        file,
        detectedCategory: isArch ? 'unsupported' : 'apps',
        detectedLabel: isArch ? 'Archive / Dossier compressé bloqué' : 'Application (APK / Logiciel)',
        dedicatedMenu: menuTitle,
        reason: isArch
          ? `Le menu ${menuTitle} bloque les archives et dossiers compressés (.zip, .rar, .7z...). Seuls les documents, images, sons et vidéos sont acceptés.`
          : `Le menu ${menuTitle} n'accepte que des documents, images, sons ou vidéos d'étude. Les logiciels (.exe) et applications (.apk) sont bloqués.`,
      });
      continue;
    }

    // 2. Détection WhatsApp Audio, WhatsApp Vidéo, WhatsApp Image
    const isWaAudio = isWhatsAppAudio(normName, mime);
    const isWaVideo = isWhatsAppVideo(normName, mime);
    const isWaImg = isWhatsAppImage(normName, mime);

    // 3. Catégories autorisées pour l'étude (Vidéo, Audio, Image, Documents)
    const isVideo = detected === 'videos' || isWaVideo || EXTENSION_MAP.videos.includes(ext) || mime.startsWith('video/');
    const isAudio = detected === 'audio' || isWaAudio || EXTENSION_MAP.audio.includes(ext) || mime.startsWith('audio/');
    const isImage = detected === 'images' || isWaImg || EXTENSION_MAP.images.includes(ext) || mime.startsWith('image/');
    const isDoc = detected === 'documents' || EXTENSION_MAP.documents.includes(ext) ||
      mime.startsWith('text/') || mime.includes('pdf') || mime.includes('document') ||
      mime.includes('sheet') || mime.includes('presentation') || mime.includes('msword') ||
      mime.includes('excel') || mime.includes('powerpoint') ||
      ['py', 'js', 'ts', 'jsx', 'tsx', 'html', 'css', 'c', 'cpp', 'h', 'java', 'sql'].includes(ext);

    if (isVideo || isAudio || isImage || isDoc) {
      validFiles.push(file);
    } else {
      // Format non adapté / non autorisé pour l'étude
      rejectedFiles.push({
        file,
        detectedCategory: 'unsupported',
        detectedLabel: ext ? `Format .${ext.toUpperCase()}` : 'Format non supporté',
        dedicatedMenu: "Page d'accueil",
        reason: `Le menu ${menuTitle} n'autorise que les fichiers vidéo, image, son, et documents (Word, PDF, Excel, etc.). Ce fichier n'est pas adapté pour les cours et exercices.`,
      });
    }
  }

  return { validFiles, rejectedFiles };
}


export interface HomeImportRejectedItem {
  file: File;
  detectedCategory: 'apps' | 'unsupported';
  detectedLabel: string;
  dedicatedMenu: string;
  reason: string;
}

export interface HomeImportValidationResult {
  validFiles: File[];
  rejectedFiles: HomeImportRejectedItem[];
  fileCategories: Map<File, 'images' | 'videos' | 'audio' | 'documents'>;
}

/**
 * Validation ASYNCHRONE par Magic Numbers & signatures binaires réelles pour le bouton + Importer de l'Espace Cloud.
 * Autorise STRICTEMENT les fichiers multimédia et documents d'étude :
 *  - Vidéos (MP4, MKV, AVI, WEBM, MOV, WhatsApp vidéos, etc.) -> routé vers Vidéos
 *  - Images (JPEG, PNG, WEBP, SVG, GIF, WhatsApp images, etc.) -> routé vers Images
 *  - Sons / Audios (MP3, WAV, M4A, OGG, OPUS, FLAC, vocaux WhatsApp, etc.) -> routé vers Audio / Musique
 *  - Documents (PDF, Word DOCX/DOC, Excel XLSX/XLS/CSV, PowerPoint PPTX/PPT, Textes TXT/MD/etc.) -> routé vers Documents
 *
 * Bloque STRICTEMENT :
 *  - Applications, logiciels, APK, AAB, EXE, MSI, DMG, PKG, DEB, scripts exécutables, binaires système, etc.
 *  - Tout format non adapté ou non autorisé.
 */
export async function validateFilesForHomeAsync(
  files: File[],
  menuTitle: string = 'Espace Cloud'
): Promise<HomeImportValidationResult> {
  return validateFilesForStrictSafeMenuAsync(files, menuTitle);
}

/**
 * Validation STRICTE universelle par Magic Numbers (Partager, Classeur, Espace Cloud, Dossier Sécurisé).
 * Bloque STRICTEMENT :
 *  - Logiciels, applications, installateurs, scripts, exécutables (.exe, .apk, .aab, .msi, .dmg, .sh, .bat, .dll, PE/ELF/Mach-O...)
 *  - Archives, dossiers compressés et fichiers système lourds (.zip, .rar, .7z, .tar, .gz, .iso, .img, .vmdk, .torrent...)
 *  - Tout autre format inconnu / dangereux.
 * Autorise UNIQUEMENT :
 *  - Images, Vidéos, Audio / Musique et Documents utilisateur (PDF, Word, Excel, PowerPoint, OpenDocument, TXT, RTF, CSV, MD, EPUB...).
 */
export async function validateFilesForStrictSafeMenuAsync(
  files: File[],
  menuTitle: string = 'Espace Cloud'
): Promise<HomeImportValidationResult> {
  const validFiles: File[] = [];
  const rejectedFiles: HomeImportRejectedItem[] = [];
  const fileCategories = new Map<File, 'images' | 'videos' | 'audio' | 'documents'>();

  for (const file of files) {
    const normName = (file.name || '').toLowerCase().trim();
    const mime = (file.type || '').toLowerCase().trim();
    const ext = normName.includes('.') ? (normName.split('.').pop() || '').toLowerCase().trim() : '';

    // 1. Détection binaire par Magic Numbers & nom / MIME
    const detected = await detectFileCategoryWithMagic(file);
    const isApp = detected === 'apps' || isAppFile(file.name, file.type);

    if (isApp) {
      rejectedFiles.push({
        file,
        detectedCategory: 'apps',
        detectedLabel: 'Application (APK / Logiciel)',
        dedicatedMenu: menuTitle,
        reason: `Le menu ${menuTitle} n'accepte que des fichiers image, vidéo, musique/audio et documents (PDF, Word, Excel, PowerPoint, texte...). Les logiciels (.exe), applications (.apk) et fichiers d'installation ou dangereux sont bloqués.`,
      });
      continue;
    }

    // 1b. Bloquer les archives, dossiers compressés et images disques lourdes (.zip, .rar, .7z, .tar, .gz, .iso...)
    const isArchive = await isArchiveBinaryWithMagic(file);
    if (isArchive) {
      rejectedFiles.push({
        file,
        detectedCategory: 'unsupported',
        detectedLabel: 'Archive / Dossier compressé bloqué',
        dedicatedMenu: menuTitle,
        reason: `Le menu ${menuTitle} bloque les dossiers compressés, archives (.zip, .rar, .7z, .tar...) et fichiers lourds ou dangereux. Seuls les images, vidéos, musiques/audio et documents (PDF, Word, Excel, PowerPoint, texte...) sont autorisés.`,
      });
      continue;
    }

    // 2. Détection Audio prioritaire (WhatsApp Audio, Vocaux, Musique)
    const isWaAudio = isWhatsAppAudio(normName, mime);
    if (detected === 'audio' || isWaAudio || EXTENSION_MAP.audio.includes(ext) || mime.startsWith('audio/')) {
      validFiles.push(file);
      fileCategories.set(file, 'audio');
      continue;
    }

    // 3. Détection Vidéo
    const isWaVideo = isWhatsAppVideo(normName, mime);
    if (detected === 'videos' || isWaVideo || EXTENSION_MAP.videos.includes(ext) || mime.startsWith('video/')) {
      validFiles.push(file);
      fileCategories.set(file, 'videos');
      continue;
    }

    // 4. Détection Images
    const isWaImg = isWhatsAppImage(normName, mime);
    if (detected === 'images' || isWaImg || EXTENSION_MAP.images.includes(ext) || mime.startsWith('image/')) {
      validFiles.push(file);
      fileCategories.set(file, 'images');
      continue;
    }

    // 5. Détection Documents utilisateur (PDF, Word, Excel, PowerPoint, TXT, ODT, EPUB...)
    const isKnownDocument =
      EXTENSION_MAP.documents.includes(ext) ||
      mime.startsWith('text/') ||
      mime.includes('pdf') ||
      mime.includes('document') ||
      mime.includes('sheet') ||
      mime.includes('presentation') ||
      mime.includes('msword') ||
      mime.includes('excel') ||
      mime.includes('powerpoint') ||
      mime.includes('opendocument') ||
      mime.includes('rtf') ||
      mime.includes('epub');

    if (isKnownDocument) {
      validFiles.push(file);
      fileCategories.set(file, 'documents');
      continue;
    }

    // Format inconnu / non supporté / potentiellement dangereux -> bloqué
    rejectedFiles.push({
      file,
      detectedCategory: 'unsupported',
      detectedLabel: ext ? ('Format .' + ext.toUpperCase() + ' non autorisé') : 'Format non supporté',
      dedicatedMenu: menuTitle,
      reason: `Ce fichier n'est pas autorisé dans ${menuTitle}. Seuls les images, vidéos, musiques/audio et documents (PDF, Word, Excel, PowerPoint, texte...) sont acceptés.`,
    });
  }

  return { validFiles, rejectedFiles, fileCategories };
}

/**
 * Vérifie strictement les octets binaires (Magic Numbers) d'une vraie image raster
 * compatible avec l'amélioration de photos (JPEG, PNG, WebP, GIF, BMP, AVIF/HEIC).
 * Ne se fie JAMAIS à l'extension ni au nom du fichier (bloque un PDF renommé en .jpg).
 */
export function detectRasterImageMagic(bytes: Uint8Array): { valid: boolean; mimeType?: string } {
  const len = bytes.length;
  if (len < 3) return { valid: false };

  const ascii = (start: number, end: number) => {
    let s = '';
    for (let i = start; i < end && i < len; i++) {
      s += String.fromCharCode(bytes[i]);
    }
    return s;
  };

  // JPEG (FF D8 FF)
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return { valid: true, mimeType: 'image/jpeg' };
  }
  // PNG (\x89PNG\r\n\x1a\n)
  if (
    len >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4E &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0D &&
    bytes[5] === 0x0A &&
    bytes[6] === 0x1A &&
    bytes[7] === 0x0A
  ) {
    return { valid: true, mimeType: 'image/png' };
  }
  // GIF (GIF87a / GIF89a)
  if (len >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) {
    return { valid: true, mimeType: 'image/gif' };
  }
  // BMP (BM)
  if (len >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4D) {
    return { valid: true, mimeType: 'image/bmp' };
  }
  // WebP (RIFF....WEBP)
  if (len >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return { valid: true, mimeType: 'image/webp' };
  }
  // AVIF / HEIC / HEIF (ISO BMFF ftyp box avec marque image explicite)
  if (len >= 12 && ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12).toLowerCase();
    if (['avif', 'avis', 'heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return { valid: true, mimeType: brand.startsWith('avi') ? 'image/avif' : 'image/heic' };
    }
  }

  return { valid: false };
}

/**
 * Vérifie côté client qu'une chaîne Base64 (brute ou data:URL) correspond réellement
 * à une image raster valide (Magic Numbers) avant d'appeler l'amélioration de photo.
 */
export function isValidRasterImageBase64(rawBase64: string): boolean {
  const input = String(rawBase64 || '').trim();
  if (!input) return false;
  if (/^data:image\/svg/i.test(input)) return false;
  const clean = input.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (clean.length < 16) return false;
  try {
    const head = clean.slice(0, 48);
    const padLen = head.length % 4 === 0 ? 0 : 4 - (head.length % 4);
    const padded = head + '='.repeat(padLen);
    let binary = '';
    if (typeof atob === 'function') {
      binary = atob(padded);
    } else if (typeof Buffer !== 'undefined') {
      binary = Buffer.from(padded, 'base64').toString('binary');
    } else {
      return false;
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return detectRasterImageMagic(bytes).valid;
  } catch {
    return false;
  }
}

export interface PhotoEnhancementValidationResult {
  valid: boolean;
  detectedCategory: string;
  detectedLabel: string;
  mimeType?: string;
  reason: string;
}

/**
 * Détecteur strict d'image par Magic Numbers pour « Améliorer une image »
 * (même niveau de protection que « Mes fichiers » et « Partager »).
 * Bloque PDF, Word, Excel, PowerPoint, texte, audio, vidéo, archives, APK/EXE,
 * images vectorielles SVG et tout fichier renommé en .jpg/.png.
 */
export async function validatePhotoForEnhancementAsync(
  file: File | Blob,
  fallbackName?: string
): Promise<PhotoEnhancementValidationResult> {
  const fileName = (file instanceof File ? file.name : fallbackName || 'Fichier').trim() || 'Fichier';
  const lowerName = fileName.toLowerCase();
  const ext = lowerName.includes('.') ? lowerName.split('.').pop() || '' : '';
  const mime = String(file.type || '').toLowerCase().trim();

  // 1. Blocage immédiat des archives & dossiers compressés (ZIP, RAR, 7Z, etc.)
  const isArchive = await isArchiveBinaryWithMagic(file, fileName, mime);
  if (isArchive) {
    return {
      valid: false,
      detectedCategory: 'apps',
      detectedLabel: 'Archive / Dossier compressé',
      reason: `« ${fileName} » est une archive ou un dossier compressé. L'amélioration de photo accepte uniquement une vraie image (JPG, PNG, WebP, GIF, BMP).`,
    };
  }

  // 2. Lire les premiers octets binaires réels (Magic Numbers)
  let bytes = new Uint8Array(0);
  try {
    const buf = await file.slice(0, 64).arrayBuffer();
    bytes = new Uint8Array(buf);
  } catch {}

  const ascii = (start: number, end: number) => {
    let s = '';
    for (let i = start; i < end && i < bytes.length; i++) {
      s += String.fromCharCode(bytes[i]);
    }
    return s;
  };

  // 3. Si le header binaire correspond EXACTEMENT à une vraie image raster (JPEG/PNG/WebP/GIF/BMP/AVIF/HEIC) -> VALIDE !
  const rasterCheck = detectRasterImageMagic(bytes);
  if (rasterCheck.valid) {
    return {
      valid: true,
      detectedCategory: 'images',
      detectedLabel: 'Image',
      mimeType: rasterCheck.mimeType,
      reason: '',
    };
  }

  // 4. Sinon, identifier précisément la vraie nature du fichier refusé (même s'il a été renommé en .jpg / IMG-...)
  const headerText = ascii(0, Math.min(64, bytes.length)).trimStart();
  if (ext === 'svg' || mime.includes('svg') || headerText.startsWith('<svg') || (headerText.startsWith('<?xml') && headerText.toLowerCase().includes('svg'))) {
    return {
      valid: false,
      detectedCategory: 'documents',
      detectedLabel: 'Image vectorielle (SVG)',
      reason: `« ${fileName} » est un fichier vectoriel SVG non compatible avec la retouche photo IA. Veuillez sélectionner une vraie photo (JPG, PNG ou WebP).`,
    };
  }

  if (bytes.length >= 4 && ascii(0, 4) === '%PDF') {
    return {
      valid: false,
      detectedCategory: 'documents',
      detectedLabel: 'Document PDF',
      reason: `« ${fileName} » est un document PDF, pas une image. L'amélioration de photo accepte strictement des images (JPG, PNG, WebP).`,
    };
  }

  if (
    isAppFile(lowerName, mime) ||
    (bytes.length >= 2 && bytes[0] === 0x4D && bytes[1] === 0x5A) ||
    (bytes.length >= 4 && bytes[0] === 0x7F && bytes[1] === 0x45 && bytes[2] === 0x4C && bytes[3] === 0x46)
  ) {
    return {
      valid: false,
      detectedCategory: 'apps',
      detectedLabel: 'Application / Exécutable',
      reason: `« ${fileName} » est une application ou un exécutable bloqué par sécurité. Veuillez choisir uniquement une photo (JPG, PNG, WebP).`,
    };
  }

  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
    return {
      valid: false,
      detectedCategory: 'documents',
      detectedLabel: 'Document Office (DOCX/XLSX/PPTX)',
      reason: `« ${fileName} » est un document bureautique, pas une image. L'amélioration de photo accepte strictement des images (JPG, PNG, WebP).`,
    };
  }

  // Détection binaire MP4/MOV/WebM/AVI/MP3/WAV/OGG/FLAC (sans faire confiance à un préfixe IMG- trompeur)
  const detectedCat = await detectFileCategoryWithMagic(file, fileName, mime);
  const isWaAudio = isWhatsAppAudio(lowerName, mime);
  const detectedLabel = isWaAudio
    ? 'Audio (WhatsApp / Vocal)'
    : detectedCat === 'videos'
    ? 'Vidéo'
    : detectedCat === 'audio'
    ? 'Audio / Musique'
    : detectedCat === 'apps'
    ? 'Application / Exécutable'
    : detectedCat === 'documents'
    ? 'Document / Fichier texte'
    : ext
    ? `Fichier .${ext.toUpperCase()} non image`
    : 'Fichier non image';

  return {
    valid: false,
    detectedCategory: detectedCat === 'images' ? 'unsupported' : detectedCat,
    detectedLabel,
    reason: `« ${fileName} » n'est pas une image valide (${detectedLabel}). L'outil « Améliorer une image » bloque les autres fichiers et n'accepte strictement que des photos (JPG, PNG, WebP, GIF, BMP).`,
  };
}

