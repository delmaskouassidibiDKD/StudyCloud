/**
 * ============================================================================
 * LAVA PRESSING — SÉCURITÉ, AUTHENTIFICATION, RBAC & ISOLATION MULTI-TENANT
 * ============================================================================
 * - PBKDF2-SHA256 (100 000 itérations) + comparaison temps constant
 * - Jetons d'activation à usage unique & durée limitée (hashés SHA-256 en D1)
 * - QR Codes opaques (aucune donnée personnelle en clair)
 * - Anti brute-force persistant D1 (5 échecs -> blocage 15 min)
 * - Matrice de permissions RBAC côté serveur (6 rôles employés + Propriétaire)
 */

export type LpEmployeeRole =
  | 'owner'
  | 'admin'
  | 'receptionist'
  | 'technician'
  | 'cashier'
  | 'driver';

export interface LpPermissions {
  view_dashboard: boolean;
  manage_customers: boolean;
  manage_orders: boolean;
  cancel_orders: boolean;
  update_workflow: boolean;
  validate_quality: boolean;
  manage_pickups: boolean;
  manage_payments: boolean;
  manage_refunds: boolean;
  manage_cash: boolean;
  validate_cash_close: boolean;
  manage_boutique: boolean;
  manage_stock: boolean;
  manage_deliveries: boolean;
  manage_notifications: boolean;
  view_finances: boolean;
  manage_expenses: boolean;
  export_reports: boolean;
  manage_catalog: boolean;
  manage_employees: boolean;
  manage_settings: boolean;
  view_audit: boolean;
}

export const ROLE_DEFAULT_PERMISSIONS: Record<LpEmployeeRole, LpPermissions> = {
  owner: {
    view_dashboard: true,
    manage_customers: true,
    manage_orders: true,
    cancel_orders: true,
    update_workflow: true,
    validate_quality: true,
    manage_pickups: true,
    manage_payments: true,
    manage_refunds: true,
    manage_cash: true,
    validate_cash_close: true,
    manage_boutique: true,
    manage_stock: true,
    manage_deliveries: true,
    manage_notifications: true,
    view_finances: true,
    manage_expenses: true,
    export_reports: true,
    manage_catalog: true,
    manage_employees: true,
    manage_settings: true,
    view_audit: true,
  },
  admin: {
    view_dashboard: true,
    manage_customers: true,
    manage_orders: true,
    cancel_orders: true,
    update_workflow: true,
    validate_quality: true,
    manage_pickups: true,
    manage_payments: true,
    manage_refunds: true,
    manage_cash: true,
    validate_cash_close: false,
    manage_boutique: true,
    manage_stock: true,
    manage_deliveries: true,
    manage_notifications: true,
    view_finances: true,
    manage_expenses: true,
    export_reports: true,
    manage_catalog: true,
    manage_employees: true,
    manage_settings: true,
    view_audit: true,
  },
  receptionist: {
    view_dashboard: true,
    manage_customers: true,
    manage_orders: true,
    cancel_orders: false,
    update_workflow: true,
    validate_quality: false,
    manage_pickups: true,
    manage_payments: true,
    manage_refunds: false,
    manage_cash: false,
    validate_cash_close: false,
    manage_boutique: true,
    manage_stock: false,
    manage_deliveries: true,
    manage_notifications: true,
    view_finances: false,
    manage_expenses: false,
    export_reports: false,
    manage_catalog: false,
    manage_employees: false,
    manage_settings: false,
    view_audit: false,
  },
  technician: {
    view_dashboard: true,
    manage_customers: false,
    manage_orders: false,
    cancel_orders: false,
    update_workflow: true,
    validate_quality: true,
    manage_pickups: false,
    manage_payments: false,
    manage_refunds: false,
    manage_cash: false,
    validate_cash_close: false,
    manage_boutique: false,
    manage_stock: true,
    manage_deliveries: false,
    manage_notifications: false,
    view_finances: false,
    manage_expenses: false,
    export_reports: false,
    manage_catalog: false,
    manage_employees: false,
    manage_settings: false,
    view_audit: false,
  },
  cashier: {
    view_dashboard: true,
    manage_customers: false,
    manage_orders: false,
    cancel_orders: false,
    update_workflow: false,
    validate_quality: false,
    manage_pickups: true,
    manage_payments: true,
    manage_refunds: true,
    manage_cash: true,
    validate_cash_close: false,
    manage_boutique: true,
    manage_stock: false,
    manage_deliveries: false,
    manage_notifications: false,
    view_finances: true,
    manage_expenses: true,
    export_reports: false,
    manage_catalog: false,
    manage_employees: false,
    manage_settings: false,
    view_audit: false,
  },
  driver: {
    view_dashboard: false,
    manage_customers: false,
    manage_orders: false,
    cancel_orders: false,
    update_workflow: false,
    validate_quality: false,
    manage_pickups: false,
    manage_payments: false,
    manage_refunds: false,
    manage_cash: false,
    validate_cash_close: false,
    manage_boutique: false,
    manage_stock: false,
    manage_deliveries: true,
    manage_notifications: false,
    view_finances: false,
    manage_expenses: false,
    export_reports: false,
    manage_catalog: false,
    manage_employees: false,
    manage_settings: false,
    view_audit: false,
  },
};

export function resolveEffectivePermissions(
  role: string,
  overridesJson?: string | Record<string, any> | null
): LpPermissions {
  const safeRole = (role in ROLE_DEFAULT_PERMISSIONS ? role : 'receptionist') as LpEmployeeRole;
  const base: LpPermissions = { ...ROLE_DEFAULT_PERMISSIONS[safeRole] };
  if (safeRole === 'owner') return base;
  if (!overridesJson) return base;
  let parsed: Record<string, any> = {};
  if (typeof overridesJson === 'string') {
    try {
      parsed = JSON.parse(overridesJson);
    } catch {
      return base;
    }
  } else if (typeof overridesJson === 'object') {
    parsed = overridesJson;
  }
  for (const key of Object.keys(base) as Array<keyof LpPermissions>) {
    if (typeof parsed[key] === 'boolean') {
      base[key] = parsed[key];
    }
  }
  return base;
}

export function normalizePhoneNumber(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('00')) digits = '+' + digits.slice(2);
  // Si numéro local ivoirien à 10 chiffres (ex. 0701020304), normaliser avec +225
  const onlyDigits = digits.replace(/\D/g, '');
  if (!digits.startsWith('+') && onlyDigits.length === 10 && onlyDigits.startsWith('0')) {
    return '+225' + onlyDigits;
  }
  if (!digits.startsWith('+') && onlyDigits.length >= 8) {
    return '+' + onlyDigits;
  }
  return digits.startsWith('+') ? '+' + onlyDigits : onlyDigits;
}

export function maskPhoneForTag(phone: string): string {
  const clean = String(phone || '').replace(/\s+/g, '');
  if (clean.length <= 4) return '****';
  return clean.slice(0, Math.min(4, clean.length - 4)) + '••••' + clean.slice(-2);
}

export function sanitizeSlug(raw: string): string {
  const base = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'lava-pressing';
}

export function sanitizeHexColor(raw: string, fallback: string): string {
  const s = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : fallback;
}

export function escapeHtmlSafe(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Valide une URL d'image/média pour bloquer toute injection de schéma (javascript:, data:, vbscript:, etc.).
 * N'autorise que les chemins internes sûrs (/assets/..., /api/pressing/media/...) ou des URL https:// valides.
 */
export function sanitizeMediaUrl(raw: unknown, fallback = ''): string {
  const s = String(raw ?? '').trim().slice(0, 400);
  if (!s) return fallback;
  if (/[\u0000-\u001f\u007f\s<>"'`]/.test(s)) return fallback;
  if (s.startsWith('/assets/') || s.startsWith('/api/pressing/media/')) {
    if (s.includes('..') || s.includes('\\')) return fallback;
    return s;
  }
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 400);
    }
  } catch {}
  return fallback;
}

export function safeIntXof(raw: unknown, min = 0, max = 500_000_000): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function generateRandomToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateLpId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(String(input || ''));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqual(a: string, b: string): boolean {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashPasswordPbkdf2(password: string): Promise<string> {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100000;
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(String(password || '')), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const saltHex = Array.from(salt, (b) => b.toString(16).padStart(2, '0')).join('');
  const hashHex = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
  return `pbkdf2$${iterations}$${saltHex}$${hashHex}`;
}

export async function verifyPasswordPbkdf2(password: string, storedHash: string): Promise<boolean> {
  try {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
    const iterations = Math.min(250000, Math.max(10000, Number(parts[1] || 100000)));
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!saltHex || !expectedHex || saltHex.length % 2 !== 0) return false;
    const salt = new Uint8Array(saltHex.length / 2);
    for (let i = 0; i < salt.length; i++) {
      salt[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16);
    }
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(String(password || '')), 'PBKDF2', false, [
      'deriveBits',
    ]);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    const actualHex = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
    return timingSafeEqual(actualHex, expectedHex);
  } catch {
    return false;
  }
}

export function getClientIp(request: Request): string {
  return (
    String(request.headers.get('CF-Connecting-IP') || '').trim() ||
    String(request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
    'unknown'
  ).slice(0, 96);
}

export async function checkAuthRateLimit(
  db: any,
  rateKey: string
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  if (!db) return { allowed: true, retryAfterSec: 0 };
  const now = Date.now();
  const row = await db
    .prepare('SELECT fail_count, locked_until_ms FROM lp_auth_rate_limits WHERE rate_key = ? LIMIT 1')
    .bind(rateKey)
    .first()
    .catch(() => null);
  if (row && Number(row.locked_until_ms || 0) > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((Number(row.locked_until_ms) - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export async function recordAuthFailure(
  db: any,
  rateKey: string,
  maxAttempts = 5,
  lockMinutes = 15
): Promise<void> {
  if (!db) return;
  const threshold = Math.max(2, Math.min(50, Math.round(maxAttempts)));
  const lockMs = Math.max(1, Math.min(120, Math.round(lockMinutes))) * 60 * 1000;
  const now = Date.now();
  const row = await db
    .prepare('SELECT fail_count, locked_until_ms FROM lp_auth_rate_limits WHERE rate_key = ? LIMIT 1')
    .bind(rateKey)
    .first()
    .catch(() => null);
  const prev = row && Number(row.locked_until_ms || 0) <= now ? Number(row.fail_count || 0) : 0;
  const next = prev + 1;
  const lockUntil = next >= threshold ? now + lockMs : 0;
  await db
    .prepare(
      `INSERT INTO lp_auth_rate_limits (rate_key, fail_count, locked_until_ms, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(rate_key) DO UPDATE SET fail_count = excluded.fail_count, locked_until_ms = excluded.locked_until_ms, updated_at = CURRENT_TIMESTAMP`
    )
    .bind(rateKey, next >= threshold ? 0 : next, lockUntil)
    .run()
    .catch(() => {});
}

export async function clearAuthFailures(db: any, rateKey: string): Promise<void> {
  if (!db) return;
  await db.prepare('DELETE FROM lp_auth_rate_limits WHERE rate_key = ?').bind(rateKey).run().catch(() => {});
}

export async function createLpSession(
  db: any,
  params: {
    tenantId: string;
    actorType: 'employee' | 'customer';
    actorId: string;
    request: Request;
    ttlHours?: number;
  }
): Promise<{ token: string; expiresAt: number }> {
  const rawToken = `lps_${generateRandomToken(28)}`;
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = Date.now() + (params.ttlHours || 24 * 14) * 3600 * 1000;
  const id = generateLpId('sess');
  const ip = getClientIp(params.request);
  const ua = String(params.request.headers.get('User-Agent') || '').slice(0, 180);
  await db
    .prepare(
      `INSERT INTO lp_sessions (id, tenant_id, actor_type, actor_id, token_hash, expires_at, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, params.tenantId, params.actorType, params.actorId, tokenHash, expiresAt, ip, ua)
    .run();
  return { token: rawToken, expiresAt };
}

export async function verifyLpSession(
  db: any,
  rawToken: string,
  expectedActorType: 'employee' | 'customer'
): Promise<{ sessionId: string; tenantId: string; actorId: string } | null> {
  const clean = String(rawToken || '').trim();
  if (!clean || !clean.startsWith('lps_')) return null;
  const tokenHash = await sha256Hex(clean);
  const row = await db
    .prepare(
      `SELECT id, tenant_id, actor_type, actor_id, expires_at, revoked_at
       FROM lp_sessions WHERE token_hash = ? LIMIT 1`
    )
    .bind(tokenHash)
    .first()
    .catch(() => null);
  if (!row) return null;
  if (row.actor_type !== expectedActorType) return null;
  if (row.revoked_at !== null && row.revoked_at !== undefined) return null;
  if (Number(row.expires_at || 0) <= Date.now()) return null;
  return {
    sessionId: String(row.id),
    tenantId: String(row.tenant_id),
    actorId: String(row.actor_id),
  };
}

export async function revokeLpSession(db: any, rawToken: string): Promise<void> {
  const clean = String(rawToken || '').trim();
  if (!clean) return;
  const tokenHash = await sha256Hex(clean);
  await db
    .prepare('UPDATE lp_sessions SET revoked_at = ? WHERE token_hash = ?')
    .bind(Date.now(), tokenHash)
    .run()
    .catch(() => {});
}

export async function logLpActivity(
  db: any,
  params: {
    tenantId: string;
    actorType: string;
    actorId: string;
    actorName: string;
    action: string;
    targetType?: string;
    targetId?: string;
    summary: string;
    metadata?: Record<string, any>;
  }
): Promise<void> {
  if (!db || !params.tenantId) return;
  await db
    .prepare(
      `INSERT INTO lp_activity_logs (id, tenant_id, actor_type, actor_id, actor_name, action, target_type, target_id, summary, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      generateLpId('log'),
      params.tenantId,
      params.actorType,
      params.actorId,
      params.actorName || '',
      params.action,
      params.targetType || '',
      params.targetId || '',
      params.summary,
      JSON.stringify(params.metadata || {})
    )
    .run()
    .catch(() => {});
}

/**
 * Envoie un email transactionnel via Resend (si RESEND_API_KEY est présent dans env).
 */
export async function sendLpEmailSafe(
  rawEnv: any,
  params: { to: string; subject: string; html: string; fromName?: string }
): Promise<{ sent: boolean; status: string }> {
  const apiKey = String(rawEnv?.RESEND_API_KEY || '').trim();
  const to = String(params.to || '').trim();
  if (!apiKey || !to || !to.includes('@')) {
    return { sent: false, status: 'skipped_no_email_or_key' };
  }
  try {
    const senderName = String(params.fromName || 'Lava Pressing').replace(/[<>"]/g, '').trim() || 'Lava Pressing';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${senderName} <noreply@dkd-technologies.com>`,
        to: [to],
        subject: params.subject,
        html: params.html,
      }),
    });
    return { sent: res.ok, status: res.ok ? 'delivered' : `http_${res.status}` };
  } catch {
    return { sent: false, status: 'network_error' };
  }
}

export function interpolateTemplate(template: string, vars: Record<string, string | number>): string {
  return String(template || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) =>
    vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
  );
}
