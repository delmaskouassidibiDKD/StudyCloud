/**
 * ============================================================================
 * LAVA PRESSING — ROUTES ESPACE CLIENT AUTHENTIFIÉ (/api/pressing/client/*)
 * ============================================================================
 * Isolation stricte : un client connecté ne peut lire/modifier QUE ses propres
 * données (WHERE tenant_id = actor.tenantId AND customer_id = actor.id).
 */
import {
  LavaPressingDeps,
  fail,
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
  recordAuthFailure,
  verifyPasswordPbkdf2,
} from './security';

export async function handleLavaPressingClientRoutes(
  request: Request,
  _url: URL,
  path: string,
  method: string,
  deps: LavaPressingDeps
): Promise<Response | null> {
  if (!path.startsWith('/api/pressing/client/')) return null;

  await ensureLavaPressingSchema(deps.db);
  const auth = await resolveCustomerActor(request, deps);
  if (auth.errorResponse || !auth.actor) return auth.errorResponse!;
  const actor = auth.actor;

  // 1. Accueil client (profil, branding pressing, KPIs, QR Code actif, dernière commande)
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

  // 2. Mes commandes
  if (path === '/api/pressing/client/orders' && method === 'GET') {
    const res = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE tenant_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 100')
      .bind(actor.tenantId, actor.id)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { orders: res?.results || [] });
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

  // 5. Mes notifications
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

  // 9. Messagerie directe client <-> pressing (/api/pressing/client/messages*)
  if (path === '/api/pressing/client/messages' && method === 'GET') {
    const res = await deps.db
      .prepare(
        `SELECT id, tenant_id, customer_id, order_id, order_ref, sender_type, sender_id, sender_name, body, is_read_by_client, is_read_by_staff, created_at
         FROM lp_messages
         WHERE tenant_id = ? AND customer_id = ?
         ORDER BY created_at ASC LIMIT 300`
      )
      .bind(actor.tenantId, actor.id)
      .all()
      .catch(() => ({ results: [] }));

    const rows = (res?.results || []).map((m: any) => ({
      ...m,
      tenant_slug: actor.tenant.slug,
      tenant_name: actor.tenant.name,
    }));
    const unreadCount = rows.filter(
      (m: any) => m.sender_type !== 'customer' && Number(m.is_read_by_client || 0) === 0
    ).length;
    const last = rows.length > 0 ? rows[rows.length - 1] : null;
    const conversations = [
      {
        tenant_id: actor.tenant.id,
        tenant_slug: actor.tenant.slug,
        tenant_name: actor.tenant.name,
        tenant_logo_url: actor.tenant.logo_url || '',
        last_message: last ? String(last.body || '') : 'Démarrer la discussion',
        last_message_at: last ? last.created_at : null,
        unread_count: unreadCount,
      },
    ];
    return ok(deps, {
      conversations,
      messages: rows,
      unread_count: unreadCount,
    });
  }

  if (path === '/api/pressing/client/messages' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const text = String(body.body || body.message || '').trim().slice(0, 2000);
    if (!text) return fail(deps, 'Veuillez saisir un message.', 400);

    let orderId = '';
    let orderRef = '';
    const rawOrderId = String(body.order_id || '').trim();
    if (rawOrderId) {
      const ord = await deps.db
        .prepare('SELECT id, order_ref FROM lp_orders WHERE id = ? AND tenant_id = ? AND customer_id = ? LIMIT 1')
        .bind(rawOrderId, actor.tenantId, actor.id)
        .first()
        .catch(() => null);
      if (ord) {
        orderId = String(ord.id);
        orderRef = String(ord.order_ref || '');
      }
    }

    const msgId = generateLpId('lpmsg');
    const senderName =
      `${actor.customer.first_name || ''} ${actor.customer.last_name || ''}`.trim() ||
      String(actor.customer.phone || 'Client');

    await deps.db
      .prepare(
        `INSERT INTO lp_messages (
          id, tenant_id, customer_id, order_id, order_ref, sender_type, sender_id, sender_name, body,
          is_read_by_client, is_read_by_staff
        ) VALUES (?, ?, ?, ?, ?, 'customer', ?, ?, ?, 1, 0)`
      )
      .bind(msgId, actor.tenantId, actor.id, orderId, orderRef, actor.id, senderName, text)
      .run();

    const created = await deps.db
      .prepare('SELECT * FROM lp_messages WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(msgId, actor.tenantId)
      .first()
      .catch(() => null);

    return ok(
      deps,
      {
        message: created ? { ...created, tenant_slug: actor.tenant.slug, tenant_name: actor.tenant.name } : null,
      },
      201
    );
  }

  if (path === '/api/pressing/client/messages/read' && method === 'POST') {
    await deps.db
      .prepare(
        `UPDATE lp_messages SET is_read_by_client = 1
         WHERE tenant_id = ? AND customer_id = ? AND is_read_by_client = 0`
      )
      .bind(actor.tenantId, actor.id)
      .run();
    return ok(deps, { ok: true });
  }

  return null;
}
