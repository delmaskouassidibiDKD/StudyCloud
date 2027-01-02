/**
 * ============================================================================
 * LAVA PRESSING — ROUTES CŒUR : TENANT, BRANDING R2, AUTH, CLIENTS, QR,
 * EMPLOYÉS RBAC, AUDIT, RECHERCHE GLOBALE & SUPER-ADMIN
 * ============================================================================
 */
import {
  LavaPressingDeps,
  LpStaffActor,
  buildWhatsAppLink,
  dispatchLpNotification,
  extractBearerToken,
  fail,
  generateSequentialCode,
  getClientOwnerKey,
  getTenantById,
  getTenantBySlug,
  listCustomerMemberships,
  ok,
  parseTenantRow,
  requirePerm,
  resolveStaffOrOwnerActor,
} from './context';
import { ensureLavaPressingSchema } from './schema';
import {
  LpPermissions,
  ROLE_DEFAULT_PERMISSIONS,
  checkAuthRateLimit,
  clearAuthFailures,
  createLpSession,
  generateLpId,
  generateRandomToken,
  getClientIp,
  hashPasswordPbkdf2,
  logLpActivity,
  maskPhoneForTag,
  normalizePhoneNumber,
  recordAuthFailure,
  revokeLpSession,
  sanitizeHexColor,
  sanitizeMediaUrl,
  sanitizeSlug,
  sha256Hex,
  verifyPasswordPbkdf2,
} from './security';

const ALLOWED_SERVED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_PERM_KEYS = new Set<string>(Object.keys(ROLE_DEFAULT_PERMISSIONS.owner));

function sanitizeEmployeePermissionsForActor(
  actor: LpStaffActor,
  rawPermissions: unknown
): Record<string, boolean> {
  if (!rawPermissions || typeof rawPermissions !== 'object' || Array.isArray(rawPermissions)) {
    return {};
  }
  const clean: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(rawPermissions as Record<string, unknown>)) {
    if (!VALID_PERM_KEYS.has(key) || typeof val !== 'boolean') continue;
    const permKey = key as keyof LpPermissions;
    // Un employé ne peut jamais accorder une permission qu'il ne possède pas lui-même
    if (val === true && actor.kind !== 'owner' && !actor.permissions[permKey]) {
      continue;
    }
    clean[key] = val;
  }
  return clean;
}

const ALLOWED_IMAGE_MAGIC = (bytes: Uint8Array): { ext: string; mime: string } | null => {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  // WEBP: RIFF....WEBP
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
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
};

function getFrontendBaseUrl(deps: LavaPressingDeps): string {
  const o = String(deps.origin || '').trim();
  if (
    o &&
    /^https?:\/\/(studycloud\.dkd-technologies\.com|localhost(:\d+)?|127\.0\.0\.1(:\d+)?|[a-z0-9-]+\.dkd-technologies\.com)$/i.test(
      o
    ) &&
    !o.includes('api-worker.')
  ) {
    return o.replace(/\/+$/, '');
  }
  return 'https://studycloud.dkd-technologies.com';
}

function toValidCoord(value: unknown, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Number(n.toFixed(6));
}

function normalizeMapsLocationInput(rawInput: unknown, fallbackLat?: unknown, fallbackLng?: unknown): {
  maps_url: string;
  latitude: number | null;
  longitude: number | null;
} {
  let lat = toValidCoord(fallbackLat, -90, 90);
  let lng = toValidCoord(fallbackLng, -180, 180);
  const raw = String(rawInput || '').trim().slice(0, 600);

  if (!raw) {
    return { maps_url: '', latitude: lat, longitude: lng };
  }

  // Coordonnées GPS brutes : ex. "5.3600, -4.0083"
  const rawCoordMatch = raw.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (rawCoordMatch) {
    const parsedLat = toValidCoord(rawCoordMatch[1], -90, 90);
    const parsedLng = toValidCoord(rawCoordMatch[2], -180, 180);
    if (parsedLat !== null && parsedLng !== null) {
      return {
        maps_url: `https://www.google.com/maps/search/?api=1&query=${parsedLat},${parsedLng}`,
        latitude: parsedLat,
        longitude: parsedLng,
      };
    }
    return { maps_url: '', latitude: null, longitude: null };
  }

  // Lien HTTP(S) uniquement (rejet strict de javascript:, data:, etc.)
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        const atMatch = raw.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
        const qParam = u.searchParams.get('query') || u.searchParams.get('q') || u.searchParams.get('ll') || '';
        const qMatch = qParam.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
        const coordMatch = atMatch || qMatch;
        if (coordMatch) {
          const parsedLat = toValidCoord(coordMatch[1], -90, 90);
          const parsedLng = toValidCoord(coordMatch[2], -180, 180);
          if (parsedLat !== null && parsedLng !== null) {
            lat = parsedLat;
            lng = parsedLng;
          }
        }
        return { maps_url: u.toString().slice(0, 600), latitude: lat, longitude: lng };
      }
    } catch {
      return { maps_url: '', latitude: lat, longitude: lng };
    }
  }

  return { maps_url: '', latitude: lat, longitude: lng };
}

function sanitizePublicTenant(tenant: any) {
  const settings = tenant?.settings || {};
  const idStr = String(tenant?.id || '');
  const lat = toValidCoord(settings.latitude, -90, 90);
  const lng = toValidCoord(settings.longitude, -180, 180);
  return {
    id: tenant.id,
    slug: tenant.slug,
    pressing_code: `LP-${idStr.slice(-6).toUpperCase()}`,
    name: tenant.name,
    tagline: tenant.tagline,
    description: tenant.description,
    logo_url: tenant.logo_url,
    cover_url: tenant.cover_url,
    gallery_urls: Array.isArray(settings.gallery_urls) ? settings.gallery_urls : [],
    primary_color: tenant.primary_color,
    secondary_color: tenant.secondary_color,
    accent_color: tenant.accent_color,
    client_bg_color: tenant.client_bg_color,
    phone: tenant.phone,
    whatsapp: tenant.whatsapp,
    email: tenant.email,
    address: tenant.address,
    commune: tenant.commune,
    opening_hours: tenant.opening_hours,
    currency: tenant.currency,
    default_turnaround_hours: tenant.default_turnaround_hours,
    receipt_footer: tenant.receipt_footer,
    enable_delivery: settings.enable_delivery !== false,
    enable_boutique: settings.enable_boutique !== false,
    enable_pickup: settings.enable_pickup !== false,
    delivery_fee_xof: Math.max(0, Number(settings.delivery_fee_xof || 0)),
    show_prices: settings.show_prices !== false,
    show_address_map: settings.show_address_map !== false,
    maps_url: String(settings.maps_url || ''),
    latitude: lat,
    longitude: lng,
    promo_banner_enabled: Boolean(settings.promo_banner_enabled),
    promo_banner_text: String(settings.promo_banner_text || ''),
  };
}

function buildGlobalAccountPayload(customer: any) {
  if (!customer) return null;
  const fullName = `${customer.first_name || ''} ${customer.last_name || ''}`.trim() || String(customer.phone || 'Client');
  return {
    id: String(customer.id || ''),
    first_name: String(customer.first_name || ''),
    last_name: String(customer.last_name || ''),
    full_name: fullName,
    phone: String(customer.phone || ''),
    phone_normalized: String(customer.phone_normalized || ''),
    email: String(customer.email || ''),
    commune: String(customer.commune || ''),
    quartier: String(customer.quartier || ''),
    address: String(customer.address || ''),
    avatar_url: String(customer.avatar_url || ''),
  };
}

async function createHandoffToken(
  db: any,
  kind: string,
  tenantId: string,
  actorId: string,
  payload: Record<string, any> = {},
  ttlMs = 5 * 60 * 1000
): Promise<string> {
  const rawToken = `lph_${generateRandomToken(24)}`;
  const tokenHash = await sha256Hex(rawToken);
  await db
    .prepare(
      `INSERT INTO lp_handoff_tokens (id, token_hash, kind, tenant_id, actor_id, payload_json, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      generateLpId('hnd'),
      tokenHash,
      kind,
      tenantId,
      actorId,
      JSON.stringify(payload || {}),
      Date.now() + ttlMs
    )
    .run();
  return rawToken;
}

async function consumeHandoffToken(db: any, rawToken: string, expectedKind?: string): Promise<any | null> {
  const clean = String(rawToken || '').trim();
  if (!clean) return null;
  const tokenHash = await sha256Hex(clean);
  const row = await db
    .prepare('SELECT * FROM lp_handoff_tokens WHERE token_hash = ? LIMIT 1')
    .bind(tokenHash)
    .first()
    .catch(() => null);
  if (!row) return null;
  if (expectedKind && String(row.kind) !== expectedKind) return null;
  if (row.used_at !== null && row.used_at !== undefined) return null;
  if (Number(row.expires_at || 0) <= Date.now()) return null;
  const res = await db
    .prepare('UPDATE lp_handoff_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL')
    .bind(Date.now(), row.id)
    .run()
    .catch(() => null);
  if (Number(res?.meta?.changes || 0) === 0) return null;
  let payload: Record<string, any> = {};
  try {
    payload = JSON.parse(String(row.payload_json || '{}'));
  } catch {
    payload = {};
  }
  return { ...row, payload };
}

async function ensureCustomerForUserAtTenant(
  db: any,
  tenant: any,
  user: { firstName: string; lastName: string; phone: string; email: string; accountStatus?: string }
): Promise<any> {
  const phoneNorm = normalizePhoneNumber(user.phone || '');
  const emailLower = String(user.email || '').trim().toLowerCase();
  const existing = await db
    .prepare(
      `SELECT * FROM lp_customers
       WHERE tenant_id = ? AND (
         (phone_normalized != '' AND phone_normalized = ?)
         OR (email != '' AND LOWER(email) = ?)
       )
       LIMIT 1`
    )
    .bind(tenant.id, phoneNorm || '__NO_PHONE__', emailLower || '__NO_EMAIL__')
    .first()
    .catch(() => null);
  if (existing) {
    if (existing.status !== 'active') {
      await db
        .prepare("UPDATE lp_customers SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
        .bind(existing.id, tenant.id)
        .run()
        .catch(() => {});
      existing.status = 'active';
    }
    await ensureActiveCustomerQr(db, tenant.id, String(existing.id));
    return existing;
  }

  const customerId = generateLpId('cust');
  const customerCode = await generateSequentialCode(db, tenant.id, 'lp_customers', 'CL', false);
  const safePhone = user.phone || (emailLower ? `sc_${emailLower.slice(0, 24)}` : `sc_${customerId.slice(-8)}`);
  const safePhoneNorm = phoneNorm || `sc_${customerId.slice(-10)}`;

  await db
    .prepare(
      `INSERT INTO lp_customers (
        id, tenant_id, customer_code, first_name, last_name, phone, phone_normalized,
        email, registration_mode, status, account_status, last_visit_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'self', 'active', ?, CURRENT_TIMESTAMP)`
    )
    .bind(
      customerId,
      tenant.id,
      customerCode,
      String(user.firstName || 'Client').trim().slice(0, 80) || 'Client',
      String(user.lastName || '').trim().slice(0, 80),
      safePhone.slice(0, 40),
      safePhoneNorm.slice(0, 40),
      emailLower.slice(0, 120),
      user.accountStatus || 'active'
    )
    .run();

  await ensureActiveCustomerQr(db, tenant.id, customerId);
  return await db
    .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
    .bind(customerId, tenant.id)
    .first();
}

function sanitizeCustomerRow(row: any) {
  if (!row) return null;
  const copy = { ...row };
  delete copy.password_hash;
  return copy;
}

async function ensureActiveCustomerQr(db: any, tenantId: string, customerId: string): Promise<string> {
  const existing = await db
    .prepare(
      'SELECT qr_token FROM lp_customer_qr_codes WHERE tenant_id = ? AND customer_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1'
    )
    .bind(tenantId, customerId)
    .first()
    .catch(() => null);
  if (existing?.qr_token) return String(existing.qr_token);
  const qrToken = `LPQR_${generateRandomToken(16)}`;
  await db
    .prepare(
      `INSERT INTO lp_customer_qr_codes (id, tenant_id, customer_id, qr_token, is_active)
       VALUES (?, ?, ?, ?, 1)`
    )
    .bind(generateLpId('qr'), tenantId, customerId, qrToken)
    .run();
  return qrToken;
}

async function createSingleUseActivationToken(
  db: any,
  tenantId: string,
  customerId: string,
  createdBy: string,
  ttlHours = 72
): Promise<{ rawToken: string; expiresAt: number }> {
  // Invalide les anciens liens d'activation non utilisés pour ce client
  await db
    .prepare(
      'UPDATE lp_customer_activation_tokens SET used_at = ? WHERE tenant_id = ? AND customer_id = ? AND used_at IS NULL'
    )
    .bind(Date.now(), tenantId, customerId)
    .run()
    .catch(() => {});

  const rawToken = `lpact_${generateRandomToken(24)}`;
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = Date.now() + ttlHours * 3600 * 1000;
  await db
    .prepare(
      `INSERT INTO lp_customer_activation_tokens (id, tenant_id, customer_id, token_hash, expires_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(generateLpId('act'), tenantId, customerId, tokenHash, expiresAt, createdBy)
    .run();
  return { rawToken, expiresAt };
}

export async function handleLavaPressingCoreRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: LavaPressingDeps
): Promise<Response | null> {
  await ensureLavaPressingSchema(deps.db);

  // ==========================================================================
  // 0. MÉDIA PUBLIC R2 DU PRESSING (logos, couvertures, photos articles)
  // ==========================================================================
  const mediaMatch = path.match(/^\/api\/pressing\/media\/([^/]+)\/(.+)$/);
  if (mediaMatch && method === 'GET') {
    let tenantId = '';
    let rawRelPath = '';
    try {
      tenantId = decodeURIComponent(mediaMatch[1]);
      rawRelPath = decodeURIComponent(mediaMatch[2]);
    } catch {
      return fail(deps, 'Chemin média invalide.', 400);
    }
    if (!deps.bucket || !/^[a-zA-Z0-9_-]{3,64}$/.test(tenantId)) {
      return fail(deps, 'Média introuvable.', 404);
    }
    if (rawRelPath.includes('\\') || rawRelPath.includes('\0')) {
      return fail(deps, 'Média introuvable.', 404);
    }
    const segments = rawRelPath.split('/');
    if (
      segments.length < 1 ||
      segments.length > 2 ||
      segments.some((seg) => !seg || seg === '.' || seg === '..' || !/^[a-zA-Z0-9_.-]{1,120}$/.test(seg))
    ) {
      return fail(deps, 'Média introuvable.', 404);
    }
    const r2Key = `pressing/${tenantId}/${segments.join('/')}`;
    const obj = await deps.bucket.get(r2Key).catch(() => null);
    if (!obj) return fail(deps, 'Média introuvable.', 404);
    const storedType = String(obj.httpMetadata?.contentType || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const safeContentType = ALLOWED_SERVED_IMAGE_TYPES.has(storedType) ? storedType : 'application/octet-stream';
    const headers = new Headers(deps.corsHeaders(deps.origin));
    headers.set('Content-Type', safeContentType);
    headers.set('Cache-Control', 'public, max-age=86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    return new Response(obj.body, { status: 200, headers });
  }

  // ==========================================================================
  // 0b. ANNUAIRE PUBLIC, BOUTIQUE GLOBALE & CONNEXION GLOBALE (/api/pressing/public/*)
  //     IMPORTANT : placées AVANT la route générique /api/pressing/public/:slug !
  // ==========================================================================
  if (path === '/api/pressing/public/directory' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const communeFilter = String(url.searchParams.get('commune') || '').trim().toLowerCase();
    const codeFilter = String(url.searchParams.get('code') || '').trim().toLowerCase();
    const serviceFilter = String(url.searchParams.get('service') || '').trim().toLowerCase();
    const deliveryOnly = url.searchParams.get('delivery') === '1';
    const boutiqueOnly = url.searchParams.get('boutique') === '1';

    const [tenantsRes, servicesRes, countsRes] = await Promise.all([
      deps.db
        .prepare("SELECT * FROM lp_tenants WHERE status = 'active' ORDER BY created_at DESC LIMIT 200")
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT tenant_id, name FROM lp_services WHERE is_active = 1 ORDER BY sort_order ASC, name ASC')
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT t.id as tenant_id,
            (SELECT COUNT(*) FROM lp_services s WHERE s.tenant_id = t.id AND s.is_active = 1) as services_count,
            (SELECT COUNT(*) FROM lp_garments g WHERE g.tenant_id = t.id AND g.is_active = 1) as garments_count,
            (SELECT COUNT(*) FROM lp_products p WHERE p.tenant_id = t.id AND p.is_active = 1 AND (p.item_kind IS NULL OR p.item_kind = 'boutique')) as boutique_count
           FROM lp_tenants t WHERE t.status = 'active'`
        )
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const svcByTenant = new Map<string, string[]>();
    for (const s of servicesRes?.results || []) {
      const tid = String(s.tenant_id || '');
      if (!svcByTenant.has(tid)) svcByTenant.set(tid, []);
      svcByTenant.get(tid)!.push(String(s.name || ''));
    }
    const countsByTenant = new Map<string, { services_count: number; garments_count: number; boutique_count: number }>();
    for (const c of countsRes?.results || []) {
      countsByTenant.set(String(c.tenant_id), {
        services_count: Number(c.services_count || 0),
        garments_count: Number(c.garments_count || 0),
        boutique_count: Number(c.boutique_count || 0),
      });
    }

    const communesSet = new Set<string>();
    const allPressings = (tenantsRes?.results || [])
      .map((row: any) => parseTenantRow(row))
      .filter((t: any) => t.settings?.public_listed !== false && t.settings?.site_enabled !== false)
      .map((t: any) => {
        if (t.commune && String(t.commune).trim()) {
          communesSet.add(String(t.commune).trim());
        }
        const pub = sanitizePublicTenant(t);
        const cnt = countsByTenant.get(t.id) || { services_count: 0, garments_count: 0, boutique_count: 0 };
        const svcNames = svcByTenant.get(t.id) || [];
        return {
          ...pub,
          services_count: cnt.services_count,
          garments_count: cnt.garments_count,
          boutique_count: cnt.boutique_count,
          services_preview: svcNames.slice(0, 5),
        };
      });

    const filtered = allPressings.filter((p: any) => {
      if (communeFilter && String(p.commune || '').toLowerCase() !== communeFilter) return false;
      if (codeFilter) {
        const cleanCode = codeFilter.replace(/[^a-z0-9-]/g, '');
        if (
          !String(p.pressing_code || '').toLowerCase().includes(cleanCode) &&
          !String(p.slug || '').toLowerCase().includes(cleanCode)
        ) {
          return false;
        }
      }
      if (deliveryOnly && !p.enable_delivery) return false;
      if (boutiqueOnly && (!p.enable_boutique || Number(p.boutique_count || 0) === 0)) return false;
      if (serviceFilter) {
        const svcs = (svcByTenant.get(p.id) || []).map((s) => s.toLowerCase());
        if (!svcs.some((s) => s.includes(serviceFilter))) return false;
      }
      if (q) {
        const hay = `${p.name} ${p.tagline} ${p.description} ${p.commune} ${p.address} ${p.slug} ${p.pressing_code} ${(p.services_preview || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return ok(deps, {
      pressings: filtered,
      communes: Array.from(communesSet).sort((a, b) => a.localeCompare(b, 'fr')),
    });
  }

  if (path === '/api/pressing/public/boutique' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const categoryFilter = String(url.searchParams.get('category') || '').trim().toLowerCase();
    const slugFilter = sanitizeSlug(url.searchParams.get('slug') || '');
    const sort = String(url.searchParams.get('sort') || 'newest').trim().toLowerCase();
    const limit = Math.max(1, Math.min(120, Number(url.searchParams.get('limit') || 80)));

    let sql = `
      SELECT p.id, p.tenant_id, p.sku, p.name, p.category, p.image_url, p.description,
             p.sale_price_xof, p.compare_at_price_xof, p.stock_qty, p.unit_label, p.created_at,
             t.slug as tenant_slug, t.name as tenant_name, t.logo_url as tenant_logo_url,
             t.commune as tenant_commune, t.currency as tenant_currency, t.settings_json as tenant_settings_json
      FROM lp_products p
      INNER JOIN lp_tenants t ON t.id = p.tenant_id
      WHERE p.is_active = 1
        AND (p.item_kind IS NULL OR p.item_kind = 'boutique')
        AND t.status = 'active'
    `;
    const binds: any[] = [];
    if (slugFilter) {
      sql += ' AND t.slug = ?';
      binds.push(slugFilter);
    }
    sql += ' ORDER BY p.created_at DESC LIMIT 300';

    const res = await deps.db.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }));
    const categoriesSet = new Set<string>();
    const allProducts = (res?.results || [])
      .map((row: any) => {
        let settings: Record<string, any> = {};
        try {
          settings = JSON.parse(String(row.tenant_settings_json || '{}'));
        } catch {
          settings = {};
        }
        if (settings.enable_boutique === false || settings.public_listed === false || settings.site_enabled === false) {
          return null;
        }
        if (row.category && String(row.category).trim()) {
          categoriesSet.add(String(row.category).trim());
        }
        return {
          id: row.id,
          tenant_id: row.tenant_id,
          sku: row.sku,
          name: row.name,
          category: row.category || 'Boutique',
          image_url: row.image_url || '',
          description: row.description || '',
          sale_price_xof: Number(row.sale_price_xof || 0),
          compare_at_price_xof: Number(row.compare_at_price_xof || 0),
          stock_qty: Number(row.stock_qty || 0),
          unit_label: row.unit_label || 'unité',
          created_at: row.created_at,
          tenant_slug: row.tenant_slug,
          tenant_name: row.tenant_name,
          tenant_logo_url: row.tenant_logo_url || '',
          tenant_commune: row.tenant_commune || '',
          tenant_currency: String(settings.currency || row.tenant_currency || 'FCFA'),
          tenant_enable_delivery: settings.enable_delivery !== false,
          tenant_enable_pickup: settings.enable_pickup !== false,
        };
      })
      .filter(Boolean);

    let filtered = allProducts.filter((p: any) => {
      if (categoryFilter && String(p.category || '').toLowerCase() !== categoryFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.category} ${p.description} ${p.tenant_name} ${p.tenant_commune}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sort === 'price_asc') {
      filtered.sort((a: any, b: any) => a.sale_price_xof - b.sale_price_xof);
    } else if (sort === 'price_desc') {
      filtered.sort((a: any, b: any) => b.sale_price_xof - a.sale_price_xof);
    }

    return ok(deps, {
      products: filtered.slice(0, limit),
      categories: Array.from(categoriesSet).sort((a, b) => a.localeCompare(b, 'fr')),
    });
  }

  if (path === '/api/pressing/public/identify' && method === 'POST') {
    const ip = getClientIp(request);
    const rateKey = `pub_ident:${ip}`;
    const rl = await checkAuthRateLimit(deps.db, rateKey);
    if (!rl.allowed) {
      return fail(deps, `Trop de tentatives. Réessayez dans ${Math.ceil(rl.retryAfterSec / 60)} min.`, 429);
    }
    const body: any = await request.json().catch(() => ({}));
    const identifier = String(body.identifier || body.phone || body.email || '').trim();
    if (!identifier) return fail(deps, 'Téléphone ou e-mail requis.', 400);
    const phoneNorm = normalizePhoneNumber(identifier);
    const emailLower = identifier.toLowerCase();
    const customer = await deps.db
      .prepare(
        `SELECT id, account_status, password_hash FROM lp_customers
         WHERE status = 'active' AND (
           (phone_normalized != '' AND phone_normalized = ?)
           OR (email != '' AND LOWER(email) = ?)
         )
         ORDER BY CASE WHEN password_hash != '' THEN 0 ELSE 1 END, created_at DESC LIMIT 1`
      )
      .bind(phoneNorm || '__NO_PHONE__', emailLower || '__NO_EMAIL__')
      .first()
      .catch(() => null);
    return ok(deps, {
      exists: Boolean(customer),
      has_password: Boolean(customer?.password_hash),
      needs_activation: Boolean(customer && !customer.password_hash),
    });
  }

  if (path === '/api/pressing/public/login' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const identifier = String(body.identifier || body.phone || body.email || '').trim();
    const password = String(body.password || '');
    const ip = getClientIp(request);
    const rateKey = `pub_global_login:${ip}:${identifier.toLowerCase().slice(0, 48)}`;
    const rl = await checkAuthRateLimit(deps.db, rateKey);
    if (!rl.allowed) {
      return fail(deps, `Trop de tentatives échouées. Réessayez dans ${Math.ceil(rl.retryAfterSec / 60)} min.`, 429);
    }
    if (!identifier || !password) {
      return fail(deps, 'Téléphone (ou e-mail) et mot de passe requis.', 400);
    }

    const phoneNorm = normalizePhoneNumber(identifier);
    const emailLower = identifier.toLowerCase();
    const candidates = await deps.db
      .prepare(
        `SELECT c.* FROM lp_customers c
         INNER JOIN lp_tenants t ON t.id = c.tenant_id
         WHERE c.status = 'active' AND t.status = 'active' AND c.password_hash != '' AND (
           (c.phone_normalized != '' AND c.phone_normalized = ?)
           OR (c.email != '' AND LOWER(c.email) = ?)
         )
         ORDER BY c.last_visit_at DESC, c.created_at DESC LIMIT 10`
      )
      .bind(phoneNorm || '__NO_PHONE__', emailLower || '__NO_EMAIL__')
      .all()
      .catch(() => ({ results: [] }));

    let matchedCustomer: any = null;
    for (const c of candidates?.results || []) {
      const valid = await verifyPasswordPbkdf2(password, String(c.password_hash));
      if (valid) {
        matchedCustomer = c;
        break;
      }
    }
    if (!matchedCustomer) {
      await recordAuthFailure(deps.db, rateKey, 5, 15);
      return fail(deps, 'Identifiants incorrects ou compte non encore activé.', 401);
    }
    await clearAuthFailures(deps.db, rateKey);
    const tenant = await getTenantById(deps.db, String(matchedCustomer.tenant_id));
    if (!tenant) return fail(deps, 'Pressing introuvable.', 404);

    const session = await createLpSession(deps.db, {
      tenantId: tenant.id,
      actorType: 'customer',
      actorId: String(matchedCustomer.id),
      request,
    });
    const memberships = await listCustomerMemberships(deps.db, matchedCustomer);
    const globalAccount = buildGlobalAccountPayload(matchedCustomer);
    return ok(deps, {
      token: session.token,
      expires_at: session.expiresAt,
      global_account: globalAccount,
      account: globalAccount,
      memberships,
      customer: sanitizeCustomerRow(matchedCustomer),
      tenant: sanitizePublicTenant(tenant),
    });
  }

  // 0c. SSO StudyCloud & Handoff vers le portail client
  if (path === '/api/pressing/auth/studycloud-sso' && method === 'POST') {
    const scUser = await deps.getAuthUser(request).catch(() => null);
    const scUserId = String(scUser?.userId || scUser?.id || '').trim();
    if (!scUserId) {
      return fail(deps, 'Session StudyCloud introuvable ou expirée.', 401);
    }
    const body: any = await request.json().catch(() => ({}));
    const requestedSlug = sanitizeSlug(body.slug || '');
    const emailLower = String(scUser?.email || '').trim().toLowerCase();
    const rawPhone = String(scUser?.phone || '').trim();
    const phoneNorm = normalizePhoneNumber(rawPhone);
    const nameParts = String(scUser?.name || scUser?.email || 'Client').trim().split(/\s+/);
    const firstName = nameParts[0] || 'Client';
    const lastName = nameParts.slice(1).join(' ');

    let targetTenant: any = requestedSlug ? await getTenantBySlug(deps.db, requestedSlug) : null;
    if (targetTenant && targetTenant.status !== 'active') targetTenant = null;

    // Sinon vérifier si l'utilisateur a déjà un compte client existant dans un pressing actif
    let primaryCustomer: any = null;
    if (!targetTenant) {
      const existing = await deps.db
        .prepare(
          `SELECT c.* FROM lp_customers c
           INNER JOIN lp_tenants t ON t.id = c.tenant_id
           WHERE c.status = 'active' AND t.status = 'active' AND (
             (c.email != '' AND LOWER(c.email) = ?)
             OR (c.phone_normalized != '' AND c.phone_normalized = ?)
           )
           ORDER BY c.last_visit_at DESC, c.created_at DESC LIMIT 1`
        )
        .bind(emailLower || '__NO_EMAIL__', phoneNorm || '__NO_PHONE__')
        .first()
        .catch(() => null);
      if (existing) {
        primaryCustomer = existing;
        targetTenant = await getTenantById(deps.db, String(existing.tenant_id));
      }
    }

    if (!targetTenant) {
      const ownRow = await deps.db
        .prepare("SELECT * FROM lp_tenants WHERE owner_user_id = ? AND status = 'active' LIMIT 1")
        .bind(scUserId)
        .first()
        .catch(() => null);
      if (ownRow) targetTenant = parseTenantRow(ownRow);
    }

    if (!targetTenant) {
      const anyRow = await deps.db
        .prepare("SELECT * FROM lp_tenants WHERE status = 'active' ORDER BY created_at DESC LIMIT 1")
        .first()
        .catch(() => null);
      if (anyRow) targetTenant = parseTenantRow(anyRow);
    }

    if (!targetTenant) {
      return fail(deps, 'Aucun pressing actif disponible pour le moment.', 404);
    }

    if (!primaryCustomer) {
      primaryCustomer = await ensureCustomerForUserAtTenant(deps.db, targetTenant, {
        firstName,
        lastName,
        phone: rawPhone,
        email: emailLower,
        accountStatus: 'active',
      });
    }

    const session = await createLpSession(deps.db, {
      tenantId: targetTenant.id,
      actorType: 'customer',
      actorId: String(primaryCustomer.id),
      request,
    });
    const memberships = await listCustomerMemberships(deps.db, primaryCustomer);
    const ownerKey = getClientOwnerKey(primaryCustomer);
    const stateRow = await deps.db
      .prepare('SELECT cart_json, preferences_json FROM lp_client_state WHERE owner_key = ? LIMIT 1')
      .bind(ownerKey)
      .first()
      .catch(() => null);
    let cart: any = null;
    let preferences: any = null;
    try {
      if (stateRow?.cart_json) cart = JSON.parse(String(stateRow.cart_json));
    } catch {}
    try {
      if (stateRow?.preferences_json) preferences = JSON.parse(String(stateRow.preferences_json));
    } catch {}

    const globalAccount = buildGlobalAccountPayload(primaryCustomer);
    return ok(deps, {
      token: session.token,
      expires_at: session.expiresAt,
      global_account: globalAccount,
      account: globalAccount,
      memberships,
      cart,
      preferences,
    });
  }

  if (path === '/api/pressing/auth/studycloud-handoff' && method === 'POST') {
    const scUser = await deps.getAuthUser(request).catch(() => null);
    const scUserId = String(scUser?.userId || scUser?.id || '').trim();
    if (!scUserId) return fail(deps, 'Session StudyCloud requise.', 401);
    const body: any = await request.json().catch(() => ({}));
    const token = await createHandoffToken(deps.db, 'studycloud_handoff', '', scUserId, {
      sc_user: {
        id: scUserId,
        email: String(scUser?.email || ''),
        name: String(scUser?.name || ''),
        phone: String(scUser?.phone || ''),
      },
      target_slug: sanitizeSlug(body.slug || ''),
      activation_token: String(body.activation_token || '').trim().slice(0, 120),
    });
    return ok(deps, { token });
  }

  if (path === '/api/pressing/auth/studycloud-handoff/exchange' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const rawToken = String(body.token || '').trim();
    if (!rawToken) return ok(deps, { active: false });
    const hnd = await consumeHandoffToken(deps.db, rawToken, 'studycloud_handoff');
    if (!hnd) return fail(deps, 'Jeton de connexion expiré ou déjà utilisé.', 410);

    const scUser = hnd.payload?.sc_user || {};
    const targetSlug = String(hnd.payload?.target_slug || '');
    let targetTenant: any = targetSlug ? await getTenantBySlug(deps.db, targetSlug) : null;
    if (!targetTenant || targetTenant.status !== 'active') {
      const anyRow = await deps.db
        .prepare("SELECT * FROM lp_tenants WHERE status = 'active' ORDER BY created_at DESC LIMIT 1")
        .first()
        .catch(() => null);
      if (anyRow) targetTenant = parseTenantRow(anyRow);
    }
    if (!targetTenant) return fail(deps, 'Aucun pressing actif disponible.', 404);

    const nameParts = String(scUser.name || scUser.email || 'Client').trim().split(/\s+/);
    const customer = await ensureCustomerForUserAtTenant(deps.db, targetTenant, {
      firstName: nameParts[0] || 'Client',
      lastName: nameParts.slice(1).join(' '),
      phone: String(scUser.phone || ''),
      email: String(scUser.email || ''),
      accountStatus: 'active',
    });
    const session = await createLpSession(deps.db, {
      tenantId: targetTenant.id,
      actorType: 'customer',
      actorId: String(customer.id),
      request,
    });
    const memberships = await listCustomerMemberships(deps.db, customer);
    const globalAccount = buildGlobalAccountPayload(customer);
    return ok(deps, {
      token: session.token,
      expires_at: session.expiresAt,
      global_account: globalAccount,
      account: globalAccount,
      memberships,
      target_slug: targetSlug,
      activation_token: String(hnd.payload?.activation_token || ''),
    });
  }

  if (path === '/api/pressing/auth/owner-preview-cookie' && method === 'POST') {
    return ok(deps, { active: false });
  }

  const ownerPreviewExch = path.match(/^\/api\/pressing\/public\/([^/]+)\/owner-preview-exchange$/);
  if (ownerPreviewExch && method === 'POST') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(ownerPreviewExch[1]));
    if (!tenant || tenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable.', 404);
    }
    const body: any = await request.json().catch(() => ({}));
    const rawToken = String(body.token || '').trim();
    const hnd = await consumeHandoffToken(deps.db, rawToken, 'owner_preview');
    if (!hnd || String(hnd.tenant_id) !== tenant.id) {
      return fail(deps, 'Lien d’aperçu expiré ou invalide.', 410);
    }
    const session = await createLpSession(deps.db, {
      tenantId: tenant.id,
      actorType: 'customer',
      actorId: String(hnd.actor_id),
      request,
    });
    return ok(deps, {
      active: true,
      token: session.token,
      expires_at: session.expiresAt,
      slug: tenant.slug,
      tenant: sanitizePublicTenant(tenant),
    });
  }

  const pubIdentifySlug = path.match(/^\/api\/pressing\/public\/([^/]+)\/identify$/);
  if (pubIdentifySlug && method === 'POST') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(pubIdentifySlug[1]));
    if (!tenant || tenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable.', 404);
    }
    const body: any = await request.json().catch(() => ({}));
    const identifier = String(body.identifier || body.phone || body.email || '').trim();
    const phoneNorm = normalizePhoneNumber(identifier);
    const emailLower = identifier.toLowerCase();
    const cust = await deps.db
      .prepare(
        `SELECT id, account_status, password_hash FROM lp_customers
         WHERE tenant_id = ? AND status = 'active' AND (
           (phone_normalized != '' AND phone_normalized = ?)
           OR (email != '' AND LOWER(email) = ?)
         )
         LIMIT 1`
      )
      .bind(tenant.id, phoneNorm || '__NO_PHONE__', emailLower || '__NO_EMAIL__')
      .first()
      .catch(() => null);
    return ok(deps, {
      exists: Boolean(cust),
      has_password: Boolean(cust?.password_hash),
      needs_activation: Boolean(cust && !cust.password_hash),
    });
  }

  // ==========================================================================
  // 1. PORTAIL PUBLIC DU PRESSING (/api/pressing/public/:slug/*) — SANS COMPTE STUDYCLOUD
  // ==========================================================================
  const pubBase = path.match(/^\/api\/pressing\/public\/([^/]+)$/);
  if (pubBase && method === 'GET') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(pubBase[1]));
    if (!tenant) return fail(deps, 'Ce pressing est introuvable.', 404);
    if (tenant.status !== 'active') {
      return fail(deps, 'Ce pressing est temporairement indisponible.', 403);
    }
    const [categories, services, garments, prices, boutiqueProducts] = await Promise.all([
      deps.db
        .prepare(
          'SELECT id, name, icon_key, sort_order FROM lp_garment_categories WHERE tenant_id = ? AND is_active = 1 ORDER BY sort_order ASC, name ASC'
        )
        .bind(tenant.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          'SELECT id, name, description, image_url, default_price_xof, duration_hours, conditions_text FROM lp_services WHERE tenant_id = ? AND is_active = 1 ORDER BY sort_order ASC, name ASC'
        )
        .bind(tenant.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT g.id, g.category_id, g.name, g.description, g.image_url, g.default_price_xof, c.name as category_name
           FROM lp_garments g
           LEFT JOIN lp_garment_categories c ON c.id = g.category_id AND c.tenant_id = g.tenant_id
           WHERE g.tenant_id = ? AND g.is_active = 1
           ORDER BY c.sort_order ASC, g.sort_order ASC, g.name ASC LIMIT 200`
        )
        .bind(tenant.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT id, garment_id, service_id, price_xof FROM lp_garment_service_prices WHERE tenant_id = ?')
        .bind(tenant.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT id, sku, name, category, image_url, description, sale_price_xof, compare_at_price_xof, stock_qty, unit_label
           FROM lp_products
           WHERE tenant_id = ? AND is_active = 1 AND (item_kind IS NULL OR item_kind = 'boutique')
           ORDER BY name ASC LIMIT 120`
        )
        .bind(tenant.id)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    return ok(deps, {
      tenant: sanitizePublicTenant(tenant),
      categories: categories?.results || [],
      services: services?.results || [],
      garments: garments?.results || [],
      prices: prices?.results || [],
      boutique_products: boutiqueProducts?.results || [],
    });
  }

  // 1a. LIEN TYPE 2 — Inscription autonome du client sur le lien public du pressing
  const pubReg = path.match(/^\/api\/pressing\/public\/([^/]+)\/register$/);
  if (pubReg && method === 'POST') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(pubReg[1]));
    if (!tenant || tenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable ou indisponible.', 404);
    }
    const ip = getClientIp(request);
    const rateKey = `pub_reg:${tenant.id}:${ip}`;
    const rl = await checkAuthRateLimit(deps.db, rateKey);
    if (!rl.allowed) {
      return fail(deps, `Trop de tentatives. Réessayez dans ${Math.ceil(rl.retryAfterSec / 60)} min.`, 429);
    }

    const body: any = await request.json().catch(() => ({}));
    const firstName = String(body.first_name || '').trim().slice(0, 80);
    const lastName = String(body.last_name || '').trim().slice(0, 80);
    const rawPhone = String(body.phone || '').trim();
    const phoneNorm = normalizePhoneNumber(rawPhone);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
    const password = String(body.password || '');
    const commune = String(body.commune || '').trim().slice(0, 80);
    const quartier = String(body.quartier || '').trim().slice(0, 80);
    const address = String(body.address || '').trim().slice(0, 200);

    if (!firstName || !phoneNorm || phoneNorm.replace(/\D/g, '').length < 8) {
      return fail(deps, 'Veuillez renseigner votre nom et un numéro de téléphone valide.', 400);
    }
    if (password.length < 6) {
      return fail(deps, 'Le mot de passe ou code d’accès doit contenir au moins 6 caractères.', 400);
    }

    // Anti-doublon strict par pressing sur le numéro normalisé
    const existing = await deps.db
      .prepare('SELECT id, account_status FROM lp_customers WHERE tenant_id = ? AND phone_normalized = ? LIMIT 1')
      .bind(tenant.id, phoneNorm)
      .first()
      .catch(() => null);
    if (existing) {
      await recordAuthFailure(deps.db, rateKey);
      return fail(
        deps,
        existing.account_status === 'pending_activation'
          ? 'Un compte existe déjà pour ce numéro dans ce pressing. Demandez votre lien d’activation ou contactez le comptoir.'
          : 'Un compte client existe déjà avec ce numéro de téléphone. Connectez-vous directement.',
        409
      );
    }

    const customerId = generateLpId('cust');
    const customerCode = await generateSequentialCode(deps.db, tenant.id, 'lp_customers', 'CL', false);
    const passwordHash = await hashPasswordPbkdf2(password);

    await deps.db
      .prepare(
        `INSERT INTO lp_customers (
          id, tenant_id, customer_code, first_name, last_name, phone, phone_normalized,
          email, commune, quartier, address, registration_mode, status, account_status, password_hash, last_visit_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'self', 'active', 'active', ?, CURRENT_TIMESTAMP)`
      )
      .bind(
        customerId,
        tenant.id,
        customerCode,
        firstName,
        lastName,
        rawPhone,
        phoneNorm,
        email,
        commune,
        quartier,
        address,
        passwordHash
      )
      .run();

    const qrToken = await ensureActiveCustomerQr(deps.db, tenant.id, customerId);
    const session = await createLpSession(deps.db, {
      tenantId: tenant.id,
      actorType: 'customer',
      actorId: customerId,
      request,
    });
    await clearAuthFailures(deps.db, rateKey);

    await logLpActivity(deps.db, {
      tenantId: tenant.id,
      actorType: 'customer',
      actorId: customerId,
      actorName: `${firstName} ${lastName}`.trim(),
      action: 'customer_self_registered',
      targetType: 'customer',
      targetId: customerId,
      summary: `Inscription autonome du client ${firstName} ${lastName} (${customerCode})`,
    });

    const created = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, tenant.id)
      .first();

    return ok(
      deps,
      {
        token: session.token,
        expires_at: session.expiresAt,
        customer: { ...sanitizeCustomerRow(created), qr_token: qrToken },
        tenant: sanitizePublicTenant(tenant),
      },
      201
    );
  }

  // 1b. LIEN TYPE 1 — Inspection du lien d'activation assisté (GET)
  const pubActMatch = path.match(/^\/api\/pressing\/public\/([^/]+)\/activate\/([^/]+)$/);
  if (pubActMatch && method === 'GET') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(pubActMatch[1]));
    if (!tenant || tenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable ou indisponible.', 404);
    }
    const ip = getClientIp(request);
    const actRateKey = `pub_act:${tenant.id}:${ip}`;
    const actRl = await checkAuthRateLimit(deps.db, actRateKey);
    if (!actRl.allowed) {
      return fail(deps, `Trop de tentatives. Réessayez dans ${Math.ceil(actRl.retryAfterSec / 60)} min.`, 429);
    }
    const rawToken = decodeURIComponent(pubActMatch[2]);
    const tokenHash = await sha256Hex(rawToken);
    const act = await deps.db
      .prepare(
        `SELECT * FROM lp_customer_activation_tokens WHERE tenant_id = ? AND token_hash = ? LIMIT 1`
      )
      .bind(tenant.id, tokenHash)
      .first()
      .catch(() => null);

    if (!act) {
      await recordAuthFailure(deps.db, actRateKey, 10, 15);
      return fail(deps, 'Lien d’activation invalide ou introuvable.', 404);
    }
    if (act.used_at !== null && act.used_at !== undefined) {
      return fail(
        deps,
        'Ce lien d’activation a déjà été utilisé. Connectez-vous avec votre téléphone et votre mot de passe.',
        410
      );
    }
    if (Number(act.expires_at || 0) <= Date.now()) {
      return fail(deps, 'Ce lien d’activation a expiré. Demandez un nouveau lien à votre pressing.', 410);
    }

    const customer = await deps.db
      .prepare('SELECT id, customer_code, first_name, last_name, phone, email, status FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(act.customer_id, tenant.id)
      .first()
      .catch(() => null);
    if (!customer || customer.status !== 'active') {
      return fail(deps, 'Compte client introuvable ou désactivé.', 404);
    }

    return ok(deps, {
      valid: true,
      expires_at: Number(act.expires_at),
      tenant: sanitizePublicTenant(tenant),
      customer: {
        customer_code: customer.customer_code,
        first_name: customer.first_name,
        last_name: customer.last_name,
        phone_masked: maskPhoneForTag(customer.phone),
        email: customer.email,
      },
    });
  }

  // 1c. LIEN TYPE 1 — Validation du lien d'activation (POST -> le client définit uniquement son mot de passe!)
  if (pubActMatch && method === 'POST') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(pubActMatch[1]));
    if (!tenant || tenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable ou indisponible.', 404);
    }
    const ip = getClientIp(request);
    const actRateKey = `pub_act:${tenant.id}:${ip}`;
    const actRl = await checkAuthRateLimit(deps.db, actRateKey);
    if (!actRl.allowed) {
      return fail(deps, `Trop de tentatives. Réessayez dans ${Math.ceil(actRl.retryAfterSec / 60)} min.`, 429);
    }
    const rawToken = decodeURIComponent(pubActMatch[2]);
    const tokenHash = await sha256Hex(rawToken);
    const body: any = await request.json().catch(() => ({}));
    const password = String(body.password || '');
    if (password.length < 6) {
      return fail(deps, 'Veuillez choisir un mot de passe d’au moins 6 caractères.', 400);
    }

    const act = await deps.db
      .prepare('SELECT * FROM lp_customer_activation_tokens WHERE tenant_id = ? AND token_hash = ? LIMIT 1')
      .bind(tenant.id, tokenHash)
      .first()
      .catch(() => null);
    if (!act) {
      await recordAuthFailure(deps.db, actRateKey, 10, 15);
      return fail(deps, 'Lien d’activation invalide.', 404);
    }
    if (act.used_at !== null && act.used_at !== undefined) {
      return fail(deps, 'Ce lien d’activation a déjà été utilisé.', 410);
    }
    if (Number(act.expires_at || 0) <= Date.now()) {
      return fail(deps, 'Ce lien d’activation a expiré. Demandez un nouveau lien au pressing.', 410);
    }
    await clearAuthFailures(deps.db, actRateKey);

    // Consommation atomique du jeton à usage unique
    const consumeRes = await deps.db
      .prepare(
        'UPDATE lp_customer_activation_tokens SET used_at = ? WHERE id = ? AND tenant_id = ? AND used_at IS NULL'
      )
      .bind(Date.now(), act.id, tenant.id)
      .run();
    if (Number(consumeRes?.meta?.changes || 0) === 0) {
      return fail(deps, 'Ce lien d’activation a déjà été consommé.', 410);
    }

    const passwordHash = await hashPasswordPbkdf2(password);
    await deps.db
      .prepare(
        `UPDATE lp_customers
         SET password_hash = ?, account_status = 'active', last_visit_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(passwordHash, act.customer_id, tenant.id)
      .run();

    const qrToken = await ensureActiveCustomerQr(deps.db, tenant.id, String(act.customer_id));
    const session = await createLpSession(deps.db, {
      tenantId: tenant.id,
      actorType: 'customer',
      actorId: String(act.customer_id),
      request,
    });

    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(act.customer_id, tenant.id)
      .first();

    await logLpActivity(deps.db, {
      tenantId: tenant.id,
      actorType: 'customer',
      actorId: String(act.customer_id),
      actorName: `${customer?.first_name || ''} ${customer?.last_name || ''}`.trim(),
      action: 'customer_account_activated',
      targetType: 'customer',
      targetId: String(act.customer_id),
      summary: `Activation du compte client ${customer?.customer_code || ''} via lien unique`,
    });

    return ok(deps, {
      token: session.token,
      expires_at: session.expiresAt,
      customer: { ...sanitizeCustomerRow(customer), qr_token: qrToken },
      tenant: sanitizePublicTenant(tenant),
    });
  }

  // 1d. Connexion client (/api/pressing/public/:slug/login)
  const pubLogin = path.match(/^\/api\/pressing\/public\/([^/]+)\/login$/);
  if (pubLogin && method === 'POST') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(pubLogin[1]));
    if (!tenant || tenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable ou indisponible.', 404);
    }
    const body: any = await request.json().catch(() => ({}));
    const identifier = String(body.identifier || body.phone || body.email || '').trim();
    const password = String(body.password || '');
    const ip = getClientIp(request);
    const rateKey = `cust_login:${tenant.id}:${ip}:${identifier.toLowerCase().slice(0, 48)}`;
    const ipRateKey = `ip_cust_login:${tenant.id}:${ip}`;
    const [rl, ipRl] = await Promise.all([
      checkAuthRateLimit(deps.db, rateKey),
      checkAuthRateLimit(deps.db, ipRateKey),
    ]);
    if (!rl.allowed || !ipRl.allowed) {
      const waitSec = Math.max(rl.retryAfterSec, ipRl.retryAfterSec);
      return fail(
        deps,
        `Trop de tentatives échouées. Compte temporairement verrouillé (${Math.ceil(waitSec / 60)} min).`,
        429
      );
    }
    if (!identifier || !password) {
      return fail(deps, 'Téléphone (ou e-mail) et mot de passe requis.', 400);
    }

    const phoneNorm = normalizePhoneNumber(identifier);
    const emailLower = identifier.toLowerCase();
    const customer = await deps.db
      .prepare(
        `SELECT * FROM lp_customers
         WHERE tenant_id = ? AND (
           (phone_normalized != '' AND phone_normalized = ?)
           OR (email != '' AND LOWER(email) = ?)
           OR (customer_code != '' AND LOWER(customer_code) = ?)
         )
         LIMIT 1`
      )
      .bind(tenant.id, phoneNorm || '__NO_PHONE__', emailLower || '__NO_EMAIL__', emailLower || '__NO_CODE__')
      .first()
      .catch(() => null);

    if (!customer || !customer.password_hash) {
      await Promise.all([
        recordAuthFailure(deps.db, rateKey, 5, 15),
        recordAuthFailure(deps.db, ipRateKey, 15, 15),
      ]);
      return fail(deps, 'Identifiants incorrects ou compte non encore activé.', 401);
    }
    if (customer.status !== 'active') {
      return fail(deps, 'Ce compte client est désactivé. Contactez votre pressing.', 403);
    }
    const valid = await verifyPasswordPbkdf2(password, String(customer.password_hash));
    if (!valid) {
      await Promise.all([
        recordAuthFailure(deps.db, rateKey, 5, 15),
        recordAuthFailure(deps.db, ipRateKey, 15, 15),
      ]);
      return fail(deps, 'Identifiants incorrects.', 401);
    }

    await clearAuthFailures(deps.db, rateKey);
    await deps.db
      .prepare('UPDATE lp_customers SET last_visit_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
      .bind(customer.id, tenant.id)
      .run()
      .catch(() => {});

    const qrToken = await ensureActiveCustomerQr(deps.db, tenant.id, String(customer.id));
    const session = await createLpSession(deps.db, {
      tenantId: tenant.id,
      actorType: 'customer',
      actorId: String(customer.id),
      request,
    });

    return ok(deps, {
      token: session.token,
      expires_at: session.expiresAt,
      customer: { ...sanitizeCustomerRow(customer), qr_token: qrToken },
      tenant: sanitizePublicTenant(tenant),
    });
  }

  // 1e. Connexion employé du pressing (/api/pressing/public/:slug/staff-login)
  const staffLogin = path.match(/^\/api\/pressing\/public\/([^/]+)\/staff-login$/);
  if (staffLogin && method === 'POST') {
    const tenant = await getTenantBySlug(deps.db, decodeURIComponent(staffLogin[1]));
    if (!tenant || tenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable ou indisponible.', 404);
    }
    const body: any = await request.json().catch(() => ({}));
    const identifier = String(body.identifier || body.login || '').trim().toLowerCase();
    const password = String(body.password || '');
    const ip = getClientIp(request);
    const rateKey = `staff_login:${tenant.id}:${ip}:${identifier.slice(0, 48)}`;
    const ipRateKey = `ip_staff_login:${tenant.id}:${ip}`;
    const [rl, ipRl] = await Promise.all([
      checkAuthRateLimit(deps.db, rateKey),
      checkAuthRateLimit(deps.db, ipRateKey),
    ]);
    if (!rl.allowed || !ipRl.allowed) {
      const waitSec = Math.max(rl.retryAfterSec, ipRl.retryAfterSec);
      return fail(
        deps,
        `Trop de tentatives échouées. Réessayez dans ${Math.ceil(waitSec / 60)} min.`,
        429
      );
    }
    if (!identifier || !password) {
      return fail(deps, 'Identifiant et mot de passe requis.', 400);
    }
    const staffPhoneNorm = normalizePhoneNumber(identifier);
    const emp = await deps.db
      .prepare(
        `SELECT * FROM lp_employees
         WHERE tenant_id = ? AND (
           LOWER(login_identifier) = ?
           OR (email != '' AND LOWER(email) = ?)
           OR (phone != '' AND phone = ?)
         )
         LIMIT 1`
      )
      .bind(tenant.id, identifier, identifier, staffPhoneNorm || '__NO_PHONE__')
      .first()
      .catch(() => null);

    if (!emp || !emp.password_hash) {
      await Promise.all([
        recordAuthFailure(deps.db, rateKey, 5, 15),
        recordAuthFailure(deps.db, ipRateKey, 15, 15),
      ]);
      return fail(deps, 'Identifiant ou mot de passe employé invalide.', 401);
    }
    if (emp.status !== 'active') {
      return fail(deps, 'Votre compte employé est suspendu ou désactivé.', 403);
    }
    const valid = await verifyPasswordPbkdf2(password, String(emp.password_hash));
    if (!valid) {
      await Promise.all([
        recordAuthFailure(deps.db, rateKey, 5, 15),
        recordAuthFailure(deps.db, ipRateKey, 15, 15),
      ]);
      return fail(deps, 'Identifiant ou mot de passe employé invalide.', 401);
    }
    await clearAuthFailures(deps.db, rateKey);
    await deps.db
      .prepare('UPDATE lp_employees SET last_login_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
      .bind(emp.id, tenant.id)
      .run()
      .catch(() => {});

    const session = await createLpSession(deps.db, {
      tenantId: tenant.id,
      actorType: 'employee',
      actorId: String(emp.id),
      request,
    });
    const safeEmp = { ...emp };
    delete safeEmp.password_hash;

    return ok(deps, {
      token: session.token,
      expires_at: session.expiresAt,
      employee: safeEmp,
      tenant: sanitizePublicTenant(tenant),
    });
  }

  // 1f. Déconnexion session client ou employé
  if (path === '/api/pressing/auth/logout' && method === 'POST') {
    const token =
      extractBearerToken(request, 'X-LP-Client-Token') ||
      extractBearerToken(request, 'X-LP-Staff-Token');
    if (token) await revokeLpSession(deps.db, token);
    return ok(deps, { ok: true });
  }

  // ==========================================================================
  // 2. ROUTES SUPER-ADMIN PLATEFORME (/api/pressing/superadmin/*)
  // ==========================================================================
  if (path.startsWith('/api/pressing/superadmin/')) {
    const isAdmin = deps.verifyAdminApiAuth
      ? await deps.verifyAdminApiAuth(request, deps.rawEnv).catch(() => false)
      : false;
    if (!isAdmin) {
      return fail(deps, 'Accès super-administrateur DKD requis.', 403);
    }
    if (path === '/api/pressing/superadmin/overview' && method === 'GET') {
      const tenants = await deps.db
        .prepare(
          `SELECT t.*,
            (SELECT COUNT(*) FROM lp_customers c WHERE c.tenant_id = t.id) as customers_count,
            (SELECT COUNT(*) FROM lp_orders o WHERE o.tenant_id = t.id) as orders_count,
            (SELECT COALESCE(SUM(p.amount_xof), 0) FROM lp_payments p WHERE p.tenant_id = t.id AND p.status = 'confirmed') as collected_xof
           FROM lp_tenants t ORDER BY t.created_at DESC LIMIT 200`
        )
        .all()
        .catch(() => ({ results: [] }));
      const list = tenants?.results || [];
      return ok(deps, {
        stats: {
          total_tenants: list.length,
          active_tenants: list.filter((t: any) => t.status === 'active').length,
          suspended_tenants: list.filter((t: any) => t.status !== 'active').length,
          total_customers: list.reduce((s: number, t: any) => s + Number(t.customers_count || 0), 0),
          total_orders: list.reduce((s: number, t: any) => s + Number(t.orders_count || 0), 0),
          total_collected_xof: list.reduce((s: number, t: any) => s + Number(t.collected_xof || 0), 0),
        },
        tenants: list,
      });
    }
    const saPatch = path.match(/^\/api\/pressing\/superadmin\/tenants\/([^/]+)$/);
    if (saPatch && method === 'PATCH') {
      const targetId = decodeURIComponent(saPatch[1]);
      const body: any = await request.json().catch(() => ({}));
      const status = body.status === 'suspended' ? 'suspended' : 'active';
      const reason = String(body.suspension_reason || '').trim().slice(0, 240);
      await deps.db
        .prepare(
          'UPDATE lp_tenants SET status = ?, suspension_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
        )
        .bind(status, reason, targetId)
        .run();
      return ok(deps, { ok: true, id: targetId, status });
    }
    return fail(deps, 'Endpoint super-admin introuvable.', 404);
  }

  // ==========================================================================
  // ROUTES PROTÉGÉES ADMINISTRATION PRESSING (PROPRIÉTAIRE STUDYCLOUD OU EMPLOYÉ)
  // ==========================================================================
  const isCoreAdminPath =
    path === '/api/pressing/tenant' ||
    path === '/api/pressing/tenant/media' ||
    path === '/api/pressing/tenant/preview-client-session' ||
    path.startsWith('/api/pressing/customers') ||
    path.startsWith('/api/pressing/qr/') ||
    path.startsWith('/api/pressing/employees') ||
    path === '/api/pressing/activity-logs' ||
    path === '/api/pressing/search';

  if (!isCoreAdminPath) return null;

  const auth = await resolveStaffOrOwnerActor(request, deps);
  if (auth.errorResponse || !auth.actor) return auth.errorResponse!;
  const actor: LpStaffActor = auth.actor;

  // --------------------------------------------------------------------------
  // 3. PROFIL, PARAMÈTRES & PERSONNALISATION DU PRESSING (TENANT)
  // --------------------------------------------------------------------------
  if (path === '/api/pressing/tenant' && method === 'GET') {
    const publicBase = `${getFrontendBaseUrl(deps)}/pressing/${actor.tenant.slug}`;
    return ok(deps, {
      tenant: actor.tenant,
      actor: {
        kind: actor.kind,
        id: actor.id,
        role: actor.role,
        display_name: actor.displayName,
        email: actor.email,
        permissions: actor.permissions,
      },
      public_portal_url: publicBase,
    });
  }

  if (path === '/api/pressing/tenant/preview-client-session' && method === 'POST') {
    const nameParts = String(actor.displayName || actor.tenant.name || 'Propriétaire').trim().split(/\s+/);
    const previewCustomer = await ensureCustomerForUserAtTenant(deps.db, actor.tenant, {
      firstName: nameParts[0] || 'Propriétaire',
      lastName: nameParts.slice(1).join(' '),
      phone: actor.phone || actor.tenant.phone || '',
      email: actor.email || actor.tenant.email || '',
      accountStatus: 'active',
    });
    const session = await createLpSession(deps.db, {
      tenantId: actor.tenantId,
      actorType: 'customer',
      actorId: String(previewCustomer.id),
      request,
    });
    const previewHandoffToken = await createHandoffToken(
      deps.db,
      'owner_preview',
      actor.tenantId,
      String(previewCustomer.id),
      { slug: actor.tenant.slug }
    );
    return ok(deps, {
      token: session.token,
      expires_at: session.expiresAt,
      preview_handoff_token: previewHandoffToken,
      slug: actor.tenant.slug,
      tenant: sanitizePublicTenant(actor.tenant),
    });
  }

  if (path === '/api/pressing/tenant' && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_settings', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));

    const name = String(body.name ?? actor.tenant.name).trim().slice(0, 100) || 'Lava Pressing';
    const tagline = String(body.tagline ?? actor.tenant.tagline).trim().slice(0, 140);
    const description = String(body.description ?? actor.tenant.description).trim().slice(0, 600);
    const logoUrl =
      body.logo_url !== undefined ? sanitizeMediaUrl(body.logo_url, '') : sanitizeMediaUrl(actor.tenant.logo_url, '');
    const coverUrl =
      body.cover_url !== undefined
        ? sanitizeMediaUrl(body.cover_url, '/assets/lava-pressing/img-02-dashboard-hero.jpg')
        : sanitizeMediaUrl(actor.tenant.cover_url, '/assets/lava-pressing/img-02-dashboard-hero.jpg');
    const primaryColor = sanitizeHexColor(body.primary_color, actor.tenant.primary_color || '#F97316');
    const secondaryColor = sanitizeHexColor(body.secondary_color, actor.tenant.secondary_color || '#111827');
    const accentColor = sanitizeHexColor(body.accent_color, actor.tenant.accent_color || '#FB923C');
    const clientBgColor = sanitizeHexColor(body.client_bg_color, actor.tenant.client_bg_color || '#F8FAFC');
    const phone = String(body.phone ?? actor.tenant.phone).trim().slice(0, 40);
    const whatsapp = String(body.whatsapp ?? actor.tenant.whatsapp).trim().slice(0, 40);
    const email = String(body.email ?? actor.tenant.email).trim().slice(0, 120);
    const address = String(body.address ?? actor.tenant.address).trim().slice(0, 240);
    const commune = String(body.commune ?? actor.tenant.commune).trim().slice(0, 100);
    const openingHours = String(body.opening_hours ?? actor.tenant.opening_hours).trim().slice(0, 140);
    const orderPrefix =
      String(body.order_prefix ?? actor.tenant.order_prefix)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6) || 'LP';
    const defaultTurnaround = Math.max(4, Math.min(360, Math.round(Number(body.default_turnaround_hours ?? actor.tenant.default_turnaround_hours) || 48)));
    const receiptFooter = String(body.receipt_footer ?? actor.tenant.receipt_footer).trim().slice(0, 320);

    let nextSlug = actor.tenant.slug;
    if (body.slug && sanitizeSlug(body.slug) !== actor.tenant.slug) {
      const candidate = sanitizeSlug(body.slug);
      const conflict = await deps.db
        .prepare('SELECT id FROM lp_tenants WHERE slug = ? AND id != ? LIMIT 1')
        .bind(candidate, actor.tenantId)
        .first()
        .catch(() => null);
      if (conflict) {
        return fail(deps, 'Ce lien personnalisé (slug) est déjà utilisé par un autre pressing.', 409);
      }
      nextSlug = candidate;
    }

    const rawCurrency =
      body.currency ??
      (body.settings && typeof body.settings === 'object' ? body.settings.currency : undefined) ??
      actor.tenant.currency;
    const nextCurrency = String(rawCurrency || 'FCFA').trim().slice(0, 12) || 'FCFA';

    const rawSettings = body.settings && typeof body.settings === 'object' ? body.settings : {};
    const mergedRaw = {
      ...actor.tenant.settings,
      ...rawSettings,
      currency: nextCurrency,
    };
    const hasMapsUpdate =
      rawSettings.maps_url !== undefined ||
      rawSettings.latitude !== undefined ||
      rawSettings.longitude !== undefined;
    const normalizedMap = normalizeMapsLocationInput(
      mergedRaw.maps_url,
      rawSettings.maps_url !== undefined && rawSettings.latitude === undefined ? null : mergedRaw.latitude,
      rawSettings.maps_url !== undefined && rawSettings.longitude === undefined ? null : mergedRaw.longitude
    );
    const mergedSettings = {
      ...mergedRaw,
      show_address_map: mergedRaw.show_address_map !== false,
      ...(hasMapsUpdate
        ? {
            maps_url: normalizedMap.maps_url,
            latitude: normalizedMap.latitude,
            longitude: normalizedMap.longitude,
          }
        : {}),
    };

    await deps.db
      .prepare(
        `UPDATE lp_tenants SET
          slug = ?, name = ?, tagline = ?, description = ?, logo_url = ?, cover_url = ?,
          primary_color = ?, secondary_color = ?, accent_color = ?, client_bg_color = ?,
          phone = ?, whatsapp = ?, email = ?, address = ?, commune = ?, opening_hours = ?,
          currency = ?, order_prefix = ?, default_turnaround_hours = ?, receipt_footer = ?, settings_json = ?,
          updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind(
        nextSlug,
        name,
        tagline,
        description,
        logoUrl,
        coverUrl,
        primaryColor,
        secondaryColor,
        accentColor,
        clientBgColor,
        phone,
        whatsapp,
        email,
        address,
        commune,
        openingHours,
        nextCurrency,
        orderPrefix,
        defaultTurnaround,
        receiptFooter,
        JSON.stringify(mergedSettings),
        actor.tenantId
      )
      .run();

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'tenant_settings_updated',
      targetType: 'tenant',
      targetId: actor.tenantId,
      summary: `Mise à jour des paramètres et de l'identité visuelle (${name})`,
    });

    const updated = await deps.db
      .prepare('SELECT * FROM lp_tenants WHERE id = ? LIMIT 1')
      .bind(actor.tenantId)
      .first();
    const parsed = parseTenantRow(updated);
    return ok(deps, {
      tenant: parsed,
      public_portal_url: `${getFrontendBaseUrl(deps)}/pressing/${parsed.slug}`,
    });
  }

  // Upload média (logo / couverture / vêtement / produit / photos dépôt) vers R2 avec dossiers dédiés, magic bytes & quota
  if (path === '/api/pressing/tenant/media' && method === 'POST') {
    const canUpload =
      actor.permissions.manage_settings ||
      actor.permissions.manage_catalog ||
      actor.permissions.manage_boutique ||
      actor.permissions.manage_orders;
    if (!canUpload) return fail(deps, 'Permission de téléversement requise.', 403);
    if (!deps.bucket) return fail(deps, 'Stockage des images temporairement indisponible.', 503);

    const formData = await request.formData().catch(() => null);
    const file = formData?.get('file') as File | null;
    const rawSlot = String(formData?.get('slot') || 'asset').toLowerCase().replace(/[^a-z0-9_-]/gi, '').slice(0, 24);
    const folderMap: Record<string, string> = {
      logo: 'logos',
      cover: 'covers',
      garment: 'garments',
      service: 'services',
      product: 'products',
      deposit: 'deposits',
    };
    const folder = folderMap[rawSlot] || 'assets';
    if (!file || typeof file.arrayBuffer !== 'function') {
      return fail(deps, 'Fichier image requis.', 400);
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 5 * 1024 * 1024) {
      return fail(deps, 'Image invalide ou supérieure à 5 Mo.', 400);
    }
    const magic = ALLOWED_IMAGE_MAGIC(buf);
    if (!magic) {
      return fail(deps, 'Format non autorisé. Utilisez JPG, PNG ou WebP.', 400);
    }
    if (deps.checkStorageQuota && actor.studyCloudUserId) {
      const q = await deps.checkStorageQuota(actor.studyCloudUserId, buf.byteLength).catch(() => ({ allowed: true }));
      if (q && q.allowed === false) {
        return fail(deps, q.error || 'Quota de stockage StudyCloud atteint.', 413);
      }
    }

    const fileName = `${rawSlot}_${Date.now()}_${generateRandomToken(6)}.${magic.ext}`;
    const r2SubPath = `${folder}/${fileName}`;
    const r2Key = `pressing/${actor.tenantId}/${r2SubPath}`;
    await deps.bucket.put(r2Key, buf, {
      httpMetadata: { contentType: magic.mime },
    });
    if (deps.recalculateUserStorage && actor.studyCloudUserId) {
      await deps.recalculateUserStorage(actor.studyCloudUserId).catch(() => {});
    }
    const publicUrl = `${url.origin}/api/pressing/media/${encodeURIComponent(actor.tenantId)}/${encodeURIComponent(folder)}/${encodeURIComponent(fileName)}`;
    return ok(deps, { url: publicUrl, folder, size_bytes: buf.byteLength, mime: magic.mime }, 201);
  }

  // --------------------------------------------------------------------------
  // 4. GESTION DES CLIENTS (LISTE, CRÉATION, FICHE, LIENS ACTIVATION, QR CODE)
  // --------------------------------------------------------------------------
  if (path === '/api/pressing/customers' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_customers', deps) && requirePerm(actor, 'manage_orders', deps);
    if (denied && !actor.permissions.manage_payments && !actor.permissions.manage_pickups) {
      return fail(deps, 'Accès clients non autorisé pour votre rôle.', 403);
    }

    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const status = String(url.searchParams.get('status') || '').trim();
    const debtOnly = url.searchParams.get('debt_only') === '1';

    let sql = `
      SELECT c.*,
        (SELECT qr.qr_token FROM lp_customer_qr_codes qr WHERE qr.tenant_id = c.tenant_id AND qr.customer_id = c.id AND qr.is_active = 1 ORDER BY qr.created_at DESC LIMIT 1) as qr_token,
        (SELECT COUNT(*) FROM lp_orders o WHERE o.tenant_id = c.tenant_id AND o.customer_id = c.id AND o.status != 'cancelled') as orders_count,
        (SELECT COALESCE(SUM(o.total_xof), 0) FROM lp_orders o WHERE o.tenant_id = c.tenant_id AND o.customer_id = c.id AND o.status != 'cancelled') as total_spent_xof,
        (SELECT COALESCE(SUM(o.balance_xof), 0) FROM lp_orders o WHERE o.tenant_id = c.tenant_id AND o.customer_id = c.id AND o.status != 'cancelled' AND o.balance_xof > 0) as debt_xof
      FROM lp_customers c
      WHERE c.tenant_id = ?
    `;
    const binds: any[] = [actor.tenantId];
    if (status === 'active' || status === 'inactive') {
      sql += ' AND c.status = ?';
      binds.push(status);
    }
    if (q) {
      sql += ` AND (LOWER(c.first_name) LIKE ? OR LOWER(c.last_name) LIKE ? OR c.phone LIKE ? OR c.phone_normalized LIKE ? OR LOWER(c.customer_code) LIKE ? OR LOWER(c.email) LIKE ?)`;
      const like = `%${q}%`;
      binds.push(like, like, like, like, like, like);
    }
    sql += ' ORDER BY c.created_at DESC LIMIT 300';

    const res = await deps.db.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }));
    let rows = (res?.results || []).map(sanitizeCustomerRow);
    if (debtOnly) {
      rows = rows.filter((r: any) => Number(r.debt_xof || 0) > 0);
    }
    return ok(deps, {
      customers: rows,
      public_portal_url: `${getFrontendBaseUrl(deps)}/pressing/${actor.tenant.slug}`,
    });
  }

  if (path === '/api/pressing/customers' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_customers', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const firstName = String(body.first_name || '').trim().slice(0, 80);
    const lastName = String(body.last_name || '').trim().slice(0, 80);
    const rawPhone = String(body.phone || '').trim();
    const phoneNorm = normalizePhoneNumber(rawPhone);
    if (!firstName || !phoneNorm || phoneNorm.replace(/\D/g, '').length < 8) {
      return fail(deps, 'Le nom et un numéro de téléphone valide sont obligatoires.', 400);
    }

    // Anti-doublon dans le même pressing
    const dup = await deps.db
      .prepare('SELECT id, customer_code, first_name, last_name FROM lp_customers WHERE tenant_id = ? AND phone_normalized = ? LIMIT 1')
      .bind(actor.tenantId, phoneNorm)
      .first()
      .catch(() => null);
    if (dup) {
      return fail(
        deps,
        `Un client possède déjà ce numéro dans votre pressing (${dup.first_name} ${dup.last_name} — ${dup.customer_code}).`,
        409
      );
    }

    const customerId = generateLpId('cust');
    const customerCode = await generateSequentialCode(deps.db, actor.tenantId, 'lp_customers', 'CL', false);
    const secondaryPhone = String(body.secondary_phone || '').trim().slice(0, 40);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
    const commune = String(body.commune || '').trim().slice(0, 80);
    const quartier = String(body.quartier || '').trim().slice(0, 80);
    const address = String(body.address || '').trim().slice(0, 220);
    const birthDate = String(body.birth_date || '').trim().slice(0, 20);
    const notes = String(body.notes || '').trim().slice(0, 600);
    const consent = body.notification_consent === false ? 0 : 1;

    await deps.db
      .prepare(
        `INSERT INTO lp_customers (
          id, tenant_id, customer_code, first_name, last_name, phone, phone_normalized,
          secondary_phone, email, commune, quartier, address, birth_date, notes,
          notification_consent, registration_mode, status, account_status, last_visit_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'assisted', 'active', 'pending_activation', CURRENT_TIMESTAMP)`
      )
      .bind(
        customerId,
        actor.tenantId,
        customerCode,
        firstName,
        lastName,
        rawPhone,
        phoneNorm,
        secondaryPhone,
        email,
        commune,
        quartier,
        address,
        birthDate,
        notes,
        consent
      )
      .run();

    const qrToken = await ensureActiveCustomerQr(deps.db, actor.tenantId, customerId);
    const act = await createSingleUseActivationToken(deps.db, actor.tenantId, customerId, actor.id, 72);
    const activationUrl = `${getFrontendBaseUrl(deps)}/pressing/${actor.tenant.slug}?activate=${encodeURIComponent(act.rawToken)}`;
    const whatsappActivationUrl = buildWhatsAppLink(
      phoneNorm,
      `Bonjour ${firstName}, bienvenue chez ${actor.tenant.name} ! Activez votre espace client personnel (suivi de vos vêtements, factures et QR Code) en définissant votre mot de passe ici : ${activationUrl}`
    );

    const created = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first();

    // Si email renseigné, envoyer un email d'invitation d'activation sécurisé (sans mot de passe en clair)
    if (email) {
      await dispatchLpNotification(deps.db, deps.rawEnv, actor.tenant, created, {
        eventType: 'account_activation',
        title: `Activez votre espace client — ${actor.tenant.name}`,
        message: `Bonjour ${firstName}, votre compte client (${customerCode}) a été créé chez ${actor.tenant.name}. Cliquez sur ce lien personnel (valable 72h, usage unique) pour définir votre mot de passe : ${activationUrl}`,
        sendEmail: true,
      });
    }

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'customer_created',
      targetType: 'customer',
      targetId: customerId,
      summary: `Création du client ${firstName} ${lastName} (${customerCode})`,
    });

    return ok(
      deps,
      {
        customer: { ...sanitizeCustomerRow(created), qr_token: qrToken },
        activation_link: activationUrl,
        activation_token: act.rawToken,
        activation_expires_at: act.expiresAt,
        whatsapp_activation_url: whatsappActivationUrl,
      },
      201
    );
  }

  // Fiche détaillée client
  const custDetail = path.match(/^\/api\/pressing\/customers\/([^/]+)$/);
  if (custDetail && method === 'GET') {
    const customerId = decodeURIComponent(custDetail[1]);
    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!customer) return fail(deps, 'Client introuvable dans votre pressing.', 404);

    const qrToken = await ensureActiveCustomerQr(deps.db, actor.tenantId, customerId);
    const [ordersRes, paymentsRes, invoicesRes, notifsRes] = await Promise.all([
      deps.db
        .prepare('SELECT * FROM lp_orders WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 100')
        .bind(actor.tenantId, customerId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_payments WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 100')
        .bind(actor.tenantId, customerId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_invoices WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 100')
        .bind(actor.tenantId, customerId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_notifications WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 50')
        .bind(actor.tenantId, customerId)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const orders = ordersRes?.results || [];
    const activeOrders = orders.filter((o: any) => !['picked_up', 'cancelled'].includes(o.status));
    const totalSpent = orders
      .filter((o: any) => o.status !== 'cancelled')
      .reduce((s: number, o: any) => s + Number(o.total_xof || 0), 0);
    const totalDebt = orders
      .filter((o: any) => o.status !== 'cancelled' && Number(o.balance_xof || 0) > 0)
      .reduce((s: number, o: any) => s + Number(o.balance_xof || 0), 0);

    return ok(deps, {
      customer: { ...sanitizeCustomerRow(customer), qr_token: qrToken },
      summary: {
        orders_count: orders.filter((o: any) => o.status !== 'cancelled').length,
        active_orders_count: activeOrders.length,
        total_spent_xof: totalSpent,
        debt_xof: totalDebt,
      },
      orders,
      payments: paymentsRes?.results || [],
      invoices: invoicesRes?.results || [],
      notifications: notifsRes?.results || [],
    });
  }

  if (custDetail && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_customers', deps);
    if (denied) return denied;
    const customerId = decodeURIComponent(custDetail[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Client introuvable.', 404);

    const body: any = await request.json().catch(() => ({}));
    const firstName = String(body.first_name ?? existing.first_name).trim().slice(0, 80);
    const lastName = String(body.last_name ?? existing.last_name).trim().slice(0, 80);
    const rawPhone = String(body.phone ?? existing.phone).trim();
    const phoneNorm = normalizePhoneNumber(rawPhone);
    if (!firstName || !phoneNorm) return fail(deps, 'Nom et téléphone requis.', 400);

    if (phoneNorm !== existing.phone_normalized) {
      const dup = await deps.db
        .prepare('SELECT id FROM lp_customers WHERE tenant_id = ? AND phone_normalized = ? AND id != ? LIMIT 1')
        .bind(actor.tenantId, phoneNorm, customerId)
        .first()
        .catch(() => null);
      if (dup) return fail(deps, 'Ce numéro de téléphone appartient déjà à un autre client.', 409);
    }

    await deps.db
      .prepare(
        `UPDATE lp_customers SET
          first_name = ?, last_name = ?, phone = ?, phone_normalized = ?,
          secondary_phone = ?, email = ?, commune = ?, quartier = ?, address = ?,
          birth_date = ?, notes = ?, notification_consent = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        firstName,
        lastName,
        rawPhone,
        phoneNorm,
        String(body.secondary_phone ?? existing.secondary_phone ?? '').trim().slice(0, 40),
        String(body.email ?? existing.email ?? '').trim().toLowerCase().slice(0, 120),
        String(body.commune ?? existing.commune ?? '').trim().slice(0, 80),
        String(body.quartier ?? existing.quartier ?? '').trim().slice(0, 80),
        String(body.address ?? existing.address ?? '').trim().slice(0, 220),
        String(body.birth_date ?? existing.birth_date ?? '').trim().slice(0, 20),
        String(body.notes ?? existing.notes ?? '').trim().slice(0, 600),
        body.notification_consent === undefined ? existing.notification_consent : body.notification_consent ? 1 : 0,
        customerId,
        actor.tenantId
      )
      .run();

    const updated = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first();
    return ok(deps, { customer: sanitizeCustomerRow(updated) });
  }

  // Générer un nouveau lien d'activation à usage unique (LIEN TYPE 1)
  const custAct = path.match(/^\/api\/pressing\/customers\/([^/]+)\/activation-link$/);
  if (custAct && method === 'POST') {
    const denied = requirePerm(actor, 'manage_customers', deps);
    if (denied) return denied;
    const customerId = decodeURIComponent(custAct[1]);
    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!customer) return fail(deps, 'Client introuvable.', 404);

    const act = await createSingleUseActivationToken(deps.db, actor.tenantId, customerId, actor.id, 72);
    const activationUrl = `${getFrontendBaseUrl(deps)}/pressing/${actor.tenant.slug}?activate=${encodeURIComponent(act.rawToken)}`;
    const whatsappUrl = buildWhatsAppLink(
      String(customer.phone_normalized || customer.phone),
      `Bonjour ${customer.first_name}, voici votre lien sécurisé pour activer ou accéder à votre espace client ${actor.tenant.name} : ${activationUrl}`
    );

    return ok(deps, {
      activation_link: activationUrl,
      activation_token: act.rawToken,
      expires_at: act.expiresAt,
      whatsapp_url: whatsappUrl,
    });
  }

  // Régénérer QR Code client (révoque l'ancien jeton)
  const custQrRegen = path.match(/^\/api\/pressing\/customers\/([^/]+)\/qr\/regenerate$/);
  if (custQrRegen && method === 'POST') {
    const denied = requirePerm(actor, 'manage_customers', deps);
    if (denied) return denied;
    const customerId = decodeURIComponent(custQrRegen[1]);
    const customer = await deps.db
      .prepare('SELECT id FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!customer) return fail(deps, 'Client introuvable.', 404);

    await deps.db
      .prepare(
        'UPDATE lp_customer_qr_codes SET is_active = 0, revoked_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND customer_id = ? AND is_active = 1'
      )
      .bind(actor.tenantId, customerId)
      .run();
    const newToken = await ensureActiveCustomerQr(deps.db, actor.tenantId, customerId);
    return ok(deps, { qr_token: newToken });
  }

  // Désactiver / réactiver un client (jamais de suppression définitive si commandes/paiements)
  const custStatus = path.match(/^\/api\/pressing\/customers\/([^/]+)\/status$/);
  if (custStatus && method === 'PATCH') {
    const denied = requirePerm(actor, 'manage_customers', deps);
    if (denied) return denied;
    const customerId = decodeURIComponent(custStatus[1]);
    const body: any = await request.json().catch(() => ({}));
    const nextStatus = body.status === 'inactive' ? 'inactive' : 'active';
    const res = await deps.db
      .prepare('UPDATE lp_customers SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
      .bind(nextStatus, customerId, actor.tenantId)
      .run();
    if (Number(res?.meta?.changes || 0) === 0) return fail(deps, 'Client introuvable.', 404);
    if (nextStatus === 'inactive') {
      await deps.db
        .prepare("UPDATE lp_sessions SET revoked_at = ? WHERE tenant_id = ? AND actor_type = 'customer' AND actor_id = ?")
        .bind(Date.now(), actor.tenantId, customerId)
        .run()
        .catch(() => {});
    }
    return ok(deps, { ok: true, status: nextStatus });
  }

  // --------------------------------------------------------------------------
  // 5. LECTURE / SCAN QR CODE (CLIENT OU ÉTIQUETTE VÊTEMENT — MULTI-TENANT STRICT)
  // --------------------------------------------------------------------------
  const qrScan = path.match(/^\/api\/pressing\/qr\/scan\/(.+)$/);
  if (qrScan && method === 'GET') {
    const rawCode = decodeURIComponent(qrScan[1]).trim();
    if (!rawCode) return fail(deps, 'Code QR vide.', 400);

    // 1. Vérifier QR Code client (strictement dans le tenant de l'acteur!)
    const qrRow = await deps.db
      .prepare(
        `SELECT qr.customer_id, c.*
         FROM lp_customer_qr_codes qr
         INNER JOIN lp_customers c ON c.id = qr.customer_id AND c.tenant_id = qr.tenant_id
         WHERE qr.tenant_id = ? AND qr.qr_token = ? AND qr.is_active = 1 LIMIT 1`
      )
      .bind(actor.tenantId, rawCode)
      .first()
      .catch(() => null);

    if (qrRow) {
      const activeOrders = await deps.db
        .prepare(
          `SELECT * FROM lp_orders
           WHERE tenant_id = ? AND customer_id = ? AND status NOT IN ('picked_up', 'cancelled')
           ORDER BY created_at DESC LIMIT 20`
        )
        .bind(actor.tenantId, qrRow.customer_id)
        .all()
        .catch(() => ({ results: [] }));
      return ok(deps, {
        type: 'customer',
        customer: { ...sanitizeCustomerRow(qrRow), qr_token: rawCode },
        active_orders: activeOrders?.results || [],
      });
    }

    // 2. Vérifier étiquette vêtement (item_tag_code)
    const tagRow = await deps.db
      .prepare(
        `SELECT oi.*, o.order_ref, o.status as order_status, o.balance_xof, c.first_name, c.last_name, c.phone
         FROM lp_order_items oi
         INNER JOIN lp_orders o ON o.id = oi.order_id AND o.tenant_id = oi.tenant_id
         INNER JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
         WHERE oi.tenant_id = ? AND oi.item_tag_code = ? LIMIT 1`
      )
      .bind(actor.tenantId, rawCode)
      .first()
      .catch(() => null);

    if (tagRow) {
      return ok(deps, { type: 'garment_tag', item: tagRow });
    }

    // 3. Vérifier référence de commande directe
    const orderRow = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE tenant_id = ? AND order_ref = ? LIMIT 1')
      .bind(actor.tenantId, rawCode)
      .first()
      .catch(() => null);
    if (orderRow) {
      return ok(deps, { type: 'order', order: orderRow });
    }

    return fail(deps, 'QR Code non reconnu dans votre établissement.', 404);
  }

  // --------------------------------------------------------------------------
  // 6. EMPLOYÉS & PERMISSIONS RBAC
  // --------------------------------------------------------------------------
  if (path === '/api/pressing/employees' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_employees', deps) && requirePerm(actor, 'manage_deliveries', deps);
    if (denied) return fail(deps, 'Accès employés non autorisé.', 403);
    const res = await deps.db
      .prepare('SELECT * FROM lp_employees WHERE tenant_id = ? ORDER BY created_at DESC')
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    const rows = (res?.results || []).map((e: any) => {
      const c = { ...e };
      delete c.password_hash;
      return c;
    });
    return ok(deps, { employees: rows });
  }

  if (path === '/api/pressing/employees' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_employees', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const firstName = String(body.first_name || '').trim().slice(0, 80);
    const lastName = String(body.last_name || '').trim().slice(0, 80);
    const role = ['admin', 'receptionist', 'technician', 'cashier', 'driver'].includes(body.role)
      ? body.role
      : 'receptionist';
    if (role === 'admin' && actor.kind !== 'owner') {
      return fail(deps, 'Seul le propriétaire du pressing peut créer un compte administrateur.', 403);
    }
    const safePerms = sanitizeEmployeePermissionsForActor(actor, body.permissions);
    const loginIdentifier = String(body.login_identifier || body.email || body.phone || '')
      .trim()
      .toLowerCase()
      .slice(0, 100);
    const password = String(body.password || '');

    if (!firstName || !loginIdentifier) {
      return fail(deps, 'Nom et identifiant de connexion requis.', 400);
    }
    if (password.length < 6) {
      return fail(deps, 'Le mot de passe employé doit contenir au moins 6 caractères.', 400);
    }

    const dup = await deps.db
      .prepare('SELECT id FROM lp_employees WHERE tenant_id = ? AND LOWER(login_identifier) = ? LIMIT 1')
      .bind(actor.tenantId, loginIdentifier)
      .first()
      .catch(() => null);
    if (dup) return fail(deps, 'Cet identifiant employé est déjà utilisé.', 409);

    const empId = generateLpId('emp');
    const passwordHash = await hashPasswordPbkdf2(password);
    await deps.db
      .prepare(
        `INSERT INTO lp_employees (
          id, tenant_id, first_name, last_name, phone, email, job_title, role,
          login_identifier, password_hash, permissions_json, status, hired_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .bind(
        empId,
        actor.tenantId,
        firstName,
        lastName,
        normalizePhoneNumber(body.phone || ''),
        String(body.email || '').trim().toLowerCase().slice(0, 120),
        String(body.job_title || '').trim().slice(0, 80),
        role,
        loginIdentifier,
        passwordHash,
        JSON.stringify(safePerms),
        String(body.hired_at || new Date().toISOString().slice(0, 10))
      )
      .run();

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'employee_created',
      targetType: 'employee',
      targetId: empId,
      summary: `Ajout de l'employé ${firstName} ${lastName} (${role})`,
    });

    const created = await deps.db
      .prepare('SELECT * FROM lp_employees WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(empId, actor.tenantId)
      .first();
    delete created.password_hash;
    return ok(deps, { employee: created }, 201);
  }

  const empMatch = path.match(/^\/api\/pressing\/employees\/([^/]+)$/);
  if (empMatch && (method === 'PUT' || method === 'PATCH')) {
    const denied = requirePerm(actor, 'manage_employees', deps);
    if (denied) return denied;
    const empId = decodeURIComponent(empMatch[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM lp_employees WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(empId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Employé introuvable.', 404);

    if (actor.kind !== 'owner' && existing.role === 'admin') {
      return fail(deps, 'Seul le propriétaire peut modifier un compte administrateur.', 403);
    }

    const body: any = await request.json().catch(() => ({}));
    const isSelfEdit = actor.kind === 'employee' && actor.id === empId;
    if (isSelfEdit && (body.role !== undefined || body.permissions !== undefined || body.status !== undefined)) {
      return fail(deps, 'Vous ne pouvez pas modifier votre propre rôle, statut ou vos permissions.', 403);
    }

    const nextRole = ['admin', 'receptionist', 'technician', 'cashier', 'driver'].includes(body.role)
      ? body.role
      : existing.role;
    if (nextRole === 'admin' && actor.kind !== 'owner') {
      return fail(deps, 'Seul le propriétaire du pressing peut attribuer le rôle administrateur.', 403);
    }
    const nextStatus = ['active', 'suspended', 'inactive'].includes(body.status) ? body.status : existing.status;
    let nextPasswordHash = existing.password_hash;
    if (body.password && String(body.password).length >= 6) {
      nextPasswordHash = await hashPasswordPbkdf2(String(body.password));
    }
    const nextPermissionsJson =
      body.permissions !== undefined
        ? JSON.stringify(sanitizeEmployeePermissionsForActor(actor, body.permissions))
        : existing.permissions_json;

    await deps.db
      .prepare(
        `UPDATE lp_employees SET
          first_name = ?, last_name = ?, phone = ?, email = ?, job_title = ?,
          role = ?, status = ?, permissions_json = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        String(body.first_name ?? existing.first_name).trim().slice(0, 80),
        String(body.last_name ?? existing.last_name).trim().slice(0, 80),
        body.phone !== undefined ? normalizePhoneNumber(body.phone) : existing.phone,
        String(body.email ?? existing.email ?? '').trim().toLowerCase().slice(0, 120),
        String(body.job_title ?? existing.job_title ?? '').trim().slice(0, 80),
        nextRole,
        nextStatus,
        nextPermissionsJson,
        nextPasswordHash,
        empId,
        actor.tenantId
      )
      .run();

    if (nextStatus !== 'active') {
      await deps.db
        .prepare("UPDATE lp_sessions SET revoked_at = ? WHERE tenant_id = ? AND actor_type = 'employee' AND actor_id = ?")
        .bind(Date.now(), actor.tenantId, empId)
        .run()
        .catch(() => {});
    }

    const updated = await deps.db
      .prepare('SELECT * FROM lp_employees WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(empId, actor.tenantId)
      .first();
    delete updated.password_hash;
    return ok(deps, { employee: updated });
  }

  // --------------------------------------------------------------------------
  // 7. JOURNAL D'ACTIVITÉ & RECHERCHE GLOBALE
  // --------------------------------------------------------------------------
  if (path === '/api/pressing/activity-logs' && method === 'GET') {
    const denied = requirePerm(actor, 'view_audit', deps);
    if (denied) return denied;
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit') || 80)));
    const res = await deps.db
      .prepare('SELECT * FROM lp_activity_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?')
      .bind(actor.tenantId, limit)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { logs: res?.results || [] });
  }

  if (path === '/api/pressing/search' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    if (!q || q.length < 2) return ok(deps, { customers: [], orders: [], products: [] });
    const like = `%${q}%`;
    const canSearchCustomers =
      actor.permissions.manage_customers || actor.permissions.manage_orders || actor.permissions.view_dashboard;
    const canSearchOrders =
      actor.permissions.manage_orders ||
      actor.permissions.update_workflow ||
      actor.permissions.manage_pickups ||
      actor.permissions.manage_payments ||
      actor.permissions.view_dashboard;
    const canSearchProducts =
      actor.permissions.manage_boutique || actor.permissions.manage_stock || actor.permissions.view_dashboard;

    const [custs, orders, products] = await Promise.all([
      canSearchCustomers
        ? deps.db
            .prepare(
              `SELECT id, customer_code, first_name, last_name, phone, status FROM lp_customers
               WHERE tenant_id = ? AND (LOWER(first_name) LIKE ? OR LOWER(last_name) LIKE ? OR phone LIKE ? OR LOWER(customer_code) LIKE ?)
               LIMIT 8`
            )
            .bind(actor.tenantId, like, like, like, like)
            .all()
            .catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),
      canSearchOrders
        ? deps.db
            .prepare(
              `SELECT o.id, o.order_ref, o.status, o.total_xof, o.balance_xof, c.first_name, c.last_name
               FROM lp_orders o LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
               WHERE o.tenant_id = ? AND (LOWER(o.order_ref) LIKE ? OR LOWER(c.first_name) LIKE ? OR LOWER(c.last_name) LIKE ?)
               ORDER BY o.created_at DESC LIMIT 8`
            )
            .bind(actor.tenantId, like, like, like)
            .all()
            .catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),
      canSearchProducts
        ? deps.db
            .prepare(
              `SELECT id, sku, name, sale_price_xof, stock_qty, item_kind FROM lp_products
               WHERE tenant_id = ? AND (LOWER(name) LIKE ? OR LOWER(sku) LIKE ?) LIMIT 8`
            )
            .bind(actor.tenantId, like, like)
            .all()
            .catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),
    ]);

    return ok(deps, {
      customers: custs?.results || [],
      orders: orders?.results || [],
      products: products?.results || [],
    });
  }

  return null;
}
