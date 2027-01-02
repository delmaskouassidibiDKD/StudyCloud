/**
 * ============================================================================
 * LAVA PRESSING — ROUTES ESPACE CLIENT AUTHENTIFIÉ (/api/pressing/client/*)
 * ============================================================================
 * Isolation stricte : un client connecté ne peut lire/modifier QUE ses propres
 * données (vérification stricte par identité/memberships et owner_key).
 */
import {
  LavaPressingDeps,
  fail,
  generateSequentialCode,
  getTenantBySlug,
  listCustomerMemberships,
  ok,
  resolveCustomerActor,
} from './context';
import { ensureLavaPressingSchema } from './schema';
import {
  checkAuthRateLimit,
  clearAuthFailures,
  generateLpId,
  generateRandomToken,
  getClientIp,
  hashPasswordPbkdf2,
  logLpActivity,
  normalizePhoneNumber,
  recordAuthFailure,
  sanitizeSlug,
  verifyPasswordPbkdf2,
} from './security';

function buildAccountPayload(customer: any) {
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

async function ensureMembershipForTenant(db: any, primaryCustomer: any, targetTenant: any) {
  const phoneNorm = String(primaryCustomer.phone_normalized || '').trim();
  const emailLower = String(primaryCustomer.email || '').trim().toLowerCase();
  const existing = await db
    .prepare(
      `SELECT * FROM lp_customers
       WHERE tenant_id = ? AND (
         (phone_normalized != '' AND phone_normalized = ?)
         OR (email != '' AND LOWER(email) = ?)
       )
       LIMIT 1`
    )
    .bind(targetTenant.id, phoneNorm || '__NO_PHONE__', emailLower || '__NO_EMAIL__')
    .first()
    .catch(() => null);
  if (existing) {
    if (existing.status !== 'active') {
      await db
        .prepare("UPDATE lp_customers SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
        .bind(existing.id, targetTenant.id)
        .run()
        .catch(() => {});
      existing.status = 'active';
    }
    return { customer: existing, alreadyMember: true };
  }

  const customerId = generateLpId('cust');
  const customerCode = await generateSequentialCode(db, targetTenant.id, 'lp_customers', 'CL', false);
  const safePhone = String(primaryCustomer.phone || '').trim() || `sc_${customerId.slice(-8)}`;
  const safePhoneNorm = phoneNorm || normalizePhoneNumber(safePhone) || `sc_${customerId.slice(-10)}`;

  await db
    .prepare(
      `INSERT INTO lp_customers (
        id, tenant_id, customer_code, first_name, last_name, phone, phone_normalized,
        email, commune, quartier, address, registration_mode, status, account_status, password_hash, last_visit_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'self', 'active', 'active', ?, CURRENT_TIMESTAMP)`
    )
    .bind(
      customerId,
      targetTenant.id,
      customerCode,
      String(primaryCustomer.first_name || 'Client').trim().slice(0, 80) || 'Client',
      String(primaryCustomer.last_name || '').trim().slice(0, 80),
      safePhone.slice(0, 40),
      safePhoneNorm.slice(0, 40),
      emailLower.slice(0, 120),
      String(primaryCustomer.commune || '').trim().slice(0, 80),
      String(primaryCustomer.quartier || '').trim().slice(0, 80),
      String(primaryCustomer.address || '').trim().slice(0, 220),
      String(primaryCustomer.password_hash || '')
    )
    .run();

  const qrToken = `LPQR_${generateRandomToken(16)}`;
  await db
    .prepare('INSERT INTO lp_customer_qr_codes (id, tenant_id, customer_id, qr_token, is_active) VALUES (?, ?, ?, ?, 1)')
    .bind(generateLpId('qr'), targetTenant.id, customerId, qrToken)
    .run()
    .catch(() => {});

  const created = await db
    .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
    .bind(customerId, targetTenant.id)
    .first();
  return { customer: created, alreadyMember: false };
}

export async function handleLavaPressingClientRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: LavaPressingDeps
): Promise<Response | null> {
  if (!path.startsWith('/api/pressing/client/')) return null;

  await ensureLavaPressingSchema(deps.db);
  const auth = await resolveCustomerActor(request, deps);
  if (auth.errorResponse || !auth.actor) return auth.errorResponse!;
  const actor = auth.actor;

  // ==========================================================================
  // 0. COMPTE CLIENT UNIVERSEL, PANIER, PRÉFÉRENCES, ADHÉSIONS & QR SCAN
  // ==========================================================================
  if (path === '/api/pressing/client/account' && method === 'GET') {
    const [memberships, stateRow] = await Promise.all([
      listCustomerMemberships(deps.db, actor.primaryCustomer),
      deps.db
        .prepare('SELECT cart_json, preferences_json FROM lp_client_state WHERE owner_key = ? LIMIT 1')
        .bind(actor.ownerKey)
        .first()
        .catch(() => null),
    ]);
    let cart: any = null;
    let preferences: any = null;
    try {
      if (stateRow?.cart_json) cart = JSON.parse(String(stateRow.cart_json));
    } catch {}
    try {
      if (stateRow?.preferences_json) preferences = JSON.parse(String(stateRow.preferences_json));
    } catch {}

    const account = buildAccountPayload(actor.primaryCustomer);
    return ok(deps, {
      account,
      global_account: account,
      memberships,
      cart,
      preferences,
    });
  }

  if (path === '/api/pressing/client/account' && method === 'PUT') {
    const body: any = await request.json().catch(() => ({}));
    const firstName = String(body.first_name ?? actor.primaryCustomer.first_name ?? 'Client').trim().slice(0, 80) || 'Client';
    const lastName = String(body.last_name ?? actor.primaryCustomer.last_name ?? '').trim().slice(0, 80);
    const email = String(body.email ?? actor.primaryCustomer.email ?? '').trim().toLowerCase().slice(0, 120);
    const commune = String(body.commune ?? actor.primaryCustomer.commune ?? '').trim().slice(0, 80);
    const quartier = String(body.quartier ?? actor.primaryCustomer.quartier ?? '').trim().slice(0, 80);
    const address = String(body.address ?? actor.primaryCustomer.address ?? '').trim().slice(0, 220);

    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    const idsToUpdate = new Set<string>([String(actor.primaryCustomer.id)]);
    for (const m of memberships) {
      if (m.customer_id) idsToUpdate.add(String(m.customer_id));
    }
    for (const cid of idsToUpdate) {
      await deps.db
        .prepare(
          `UPDATE lp_customers SET
            first_name = ?, last_name = ?, email = ?, commune = ?, quartier = ?, address = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(firstName, lastName, email, commune, quartier, address, cid)
        .run()
        .catch(() => {});
    }

    const refreshed = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? LIMIT 1')
      .bind(actor.primaryCustomer.id)
      .first()
      .catch(() => actor.primaryCustomer);
    const account = buildAccountPayload(refreshed);
    return ok(deps, { account, global_account: account });
  }

  if (path === '/api/pressing/client/cart' && (method === 'GET' || method === 'PUT')) {
    if (method === 'GET') {
      const row = await deps.db
        .prepare('SELECT cart_json FROM lp_client_state WHERE owner_key = ? LIMIT 1')
        .bind(actor.ownerKey)
        .first()
        .catch(() => null);
      let cart: any = { pressing_cart: [], boutique_cart: [] };
      try {
        if (row?.cart_json) cart = JSON.parse(String(row.cart_json));
      } catch {}
      return ok(deps, { cart });
    }
    const body: any = await request.json().catch(() => ({}));
    const payload = {
      pressing_cart: Array.isArray(body.pressing_cart) ? body.pressing_cart.slice(0, 50) : [],
      boutique_cart: Array.isArray(body.boutique_cart) ? body.boutique_cart.slice(0, 50) : [],
    };
    await deps.db
      .prepare(
        `INSERT INTO lp_client_state (owner_key, cart_json, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(owner_key) DO UPDATE SET cart_json = excluded.cart_json, updated_at = CURRENT_TIMESTAMP`
      )
      .bind(actor.ownerKey, JSON.stringify(payload))
      .run();
    return ok(deps, { ok: true, cart: payload });
  }

  if (path === '/api/pressing/client/preferences' && (method === 'GET' || method === 'PUT')) {
    if (method === 'GET') {
      const row = await deps.db
        .prepare('SELECT preferences_json FROM lp_client_state WHERE owner_key = ? LIMIT 1')
        .bind(actor.ownerKey)
        .first()
        .catch(() => null);
      let preferences: any = {};
      try {
        if (row?.preferences_json) preferences = JSON.parse(String(row.preferences_json));
      } catch {}
      return ok(deps, { preferences });
    }
    const body: any = await request.json().catch(() => ({}));
    const existingRow = await deps.db
      .prepare('SELECT preferences_json FROM lp_client_state WHERE owner_key = ? LIMIT 1')
      .bind(actor.ownerKey)
      .first()
      .catch(() => null);
    let current: Record<string, any> = {};
    try {
      if (existingRow?.preferences_json) current = JSON.parse(String(existingRow.preferences_json));
    } catch {}
    const merged = {
      ...current,
      ...(body.preferred_commune !== undefined ? { preferred_commune: String(body.preferred_commune || '').trim().slice(0, 80) } : {}),
      ...(body.last_visited_slug !== undefined ? { last_visited_slug: sanitizeSlug(body.last_visited_slug || '') } : {}),
    };
    await deps.db
      .prepare(
        `INSERT INTO lp_client_state (owner_key, preferences_json, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(owner_key) DO UPDATE SET preferences_json = excluded.preferences_json, updated_at = CURRENT_TIMESTAMP`
      )
      .bind(actor.ownerKey, JSON.stringify(merged))
      .run();
    return ok(deps, { ok: true, preferences: merged });
  }

  const joinMatch = path.match(/^\/api\/pressing\/client\/pressings\/([^/]+)\/join$/);
  if (joinMatch && method === 'POST') {
    const slug = sanitizeSlug(decodeURIComponent(joinMatch[1]));
    const targetTenant = await getTenantBySlug(deps.db, slug);
    if (!targetTenant || targetTenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable ou indisponible.', 404);
    }
    const { alreadyMember } = await ensureMembershipForTenant(deps.db, actor.primaryCustomer, targetTenant);
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    return ok(deps, {
      joined: true,
      already_member: alreadyMember,
      tenant: { id: targetTenant.id, slug: targetTenant.slug, name: targetTenant.name },
      memberships,
    });
  }

  if (path === '/api/pressing/client/qr/scan' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const rawCode = String(body.code || '').trim();
    if (!rawCode) return fail(deps, 'Code QR ou identifiant de pressing requis.', 400);

    let targetTenant: any = null;
    // Extraire un éventuel slug depuis une URL ou un code LP-XXXXXX
    const urlSlugMatch = rawCode.match(/(?:pressing\.dkd-technologies\.com\/|\/pressing\/|\/lava-pressing\/)([a-z0-9-]+)/i);
    const candidateSlug = sanitizeSlug(urlSlugMatch ? urlSlugMatch[1] : rawCode);
    if (candidateSlug) {
      targetTenant = await getTenantBySlug(deps.db, candidateSlug);
    }
    if (!targetTenant && /^lp-/i.test(rawCode)) {
      const cleanSuffix = rawCode.replace(/^lp-/i, '').toLowerCase();
      const rows = await deps.db
        .prepare("SELECT * FROM lp_tenants WHERE status = 'active' LIMIT 200")
        .all()
        .catch(() => ({ results: [] }));
      const found = (rows?.results || []).find((r: any) => String(r.id || '').toLowerCase().endsWith(cleanSuffix));
      if (found) targetTenant = await getTenantBySlug(deps.db, String(found.slug));
    }
    if (!targetTenant || targetTenant.status !== 'active') {
      return fail(deps, 'Aucun pressing actif reconnu pour ce code.', 404);
    }

    const { alreadyMember } = await ensureMembershipForTenant(deps.db, actor.primaryCustomer, targetTenant);
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    return ok(deps, {
      already_member: alreadyMember,
      tenant: { id: targetTenant.id, slug: targetTenant.slug, name: targetTenant.name },
      memberships,
    });
  }

  // ==========================================================================
  // 1. ACCUEIL CLIENT SCOPÉ (/api/pressing/client/me)
  // ==========================================================================
  if (path === '/api/pressing/client/me' && method === 'GET') {
    const [qrRow, ordersRes, unreadRes] = await Promise.all([
      deps.db
        .prepare(
          'SELECT qr_token FROM lp_customer_qr_codes WHERE tenant_id = ? AND customer_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1'
        )
        .bind(actor.tenantId, actor.id)
        .first()
        .catch(() => null),
      deps.db
        .prepare('SELECT * FROM lp_orders WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 100')
        .bind(actor.tenantId, actor.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT COUNT(*) as cnt FROM lp_notifications WHERE tenant_id = ? AND customer_id = ? AND is_read = 0')
        .bind(actor.tenantId, actor.id)
        .first()
        .catch(() => ({ cnt: 0 })),
    ]);

    let qrToken = qrRow?.qr_token ? String(qrRow.qr_token) : '';
    if (!qrToken) {
      qrToken = `LPQR_${generateRandomToken(16)}`;
      await deps.db
        .prepare('INSERT INTO lp_customer_qr_codes (id, tenant_id, customer_id, qr_token, is_active) VALUES (?, ?, ?, ?, 1)')
        .bind(generateLpId('qr'), actor.tenantId, actor.id, qrToken)
        .run()
        .catch(() => {});
    }

    const orders = ordersRes?.results || [];
    const activeOrders = orders.filter((o: any) => !['picked_up', 'cancelled'].includes(o.status));
    const readyOrders = orders.filter((o: any) => o.status === 'ready' || o.status === 'partially_picked_up');
    const balanceXof = orders
      .filter((o: any) => o.status !== 'cancelled' && Number(o.balance_xof || 0) > 0)
      .reduce((s: number, o: any) => s + Number(o.balance_xof || 0), 0);

    const safeCustomer = { ...actor.customer, qr_token: qrToken };
    delete safeCustomer.password_hash;

    return ok(deps, {
      customer: safeCustomer,
      tenant: {
        id: actor.tenant.id,
        slug: actor.tenant.slug,
        name: actor.tenant.name,
        tagline: actor.tenant.tagline,
        description: actor.tenant.description,
        logo_url: actor.tenant.logo_url,
        cover_url: actor.tenant.cover_url,
        primary_color: actor.tenant.primary_color,
        secondary_color: actor.tenant.secondary_color,
        accent_color: actor.tenant.accent_color,
        client_bg_color: actor.tenant.client_bg_color,
        phone: actor.tenant.phone,
        whatsapp: actor.tenant.whatsapp,
        email: actor.tenant.email,
        address: actor.tenant.address,
        opening_hours: actor.tenant.opening_hours,
        currency: actor.tenant.currency,
        receipt_footer: actor.tenant.receipt_footer,
      },
      summary: {
        active_orders_count: activeOrders.length,
        ready_orders_count: readyOrders.length,
        total_orders_count: orders.filter((o: any) => o.status !== 'cancelled').length,
        balance_xof: balanceXof,
        unread_notifications: Number(unreadRes?.cnt || 0),
        latest_order: orders[0] || null,
      },
    });
  }

  // ==========================================================================
  // 2. TOUTES MES COMMANDES PRESSING & BOUTIQUE (/api/pressing/client/orders/all)
  // ==========================================================================
  if (path === '/api/pressing/client/orders/all' && method === 'GET') {
    const statusFilter = String(url.searchParams.get('status') || '').trim();
    const slugFilter = sanitizeSlug(url.searchParams.get('slug') || '');
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    const filteredMemberships = slugFilter
      ? memberships.filter((m: any) => String(m.tenant_slug) === slugFilter)
      : memberships;

    const allOrders: any[] = [];
    const allShopOrders: any[] = [];

    for (const m of filteredMemberships) {
      const [ordRes, shopRes] = await Promise.all([
        deps.db
          .prepare('SELECT * FROM lp_orders WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 80')
          .bind(m.tenant_id, m.customer_id)
          .all()
          .catch(() => ({ results: [] })),
        deps.db
          .prepare('SELECT * FROM lp_shop_sales WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 80')
          .bind(m.tenant_id, m.customer_id)
          .all()
          .catch(() => ({ results: [] })),
      ]);

      for (const o of ordRes?.results || []) {
        if (statusFilter && String(o.status) !== statusFilter) continue;
        allOrders.push({
          ...o,
          tenant_slug: m.tenant_slug,
          tenant_name: m.tenant_name,
          tenant_phone: m.tenant_phone || '',
          tenant_address: m.tenant_address || '',
          tenant_currency: m.tenant_currency || 'FCFA',
        });
      }
      for (const s of shopRes?.results || []) {
        const sItems = await deps.db
          .prepare('SELECT * FROM lp_shop_sale_items WHERE tenant_id = ? AND sale_id = ?')
          .bind(m.tenant_id, s.id)
          .all()
          .catch(() => ({ results: [] }));
        allShopOrders.push({
          ...s,
          items: sItems?.results || [],
          tenant_slug: m.tenant_slug,
          tenant_name: m.tenant_name,
          tenant_phone: m.tenant_phone || '',
          tenant_address: m.tenant_address || '',
          tenant_currency: m.tenant_currency || 'FCFA',
        });
      }
    }

    allOrders.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    allShopOrders.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    return ok(deps, { orders: allOrders, shop_orders: allShopOrders });
  }

  // 2b. Mes commandes (pressing actif)
  if (path === '/api/pressing/client/orders' && method === 'GET') {
    const res = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 100')
      .bind(actor.tenantId, actor.id)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { orders: res?.results || [] });
  }

  // 2c. Création d'une réservation / commande pressing en ligne (tarifs calculés STRICTEMENT côté serveur)
  if (path === '/api/pressing/client/orders' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const targetSlug = sanitizeSlug(body.slug || request.headers.get('X-LP-Pressing-Slug') || actor.tenant.slug);
    const targetTenant = await getTenantBySlug(deps.db, targetSlug);
    if (!targetTenant || targetTenant.status !== 'active') {
      return fail(deps, 'Pressing introuvable ou indisponible.', 404);
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 60) {
      return fail(deps, 'Veuillez sélectionner au moins un vêtement pour votre commande.', 400);
    }

    const { customer } = await ensureMembershipForTenant(deps.db, actor.primaryCustomer, targetTenant);
    const [garmentsRes, servicesRes, matrixRes] = await Promise.all([
      deps.db
        .prepare('SELECT id, name, default_price_xof FROM lp_garments WHERE tenant_id = ? AND is_active = 1')
        .bind(targetTenant.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT id, name, default_price_xof, duration_hours FROM lp_services WHERE tenant_id = ? AND is_active = 1')
        .bind(targetTenant.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT garment_id, service_id, price_xof FROM lp_garment_service_prices WHERE tenant_id = ?')
        .bind(targetTenant.id)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const garMap = new Map<string, any>();
    for (const g of garmentsRes?.results || []) garMap.set(String(g.id), g);
    const svcMap = new Map<string, any>();
    for (const s of servicesRes?.results || []) svcMap.set(String(s.id), s);
    const priceMap = new Map<string, number>();
    for (const p of matrixRes?.results || []) {
      priceMap.set(`${p.garment_id}::${p.service_id}`, Number(p.price_xof || 0));
    }

    const resolvedItems: Array<{
      garment_id: string;
      garment_name: string;
      service_id: string;
      service_name: string;
      quantity: number;
      unit_price_xof: number;
      line_total_xof: number;
      remarks: string;
    }> = [];
    let subtotal = 0;
    let totalPieces = 0;
    let maxHours = Number(targetTenant.default_turnaround_hours || 48);

    for (const it of rawItems) {
      const gar = garMap.get(String(it.garment_id || ''));
      const svc = svcMap.get(String(it.service_id || ''));
      if (!gar || !svc) {
        return fail(deps, 'Un vêtement ou service sélectionné n’est plus disponible dans ce pressing.', 400);
      }
      const qty = Math.max(1, Math.min(100, Math.round(Number(it.quantity || 1))));
      const matrixPrice = priceMap.get(`${gar.id}::${svc.id}`);
      const unitPrice = Math.max(
        0,
        matrixPrice !== undefined ? matrixPrice : Number(gar.default_price_xof || svc.default_price_xof || 0)
      );
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;
      totalPieces += qty;
      if (Number(svc.duration_hours || 0) > maxHours) {
        maxHours = Number(svc.duration_hours);
      }
      resolvedItems.push({
        garment_id: String(gar.id),
        garment_name: String(gar.name),
        service_id: String(svc.id),
        service_name: String(svc.name),
        quantity: qty,
        unit_price_xof: unitPrice,
        line_total_xof: lineTotal,
        remarks: String(it.remarks || '').trim().slice(0, 300),
      });
    }

    const fulfillmentMode = body.fulfillment_mode === 'delivery' && targetTenant.settings?.enable_delivery !== false
      ? 'delivery'
      : 'pickup';
    const deliveryFee = fulfillmentMode === 'delivery' ? Math.max(0, Number(targetTenant.settings?.delivery_fee_xof || 0)) : 0;
    const totalXof = subtotal + deliveryFee;

    const orderId = generateLpId('ord');
    const orderRef = await generateSequentialCode(deps.db, targetTenant.id, 'lp_orders', targetTenant.order_prefix || 'LP', true);
    const expectedReady = new Date(Date.now() + maxHours * 3600 * 1000).toISOString();
    const pickupAddress = String(body.pickup_address || body.delivery_address || '').trim().slice(0, 260);
    const deliveryAddress = String(body.delivery_address || body.pickup_address || '').trim().slice(0, 260);
    const contactPhone = String(body.contact_phone || customer.phone || '').trim().slice(0, 40);
    const scheduledPickupAt = String(body.scheduled_pickup_at || '').trim().slice(0, 80);
    const instructions = String(body.instructions || '').trim().slice(0, 600);
    const customerFullName = `${customer.first_name || ''} ${customer.last_name || ''}`.trim() || 'Client en ligne';

    await deps.db
      .prepare(
        `INSERT INTO lp_orders (
          id, tenant_id, order_ref, customer_id, status, priority, fulfillment_mode,
          expected_ready_at, subtotal_xof, extra_fees_xof, discount_xof, total_xof,
          paid_xof, refunded_xof, balance_xof, payment_status, items_count, notes,
          pickup_address, delivery_address, contact_phone, scheduled_pickup_at,
          created_by_id, created_by_name
        ) VALUES (?, ?, ?, ?, 'pending', 'normal', ?, ?, ?, ?, 0, ?, 0, 0, ?, 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        orderId,
        targetTenant.id,
        orderRef,
        customer.id,
        fulfillmentMode,
        expectedReady,
        subtotal,
        deliveryFee,
        totalXof,
        totalXof,
        totalPieces,
        instructions,
        pickupAddress,
        deliveryAddress,
        contactPhone,
        scheduledPickupAt,
        customer.id,
        customerFullName
      )
      .run();

    for (let idx = 0; idx < resolvedItems.length; idx++) {
      const it = resolvedItems[idx];
      const tagCode = `${orderRef}-${String(idx + 1).padStart(2, '0')}`;
      await deps.db
        .prepare(
          `INSERT INTO lp_order_items (
            id, tenant_id, order_id, item_tag_code, garment_id, garment_name,
            service_id, service_name, quantity, unit_price_xof, line_total_xof,
            special_instructions, item_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
        )
        .bind(
          generateLpId('oit'),
          targetTenant.id,
          orderId,
          tagCode,
          it.garment_id,
          it.garment_name,
          it.service_id,
          it.service_name,
          it.quantity,
          it.unit_price_xof,
          it.line_total_xof,
          it.remarks
        )
        .run();
    }

    await deps.db
      .prepare(
        `INSERT INTO lp_order_status_history (id, tenant_id, order_id, old_status, new_status, actor_id, actor_name, comment)
         VALUES (?, ?, ?, '', 'pending', ?, ?, ?)`
      )
      .bind(
        generateLpId('osh'),
        targetTenant.id,
        orderId,
        customer.id,
        customerFullName,
        'Commande passée depuis le site client en ligne'
      )
      .run()
      .catch(() => {});

    if (fulfillmentMode === 'delivery' && deliveryAddress) {
      await deps.db
        .prepare(
          `INSERT INTO lp_deliveries (id, tenant_id, order_id, customer_id, address, phone, fee_xof, scheduled_at, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'to_prepare')`
        )
        .bind(
          generateLpId('dlv'),
          targetTenant.id,
          orderId,
          customer.id,
          deliveryAddress,
          contactPhone,
          deliveryFee,
          scheduledPickupAt
        )
        .run()
        .catch(() => {});
    }

    await logLpActivity(deps.db, {
      tenantId: targetTenant.id,
      actorType: 'customer',
      actorId: String(customer.id),
      actorName: customerFullName,
      action: 'online_order_created',
      targetType: 'order',
      targetId: orderId,
      summary: `Nouvelle commande en ligne ${orderRef} (${totalPieces} pièce(s) — ${totalXof} ${targetTenant.currency})`,
    });

    const createdOrder = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, targetTenant.id)
      .first();
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    return ok(
      deps,
      {
        order: {
          ...createdOrder,
          tenant_slug: targetTenant.slug,
          tenant_name: targetTenant.name,
          tenant_currency: targetTenant.currency,
        },
        items: resolvedItems,
        memberships,
      },
      201
    );
  }

  // 2d. Annulation par le client avant prise en charge
  const cancelMatch = path.match(/^\/api\/pressing\/client\/orders\/([^/]+)\/cancel$/);
  if (cancelMatch && method === 'POST') {
    const orderId = decodeURIComponent(cancelMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const reason = String(body.reason || 'Annulée par le client').trim().slice(0, 240);
    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? AND customer_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId, actor.id)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);
    if (!['pending', 'received'].includes(String(order.status))) {
      return fail(deps, 'Cette commande est déjà en cours de traitement et ne peut plus être annulée en ligne.', 409);
    }
    await deps.db
      .prepare(
        `UPDATE lp_orders SET status = 'cancelled', cancel_reason = ?, cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ? AND customer_id = ?`
      )
      .bind(reason, orderId, actor.tenantId, actor.id)
      .run();
    return ok(deps, { ok: true, status: 'cancelled' });
  }

  // 2e. Validation ou refus d'une révision de tarif proposée par le pressing
  const confirmPriceMatch = path.match(/^\/api\/pressing\/client\/orders\/([^/]+)\/confirm-price$/);
  if (confirmPriceMatch && method === 'POST') {
    const orderId = decodeURIComponent(confirmPriceMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const action = body.action === 'accept' ? 'accepted' : 'rejected';
    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? AND customer_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId, actor.id)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);
    if (action === 'accepted' && order.revised_total_xof !== null && order.revised_total_xof !== undefined) {
      const nextTotal = Math.max(0, Number(order.revised_total_xof));
      const nextBalance = Math.max(0, nextTotal - Number(order.paid_xof || 0));
      await deps.db
        .prepare(
          `UPDATE lp_orders SET total_xof = ?, balance_xof = ?, price_revision_status = 'accepted', updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND tenant_id = ? AND customer_id = ?`
        )
        .bind(nextTotal, nextBalance, orderId, actor.tenantId, actor.id)
        .run();
    } else {
      await deps.db
        .prepare(
          `UPDATE lp_orders SET price_revision_status = 'rejected', updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND tenant_id = ? AND customer_id = ?`
        )
        .bind(orderId, actor.tenantId, actor.id)
        .run();
    }
    return ok(deps, { ok: true, price_revision_status: action });
  }

  // 2f. Commande boutique en ligne (/api/pressing/client/shop-orders) — prix & stock vérifiés côté serveur
  if (path === '/api/pressing/client/shop-orders' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const targetSlug = sanitizeSlug(body.slug || request.headers.get('X-LP-Pressing-Slug') || actor.tenant.slug);
    const targetTenant = await getTenantBySlug(deps.db, targetSlug);
    if (!targetTenant || targetTenant.status !== 'active') {
      return fail(deps, 'Boutique introuvable ou indisponible.', 404);
    }
    if (targetTenant.settings?.enable_boutique === false) {
      return fail(deps, 'La boutique en ligne de ce pressing est actuellement désactivée.', 403);
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 40) {
      return fail(deps, 'Votre panier boutique est vide.', 400);
    }

    const { customer } = await ensureMembershipForTenant(deps.db, actor.primaryCustomer, targetTenant);
    const resolvedItems: Array<{
      product: any;
      quantity: number;
      unit_price_xof: number;
      line_total_xof: number;
    }> = [];
    let subtotal = 0;
    let costTotal = 0;

    for (const it of rawItems) {
      const prod = await deps.db
        .prepare(
          `SELECT * FROM lp_products
           WHERE id = ? AND tenant_id = ? AND is_active = 1 AND (item_kind IS NULL OR item_kind = 'boutique')
           LIMIT 1`
        )
        .bind(String(it.product_id || ''), targetTenant.id)
        .first()
        .catch(() => null);
      if (!prod) return fail(deps, 'Un article sélectionné n’est plus disponible.', 400);
      const qty = Math.max(1, Math.min(50, Math.round(Number(it.quantity || 1))));
      if (Number(prod.stock_qty || 0) < qty) {
        return fail(deps, `Stock insuffisant pour « ${prod.name} » (${prod.stock_qty} restant(s)).`, 409);
      }
      const unitPrice = Math.max(0, Number(prod.sale_price_xof || 0));
      subtotal += unitPrice * qty;
      costTotal += Math.max(0, Number(prod.purchase_price_xof || 0)) * qty;
      resolvedItems.push({ product: prod, quantity: qty, unit_price_xof: unitPrice, line_total_xof: unitPrice * qty });
    }

    const fulfillmentMode = body.fulfillment_mode === 'delivery' ? 'delivery' : 'pickup';
    const deliveryAddress = String(body.delivery_address || '').trim().slice(0, 260);
    const paymentMethod = String(body.payment_method || 'cash').trim().slice(0, 32);
    const saleId = generateLpId('sale');
    const saleRef = await generateSequentialCode(deps.db, targetTenant.id, 'lp_shop_sales', 'BTQ', true);
    const customerName = `${customer.first_name || ''} ${customer.last_name || ''}`.trim() || 'Client en ligne';

    // Déduction atomique de stock avec garde >= qty
    for (const it of resolvedItems) {
      const upd = await deps.db
        .prepare(
          'UPDATE lp_products SET stock_qty = stock_qty - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ? AND stock_qty >= ?'
        )
        .bind(it.quantity, it.product.id, targetTenant.id, it.quantity)
        .run();
      if (Number(upd?.meta?.changes || 0) === 0) {
        return fail(deps, `Stock insuffisant pour « ${it.product.name} ».`, 409);
      }
    }

    await deps.db
      .prepare(
        `INSERT INTO lp_shop_sales (
          id, tenant_id, sale_ref, customer_id, customer_name, subtotal_xof, discount_xof,
          total_xof, cost_total_xof, payment_method, order_status, fulfillment_mode, delivery_address,
          cashier_id, cashier_name
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'pending', ?, ?, ?, ?)`
      )
      .bind(
        saleId,
        targetTenant.id,
        saleRef,
        customer.id,
        customerName,
        subtotal,
        subtotal,
        costTotal,
        paymentMethod,
        fulfillmentMode,
        deliveryAddress,
        customer.id,
        'Commande en ligne'
      )
      .run();

    for (const it of resolvedItems) {
      await deps.db
        .prepare(
          `INSERT INTO lp_shop_sale_items (
            id, tenant_id, sale_id, product_id, product_name, quantity, purchase_price_xof, unit_price_xof, line_total_xof
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          generateLpId('sit'),
          targetTenant.id,
          saleId,
          it.product.id,
          it.product.name,
          it.quantity,
          Number(it.product.purchase_price_xof || 0),
          it.unit_price_xof,
          it.line_total_xof
        )
        .run();
    }

    const created = await deps.db
      .prepare('SELECT * FROM lp_shop_sales WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(saleId, targetTenant.id)
      .first();

    return ok(
      deps,
      {
        shop_order: {
          ...created,
          tenant_slug: targetTenant.slug,
          tenant_name: targetTenant.name,
          tenant_currency: targetTenant.currency,
          items: resolvedItems.map((x) => ({
            product_id: x.product.id,
            product_name: x.product.name,
            quantity: x.quantity,
            unit_price_xof: x.unit_price_xof,
            line_total_xof: x.line_total_xof,
          })),
        },
      },
      201
    );
  }

  // 3. Détail d'une de MES commandes (strictement filtré par customer_id!)
  const ordMatch = path.match(/^\/api\/pressing\/client\/orders\/([^/]+)$/);
  if (ordMatch && method === 'GET') {
    const orderId = decodeURIComponent(ordMatch[1]);
    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? AND customer_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId, actor.id)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);

    const [items, history, payments, invoice, delivery] = await Promise.all([
      deps.db.prepare('SELECT * FROM lp_order_items WHERE tenant_id = ? AND order_id = ?').bind(actor.tenantId, orderId).all(),
      deps.db
        .prepare('SELECT id, old_status, new_status, comment, created_at FROM lp_order_status_history WHERE tenant_id = ? AND order_id = ? ORDER BY created_at ASC')
        .bind(actor.tenantId, orderId)
        .all(),
      deps.db
        .prepare('SELECT id, payment_ref, amount_xof, method, external_ref, created_at FROM lp_payments WHERE tenant_id = ? AND order_id = ? ORDER BY created_at DESC')
        .bind(actor.tenantId, orderId)
        .all(),
      deps.db
        .prepare('SELECT * FROM lp_invoices WHERE tenant_id = ? AND order_id = ? AND customer_id = ? LIMIT 1')
        .bind(actor.tenantId, orderId, actor.id)
        .first()
        .catch(() => null),
      deps.db
        .prepare('SELECT id, address, scheduled_at, status, driver_name, delivered_at FROM lp_deliveries WHERE tenant_id = ? AND order_id = ? AND customer_id = ? LIMIT 1')
        .bind(actor.tenantId, orderId, actor.id)
        .first()
        .catch(() => null),
    ]);

    return ok(deps, {
      order,
      items: items?.results || [],
      history: history?.results || [],
      payments: payments?.results || [],
      invoice,
      delivery,
    });
  }

  // 4. Mes paiements & mes factures
  if (path === '/api/pressing/client/payments' && method === 'GET') {
    const [payRes, invRes] = await Promise.all([
      deps.db
        .prepare(
          `SELECT p.id, p.payment_ref, p.order_id, p.source_type, p.amount_xof, p.method, p.external_ref, p.created_at, o.order_ref
           FROM lp_payments p LEFT JOIN lp_orders o ON o.id = p.order_id AND o.tenant_id = p.tenant_id
           WHERE p.tenant_id = ? AND p.customer_id = ? ORDER BY p.created_at DESC LIMIT 100`
        )
        .bind(actor.tenantId, actor.id)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_invoices WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 100')
        .bind(actor.tenantId, actor.id)
        .all()
        .catch(() => ({ results: [] })),
    ]);
    return ok(deps, { payments: payRes?.results || [], invoices: invRes?.results || [] });
  }

  // 5. Mes notifications (globales & par pressing)
  if (path === '/api/pressing/client/notifications/all' && method === 'GET') {
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    const allNotifs: any[] = [];
    for (const m of memberships) {
      const res = await deps.db
        .prepare('SELECT * FROM lp_notifications WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 60')
        .bind(m.tenant_id, m.customer_id)
        .all()
        .catch(() => ({ results: [] }));
      for (const n of res?.results || []) {
        allNotifs.push({
          ...n,
          tenant_slug: m.tenant_slug,
          tenant_name: m.tenant_name,
        });
      }
    }
    allNotifs.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    const unreadCount = allNotifs.filter((n) => Number(n.is_read || 0) === 0).length;
    return ok(deps, { notifications: allNotifs.slice(0, 100), unread_count: unreadCount });
  }

  if (path === '/api/pressing/client/notifications/read-all' && method === 'POST') {
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    for (const m of memberships) {
      await deps.db
        .prepare('UPDATE lp_notifications SET is_read = 1 WHERE tenant_id = ? AND customer_id = ?')
        .bind(m.tenant_id, m.customer_id)
        .run()
        .catch(() => {});
    }
    return ok(deps, { ok: true });
  }

  if (path === '/api/pressing/client/notifications' && method === 'GET') {
    const res = await deps.db
      .prepare('SELECT * FROM lp_notifications WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 80')
      .bind(actor.tenantId, actor.id)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { notifications: res?.results || [] });
  }

  if (path === '/api/pressing/client/notifications/read' && method === 'POST') {
    await deps.db
      .prepare('UPDATE lp_notifications SET is_read = 1 WHERE tenant_id = ? AND customer_id = ?')
      .bind(actor.tenantId, actor.id)
      .run();
    return ok(deps, { ok: true });
  }

  // 5b. Carnet d'adresses client (/api/pressing/client/addresses*)
  if (path === '/api/pressing/client/addresses' && method === 'GET') {
    const res = await deps.db
      .prepare('SELECT * FROM lp_client_addresses WHERE owner_key = ? ORDER BY is_default DESC, created_at DESC LIMIT 30')
      .bind(actor.ownerKey)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { addresses: res?.results || [] });
  }

  if (path === '/api/pressing/client/addresses' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const id = generateLpId('addr');
    const isDefault = body.is_default ? 1 : 0;
    if (isDefault) {
      await deps.db
        .prepare('UPDATE lp_client_addresses SET is_default = 0 WHERE owner_key = ?')
        .bind(actor.ownerKey)
        .run()
        .catch(() => {});
    }
    await deps.db
      .prepare(
        `INSERT INTO lp_client_addresses (id, owner_key, label, recipient_name, phone, commune, quartier, landmark, details, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        actor.ownerKey,
        String(body.label || 'Domicile').trim().slice(0, 60) || 'Domicile',
        String(body.recipient_name || '').trim().slice(0, 100),
        String(body.phone || '').trim().slice(0, 40),
        String(body.commune || '').trim().slice(0, 80),
        String(body.quartier || '').trim().slice(0, 80),
        String(body.landmark || '').trim().slice(0, 160),
        String(body.details || '').trim().slice(0, 260),
        isDefault
      )
      .run();
    const created = await deps.db
      .prepare('SELECT * FROM lp_client_addresses WHERE id = ? AND owner_key = ? LIMIT 1')
      .bind(id, actor.ownerKey)
      .first();
    return ok(deps, { address: created }, 201);
  }

  const addrMatch = path.match(/^\/api\/pressing\/client\/addresses\/([^/]+)$/);
  if (addrMatch && method === 'PUT') {
    const id = decodeURIComponent(addrMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const existing = await deps.db
      .prepare('SELECT * FROM lp_client_addresses WHERE id = ? AND owner_key = ? LIMIT 1')
      .bind(id, actor.ownerKey)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Adresse introuvable.', 404);
    const isDefault = body.is_default === undefined ? Number(existing.is_default || 0) : body.is_default ? 1 : 0;
    if (isDefault) {
      await deps.db.prepare('UPDATE lp_client_addresses SET is_default = 0 WHERE owner_key = ?').bind(actor.ownerKey).run().catch(() => {});
    }
    await deps.db
      .prepare(
        `UPDATE lp_client_addresses SET
          label = ?, recipient_name = ?, phone = ?, commune = ?, quartier = ?, landmark = ?, details = ?, is_default = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND owner_key = ?`
      )
      .bind(
        String(body.label ?? existing.label).trim().slice(0, 60),
        String(body.recipient_name ?? existing.recipient_name).trim().slice(0, 100),
        String(body.phone ?? existing.phone).trim().slice(0, 40),
        String(body.commune ?? existing.commune).trim().slice(0, 80),
        String(body.quartier ?? existing.quartier).trim().slice(0, 80),
        String(body.landmark ?? existing.landmark).trim().slice(0, 160),
        String(body.details ?? existing.details).trim().slice(0, 260),
        isDefault,
        id,
        actor.ownerKey
      )
      .run();
    const updated = await deps.db
      .prepare('SELECT * FROM lp_client_addresses WHERE id = ? AND owner_key = ? LIMIT 1')
      .bind(id, actor.ownerKey)
      .first();
    return ok(deps, { address: updated });
  }

  if (addrMatch && method === 'DELETE') {
    const id = decodeURIComponent(addrMatch[1]);
    await deps.db
      .prepare('DELETE FROM lp_client_addresses WHERE id = ? AND owner_key = ?')
      .bind(id, actor.ownerKey)
      .run();
    return ok(deps, { ok: true });
  }

  // 5c. Favoris client (/api/pressing/client/favorites*)
  if (path === '/api/pressing/client/favorites' && method === 'GET') {
    const res = await deps.db
      .prepare('SELECT id, item_type, tenant_id, item_id, created_at FROM lp_client_favorites WHERE owner_key = ? ORDER BY created_at DESC LIMIT 100')
      .bind(actor.ownerKey)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { favorites: res?.results || [] });
  }

  if (path === '/api/pressing/client/favorites/toggle' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const itemType = String(body.item_type || '').trim().slice(0, 32);
    const tenantId = String(body.tenant_id || '').trim().slice(0, 64);
    const itemId = String(body.item_id || '').trim().slice(0, 64);
    if (!itemType || !tenantId || !itemId) {
      return fail(deps, 'Élément favori invalide.', 400);
    }
    const existing = await deps.db
      .prepare('SELECT id FROM lp_client_favorites WHERE owner_key = ? AND item_type = ? AND tenant_id = ? AND item_id = ? LIMIT 1')
      .bind(actor.ownerKey, itemType, tenantId, itemId)
      .first()
      .catch(() => null);
    if (existing) {
      await deps.db
        .prepare('DELETE FROM lp_client_favorites WHERE id = ? AND owner_key = ?')
        .bind(existing.id, actor.ownerKey)
        .run();
      return ok(deps, { favorited: false });
    }
    await deps.db
      .prepare('INSERT INTO lp_client_favorites (id, owner_key, item_type, tenant_id, item_id) VALUES (?, ?, ?, ?, ?)')
      .bind(generateLpId('fav'), actor.ownerKey, itemType, tenantId, itemId)
      .run();
    return ok(deps, { favorited: true });
  }

  // 6. Mise à jour du profil client & préférences notifications
  if (path === '/api/pressing/client/profile' && method === 'PUT') {
    const body: any = await request.json().catch(() => ({}));
    await deps.db
      .prepare(
        `UPDATE lp_customers SET
          first_name = ?, last_name = ?, email = ?, commune = ?, quartier = ?, address = ?,
          notification_consent = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        String(body.first_name ?? actor.customer.first_name).trim().slice(0, 80) || actor.customer.first_name,
        String(body.last_name ?? actor.customer.last_name ?? '').trim().slice(0, 80),
        String(body.email ?? actor.customer.email ?? '').trim().toLowerCase().slice(0, 120),
        String(body.commune ?? actor.customer.commune ?? '').trim().slice(0, 80),
        String(body.quartier ?? actor.customer.quartier ?? '').trim().slice(0, 80),
        String(body.address ?? actor.customer.address ?? '').trim().slice(0, 220),
        body.notification_consent === undefined ? actor.customer.notification_consent : body.notification_consent ? 1 : 0,
        actor.id,
        actor.tenantId
      )
      .run();

    const updated = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(actor.id, actor.tenantId)
      .first();
    delete updated.password_hash;
    return ok(deps, { customer: updated });
  }

  // 7. Changement de mot de passe client
  if (path === '/api/pressing/client/password' && method === 'POST') {
    const ip = getClientIp(request);
    const rateKey = `cust_pwd:${actor.tenantId}:${actor.id}:${ip}`;
    const rl = await checkAuthRateLimit(deps.db, rateKey);
    if (!rl.allowed) {
      return fail(deps, `Trop de tentatives. Réessayez dans ${Math.ceil(rl.retryAfterSec / 60)} min.`, 429);
    }
    const body: any = await request.json().catch(() => ({}));
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');
    if (newPassword.length < 6) {
      return fail(deps, 'Le nouveau mot de passe doit contenir au moins 6 caractères.', 400);
    }
    if (actor.customer.password_hash) {
      const okPwd = await verifyPasswordPbkdf2(currentPassword, String(actor.customer.password_hash));
      if (!okPwd) {
        await recordAuthFailure(deps.db, rateKey);
        return fail(deps, 'Mot de passe actuel incorrect.', 401);
      }
    }
    await clearAuthFailures(deps.db, rateKey);
    const nextHash = await hashPasswordPbkdf2(newPassword);
    await deps.db
      .prepare('UPDATE lp_customers SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
      .bind(nextHash, actor.id, actor.tenantId)
      .run();
    return ok(deps, { ok: true });
  }

  // 8. Demande d'assistance client -> journalisée dans le pressing
  if (path === '/api/pressing/client/support' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const subject = String(body.subject || 'Demande d’assistance').trim().slice(0, 120);
    const message = String(body.message || '').trim().slice(0, 1000);
    if (!message) return fail(deps, 'Veuillez décrire votre demande.', 400);

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: 'customer',
      actorId: actor.id,
      actorName: `${actor.customer.first_name || ''} ${actor.customer.last_name || ''}`.trim(),
      action: 'customer_support_request',
      targetType: 'customer',
      targetId: actor.id,
      summary: `Message client [${subject}] : ${message.slice(0, 180)}`,
      metadata: { subject, message, phone: actor.customer.phone },
    });
    return ok(deps, { ok: true, message: 'Votre demande a bien été transmise au pressing.' }, 201);
  }

  // 9. Messagerie directe client <-> pressing multi-pressings (/api/pressing/client/messages*)
  if (path === '/api/pressing/client/messages' && method === 'GET') {
    const slugFilter = sanitizeSlug(url.searchParams.get('slug') || '');
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    const targetList = slugFilter
      ? memberships.filter((m: any) => String(m.tenant_slug) === slugFilter)
      : memberships;

    const conversations: any[] = [];
    const allMessages: any[] = [];
    let totalUnread = 0;

    for (const m of targetList) {
      const res = await deps.db
        .prepare(
          `SELECT id, tenant_id, customer_id, order_id, order_ref, sender_type, sender_id, sender_name, body, is_read_by_client, is_read_by_staff, created_at
           FROM lp_messages
           WHERE tenant_id = ? AND customer_id = ?
           ORDER BY created_at ASC LIMIT 200`
        )
        .bind(m.tenant_id, m.customer_id)
        .all()
        .catch(() => ({ results: [] }));
      const rows = (res?.results || []).map((msg: any) => ({
        ...msg,
        tenant_slug: m.tenant_slug,
        tenant_name: m.tenant_name,
      }));
      const unread = rows.filter((msg: any) => msg.sender_type !== 'customer' && Number(msg.is_read_by_client || 0) === 0).length;
      totalUnread += unread;
      const last = rows.length > 0 ? rows[rows.length - 1] : null;
      conversations.push({
        tenant_id: m.tenant_id,
        tenant_slug: m.tenant_slug,
        tenant_name: m.tenant_name,
        tenant_logo_url: m.tenant_logo_url || '',
        last_message: last ? String(last.body || '') : 'Démarrer la discussion',
        last_message_at: last ? last.created_at : null,
        unread_count: unread,
      });
      allMessages.push(...rows);
    }

    allMessages.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
    return ok(deps, {
      conversations,
      messages: allMessages,
      unread_count: totalUnread,
    });
  }

  if (path === '/api/pressing/client/messages' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const text = String(body.body || body.message || '').trim().slice(0, 2000);
    if (!text) return fail(deps, 'Veuillez saisir un message.', 400);

    let targetTenant = actor.tenant;
    let targetCustomer = actor.customer;
    const requestedSlug = sanitizeSlug(body.slug || request.headers.get('X-LP-Pressing-Slug') || '');
    if (requestedSlug && requestedSlug !== actor.tenant.slug) {
      const foundTenant = await getTenantBySlug(deps.db, requestedSlug);
      if (!foundTenant || foundTenant.status !== 'active') {
        return fail(deps, 'Pressing introuvable ou indisponible.', 404);
      }
      const ensured = await ensureMembershipForTenant(deps.db, actor.primaryCustomer, foundTenant);
      targetTenant = foundTenant;
      targetCustomer = ensured.customer;
    }

    let orderId = '';
    let orderRef = '';
    const rawOrderId = String(body.order_id || '').trim();
    if (rawOrderId) {
      const ord = await deps.db
        .prepare('SELECT id, order_ref FROM lp_orders WHERE id = ? AND tenant_id = ? AND customer_id = ? LIMIT 1')
        .bind(rawOrderId, targetTenant.id, targetCustomer.id)
        .first()
        .catch(() => null);
      if (ord) {
        orderId = String(ord.id);
        orderRef = String(ord.order_ref || '');
      }
    }

    const msgId = generateLpId('lpmsg');
    const senderName =
      `${targetCustomer.first_name || ''} ${targetCustomer.last_name || ''}`.trim() ||
      String(targetCustomer.phone || 'Client');

    await deps.db
      .prepare(
        `INSERT INTO lp_messages (
          id, tenant_id, customer_id, order_id, order_ref, sender_type, sender_id, sender_name, body,
          is_read_by_client, is_read_by_staff
        ) VALUES (?, ?, ?, ?, ?, 'customer', ?, ?, ?, 1, 0)`
      )
      .bind(msgId, targetTenant.id, targetCustomer.id, orderId, orderRef, targetCustomer.id, senderName, text)
      .run();

    const created = await deps.db
      .prepare('SELECT * FROM lp_messages WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(msgId, targetTenant.id)
      .first()
      .catch(() => null);

    return ok(
      deps,
      {
        message: created ? { ...created, tenant_slug: targetTenant.slug, tenant_name: targetTenant.name } : null,
      },
      201
    );
  }

  if (path === '/api/pressing/client/messages/read' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const slugFilter = sanitizeSlug(body.slug || '');
    const memberships = await listCustomerMemberships(deps.db, actor.primaryCustomer);
    const targetList = slugFilter
      ? memberships.filter((m: any) => String(m.tenant_slug) === slugFilter)
      : memberships;
    for (const m of targetList) {
      await deps.db
        .prepare('UPDATE lp_messages SET is_read_by_client = 1 WHERE tenant_id = ? AND customer_id = ? AND is_read_by_client = 0')
        .bind(m.tenant_id, m.customer_id)
        .run()
        .catch(() => {});
    }
    return ok(deps, { ok: true });
  }

  return null;
}
