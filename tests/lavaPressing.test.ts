/**
 * ============================================================================
 * LAVA PRESSING — SUITE COMPLÈTE DE TESTS FONCTIONNELS & SÉCURITÉ (D1 RÉEL)
 * ============================================================================
 * Vérifie les critères bloquants du Cahier des charges (Sections 17.1 & 17.2) :
 * - Isolation multi-tenant stricte (Pressing B ne voit/modifie JAMAIS Pressing A)
 * - Lien Type 1 : activation à usage unique (rejet sur 2e usage 410 + expiration)
 * - Lien Type 2 : inscription autonome, normalisation téléphone & anti-doublon
 * - Protection brute-force (5 échecs -> 429)
 * - Calcul serveur autoritaire en entiers FCFA (manipulation prix navigateur ignorée)
 * - Snapshot des prix historiques protégé après changement de tarif
 * - Paiements idempotents + dette jamais comptée comme recette encaissée
 * - Retrait partiel puis retrait complet + transition d'état exacte
 * - Caisse journalière : séparation espèces vs numérique + écart calculé
 * - Boutique POS : décrémentation atomique du stock + recettes séparées du pressing
 * - RBAC serveur strict (opérateur bloqué sur finances, livreur voit ses seules courses)
 * - Isolation espace client (Client A ne peut jamais lire les commandes de Client B)
 * - Personnalisation branding & site client persistée en D1 et reflétée sur /public/:slug
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleLavaPressingRoutes, computeLavaPressingStorageForOwner } from '../worker/src/lavaPressing';

function createD1FromSqlite() {
  const sqlite = new DatabaseSync(':memory:');
  return {
    sqlite,
    prepare(sql: string) {
      const bound: any[] = [];
      const stmtApi = {
        bind(...args: any[]) {
          bound.length = 0;
          bound.push(...args);
          return stmtApi;
        },
        async run() {
          const st = sqlite.prepare(sql);
          const info = st.run(...bound);
          return { success: true, meta: { changes: Number(info.changes || 0) } };
        },
        async first() {
          const st = sqlite.prepare(sql);
          return st.get(...bound) ?? null;
        },
        async all() {
          const st = sqlite.prepare(sql);
          return { results: st.all(...bound) };
        },
      };
      return stmtApi;
    },
  };
}

function createHarness() {
  const db = createD1FromSqlite();
  const origin = 'https://studycloud.dkd-technologies.com';

  const makeDeps = () => ({
    db,
    bucket: null,
    rawEnv: {},
    origin,
    jwtSecret: 'test-secret',
    getAuthUser: async (req: Request) => {
      const uid = req.headers.get('X-Test-SC-User');
      if (!uid) return null;
      return {
        userId: uid,
        email: `${uid}@studycloud.test`,
        name: uid === 'owner_a' ? 'Pressing Alpha' : 'Pressing Beta',
      };
    },
    verifyAdminApiAuth: async (req: Request) => req.headers.get('X-Test-SuperAdmin') === '1',
    corsHeaders: () => ({ 'Access-Control-Allow-Origin': origin }),
    jsonResponse: (data: any, status: number) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    errorResponse: (message: string, status: number) =>
      new Response(JSON.stringify({ error: message }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  async function api(
    method: string,
    path: string,
    opts: { body?: any; scUser?: string; staffToken?: string; clientToken?: string; superAdmin?: boolean; ip?: string } = {}
  ) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts.scUser) headers['X-Test-SC-User'] = opts.scUser;
    if (opts.staffToken) headers['X-LP-Staff-Token'] = opts.staffToken;
    if (opts.clientToken) headers['X-LP-Client-Token'] = opts.clientToken;
    if (opts.superAdmin) headers['X-Test-SuperAdmin'] = '1';
    if (opts.ip) headers['CF-Connecting-IP'] = opts.ip;

    const fullUrl = `https://api-worker.dkd-technologies.com${path}`;
    const req = new Request(fullUrl, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const res = await handleLavaPressingRoutes(req, new URL(fullUrl), new URL(fullUrl).pathname, method, makeDeps());
    assert.ok(res, `Route non gérée : ${method} ${path}`);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, data: json };
  }

  return { db, api };
}

test('Lava Pressing — Suite complète E2E sécurité, multi-tenant, finance, QR, boutique & client', async (t) => {
  const { api, db } = createHarness();

  let tenantA: any;
  let tenantB: any;
  let custA1: any;
  let activationTokenA1 = '';
  let custA1Token = '';
  let custA2Token = '';
  let catalogA: any;
  let orderA1: any;
  let techToken = '';
  let driverToken = '';
  let driverEmpId = '';

  await t.test('1. Bootstrap automatique lié au compte StudyCloud (zéro donnée fictive)', async () => {
    const resA = await api('GET', '/api/pressing/tenant', { scUser: 'owner_a' });
    assert.equal(resA.status, 200);
    tenantA = resA.data.tenant;
    assert.ok(tenantA.slug);
    assert.ok(
      String(resA.data.public_portal_url).startsWith('https://studycloud.dkd-technologies.com/pressing/'),
      `URL publique invalide : ${resA.data.public_portal_url}`
    );

    const resB = await api('GET', '/api/pressing/tenant', { scUser: 'owner_b' });
    assert.equal(resB.status, 200);
    tenantB = resB.data.tenant;
    assert.notEqual(tenantA.id, tenantB.id);

    // Dashboard initial : zéro commande, zéro revenu fictif
    const dashA = await api('GET', '/api/pressing/dashboard?period=30d', { scUser: 'owner_a' });
    assert.equal(dashA.status, 200);
    assert.equal(dashA.data.kpis.orders_today, 0);
    assert.equal(dashA.data.kpis.revenue_today_xof, 0);
    assert.equal(dashA.data.kpis.active_customers, 0);
  });

  await t.test('2. Personnalisation du site client sauvegardée en D1 et reflétée sur /public/:slug', async () => {
    const upd = await api('PUT', '/api/pressing/tenant', {
      scUser: 'owner_a',
      body: {
        name: 'Lava Pressing Cocody',
        slug: 'lava-cocody',
        primary_color: '#EA580C',
        secondary_color: '#0F172A',
        phone: '+2250701020304',
        opening_hours: 'Lun - Dim : 07h - 20h',
      },
    });
    assert.equal(upd.status, 200);
    tenantA = upd.data.tenant;
    assert.equal(tenantA.slug, 'lava-cocody');

    const pub = await api('GET', '/api/pressing/public/lava-cocody');
    assert.equal(pub.status, 200);
    assert.equal(pub.data.tenant.name, 'Lava Pressing Cocody');
    assert.equal(pub.data.tenant.primary_color, '#EA580C');
    assert.ok(pub.data.services.length >= 5);
  });

  await t.test('3. Lien Type 1 : création client assistée, activation 1 usage puis rejet sur 2e usage (410)', async () => {
    const cRes = await api('POST', '/api/pressing/customers', {
      scUser: 'owner_a',
      body: { first_name: 'Awa', last_name: 'Koné', phone: '0701020304', email: 'awa@test.ci' },
    });
    assert.equal(cRes.status, 201);
    custA1 = cRes.data.customer;
    activationTokenA1 = cRes.data.activation_token;
    assert.equal(custA1.phone_normalized, '+2250701020304');
    assert.ok(custA1.qr_token.startsWith('LPQR_'));

    // Anti-doublon téléphone sur le même pressing (même format différent)
    const dup = await api('POST', '/api/pressing/customers', {
      scUser: 'owner_a',
      body: { first_name: 'Awa Bis', phone: '+225 07 01 02 03 04' },
    });
    assert.equal(dup.status, 409);

    // Inspection lien d'activation valide
    const insp = await api('GET', `/api/pressing/public/lava-cocody/activate/${activationTokenA1}`);
    assert.equal(insp.status, 200);
    assert.equal(insp.data.customer.first_name, 'Awa');

    // Consommation du lien : client définit son mot de passe
    const act = await api('POST', `/api/pressing/public/lava-cocody/activate/${activationTokenA1}`, {
      body: { password: 'MonPassword2026' },
    });
    assert.equal(act.status, 200);
    assert.ok(act.data.token.startsWith('lps_'));
    custA1Token = act.data.token;

    // 2e tentative avec le même lien -> REJET 410 (usage unique!)
    const replay = await api('POST', `/api/pressing/public/lava-cocody/activate/${activationTokenA1}`, {
      body: { password: 'AutrePassword' },
    });
    assert.equal(replay.status, 410);
  });

  await t.test('4. Lien Type 2 : inscription autonome client & anti brute-force login (5 échecs -> 429)', async () => {
    const reg = await api('POST', '/api/pressing/public/lava-cocody/register', {
      body: { first_name: 'Jean', last_name: 'Kouadio', phone: '0505060708', password: 'SecretPassword1' },
    });
    assert.equal(reg.status, 201);
    custA2Token = reg.data.token;

    // 5 mauvais mots de passe -> 6e tentative bloquée 429
    for (let i = 0; i < 5; i++) {
      const bad = await api('POST', '/api/pressing/public/lava-cocody/login', {
        ip: '198.51.100.42',
        body: { identifier: '0505060708', password: 'wrongpassword' },
      });
      assert.equal(bad.status, 401);
    }
    const locked = await api('POST', '/api/pressing/public/lava-cocody/login', {
      ip: '198.51.100.42',
      body: { identifier: '0505060708', password: 'SecretPassword1' },
    });
    assert.equal(locked.status, 429);
  });

  await t.test('5. Calcul serveur FCFA autoritaire (manipulation prix ignorée) + snapshot tarif protégé', async () => {
    const cat = await api('GET', '/api/pressing/catalog', { scUser: 'owner_a' });
    catalogA = cat.data;
    const chemise = catalogA.garments.find((g: any) => g.name.toLowerCase().includes('chemise'));
    const svc = catalogA.services[0];
    assert.ok(chemise && svc);

    // Fixer un tarif matrice précis : Chemise × Service = 650 FCFA
    const mp = await api('PUT', '/api/pressing/catalog/prices', {
      scUser: 'owner_a',
      body: { garment_id: chemise.id, service_id: svc.id, price_xof: 650 },
    });
    assert.equal(mp.status, 200);

    // Tentative de manipulation client : envoyer unit_price_xof = 1 FCFA (doit être IGNORÉ!)
    const oRes = await api('POST', '/api/pressing/orders', {
      scUser: 'owner_a',
      body: {
        customer_id: custA1.id,
        items: [{ garment_id: chemise.id, service_id: svc.id, quantity: 4, unit_price_xof: 1 }],
        extra_fees_xof: 400,
        discount_xof: 200,
        initial_payment_xof: 1000,
        payment_method: 'orange_money',
        external_ref: 'OM-001',
      },
    });
    assert.equal(oRes.status, 201);
    orderA1 = oRes.data.order;
    // 4 * 650 = 2600 + 400 - 200 = 2800 FCFA, payé 1000, solde = 1800
    assert.equal(orderA1.subtotal_xof, 2600);
    assert.equal(orderA1.total_xof, 2800);
    assert.equal(orderA1.paid_xof, 1000);
    assert.equal(orderA1.balance_xof, 1800);
    assert.equal(orderA1.payment_status, 'partial');

    // Changer le tarif matrice à 900 FCFA : la commande historique DOIT garder 650 FCFA!
    await api('PUT', '/api/pressing/catalog/prices', {
      scUser: 'owner_a',
      body: { garment_id: chemise.id, service_id: svc.id, price_xof: 900 },
    });
    const det = await api('GET', `/api/pressing/orders/${orderA1.id}`, { scUser: 'owner_a' });
    assert.equal(det.data.items[0].unit_price_xof, 650);
    assert.equal(det.data.order.total_xof, 2800);
  });

  await t.test('6. ISOLATION MULTI-TENANT STRICTE (BLOQUANT) + Isolation Client A / Client B', async () => {
    // Pressing B ne peut lire ni le client, ni la commande, ni le QR code de Pressing A
    const leakCust = await api('GET', `/api/pressing/customers/${custA1.id}`, { scUser: 'owner_b' });
    assert.equal(leakCust.status, 404);

    const leakOrder = await api('GET', `/api/pressing/orders/${orderA1.id}`, { scUser: 'owner_b' });
    assert.equal(leakOrder.status, 404);

    const leakQr = await api('GET', `/api/pressing/qr/scan/${custA1.qr_token}`, { scUser: 'owner_b' });
    assert.equal(leakQr.status, 404);

    const leakPay = await api('POST', '/api/pressing/payments', {
      scUser: 'owner_b',
      body: { order_id: orderA1.id, amount_xof: 500, method: 'cash' },
    });
    assert.equal(leakPay.status, 404);

    // Client A2 ne peut JAMAIS lire la commande de Client A1
    const clientLeak = await api('GET', `/api/pressing/client/orders/${orderA1.id}`, { clientToken: custA2Token });
    assert.equal(clientLeak.status, 404);

    // Client A1 lit bien sa propre commande
    const clientOwn = await api('GET', `/api/pressing/client/orders/${orderA1.id}`, { clientToken: custA1Token });
    assert.equal(clientOwn.status, 200);
    assert.equal(clientOwn.data.order.order_ref, orderA1.order_ref);
  });

  await t.test('7. Paiement idempotent, dette hors recettes encaissées, caisse espèces vs numérique', async () => {
    // Ouvrir caisse avec fond de 10 000 FCFA
    const openCash = await api('POST', '/api/pressing/cash-sessions', {
      scUser: 'owner_a',
      body: { opening_float_xof: 10000 },
    });
    assert.equal(openCash.status, 201);
    const cashId = openCash.data.session.id;

    // Encaisser 800 FCFA en espèces avec clé d'idempotence (puis rejouer 2x)
    const pay1 = await api('POST', '/api/pressing/payments', {
      scUser: 'owner_a',
      body: { order_id: orderA1.id, amount_xof: 800, method: 'cash', idempotency_key: 'idem_pay_1' },
    });
    assert.equal(pay1.status, 201);
    assert.equal(pay1.data.order.balance_xof, 1000);

    const payReplay = await api('POST', '/api/pressing/payments', {
      scUser: 'owner_a',
      body: { order_id: orderA1.id, amount_xof: 800, method: 'cash', idempotency_key: 'idem_pay_1' },
    });
    assert.equal(payReplay.status, 200);
    assert.equal(payReplay.data.idempotent_replay, true);
    assert.equal(payReplay.data.order.balance_xof, 1000); // pas de double débit!

    // Vérifier rapport : CA = 2800, encaissé = 1800, créances = 1000 (dette jamais comptée en recette!)
    const rep = await api('GET', '/api/pressing/reports?period=30d', { scUser: 'owner_a' });
    assert.equal(rep.status, 200);
    assert.equal(rep.data.summary.pressing_billed_xof, 2800);
    assert.equal(rep.data.summary.pressing_collected_xof, 1800);
    assert.equal(rep.data.summary.receivables_xof, 1000);

    // Clôturer la caisse avec 10 500 comptés -> théorique = 10 000 + 800 = 10 800 -> écart = -300
    const closeCash = await api('POST', `/api/pressing/cash-sessions/${cashId}/close`, {
      scUser: 'owner_a',
      body: { counted_cash_xof: 10500, discrepancy_note: 'Monnaie rendue' },
    });
    assert.equal(closeCash.status, 200);
    assert.equal(closeCash.data.session.theoretical_cash_xof, 10800);
    assert.equal(closeCash.data.session.discrepancy_xof, -300);
  });

  await t.test('8. Contrôle qualité -> Prêt -> Retrait partiel puis complet', async () => {
    const qc = await api('POST', `/api/pressing/orders/${orderA1.id}/quality-check`, {
      scUser: 'owner_a',
      body: { mark_ready: true },
    });
    assert.equal(qc.status, 201);

    const det = await api('GET', `/api/pressing/orders/${orderA1.id}`, { scUser: 'owner_a' });
    assert.equal(det.data.order.status, 'ready');
    const itemId = det.data.items[0].id;

    // Retrait partiel : 2 sur 4 chemises -> statut partially_picked_up
    const p1 = await api('POST', `/api/pressing/orders/${orderA1.id}/pickup`, {
      scUser: 'owner_a',
      body: { items: [{ item_id: itemId, qty: 2 }] },
    });
    assert.equal(p1.status, 200);
    assert.equal(p1.data.all_picked_up, false);
    assert.equal(p1.data.order.status, 'partially_picked_up');

    // Retrait des 2 dernières + paiement du solde restant (1000 FCFA) -> statut picked_up & soldé
    const p2 = await api('POST', `/api/pressing/orders/${orderA1.id}/pickup`, {
      scUser: 'owner_a',
      body: { items: [{ item_id: itemId, qty: 2 }], payment_amount_xof: 1000, payment_method: 'wave' },
    });
    assert.equal(p2.status, 200);
    assert.equal(p2.data.all_picked_up, true);
    assert.equal(p2.data.order.status, 'picked_up');
    assert.equal(p2.data.order.balance_xof, 0);
  });

  await t.test('9. Boutique POS : stock décrémenté atomiquement & revenus séparés du pressing', async () => {
    const prod = await api('POST', '/api/pressing/products', {
      scUser: 'owner_a',
      body: {
        name: 'Parfum linge premium',
        item_kind: 'boutique',
        purchase_price_xof: 1500,
        sale_price_xof: 3500,
        stock_qty: 5,
        alert_threshold: 2,
      },
    });
    assert.equal(prod.status, 201);
    const pid = prod.data.product.id;

    // Vendre 3 unités -> stock doit tomber à 2 et boutique_collected = 10 500
    const sale = await api('POST', '/api/pressing/shop-sales', {
      scUser: 'owner_a',
      body: { items: [{ product_id: pid, quantity: 3 }], payment_method: 'cash' },
    });
    assert.equal(sale.status, 201);
    assert.equal(sale.data.sale.total_xof, 10500);

    // Tentative de vendre 3 autres (reste seulement 2!) -> rejet 400
    const over = await api('POST', '/api/pressing/shop-sales', {
      scUser: 'owner_a',
      body: { items: [{ product_id: pid, quantity: 3 }], payment_method: 'cash' },
    });
    assert.equal(over.status, 400);

    // Rapport financier sépare Pressing (2800) et Boutique (10500)
    const rep = await api('GET', '/api/pressing/reports?period=30d', { scUser: 'owner_a' });
    assert.equal(rep.data.summary.pressing_collected_xof, 2800);
    assert.equal(rep.data.summary.boutique_collected_xof, 10500);
    assert.equal(rep.data.summary.boutique_cogs_xof, 4500);
  });

  await t.test('10. RBAC Employés strict : opérateur bloqué sur finances, livreur isolé sur ses courses', async () => {
    const eTech = await api('POST', '/api/pressing/employees', {
      scUser: 'owner_a',
      body: { first_name: 'Moussa', role: 'technician', login_identifier: 'moussa', password: 'Password123' },
    });
    assert.equal(eTech.status, 201);

    const eDrv = await api('POST', '/api/pressing/employees', {
      scUser: 'owner_a',
      body: { first_name: 'Paul', role: 'driver', login_identifier: 'paul', password: 'Password123' },
    });
    assert.equal(eDrv.status, 201);
    driverEmpId = eDrv.data.employee.id;

    const lTech = await api('POST', '/api/pressing/public/lava-cocody/staff-login', {
      body: { identifier: 'moussa', password: 'Password123' },
    });
    assert.equal(lTech.status, 200);
    techToken = lTech.data.token;

    const lDrv = await api('POST', '/api/pressing/public/lava-cocody/staff-login', {
      body: { identifier: 'paul', password: 'Password123' },
    });
    assert.equal(lDrv.status, 200);
    driverToken = lDrv.data.token;

    // Opérateur bloqué sur rapports financiers & paramètres (403)
    const techFin = await api('GET', '/api/pressing/reports?period=30d', { staffToken: techToken });
    assert.equal(techFin.status, 403);
    const techSet = await api('PUT', '/api/pressing/tenant', { staffToken: techToken, body: { name: 'Hack' } });
    assert.equal(techSet.status, 403);

    // Créer 2 livraisons : 1 pour Paul, 1 non assignée -> Paul ne voit QUE la sienne!
    await api('POST', '/api/pressing/deliveries', {
      scUser: 'owner_a',
      body: { order_id: orderA1.id, address: 'Cocody Angré', phone: '0701020304', driver_employee_id: driverEmpId },
    });
    await api('POST', '/api/pressing/deliveries', {
      scUser: 'owner_a',
      body: { order_id: orderA1.id, address: 'Marcory Zone 4', phone: '0701020304' },
    });

    const drvList = await api('GET', '/api/pressing/deliveries', { staffToken: driverToken });
    assert.equal(drvList.status, 200);
    assert.equal(drvList.data.deliveries.length, 1);
    assert.equal(drvList.data.deliveries[0].address, 'Cocody Angré');
  });

  await t.test('11. Stockage facturé StudyCloud propriétaire + Super-Admin vue globale', async () => {
    const usage = await computeLavaPressingStorageForOwner(db, 'owner_a');
    assert.ok(usage.d1Bytes > 0);
    assert.ok(usage.rowsCount >= 5);

    const saDenied = await api('GET', '/api/pressing/superadmin/overview', { scUser: 'owner_a' });
    assert.equal(saDenied.status, 403);

    const saOk = await api('GET', '/api/pressing/superadmin/overview', { superAdmin: true });
    assert.equal(saOk.status, 200);
    assert.equal(saOk.data.stats.total_tenants, 2);
  });
});
