/**
 * StudyCloud — Module Messagerie ClipTok Business (Clients <-> Boutiques & Contacts)
 * - Chiffrement AES-256-GCM en arrière-plan (textes, vocaux, images, vidéos <= 60s, documents PDF/Word/Excel/PPT/TXT)
 * - Facturation stockage StudyCloud complète (R2 + D1) liée au compte de l'expéditeur (toujours enregistré/facturé)
 *   ET au compte du destinataire au moment du téléchargement (auto pour textes & vocaux < 2 min, manuel pour fichiers & vocaux >= 2 min)
 * - Accusés de réception en direct : 1 trait (hors ligne), 2 traits (en ligne/reçu), 3 traits bleus (vu/lu)
 * - Réactions emojis, épinglage, réponse citée, suppression (pour moi / pour tous) & transfert instantané sans re-téléchargement.
 */

import {
  executeDelmasShoppingTool,
  type DelmasToolName,
} from './cliptokDelmasSearch';
import { checkUserAppAccess } from './paystackBilling';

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
const MAX_CLIPTOK_IMAGE_BYTES = 10 * 1024 * 1024; // 10 Mo max
const MAX_CLIPTOK_VOICE_BYTES = 12 * 1024 * 1024; // 12 Mo max
const MAX_CLIPTOK_VIDEO_BYTES = 28 * 1024 * 1024; // 28 Mo max (chiffré inclus)
const MAX_CLIPTOK_DOC_BYTES = 22 * 1024 * 1024; // 22 Mo max
const MAX_CLIPTOK_VIDEO_DURATION_SEC = 60;
const MAX_CLIPTOK_VOICE_DURATION_SEC = 360;
const AUTO_DOWNLOAD_VOICE_LIMIT_SEC = 120; // < 2 min auto-téléchargé, >= 2 min téléchargement manuel
const ONLINE_WINDOW_MS = 35_000;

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
  return raw.slice(0, 120) || `fichier.${fallbackExt}`;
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
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return 'Exécutable Windows (.exe/.dll) bloqué par sécurité.';
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    return 'Binaire exécutable Linux (ELF) bloqué par sécurité.';
  }
  if (
    (bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
    ((bytes[0] === 0xce || bytes[0] === 0xcf) && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
    (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe)
  ) {
    return 'Application macOS / binaire Java bloqué par sécurité.';
  }
  if (bytes[0] === 0x64 && bytes[1] === 0x65 && bytes[2] === 0x78 && bytes[3] === 0x0a) {
    return 'Application Android (.apk/.dex) bloquée par sécurité.';
  }
  if (bytes[0] === 0x23 && bytes[1] === 0x21) {
    return 'Script exécutable bloqué par sécurité.';
  }
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) {
    return 'Archive compressée (.rar) bloquée par sécurité.';
  }
  if (bytes.length >= 6 && bytes[0] === 0x37 && bytes[1] === 0x7a && bytes[2] === 0xbc && bytes[3] === 0xaf && bytes[4] === 0x27 && bytes[5] === 0x1c) {
    return 'Archive compressée (.7z) bloquée par sécurité.';
  }
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return 'Archive compressée (.gz) bloquée par sécurité.';
  }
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
  if (!bytes || bytes.byteLength === 0) return { valid: false, error: 'Image vide ou invalide.' };
  if (bytes.byteLength > MAX_CLIPTOK_IMAGE_BYTES) return { valid: false, error: 'Image trop volumineuse (10 Mo maximum).' };
  const lowerMime = String(declaredMime || '').toLowerCase().trim();
  const lowerName = String(fileName || '').toLowerCase().trim();
  if (lowerMime.includes('svg') || lowerName.endsWith('.svg') || lowerMime.includes('html')) {
    return { valid: false, error: 'Seules les images JPG, PNG, WEBP ou GIF sont autorisées.' };
  }
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  const isGif = bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;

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
  if (!bytes || bytes.byteLength === 0) return { valid: false, error: 'Fichier vide ou invalide.' };

  const ext = getFileExtension(fileName);
  const cleanOrigMime = String(originalMime || declaredMime || 'application/octet-stream').toLowerCase().trim();

  // Bloquer strictement toute extension dangereuse même si le flux est chiffré
  if (kind !== 'voice' && ext && BLOCKED_DANGEROUS_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Type de fichier bloqué (.${ext.toUpperCase()}) : les logiciels, applications, scripts et archives ne sont pas autorisés sur ClipTok.`,
    };
  }

  // 1. Vocaux (chiffrés AES-256-GCM ou fallback audio)
  if (kind === 'voice') {
    if (bytes.byteLength > MAX_CLIPTOK_VOICE_BYTES) return { valid: false, error: 'Message vocal trop volumineux (12 Mo maximum).' };
    if (durationSec > MAX_CLIPTOK_VOICE_DURATION_SEC) return { valid: false, error: 'Message vocal limité à 6 minutes maximum.' };
    const isSafeAudioMime =
      cleanOrigMime.startsWith('audio/webm') ||
      cleanOrigMime.startsWith('audio/mp4') ||
      cleanOrigMime.startsWith('audio/ogg') ||
      cleanOrigMime.startsWith('audio/mpeg') ||
      cleanOrigMime.startsWith('audio/wav') ||
      cleanOrigMime.startsWith('audio/aac') ||
      cleanOrigMime.startsWith('audio/x-m4a');
    if (!isSafeAudioMime) return { valid: false, error: 'Format audio vocal non supporté.' };
    if (isEncrypted) {
      if (!encryptionIv || encryptionIv.length < 12 || encryptionIv.length > 64) {
        return { valid: false, error: 'Paramètres de chiffrement vocal invalides.' };
      }
      return { valid: true, resolvedKind: 'voice', mimeType: cleanOrigMime, ext: 'enc' };
    }
    const danger = hasDangerousMagicBytes(bytes);
    if (danger) return { valid: false, error: danger };
    return { valid: true, resolvedKind: 'voice', mimeType: cleanOrigMime, ext: 'webm' };
  }

  // 2. Fichiers chiffrés côté client (image, vidéo <= 60s, document PDF/Word/Excel/PPT/TXT)
  if (isEncrypted) {
    if (!encryptionIv || encryptionIv.length < 12 || encryptionIv.length > 64) {
      return { valid: false, error: 'Paramètres de chiffrement invalides.' };
    }
    if (kind === 'image' || ALLOWED_IMAGE_EXTENSIONS.has(ext) || cleanOrigMime.startsWith('image/')) {
      if (cleanOrigMime.includes('svg') || ext === 'svg') {
        return { valid: false, error: 'Images SVG bloquées par sécurité.' };
      }
      if (bytes.byteLength > MAX_CLIPTOK_IMAGE_BYTES) return { valid: false, error: 'Image trop volumineuse (10 Mo max).' };
      return { valid: true, resolvedKind: 'image', mimeType: cleanOrigMime.startsWith('image/') ? cleanOrigMime : 'image/jpeg', ext: 'enc' };
    }
    if (kind === 'video' || ALLOWED_VIDEO_EXTENSIONS.has(ext) || cleanOrigMime.startsWith('video/')) {
      if (!ALLOWED_VIDEO_EXTENSIONS.has(ext) && !['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'].includes(cleanOrigMime)) {
        return { valid: false, error: 'Format vidéo refusé. Utilisez MP4, MOV ou WebM (max 60 secondes).' };
      }
      if (bytes.byteLength > MAX_CLIPTOK_VIDEO_BYTES) return { valid: false, error: 'Vidéo trop lourde (25 Mo maximum sur ClipTok).' };
      if (durationSec > MAX_CLIPTOK_VIDEO_DURATION_SEC + 0.5) {
        return { valid: false, error: `Vidéo trop longue (${Math.round(durationSec)}s) : maximum 60 secondes autorisées.` };
      }
      return { valid: true, resolvedKind: 'video', mimeType: cleanOrigMime.startsWith('video/') ? cleanOrigMime : 'video/mp4', ext: 'enc' };
    }
    if (ALLOWED_DOC_EXTENSIONS.has(ext)) {
      if (bytes.byteLength > MAX_CLIPTOK_DOC_BYTES) return { valid: false, error: 'Document trop lourd (20 Mo maximum sur ClipTok).' };
      const mimeByExt: Record<string, string> = {
        pdf: 'application/pdf',
        doc: 'application/msword',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xls: 'application/vnd.ms-excel',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ppt: 'application/vnd.ms-powerpoint',
        pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        odt: 'application/vnd.oasis.opendocument.text',
        ods: 'application/vnd.oasis.opendocument.spreadsheet',
        odp: 'application/vnd.oasis.opendocument.presentation',
        txt: 'text/plain; charset=utf-8',
        csv: 'text/csv; charset=utf-8',
        rtf: 'application/rtf',
        md: 'text/markdown; charset=utf-8',
      };
      return { valid: true, resolvedKind: 'document', mimeType: mimeByExt[ext] || cleanOrigMime, ext: 'enc' };
    }
    return {
      valid: false,
      error: 'Format de fichier non autorisé sur ClipTok. Seuls les images, vidéos (≤ 60s), PDF et documents (Word, Excel, PowerPoint, texte) sont acceptés.',
    };
  }

  // 3. Fichiers non chiffrés : contrôle strict par Magic Numbers
  const magicDanger = hasDangerousMagicBytes(bytes);
  if (magicDanger) return { valid: false, error: magicDanger };

  const isPkZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (isPkZip && !OFFICE_ZIP_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: 'Les archives compressées (.zip, .apk, .jar...) sont bloquées sur ClipTok. Seuls les documents Word, Excel, PowerPoint, PDF, images et vidéos (≤ 60s) sont autorisés.',
    };
  }

  if (kind === 'image' || ALLOWED_IMAGE_EXTENSIONS.has(ext) || cleanOrigMime.startsWith('image/')) {
    const imgCheck = validateClipTokImage(bytes, cleanOrigMime, fileName);
    if (!imgCheck.valid) return { valid: false, error: imgCheck.error };
    return { valid: true, resolvedKind: 'image', mimeType: imgCheck.mimeType, ext: imgCheck.ext };
  }

  if (kind === 'video' || ALLOWED_VIDEO_EXTENSIONS.has(ext) || cleanOrigMime.startsWith('video/')) {
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext) && !['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'].includes(cleanOrigMime)) {
      return { valid: false, error: 'Format vidéo refusé. Utilisez MP4, MOV ou WebM (max 60 secondes).' };
    }
    if (bytes.byteLength > MAX_CLIPTOK_VIDEO_BYTES) return { valid: false, error: 'Vidéo trop lourde (25 Mo maximum sur ClipTok).' };
    if (durationSec > MAX_CLIPTOK_VIDEO_DURATION_SEC + 0.5) {
      return { valid: false, error: `Vidéo trop longue (${Math.round(durationSec)}s) : la durée maximale autorisée sur ClipTok est de 60 secondes.` };
    }
    const isMp4Box = bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    const isWebm = bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    if (!isMp4Box && !isWebm) {
      return { valid: false, error: 'Signature vidéo invalide : seules les vraies vidéos MP4, MOV et WebM sont acceptées.' };
    }
    return {
      valid: true,
      resolvedKind: 'video',
      mimeType: isWebm ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4',
      ext: isWebm ? 'webm' : ext === 'mov' ? 'mov' : 'mp4',
    };
  }

  if (ALLOWED_DOC_EXTENSIONS.has(ext)) {
    if (bytes.byteLength > MAX_CLIPTOK_DOC_BYTES) return { valid: false, error: 'Document trop lourd (20 Mo maximum sur ClipTok).' };
    if (ext === 'pdf') {
      const isPdf = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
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
      const isOle = bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
      if (!isOle) return { valid: false, error: `Document .${ext.toUpperCase()} invalide refusé.` };
      const mimeByOle: Record<string, string> = {
        doc: 'application/msword',
        xls: 'application/vnd.ms-excel',
        ppt: 'application/vnd.ms-powerpoint',
      };
      return { valid: true, resolvedKind: 'document', mimeType: mimeByOle[ext] || 'application/octet-stream', ext };
    }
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
    // Colonne déjà présente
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
        media_key TEXT DEFAULT '',
        owner_user_id TEXT DEFAULT '',
        preview_data_url TEXT DEFAULT '',
        page_count INTEGER DEFAULT 0,
        reply_to_id TEXT DEFAULT '',
        reply_to_json TEXT DEFAULT '',
        reactions_json TEXT DEFAULT '{}',
        is_pinned INTEGER DEFAULT 0,
        pinned_at TEXT DEFAULT '',
        pinned_by TEXT DEFAULT '',
        is_delivered INTEGER DEFAULT 0,
        delivered_at TEXT DEFAULT '',
        is_read INTEGER DEFAULT 0,
        read_at TEXT DEFAULT '',
        downloaded_by_receiver INTEGER DEFAULT 0,
        deleted_for_all INTEGER DEFAULT 0,
        deleted_for_a INTEGER DEFAULT 0,
        deleted_for_b INTEGER DEFAULT 0,
        forwarded_from_id TEXT DEFAULT '',
        product_id TEXT DEFAULT '',
        product_title TEXT DEFAULT '',
        product_price TEXT DEFAULT '',
        product_image TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  // Table présence temps réel (pour 1 trait hors ligne / 2 traits connecté / 3 traits bleus lu)
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_presence (
        user_id TEXT PRIMARY KEY,
        last_seen_at TEXT NOT NULL,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  // Table de facturation stockage par utilisateur (R2 + D1) :
  // - Expéditeur facturé dès l'envoi (toujours téléchargé/enregistré chez lui)
  // - Destinataire facturé dès qu'il télécharge (auto pour texte & vocal < 2 min, manuel pour fichiers & vocaux >= 2 min)
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_user_storage_entries (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        r2_key TEXT DEFAULT '',
        r2_bytes INTEGER DEFAULT 0,
        d1_bytes INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_delmas_conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT DEFAULT 'Nouvelle discussion',
        language TEXT DEFAULT 'fr',
        is_pinned INTEGER DEFAULT 0,
        last_message_preview TEXT DEFAULT '',
        message_count INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_delmas_messages (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        conversation_id TEXT DEFAULT '',
        sender TEXT NOT NULL,
        content TEXT DEFAULT '',
        attachments_json TEXT DEFAULT '[]',
        products_json TEXT DEFAULT '[]',
        shops_json TEXT DEFAULT '[]',
        tokens INTEGER DEFAULT 0,
        credits REAL DEFAULT 0,
        model_used TEXT DEFAULT '',
        language TEXT DEFAULT 'fr',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_delmas_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        conversation_id TEXT DEFAULT '',
        file_name TEXT NOT NULL,
        file_type TEXT DEFAULT 'document',
        mime_type TEXT DEFAULT '',
        size_bytes INTEGER DEFAULT 0,
        r2_key TEXT DEFAULT '',
        file_url TEXT DEFAULT '',
        extracted_text TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  // Migrations additives sûres pour bases existantes
  const msgAlters = [
    "ALTER TABLE cliptok_conversations ADD COLUMN encryption_key TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN attachment_key TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN attachment_url TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN attachment_name TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN attachment_mime TEXT DEFAULT ''",
    'ALTER TABLE cliptok_messages ADD COLUMN attachment_size INTEGER DEFAULT 0',
    'ALTER TABLE cliptok_messages ADD COLUMN audio_duration_sec REAL DEFAULT 0',
    "ALTER TABLE cliptok_messages ADD COLUMN audio_waveform TEXT DEFAULT ''",
    'ALTER TABLE cliptok_messages ADD COLUMN is_encrypted INTEGER DEFAULT 0',
    "ALTER TABLE cliptok_messages ADD COLUMN encryption_iv TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN media_key TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN owner_user_id TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN preview_data_url TEXT DEFAULT ''",
    'ALTER TABLE cliptok_messages ADD COLUMN page_count INTEGER DEFAULT 0',
    "ALTER TABLE cliptok_messages ADD COLUMN reply_to_id TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN reply_to_json TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN reactions_json TEXT DEFAULT '{}'",
    'ALTER TABLE cliptok_messages ADD COLUMN is_pinned INTEGER DEFAULT 0',
    "ALTER TABLE cliptok_messages ADD COLUMN pinned_at TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN pinned_by TEXT DEFAULT ''",
    'ALTER TABLE cliptok_messages ADD COLUMN is_delivered INTEGER DEFAULT 0',
    "ALTER TABLE cliptok_messages ADD COLUMN delivered_at TEXT DEFAULT ''",
    "ALTER TABLE cliptok_messages ADD COLUMN read_at TEXT DEFAULT ''",
    'ALTER TABLE cliptok_messages ADD COLUMN downloaded_by_receiver INTEGER DEFAULT 0',
    'ALTER TABLE cliptok_messages ADD COLUMN deleted_for_all INTEGER DEFAULT 0',
    'ALTER TABLE cliptok_messages ADD COLUMN deleted_for_a INTEGER DEFAULT 0',
    'ALTER TABLE cliptok_messages ADD COLUMN deleted_for_b INTEGER DEFAULT 0',
    "ALTER TABLE cliptok_messages ADD COLUMN forwarded_from_id TEXT DEFAULT ''",
    "ALTER TABLE cliptok_delmas_messages ADD COLUMN conversation_id TEXT DEFAULT ''",
    "ALTER TABLE cliptok_delmas_files ADD COLUMN conversation_id TEXT DEFAULT ''",
  ];
  for (const sql of msgAlters) await safeAlter(db, sql);

  await db.prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_conv_a ON cliptok_conversations(participant_a, last_message_at)').run().catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_conv_b ON cliptok_conversations(participant_b, last_message_at)').run().catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_msg_conv ON cliptok_messages(conversation_id, created_at)').run().catch(() => {});
  await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_cliptok_storage_user_msg ON cliptok_user_storage_entries(user_id, message_id)').run().catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_storage_user ON cliptok_user_storage_entries(user_id)').run().catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_delmas_conv_user ON cliptok_delmas_conversations(user_id, is_pinned, updated_at)').run().catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_delmas_msg_conv ON cliptok_delmas_messages(user_id, conversation_id, created_at)').run().catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_delmas_file_conv ON cliptok_delmas_files(user_id, conversation_id, created_at)').run().catch(() => {});

  cliptokSchemaReady = true;
}

async function touchUserPresenceAndMarkDelivered(db: any, userId: string): Promise<void> {
  if (!db || !userId) return;
  const nowIso = new Date().toISOString();
  await Promise.all([
    db
      .prepare(
        `INSERT INTO cliptok_presence (user_id, last_seen_at, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET last_seen_at = excluded.last_seen_at, updated_at = excluded.updated_at`
      )
      .bind(userId, nowIso, nowIso)
      .run()
      .catch(() => {}),
    db
      .prepare(
        `UPDATE cliptok_messages
         SET is_delivered = 1, delivered_at = CASE WHEN COALESCE(delivered_at, '') = '' THEN ? ELSE delivered_at END
         WHERE receiver_id = ? AND COALESCE(is_delivered, 0) = 0`
      )
      .bind(nowIso, userId)
      .run()
      .catch(() => {}),
  ]);
}

async function getOnlineUsersSet(db: any, userIds: string[]): Promise<Set<string>> {
  const online = new Set<string>();
  const uniq = Array.from(new Set(userIds.map((x) => String(x || '').trim()).filter(Boolean)));
  if (!db || uniq.length === 0) return online;
  const placeholders = uniq.map(() => '?').join(',');
  const res = await db
    .prepare(`SELECT user_id, last_seen_at FROM cliptok_presence WHERE user_id IN (${placeholders})`)
    .bind(...uniq)
    .all()
    .catch(() => ({ results: [] }));
  const nowMs = Date.now();
  for (const row of res.results || []) {
    const ts = new Date(String(row.last_seen_at || '')).getTime();
    if (!Number.isNaN(ts) && nowMs - ts <= ONLINE_WINDOW_MS) {
      online.add(String(row.user_id));
    }
  }
  return online;
}

async function recordUserStorageEntry(
  db: any,
  entry: {
    userId: string;
    messageId: string;
    conversationId: string;
    role: 'sender' | 'receiver';
    r2Key?: string;
    r2Bytes?: number;
    d1Bytes?: number;
  }
): Promise<boolean> {
  if (!db || !entry.userId || !entry.messageId) return false;
  const id = `cts_${entry.userId}_${entry.messageId}`;
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO cliptok_user_storage_entries
       (id, user_id, message_id, conversation_id, role, r2_key, r2_bytes, d1_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
    )
    .bind(
      id,
      entry.userId,
      entry.messageId,
      entry.conversationId,
      entry.role,
      String(entry.r2Key || ''),
      Math.max(0, Math.round(Number(entry.r2Bytes || 0))),
      Math.max(160, Math.round(Number(entry.d1Bytes || 160)))
    )
    .run()
    .catch(() => null);
  return Boolean(res?.meta?.changes && Number(res.meta.changes) > 0);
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

function isGenericPlaceholderName(name: string): boolean {
  const n = String(name || '').trim().toLowerCase();
  return !n || n === 'client studycloud' || n === 'contact studycloud' || n === 'utilisateur studycloud';
}

function emailToFallbackName(email?: string): string {
  const raw = String(email || '').trim();
  if (!raw || !raw.includes('@')) return '';
  return raw.split('@')[0].replace(/[._-]+/g, ' ').trim();
}

async function resolveBestIdentitiesMap(db: any, rawIds: string[]): Promise<Map<string, ResolvedIdentity>> {
  const result = new Map<string, ResolvedIdentity>();
  const uniqueIds = Array.from(new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (!db || uniqueIds.length === 0) return result;

  const placeholders = uniqueIds.map(() => '?').join(',');
  const [usersRes, shopRes, storesRes] = await Promise.all([
    db
      .prepare(`SELECT id, name, email, avatar_url, phone FROM users WHERE id IN (${placeholders})`)
      .bind(...uniqueIds)
      .all()
      .catch(async () =>
        db
          .prepare(`SELECT id, name, email, avatar_url FROM users WHERE id IN (${placeholders})`)
          .bind(...uniqueIds)
          .all()
          .catch(() => ({ results: [] }))
      ),
    db
      .prepare(
        `SELECT user_id, shop_name, shop_avatar_url, shop_phone, shop_whatsapp, active_store_id FROM shop_profiles WHERE user_id IN (${placeholders})`
      )
      .bind(...uniqueIds)
      .all()
      .catch(async () =>
        db
          .prepare(
            `SELECT user_id, shop_name, shop_avatar_url, shop_phone, shop_whatsapp FROM shop_profiles WHERE user_id IN (${placeholders})`
          )
          .bind(...uniqueIds)
          .all()
          .catch(() => ({ results: [] }))
      ),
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

    const shopName = String(activeStore?.name || sp?.shop_name || '').trim();
    const isShop = Boolean(shopName || sp || stores.length > 0);
    const shopLogo = sanitizeClipTokAvatarUrl(activeStore?.logo_url) || sanitizeClipTokAvatarUrl(sp?.shop_avatar_url) || '';
    const accountAvatar = sanitizeClipTokAvatarUrl(u?.avatar_url) || '';
    const bestAvatar = isShop ? shopLogo || accountAvatar : accountAvatar;

    const rawAccountName = String(u?.name || '').trim();
    const accountName = !isGenericPlaceholderName(rawAccountName)
      ? rawAccountName
      : emailToFallbackName(u?.email);
    const displayName = (!isGenericPlaceholderName(shopName) ? shopName : '') || accountName || 'Utilisateur StudyCloud';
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
    await db.prepare('UPDATE cliptok_conversations SET encryption_key = ? WHERE id = ?').bind(freshKey, conv.id).run().catch(() => {});
  }
  return freshKey;
}

const CLIPTOK_RATE_STORE_KEY = '__cliptokRateLimitStore';

function checkClipTokRateLimit(userId: string, scope: string, maxPerMinute: number): boolean {
  const g: Record<string, { count: number; resetAt: number }> =
    ((globalThis as any)[CLIPTOK_RATE_STORE_KEY] = (globalThis as any)[CLIPTOK_RATE_STORE_KEY] || {});
  const now = Date.now();
  const key = `${scope}:${userId}`;
  const entry = g[key];
  if (!entry || entry.resetAt <= now) {
    g[key] = { count: 1, resetAt: now + 60_000 };
    return true;
  }
  if (entry.count >= maxPerMinute) return false;
  entry.count += 1;
  return true;
}

function safeParseJsonField<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseNumericFcfa(val: any): number {
  if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? val : 0;
  const s = String(val || '').trim();
  if (!s) return 0;
  // Extraire uniquement le premier groupe numérique réel (gère "45 000 FCFA", "2,500", "2000")
  const cleaned = s.replace(/\u00A0/g, ' ').replace(/(\d)\s+(?=\d)/g, '$1');
  const m = cleaned.match(/\d+(?:[.,]\d+)?/);
  if (!m) return 0;
  const n = parseFloat(m[0].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function sanitizeDelmasCatalogText(raw: any, maxLen = 280): string {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\[\[\s*(?:PRODUCT|SHOP)\s*:[^\]]*\]\]/gi, '')
    .replace(/<\/?(?:script|iframe|object|embed|style|system|assistant|user)[^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function resolveExactProductPricing(p: any): {
  effectivePrice: number;
  retailPrice: number;
  promoPrice: number;
  compareAtPrice: number;
  wholesaleMinPrice: number;
  hasDiscount: boolean;
  discountPercent: number;
  displayPrice: string;
  wholesaleSummary: string;
} {
  const retailRaw = parseNumericFcfa(p?.price);
  const promoRaw = parseNumericFcfa(p?.promo_price);
  const compareRaw = parseNumericFcfa(p?.compare_at_price);
  const wsDirect = parseNumericFcfa(p?.wholesale_price);

  const unitPricing = safeParseJsonField<any[]>(p?.unit_pricing_json ?? p?.unit_pricing, []);
  const tieredPricing = safeParseJsonField<any[]>(p?.tiered_pricing_json ?? p?.tiered_pricing, []);
  const wholesaleParams = safeParseJsonField<any[]>(p?.wholesale_params_json ?? p?.wholesale_params, []);

  const unitPrices: number[] = [];
  if (Array.isArray(unitPricing)) {
    for (const u of unitPricing) {
      const up = parseNumericFcfa(u?.price ?? u?.unit_price ?? u?.retail_price);
      if (up > 0) unitPrices.push(up);
    }
  }

  const tierEntries: Array<{ minQty: number; maxQty?: number; price: number }> = [];
  const collectTiers = (arr: any[]) => {
    if (!Array.isArray(arr)) return;
    for (const t of arr) {
      const tp = parseNumericFcfa(t?.price ?? t?.unit_price ?? t?.unitPrice ?? t?.wholesale_price);
      const minQ = Math.max(1, Number(t?.min_qty ?? t?.minQty ?? t?.min ?? 1));
      const maxQ = t?.max_qty ?? t?.maxQty ?? t?.max;
      if (tp > 0) {
        tierEntries.push({ minQty: minQ, maxQty: maxQ ? Number(maxQ) : undefined, price: tp });
      }
      if (Array.isArray(t?.tiers)) collectTiers(t.tiers);
    }
  };
  collectTiers(tieredPricing);
  collectTiers(wholesaleParams);

  const retailPrice = retailRaw > 0 ? retailRaw : unitPrices.length > 0 ? Math.min(...unitPrices) : 0;
  const wsCandidates = [...tierEntries.map((t) => t.price), ...(wsDirect > 0 ? [wsDirect] : [])];
  const wholesaleMinPrice = wsCandidates.length > 0 ? Math.min(...wsCandidates) : 0;

  const activeRetail = promoRaw > 0 && (retailPrice === 0 || promoRaw < retailPrice) ? promoRaw : retailPrice;
  const effectivePrice =
    p?.sale_mode === 'wholesale_only'
      ? wholesaleMinPrice || activeRetail
      : activeRetail || wholesaleMinPrice;

  let hasDiscount = false;
  let discountPercent = 0;
  if (promoRaw > 0 && retailPrice > promoRaw) {
    hasDiscount = true;
    discountPercent = Math.round(((retailPrice - promoRaw) / retailPrice) * 100);
  } else if (compareRaw > 0 && effectivePrice > 0 && compareRaw > effectivePrice) {
    hasDiscount = true;
    discountPercent = Math.round(((compareRaw - effectivePrice) / compareRaw) * 100);
  } else if (wholesaleMinPrice > 0 && retailPrice > wholesaleMinPrice) {
    hasDiscount = true;
    discountPercent = Math.round(((retailPrice - wholesaleMinPrice) / retailPrice) * 100);
  } else if (tierEntries.length >= 2) {
    const maxTier = Math.max(...tierEntries.map((t) => t.price));
    const minTier = Math.min(...tierEntries.map((t) => t.price));
    if (maxTier > minTier) {
      hasDiscount = true;
      discountPercent = Math.round(((maxTier - minTier) / maxTier) * 100);
    }
  }

  const fmt = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\u202F|\u00A0/g, ' ')} FCFA`;
  const displayPrice =
    effectivePrice > 0
      ? p?.sale_mode === 'wholesale_only'
        ? `Dès ${fmt(effectivePrice)}`
        : fmt(effectivePrice)
      : 'Prix sur demande';

  let wholesaleSummary = '';
  if (tierEntries.length > 0) {
    const sorted = [...tierEntries].sort((a, b) => a.minQty - b.minQty);
    wholesaleSummary = sorted
      .slice(0, 3)
      .map((t) => `${t.minQty}${t.maxQty ? `-${t.maxQty}` : '+'} pcs : ${fmt(t.price)}/pcs`)
      .join(' | ');
  } else if (wholesaleMinPrice > 0) {
    const minQ = Math.max(1, Number(p?.min_order_qty || 1));
    wholesaleSummary = `Gros dès ${minQ} pcs : ${fmt(wholesaleMinPrice)}/pcs`;
  }

  return {
    effectivePrice,
    retailPrice,
    promoPrice: promoRaw,
    compareAtPrice: compareRaw,
    wholesaleMinPrice,
    hasDiscount,
    discountPercent,
    displayPrice,
    wholesaleSummary,
  };
}

async function resolveClipTokActor(
  request: Request,
  _url: URL,
  ctx: ClipTokContext,
  _bodyUserId?: string
): Promise<{
  userId: string;
  userName: string;
  userEmail: string;
  userAvatar: string;
  userPhone: string;
  isShop: boolean;
  shopName: string;
} | null> {
  // SÉCURITÉ STRICTE : Vérification cryptographique JWT obligatoire (aucune usurpation possible via x-user-id / ?userId=)
  let user: any = null;
  try {
    user = await ctx.getAuthUser(request);
  } catch {}

  const uid = String(user?.userId || user?.id || '').trim();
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
      !userEmail ? ctx.db.prepare('SELECT email FROM users WHERE id = ? LIMIT 1').bind(uid).first().catch(() => null) : Promise.resolve(null),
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
  includeKey = false,
  onlineUsers?: Set<string>
) {
  const isA = String(row.participant_a) === actorId;
  const isSelf = String(row.participant_a) === String(row.participant_b);

  const peerId = isA ? String(row.participant_b) : String(row.participant_a);
  const livePeer = identitiesMap?.get(peerId);
  const storedPeerName = isA ? String(row.participant_b_name || '') : String(row.participant_a_name || '');
  const rawPeerName =
    (livePeer && !isGenericPlaceholderName(livePeer.displayName) ? livePeer.displayName : '') ||
    (!isGenericPlaceholderName(storedPeerName) ? storedPeerName : '') ||
    livePeer?.displayName ||
    storedPeerName ||
    'Utilisateur StudyCloud';
  const peerAvatar =
    livePeer?.avatar || sanitizeClipTokAvatarUrl(isA ? row.participant_b_avatar : row.participant_a_avatar);
  const peerPhone = livePeer?.phone || (isA ? String(row.participant_b_phone || '') : String(row.participant_a_phone || ''));
  const peerRole = livePeer
    ? livePeer.isShop
      ? 'boutique'
      : 'client'
    : isA
    ? String(row.participant_b_role || 'boutique')
    : String(row.participant_a_role || 'client');
  const unreadCount = isA ? Number(row.unread_a || 0) : Number(row.unread_b || 0);
  const isFavorite = isA ? Number(row.favorite_a || 0) === 1 : Number(row.favorite_b || 0) === 1;
  const peerOnline = isSelf ? true : Boolean(onlineUsers?.has(peerId));

  return {
    id: String(row.id),
    peerId,
    peerName: isSelf ? `${rawPeerName || 'Moi'} (vous)` : rawPeerName || 'Contact StudyCloud',
    peerAvatar,
    peerPhone,
    peerRole: isSelf ? 'vous' : peerRole,
    peerOnline,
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

function formatMessageForActor(m: any, actorId: string) {
  const isMine = String(m.sender_id) === actorId;
  const isSelf = String(m.sender_id) === String(m.receiver_id);
  const deletedForAll = Number(m.deleted_for_all || 0) === 1;
  const downloadedByMe = isMine || isSelf || Number(m.downloaded_by_receiver || 0) === 1;

  if (deletedForAll) {
    return {
      ...m,
      body: '',
      image_key: '',
      image_url: '',
      attachment_key: '',
      attachment_url: '',
      attachment_name: '',
      preview_data_url: '',
      product_id: '',
      product_title: '',
      product_price: '',
      product_image: '',
      deleted_for_all: 1,
      downloaded_by_me: true,
    };
  }
  return {
    ...m,
    is_delivered: Number(m.is_delivered || 0),
    is_read: Number(m.is_read || 0),
    is_pinned: Number(m.is_pinned || 0),
    downloaded_by_receiver: Number(m.downloaded_by_receiver || 0),
    downloaded_by_me: downloadedByMe,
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
  if (!db || !path.startsWith('/api/cliptok/')) return null;

  const enforceClipChatPaidAccess = async (userId: string): Promise<Response | null> => {
    const access = await checkUserAppAccess(db, userId, 'clipchat').catch(() => null);
    if (access && !access.allowed) {
      return jsonResponse(
        {
          success: false,
          code: 'APP_PAYMENT_REQUIRED',
          appKey: 'clipchat',
          status: access.status,
          error:
            access.reason ||
            "Un accès ou abonnement actif est requis pour utiliser ClipChat.",
        },
        402,
        origin
      );
    }
    return null;
  };

  // --------------------------------------------------------------------------
  // 1. SERVIR LES MÉDIAS CLIPTOK DEPUIS R2 (IMAGES, VIDÉOS, DOCS & BLOBS CHIFFRÉS .enc)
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

    const isEncryptedBlob = key.endsWith('.enc');
    // SÉCURITÉ STRICTE (ANTI-IDOR) : Authentification JWT + vérification de participation obligatoire pour TOUS les médias ClipTok (chiffrés ou non)
    await ensureClipTokTables(db);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Authentification requise pour accéder à ce média.', 401, origin);
    const blockedMedia = await enforceClipChatPaidAccess(actor.userId);
    if (blockedMedia) return blockedMedia;

    // Autoriser uniquement un participant de la conversation d'origine OU d'une conversation contenant un message transféré pointant sur cette clé
    const parts = key.split('/');
    const keyConvId = parts[1] || '';
    const directConv = await db
      .prepare('SELECT participant_a, participant_b FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(keyConvId)
      .first()
      .catch(() => null);

    let allowed = Boolean(
      directConv && (String(directConv.participant_a) === actor.userId || String(directConv.participant_b) === actor.userId)
    );

    if (!allowed) {
      const forwardedCheck = await db
        .prepare(
          `SELECT 1 AS ok FROM cliptok_messages m
           INNER JOIN cliptok_conversations c ON c.id = m.conversation_id
           WHERE (m.attachment_key = ? OR m.image_key = ?)
             AND (c.participant_a = ? OR c.participant_b = ?)
           LIMIT 1`
        )
        .bind(key, key, actor.userId, actor.userId)
        .first()
        .catch(() => null);
      allowed = Boolean(forwardedCheck?.ok);
    }

    if (!allowed) {
      return errorResponse('Accès refusé à ce média ClipTok.', 403, origin);
    }

    const rangeHeader = request.headers.get('range');
    let obj: any = null;
    if (rangeHeader && !isEncryptedBlob) {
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
        headers.set('Access-Control-Allow-Origin', origin || '*');
        if (origin) headers.set('Vary', 'Origin');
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
    headers.set('Content-Type', isEncryptedBlob ? 'application/octet-stream' : rawCt);
    headers.set(
      'Content-Disposition',
      isEncryptedBlob || downloadRequested || !isSafeInline
        ? `attachment; filename="${customName.replace(/"/g, '')}"`
        : 'inline'
    );
    headers.set('Accept-Ranges', 'bytes');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    if (!isEncryptedBlob && !rawCt.startsWith('video/')) {
      headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    headers.set('Cache-Control', isEncryptedBlob ? 'private, max-age=86400' : 'private, max-age=3600');
    headers.set('Access-Control-Allow-Origin', origin || '*');
    if (origin) headers.set('Vary', 'Origin');
    return new Response(obj.body, { status: 200, headers });
  }

  await ensureClipTokTables(db);

  // Contrôle d'accès monétisé côté serveur (actif uniquement si l'admin bascule 'clipchat' en Payant)
  const clipTokGateActor = await resolveClipTokActor(request, url, ctx);
  if (clipTokGateActor) {
    const blockedClipChat = await enforceClipChatPaidAccess(clipTokGateActor.userId);
    if (blockedClipChat) return blockedClipChat;
  }

  // --------------------------------------------------------------------------
  // 1B. HEARTBEAT PRÉSENCE EN DIRECT (2 TRAITS SI CONNECTÉ)
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/presence' && method === 'POST') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    await touchUserPresenceAndMarkDelivered(db, actor.userId);
    return jsonResponse({ success: true, now: new Date().toISOString() }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 2. LISTER LES CONVERSATIONS CLIPTOK DE L'UTILISATEUR CONNECTÉ
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/conversations' && method === 'GET') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise pour accéder à ClipTok.', 401, origin);

    await touchUserPresenceAndMarkDelivered(db, actor.userId);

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
    const [identitiesMap, onlineSet] = await Promise.all([
      resolveBestIdentitiesMap(db, peerIds),
      getOnlineUsersSet(db, peerIds),
    ]);

    // S'assurer que chaque conversation dispose de sa clé AES-256-GCM + des 5 derniers messages non lus (regroupement type WhatsApp)
    const conversations = await Promise.all(
      rows.map(async (row: any) => {
        const encKey = await ensureConversationEncryptionKey(db, row);
        const formatted: any = formatConversationForActor({ ...row, encryption_key: encKey }, actor.userId, identitiesMap, true, onlineSet);
        if (formatted.unreadCount > 0 && !formatted.isSelf) {
          const unreadRows = await db
            .prepare(
              `SELECT body, message_type, attachment_name, product_title
               FROM cliptok_messages
               WHERE conversation_id = ?
                 AND sender_id != ?
                 AND COALESCE(is_read, 0) = 0
                 AND COALESCE(deleted_for_all, 0) = 0
               ORDER BY datetime(created_at) DESC
               LIMIT 5`
            )
            .bind(String(row.id), actor.userId)
            .all<any>()
            .catch(() => ({ results: [] }));
          const rawList = (unreadRows.results || []).reverse();
          formatted.recentUnreadMessages = rawList
            .map((m: any) => {
              const b = String(m.body || '').trim();
              if (b) return b;
              const t = String(m.message_type || 'text');
              if (t === 'voice' || t === 'audio') return '🎤 Message vocal';
              if (t === 'image') return '📷 Photo';
              if (t === 'video') return '🎬 Vidéo';
              if (t === 'document') return `📄 ${String(m.attachment_name || 'Document').trim() || 'Document'}`;
              if (t === 'product') return `🛍️ ${String(m.product_title || 'Produit').trim() || 'Produit'}`;
              return 'Nouveau message';
            })
            .filter(Boolean)
            .slice(-5);
        } else {
          formatted.recentUnreadMessages = [];
        }
        return formatted;
      })
    );
    const totalUnread = conversations.reduce((sum: number, c: any) => sum + (c.unreadCount || 0), 0);

    const [delmasConvRow, delmasLastAiRow] = await Promise.all([
      db
        .prepare(
          `SELECT updated_at, last_message_preview
           FROM cliptok_delmas_conversations
           WHERE user_id = ?
           ORDER BY datetime(updated_at) DESC
           LIMIT 1`
        )
        .bind(actor.userId)
        .first<any>()
        .catch(() => null),
      db
        .prepare(
          `SELECT id, content, created_at
           FROM cliptok_delmas_messages
           WHERE user_id = ? AND sender = 'ai'
           ORDER BY datetime(created_at) DESC
           LIMIT 1`
        )
        .bind(actor.userId)
        .first<any>()
        .catch(() => null),
    ]);

    const delmasMeta = {
      lastMessageAt: String(delmasConvRow?.updated_at || delmasLastAiRow?.created_at || ''),
      lastMessagePreview: String(delmasConvRow?.last_message_preview || delmasLastAiRow?.content || '').trim().slice(0, 180),
      lastAiMessageId: String(delmasLastAiRow?.id || ''),
      lastAiMessageAt: String(delmasLastAiRow?.created_at || ''),
      lastAiMessageText: String(delmasLastAiRow?.content || '').trim().slice(0, 260),
    };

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
        delmasMeta,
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

    // CONFIDENTIALITÉ STRICTE : un utilisateur ne voit JAMAIS les autres comptes StudyCloud,
    // uniquement les personnes/boutiques ayant déjà une conversation ouverte avec lui.
    const usersRes = q
      ? await db
          .prepare(
            `SELECT u.id, u.name, u.email, u.avatar_url, u.phone, u.school, u.filiere,
                    sp.shop_name, sp.shop_avatar_url, sp.shop_phone
             FROM users u
             LEFT JOIN shop_profiles sp ON sp.user_id = u.id
             WHERE u.id != 'default-user'
               AND EXISTS (
                 SELECT 1 FROM cliptok_conversations c
                 WHERE (c.participant_a = ? AND c.participant_b = u.id)
                    OR (c.participant_b = ? AND c.participant_a = u.id)
               )
               AND (
                 LOWER(COALESCE(u.name, '')) LIKE ?
                 OR LOWER(COALESCE(sp.shop_name, '')) LIKE ?
                 OR LOWER(COALESCE(u.phone, '')) LIKE ?
                 OR LOWER(COALESCE(sp.shop_phone, '')) LIKE ?
               )
             ORDER BY CASE WHEN COALESCE(TRIM(sp.shop_name), '') != '' THEN 0 ELSE 1 END, LOWER(COALESCE(sp.shop_name, u.name, '')) ASC
             LIMIT 60`
          )
          .bind(actor.userId, actor.userId, likePattern, likePattern, likePattern, likePattern)
          .all()
          .catch(() => ({ results: [] }))
      : await db
          .prepare(
            `SELECT u.id, u.name, u.email, u.avatar_url, u.phone, u.school, u.filiere,
                    sp.shop_name, sp.shop_avatar_url, sp.shop_phone
             FROM users u
             LEFT JOIN shop_profiles sp ON sp.user_id = u.id
             WHERE u.id != 'default-user'
               AND EXISTS (
                 SELECT 1 FROM cliptok_conversations c
                 WHERE (c.participant_a = ? AND c.participant_b = u.id)
                    OR (c.participant_b = ? AND c.participant_a = u.id)
               )
             ORDER BY CASE WHEN COALESCE(TRIM(sp.shop_name), '') != '' THEN 0 ELSE 1 END, LOWER(COALESCE(sp.shop_name, u.name, '')) ASC
             LIMIT 60`
          )
          .bind(actor.userId, actor.userId)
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
      const fallbackName = String(u.shop_name || u.name || emailToFallbackName(u.email) || 'Utilisateur StudyCloud').trim();
      return {
        id: uid,
        name: resolved?.displayName || fallbackName,
        ownerName: String(u.name || '').trim(),
        avatar: resolved?.avatar || sanitizeClipTokAvatarUrl(u.shop_avatar_url) || sanitizeClipTokAvatarUrl(u.avatar_url),
        phone: resolved?.phone || String(u.shop_phone || u.phone || '').trim(),
        school: String(u.school || '').trim(),
        filiere: String(u.filiere || '').trim(),
        role: resolved?.isShop || Boolean(String(u.shop_name || '').trim()) ? 'boutique' : 'client',
        isSelf: uid === actor.userId,
      };
    });

    return jsonResponse({ success: true, contacts }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 4. OUVRIR OU CRÉER UNE CONVERSATION CLIPTOK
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
    if (!targetUserId) return errorResponse('Destinataire manquant.', 400, origin);

    const [identitiesMap, onlineSet] = await Promise.all([
      resolveBestIdentitiesMap(db, [actor.userId, targetUserId]),
      getOnlineUsersSet(db, [targetUserId]),
    ]);
    const targetResolved = identitiesMap.get(targetUserId);

    const targetName = targetResolved?.displayName || String(body?.targetName || 'Contact StudyCloud').trim();
    const targetAvatar = targetResolved?.avatar || sanitizeClipTokAvatarUrl(body?.targetAvatar);
    const targetPhone = targetResolved?.phone || String(body?.targetPhone || '').trim();
    const targetRole = targetResolved ? (targetResolved.isShop ? 'boutique' : 'client') : String(body?.targetRole || 'boutique').trim();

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

    const existing = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first().catch(() => null);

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
          convId, pA, pB, pAName, pBName, pAAvatar, pBAvatar, pAPhone, pBPhone,
          pARole, pBRole, productId, productTitle, productPrice, productImage,
          nowIso, encKey, nowIso, nowIso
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
          pAName, pAName, pBName, pBName, pAAvatar, pAAvatar, pBAvatar, pBAvatar,
          pAPhone, pAPhone, pBPhone, pBPhone, productId, productId, productTitle, productTitle,
          productPrice, productPrice, productImage, productImage, convId
        )
        .run();
    }

    const fresh = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first();
    return jsonResponse(
      {
        success: true,
        conversation: formatConversationForActor(fresh, actor.userId, identitiesMap, true, onlineSet),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 5A. UPLOAD MULTIPART SÉCURISÉ (VOCAL, VIDÉO <= 60s, PDF/WORD/DOCS, IMAGE — TOUT CHIFFRÉ + FACTURÉ)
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

    const conv = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first().catch(() => null);
    if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
    if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
      return errorResponse('Accès refusé à cette discussion.', 403, origin);
    }

    const fileEntry = formData.get('file');
    if (!fileEntry || typeof fileEntry === 'string') return errorResponse('Aucun fichier reçu.', 400, origin);
    const fileBlob = fileEntry as File;
    const rawBytes = new Uint8Array(await fileBlob.arrayBuffer());

    const kind = String(formData.get('kind') || 'document').trim().toLowerCase();
    const textBody = String(formData.get('body') || '').trim().slice(0, 8000);
    const originalName = sanitizeAttachmentFileName(String(formData.get('originalName') || fileBlob.name || 'fichier'));
    const declaredMime = String(fileBlob.type || formData.get('originalMime') || 'application/octet-stream');
    const originalMime = String(formData.get('originalMime') || declaredMime);
    const durationSec = Math.max(0, Number(formData.get('durationSec') || 0));
    const isEncrypted = String(formData.get('isEncrypted') || '0') === '1';
    const encryptionIv = String(formData.get('encryptionIv') || '').trim().slice(0, 64);
    const mediaKey = String(formData.get('mediaKey') || '').trim().slice(0, 96);
    const rawWaveform = String(formData.get('waveform') || '').trim().slice(0, 600);
    const previewDataUrl = String(formData.get('previewDataUrl') || '').trim().slice(0, 90000);
    const pageCount = Math.max(0, Math.round(Number(formData.get('pageCount') || 0)));
    const replyToId = String(formData.get('replyToId') || '').trim().slice(0, 120);
    const replyToJson = String(formData.get('replyToJson') || '').trim().slice(0, 1500);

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

    const d1EstimateBytes = new TextEncoder().encode(textBody + originalName + rawWaveform + previewDataUrl + replyToJson).byteLength + 256;
    const totalIncomingBytes = rawBytes.byteLength + d1EstimateBytes;

    // Facturation & quota strict pour l'expéditeur (toujours enregistré dans son compte avant envoi)
    if (ctx.checkStorageQuota) {
      const quota = await ctx.checkStorageQuota(actor.userId, totalIncomingBytes);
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
        : `cliptok-media/${convId}/${resolvedKind}_${actor.userId}_${msgId}.${safeExt}`;

    await bucket.put(storedKey, rawBytes, {
      httpMetadata: {
        contentType: isEncrypted ? 'application/octet-stream' : validation.mimeType || 'application/octet-stream',
      },
      customMetadata: {
        ownerUserId: actor.userId,
        conversationId: convId,
        originalName,
        originalMime: validation.mimeType || originalMime,
        encrypted: isEncrypted ? '1' : '0',
        iv: isEncrypted ? encryptionIv : '',
      },
    });

    const mediaUrl = `${WORKER_PUBLIC_BASE_URL}/api/cliptok/media/${encodeURIComponent(storedKey)}`;
    const isImage = resolvedKind === 'image';
    const isA = String(conv.participant_a) === actor.userId;
    const isSelf = String(conv.participant_a) === String(conv.participant_b);
    const receiverId = isA ? String(conv.participant_b) : String(conv.participant_a);
    const nowIso = new Date().toISOString();

    const onlineSet = isSelf ? new Set<string>([receiverId]) : await getOnlineUsersSet(db, [receiverId]);
    const receiverOnline = isSelf || onlineSet.has(receiverId);
    const convEncKey = await ensureConversationEncryptionKey(db, conv);
    const resolvedMediaKey = mediaKey || convEncKey;

    await db
      .prepare(
        `INSERT INTO cliptok_messages (
          id, conversation_id, sender_id, sender_name, receiver_id,
          body, message_type, image_key, image_url,
          attachment_key, attachment_url, attachment_name, attachment_mime, attachment_size,
          audio_duration_sec, audio_waveform, is_encrypted, encryption_iv, media_key, owner_user_id,
          preview_data_url, page_count, reply_to_id, reply_to_json,
          is_delivered, delivered_at, is_read, read_at, downloaded_by_receiver,
          product_id, product_title, product_price, product_image,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', ?)`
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
        storedKey,
        mediaUrl,
        originalName,
        validation.mimeType || originalMime,
        rawBytes.byteLength,
        durationSec,
        rawWaveform,
        isEncrypted ? 1 : 0,
        isEncrypted ? encryptionIv : '',
        isEncrypted ? resolvedMediaKey : '',
        actor.userId,
        previewDataUrl,
        pageCount,
        replyToId,
        replyToJson,
        receiverOnline ? 1 : 0,
        receiverOnline ? nowIso : '',
        isSelf ? 1 : 0,
        isSelf ? nowIso : '',
        isSelf ? 1 : 0,
        nowIso
      )
      .run();

    // Enregistrer immédiatement la consommation R2 + D1 dans le compte de l'expéditeur (facturation StudyCloud)
    await recordUserStorageEntry(db, {
      userId: actor.userId,
      messageId: msgId,
      conversationId: convId,
      role: 'sender',
      r2Key: storedKey,
      r2Bytes: rawBytes.byteLength,
      d1Bytes: d1EstimateBytes,
    });

    const preview =
      resolvedKind === 'voice'
        ? `🎤 Message vocal (${formatDurationLabel(durationSec)})`
        : resolvedKind === 'video'
        ? `🎬 Vidéo (${formatDurationLabel(durationSec)})`
        : resolvedKind === 'document'
        ? `📄 ${originalName.slice(0, 60)}`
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

    const msgObj = {
      id: msgId,
      conversation_id: convId,
      sender_id: actor.userId,
      sender_name: actor.userName,
      receiver_id: receiverId,
      body: textBody,
      message_type: resolvedKind,
      image_key: isImage ? storedKey : '',
      image_url: isImage ? mediaUrl : '',
      attachment_key: storedKey,
      attachment_url: mediaUrl,
      attachment_name: originalName,
      attachment_mime: validation.mimeType || originalMime,
      attachment_size: rawBytes.byteLength,
      audio_duration_sec: durationSec,
      audio_waveform: rawWaveform,
      is_encrypted: isEncrypted ? 1 : 0,
      encryption_iv: isEncrypted ? encryptionIv : '',
      media_key: isEncrypted ? resolvedMediaKey : '',
      owner_user_id: actor.userId,
      preview_data_url: previewDataUrl,
      page_count: pageCount,
      reply_to_id: replyToId,
      reply_to_json: replyToJson,
      reactions_json: '{}',
      is_pinned: 0,
      is_delivered: receiverOnline ? 1 : 0,
      delivered_at: receiverOnline ? nowIso : '',
      is_read: isSelf ? 1 : 0,
      read_at: isSelf ? nowIso : '',
      downloaded_by_receiver: isSelf ? 1 : 0,
      downloaded_by_me: true,
      deleted_for_all: 0,
      product_id: '',
      product_title: '',
      product_price: '',
      product_image: '',
      created_at: nowIso,
    };

    return jsonResponse({ success: true, message: msgObj }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 5B. MESSAGES D'UNE CONVERSATION (GET + READ RECEIPTS + AUTO-DOWNLOAD) / ENVOI JSON (POST)
  // --------------------------------------------------------------------------
  const msgMatch = path.match(/^\/api\/cliptok\/conversations\/([^/]+)\/messages$/);
  if (msgMatch) {
    const convId = decodeURIComponent(msgMatch[1]);

    if (method === 'GET') {
      const actor = await resolveClipTokActor(request, url, ctx);
      if (!actor) return errorResponse('Connexion requise.', 401, origin);

      const conv = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first().catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
      if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
        return errorResponse('Accès refusé à cette discussion.', 403, origin);
      }

      const nowIso = new Date().toISOString();
      const isA = String(conv.participant_a) === actor.userId;
      const peerId = isA ? String(conv.participant_b) : String(conv.participant_a);

      await touchUserPresenceAndMarkDelivered(db, actor.userId);
      const [encKey, identitiesMap, onlineSet] = await Promise.all([
        ensureConversationEncryptionKey(db, conv),
        resolveBestIdentitiesMap(db, [peerId]),
        getOnlineUsersSet(db, [peerId]),
      ]);

      // Marquer comme livrés & vus (déclenche les 3 traits bleus chez l'expéditeur en direct !)
      await db
        .prepare(
          `UPDATE cliptok_messages
           SET is_delivered = 1,
               delivered_at = CASE WHEN COALESCE(delivered_at, '') = '' THEN ? ELSE delivered_at END,
               is_read = 1,
               read_at = CASE WHEN COALESCE(read_at, '') = '' THEN ? ELSE read_at END
           WHERE conversation_id = ? AND receiver_id = ? AND (COALESCE(is_read, 0) = 0 OR COALESCE(is_delivered, 0) = 0)`
        )
        .bind(nowIso, nowIso, convId, actor.userId)
        .run()
        .catch(() => {});

      await db
        .prepare(isA ? 'UPDATE cliptok_conversations SET unread_a = 0 WHERE id = ?' : 'UPDATE cliptok_conversations SET unread_b = 0 WHERE id = ?')
        .bind(convId)
        .run()
        .catch(() => {});

      const deleteFilterSql = isA ? 'COALESCE(deleted_for_a, 0) = 0' : 'COALESCE(deleted_for_b, 0) = 0';
      const msgsRes = await db
        .prepare(
          `SELECT * FROM cliptok_messages
           WHERE conversation_id = ? AND ${deleteFilterSql}
           ORDER BY datetime(created_at) ASC, rowid ASC
           LIMIT 300`
        )
        .bind(convId)
        .all()
        .catch(() => ({ results: [] }));

      const rawRows = msgsRes.results || [];

      // Auto-téléchargement & facturation stockage pour le destinataire :
      // - Messages texte / produit : auto-téléchargés et facturés D1
      // - Vocaux < 2 minutes (120s) : auto-téléchargés et facturés R2 + D1
      // - Fichiers (images, vidéos, docs) & Vocaux >= 2 min : restent à downloaded_by_receiver = 0 jusqu'au clic flèche ↓ !
      let newlyClaimedForReceiver = false;
      const autoClaimIds: string[] = [];

      for (const m of rawRows) {
        if (String(m.receiver_id) !== actor.userId || String(m.sender_id) === actor.userId) continue;
        if (Number(m.deleted_for_all || 0) === 1) continue;
        if (Number(m.downloaded_by_receiver || 0) === 1) continue;

        const mType = String(m.message_type || 'text');
        const isAutoText = mType === 'text' || mType === 'product';
        const isAutoShortVoice = mType === 'voice' && Number(m.audio_duration_sec || 0) < AUTO_DOWNLOAD_VOICE_LIMIT_SEC;

        if (isAutoText || isAutoShortVoice) {
          const d1Bytes = new TextEncoder().encode(String(m.body || '') + String(m.audio_waveform || '') + String(m.reply_to_json || '')).byteLength + 160;
          const r2Bytes = isAutoShortVoice ? Math.max(0, Number(m.attachment_size || 0)) : 0;
          const r2Key = isAutoShortVoice ? String(m.attachment_key || '') : '';
          const inserted = await recordUserStorageEntry(db, {
            userId: actor.userId,
            messageId: String(m.id),
            conversationId: convId,
            role: 'receiver',
            r2Key,
            r2Bytes,
            d1Bytes,
          });
          if (inserted) newlyClaimedForReceiver = true;
          autoClaimIds.push(String(m.id));
          m.downloaded_by_receiver = 1;
        }
      }

      if (autoClaimIds.length > 0) {
        const ph = autoClaimIds.map(() => '?').join(',');
        await db
          .prepare(`UPDATE cliptok_messages SET downloaded_by_receiver = 1 WHERE id IN (${ph})`)
          .bind(...autoClaimIds)
          .run()
          .catch(() => {});
      }

      if (newlyClaimedForReceiver && ctx.recalculateUserStorage) {
        const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
        if (ctx.waitUntil) ctx.waitUntil(p);
      }

      const formattedMessages = rawRows.map((m: any) => formatMessageForActor(m, actor.userId));

      return jsonResponse(
        {
          success: true,
          conversation: formatConversationForActor(
            { ...conv, encryption_key: encKey, ...(isA ? { unread_a: 0 } : { unread_b: 0 }) },
            actor.userId,
            identitiesMap,
            true,
            onlineSet
          ),
          messages: formattedMessages,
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

      const conv = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first().catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
      if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
        return errorResponse('Accès refusé à cette discussion.', 403, origin);
      }

      const textBody = String(body?.body || '').trim().slice(0, 8000);
      const isEncrypted = Boolean(body?.isEncrypted);
      const encryptionIv = String(body?.encryptionIv || '').trim().slice(0, 64);
      const previewCipher = String(body?.previewText || '').trim().slice(0, 320);
      const imageBase64 = String(body?.imageBase64 || '').trim();
      const imageName = String(body?.imageName || '').trim();
      const productId = String(body?.productId || '').trim();
      const productTitle = String(body?.productTitle || '').trim().slice(0, 180);
      const productPrice = String(body?.productPrice || '').trim().slice(0, 60);
      const productImage = String(body?.productImage || '').trim().slice(0, 500);
      const replyToId = String(body?.replyToId || '').trim().slice(0, 120);
      const replyToJson = String(body?.replyToJson || '').trim().slice(0, 1500);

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
        if (!validation.valid) return errorResponse(validation.error || 'Image refusée.', 400, origin);
        decodedImage = { bytes: decoded.bytes, mimeType: validation.mimeType || 'image/jpeg', ext: validation.ext };
      }

      const d1Bytes = new TextEncoder().encode(textBody + productTitle + productImage + replyToJson).byteLength + 160;
      const r2Bytes = decodedImage ? decodedImage.bytes.byteLength : 0;

      if (ctx.checkStorageQuota) {
        const quota = await ctx.checkStorageQuota(actor.userId, d1Bytes + r2Bytes);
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
        await bucket.put(imageKey, decodedImage.bytes, { httpMetadata: { contentType: decodedImage.mimeType } });
        imageUrl = `${WORKER_PUBLIC_BASE_URL}/api/cliptok/media/${encodeURIComponent(imageKey)}`;
        messageType = 'image';
      } else if (productTitle) {
        messageType = 'product';
      }

      const isA = String(conv.participant_a) === actor.userId;
      const isSelf = String(conv.participant_a) === String(conv.participant_b);
      const receiverId = isA ? String(conv.participant_b) : String(conv.participant_a);
      const nowIso = new Date().toISOString();

      const onlineSet = isSelf ? new Set<string>([receiverId]) : await getOnlineUsersSet(db, [receiverId]);
      const receiverOnline = isSelf || onlineSet.has(receiverId);

      await db
        .prepare(
          `INSERT INTO cliptok_messages (
            id, conversation_id, sender_id, sender_name, receiver_id,
            body, message_type, image_key, image_url,
            attachment_key, attachment_url, attachment_size,
            is_encrypted, encryption_iv, owner_user_id,
            reply_to_id, reply_to_json,
            is_delivered, delivered_at, is_read, read_at, downloaded_by_receiver,
            product_id, product_title, product_price, product_image,
            created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          msgId, convId, actor.userId, actor.userName, receiverId,
          textBody, messageType, imageKey, imageUrl,
          imageKey, imageUrl, r2Bytes,
          isEncrypted ? 1 : 0, isEncrypted ? encryptionIv : '', actor.userId,
          replyToId, replyToJson,
          receiverOnline ? 1 : 0, receiverOnline ? nowIso : '',
          isSelf ? 1 : 0, isSelf ? nowIso : '',
          isSelf ? 1 : 0,
          productId, productTitle, productPrice, productImage,
          nowIso
        )
        .run();

      await recordUserStorageEntry(db, {
        userId: actor.userId,
        messageId: msgId,
        conversationId: convId,
        role: 'sender',
        r2Key: imageKey,
        r2Bytes,
        d1Bytes,
      });

      const preview =
        messageType === 'image'
          ? '📷 Photo'
          : messageType === 'product'
          ? `🛍️ ${productTitle}`
          : previewCipher || (isEncrypted ? textBody : textBody.slice(0, 140));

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
            attachment_key: imageKey,
            attachment_url: imageUrl,
            attachment_size: r2Bytes,
            is_encrypted: isEncrypted ? 1 : 0,
            encryption_iv: isEncrypted ? encryptionIv : '',
            owner_user_id: actor.userId,
            reply_to_id: replyToId,
            reply_to_json: replyToJson,
            reactions_json: '{}',
            is_pinned: 0,
            is_delivered: receiverOnline ? 1 : 0,
            delivered_at: receiverOnline ? nowIso : '',
            is_read: isSelf ? 1 : 0,
            read_at: isSelf ? nowIso : '',
            downloaded_by_receiver: isSelf ? 1 : 0,
            downloaded_by_me: true,
            deleted_for_all: 0,
            product_id: productId,
            product_title: productTitle,
            product_price: productPrice,
            product_image: productImage,
            created_at: nowIso,
          },
        },
        200,
        origin
      );
    }
  }

  // --------------------------------------------------------------------------
  // 6. TÉLÉCHARGEMENT PAR LE DESTINATAIRE -> FACTURATION STOCKAGE STUDYCLOUD
  // --------------------------------------------------------------------------
  const claimMatch = path.match(/^\/api\/cliptok\/messages\/([^/]+)\/download-claim$/);
  if (claimMatch && method === 'POST') {
    const msgId = decodeURIComponent(claimMatch[1]);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const msg = await db.prepare('SELECT * FROM cliptok_messages WHERE id = ? LIMIT 1').bind(msgId).first().catch(() => null);
    if (!msg) return errorResponse('Message introuvable.', 404, origin);

    const conv = await db.prepare('SELECT participant_a, participant_b FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(msg.conversation_id).first().catch(() => null);
    if (!conv || (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId)) {
      return errorResponse('Accès refusé.', 403, origin);
    }

    if (String(msg.sender_id) === actor.userId) {
      return jsonResponse({ success: true, downloaded: true, alreadyOwned: true }, 200, origin);
    }

    const r2Key = String(msg.attachment_key || msg.image_key || '');
    const r2Bytes = Math.max(0, Number(msg.attachment_size || 0));
    const d1Bytes = new TextEncoder().encode(String(msg.body || '') + String(msg.attachment_name || '') + String(msg.preview_data_url || '')).byteLength + 160;

    if (Number(msg.downloaded_by_receiver || 0) !== 1 && ctx.checkStorageQuota && r2Bytes > 0) {
      const quota = await ctx.checkStorageQuota(actor.userId, r2Bytes + d1Bytes);
      if (!quota.allowed) {
        return jsonResponse(
          {
            success: false,
            code: 'STORAGE_LIMIT_EXCEEDED',
            isStorageLimitExceeded: true,
            error: quota.error || "Votre espace de stockage StudyCloud est plein. Augmentez votre forfait pour télécharger ce fichier.",
          },
          413,
          origin
        );
      }
    }

    const inserted = await recordUserStorageEntry(db, {
      userId: actor.userId,
      messageId: msgId,
      conversationId: String(msg.conversation_id),
      role: 'receiver',
      r2Key,
      r2Bytes,
      d1Bytes,
    });

    await db.prepare('UPDATE cliptok_messages SET downloaded_by_receiver = 1 WHERE id = ?').bind(msgId).run().catch(() => {});

    if (inserted && ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse({ success: true, downloaded: true, billedBytes: r2Bytes + d1Bytes }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 7. RÉACTIONS EMOJI SUR UN MESSAGE
  // --------------------------------------------------------------------------
  const reactMatch = path.match(/^\/api\/cliptok\/messages\/([^/]+)\/react$/);
  if (reactMatch && method === 'POST') {
    const msgId = decodeURIComponent(reactMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const emoji = String(body?.emoji || '')
      .replace(/[<>"'`\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 12);
    const msg = await db.prepare('SELECT * FROM cliptok_messages WHERE id = ? LIMIT 1').bind(msgId).first().catch(() => null);
    if (!msg) return errorResponse('Message introuvable.', 404, origin);

    const conv = await db.prepare('SELECT participant_a, participant_b FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(msg.conversation_id).first().catch(() => null);
    if (!conv || (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId)) {
      return errorResponse('Accès refusé.', 403, origin);
    }

    let map: Record<string, string> = {};
    try {
      const parsed = JSON.parse(String(msg.reactions_json || '{}'));
      if (parsed && typeof parsed === 'object') map = parsed;
    } catch {}

    if (!emoji || map[actor.userId] === emoji) {
      delete map[actor.userId];
    } else {
      map[actor.userId] = emoji;
    }

    const nextJson = JSON.stringify(map);
    await db.prepare('UPDATE cliptok_messages SET reactions_json = ? WHERE id = ?').bind(nextJson, msgId).run();
    return jsonResponse({ success: true, reactions: map, reactions_json: nextJson }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 8. ÉPINGLER / DÉSÉPINGLER UN MESSAGE
  // --------------------------------------------------------------------------
  const pinMatch = path.match(/^\/api\/cliptok\/messages\/([^/]+)\/pin$/);
  if (pinMatch && method === 'POST') {
    const msgId = decodeURIComponent(pinMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const msg = await db.prepare('SELECT * FROM cliptok_messages WHERE id = ? LIMIT 1').bind(msgId).first().catch(() => null);
    if (!msg) return errorResponse('Message introuvable.', 404, origin);

    const conv = await db.prepare('SELECT participant_a, participant_b FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(msg.conversation_id).first().catch(() => null);
    if (!conv || (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId)) {
      return errorResponse('Accès refusé.', 403, origin);
    }

    const nextPinned = Number(msg.is_pinned || 0) === 1 ? 0 : 1;
    const nowIso = nextPinned ? new Date().toISOString() : '';
    await db
      .prepare('UPDATE cliptok_messages SET is_pinned = ?, pinned_at = ?, pinned_by = ? WHERE id = ?')
      .bind(nextPinned, nowIso, nextPinned ? actor.userId : '', msgId)
      .run();

    return jsonResponse({ success: true, is_pinned: nextPinned }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 9. SUPPRIMER DES MESSAGES (POUR MOI OU POUR TOUS + LIBÉRATION STOCKAGE)
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/messages/delete' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const messageIds: string[] = Array.isArray(body?.messageIds)
      ? body.messageIds.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 50)
      : [];
    const scope: 'me' | 'everyone' = body?.scope === 'everyone' ? 'everyone' : 'me';
    if (messageIds.length === 0) return errorResponse('Aucun message sélectionné.', 400, origin);

    const affectedUsers = new Set<string>([actor.userId]);
    const deletedIds: string[] = [];

    for (const msgId of messageIds) {
      const msg = await db.prepare('SELECT * FROM cliptok_messages WHERE id = ? LIMIT 1').bind(msgId).first().catch(() => null);
      if (!msg) continue;
      const conv = await db.prepare('SELECT participant_a, participant_b FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(msg.conversation_id).first().catch(() => null);
      if (!conv || (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId)) continue;

      const isA = String(conv.participant_a) === actor.userId;

      if (scope === 'everyone' && String(msg.sender_id) === actor.userId) {
        const oldKey = String(msg.attachment_key || msg.image_key || '');
        await db
          .prepare(
            `UPDATE cliptok_messages
             SET deleted_for_all = 1,
                 body = '',
                 image_key = '',
                 image_url = '',
                 attachment_key = '',
                 attachment_url = '',
                 attachment_name = '',
                 attachment_size = 0,
                 preview_data_url = '',
                 is_pinned = 0
             WHERE id = ?`
          )
          .bind(msgId)
          .run();

        await db.prepare('DELETE FROM cliptok_user_storage_entries WHERE message_id = ?').bind(msgId).run().catch(() => {});
        affectedUsers.add(String(msg.receiver_id));

        // Supprimer l'objet R2 uniquement s'il n'est plus référencé par aucun message transféré
        if (oldKey && bucket) {
          const refRow = await db
            .prepare('SELECT 1 AS ok FROM cliptok_messages WHERE (attachment_key = ? OR image_key = ?) AND id != ? LIMIT 1')
            .bind(oldKey, oldKey, msgId)
            .first()
            .catch(() => null);
          if (!refRow?.ok) {
            await bucket.delete(oldKey).catch(() => {});
          }
        }
        deletedIds.push(msgId);
      } else {
        await db
          .prepare(isA ? 'UPDATE cliptok_messages SET deleted_for_a = 1 WHERE id = ?' : 'UPDATE cliptok_messages SET deleted_for_b = 1 WHERE id = ?')
          .bind(msgId)
          .run();
        await db.prepare('DELETE FROM cliptok_user_storage_entries WHERE user_id = ? AND message_id = ?').bind(actor.userId, msgId).run().catch(() => {});
        deletedIds.push(msgId);
      }
    }

    if (ctx.recalculateUserStorage) {
      for (const uid of affectedUsers) {
        const p = ctx.recalculateUserStorage(uid).catch(() => {});
        if (ctx.waitUntil) ctx.waitUntil(p);
      }
    }

    return jsonResponse({ success: true, deletedIds, scope }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 10. TRANSFÉRER / PARTAGER VERS DES CONTACTS STUDYCLOUD (SANS RE-TÉLÉCHARGEMENT)
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/messages/forward' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const items: Array<{ messageId: string; decryptedBody?: string }> = Array.isArray(body?.items)
      ? body.items.slice(0, 25)
      : Array.isArray(body?.messageIds)
      ? body.messageIds.slice(0, 25).map((id: any) => ({ messageId: String(id || '') }))
      : [];
    const targetUserIds: string[] = Array.isArray(body?.targetUserIds)
      ? Array.from(new Set<string>(body.targetUserIds.map((x: any) => String(x || '').trim()).filter(Boolean))).slice(0, 25)
      : [];

    if (items.length === 0 || targetUserIds.length === 0) {
      return errorResponse('Sélectionnez au moins un message et un contact StudyCloud.', 400, origin);
    }

    const identitiesMap = await resolveBestIdentitiesMap(db, [actor.userId, ...targetUserIds]);
    const onlineSet = await getOnlineUsersSet(db, targetUserIds);
    let forwardedCount = 0;

    for (const targetUid of targetUserIds) {
      const convId = makeDeterministicConversationId(actor.userId, targetUid);
      const [pA, pB] = [actor.userId, targetUid].sort();
      const actorIsA = pA === actor.userId;
      const tInfo = identitiesMap.get(targetUid);
      const tName = tInfo?.displayName || 'Contact StudyCloud';
      const tAvatar = tInfo?.avatar || '';
      const tPhone = tInfo?.phone || '';
      const tRole = tInfo?.isShop ? 'boutique' : 'client';
      const isSelf = actor.userId === targetUid;
      const receiverOnline = isSelf || onlineSet.has(targetUid);

      let conv = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first().catch(() => null);
      if (!conv) {
        const nowIso = new Date().toISOString();
        const freshKey = generateAes256KeyBase64();
        await db
          .prepare(
            `INSERT INTO cliptok_conversations (
              id, participant_a, participant_b,
              participant_a_name, participant_b_name,
              participant_a_avatar, participant_b_avatar,
              participant_a_phone, participant_b_phone,
              participant_a_role, participant_b_role,
              last_message_text, last_message_type, last_message_sender_id, last_message_at,
              unread_a, unread_b, favorite_a, favorite_b, encryption_key, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'text', '', ?, 0, 0, 0, 0, ?, ?, ?)`
          )
          .bind(
            convId, pA, pB,
            actorIsA ? actor.userName : tName, actorIsA ? tName : actor.userName,
            actorIsA ? actor.userAvatar : tAvatar, actorIsA ? tAvatar : actor.userAvatar,
            actorIsA ? actor.userPhone : tPhone, actorIsA ? tPhone : actor.userPhone,
            actorIsA ? (actor.isShop ? 'boutique' : 'client') : tRole,
            actorIsA ? tRole : actor.isShop ? 'boutique' : 'client',
            nowIso, freshKey, nowIso, nowIso
          )
          .run();
        conv = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first();
      }
      const targetConvKey = await ensureConversationEncryptionKey(db, conv);

      for (const item of items) {
        const src = await db.prepare('SELECT * FROM cliptok_messages WHERE id = ? LIMIT 1').bind(item.messageId).first().catch(() => null);
        if (!src || Number(src.deleted_for_all || 0) === 1) continue;
        const srcConv = await db.prepare('SELECT participant_a, participant_b, encryption_key FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(src.conversation_id).first().catch(() => null);
        if (!srcConv || (String(srcConv.participant_a) !== actor.userId && String(srcConv.participant_b) !== actor.userId)) continue;

        const newMsgId = `ctm_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
        const nowIso = new Date().toISOString();
        const mType = String(src.message_type || 'text');
        const hasMedia = Boolean(src.attachment_key || src.image_key);
        const mediaKeyToKeep = hasMedia ? String(src.media_key || srcConv.encryption_key || targetConvKey) : '';

        // Pour un texte chiffré transféré, utiliser le texte déchiffré transmis (ou brut)
        const forwardBody = typeof item.decryptedBody === 'string' && item.decryptedBody.trim() ? item.decryptedBody.trim().slice(0, 4000) : String(src.body || '');
        const keepEncryptedFlag = hasMedia ? Number(src.is_encrypted || 0) : 0;
        const keepIv = hasMedia ? String(src.encryption_iv || '') : '';

        await db
          .prepare(
            `INSERT INTO cliptok_messages (
              id, conversation_id, sender_id, sender_name, receiver_id,
              body, message_type, image_key, image_url,
              attachment_key, attachment_url, attachment_name, attachment_mime, attachment_size,
              audio_duration_sec, audio_waveform, is_encrypted, encryption_iv, media_key, owner_user_id,
              preview_data_url, page_count,
              is_delivered, delivered_at, is_read, read_at, downloaded_by_receiver,
              forwarded_from_id,
              product_id, product_title, product_price, product_image,
              created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            newMsgId, convId, actor.userId, actor.userName, targetUid,
            forwardBody, mType, String(src.image_key || ''), String(src.image_url || ''),
            String(src.attachment_key || ''), String(src.attachment_url || ''), String(src.attachment_name || ''),
            String(src.attachment_mime || ''), Number(src.attachment_size || 0),
            Number(src.audio_duration_sec || 0), String(src.audio_waveform || ''),
            keepEncryptedFlag, keepIv, mediaKeyToKeep, actor.userId,
            String(src.preview_data_url || ''), Number(src.page_count || 0),
            receiverOnline ? 1 : 0, receiverOnline ? nowIso : '',
            isSelf ? 1 : 0, isSelf ? nowIso : '',
            isSelf ? 1 : 0,
            String(src.id),
            String(src.product_id || ''), String(src.product_title || ''), String(src.product_price || ''), String(src.product_image || ''),
            nowIso
          )
          .run();

        // L'expéditeur possède déjà l'élément (dédupliqué R2 dans studyMarketStorage, seule la ligne D1 compte si même clé R2)
        await recordUserStorageEntry(db, {
          userId: actor.userId,
          messageId: newMsgId,
          conversationId: convId,
          role: 'sender',
          r2Key: String(src.attachment_key || src.image_key || ''),
          r2Bytes: Number(src.attachment_size || 0),
          d1Bytes: new TextEncoder().encode(forwardBody + String(src.attachment_name || '')).byteLength + 160,
        });

        const preview =
          mType === 'voice'
            ? `🎤 Message vocal (${formatDurationLabel(Number(src.audio_duration_sec || 0))})`
            : mType === 'video'
            ? '🎬 Vidéo'
            : mType === 'document'
            ? `📄 ${String(src.attachment_name || 'Document').slice(0, 60)}`
            : mType === 'image'
            ? '📷 Photo'
            : forwardBody.slice(0, 140) || 'Message transféré';

        const unreadSql = isSelf
          ? 'unread_a = 0, unread_b = 0'
          : actorIsA
          ? 'unread_b = COALESCE(unread_b, 0) + 1'
          : 'unread_a = COALESCE(unread_a, 0) + 1';

        await db
          .prepare(
            `UPDATE cliptok_conversations
             SET last_message_text = ?, last_message_type = ?, last_message_sender_id = ?, last_message_at = ?, ${unreadSql}, updated_at = ?
             WHERE id = ?`
          )
          .bind(preview, mType, actor.userId, nowIso, nowIso, convId)
          .run();

        forwardedCount++;
      }
    }

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse({ success: true, forwardedCount, targetsCount: targetUserIds.length }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 11. BASCULER UNE DISCUSSION EN FAVORI
  // --------------------------------------------------------------------------
  const favMatch = path.match(/^\/api\/cliptok\/conversations\/([^/]+)\/favorite$/);
  if (favMatch && method === 'POST') {
    const convId = decodeURIComponent(favMatch[1]);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const conv = await db.prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1').bind(convId).first().catch(() => null);
    if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
    if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
      return errorResponse('Accès refusé.', 403, origin);
    }

    const isA = String(conv.participant_a) === actor.userId;
    const nextFav = (isA ? Number(conv.favorite_a || 0) : Number(conv.favorite_b || 0)) === 1 ? 0 : 1;

    await db
      .prepare(isA ? 'UPDATE cliptok_conversations SET favorite_a = ? WHERE id = ?' : 'UPDATE cliptok_conversations SET favorite_b = ? WHERE id = ?')
      .bind(nextFav, convId)
      .run();

    return jsonResponse({ success: true, isFavorite: nextFav === 1 }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 12. ASSISTANT DELMAS CLIPTOK : MULTI-SESSIONS D1 + FICHIERS R2 (STOCKAGE PAYANT) + CATALOGUE READ-ONLY EXACT
  // --------------------------------------------------------------------------
  const formatDelmasMsgRow = (r: any) => ({
    id: String(r.id),
    conversationId: String(r.conversation_id || ''),
    sender: r.sender === 'user' ? 'user' : 'ai',
    content: String(r.content || ''),
    attachments: safeParseJsonField<any[]>(r.attachments_json, []),
    products: safeParseJsonField<any[]>(r.products_json, []),
    shops: safeParseJsonField<any[]>(r.shops_json, []),
    tokens: Number(r.tokens || 0) || undefined,
    credits: Number(r.credits || 0) || undefined,
    credits_deducted: Number(r.credits || 0) || undefined,
    modelUsed: String(r.model_used || ''),
    language: String(r.language || 'fr'),
    createdAt: r.created_at ? new Date(String(r.created_at)).getTime() || Date.now() : Date.now(),
    createdAtIso: String(r.created_at || ''),
  });

  const formatDelmasFileRow = (f: any) => ({
    id: String(f.id),
    conversationId: String(f.conversation_id || ''),
    fileName: String(f.file_name || 'Fichier'),
    fileType: String(f.file_type || 'document'),
    mimeType: String(f.mime_type || ''),
    sizeBytes: Number(f.size_bytes || 0),
    r2Key: String(f.r2_key || ''),
    url: String(f.file_url || ''),
    extractedText: String(f.extracted_text || ''),
    createdAt: String(f.created_at || ''),
  });

  // 12a. Lister toutes les conversations Delmas de l'utilisateur (avec migration auto des anciens messages)
  if (path === '/api/cliptok/delmas/conversations' && method === 'GET') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    // Migrer automatiquement les éventuels anciens messages sans conversation_id dans une discussion dédiée
    const orphanCountRow: any = await db
      .prepare("SELECT COUNT(*) AS cnt FROM cliptok_delmas_messages WHERE user_id = ? AND COALESCE(conversation_id, '') = ''")
      .bind(actor.userId)
      .first()
      .catch(() => null);
    if (Number(orphanCountRow?.cnt || 0) > 0) {
      const legacyConvId = `dconv_legacy_${actor.userId.slice(0, 12)}`;
      const lastLegacy: any = await db
        .prepare("SELECT content, created_at FROM cliptok_delmas_messages WHERE user_id = ? AND COALESCE(conversation_id, '') = '' ORDER BY datetime(created_at) DESC LIMIT 1")
        .bind(actor.userId)
        .first()
        .catch(() => null);
      const preview = String(lastLegacy?.content || '').replace(/\[\[(?:PRODUCT|SHOP):[^\]]+\]\]/g, '').trim().slice(0, 90);
      const ts = String(lastLegacy?.created_at || new Date().toISOString());
      await db
        .prepare(
          `INSERT OR IGNORE INTO cliptok_delmas_conversations
           (id, user_id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at)
           VALUES (?, ?, 'Discussion précédente', 'fr', 0, ?, ?, ?, ?)`
        )
        .bind(legacyConvId, actor.userId, preview, Number(orphanCountRow.cnt || 0), ts, ts)
        .run()
        .catch(() => {});
      await db
        .prepare("UPDATE cliptok_delmas_messages SET conversation_id = ? WHERE user_id = ? AND COALESCE(conversation_id, '') = ''")
        .bind(legacyConvId, actor.userId)
        .run()
        .catch(() => {});
      await db
        .prepare("UPDATE cliptok_delmas_files SET conversation_id = ? WHERE user_id = ? AND COALESCE(conversation_id, '') = ''")
        .bind(legacyConvId, actor.userId)
        .run()
        .catch(() => {});
    }

    const res = await db
      .prepare(
        `SELECT id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at
         FROM cliptok_delmas_conversations
         WHERE user_id = ?
         ORDER BY COALESCE(is_pinned, 0) DESC, datetime(updated_at) DESC
         LIMIT 80`
      )
      .bind(actor.userId)
      .all()
      .catch(() => ({ results: [] }));

    const conversations = (res.results || []).map((c: any) => ({
      id: String(c.id),
      title: String(c.title || 'Nouvelle discussion'),
      language: String(c.language || 'fr'),
      isPinned: Number(c.is_pinned || 0) === 1,
      lastMessagePreview: String(c.last_message_preview || ''),
      messageCount: Number(c.message_count || 0),
      createdAt: c.created_at ? new Date(String(c.created_at)).getTime() || Date.now() : Date.now(),
      updatedAt: c.updated_at ? new Date(String(c.updated_at)).getTime() || Date.now() : Date.now(),
    }));

    return jsonResponse({ success: true, conversations }, 200, origin);
  }

  // 12b. Créer une nouvelle conversation Delmas
  if (path === '/api/cliptok/delmas/conversations' && method === 'POST') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    if (!checkClipTokRateLimit(actor.userId, 'delmas_conv', 40)) {
      return errorResponse('Trop de requêtes. Veuillez patienter un instant.', 429, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const id = `dconv_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const title = sanitizeDelmasCatalogText(body?.title || 'Nouvelle discussion', 90) || 'Nouvelle discussion';
    const language = String(body?.language || 'fr').replace(/[^a-zA-Z-]/g, '').slice(0, 12) || 'fr';
    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO cliptok_delmas_conversations
         (id, user_id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, '', 0, ?, ?)`
      )
      .bind(id, actor.userId, title, language, nowIso, nowIso)
      .run();

    return jsonResponse(
      {
        success: true,
        conversation: {
          id,
          title,
          language,
          isPinned: false,
          lastMessagePreview: '',
          messageCount: 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
      200,
      origin
    );
  }

  // 12c. Renommer / épingler / supprimer une conversation Delmas précise
  const delmasConvSingleMatch = path.match(/^\/api\/cliptok\/delmas\/conversations\/([^/]+)$/);
  if (delmasConvSingleMatch && method === 'PATCH') {
    const convId = decodeURIComponent(delmasConvSingleMatch[1]).slice(0, 120);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const existing: any = await db
      .prepare('SELECT id, title, language, is_pinned FROM cliptok_delmas_conversations WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(convId, actor.userId)
      .first()
      .catch(() => null);
    if (!existing) return errorResponse('Conversation introuvable.', 404, origin);

    const body: any = await request.json().catch(() => ({}));
    const nextTitle =
      body?.title !== undefined
        ? sanitizeDelmasCatalogText(body.title, 90) || String(existing.title || 'Discussion')
        : String(existing.title || 'Discussion');
    const nextPinned =
      body?.isPinned !== undefined ? (body.isPinned ? 1 : 0) : Number(existing.is_pinned || 0);
    const nextLang =
      body?.language !== undefined
        ? String(body.language).replace(/[^a-zA-Z-]/g, '').slice(0, 12) || 'fr'
        : String(existing.language || 'fr');

    await db
      .prepare(
        `UPDATE cliptok_delmas_conversations
         SET title = ?, is_pinned = ?, language = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(nextTitle, nextPinned, nextLang, new Date().toISOString(), convId, actor.userId)
      .run();

    return jsonResponse({ success: true, id: convId, title: nextTitle, isPinned: nextPinned === 1, language: nextLang }, 200, origin);
  }

  if (delmasConvSingleMatch && method === 'DELETE') {
    const convId = decodeURIComponent(delmasConvSingleMatch[1]).slice(0, 120);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const filesRes = await db
      .prepare('SELECT r2_key FROM cliptok_delmas_files WHERE user_id = ? AND conversation_id = ?')
      .bind(actor.userId, convId)
      .all()
      .catch(() => ({ results: [] }));
    const bucket = ctx.bucket;
    if (bucket) {
      for (const f of filesRes.results || []) {
        const k = String((f as any)?.r2_key || '').trim();
        if (k && k.startsWith(`cliptok-delmas/${actor.userId}/`)) {
          await bucket.delete(k).catch(() => {});
        }
      }
    }

    await Promise.all([
      db.prepare('DELETE FROM cliptok_delmas_messages WHERE user_id = ? AND conversation_id = ?').bind(actor.userId, convId).run().catch(() => {}),
      db.prepare('DELETE FROM cliptok_delmas_files WHERE user_id = ? AND conversation_id = ?').bind(actor.userId, convId).run().catch(() => {}),
      db.prepare('DELETE FROM cliptok_delmas_conversations WHERE user_id = ? AND id = ?').bind(actor.userId, convId).run().catch(() => {}),
      db
        .prepare('DELETE FROM cliptok_user_storage_entries WHERE user_id = ? AND conversation_id = ?')
        .bind(actor.userId, `delmas_${convId}`)
        .run()
        .catch(() => {}),
    ]);

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse({ success: true }, 200, origin);
  }

  // 12d. Charger messages + fichiers d'une conversation Delmas (produits/boutiques déjà parsés !)
  const delmasConvMsgsMatch = path.match(/^\/api\/cliptok\/delmas\/conversations\/([^/]+)\/messages$/);
  if ((delmasConvMsgsMatch || path === '/api/cliptok/delmas/messages') && method === 'GET') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    const convId = delmasConvMsgsMatch
      ? decodeURIComponent(delmasConvMsgsMatch[1]).slice(0, 120)
      : String(url.searchParams.get('conversationId') || '').trim().slice(0, 120);

    const [msgsRes, filesRes] = await Promise.all([
      convId
        ? db
            .prepare(
              `SELECT id, user_id, conversation_id, sender, content, attachments_json, products_json, shops_json,
                      tokens, credits, model_used, language, created_at
               FROM cliptok_delmas_messages
               WHERE user_id = ? AND conversation_id = ?
               ORDER BY datetime(created_at) ASC, rowid ASC
               LIMIT 250`
            )
            .bind(actor.userId, convId)
            .all()
            .catch(() => ({ results: [] }))
        : db
            .prepare(
              `SELECT id, user_id, conversation_id, sender, content, attachments_json, products_json, shops_json,
                      tokens, credits, model_used, language, created_at
               FROM cliptok_delmas_messages
               WHERE user_id = ?
               ORDER BY datetime(created_at) ASC, rowid ASC
               LIMIT 250`
            )
            .bind(actor.userId)
            .all()
            .catch(() => ({ results: [] })),
      convId
        ? db
            .prepare(
              `SELECT id, conversation_id, file_name, file_type, mime_type, size_bytes, r2_key, file_url, extracted_text, created_at
               FROM cliptok_delmas_files
               WHERE user_id = ? AND conversation_id = ?
               ORDER BY datetime(created_at) DESC
               LIMIT 100`
            )
            .bind(actor.userId, convId)
            .all()
            .catch(() => ({ results: [] }))
        : db
            .prepare(
              `SELECT id, conversation_id, file_name, file_type, mime_type, size_bytes, r2_key, file_url, extracted_text, created_at
               FROM cliptok_delmas_files
               WHERE user_id = ?
               ORDER BY datetime(created_at) DESC
               LIMIT 100`
            )
            .bind(actor.userId)
            .all()
            .catch(() => ({ results: [] })),
    ]);

    return jsonResponse(
      {
        success: true,
        messages: (msgsRes.results || []).map(formatDelmasMsgRow),
        files: (filesRes.results || []).map(formatDelmasFileRow),
      },
      200,
      origin
    );
  }

  // 12e. Enregistrer les messages d'une conversation Delmas (anti-écrasement inter-utilisateurs + facturation stockage D1)
  if ((delmasConvMsgsMatch || path === '/api/cliptok/delmas/messages') && method === 'POST') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    if (!checkClipTokRateLimit(actor.userId, 'delmas_save', 60)) {
      return errorResponse('Trop de requêtes. Veuillez patienter un instant.', 429, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const rawConvId = delmasConvMsgsMatch
      ? decodeURIComponent(delmasConvMsgsMatch[1]).slice(0, 120)
      : String(body?.conversationId || '').trim().slice(0, 120);
    const convId = rawConvId || `dconv_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const list = Array.isArray(body?.messages) ? body.messages.slice(0, 12) : [];
    if (list.length === 0) return jsonResponse({ success: true, saved: 0, conversationId: convId }, 200, origin);

    const nowIso = new Date().toISOString();

    // S'assurer que la conversation appartient bien à actor.userId (anti-IDOR)
    const existingConv: any = await db
      .prepare('SELECT id, user_id, title, message_count FROM cliptok_delmas_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first()
      .catch(() => null);
    if (existingConv && String(existingConv.user_id) !== actor.userId) {
      return errorResponse('Accès refusé à cette conversation.', 403, origin);
    }

    let totalIncomingBytes = 0;
    const preparedRows: Array<any> = [];
    for (const m of list) {
      const rawId = String(m?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
      const id = rawId ? `${actor.userId.slice(0, 8)}_${rawId}` : `dm_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      const sender = m?.sender === 'ai' ? 'ai' : 'user';
      const content = String(m?.content || '').slice(0, 45000);
      const attachmentsJson = JSON.stringify(Array.isArray(m?.attachments) ? m.attachments.slice(0, 10) : []);
      const productsJson = JSON.stringify(Array.isArray(m?.products) ? m.products.slice(0, 12) : []);
      const shopsJson = JSON.stringify(Array.isArray(m?.shops) ? m.shops.slice(0, 8) : []);
      const tokens = Math.max(0, Math.round(Number(m?.tokens || 0)));
      const credits = Math.max(0, Number(m?.credits || m?.credits_deducted || 0));
      const modelUsed = String(m?.modelUsed || m?.model_used || '').slice(0, 120);
      const language = String(m?.language || 'fr').replace(/[^a-zA-Z-]/g, '').slice(0, 12) || 'fr';
      const createdAt =
        typeof m?.createdAt === 'number' && Number.isFinite(m.createdAt)
          ? new Date(m.createdAt).toISOString()
          : String(m?.createdAtIso || nowIso);
      const d1Bytes =
        new TextEncoder().encode(content + attachmentsJson + productsJson + shopsJson + modelUsed).byteLength + 160;
      totalIncomingBytes += d1Bytes;
      preparedRows.push({
        id,
        sender,
        content,
        attachmentsJson,
        productsJson,
        shopsJson,
        tokens,
        credits,
        modelUsed,
        language,
        createdAt,
        d1Bytes,
      });
    }

    if (ctx.checkStorageQuota && totalIncomingBytes > 0) {
      const quota = await ctx.checkStorageQuota(actor.userId, totalIncomingBytes);
      if (!quota.allowed) {
        return jsonResponse(
          {
            success: false,
            error: quota.error || 'Espace de stockage StudyCloud saturé. Libérez de l’espace ou augmentez votre stockage pour enregistrer vos discussions.',
            quotaExceeded: true,
          },
          403,
          origin
        );
      }
    }

    if (!existingConv) {
      const autoTitle =
        sanitizeDelmasCatalogText(body?.conversationTitle || preparedRows[0]?.content || 'Nouvelle discussion', 72) ||
        'Nouvelle discussion';
      const lang = preparedRows[0]?.language || 'fr';
      await db
        .prepare(
          `INSERT INTO cliptok_delmas_conversations
           (id, user_id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, 0, '', 0, ?, ?)`
        )
        .bind(convId, actor.userId, autoTitle, lang, nowIso, nowIso)
        .run();
    }

    let saved = 0;
    for (const r of preparedRows) {
      await db
        .prepare(
          `INSERT INTO cliptok_delmas_messages
           (id, user_id, conversation_id, sender, content, attachments_json, products_json, shops_json, tokens, credits, model_used, language, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             content = excluded.content,
             attachments_json = excluded.attachments_json,
             products_json = excluded.products_json,
             shops_json = excluded.shops_json,
             tokens = excluded.tokens,
             credits = excluded.credits,
             model_used = excluded.model_used
           WHERE cliptok_delmas_messages.user_id = excluded.user_id`
        )
        .bind(
          r.id,
          actor.userId,
          convId,
          r.sender,
          r.content,
          r.attachmentsJson,
          r.productsJson,
          r.shopsJson,
          r.tokens,
          r.credits,
          r.modelUsed,
          r.language,
          r.createdAt
        )
        .run();

      await recordUserStorageEntry(db, {
        userId: actor.userId,
        messageId: r.id,
        conversationId: `delmas_${convId}`,
        role: 'sender',
        r2Key: '',
        r2Bytes: 0,
        d1Bytes: r.d1Bytes,
      });
      saved++;
    }

    const lastMsg = preparedRows[preparedRows.length - 1];
    const cleanPreview = String(lastMsg?.content || '')
      .replace(/\[\[\s*(?:PRODUCT|SHOP)\s*:[^\]]+\]\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 110);
    const countRow: any = await db
      .prepare('SELECT COUNT(*) AS cnt FROM cliptok_delmas_messages WHERE user_id = ? AND conversation_id = ?')
      .bind(actor.userId, convId)
      .first()
      .catch(() => null);
    const desiredTitle = body?.conversationTitle
      ? sanitizeDelmasCatalogText(body.conversationTitle, 72)
      : undefined;

    await db
      .prepare(
        `UPDATE cliptok_delmas_conversations
         SET title = COALESCE(NULLIF(?, ''), title),
             last_message_preview = ?,
             message_count = ?,
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(desiredTitle || '', cleanPreview, Number(countRow?.cnt || saved), nowIso, convId, actor.userId)
      .run()
      .catch(() => {});

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse({ success: true, saved, conversationId: convId }, 200, origin);
  }

  // 12f. Supprimer tout l'historique Delmas de l'utilisateur
  if (path === '/api/cliptok/delmas/messages' && method === 'DELETE') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const filesRes = await db
      .prepare('SELECT r2_key FROM cliptok_delmas_files WHERE user_id = ?')
      .bind(actor.userId)
      .all()
      .catch(() => ({ results: [] }));
    const bucket = ctx.bucket;
    if (bucket) {
      for (const f of filesRes.results || []) {
        const k = String((f as any)?.r2_key || '').trim();
        if (k && k.startsWith(`cliptok-delmas/${actor.userId}/`)) {
          await bucket.delete(k).catch(() => {});
        }
      }
    }

    await Promise.all([
      db.prepare('DELETE FROM cliptok_delmas_messages WHERE user_id = ?').bind(actor.userId).run().catch(() => {}),
      db.prepare('DELETE FROM cliptok_delmas_files WHERE user_id = ?').bind(actor.userId).run().catch(() => {}),
      db.prepare('DELETE FROM cliptok_delmas_conversations WHERE user_id = ?').bind(actor.userId).run().catch(() => {}),
      db
        .prepare("DELETE FROM cliptok_user_storage_entries WHERE user_id = ? AND conversation_id LIKE 'delmas_%'")
        .bind(actor.userId)
        .run()
        .catch(() => {}),
    ]);

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse({ success: true }, 200, origin);
  }

  // 12g. Supprimer un fichier Delmas précis (R2 + D1 + recalcul stockage)
  const delmasDeleteFileMatch = path.match(/^\/api\/cliptok\/delmas\/files\/([^/]+)$/);
  if (delmasDeleteFileMatch && method === 'DELETE') {
    const fileId = decodeURIComponent(delmasDeleteFileMatch[1]).slice(0, 120);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const row: any = await db
      .prepare('SELECT id, r2_key FROM cliptok_delmas_files WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(fileId, actor.userId)
      .first()
      .catch(() => null);
    if (!row) return errorResponse('Fichier introuvable.', 404, origin);

    const k = String(row.r2_key || '').trim();
    if (k && ctx.bucket && k.startsWith(`cliptok-delmas/${actor.userId}/`)) {
      await ctx.bucket.delete(k).catch(() => {});
    }
    await Promise.all([
      db.prepare('DELETE FROM cliptok_delmas_files WHERE id = ? AND user_id = ?').bind(fileId, actor.userId).run().catch(() => {}),
      db.prepare('DELETE FROM cliptok_user_storage_entries WHERE user_id = ? AND message_id = ?').bind(actor.userId, fileId).run().catch(() => {}),
    ]);

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse({ success: true }, 200, origin);
  }

  // 12h. Upload sécurisé de fichiers/images/vocaux Delmas vers R2 (magic-bytes + allowlist + quota stockage StudyCloud)
  if (path === '/api/cliptok/delmas/upload' && method === 'POST') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    if (!checkClipTokRateLimit(actor.userId, 'delmas_upload', 30)) {
      return errorResponse('Trop de téléversements. Veuillez patienter une minute.', 429, origin);
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) return errorResponse('Fichier invalide.', 400, origin);
    const file = formData.get('file') as File | null;
    if (!file || typeof file.arrayBuffer !== 'function') {
      return errorResponse('Aucun fichier reçu.', 400, origin);
    }

    const fileName = sanitizeAttachmentFileName(String(formData.get('fileName') || file.name || 'fichier'), 'bin');
    const ext = getFileExtension(fileName);
    const ALLOWED_DELMAS_AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'm4a', 'webm', 'aac', 'opus', 'flac']);
    const isAllowedExt =
      ALLOWED_IMAGE_EXTENSIONS.has(ext) ||
      ALLOWED_DOC_EXTENSIONS.has(ext) ||
      ALLOWED_DELMAS_AUDIO_EXT.has(ext);

    if ((ext && BLOCKED_DANGEROUS_EXTENSIONS.has(ext)) || !isAllowedExt) {
      return errorResponse(
        `Type de fichier bloqué (.${(ext || 'inconnu').toUpperCase()}) par sécurité. Seuls les images, audio, PDF, Word, Excel, PowerPoint et texte sont autorisés.`,
        400,
        origin
      );
    }

    const rawBuf = await file.arrayBuffer();
    const bytes = new Uint8Array(rawBuf);
    const sizeBytes = bytes.byteLength;
    if (sizeBytes <= 0 || sizeBytes > 15 * 1024 * 1024) {
      return errorResponse('Fichier vide ou supérieur à 15 Mo.', 400, origin);
    }

    // Inspection stricte des octets magiques (anti-exécutables, anti-HTML/SVG/script renommés)
    const magicDanger = hasDangerousMagicBytes(bytes);
    if (magicDanger) {
      return errorResponse(magicDanger, 400, origin);
    }

    if (ctx.checkStorageQuota) {
      const quota = await ctx.checkStorageQuota(actor.userId, sizeBytes);
      if (!quota.allowed) {
        return jsonResponse(
          {
            success: false,
            error: quota.error || 'Espace de stockage StudyCloud insuffisant pour enregistrer ce fichier.',
            quotaExceeded: true,
          },
          403,
          origin
        );
      }
    }

    const convId = String(formData.get('conversationId') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
    const rawMime = String(formData.get('mimeType') || file.type || 'application/octet-stream').toLowerCase().trim().slice(0, 120);
    const mimeType =
      rawMime.includes('html') || rawMime.includes('svg') || rawMime.includes('javascript')
        ? 'application/octet-stream'
        : rawMime;

    const fileType = String(
      formData.get('fileType') ||
        (ALLOWED_IMAGE_EXTENSIONS.has(ext)
          ? 'image'
          : ALLOWED_DELMAS_AUDIO_EXT.has(ext)
          ? 'audio'
          : ext === 'pdf'
          ? 'pdf'
          : 'document')
    ).slice(0, 30);
    const extractedText = String(formData.get('extractedText') || '').slice(0, 30000);

    const fileId = `df_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
    const r2Key = `cliptok-delmas/${actor.userId}/${fileId}_${safeName}`;
    const bucket = ctx.bucket;
    if (!bucket) return errorResponse('Stockage R2 indisponible.', 503, origin);

    await bucket.put(r2Key, rawBuf, {
      httpMetadata: { contentType: mimeType || 'application/octet-stream' },
    });

    const fileUrl = `${url.origin}/api/cliptok/delmas/file/${encodeURIComponent(r2Key)}`;
    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO cliptok_delmas_files
         (id, user_id, conversation_id, file_name, file_type, mime_type, size_bytes, r2_key, file_url, extracted_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(fileId, actor.userId, convId, fileName, fileType, mimeType, sizeBytes, r2Key, fileUrl, extractedText, nowIso)
      .run();

    await recordUserStorageEntry(db, {
      userId: actor.userId,
      messageId: fileId,
      conversationId: convId ? `delmas_${convId}` : `delmas_${actor.userId}`,
      role: 'sender',
      r2Key,
      r2Bytes: sizeBytes,
      d1Bytes: new TextEncoder().encode(fileName + extractedText).byteLength + 180,
    });

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse(
      {
        success: true,
        file: {
          id: fileId,
          conversationId: convId,
          fileName,
          fileType,
          mimeType,
          sizeBytes,
          r2Key,
          url: fileUrl,
          extractedText,
          createdAt: nowIso,
        },
      },
      200,
      origin
    );
  }

  // 12i. Téléchargement strictement authentifié & isolé (anti-traversal, anti-XSS/sniffing)
  const delmasFileMatch = path.match(/^\/api\/cliptok\/delmas\/file\/(.+)$/);
  if (delmasFileMatch && method === 'GET') {
    let r2Key = '';
    try {
      r2Key = decodeURIComponent(delmasFileMatch[1]);
    } catch {
      return errorResponse('Fichier invalide.', 400, origin);
    }
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    if (
      !r2Key ||
      !r2Key.startsWith(`cliptok-delmas/${actor.userId}/`) ||
      r2Key.includes('..') ||
      r2Key.includes('\\')
    ) {
      return errorResponse('Accès refusé.', 403, origin);
    }

    const row: any = await db
      .prepare('SELECT user_id, mime_type, file_name FROM cliptok_delmas_files WHERE r2_key = ? AND user_id = ? LIMIT 1')
      .bind(r2Key, actor.userId)
      .first()
      .catch(() => null);
    if (!row) return errorResponse('Accès refusé.', 403, origin);

    const obj = ctx.bucket ? await ctx.bucket.get(r2Key) : null;
    if (!obj) return errorResponse('Fichier introuvable.', 404, origin);

    const rawCt = String(row.mime_type || obj.httpMetadata?.contentType || 'application/octet-stream').toLowerCase();
    const safeInline =
      rawCt === 'image/jpeg' ||
      rawCt === 'image/png' ||
      rawCt === 'image/webp' ||
      rawCt === 'image/gif' ||
      rawCt.startsWith('audio/');
    const safeFileName = sanitizeAttachmentFileName(row.file_name || 'fichier').replace(/"/g, '');

    const headers = new Headers();
    headers.set('Content-Type', safeInline ? rawCt : 'application/octet-stream');
    headers.set('Content-Disposition', safeInline ? 'inline' : `attachment; filename="${safeFileName}"`);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Cache-Control', 'private, max-age=3600');
    if (origin) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Credentials', 'true');
      headers.set('Vary', 'Origin');
    }
    return new Response(obj.body, { status: 200, headers });
  }

  // 12j. Exécution des 5 Outils Shopping IA en arrière-plan (D1 FTS5 natif, 100 % LECTURE SEULE, Pubs & Avis)
  if (path === '/api/cliptok/delmas/tool' && method === 'POST') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    if (!checkClipTokRateLimit(actor.userId, 'delmas_tool', 60)) {
      return errorResponse('Trop de recherches simultanées. Veuillez patienter un instant.', 429, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const ALLOWED_TOOLS = new Set<DelmasToolName>([
      'search_products',
      'get_product_details',
      'search_shops',
      'get_shop_catalog',
      'get_offers_and_categories',
    ]);

    const rawCalls: Array<{ tool: string; args?: Record<string, any> }> = Array.isArray(body?.calls)
      ? body.calls.slice(0, 3)
      : body?.tool
      ? [{ tool: String(body.tool), args: body.args || {} }]
      : [];

    const validCalls = rawCalls.filter((c) => ALLOWED_TOOLS.has(String(c?.tool) as DelmasToolName));
    if (validCalls.length === 0) {
      return errorResponse('Outil de recherche non reconnu.', 400, origin);
    }

    const results = await Promise.all(
      validCalls.map((c) =>
        executeDelmasShoppingTool(db, c.tool as DelmasToolName, c.args || {}, actor.userId).catch((err) => ({
          tool: c.tool as DelmasToolName,
          summaryText: `Erreur temporaire sur ${c.tool}: ${String((err as any)?.message || 'indisponible')}`,
          products: [],
          shops: [],
        }))
      )
    );

    const mergedProductsMap = new Map<string, any>();
    const mergedShopsMap = new Map<string, any>();
    for (const r of results) {
      for (const p of r.products || []) mergedProductsMap.set(String(p.id), p);
      for (const s of r.shops || []) mergedShopsMap.set(String(s.id || s.user_id), s);
    }

    return jsonResponse(
      {
        success: true,
        results,
        products: Array.from(mergedProductsMap.values()),
        shops: Array.from(mergedShopsMap.values()),
      },
      200,
      origin
    );
  }

  // 12k. Endpoint rapide /api/cliptok/delmas/catalog-match propulsé par le nouveau moteur D1 FTS5
  if (path === '/api/cliptok/delmas/catalog-match' && method === 'POST') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    if (!checkClipTokRateLimit(actor.userId, 'delmas_catalog', 45)) {
      return errorResponse('Trop de recherches simultanées. Veuillez patienter un instant.', 429, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const rawQuery = sanitizeDelmasCatalogText(body?.query || '', 300);
    const limit = Math.max(1, Math.min(10, Number(body?.limit || 8)));

    const [prodRes, shopRes] = await Promise.all([
      executeDelmasShoppingTool(db, 'search_products', { query: rawQuery, limit }, actor.userId),
      executeDelmasShoppingTool(db, 'search_shops', { query: rawQuery, limit: 4 }, actor.userId),
    ]);

    return jsonResponse(
      {
        success: true,
        isShoppingIntent: prodRes.products.length > 0 || shopRes.shops.length > 0,
        noExactMatch: prodRes.products.length === 0,
        products: prodRes.products,
        shops: shopRes.shops,
      },
      200,
      origin
    );
  }

  // 12l. Génération & amélioration d'images IA dans Assistant Delmas (Cloudflare Workers AI Flux-1-Schnell + R2 privé + crédits IA)
  if (path === '/api/cliptok/delmas/generate-image' && method === 'POST') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);
    if (!checkClipTokRateLimit(actor.userId, 'delmas_gen_image', 12)) {
      return errorResponse('Trop de générations d’images en peu de temps. Veuillez patienter une minute.', 429, origin);
    }

    const aiBinding = ctx.rawEnv?.AI;
    if (!aiBinding || typeof aiBinding.run !== 'function') {
      return errorResponse('Le moteur de génération d’images IA est temporairement indisponible.', 503, origin);
    }
    if (!ctx.bucket) {
      return errorResponse('Stockage R2 indisponible.', 503, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    const rawPrompt = sanitizeDelmasCatalogText(body?.prompt || '', 900);
    if (!rawPrompt || rawPrompt.length < 3) {
      return errorResponse('Veuillez décrire l’image que vous souhaitez générer.', 400, origin);
    }
    const mode = body?.mode === 'enhance' ? 'enhance' : 'generate';
    const convId = String(body?.conversationId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
    const refImgRaw = String(body?.referenceImageBase64 || '').trim();

    // 1. Vérifier le solde de crédits IA StudyCloud (0,5 crédit par image générée)
    const IMAGE_GEN_CREDIT_COST = 0.5;
    try {
      const creditRow: any = await db
        .prepare('SELECT credits_balance, gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ? LIMIT 1')
        .bind(actor.userId)
        .first()
        .catch(() => null);
      if (creditRow) {
        const avail = Math.max(
          Number(creditRow.credits_balance || 0),
          Math.max(0, Number(creditRow.gift_remaining || 0)) + Math.max(0, Number(creditRow.purchased_remaining || 0))
        );
        if (avail < IMAGE_GEN_CREDIT_COST) {
          return jsonResponse(
            {
              success: false,
              code: 'INSUFFICIENT_CREDITS',
              error: 'Solde de crédits IA insuffisant pour générer une image (0,5 crédit requis).',
            },
            402,
            origin
          );
        }
      }
    } catch {}

    // 2. Vérifier le quota stockage StudyCloud avant génération (~500 Ko)
    if (ctx.checkStorageQuota) {
      const quota = await ctx.checkStorageQuota(actor.userId, 512 * 1024);
      if (!quota.allowed) {
        return jsonResponse(
          {
            success: false,
            quotaExceeded: true,
            error: quota.error || "Votre espace de stockage StudyCloud est plein. Libérez de l'espace pour générer une image.",
          },
          403,
          origin
        );
      }
    }

    // 3. Générer ou améliorer l'image via Cloudflare Workers AI
    let imageBytes: Uint8Array | null = null;
    let outMime = 'image/jpeg';
    let outExt = 'jpg';

    // Tentative img2img si mode enhance + image de référence fournie
    if (mode === 'enhance' && refImgRaw) {
      try {
        const decodedRef = decodeBase64DataUrl(refImgRaw);
        if (decodedRef && decodedRef.bytes.byteLength > 0 && decodedRef.bytes.byteLength <= 4 * 1024 * 1024) {
          const img2imgRes: any = await aiBinding.run('@cf/runwayml/stable-diffusion-v1-5-img2img', {
            prompt: `${rawPrompt}, high resolution, crisp details, professional lighting, clean composition`,
            image: Array.from(decodedRef.bytes),
            strength: 0.42,
            guidance: 7.5,
            num_steps: 20,
          });
          if (img2imgRes instanceof ReadableStream) {
            const arrBuf = await new Response(img2imgRes).arrayBuffer();
            if (arrBuf.byteLength > 500) {
              imageBytes = new Uint8Array(arrBuf);
              outMime = 'image/png';
              outExt = 'png';
            }
          } else if (img2imgRes instanceof Uint8Array && img2imgRes.byteLength > 500) {
            imageBytes = img2imgRes;
            outMime = 'image/png';
            outExt = 'png';
          }
        }
      } catch {
        // Fallback transparent vers Flux-1-Schnell haute netteté ci-dessous
      }
    }

    // Moteur principal haute qualité : @cf/black-forest-labs/flux-1-schnell
    if (!imageBytes) {
      try {
        const fluxRes: any = await aiBinding.run('@cf/black-forest-labs/flux-1-schnell', {
          prompt: rawPrompt,
          steps: 6,
        });
        const b64Str = typeof fluxRes?.image === 'string' ? fluxRes.image : '';
        if (b64Str) {
          const bin = atob(b64Str);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          if (arr.byteLength > 500) {
            imageBytes = arr;
            outMime = arr[0] === 0x89 && arr[1] === 0x50 ? 'image/png' : 'image/jpeg';
            outExt = outMime === 'image/png' ? 'png' : 'jpg';
          }
        } else if (fluxRes instanceof ReadableStream) {
          const arrBuf = await new Response(fluxRes).arrayBuffer();
          if (arrBuf.byteLength > 500) {
            imageBytes = new Uint8Array(arrBuf);
            outMime = imageBytes[0] === 0x89 && imageBytes[1] === 0x50 ? 'image/png' : 'image/jpeg';
            outExt = outMime === 'image/png' ? 'png' : 'jpg';
          }
        }
      } catch (err: any) {
        return errorResponse(
          `Impossible de générer l’image pour le moment : ${String(err?.message || 'erreur moteur IA')}`,
          502,
          origin
        );
      }
    }

    if (!imageBytes || imageBytes.byteLength < 500) {
      return errorResponse('La génération d’image n’a retourné aucun visuel exploitable. Réessayez avec une description plus précise.', 502, origin);
    }

    // 4. Stocker l'image en privé dans R2 sous cliptok-delmas/<userId>/ + facturation stockage StudyCloud
    const fileId = `dimg_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const fileName = `Delmas_Image_${Date.now()}.${outExt}`;
    const r2Key = `cliptok-delmas/${actor.userId}/${fileId}_${fileName}`;
    await ctx.bucket.put(r2Key, imageBytes, {
      httpMetadata: { contentType: outMime },
    });

    const fileUrl = `${url.origin}/api/cliptok/delmas/file/${encodeURIComponent(r2Key)}`;
    const nowIso = new Date().toISOString();
    const sizeBytes = imageBytes.byteLength;

    await db
      .prepare(
        `INSERT INTO cliptok_delmas_files
         (id, user_id, conversation_id, file_name, file_type, mime_type, size_bytes, r2_key, file_url, extracted_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(fileId, actor.userId, convId, fileName, 'generated_image', outMime, sizeBytes, r2Key, fileUrl, rawPrompt.slice(0, 1000), nowIso)
      .run();

    await recordUserStorageEntry(db, {
      userId: actor.userId,
      messageId: fileId,
      conversationId: convId ? `delmas_${convId}` : `delmas_${actor.userId}`,
      role: 'sender',
      r2Key,
      r2Bytes: sizeBytes,
      d1Bytes: 280,
    });

    // 5. Déduire 0,5 crédit IA de manière atomique
    try {
      await db
        .prepare(
          `UPDATE user_ai_credits
           SET
             gift_remaining = CASE
               WHEN MAX(0, COALESCE(gift_remaining, 0)) >= ? THEN ROUND(MAX(0, COALESCE(gift_remaining, 0)) - ?, 2)
               ELSE 0
             END,
             purchased_remaining = CASE
               WHEN MAX(0, COALESCE(gift_remaining, 0)) >= ? THEN MAX(0, COALESCE(purchased_remaining, 0))
               ELSE MAX(0, ROUND(MAX(0, COALESCE(purchased_remaining, 0)) - (? - MAX(0, COALESCE(gift_remaining, 0))), 2))
             END,
             credits_balance = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)),
             remaining_credits = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)),
             total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
             last_usage_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        )
        .bind(
          IMAGE_GEN_CREDIT_COST,
          IMAGE_GEN_CREDIT_COST,
          IMAGE_GEN_CREDIT_COST,
          IMAGE_GEN_CREDIT_COST,
          IMAGE_GEN_CREDIT_COST,
          IMAGE_GEN_CREDIT_COST,
          IMAGE_GEN_CREDIT_COST,
          actor.userId
        )
        .run();
    } catch {}

    if (ctx.recalculateUserStorage) {
      const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
      if (ctx.waitUntil) ctx.waitUntil(p);
    }

    return jsonResponse(
      {
        success: true,
        creditsDeducted: IMAGE_GEN_CREDIT_COST,
        file: {
          id: fileId,
          conversationId: convId,
          fileName,
          fileType: 'generated_image',
          mimeType: outMime,
          sizeBytes,
          url: fileUrl,
          extractedText: rawPrompt.slice(0, 500),
          createdAt: nowIso,
        },
      },
      200,
      origin
    );
  }

  return null;
}
