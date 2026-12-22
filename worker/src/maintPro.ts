/**
 * StudyCloud — Module StudyCloud Maintenance (MaintPro)
 * Backend Cloudflare Worker durci et étendu (Cahier des charges v1.0) :
 *  - 11 tables historiques D1 préservées + 9 tables CMMS additives (zéro perte de données)
 *  - Médias binaires R2 privés signés HMAC-SHA256 (?st=...) fail-closed + en-têtes durcis
 *  - Validation binaire stricte (images PNG/JPEG/WebP, audio WebM/Ogg/MP4/MP3/WAV, GED)
 *  - Isolation multi-tenant stricte, rate limiting D1, quota sur toutes les mutations
 *  - Stocks transactionnels atomiques + journal d'audit append-only + verrouillage factures
 *  - Intégration native avec le quota et la facturation StudyCloud (D1 + R2)
 */

import { applyHardenedMediaHeaders } from './cloudMediaSecurity';
import { checkUserAppAccess } from './paystackBilling';
import {
  ASSET_CRITICALITIES,
  ASSET_STATUSES,
  BILLING_LINE_KINDS,
  BILLING_STATUSES,
  BILLING_TYPES,
  MAINTENANCE_TYPES,
  MAX_AUDIO_BYTES,
  MAX_IMAGE_BYTES,
  MISSING_PART_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TEAM_PRESENCES,
  TEAM_ROLES,
  VOUCHER_MODES,
  VOUCHER_STEPS,
  buildMaintProSignedMediaUrl,
  checkBillingDocMutationAllowed,
  clampNum,
  cleanStr,
  computeMaintProKpis,
  decodeBase64DataUrlSafe,
  isSafeUserR2Key,
  readJsonBodyLimited,
  resolveMaintProMediaKeyFromToken,
  safeDecodeSegment,
  sanitizeHseChecks,
  sanitizeIsoDate,
  validateAudioBytesStrict,
  validateEnum,
  validateImageBytesStrict,
} from './maintProSecurity';
import {
  checkMaintProRateLimit,
  computeMaintProAlerts,
  ensureMaintProCmmsSchema,
  handleMaintProCmmsRoutes,
  handlePublicQrRoutes,
  logMaintProAudit,
  syncAndLoadMaintProNotifications,
} from './maintProCmms';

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
  documentsCount: number;
  documentsBytes: number;
  d1RowsCount: number;
  d1TextBytes: number;
  d1EstimatedBytes: number;
  totalBytes: number;
  entities: {
    workshops: number;
    teamMembers: number;
    team: number;
    assets: number;
    tasks: number;
    taskPhotos: number;
    vouchers: number;
    voucherLines: number;
    missingParts: number;
    stockParts: number;
    billingDocs: number;
    billingLines: number;
    sites: number;
    requests: number;
    pmPlans: number;
    inspections: number;
    suppliers: number;
    documents: number;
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
  isTrustedOrigin?: (origin?: string | null) => boolean;
  waitUntil?: (promise: Promise<any>) => void;
}

const initializedMaintProDbs = new WeakSet<object>();

// ============================================================================
// 1. AUTO-INITIALISATION DES 11 TABLES HISTORIQUES + EXTENSIONS CMMS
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
  await ensureMaintProCmmsSchema(db);
  initializedMaintProDbs.add(db);
}

// ============================================================================
// 2. UTILITAIRES INTERNES
// ============================================================================

function getPrimaryBucket(rawEnv: any): any {
  return rawEnv?.BUCKET || rawEnv?.MON_R2_STUDYCLOUD || null;
}

function generateId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function generateQrToken(): string {
  return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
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

async function verifyOwnedRef(
  db: any,
  table: 'mp_assets' | 'mp_sites' | 'mp_suppliers' | 'mp_tasks' | 'mp_team_members',
  id: string | null | undefined,
  userId: string
): Promise<boolean> {
  if (!id || id === 'custom') return true;
  const sql =
    table === 'mp_assets'
      ? 'SELECT id FROM mp_assets WHERE id = ? AND user_id = ? AND archived_at IS NULL'
      : `SELECT id FROM ${table} WHERE id = ? AND user_id = ?`;
  const row = await db.prepare(sql).bind(id, userId).first();
  return Boolean(row);
}

async function wouldCreateAssetParentCycle(
  db: any,
  assetId: string,
  candidateParentId: string,
  userId: string
): Promise<boolean> {
  let cursor: string | null = candidateParentId;
  const visited = new Set<string>([assetId]);
  for (let depth = 0; depth < 16 && cursor; depth++) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const row: any = await db
      .prepare('SELECT parent_asset_id FROM mp_assets WHERE id = ? AND user_id = ?')
      .bind(cursor, userId)
      .first();
    cursor = row?.parent_asset_id || null;
  }
  return false;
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
    documentsCount: 0,
    documentsBytes: 0,
    d1RowsCount: 0,
    d1TextBytes: 0,
    d1EstimatedBytes: 0,
    totalBytes: 0,
    entities: {
      workshops: 0,
      teamMembers: 0,
      team: 0,
      assets: 0,
      tasks: 0,
      taskPhotos: 0,
      vouchers: 0,
      voucherLines: 0,
      missingParts: 0,
      stockParts: 0,
      billingDocs: 0,
      billingLines: 0,
      sites: 0,
      requests: 0,
      pmPlans: 0,
      inspections: 0,
      suppliers: 0,
      documents: 0,
    },
  };
  if (!db || !userId || userId === 'default-user') return empty;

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
      sitesStat,
      reqStat,
      pmStat,
      inspStat,
      supStat,
      docStat,
      wbStat,
      mvtStat,
      audStat,
      notifStat,
      aiConvStat,
      aiMsgStat,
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
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(name,\'\')) + LENGTH(COALESCE(address,\'\'))), 0) as textBytes FROM mp_sites WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(title,\'\')) + LENGTH(COALESCE(description,\'\'))), 0) as textBytes FROM mp_requests WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(title,\'\')) + LENGTH(COALESCE(checklist_json,\'\'))), 0) as textBytes FROM mp_pm_plans WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(title,\'\')) + LENGTH(COALESCE(items_json,\'\'))), 0) as textBytes FROM mp_inspections WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(name,\'\')) + LENGTH(COALESCE(notes,\'\'))), 0) as textBytes FROM mp_suppliers WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(COALESCE(size_bytes, 0)), 0) as r2Bytes, COALESCE(SUM(LENGTH(COALESCE(title,\'\')) + LENGTH(COALESCE(file_name,\'\'))), 0) as textBytes FROM mp_documents WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, r2Bytes: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(COALESCE(size_bytes, 0)), 0) as textBytes FROM mp_workboards WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(reason,\'\'))), 0) as textBytes FROM mp_stock_movements WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(summary,\'\'))), 0) as textBytes FROM mp_audit_events WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(title,\'\')) + LENGTH(COALESCE(detail,\'\'))), 0) as textBytes FROM mp_notifications WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(title,\'\'))), 0) as textBytes FROM mp_ai_conversations WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(content,\'\')) + LENGTH(COALESCE(sources_json,\'\')) + LENGTH(COALESCE(draft_json,\'\'))), 0) as textBytes FROM mp_ai_messages WHERE user_id = ?').bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
    ]);

    const taskPhotosCount = Number(photoStat?.cnt || 0);
    const taskPhotosBytes = Number(photoStat?.r2Bytes || 0);
    const voucherMediaCount = Number(voucherStat?.mediaCnt || 0);
    const voucherMediaBytes = Number(voucherStat?.mediaBytes || 0);
    const voiceNotesCount = Number(taskStat?.voiceCnt || 0);
    const voiceNotesBytes = Number(taskStat?.voiceBytes || 0);
    const documentsCount = Number(docStat?.cnt || 0);
    const documentsBytes = Number(docStat?.r2Bytes || 0);

    const r2FilesCount = taskPhotosCount + voucherMediaCount + voiceNotesCount + documentsCount;
    const r2Bytes = taskPhotosBytes + voucherMediaBytes + voiceNotesBytes + documentsBytes;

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
      Number(bLineStat?.cnt || 0) +
      Number(sitesStat?.cnt || 0) +
      Number(reqStat?.cnt || 0) +
      Number(pmStat?.cnt || 0) +
      Number(inspStat?.cnt || 0) +
      Number(supStat?.cnt || 0) +
      documentsCount +
      Number(wbStat?.cnt || 0) +
      Number(mvtStat?.cnt || 0) +
      Number(audStat?.cnt || 0) +
      Number(notifStat?.cnt || 0) +
      Number(aiConvStat?.cnt || 0) +
      Number(aiMsgStat?.cnt || 0);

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
      Number(bLineStat?.textBytes || 0) +
      Number(sitesStat?.textBytes || 0) +
      Number(reqStat?.textBytes || 0) +
      Number(pmStat?.textBytes || 0) +
      Number(inspStat?.textBytes || 0) +
      Number(supStat?.textBytes || 0) +
      Number(docStat?.textBytes || 0) +
      Number(wbStat?.textBytes || 0) +
      Number(mvtStat?.textBytes || 0) +
      Number(audStat?.textBytes || 0) +
      Number(notifStat?.textBytes || 0) +
      Number(aiConvStat?.textBytes || 0) +
      Number(aiMsgStat?.textBytes || 0);

    const d1EstimatedBytes = d1RowsCount > 0 ? d1TextBytes + d1RowsCount * 160 : 0;
    const teamCount = Number(teamStat?.cnt || 0);

    return {
      r2FilesCount,
      r2Bytes,
      taskPhotosCount,
      taskPhotosBytes,
      voucherMediaCount,
      voucherMediaBytes,
      voiceNotesCount,
      voiceNotesBytes,
      documentsCount,
      documentsBytes,
      d1RowsCount,
      d1TextBytes,
      d1EstimatedBytes,
      totalBytes: r2Bytes + d1EstimatedBytes,
      entities: {
        workshops: Number(workshopStat?.cnt || 0),
        teamMembers: teamCount,
        team: teamCount,
        assets: Number(assetStat?.cnt || 0),
        tasks: Number(taskStat?.cnt || 0),
        taskPhotos: taskPhotosCount,
        vouchers: Number(voucherStat?.cnt || 0),
        voucherLines: Number(vLineStat?.cnt || 0),
        missingParts: Number(missingStat?.cnt || 0),
        stockParts: Number(stockStat?.cnt || 0),
        billingDocs: Number(billingStat?.cnt || 0),
        billingLines: Number(bLineStat?.cnt || 0),
        sites: Number(sitesStat?.cnt || 0),
        requests: Number(reqStat?.cnt || 0),
        pmPlans: Number(pmStat?.cnt || 0),
        inspections: Number(inspStat?.cnt || 0),
        suppliers: Number(supStat?.cnt || 0),
        documents: documentsCount,
      },
    };
  } catch {
    return empty;
  }
}

// ============================================================================
// 4. ATELIER PAR DÉFAUT VIERGE (ZÉRO DONNÉE FACTICE — INSERT OR IGNORE)
// ============================================================================

const DEFAULT_CATEGORIES = [
  'Machines de production',
  'Compresseurs & Pneumatique',
  'Groupes électrogènes',
  'Manutention & Chariots',
  'Pompes & Hydraulique',
  'Climatisation & Froid',
  'Tableaux électriques & Transformateurs',
  'Équipements de sécurité',
];

const DEFAULT_HSE = [
  'Coupure électrique / consignation (LOTO) effectuée',
  'Zone balisée et sécurisée',
  'Équipements de protection individuelle (EPI) portés',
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
      `INSERT OR IGNORE INTO mp_workshops (
        id, user_id, workshop_name, chief_name, company_name, phone, address,
        currency, default_vat_rate, categories_json, hse_checklist_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      userId,
      'Atelier Maintenance',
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
  const isTrustedOrigin = deps.isTrustedOrigin || (() => false);

  // --------------------------------------------------------------------------
  // A. LECTURE SÉCURISÉE DES MÉDIAS R2 (?st=... FAIL-CLOSED + HEADERS DURCIS)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/media' && method === 'GET') {
    let resolvedKey = '';
    const tokenMatch = await resolveMaintProMediaKeyFromToken(url, jwtSecret);
    if (tokenMatch) {
      resolvedKey = tokenMatch.key;
    } else {
      const key = String(url.searchParams.get('key') || '').trim();
      const authUser = await getAuthUser(request);
      const authUid = String(authUser?.userId || authUser?.id || '').trim();
      if (authUid && authUid !== 'default-user' && isSafeUserR2Key(key, authUid)) {
        resolvedKey = key;
      }
    }

    if (!resolvedKey) {
      return errorResponse('Accès refusé ou lien média expiré.', 403, origin);
    }

    const bucket = getPrimaryBucket(rawEnv);
    if (!bucket) return errorResponse('Service de fichiers temporairement indisponible.', 503, origin);

    const obj = await bucket.get(resolvedKey);
    if (!obj) return errorResponse('Fichier introuvable.', 404, origin);

    const fileName = resolvedKey.split('/').pop() || 'media';
    const ext = fileName.includes('.') ? fileName.split('.').pop() || '' : '';
    const mime = obj.httpMetadata?.contentType || 'application/octet-stream';
    const isDocumentDownload =
      url.searchParams.get('download') === '1' ||
      resolvedKey.includes('/documents/') ||
      (!mime.startsWith('image/') && !mime.startsWith('audio/'));
    const headers = new Headers(corsHeaders(origin));
    headers.set('Content-Type', mime);
    applyHardenedMediaHeaders(headers, {
      origin,
      isTrustedOrigin,
      ext,
      mime,
      fileName,
      isPrivate: true,
      isDownload: isDocumentDownload,
    });
    // Sandbox CSP & CORP systématiques sur tous les médias privés MaintPro (y compris PDF)
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    headers.set('Cross-Origin-Resource-Policy', 'same-site');
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // A2. ROUTES QR CODE CONTRÔLÉES (RATE-LIMITÉES FAIL-CLOSED, QUOTA & DONNÉES MINIMALES)
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/maintpro/qr/')) {
    const qrRes = await handlePublicQrRoutes(request, path, method, {
      db,
      origin,
      jsonResponse,
      errorResponse,
      ensureTables: () => ensureMaintProTables(db),
      checkStorageQuota: deps.checkStorageQuota,
    });
    if (qrRes) return qrRes;
  }

  // --------------------------------------------------------------------------
  // B. AUTHENTIFICATION STRICTE + REJET default-user + RATE LIMITING D1
  // --------------------------------------------------------------------------
  const user = await getAuthUser(request);
  const userId = String(user?.userId || user?.id || '').trim();
  if (!user || !userId || userId === 'default-user') {
    return errorResponse('Connexion StudyCloud requise pour accéder à StudyCloud Maintenance.', 401, origin);
  }

  await ensureMaintProTables(db);

  // Contrôle d'accès monétisé côté serveur (actif uniquement si l'admin a basculé 'maintpro' en Payant)
  const maintProAccess = await checkUserAppAccess(db, userId, 'maintpro').catch(() => null);
  if (maintProAccess && !maintProAccess.allowed) {
    return jsonResponse(
      {
        success: false,
        code: 'APP_PAYMENT_REQUIRED',
        appKey: 'maintpro',
        status: maintProAccess.status,
        error:
          maintProAccess.reason ||
          "Un accès ou abonnement actif est requis pour utiliser StudyCloud Maintenance (MaintPro).",
      },
      402,
      origin
    );
  }

  const isWriteMethod = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  const rl = await checkMaintProRateLimit(
    db,
    `mp:${isWriteMethod ? 'w' : 'r'}:${userId}`,
    isWriteMethod ? 90 : 180,
    60
  );
  if (!rl.allowed) {
    return errorResponse('Trop de requêtes sur StudyCloud Maintenance. Réessayez dans quelques secondes.', 429, origin);
  }

  const workshop = await getOrCreateWorkshop(db, userId, user);
  const workshopId = String(workshop.id);
  const actorName = cleanStr(user?.name || user?.full_name || user?.email || workshop.chief_name || 'Utilisateur', 120);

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
            'Votre quota de stockage StudyCloud est atteint. Augmentez votre espace dans « Mon Stockage » pour continuer.',
          quota: check,
        },
        413,
        origin
      );
    }
    return null;
  };

  // Non-bloquant via ctx.waitUntil quand disponible (évite 50 requêtes synchrones sur chaque clic)
  const syncBillingStorage = () => {
    if (!deps.recalculateUserStorage) return;
    const job = Promise.resolve(deps.recalculateUserStorage(userId)).catch(() => {});
    if (deps.waitUntil) {
      deps.waitUntil(job);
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
      sitesRes,
      requestsRes,
      pmPlansRes,
      inspectionsRes,
      suppliersRes,
      stockMovementsRes,
      documentsRes,
      auditRes,
      workboardRow,
      storageUsage,
    ] = await Promise.all([
      db.prepare('SELECT * FROM mp_team_members WHERE user_id = ? ORDER BY created_at ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_assets WHERE user_id = ? AND archived_at IS NULL ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_tasks WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_task_photos WHERE user_id = ? ORDER BY created_at ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_vouchers WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_voucher_lines WHERE user_id = ? ORDER BY sort_order ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_missing_parts WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_stock_parts WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_billing_docs WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_billing_lines WHERE user_id = ? ORDER BY sort_order ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_sites WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_requests WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_pm_plans WHERE user_id = ? ORDER BY next_due_date ASC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_inspections WHERE user_id = ? ORDER BY scheduled_date DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_suppliers WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_stock_movements WHERE user_id = ? ORDER BY created_at DESC LIMIT 120').bind(userId).all(),
      db.prepare('SELECT * FROM mp_documents WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
      db.prepare('SELECT * FROM mp_audit_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 80').bind(userId).all(),
      db.prepare('SELECT updated_at FROM mp_workboards WHERE user_id = ?').bind(userId).first().catch(() => null),
      computeMaintProStorageUsage(db, userId, rawEnv),
    ]);

    // Assurer un qr_token opaque pour chaque actif historique sans en perdre aucun
    const assetRows = assetsRes.results || [];
    const backfillQrStmts: any[] = [];
    for (const a of assetRows) {
      if (!a.qr_token) {
        a.qr_token = generateQrToken();
        backfillQrStmts.push(
          db.prepare('UPDATE mp_assets SET qr_token = ? WHERE id = ? AND user_id = ?').bind(a.qr_token, a.id, userId)
        );
      }
    }
    if (backfillQrStmts.length > 0) {
      await db.batch(backfillQrStmts).catch(() => {});
    }

    // Regrouper photos par task_id avec URLs signées ?st=
    const photosByTask = new Map<string, any[]>();
    for (const p of photosRes.results || []) {
      const signedUrl = await buildMaintProSignedMediaUrl(baseUrl, p.r2_key, userId, jwtSecret);
      const item = {
        id: p.id,
        label: p.label,
        dataUrl: signedUrl || '',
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
        workOrderNumber: t.work_order_number || '',
        maintenanceType: t.maintenance_type || 'CORRECTIF',
        siteId: t.site_id || undefined,
        requestId: t.request_id || undefined,
        planId: t.plan_id || undefined,
        scheduledDate: t.scheduled_date,
        dueDate: t.due_date,
        completedDate: t.completed_date || undefined,
        assetId: t.asset_id,
        assetName: t.asset_name,
        title: t.title,
        description: t.description || '',
        symptom: t.symptom || '',
        rootCause: t.root_cause || '',
        resolutionNotes: t.resolution_notes || '',
        priority: t.priority,
        status: t.status,
        technicianIds: safeJsonParse<string[]>(t.technician_ids_json, []),
        hseChecks: safeJsonParse<Record<string, boolean>>(t.hse_checks_json, {}),
        timerRunning: Boolean(t.timer_running),
        timerStartedAt: t.timer_started_at ? Number(t.timer_started_at) : undefined,
        elapsedSeconds: Number(t.elapsed_seconds || 0),
        downtimeMinutes: Number(t.downtime_minutes || 0),
        estimatedCostFcfa: Number(t.estimated_cost_fcfa || 0),
        laborCostFcfa: Number(t.labor_cost_fcfa || 0),
        partsCostFcfa: Number(t.parts_cost_fcfa || 0),
        validatedBy: t.validated_by || undefined,
        validatedAt: t.validated_at ? new Date(Number(t.validated_at)).toISOString() : undefined,
        photos: photosByTask.get(t.id) || [],
        voiceNoteDataUrl: await buildMaintProSignedMediaUrl(baseUrl, t.voice_note_r2_key, userId, jwtSecret),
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
        photoDataUrl: await buildMaintProSignedMediaUrl(baseUrl, v.photo_r2_key, userId, jwtSecret),
        photoEnhanced: Boolean(v.photo_enhanced),
        signatureDataUrl: await buildMaintProSignedMediaUrl(baseUrl, v.signature_r2_key, userId, jwtSecret),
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

    const team = (teamRes.results || []).map((m: any) => ({
      id: m.id,
      name: m.name,
      specialty: m.specialty || '',
      phone: m.phone || '',
      email: m.email || '',
      siteId: m.site_id || undefined,
      role: m.role,
      presence: m.presence,
      hourlyRateFcfa: Number(m.hourly_rate_fcfa || 0),
      skills: safeJsonParse<string[]>(m.skills_json, []),
      certifications: safeJsonParse<Array<{ name: string; expiresAt: string }>>(m.certifications_json, []),
    }));

    const assets = assetRows.map((a: any) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      category: a.category,
      brandModel: a.brand_model || '',
      serialNumber: a.serial_number || '',
      location: a.location || '',
      siteId: a.site_id || undefined,
      parentAssetId: a.parent_asset_id || undefined,
      criticality: a.criticality || 'B',
      commissioningDate: a.commissioning_date || '',
      warrantyUntil: a.warranty_until || '',
      acquisitionCostFcfa: Number(a.acquisition_cost_fcfa || 0),
      supplierId: a.supplier_id || undefined,
      qrToken: a.qr_token || '',
      status: a.status,
      preventiveEveryDays: Number(a.preventive_every_days || 30),
      lastMaintenanceDate: a.last_maintenance_date || '',
      notes: a.notes || '',
    }));

    const sites = (sitesRes.results || []).map((s: any) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      building: s.building || '',
      zone: s.zone || '',
      address: s.address || '',
      managerName: s.manager_name || '',
    }));

    const requests = (requestsRes.results || []).map((r: any) => ({
      id: r.id,
      number: r.number,
      siteId: r.site_id || undefined,
      assetId: r.asset_id || undefined,
      assetName: r.asset_name || '',
      location: r.location || '',
      title: r.title,
      description: r.description || '',
      category: r.category || 'Correctif',
      priority: r.priority,
      status: r.status,
      requesterName: r.requester_name || '',
      requesterContact: r.requester_contact || '',
      source: r.source || 'WEB',
      decisionNote: r.decision_note || '',
      convertedTaskId: r.converted_task_id || undefined,
      createdAt: new Date(Number(r.created_at) || Date.now()).toISOString(),
    }));

    const pmPlans = (pmPlansRes.results || []).map((p: any) => ({
      id: p.id,
      code: p.code,
      title: p.title,
      siteId: p.site_id || undefined,
      assetId: p.asset_id || undefined,
      assetName: p.asset_name || '',
      triggerType: p.trigger_type || 'CALENDAIRE',
      intervalDays: Number(p.interval_days || 30),
      meterUnit: p.meter_unit || 'heures',
      meterThreshold: Number(p.meter_threshold || 0),
      currentMeter: Number(p.current_meter || 0),
      conditionMetric: p.condition_metric || '',
      conditionThreshold: p.condition_threshold || '',
      estimatedMinutes: Number(p.estimated_minutes || 60),
      assignedTechId: p.assigned_tech_id || undefined,
      checklist: safeJsonParse<string[]>(p.checklist_json, []),
      nextDueDate: p.next_due_date,
      lastTriggeredAt: p.last_triggered_at ? new Date(Number(p.last_triggered_at)).toISOString() : undefined,
      active: Boolean(p.active),
      notes: p.notes || '',
    }));

    const inspections = (inspectionsRes.results || []).map((i: any) => ({
      id: i.id,
      code: i.code,
      title: i.title,
      siteId: i.site_id || undefined,
      assetId: i.asset_id || undefined,
      assetName: i.asset_name || '',
      inspectorName: i.inspector_name || '',
      scheduledDate: i.scheduled_date,
      completedAt: i.completed_at ? new Date(Number(i.completed_at)).toISOString() : undefined,
      status: i.status,
      items: safeJsonParse<any[]>(i.items_json, []),
      summary: i.summary || '',
    }));

    const suppliers = (suppliersRes.results || []).map((s: any) => ({
      id: s.id,
      name: s.name,
      category: s.category || '',
      contactName: s.contact_name || '',
      phone: s.phone || '',
      email: s.email || '',
      leadTimeDays: Number(s.lead_time_days || 3),
      contractRef: s.contract_ref || '',
      rating: Number(s.rating || 4),
      notes: s.notes || '',
    }));

    const stockParts = (stockRes.results || []).map((s: any) => ({
      id: s.id,
      reference: s.reference,
      name: s.name,
      category: s.category || 'Mécanique',
      quantity: Number(s.quantity || 0),
      minQuantity: Number(s.min_quantity || 1),
      unitCostFcfa: Number(s.unit_cost_fcfa || 0),
      location: s.location || '',
      siteId: s.site_id || undefined,
      supplierId: s.supplier_id || undefined,
      unit: s.unit || 'unité',
    }));

    const stockMovements = (stockMovementsRes.results || []).map((m: any) => ({
      id: m.id,
      stockPartId: m.stock_part_id,
      partName: m.part_name || '',
      partReference: m.part_reference || '',
      movementType: m.movement_type,
      delta: Number(m.delta || 0),
      quantityAfter: Number(m.quantity_after || 0),
      unitCostFcfa: Number(m.unit_cost_fcfa || 0),
      taskId: m.task_id || undefined,
      technicianName: m.technician_name || '',
      reason: m.reason || '',
      createdAt: new Date(Number(m.created_at) || Date.now()).toISOString(),
    }));

    const documents = await Promise.all(
      (documentsRes.results || []).map(async (d: any) => ({
        id: d.id,
        title: d.title,
        category: d.category || 'NOTICE',
        assetId: d.asset_id || undefined,
        assetName: d.asset_name || '',
        taskId: d.task_id || undefined,
        versionNumber: Number(d.version_number || 1),
        fileName: d.file_name,
        mimeType: d.mime_type,
        sizeBytes: Number(d.size_bytes || 0),
        uploadedBy: d.uploaded_by || '',
        notes: d.notes || '',
        downloadUrl: await buildMaintProSignedMediaUrl(baseUrl, d.r2_key, userId, jwtSecret),
        createdAt: new Date(Number(d.created_at) || Date.now()).toISOString(),
      }))
    );

    const auditEvents = (auditRes.results || []).map((e: any) => ({
      id: e.id,
      actorName: e.actor_name || '',
      action: e.action,
      entityType: e.entity_type,
      entityId: e.entity_id || '',
      summary: e.summary,
      meta: safeJsonParse(e.meta_json, {}),
      createdAt: new Date(Number(e.created_at) || Date.now()).toISOString(),
    }));

    const kpis = computeMaintProKpis({
      assets,
      tasks,
      pmPlans,
      requests,
      stockParts,
      vouchers,
      team,
      periodDays: 30,
    });

    const liveAlerts = computeMaintProAlerts({
      assets,
      tasks,
      pmPlans,
      requests,
      stockParts,
      team,
    });

    const notifSync = await syncAndLoadMaintProNotifications({
      db,
      userId,
      workshopId,
      notificationsEnabled: workshop.notifications_enabled !== 0,
      dismissedAlertsJson: workshop.dismissed_alerts_json,
      liveAlerts,
    });
    const alerts = notifSync.alerts;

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
            annualBudgetFcfa: Number(workshop.annual_budget_fcfa ?? 0),
            notificationsEnabled: workshop.notifications_enabled !== 0,
            categories: safeJsonParse<string[]>(workshop.categories_json, DEFAULT_CATEGORIES),
            hseChecklist: safeJsonParse<string[]>(workshop.hse_checklist_json, DEFAULT_HSE),
          },
          team,
          assets,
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
          stockParts,
          billingDocs,
          sites,
          requests,
          pmPlans,
          inspections,
          suppliers,
          stockMovements,
          documents,
          auditEvents,
          kpis,
          alerts,
          dismissedAlertsCount: notifSync.dismissedCount,
          workboardsUpdatedAt: workboardRow ? Number(workboardRow.updated_at || 0) : null,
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
    const parsed = await readJsonBodyLimited(request, 64 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const categories = Array.isArray(body.categories)
      ? body.categories.slice(0, 60).map((c: any) => cleanStr(c, 80)).filter(Boolean)
      : safeJsonParse(workshop.categories_json, DEFAULT_CATEGORIES);
    const hseChecklist = Array.isArray(body.hseChecklist)
      ? body.hseChecklist.slice(0, 40).map((c: any) => cleanStr(c, 200)).filter(Boolean)
      : safeJsonParse(workshop.hse_checklist_json, DEFAULT_HSE);

    const now = Date.now();
    await db
      .prepare(
        `UPDATE mp_workshops SET
          workshop_name = ?, chief_name = ?, company_name = ?, phone = ?, address = ?,
          currency = ?, default_vat_rate = ?, annual_budget_fcfa = ?, notifications_enabled = ?,
          categories_json = ?, hse_checklist_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        cleanStr(body.workshopName ?? workshop.workshop_name, 140) || 'Atelier Maintenance',
        cleanStr(body.chiefName ?? workshop.chief_name, 120),
        cleanStr(body.companyName ?? workshop.company_name, 140),
        cleanStr(body.phone ?? workshop.phone, 60),
        cleanStr(body.address ?? workshop.address, 240),
        cleanStr(body.currency ?? workshop.currency, 16) || 'FCFA',
        clampNum(body.defaultVatRate ?? workshop.default_vat_rate, 0, 50, 18),
        clampNum(body.annualBudgetFcfa ?? workshop.annual_budget_fcfa, 0, 100_000_000_000, 0),
        body.notificationsEnabled !== undefined ? (body.notificationsEnabled ? 1 : 0) : (workshop.notifications_enabled ?? 1),
        JSON.stringify(categories),
        JSON.stringify(hseChecklist),
        now,
        workshopId,
        userId
      )
      .run();

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'SETTINGS_UPDATED',
      entityType: 'settings',
      entityId: workshopId,
      summary: 'Paramètres de l’atelier mis à jour',
    });
    syncBillingStorage();
    return jsonResponse({ success: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // E. ÉQUIPEMENTS / MACHINES (/api/maintpro/assets)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/assets' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const code = cleanStr(body.code, 60).toUpperCase();
    const name = cleanStr(body.name, 160);
    if (!name || !code) {
      return errorResponse('Code et nom de l’équipement requis.', 400, origin);
    }
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const siteId = body.siteId ? cleanStr(body.siteId, 100) : null;
    const parentAssetId = body.parentAssetId ? cleanStr(body.parentAssetId, 100) : null;
    const supplierId = body.supplierId ? cleanStr(body.supplierId, 100) : null;
    if (siteId && !(await verifyOwnedRef(db, 'mp_sites', siteId, userId))) {
      return errorResponse('Site référencé introuvable.', 400, origin);
    }
    if (parentAssetId && !(await verifyOwnedRef(db, 'mp_assets', parentAssetId, userId))) {
      return errorResponse('Équipement parent introuvable.', 400, origin);
    }
    if (supplierId && !(await verifyOwnedRef(db, 'mp_suppliers', supplierId, userId))) {
      return errorResponse('Fournisseur référencé introuvable.', 400, origin);
    }

    const id = generateId('ast');
    const qrToken = generateQrToken();
    const now = Date.now();
    const status = validateEnum(body.status, ASSET_STATUSES, 'EN_MARCHE');
    const criticality = validateEnum(body.criticality, ASSET_CRITICALITIES, 'B');
    const preventiveEveryDays = Math.round(clampNum(body.preventiveEveryDays, 1, 3650, 30));
    const lastMaintenanceDate = sanitizeIsoDate(body.lastMaintenanceDate);

    await db
      .prepare(
        `INSERT INTO mp_assets (
          id, user_id, workshop_id, code, name, category, brand_model, serial_number,
          location, site_id, parent_asset_id, criticality, commissioning_date, warranty_until,
          acquisition_cost_fcfa, supplier_id, qr_token, status, preventive_every_days,
          last_maintenance_date, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        code,
        name,
        cleanStr(body.category || 'Équipements', 80),
        cleanStr(body.brandModel, 120),
        cleanStr(body.serialNumber, 100),
        cleanStr(body.location, 140),
        siteId,
        parentAssetId,
        criticality,
        body.commissioningDate ? sanitizeIsoDate(body.commissioningDate, '') : '',
        body.warrantyUntil ? sanitizeIsoDate(body.warrantyUntil, '') : '',
        clampNum(body.acquisitionCostFcfa, 0, 100_000_000_000, 0),
        supplierId,
        qrToken,
        status,
        preventiveEveryDays,
        lastMaintenanceDate,
        cleanStr(body.notes, 1200),
        now,
        now
      )
      .run();

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'ASSET_CREATED',
      entityType: 'asset',
      entityId: id,
      summary: `Équipement créé : ${code} — ${name} (criticité ${criticality})`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id, qrToken }, 201, origin);
  }

  const assetMatch = /^\/api\/maintpro\/assets\/([^/]+)$/.exec(path);
  if (assetMatch && assetMatch[1] !== 'import') {
    const assetId = safeDecodeSegment(assetMatch[1]);
    if (!assetId) return errorResponse('Identifiant équipement invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db
        .prepare('SELECT * FROM mp_assets WHERE id = ? AND user_id = ?')
        .bind(assetId, userId)
        .first();
      if (!existing) return errorResponse('Équipement introuvable.', 404, origin);

      const parsed = await readJsonBodyLimited(request, 64 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextStatus = validateEnum(body.status ?? existing.status, ASSET_STATUSES, existing.status);
      const nextCrit = validateEnum(body.criticality ?? existing.criticality, ASSET_CRITICALITIES, existing.criticality || 'B');
      const nextSiteId = body.siteId !== undefined ? (body.siteId ? cleanStr(body.siteId, 100) : null) : existing.site_id;
      const cleanedParentRaw = body.parentAssetId !== undefined ? cleanStr(body.parentAssetId, 100) : null;
      const nextParentId =
        body.parentAssetId !== undefined
          ? cleanedParentRaw && cleanedParentRaw !== assetId
            ? cleanedParentRaw
            : null
          : existing.parent_asset_id;
      const nextSupplierId = body.supplierId !== undefined ? (body.supplierId ? cleanStr(body.supplierId, 100) : null) : existing.supplier_id;

      if (nextSiteId && !(await verifyOwnedRef(db, 'mp_sites', nextSiteId, userId))) {
        return errorResponse('Site référencé introuvable.', 400, origin);
      }
      if (nextParentId) {
        if (!(await verifyOwnedRef(db, 'mp_assets', nextParentId, userId))) {
          return errorResponse('Équipement parent introuvable.', 400, origin);
        }
        if (await wouldCreateAssetParentCycle(db, assetId, nextParentId, userId)) {
          return errorResponse('Hiérarchie circulaire détectée : cet équipement ne peut pas dépendre d’un de ses sous-ensembles.', 400, origin);
        }
      }
      if (nextSupplierId && !(await verifyOwnedRef(db, 'mp_suppliers', nextSupplierId, userId))) {
        return errorResponse('Fournisseur référencé introuvable.', 400, origin);
      }

      await db
        .prepare(
          `UPDATE mp_assets SET
            code = ?, name = ?, category = ?, brand_model = ?, serial_number = ?,
            location = ?, site_id = ?, parent_asset_id = ?, criticality = ?,
            commissioning_date = ?, warranty_until = ?, acquisition_cost_fcfa = ?, supplier_id = ?,
            status = ?, preventive_every_days = ?, last_maintenance_date = ?, notes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.code ?? existing.code, 60).toUpperCase() || existing.code,
          cleanStr(body.name ?? existing.name, 160) || existing.name,
          cleanStr(body.category ?? existing.category, 80),
          cleanStr(body.brandModel ?? existing.brand_model, 120),
          cleanStr(body.serialNumber ?? existing.serial_number, 100),
          cleanStr(body.location ?? existing.location, 140),
          nextSiteId,
          nextParentId,
          nextCrit,
          body.commissioningDate !== undefined ? cleanStr(body.commissioningDate, 20) : (existing.commissioning_date || ''),
          body.warrantyUntil !== undefined ? cleanStr(body.warrantyUntil, 20) : (existing.warranty_until || ''),
          clampNum(body.acquisitionCostFcfa ?? existing.acquisition_cost_fcfa, 0, 100_000_000_000, 0),
          nextSupplierId,
          nextStatus,
          Math.round(clampNum(body.preventiveEveryDays ?? existing.preventive_every_days, 1, 3650, 30)),
          sanitizeIsoDate(body.lastMaintenanceDate, existing.last_maintenance_date || new Date().toISOString().slice(0, 10)),
          cleanStr(body.notes ?? existing.notes, 1200),
          Date.now(),
          assetId,
          userId
        )
        .run();

      if (nextStatus !== existing.status) {
        await logMaintProAudit(db, {
          userId,
          workshopId,
          actorName,
          action: 'ASSET_STATUS_CHANGED',
          entityType: 'asset',
          entityId: assetId,
          summary: `${existing.code} : statut ${existing.status} → ${nextStatus}`,
        });
      }
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      const existing: any = await db.prepare('SELECT code, name FROM mp_assets WHERE id = ? AND user_id = ?').bind(assetId, userId).first();
      // Archivage logique (préserve l'historique d'interventions §7) si ?hard=1 n'est pas demandé explicitement
      if (url.searchParams.get('hard') === '1') {
        await db.prepare('DELETE FROM mp_assets WHERE id = ? AND user_id = ?').bind(assetId, userId).run();
      } else {
        await db
          .prepare('UPDATE mp_assets SET archived_at = ?, updated_at = ? WHERE id = ? AND user_id = ?')
          .bind(Date.now(), Date.now(), assetId, userId)
          .run();
      }
      if (existing) {
        await logMaintProAudit(db, {
          userId,
          workshopId,
          actorName,
          action: 'ASSET_ARCHIVED',
          entityType: 'asset',
          entityId: assetId,
          summary: `Équipement archivé : ${existing.code} — ${existing.name}`,
        });
      }
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // F. ORDRES DE TRAVAIL & PROGRAMME (/api/maintpro/tasks)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/tasks' && method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 64 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const title = cleanStr(body.title, 200);
    const assetName = cleanStr(body.assetName, 160);
    if (!title || !assetName) {
      return errorResponse('Équipement et intitulé de l’ordre de travail requis.', 400, origin);
    }
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const assetId = cleanStr(body.assetId || 'custom', 100) || 'custom';
    if (assetId !== 'custom' && !(await verifyOwnedRef(db, 'mp_assets', assetId, userId))) {
      return errorResponse('Équipement associé introuvable.', 400, origin);
    }
    const siteId = body.siteId ? cleanStr(body.siteId, 100) : null;
    if (siteId && !(await verifyOwnedRef(db, 'mp_sites', siteId, userId))) {
      return errorResponse('Site associé introuvable.', 400, origin);
    }

    const id = generateId('tsk');
    const now = Date.now();
    const todayIso = new Date().toISOString().slice(0, 10);
    const priority = validateEnum(body.priority, TASK_PRIORITIES, 'NORMALE');
    const status = validateEnum(body.status, TASK_STATUSES, 'A_FAIRE');
    const maintenanceType = validateEnum(body.maintenanceType, MAINTENANCE_TYPES, 'CORRECTIF');
    const scheduledDate = sanitizeIsoDate(body.scheduledDate, todayIso);
    const dueDate = sanitizeIsoDate(body.dueDate, scheduledDate);
    const completedDate = status === 'RESOLUE' || status === 'CLOTUREE' ? todayIso : null;
    const rawTechIds = Array.isArray(body.technicianIds)
      ? body.technicianIds.slice(0, 15).map((x: any) => cleanStr(x, 80)).filter(Boolean)
      : [];
    const techIds: string[] = [];
    for (const tid of rawTechIds) {
      if (await verifyOwnedRef(db, 'mp_team_members', tid, userId)) techIds.push(tid);
    }
    const hseChecks = sanitizeHseChecks(body.hseChecks);

    const countRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_tasks WHERE user_id = ?').bind(userId).first();
    const workOrderNumber =
      cleanStr(body.workOrderNumber, 40) ||
      `OT-${new Date().getFullYear()}-${String(Number(countRow?.cnt || 0) + 1).padStart(4, '0')}`;

    await db
      .prepare(
        `INSERT INTO mp_tasks (
          id, user_id, workshop_id, work_order_number, maintenance_type, site_id,
          asset_id, asset_name, scheduled_date, due_date, completed_date,
          title, description, symptom, root_cause, resolution_notes,
          priority, status, technician_ids_json, hse_checks_json,
          timer_running, timer_started_at, elapsed_seconds, downtime_minutes,
          estimated_cost_fcfa, labor_cost_fcfa, parts_cost_fcfa, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        workOrderNumber,
        maintenanceType,
        siteId,
        assetId,
        assetName,
        scheduledDate,
        dueDate,
        completedDate,
        title,
        cleanStr(body.description, 2000),
        cleanStr(body.symptom, 500),
        cleanStr(body.rootCause, 500),
        cleanStr(body.resolutionNotes, 1500),
        priority,
        status,
        JSON.stringify(techIds),
        JSON.stringify(hseChecks),
        body.timerRunning ? 1 : 0,
        body.timerRunning ? now : null,
        Math.round(clampNum(body.elapsedSeconds, 0, 8_640_000, 0)),
        Math.round(clampNum(body.downtimeMinutes, 0, 525_600, 0)),
        clampNum(body.estimatedCostFcfa, 0, 10_000_000_000, 0),
        clampNum(body.laborCostFcfa, 0, 10_000_000_000, 0),
        clampNum(body.partsCostFcfa, 0, 10_000_000_000, 0),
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

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'WO_CREATED',
      entityType: 'task',
      entityId: id,
      summary: `${workOrderNumber} (${maintenanceType}/${priority}) sur ${assetName} : ${title}`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id, workOrderNumber }, 201, origin);
  }

  if (path === '/api/maintpro/tasks/clear-day' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const dateIso = sanitizeIsoDate(body.dateIso, '');
    const mode = body.mode === 'ALL_FOR_DAY' ? 'ALL_FOR_DAY' : 'RESOLVED_ONLY';
    if (!dateIso) return errorResponse('Date ISO (AAAA-MM-JJ) requise.', 400, origin);

    let toDelete: any[] = [];
    if (mode === 'RESOLVED_ONLY') {
      const res = await db
        .prepare(
          `SELECT id, voice_note_r2_key FROM mp_tasks
           WHERE user_id = ? AND status IN ('RESOLUE', 'CLOTUREE', 'ANNULEE')
             AND (scheduled_date = ? OR completed_date = ?)`
        )
        .bind(userId, dateIso, dateIso)
        .all();
      toDelete = res.results || [];
    } else {
      // Protéger les interventions activement en cours (chrono actif ou EN_COURS) contre l'effacement accidentel
      const res = await db
        .prepare(
          `SELECT id, voice_note_r2_key FROM mp_tasks
           WHERE user_id = ? AND status != 'EN_COURS' AND timer_running = 0
             AND (scheduled_date = ? OR completed_date = ?)`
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
      await db.prepare('DELETE FROM mp_tasks WHERE id = ? AND user_id = ?').bind(t.id, userId).run();
      for (const p of photos.results || []) {
        await deleteR2KeySafe(rawEnv, p.r2_key, userId);
      }
      await deleteR2KeySafe(rawEnv, t.voice_note_r2_key, userId);
    }

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'WO_DAY_CLEARED',
      entityType: 'task',
      entityId: dateIso,
      summary: `Nettoyage journée ${dateIso} (${mode}) : ${toDelete.length} ligne(s) supprimée(s)`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, deletedCount: toDelete.length }, 200, origin);
  }

  // Upload Photo sur un OT -> R2 (validation magic bytes stricte + anti-orphelin)
  const taskPhotoMatch = /^\/api\/maintpro\/tasks\/([^/]+)\/photos$/.exec(path);
  if (taskPhotoMatch && method === 'POST') {
    const taskId = safeDecodeSegment(taskPhotoMatch[1]);
    if (!taskId) return errorResponse('Identifiant OT invalide.', 400, origin);
    const task = await db.prepare('SELECT id FROM mp_tasks WHERE id = ? AND user_id = ?').bind(taskId, userId).first();
    if (!task) return errorResponse('Ordre de travail introuvable.', 404, origin);

    const existingPhotosCount: any = await db
      .prepare('SELECT COUNT(*) as cnt FROM mp_task_photos WHERE task_id = ? AND user_id = ?')
      .bind(taskId, userId)
      .first();
    if (Number(existingPhotosCount?.cnt || 0) >= 12) {
      return errorResponse('Maximum 12 photos par intervention atteint.', 400, origin);
    }

    const parsed = await readJsonBodyLimited(request, 2500 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const decoded = decodeBase64DataUrlSafe(String(body.dataUrl || ''), MAX_IMAGE_BYTES);
    if (!decoded) return errorResponse('Image invalide ou trop volumineuse (max 1.5 Mo).', 400, origin);
    const valid = validateImageBytesStrict(decoded.bytes);
    if (!valid.ok) return errorResponse(valid.reason || 'Format image non autorisé.', 400, origin);

    const quotaErr = await enforceQuota(decoded.bytes.byteLength + 256);
    if (quotaErr) return quotaErr;

    const bucket = getPrimaryBucket(rawEnv);
    if (!bucket) return errorResponse('Espace de stockage temporairement indisponible.', 503, origin);

    const photoId = generateId('mph');
    const r2Key = `maintpro/${userId}/tasks/${taskId}/${photoId}.${valid.ext}`;
    const label = ['Avant', 'Après', 'Constat'].includes(String(body.label || '')) ? String(body.label) : 'Constat';
    const now = Date.now();

    await bucket.put(r2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });
    try {
      await db
        .prepare(
          `INSERT INTO mp_task_photos (id, user_id, task_id, label, r2_key, mime_type, size_bytes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(photoId, userId, taskId, label, r2Key, valid.mime, decoded.bytes.byteLength, now)
        .run();
    } catch (err) {
      await deleteR2KeySafe(rawEnv, r2Key, userId);
      throw err;
    }

    syncBillingStorage();
    const signedUrl = await buildMaintProSignedMediaUrl(baseUrl, r2Key, userId, jwtSecret);
    return jsonResponse(
      {
        success: true,
        photo: {
          id: photoId,
          label,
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
    const taskId = safeDecodeSegment(taskPhotoDeleteMatch[1]);
    const photoId = safeDecodeSegment(taskPhotoDeleteMatch[2]);
    if (!taskId || !photoId) return errorResponse('Paramètres invalides.', 400, origin);
    const photo: any = await db
      .prepare('SELECT r2_key FROM mp_task_photos WHERE id = ? AND task_id = ? AND user_id = ?')
      .bind(photoId, taskId, userId)
      .first();
    if (photo) {
      await db.prepare('DELETE FROM mp_task_photos WHERE id = ? AND user_id = ?').bind(photoId, userId).run();
      await deleteR2KeySafe(rawEnv, photo.r2_key, userId);
      syncBillingStorage();
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  // Upload / Suppression Note Vocale sur un OT -> R2 (magic bytes audio réels + write-before-delete)
  const taskVoiceMatch = /^\/api\/maintpro\/tasks\/([^/]+)\/voice$/.exec(path);
  if (taskVoiceMatch) {
    const taskId = safeDecodeSegment(taskVoiceMatch[1]);
    if (!taskId) return errorResponse('Identifiant OT invalide.', 400, origin);
    const task: any = await db
      .prepare('SELECT id, voice_note_r2_key FROM mp_tasks WHERE id = ? AND user_id = ?')
      .bind(taskId, userId)
      .first();
    if (!task) return errorResponse('Ordre de travail introuvable.', 404, origin);

    if (method === 'POST') {
      const parsed = await readJsonBodyLimited(request, 4500 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const decoded = decodeBase64DataUrlSafe(String(body.dataUrl || ''), MAX_AUDIO_BYTES);
      if (!decoded) return errorResponse('Fichier audio invalide ou trop volumineux (max 3 Mo).', 400, origin);
      const valid = validateAudioBytesStrict(decoded.mime, decoded.bytes);
      if (!valid.ok) return errorResponse(valid.reason || 'Format audio non supporté.', 400, origin);

      const quotaErr = await enforceQuota(decoded.bytes.byteLength + 128);
      if (quotaErr) return quotaErr;

      const bucket = getPrimaryBucket(rawEnv);
      if (!bucket) return errorResponse('Espace de stockage temporairement indisponible.', 503, origin);

      const oldKey = task.voice_note_r2_key;
      const r2Key = `maintpro/${userId}/voice/${taskId}_${Date.now()}.${valid.ext}`;
      // Write-before-delete + rollback si D1 échoue
      await bucket.put(r2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });
      try {
        await db
          .prepare(
            `UPDATE mp_tasks SET voice_note_r2_key = ?, voice_note_size_bytes = ?, voice_note_duration_sec = ?, updated_at = ?
             WHERE id = ? AND user_id = ?`
          )
          .bind(r2Key, decoded.bytes.byteLength, Math.round(clampNum(body.durationSec, 1, 1800, 1)), Date.now(), taskId, userId)
          .run();
      } catch (err) {
        await deleteR2KeySafe(rawEnv, r2Key, userId);
        throw err;
      }
      if (oldKey) await deleteR2KeySafe(rawEnv, oldKey, userId);

      syncBillingStorage();
      const signedUrl = await buildMaintProSignedMediaUrl(baseUrl, r2Key, userId, jwtSecret);
      return jsonResponse({ success: true, voiceNoteDataUrl: signedUrl }, 200, origin);
    }

    if (method === 'DELETE') {
      const oldKey = task.voice_note_r2_key;
      await db
        .prepare(
          `UPDATE mp_tasks SET voice_note_r2_key = NULL, voice_note_size_bytes = 0, voice_note_duration_sec = NULL, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(Date.now(), taskId, userId)
        .run();
      await deleteR2KeySafe(rawEnv, oldKey, userId);
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  const taskMatch = /^\/api\/maintpro\/tasks\/([^/]+)$/.exec(path);
  if (taskMatch && taskMatch[1] !== 'clear-day') {
    const taskId = safeDecodeSegment(taskMatch[1]);
    if (!taskId) return errorResponse('Identifiant OT invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db
        .prepare('SELECT * FROM mp_tasks WHERE id = ? AND user_id = ?')
        .bind(taskId, userId)
        .first();
      if (!existing) return errorResponse('Ordre de travail introuvable.', 404, origin);

      const parsed = await readJsonBodyLimited(request, 64 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextStatus = validateEnum(body.status ?? existing.status, TASK_STATUSES, existing.status);
      const nextPriority = validateEnum(body.priority ?? existing.priority, TASK_PRIORITIES, existing.priority);
      const nextMaintType = validateEnum(body.maintenanceType ?? existing.maintenance_type, MAINTENANCE_TYPES, existing.maintenance_type || 'CORRECTIF');
      const nextAssetId = cleanStr(body.assetId ?? existing.asset_id, 100) || 'custom';
      if (nextAssetId !== 'custom' && !(await verifyOwnedRef(db, 'mp_assets', nextAssetId, userId))) {
        return errorResponse('Équipement associé introuvable.', 400, origin);
      }

      let nextTechIdsJson = existing.technician_ids_json;
      if (body.technicianIds !== undefined) {
        const rawTechIds = Array.isArray(body.technicianIds)
          ? body.technicianIds.slice(0, 15).map((x: any) => cleanStr(x, 80)).filter(Boolean)
          : [];
        const ownedTechIds: string[] = [];
        for (const tid of rawTechIds) {
          if (await verifyOwnedRef(db, 'mp_team_members', tid, userId)) ownedTechIds.push(tid);
        }
        nextTechIdsJson = JSON.stringify(ownedTechIds);
      }
      const nextHseChecksJson =
        body.hseChecks !== undefined
          ? JSON.stringify(sanitizeHseChecks(body.hseChecks))
          : existing.hse_checks_json;

      const now = Date.now();
      const todayIso = new Date().toISOString().slice(0, 10);
      const isClosingNow =
        (nextStatus === 'RESOLUE' || nextStatus === 'CLOTUREE') &&
        existing.status !== 'RESOLUE' &&
        existing.status !== 'CLOTUREE';
      const isReopeningNow =
        nextStatus !== 'RESOLUE' &&
        nextStatus !== 'CLOTUREE' &&
        (existing.status === 'RESOLUE' || existing.status === 'CLOTUREE');

      // Horodatage serveur fiable (ne fait pas confiance à une date falsifiée du client)
      const completedDate = isClosingNow ? todayIso : isReopeningNow ? null : existing.completed_date;
      const validatedBy = nextStatus === 'CLOTUREE' ? (existing.validated_by || actorName) : existing.validated_by;
      const validatedAt = nextStatus === 'CLOTUREE' ? (existing.validated_at || now) : existing.validated_at;

      await db
        .prepare(
          `UPDATE mp_tasks SET
            asset_id = ?, asset_name = ?, maintenance_type = ?, scheduled_date = ?, due_date = ?, completed_date = ?,
            title = ?, description = ?, symptom = ?, root_cause = ?, resolution_notes = ?,
            priority = ?, status = ?, technician_ids_json = ?,
            hse_checks_json = ?, timer_running = ?, timer_started_at = ?, elapsed_seconds = ?,
            downtime_minutes = ?, estimated_cost_fcfa = ?, labor_cost_fcfa = ?, parts_cost_fcfa = ?,
            validated_by = ?, validated_at = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          nextAssetId,
          cleanStr(body.assetName ?? existing.asset_name, 160) || existing.asset_name,
          nextMaintType,
          sanitizeIsoDate(body.scheduledDate, existing.scheduled_date),
          sanitizeIsoDate(body.dueDate, existing.due_date),
          completedDate,
          cleanStr(body.title ?? existing.title, 200) || existing.title,
          cleanStr(body.description ?? existing.description, 2000),
          cleanStr(body.symptom ?? existing.symptom, 500),
          cleanStr(body.rootCause ?? existing.root_cause, 500),
          cleanStr(body.resolutionNotes ?? existing.resolution_notes, 1500),
          nextPriority,
          nextStatus,
          nextTechIdsJson,
          nextHseChecksJson,
          body.timerRunning !== undefined ? (body.timerRunning ? 1 : 0) : existing.timer_running,
          body.timerRunning === true ? now : body.timerRunning === false ? null : existing.timer_started_at,
          body.elapsedSeconds !== undefined ? Math.round(clampNum(body.elapsedSeconds, 0, 8_640_000, 0)) : existing.elapsed_seconds,
          body.downtimeMinutes !== undefined ? Math.round(clampNum(body.downtimeMinutes, 0, 525_600, 0)) : existing.downtime_minutes,
          body.estimatedCostFcfa !== undefined ? clampNum(body.estimatedCostFcfa, 0, 10_000_000_000, 0) : existing.estimated_cost_fcfa,
          body.laborCostFcfa !== undefined ? clampNum(body.laborCostFcfa, 0, 10_000_000_000, 0) : (existing.labor_cost_fcfa || 0),
          body.partsCostFcfa !== undefined ? clampNum(body.partsCostFcfa, 0, 10_000_000_000, 0) : (existing.parts_cost_fcfa || 0),
          validatedBy,
          validatedAt,
          now,
          taskId,
          userId
        )
        .run();

      // Si résolue/clôturée et plus aucune panne ouverte sur cette machine, remettre la machine EN_MARCHE
      if ((nextStatus === 'RESOLUE' || nextStatus === 'CLOTUREE') && nextAssetId !== 'custom') {
        const openCount: any = await db
          .prepare("SELECT COUNT(*) as cnt FROM mp_tasks WHERE user_id = ? AND asset_id = ? AND status NOT IN ('RESOLUE', 'CLOTUREE', 'ANNULEE')")
          .bind(userId, nextAssetId)
          .first();
        if (Number(openCount?.cnt || 0) === 0) {
          await db
            .prepare(
              "UPDATE mp_assets SET status = 'EN_MARCHE', last_maintenance_date = ?, updated_at = ? WHERE id = ? AND user_id = ?"
            )
            .bind(todayIso, now, nextAssetId, userId)
            .run();
        }
      }

      if (nextStatus !== existing.status) {
        await logMaintProAudit(db, {
          userId,
          workshopId,
          actorName,
          action: 'WO_STATUS_CHANGED',
          entityType: 'task',
          entityId: taskId,
          summary: `${existing.work_order_number || existing.title} : ${existing.status} → ${nextStatus}`,
        });
      }

      syncBillingStorage();
      return jsonResponse({ success: true, completedDate, validatedBy }, 200, origin);
    }

    if (method === 'DELETE') {
      const existing: any = await db
        .prepare('SELECT title, work_order_number, voice_note_r2_key FROM mp_tasks WHERE id = ? AND user_id = ?')
        .bind(taskId, userId)
        .first();
      if (existing) {
        const photos = await db
          .prepare('SELECT r2_key FROM mp_task_photos WHERE task_id = ? AND user_id = ?')
          .bind(taskId, userId)
          .all();
        await db.prepare('DELETE FROM mp_tasks WHERE id = ? AND user_id = ?').bind(taskId, userId).run();
        for (const p of photos.results || []) {
          await deleteR2KeySafe(rawEnv, p.r2_key, userId);
        }
        await deleteR2KeySafe(rawEnv, existing.voice_note_r2_key, userId);
        await logMaintProAudit(db, {
          userId,
          workshopId,
          actorName,
          action: 'WO_DELETED',
          entityType: 'task',
          entityId: taskId,
          summary: `OT supprimé : ${existing.work_order_number || existing.title}`,
        });
        syncBillingStorage();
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

    if (body.assetId && !(await verifyOwnedRef(db, 'mp_assets', cleanStr(body.assetId, 100), userId))) {
      return errorResponse('Équipement référencé introuvable.', 400, origin);
    }
    if (body.taskId && !(await verifyOwnedRef(db, 'mp_tasks', cleanStr(body.taskId, 100), userId))) {
      return errorResponse('OT référencé introuvable.', 400, origin);
    }

    const { photoDataUrl: _omitPhoto, signatureDataUrl: _omitSig, ...metaBody } = body;
    const metaBytes = estimateJsonBytes(metaBody);

    let photoR2Key: string | null = null;
    let photoSize = 0;

    if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
      const decoded = decodeBase64DataUrlSafe(body.photoDataUrl, MAX_IMAGE_BYTES);
      if (!decoded) return errorResponse('Photo du bon invalide ou > 1.5 Mo.', 400, origin);
      const valid = validateImageBytesStrict(decoded.bytes);
      if (!valid.ok) return errorResponse(valid.reason || 'Format photo non autorisé.', 400, origin);
      const quotaErr = await enforceQuota(decoded.bytes.byteLength + metaBytes);
      if (quotaErr) return quotaErr;
      if (!bucket) return errorResponse('Espace de stockage temporairement indisponible pour la photo du bon.', 503, origin);
      photoR2Key = `maintpro/${userId}/vouchers/${id}_paper.${valid.ext}`;
      await bucket.put(photoR2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });
      photoSize = decoded.bytes.byteLength;
    } else {
      const quotaErr = await enforceQuota(metaBytes);
      if (quotaErr) return quotaErr;
    }

    const countRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_vouchers WHERE user_id = ?').bind(userId).first();
    const number =
      cleanStr(body.number, 50) ||
      `BON-${new Date().getFullYear()}-${String(Number(countRow?.cnt || 0) + 1).padStart(4, '0')}`;

    const lines = Array.isArray(body.lines) ? body.lines.slice(0, 60) : [];
    const batchStmts = [
      db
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
          number,
          validateEnum(body.mode, VOUCHER_MODES, 'PHOTO_PAPIER'),
          sanitizeIsoDate(body.date),
          body.assetId ? cleanStr(body.assetId, 100) : null,
          cleanStr(body.assetName, 160),
          body.taskId ? cleanStr(body.taskId, 100) : null,
          cleanStr(body.operatorName, 120),
          cleanStr(body.technicianName, 120),
          cleanStr(body.caisseRecipient || 'Caisse / Magasin Pièces', 120),
          validateEnum(body.step, VOUCHER_STEPS, 'RECU'),
          photoR2Key,
          photoSize,
          body.photoEnhanced ? 1 : 0,
          cleanStr(body.notes, 1000),
          now,
          now
        ),
    ];

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const designation = cleanStr(ln?.designation, 180);
      if (!designation) continue;
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO mp_voucher_lines (id, user_id, voucher_id, ref, designation, quantity, unit_price_fcfa, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            generateId('vl'),
            userId,
            id,
            cleanStr(ln?.ref, 60),
            designation,
            clampNum(ln?.quantity, 0.01, 100_000, 1),
            clampNum(ln?.unitPriceFcfa, 0, 10_000_000_000, 0),
            i
          )
      );
    }

    try {
      await db.batch(batchStmts);
    } catch (err) {
      if (photoR2Key) await deleteR2KeySafe(rawEnv, photoR2Key, userId);
      throw err;
    }

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'VOUCHER_CREATED',
      entityType: 'voucher',
      entityId: id,
      summary: `Bon ${number} enregistré (${cleanStr(body.assetName, 80)})`,
    });
    syncBillingStorage();
    const photoSignedUrl = await buildMaintProSignedMediaUrl(baseUrl, photoR2Key, userId, jwtSecret);
    return jsonResponse({ success: true, id, number, photoDataUrl: photoSignedUrl }, 201, origin);
  }

  const voucherMatch = /^\/api\/maintpro\/vouchers\/([^/]+)$/.exec(path);
  if (voucherMatch) {
    const voucherId = safeDecodeSegment(voucherMatch[1]);
    if (!voucherId) return errorResponse('Identifiant bon invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db
        .prepare('SELECT * FROM mp_vouchers WHERE id = ? AND user_id = ?')
        .bind(voucherId, userId)
        .first();
      if (!existing) return errorResponse('Bon introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const bucket = getPrimaryBucket(rawEnv);
      const oldSigKey = existing.signature_r2_key;
      let sigR2Key = oldSigKey;
      let sigSize = Number(existing.signature_size_bytes || 0);
      let wroteNewSigKey: string | null = null;

      if (typeof body.signatureDataUrl === 'string' && body.signatureDataUrl.startsWith('data:image/')) {
        const decoded = decodeBase64DataUrlSafe(body.signatureDataUrl, MAX_IMAGE_BYTES);
        if (!decoded) return errorResponse('Signature invalide.', 400, origin);
        const valid = validateImageBytesStrict(decoded.bytes);
        if (!valid.ok) return errorResponse(valid.reason || 'Format signature invalide.', 400, origin);
        const quotaErr = await enforceQuota(decoded.bytes.byteLength + 256);
        if (quotaErr) return quotaErr;
        if (!bucket) return errorResponse('Espace de stockage temporairement indisponible pour la signature.', 503, origin);
        sigR2Key = `maintpro/${userId}/vouchers/${voucherId}_sig_${Date.now()}.${valid.ext}`;
        await bucket.put(sigR2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });
        wroteNewSigKey = sigR2Key;
        sigSize = decoded.bytes.byteLength;
      } else {
        const quotaErr = await enforceQuota(estimateJsonBytes(body));
        if (quotaErr) return quotaErr;
      }

      const nextStep = validateEnum(body.step ?? existing.step, VOUCHER_STEPS, existing.step);
      const nowIso = new Date().toISOString();
      // Horodatage serveur non falsifiable lors des transitions d'étape
      const signedAt = nextStep === 'SIGNE' && !existing.signed_at ? nowIso : existing.signed_at;
      const depositedAt = nextStep === 'DEPOSE_CAISSE' && !existing.deposited_at ? nowIso : existing.deposited_at;
      const retrievedAt = nextStep === 'PIECES_RECUPEREES' && !existing.retrieved_at ? nowIso : existing.retrieved_at;

      try {
        await db
          .prepare(
            `UPDATE mp_vouchers SET
              step = ?, signature_r2_key = ?, signature_size_bytes = ?,
              signed_at = ?, deposited_at = ?, retrieved_at = ?, notes = ?, updated_at = ?
             WHERE id = ? AND user_id = ?`
          )
          .bind(
            nextStep,
            sigR2Key,
            sigSize,
            signedAt,
            depositedAt,
            retrievedAt,
            body.notes !== undefined ? cleanStr(body.notes, 1000) : existing.notes,
            Date.now(),
            voucherId,
            userId
          )
          .run();
      } catch (err) {
        if (wroteNewSigKey) await deleteR2KeySafe(rawEnv, wroteNewSigKey, userId);
        throw err;
      }
      if (wroteNewSigKey && oldSigKey) {
        await deleteR2KeySafe(rawEnv, oldSigKey, userId);
      }

      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'VOUCHER_STEP_UPDATED',
        entityType: 'voucher',
        entityId: voucherId,
        summary: `Bon ${existing.number} → étape ${nextStep}`,
      });
      syncBillingStorage();
      const signatureSignedUrl = await buildMaintProSignedMediaUrl(baseUrl, sigR2Key, userId, jwtSecret);
      return jsonResponse({ success: true, signatureDataUrl: signatureSignedUrl, signedAt, depositedAt, retrievedAt }, 200, origin);
    }

    if (method === 'DELETE') {
      const existing: any = await db
        .prepare('SELECT number, photo_r2_key, signature_r2_key FROM mp_vouchers WHERE id = ? AND user_id = ?')
        .bind(voucherId, userId)
        .first();
      if (existing) {
        await db.prepare('DELETE FROM mp_vouchers WHERE id = ? AND user_id = ?').bind(voucherId, userId).run();
        await deleteR2KeySafe(rawEnv, existing.photo_r2_key, userId);
        await deleteR2KeySafe(rawEnv, existing.signature_r2_key, userId);
        await logMaintProAudit(db, {
          userId,
          workshopId,
          actorName,
          action: 'VOUCHER_DELETED',
          entityType: 'voucher',
          entityId: voucherId,
          summary: `Bon supprimé : ${existing.number}`,
        });
        syncBillingStorage();
      }
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // H. PIÈCES MANQUANTES (/api/maintpro/missing-parts)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/missing-parts' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const name = cleanStr(body.name, 160);
    if (!name) return errorResponse('Nom de pièce requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    if (body.assetId && !(await verifyOwnedRef(db, 'mp_assets', cleanStr(body.assetId, 100), userId))) {
      return errorResponse('Équipement référencé introuvable.', 400, origin);
    }
    if (body.taskId && !(await verifyOwnedRef(db, 'mp_tasks', cleanStr(body.taskId, 100), userId))) {
      return errorResponse('OT référencé introuvable.', 400, origin);
    }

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
        body.assetId ? cleanStr(body.assetId, 100) : null,
        cleanStr(body.assetName, 160),
        body.taskId ? cleanStr(body.taskId, 100) : null,
        name,
        cleanStr(body.reference, 80),
        clampNum(body.quantity, 0.01, 100_000, 1),
        clampNum(body.unitCostFcfa, 0, 10_000_000_000, 0),
        validateEnum(body.urgency, TASK_PRIORITIES, 'HAUTE'),
        validateEnum(body.status, MISSING_PART_STATUSES, 'A_ACHETER'),
        sanitizeIsoDate(body.requestedDate),
        cleanStr(body.supplier, 140),
        now,
        now
      )
      .run();

    syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const missingMatch = /^\/api\/maintpro\/missing-parts\/([^/]+)$/.exec(path);
  if (missingMatch) {
    const partId = safeDecodeSegment(missingMatch[1]);
    if (!partId) return errorResponse('Identifiant pièce invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db
        .prepare('SELECT * FROM mp_missing_parts WHERE id = ? AND user_id = ?')
        .bind(partId, userId)
        .first();
      if (!existing) return errorResponse('Pièce introuvable.', 404, origin);

      const body = (await request.json().catch(() => ({}))) as any;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextStatus = validateEnum(body.status ?? existing.status, MISSING_PART_STATUSES, existing.status);
      const receivedDate =
        (nextStatus === 'RECUE' || nextStatus === 'MONTEE') && !existing.received_date
          ? new Date().toISOString().slice(0, 10)
          : existing.received_date;

      await db
        .prepare(
          `UPDATE mp_missing_parts SET status = ?, received_date = ?, supplier = ?, updated_at = ? WHERE id = ? AND user_id = ?`
        )
        .bind(
          nextStatus,
          receivedDate,
          body.supplier !== undefined ? cleanStr(body.supplier, 140) : existing.supplier,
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

      syncBillingStorage();
      return jsonResponse({ success: true, receivedDate }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_missing_parts WHERE id = ? AND user_id = ?').bind(partId, userId).run();
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // I. STOCK ATELIER TRANSACTIONNEL (/api/maintpro/stock-parts)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/stock-parts' && method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 32 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const name = cleanStr(body.name, 160);
    if (!name) return errorResponse('Désignation requise.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const siteId = body.siteId ? cleanStr(body.siteId, 100) : null;
    const supplierId = body.supplierId ? cleanStr(body.supplierId, 100) : null;
    if (siteId && !(await verifyOwnedRef(db, 'mp_sites', siteId, userId))) {
      return errorResponse('Site associé introuvable.', 400, origin);
    }
    if (supplierId && !(await verifyOwnedRef(db, 'mp_suppliers', supplierId, userId))) {
      return errorResponse('Fournisseur associé introuvable.', 400, origin);
    }

    const id = generateId('stk');
    const now = Date.now();
    const countRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_stock_parts WHERE user_id = ?').bind(userId).first();
    const reference =
      cleanStr(body.reference, 60).toUpperCase() ||
      `STK-${String(Number(countRow?.cnt || 0) + 1).padStart(4, '0')}`;
    const initQty = clampNum(body.quantity, 0, 1_000_000, 0);
    const unitCost = clampNum(body.unitCostFcfa, 0, 10_000_000_000, 0);

    const stmts = [
      db
        .prepare(
          `INSERT INTO mp_stock_parts (
            id, user_id, workshop_id, reference, name, category, quantity, min_quantity,
            unit_cost_fcfa, location, site_id, supplier_id, unit, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          userId,
          workshopId,
          reference,
          name,
          cleanStr(body.category || 'Mécanique', 80),
          initQty,
          clampNum(body.minQuantity, 0, 1_000_000, 1),
          unitCost,
          cleanStr(body.location, 120),
          siteId,
          supplierId,
          cleanStr(body.unit || 'unité', 30),
          now,
          now
        ),
    ];

    if (initQty > 0) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO mp_stock_movements (
              id, user_id, workshop_id, stock_part_id, part_name, part_reference,
              movement_type, delta, quantity_after, unit_cost_fcfa, technician_name, reason, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'ENTREE_INITIALE', ?, ?, ?, ?, 'Création référence stock', ?)`
          )
          .bind(generateId('mvt'), userId, workshopId, id, name, reference, initQty, initQty, unitCost, actorName, now)
      );
    }

    await db.batch(stmts);
    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'STOCK_PART_CREATED',
      entityType: 'stock',
      entityId: id,
      summary: `Article stock créé : ${reference} — ${name} (qté ${initQty})`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id, reference }, 201, origin);
  }

  const stockMatch = /^\/api\/maintpro\/stock-parts\/([^/]+)$/.exec(path);
  if (stockMatch) {
    const stockId = safeDecodeSegment(stockMatch[1]);
    if (!stockId) return errorResponse('Identifiant article invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db
        .prepare('SELECT * FROM mp_stock_parts WHERE id = ? AND user_id = ?')
        .bind(stockId, userId)
        .first();
      if (!existing) return errorResponse('Article introuvable.', 404, origin);

      const parsed = await readJsonBodyLimited(request, 32 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;
      const now = Date.now();

      // 1) Ajustement atomique SQL de quantité (anti-race condition + pas de sortie fictive) + journal mp_stock_movements
      if (typeof body.delta === 'number' && Number.isFinite(body.delta) && body.delta !== 0) {
        const delta = Math.round(clampNum(body.delta, -100_000, 100_000, 0) * 100) / 100;
        if (delta < 0) {
          const absOut = Math.abs(delta);
          const upd = await db
            .prepare(
              'UPDATE mp_stock_parts SET quantity = quantity - ?, updated_at = ? WHERE id = ? AND user_id = ? AND quantity >= ?'
            )
            .bind(absOut, now, stockId, userId, absOut)
            .run();
          if (!upd?.meta?.changes) {
            return errorResponse(`Stock insuffisant pour retirer ${absOut} unité(s).`, 409, origin);
          }
        } else {
          const upd = await db
            .prepare(
              'UPDATE mp_stock_parts SET quantity = quantity + ?, updated_at = ? WHERE id = ? AND user_id = ? AND quantity + ? <= 1000000'
            )
            .bind(delta, now, stockId, userId, delta)
            .run();
          if (!upd?.meta?.changes) {
            return errorResponse('Quantité maximale en stock dépassée (1 000 000).', 400, origin);
          }
        }
        const afterRow: any = await db
          .prepare('SELECT quantity FROM mp_stock_parts WHERE id = ? AND user_id = ?')
          .bind(stockId, userId)
          .first();
        const nextQty = Number(afterRow?.quantity ?? 0);

        await db
          .prepare(
            `INSERT INTO mp_stock_movements (
              id, user_id, workshop_id, stock_part_id, part_name, part_reference,
              movement_type, delta, quantity_after, unit_cost_fcfa, technician_name, reason, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            generateId('mvt'),
            userId,
            workshopId,
            stockId,
            existing.name,
            existing.reference,
            delta > 0 ? 'ENTREE' : 'SORTIE',
            delta,
            nextQty,
            Number(existing.unit_cost_fcfa || 0),
            cleanStr(body.technicianName || actorName, 120),
            cleanStr(body.reason || (delta > 0 ? 'Réapprovisionnement' : 'Sortie magasin'), 200),
            now
          )
          .run();

        syncBillingStorage();
        return jsonResponse({ success: true, quantity: nextQty }, 200, origin);
      }

      // 2) Édition complète des métadonnées et/ou inventaire direct (avec vérification références multi-tenant)
      const nextSiteId = body.siteId !== undefined ? (body.siteId ? cleanStr(body.siteId, 100) : null) : existing.site_id;
      const nextSupplierId = body.supplierId !== undefined ? (body.supplierId ? cleanStr(body.supplierId, 100) : null) : existing.supplier_id;
      if (nextSiteId && !(await verifyOwnedRef(db, 'mp_sites', nextSiteId, userId))) {
        return errorResponse('Site associé introuvable.', 400, origin);
      }
      if (nextSupplierId && !(await verifyOwnedRef(db, 'mp_suppliers', nextSupplierId, userId))) {
        return errorResponse('Fournisseur associé introuvable.', 400, origin);
      }

      const nextQty =
        body.quantity !== undefined
          ? clampNum(body.quantity, 0, 1_000_000, Number(existing.quantity || 0))
          : Number(existing.quantity || 0);
      const deltaInv = nextQty - Number(existing.quantity || 0);

      await db
        .prepare(
          `UPDATE mp_stock_parts SET
            reference = ?, name = ?, category = ?, quantity = ?, min_quantity = ?,
            unit_cost_fcfa = ?, location = ?, site_id = ?, supplier_id = ?, unit = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.reference ?? existing.reference, 60).toUpperCase() || existing.reference,
          cleanStr(body.name ?? existing.name, 160) || existing.name,
          cleanStr(body.category ?? existing.category, 80),
          nextQty,
          clampNum(body.minQuantity ?? existing.min_quantity, 0, 1_000_000, 1),
          clampNum(body.unitCostFcfa ?? existing.unit_cost_fcfa, 0, 10_000_000_000, 0),
          cleanStr(body.location ?? existing.location, 120),
          nextSiteId,
          nextSupplierId,
          cleanStr(body.unit ?? existing.unit ?? 'unité', 30),
          now,
          stockId,
          userId
        )
        .run();

      if (deltaInv !== 0) {
        await db
          .prepare(
            `INSERT INTO mp_stock_movements (
              id, user_id, workshop_id, stock_part_id, part_name, part_reference,
              movement_type, delta, quantity_after, unit_cost_fcfa, technician_name, reason, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'INVENTAIRE', ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            generateId('mvt'),
            userId,
            workshopId,
            stockId,
            cleanStr(body.name ?? existing.name, 160),
            cleanStr(body.reference ?? existing.reference, 60).toUpperCase(),
            deltaInv,
            nextQty,
            clampNum(body.unitCostFcfa ?? existing.unit_cost_fcfa, 0, 10_000_000_000, 0),
            actorName,
            cleanStr(body.reason || 'Ajustement inventaire', 200),
            now
          )
          .run();
      }

      syncBillingStorage();
      return jsonResponse({ success: true, quantity: nextQty }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_stock_parts WHERE id = ? AND user_id = ?').bind(stockId, userId).run();
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'STOCK_PART_DELETED',
        entityType: 'stock',
        entityId: stockId,
        summary: `Article stock supprimé (${stockId})`,
      });
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // J. DEVIS & FACTURES AVEC VERROUILLAGE COMPTABLE + BATCH ATOMIQUE (/api/maintpro/billing)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/billing' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const clientOrService = cleanStr(body.clientOrService, 160);
    const subject = cleanStr(body.subject, 200);
    if (!clientOrService || !subject) {
      return errorResponse('Destinataire et objet requis.', 400, origin);
    }
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('bil');
    const now = Date.now();
    const docType = validateEnum(body.type, BILLING_TYPES, 'DEVIS');
    const docStatus = validateEnum(body.status, BILLING_STATUSES, 'BROUILLON');
    const countRow: any = await db
      .prepare('SELECT COUNT(*) as cnt FROM mp_billing_docs WHERE user_id = ? AND type = ?')
      .bind(userId, docType)
      .first();
    const prefix = docType === 'FACTURE' ? 'FAC' : 'DEV';
    const number =
      cleanStr(body.number, 50) ||
      `${prefix}-${new Date().getFullYear()}-${String(Number(countRow?.cnt || 0) + 1).padStart(4, '0')}`;

    const lines = Array.isArray(body.lines) ? body.lines.slice(0, 80) : [];
    const batchStmts = [
      db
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
          number,
          docType,
          docStatus,
          sanitizeIsoDate(body.date),
          body.validUntil ? sanitizeIsoDate(body.validUntil, '') || null : null,
          clientOrService,
          cleanStr(body.contactPhone, 60),
          cleanStr(body.assetName, 160),
          subject,
          body.applyVat ? 1 : 0,
          clampNum(body.vatRate, 0, 50, 18),
          cleanStr(body.notes, 1500),
          now,
          now
        ),
    ];

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const desc = cleanStr(ln?.description, 220);
      if (!desc) continue;
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO mp_billing_lines (id, user_id, billing_doc_id, description, kind, quantity, unit_price_fcfa, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            generateId('bl'),
            userId,
            id,
            desc,
            validateEnum(ln?.kind, BILLING_LINE_KINDS, 'PIECE'),
            clampNum(ln?.quantity, 0.01, 100_000, 1),
            clampNum(ln?.unitPriceFcfa, 0, 10_000_000_000, 0),
            i
          )
      );
    }

    await db.batch(batchStmts);
    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'BILLING_DOC_CREATED',
      entityType: 'billing',
      entityId: id,
      summary: `${docType} ${number} créé pour ${clientOrService}`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id, number }, 201, origin);
  }

  const billingMatch = /^\/api\/maintpro\/billing\/([^/]+)$/.exec(path);
  if (billingMatch) {
    const docId = safeDecodeSegment(billingMatch[1]);
    if (!docId) return errorResponse('Identifiant document invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db
        .prepare('SELECT * FROM mp_billing_docs WHERE id = ? AND user_id = ?')
        .bind(docId, userId)
        .first();
      if (!existing) return errorResponse('Document introuvable.', 404, origin);

      const parsed = await readJsonBodyLimited(request, 128 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const lockCheck = checkBillingDocMutationAllowed(existing.status, 'UPDATE', body);
      if (!lockCheck.ok) {
        return errorResponse(lockCheck.reason || 'Document verrouillé.', 409, origin);
      }

      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextStatus = validateEnum(body.status ?? existing.status, BILLING_STATUSES, existing.status);

      // Si déjà VALIDE : requête SQL restreinte atomique (seule transition VALIDE -> PAYE ou notes)
      if (String(existing.status).toUpperCase() === 'VALIDE') {
        const upd = await db
          .prepare(
            `UPDATE mp_billing_docs SET status = ?, notes = ?, updated_at = ?
             WHERE id = ? AND user_id = ? AND status = 'VALIDE'`
          )
          .bind(nextStatus, cleanStr(body.notes ?? existing.notes, 1500), Date.now(), docId, userId)
          .run();
        if (!upd?.meta?.changes) {
          return errorResponse('Conflit de verrouillage comptable : rechargez le document.', 409, origin);
        }
      } else {
        // Optimistic lock sur le statut SQL (anti-TOCTOU contre transition concurrente vers PAYE/VALIDE)
        const docUpd = await db
          .prepare(
            `UPDATE mp_billing_docs SET
              type = ?, status = ?, date = ?, valid_until = ?, client_or_service = ?,
              contact_phone = ?, asset_name = ?, subject = ?, apply_vat = ?, vat_rate = ?, notes = ?, updated_at = ?
             WHERE id = ? AND user_id = ? AND status = ?`
          )
          .bind(
            validateEnum(body.type ?? existing.type, BILLING_TYPES, existing.type),
            nextStatus,
            sanitizeIsoDate(body.date, existing.date),
            body.validUntil !== undefined ? (body.validUntil ? sanitizeIsoDate(body.validUntil, '') || null : null) : existing.valid_until,
            cleanStr(body.clientOrService ?? existing.client_or_service, 160) || existing.client_or_service,
            cleanStr(body.contactPhone ?? existing.contact_phone, 60),
            cleanStr(body.assetName ?? existing.asset_name, 160),
            cleanStr(body.subject ?? existing.subject, 200) || existing.subject,
            body.applyVat !== undefined ? (body.applyVat ? 1 : 0) : existing.apply_vat,
            clampNum(body.vatRate ?? existing.vat_rate, 0, 50, 18),
            cleanStr(body.notes ?? existing.notes, 1500),
            Date.now(),
            docId,
            userId,
            existing.status
          )
          .run();
        if (!docUpd?.meta?.changes) {
          return errorResponse('Document verrouillé ou modifié simultanément.', 409, origin);
        }

        if (Array.isArray(body.lines)) {
          const lineStmts: any[] = [
            db.prepare('DELETE FROM mp_billing_lines WHERE billing_doc_id = ? AND user_id = ?').bind(docId, userId),
          ];
          const lines = body.lines.slice(0, 80);
          for (let i = 0; i < lines.length; i++) {
            const ln = lines[i];
            const desc = cleanStr(ln?.description, 220);
            if (!desc) continue;
            const rawQty = Number(ln?.quantity);
            const qty = Number.isFinite(rawQty) && rawQty > 0 ? Math.min(100_000, rawQty) : 1;
            const unitPrice = clampNum(ln?.unitPriceFcfa, 0, 100_000_000, 0);
            lineStmts.push(
              db
                .prepare(
                  `INSERT INTO mp_billing_lines (id, user_id, billing_doc_id, description, kind, quantity, unit_price_fcfa, sort_order)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
                )
                .bind(
                  generateId('bl'),
                  userId,
                  docId,
                  desc,
                  validateEnum(ln?.kind, BILLING_LINE_KINDS, 'PIECE'),
                  qty,
                  unitPrice,
                  i
                )
            );
          }
          await db.batch(lineStmts);
        }
      }

      if (nextStatus !== existing.status) {
        await logMaintProAudit(db, {
          userId,
          workshopId,
          actorName,
          action: 'BILLING_STATUS_CHANGED',
          entityType: 'billing',
          entityId: docId,
          summary: `${existing.number} : ${existing.status} → ${nextStatus}`,
        });
      }
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      const existing: any = await db
        .prepare('SELECT number, status FROM mp_billing_docs WHERE id = ? AND user_id = ?')
        .bind(docId, userId)
        .first();
      if (!existing) return jsonResponse({ success: true }, 200, origin);

      const lockCheck = checkBillingDocMutationAllowed(existing.status, 'DELETE');
      if (!lockCheck.ok) {
        return errorResponse(lockCheck.reason || 'Document verrouillé.', 409, origin);
      }

      const del = await db
        .prepare("DELETE FROM mp_billing_docs WHERE id = ? AND user_id = ? AND status NOT IN ('VALIDE', 'PAYE')")
        .bind(docId, userId)
        .run();
      if (!del?.meta?.changes) {
        return errorResponse('Suppression refusée : document verrouillé entre-temps.', 409, origin);
      }
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'BILLING_DOC_DELETED',
        entityType: 'billing',
        entityId: docId,
        summary: `Document supprimé : ${existing.number}`,
      });
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // K. ÉQUIPE MAINTENANCE, COMPÉTENCES & HABILITATIONS (/api/maintpro/team)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/team' && method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 32 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const name = cleanStr(body.name, 120);
    if (!name) return errorResponse('Nom du technicien requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const siteId = body.siteId ? cleanStr(body.siteId, 100) : null;
    if (siteId && !(await verifyOwnedRef(db, 'mp_sites', siteId, userId))) {
      return errorResponse('Site associé introuvable.', 400, origin);
    }

    const id = generateId('tech');
    const now = Date.now();
    const skills = Array.isArray(body.skills) ? body.skills.slice(0, 20).map((s: any) => cleanStr(s, 60)).filter(Boolean) : [];
    const certifications = Array.isArray(body.certifications)
      ? body.certifications
          .slice(0, 20)
          .map((c: any) => ({ name: cleanStr(c?.name, 100), expiresAt: sanitizeIsoDate(c?.expiresAt, '') }))
          .filter((c: any) => c.name)
      : [];

    await db
      .prepare(
        `INSERT INTO mp_team_members (
          id, user_id, workshop_id, name, specialty, phone, email, site_id,
          role, presence, hourly_rate_fcfa, skills_json, certifications_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        name,
        cleanStr(body.specialty || 'Maintenance générale', 100),
        cleanStr(body.phone, 60),
        cleanStr(body.email, 140),
        siteId,
        validateEnum(body.role, TEAM_ROLES, 'TECHNICIEN'),
        validateEnum(body.presence, TEAM_PRESENCES, 'PRESENT'),
        clampNum(body.hourlyRateFcfa, 0, 10_000_000, 0),
        JSON.stringify(skills),
        JSON.stringify(certifications),
        now,
        now
      )
      .run();

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'TEAM_MEMBER_CREATED',
      entityType: 'team',
      entityId: id,
      summary: `Technicien ajouté : ${name}`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const teamMatch = /^\/api\/maintpro\/team\/([^/]+)$/.exec(path);
  if (teamMatch) {
    const memberId = safeDecodeSegment(teamMatch[1]);
    if (!memberId) return errorResponse('Identifiant membre invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db
        .prepare('SELECT * FROM mp_team_members WHERE id = ? AND user_id = ?')
        .bind(memberId, userId)
        .first();
      if (!existing) return errorResponse('Membre introuvable.', 404, origin);

      const parsed = await readJsonBodyLimited(request, 32 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextSiteId = body.siteId !== undefined ? (body.siteId ? cleanStr(body.siteId, 100) : null) : existing.site_id;
      if (nextSiteId && !(await verifyOwnedRef(db, 'mp_sites', nextSiteId, userId))) {
        return errorResponse('Site associé introuvable.', 400, origin);
      }

      const skillsJson = Array.isArray(body.skills)
        ? JSON.stringify(body.skills.slice(0, 20).map((s: any) => cleanStr(s, 60)).filter(Boolean))
        : existing.skills_json || '[]';
      const certsJson = Array.isArray(body.certifications)
        ? JSON.stringify(
            body.certifications
              .slice(0, 20)
              .map((c: any) => ({ name: cleanStr(c?.name, 100), expiresAt: sanitizeIsoDate(c?.expiresAt, '') }))
              .filter((c: any) => c.name)
          )
        : existing.certifications_json || '[]';

      await db
        .prepare(
          `UPDATE mp_team_members SET
            name = ?, specialty = ?, phone = ?, email = ?, site_id = ?, role = ?, presence = ?,
            hourly_rate_fcfa = ?, skills_json = ?, certifications_json = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.name ?? existing.name, 120) || existing.name,
          cleanStr(body.specialty ?? existing.specialty, 100),
          cleanStr(body.phone ?? existing.phone, 60),
          cleanStr(body.email ?? existing.email, 140),
          nextSiteId,
          validateEnum(body.role ?? existing.role, TEAM_ROLES, existing.role),
          validateEnum(body.presence ?? existing.presence, TEAM_PRESENCES, existing.presence),
          clampNum(body.hourlyRateFcfa ?? existing.hourly_rate_fcfa, 0, 10_000_000, 0),
          skillsJson,
          certsJson,
          Date.now(),
          memberId,
          userId
        )
        .run();

      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_team_members WHERE id = ? AND user_id = ?').bind(memberId, userId).run();
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'TEAM_MEMBER_DELETED',
        entityType: 'team',
        entityId: memberId,
        summary: `Membre supprimé (${memberId})`,
      });
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // L. ROUTES CMMS ADDITIVES (Sites, DI, Préventif, Inspections, Fournisseurs, GED, 3D, Audit, KPIs, Lia IA)
  // --------------------------------------------------------------------------
  return handleMaintProCmmsRoutes(request, url, path, method, {
    db,
    rawEnv,
    origin,
    baseUrl,
    jwtSecret,
    userId,
    workshopId,
    actorName,
    jsonResponse,
    errorResponse,
    enforceQuota,
    syncBillingStorage,
    getPrimaryBucket: () => getPrimaryBucket(rawEnv),
    deleteR2KeySafe: (key) => deleteR2KeySafe(rawEnv, key, userId),
    generateId,
    estimateJsonBytes,
    safeJsonParse,
    verifyOwnedRef: (table, id) => verifyOwnedRef(db, table, id, userId),
  });
}
