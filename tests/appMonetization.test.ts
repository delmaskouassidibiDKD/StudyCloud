import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  checkUserAppAccess,
  computePaystackHmacSha512Hex,
  ensurePaystackBillingTables,
  handlePaystackBillingRoutes,
} from '../worker/src/paystackBilling';

function createMockD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF;');

  const wrap = (sql: string, params: any[] = []) => ({
    bind(...values: any[]) {
      return wrap(sql, values);
    },
    async first<T = any>() {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...params);
      return (row === undefined ? null : row) as T | null;
    },
    async all<T = any>() {
      const stmt = sqlite.prepare(sql);
      const results = stmt.all(...params) as T[];
      return { success: true, meta: {}, results };
    },
    async run() {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...params);
      return {
        success: true,
        meta: { changes: Number(info.changes || 0), last_row_id: info.lastInsertRowid },
      };
    },
  });

  return {
    sqlite,
    db: {
      prepare(sql: string) {
        return wrap(sql);
      },
    },
  };
}

function createMonetizationHarness() {
  const { db, sqlite } = createMockD1();
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT,
      email TEXT,
      phone TEXT,
      role TEXT DEFAULT 'user'
    );
    INSERT INTO users (id, name, email, phone, role) VALUES
      ('user-admin', 'Admin StudyCloud', 'admin@studycloud.ci', '+22507000000', 'admin'),
      ('user-owner', 'Alice Dirigeante', 'owner@acme.ci', '+22507000001', 'user'),
      ('user-member', 'Bob Employé', 'bob@acme.ci', '+22505000002', 'user'),
      ('user-solo', 'Claire Indépendante', 'claire@studycloud.ci', '+22501000003', 'user');

    -- Dynamic Applications IA table to verify live catalog sync
    CREATE TABLE ai_apps (
      id TEXT PRIMARY KEY,
      slug TEXT,
      name TEXT,
      description TEXT,
      icon TEXT,
      category TEXT,
      is_active INTEGER DEFAULT 1
    );
    INSERT INTO ai_apps (id, slug, name, description, icon, category, is_active) VALUES
      ('ai-1', 'ai_cv_builder', 'CV Builder IA', 'Créateur de CV intelligent', '📄', 'Applications IA', 1);

    -- Axio / StudyHR org + membership tables to verify organization-scoped billing inheritance
    CREATE TABLE shr_organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_user_id TEXT NOT NULL
    );
    CREATE TABLE shr_memberships (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'employee',
      status TEXT NOT NULL DEFAULT 'active'
    );
    INSERT INTO shr_organizations (id, name, owner_user_id) VALUES
      ('org-acme', 'ACME Industries CI', 'user-owner');
    INSERT INTO shr_memberships (id, tenant_id, user_id, role, status) VALUES
      ('mem-1', 'org-acme', 'user-owner', 'owner', 'active'),
      ('mem-2', 'org-acme', 'user-member', 'employee', 'active');
  `);

  const secretKey = 'sk_test_app_monetization_secret_001';
  const adminSecret = 'admin_secret_app_monetization_999';
  const rawEnv = {
    STUDYCLOUD_PAYSTACK_SECRET_KEY: secretKey,
    ADMIN_API_SECRET: adminSecret,
    ADMIN_EMAILS: 'admin@studycloud.ci',
  };

  const jsonResponse = (data: any, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  const errorResponse = (message: string, status = 400) =>
    jsonResponse({ success: false, error: message }, status);

  const getAuthUser = async (req: Request) => {
    const auth = req.headers.get('Authorization') || '';
    if (auth === 'Bearer token-admin') return { userId: 'user-admin', email: 'admin@studycloud.ci' };
    if (auth === 'Bearer token-owner') return { userId: 'user-owner', email: 'owner@acme.ci' };
    if (auth === 'Bearer token-member') return { userId: 'user-member', email: 'bob@acme.ci' };
    if (auth === 'Bearer token-solo') return { userId: 'user-solo', email: 'claire@studycloud.ci' };
    return null;
  };

  const callApi = async (
    pathWithQuery: string,
    opts: { method?: string; token?: string; body?: any; rawBody?: string; headers?: Record<string, string> } = {}
  ) => {
    const method = opts.method || 'GET';
    const url = new URL(`https://api-worker.dkd-technologies.com${pathWithQuery}`);
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    let bodyInit: string | undefined;
    if (opts.rawBody !== undefined) {
      bodyInit = opts.rawBody;
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    } else if (opts.body !== undefined) {
      bodyInit = JSON.stringify(opts.body);
      headers['Content-Type'] = 'application/json';
    }
    const req = new Request(url.toString(), { method, headers, body: bodyInit });
    const res = await handlePaystackBillingRoutes(req, url, url.pathname, method, {
      db,
      rawEnv,
      jsonResponse,
      errorResponse,
      getAuthUser,
      getPublicBaseUrl: () => 'https://api-worker.dkd-technologies.com',
      fetchFn: (async (input: any) => {
        const u = String(input);
        if (u.includes('/transaction/initialize')) {
          return new Response(
            JSON.stringify({
              status: true,
              data: {
                authorization_url: 'https://checkout.paystack.com/test-app-pay',
                access_code: 'ac_test_app_pay',
                reference: 'sc_ref_mock',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ status: true, data: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });
    assert.ok(res, `Expected route ${method} ${pathWithQuery} to be handled`);
    const data = await res.json();
    return { status: res.status, data };
  };

  return { db, sqlite, secretKey, adminSecret, callApi };
}

test('1. Unified catalog seeds core apps + syncs dynamic Applications IA & enforces admin RBAC', async () => {
  const { callApi, adminSecret } = createMonetizationHarness();

  // Regular user MUST be denied admin endpoints
  const unauthCheck = await callApi('/api/admin/billing/monetized-apps/check-auth', {
    token: 'token-solo',
  });
  assert.equal(unauthCheck.status, 200);
  assert.equal(unauthCheck.data.authorized, false);

  const deniedList = await callApi('/api/admin/billing/monetized-apps', {
    token: 'token-solo',
  });
  assert.equal(deniedList.status, 401);

  // Admin session (role='admin') succeeds
  const adminCheck = await callApi('/api/admin/billing/monetized-apps/check-auth', {
    token: 'token-admin',
  });
  assert.equal(adminCheck.status, 200);
  assert.equal(adminCheck.data.authorized, true);

  const listRes = await callApi('/api/admin/billing/monetized-apps', {
    token: 'token-admin',
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.success, true);

  const keys = listRes.data.apps.map((a: any) => a.app_key);
  assert.ok(keys.includes('moyennes'), 'Core app moyennes seeded');
  assert.ok(keys.includes('maintpro'), 'Core app maintpro seeded');
  assert.ok(keys.includes('axio'), 'Core app axio seeded');
  assert.ok(keys.includes('drive_pro'), 'Core app drive_pro seeded');
  assert.ok(keys.includes('ai_cv_builder'), 'Dynamic AI app from ai_apps synced');

  // X-Admin-Key header also works
  const keyAuthRes = await callApi('/api/admin/billing/monetized-apps', {
    headers: { 'X-Admin-Key': adminSecret },
  });
  assert.equal(keyAuthRes.status, 200);
});

test('2. Admin CRUD: register new app, toggle Paid, set trial days, create fixed & recurring cards + paid feature pack', async () => {
  const { callApi } = createMonetizationHarness();

  // Register a brand new future app
  const createApp = await callApi('/api/admin/billing/monetized-apps', {
    method: 'POST',
    token: 'token-admin',
    body: {
      app_key: 'compta_pro',
      name: 'ComptaPro',
      description: 'Gestion comptable et devis',
      icon: '🧾',
      is_paid: true,
      trial_days: 7,
      billing_scope: 'user',
    },
  });
  assert.equal(createApp.status, 201);
  assert.equal(createApp.data.app.app_key, 'compta_pro');
  assert.equal(createApp.data.app.is_paid, 1);
  assert.equal(createApp.data.app.trial_days, 7);

  // Add 1) Monthly Subscription Card
  const monthlyPlan = await callApi('/api/admin/billing/monetized-apps/compta_pro/plans', {
    method: 'POST',
    token: 'token-admin',
    body: {
      name: 'ComptaPro Mensuel',
      price: 5000,
      primary_currency: 'XOF',
      pricing_model: 'subscription',
      billing_mode: 'manual',
      duration_days: 30,
      target_scope: 'app_full',
      badge: 'Populaire',
      features: ['Factures illimitées', 'Export PDF'],
    },
  });
  assert.equal(monthlyPlan.status, 201);
  assert.equal(monthlyPlan.data.plan.pricing_model, 'subscription');

  // Add 2) Fixed One-Time Lifetime Card
  const lifetimePlan = await callApi('/api/admin/billing/monetized-apps/compta_pro/plans', {
    method: 'POST',
    token: 'token-admin',
    body: {
      name: 'Licence À Vie',
      price: 45000,
      primary_currency: 'XOF',
      pricing_model: 'one_time',
      billing_mode: 'infinite',
      target_scope: 'app_full',
      features: ['Paiement unique', 'Accès permanent'],
    },
  });
  assert.equal(lifetimePlan.status, 201);
  assert.equal(lifetimePlan.data.plan.billing_mode, 'infinite');

  // Add 3) Granular paid in-app feature + Feature Add-On Card
  const featRes = await callApi('/api/admin/billing/monetized-apps/compta_pro/features', {
    method: 'POST',
    token: 'token-admin',
    body: {
      feature_key: 'export_syscohada',
      name: 'Export SYSCOHADA Automatique',
      description: 'Export comptable normé OHADA',
      access_mode: 'paid_addon',
    },
  });
  assert.equal(featRes.status, 200);

  const featureCard = await callApi('/api/admin/billing/monetized-apps/compta_pro/plans', {
    method: 'POST',
    token: 'token-admin',
    body: {
      name: 'Module SYSCOHADA',
      price: 3000,
      primary_currency: 'XOF',
      pricing_model: 'one_time',
      billing_mode: 'infinite',
      target_scope: 'feature_pack',
      included_feature_keys: ['export_syscohada'],
    },
  });
  assert.equal(featureCard.status, 201);
  assert.equal(featureCard.data.plan.target_scope, 'feature_pack');

  // Solo user is blocked on compta_pro and can start a 7-day trial
  const accessBefore = await callApi('/api/apps/access/compta_pro', {
    token: 'token-solo',
  });
  assert.equal(accessBefore.status, 200);
  assert.equal(accessBefore.data.allowed, false);
  assert.equal(accessBefore.data.canStartTrial, true);
  assert.equal(accessBefore.data.appPlans.length, 2);
  assert.equal(accessBefore.data.featurePlans.length, 1);

  // Start free trial once -> allowed
  const trialRes = await callApi('/api/apps/access/compta_pro/start-trial', {
    method: 'POST',
    token: 'token-solo',
    body: {},
  });
  assert.equal(trialRes.status, 200);
  assert.equal(trialRes.data.allowed, true);
  assert.equal(trialRes.data.status, 'trial');

  // Even while app is in trial, paid_addon feature export_syscohada is still locked!
  const featAccessBefore = await callApi('/api/apps/access/compta_pro/features/export_syscohada', {
    token: 'token-solo',
  });
  assert.equal(featAccessBefore.status, 200);
  assert.equal(featAccessBefore.data.allowed, false);
  assert.equal(featAccessBefore.data.plans.length, 1);
});

test('3. Paystack webhook fulfills feature_pack WITHOUT clobbering app entitlement & exposes in my-subscriptions', async () => {
  const { callApi, secretKey } = createMonetizationHarness();

  // Configure maintpro as paid + add an app plan and a feature pack plan
  await callApi('/api/admin/billing/monetized-apps/maintpro', {
    method: 'PUT',
    token: 'token-admin',
    body: { is_paid: true, trial_days: 0, billing_scope: 'user' },
  });

  const appPlanRes = await callApi('/api/admin/billing/monetized-apps/maintpro/plans', {
    method: 'POST',
    token: 'token-admin',
    body: {
      name: 'MaintPro Licence Fixe',
      price: 25000,
      primary_currency: 'XOF',
      pricing_model: 'one_time',
      billing_mode: 'infinite',
      target_scope: 'app_full',
    },
  });
  const appPlanId = appPlanRes.data.plan.id;

  await callApi('/api/admin/billing/monetized-apps/maintpro/features', {
    method: 'POST',
    token: 'token-admin',
    body: {
      feature_key: 'ai_diagnostic',
      name: 'Diagnostic IA Prédictif',
      access_mode: 'paid_addon',
    },
  });

  const featPlanRes = await callApi('/api/admin/billing/monetized-apps/maintpro/plans', {
    method: 'POST',
    token: 'token-admin',
    body: {
      name: 'Option Diagnostic IA',
      price: 4000,
      primary_currency: 'XOF',
      pricing_model: 'one_time',
      billing_mode: 'infinite',
      target_scope: 'feature_pack',
      included_feature_keys: ['ai_diagnostic'],
    },
  });
  const featPlanId = featPlanRes.data.plan.id;

  // Step A: User initializes & pays for MaintPro Licence Fixe (server computes amount, ignores client forgery)
  const initApp = await callApi('/api/payments/paystack/initialize', {
    method: 'POST',
    token: 'token-solo',
    body: {
      productType: 'app',
      productId: appPlanId,
      appKey: 'maintpro',
      amount: 1, // Attempted client tamper — must be ignored by server!
    },
  });
  assert.equal(initApp.status, 200);
  assert.equal(Number(initApp.data.amount ?? initApp.data.amountFcfa ?? initApp.data.amountMajor), 25000);

  const appWebhookBody = JSON.stringify({
    event: 'charge.success',
    data: {
      reference: initApp.data.reference,
      status: 'success',
      amount: 25000 * 100,
      currency: 'XOF',
      channel: 'mobile_money',
    },
  });
  const appSig = await computePaystackHmacSha512Hex(secretKey, appWebhookBody);
  const whApp = await callApi('/api/payments/paystack/webhook', {
    method: 'POST',
    rawBody: appWebhookBody,
    headers: { 'x-paystack-signature': appSig },
  });
  assert.equal(whApp.status, 200);

  // Verify app access is active permanent, while ai_diagnostic is still locked
  const afterAppPay = await callApi('/api/apps/access/maintpro', { token: 'token-solo' });
  assert.equal(afterAppPay.data.allowed, true);
  assert.equal(afterAppPay.data.status, 'active');

  const featBefore = await callApi('/api/apps/access/maintpro/features/ai_diagnostic', {
    token: 'token-solo',
  });
  assert.equal(featBefore.data.allowed, false);

  // Step B: User pays for Option Diagnostic IA (feature_pack)
  const initFeat = await callApi('/api/payments/paystack/initialize', {
    method: 'POST',
    token: 'token-solo',
    body: {
      productType: 'app',
      productId: featPlanId,
      appKey: 'maintpro',
    },
  });
  assert.equal(initFeat.status, 200);
  assert.equal(Number(initFeat.data.amount ?? initFeat.data.amountFcfa ?? initFeat.data.amountMajor), 4000);

  const featWebhookBody = JSON.stringify({
    event: 'charge.success',
    data: {
      reference: initFeat.data.reference,
      status: 'success',
      amount: 4000 * 100,
      currency: 'XOF',
      channel: 'card',
    },
  });
  const featSig = await computePaystackHmacSha512Hex(secretKey, featWebhookBody);
  const whFeat = await callApi('/api/payments/paystack/webhook', {
    method: 'POST',
    rawBody: featWebhookBody,
    headers: { 'x-paystack-signature': featSig },
  });
  assert.equal(whFeat.status, 200);

  // Verify BOTH app access AND ai_diagnostic are unlocked
  const featAfter = await callApi('/api/apps/access/maintpro/features/ai_diagnostic', {
    token: 'token-solo',
  });
  assert.equal(featAfter.data.allowed, true);
  assert.equal(featAfter.data.status, 'active');

  // Verify my-subscriptions shows subscriptions AND featureEntitlements
  const mySubs = await callApi('/api/billing/my-subscriptions', { token: 'token-solo' });
  assert.equal(mySubs.status, 200);
  assert.ok(mySubs.data.subscriptions.length >= 2);
  assert.equal(mySubs.data.featureEntitlements.length, 1);
  assert.equal(mySubs.data.featureEntitlements[0].feature_key, 'ai_diagnostic');
  assert.equal(mySubs.data.featureEntitlements[0].is_permanent, 1);
});

test('4. Organization billing scope (Axio): Creator payment unlocks entire team & expiration blocks while preserving data', async () => {
  const { db, callApi, secretKey } = createMonetizationHarness();
  await ensurePaystackBillingTables(db);

  // Configure Axio as Paid + Organization billing scope
  await callApi('/api/admin/billing/monetized-apps/axio', {
    method: 'PUT',
    token: 'token-admin',
    body: { is_paid: true, trial_days: 0, billing_scope: 'organization' },
  });

  const orgPlanRes = await callApi('/api/admin/billing/monetized-apps/axio/plans', {
    method: 'POST',
    token: 'token-admin',
    body: {
      name: 'Axio Entreprise Mensuel',
      price: 15000,
      primary_currency: 'XOF',
      pricing_model: 'subscription',
      billing_mode: 'manual',
      duration_days: 30,
      target_scope: 'app_full',
    },
  });
  const orgPlanId = orgPlanRes.data.plan.id;

  // Before owner pays: employee Bob is blocked with organizationBillingRequired = true
  const memberBefore = await callApi('/api/apps/access/axio?orgId=org-acme', {
    token: 'token-member',
  });
  assert.equal(memberBefore.status, 200);
  assert.equal(memberBefore.data.allowed, false);
  assert.equal(memberBefore.data.organizationBillingRequired, true);
  assert.equal(memberBefore.data.organizationName, 'ACME Industries CI');

  // Owner Alice pays for Axio Entreprise
  const initOwner = await callApi('/api/payments/paystack/initialize', {
    method: 'POST',
    token: 'token-owner',
    body: { productType: 'app', productId: orgPlanId, appKey: 'axio' },
  });
  assert.equal(initOwner.status, 200);
  const ownerWh = JSON.stringify({
    event: 'charge.success',
    data: {
      reference: initOwner.data.reference,
      status: 'success',
      amount: 15000 * 100,
      currency: 'XOF',
    },
  });
  const ownerSig = await computePaystackHmacSha512Hex(secretKey, ownerWh);
  await callApi('/api/payments/paystack/webhook', {
    method: 'POST',
    rawBody: ownerWh,
    headers: { 'x-paystack-signature': ownerSig },
  });

  // Now employee Bob automatically inherits active access via ACME Industries CI!
  const memberAfter = await callApi('/api/apps/access/axio?orgId=org-acme', {
    token: 'token-member',
  });
  assert.equal(memberAfter.data.allowed, true);
  assert.equal(memberAfter.data.coveredByOrganization, true);
  assert.equal(memberAfter.data.organizationName, 'ACME Industries CI');

  // Employee's my-subscriptions lists Axio under teamCoveredApps
  const memberSubs = await callApi('/api/billing/my-subscriptions', { token: 'token-member' });
  assert.equal(memberSubs.status, 200);
  assert.equal(memberSubs.data.teamCoveredApps.length, 1);
  assert.equal(memberSubs.data.teamCoveredApps[0].app_key, 'axio');

  // Simulate expiration 45 days later -> both Owner and Member are blocked cleanly, zero data deleted!
  const futureNowMs = Date.now() + 45 * 86_400_000;
  const expiredOwner = await checkUserAppAccess(db, 'user-owner', 'axio', futureNowMs, 'org-acme');
  assert.equal(expiredOwner.allowed, false);
  assert.equal(expiredOwner.status, 'expired');

  const expiredMember = await checkUserAppAccess(db, 'user-member', 'axio', futureNowMs, 'org-acme');
  assert.equal(expiredMember.allowed, false);

  // Confirm organization & membership data remain 100% intact in DB
  const orgStillExists = await db
    .prepare(`SELECT id, name FROM shr_organizations WHERE id = 'org-acme'`)
    .first<any>();
  assert.equal(orgStillExists?.name, 'ACME Industries CI');
});
