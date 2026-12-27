/**
 * LOT 3 — Regression & Security Test Suite
 * Verifies:
 *  1. Admin Dashboard (`worker-tableaux-de-bord`) strict auth gate before GET /, sc_dash_csrf, and all /api/* routes
 *  2. Migration of all frontend & cross-worker calls off `worker-tableaux-de-bord` onto `studycloud-worker`
 *  3. Server-side `checkUserAppAccess` / `checkWorkshopAppAccess` / `checkSandboxAppAccess` guards for `drive_pro`, `clipchat`, `red_robot`, `studyspace`
 *  4. Subscription client preservation of `featureEntitlements` & `teamCoveredApps` in `paystackBillingApi.ts`
 *  5. Fixed Apps Revenue SQL columns (`paid_amount`, `product_type`, `app_key`, `product_id`) in `WORKER_TABLEAU_DE_BORD.js`
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkWorkshopAppAccess,
  buildWorkshopAppPaymentRequiredResponse,
} from '../cloudflare-os/packages/workshop-backend/src/billing/appAccessGuard';
import { checkSandboxAppAccess } from '../dkd-studio-sandbox/src/appAccessGuard';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockMonetizationDb(seed: {
  apps: Record<string, any>;
  entitlements: Record<string, any>;
  orgOwners?: Record<string, string>;
}) {
  return {
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...args: any[]) {
          return {
            async first() {
              if (/FROM monetized_apps WHERE app_key = \?/i.test(normalized)) {
                return seed.apps[String(args[0])] || null;
              }
              if (/FROM user_app_entitlements WHERE user_id = \? AND app_key = \?/i.test(normalized)) {
                return seed.entitlements[`${args[0]}:${args[1]}`] || null;
              }
              if (/FROM studyhr_members/i.test(normalized) || /FROM maintpro_members/i.test(normalized) || /FROM teacher_school_members/i.test(normalized)) {
                const owner = seed.orgOwners?.[String(args[0])];
                return owner ? { owner_user_id: owner } : null;
              }
              return null;
            },
            async all() {
              return { results: [] };
            },
            async run() {
              return { success: true, meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
}

function createMockAdminAuthDb() {
  const rateLimits = new Map<string, { fail_count: number; locked_until_ms: number }>();
  const creds = new Map<string, { id: string; email: string; password_hash: string }>();
  return {
    prepare(sql: string) {
      const q = sql.replace(/\s+/g, ' ').trim();
      const exec = (args: any[]) => ({
        async first() {
          if (/SELECT fail_count, locked_until_ms FROM admin_auth_rate_limits/i.test(q)) {
            return rateLimits.get(String(args[0])) || null;
          }
          if (/SELECT id FROM admin_dashboard_credentials/i.test(q)) {
            return creds.get('primary') ? { id: 'primary' } : null;
          }
          if (/SELECT email, password_hash FROM admin_dashboard_credentials/i.test(q)) {
            return creds.get('primary') || null;
          }
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          if (/INSERT INTO admin_auth_rate_limits/i.test(q)) {
            rateLimits.set(String(args[0]), {
              fail_count: Number(args[1] || 0),
              locked_until_ms: Number(args[2] || 0),
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (/DELETE FROM admin_auth_rate_limits/i.test(q)) {
            rateLimits.delete(String(args[0]));
            return { success: true, meta: { changes: 1 } };
          }
          if (/INSERT INTO admin_dashboard_credentials/i.test(q)) {
            creds.set('primary', { id: 'primary', email: String(args[0]), password_hash: String(args[1]) });
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      });
      return {
        bind: (...args: any[]) => exec(args),
        ...exec([]),
      };
    },
  };
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  };

  console.log('=== LOT 3 Security, Admin Lockdown & Entitlements Tests ===');

  // -------------------------------------------------------------------------
  // 1. Admin Dashboard Runtime Tests (dynamically importing WORKER_TABLEAU_DE_BORD.js)
  // -------------------------------------------------------------------------
  const dashMod: any = await import('../worker/WORKER_TABLEAU_DE_BORD.js');
  const dashWorker = dashMod.default;
  const ADMIN_SECRET = 'test-super-secret-admin-master-key-9876543210';
  const ORIGIN = 'https://worker-tableaux-de-bord.delmaskouassidibi.workers.dev';

  await test('GET / sans authentification renvoie 401 Login Gate sans données ni cookie sc_dash_csrf', async () => {
    const db = createMockAdminAuthDb();
    const res = await dashWorker.fetch(new Request(`${ORIGIN}/`, { method: 'GET' }), {
      ADMIN_API_SECRET: ADMIN_SECRET,
      DB: db,
    });
    assert.equal(res.status, 401);
    const setCookie = res.headers.get('Set-Cookie') || '';
    assert.equal(setCookie.includes('sc_dash_csrf'), false, 'MUST NOT mint sc_dash_csrf before admin auth');
    assert.equal(setCookie.includes('sc_dash_session'), false, 'MUST NOT mint sc_dash_session before admin auth');
    const html = await res.text();
    assert.ok(html.includes('Authentification administrateur obligatoire'), 'Should render Login Gate');
    assert.equal(html.includes('renderGlobalD1Tables'), false, 'MUST NOT render full admin dashboard HTML');
  });

  await test('GET /api/dashboard-version avec en-têtes same-origin forgés renvoie 401 et aucun cookie', async () => {
    const db = createMockAdminAuthDb();
    const res = await dashWorker.fetch(
      new Request(`${ORIGIN}/api/dashboard-version`, {
        method: 'GET',
        headers: { 'Sec-Fetch-Site': 'same-origin', Referer: `${ORIGIN}/` },
      }),
      { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
    );
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('Set-Cookie'), null);
  });

  await test('Routes admin & proxy X-Admin-Key bloquées (401) sans sc_dash_session même avec same-origin', async () => {
    const db = createMockAdminAuthDb();
    for (const ep of [
      '/api/overview',
      '/api/ai/admin/user/credits',
      '/api/admin/billing/subscriptions',
      '/api/admin/monetized-apps',
      '/api/ai/user/credits',
      '/api/company-profile',
    ]) {
      const res = await dashWorker.fetch(
        new Request(`${ORIGIN}${ep}`, {
          method: ep.includes('credits') && ep.includes('admin') ? 'POST' : 'GET',
          headers: {
            Origin: ORIGIN,
            'Sec-Fetch-Site': 'same-origin',
            Referer: `${ORIGIN}/`,
          },
        }),
        { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
      );
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${ep}, got ${res.status}`);
    }
  });

  await test('Login admin (Clé Maître) émet sc_dash_session + sc_dash_csrf et débloque les appels, puis logout nettoie', async () => {
    const db = createMockAdminAuthDb();
    const loginRes = await dashWorker.fetch(
      new Request(`${ORIGIN}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          Referer: `${ORIGIN}/`,
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({ adminKey: ADMIN_SECRET }),
      }),
      { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
    );
    assert.equal(loginRes.status, 200);
    const allCookies = (loginRes.headers as any).getSetCookie
      ? (loginRes.headers as any).getSetCookie()
      : [loginRes.headers.get('Set-Cookie') || ''];
    const joined = allCookies.join(' ; ');
    assert.ok(joined.includes('sc_dash_session='), 'Should set sc_dash_session cookie');
    assert.ok(joined.includes('sc_dash_csrf='), 'Should set sc_dash_csrf cookie');
    assert.ok(joined.includes('HttpOnly') && joined.includes('SameSite=Strict'), 'Cookies must be HttpOnly + SameSite=Strict');

    const cookieHeader = allCookies
      .map((c: string) => c.split(';')[0])
      .filter(Boolean)
      .join('; ');

    // Now GET /api/dashboard-version with session cookie succeeds
    const verRes = await dashWorker.fetch(
      new Request(`${ORIGIN}/api/dashboard-version`, {
        method: 'GET',
        headers: { Cookie: cookieHeader, 'Sec-Fetch-Site': 'same-origin', Referer: `${ORIGIN}/` },
      }),
      { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
    );
    assert.equal(verRes.status, 200);

    // Set custom PBKDF2 admin credentials while authenticated
    const setCredRes = await dashWorker.fetch(
      new Request(`${ORIGIN}/api/admin/auth/set-credentials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          Referer: `${ORIGIN}/`,
        },
        body: JSON.stringify({ email: 'owner@dkd-technologies.com', password: 'SuperStrongAdminPassword#2026' }),
      }),
      { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
    );
    assert.equal(setCredRes.status, 200);

    // Login using email + PBKDF2 password succeeds
    const pwLoginRes = await dashWorker.fetch(
      new Request(`${ORIGIN}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          Referer: `${ORIGIN}/`,
          'CF-Connecting-IP': '203.0.113.11',
        },
        body: JSON.stringify({ email: 'owner@dkd-technologies.com', password: 'SuperStrongAdminPassword#2026' }),
      }),
      { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
    );
    assert.equal(pwLoginRes.status, 200);

    // Logout clears both cookies
    const logoutRes = await dashWorker.fetch(
      new Request(`${ORIGIN}/api/admin/auth/logout`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin' },
      }),
      { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
    );
    assert.equal(logoutRes.status, 200);
    const outCookies = ((logoutRes.headers as any).getSetCookie ? (logoutRes.headers as any).getSetCookie() : [logoutRes.headers.get('Set-Cookie') || '']).join(' ; ');
    assert.ok(outCookies.includes('sc_dash_session=;') && outCookies.includes('Max-Age=0'));
    assert.ok(outCookies.includes('sc_dash_csrf=;') && outCookies.includes('Max-Age=0'));
  });

  await test('Protection anti-force brute (5 échecs -> 429) sur POST /api/admin/auth/login', async () => {
    const db = createMockAdminAuthDb();
    for (let i = 0; i < 5; i++) {
      const r = await dashWorker.fetch(
        new Request(`${ORIGIN}/api/admin/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: ORIGIN,
            'Sec-Fetch-Site': 'same-origin',
            'CF-Connecting-IP': '198.51.100.77',
          },
          body: JSON.stringify({ adminKey: 'wrong-key-' + i }),
        }),
        { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
      );
      assert.equal(r.status, 401);
    }
    const locked = await dashWorker.fetch(
      new Request(`${ORIGIN}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'CF-Connecting-IP': '198.51.100.77',
        },
        body: JSON.stringify({ adminKey: ADMIN_SECRET }),
      }),
      { ADMIN_API_SECRET: ADMIN_SECRET, DB: db }
    );
    assert.equal(locked.status, 429);
  });

  // -------------------------------------------------------------------------
  // 2. Migration hors du domaine admin (zéro appel frontend/cross-worker vers worker-tableaux-de-bord)
  // -------------------------------------------------------------------------
  await test('Aucun appel frontend ou cross-worker ne pointe vers worker-tableaux-de-bord', () => {
    for (const rel of [
      'src/services/api.ts',
      'cloudflare-os/packages/workshop-backend/src/studioCoder.ts',
      'cloudflare-os/packages/workshop-backend/src/user.ts',
      'dkd-studio-sandbox/src/llmProvider.ts',
      'cloudflare-os/packages/workshop-frontend/src/routes/index.tsx',
    ]) {
      const content = read(rel);
      assert.equal(
        content.includes('worker-tableaux-de-bord'),
        false,
        `${rel} still references worker-tableaux-de-bord!`
      );
    }
    const mainWorker = read('worker/src/index.ts');
    assert.ok(mainWorker.includes("path === '/api/ai/user/purchases'"));
    assert.ok(mainWorker.includes("path === '/api/public/robot-rouge-config'"));
    assert.ok(mainWorker.includes("path === '/api/public/app-ai-config'"));
  });

  // -------------------------------------------------------------------------
  // 3. Gardes serveur sur les 4 applications payantes (drive_pro, clipchat, red_robot, studyspace)
  // -------------------------------------------------------------------------
  await test('checkWorkshopAppAccess & checkSandboxAppAccess appliquent exactement gratuit/actif/grâce/expiré/révoqué/org', async () => {
    const now = Date.UTC(2026, 11, 27, 12, 0, 0);
    const futureIso = new Date(now + 10 * 86400_000).toISOString();
    const past2dIso = new Date(now - 2 * 86400_000).toISOString();
    const past20dIso = new Date(now - 20 * 86400_000).toISOString();

    const db = createMockMonetizationDb({
      apps: {
        studyspace: { app_key: 'studyspace', name: 'StudySpace', is_paid: 1, grace_period_days: 5, billing_scope: 'user' },
        red_robot: { app_key: 'red_robot', name: 'DKD Studio', is_paid: 0, grace_period_days: 5, billing_scope: 'user' },
        axio: { app_key: 'axio', name: 'Axio', is_paid: 1, grace_period_days: 5, billing_scope: 'organization' },
      },
      entitlements: {
        'u-active:studyspace': { status: 'active', expires_at: futureIso },
        'u-grace:studyspace': { status: 'active', expires_at: past2dIso },
        'u-expired:studyspace': { status: 'active', expires_at: past20dIso },
        'u-revoked:studyspace': { status: 'revoked', expires_at: futureIso },
        'u-owner:axio': { status: 'active', access_type: 'infinite', expires_at: null },
      },
      orgOwners: {
        'u-member': 'u-owner',
      },
    });

    // Free app allowed
    const freeRes = await checkWorkshopAppAccess(db, 'u-none', 'red_robot', now);
    assert.equal(freeRes.allowed, true);
    assert.equal(freeRes.status, 'free');

    // Paid app: no entitlement -> blocked (402)
    const noneRes = await checkWorkshopAppAccess(db, 'u-none', 'studyspace', now);
    assert.equal(noneRes.allowed, false);
    assert.equal(noneRes.status, 'none');
    const resp402 = buildWorkshopAppPaymentRequiredResponse(noneRes, {});
    assert.equal(resp402.status, 402);

    // Active / Grace / Expired / Revoked
    assert.equal((await checkWorkshopAppAccess(db, 'u-active', 'studyspace', now)).allowed, true);
    const graceRes = await checkWorkshopAppAccess(db, 'u-grace', 'studyspace', now);
    assert.equal(graceRes.allowed, true);
    assert.equal(graceRes.status, 'grace');
    assert.equal((await checkWorkshopAppAccess(db, 'u-expired', 'studyspace', now)).allowed, false);
    const revRes = await checkWorkshopAppAccess(db, 'u-revoked', 'studyspace', now);
    assert.equal(revRes.allowed, false);
    assert.equal(revRes.status, 'revoked');

    // Org owner inheritance
    const orgMemberRes = await checkWorkshopAppAccess(db, 'u-member', 'axio', now);
    assert.equal(orgMemberRes.allowed, true);

    // Sandbox guard parity
    assert.equal((await checkSandboxAppAccess(db, 'u-none', 'studyspace', now)).allowed, false);
    assert.equal((await checkSandboxAppAccess(db, 'u-active', 'studyspace', now)).allowed, true);
    assert.equal((await checkSandboxAppAccess(db, 'u-none', 'red_robot', now)).allowed, true);
  });

  await test('Gardes checkUserAppAccess branchés dans drivePro, cliptokChat, dkdStudioRoutes, workshop-backend et dkd-studio-sandbox', () => {
    assert.ok(read('worker/src/drivePro.ts').includes("checkUserAppAccess(db, userId, 'drive_pro')"));
    assert.ok(read('worker/src/cliptokChat.ts').includes("checkUserAppAccess(db, userId, 'clipchat')"));
    assert.ok(read('worker/src/dkdStudioRoutes.ts').includes("checkUserAppAccess(db, userId, 'red_robot')"));
    const wb = read('cloudflare-os/packages/workshop-backend/src/server.ts');
    assert.ok(wb.includes('checkWorkshopAppAccess(studioDb, studioAuth.userId, "red_robot")'));
    assert.ok(wb.includes('checkWorkshopAppAccess(db, userId, "studyspace")'));
    assert.ok(wb.includes('checkWorkshopAppAccess(db, userId, targetMonetizedAppKey)'));
    const sb = read('dkd-studio-sandbox/src/index.ts');
    assert.ok(sb.includes('checkSandboxAppAccess(env.DB, auth.userId, "studyspace")'));
    assert.ok(sb.includes('checkSandboxAppAccess(env.DB, auth.userId, "red_robot")'));
  });

  // -------------------------------------------------------------------------
  // 4. Droits d'abonnement client & SQL CA Apps Dashboard
  // -------------------------------------------------------------------------
  await test('getMyActiveSubscriptions préserve featureEntitlements et teamCoveredApps', () => {
    const apiSrc = read('src/services/paystackBillingApi.ts');
    const idx = apiSrc.indexOf('export async function getMyActiveSubscriptions');
    assert.ok(idx > 0);
    const fnSlice = apiSrc.slice(idx, idx + 1200);
    assert.ok(fnSlice.includes('featureEntitlements: Array.isArray(json.featureEntitlements)'));
    assert.ok(fnSlice.includes('teamCoveredApps: Array.isArray(json.teamCoveredApps)'));
  });

  await test('SQL CA Apps du Dashboard utilise les vraies colonnes payment_transactions (paid_amount, product_type, app_key, product_id)', () => {
    const dashSrc = read('worker/WORKER_TABLEAU_DE_BORD.js');
    const idx = dashSrc.indexOf("path === '/api/admin/monetized-apps'");
    assert.ok(idx > 0);
    const slice = dashSrc.slice(idx, idx + 2200);
    assert.ok(slice.includes('COALESCE(paid_amount, 0)'), 'Must sum paid_amount / expected_amount');
    assert.ok(slice.includes('COALESCE(product_type,'), 'Must filter on product_type');
    assert.ok(slice.includes('COALESCE(product_id,'), 'Must filter on product_id');
    assert.equal(slice.includes('SUM(amount)'), false, 'Broken SUM(amount) must be gone');
    assert.equal(slice.includes('plan_type'), false, 'Broken plan_type must be gone');
    assert.equal(slice.includes('plan_id'), false, 'Broken plan_id must be gone');
  });

  console.log(`\nALL ${passed} LOT 3 TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
