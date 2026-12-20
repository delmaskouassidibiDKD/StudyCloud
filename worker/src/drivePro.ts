/**
 * ============================================================================
 * STUDYCLOUD — ESPACE CLOUD PRO (STUDYCLOUD DRIVE)
 * ============================================================================
 * Backend Cloudflare Worker D1 + R2 orienté entreprise :
 *  - 8 tables relationnelles D1 isolées par owner_id (préfixe dp_)
 *  - Stockage objet 100 % privé dans R2 sous clés non prévisibles `drive-pro/<ownerId>/<fileId>/<versionId>`
 *  - Identité EXCLUSIVEMENT issue du JWT vérifié (`getAuthUser`)
 *  - Permissions vérifiées côté serveur sur chaque opération (propriétaire ou partage Lecteur/Éditeur actif)
 *  - Prévention stricte des cycles de dossiers, validation MIME/extension/taille/quota StudyCloud
 *  - Versioning automatique sur remplacement, liens révocables protégés par mot de passe + expiration
 *  - Corbeille logique + purge R2 définitive + journal d'activité + recalcul unifié du stockage StudyCloud
 * ============================================================================
 */

import { detectForbiddenUploadStrict } from './cloudMediaSecurity';

export interface DriveProQuotaCheckResult {
  allowed: boolean;
  totalAllowedBytes: number;
  totalUsedBytes: number;
  remainingBytes: number;
  totalAllowedMb: number;
  totalUsedMb: number;
  error?: string;
}

export interface DriveProStorageUsage {
  r2FilesCount: number;
  r2Bytes: number;
  activeFilesCount: number;
  trashedFilesCount: number;
  versionsCount: number;
  foldersCount: number;
  sharesCount: number;
  d1RowsCount: number;
  d1TextBytes: number;
  d1EstimatedBytes: number;
  totalBytes: number;
}

export interface DriveProWorkerDeps {
  db: any;
  rawEnv: any;
  origin: string;
  jwtSecret: string;
  getAuthUser: (req: Request) => Promise<any | null>;
  corsHeaders: (origin?: string) => Record<string, string>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  checkStorageQuota?: (userId: string, incomingBytes?: number) => Promise<DriveProQuotaCheckResult>;
  recalculateUserStorage?: (userId: string) => Promise<any>;
}

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 Mo max par fichier en upload direct Worker
const SIGNED_URL_TTL_SECONDS = 15 * 60; // 15 minutes
const SHARE_DOWNLOAD_TTL_SECONDS = 10 * 60; // 10 minutes
const MAX_FOLDER_DEPTH = 32;

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'msp', 'vbs', 'vbe', 'jse', 'wsf', 'wsh',
  'ps1', 'dll', 'sys', 'drv', 'cpl', 'hta', 'reg', 'lnk', 'jar', 'js', 'mjs', 'cjs', 'sh',
  'bash', 'chm', 'url', 'apk', 'dmg', 'iso', 'php', 'phtml', 'asp', 'aspx', 'jsp',
  'docm', 'xlsm', 'pptm', 'swf', 'xhtml',
]);

// Liste blanche stricte des types MIME autorisés en affichage inline (anti-XSS XML/SVG/HTML)
const INLINE_SAFE_MIME_EXACT = new Set([
  'application/pdf',
  'application/json',
  'text/plain',
  'text/csv',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

const SHARE_PAGE_SECURITY_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'ico', 'heic']);
const DOCUMENT_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'rtf', 'odt', 'ods', 'odp']);
const DESIGN_EXTENSIONS = new Set(['fig', 'sketch', 'psd', 'ai', 'eps', 'xd', 'indd', 'svg', 'blend', 'obj', 'stl']);
const PROJECT_EXTENSIONS = new Set(['ts', 'tsx', 'jsx', 'py', 'java', 'go', 'rs', 'c', 'cpp', 'cs', 'rb', 'html', 'css', 'scss', 'json', 'yaml', 'yml', 'toml', 'xml', 'sql', 'zip', 'tar', 'gz', '7z', 'rar']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v', 'ogv']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac']);
const ARCHIVE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz']);

const initializedDriveProDbs = new WeakSet<object>();

// Rate-limiter léger en mémoire (complément rapide) + persistant D1 pour sécurité multi-isolates
const driveProRateBuckets = new Map<string, number[]>();

function checkDriveRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const arr = (driveProRateBuckets.get(key) || []).filter((t) => t > cutoff);
  if (arr.length >= maxRequests) {
    driveProRateBuckets.set(key, arr);
    return false;
  }
  arr.push(now);
  driveProRateBuckets.set(key, arr);
  if (driveProRateBuckets.size > 2000) {
    const first = driveProRateBuckets.keys().next().value;
    if (first) driveProRateBuckets.delete(first);
  }
  return true;
}

async function checkDriveRateLimitD1(
  db: any,
  rawKey: string,
  maxRequests: number,
  windowMs: number
): Promise<boolean> {
  if (!checkDriveRateLimit(rawKey, maxRequests, windowMs)) return false;
  try {
    const keyHash = await sha256HexText(rawKey);
    const now = Date.now();
    const row: any = await db
      .prepare('SELECT attempts, reset_at FROM dp_rate_limits WHERE rate_key = ? LIMIT 1')
      .bind(keyHash)
      .first()
      .catch(() => null);
    if (!row || Number(row.reset_at || 0) <= now) {
      await db
        .prepare(
          `INSERT INTO dp_rate_limits (rate_key, attempts, reset_at) VALUES (?, 1, ?)
           ON CONFLICT(rate_key) DO UPDATE SET attempts = 1, reset_at = excluded.reset_at`
        )
        .bind(keyHash, now + windowMs)
        .run();
      return true;
    }
    const attempts = Number(row.attempts || 0);
    if (attempts >= maxRequests) return false;
    await db
      .prepare('UPDATE dp_rate_limits SET attempts = attempts + 1 WHERE rate_key = ?')
      .bind(keyHash)
      .run();
    return true;
  } catch {
    return true;
  }
}

// ============================================================================
// 1. AUTO-INITIALISATION IDEMPOTENTE DES TABLES D1
// ============================================================================

async function ensureDriveProTables(db: any): Promise<void> {
  if (!db || initializedDriveProDbs.has(db)) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS dp_folders (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      parent_folder_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      category_tag TEXT NOT NULL DEFAULT 'general',
      color TEXT NOT NULL DEFAULT '#F4B94F',
      style_json TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER DEFAULT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dp_folders_owner_parent ON dp_folders(owner_id, parent_folder_id, deleted_at)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_folders_owner_name ON dp_folders(owner_id, name)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_folders_owner_updated ON dp_folders(owner_id, updated_at DESC)`,

    `CREATE TABLE IF NOT EXISTS dp_files (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      folder_id TEXT DEFAULT NULL,
      original_name TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      extension TEXT NOT NULL DEFAULT '',
      category_tag TEXT NOT NULL DEFAULT 'general',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      checksum TEXT NOT NULL DEFAULT '',
      version_id TEXT NOT NULL DEFAULT '',
      version_number INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER DEFAULT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dp_files_owner_folder ON dp_files(owner_id, folder_id, deleted_at)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_files_owner_name ON dp_files(owner_id, original_name)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_files_owner_mime ON dp_files(owner_id, mime_type)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_files_owner_updated ON dp_files(owner_id, updated_at DESC)`,

    `CREATE TABLE IF NOT EXISTS dp_file_versions (
      id TEXT PRIMARY KEY,
      file_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      storage_key TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      checksum TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dp_versions_file ON dp_file_versions(file_id, version_number DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_versions_owner ON dp_file_versions(owner_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS dp_shares (
      id TEXT PRIMARY KEY,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      share_type TEXT NOT NULL DEFAULT 'link',
      permission TEXT NOT NULL DEFAULT 'viewer',
      token_hash TEXT DEFAULT NULL,
      share_code TEXT DEFAULT NULL,
      expires_at INTEGER DEFAULT NULL,
      password_hash TEXT DEFAULT NULL,
      revoked_at INTEGER DEFAULT NULL,
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dp_shares_owner ON dp_shares(created_by, revoked_at, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_shares_code ON dp_shares(share_code)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_shares_resource ON dp_shares(resource_type, resource_id, revoked_at)`,

    `CREATE TABLE IF NOT EXISTS dp_share_recipients (
      id TEXT PRIMARY KEY,
      share_id TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      recipient_user_id TEXT NOT NULL,
      recipient_email TEXT NOT NULL DEFAULT '',
      recipient_name TEXT NOT NULL DEFAULT '',
      permission TEXT NOT NULL DEFAULT 'viewer',
      expires_at INTEGER DEFAULT NULL,
      revoked_at INTEGER DEFAULT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dp_recipients_user ON dp_share_recipients(recipient_user_id, revoked_at)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_recipients_owner ON dp_share_recipients(owner_id, revoked_at)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_recipients_res ON dp_share_recipients(resource_type, resource_id, revoked_at)`,

    `CREATE TABLE IF NOT EXISTS dp_favorites (
      user_id TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, resource_type, resource_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dp_favorites_user ON dp_favorites(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS dp_activities (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      resource_name TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dp_activities_owner ON dp_activities(owner_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_dp_activities_actor ON dp_activities(actor_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS dp_user_preferences (
      user_id TEXT PRIMARY KEY,
      view_mode TEXT NOT NULL DEFAULT 'grid',
      language TEXT NOT NULL DEFAULT 'fr',
      sort_by TEXT NOT NULL DEFAULT 'updated_at',
      sort_dir TEXT NOT NULL DEFAULT 'desc',
      notifications_enabled INTEGER NOT NULL DEFAULT 1,
      activities_cleared_before INTEGER NOT NULL DEFAULT 0,
      card_scale INTEGER NOT NULL DEFAULT 100,
      allow_share_import INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS dp_rate_limits (
      rate_key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 1,
      reset_at INTEGER NOT NULL
    )`,
  ];

  await db.batch(statements.map((sql) => db.prepare(sql)));
  // Migrations douces pour les bases déjà créées avant l'ajout de notifications_enabled / activities_cleared_before / card_scale / allow_share_import
  await db
    .prepare('ALTER TABLE dp_user_preferences ADD COLUMN notifications_enabled INTEGER NOT NULL DEFAULT 1')
    .run()
    .catch(() => {});
  await db
    .prepare('ALTER TABLE dp_user_preferences ADD COLUMN activities_cleared_before INTEGER NOT NULL DEFAULT 0')
    .run()
    .catch(() => {});
  await db
    .prepare('ALTER TABLE dp_user_preferences ADD COLUMN card_scale INTEGER NOT NULL DEFAULT 100')
    .run()
    .catch(() => {});
  await db
    .prepare('ALTER TABLE dp_user_preferences ADD COLUMN allow_share_import INTEGER NOT NULL DEFAULT 0')
    .run()
    .catch(() => {});
  await db
    .prepare('ALTER TABLE dp_folders ADD COLUMN style_json TEXT DEFAULT NULL')
    .run()
    .catch(() => {});
  initializedDriveProDbs.add(db);
}

const VALID_FOLDER_ICON_TYPES = new Set([
  'chart',
  'atom',
  'moon',
  'book',
  'quantum',
  'flask',
  'gear',
  'orbital',
]);

interface SanitizedFolderStyle {
  model: 0 | 1 | 2 | 3 | 4;
  variantId?: string;
  primaryColor: string;
  secondaryColor?: string;
  badge?: string;
  iconType?: string;
  textDark?: boolean;
}

function sanitizeFolderStyle(raw: unknown, fallbackColor = '#F4B94F'): SanitizedFolderStyle | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawModel = Number(obj.model);
  const model: 0 | 1 | 2 | 3 | 4 =
    rawModel === 1 || rawModel === 2 || rawModel === 3 || rawModel === 4 ? rawModel : 0;
  const primaryColor = /^#[0-9a-fA-F]{6}$/.test(String(obj.primaryColor || ''))
    ? String(obj.primaryColor).toUpperCase()
    : (/^#[0-9a-fA-F]{6}$/.test(fallbackColor) ? fallbackColor.toUpperCase() : '#F4B94F');

  const out: SanitizedFolderStyle = { model, primaryColor };
  if (typeof obj.variantId === 'string' && /^[a-zA-Z0-9_-]{1,24}$/.test(obj.variantId.trim())) {
    out.variantId = obj.variantId.trim();
  }
  if (typeof obj.secondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.secondaryColor.trim())) {
    out.secondaryColor = obj.secondaryColor.trim().toUpperCase();
  }
  if (typeof obj.badge === 'string') {
    const cleanBadge = obj.badge
      .replace(/[\u0000-\u001F\u007F<>"'`\\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 28);
    if (cleanBadge) out.badge = cleanBadge;
  }
  if (typeof obj.iconType === 'string' && VALID_FOLDER_ICON_TYPES.has(obj.iconType.trim())) {
    out.iconType = obj.iconType.trim();
  }
  if (obj.textDark !== undefined) {
    out.textDark = Boolean(obj.textDark);
  }
  return out;
}

function parseStoredFolderStyle(rawJson: unknown, fallbackColor = '#F4B94F'): SanitizedFolderStyle | null {
  if (!rawJson || typeof rawJson !== 'string') return null;
  try {
    const parsed = JSON.parse(rawJson);
    return sanitizeFolderStyle(parsed, fallbackColor);
  } catch {
    return null;
  }
}

function normalizeIdentityName(input: unknown): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

// ============================================================================
// 2. UTILITAIRES SÉCURITÉ, VALIDATION, CRYPTO & R2
// ============================================================================

function getPrimaryBucket(rawEnv: any): any {
  return rawEnv?.BUCKET || rawEnv?.MON_R2_STUDYCLOUD || null;
}

function genId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

function genShareCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function safeDecodeUriComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function escapeSqlLike(q: string): string {
  return q.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function parseSafeInt(raw: string | null, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function buildContentDispositionHeader(disposition: 'inline' | 'attachment', filename: string): string {
  const clean = String(filename || 'fichier').replace(/[\r\n"]/g, '_').trim() || 'fichier';
  const asciiFallback = clean
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;]/g, '_')
    .trim() || 'fichier';
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function isSafeInlineMime(mimeType: string): boolean {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (!base) return false;
  if (INLINE_SAFE_MIME_EXACT.has(base)) return true;
  if (base.startsWith('audio/') || base.startsWith('video/')) return true;
  return false;
}

function sanitizeItemName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/:"*?<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned;
}

function extractExtension(filename: string): string {
  // Supprime les points/espaces finaux pour bloquer les bypass du type "malware.exe."
  const base = String(filename || '').trim().replace(/[\s.]+$/g, '');
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
}

function hasBlockedExtension(filename: string): string | null {
  const ext = extractExtension(filename);
  if (ext && BLOCKED_EXTENSIONS.has(ext)) return ext;
  return null;
}

function inferCategoryTagFromFile(filename: string, mimeType = ''): string {
  const ext = extractExtension(filename);
  const mime = String(mimeType || '').toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext) || (mime.startsWith('image/') && !mime.includes('svg'))) return 'images';
  if (DOCUMENT_EXTENSIONS.has(ext) || mime.includes('pdf') || mime.includes('word') || mime.includes('excel') || mime.includes('spreadsheet') || mime.includes('presentation') || mime.startsWith('text/')) {
    return 'documents';
  }
  if (DESIGN_EXTENSIONS.has(ext) || mime.includes('svg')) return 'design';
  if (PROJECT_EXTENSIONS.has(ext)) return 'projects';
  return 'other';
}

function matchesTypeFilter(file: { extension?: string; mime_type?: string }, typeFilter: string): boolean {
  const tf = String(typeFilter || 'all').toLowerCase();
  if (!tf || tf === 'all') return true;
  const ext = String(file.extension || '').toLowerCase();
  const mime = String(file.mime_type || '').toLowerCase();
  switch (tf) {
    case 'pdf':
      return ext === 'pdf' || mime === 'application/pdf';
    case 'doc':
      return ext === 'doc' || ext === 'docx' || ext === 'odt' || ext === 'rtf' || mime.includes('word');
    case 'xls':
      return ext === 'xls' || ext === 'xlsx' || ext === 'csv' || ext === 'ods' || mime.includes('spreadsheet') || mime.includes('excel');
    case 'ppt':
      return ext === 'ppt' || ext === 'pptx' || ext === 'odp' || mime.includes('presentation') || mime.includes('powerpoint');
    case 'image':
      return IMAGE_EXTENSIONS.has(ext) || mime.startsWith('image/');
    case 'video':
      return VIDEO_EXTENSIONS.has(ext) || mime.startsWith('video/');
    case 'audio':
      return AUDIO_EXTENSIONS.has(ext) || mime.startsWith('audio/');
    case 'archive':
      return ARCHIVE_EXTENSIONS.has(ext) || mime.includes('zip') || mime.includes('tar') || mime.includes('compressed');
    case 'text':
      return ext === 'txt' || ext === 'md' || ext === 'json' || ext === 'xml' || mime.startsWith('text/');
    case 'other':
      return (
        ext !== 'pdf' &&
        !DOCUMENT_EXTENSIONS.has(ext) &&
        !IMAGE_EXTENSIONS.has(ext) &&
        !VIDEO_EXTENSIONS.has(ext) &&
        !AUDIO_EXTENSIONS.has(ext) &&
        !ARCHIVE_EXTENSIONS.has(ext) &&
        !['json', 'xml'].includes(ext) &&
        !mime.startsWith('text/')
      );
    default:
      return true;
  }
}

function matchesCategoryView(
  item: { extension?: string; mime_type?: string; category_tag?: string },
  category: string
): boolean {
  const cat = String(category || 'files').toLowerCase();
  if (!cat || cat === 'files' || cat === 'all') return true;
  const tag = String(item.category_tag || '').toLowerCase();
  const ext = String(item.extension || '').toLowerCase();
  const mime = String(item.mime_type || '').toLowerCase();

  switch (cat) {
    case 'images':
      return tag === 'images' || IMAGE_EXTENSIONS.has(ext) || (mime.startsWith('image/') && !mime.includes('svg'));
    case 'documents':
      return tag === 'documents' || DOCUMENT_EXTENSIONS.has(ext) || mime === 'application/pdf' || mime.includes('word') || mime.includes('excel') || mime.includes('spreadsheet') || mime.includes('presentation');
    case 'projects':
      return tag === 'projects' || PROJECT_EXTENSIONS.has(ext);
    case 'design':
      return tag === 'design' || DESIGN_EXTENSIONS.has(ext) || mime.includes('svg');
    case 'other':
      return (
        tag === 'other' ||
        (!IMAGE_EXTENSIONS.has(ext) &&
          !DOCUMENT_EXTENSIONS.has(ext) &&
          !DESIGN_EXTENSIONS.has(ext) &&
          !PROJECT_EXTENSIONS.has(ext) &&
          tag !== 'images' &&
          tag !== 'documents' &&
          tag !== 'projects' &&
          tag !== 'design')
      );
    default:
      return true;
  }
}

function isSafeDriveProR2Key(key: string, ownerId?: string): boolean {
  if (!key || typeof key !== 'string') return false;
  if (key.includes('..') || key.includes('\0') || key.includes('\\')) return false;
  if (!key.startsWith('drive-pro/')) return false;
  if (ownerId && !key.startsWith(`drive-pro/${ownerId}/`)) return false;
  return true;
}

async function sha256HexBytes(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data instanceof Uint8Array ? data : new Uint8Array(data));
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

async function sha256HexText(input: string): Promise<string> {
  return sha256HexBytes(new TextEncoder().encode(input));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function derivePbkdf2Hex(password: string, saltHex: string, iterations = 100_000): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = new Uint8Array(saltHex.length / 2);
  for (let i = 0; i < saltBytes.length; i++) {
    saltBytes[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16);
  }
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const out = new Uint8Array(bits);
  let hex = '';
  for (let i = 0; i < out.length; i++) hex += out[i].toString(16).padStart(2, '0');
  return hex;
}

async function hashSharePassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  let salt = '';
  for (let i = 0; i < saltBytes.length; i++) salt += saltBytes[i].toString(16).padStart(2, '0');
  const digest = await derivePbkdf2Hex(password, salt, 100_000);
  return `v2:${salt}:${digest}`;
}

async function verifySharePassword(password: string, storedHash: string | null | undefined): Promise<boolean> {
  if (!storedHash) return true;
  const parts = String(storedHash).split(':');
  if (parts.length !== 3) return false;
  const [ver, salt, expected] = parts;
  if (ver === 'v2') {
    const actual = await derivePbkdf2Hex(password, salt, 100_000);
    return constantTimeEqual(actual, expected);
  }
  if (ver === 'v1') {
    const actual = await sha256HexText(`dp_pwd_v1:${salt}:${password}`);
    return constantTimeEqual(actual, expected);
  }
  return false;
}

async function signPayload(payload: string, secret: string): Promise<string> {
  if (!secret || !secret.trim()) {
    throw new Error('DRIVE_PRO_HMAC_SECRET_MISSING');
  }
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(payload));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

async function buildSignedFileUrl(params: {
  baseUrl: string;
  fileId: string;
  versionId: string;
  storageKey: string;
  disposition: 'inline' | 'attachment';
  filename?: string;
  jwtSecret: string;
  ttlSeconds?: number;
}): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds || SIGNED_URL_TTL_SECONDS);
  const payload = `${params.fileId}|${params.versionId}|${params.storageKey}|${params.disposition}|${exp}`;
  const sig = await signPayload(payload, params.jwtSecret);
  const qs = new URLSearchParams({
    v: params.versionId,
    d: params.disposition,
    exp: String(exp),
    sig,
  });
  return `${params.baseUrl}/api/drive-pro/media/${encodeURIComponent(params.fileId)}?${qs.toString()}`;
}

async function verifySignedFileUrl(params: {
  fileId: string;
  versionId: string;
  storageKey: string;
  disposition: string;
  expStr: string;
  sig: string;
  jwtSecret: string;
}): Promise<boolean> {
  const exp = Number(params.expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = `${params.fileId}|${params.versionId}|${params.storageKey}|${params.disposition}|${exp}`;
  const expected = await signPayload(payload, params.jwtSecret);
  return constantTimeEqual(expected, params.sig);
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytesHuman(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b === 0) return '0 o';
  const units = ['o', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  const val = b / Math.pow(1024, idx);
  return `${val >= 100 ? Math.round(val) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

function appendSuffixBeforeExt(filename: string, index: number): string {
  const dot = filename.lastIndexOf('.');
  if (dot > 0) {
    return `${filename.slice(0, dot)} (${index})${filename.slice(dot)}`;
  }
  return `${filename} (${index})`;
}

async function logActivity(
  db: any,
  params: {
    actorId: string;
    ownerId: string;
    action: string;
    resourceType: 'file' | 'folder' | 'share';
    resourceId: string;
    resourceName: string;
    metadata?: Record<string, any>;
  }
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO dp_activities (id, actor_id, owner_id, action, resource_type, resource_id, resource_name, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        genId('act'),
        params.actorId,
        params.ownerId,
        params.action,
        params.resourceType,
        params.resourceId,
        String(params.resourceName || '').slice(0, 180),
        JSON.stringify(params.metadata || {}).slice(0, 800),
        Date.now()
      )
      .run();
  } catch {
    // Non-bloquant
  }
}

// ============================================================================
// 3. INTÉGRITÉ ARBRE DOSSIERS & CONTRÔLE DE PERMISSIONS SERVEUR
// ============================================================================

async function isDescendantOrSelf(
  db: any,
  ownerId: string,
  folderId: string,
  candidateTargetParentId: string | null
): Promise<boolean> {
  if (!candidateTargetParentId) return false;
  if (candidateTargetParentId === folderId) return true;
  let current: string | null = candidateTargetParentId;
  const visited = new Set<string>([folderId]);
  for (let depth = 0; depth < MAX_FOLDER_DEPTH && current; depth++) {
    if (visited.has(current)) return true;
    visited.add(current);
    const row: any = await db
      .prepare('SELECT parent_folder_id FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
      .bind(current, ownerId)
      .first()
      .catch(() => null);
    if (!row) return false;
    if (row.parent_folder_id === folderId) return true;
    current = row.parent_folder_id ? String(row.parent_folder_id) : null;
  }
  // Fail-closed : si l'arborescence dépasse MAX_FOLDER_DEPTH, refuser le déplacement
  return current !== null;
}

async function getFolderDepth(db: any, ownerId: string, folderId: string | null): Promise<number> {
  if (!folderId) return 0;
  let depth = 0;
  let current: string | null = folderId;
  const seen = new Set<string>();
  while (current && depth <= MAX_FOLDER_DEPTH) {
    if (seen.has(current)) return MAX_FOLDER_DEPTH + 1;
    seen.add(current);
    depth++;
    const row: any = await db
      .prepare('SELECT parent_folder_id FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
      .bind(current, ownerId)
      .first()
      .catch(() => null);
    if (!row) break;
    current = row.parent_folder_id ? String(row.parent_folder_id) : null;
  }
  return depth;
}

async function collectFolderSubtreeIds(
  db: any,
  ownerId: string,
  rootFolderId: string,
  onlyActive = false
): Promise<string[]> {
  const { results } = await db
    .prepare(
      onlyActive
        ? 'SELECT id, parent_folder_id FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL'
        : 'SELECT id, parent_folder_id FROM dp_folders WHERE owner_id = ?'
    )
    .bind(ownerId)
    .all()
    .catch(() => ({ results: [] }));
  const byParent = new Map<string, string[]>();
  for (const r of results || []) {
    const p = r.parent_folder_id ? String(r.parent_folder_id) : '';
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p)!.push(String(r.id));
  }
  const out: string[] = [];
  const queue = [rootFolderId];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    out.push(cur);
    const children = byParent.get(cur) || [];
    for (const c of children) queue.push(c);
  }
  return out;
}

async function checkUserResourceAccess(
  db: any,
  userId: string,
  resourceType: 'file' | 'folder',
  resourceId: string
): Promise<{
  allowed: boolean;
  role: 'owner' | 'editor' | 'viewer' | null;
  ownerId: string | null;
  record: any | null;
}> {
  const table = resourceType === 'file' ? 'dp_files' : 'dp_folders';
  const record: any = await db
    .prepare(`SELECT * FROM ${table} WHERE id = ? LIMIT 1`)
    .bind(resourceId)
    .first()
    .catch(() => null);
  if (!record) return { allowed: false, role: null, ownerId: null, record: null };

  const ownerId = String(record.owner_id);
  if (ownerId === userId) {
    return { allowed: true, role: 'owner', ownerId, record };
  }
  if (record.deleted_at) {
    return { allowed: false, role: null, ownerId, record: null };
  }

  const now = Date.now();
  // 1. Partage direct sur cette ressource
  const directShare: any = await db
    .prepare(
      `SELECT permission, expires_at FROM dp_share_recipients
       WHERE resource_type = ? AND resource_id = ? AND recipient_user_id = ? AND revoked_at IS NULL
       LIMIT 1`
    )
    .bind(resourceType, resourceId, userId)
    .first()
    .catch(() => null);
  if (directShare && (!directShare.expires_at || Number(directShare.expires_at) > now)) {
    return {
      allowed: true,
      role: directShare.permission === 'editor' ? 'editor' : 'viewer',
      ownerId,
      record,
    };
  }

  // 2. Héritage d'un dossier ancêtre partagé avec l'utilisateur (vérifie deleted_at AVANT partage)
  let ancestorId: string | null =
    resourceType === 'file'
      ? (record.folder_id ? String(record.folder_id) : null)
      : (record.parent_folder_id ? String(record.parent_folder_id) : null);

  for (let depth = 0; depth < MAX_FOLDER_DEPTH && ancestorId; depth++) {
    const parentRow: any = await db
      .prepare('SELECT parent_folder_id, deleted_at FROM dp_folders WHERE id = ? LIMIT 1')
      .bind(ancestorId)
      .first()
      .catch(() => null);
    if (!parentRow || parentRow.deleted_at) break;

    const folderShare: any = await db
      .prepare(
        `SELECT permission, expires_at FROM dp_share_recipients
         WHERE resource_type = 'folder' AND resource_id = ? AND recipient_user_id = ? AND revoked_at IS NULL
         LIMIT 1`
      )
      .bind(ancestorId, userId)
      .first()
      .catch(() => null);
    if (folderShare && (!folderShare.expires_at || Number(folderShare.expires_at) > now)) {
      return {
        allowed: true,
        role: folderShare.permission === 'editor' ? 'editor' : 'viewer',
        ownerId,
        record,
      };
    }
    ancestorId = parentRow.parent_folder_id ? String(parentRow.parent_folder_id) : null;
  }

  return { allowed: false, role: null, ownerId, record: null };
}

async function buildFolderBreadcrumbs(
  db: any,
  folderId: string | null,
  ownerId: string,
  viewerUserId?: string
): Promise<Array<{ id: string; name: string }>> {
  if (!folderId) return [];
  const trail: Array<{ id: string; name: string }> = [];
  let current: string | null = folderId;
  const seen = new Set<string>();
  const isOwner = !viewerUserId || viewerUserId === ownerId;
  const now = Date.now();

  for (let i = 0; i < MAX_FOLDER_DEPTH && current; i++) {
    if (seen.has(current)) break;
    seen.add(current);
    const row: any = await db
      .prepare('SELECT id, name, parent_folder_id FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
      .bind(current, ownerId)
      .first()
      .catch(() => null);
    if (!row) break;
    trail.unshift({ id: String(row.id), name: String(row.name) });

    // Anti-fuite ancêtres privés : pour un collaborateur, s'arrêter dès qu'on atteint le dossier partagé racine
    if (!isOwner && viewerUserId) {
      const directShare: any = await db
        .prepare(
          `SELECT id, expires_at FROM dp_share_recipients
           WHERE resource_type = 'folder' AND resource_id = ? AND recipient_user_id = ? AND revoked_at IS NULL
           LIMIT 1`
        )
        .bind(current, viewerUserId)
        .first()
        .catch(() => null);
      if (directShare && (!directShare.expires_at || Number(directShare.expires_at) > now)) {
        break;
      }
    }

    current = row.parent_folder_id ? String(row.parent_folder_id) : null;
  }
  return trail;
}

async function computeFolderRecursiveStats(
  db: any,
  ownerId: string,
  includeTrashed = false
): Promise<Map<string, { sizeBytes: number; itemsCount: number }>> {
  const [foldersRes, filesRes] = await Promise.all([
    db
      .prepare(
        includeTrashed
          ? 'SELECT id, parent_folder_id FROM dp_folders WHERE owner_id = ?'
          : 'SELECT id, parent_folder_id FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL'
      )
      .bind(ownerId)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare(
        includeTrashed
          ? 'SELECT folder_id, size_bytes FROM dp_files WHERE owner_id = ?'
          : 'SELECT folder_id, size_bytes FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL'
      )
      .bind(ownerId)
      .all()
      .catch(() => ({ results: [] })),
  ]);

  const parentOf = new Map<string, string | null>();
  const stats = new Map<string, { sizeBytes: number; itemsCount: number }>();

  for (const f of foldersRes?.results || []) {
    const id = String(f.id);
    parentOf.set(id, f.parent_folder_id ? String(f.parent_folder_id) : null);
    stats.set(id, { sizeBytes: 0, itemsCount: 0 });
  }

  // Compter chaque sous-dossier dans son parent direct
  for (const [, p] of parentOf.entries()) {
    if (p && stats.has(p)) {
      stats.get(p)!.itemsCount += 1;
    }
  }

  // Propager la taille de chaque fichier à tous ses dossiers ancêtres
  for (const file of filesRes?.results || []) {
    let cur = file.folder_id ? String(file.folder_id) : null;
    const sz = Number(file.size_bytes || 0);
    let direct = true;
    const visited = new Set<string>();
    while (cur && stats.has(cur) && !visited.has(cur)) {
      visited.add(cur);
      const st = stats.get(cur)!;
      st.sizeBytes += sz;
      if (direct) {
        st.itemsCount += 1;
        direct = false;
      }
      cur = parentOf.get(cur) || null;
    }
  }

  return stats;
}

// ============================================================================
// 4. CALCUL UNIFIÉ DU STOCKAGE STUDYCLOUD (D1 + R2)
// ============================================================================

export async function computeDriveProStorageUsage(
  db: any,
  userId: string,
  _rawEnv?: any
): Promise<DriveProStorageUsage> {
  const empty: DriveProStorageUsage = {
    r2FilesCount: 0,
    r2Bytes: 0,
    activeFilesCount: 0,
    trashedFilesCount: 0,
    versionsCount: 0,
    foldersCount: 0,
    sharesCount: 0,
    d1RowsCount: 0,
    d1TextBytes: 0,
    d1EstimatedBytes: 0,
    totalBytes: 0,
  };
  if (!db || !userId) return empty;
  try {
    await ensureDriveProTables(db);
    const [filesRow, versionsRow, foldersRow, sharesRow, recRow, favRow, actRow, prefRow]: any[] = await Promise.all([
      db
        .prepare(
          `SELECT
             COUNT(*) as totalCnt,
             SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) as activeCnt,
             SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) as trashedCnt,
             COALESCE(SUM(size_bytes), 0) as currentBytes,
             COALESCE(SUM(LENGTH(original_name) + LENGTH(storage_key) + LENGTH(mime_type) + LENGTH(checksum)), 0) as textBytes
           FROM dp_files WHERE owner_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT
             COUNT(*) as cnt,
             COALESCE(SUM(size_bytes), 0) as totalVersionBytes,
             COALESCE(SUM(LENGTH(original_name) + LENGTH(storage_key)), 0) as textBytes
           FROM dp_file_versions WHERE owner_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(name) + LENGTH(category_tag) + LENGTH(COALESCE(style_json,''))), 0) as textBytes
           FROM dp_folders WHERE owner_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(share_code,'')) + LENGTH(resource_id)), 0) as textBytes
           FROM dp_shares WHERE created_by = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(recipient_email,'')) + LENGTH(COALESCE(recipient_name,''))), 0) as textBytes
           FROM dp_share_recipients WHERE owner_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(resource_type) + LENGTH(resource_id)), 0) as textBytes
           FROM dp_favorites WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(action) + LENGTH(resource_type) + LENGTH(resource_name) + LENGTH(metadata_json)), 0) as textBytes
           FROM dp_activities WHERE owner_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(view_mode) + LENGTH(language) + LENGTH(sort_by) + LENGTH(sort_dir)), 0) as textBytes
           FROM dp_user_preferences WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({})),
    ]);

    // Les versions contiennent toutes les révisions R2 stockées (y compris courante) -> prendre max(versions, current) pour éviter le double comptage
    const versionsBytes = Number(versionsRow?.totalVersionBytes || 0);
    const currentBytes = Number(filesRow?.currentBytes || 0);
    const r2Bytes = Math.max(versionsBytes, currentBytes);
    const r2FilesCount = Math.max(Number(versionsRow?.cnt || 0), Number(filesRow?.totalCnt || 0));

    const totalSharesCount = Number(sharesRow?.cnt || 0) + Number(recRow?.cnt || 0);

    const d1RowsCount =
      Number(filesRow?.totalCnt || 0) +
      Number(versionsRow?.cnt || 0) +
      Number(foldersRow?.cnt || 0) +
      totalSharesCount +
      Number(favRow?.cnt || 0) +
      Number(actRow?.cnt || 0) +
      Number(prefRow?.cnt || 0);

    const d1TextBytes =
      Number(filesRow?.textBytes || 0) +
      Number(versionsRow?.textBytes || 0) +
      Number(foldersRow?.textBytes || 0) +
      Number(sharesRow?.textBytes || 0) +
      Number(recRow?.textBytes || 0) +
      Number(favRow?.textBytes || 0) +
      Number(actRow?.textBytes || 0) +
      Number(prefRow?.textBytes || 0);

    const d1EstimatedBytes = d1RowsCount > 0 ? d1TextBytes + d1RowsCount * 160 : 0;

    return {
      r2FilesCount,
      r2Bytes,
      activeFilesCount: Number(filesRow?.activeCnt || 0),
      trashedFilesCount: Number(filesRow?.trashedCnt || 0),
      versionsCount: Number(versionsRow?.cnt || 0),
      foldersCount: Number(foldersRow?.cnt || 0),
      sharesCount: totalSharesCount,
      d1RowsCount,
      d1TextBytes,
      d1EstimatedBytes,
      totalBytes: r2Bytes + d1EstimatedBytes,
    };
  } catch {
    return empty;
  }
}

// ============================================================================
// 5. PAGE AUTONOME PUBLIQUE POUR LIENS DE PARTAGE (`/drive-share/:code`)
// ============================================================================

function renderDriveShareHtml(params: {
  code: string;
  title: string;
  resourceType: 'file' | 'folder';
  ownerName: string;
  requiresPassword: boolean;
  expired?: boolean;
  notFound?: boolean;
  errorMsg?: string;
  files?: Array<{ id: string; name: string; sizeBytes: number; extension: string; downloadUrl: string }>;
  expiresAt?: number | null;
}): string {
  const { code, title, resourceType, ownerName, requiresPassword, expired, notFound, errorMsg, files = [], expiresAt } = params;
  const safeTitle = escapeHtml(title || 'Partage sécurisé');
  const safeOwner = escapeHtml(ownerName || 'Utilisateur StudyCloud');
  const safeCode = encodeURIComponent(code);

  let bodyInner = '';
  if (notFound) {
    bodyInner = `
      <div class="card center">
        <div class="badge err">Lien introuvable ou révoqué</div>
        <h1>Ce lien de partage n’est plus disponible</h1>
        <p class="muted">Le propriétaire a peut-être révoqué ce lien ou supprimé la ressource partagée.</p>
      </div>`;
  } else if (expired) {
    bodyInner = `
      <div class="card center">
        <div class="badge warn">Lien expiré</div>
        <h1>${safeTitle}</h1>
        <p class="muted">La date limite d’accès à ce partage est dépassée. Demandez un nouveau lien au propriétaire.</p>
      </div>`;
  } else if (requiresPassword) {
    bodyInner = `
      <div class="card">
        <div class="badge lock">Accès protégé par mot de passe</div>
        <h1>${safeTitle}</h1>
        <p class="muted">Partagé par <strong>${safeOwner}</strong> · Lecture seule</p>
        ${errorMsg ? `<div class="alert">${escapeHtml(errorMsg)}</div>` : ''}
        <form method="POST" action="/drive-share/${safeCode}/unlock" class="form">
          <label for="pwd">Mot de passe</label>
          <input id="pwd" name="password" type="password" required placeholder="Saisissez le mot de passe" autofocus />
          <button type="submit" class="btn primary">Déverrouiller l’accès</button>
        </form>
      </div>`;
  } else {
    const rows = files
      .map(
        (f) => `
        <div class="file-row">
          <div class="file-meta">
            <span class="ext">${escapeHtml((f.extension || 'FILE').toUpperCase().slice(0, 4))}</span>
            <div>
              <div class="file-name">${escapeHtml(f.name)}</div>
              <div class="file-size">${escapeHtml(formatBytesHuman(f.sizeBytes))}</div>
            </div>
          </div>
          <a href="${escapeHtml(f.downloadUrl)}" class="btn primary sm">Télécharger</a>
        </div>`
      )
      .join('');
    bodyInner = `
      <div class="card">
        <div class="header-row">
          <div>
            <div class="badge ok">${resourceType === 'folder' ? 'Dossier partagé' : 'Fichier partagé'} · Lecture seule</div>
            <h1>${safeTitle}</h1>
            <p class="muted">Partagé par <strong>${safeOwner}</strong>${
      expiresAt ? ` · Expire le ${new Date(expiresAt).toLocaleDateString('fr-FR')}` : ''
    }</p>
          </div>
        </div>
        <div class="list">${rows || '<p class="muted">Aucun fichier dans ce dossier.</p>'}</div>
      </div>`;
  }

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle} — Espace Cloud Pro</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;background:#172630;color:#E7EDF2;font-family:Inter,-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px}
    .brand{display:flex;align-items:center;gap:10px;margin-bottom:20px;font-weight:600;color:#E7EDF2;font-size:15px}
    .brand-dot{width:28px;height:28px;border-radius:7px;background:linear-gradient(135deg,#1457E8,#29B8D7);display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;color:#fff}
    .card{width:100%;max-width:560px;background:#202D39;border:1px solid #2B3B47;border-radius:10px;padding:28px}
    .center{text-align:center}
    h1{margin:10px 0 6px;font-size:20px;line-height:1.3;word-break:break-word}
    .muted{color:#9AAAB6;font-size:13px;margin:0 0 18px}
    .badge{display:inline-block;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:600;letter-spacing:.02em}
    .badge.ok{background:rgba(24,199,106,.14);color:#18C76A;border:1px solid rgba(24,199,106,.3)}
    .badge.lock{background:rgba(20,87,232,.18);color:#60A5FA;border:1px solid rgba(23,100,245,.35)}
    .badge.warn{background:rgba(244,185,79,.16);color:#F4B94F;border:1px solid rgba(244,185,79,.35)}
    .badge.err{background:rgba(232,94,85,.16);color:#E85E55;border:1px solid rgba(232,94,85,.35)}
    .alert{background:rgba(232,94,85,.15);border:1px solid rgba(232,94,85,.4);color:#FCA5A5;padding:10px 12px;border-radius:7px;font-size:13px;margin-bottom:14px}
    .form{display:flex;flex-direction:column;gap:10px}
    label{font-size:12px;color:#9AAAB6;font-weight:500}
    input{background:#172630;border:1px solid #2B3B47;border-radius:7px;padding:11px 12px;color:#E7EDF2;font-size:14px;outline:none}
    input:focus{border-color:#1764F5}
    .btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;border:none;border-radius:7px;padding:10px 16px;font-size:13px;font-weight:600;cursor:pointer}
    .btn.primary{background:#1457E8;color:#fff}
    .btn.primary:hover{background:#1764F5}
    .btn.sm{padding:8px 13px;font-size:12px;flex-shrink:0}
    .list{display:flex;flex-direction:column;gap:10px}
    .file-row{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#22313D;border:1px solid #2B3B47;border-radius:8px;padding:12px 14px}
    .file-meta{display:flex;align-items:center;gap:12px;min-width:0}
    .ext{width:40px;height:40px;border-radius:7px;background:#1D2B36;border:1px solid #2B3B47;color:#29B8D7;font-weight:700;font-size:11px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
    .file-name{font-size:13px;font-weight:600;color:#E7EDF2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:300px}
    .file-size{font-size:11px;color:#9AAAB6;margin-top:2px}
    .foot{margin-top:18px;font-size:11px;color:#6C8090}
  </style>
</head>
<body>
  <div class="brand"><span class="brand-dot">SC</span> Espace Cloud Pro · StudyCloud Drive</div>
  ${bodyInner}
  <div class="foot">Stockage cloud privé sécurisé · StudyCloud</div>
</body>
</html>`;
}

// ============================================================================
// 6. ROUTEUR PRINCIPAL (`/api/drive-pro/*` & `/drive-share/*`)
// ============================================================================

export async function handleDriveProRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: DriveProWorkerDeps
): Promise<Response | null> {
  const { db, rawEnv, origin, jwtSecret, getAuthUser, corsHeaders, jsonResponse, errorResponse } = deps;

  if (!path.startsWith('/api/drive-pro/') && !path.startsWith('/drive-share/')) {
    return null;
  }

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (!db) {
    return errorResponse('Base de données StudyCloud indisponible.', 503, origin);
  }

  await ensureDriveProTables(db);
  const bucket = getPrimaryBucket(rawEnv);
  const workerOrigin = url.origin;

  // --------------------------------------------------------------------------
  // A. PORTAIL PUBLIC SÉCURISÉ POUR LIENS DE PARTAGE (`/drive-share/:code...`)
  // --------------------------------------------------------------------------
  if (path.startsWith('/drive-share/')) {
    const parts = path.split('/').filter(Boolean); // ['drive-share', code, sub?]
    const decodedCode = safeDecodeUriComponent(parts[1] || '');
    const code = (decodedCode || '').trim();
    const sub = parts[2] || '';

    // Rejeter les sous-chemins inconnus ou mal encodés (404/400)
    if (!code || parts.length > 3 || (sub && sub !== 'unlock')) {
      return new Response(
        renderDriveShareHtml({ code: '', title: '', resourceType: 'file', ownerName: '', requiresPassword: false, notFound: true }),
        { status: decodedCode === null ? 400 : 404, headers: SHARE_PAGE_SECURITY_HEADERS }
      );
    }

    const share: any = await db
      .prepare('SELECT * FROM dp_shares WHERE share_code = ? AND share_type = ? LIMIT 1')
      .bind(code, 'link')
      .first()
      .catch(() => null);

    if (!share || share.revoked_at) {
      return new Response(
        renderDriveShareHtml({ code, title: '', resourceType: 'file', ownerName: '', requiresPassword: false, notFound: true }),
        { status: 404, headers: SHARE_PAGE_SECURITY_HEADERS }
      );
    }

    const now = Date.now();
    const isExpired = Boolean(share.expires_at && Number(share.expires_at) <= now);
    const ownerRow: any = await db
      .prepare('SELECT name FROM users WHERE id = ? LIMIT 1')
      .bind(share.created_by)
      .first()
      .catch(() => null);
    // Ne jamais exposer publiquement l'adresse e-mail du propriétaire
    const ownerName = String(ownerRow?.name || '').trim() || 'Utilisateur StudyCloud';

    let resourceTitle = 'Ressource partagée';
    let targetFiles: Array<{ row: any; displayName: string }> = [];

    if (share.resource_type === 'file') {
      const f: any = await db
        .prepare('SELECT * FROM dp_files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(share.resource_id, share.created_by)
        .first()
        .catch(() => null);
      if (!f) {
        return new Response(
          renderDriveShareHtml({ code, title: '', resourceType: 'file', ownerName, requiresPassword: false, notFound: true }),
          { status: 404, headers: SHARE_PAGE_SECURITY_HEADERS }
        );
      }
      resourceTitle = String(f.original_name);
      targetFiles = [{ row: f, displayName: String(f.original_name) }];
    } else {
      const folder: any = await db
        .prepare('SELECT * FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(share.resource_id, share.created_by)
        .first()
        .catch(() => null);
      if (!folder) {
        return new Response(
          renderDriveShareHtml({ code, title: '', resourceType: 'folder', ownerName, requiresPassword: false, notFound: true }),
          { status: 404, headers: SHARE_PAGE_SECURITY_HEADERS }
        );
      }
      resourceTitle = String(folder.name);
      // Parcours récursif des sous-dossiers actifs du dossier partagé
      const subtreeIds = await collectFolderSubtreeIds(db, String(share.created_by), String(folder.id), true);
      const { results: activeFolders } = await db
        .prepare('SELECT id, name, parent_folder_id FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL')
        .bind(share.created_by)
        .all()
        .catch(() => ({ results: [] }));
      const fMap = new Map<string, { name: string; parent: string | null }>();
      for (const af of activeFolders || []) {
        fMap.set(String(af.id), { name: String(af.name), parent: af.parent_folder_id ? String(af.parent_folder_id) : null });
      }
      const relPrefixFor = (fid: string): string => {
        const segs: string[] = [];
        let cur: string | null = fid;
        for (let i = 0; i < MAX_FOLDER_DEPTH && cur && cur !== String(folder.id); i++) {
          const info = fMap.get(cur);
          if (!info) break;
          segs.unshift(info.name);
          cur = info.parent;
        }
        return segs.join('/');
      };

      const collected: Array<{ row: any; displayName: string }> = [];
      for (const fid of subtreeIds) {
        if (collected.length >= 200) break;
        const { results: fRows } = await db
          .prepare('SELECT * FROM dp_files WHERE folder_id = ? AND owner_id = ? AND deleted_at IS NULL ORDER BY original_name ASC LIMIT 200')
          .bind(fid, share.created_by)
          .all()
          .catch(() => ({ results: [] }));
        const relDir = relPrefixFor(fid);
        for (const row of fRows || []) {
          if (collected.length >= 200) break;
          collected.push({
            row,
            displayName: relDir ? `${relDir}/${row.original_name}` : String(row.original_name),
          });
        }
      }
      targetFiles = collected;
    }

    if (isExpired) {
      return new Response(
        renderDriveShareHtml({
          code,
          title: 'Lien expiré',
          resourceType: share.resource_type,
          ownerName,
          requiresPassword: false,
          expired: true,
        }),
        { status: 410, headers: SHARE_PAGE_SECURITY_HEADERS }
      );
    }

    const buildFilesWithSignedUrls = async () =>
      Promise.all(
        targetFiles.map(async ({ row: f, displayName }) => ({
          id: String(f.id),
          name: displayName,
          sizeBytes: Number(f.size_bytes || 0),
          extension: String(f.extension || ''),
          downloadUrl: await buildSignedFileUrl({
            baseUrl: workerOrigin,
            fileId: String(f.id),
            versionId: String(f.version_id || 'v1'),
            storageKey: String(f.storage_key),
            disposition: 'attachment',
            jwtSecret,
            ttlSeconds: SHARE_DOWNLOAD_TTL_SECONDS,
          }),
        }))
      );

    if (sub === 'unlock' && method === 'POST') {
      const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';
      const allowedRate = await checkDriveRateLimitD1(db, `share_unlock:${code}:${ip}`, 10, 60_000);
      if (!allowedRate) {
        return new Response(
          renderDriveShareHtml({
            code,
            title: 'Contenu protégé',
            resourceType: share.resource_type,
            ownerName,
            requiresPassword: true,
            errorMsg: 'Trop de tentatives. Patientez une minute.',
          }),
          { status: 429, headers: SHARE_PAGE_SECURITY_HEADERS }
        );
      }

      let pwd = '';
      const ct = request.headers.get('Content-Type') || '';
      if (ct.includes('application/json')) {
        const body: any = await request.json().catch(() => ({}));
        pwd = String(body?.password || '').trim();
      } else {
        const form = await request.formData().catch(() => null);
        pwd = String(form?.get('password') || '').trim();
      }

      const ok = await verifySharePassword(pwd, share.password_hash);
      if (!ok) {
        return new Response(
          renderDriveShareHtml({
            code,
            title: 'Contenu protégé',
            resourceType: share.resource_type,
            ownerName,
            requiresPassword: true,
            errorMsg: 'Mot de passe incorrect.',
          }),
          { status: 401, headers: SHARE_PAGE_SECURITY_HEADERS }
        );
      }

      await db
        .prepare('UPDATE dp_shares SET download_count = download_count + 1 WHERE id = ?')
        .bind(share.id)
        .run()
        .catch(() => {});
      const filesList = await buildFilesWithSignedUrls();
      return new Response(
        renderDriveShareHtml({
          code,
          title: resourceTitle,
          resourceType: share.resource_type,
          ownerName,
          requiresPassword: false,
          files: filesList,
          expiresAt: share.expires_at ? Number(share.expires_at) : null,
        }),
        { status: 200, headers: SHARE_PAGE_SECURITY_HEADERS }
      );
    }

    if (method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405, headers: SHARE_PAGE_SECURITY_HEADERS });
    }

    if (share.password_hash) {
      return new Response(
        renderDriveShareHtml({
          code,
          title: 'Contenu protégé',
          resourceType: share.resource_type,
          ownerName,
          requiresPassword: true,
        }),
        { status: 200, headers: SHARE_PAGE_SECURITY_HEADERS }
      );
    }

    await db
      .prepare('UPDATE dp_shares SET download_count = download_count + 1 WHERE id = ?')
      .bind(share.id)
      .run()
      .catch(() => {});
    const filesList = await buildFilesWithSignedUrls();
    return new Response(
      renderDriveShareHtml({
        code,
        title: resourceTitle,
        resourceType: share.resource_type,
        ownerName,
        requiresPassword: false,
        files: filesList,
        expiresAt: share.expires_at ? Number(share.expires_at) : null,
      }),
      { status: 200, headers: SHARE_PAGE_SECURITY_HEADERS }
    );
  }

  // --------------------------------------------------------------------------
  // B. STREAMING MÉDIA R2 SIGNÉ HMAC (`/api/drive-pro/media/:fileId`)
  //    Sécurité : aucune URL publique brute ; signature HMAC + expiration + actif obligatoire.
  // --------------------------------------------------------------------------
  const mediaMatch = /^\/api\/drive-pro\/media\/([^/]+)$/.exec(path);
  if (mediaMatch && method === 'GET') {
    const fileId = safeDecodeUriComponent(mediaMatch[1]);
    if (!fileId) return errorResponse('Identifiant de fichier invalide.', 400, origin);

    const versionId = url.searchParams.get('v') || '';
    const disposition = url.searchParams.get('d') === 'attachment' ? 'attachment' : 'inline';
    const expStr = url.searchParams.get('exp') || '';
    const sig = url.searchParams.get('sig') || '';

    if (!expStr || !sig) {
      return errorResponse('Signature de téléchargement manquante.', 401, origin);
    }

    let storageKey = '';
    let mimeType = 'application/octet-stream';
    let origName = 'fichier';

    // Vérification stricte deleted_at IS NULL : un fichier mis en corbeille n'est plus téléchargeable
    if (versionId && versionId !== 'v1') {
      const vRow: any = await db
        .prepare(
          `SELECT v.storage_key, v.mime_type, v.original_name
           FROM dp_file_versions v
           INNER JOIN dp_files f ON f.id = v.file_id AND f.deleted_at IS NULL
           WHERE v.id = ? AND v.file_id = ? LIMIT 1`
        )
        .bind(versionId, fileId)
        .first()
        .catch(() => null);
      if (vRow) {
        storageKey = String(vRow.storage_key);
        mimeType = String(vRow.mime_type || mimeType);
        origName = String(vRow.original_name || origName);
      }
    }
    if (!storageKey) {
      const fRow: any = await db
        .prepare('SELECT storage_key, mime_type, original_name FROM dp_files WHERE id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(fileId)
        .first()
        .catch(() => null);
      if (!fRow) return errorResponse('Fichier introuvable.', 404, origin);
      storageKey = String(fRow.storage_key);
      mimeType = String(fRow.mime_type || mimeType);
      origName = String(fRow.original_name || origName);
    }

    if (!isSafeDriveProR2Key(storageKey)) {
      return errorResponse('Clé de stockage invalide.', 403, origin);
    }

    let valid = false;
    try {
      valid = await verifySignedFileUrl({
        fileId,
        versionId,
        storageKey,
        disposition,
        expStr,
        sig,
        jwtSecret,
      });
    } catch {
      return errorResponse('Configuration de signature serveur invalide.', 503, origin);
    }
    if (!valid) {
      return errorResponse('Lien signé invalide ou expiré.', 403, origin);
    }

    if (!bucket) {
      return errorResponse('Stockage objet R2 indisponible.', 503, origin);
    }

    // Support HTTP Range (206 Partial Content) pour lecture audio/vidéo fluide (Safari/iOS)
    const rangeHeader = request.headers.get('Range');
    let obj: any = null;
    let partialRange: { start: number; end: number; total: number } | null = null;

    if (rangeHeader && /^bytes=(\d+)-(\d*)$/i.test(rangeHeader.trim())) {
      const mRange = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
      const start = Number(mRange?.[1] || 0);
      const end = mRange?.[2] ? Number(mRange[2]) : undefined;
      if (Number.isFinite(start) && start >= 0 && (end === undefined || (Number.isFinite(end) && end >= start))) {
        const rangeArg = end !== undefined ? { offset: start, length: end - start + 1 } : { offset: start };
        obj = await bucket.get(storageKey, { range: rangeArg }).catch(() => null);
        if (obj && typeof obj.size === 'number') {
          const total = Number(obj.size);
          if (start >= total) {
            return new Response(null, {
              status: 416,
              headers: { ...corsHeaders(origin), 'Content-Range': `bytes */${total}` },
            });
          }
          const actualEnd = end !== undefined ? Math.min(end, total - 1) : total - 1;
          partialRange = { start, end: actualEnd, total };
        }
      }
    }

    if (!obj) {
      obj = await bucket.get(storageKey);
    }
    if (!obj) {
      return errorResponse('Contenu du fichier introuvable dans le stockage cloud.', 404, origin);
    }

    // Anti-XSS strict : liste blanche inline uniquement ; tout XML/SVG/HTML/JS est forcé en attachment + CSP sandbox
    const safeInline = isSafeInlineMime(mimeType);
    const safeDisposition: 'inline' | 'attachment' = safeInline ? disposition : 'attachment';
    const contentTypeHeader = safeInline ? mimeType : 'application/octet-stream';

    const headers: Record<string, string> = {
      ...corsHeaders(origin),
      'Content-Type': contentTypeHeader,
      'Content-Disposition': buildContentDispositionHeader(safeDisposition, origName),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
    };

    if (partialRange) {
      headers['Content-Range'] = `bytes ${partialRange.start}-${partialRange.end}/${partialRange.total}`;
      headers['Content-Length'] = String(partialRange.end - partialRange.start + 1);
      return new Response(obj.body, { status: 206, headers });
    }
    if (typeof obj.size === 'number') {
      headers['Content-Length'] = String(obj.size);
    }

    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // C. TOUTES LES ROUTES API SUIVANTES EXIGENT UNE SESSION STUDYCLOUD VALIDE
  // --------------------------------------------------------------------------
  const authUser = await getAuthUser(request);
  const userId = String(authUser?.id || authUser?.userId || '').trim();
  if (!authUser || !userId || userId === 'default-user') {
    return errorResponse('Authentification StudyCloud requise.', 401, origin);
  }

  // --------------------------------------------------------------------------
  // 1. BOOTSTRAP & DASHBOARD (`GET /api/drive-pro/bootstrap`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/bootstrap' && method === 'GET') {
    const now = Date.now();
    const [quota, driveUsage, userRow, prefsRow, countsRow, foldersCountRow, favCountRow, sharedWithMeRow, sharedByMeRow, recentFilesRes]: any[] =
      await Promise.all([
        deps.checkStorageQuota
          ? deps.checkStorageQuota(userId, 0).catch(() => null)
          : Promise.resolve(null),
        computeDriveProStorageUsage(db, userId, rawEnv),
        db
          .prepare('SELECT name, email, avatar_url FROM users WHERE id = ? LIMIT 1')
          .bind(userId)
          .first()
          .catch(() => null),
        db
          .prepare('SELECT view_mode, language, sort_by, sort_dir, notifications_enabled, activities_cleared_before, card_scale, allow_share_import FROM dp_user_preferences WHERE user_id = ? LIMIT 1')
          .bind(userId)
          .first()
          .catch(() => null),
        db
          .prepare(
            `SELECT
               COUNT(*) as totalFiles,
               SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) as activeFiles,
               SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) as trashedFiles
             FROM dp_files WHERE owner_id = ?`
          )
          .bind(userId)
          .first()
          .catch(() => ({})),
        db
          .prepare(
            `SELECT
               SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) as activeFolders,
               SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) as trashedFolders
             FROM dp_folders WHERE owner_id = ?`
          )
          .bind(userId)
          .first()
          .catch(() => ({})),
        db
          .prepare(
            `SELECT COUNT(*) as cnt
             FROM dp_favorites fav
             LEFT JOIN dp_files f ON fav.resource_type = 'file' AND f.id = fav.resource_id
             LEFT JOIN dp_folders d ON fav.resource_type = 'folder' AND d.id = fav.resource_id
             WHERE fav.user_id = ?
               AND ((fav.resource_type = 'file' AND f.id IS NOT NULL AND f.deleted_at IS NULL)
                 OR (fav.resource_type = 'folder' AND d.id IS NOT NULL AND d.deleted_at IS NULL))`
          )
          .bind(userId)
          .first()
          .catch(() => ({ cnt: 0 })),
        db
          .prepare(
            `SELECT COUNT(*) as cnt
             FROM dp_share_recipients sr
             LEFT JOIN dp_files f ON sr.resource_type = 'file' AND f.id = sr.resource_id
             LEFT JOIN dp_folders d ON sr.resource_type = 'folder' AND d.id = sr.resource_id
             WHERE sr.recipient_user_id = ? AND sr.revoked_at IS NULL AND (sr.expires_at IS NULL OR sr.expires_at > ?)
               AND ((sr.resource_type = 'file' AND f.id IS NOT NULL AND f.deleted_at IS NULL)
                 OR (sr.resource_type = 'folder' AND d.id IS NOT NULL AND d.deleted_at IS NULL))`
          )
          .bind(userId, now)
          .first()
          .catch(() => ({ cnt: 0 })),
        db
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM dp_shares s
                LEFT JOIN dp_files f ON s.resource_type = 'file' AND f.id = s.resource_id
                LEFT JOIN dp_folders d ON s.resource_type = 'folder' AND d.id = s.resource_id
                WHERE s.created_by = ? AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > ?)
                  AND ((s.resource_type = 'file' AND f.id IS NOT NULL AND f.deleted_at IS NULL)
                    OR (s.resource_type = 'folder' AND d.id IS NOT NULL AND d.deleted_at IS NULL))) +
               (SELECT COUNT(*) FROM dp_share_recipients sr
                LEFT JOIN dp_files f ON sr.resource_type = 'file' AND f.id = sr.resource_id
                LEFT JOIN dp_folders d ON sr.resource_type = 'folder' AND d.id = sr.resource_id
                WHERE sr.owner_id = ? AND sr.revoked_at IS NULL AND (sr.expires_at IS NULL OR sr.expires_at > ?)
                  AND ((sr.resource_type = 'file' AND f.id IS NOT NULL AND f.deleted_at IS NULL)
                    OR (sr.resource_type = 'folder' AND d.id IS NOT NULL AND d.deleted_at IS NULL))) as cnt`
          )
          .bind(userId, now, userId, now)
          .first()
          .catch(() => ({ cnt: 0 })),
        db
          .prepare(
            `SELECT * FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL
             ORDER BY updated_at DESC LIMIT 8`
          )
          .bind(userId)
          .all()
          .catch(() => ({ results: [] })),
      ]);

    const clearedBefore = Number(prefsRow?.activities_cleared_before || 0);
    const [recentActsRes, allActiveFilesRes]: any[] = await Promise.all([
      db
        .prepare(
          `SELECT * FROM dp_activities WHERE (owner_id = ? OR actor_id = ?) AND created_at > ?
           ORDER BY created_at DESC LIMIT 12`
        )
        .bind(userId, userId, clearedBefore)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare('SELECT extension, mime_type, category_tag FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL')
        .bind(userId)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const categoryCounts = { files: 0, images: 0, documents: 0, projects: 0, design: 0, other: 0 };
    for (const f of allActiveFilesRes?.results || []) {
      categoryCounts.files++;
      if (matchesCategoryView(f, 'images')) categoryCounts.images++;
      if (matchesCategoryView(f, 'documents')) categoryCounts.documents++;
      if (matchesCategoryView(f, 'projects')) categoryCounts.projects++;
      if (matchesCategoryView(f, 'design')) categoryCounts.design++;
      if (matchesCategoryView(f, 'other')) categoryCounts.other++;
    }

    const rawQuotaAllowed = Number(quota?.totalAllowedBytes);
    const totalAllowedBytes = Number.isFinite(rawQuotaAllowed) && rawQuotaAllowed > 0 ? rawQuotaAllowed : 100 * 1024 * 1024;
    const totalUsedBytes = Number(quota?.totalUsedBytes ?? driveUsage.totalBytes);
    const percentUsed = Math.min(100, Math.round((totalUsedBytes / totalAllowedBytes) * 100));

    return jsonResponse(
      {
        success: true,
        user: {
          id: userId,
          name: String(userRow?.name || authUser.name || userRow?.email || authUser.email || 'Utilisateur'),
          email: String(userRow?.email || authUser.email || ''),
          avatarUrl: userRow?.avatar_url ? String(userRow.avatar_url) : (authUser.avatar_url || null),
        },
        storage: {
          totalUsedBytes,
          totalAllowedBytes,
          remainingBytes: Math.max(0, totalAllowedBytes - totalUsedBytes),
          percentUsed,
          driveProBytes: driveUsage.totalBytes,
          driveProFilesCount: driveUsage.activeFilesCount,
        },
        preferences: {
          viewMode: prefsRow?.view_mode === 'list' ? 'list' : 'grid',
          language: prefsRow?.language === 'en' ? 'en' : 'fr',
          sortBy: String(prefsRow?.sort_by || 'updated_at'),
          sortDir: prefsRow?.sort_dir === 'asc' ? 'asc' : 'desc',
          notificationsEnabled: prefsRow?.notifications_enabled !== 0,
          cardScale: Math.min(100, Math.max(50, Number.isFinite(Number(prefsRow?.card_scale)) ? Math.round(Number(prefsRow.card_scale)) : 100)),
          allowShareImport: Number(prefsRow?.allow_share_import || 0) === 1,
        },
        stats: {
          activeFiles: Number(countsRow?.activeFiles || 0),
          activeFolders: Number(foldersCountRow?.activeFolders || 0),
          trashedItems: Number(countsRow?.trashedFiles || 0) + Number(foldersCountRow?.trashedFolders || 0),
          favoritesCount: Number(favCountRow?.cnt || 0),
          sharedWithMeCount: Number(sharedWithMeRow?.cnt || 0),
          sharedByMeCount: Number(sharedByMeRow?.cnt || 0),
          categoryCounts,
        },
        recentFiles: (recentFilesRes?.results || []).map((f: any) => ({
          id: f.id,
          folderId: f.folder_id,
          name: f.original_name,
          extension: f.extension,
          mimeType: f.mime_type,
          categoryTag: f.category_tag,
          sizeBytes: Number(f.size_bytes || 0),
          versionNumber: Number(f.version_number || 1),
          createdAt: Number(f.created_at),
          updatedAt: Number(f.updated_at),
        })),
        recentActivities: (recentActsRes?.results || []).map((a: any) => ({
          id: a.id,
          action: a.action,
          resourceType: a.resource_type,
          resourceId: a.resource_id,
          resourceName: a.resource_name,
          createdAt: Number(a.created_at),
        })),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 2. LISTE DES DOSSIERS & FICHIERS AVEC FILTRES, TRI & PAGINATION
  //    `GET /api/drive-pro/items`
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/items' && method === 'GET') {
    const scope = (url.searchParams.get('scope') || 'files').toLowerCase();
    const folderIdParam = (url.searchParams.get('folderId') || '').trim() || null;
    const category = (url.searchParams.get('category') || 'files').toLowerCase();
    const typeFilter = (url.searchParams.get('type') || 'all').toLowerCase();
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const rawDateFrom = Number(url.searchParams.get('dateFrom') || 0);
    const rawDateTo = Number(url.searchParams.get('dateTo') || 0);
    const dateFrom = Number.isFinite(rawDateFrom) && rawDateFrom > 0 ? rawDateFrom : 0;
    const dateTo = Number.isFinite(rawDateTo) && rawDateTo > 0 ? rawDateTo : 0;
    const sortBy = (url.searchParams.get('sortBy') || 'updated_at').toLowerCase();
    const sortDir = (url.searchParams.get('sortDir') || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
    const limit = parseSafeInt(url.searchParams.get('limit'), 50, 10, 100);
    const offset = parseSafeInt(url.searchParams.get('offset'), 0, 0, 100_000);

    // Charger les favoris de l'utilisateur courant
    const favRowsRes: any = await db
      .prepare('SELECT resource_type, resource_id FROM dp_favorites WHERE user_id = ?')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    const favFolderSet = new Set<string>();
    const favFileSet = new Set<string>();
    for (const r of favRowsRes?.results || []) {
      if (r.resource_type === 'folder') favFolderSet.add(String(r.resource_id));
      else favFileSet.add(String(r.resource_id));
    }

    const ownerName = String(authUser.name || authUser.email || 'Moi');

    // Déterminer le propriétaire effectif si on ouvre un dossier partagé avec soi
    let activeOwnerId = userId;
    let activeAccessRole: 'owner' | 'editor' | 'viewer' = 'owner';
    if (folderIdParam) {
      const access = await checkUserResourceAccess(db, userId, 'folder', folderIdParam);
      if (!access.allowed || !access.ownerId) {
        return errorResponse('Accès refusé à ce dossier.', 403, origin);
      }
      activeOwnerId = access.ownerId;
      activeAccessRole = access.role || 'viewer';
    }

    const folderStatsMap = await computeFolderRecursiveStats(db, activeOwnerId, scope === 'trash');
    const breadcrumbs = await buildFolderBreadcrumbs(db, folderIdParam, activeOwnerId, userId);

    let rawFolders: any[] = [];
    let rawFiles: any[] = [];
    const itemRoleMap = new Map<string, 'owner' | 'editor' | 'viewer'>();

    if (scope === 'trash') {
      const [fRes, fiRes]: any[] = await Promise.all([
        db
          .prepare('SELECT * FROM dp_folders WHERE owner_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC')
          .bind(userId)
          .all()
          .catch(() => ({ results: [] })),
        db
          .prepare('SELECT * FROM dp_files WHERE owner_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC')
          .bind(userId)
          .all()
          .catch(() => ({ results: [] })),
      ]);
      rawFolders = fRes?.results || [];
      rawFiles = fiRes?.results || [];
    } else if (scope === 'favorites') {
      const [fRes, fiRes]: any[] = await Promise.all([
        db
          .prepare(
            `SELECT f.* FROM dp_folders f
             INNER JOIN dp_favorites fav ON fav.resource_type = 'folder' AND fav.resource_id = f.id AND fav.user_id = ?
             WHERE f.deleted_at IS NULL`
          )
          .bind(userId)
          .all()
          .catch(() => ({ results: [] })),
        db
          .prepare(
            `SELECT fi.* FROM dp_files fi
             INNER JOIN dp_favorites fav ON fav.resource_type = 'file' AND fav.resource_id = fi.id AND fav.user_id = ?
             WHERE fi.deleted_at IS NULL`
          )
          .bind(userId)
          .all()
          .catch(() => ({ results: [] })),
      ]);
      const extraOwners = new Set<string>();
      for (const f of fRes?.results || []) {
        if (String(f.owner_id) === userId) {
          rawFolders.push(f);
          itemRoleMap.set(`folder:${f.id}`, 'owner');
        } else {
          const acc = await checkUserResourceAccess(db, userId, 'folder', String(f.id));
          if (acc.allowed && acc.role) {
            rawFolders.push(f);
            itemRoleMap.set(`folder:${f.id}`, acc.role);
            extraOwners.add(String(f.owner_id));
          }
        }
      }
      for (const fi of fiRes?.results || []) {
        if (String(fi.owner_id) === userId) {
          rawFiles.push(fi);
          itemRoleMap.set(`file:${fi.id}`, 'owner');
        } else {
          const acc = await checkUserResourceAccess(db, userId, 'file', String(fi.id));
          if (acc.allowed && acc.role) {
            rawFiles.push(fi);
            itemRoleMap.set(`file:${fi.id}`, acc.role);
          }
        }
      }
      for (const foreignOwnerId of extraOwners) {
        const foreignStats = await computeFolderRecursiveStats(db, foreignOwnerId, false);
        for (const [k, v] of foreignStats.entries()) {
          if (!folderStatsMap.has(k)) folderStatsMap.set(k, v);
        }
      }
    } else if (category !== 'files' && !folderIdParam) {
      // Vues filtrées (Images, Documents, Projects, Design, Other) : affichent tous les fichiers correspondants + dossiers tagués
      const [fRes, fiRes]: any[] = await Promise.all([
        db
          .prepare('SELECT * FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL AND LOWER(category_tag) = ?')
          .bind(userId, category)
          .all()
          .catch(() => ({ results: [] })),
        db
          .prepare('SELECT * FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL')
          .bind(userId)
          .all()
          .catch(() => ({ results: [] })),
      ]);
      rawFolders = fRes?.results || [];
      rawFiles = (fiRes?.results || []).filter((f: any) => matchesCategoryView(f, category));
    } else {
      // Navigation hiérarchique réelle (racine ou dossier imbriqué)
      const [fRes, fiRes]: any[] = await Promise.all([
        folderIdParam
          ? db
              .prepare('SELECT * FROM dp_folders WHERE owner_id = ? AND parent_folder_id = ? AND deleted_at IS NULL')
              .bind(activeOwnerId, folderIdParam)
              .all()
              .catch(() => ({ results: [] }))
          : db
              .prepare('SELECT * FROM dp_folders WHERE owner_id = ? AND parent_folder_id IS NULL AND deleted_at IS NULL')
              .bind(activeOwnerId)
              .all()
              .catch(() => ({ results: [] })),
        folderIdParam
          ? db
              .prepare('SELECT * FROM dp_files WHERE owner_id = ? AND folder_id = ? AND deleted_at IS NULL')
              .bind(activeOwnerId, folderIdParam)
              .all()
              .catch(() => ({ results: [] }))
          : db
              .prepare('SELECT * FROM dp_files WHERE owner_id = ? AND folder_id IS NULL AND deleted_at IS NULL')
              .bind(activeOwnerId)
              .all()
              .catch(() => ({ results: [] })),
      ]);
      rawFolders = fRes?.results || [];
      rawFiles = fiRes?.results || [];
      if (category !== 'files') {
        rawFiles = rawFiles.filter((f: any) => matchesCategoryView(f, category));
      }
    }

    // Filtrage recherche locale, période de dates, et type de fichier
    const applyDateFilter = (ts: number) => {
      if (dateFrom > 0 && ts < dateFrom) return false;
      if (dateTo > 0 && ts > dateTo) return false;
      return true;
    };

    const mappedFolders = rawFolders
      .filter((f: any) => {
        if (q && !String(f.name || '').toLowerCase().includes(q) && !String(f.category_tag || '').toLowerCase().includes(q)) {
          return false;
        }
        if (typeFilter !== 'all') return false; // Si l'utilisateur filtre sur un type précis (ex: PDF), masquer les dossiers
        return applyDateFilter(Number(f.updated_at || f.created_at || 0));
      })
      .map((f: any) => {
        const st = folderStatsMap.get(String(f.id)) || { sizeBytes: 0, itemsCount: 0 };
        const baseColor = String(f.color || '#F4B94F');
        return {
          id: String(f.id),
          parentFolderId: f.parent_folder_id ? String(f.parent_folder_id) : null,
          name: String(f.name),
          categoryTag: String(f.category_tag || 'general'),
          color: baseColor,
          folderStyle: parseStoredFolderStyle(f.style_json, baseColor),
          sizeBytes: st.sizeBytes,
          itemsCount: st.itemsCount,
          isFavorite: favFolderSet.has(String(f.id)),
          ownerId: String(f.owner_id),
          ownerName: String(f.owner_id) === userId ? ownerName : 'Partagé',
          role: itemRoleMap.get(`folder:${f.id}`) || activeAccessRole,
          createdAt: Number(f.created_at),
          updatedAt: Number(f.updated_at),
          deletedAt: f.deleted_at ? Number(f.deleted_at) : null,
        };
      });

    const mappedFiles = rawFiles
      .filter((f: any) => {
        if (q) {
          const hay = `${f.original_name || ''} ${f.extension || ''} ${f.category_tag || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (!matchesTypeFilter(f, typeFilter)) return false;
        return applyDateFilter(Number(f.updated_at || f.created_at || 0));
      })
      .map((f: any) => ({
        id: String(f.id),
        folderId: f.folder_id ? String(f.folder_id) : null,
        name: String(f.original_name),
        extension: String(f.extension || ''),
        mimeType: String(f.mime_type || 'application/octet-stream'),
        categoryTag: String(f.category_tag || 'general'),
        sizeBytes: Number(f.size_bytes || 0),
        checksum: String(f.checksum || ''),
        versionId: String(f.version_id || ''),
        versionNumber: Number(f.version_number || 1),
        isFavorite: favFileSet.has(String(f.id)),
        ownerId: String(f.owner_id),
        ownerName: String(f.owner_id) === userId ? ownerName : 'Partagé',
        role: itemRoleMap.get(`file:${f.id}`) || activeAccessRole,
        createdAt: Number(f.created_at),
        updatedAt: Number(f.updated_at),
        deletedAt: f.deleted_at ? Number(f.deleted_at) : null,
      }));

    // Tri cohérent
    const mult = sortDir === 'asc' ? 1 : -1;
    const sortFolderFn = (a: any, b: any) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'fr') * mult;
      if (sortBy === 'size') return (a.sizeBytes - b.sizeBytes) * mult;
      return ((a.updatedAt || 0) - (b.updatedAt || 0)) * mult;
    };
    const sortFileFn = (a: any, b: any) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'fr') * mult;
      if (sortBy === 'size') return (a.sizeBytes - b.sizeBytes) * mult;
      if (sortBy === 'type') return (a.extension || '').localeCompare(b.extension || '') * mult;
      return ((a.updatedAt || 0) - (b.updatedAt || 0)) * mult;
    };
    mappedFolders.sort(sortFolderFn);
    mappedFiles.sort(sortFileFn);

    const totalFolders = mappedFolders.length;
    const totalFiles = mappedFiles.length;
    const pagedFiles = mappedFiles.slice(offset, offset + limit);

    return jsonResponse(
      {
        success: true,
        scope,
        folderId: folderIdParam,
        role: activeAccessRole,
        breadcrumbs,
        totalCount: totalFolders + totalFiles,
        totalFolders,
        totalFiles,
        hasMore: offset + limit < totalFiles,
        nextOffset: offset + pagedFiles.length,
        folders: offset === 0 ? mappedFolders : [],
        files: pagedFiles,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 3. RECHERCHE GLOBALE MULTI-ESPACES (`GET /api/drive-pro/search`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/search' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) {
      return jsonResponse({ success: true, folders: [], files: [] }, 200, origin);
    }
    const like = `%${escapeSqlLike(q)}%`;
    const now = Date.now();
    const [ownFoldersRes, ownFilesRes, sharedFilesRes, sharedFoldersRes]: any[] = await Promise.all([
      db
        .prepare(
          `SELECT id, name, parent_folder_id, category_tag, color, updated_at
           FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL AND (name LIKE ? ESCAPE '\\' OR category_tag LIKE ? ESCAPE '\\')
           ORDER BY updated_at DESC LIMIT 20`
        )
        .bind(userId, like, like)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT id, original_name, folder_id, extension, mime_type, size_bytes, category_tag, updated_at
           FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL AND (original_name LIKE ? ESCAPE '\\' OR extension LIKE ? ESCAPE '\\' OR category_tag LIKE ? ESCAPE '\\')
           ORDER BY updated_at DESC LIMIT 30`
        )
        .bind(userId, like, like, like)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT fi.id, fi.original_name, fi.folder_id, fi.extension, fi.mime_type, fi.size_bytes, fi.category_tag, fi.updated_at, sr.permission
           FROM dp_share_recipients sr
           INNER JOIN dp_files fi ON fi.id = sr.resource_id AND fi.deleted_at IS NULL
           WHERE sr.recipient_user_id = ? AND sr.resource_type = 'file' AND sr.revoked_at IS NULL
             AND (sr.expires_at IS NULL OR sr.expires_at > ?) AND fi.original_name LIKE ? ESCAPE '\\'
           LIMIT 15`
        )
        .bind(userId, now, like)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT f.id, f.name, f.parent_folder_id, f.category_tag, f.color, f.updated_at, sr.permission
           FROM dp_share_recipients sr
           INNER JOIN dp_folders f ON f.id = sr.resource_id AND f.deleted_at IS NULL
           WHERE sr.recipient_user_id = ? AND sr.resource_type = 'folder' AND sr.revoked_at IS NULL
             AND (sr.expires_at IS NULL OR sr.expires_at > ?) AND f.name LIKE ? ESCAPE '\\'
           LIMIT 10`
        )
        .bind(userId, now, like)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    return jsonResponse(
      {
        success: true,
        folders: [
          ...(ownFoldersRes?.results || []).map((f: any) => ({
            id: f.id,
            name: f.name,
            parentFolderId: f.parent_folder_id,
            categoryTag: f.category_tag,
            color: String(f.color || '#F4B94F'),
            updatedAt: Number(f.updated_at),
            shared: false,
          })),
          ...(sharedFoldersRes?.results || []).map((f: any) => ({
            id: f.id,
            name: f.name,
            parentFolderId: f.parent_folder_id,
            categoryTag: f.category_tag,
            color: String(f.color || '#F4B94F'),
            updatedAt: Number(f.updated_at),
            shared: true,
            permission: f.permission,
          })),
        ],
        files: [
          ...(ownFilesRes?.results || []).map((f: any) => ({
            id: f.id,
            name: f.original_name,
            folderId: f.folder_id,
            extension: f.extension,
            mimeType: f.mime_type,
            sizeBytes: Number(f.size_bytes || 0),
            categoryTag: f.category_tag,
            updatedAt: Number(f.updated_at),
            shared: false,
          })),
          ...(sharedFilesRes?.results || []).map((f: any) => ({
            id: f.id,
            name: f.original_name,
            folderId: f.folder_id,
            extension: f.extension,
            mimeType: f.mime_type,
            sizeBytes: Number(f.size_bytes || 0),
            categoryTag: f.category_tag,
            updatedAt: Number(f.updated_at),
            shared: true,
            permission: f.permission,
          })),
        ],
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 4. ARBRE COMPLET DES DOSSIERS (pour la modale Déplacer)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/folders/tree' && method === 'GET') {
    const { results } = await db
      .prepare('SELECT id, parent_folder_id, name, category_tag, color FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL ORDER BY name ASC')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    return jsonResponse(
      {
        success: true,
        folders: (results || []).map((f: any) => ({
          id: String(f.id),
          parentFolderId: f.parent_folder_id ? String(f.parent_folder_id) : null,
          name: String(f.name),
          categoryTag: String(f.category_tag || 'general'),
          color: String(f.color || '#F4B94F'),
        })),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 5. CRÉATION DE DOSSIER (`POST /api/drive-pro/folders`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/folders' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const name = sanitizeItemName(body?.name);
    if (!name) {
      return errorResponse('Nom de dossier invalide ou manquant.', 400, origin);
    }
    const parentFolderId = body?.parentFolderId ? String(body.parentFolderId).trim() : null;
    const categoryTag = String(body?.categoryTag || 'general').toLowerCase().slice(0, 32);
    const rawColor = /^#[0-9a-fA-F]{6}$/.test(String(body?.color || '')) ? String(body.color).toUpperCase() : '#F4B94F';
    const folderStyle = sanitizeFolderStyle(body?.folderStyle, rawColor);
    const color = folderStyle?.primaryColor || rawColor;
    const styleJson = folderStyle && (folderStyle.model !== 0 || folderStyle.primaryColor !== '#F4B94F')
      ? JSON.stringify(folderStyle)
      : null;

    let targetOwnerId = userId;
    let folderRole: 'owner' | 'editor' = 'owner';
    if (parentFolderId) {
      const access = await checkUserResourceAccess(db, userId, 'folder', parentFolderId);
      if (!access.allowed || (access.role !== 'owner' && access.role !== 'editor') || !access.ownerId) {
        return errorResponse('Permission insuffisante pour créer un dossier ici.', 403, origin);
      }
      targetOwnerId = access.ownerId;
      folderRole = access.role;
      const depth = await getFolderDepth(db, targetOwnerId, parentFolderId);
      if (depth >= MAX_FOLDER_DEPTH) {
        return errorResponse(`Profondeur maximale de dossiers atteinte (${MAX_FOLDER_DEPTH} niveaux).`, 400, origin);
      }
    }

    if (deps.checkStorageQuota) {
      const quota = await deps.checkStorageQuota(targetOwnerId, 0);
      if (quota && !quota.allowed) {
        return jsonResponse(
          {
            success: false,
            code: 'STORAGE_QUOTA_EXCEEDED',
            error: quota.error || 'Quota de stockage StudyCloud dépassé ou compte restreint.',
            storage: quota,
          },
          413,
          origin
        );
      }
    }

    // Détection doublon dans le répertoire courant
    const dup: any = parentFolderId
      ? await db
          .prepare('SELECT id FROM dp_folders WHERE owner_id = ? AND parent_folder_id = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
          .bind(targetOwnerId, parentFolderId, name)
          .first()
          .catch(() => null)
      : await db
          .prepare('SELECT id FROM dp_folders WHERE owner_id = ? AND parent_folder_id IS NULL AND LOWER(name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
          .bind(targetOwnerId, name)
          .first()
          .catch(() => null);

    if (dup) {
      return jsonResponse({ success: false, code: 'DUPLICATE_NAME', error: `Un dossier nommé « ${name} » existe déjà ici.` }, 409, origin);
    }

    const id = genId('fld');
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO dp_folders (id, owner_id, parent_folder_id, name, category_tag, color, style_json, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .bind(id, targetOwnerId, parentFolderId, name, categoryTag, color, styleJson, now, now)
      .run();

    await logActivity(db, {
      actorId: userId,
      ownerId: targetOwnerId,
      action: 'create_folder',
      resourceType: 'folder',
      resourceId: id,
      resourceName: name,
    });
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(targetOwnerId).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        folder: {
          id,
          parentFolderId,
          name,
          categoryTag,
          color,
          folderStyle: styleJson ? folderStyle : null,
          sizeBytes: 0,
          itemsCount: 0,
          isFavorite: false,
          ownerId: targetOwnerId,
          ownerName: targetOwnerId === userId ? String(authUser.name || authUser.email || 'Moi') : 'Partagé',
          role: folderRole,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        },
      },
      201,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 6. OPÉRATIONS SUR UN DOSSIER (`/api/drive-pro/folders/:id...`)
  // --------------------------------------------------------------------------
  const folderActionMatch = /^\/api\/drive-pro\/folders\/([^/]+)(?:\/(restore|files-manifest))?$/.exec(path);
  if (
    folderActionMatch &&
    ((folderActionMatch[2] === 'files-manifest' && method === 'GET') ||
      (folderActionMatch[2] === 'restore' && method === 'POST') ||
      (!folderActionMatch[2] && (method === 'PATCH' || method === 'DELETE')))
  ) {
    const folderId = safeDecodeUriComponent(folderActionMatch[1]);
    if (!folderId) return errorResponse('Identifiant de dossier invalide.', 400, origin);
    const subAction = folderActionMatch[2] || '';

    const access = await checkUserResourceAccess(db, userId, 'folder', folderId);
    if (!access.allowed || !access.ownerId || !access.record) {
      return errorResponse('Dossier introuvable ou accès refusé.', 404, origin);
    }
    const targetOwnerId = access.ownerId;

    // 6a. Manifeste de téléchargement ZIP d'un dossier (récursif avec chemins relatifs)
    if (subAction === 'files-manifest' && method === 'GET') {
      if (access.record.deleted_at) {
        return errorResponse('Impossible de télécharger un dossier dans la corbeille.', 404, origin);
      }
      const subtreeIds = await collectFolderSubtreeIds(db, targetOwnerId, folderId, true);
      const { results: allFolders } = await db
        .prepare('SELECT id, name, parent_folder_id FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL')
        .bind(targetOwnerId)
        .all()
        .catch(() => ({ results: [] }));
      const fMap = new Map<string, { name: string; parent: string | null }>();
      for (const f of allFolders || []) {
        fMap.set(String(f.id), { name: String(f.name), parent: f.parent_folder_id ? String(f.parent_folder_id) : null });
      }
      const relPathForFolder = (fid: string): string => {
        const segs: string[] = [];
        let cur: string | null = fid;
        for (let i = 0; i < MAX_FOLDER_DEPTH && cur && cur !== folderId; i++) {
          const info = fMap.get(cur);
          if (!info) break;
          segs.unshift(info.name);
          cur = info.parent;
        }
        return segs.join('/');
      };

      const filesOut: Array<{ id: string; relativePath: string; name: string; sizeBytes: number; url: string }> = [];
      for (const fid of subtreeIds) {
        const { results: fRows } = await db
          .prepare('SELECT id, original_name, storage_key, size_bytes, version_id FROM dp_files WHERE owner_id = ? AND folder_id = ? AND deleted_at IS NULL')
          .bind(targetOwnerId, fid)
          .all()
          .catch(() => ({ results: [] }));
        const dirRel = relPathForFolder(fid);
        for (const f of fRows || []) {
          const signed = await buildSignedFileUrl({
            baseUrl: workerOrigin,
            fileId: String(f.id),
            versionId: String(f.version_id || 'v1'),
            storageKey: String(f.storage_key),
            disposition: 'attachment',
            filename: String(f.original_name),
            jwtSecret,
          });
          filesOut.push({
            id: String(f.id),
            relativePath: dirRel ? `${dirRel}/${f.original_name}` : String(f.original_name),
            name: String(f.original_name),
            sizeBytes: Number(f.size_bytes || 0),
            url: signed,
          });
        }
      }
      return jsonResponse({ success: true, folderName: String(access.record.name), files: filesOut }, 200, origin);
    }

    // 6b. Restauration depuis la corbeille
    if (subAction === 'restore' && method === 'POST') {
      if (access.role !== 'owner') {
        return errorResponse('Seul le propriétaire peut restaurer ce dossier.', 403, origin);
      }
      const subtreeIds = await collectFolderSubtreeIds(db, targetOwnerId, folderId);
      const now = Date.now();
      // Si le parent est supprimé, remonter à la racine pour préserver la cohérence
      let nextParent = access.record.parent_folder_id ? String(access.record.parent_folder_id) : null;
      if (nextParent) {
        const parentRow: any = await db
          .prepare('SELECT deleted_at FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
          .bind(nextParent, targetOwnerId)
          .first()
          .catch(() => null);
        if (!parentRow || parentRow.deleted_at) nextParent = null;
      }
      await db
        .prepare('UPDATE dp_folders SET parent_folder_id = ?, deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?')
        .bind(nextParent, now, folderId, targetOwnerId)
        .run();
      for (const sid of subtreeIds) {
        await db.prepare('UPDATE dp_folders SET deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?').bind(now, sid, targetOwnerId).run();
        await db.prepare('UPDATE dp_files SET deleted_at = NULL, updated_at = ? WHERE folder_id = ? AND owner_id = ?').bind(now, sid, targetOwnerId).run();
      }
      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: 'restore',
        resourceType: 'folder',
        resourceId: folderId,
        resourceName: String(access.record.name),
      });
      return jsonResponse({ success: true }, 200, origin);
    }

    // 6c. Renommer / Déplacer / Taguer un dossier
    if (!subAction && method === 'PATCH') {
      if (access.role !== 'owner' && access.role !== 'editor') {
        return errorResponse('Permission d’édition requise.', 403, origin);
      }
      if (access.record.deleted_at) {
        return errorResponse('Restaurez ce dossier avant de le modifier.', 400, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const nextName = body?.name !== undefined ? sanitizeItemName(body.name) : String(access.record.name);
      if (!nextName) return errorResponse('Nom de dossier invalide.', 400, origin);

      let nextParent: string | null = access.record.parent_folder_id ? String(access.record.parent_folder_id) : null;
      let moved = false;
      if (body?.parentFolderId !== undefined) {
        nextParent = body.parentFolderId ? String(body.parentFolderId).trim() : null;
        moved = nextParent !== (access.record.parent_folder_id || null);
        if (moved) {
          // Anti-escalade : un collaborateur éditeur ne peut déplacer un dossier que vers un dossier où il a aussi droit d'écriture (jamais vers la racine ou un dossier privé du propriétaire)
          if (access.role !== 'owner') {
            if (!nextParent) {
              return errorResponse('Seul le propriétaire peut déplacer ce dossier à la racine.', 403, origin);
            }
            const destAccess = await checkUserResourceAccess(db, userId, 'folder', nextParent);
            if (!destAccess.allowed || (destAccess.role !== 'owner' && destAccess.role !== 'editor') || destAccess.ownerId !== targetOwnerId) {
              return errorResponse('Permission d’écriture requise sur le dossier de destination.', 403, origin);
            }
          }
          if (nextParent) {
            const parentExists: any = await db
              .prepare('SELECT id FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
              .bind(nextParent, targetOwnerId)
              .first()
              .catch(() => null);
            if (!parentExists) {
              return errorResponse('Dossier de destination introuvable.', 404, origin);
            }
            // Règle d'intégrité absolue : interdire de déplacer un dossier dans lui-même ou un descendant !
            const cycle = await isDescendantOrSelf(db, targetOwnerId, folderId, nextParent);
            if (cycle) {
              return errorResponse('Impossible de déplacer un dossier dans lui-même ou dans l’un de ses sous-dossiers.', 400, origin);
            }
            const destDepth = await getFolderDepth(db, targetOwnerId, nextParent);
            if (destDepth >= MAX_FOLDER_DEPTH) {
              return errorResponse(`Profondeur maximale de dossiers atteinte (${MAX_FOLDER_DEPTH} niveaux).`, 400, origin);
            }
          }
        }
      }

      // Vérifier doublon de nom dans le dossier de destination
      const dupSibling: any = nextParent
        ? await db
            .prepare('SELECT id FROM dp_folders WHERE owner_id = ? AND parent_folder_id = ? AND LOWER(name) = LOWER(?) AND id != ? AND deleted_at IS NULL LIMIT 1')
            .bind(targetOwnerId, nextParent, nextName, folderId)
            .first()
            .catch(() => null)
        : await db
            .prepare('SELECT id FROM dp_folders WHERE owner_id = ? AND parent_folder_id IS NULL AND LOWER(name) = LOWER(?) AND id != ? AND deleted_at IS NULL LIMIT 1')
            .bind(targetOwnerId, nextName, folderId)
            .first()
            .catch(() => null);
      if (dupSibling) {
        return jsonResponse({ success: false, code: 'DUPLICATE_NAME', error: `Un dossier nommé « ${nextName} » existe déjà ici.` }, 409, origin);
      }

      const nextCategory = body?.categoryTag !== undefined ? String(body.categoryTag).toLowerCase().slice(0, 32) : String(access.record.category_tag || 'general');
      const existingColor = String(access.record.color || '#F4B94F');
      let nextColor = body?.color && /^#[0-9a-fA-F]{6}$/.test(String(body.color)) ? String(body.color).toUpperCase() : existingColor;
      let nextStyleJson: string | null = access.record.style_json ? String(access.record.style_json) : null;
      let parsedNextStyle = parseStoredFolderStyle(nextStyleJson, nextColor);

      if (body?.folderStyle !== undefined) {
        if (body.folderStyle === null) {
          nextStyleJson = null;
          parsedNextStyle = null;
          if (!body?.color) nextColor = '#F4B94F';
        } else {
          const sanitized = sanitizeFolderStyle(body.folderStyle, nextColor);
          if (sanitized) {
            nextColor = sanitized.primaryColor;
            if (sanitized.model === 0 && sanitized.primaryColor === '#F4B94F') {
              nextStyleJson = null;
              parsedNextStyle = null;
            } else {
              nextStyleJson = JSON.stringify(sanitized);
              parsedNextStyle = sanitized;
            }
          }
        }
      }
      const now = Date.now();

      await db
        .prepare('UPDATE dp_folders SET name = ?, parent_folder_id = ?, category_tag = ?, color = ?, style_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .bind(nextName, nextParent, nextCategory, nextColor, nextStyleJson, now, folderId, targetOwnerId)
        .run();

      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: moved ? 'move' : 'rename',
        resourceType: 'folder',
        resourceId: folderId,
        resourceName: nextName,
      });
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(targetOwnerId).catch(() => {});
      }

      return jsonResponse(
        {
          success: true,
          folder: {
            id: folderId,
            name: nextName,
            parentFolderId: nextParent,
            categoryTag: nextCategory,
            color: nextColor,
            folderStyle: parsedNextStyle,
            updatedAt: now,
          },
        },
        200,
        origin
      );
    }

    // 6d. Suppression logique (Corbeille) ou définitive (`?permanent=1`)
    if (!subAction && method === 'DELETE') {
      if (access.role !== 'owner') {
        return errorResponse('Seul le propriétaire peut supprimer ce dossier.', 403, origin);
      }
      const permanent = url.searchParams.get('permanent') === '1';
      const subtreeIds = await collectFolderSubtreeIds(db, targetOwnerId, folderId, !permanent);
      const now = Date.now();

      if (!permanent) {
        for (const sid of subtreeIds) {
          await db.prepare('UPDATE dp_folders SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?').bind(now, now, sid, targetOwnerId).run();
          await db.prepare('UPDATE dp_files SET deleted_at = ?, updated_at = ? WHERE folder_id = ? AND owner_id = ?').bind(now, now, sid, targetOwnerId).run();
        }
        await logActivity(db, {
          actorId: userId,
          ownerId: targetOwnerId,
          action: 'trash',
          resourceType: 'folder',
          resourceId: folderId,
          resourceName: String(access.record.name),
        });
        return jsonResponse({ success: true, trashed: true }, 200, origin);
      }

      // Purge définitive : supprimer tous les blobs R2 puis transactions D1 atomiques par fichier/dossier
      for (const sid of subtreeIds) {
        const { results: filesInDir } = await db
          .prepare('SELECT id, storage_key FROM dp_files WHERE folder_id = ? AND owner_id = ?')
          .bind(sid, targetOwnerId)
          .all()
          .catch(() => ({ results: [] }));
        for (const f of filesInDir || []) {
          const { results: vers } = await db
            .prepare('SELECT storage_key FROM dp_file_versions WHERE file_id = ? AND owner_id = ?')
            .bind(f.id, targetOwnerId)
            .all()
            .catch(() => ({ results: [] }));
          const keysToDelete = new Set<string>([String(f.storage_key)]);
          for (const v of vers || []) keysToDelete.add(String(v.storage_key));
          if (bucket) {
            for (const k of keysToDelete) {
              if (isSafeDriveProR2Key(k, targetOwnerId)) {
                await bucket.delete(k).catch(() => {});
              }
            }
          }
          await db.batch([
            db.prepare('DELETE FROM dp_file_versions WHERE file_id = ? AND owner_id = ?').bind(f.id, targetOwnerId),
            db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
            db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
            db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
            db.prepare('DELETE FROM dp_files WHERE id = ? AND owner_id = ?').bind(f.id, targetOwnerId),
          ]);
        }
        await db.batch([
          db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('folder', sid),
          db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('folder', sid),
          db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('folder', sid),
          db.prepare('DELETE FROM dp_folders WHERE id = ? AND owner_id = ?').bind(sid, targetOwnerId),
        ]);
      }

      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: 'delete_permanent',
        resourceType: 'folder',
        resourceId: folderId,
        resourceName: String(access.record.name),
      });
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(targetOwnerId).catch(() => {});
      }
      return jsonResponse({ success: true, deleted: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // 7. VÉRIFICATION DE COLLISION AVANT UPLOAD (`POST /api/drive-pro/files/check-collision`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/files/check-collision' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const folderId = body?.folderId ? String(body.folderId).trim() : null;
    const names: string[] = Array.isArray(body?.names) ? body.names.map((n: any) => sanitizeItemName(n)).filter(Boolean) : [];
    if (names.length === 0) {
      return jsonResponse({ success: true, collisions: [] }, 200, origin);
    }

    let targetOwnerId = userId;
    if (folderId) {
      const access = await checkUserResourceAccess(db, userId, 'folder', folderId);
      if (!access.allowed || !access.ownerId) {
        return errorResponse('Accès refusé au dossier cible.', 403, origin);
      }
      targetOwnerId = access.ownerId;
    }

    const { results } = folderId
      ? await db
          .prepare('SELECT id, original_name FROM dp_files WHERE owner_id = ? AND folder_id = ? AND deleted_at IS NULL')
          .bind(targetOwnerId, folderId)
          .all()
          .catch(() => ({ results: [] }))
      : await db
          .prepare('SELECT id, original_name FROM dp_files WHERE owner_id = ? AND folder_id IS NULL AND deleted_at IS NULL')
          .bind(targetOwnerId)
          .all()
          .catch(() => ({ results: [] }));

    const existingLower = new Map<string, { id: string; name: string }>();
    for (const r of results || []) {
      existingLower.set(String(r.original_name).toLowerCase(), { id: String(r.id), name: String(r.original_name) });
    }

    const collisions = names
      .filter((n) => existingLower.has(n.toLowerCase()))
      .map((n) => ({ name: n, existingId: existingLower.get(n.toLowerCase())!.id }));

    return jsonResponse({ success: true, collisions }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 8. UPLOAD BINAIRE RÉEL VERS R2 PRIVÉ + VERSIONING (`POST /api/drive-pro/files/upload`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/files/upload' && method === 'POST') {
    if (!checkDriveRateLimit(`upload:${userId}`, 180, 60_000)) {
      return errorResponse('Trop d’uploads simultanés. Patientez quelques secondes.', 429, origin);
    }
    if (!bucket) {
      return errorResponse('Stockage objet R2 indisponible.', 503, origin);
    }

    // Garde anti-OOM avant le parsing multipart/form-data
    const rawContentLength = Number(request.headers.get('Content-Length') || 0);
    if (Number.isFinite(rawContentLength) && rawContentLength > MAX_UPLOAD_BYTES + 2 * 1024 * 1024) {
      return errorResponse('Fichier trop volumineux. Limite maximale : 100 MB par fichier.', 413, origin);
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return errorResponse('Requête multipart/form-data attendue.', 400, origin);
    }

    const uploadedFile = formData.get('file');
    if (!uploadedFile || typeof uploadedFile === 'string') {
      return errorResponse('Fichier binaire manquant.', 400, origin);
    }

    const fileObj = uploadedFile as File;
    const rawName = String(formData.get('name') || fileObj.name || '').trim();
    const safeName = sanitizeItemName(rawName);
    if (!safeName) {
      return errorResponse('Nom de fichier invalide.', 400, origin);
    }

    const ext = extractExtension(safeName);
    if (hasBlockedExtension(safeName)) {
      return errorResponse(`Format exécutable ou script non autorisé pour des raisons de sécurité (.${ext || 'bloqué'}).`, 400, origin);
    }

    const fileBytes = await fileObj.arrayBuffer();
    const sizeBytes = fileBytes.byteLength;
    if (sizeBytes > MAX_UPLOAD_BYTES) {
      return errorResponse(`Fichier trop volumineux (${formatBytesHuman(sizeBytes)}). Limite maximale : 100 MB par fichier.`, 413, origin);
    }

    const folderId = String(formData.get('folderId') || '').trim() || null;
    const collisionPolicy = String(formData.get('collision') || 'keep_both').toLowerCase(); // 'replace' | 'keep_both' | 'fail'
    const requestedCategory = String(formData.get('categoryTag') || '').trim().toLowerCase();

    let targetOwnerId = userId;
    if (folderId) {
      const access = await checkUserResourceAccess(db, userId, 'folder', folderId);
      if (!access.allowed || (access.role !== 'owner' && access.role !== 'editor') || !access.ownerId) {
        return errorResponse('Permission d’écriture refusée sur ce dossier.', 403, origin);
      }
      targetOwnerId = access.ownerId;
    }

    // Contrôle strict du quota de stockage StudyCloud AVANT stockage R2
    if (deps.checkStorageQuota) {
      const quota = await deps.checkStorageQuota(targetOwnerId, sizeBytes);
      if (quota && !quota.allowed) {
        return jsonResponse(
          {
            success: false,
            code: 'STORAGE_QUOTA_EXCEEDED',
            error: quota.error || 'Quota de stockage StudyCloud dépassé. Libérez de l’espace ou passez à une offre supérieure.',
            storage: quota,
          },
          413,
          origin
        );
      }
    }

    const mimeType = String(fileObj.type || 'application/octet-stream').slice(0, 120);
    const categoryTag = requestedCategory || inferCategoryTagFromFile(safeName, mimeType);
    const checksum = await sha256HexBytes(fileBytes);
    const now = Date.now();

    // Vérifier collision de nom dans le répertoire cible
    const existingRow: any = folderId
      ? await db
          .prepare('SELECT * FROM dp_files WHERE owner_id = ? AND folder_id = ? AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
          .bind(targetOwnerId, folderId, safeName)
          .first()
          .catch(() => null)
      : await db
          .prepare('SELECT * FROM dp_files WHERE owner_id = ? AND folder_id IS NULL AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
          .bind(targetOwnerId, safeName)
          .first()
          .catch(() => null);

    if (existingRow && collisionPolicy === 'fail') {
      return jsonResponse(
        {
          success: false,
          code: 'NAME_COLLISION',
          error: `Un fichier nommé « ${safeName} » existe déjà dans ce dossier.`,
          existingId: existingRow.id,
        },
        409,
        origin
      );
    }

    // Cas A : Remplacement -> crée une nouvelle version en conservant l'historique (numéro strictement croissant même après restauration) !
    if (existingRow && collisionPolicy === 'replace') {
      const fileId = String(existingRow.id);
      const maxVerRow: any = await db
        .prepare('SELECT COALESCE(MAX(version_number), 0) AS maxVer FROM dp_file_versions WHERE file_id = ? AND owner_id = ?')
        .bind(fileId, targetOwnerId)
        .first()
        .catch(() => ({ maxVer: 0 }));
      const nextVersionNumber = Math.max(Number(existingRow.version_number || 1), Number(maxVerRow?.maxVer || 0)) + 1;
      const versionId = genId('ver');
      const storageKey = `drive-pro/${targetOwnerId}/${fileId}/${versionId}`;

      await bucket.put(storageKey, fileBytes, {
        httpMetadata: { contentType: mimeType },
        customMetadata: { ownerId: targetOwnerId, fileId, versionId, checksum },
      });

      try {
        await db.batch([
          db
            .prepare(
              `INSERT INTO dp_file_versions (id, file_id, owner_id, version_number, storage_key, original_name, mime_type, size_bytes, checksum, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(versionId, fileId, targetOwnerId, nextVersionNumber, storageKey, safeName, mimeType, sizeBytes, checksum, userId, now),
          db
            .prepare(
              `UPDATE dp_files
               SET storage_key = ?, mime_type = ?, extension = ?, category_tag = ?, size_bytes = ?, checksum = ?, version_id = ?, version_number = ?, updated_at = ?
               WHERE id = ? AND owner_id = ?`
            )
            .bind(storageKey, mimeType, ext, categoryTag, sizeBytes, checksum, versionId, nextVersionNumber, now, fileId, targetOwnerId),
        ]);
      } catch (err) {
        await bucket.delete(storageKey).catch(() => {});
        throw err;
      }

      const favCheck: any = await db
        .prepare('SELECT user_id FROM dp_favorites WHERE user_id = ? AND resource_type = ? AND resource_id = ? LIMIT 1')
        .bind(userId, 'file', fileId)
        .first()
        .catch(() => null);

      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: 'upload_version',
        resourceType: 'file',
        resourceId: fileId,
        resourceName: safeName,
        metadata: { versionNumber: nextVersionNumber, sizeBytes },
      });
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(targetOwnerId).catch(() => {});
      }

      return jsonResponse(
        {
          success: true,
          replaced: true,
          file: {
            id: fileId,
            folderId,
            name: safeName,
            extension: ext,
            mimeType,
            categoryTag,
            sizeBytes,
            checksum,
            versionId,
            versionNumber: nextVersionNumber,
            isFavorite: Boolean(favCheck),
            ownerId: targetOwnerId,
            createdAt: Number(existingRow.created_at),
            updatedAt: now,
          },
        },
        200,
        origin
      );
    }

    // Cas B : Nouveau fichier (ou keep_both avec suffixe unique garanti)
    let finalName = safeName;
    if (existingRow && collisionPolicy === 'keep_both') {
      let foundUnique = false;
      for (let i = 2; i <= 99; i++) {
        const candidate = appendSuffixBeforeExt(safeName, i);
        const dupCheck = folderId
          ? await db
              .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id = ? AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
              .bind(targetOwnerId, folderId, candidate)
              .first()
              .catch(() => null)
          : await db
              .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id IS NULL AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
              .bind(targetOwnerId, candidate)
              .first()
              .catch(() => null);
        if (!dupCheck) {
          finalName = candidate;
          foundUnique = true;
          break;
        }
      }
      if (!foundUnique) {
        finalName = appendSuffixBeforeExt(safeName, (Date.now() % 90000) + 100);
      }
    }

    const fileId = genId('fil');
    const versionId = genId('ver');
    const storageKey = `drive-pro/${targetOwnerId}/${fileId}/${versionId}`;

    await bucket.put(storageKey, fileBytes, {
      httpMetadata: { contentType: mimeType },
      customMetadata: { ownerId: targetOwnerId, fileId, versionId, checksum },
    });

    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO dp_files (
              id, owner_id, folder_id, original_name, storage_key, mime_type, extension, category_tag,
              size_bytes, checksum, version_id, version_number, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, NULL)`
          )
          .bind(fileId, targetOwnerId, folderId, finalName, storageKey, mimeType, ext, categoryTag, sizeBytes, checksum, versionId, now, now),
        db
          .prepare(
            `INSERT INTO dp_file_versions (
              id, file_id, owner_id, version_number, storage_key, original_name, mime_type, size_bytes, checksum, created_by, created_at
            ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(versionId, fileId, targetOwnerId, storageKey, finalName, mimeType, sizeBytes, checksum, userId, now),
      ]);
    } catch (err) {
      await bucket.delete(storageKey).catch(() => {});
      throw err;
    }

    await logActivity(db, {
      actorId: userId,
      ownerId: targetOwnerId,
      action: 'upload',
      resourceType: 'file',
      resourceId: fileId,
      resourceName: finalName,
      metadata: { sizeBytes, mimeType },
    });
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(targetOwnerId).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        file: {
          id: fileId,
          folderId,
          name: finalName,
          extension: ext,
          mimeType,
          categoryTag,
          sizeBytes,
          checksum,
          versionId,
          versionNumber: 1,
          isFavorite: false,
          ownerId: targetOwnerId,
          createdAt: now,
          updatedAt: now,
        },
      },
      201,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 9. OPÉRATIONS SUR UN FICHIER (`/api/drive-pro/files/:id...`)
  // --------------------------------------------------------------------------
  const fileVersionRestoreMatch = /^\/api\/drive-pro\/files\/([^/]+)\/versions\/([^/]+)\/restore$/.exec(path);
  if (fileVersionRestoreMatch && method === 'POST') {
    const fileId = safeDecodeUriComponent(fileVersionRestoreMatch[1]);
    const versionId = safeDecodeUriComponent(fileVersionRestoreMatch[2]);
    if (!fileId || !versionId) return errorResponse('Identifiant de fichier ou version invalide.', 400, origin);
    const access = await checkUserResourceAccess(db, userId, 'file', fileId);
    if (!access.allowed || (access.role !== 'owner' && access.role !== 'editor') || !access.ownerId || !access.record) {
      return errorResponse('Permission insuffisante pour restaurer une version.', 403, origin);
    }
    if (access.record.deleted_at) {
      return errorResponse('Restaurez ce fichier depuis la corbeille avant de changer de version.', 400, origin);
    }
    const ver: any = await db
      .prepare('SELECT * FROM dp_file_versions WHERE id = ? AND file_id = ? AND owner_id = ? LIMIT 1')
      .bind(versionId, fileId, access.ownerId)
      .first()
      .catch(() => null);
    if (!ver) return errorResponse('Version introuvable.', 404, origin);

    const now = Date.now();
    await db
      .prepare(
        `UPDATE dp_files
         SET storage_key = ?, mime_type = ?, size_bytes = ?, checksum = ?, version_id = ?, version_number = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      )
      .bind(ver.storage_key, ver.mime_type, ver.size_bytes, ver.checksum, ver.id, ver.version_number, now, fileId, access.ownerId)
      .run();

    await logActivity(db, {
      actorId: userId,
      ownerId: access.ownerId,
      action: 'restore_version',
      resourceType: 'file',
      resourceId: fileId,
      resourceName: String(access.record.original_name),
      metadata: { versionNumber: Number(ver.version_number) },
    });
    return jsonResponse({ success: true, versionNumber: Number(ver.version_number) }, 200, origin);
  }

  const fileMatch = /^\/api\/drive-pro\/files\/([^/]+)(?:\/(signed-url|details|copy|restore))?$/.exec(path);
  if (
    fileMatch &&
    ((fileMatch[2] === 'signed-url' && method === 'GET') ||
      (fileMatch[2] === 'details' && method === 'GET') ||
      (fileMatch[2] === 'copy' && method === 'POST') ||
      (fileMatch[2] === 'restore' && method === 'POST') ||
      (!fileMatch[2] && (method === 'PATCH' || method === 'DELETE')))
  ) {
    const fileId = safeDecodeUriComponent(fileMatch[1]);
    if (!fileId) return errorResponse('Identifiant de fichier invalide.', 400, origin);
    const subAction = fileMatch[2] || '';
    const access = await checkUserResourceAccess(db, userId, 'file', fileId);
    if (!access.allowed || !access.ownerId || !access.record) {
      return errorResponse('Fichier introuvable ou accès refusé.', 404, origin);
    }
    const f = access.record;
    const targetOwnerId = access.ownerId;

    // 9a. Génération d'URL signée à courte durée (Aperçu inline ou Téléchargement)
    if (subAction === 'signed-url' && method === 'GET') {
      if (f.deleted_at) {
        return errorResponse('Ce fichier est dans la corbeille. Restaurez-le pour y accéder.', 404, origin);
      }
      const disposition = url.searchParams.get('download') === '1' ? 'attachment' : 'inline';
      const requestedVersionId = url.searchParams.get('versionId') || String(f.version_id || 'v1');
      let storageKey = String(f.storage_key);
      let fileName = String(f.original_name);

      if (requestedVersionId && requestedVersionId !== String(f.version_id)) {
        const vRow: any = await db
          .prepare('SELECT storage_key, original_name FROM dp_file_versions WHERE id = ? AND file_id = ? AND owner_id = ? LIMIT 1')
          .bind(requestedVersionId, fileId, targetOwnerId)
          .first()
          .catch(() => null);
        if (!vRow) return errorResponse('Version introuvable.', 404, origin);
        storageKey = String(vRow.storage_key);
        fileName = String(vRow.original_name);
      }

      const signedUrl = await buildSignedFileUrl({
        baseUrl: workerOrigin,
        fileId,
        versionId: requestedVersionId,
        storageKey,
        disposition,
        filename: fileName,
        jwtSecret,
      });

      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: disposition === 'attachment' ? 'download' : 'preview',
        resourceType: 'file',
        resourceId: fileId,
        resourceName: fileName,
      });

      return jsonResponse({ success: true, url: signedUrl, expiresInSeconds: SIGNED_URL_TTL_SECONDS }, 200, origin);
    }

    // 9b. Détails complets, empreinte, chemin, versions & partages
    if (subAction === 'details' && method === 'GET') {
      const [ownerRow, versionsRes, breadcrumbs, userSharesRes, linkSharesRes]: any[] = await Promise.all([
        db.prepare('SELECT id, name, email FROM users WHERE id = ? LIMIT 1').bind(targetOwnerId).first().catch(() => null),
        db
          .prepare('SELECT * FROM dp_file_versions WHERE file_id = ? AND owner_id = ? ORDER BY version_number DESC')
          .bind(fileId, targetOwnerId)
          .all()
          .catch(() => ({ results: [] })),
        buildFolderBreadcrumbs(db, f.folder_id ? String(f.folder_id) : null, targetOwnerId, userId),
        access.role === 'owner'
          ? db
              .prepare('SELECT * FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ? AND revoked_at IS NULL ORDER BY created_at DESC')
              .bind('file', fileId)
              .all()
              .catch(() => ({ results: [] }))
          : Promise.resolve({ results: [] }),
        access.role === 'owner'
          ? db
              .prepare('SELECT id, share_code, permission, expires_at, password_hash, download_count, created_at FROM dp_shares WHERE resource_type = ? AND resource_id = ? AND share_type = ? AND revoked_at IS NULL ORDER BY created_at DESC')
              .bind('file', fileId, 'link')
              .all()
              .catch(() => ({ results: [] }))
          : Promise.resolve({ results: [] }),
      ]);

      return jsonResponse(
        {
          success: true,
          file: {
            id: String(f.id),
            folderId: f.folder_id ? String(f.folder_id) : null,
            name: String(f.original_name),
            extension: String(f.extension || ''),
            mimeType: String(f.mime_type || 'application/octet-stream'),
            categoryTag: String(f.category_tag || 'general'),
            sizeBytes: Number(f.size_bytes || 0),
            checksum: String(f.checksum || ''),
            versionId: String(f.version_id || ''),
            versionNumber: Number(f.version_number || 1),
            role: access.role,
            owner: {
              id: targetOwnerId,
              name: String(ownerRow?.name || ownerRow?.email || 'Utilisateur'),
              email: String(ownerRow?.email || ''),
            },
            locationPath: [access.role === 'owner' ? 'Mes fichiers' : 'Partagé', ...breadcrumbs.map((b) => b.name)].join(' / '),
            createdAt: Number(f.created_at),
            updatedAt: Number(f.updated_at),
          },
          versions: (versionsRes?.results || []).map((v: any) => ({
            id: String(v.id),
            versionNumber: Number(v.version_number),
            name: String(v.original_name),
            sizeBytes: Number(v.size_bytes || 0),
            checksum: String(v.checksum || ''),
            createdBy: String(v.created_by),
            createdAt: Number(v.created_at),
            isCurrent: String(v.id) === String(f.version_id),
          })),
          shares: {
            recipients: (userSharesRes?.results || []).map((r: any) => ({
              id: r.id,
              recipientUserId: r.recipient_user_id,
              recipientEmail: r.recipient_email,
              recipientName: r.recipient_name,
              permission: r.permission,
              expiresAt: r.expires_at ? Number(r.expires_at) : null,
              createdAt: Number(r.created_at),
            })),
            links: (linkSharesRes?.results || []).map((l: any) => ({
              id: l.id,
              shareCode: l.share_code,
              url: `${workerOrigin}/drive-share/${l.share_code}`,
              permission: l.permission,
              hasPassword: Boolean(l.password_hash),
              expiresAt: l.expires_at ? Number(l.expires_at) : null,
              downloadCount: Number(l.download_count || 0),
              createdAt: Number(l.created_at),
            })),
          },
        },
        200,
        origin
      );
    }

    // 9c. Copier un fichier (copie binaire R2 en flux + vérification destination + nom unique + contrôle quota)
    if (subAction === 'copy' && method === 'POST') {
      if (!bucket) return errorResponse('Stockage objet R2 indisponible.', 503, origin);
      if (f.deleted_at) return errorResponse('Impossible de copier un fichier dans la corbeille.', 400, origin);
      const body: any = await request.json().catch(() => ({}));

      // Si on copie un fichier partagé sans dossier cible explicite, copier à la racine du destinataire (jamais dans un dossier d'autrui)
      let destFolderId: string | null;
      if (body?.folderId !== undefined) {
        destFolderId = body.folderId ? String(body.folderId).trim() : null;
      } else if (targetOwnerId === userId) {
        destFolderId = f.folder_id ? String(f.folder_id) : null;
      } else {
        destFolderId = null;
      }

      if (destFolderId) {
        const destFolderRow: any = await db
          .prepare('SELECT id FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(destFolderId, userId)
          .first()
          .catch(() => null);
        if (!destFolderRow) {
          return errorResponse('Dossier de destination introuvable ou non autorisé.', 403, origin);
        }
      }

      const sizeBytes = Number(f.size_bytes || 0);
      if (deps.checkStorageQuota) {
        const quota = await deps.checkStorageQuota(userId, sizeBytes);
        if (quota && !quota.allowed) {
          return jsonResponse({ success: false, code: 'STORAGE_QUOTA_EXCEEDED', error: quota.error || 'Quota de stockage dépassé.' }, 413, origin);
        }
      }

      const srcObj = await bucket.get(String(f.storage_key));
      if (!srcObj) return errorResponse('Fichier source introuvable sur R2.', 404, origin);

      // Générer un nom unique dans le dossier de destination
      const baseName = String(f.original_name);
      let copyName = appendSuffixBeforeExt(baseName, 2);
      let foundCopyName = false;
      for (let i = 2; i <= 99; i++) {
        const candidate = appendSuffixBeforeExt(baseName, i);
        const dupCopy: any = destFolderId
          ? await db
              .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id = ? AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
              .bind(userId, destFolderId, candidate)
              .first()
              .catch(() => null)
          : await db
              .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id IS NULL AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
              .bind(userId, candidate)
              .first()
              .catch(() => null);
        if (!dupCopy) {
          copyName = candidate;
          foundCopyName = true;
          break;
        }
      }
      if (!foundCopyName) {
        copyName = appendSuffixBeforeExt(baseName, (Date.now() % 90000) + 100);
      }

      const copyId = genId('fil');
      const verId = genId('ver');
      const copyKey = `drive-pro/${userId}/${copyId}/${verId}`;
      const now = Date.now();

      // Flux direct sans charger le fichier complet en RAM quand srcObj.body est disponible
      const putPayload = srcObj.body !== undefined && srcObj.body !== null ? srcObj.body : await srcObj.arrayBuffer();
      await bucket.put(copyKey, putPayload, {
        httpMetadata: { contentType: String(f.mime_type || 'application/octet-stream') },
        customMetadata: { ownerId: userId, fileId: copyId, versionId: verId, checksum: String(f.checksum || '') },
      });

      try {
        await db.batch([
          db
            .prepare(
              `INSERT INTO dp_files (
                id, owner_id, folder_id, original_name, storage_key, mime_type, extension, category_tag,
                size_bytes, checksum, version_id, version_number, created_at, updated_at, deleted_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, NULL)`
            )
            .bind(copyId, userId, destFolderId, copyName, copyKey, f.mime_type, f.extension, f.category_tag, sizeBytes, f.checksum, verId, now, now),
          db
            .prepare(
              `INSERT INTO dp_file_versions (
                id, file_id, owner_id, version_number, storage_key, original_name, mime_type, size_bytes, checksum, created_by, created_at
              ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(verId, copyId, userId, copyKey, copyName, f.mime_type, sizeBytes, f.checksum, userId, now),
        ]);
      } catch (err) {
        await bucket.delete(copyKey).catch(() => {});
        throw err;
      }

      await logActivity(db, {
        actorId: userId,
        ownerId: userId,
        action: 'copy',
        resourceType: 'file',
        resourceId: copyId,
        resourceName: copyName,
      });
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(userId).catch(() => {});
      }

      return jsonResponse({ success: true, file: { id: copyId, name: copyName, folderId: destFolderId, sizeBytes } }, 201, origin);
    }

    // 9d. Restauration d'un fichier depuis la corbeille
    if (subAction === 'restore' && method === 'POST') {
      if (access.role !== 'owner') return errorResponse('Seul le propriétaire peut restaurer ce fichier.', 403, origin);
      let nextFolderId = f.folder_id ? String(f.folder_id) : null;
      if (nextFolderId) {
        const p: any = await db
          .prepare('SELECT deleted_at FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
          .bind(nextFolderId, targetOwnerId)
          .first()
          .catch(() => null);
        if (!p || p.deleted_at) nextFolderId = null;
      }
      const now = Date.now();
      await db
        .prepare('UPDATE dp_files SET folder_id = ?, deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?')
        .bind(nextFolderId, now, fileId, targetOwnerId)
        .run();
      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: 'restore',
        resourceType: 'file',
        resourceId: fileId,
        resourceName: String(f.original_name),
      });
      return jsonResponse({ success: true }, 200, origin);
    }

    // 9e. Renommer / Déplacer / Changer catégorie d'un fichier
    if (!subAction && method === 'PATCH') {
      if (access.role !== 'owner' && access.role !== 'editor') {
        return errorResponse('Permission d’édition requise.', 403, origin);
      }
      if (f.deleted_at) {
        return errorResponse('Restaurez ce fichier avant de le modifier.', 400, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const nextName = body?.name !== undefined ? sanitizeItemName(body.name) : String(f.original_name);
      if (!nextName) return errorResponse('Nom de fichier invalide.', 400, origin);

      const nextExt = body?.name !== undefined ? extractExtension(nextName) : String(f.extension || '');
      if (hasBlockedExtension(nextName)) {
        return errorResponse(`Extension non autorisée (.${nextExt || 'bloqué'}).`, 400, origin);
      }

      let nextFolderId: string | null = f.folder_id ? String(f.folder_id) : null;
      let moved = false;
      if (body?.folderId !== undefined) {
        nextFolderId = body.folderId ? String(body.folderId).trim() : null;
        moved = nextFolderId !== (f.folder_id || null);
        if (moved) {
          // Anti-escalade : un collaborateur éditeur ne peut déplacer un fichier que vers un dossier où il a aussi droit d'écriture
          if (access.role !== 'owner') {
            if (!nextFolderId) {
              return errorResponse('Seul le propriétaire peut déplacer ce fichier à la racine.', 403, origin);
            }
            const destAccess = await checkUserResourceAccess(db, userId, 'folder', nextFolderId);
            if (!destAccess.allowed || (destAccess.role !== 'owner' && destAccess.role !== 'editor') || destAccess.ownerId !== targetOwnerId) {
              return errorResponse('Permission d’écriture requise sur le dossier de destination.', 403, origin);
            }
          }
          if (nextFolderId) {
            const destOk: any = await db
              .prepare('SELECT id FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
              .bind(nextFolderId, targetOwnerId)
              .first()
              .catch(() => null);
            if (!destOk) return errorResponse('Dossier de destination introuvable.', 404, origin);
          }
        }
      }

      // Vérifier doublon de nom dans le répertoire cible
      const dupFile: any = nextFolderId
        ? await db
            .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id = ? AND LOWER(original_name) = LOWER(?) AND id != ? AND deleted_at IS NULL LIMIT 1')
            .bind(targetOwnerId, nextFolderId, nextName, fileId)
            .first()
            .catch(() => null)
        : await db
            .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id IS NULL AND LOWER(original_name) = LOWER(?) AND id != ? AND deleted_at IS NULL LIMIT 1')
            .bind(targetOwnerId, nextName, fileId)
            .first()
            .catch(() => null);
      if (dupFile) {
        return jsonResponse({ success: false, code: 'DUPLICATE_NAME', error: `Un fichier nommé « ${nextName} » existe déjà ici.` }, 409, origin);
      }

      const nextCategory = body?.categoryTag !== undefined ? String(body.categoryTag).toLowerCase().slice(0, 32) : String(f.category_tag || 'general');
      const now = Date.now();

      await db
        .prepare('UPDATE dp_files SET original_name = ?, extension = ?, folder_id = ?, category_tag = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .bind(nextName, nextExt, nextFolderId, nextCategory, now, fileId, targetOwnerId)
        .run();

      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: moved ? 'move' : 'rename',
        resourceType: 'file',
        resourceId: fileId,
        resourceName: nextName,
      });

      return jsonResponse({ success: true, file: { id: fileId, name: nextName, extension: nextExt, folderId: nextFolderId, categoryTag: nextCategory, updatedAt: now } }, 200, origin);
    }

    // 9f. Suppression logique ou définitive d'un fichier
    if (!subAction && method === 'DELETE') {
      if (access.role !== 'owner') {
        return errorResponse('Seul le propriétaire peut supprimer ce fichier.', 403, origin);
      }
      const permanent = url.searchParams.get('permanent') === '1';
      const now = Date.now();

      if (!permanent) {
        await db
          .prepare('UPDATE dp_files SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
          .bind(now, now, fileId, targetOwnerId)
          .run();
        await logActivity(db, {
          actorId: userId,
          ownerId: targetOwnerId,
          action: 'trash',
          resourceType: 'file',
          resourceId: fileId,
          resourceName: String(f.original_name),
        });
        return jsonResponse({ success: true, trashed: true }, 200, origin);
      }

      const { results: vers } = await db
        .prepare('SELECT storage_key FROM dp_file_versions WHERE file_id = ? AND owner_id = ?')
        .bind(fileId, targetOwnerId)
        .all()
        .catch(() => ({ results: [] }));
      const keys = new Set<string>([String(f.storage_key)]);
      for (const v of vers || []) keys.add(String(v.storage_key));
      if (bucket) {
        for (const k of keys) {
          if (isSafeDriveProR2Key(k, targetOwnerId)) {
            await bucket.delete(k).catch(() => {});
          }
        }
      }

      await db.batch([
        db.prepare('DELETE FROM dp_file_versions WHERE file_id = ? AND owner_id = ?').bind(fileId, targetOwnerId),
        db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('file', fileId),
        db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('file', fileId),
        db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('file', fileId),
        db.prepare('DELETE FROM dp_files WHERE id = ? AND owner_id = ?').bind(fileId, targetOwnerId),
      ]);

      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: 'delete_permanent',
        resourceType: 'file',
        resourceId: fileId,
        resourceName: String(f.original_name),
      });
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(targetOwnerId).catch(() => {});
      }

      return jsonResponse({ success: true, deleted: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // 10. VIDER LA CORBEILLE (`POST /api/drive-pro/trash/empty`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/trash/empty' && method === 'POST') {
    const { results: trashedFiles } = await db
      .prepare('SELECT id, storage_key FROM dp_files WHERE owner_id = ? AND deleted_at IS NOT NULL')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    const { results: trashedFolders } = await db
      .prepare('SELECT id FROM dp_folders WHERE owner_id = ? AND deleted_at IS NOT NULL')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));

    for (const f of trashedFiles || []) {
      const { results: vers } = await db
        .prepare('SELECT storage_key FROM dp_file_versions WHERE file_id = ? AND owner_id = ?')
        .bind(f.id, userId)
        .all()
        .catch(() => ({ results: [] }));
      const keys = new Set<string>([String(f.storage_key)]);
      for (const v of vers || []) keys.add(String(v.storage_key));
      if (bucket) {
        for (const k of keys) {
          if (isSafeDriveProR2Key(k, userId)) {
            await bucket.delete(k).catch(() => {});
          }
        }
      }
      await db.batch([
        db.prepare('DELETE FROM dp_file_versions WHERE file_id = ? AND owner_id = ?').bind(f.id, userId),
        db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
        db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
        db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
        db.prepare('DELETE FROM dp_files WHERE id = ? AND owner_id = ?').bind(f.id, userId),
      ]);
    }
    for (const d of trashedFolders || []) {
      await db.batch([
        db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('folder', d.id),
        db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('folder', d.id),
        db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('folder', d.id),
        db.prepare('DELETE FROM dp_folders WHERE id = ? AND owner_id = ?').bind(d.id, userId),
      ]);
    }

    await logActivity(db, {
      actorId: userId,
      ownerId: userId,
      action: 'empty_trash',
      resourceType: 'folder',
      resourceId: 'trash',
      resourceName: 'Corbeille',
      metadata: { filesPurged: (trashedFiles || []).length, foldersPurged: (trashedFolders || []).length },
    });
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    return jsonResponse({ success: true, purged: (trashedFiles || []).length + (trashedFolders || []).length }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 11. ACTIONS GROUPÉES (`POST /api/drive-pro/batch`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/batch' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const action = String(body?.action || '').toLowerCase();
    const items: Array<{ type: 'file' | 'folder'; id: string }> = Array.isArray(body?.items) ? body.items.slice(0, 100) : [];
    if (items.length === 0) return errorResponse('Aucun élément sélectionné.', 400, origin);
    const now = Date.now();
    let affected = 0;

    if (action === 'favorite') {
      for (const it of items) {
        if ((it.type !== 'file' && it.type !== 'folder') || !it.id) continue;
        const access = await checkUserResourceAccess(db, userId, it.type, String(it.id));
        if (!access.allowed || !access.record || access.record.deleted_at) continue;
        const res = await db
          .prepare('INSERT OR IGNORE INTO dp_favorites (user_id, resource_type, resource_id, created_at) VALUES (?, ?, ?, ?)')
          .bind(userId, it.type, String(it.id), now)
          .run();
        if (Number(res?.meta?.changes ?? 1) > 0) affected++;
      }
      return jsonResponse({ success: true, affected }, 200, origin);
    }

    if (action === 'unfavorite') {
      for (const it of items) {
        if ((it.type !== 'file' && it.type !== 'folder') || !it.id) continue;
        const res = await db
          .prepare('DELETE FROM dp_favorites WHERE user_id = ? AND resource_type = ? AND resource_id = ?')
          .bind(userId, it.type, String(it.id))
          .run();
        if (Number(res?.meta?.changes ?? 0) > 0) affected++;
      }
      return jsonResponse({ success: true, affected }, 200, origin);
    }

    if (action === 'move') {
      const targetFolderId = body?.targetFolderId ? String(body.targetFolderId).trim() : null;
      if (targetFolderId) {
        const dest: any = await db
          .prepare('SELECT id FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(targetFolderId, userId)
          .first()
          .catch(() => null);
        if (!dest) return errorResponse('Dossier de destination introuvable.', 404, origin);
        const destDepth = await getFolderDepth(db, userId, targetFolderId);
        if (destDepth >= MAX_FOLDER_DEPTH) {
          return errorResponse(`Profondeur maximale de dossiers atteinte (${MAX_FOLDER_DEPTH} niveaux).`, 400, origin);
        }
      }
      for (const it of items) {
        if (it.type === 'folder' && it.id) {
          if (await isDescendantOrSelf(db, userId, String(it.id), targetFolderId)) continue;
          const res = await db
            .prepare('UPDATE dp_folders SET parent_folder_id = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
            .bind(targetFolderId, now, String(it.id), userId)
            .run();
          if (Number(res?.meta?.changes ?? 0) > 0) affected++;
        } else if (it.type === 'file' && it.id) {
          const res = await db
            .prepare('UPDATE dp_files SET folder_id = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
            .bind(targetFolderId, now, String(it.id), userId)
            .run();
          if (Number(res?.meta?.changes ?? 0) > 0) affected++;
        }
      }
      if (affected > 0) {
        await logActivity(db, {
          actorId: userId,
          ownerId: userId,
          action: 'move',
          resourceType: 'folder',
          resourceId: targetFolderId || 'root',
          resourceName: `${affected} élément(s) déplacé(s)`,
        });
      }
      return jsonResponse({ success: true, affected }, 200, origin);
    }

    if (action === 'trash') {
      for (const it of items) {
        if (it.type === 'folder' && it.id) {
          const row: any = await db
            .prepare('SELECT id FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
            .bind(String(it.id), userId)
            .first()
            .catch(() => null);
          if (!row) continue;
          const subtree = await collectFolderSubtreeIds(db, userId, String(it.id), true);
          for (const sid of subtree) {
            await db.prepare('UPDATE dp_folders SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL').bind(now, now, sid, userId).run();
            await db.prepare('UPDATE dp_files SET deleted_at = ?, updated_at = ? WHERE folder_id = ? AND owner_id = ? AND deleted_at IS NULL').bind(now, now, sid, userId).run();
          }
          affected++;
        } else if (it.type === 'file' && it.id) {
          const res = await db
            .prepare('UPDATE dp_files SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
            .bind(now, now, String(it.id), userId)
            .run();
          if (Number(res?.meta?.changes ?? 0) > 0) affected++;
        }
      }
      if (affected > 0) {
        await logActivity(db, {
          actorId: userId,
          ownerId: userId,
          action: 'trash',
          resourceType: 'folder',
          resourceId: 'batch',
          resourceName: `${affected} élément(s) envoyé(s) à la corbeille`,
        });
      }
      return jsonResponse({ success: true, affected }, 200, origin);
    }

    if (action === 'restore') {
      for (const it of items) {
        if (it.type === 'folder' && it.id) {
          const row: any = await db
            .prepare('SELECT id, parent_folder_id FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NOT NULL LIMIT 1')
            .bind(String(it.id), userId)
            .first()
            .catch(() => null);
          if (!row) continue;
          let nextParent = row.parent_folder_id ? String(row.parent_folder_id) : null;
          if (nextParent) {
            const pRow: any = await db
              .prepare('SELECT deleted_at FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
              .bind(nextParent, userId)
              .first()
              .catch(() => null);
            if (!pRow || pRow.deleted_at) nextParent = null;
          }
          const subtree = await collectFolderSubtreeIds(db, userId, String(it.id));
          await db.prepare('UPDATE dp_folders SET parent_folder_id = ?, deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?').bind(nextParent, now, String(it.id), userId).run();
          for (const sid of subtree) {
            await db.prepare('UPDATE dp_folders SET deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?').bind(now, sid, userId).run();
            await db.prepare('UPDATE dp_files SET deleted_at = NULL, updated_at = ? WHERE folder_id = ? AND owner_id = ?').bind(now, sid, userId).run();
          }
          affected++;
        } else if (it.type === 'file' && it.id) {
          const row: any = await db
            .prepare('SELECT id, folder_id FROM dp_files WHERE id = ? AND owner_id = ? AND deleted_at IS NOT NULL LIMIT 1')
            .bind(String(it.id), userId)
            .first()
            .catch(() => null);
          if (!row) continue;
          let nextFolderId = row.folder_id ? String(row.folder_id) : null;
          if (nextFolderId) {
            const pRow: any = await db
              .prepare('SELECT deleted_at FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
              .bind(nextFolderId, userId)
              .first()
              .catch(() => null);
            if (!pRow || pRow.deleted_at) nextFolderId = null;
          }
          await db.prepare('UPDATE dp_files SET folder_id = ?, deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?').bind(nextFolderId, now, String(it.id), userId).run();
          affected++;
        }
      }
      if (affected > 0) {
        await logActivity(db, {
          actorId: userId,
          ownerId: userId,
          action: 'restore',
          resourceType: 'folder',
          resourceId: 'batch',
          resourceName: `${affected} élément(s) restauré(s)`,
        });
      }
      return jsonResponse({ success: true, affected }, 200, origin);
    }

    if (action === 'delete_permanent') {
      for (const it of items) {
        if (it.type === 'folder' && it.id) {
          const row: any = await db
            .prepare('SELECT id FROM dp_folders WHERE id = ? AND owner_id = ? LIMIT 1')
            .bind(String(it.id), userId)
            .first()
            .catch(() => null);
          if (!row) continue;
          const subtree = await collectFolderSubtreeIds(db, userId, String(it.id));
          for (const sid of subtree) {
            const { results: filesInDir } = await db
              .prepare('SELECT id, storage_key FROM dp_files WHERE folder_id = ? AND owner_id = ?')
              .bind(sid, userId)
              .all()
              .catch(() => ({ results: [] }));
            for (const f of filesInDir || []) {
              const { results: vers } = await db
                .prepare('SELECT storage_key FROM dp_file_versions WHERE file_id = ? AND owner_id = ?')
                .bind(f.id, userId)
                .all()
                .catch(() => ({ results: [] }));
              const keys = new Set<string>([String(f.storage_key)]);
              for (const v of vers || []) keys.add(String(v.storage_key));
              if (bucket) {
                for (const k of keys) {
                  if (isSafeDriveProR2Key(k, userId)) await bucket.delete(k).catch(() => {});
                }
              }
              await db.batch([
                db.prepare('DELETE FROM dp_file_versions WHERE file_id = ? AND owner_id = ?').bind(f.id, userId),
                db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
                db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
                db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
                db.prepare('DELETE FROM dp_files WHERE id = ? AND owner_id = ?').bind(f.id, userId),
              ]);
            }
            await db.batch([
              db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('folder', sid),
              db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('folder', sid),
              db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('folder', sid),
              db.prepare('DELETE FROM dp_folders WHERE id = ? AND owner_id = ?').bind(sid, userId),
            ]);
          }
          affected++;
        } else if (it.type === 'file' && it.id) {
          const f: any = await db
            .prepare('SELECT id, storage_key FROM dp_files WHERE id = ? AND owner_id = ? LIMIT 1')
            .bind(String(it.id), userId)
            .first()
            .catch(() => null);
          if (!f) continue;
          const { results: vers } = await db
            .prepare('SELECT storage_key FROM dp_file_versions WHERE file_id = ? AND owner_id = ?')
            .bind(f.id, userId)
            .all()
            .catch(() => ({ results: [] }));
          const keys = new Set<string>([String(f.storage_key)]);
          for (const v of vers || []) keys.add(String(v.storage_key));
          if (bucket) {
            for (const k of keys) {
              if (isSafeDriveProR2Key(k, userId)) await bucket.delete(k).catch(() => {});
            }
          }
          await db.batch([
            db.prepare('DELETE FROM dp_file_versions WHERE file_id = ? AND owner_id = ?').bind(f.id, userId),
            db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
            db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
            db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('file', f.id),
            db.prepare('DELETE FROM dp_files WHERE id = ? AND owner_id = ?').bind(f.id, userId),
          ]);
          affected++;
        }
      }
      if (affected > 0) {
        await logActivity(db, {
          actorId: userId,
          ownerId: userId,
          action: 'delete_permanent',
          resourceType: 'folder',
          resourceId: 'batch',
          resourceName: `${affected} élément(s) supprimé(s) définitivement`,
        });
        if (deps.recalculateUserStorage) {
          await deps.recalculateUserStorage(userId).catch(() => {});
        }
      }
      return jsonResponse({ success: true, affected }, 200, origin);
    }

    return errorResponse('Action groupée non supportée.', 400, origin);
  }

  // --------------------------------------------------------------------------
  // 12. FAVORIS (`POST /api/drive-pro/favorites/toggle`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/favorites/toggle' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const resourceType = body?.resourceType === 'folder' ? 'folder' : 'file';
    const resourceId = String(body?.resourceId || '').trim();
    if (!resourceId) return errorResponse('Identifiant ressource manquant.', 400, origin);

    const access = await checkUserResourceAccess(db, userId, resourceType, resourceId);
    if (!access.allowed) return errorResponse('Accès refusé.', 403, origin);

    const existing: any = await db
      .prepare('SELECT user_id FROM dp_favorites WHERE user_id = ? AND resource_type = ? AND resource_id = ? LIMIT 1')
      .bind(userId, resourceType, resourceId)
      .first()
      .catch(() => null);

    if (existing) {
      await db
        .prepare('DELETE FROM dp_favorites WHERE user_id = ? AND resource_type = ? AND resource_id = ?')
        .bind(userId, resourceType, resourceId)
        .run();
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(userId).catch(() => {});
      }
      return jsonResponse({ success: true, isFavorite: false }, 200, origin);
    }

    await db
      .prepare('INSERT INTO dp_favorites (user_id, resource_type, resource_id, created_at) VALUES (?, ?, ?, ?)')
      .bind(userId, resourceType, resourceId, Date.now())
      .run();
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }
    return jsonResponse({ success: true, isFavorite: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 13. PARTAGE, PERMISSIONS & LIENS SÉCURISÉS (`/api/drive-pro/shares...`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/shares' && method === 'GET') {
    const now = Date.now();
    const [withMeRes, byMeUsersRes, byMeLinksRes]: any[] = await Promise.all([
      db
        .prepare(
          `SELECT sr.*, u.name as owner_name, u.email as owner_email,
             CASE WHEN sr.resource_type = 'file' THEN f.original_name ELSE d.name END as resource_name,
             CASE WHEN sr.resource_type = 'file' THEN f.extension ELSE '' END as extension,
             CASE WHEN sr.resource_type = 'file' THEN f.mime_type ELSE 'folder' END as mime_type,
             CASE WHEN sr.resource_type = 'file' THEN f.size_bytes ELSE 0 END as size_bytes,
             CASE WHEN sr.resource_type = 'file' THEN f.deleted_at ELSE d.deleted_at END as res_deleted_at
           FROM dp_share_recipients sr
           LEFT JOIN users u ON u.id = sr.owner_id
           LEFT JOIN dp_files f ON sr.resource_type = 'file' AND f.id = sr.resource_id
           LEFT JOIN dp_folders d ON sr.resource_type = 'folder' AND d.id = sr.resource_id
           WHERE sr.recipient_user_id = ? AND sr.revoked_at IS NULL AND (sr.expires_at IS NULL OR sr.expires_at > ?)
           ORDER BY sr.created_at DESC`
        )
        .bind(userId, now)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT sr.*,
             CASE WHEN sr.resource_type = 'file' THEN f.original_name ELSE d.name END as resource_name,
             CASE WHEN sr.resource_type = 'file' THEN f.extension ELSE '' END as extension,
             CASE WHEN sr.resource_type = 'file' THEN f.size_bytes ELSE 0 END as size_bytes,
             CASE WHEN sr.resource_type = 'file' THEN f.deleted_at ELSE d.deleted_at END as res_deleted_at
           FROM dp_share_recipients sr
           LEFT JOIN dp_files f ON sr.resource_type = 'file' AND f.id = sr.resource_id
           LEFT JOIN dp_folders d ON sr.resource_type = 'folder' AND d.id = sr.resource_id
           WHERE sr.owner_id = ? AND sr.revoked_at IS NULL
           ORDER BY sr.created_at DESC`
        )
        .bind(userId)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT s.*,
             CASE WHEN s.resource_type = 'file' THEN f.original_name ELSE d.name END as resource_name,
             CASE WHEN s.resource_type = 'file' THEN f.extension ELSE '' END as extension,
             CASE WHEN s.resource_type = 'file' THEN f.size_bytes ELSE 0 END as size_bytes,
             CASE WHEN s.resource_type = 'file' THEN f.deleted_at ELSE d.deleted_at END as res_deleted_at
           FROM dp_shares s
           LEFT JOIN dp_files f ON s.resource_type = 'file' AND f.id = s.resource_id
           LEFT JOIN dp_folders d ON s.resource_type = 'folder' AND d.id = s.resource_id
           WHERE s.created_by = ? AND s.share_type = 'link' AND s.revoked_at IS NULL
           ORDER BY s.created_at DESC`
        )
        .bind(userId)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    return jsonResponse(
      {
        success: true,
        sharedWithMe: (withMeRes?.results || [])
          .filter((r: any) => !r.res_deleted_at && r.resource_name)
          .map((r: any) => ({
            id: r.id,
            resourceType: r.resource_type,
            resourceId: r.resource_id,
            name: String(r.resource_name),
            extension: String(r.extension || ''),
            mimeType: String(r.mime_type || ''),
            sizeBytes: Number(r.size_bytes || 0),
            ownerId: r.owner_id,
            ownerName: String(r.owner_name || r.owner_email || 'Propriétaire'),
            ownerEmail: String(r.owner_email || ''),
            permission: r.permission === 'editor' ? 'editor' : 'viewer',
            expiresAt: r.expires_at ? Number(r.expires_at) : null,
            createdAt: Number(r.created_at),
          })),
        sharedByMeUsers: (byMeUsersRes?.results || [])
          .filter((r: any) => !r.res_deleted_at && r.resource_name)
          .map((r: any) => ({
            id: r.id,
            resourceType: r.resource_type,
            resourceId: r.resource_id,
            name: String(r.resource_name),
            extension: String(r.extension || ''),
            sizeBytes: Number(r.size_bytes || 0),
            recipientUserId: r.recipient_user_id,
            recipientEmail: r.recipient_email,
            recipientName: r.recipient_name,
            permission: r.permission === 'editor' ? 'editor' : 'viewer',
            expiresAt: r.expires_at ? Number(r.expires_at) : null,
            isExpired: Boolean(r.expires_at && Number(r.expires_at) <= now),
            createdAt: Number(r.created_at),
          })),
        sharedByMeLinks: (byMeLinksRes?.results || [])
          .filter((l: any) => !l.res_deleted_at && l.resource_name)
          .map((l: any) => ({
            id: l.id,
            resourceType: l.resource_type,
            resourceId: l.resource_id,
            name: String(l.resource_name),
            extension: String(l.extension || ''),
            sizeBytes: Number(l.size_bytes || 0),
            shareCode: l.share_code,
            url: `${workerOrigin}/drive-share/${l.share_code}`,
            permission: l.permission || 'viewer',
            hasPassword: Boolean(l.password_hash),
            expiresAt: l.expires_at ? Number(l.expires_at) : null,
            isExpired: Boolean(l.expires_at && Number(l.expires_at) <= now),
            downloadCount: Number(l.download_count || 0),
            createdAt: Number(l.created_at),
          })),
      },
      200,
      origin
    );
  }

  // 13b. Partager avec un compte StudyCloud par double vérification e-mail + nom exact (anti-énumération + rate-limité D1)
  if (path === '/api/drive-pro/shares/user' && method === 'POST') {
    if (!(await checkDriveRateLimitD1(db, `share_user:${userId}`, 20, 60_000))) {
      return errorResponse('Trop de partages envoyés. Patientez une minute avant de réessayer.', 429, origin);
    }
    const body: any = await request.json().catch(() => ({}));
    const resourceType = body?.resourceType === 'folder' ? 'folder' : 'file';
    const resourceId = String(body?.resourceId || '').trim();
    const targetEmail = String(body?.recipient || '').trim().toLowerCase();
    const targetNameInput = String(body?.recipientName || '').trim();
    const permission = body?.permission === 'editor' ? 'editor' : 'viewer';
    const rawExpires = body?.expiresAt;
    let expiresAt: number | null = null;
    if (rawExpires !== undefined && rawExpires !== null && rawExpires !== '') {
      const parsedExp = Number(rawExpires);
      if (!Number.isFinite(parsedExp) || parsedExp <= Date.now()) {
        return errorResponse('Date d’expiration invalide ou déjà passée.', 400, origin);
      }
      expiresAt = Math.floor(parsedExp);
    }

    if (!resourceId || !targetEmail || !targetEmail.includes('@') || !targetNameInput) {
      return errorResponse('Veuillez renseigner l’adresse e-mail et le nom exact du compte StudyCloud.', 400, origin);
    }

    const access = await checkUserResourceAccess(db, userId, resourceType, resourceId);
    if (!access.allowed || access.role !== 'owner' || !access.record) {
      return errorResponse('Seul le propriétaire peut partager cette ressource.', 403, origin);
    }
    if (access.record.deleted_at) {
      return errorResponse('Impossible de partager un élément placé dans la corbeille.', 400, origin);
    }

    // Recherche stricte par e-mail + vérification exacte du nom StudyCloud (message identique anti-énumération)
    const targetUser: any = await db
      .prepare('SELECT id, name, email FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1')
      .bind(targetEmail)
      .first()
      .catch(() => null);

    const expectedNameNorm = normalizeIdentityName(targetUser?.name);
    const providedNameNorm = normalizeIdentityName(targetNameInput);

    if (!targetUser || !expectedNameNorm || expectedNameNorm !== providedNameNorm) {
      return errorResponse('Aucun compte StudyCloud ne correspond à cette combinaison adresse e-mail et nom.', 404, origin);
    }
    if (String(targetUser.id) === userId) {
      return errorResponse('Vous êtes déjà propriétaire de cet élément.', 400, origin);
    }

    const existing: any = await db
      .prepare(
        `SELECT id FROM dp_share_recipients
         WHERE resource_type = ? AND resource_id = ? AND recipient_user_id = ? AND revoked_at IS NULL LIMIT 1`
      )
      .bind(resourceType, resourceId, targetUser.id)
      .first()
      .catch(() => null);

    const now = Date.now();
    const resName = String(resourceType === 'file' ? access.record.original_name : access.record.name);

    if (existing) {
      await db
        .prepare('UPDATE dp_share_recipients SET permission = ?, expires_at = ? WHERE id = ?')
        .bind(permission, expiresAt, existing.id)
        .run();
      await logActivity(db, {
        actorId: userId,
        ownerId: userId,
        action: 'update_permission',
        resourceType,
        resourceId,
        resourceName: resName,
        metadata: { recipientEmail: targetUser.email, permission },
      });
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(userId).catch(() => {});
      }
      return jsonResponse({ success: true, id: existing.id, updated: true }, 200, origin);
    }

    const shareId = genId('shr');
    const recId = genId('rec');
    await db
      .prepare(
        `INSERT INTO dp_share_recipients (
          id, share_id, resource_type, resource_id, owner_id, recipient_user_id, recipient_email, recipient_name,
          permission, expires_at, revoked_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .bind(
        recId,
        shareId,
        resourceType,
        resourceId,
        userId,
        String(targetUser.id),
        String(targetUser.email || ''),
        String(targetUser.name || targetUser.email || ''),
        permission,
        expiresAt,
        now
      )
      .run();

    await logActivity(db, {
      actorId: userId,
      ownerId: userId,
      action: 'share_user',
      resourceType,
      resourceId,
      resourceName: resName,
      metadata: { recipientEmail: targetUser.email, permission },
    });
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        share: {
          id: recId,
          recipientUserId: String(targetUser.id),
          recipientEmail: String(targetUser.email || ''),
          recipientName: String(targetUser.name || targetUser.email || ''),
          permission,
          expiresAt,
          createdAt: now,
        },
      },
      201,
      origin
    );
  }

  // 13c. Modifier rôle ou révoquer un partage utilisateur
  const userSharePatchMatch = /^\/api\/drive-pro\/shares\/user\/([^/]+)$/.exec(path);
  if (userSharePatchMatch && (method === 'PATCH' || method === 'DELETE')) {
    const recId = safeDecodeUriComponent(userSharePatchMatch[1]);
    if (!recId) return errorResponse('Identifiant de partage invalide.', 400, origin);
    const row: any = await db
      .prepare('SELECT * FROM dp_share_recipients WHERE id = ? AND owner_id = ? LIMIT 1')
      .bind(recId, userId)
      .first()
      .catch(() => null);
    if (!row) return errorResponse('Partage introuvable.', 404, origin);

    if (method === 'DELETE') {
      await db.prepare('UPDATE dp_share_recipients SET revoked_at = ? WHERE id = ? AND owner_id = ?').bind(Date.now(), recId, userId).run();
      await logActivity(db, {
        actorId: userId,
        ownerId: userId,
        action: 'revoke_share',
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        resourceName: String(row.recipient_email || row.resource_id),
      });
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(userId).catch(() => {});
      }
      return jsonResponse({ success: true, revoked: true }, 200, origin);
    }

    if (row.revoked_at) {
      return errorResponse('Ce partage a déjà été révoqué.', 400, origin);
    }
    const body: any = await request.json().catch(() => ({}));
    const nextPerm = body?.permission === 'editor' ? 'editor' : 'viewer';
    await db
      .prepare('UPDATE dp_share_recipients SET permission = ? WHERE id = ? AND owner_id = ? AND revoked_at IS NULL')
      .bind(nextPerm, recId, userId)
      .run();
    await logActivity(db, {
      actorId: userId,
      ownerId: userId,
      action: 'update_permission',
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      resourceName: String(row.recipient_email || row.resource_id),
      metadata: { permission: nextPerm },
    });
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }
    return jsonResponse({ success: true, permission: nextPerm }, 200, origin);
  }

  // 13d. Créer un lien de partage révocable sécurisé (PBKDF2-SHA256)
  if (path === '/api/drive-pro/shares/link' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const resourceType = body?.resourceType === 'folder' ? 'folder' : 'file';
    const resourceId = String(body?.resourceId || '').trim();
    const password = String(body?.password || '').trim();
    const rawExpires = body?.expiresAt;
    let expiresAt: number | null = null;
    if (rawExpires !== undefined && rawExpires !== null && rawExpires !== '') {
      const parsedExp = Number(rawExpires);
      if (!Number.isFinite(parsedExp) || parsedExp <= Date.now()) {
        return errorResponse('Date d’expiration invalide ou déjà passée.', 400, origin);
      }
      expiresAt = Math.floor(parsedExp);
    }

    if (!resourceId) return errorResponse('Ressource manquante.', 400, origin);

    const access = await checkUserResourceAccess(db, userId, resourceType, resourceId);
    if (!access.allowed || access.role !== 'owner' || !access.record) {
      return errorResponse('Seul le propriétaire peut créer un lien de partage.', 403, origin);
    }
    if (access.record.deleted_at) {
      return errorResponse('Impossible de partager un élément placé dans la corbeille.', 400, origin);
    }

    const shareId = genId('lnk');
    const shareCode = genShareCode();
    const passwordHash = password ? await hashSharePassword(password) : null;
    const now = Date.now();

    await db
      .prepare(
        `INSERT INTO dp_shares (
          id, resource_type, resource_id, created_by, share_type, permission, token_hash, share_code,
          expires_at, password_hash, revoked_at, download_count, created_at
        ) VALUES (?, ?, ?, ?, 'link', 'viewer', '', ?, ?, ?, NULL, 0, ?)`
      )
      .bind(shareId, resourceType, resourceId, userId, shareCode, expiresAt, passwordHash, now)
      .run();

    const resName = String(resourceType === 'file' ? access.record.original_name : access.record.name);
    await logActivity(db, {
      actorId: userId,
      ownerId: userId,
      action: 'share_link',
      resourceType,
      resourceId,
      resourceName: resName,
      metadata: { hasPassword: Boolean(passwordHash), expiresAt },
    });
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        link: {
          id: shareId,
          shareCode,
          url: `${workerOrigin}/drive-share/${shareCode}`,
          permission: 'viewer',
          hasPassword: Boolean(passwordHash),
          expiresAt,
          downloadCount: 0,
          createdAt: now,
        },
      },
      201,
      origin
    );
  }

  // 13e. Révoquer un lien de partage
  const linkDeleteMatch = /^\/api\/drive-pro\/shares\/link\/([^/]+)$/.exec(path);
  if (linkDeleteMatch && method === 'DELETE') {
    const shareId = safeDecodeUriComponent(linkDeleteMatch[1]);
    if (!shareId) return errorResponse('Identifiant de lien invalide.', 400, origin);
    const row: any = await db
      .prepare('SELECT * FROM dp_shares WHERE id = ? AND created_by = ? LIMIT 1')
      .bind(shareId, userId)
      .first()
      .catch(() => null);
    if (!row) return errorResponse('Lien de partage introuvable.', 404, origin);

    await db.prepare('UPDATE dp_shares SET revoked_at = ? WHERE id = ? AND created_by = ?').bind(Date.now(), shareId, userId).run();
    await logActivity(db, {
      actorId: userId,
      ownerId: userId,
      action: 'revoke_link',
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      resourceName: String(row.share_code || shareId),
    });
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }
    return jsonResponse({ success: true, revoked: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 14. JOURNAL D'ACTIVITÉ & NOTIFICATIONS (`GET / DELETE /api/drive-pro/activities`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/activities' && method === 'DELETE') {
    const now = Date.now();
    const delRes = await db
      .prepare('DELETE FROM dp_activities WHERE owner_id = ?')
      .bind(userId)
      .run();
    await db
      .prepare(
        `INSERT INTO dp_user_preferences (user_id, view_mode, language, sort_by, sort_dir, notifications_enabled, activities_cleared_before, updated_at)
         VALUES (?, 'grid', 'fr', 'updated_at', 'desc', 1, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           activities_cleared_before = excluded.activities_cleared_before,
           updated_at = excluded.updated_at`
      )
      .bind(userId, now, now)
      .run();

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }
    return jsonResponse(
      { success: true, cleared: Number(delRes?.meta?.changes || 0), clearedBefore: now },
      200,
      origin
    );
  }

  if (path === '/api/drive-pro/activities' && method === 'GET') {
    const actionFilter = (url.searchParams.get('action') || 'all').toLowerCase();
    const period = (url.searchParams.get('period') || 'all').toLowerCase();
    const limit = parseSafeInt(url.searchParams.get('limit'), 50, 10, 100);

    const prefClearedRow: any = await db
      .prepare('SELECT activities_cleared_before FROM dp_user_preferences WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const clearedBefore = Number(prefClearedRow?.activities_cleared_before || 0);

    let cutoff = 0;
    const now = Date.now();
    if (period === 'today') cutoff = now - 24 * 3600 * 1000;
    else if (period === '7d') cutoff = now - 7 * 24 * 3600 * 1000;
    else if (period === '30d') cutoff = now - 30 * 24 * 3600 * 1000;
    const effectiveCutoff = Math.max(cutoff, clearedBefore);

    // Filtrage par catégorie d'action directement dans SQL AVANT LIMIT
    const actionGroupMap: Record<string, string[]> = {
      upload: ['upload', 'upload_version', 'create_folder', 'copy'],
      download: ['download', 'preview'],
      share: ['share_user', 'share_link', 'revoke_share', 'revoke_link', 'update_permission'],
      rename: ['rename', 'move'],
      trash: ['trash', 'delete_permanent', 'empty_trash', 'restore', 'restore_version'],
    };

    const allowedActions = actionGroupMap[actionFilter];
    let sql = `SELECT a.*, u.name as actor_name, u.email as actor_email
               FROM dp_activities a
               LEFT JOIN users u ON u.id = a.actor_id
               WHERE (a.owner_id = ? OR a.actor_id = ?) AND a.created_at > ?`;
    const binds: any[] = [userId, userId, effectiveCutoff];

    if (allowedActions && allowedActions.length > 0) {
      sql += ` AND a.action IN (${allowedActions.map(() => '?').join(', ')})`;
      binds.push(...allowedActions);
    } else if (actionFilter !== 'all') {
      sql += ` AND LOWER(a.action) LIKE ? ESCAPE '\\'`;
      binds.push(`%${escapeSqlLike(actionFilter)}%`);
    }

    sql += ' ORDER BY a.created_at DESC LIMIT ?';
    binds.push(limit);

    const { results } = await db
      .prepare(sql)
      .bind(...binds)
      .all()
      .catch(() => ({ results: [] }));

    return jsonResponse(
      {
        success: true,
        activities: (results || []).map((a: any) => ({
          id: a.id,
          actorId: a.actor_id,
          actorName: String(a.actor_name || a.actor_email || 'Utilisateur'),
          action: a.action,
          resourceType: a.resource_type,
          resourceId: a.resource_id,
          resourceName: a.resource_name,
          createdAt: Number(a.created_at),
        })),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 15. PRÉFÉRENCES UTILISATEUR (`PUT /api/drive-pro/preferences`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/preferences' && method === 'PUT') {
    const body: any = await request.json().catch(() => ({}));
    const existingPref: any = await db
      .prepare('SELECT view_mode, language, sort_by, sort_dir, notifications_enabled, card_scale, allow_share_import FROM dp_user_preferences WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);

    const viewMode =
      body?.viewMode !== undefined
        ? (body.viewMode === 'list' ? 'list' : 'grid')
        : (existingPref?.view_mode === 'list' ? 'list' : 'grid');
    const language =
      body?.language !== undefined
        ? (body.language === 'en' ? 'en' : 'fr')
        : (existingPref?.language === 'en' ? 'en' : 'fr');
    const sortBy =
      body?.sortBy !== undefined
        ? (['name', 'updated_at', 'size', 'type'].includes(String(body.sortBy)) ? String(body.sortBy) : 'updated_at')
        : String(existingPref?.sort_by || 'updated_at');
    const sortDir =
      body?.sortDir !== undefined
        ? (body.sortDir === 'asc' ? 'asc' : 'desc')
        : (existingPref?.sort_dir === 'asc' ? 'asc' : 'desc');
    const notificationsEnabled =
      body?.notificationsEnabled !== undefined
        ? Boolean(body.notificationsEnabled)
        : existingPref?.notifications_enabled !== 0;
    const rawCardScale =
      body?.cardScale !== undefined
        ? Number(body.cardScale)
        : Number(existingPref?.card_scale ?? 100);
    const cardScale = Number.isFinite(rawCardScale)
      ? Math.min(100, Math.max(50, Math.round(rawCardScale)))
      : 100;
    const allowShareImport =
      body?.allowShareImport !== undefined
        ? Boolean(body.allowShareImport)
        : Number(existingPref?.allow_share_import || 0) === 1;
    const now = Date.now();

    await db
      .prepare(
        `INSERT INTO dp_user_preferences (user_id, view_mode, language, sort_by, sort_dir, notifications_enabled, card_scale, allow_share_import, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           view_mode = excluded.view_mode,
           language = excluded.language,
           sort_by = excluded.sort_by,
           sort_dir = excluded.sort_dir,
           notifications_enabled = excluded.notifications_enabled,
           card_scale = excluded.card_scale,
           allow_share_import = excluded.allow_share_import,
           updated_at = excluded.updated_at`
      )
      .bind(userId, viewMode, language, sortBy, sortDir, notificationsEnabled ? 1 : 0, cardScale, allowShareImport ? 1 : 0, now)
      .run();

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    return jsonResponse(
      { success: true, preferences: { viewMode, language, sortBy, sortDir, notificationsEnabled, cardScale, allowShareImport } },
      200,
      origin
    );
  }

  return errorResponse('Route Espace Cloud Pro introuvable.', 404, origin);
}

// ============================================================================
// 7. IMPORT DIRECT SÉCURISÉ DEPUIS UN LIEN DE PARTAGE VERS ESPACE CLOUD PRO
// ============================================================================

export async function getDriveProShareImportEnabled(db: any, userId: string): Promise<boolean> {
  if (!db || !userId || userId === 'default-user') return false;
  await ensureDriveProTables(db);
  const row: any = await db
    .prepare('SELECT allow_share_import FROM dp_user_preferences WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first()
    .catch(() => null);
  return Number(row?.allow_share_import || 0) === 1;
}

export interface DriveProShareImportItemInput {
  fileId: string;
  name: string;
  mimeType: string;
  bytes: ArrayBuffer | null;
  missingReason?: string;
}

export interface DriveProShareImportFileResult {
  fileId: string;
  fileName: string;
  ok: boolean;
  storedFileId?: string;
  storedName?: string;
  categoryTag?: string;
  sizeBytes?: number;
  error?: string;
  code?: string;
}

export interface DriveProShareImportSummary {
  importedCount: number;
  failedCount: number;
  parentFolderId: string | null;
  parentFolderName: string;
  folderId: string | null;
  folderName: string;
  results: DriveProShareImportFileResult[];
}

export async function importSharedFilesIntoDrivePro(params: {
  db: any;
  rawEnv: any;
  userId: string;
  shareId: string;
  shareTitle: string;
  items: DriveProShareImportItemInput[];
  checkStorageQuota?: (userId: string, incomingBytes?: number) => Promise<DriveProQuotaCheckResult>;
  recalculateUserStorage?: (userId: string) => Promise<any>;
}): Promise<DriveProShareImportSummary> {
  const { db, rawEnv, userId, shareId, shareTitle, items, checkStorageQuota, recalculateUserStorage } = params;
  await ensureDriveProTables(db);
  const bucket = getPrimaryBucket(rawEnv);

  const parentFolderName = 'Partages reçus';
  const cleanChildTitle = sanitizeItemName(shareTitle || 'Partage StudyCloud').slice(0, 120) || 'Partage StudyCloud';

  if (!bucket || typeof bucket.put !== 'function') {
    return {
      importedCount: 0,
      failedCount: items.length,
      parentFolderId: null,
      parentFolderName,
      folderId: null,
      folderName: cleanChildTitle,
      results: items.map((it) => ({
        fileId: it.fileId,
        fileName: String(it.name || 'Fichier'),
        ok: false,
        code: 'STORAGE_UNAVAILABLE',
        error: 'Stockage Espace Cloud Pro temporairement indisponible.',
      })),
    };
  }

  const nowBase = Date.now();

  // 1. Créer ou réutiliser le dossier racine "Partages reçus" appartenant STRICTEMENT à userId
  let parentRow: any = await db
    .prepare('SELECT id FROM dp_folders WHERE owner_id = ? AND parent_folder_id IS NULL AND LOWER(name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
    .bind(userId, parentFolderName)
    .first()
    .catch(() => null);
  let parentFolderId: string;
  if (parentRow?.id) {
    parentFolderId = String(parentRow.id);
  } else {
    parentFolderId = genId('fld');
    await db
      .prepare(
        `INSERT INTO dp_folders (id, owner_id, parent_folder_id, name, category_tag, color, created_at, updated_at, deleted_at)
         VALUES (?, ?, NULL, ?, 'general', '#29B8D7', ?, ?, NULL)`
      )
      .bind(parentFolderId, userId, parentFolderName, nowBase, nowBase)
      .run();
  }

  // 2. Créer ou réutiliser le sous-dossier "<Nom du partage>" dans "Partages reçus"
  let targetRow: any = await db
    .prepare('SELECT id, name FROM dp_folders WHERE owner_id = ? AND parent_folder_id = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
    .bind(userId, parentFolderId, cleanChildTitle)
    .first()
    .catch(() => null);
  let targetFolderId: string;
  let finalFolderName = cleanChildTitle;
  if (targetRow?.id) {
    targetFolderId = String(targetRow.id);
    finalFolderName = String(targetRow.name || cleanChildTitle);
  } else {
    targetFolderId = genId('fld');
    await db
      .prepare(
        `INSERT INTO dp_folders (id, owner_id, parent_folder_id, name, category_tag, color, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, 'general', '#F4B94F', ?, ?, NULL)`
      )
      .bind(targetFolderId, userId, parentFolderId, cleanChildTitle, nowBase, nowBase)
      .run();
  }

  const results: DriveProShareImportFileResult[] = [];
  let importedCount = 0;
  let failedCount = 0;
  let cumulativeImportedBytes = 0;

  for (const item of items) {
    const rawName = String(item.name || '').trim() || 'document';
    const safeName = sanitizeItemName(rawName);
    if (!safeName) {
      failedCount++;
      results.push({
        fileId: item.fileId,
        fileName: rawName,
        ok: false,
        code: 'INVALID_FILENAME',
        error: 'Nom de fichier invalide ou interdit.',
      });
      continue;
    }

    if (!item.bytes || item.bytes.byteLength <= 0) {
      failedCount++;
      results.push({
        fileId: item.fileId,
        fileName: safeName,
        ok: false,
        code: 'SOURCE_MISSING',
        error: item.missingReason || 'Fichier source introuvable ou vide (0 octet).',
      });
      continue;
    }

    const sizeBytes = item.bytes.byteLength;
    if (sizeBytes > MAX_UPLOAD_BYTES) {
      failedCount++;
      results.push({
        fileId: item.fileId,
        fileName: safeName,
        ok: false,
        code: 'FILE_TOO_LARGE',
        error: `Fichier trop volumineux (${formatBytesHuman(sizeBytes)}). Limite : 100 Mo.`,
      });
      continue;
    }

    // Contrôle double sécurité : extensions interdites DrivePro + inspection binaire stricte (magic bytes, macros Office, SVG/HTML XSS)
    const blockedExt = hasBlockedExtension(safeName);
    if (blockedExt) {
      failedCount++;
      results.push({
        fileId: item.fileId,
        fileName: safeName,
        ok: false,
        code: 'BLOCKED_EXTENSION',
        error: `Format non autorisé par sécurité (.${blockedExt}).`,
      });
      continue;
    }

    const mimeType = String(item.mimeType || 'application/octet-stream').slice(0, 120);
    const strictCheck = detectForbiddenUploadStrict(safeName, mimeType, item.bytes);
    if (strictCheck.blocked) {
      failedCount++;
      results.push({
        fileId: item.fileId,
        fileName: safeName,
        ok: false,
        code: 'SECURITY_BLOCKED',
        error: strictCheck.reason || `Fichier bloqué par sécurité (${strictCheck.label}).`,
      });
      continue;
    }

    // Contrôle strict du quota StudyCloud en tenant compte des octets déjà importés dans ce lot
    if (checkStorageQuota) {
      const quota = await checkStorageQuota(userId, cumulativeImportedBytes + sizeBytes);
      if (quota && !quota.allowed) {
        failedCount++;
        results.push({
          fileId: item.fileId,
          fileName: safeName,
          ok: false,
          code: 'STORAGE_QUOTA_EXCEEDED',
          error: quota.error || 'Quota de stockage StudyCloud insuffisant pour importer ce fichier.',
        });
        continue;
      }
    }

    const ext = extractExtension(safeName);
    const categoryTag = inferCategoryTagFromFile(safeName, mimeType);
    const checksum = await sha256HexBytes(item.bytes);
    const now = Date.now();

    // Déduplication propre si un fichier du même nom existe déjà dans ce sous-dossier
    let finalName = safeName;
    const dupFirst: any = await db
      .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id = ? AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
      .bind(userId, targetFolderId, safeName)
      .first()
      .catch(() => null);
    if (dupFirst) {
      let foundUnique = false;
      for (let i = 2; i <= 99; i++) {
        const candidate = appendSuffixBeforeExt(safeName, i);
        const dup = await db
          .prepare('SELECT id FROM dp_files WHERE owner_id = ? AND folder_id = ? AND LOWER(original_name) = LOWER(?) AND deleted_at IS NULL LIMIT 1')
          .bind(userId, targetFolderId, candidate)
          .first()
          .catch(() => null);
        if (!dup) {
          finalName = candidate;
          foundUnique = true;
          break;
        }
      }
      if (!foundUnique) {
        finalName = appendSuffixBeforeExt(safeName, (Date.now() % 90000) + 100);
      }
    }

    const newFileId = genId('fil');
    const versionId = genId('ver');
    const storageKey = `drive-pro/${userId}/${newFileId}/${versionId}`;

    try {
      await bucket.put(storageKey, item.bytes, {
        httpMetadata: { contentType: mimeType },
        customMetadata: {
          ownerId: userId,
          fileId: newFileId,
          versionId,
          checksum,
          sourceShareId: String(shareId || '').slice(0, 128),
        },
      });
    } catch {
      failedCount++;
      results.push({
        fileId: item.fileId,
        fileName: safeName,
        ok: false,
        code: 'R2_WRITE_FAILED',
        error: 'Échec de l’enregistrement sécurisé du fichier dans votre espace.',
      });
      continue;
    }

    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO dp_files (
              id, owner_id, folder_id, original_name, storage_key, mime_type, extension, category_tag,
              size_bytes, checksum, version_id, version_number, created_at, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, NULL)`
          )
          .bind(newFileId, userId, targetFolderId, finalName, storageKey, mimeType, ext, categoryTag, sizeBytes, checksum, versionId, now, now),
        db
          .prepare(
            `INSERT INTO dp_file_versions (
              id, file_id, owner_id, version_number, storage_key, original_name, mime_type, size_bytes, checksum, created_by, created_at
            ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(versionId, newFileId, userId, storageKey, finalName, mimeType, sizeBytes, checksum, userId, now),
      ]);
    } catch {
      await bucket.delete(storageKey).catch(() => {});
      failedCount++;
      results.push({
        fileId: item.fileId,
        fileName: safeName,
        ok: false,
        code: 'DB_WRITE_FAILED',
        error: 'Impossible d’enregistrer ce fichier dans la base Espace Cloud Pro.',
      });
      continue;
    }

    cumulativeImportedBytes += sizeBytes;
    importedCount++;
    results.push({
      fileId: item.fileId,
      fileName: safeName,
      ok: true,
      storedFileId: newFileId,
      storedName: finalName,
      categoryTag,
      sizeBytes,
    });

    await logActivity(db, {
      actorId: userId,
      ownerId: userId,
      action: 'import_from_share',
      resourceType: 'file',
      resourceId: newFileId,
      resourceName: finalName,
      metadata: { sizeBytes, mimeType, sourceShareId: shareId, folderName: finalFolderName },
    });
  }

  if (importedCount > 0 && recalculateUserStorage) {
    await recalculateUserStorage(userId).catch(() => {});
  }

  return {
    importedCount,
    failedCount,
    parentFolderId,
    parentFolderName,
    folderId: targetFolderId,
    folderName: finalFolderName,
    results,
  };
}
