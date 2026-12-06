/**
 * StudyCloud — Module Messagerie ClipTok Business (Clients <-> Boutiques & Contacts)
 * Messagerie temps réel persistée sur Cloudflare D1 + Pièces jointes sécurisées & Vocaux chiffrés AES-256-GCM sur R2.
 */

export interface ClipTokContext {
  db: any;
  bucket?: any;
  rawEnv: Record<string, any>;
  origin: string;
  getAuthUser: (req: Request) => Promise<any | null>;
  extractUserId?: () => Promise<string | null>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  checkStorageQuota?: (userId: string, incomingBytes?: number) => Promise<{
    allowed: boolean;
    error?: string;
    totalAllowedMb?: number;
    totalUsedMb?: number;
  }>;
  recalculateUserStorage?: (userId: string) => Promise<any>;
  waitUntil?: (promise: Promise<any>) => void;
}

const WORKER_PUBLIC_BASE_URL = 'https://api-worker.dkd-technologies.com';
const MAX_CLIPTOK_IMAGE_BYTES = 8 * 1024 * 1024; // 8 Mo max
const MAX_CLIPTOK_VOICE_BYTES = 10 * 1024 * 1024; // 10 Mo max
const MAX_CLIPTOK_VIDEO_BYTES = 25 * 1024 * 1024; // 25 Mo max
const MAX_CLIPTOK_DOC_BYTES = 20 * 1024 * 1024; // 20 Mo max
const MAX_CLIPTOK_VIDEO_DURATION_SEC = 60;
const MAX_CLIPTOK_VOICE_DURATION_SEC = 300;

let cliptokSchemaReady = false;

// Extensions strictement interdites (miroir exact du menu Partager StudyCloud)
const BLOCKED_DANGEROUS_EXTENSIONS = new Set([
  'exe', 'dll', 'sys', 'scr', 'com', 'pif', 'msi', 'msp', 'msu', 'cpl',
  'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'vbs', 'vbe', 'js', 'jse', 'mjs', 'cjs', 'wsf', 'wsh',
  'apk', 'aab', 'xapk', 'apkm', 'ipa', 'dmg', 'pkg', 'app', 'deb', 'rpm', 'appimage', 'flatpak', 'snap',
  'sh', 'bash', 'zsh', 'csh', 'ksh', 'fish', 'py', 'pyc', 'pyo', 'rb', 'pl', 'php', 'phtml',
  'jsp', 'asp', 'aspx', 'cgi', 'jar', 'war', 'ear', 'class', 'hta', 'reg', 'lnk', 'url', 'inf',
  'html', 'htm', 'xhtml', 'mhtml', 'svg', 'svgz', 'xml', 'xsl', 'swf', 'wasm',
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'cab', 'iso', 'img', 'vmdk', 'vhd', 'torrent',
  'bin', 'elf', 'so', 'dylib', 'o', 'ko', 'drv', 'ocx', 'crx', 'xpi',
]);

const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const ALLOWED_VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v']);
const ALLOWED_DOC_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'odt', 'ods', 'odp', 'txt', 'csv', 'rtf', 'md',
]);
const OFFICE_ZIP_EXTENSIONS = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']);
const LEGACY_OLE_EXTENSIONS = new Set(['doc', 'xls', 'ppt']);

function sanitizeClipTokAvatarUrl(raw: any): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  // Écarter toute pollution par un fond d'écran ou URL invalide
  if (low.includes('wallpaper') || low.includes('fond-ecran') || low.includes('unsplash.com/photo-155768')) {
    return '';
  }
  if (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('data:image/') || s.startsWith('/')) {
    return s;
  }
  return '';
}

function generateAes256KeyBase64(): string {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  let bin = '';
  for (let i = 0; i < raw.length; i++) bin += String.fromCharCode(raw[i]);
  return btoa(bin);
}

function getFileExtension(fileName?: string): string {
  const clean = String(fileName || '').trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).replace(/[^a-z0-9]/g, '');
}

function sanitizeAttachmentFileName(fileName?: string, fallbackExt = 'bin'): string {
  const raw = String(fileName || '').trim().replace(/[\\/:"*?<>|\r\n]+/g, '_');
  const trimmed = raw.slice(0, 120) || `fichier.${fallbackExt}`;
  return trimmed;
}

function formatDurationLabel(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function decodeBase64DataUrl(dataUrl: string): { bytes: Uint8Array; mimeType: string } | null {
  const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return null;
  try {
    const mimeType = m[1].trim().toLowerCase();
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { bytes, mimeType };
  } catch {
    return null;
  }
}

function hasDangerousMagicBytes(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 4) return null;
  // Windows PE (.exe, .dll, .sys, .scr) : MZ
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return 'Exécutable Windows (.exe/.dll) bloqué par sécurité.';
  // Linux ELF
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    return 'Binaire exécutable Linux (ELF) bloqué par sécurité.';
  }
  // macOS Mach-O / Universal Binary
  if (
    (bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
    ((bytes[0] === 0xce || bytes[0] === 0xcf) && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
    (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe)
  ) {
    return 'Application macOS / binaire Java bloqué par sécurité.';
  }
  // Android DEX
  if (bytes[0] === 0x64 && bytes[1] === 0x65 && bytes[2] === 0x78 && bytes[3] === 0x0a) {
    return 'Application Android (.apk/.dex) bloquée par sécurité.';
  }
  // Shell script shebang #!
  if (bytes[0] === 0x23 && bytes[1] === 0x21) {
    return 'Script exécutable bloqué par sécurité.';
  }
  // RAR / 7z / GZIP archives
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) {
    return 'Archive compressée (.rar) bloquée par sécurité.';
  }
  if (bytes.length >= 6 && bytes[0] === 0x37 && bytes[1] === 0x7a && bytes[2] === 0xbc && bytes[3] === 0xaf && bytes[4] === 0x27 && bytes[5] === 0x1c) {
    return 'Archive compressée (.7z) bloquée par sécurité.';
  }
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return 'Archive compressée (.gz) bloquée par sécurité.';
  }
  // HTML / SVG / Script sniffing on head slice
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(256, bytes.length)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<script') ||
    headText.startsWith('<?php')
  ) {
    return 'Fichier HTML/SVG/script bloqué par sécurité.';
  }
  return null;
}

function validateClipTokImage(
  bytes: Uint8Array,
  declaredMime?: string,
  fileName?: string
): { valid: boolean; mimeType?: string; ext?: string; error?: string } {
  if (!bytes || bytes.byteLength === 0) {
    return { valid: false, error: 'Image vide ou invalide.' };
  }
  if (bytes.byteLength > MAX_CLIPTOK_IMAGE_BYTES) {
    return { valid: false, error: 'Image trop volumineuse (8 Mo maximum).' };
  }
  const lowerMime = String(declaredMime || '').toLowerCase().trim();
  const lowerName = String(fileName || '').toLowerCase().trim();
  if (lowerMime.includes('svg') || lowerName.endsWith('.svg') || lowerMime.includes('html')) {
    return { valid: false, error: 'Seules les images JPG, PNG, WEBP ou GIF sont autorisées.' };
  }

  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  const isGif =
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38;

  if (isJpeg) return { valid: true, mimeType: 'image/jpeg', ext: 'jpg' };
  if (isPng) return { valid: true, mimeType: 'image/png', ext: 'png' };
  if (isWebp) return { valid: true, mimeType: 'image/webp', ext: 'webp' };
  if (isGif) return { valid: true, mimeType: 'image/gif', ext: 'gif' };

  return { valid: false, error: 'Format refusé : seules les images JPG, PNG, WEBP ou GIF sont autorisées.' };
}

function validateClipTokAttachment(params: {
  bytes: Uint8Array;
  kind: string;
  fileName: string;
  declaredMime: string;
  durationSec: number;
  isEncrypted: boolean;
  encryptionIv: string;
  originalMime: string;
}): { valid: boolean; resolvedKind?: 'voice' | 'image' | 'video' | 'document'; mimeType?: string; ext?: string; error?: string } {
  const { bytes, kind, fileName, declaredMime, durationSec, isEncrypted, encryptionIv, originalMime } = params;
  if (!bytes || bytes.byteLength === 0) {
    return { valid: false, error: 'Fichier vide ou invalide.' };
  }

  // 1. Messages vocaux chiffrés AES-256-GCM (liés au compte & à la conversation)
  if (kind === 'voice') {
    if (bytes.byteLength > MAX_CLIPTOK_VOICE_BYTES) {
      return { valid: false, error: 'Message vocal trop volumineux (10 Mo maximum).' };
    }
    if (durationSec > MAX_CLIPTOK_VOICE_DURATION_SEC) {
      return { valid: false, error: 'Message vocal limité à 5 minutes maximum.' };
    }
    const cleanAudioMime = String(originalMime || declaredMime || 'audio/webm').toLowerCase().trim();
    const isSafeAudioMime =
      cleanAudioMime.startsWith('audio/webm') ||
      cleanAudioMime.startsWith('audio/mp4') ||
      cleanAudioMime.startsWith('audio/ogg') ||
      cleanAudioMime.startsWith('audio/mpeg') ||
      cleanAudioMime.startsWith('audio/wav') ||
      cleanAudioMime.startsWith('audio/aac') ||
      cleanAudioMime.startsWith('audio/x-m4a');
    if (!isSafeAudioMime) {
      return { valid: false, error: 'Format audio vocal non supporté.' };
    }
    if (isEncrypted) {
      if (!encryptionIv || encryptionIv.length < 12 || encryptionIv.length > 64) {
        return { valid: false, error: 'Paramètres de chiffrement vocal invalides.' };
      }
      return { valid: true, resolvedKind: 'voice', mimeType: cleanAudioMime, ext: 'enc' };
    }
    // Audio non chiffré (fallback uniquement si crypto indisponible)
    const danger = hasDangerousMagicBytes(bytes);
    if (danger) return { valid: false, error: danger };
    return { valid: true, resolvedKind: 'voice', mimeType: cleanAudioMime, ext: 'webm' };
  }

  // 2. Contrôle strict d'extension + signatures binaires dangereuses (comme le menu Partager)
  const ext = getFileExtension(fileName);
  const lowerMime = String(declaredMime || '').toLowerCase().trim();

  if (ext && BLOCKED_DANGEROUS_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Type de fichier bloqué (.${ext.toUpperCase()}) : les logiciels, applications, scripts et archives ne sont pas autorisés sur ClipTok.`,
    };
  }

  const magicDanger = hasDangerousMagicBytes(bytes);
  if (magicDanger) {
    return { valid: false, error: magicDanger };
  }

  // Bloquer tout fichier ZIP (PK\x03\x04) qui n'est PAS un document Office OpenXML officiel
  const isPkZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (isPkZip && !OFFICE_ZIP_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: 'Les archives compressées (.zip, .apk, .jar...) sont bloquées sur ClipTok. Seuls les documents Word, Excel, PowerPoint, PDF, images et vidéos (≤ 60s) sont autorisés.',
    };
  }

  // 3. Images
  if (kind === 'image' || ALLOWED_IMAGE_EXTENSIONS.has(ext) || lowerMime.startsWith('image/')) {
    const imgCheck = validateClipTokImage(bytes, lowerMime, fileName);
    if (!imgCheck.valid) return { valid: false, error: imgCheck.error };
    return { valid: true, resolvedKind: 'image', mimeType: imgCheck.mimeType, ext: imgCheck.ext };
  }

  // 4. Vidéos (<= 60 secondes strict)
  if (kind === 'video' || ALLOWED_VIDEO_EXTENSIONS.has(ext) || lowerMime.startsWith('video/')) {
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext) && !['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'].includes(lowerMime)) {
      return { valid: false, error: 'Format vidéo refusé. Utilisez MP4, MOV ou WebM (max 60 secondes).' };
    }
    if (bytes.byteLength > MAX_CLIPTOK_VIDEO_BYTES) {
      return { valid: false, error: 'Vidéo trop lourde (25 Mo maximum sur ClipTok).' };
    }
    if (durationSec > MAX_CLIPTOK_VIDEO_DURATION_SEC + 0.5) {
      return {
        valid: false,
        error: `Vidéo trop longue (${Math.round(durationSec)}s) : la durée maximale autorisée sur ClipTok est de 60 secondes.`,
      };
    }
    // Vérification signature MP4/MOV ("ftyp" à l'offset 4) ou WebM/EBML (1A 45 DF A3)
    const isMp4Box =
      bytes.length >= 12 &&
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70;
    const isWebm =
      bytes.length >= 4 &&
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3;
    if (!isMp4Box && !isWebm) {
      return { valid: false, error: 'Signature vidéo invalide : seules les vraies vidéos MP4, MOV et WebM sont acceptées.' };
    }
    const safeVideoMime = isWebm ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4';
    const safeVideoExt = isWebm ? 'webm' : ext === 'mov' ? 'mov' : 'mp4';
    return { valid: true, resolvedKind: 'video', mimeType: safeVideoMime, ext: safeVideoExt };
  }

  // 5. Documents sûrs (PDF, Word, Excel, PowerPoint, OpenDocument, TXT, CSV, RTF, MD)
  if (ALLOWED_DOC_EXTENSIONS.has(ext)) {
    if (bytes.byteLength > MAX_CLIPTOK_DOC_BYTES) {
      return { valid: false, error: 'Document trop lourd (20 Mo maximum sur ClipTok).' };
    }
    if (ext === 'pdf') {
      const isPdf =
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d;
      if (!isPdf) return { valid: false, error: 'Fichier PDF corrompu ou falsifié refusé.' };
      return { valid: true, resolvedKind: 'document', mimeType: 'application/pdf', ext: 'pdf' };
    }
    if (OFFICE_ZIP_EXTENSIONS.has(ext)) {
      if (!isPkZip) return { valid: false, error: `Document .${ext.toUpperCase()} invalide ou falsifié refusé.` };
      const mimeByOfficeExt: Record<string, string> = {
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        odt: 'application/vnd.oasis.opendocument.text',
        ods: 'application/vnd.oasis.opendocument.spreadsheet',
        odp: 'application/vnd.oasis.opendocument.presentation',
      };
      return { valid: true, resolvedKind: 'document', mimeType: mimeByOfficeExt[ext] || 'application/octet-stream', ext };
    }
    if (LEGACY_OLE_EXTENSIONS.has(ext)) {
      const isOle =
        bytes.length >= 8 &&
        bytes[0] === 0xd0 &&
        bytes[1] === 0xcf &&
        bytes[2] === 0x11 &&
        bytes[3] === 0xe0;
      if (!isOle) return { valid: false, error: `Document .${ext.toUpperCase()} invalide refusé.` };
      const mimeByOle: Record<string, string> = {
        doc: 'application/msword',
        xls: 'application/vnd.ms-excel',
        ppt: 'application/vnd.ms-powerpoint',
      };
      return { valid: true, resolvedKind: 'document', mimeType: mimeByOle[ext] || 'application/octet-stream', ext };
    }
    // TXT / CSV / RTF / MD
    const plainMimeMap: Record<string, string> = {
      txt: 'text/plain; charset=utf-8',
      csv: 'text/csv; charset=utf-8',
      rtf: 'application/rtf',
      md: 'text/markdown; charset=utf-8',
    };
    return { valid: true, resolvedKind: 'document', mimeType: plainMimeMap[ext] || 'text/plain; charset=utf-8', ext };
  }

  return {
    valid: false,
    error: 'Format de fichier non autorisé sur ClipTok. Seuls les images, vidéos (≤ 60s), PDF et documents (Word, Excel, PowerPoint, texte) sont acceptés.',
  };
}

function makeDeterministicConversationId(idA: string, idB: string): string {
  const [first, second] = [idA.trim(), idB.trim()].sort();
  return `ct_${first}__${second}`;
}

async function safeAlter(db: any, sql: string): Promise<void> {
  try {
    await db.prepare(sql).run();
  } catch {
    // Colonne déjà existante
  }
}

export async function ensureClipTokTables(db: any): Promise<void> {
  if (!db || cliptokSchemaReady) return;

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_conversations (
        id TEXT PRIMARY KEY,
        participant_a TEXT NOT NULL,
        participant_b TEXT NOT NULL,
        participant_a_name TEXT DEFAULT '',
        participant_b_name TEXT DEFAULT '',
        participant_a_avatar TEXT DEFAULT '',
        participant_b_avatar TEXT DEFAULT '',
        participant_a_phone TEXT DEFAULT '',
        participant_b_phone TEXT DEFAULT '',
        participant_a_role TEXT DEFAULT 'client',
        participant_b_role TEXT DEFAULT 'boutique',
        product_id TEXT DEFAULT '',
        product_title TEXT DEFAULT '',
        product_price TEXT DEFAULT '',
        product_image TEXT DEFAULT '',
        last_message_text TEXT DEFAULT '',
        last_message_type TEXT DEFAULT 'text',
        last_message_sender_id TEXT DEFAULT '',
        last_message_at TEXT DEFAULT CURRENT_TIMESTAMP,
        unread_a INTEGER DEFAULT 0,
        unread_b INTEGER DEFAULT 0,
        favorite_a INTEGER DEFAULT 0,
        favorite_b INTEGER DEFAULT 0,
        encryption_key TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT DEFAULT '',
        receiver_id TEXT NOT NULL,
        body TEXT DEFAULT '',
        message_type TEXT DEFAULT 'text',
        image_key TEXT DEFAULT '',
        image_url TEXT DEFAULT '',
        attachment_key TEXT DEFAULT '',
        attachment_url TEXT DEFAULT '',
        attachment_name TEXT DEFAULT '',
        attachment_mime TEXT DEFAULT '',
        attachment_size INTEGER DEFAULT 0,
        audio_duration_sec REAL DEFAULT 0,
        audio_waveform TEXT DEFAULT '',
        is_encrypted INTEGER DEFAULT 0,
        encryption_iv TEXT DEFAULT '',
        owner_user_id TEXT DEFAULT '',
        product_id TEXT DEFAULT '',
        product_title TEXT DEFAULT '',
        product_price TEXT DEFAULT '',
        product_image TEXT DEFAULT '',
        is_read INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  // Migrations additives non destructives pour bases existantes
  await safeAlter(db, "ALTER TABLE cliptok_conversations ADD COLUMN encryption_key TEXT DEFAULT ''");
  await safeAlter(db, "ALTER TABLE cliptok_messages ADD COLUMN attachment_key TEXT DEFAULT ''");
  await safeAlter(db, "ALTER TABLE cliptok_messages ADD COLUMN attachment_url TEXT DEFAULT ''");
  await safeAlter(db, "ALTER TABLE cliptok_messages ADD COLUMN attachment_name TEXT DEFAULT ''");
  await safeAlter(db, "ALTER TABLE cliptok_messages ADD COLUMN attachment_mime TEXT DEFAULT ''");
  await safeAlter(db, 'ALTER TABLE cliptok_messages ADD COLUMN attachment_size INTEGER DEFAULT 0');
  await safeAlter(db, 'ALTER TABLE cliptok_messages ADD COLUMN audio_duration_sec REAL DEFAULT 0');
  await safeAlter(db, "ALTER TABLE cliptok_messages ADD COLUMN audio_waveform TEXT DEFAULT ''");
  await safeAlter(db, 'ALTER TABLE cliptok_messages ADD COLUMN is_encrypted INTEGER DEFAULT 0');
  await safeAlter(db, "ALTER TABLE cliptok_messages ADD COLUMN encryption_iv TEXT DEFAULT ''");
  await safeAlter(db, "ALTER TABLE cliptok_messages ADD COLUMN owner_user_id TEXT DEFAULT ''");

  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_conv_a ON cliptok_conversations(participant_a, last_message_at)')
    .run()
    .catch(() => {});
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_conv_b ON cliptok_conversations(participant_b, last_message_at)')
    .run()
    .catch(() => {});
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_msg_conv ON cliptok_messages(conversation_id, created_at)')
    .run()
    .catch(() => {});

  cliptokSchemaReady = true;
}

interface ResolvedIdentity {
  userId: string;
  displayName: string;
  accountName: string;
  shopName: string;
  avatar: string;
  accountAvatar: string;
  shopLogo: string;
  phone: string;
  isShop: boolean;
}

/**
 * Résout l'avatar et l'identité exacte d'une liste d'utilisateurs selon la règle métier :
 * - Si c'est une boutique avec logo -> logo de la boutique (boutique active seller_stores ou shop_profiles)
 * - Si c'est une boutique sans logo -> photo du compte utilisateur (users.avatar_url)
 * - Si c'est un compte standard -> photo du compte utilisateur (users.avatar_url)
 */
async function resolveBestIdentitiesMap(db: any, rawIds: string[]): Promise<Map<string, ResolvedIdentity>> {
  const result = new Map<string, ResolvedIdentity>();
  const uniqueIds = Array.from(new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (!db || uniqueIds.length === 0) return result;

  const placeholders = uniqueIds.map(() => '?').join(',');

  const [usersRes, shopRes, storesRes] = await Promise.all([
    db
      .prepare(`SELECT id, name, avatar_url, phone, is_seller, shop_name FROM users WHERE id IN (${placeholders})`)
      .bind(...uniqueIds)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare(`SELECT user_id, shop_name, shop_avatar_url, shop_phone, shop_whatsapp, active_store_id FROM shop_profiles WHERE user_id IN (${placeholders})`)
      .bind(...uniqueIds)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare(`SELECT id, seller_id, name, logo_url, is_default FROM seller_stores WHERE seller_id IN (${placeholders})`)
      .bind(...uniqueIds)
      .all()
      .catch(() => ({ results: [] })),
  ]);

  const userById = new Map<string, any>();
  for (const r of usersRes.results || []) userById.set(String(r.id), r);

  const shopById = new Map<string, any>();
  for (const r of shopRes.results || []) shopById.set(String(r.user_id), r);

  const storesBySeller = new Map<string, any[]>();
  for (const r of storesRes.results || []) {
    const sid = String(r.seller_id);
    const list = storesBySeller.get(sid) || [];
    list.push(r);
    storesBySeller.set(sid, list);
  }

  for (const uid of uniqueIds) {
    const u = userById.get(uid);
    const sp = shopById.get(uid);
    const stores = storesBySeller.get(uid) || [];

    const activeStoreId = String(sp?.active_store_id || '').trim();
    const activeStore =
      (activeStoreId ? stores.find((st) => String(st.id) === activeStoreId) : null) ||
      stores.find((st) => Number(st.is_default || 0) === 1) ||
      stores[0] ||
      null;

    const isShop = Boolean(sp || stores.length > 0 || Number(u?.is_seller || 0) === 1 || String(u?.shop_name || '').trim());
    const shopLogo =
      sanitizeClipTokAvatarUrl(activeStore?.logo_url) ||
      sanitizeClipTokAvatarUrl(sp?.shop_avatar_url) ||
      '';
    const accountAvatar = sanitizeClipTokAvatarUrl(u?.avatar_url) || '';
    const bestAvatar = isShop ? shopLogo || accountAvatar : accountAvatar;

    const shopName = String(activeStore?.name || sp?.shop_name || u?.shop_name || '').trim();
    const accountName = String(u?.name || '').trim();
    const displayName = shopName || accountName || 'Client StudyCloud';
    const phone = String(sp?.shop_phone || sp?.shop_whatsapp || u?.phone || '').trim();

    result.set(uid, {
      userId: uid,
      displayName,
      accountName,
      shopName,
      avatar: bestAvatar,
      accountAvatar,
      shopLogo,
      phone,
      isShop,
    });
  }

  return result;
}

async function ensureConversationEncryptionKey(db: any, conv: any): Promise<string> {
  const existingKey = String(conv?.encryption_key || '').trim();
  if (existingKey && existingKey.length >= 32) return existingKey;
  const freshKey = generateAes256KeyBase64();
  if (db && conv?.id) {
    await db
      .prepare('UPDATE cliptok_conversations SET encryption_key = ? WHERE id = ?')
      .bind(freshKey, conv.id)
      .run()
      .catch(() => {});
  }
  return freshKey;
}

async function resolveClipTokActor(
  request: Request,
  url: URL,
  ctx: ClipTokContext,
  bodyUserId?: string
): Promise<{
  userId: string;
  userName: string;
  userEmail: string;
  userAvatar: string;
  userPhone: string;
  isShop: boolean;
  shopName: string;
} | null> {
  let user: any = null;
  try {
    user = await ctx.getAuthUser(request);
  } catch {}

  let uid = String(user?.id || '').trim();
  if (!uid && ctx.extractUserId) {
    try {
      uid = String((await ctx.extractUserId()) || '').trim();
    } catch {}
  }
  if (!uid) {
    const claimed = String(bodyUserId || url.searchParams.get('userId') || request.headers.get('x-user-id') || '').trim();
    if (claimed && claimed !== 'default-user') {
      if (ctx.db) {
        const activeSess = await ctx.db
          .prepare('SELECT id FROM auth_sessions WHERE user_id = ? LIMIT 1')
          .bind(claimed)
          .first()
          .catch(() => null);
        if (activeSess) {
          return null;
        }
      }
      uid = claimed;
    }
  }
  if (!uid || uid === 'default-user') return null;

  let userEmail = String(user?.email || '').trim();
  let userName = String(user?.name || '').trim();
  let userAvatar = sanitizeClipTokAvatarUrl(user?.avatar_url);
  let userPhone = String(user?.phone || '').trim();
  let isShop = false;
  let shopName = '';

  if (ctx.db) {
    const [identities, emailRow] = await Promise.all([
      resolveBestIdentitiesMap(ctx.db, [uid]),
      !userEmail
        ? ctx.db.prepare('SELECT email FROM users WHERE id = ? LIMIT 1').bind(uid).first().catch(() => null)
        : Promise.resolve(null),
    ]);
    if (emailRow?.email) userEmail = String(emailRow.email).trim();
    const resolved = identities.get(uid);
    if (resolved) {
      isShop = resolved.isShop;
      shopName = resolved.shopName;
      userName = resolved.displayName || userName;
      userAvatar = resolved.avatar || userAvatar;
      userPhone = resolved.phone || userPhone;
    }
  }

  return {
    userId: uid,
    userName: userName || 'Client StudyCloud',
    userEmail,
    userAvatar,
    userPhone,
    isShop,
    shopName,
  };
}

function formatConversationForActor(
  row: any,
  actorId: string,
  identitiesMap?: Map<string, ResolvedIdentity>,
  includeKey = false
) {
  const isA = String(row.participant_a) === actorId;
  const isSelf = String(row.participant_a) === String(row.participant_b);

  const peerId = isA ? String(row.participant_b) : String(row.participant_a);
  const livePeer = identitiesMap?.get(peerId);
  const rawPeerName =
    livePeer?.displayName ||
    (isA ? String(row.participant_b_name || '') : String(row.participant_a_name || ''));
  const peerAvatar =
    livePeer?.avatar ||
    sanitizeClipTokAvatarUrl(isA ? row.participant_b_avatar : row.participant_a_avatar);
  const peerPhone =
    livePeer?.phone ||
    (isA ? String(row.participant_b_phone || '') : String(row.participant_a_phone || ''));
  const peerRole = livePeer
    ? livePeer.isShop
      ? 'boutique'
      : 'client'
    : isA
    ? String(row.participant_b_role || 'boutique')
    : String(row.participant_a_role || 'client');
  const unreadCount = isA ? Number(row.unread_a || 0) : Number(row.unread_b || 0);
  const isFavorite = isA ? Number(row.favorite_a || 0) === 1 : Number(row.favorite_b || 0) === 1;

  return {
    id: String(row.id),
    peerId,
    peerName: isSelf ? `${rawPeerName || 'Moi'} (vous)` : rawPeerName || 'Contact StudyCloud',
    peerAvatar,
    peerPhone,
    peerRole: isSelf ? 'vous' : peerRole,
    isSelf,
    unreadCount,
    isFavorite,
    lastMessageText: String(row.last_message_text || ''),
    lastMessageType: String(row.last_message_type || 'text'),
    lastMessageSenderId: String(row.last_message_sender_id || ''),
    lastMessageAt: String(row.last_message_at || row.updated_at || row.created_at || ''),
    productId: String(row.product_id || ''),
    productTitle: String(row.product_title || ''),
    productPrice: String(row.product_price || ''),
    productImage: String(row.product_image || ''),
    ...(includeKey && row.encryption_key ? { encryptionKey: String(row.encryption_key) } : {}),
  };
}

export async function handleClipTokRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  ctx: ClipTokContext
): Promise<Response | null> {
  const { db, bucket, origin, jsonResponse, errorResponse } = ctx;
  if (!db) return null;

  // --------------------------------------------------------------------------
  // 1. SERVIR LES MÉDIAS CLIPTOK DEPUIS R2 (IMAGES, VIDÉOS, DOCS & VOCAUX CHIFFRÉS)
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/cliptok/media/') && method === 'GET') {
    let key = '';
    try {
      key = decodeURIComponent(path.replace('/api/cliptok/media/', ''));
    } catch {
      return errorResponse('Média invalide', 400, origin);
    }
    if (!key || !key.startsWith('cliptok-media/') || key.includes('..') || key.includes('\\')) {
      return errorResponse('Média invalide', 400, origin);
    }
    if (!bucket) return errorResponse('Stockage indisponible', 503, origin);

    const isEncryptedVoiceKey = key.endsWith('.enc');
    // Pour les vocaux chiffrés (.enc), vérifier strictement l'appartenance à la conversation
    if (isEncryptedVoiceKey) {
      await ensureClipTokTables(db);
      const actor = await resolveClipTokActor(request, url, ctx);
      if (!actor) return errorResponse('Authentification requise pour écouter ce vocal chiffré.', 401, origin);
      const parts = key.split('/');
      const keyConvId = parts[1] || '';
      const conv = await db
        .prepare('SELECT participant_a, participant_b FROM cliptok_conversations WHERE id = ? LIMIT 1')
        .bind(keyConvId)
        .first()
        .catch(() => null);
      if (!conv || (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId)) {
        return errorResponse('Accès refusé à ce message vocal chiffré.', 403, origin);
      }
    }

    const rangeHeader = request.headers.get('range');
    let obj: any = null;
    if (rangeHeader && !isEncryptedVoiceKey) {
      const rangeMatch = rangeHeader.match(/bytes=(\d+)-(\d*)/);
      if (rangeMatch) {
        const start = Number(rangeMatch[1]);
        const endRaw = rangeMatch[2] ? Number(rangeMatch[2]) : undefined;
        const headObj = await bucket.head(key).catch(() => null);
        if (!headObj) return errorResponse('Média introuvable', 404, origin);
        const total = Number(headObj.size || 0);
        const end = endRaw !== undefined ? Math.min(endRaw, total - 1) : total - 1;
        if (start >= total || end < start) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
        }
        const length = end - start + 1;
        obj = await bucket.get(key, { range: { offset: start, length } }).catch(() => null);
        if (!obj) return errorResponse('Média introuvable', 404, origin);

        const rawCt = String(obj.httpMetadata?.contentType || 'application/octet-stream').toLowerCase();
        const headers = new Headers();
        headers.set('Content-Type', rawCt);
        headers.set('Accept-Ranges', 'bytes');
        headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
        headers.set('Content-Length', String(length));
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
        if (origin) {
          headers.set('Access-Control-Allow-Origin', origin);
          headers.set('Vary', 'Origin');
        } else {
          headers.set('Access-Control-Allow-Origin', '*');
        }
        return new Response(obj.body, { status: 206, headers });
      }
    }

    obj = await bucket.get(key).catch(() => null);
    if (!obj) return errorResponse('Média introuvable', 404, origin);

    const rawCt = String(obj.httpMetadata?.contentType || 'application/octet-stream').toLowerCase();
    const isSafeInline =
      rawCt === 'image/jpeg' ||
      rawCt === 'image/png' ||
      rawCt === 'image/webp' ||
      rawCt === 'image/gif' ||
      rawCt === 'video/mp4' ||
      rawCt === 'video/webm' ||
      rawCt === 'video/quicktime' ||
      rawCt === 'application/pdf';

    const downloadRequested = url.searchParams.get('download') === '1';
    const customName = sanitizeAttachmentFileName(obj.customMetadata?.originalName || key.split('/').pop() || 'fichier');

    const headers = new Headers();
    headers.set('Content-Type', isEncryptedVoiceKey ? 'application/octet-stream' : rawCt);
    headers.set(
      'Content-Disposition',
      isEncryptedVoiceKey || downloadRequested || !isSafeInline
        ? `attachment; filename="${customName.replace(/"/g, '')}"`
        : 'inline'
    );
    headers.set('Accept-Ranges', 'bytes');
    headers.set('X-Content-Type-Options', 'nosniff');
    if (!isEncryptedVoiceKey && !rawCt.startsWith('video/')) {
      headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    headers.set('Cache-Control', isEncryptedVoiceKey ? 'private, no-store' : 'private, max-age=3600');
    if (origin) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Vary', 'Origin');
    } else {
      headers.set('Access-Control-Allow-Origin', '*');
    }
    return new Response(obj.body, { status: 200, headers });
  }

  await ensureClipTokTables(db);

  // --------------------------------------------------------------------------
  // 2. LISTER LES CONVERSATIONS CLIPTOK DE L'UTILISATEUR CONNECTÉ
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/conversations' && method === 'GET') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise pour accéder à ClipTok.', 401, origin);

    const rowsRes = await db
      .prepare(
        `SELECT * FROM cliptok_conversations
         WHERE participant_a = ? OR participant_b = ?
         ORDER BY datetime(last_message_at) DESC, datetime(updated_at) DESC
         LIMIT 100`
      )
      .bind(actor.userId, actor.userId)
      .all()
      .catch(() => ({ results: [] }));

    const rows = rowsRes.results || [];
    const peerIds = rows.map((row: any) =>
      String(row.participant_a) === actor.userId ? String(row.participant_b) : String(row.participant_a)
    );
    const identitiesMap = await resolveBestIdentitiesMap(db, peerIds);

    const conversations = rows.map((row: any) =>
      formatConversationForActor(row, actor.userId, identitiesMap, false)
    );
    const totalUnread = conversations.reduce((sum: number, c: any) => sum + (c.unreadCount || 0), 0);

    return jsonResponse(
      {
        success: true,
        me: {
          id: actor.userId,
          name: actor.userName,
          avatar: actor.userAvatar,
          phone: actor.userPhone,
          isShop: actor.isShop,
          shopName: actor.shopName,
        },
        totalUnread,
        conversations,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 3. RECHERCHER DES CONTACTS / BOUTIQUES / CLIENTS STUDYCLOUD
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/contacts' && method === 'GET') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const likePattern = `%${q}%`;

    const usersRes = q
      ? await db
          .prepare(
            `SELECT id, name, avatar_url, phone, school, filiere, is_seller, shop_name
             FROM users
             WHERE id != 'default-user'
               AND (LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(shop_name, '')) LIKE ? OR LOWER(COALESCE(phone, '')) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ?)
             ORDER BY COALESCE(is_seller, 0) DESC, name ASC
             LIMIT 35`
          )
          .bind(likePattern, likePattern, likePattern, likePattern)
          .all()
          .catch(() => ({ results: [] }))
      : await db
          .prepare(
            `SELECT id, name, avatar_url, phone, school, filiere, is_seller, shop_name
             FROM users
             WHERE id != 'default-user'
             ORDER BY COALESCE(is_seller, 0) DESC, name ASC
             LIMIT 30`
          )
          .all()
          .catch(() => ({ results: [] }));

    const userRows = usersRes.results || [];
    const identitiesMap = await resolveBestIdentitiesMap(
      db,
      userRows.map((u: any) => String(u.id))
    );

    const contacts = userRows.map((u: any) => {
      const uid = String(u.id);
      const resolved = identitiesMap.get(uid);
      return {
        id: uid,
        name: resolved?.displayName || String(u.shop_name || u.name || 'Utilisateur StudyCloud').trim(),
        ownerName: String(u.name || '').trim(),
        avatar: resolved?.avatar || sanitizeClipTokAvatarUrl(u.avatar_url),
        phone: resolved?.phone || String(u.phone || '').trim(),
        school: String(u.school || '').trim(),
        filiere: String(u.filiere || '').trim(),
        role: resolved?.isShop || Number(u.is_seller || 0) === 1 || u.shop_name ? 'boutique' : 'client',
        isSelf: uid === actor.userId,
      };
    });

    return jsonResponse({ success: true, contacts }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 4. OUVRIR OU CRÉER UNE CONVERSATION CLIPTOK AVEC UN VENDEUR OU CLIENT
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/conversations/open' && method === 'POST') {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return errorResponse('Corps JSON invalide', 400, origin);
    }

    const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
    if (!actor) return errorResponse('Connexion requise pour démarrer une discussion ClipTok.', 401, origin);

    const targetUserId = String(body?.targetUserId || '').trim();
    if (!targetUserId) {
      return errorResponse('Destinataire manquant.', 400, origin);
    }

    const identitiesMap = await resolveBestIdentitiesMap(db, [actor.userId, targetUserId]);
    const targetResolved = identitiesMap.get(targetUserId);

    const targetName = targetResolved?.displayName || String(body?.targetName || 'Contact StudyCloud').trim();
    const targetAvatar = targetResolved?.avatar || sanitizeClipTokAvatarUrl(body?.targetAvatar);
    const targetPhone = targetResolved?.phone || String(body?.targetPhone || '').trim();
    const targetRole = targetResolved
      ? targetResolved.isShop
        ? 'boutique'
        : 'client'
      : String(body?.targetRole || 'boutique').trim();

    const convId = makeDeterministicConversationId(actor.userId, targetUserId);
    const [pA, pB] = [actor.userId, targetUserId].sort();
    const actorIsA = pA === actor.userId;

    const pAName = actorIsA ? actor.userName : targetName;
    const pBName = actorIsA ? targetName : actor.userName;
    const pAAvatar = actorIsA ? actor.userAvatar : targetAvatar;
    const pBAvatar = actorIsA ? targetAvatar : actor.userAvatar;
    const pAPhone = actorIsA ? actor.userPhone : targetPhone;
    const pBPhone = actorIsA ? targetPhone : actor.userPhone;
    const pARole = actorIsA ? (actor.isShop ? 'boutique' : 'client') : targetRole;
    const pBRole = actorIsA ? targetRole : actor.isShop ? 'boutique' : 'client';

    const productId = String(body?.productId || '').trim();
    const productTitle = String(body?.productTitle || '').trim().slice(0, 180);
    const productPrice = String(body?.productPrice || '').trim().slice(0, 60);
    const productImage = String(body?.productImage || '').trim().slice(0, 500);

    const existing = await db
      .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first()
      .catch(() => null);

    if (!existing) {
      const nowIso = new Date().toISOString();
      const encKey = generateAes256KeyBase64();
      await db
        .prepare(
          `INSERT INTO cliptok_conversations (
            id, participant_a, participant_b,
            participant_a_name, participant_b_name,
            participant_a_avatar, participant_b_avatar,
            participant_a_phone, participant_b_phone,
            participant_a_role, participant_b_role,
            product_id, product_title, product_price, product_image,
            last_message_text, last_message_type, last_message_sender_id, last_message_at,
            unread_a, unread_b, favorite_a, favorite_b, encryption_key, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'text', '', ?, 0, 0, 0, 0, ?, ?, ?)`
        )
        .bind(
          convId,
          pA,
          pB,
          pAName,
          pBName,
          pAAvatar,
          pBAvatar,
          pAPhone,
          pBPhone,
          pARole,
          pBRole,
          productId,
          productTitle,
          productPrice,
          productImage,
          nowIso,
          encKey,
          nowIso,
          nowIso
        )
        .run();
    } else {
      await ensureConversationEncryptionKey(db, existing);
      await db
        .prepare(
          `UPDATE cliptok_conversations
           SET participant_a_name = CASE WHEN ? != '' THEN ? ELSE participant_a_name END,
               participant_b_name = CASE WHEN ? != '' THEN ? ELSE participant_b_name END,
               participant_a_avatar = CASE WHEN ? != '' THEN ? ELSE participant_a_avatar END,
               participant_b_avatar = CASE WHEN ? != '' THEN ? ELSE participant_b_avatar END,
               participant_a_phone = CASE WHEN ? != '' THEN ? ELSE participant_a_phone END,
               participant_b_phone = CASE WHEN ? != '' THEN ? ELSE participant_b_phone END,
               product_id = CASE WHEN ? != '' THEN ? ELSE product_id END,
               product_title = CASE WHEN ? != '' THEN ? ELSE product_title END,
               product_price = CASE WHEN ? != '' THEN ? ELSE product_price END,
               product_image = CASE WHEN ? != '' THEN ? ELSE product_image END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(
          pAName, pAName,
          pBName, pBName,
          pAAvatar, pAAvatar,
          pBAvatar, pBAvatar,
          pAPhone, pAPhone,
          pBPhone, pBPhone,
          productId, productId,
          productTitle, productTitle,
          productPrice, productPrice,
          productImage, productImage,
          convId
        )
        .run();
    }

    const fresh = await db
      .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first();

    return jsonResponse(
      {
        success: true,
        conversation: formatConversationForActor(fresh, actor.userId, identitiesMap, true),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 5A. UPLOAD MULTIPART SÉCURISÉ (VOCAL CHIFFRÉ AES-GCM, VIDÉO <= 60s, PDF/WORD/DOCS, IMAGE)
  // --------------------------------------------------------------------------
  const uploadMatch = path.match(/^\/api\/cliptok\/conversations\/([^/]+)\/upload$/);
  if (uploadMatch && method === 'POST') {
    const convId = decodeURIComponent(uploadMatch[1]);
    if (!bucket) return errorResponse('Stockage de fichiers indisponible.', 503, origin);

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return errorResponse('Formulaire multipart invalide.', 400, origin);
    }

    const bodyUserId = String(formData.get('userId') || '').trim();
    const actor = await resolveClipTokActor(request, url, ctx, bodyUserId);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const conv = await db
      .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first()
      .catch(() => null);
    if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
    if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
      return errorResponse('Accès refusé à cette discussion.', 403, origin);
    }

    const fileEntry = formData.get('file');
    if (!fileEntry || typeof fileEntry === 'string') {
      return errorResponse('Aucun fichier reçu.', 400, origin);
    }
    const fileBlob = fileEntry as File;
    const rawBytes = new Uint8Array(await fileBlob.arrayBuffer());

    const kind = String(formData.get('kind') || 'document').trim().toLowerCase();
    const textBody = String(formData.get('body') || '').trim().slice(0, 4000);
    const originalName = sanitizeAttachmentFileName(String(formData.get('originalName') || fileBlob.name || 'fichier'));
    const declaredMime = String(fileBlob.type || formData.get('originalMime') || 'application/octet-stream');
    const originalMime = String(formData.get('originalMime') || declaredMime);
    const durationSec = Math.max(0, Number(formData.get('durationSec') || 0));
    const isEncrypted = String(formData.get('isEncrypted') || '0') === '1';
    const encryptionIv = String(formData.get('encryptionIv') || '').trim().slice(0, 64);
    const rawWaveform = String(formData.get('waveform') || '').trim().slice(0, 600);

    const validation = validateClipTokAttachment({
      bytes: rawBytes,
      kind,
      fileName: originalName,
      declaredMime,
      durationSec,
      isEncrypted,
      encryptionIv,
      originalMime,
    });

    if (!validation.valid || !validation.resolvedKind) {
      return errorResponse(validation.error || 'Fichier bloqué par sécurité.', 400, origin);
    }

    // Contrôle strict du quota de stockage StudyCloud
    if (ctx.checkStorageQuota) {
      const textBytes = new TextEncoder().encode(textBody + originalName + rawWaveform).byteLength;
      const incomingBytes = rawBytes.byteLength + textBytes + 256;
      const quota = await ctx.checkStorageQuota(actor.userId, incomingBytes);
      if (!quota.allowed) {
        return jsonResponse(
          {
            success: false,
            code: 'STORAGE_LIMIT_EXCEEDED',
            isStorageLimitExceeded: true,
            error: quota.error || "Votre espace de stockage StudyCloud est plein. Libérez de l'espace ou augmentez votre forfait.",
          },
          413,
          origin
        );
      }
    }

    const msgId = `ctm_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const resolvedKind = validation.resolvedKind;
    const safeExt = validation.ext || 'bin';
    const storedKey =
      resolvedKind === 'voice'
        ? `cliptok-media/${convId}/voice_${actor.userId}_${msgId}.${safeExt}`
        : `cliptok-media/${convId}/${msgId}.${safeExt}`;

    await bucket.put(storedKey, rawBytes, {
      httpMetadata: {
        contentType: isEncrypted && resolvedKind === 'voice' ? 'application/octet-stream' : validation.mimeType || 'application/octet-stream',
      },
      customMetadata: {
        ownerUserId: actor.userId,
        conversationId: convId,
        originalName,
        originalMime: validation.mimeType || originalMime,
        encrypted: isEncrypted && resolvedKind === 'voice' ? '1' : '0',
        iv: isEncrypted && resolvedKind === 'voice' ? encryptionIv : '',
      },
    });

    const mediaUrl = `${WORKER_PUBLIC_BASE_URL}/api/cliptok/media/${encodeURIComponent(storedKey)}`;
    const isImage = resolvedKind === 'image';
    const isA = String(conv.participant_a) === actor.userId;
    const isSelf = String(conv.participant_a) === String(conv.participant_b);
    const receiverId = isA ? String(conv.participant_b) : String(conv.participant_a);
    const nowIso = new Date().toISOString();

    // S'assurer que la conversation dispose d'une clé de chiffrement
    await ensureConversationEncryptionKey(db, conv);

    await db
      .prepare(
        `INSERT INTO cliptok_messages (
          id, conversation_id, sender_id, sender_name, receiver_id,
          body, message_type, image_key, image_url,
          attachment_key, attachment_url, attachment_name, attachment_mime, attachment_size,
          audio_duration_sec, audio_waveform, is_encrypted, encryption_iv, owner_user_id,
          product_id, product_title, product_price, product_image,
          is_read, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', ?, ?)`
      )
      .bind(
        msgId,
        convId,
        actor.userId,
        actor.userName,
        receiverId,
        textBody,
        resolvedKind,
        isImage ? storedKey : '',
        isImage ? mediaUrl : '',
        isImage ? '' : storedKey,
        isImage ? '' : mediaUrl,
        originalName,
        validation.mimeType || originalMime,
        rawBytes.byteLength,
        durationSec,
        rawWaveform,
        isEncrypted && resolvedKind === 'voice' ? 1 : 0,
        isEncrypted && resolvedKind === 'voice' ? encryptionIv : '',
        actor.userId,
        isSelf ? 1 : 0,
        nowIso
      )
      .run();

    const preview =
      resolvedKind === 'voice'
        ? `🎤 Message vocal (${formatDurationLabel(durationSec)})`
        : resolvedKind === 'video'
        ? `🎬 Vidéo (${formatDurationLabel(durationSec)})`
        : resolvedKind === 'document'
        ? `📄 ${originalName.slice(0, 60)}`
        : textBody
        ? textBody.slice(0, 140)
        : '📷 Photo';

    const unreadUpdateSql = isSelf
      ? 'unread_a = 0, unread_b = 0'
      : isA
      ? 'unread_b = COALESCE(unread_b, 0) + 1'
      : 'unread_a = COALESCE(unread_a, 0) + 1';

    await db
      .prepare(
        `UPDATE cliptok_conversations
         SET last_message_text = ?,
             last_message_type = ?,
             last_message_sender_id = ?,
             last_message_at = ?,
             ${unreadUpdateSql},
             updated_at = ?
         WHERE id = ?`
      )
      .bind(preview, resolvedKind, actor.userId, nowIso, nowIso, convId)
      .run();

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse(
      {
        success: true,
        message: {
          id: msgId,
          conversation_id: convId,
          sender_id: actor.userId,
          sender_name: actor.userName,
          receiver_id: receiverId,
          body: textBody,
          message_type: resolvedKind,
          image_key: isImage ? storedKey : '',
          image_url: isImage ? mediaUrl : '',
          attachment_key: isImage ? '' : storedKey,
          attachment_url: isImage ? '' : mediaUrl,
          attachment_name: originalName,
          attachment_mime: validation.mimeType || originalMime,
          attachment_size: rawBytes.byteLength,
          audio_duration_sec: durationSec,
          audio_waveform: rawWaveform,
          is_encrypted: isEncrypted && resolvedKind === 'voice' ? 1 : 0,
          encryption_iv: isEncrypted && resolvedKind === 'voice' ? encryptionIv : '',
          owner_user_id: actor.userId,
          product_id: '',
          product_title: '',
          product_price: '',
          product_image: '',
          is_read: isSelf ? 1 : 0,
          created_at: nowIso,
        },
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 5B. MESSAGES D'UNE CONVERSATION (GET + MARK AS READ) / ENVOI JSON (POST)
  // --------------------------------------------------------------------------
  const msgMatch = path.match(/^\/api\/cliptok\/conversations\/([^/]+)\/messages$/);
  if (msgMatch) {
    const convId = decodeURIComponent(msgMatch[1]);

    if (method === 'GET') {
      const actor = await resolveClipTokActor(request, url, ctx);
      if (!actor) return errorResponse('Connexion requise.', 401, origin);

      const conv = await db
        .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
        .bind(convId)
        .first()
        .catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
      if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
        return errorResponse('Accès refusé à cette discussion.', 403, origin);
      }

      const encKey = await ensureConversationEncryptionKey(db, conv);
      const peerId = String(conv.participant_a) === actor.userId ? String(conv.participant_b) : String(conv.participant_a);
      const identitiesMap = await resolveBestIdentitiesMap(db, [peerId]);

      const isA = String(conv.participant_a) === actor.userId;
      await db
        .prepare('UPDATE cliptok_messages SET is_read = 1 WHERE conversation_id = ? AND receiver_id = ? AND is_read = 0')
        .bind(convId, actor.userId)
        .run()
        .catch(() => {});
      await db
        .prepare(
          isA
            ? 'UPDATE cliptok_conversations SET unread_a = 0 WHERE id = ?'
            : 'UPDATE cliptok_conversations SET unread_b = 0 WHERE id = ?'
        )
        .bind(convId)
        .run()
        .catch(() => {});

      const msgsRes = await db
        .prepare(
          `SELECT * FROM cliptok_messages
           WHERE conversation_id = ?
           ORDER BY datetime(created_at) ASC, rowid ASC
           LIMIT 250`
        )
        .bind(convId)
        .all()
        .catch(() => ({ results: [] }));

      return jsonResponse(
        {
          success: true,
          conversation: formatConversationForActor(
            { ...conv, encryption_key: encKey, ...(isA ? { unread_a: 0 } : { unread_b: 0 }) },
            actor.userId,
            identitiesMap,
            true
          ),
          messages: msgsRes.results || [],
        },
        200,
        origin
      );
    }

    if (method === 'POST') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return errorResponse('Corps JSON invalide', 400, origin);
      }

      const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
      if (!actor) return errorResponse('Connexion requise.', 401, origin);

      const conv = await db
        .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
        .bind(convId)
        .first()
        .catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
      if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
        return errorResponse('Accès refusé à cette discussion.', 403, origin);
      }

      const textBody = String(body?.body || '').trim().slice(0, 4000);
      const imageBase64 = String(body?.imageBase64 || '').trim();
      const imageName = String(body?.imageName || '').trim();
      const productId = String(body?.productId || '').trim();
      const productTitle = String(body?.productTitle || '').trim().slice(0, 180);
      const productPrice = String(body?.productPrice || '').trim().slice(0, 60);
      const productImage = String(body?.productImage || '').trim().slice(0, 500);

      if (!textBody && !imageBase64 && !productTitle) {
        return errorResponse('Votre message ne peut pas être vide.', 400, origin);
      }

      const msgId = `ctm_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      let imageKey = '';
      let imageUrl = '';
      let messageType: 'text' | 'image' | 'product' = 'text';
      let decodedImage: { bytes: Uint8Array; mimeType: string; ext?: string } | null = null;

      if (imageBase64) {
        if (!bucket) return errorResponse('Stockage images indisponible.', 503, origin);
        const decoded = decodeBase64DataUrl(imageBase64);
        if (!decoded) return errorResponse('Format image invalide.', 400, origin);
        const validation = validateClipTokImage(decoded.bytes, decoded.mimeType, imageName);
        if (!validation.valid) {
          return errorResponse(validation.error || 'Image refusée.', 400, origin);
        }
        decodedImage = { bytes: decoded.bytes, mimeType: validation.mimeType || 'image/jpeg', ext: validation.ext };
      }

      if (ctx.checkStorageQuota) {
        const textBytes = new TextEncoder().encode(textBody + productTitle + productImage).byteLength;
        const incomingBytes = textBytes + (decodedImage ? decodedImage.bytes.byteLength : 0) + 160;
        const quota = await ctx.checkStorageQuota(actor.userId, incomingBytes);
        if (!quota.allowed) {
          return jsonResponse(
            {
              success: false,
              code: 'STORAGE_LIMIT_EXCEEDED',
              isStorageLimitExceeded: true,
              error: quota.error || "Votre espace de stockage StudyCloud est plein. Libérez de l'espace ou augmentez votre forfait.",
            },
            413,
            origin
          );
        }
      }

      if (decodedImage) {
        imageKey = `cliptok-media/${convId}/${msgId}.${decodedImage.ext || 'jpg'}`;
        await bucket.put(imageKey, decodedImage.bytes, {
          httpMetadata: { contentType: decodedImage.mimeType },
        });
        imageUrl = `${WORKER_PUBLIC_BASE_URL}/api/cliptok/media/${encodeURIComponent(imageKey)}`;
        messageType = 'image';
      } else if (productTitle) {
        messageType = 'product';
      }

      const isA = String(conv.participant_a) === actor.userId;
      const isSelf = String(conv.participant_a) === String(conv.participant_b);
      const receiverId = isA ? String(conv.participant_b) : String(conv.participant_a);
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO cliptok_messages (
            id, conversation_id, sender_id, sender_name, receiver_id,
            body, message_type, image_key, image_url,
            owner_user_id,
            product_id, product_title, product_price, product_image,
            is_read, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          msgId,
          convId,
          actor.userId,
          actor.userName,
          receiverId,
          textBody,
          messageType,
          imageKey,
          imageUrl,
          actor.userId,
          productId,
          productTitle,
          productPrice,
          productImage,
          isSelf ? 1 : 0,
          nowIso
        )
        .run();

      const preview = textBody
        ? textBody.slice(0, 140)
        : messageType === 'image'
        ? '📷 Photo'
        : `🛍️ ${productTitle}`;

      const unreadUpdateSql = isSelf
        ? 'unread_a = 0, unread_b = 0'
        : isA
        ? 'unread_b = COALESCE(unread_b, 0) + 1'
        : 'unread_a = COALESCE(unread_a, 0) + 1';

      await db
        .prepare(
          `UPDATE cliptok_conversations
           SET last_message_text = ?,
               last_message_type = ?,
               last_message_sender_id = ?,
               last_message_at = ?,
               ${unreadUpdateSql},
               updated_at = ?
           WHERE id = ?`
        )
        .bind(preview, messageType, actor.userId, nowIso, nowIso, convId)
        .run();

      if (ctx.recalculateUserStorage) {
        const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
        if (ctx.waitUntil) ctx.waitUntil(p);
      }

      return jsonResponse(
        {
          success: true,
          message: {
            id: msgId,
            conversation_id: convId,
            sender_id: actor.userId,
            sender_name: actor.userName,
            receiver_id: receiverId,
            body: textBody,
            message_type: messageType,
            image_key: imageKey,
            image_url: imageUrl,
            owner_user_id: actor.userId,
            product_id: productId,
            product_title: productTitle,
            product_price: productPrice,
            product_image: productImage,
            is_read: isSelf ? 1 : 0,
            created_at: nowIso,
          },
        },
        200,
        origin
      );
    }
  }

  // --------------------------------------------------------------------------
  // 6. BASCULER UNE DISCUSSION EN FAVORI
  // --------------------------------------------------------------------------
  const favMatch = path.match(/^\/api\/cliptok\/conversations\/([^/]+)\/favorite$/);
  if (favMatch && method === 'POST') {
    const convId = decodeURIComponent(favMatch[1]);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const conv = await db
      .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first()
      .catch(() => null);
    if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
    if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
      return errorResponse('Accès refusé.', 403, origin);
    }

    const isA = String(conv.participant_a) === actor.userId;
    const nextFav = (isA ? Number(conv.favorite_a || 0) : Number(conv.favorite_b || 0)) === 1 ? 0 : 1;

    await db
      .prepare(
        isA
          ? 'UPDATE cliptok_conversations SET favorite_a = ? WHERE id = ?'
          : 'UPDATE cliptok_conversations SET favorite_b = ? WHERE id = ?'
      )
      .bind(nextFav, convId)
      .run();

    return jsonResponse({ success: true, isFavorite: nextFav === 1 }, 200, origin);
  }

  return null;
}
