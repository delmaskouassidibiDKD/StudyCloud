/**
 * ============================================================================
 * LAVA PRESSING — PAIEMENTS (IDEMPOTENTS), DETTES, REMBOURSEMENTS, CAISSE,
 * BOUTIQUE POS, STOCKS, FOURNISSEURS, DÉPENSES, DASHBOARD TEMPS RÉEL,
 * RAPPORTS FINANCIERS & NOTIFICATIONS
 * ============================================================================
 * Règles financières strictes (Section 12.4, 15, 22, 23) :
 * - Une dette n'est JAMAIS comptabilisée comme une recette encaissée
 * - Séparation claire : CA généré vs Encaissements réels vs Créances vs Remboursements vs Dépenses vs Bénéfice estimé
 * - Séparation stricte : Revenus Pressing vs Revenus Boutique
 * - Séparation stricte en caisse : Espèces physiques vs Paiements numériques (Mobile Money / Carte / Virement)
 * - Clé d'idempotence anti double-paiement
 */
import {
  LavaPressingDeps,
  LpStaffActor,
  buildWhatsAppLink,
  dispatchLpNotification,
  fail,
  findOpenCashSession,
  generateSequentialCode,
  isDigitalPaymentMethod,
  ok,
  requirePerm,
  resolveStaffOrOwnerActor,
} from './context';
import { ensureLavaPressingSchema } from './schema';
import { generateLpId, logLpActivity, safeIntXof, sanitizeMediaUrl } from './security';

function parseDateRange(url: URL): { fromIso: string; toIso: string; prevFromIso: string; prevToIso: string; period: string } {
  const period = String(url.searchParams.get('period') || '30d').trim();
  const now = new Date();
  let to = new Date(now);
  let from = new Date(now);

  if (period === 'today') {
    from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
  } else if (period === '7d') {
    from = new Date(now.getTime() - 7 * 86400 * 1000);
  } else if (period === '3m') {
    from = new Date(now.getTime() - 90 * 86400 * 1000);
  } else if (period === '12m') {
    from = new Date(now.getTime() - 365 * 86400 * 1000);
  } else if (period === 'custom') {
    const f = url.searchParams.get('from');
    const t = url.searchParams.get('to');
    if (f && !Number.isNaN(Date.parse(f))) from = new Date(f);
    if (t && !Number.isNaN(Date.parse(t))) to = new Date(t + (t.length === 10 ? 'T23:59:59Z' : ''));
  } else {
    from = new Date(now.getTime() - 30 * 86400 * 1000);
  }

  const spanMs = Math.max(86400 * 1000, to.getTime() - from.getTime());
  const prevTo = new Date(from.getTime());
  const prevFrom = new Date(from.getTime() - spanMs);

  const fmt = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 19);
  return {
    fromIso: fmt(from),
    toIso: fmt(to),
    prevFromIso: fmt(prevFrom),
    prevToIso: fmt(prevTo),
    period,
  };
}

export async function handleLavaPressingFinanceRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: LavaPressingDeps
): Promise<Response | null> {
  const isFinPath =
    path === '/api/pressing/dashboard' ||
    path.startsWith('/api/pressing/payments') ||
    path === '/api/pressing/debts' ||
    path.startsWith('/api/pressing/refunds') ||
    path.startsWith('/api/pressing/cash-sessions') ||
    path.startsWith('/api/pressing/products') ||
    path.startsWith('/api/pressing/suppliers') ||
    path.startsWith('/api/pressing/stock-movements') ||
    path.startsWith('/api/pressing/shop-sales') ||
    path.startsWith('/api/pressing/expenses') ||
    path === '/api/pressing/reports' ||
    path.startsWith('/api/pressing/notifications') ||
    path.startsWith('/api/pressing/messages');

  if (!isFinPath) return null;

  await ensureLavaPressingSchema(deps.db);
  const auth = await resolveStaffOrOwnerActor(request, deps);
  if (auth.errorResponse || !auth.actor) return auth.errorResponse!;
  const actor: LpStaffActor = auth.actor;

  // ==========================================================================
  // 1. TABLEAU DE BORD TEMPS RÉEL (100 % DONNÉES D1 RÉELLES — ZÉRO FICTIF)
  // ==========================================================================
  if (path === '/api/pressing/dashboard' && method === 'GET') {
    const denied = requirePerm(actor, 'view_dashboard', deps);
    if (denied) return denied;

    const { fromIso, toIso, prevFromIso, prevToIso, period } = parseDateRange(url);
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    const [
      todayOrdersRow,
      todayCashRow,
      inProgressRow,
      readyRow,
      debtsRow,
      activeCustomersRow,
      periodCollectedRow,
      prevCollectedRow,
      periodOrdersRes,
      periodPaymentsRes,
      statusBreakdownRes,
      delayedOrdersRes,
      oldReadyOrdersRes,
      unpaidOrdersRes,
      lowStockRes,
      pendingDeliveriesRes,
      recentOrdersRes,
      recentLogsRes,
    ] = await Promise.all([
      deps.db
        .prepare("SELECT COUNT(*) as cnt FROM lp_orders WHERE tenant_id = ? AND status != 'cancelled' AND substr(created_at, 1, 10) = ?")
        .bind(actor.tenantId, todayPrefix)
        .first()
        .catch(() => ({ cnt: 0 })),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(amount_xof), 0) as total FROM lp_payments WHERE tenant_id = ? AND status = 'confirmed' AND substr(created_at, 1, 10) = ?"
        )
        .bind(actor.tenantId, todayPrefix)
        .first()
        .catch(() => ({ total: 0 })),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(items_count), 0) as pieces, COUNT(*) as orders FROM lp_orders WHERE tenant_id = ? AND status IN ('received','pending','washing','dry_cleaning','drying','ironing','quality_check','anomaly')"
        )
        .bind(actor.tenantId)
        .first()
        .catch(() => ({ pieces: 0, orders: 0 })),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(items_count), 0) as pieces, COUNT(*) as orders FROM lp_orders WHERE tenant_id = ? AND status IN ('ready','partially_picked_up')"
        )
        .bind(actor.tenantId)
        .first()
        .catch(() => ({ pieces: 0, orders: 0 })),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(balance_xof), 0) as total, COUNT(*) as cnt FROM lp_orders WHERE tenant_id = ? AND status != 'cancelled' AND balance_xof > 0"
        )
        .bind(actor.tenantId)
        .first()
        .catch(() => ({ total: 0, cnt: 0 })),
      deps.db
        .prepare("SELECT COUNT(*) as cnt FROM lp_customers WHERE tenant_id = ? AND status = 'active'")
        .bind(actor.tenantId)
        .first()
        .catch(() => ({ cnt: 0 })),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(amount_xof), 0) as total FROM lp_payments WHERE tenant_id = ? AND status = 'confirmed' AND created_at >= ? AND created_at <= ?"
        )
        .bind(actor.tenantId, fromIso, toIso)
        .first()
        .catch(() => ({ total: 0 })),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(amount_xof), 0) as total FROM lp_payments WHERE tenant_id = ? AND status = 'confirmed' AND created_at >= ? AND created_at < ?"
        )
        .bind(actor.tenantId, prevFromIso, prevToIso)
        .first()
        .catch(() => ({ total: 0 })),
      deps.db
        .prepare(
          "SELECT substr(created_at, 1, 10) as day, COUNT(*) as orders_count, COALESCE(SUM(total_xof), 0) as revenue_xof FROM lp_orders WHERE tenant_id = ? AND status != 'cancelled' AND created_at >= ? AND created_at <= ? GROUP BY substr(created_at, 1, 10) ORDER BY day ASC"
        )
        .bind(actor.tenantId, fromIso, toIso)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          "SELECT substr(created_at, 1, 10) as day, source_type, COALESCE(SUM(amount_xof), 0) as amount_xof FROM lp_payments WHERE tenant_id = ? AND status = 'confirmed' AND created_at >= ? AND created_at <= ? GROUP BY substr(created_at, 1, 10), source_type ORDER BY day ASC"
        )
        .bind(actor.tenantId, fromIso, toIso)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare("SELECT status, COUNT(*) as cnt FROM lp_orders WHERE tenant_id = ? GROUP BY status")
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT o.id, o.order_ref, o.expected_ready_at, o.status, c.first_name, c.last_name
           FROM lp_orders o LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
           WHERE o.tenant_id = ? AND o.status NOT IN ('ready','picked_up','cancelled') AND o.expected_ready_at != '' AND o.expected_ready_at < ?
           ORDER BY o.expected_ready_at ASC LIMIT 10`
        )
        .bind(actor.tenantId, nowIso)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT o.id, o.order_ref, o.ready_at, o.balance_xof, c.first_name, c.last_name
           FROM lp_orders o LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
           WHERE o.tenant_id = ? AND o.status = 'ready' AND o.ready_at IS NOT NULL
           ORDER BY o.ready_at ASC LIMIT 10`
        )
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT o.id, o.order_ref, o.balance_xof, o.total_xof, c.first_name, c.last_name
           FROM lp_orders o LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
           WHERE o.tenant_id = ? AND o.status != 'cancelled' AND o.balance_xof > 0
           ORDER BY o.balance_xof DESC LIMIT 10`
        )
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          'SELECT id, sku, name, stock_qty, alert_threshold, item_kind FROM lp_products WHERE tenant_id = ? AND is_active = 1 AND stock_qty <= alert_threshold ORDER BY stock_qty ASC LIMIT 10'
        )
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          "SELECT d.id, d.address, d.scheduled_at, d.status, o.order_ref, c.first_name, c.last_name FROM lp_deliveries d LEFT JOIN lp_orders o ON o.id = d.order_id AND o.tenant_id = d.tenant_id LEFT JOIN lp_customers c ON c.id = d.customer_id AND c.tenant_id = d.tenant_id WHERE d.tenant_id = ? AND d.status IN ('to_prepare','assigned','in_transit') ORDER BY d.created_at DESC LIMIT 8"
        )
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT o.*, c.first_name as customer_first_name, c.last_name as customer_last_name, c.phone as customer_phone
           FROM lp_orders o LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
           WHERE o.tenant_id = ? ORDER BY o.created_at DESC LIMIT 8`
        )
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT * FROM lp_activity_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 12')
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    // Fusionner les séries temporelles jour par jour (Pressing vs Boutique + commandes)
    const dayMap = new Map<string, { day: string; pressing_xof: number; boutique_xof: number; orders_count: number }>();
    for (const r of periodOrdersRes?.results || []) {
      const d = String(r.day);
      dayMap.set(d, {
        day: d,
        pressing_xof: 0,
        boutique_xof: 0,
        orders_count: Number(r.orders_count || 0),
      });
    }
    for (const p of periodPaymentsRes?.results || []) {
      const d = String(p.day);
      const cur = dayMap.get(d) || { day: d, pressing_xof: 0, boutique_xof: 0, orders_count: 0 };
      if (p.source_type === 'boutique') cur.boutique_xof += Number(p.amount_xof || 0);
      else cur.pressing_xof += Number(p.amount_xof || 0);
      dayMap.set(d, cur);
    }
    const series = Array.from(dayMap.values()).sort((a, b) => a.day.localeCompare(b.day));

    const periodCol = Number(periodCollectedRow?.total || 0);
    const prevCol = Number(prevCollectedRow?.total || 0);
    const revenueDeltaPct =
      prevCol > 0 ? Math.round(((periodCol - prevCol) / prevCol) * 100) : periodCol > 0 ? 100 : 0;

    return ok(deps, {
      period,
      kpis: {
        orders_today: Number(todayOrdersRow?.cnt || 0),
        revenue_today_xof: actor.permissions.view_finances ? Number(todayCashRow?.total || 0) : null,
        garments_in_progress: Number(inProgressRow?.pieces || 0),
        orders_in_progress: Number(inProgressRow?.orders || 0),
        garments_ready: Number(readyRow?.pieces || 0),
        orders_ready: Number(readyRow?.orders || 0),
        customer_debts_xof: actor.permissions.view_finances ? Number(debtsRow?.total || 0) : null,
        debts_orders_count: Number(debtsRow?.cnt || 0),
        active_customers: Number(activeCustomersRow?.cnt || 0),
        period_collected_xof: actor.permissions.view_finances ? periodCol : null,
        period_revenue_delta_pct: actor.permissions.view_finances ? revenueDeltaPct : null,
      },
      charts: {
        revenue_series: actor.permissions.view_finances ? series : [],
        status_breakdown: statusBreakdownRes?.results || [],
      },
      alerts: {
        delayed_orders: delayedOrdersRes?.results || [],
        uncollected_ready: oldReadyOrdersRes?.results || [],
        partial_payments: unpaidOrdersRes?.results || [],
        low_stock: lowStockRes?.results || [],
        pending_deliveries: pendingDeliveriesRes?.results || [],
      },
      recent_orders: recentOrdersRes?.results || [],
      recent_activity: recentLogsRes?.results || [],
    });
  }

  // ==========================================================================
  // 2. PAIEMENTS (IDEMPOTENTS) & DETTES & REMBOURSEMENTS
  // ==========================================================================
  if (path === '/api/pressing/payments' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_payments', deps) && requirePerm(actor, 'view_finances', deps);
    if (denied) return fail(deps, 'Accès paiements non autorisé.', 403);

    const res = await deps.db
      .prepare(
        `SELECT p.*, o.order_ref, c.first_name as customer_first_name, c.last_name as customer_last_name
         FROM lp_payments p
         LEFT JOIN lp_orders o ON o.id = p.order_id AND o.tenant_id = p.tenant_id
         LEFT JOIN lp_customers c ON c.id = p.customer_id AND c.tenant_id = p.tenant_id
         WHERE p.tenant_id = ? ORDER BY p.created_at DESC LIMIT 250`
      )
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { payments: res?.results || [] });
  }

  if (path === '/api/pressing/payments' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_payments', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const orderId = String(body.order_id || '').trim();
    const amountXof = safeIntXof(body.amount_xof, 0, 100_000_000);
    const methodKey = String(body.method || 'cash').trim().slice(0, 40);
    const externalRef = String(body.external_ref || '').trim().slice(0, 80);
    const notes = String(body.notes || '').trim().slice(0, 240);
    const idempotencyKey = body.idempotency_key ? String(body.idempotency_key).trim().slice(0, 80) : null;

    if (!orderId) return fail(deps, 'Commande requise.', 400);
    if (amountXof <= 0) return fail(deps, 'Le montant du paiement doit être supérieur à 0 FCFA.', 400);

    // Contrôle d'idempotence anti double-clic / rejeu réseau
    if (idempotencyKey) {
      const existingPay = await deps.db
        .prepare('SELECT * FROM lp_payments WHERE tenant_id = ? AND idempotency_key = ? LIMIT 1')
        .bind(actor.tenantId, idempotencyKey)
        .first()
        .catch(() => null);
      if (existingPay) {
        const orderRow = await deps.db
          .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
          .bind(orderId, actor.tenantId)
          .first();
        return ok(deps, { payment: existingPay, order: orderRow, idempotent_replay: true }, 200);
      }
    }

    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable dans votre pressing.', 404);
    if (order.status === 'cancelled') return fail(deps, 'Impossible d’encaisser sur une commande annulée.', 400);

    const remaining = Number(order.balance_xof || 0);
    if (remaining <= 0) return fail(deps, 'Cette commande est déjà intégralement soldée.', 400);
    if (amountXof > remaining) {
      return fail(deps, `Le montant saisi (${amountXof} FCFA) dépasse le solde restant (${remaining} FCFA).`, 400);
    }

    const payId = generateLpId('pay');
    const payRef = await generateSequentialCode(deps.db, actor.tenantId, 'lp_payments', 'PAY', true);
    const isDigital = isDigitalPaymentMethod(actor.tenant, methodKey) ? 1 : 0;
    const openCash = await findOpenCashSession(deps.db, actor.tenantId, actor.id);

    await deps.db
      .prepare(
        `INSERT INTO lp_payments (
          id, tenant_id, payment_ref, idempotency_key, customer_id, order_id, source_type,
          amount_xof, method, is_digital, external_ref, status, cashier_id, cashier_name, cash_session_id, notes
        ) VALUES (?, ?, ?, ?, ?, ?, 'pressing', ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?)`
      )
      .bind(
        payId,
        actor.tenantId,
        payRef,
        idempotencyKey,
        order.customer_id,
        orderId,
        amountXof,
        methodKey,
        isDigital,
        externalRef,
        actor.id,
        actor.displayName,
        openCash ? String(openCash.id) : '',
        notes
      )
      .run();

    const nextPaid = Number(order.paid_xof || 0) + amountXof;
    const nextBalance = Math.max(0, Number(order.total_xof || 0) - Math.max(0, nextPaid - Number(order.refunded_xof || 0)));
    const nextPayStatus = nextBalance <= 0 ? 'paid' : 'partial';

    await deps.db
      .prepare(
        'UPDATE lp_orders SET paid_xof = ?, balance_xof = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?'
      )
      .bind(nextPaid, nextBalance, nextPayStatus, orderId, actor.tenantId)
      .run();

    // Mettre à jour le solde sur la facture associée
    await deps.db
      .prepare('UPDATE lp_invoices SET paid_xof = ?, balance_xof = ? WHERE tenant_id = ? AND order_id = ?')
      .bind(nextPaid, nextBalance, actor.tenantId, orderId)
      .run()
      .catch(() => {});

    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(order.customer_id, actor.tenantId)
      .first()
      .catch(() => null);
    let whatsappUrl = '';
    if (customer) {
      const notif = await dispatchLpNotification(deps.db, deps.rawEnv, actor.tenant, customer, {
        eventType: 'payment_received',
        title: `Paiement confirmé — ${payRef}`,
        orderId,
        dedupKey: `payment:${payId}`,
        vars: { order_ref: order.order_ref, amount: amountXof, balance: nextBalance },
      });
      whatsappUrl = notif.whatsappUrl;
    }

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'payment_recorded',
      targetType: 'payment',
      targetId: payId,
      summary: `Encaissement ${amountXof} FCFA (${methodKey}) sur ${order.order_ref}`,
    });

    const payment = await deps.db.prepare('SELECT * FROM lp_payments WHERE id = ? AND tenant_id = ?').bind(payId, actor.tenantId).first();
    const updatedOrder = await deps.db.prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ?').bind(orderId, actor.tenantId).first();
    return ok(deps, { payment, order: updatedOrder, whatsapp_url: whatsappUrl }, 201);
  }

  // Liste des dettes clients
  if (path === '/api/pressing/debts' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_payments', deps) && requirePerm(actor, 'view_finances', deps);
    if (denied) return fail(deps, 'Accès dettes non autorisé.', 403);

    const filter = String(url.searchParams.get('filter') || 'all').trim();
    let sql = `
      SELECT o.id, o.order_ref, o.customer_id, o.total_xof, o.paid_xof, o.balance_xof, o.payment_status,
        o.status, o.deposited_at, o.expected_ready_at,
        c.first_name as customer_first_name, c.last_name as customer_last_name, c.phone as customer_phone, c.customer_code,
        (SELECT MAX(p.created_at) FROM lp_payments p WHERE p.tenant_id = o.tenant_id AND p.order_id = o.id) as last_payment_at
      FROM lp_orders o
      LEFT JOIN lp_customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
      WHERE o.tenant_id = ? AND o.status != 'cancelled'
    `;
    if (filter === 'settled') {
      sql += ' AND o.balance_xof = 0';
    } else if (filter === 'partial') {
      sql += ' AND o.balance_xof > 0 AND o.paid_xof > 0';
    } else {
      sql += ' AND o.balance_xof > 0';
    }
    sql += ' ORDER BY o.deposited_at ASC LIMIT 250';

    const res = await deps.db.prepare(sql).bind(actor.tenantId).all().catch(() => ({ results: [] }));
    const nowMs = Date.now();
    let debts = (res?.results || []).map((row: any) => {
      const ageDays = Math.max(0, Math.floor((nowMs - Date.parse(row.deposited_at || new Date().toISOString())) / 86400000));
      return { ...row, age_days: Number.isFinite(ageDays) ? ageDays : 0 };
    });
    if (filter === 'recent') debts = debts.filter((d: any) => d.age_days <= 7);
    if (filter === 'old') debts = debts.filter((d: any) => d.age_days > 7);

    const totalReceivables = debts.reduce((s: number, d: any) => s + Number(d.balance_xof || 0), 0);
    return ok(deps, { debts, total_receivables_xof: totalReceivables });
  }

  // Remboursements tracés
  if (path === '/api/pressing/refunds' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_refunds', deps) && requirePerm(actor, 'view_finances', deps);
    if (denied) return fail(deps, 'Accès remboursements non autorisé.', 403);
    const res = await deps.db
      .prepare(
        `SELECT r.*, o.order_ref, c.first_name as customer_first_name, c.last_name as customer_last_name
         FROM lp_refunds r
         LEFT JOIN lp_orders o ON o.id = r.order_id AND o.tenant_id = r.tenant_id
         LEFT JOIN lp_customers c ON c.id = r.customer_id AND c.tenant_id = r.tenant_id
         WHERE r.tenant_id = ? ORDER BY r.created_at DESC LIMIT 150`
      )
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { refunds: res?.results || [] });
  }

  if (path === '/api/pressing/refunds' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_refunds', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const orderId = String(body.order_id || '').trim();
    const amountXof = safeIntXof(body.amount_xof, 0, 100_000_000);
    const reason = String(body.reason || '').trim().slice(0, 300);
    const methodKey = String(body.method || 'cash').trim().slice(0, 40);
    if (!orderId || amountXof <= 0 || reason.length < 3) {
      return fail(deps, 'Commande, montant > 0 et motif de remboursement obligatoires.', 400);
    }

    const order = await deps.db
      .prepare('SELECT * FROM lp_orders WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(orderId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!order) return fail(deps, 'Commande introuvable.', 404);
    const maxRefundable = Math.max(0, Number(order.paid_xof || 0) - Number(order.refunded_xof || 0));
    if (amountXof > maxRefundable) {
      return fail(deps, `Montant remboursable maximum : ${maxRefundable} FCFA.`, 400);
    }

    const refundId = generateLpId('ref');
    const refundRef = await generateSequentialCode(deps.db, actor.tenantId, 'lp_refunds', 'RMB', true);
    const openCash = await findOpenCashSession(deps.db, actor.tenantId, actor.id);

    await deps.db
      .prepare(
        `INSERT INTO lp_refunds (id, tenant_id, refund_ref, payment_id, order_id, customer_id, amount_xof, method, reason, actor_id, actor_name, cash_session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        refundId,
        actor.tenantId,
        refundRef,
        String(body.payment_id || ''),
        orderId,
        order.customer_id,
        amountXof,
        methodKey,
        reason,
        actor.id,
        actor.displayName,
        openCash ? String(openCash.id) : ''
      )
      .run();

    const nextRefunded = Number(order.refunded_xof || 0) + amountXof;
    const netPaid = Math.max(0, Number(order.paid_xof || 0) - nextRefunded);
    const nextBalance = order.status === 'cancelled' ? 0 : Math.max(0, Number(order.total_xof || 0) - netPaid);
    const nextPayStatus = nextBalance <= 0 && netPaid > 0 ? 'paid' : netPaid > 0 ? 'partial' : 'unpaid';

    await deps.db
      .prepare(
        'UPDATE lp_orders SET refunded_xof = ?, balance_xof = ?, payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?'
      )
      .bind(nextRefunded, nextBalance, nextPayStatus, orderId, actor.tenantId)
      .run();

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'refund_recorded',
      targetType: 'refund',
      targetId: refundId,
      summary: `Remboursement ${amountXof} FCFA sur ${order.order_ref} — ${reason}`,
    });

    const created = await deps.db.prepare('SELECT * FROM lp_refunds WHERE id = ? AND tenant_id = ?').bind(refundId, actor.tenantId).first();
    return ok(deps, { refund: created }, 201);
  }

  // ==========================================================================
  // 3. CAISSE & CLÔTURE JOURNALIÈRE (ESPÈCES VS NUMÉRIQUE SÉPARÉS!)
  // ==========================================================================
  if (path === '/api/pressing/cash-sessions' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_cash', deps) && requirePerm(actor, 'view_finances', deps);
    if (denied) return fail(deps, 'Accès caisse non autorisé.', 403);

    const sessionsRes = await deps.db
      .prepare('SELECT * FROM lp_cash_sessions WHERE tenant_id = ? ORDER BY opened_at DESC LIMIT 60')
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    const sessions = sessionsRes?.results || [];

    // Enrichir la session ouverte en direct avec les montants réels encaissés
    for (const s of sessions) {
      if (s.status === 'open') {
        const [payAgg, movAgg, refAgg] = await Promise.all([
          deps.db
            .prepare(
              `SELECT
                COALESCE(SUM(CASE WHEN is_digital = 0 THEN amount_xof ELSE 0 END), 0) as cash_pay,
                COALESCE(SUM(CASE WHEN is_digital = 1 THEN amount_xof ELSE 0 END), 0) as digital_pay
               FROM lp_payments WHERE tenant_id = ? AND cash_session_id = ? AND status = 'confirmed'`
            )
            .bind(actor.tenantId, s.id)
            .first()
            .catch(() => ({ cash_pay: 0, digital_pay: 0 })),
          deps.db
            .prepare(
              `SELECT
                COALESCE(SUM(CASE WHEN movement_type = 'in' THEN amount_xof ELSE 0 END), 0) as cin,
                COALESCE(SUM(CASE WHEN movement_type = 'out' THEN amount_xof ELSE 0 END), 0) as cout
               FROM lp_cash_movements WHERE tenant_id = ? AND cash_session_id = ?`
            )
            .bind(actor.tenantId, s.id)
            .first()
            .catch(() => ({ cin: 0, cout: 0 })),
          deps.db
            .prepare(
              "SELECT COALESCE(SUM(amount_xof), 0) as rcash FROM lp_refunds WHERE tenant_id = ? AND cash_session_id = ? AND method = 'cash'"
            )
            .bind(actor.tenantId, s.id)
            .first()
            .catch(() => ({ rcash: 0 })),
        ]);
        s.cash_payments_xof = Number(payAgg?.cash_pay || 0);
        s.digital_payments_xof = Number(payAgg?.digital_pay || 0);
        s.cash_in_xof = Number(movAgg?.cin || 0);
        s.cash_out_xof = Number(movAgg?.cout || 0);
        s.refunds_cash_xof = Number(refAgg?.rcash || 0);
        s.theoretical_cash_xof =
          Number(s.opening_float_xof || 0) + s.cash_payments_xof + s.cash_in_xof - s.cash_out_xof - s.refunds_cash_xof;
      }
    }

    const movs = await deps.db
      .prepare('SELECT * FROM lp_cash_movements WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 60')
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));

    return ok(deps, { sessions, movements: movs?.results || [] });
  }

  // Ouvrir une session de caisse
  if (path === '/api/pressing/cash-sessions' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_cash', deps);
    if (denied) return denied;
    const existingOpen = await findOpenCashSession(deps.db, actor.tenantId, actor.id);
    if (existingOpen && existingOpen.cashier_id === actor.id) {
      return fail(deps, 'Vous avez déjà une caisse ouverte.', 409);
    }
    const body: any = await request.json().catch(() => ({}));
    const openingFloat = safeIntXof(body.opening_float_xof ?? 0, 0, 50_000_000);
    const id = generateLpId('cash');
    await deps.db
      .prepare(
        `INSERT INTO lp_cash_sessions (id, tenant_id, cashier_id, cashier_name, opening_float_xof, theoretical_cash_xof, status)
         VALUES (?, ?, ?, ?, ?, ?, 'open')`
      )
      .bind(id, actor.tenantId, actor.id, actor.displayName, openingFloat, openingFloat)
      .run();
    const created = await deps.db.prepare('SELECT * FROM lp_cash_sessions WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).first();
    return ok(deps, { session: created }, 201);
  }

  // Mouvement manuel entrée/sortie sur une caisse ouverte
  const cashMovMatch = path.match(/^\/api\/pressing\/cash-sessions\/([^/]+)\/movements$/);
  if (cashMovMatch && method === 'POST') {
    const denied = requirePerm(actor, 'manage_cash', deps);
    if (denied) return denied;
    const sessId = decodeURIComponent(cashMovMatch[1]);
    const sess = await deps.db
      .prepare("SELECT * FROM lp_cash_sessions WHERE id = ? AND tenant_id = ? AND status = 'open' LIMIT 1")
      .bind(sessId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!sess) return fail(deps, 'Session de caisse ouverte introuvable.', 404);
    if (actor.kind !== 'owner' && !actor.permissions.validate_cash_close && sess.cashier_id !== actor.id) {
      return fail(deps, 'Vous ne pouvez enregistrer un mouvement que sur votre propre caisse ouverte.', 403);
    }

    const body: any = await request.json().catch(() => ({}));
    const movType = body.movement_type === 'out' ? 'out' : 'in';
    const amountXof = safeIntXof(body.amount_xof, 0, 50_000_000);
    const reason = String(body.reason || '').trim().slice(0, 240);
    if (amountXof <= 0 || !reason) return fail(deps, 'Montant > 0 et justification obligatoires.', 400);

    const id = generateLpId('cmv');
    await deps.db
      .prepare(
        `INSERT INTO lp_cash_movements (id, tenant_id, cash_session_id, movement_type, amount_xof, reason, actor_id, actor_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, actor.tenantId, sessId, movType, amountXof, reason, actor.id, actor.displayName)
      .run();
    return ok(deps, { id, movement_type: movType, amount_xof: amountXof }, 201);
  }

  // Clôturer une caisse (calcul solde théorique vs espèces comptées + écart + justification)
  const cashCloseMatch = path.match(/^\/api\/pressing\/cash-sessions\/([^/]+)\/close$/);
  if (cashCloseMatch && method === 'POST') {
    const denied = requirePerm(actor, 'manage_cash', deps);
    if (denied) return denied;
    const sessId = decodeURIComponent(cashCloseMatch[1]);
    const sess = await deps.db
      .prepare("SELECT * FROM lp_cash_sessions WHERE id = ? AND tenant_id = ? AND status = 'open' LIMIT 1")
      .bind(sessId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!sess) return fail(deps, 'Session de caisse ouverte introuvable.', 404);
    if (actor.kind !== 'owner' && !actor.permissions.validate_cash_close && sess.cashier_id !== actor.id) {
      return fail(deps, 'Seul le caissier ayant ouvert cette caisse ou le responsable peut la clôturer.', 403);
    }

    const body: any = await request.json().catch(() => ({}));
    const countedCash = safeIntXof(body.counted_cash_xof ?? 0, 0, 500_000_000);
    const discrepancyNote = String(body.discrepancy_note || '').trim().slice(0, 300);

    const [payAgg, movAgg, refAgg] = await Promise.all([
      deps.db
        .prepare(
          `SELECT
            COALESCE(SUM(CASE WHEN is_digital = 0 THEN amount_xof ELSE 0 END), 0) as cash_pay,
            COALESCE(SUM(CASE WHEN is_digital = 1 THEN amount_xof ELSE 0 END), 0) as digital_pay
           FROM lp_payments WHERE tenant_id = ? AND cash_session_id = ? AND status = 'confirmed'`
        )
        .bind(actor.tenantId, sessId)
        .first(),
      deps.db
        .prepare(
          `SELECT
            COALESCE(SUM(CASE WHEN movement_type = 'in' THEN amount_xof ELSE 0 END), 0) as cin,
            COALESCE(SUM(CASE WHEN movement_type = 'out' THEN amount_xof ELSE 0 END), 0) as cout
           FROM lp_cash_movements WHERE tenant_id = ? AND cash_session_id = ?`
        )
        .bind(actor.tenantId, sessId)
        .first(),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(amount_xof), 0) as rcash FROM lp_refunds WHERE tenant_id = ? AND cash_session_id = ? AND method = 'cash'"
        )
        .bind(actor.tenantId, sessId)
        .first(),
    ]);

    const cashPay = Number(payAgg?.cash_pay || 0);
    const digitalPay = Number(payAgg?.digital_pay || 0);
    const cashIn = Number(movAgg?.cin || 0);
    const cashOut = Number(movAgg?.cout || 0);
    const refCash = Number(refAgg?.rcash || 0);
    const theoretical = Number(sess.opening_float_xof || 0) + cashPay + cashIn - cashOut - refCash;
    const discrepancy = countedCash - theoretical;

    await deps.db
      .prepare(
        `UPDATE lp_cash_sessions SET
          cash_in_xof = ?, cash_out_xof = ?, cash_payments_xof = ?, digital_payments_xof = ?,
          refunds_cash_xof = ?, theoretical_cash_xof = ?, counted_cash_xof = ?, discrepancy_xof = ?,
          discrepancy_note = ?, status = 'closed', closed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(cashIn, cashOut, cashPay, digitalPay, refCash, theoretical, countedCash, discrepancy, discrepancyNote, sessId, actor.tenantId)
      .run();

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'cash_session_closed',
      targetType: 'cash_session',
      targetId: sessId,
      summary: `Clôture caisse — Théorique : ${theoretical} FCFA, Compté : ${countedCash} FCFA, Écart : ${discrepancy} FCFA, Numérique : ${digitalPay} FCFA`,
    });

    const closed = await deps.db.prepare('SELECT * FROM lp_cash_sessions WHERE id = ? AND tenant_id = ?').bind(sessId, actor.tenantId).first();
    return ok(deps, { session: closed });
  }

  // Validation clôture par le propriétaire
  const cashValMatch = path.match(/^\/api\/pressing\/cash-sessions\/([^/]+)\/validate$/);
  if (cashValMatch && method === 'POST') {
    const denied = requirePerm(actor, 'validate_cash_close', deps);
    if (denied) return denied;
    const sessId = decodeURIComponent(cashValMatch[1]);
    await deps.db
      .prepare(
        "UPDATE lp_cash_sessions SET status = 'validated', validated_by = ?, validated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ? AND status = 'closed'"
      )
      .bind(actor.displayName, sessId, actor.tenantId)
      .run();
    return ok(deps, { ok: true, id: sessId });
  }

  // ==========================================================================
  // 4. PRODUITS BOUTIQUE, STOCKS CONSOMMABLES, FOURNISSEURS & VENTES POS
  // ==========================================================================
  if (path === '/api/pressing/products' && method === 'GET') {
    const canViewProducts =
      actor.permissions.manage_boutique ||
      actor.permissions.manage_stock ||
      actor.permissions.view_finances ||
      actor.permissions.view_dashboard;
    if (!canViewProducts) return fail(deps, 'Accès produits non autorisé.', 403);
    const res = await deps.db
      .prepare(
        `SELECT p.*, s.name as supplier_name
         FROM lp_products p LEFT JOIN lp_suppliers s ON s.id = p.supplier_id AND s.tenant_id = p.tenant_id
         WHERE p.tenant_id = ? ORDER BY p.created_at DESC LIMIT 300`
      )
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { products: res?.results || [] });
  }

  if (path === '/api/pressing/products' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_stock', deps) && requirePerm(actor, 'manage_boutique', deps);
    if (denied) return fail(deps, 'Permission stock ou boutique requise.', 403);
    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 120);
    if (!name) return fail(deps, 'Nom du produit requis.', 400);
    const id = generateLpId('prd');
    const sku =
      String(body.sku || '')
        .trim()
        .toUpperCase()
        .slice(0, 32) || (await generateSequentialCode(deps.db, actor.tenantId, 'lp_products', 'SKU', false));
    const initStock = safeIntXof(body.stock_qty ?? 0, 0, 1_000_000);
    const itemKind = body.item_kind === 'consumable' ? 'consumable' : 'boutique';

    await deps.db
      .prepare(
        `INSERT INTO lp_products (
          id, tenant_id, sku, name, category, item_kind, image_url, description,
          purchase_price_xof, sale_price_xof, stock_qty, alert_threshold, unit_label, supplier_id, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .bind(
        id,
        actor.tenantId,
        sku,
        name,
        String(body.category || (itemKind === 'consumable' ? 'Consommables' : 'Vêtements')).trim().slice(0, 60),
        itemKind,
        sanitizeMediaUrl(body.image_url, ''),
        String(body.description || '').trim().slice(0, 300),
        safeIntXof(body.purchase_price_xof ?? 0, 0, 50_000_000),
        safeIntXof(body.sale_price_xof ?? 0, 0, 50_000_000),
        initStock,
        safeIntXof(body.alert_threshold ?? 5, 0, 100_000),
        String(body.unit_label || 'unité').trim().slice(0, 24),
        String(body.supplier_id || '').trim()
      )
      .run();

    if (initStock > 0) {
      await deps.db
        .prepare(
          `INSERT INTO lp_stock_movements (id, tenant_id, product_id, movement_type, quantity_delta, previous_qty, new_qty, unit_cost_xof, reason, actor_id, actor_name)
           VALUES (?, ?, ?, 'in', ?, 0, ?, ?, 'Stock initial', ?, ?)`
        )
        .bind(generateLpId('smv'), actor.tenantId, id, initStock, initStock, safeIntXof(body.purchase_price_xof ?? 0), actor.id, actor.displayName)
        .run();
    }

    const created = await deps.db.prepare('SELECT * FROM lp_products WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).first();
    return ok(deps, { product: created }, 201);
  }

  const prodMatch = path.match(/^\/api\/pressing\/products\/([^/]+)$/);
  if (prodMatch && method === 'PUT') {
    const denied = requirePerm(actor, 'manage_stock', deps) && requirePerm(actor, 'manage_boutique', deps);
    if (denied) return fail(deps, 'Permission stock ou boutique requise.', 403);
    const prodId = decodeURIComponent(prodMatch[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM lp_products WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(prodId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Produit introuvable.', 404);
    const body: any = await request.json().catch(() => ({}));
    const nextImageUrl =
      body.image_url !== undefined ? sanitizeMediaUrl(body.image_url, '') : sanitizeMediaUrl(existing.image_url, '');
    await deps.db
      .prepare(
        `UPDATE lp_products SET
          name = ?, category = ?, item_kind = ?, image_url = ?, description = ?,
          purchase_price_xof = ?, sale_price_xof = ?, alert_threshold = ?, unit_label = ?,
          supplier_id = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        String(body.name ?? existing.name).trim().slice(0, 120),
        String(body.category ?? existing.category).trim().slice(0, 60),
        body.item_kind === 'consumable' ? 'consumable' : body.item_kind === 'boutique' ? 'boutique' : existing.item_kind,
        nextImageUrl,
        String(body.description ?? existing.description ?? '').trim().slice(0, 300),
        body.purchase_price_xof !== undefined ? safeIntXof(body.purchase_price_xof) : existing.purchase_price_xof,
        body.sale_price_xof !== undefined ? safeIntXof(body.sale_price_xof) : existing.sale_price_xof,
        body.alert_threshold !== undefined ? safeIntXof(body.alert_threshold, 0, 100_000) : existing.alert_threshold,
        String(body.unit_label ?? existing.unit_label ?? 'unité').trim().slice(0, 24),
        String(body.supplier_id ?? existing.supplier_id ?? '').trim(),
        body.is_active === undefined ? existing.is_active : body.is_active ? 1 : 0,
        prodId,
        actor.tenantId
      )
      .run();
    const updated = await deps.db.prepare('SELECT * FROM lp_products WHERE id = ? AND tenant_id = ?').bind(prodId, actor.tenantId).first();
    return ok(deps, { product: updated });
  }

  // Fournisseurs
  if (path === '/api/pressing/suppliers' && method === 'GET') {
    const canViewStock = actor.permissions.manage_stock || actor.permissions.manage_boutique || actor.permissions.view_finances;
    if (!canViewStock) return fail(deps, 'Accès fournisseurs non autorisé.', 403);
    const res = await deps.db
      .prepare('SELECT * FROM lp_suppliers WHERE tenant_id = ? ORDER BY name ASC')
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { suppliers: res?.results || [] });
  }

  if (path === '/api/pressing/suppliers' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_stock', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 120);
    if (!name) return fail(deps, 'Nom du fournisseur requis.', 400);
    const id = generateLpId('sup');
    await deps.db
      .prepare('INSERT INTO lp_suppliers (id, tenant_id, name, phone, email, address, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(
        id,
        actor.tenantId,
        name,
        String(body.phone || '').trim().slice(0, 40),
        String(body.email || '').trim().slice(0, 120),
        String(body.address || '').trim().slice(0, 200),
        String(body.notes || '').trim().slice(0, 300)
      )
      .run();
    const created = await deps.db.prepare('SELECT * FROM lp_suppliers WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).first();
    return ok(deps, { supplier: created }, 201);
  }

  // Mouvements de stock (entrée, sortie interne, ajustement, inventaire)
  if (path === '/api/pressing/stock-movements' && method === 'GET') {
    const canViewMov = actor.permissions.manage_stock || actor.permissions.manage_boutique || actor.permissions.view_finances;
    if (!canViewMov) return fail(deps, 'Accès mouvements de stock non autorisé.', 403);
    const res = await deps.db
      .prepare(
        `SELECT m.*, p.name as product_name, p.sku
         FROM lp_stock_movements m LEFT JOIN lp_products p ON p.id = m.product_id AND p.tenant_id = m.tenant_id
         WHERE m.tenant_id = ? ORDER BY m.created_at DESC LIMIT 150`
      )
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { movements: res?.results || [] });
  }

  if (path === '/api/pressing/stock-movements' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_stock', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const productId = String(body.product_id || '').trim();
    const movType = ['in', 'out_internal', 'adjustment', 'inventory'].includes(body.movement_type)
      ? body.movement_type
      : 'in';
    const qtyInput = safeIntXof(body.quantity, 0, 1_000_000);
    const prod = await deps.db
      .prepare('SELECT * FROM lp_products WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(productId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!prod) return fail(deps, 'Produit introuvable.', 404);

    const prevQty = Number(prod.stock_qty || 0);
    let newQty = prevQty;
    let delta = 0;
    if (movType === 'in') {
      if (qtyInput <= 0) return fail(deps, 'Quantité d’entrée > 0 requise.', 400);
      delta = qtyInput;
      newQty = prevQty + qtyInput;
    } else if (movType === 'out_internal') {
      if (qtyInput <= 0 || qtyInput > prevQty) return fail(deps, `Stock insuffisant (disponible : ${prevQty}).`, 400);
      delta = -qtyInput;
      newQty = prevQty - qtyInput;
    } else {
      // inventory / adjustment -> définit le stock exact
      newQty = qtyInput;
      delta = newQty - prevQty;
    }

    await deps.db
      .prepare('UPDATE lp_products SET stock_qty = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
      .bind(newQty, productId, actor.tenantId)
      .run();

    const id = generateLpId('smv');
    await deps.db
      .prepare(
        `INSERT INTO lp_stock_movements (id, tenant_id, product_id, movement_type, quantity_delta, previous_qty, new_qty, unit_cost_xof, reason, actor_id, actor_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        actor.tenantId,
        productId,
        movType,
        delta,
        prevQty,
        newQty,
        safeIntXof(body.unit_cost_xof ?? prod.purchase_price_xof),
        String(body.reason || '').trim().slice(0, 240),
        actor.id,
        actor.displayName
      )
      .run();

    return ok(deps, { id, product_id: productId, previous_qty: prevQty, new_qty: newQty }, 201);
  }

  // Ventes Boutique POS (décrémentation atomique du stock + encaissement séparé source_type='boutique')
  if (path === '/api/pressing/shop-sales' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_boutique', deps) && requirePerm(actor, 'view_finances', deps);
    if (denied) return fail(deps, 'Accès ventes boutique non autorisé.', 403);
    const res = await deps.db
      .prepare('SELECT * FROM lp_shop_sales WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200')
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { sales: res?.results || [] });
  }

  if (path === '/api/pressing/shop-sales' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_boutique', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) return fail(deps, 'Le panier boutique est vide.', 400);

    // Agréger les quantités par produit (évite le contournement de stock via product_id dupliqué)
    const qtyByProductId = new Map<string, number>();
    for (const r of rawItems) {
      const pid = String(r.product_id || '').trim();
      if (!pid) return fail(deps, 'Un produit du panier est invalide.', 400);
      const qty = safeIntXof(r.quantity ?? 1, 1, 10_000);
      qtyByProductId.set(pid, Math.min(10_000, (qtyByProductId.get(pid) || 0) + qty));
    }

    let subtotalXof = 0;
    let costTotalXof = 0;
    const lines: Array<{
      product: any;
      qty: number;
      unit_price: number;
      line_total: number;
    }> = [];

    for (const [pid, qty] of qtyByProductId.entries()) {
      const prod = await deps.db
        .prepare("SELECT * FROM lp_products WHERE id = ? AND tenant_id = ? AND is_active = 1 LIMIT 1")
        .bind(pid, actor.tenantId)
        .first()
        .catch(() => null);
      if (!prod) return fail(deps, 'Un produit du panier est introuvable.', 404);
      if (Number(prod.stock_qty || 0) < qty) {
        return fail(deps, `Stock insuffisant pour ${prod.name} (disponible : ${prod.stock_qty}).`, 400);
      }
      const unitPrice = safeIntXof(prod.sale_price_xof, 0);
      const lineTotal = unitPrice * qty;
      subtotalXof += lineTotal;
      costTotalXof += safeIntXof(prod.purchase_price_xof, 0) * qty;
      lines.push({ product: prod, qty, unit_price: unitPrice, line_total: lineTotal });
    }

    const discountXof = safeIntXof(body.discount_xof ?? 0, 0, subtotalXof);
    const totalXof = Math.max(0, subtotalXof - discountXof);
    const paymentMethod = String(body.payment_method || 'cash').trim().slice(0, 40);
    const externalRef = String(body.external_ref || '').trim().slice(0, 80);
    const customerId = String(body.customer_id || '').trim();
    const customerName = String(body.customer_name || 'Client comptoir').trim().slice(0, 100);

    const saleId = generateLpId('sal');
    const saleRef = await generateSequentialCode(deps.db, actor.tenantId, 'lp_shop_sales', 'VTE', true);
    const openCash = await findOpenCashSession(deps.db, actor.tenantId, actor.id);

    // Décrémentation atomique du stock avec garde stock_qty >= qty + compensation si conflit concurrent
    const decremented: Array<{ productId: string; qty: number }> = [];
    for (const l of lines) {
      const dec = await deps.db
        .prepare(
          'UPDATE lp_products SET stock_qty = stock_qty - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ? AND stock_qty >= ?'
        )
        .bind(l.qty, l.product.id, actor.tenantId, l.qty)
        .run();
      if (Number(dec?.meta?.changes || 0) === 0) {
        for (const prev of decremented) {
          await deps.db
            .prepare('UPDATE lp_products SET stock_qty = stock_qty + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
            .bind(prev.qty, prev.productId, actor.tenantId)
            .run()
            .catch(() => {});
        }
        return fail(deps, `Conflit de stock concurrent pour ${l.product.name}. Réessayez.`, 409);
      }
      decremented.push({ productId: String(l.product.id), qty: l.qty });
    }

    await deps.db
      .prepare(
        `INSERT INTO lp_shop_sales (
          id, tenant_id, sale_ref, customer_id, customer_name, subtotal_xof, discount_xof, total_xof, cost_total_xof,
          payment_method, external_ref, cashier_id, cashier_name, cash_session_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        saleId,
        actor.tenantId,
        saleRef,
        customerId,
        customerName,
        subtotalXof,
        discountXof,
        totalXof,
        costTotalXof,
        paymentMethod,
        externalRef,
        actor.id,
        actor.displayName,
        openCash ? String(openCash.id) : ''
      )
      .run();

    for (const l of lines) {
      await deps.db
        .prepare(
          `INSERT INTO lp_shop_sale_items (id, tenant_id, sale_id, product_id, product_name, quantity, purchase_price_xof, unit_price_xof, line_total_xof)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          generateLpId('sit'),
          actor.tenantId,
          saleId,
          l.product.id,
          l.product.name,
          l.qty,
          safeIntXof(l.product.purchase_price_xof),
          l.unit_price,
          l.line_total
        )
        .run();

      await deps.db
        .prepare(
          `INSERT INTO lp_stock_movements (id, tenant_id, product_id, movement_type, quantity_delta, previous_qty, new_qty, unit_cost_xof, reason, reference_id, actor_id, actor_name)
           VALUES (?, ?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          generateLpId('smv'),
          actor.tenantId,
          l.product.id,
          -l.qty,
          Number(l.product.stock_qty),
          Number(l.product.stock_qty) - l.qty,
          safeIntXof(l.product.purchase_price_xof),
          `Vente boutique ${saleRef}`,
          saleId,
          actor.id,
          actor.displayName
        )
        .run();
    }

    // Encaissement séparé dans lp_payments avec source_type = 'boutique'
    const payRef = await generateSequentialCode(deps.db, actor.tenantId, 'lp_payments', 'PAY', true);
    await deps.db
      .prepare(
        `INSERT INTO lp_payments (
          id, tenant_id, payment_ref, customer_id, shop_sale_id, source_type, amount_xof,
          method, is_digital, external_ref, status, cashier_id, cashier_name, cash_session_id, notes
        ) VALUES (?, ?, ?, ?, ?, 'boutique', ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?)`
      )
      .bind(
        generateLpId('pay'),
        actor.tenantId,
        payRef,
        customerId,
        saleId,
        totalXof,
        paymentMethod,
        isDigitalPaymentMethod(actor.tenant, paymentMethod) ? 1 : 0,
        externalRef,
        actor.id,
        actor.displayName,
        openCash ? String(openCash.id) : '',
        `Vente boutique ${saleRef}`
      )
      .run();

    // Facture / reçu boutique
    const invNum = await generateSequentialCode(deps.db, actor.tenantId, 'lp_invoices', 'REC', true);
    await deps.db
      .prepare(
        `INSERT INTO lp_invoices (id, tenant_id, invoice_number, invoice_type, shop_sale_id, customer_id, total_xof, paid_xof, balance_xof, payload_json)
         VALUES (?, ?, ?, 'boutique', ?, ?, ?, ?, 0, ?)`
      )
      .bind(
        generateLpId('inv'),
        actor.tenantId,
        invNum,
        saleId,
        customerId,
        totalXof,
        totalXof,
        JSON.stringify({
          sale_ref: saleRef,
          items: lines.map((l) => ({ name: l.product.name, qty: l.qty, unit_price_xof: l.unit_price, line_total_xof: l.line_total })),
        })
      )
      .run();

    await logLpActivity(deps.db, {
      tenantId: actor.tenantId,
      actorType: actor.kind,
      actorId: actor.id,
      actorName: actor.displayName,
      action: 'boutique_sale_created',
      targetType: 'shop_sale',
      targetId: saleId,
      summary: `Vente boutique ${saleRef} — ${totalXof} FCFA`,
    });

    const created = await deps.db.prepare('SELECT * FROM lp_shop_sales WHERE id = ? AND tenant_id = ?').bind(saleId, actor.tenantId).first();
    return ok(deps, { sale: created, receipt_number: invNum }, 201);
  }

  const shopSaleStatusMatch = path.match(/^\/api\/pressing\/shop-sales\/([^/]+)\/status$/);
  if (shopSaleStatusMatch && method === 'PATCH') {
    const denied = requirePerm(actor, 'manage_boutique', deps);
    if (denied) return denied;
    const saleId = decodeURIComponent(shopSaleStatusMatch[1]);
    const body: any = await request.json().catch(() => ({}));
    const nextStatus = String(body.order_status || '').trim();
    if (!['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'].includes(nextStatus)) {
      return fail(deps, 'Statut de commande boutique invalide.', 400);
    }
    await deps.db
      .prepare('UPDATE lp_shop_sales SET order_status = ? WHERE id = ? AND tenant_id = ?')
      .bind(nextStatus, saleId, actor.tenantId)
      .run();
    const updated = await deps.db
      .prepare('SELECT * FROM lp_shop_sales WHERE id = ? AND tenant_id = ?')
      .bind(saleId, actor.tenantId)
      .first();
    return ok(deps, { sale: updated });
  }

  // ==========================================================================
  // 5. DÉPENSES & RAPPORTS FINANCIERS COMPLETS
  // ==========================================================================
  if (path === '/api/pressing/expenses' && method === 'GET') {
    const denied = requirePerm(actor, 'manage_expenses', deps) && requirePerm(actor, 'view_finances', deps);
    if (denied) return fail(deps, 'Accès dépenses non autorisé.', 403);
    const res = await deps.db
      .prepare('SELECT * FROM lp_expenses WHERE tenant_id = ? ORDER BY expense_date DESC, created_at DESC LIMIT 250')
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, { expenses: res?.results || [] });
  }

  if (path === '/api/pressing/expenses' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_expenses', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const category = String(body.category || 'Autres').trim().slice(0, 60);
    const amountXof = safeIntXof(body.amount_xof, 0, 500_000_000);
    const expenseDate = String(body.expense_date || new Date().toISOString().slice(0, 10)).slice(0, 20);
    if (amountXof <= 0) return fail(deps, 'Montant de dépense > 0 requis.', 400);

    const id = generateLpId('exp');
    const openCash = await findOpenCashSession(deps.db, actor.tenantId, actor.id);
    await deps.db
      .prepare(
        `INSERT INTO lp_expenses (id, tenant_id, category, amount_xof, expense_date, payment_method, description, actor_id, actor_name, cash_session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        actor.tenantId,
        category,
        amountXof,
        expenseDate,
        String(body.payment_method || 'cash').slice(0, 40),
        String(body.description || '').trim().slice(0, 300),
        actor.id,
        actor.displayName,
        openCash ? String(openCash.id) : ''
      )
      .run();

    const created = await deps.db.prepare('SELECT * FROM lp_expenses WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).first();
    return ok(deps, { expense: created }, 201);
  }

  const expDel = path.match(/^\/api\/pressing\/expenses\/([^/]+)$/);
  if (expDel && method === 'DELETE') {
    const denied = requirePerm(actor, 'manage_expenses', deps);
    if (denied) return denied;
    const id = decodeURIComponent(expDel[1]);
    await deps.db.prepare('DELETE FROM lp_expenses WHERE id = ? AND tenant_id = ?').bind(id, actor.tenantId).run();
    return ok(deps, { ok: true, id });
  }

  // Rapports financiers détaillés (CA vs Encaissements vs Créances vs Dépenses vs Bénéfice estimé)
  if (path === '/api/pressing/reports' && method === 'GET') {
    const denied = requirePerm(actor, 'view_finances', deps);
    if (denied) return denied;
    const { fromIso, toIso, period } = parseDateRange(url);
    const fromDay = fromIso.slice(0, 10);
    const toDay = toIso.slice(0, 10);

    const [
      ordersAgg,
      salesAgg,
      paymentsBySource,
      paymentsByMethod,
      refundsAgg,
      expensesAgg,
      expensesByCat,
      topServicesRes,
      topCustomersRes,
      debtsAgg,
    ] = await Promise.all([
      deps.db
        .prepare(
          "SELECT COUNT(*) as cnt, COALESCE(SUM(total_xof), 0) as billed_xof FROM lp_orders WHERE tenant_id = ? AND status != 'cancelled' AND created_at >= ? AND created_at <= ?"
        )
        .bind(actor.tenantId, fromIso, toIso)
        .first()
        .catch(() => ({ cnt: 0, billed_xof: 0 })),
      deps.db
        .prepare(
          'SELECT COUNT(*) as cnt, COALESCE(SUM(total_xof), 0) as total_xof, COALESCE(SUM(cost_total_xof), 0) as cogs_xof FROM lp_shop_sales WHERE tenant_id = ? AND created_at >= ? AND created_at <= ?'
        )
        .bind(actor.tenantId, fromIso, toIso)
        .first()
        .catch(() => ({ cnt: 0, total_xof: 0, cogs_xof: 0 })),
      deps.db
        .prepare(
          "SELECT source_type, COALESCE(SUM(amount_xof), 0) as total_xof FROM lp_payments WHERE tenant_id = ? AND status = 'confirmed' AND created_at >= ? AND created_at <= ? GROUP BY source_type"
        )
        .bind(actor.tenantId, fromIso, toIso)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          "SELECT method, is_digital, COUNT(*) as cnt, COALESCE(SUM(amount_xof), 0) as total_xof FROM lp_payments WHERE tenant_id = ? AND status = 'confirmed' AND created_at >= ? AND created_at <= ? GROUP BY method, is_digital"
        )
        .bind(actor.tenantId, fromIso, toIso)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          'SELECT COALESCE(SUM(amount_xof), 0) as total_xof FROM lp_refunds WHERE tenant_id = ? AND created_at >= ? AND created_at <= ?'
        )
        .bind(actor.tenantId, fromIso, toIso)
        .first()
        .catch(() => ({ total_xof: 0 })),
      deps.db
        .prepare(
          'SELECT COALESCE(SUM(amount_xof), 0) as total_xof FROM lp_expenses WHERE tenant_id = ? AND expense_date >= ? AND expense_date <= ?'
        )
        .bind(actor.tenantId, fromDay, toDay)
        .first()
        .catch(() => ({ total_xof: 0 })),
      deps.db
        .prepare(
          'SELECT category, COALESCE(SUM(amount_xof), 0) as total_xof FROM lp_expenses WHERE tenant_id = ? AND expense_date >= ? AND expense_date <= ? GROUP BY category ORDER BY total_xof DESC'
        )
        .bind(actor.tenantId, fromDay, toDay)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT oi.service_name, SUM(oi.quantity) as qty, COALESCE(SUM(oi.line_total_xof), 0) as total_xof
           FROM lp_order_items oi INNER JOIN lp_orders o ON o.id = oi.order_id AND o.tenant_id = oi.tenant_id
           WHERE oi.tenant_id = ? AND o.status != 'cancelled' AND o.created_at >= ? AND o.created_at <= ?
           GROUP BY oi.service_name ORDER BY total_xof DESC LIMIT 10`
        )
        .bind(actor.tenantId, fromIso, toIso)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          `SELECT c.id, c.customer_code, c.first_name, c.last_name, c.phone,
            COUNT(o.id) as orders_count, COALESCE(SUM(o.total_xof), 0) as total_xof, COALESCE(SUM(o.balance_xof), 0) as debt_xof
           FROM lp_customers c INNER JOIN lp_orders o ON o.customer_id = c.id AND o.tenant_id = c.tenant_id
           WHERE c.tenant_id = ? AND o.status != 'cancelled' AND o.created_at >= ? AND o.created_at <= ?
           GROUP BY c.id ORDER BY total_xof DESC LIMIT 10`
        )
        .bind(actor.tenantId, fromIso, toIso)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare(
          "SELECT COALESCE(SUM(balance_xof), 0) as total_xof FROM lp_orders WHERE tenant_id = ? AND status != 'cancelled' AND balance_xof > 0"
        )
        .bind(actor.tenantId)
        .first()
        .catch(() => ({ total_xof: 0 })),
    ]);

    const pressingBilled = Number(ordersAgg?.billed_xof || 0);
    const boutiqueBilled = Number(salesAgg?.total_xof || 0);
    const totalTurnover = pressingBilled + boutiqueBilled;

    let pressingCollected = 0;
    let boutiqueCollected = 0;
    for (const r of paymentsBySource?.results || []) {
      if (r.source_type === 'boutique') boutiqueCollected += Number(r.total_xof || 0);
      else pressingCollected += Number(r.total_xof || 0);
    }
    const totalCollected = pressingCollected + boutiqueCollected;
    const totalRefunds = Number(refundsAgg?.total_xof || 0);
    const netCollected = Math.max(0, totalCollected - totalRefunds);
    const totalExpenses = Number(expensesAgg?.total_xof || 0);
    const boutiqueCogs = Number(salesAgg?.cogs_xof || 0);
    const estimatedProfit = netCollected - totalExpenses - boutiqueCogs;

    return ok(deps, {
      period,
      from: fromDay,
      to: toDay,
      summary: {
        turnover_total_xof: totalTurnover,
        pressing_billed_xof: pressingBilled,
        boutique_billed_xof: boutiqueBilled,
        pressing_orders_count: Number(ordersAgg?.cnt || 0),
        boutique_sales_count: Number(salesAgg?.cnt || 0),
        collected_total_xof: totalCollected,
        pressing_collected_xof: pressingCollected,
        boutique_collected_xof: boutiqueCollected,
        refunds_xof: totalRefunds,
        net_collected_xof: netCollected,
        receivables_xof: Number(debtsAgg?.total_xof || 0),
        expenses_xof: totalExpenses,
        boutique_cogs_xof: boutiqueCogs,
        estimated_profit_xof: estimatedProfit,
        profit_basis_note:
          'Bénéfice estimé = Encaissements nets (hors créances non encaissées) − Dépenses enregistrées − Coût d’achat des marchandises boutique vendues.',
      },
      payments_by_method: paymentsByMethod?.results || [],
      expenses_by_category: expensesByCat?.results || [],
      top_services: topServicesRes?.results || [],
      top_customers: topCustomersRes?.results || [],
    });
  }

  // ==========================================================================
  // 6. NOTIFICATIONS (HISTORIQUE, ENVOI MANUEL & LIEN WHATSAPP 1 CLIC)
  // ==========================================================================
  if (path === '/api/pressing/notifications' && method === 'GET') {
    const canViewNotifs =
      actor.permissions.manage_notifications ||
      actor.permissions.manage_orders ||
      actor.permissions.view_dashboard;
    if (!canViewNotifs) return fail(deps, 'Accès notifications non autorisé.', 403);
    const res = await deps.db
      .prepare(
        `SELECT n.*, c.first_name as customer_first_name, c.last_name as customer_last_name, c.phone as customer_phone
         FROM lp_notifications n
         LEFT JOIN lp_customers c ON c.id = n.customer_id AND c.tenant_id = n.tenant_id
         WHERE n.tenant_id = ? ORDER BY n.created_at DESC LIMIT 150`
      )
      .bind(actor.tenantId)
      .all()
      .catch(() => ({ results: [] }));
    const list = (res?.results || []).map((n: any) => ({
      ...n,
      whatsapp_url: buildWhatsAppLink(String(n.customer_phone || ''), String(n.message || '')),
    }));
    return ok(deps, { notifications: list });
  }

  if (path === '/api/pressing/notifications/send' && method === 'POST') {
    const denied = requirePerm(actor, 'manage_notifications', deps);
    if (denied) return denied;
    const body: any = await request.json().catch(() => ({}));
    const customerId = String(body.customer_id || '').trim();
    const title = String(body.title || 'Message de votre pressing').trim().slice(0, 120);
    const message = String(body.message || '').trim().slice(0, 800);
    if (!customerId || !message) return fail(deps, 'Client et message requis.', 400);

    const customer = await deps.db
      .prepare('SELECT * FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!customer) return fail(deps, 'Client introuvable.', 404);

    const sent = await dispatchLpNotification(deps.db, deps.rawEnv, actor.tenant, customer, {
      eventType: String(body.event_type || 'manual'),
      title,
      message,
      orderId: String(body.order_id || ''),
      sendEmail: body.send_email !== false,
    });
    return ok(deps, sent, 201);
  }

  // ==========================================================================
  // 7. MESSAGERIE DIRECTE PRESSING <-> CLIENTS (/api/pressing/messages*)
  // ==========================================================================
  if (path === '/api/pressing/messages' && method === 'GET') {
    const canViewMessages =
      actor.permissions.manage_notifications ||
      actor.permissions.manage_customers ||
      actor.permissions.manage_orders ||
      actor.permissions.view_dashboard;
    if (!canViewMessages) return fail(deps, 'Accès messagerie non autorisé.', 403);

    const customerId = String(url.searchParams.get('customer_id') || '').trim();
    const [allRes, threadRes] = await Promise.all([
      deps.db
        .prepare(
          `SELECT m.id, m.customer_id, m.order_id, m.order_ref, m.sender_type, m.sender_name, m.body,
                  m.is_read_by_staff, m.is_read_by_client, m.created_at,
                  c.first_name as customer_first_name, c.last_name as customer_last_name,
                  c.phone as customer_phone, c.customer_code as customer_code
           FROM lp_messages m
           LEFT JOIN lp_customers c ON c.id = m.customer_id AND c.tenant_id = m.tenant_id
           WHERE m.tenant_id = ?
           ORDER BY m.created_at DESC LIMIT 600`
        )
        .bind(actor.tenantId)
        .all()
        .catch(() => ({ results: [] })),
      customerId
        ? deps.db
            .prepare(
              `SELECT id, tenant_id, customer_id, order_id, order_ref, sender_type, sender_id, sender_name, body,
                      is_read_by_client, is_read_by_staff, created_at
               FROM lp_messages
               WHERE tenant_id = ? AND customer_id = ?
               ORDER BY created_at ASC LIMIT 300`
            )
            .bind(actor.tenantId, customerId)
            .all()
            .catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),
    ]);

    const convMap = new Map<string, any>();
    let totalUnread = 0;
    for (const row of allRes?.results || []) {
      const cid = String(row.customer_id || '');
      if (!cid) continue;
      const isUnread = row.sender_type === 'customer' && Number(row.is_read_by_staff || 0) === 0;
      if (isUnread) totalUnread++;
      const existing = convMap.get(cid);
      if (!existing) {
        const fullName =
          `${row.customer_first_name || ''} ${row.customer_last_name || ''}`.trim() ||
          String(row.sender_name || 'Client');
        convMap.set(cid, {
          customer_id: cid,
          customer_name: fullName,
          customer_phone: String(row.customer_phone || ''),
          customer_code: String(row.customer_code || ''),
          last_message: String(row.body || ''),
          last_sender_type: String(row.sender_type || 'customer'),
          last_message_at: row.created_at,
          unread_count: isUnread ? 1 : 0,
        });
      } else if (isUnread) {
        existing.unread_count += 1;
      }
    }

    return ok(deps, {
      conversations: Array.from(convMap.values()),
      messages: threadRes?.results || [],
      unread_count: totalUnread,
    });
  }

  if (path === '/api/pressing/messages' && method === 'POST') {
    const canSendMessages =
      actor.permissions.manage_notifications ||
      actor.permissions.manage_customers ||
      actor.permissions.manage_orders;
    if (!canSendMessages) return fail(deps, 'Vous ne disposez pas des droits pour répondre aux clients.', 403);

    const body: any = await request.json().catch(() => ({}));
    const customerId = String(body.customer_id || '').trim();
    const text = String(body.body || body.message || '').trim().slice(0, 2000);
    if (!customerId || !text) return fail(deps, 'Client et message requis.', 400);

    const customer = await deps.db
      .prepare('SELECT id, first_name, last_name, phone, email FROM lp_customers WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(customerId, actor.tenantId)
      .first()
      .catch(() => null);
    if (!customer) return fail(deps, 'Client introuvable dans votre pressing.', 404);

    let orderId = '';
    let orderRef = '';
    const rawOrderId = String(body.order_id || '').trim();
    if (rawOrderId) {
      const ord = await deps.db
        .prepare('SELECT id, order_ref FROM lp_orders WHERE id = ? AND tenant_id = ? AND customer_id = ? LIMIT 1')
        .bind(rawOrderId, actor.tenantId, customerId)
        .first()
        .catch(() => null);
      if (ord) {
        orderId = String(ord.id);
        orderRef = String(ord.order_ref || '');
      }
    }

    const msgId = generateLpId('lpmsg');
    const senderName = String(actor.displayName || actor.tenant.name || 'Pressing').slice(0, 80);

    await deps.db
      .prepare(
        `INSERT INTO lp_messages (
          id, tenant_id, customer_id, order_id, order_ref, sender_type, sender_id, sender_name, body,
          is_read_by_client, is_read_by_staff
        ) VALUES (?, ?, ?, ?, ?, 'staff', ?, ?, ?, 0, 1)`
      )
      .bind(msgId, actor.tenantId, customerId, orderId, orderRef, actor.id, senderName, text)
      .run();

    // Marque également comme lus les messages précédents de ce client
    await deps.db
      .prepare(
        `UPDATE lp_messages SET is_read_by_staff = 1
         WHERE tenant_id = ? AND customer_id = ? AND is_read_by_staff = 0`
      )
      .bind(actor.tenantId, customerId)
      .run()
      .catch(() => {});

    const created = await deps.db
      .prepare('SELECT * FROM lp_messages WHERE id = ? AND tenant_id = ? LIMIT 1')
      .bind(msgId, actor.tenantId)
      .first()
      .catch(() => null);

    return ok(deps, { message: created }, 201);
  }

  if (path === '/api/pressing/messages/read' && method === 'POST') {
    const canReadMessages =
      actor.permissions.manage_notifications ||
      actor.permissions.manage_customers ||
      actor.permissions.manage_orders ||
      actor.permissions.view_dashboard;
    if (!canReadMessages) return fail(deps, 'Accès messagerie non autorisé.', 403);

    const body: any = await request.json().catch(() => ({}));
    const customerId = String(body.customer_id || '').trim();
    if (customerId) {
      await deps.db
        .prepare(
          `UPDATE lp_messages SET is_read_by_staff = 1
           WHERE tenant_id = ? AND customer_id = ? AND is_read_by_staff = 0`
        )
        .bind(actor.tenantId, customerId)
        .run();
    } else {
      await deps.db
        .prepare(
          `UPDATE lp_messages SET is_read_by_staff = 1
           WHERE tenant_id = ? AND is_read_by_staff = 0`
        )
        .bind(actor.tenantId)
        .run();
    }
    return ok(deps, { ok: true });
  }

  return null;
}
