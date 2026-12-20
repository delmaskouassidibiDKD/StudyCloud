/**
 * StudyCloud Espace Cloud — Module de sécurité backend (Lot 1)
 * - Jetons média signés HMAC-SHA256 (?st=...) pour streaming/miniatures/fonds d'écran privés
 * - Validation stricte des uploads (anti-XSS SVG/HTML/XML, macros Office, magic bytes ZIP)
 * - Validation d'isolation des clés R2 & identifiants fichiers
 * - En-têtes HTTP durcis (nosniff, CSP sandbox, CORS filtré, Content-Disposition)
 */

export const SERVER_MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 Mo max absolu
export const SERVER_MAX_SVG_INSPECT_BYTES = 2 * 1024 * 1024; // 2 Mo max pour un SVG
export const DEFAULT_MEDIA_TOKEN_TTL_SEC = 7200; // 2 heures

export const SERVER_FORBIDDEN_UPLOAD_EXTS = new Set([
  // Logiciels, exécutables, installateurs, paquets système
  'apk', 'xapk', 'aab', 'apks', 'exe', 'msi', 'dmg', 'pkg', 'deb', 'rpm',
  'appimage', 'bat', 'cmd', 'sh', 'com', 'vbs', 'ps1', 'jar', 'ipa', 'bin', 'run',
  'iso', 'img', 'dll', 'sys', 'scr', 'gadget', 'msp', 'vbe', 'jse', 'wsf', 'wsh',
  'inf', 'cpl', 'msc', 'reg', 'action', 'appx', 'msix', 'xap', 'snap', 'flatpak',
  'hta', 'pif', 'lnk', 'ocx', 'drv', 'vxd', 'class', 'so', 'dylib', 'ko', 'swf', 'chm',
  // Archives compressées & images disque
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'cab',
  'z', 'lz', 'lzma', 'ar', 'cpio', 'torrent', 'ova', 'ovf', 'vmdk', 'vdi',
  'vhd', 'vhdx', 'qcow2',
  // Documents bureautiques avec macros exécutables (bloqués par sécurité)
  'xlsm', 'docm', 'pptm', 'dotm', 'xltm', 'potm', 'ppam', 'xlam',
  // Scripts web / serveur / XML dangereux (anti-XSS stocké et exécution de code)
  'html', 'htm', 'xhtml', 'shtml', 'js', 'mjs', 'cjs', 'php', 'phtml',
  'asp', 'aspx', 'jsp', 'py', 'rb', 'pl', 'cgi', 'svgz', 'xml', 'xsl', 'xslt',
]);

export const SERVER_SAFE_ZIP_DOC_EXTS = new Set([
  'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'pages', 'numbers', 'key',
]);

const ACTIVE_DANGEROUS_EXTS = new Set([
  'html', 'htm', 'xhtml', 'shtml', 'svg', 'svgz', 'xml', 'xsl', 'xslt', 'js', 'mjs', 'cjs',
]);

function utf8ToB64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64UrlToUtf8(b64Url: string): string {
  let b64 = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function bytesToB64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64UrlToBytes(b64Url: string): Uint8Array {
  let b64 = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface MediaTokenPayload {
  /** Owner userId or shareId (prefixed with "share:") */
  u: string;
  /** Bound resource identifier (r2Key, fileId, or wallpaperId) */
  r: string;
  /** Expiration timestamp (unix seconds) */
  e: number;
  /** 1 when token explicitly grants access to Secure Folder (coffre-fort) content */
  s?: 1;
  /** 0 when share explicitly forbids file download (`allow_download = 0`) */
  dl?: 0 | 1;
  /** Short cryptographic fingerprint of share password_hash (invalidates tokens on password change) */
  pv?: string;
}

/**
 * Calcule une empreinte courte (12 hex) du hash de mot de passe d'un partage afin de lier
 * les cookies `sc_share_unlock` et jetons `?st=` à la version courante du mot de passe.
 */
export async function computeSharePasswordFingerprint(passwordHash?: string | null): Promise<string> {
  const raw = String(passwordHash || '').trim();
  if (!raw) return '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`sc-pwd-v1:${raw}`));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 6; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

/**
 * Crée un jeton compact signé HMAC-SHA256 liant un utilisateur et une ressource média précise.
 */
export async function createMediaSignedToken(
  secret: string,
  params: { uid: string; res: string; sec?: boolean; allowDownload?: boolean; pwdVer?: string; ttlSec?: number }
): Promise<string> {
  if (!secret || secret.length < 16 || !params.uid || !params.res) return '';
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(60, Math.min(Number(params.ttlSec || DEFAULT_MEDIA_TOKEN_TTL_SEC), 86400));
  const payload: MediaTokenPayload = {
    u: String(params.uid).trim(),
    r: normalizeMediaResource(params.res),
    e: nowSec + ttl,
  };
  if (params.sec) payload.s = 1;
  if (params.allowDownload === false) payload.dl = 0;
  if (params.pwdVer) payload.pv = String(params.pwdVer).trim();

  const body = utf8ToB64Url(JSON.stringify(payload));
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(`sc-media.${body}`));
  return `${body}.${bytesToB64Url(sigBuf)}`;
}

/**
 * Vérifie la signature cryptographique, l'expiration et la liaison exacte à la ressource d'un jeton `?st=...`.
 */
export async function verifyMediaSignedToken(
  secret: string,
  token: string | null | undefined,
  expectedResources: string[],
  opts: { requireSecure?: boolean; expectedPwdVer?: string; nowSec?: number } = {}
): Promise<MediaTokenPayload | null> {
  try {
    if (!secret || secret.length < 16 || !token) return null;
    const raw = String(token).trim();
    const dotIdx = raw.indexOf('.');
    if (dotIdx <= 0 || dotIdx === raw.length - 1 || raw.indexOf('.', dotIdx + 1) !== -1) return null;

    const body = raw.slice(0, dotIdx);
    const sig = raw.slice(dotIdx + 1);
    const sigBytes = b64UrlToBytes(sig);

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(`sc-media.${body}`));
    if (!valid) return null;

    const payload = JSON.parse(b64UrlToUtf8(body)) as MediaTokenPayload;
    if (!payload || typeof payload.u !== 'string' || typeof payload.r !== 'string' || typeof payload.e !== 'number') {
      return null;
    }

    const nowSec = typeof opts.nowSec === 'number' ? opts.nowSec : Math.floor(Date.now() / 1000);
    if (payload.e <= nowSec) return null;
    if (opts.requireSecure && payload.s !== 1) return null;
    if (opts.expectedPwdVer && String(payload.pv || '') !== String(opts.expectedPwdVer)) return null;

    if (expectedResources.length > 0) {
      const normalizedCandidates = new Set(
        expectedResources.map((c) => normalizeMediaResource(c)).filter(Boolean)
      );
      if (!normalizedCandidates.has(normalizeMediaResource(payload.r))) {
        return null;
      }
    }

    return payload;
  } catch {
    return null;
  }
}

export function normalizeMediaResource(raw: string): string {
  let s = String(raw || '').trim();
  if (!s) return '';
  try {
    while (s.includes('%')) {
      const next = decodeURIComponent(s);
      if (next === s) break;
      s = next;
    }
  } catch {}
  return s.split('?')[0].replace(/^\/+/, '');
}

/**
 * Supprime un éventuel paramètre `?st=` avant d'enregistrer une URL en base D1
 * afin de ne pas figer un jeton temporaire expiré dans les colonnes persistées.
 */
export function stripMediaTokenFromUrl(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s || (!s.includes('?st=') && !s.includes('&st='))) return s;
  try {
    const u = new URL(s);
    u.searchParams.delete('st');
    return u.toString();
  } catch {
    return s.replace(/([?&])st=[^&]+(&?)/g, (_, p1, p2) => (p1 === '?' && p2 ? '?' : p2 ? p1 : ''));
  }
}

/**
 * Ajoute (ou remplace) le jeton signé `?st=` sur une URL média StudyCloud.
 */
export function appendSignedMediaToken(rawUrl: string, token: string): string {
  const s = String(rawUrl || '').trim();
  if (!s || !token) return s;
  if (s.startsWith('data:') || s.startsWith('blob:')) return s;
  const isMediaRoute =
    s.includes('/api/cloud/file/') ||
    s.includes('/api/cloud/stream/') ||
    s.includes('/api/cloud/thumbnail/') ||
    s.includes('/api/cloud/wallpaper/file/') ||
    s.includes('/api/storage/file/');
  if (!isMediaRoute) return s;
  try {
    const u = new URL(s);
    u.searchParams.set('st', token);
    return u.toString();
  } catch {
    const clean = stripMediaTokenFromUrl(s);
    return `${clean}${clean.includes('?') ? '&' : '?'}st=${encodeURIComponent(token)}`;
  }
}

/**
 * Extrait la ressource signée attendue depuis une URL média interne StudyCloud.
 */
export function extractResourceFromMediaUrl(rawUrl: string, fallbackId = ''): string {
  const s = String(rawUrl || '').trim();
  if (!s) return normalizeMediaResource(fallbackId);
  const noQuery = s.split('?')[0];
  if (noQuery.includes('/api/cloud/file/')) {
    const after = noQuery.split('/api/cloud/file/')[1] || '';
    const slashIdx = after.indexOf('/');
    if (slashIdx > 0) return normalizeMediaResource(after.slice(slashIdx + 1));
  }
  if (noQuery.includes('/api/storage/file/')) {
    return normalizeMediaResource(noQuery.split('/api/storage/file/')[1] || '');
  }
  if (noQuery.includes('/api/cloud/stream/')) {
    return normalizeMediaResource(noQuery.split('/api/cloud/stream/')[1] || '');
  }
  if (noQuery.includes('/api/cloud/thumbnail/')) {
    return normalizeMediaResource(noQuery.split('/api/cloud/thumbnail/')[1] || '');
  }
  if (noQuery.includes('/api/cloud/wallpaper/file/')) {
    return normalizeMediaResource(noQuery.split('/api/cloud/wallpaper/file/')[1] || '');
  }
  return normalizeMediaResource(fallbackId);
}

/**
 * Préfixes R2 intentionnellement publics (actifs marketing, avatars, marketplace, publications).
 * `shared-links/` est géré séparément via vérification D1 (statut public/mot de passe/modération).
 */
export function isPublicStorageKey(key: string): boolean {
  const norm = normalizeMediaResource(key);
  if (!norm) return false;
  return (
    norm.startsWith('published/') ||
    norm.startsWith('marketplace/') ||
    norm.startsWith('avatars/') ||
    norm.startsWith('payment-methods/') ||
    norm.startsWith('dkd-store/') ||
    norm.startsWith('dkd-store-logos/') ||
    norm.startsWith('dkd-store-promo-images/') ||
    norm.startsWith('company/')
  );
}

/**
 * Assainit un identifiant de fichier (anti-path traversal sur clés R2 et noms d'objets).
 */
export function sanitizeCloudFileId(raw: string): string {
  const s = String(raw || '').trim();
  if (!s || s.length > 128) return '';
  if (s.includes('..') || s.includes('/') || s.includes('\\') || s.includes('\0')) return '';
  const cleaned = s.replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned;
}

/**
 * Vérifie qu'une clé R2 ciblée par `PUT /api/storage/upload` reste strictement confinée
 * au périmètre autorisé de l'utilisateur authentifié.
 */
export function validateStorageUploadKeyForUser(
  key: string,
  reqUserId: string
): {
  ok: boolean;
  kind?: 'user' | 'avatar' | 'wallpaper' | 'marketplace' | 'published' | 'shared_links';
  shopOwnerId?: string;
  reason?: string;
} {
  if (!key || !reqUserId || reqUserId === 'default-user') {
    return { ok: false, reason: 'Clé ou identifiant utilisateur invalide.' };
  }
  if (key.includes('..') || key.includes('\\') || key.includes('\0') || key.startsWith('/')) {
    return { ok: false, reason: 'Clé de stockage invalide.' };
  }
  if (
    key.startsWith('payment-methods/') ||
    key.startsWith('dkd-store/') ||
    key.startsWith('dkd-store-logos/') ||
    key.startsWith('dkd-store-promo-images/') ||
    key.startsWith('company/')
  ) {
    return { ok: false, reason: "Emplacement de stockage réservé à l'administration." };
  }
  if (key.startsWith(`${reqUserId}/`)) {
    return { ok: true, kind: 'user' };
  }
  if (key.startsWith(`avatars/${reqUserId}/`)) {
    return { ok: true, kind: 'avatar' };
  }
  if (key.startsWith(`wallpapers/${reqUserId}/`)) {
    return { ok: true, kind: 'wallpaper' };
  }
  if (key.startsWith(`published/files/${reqUserId}/`) || key.startsWith(`published/${reqUserId}/`)) {
    return { ok: true, kind: 'published' };
  }
  if (key.startsWith(`shared-links/files/${reqUserId}/`)) {
    return { ok: true, kind: 'shared_links' };
  }
  if (key.startsWith('marketplace/seller/')) {
    const seg = key.split('/')[2] || '';
    if (!seg) return { ok: false, reason: 'Identifiant boutique manquant.' };
    return { ok: true, kind: 'marketplace', shopOwnerId: seg };
  }
  return { ok: false, reason: "Non autorisé : l'emplacement R2 doit appartenir à votre compte." };
}

/**
 * Vérifie strictement qu'un `r2Key` fourni dans une route POST/PUT de métadonnées
 * appartient bien à l'utilisateur authentifié `reqUserId` (anti-vol inter-comptes C2).
 * Accepte une clé vide/nulle uniquement lorsque le fichier est une note texte pure sans binaire R2.
 */
export function assertUserOwnsR2Key(
  rawKey: string | null | undefined,
  reqUserId: string,
  opts: {
    allowEmpty?: boolean;
    allowPublished?: boolean;
    allowSharedLinks?: boolean;
    allowSecure?: boolean;
  } = {}
): { ok: boolean; normalizedKey: string; reason?: string } {
  const uid = String(reqUserId || '').trim();
  if (!uid || uid === 'default-user') {
    return { ok: false, normalizedKey: '', reason: 'Identifiant utilisateur requis.' };
  }
  const raw = String(rawKey ?? '').trim();
  if (!raw) {
    if (opts.allowEmpty !== false) {
      return { ok: true, normalizedKey: '' };
    }
    return { ok: false, normalizedKey: '', reason: 'Clé de stockage R2 requise.' };
  }
  if (raw.includes('..') || raw.includes('\\') || raw.includes('\0') || raw.startsWith('/')) {
    return { ok: false, normalizedKey: '', reason: 'Clé R2 malformée ou interdite.' };
  }
  const norm = normalizeMediaResource(raw);
  if (!norm || norm.includes('..') || norm.includes('\\') || norm.includes('\0')) {
    return { ok: false, normalizedKey: '', reason: 'Clé R2 invalide après normalisation.' };
  }

  // Empêcher l'extraction d'un objet coffre-fort (/secure/) vers une table non-coffre ou publique
  if (norm.includes('/secure/') && !opts.allowSecure) {
    return {
      ok: false,
      normalizedKey: norm,
      reason: 'Les objets du dossier sécurisé ne peuvent pas être référencés hors du coffre-fort.',
    };
  }

  if (norm.startsWith(`${uid}/`)) {
    return { ok: true, normalizedKey: norm };
  }
  if (opts.allowPublished && (norm.startsWith(`published/files/${uid}/`) || norm.startsWith(`published/${uid}/`))) {
    return { ok: true, normalizedKey: norm };
  }
  if (opts.allowSharedLinks && norm.startsWith(`shared-links/files/${uid}/`)) {
    return { ok: true, normalizedKey: norm };
  }
  if (norm.startsWith(`wallpapers/${uid}/`) || norm.startsWith(`avatars/${uid}/`)) {
    return { ok: true, normalizedKey: norm };
  }

  return {
    ok: false,
    normalizedKey: norm,
    reason: 'Accès interdit : cette clé R2 appartient à un autre espace ou compte.',
  };
}

/**
 * Vérifie si un nouveau nom lors d'un renommage introduit une extension exécutable, script ou archive interdite.
 */
export function isForbiddenRenameExtension(fileName: string): boolean {
  const clean = String(fileName || '').trim().toLowerCase();
  if (!clean || clean.includes('\0') || clean.includes('/') || clean.includes('\\')) return true;
  if (!clean.includes('.')) return false;
  const ext = (clean.split('.').pop() || '').trim();
  if (!ext) return false;
  return SERVER_FORBIDDEN_UPLOAD_EXTS.has(ext) || ACTIVE_DANGEROUS_EXTS.has(ext);
}

/**
 * Validation universelle stricte des uploads côté serveur :
 * - Plafond 100 Mo
 * - Blocage exécutables, archives, macros Office (.xlsm/.docm/.pptm), scripts, HTML, XML
 * - Vérification ZIP magic bytes (PK\x03\x04) + MIME pour les documents bureautiques (.docx/.xlsx/.pptx...)
 * - Inspection intégrale anti-XSS des fichiers SVG (tout le buffer, pas seulement 32 Ko)
 * - Blocage des payloads HTML/SVG déguisés sous une autre extension
 */
export function detectForbiddenUploadStrict(
  fileName: string,
  contentType: string,
  fileBuffer: ArrayBuffer
): { blocked: boolean; label: string; reason: string } {
  const lowerName = String(fileName || '').toLowerCase().trim();
  const normMime = String(contentType || '').toLowerCase().trim();
  const ext = lowerName.includes('.') ? (lowerName.split('.').pop() || '').trim() : '';

  if (fileBuffer && fileBuffer.byteLength > SERVER_MAX_UPLOAD_BYTES) {
    return {
      blocked: true,
      label: 'Fichier trop volumineux',
      reason: 'La taille maximale autorisée par fichier est de 100 Mo.',
    };
  }

  // Bloquer systématiquement les extensions interdites (incl. macros Office, XML, HTML, scripts, exécutables, archives)
  if (SERVER_FORBIDDEN_UPLOAD_EXTS.has(ext)) {
    const isArchive = ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'cab', 'z', 'lz', 'lzma', 'ar', 'cpio', 'torrent', 'ova', 'ovf', 'vmdk', 'vdi', 'vhd', 'vhdx', 'qcow2'].includes(ext);
    const isMacro = ['xlsm', 'docm', 'pptm', 'dotm', 'xltm', 'potm', 'ppam', 'xlam'].includes(ext);
    const isWebScript = ['html', 'htm', 'xhtml', 'shtml', 'js', 'mjs', 'cjs', 'php', 'phtml', 'asp', 'aspx', 'jsp', 'py', 'rb', 'pl', 'cgi', 'svgz', 'xml', 'xsl', 'xslt'].includes(ext);
    return {
      blocked: true,
      label: isArchive
        ? 'Archive / Dossier compressé bloqué'
        : isMacro
          ? 'Document avec macros bloqué'
          : isWebScript
            ? 'Fichier script, XML ou page web bloqué'
            : 'Application (APK / Logiciel)',
      reason: isArchive
        ? "Les archives, dossiers compressés et fichiers lourds (.zip, .rar, .7z, .tar...) ne sont pas autorisés."
        : isMacro
          ? "Les documents bureautiques contenant des macros (.docm, .xlsm, .pptm) sont bloqués par sécurité."
          : isWebScript
            ? "Les fichiers HTML, XML, scripts et code exécutable (.html, .xml, .js, .php...) sont bloqués par sécurité."
            : "Les logiciels (.exe), applications (.apk) et fichiers exécutables ou dangereux ne sont pas autorisés.",
    };
  }

  // Bloquer les Content-Type dangereux même si l'extension semble anodine (ex: .docx ou .txt envoyé en text/html)
  if (
    normMime.includes('text/html') ||
    normMime.includes('application/xhtml') ||
    normMime.includes('text/javascript') ||
    normMime.includes('application/javascript') ||
    normMime.includes('application/x-javascript') ||
    normMime.includes('application/x-httpd-php') ||
    normMime.includes('text/xml') ||
    normMime.includes('application/xml') ||
    normMime.includes('macroenabled') ||
    normMime.includes('android.package-archive') ||
    normMime.includes('application/x-msdownload') ||
    normMime.includes('application/x-msdos-program') ||
    normMime.includes('application/x-executable') ||
    normMime.includes('application/x-elf') ||
    normMime.includes('application/x-apple-diskimage') ||
    normMime.includes('application/x-debian-package') ||
    normMime.includes('application/java-archive') ||
    normMime.includes('application/x-dosexec') ||
    normMime.includes('application/x-rar') ||
    normMime.includes('application/vnd.rar') ||
    normMime.includes('application/x-7z-compressed') ||
    normMime.includes('application/x-tar') ||
    normMime.includes('application/gzip') ||
    normMime.includes('application/x-iso9660-image') ||
    normMime.includes('application/x-bittorrent')
  ) {
    return {
      blocked: true,
      label: 'Format logiciel / script / archive non autorisé',
      reason: "Ce format de fichier (logiciel, script, HTML/XML, macro, APK ou archive) n'est pas autorisé sur StudyCloud.",
    };
  }

  const headBytes = new Uint8Array(fileBuffer ? fileBuffer.slice(0, 16) : new ArrayBuffer(0));
  const len = headBytes.length;

  // Pour les documents bureautiques ZIP-based (.docx, .xlsx, .pptx, .odt, .epub...),
  // vérifier l'en-tête binaire ZIP réel (PK\x03\x04 / PK\x05\x06) et bloquer tout faux document, macro VBA cachée ou APK déguisé
  if (SERVER_SAFE_ZIP_DOC_EXTS.has(ext)) {
    if (normMime.includes('image/svg')) {
      return {
        blocked: true,
        label: 'Document falsifié bloqué',
        reason: 'Le type MIME SVG est interdit pour un document bureautique.',
      };
    }
    const isZipMagic =
      len >= 4 &&
      headBytes[0] === 0x50 &&
      headBytes[1] === 0x4b &&
      (headBytes[2] === 0x03 || headBytes[2] === 0x05 || headBytes[2] === 0x07);
    if (!isZipMagic) {
      return {
        blocked: true,
        label: 'Document bureautique invalide ou falsifié',
        reason: `Le contenu binaire ne correspond pas à un document .${ext} authentique.`,
      };
    }
    // Inspecter la structure ZIP (jusqu'à 4 Mo) pour bloquer les macros VBA (vbaProject.bin) et APK déguisés (AndroidManifest.xml / classes.dex)
    try {
      const scanBytes = new Uint8Array(fileBuffer, 0, Math.min(fileBuffer.byteLength, 4 * 1024 * 1024));
      const zipMetaText = new TextDecoder('latin1', { fatal: false }).decode(scanBytes).toLowerCase();
      if (zipMetaText.includes('vbaproject.bin') || zipMetaText.includes('vbadata.xml')) {
        return {
          blocked: true,
          label: 'Document avec macro VBA cachée bloqué',
          reason: `Ce document .${ext} contient des macros exécutables (vbaProject.bin) bloquées par sécurité.`,
        };
      }
      if (zipMetaText.includes('androidmanifest.xml') || zipMetaText.includes('classes.dex')) {
        return {
          blocked: true,
          label: 'Application APK déguisée bloquée',
          reason: `Ce fichier .${ext} est un paquet Android (APK) déguisé et a été bloqué par sécurité.`,
        };
      }
    } catch {}
    return { blocked: false, label: '', reason: '' };
  }

  // Vérification binaire authentique des fichiers PDF (%PDF- dans les 1024 premiers octets)
  if (ext === 'pdf' && fileBuffer && fileBuffer.byteLength > 0) {
    try {
      const pdfHead = new TextDecoder('latin1', { fatal: false }).decode(fileBuffer.slice(0, 1024));
      if (!pdfHead.includes('%PDF-')) {
        return {
          blocked: true,
          label: 'Fichier PDF invalide ou falsifié',
          reason: "L'en-tête binaire de ce fichier ne correspond pas à un document PDF authentique (%PDF-).",
        };
      }
    } catch {
      return {
        blocked: true,
        label: 'Fichier PDF illisible',
        reason: 'Impossible de vérifier la signature binaire de ce document PDF.',
      };
    }
  }

  // Refuser application/zip hors documents bureautiques autorisés
  if (normMime.includes('application/zip') || normMime.includes('application/x-zip')) {
    return {
      blocked: true,
      label: 'Archive / Dossier compressé bloqué',
      reason: "Les archives ZIP ne sont pas autorisées sur StudyCloud.",
    };
  }

  // Inspection anti-XSS COMPLÈTE sur tout fichier SVG (pas uniquement les 32 premiers Ko, anti-UTF-16 & anti-XXE)
  if (ext === 'svg' || normMime.includes('image/svg')) {
    if (fileBuffer && fileBuffer.byteLength > SERVER_MAX_SVG_INSPECT_BYTES) {
      return {
        blocked: true,
        label: 'Fichier SVG trop volumineux',
        reason: 'Les fichiers SVG dépassant 2 Mo sont bloqués par sécurité.',
      };
    }
    // Bloquer les BOM UTF-16 ou octets nuls utilisés pour contourner l'analyse UTF-8
    if (
      (len >= 2 && ((headBytes[0] === 0xff && headBytes[1] === 0xfe) || (headBytes[0] === 0xfe && headBytes[1] === 0xff))) ||
      (fileBuffer && new Uint8Array(fileBuffer, 0, Math.min(fileBuffer.byteLength, 2048)).includes(0x00))
    ) {
      return {
        blocked: true,
        label: 'Fichier SVG encodage suspect bloqué',
        reason: 'Les fichiers SVG en UTF-16 ou contenant des octets nuls sont bloqués par sécurité.',
      };
    }
    try {
      const fullText = new TextDecoder('utf-8', { fatal: false }).decode(fileBuffer).toLowerCase();
      if (
        /<script[\s>]/.test(fullText) ||
        /\bon[a-z]+\s*=/.test(fullText) ||
        /javascript\s*:/.test(fullText) ||
        /vbscript\s*:/.test(fullText) ||
        /<!entity\b/.test(fullText) ||
        /<!doctype\b/.test(fullText) ||
        /<foreignobject[\s>]/.test(fullText) ||
        /data\s*:\s*text\/html/.test(fullText) ||
        /<iframe[\s>]/.test(fullText) ||
        /<embed[\s>]/.test(fullText) ||
        /<object[\s>]/.test(fullText) ||
        /<animate[\s>a-z]/.test(fullText) ||
        /<set[\s>]/.test(fullText) ||
        /<use[\s>]/.test(fullText) ||
        /<style[\s>][\s\S]*(?:url\s*\(|@import|expression\s*\()/i.test(fullText) ||
        /xlink\s*:\s*href\s*=/.test(fullText) ||
        /\bhref\s*=\s*["']?\s*(?:javascript|data|http|\/\/)/i.test(fullText)
      ) {
        return {
          blocked: true,
          label: 'Fichier SVG contenant du code dangereux',
          reason: 'Les fichiers SVG contenant des scripts, animations actives, entités XML, liens externes ou événements sont bloqués par sécurité.',
        };
      }
    } catch {
      return {
        blocked: true,
        label: 'Fichier SVG illisible',
        reason: 'Impossible de vérifier la sécurité du fichier SVG.',
      };
    }
  }

  // Détection de payloads HTML/script déguisés sous une extension non-texte (ex: .png, .jpg, .pdf)
  if (fileBuffer && fileBuffer.byteLength > 0 && !['txt', 'md', 'csv', 'json', 'rtf', 'tex', 'sql', 'c', 'cpp', 'java', 'ts', 'tsx', 'css', 'svg'].includes(ext)) {
    try {
      const headText = new TextDecoder('utf-8', { fatal: false })
        .decode(fileBuffer.slice(0, 512))
        .trimStart()
        .toLowerCase();
      if (
        headText.startsWith('<!doctype html') ||
        headText.startsWith('<html') ||
        headText.startsWith('<script') ||
        headText.startsWith('<svg')
      ) {
        return {
          blocked: true,
          label: 'Contenu HTML/SVG masqué bloqué',
          reason: 'Ce fichier contient du code web/SVG masqué sous une autre extension.',
        };
      }
    } catch {}
  }

  // Magic Numbers exécutables et archives
  try {
    // Windows PE "MZ"
    if (len >= 2 && headBytes[0] === 0x4d && headBytes[1] === 0x5a) {
      return { blocked: true, label: 'Application (APK / Logiciel)', reason: 'Fichier exécutable Windows détecté et bloqué par sécurité.' };
    }
    // Linux ELF
    if (len >= 4 && headBytes[0] === 0x7f && headBytes[1] === 0x45 && headBytes[2] === 0x4c && headBytes[3] === 0x46) {
      return { blocked: true, label: 'Application (APK / Logiciel)', reason: 'Fichier binaire exécutable détecté et bloqué par sécurité.' };
    }
    // macOS Mach-O
    if (
      len >= 4 &&
      ((headBytes[0] === 0xfe && headBytes[1] === 0xed && headBytes[2] === 0xfa && (headBytes[3] === 0xce || headBytes[3] === 0xcf)) ||
        ((headBytes[0] === 0xce || headBytes[0] === 0xcf) && headBytes[1] === 0xfa && headBytes[2] === 0xed && headBytes[3] === 0xfe) ||
        (headBytes[0] === 0xca && headBytes[1] === 0xfe && headBytes[2] === 0xba && headBytes[3] === 0xbe))
    ) {
      return { blocked: true, label: 'Application (APK / Logiciel)', reason: 'Fichier exécutable macOS détecté et bloqué par sécurité.' };
    }
    // ZIP non bureautique (PK\x03\x04)
    if (len >= 4 && headBytes[0] === 0x50 && headBytes[1] === 0x4b && (headBytes[2] === 0x03 || headBytes[2] === 0x05 || headBytes[2] === 0x07)) {
      return {
        blocked: true,
        label: 'Archive / Dossier compressé bloqué',
        reason: 'Archive ou paquet ZIP/APK détecté et bloqué. Seuls les images, vidéos, audio et documents (PDF, Word, Excel, PowerPoint...) sont autorisés.',
      };
    }
    // RAR / 7z / GZIP / BZIP2 / XZ
    if (
      (len >= 6 && headBytes[0] === 0x52 && headBytes[1] === 0x61 && headBytes[2] === 0x72 && headBytes[3] === 0x21 && headBytes[4] === 0x1a && headBytes[5] === 0x07) ||
      (len >= 6 && headBytes[0] === 0x37 && headBytes[1] === 0x7a && headBytes[2] === 0xbc && headBytes[3] === 0xaf && headBytes[4] === 0x27 && headBytes[5] === 0x1c) ||
      (len >= 2 && headBytes[0] === 0x1f && headBytes[1] === 0x8b) ||
      (len >= 3 && headBytes[0] === 0x42 && headBytes[1] === 0x5a && headBytes[2] === 0x68) ||
      (len >= 6 && headBytes[0] === 0xfd && headBytes[1] === 0x37 && headBytes[2] === 0x7a && headBytes[3] === 0x58 && headBytes[4] === 0x5a && headBytes[5] === 0x00)
    ) {
      return { blocked: true, label: 'Archive / Dossier compressé bloqué', reason: 'Archive compressée détectée et bloquée par sécurité.' };
    }
  } catch {}

  return { blocked: false, label: '', reason: '' };
}

/**
 * Sérialisation JSON sûre pour injection dans un bloc `<script>` HTML (empêche `</script>` breakout XSS).
 */
export function safeInlineJson(val: unknown): string {
  return JSON.stringify(val)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Applique les en-têtes de sécurité uniformes sur les réponses binaires / médias.
 */
export function applyHardenedMediaHeaders(
  headers: Headers,
  opts: {
    origin: string;
    isTrustedOrigin: (o?: string | null) => boolean;
    ext: string;
    mime: string;
    fileName: string;
    isPrivate: boolean;
    isDownload?: boolean;
    cacheControlOverride?: string;
  }
): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set(
    'Cache-Control',
    opts.cacheControlOverride || (opts.isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable')
  );
  headers.set('Vary', 'Origin');

  if (opts.origin && opts.isTrustedOrigin(opts.origin)) {
    headers.set('Access-Control-Allow-Origin', opts.origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  } else if (!opts.isPrivate) {
    headers.set('Access-Control-Allow-Origin', '*');
  } else {
    headers.delete('Access-Control-Allow-Origin');
  }

  const ext = String(opts.ext || '').toLowerCase().replace(/^\./, '');
  const mime = String(opts.mime || '').toLowerCase();
  const safeFileName = (opts.fileName || 'fichier').replace(/[\r\n"]/g, '_');

  const isActiveType =
    ACTIVE_DANGEROUS_EXTS.has(ext) ||
    mime.includes('html') ||
    mime.includes('svg') ||
    mime.includes('javascript') ||
    mime.includes('xml');

  if (isActiveType) {
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    // Forcer le téléchargement en pièce jointe pour tout fichier HTML/JS/XML/SVG dangereux
    // (les balises <img> ignorent Content-Disposition, seule la navigation directe est protégée)
    headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(safeFileName)}"`);
  } else if (opts.isDownload) {
    headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(safeFileName)}"`);
  }
}

/**
 * Vérifie si un type MIME d'image est un format raster sûr pour miniature ou fond d'écran
 * (bloque `image/svg+xml`, `text/html`, etc.).
 */
export function isSafeRasterImageMime(mime: string): boolean {
  const m = String(mime || '').toLowerCase().trim();
  return (
    m === 'image/jpeg' ||
    m === 'image/jpg' ||
    m === 'image/png' ||
    m === 'image/webp' ||
    m === 'image/gif' ||
    m === 'image/avif'
  );
}
