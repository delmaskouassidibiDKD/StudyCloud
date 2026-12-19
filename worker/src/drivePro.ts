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
  'exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'msp', 'vbs', 'vbe', 'jse', 'wsf', 'wsh', 'ps1', 'dll', 'sys', 'drv', 'cpl', 'hta', 'reg',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'avif', 'bmp', 'ico', 'heic']);
const DOCUMENT_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'rtf', 'odt', 'ods', 'odp']);
const DESIGN_EXTENSIONS = new Set(['fig', 'sketch', 'psd', 'ai', 'eps', 'xd', 'indd', 'svg', 'blend', 'obj', 'stl']);
const PROJECT_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'py', 'java', 'go', 'rs', 'c', 'cpp', 'cs', 'php', 'rb', 'html', 'css', 'scss', 'json', 'yaml', 'yml', 'toml', 'xml', 'sql', 'sh', 'zip', 'tar', 'gz', '7z', 'rar']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v', 'ogv']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'webm']);
const ARCHIVE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz']);

const initializedDriveProDbs = new WeakSet<object>();

// Rate-limiter léger en mémoire par isolate (anti-abus uploads & unlocks liens publics)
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

// ============================================================================
// 1. AUTO-INITIALISATION IDEMPOTENTE DES 8 TABLES D1
// ============================================================================

export async function ensureDriveProTables(db: any): Promise<void> {
  if (!db || initializedDriveProDbs.has(db)) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS dp_folders (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      parent_folder_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      category_tag TEXT NOT NULL DEFAULT 'general',
      color TEXT NOT NULL DEFAULT '#F4B94F',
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
      updated_at INTEGER NOT NULL
    )`,
  ];

  await db.batch(statements.map((sql) => db.prepare(sql)));
  initializedDriveProDbs.add(db);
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

export function sanitizeItemName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/:"*?<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned;
}

export function extractExtension(filename: string): string {
  const base = String(filename || '').trim();
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
}

export function inferCategoryTagFromFile(filename: string, mimeType = ''): string {
  const ext = extractExtension(filename);
  const mime = String(mimeType || '').toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext) || mime.startsWith('image/')) return 'images';
  if (DOCUMENT_EXTENSIONS.has(ext) || mime.includes('pdf') || mime.includes('word') || mime.includes('excel') || mime.includes('spreadsheet') || mime.includes('presentation') || mime.startsWith('text/')) {
    return 'documents';
  }
  if (DESIGN_EXTENSIONS.has(ext)) return 'design';
  if (PROJECT_EXTENSIONS.has(ext)) return 'projects';
  return 'other';
}

export function matchesTypeFilter(file: { extension?: string; mime_type?: string }, typeFilter: string): boolean {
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
        !['doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx'].includes(ext) &&
        !IMAGE_EXTENSIONS.has(ext) &&
        !VIDEO_EXTENSIONS.has(ext) &&
        !AUDIO_EXTENSIONS.has(ext) &&
        !ARCHIVE_EXTENSIONS.has(ext)
      );
    default:
      return true;
  }
}

export function matchesCategoryView(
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
      return tag === 'images' || IMAGE_EXTENSIONS.has(ext) || mime.startsWith('image/');
    case 'documents':
      return tag === 'documents' || DOCUMENT_EXTENSIONS.has(ext) || mime === 'application/pdf' || mime.includes('word') || mime.includes('excel') || mime.includes('spreadsheet') || mime.includes('presentation');
    case 'projects':
      return tag === 'projects' || PROJECT_EXTENSIONS.has(ext);
    case 'design':
      return tag === 'design' || DESIGN_EXTENSIONS.has(ext);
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

async function hashSharePassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(12);
  crypto.getRandomValues(saltBytes);
  let salt = '';
  for (let i = 0; i < saltBytes.length; i++) salt += saltBytes[i].toString(16).padStart(2, '0');
  const digest = await sha256HexText(`dp_pwd_v1:${salt}:${password}`);
  return `v1:${salt}:${digest}`;
}

async function verifySharePassword(password: string, storedHash: string | null | undefined): Promise<boolean> {
  if (!storedHash) return true;
  const parts = String(storedHash).split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const [, salt, expected] = parts;
  const actual = await sha256HexText(`dp_pwd_v1:${salt}:${password}`);
  return constantTimeEqual(actual, expected);
}

async function signPayload(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret || 'studycloud-drive-pro-hmac-v1'),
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
  filename: string;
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
    fn: params.filename,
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
    if (!row) break;
    if (row.parent_folder_id === folderId) return true;
    current = row.parent_folder_id ? String(row.parent_folder_id) : null;
  }
  return false;
}

async function collectFolderSubtreeIds(db: any, ownerId: string, rootFolderId: string): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT id, parent_folder_id FROM dp_folders WHERE owner_id = ?')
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

  // 2. Héritage d'un dossier ancêtre partagé avec l'utilisateur
  let ancestorId: string | null =
    resourceType === 'file'
      ? (record.folder_id ? String(record.folder_id) : null)
      : (record.parent_folder_id ? String(record.parent_folder_id) : null);

  for (let depth = 0; depth < MAX_FOLDER_DEPTH && ancestorId; depth++) {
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
    const parentRow: any = await db
      .prepare('SELECT parent_folder_id, deleted_at FROM dp_folders WHERE id = ? LIMIT 1')
      .bind(ancestorId)
      .first()
      .catch(() => null);
    if (!parentRow || parentRow.deleted_at) break;
    ancestorId = parentRow.parent_folder_id ? String(parentRow.parent_folder_id) : null;
  }

  return { allowed: false, role: null, ownerId, record: null };
}

async function buildFolderBreadcrumbs(
  db: any,
  folderId: string | null,
  ownerId: string
): Promise<Array<{ id: string; name: string }>> {
  if (!folderId) return [];
  const trail: Array<{ id: string; name: string }> = [];
  let current: string | null = folderId;
  const seen = new Set<string>();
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
    current = row.parent_folder_id ? String(row.parent_folder_id) : null;
  }
  return trail;
}

async function computeFolderRecursiveStats(
  db: any,
  ownerId: string
): Promise<Map<string, { sizeBytes: number; itemsCount: number }>> {
  const [foldersRes, filesRes] = await Promise.all([
    db
      .prepare('SELECT id, parent_folder_id FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL')
      .bind(ownerId)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare('SELECT folder_id, size_bytes FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL')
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
    const [filesRow, versionsRow, foldersRow, sharesRow, favRow, actRow]: any[] = await Promise.all([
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
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(name) + LENGTH(category_tag)), 0) as textBytes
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
        .prepare(`SELECT COUNT(*) as cnt FROM dp_favorites WHERE user_id = ?`)
        .bind(userId)
        .first()
        .catch(() => ({})),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(resource_name) + LENGTH(metadata_json)), 0) as textBytes
           FROM dp_activities WHERE owner_id = ?`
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

    const d1RowsCount =
      Number(filesRow?.totalCnt || 0) +
      Number(versionsRow?.cnt || 0) +
      Number(foldersRow?.cnt || 0) +
      Number(sharesRow?.cnt || 0) +
      Number(favRow?.cnt || 0) +
      Number(actRow?.cnt || 0);

    const d1TextBytes =
      Number(filesRow?.textBytes || 0) +
      Number(versionsRow?.textBytes || 0) +
      Number(foldersRow?.textBytes || 0) +
      Number(sharesRow?.textBytes || 0) +
      Number(actRow?.textBytes || 0);

    const d1EstimatedBytes = d1RowsCount > 0 ? d1TextBytes + d1RowsCount * 160 : 0;

    return {
      r2FilesCount,
      r2Bytes,
      activeFilesCount: Number(filesRow?.activeCnt || 0),
      trashedFilesCount: Number(filesRow?.trashedCnt || 0),
      versionsCount: Number(versionsRow?.cnt || 0),
      foldersCount: Number(foldersRow?.cnt || 0),
      sharesCount: Number(sharesRow?.cnt || 0),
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
    const code = decodeURIComponent(parts[1] || '').trim();
    const sub = parts[2] || '';
    if (!code) {
      return new Response(renderDriveShareHtml({ code: '', title: '', resourceType: 'file', ownerName: '', requiresPassword: false, notFound: true }), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    const share: any = await db
      .prepare('SELECT * FROM dp_shares WHERE share_code = ? AND share_type = ? LIMIT 1')
      .bind(code, 'link')
      .first()
      .catch(() => null);

    if (!share || share.revoked_at) {
      return new Response(renderDriveShareHtml({ code, title: '', resourceType: 'file', ownerName: '', requiresPassword: false, notFound: true }), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    const now = Date.now();
    const isExpired = Boolean(share.expires_at && Number(share.expires_at) <= now);
    const ownerRow: any = await db
      .prepare('SELECT name, email FROM users WHERE id = ? LIMIT 1')
      .bind(share.created_by)
      .first()
      .catch(() => null);
    const ownerName = String(ownerRow?.name || ownerRow?.email || 'Propriétaire');

    let resourceTitle = 'Ressource partagée';
    let targetFiles: any[] = [];

    if (share.resource_type === 'file') {
      const f: any = await db
        .prepare('SELECT * FROM dp_files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(share.resource_id, share.created_by)
        .first()
        .catch(() => null);
      if (!f) {
        return new Response(renderDriveShareHtml({ code, title: '', resourceType: 'file', ownerName, requiresPassword: false, notFound: true }), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      resourceTitle = String(f.original_name);
      targetFiles = [f];
    } else {
      const folder: any = await db
        .prepare('SELECT * FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(share.resource_id, share.created_by)
        .first()
        .catch(() => null);
      if (!folder) {
        return new Response(renderDriveShareHtml({ code, title: '', resourceType: 'folder', ownerName, requiresPassword: false, notFound: true }), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      resourceTitle = String(folder.name);
      const { results } = await db
        .prepare('SELECT * FROM dp_files WHERE folder_id = ? AND owner_id = ? AND deleted_at IS NULL ORDER BY original_name ASC LIMIT 200')
        .bind(folder.id, share.created_by)
        .all()
        .catch(() => ({ results: [] }));
      targetFiles = results || [];
    }

    if (isExpired) {
      return new Response(
        renderDriveShareHtml({
          code,
          title: resourceTitle,
          resourceType: share.resource_type,
          ownerName,
          requiresPassword: false,
          expired: true,
        }),
        { status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
    }

    const buildFilesWithSignedUrls = async () =>
      Promise.all(
        targetFiles.map(async (f) => ({
          id: String(f.id),
          name: String(f.original_name),
          sizeBytes: Number(f.size_bytes || 0),
          extension: String(f.extension || ''),
          downloadUrl: await buildSignedFileUrl({
            baseUrl: workerOrigin,
            fileId: String(f.id),
            versionId: String(f.version_id || 'v1'),
            storageKey: String(f.storage_key),
            disposition: 'attachment',
            filename: String(f.original_name),
            jwtSecret,
            ttlSeconds: SHARE_DOWNLOAD_TTL_SECONDS,
          }),
        }))
      );

    if (sub === 'unlock' && method === 'POST') {
      const ip = request.headers.get('CF-Connecting-IP') || 'anon';
      if (!checkDriveRateLimit(`share_unlock:${code}:${ip}`, 12, 60_000)) {
        return new Response(
          renderDriveShareHtml({
            code,
            title: resourceTitle,
            resourceType: share.resource_type,
            ownerName,
            requiresPassword: true,
            errorMsg: 'Trop de tentatives. Patientez une minute.',
          }),
          { status: 429, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }

      let pwd = '';
      const ct = request.headers.get('Content-Type') || '';
      if (ct.includes('application/json')) {
        const body: any = await request.json().catch(() => ({}));
        pwd = String(body?.password || '');
      } else {
        const form = await request.formData().catch(() => null);
        pwd = String(form?.get('password') || '');
      }

      const ok = await verifySharePassword(pwd, share.password_hash);
      if (!ok) {
        return new Response(
          renderDriveShareHtml({
            code,
            title: resourceTitle,
            resourceType: share.resource_type,
            ownerName,
            requiresPassword: true,
            errorMsg: 'Mot de passe incorrect.',
          }),
          { status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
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
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
    }

    if (share.password_hash) {
      return new Response(
        renderDriveShareHtml({
          code,
          title: resourceTitle,
          resourceType: share.resource_type,
          ownerName,
          requiresPassword: true,
        }),
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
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
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  }

  // --------------------------------------------------------------------------
  // B. STREAMING MÉDIA R2 SIGNÉ HMAC (`/api/drive-pro/media/:fileId`)
  //    Sécurité : aucune URL publique brute ; signature HMAC + expiration obligatoires.
  // --------------------------------------------------------------------------
  const mediaMatch = /^\/api\/drive-pro\/media\/([^/]+)$/.exec(path);
  if (mediaMatch && method === 'GET') {
    const fileId = decodeURIComponent(mediaMatch[1]);
    const versionId = url.searchParams.get('v') || '';
    const disposition = url.searchParams.get('d') === 'attachment' ? 'attachment' : 'inline';
    const expStr = url.searchParams.get('exp') || '';
    const sig = url.searchParams.get('sig') || '';
    const fnParam = sanitizeItemName(url.searchParams.get('fn') || 'fichier');

    if (!fileId || !expStr || !sig) {
      return errorResponse('Signature de téléchargement manquante.', 401, origin);
    }

    let storageKey = '';
    let mimeType = 'application/octet-stream';
    let origName = fnParam || 'fichier';

    if (versionId && versionId !== 'v1') {
      const vRow: any = await db
        .prepare('SELECT storage_key, mime_type, original_name FROM dp_file_versions WHERE id = ? AND file_id = ? LIMIT 1')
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
        .prepare('SELECT storage_key, mime_type, original_name FROM dp_files WHERE id = ? LIMIT 1')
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

    const valid = await verifySignedFileUrl({
      fileId,
      versionId,
      storageKey,
      disposition,
      expStr,
      sig,
      jwtSecret,
    });
    if (!valid) {
      return errorResponse('Lien signé invalide ou expiré.', 403, origin);
    }

    if (!bucket) {
      return errorResponse('Stockage objet R2 indisponible.', 503, origin);
    }

    const obj = await bucket.get(storageKey);
    if (!obj) {
      return errorResponse('Contenu du fichier introuvable dans le stockage cloud.', 404, origin);
    }

    // Anti-XSS : ne jamais exécuter du HTML ou SVG brut en inline sur le domaine du Worker
    const lowerMime = mimeType.toLowerCase();
    const safeDisposition =
      lowerMime.includes('html') || lowerMime.includes('javascript')
        ? 'attachment'
        : disposition;

    const headers: Record<string, string> = {
      ...corsHeaders(origin),
      'Content-Type': mimeType || 'application/octet-stream',
      'Content-Disposition': `${safeDisposition}; filename="${origName.replace(/"/g, '')}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
    };
    if (lowerMime.includes('svg')) {
      headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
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
    const [quota, driveUsage, prefsRow, countsRow, favCountRow, sharedWithMeRow, sharedByMeRow, recentFilesRes, recentActsRes]: any[] =
      await Promise.all([
        deps.checkStorageQuota
          ? deps.checkStorageQuota(userId, 0).catch(() => null)
          : Promise.resolve(null),
        computeDriveProStorageUsage(db, userId, rawEnv),
        db
          .prepare('SELECT view_mode, language, sort_by, sort_dir FROM dp_user_preferences WHERE user_id = ? LIMIT 1')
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
          .prepare('SELECT COUNT(*) as cnt FROM dp_favorites WHERE user_id = ?')
          .bind(userId)
          .first()
          .catch(() => ({ cnt: 0 })),
        db
          .prepare(
            `SELECT COUNT(*) as cnt FROM dp_share_recipients
             WHERE recipient_user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`
          )
          .bind(userId, Date.now())
          .first()
          .catch(() => ({ cnt: 0 })),
        db
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM dp_shares WHERE created_by = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)) +
               (SELECT COUNT(*) FROM dp_share_recipients WHERE owner_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)) as cnt`
          )
          .bind(userId, Date.now(), userId, Date.now())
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
        db
          .prepare(
            `SELECT * FROM dp_activities WHERE owner_id = ? OR actor_id = ?
             ORDER BY created_at DESC LIMIT 12`
          )
          .bind(userId, userId)
          .all()
          .catch(() => ({ results: [] })),
      ]);

    const activeFoldersRow: any = await db
      .prepare('SELECT COUNT(*) as cnt FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL')
      .bind(userId)
      .first()
      .catch(() => ({ cnt: 0 }));

    const allActiveFilesRes: any = await db
      .prepare('SELECT extension, mime_type, category_tag FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));

    const categoryCounts = { files: 0, images: 0, documents: 0, projects: 0, design: 0, other: 0 };
    for (const f of allActiveFilesRes?.results || []) {
      categoryCounts.files++;
      if (matchesCategoryView(f, 'images')) categoryCounts.images++;
      if (matchesCategoryView(f, 'documents')) categoryCounts.documents++;
      if (matchesCategoryView(f, 'projects')) categoryCounts.projects++;
      if (matchesCategoryView(f, 'design')) categoryCounts.design++;
      if (matchesCategoryView(f, 'other')) categoryCounts.other++;
    }

    const totalAllowedBytes = Math.max(100 * 1024 * 1024, Number(quota?.totalAllowedBytes || 100 * 1024 * 1024));
    const totalUsedBytes = Number(quota?.totalUsedBytes ?? driveUsage.totalBytes);
    const percentUsed = Math.min(100, Math.round((totalUsedBytes / totalAllowedBytes) * 100));

    return jsonResponse(
      {
        success: true,
        user: {
          id: userId,
          name: String(authUser.name || authUser.email || 'Utilisateur'),
          email: String(authUser.email || ''),
          avatarUrl: authUser.avatar_url || null,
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
        },
        stats: {
          activeFiles: Number(countsRow?.activeFiles || 0),
          activeFolders: Number(activeFoldersRow?.cnt || 0),
          trashedItems: Number(countsRow?.trashedFiles || 0),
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
    const dateFrom = Number(url.searchParams.get('dateFrom') || 0);
    const dateTo = Number(url.searchParams.get('dateTo') || 0);
    const sortBy = (url.searchParams.get('sortBy') || 'updated_at').toLowerCase();
    const sortDir = (url.searchParams.get('sortDir') || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit') || 50)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));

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

    const folderStatsMap = await computeFolderRecursiveStats(db, activeOwnerId);
    const breadcrumbs = await buildFolderBreadcrumbs(db, folderIdParam, activeOwnerId);

    let rawFolders: any[] = [];
    let rawFiles: any[] = [];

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
             WHERE f.owner_id = ? AND f.deleted_at IS NULL`
          )
          .bind(userId, userId)
          .all()
          .catch(() => ({ results: [] })),
        db
          .prepare(
            `SELECT fi.* FROM dp_files fi
             INNER JOIN dp_favorites fav ON fav.resource_type = 'file' AND fav.resource_id = fi.id AND fav.user_id = ?
             WHERE fi.owner_id = ? AND fi.deleted_at IS NULL`
          )
          .bind(userId, userId)
          .all()
          .catch(() => ({ results: [] })),
      ]);
      rawFolders = fRes?.results || [];
      rawFiles = fiRes?.results || [];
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
        return {
          id: String(f.id),
          parentFolderId: f.parent_folder_id ? String(f.parent_folder_id) : null,
          name: String(f.name),
          categoryTag: String(f.category_tag || 'general'),
          color: String(f.color || '#F4B94F'),
          sizeBytes: st.sizeBytes,
          itemsCount: st.itemsCount,
          isFavorite: favFolderSet.has(String(f.id)),
          ownerId: String(f.owner_id),
          ownerName: String(f.owner_id) === userId ? ownerName : 'Partagé',
          role: activeAccessRole,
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
        role: activeAccessRole,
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
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const now = Date.now();
    const [ownFoldersRes, ownFilesRes, sharedFilesRes, sharedFoldersRes]: any[] = await Promise.all([
      db
        .prepare(
          `SELECT id, name, parent_folder_id, category_tag, updated_at
           FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL AND (name LIKE ? OR category_tag LIKE ?)
           ORDER BY updated_at DESC LIMIT 20`
        )
        .bind(userId, like, like)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT id, original_name, folder_id, extension, mime_type, size_bytes, category_tag, updated_at
           FROM dp_files WHERE owner_id = ? AND deleted_at IS NULL AND (original_name LIKE ? OR extension LIKE ? OR category_tag LIKE ?)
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
             AND (sr.expires_at IS NULL OR sr.expires_at > ?) AND fi.original_name LIKE ?
           LIMIT 15`
        )
        .bind(userId, now, like)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT f.id, f.name, f.parent_folder_id, f.category_tag, f.updated_at, sr.permission
           FROM dp_share_recipients sr
           INNER JOIN dp_folders f ON f.id = sr.resource_id AND f.deleted_at IS NULL
           WHERE sr.recipient_user_id = ? AND sr.resource_type = 'folder' AND sr.revoked_at IS NULL
             AND (sr.expires_at IS NULL OR sr.expires_at > ?) AND f.name LIKE ?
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
            updatedAt: Number(f.updated_at),
            shared: false,
          })),
          ...(sharedFoldersRes?.results || []).map((f: any) => ({
            id: f.id,
            name: f.name,
            parentFolderId: f.parent_folder_id,
            categoryTag: f.category_tag,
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
      .prepare('SELECT id, parent_folder_id, name, category_tag FROM dp_folders WHERE owner_id = ? AND deleted_at IS NULL ORDER BY name ASC')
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
    const color = /^#[0-9a-fA-F]{6}$/.test(String(body?.color || '')) ? String(body.color) : '#F4B94F';

    let targetOwnerId = userId;
    if (parentFolderId) {
      const access = await checkUserResourceAccess(db, userId, 'folder', parentFolderId);
      if (!access.allowed || (access.role !== 'owner' && access.role !== 'editor') || !access.ownerId) {
        return errorResponse('Permission insuffisante pour créer un dossier ici.', 403, origin);
      }
      targetOwnerId = access.ownerId;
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
        `INSERT INTO dp_folders (id, owner_id, parent_folder_id, name, category_tag, color, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .bind(id, targetOwnerId, parentFolderId, name, categoryTag, color, now, now)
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
          sizeBytes: 0,
          itemsCount: 0,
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
  // 6. OPÉRATIONS SUR UN DOSSIER (`/api/drive-pro/folders/:id...`)
  // --------------------------------------------------------------------------
  const folderActionMatch = /^\/api\/drive-pro\/folders\/([^/]+)(?:\/(restore|files-manifest))?$/.exec(path);
  if (folderActionMatch) {
    const folderId = decodeURIComponent(folderActionMatch[1]);
    const subAction = folderActionMatch[2] || '';

    const access = await checkUserResourceAccess(db, userId, 'folder', folderId);
    if (!access.allowed || !access.ownerId || !access.record) {
      return errorResponse('Dossier introuvable ou accès refusé.', 404, origin);
    }
    const targetOwnerId = access.ownerId;

    // 6a. Manifeste de téléchargement ZIP d'un dossier (récursif avec chemins relatifs)
    if (subAction === 'files-manifest' && method === 'GET') {
      const subtreeIds = await collectFolderSubtreeIds(db, targetOwnerId, folderId);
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
      const body: any = await request.json().catch(() => ({}));
      const nextName = body?.name !== undefined ? sanitizeItemName(body.name) : String(access.record.name);
      if (!nextName) return errorResponse('Nom de dossier invalide.', 400, origin);

      let nextParent: string | null = access.record.parent_folder_id ? String(access.record.parent_folder_id) : null;
      let moved = false;
      if (body?.parentFolderId !== undefined) {
        nextParent = body.parentFolderId ? String(body.parentFolderId).trim() : null;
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
        }
        moved = nextParent !== (access.record.parent_folder_id || null);
      }

      const nextCategory = body?.categoryTag !== undefined ? String(body.categoryTag).toLowerCase().slice(0, 32) : String(access.record.category_tag || 'general');
      const nextColor = body?.color && /^#[0-9a-fA-F]{6}$/.test(String(body.color)) ? String(body.color) : String(access.record.color || '#F4B94F');
      const now = Date.now();

      await db
        .prepare('UPDATE dp_folders SET name = ?, parent_folder_id = ?, category_tag = ?, color = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .bind(nextName, nextParent, nextCategory, nextColor, now, folderId, targetOwnerId)
        .run();

      await logActivity(db, {
        actorId: userId,
        ownerId: targetOwnerId,
        action: moved ? 'move' : 'rename',
        resourceType: 'folder',
        resourceId: folderId,
        resourceName: nextName,
      });

      return jsonResponse({ success: true, folder: { id: folderId, name: nextName, parentFolderId: nextParent, categoryTag: nextCategory, color: nextColor, updatedAt: now } }, 200, origin);
    }

    // 6d. Suppression logique (Corbeille) ou définitive (`?permanent=1`)
    if (!subAction && method === 'DELETE') {
      if (access.role !== 'owner') {
        return errorResponse('Seul le propriétaire peut supprimer ce dossier.', 403, origin);
      }
      const permanent = url.searchParams.get('permanent') === '1';
      const subtreeIds = await collectFolderSubtreeIds(db, targetOwnerId, folderId);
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

      // Purge définitive : supprimer tous les blobs R2 + versions + lignes D1 + partages + favoris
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
          await db.prepare('DELETE FROM dp_file_versions WHERE file_id = ? AND owner_id = ?').bind(f.id, targetOwnerId).run();
          await db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('file', f.id).run();
          await db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('file', f.id).run();
          await db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('file', f.id).run();
          await db.prepare('DELETE FROM dp_files WHERE id = ? AND owner_id = ?').bind(f.id, targetOwnerId).run();
        }
        await db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('folder', sid).run();
        await db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('folder', sid).run();
        await db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('folder', sid).run();
        await db.prepare('DELETE FROM dp_folders WHERE id = ? AND owner_id = ?').bind(sid, targetOwnerId).run();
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
    if (!checkDriveRateLimit(`upload:${userId}`, 60, 60_000)) {
      return errorResponse('Trop d’uploads simultanés. Patientez quelques secondes.', 429, origin);
    }
    if (!bucket) {
      return errorResponse('Stockage objet R2 indisponible.', 503, origin);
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
    if (ext && BLOCKED_EXTENSIONS.has(ext)) {
      return errorResponse(`Format exécutable non autorisé pour des raisons de sécurité (.${ext}).`, 400, origin);
    }

    const fileBytes = await fileObj.arrayBuffer();
    const sizeBytes = fileBytes.byteLength;
    if (sizeBytes === 0) {
      return errorResponse('Impossible de téléverser un fichier vide (0 octet).', 400, origin);
    }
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

    // Cas A : Remplacement -> crée une nouvelle version en conservant l'historique !
    if (existingRow && collisionPolicy === 'replace') {
      const fileId = String(existingRow.id);
      const nextVersionNumber = Number(existingRow.version_number || 1) + 1;
      const versionId = genId('ver');
      const storageKey = `drive-pro/${targetOwnerId}/${fileId}/${versionId}`;

      await bucket.put(storageKey, fileBytes, {
        httpMetadata: { contentType: mimeType },
        customMetadata: { ownerId: targetOwnerId, fileId, versionId, checksum },
      });

      await db
        .prepare(
          `INSERT INTO dp_file_versions (id, file_id, owner_id, version_number, storage_key, original_name, mime_type, size_bytes, checksum, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(versionId, fileId, targetOwnerId, nextVersionNumber, storageKey, safeName, mimeType, sizeBytes, checksum, userId, now)
        .run();

      await db
        .prepare(
          `UPDATE dp_files
           SET storage_key = ?, mime_type = ?, extension = ?, category_tag = ?, size_bytes = ?, checksum = ?, version_id = ?, version_number = ?, updated_at = ?
           WHERE id = ? AND owner_id = ?`
        )
        .bind(storageKey, mimeType, ext, categoryTag, sizeBytes, checksum, versionId, nextVersionNumber, now, fileId, targetOwnerId)
        .run();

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
            isFavorite: false,
            ownerId: targetOwnerId,
            createdAt: Number(existingRow.created_at),
            updatedAt: now,
          },
        },
        200,
        origin
      );
    }

    // Cas B : Nouveau fichier (ou keep_both avec suffixe unique)
    let finalName = safeName;
    if (existingRow && collisionPolicy === 'keep_both') {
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
          break;
        }
      }
    }

    const fileId = genId('fil');
    const versionId = genId('ver');
    const storageKey = `drive-pro/${targetOwnerId}/${fileId}/${versionId}`;

    await bucket.put(storageKey, fileBytes, {
      httpMetadata: { contentType: mimeType },
      customMetadata: { ownerId: targetOwnerId, fileId, versionId, checksum },
    });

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
    const fileId = decodeURIComponent(fileVersionRestoreMatch[1]);
    const versionId = decodeURIComponent(fileVersionRestoreMatch[2]);
    const access = await checkUserResourceAccess(db, userId, 'file', fileId);
    if (!access.allowed || (access.role !== 'owner' && access.role !== 'editor') || !access.ownerId || !access.record) {
      return errorResponse('Permission insuffisante pour restaurer une version.', 403, origin);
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
  if (fileMatch) {
    const fileId = decodeURIComponent(fileMatch[1]);
    const subAction = fileMatch[2] || '';
    const access = await checkUserResourceAccess(db, userId, 'file', fileId);
    if (!access.allowed || !access.ownerId || !access.record) {
      return errorResponse('Fichier introuvable ou accès refusé.', 404, origin);
    }
    const f = access.record;
    const targetOwnerId = access.ownerId;

    // 9a. Génération d'URL signée à courte durée (Aperçu inline ou Téléchargement)
    if (subAction === 'signed-url' && method === 'GET') {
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
        buildFolderBreadcrumbs(db, f.folder_id ? String(f.folder_id) : null, targetOwnerId),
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
            locationPath: ['Files', ...breadcrumbs.map((b) => b.name)].join(' / '),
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

    // 9c. Copier un fichier (copie binaire R2 + contrôle quota)
    if (subAction === 'copy' && method === 'POST') {
      if (!bucket) return errorResponse('Stockage objet R2 indisponible.', 503, origin);
      const body: any = await request.json().catch(() => ({}));
      const destFolderId = body?.folderId !== undefined ? (body.folderId ? String(body.folderId) : null) : (f.folder_id ? String(f.folder_id) : null);
      const sizeBytes = Number(f.size_bytes || 0);

      if (deps.checkStorageQuota) {
        const quota = await deps.checkStorageQuota(userId, sizeBytes);
        if (quota && !quota.allowed) {
          return jsonResponse({ success: false, code: 'STORAGE_QUOTA_EXCEEDED', error: quota.error || 'Quota de stockage dépassé.' }, 413, origin);
        }
      }

      const srcObj = await bucket.get(String(f.storage_key));
      if (!srcObj) return errorResponse('Fichier source introuvable sur R2.', 404, origin);
      const bytes = await srcObj.arrayBuffer();

      const copyId = genId('fil');
      const verId = genId('ver');
      const copyKey = `drive-pro/${userId}/${copyId}/${verId}`;
      const copyName = appendSuffixBeforeExt(String(f.original_name), 2);
      const now = Date.now();

      await bucket.put(copyKey, bytes, { httpMetadata: { contentType: String(f.mime_type || 'application/octet-stream') } });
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
      const body: any = await request.json().catch(() => ({}));
      const nextName = body?.name !== undefined ? sanitizeItemName(body.name) : String(f.original_name);
      if (!nextName) return errorResponse('Nom de fichier invalide.', 400, origin);

      const nextExt = extractExtension(nextName) || String(f.extension || '');
      if (nextExt && BLOCKED_EXTENSIONS.has(nextExt)) {
        return errorResponse(`Extension non autorisée (.${nextExt}).`, 400, origin);
      }

      let nextFolderId: string | null = f.folder_id ? String(f.folder_id) : null;
      let moved = false;
      if (body?.folderId !== undefined) {
        nextFolderId = body.folderId ? String(body.folderId).trim() : null;
        if (nextFolderId) {
          const destOk: any = await db
            .prepare('SELECT id FROM dp_folders WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1')
            .bind(nextFolderId, targetOwnerId)
            .first()
            .catch(() => null);
          if (!destOk) return errorResponse('Dossier de destination introuvable.', 404, origin);
        }
        moved = nextFolderId !== (f.folder_id || null);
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
      await db.prepare('DELETE FROM dp_file_versions WHERE file_id = ? AND owner_id = ?').bind(f.id, userId).run();
      await db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('file', f.id).run();
      await db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('file', f.id).run();
      await db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('file', f.id).run();
    }
    for (const d of trashedFolders || []) {
      await db.prepare('DELETE FROM dp_favorites WHERE resource_type = ? AND resource_id = ?').bind('folder', d.id).run();
      await db.prepare('DELETE FROM dp_shares WHERE resource_type = ? AND resource_id = ?').bind('folder', d.id).run();
      await db.prepare('DELETE FROM dp_share_recipients WHERE resource_type = ? AND resource_id = ?').bind('folder', d.id).run();
    }

    await db.batch([
      db.prepare('DELETE FROM dp_files WHERE owner_id = ? AND deleted_at IS NOT NULL').bind(userId),
      db.prepare('DELETE FROM dp_folders WHERE owner_id = ? AND deleted_at IS NOT NULL').bind(userId),
    ]);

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
        if (it.type !== 'file' && it.type !== 'folder') continue;
        await db
          .prepare('INSERT OR IGNORE INTO dp_favorites (user_id, resource_type, resource_id, created_at) VALUES (?, ?, ?, ?)')
          .bind(userId, it.type, it.id, now)
          .run();
        affected++;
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
      }
      for (const it of items) {
        if (it.type === 'folder') {
          if (await isDescendantOrSelf(db, userId, it.id, targetFolderId)) continue;
          await db
            .prepare('UPDATE dp_folders SET parent_folder_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
            .bind(targetFolderId, now, it.id, userId)
            .run();
          affected++;
        } else if (it.type === 'file') {
          await db
            .prepare('UPDATE dp_files SET folder_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
            .bind(targetFolderId, now, it.id, userId)
            .run();
          affected++;
        }
      }
      return jsonResponse({ success: true, affected }, 200, origin);
    }

    if (action === 'trash') {
      for (const it of items) {
        if (it.type === 'folder') {
          const subtree = await collectFolderSubtreeIds(db, userId, it.id);
          for (const sid of subtree) {
            await db.prepare('UPDATE dp_folders SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?').bind(now, now, sid, userId).run();
            await db.prepare('UPDATE dp_files SET deleted_at = ?, updated_at = ? WHERE folder_id = ? AND owner_id = ?').bind(now, now, sid, userId).run();
          }
          affected++;
        } else if (it.type === 'file') {
          await db.prepare('UPDATE dp_files SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?').bind(now, now, it.id, userId).run();
          affected++;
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
      return jsonResponse({ success: true, isFavorite: false }, 200, origin);
    }

    await db
      .prepare('INSERT INTO dp_favorites (user_id, resource_type, resource_id, created_at) VALUES (?, ?, ?, ?)')
      .bind(userId, resourceType, resourceId, Date.now())
      .run();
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
             CASE WHEN sr.resource_type = 'file' THEN f.size_bytes ELSE 0 END as size_bytes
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
             CASE WHEN s.resource_type = 'file' THEN f.size_bytes ELSE 0 END as size_bytes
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
          .filter((r: any) => r.resource_name)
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
            createdAt: Number(r.created_at),
          })),
        sharedByMeLinks: (byMeLinksRes?.results || [])
          .filter((l: any) => l.resource_name)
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
            downloadCount: Number(l.download_count || 0),
            createdAt: Number(l.created_at),
          })),
      },
      200,
      origin
    );
  }

  // 13b. Partager avec un compte StudyCloud (email ou ID)
  if (path === '/api/drive-pro/shares/user' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const resourceType = body?.resourceType === 'folder' ? 'folder' : 'file';
    const resourceId = String(body?.resourceId || '').trim();
    const targetQuery = String(body?.recipient || '').trim();
    const permission = body?.permission === 'editor' ? 'editor' : 'viewer';
    const expiresAt = body?.expiresAt ? Number(body.expiresAt) : null;

    if (!resourceId || !targetQuery) {
      return errorResponse('Ressource et destinataire (e-mail ou identifiant) requis.', 400, origin);
    }

    const access = await checkUserResourceAccess(db, userId, resourceType, resourceId);
    if (!access.allowed || access.role !== 'owner' || !access.record) {
      return errorResponse('Seul le propriétaire peut partager cette ressource.', 403, origin);
    }

    const targetUser: any = await db
      .prepare('SELECT id, name, email FROM users WHERE LOWER(email) = LOWER(?) OR id = ? LIMIT 1')
      .bind(targetQuery, targetQuery)
      .first()
      .catch(() => null);

    if (!targetUser) {
      return errorResponse('Aucun compte StudyCloud trouvé avec cette adresse e-mail ou cet identifiant.', 404, origin);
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
    const recId = decodeURIComponent(userSharePatchMatch[1]);
    const row: any = await db
      .prepare('SELECT * FROM dp_share_recipients WHERE id = ? AND owner_id = ? LIMIT 1')
      .bind(recId, userId)
      .first()
      .catch(() => null);
    if (!row) return errorResponse('Partage introuvable.', 404, origin);

    if (method === 'DELETE') {
      await db.prepare('UPDATE dp_share_recipients SET revoked_at = ? WHERE id = ?').bind(Date.now(), recId).run();
      await logActivity(db, {
        actorId: userId,
        ownerId: userId,
        action: 'revoke_share',
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        resourceName: String(row.recipient_email || row.resource_id),
      });
      return jsonResponse({ success: true, revoked: true }, 200, origin);
    }

    const body: any = await request.json().catch(() => ({}));
    if (body?.revoke) {
      await db.prepare('UPDATE dp_share_recipients SET revoked_at = ? WHERE id = ?').bind(Date.now(), recId).run();
      return jsonResponse({ success: true, revoked: true }, 200, origin);
    }
    const nextPerm = body?.permission === 'editor' ? 'editor' : 'viewer';
    await db.prepare('UPDATE dp_share_recipients SET permission = ? WHERE id = ?').bind(nextPerm, recId).run();
    return jsonResponse({ success: true, permission: nextPerm }, 200, origin);
  }

  // 13d. Créer un lien de partage révocable sécurisé
  if (path === '/api/drive-pro/shares/link' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const resourceType = body?.resourceType === 'folder' ? 'folder' : 'file';
    const resourceId = String(body?.resourceId || '').trim();
    const password = String(body?.password || '').trim();
    const expiresAt = body?.expiresAt ? Number(body.expiresAt) : null;

    if (!resourceId) return errorResponse('Ressource manquante.', 400, origin);

    const access = await checkUserResourceAccess(db, userId, resourceType, resourceId);
    if (!access.allowed || access.role !== 'owner' || !access.record) {
      return errorResponse('Seul le propriétaire peut créer un lien de partage.', 403, origin);
    }

    const shareId = genId('lnk');
    const shareCode = genShareCode();
    const tokenHash = await sha256HexText(shareCode);
    const passwordHash = password ? await hashSharePassword(password) : null;
    const now = Date.now();

    await db
      .prepare(
        `INSERT INTO dp_shares (
          id, resource_type, resource_id, created_by, share_type, permission, token_hash, share_code,
          expires_at, password_hash, revoked_at, download_count, created_at
        ) VALUES (?, ?, ?, ?, 'link', 'viewer', ?, ?, ?, ?, NULL, 0, ?)`
      )
      .bind(shareId, resourceType, resourceId, userId, tokenHash, shareCode, expiresAt, passwordHash, now)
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
    const shareId = decodeURIComponent(linkDeleteMatch[1]);
    const row: any = await db
      .prepare('SELECT * FROM dp_shares WHERE id = ? AND created_by = ? LIMIT 1')
      .bind(shareId, userId)
      .first()
      .catch(() => null);
    if (!row) return errorResponse('Lien de partage introuvable.', 404, origin);

    await db.prepare('UPDATE dp_shares SET revoked_at = ? WHERE id = ?').bind(Date.now(), shareId).run();
    await logActivity(db, {
      actorId: userId,
      ownerId: userId,
      action: 'revoke_link',
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      resourceName: String(row.share_code || shareId),
    });
    return jsonResponse({ success: true, revoked: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 14. JOURNAL D'ACTIVITÉ (`GET /api/drive-pro/activities`)
  // --------------------------------------------------------------------------
  if (path === '/api/drive-pro/activities' && method === 'GET') {
    const actionFilter = (url.searchParams.get('action') || 'all').toLowerCase();
    const period = (url.searchParams.get('period') || 'all').toLowerCase();
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit') || 50)));

    let cutoff = 0;
    const now = Date.now();
    if (period === 'today') cutoff = now - 24 * 3600 * 1000;
    else if (period === '7d') cutoff = now - 7 * 24 * 3600 * 1000;
    else if (period === '30d') cutoff = now - 30 * 24 * 3600 * 1000;

    const { results } = await db
      .prepare(
        `SELECT a.*, u.name as actor_name, u.email as actor_email
         FROM dp_activities a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE (a.owner_id = ? OR a.actor_id = ?) AND a.created_at >= ?
         ORDER BY a.created_at DESC LIMIT ?`
      )
      .bind(userId, userId, cutoff, limit)
      .all()
      .catch(() => ({ results: [] }));

    const filtered = (results || []).filter((a: any) => {
      if (actionFilter === 'all') return true;
      return String(a.action || '').toLowerCase().includes(actionFilter);
    });

    return jsonResponse(
      {
        success: true,
        activities: filtered.map((a: any) => ({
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
    const viewMode = body?.viewMode === 'list' ? 'list' : 'grid';
    const language = body?.language === 'en' ? 'en' : 'fr';
    const sortBy = ['name', 'updated_at', 'size', 'type'].includes(String(body?.sortBy)) ? String(body.sortBy) : 'updated_at';
    const sortDir = body?.sortDir === 'asc' ? 'asc' : 'desc';
    const now = Date.now();

    await db
      .prepare(
        `INSERT INTO dp_user_preferences (user_id, view_mode, language, sort_by, sort_dir, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           view_mode = excluded.view_mode,
           language = excluded.language,
           sort_by = excluded.sort_by,
           sort_dir = excluded.sort_dir,
           updated_at = excluded.updated_at`
      )
      .bind(userId, viewMode, language, sortBy, sortDir, now)
      .run();

    return jsonResponse({ success: true, preferences: { viewMode, language, sortBy, sortDir } }, 200, origin);
  }

  return errorResponse('Route Espace Cloud Pro introuvable.', 404, origin);
}
