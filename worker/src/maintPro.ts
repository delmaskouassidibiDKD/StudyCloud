/**
 * StudyCloud — Module MaintPro (Gestion de Maintenance & Atelier)
 * Backend Cloudflare Worker :
 *  - 11 tables relationnelles D1 isolées par user_id (préfixe mp_)
 *  - Médias binaires (photos Avant/Après, scans bons papier, signatures PNG, notes vocales) dans R2
 *  - Isolation multi-tenant stricte : identité EXCLUSIVEMENT issue du JWT vérifié (getAuthUser)
 *  - Contrôle anti-IDOR sur chaque entité et anti-traversal + HMAC-SHA256 sur chaque média R2
 *  - Intégration native avec le quota et la facturation de stockage StudyCloud (D1 + R2)
 */

export interface MaintProQuotaCheckResult {
  allowed: boolean;
  totalAllowedBytes: number;
  totalUsedBytes: number;
  remainingBytes: number;
  totalAllowedMb: number;
  totalUsedMb: number;
  error?: string;
}

export interface MaintProStorageUsage {
  r2FilesCount: number;
  r2Bytes: number;
  taskPhotosCount: number;
  taskPhotosBytes: number;
  voucherMediaCount: number;
  voucherMediaBytes: number;
  voiceNotesCount: number;
  voiceNotesBytes: number;
  d1RowsCount: number;
  d1TextBytes: number;
  d1EstimatedBytes: number;
  totalBytes: number;
  entities: {
    assets: number;
    tasks: number;
    vouchers: number;
    missingParts: number;
    stockParts: number;
    billingDocs: number;
    team: number;
  };
}

export interface MaintProWorkerDeps {
  db: any;
  rawEnv: any;
  origin: string;
  jwtSecret: string;
  getAuthUser: (req: Request) => Promise<any | null>;
  corsHeaders: (origin?: string) => Record<string, string>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  checkStorageQuota?: (userId: string, incomingBytes?: number) => Promise<MaintProQuotaCheckResult>;
  recalculateUserStorage?: (userId: string) => Promise<any>;
}

const MAX_IMAGE_BYTES = 1500 * 1024; // 1.5 Mo max par image / scan bon papier / signature
const MAX_AUDIO_BYTES = 3000 * 1024; // 3 Mo max par note vocale
const SIGNED_MEDIA_TTL_SECONDS = 12 * 3600; // 12 heures

const initializedMaintProDbs = new WeakSet<object>();

// ============================================================================
// 1. AUTO-INITIALISATION DES 11 TABLES D1 (IDEMPOTENTE)
// ============================================================================

export async function ensureMaintProTables(db: any): Promise<void> {
  if (!db || initializedMaintProDbs.has(db)) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS mp_workshops (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      workshop_name TEXT NOT NULL DEFAULT 'Mon Atelier Maintenance',
      chief_name TEXT NOT NULL DEFAULT '',
      company_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'FCFA',
      default_vat_rate REAL NOT NULL DEFAULT 18,
      categories_json TEXT NOT NULL DEFAULT '[]',
      hse_checklist_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_workshops_user ON mp_workshops(user_id)`,

    `CREATE TABLE IF NOT EXISTS mp_team_members (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL DEFAULT 'Maintenance générale',
      phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'TECHNICIEN',
      presence TEXT NOT NULL DEFAULT 'PRESENT',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_team_user ON mp_team_members(user_id, created_at)`,

    `CREATE TABLE IF NOT EXISTS mp_assets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Équipements',
      brand_model TEXT NOT NULL DEFAULT '',
      serial_number TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'EN_MARCHE',
      preventive_every_days INTEGER NOT NULL DEFAULT 30,
      last_maintenance_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_assets_user ON mp_assets(user_id, status, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      asset_id TEXT NOT NULL DEFAULT 'custom',
      asset_name TEXT NOT NULL,
      scheduled_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      completed_date TEXT DEFAULT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'NORMALE',
      status TEXT NOT NULL DEFAULT 'A_FAIRE',
      technician_ids_json TEXT NOT NULL DEFAULT '[]',
      hse_checks_json TEXT NOT NULL DEFAULT '{}',
      timer_running INTEGER NOT NULL DEFAULT 0,
      timer_started_at INTEGER DEFAULT NULL,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      downtime_minutes INTEGER NOT NULL DEFAULT 0,
      estimated_cost_fcfa REAL NOT NULL DEFAULT 0,
      voice_note_r2_key TEXT DEFAULT NULL,
      voice_note_size_bytes INTEGER NOT NULL DEFAULT 0,
      voice_note_duration_sec INTEGER DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_tasks_user_date ON mp_tasks(user_id, scheduled_date, status)`,
    `CREATE INDEX IF NOT EXISTS idx_mp_tasks_user_asset ON mp_tasks(user_id, asset_id)`,

    `CREATE TABLE IF NOT EXISTS mp_task_photos (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'Constat',
      r2_key TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (task_id) REFERENCES mp_tasks(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_task_photos_task ON mp_task_photos(user_id, task_id, created_at)`,

    `CREATE TABLE IF NOT EXISTS mp_vouchers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      number TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'PHOTO_PAPIER',
      date TEXT NOT NULL,
      asset_id TEXT DEFAULT NULL,
      asset_name TEXT NOT NULL DEFAULT '',
      task_id TEXT DEFAULT NULL,
      operator_name TEXT NOT NULL DEFAULT '',
      technician_name TEXT NOT NULL DEFAULT '',
      caisse_recipient TEXT NOT NULL DEFAULT 'Caisse / Magasin Pièces',
      step TEXT NOT NULL DEFAULT 'RECU',
      photo_r2_key TEXT DEFAULT NULL,
      photo_size_bytes INTEGER NOT NULL DEFAULT 0,
      photo_enhanced INTEGER NOT NULL DEFAULT 1,
      signature_r2_key TEXT DEFAULT NULL,
      signature_size_bytes INTEGER NOT NULL DEFAULT 0,
      signed_at TEXT DEFAULT NULL,
      deposited_at TEXT DEFAULT NULL,
      retrieved_at TEXT DEFAULT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_vouchers_user ON mp_vouchers(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_voucher_lines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      voucher_id TEXT NOT NULL,
      ref TEXT NOT NULL DEFAULT '',
      designation TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      unit_price_fcfa REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (voucher_id) REFERENCES mp_vouchers(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_voucher_lines_voucher ON mp_voucher_lines(user_id, voucher_id, sort_order)`,

    `CREATE TABLE IF NOT EXISTS mp_missing_parts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      asset_id TEXT DEFAULT NULL,
      asset_name TEXT NOT NULL DEFAULT '',
      task_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      reference TEXT NOT NULL DEFAULT '',
      quantity REAL NOT NULL DEFAULT 1,
      unit_cost_fcfa REAL NOT NULL DEFAULT 0,
      urgency TEXT NOT NULL DEFAULT 'HAUTE',
      status TEXT NOT NULL DEFAULT 'A_ACHETER',
      requested_date TEXT NOT NULL,
      received_date TEXT DEFAULT NULL,
      supplier TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_missing_parts_user ON mp_missing_parts(user_id, status, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_stock_parts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      reference TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Mécanique',
      quantity REAL NOT NULL DEFAULT 0,
      min_quantity REAL NOT NULL DEFAULT 1,
      unit_cost_fcfa REAL NOT NULL DEFAULT 0,
      location TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_stock_parts_user ON mp_stock_parts(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_billing_docs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      number TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'DEVIS',
      status TEXT NOT NULL DEFAULT 'BROUILLON',
      date TEXT NOT NULL,
      valid_until TEXT DEFAULT NULL,
      client_or_service TEXT NOT NULL,
      contact_phone TEXT NOT NULL DEFAULT '',
      asset_name TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      apply_vat INTEGER NOT NULL DEFAULT 1,
      vat_rate REAL NOT NULL DEFAULT 18,
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_billing_docs_user ON mp_billing_docs(user_id, type, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_billing_lines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      billing_doc_id TEXT NOT NULL,
      description TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'PIECE',
      quantity REAL NOT NULL DEFAULT 1,
      unit_price_fcfa REAL NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (billing_doc_id) REFERENCES mp_billing_docs(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_billing_lines_doc ON mp_billing_lines(user_id, billing_doc_id, sort_order)`,
  ];

  await db.batch(statements.map((sql) => db.prepare(sql)));
  initializedMaintProDbs.add(db);
}

// ============================================================================
// 2. UTILITAIRES SÉCURITÉ, R2 & SIGNATURE HMAC-SHA256
// ============================================================================

function getPrimaryBucket(rawEnv: any): any {
  return rawEnv?.BUCKET || rawEnv?.MON_R2_STUDYCLOUD || null;
}

function generateId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function safeJsonParse<T>(raw: any, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function estimateJsonBytes(val: any): number {
  try {
    return new TextEncoder().encode(JSON.stringify(val ?? '')).byteLength + 160;
  } catch {
    return 512;
  }
}

function isSafeUserR2Key(key: string, userId: string): boolean {
  if (!key || typeof key !== 'string') return false;
  if (key.includes('..') || key.includes('\0') || key.includes('\\')) return false;
  return key.startsWith(`maintpro/${userId}/`);
}

async function signMediaKey(key: string, exp: number, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret || 'studycloud-maintpro-media'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(`${key}|${exp}`));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function verifyMediaSig(key: string, expStr: string, sig: string, secret: string): Promise<boolean> {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await signMediaKey(key, exp, secret);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  }
  return diff === 0;
}

async function buildSignedMediaUrl(
  baseUrl: string,
  r2Key: string | null | undefined,
  jwtSecret: string
): Promise<string | undefined> {
  if (!r2Key) return undefined;
  const exp = Math.floor(Date.now() / 1000) + SIGNED_MEDIA_TTL_SECONDS;
  const sig = await signMediaKey(r2Key, exp, jwtSecret);
  return `${baseUrl}/api/maintpro/media?key=${encodeURIComponent(r2Key)}&exp=${exp}&sig=${sig}`;
}

function decodeBase64DataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const match = /^data:([a-zA-Z0-9.+/-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const cleanB64 = match[2].replace(/\s+/g, '');
  const binary = atob(cleanB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mime, bytes };
}

function validateImageBytes(bytes: Uint8Array): { ok: boolean; mime: string; ext: string } {
  if (bytes.byteLength < 8 || bytes.byteLength > MAX_IMAGE_BYTES) {
    return { ok: false, mime: '', ext: '' };
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ok: true, mime: 'image/png', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, mime: 'image/jpeg', ext: 'jpg' };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ok: true, mime: 'image/webp', ext: 'webp' };
  }
  return { ok: false, mime: '', ext: '' };
}

function validateAudioMimeAndSize(mime: string, bytes: Uint8Array): { ok: boolean; mime: string; ext: string } {
  if (bytes.byteLength < 16 || bytes.byteLength > MAX_AUDIO_BYTES) {
    return { ok: false, mime: '', ext: '' };
  }
  const clean = mime.toLowerCase();
  if (clean.includes('webm')) return { ok: true, mime: 'audio/webm', ext: 'webm' };
  if (clean.includes('mp4') || clean.includes('m4a')) return { ok: true, mime: 'audio/mp4', ext: 'm4a' };
  if (clean.includes('ogg')) return { ok: true, mime: 'audio/ogg', ext: 'ogg' };
  if (clean.includes('mpeg') || clean.includes('mp3')) return { ok: true, mime: 'audio/mpeg', ext: 'mp3' };
  return { ok: false, mime: '', ext: '' };
}

async function deleteR2KeySafe(rawEnv: any, key: string | null | undefined, userId: string): Promise<void> {
  if (!key || !isSafeUserR2Key(key, userId)) return;
  const bucket = getPrimaryBucket(rawEnv);
  if (!bucket) return;
  try {
    await bucket.delete(key);
  } catch {
    // Ignore R2 delete errors
  }
}

// ============================================================================
// 3. CALCUL EXACT DU STOCKAGE D1 + R2 POUR FACTURATION & "MON STOCKAGE"
// ============================================================================

export async function computeMaintProStorageUsage(
  db: any,
  userId: string,
  _rawEnv?: any
): Promise<MaintProStorageUsage> {
  const empty: MaintProStorageUsage = {
    r2FilesCount: 0,
    r2Bytes: 0,
    taskPhotosCount: 0,
    taskPhotosBytes: 0,
    voucherMediaCount: 0,
    voucherMediaBytes: 0,
    voiceNotesCount: 0,
    voiceNotesBytes: 0,
    d1RowsCount: 0,
    d1TextBytes: 0,
    d1EstimatedBytes: 0,
    totalBytes: 0,
    entities: {
      assets: 0,
      tasks: 0,
      vouchers: 0,
      missingParts: 0,
      stockParts: 0,
      billingDocs: 0,
      team: 0,
    },
  };
  if (!db || !userId) return empty;

  try {
    await ensureMaintProTables(db);
    const [
      workshopStat,
      teamStat,
      assetStat,
      taskStat,
      photoStat,
      voucherStat,
      vLineStat,
      missingStat,
      stockStat,
      billingStat,
      bLineStat,
    ] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(workshop_name,'')) + LENGTH(COALESCE(chief_name,'')) + LENGTH(COALESCE(company_name,'')) + LENGTH(COALESCE(address,'')) + LENGTH(COALESCE(categories_json,'')) + LENGTH(COALESCE(hse_checklist_json,''))), 0) as textBytes
           FROM mp_workshops WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(name,'')) + LENGTH(COALESCE(specialty,'')) + LENGTH(COALESCE(phone,''))), 0) as textBytes
           FROM mp_team_members WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(code,'')) + LENGTH(COALESCE(name,'')) + LENGTH(COALESCE(category,'')) + LENGTH(COALESCE(brand_model,'')) + LENGTH(COALESCE(serial_number,'')) + LENGTH(COALESCE(location,'')) + LENGTH(COALESCE(notes,''))), 0) as textBytes
           FROM mp_assets WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(asset_name,'')) + LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(description,'')) + LENGTH(COALESCE(technician_ids_json,'')) + LENGTH(COALESCE(hse_checks_json,''))), 0) as textBytes,
            COALESCE(SUM(CASE WHEN voice_note_r2_key IS NOT NULL AND voice_note_r2_key != '' THEN 1 ELSE 0 END), 0) as voiceCnt,
            COALESCE(SUM(COALESCE(voice_note_size_bytes, 0)), 0) as voiceBytes
           FROM mp_tasks WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0, voiceCnt: 0, voiceBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(COALESCE(size_bytes, 0)), 0) as r2Bytes,
            COALESCE(SUM(LENGTH(COALESCE(label,'')) + LENGTH(COALESCE(r2_key,''))), 0) as textBytes
           FROM mp_task_photos WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, r2Bytes: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(number,'')) + LENGTH(COALESCE(asset_name,'')) + LENGTH(COALESCE(operator_name,'')) + LENGTH(COALESCE(technician_name,'')) + LENGTH(COALESCE(notes,''))), 0) as textBytes,
            COALESCE(SUM((CASE WHEN photo_r2_key IS NOT NULL AND photo_r2_key != '' THEN 1 ELSE 0 END) + (CASE WHEN signature_r2_key IS NOT NULL AND signature_r2_key != '' THEN 1 ELSE 0 END)), 0) as mediaCnt,
            COALESCE(SUM(COALESCE(photo_size_bytes, 0) + COALESCE(signature_size_bytes, 0)), 0) as mediaBytes
           FROM mp_vouchers WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0, mediaCnt: 0, mediaBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(ref,'')) + LENGTH(COALESCE(designation,''))), 0) as textBytes
           FROM mp_voucher_lines WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(name,'')) + LENGTH(COALESCE(reference,'')) + LENGTH(COALESCE(asset_name,'')) + LENGTH(COALESCE(supplier,''))), 0) as textBytes
           FROM mp_missing_parts WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(reference,'')) + LENGTH(COALESCE(name,'')) + LENGTH(COALESCE(category,'')) + LENGTH(COALESCE(location,''))), 0) as textBytes
           FROM mp_stock_parts WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(number,'')) + LENGTH(COALESCE(client_or_service,'')) + LENGTH(COALESCE(asset_name,'')) + LENGTH(COALESCE(subject,'')) + LENGTH(COALESCE(notes,''))), 0) as textBytes
           FROM mp_billing_docs WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(LENGTH(COALESCE(description,''))), 0) as textBytes
           FROM mp_billing_lines WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
    ]);

    const taskPhotosCount = Number(photoStat?.cnt || 0);
    const taskPhotosBytes = Number(photoStat?.r2Bytes || 0);
    const voucherMediaCount = Number(voucherStat?.mediaCnt || 0);
    const voucherMediaBytes = Number(voucherStat?.mediaBytes || 0);
    const voiceNotesCount = Number(taskStat?.voiceCnt || 0);
    const voiceNotesBytes = Number(taskStat?.voiceBytes || 0);

    const r2FilesCount = taskPhotosCount + voucherMediaCount + voiceNotesCount;
    const r2Bytes = taskPhotosBytes + voucherMediaBytes + voiceNotesBytes;

    const d1RowsCount =
      Number(workshopStat?.cnt || 0) +
      Number(teamStat?.cnt || 0) +
      Number(assetStat?.cnt || 0) +
      Number(taskStat?.cnt || 0) +
      taskPhotosCount +
      Number(voucherStat?.cnt || 0) +
      Number(vLineStat?.cnt || 0) +
      Number(missingStat?.cnt || 0) +
      Number(stockStat?.cnt || 0) +
      Number(billingStat?.cnt || 0) +
      Number(bLineStat?.cnt || 0);

    const d1TextBytes =
      Number(workshopStat?.textBytes || 0) +
      Number(teamStat?.textBytes || 0) +
      Number(assetStat?.textBytes || 0) +
      Number(taskStat?.textBytes || 0) +
      Number(photoStat?.textBytes || 0) +
      Number(voucherStat?.textBytes || 0) +
      Number(vLineStat?.textBytes || 0) +
      Number(missingStat?.textBytes || 0) +
      Number(stockStat?.textBytes || 0) +
      Number(billingStat?.textBytes || 0) +
      Number(bLineStat?.textBytes || 0);

    const d1EstimatedBytes = d1RowsCount > 0 ? d1TextBytes + d1RowsCount * 160 : 0;

    return {
      r2FilesCount,
      r2Bytes,
      taskPhotosCount,
      taskPhotosBytes,
      voucherMediaCount,
      voucherMediaBytes,
      voiceNotesCount,
      voiceNotesBytes,
      d1RowsCount,
      d1TextBytes,
      d1EstimatedBytes,
      totalBytes: r2Bytes + d1EstimatedBytes,
      entities: {
        assets: Number(assetStat?.cnt || 0),
        tasks: Number(taskStat?.cnt || 0),
        vouchers: Number(voucherStat?.cnt || 0),
        missingParts: Number(missingStat?.cnt || 0),
        stockParts: Number(stockStat?.cnt || 0),
        billingDocs: Number(billingStat?.cnt || 0),
        team: Number(teamStat?.cnt || 0),
      },
    };
  } catch {
    return empty;
  }
}

// ============================================================================
// 4. ATELIER PAR DÉFAUT VIERGE (ZÉRO DONNÉE FACTICE)
// ============================================================================

const DEFAULT_CATEGORIES = [
  'Machines de production',
  'Compresseurs & Pneumatique',
  'Groupes électrogènes',
  'Manutention & Chariots',
  'Pompes & Hydraulique',
  'Climatisation & Froid',
];

const DEFAULT_HSE = [
  'Coupure électrique / consignation effectuée',
  'Zone balisée et sécurisée',
  'Équipements de protection (EPI) portés',
];

async function getOrCreateWorkshop(db: any, userId: string, user: any): Promise<any> {
  let row = await db.prepare('SELECT * FROM mp_workshops WHERE user_id = ?').bind(userId).first();
  if (row) return row;

  const now = Date.now();
  const id = generateId('mpw');
  let chiefName = String(user?.name || user?.username || '').trim();
  if (!chiefName) {
    try {
      const uRow: any = await db
        .prepare('SELECT name, full_name FROM users WHERE id = ? LIMIT 1')
        .bind(userId)
        .first();
      chiefName = String(uRow?.full_name || uRow?.name || '').trim();
    } catch {
      // ignore if column differs
    }
  }

  await db
    .prepare(
      `INSERT INTO mp_workshops (
        id, user_id, workshop_name, chief_name, company_name, phone, address,
        currency, default_vat_rate, categories_json, hse_checklist_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      userId,
      'Mon Atelier Maintenance',
      chiefName,
      '',
      '',
      '',
      'FCFA',
      18,
      JSON.stringify(DEFAULT_CATEGORIES),
      JSON.stringify(DEFAULT_HSE),
      now,
      now
    )
    .run();

  row = await db.prepare('SELECT * FROM mp_workshops WHERE user_id = ?').bind(userId).first();
  return row;
}

// ============================================================================
// 5. ROUTEUR PRINCIPAL /api/maintpro/*
// ============================================================================

export async function handleMaintProRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: MaintProWorkerDeps
): Promise<Response | null> {
  const { db, rawEnv, origin, jwtSecret, getAuthUser, corsHeaders, jsonResponse, errorResponse } = deps;
  const baseUrl = url.origin;

  // --------------------------------------------------------------------------
  // A. LECTURE SÉCURISÉE DES MÉDIAS R2 (HMAC-SHA256 OU JWT + ANTI-TRAVERSAL)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/media' && method === 'GET') {
    const key = String(url.searchParams.get('key') || '').trim();
    const exp = String(url.searchParams.get('exp') || '').trim();
    const sig = String(url.searchParams.get('sig') || '').trim();

    if (!key || key.includes('..') || key.includes('\0') || key.includes('\\') || !key.startsWith('maintpro/')) {
      return errorResponse('Clé média invalide', 403, origin);
    }

    let authorized = false;
    if (exp && sig) {
      authorized = await verifyMediaSig(key, exp, sig, jwtSecret);
    }
    if (!authorized) {
      const authUser = await getAuthUser(request);
      const authUid = String(authUser?.userId || authUser?.id || '').trim();
      if (authUid && isSafeUserR2Key(key, authUid)) {
        authorized = true;
      }
    }
    if (!authorized) {
      return errorResponse('Accès refusé à ce média MaintPro', 403, origin);
    }

    const bucket = getPrimaryBucket(rawEnv);
    if (!bucket) return errorResponse('Stockage R2 indisponible', 503, origin);

    const obj = await bucket.get(key);
    if (!obj) return errorResponse('Fichier introuvable', 404, origin);

    const headers = new Headers(corsHeaders(origin));
    headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
    headers.set('Cache-Control', 'private, max-age=3600');
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // B. AUTHENTIFICATION STRICTE POUR TOUTES LES AUTRES ROUTES /api/maintpro/*
  // --------------------------------------------------------------------------
  const user = await getAuthUser(request);
  const userId = String(user?.userId || user?.id || '').trim();
  if (!user || !userId) {
    return errorResponse('Connexion StudyCloud requise pour accéder à MaintPro.', 401, origin);
  }

  await ensureMaintProTables(db);
  const workshop = await getOrCreateWorkshop(db, userId, user);
  const workshopId = String(workshop.id);

  const enforceQuota = async (incomingBytes: number): Promise<Response | null> => {
    if (!deps.checkStorageQuota) return null;
    const check = await deps.checkStorageQuota(userId, Math.max(0, incomingBytes));
    if (!check.allowed) {
      return jsonResponse(
        {
          success: false,
          code: 'STORAGE_QUOTA_EXCEEDED',
          error:
            check.error ||
            'Votre quota de stockage StudyCloud (D1/R2) est atteint. Augmentez votre espace dans "Mon Stockage" pour continuer.',
          quota: check,
        },
        413,
        origin
      );
    }
    return null;
  };

  const syncBillingStorage = async () => {
    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }
  };

  // --------------------------------------------------------------------------
  // C. BOOTSTRAP COMPLET ISOLÉ PAR COMPTE (GET /api/maintpro/bootstrap)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/bootstrap' && method === 'GET') {
    const [
      teamRes,
      assetsRes,
      tasksRes,
      photosRes,
      vouchersRes,
      voucherLinesRes,
      missingRes,
      stockRes,
      billingDocsRes,
      billingLinesRes,
      storageUsage,
    ] = await Promise.all([
      db.prepare('SELECT * FROM mp_team_members WHERE user_id = ? ORDER BY created_at ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_assets WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_tasks WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_task_photos WHERE user_id = ? ORDER BY created_at ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_vouchers WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_voucher_lines WHERE user_id = ? ORDER BY sort_order ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_missing_parts WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_stock_parts WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_billing_docs WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_billing_lines WHERE user_id = ? ORDER BY sort_order ASC').bind(userId).all(),
      computeMaintProStorageUsage(db, userId, rawEnv),
    ]);

    // Regrouper photos par task_id avec URLs signées
    const photosByTask = new Map<string, any[]>();
    for (const p of photosRes.results || []) {
      const signedUrl = await buildSignedMediaUrl(baseUrl, p.r2_key, jwtSecret);
      const item = {
        id: p.id,
        label: p.label,
        dataUrl: signedUrl || '',
        r2Key: p.r2_key,
        createdAt: new Date(Number(p.created_at) || Date.now()).toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };
      const arr = photosByTask.get(p.task_id) || [];
      arr.push(item);
      photosByTask.set(p.task_id, arr);
    }

    const tasks = await Promise.all(
      (tasksRes.results || []).map(async (t: any) => ({
        id: t.id,
        scheduledDate: t.scheduled_date,
        dueDate: t.due_date,
        completedDate: t.completed_date || undefined,
        assetId: t.asset_id,
        assetName: t.asset_name,
        title: t.title,
        description: t.description || '',
        priority: t.priority,
        status: t.status,
        technicianIds: safeJsonParse<string[]>(t.technician_ids_json, []),
        hseChecks: safeJsonParse<Record<string, boolean>>(t.hse_checks_json, {}),
        timerRunning: Boolean(t.timer_running),
        timerStartedAt: t.timer_started_at ? Number(t.timer_started_at) : undefined,
        elapsedSeconds: Number(t.elapsed_seconds || 0),
        downtimeMinutes: Number(t.downtime_minutes || 0),
        estimatedCostFcfa: Number(t.estimated_cost_fcfa || 0),
        photos: photosByTask.get(t.id) || [],
        voiceNoteDataUrl: await buildSignedMediaUrl(baseUrl, t.voice_note_r2_key, jwtSecret),
        voiceNoteDurationSec: t.voice_note_duration_sec ? Number(t.voice_note_duration_sec) : undefined,
        createdAt: new Date(Number(t.created_at) || Date.now()).toISOString(),
      }))
    );

    const vLinesByVoucher = new Map<string, any[]>();
    for (const l of voucherLinesRes.results || []) {
      const arr = vLinesByVoucher.get(l.voucher_id) || [];
      arr.push({
        id: l.id,
        ref: l.ref || '',
        designation: l.designation,
        quantity: Number(l.quantity || 1),
        unitPriceFcfa: Number(l.unit_price_fcfa || 0),
      });
      vLinesByVoucher.set(l.voucher_id, arr);
    }

    const vouchers = await Promise.all(
      (vouchersRes.results || []).map(async (v: any) => ({
        id: v.id,
        number: v.number,
        mode: v.mode,
        date: v.date,
        assetId: v.asset_id || undefined,
        assetName: v.asset_name,
        taskId: v.task_id || undefined,
        operatorName: v.operator_name || '',
        technicianName: v.technician_name || '',
        caisseRecipient: v.caisse_recipient || 'Caisse / Magasin Pièces',
        step: v.step,
        photoDataUrl: await buildSignedMediaUrl(baseUrl, v.photo_r2_key, jwtSecret),
        photoEnhanced: Boolean(v.photo_enhanced),
        signatureDataUrl: await buildSignedMediaUrl(baseUrl, v.signature_r2_key, jwtSecret),
        signedAt: v.signed_at || undefined,
        depositedAt: v.deposited_at || undefined,
        retrievedAt: v.retrieved_at || undefined,
        notes: v.notes || '',
        lines: vLinesByVoucher.get(v.id) || [],
      }))
    );

    const bLinesByDoc = new Map<string, any[]>();
    for (const l of billingLinesRes.results || []) {
      const arr = bLinesByDoc.get(l.billing_doc_id) || [];
      arr.push({
        id: l.id,
        description: l.description,
        kind: l.kind,
        quantity: Number(l.quantity || 1),
        unitPriceFcfa: Number(l.unit_price_fcfa || 0),
      });
      bLinesByDoc.set(l.billing_doc_id, arr);
    }

    const billingDocs = (billingDocsRes.results || []).map((d: any) => ({
      id: d.id,
      number: d.number,
      type: d.type,
      status: d.status,
      date: d.date,
      validUntil: d.valid_until || undefined,
      clientOrService: d.client_or_service,
      contactPhone: d.contact_phone || '',
      assetName: d.asset_name || '',
      subject: d.subject,
      applyVat: Boolean(d.apply_vat),
      vatRate: Number(d.vat_rate ?? 18),
      notes: d.notes || '',
      lines: bLinesByDoc.get(d.id) || [],
    }));

    return jsonResponse(
      {
        success: true,
        state: {
          settings: {
            workshopName: workshop.workshop_name || 'Atelier Maintenance',
            chiefName: workshop.chief_name || '',
            companyName: workshop.company_name || '',
            phone: workshop.phone || '',
            address: workshop.address || '',
            currency: workshop.currency || 'FCFA',
            defaultVatRate: Number(workshop.default_vat_rate ?? 18),
            categories: safeJsonParse<string[]>(workshop.categories_json, DEFAULT_CATEGORIES),
            hseChecklist: safeJsonParse<string[]>(workshop.hse_checklist_json, DEFAULT_HSE),
          },
          team: (teamRes.results || []).map((m: any) => ({
            id: m.id,
            name: m.name,
            specialty: m.specialty || '',
            phone: m.phone || '',
            role: m.role,
            presence: m.presence,
          })),
          assets: (assetsRes.results || []).map((a: any) => ({
            id: a.id,
            code: a.code,
            name: a.name,
            category: a.category,
            brandModel: a.brand_model || '',
            serialNumber: a.serial_number || '',
            location: a.location || '',
            status: a.status,
            preventiveEveryDays: Number(a.preventive_every_days || 30),
            lastMaintenanceDate: a.last_maintenance_date || '',
            notes: a.notes || '',
          })),
          tasks,
          vouchers,
          missingParts: (missingRes.results || []).map((p: any) => ({
            id: p.id,
            name: p.name,
            reference: p.reference || '',
            quantity: Number(p.quantity || 1),
            unitCostFcfa: Number(p.unit_cost_fcfa || 0),
            assetId: p.asset_id || undefined,
            assetName: p.asset_name || '',
            taskId: p.task_id || undefined,
            urgency: p.urgency,
            status: p.status,
            requestedDate: p.requested_date,
            receivedDate: p.received_date || undefined,
            supplier: p.supplier || '',
          })),
          stockParts: (stockRes.results || []).map((s: any) => ({
            id: s.id,
            reference: s.reference,
            name: s.name,
            category: s.category || 'Mécanique',
            quantity: Number(s.quantity || 0),
            minQuantity: Number(s.min_quantity || 1),
            unitCostFcfa: Number(s.unit_cost_fcfa || 0),
            location: s.location || '',
          })),
          billingDocs,
        },
        storageUsage,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // D. PARAMÈTRES ATELIER (PUT /api/maintpro/settings)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/settings' && method === 'PUT') {
    const body = (await request.json().catch(() => ({}))) as any;
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const now = Date.now();
    await db
      .prepare(
        `UPDATE mp_workshops SET
          workshop_name = ?, chief_name = ?, company_name = ?, phone = ?, address = ?,
          currency = ?, default_vat_rate = ?, categories_json = ?, hse_checklist_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        String(body.workshopName ?? workshop.workshop_name).trim() || 'Atelier Maintenance',
        String(body.chiefName ?? workshop.chief_name).trim(),
        String(body.companyName ?? workshop.company_name).trim(),
        String(body.phone ?? workshop.phone).trim(),
        String(body.address ?? workshop.address).trim(),
        String(body.currency ?? workshop.currency).trim() || 'FCFA',
        Number(body.defaultVatRate ?? workshop.default_vat_rate ?? 18),
        JSON.stringify(Array.isArray(body.categories) ? body.categories : safeJsonParse(workshop.categories_json, DEFAULT_CATEGORIES)),
        JSON.stringify(Array.isArray(body.hseChecklist) ? body.hseChecklist : safeJsonParse(workshop.hse_checklist_json, DEFAULT_HSE)),
        now,
        workshopId,
        userId
      )
      .run();

    await syncBillingStorage();
    return jsonResponse({ success: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // E. ÉQUIPEMENTS / MACHINES (/api/maintpro/assets)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/assets' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    if (!String(body.name || '').trim() || !String(body.code || '').trim()) {
      return errorResponse('Code et nom de la machine requis.', 400, origin);
    }
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('ast');
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_assets (
          id, user_id, workshop_id, code, name, category, brand_model, serial_number,
          location, status, preventive_every_days, last_maintenance_date, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        String(body.code).trim().toUpperCase(),
        String(body.name).trim(),
        String(body.category || 'Équipements').trim(),
        String(body.brandModel || '').trim(),
        String(body.serialNumber || '').trim(),
        String(body.location || '').trim(),
        String(body.status || 'EN_MARCHE'),
        Math.max(1, Number(body.preventiveEveryDays || 30)),
        String(body.lastMaintenanceDate || new Date().toISOString().slice(0, 10)),
        String(body.notes || '').trim(),
        now,
        now
      )
      .run();

    await syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const assetMatch = /^\/api\/maintpro\/assets\/([^/]+)$/.exec(path);
  if (assetMatch) {
    const assetId = decodeURIComponent(assetMatch[1]);
    if (method === 'PUT') {
      const existing = await db
        .prepare('SELECT * FROM mp_assets WHERE id = ? AND user_id = ?')
        .bind(assetId, userId)
        .first();
      if (!existing) return errorResponse('Équipement introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      await db
        .prepare(
          `UPDATE mp_assets SET
            code = ?, name = ?, category = ?, brand_model = ?, serial_number = ?,
            location = ?, status = ?, preventive_every_days = ?, last_maintenance_date = ?, notes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          String(body.code ?? existing.code).trim().toUpperCase(),
          String(body.name ?? existing.name).trim(),
          String(body.category ?? existing.category).trim(),
          String(body.brandModel ?? existing.brand_model).trim(),
          String(body.serialNumber ?? existing.serial_number).trim(),
          String(body.location ?? existing.location).trim(),
          String(body.status ?? existing.status),
          Math.max(1, Number(body.preventiveEveryDays ?? existing.preventive_every_days ?? 30)),
          String(body.lastMaintenanceDate ?? existing.last_maintenance_date ?? ''),
          String(body.notes ?? existing.notes ?? '').trim(),
          Date.now(),
          assetId,
          userId
        )
        .run();

      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_assets WHERE id = ? AND user_id = ?').bind(assetId, userId).run();
      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // F. PROGRAMME & PANNES (/api/maintpro/tasks)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/tasks' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    if (!String(body.title || '').trim() || !String(body.assetName || '').trim()) {
      return errorResponse('Machine et description de la panne requises.', 400, origin);
    }
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('tsk');
    const now = Date.now();
    const assetId = String(body.assetId || 'custom');
    const priority = String(body.priority || 'NORMALE');

    await db
      .prepare(
        `INSERT INTO mp_tasks (
          id, user_id, workshop_id, asset_id, asset_name, scheduled_date, due_date, completed_date,
          title, description, priority, status, technician_ids_json, hse_checks_json,
          timer_running, timer_started_at, elapsed_seconds, downtime_minutes, estimated_cost_fcfa,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        assetId,
        String(body.assetName).trim(),
        String(body.scheduledDate || new Date().toISOString().slice(0, 10)),
        String(body.dueDate || body.scheduledDate || new Date().toISOString().slice(0, 10)),
        body.completedDate || null,
        String(body.title).trim(),
        String(body.description || '').trim(),
        priority,
        String(body.status || 'A_FAIRE'),
        JSON.stringify(Array.isArray(body.technicianIds) ? body.technicianIds : []),
        JSON.stringify(body.hseChecks && typeof body.hseChecks === 'object' ? body.hseChecks : {}),
        body.timerRunning ? 1 : 0,
        body.timerStartedAt || null,
        Number(body.elapsedSeconds || 0),
        Number(body.downtimeMinutes || 0),
        Number(body.estimatedCostFcfa || 0),
        now,
        now
      )
      .run();

    if (priority === 'URGENTE' && assetId !== 'custom') {
      await db
        .prepare("UPDATE mp_assets SET status = 'A_LARRET', updated_at = ? WHERE id = ? AND user_id = ?")
        .bind(now, assetId, userId)
        .run();
    }

    await syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/maintpro/tasks/clear-day' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const dateIso = String(body.dateIso || '').trim();
    const mode = String(body.mode || 'RESOLVED_ONLY');
    if (!dateIso) return errorResponse('Date requise.', 400, origin);

    // Récupérer les tâches à supprimer pour nettoyer aussi leurs photos + notes vocales dans R2
    let toDelete: any[] = [];
    if (mode === 'RESOLVED_ONLY') {
      const res = await db
        .prepare(
          `SELECT id, voice_note_r2_key FROM mp_tasks
           WHERE user_id = ? AND status = 'RESOLUE'
             AND (scheduled_date = ? OR completed_date = ?)`
        )
        .bind(userId, dateIso, dateIso)
        .all();
      toDelete = res.results || [];
    } else {
      const res = await db
        .prepare(
          `SELECT id, voice_note_r2_key FROM mp_tasks
           WHERE user_id = ? AND (scheduled_date = ? OR completed_date = ?)`
        )
        .bind(userId, dateIso, dateIso)
        .all();
      toDelete = res.results || [];
    }

    for (const t of toDelete) {
      const photos = await db
        .prepare('SELECT r2_key FROM mp_task_photos WHERE task_id = ? AND user_id = ?')
        .bind(t.id, userId)
        .all();
      for (const p of photos.results || []) {
        await deleteR2KeySafe(rawEnv, p.r2_key, userId);
      }
      await deleteR2KeySafe(rawEnv, t.voice_note_r2_key, userId);
      await db.prepare('DELETE FROM mp_tasks WHERE id = ? AND user_id = ?').bind(t.id, userId).run();
    }

    await syncBillingStorage();
    return jsonResponse({ success: true, deletedCount: toDelete.length }, 200, origin);
  }

  // Upload Photo sur une tâche -> R2
  const taskPhotoMatch = /^\/api\/maintpro\/tasks\/([^/]+)\/photos$/.exec(path);
  if (taskPhotoMatch && method === 'POST') {
    const taskId = decodeURIComponent(taskPhotoMatch[1]);
    const task = await db.prepare('SELECT id FROM mp_tasks WHERE id = ? AND user_id = ?').bind(taskId, userId).first();
    if (!task) return errorResponse('Tâche introuvable.', 404, origin);

    const body = (await request.json().catch(() => ({}))) as any;
    const decoded = decodeBase64DataUrl(String(body.dataUrl || ''));
    if (!decoded) return errorResponse('Image invalide.', 400, origin);
    const valid = validateImageBytes(decoded.bytes);
    if (!valid.ok) return errorResponse('Format image non autorisé ou taille > 1.5 Mo.', 400, origin);

    const quotaErr = await enforceQuota(decoded.bytes.byteLength + 256);
    if (quotaErr) return quotaErr;

    const bucket = getPrimaryBucket(rawEnv);
    if (!bucket) return errorResponse('Stockage R2 indisponible.', 503, origin);

    const photoId = generateId('mph');
    const r2Key = `maintpro/${userId}/tasks/${taskId}/${photoId}.${valid.ext}`;
    await bucket.put(r2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });

    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_task_photos (id, user_id, task_id, label, r2_key, mime_type, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(photoId, userId, taskId, String(body.label || 'Constat'), r2Key, valid.mime, decoded.bytes.byteLength, now)
      .run();

    await syncBillingStorage();
    const signedUrl = await buildSignedMediaUrl(baseUrl, r2Key, jwtSecret);
    return jsonResponse(
      {
        success: true,
        photo: {
          id: photoId,
          label: String(body.label || 'Constat'),
          dataUrl: signedUrl || '',
          createdAt: new Date(now).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
        },
      },
      201,
      origin
    );
  }

  const taskPhotoDeleteMatch = /^\/api\/maintpro\/tasks\/([^/]+)\/photos\/([^/]+)$/.exec(path);
  if (taskPhotoDeleteMatch && method === 'DELETE') {
    const taskId = decodeURIComponent(taskPhotoDeleteMatch[1]);
    const photoId = decodeURIComponent(taskPhotoDeleteMatch[2]);
    const photo = await db
      .prepare('SELECT r2_key FROM mp_task_photos WHERE id = ? AND task_id = ? AND user_id = ?')
      .bind(photoId, taskId, userId)
      .first();
    if (photo) {
      await deleteR2KeySafe(rawEnv, photo.r2_key, userId);
      await db.prepare('DELETE FROM mp_task_photos WHERE id = ? AND user_id = ?').bind(photoId, userId).run();
      await syncBillingStorage();
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  // Upload / Suppression Note Vocale sur une tâche -> R2
  const taskVoiceMatch = /^\/api\/maintpro\/tasks\/([^/]+)\/voice$/.exec(path);
  if (taskVoiceMatch) {
    const taskId = decodeURIComponent(taskVoiceMatch[1]);
    const task = await db
      .prepare('SELECT id, voice_note_r2_key FROM mp_tasks WHERE id = ? AND user_id = ?')
      .bind(taskId, userId)
      .first();
    if (!task) return errorResponse('Tâche introuvable.', 404, origin);

    if (method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as any;
      const decoded = decodeBase64DataUrl(String(body.dataUrl || ''));
      if (!decoded) return errorResponse('Fichier audio invalide.', 400, origin);
      const valid = validateAudioMimeAndSize(decoded.mime, decoded.bytes);
      if (!valid.ok) return errorResponse('Format audio non supporté ou taille > 3 Mo.', 400, origin);

      const quotaErr = await enforceQuota(decoded.bytes.byteLength + 128);
      if (quotaErr) return quotaErr;

      const bucket = getPrimaryBucket(rawEnv);
      if (!bucket) return errorResponse('Stockage R2 indisponible.', 503, origin);

      if (task.voice_note_r2_key) {
        await deleteR2KeySafe(rawEnv, task.voice_note_r2_key, userId);
      }

      const r2Key = `maintpro/${userId}/voice/${taskId}_${Date.now()}.${valid.ext}`;
      await bucket.put(r2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });

      await db
        .prepare(
          `UPDATE mp_tasks SET voice_note_r2_key = ?, voice_note_size_bytes = ?, voice_note_duration_sec = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(r2Key, decoded.bytes.byteLength, Number(body.durationSec || 1), Date.now(), taskId, userId)
        .run();

      await syncBillingStorage();
      const signedUrl = await buildSignedMediaUrl(baseUrl, r2Key, jwtSecret);
      return jsonResponse({ success: true, voiceNoteDataUrl: signedUrl }, 200, origin);
    }

    if (method === 'DELETE') {
      await deleteR2KeySafe(rawEnv, task.voice_note_r2_key, userId);
      await db
        .prepare(
          `UPDATE mp_tasks SET voice_note_r2_key = NULL, voice_note_size_bytes = 0, voice_note_duration_sec = NULL, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(Date.now(), taskId, userId)
        .run();
      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  const taskMatch = /^\/api\/maintpro\/tasks\/([^/]+)$/.exec(path);
  if (taskMatch) {
    const taskId = decodeURIComponent(taskMatch[1]);
    if (method === 'PUT') {
      const existing = await db
        .prepare('SELECT * FROM mp_tasks WHERE id = ? AND user_id = ?')
        .bind(taskId, userId)
        .first();
      if (!existing) return errorResponse('Tâche introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextStatus = String(body.status ?? existing.status);
      const nextAssetId = String(body.assetId ?? existing.asset_id);
      const now = Date.now();

      await db
        .prepare(
          `UPDATE mp_tasks SET
            asset_id = ?, asset_name = ?, scheduled_date = ?, due_date = ?, completed_date = ?,
            title = ?, description = ?, priority = ?, status = ?, technician_ids_json = ?,
            hse_checks_json = ?, timer_running = ?, timer_started_at = ?, elapsed_seconds = ?,
            downtime_minutes = ?, estimated_cost_fcfa = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          nextAssetId,
          String(body.assetName ?? existing.asset_name).trim(),
          String(body.scheduledDate ?? existing.scheduled_date),
          String(body.dueDate ?? existing.due_date),
          body.completedDate !== undefined ? body.completedDate : existing.completed_date,
          String(body.title ?? existing.title).trim(),
          String(body.description ?? existing.description ?? '').trim(),
          String(body.priority ?? existing.priority),
          nextStatus,
          body.technicianIds !== undefined ? JSON.stringify(body.technicianIds) : existing.technician_ids_json,
          body.hseChecks !== undefined ? JSON.stringify(body.hseChecks) : existing.hse_checks_json,
          body.timerRunning !== undefined ? (body.timerRunning ? 1 : 0) : existing.timer_running,
          body.timerStartedAt !== undefined ? body.timerStartedAt : existing.timer_started_at,
          body.elapsedSeconds !== undefined ? Number(body.elapsedSeconds) : existing.elapsed_seconds,
          body.downtimeMinutes !== undefined ? Number(body.downtimeMinutes) : existing.downtime_minutes,
          body.estimatedCostFcfa !== undefined ? Number(body.estimatedCostFcfa) : existing.estimated_cost_fcfa,
          now,
          taskId,
          userId
        )
        .run();

      // Si résolue et plus aucune panne ouverte sur cette machine, remettre la machine EN_MARCHE
      if (nextStatus === 'RESOLUE' && nextAssetId !== 'custom') {
        const openCount = await db
          .prepare("SELECT COUNT(*) as cnt FROM mp_tasks WHERE user_id = ? AND asset_id = ? AND status != 'RESOLUE'")
          .bind(userId, nextAssetId)
          .first();
        if (Number(openCount?.cnt || 0) === 0) {
          await db
            .prepare(
              "UPDATE mp_assets SET status = 'EN_MARCHE', last_maintenance_date = ?, updated_at = ? WHERE id = ? AND user_id = ?"
            )
            .bind(new Date().toISOString().slice(0, 10), now, nextAssetId, userId)
            .run();
        }
      }

      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      const existing = await db
        .prepare('SELECT voice_note_r2_key FROM mp_tasks WHERE id = ? AND user_id = ?')
        .bind(taskId, userId)
        .first();
      if (existing) {
        const photos = await db
          .prepare('SELECT r2_key FROM mp_task_photos WHERE task_id = ? AND user_id = ?')
          .bind(taskId, userId)
          .all();
        for (const p of photos.results || []) {
          await deleteR2KeySafe(rawEnv, p.r2_key, userId);
        }
        await deleteR2KeySafe(rawEnv, existing.voice_note_r2_key, userId);
        await db.prepare('DELETE FROM mp_tasks WHERE id = ? AND user_id = ?').bind(taskId, userId).run();
        await syncBillingStorage();
      }
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // G. BONS PAPIER, SIGNATURE TACTILE & CAISSE (/api/maintpro/vouchers)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/vouchers' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const id = generateId('vch');
    const now = Date.now();
    const bucket = getPrimaryBucket(rawEnv);

    let photoR2Key: string | null = null;
    let photoSize = 0;

    if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
      const decoded = decodeBase64DataUrl(body.photoDataUrl);
      if (!decoded) return errorResponse('Photo du bon invalide.', 400, origin);
      const valid = validateImageBytes(decoded.bytes);
      if (!valid.ok) return errorResponse('Format photo non autorisé ou taille > 1.5 Mo.', 400, origin);
      const quotaErr = await enforceQuota(decoded.bytes.byteLength + estimateJsonBytes(body));
      if (quotaErr) return quotaErr;
      if (bucket) {
        photoR2Key = `maintpro/${userId}/vouchers/${id}_paper.${valid.ext}`;
        await bucket.put(photoR2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });
        photoSize = decoded.bytes.byteLength;
      }
    } else {
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;
    }

    await db
      .prepare(
        `INSERT INTO mp_vouchers (
          id, user_id, workshop_id, number, mode, date, asset_id, asset_name, task_id,
          operator_name, technician_name, caisse_recipient, step, photo_r2_key, photo_size_bytes,
          photo_enhanced, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        String(body.number || `BON-${new Date().getFullYear()}-${Date.now().toString().slice(-3)}`),
        String(body.mode || 'PHOTO_PAPIER'),
        String(body.date || new Date().toISOString().slice(0, 10)),
        body.assetId || null,
        String(body.assetName || '').trim(),
        body.taskId || null,
        String(body.operatorName || '').trim(),
        String(body.technicianName || '').trim(),
        String(body.caisseRecipient || 'Caisse / Magasin Pièces').trim(),
        String(body.step || 'RECU'),
        photoR2Key,
        photoSize,
        body.photoEnhanced ? 1 : 0,
        String(body.notes || '').trim(),
        now,
        now
      )
      .run();

    const lines = Array.isArray(body.lines) ? body.lines : [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (!String(ln.designation || '').trim()) continue;
      await db
        .prepare(
          `INSERT INTO mp_voucher_lines (id, user_id, voucher_id, ref, designation, quantity, unit_price_fcfa, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          generateId('vl'),
          userId,
          id,
          String(ln.ref || '').trim(),
          String(ln.designation).trim(),
          Number(ln.quantity || 1),
          Number(ln.unitPriceFcfa || 0),
          i
        )
        .run();
    }

    await syncBillingStorage();
    const photoSignedUrl = await buildSignedMediaUrl(baseUrl, photoR2Key, jwtSecret);
    return jsonResponse({ success: true, id, photoDataUrl: photoSignedUrl }, 201, origin);
  }

  const voucherMatch = /^\/api\/maintpro\/vouchers\/([^/]+)$/.exec(path);
  if (voucherMatch) {
    const voucherId = decodeURIComponent(voucherMatch[1]);
    if (method === 'PUT') {
      const existing = await db
        .prepare('SELECT * FROM mp_vouchers WHERE id = ? AND user_id = ?')
        .bind(voucherId, userId)
        .first();
      if (!existing) return errorResponse('Bon introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const bucket = getPrimaryBucket(rawEnv);
      let sigR2Key = existing.signature_r2_key;
      let sigSize = Number(existing.signature_size_bytes || 0);

      if (typeof body.signatureDataUrl === 'string' && body.signatureDataUrl.startsWith('data:image/')) {
        const decoded = decodeBase64DataUrl(body.signatureDataUrl);
        if (!decoded) return errorResponse('Signature invalide.', 400, origin);
        const valid = validateImageBytes(decoded.bytes);
        if (!valid.ok) return errorResponse('Format signature invalide.', 400, origin);
        const quotaErr = await enforceQuota(decoded.bytes.byteLength + 256);
        if (quotaErr) return quotaErr;
        if (bucket) {
          if (sigR2Key) await deleteR2KeySafe(rawEnv, sigR2Key, userId);
          sigR2Key = `maintpro/${userId}/vouchers/${voucherId}_sig_${Date.now()}.${valid.ext}`;
          await bucket.put(sigR2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });
          sigSize = decoded.bytes.byteLength;
        }
      }

      await db
        .prepare(
          `UPDATE mp_vouchers SET
            step = ?, signature_r2_key = ?, signature_size_bytes = ?,
            signed_at = ?, deposited_at = ?, retrieved_at = ?, notes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          String(body.step ?? existing.step),
          sigR2Key,
          sigSize,
          body.signedAt !== undefined ? body.signedAt : existing.signed_at,
          body.depositedAt !== undefined ? body.depositedAt : existing.deposited_at,
          body.retrievedAt !== undefined ? body.retrievedAt : existing.retrieved_at,
          body.notes !== undefined ? String(body.notes).trim() : existing.notes,
          Date.now(),
          voucherId,
          userId
        )
        .run();

      await syncBillingStorage();
      const signatureSignedUrl = await buildSignedMediaUrl(baseUrl, sigR2Key, jwtSecret);
      return jsonResponse({ success: true, signatureDataUrl: signatureSignedUrl }, 200, origin);
    }

    if (method === 'DELETE') {
      const existing = await db
        .prepare('SELECT photo_r2_key, signature_r2_key FROM mp_vouchers WHERE id = ? AND user_id = ?')
        .bind(voucherId, userId)
        .first();
      if (existing) {
        await deleteR2KeySafe(rawEnv, existing.photo_r2_key, userId);
        await deleteR2KeySafe(rawEnv, existing.signature_r2_key, userId);
        await db.prepare('DELETE FROM mp_vouchers WHERE id = ? AND user_id = ?').bind(voucherId, userId).run();
        await syncBillingStorage();
      }
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // H. PIÈCES MANQUANTES (/api/maintpro/missing-parts)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/missing-parts' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    if (!String(body.name || '').trim()) return errorResponse('Nom de pièce requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('mp');
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_missing_parts (
          id, user_id, workshop_id, asset_id, asset_name, task_id, name, reference,
          quantity, unit_cost_fcfa, urgency, status, requested_date, supplier, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        body.assetId || null,
        String(body.assetName || '').trim(),
        body.taskId || null,
        String(body.name).trim(),
        String(body.reference || '').trim(),
        Math.max(1, Number(body.quantity || 1)),
        Number(body.unitCostFcfa || 0),
        String(body.urgency || 'HAUTE'),
        String(body.status || 'A_ACHETER'),
        String(body.requestedDate || new Date().toISOString().slice(0, 10)),
        String(body.supplier || '').trim(),
        now,
        now
      )
      .run();

    await syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const missingMatch = /^\/api\/maintpro\/missing-parts\/([^/]+)$/.exec(path);
  if (missingMatch) {
    const partId = decodeURIComponent(missingMatch[1]);
    if (method === 'PUT') {
      const existing = await db
        .prepare('SELECT * FROM mp_missing_parts WHERE id = ? AND user_id = ?')
        .bind(partId, userId)
        .first();
      if (!existing) return errorResponse('Pièce introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const nextStatus = String(body.status ?? existing.status);
      await db
        .prepare(
          `UPDATE mp_missing_parts SET status = ?, received_date = ?, updated_at = ? WHERE id = ? AND user_id = ?`
        )
        .bind(
          nextStatus,
          body.receivedDate !== undefined ? body.receivedDate : existing.received_date,
          Date.now(),
          partId,
          userId
        )
        .run();

      if (existing.task_id && (nextStatus === 'RECUE' || nextStatus === 'MONTEE')) {
        await db
          .prepare(
            "UPDATE mp_tasks SET status = 'EN_COURS', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'BLOQUEE_PIECE'"
          )
          .bind(Date.now(), existing.task_id, userId)
          .run();
      }

      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_missing_parts WHERE id = ? AND user_id = ?').bind(partId, userId).run();
      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // I. STOCK ATELIER (/api/maintpro/stock-parts)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/stock-parts' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    if (!String(body.name || '').trim()) return errorResponse('Désignation requise.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('stk');
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_stock_parts (
          id, user_id, workshop_id, reference, name, category, quantity, min_quantity,
          unit_cost_fcfa, location, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        String(body.reference || `STK-${Date.now().toString().slice(-4)}`).trim(),
        String(body.name).trim(),
        String(body.category || 'Mécanique').trim(),
        Math.max(0, Number(body.quantity || 0)),
        Math.max(0, Number(body.minQuantity || 1)),
        Number(body.unitCostFcfa || 0),
        String(body.location || '').trim(),
        now,
        now
      )
      .run();

    await syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const stockMatch = /^\/api\/maintpro\/stock-parts\/([^/]+)$/.exec(path);
  if (stockMatch) {
    const stockId = decodeURIComponent(stockMatch[1]);
    if (method === 'PUT') {
      const existing = await db
        .prepare('SELECT * FROM mp_stock_parts WHERE id = ? AND user_id = ?')
        .bind(stockId, userId)
        .first();
      if (!existing) return errorResponse('Article introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const nextQty =
        typeof body.delta === 'number'
          ? Math.max(0, Number(existing.quantity || 0) + body.delta)
          : Math.max(0, Number(body.quantity ?? existing.quantity ?? 0));

      await db
        .prepare('UPDATE mp_stock_parts SET quantity = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(nextQty, Date.now(), stockId, userId)
        .run();

      await syncBillingStorage();
      return jsonResponse({ success: true, quantity: nextQty }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_stock_parts WHERE id = ? AND user_id = ?').bind(stockId, userId).run();
      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // J. DEVIS & FACTURES (/api/maintpro/billing)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/billing' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    if (!String(body.clientOrService || '').trim() || !String(body.subject || '').trim()) {
      return errorResponse('Destinataire et objet requis.', 400, origin);
    }
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('bil');
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_billing_docs (
          id, user_id, workshop_id, number, type, status, date, valid_until,
          client_or_service, contact_phone, asset_name, subject, apply_vat, vat_rate, notes,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        String(body.number || `DOC-${Date.now().toString().slice(-4)}`),
        String(body.type || 'DEVIS'),
        String(body.status || 'BROUILLON'),
        String(body.date || new Date().toISOString().slice(0, 10)),
        body.validUntil || null,
        String(body.clientOrService).trim(),
        String(body.contactPhone || '').trim(),
        String(body.assetName || '').trim(),
        String(body.subject).trim(),
        body.applyVat ? 1 : 0,
        Number(body.vatRate ?? 18),
        String(body.notes || '').trim(),
        now,
        now
      )
      .run();

    const lines = Array.isArray(body.lines) ? body.lines : [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (!String(ln.description || '').trim()) continue;
      await db
        .prepare(
          `INSERT INTO mp_billing_lines (id, user_id, billing_doc_id, description, kind, quantity, unit_price_fcfa, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          generateId('bl'),
          userId,
          id,
          String(ln.description).trim(),
          String(ln.kind || 'PIECE'),
          Number(ln.quantity || 1),
          Number(ln.unitPriceFcfa || 0),
          i
        )
        .run();
    }

    await syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const billingMatch = /^\/api\/maintpro\/billing\/([^/]+)$/.exec(path);
  if (billingMatch) {
    const docId = decodeURIComponent(billingMatch[1]);
    if (method === 'PUT') {
      const existing = await db
        .prepare('SELECT * FROM mp_billing_docs WHERE id = ? AND user_id = ?')
        .bind(docId, userId)
        .first();
      if (!existing) return errorResponse('Document introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      await db
        .prepare(
          `UPDATE mp_billing_docs SET
            type = ?, status = ?, date = ?, valid_until = ?, client_or_service = ?,
            contact_phone = ?, asset_name = ?, subject = ?, apply_vat = ?, vat_rate = ?, notes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          String(body.type ?? existing.type),
          String(body.status ?? existing.status),
          String(body.date ?? existing.date),
          body.validUntil !== undefined ? body.validUntil : existing.valid_until,
          String(body.clientOrService ?? existing.client_or_service).trim(),
          String(body.contactPhone ?? existing.contact_phone ?? '').trim(),
          String(body.assetName ?? existing.asset_name ?? '').trim(),
          String(body.subject ?? existing.subject).trim(),
          body.applyVat !== undefined ? (body.applyVat ? 1 : 0) : existing.apply_vat,
          Number(body.vatRate ?? existing.vat_rate ?? 18),
          String(body.notes ?? existing.notes ?? '').trim(),
          Date.now(),
          docId,
          userId
        )
        .run();

      if (Array.isArray(body.lines)) {
        await db.prepare('DELETE FROM mp_billing_lines WHERE billing_doc_id = ? AND user_id = ?').bind(docId, userId).run();
        for (let i = 0; i < body.lines.length; i++) {
          const ln = body.lines[i];
          if (!String(ln.description || '').trim()) continue;
          await db
            .prepare(
              `INSERT INTO mp_billing_lines (id, user_id, billing_doc_id, description, kind, quantity, unit_price_fcfa, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              generateId('bl'),
              userId,
              docId,
              String(ln.description).trim(),
              String(ln.kind || 'PIECE'),
              Number(ln.quantity || 1),
              Number(ln.unitPriceFcfa || 0),
              i
            )
            .run();
        }
      }

      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_billing_docs WHERE id = ? AND user_id = ?').bind(docId, userId).run();
      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // K. ÉQUIPE MAINTENANCE (/api/maintpro/team)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/team' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    if (!String(body.name || '').trim()) return errorResponse('Nom du technicien requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('tech');
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_team_members (id, user_id, workshop_id, name, specialty, phone, role, presence, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        String(body.name).trim(),
        String(body.specialty || 'Maintenance générale').trim(),
        String(body.phone || '').trim(),
        String(body.role || 'TECHNICIEN'),
        String(body.presence || 'PRESENT'),
        now,
        now
      )
      .run();

    await syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const teamMatch = /^\/api\/maintpro\/team\/([^/]+)$/.exec(path);
  if (teamMatch) {
    const memberId = decodeURIComponent(teamMatch[1]);
    if (method === 'PUT') {
      const existing = await db
        .prepare('SELECT * FROM mp_team_members WHERE id = ? AND user_id = ?')
        .bind(memberId, userId)
        .first();
      if (!existing) return errorResponse('Membre introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      await db
        .prepare(
          `UPDATE mp_team_members SET name = ?, specialty = ?, phone = ?, role = ?, presence = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          String(body.name ?? existing.name).trim(),
          String(body.specialty ?? existing.specialty).trim(),
          String(body.phone ?? existing.phone).trim(),
          String(body.role ?? existing.role),
          String(body.presence ?? existing.presence),
          Date.now(),
          memberId,
          userId
        )
        .run();

      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_team_members WHERE id = ? AND user_id = ?').bind(memberId, userId).run();
      await syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  return null;
}
