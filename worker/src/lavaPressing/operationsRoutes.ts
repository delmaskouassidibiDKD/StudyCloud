/**
 * ============================================================================
 * LAVA PRESSING — CATALOGUE VÊTEMENTS, SERVICES & TARIFS, COMMANDES,
 * SUIVI KANBAN/TABLEAU, CONTRÔLE QUALITÉ, RETRAITS & LIVRAISONS
 * ============================================================================
 * - Recalcul 100 % côté serveur en entiers FCFA (XOF)
 * - Snapshot des prix unitaires sur chaque ligne de commande (historique protégé)
 * - Isolation multi-tenant stricte + RBAC serveur (livreur = ses livraisons seules)
 */
import {
  LavaPressingDeps,
  LpStaffActor,
  dispatchLpNotification,
  fail,
  findOpenCashSession,
  generateSequentialCode,
  isDigitalPaymentMethod,
  ok,
  requirePerm,
  resolveStaffOrOwnerActor,
} from './context';
import { ensureLavaPressingSchema, seedInitialCatalogForTenant } from './schema';
import { generateLpId, logLpActivity, safeIntXof, sanitizeMediaUrl } from './security';

const VALID_ORDER_STATUSES = new Set([
  'received',
  'pending',
  'washing',
  'dry_cleaning',
  'drying',
  'ironing',
  'quality_check',
  'ready',
  'partially_picked_up',
  'picked_up',
  'anomaly',
  'cancelled',
]);

const VALID_DELIVERY_STATUSES = new Set([
  'to_prepare',
  'assigned',
  'in_transit',
  'delivered',
  'failed',
  'rescheduled',
]);

function computePaymentStatus(totalXof: number, paidXof: number, refundedXof = 0): string {
  const netPaid = Math.max(0, paidXof - refundedXof);
  if (totalXof <= 0) return 'paid';
  if (netPaid >= totalXof) return 'paid';
  if (netPaid > 0) return 'partial';
  return 'unpaid';
}

export async function handleLavaPressingOperationsRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: LavaPressingDeps
): Promise<Response | null> {
  const isOpsPath =
    path.startsWith('/api/pressing/catalog') ||
    path.startsWith('/api/pressing/orders') ||
    path.startsWith('/api/pressing/deliveries');

  if (!isOpsPath) return null;

  await ensureLavaPressingSchema(deps.db);
  const auth = await resolveStaffOrOwnerActor(request, deps);
  if (auth.errorResponse || !auth.actor) return auth.errorResponse!;
  const actor: LpStaffActor = auth.actor;

  // ==========================================================================
  // 1. CATALOGUE VÊTEMENTS, CATÉGORIES, SERVICES & MATRICE TARIFAIRE
  // ==========================================================================
  if (path === '/api/pressing/catalog' && method === 'GET') {
    const [cats, garments, services, prices] = await Promise.all([
      deps.db
        .prepare('SELECT * FROM lp_garment_categories WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC')
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_garments WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC')
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_services WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC')
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_garment_service_prices WHERE tenant_id = ?')
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    return ok(deps, {
      categories: cats?.results || [],
      garments: garments?.results || [],
      services: services?.results || [],
      prices: prices?.results || [],
    });
  }

  // Charger le catalogue standard (vêtements, photos par défaut, services & tarifs de base) à la demande du gérant
  if (path === '/api/pressing/catalog/load-defaults' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const summary = await seedInitialCatalogForTenant(deps.db, actor.tenantId);
    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'catalog_defaults_loaded',
      targetType: 'catalog',
      targetId: actor.tenantId,
      summary: `Chargement du catalogue standard (${summary.addedGarments} vêtement(s), ${summary.addedServices} service(s), ${summary.updatedPhotos} photo(s) associée(s))`,
    });
    const [cats, garments, services, prices] = await Promise.all([
      deps.db.prepare('SELECT * FROM lp_garment_categories WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC').bind(actor.tenantId).all().catch(() => ({ results: [] })),
      deps.db.prepare('SELECT * FROM lp_garments WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC').bind(actor.tenantId).all().catch(() => ({ results: [] })),
      deps.db.prepare('SELECT * FROM lp_services WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC').bind(actor.tenantId).all().catch(() => ({ results: [] })),
      deps.db.prepare('SELECT * FROM lp_garment_service_prices WHERE tenant_id = ?').bind(actor.tenantId).all().catch(() => ({ results: [] })),
    ]);
    return ok(deps, {
      loaded: true,
      summary,
      categories: cats?.results || [],
      garments: garments?.results || [],
      services: services?.results || [],
      prices: prices?.results || [],
    });
  }

  // Créer une catégorie de vêtements
  if (path === '/api/pressing/catalog/categories' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return fail(deps, 'Nom de catégorie requis.', 400);
    const id = generateLpId('lpcat');
    await deps.db
      .prepare(
        'INSERT INTO lp_garment_categories (id, tenant_id, name, icon_key, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)'
      )
      .bind(id, actor.tenantId, name, String(body.icon_key || 'shirt').slice(0, 32), safeIntXof(body.sort_order, 0, 999))
      .run();
    return ok(deps, { id, name }, 201);
  }

  const catMatch = path.match(/^\/api\/pressing\/catalog\/categories\/([^/]+)$/);
  if (catMatch && method === 'DELETE') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const catId = decodeURIComponent(catMatch[1]);
    const existing = await deps.db
      .prepare('SELECT id FROM lp_garment_categories WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(catId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Catégorie introuvable.', 404);
    const usage = await deps.db
      .prepare('SELECT COUNT(*) as cnt FROM lp_garments WHERE category_id = ? AND tenant_id = ?')
      .bind(catId, actor.tenantId)
      .first()
      .catch(() => ({ cnt: 0 }));
    if (Number(usage?.cnt || 0) > 0) {
      return fail(
        deps,
        `Cette catégorie contient encore ${usage.cnt} vêtement(s). Déplacez ou supprimez-les d’abord.`,
        400
      );
    }
    await deps.db
      .prepare('DELETE FROM lp_garment_categories WHERE id = ? AND tenant_id = ?')
      .bind(catId, actor.tenantId)
      .run();
    return ok(deps, { deleted: true, id: catId });
  }

  // Créer / modifier un vêtement
  if (path === '/api/pressing/catalog/garments' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 100);
    const categoryId = String(body.category_id || '').trim();
    if (!name || !categoryId) return fail(deps, 'Nom du vêtement et catégorie requis.', 400);
    const validCat = await deps.db
      .prepare('SELECT id FROM lp_garment_categories WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(categoryId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!validCat) return fail(deps, 'Catégorie introuvable dans votre pressing.', 404);
    const id = generateLpId('lpgar');
    await deps.db
      .prepare(
        `INSERT INTO lp_garments (id, tenant_id, category_id, name, description, image_url, default_price_xof, allowed_service_ids_json, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .bind(
        id,
        actor.tenantId,
        categoryId,
        name,
        String(body.description || '').trim().slice(0, 300),
        sanitizeMediaUrl(body.image_url, ''),
        safeIntXof(body.default_price_xof, 0, 10_000_000),
        JSON.stringify(Array.isArray(body.allowed_service_ids) ? body.allowed_service_ids : []),
        safeIntXof(body.sort_order, 0, 999)
      )
      .run();
    const row = await deps.db.prepare('SELECT * FROM lp_garments WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).first();
    return ok(deps, { garment: row }, 201);
  }

  const garMatch = path.match(/^\/api\/pressing\/catalog\/garments\/([^/]+)$/);
  if (garMatch && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const garmentId = decodeURIComponent(garMatch[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM lp_garments WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(garmentId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Vêtement introuvable.', 404);
    const body: any = await request.json().catch(() => ({}));
    const nextCategoryId = String(body.category_id ?? existing.category_id).trim();
    if (nextCategoryId !== existing.category_id) {
      const validCat = await deps.db
        .prepare('SELECT id FROM lp_garment_categories WHERE id = ? AND tenant_id = ? LIMIT 1')
        .bind(nextCategoryId, actor.tenantId)
        .first()
        .catch(() => null);
      if (!validCat) return fail(deps, 'Catégorie introuvable dans votre pressing.', 404);
    }
    const nextImageUrl =
      body.image_url !== undefined ? sanitizeMediaUrl(body.image_url, '') : sanitizeMediaUrl(existing.image_url, '');
    await deps.db
      .prepare(
        `UPDATE lp_garments SET
          category_id = ?, name = ?, description = ?, image_url = ?, default_price_xof = ?,
          is_active = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        nextCategoryId,
        String(body.name ?? existing.name).trim().slice(0, 100),
        String(body.description ?? existing.description ?? '').trim().slice(0, 300),
        nextImageUrl,
        body.default_price_xof !== undefined
          ? safeIntXof(body.default_price_xof, 0, 10_000_000)
          : existing.default_price_xof,
        body.is_active === undefined ? existing.is_active : body.is_active ? 1 : 0,
        garmentId,
        actor.tenantId
      )
      .run();
    const updated = await deps.db.prepare('SELECT * FROM lp_garments WHERE id = ? AND tenant_id = ?').bind(garmentId, actor.tenantId).first();
    return ok(deps, { garment: updated });
  }

  if (garMatch && method === 'DELETE') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const garmentId = decodeURIComponent(garMatch[1]);
    const existing = await deps.db
      .prepare('SELECT id FROM lp_garments WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(garmentId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Vêtement introuvable.', 404);
    await deps.db
      .prepare('DELETE FROM lp_garment_service_prices WHERE garment_id = ? AND tenant_id = ?')
      .bind(garmentId, actor.tenantId)
      .run();
    await deps.db
      .prepare('DELETE FROM lp_garments WHERE id = ? AND tenant_id = ?')
      .bind(garmentId, actor.tenantId)
      .run();
    return ok(deps, { deleted: true, id: garmentId });
  }

  // Créer / modifier / supprimer un service
  if (path === '/api/pressing/catalog/services' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 100);
    if (!name) return fail(deps, 'Nom du service requis.', 400);
    const id = generateLpId('lpsvc');
    await deps.db
      .prepare(
        `INSERT INTO lp_services (id, tenant_id, name, description, image_url, default_price_xof, duration_hours, conditions_text, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .bind(
        id,
        actor.tenantId,
        name,
        String(body.description || '').trim().slice(0, 320),
        sanitizeMediaUrl(body.image_url, ''),
        safeIntXof(body.default_price_xof, 0, 10_000_000),
        Math.max(1, Math.min(720, Math.round(Number(body.duration_hours || 48)))),
        String(body.conditions_text || '').trim().slice(0, 300),
        safeIntXof(body.sort_order, 0, 999)
      )
      .run();
    const row = await deps.db.prepare('SELECT * FROM lp_services WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).first();
    return ok(deps, { service: row }, 201);
  }

  const svcMatch = path.match(/^\/api\/pressing\/catalog\/services\/([^/]+)$/);
  if (svcMatch && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const serviceId = decodeURIComponent(svcMatch[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM lp_services WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(serviceId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Service introuvable.', 404);
    const body: any = await request.json().catch(() => ({}));
    const nextImageUrl =
      body.image_url !== undefined ? sanitizeMediaUrl(body.image_url, '') : sanitizeMediaUrl(existing.image_url, '');
    await deps.db
      .prepare(
        `UPDATE lp_services SET
          name = ?, description = ?, image_url = ?, default_price_xof = ?, duration_hours = ?,
          conditions_text = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        String(body.name ?? existing.name).trim().slice(0, 100),
        String(body.description ?? existing.description ?? '').trim().slice(0, 320),
        nextImageUrl,
        body.default_price_xof !== undefined
          ? safeIntXof(body.default_price_xof, 0, 10_000_000)
          : existing.default_price_xof,
        body.duration_hours !== undefined
          ? Math.max(1, Math.min(720, Math.round(Number(body.duration_hours))))
          : existing.duration_hours,
        String(body.conditions_text ?? existing.conditions_text ?? '').trim().slice(0, 300),
        body.is_active === undefined ? existing.is_active : body.is_active ? 1 : 0,
        serviceId,
        actor.tenantId
      )
      .run();
    const updated = await deps.db.prepare('SELECT * FROM lp_services WHERE id = ? AND tenant_id = ?').bind(serviceId, actor.tenantId).first();
    return ok(deps, { service: updated });
  }

  if (svcMatch && method === 'DELETE') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const serviceId = decodeURIComponent(svcMatch[1]);
    const existing = await deps.db
      .prepare('SELECT id FROM lp_services WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(serviceId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Service introuvable.', 404);
    await deps.db
      .prepare('DELETE FROM lp_garment_service_prices WHERE service_id = ? AND tenant_id = ?')
      .bind(serviceId, actor.tenantId)
      .run();
    await deps.db
      .prepare('DELETE FROM lp_services WHERE id = ? AND tenant_id = ?')
      .bind(serviceId, actor.tenantId)
      .run();
    return ok(deps, { deleted: true, id: serviceId });
  }

  // Enregistrement groupé de tarifs vêtement × service (supporte null/vide pour revenir au prix par défaut)
  if (path === '/api/pressing/catalog/prices/bulk' && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const entries: any[] = Array.isArray(body.entries) ? body.entries.slice(0, 500) : [];
    if (entries.length === 0) return ok(deps, { updated: 0 });

    const [garRows, svcRows] = await Promise.all([
      deps.db.prepare('SELECT id FROM lp_garments WHERE tenant_id = ?').bind(actor.tenantId).all().catch(() => ({ results: [] })),
      deps.db.prepare('SELECT id FROM lp_services WHERE tenant_id = ?').bind(actor.tenantId).all().catch(() => ({ results: [] })),
    ]);
    const validGar = new Set((garRows?.results || []).map((r: any) => String(r.id)));
    const validSvc = new Set((svcRows?.results || []).map((r: any) => String(r.id)));

    let updated = 0;
    for (const entry of entries) {
      const gId = String(entry?.garment_id || '').trim();
      const sId = String(entry?.service_id || '').trim();
      if (!validGar.has(gId) || !validSvc.has(sId)) continue;
      if (entry.price_xof === null || entry.price_xof === '' || entry.clear === true) {
        await deps.db
          .prepare('DELETE FROM lp_garment_service_prices WHERE tenant_id = ? AND garment_id = ? AND service_id = ?')
          .bind(actor.tenantId, gId, sId)
          .run();
        updated++;
      } else {
        const priceXof = safeIntXof(entry.price_xof, 0, 10_000_000);
        await deps.db
          .prepare(
            `INSERT INTO lp_garment_service_prices (id, tenant_id, garment_id, service_id, price_xof, updated_at)
             VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(tenant_id, garment_id, service_id) DO UPDATE SET price_xof = excluded.price_xof, updated_at = CURRENT_TIMESTAMP`
          )
          .bind(generateLpId('gsp'), actor.tenantId, gId, sId, priceXof)
          .run();
        updated++;
      }
    }
    return ok(deps, { updated });
  }

  // Enregistrer ou réinitialiser un tarif spécifique vêtement × service (n'altère jamais les commandes existantes)
  if (path === '/api/pressing/catalog/prices' && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_catalog', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const garmentId = String(body.garment_id || '').trim();
    const serviceId = String(body.service_id || '').trim();
    if (!garmentId || !serviceId) return fail(deps, 'Vêtement et service requis.', 400);
    const [garRow, svcRow] = await Promise.all([
      deps.db.prepare('SELECT id FROM lp_garments WHERE id = ? AND tenant_id = ? LIMIT 1').bind(garmentId, actor.tenantId).first().catch(() => null),
      deps.db.prepare('SELECT id FROM lp_services WHERE id = ? AND tenant_id = ? LIMIT 1').bind(serviceId, actor.tenantId).first().catch(() => null),
    ]);
    if (!garRow || !svcRow) return fail(deps, 'Vêtement ou service introuvable dans votre pressing.', 404);

    if (body.price_xof === null || body.price_xof === '' || body.clear === true) {
      await deps.db
        .prepare('DELETE FROM lp_garment_service_prices WHERE tenant_id = ? AND garment_id = ? AND service_id = ?')
        .bind(actor.tenantId, garmentId, serviceId)
        .run();
      return ok(deps, { garment_id: garmentId, service_id: serviceId, price_xof: null });
    }

    const priceXof = safeIntXof(body.price_xof, 0, 10_000_000);
    await deps.db
      .prepare(
        `INSERT INTO lp_garment_service_prices (id, tenant_id, garment_id, service_id, price_xof, updated_at)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(tenant_id, garment_id, service_id) DO UPDATE SET price_xof = excluded.price_xof, updated_at = CURRENT_TIMESTAMP`
      )
      .bind(generateLpId('gsp'), actor.tenantId, garmentId, serviceId, priceXof)
      .run();
    return ok(deps, { garment_id: garmentId, service_id: serviceId, price_xof: priceXof });
  }

  // ==========================================================================
  // 2. COMMANDES & DÉPÔTS (LISTE, CRÉATION AVEC CALCUL SERVEUR, DÉTAIL, ÉDITION)
  // ==========================================================================
  if (path === '/api/pressing/orders' && method === 'GET') {
    const canSee =
      actor.permissions.manage_orders ||
      actor.permissions.update_workflow ||
      actor.permissions.manage_pickups ||
      actor.permissions.manage_payments ||
      actor.permissions.view_dashboard;
    if (!canSee) return fail(deps, 'Accès commandes non autorisé pour votre rôle.', 403);

    const status = String(url.searchParams.get('status') || '').trim();
    const paymentStatus = String(url.searchParams.get('payment_status') || '').trim();
    const customerId = String(url.searchParams.get('customer_id') || '').trim();
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const delayedOnly = url.searchParams.get('delayed') === '1';

    let sql = `
      SELECT o.*, c.first_name as customer_first_name, c.last_name as customer_last_name,
        c.phone as customer_phone, c.customer_code
      FROM lp_orders o
      LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
      WHERE o.tenant_id = ?
    `;
    const binds: any[] = [actor.tenantId];
    if (status && VALID_ORDER_STATUSES.has(status)) {
      sql += ' AND o.status = ?';
      binds.push(status);
    }
    if (paymentStatus && ['unpaid', 'partial', 'paid'].includes(paymentStatus)) {
      sql += ' AND o.payment_status = ?';
      binds.push(paymentStatus);
    }
    if (customerId) {
      sql += ' AND o.customer_id = ?';
      binds.push(customerId);
    }
    if (q) {
      sql +=
        ' AND (LOWER(o.order_ref) LIKE ? OR LOWER(c.first_name) LIKE ? OR LOWER(c.last_name) LIKE ? OR c.phone LIKE ?)';
      const like = `%${q}%`;
      binds.push(like, like, like, like);
    }
    sql += ' ORDER BY o.created_at DESC LIMIT 250';

    const res = await deps.db.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }));
    const nowIso = new Date().toISOString();
    let orders = (res?.results || []).map((o: any) => ({
      ...o,
      is_delayed:
        Boolean(o.expected_ready_at) &&
        !['ready', 'picked_up', 'cancelled'].includes(o.status) &&
        String(o.expected_ready_at) < nowIso,
    }));
    if (delayedOnly) {
      orders = orders.filter((o: any) => o.is_delayed);
    }
    return ok(deps, { orders });
  }

  // Création de commande (TOUS les montants recalculés côté serveur en FCFA entiers!)
  if (path === '/api/pressing/orders' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_orders', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const customerId = String(body.customer_id || '').trim();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (!customerId) return fail(deps, 'Veuillez sélectionner un client.', 400);
    if (rawItems.length === 0) return fail(deps, 'Ajoutez au moins un vêtement à la commande.', 400);

    // Vérification stricte appartenance client au pressing
    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!customer) return fail(deps, 'Client introuvable dans votre pressing.', 404);
    if (customer.status !== 'active') return fail(deps, 'Impossible de créer une commande pour un client désactivé.', 400);

    // Charger catalogue & tarifs du tenant pour calcul 100 % côté serveur (empêche manipulation navigateur)
    const [garRes, svcRes, priceRes] = await Promise.all([
      deps.db.prepare('SELECT * FROM lp_garments WHERE tenant_id = ?').bind(actor.tenantId).all(),
      deps.db.prepare('SELECT * FROM lp_services WHERE tenant_id = ?').bind(actor.tenantId).all(),
      deps.db.prepare('SELECT * FROM lp_garment_service_prices WHERE tenant_id = ?').bind(actor.tenantId).all(),
    ]);
    const garMap = new Map<string, any>((garRes?.results || []).map((g: any) => [String(g.id), g]));
    const svcMap = new Map<string, any>((svcRes?.results || []).map((s: any) => [String(s.id), s]));
    const matrixMap = new Map<string, number>(
      (priceRes?.results || []).map((p: any) => [`${p.garment_id}::${p.service_id}`, Number(p.price_xof)])
    );

    const resolvedItems: Array<{
      id: string;
      garment_id: string;
      garment_name: string;
      service_id: string;
      service_name: string;
      quantity: number;
      unit_price_xof: number;
      line_total_xof: number;
      color: string;
      brand: string;
      description: string;
      defects: string;
      stains: string;
      accessories: string;
      special_instructions: string;
    }> = [];

    let subtotalXof = 0;
    let totalPieces = 0;

    for (const raw of rawItems) {
      const qty = safeIntXof(raw.quantity ?? 1, 1, 500);
      const gar = raw.garment_id ? garMap.get(String(raw.garment_id)) : null;
      const svc = raw.service_id ? svcMap.get(String(raw.service_id)) : null;
      const customName = String(raw.garment_name || '').trim().slice(0, 100);
      if (!gar && !customName) {
        return fail(deps, 'Chaque ligne doit référencer un vêtement ou un nom saisi.', 400);
      }

      // Prix unitaire : le gérant/comptoir authentifié (manage_orders) peut saisir librement son prix (y compris 0/facultatif).
      // Si aucun prix explicite n'est envoyé, on applique automatiquement le tarif matrice / catalogue.
      const hasExplicitPrice =
        raw.unit_price_xof !== undefined &&
        raw.unit_price_xof !== null &&
        String(raw.unit_price_xof).trim() !== '';

      let unitPrice = 0;
      if (hasExplicitPrice) {
        unitPrice = safeIntXof(raw.unit_price_xof, 0, 5_000_000);
      } else if (gar && svc && matrixMap.has(`${gar.id}::${svc.id}`)) {
        unitPrice = safeIntXof(matrixMap.get(`${gar.id}::${svc.id}`), 0);
      } else if (gar) {
        unitPrice = safeIntXof(gar.default_price_xof, 0);
      } else if (svc) {
        unitPrice = safeIntXof(svc.default_price_xof, 0);
      }

      const lineTotal = qty * unitPrice;
      subtotalXof += lineTotal;
      totalPieces += qty;

      resolvedItems.push({
        id: generateLpId('oit'),
        garment_id: gar ? String(gar.id) : '',
        garment_name: gar ? String(gar.name) : customName,
        service_id: svc ? String(svc.id) : '',
        service_name: svc ? String(svc.name) : String(raw.service_name || 'Lavage standard').trim().slice(0, 100),
        quantity: qty,
        unit_price_xof: unitPrice,
        line_total_xof: lineTotal,
        color: String(raw.color || '').trim().slice(0, 40),
        brand: String(raw.brand || '').trim().slice(0, 60),
        description: String(raw.description || '').trim().slice(0, 200),
        defects: String(raw.defects || '').trim().slice(0, 600),
        stains: String(raw.stains || '').trim().slice(0, 200),
        accessories: String(raw.accessories || '').trim().slice(0, 140),
        special_instructions: String(raw.special_instructions || '').trim().slice(0, 240),
      });
    }

    const extraFeesXof = safeIntXof(body.extra_fees_xof ?? 0, 0, 10_000_000);
    const maxDiscount = subtotalXof + extraFeesXof;
    const discountXof = safeIntXof(body.discount_xof ?? 0, 0, maxDiscount);
    const totalXof = Math.max(0, subtotalXof + extraFeesXof - discountXof);

    const initialPaymentXof = safeIntXof(body.initial_payment_xof ?? 0, 0, totalXof);
    if (initialPaymentXof === 0 && totalXof > 0 && !actor.tenant.settings?.allow_deferred_payments) {
      return fail(deps, 'Le paiement ultérieur est désactivé dans les paramètres de ce pressing.', 400);
    }
    if (initialPaymentXof > 0 && initialPaymentXof < totalXof && !actor.tenant.settings?.allow_partial_payments) {
      return fail(deps, 'Le paiement partiel est désactivé dans les paramètres de ce pressing.', 400);
    }

    const paymentMethod = String(body.payment_method || 'cash').trim().slice(0, 40);
    const externalRef = String(body.external_ref || '').trim().slice(0, 80);
    const balanceXof = Math.max(0, totalXof - initialPaymentXof);
    const paymentStatus = computePaymentStatus(totalXof, initialPaymentXof, 0);

    const orderId = generateLpId('ord');
    const orderRef = await generateSequentialCode(
      deps.db,
      actor.tenantId,
      'lp_orders',
      actor.tenant.order_prefix || 'LP',
      true
    );
    const defaultReadyDate = new Date(
      Date.now() + (actor.tenant.default_turnaround_hours || 48) * 3600 * 1000
    ).toISOString();
    const expectedReadyAt = String(body.expected_ready_at || defaultReadyDate).trim().slice(0, 40);
    const priority = ['normal', 'urgent', 'express'].includes(body.priority) ? body.priority : 'normal';
    const fulfillmentMode = body.fulfillment_mode === 'delivery' ? 'delivery' : 'pickup';
    const notes = String(body.notes || '').trim().slice(0, 500);
    const depositPhotos = Array.isArray(body.deposit_photos)
      ? body.deposit_photos
          .map((u: any) => sanitizeMediaUrl(u, ''))
          .filter((u: string) => u.length > 0)
          .slice(0, 4)
      : [];

    await deps.db
      .prepare(
        `INSERT INTO lp_orders (
          id, tenant_id, order_ref, customer_id, status, priority, fulfillment_mode,
          deposited_at, expected_ready_at, subtotal_xof, extra_fees_xof, discount_xof,
          total_xof, paid_xof, refunded_xof, balance_xof, payment_status, items_count,
          notes, deposit_photos_json, created_by_id, created_by_name
        ) VALUES (?, ?, ?, ?, 'received', ?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        orderId,
        actor.tenantId,
        orderRef,
        customerId,
        priority,
        fulfillmentMode,
        expectedReadyAt,
        subtotalXof,
        extraFeesXof,
        discountXof,
        totalXof,
        initialPaymentXof,
        balanceXof,
        paymentStatus,
        totalPieces,
        notes,
        JSON.stringify(depositPhotos),
        actor.id,
        actor.displayName
      )
      .run();

    // Insertion des lignes d'articles avec étiquette unique scannable
    for (let i = 0; i < resolvedItems.length; i++) {
      const it = resolvedItems[i];
      const tagCode = `${orderRef}-${String(i + 1).padStart(2, '0')}`;
      await deps.db
        .prepare(
          `INSERT INTO lp_order_items (
            id, tenant_id, order_id, item_tag_code, garment_id, garment_name, service_id, service_name,
            quantity, unit_price_xof, line_total_xof, color, brand, description, defects, stains,
            accessories, special_instructions, item_status, picked_up_qty
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', 0)`
        )
        .bind(
          it.id,
          actor.tenantId,
          orderId,
          tagCode,
          it.garment_id,
          it.garment_name,
          it.service_id,
          it.service_name,
          it.quantity,
          it.unit_price_xof,
          it.line_total_xof,
          it.color,
          it.brand,
          it.description,
          it.defects,
          it.stains,
          it.accessories,
          it.special_instructions
        )
        .run();
    }

    // Historique initial
    await deps.db
      .prepare(
        `INSERT INTO lp_order_status_history (id, tenant_id, order_id, old_status, new_status, actor_id, actor_name, comment)
         VALUES (?, ?, ?, '', 'received', ?, ?, 'Dépôt enregistré')`
      )
      .bind(generateLpId('osh'), actor.tenantId, orderId, actor.id, actor.displayName)
      .run();

    // Paiement initial éventuel
    let initialPaymentRecord: any = null;
    if (initialPaymentXof > 0) {
      const payId = generateLpId('pay');
      const payRef = await generateSequentialCode(deps.db, actor.tenantId, 'lp_payments', 'PAY', true);
      const isDigital = isDigitalPaymentMethod(actor.tenant, paymentMethod) ? 1 : 0;
      const openCash = await findOpenCashSession(deps.db, actor.tenantId, actor.id);
      await deps.db
        .prepare(
          `INSERT INTO lp_payments (
            id, tenant_id, payment_ref, idempotency_key, customer_id, order_id, source_type,
            amount_xof, method, is_digital, external_ref, status, cashier_id, cashier_name, cash_session_id, notes
          ) VALUES (?, ?, ?, ?, ?, ?, 'pressing', ?, ?, ?, ?, 'confirmed', ?, ?, ?, 'Paiement au dépôt')`
        )
        .bind(
          payId,
          actor.tenantId,
          payRef,
          body.idempotency_key ? String(body.idempotency_key).slice(0, 80) : null,
          customerId,
          orderId,
          initialPaymentXof,
          paymentMethod,
          isDigital,
          externalRef,
          actor.id,
          actor.displayName,
          openCash ? String(openCash.id) : ''
        )
        .run();
      initialPaymentRecord = { id: payId, payment_ref: payRef, amount_xof: initialPaymentXof, method: paymentMethod };
    }

    // Génération de facture/reçu numéroté
    const invId = generateLpId('inv');
    const invNumber = await generateSequentialCode(deps.db, actor.tenantId, 'lp_invoices', 'FAC', true);
    await deps.db
      .prepare(
        `INSERT INTO lp_invoices (id, tenant_id, invoice_number, invoice_type, order_id, customer_id, total_xof, paid_xof, balance_xof, payload_json)
         VALUES (?, ?, ?, 'order', ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        invId,
        actor.tenantId,
        invNumber,
        orderId,
        customerId,
        totalXof,
        initialPaymentXof,
        balanceXof,
        JSON.stringify({ order_ref: orderRef, items: resolvedItems })
      )
      .run();

    // Si livraison demandée, créer automatiquement la fiche livraison
    if (fulfillmentMode === 'delivery') {
      const deliveryAddr = String(body.delivery_address || customer.address || `${customer.commune || ''} ${customer.quartier || ''}`).trim() || 'À confirmer';
      await deps.db
        .prepare(
          `INSERT INTO lp_deliveries (id, tenant_id, order_id, customer_id, address, phone, fee_xof, scheduled_at, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'to_prepare')`
        )
        .bind(
          generateLpId('del'),
          actor.tenantId,
          orderId,
          customerId,
          deliveryAddr,
          String(body.delivery_phone || customer.phone),
          safeIntXof(body.delivery_fee_xof ?? 0, 0, 500_000),
          expectedReadyAt
        )
        .run();
    }

    // Mettre à jour dernière visite client
    await deps.db
      .prepare('UPDATE lp_customers SET last_visit_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
      .bind(customerId, actor.tenantId)
      .run()
      .catch(() => {});

    // Notification client dépôt enregistré
    const notif = await dispatchLpNotification(deps.db, deps.rawEnv, actor.tenant, customer, {
      eventType: 'order_created',
      title: `Dépôt enregistré — ${orderRef}`,
      orderId,
      dedupKey: `order_created:${orderId}`,
      vars: {
        order_ref: orderRef,
        expected_date: expectedReadyAt.slice(0, 10),
        total: totalXof,
        balance: balanceXof,
      },
    });

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'order_created',
      targetType: 'order',
      targetId: orderId,
      summary: `Nouvelle commande ${orderRef} (${totalPieces} pièces — ${totalXof} FCFA)`,
    });

    const createdOrder = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first();
    const createdItems = await deps.db
      .prepare('SELECT * FROM lp_order_items WHERE order_id = ? AND tenant_id = ?')
      .bind(orderId, actor.tenantId)
      .all();

    return ok(
      deps,
      {
        order: createdOrder,
        items: createdItems?.results || [],
        invoice_number: invNumber,
        initial_payment: initialPaymentRecord,
        whatsapp_url: notif.whatsappUrl,
      },
      201
    );
  }

  // Détail complet d'une commande
  const orderDetail = path.match(/^\/api\/pressing\/orders\/([^/]+)$/);
  if (orderDetail && method === 'GET') {
    const orderId = decodeURIComponent(orderDetail[1]);
    const canSeeOrder =
      actor.permissions.manage_orders ||
      actor.permissions.update_workflow ||
      actor.permissions.manage_pickups ||
      actor.permissions.manage_payments ||
      actor.permissions.view_dashboard;
    if (!canSeeOrder) {
      if (actor.role === 'driver') {
        const assignedDeliv = await deps.db
          .prepare('SELECT id FROM lp_deliveries WHERE tenant_id = ? AND order_id = ? AND driver_employee_id = ? LIMIT 1')
          .bind(actor.tenantId, orderId, actor.id)
          .first()
          .catch(() => null);
        if (!assignedDeliv) return fail(deps, 'Accès refusé à cette commande.', 403);
      } else {
        return fail(deps, 'Accès commandes non autorisé pour votre rôle.', 403);
      }
    }
    const order = await deps.db
      .prepare(
        `SELECT o.*, c.first_name as customer_first_name, c.last_name as customer_last_name,
          c.phone as customer_phone, c.email as customer_email, c.customer_code, c.address as customer_address
         FROM lp_orders o
         LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
         WHERE o.id = ? AND o.tenant_id = ? LIMIT 1`
      )
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable dans votre pressing.', 404);

    const [items, history, qc, payments, refunds, invoice] = await Promise.all([
      deps.db.prepare('SELECT * FROM lp_order_items WHERE tenant_id = ? AND order_id = ?').bind(actor.tenantId, orderId).all(),
      deps.db
        .prepare('SELECT * FROM lp_order_status_history WHERE tenant_id = ? AND order_id = ? ORDER BY created_at DESC')
        .bind(actor.tenantId, orderId)
        .all(),
      deps.db
        .prepare('SELECT * FROM lp_quality_checks WHERE tenant_id = ? AND order_id = ? ORDER BY checked_at DESC LIMIT 5')
        .bind(actor.tenantId, orderId)
        .all(),
      deps.db
        .prepare('SELECT * FROM lp_payments WHERE tenant_id = ? AND order_id = ? ORDER BY created_at DESC')
        .bind(actor.tenantId, orderId)
        .all(),
      deps.db
        .prepare('SELECT * FROM lp_refunds WHERE tenant_id = ? AND order_id = ? ORDER BY created_at DESC')
        .bind(actor.tenantId, orderId)
        .all(),
      deps.db
        .prepare('SELECT * FROM lp_invoices WHERE tenant_id = ? AND order_id = ? ORDER BY created_at DESC LIMIT 1')
        .bind(actor.tenantId, orderId)
        .first()
        .catch(() => null),
    ]);

    return ok(deps, {
      order,
      items: items?.results || [],
      history: history?.results || [],
      quality_checks: qc?.results || [],
      payments: payments?.results || [],
      refunds: refunds?.results || [],
      invoice,
    });
  }

  // Modification d'une commande (avec recalcul solde sans effacer les paiements existants!)
  if (orderDetail && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_orders', deps);
    if (denied) return denied;
    const orderId = decodeURIComponent(orderDetail[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Commande introuvable.', 404);
    if (['picked_up', 'cancelled'].includes(existing.status)) {
      return fail(deps, 'Une commande déjà retirée ou annulée ne peut plus être modifiée.', 400);
    }

    const body: any = await request.json().catch(() => ({}));
    const extraFees = body.extra_fees_xof !== undefined ? safeIntXof(body.extra_fees_xof, 0, 10_000_000) : Number(existing.extra_fees_xof || 0);
    const subtotal = Number(existing.subtotal_xof || 0);
    const discount = body.discount_xof !== undefined ? safeIntXof(body.discount_xof, 0, subtotal + extraFees) : Number(existing.discount_xof || 0);
    const nextTotal = Math.max(0, subtotal + extraFees - discount);
    const netPaid = Math.max(0, Number(existing.paid_xof || 0) - Number(existing.refunded_xof || 0));
    const nextBalance = Math.max(0, nextTotal - netPaid);
    const nextPayStatus = computePaymentStatus(nextTotal, Number(existing.paid_xof || 0), Number(existing.refunded_xof || 0));

    await deps.db
      .prepare(
        `UPDATE lp_orders SET
          priority = ?, expected_ready_at = ?, notes = ?, extra_fees_xof = ?, discount_xof = ?,
          total_xof = ?, balance_xof = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        ['normal', 'urgent', 'express'].includes(body.priority) ? body.priority : existing.priority,
        String(body.expected_ready_at ?? existing.expected_ready_at).slice(0, 40),
        String(body.notes ?? existing.notes ?? '').trim().slice(0, 500),
        extraFees,
        discount,
        nextTotal,
        nextBalance,
        nextPayStatus,
        orderId,
        actor.tenantId
      )
      .run();

    await deps.db
      .prepare(
        `INSERT INTO lp_order_status_history (id, tenant_id, order_id, old_status, new_status, actor_id, actor_name, comment)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateLpId('osh'),
        actor.tenantId,
        orderId,
        existing.status,
        existing.status,
        actor.id,
        actor.displayName,
        `Modification commande (Total: ${nextTotal} FCFA, Solde: ${nextBalance} FCFA)`
      )
      .run();

    const updated = await deps.db.prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ?').bind(orderId, actor.tenantId).first();
    return ok(deps, { order: updated });
  }

  // --------------------------------------------------------------------------
  // 3. SUIVI DU TRAITEMENT (TRANSITION STATUT + NOTIFICATION AUTO PRÊT)
  // --------------------------------------------------------------------------
  const orderStatusMatch = path.match(/^\/api\/pressing\/orders\/([^/]+)\/status$/);
  if (orderStatusMatch && method === 'POST') {
    const denied = requirePerm(actor, 'update_workflow', deps);
    if (denied) return denied;
    const orderId = decodeURIComponent(orderStatusMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const nextStatus = String(body.status || '').trim();
    const comment = String(body.comment || '').trim().slice(0, 240);

    if (!VALID_ORDER_STATUSES.has(nextStatus) || nextStatus === 'cancelled') {
      return fail(deps, 'Statut de traitement invalide.', 400);
    }

    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);
    if (order.status === 'cancelled') return fail(deps, 'Commande annulée.', 400);

    await deps.db
      .prepare(
        `UPDATE lp_orders SET
          status = ?,
          ready_at = CASE WHEN ? = 'ready' AND ready_at IS NULL THEN CURRENT_TIMESTAMP ELSE ready_at END,
          updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(nextStatus, nextStatus, orderId, actor.tenantId)
      .run();

    // Synchroniser les articles non encore remis
    await deps.db
      .prepare(
        `UPDATE lp_order_items SET item_status = ?
         WHERE tenant_id = ? AND order_id = ? AND picked_up_qty < quantity`
      )
      .bind(nextStatus, actor.tenantId, orderId)
      .run();

    await deps.db
      .prepare(
        `INSERT INTO lp_order_status_history (id, tenant_id, order_id, old_status, new_status, actor_id, actor_name, comment)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(generateLpId('osh'), actor.tenantId, orderId, order.status, nextStatus, actor.id, actor.displayName, comment)
      .run();

    let whatsappUrl = '';
    if (nextStatus === 'ready') {
      const customer = await deps.db
        .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
        .bind(order.customer_id, actor.tenantId)
        .first()
        .catch(() => null);
      if (customer) {
        const notif = await dispatchLpNotification(deps.db, deps.rawEnv, actor.tenant, customer, {
          eventType: 'order_ready',
          title: `Vos vêtements sont prêts — ${order.order_ref}`,
          orderId,
          dedupKey: `order_ready:${orderId}`,
          vars: {
            order_ref: order.order_ref,
            balance: Number(order.balance_xof || 0),
          },
        });
        whatsappUrl = notif.whatsappUrl;
      }
    }

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'order_status_changed',
      targetType: 'order',
      targetId: orderId,
      summary: `Commande ${order.order_ref} : ${order.status} → ${nextStatus}`,
    });

    const updated = await deps.db.prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ?').bind(orderId, actor.tenantId).first();
    return ok(deps, { order: updated, whatsapp_url: whatsappUrl });
  }

  // --------------------------------------------------------------------------
  // 4. CONTRÔLE QUALITÉ AVANT PASSAGE À PRÊT
  // --------------------------------------------------------------------------
  const qcMatch = path.match(/^\/api\/pressing\/orders\/([^/]+)\/quality-check$/);
  if (qcMatch && method === 'POST') {
    const denied = requirePerm(actor, 'validate_quality', deps);
    if (denied) return denied;
    const orderId = decodeURIComponent(qcMatch[1]);
    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);

    const body: any = await request.json().catch(() => ({}));
    const qcId = generateLpId('qc');
    const allPresent = body.all_items_present !== false ? 1 : 0;
    const noStains = body.no_residual_stains !== false ? 1 : 0;
    const ironingOk = body.ironing_ok !== false ? 1 : 0;
    const foldingOk = body.folding_ok !== false ? 1 : 0;
    const tagsOk = body.tags_verified !== false ? 1 : 0;

    await deps.db
      .prepare(
        `INSERT INTO lp_quality_checks (
          id, tenant_id, order_id, all_items_present, no_residual_stains, ironing_ok, folding_ok, tags_verified,
          notes, checked_by_id, checked_by_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        qcId,
        actor.tenantId,
        orderId,
        allPresent,
        noStains,
        ironingOk,
        foldingOk,
        tagsOk,
        String(body.notes || '').trim().slice(0, 300),
        actor.id,
        actor.displayName
      )
      .run();

    // Option : passer automatiquement à Prêt si tous les critères sont validés
    let whatsappUrl = '';
    if (body.mark_ready === true && allPresent && noStains && ironingOk && foldingOk && tagsOk) {
      await deps.db
        .prepare("UPDATE lp_orders SET status = 'ready', ready_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
        .bind(orderId, actor.tenantId)
        .run();
      await deps.db
        .prepare("UPDATE lp_order_items SET item_status = 'ready' WHERE tenant_id = ? AND order_id = ? AND picked_up_qty < quantity")
        .bind(actor.tenantId, orderId)
        .run();
      await deps.db
        .prepare(
          `INSERT INTO lp_order_status_history (id, tenant_id, order_id, old_status, new_status, actor_id, actor_name, comment)
           VALUES (?, ?, ?, ?, 'ready', ?, ?, 'Contrôle qualité validé')`
        )
        .bind(generateLpId('osh'), actor.tenantId, orderId, order.status, actor.id, actor.displayName)
        .run();
      const customer = await deps.db
        .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
        .bind(order.customer_id, actor.tenantId)
        .first()
        .catch(() => null);
      if (customer) {
        const notif = await dispatchLpNotification(deps.db, deps.rawEnv, actor.tenant, customer, {
          eventType: 'order_ready',
          title: `Vos vêtements sont prêts — ${order.order_ref}`,
          orderId,
          dedupKey: `order_ready:${orderId}`,
          vars: { order_ref: order.order_ref, balance: Number(order.balance_xof || 0) },
        });
        whatsappUrl = notif.whatsappUrl;
      }
    }

    return ok(deps, { id: qcId, ok: true, whatsapp_url: whatsappUrl }, 201);
  }

  // --------------------------------------------------------------------------
  // 5. RETRAIT TOTAL OU PARTIEL DES VÊTEMENTS (+ PAIEMENT SOLDE OPTIONNEL)
  // --------------------------------------------------------------------------
  const pickupMatch = path.match(/^\/api\/pressing\/orders\/([^/]+)\/pickup$/);
  if (pickupMatch && method === 'POST') {
    const denied = requirePerm(actor, 'manage_pickups', deps);
    if (denied) return denied;
    const orderId = decodeURIComponent(pickupMatch[1]);
    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);
    if (order.status === 'cancelled') return fail(deps, 'Impossible de retirer une commande annulée.', 400);

    const body: any = await request.json().catch(() => ({}));
    const itemsRes = await deps.db
      .prepare('SELECT * FROM lp_order_items WHERE tenant_id = ? AND order_id = ?')
      .bind(actor.tenantId, orderId)
      .all();
    const orderItems = itemsRes?.results || [];

    // Encaissement éventuel du solde au retrait
    const payAmount = safeIntXof(body.payment_amount_xof ?? 0, 0, Number(order.balance_xof || 0));
    let newPaid = Number(order.paid_xof || 0);
    let newBalance = Number(order.balance_xof || 0);
    if (payAmount > 0) {
      const methodKey = String(body.payment_method || 'cash').trim().slice(0, 40);
      const isDigital = isDigitalPaymentMethod(actor.tenant, methodKey) ? 1 : 0;
      const openCash = await findOpenCashSession(deps.db, actor.tenantId, actor.id);
      const payRef = await generateSequentialCode(deps.db, actor.tenantId, 'lp_payments', 'PAY', true);
      await deps.db
        .prepare(
          `INSERT INTO lp_payments (
            id, tenant_id, payment_ref, idempotency_key, customer_id, order_id, source_type,
            amount_xof, method, is_digital, external_ref, status, cashier_id, cashier_name, cash_session_id, notes
          ) VALUES (?, ?, ?, ?, ?, ?, 'pressing', ?, ?, ?, ?, 'confirmed', ?, ?, ?, 'Paiement au retrait')`
        )
        .bind(
          generateLpId('pay'),
          actor.tenantId,
          payRef,
          body.idempotency_key ? String(body.idempotency_key).slice(0, 80) : null,
          order.customer_id,
          orderId,
          payAmount,
          methodKey,
          isDigital,
          String(body.external_ref || '').trim().slice(0, 80),
          actor.id,
          actor.displayName,
          openCash ? String(openCash.id) : ''
        )
        .run();
      newPaid += payAmount;
      newBalance = Math.max(0, Number(order.total_xof || 0) - Math.max(0, newPaid - Number(order.refunded_xof || 0)));
    }

    // Mise à jour des quantités remises (partiel ou total)
    const partialItems: Array<{ item_id: string; qty: number }> = Array.isArray(body.items) ? body.items : [];
    if (partialItems.length > 0) {
      if (!actor.tenant.settings?.allow_partial_pickups) {
        return fail(deps, 'Le retrait partiel est désactivé dans les paramètres de ce pressing.', 400);
      }
      const pMap = new Map(partialItems.map((p) => [String(p.item_id), safeIntXof(p.qty, 0, 500)]));
      for (const it of orderItems) {
        const addQty = pMap.get(String(it.id)) || 0;
        if (addQty > 0) {
          const nextPicked = Math.min(Number(it.quantity), Number(it.picked_up_qty || 0) + addQty);
          const itemStatus = nextPicked >= Number(it.quantity) ? 'picked_up' : 'partially_picked_up';
          await deps.db
            .prepare(
              `UPDATE lp_order_items SET picked_up_qty = ?, item_status = ?, picked_up_at = CURRENT_TIMESTAMP
               WHERE id = ? AND tenant_id = ?`
            )
            .bind(nextPicked, itemStatus, it.id, actor.tenantId)
            .run();
        }
      }
    } else {
      // Retrait intégral de tous les articles
      for (const it of orderItems) {
        await deps.db
          .prepare(
            `UPDATE lp_order_items SET picked_up_qty = quantity, item_status = 'picked_up', picked_up_at = CURRENT_TIMESTAMP
             WHERE id = ? AND tenant_id = ?`
          )
          .bind(it.id, actor.tenantId)
          .run();
      }
    }

    // Recalculer si TOUS les articles ont été remis
    const refreshedItems = await deps.db
      .prepare('SELECT quantity, picked_up_qty FROM lp_order_items WHERE tenant_id = ? AND order_id = ?')
      .bind(actor.tenantId, orderId)
      .all();
    const allPickedUp = (refreshedItems?.results || []).every(
      (it: any) => Number(it.picked_up_qty || 0) >= Number(it.quantity || 1)
    );
    const nextOrderStatus = allPickedUp ? 'picked_up' : 'partially_picked_up';
    const nextPayStatus = computePaymentStatus(Number(order.total_xof || 0), newPaid, Number(order.refunded_xof || 0));

    await deps.db
      .prepare(
        `UPDATE lp_orders SET
          status = ?, paid_xof = ?, balance_xof = ?, payment_status = ?,
          picked_up_at = CASE WHEN ? = 'picked_up' THEN CURRENT_TIMESTAMP ELSE picked_up_at END,
          updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(nextOrderStatus, newPaid, newBalance, nextPayStatus, nextOrderStatus, orderId, actor.tenantId)
      .run();

    await deps.db
      .prepare(
        `INSERT INTO lp_order_status_history (id, tenant_id, order_id, old_status, new_status, actor_id, actor_name, comment)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateLpId('osh'),
        actor.tenantId,
        orderId,
        order.status,
        nextOrderStatus,
        actor.id,
        actor.displayName,
        allPickedUp
          ? `Retrait intégral confirmé${payAmount > 0 ? ` (+${payAmount} FCFA encaissés)` : ''}`
          : `Retrait partiel enregistré${payAmount > 0 ? ` (+${payAmount} FCFA encaissés)` : ''}`
      )
      .run();

    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(order.customer_id, actor.tenantId)
      .first()
      .catch(() => null);
    let whatsappUrl = '';
    if (customer && allPickedUp) {
      const notif = await dispatchLpNotification(deps.db, deps.rawEnv, actor.tenant, customer, {
        eventType: 'pickup_confirmed',
        title: `Retrait confirmé — ${order.order_ref}`,
        orderId,
        dedupKey: `pickup_confirmed:${orderId}`,
        vars: { order_ref: order.order_ref, balance: newBalance },
      });
      whatsappUrl = notif.whatsappUrl;
    }

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: allPickedUp ? 'order_picked_up' : 'order_partial_pickup',
      targetType: 'order',
      targetId: orderId,
      summary: `${allPickedUp ? 'Retrait complet' : 'Retrait partiel'} commande ${order.order_ref}`,
    });

    const updated = await deps.db.prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ?').bind(orderId, actor.tenantId).first();
    return ok(deps, {
      order: updated,
      all_picked_up: allPickedUp,
      whatsapp_url: whatsappUrl,
      pickup_proof: {
        order_ref: order.order_ref,
        picked_up_at: new Date().toISOString(),
        staff_name: actor.displayName,
        paid_at_pickup_xof: payAmount,
        remaining_balance_xof: newBalance,
      },
    });
  }

  // --------------------------------------------------------------------------
  // 6. ANNULATION DE COMMANDE (MOTIF OBLIGATOIRE, JAMAIS DE SUPPRESSION DE TRANSACTION)
  // --------------------------------------------------------------------------
  const cancelMatch = path.match(/^\/api\/pressing\/orders\/([^/]+)\/cancel$/);
  if (cancelMatch && method === 'POST') {
    const denied = requirePerm(actor, 'cancel_orders', deps);
    if (denied) return denied;
    const orderId = decodeURIComponent(cancelMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const reason = String(body.reason || '').trim().slice(0, 300);
    if (!reason || reason.length < 3) {
      return fail(deps, 'Un motif d’annulation est obligatoire.', 400);
    }

    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);
    if (order.status === 'cancelled') return fail(deps, 'Commande déjà annulée.', 400);

    await deps.db
      .prepare(
        `UPDATE lp_orders SET status = 'cancelled', cancel_reason = ?, cancelled_at = CURRENT_TIMESTAMP, balance_xof = 0, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(reason, orderId, actor.tenantId)
      .run();

    await deps.db
      .prepare(
        `INSERT INTO lp_order_status_history (id, tenant_id, order_id, old_status, new_status, actor_id, actor_name, comment)
         VALUES (?, ?, ?, ?, 'cancelled', ?, ?, ?)`
      )
      .bind(generateLpId('osh'), actor.tenantId, orderId, order.status, actor.id, actor.displayName, `Annulation : ${reason}`)
      .run();

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'order_cancelled',
      targetType: 'order',
      targetId: orderId,
      summary: `Annulation commande ${order.order_ref} — Motif : ${reason}`,
    });

    return ok(deps, { ok: true, order_id: orderId, status: 'cancelled' });
  }

  // ==========================================================================
  // 7. MODULE LIVRAISONS (ISOLATION LIVREUR STRICTE!)
  // ==========================================================================
  if (path === '/api/pressing/deliveries' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_deliveries', deps);
    if (denied) return denied;
    let sql = `
      SELECT d.*, o.order_ref, o.total_xof, o.balance_xof, o.status as order_status,
        c.first_name as customer_first_name, c.last_name as customer_last_name
      FROM lp_deliveries d
      LEFT JOIN lp_orders o ON o.id = d.order_id AND o.tenant_id = d.tenant_id
      LEFT JOIN lp_customers c ON c.id = d.customer_id AND c.tenant_id = d.tenant_id
      WHERE d.tenant_id = ?
    `;
    const binds: any[] = [actor.tenantId];
    // Règle de sécurité stricte : un livreur ne voit QUE ses propres livraisons assignées !
    if (actor.role === 'driver') {
      sql += ' AND d.driver_employee_id = ?';
      binds.push(actor.id);
    }
    sql += ' ORDER BY d.created_at DESC LIMIT 200';
    const res = await deps.db.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }));
    return ok(deps, { deliveries: res?.results || [] });
  }

  if (path === '/api/pressing/deliveries' && method === 'POST') {
    if (actor.role === 'driver') return fail(deps, 'Seul l’accueil ou le gérant peut planifier une livraison.', 403);
    const denied = requirePerm(actor, 'manage_deliveries', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const orderId = String(body.order_id || '').trim();
    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);
    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(order.customer_id, actor.tenantId)
      .first()
      .catch(() => null);

    const id = generateLpId('del');
    const driverId = String(body.driver_employee_id || '').trim();
    let driverName = String(body.driver_name || '').trim().slice(0, 120);
    if (driverId) {
      const drv = await deps.db
        .prepare('SELECT id, first_name, last_name FROM lp_employees WHERE id = ? AND tenant_id = ? LIMIT 1')
        .bind(driverId, actor.tenantId)
        .first()
        .catch(() => null);
      if (!drv) return fail(deps, 'Livreur introuvable dans votre pressing.', 404);
      if (!driverName) driverName = `${drv.first_name || ''} ${drv.last_name || ''}`.trim();
    }

    await deps.db
      .prepare(
        `INSERT INTO lp_deliveries (
          id, tenant_id, order_id, customer_id, address, phone, fee_xof, scheduled_at,
          driver_employee_id, driver_name, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        actor.tenantId,
        orderId,
        order.customer_id,
        String(body.address || customer?.address || 'À confirmer').trim().slice(0, 240),
        String(body.phone || customer?.phone || '').trim().slice(0, 40),
        safeIntXof(body.fee_xof ?? 0, 0, 500_000),
        String(body.scheduled_at || '').trim().slice(0, 40),
        driverId,
        driverName,
        driverId ? 'assigned' : 'to_prepare'
      )
      .run();

    const created = await deps.db.prepare('SELECT * FROM lp_deliveries WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).first();
    return ok(deps, { delivery: created }, 201);
  }

  const delivMatch = path.match(/^\/api\/pressing\/deliveries\/([^/]+)$/);
  if (delivMatch && (method === 'PUT' || method === 'PATCH')) {
    const denied = requirePerm(actor, 'manage_deliveries', deps);
    if (denied) return denied;
    const delivId = decodeURIComponent(delivMatch[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM lp_deliveries WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(delivId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Livraison introuvable.', 404);
    if (actor.role === 'driver' && existing.driver_employee_id !== actor.id) {
      return fail(deps, 'Accès refusé : cette livraison ne vous est pas assignée.', 403);
    }

    const body: any = await request.json().catch(() => ({}));
    const nextStatus = VALID_DELIVERY_STATUSES.has(body.status) ? body.status : existing.status;
    const nextDriverId = actor.role === 'driver' ? existing.driver_employee_id : String(body.driver_employee_id ?? existing.driver_employee_id).trim();
    let nextDriverName = actor.role === 'driver' ? existing.driver_name : String(body.driver_name ?? existing.driver_name).trim().slice(0, 120);
    if (nextDriverId && nextDriverId !== existing.driver_employee_id) {
      const drv = await deps.db
        .prepare('SELECT id, first_name, last_name FROM lp_employees WHERE id = ? AND tenant_id = ? LIMIT 1')
        .bind(nextDriverId, actor.tenantId)
        .first()
        .catch(() => null);
      if (!drv) return fail(deps, 'Livreur introuvable dans votre pressing.', 404);
      if (!body.driver_name) nextDriverName = `${drv.first_name || ''} ${drv.last_name || ''}`.trim();
    }

    await deps.db
      .prepare(
        `UPDATE lp_deliveries SET
          status = ?, driver_employee_id = ?, driver_name = ?, address = ?, phone = ?,
          scheduled_at = ?, proof_note = ?,
          delivered_at = CASE WHEN ? = 'delivered' THEN CURRENT_TIMESTAMP ELSE delivered_at END,
          updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        nextStatus,
        nextDriverId,
        nextDriverName,
        String(body.address ?? existing.address).trim().slice(0, 240),
        String(body.phone ?? existing.phone).trim().slice(0, 40),
        String(body.scheduled_at ?? existing.scheduled_at ?? '').slice(0, 40),
        String(body.proof_note ?? existing.proof_note ?? '').trim().slice(0, 300),
        nextStatus,
        delivId,
        actor.tenantId
      )
      .run();

    if (nextStatus === 'delivered') {
      await deps.db
        .prepare("UPDATE lp_orders SET status = 'picked_up', picked_up_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ? AND status != 'cancelled'")
        .bind(existing.order_id, actor.tenantId)
        .run()
        .catch(() => {});
    }

    const updated = await deps.db.prepare('SELECT * FROM lp_deliveries WHERE id = ? AND tenant_id = ?').bind(delivId, actor.tenantId).first();
    return ok(deps, { delivery: updated });
  }

  return null;
}
