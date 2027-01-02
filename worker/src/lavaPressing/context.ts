/**
 * ============================================================================
 * LAVA PRESSING — CONTEXTE D'ACTEUR, MULTI-TENANT, SEQUENCES & NOTIFICATIONS
 * ============================================================================
 */
import { checkUserAppAccess } from '../paystackBilling';
import {
  DEFAULT_TENANT_SETTINGS,
  ensureLavaPressingSchema,
  seedInitialCatalogForTenant,
} from './schema';
import {
  LpEmployeeRole,
  LpPermissions,
  ROLE_DEFAULT_PERMISSIONS,
  escapeHtmlSafe,
  generateLpId,
  interpolateTemplate,
  resolveEffectivePermissions,
  sanitizeHexColor,
  sanitizeSlug,
  sendLpEmailSafe,
  verifyLpSession,
} from './security';

export interface LavaPressingDeps {
  db: any;
  bucket?: any;
  rawEnv?: any;
  origin: string;
  jwtSecret: string;
  getAuthUser: (request: Request) => Promise<{ userId?: string; id?: string; email?: string; name?: string; phone?: string } | null>;
  verifyAdminApiAuth?: (request: Request, rawEnv: any) => Promise<boolean>;
  corsHeaders: (origin: string) => Record<string, string>;
  jsonResponse: (data: any, status: number, origin: string) => Response;
  errorResponse: (message: string, status: number, origin: string, extra?: Record<string, any>) => Response;
  checkStorageQuota?: (uid: string, incomingBytes?: number) => Promise<any>;
  recalculateUserStorage?: (uid: string) => Promise<any>;
}

export function ok(deps: LavaPressingDeps, data: any, status = 200): Response {
  return deps.jsonResponse(data, status, deps.origin);
}

export function fail(deps: LavaPressingDeps, message: string, status = 400): Response {
  return deps.errorResponse(message, status, deps.origin);
}

export interface LpTenant {
  id: string;
  owner_user_id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  logo_url: string;
  cover_url: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  client_bg_color: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  commune: string;
  opening_hours: string;
  currency: string;
  order_prefix: string;
  default_turnaround_hours: number;
  receipt_footer: string;
  settings: typeof DEFAULT_TENANT_SETTINGS & Record<string, any>;
  status: string;
  suspension_reason: string;
  created_at: string;
  updated_at: string;
}

export interface LpStaffActor {
  kind: 'owner' | 'employee';
  id: string;
  tenantId: string;
  tenant: LpTenant;
  role: LpEmployeeRole;
  displayName: string;
  email: string;
  phone: string;
  studyCloudUserId: string;
  permissions: LpPermissions;
}

export interface LpCustomerActor {
  kind: 'customer';
  id: string;
  tenantId: string;
  tenant: LpTenant;
  customer: any;
}

export function parseTenantRow(row: any): LpTenant {
  let storedSettings: Record<string, any> = {};
  if (row?.settings_json) {
    try {
      storedSettings = JSON.parse(String(row.settings_json));
    } catch {
      storedSettings = {};
    }
  }
  const resolvedCurrency =
    String(storedSettings?.currency || row.currency || 'FCFA')
      .trim()
      .slice(0, 12) || 'FCFA';
  const mergedSettings = {
    ...DEFAULT_TENANT_SETTINGS,
    ...storedSettings,
    currency: resolvedCurrency,
    notification_templates: {
      ...DEFAULT_TENANT_SETTINGS.notification_templates,
      ...(storedSettings?.notification_templates || {}),
    },
    payment_methods:
      Array.isArray(storedSettings?.payment_methods) && storedSettings.payment_methods.length > 0
        ? storedSettings.payment_methods
        : DEFAULT_TENANT_SETTINGS.payment_methods,
    workflow_steps:
      Array.isArray(storedSettings?.workflow_steps) && storedSettings.workflow_steps.length > 0
        ? storedSettings.workflow_steps
        : DEFAULT_TENANT_SETTINGS.workflow_steps,
  } as LpTenant['settings'];

  return {
    id: String(row.id),
    owner_user_id: String(row.owner_user_id || ''),
    slug: String(row.slug || 'lava-pressing'),
    name: String(row.name || 'Lava Pressing'),
    tagline: String(row.tagline || 'Propre. Rapide. Fiable.'),
    description: String(row.description || ''),
    logo_url: String(row.logo_url || ''),
    cover_url: String(row.cover_url || '/assets/lava-pressing/img-02-dashboard-hero.jpg'),
    primary_color: String(row.primary_color || '#F97316'),
    secondary_color: String(row.secondary_color || '#111827'),
    accent_color: String(row.accent_color || '#FB923C'),
    client_bg_color: String(row.client_bg_color || '#F8FAFC'),
    phone: String(row.phone || ''),
    whatsapp: String(row.whatsapp || ''),
    email: String(row.email || ''),
    address: String(row.address || ''),
    commune: String(row.commune || ''),
    opening_hours: String(row.opening_hours || 'Lun - Sam : 07h30 - 19h30'),
    currency: resolvedCurrency,
    order_prefix: String(row.order_prefix || 'LP'),
    default_turnaround_hours: Number(row.default_turnaround_hours || 48),
    receipt_footer: String(row.receipt_footer || ''),
    settings: mergedSettings,
    status: String(row.status || 'active'),
    suspension_reason: String(row.suspension_reason || ''),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function extractBearerToken(request: Request, customHeader?: string): string {
  if (customHeader) {
    const h = String(request.headers.get(customHeader) || '').trim();
    if (h) return h;
  }
  const auth = String(request.headers.get('Authorization') || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

export async function getTenantById(db: any, tenantId: string): Promise<LpTenant | null> {
  if (!tenantId) return null;
  const row = await db
    .prepare('SELECT * FROM lp_tenants WHERE id = ? LIMIT 1')
    .bind(tenantId)
    .first()
    .catch(() => null);
  return row ? parseTenantRow(row) : null;
}

export async function getTenantBySlug(db: any, slug: string): Promise<LpTenant | null> {
  const clean = sanitizeSlug(slug);
  if (!clean) return null;
  const row = await db
    .prepare('SELECT * FROM lp_tenants WHERE slug = ? LIMIT 1')
    .bind(clean)
    .first()
    .catch(() => null);
  return row ? parseTenantRow(row) : null;
}

export async function bootstrapOrGetTenantForOwner(db: any, scUser: any): Promise<LpTenant> {
  const userId = String(scUser?.id || scUser?.userId || '').trim();
  const existing = await db
    .prepare('SELECT * FROM lp_tenants WHERE owner_user_id = ? LIMIT 1')
    .bind(userId)
    .first()
    .catch(() => null);

  if (existing) {
    await seedInitialCatalogForTenant(db, String(existing.id));
    return parseTenantRow(existing);
  }

  const tenantId = generateLpId('lpt');
  const rawName = String(scUser?.name || '').trim();
  const baseSlug = sanitizeSlug(rawName ? `${rawName}-pressing` : `lava-pressing-${userId.slice(-5)}`);
  let slug = baseSlug;
  const taken = await db
    .prepare('SELECT id FROM lp_tenants WHERE slug = ? LIMIT 1')
    .bind(slug)
    .first()
    .catch(() => null);
  if (taken) {
    slug = `${baseSlug.slice(0, 38)}-${crypto.randomUUID().slice(0, 6)}`;
  }

  await db
    .prepare(
      `INSERT INTO lp_tenants (
        id, owner_user_id, slug, name, tagline, description, logo_url, cover_url,
        primary_color, secondary_color, accent_color, client_bg_color,
        email, phone, whatsapp, settings_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
    )
    .bind(
      tenantId,
      userId,
      slug,
      'Lava Pressing',
      'Propre. Rapide. Fiable.',
      'Votre pressing professionnel : lavage, nettoyage à sec, repassage et suivi en temps réel de vos vêtements.',
      '',
      '/assets/lava-pressing/img-02-dashboard-hero.jpg',
      '#F97316',
      '#111827',
      '#FB923C',
      '#F8FAFC',
      String(scUser?.email || ''),
      String(scUser?.phone || ''),
      String(scUser?.phone || ''),
      JSON.stringify(DEFAULT_TENANT_SETTINGS)
    )
    .run();

  await seedInitialCatalogForTenant(db, tenantId);
  const created = await db.prepare('SELECT * FROM lp_tenants WHERE id = ? LIMIT 1').bind(tenantId).first();
  return parseTenantRow(created);
}

/**
 * Résout l'acteur côté administration pressing (Propriétaire StudyCloud OU Employé connecté par session).
 */
export async function resolveStaffOrOwnerActor(
  request: Request,
  deps: LavaPressingDeps
): Promise<{ actor?: LpStaffActor; errorResponse?: Response }> {
  await ensureLavaPressingSchema(deps.db);

  // 1. Session employé dédiée (X-LP-Staff-Token ou Bearer lps_...)
  const staffToken = extractBearerToken(request, 'X-LP-Staff-Token');
  if (staffToken && staffToken.startsWith('lps_')) {
    const sess = await verifyLpSession(deps.db, staffToken, 'employee');
    if (!sess) {
      return { errorResponse: fail(deps, 'Session employé expirée ou invalide.', 401) };
    }
    const emp = await deps.db
      .prepare('SELECT * FROM lp_employees WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(sess.actorId, sess.tenantId)
      .first()
      .catch(() => null);
    if (!emp || emp.status !== 'active') {
      return { errorResponse: fail(deps, 'Compte employé désactivé ou introuvable.', 403) };
    }
    const tenant = await getTenantById(deps.db, sess.tenantId);
    if (!tenant) {
      return { errorResponse: fail(deps, 'Établissement introuvable.', 404) };
    }
    if (tenant.status !== 'active') {
      return {
        errorResponse: fail(
          deps,
          tenant.suspension_reason || 'Ce pressing est temporairement suspendu.',
          403
        ),
      };
    }
    const role = (emp.role || 'receptionist') as LpEmployeeRole;
    return {
      actor: {
        kind: 'employee',
        id: String(emp.id),
        tenantId: tenant.id,
        tenant,
        role,
        displayName: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.login_identifier,
        email: String(emp.email || ''),
        phone: String(emp.phone || ''),
        studyCloudUserId: tenant.owner_user_id,
        permissions: resolveEffectivePermissions(role, emp.permissions_json),
      },
    };
  }

  // 2. Propriétaire StudyCloud (JWT StudyCloud natif -> lié automatiquement à son compte!)
  const scUser = await deps.getAuthUser(request).catch(() => null);
  const scUserId = String(scUser?.userId || scUser?.id || '').trim();
  if (!scUserId) {
    return { errorResponse: fail(deps, 'Authentification StudyCloud requise.', 401) };
  }

  // Vérification d'accès monétisation StudyCloud (gracieuse si non activée)
  try {
    const access = await checkUserAppAccess(deps.db, scUserId, 'lava_pressing');
    if (access && access.allowed === false) {
      return {
        errorResponse: ok(
          deps,
          {
            error: access.reason || 'Abonnement requis pour accéder à Lava Pressing.',
            code: 'APP_ACCESS_DENIED',
            app_key: 'lava_pressing',
          },
          403
        ),
      };
    }
  } catch {
    // Non bloquant en environnement de test sans table app_monetization
  }

  const tenant = await bootstrapOrGetTenantForOwner(deps.db, { ...scUser, id: scUserId });
  if (tenant.status !== 'active') {
    return {
      errorResponse: fail(
        deps,
        tenant.suspension_reason || 'Votre pressing a été temporairement suspendu par la plateforme.',
        403
      ),
    };
  }

  return {
    actor: {
      kind: 'owner',
      id: `owner_${scUserId}`,
      tenantId: tenant.id,
      tenant,
      role: 'owner',
      displayName: String(scUser?.name || scUser?.email || 'Propriétaire'),
      email: String(scUser?.email || ''),
      phone: String(scUser?.phone || ''),
      studyCloudUserId: scUserId,
      permissions: { ...ROLE_DEFAULT_PERMISSIONS.owner },
    },
  };
}

/**
 * Résout l'acteur côté espace client (/pressing/:slug -> /api/pressing/client/*).
 */
export async function resolveCustomerActor(
  request: Request,
  deps: LavaPressingDeps
): Promise<{ actor?: LpCustomerActor; errorResponse?: Response }> {
  await ensureLavaPressingSchema(deps.db);
  const token = extractBearerToken(request, 'X-LP-Client-Token');
  if (!token) {
    return { errorResponse: fail(deps, 'Connexion client requise.', 401) };
  }
  const sess = await verifyLpSession(deps.db, token, 'customer');
  if (!sess) {
    return { errorResponse: fail(deps, 'Session client expirée ou invalide.', 401) };
  }
  const customer = await deps.db
    .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
    .bind(sess.actorId, sess.tenantId)
    .first()
    .catch(() => null);
  if (!customer || customer.status !== 'active') {
    return { errorResponse: fail(deps, 'Votre compte client est désactivé ou introuvable.', 403) };
  }
  const tenant = await getTenantById(deps.db, sess.tenantId);
  if (!tenant || tenant.status !== 'active') {
    return { errorResponse: fail(deps, 'Ce pressing est temporairement indisponible.', 403) };
  }
  return {
    actor: {
      kind: 'customer',
      id: String(customer.id),
      tenantId: tenant.id,
      tenant,
      customer,
    },
  };
}

export function requirePerm(
  actor: LpStaffActor,
  perm: keyof LpPermissions,
  deps: LavaPressingDeps
): Response | null {
  if (!actor.permissions[perm]) {
    return fail(deps, 'Vous ne disposez pas des droits nécessaires pour cette action.', 403);
  }
  return null;
}

const SEQUENTIAL_CODE_TABLES = new Set([
  'lp_customers',
  'lp_orders',
  'lp_payments',
  'lp_invoices',
  'lp_refunds',
  'lp_shop_sales',
  'lp_products',
]);

export async function generateSequentialCode(
  db: any,
  tenantId: string,
  table: string,
  prefix: string,
  includeYearMonth = true
): Promise<string> {
  if (!SEQUENTIAL_CODE_TABLES.has(table)) {
    throw new Error('Table de séquence non autorisée');
  }
  const row = await db
    .prepare(`SELECT COUNT(*) as cnt FROM ${table} WHERE tenant_id = ?`)
    .bind(tenantId)
    .first()
    .catch(() => ({ cnt: 0 }));
  const seq = Number(row?.cnt || 0) + 1;
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const cleanPrefix = String(prefix || 'LP')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'LP';
  const suffix = String(seq).padStart(4, '0');
  const randomGuard = crypto.randomUUID().slice(0, 2).toUpperCase();
  return includeYearMonth ? `${cleanPrefix}-${ym}-${suffix}${randomGuard}` : `${cleanPrefix}-${suffix}${randomGuard}`;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/**
 * Enregistre une notification interne en D1 (avec déduplication optionnelle)
 * et envoie un email via Resend si le client a un e-mail + consentement.
 */
export async function dispatchLpNotification(
  db: any,
  rawEnv: any,
  tenant: LpTenant,
  customer: any,
  opts: {
    eventType: string;
    title: string;
    message?: string;
    orderId?: string;
    vars?: Record<string, string | number>;
    dedupKey?: string;
    sendEmail?: boolean;
  }
): Promise<{ id: string; message: string; whatsappUrl: string; emailSent: boolean }> {
  const tplMap = tenant.settings?.notification_templates || DEFAULT_TENANT_SETTINGS.notification_templates;
  const rawTemplate = opts.message || (tplMap as any)[opts.eventType] || opts.title;
  const vars: Record<string, string | number> = {
    first_name: String(customer?.first_name || 'Client'),
    last_name: String(customer?.last_name || ''),
    pressing_name: tenant.name,
    ...(opts.vars || {}),
  };
  const finalMessage = interpolateTemplate(rawTemplate, vars);
  const notifId = generateLpId('ntf');
  const whatsappUrl = buildWhatsAppLink(String(customer?.phone_normalized || customer?.phone || ''), finalMessage);

  // Déduplication (évite les notifications en double sur un même événement)
  if (opts.dedupKey) {
    const existing = await db
      .prepare('SELECT id FROM lp_notifications WHERE tenant_id = ? AND dedup_key = ? LIMIT 1')
      .bind(tenant.id, opts.dedupKey)
      .first()
      .catch(() => null);
    if (existing) {
      return { id: String(existing.id), message: finalMessage, whatsappUrl, emailSent: false };
    }
  }

  let emailSent = false;
  let deliveryStatus = 'sent';
  const wantsEmail =
    opts.sendEmail !== false &&
    Boolean(tenant.settings?.enable_email_notifications) &&
    Number(customer?.notification_consent ?? 1) === 1 &&
    Boolean(String(customer?.email || '').trim());

  if (wantsEmail) {
    const safeSecondary = sanitizeHexColor(tenant.secondary_color, '#111827');
    const safeName = escapeHtmlSafe(tenant.name);
    const safeTagline = escapeHtmlSafe(tenant.tagline || '');
    const safeTitle = escapeHtmlSafe(opts.title);
    const safeMsg = escapeHtmlSafe(finalMessage).replace(/\n/g, '<br/>');
    const safePhone = escapeHtmlSafe(tenant.phone || '');
    const safeAddress = escapeHtmlSafe(tenant.address || '');
    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #E5E7EB;border-radius:12px;overflow:hidden;">
        <div style="background:${safeSecondary};padding:20px 24px;color:#FFFFFF;">
          <strong style="font-size:18px;letter-spacing:0.2px;">${safeName}</strong>
          <div style="font-size:12px;color:#FB923C;margin-top:4px;">${safeTagline}</div>
        </div>
        <div style="padding:24px;background:#FFFFFF;color:#172033;line-height:1.6;">
          <h2 style="margin:0 0 12px 0;font-size:17px;color:#111827;">${safeTitle}</h2>
          <p style="margin:0 0 16px 0;font-size:14px;">${safeMsg}</p>
          ${safePhone ? `<p style="margin:0;font-size:12px;color:#64748B;">Contact pressing : ${safePhone}${safeAddress ? ' — ' + safeAddress : ''}</p>` : ''}
        </div>
      </div>
    `;
    const mailRes = await sendLpEmailSafe(rawEnv, {
      to: String(customer.email),
      subject: `${tenant.name} — ${opts.title}`,
      html,
      fromName: tenant.name,
    });
    emailSent = mailRes.sent;
    if (!mailRes.sent && mailRes.status.startsWith('http_')) {
      deliveryStatus = 'email_failed_internal_ok';
    }
  }

  await db
    .prepare(
      `INSERT INTO lp_notifications (
        id, tenant_id, customer_id, order_id, event_type, channel, title, message, dedup_key, delivery_status, is_read
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    )
    .bind(
      notifId,
      tenant.id,
      String(customer.id),
      opts.orderId || '',
      opts.eventType,
      emailSent ? 'internal+email' : 'internal',
      opts.title,
      finalMessage,
      opts.dedupKey || null,
      deliveryStatus
    )
    .run()
    .catch(() => {});

  return { id: notifId, message: finalMessage, whatsappUrl, emailSent };
}

export async function findOpenCashSession(db: any, tenantId: string, actorId?: string): Promise<any | null> {
  if (actorId) {
    const own = await db
      .prepare("SELECT * FROM lp_cash_sessions WHERE tenant_id = ? AND cashier_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
      .bind(tenantId, actorId)
      .first()
      .catch(() => null);
    if (own) return own;
  }
  return await db
    .prepare("SELECT * FROM lp_cash_sessions WHERE tenant_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .bind(tenantId)
    .first()
    .catch(() => null);
}

export function isDigitalPaymentMethod(tenant: LpTenant, methodKey: string): boolean {
  const list = tenant.settings?.payment_methods || DEFAULT_TENANT_SETTINGS.payment_methods;
  const found = list.find((m: any) => m.key === methodKey);
  if (found) return Boolean(found.is_digital);
  return methodKey !== 'cash';
}
