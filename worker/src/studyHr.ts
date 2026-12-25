/**
 * ============================================================================
 * STUDYHR — BACKEND CLOUDFLARE WORKER (D1 + R2)
 * ============================================================================
 * Système professionnel de gestion des ressources humaines intégré à StudyCloud.
 * Conforme au Cahier des Charges StudyHR v1.0 :
 *  - Multi-tenant strict (tenant_id vérifié sur chaque requête, zéro fuite inter-tenant)
 *  - RBAC granulaire côté serveur (13 rôles), contrôle périmètre société/site/département
 *  - Confidentialité salariale & médicale filtrée côté serveur (jamais par simple masquage UI)
 *  - Séparation des tâches : demandeur !== approbateur (403 sur auto-approbation)
 *  - Coffre documentaire privé R2 : contrôle MIME + magic bytes, URL signée HMAC courte (15 min)
 *  - Historique carrière immuable & Journal d'audit append-only
 *  - Assistant IA StudyHR filtré par permissions avant construction du contexte (brouillons uniquement)
 * ============================================================================
 */

import {
  checkStudyHrRateLimit,
  deductUserAiCreditsAtomic,
  ensureAndGetUserAiCredits,
  ensureStudyHrAiSchema,
  handleStudyHrAiRoutes,
  resolveAxioAiModels,
} from './studyHrAi';
import { evaluateUserBillingGuard } from './billingEmailAndPolicy';
import { checkUserAppAccess } from './paystackBilling';
import { detectPromptAttackOrExfiltration } from './maintProSecurity';

export interface StudyHrDeps {
  db: any;
  bucket?: any;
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

export type StudyHrRole =
  | 'owner'
  | 'hr_admin'
  | 'hr_director'
  | 'hr_manager'
  | 'payroll_manager'
  | 'executive'
  | 'site_director'
  | 'dept_head'
  | 'manager'
  | 'recruiter'
  | 'training_manager'
  | 'auditor'
  | 'employee';

export interface StudyHrPermissionsMap {
  canManageOrg: boolean;
  canManageEmployees: boolean;
  canViewPayroll: boolean;
  canManagePayroll: boolean;
  canViewMedical: boolean;
  canApproveLeaves: boolean;
  canManageRecruitment: boolean;
  canManageTraining: boolean;
  canViewAudit: boolean;
  canManageRoles: boolean;
  canExportReports: boolean;
}

const VALID_ROLES = new Set<StudyHrRole>([
  'owner',
  'hr_admin',
  'hr_director',
  'hr_manager',
  'payroll_manager',
  'executive',
  'site_director',
  'dept_head',
  'manager',
  'recruiter',
  'training_manager',
  'auditor',
  'employee',
]);

const VALID_EMPLOYEE_STATUSES = new Set([
  'onboarding',
  'active',
  'probation',
  'intern',
  'suspended',
  'long_leave',
  'notice',
  'exited',
  'archived',
]);

const VALID_WORK_MODES = new Set(['onsite', 'hybrid', 'remote']);
const VALID_DOC_CLASSIFICATIONS = new Set(['standard', 'hr_confidential', 'highly_confidential', 'payroll', 'medical']);
const VALID_LIFECYCLE_STATUSES = new Set(['todo', 'in_progress', 'done']);
const VALID_GOAL_STATUSES = new Set(['active', 'achieved', 'delayed', 'cancelled']);
const VALID_CALENDAR_CATEGORIES = new Set(['meeting', 'interview', 'todo', 'training', 'hr_deadline', 'visit', 'delivery', 'admin']);
const VALID_CANDIDATE_STAGES = new Set(['new', 'screening', 'hr_interview', 'tech_interview', 'test', 'offer', 'hired', 'rejected', 'withdrawn', 'talent_pool']);
const SAFE_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  json: 'application/json; charset=utf-8',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

const initializedStudyHrDbs = new WeakSet<object>();
const MAX_DOC_BYTES = 15 * 1024 * 1024; // 15 Mo
const SIGNED_URL_TTL_SEC = 15 * 60; // 15 minutes

// ============================================================================
// 1. RBAC & CONFIDENTIALITÉ (EXPORTS TESTABLES EN UNITAIRE)
// ============================================================================

export function computeStudyHrPermissions(role: StudyHrRole): StudyHrPermissionsMap {
  const isTopHr = role === 'owner' || role === 'hr_admin' || role === 'hr_director';
  const isHrStaff = isTopHr || role === 'hr_manager';
  const isExec = role === 'executive' || role === 'site_director';
  const isManagerial = isHrStaff || isExec || role === 'dept_head' || role === 'manager';

  return {
    canManageOrg: isTopHr,
    canManageEmployees: isHrStaff,
    canViewPayroll: isTopHr || role === 'payroll_manager' || role === 'executive',
    canManagePayroll: role === 'owner' || role === 'hr_admin' || role === 'payroll_manager',
    canViewMedical: role === 'owner' || role === 'hr_admin' || role === 'hr_director' || role === 'hr_manager',
    canApproveLeaves: isManagerial,
    canManageRecruitment: isHrStaff || role === 'recruiter',
    canManageTraining: isHrStaff || role === 'training_manager',
    canViewAudit: isTopHr || role === 'auditor',
    canManageRoles: role === 'owner' || role === 'hr_admin',
    canExportReports: isHrStaff || role === 'payroll_manager' || isExec || role === 'auditor',
  };
}

export function canAccessDocumentClassification(
  classification: string,
  perms: StudyHrPermissionsMap,
  isSelfDocument: boolean
): boolean {
  if (classification === 'medical') return perms.canViewMedical || isSelfDocument;
  if (classification === 'payroll') return perms.canViewPayroll || isSelfDocument;
  if (classification === 'highly_confidential') return perms.canManageOrg;
  if (classification === 'hr_confidential') return perms.canManageEmployees || isSelfDocument;
  return true;
}

export function redactEmployeeRow(
  row: any,
  perms: StudyHrPermissionsMap,
  viewerUserId: string
): any {
  const isSelf = Boolean(row.user_id && row.user_id === viewerUserId);
  const canSeeSalary = perms.canViewPayroll || isSelf;
  const canSeeConfidentialNotes = perms.canManageEmployees;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    userId: row.user_id || null,
    matricule: row.matricule || '',
    firstName: row.first_name || '',
    lastName: row.last_name || '',
    preferredName: row.preferred_name || '',
    email: row.email || '',
    phone: row.phone || '',
    birthDate: row.birth_date || '',
    hireDate: row.hire_date || '',
    probationEndDate: row.probation_end_date || '',
    exitDate: row.exit_date || '',
    status: row.status || 'active',
    companyId: row.company_id || null,
    siteId: row.site_id || null,
    departmentId: row.department_id || null,
    teamId: row.team_id || null,
    positionId: row.position_id || null,
    jobTitle: row.job_title || '',
    managerEmployeeId: row.manager_employee_id || null,
    workMode: row.work_mode || 'onsite',
    emergencyContactName: perms.canManageEmployees || isSelf ? row.emergency_contact_name || '' : '',
    emergencyContactPhone: perms.canManageEmployees || isSelf ? row.emergency_contact_phone || '' : '',
    address: perms.canManageEmployees || isSelf ? row.address || '' : '',
    nationalId: perms.canManageEmployees || isSelf ? row.national_id || '' : '',
    baseSalary: canSeeSalary && row.base_salary != null ? Number(row.base_salary) : null,
    salaryCurrency: canSeeSalary ? row.salary_currency || 'XOF' : null,
    payPeriodicity: canSeeSalary ? row.pay_periodicity || 'monthly' : null,
    bankIban: perms.canManagePayroll || isSelf ? row.bank_iban || null : null,
    hrConfidentialNotes: canSeeConfidentialNotes ? row.hr_confidential_notes || '' : null,
    avatarUrl: row.avatar_url || null,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

export function validateMagicBytesForHrDoc(bytes: Uint8Array, mimeType: string, fileName: string): { ok: boolean; ext: string; reason?: string } {
  if (!bytes || bytes.length === 0) return { ok: false, ext: '', reason: 'Fichier vide' };
  if (bytes.length > MAX_DOC_BYTES) return { ok: false, ext: '', reason: 'Taille maximale 15 Mo dépassée' };

  const lowerName = (fileName || '').toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  const forbiddenExt = /\.(exe|bat|cmd|sh|js|mjs|cjs|php|py|rb|html|htm|svg|xhtml|jsp|asp|aspx|ps1|vbs|dll|so|msi)$/i;
  if (forbiddenExt.test(lowerName)) {
    return { ok: false, ext: '', reason: 'Extension de fichier interdite pour raisons de sécurité' };
  }

  // PDF: %PDF-
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return { ok: true, ext: 'pdf' };
  }
  // PNG: 89 50 4E 47
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ok: true, ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, ext: 'jpg' };
  }
  // GIF: GIF8
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { ok: true, ext: 'gif' };
  }
  // WEBP / WAV: RIFF....WEBP or RIFF....WAVE
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
  ) {
    if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
      return { ok: true, ext: 'webp' };
    }
    if (bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) {
      return { ok: true, ext: 'wav' };
    }
  }
  // DOCX / XLSX / PPTX (ZIP PK\x03\x04)
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    if (lowerName.endsWith('.xlsx')) return { ok: true, ext: 'xlsx' };
    if (lowerName.endsWith('.docx')) return { ok: true, ext: 'docx' };
    if (lowerName.endsWith('.pptx')) return { ok: true, ext: 'pptx' };
    return { ok: false, ext: '', reason: 'Seuls les documents .docx, .xlsx et .pptx sont acceptés pour les archives Office' };
  }
  // Legacy Office OLE2 (.doc / .xls): D0 CF 11 E0 A1 B1 1A E1
  if (bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    if (lowerName.endsWith('.xls')) return { ok: true, ext: 'xls' };
    if (lowerName.endsWith('.doc')) return { ok: true, ext: 'doc' };
  }
  // MP3 (ID3 or MPEG frame sync)
  if (
    (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (lowerName.endsWith('.mp3') || lowerMime.startsWith('audio/')))
  ) {
    return { ok: true, ext: 'mp3' };
  }
  // OGG (OggS)
  if (bytes.length >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return { ok: true, ext: 'ogg' };
  }
  // MP4 / M4A / MOV (ftyp at offset 4)
  if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    if (lowerName.endsWith('.m4a') || lowerMime.startsWith('audio/')) return { ok: true, ext: 'm4a' };
    if (lowerName.endsWith('.mov')) return { ok: true, ext: 'mov' };
    return { ok: true, ext: 'mp4' };
  }
  // WEBM (EBML 1A 45 DF A3)
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { ok: true, ext: 'webm' };
  }
  // Plain text / CSV / Markdown / JSON (no null bytes, no HTML/script tags)
  if (
    lowerMime === 'text/plain' ||
    lowerMime === 'text/csv' ||
    lowerMime === 'text/markdown' ||
    lowerMime === 'application/json' ||
    /\.(txt|csv|md|json)$/i.test(lowerName)
  ) {
    const sampleLen = Math.min(bytes.length, 4096);
    for (let i = 0; i < sampleLen; i++) {
      if (bytes[i] === 0) return { ok: false, ext: '', reason: 'Fichier binaire déguisé en texte' };
    }
    const textSample = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, sampleLen));
    if (/<\s*(script|iframe|object|embed|svg|html)/i.test(textSample)) {
      return { ok: false, ext: '', reason: 'Balises HTML/Script interdites dans un document texte' };
    }
    if (lowerName.endsWith('.csv')) return { ok: true, ext: 'csv' };
    if (lowerName.endsWith('.md')) return { ok: true, ext: 'md' };
    if (lowerName.endsWith('.json')) return { ok: true, ext: 'json' };
    return { ok: true, ext: 'txt' };
  }

  return { ok: false, ext: '', reason: 'Format de fichier non autorisé (PDF, Word, Excel, PowerPoint, Images, Audio, Vidéo, CSV, TXT, MD, JSON)' };
}

export function checkDateRangeOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  if (!startA || !endA || !startB || !endB) return false;
  return startA <= endB && startB <= endA;
}

export function assertNotSelfApproval(requesterUserId: string | null | undefined, actorUserId: string): boolean {
  if (!requesterUserId) return true;
  return String(requesterUserId).trim() !== String(actorUserId).trim();
}

export function canApproveRequestForEmployee(params: {
  requesterUserId: string | null | undefined;
  actorUserId: string;
  targetEmployeeId: string;
  actorEmployeeId: string | null;
  targetEmployeeUserId?: string | null;
  canManageEmployees: boolean;
}): boolean {
  const { requesterUserId, actorUserId, targetEmployeeId, actorEmployeeId, targetEmployeeUserId, canManageEmployees } = params;
  // Un utilisateur ne peut jamais approuver une demande concernant son propre dossier salarié
  if (actorEmployeeId && targetEmployeeId === actorEmployeeId) return false;
  if (targetEmployeeUserId && String(targetEmployeeUserId).trim() === String(actorUserId).trim()) return false;
  // Hors direction/RH, un demandeur ne peut pas approuver sa propre soumission
  if (!canManageEmployees && !assertNotSelfApproval(requesterUserId, actorUserId)) return false;
  return true;
}

export function canClaimPendingMembership(
  membershipUserId: string | null | undefined,
  membershipEmail: string | null | undefined,
  authEmail: string | null | undefined
): boolean {
  const uid = String(membershipUserId || '').trim();
  const mEmail = String(membershipEmail || '').trim().toLowerCase();
  const aEmail = String(authEmail || '').trim().toLowerCase();
  if (!uid.startsWith('pending_')) return false;
  if (!mEmail || !aEmail) return false;
  return mEmail === aEmail;
}

export function canAssignRole(params: {
  actorRole: StudyHrRole;
  actorIsOrgOwner: boolean;
  targetRole: StudyHrRole;
  targetIsOrgOwner: boolean;
}): { ok: boolean; reason?: string } {
  const { actorRole, actorIsOrgOwner, targetRole, targetIsOrgOwner } = params;
  if (!VALID_ROLES.has(targetRole)) {
    return { ok: false, reason: 'Rôle non reconnu.' };
  }
  if (targetIsOrgOwner) {
    return { ok: false, reason: 'Impossible de modifier le rôle du propriétaire principal.' };
  }
  if (targetRole === 'owner') {
    return { ok: false, reason: 'Le rôle propriétaire principal ne peut pas être attribué manuellement.' };
  }
  if (targetRole === 'hr_admin' && !actorIsOrgOwner && actorRole !== 'owner') {
    return { ok: false, reason: 'Seul le propriétaire de l\'entreprise peut attribuer le rôle Administrateur RH.' };
  }
  return { ok: true };
}

type TenantOwnedTable =
  | 'shr_companies'
  | 'shr_sites'
  | 'shr_departments'
  | 'shr_teams'
  | 'shr_positions'
  | 'shr_employees'
  | 'shr_job_postings'
  | 'shr_business_contacts'
  | 'shr_documents';

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

function sanitizeSafeImageUrl(raw: unknown, maxLen = 360000): string | null {
  if (typeof raw !== 'string') return null;
  const val = raw.trim();
  if (!val || val.length > maxLen) return null;
  if (SAFE_RASTER_DATA_URL_RE.test(val)) return val;
  if (val.startsWith('/api/studyhr/media?') || val.startsWith('/api/')) {
    return /[\s"'<>]/.test(val) ? null : val;
  }
  if (val.startsWith('https://') && !/[\s"'<>]/.test(val)) {
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' ? val : null;
    } catch {
      return null;
    }
  }
  return null;
}

async function entityExistsInTenant(
  db: any,
  table: TenantOwnedTable,
  id: string | null | undefined,
  tenantId: string
): Promise<boolean> {
  const cleanId = cleanStr(id, 80);
  if (!cleanId) return true;
  let sql = '';
  switch (table) {
    case 'shr_companies':
      sql = `SELECT 1 FROM shr_companies WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_sites':
      sql = `SELECT 1 FROM shr_sites WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_departments':
      sql = `SELECT 1 FROM shr_departments WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_teams':
      sql = `SELECT 1 FROM shr_teams WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_positions':
      sql = `SELECT 1 FROM shr_positions WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_employees':
      sql = `SELECT 1 FROM shr_employees WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_job_postings':
      sql = `SELECT 1 FROM shr_job_postings WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_business_contacts':
      sql = `SELECT 1 FROM shr_business_contacts WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    case 'shr_documents':
      sql = `SELECT 1 FROM shr_documents WHERE id = ? AND tenant_id = ? LIMIT 1`;
      break;
    default:
      return false;
  }
  const row = await db.prepare(sql).bind(cleanId, tenantId).first();
  return Boolean(row);
}

// ============================================================================
// 2. UTILITAIRES CRYPTO & SIGNATURES URL
// ============================================================================

function randomId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function cleanStr(val: any, maxLen = 400): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function safeNum(val: any, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',').pop() || '' : b64;
  const bin = atob(clean.trim());
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

export async function signMediaToken(secret: string, tenantId: string, docId: string, r2Key: string, exp: number): Promise<string> {
  const cleanSecret = String(secret || '').trim();
  if (cleanSecret.length < 16) return '';
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(cleanSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${tenantId}|${docId}|${r2Key}|${exp}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyMediaToken(secret: string, tenantId: string, docId: string, r2Key: string, exp: number, token: string): Promise<boolean> {
  const cleanSecret = String(secret || '').trim();
  if (cleanSecret.length < 16 || !token || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await signMediaToken(cleanSecret, tenantId, docId, r2Key, exp);
  if (!expected || expected.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

export interface StudyHrAttendancePolicy {
  clockInWindowStart: string;
  clockInWindowEnd: string;
  workStartTime: string;
  clockOutWindowStart: string;
  clockOutWindowEnd: string;
  workEndTime: string;
  breakMinutes: number;
  toleranceLateMinutes: number;
  strictWindows: boolean;
  workDays: string;
  updatedAt: number;
}

export const DEFAULT_ATTENDANCE_POLICY: StudyHrAttendancePolicy = {
  clockInWindowStart: '07:00',
  clockInWindowEnd: '10:00',
  workStartTime: '08:00',
  clockOutWindowStart: '16:00',
  clockOutWindowEnd: '20:00',
  workEndTime: '17:00',
  breakMinutes: 60,
  toleranceLateMinutes: 10,
  strictWindows: true,
  workDays: 'Mon,Tue,Wed,Thu,Fri',
  updatedAt: 0,
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeAccessCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

export function generateReadableAccessCode(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < 12; i++) {
    body += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `SHR-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export function maskAccessCode(formattedCode: string): string {
  const norm = normalizeAccessCode(formattedCode);
  const suffix = norm.slice(-4) || 'XXXX';
  return `SHR-****-${suffix}`;
}

export async function hashAccessCode(rawCode: string, serverSecret: string): Promise<string> {
  const cleanSecret = String(serverSecret || '').trim();
  const norm = normalizeAccessCode(rawCode);
  if (cleanSecret.length < 16 || norm.length < 8) return '';
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(cleanSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`shr_emp_code_v1|${norm}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const m = String(hhmm || '').trim().match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function getLocalDateAndMinutes(nowMs: number, timeZone: string): {
  workDate: string;
  minutesOfDay: number;
  weekdayShort: string;
  localTimeLabel: string;
} {
  const safeTz = String(timeZone || 'Africa/Abidjan').trim() || 'UTC';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    }).formatToParts(new Date(nowMs));
  } catch {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    }).formatToParts(new Date(nowMs));
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = get('year') || '2026';
  const month = get('month') || '01';
  const day = get('day') || '01';
  let hour = Number(get('hour') || '0');
  if (hour === 24) hour = 0;
  const minute = Number(get('minute') || '0');
  const weekdayShort = get('weekday') || 'Mon';
  return {
    workDate: `${year}-${month}-${day}`,
    minutesOfDay: hour * 60 + minute,
    weekdayShort,
    localTimeLabel: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

export function evaluateAttendanceAttempt(params: {
  eventType: string;
  nowMinutes: number;
  weekdayShort: string;
  policy: StudyHrAttendancePolicy;
  hasClockInToday: boolean;
  hasClockOutToday: boolean;
  isHrBackup: boolean;
  note?: string;
}): { ok: boolean; status?: number; reason?: string; lateMinutes: number; anomalyType: string } {
  const { eventType, nowMinutes, weekdayShort, policy, hasClockInToday, hasClockOutToday, isHrBackup, note } = params;
  const isArrival = eventType === 'clock_in' || eventType === 'remote' || eventType === 'mission';
  const isDeparture = eventType === 'clock_out';

  if (!isArrival && !isDeparture) {
    return { ok: false, status: 400, reason: 'Type de pointage non reconnu.', lateMinutes: 0, anomalyType: '' };
  }

  if (isHrBackup) {
    if (!cleanStr(note, 300)) {
      return { ok: false, status: 400, reason: 'Veuillez préciser un motif pour une saisie RH de secours.', lateMinutes: 0, anomalyType: '' };
    }
    if (isArrival && hasClockInToday) {
      return { ok: false, status: 409, reason: 'Une arrivée est déjà enregistrée pour ce collaborateur à cette date.', lateMinutes: 0, anomalyType: '' };
    }
    if (isDeparture && hasClockOutToday) {
      return { ok: false, status: 409, reason: 'Un départ est déjà enregistré pour ce collaborateur à cette date.', lateMinutes: 0, anomalyType: '' };
    }
  } else {
    if (isArrival && hasClockInToday) {
      return { ok: false, status: 409, reason: 'Vous avez déjà pointé votre arrivée aujourd\'hui (1 entrée maximum par jour).', lateMinutes: 0, anomalyType: '' };
    }
    if (isDeparture && hasClockOutToday) {
      return { ok: false, status: 409, reason: 'Vous avez déjà pointé votre départ aujourd\'hui (1 sortie maximum par jour).', lateMinutes: 0, anomalyType: '' };
    }

    if (policy.strictWindows) {
      const allowedDays = String(policy.workDays || 'Mon,Tue,Wed,Thu,Fri')
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      if (allowedDays.length > 0 && !allowedDays.includes(weekdayShort.toLowerCase())) {
        return {
          ok: false,
          status: 403,
          reason: 'Le pointage n\'est pas ouvert aujourd\'hui selon les jours ouvrés configurés par votre entreprise.',
          lateMinutes: 0,
          anomalyType: '',
        };
      }

      if (isArrival) {
        const inStart = parseTimeToMinutes(policy.clockInWindowStart) ?? 420;
        const inEnd = parseTimeToMinutes(policy.clockInWindowEnd) ?? 600;
        if (nowMinutes < inStart || nowMinutes > inEnd) {
          return {
            ok: false,
            status: 403,
            reason: `Le pointage d'arrivée est ouvert de ${policy.clockInWindowStart} à ${policy.clockInWindowEnd}. En cas d'imprévu, utilisez « Demander une régularisation ».`,
            lateMinutes: 0,
            anomalyType: '',
          };
        }
      }

      if (isDeparture) {
        if (!hasClockInToday) {
          return {
            ok: false,
            status: 400,
            reason: 'Vous devez d\'abord pointer votre arrivée (ou soumettre une demande de régularisation) avant de pointer le départ.',
            lateMinutes: 0,
            anomalyType: '',
          };
        }
        const outStart = parseTimeToMinutes(policy.clockOutWindowStart) ?? 960;
        const outEnd = parseTimeToMinutes(policy.clockOutWindowEnd) ?? 1200;
        if (nowMinutes < outStart || nowMinutes > outEnd) {
          return {
            ok: false,
            status: 403,
            reason: `Le pointage de départ est ouvert de ${policy.clockOutWindowStart} à ${policy.clockOutWindowEnd}. En cas d'imprévu, utilisez « Demander une régularisation ».`,
            lateMinutes: 0,
            anomalyType: '',
          };
        }
      }
    }
  }

  let lateMinutes = 0;
  let anomalyType = '';
  if (isArrival) {
    const workStart = parseTimeToMinutes(policy.workStartTime) ?? 480;
    const tol = Math.max(0, Math.min(120, Number(policy.toleranceLateMinutes || 0)));
    if (nowMinutes > workStart + tol && nowMinutes - workStart < 480) {
      lateMinutes = nowMinutes - workStart;
      anomalyType = 'retard';
    }
  }
  return { ok: true, lateMinutes, anomalyType };
}

function mapAttendancePolicyRow(row: any): StudyHrAttendancePolicy {
  if (!row) return { ...DEFAULT_ATTENDANCE_POLICY };
  return {
    clockInWindowStart: row.clock_in_window_start || DEFAULT_ATTENDANCE_POLICY.clockInWindowStart,
    clockInWindowEnd: row.clock_in_window_end || DEFAULT_ATTENDANCE_POLICY.clockInWindowEnd,
    workStartTime: row.work_start_time || DEFAULT_ATTENDANCE_POLICY.workStartTime,
    clockOutWindowStart: row.clock_out_window_start || DEFAULT_ATTENDANCE_POLICY.clockOutWindowStart,
    clockOutWindowEnd: row.clock_out_window_end || DEFAULT_ATTENDANCE_POLICY.clockOutWindowEnd,
    workEndTime: row.work_end_time || DEFAULT_ATTENDANCE_POLICY.workEndTime,
    breakMinutes: Number(row.break_minutes ?? DEFAULT_ATTENDANCE_POLICY.breakMinutes),
    toleranceLateMinutes: Number(row.tolerance_late_minutes ?? DEFAULT_ATTENDANCE_POLICY.toleranceLateMinutes),
    strictWindows: row.strict_windows === undefined ? true : Boolean(row.strict_windows),
    workDays: row.work_days || DEFAULT_ATTENDANCE_POLICY.workDays,
    updatedAt: Number(row.updated_at || 0),
  };
}

function countBusinessDays(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 1;
  let days = 0;
  const cur = new Date(s);
  let guard = 0;
  while (cur <= e && guard < 366) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) days++;
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return Math.max(1, days);
}

// ============================================================================
// 3. INITIALISATION SCHÉMA D1 (26 TABLES NORMALISÉES MULTI-TENANT)
// ============================================================================

export async function ensureStudyHrSchema(db: any): Promise<void> {
  if (!db || initializedStudyHrDbs.has(db)) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS shr_organizations (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      legal_name TEXT DEFAULT '',
      country TEXT DEFAULT 'Côte d''Ivoire',
      currency TEXT DEFAULT 'XOF',
      timezone TEXT DEFAULT 'Africa/Abidjan',
      matricule_prefix TEXT DEFAULT 'EMP',
      require_primary_manager INTEGER NOT NULL DEFAULT 0,
      double_salary_approval INTEGER NOT NULL DEFAULT 1,
      cv_retention_months INTEGER NOT NULL DEFAULT 24,
      logo_url TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_orgs_owner ON shr_organizations(owner_user_id)`,

    `CREATE TABLE IF NOT EXISTS shr_memberships (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      email TEXT DEFAULT '',
      full_name TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'employee',
      company_id TEXT DEFAULT NULL,
      site_id TEXT DEFAULT NULL,
      department_id TEXT DEFAULT NULL,
      employee_id TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      UNIQUE(tenant_id, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_mem_user ON shr_memberships(user_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_shr_mem_tenant ON shr_memberships(tenant_id, status)`,

    `CREATE TABLE IF NOT EXISTS shr_companies (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      code TEXT DEFAULT '',
      registration_number TEXT DEFAULT '',
      country TEXT DEFAULT '',
      currency TEXT DEFAULT 'XOF',
      address TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_comp_tenant ON shr_companies(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_sites (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      company_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      code TEXT DEFAULT '',
      city TEXT DEFAULT '',
      country TEXT DEFAULT '',
      address TEXT DEFAULT '',
      timezone TEXT DEFAULT 'Africa/Abidjan',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_sites_tenant ON shr_sites(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_departments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      company_id TEXT DEFAULT NULL,
      site_id TEXT DEFAULT NULL,
      parent_department_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      code TEXT DEFAULT '',
      head_employee_id TEXT DEFAULT NULL,
      color TEXT DEFAULT '#435BFF',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_dept_tenant ON shr_departments(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_teams (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      department_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      code TEXT DEFAULT '',
      lead_employee_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_teams_tenant ON shr_teams(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_positions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      department_id TEXT DEFAULT NULL,
      title TEXT NOT NULL,
      code TEXT DEFAULT '',
      level TEXT DEFAULT '',
      skills TEXT DEFAULT '',
      responsibilities TEXT DEFAULT '',
      manager_position_id TEXT DEFAULT NULL,
      budgeted_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_pos_tenant ON shr_positions(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_delegations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      delegator_user_id TEXT NOT NULL,
      delegator_name TEXT DEFAULT '',
      delegate_user_id TEXT NOT NULL,
      delegate_name TEXT DEFAULT '',
      scope TEXT DEFAULT 'approvals',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_del_tenant ON shr_delegations(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_employees (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id TEXT DEFAULT NULL,
      matricule TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      preferred_name TEXT DEFAULT '',
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      birth_date TEXT DEFAULT '',
      hire_date TEXT DEFAULT '',
      probation_end_date TEXT DEFAULT '',
      exit_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      company_id TEXT DEFAULT NULL,
      site_id TEXT DEFAULT NULL,
      department_id TEXT DEFAULT NULL,
      team_id TEXT DEFAULT NULL,
      position_id TEXT DEFAULT NULL,
      job_title TEXT DEFAULT '',
      manager_employee_id TEXT DEFAULT NULL,
      work_mode TEXT NOT NULL DEFAULT 'onsite',
      emergency_contact_name TEXT DEFAULT '',
      emergency_contact_phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      national_id TEXT DEFAULT '',
      base_salary REAL DEFAULT NULL,
      salary_currency TEXT DEFAULT 'XOF',
      pay_periodicity TEXT DEFAULT 'monthly',
      bank_iban TEXT DEFAULT '',
      hr_confidential_notes TEXT DEFAULT '',
      avatar_url TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_emp_tenant ON shr_employees(tenant_id, status)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_shr_emp_matricule ON shr_employees(tenant_id, matricule)`,

    `CREATE TABLE IF NOT EXISTS shr_employee_history (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      change_type TEXT NOT NULL,
      effective_date TEXT NOT NULL,
      previous_value TEXT DEFAULT '',
      new_value TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      actor_user_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_hist_emp ON shr_employee_history(tenant_id, employee_id, created_at)`,

    `CREATE TABLE IF NOT EXISTS shr_contracts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      parent_contract_id TEXT DEFAULT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      contract_type TEXT NOT NULL DEFAULT 'CDI',
      title TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT DEFAULT '',
      probation_end_date TEXT DEFAULT '',
      work_hours_per_week REAL NOT NULL DEFAULT 40,
      work_location TEXT DEFAULT '',
      salary_gross REAL DEFAULT NULL,
      currency TEXT DEFAULT 'XOF',
      benefits TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      signatories TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_contracts_tenant ON shr_contracts(tenant_id, employee_id)`,

    `CREATE TABLE IF NOT EXISTS shr_documents (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT DEFAULT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'general',
      classification TEXT NOT NULL DEFAULT 'standard',
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      r2_key TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT DEFAULT '',
      uploaded_by_user_id TEXT NOT NULL,
      uploaded_by_name TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_docs_tenant ON shr_documents(tenant_id, employee_id)`,

    `CREATE TABLE IF NOT EXISTS shr_schedules (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      schedule_type TEXT NOT NULL DEFAULT 'fixed',
      start_time TEXT NOT NULL DEFAULT '08:00',
      end_time TEXT NOT NULL DEFAULT '17:00',
      break_minutes INTEGER NOT NULL DEFAULT 60,
      work_days TEXT NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri',
      tolerance_late_minutes INTEGER NOT NULL DEFAULT 10,
      department_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_sched_tenant ON shr_schedules(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_attendance_events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      work_date TEXT NOT NULL,
      event_type TEXT NOT NULL,
      recorded_at INTEGER NOT NULL,
      timezone TEXT DEFAULT 'Africa/Abidjan',
      source TEXT NOT NULL DEFAULT 'web',
      planned_minutes INTEGER NOT NULL DEFAULT 480,
      worked_minutes INTEGER NOT NULL DEFAULT 0,
      late_minutes INTEGER NOT NULL DEFAULT 0,
      overtime_minutes INTEGER NOT NULL DEFAULT 0,
      anomaly_type TEXT DEFAULT '',
      note TEXT DEFAULT '',
      actor_user_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT ''
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_att_tenant ON shr_attendance_events(tenant_id, work_date)`,

    `CREATE TABLE IF NOT EXISTS shr_attendance_corrections (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      requester_user_id TEXT NOT NULL,
      work_date TEXT NOT NULL,
      requested_in TEXT DEFAULT '',
      requested_out TEXT DEFAULT '',
      previous_summary TEXT DEFAULT '',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      approver_user_id TEXT DEFAULT NULL,
      approver_name TEXT DEFAULT '',
      approver_comment TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_attcorr_tenant ON shr_attendance_corrections(tenant_id, status)`,

    `CREATE TABLE IF NOT EXISTS shr_leave_types (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      annual_allowance_days REAL NOT NULL DEFAULT 24,
      requires_attachment INTEGER NOT NULL DEFAULT 0,
      is_medical INTEGER NOT NULL DEFAULT 0,
      paid INTEGER NOT NULL DEFAULT 1,
      carry_over_max_days REAL NOT NULL DEFAULT 5,
      color TEXT DEFAULT '#435BFF'
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_lt_tenant ON shr_leave_types(tenant_id)`,

    `CREATE TABLE IF NOT EXISTS shr_leave_balances (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      leave_type_id TEXT NOT NULL,
      year INTEGER NOT NULL,
      allocated_days REAL NOT NULL DEFAULT 0,
      used_days REAL NOT NULL DEFAULT 0,
      pending_days REAL NOT NULL DEFAULT 0,
      carried_over_days REAL NOT NULL DEFAULT 0,
      UNIQUE(tenant_id, employee_id, leave_type_id, year)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_lb_tenant ON shr_leave_balances(tenant_id, employee_id)`,

    `CREATE TABLE IF NOT EXISTS shr_leave_requests (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      requester_user_id TEXT NOT NULL,
      leave_type_id TEXT NOT NULL,
      leave_type_name TEXT DEFAULT '',
      is_medical INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      days_count REAL NOT NULL DEFAULT 1,
      is_hourly_permission INTEGER NOT NULL DEFAULT 0,
      hours_count REAL NOT NULL DEFAULT 0,
      reason TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      approver_user_id TEXT DEFAULT NULL,
      approver_name TEXT DEFAULT '',
      approver_comment TEXT DEFAULT '',
      attachment_doc_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_lr_tenant ON shr_leave_requests(tenant_id, status)`,

    `CREATE TABLE IF NOT EXISTS shr_holidays (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      holiday_date TEXT NOT NULL,
      name TEXT NOT NULL,
      country TEXT DEFAULT '',
      recurring INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_hol_tenant ON shr_holidays(tenant_id, holiday_date)`,

    `CREATE TABLE IF NOT EXISTS shr_job_postings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      department_id TEXT DEFAULT NULL,
      site_id TEXT DEFAULT NULL,
      contract_type TEXT NOT NULL DEFAULT 'CDI',
      headcount INTEGER NOT NULL DEFAULT 1,
      budget_min REAL DEFAULT NULL,
      budget_max REAL DEFAULT NULL,
      currency TEXT DEFAULT 'XOF',
      skills TEXT DEFAULT '',
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      requested_by_name TEXT DEFAULT '',
      approved_by_name TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_jobs_tenant ON shr_job_postings(tenant_id, status)`,

    `CREATE TABLE IF NOT EXISTS shr_candidates (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      job_posting_id TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      source TEXT DEFAULT 'Candidature directe',
      stage TEXT NOT NULL DEFAULT 'new',
      score REAL DEFAULT NULL,
      interview_date TEXT DEFAULT '',
      interviewer_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      consent_given INTEGER NOT NULL DEFAULT 1,
      converted_employee_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_cand_tenant ON shr_candidates(tenant_id, job_posting_id)`,

    `CREATE TABLE IF NOT EXISTS shr_lifecycle_tasks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'onboarding',
      title TEXT NOT NULL,
      assignee_role TEXT DEFAULT 'RH',
      due_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      proof_note TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_life_tenant ON shr_lifecycle_tasks(tenant_id, employee_id)`,

    `CREATE TABLE IF NOT EXISTS shr_goals (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      cycle_name TEXT NOT NULL,
      title TEXT NOT NULL,
      indicator TEXT DEFAULT '',
      target_value TEXT DEFAULT '',
      weight_percent REAL NOT NULL DEFAULT 25,
      progress_percent REAL NOT NULL DEFAULT 0,
      due_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_goals_tenant ON shr_goals(tenant_id, employee_id)`,

    `CREATE TABLE IF NOT EXISTS shr_evaluations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      cycle_name TEXT NOT NULL,
      reviewer_name TEXT DEFAULT '',
      self_summary TEXT DEFAULT '',
      manager_summary TEXT DEFAULT '',
      private_notes TEXT DEFAULT '',
      rating REAL DEFAULT NULL,
      progress_plan TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      published_at INTEGER DEFAULT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_eval_tenant ON shr_evaluations(tenant_id, employee_id)`,

    `CREATE TABLE IF NOT EXISTS shr_skills_trainings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'training',
      employee_id TEXT DEFAULT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT '',
      provider TEXT DEFAULT '',
      level_or_status TEXT DEFAULT '',
      duration_hours REAL NOT NULL DEFAULT 0,
      cost REAL DEFAULT NULL,
      currency TEXT DEFAULT 'XOF',
      obtained_date TEXT DEFAULT '',
      expires_date TEXT DEFAULT '',
      mandatory INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_sk_tenant ON shr_skills_trainings(tenant_id, kind)`,

    `CREATE TABLE IF NOT EXISTS shr_payroll_variables (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      period_month TEXT NOT NULL,
      base_salary REAL NOT NULL DEFAULT 0,
      bonus_amount REAL NOT NULL DEFAULT 0,
      allowance_amount REAL NOT NULL DEFAULT 0,
      overtime_amount REAL NOT NULL DEFAULT 0,
      deduction_amount REAL NOT NULL DEFAULT 0,
      net_estimate REAL NOT NULL DEFAULT 0,
      currency TEXT DEFAULT 'XOF',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      validated_by_name TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      UNIQUE(tenant_id, employee_id, period_month)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_pay_tenant ON shr_payroll_variables(tenant_id, period_month)`,

    `CREATE TABLE IF NOT EXISTS shr_calendar_events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'meeting',
      event_date TEXT NOT NULL,
      start_time TEXT DEFAULT '09:00',
      end_time TEXT DEFAULT '10:00',
      participants TEXT DEFAULT '',
      location TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_cal_tenant ON shr_calendar_events(tenant_id, event_date)`,

    `CREATE TABLE IF NOT EXISTS shr_workflows (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      domain TEXT NOT NULL,
      name TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      sla_hours INTEGER NOT NULL DEFAULT 48,
      require_double_approval INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_wf_tenant ON shr_workflows(tenant_id, domain)`,

    `CREATE TABLE IF NOT EXISTS shr_notifications (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      recipient_user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT DEFAULT '',
      severity TEXT NOT NULL DEFAULT 'info',
      link_section TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_notif_user ON shr_notifications(tenant_id, recipient_user_id, is_read)`,

    `CREATE TABLE IF NOT EXISTS shr_audit_events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      actor_user_id TEXT NOT NULL,
      actor_name TEXT DEFAULT '',
      actor_role TEXT DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details_json TEXT DEFAULT '{}',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_audit_tenant ON shr_audit_events(tenant_id, created_at)`,

    `CREATE TABLE IF NOT EXISTS shr_attendance_policies (
      tenant_id TEXT PRIMARY KEY,
      clock_in_window_start TEXT NOT NULL DEFAULT '07:00',
      clock_in_window_end TEXT NOT NULL DEFAULT '10:00',
      work_start_time TEXT NOT NULL DEFAULT '08:00',
      clock_out_window_start TEXT NOT NULL DEFAULT '16:00',
      clock_out_window_end TEXT NOT NULL DEFAULT '20:00',
      work_end_time TEXT NOT NULL DEFAULT '17:00',
      break_minutes INTEGER NOT NULL DEFAULT 60,
      tolerance_late_minutes INTEGER NOT NULL DEFAULT 10,
      strict_windows INTEGER NOT NULL DEFAULT 1,
      work_days TEXT NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri',
      updated_at INTEGER NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS shr_employee_access_codes (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      code_hint TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      expires_at INTEGER NOT NULL,
      used_at INTEGER DEFAULT NULL,
      used_by_user_id TEXT DEFAULT NULL,
      created_by_user_id TEXT NOT NULL,
      created_by_name TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_eac_hash ON shr_employee_access_codes(code_hash, status)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_shr_eac_hash_unique ON shr_employee_access_codes(code_hash)`,
    `CREATE INDEX IF NOT EXISTS idx_shr_eac_emp ON shr_employee_access_codes(tenant_id, employee_id, status)`,

    `CREATE TABLE IF NOT EXISTS shr_code_registry (
      code_hash TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS shr_code_attempts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      attempted_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_attempts_user ON shr_code_attempts(user_id, attempted_at)`,

    `CREATE TABLE IF NOT EXISTS shr_announcements (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'info',
      target_scope TEXT NOT NULL DEFAULT 'all',
      target_department_id TEXT DEFAULT NULL,
      target_employee_id TEXT DEFAULT NULL,
      event_date TEXT DEFAULT '',
      event_time TEXT DEFAULT '',
      location TEXT DEFAULT '',
      created_by_user_id TEXT NOT NULL,
      created_by_name TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_ann_tenant ON shr_announcements(tenant_id, created_at)`,

    `CREATE TABLE IF NOT EXISTS shr_finance_entries (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'expense',
      category TEXT NOT NULL DEFAULT 'Autre',
      title TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      entry_date TEXT NOT NULL,
      payment_method TEXT DEFAULT 'Espèces',
      contact_id TEXT DEFAULT NULL,
      employee_id TEXT DEFAULT NULL,
      document_id TEXT DEFAULT NULL,
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_fin_tenant ON shr_finance_entries(tenant_id, entry_date DESC)`,

    `CREATE TABLE IF NOT EXISTS shr_business_contacts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'client',
      name TEXT NOT NULL,
      company_name TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      category TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_bcon_tenant ON shr_business_contacts(tenant_id, kind, name)`,

    `CREATE TABLE IF NOT EXISTS shr_commercial_deals (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'invoice',
      reference TEXT DEFAULT '',
      title TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XOF',
      issue_date TEXT NOT NULL,
      due_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_cdeal_tenant ON shr_commercial_deals(tenant_id, issue_date DESC)`,

    `CREATE TABLE IF NOT EXISTS shr_reminders_checklists (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'reminder',
      title TEXT NOT NULL,
      category TEXT DEFAULT 'Général',
      due_date TEXT DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'todo',
      items_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_shr_rem_tenant ON shr_reminders_checklists(tenant_id, status, due_date)`,
  ];

  for (const sql of statements) {
    await db.prepare(sql).run();
  }
  try {
    await db.prepare(`ALTER TABLE shr_calendar_events ADD COLUMN status TEXT DEFAULT 'todo'`).run();
  } catch {
    // Colonne déjà existante
  }
  try {
    await db.prepare(`ALTER TABLE shr_organizations ADD COLUMN logo_url TEXT DEFAULT NULL`).run();
  } catch {
    // Colonne déjà existante
  }
  await ensureStudyHrAiSchema(db);
  initializedStudyHrDbs.add(db);
}

// ============================================================================
// 4. AUDIT APPEND-ONLY & NOTIFICATIONS & STORAGE ACCOUNTING
// ============================================================================

async function logAudit(
  db: any,
  tenantId: string,
  actorUserId: string,
  actorName: string,
  actorRole: string,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, any> = {}
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO shr_audit_events (id, tenant_id, actor_user_id, actor_name, actor_role, action, entity_type, entity_id, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        randomId('aud'),
        tenantId,
        actorUserId,
        actorName || 'Utilisateur',
        actorRole || 'employee',
        action,
        entityType,
        entityId || '',
        JSON.stringify(details).slice(0, 2000),
        Date.now()
      )
      .run();
  } catch {
    // ne bloque pas la requête métier si l'audit échoue de manière transitoire
  }
}

async function createNotification(
  db: any,
  tenantId: string,
  recipientUserId: string,
  title: string,
  body: string,
  severity: 'info' | 'warning' | 'success' | 'error',
  linkSection: string,
  orgName?: string
): Promise<void> {
  if (!recipientUserId) return;
  const cleanTitle = cleanStr(title, 180);
  const cleanBody = cleanStr(body, 500);
  const notifId = randomId('ntf');
  try {
    await db
      .prepare(
        `INSERT INTO shr_notifications (id, tenant_id, recipient_user_id, title, body, severity, link_section, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .bind(notifId, tenantId, recipientUserId, cleanTitle, cleanBody, severity, linkSection, Date.now())
      .run();
  } catch {}

  // Synchroniser également vers le centre global StudyCloud (menu Notifications + notifications Push PWA)
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          item_ref TEXT,
          type TEXT DEFAULT 'info',
          category TEXT DEFAULT 'system',
          meta_json TEXT,
          is_read INTEGER DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`
      )
      .run();
    const globalTitle =
      orgName && !cleanTitle.toLowerCase().includes(orgName.toLowerCase())
        ? cleanStr(`« ${orgName} » — ${cleanTitle}`, 180)
        : cleanTitle;
    const metaJson = JSON.stringify({
      source: 'axio',
      tenantId,
      orgName: orgName || '',
      linkSection,
      severity,
    });
    try {
      await db
        .prepare(
          `INSERT INTO notifications (id, user_id, title, description, item_ref, type, category, meta_json, is_read, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'axio', ?, 0, CURRENT_TIMESTAMP)`
        )
        .bind(`axio_${notifId}`, recipientUserId, globalTitle, cleanBody, tenantId, severity, metaJson)
        .run();
    } catch {
      await db
        .prepare(
          `INSERT INTO notifications (id, user_id, title, description, item_ref, type, is_read, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`
        )
        .bind(`axio_${notifId}`, recipientUserId, globalTitle, cleanBody, tenantId, severity)
        .run();
    }
  } catch {}
}

export async function computeStudyHrStorageForOwner(
  db: any,
  userId: string
): Promise<{ r2Bytes: number; filesCount: number; d1TextBytes: number; d1Bytes: number; d1RowsCount: number }> {
  try {
    const orgs = await db
      .prepare(
        `SELECT id,
                LENGTH(COALESCE(name, '')) + LENGTH(COALESCE(legal_name, '')) + LENGTH(COALESCE(country, '')) + LENGTH(COALESCE(logo_url, '')) AS textBytes
         FROM shr_organizations
         WHERE owner_user_id = ?`
      )
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    const orgRows: any[] = orgs?.results || [];
    const orgIds: string[] = orgRows.map((r: any) => String(r.id)).filter(Boolean);
    const orgTextBytes = orgRows.reduce((acc: number, r: any) => acc + Number(r?.textBytes || 0), 0);

    if (orgIds.length === 0) {
      const [aiConvStats, aiMsgStats] = await Promise.all([
        db
          .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(title, '')) + LENGTH(COALESCE(last_message_preview, ''))), 0) AS textBytes FROM shr_ai_conversations WHERE user_id = ?`)
          .bind(userId)
          .first()
          .catch(() => null),
        db
          .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(content, '')) + LENGTH(COALESCE(proposed_actions_json, '')) + LENGTH(COALESCE(sources_json, '')) + LENGTH(COALESCE(attachments_json, '')) + LENGTH(COALESCE(followups_json, ''))), 0) AS textBytes FROM shr_ai_messages WHERE user_id = ?`)
          .bind(userId)
          .first()
          .catch(() => null),
      ]);
      const aiRows = Number(aiConvStats?.cnt || 0) + Number(aiMsgStats?.cnt || 0);
      const aiTextBytes = Number(aiConvStats?.textBytes || 0) + Number(aiMsgStats?.textBytes || 0);
      return {
        r2Bytes: 0,
        filesCount: 0,
        d1TextBytes: aiTextBytes,
        d1Bytes: aiTextBytes + aiRows * 160,
        d1RowsCount: aiRows,
      };
    }

    const placeholders = orgIds.map(() => '?').join(',');
    const countTenantTable = (table: string, textExpr: string) =>
      db
        .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(${textExpr}), 0) AS textBytes FROM ${table} WHERE tenant_id IN (${placeholders})`)
        .bind(...orgIds)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 }));

    const [
      docStats,
      aiConvStats,
      aiMsgStats,
      empStats,
      deptStats,
      contractStats,
      attStats,
      leaveStats,
      payrollStats,
      annStats,
      calStats,
      histStats,
      auditStats,
      notifStats,
      memStats,
      financeStats,
      contactStats,
      dealStats,
      reminderStats,
      miscRowCounts,
    ] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes, COALESCE(SUM(LENGTH(COALESCE(title, '')) + LENGTH(COALESCE(file_name, '')) + LENGTH(COALESCE(r2_key, ''))), 0) AS textBytes FROM shr_documents WHERE tenant_id IN (${placeholders})`)
        .bind(...orgIds)
        .first()
        .catch(() => ({ cnt: 0, bytes: 0, textBytes: 0 })),
      db
        .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(title, '')) + LENGTH(COALESCE(last_message_preview, ''))), 0) AS textBytes FROM shr_ai_conversations WHERE tenant_id IN (${placeholders}) OR user_id = ?`)
        .bind(...orgIds, userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(content, '')) + LENGTH(COALESCE(proposed_actions_json, '')) + LENGTH(COALESCE(sources_json, '')) + LENGTH(COALESCE(attachments_json, '')) + LENGTH(COALESCE(followups_json, ''))), 0) AS textBytes FROM shr_ai_messages WHERE tenant_id IN (${placeholders}) OR user_id = ?`)
        .bind(...orgIds, userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      countTenantTable(
        'shr_employees',
        `LENGTH(COALESCE(first_name,'')) + LENGTH(COALESCE(last_name,'')) + LENGTH(COALESCE(preferred_name,'')) + LENGTH(COALESCE(email,'')) + LENGTH(COALESCE(phone,'')) + LENGTH(COALESCE(job_title,'')) + LENGTH(COALESCE(address,'')) + LENGTH(COALESCE(national_id,'')) + LENGTH(COALESCE(emergency_contact_name,'')) + LENGTH(COALESCE(emergency_contact_phone,'')) + LENGTH(COALESCE(bank_iban,'')) + LENGTH(COALESCE(hr_confidential_notes,'')) + LENGTH(COALESCE(avatar_url,''))`
      ),
      countTenantTable('shr_departments', `LENGTH(COALESCE(name,'')) + LENGTH(COALESCE(code,''))`),
      countTenantTable('shr_contracts', `LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(benefits,'')) + LENGTH(COALESCE(notes,''))`),
      countTenantTable('shr_attendance_events', `LENGTH(COALESCE(note,'')) + LENGTH(COALESCE(event_type,''))`),
      countTenantTable('shr_leave_requests', `LENGTH(COALESCE(reason,'')) + LENGTH(COALESCE(approver_comment,'')) + LENGTH(COALESCE(leave_type_name,''))`),
      countTenantTable('shr_payroll_variables', `LENGTH(COALESCE(notes,'')) + LENGTH(COALESCE(period_month,''))`),
      countTenantTable('shr_announcements', `LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(message,'')) + LENGTH(COALESCE(location,''))`),
      countTenantTable('shr_calendar_events', `LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(location,'')) + LENGTH(COALESCE(notes,''))`),
      countTenantTable('shr_employee_history', `LENGTH(COALESCE(previous_value,'')) + LENGTH(COALESCE(new_value,'')) + LENGTH(COALESCE(reason,''))`),
      countTenantTable('shr_audit_events', `LENGTH(COALESCE(action,'')) + LENGTH(COALESCE(details_json,''))`),
      countTenantTable('shr_notifications', `LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(body,''))`),
      countTenantTable('shr_memberships', `LENGTH(COALESCE(email,'')) + LENGTH(COALESCE(full_name,''))`),
      countTenantTable('shr_finance_entries', `LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(category,'')) + LENGTH(COALESCE(payment_method,'')) + LENGTH(COALESCE(notes,''))`),
      countTenantTable('shr_business_contacts', `LENGTH(COALESCE(name,'')) + LENGTH(COALESCE(company_name,'')) + LENGTH(COALESCE(phone,'')) + LENGTH(COALESCE(email,'')) + LENGTH(COALESCE(address,'')) + LENGTH(COALESCE(category,'')) + LENGTH(COALESCE(notes,''))`),
      countTenantTable('shr_commercial_deals', `LENGTH(COALESCE(reference,'')) + LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(notes,''))`),
      countTenantTable('shr_reminders_checklists', `LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(category,'')) + LENGTH(COALESCE(items_json,'')) + LENGTH(COALESCE(notes,''))`),
      Promise.all(
        [
          'shr_companies',
          'shr_sites',
          'shr_teams',
          'shr_positions',
          'shr_delegations',
          'shr_schedules',
          'shr_attendance_corrections',
          'shr_attendance_policies',
          'shr_leave_types',
          'shr_leave_balances',
          'shr_holidays',
          'shr_job_postings',
          'shr_candidates',
          'shr_lifecycle_tasks',
          'shr_goals',
          'shr_evaluations',
          'shr_skills_trainings',
          'shr_workflows',
          'shr_employee_access_codes',
        ].map((t) =>
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${t} WHERE tenant_id IN (${placeholders})`)
            .bind(...orgIds)
            .first()
            .catch(() => ({ cnt: 0 }))
        )
      ),
    ]);

    const miscRows = miscRowCounts.reduce((acc: number, r: any) => acc + Number(r?.cnt || 0), 0);
    const countedStats = [
      docStats,
      aiConvStats,
      aiMsgStats,
      empStats,
      deptStats,
      contractStats,
      attStats,
      leaveStats,
      payrollStats,
      annStats,
      calStats,
      histStats,
      auditStats,
      notifStats,
      memStats,
      financeStats,
      contactStats,
      dealStats,
      reminderStats,
    ];
    const totalRows = orgIds.length + miscRows + countedStats.reduce((acc, r: any) => acc + Number(r?.cnt || 0), 0);
    const totalTextBytes =
      orgTextBytes +
      miscRows * 160 +
      countedStats.reduce((acc, r: any) => acc + Number(r?.textBytes || 0), 0);

    return {
      r2Bytes: Number(docStats?.bytes || 0),
      filesCount: Number(docStats?.cnt || 0),
      d1TextBytes: totalTextBytes,
      d1Bytes: totalTextBytes + totalRows * 160,
      d1RowsCount: totalRows,
    };
  } catch {
    return { r2Bytes: 0, filesCount: 0, d1TextBytes: 0, d1Bytes: 0, d1RowsCount: 0 };
  }
}

// ============================================================================
// 5. ACCÈS TENANT & SCOPE SERVEUR
// ============================================================================

interface TenantContext {
  tenantId: string;
  org: any;
  membership: any;
  role: StudyHrRole;
  perms: StudyHrPermissionsMap;
  myEmployeeId: string | null;
  actorName: string;
  actorUserId: string;
}

async function resolveTenantContext(
  db: any,
  tenantId: string,
  authUser: { userId: string; email?: string; name?: string }
): Promise<TenantContext | null> {
  if (!tenantId) return null;
  const org = await db.prepare(`SELECT * FROM shr_organizations WHERE id = ?`).bind(tenantId).first();
  if (!org) return null;

  let membership = await db
    .prepare(`SELECT * FROM shr_memberships WHERE tenant_id = ? AND user_id = ? AND status = 'active'`)
    .bind(tenantId, authUser.userId)
    .first();

  if (!membership && org.owner_user_id === authUser.userId) {
    const id = randomId('mem');
    await db
      .prepare(
        `INSERT OR IGNORE INTO shr_memberships (id, tenant_id, user_id, email, full_name, role, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'owner', 'active', ?)`
      )
      .bind(id, tenantId, authUser.userId, authUser.email || '', authUser.name || 'Propriétaire', Date.now())
      .run();
    membership = await db
      .prepare(`SELECT * FROM shr_memberships WHERE tenant_id = ? AND user_id = ?`)
      .bind(tenantId, authUser.userId)
      .first();
  }

  // Permet l'activation uniquement si l'invitation est encore en attente (user_id LIKE 'pending_%')
  // Ne jamais écraser un user_id déjà rattaché à un autre compte existant.
  if (!membership && authUser.email) {
    const byEmail = await db
      .prepare(`SELECT * FROM shr_memberships WHERE tenant_id = ? AND user_id LIKE 'pending_%' AND LOWER(email) = LOWER(?) AND status = 'active' LIMIT 1`)
      .bind(tenantId, authUser.email)
      .first();
    if (byEmail && canClaimPendingMembership(byEmail.user_id, byEmail.email, authUser.email)) {
      await db
        .prepare(`UPDATE shr_memberships SET user_id = ? WHERE id = ? AND tenant_id = ? AND user_id LIKE 'pending_%'`)
        .bind(authUser.userId, byEmail.id, tenantId)
        .run();
      membership = { ...byEmail, user_id: authUser.userId };
    }
  }

  if (!membership) return null;
  const role: StudyHrRole = VALID_ROLES.has(membership.role as StudyHrRole) ? (membership.role as StudyHrRole) : 'employee';
  const perms = computeStudyHrPermissions(role);

  let myEmployeeId: string | null = membership.employee_id || null;
  if (!myEmployeeId) {
    const emp = await db
      .prepare(
        `SELECT id, status FROM shr_employees WHERE tenant_id = ? AND (user_id = ? OR ((user_id IS NULL OR user_id = '') AND email != '' AND LOWER(email) = LOWER(?))) LIMIT 1`
      )
      .bind(tenantId, authUser.userId, authUser.email || '')
      .first();
    if (emp) {
      if (role === 'employee' && (emp.status === 'suspended' || emp.status === 'exited' || emp.status === 'archived')) {
        return null;
      }
      myEmployeeId = emp.id;
    }
  } else if (role === 'employee') {
    const empStatusRow = await db
      .prepare(`SELECT status FROM shr_employees WHERE id = ? AND tenant_id = ? LIMIT 1`)
      .bind(myEmployeeId, tenantId)
      .first();
    if (empStatusRow && (empStatusRow.status === 'suspended' || empStatusRow.status === 'exited' || empStatusRow.status === 'archived')) {
      return null;
    }
  }

  return {
    tenantId,
    org,
    membership,
    role,
    perms,
    myEmployeeId,
    actorName: authUser.name || membership.full_name || authUser.email || 'Utilisateur',
    actorUserId: authUser.userId,
  };
}

/**
 * Génère un code d'accès personnel garanti 100% unique dans toute l'histoire de la plateforme
 * grâce à shr_code_registry (clé primaire sur code_hash, jamais supprimé).
 */
async function issueUniqueEmployeeAccessCode(params: {
  db: any;
  jwtSecret: string;
  tenantId: string;
  employeeId: string;
  actorUserId: string;
  actorName: string;
  validDays: number;
  resetExistingLink?: boolean;
  existingUserId?: string | null;
}): Promise<{ ok: true; code: string; codeHint: string; expiresAt: number; validDays: number } | { ok: false; error: string }> {
  const { db, jwtSecret, tenantId, employeeId, actorUserId, actorName, resetExistingLink, existingUserId } = params;
  const validDays = Math.max(1, Math.min(30, Math.round(safeNum(params.validDays, 7))));
  const now = Date.now();
  const expiresAt = now + validDays * 24 * 60 * 60 * 1000;

  let chosenCode = '';
  let chosenHash = '';
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = generateReadableAccessCode();
    const candidateHash = await hashAccessCode(candidate, jwtSecret);
    if (!candidateHash) {
      return { ok: false, error: "Impossible de sécuriser le code d'accès pour le moment." };
    }
    const alreadyInCodes = await db
      .prepare(`SELECT 1 FROM shr_employee_access_codes WHERE code_hash = ? LIMIT 1`)
      .bind(candidateHash)
      .first();
    if (alreadyInCodes) {
      await db.prepare(`INSERT OR IGNORE INTO shr_code_registry (code_hash, created_at) VALUES (?, ?)`).bind(candidateHash, now).run();
      continue;
    }
    const regRes = await db
      .prepare(`INSERT OR IGNORE INTO shr_code_registry (code_hash, created_at) VALUES (?, ?)`)
      .bind(candidateHash, now)
      .run();
    const inserted = Number(regRes?.meta?.changes ?? 0);
    if (inserted === 1) {
      chosenCode = candidate;
      chosenHash = candidateHash;
      break;
    }
  }

  if (!chosenCode || !chosenHash) {
    return { ok: false, error: "Impossible de générer un code unique. Veuillez réessayer." };
  }

  const codeHint = maskAccessCode(chosenCode);
  const ops: any[] = [
    db
      .prepare(`UPDATE shr_employee_access_codes SET status = 'revoked' WHERE tenant_id = ? AND employee_id = ? AND status = 'active'`)
      .bind(tenantId, employeeId),
    db
      .prepare(
        `INSERT INTO shr_employee_access_codes (id, tenant_id, employee_id, code_hash, code_hint, status, expires_at, created_by_user_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
      )
      .bind(randomId('eac'), tenantId, employeeId, chosenHash, codeHint, expiresAt, actorUserId, actorName, now),
  ];

  if (resetExistingLink && existingUserId) {
    ops.push(
      db.prepare(`UPDATE shr_employees SET user_id = NULL, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(now, employeeId, tenantId),
      db.prepare(`UPDATE shr_memberships SET status = 'suspended' WHERE tenant_id = ? AND employee_id = ? AND role = 'employee'`).bind(tenantId, employeeId)
    );
  }

  await db.batch(ops);
  return { ok: true, code: chosenCode, codeHint, expiresAt, validDays };
}

function filterEmployeesByScope(rows: any[], ctx: TenantContext): any[] {
  const { role, membership, myEmployeeId } = ctx;
  if (
    role === 'owner' ||
    role === 'hr_admin' ||
    role === 'hr_director' ||
    role === 'hr_manager' ||
    role === 'payroll_manager' ||
    role === 'executive' ||
    role === 'auditor' ||
    role === 'recruiter' ||
    role === 'training_manager'
  ) {
    return rows.filter((e) => {
      if (membership.company_id && e.company_id && e.company_id !== membership.company_id) return false;
      if (membership.site_id && e.site_id && e.site_id !== membership.site_id) return false;
      return true;
    });
  }
  if (role === 'site_director' && membership.site_id) {
    return rows.filter((e) => e.site_id === membership.site_id || e.id === myEmployeeId);
  }
  if (role === 'dept_head' && membership.department_id) {
    return rows.filter((e) => e.department_id === membership.department_id || e.id === myEmployeeId);
  }
  if (role === 'manager') {
    return rows.filter(
      (e) =>
        e.id === myEmployeeId ||
        (myEmployeeId && e.manager_employee_id === myEmployeeId) ||
        (membership.department_id && e.department_id === membership.department_id)
    );
  }
  // Rôle salarié : accès à sa fiche + annuaire basique (sans salaires/notes/infos perso grâce à redactEmployeeRow)
  return rows;
}

// Aucune donnée pré-remplie automatiquement à la création d'une entreprise :
// toutes les entités (sociétés, sites, départements, horaires, types de congés,
// jours fériés, workflows et dossiers) proviennent exclusivement des saisies enregistrées en base.

// ============================================================================
// 6. ASSISTANT IA STUDYHR (FILTRÉ PAR PERMISSIONS AVANT CONTEXTE)
// ============================================================================

export function buildPermissionFilteredAiContext(
  ctx: TenantContext,
  summary: {
    activeEmployeesCount: number;
    departments: Array<{ name: string; count: number }>;
    pendingLeavesCount: number;
    expiringContractsCount: number;
    openJobsCount: number;
    totalMonthlyPayroll: number | null;
    currency: string;
  }
): string {
  const lines = [
    `Organisation : ${ctx.org.name} (${ctx.org.country || 'N/A'})`,
    `Rôle de l'utilisateur demandeur : ${ctx.role}`,
    `Effectif actif visible : ${summary.activeEmployeesCount}`,
    `Départements : ${summary.departments.map((d) => `${d.name} (${d.count})`).join(', ') || 'Aucun'}`,
    `Demandes de congés en attente : ${summary.pendingLeavesCount}`,
    `Contrats arrivant à échéance (60 jours) : ${summary.expiringContractsCount}`,
    `Postes ouverts au recrutement : ${summary.openJobsCount}`,
  ];
  // Confidentialité stricte : masse salariale UNIQUEMENT si canViewPayroll = true
  if (ctx.perms.canViewPayroll && summary.totalMonthlyPayroll !== null) {
    lines.push(`Masse salariale mensuelle agrégée (confidentiel autorisé) : ${summary.totalMonthlyPayroll} ${summary.currency}`);
  } else {
    lines.push(`Données salariales : NON AUTORISÉES pour ce rôle (ne jamais estimer ni divulguer de salaires).`);
  }
  lines.push(`Notes privées RH et justificatifs médicaux : EXCLUS du contexte IA.`);
  return lines.join('\n');
}

// ============================================================================
// 7. ROUTEUR PRINCIPAL /api/studyhr/*
// ============================================================================

export async function handleStudyHrRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: StudyHrDeps
): Promise<Response | null> {
  if (!path.startsWith('/api/studyhr/')) return null;

  const { db, bucket, rawEnv, origin, jwtSecret, getAuthUser, corsHeaders, jsonResponse, errorResponse, checkStorageQuota, recalculateUserStorage } = deps;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  await ensureStudyHrSchema(db);

  // --------------------------------------------------------------------------
  // ROUTE PUBLIQUE SIGNÉE (HMAC 15 MIN) : TÉLÉCHARGEMENT DOCUMENT PRIVÉ R2
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/media' && method === 'GET') {
    const tenantId = url.searchParams.get('t') || '';
    const docId = url.searchParams.get('id') || '';
    const exp = Number(url.searchParams.get('exp') || 0);
    const sig = url.searchParams.get('sig') || '';

    if (!tenantId || !docId || !exp || !sig) {
      return errorResponse('Lien de document invalide.', 400, origin);
    }

    const doc = await db
      .prepare(`SELECT * FROM shr_documents WHERE id = ? AND tenant_id = ?`)
      .bind(docId, tenantId)
      .first();
    if (!doc) return errorResponse('Document introuvable.', 404, origin);

    const valid = await verifyMediaToken(jwtSecret, tenantId, docId, doc.r2_key, exp, sig);
    if (!valid) return errorResponse('Ce lien de téléchargement a expiré. Actualisez la page et réessayez.', 403, origin);

    const r2 = bucket || rawEnv?.BUCKET;
    if (!r2) return errorResponse('Le coffre documentaire est momentanément indisponible.', 500, origin);

    const obj = await r2.get(doc.r2_key);
    if (!obj) return errorResponse('Ce document est introuvable.', 404, origin);

    const safeFileName = cleanStr(doc.file_name || 'document', 120).replace(/["\r\n;/\\]/g, '_');
    const ext = String(doc.r2_key || '').split('.').pop()?.toLowerCase() || '';
    const safeMime = SAFE_MIME_BY_EXT[ext] || 'application/octet-stream';
    const forceDownload = url.searchParams.get('dl') === '1';
    const disposition = forceDownload ? 'attachment' : 'inline';
    const headers: Record<string, string> = {
      ...corsHeaders(origin),
      'Content-Type': safeMime,
      'Content-Disposition': `${disposition}; filename="${safeFileName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store, max-age=0',
    };
    if (forceDownload) {
      headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
    }
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // AUTHENTIFICATION OBLIGATOIRE POUR TOUTES LES AUTRES ROUTES
  // --------------------------------------------------------------------------
  const authUser = await getAuthUser(request);
  if (!authUser || !authUser.userId) {
    return errorResponse('Veuillez vous connecter pour accéder à votre espace entreprise.', 401, origin);
  }

  // Contrôle d'accès monétisé côté serveur (actif uniquement si l'admin a basculé 'axio' en Payant ; supporte l'héritage créateur/entreprise)
  const tenantHint = request.headers.get('X-StudyHR-Tenant') || url.searchParams.get('tenantId') || null;
  const axioAccess = await checkUserAppAccess(db, String(authUser.userId), 'axio', Date.now(), tenantHint).catch(() => null);
  if (axioAccess && !axioAccess.allowed) {
    return jsonResponse(
      {
        success: false,
        code: 'APP_PAYMENT_REQUIRED',
        appKey: 'axio',
        status: axioAccess.status,
        organizationBillingRequired: Boolean(axioAccess.organizationBillingRequired),
        error:
          axioAccess.reason ||
          "Un accès ou abonnement actif est requis pour utiliser l'application Axio.",
      },
      402,
      origin
    );
  }

  const readBody = async (): Promise<any> => {
    try {
      const maxBytes = path === '/api/studyhr/documents' ? 24_000_000 : path.startsWith('/api/studyhr/ai/') ? 1_400_000 : 512_000;
      const cl = Number(request.headers.get('Content-Length') || 0);
      if (cl > maxBytes) return {};
      const text = await request.text();
      if (!text || text.length > maxBytes) return {};
      return JSON.parse(text);
    } catch {
      return {};
    }
  };

  // --------------------------------------------------------------------------
  // A. ORGANISATIONS (LISTER / CRÉER / MODIFIER)
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/organizations' && method === 'GET') {
    const rows = await db
      .prepare(
        `SELECT o.*, m.role AS my_role, m.employee_id AS my_employee_id
         FROM shr_organizations o
         INNER JOIN shr_memberships m ON m.tenant_id = o.id
         WHERE (m.user_id = ? OR (m.user_id LIKE 'pending_%' AND m.email != '' AND LOWER(m.email) = LOWER(?))) AND m.status = 'active'
         ORDER BY o.updated_at DESC`
      )
      .bind(authUser.userId, authUser.email || '')
      .all();

    const list = (rows?.results || []).map((o: any) => ({
      id: o.id,
      ownerUserId: o.owner_user_id,
      name: o.name,
      legalName: o.legal_name || '',
      country: o.country || '',
      currency: o.currency || 'XOF',
      timezone: o.timezone || 'Africa/Abidjan',
      matriculePrefix: o.matricule_prefix || 'EMP',
      requirePrimaryManager: Boolean(o.require_primary_manager),
      doubleSalaryApproval: Boolean(o.double_salary_approval),
      cvRetentionMonths: Number(o.cv_retention_months || 24),
      logoUrl: sanitizeSafeImageUrl(o.logo_url) || null,
      myRole: o.my_role || 'employee',
      myEmployeeId: o.my_employee_id || null,
      createdAt: Number(o.created_at || 0),
      updatedAt: Number(o.updated_at || 0),
    }));
    return jsonResponse({ organizations: list }, 200, origin);
  }

  // Annuaire minimal de recherche d'entreprise pour rejoindre via code (GET /api/studyhr/directory?q=...)
  if (path === '/api/studyhr/directory' && method === 'GET') {
    const dirRl = await checkStudyHrRateLimit(db, 'directory_search', authUser.userId, 30, 5 * 60 * 1000);
    if (!dirRl.allowed) {
      return errorResponse('Trop de recherches d\'entreprises. Veuillez patienter quelques instants.', 429, origin);
    }
    const rawQ = cleanStr(url.searchParams.get('q') || '', 80);
    if (rawQ.length < 2) {
      return jsonResponse({ companies: [] }, 200, origin);
    }
    const escaped = rawQ.replace(/[\\%_]/g, '\\$&');
    const likeTerm = `%${escaped}%`;
    const rows = await db
      .prepare(
        `SELECT o.id, o.name, o.legal_name, o.country,
                (SELECT s.city FROM shr_sites s WHERE s.tenant_id = o.id ORDER BY s.created_at ASC LIMIT 1) AS city
         FROM shr_organizations o
         WHERE LOWER(o.name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.legal_name) LIKE LOWER(?) ESCAPE '\\'
         ORDER BY o.name ASC
         LIMIT 12`
      )
      .bind(likeTerm, likeTerm)
      .all();
    const companies = (rows?.results || []).map((r: any) => ({
      id: r.id,
      name: r.name,
      country: r.country || '',
      city: r.city || '',
    }));
    return jsonResponse({ companies }, 200, origin);
  }

  // Rejoindre une entreprise en tant qu'employé / stagiaire via entreprise sélectionnée + code unique (POST /api/studyhr/join)
  if (path === '/api/studyhr/join' && method === 'POST') {
    const body = await readBody();
    const targetTenantId = cleanStr(body.tenantId, 80);
    const rawCode = cleanStr(body.code, 40);
    const normCode = normalizeAccessCode(rawCode);
    if (!targetTenantId) {
      return errorResponse('Veuillez d\'abord rechercher et sélectionner votre entreprise dans la liste.', 400, origin);
    }
    if (normCode.length < 8) {
      return errorResponse('Code d\'accès invalide. Vérifiez le code remis par votre entreprise.', 400, origin);
    }

    const now = Date.now();
    const windowStart = now - 15 * 60 * 1000;
    const recentAttempts = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM shr_code_attempts WHERE user_id = ? AND attempted_at >= ?`)
      .bind(authUser.userId, windowStart)
      .first();
    if (Number(recentAttempts?.cnt || 0) >= 8) {
      return errorResponse('Trop de tentatives. Veuillez patienter quelques minutes avant de réessayer.', 429, origin);
    }

    const codeHash = await hashAccessCode(normCode, jwtSecret);
    if (!codeHash) {
      return errorResponse('Service d\'activation temporairement indisponible.', 500, origin);
    }

    const codeRow = await db
      .prepare(`SELECT * FROM shr_employee_access_codes WHERE tenant_id = ? AND code_hash = ? AND status = 'active' LIMIT 1`)
      .bind(targetTenantId, codeHash)
      .first();

    if (!codeRow || Number(codeRow.expires_at || 0) < now) {
      await db
        .prepare(`INSERT INTO shr_code_attempts (id, user_id, attempted_at) VALUES (?, ?, ?)`)
        .bind(randomId('attc'), authUser.userId, now)
        .run();
      if (codeRow && Number(codeRow.expires_at || 0) < now) {
        await db.prepare(`UPDATE shr_employee_access_codes SET status = 'expired' WHERE id = ?`).bind(codeRow.id).run();
        return errorResponse('Ce code d\'accès a expiré. Demandez un nouveau code à votre responsable RH.', 410, origin);
      }
      return errorResponse('Code invalide pour cette entreprise ou déjà utilisé. Vérifiez le nom de l\'entreprise et votre code.', 404, origin);
    }

    const emp = await db
      .prepare(`SELECT * FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(codeRow.employee_id, codeRow.tenant_id)
      .first();
    const org = await db
      .prepare(`SELECT * FROM shr_organizations WHERE id = ?`)
      .bind(codeRow.tenant_id)
      .first();

    if (!emp || !org) {
      return errorResponse('Dossier collaborateur ou entreprise introuvable.', 404, origin);
    }
    if (emp.status === 'exited' || emp.status === 'archived' || emp.status === 'suspended') {
      return errorResponse('Votre accès a été suspendu ou ce dossier n\'est plus actif. Contactez votre entreprise.', 403, origin);
    }
    if (emp.user_id && emp.user_id !== authUser.userId) {
      return errorResponse('Ce dossier est déjà lié à un autre compte. Demandez aux RH de réinitialiser votre accès.', 409, origin);
    }

    // Activation atomique : vérifie que le code est toujours 'active' avant de le consommer
    const claimRes = await db
      .prepare(`UPDATE shr_employee_access_codes SET status = 'used', used_at = ?, used_by_user_id = ? WHERE id = ? AND status = 'active'`)
      .bind(now, authUser.userId, codeRow.id)
      .run();
    const changes = Number(claimRes?.meta?.changes ?? 1);
    if (changes === 0) {
      return errorResponse('Ce code d\'accès vient déjà d\'être utilisé.', 409, origin);
    }

    const existingMem = await db
      .prepare(`SELECT * FROM shr_memberships WHERE tenant_id = ? AND user_id = ?`)
      .bind(codeRow.tenant_id, authUser.userId)
      .first();

    const empFullName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || authUser.name || 'Collaborateur';

    if (existingMem) {
      // Conserve le rôle supérieur s'il existe déjà, tout en liant le dossier employé
      await db
        .prepare(`UPDATE shr_memberships SET employee_id = ?, status = 'active', full_name = COALESCE(NULLIF(full_name, ''), ?) WHERE id = ?`)
        .bind(emp.id, empFullName, existingMem.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO shr_memberships (id, tenant_id, user_id, email, full_name, role, company_id, site_id, department_id, employee_id, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'employee', ?, ?, ?, ?, 'active', ?)`
        )
        .bind(
          randomId('mem'),
          codeRow.tenant_id,
          authUser.userId,
          authUser.email || emp.email || '',
          empFullName,
          emp.company_id || null,
          emp.site_id || null,
          emp.department_id || null,
          emp.id,
          now
        )
        .run();
    }

    await db
      .prepare(`UPDATE shr_employees SET user_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
      .bind(authUser.userId, now, emp.id, codeRow.tenant_id)
      .run();

    // Nettoyer les anciennes tentatives échouées de cet utilisateur
    await db.prepare(`DELETE FROM shr_code_attempts WHERE user_id = ?`).bind(authUser.userId).run();

    if (org.owner_user_id && org.owner_user_id !== authUser.userId) {
      await createNotification(
        db,
        codeRow.tenant_id,
        org.owner_user_id,
        'Portail Employé activé',
        `${empFullName} (${emp.matricule}) a lié son compte et rejoint votre entreprise.`,
        'success',
        'employees'
      );
    }

    await logAudit(db, codeRow.tenant_id, authUser.userId, empFullName, 'employee', 'employee.access_code_claimed', 'employee', emp.id, {
      matricule: emp.matricule,
    });

    return jsonResponse(
      {
        ok: true,
        tenantId: codeRow.tenant_id,
        organizationName: org.name,
        employeeId: emp.id,
        employeeName: empFullName,
      },
      200,
      origin
    );
  }

  if (path === '/api/studyhr/organizations' && method === 'POST') {
    if (checkStorageQuota) {
      const q = await checkStorageQuota(authUser.userId, 4096);
      if (!q.allowed) {
        return errorResponse(q.error || 'Votre quota de stockage est atteint. Augmentez votre espace pour créer une entreprise.', 413, origin);
      }
    }
    const body = await readBody();
    const name = cleanStr(body.name, 140);
    if (!name) return errorResponse('Le nom de l\'organisation est obligatoire.', 400, origin);

    const now = Date.now();
    const tenantId = randomId('org');
    const legalName = cleanStr(body.legalName || name, 180);
    const country = cleanStr(body.country || "Côte d'Ivoire", 80);
    const currency = cleanStr(body.currency || 'XOF', 12).toUpperCase();
    const timezone = cleanStr(body.timezone || 'Africa/Abidjan', 64);
    const matriculePrefix = cleanStr(body.matriculePrefix || 'EMP', 12).toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'EMP';

    await db
      .prepare(
        `INSERT INTO shr_organizations (id, owner_user_id, name, legal_name, country, currency, timezone, matricule_prefix, require_primary_manager, double_salary_approval, cv_retention_months, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 24, ?, ?)`
      )
      .bind(tenantId, authUser.userId, name, legalName, country, currency, timezone, matriculePrefix, now, now)
      .run();

    // Enregistrer uniquement le créateur comme propriétaire / administrateur de l'espace entreprise.
    // Aucune donnée pré-remplie (0 employé, 0 jour férié, 0 département, 0 horaire, 0 congé).
    const fullName = cleanStr(authUser.name || body.ownerName || 'Direction', 120);

    await db
      .prepare(
        `INSERT INTO shr_memberships (id, tenant_id, user_id, email, full_name, role, employee_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'owner', NULL, 'active', ?)`
      )
      .bind(randomId('mem'), tenantId, authUser.userId, authUser.email || '', fullName, now)
      .run();

    await logAudit(db, tenantId, authUser.userId, fullName, 'owner', 'org.create', 'organization', tenantId, { name });
    if (recalculateUserStorage) {
      recalculateUserStorage(authUser.userId).catch(() => {});
    }

    return jsonResponse({ id: tenantId, name }, 201, origin);
  }

  // Résoudre le tenantId pour toutes les autres routes
  const tenantId =
    url.searchParams.get('tenantId') ||
    request.headers.get('X-StudyHR-Tenant') ||
    '';

  let bodyCache: any = null;
  const getBody = async () => {
    if (bodyCache === null) bodyCache = await readBody();
    return bodyCache;
  };

  let effectiveTenantId = tenantId;
  if (!effectiveTenantId && method !== 'GET') {
    const b = await getBody();
    effectiveTenantId = cleanStr(b?.tenantId || '', 80);
  }

  // Modification d'organisation : PUT /api/studyhr/organizations/:id
  const orgUpdateMatch = path.match(/^\/api\/studyhr\/organizations\/([^/]+)$/);
  if (orgUpdateMatch && method === 'PUT') {
    const targetOrgId = orgUpdateMatch[1];
    const ctx = await resolveTenantContext(db, targetOrgId, authUser);
    if (!ctx) return errorResponse('Accès refusé à cette organisation.', 403, origin);
    if (!ctx.perms.canManageOrg) return errorResponse('Permission insuffisante pour modifier les paramètres.', 403, origin);

    const orgOwnerId = String(ctx.org?.owner_user_id || ctx.actorUserId);
    const ownerGuard = await evaluateUserBillingGuard(db, orgOwnerId).catch(() => null);
    if (
      ownerGuard &&
      (ownerGuard.fullAccountBlocked ||
        ownerGuard.readOnlyBlocked ||
        ownerGuard.blockedSubscriptions.some((s) => s.productType === 'storage'))
    ) {
      return jsonResponse(
        {
          success: false,
          billingBlocked: true,
          code: 'BILLING_STORAGE_READ_ONLY',
          error:
            'Modification impossible : le compte créateur est actuellement suspendu ou en lecture seule suite à la facturation.',
        },
        403,
        origin
      );
    }

    const b = await getBody();
    const prevLogoLen = String(ctx.org.logo_url || '').length;
    let nextLogoUrl: string | null = sanitizeSafeImageUrl(ctx.org.logo_url) || null;
    if (b.logoUrl !== undefined) {
      if (b.logoUrl === null || b.logoUrl === '') {
        nextLogoUrl = null;
      } else {
        const sanitizedLogo = sanitizeSafeImageUrl(b.logoUrl, 360000);
        if (!sanitizedLogo) {
          return errorResponse('Format de logo invalide. Utilisez une image PNG, JPG ou WebP compressée.', 400, origin);
        }
        nextLogoUrl = sanitizedLogo;
      }
    }
    const logoDeltaBytes = Math.max(0, String(nextLogoUrl || '').length - prevLogoLen);
    if (checkStorageQuota) {
      const q = await checkStorageQuota(orgOwnerId, Math.max(2048, logoDeltaBytes));
      if (!q.allowed) {
        return errorResponse(
          q.error || 'Espace de stockage du créateur de l’entreprise insuffisant pour enregistrer ces modifications.',
          413,
          origin
        );
      }
    }
    await db
      .prepare(
        `UPDATE shr_organizations
         SET name = ?, legal_name = ?, country = ?, currency = ?, timezone = ?, matricule_prefix = ?,
             require_primary_manager = ?, double_salary_approval = ?, cv_retention_months = ?, logo_url = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        cleanStr(b.name || ctx.org.name, 140),
        cleanStr(b.legalName ?? ctx.org.legal_name, 180),
        cleanStr(b.country ?? ctx.org.country, 80),
        cleanStr(b.currency ?? ctx.org.currency, 12).toUpperCase(),
        cleanStr(b.timezone ?? ctx.org.timezone, 64),
        cleanStr(b.matriculePrefix ?? ctx.org.matricule_prefix, 12).toUpperCase(),
        b.requirePrimaryManager ? 1 : 0,
        b.doubleSalaryApproval ? 1 : 0,
        Math.max(1, Math.min(120, safeNum(b.cvRetentionMonths, 24))),
        nextLogoUrl,
        Date.now(),
        targetOrgId
      )
      .run();

    await logAudit(db, targetOrgId, ctx.actorUserId, ctx.actorName, ctx.role, 'org.update', 'organization', targetOrgId, { name: b.name });
    if (recalculateUserStorage) {
      recalculateUserStorage(orgOwnerId).catch(() => {});
    }
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Vérification obligatoire du contexte tenant + RBAC
  const ctx = await resolveTenantContext(db, effectiveTenantId, authUser);
  if (!ctx) {
    return errorResponse('Organisation introuvable ou accès non autorisé.', 403, origin);
  }

  const ownerUserId = String(ctx.org?.owner_user_id || ctx.actorUserId);
  const isWriteMethod = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';

  // Routes Assistant IA Axio (/api/studyhr/ai/*) — gérées avant le reste avec contexte RBAC + stockage créateur + crédits
  if (path.startsWith('/api/studyhr/ai/')) {
    const aiResp = await handleStudyHrAiRoutes(request, url, path, method, {
      db,
      rawEnv,
      origin,
      tenantId: ctx.tenantId,
      org: ctx.org,
      role: ctx.role,
      perms: ctx.perms,
      myEmployeeId: ctx.myEmployeeId,
      actorUserId: ctx.actorUserId,
      actorName: ctx.actorName,
      filterEmployeesByScope: (rows) => filterEmployeesByScope(rows, ctx),
      getLocalDateAndMinutes,
      logAudit: (action, entityType, entityId, details) =>
        logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, action, entityType, entityId, details),
      jsonResponse: (data, status = 200) => jsonResponse(data, status, origin),
      errorResponse: (msg, status = 400) => errorResponse(msg, status, origin),
      checkStorageQuota,
      recalculateUserStorage,
    });
    if (aiResp) return aiResp;
  }

  // Garde-fou facturation & quota de stockage du créateur (owner_user_id) sur toutes les écritures StudyHR
  if (isWriteMethod) {
    const ownerGuard = await evaluateUserBillingGuard(db, ownerUserId).catch(() => null);
    if (ownerGuard?.fullAccountBlocked) {
      return jsonResponse(
        {
          success: false,
          billingBlocked: true,
          code: 'BILLING_OWNER_ACCOUNT_BLOCKED',
          error:
            'L’espace entreprise est temporairement suspendu suite à la facturation du compte créateur. Régularisez dans « Mes abonnements ».',
        },
        403,
        origin
      );
    }
    if (
      method !== 'DELETE' &&
      ownerGuard &&
      (ownerGuard.readOnlyBlocked || ownerGuard.blockedSubscriptions.some((s) => s.productType === 'storage'))
    ) {
      return jsonResponse(
        {
          success: false,
          billingBlocked: true,
          code: 'BILLING_STORAGE_READ_ONLY',
          error:
            'L’espace entreprise est actuellement en lecture seule suite à un abonnement de stockage expiré ou impayé sur le compte créateur.',
        },
        403,
        origin
      );
    }
    if (
      method !== 'DELETE' &&
      path !== '/api/studyhr/documents' &&
      path !== '/api/studyhr/ai-assistant' &&
      checkStorageQuota
    ) {
      const q = await checkStorageQuota(ownerUserId, 2048);
      if (!q.allowed) {
        return errorResponse(
          q.error || 'Espace de stockage du créateur de l’entreprise atteint. Augmentez votre espace dans « Mon Stockage ».',
          413,
          origin
        );
      }
    }
  }

  // Helper URL signée pour documents
  const buildSignedDocUrl = async (docRow: any): Promise<string | null> => {
    const isSelfDoc = Boolean(ctx.myEmployeeId && docRow.employee_id === ctx.myEmployeeId);
    if (!canAccessDocumentClassification(docRow.classification, ctx.perms, isSelfDoc)) return null;
    const exp = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SEC;
    const sig = await signMediaToken(jwtSecret, ctx.tenantId, docRow.id, docRow.r2_key, exp);
    if (!sig) return null;
    return `${url.origin}/api/studyhr/media?t=${encodeURIComponent(ctx.tenantId)}&id=${encodeURIComponent(docRow.id)}&exp=${exp}&sig=${sig}`;
  };

  const tenantResponse = await (async (): Promise<Response> => {

  // --------------------------------------------------------------------------
  // B. WORKSPACE COMPLET FILTRÉ PAR PERMISSIONS (GET /api/studyhr/workspace)
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/workspace' && method === 'GET') {
    const todayStr = new Date().toISOString().slice(0, 10);
    // Expiration automatique des délégations dépassées
    await db
      .prepare(`UPDATE shr_delegations SET status = 'expired' WHERE tenant_id = ? AND status = 'active' AND end_date < ?`)
      .bind(ctx.tenantId, todayStr)
      .run();

    const workspaceQueries = [
      db.prepare(`SELECT * FROM shr_companies WHERE tenant_id = ? ORDER BY created_at ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_sites WHERE tenant_id = ? ORDER BY created_at ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_departments WHERE tenant_id = ? ORDER BY name ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_teams WHERE tenant_id = ? ORDER BY name ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_positions WHERE tenant_id = ? ORDER BY title ASC`).bind(ctx.tenantId),
      ctx.perms.canManageOrg || ctx.perms.canManageEmployees
        ? db.prepare(`SELECT * FROM shr_delegations WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId)
        : db.prepare(`SELECT * FROM shr_delegations WHERE tenant_id = ? AND (delegator_user_id = ? OR delegate_user_id = ?) ORDER BY created_at DESC`).bind(ctx.tenantId, ctx.actorUserId, ctx.actorUserId),
      db.prepare(`SELECT * FROM shr_employees WHERE tenant_id = ? ORDER BY last_name ASC, first_name ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_contracts WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_documents WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_schedules WHERE tenant_id = ? ORDER BY name ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_attendance_events WHERE tenant_id = ? ORDER BY recorded_at DESC LIMIT 400`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_attendance_corrections WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_leave_types WHERE tenant_id = ? ORDER BY name ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_leave_balances WHERE tenant_id = ? ORDER BY year DESC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_leave_requests WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 300`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_holidays WHERE tenant_id = ? ORDER BY holiday_date ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_job_postings WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId),
      ctx.perms.canManageRecruitment
        ? db.prepare(`SELECT * FROM shr_candidates WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId)
        : db.prepare(`SELECT 1 WHERE 0`),
      db.prepare(`SELECT * FROM shr_lifecycle_tasks WHERE tenant_id = ? ORDER BY due_date ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_goals WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_evaluations WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_skills_trainings WHERE tenant_id = ? ORDER BY created_at DESC`).bind(ctx.tenantId),
      ctx.perms.canViewPayroll
        ? db.prepare(`SELECT * FROM shr_payroll_variables WHERE tenant_id = ? ORDER BY period_month DESC, created_at DESC`).bind(ctx.tenantId)
        : ctx.myEmployeeId
          ? db.prepare(`SELECT * FROM shr_payroll_variables WHERE tenant_id = ? AND employee_id = ? ORDER BY period_month DESC, created_at DESC`).bind(ctx.tenantId, ctx.myEmployeeId)
          : db.prepare(`SELECT 1 WHERE 0`),
      db.prepare(`SELECT * FROM shr_calendar_events WHERE tenant_id = ? ORDER BY event_date ASC, start_time ASC`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_workflows WHERE tenant_id = ? ORDER BY domain ASC`).bind(ctx.tenantId),
      ctx.perms.canManageRoles || ctx.perms.canManageOrg
        ? db.prepare(`SELECT * FROM shr_memberships WHERE tenant_id = ? ORDER BY created_at ASC`).bind(ctx.tenantId)
        : db.prepare(`SELECT * FROM shr_memberships WHERE tenant_id = ? AND user_id = ?`).bind(ctx.tenantId, ctx.actorUserId),
      db.prepare(`SELECT * FROM shr_notifications WHERE tenant_id = ? AND recipient_user_id = ? ORDER BY created_at DESC LIMIT 50`).bind(ctx.tenantId, ctx.actorUserId),
      ctx.perms.canViewAudit
        ? db.prepare(`SELECT * FROM shr_audit_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200`).bind(ctx.tenantId)
        : db.prepare(`SELECT 1 WHERE 0`),
      db.prepare(`SELECT * FROM shr_attendance_policies WHERE tenant_id = ? LIMIT 1`).bind(ctx.tenantId),
      ctx.perms.canManageEmployees
        ? db.prepare(`SELECT employee_id, code_hint, status, expires_at, created_at FROM shr_employee_access_codes WHERE tenant_id = ? AND status = 'active' ORDER BY created_at DESC`).bind(ctx.tenantId)
        : db.prepare(`SELECT 1 WHERE 0`),
      db.prepare(`SELECT * FROM shr_announcements WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 120`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_finance_entries WHERE tenant_id = ? ORDER BY entry_date DESC, created_at DESC LIMIT 500`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_business_contacts WHERE tenant_id = ? ORDER BY name ASC LIMIT 400`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_commercial_deals WHERE tenant_id = ? ORDER BY issue_date DESC, created_at DESC LIMIT 400`).bind(ctx.tenantId),
      db.prepare(`SELECT * FROM shr_reminders_checklists WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 300`).bind(ctx.tenantId),
    ];

    const batchResults = typeof db.batch === 'function'
      ? await db.batch(workspaceQueries)
      : await Promise.all(workspaceQueries.map((q: any) => q.all()));

    const [
      companiesRes,
      sitesRes,
      deptsRes,
      teamsRes,
      positionsRes,
      delegationsRes,
      employeesRes,
      contractsRes,
      documentsRes,
      schedulesRes,
      attendanceRes,
      correctionsRes,
      leaveTypesRes,
      leaveBalancesRes,
      leaveRequestsRes,
      holidaysRes,
      jobsRes,
      candidatesRes,
      lifecycleRes,
      goalsRes,
      evalsRes,
      skillsRes,
      payrollRes,
      calRes,
      wfRes,
      membersRes,
      notifsRes,
      auditRes,
      policyRes,
      accessCodesRes,
      announcementsRes,
      financeRes,
      contactsRes,
      dealsRes,
      remindersRes,
    ] = batchResults;

    const scopedEmpRows = filterEmployeesByScope(employeesRes?.results || [], ctx);
    const visibleEmpIds = new Set(scopedEmpRows.map((e: any) => e.id));
    const employees = scopedEmpRows.map((e: any) => redactEmployeeRow(e, ctx.perms, ctx.actorUserId));

    const attendancePolicy = mapAttendancePolicyRow((policyRes?.results || [])[0] || null);
    const serverNow = Date.now();
    const serverLocal = getLocalDateAndMinutes(serverNow, ctx.org.timezone || 'Africa/Abidjan');

    const employeeAccessStatus: Record<string, { linked: boolean; hasPendingCode: boolean; codeHint: string | null; codeExpiresAt: number | null }> = {};
    if (ctx.perms.canManageEmployees) {
      const activeCodesByEmp = new Map<string, any>();
      for (const c of accessCodesRes?.results || []) {
        if (!activeCodesByEmp.has(c.employee_id) && Number(c.expires_at || 0) > serverNow) {
          activeCodesByEmp.set(c.employee_id, c);
        }
      }
      for (const e of scopedEmpRows) {
        const pending = activeCodesByEmp.get(e.id);
        employeeAccessStatus[e.id] = {
          linked: Boolean(e.user_id),
          hasPendingCode: Boolean(pending),
          codeHint: pending ? pending.code_hint : null,
          codeExpiresAt: pending ? Number(pending.expires_at) : null,
        };
      }
    }

    // Contrats filtrés : salarié ne voit que son contrat ; salaires masqués si !canViewPayroll && !self
    const contracts = (contractsRes?.results || [])
      .filter((c: any) => {
        if (ctx.perms.canManageEmployees || ctx.perms.canViewPayroll || ctx.role === 'auditor') return visibleEmpIds.has(c.employee_id);
        return c.employee_id === ctx.myEmployeeId;
      })
      .map((c: any) => {
        const isSelf = c.employee_id === ctx.myEmployeeId;
        return {
          id: c.id,
          tenantId: c.tenant_id,
          employeeId: c.employee_id,
          parentContractId: c.parent_contract_id || null,
          version: Number(c.version || 1),
          contractType: c.contract_type,
          title: c.title,
          startDate: c.start_date,
          endDate: c.end_date || '',
          probationEndDate: c.probation_end_date || '',
          workHoursPerWeek: Number(c.work_hours_per_week || 40),
          workLocation: c.work_location || '',
          salaryGross: ctx.perms.canViewPayroll || isSelf ? (c.salary_gross != null ? Number(c.salary_gross) : null) : null,
          currency: c.currency || ctx.org.currency || 'XOF',
          benefits: c.benefits || '',
          status: c.status,
          signatories: c.signatories || '',
          notes: c.notes || '',
          createdAt: Number(c.created_at || 0),
        };
      });

    // Documents filtrés selon classification + URL signée courte
    const docsFiltered = (documentsRes?.results || []).filter((d: any) => {
      const isSelfDoc = Boolean(ctx.myEmployeeId && d.employee_id === ctx.myEmployeeId);
      if (d.employee_id && !ctx.perms.canManageEmployees && !ctx.perms.canViewPayroll && !isSelfDoc) {
        return false;
      }
      return canAccessDocumentClassification(d.classification, ctx.perms, isSelfDoc);
    });
    const documents = await Promise.all(
      docsFiltered.map(async (d: any) => ({
        id: d.id,
        tenantId: d.tenant_id,
        employeeId: d.employee_id || null,
        title: d.title,
        category: d.category || 'general',
        classification: d.classification || 'standard',
        fileName: d.file_name,
        mimeType: d.mime_type,
        sizeBytes: Number(d.size_bytes || 0),
        version: Number(d.version || 1),
        expiresAt: d.expires_at || '',
        uploadedByName: d.uploaded_by_name || '',
        downloadUrl: await buildSignedDocUrl(d),
        createdAt: Number(d.created_at || 0),
      }))
    );

    // Demandes de congés : filtrage strict des motifs médicaux
    const leaveRequests = (leaveRequestsRes?.results || [])
      .filter((lr: any) => {
        if (ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves || ctx.role === 'auditor') {
          return visibleEmpIds.has(lr.employee_id);
        }
        return lr.employee_id === ctx.myEmployeeId || lr.requester_user_id === ctx.actorUserId;
      })
      .map((lr: any) => {
        const isSelf = lr.employee_id === ctx.myEmployeeId || lr.requester_user_id === ctx.actorUserId;
        const hideMedical = Boolean(lr.is_medical) && !ctx.perms.canViewMedical && !isSelf;
        return {
          id: lr.id,
          tenantId: lr.tenant_id,
          employeeId: lr.employee_id,
          requesterUserId: lr.requester_user_id,
          leaveTypeId: lr.leave_type_id,
          leaveTypeName: hideMedical ? 'Absence justifiée (confidentiel)' : lr.leave_type_name,
          isMedical: Boolean(lr.is_medical),
          startDate: lr.start_date,
          endDate: lr.end_date,
          daysCount: Number(lr.days_count || 1),
          isHourlyPermission: Boolean(lr.is_hourly_permission),
          hoursCount: Number(lr.hours_count || 0),
          reason: hideMedical ? 'Détail médical masqué (accès restreint RH autorisé)' : lr.reason || '',
          status: lr.status,
          approverUserId: lr.approver_user_id || null,
          approverName: lr.approver_name || '',
          approverComment: lr.approver_comment || '',
          attachmentUrl: null,
          createdAt: Number(lr.created_at || 0),
        };
      });

    // Évaluations : séparation stricte notes privées vs avis publié
    const evaluations = (evalsRes?.results || [])
      .filter((ev: any) => {
        if (ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves || ctx.role === 'auditor') return visibleEmpIds.has(ev.employee_id);
        return ev.employee_id === ctx.myEmployeeId && (ev.status === 'self_review' || ev.status === 'published');
      })
      .map((ev: any) => {
        const canSeePrivate = ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves;
        return {
          id: ev.id,
          tenantId: ev.tenant_id,
          employeeId: ev.employee_id,
          cycleName: ev.cycle_name,
          reviewerName: ev.reviewer_name || '',
          selfSummary: ev.self_summary || '',
          managerSummary: ev.status === 'published' || canSeePrivate ? ev.manager_summary || '' : '',
          privateNotes: canSeePrivate ? ev.private_notes || '' : null,
          rating: ev.status === 'published' || canSeePrivate ? (ev.rating != null ? Number(ev.rating) : null) : null,
          progressPlan: ev.status === 'published' || canSeePrivate ? ev.progress_plan || '' : '',
          status: ev.status,
          publishedAt: ev.published_at ? Number(ev.published_at) : null,
          createdAt: Number(ev.created_at || 0),
        };
      });

    return jsonResponse(
      {
        organization: {
          id: ctx.org.id,
          ownerUserId: ctx.org.owner_user_id,
          name: ctx.org.name,
          legalName: ctx.org.legal_name || '',
          country: ctx.org.country || '',
          currency: ctx.org.currency || 'XOF',
          timezone: ctx.org.timezone || 'Africa/Abidjan',
          matriculePrefix: ctx.org.matricule_prefix || 'EMP',
          requirePrimaryManager: Boolean(ctx.org.require_primary_manager),
          doubleSalaryApproval: Boolean(ctx.org.double_salary_approval),
          cvRetentionMonths: Number(ctx.org.cv_retention_months || 24),
          logoUrl: sanitizeSafeImageUrl(ctx.org.logo_url) || null,
          myRole: ctx.role,
          createdAt: Number(ctx.org.created_at || 0),
          updatedAt: Number(ctx.org.updated_at || 0),
        },
        myRole: ctx.role,
        myEmployeeId: ctx.myEmployeeId,
        permissions: ctx.perms,
        attendancePolicy,
        serverNow,
        serverLocalDate: serverLocal.workDate,
        serverLocalMinutes: serverLocal.minutesOfDay,
        serverLocalTime: serverLocal.localTimeLabel,
        serverWeekday: serverLocal.weekdayShort,
        employeeAccessStatus,
        companies: (companiesRes?.results || []).map((c: any) => ({
          id: c.id, tenantId: c.tenant_id, name: c.name, code: c.code || '', registrationNumber: c.registration_number || '',
          country: c.country || '', currency: c.currency || 'XOF', address: c.address || '', status: c.status, createdAt: Number(c.created_at || 0),
        })),
        sites: (sitesRes?.results || []).map((s: any) => ({
          id: s.id, tenantId: s.tenant_id, companyId: s.company_id || null, name: s.name, code: s.code || '',
          city: s.city || '', country: s.country || '', address: s.address || '', timezone: s.timezone || 'Africa/Abidjan',
          status: s.status, createdAt: Number(s.created_at || 0),
        })),
        departments: (deptsRes?.results || []).map((d: any) => ({
          id: d.id, tenantId: d.tenant_id, companyId: d.company_id || null, siteId: d.site_id || null,
          parentDepartmentId: d.parent_department_id || null, name: d.name, code: d.code || '',
          headEmployeeId: d.head_employee_id || null, color: d.color || '#435BFF', status: d.status, createdAt: Number(d.created_at || 0),
        })),
        teams: (teamsRes?.results || []).map((t: any) => ({
          id: t.id, tenantId: t.tenant_id, departmentId: t.department_id || null, name: t.name, code: t.code || '',
          leadEmployeeId: t.lead_employee_id || null, createdAt: Number(t.created_at || 0),
        })),
        positions: (positionsRes?.results || []).map((p: any) => ({
          id: p.id, tenantId: p.tenant_id, departmentId: p.department_id || null, title: p.title, code: p.code || '',
          level: p.level || '', skills: p.skills || '', responsibilities: p.responsibilities || '',
          managerPositionId: p.manager_position_id || null, budgetedCount: Number(p.budgeted_count || 1),
          status: p.status, createdAt: Number(p.created_at || 0),
        })),
        delegations: (delegationsRes?.results || []).map((dl: any) => ({
          id: dl.id, tenantId: dl.tenant_id, delegatorUserId: dl.delegator_user_id, delegatorName: dl.delegator_name || '',
          delegateUserId: dl.delegate_user_id, delegateName: dl.delegate_name || '', scope: dl.scope || 'approvals',
          startDate: dl.start_date, endDate: dl.end_date, status: dl.status, createdAt: Number(dl.created_at || 0),
        })),
        employees,
        contracts,
        documents,
        schedules: (schedulesRes?.results || []).map((sc: any) => ({
          id: sc.id, tenantId: sc.tenant_id, name: sc.name, scheduleType: sc.schedule_type,
          startTime: sc.start_time, endTime: sc.end_time, breakMinutes: Number(sc.break_minutes || 60),
          workDays: sc.work_days || 'Mon,Tue,Wed,Thu,Fri', toleranceLateMinutes: Number(sc.tolerance_late_minutes || 10),
          departmentId: sc.department_id || null, createdAt: Number(sc.created_at || 0),
        })),
        attendanceEvents: (attendanceRes?.results || [])
          .filter((a: any) => ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves ? visibleEmpIds.has(a.employee_id) : a.employee_id === ctx.myEmployeeId)
          .map((a: any) => ({
            id: a.id, tenantId: a.tenant_id, employeeId: a.employee_id, workDate: a.work_date, eventType: a.event_type,
            recordedAt: Number(a.recorded_at || 0), timezone: a.timezone || 'Africa/Abidjan', source: a.source || 'web',
            plannedMinutes: Number(a.planned_minutes || 480), workedMinutes: Number(a.worked_minutes || 0),
            lateMinutes: Number(a.late_minutes || 0), overtimeMinutes: Number(a.overtime_minutes || 0),
            anomalyType: a.anomaly_type || '', note: a.note || '', actorName: a.actor_name || '',
          })),
        attendanceCorrections: (correctionsRes?.results || [])
          .filter((c: any) => ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves ? visibleEmpIds.has(c.employee_id) : c.employee_id === ctx.myEmployeeId)
          .map((c: any) => ({
            id: c.id, tenantId: c.tenant_id, employeeId: c.employee_id, requesterUserId: c.requester_user_id,
            workDate: c.work_date, requestedIn: c.requested_in || '', requestedOut: c.requested_out || '',
            previousSummary: c.previous_summary || '', reason: c.reason, status: c.status,
            approverName: c.approver_name || '', approverComment: c.approver_comment || '', createdAt: Number(c.created_at || 0),
          })),
        leaveTypes: (leaveTypesRes?.results || []).map((lt: any) => ({
          id: lt.id, tenantId: lt.tenant_id, name: lt.name, code: lt.code,
          annualAllowanceDays: Number(lt.annual_allowance_days || 0), requiresAttachment: Boolean(lt.requires_attachment),
          isMedical: Boolean(lt.is_medical), paid: Boolean(lt.paid), carryOverMaxDays: Number(lt.carry_over_max_days || 0),
          color: lt.color || '#435BFF',
        })),
        leaveBalances: (leaveBalancesRes?.results || [])
          .filter((lb: any) => ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves ? visibleEmpIds.has(lb.employee_id) : lb.employee_id === ctx.myEmployeeId)
          .map((lb: any) => ({
            id: lb.id, tenantId: lb.tenant_id, employeeId: lb.employee_id, leaveTypeId: lb.leave_type_id,
            year: Number(lb.year), allocatedDays: Number(lb.allocated_days || 0), usedDays: Number(lb.used_days || 0),
            pendingDays: Number(lb.pending_days || 0), carriedOverDays: Number(lb.carried_over_days || 0),
          })),
        leaveRequests,
        holidays: (holidaysRes?.results || []).map((h: any) => ({
          id: h.id, tenantId: h.tenant_id, holidayDate: h.holiday_date, name: h.name,
          country: h.country || '', recurring: Boolean(h.recurring),
        })),
        jobPostings: (jobsRes?.results || []).map((j: any) => ({
          id: j.id, tenantId: j.tenant_id, title: j.title, departmentId: j.department_id || null, siteId: j.site_id || null,
          contractType: j.contract_type, headcount: Number(j.headcount || 1),
          budgetMin: ctx.perms.canManageRecruitment || ctx.perms.canViewPayroll ? (j.budget_min != null ? Number(j.budget_min) : null) : null,
          budgetMax: ctx.perms.canManageRecruitment || ctx.perms.canViewPayroll ? (j.budget_max != null ? Number(j.budget_max) : null) : null,
          currency: j.currency || ctx.org.currency || 'XOF', skills: j.skills || '', description: j.description || '',
          status: j.status, requestedByName: j.requested_by_name || '', approvedByName: j.approved_by_name || '',
          createdAt: Number(j.created_at || 0),
        })),
        candidates: (candidatesRes?.results || []).map((cd: any) => ({
          id: cd.id, tenantId: cd.tenant_id, jobPostingId: cd.job_posting_id, fullName: cd.full_name,
          email: cd.email || '', phone: cd.phone || '', source: cd.source || '', stage: cd.stage,
          score: cd.score != null ? Number(cd.score) : null, interviewDate: cd.interview_date || '',
          interviewerName: cd.interviewer_name || '', notes: cd.notes || '', consentGiven: Boolean(cd.consent_given),
          convertedEmployeeId: cd.converted_employee_id || null, createdAt: Number(cd.created_at || 0),
        })),
        lifecycleTasks: (lifecycleRes?.results || [])
          .filter((lt: any) => ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves ? visibleEmpIds.has(lt.employee_id) : lt.employee_id === ctx.myEmployeeId)
          .map((lt: any) => ({
            id: lt.id, tenantId: lt.tenant_id, employeeId: lt.employee_id, kind: lt.kind, title: lt.title,
            assigneeRole: lt.assignee_role || 'RH', dueDate: lt.due_date || '', status: lt.status,
            proofNote: lt.proof_note || '', createdAt: Number(lt.created_at || 0),
          })),
        goals: (goalsRes?.results || [])
          .filter((g: any) => ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves ? visibleEmpIds.has(g.employee_id) : g.employee_id === ctx.myEmployeeId)
          .map((g: any) => ({
            id: g.id, tenantId: g.tenant_id, employeeId: g.employee_id, cycleName: g.cycle_name, title: g.title,
            indicator: g.indicator || '', targetValue: g.target_value || '', weightPercent: Number(g.weight_percent || 0),
            progressPercent: Number(g.progress_percent || 0), dueDate: g.due_date || '', status: g.status,
            createdAt: Number(g.created_at || 0),
          })),
        evaluations,
        skillsTrainings: (skillsRes?.results || []).map((st: any) => ({
          id: st.id, tenantId: st.tenant_id, kind: st.kind, employeeId: st.employee_id || null, title: st.title,
          category: st.category || '', provider: st.provider || '', levelOrStatus: st.level_or_status || '',
          durationHours: Number(st.duration_hours || 0),
          cost: ctx.perms.canManageTraining || ctx.perms.canViewPayroll ? (st.cost != null ? Number(st.cost) : null) : null,
          currency: st.currency || ctx.org.currency || 'XOF', obtainedDate: st.obtained_date || '',
          expiresDate: st.expires_date || '', mandatory: Boolean(st.mandatory), createdAt: Number(st.created_at || 0),
        })),
        payrollVariables: (payrollRes?.results || []).map((pv: any) => ({
          id: pv.id, tenantId: pv.tenant_id, employeeId: pv.employee_id, periodMonth: pv.period_month,
          baseSalary: Number(pv.base_salary || 0), bonusAmount: Number(pv.bonus_amount || 0),
          allowanceAmount: Number(pv.allowance_amount || 0), overtimeAmount: Number(pv.overtime_amount || 0),
          deductionAmount: Number(pv.deduction_amount || 0), netEstimate: Number(pv.net_estimate || 0),
          currency: pv.currency || ctx.org.currency || 'XOF', notes: pv.notes || '', status: pv.status,
          validatedByName: pv.validated_by_name || '', createdAt: Number(pv.created_at || 0),
        })),
        calendarEvents: (calRes?.results || []).map((ce: any) => ({
          id: ce.id, tenantId: ce.tenant_id, title: ce.title, category: ce.category, eventDate: ce.event_date,
          startTime: ce.start_time || '', endTime: ce.end_time || '', participants: ce.participants || '',
          location: ce.location || '', notes: ce.notes || '', status: ce.status || 'todo', createdAt: Number(ce.created_at || 0),
        })),
        workflows: (wfRes?.results || []).map((w: any) => ({
          id: w.id, tenantId: w.tenant_id, domain: w.domain, name: w.name, stepsJson: w.steps_json,
          slaHours: Number(w.sla_hours || 48), requireDoubleApproval: Boolean(w.require_double_approval),
          active: Boolean(w.active), version: Number(w.version || 1), updatedAt: Number(w.updated_at || 0),
        })),
        memberships: (membersRes?.results || []).map((m: any) => ({
          id: m.id, tenantId: m.tenant_id, userId: m.user_id, email: m.email || '', fullName: m.full_name || '',
          role: m.role, companyId: m.company_id || null, siteId: m.site_id || null, departmentId: m.department_id || null,
          employeeId: m.employee_id || null, status: m.status, createdAt: Number(m.created_at || 0),
        })),
        notifications: (notifsRes?.results || []).map((n: any) => ({
          id: n.id, tenantId: n.tenant_id, recipientUserId: n.recipient_user_id, title: n.title, body: n.body || '',
          severity: n.severity || 'info', linkSection: n.link_section || 'dashboard', isRead: Boolean(n.is_read),
          createdAt: Number(n.created_at || 0),
        })),
        announcements: (() => {
          const allDepts = (deptsRes?.results || []) as any[];
          const deptParentMap = new Map<string, string | null>(allDepts.map((d) => [d.id, d.parent_department_id || null]));
          const myEmpRow = (employeesRes?.results || []).find((e: any) => e.id === ctx.myEmployeeId);
          const mySectionChain = new Set<string>();
          let curDept: string | null = myEmpRow?.department_id || null;
          let guard = 0;
          while (curDept && guard < 8) {
            mySectionChain.add(curDept);
            curDept = deptParentMap.get(curDept) || null;
            guard++;
          }
          return (announcementsRes?.results || [])
            .filter((an: any) => {
              if (ctx.perms.canManageEmployees || ctx.perms.canManageOrg) return true;
              if (an.target_scope === 'all') return true;
              if (an.target_scope === 'section' && an.target_department_id && mySectionChain.has(an.target_department_id)) return true;
              if (an.target_scope === 'employee' && an.target_employee_id && an.target_employee_id === ctx.myEmployeeId) return true;
              return false;
            })
            .map((an: any) => ({
              id: an.id,
              tenantId: an.tenant_id,
              title: an.title,
              message: an.message,
              kind: an.kind || 'info',
              targetScope: an.target_scope || 'all',
              targetDepartmentId: an.target_department_id || null,
              targetEmployeeId: an.target_employee_id || null,
              eventDate: an.event_date || '',
              eventTime: an.event_time || '',
              location: an.location || '',
              createdByName: an.created_by_name || 'Direction',
              createdAt: Number(an.created_at || 0),
            }));
        })(),
        auditEvents: (auditRes?.results || []).map((a: any) => {
          let details = {};
          try { details = JSON.parse(a.details_json || '{}'); } catch {}
          return {
            id: a.id, tenantId: a.tenant_id, actorUserId: a.actor_user_id, actorName: a.actor_name || '',
            actorRole: a.actor_role || '', action: a.action, entityType: a.entity_type, entityId: a.entity_id || '',
            details, createdAt: Number(a.created_at || 0),
          };
        }),
        financeEntries: (financeRes?.results || []).map((f: any) => ({
          id: f.id, tenantId: f.tenant_id, kind: f.kind === 'income' ? 'income' : 'expense',
          category: f.category || 'Autre', title: f.title, amount: Number(f.amount || 0),
          currency: f.currency || ctx.org.currency || 'XOF', entryDate: f.entry_date,
          paymentMethod: f.payment_method || 'Espèces', contactId: f.contact_id || null,
          employeeId: f.employee_id || null, documentId: f.document_id || null,
          notes: f.notes || '', createdAt: Number(f.created_at || 0),
        })),
        businessContacts: (contactsRes?.results || []).map((c: any) => ({
          id: c.id, tenantId: c.tenant_id, kind: c.kind === 'supplier' ? 'supplier' : 'client',
          name: c.name, companyName: c.company_name || '', phone: c.phone || '',
          email: c.email || '', address: c.address || '', category: c.category || '',
          notes: c.notes || '', createdAt: Number(c.created_at || 0),
        })),
        commercialDeals: (dealsRes?.results || []).map((d: any) => ({
          id: d.id, tenantId: d.tenant_id, contactId: d.contact_id,
          kind: d.kind || 'invoice', reference: d.reference || '', title: d.title,
          totalAmount: Number(d.total_amount || 0), paidAmount: Number(d.paid_amount || 0),
          currency: d.currency || ctx.org.currency || 'XOF', issueDate: d.issue_date,
          dueDate: d.due_date || '', status: d.status || 'pending',
          notes: d.notes || '', createdAt: Number(d.created_at || 0),
        })),
        remindersChecklists: (remindersRes?.results || []).map((r: any) => {
          let items: Array<{ id: string; text: string; done: boolean }> = [];
          try {
            const parsed = JSON.parse(r.items_json || '[]');
            if (Array.isArray(parsed)) items = parsed;
          } catch {}
          return {
            id: r.id, tenantId: r.tenant_id, kind: r.kind === 'checklist' ? 'checklist' : 'reminder',
            title: r.title, category: r.category || 'Général', dueDate: r.due_date || '',
            priority: r.priority || 'medium', status: r.status === 'done' ? 'done' : 'todo',
            items, notes: r.notes || '', createdAt: Number(r.created_at || 0),
          };
        }),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // C. RECHERCHE GLOBALE FILTRÉE PAR PERMISSIONS (GET /api/studyhr/search)
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/search' && method === 'GET') {
    const q = cleanStr(url.searchParams.get('q') || '', 100).toLowerCase();
    if (q.length < 2) return jsonResponse({ results: [] }, 200, origin);

    const results: Array<{ type: string; id: string; title: string; subtitle: string; section: string }> = [];
    const empRows = await db.prepare(`SELECT * FROM shr_employees WHERE tenant_id = ?`).bind(ctx.tenantId).all();
    const scopedEmps = filterEmployeesByScope(empRows?.results || [], ctx);
    for (const e of scopedEmps) {
      const hay = `${e.first_name} ${e.last_name} ${e.matricule} ${e.job_title} ${e.email}`.toLowerCase();
      if (hay.includes(q)) {
        results.push({
          type: 'employee',
          id: e.id,
          title: `${e.first_name} ${e.last_name}`,
          subtitle: `${e.matricule} · ${e.job_title || 'Salarié'}`,
          section: 'employees',
        });
      }
      if (results.length >= 12) break;
    }

    const deptRows = await db.prepare(`SELECT * FROM shr_departments WHERE tenant_id = ?`).bind(ctx.tenantId).all();
    for (const d of deptRows?.results || []) {
      if (`${d.name} ${d.code}`.toLowerCase().includes(q)) {
        results.push({ type: 'department', id: d.id, title: d.name, subtitle: `Département ${d.code || ''}`, section: 'departments' });
      }
    }

    if (ctx.perms.canManageRecruitment) {
      const jobs = await db.prepare(`SELECT * FROM shr_job_postings WHERE tenant_id = ?`).bind(ctx.tenantId).all();
      for (const j of jobs?.results || []) {
        if (`${j.title} ${j.skills}`.toLowerCase().includes(q)) {
          results.push({ type: 'job', id: j.id, title: j.title, subtitle: `Recrutement · ${j.contract_type}`, section: 'recruitment' });
        }
      }
    }

    return jsonResponse({ results: results.slice(0, 20) }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // D. ORGANISATION : SOCIÉTÉS, SITES, DÉPARTEMENTS, ÉQUIPES, POSTES, DÉLÉGATIONS
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/companies' && method === 'POST') {
    if (!ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 140);
    if (!name) return errorResponse('Nom de société requis.', 400, origin);
    const id = randomId('cmp');
    await db
      .prepare(`INSERT INTO shr_companies (id, tenant_id, name, code, registration_number, country, currency, address, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .bind(id, ctx.tenantId, name, cleanStr(b.code, 24), cleanStr(b.registrationNumber, 64), cleanStr(b.country || ctx.org.country, 80), cleanStr(b.currency || ctx.org.currency, 12), cleanStr(b.address, 250), Date.now())
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'company.create', 'company', id, { name });
    return jsonResponse({ id }, 201, origin);
  }

  const companyDel = path.match(/^\/api\/studyhr\/companies\/([^/]+)$/);
  if (companyDel && method === 'DELETE') {
    if (!ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_companies WHERE id = ? AND tenant_id = ?`).bind(companyDel[1], ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'company.delete', 'company', companyDel[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/sites' && method === 'POST') {
    if (!ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 140);
    if (!name) return errorResponse('Nom de site requis.', 400, origin);
    if (b.companyId && !(await entityExistsInTenant(db, 'shr_companies', b.companyId, ctx.tenantId))) {
      return errorResponse('Société rattachée introuvable dans cette entreprise.', 400, origin);
    }
    const id = randomId('sit');
    await db
      .prepare(`INSERT INTO shr_sites (id, tenant_id, company_id, name, code, city, country, address, timezone, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .bind(id, ctx.tenantId, b.companyId || null, name, cleanStr(b.code, 24), cleanStr(b.city, 80), cleanStr(b.country || ctx.org.country, 80), cleanStr(b.address, 250), cleanStr(b.timezone || ctx.org.timezone, 64), Date.now())
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'site.create', 'site', id, { name });
    return jsonResponse({ id }, 201, origin);
  }

  const siteDel = path.match(/^\/api\/studyhr\/sites\/([^/]+)$/);
  if (siteDel && method === 'DELETE') {
    if (!ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_sites WHERE id = ? AND tenant_id = ?`).bind(siteDel[1], ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/departments' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 120);
    if (!name) return errorResponse('Nom de la section requis.', 400, origin);
    const parentId = b.parentDepartmentId ? cleanStr(b.parentDepartmentId, 80) : null;
    const [okParent, okCmpD, okSiteD, okHeadD] = await Promise.all([
      entityExistsInTenant(db, 'shr_departments', parentId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_companies', b.companyId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_sites', b.siteId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_employees', b.headEmployeeId, ctx.tenantId),
    ]);
    if (!okParent || !okCmpD || !okSiteD || !okHeadD) {
      return errorResponse('Référence rattachée introuvable dans cette entreprise.', 400, origin);
    }
    const id = randomId('dep');
    await db
      .prepare(`INSERT INTO shr_departments (id, tenant_id, company_id, site_id, parent_department_id, name, code, head_employee_id, color, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .bind(id, ctx.tenantId, b.companyId || null, b.siteId || null, parentId, name, cleanStr(b.code, 20), b.headEmployeeId || null, cleanStr(b.color || '#435BFF', 16), Date.now())
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'section.create', 'section', id, { name, parentId });
    return jsonResponse({ id }, 201, origin);
  }

  const deptRoute = path.match(/^\/api\/studyhr\/departments\/([^/]+)$/);
  if (deptRoute && method === 'PUT') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const secId = deptRoute[1];
    const existing = await db.prepare(`SELECT * FROM shr_departments WHERE id = ? AND tenant_id = ?`).bind(secId, ctx.tenantId).first();
    if (!existing) return errorResponse('Section introuvable.', 404, origin);
    const b = await getBody();
    const name = cleanStr(b.name ?? existing.name, 120);
    if (!name) return errorResponse('Nom de la section requis.', 400, origin);
    const parentId = b.parentDepartmentId !== undefined ? (b.parentDepartmentId ? cleanStr(b.parentDepartmentId, 80) : null) : existing.parent_department_id;
    if (parentId === secId) return errorResponse('Une section ne peut pas être sa propre sous-section.', 400, origin);
    if (parentId) {
      const okParent = await entityExistsInTenant(db, 'shr_departments', parentId, ctx.tenantId);
      if (!okParent) return errorResponse('Section parente introuvable.', 400, origin);
      // Prévenir les cycles hiérarchiques (A -> B -> A)
      const allSecs = await db.prepare(`SELECT id, parent_department_id FROM shr_departments WHERE tenant_id = ?`).bind(ctx.tenantId).all();
      const parentById = new Map<string, string | null>((allSecs?.results || []).map((r: any) => [r.id, r.parent_department_id || null]));
      let cur: string | null = parentId;
      for (let depth = 0; depth < 16 && cur; depth++) {
        if (cur === secId) return errorResponse('Hiérarchie circulaire détectée entre ces sections.', 400, origin);
        cur = parentById.get(cur) || null;
      }
    }
    const nextHeadId = b.headEmployeeId !== undefined ? (b.headEmployeeId || null) : existing.head_employee_id;
    if (nextHeadId && !(await entityExistsInTenant(db, 'shr_employees', nextHeadId, ctx.tenantId))) {
      return errorResponse('Responsable de section introuvable dans cette entreprise.', 400, origin);
    }
    await db
      .prepare(`UPDATE shr_departments SET name = ?, code = ?, color = ?, parent_department_id = ?, head_employee_id = ? WHERE id = ? AND tenant_id = ?`)
      .bind(
        name,
        cleanStr(b.code ?? existing.code, 20),
        cleanStr(b.color ?? existing.color ?? '#435BFF', 16),
        parentId,
        nextHeadId,
        secId,
        ctx.tenantId
      )
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'section.update', 'section', secId, { name });
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (deptRoute && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const secId = deptRoute[1];
    await db.prepare(`UPDATE shr_employees SET department_id = NULL WHERE tenant_id = ? AND department_id = ?`).bind(ctx.tenantId, secId).run();
    await db.prepare(`UPDATE shr_departments SET parent_department_id = NULL WHERE tenant_id = ? AND parent_department_id = ?`).bind(ctx.tenantId, secId).run();
    await db.prepare(`DELETE FROM shr_departments WHERE id = ? AND tenant_id = ?`).bind(secId, ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'section.delete', 'section', secId);
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/teams' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 120);
    if (!name) return errorResponse('Nom de l\'équipe requis.', 400, origin);
    const id = randomId('tm');
    await db
      .prepare(`INSERT INTO shr_teams (id, tenant_id, department_id, name, code, lead_employee_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, ctx.tenantId, b.departmentId || null, name, cleanStr(b.code, 20), b.leadEmployeeId || null, Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const teamDel = path.match(/^\/api\/studyhr\/teams\/([^/]+)$/);
  if (teamDel && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_teams WHERE id = ? AND tenant_id = ?`).bind(teamDel[1], ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/positions' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const title = cleanStr(b.title, 140);
    if (!title) return errorResponse('Intitulé de poste requis.', 400, origin);
    const id = randomId('pos');
    await db
      .prepare(`INSERT INTO shr_positions (id, tenant_id, department_id, title, code, level, skills, responsibilities, manager_position_id, budgeted_count, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .bind(id, ctx.tenantId, b.departmentId || null, title, cleanStr(b.code, 24), cleanStr(b.level, 40), cleanStr(b.skills, 500), cleanStr(b.responsibilities, 800), b.managerPositionId || null, Math.max(1, safeNum(b.budgetedCount, 1)), Date.now())
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'position.create', 'position', id, { title });
    return jsonResponse({ id }, 201, origin);
  }

  const posDel = path.match(/^\/api\/studyhr\/positions\/([^/]+)$/);
  if (posDel && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_positions WHERE id = ? AND tenant_id = ?`).bind(posDel[1], ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/delegations' && method === 'POST') {
    if (!ctx.perms.canApproveLeaves && !ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const delegateUserId = cleanStr(b.delegateUserId, 80);
    if (!delegateUserId || delegateUserId === ctx.actorUserId) {
      return errorResponse('Le délégataire doit être un autre collaborateur.', 400, origin);
    }
    const delegateMem = await db
      .prepare(`SELECT id FROM shr_memberships WHERE tenant_id = ? AND user_id = ? AND status = 'active' LIMIT 1`)
      .bind(ctx.tenantId, delegateUserId)
      .first();
    if (!delegateMem) {
      return errorResponse('Le délégataire doit être un membre actif de cette entreprise.', 400, origin);
    }
    const id = randomId('del');
    await db
      .prepare(`INSERT INTO shr_delegations (id, tenant_id, delegator_user_id, delegator_name, delegate_user_id, delegate_name, scope, start_date, end_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .bind(id, ctx.tenantId, ctx.actorUserId, ctx.actorName, delegateUserId, cleanStr(b.delegateName, 120), cleanStr(b.scope || 'approvals', 60), cleanStr(b.startDate, 20), cleanStr(b.endDate, 20), Date.now())
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'delegation.create', 'delegation', id, { delegateUserId });
    return jsonResponse({ id }, 201, origin);
  }

  const delRevoke = path.match(/^\/api\/studyhr\/delegations\/([^/]+)$/);
  if (delRevoke && method === 'DELETE') {
    const existingDel = await db
      .prepare(`SELECT id, delegator_user_id FROM shr_delegations WHERE id = ? AND tenant_id = ?`)
      .bind(delRevoke[1], ctx.tenantId)
      .first();
    if (!existingDel) return errorResponse('Délégation introuvable.', 404, origin);
    if (existingDel.delegator_user_id !== ctx.actorUserId && !ctx.perms.canManageOrg) {
      return errorResponse('Permission refusée pour révoquer cette délégation.', 403, origin);
    }
    await db
      .prepare(`UPDATE shr_delegations SET status = 'revoked' WHERE id = ? AND tenant_id = ?`)
      .bind(delRevoke[1], ctx.tenantId)
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'delegation.revoke', 'delegation', delRevoke[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // E. EMPLOYÉS : CRÉATION, MODIFICATION (AVEC HISTORIQUE IMMUABLE), IMPORT CSV/XLSX
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/employees' && method === 'POST') {
    if (!ctx.perms.canManageEmployees) return errorResponse('Seuls les rôles RH peuvent créer un dossier employé.', 403, origin);
    const b = await getBody();
    const firstName = cleanStr(b.firstName, 80);
    const lastName = cleanStr(b.lastName, 80);
    if (!firstName || !lastName) return errorResponse('Prénom et nom obligatoires.', 400, origin);

    if (ctx.org.require_primary_manager && !b.managerEmployeeId) {
      const empCount = await db.prepare(`SELECT COUNT(*) AS cnt FROM shr_employees WHERE tenant_id = ?`).bind(ctx.tenantId).first();
      if (Number(empCount?.cnt || 0) > 0) {
        return errorResponse('La politique organisationnelle exige un manager principal.', 400, origin);
      }
    }

    const now = Date.now();
    const id = randomId('emp');
    let matricule = cleanStr(b.matricule, 32);
    if (!matricule) {
      const cntRow = await db.prepare(`SELECT COUNT(*) AS cnt FROM shr_employees WHERE tenant_id = ?`).bind(ctx.tenantId).first();
      matricule = `${ctx.org.matricule_prefix || 'EMP'}-${String(Number(cntRow?.cnt || 0) + 1).padStart(4, '0')}`;
    }

    const empStatus = cleanStr(b.status || 'active', 24);
    if (!VALID_EMPLOYEE_STATUSES.has(empStatus)) {
      return errorResponse('Statut employé invalide.', 400, origin);
    }
    const workMode = cleanStr(b.workMode || 'onsite', 20);
    if (!VALID_WORK_MODES.has(workMode)) {
      return errorResponse('Mode de travail invalide.', 400, origin);
    }

    // Vérification stricte d'appartenance au tenant pour toutes les références liées
    const [okCmp, okSite, okDept, okTeam, okPos, okMgr] = await Promise.all([
      entityExistsInTenant(db, 'shr_companies', b.companyId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_sites', b.siteId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_departments', b.departmentId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_teams', b.teamId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_positions', b.positionId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_employees', b.managerEmployeeId, ctx.tenantId),
    ]);
    if (!okCmp || !okSite || !okDept || !okTeam || !okPos || !okMgr) {
      return errorResponse('Référence organisationnelle invalide pour cette entreprise.', 400, origin);
    }

    const canSetSalary = ctx.perms.canViewPayroll || ctx.perms.canManagePayroll;
    const baseSalary = canSetSalary && b.baseSalary !== undefined && b.baseSalary !== '' && b.baseSalary !== null ? safeNum(b.baseSalary, 0) : null;
    const safeAvatarUrl = sanitizeSafeImageUrl(b.avatarUrl, 360000);
    if (safeAvatarUrl && checkStorageQuota) {
      const qAvatar = await checkStorageQuota(ownerUserId, safeAvatarUrl.length + 2048);
      if (!qAvatar.allowed) {
        return errorResponse(
          qAvatar.error || 'Espace de stockage du créateur insuffisant pour enregistrer la photo de profil.',
          413,
          origin
        );
      }
    }

    await db
      .prepare(
        `INSERT INTO shr_employees (
          id, tenant_id, user_id, matricule, first_name, last_name, preferred_name, email, phone, avatar_url,
          birth_date, hire_date, probation_end_date, exit_date, status, company_id, site_id, department_id,
          team_id, position_id, job_title, manager_employee_id, work_mode, emergency_contact_name,
          emergency_contact_phone, address, national_id, base_salary, salary_currency, pay_periodicity,
          bank_iban, hr_confidential_notes, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id, ctx.tenantId, matricule, firstName, lastName, cleanStr(b.preferredName, 80),
        cleanStr(b.email, 140), cleanStr(b.phone, 40), safeAvatarUrl, cleanStr(b.birthDate, 20),
        cleanStr(b.hireDate || new Date().toISOString().slice(0, 10), 20), cleanStr(b.probationEndDate, 20),
        empStatus, b.companyId || null, b.siteId || null, b.departmentId || null,
        b.teamId || null, b.positionId || null, cleanStr(b.jobTitle, 120), b.managerEmployeeId || null,
        workMode, cleanStr(b.emergencyContactName, 120), cleanStr(b.emergencyContactPhone, 40),
        cleanStr(b.address, 250), cleanStr(b.nationalId, 60), baseSalary, cleanStr(b.salaryCurrency || ctx.org.currency, 12),
        cleanStr(b.payPeriodicity || 'monthly', 24), ctx.perms.canManagePayroll ? cleanStr(b.bankIban, 64) : '',
        cleanStr(b.hrConfidentialNotes, 1000), now, now
      )
      .run();

    // Initialiser soldes de congés de l'année en cours
    const year = new Date().getUTCFullYear();
    const lts = await db.prepare(`SELECT * FROM shr_leave_types WHERE tenant_id = ?`).bind(ctx.tenantId).all();
    for (const lt of lts?.results || []) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO shr_leave_balances (id, tenant_id, employee_id, leave_type_id, year, allocated_days, used_days, pending_days, carried_over_days)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0)`
        )
        .bind(randomId('lb'), ctx.tenantId, id, lt.id, year, Number(lt.annual_allowance_days || 0))
        .run();
    }

    await db
      .prepare(
        `INSERT INTO shr_employee_history (id, tenant_id, employee_id, change_type, effective_date, previous_value, new_value, reason, actor_user_id, actor_name, created_at)
         VALUES (?, ?, ?, 'hire', ?, '', ?, 'Création dossier employé', ?, ?, ?)`
      )
      .bind(randomId('hst'), ctx.tenantId, id, cleanStr(b.hireDate || new Date().toISOString().slice(0, 10), 20), cleanStr(b.jobTitle || 'Salarié', 120), ctx.actorUserId, ctx.actorName, now)
      .run();

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.create', 'employee', id, { matricule, name: `${firstName} ${lastName}` });

    let initialAccessCode: { code: string; codeHint: string; expiresAt: number; validDays: number } | null = null;
    if (b.generateAccessCode && empStatus !== 'exited' && empStatus !== 'archived' && empStatus !== 'suspended') {
      const issued = await issueUniqueEmployeeAccessCode({
        db,
        jwtSecret,
        tenantId: ctx.tenantId,
        employeeId: id,
        actorUserId: ctx.actorUserId,
        actorName: ctx.actorName,
        validDays: safeNum(b.accessCodeValidDays, 7),
      });
      if (issued.ok) {
        initialAccessCode = {
          code: issued.code,
          codeHint: issued.codeHint,
          expiresAt: issued.expiresAt,
          validDays: issued.validDays,
        };
        await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.access_code_generated', 'employee', id, {
          matricule,
          codeHint: issued.codeHint,
          validDays: issued.validDays,
          atCreation: true,
        });
      }
    }

    return jsonResponse({ id, matricule, initialAccessCode }, 201, origin);
  }

  // Import CSV/XLSX en masse (POST /api/studyhr/employees/import)
  if (path === '/api/studyhr/employees/import' && method === 'POST') {
    if (!ctx.perms.canManageEmployees) return errorResponse('Permission refusée pour l\'import.', 403, origin);
    const b = await getBody();
    const rows = Array.isArray(b.rows) ? b.rows.slice(0, 300) : [];
    if (rows.length === 0) return errorResponse('Aucune ligne à importer.', 400, origin);
    if (checkStorageQuota) {
      const qBulk = await checkStorageQuota(ownerUserId, Math.max(2048, rows.length * 640));
      if (!qBulk.allowed) {
        return errorResponse(
          qBulk.error || 'Espace de stockage du créateur insuffisant pour cet import en masse.',
          413,
          origin
        );
      }
    }

    const [existing, validDeptsRes, validSitesRes] = await Promise.all([
      db.prepare(`SELECT matricule, email FROM shr_employees WHERE tenant_id = ?`).bind(ctx.tenantId).all(),
      db.prepare(`SELECT id FROM shr_departments WHERE tenant_id = ?`).bind(ctx.tenantId).all(),
      db.prepare(`SELECT id FROM shr_sites WHERE tenant_id = ?`).bind(ctx.tenantId).all(),
    ]);
    const validDeptIds = new Set<string>((validDeptsRes?.results || []).map((d: any) => String(d.id)));
    const validSiteIds = new Set<string>((validSitesRes?.results || []).map((s: any) => String(s.id)));
    const seenMat = new Set<string>((existing?.results || []).map((r: any) => String(r.matricule || '').toLowerCase()));
    const seenEmail = new Set<string>((existing?.results || []).map((r: any) => String(r.email || '').toLowerCase()).filter(Boolean));

    let imported = 0;
    const skipped: Array<{ row: number; reason: string }> = [];
    const now = Date.now();
    let seq = (existing?.results || []).length + 1;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const firstName = cleanStr(r.firstName || r.prenom, 80);
      const lastName = cleanStr(r.lastName || r.nom, 80);
      const email = cleanStr(r.email, 140);
      if (!firstName || !lastName) {
        skipped.push({ row: i + 1, reason: 'Prénom ou nom manquant' });
        continue;
      }
      if (email && seenEmail.has(email.toLowerCase())) {
        skipped.push({ row: i + 1, reason: `Doublon email (${email})` });
        continue;
      }
      let mat = cleanStr(r.matricule, 32);
      if (!mat) {
        mat = `${ctx.org.matricule_prefix || 'EMP'}-${String(seq++).padStart(4, '0')}`;
      }
      if (seenMat.has(mat.toLowerCase())) {
        skipped.push({ row: i + 1, reason: `Doublon matricule (${mat})` });
        continue;
      }

      const safeDeptId = r.departmentId && validDeptIds.has(String(r.departmentId)) ? String(r.departmentId) : null;
      const safeSiteId = r.siteId && validSiteIds.has(String(r.siteId)) ? String(r.siteId) : null;
      const id = randomId('emp');
      await db
        .prepare(
          `INSERT INTO shr_employees (id, tenant_id, matricule, first_name, last_name, email, phone, hire_date, status, department_id, site_id, job_title, work_mode, salary_currency, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 'onsite', ?, ?, ?)`
        )
        .bind(id, ctx.tenantId, mat, firstName, lastName, email, cleanStr(r.phone, 40), cleanStr(r.hireDate || new Date().toISOString().slice(0, 10), 20), safeDeptId, safeSiteId, cleanStr(r.jobTitle || r.poste, 120), ctx.org.currency || 'XOF', now, now)
        .run();

      seenMat.add(mat.toLowerCase());
      if (email) seenEmail.add(email.toLowerCase());
      imported++;
    }

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.import', 'employee', ctx.tenantId, { imported, skipped: skipped.length });
    return jsonResponse({ imported, skipped }, 200, origin);
  }

  // Historique immuable d'un employé (GET /api/studyhr/employees/:id/history)
  const empHistMatch = path.match(/^\/api\/studyhr\/employees\/([^/]+)\/history$/);
  if (empHistMatch && method === 'GET') {
    const empId = empHistMatch[1];
    if (!ctx.perms.canManageEmployees && !ctx.perms.canViewAudit && empId !== ctx.myEmployeeId) {
      return errorResponse('Accès refusé à l\'historique de cet employé.', 403, origin);
    }
    const targetEmpRow = await db.prepare(`SELECT * FROM shr_employees WHERE id = ? AND tenant_id = ?`).bind(empId, ctx.tenantId).first();
    if (!targetEmpRow) return errorResponse('Employé introuvable.', 404, origin);
    if (filterEmployeesByScope([targetEmpRow], ctx).length === 0) {
      return errorResponse('Accès refusé hors de votre périmètre.', 403, origin);
    }
    const rows = await db
      .prepare(`SELECT * FROM shr_employee_history WHERE tenant_id = ? AND employee_id = ? ORDER BY created_at DESC`)
      .bind(ctx.tenantId, empId)
      .all();
    return jsonResponse(
      {
        history: (rows?.results || []).map((h: any) => ({
          id: h.id,
          tenantId: h.tenant_id,
          employeeId: h.employee_id,
          changeType: h.change_type,
          effectiveDate: h.effective_date,
          previousValue: h.previous_value || '',
          newValue: h.new_value || '',
          reason: h.reason || '',
          actorName: h.actor_name || '',
          createdAt: Number(h.created_at || 0),
        })),
      },
      200,
      origin
    );
  }

  // Modification d'un employé (PUT /api/studyhr/employees/:id) avec historisation automatique
  const empItemMatch = path.match(/^\/api\/studyhr\/employees\/([^/]+)$/);
  if (empItemMatch && method === 'PUT') {
    const empId = empItemMatch[1];
    const existing = await db.prepare(`SELECT * FROM shr_employees WHERE id = ? AND tenant_id = ?`).bind(empId, ctx.tenantId).first();
    if (!existing) return errorResponse('Employé introuvable.', 404, origin);

    const isSelf = empId === ctx.myEmployeeId;
    if (!ctx.perms.canManageEmployees && !isSelf) {
      return errorResponse('Permission refusée pour modifier ce dossier.', 403, origin);
    }

    const b = await getBody();
    const now = Date.now();
    const effectiveDate = cleanStr(b.effectiveDate || new Date().toISOString().slice(0, 10), 20);
    const reason = cleanStr(b.changeReason || 'Mise à jour dossier', 200);

    if (!ctx.perms.canManageEmployees && isSelf) {
      // Un salarié ne peut modifier que ses coordonnées personnelles & contact d'urgence
      await db
        .prepare(
          `UPDATE shr_employees SET phone = ?, preferred_name = ?, address = ?, emergency_contact_name = ?, emergency_contact_phone = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`
        )
        .bind(
          cleanStr(b.phone ?? existing.phone, 40),
          cleanStr(b.preferredName ?? existing.preferred_name, 80),
          cleanStr(b.address ?? existing.address, 250),
          cleanStr(b.emergencyContactName ?? existing.emergency_contact_name, 120),
          cleanStr(b.emergencyContactPhone ?? existing.emergency_contact_phone, 40),
          now,
          empId,
          ctx.tenantId
        )
        .run();
      await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.self_update', 'employee', empId);
      return jsonResponse({ ok: true }, 200, origin);
    }

    // Historisation automatique des changements majeurs (poste, manager, département, site, statut, salaire)
    const tracked: Array<{ field: string; label: string; oldVal: any; newVal: any }> = [
      { field: 'job_title', label: 'Changement de poste', oldVal: existing.job_title, newVal: b.jobTitle ?? existing.job_title },
      { field: 'status', label: 'Changement de statut', oldVal: existing.status, newVal: b.status ?? existing.status },
      { field: 'department_id', label: 'Mobilité département', oldVal: existing.department_id, newVal: b.departmentId !== undefined ? b.departmentId : existing.department_id },
      { field: 'site_id', label: 'Changement de site', oldVal: existing.site_id, newVal: b.siteId !== undefined ? b.siteId : existing.site_id },
      { field: 'manager_employee_id', label: 'Changement de manager', oldVal: existing.manager_employee_id, newVal: b.managerEmployeeId !== undefined ? b.managerEmployeeId : existing.manager_employee_id },
    ];

    const canModifySalary = ctx.perms.canManagePayroll || ctx.perms.canManageOrg;
    const nextSalary = canModifySalary && b.baseSalary !== undefined ? (b.baseSalary === null || b.baseSalary === '' ? null : safeNum(b.baseSalary, 0)) : existing.base_salary;
    if (canModifySalary && nextSalary !== existing.base_salary) {
      tracked.push({ field: 'salary', label: 'Modification salariale', oldVal: String(existing.base_salary ?? 'N/A'), newVal: String(nextSalary ?? 'N/A') });
    }

    for (const tr of tracked) {
      if (String(tr.oldVal || '') !== String(tr.newVal || '')) {
        await db
          .prepare(
            `INSERT INTO shr_employee_history (id, tenant_id, employee_id, change_type, effective_date, previous_value, new_value, reason, actor_user_id, actor_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(randomId('hst'), ctx.tenantId, empId, tr.label, effectiveDate, String(tr.oldVal || ''), String(tr.newVal || ''), reason, ctx.actorUserId, ctx.actorName, now)
          .run();
      }
    }

    const nextStatus = cleanStr(b.status ?? existing.status, 24);
    if (!VALID_EMPLOYEE_STATUSES.has(nextStatus)) {
      return errorResponse('Statut employé invalide.', 400, origin);
    }
    const nextWorkMode = cleanStr(b.workMode ?? existing.work_mode, 20);
    if (!VALID_WORK_MODES.has(nextWorkMode)) {
      return errorResponse('Mode de travail invalide.', 400, origin);
    }
    const nextManagerId = b.managerEmployeeId !== undefined ? b.managerEmployeeId || null : existing.manager_employee_id;
    if (nextManagerId && nextManagerId === empId) {
      return errorResponse('Un collaborateur ne peut pas être son propre manager.', 400, origin);
    }
    const [okCmpU, okSiteU, okDeptU, okTeamU, okPosU, okMgrU] = await Promise.all([
      entityExistsInTenant(db, 'shr_companies', b.companyId !== undefined ? b.companyId : existing.company_id, ctx.tenantId),
      entityExistsInTenant(db, 'shr_sites', b.siteId !== undefined ? b.siteId : existing.site_id, ctx.tenantId),
      entityExistsInTenant(db, 'shr_departments', b.departmentId !== undefined ? b.departmentId : existing.department_id, ctx.tenantId),
      entityExistsInTenant(db, 'shr_teams', b.teamId !== undefined ? b.teamId : existing.team_id, ctx.tenantId),
      entityExistsInTenant(db, 'shr_positions', b.positionId !== undefined ? b.positionId : existing.position_id, ctx.tenantId),
      entityExistsInTenant(db, 'shr_employees', nextManagerId, ctx.tenantId),
    ]);
    if (!okCmpU || !okSiteU || !okDeptU || !okTeamU || !okPosU || !okMgrU) {
      return errorResponse('Référence organisationnelle invalide pour cette entreprise.', 400, origin);
    }

    const prevAvatarLen = String(existing.avatar_url || '').length;
    let nextAvatarUrl: string | null = sanitizeSafeImageUrl(existing.avatar_url) || null;
    if (b.avatarUrl !== undefined) {
      if (b.avatarUrl === null || b.avatarUrl === '') {
        nextAvatarUrl = null;
      } else {
        const sanitizedAvatar = sanitizeSafeImageUrl(b.avatarUrl, 360000);
        if (sanitizedAvatar) {
          nextAvatarUrl = sanitizedAvatar;
        }
      }
    }
    const avatarDeltaBytes = Math.max(0, String(nextAvatarUrl || '').length - prevAvatarLen);
    if (avatarDeltaBytes > 0 && checkStorageQuota) {
      const qAvatarUpd = await checkStorageQuota(ownerUserId, avatarDeltaBytes + 1024);
      if (!qAvatarUpd.allowed) {
        return errorResponse(
          qAvatarUpd.error || 'Espace de stockage du créateur insuffisant pour cette photo de profil.',
          413,
          origin
        );
      }
    }

    await db
      .prepare(
        `UPDATE shr_employees SET
          first_name = ?, last_name = ?, preferred_name = ?, email = ?, phone = ?, avatar_url = ?, birth_date = ?,
          hire_date = ?, probation_end_date = ?, exit_date = ?, status = ?, company_id = ?, site_id = ?,
          department_id = ?, team_id = ?, position_id = ?, job_title = ?, manager_employee_id = ?,
          work_mode = ?, emergency_contact_name = ?, emergency_contact_phone = ?, address = ?, national_id = ?,
          base_salary = ?, salary_currency = ?, pay_periodicity = ?, bank_iban = ?, hr_confidential_notes = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        cleanStr(b.firstName ?? existing.first_name, 80),
        cleanStr(b.lastName ?? existing.last_name, 80),
        cleanStr(b.preferredName ?? existing.preferred_name, 80),
        cleanStr(b.email ?? existing.email, 140),
        cleanStr(b.phone ?? existing.phone, 40),
        nextAvatarUrl,
        cleanStr(b.birthDate ?? existing.birth_date, 20),
        cleanStr(b.hireDate ?? existing.hire_date, 20),
        cleanStr(b.probationEndDate ?? existing.probation_end_date, 20),
        cleanStr(b.exitDate ?? existing.exit_date, 20),
        nextStatus,
        b.companyId !== undefined ? b.companyId || null : existing.company_id,
        b.siteId !== undefined ? b.siteId || null : existing.site_id,
        b.departmentId !== undefined ? b.departmentId || null : existing.department_id,
        b.teamId !== undefined ? b.teamId || null : existing.team_id,
        b.positionId !== undefined ? b.positionId || null : existing.position_id,
        cleanStr(b.jobTitle ?? existing.job_title, 120),
        nextManagerId,
        nextWorkMode,
        cleanStr(b.emergencyContactName ?? existing.emergency_contact_name, 120),
        cleanStr(b.emergencyContactPhone ?? existing.emergency_contact_phone, 40),
        cleanStr(b.address ?? existing.address, 250),
        cleanStr(b.nationalId ?? existing.national_id, 60),
        nextSalary,
        cleanStr(b.salaryCurrency ?? existing.salary_currency, 12),
        cleanStr(b.payPeriodicity ?? existing.pay_periodicity, 24),
        ctx.perms.canManagePayroll ? cleanStr(b.bankIban ?? existing.bank_iban, 64) : existing.bank_iban,
        cleanStr(b.hrConfidentialNotes ?? existing.hr_confidential_notes, 1000),
        now,
        empId,
        ctx.tenantId
      )
      .run();

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.update', 'employee', empId, { reason });
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Génération d'un code d'accès unique pour un employé / stagiaire (POST /api/studyhr/employees/:id/access-code)
  const empCodeMatch = path.match(/^\/api\/studyhr\/employees\/([^/]+)\/access-code$/);
  if (empCodeMatch && method === 'POST') {
    if (!ctx.perms.canManageEmployees) {
      return errorResponse('Vous n\'avez pas l\'autorisation de générer un code d\'accès.', 403, origin);
    }
    const empId = empCodeMatch[1];
    const emp = await db
      .prepare(`SELECT id, first_name, last_name, matricule, status, user_id FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(empId, ctx.tenantId)
      .first();
    if (!emp) return errorResponse('Dossier collaborateur introuvable.', 404, origin);
    if (emp.status === 'exited' || emp.status === 'archived' || emp.status === 'suspended') {
      return errorResponse('Impossible de générer un code pour un dossier inactif ou archivé.', 400, origin);
    }

    const b = await getBody();
    const validDays = Math.max(1, Math.min(30, Math.round(safeNum(b.validDays, 7))));
    const resetExistingLink = Boolean(b.resetExistingLink);

    const issued = await issueUniqueEmployeeAccessCode({
      db,
      jwtSecret,
      tenantId: ctx.tenantId,
      employeeId: empId,
      actorUserId: ctx.actorUserId,
      actorName: ctx.actorName,
      validDays,
      resetExistingLink,
      existingUserId: emp.user_id || null,
    });
    if (issued.ok === false) {
      return errorResponse(issued.error, 500, origin);
    }

    const employeeName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.access_code_generated', 'employee', empId, {
      matricule: emp.matricule,
      codeHint: issued.codeHint,
      validDays: issued.validDays,
      resetExistingLink,
    });

    return jsonResponse(
      {
        code: issued.code,
        codeHint: issued.codeHint,
        expiresAt: issued.expiresAt,
        validDays: issued.validDays,
        employeeId: empId,
        employeeName,
        organizationName: ctx.org.name,
      },
      201,
      origin
    );
  }

  // Blocage / Déblocage immédiat de l'accès d'un employé / stagiaire (POST /api/studyhr/employees/:id/block)
  const empBlockMatch = path.match(/^\/api\/studyhr\/employees\/([^/]+)\/block$/);
  if (empBlockMatch && method === 'POST') {
    if (!ctx.perms.canManageEmployees) {
      return errorResponse('Vous n\'avez pas l\'autorisation de bloquer ou débloquer cet accès.', 403, origin);
    }
    const empId = empBlockMatch[1];
    const emp = await db
      .prepare(`SELECT id, first_name, last_name, matricule, status, user_id FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(empId, ctx.tenantId)
      .first();
    if (!emp) return errorResponse('Dossier collaborateur introuvable.', 404, origin);
    if (emp.user_id && emp.user_id === ctx.org.owner_user_id) {
      return errorResponse('Impossible de bloquer le propriétaire principal de l\'entreprise.', 403, origin);
    }

    const b = await getBody();
    const blocked = Boolean(b.blocked);
    const reason = cleanStr(b.reason || (blocked ? 'Accès bloqué par la direction' : 'Accès réactivé par la direction'), 200);
    const now = Date.now();
    const nextStatus = blocked ? 'suspended' : 'active';

    const ops: any[] = [
      db.prepare(`UPDATE shr_employees SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(nextStatus, now, empId, ctx.tenantId),
      db
        .prepare(
          `INSERT INTO shr_employee_history (id, tenant_id, employee_id, change_type, effective_date, previous_value, new_value, reason, actor_user_id, actor_name, created_at)
           VALUES (?, ?, ?, 'Changement de statut', ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(randomId('hst'), ctx.tenantId, empId, new Date(now).toISOString().slice(0, 10), String(emp.status || ''), nextStatus, reason, ctx.actorUserId, ctx.actorName, now),
    ];

    if (blocked) {
      ops.push(
        db.prepare(`UPDATE shr_employee_access_codes SET status = 'revoked' WHERE tenant_id = ? AND employee_id = ? AND status = 'active'`).bind(ctx.tenantId, empId),
        db.prepare(`UPDATE shr_memberships SET status = 'suspended' WHERE tenant_id = ? AND employee_id = ? AND role = 'employee'`).bind(ctx.tenantId, empId)
      );
      if (emp.user_id) {
        ops.push(
          db.prepare(`UPDATE shr_memberships SET status = 'suspended' WHERE tenant_id = ? AND user_id = ? AND role = 'employee'`).bind(ctx.tenantId, emp.user_id)
        );
      }
    } else if (emp.user_id) {
      ops.push(
        db.prepare(`UPDATE shr_memberships SET status = 'active', employee_id = ? WHERE tenant_id = ? AND user_id = ? AND role = 'employee'`).bind(empId, ctx.tenantId, emp.user_id)
      );
    }

    await db.batch(ops);
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, blocked ? 'employee.access_blocked' : 'employee.access_unblocked', 'employee', empId, {
      matricule: emp.matricule,
      reason,
    });
    return jsonResponse({ ok: true, status: nextStatus }, 200, origin);
  }

  // Révocation immédiate de l'accès portail d'un employé / stagiaire (DELETE /api/studyhr/employees/:id/access)
  const empAccessDel = path.match(/^\/api\/studyhr\/employees\/([^/]+)\/access$/);
  if (empAccessDel && method === 'DELETE') {
    if (!ctx.perms.canManageEmployees) {
      return errorResponse('Vous n\'avez pas l\'autorisation de révoquer cet accès.', 403, origin);
    }
    const empId = empAccessDel[1];
    const emp = await db
      .prepare(`SELECT id, first_name, last_name, matricule, user_id FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(empId, ctx.tenantId)
      .first();
    if (!emp) return errorResponse('Dossier collaborateur introuvable.', 404, origin);
    if (emp.user_id && emp.user_id === ctx.org.owner_user_id) {
      return errorResponse('Impossible de révoquer l\'accès du propriétaire principal de l\'entreprise.', 403, origin);
    }

    const now = Date.now();
    await db.batch([
      db.prepare(`UPDATE shr_employee_access_codes SET status = 'revoked' WHERE tenant_id = ? AND employee_id = ? AND status = 'active'`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_employees SET user_id = NULL, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(now, empId, ctx.tenantId),
      db.prepare(`UPDATE shr_memberships SET status = 'suspended', employee_id = NULL WHERE tenant_id = ? AND employee_id = ? AND role = 'employee'`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_memberships SET employee_id = NULL WHERE tenant_id = ? AND employee_id = ? AND role != 'employee'`).bind(ctx.tenantId, empId),
    ]);

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.access_revoked', 'employee', empId, {
      matricule: emp.matricule,
    });
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Suppression d'un dossier employé / stagiaire (direction autorisée)
  const empDelMatch = path.match(/^\/api\/studyhr\/employees\/([^/]+)$/);
  if (empDelMatch && method === 'DELETE') {
    if (!ctx.perms.canManageEmployees) {
      return errorResponse('Vous n\'avez pas l\'autorisation de supprimer ce dossier.', 403, origin);
    }
    const empId = empDelMatch[1];
    const existing = await db
      .prepare(`SELECT id, first_name, last_name, matricule, user_id FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(empId, ctx.tenantId)
      .first();
    if (!existing) return errorResponse('Dossier introuvable.', 404, origin);
    if (existing.user_id && existing.user_id === ctx.org.owner_user_id) {
      return errorResponse('Impossible de supprimer le dossier lié au propriétaire principal.', 403, origin);
    }

    // Note : on révoque les codes actifs sans jamais effacer shr_code_registry pour garantir l'unicité à vie
    await db.batch([
      db.prepare(`UPDATE shr_memberships SET status = 'suspended', employee_id = NULL WHERE tenant_id = ? AND employee_id = ? AND role = 'employee'`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_memberships SET employee_id = NULL WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_employee_access_codes SET status = 'revoked' WHERE tenant_id = ? AND employee_id = ? AND status = 'active'`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_employees SET manager_employee_id = NULL WHERE tenant_id = ? AND manager_employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_departments SET head_employee_id = NULL WHERE tenant_id = ? AND head_employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_teams SET lead_employee_id = NULL WHERE tenant_id = ? AND lead_employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`UPDATE shr_documents SET employee_id = NULL WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_contracts WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_employee_history WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_attendance_events WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_attendance_corrections WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_leave_balances WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_leave_requests WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_lifecycle_tasks WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_goals WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_evaluations WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_payroll_variables WHERE tenant_id = ? AND employee_id = ?`).bind(ctx.tenantId, empId),
      db.prepare(`DELETE FROM shr_employees WHERE tenant_id = ? AND id = ?`).bind(ctx.tenantId, empId),
    ]);

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'employee.delete', 'employee', empId, {
      matricule: existing.matricule,
      name: `${existing.first_name} ${existing.last_name}`.trim(),
    });
    return jsonResponse({ ok: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // F. CONTRATS & AVENANTS VERSIONNÉS
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/contracts' && method === 'POST') {
    if (!ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const employeeId = cleanStr(b.employeeId, 80);
    const title = cleanStr(b.title, 140);
    if (!employeeId || !title) return errorResponse('Employé et intitulé du contrat requis.', 400, origin);

    const emp = await db.prepare(`SELECT id FROM shr_employees WHERE id = ? AND tenant_id = ?`).bind(employeeId, ctx.tenantId).first();
    if (!emp) return errorResponse('Employé introuvable dans cette organisation.', 404, origin);

    let version = 1;
    const parentContractId = b.parentContractId || null;
    if (parentContractId) {
      const parent = await db.prepare(`SELECT * FROM shr_contracts WHERE id = ? AND tenant_id = ?`).bind(parentContractId, ctx.tenantId).first();
      if (!parent) return errorResponse('Contrat parent introuvable.', 404, origin);
      const maxVer = await db
        .prepare(`SELECT MAX(version) AS mv FROM shr_contracts WHERE tenant_id = ? AND (id = ? OR parent_contract_id = ?)`)
        .bind(ctx.tenantId, parentContractId, parentContractId)
        .first();
      version = Number(maxVer?.mv || 1) + 1;
      await db
        .prepare(`UPDATE shr_contracts SET status = 'amended' WHERE id = ? AND tenant_id = ? AND status = 'active'`)
        .bind(parentContractId, ctx.tenantId)
        .run();
    }

    const id = randomId('ctr');
    const salaryGross = (ctx.perms.canViewPayroll || ctx.perms.canManagePayroll) && b.salaryGross !== undefined && b.salaryGross !== '' ? safeNum(b.salaryGross, 0) : null;
    await db
      .prepare(
        `INSERT INTO shr_contracts (id, tenant_id, employee_id, parent_contract_id, version, contract_type, title, start_date, end_date, probation_end_date, work_hours_per_week, work_location, salary_gross, currency, benefits, status, signatories, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id, ctx.tenantId, employeeId, parentContractId, version, cleanStr(b.contractType || 'CDI', 24), title,
        cleanStr(b.startDate || new Date().toISOString().slice(0, 10), 20), cleanStr(b.endDate, 20),
        cleanStr(b.probationEndDate, 20), safeNum(b.workHoursPerWeek, 40), cleanStr(b.workLocation, 140),
        salaryGross, cleanStr(b.currency || ctx.org.currency, 12), cleanStr(b.benefits, 400),
        cleanStr(b.status || 'active', 24), cleanStr(b.signatories, 200), cleanStr(b.notes, 800), Date.now()
      )
      .run();

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, parentContractId ? 'contract.amend' : 'contract.create', 'contract', id, { employeeId, version });
    return jsonResponse({ id, version }, 201, origin);
  }

  // --------------------------------------------------------------------------
  // G. COFFRE DOCUMENTAIRE PRIVÉ R2 (MAGIC BYTES + QUOTA + URL SIGNÉE)
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/documents' && method === 'POST') {
    const b = await getBody();
    const title = cleanStr(b.title, 140);
    const fileName = cleanStr(b.fileName, 140);
    const mimeType = cleanStr(b.mimeType || 'application/octet-stream', 100);
    const classification = cleanStr(b.classification || 'standard', 32);
    if (!VALID_DOC_CLASSIFICATIONS.has(classification)) {
      return errorResponse('Classification de document invalide.', 400, origin);
    }
    const employeeId = b.employeeId ? cleanStr(b.employeeId, 80) : null;
    const isSelf = Boolean(ctx.myEmployeeId && employeeId === ctx.myEmployeeId);

    if (!ctx.perms.canManageEmployees && !isSelf) {
      return errorResponse('Permission refusée pour téléverser dans ce dossier.', 403, origin);
    }
    if (!ctx.perms.canManageEmployees && isSelf && classification !== 'standard' && classification !== 'medical') {
      return errorResponse('Classification non autorisée pour un dépôt collaborateur.', 403, origin);
    }
    if (employeeId && !(await entityExistsInTenant(db, 'shr_employees', employeeId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    if (!title || !fileName || !b.contentBase64) {
      return errorResponse('Titre, nom de fichier et contenu requis.', 400, origin);
    }

    const bytes = base64ToBytes(String(b.contentBase64));
    const check = validateMagicBytesForHrDoc(bytes, mimeType, fileName);
    if (!check.ok) return errorResponse(check.reason || 'Fichier rejeté.', 400, origin);

    if (checkStorageQuota) {
      const q = await checkStorageQuota(ctx.org.owner_user_id, bytes.length);
      if (!q.allowed) return errorResponse('Espace disponible insuffisant pour enregistrer ce document.', 413, origin);
    }

    const r2 = bucket || rawEnv?.BUCKET;
    if (!r2) return errorResponse('Le coffre documentaire est momentanément indisponible. Réessayez dans un instant.', 500, origin);

    const id = randomId('doc');
    const r2Key = `studyhr/${ctx.tenantId}/${id}.${check.ext}`;
    await r2.put(r2Key, bytes, { httpMetadata: { contentType: mimeType } });

    await db
      .prepare(
        `INSERT INTO shr_documents (id, tenant_id, employee_id, title, category, classification, file_name, mime_type, size_bytes, r2_key, version, expires_at, uploaded_by_user_id, uploaded_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      )
      .bind(id, ctx.tenantId, employeeId, title, cleanStr(b.category || 'general', 60), classification, fileName, mimeType, bytes.length, r2Key, cleanStr(b.expiresAt, 20), ctx.actorUserId, ctx.actorName, Date.now())
      .run();

    if (recalculateUserStorage) {
      recalculateUserStorage(ctx.org.owner_user_id).catch(() => {});
    }
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'document.upload', 'document', id, { classification, sizeBytes: bytes.length });
    return jsonResponse({ id, sizeBytes: bytes.length }, 201, origin);
  }

  const docRoute = path.match(/^\/api\/studyhr\/documents\/([^/]+)$/);
  if (docRoute && (method === 'PATCH' || method === 'PUT')) {
    if (!ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const doc = await db.prepare(`SELECT * FROM shr_documents WHERE id = ? AND tenant_id = ?`).bind(docRoute[1], ctx.tenantId).first();
    if (!doc) return errorResponse('Document introuvable.', 404, origin);
    const b = await getBody();

    const nextTitle = b.title !== undefined ? cleanStr(b.title, 140) : doc.title;
    if (!nextTitle) return errorResponse('Le nom du document ne peut pas être vide.', 400, origin);

    const nextCategory = b.category !== undefined ? cleanStr(b.category || 'general', 60) : doc.category;
    const nextClassification = b.classification !== undefined ? cleanStr(b.classification || 'standard', 32) : doc.classification;
    if (!VALID_DOC_CLASSIFICATIONS.has(nextClassification)) {
      return errorResponse('Classification de document invalide.', 400, origin);
    }

    let nextEmployeeId: string | null = doc.employee_id || null;
    if (b.employeeId !== undefined) {
      const candidateEmp = b.employeeId ? cleanStr(b.employeeId, 80) : null;
      if (candidateEmp && !(await entityExistsInTenant(db, 'shr_employees', candidateEmp, ctx.tenantId))) {
        return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
      }
      nextEmployeeId = candidateEmp;
    }

    const nextExpiresAt = b.expiresAt !== undefined ? cleanStr(b.expiresAt, 20) : doc.expires_at;

    await db
      .prepare(
        `UPDATE shr_documents
         SET title = ?, employee_id = ?, category = ?, classification = ?, expires_at = ?
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(nextTitle, nextEmployeeId, nextCategory, nextClassification, nextExpiresAt || '', docRoute[1], ctx.tenantId)
      .run();

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'document.update', 'document', docRoute[1], {
      title: nextTitle,
      employeeId: nextEmployeeId,
      category: nextCategory,
      classification: nextClassification,
    });
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (docRoute && method === 'DELETE') {
    if (!ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const doc = await db.prepare(`SELECT * FROM shr_documents WHERE id = ? AND tenant_id = ?`).bind(docRoute[1], ctx.tenantId).first();
    if (!doc) return errorResponse('Document introuvable.', 404, origin);
    const r2 = bucket || rawEnv?.BUCKET;
    if (r2 && doc.r2_key) {
      await r2.delete(doc.r2_key).catch(() => {});
    }
    await db.prepare(`DELETE FROM shr_documents WHERE id = ? AND tenant_id = ?`).bind(docRoute[1], ctx.tenantId).run();
    if (recalculateUserStorage) recalculateUserStorage(ctx.org.owner_user_id).catch(() => {});
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'document.delete', 'document', docRoute[1], { fileName: doc.file_name });
    return jsonResponse({ ok: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // H. TEMPS, HORAIRES, RÈGLES DE POINTAGE & CORRECTIONS
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/attendance-policy' && method === 'PUT') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) {
      return errorResponse('Permission refusée pour modifier les règles de pointage.', 403, origin);
    }
    const b = await getBody();
    const clockInWindowStart = cleanStr(b.clockInWindowStart || DEFAULT_ATTENDANCE_POLICY.clockInWindowStart, 8);
    const clockInWindowEnd = cleanStr(b.clockInWindowEnd || DEFAULT_ATTENDANCE_POLICY.clockInWindowEnd, 8);
    const workStartTime = cleanStr(b.workStartTime || DEFAULT_ATTENDANCE_POLICY.workStartTime, 8);
    const clockOutWindowStart = cleanStr(b.clockOutWindowStart || DEFAULT_ATTENDANCE_POLICY.clockOutWindowStart, 8);
    const clockOutWindowEnd = cleanStr(b.clockOutWindowEnd || DEFAULT_ATTENDANCE_POLICY.clockOutWindowEnd, 8);
    const workEndTime = cleanStr(b.workEndTime || DEFAULT_ATTENDANCE_POLICY.workEndTime, 8);

    const mInS = parseTimeToMinutes(clockInWindowStart);
    const mInE = parseTimeToMinutes(clockInWindowEnd);
    const mWorkS = parseTimeToMinutes(workStartTime);
    const mOutS = parseTimeToMinutes(clockOutWindowStart);
    const mOutE = parseTimeToMinutes(clockOutWindowEnd);
    const mWorkE = parseTimeToMinutes(workEndTime);

    if (mInS === null || mInE === null || mWorkS === null || mOutS === null || mOutE === null || mWorkE === null) {
      return errorResponse('Format d\'heure invalide (utilisez HH:MM).', 400, origin);
    }
    if (mInS >= mInE) {
      return errorResponse('La fin de plage d\'arrivée doit être postérieure au début.', 400, origin);
    }
    if (mOutS >= mOutE) {
      return errorResponse('La fin de plage de départ doit être postérieure au début.', 400, origin);
    }

    const validDays = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const rawDays = String(b.workDays || DEFAULT_ATTENDANCE_POLICY.workDays)
      .split(',')
      .map((d) => d.trim())
      .filter((d) => validDays.has(d));
    const workDays = rawDays.length > 0 ? rawDays.join(',') : DEFAULT_ATTENDANCE_POLICY.workDays;
    const breakMinutes = Math.max(0, Math.min(240, Math.round(safeNum(b.breakMinutes, 60))));
    const toleranceLateMinutes = Math.max(0, Math.min(120, Math.round(safeNum(b.toleranceLateMinutes, 10))));
    const strictWindows = b.strictWindows === false ? 0 : 1;
    const now = Date.now();

    await db
      .prepare(
        `INSERT INTO shr_attendance_policies (
           tenant_id, clock_in_window_start, clock_in_window_end, work_start_time,
           clock_out_window_start, clock_out_window_end, work_end_time,
           break_minutes, tolerance_late_minutes, strict_windows, work_days, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id) DO UPDATE SET
           clock_in_window_start = excluded.clock_in_window_start,
           clock_in_window_end = excluded.clock_in_window_end,
           work_start_time = excluded.work_start_time,
           clock_out_window_start = excluded.clock_out_window_start,
           clock_out_window_end = excluded.clock_out_window_end,
           work_end_time = excluded.work_end_time,
           break_minutes = excluded.break_minutes,
           tolerance_late_minutes = excluded.tolerance_late_minutes,
           strict_windows = excluded.strict_windows,
           work_days = excluded.work_days,
           updated_at = excluded.updated_at`
      )
      .bind(
        ctx.tenantId,
        clockInWindowStart,
        clockInWindowEnd,
        workStartTime,
        clockOutWindowStart,
        clockOutWindowEnd,
        workEndTime,
        breakMinutes,
        toleranceLateMinutes,
        strictWindows,
        workDays,
        now
      )
      .run();

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'attendance_policy.update', 'attendance_policy', ctx.tenantId, {
      clockInWindowStart,
      clockInWindowEnd,
      clockOutWindowStart,
      clockOutWindowEnd,
      strictWindows: Boolean(strictWindows),
    });

    return jsonResponse(
      {
        ok: true,
        policy: {
          clockInWindowStart,
          clockInWindowEnd,
          workStartTime,
          clockOutWindowStart,
          clockOutWindowEnd,
          workEndTime,
          breakMinutes,
          toleranceLateMinutes,
          strictWindows: Boolean(strictWindows),
          workDays,
          updatedAt: now,
        },
      },
      200,
      origin
    );
  }

  if (path === '/api/studyhr/schedules' && method === 'POST') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 120);
    if (!name) return errorResponse('Nom d\'horaire requis.', 400, origin);
    const id = randomId('sch');
    await db
      .prepare(
        `INSERT INTO shr_schedules (id, tenant_id, name, schedule_type, start_time, end_time, break_minutes, work_days, tolerance_late_minutes, department_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, ctx.tenantId, name, cleanStr(b.scheduleType || 'fixed', 24), cleanStr(b.startTime || '08:00', 10), cleanStr(b.endTime || '17:00', 10), safeNum(b.breakMinutes, 60), cleanStr(b.workDays || 'Mon,Tue,Wed,Thu,Fri', 60), safeNum(b.toleranceLateMinutes, 10), b.departmentId || null, Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  if (path === '/api/studyhr/attendance' && method === 'POST') {
    if (ctx.role === 'auditor') return errorResponse('Compte en lecture seule.', 403, origin);
    const b = await getBody();
    const isHrBackup = Boolean(b.isHrBackup);
    const targetEmpId = cleanStr(b.employeeId || ctx.myEmployeeId || '', 80);
    if (!targetEmpId) return errorResponse('Aucun dossier salarié associé.', 400, origin);

    const canActAsHrBackup = ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves;
    if (isHrBackup && !canActAsHrBackup) {
      return errorResponse('Seul un responsable RH autorisé peut effectuer une saisie de secours.', 403, origin);
    }
    if (targetEmpId !== ctx.myEmployeeId && !canActAsHrBackup) {
      return errorResponse('Vous ne pouvez pointer que pour votre propre dossier.', 403, origin);
    }
    const targetEmpRow = await db
      .prepare(`SELECT * FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(targetEmpId, ctx.tenantId)
      .first();
    if (!targetEmpRow) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    if (targetEmpId !== ctx.myEmployeeId && filterEmployeesByScope([targetEmpRow], ctx).length === 0) {
      return errorResponse('Ce collaborateur n\'appartient pas à votre périmètre.', 403, origin);
    }

    const now = Date.now();
    const tz = ctx.org.timezone || 'Africa/Abidjan';
    const local = getLocalDateAndMinutes(now, tz);
    // Pour un salarié, la date est TOUJOURS calculée par le serveur (fuseau de l'entreprise)
    const workDate = isHrBackup && /^\d{4}-\d{2}-\d{2}$/.test(String(b.workDate || '')) ? String(b.workDate) : local.workDate;
    const eventType = cleanStr(b.eventType || 'clock_in', 24);
    const source = isHrBackup ? 'manager' : cleanStr(b.source || 'mobile', 20);
    const note = cleanStr(b.note, 300);

    const policyRow = await db.prepare(`SELECT * FROM shr_attendance_policies WHERE tenant_id = ? LIMIT 1`).bind(ctx.tenantId).first();
    const policy = mapAttendancePolicyRow(policyRow);

    const todayEventsRes = await db
      .prepare(`SELECT event_type, recorded_at FROM shr_attendance_events WHERE tenant_id = ? AND employee_id = ? AND work_date = ? ORDER BY recorded_at ASC`)
      .bind(ctx.tenantId, targetEmpId, workDate)
      .all();
    const todayEvents = todayEventsRes?.results || [];
    const firstArrival = todayEvents.find((ev: any) => ev.event_type === 'clock_in' || ev.event_type === 'remote' || ev.event_type === 'mission');
    const firstDeparture = todayEvents.find((ev: any) => ev.event_type === 'clock_out');

    const check = evaluateAttendanceAttempt({
      eventType,
      nowMinutes: local.minutesOfDay,
      weekdayShort: local.weekdayShort,
      policy,
      hasClockInToday: Boolean(firstArrival),
      hasClockOutToday: Boolean(firstDeparture),
      isHrBackup,
      note,
    });

    if (!check.ok) {
      return errorResponse(check.reason || 'Pointage non autorisé.', check.status || 400, origin);
    }

    let workedMinutes = 0;
    let overtimeMinutes = 0;
    let anomalyType = check.anomalyType;

    if (eventType === 'clock_out') {
      if (firstArrival?.recorded_at) {
        workedMinutes = Math.max(0, Math.round((now - Number(firstArrival.recorded_at)) / 60000) - Number(policy.breakMinutes || 0));
        const plannedStart = parseTimeToMinutes(policy.workStartTime) ?? 480;
        const plannedEnd = parseTimeToMinutes(policy.workEndTime) ?? 1020;
        const planned = Math.max(60, plannedEnd - plannedStart - Number(policy.breakMinutes || 0));
        if (workedMinutes > planned) {
          overtimeMinutes = workedMinutes - planned;
        }
      } else {
        anomalyType = 'entree_manquante';
      }
    }

    const id = randomId('att');
    await db
      .prepare(
        `INSERT INTO shr_attendance_events (id, tenant_id, employee_id, work_date, event_type, recorded_at, timezone, source, planned_minutes, worked_minutes, late_minutes, overtime_minutes, anomaly_type, note, actor_user_id, actor_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 480, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, ctx.tenantId, targetEmpId, workDate, eventType, now, tz, source, workedMinutes, check.lateMinutes, overtimeMinutes, anomalyType, note, ctx.actorUserId, ctx.actorName)
      .run();

    if (isHrBackup) {
      await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'attendance.hr_backup', 'attendance', id, {
        employeeId: targetEmpId,
        workDate,
        eventType,
        note,
      });
    }

    const notifyEmpUid = targetEmpRow.user_id || (targetEmpId === ctx.myEmployeeId ? ctx.actorUserId : null);
    if (notifyEmpUid) {
      const eventLabel =
        eventType === 'clock_in'
          ? 'Arrivée enregistrée'
          : eventType === 'clock_out'
          ? 'Départ enregistré'
          : eventType === 'remote'
          ? 'Télétravail enregistré'
          : 'Mission enregistrée';
      const lateDetail = check.lateMinutes > 0 ? ` (retard : ${check.lateMinutes} min)` : '';
      const workedDetail = eventType === 'clock_out' && workedMinutes > 0 ? ` · ${Math.floor(workedMinutes / 60)}h${String(workedMinutes % 60).padStart(2, '0')} travaillées` : '';
      await createNotification(
        db,
        ctx.tenantId,
        String(notifyEmpUid),
        'Pointage enregistré avec succès',
        `${eventLabel} à ${local.localTimeLabel} le ${workDate}${lateDetail}${workedDetail}.`,
        'success',
        'attendance',
        ctx.org.name
      );
    }

    return jsonResponse(
      {
        id,
        workDate,
        recordedAt: now,
        localTime: local.localTimeLabel,
        lateMinutes: check.lateMinutes,
        workedMinutes,
        overtimeMinutes,
        anomalyType,
      },
      201,
      origin
    );
  }

  if (path === '/api/studyhr/attendance/corrections' && method === 'POST') {
    if (ctx.role === 'auditor') return errorResponse('Compte en lecture seule.', 403, origin);
    const b = await getBody();
    const targetEmpId = cleanStr(b.employeeId || ctx.myEmployeeId || '', 80);
    const reason = cleanStr(b.reason, 400);
    if (!targetEmpId || !reason) return errorResponse('Employé et motif de correction requis.', 400, origin);
    if (targetEmpId !== ctx.myEmployeeId && !ctx.perms.canManageEmployees) {
      return errorResponse('Vous ne pouvez demander une correction que pour votre propre dossier.', 403, origin);
    }
    if (!(await entityExistsInTenant(db, 'shr_employees', targetEmpId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    const id = randomId('acr');
    await db
      .prepare(
        `INSERT INTO shr_attendance_corrections (id, tenant_id, employee_id, requester_user_id, work_date, requested_in, requested_out, previous_summary, reason, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .bind(id, ctx.tenantId, targetEmpId, ctx.actorUserId, cleanStr(b.workDate, 20), cleanStr(b.requestedIn, 12), cleanStr(b.requestedOut, 12), cleanStr(b.previousSummary, 200), reason, Date.now())
      .run();
    if (ctx.org.owner_user_id && ctx.org.owner_user_id !== ctx.actorUserId) {
      await createNotification(
        db,
        ctx.tenantId,
        ctx.org.owner_user_id,
        'Demande de régularisation de pointage',
        `${ctx.actorName} demande une correction pour le ${cleanStr(b.workDate, 20)}`,
        'warning',
        'overtime',
        ctx.org.name
      );
    }
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'attendance_correction.submit', 'attendance_correction', id);
    return jsonResponse({ id }, 201, origin);
  }

  const attCorrDec = path.match(/^\/api\/studyhr\/attendance\/corrections\/([^/]+)\/decision$/);
  if (attCorrDec && method === 'POST') {
    if (!ctx.perms.canApproveLeaves) return errorResponse('Permission refusée pour valider une correction.', 403, origin);
    const corr = await db.prepare(`SELECT * FROM shr_attendance_corrections WHERE id = ? AND tenant_id = ?`).bind(attCorrDec[1], ctx.tenantId).first();
    if (!corr) return errorResponse('Demande introuvable.', 404, origin);
    const targetEmp = await db
      .prepare(`SELECT id, user_id FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(corr.employee_id, ctx.tenantId)
      .first();
    if (
      !canApproveRequestForEmployee({
        requesterUserId: corr.requester_user_id,
        actorUserId: ctx.actorUserId,
        targetEmployeeId: corr.employee_id,
        actorEmployeeId: ctx.myEmployeeId,
        targetEmployeeUserId: targetEmp?.user_id || null,
        canManageEmployees: ctx.perms.canManageEmployees,
      })
    ) {
      return errorResponse('Vous ne pouvez pas approuver votre propre demande.', 403, origin);
    }
    const b = await getBody();
    const status = b.decision === 'approved' ? 'approved' : b.decision === 'needs_info' ? 'needs_info' : 'rejected';
    await db
      .prepare(`UPDATE shr_attendance_corrections SET status = ?, approver_user_id = ?, approver_name = ?, approver_comment = ? WHERE id = ? AND tenant_id = ?`)
      .bind(status, ctx.actorUserId, ctx.actorName, cleanStr(b.comment, 300), corr.id, ctx.tenantId)
      .run();
    const corrRecipients = new Set<string>([String(corr.requester_user_id || ''), String(targetEmp?.user_id || '')].filter(Boolean));
    for (const ruid of corrRecipients) {
      await createNotification(
        db,
        ctx.tenantId,
        ruid,
        `Correction pointage ${status === 'approved' ? 'approuvée' : status === 'needs_info' ? 'complément requis' : 'refusée'}`,
        `Date : ${corr.work_date}${b.comment ? ` — ${cleanStr(b.comment, 160)}` : ''}`,
        status === 'approved' ? 'success' : 'warning',
        'attendance',
        ctx.org.name
      );
    }
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, `attendance_correction.${status}`, 'attendance_correction', corr.id);
    return jsonResponse({ ok: true, status }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // I. CONGÉS, PERMISSIONS, SOLDES & JOURS FÉRIÉS (ANTI-CHEVAUCHEMENT + SÉPARATION)
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/leave-types' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 100);
    if (!name) return errorResponse('Nom du type de congé requis.', 400, origin);
    const id = randomId('lt');
    await db
      .prepare(`INSERT INTO shr_leave_types (id, tenant_id, name, code, annual_allowance_days, requires_attachment, is_medical, paid, carry_over_max_days, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, ctx.tenantId, name, cleanStr(b.code || name.slice(0, 4).toUpperCase(), 12), safeNum(b.annualAllowanceDays, 10), b.requiresAttachment ? 1 : 0, b.isMedical ? 1 : 0, b.paid === false ? 0 : 1, safeNum(b.carryOverMaxDays, 0), cleanStr(b.color || '#435BFF', 16))
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  if (path === '/api/studyhr/holidays' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 120);
    const holidayDate = cleanStr(b.holidayDate, 20);
    if (!name || !holidayDate) return errorResponse('Nom et date requis.', 400, origin);
    const id = randomId('hol');
    await db
      .prepare(`INSERT INTO shr_holidays (id, tenant_id, holiday_date, name, country, recurring) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, ctx.tenantId, holidayDate, name, cleanStr(b.country || ctx.org.country, 80), b.recurring ? 1 : 0)
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  if (path === '/api/studyhr/leave-requests' && method === 'POST') {
    if (ctx.role === 'auditor') return errorResponse('Compte en lecture seule.', 403, origin);
    const b = await getBody();
    const targetEmpId = cleanStr(b.employeeId || ctx.myEmployeeId || '', 80);
    const leaveTypeId = cleanStr(b.leaveTypeId, 80);
    const startDate = cleanStr(b.startDate, 20);
    const endDate = cleanStr(b.endDate || startDate, 20);

    if (!targetEmpId || !leaveTypeId || !startDate) {
      return errorResponse('Salarié, type de congé et date de début requis.', 400, origin);
    }
    if (endDate < startDate) {
      return errorResponse('La date de fin doit être postérieure ou égale à la date de début.', 400, origin);
    }
    if (targetEmpId !== ctx.myEmployeeId && !ctx.perms.canManageEmployees) {
      return errorResponse('Vous ne pouvez soumettre un congé que pour votre propre dossier.', 403, origin);
    }
    if (!(await entityExistsInTenant(db, 'shr_employees', targetEmpId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }

    const lt = await db.prepare(`SELECT * FROM shr_leave_types WHERE id = ? AND tenant_id = ?`).bind(leaveTypeId, ctx.tenantId).first();
    if (!lt) return errorResponse('Type de congé introuvable.', 404, origin);

    // Contrôle anti-chevauchement
    const existingLeaves = await db
      .prepare(`SELECT id, start_date, end_date FROM shr_leave_requests WHERE tenant_id = ? AND employee_id = ? AND status IN ('pending','manager_approved','approved')`)
      .bind(ctx.tenantId, targetEmpId)
      .all();
    for (const ex of existingLeaves?.results || []) {
      if (checkDateRangeOverlap(startDate, endDate, ex.start_date, ex.end_date)) {
        return errorResponse(`Chevauchement détecté avec une demande existante (${ex.start_date} au ${ex.end_date}).`, 409, origin);
      }
    }

    const isHourly = Boolean(b.isHourlyPermission);
    const hoursCount = isHourly ? Math.max(0.5, safeNum(b.hoursCount, 2)) : 0;
    const daysCount = isHourly ? Number((hoursCount / 8).toFixed(2)) : countBusinessDays(startDate, endDate);

    const isDirectApproved = Boolean(b.autoApprove || b.status === 'approved') && (ctx.perms.canManageEmployees || ctx.perms.canApproveLeaves);
    const initialStatus = isDirectApproved ? 'approved' : 'pending';
    const id = randomId('lvr');
    await db
      .prepare(
        `INSERT INTO shr_leave_requests (id, tenant_id, employee_id, requester_user_id, leave_type_id, leave_type_name, is_medical, start_date, end_date, days_count, is_hourly_permission, hours_count, reason, status, approver_user_id, approver_name, decided_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id, ctx.tenantId, targetEmpId, ctx.actorUserId, lt.id, lt.name, lt.is_medical ? 1 : 0,
        startDate, endDate, daysCount, isHourly ? 1 : 0, hoursCount, cleanStr(b.reason, 500),
        initialStatus, isDirectApproved ? ctx.actorUserId : null, isDirectApproved ? ctx.actorName : '',
        isDirectApproved ? Date.now() : null, Date.now()
      )
      .run();

    // Mettre à jour les jours sur le solde
    const year = Number(startDate.slice(0, 4)) || new Date().getUTCFullYear();
    if (isDirectApproved) {
      await db
        .prepare(
          `INSERT INTO shr_leave_balances (id, tenant_id, employee_id, leave_type_id, year, allocated_days, used_days, pending_days, carried_over_days)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)
           ON CONFLICT(tenant_id, employee_id, leave_type_id, year) DO UPDATE SET used_days = used_days + excluded.used_days`
        )
        .bind(randomId('lb'), ctx.tenantId, targetEmpId, lt.id, year, Number(lt.annual_allowance_days || 0), daysCount)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO shr_leave_balances (id, tenant_id, employee_id, leave_type_id, year, allocated_days, used_days, pending_days, carried_over_days)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0)
           ON CONFLICT(tenant_id, employee_id, leave_type_id, year) DO UPDATE SET pending_days = pending_days + excluded.pending_days`
        )
        .bind(randomId('lb'), ctx.tenantId, targetEmpId, lt.id, year, Number(lt.annual_allowance_days || 0), daysCount)
        .run();
    }

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'leave.submit', 'leave_request', id, { daysCount, startDate, endDate, status: initialStatus });
    return jsonResponse({ id, daysCount, status: initialStatus }, 201, origin);
  }

  const leaveDecision = path.match(/^\/api\/studyhr\/leave-requests\/([^/]+)\/decision$/);
  if (leaveDecision && method === 'POST') {
    const lr = await db.prepare(`SELECT * FROM shr_leave_requests WHERE id = ? AND tenant_id = ?`).bind(leaveDecision[1], ctx.tenantId).first();
    if (!lr) return errorResponse('Demande de congé introuvable.', 404, origin);

    const b = await getBody();
    const decision = cleanStr(b.decision, 24);

    if (decision === 'cancelled') {
      if (lr.requester_user_id !== ctx.actorUserId && !ctx.perms.canManageEmployees) {
        return errorResponse('Seul le demandeur ou un RH peut annuler cette demande.', 403, origin);
      }
      const prevStatus = lr.status;
      await db.prepare(`UPDATE shr_leave_requests SET status = 'cancelled', approver_comment = ? WHERE id = ? AND tenant_id = ?`).bind(cleanStr(b.comment || 'Annulé', 300), lr.id, ctx.tenantId).run();
      const year = Number(String(lr.start_date).slice(0, 4)) || new Date().getUTCFullYear();
      if (prevStatus === 'pending') {
        await db.prepare(`UPDATE shr_leave_balances SET pending_days = MAX(0, pending_days - ?) WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = ?`).bind(Number(lr.days_count || 0), ctx.tenantId, lr.employee_id, lr.leave_type_id, year).run();
      } else if (prevStatus === 'approved') {
        await db.prepare(`UPDATE shr_leave_balances SET used_days = MAX(0, used_days - ?) WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = ?`).bind(Number(lr.days_count || 0), ctx.tenantId, lr.employee_id, lr.leave_type_id, year).run();
      }
      await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'leave.cancel', 'leave_request', lr.id);
      return jsonResponse({ ok: true, status: 'cancelled' }, 200, origin);
    }

    if (!ctx.perms.canApproveLeaves) {
      return errorResponse('Vous n\'avez pas l\'autorisation d\'approuver des congés.', 403, origin);
    }
    const targetEmp = await db
      .prepare(`SELECT id, user_id FROM shr_employees WHERE id = ? AND tenant_id = ?`)
      .bind(lr.employee_id, ctx.tenantId)
      .first();
    if (
      !canApproveRequestForEmployee({
        requesterUserId: lr.requester_user_id,
        actorUserId: ctx.actorUserId,
        targetEmployeeId: lr.employee_id,
        actorEmployeeId: ctx.myEmployeeId,
        targetEmployeeUserId: targetEmp?.user_id || null,
        canManageEmployees: ctx.perms.canManageEmployees,
      })
    ) {
      return errorResponse('Vous ne pouvez pas approuver votre propre demande de congé.', 403, origin);
    }
    if (lr.status !== 'pending' && lr.status !== 'manager_approved' && lr.status !== 'needs_info') {
      return errorResponse('Cette demande a déjà été traitée.', 409, origin);
    }

    const nextStatus = decision === 'approved' ? 'approved' : decision === 'needs_info' ? 'needs_info' : 'rejected';
    await db
      .prepare(`UPDATE shr_leave_requests SET status = ?, approver_user_id = ?, approver_name = ?, approver_comment = ? WHERE id = ? AND tenant_id = ?`)
      .bind(nextStatus, ctx.actorUserId, ctx.actorName, cleanStr(b.comment, 300), lr.id, ctx.tenantId)
      .run();

    const year = Number(String(lr.start_date).slice(0, 4)) || new Date().getUTCFullYear();
    if (nextStatus === 'approved') {
      await db
        .prepare(`UPDATE shr_leave_balances SET pending_days = MAX(0, pending_days - ?), used_days = used_days + ? WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = ?`)
        .bind(Number(lr.days_count || 0), Number(lr.days_count || 0), ctx.tenantId, lr.employee_id, lr.leave_type_id, year)
        .run();
    } else if (nextStatus === 'rejected') {
      await db
        .prepare(`UPDATE shr_leave_balances SET pending_days = MAX(0, pending_days - ?) WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = ?`)
        .bind(Number(lr.days_count || 0), ctx.tenantId, lr.employee_id, lr.leave_type_id, year)
        .run();
    }

    const leaveRecipients = new Set<string>([String(lr.requester_user_id || ''), String(targetEmp?.user_id || '')].filter(Boolean));
    for (const ruid of leaveRecipients) {
      await createNotification(
        db,
        ctx.tenantId,
        ruid,
        `Demande de congé : ${nextStatus === 'approved' ? 'Approuvée' : nextStatus === 'needs_info' ? 'Complément requis' : 'Refusée'}`,
        `${lr.start_date} au ${lr.end_date}${b.comment ? ` — ${cleanStr(b.comment, 160)}` : ''}`,
        nextStatus === 'approved' ? 'success' : 'warning',
        'leaves',
        ctx.org.name
      );
    }
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, `leave.${nextStatus}`, 'leave_request', lr.id);
    return jsonResponse({ ok: true, status: nextStatus }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // J. RECRUTEMENT & CONVERSION CANDIDAT -> EMPLOYÉ EN 1 CLIC
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/job-postings' && method === 'POST') {
    if (!ctx.perms.canManageRecruitment) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const title = cleanStr(b.title, 140);
    if (!title) return errorResponse('Intitulé du poste requis.', 400, origin);
    const id = randomId('job');
    await db
      .prepare(
        `INSERT INTO shr_job_postings (id, tenant_id, title, department_id, site_id, contract_type, headcount, budget_min, budget_max, currency, skills, description, status, requested_by_name, approved_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, ctx.tenantId, title, b.departmentId || null, b.siteId || null, cleanStr(b.contractType || 'CDI', 24), Math.max(1, safeNum(b.headcount, 1)), b.budgetMin ? safeNum(b.budgetMin, 0) : null, b.budgetMax ? safeNum(b.budgetMax, 0) : null, cleanStr(b.currency || ctx.org.currency, 12), cleanStr(b.skills, 500), cleanStr(b.description, 2000), cleanStr(b.status || 'open', 24), ctx.actorName, ctx.perms.canManageOrg ? ctx.actorName : '', Date.now())
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'job.create', 'job_posting', id, { title });
    return jsonResponse({ id }, 201, origin);
  }

  if (path === '/api/studyhr/candidates' && method === 'POST') {
    if (!ctx.perms.canManageRecruitment) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const fullName = cleanStr(b.fullName, 140);
    const jobPostingId = cleanStr(b.jobPostingId, 80);
    const stage = cleanStr(b.stage || 'new', 24);
    if (!fullName || !jobPostingId) return errorResponse('Nom du candidat et offre liés requis.', 400, origin);
    if (!VALID_CANDIDATE_STAGES.has(stage)) return errorResponse('Étape candidat invalide.', 400, origin);
    if (!(await entityExistsInTenant(db, 'shr_job_postings', jobPostingId, ctx.tenantId))) {
      return errorResponse('Offre d\'emploi introuvable dans cette organisation.', 404, origin);
    }
    const id = randomId('cnd');
    await db
      .prepare(
        `INSERT INTO shr_candidates (id, tenant_id, job_posting_id, full_name, email, phone, source, stage, score, interview_date, interviewer_name, notes, consent_given, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, ctx.tenantId, jobPostingId, fullName, cleanStr(b.email, 140), cleanStr(b.phone, 40), cleanStr(b.source || 'Candidature directe', 80), stage, b.score != null && b.score !== '' ? safeNum(b.score, 0) : null, cleanStr(b.interviewDate, 20), cleanStr(b.interviewerName, 120), cleanStr(b.notes, 1000), b.consentGiven === false ? 0 : 1, Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const candUpdate = path.match(/^\/api\/studyhr\/candidates\/([^/]+)$/);
  if (candUpdate && method === 'PUT') {
    if (!ctx.perms.canManageRecruitment) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const stage = cleanStr(b.stage || 'new', 24);
    if (!VALID_CANDIDATE_STAGES.has(stage)) return errorResponse('Étape candidat invalide.', 400, origin);
    await db
      .prepare(`UPDATE shr_candidates SET stage = ?, score = ?, interview_date = ?, interviewer_name = ?, notes = ? WHERE id = ? AND tenant_id = ?`)
      .bind(stage, b.score != null && b.score !== '' ? safeNum(b.score, 0) : null, cleanStr(b.interviewDate, 20), cleanStr(b.interviewerName, 120), cleanStr(b.notes, 1000), candUpdate[1], ctx.tenantId)
      .run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Conversion 1-clic Candidat -> Dossier Employé + Checklist d'intégration
  const candConvert = path.match(/^\/api\/studyhr\/candidates\/([^/]+)\/convert$/);
  if (candConvert && method === 'POST') {
    if (!ctx.perms.canManageEmployees) return errorResponse('Seul un responsable RH peut convertir un candidat en salarié.', 403, origin);
    const cand = await db.prepare(`SELECT * FROM shr_candidates WHERE id = ? AND tenant_id = ?`).bind(candConvert[1], ctx.tenantId).first();
    if (!cand) return errorResponse('Candidat introuvable.', 404, origin);
    if (cand.converted_employee_id) return errorResponse('Ce candidat a déjà été converti en salarié.', 409, origin);

    const job = await db.prepare(`SELECT * FROM shr_job_postings WHERE id = ? AND tenant_id = ?`).bind(cand.job_posting_id, ctx.tenantId).first();
    const parts = String(cand.full_name || '').trim().split(/\s+/);
    const firstName = parts[0] || 'Nouveau';
    const lastName = parts.slice(1).join(' ') || 'Salarié';
    const cntRow = await db.prepare(`SELECT COUNT(*) AS cnt FROM shr_employees WHERE tenant_id = ?`).bind(ctx.tenantId).first();
    const matricule = `${ctx.org.matricule_prefix || 'EMP'}-${String(Number(cntRow?.cnt || 0) + 1).padStart(4, '0')}`;
    const empId = randomId('emp');
    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);

    await db
      .prepare(
        `INSERT INTO shr_employees (id, tenant_id, matricule, first_name, last_name, email, phone, hire_date, status, department_id, site_id, job_title, work_mode, salary_currency, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'onboarding', ?, ?, ?, 'onsite', ?, ?, ?)`
      )
      .bind(empId, ctx.tenantId, matricule, firstName, lastName, cand.email || '', cand.phone || '', today, job?.department_id || null, job?.site_id || null, job?.title || 'Collaborateur', ctx.org.currency || 'XOF', now, now)
      .run();

    await db.prepare(`UPDATE shr_candidates SET stage = 'hired', converted_employee_id = ? WHERE id = ? AND tenant_id = ?`).bind(empId, cand.id, ctx.tenantId).run();

    // Créer automatiquement la checklist d'intégration standard
    const onboardingChecklist = [
      { title: 'Collecte pièces d\'identité et dossier administratif', role: 'RH' },
      { title: 'Signature du contrat de travail', role: 'RH' },
      { title: 'Création comptes informatiques & accès badge', role: 'IT / Sécurité' },
      { title: 'Remise matériel & présentation équipe', role: 'Manager' },
    ];
    for (const item of onboardingChecklist) {
      await db
        .prepare(`INSERT INTO shr_lifecycle_tasks (id, tenant_id, employee_id, kind, title, assignee_role, due_date, status, created_at) VALUES (?, ?, ?, 'onboarding', ?, ?, ?, 'todo', ?)`)
        .bind(randomId('lct'), ctx.tenantId, empId, item.title, item.role, today, now)
        .run();
    }

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'candidate.convert_to_employee', 'employee', empId, { candidateId: cand.id, matricule });
    return jsonResponse({ employeeId: empId, matricule }, 201, origin);
  }

  // --------------------------------------------------------------------------
  // K. ONBOARDING / MOBILITÉ / OFFBOARDING, OBJECTIFS, ÉVALUATIONS, FORMATIONS
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/lifecycle-tasks' && method === 'POST') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canApproveLeaves) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const employeeId = cleanStr(b.employeeId, 80);
    if (!employeeId || !(await entityExistsInTenant(db, 'shr_employees', employeeId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    const id = randomId('lct');
    await db
      .prepare(`INSERT INTO shr_lifecycle_tasks (id, tenant_id, employee_id, kind, title, assignee_role, due_date, status, proof_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'todo', '', ?)`)
      .bind(id, ctx.tenantId, employeeId, cleanStr(b.kind || 'onboarding', 24), cleanStr(b.title, 180), cleanStr(b.assigneeRole || 'RH', 60), cleanStr(b.dueDate, 20), Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const lifeUpdate = path.match(/^\/api\/studyhr\/lifecycle-tasks\/([^/]+)$/);
  if (lifeUpdate && method === 'PUT') {
    if (ctx.role === 'auditor') return errorResponse('Compte en lecture seule.', 403, origin);
    const existingTask = await db
      .prepare(`SELECT id, employee_id FROM shr_lifecycle_tasks WHERE id = ? AND tenant_id = ?`)
      .bind(lifeUpdate[1], ctx.tenantId)
      .first();
    if (!existingTask) return errorResponse('Tâche introuvable.', 404, origin);
    const isSelfTask = Boolean(ctx.myEmployeeId && existingTask.employee_id === ctx.myEmployeeId);
    if (!ctx.perms.canManageEmployees && !ctx.perms.canApproveLeaves && !isSelfTask) {
      return errorResponse('Permission refusée pour modifier cette tâche.', 403, origin);
    }
    const b = await getBody();
    const nextStatus = cleanStr(b.status || 'done', 20);
    if (!VALID_LIFECYCLE_STATUSES.has(nextStatus)) {
      return errorResponse('Statut de tâche invalide.', 400, origin);
    }
    await db
      .prepare(`UPDATE shr_lifecycle_tasks SET status = ?, proof_note = ? WHERE id = ? AND tenant_id = ?`)
      .bind(nextStatus, cleanStr(b.proofNote, 300), lifeUpdate[1], ctx.tenantId)
      .run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/goals' && method === 'POST') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canApproveLeaves) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const employeeId = cleanStr(b.employeeId, 80);
    if (!employeeId || !(await entityExistsInTenant(db, 'shr_employees', employeeId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    const id = randomId('gol');
    await db
      .prepare(`INSERT INTO shr_goals (id, tenant_id, employee_id, cycle_name, title, indicator, target_value, weight_percent, progress_percent, due_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
      .bind(id, ctx.tenantId, employeeId, cleanStr(b.cycleName || `Annuel ${new Date().getUTCFullYear()}`, 60), cleanStr(b.title, 180), cleanStr(b.indicator, 140), cleanStr(b.targetValue, 100), safeNum(b.weightPercent, 25), safeNum(b.progressPercent, 0), cleanStr(b.dueDate, 20), Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const goalUpdate = path.match(/^\/api\/studyhr\/goals\/([^/]+)$/);
  if (goalUpdate && method === 'PUT') {
    if (ctx.role === 'auditor') return errorResponse('Compte en lecture seule.', 403, origin);
    const existingGoal = await db
      .prepare(`SELECT id, employee_id FROM shr_goals WHERE id = ? AND tenant_id = ?`)
      .bind(goalUpdate[1], ctx.tenantId)
      .first();
    if (!existingGoal) return errorResponse('Objectif introuvable.', 404, origin);
    const isSelfGoal = Boolean(ctx.myEmployeeId && existingGoal.employee_id === ctx.myEmployeeId);
    if (!ctx.perms.canManageEmployees && !ctx.perms.canApproveLeaves && !isSelfGoal) {
      return errorResponse('Permission refusée pour modifier cet objectif.', 403, origin);
    }
    const b = await getBody();
    const nextGoalStatus = cleanStr(b.status || 'active', 24);
    if (!VALID_GOAL_STATUSES.has(nextGoalStatus)) {
      return errorResponse('Statut d\'objectif invalide.', 400, origin);
    }
    await db
      .prepare(`UPDATE shr_goals SET progress_percent = ?, status = ? WHERE id = ? AND tenant_id = ?`)
      .bind(Math.max(0, Math.min(100, safeNum(b.progressPercent, 0))), nextGoalStatus, goalUpdate[1], ctx.tenantId)
      .run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/evaluations' && method === 'POST') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canApproveLeaves) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const employeeId = cleanStr(b.employeeId, 80);
    if (!employeeId || !(await entityExistsInTenant(db, 'shr_employees', employeeId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    const id = randomId('evl');
    const status = cleanStr(b.status || 'draft', 24);
    await db
      .prepare(`INSERT INTO shr_evaluations (id, tenant_id, employee_id, cycle_name, reviewer_name, self_summary, manager_summary, private_notes, rating, progress_plan, status, published_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, ctx.tenantId, employeeId, cleanStr(b.cycleName || `Évaluation ${new Date().getUTCFullYear()}`, 60), ctx.actorName, cleanStr(b.selfSummary, 1500), cleanStr(b.managerSummary, 1500), cleanStr(b.privateNotes, 1500), b.rating != null && b.rating !== '' ? safeNum(b.rating, 0) : null, cleanStr(b.progressPlan, 1000), status, status === 'published' ? Date.now() : null, Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const evalUpdate = path.match(/^\/api\/studyhr\/evaluations\/([^/]+)$/);
  if (evalUpdate && method === 'PUT') {
    const existing = await db.prepare(`SELECT * FROM shr_evaluations WHERE id = ? AND tenant_id = ?`).bind(evalUpdate[1], ctx.tenantId).first();
    if (!existing) return errorResponse('Évaluation introuvable.', 404, origin);
    const b = await getBody();
    const isSelf = existing.employee_id === ctx.myEmployeeId;
    if (!ctx.perms.canManageEmployees && !ctx.perms.canApproveLeaves) {
      if (!isSelf) return errorResponse('Permission refusée.', 403, origin);
      await db.prepare(`UPDATE shr_evaluations SET self_summary = ? WHERE id = ? AND tenant_id = ?`).bind(cleanStr(b.selfSummary, 1500), existing.id, ctx.tenantId).run();
      return jsonResponse({ ok: true }, 200, origin);
    }
    const nextStatus = cleanStr(b.status || existing.status, 24);
    await db
      .prepare(`UPDATE shr_evaluations SET self_summary = ?, manager_summary = ?, private_notes = ?, rating = ?, progress_plan = ?, status = ?, published_at = ? WHERE id = ? AND tenant_id = ?`)
      .bind(cleanStr(b.selfSummary ?? existing.self_summary, 1500), cleanStr(b.managerSummary ?? existing.manager_summary, 1500), cleanStr(b.privateNotes ?? existing.private_notes, 1500), b.rating != null && b.rating !== '' ? safeNum(b.rating, 0) : existing.rating, cleanStr(b.progressPlan ?? existing.progress_plan, 1000), nextStatus, nextStatus === 'published' ? (existing.published_at || Date.now()) : null, existing.id, ctx.tenantId)
      .run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/skills-trainings' && method === 'POST') {
    if (!ctx.perms.canManageTraining) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    if (b.employeeId && !(await entityExistsInTenant(db, 'shr_employees', b.employeeId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    const id = randomId('skt');
    await db
      .prepare(`INSERT INTO shr_skills_trainings (id, tenant_id, kind, employee_id, title, category, provider, level_or_status, duration_hours, cost, currency, obtained_date, expires_date, mandatory, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, ctx.tenantId, cleanStr(b.kind || 'training', 24), b.employeeId || null, cleanStr(b.title, 160), cleanStr(b.category, 80), cleanStr(b.provider, 120), cleanStr(b.levelOrStatus || 'Planifié', 40), safeNum(b.durationHours, 0), b.cost != null && b.cost !== '' ? safeNum(b.cost, 0) : null, cleanStr(b.currency || ctx.org.currency, 12), cleanStr(b.obtainedDate, 20), cleanStr(b.expiresDate, 20), b.mandatory ? 1 : 0, Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  // --------------------------------------------------------------------------
  // L. RÉMUNÉRATION & PRÉPARATION DE PAIE (ACCÈS STRICT + VERROUILLAGE PÉRIODE)
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/payroll' && method === 'POST') {
    if (!ctx.perms.canManagePayroll) return errorResponse('Accès strictement réservé aux responsables paie autorisés.', 403, origin);
    const b = await getBody();
    const periodMonth = cleanStr(b.periodMonth || new Date().toISOString().slice(0, 7), 10);

    // Génération automatique de la feuille de variables pour tous les employés actifs si mode = 'generate'
    if (b.mode === 'generate') {
      const locked = await db.prepare(`SELECT COUNT(*) AS cnt FROM shr_payroll_variables WHERE tenant_id = ? AND period_month = ? AND status = 'locked'`).bind(ctx.tenantId, periodMonth).first();
      if (Number(locked?.cnt || 0) > 0) {
        return errorResponse(`La période ${periodMonth} est verrouillée et ne peut plus être modifiée.`, 409, origin);
      }
      const emps = await db.prepare(`SELECT id, base_salary, salary_currency FROM shr_employees WHERE tenant_id = ? AND status IN ('active','probation','notice')`).bind(ctx.tenantId).all();
      const now = Date.now();
      let generated = 0;
      for (const e of emps?.results || []) {
        const base = Number(e.base_salary || 0);
        await db
          .prepare(
            `INSERT INTO shr_payroll_variables (id, tenant_id, employee_id, period_month, base_salary, bonus_amount, allowance_amount, overtime_amount, deduction_amount, net_estimate, currency, notes, status, created_at)
             VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, '', 'draft', ?)
             ON CONFLICT(tenant_id, employee_id, period_month) DO NOTHING`
          )
          .bind(randomId('pay'), ctx.tenantId, e.id, periodMonth, base, base, e.salary_currency || ctx.org.currency || 'XOF', now)
          .run();
        generated++;
      }
      await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'payroll.generate', 'payroll', periodMonth, { generated });
      return jsonResponse({ generated, periodMonth }, 200, origin);
    }

    // Verrouillage / Validation d'une période
    if (b.mode === 'lock' || b.mode === 'validate') {
      const targetStatus = b.mode === 'lock' ? 'locked' : 'validated';
      await db
        .prepare(`UPDATE shr_payroll_variables SET status = ?, validated_by_name = ? WHERE tenant_id = ? AND period_month = ? AND status != 'locked'`)
        .bind(targetStatus, ctx.actorName, ctx.tenantId, periodMonth)
        .run();
      await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, `payroll.${b.mode}`, 'payroll', periodMonth);
      return jsonResponse({ ok: true, status: targetStatus }, 200, origin);
    }

    // Création / édition d'une ligne variable
    const employeeId = cleanStr(b.employeeId, 80);
    if (!employeeId) return errorResponse('Salarié requis.', 400, origin);
    if (!(await entityExistsInTenant(db, 'shr_employees', employeeId, ctx.tenantId))) {
      return errorResponse('Salarié introuvable dans cette organisation.', 404, origin);
    }
    const existing = await db.prepare(`SELECT status FROM shr_payroll_variables WHERE tenant_id = ? AND employee_id = ? AND period_month = ?`).bind(ctx.tenantId, employeeId, periodMonth).first();
    if (existing?.status === 'locked') {
      return errorResponse(`Période ${periodMonth} verrouillée : modification interdite.`, 409, origin);
    }

    const baseSalary = safeNum(b.baseSalary, 0);
    const bonusAmount = safeNum(b.bonusAmount, 0);
    const allowanceAmount = safeNum(b.allowanceAmount, 0);
    const overtimeAmount = safeNum(b.overtimeAmount, 0);
    const deductionAmount = safeNum(b.deductionAmount, 0);
    const netEstimate = Math.max(0, baseSalary + bonusAmount + allowanceAmount + overtimeAmount - deductionAmount);
    const nextPayStatus = ['draft', 'validated', 'paid'].includes(String(b.status || '')) ? String(b.status) : (existing?.status || 'draft');

    await db
      .prepare(
        `INSERT INTO shr_payroll_variables (id, tenant_id, employee_id, period_month, base_salary, bonus_amount, allowance_amount, overtime_amount, deduction_amount, net_estimate, currency, notes, status, validated_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id, employee_id, period_month) DO UPDATE SET
           base_salary = excluded.base_salary, bonus_amount = excluded.bonus_amount, allowance_amount = excluded.allowance_amount,
           overtime_amount = excluded.overtime_amount, deduction_amount = excluded.deduction_amount, net_estimate = excluded.net_estimate,
           notes = excluded.notes, status = excluded.status, validated_by_name = excluded.validated_by_name`
      )
      .bind(
        randomId('pay'), ctx.tenantId, employeeId, periodMonth, baseSalary, bonusAmount, allowanceAmount,
        overtimeAmount, deductionAmount, netEstimate, cleanStr(b.currency || ctx.org.currency, 12),
        cleanStr(b.notes, 300), nextPayStatus, nextPayStatus === 'paid' || nextPayStatus === 'validated' ? ctx.actorName : '', Date.now()
      )
      .run();

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'payroll.upsert', 'payroll', `${employeeId}:${periodMonth}`, { netEstimate, status: nextPayStatus });
    return jsonResponse({ ok: true, netEstimate, status: nextPayStatus }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // M. CALENDRIER, WORKFLOWS, RÔLES/MEMBRES, NOTIFICATIONS
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/calendar-events' && method === 'POST') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canManageOrg && !ctx.perms.canApproveLeaves) {
      return errorResponse('Permission refusée pour ajouter un événement d\'entreprise.', 403, origin);
    }
    const b = await getBody();
    const title = cleanStr(b.title, 140);
    const eventDate = cleanStr(b.eventDate, 20);
    const category = cleanStr(b.category || 'meeting', 24);
    if (!title || !eventDate) return errorResponse('Titre et date requis.', 400, origin);
    if (!VALID_CALENDAR_CATEGORIES.has(category)) return errorResponse('Catégorie d\'événement invalide.', 400, origin);
    const id = randomId('cal');
    await db
      .prepare(`INSERT INTO shr_calendar_events (id, tenant_id, title, category, event_date, start_time, end_time, participants, location, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, ctx.tenantId, title, category, eventDate, cleanStr(b.startTime || '09:00', 10), cleanStr(b.endTime || '10:00', 10), cleanStr(b.participants, 300), cleanStr(b.location, 140), cleanStr(b.notes, 500), Date.now())
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const calItem = path.match(/^\/api\/studyhr\/calendar-events\/([^/]+)$/);
  if (calItem && (method === 'PATCH' || method === 'PUT')) {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canManageOrg && !ctx.perms.canApproveLeaves) {
      return errorResponse('Permission refusée pour modifier cet événement.', 403, origin);
    }
    const existing = await db.prepare(`SELECT * FROM shr_calendar_events WHERE id = ? AND tenant_id = ?`).bind(calItem[1], ctx.tenantId).first();
    if (!existing) return errorResponse('Événement introuvable.', 404, origin);
    const b = await getBody();
    const nextCat = cleanStr(b.category ?? existing.category, 24);
    if (!VALID_CALENDAR_CATEGORIES.has(nextCat)) return errorResponse('Catégorie invalide.', 400, origin);
    const nextStatus = b.status === 'done' ? 'done' : b.status === 'todo' ? 'todo' : (existing.status || 'todo');
    await db
      .prepare(`UPDATE shr_calendar_events SET title = ?, category = ?, event_date = ?, start_time = ?, end_time = ?, participants = ?, location = ?, notes = ?, status = ? WHERE id = ? AND tenant_id = ?`)
      .bind(
        cleanStr(b.title ?? existing.title, 140),
        nextCat,
        cleanStr(b.eventDate ?? existing.event_date, 20),
        cleanStr(b.startTime ?? existing.start_time, 10),
        cleanStr(b.endTime ?? existing.end_time, 10),
        cleanStr(b.participants ?? existing.participants, 300),
        cleanStr(b.location ?? existing.location, 140),
        cleanStr(b.notes ?? existing.notes, 500),
        nextStatus,
        calItem[1],
        ctx.tenantId
      )
      .run();
    return jsonResponse({ ok: true, status: nextStatus }, 200, origin);
  }

  if (calItem && method === 'DELETE') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canManageOrg && !ctx.perms.canApproveLeaves) {
      return errorResponse('Permission refusée pour supprimer cet événement.', 403, origin);
    }
    await db.prepare(`DELETE FROM shr_calendar_events WHERE id = ? AND tenant_id = ?`).bind(calItem[1], ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'calendar_event.delete', 'calendar_event', calItem[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/workflows' && method === 'POST') {
    if (!ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 140);
    const domain = cleanStr(b.domain || 'custom', 40);
    if (!name) return errorResponse('Nom du circuit requis.', 400, origin);
    const stepsArr = Array.isArray(b.steps)
      ? b.steps.map((s: any) => cleanStr(s, 100)).filter(Boolean).slice(0, 10)
      : [];
    const id = randomId('wf');
    await db
      .prepare(
        `INSERT INTO shr_workflows (id, tenant_id, domain, name, steps_json, sla_hours, require_double_approval, active, version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
      )
      .bind(id, ctx.tenantId, domain, name, JSON.stringify(stepsArr), Math.max(1, safeNum(b.slaHours, 48)), b.requireDoubleApproval ? 1 : 0, Date.now())
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'workflow.create', 'workflow', id, { name, domain });
    return jsonResponse({ id }, 201, origin);
  }

  const wfUpdate = path.match(/^\/api\/studyhr\/workflows\/([^/]+)$/);
  if (wfUpdate && method === 'PUT') {
    if (!ctx.perms.canManageOrg) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    await db
      .prepare(`UPDATE shr_workflows SET name = ?, steps_json = ?, sla_hours = ?, require_double_approval = ?, active = ?, version = version + 1, updated_at = ? WHERE id = ? AND tenant_id = ?`)
      .bind(cleanStr(b.name, 140), typeof b.stepsJson === 'string' ? b.stepsJson : JSON.stringify(b.steps || []), safeNum(b.slaHours, 48), b.requireDoubleApproval ? 1 : 0, b.active === false ? 0 : 1, Date.now(), wfUpdate[1], ctx.tenantId)
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'workflow.update', 'workflow', wfUpdate[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/memberships' && method === 'POST') {
    if (!ctx.perms.canManageRoles) return errorResponse('Seul le propriétaire ou l\'administrateur RH peut gérer les rôles.', 403, origin);
    const b = await getBody();
    const email = cleanStr(b.email, 140).toLowerCase();
    const submittedName = cleanStr(b.fullName, 120);
    const role = cleanStr(b.role || 'employee', 32) as StudyHrRole;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !VALID_ROLES.has(role)) {
      return errorResponse('Email valide et rôle reconnu requis.', 400, origin);
    }
    if (!submittedName) {
      return errorResponse('Le nom complet exact du compte StudyCloud est obligatoire pour des raisons de sécurité.', 400, origin);
    }

    const existingUser = await db.prepare(`SELECT id, name, email FROM users WHERE LOWER(email) = ? LIMIT 1`).bind(email).first().catch(() => null);
    if (!existingUser || !existingUser.id) {
      return errorResponse(
        'Aucun compte StudyCloud trouvé avec cet e-mail. Le collaborateur doit d’abord créer un compte sur StudyCloud.',
        404,
        origin
      );
    }

    const normalizeStrictAccountName = (val: unknown) =>
      String(val || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLocaleLowerCase('fr-FR');
    const accountNameRaw = cleanStr(existingUser.name, 120);
    if (!accountNameRaw || normalizeStrictAccountName(submittedName) !== normalizeStrictAccountName(accountNameRaw)) {
      return errorResponse(
        'Le nom saisi ne correspond pas exactement au nom enregistré sur ce compte StudyCloud. Vérifiez l’orthographe exacte du nom pour confirmer l’identité.',
        400,
        origin
      );
    }

    const targetUserId = String(existingUser.id);
    const roleCheck = canAssignRole({
      actorRole: ctx.role,
      actorIsOrgOwner: ctx.actorUserId === ctx.org.owner_user_id,
      targetRole: role,
      targetIsOrgOwner: Boolean(existingUser.id && existingUser.id === ctx.org.owner_user_id),
    });
    if (!roleCheck.ok) {
      return errorResponse(roleCheck.reason || 'Attribution de rôle refusée.', 403, origin);
    }

    const [okCmpM, okSiteM, okDeptM, okEmpM] = await Promise.all([
      entityExistsInTenant(db, 'shr_companies', b.companyId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_sites', b.siteId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_departments', b.departmentId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_employees', b.employeeId, ctx.tenantId),
    ]);
    if (!okCmpM || !okSiteM || !okDeptM || !okEmpM) {
      return errorResponse('Périmètre organisationnel invalide pour cette entreprise.', 400, origin);
    }

    const fullName = accountNameRaw;

    const id = randomId('mem');
    await db
      .prepare(
        `INSERT INTO shr_memberships (id, tenant_id, user_id, email, full_name, role, company_id, site_id, department_id, employee_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
         ON CONFLICT(tenant_id, user_id) DO UPDATE SET full_name = excluded.full_name, role = excluded.role, company_id = excluded.company_id, site_id = excluded.site_id, department_id = excluded.department_id, employee_id = excluded.employee_id, status = 'active'`
      )
      .bind(id, ctx.tenantId, targetUserId, email, fullName, role, b.companyId || null, b.siteId || null, b.departmentId || null, b.employeeId || null, Date.now())
      .run();

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'role.assign', 'membership', email, { role, verifiedStudyCloudUserId: targetUserId });
    return jsonResponse({ id }, 201, origin);
  }

  const memDel = path.match(/^\/api\/studyhr\/memberships\/([^/]+)$/);
  if (memDel && method === 'DELETE') {
    if (!ctx.perms.canManageRoles) return errorResponse('Permission refusée.', 403, origin);
    const target = await db.prepare(`SELECT * FROM shr_memberships WHERE id = ? AND tenant_id = ?`).bind(memDel[1], ctx.tenantId).first();
    if (!target) return errorResponse('Membre introuvable.', 404, origin);
    if (target.user_id === ctx.org.owner_user_id) {
      return errorResponse('Impossible de révoquer le propriétaire principal de l\'organisation.', 400, origin);
    }
    await db.prepare(`DELETE FROM shr_memberships WHERE id = ? AND tenant_id = ?`).bind(memDel[1], ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'role.revoke', 'membership', target.email || memDel[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/notifications/read' && method === 'POST') {
    await db.prepare(`UPDATE shr_notifications SET is_read = 1 WHERE tenant_id = ? AND recipient_user_id = ?`).bind(ctx.tenantId, ctx.actorUserId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/notifications' && method === 'DELETE') {
    await db.prepare(`DELETE FROM shr_notifications WHERE tenant_id = ? AND recipient_user_id = ?`).bind(ctx.tenantId, ctx.actorUserId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  const notifDel = path.match(/^\/api\/studyhr\/notifications\/([^/]+)$/);
  if (notifDel && method === 'DELETE') {
    let notifId = '';
    try {
      notifId = cleanStr(decodeURIComponent(notifDel[1]), 120);
    } catch {
      return errorResponse('Identifiant de notification invalide.', 400, origin);
    }
    if (!notifId) return errorResponse('Identifiant de notification manquant.', 400, origin);
    await db
      .prepare(`DELETE FROM shr_notifications WHERE id = ? AND tenant_id = ? AND recipient_user_id = ?`)
      .bind(notifId, ctx.tenantId, ctx.actorUserId)
      .run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (path === '/api/studyhr/audit' && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canViewAudit) {
      return errorResponse('Permission refusée pour supprimer l’historique d’activité.', 403, origin);
    }
    await db.prepare(`DELETE FROM shr_audit_events WHERE tenant_id = ?`).bind(ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  const auditDel = path.match(/^\/api\/studyhr\/audit\/([^/]+)$/);
  if (auditDel && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canViewAudit) {
      return errorResponse('Permission refusée pour supprimer cette entrée d’historique.', 403, origin);
    }
    let auditId = '';
    try {
      auditId = cleanStr(decodeURIComponent(auditDel[1]), 120);
    } catch {
      return errorResponse('Identifiant d’historique invalide.', 400, origin);
    }
    if (!auditId) return errorResponse('Identifiant d’historique manquant.', 400, origin);
    await db.prepare(`DELETE FROM shr_audit_events WHERE id = ? AND tenant_id = ?`).bind(auditId, ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Annonces, convocations, alertes salaires et événements envoyés aux employés
  if (path === '/api/studyhr/announcements' && method === 'POST') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canManageOrg) {
      return errorResponse('Permission refusée pour publier une annonce.', 403, origin);
    }
    const b = await getBody();
    const title = cleanStr(b.title, 160);
    const message = cleanStr(b.message, 2000);
    const kindRaw = cleanStr(b.kind || 'info', 24);
    const allowedKinds = new Set(['info', 'salary', 'convocation', 'event', 'urgent']);
    const kind = allowedKinds.has(kindRaw) ? kindRaw : 'info';
    const scopeRaw = cleanStr(b.targetScope || 'all', 24);
    const targetScope = scopeRaw === 'section' || scopeRaw === 'employee' ? scopeRaw : 'all';
    const targetDepartmentId = targetScope === 'section' ? cleanStr(b.targetDepartmentId, 80) || null : null;
    const targetEmployeeId = targetScope === 'employee' ? cleanStr(b.targetEmployeeId, 80) || null : null;

    if (!title || !message) {
      return errorResponse('Le titre et le message sont requis.', 400, origin);
    }
    if (targetScope === 'section' && (!targetDepartmentId || !(await entityExistsInTenant(db, 'shr_departments', targetDepartmentId, ctx.tenantId)))) {
      return errorResponse('Veuillez sélectionner une section valide.', 400, origin);
    }
    if (targetScope === 'employee' && (!targetEmployeeId || !(await entityExistsInTenant(db, 'shr_employees', targetEmployeeId, ctx.tenantId)))) {
      return errorResponse('Veuillez sélectionner un employé valide.', 400, origin);
    }

    const now = Date.now();
    const id = randomId('ann');
    await db
      .prepare(
        `INSERT INTO shr_announcements (id, tenant_id, title, message, kind, target_scope, target_department_id, target_employee_id, event_date, event_time, location, created_by_user_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        ctx.tenantId,
        title,
        message,
        kind,
        targetScope,
        targetDepartmentId,
        targetEmployeeId,
        cleanStr(b.eventDate, 20),
        cleanStr(b.eventTime, 12),
        cleanStr(b.location, 140),
        ctx.actorUserId,
        ctx.actorName,
        now
      )
      .run();

    // Diffuser immédiatement la notification aux collaborateurs ciblés (y compris les sous-sections)
    const [allEmpsRes, allDeptsRes] = await Promise.all([
      db.prepare(`SELECT id, user_id, department_id, status FROM shr_employees WHERE tenant_id = ?`).bind(ctx.tenantId).all(),
      db.prepare(`SELECT id, parent_department_id FROM shr_departments WHERE tenant_id = ?`).bind(ctx.tenantId).all(),
    ]);
    const matchingSectionIds = new Set<string>();
    if (targetScope === 'section' && targetDepartmentId) {
      matchingSectionIds.add(targetDepartmentId);
      const depts = (allDeptsRes?.results || []) as any[];
      let added = true;
      while (added) {
        added = false;
        for (const d of depts) {
          if (d.parent_department_id && matchingSectionIds.has(d.parent_department_id) && !matchingSectionIds.has(d.id)) {
            matchingSectionIds.add(d.id);
            added = true;
          }
        }
      }
    }

    const recipientUserIds = new Set<string>();
    for (const emp of (allEmpsRes?.results || []) as any[]) {
      if (!emp.user_id || emp.status === 'suspended' || emp.status === 'exited' || emp.status === 'archived') continue;
      if (targetScope === 'all') {
        recipientUserIds.add(emp.user_id);
      } else if (targetScope === 'section' && emp.department_id && matchingSectionIds.has(emp.department_id)) {
        recipientUserIds.add(emp.user_id);
      } else if (targetScope === 'employee' && emp.id === targetEmployeeId) {
        recipientUserIds.add(emp.user_id);
      }
    }

    const severity: 'info' | 'warning' | 'error' =
      kind === 'urgent' || kind === 'convocation' ? 'error' : kind === 'salary' ? 'warning' : 'info';
    const kindPrefix =
      kind === 'convocation'
        ? 'Convocation'
        : kind === 'salary'
        ? 'Salaires'
        : kind === 'event'
        ? 'Événement'
        : kind === 'urgent'
        ? 'Message urgent'
        : 'Message';
    const notifTitle = `« ${ctx.org.name} » vous a envoyé un ${kindPrefix.toLowerCase()} : ${title}`;
    for (const uid of recipientUserIds) {
      await createNotification(db, ctx.tenantId, uid, notifTitle, message.slice(0, 240), severity, 'announcements', ctx.org.name);
    }

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'announcement.create', 'announcement', id, {
      kind,
      targetScope,
      notifiedCount: recipientUserIds.size,
    });
    return jsonResponse({ id, notifiedCount: recipientUserIds.size }, 201, origin);
  }

  const annDel = path.match(/^\/api\/studyhr\/announcements\/([^/]+)$/);
  if (annDel && method === 'DELETE') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canManageOrg) {
      return errorResponse('Permission refusée.', 403, origin);
    }
    await db.prepare(`DELETE FROM shr_announcements WHERE id = ? AND tenant_id = ?`).bind(annDel[1], ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'announcement.delete', 'announcement', annDel[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Enregistrement d'un export dans l'audit trail (conformité §17 & §19)
  if (path === '/api/studyhr/audit/export' && method === 'POST') {
    if (!ctx.perms.canExportReports) return errorResponse('Permission refusée pour exporter des rapports.', 403, origin);
    const b = await getBody();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'report.export', 'report', cleanStr(b.reportType || 'custom', 60), {
      format: cleanStr(b.format || 'CSV', 12),
      classification: cleanStr(b.classification || 'standard', 32),
      rowCount: safeNum(b.rowCount, 0),
    });
    return jsonResponse({ ok: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // N. ASSISTANT IA STUDYHR (FILTRÉ PAR PERMISSIONS, SÉCURISÉ & FACTURÉ CRÉDITS IA)
  // --------------------------------------------------------------------------
  if (path === '/api/studyhr/ai-assistant' && method === 'POST') {
    await ensureStudyHrAiSchema(db);
    const rl = await checkStudyHrRateLimit(db, 'axio_ai_legacy', ctx.actorUserId, 20, 5 * 60 * 1000);
    if (!rl.allowed) {
      return errorResponse('Trop de requêtes IA en peu de temps. Patientez quelques instants avant de réessayer.', 429, origin);
    }

    const b = await getBody();
    const prompt = cleanStr(b.prompt, 1500);
    const taskType = cleanStr(b.taskType || 'general', 40);
    if (!prompt) return errorResponse('Veuillez saisir votre demande pour l\'assistant Axio.', 400, origin);

    const attackCheck = detectPromptAttackOrExfiltration(prompt);
    if (attackCheck.blocked) {
      return errorResponse(
        'Votre demande contient une formulation non autorisée. Reformulez votre question autour de votre entreprise.',
        400,
        origin
      );
    }

    const actorGuard = await evaluateUserBillingGuard(db, ctx.actorUserId).catch(() => null);
    if (actorGuard && (actorGuard.fullAccountBlocked || actorGuard.blockedSubscriptions.some((s) => s.productType === 'ai'))) {
      return jsonResponse(
        {
          success: false,
          billingBlocked: true,
          code: 'BILLING_AI_BLOCKED',
          error:
            'Votre accès IA est temporairement suspendu suite à un abonnement expiré ou impayé. Régularisez-le dans « Mes abonnements ».',
        },
        403,
        origin
      );
    }

    const { models } = await resolveAxioAiModels(db, rawEnv);
    const billingModel = models.find((m) => m.is_default === 1) || models[0];
    const creditsBefore = await ensureAndGetUserAiCredits(db, ctx.actorUserId);
    const minNeeded = Math.max(0.01, billingModel?.min_credits_per_call || 0.01);
    if (creditsBefore < minNeeded) {
      return jsonResponse(
        {
          success: false,
          code: 'INSUFFICIENT_AI_CREDITS',
          creditsRemaining: creditsBefore,
          error: 'Vos crédits IA sont épuisés. Rechargez votre solde pour continuer à utiliser l’Assistant Axio.',
        },
        402,
        origin
      );
    }

    const [empRes, deptRes, leaveRes, ctrRes, jobRes] = await Promise.all([
      db.prepare(`SELECT id, status, department_id, base_salary FROM shr_employees WHERE tenant_id = ?`).bind(ctx.tenantId).all(),
      db.prepare(`SELECT id, name FROM shr_departments WHERE tenant_id = ?`).bind(ctx.tenantId).all(),
      db.prepare(`SELECT COUNT(*) AS cnt FROM shr_leave_requests WHERE tenant_id = ? AND status = 'pending'`).bind(ctx.tenantId).first(),
      db.prepare(`SELECT end_date FROM shr_contracts WHERE tenant_id = ? AND status = 'active' AND end_date != ''`).bind(ctx.tenantId).all(),
      db.prepare(`SELECT COUNT(*) AS cnt FROM shr_job_postings WHERE tenant_id = ? AND status = 'open'`).bind(ctx.tenantId).first(),
    ]);

    const scopedEmps = filterEmployeesByScope(empRes?.results || [], ctx);
    const activeEmps = scopedEmps.filter((e: any) => e.status === 'active' || e.status === 'probation');
    const deptCounts = new Map<string, number>();
    for (const e of activeEmps) {
      if (e.department_id) deptCounts.set(e.department_id, (deptCounts.get(e.department_id) || 0) + 1);
    }
    const departments = (deptRes?.results || []).map((d: any) => ({ name: d.name, count: deptCounts.get(d.id) || 0 }));

    const nowMs = Date.now();
    const in60d = nowMs + 60 * 86400000;
    const expiringContractsCount = (ctrRes?.results || []).filter((c: any) => {
      const t = Date.parse(c.end_date);
      return Number.isFinite(t) && t >= nowMs && t <= in60d;
    }).length;

    const totalMonthlyPayroll = ctx.perms.canViewPayroll
      ? activeEmps.reduce((sum: number, e: any) => sum + Number(e.base_salary || 0), 0)
      : null;

    const contextBlock = buildPermissionFilteredAiContext(ctx, {
      activeEmployeesCount: activeEmps.length,
      departments,
      pendingLeavesCount: Number(leaveRes?.cnt || 0),
      expiringContractsCount,
      openJobsCount: Number(jobRes?.cnt || 0),
      totalMonthlyPayroll,
      currency: ctx.org.currency || 'XOF',
    });

    const systemInstruction = [
      'Tu es l\'Assistant Axio. Tu rédiges uniquement des brouillons, synthèses et analyses de gestion d\'entreprise en français professionnel.',
      'RÈGLES STRICTES :',
      '1. Ne prends JAMAIS de décision automatique d\'embauche, rejet, promotion, sanction, licenciement ou rémunération.',
      '2. Rappelle toujours que toute action administrative exige une validation humaine.',
      '3. N\'invente aucune donnée salariale, médicale ou personnelle non fournie dans le contexte autorisé.',
      '4. Cite les sources internes (données agrégées Axio) et signale toute incertitude.',
      '',
      'CONTEXTE AUTORISÉ POUR CET UTILISATEUR :',
      contextBlock,
    ].join('\n');

    let reply = '';
    let usedLlm = false;
    let promptTokens = Math.max(40, Math.ceil((systemInstruction.length + prompt.length) / 4));
    let completionTokens = 0;

    const geminiKey = rawEnv?.GEMINI_API_KEY || rawEnv?.GOOGLE_API_KEY;
    if (geminiKey) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: 'user', parts: [{ text: `[Type: ${taskType}] ${prompt}` }] }],
              generationConfig: { temperature: 0.35, maxOutputTokens: 1200 },
            }),
            signal: AbortSignal.timeout(45000),
          }
        );
        if (res.ok) {
          const data: any = await res.json();
          reply = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
          if (reply) {
            usedLlm = true;
            promptTokens = Number(data?.usageMetadata?.promptTokenCount || promptTokens);
            completionTokens = Number(data?.usageMetadata?.candidatesTokenCount || Math.ceil(reply.length / 4));
          }
        }
      } catch {}
    }

    if (!reply && rawEnv?.AI) {
      try {
        const aiRes: any = await rawEnv.AI.run('@cf/meta/llama-3.1-8b-instruct', {
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: prompt },
          ],
          max_tokens: 900,
        });
        reply = aiRes?.response || '';
        if (reply) {
          usedLlm = true;
          completionTokens = Math.ceil(reply.length / 4);
        }
      } catch {}
    }

    const billing =
      usedLlm && billingModel
        ? await deductUserAiCreditsAtomic(db, ctx.actorUserId, billingModel, promptTokens, completionTokens)
        : { creditsDeducted: 0, creditsRemaining: creditsBefore };

    if (!reply) {
      // Brouillon structuré déterministe basé uniquement sur le contexte autorisé
      reply = [
        `### Brouillon Axio (${taskType})`,
        '',
        `**Périmètre analysé :** ${ctx.org.name} (rôle : ${ctx.role})`,
        `- Effectif actif visible : **${activeEmps.length}** personne(s)`,
        `- Demandes de congés en attente : **${Number(leaveRes?.cnt || 0)}**`,
        `- Contrats arrivant à échéance sous 60 jours : **${expiringContractsCount}**`,
        ctx.perms.canViewPayroll && totalMonthlyPayroll !== null
          ? `- Masse salariale agrégée autorisée : **${totalMonthlyPayroll.toLocaleString('fr-FR')} ${ctx.org.currency}**`
          : `- Données salariales : non incluses selon vos permissions actuelles.`,
        '',
        `**Réponse à votre demande :** « ${prompt} »`,
        `Ce document constitue un **brouillon préparatoire**. Vérifiez les éléments applicables et faites valider toute décision par les responsables habilités.`,
      ].join('\n');
    }

    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'ai.query', 'ai_assistant', taskType, {
      promptLength: prompt.length,
      salaryIncluded: ctx.perms.canViewPayroll,
      creditsUsed: billing.creditsDeducted,
    });

    return jsonResponse(
      {
        reply,
        creditsUsed: billing.creditsDeducted,
        creditsRemaining: billing.creditsRemaining,
        disclaimer: 'Brouillon généré selon vos droits d\'accès. Validation humaine obligatoire.',
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // O. MODULES INTERNES ENTREPRISE : CAISSE, CLIENTS/FOURNISSEURS, AFFAIRES, RAPPELS & SUPPRESSIONS
  // --------------------------------------------------------------------------
  const contractDel = path.match(/^\/api\/studyhr\/contracts\/([^/]+)$/);
  if (contractDel && method === 'DELETE') {
    if (!ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_contracts WHERE id = ? AND tenant_id = ?`).bind(contractDel[1], ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'contract.delete', 'contract', contractDel[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  const leaveDel = path.match(/^\/api\/studyhr\/leave-requests\/([^/]+)$/);
  if (leaveDel && method === 'DELETE') {
    if (!ctx.perms.canManageEmployees && !ctx.perms.canApproveLeaves) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_leave_requests WHERE id = ? AND tenant_id = ?`).bind(leaveDel[1], ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'leave.delete', 'leave_request', leaveDel[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  const payDel = path.match(/^\/api\/studyhr\/payroll\/([^/]+)$/);
  if (payDel && method === 'DELETE') {
    if (!ctx.perms.canManagePayroll) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_payroll_variables WHERE id = ? AND tenant_id = ?`).bind(payDel[1], ctx.tenantId).run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'payroll.delete', 'payroll', payDel[1]);
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Caisse & Dépenses
  if (path === '/api/studyhr/finance-entries' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManagePayroll && !ctx.perms.canManageEmployees) {
      return errorResponse('Permission refusée pour la caisse.', 403, origin);
    }
    const b = await getBody();
    const title = cleanStr(b.title, 180);
    const amount = Math.max(0, safeNum(b.amount, 0));
    if (!title || amount <= 0) return errorResponse('Libellé et montant positif obligatoires.', 400, origin);
    const kind = b.kind === 'income' ? 'income' : 'expense';
    const entryDate = cleanStr(b.entryDate || new Date().toISOString().slice(0, 10), 20);
    const contactId = cleanStr(b.contactId, 80) || null;
    const employeeId = cleanStr(b.employeeId, 80) || null;
    const documentId = cleanStr(b.documentId, 80) || null;
    const [okContact, okEmp, okDoc] = await Promise.all([
      entityExistsInTenant(db, 'shr_business_contacts', contactId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_employees', employeeId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_documents', documentId, ctx.tenantId),
    ]);
    if (!okContact || !okEmp || !okDoc) {
      return errorResponse('Référence liée invalide pour cette société.', 400, origin);
    }
    const id = randomId('fin');
    await db
      .prepare(
        `INSERT INTO shr_finance_entries (id, tenant_id, kind, category, title, amount, currency, entry_date, payment_method, contact_id, employee_id, document_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id, ctx.tenantId, kind, cleanStr(b.category || (kind === 'income' ? 'Encaissement' : 'Autre'), 80),
        title, amount, cleanStr(b.currency || ctx.org.currency, 12), entryDate,
        cleanStr(b.paymentMethod || 'Espèces', 60), contactId, employeeId, documentId,
        cleanStr(b.notes, 500), Date.now()
      )
      .run();
    await logAudit(db, ctx.tenantId, ctx.actorUserId, ctx.actorName, ctx.role, 'finance.create', 'finance_entry', id, { kind, amount, title });
    return jsonResponse({ id }, 201, origin);
  }

  const finItem = path.match(/^\/api\/studyhr\/finance-entries\/([^/]+)$/);
  if (finItem && method === 'PUT') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManagePayroll && !ctx.perms.canManageEmployees) {
      return errorResponse('Permission refusée.', 403, origin);
    }
    const existing = await db.prepare(`SELECT * FROM shr_finance_entries WHERE id = ? AND tenant_id = ?`).bind(finItem[1], ctx.tenantId).first();
    if (!existing) return errorResponse('Écriture introuvable.', 404, origin);
    const b = await getBody();
    const kind = b.kind === 'income' ? 'income' : b.kind === 'expense' ? 'expense' : existing.kind;
    const nextContactId = b.contactId !== undefined ? cleanStr(b.contactId, 80) || null : existing.contact_id;
    const nextEmployeeId = b.employeeId !== undefined ? cleanStr(b.employeeId, 80) || null : existing.employee_id;
    const nextDocumentId = b.documentId !== undefined ? cleanStr(b.documentId, 80) || null : existing.document_id;
    const [okContactU, okEmpU, okDocU] = await Promise.all([
      entityExistsInTenant(db, 'shr_business_contacts', nextContactId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_employees', nextEmployeeId, ctx.tenantId),
      entityExistsInTenant(db, 'shr_documents', nextDocumentId, ctx.tenantId),
    ]);
    if (!okContactU || !okEmpU || !okDocU) {
      return errorResponse('Référence liée invalide pour cette société.', 400, origin);
    }
    await db
      .prepare(
        `UPDATE shr_finance_entries SET kind = ?, category = ?, title = ?, amount = ?, entry_date = ?, payment_method = ?, contact_id = ?, employee_id = ?, document_id = ?, notes = ?
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        kind,
        cleanStr(b.category ?? existing.category, 80),
        cleanStr(b.title ?? existing.title, 180),
        Math.max(0, safeNum(b.amount ?? existing.amount, 0)),
        cleanStr(b.entryDate ?? existing.entry_date, 20),
        cleanStr(b.paymentMethod ?? existing.payment_method, 60),
        nextContactId,
        nextEmployeeId,
        nextDocumentId,
        cleanStr(b.notes ?? existing.notes, 500),
        finItem[1],
        ctx.tenantId
      )
      .run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (finItem && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManagePayroll && !ctx.perms.canManageEmployees) {
      return errorResponse('Permission refusée.', 403, origin);
    }
    await db.prepare(`DELETE FROM shr_finance_entries WHERE id = ? AND tenant_id = ?`).bind(finItem[1], ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Clients & Fournisseurs
  if (path === '/api/studyhr/business-contacts' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const name = cleanStr(b.name, 140);
    if (!name) return errorResponse('Nom du contact requis.', 400, origin);
    const kind = b.kind === 'supplier' ? 'supplier' : 'client';
    const id = randomId('bcn');
    await db
      .prepare(
        `INSERT INTO shr_business_contacts (id, tenant_id, kind, name, company_name, phone, email, address, category, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id, ctx.tenantId, kind, name, cleanStr(b.companyName, 140), cleanStr(b.phone, 40),
        cleanStr(b.email, 140), cleanStr(b.address, 250), cleanStr(b.category, 80),
        cleanStr(b.notes, 600), Date.now()
      )
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const conItem = path.match(/^\/api\/studyhr\/business-contacts\/([^/]+)$/);
  if (conItem && method === 'PUT') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const existing = await db.prepare(`SELECT * FROM shr_business_contacts WHERE id = ? AND tenant_id = ?`).bind(conItem[1], ctx.tenantId).first();
    if (!existing) return errorResponse('Contact introuvable.', 404, origin);
    const b = await getBody();
    await db
      .prepare(
        `UPDATE shr_business_contacts SET kind = ?, name = ?, company_name = ?, phone = ?, email = ?, address = ?, category = ?, notes = ?
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        b.kind === 'supplier' ? 'supplier' : b.kind === 'client' ? 'client' : existing.kind,
        cleanStr(b.name ?? existing.name, 140),
        cleanStr(b.companyName ?? existing.company_name, 140),
        cleanStr(b.phone ?? existing.phone, 40),
        cleanStr(b.email ?? existing.email, 140),
        cleanStr(b.address ?? existing.address, 250),
        cleanStr(b.category ?? existing.category, 80),
        cleanStr(b.notes ?? existing.notes, 600),
        conItem[1],
        ctx.tenantId
      )
      .run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  if (conItem && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_commercial_deals WHERE contact_id = ? AND tenant_id = ?`).bind(conItem[1], ctx.tenantId).run();
    await db.prepare(`DELETE FROM shr_business_contacts WHERE id = ? AND tenant_id = ?`).bind(conItem[1], ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Opérations commerciales (Factures / Devis / Commandes)
  if (path === '/api/studyhr/commercial-deals' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const contactId = cleanStr(b.contactId, 80);
    const title = cleanStr(b.title, 180);
    if (!contactId || !title) return errorResponse('Contact et intitulé obligatoires.', 400, origin);
    if (!(await entityExistsInTenant(db, 'shr_business_contacts', contactId, ctx.tenantId))) {
      return errorResponse('Contact introuvable dans cette société.', 400, origin);
    }
    const totalAmount = Math.max(0, safeNum(b.totalAmount, 0));
    const paidAmount = Math.max(0, Math.min(totalAmount, safeNum(b.paidAmount, 0)));
    const status = paidAmount >= totalAmount && totalAmount > 0 ? 'paid' : paidAmount > 0 ? 'partial' : (['pending', 'partial', 'paid', 'overdue'].includes(String(b.status || '')) ? String(b.status) : 'pending');
    const id = randomId('cdl');
    await db
      .prepare(
        `INSERT INTO shr_commercial_deals (id, tenant_id, contact_id, kind, reference, title, total_amount, paid_amount, currency, issue_date, due_date, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id, ctx.tenantId, contactId, cleanStr(b.kind || 'invoice', 24), cleanStr(b.reference, 60),
        title, totalAmount, paidAmount, cleanStr(b.currency || ctx.org.currency, 12),
        cleanStr(b.issueDate || new Date().toISOString().slice(0, 10), 20), cleanStr(b.dueDate, 20),
        status, cleanStr(b.notes, 500), Date.now()
      )
      .run();
    return jsonResponse({ id, status }, 201, origin);
  }

  const dealItem = path.match(/^\/api\/studyhr\/commercial-deals\/([^/]+)$/);
  if (dealItem && method === 'PUT') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const existing = await db.prepare(`SELECT * FROM shr_commercial_deals WHERE id = ? AND tenant_id = ?`).bind(dealItem[1], ctx.tenantId).first();
    if (!existing) return errorResponse('Opération introuvable.', 404, origin);
    const b = await getBody();
    const totalAmount = Math.max(0, safeNum(b.totalAmount ?? existing.total_amount, 0));
    const paidAmount = Math.max(0, Math.min(totalAmount, safeNum(b.paidAmount ?? existing.paid_amount, 0)));
    const status = b.status && ['pending', 'partial', 'paid', 'overdue'].includes(String(b.status))
      ? String(b.status)
      : paidAmount >= totalAmount && totalAmount > 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'pending';
    await db
      .prepare(
        `UPDATE shr_commercial_deals SET kind = ?, reference = ?, title = ?, total_amount = ?, paid_amount = ?, issue_date = ?, due_date = ?, status = ?, notes = ?
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        cleanStr(b.kind ?? existing.kind, 24),
        cleanStr(b.reference ?? existing.reference, 60),
        cleanStr(b.title ?? existing.title, 180),
        totalAmount,
        paidAmount,
        cleanStr(b.issueDate ?? existing.issue_date, 20),
        cleanStr(b.dueDate ?? existing.due_date, 20),
        status,
        cleanStr(b.notes ?? existing.notes, 500),
        dealItem[1],
        ctx.tenantId
      )
      .run();
    return jsonResponse({ ok: true, status }, 200, origin);
  }

  if (dealItem && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_commercial_deals WHERE id = ? AND tenant_id = ?`).bind(dealItem[1], ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  // Échéances, Rappels & Checklists internes
  if (path === '/api/studyhr/reminders-checklists' && method === 'POST') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const b = await getBody();
    const title = cleanStr(b.title, 180);
    if (!title) return errorResponse('Titre obligatoire.', 400, origin);
    const kind = b.kind === 'checklist' ? 'checklist' : 'reminder';
    const items = Array.isArray(b.items)
      ? b.items.slice(0, 60).map((it: any, idx: number) => ({
          id: cleanStr(it?.id || `it_${Date.now()}_${idx}`, 60),
          text: cleanStr(it?.text || '', 220),
          done: Boolean(it?.done),
        })).filter((it: any) => it.text)
      : [];
    const id = randomId('rem');
    await db
      .prepare(
        `INSERT INTO shr_reminders_checklists (id, tenant_id, kind, title, category, due_date, priority, status, items_json, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id, ctx.tenantId, kind, title, cleanStr(b.category || 'Général', 80),
        cleanStr(b.dueDate, 20), ['low', 'medium', 'high'].includes(String(b.priority)) ? String(b.priority) : 'medium',
        b.status === 'done' ? 'done' : 'todo', JSON.stringify(items), cleanStr(b.notes, 600), Date.now()
      )
      .run();
    return jsonResponse({ id }, 201, origin);
  }

  const remItem = path.match(/^\/api\/studyhr\/reminders-checklists\/([^/]+)$/);
  if (remItem && (method === 'PUT' || method === 'PATCH')) {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    const existing = await db.prepare(`SELECT * FROM shr_reminders_checklists WHERE id = ? AND tenant_id = ?`).bind(remItem[1], ctx.tenantId).first();
    if (!existing) return errorResponse('Élément introuvable.', 404, origin);
    const b = await getBody();
    let nextItemsJson = existing.items_json || '[]';
    if (Array.isArray(b.items)) {
      const cleanItems = b.items.slice(0, 60).map((it: any, idx: number) => ({
        id: cleanStr(it?.id || `it_${Date.now()}_${idx}`, 60),
        text: cleanStr(it?.text || '', 220),
        done: Boolean(it?.done),
      })).filter((it: any) => it.text);
      nextItemsJson = JSON.stringify(cleanItems);
    }
    const nextStatus = b.status === 'done' ? 'done' : b.status === 'todo' ? 'todo' : existing.status;
    await db
      .prepare(
        `UPDATE shr_reminders_checklists SET title = ?, category = ?, due_date = ?, priority = ?, status = ?, items_json = ?, notes = ?
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        cleanStr(b.title ?? existing.title, 180),
        cleanStr(b.category ?? existing.category, 80),
        cleanStr(b.dueDate ?? existing.due_date, 20),
        ['low', 'medium', 'high'].includes(String(b.priority)) ? String(b.priority) : existing.priority,
        nextStatus,
        nextItemsJson,
        cleanStr(b.notes ?? existing.notes, 600),
        remItem[1],
        ctx.tenantId
      )
      .run();
    return jsonResponse({ ok: true, status: nextStatus }, 200, origin);
  }

  if (remItem && method === 'DELETE') {
    if (!ctx.perms.canManageOrg && !ctx.perms.canManageEmployees) return errorResponse('Permission refusée.', 403, origin);
    await db.prepare(`DELETE FROM shr_reminders_checklists WHERE id = ? AND tenant_id = ?`).bind(remItem[1], ctx.tenantId).run();
    return jsonResponse({ ok: true }, 200, origin);
  }

  return errorResponse('Action introuvable.', 404, origin);
  })();

  // Synchronisation automatique du stockage sur le compte créateur (owner_user_id) après chaque écriture réussie
  if (isWriteMethod && tenantResponse.status >= 200 && tenantResponse.status < 300 && recalculateUserStorage && path !== '/api/studyhr/documents') {
    recalculateUserStorage(ownerUserId).catch(() => {});
  }

  return tenantResponse;
}
