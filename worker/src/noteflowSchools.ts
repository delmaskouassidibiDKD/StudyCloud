/**
 * ============================================================================
 * NOTEFLOW ÉTABLISSEMENTS — BACKEND CLOUDFLARE WORKER (D1 + R2)
 * ============================================================================
 * Architecture complète Professeur <-> Établissement Scolaire <-> Exports État :
 *  - Espaces École Officiels (`nf_school_spaces`) avec identité, logo R2,
 *    localisation, code établissement/ministère et année active.
 *  - Équipe administrative multi-rôles (`nf_school_members`) :
 *      • director  : contrôle total (équipe, suppression, codes, validation)
 *      • censor    : structure, professeurs, codes secrets, validation, exports
 *      • secretary : consultation, téléchargements et exports officiels
 *  - Structure hiérarchique (`nf_school_structure`) :
 *      Année -> Niveaux (6e, 5e...) -> Classes (6e A...) -> Périodes -> Matières
 *  - Annuaire professeurs (`nf_school_teachers`) :
 *      • Code secret personnel haché (PBKDF2-SHA256 salé + comparaison temps constant)
 *      • Anti-force brute (blocage 15 min après 5 essais erronés)
 *      • Lien sécurisé de dépôt (jeton 192 bits révocable & renouvelable)
 *  - Soumissions versionnées (`nf_grade_submissions`) :
 *      • Notes structurées JSON + pièces jointes R2 (PDF, Word, Excel)
 *      • Workflow de validation : submitted -> validated | needs_revision
 *      • Historique des révisions (v1, v2...) sans écrasement
 *  - Journal d'audit (`nf_submission_audit_logs`)
 *  - 100 % relié au quota stockage StudyCloud (`checkStorageQuota` + `recalculateUserStorage`)
 * ============================================================================
 */

import { evaluateUserBillingGuard } from './billingEmailAndPolicy';

export interface NoteFlowSchoolDeps {
  db: any;
  rawEnv: any;
  origin: string;
  jwtSecret: string;
  getAuthUser: (request: Request) => Promise<{ userId: string; email?: string; name?: string } | null>;
  corsHeaders: (origin: string) => Record<string, string>;
  jsonResponse: (data: any, status: number, origin: string) => Response;
  errorResponse: (message: string, status: number, origin: string, extra?: Record<string, any>) => Response;
  checkStorageQuota?: (
    userId: string,
    incomingBytes?: number
  ) => Promise<{ allowed: boolean; error?: string; remainingBytes?: number }>;
  recalculateUserStorage?: (userId: string) => Promise<any>;
}

const initializedNoteFlowDbs = new WeakSet<object>();
const MAX_LOGO_BYTES = 600 * 1024; // 600 Ko
const MAX_DOC_BYTES = 8 * 1024 * 1024; // 8 Mo par document joint
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 min
const SIGNED_MEDIA_TTL_SEC = 12 * 3600;
const DROP_SESSION_TTL_SEC = 2 * 3600;

type SchoolRole = 'director' | 'censor' | 'secretary';

// ============================================================================
// 1. INITIALISATION SCHÉMA D1 (IDEMPOTENTE)
// ============================================================================

export async function ensureNoteFlowSchoolTables(db: any): Promise<void> {
  if (!db || initializedNoteFlowDbs.has(db)) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS nf_school_spaces (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      school_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      short_name TEXT DEFAULT '',
      motto TEXT DEFAULT '',
      country TEXT DEFAULT '',
      city TEXT DEFAULT '',
      district TEXT DEFAULT '',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      ministry_code TEXT DEFAULT '',
      active_academic_year TEXT NOT NULL DEFAULT '2026 - 2027',
      grading_scale REAL NOT NULL DEFAULT 20,
      logo_r2_key TEXT DEFAULT NULL,
      logo_size_bytes INTEGER NOT NULL DEFAULT 0,
      brand_color TEXT NOT NULL DEFAULT '#00313d',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nf_schools_owner ON nf_school_spaces(owner_user_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_nf_schools_code ON nf_school_spaces(school_code)`,

    `CREATE TABLE IF NOT EXISTS nf_school_members (
      id TEXT PRIMARY KEY,
      school_space_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      member_email TEXT NOT NULL DEFAULT '',
      member_name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'secretary',
      status TEXT NOT NULL DEFAULT 'active',
      added_by_user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(school_space_id, user_id),
      FOREIGN KEY (school_space_id) REFERENCES nf_school_spaces(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nf_members_user ON nf_school_members(user_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_nf_members_school ON nf_school_members(school_space_id, status)`,

    `CREATE TABLE IF NOT EXISTS nf_school_structure (
      id TEXT PRIMARY KEY,
      school_space_id TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      kind TEXT NOT NULL,
      parent_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      code TEXT DEFAULT '',
      coefficient REAL DEFAULT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (school_space_id) REFERENCES nf_school_spaces(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nf_structure_school_year ON nf_school_structure(school_space_id, academic_year, kind, sort_order)`,

    `CREATE TABLE IF NOT EXISTS nf_school_teachers (
      id TEXT PRIMARY KEY,
      school_space_id TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      speciality TEXT DEFAULT '',
      assigned_classes_json TEXT NOT NULL DEFAULT '[]',
      assigned_subjects_json TEXT NOT NULL DEFAULT '[]',
      secret_code_hash TEXT NOT NULL,
      secret_code_salt TEXT NOT NULL,
      secret_code_hint TEXT NOT NULL DEFAULT '',
      drop_link_token TEXT NOT NULL UNIQUE,
      drop_link_active INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER DEFAULT NULL,
      linked_user_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (school_space_id) REFERENCES nf_school_spaces(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nf_teachers_school ON nf_school_teachers(school_space_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_nf_teachers_linked_user ON nf_school_teachers(linked_user_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_nf_teachers_token ON nf_school_teachers(drop_link_token)`,

    `CREATE TABLE IF NOT EXISTS nf_grade_submissions (
      id TEXT PRIMARY KEY,
      school_space_id TEXT NOT NULL,
      teacher_id TEXT NOT NULL,
      teacher_name TEXT NOT NULL DEFAULT '',
      sender_user_id TEXT DEFAULT NULL,
      academic_year TEXT NOT NULL,
      level_name TEXT NOT NULL DEFAULT '',
      class_id TEXT DEFAULT NULL,
      class_name TEXT NOT NULL,
      term_label TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      subject_coefficient REAL DEFAULT NULL,
      grading_scale REAL NOT NULL DEFAULT 20,
      submission_type TEXT NOT NULL DEFAULT 'subject',
      version INTEGER NOT NULL DEFAULT 1,
      structured_data_json TEXT NOT NULL DEFAULT '{}',
      pdf_r2_key TEXT DEFAULT NULL,
      pdf_size_bytes INTEGER NOT NULL DEFAULT 0,
      word_r2_key TEXT DEFAULT NULL,
      word_size_bytes INTEGER NOT NULL DEFAULT 0,
      excel_r2_key TEXT DEFAULT NULL,
      excel_size_bytes INTEGER NOT NULL DEFAULT 0,
      extra_file_name TEXT DEFAULT NULL,
      extra_r2_key TEXT DEFAULT NULL,
      extra_size_bytes INTEGER NOT NULL DEFAULT 0,
      teacher_note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'submitted',
      review_comment TEXT DEFAULT '',
      reviewed_by_user_id TEXT DEFAULT NULL,
      reviewed_by_name TEXT DEFAULT NULL,
      reviewed_at INTEGER DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (school_space_id) REFERENCES nf_school_spaces(id) ON DELETE CASCADE,
      FOREIGN KEY (teacher_id) REFERENCES nf_school_teachers(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nf_subs_school_tree ON nf_grade_submissions(school_space_id, academic_year, level_name, class_name, term_label, subject_name, version)`,
    `CREATE INDEX IF NOT EXISTS idx_nf_subs_sender ON nf_grade_submissions(sender_user_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_nf_subs_teacher ON nf_grade_submissions(teacher_id, created_at)`,

    `CREATE TABLE IF NOT EXISTS nf_submission_audit_logs (
      id TEXT PRIMARY KEY,
      school_space_id TEXT NOT NULL,
      actor_user_id TEXT DEFAULT NULL,
      actor_label TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_id TEXT DEFAULT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nf_audit_school ON nf_submission_audit_logs(school_space_id, created_at)`,

    `CREATE TABLE IF NOT EXISTS nf_official_export_packs (
      id TEXT PRIMARY KEY,
      school_space_id TEXT NOT NULL,
      created_by_user_id TEXT NOT NULL,
      created_by_name TEXT NOT NULL DEFAULT '',
      academic_year TEXT NOT NULL,
      term_label TEXT NOT NULL,
      title TEXT NOT NULL,
      validated_only INTEGER NOT NULL DEFAULT 1,
      selected_classes_json TEXT NOT NULL DEFAULT '[]',
      summary_json TEXT NOT NULL DEFAULT '{}',
      share_token TEXT NOT NULL UNIQUE,
      excel_r2_key TEXT DEFAULT NULL,
      excel_size_bytes INTEGER NOT NULL DEFAULT 0,
      excel_file_name TEXT DEFAULT NULL,
      pdf_r2_key TEXT DEFAULT NULL,
      pdf_size_bytes INTEGER NOT NULL DEFAULT 0,
      pdf_file_name TEXT DEFAULT NULL,
      word_r2_key TEXT DEFAULT NULL,
      word_size_bytes INTEGER NOT NULL DEFAULT 0,
      word_file_name TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      expires_at INTEGER DEFAULT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (school_space_id) REFERENCES nf_school_spaces(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nf_export_packs_school ON nf_official_export_packs(school_space_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_nf_export_packs_token ON nf_official_export_packs(share_token)`,

    `CREATE TABLE IF NOT EXISTS nf_secret_code_attempts (
      scope_key TEXT PRIMARY KEY,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER DEFAULT NULL,
      updated_at INTEGER NOT NULL
    )`,
  ];

  for (const sql of statements) {
    await db.prepare(sql).run();
  }

  // Migration idempotente : affectations précises { levelName, classId?, className, subjectName }
  await db
    .prepare(`ALTER TABLE nf_school_teachers ADD COLUMN assignments_json TEXT NOT NULL DEFAULT '[]'`)
    .run()
    .catch(() => {});

  initializedNoteFlowDbs.add(db);
}

// ============================================================================
// 2. HELPERS CRYPTO, VALIDATION BINAIRE & R2
// ============================================================================

function getPrimaryBucket(rawEnv: any): any {
  return rawEnv?.BUCKET || rawEnv?.MON_R2_STUDYCLOUD || rawEnv?.BUCKET_DOCUMENTS || null;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(byteCount: number): string {
  const arr = new Uint8Array(byteCount);
  crypto.getRandomValues(arr);
  return toHex(arr);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeSecretCodeInput(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function generateReadableSecretCode(): string {
  const digits = '23456789';
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(7);
  crypto.getRandomValues(buf);
  const part1 = Array.from(buf.slice(0, 4), (b) => digits[b % digits.length]).join('');
  const part2 = Array.from(buf.slice(4, 7), (b) => chars[b % chars.length]).join('');
  return `NF-${part1}-${part2}`;
}

export function generateSchoolCode(name: string): string {
  const clean = String(name || 'ECOLE')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(3, 'X');
  const buf = new Uint8Array(4);
  crypto.getRandomValues(buf);
  const digits = Array.from(buf, (b) => String(b % 10)).join('');
  return `SC-${clean}-${digits}`;
}

export async function hashSecretCode(plainCode: string, saltHex?: string): Promise<{ hash: string; salt: string; hint: string }> {
  const normalized = normalizeSecretCodeInput(plainCode);
  const salt = saltHex || randomHex(16);
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey('raw', enc.encode(normalized), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 60_000 },
    keyMat,
    256
  );
  const hash = toHex(new Uint8Array(derived));
  const hint = normalized.length >= 3 ? `•••${normalized.slice(-3)}` : '•••';
  return { hash, salt, hint };
}

export async function verifySecretCode(plainCode: string, salt: string, expectedHash: string): Promise<boolean> {
  if (!plainCode || !salt || !expectedHash) return false;
  const computed = await hashSecretCode(plainCode, salt);
  return constantTimeEqual(computed.hash, expectedHash);
}

async function hmacSignHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return toHex(new Uint8Array(sig));
}

async function createSignedMediaPath(r2Key: string | null | undefined, jwtSecret: string, fileName?: string): Promise<string | null> {
  if (!r2Key) return null;
  const exp = Math.floor(Date.now() / 1000) + SIGNED_MEDIA_TTL_SEC;
  const sig = await hmacSignHex(jwtSecret, `nf-media:${r2Key}:${exp}`);
  const params = new URLSearchParams({ key: r2Key, exp: String(exp), sig });
  if (fileName) params.set('name', fileName);
  return `/api/noteflow/media?${params.toString()}`;
}

async function createDropSessionToken(teacherId: string, schoolSpaceId: string, dropToken: string, jwtSecret: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + DROP_SESSION_TTL_SEC;
  const payload = `${teacherId}|${schoolSpaceId}|${dropToken}|${exp}`;
  const sig = await hmacSignHex(jwtSecret, `nf-drop-sess:${payload}`);
  return btoa(`${payload}|${sig}`);
}

async function verifyDropSessionToken(
  rawToken: string,
  expectedDropToken: string,
  jwtSecret: string
): Promise<{ teacherId: string; schoolSpaceId: string } | null> {
  try {
    const decoded = atob(String(rawToken || '').trim());
    const parts = decoded.split('|');
    if (parts.length !== 5) return null;
    const [teacherId, schoolSpaceId, dropToken, expStr, sig] = parts;
    if (dropToken !== expectedDropToken) return null;
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return null;
    const expectedSig = await hmacSignHex(jwtSecret, `nf-drop-sess:${teacherId}|${schoolSpaceId}|${dropToken}|${expStr}`);
    if (!constantTimeEqual(sig, expectedSig)) return null;
    return { teacherId, schoolSpaceId };
  } catch {
    return null;
  }
}

function decodeBase64ToBytes(rawInput: string): Uint8Array | null {
  if (!rawInput || typeof rawInput !== 'string') return null;
  try {
    const stripped = rawInput.includes(',') ? rawInput.split(',')[1] : rawInput;
    const cleaned = stripped.replace(/\s+/g, '');
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function isValidPdfBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

function isValidOfficeZipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05) && (bytes[3] === 0x04 || bytes[3] === 0x06);
}

const SAFE_NOTEFLOW_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const SAFE_NOTEFLOW_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function sanitizeSafeFileName(raw: string, fallback: string): string {
  const cleaned = String(raw || fallback)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .replace(/_+/g, '_')
    .slice(0, 96);
  return cleaned || fallback;
}

function ensureFileExtension(name: string, requiredExt: string): string {
  const cleanExt = requiredExt.replace(/^\.+/, '').toLowerCase();
  const base = sanitizeSafeFileName(name, `document.${cleanExt}`);
  if (base.toLowerCase().endsWith(`.${cleanExt}`)) return base;
  const stripped = base.replace(/\.[a-zA-Z0-9]{1,8}$/, '');
  return `${stripped || 'document'}.${cleanExt}`.slice(0, 96);
}

async function checkScopedSecretRateLimit(db: any, scopeKey: string, now: number): Promise<{ locked: boolean; waitMins: number }> {
  try {
    const row: any = await db
      .prepare(`SELECT failed_attempts, locked_until FROM nf_secret_code_attempts WHERE scope_key = ? LIMIT 1`)
      .bind(scopeKey)
      .first();
    if (row?.locked_until && Number(row.locked_until) > now) {
      return { locked: true, waitMins: Math.max(1, Math.ceil((Number(row.locked_until) - now) / 60_000)) };
    }
  } catch {}
  return { locked: false, waitMins: 0 };
}

async function recordScopedSecretFailure(db: any, scopeKey: string, now: number): Promise<void> {
  try {
    const row: any = await db
      .prepare(`SELECT failed_attempts, locked_until FROM nf_secret_code_attempts WHERE scope_key = ? LIMIT 1`)
      .bind(scopeKey)
      .first();
    const prev = row && (!row.locked_until || Number(row.locked_until) <= now) ? Number(row.failed_attempts || 0) : 0;
    const next = prev + 1;
    const lockUntil = next >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : null;
    await db
      .prepare(
        `INSERT INTO nf_secret_code_attempts (scope_key, failed_attempts, locked_until, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_key) DO UPDATE SET failed_attempts = excluded.failed_attempts, locked_until = excluded.locked_until, updated_at = excluded.updated_at`
      )
      .bind(scopeKey, next, lockUntil, now)
      .run();
  } catch {}
}

async function clearScopedSecretFailures(db: any, scopeKey: string): Promise<void> {
  try {
    await db.prepare(`DELETE FROM nf_secret_code_attempts WHERE scope_key = ?`).bind(scopeKey).run();
  } catch {}
}

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 80);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 80);
    } catch {}
  }
  return [];
}

interface TeacherAssignmentRow {
  levelName: string;
  classId?: string;
  className: string;
  subjectName: string;
}

function parseTeacherAssignments(raw: unknown): TeacherAssignmentRow[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {}
  }
  const seen = new Set<string>();
  const out: TeacherAssignmentRow[] = [];
  for (const item of list.slice(0, 180)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const levelName = String(obj.levelName || obj.level || '').trim().slice(0, 90);
    const className = String(obj.className || obj.class || '').trim().slice(0, 90);
    const subjectName = String(obj.subjectName || obj.subject || '').trim().slice(0, 90);
    const classId = obj.classId ? String(obj.classId).trim().slice(0, 80) : undefined;
    if (!className && !subjectName) continue;
    const key = `${levelName.toLowerCase()}|${className.toLowerCase()}|${subjectName.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      levelName,
      ...(classId ? { classId } : {}),
      className,
      subjectName,
    });
  }
  return out;
}

function deriveTeacherAssignedArrays(
  assignments: TeacherAssignmentRow[],
  fallbackClasses: unknown,
  fallbackSubjects: unknown
): { assignedClasses: string[]; assignedSubjects: string[] } {
  const fromClasses = parseJsonArray(fallbackClasses);
  const fromSubjects = parseJsonArray(fallbackSubjects);
  if (assignments.length === 0) {
    return { assignedClasses: fromClasses, assignedSubjects: fromSubjects };
  }
  const classesSet = new Set<string>(fromClasses);
  const subjectsSet = new Set<string>(fromSubjects);
  for (const a of assignments) {
    if (a.className) classesSet.add(a.className);
    if (a.subjectName) subjectsSet.add(a.subjectName);
  }
  return {
    assignedClasses: Array.from(classesSet).slice(0, 80),
    assignedSubjects: Array.from(subjectsSet).slice(0, 80),
  };
}

async function formatExportPackRow(row: any, jwtSecret: string) {
  let selectedClasses: Array<{ levelName: string; className: string; studentCount?: number; average?: number | null; passRate?: number | null }> = [];
  let summary: Record<string, any> = {};
  try {
    const parsed = JSON.parse(row.selected_classes_json || '[]');
    if (Array.isArray(parsed)) selectedClasses = parsed;
  } catch {}
  try {
    const parsed = JSON.parse(row.summary_json || '{}');
    if (parsed && typeof parsed === 'object') summary = parsed;
  } catch {}

  const [excelUrl, pdfUrl, wordUrl] = await Promise.all([
    createSignedMediaPath(row.excel_r2_key, jwtSecret, row.excel_file_name || 'Export_Officiel.xlsx'),
    createSignedMediaPath(row.pdf_r2_key, jwtSecret, row.pdf_file_name || 'Export_Officiel.pdf'),
    createSignedMediaPath(row.word_r2_key, jwtSecret, row.word_file_name || 'Export_Officiel.docx'),
  ]);

  return {
    id: row.id,
    schoolSpaceId: row.school_space_id,
    createdByName: row.created_by_name || '',
    academicYear: row.academic_year,
    termLabel: row.term_label,
    title: row.title,
    validatedOnly: Number(row.validated_only || 0) === 1,
    selectedClasses,
    summary,
    shareToken: row.share_token,
    files: {
      excelUrl,
      excelSizeBytes: Number(row.excel_size_bytes || 0),
      excelFileName: row.excel_file_name || null,
      pdfUrl,
      pdfSizeBytes: Number(row.pdf_size_bytes || 0),
      pdfFileName: row.pdf_file_name || null,
      wordUrl,
      wordSizeBytes: Number(row.word_size_bytes || 0),
      wordFileName: row.word_file_name || null,
    },
    status: row.status || 'active',
    expiresAt: row.expires_at ? Number(row.expires_at) : null,
    createdAt: Number(row.created_at || 0),
  };
}

async function logAudit(
  db: any,
  schoolSpaceId: string,
  actorUserId: string | null,
  actorLabel: string,
  action: string,
  targetId: string | null,
  details: Record<string, any> = {}
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO nf_submission_audit_logs (id, school_space_id, actor_user_id, actor_label, action, target_id, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        `nfa_${crypto.randomUUID()}`,
        schoolSpaceId,
        actorUserId,
        String(actorLabel || 'Système').slice(0, 120),
        action,
        targetId,
        JSON.stringify(details).slice(0, 2000),
        Date.now()
      )
      .run();
  } catch {}
}

async function getMemberRole(db: any, schoolSpaceId: string, userId: string): Promise<SchoolRole | null> {
  const row: any = await db
    .prepare(
      `SELECT role FROM nf_school_members
       WHERE school_space_id = ? AND user_id = ? AND status = 'active'
       LIMIT 1`
    )
    .bind(schoolSpaceId, userId)
    .first()
    .catch(() => null);
  if (row?.role && ['director', 'censor', 'secretary'].includes(String(row.role))) {
    return row.role as SchoolRole;
  }
  // Fallback sécurité : propriétaire légitime dans nf_school_spaces
  const ownerRow: any = await db
    .prepare(`SELECT owner_user_id FROM nf_school_spaces WHERE id = ? LIMIT 1`)
    .bind(schoolSpaceId)
    .first()
    .catch(() => null);
  if (ownerRow && String(ownerRow.owner_user_id) === String(userId)) {
    return 'director';
  }
  return null;
}

async function formatSubmissionRow(row: any, jwtSecret: string): Promise<any> {
  const safeBase = sanitizeSafeFileName(`${row.class_name}_${row.subject_name}_${row.term_label}_v${row.version}`, 'Releve');
  let structuredData: any = {};
  try {
    structuredData = row.structured_data_json ? JSON.parse(String(row.structured_data_json)) : {};
  } catch {
    structuredData = {};
  }
  const [pdfUrl, wordUrl, excelUrl, extraUrl] = await Promise.all([
    createSignedMediaPath(row.pdf_r2_key, jwtSecret, `${safeBase}.pdf`),
    createSignedMediaPath(row.word_r2_key, jwtSecret, `${safeBase}.docx`),
    createSignedMediaPath(row.excel_r2_key, jwtSecret, `${safeBase}.xlsx`),
    createSignedMediaPath(row.extra_r2_key, jwtSecret, row.extra_file_name || `${safeBase}.bin`),
  ]);

  return {
    id: row.id,
    schoolSpaceId: row.school_space_id,
    schoolName: row.school_name || undefined,
    schoolCode: row.school_code || undefined,
    teacherId: row.teacher_id,
    teacherName: row.teacher_name,
    senderUserId: row.sender_user_id,
    academicYear: row.academic_year,
    levelName: row.level_name || 'Général',
    classId: row.class_id,
    className: row.class_name,
    termLabel: row.term_label,
    subjectName: row.subject_name,
    subjectCoefficient: row.subject_coefficient != null ? Number(row.subject_coefficient) : null,
    gradingScale: Number(row.grading_scale || 20),
    submissionType: row.submission_type || 'subject',
    version: Number(row.version || 1),
    structuredData,
    files: {
      pdfUrl,
      pdfSizeBytes: Number(row.pdf_size_bytes || 0),
      wordUrl,
      wordSizeBytes: Number(row.word_size_bytes || 0),
      excelUrl,
      excelSizeBytes: Number(row.excel_size_bytes || 0),
      extraFileName: row.extra_file_name || null,
      extraUrl,
      extraSizeBytes: Number(row.extra_size_bytes || 0),
    },
    teacherNote: row.teacher_note || '',
    status: row.status || 'submitted',
    reviewComment: row.review_comment || '',
    reviewedByUserId: row.reviewed_by_user_id || null,
    reviewedByName: row.reviewed_by_name || null,
    reviewedAt: row.reviewed_at || null,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

/**
 * Calcule le total d'octets R2 + D1 utilisés par les Espaces École détenus par un utilisateur
 * (exposé pour être additionné dans le calcul global du stockage StudyCloud).
 */
export async function computeNoteFlowSchoolsStorageForOwner(
  db: any,
  ownerUserId: string
): Promise<{ r2Bytes: number; d1TextBytes: number; d1Bytes: number; d1RowsCount: number; filesCount: number }> {
  if (!db || !ownerUserId) return { r2Bytes: 0, d1TextBytes: 0, d1Bytes: 0, d1RowsCount: 0, filesCount: 0 };
  try {
    await ensureNoteFlowSchoolTables(db);
    const [schoolStats, memberStats, structureStats, teacherStats, subStats, auditStats, packStats] = await Promise.all([
      db
        .prepare(
          `SELECT
             COUNT(*) AS cnt,
             COUNT(logo_r2_key) AS logoCnt,
             COALESCE(SUM(logo_size_bytes), 0) AS logoBytes,
             COALESCE(SUM(LENGTH(COALESCE(name, '')) + LENGTH(COALESCE(short_name, '')) + LENGTH(COALESCE(motto, '')) + LENGTH(COALESCE(address, '')) + LENGTH(COALESCE(email, '')) + LENGTH(COALESCE(phone, '')) + LENGTH(COALESCE(logo_r2_key, ''))), 0) AS textBytes
           FROM nf_school_spaces
           WHERE owner_user_id = ?`
        )
        .bind(ownerUserId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT
             COUNT(*) AS cnt,
             COALESCE(SUM(LENGTH(COALESCE(m.member_email, '')) + LENGTH(COALESCE(m.member_name, '')) + LENGTH(COALESCE(m.role, ''))), 0) AS textBytes
           FROM nf_school_members m
           INNER JOIN nf_school_spaces sp ON sp.id = m.school_space_id
           WHERE sp.owner_user_id = ?`
        )
        .bind(ownerUserId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT
             COUNT(*) AS cnt,
             COALESCE(SUM(LENGTH(COALESCE(st.name, '')) + LENGTH(COALESCE(st.code, '')) + LENGTH(COALESCE(st.academic_year, ''))), 0) AS textBytes
           FROM nf_school_structure st
           INNER JOIN nf_school_spaces sp ON sp.id = st.school_space_id
           WHERE sp.owner_user_id = ?`
        )
        .bind(ownerUserId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT
             COUNT(*) AS cnt,
             COALESCE(SUM(LENGTH(COALESCE(t.full_name, '')) + LENGTH(COALESCE(t.email, '')) + LENGTH(COALESCE(t.phone, '')) + LENGTH(COALESCE(t.speciality, '')) + LENGTH(COALESCE(t.assigned_classes_json, '')) + LENGTH(COALESCE(t.assigned_subjects_json, '')) + LENGTH(COALESCE(t.assignments_json, ''))), 0) AS textBytes
           FROM nf_school_teachers t
           INNER JOIN nf_school_spaces sp ON sp.id = t.school_space_id
           WHERE sp.owner_user_id = ?`
        )
        .bind(ownerUserId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT
             COUNT(*) AS subCnt,
             COALESCE(SUM(s.pdf_size_bytes + s.word_size_bytes + s.excel_size_bytes + s.extra_size_bytes), 0) AS r2Bytes,
             COALESCE(SUM(
               (CASE WHEN s.pdf_r2_key IS NOT NULL THEN 1 ELSE 0 END) +
               (CASE WHEN s.word_r2_key IS NOT NULL THEN 1 ELSE 0 END) +
               (CASE WHEN s.excel_r2_key IS NOT NULL THEN 1 ELSE 0 END) +
               (CASE WHEN s.extra_r2_key IS NOT NULL THEN 1 ELSE 0 END)
             ), 0) AS r2FilesCnt,
             COALESCE(SUM(LENGTH(COALESCE(s.structured_data_json, '')) + LENGTH(COALESCE(s.teacher_note, '')) + LENGTH(COALESCE(s.review_comment, '')) + LENGTH(COALESCE(s.teacher_name, '')) + LENGTH(COALESCE(s.class_name, '')) + LENGTH(COALESCE(s.subject_name, ''))), 0) AS textBytes
           FROM nf_grade_submissions s
           INNER JOIN nf_school_spaces sp ON sp.id = s.school_space_id
           WHERE sp.owner_user_id = ?`
        )
        .bind(ownerUserId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT
             COUNT(*) AS cnt,
             COALESCE(SUM(LENGTH(COALESCE(a.action, '')) + LENGTH(COALESCE(a.actor_label, '')) + LENGTH(COALESCE(a.details_json, ''))), 0) AS textBytes
           FROM nf_submission_audit_logs a
           INNER JOIN nf_school_spaces sp ON sp.id = a.school_space_id
           WHERE sp.owner_user_id = ?`
        )
        .bind(ownerUserId)
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT
             COUNT(*) AS packCnt,
             COALESCE(SUM(p.excel_size_bytes + p.pdf_size_bytes + p.word_size_bytes), 0) AS r2Bytes,
             COALESCE(SUM(
               (CASE WHEN p.excel_r2_key IS NOT NULL THEN 1 ELSE 0 END) +
               (CASE WHEN p.pdf_r2_key IS NOT NULL THEN 1 ELSE 0 END) +
               (CASE WHEN p.word_r2_key IS NOT NULL THEN 1 ELSE 0 END)
             ), 0) AS r2FilesCnt,
             COALESCE(SUM(LENGTH(COALESCE(p.title, '')) + LENGTH(COALESCE(p.selected_classes_json, '')) + LENGTH(COALESCE(p.summary_json, ''))), 0) AS textBytes
           FROM nf_official_export_packs p
           INNER JOIN nf_school_spaces sp ON sp.id = p.school_space_id
           WHERE sp.owner_user_id = ?`
        )
        .bind(ownerUserId)
        .first()
        .catch(() => null),
    ]);

    const d1RowsCount =
      Number(schoolStats?.cnt || 0) +
      Number(memberStats?.cnt || 0) +
      Number(structureStats?.cnt || 0) +
      Number(teacherStats?.cnt || 0) +
      Number(subStats?.subCnt || 0) +
      Number(auditStats?.cnt || 0) +
      Number(packStats?.packCnt || 0);
    const d1TextBytes =
      Number(schoolStats?.textBytes || 0) +
      Number(memberStats?.textBytes || 0) +
      Number(structureStats?.textBytes || 0) +
      Number(teacherStats?.textBytes || 0) +
      Number(subStats?.textBytes || 0) +
      Number(auditStats?.textBytes || 0) +
      Number(packStats?.textBytes || 0);

    return {
      r2Bytes: Number(schoolStats?.logoBytes || 0) + Number(subStats?.r2Bytes || 0) + Number(packStats?.r2Bytes || 0),
      d1TextBytes,
      d1Bytes: d1TextBytes + d1RowsCount * 160,
      d1RowsCount,
      filesCount: Number(schoolStats?.logoCnt || 0) + Number(subStats?.r2FilesCnt || 0) + Number(packStats?.r2FilesCnt || 0),
    };
  } catch {
    return { r2Bytes: 0, d1TextBytes: 0, d1Bytes: 0, d1RowsCount: 0, filesCount: 0 };
  }
}

function normalizeNameForComparison(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// 3. TRAITEMENT COMMUN D'UNE SOUMISSION (NOTEFLOW CONNECTÉ OU PORTAIL WEB)
// ============================================================================

async function processGradeSubmission(params: {
  deps: NoteFlowSchoolDeps;
  school: any;
  teacher: any;
  senderUserId: string | null;
  body: any;
  origin: string;
}): Promise<Response> {
  const { deps, school, teacher, senderUserId, body, origin } = params;
  const { db, rawEnv, jwtSecret, jsonResponse, errorResponse, checkStorageQuota, recalculateUserStorage } = deps;

  const academicYear = String(body.academicYear || school.active_academic_year || '2026 - 2027').trim().slice(0, 40);
  const levelName = String(body.levelName || 'Général').trim().slice(0, 60);
  const classId = body.classId ? String(body.classId).trim().slice(0, 80) : null;
  const className = String(body.className || '').trim().slice(0, 80);
  const termLabel = String(body.termLabel || 'Trimestre 1').trim().slice(0, 60);
  const subjectName = String(body.subjectName || '').trim().slice(0, 90);
  const subjectCoefficient =
    body.subjectCoefficient !== null && body.subjectCoefficient !== undefined && body.subjectCoefficient !== ''
      ? Number(body.subjectCoefficient)
      : null;
  const gradingScale = Math.max(5, Math.min(100, Number(body.gradingScale || school.grading_scale || 20) || 20));
  const submissionType = ['subject', 'term_average', 'annual_average', 'external_upload'].includes(String(body.submissionType))
    ? String(body.submissionType)
    : 'subject';
  const teacherNote = String(body.teacherNote || '').trim().slice(0, 1000);

  if (!className || !subjectName) {
    return errorResponse('Veuillez préciser au minimum la classe et la matière pour classer le relevé.', 400, origin);
  }

  // Vérifier affectations exactes si le professeur est restreint à des couples Classe + Matière ou listes précises
  const structuredAssignments = parseTeacherAssignments(teacher.assignments_json);
  const assignedClasses = parseJsonArray(teacher.assigned_classes_json);
  const assignedSubjects = parseJsonArray(teacher.assigned_subjects_json);
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (structuredAssignments.length > 0 && submissionType === 'subject') {
    const exactMatch = structuredAssignments.some(
      (a) =>
        (!a.className || norm(a.className) === norm(className)) &&
        (!a.subjectName || norm(a.subjectName) === norm(subjectName))
    );
    if (!exactMatch) {
      return errorResponse(
        `Votre affectation dans cet établissement ne couvre pas ${className} · ${subjectName}.`,
        403,
        origin
      );
    }
  } else {
    if (assignedClasses.length > 0 && !assignedClasses.some((c) => norm(c) === norm(className))) {
      return errorResponse(
        `Votre accès professeur est autorisé uniquement pour : ${assignedClasses.join(', ')}.`,
        403,
        origin
      );
    }
    if (assignedSubjects.length > 0 && submissionType === 'subject' && !assignedSubjects.some((s) => norm(s) === norm(subjectName))) {
      return errorResponse(
        `Votre accès professeur est autorisé uniquement pour les matières : ${assignedSubjects.join(', ')}.`,
        403,
        origin
      );
    }
  }

  // Validation des données structurées
  const structuredData = body.structuredData && typeof body.structuredData === 'object' ? body.structuredData : {};
  const structuredJson = JSON.stringify(structuredData);
  if (structuredJson.length > 450_000) {
    return errorResponse('Les données structurées dépassent la taille maximale autorisée (450 Ko).', 413, origin);
  }

  // Validation binaire stricte des pièces jointes (PDF, Word, Excel)
  const uploads: Array<{ slot: 'pdf' | 'word' | 'excel' | 'extra'; bytes: Uint8Array; contentType: string; ext: string; name?: string }> = [];

  if (body.pdfBase64) {
    const bytes = decodeBase64ToBytes(body.pdfBase64);
    if (!bytes || bytes.byteLength > MAX_DOC_BYTES || !isValidPdfBytes(bytes)) {
      return errorResponse('Fichier PDF invalide ou trop volumineux (max 8 Mo).', 400, origin);
    }
    uploads.push({ slot: 'pdf', bytes, contentType: 'application/pdf', ext: 'pdf' });
  }
  if (body.wordBase64) {
    const bytes = decodeBase64ToBytes(body.wordBase64);
    if (!bytes || bytes.byteLength > MAX_DOC_BYTES || !isValidOfficeZipBytes(bytes)) {
      return errorResponse('Fichier Word (.docx) invalide ou trop volumineux (max 8 Mo).', 400, origin);
    }
    uploads.push({
      slot: 'word',
      bytes,
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ext: 'docx',
    });
  }
  if (body.excelBase64) {
    const bytes = decodeBase64ToBytes(body.excelBase64);
    if (!bytes || bytes.byteLength > MAX_DOC_BYTES || !isValidOfficeZipBytes(bytes)) {
      return errorResponse('Fichier Excel (.xlsx) invalide ou trop volumineux (max 8 Mo).', 400, origin);
    }
    uploads.push({
      slot: 'excel',
      bytes,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ext: 'xlsx',
    });
  }
  if (body.extraFileBase64 && body.extraFileName) {
    const bytes = decodeBase64ToBytes(body.extraFileBase64);
    const safeName = sanitizeSafeFileName(body.extraFileName, 'document');
    const lower = safeName.toLowerCase();
    const isPdf = lower.endsWith('.pdf') && bytes && isValidPdfBytes(bytes);
    const isDocx = lower.endsWith('.docx') && bytes && isValidOfficeZipBytes(bytes);
    const isXlsx = lower.endsWith('.xlsx') && bytes && isValidOfficeZipBytes(bytes);
    if (!bytes || bytes.byteLength > MAX_DOC_BYTES || (!isPdf && !isDocx && !isXlsx)) {
      return errorResponse('Seuls les fichiers PDF, Word (.docx) et Excel (.xlsx) de 8 Mo maximum sont acceptés.', 400, origin);
    }
    const ct = isPdf
      ? 'application/pdf'
      : isDocx
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const ext = isPdf ? 'pdf' : isDocx ? 'docx' : 'xlsx';
    uploads.push({ slot: 'extra', bytes, contentType: ct, ext, name: safeName });
  }

  const hasRows = Array.isArray(structuredData?.students) && structuredData.students.length > 0;
  const hasTableRows = Array.isArray(structuredData?.rows) && structuredData.rows.length > 0;
  if (!hasRows && !hasTableRows && uploads.length === 0) {
    return errorResponse('Veuillez inclure au moins des notes structurées ou un fichier PDF/Word/Excel.', 400, origin);
  }

  const totalIncomingBytes =
    uploads.reduce((acc, u) => acc + u.bytes.byteLength, 0) + new TextEncoder().encode(structuredJson).byteLength + 512;

  // Vérification stricte de la facturation & du quota de stockage sur le compte propriétaire de l'Espace École
  if (school.owner_user_id) {
    const ownerGuard = await evaluateUserBillingGuard(db, String(school.owner_user_id)).catch(() => null);
    if (
      ownerGuard &&
      (ownerGuard.fullAccountBlocked ||
        ownerGuard.readOnlyBlocked ||
        ownerGuard.blockedSubscriptions.some((s) => s.productType === 'storage'))
    ) {
      return errorResponse(
        "L'espace établissement est actuellement en lecture seule suite à la facturation. Contactez la direction de l'école.",
        403,
        origin,
        { code: 'BILLING_STORAGE_READ_ONLY', billingBlocked: true }
      );
    }
  }
  if (checkStorageQuota && school.owner_user_id) {
    const quota = await checkStorageQuota(String(school.owner_user_id), totalIncomingBytes);
    if (!quota.allowed) {
      return errorResponse(
        quota.error || "L'espace de stockage de l'établissement est plein. Contactez la direction de l'école.",
        413,
        origin,
        { code: 'STORAGE_QUOTA_EXCEEDED' }
      );
    }
  }

  // Numéro de version incrémental (anti-écrasement : v1, v2, v3...)
  const prevVersionRow: any = await db
    .prepare(
      `SELECT MAX(version) AS maxVer
       FROM nf_grade_submissions
       WHERE school_space_id = ? AND academic_year = ? AND LOWER(TRIM(class_name)) = LOWER(TRIM(?))
         AND LOWER(TRIM(term_label)) = LOWER(TRIM(?)) AND LOWER(TRIM(subject_name)) = LOWER(TRIM(?))`
    )
    .bind(school.id, academicYear, className, termLabel, subjectName)
    .first()
    .catch(() => null);
  const nextVersion = Number(prevVersionRow?.maxVer || 0) + 1;

  const subId = `nfsub_${crypto.randomUUID()}`;
  const bucket = getPrimaryBucket(rawEnv);
  const r2Keys: Record<string, string | null> = { pdf: null, word: null, excel: null, extra: null };
  const r2Sizes: Record<string, number> = { pdf: 0, word: 0, excel: 0, extra: 0 };
  let extraFileName: string | null = null;

  if (uploads.length > 0 && !bucket) {
    return errorResponse('Stockage de fichiers temporairement indisponible.', 503, origin);
  }

  for (const u of uploads) {
    const key = `noteflow-schools/${school.id}/submissions/${subId}/${u.slot}.${u.ext}`;
    await bucket.put(key, u.bytes, {
      httpMetadata: { contentType: u.contentType },
      customMetadata: { schoolSpaceId: school.id, submissionId: subId, teacherId: teacher.id },
    });
    r2Keys[u.slot] = key;
    r2Sizes[u.slot] = u.bytes.byteLength;
    if (u.slot === 'extra') extraFileName = u.name || `document.${u.ext}`;
  }

  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO nf_grade_submissions (
        id, school_space_id, teacher_id, teacher_name, sender_user_id,
        academic_year, level_name, class_id, class_name, term_label, subject_name,
        subject_coefficient, grading_scale, submission_type, version,
        structured_data_json,
        pdf_r2_key, pdf_size_bytes, word_r2_key, word_size_bytes, excel_r2_key, excel_size_bytes,
        extra_file_name, extra_r2_key, extra_size_bytes,
        teacher_note, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?)`
    )
    .bind(
      subId,
      school.id,
      teacher.id,
      teacher.full_name,
      senderUserId,
      academicYear,
      levelName,
      classId,
      className,
      termLabel,
      subjectName,
      Number.isFinite(subjectCoefficient as number) ? subjectCoefficient : null,
      gradingScale,
      submissionType,
      nextVersion,
      structuredJson,
      r2Keys.pdf,
      r2Sizes.pdf,
      r2Keys.word,
      r2Sizes.word,
      r2Keys.excel,
      r2Sizes.excel,
      extraFileName,
      r2Keys.extra,
      r2Sizes.extra,
      teacherNote,
      now,
      now
    )
    .run();

  await logAudit(db, school.id, senderUserId, teacher.full_name, 'submission_created', subId, {
    academicYear,
    levelName,
    className,
    termLabel,
    subjectName,
    version: nextVersion,
    formats: uploads.map((u) => u.slot),
  });

  if (recalculateUserStorage && school.owner_user_id) {
    recalculateUserStorage(String(school.owner_user_id)).catch(() => {});
  }

  const savedRow: any = await db
    .prepare(
      `SELECT s.*, sp.name AS school_name, sp.school_code AS school_code
       FROM nf_grade_submissions s
       INNER JOIN nf_school_spaces sp ON sp.id = s.school_space_id
       WHERE s.id = ? LIMIT 1`
    )
    .bind(subId)
    .first();

  return jsonResponse(
    {
      success: true,
      submission: await formatSubmissionRow(savedRow, jwtSecret),
      message: `Relevé envoyé avec succès à ${school.name} (Version v${nextVersion}, en attente de validation).`,
    },
    201,
    origin
  );
}

// ============================================================================
// 4. ROUTEUR PRINCIPAL — /api/noteflow/*
// ============================================================================

export async function handleNoteFlowSchoolRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: NoteFlowSchoolDeps
): Promise<Response | null> {
  if (!path.startsWith('/api/noteflow/')) return null;

  const { db, rawEnv, origin, jwtSecret, getAuthUser, corsHeaders, jsonResponse, errorResponse, checkStorageQuota, recalculateUserStorage } =
    deps;

  if (!db) {
    return errorResponse('Base de données StudyCloud indisponible.', 503, origin);
  }
  await ensureNoteFlowSchoolTables(db);

  // --------------------------------------------------------------------------
  // A. TÉLÉCHARGEMENT MÉDIA SIGNÉ (Logos & PDF/Word/Excel R2)
  // --------------------------------------------------------------------------
  if (path === '/api/noteflow/media' && method === 'GET') {
    const key = url.searchParams.get('key') || '';
    const expStr = url.searchParams.get('exp') || '';
    const sig = url.searchParams.get('sig') || '';
    const dlName = url.searchParams.get('name') || '';
    const forceDownload = url.searchParams.get('dl') === '1';

    if (!key.startsWith('noteflow-schools/') || key.includes('..')) {
      return errorResponse('Clé média invalide.', 400, origin);
    }
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
      return errorResponse('Lien média expiré. Rechargez la page.', 403, origin);
    }
    const expectedSig = await hmacSignHex(jwtSecret, `nf-media:${key}:${expStr}`);
    if (!constantTimeEqual(sig, expectedSig)) {
      return errorResponse('Signature média invalide.', 403, origin);
    }
    const bucket = getPrimaryBucket(rawEnv);
    if (!bucket) return errorResponse('Stockage R2 indisponible.', 503, origin);
    const obj = await bucket.get(key);
    if (!obj) return errorResponse('Fichier introuvable.', 404, origin);

    const rawContentType = String(obj.httpMetadata?.contentType || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const servedContentType = SAFE_NOTEFLOW_MEDIA_MIMES.has(rawContentType)
      ? rawContentType
      : 'application/octet-stream';
    const isSafeImage = SAFE_NOTEFLOW_IMAGE_MIMES.has(servedContentType);
    const storedExtMatch = key.match(/\.([a-zA-Z0-9]{1,8})$/);
    const storedExt = storedExtMatch ? storedExtMatch[1].toLowerCase() : '';

    const headers: Record<string, string> = {
      ...corsHeaders(origin),
      'Content-Type': servedContentType,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'private, max-age=3600',
    };
    const mustAttach = forceDownload || !isSafeImage;
    if (mustAttach || dlName) {
      const baseName = sanitizeSafeFileName(dlName || key.split('/').pop() || 'document', 'document');
      const safeName = storedExt ? ensureFileExtension(baseName, storedExt) : baseName;
      headers['Content-Disposition'] = `${mustAttach ? 'attachment' : 'inline'}; filename="${safeName}"`;
    }
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // B. PORTAIL WEB DE DÉPÔT RAPIDE (SANS COMPTE OBLIGATOIRE — AUTH PAR LIEN + CODE)
  // --------------------------------------------------------------------------
  const publicDropMatch = path.match(/^\/api\/noteflow\/public\/drop\/([a-f0-9]{16,80})(?:\/(verify|submit))?$/i);
  if (publicDropMatch) {
    const dropToken = publicDropMatch[1];
    const subAction = publicDropMatch[2] || '';

    const teacher: any = await db
      .prepare(`SELECT * FROM nf_school_teachers WHERE drop_link_token = ? LIMIT 1`)
      .bind(dropToken)
      .first();
    if (!teacher) {
      return errorResponse("Ce lien de dépôt est introuvable ou a été révoqué par l'établissement.", 404, origin);
    }
    if (teacher.status !== 'active' || Number(teacher.drop_link_active || 0) !== 1) {
      return errorResponse("Ce lien de dépôt a été suspendu par la direction de l'école.", 403, origin);
    }
    const school: any = await db
      .prepare(`SELECT * FROM nf_school_spaces WHERE id = ? AND status = 'active' LIMIT 1`)
      .bind(teacher.school_space_id)
      .first();
    if (!school) {
      return errorResponse("L'espace établissement associé n'est plus actif.", 404, origin);
    }

    // GET /api/noteflow/public/drop/:token — Infos publiques de la page d'accueil du dépôt
    if (method === 'GET' && !subAction) {
      const logoUrl = await createSignedMediaPath(school.logo_r2_key, jwtSecret);
      return jsonResponse(
        {
          success: true,
          school: {
            id: school.id,
            name: school.name,
            shortName: school.short_name,
            schoolCode: school.school_code,
            motto: school.motto,
            city: school.city,
            country: school.country,
            activeAcademicYear: school.active_academic_year,
            gradingScale: Number(school.grading_scale || 20),
            brandColor: school.brand_color || '#00313d',
            logoUrl,
          },
          teacherPreview: {
            fullName: teacher.full_name,
            speciality: teacher.speciality || '',
            secretCodeHint: teacher.secret_code_hint || '',
          },
        },
        200,
        origin
      );
    }

    // POST /api/noteflow/public/drop/:token/verify — Vérifie le code secret + ouvre session 2h
    if (method === 'POST' && subAction === 'verify') {
      const body: any = await request.json().catch(() => ({}));
      const secretCode = normalizeSecretCodeInput(body.secretCode || '');
      if (!secretCode) {
        return errorResponse('Veuillez saisir votre identifiant secret personnel.', 400, origin);
      }

      const now = Date.now();
      if (teacher.locked_until && Number(teacher.locked_until) > now) {
        const mins = Math.ceil((Number(teacher.locked_until) - now) / 60_000);
        return errorResponse(
          `Trop de tentatives incorrectes. Réessayez dans ${mins} minute(s) ou demandez un nouveau code à votre école.`,
          429,
          origin
        );
      }

      const ok = await verifySecretCode(secretCode, teacher.secret_code_salt, teacher.secret_code_hash);
      if (!ok) {
        const nextFails = Number(teacher.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : null;
        await db
          .prepare(`UPDATE nf_school_teachers SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`)
          .bind(nextFails, lockUntil, now, teacher.id)
          .run();
        const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - nextFails);
        return errorResponse(
          remaining > 0
            ? `Identifiant secret incorrect (${remaining} tentative(s) restante(s)).`
            : 'Trop de tentatives incorrectes. Accès temporairement bloqué pendant 15 minutes.',
          401,
          origin
        );
      }

      if (Number(teacher.failed_attempts || 0) > 0 || teacher.locked_until) {
        await db
          .prepare(`UPDATE nf_school_teachers SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`)
          .bind(now, teacher.id)
          .run();
      }

      const [structureRes, pastSubsRes, dropSessionToken, logoUrl] = await Promise.all([
        db
          .prepare(
            `SELECT * FROM nf_school_structure WHERE school_space_id = ? ORDER BY academic_year DESC, kind ASC, sort_order ASC, name ASC`
          )
          .bind(school.id)
          .all(),
        db
          .prepare(
            `SELECT s.*, sp.name AS school_name, sp.school_code AS school_code
             FROM nf_grade_submissions s
             INNER JOIN nf_school_spaces sp ON sp.id = s.school_space_id
             WHERE s.teacher_id = ?
             ORDER BY s.created_at DESC
             LIMIT 30`
          )
          .bind(teacher.id)
          .all(),
        createDropSessionToken(teacher.id, school.id, dropToken, jwtSecret),
        createSignedMediaPath(school.logo_r2_key, jwtSecret),
      ]);

      const submissions = await Promise.all(
        (pastSubsRes?.results || []).map((r: any) => formatSubmissionRow(r, jwtSecret))
      );

      return jsonResponse(
        {
          success: true,
          dropSessionToken,
          school: {
            id: school.id,
            name: school.name,
            shortName: school.short_name,
            schoolCode: school.school_code,
            city: school.city,
            country: school.country,
            activeAcademicYear: school.active_academic_year,
            gradingScale: Number(school.grading_scale || 20),
            brandColor: school.brand_color || '#00313d',
            logoUrl,
          },
          teacher: {
            id: teacher.id,
            fullName: teacher.full_name,
            speciality: teacher.speciality || '',
            assignedClasses: parseJsonArray(teacher.assigned_classes_json),
            assignedSubjects: parseJsonArray(teacher.assigned_subjects_json),
            assignments: parseTeacherAssignments(teacher.assignments_json),
          },
          structure: structureRes?.results || [],
          submissions,
        },
        200,
        origin
      );
    }

    // POST /api/noteflow/public/drop/:token/submit — Soumission via portail web
    if (method === 'POST' && subAction === 'submit') {
      const body: any = await request.json().catch(() => ({}));
      let verified = false;

      if (body.dropSessionToken) {
        const sess = await verifyDropSessionToken(body.dropSessionToken, dropToken, jwtSecret);
        if (sess && sess.teacherId === teacher.id && sess.schoolSpaceId === school.id) {
          verified = true;
        }
      }
      if (!verified && body.secretCode) {
        const now = Date.now();
        if (teacher.locked_until && Number(teacher.locked_until) > now) {
          return errorResponse('Accès temporairement verrouillé suite à plusieurs codes erronés.', 429, origin);
        }
        verified = await verifySecretCode(body.secretCode, teacher.secret_code_salt, teacher.secret_code_hash);
        if (!verified) {
          const nextFails = Number(teacher.failed_attempts || 0) + 1;
          const lockUntil = nextFails >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : null;
          await db
            .prepare(`UPDATE nf_school_teachers SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`)
            .bind(nextFails, lockUntil, now, teacher.id)
            .run();
        } else if (Number(teacher.failed_attempts || 0) > 0 || teacher.locked_until) {
          await db
            .prepare(`UPDATE nf_school_teachers SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`)
            .bind(now, teacher.id)
            .run();
        }
      }
      if (!verified) {
        return errorResponse('Session expirée ou identifiant secret invalide. Veuillez vous ré-identifier.', 401, origin);
      }

      const authUser = await getAuthUser(request).catch(() => null);
      if (teacher.linked_user_id && authUser?.userId && String(teacher.linked_user_id) !== String(authUser.userId)) {
        return errorResponse(
          'Accès refusé : ce lien professeur est réservé au compte StudyCloud vérifié de ce professeur.',
          403,
          origin
        );
      }
      return await processGradeSubmission({
        deps,
        school,
        teacher,
        senderUserId: authUser?.userId || teacher.linked_user_id || null,
        body,
        origin,
      });
    }

    return errorResponse('Méthode non autorisée.', 405, origin);
  }

  // --------------------------------------------------------------------------
  // B2. PORTAIL PUBLIC DE TÉLÉCHARGEMENT D'UN PACK OFFICIEL ÉTAT
  //     (GET /api/noteflow/public/export-pack/:token)
  // --------------------------------------------------------------------------
  const publicPackMatch = path.match(/^\/api\/noteflow\/public\/export-pack\/([a-f0-9]{16,80})$/i);
  if (publicPackMatch && method === 'GET') {
    const shareToken = publicPackMatch[1];
    const packRow: any = await db
      .prepare(`SELECT * FROM nf_official_export_packs WHERE share_token = ? AND status = 'active' LIMIT 1`)
      .bind(shareToken)
      .first();
    if (!packRow) {
      return errorResponse("Ce lien officiel d'export est introuvable ou a été révoqué par l'établissement.", 404, origin);
    }
    if (packRow.expires_at && Number(packRow.expires_at) < Date.now()) {
      return errorResponse("Ce lien officiel d'export a expiré. Demandez un nouveau lien à l'établissement.", 410, origin);
    }
    const schoolRow: any = await db
      .prepare(`SELECT * FROM nf_school_spaces WHERE id = ? LIMIT 1`)
      .bind(packRow.school_space_id)
      .first();
    if (!schoolRow) {
      return errorResponse("L'établissement associé est introuvable.", 404, origin);
    }
    const [formattedPack, logoUrl] = await Promise.all([
      formatExportPackRow(packRow, jwtSecret),
      createSignedMediaPath(schoolRow.logo_r2_key, jwtSecret),
    ]);
    return jsonResponse(
      {
        success: true,
        school: {
          id: schoolRow.id,
          name: schoolRow.name,
          shortName: schoolRow.short_name || '',
          schoolCode: schoolRow.school_code,
          ministryCode: schoolRow.ministry_code || '',
          motto: schoolRow.motto || '',
          city: schoolRow.city || '',
          country: schoolRow.country || '',
          district: schoolRow.district || '',
          activeAcademicYear: schoolRow.active_academic_year,
          gradingScale: Number(schoolRow.grading_scale || 20),
          logoUrl,
        },
        pack: formattedPack,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // TOUTES LES ROUTES CI-DESSOUS NÉCESSITENT UN COMPTE STUDYCLOUD AUTHENTIFIÉ
  // --------------------------------------------------------------------------
  const authUser = await getAuthUser(request);
  if (!authUser?.userId) {
    return errorResponse('Authentification StudyCloud requise.', 401, origin);
  }
  const userId = String(authUser.userId);
  const actorLabel = authUser.name || authUser.email || 'Utilisateur StudyCloud';

  // --------------------------------------------------------------------------
  // C. ROUTES CÔTÉ PROFESSEUR CONNECTÉ (/api/noteflow/teacher/*)
  // --------------------------------------------------------------------------
  if (path === '/api/noteflow/teacher/search-schools' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
    let rows: any[] = [];
    if (q.length >= 2) {
      const pattern = `%${q.toLowerCase()}%`;
      const res: any = await db
        .prepare(
          `SELECT id, school_code, name, short_name, city, country, active_academic_year, grading_scale, logo_r2_key, brand_color
           FROM nf_school_spaces
           WHERE status = 'active'
             AND (LOWER(name) LIKE ? OR LOWER(short_name) LIKE ? OR LOWER(school_code) LIKE ? OR LOWER(city) LIKE ? OR LOWER(ministry_code) LIKE ?)
           ORDER BY updated_at DESC
           LIMIT 25`
        )
        .bind(pattern, pattern, pattern, pattern, pattern)
        .all();
      rows = res?.results || [];
    } else {
      const res: any = await db
        .prepare(
          `SELECT id, school_code, name, short_name, city, country, active_academic_year, grading_scale, logo_r2_key, brand_color
           FROM nf_school_spaces
           WHERE status = 'active'
           ORDER BY updated_at DESC
           LIMIT 15`
        )
        .all();
      rows = res?.results || [];
    }

    const schools = await Promise.all(
      rows.map(async (s: any) => ({
        id: s.id,
        schoolCode: s.school_code,
        name: s.name,
        shortName: s.short_name || '',
        city: s.city || '',
        country: s.country || '',
        activeAcademicYear: s.active_academic_year,
        gradingScale: Number(s.grading_scale || 20),
        brandColor: s.brand_color || '#00313d',
        logoUrl: await createSignedMediaPath(s.logo_r2_key, jwtSecret),
      }))
    );
    return jsonResponse({ success: true, schools }, 200, origin);
  }

  if (path === '/api/noteflow/teacher/my-links' && method === 'GET') {
    const res: any = await db
      .prepare(
        `SELECT t.id AS teacher_id, t.full_name, t.speciality, t.assigned_classes_json, t.assigned_subjects_json, t.assignments_json, t.status AS teacher_status,
                sp.id AS school_id, sp.school_code, sp.name AS school_name, sp.short_name, sp.city, sp.country,
                sp.active_academic_year, sp.grading_scale, sp.logo_r2_key, sp.brand_color
         FROM nf_school_teachers t
         INNER JOIN nf_school_spaces sp ON sp.id = t.school_space_id
         WHERE t.linked_user_id = ? AND t.status = 'active' AND sp.status = 'active'
         ORDER BY sp.name ASC`
      )
      .bind(userId)
      .all();

    const links = await Promise.all(
      (res?.results || []).map(async (r: any) => {
        const structRes: any = await db
          .prepare(
            `SELECT * FROM nf_school_structure WHERE school_space_id = ? ORDER BY academic_year DESC, kind ASC, sort_order ASC, name ASC`
          )
          .bind(r.school_id)
          .all();
        return {
          teacherId: r.teacher_id,
          teacherName: r.full_name,
          speciality: r.speciality || '',
          assignedClasses: parseJsonArray(r.assigned_classes_json),
          assignedSubjects: parseJsonArray(r.assigned_subjects_json),
          assignments: parseTeacherAssignments(r.assignments_json),
          school: {
            id: r.school_id,
            schoolCode: r.school_code,
            name: r.school_name,
            shortName: r.short_name || '',
            city: r.city || '',
            country: r.country || '',
            activeAcademicYear: r.active_academic_year,
            gradingScale: Number(r.grading_scale || 20),
            brandColor: r.brand_color || '#00313d',
            logoUrl: await createSignedMediaPath(r.logo_r2_key, jwtSecret),
          },
          structure: structRes?.results || [],
        };
      })
    );
    return jsonResponse({ success: true, links }, 200, origin);
  }

  if (path === '/api/noteflow/teacher/my-submissions' && method === 'GET') {
    const res: any = await db
      .prepare(
        `SELECT s.*, sp.name AS school_name, sp.school_code AS school_code
         FROM nf_grade_submissions s
         INNER JOIN nf_school_spaces sp ON sp.id = s.school_space_id
         LEFT JOIN nf_school_teachers t ON t.id = s.teacher_id
         WHERE s.sender_user_id = ? OR t.linked_user_id = ?
         ORDER BY s.created_at DESC
         LIMIT 120`
      )
      .bind(userId, userId)
      .all();

    const submissions = await Promise.all(
      (res?.results || []).map((r: any) => formatSubmissionRow(r, jwtSecret))
    );
    return jsonResponse({ success: true, submissions }, 200, origin);
  }

  if (path === '/api/noteflow/teacher/verify-access' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const rawDropToken = String(body.dropToken || '').trim();
    const schoolSpaceId = String(body.schoolSpaceId || '').trim();
    const secretCode = normalizeSecretCodeInput(body.secretCode || '');
    const rememberLink = body.rememberLink !== false;

    if (!secretCode) {
      return errorResponse('Veuillez saisir votre identifiant secret professeur.', 400, origin);
    }

    let matchedTeacher: any = null;
    let school: any = null;
    const now = Date.now();

    if (rawDropToken) {
      const tokenClean = rawDropToken.includes('noteflow_depot=')
        ? new URL(rawDropToken.startsWith('http') ? rawDropToken : `https://x.local/${rawDropToken}`).searchParams.get('noteflow_depot') || ''
        : rawDropToken.split('/').pop() || rawDropToken;
      const t: any = await db
        .prepare(`SELECT * FROM nf_school_teachers WHERE drop_link_token = ? LIMIT 1`)
        .bind(tokenClean.trim())
        .first();
      if (!t || t.status !== 'active' || Number(t.drop_link_active || 0) !== 1) {
        return errorResponse("Lien de dépôt invalide ou suspendu par l'école.", 404, origin);
      }
      if (t.locked_until && Number(t.locked_until) > now) {
        const mins = Math.ceil((Number(t.locked_until) - now) / 60_000);
        return errorResponse(`Accès verrouillé pour encore ${mins} minute(s) après trop d'essais erronés.`, 429, origin);
      }
      const ok = await verifySecretCode(secretCode, t.secret_code_salt, t.secret_code_hash);
      if (!ok) {
        const nextFails = Number(t.failed_attempts || 0) + 1;
        await db
          .prepare(`UPDATE nf_school_teachers SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`)
          .bind(nextFails, nextFails >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : null, now, t.id)
          .run();
        return errorResponse('Identifiant secret incorrect pour ce lien.', 401, origin);
      }
      matchedTeacher = t;
      school = await db
        .prepare(`SELECT * FROM nf_school_spaces WHERE id = ? AND status = 'active' LIMIT 1`)
        .bind(t.school_space_id)
        .first();
    } else if (schoolSpaceId) {
      school = await db
        .prepare(`SELECT * FROM nf_school_spaces WHERE id = ? AND status = 'active' LIMIT 1`)
        .bind(schoolSpaceId)
        .first();
      if (!school) {
        return errorResponse('Établissement introuvable ou inactif.', 404, origin);
      }
      const rateScope = `verify:${userId}:${school.id}`;
      const rateCheck = await checkScopedSecretRateLimit(db, rateScope, now);
      if (rateCheck.locked) {
        return errorResponse(
          `Trop de tentatives incorrectes. Réessayez dans ${rateCheck.waitMins} minute(s).`,
          429,
          origin
        );
      }
      const teachersRes: any = await db
        .prepare(`SELECT * FROM nf_school_teachers WHERE school_space_id = ? AND status = 'active' LIMIT 50`)
        .bind(school.id)
        .all();
      const candidates = teachersRes?.results || [];
      for (const cand of candidates) {
        if (cand.locked_until && Number(cand.locked_until) > now) continue;
        if (await verifySecretCode(secretCode, cand.secret_code_salt, cand.secret_code_hash)) {
          matchedTeacher = cand;
          break;
        }
      }
      if (!matchedTeacher) {
        await recordScopedSecretFailure(db, rateScope, now);
        return errorResponse("Identifiant secret non reconnu dans cet établissement. Vérifiez le code remis par la direction.", 401, origin);
      }
      await clearScopedSecretFailures(db, rateScope);
    } else {
      return errorResponse("Sélectionnez une école ou collez le lien reçu de l'école.", 400, origin);
    }

    if (!school || !matchedTeacher) {
      return errorResponse('Établissement ou professeur introuvable.', 404, origin);
    }

    // Sécurité stricte : empêcher un autre compte StudyCloud d'usurper un professeur déjà lié
    if (matchedTeacher.linked_user_id && String(matchedTeacher.linked_user_id) !== String(userId)) {
      return errorResponse(
        "Ce lien professeur appartient à un autre compte StudyCloud vérifié. Connectez-vous avec le compte StudyCloud enregistré par l'école.",
        403,
        origin
      );
    }

    // Réinitialiser les échecs et rattacher au compte StudyCloud si demandé (uniquement si non lié ou même utilisateur)
    await db
      .prepare(
        `UPDATE nf_school_teachers
         SET failed_attempts = 0, locked_until = NULL,
             linked_user_id = CASE WHEN ? = 1 AND (linked_user_id IS NULL OR linked_user_id = '') THEN ? ELSE linked_user_id END,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(rememberLink ? 1 : 0, userId, now, matchedTeacher.id)
      .run();

    const [structureRes, logoUrl] = await Promise.all([
      db
        .prepare(
          `SELECT * FROM nf_school_structure WHERE school_space_id = ? ORDER BY academic_year DESC, kind ASC, sort_order ASC, name ASC`
        )
        .bind(school.id)
        .all(),
      createSignedMediaPath(school.logo_r2_key, jwtSecret),
    ]);

    return jsonResponse(
      {
        success: true,
        school: {
          id: school.id,
          schoolCode: school.school_code,
          name: school.name,
          shortName: school.short_name || '',
          city: school.city || '',
          country: school.country || '',
          activeAcademicYear: school.active_academic_year,
          gradingScale: Number(school.grading_scale || 20),
          brandColor: school.brand_color || '#00313d',
          logoUrl,
        },
        teacher: {
          id: matchedTeacher.id,
          fullName: matchedTeacher.full_name,
          speciality: matchedTeacher.speciality || '',
          assignedClasses: parseJsonArray(matchedTeacher.assigned_classes_json),
          assignedSubjects: parseJsonArray(matchedTeacher.assigned_subjects_json),
          assignments: parseTeacherAssignments(matchedTeacher.assignments_json),
        },
        structure: structureRes?.results || [],
      },
      200,
      origin
    );
  }

  if (path === '/api/noteflow/teacher/submit' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const schoolSpaceId = String(body.schoolSpaceId || '').trim();
    const teacherId = String(body.teacherId || '').trim();
    const secretCode = normalizeSecretCodeInput(body.secretCode || '');

    if (!schoolSpaceId) {
      return errorResponse('Identifiant établissement requis.', 400, origin);
    }
    const school: any = await db
      .prepare(`SELECT * FROM nf_school_spaces WHERE id = ? AND status = 'active' LIMIT 1`)
      .bind(schoolSpaceId)
      .first();
    if (!school) {
      return errorResponse('Établissement introuvable ou inactif.', 404, origin);
    }

    let teacher: any = null;
    const nowSubmit = Date.now();
    if (teacherId) {
      const candidate: any = await db
        .prepare(`SELECT * FROM nf_school_teachers WHERE id = ? AND school_space_id = ? AND status = 'active' LIMIT 1`)
        .bind(teacherId, school.id)
        .first();
      if (candidate) {
        const isAlreadyLinked = candidate.linked_user_id && String(candidate.linked_user_id) === userId;
        if (isAlreadyLinked) {
          teacher = candidate;
        } else if (secretCode) {
          if (candidate.locked_until && Number(candidate.locked_until) > nowSubmit) {
            return errorResponse('Accès temporairement verrouillé suite à plusieurs codes erronés.', 429, origin);
          }
          const isCodeValid = await verifySecretCode(secretCode, candidate.secret_code_salt, candidate.secret_code_hash);
          if (isCodeValid) {
            teacher = candidate;
            if (Number(candidate.failed_attempts || 0) > 0 || candidate.locked_until) {
              await db
                .prepare(`UPDATE nf_school_teachers SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`)
                .bind(nowSubmit, candidate.id)
                .run();
            }
          } else {
            const nextFails = Number(candidate.failed_attempts || 0) + 1;
            const lockUntil = nextFails >= MAX_FAILED_ATTEMPTS ? nowSubmit + LOCKOUT_MS : null;
            await db
              .prepare(`UPDATE nf_school_teachers SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`)
              .bind(nextFails, lockUntil, nowSubmit, candidate.id)
              .run();
          }
        }
      }
    } else if (secretCode) {
      const submitScope = `submit:${userId}:${school.id}`;
      const rateCheck = await checkScopedSecretRateLimit(db, submitScope, nowSubmit);
      if (rateCheck.locked) {
        return errorResponse(`Trop de tentatives incorrectes. Réessayez dans ${rateCheck.waitMins} minute(s).`, 429, origin);
      }
      const res: any = await db
        .prepare(`SELECT * FROM nf_school_teachers WHERE school_space_id = ? AND status = 'active' LIMIT 50`)
        .bind(school.id)
        .all();
      for (const cand of res?.results || []) {
        if (cand.locked_until && Number(cand.locked_until) > nowSubmit) continue;
        if (await verifySecretCode(secretCode, cand.secret_code_salt, cand.secret_code_hash)) {
          teacher = cand;
          break;
        }
      }
      if (!teacher) {
        await recordScopedSecretFailure(db, submitScope, nowSubmit);
      } else {
        await clearScopedSecretFailures(db, submitScope);
      }
    }

    if (!teacher) {
      return errorResponse("Accès professeur non vérifié ou révoqué. Saisissez à nouveau votre code secret.", 401, origin);
    }
    if (teacher.linked_user_id && String(teacher.linked_user_id) !== String(userId)) {
      return errorResponse(
        "Accès refusé : ce profil professeur est strictement lié à un autre compte StudyCloud.",
        403,
        origin
      );
    }

    return await processGradeSubmission({
      deps,
      school,
      teacher,
      senderUserId: userId,
      body,
      origin,
    });
  }

  // --------------------------------------------------------------------------
  // D. GESTION DES ESPACES ÉCOLE (/api/noteflow/schools...)
  // --------------------------------------------------------------------------

  // GET /api/noteflow/schools — Liste des Espaces École où l'utilisateur est membre
  if (path === '/api/noteflow/schools' && method === 'GET') {
    const res: any = await db
      .prepare(
        `SELECT sp.*, m.role AS my_role,
           (SELECT COUNT(*) FROM nf_school_teachers t WHERE t.school_space_id = sp.id AND t.status = 'active') AS teachers_count,
           (SELECT COUNT(*) FROM nf_school_structure st WHERE st.school_space_id = sp.id AND st.kind = 'class') AS classes_count,
           (SELECT COUNT(*) FROM nf_grade_submissions sub WHERE sub.school_space_id = sp.id AND sub.status = 'submitted') AS pending_count,
           (SELECT COUNT(*) FROM nf_grade_submissions sub WHERE sub.school_space_id = sp.id AND sub.status = 'validated') AS validated_count,
           (SELECT COUNT(*) FROM nf_grade_submissions sub WHERE sub.school_space_id = sp.id AND sub.status = 'needs_revision') AS revision_count
         FROM nf_school_spaces sp
         INNER JOIN nf_school_members m ON m.school_space_id = sp.id AND m.user_id = ? AND m.status = 'active'
         WHERE sp.status = 'active'
         ORDER BY sp.created_at DESC`
      )
      .bind(userId)
      .all();

    const schools = await Promise.all(
      (res?.results || []).map(async (s: any) => ({
        id: s.id,
        ownerUserId: s.owner_user_id,
        schoolCode: s.school_code,
        name: s.name,
        shortName: s.short_name || '',
        motto: s.motto || '',
        country: s.country || '',
        city: s.city || '',
        district: s.district || '',
        address: s.address || '',
        phone: s.phone || '',
        email: s.email || '',
        ministryCode: s.ministry_code || '',
        activeAcademicYear: s.active_academic_year,
        gradingScale: Number(s.grading_scale || 20),
        brandColor: s.brand_color || '#00313d',
        logoUrl: await createSignedMediaPath(s.logo_r2_key, jwtSecret),
        myRole: s.my_role as SchoolRole,
        isCollaborator: String(s.owner_user_id) !== String(userId),
        stats: {
          teachersCount: Number(s.teachers_count || 0),
          classesCount: Number(s.classes_count || 0),
          pendingCount: Number(s.pending_count || 0),
          validatedCount: Number(s.validated_count || 0),
          revisionCount: Number(s.revision_count || 0),
        },
        createdAt: Number(s.created_at || 0),
        updatedAt: Number(s.updated_at || 0),
      }))
    );

    return jsonResponse({ success: true, schools }, 200, origin);
  }

  // POST /api/noteflow/schools — Créer un nouvel Espace École Officiel
  if (path === '/api/noteflow/schools' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 140);
    if (name.length < 2) {
      return errorResponse("Le nom de l'établissement doit contenir au moins 2 caractères.", 400, origin);
    }

    const schoolId = `nfsch_${crypto.randomUUID()}`;
    let schoolCode = generateSchoolCode(name);
    const activeAcademicYear = String(body.activeAcademicYear || '2026 - 2027').trim().slice(0, 40) || '2026 - 2027';
    const gradingScale = Math.max(5, Math.min(100, Number(body.gradingScale || 20) || 20));
    const brandColor = /^#[0-9a-fA-F]{6}$/.test(String(body.brandColor || '')) ? String(body.brandColor) : '#00313d';

    const creatorGuard = await evaluateUserBillingGuard(db, userId).catch(() => null);
    if (
      creatorGuard &&
      (creatorGuard.fullAccountBlocked ||
        creatorGuard.readOnlyBlocked ||
        creatorGuard.blockedSubscriptions.some((s) => s.productType === 'storage'))
    ) {
      return jsonResponse(
        {
          success: false,
          billingBlocked: true,
          code: 'BILLING_STORAGE_READ_ONLY',
          error:
            'Création impossible : votre compte ou abonnement de stockage est actuellement en lecture seule suite à la facturation.',
        },
        403,
        origin
      );
    }

    let logoR2Key: string | null = null;
    let logoSizeBytes = 0;

    if (body.logoBase64) {
      const bytes = decodeBase64ToBytes(body.logoBase64);
      const mime = bytes ? detectImageMime(bytes) : null;
      if (!bytes || !mime || bytes.byteLength > MAX_LOGO_BYTES) {
        return errorResponse('Logo invalide (PNG, JPG ou WebP, 600 Ko maximum).', 400, origin);
      }
      if (checkStorageQuota) {
        const quota = await checkStorageQuota(userId, bytes.byteLength + 4096);
        if (!quota.allowed) {
          return errorResponse(quota.error || 'Espace de stockage StudyCloud insuffisant pour créer cet établissement.', 413, origin, {
            code: 'STORAGE_QUOTA_EXCEEDED',
          });
        }
      }
      const bucket = getPrimaryBucket(rawEnv);
      if (bucket) {
        const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
        logoR2Key = `noteflow-schools/${schoolId}/logo.${ext}`;
        await bucket.put(logoR2Key, bytes, { httpMetadata: { contentType: mime } });
        logoSizeBytes = bytes.byteLength;
      }
    } else if (checkStorageQuota) {
      const quota = await checkStorageQuota(userId, 4096);
      if (!quota.allowed) {
        return errorResponse(quota.error || 'Espace de stockage StudyCloud insuffisant pour créer cet établissement.', 413, origin, {
          code: 'STORAGE_QUOTA_EXCEEDED',
        });
      }
    }

    // Assurer unicité du schoolCode
    const collision: any = await db
      .prepare(`SELECT id FROM nf_school_spaces WHERE school_code = ? LIMIT 1`)
      .bind(schoolCode)
      .first()
      .catch(() => null);
    if (collision) schoolCode = generateSchoolCode(name + randomHex(2));

    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO nf_school_spaces (
          id, owner_user_id, school_code, name, short_name, motto,
          country, city, district, address, phone, email, ministry_code,
          active_academic_year, grading_scale, logo_r2_key, logo_size_bytes, brand_color,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
      )
      .bind(
        schoolId,
        userId,
        schoolCode,
        name,
        String(body.shortName || '').trim().slice(0, 32),
        String(body.motto || '').trim().slice(0, 140),
        String(body.country || '').trim().slice(0, 80),
        String(body.city || '').trim().slice(0, 80),
        String(body.district || '').trim().slice(0, 80),
        String(body.address || '').trim().slice(0, 180),
        String(body.phone || '').trim().slice(0, 40),
        String(body.email || '').trim().slice(0, 120),
        String(body.ministryCode || '').trim().slice(0, 60),
        activeAcademicYear,
        gradingScale,
        logoR2Key,
        logoSizeBytes,
        brandColor,
        now,
        now
      )
      .run();

    // Enregistrer le créateur comme Directeur principal
    await db
      .prepare(
        `INSERT INTO nf_school_members (id, school_space_id, user_id, member_email, member_name, role, status, added_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'director', 'active', ?, ?, ?)`
      )
      .bind(
        `nfmem_${crypto.randomUUID()}`,
        schoolId,
        userId,
        String(authUser.email || '').toLowerCase(),
        String(authUser.name || 'Directeur').slice(0, 120),
        userId,
        now,
        now
      )
      .run();

    // Pré-remplir la structure de base (Trimestres + Niveaux/Matières standard) si demandé
    if (body.seedDefaultStructure !== false) {
      const defaultTerms = ['Trimestre 1', 'Trimestre 2', 'Trimestre 3'];
      const defaultLevels = Array.isArray(body.initialLevels) && body.initialLevels.length > 0
        ? body.initialLevels.map((l: any) => String(l).trim()).filter(Boolean).slice(0, 12)
        : ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale'];
      const defaultSubjects = Array.isArray(body.initialSubjects) && body.initialSubjects.length > 0
        ? body.initialSubjects.map((s: any) => String(s).trim()).filter(Boolean).slice(0, 20)
        : ['Mathématiques', 'Français', 'Physique-Chimie', 'SVT', 'Anglais', 'Histoire-Géographie'];

      let idx = 0;
      for (const t of defaultTerms) {
        await db
          .prepare(
            `INSERT INTO nf_school_structure (id, school_space_id, academic_year, kind, parent_id, name, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, 'term', NULL, ?, ?, ?, ?)`
          )
          .bind(`nfst_${crypto.randomUUID()}`, schoolId, activeAcademicYear, t, idx++, now, now)
          .run();
      }
      idx = 0;
      for (const lvl of defaultLevels) {
        await db
          .prepare(
            `INSERT INTO nf_school_structure (id, school_space_id, academic_year, kind, parent_id, name, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, 'level', NULL, ?, ?, ?, ?)`
          )
          .bind(`nfst_${crypto.randomUUID()}`, schoolId, activeAcademicYear, lvl, idx++, now, now)
          .run();
      }
      idx = 0;
      for (const subj of defaultSubjects) {
        await db
          .prepare(
            `INSERT INTO nf_school_structure (id, school_space_id, academic_year, kind, parent_id, name, coefficient, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, 'subject', NULL, ?, 1, ?, ?, ?)`
          )
          .bind(`nfst_${crypto.randomUUID()}`, schoolId, activeAcademicYear, subj, idx++, now, now)
          .run();
      }
    }

    await logAudit(db, schoolId, userId, actorLabel, 'school_created', schoolId, { name, schoolCode });
    if (recalculateUserStorage) recalculateUserStorage(userId).catch(() => {});

    return jsonResponse(
      {
        success: true,
        school: {
          id: schoolId,
          schoolCode,
          name,
          activeAcademicYear,
          myRole: 'director',
          logoUrl: await createSignedMediaPath(logoR2Key, jwtSecret),
        },
      },
      201,
      origin
    );
  }

  // Routes ciblant une école spécifique : /api/noteflow/schools/:schoolId/...
  const schoolMatch = path.match(/^\/api\/noteflow\/schools\/([a-zA-Z0-9_-]+)(?:\/(.*))?$/);
  if (schoolMatch) {
    const schoolId = schoolMatch[1];
    const subPath = schoolMatch[2] || '';

    const role = await getMemberRole(db, schoolId, userId);
    if (!role) {
      return errorResponse("Accès refusé : vous n'êtes pas membre administrateur de cet établissement.", 403, origin);
    }

    const school: any = await db
      .prepare(`SELECT * FROM nf_school_spaces WHERE id = ? AND status = 'active' LIMIT 1`)
      .bind(schoolId)
      .first();
    if (!school) {
      return errorResponse('Établissement introuvable.', 404, origin);
    }

    const schoolOwnerId = String(school.owner_user_id || userId);
    const isSchoolWrite = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    const isReadOnlyLookupPost = subPath === 'teachers/verify-studycloud-user';
    if (isSchoolWrite && !isReadOnlyLookupPost) {
      const ownerGuard = await evaluateUserBillingGuard(db, schoolOwnerId).catch(() => null);
      if (ownerGuard?.fullAccountBlocked) {
        return jsonResponse(
          {
            success: false,
            billingBlocked: true,
            code: 'BILLING_OWNER_ACCOUNT_BLOCKED',
            error:
              'L’espace établissement est temporairement suspendu suite à la facturation du compte créateur.',
          },
          403,
          origin
        );
      }
      if (
        method !== 'DELETE' &&
        !subPath.endsWith('/bulk-delete') &&
        ownerGuard &&
        (ownerGuard.readOnlyBlocked || ownerGuard.blockedSubscriptions.some((s) => s.productType === 'storage'))
      ) {
        return jsonResponse(
          {
            success: false,
            billingBlocked: true,
            code: 'BILLING_STORAGE_READ_ONLY',
            error:
              'L’espace établissement est actuellement en lecture seule suite à la facturation du stockage sur le compte créateur.',
          },
          403,
          origin
        );
      }
      if (
        method !== 'DELETE' &&
        !subPath.endsWith('/bulk-delete') &&
        subPath !== 'export-packs' &&
        checkStorageQuota
      ) {
        const q = await checkStorageQuota(schoolOwnerId, 2048);
        if (!q.allowed) {
          return errorResponse(
            q.error || 'Espace de stockage StudyCloud du créateur insuffisant pour enregistrer cette modification.',
            413,
            origin,
            { code: 'STORAGE_QUOTA_EXCEEDED' }
          );
        }
      }
    }

    const schoolResponse = await (async (): Promise<Response | null> => {

    // PUT /api/noteflow/schools/:id — Mettre à jour le profil de l'école (director / censor)
    if (!subPath && method === 'PUT') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Seul le Directeur ou le Censeur peut modifier les informations de l’école.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      let logoR2Key = school.logo_r2_key;
      let logoSizeBytes = Number(school.logo_size_bytes || 0);

      if (body.removeLogo) {
        const bucket = getPrimaryBucket(rawEnv);
        if (bucket && logoR2Key) await bucket.delete(logoR2Key).catch(() => {});
        logoR2Key = null;
        logoSizeBytes = 0;
      } else if (body.logoBase64) {
        const bytes = decodeBase64ToBytes(body.logoBase64);
        const mime = bytes ? detectImageMime(bytes) : null;
        if (!bytes || !mime || bytes.byteLength > MAX_LOGO_BYTES) {
          return errorResponse('Logo invalide (PNG, JPG ou WebP, 600 Ko maximum).', 400, origin);
        }
        if (checkStorageQuota) {
          const delta = Math.max(0, bytes.byteLength - logoSizeBytes);
          if (delta > 0) {
            const quota = await checkStorageQuota(String(school.owner_user_id), delta);
            if (!quota.allowed) {
              return errorResponse(quota.error || 'Espace de stockage insuffisant.', 413, origin, { code: 'STORAGE_QUOTA_EXCEEDED' });
            }
          }
        }
        const bucket = getPrimaryBucket(rawEnv);
        if (bucket) {
          const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
          const nextKey = `noteflow-schools/${schoolId}/logo_${Date.now()}.${ext}`;
          await bucket.put(nextKey, bytes, { httpMetadata: { contentType: mime } });
          if (logoR2Key && logoR2Key !== nextKey) await bucket.delete(logoR2Key).catch(() => {});
          logoR2Key = nextKey;
          logoSizeBytes = bytes.byteLength;
        }
      }

      const nextName = body.name !== undefined ? String(body.name).trim().slice(0, 140) : school.name;
      if (nextName.length < 2) return errorResponse('Nom établissement invalide.', 400, origin);
      const nextColor =
        body.brandColor && /^#[0-9a-fA-F]{6}$/.test(String(body.brandColor)) ? String(body.brandColor) : school.brand_color;

      await db
        .prepare(
          `UPDATE nf_school_spaces
           SET name = ?, short_name = ?, motto = ?, country = ?, city = ?, district = ?,
               address = ?, phone = ?, email = ?, ministry_code = ?, active_academic_year = ?,
               grading_scale = ?, logo_r2_key = ?, logo_size_bytes = ?, brand_color = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          nextName,
          body.shortName !== undefined ? String(body.shortName).trim().slice(0, 32) : school.short_name,
          body.motto !== undefined ? String(body.motto).trim().slice(0, 140) : school.motto,
          body.country !== undefined ? String(body.country).trim().slice(0, 80) : school.country,
          body.city !== undefined ? String(body.city).trim().slice(0, 80) : school.city,
          body.district !== undefined ? String(body.district).trim().slice(0, 80) : school.district,
          body.address !== undefined ? String(body.address).trim().slice(0, 180) : school.address,
          body.phone !== undefined ? String(body.phone).trim().slice(0, 40) : school.phone,
          body.email !== undefined ? String(body.email).trim().slice(0, 120) : school.email,
          body.ministryCode !== undefined ? String(body.ministryCode).trim().slice(0, 60) : school.ministry_code,
          body.activeAcademicYear !== undefined ? String(body.activeAcademicYear).trim().slice(0, 40) : school.active_academic_year,
          body.gradingScale !== undefined ? Math.max(5, Math.min(100, Number(body.gradingScale) || 20)) : school.grading_scale,
          logoR2Key,
          logoSizeBytes,
          nextColor,
          Date.now(),
          schoolId
        )
        .run();

      await logAudit(db, schoolId, userId, actorLabel, 'school_updated', schoolId, { nextName });
      if (recalculateUserStorage) recalculateUserStorage(String(school.owner_user_id)).catch(() => {});
      return jsonResponse({ success: true, logoUrl: await createSignedMediaPath(logoR2Key, jwtSecret) }, 200, origin);
    }

    // DELETE /api/noteflow/schools/:id — Supprimer l'espace école (propriétaire fondateur uniquement)
    if (!subPath && method === 'DELETE') {
      if (role !== 'director' || String(school.owner_user_id) !== String(userId)) {
        return errorResponse("Seul le Directeur propriétaire créateur peut supprimer l'espace établissement.", 403, origin);
      }
      const bucket = getPrimaryBucket(rawEnv);
      if (bucket) {
        if (school.logo_r2_key) await bucket.delete(school.logo_r2_key).catch(() => {});
        const subFiles: any = await db
          .prepare(`SELECT pdf_r2_key, word_r2_key, excel_r2_key, extra_r2_key FROM nf_grade_submissions WHERE school_space_id = ?`)
          .bind(schoolId)
          .all()
          .catch(() => ({ results: [] }));
        for (const sf of subFiles?.results || []) {
          for (const k of [sf.pdf_r2_key, sf.word_r2_key, sf.excel_r2_key, sf.extra_r2_key]) {
            if (k) await bucket.delete(k).catch(() => {});
          }
        }
        const packFiles: any = await db
          .prepare(`SELECT excel_r2_key, pdf_r2_key, word_r2_key FROM nf_official_export_packs WHERE school_space_id = ?`)
          .bind(schoolId)
          .all()
          .catch(() => ({ results: [] }));
        for (const pf of packFiles?.results || []) {
          for (const k of [pf.excel_r2_key, pf.pdf_r2_key, pf.word_r2_key]) {
            if (k) await bucket.delete(k).catch(() => {});
          }
        }
      }
      await db.prepare(`DELETE FROM nf_official_export_packs WHERE school_space_id = ?`).bind(schoolId).run().catch(() => {});
      await db.prepare(`DELETE FROM nf_grade_submissions WHERE school_space_id = ?`).bind(schoolId).run();
      await db.prepare(`DELETE FROM nf_school_teachers WHERE school_space_id = ?`).bind(schoolId).run();
      await db.prepare(`DELETE FROM nf_school_structure WHERE school_space_id = ?`).bind(schoolId).run();
      await db.prepare(`DELETE FROM nf_school_members WHERE school_space_id = ?`).bind(schoolId).run();
      await db.prepare(`DELETE FROM nf_submission_audit_logs WHERE school_space_id = ?`).bind(schoolId).run();
      await db.prepare(`DELETE FROM nf_school_spaces WHERE id = ?`).bind(schoolId).run();
      if (recalculateUserStorage) recalculateUserStorage(String(school.owner_user_id)).catch(() => {});
      return jsonResponse({ success: true }, 200, origin);
    }

    // GET /api/noteflow/schools/:id/workspace — Charger l'espace complet
    if (subPath === 'workspace' && method === 'GET') {
      const [membersRes, structureRes, teachersRes, subsRes, logsRes, logoUrl] = await Promise.all([
        db
          .prepare(`SELECT * FROM nf_school_members WHERE school_space_id = ? AND status = 'active' ORDER BY created_at ASC`)
          .bind(schoolId)
          .all(),
        db
          .prepare(
            `SELECT * FROM nf_school_structure WHERE school_space_id = ? ORDER BY academic_year DESC, kind ASC, sort_order ASC, name ASC`
          )
          .bind(schoolId)
          .all(),
        db
          .prepare(`SELECT * FROM nf_school_teachers WHERE school_space_id = ? ORDER BY created_at DESC`)
          .bind(schoolId)
          .all(),
        db
          .prepare(
            `SELECT s.*, sp.name AS school_name, sp.school_code AS school_code
             FROM nf_grade_submissions s
             INNER JOIN nf_school_spaces sp ON sp.id = s.school_space_id
             WHERE s.school_space_id = ?
             ORDER BY s.created_at DESC
             LIMIT 400`
          )
          .bind(schoolId)
          .all(),
        db
          .prepare(`SELECT * FROM nf_submission_audit_logs WHERE school_space_id = ? ORDER BY created_at DESC LIMIT 60`)
          .bind(schoolId)
          .all(),
        createSignedMediaPath(school.logo_r2_key, jwtSecret),
      ]);

      const submissions = await Promise.all(
        (subsRes?.results || []).map((r: any) => formatSubmissionRow(r, jwtSecret))
      );

      const teachers = (teachersRes?.results || []).map((t: any) => ({
        id: t.id,
        schoolSpaceId: t.school_space_id,
        fullName: t.full_name,
        email: t.email || '',
        phone: t.phone || '',
        speciality: t.speciality || '',
        assignedClasses: parseJsonArray(t.assigned_classes_json),
        assignedSubjects: parseJsonArray(t.assigned_subjects_json),
        assignments: parseTeacherAssignments(t.assignments_json),
        secretCodeHint: t.secret_code_hint || '•••',
        dropLinkToken: role === 'secretary' ? null : t.drop_link_token,
        dropLinkActive: Number(t.drop_link_active || 0) === 1,
        status: t.status || 'active',
        isLinkedToAccount: Boolean(t.linked_user_id),
        createdAt: Number(t.created_at || 0),
        updatedAt: Number(t.updated_at || 0),
      }));

      return jsonResponse(
        {
          success: true,
          myRole: role,
          school: {
            id: school.id,
            ownerUserId: school.owner_user_id,
            schoolCode: school.school_code,
            name: school.name,
            shortName: school.short_name || '',
            motto: school.motto || '',
            country: school.country || '',
            city: school.city || '',
            district: school.district || '',
            address: school.address || '',
            phone: school.phone || '',
            email: school.email || '',
            ministryCode: school.ministry_code || '',
            activeAcademicYear: school.active_academic_year,
            gradingScale: Number(school.grading_scale || 20),
            brandColor: school.brand_color || '#00313d',
            logoUrl,
            createdAt: Number(school.created_at || 0),
          },
          members: (membersRes?.results || []).map((m: any) => ({
            id: m.id,
            userId: m.user_id,
            email: m.member_email,
            name: m.member_name,
            role: m.role,
            createdAt: Number(m.created_at || 0),
          })),
          structure: structureRes?.results || [],
          teachers,
          submissions,
          auditLogs: (logsRes?.results || []).map((l: any) => ({
            id: l.id,
            actorLabel: l.actor_label,
            action: l.action,
            targetId: l.target_id,
            details: (() => {
              try {
                return JSON.parse(l.details_json || '{}');
              } catch {
                return {};
              }
            })(),
            createdAt: Number(l.created_at || 0),
          })),
        },
        200,
        origin
      );
    }

    // ------------------------------------------------------------------------
    // ÉQUIPE ADMINISTRATIVE (Directeur uniquement)
    // ------------------------------------------------------------------------
    if (subPath === 'members/bulk-delete' && method === 'POST') {
      if (role !== 'director') {
        return errorResponse("Seul le Directeur principal peut retirer des collaborateurs administratifs.", 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const ids: string[] = Array.isArray(body.ids)
        ? body.ids.map((v: any) => String(v || '').trim()).filter((v: string) => /^[a-zA-Z0-9_-]+$/.test(v)).slice(0, 100)
        : [];
      if (ids.length === 0) return errorResponse('Aucun collaborateur sélectionné.', 400, origin);
      let deletedCount = 0;
      for (const mid of ids) {
        const existing: any = await db
          .prepare(`SELECT id, user_id FROM nf_school_members WHERE id = ? AND school_space_id = ? LIMIT 1`)
          .bind(mid, schoolId)
          .first()
          .catch(() => null);
        if (!existing || String(existing.user_id) === String(school.owner_user_id)) continue;
        await db.prepare(`DELETE FROM nf_school_members WHERE id = ? AND school_space_id = ?`).bind(mid, schoolId).run();
        deletedCount++;
      }
      await logAudit(db, schoolId, userId, actorLabel, 'members_bulk_deleted', schoolId, { count: deletedCount });
      return jsonResponse({ success: true, deletedCount }, 200, origin);
    }

    if (subPath === 'members' && method === 'POST') {
      if (role !== 'director') {
        return errorResponse("Seul le Directeur principal peut inviter des collaborateurs administratifs.", 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const memberFullName = String(body.fullName || body.name || '').trim().slice(0, 120);
      const memberEmail = String(body.email || '').trim().toLowerCase();
      const memberRole = ['censor', 'secretary', 'director'].includes(String(body.role)) ? String(body.role) : 'secretary';
      if (memberFullName.length < 2) {
        return errorResponse('Le nom complet StudyCloud du collaborateur est obligatoire.', 400, origin);
      }
      if (!memberEmail || !memberEmail.includes('@')) {
        return errorResponse('Adresse email StudyCloud valide requise.', 400, origin);
      }

      const foundUser: any = await db
        .prepare(`SELECT id, name, email FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1`)
        .bind(memberEmail)
        .first()
        .catch(() => null);
      if (!foundUser?.id) {
        return errorResponse(
          "Aucun compte StudyCloud trouvé avec cette adresse email. Le collaborateur doit d'abord créer son compte StudyCloud.",
          404,
          origin
        );
      }
      if (
        foundUser.name &&
        normalizeNameForComparison(memberFullName) !== normalizeNameForComparison(foundUser.name)
      ) {
        return errorResponse(
          "Le nom saisi ne correspond pas au nom enregistré sur ce compte StudyCloud. Vérifiez l'orthographe exacte avec le collaborateur.",
          400,
          origin
        );
      }

      const canonicalName = String(foundUser.name || memberFullName).trim();
      const now = Date.now();
      const memId = `nfmem_${crypto.randomUUID()}`;
      await db
        .prepare(
          `INSERT INTO nf_school_members (id, school_space_id, user_id, member_email, member_name, role, status, added_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
           ON CONFLICT(school_space_id, user_id) DO UPDATE SET
             role = excluded.role,
             status = 'active',
             member_name = excluded.member_name,
             updated_at = excluded.updated_at`
        )
        .bind(memId, schoolId, foundUser.id, foundUser.email, canonicalName, memberRole, userId, now, now)
        .run();

      await logAudit(db, schoolId, userId, actorLabel, 'member_added', foundUser.id, { email: foundUser.email, name: canonicalName, role: memberRole });
      return jsonResponse(
        {
          success: true,
          member: { id: memId, userId: foundUser.id, email: foundUser.email, name: canonicalName, role: memberRole },
        },
        201,
        origin
      );
    }

    const memberIdMatch = subPath.match(/^members\/([a-zA-Z0-9_-]+)$/);
    if (memberIdMatch) {
      if (role !== 'director') {
        return errorResponse("Seul le Directeur principal peut modifier l'équipe.", 403, origin);
      }
      const memberId = memberIdMatch[1];
      const existing: any = await db
        .prepare(`SELECT * FROM nf_school_members WHERE id = ? AND school_space_id = ? LIMIT 1`)
        .bind(memberId, schoolId)
        .first();
      if (!existing) return errorResponse('Collaborateur introuvable.', 404, origin);
      if (String(existing.user_id) === String(school.owner_user_id)) {
        return errorResponse('Impossible de retirer ou rétrograder le Directeur créateur de l’établissement.', 400, origin);
      }
      if (method === 'PUT') {
        const body: any = await request.json().catch(() => ({}));
        const nextRole = ['director', 'censor', 'secretary'].includes(String(body.role)) ? String(body.role) : existing.role;
        await db
          .prepare(`UPDATE nf_school_members SET role = ?, updated_at = ? WHERE id = ?`)
          .bind(nextRole, Date.now(), memberId)
          .run();
        await logAudit(db, schoolId, userId, actorLabel, 'member_role_updated', memberId, { nextRole });
        return jsonResponse({ success: true }, 200, origin);
      }
      if (method === 'DELETE') {
        await db.prepare(`DELETE FROM nf_school_members WHERE id = ? AND school_space_id = ?`).bind(memberId, schoolId).run();
        await logAudit(db, schoolId, userId, actorLabel, 'member_removed', memberId, { email: existing.member_email });
        return jsonResponse({ success: true }, 200, origin);
      }
    }

    // ------------------------------------------------------------------------
    // STRUCTURE SCOLAIRE (Niveaux, Classes, Périodes, Matières — director/censor)
    // ------------------------------------------------------------------------
    if (subPath === 'structure/apply-plan' && method === 'POST') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Permissions insuffisantes pour appliquer une structure scolaire.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const academicYear = String(body.academicYear || school.active_academic_year || '2026 - 2027').trim().slice(0, 40);
      const existingRes: any = await db
        .prepare(`SELECT * FROM nf_school_structure WHERE school_space_id = ? AND academic_year = ?`)
        .bind(schoolId, academicYear)
        .all();
      const existingRows: any[] = existingRes?.results || [];

      const existingKeySet = new Set<string>();
      const levelNameToId = new Map<string, string>();
      const classNameToId = new Map<string, string>();
      for (const r of existingRows) {
        const k = `${r.kind}|${r.parent_id || ''}|${String(r.name || '').trim().toLowerCase()}`;
        existingKeySet.add(k);
        if (r.kind === 'level') levelNameToId.set(String(r.name || '').trim().toLowerCase(), r.id);
        if (r.kind === 'class') classNameToId.set(String(r.name || '').trim().toLowerCase(), r.id);
      }

      let createdCount = 0;
      let skippedCount = 0;
      const now = Date.now();

      const insertIfMissing = async (
        kind: 'level' | 'class' | 'term' | 'subject',
        nameRaw: string,
        parentId: string | null,
        coefficient: number | null,
        sortOrder: number
      ): Promise<string | null> => {
        const name = String(nameRaw || '').trim().slice(0, 90);
        if (!name) return null;
        const k = `${kind}|${parentId || ''}|${name.toLowerCase()}`;
        if (existingKeySet.has(k)) {
          skippedCount++;
          if (kind === 'level') return levelNameToId.get(name.toLowerCase()) || null;
          if (kind === 'class') return classNameToId.get(name.toLowerCase()) || null;
          return null;
        }
        const id = `nfst_${crypto.randomUUID()}`;
        await db
          .prepare(
            `INSERT INTO nf_school_structure (id, school_space_id, academic_year, kind, parent_id, name, code, coefficient, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)`
          )
          .bind(id, schoolId, academicYear, kind, parentId, name, coefficient, sortOrder, now, now)
          .run();
        existingKeySet.add(k);
        if (kind === 'level') levelNameToId.set(name.toLowerCase(), id);
        if (kind === 'class') classNameToId.set(name.toLowerCase(), id);
        createdCount++;
        return id;
      };

      const levelsInput: any[] = Array.isArray(body.levels) ? body.levels.slice(0, 40) : [];
      for (let li = 0; li < levelsInput.length; li++) {
        const lvl = levelsInput[li];
        const lvlName = typeof lvl === 'string' ? lvl : String(lvl?.name || '').trim();
        if (!lvlName) continue;
        const levelId = await insertIfMissing('level', lvlName, null, null, li + 1);

        const clsList: any[] = Array.isArray(lvl?.classes) ? lvl.classes.slice(0, 30) : [];
        for (let ci = 0; ci < clsList.length; ci++) {
          const clsName = typeof clsList[ci] === 'string' ? clsList[ci] : String(clsList[ci]?.name || '').trim();
          if (!clsName) continue;
          await insertIfMissing('class', clsName, levelId, null, ci + 1);
        }

        const lvlSubjects: any[] = Array.isArray(lvl?.subjects) ? lvl.subjects.slice(0, 40) : [];
        for (let si = 0; si < lvlSubjects.length; si++) {
          const s = lvlSubjects[si];
          const sName = typeof s === 'string' ? s : String(s?.name || '').trim();
          if (!sName) continue;
          const coeff = s?.coefficient !== undefined && s?.coefficient !== null && s?.coefficient !== ''
            ? Math.max(0.5, Math.min(20, Number(s.coefficient) || 1))
            : 1;
          await insertIfMissing('subject', sName, levelId, coeff, si + 1);
        }
      }

      const termsInput: any[] = Array.isArray(body.terms) ? body.terms.slice(0, 12) : [];
      for (let ti = 0; ti < termsInput.length; ti++) {
        const tName = typeof termsInput[ti] === 'string' ? termsInput[ti] : String(termsInput[ti]?.name || '').trim();
        if (!tName) continue;
        await insertIfMissing('term', tName, null, null, ti + 1);
      }

      const globalSubjectsInput: any[] = Array.isArray(body.globalSubjects) ? body.globalSubjects.slice(0, 60) : [];
      for (let gi = 0; gi < globalSubjectsInput.length; gi++) {
        const gs = globalSubjectsInput[gi];
        const sName = typeof gs === 'string' ? gs : String(gs?.name || '').trim();
        if (!sName) continue;
        const coeff = gs?.coefficient !== undefined && gs?.coefficient !== null && gs?.coefficient !== ''
          ? Math.max(0.5, Math.min(20, Number(gs.coefficient) || 1))
          : 1;
        // Enregistrer dans le catalogue global (parent_id = null)
        await insertIfMissing('subject', sName, null, coeff, gi + 1);
        // Et affecter aux niveaux cibles éventuels
        const targetLevels: string[] = Array.isArray(gs?.targetLevels) ? gs.targetLevels : [];
        for (const tl of targetLevels) {
          const tid = levelNameToId.get(String(tl || '').trim().toLowerCase());
          if (tid) await insertIfMissing('subject', sName, tid, coeff, gi + 1);
        }
        const targetClasses: string[] = Array.isArray(gs?.targetClasses) ? gs.targetClasses : [];
        for (const tc of targetClasses) {
          const cid = classNameToId.get(String(tc || '').trim().toLowerCase());
          if (cid) await insertIfMissing('subject', sName, cid, coeff, gi + 1);
        }
      }

      const refreshedRes: any = await db
        .prepare(`SELECT * FROM nf_school_structure WHERE school_space_id = ? ORDER BY academic_year DESC, kind ASC, sort_order ASC, name ASC`)
        .bind(schoolId)
        .all();

      await logAudit(db, schoolId, userId, actorLabel, 'structure_plan_applied', schoolId, {
        academicYear,
        createdCount,
        skippedCount,
      });

      return jsonResponse(
        {
          success: true,
          createdCount,
          skippedCount,
          structure: refreshedRes?.results || [],
        },
        201,
        origin
      );
    }

    if (subPath === 'structure' && method === 'POST') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Permissions insuffisantes pour modifier la structure scolaire.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const items = Array.isArray(body.items) ? body.items : [body];
      const created: any[] = [];
      const now = Date.now();

      const existingRes: any = await db
        .prepare(`SELECT id, academic_year, kind, parent_id, name FROM nf_school_structure WHERE school_space_id = ?`)
        .bind(schoolId)
        .all();
      const existingKeys = new Set<string>(
        (existingRes?.results || []).map(
          (r: any) => `${r.academic_year}|${r.kind}|${r.parent_id || ''}|${String(r.name || '').trim().toLowerCase()}`
        )
      );

      const existingIdSet = new Set<string>(
        (existingRes?.results || []).map((r: any) => String(r.id || '')).filter(Boolean)
      );
      for (const item of items.slice(0, 200)) {
        const kind = String(item.kind || '').trim();
        const name = String(item.name || '').trim().slice(0, 90);
        if (!['level', 'class', 'term', 'subject'].includes(kind) || !name) continue;
        const academicYear = String(item.academicYear || school.active_academic_year || '2026 - 2027').trim().slice(0, 40);
        const rawParentId = item.parentId ? String(item.parentId).trim().slice(0, 80) : null;
        if (rawParentId && !existingIdSet.has(rawParentId)) continue;
        const parentId = rawParentId;
        const dedupKey = `${academicYear}|${kind}|${parentId || ''}|${name.toLowerCase()}`;
        if (existingKeys.has(dedupKey)) continue;
        existingKeys.add(dedupKey);
        const coeff =
          item.coefficient !== undefined && item.coefficient !== null && item.coefficient !== ''
            ? Math.max(0.5, Math.min(20, Number(item.coefficient) || 1))
            : null;
        const id = `nfst_${crypto.randomUUID()}`;
        await db
          .prepare(
            `INSERT INTO nf_school_structure (id, school_space_id, academic_year, kind, parent_id, name, code, coefficient, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(id, schoolId, academicYear, kind, parentId, name, String(item.code || '').slice(0, 24), coeff, Number(item.sortOrder || 0), now, now)
          .run();
        created.push({ id, school_space_id: schoolId, academic_year: academicYear, kind, parent_id: parentId, name, coefficient: coeff });
      }
      if (created.length === 0) return errorResponse('Aucun nouvel élément valide à enregistrer (ou déjà présents).', 400, origin);
      return jsonResponse({ success: true, items: created }, 201, origin);
    }

    if (subPath === 'structure/bulk-delete' && method === 'POST') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Permissions insuffisantes.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const ids: string[] = Array.isArray(body.ids)
        ? body.ids.map((v: any) => String(v || '').trim()).filter((v: string) => /^[a-zA-Z0-9_-]+$/.test(v)).slice(0, 120)
        : [];
      if (ids.length === 0) {
        return errorResponse('Aucun élément sélectionné à supprimer.', 400, origin);
      }
      for (const itemId of ids) {
        await db
          .prepare(`DELETE FROM nf_school_structure WHERE (id = ? OR parent_id = ?) AND school_space_id = ?`)
          .bind(itemId, itemId, schoolId)
          .run();
      }
      await logAudit(db, schoolId, userId, actorLabel, 'structure_bulk_deleted', schoolId, { count: ids.length });
      return jsonResponse({ success: true, deletedCount: ids.length }, 200, origin);
    }

    const structIdMatch = subPath.match(/^structure\/([a-zA-Z0-9_-]+)$/);
    if (structIdMatch && method === 'PUT') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Permissions insuffisantes pour modifier cet élément.', 403, origin);
      }
      const itemId = structIdMatch[1];
      const existing: any = await db
        .prepare(`SELECT * FROM nf_school_structure WHERE id = ? AND school_space_id = ? LIMIT 1`)
        .bind(itemId, schoolId)
        .first();
      if (!existing) return errorResponse('Élément introuvable.', 404, origin);

      const body: any = await request.json().catch(() => ({}));
      const nextName =
        body.name !== undefined ? String(body.name || '').trim().slice(0, 90) : existing.name;
      if (!nextName) return errorResponse('Le nom ne peut pas être vide.', 400, origin);
      const nextParentId =
        body.parentId !== undefined
          ? body.parentId
            ? String(body.parentId).trim().slice(0, 80)
            : null
          : existing.parent_id;
      if (nextParentId && nextParentId !== existing.parent_id) {
        const validParent: any = await db
          .prepare(`SELECT id FROM nf_school_structure WHERE id = ? AND school_space_id = ? LIMIT 1`)
          .bind(nextParentId, schoolId)
          .first()
          .catch(() => null);
        if (!validParent?.id) {
          return errorResponse('Élément parent introuvable dans cet établissement.', 400, origin);
        }
      }
      const nextCoeff =
        body.coefficient !== undefined
          ? body.coefficient !== null && body.coefficient !== ''
            ? Math.max(0.5, Math.min(20, Number(body.coefficient) || 1))
            : null
          : existing.coefficient;
      const nextCode =
        body.code !== undefined ? String(body.code || '').trim().slice(0, 24) : existing.code || '';

      await db
        .prepare(
          `UPDATE nf_school_structure
           SET name = ?, parent_id = ?, coefficient = ?, code = ?, updated_at = ?
           WHERE id = ? AND school_space_id = ?`
        )
        .bind(nextName, nextParentId, nextCoeff, nextCode, Date.now(), itemId, schoolId)
        .run();

      await logAudit(db, schoolId, userId, actorLabel, 'structure_item_updated', itemId, {
        kind: existing.kind,
        oldName: existing.name,
        nextName,
        nextCoeff,
      });

      return jsonResponse(
        {
          success: true,
          item: {
            ...existing,
            name: nextName,
            parent_id: nextParentId,
            coefficient: nextCoeff,
            code: nextCode,
          },
        },
        200,
        origin
      );
    }

    if (structIdMatch && method === 'DELETE') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Permissions insuffisantes.', 403, origin);
      }
      const itemId = structIdMatch[1];
      await db.prepare(`DELETE FROM nf_school_structure WHERE (id = ? OR parent_id = ?) AND school_space_id = ?`).bind(itemId, itemId, schoolId).run();
      await logAudit(db, schoolId, userId, actorLabel, 'structure_item_deleted', itemId, {});
      return jsonResponse({ success: true }, 200, origin);
    }

    // ------------------------------------------------------------------------
    // GESTION DES PROFESSEURS & CODES SECRETS / LIENS (director / censor)
    // ------------------------------------------------------------------------
    if (subPath === 'teachers/verify-studycloud-user' && method === 'POST') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Permissions insuffisantes.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const email = String(body.email || '').trim().toLowerCase();
      const fullName = String(body.fullName || '').trim();
      if (!email || !email.includes('@')) {
        return errorResponse('Saisissez une adresse email StudyCloud valide.', 400, origin);
      }
      const foundUser: any = await db
        .prepare(`SELECT id, name, email FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1`)
        .bind(email)
        .first()
        .catch(() => null);
      if (!foundUser?.id) {
        return errorResponse(
          "Aucun compte StudyCloud trouvé avec cet email. Demandez au professeur de créer son compte StudyCloud d'abord.",
          404,
          origin
        );
      }
      const hasFullNameInput = fullName.length >= 2;
      const nameMatches =
        hasFullNameInput &&
        (!foundUser.name ||
          normalizeNameForComparison(fullName) === normalizeNameForComparison(foundUser.name));
      return jsonResponse(
        {
          success: true,
          verified: nameMatches,
          studyCloudEmail: foundUser.email,
          studyCloudName: nameMatches ? foundUser.name || '' : '',
          nameMatches,
          message: !hasFullNameInput
            ? 'Compte StudyCloud détecté. Saisissez le nom complet du professeur pour confirmer la correspondance.'
            : nameMatches
            ? 'Compte StudyCloud vérifié : nom et email correspondent.'
            : "Compte StudyCloud trouvé pour cet email, mais le nom ne correspond pas exactement au profil StudyCloud.",
        },
        200,
        origin
      );
    }

    if (subPath === 'teachers/bulk-delete' && method === 'POST') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Seul le Directeur ou le Censeur peut supprimer des professeurs.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const ids: string[] = Array.isArray(body.ids)
        ? body.ids.map((v: any) => String(v || '').trim()).filter((v: string) => /^[a-zA-Z0-9_-]+$/.test(v)).slice(0, 100)
        : [];
      if (ids.length === 0) return errorResponse('Aucun professeur sélectionné.', 400, origin);
      for (const tid of ids) {
        await db.prepare(`DELETE FROM nf_school_teachers WHERE id = ? AND school_space_id = ?`).bind(tid, schoolId).run();
      }
      await logAudit(db, schoolId, userId, actorLabel, 'teachers_bulk_deleted', schoolId, { count: ids.length });
      return jsonResponse({ success: true, deletedCount: ids.length }, 200, origin);
    }

    if (subPath === 'teachers' && method === 'POST') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Seul le Directeur ou le Censeur peut ajouter un professeur.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const fullName = String(body.fullName || '').trim().slice(0, 120);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      if (fullName.length < 2) {
        return errorResponse('Le nom complet StudyCloud du professeur est obligatoire.', 400, origin);
      }
      if (!email || !email.includes('@')) {
        return errorResponse("L'adresse email du compte StudyCloud du professeur est obligatoire.", 400, origin);
      }

      // Vérification stricte de l'existence du compte StudyCloud + correspondance du nom
      const foundUser: any = await db
        .prepare(`SELECT id, name, email FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1`)
        .bind(email)
        .first()
        .catch(() => null);
      if (!foundUser?.id) {
        return errorResponse(
          "Aucun compte StudyCloud n'existe avec cette adresse email. Le professeur doit d'abord créer son compte StudyCloud.",
          404,
          origin
        );
      }
      if (
        foundUser.name &&
        normalizeNameForComparison(fullName) !== normalizeNameForComparison(foundUser.name)
      ) {
        return errorResponse(
          "Le nom saisi ne correspond pas au nom enregistré sur ce compte StudyCloud. Vérifiez l'orthographe exacte avec le professeur.",
          400,
          origin
        );
      }

      // Éviter les doublons du même compte StudyCloud dans le même établissement
      const dupTeacher: any = await db
        .prepare(`SELECT id FROM nf_school_teachers WHERE school_space_id = ? AND (linked_user_id = ? OR LOWER(TRIM(email)) = ?) LIMIT 1`)
        .bind(schoolId, foundUser.id, email)
        .first()
        .catch(() => null);
      if (dupTeacher?.id) {
        return errorResponse(
          'Ce professeur est déjà enregistré dans cet établissement. Utilisez « Modifier » pour ajuster ses affectations.',
          409,
          origin
        );
      }

      const rawCustomCode = body.customSecretCode ? normalizeSecretCodeInput(body.customSecretCode) : '';
      if (rawCustomCode && rawCustomCode.length < 6) {
        return errorResponse("L'identifiant secret personnalisé doit comporter au moins 6 caractères.", 400, origin);
      }
      const plainSecretCode = rawCustomCode || generateReadableSecretCode();
      const { hash, salt, hint } = await hashSecretCode(plainSecretCode);
      const dropLinkToken = randomHex(24);
      const teacherId = `nftch_${crypto.randomUUID()}`;
      const assignments = parseTeacherAssignments(body.assignments);
      const { assignedClasses, assignedSubjects } = deriveTeacherAssignedArrays(
        assignments,
        body.assignedClasses,
        body.assignedSubjects
      );
      const verifiedName = String(foundUser.name || fullName).trim().slice(0, 120);
      const verifiedEmail = String(foundUser.email || email).trim().toLowerCase().slice(0, 120);
      const now = Date.now();

      await db
        .prepare(
          `INSERT INTO nf_school_teachers (
            id, school_space_id, linked_user_id, full_name, email, phone, speciality,
            assigned_classes_json, assigned_subjects_json, assignments_json,
            secret_code_hash, secret_code_salt, secret_code_hint,
            drop_link_token, drop_link_active, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?)`
        )
        .bind(
          teacherId,
          schoolId,
          String(foundUser.id),
          verifiedName,
          verifiedEmail,
          String(body.phone || '').trim().slice(0, 40),
          String(body.speciality || '').trim().slice(0, 90),
          JSON.stringify(assignedClasses),
          JSON.stringify(assignedSubjects),
          JSON.stringify(assignments),
          hash,
          salt,
          hint,
          dropLinkToken,
          now,
          now
        )
        .run();

      await logAudit(db, schoolId, userId, actorLabel, 'teacher_created', teacherId, {
        fullName: verifiedName,
        email: verifiedEmail,
        linkedUserId: foundUser.id,
      });

      return jsonResponse(
        {
          success: true,
          teacher: {
            id: teacherId,
            schoolSpaceId: schoolId,
            fullName: verifiedName,
            email: verifiedEmail,
            phone: String(body.phone || '').trim(),
            speciality: String(body.speciality || '').trim(),
            assignedClasses,
            assignedSubjects,
            assignments,
            secretCodeHint: hint,
            dropLinkToken,
            dropLinkActive: true,
            status: 'active',
            isLinkedToAccount: true,
            createdAt: now,
          },
          /** Affiché UNE SEULE FOIS à la création pour remise au professeur */
          issuedSecretCode: plainSecretCode,
        },
        201,
        origin
      );
    }

    const teacherIdMatch = subPath.match(/^teachers\/([a-zA-Z0-9_-]+)$/);
    if (teacherIdMatch) {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Seul le Directeur ou le Censeur peut modifier un professeur.', 403, origin);
      }
      const teacherId = teacherIdMatch[1];
      const existing: any = await db
        .prepare(`SELECT * FROM nf_school_teachers WHERE id = ? AND school_space_id = ? LIMIT 1`)
        .bind(teacherId, schoolId)
        .first();
      if (!existing) return errorResponse('Professeur introuvable.', 404, origin);

      if (method === 'PUT') {
        const body: any = await request.json().catch(() => ({}));
        const now = Date.now();
        let nextHash = existing.secret_code_hash;
        let nextSalt = existing.secret_code_salt;
        let nextHint = existing.secret_code_hint;
        let issuedSecretCode: string | null = null;
        let nextLinkedUserId = existing.linked_user_id;
        let nextFullName = body.fullName !== undefined ? String(body.fullName).trim().slice(0, 120) : existing.full_name;
        let nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase().slice(0, 120) : existing.email;

        const identityChanged =
          (body.email !== undefined && nextEmail !== String(existing.email || '').trim().toLowerCase()) ||
          (body.fullName !== undefined && nextFullName !== String(existing.full_name || '').trim());

        if (identityChanged) {
          if (!nextFullName || nextFullName.length < 2) {
            return errorResponse('Le nom complet StudyCloud du professeur est obligatoire.', 400, origin);
          }
          if (!nextEmail || !nextEmail.includes('@')) {
            return errorResponse("L'adresse email du compte StudyCloud du professeur est obligatoire.", 400, origin);
          }
          const foundUser: any = await db
            .prepare(`SELECT id, name, email FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1`)
            .bind(nextEmail)
            .first()
            .catch(() => null);
          if (!foundUser?.id) {
            return errorResponse(
              "Aucun compte StudyCloud n'existe avec cette adresse email. Le professeur doit d'abord créer son compte StudyCloud.",
              404,
              origin
            );
          }
          if (
            foundUser.name &&
            normalizeNameForComparison(nextFullName) !== normalizeNameForComparison(foundUser.name)
          ) {
            return errorResponse(
              "Le nom saisi ne correspond pas au nom enregistré sur ce compte StudyCloud. Vérifiez l'orthographe exacte avec le professeur.",
              400,
              origin
            );
          }
          const dupTeacher: any = await db
            .prepare(
              `SELECT id FROM nf_school_teachers WHERE school_space_id = ? AND id != ? AND (linked_user_id = ? OR LOWER(TRIM(email)) = ?) LIMIT 1`
            )
            .bind(schoolId, teacherId, foundUser.id, nextEmail)
            .first()
            .catch(() => null);
          if (dupTeacher?.id) {
            return errorResponse('Ce compte StudyCloud est déjà enregistré pour un autre professeur dans cette école.', 409, origin);
          }
          nextFullName = String(foundUser.name || nextFullName).trim().slice(0, 120);
          nextEmail = String(foundUser.email || nextEmail).trim().toLowerCase().slice(0, 120);
          nextLinkedUserId = String(foundUser.id);
        }

        if (body.rotateSecretCode || body.customSecretCode) {
          const custom = body.customSecretCode ? normalizeSecretCodeInput(body.customSecretCode) : '';
          if (custom && custom.length < 6) {
            return errorResponse("L'identifiant secret doit contenir au moins 6 caractères.", 400, origin);
          }
          issuedSecretCode = custom || generateReadableSecretCode();
          const hashed = await hashSecretCode(issuedSecretCode);
          nextHash = hashed.hash;
          nextSalt = hashed.salt;
          nextHint = hashed.hint;
        }

        const nextDropToken = body.rotateDropLink ? randomHex(24) : existing.drop_link_token;
        const nextDropActive =
          body.dropLinkActive !== undefined ? (body.dropLinkActive ? 1 : 0) : Number(existing.drop_link_active || 1);
        const nextStatus =
          body.status && ['active', 'suspended'].includes(String(body.status)) ? String(body.status) : existing.status;

        // Si réactivé sans linked_user_id, tenter de relier automatiquement via l'email StudyCloud vérifié
        if (nextStatus === 'active' && !nextLinkedUserId && nextEmail && nextEmail.includes('@')) {
          const matchedUser: any = await db
            .prepare(`SELECT id FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1`)
            .bind(nextEmail.toLowerCase())
            .first()
            .catch(() => null);
          if (matchedUser?.id) nextLinkedUserId = String(matchedUser.id);
        }

        const nextAssignmentsList =
          body.assignments !== undefined
            ? parseTeacherAssignments(body.assignments)
            : parseTeacherAssignments(existing.assignments_json);
        const derived =
          body.assignments !== undefined
            ? deriveTeacherAssignedArrays(
                nextAssignmentsList,
                body.assignedClasses !== undefined ? body.assignedClasses : [],
                body.assignedSubjects !== undefined ? body.assignedSubjects : []
              )
            : {
                assignedClasses:
                  body.assignedClasses !== undefined
                    ? parseJsonArray(body.assignedClasses)
                    : parseJsonArray(existing.assigned_classes_json),
                assignedSubjects:
                  body.assignedSubjects !== undefined
                    ? parseJsonArray(body.assignedSubjects)
                    : parseJsonArray(existing.assigned_subjects_json),
              };
        const nextClasses = JSON.stringify(derived.assignedClasses);
        const nextSubjects = JSON.stringify(derived.assignedSubjects);
        const nextAssignmentsJson = JSON.stringify(nextAssignmentsList);

        await db
          .prepare(
            `UPDATE nf_school_teachers
             SET full_name = ?, email = ?, phone = ?, speciality = ?,
                 assigned_classes_json = ?, assigned_subjects_json = ?, assignments_json = ?,
                 secret_code_hash = ?, secret_code_salt = ?, secret_code_hint = ?,
                 drop_link_token = ?, drop_link_active = ?, status = ?,
                 failed_attempts = 0, locked_until = NULL, linked_user_id = ?, updated_at = ?
             WHERE id = ? AND school_space_id = ?`
          )
          .bind(
            nextFullName,
            nextEmail,
            body.phone !== undefined ? String(body.phone).trim().slice(0, 40) : existing.phone,
            body.speciality !== undefined ? String(body.speciality).trim().slice(0, 90) : existing.speciality,
            nextClasses,
            nextSubjects,
            nextAssignmentsJson,
            nextHash,
            nextSalt,
            nextHint,
            nextDropToken,
            nextDropActive,
            nextStatus,
            nextLinkedUserId,
            now,
            teacherId,
            schoolId
          )
          .run();

        await logAudit(db, schoolId, userId, actorLabel, issuedSecretCode ? 'teacher_secret_rotated' : 'teacher_updated', teacherId, {
          fullName: existing.full_name,
          rotatedLink: Boolean(body.rotateDropLink),
          status: nextStatus,
        });

        return jsonResponse(
          {
            success: true,
            issuedSecretCode,
            dropLinkToken: nextDropToken,
            secretCodeHint: nextHint,
            assignments: nextAssignmentsList,
          },
          200,
          origin
        );
      }

      if (method === 'DELETE') {
        await db.prepare(`DELETE FROM nf_school_teachers WHERE id = ? AND school_space_id = ?`).bind(teacherId, schoolId).run();
        await logAudit(db, schoolId, userId, actorLabel, 'teacher_deleted', teacherId, { fullName: existing.full_name });
        return jsonResponse({ success: true }, 200, origin);
      }
    }

    // ------------------------------------------------------------------------
    // VALIDATION / RÉVISION / SUPPRESSION DES SOUMISSIONS
    // ------------------------------------------------------------------------
    const reviewMatch = subPath.match(/^submissions\/([a-zA-Z0-9_-]+)\/review$/);
    if (reviewMatch && method === 'PUT') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Seul le Directeur ou le Censeur peut valider ou demander une correction.', 403, origin);
      }
      const subId = reviewMatch[1];
      const body: any = await request.json().catch(() => ({}));
      const nextStatus = String(body.status || '').trim();
      if (!['validated', 'needs_revision', 'submitted'].includes(nextStatus)) {
        return errorResponse('Statut de validation invalide.', 400, origin);
      }
      const reviewComment = String(body.reviewComment || '').trim().slice(0, 1000);
      if (nextStatus === 'needs_revision' && reviewComment.length < 3) {
        return errorResponse('Indiquez brièvement ce que le professeur doit corriger.', 400, origin);
      }

      const existing: any = await db
        .prepare(`SELECT * FROM nf_grade_submissions WHERE id = ? AND school_space_id = ? LIMIT 1`)
        .bind(subId, schoolId)
        .first();
      if (!existing) return errorResponse('Relevé introuvable.', 404, origin);

      const now = Date.now();
      await db
        .prepare(
          `UPDATE nf_grade_submissions
           SET status = ?, review_comment = ?, reviewed_by_user_id = ?, reviewed_by_name = ?, reviewed_at = ?, updated_at = ?
           WHERE id = ? AND school_space_id = ?`
        )
        .bind(nextStatus, reviewComment, userId, actorLabel, now, now, subId, schoolId)
        .run();

      await logAudit(db, schoolId, userId, actorLabel, `submission_${nextStatus}`, subId, {
        className: existing.class_name,
        subjectName: existing.subject_name,
        version: existing.version,
        reviewComment,
      });

      return jsonResponse({ success: true, status: nextStatus, reviewComment, reviewedAt: now }, 200, origin);
    }

    if (subPath === 'submissions/bulk-delete' && method === 'POST') {
      if (role !== 'director') {
        return errorResponse('Seul le Directeur principal peut supprimer définitivement des relevés reçus.', 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const ids: string[] = Array.isArray(body.ids)
        ? body.ids.map((v: any) => String(v || '').trim()).filter((v: string) => /^[a-zA-Z0-9_-]+$/.test(v)).slice(0, 100)
        : [];
      if (ids.length === 0) return errorResponse('Aucun relevé sélectionné.', 400, origin);
      const bucket = getPrimaryBucket(rawEnv);
      let deletedCount = 0;
      for (const subId of ids) {
        const existing: any = await db
          .prepare(`SELECT * FROM nf_grade_submissions WHERE id = ? AND school_space_id = ? LIMIT 1`)
          .bind(subId, schoolId)
          .first();
        if (!existing) continue;
        if (bucket) {
          for (const k of [existing.pdf_r2_key, existing.word_r2_key, existing.excel_r2_key, existing.extra_r2_key]) {
            if (k) await bucket.delete(k).catch(() => {});
          }
        }
        await db.prepare(`DELETE FROM nf_grade_submissions WHERE id = ? AND school_space_id = ?`).bind(subId, schoolId).run();
        deletedCount++;
      }
      await logAudit(db, schoolId, userId, actorLabel, 'submissions_bulk_deleted', schoolId, { deletedCount });
      if (recalculateUserStorage) recalculateUserStorage(String(school.owner_user_id)).catch(() => {});
      return jsonResponse({ success: true, deletedCount }, 200, origin);
    }

    const editSubStudentsMatch = subPath.match(/^submissions\/([a-zA-Z0-9_-]+)\/students$/);
    if (editSubStudentsMatch && method === 'PUT') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Seul le Directeur ou le Censeur peut corriger les élèves/notes dans un relevé.', 403, origin);
      }
      const subId = editSubStudentsMatch[1];
      const existing: any = await db
        .prepare(`SELECT * FROM nf_grade_submissions WHERE id = ? AND school_space_id = ? LIMIT 1`)
        .bind(subId, schoolId)
        .first();
      if (!existing) return errorResponse('Relevé introuvable.', 404, origin);

      const body: any = await request.json().catch(() => ({}));
      if (!Array.isArray(body.students)) {
        return errorResponse('Liste des élèves invalide.', 400, origin);
      }
      let prevStructured: any = {};
      try {
        prevStructured = JSON.parse(existing.structured_data_json || '{}');
      } catch {}

      const cleanStudents = body.students.slice(0, 300).map((st: any) => ({
        name: String(st?.name || '').trim().slice(0, 120),
        matricule: st?.matricule ? String(st.matricule).trim().slice(0, 40) : '',
        average:
          st?.average !== null && st?.average !== undefined && st?.average !== '' && Number.isFinite(Number(st.average))
            ? Number(st.average)
            : null,
        rank: st?.rank ? String(st.rank).trim().slice(0, 20) : undefined,
        mention: st?.mention ? String(st.mention).trim().slice(0, 40) : undefined,
      })).filter((s: any) => s.name.length > 0);

      const nextStructured = {
        ...prevStructured,
        students: cleanStudents,
      };
      const nextJson = JSON.stringify(nextStructured);
      if (nextJson.length > 450_000) {
        return errorResponse('Données structurées trop volumineuses.', 413, origin);
      }

      await db
        .prepare(`UPDATE nf_grade_submissions SET structured_data_json = ?, updated_at = ? WHERE id = ? AND school_space_id = ?`)
        .bind(nextJson, Date.now(), subId, schoolId)
        .run();

      await logAudit(db, schoolId, userId, actorLabel, 'submission_students_updated', subId, {
        className: existing.class_name,
        subjectName: existing.subject_name,
        studentsCount: cleanStudents.length,
      });

      return jsonResponse({ success: true, students: cleanStudents }, 200, origin);
    }

    const delSubMatch = subPath.match(/^submissions\/([a-zA-Z0-9_-]+)$/);
    if (delSubMatch && method === 'DELETE') {
      if (role !== 'director') {
        return errorResponse('Seul le Directeur principal peut supprimer définitivement un relevé reçu.', 403, origin);
      }
      const subId = delSubMatch[1];
      const existing: any = await db
        .prepare(`SELECT * FROM nf_grade_submissions WHERE id = ? AND school_space_id = ? LIMIT 1`)
        .bind(subId, schoolId)
        .first();
      if (!existing) return errorResponse('Relevé introuvable.', 404, origin);

      const bucket = getPrimaryBucket(rawEnv);
      if (bucket) {
        for (const k of [existing.pdf_r2_key, existing.word_r2_key, existing.excel_r2_key, existing.extra_r2_key]) {
          if (k) await bucket.delete(k).catch(() => {});
        }
      }
      await db.prepare(`DELETE FROM nf_grade_submissions WHERE id = ? AND school_space_id = ?`).bind(subId, schoolId).run();
      await logAudit(db, schoolId, userId, actorLabel, 'submission_deleted', subId, {
        className: existing.class_name,
        subjectName: existing.subject_name,
      });
      if (recalculateUserStorage) recalculateUserStorage(String(school.owner_user_id)).catch(() => {});
      return jsonResponse({ success: true }, 200, origin);
    }

    // ------------------------------------------------------------------------
    // PACKS OFFICIELS D'ENVOI À L'ÉTAT + LIENS DE PARTAGE R2
    // ------------------------------------------------------------------------
    if (subPath === 'export-packs' && method === 'GET') {
      const res: any = await db
        .prepare(`SELECT * FROM nf_official_export_packs WHERE school_space_id = ? ORDER BY created_at DESC LIMIT 40`)
        .bind(schoolId)
        .all();
      const packs = await Promise.all((res?.results || []).map((r: any) => formatExportPackRow(r, jwtSecret)));
      return jsonResponse({ success: true, packs }, 200, origin);
    }

    if (subPath === 'export-packs' && method === 'POST') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse("Seul le Directeur ou le Censeur peut publier un lien officiel d'envoi au Ministère.", 403, origin);
      }
      const body: any = await request.json().catch(() => ({}));
      const title = String(body.title || `Export officiel — ${school.name}`).trim().slice(0, 160);
      const academicYear = String(body.academicYear || school.active_academic_year || '2026 - 2027').trim().slice(0, 40);
      const termLabel = String(body.termLabel || 'Trimestre 1').trim().slice(0, 60);
      const validatedOnly = body.validatedOnly !== false ? 1 : 0;
      const selectedClasses = Array.isArray(body.selectedClasses) ? body.selectedClasses.slice(0, 120) : [];
      const summary = body.summary && typeof body.summary === 'object' ? body.summary : {};

      const excelBytes = body.excelBase64 ? decodeBase64ToBytes(body.excelBase64) : null;
      const pdfBytes = body.pdfBase64 ? decodeBase64ToBytes(body.pdfBase64) : null;
      const wordBytes = body.wordBase64 ? decodeBase64ToBytes(body.wordBase64) : null;

      if (!excelBytes && !pdfBytes && !wordBytes) {
        return errorResponse('Sélectionnez au moins un format (Excel, PDF ou Word) pour publier un pack officiel.', 400, origin);
      }
      if (excelBytes && (!isValidOfficeZipBytes(excelBytes) || excelBytes.byteLength > MAX_DOC_BYTES * 2)) {
        return errorResponse('Fichier Excel invalide ou trop volumineux (16 Mo max).', 400, origin);
      }
      if (pdfBytes && (!isValidPdfBytes(pdfBytes) || pdfBytes.byteLength > MAX_DOC_BYTES * 2)) {
        return errorResponse('Fichier PDF invalide ou trop volumineux (16 Mo max).', 400, origin);
      }
      if (wordBytes && (!isValidOfficeZipBytes(wordBytes) || wordBytes.byteLength > MAX_DOC_BYTES * 2)) {
        return errorResponse('Fichier Word invalide ou trop volumineux (16 Mo max).', 400, origin);
      }

      const incomingBytes =
        (excelBytes?.byteLength || 0) + (pdfBytes?.byteLength || 0) + (wordBytes?.byteLength || 0);
      if (checkStorageQuota && incomingBytes > 0) {
        const quota = await checkStorageQuota(String(school.owner_user_id), incomingBytes);
        if (!quota.allowed) {
          return errorResponse(quota.error || 'Espace de stockage StudyCloud insuffisant.', 413, origin, {
            code: 'STORAGE_QUOTA_EXCEEDED',
          });
        }
      }

      const bucket = getPrimaryBucket(rawEnv);
      if (!bucket) {
        return errorResponse('Stockage cloud indisponible pour héberger le lien de partage.', 503, origin);
      }

      const packId = `nfexp_${crypto.randomUUID()}`;
      const shareToken = randomHex(24);
      const now = Date.now();
      const expiresInDays = Number(body.expiresInDays || 30);
      const expiresAt =
        Number.isFinite(expiresInDays) && expiresInDays > 0
          ? now + Math.min(365, expiresInDays) * 24 * 3600 * 1000
          : null;

      let excelKey: string | null = null;
      let pdfKey: string | null = null;
      let wordKey: string | null = null;
      const excelName = ensureFileExtension(body.excelFileName || `Dossier_Ministere_${termLabel}.xlsx`, 'xlsx');
      const pdfName = ensureFileExtension(body.pdfFileName || `Dossier_Ministere_${termLabel}.pdf`, 'pdf');
      const wordName = ensureFileExtension(body.wordFileName || `Dossier_Ministere_${termLabel}.docx`, 'docx');

      if (excelBytes) {
        excelKey = `noteflow-schools/${schoolId}/export-packs/${packId}/${excelName}`;
        await bucket.put(excelKey, excelBytes, {
          httpMetadata: { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        });
      }
      if (pdfBytes) {
        pdfKey = `noteflow-schools/${schoolId}/export-packs/${packId}/${pdfName}`;
        await bucket.put(pdfKey, pdfBytes, {
          httpMetadata: { contentType: 'application/pdf' },
        });
      }
      if (wordBytes) {
        wordKey = `noteflow-schools/${schoolId}/export-packs/${packId}/${wordName}`;
        await bucket.put(wordKey, wordBytes, {
          httpMetadata: { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
        });
      }

      await db
        .prepare(
          `INSERT INTO nf_official_export_packs (
            id, school_space_id, created_by_user_id, created_by_name,
            academic_year, term_label, title, validated_only,
            selected_classes_json, summary_json, share_token,
            excel_r2_key, excel_size_bytes, excel_file_name,
            pdf_r2_key, pdf_size_bytes, pdf_file_name,
            word_r2_key, word_size_bytes, word_file_name,
            status, expires_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
        )
        .bind(
          packId,
          schoolId,
          userId,
          actorLabel,
          academicYear,
          termLabel,
          title,
          validatedOnly,
          JSON.stringify(selectedClasses).slice(0, 16000),
          JSON.stringify(summary).slice(0, 8000),
          shareToken,
          excelKey,
          excelBytes?.byteLength || 0,
          excelKey ? excelName : null,
          pdfKey,
          pdfBytes?.byteLength || 0,
          pdfKey ? pdfName : null,
          wordKey,
          wordBytes?.byteLength || 0,
          wordKey ? wordName : null,
          expiresAt,
          now
        )
        .run();

      const inserted: any = await db
        .prepare(`SELECT * FROM nf_official_export_packs WHERE id = ? LIMIT 1`)
        .bind(packId)
        .first();
      const formatted = await formatExportPackRow(inserted, jwtSecret);

      await logAudit(db, schoolId, userId, actorLabel, 'export_pack_published', packId, {
        title,
        termLabel,
        classesCount: selectedClasses.length,
      });
      if (recalculateUserStorage) recalculateUserStorage(String(school.owner_user_id)).catch(() => {});

      return jsonResponse({ success: true, pack: formatted }, 201, origin);
    }

    const delPackMatch = subPath.match(/^export-packs\/([a-zA-Z0-9_-]+)$/);
    if (delPackMatch && method === 'DELETE') {
      if (role !== 'director' && role !== 'censor') {
        return errorResponse('Seul le Directeur ou le Censeur peut révoquer un lien officiel.', 403, origin);
      }
      const packId = delPackMatch[1];
      const existing: any = await db
        .prepare(`SELECT * FROM nf_official_export_packs WHERE id = ? AND school_space_id = ? LIMIT 1`)
        .bind(packId, schoolId)
        .first();
      if (!existing) return errorResponse('Pack officiel introuvable.', 404, origin);

      const bucket = getPrimaryBucket(rawEnv);
      if (bucket) {
        for (const k of [existing.excel_r2_key, existing.pdf_r2_key, existing.word_r2_key]) {
          if (k) await bucket.delete(k).catch(() => {});
        }
      }
      await db.prepare(`DELETE FROM nf_official_export_packs WHERE id = ? AND school_space_id = ?`).bind(packId, schoolId).run();
      await logAudit(db, schoolId, userId, actorLabel, 'export_pack_revoked', packId, { title: existing.title });
      if (recalculateUserStorage) recalculateUserStorage(String(school.owner_user_id)).catch(() => {});
      return jsonResponse({ success: true }, 200, origin);
    }
    return null;
    })();

    if (schoolResponse) {
      if (isSchoolWrite && !isReadOnlyLookupPost && schoolResponse.status >= 200 && schoolResponse.status < 400 && recalculateUserStorage) {
        recalculateUserStorage(schoolOwnerId).catch(() => {});
      }
      return schoolResponse;
    }
  }

  return errorResponse('Route NoteFlow Établissements introuvable.', 404, origin);
}
