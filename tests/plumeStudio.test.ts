/**
 * ============================================================================
 * PLUME STUDIO — SUITE E2E SÉCURITÉ, D1/R2 CLOUD, FACTURATION IA & STOCKAGE
 * ============================================================================
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  computePlumeStudioStorageForOwner,
  handlePlumeStudioRoutes,
} from '../worker/src/plumeStudio';
import {
  extractJsonObjectFromAiText,
  resolvePlumeAiModels,
  sanitizePlumeSvg,
} from '../worker/src/plumeStudio/aiEngine';
import {
  buildPlumeArmsSystemPrompt,
  buildPlumeNativeTools,
  createPlumeActionsStreamFilter,
  extractPlumeActionsFromReply,
  mergePlumeActions,
} from '../worker/src/plumeStudio/plumeActions';
import { STUDYCLOUD_UNIFIED_APPS_CATALOG } from '../worker/src/appMonetization';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import JSZip from 'jszip';
import { exportPatchedPdfWithOverlays } from '../src/components/plumestudio/utils/pdfOverlayEngine';
import { applyWordPatchesToDocxBytes } from '../src/components/plumestudio/utils/wordPatchEngine';
import {
  buildRichDocumentHtml,
  compileCreativeDocToDocx,
  extractDocxEmbeddedImages,
} from '../worker/src/plumeStudio/ooxmlCompiler';
import { applySurgicalDocumentPatches } from '../worker/src/plumeStudio/surgicalPatcher';
import { stripAccidentalBlankPdfPages } from '../worker/src/plumeStudio/documentQaLoop';

function createD1FromSqlite() {
  const sqlite = new DatabaseSync(':memory:');
  // Tables de production exactes StudyCloud (user_ai_credits, ai_usage_logs, ai_apps_registry, etc.)
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS user_ai_credits (
      user_id TEXT PRIMARY KEY,
      credits_balance REAL NOT NULL DEFAULT 0,
      total_credits_purchased REAL NOT NULL DEFAULT 0,
      total_tokens_consumed INTEGER NOT NULL DEFAULT 0,
      total_credits_consumed REAL NOT NULL DEFAULT 0,
      plan_tier TEXT DEFAULT 'free',
      remaining_credits REAL NOT NULL DEFAULT 0,
      total_credits REAL NOT NULL DEFAULT 0,
      used_credits REAL NOT NULL DEFAULT 0,
      gift_remaining REAL NOT NULL DEFAULT 0,
      gift_initial REAL NOT NULL DEFAULT 0,
      gift_type TEXT DEFAULT 'welcome',
      purchased_remaining REAL NOT NULL DEFAULT 0,
      last_daily_grant_date TEXT DEFAULT '',
      last_usage_at DATETIME,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS ai_billing_config (
      id TEXT PRIMARY KEY,
      welcome_credits REAL DEFAULT 50,
      daily_free_credits REAL DEFAULT 0,
      is_daily_renewal_active INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS openrouter_global_config (
      id TEXT PRIMARY KEY,
      openrouter_api_key TEXT DEFAULT '',
      usd_to_fcfa_rate REAL DEFAULT 610,
      fcfa_per_credit_value REAL DEFAULT 10
    );
    CREATE TABLE IF NOT EXISTS robot_rouge_global_config (
      id TEXT PRIMARY KEY,
      openai_api_key TEXT DEFAULT '',
      anthropic_api_key TEXT DEFAULT '',
      gemini_api_key TEXT DEFAULT '',
      deepseek_api_key TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      model_used TEXT,
      prompt_tokens INTEGER DEFAULT 0,
      completion_tokens INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      credits_deducted REAL DEFAULT 0,
      balance_after REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS ai_apps_registry (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'ia',
      description TEXT,
      icon TEXT,
      is_active INTEGER DEFAULT 1,
      is_builtin INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS ai_app_model_assignments (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      model_source TEXT NOT NULL DEFAULT 'openrouter',
      is_enabled INTEGER NOT NULL DEFAULT 1,
      is_default INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      custom_nickname TEXT DEFAULT '',
      supports_power_levels INTEGER DEFAULT 0,
      direct_file_mode INTEGER DEFAULT 0,
      paid_credits_only INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS openrouter_models_config (
      id TEXT PRIMARY KEY,
      model_id TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      nickname TEXT DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'openrouter',
      is_enabled INTEGER NOT NULL DEFAULT 1,
      api_token TEXT DEFAULT '',
      billing_mode TEXT DEFAULT 'sum_tokens',
      tokens_per_credit INTEGER DEFAULT 2500,
      min_credits_per_call REAL DEFAULT 1,
      fixed_credits_per_call REAL DEFAULT 2,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS robot_rouge_models (
      id TEXT PRIMARY KEY,
      model_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      nickname TEXT DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'cloudflare',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_default INTEGER NOT NULL DEFAULT 0,
      billing_mode TEXT DEFAULT 'sum_tokens',
      tokens_per_credit INTEGER DEFAULT 4000,
      min_credits_per_call REAL DEFAULT 1,
      fixed_credits_per_call REAL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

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

function createMockR2Bucket() {
  const store = new Map<string, { bytes: Uint8Array; httpMetadata?: any }>();
  return {
    store,
    async put(key: string, value: any, opts?: any) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) bytes = new Uint8Array(value);
      else if (typeof value === 'string') bytes = new TextEncoder().encode(value);
      else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
      else bytes = new Uint8Array(0);
      store.set(key, { bytes, httpMetadata: opts?.httpMetadata });
    },
    async get(key: string) {
      const item = store.get(key);
      if (!item) return null;
      return {
        body: item.bytes,
        httpMetadata: item.httpMetadata,
        async arrayBuffer() {
          return item.bytes.buffer.slice(item.bytes.byteOffset, item.bytes.byteOffset + item.bytes.byteLength);
        },
      };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function createHarness() {
  const db = createD1FromSqlite();
  const bucket = createMockR2Bucket();
  const origin = 'https://studycloud.dkd-technologies.com';
  const recalcCalls: string[] = [];
  let quotaState: { allowed: boolean; error?: string } = { allowed: true };

  const makeDeps = () => ({
    db,
    bucket,
    rawEnv: { OPENROUTER_API_KEY: 'sk-or-test-key-123456' },
    origin,
    jwtSecret: 'plume-test-jwt-secret-key',
    getAuthUser: async (req: Request) => {
      const uid = req.headers.get('X-Test-SC-User');
      if (!uid) return null;
      return { userId: uid, email: `${uid}@studycloud.test`, name: uid };
    },
    corsHeaders: () => ({ 'Access-Control-Allow-Origin': origin }),
    jsonResponse: (data: any, status: number) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    errorResponse: (message: string, status: number, _origin: string, extra?: Record<string, any>) =>
      new Response(JSON.stringify({ error: message, ...(extra || {}) }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    checkStorageQuota: async () => quotaState,
    recalculateUserStorage: async (uid: string) => {
      recalcCalls.push(uid);
      return { ok: true };
    },
  });

  async function api(
    method: string,
    reqPath: string,
    opts: { body?: any; formData?: FormData; scUser?: string } = {}
  ) {
    const headers: Record<string, string> = {};
    if (!opts.formData) headers['Content-Type'] = 'application/json';
    if (opts.scUser) headers['X-Test-SC-User'] = opts.scUser;

    const fullUrl = `https://api-worker.dkd-technologies.com${reqPath}`;
    const req = new Request(fullUrl, {
      method,
      headers,
      body: opts.formData ? opts.formData : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const res = await handlePlumeStudioRoutes(
      req,
      new URL(fullUrl),
      new URL(fullUrl).pathname,
      method,
      makeDeps()
    );
    assert.ok(res, `Route non gérée : ${method} ${reqPath}`);
    const ct = res.headers.get('Content-Type') || '';
    if (ct.includes('application/json')) {
      const data = await res.json().catch(() => ({}));
      return { status: res.status, data, headers: res.headers };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { status: res.status, bytes, headers: res.headers };
  }

  return {
    db,
    bucket,
    api,
    recalcCalls,
    setQuota(next: { allowed: boolean; error?: string }) {
      quotaState = next;
    },
  };
}

test('Plume Studio — Suite E2E complète (D1, R2, Isolation, Quotas, Facturation IA & Admin)', async (t) => {
  const { db, bucket, api, recalcCalls, setQuota } = createHarness();
  let projectId = '';
  let signedAssetUrl = '';

  await t.test('1. Rejet strict 401 sans authentification StudyCloud', async () => {
    const r1 = await api('GET', '/api/plume/projects');
    const r2 = await api('GET', '/api/plume/ai/models');
    const r3 = await api('POST', '/api/plume/studio/generate-doc', { body: { prompt: 'Test' } });
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(r3.status, 401);
  });

  await t.test('2. Enregistrement automatique ai_apps_registry & résolution modèles Admin Dashboard', async () => {
    db.sqlite.exec(`
      INSERT INTO openrouter_global_config (id, openrouter_api_key) VALUES ('default', 'sk-or-test-key-123456');
      INSERT INTO openrouter_models_config (id, model_id, display_name, nickname, provider, is_enabled, tokens_per_credit, min_credits_per_call)
      VALUES ('or_pro', 'anthropic/claude-3.7-sonnet', 'Claude 3.7 Sonnet', 'Claude Pro', 'openrouter', 1, 2000, 2);
      INSERT INTO robot_rouge_models (id, model_id, name, provider, is_active, is_default, tokens_per_credit, min_credits_per_call)
      VALUES ('rr_fast', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'Llama 3.3 Fast', 'cloudflare', 1, 1, 4000, 1);
      INSERT INTO ai_app_model_assignments (id, app_id, model_id, model_source, is_enabled, is_default, sort_order, custom_nickname, supports_power_levels, paid_credits_only)
      VALUES
        ('asg_1', 'plume-studio', 'anthropic/claude-3.7-sonnet', 'openrouter', 1, 1, 1, 'Plume Pro', 1, 1),
        ('asg_2', 'plume-studio', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'robot_rouge', 1, 0, 2, 'Plume Rapide', 0, 0);
    `);

    const res = await api('GET', '/api/plume/ai/models', { scUser: 'user_a' });
    assert.equal(res.status, 200);
    assert.equal(res.data.app_id, 'plume-studio');
    assert.equal(res.data.models.length, 2);
    assert.equal(res.data.models[0].nickname, 'Plume Pro');
    assert.equal(res.data.models[0].supports_power_levels, true);
    assert.equal(res.data.models[0].paid_credits_only, true);
    assert.equal(res.data.models[1].nickname, 'Plume Rapide');
    assert.equal(res.data.credits.remaining, 50);
    assert.equal(res.data.credits.free, 50);
    assert.equal(res.data.credits.paid, 0);

    const regRow = db.sqlite.prepare("SELECT * FROM ai_apps_registry WHERE id = 'plume-studio'").get() as any;
    assert.ok(regRow, 'plume-studio doit exister dans ai_apps_registry');

    const resolved = await resolvePlumeAiModels(db, { OPENROUTER_API_KEY: 'sk-or-test-key-123456' });
    assert.equal(resolved.models.length, 2);
  });

  await t.test('3. CRUD Projets + Versions + Notes en D1 + Isolation stricte User A / User B', async () => {
    const sampleDoc = {
      title: 'Rapport Annuel 2026',
      subtitle: 'Analyse financière et stratégie',
      author: 'Alice',
      organization: 'DKD',
      dateLabel: '2026',
      category: 'rapport',
      theme: 'moderne',
      orientation: 'portrait',
      showBorder: false,
      showCover: true,
      accentColor: '#1E3A8A',
      sections: [
        {
          id: 'sec-1',
          title: 'Introduction',
          blocks: [{ id: 'blk-1', type: 'paragraph', text: 'Synthèse exécutive complète.' }],
        },
      ],
    };

    const created = await api('POST', '/api/plume/projects', {
      scUser: 'user_a',
      body: {
        title: 'Rapport Annuel 2026',
        subtitle: 'Analyse financière',
        category: 'rapport',
        mode: 'creative',
        pageCount: 2,
        document: sampleDoc,
        customVersions: [
          {
            id: 'ver_1',
            label: 'Version courte',
            description: 'Résumé jury',
            document: { ...sampleDoc, title: 'Rapport Annuel 2026 (Court)' },
          },
        ],
        activeCustomVersionId: 'ver_1',
      },
    });
    assert.equal(created.status, 201);
    projectId = created.data.project.id;
    assert.equal(created.data.project.customVersions.length, 1);
    assert.equal(created.data.project.activeCustomVersionId, 'ver_1');
    assert.ok(recalcCalls.includes('user_a'));

    const listA = await api('GET', '/api/plume/projects', { scUser: 'user_a' });
    assert.equal(listA.status, 200);
    assert.equal(listA.data.projects.length, 1);

    const listB = await api('GET', '/api/plume/projects', { scUser: 'user_b' });
    assert.equal(listB.status, 200);
    assert.equal(listB.data.projects.length, 0);

    const stealGet = await api('GET', `/api/plume/projects/${projectId}`, { scUser: 'user_b' });
    assert.equal(stealGet.status, 404);
    const stealPut = await api('PUT', `/api/plume/projects/${projectId}`, {
      scUser: 'user_b',
      body: { title: 'Hacked' },
    });
    assert.equal(stealPut.status, 404);
    const stealDel = await api('DELETE', `/api/plume/projects/${projectId}`, { scUser: 'user_b' });
    assert.equal(stealDel.status, 404);

    const saveNotes = await api('PUT', `/api/plume/projects/${projectId}/notes`, {
      scUser: 'user_a',
      body: { notes: [{ id: 'n1', page: 2, text: 'Vérifier le tableau', resolved: false }] },
    });
    assert.equal(saveNotes.status, 200);
    const loadNotesA = await api('GET', `/api/plume/projects/${projectId}/notes`, { scUser: 'user_a' });
    assert.equal(loadNotesA.status, 200);
    assert.equal(loadNotesA.data.notes.length, 1);
    const loadNotesB = await api('GET', `/api/plume/projects/${projectId}/notes`, { scUser: 'user_b' });
    assert.equal(loadNotesB.status, 404);
  });

  await t.test('4. Upload binaire PDF/DOCX en R2 + validation magic bytes + contrôle quota 413', async () => {
    const fakeFd = new FormData();
    fakeFd.append('file', new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03])], 'malware.pdf', { type: 'application/pdf' }));
    const badRes = await api('POST', `/api/plume/projects/${projectId}/binary`, {
      scUser: 'user_a',
      formData: fakeFd,
    });
    assert.equal(badRes.status, 400);

    setQuota({ allowed: false, error: 'Stockage plein.' });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0x45, 0x4f, 0x46]);
    const quotaFd = new FormData();
    quotaFd.append('file', new File([pdfBytes], 'rapport.pdf', { type: 'application/pdf' }));
    const quotaRes = await api('POST', `/api/plume/projects/${projectId}/binary`, {
      scUser: 'user_a',
      formData: quotaFd,
    });
    assert.equal(quotaRes.status, 413);
    assert.equal(quotaRes.data.code, 'STORAGE_QUOTA_EXCEEDED');

    setQuota({ allowed: true });
    const okFd = new FormData();
    okFd.append('file', new File([pdfBytes], 'rapport.pdf', { type: 'application/pdf' }));
    const upRes = await api('POST', `/api/plume/projects/${projectId}/binary`, {
      scUser: 'user_a',
      formData: okFd,
    });
    assert.equal(upRes.status, 201);
    assert.equal(upRes.data.format, 'pdf');
    assert.equal(bucket.store.size, 1);

    const dlA = await api('GET', `/api/plume/projects/${projectId}/binary`, { scUser: 'user_a' });
    assert.equal(dlA.status, 200);
    assert.equal(dlA.bytes?.length, pdfBytes.length);

    const dlB = await api('GET', `/api/plume/projects/${projectId}/binary`, { scUser: 'user_b' });
    assert.equal(dlB.status, 404);
  });

  await t.test('5. Upload asset visuel R2 + URL signée HMAC + calcul stockage exact (D1 + R2)', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const fd = new FormData();
    fd.append('file', new File([pngBytes], 'cover.png', { type: 'image/png' }));
    fd.append('aspectRatio', '3:4');
    fd.append('label', 'Couverture');

    const up = await api('POST', `/api/plume/projects/${projectId}/assets`, {
      scUser: 'user_a',
      formData: fd,
    });
    assert.equal(up.status, 201);
    signedAssetUrl = up.data.asset.dataUrl;
    assert.ok(signedAssetUrl.includes('/api/plume/assets/'));

    const parsedUrl = new URL(signedAssetUrl);
    const getOk = await api('GET', `${parsedUrl.pathname}${parsedUrl.search}`);
    assert.equal(getOk.status, 200);
    assert.equal(getOk.bytes?.length, pngBytes.length);

    const getTampered = await api('GET', `${parsedUrl.pathname}?u=user_a&exp=9999999999&sig=deadbeef`);
    assert.equal(getTampered.status, 401);

    const usage = await computePlumeStudioStorageForOwner(db, 'user_a');
    assert.ok(usage.d1Bytes > 0, 'd1Bytes doit être > 0');
    assert.equal(usage.r2Bytes, 13 + 12, 'r2Bytes doit sommer PDF (13 o) + PNG (12 o)');
    assert.equal(usage.filesCount, 2);
  });

  await t.test('6. Facturation crédits IA (402 crédits insuffisants + 402 modèle payant uniquement)', async () => {
    // 0 crédit -> 402 INSUFFICIENT_CREDITS
    db.sqlite.prepare(`UPDATE user_ai_credits SET credits_balance = 0, remaining_credits = 0, gift_remaining = 0, purchased_remaining = 0 WHERE user_id = 'user_a'`).run();
    const zeroRes = await api('POST', '/api/plume/studio/generate-doc', {
      scUser: 'user_a',
      body: { prompt: 'Crée un rapport de stage', modelId: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' },
    });
    assert.equal(zeroRes.status, 402);
    assert.equal(zeroRes.data.code, 'INSUFFICIENT_CREDITS');

    // Crédits gratuits uniquement sur un modèle paid_credits_only -> 402 PAID_CREDITS_REQUIRED
    db.sqlite.prepare(`UPDATE user_ai_credits SET credits_balance = 50, remaining_credits = 50, gift_remaining = 50, purchased_remaining = 0 WHERE user_id = 'user_a'`).run();
    const paidOnlyRes = await api('POST', '/api/plume/studio/generate-doc', {
      scUser: 'user_a',
      body: { prompt: 'Crée un rapport de stage', modelId: 'anthropic/claude-3.7-sonnet' },
    });
    assert.equal(paidOnlyRes.status, 402);
    assert.equal(paidOnlyRes.data.code, 'PAID_CREDITS_REQUIRED');
  });

  await t.test('7. Suppression cascade projet : purge D1 + R2 + remise à zéro du stockage', async () => {
    assert.equal(bucket.store.size, 2);
    const del = await api('DELETE', `/api/plume/projects/${projectId}`, { scUser: 'user_a' });
    assert.equal(del.status, 200);
    assert.equal(bucket.store.size, 0, 'Tous les objets R2 du projet doivent être supprimés');

    const usageAfter = await computePlumeStudioStorageForOwner(db, 'user_a');
    assert.equal(usageAfter.d1Bytes, 0);
    assert.equal(usageAfter.r2Bytes, 0);
    assert.equal(usageAfter.filesCount, 0);
  });

  await t.test('8. Sécurité SVG, extraction JSON & enregistrement Catalogue / Admin Dashboard', async () => {
    const dirtySvg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><foreignObject>bad</foreignObject><a href="javascript:alert(2)"><rect width="10" height="10"/></a></svg>';
    const cleanSvg = sanitizePlumeSvg(dirtySvg);
    assert.ok(!cleanSvg.includes('<script'));
    assert.ok(!cleanSvg.includes('onload='));
    assert.ok(!cleanSvg.includes('javascript:'));
    assert.ok(!cleanSvg.includes('foreignObject'));

    const parsed = extractJsonObjectFromAiText('Voici votre document :\n```json\n{"title":"OK","sections":[]}\n```');
    assert.equal(parsed.title, 'OK');

    assert.ok(
      STUDYCLOUD_UNIFIED_APPS_CATALOG.some((a) => a.app_key === 'plume_studio'),
      'plume_studio doit être enregistré dans STUDYCLOUD_UNIFIED_APPS_CATALOG'
    );

    const adminWorkerSrc = fs.readFileSync(path.join(process.cwd(), 'worker', 'WORKER_TABLEAU_DE_BORD.js'), 'utf8');
    assert.ok(adminWorkerSrc.includes("'plume-studio'"), 'Admin Dashboard doit enregistrer plume-studio');
    assert.ok(adminWorkerSrc.includes("a.includes('plume')"), 'Admin Dashboard doit classer les logs plume_*');

    const adminToml = fs.readFileSync(path.join(process.cwd(), 'worker', 'wrangler.tableaux-de-bord.toml'), 'utf8');
    assert.ok(
      adminToml.includes('DASHBOARD_AUTH_LOCK_ENABLED = "false"'),
      'DASHBOARD_AUTH_LOCK_ENABLED doit rester à false comme demandé'
    );
  });

  await t.test('9. Persistance fidèle D1 (versions PDF overlay & Word docx-imported sans décomposition)', async () => {
    const pdfFaithfulRes = await api('POST', '/api/plume/projects', {
      scUser: 'user_a',
      body: {
        title: 'Contrat Fidèle PDF',
        subtitle: 'PDF importé intact',
        category: 'pdf',
        mode: 'pdf-imported',
        sourceFormat: 'pdf',
        fileName: 'contrat.pdf',
        pageCount: 3,
        customVersions: [
          {
            id: 'ver_pdf_mod',
            label: 'Version modifiée',
            description: 'Calques IA et annotations sur le vrai PDF',
            kind: 'pdf-overlay',
            faithfulData: {
              overlays: [
                {
                  id: 'ov_1',
                  page: 1,
                  kind: 'replace_text',
                  xPct: 12,
                  yPct: 20,
                  wPct: 45,
                  hPct: 5,
                  text: 'Date corrigée : 2026',
                  findText: 'Date : 2024',
                  color: '#111827',
                  bgColor: '#FFFFFF',
                  fontSize: 11,
                  createdBy: 'ai',
                },
              ],
              insertedPages: [
                {
                  id: 'ins_cov',
                  insertAfterPage: 0,
                  isCover: true,
                  title: 'Page de garde officielle',
                  subtitle: 'DKD Technologies',
                  accentColor: '#1E3A8A',
                  body: 'Synthèse ajoutée sans toucher au PDF original.',
                },
              ],
            },
          },
        ],
        activeCustomVersionId: 'ver_pdf_mod',
      },
    });
    assert.equal(pdfFaithfulRes.status, 201);
    const savedPdfId = pdfFaithfulRes.data.project.id;
    const reloadedPdf = await api('GET', `/api/plume/projects/${savedPdfId}`, { scUser: 'user_a' });
    assert.equal(reloadedPdf.status, 200);
    assert.equal(reloadedPdf.data.project.mode, 'pdf-imported');
    assert.equal(reloadedPdf.data.project.customVersions[0].kind, 'pdf-overlay');
    assert.equal(reloadedPdf.data.project.customVersions[0].faithfulData.overlays.length, 1);
    assert.equal(reloadedPdf.data.project.customVersions[0].faithfulData.insertedPages.length, 1);

    const docxFaithfulRes = await api('POST', '/api/plume/projects', {
      scUser: 'user_a',
      body: {
        title: 'Rapport Word Fidèle',
        subtitle: 'Word importé intact',
        category: 'rapport',
        mode: 'docx-imported',
        sourceFormat: 'docx',
        fileName: 'rapport.docx',
        pageCount: 2,
        customVersions: [
          {
            id: 'ver_docx_mod',
            label: 'Version modifiée',
            description: 'Patchs OOXML fidèles',
            kind: 'docx-faithful',
            faithfulData: {
              overlays: [],
              wordPatches: [
                {
                  id: 'wp_1',
                  kind: 'replace_text',
                  findText: '2024',
                  replaceText: '2026',
                  createdBy: 'ai',
                  createdAt: '2026-12-30T00:00:00Z',
                },
              ],
            },
          },
        ],
        activeCustomVersionId: 'ver_docx_mod',
      },
    });
    assert.equal(docxFaithfulRes.status, 201);
    const savedDocxId = docxFaithfulRes.data.project.id;
    const reloadedDocx = await api('GET', `/api/plume/projects/${savedDocxId}`, { scUser: 'user_a' });
    assert.equal(reloadedDocx.status, 200);
    assert.equal(reloadedDocx.data.project.mode, 'docx-imported');
    assert.equal(reloadedDocx.data.project.customVersions[0].kind, 'docx-faithful');
    assert.equal(reloadedDocx.data.project.customVersions[0].faithfulData.wordPatches[0].replaceText, '2026');
  });

  await t.test('10. Bras IA (<PLUME_ACTIONS>) : parsing sécurisé, clamping & filtre SSE temps réel', async () => {
    const sysPrompt = buildPlumeArmsSystemPrompt({
      documentTitle: 'Rapport Final',
      documentMode: 'pdf-faithful',
      currentPage: 2,
      totalPages: 5,
      isViewingOriginal: true,
      hasAttachedImage: true,
      documentOutline: 'Page 1 : Garde\nPage 2 : Budget',
      pageText: 'Budget total 2024 : 10 000 FCFA',
    });
    assert.ok(sysPrompt.includes('<PLUME_ACTIONS>'));
    assert.ok(sysPrompt.includes('REPLACE_TEXT'));
    assert.ok(sysPrompt.includes('GENERATE_AND_PLACE_IMAGE'));
    assert.ok(sysPrompt.includes('INSERT_ATTACHED_IMAGE'));

    const rawReply = [
      'J’ai préparé les corrections sur la page 2 sans altérer votre Original.',
      '<PLUME_ACTIONS>',
      JSON.stringify([
        {
          type: 'REPLACE_TEXT',
          label: 'Corriger le montant',
          page: 2,
          payload: {
            findText: '10 000 FCFA',
            replaceText: '15 000 FCFA',
            color: '#1E3A8A',
          },
        },
        {
          // Teste aussi le format aplati sans sous-objet payload (résilience multi-modèles)
          type: 'DRAW_SHAPE',
          label: 'Encadrer la conclusion',
          page: 2,
          shape: 'rect',
          xPct: -50,
          yPct: 120,
          wPct: 80,
          hPct: 12,
          color: 'javascript:alert(1)',
        },
        {
          type: 'HACK_SHELL',
          label: 'Action inconnue rejetée',
        },
      ]),
      '</PLUME_ACTIONS>',
    ].join('\n');

    const extracted = extractPlumeActionsFromReply(rawReply, 2);
    assert.ok(!extracted.cleanText.includes('<PLUME_ACTIONS>'));
    assert.ok(extracted.cleanText.includes('page 2'));
    assert.equal(extracted.actions.length, 2, 'Les types inconnus doivent être rejetés');
    assert.equal(extracted.actions[0].type, 'REPLACE_TEXT');
    assert.equal(extracted.actions[0].payload.replaceText, '15 000 FCFA');
    assert.equal(extracted.actions[1].type, 'DRAW_SHAPE');
    assert.ok(extracted.actions[1].payload.xPct >= 0 && extracted.actions[1].payload.xPct <= 95);
    assert.ok(extracted.actions[1].payload.yPct >= 0 && extracted.actions[1].payload.yPct <= 95);
    assert.ok(!String(extracted.actions[1].payload.color || '').includes('javascript:'));

    // Vérifier le filtre SSE quand la balise est découpée sur plusieurs chunks réseau
    let streamedVisible = '';
    const filter = createPlumeActionsStreamFilter((delta) => {
      streamedVisible += delta;
    });
    const chunks = [
      'Bonjour, voici ',
      'la proposition.\n<PLU',
      'ME_ACTIONS>[{"type":"ADD_REVIEW_NOTE","page":1,"payload":{"text":"Ok"}}]',
      '</PLUME_ACTIONS>',
    ];
    for (const c of chunks) filter.push(c);
    filter.flush();
    assert.equal(streamedVisible.trim(), 'Bonjour, voici la proposition.');
    assert.ok(!streamedVisible.includes('PLUME_ACTIONS'));
  });

  await t.test('11. Moteur PDF fidèle (pdf-lib) : fusion calques + page de garde sur vrai binaire PDF', async () => {
    const basePdf = await PDFDocument.create();
    basePdf.addPage([595.28, 841.89]);
    const originalBytes = await basePdf.save();

    const patchedBytes = await exportPatchedPdfWithOverlays(
      originalBytes,
      [
        {
          id: 'ov_rep',
          page: 1,
          kind: 'replace_text',
          xPct: 10,
          yPct: 15,
          wPct: 50,
          hPct: 6,
          text: 'Texte corrigé fidèlement',
          color: '#111827',
          bgColor: '#FFFFFF',
          fontSize: 12,
          createdBy: 'ai',
        },
        {
          id: 'ov_hl',
          page: 1,
          kind: 'highlight',
          xPct: 10,
          yPct: 25,
          wPct: 40,
          hPct: 3,
          bgColor: '#FDE047',
          opacity: 0.4,
          createdBy: 'user',
        },
        {
          id: 'ov_draw',
          page: 1,
          kind: 'freehand',
          xPct: 10,
          yPct: 35,
          wPct: 30,
          hPct: 10,
          color: '#DC2626',
          strokeWidth: 2,
          points: [
            { xPct: 12, yPct: 36 },
            { xPct: 25, yPct: 42 },
            { xPct: 38, yPct: 37 },
          ],
          createdBy: 'user',
        },
        {
          id: 'ov_tbl',
          page: 1,
          kind: 'table',
          xPct: 10,
          yPct: 50,
          wPct: 80,
          hPct: 18,
          table: {
            headers: ['Indicateur', 'Valeur'],
            rows: [
              ['Taux', '98 %'],
              ['Statut', 'Validé'],
            ],
          },
          createdBy: 'ai',
        },
      ],
      [
        {
          id: 'ins_1',
          insertAfterPage: 0,
          isCover: true,
          title: 'Page de Garde',
          subtitle: 'Rapport Officiel 2026',
          accentColor: '#1E3A8A',
          body: 'Page insérée devant le PDF original.',
        },
      ]
    );

    const loaded = await PDFDocument.load(patchedBytes);
    assert.equal(loaded.getPageCount(), 2, '1 page originale + 1 page de garde insérée = 2 pages');
  });

  await t.test('12. Moteur Word fidèle (.docx JSZip) : patch OOXML sans casser les styles ni les médias', async () => {
    const zip = new JSZip();
    const minimalDocXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
      '<w:body>',
      '<w:p><w:r><w:t>Rapport de stage 2024</w:t></w:r></w:p>',
      '<w:p><w:r><w:t>Introduction initiale intacte.</w:t></w:r></w:p>',
      '<w:sectPr/>',
      '</w:body>',
      '</w:document>',
    ].join('');
    zip.file('word/document.xml', minimalDocXml);
    zip.file('word/styles.xml', '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>');
    const origBytes = await zip.generateAsync({ type: 'uint8array' });

    const patchedBytes = await applyWordPatchesToDocxBytes(origBytes, [
      {
        id: 'wp_r',
        kind: 'replace_text',
        findText: '2024',
        replaceText: '2026',
        createdBy: 'ai',
        createdAt: '2026-12-30T00:00:00Z',
      },
      {
        id: 'wp_p',
        kind: 'append_paragraph',
        heading: 'Recommandations',
        text: 'Consolider les indicateurs clés.',
        createdBy: 'ai',
        createdAt: '2026-12-30T00:00:00Z',
      },
      {
        id: 'wp_t',
        kind: 'append_table',
        table: {
          headers: ['Critère', 'Résultat'],
          rows: [['Qualité', 'Conforme']],
        },
        createdBy: 'ai',
        createdAt: '2026-12-30T00:00:00Z',
      },
    ]);

    const outZip = await JSZip.loadAsync(patchedBytes);
    const outDocXml = await outZip.file('word/document.xml')!.async('string');
    assert.ok(outDocXml.includes('Rapport de stage 2026'), 'Le texte remplacé doit apparaître dans document.xml');
    assert.ok(outDocXml.includes('Introduction initiale intacte.'), 'Les paragraphes intacts doivent être préservés');
    assert.ok(outDocXml.includes('Recommandations'), 'Le titre ajouté doit être présent');
    assert.ok(outDocXml.includes('<w:tbl>') && outDocXml.includes('Conforme'), 'Le tableau ajouté doit être présent');
    assert.ok(outZip.file('word/styles.xml'), 'Les fichiers annexes styles.xml doivent rester intacts');
  });

  await t.test('13. Outils natifs SDK IA, réparation JSON tronqué, ruban Word & PDF sans pointage/carrés', async () => {
    // 1. Outils natifs Vercel AI SDK (exécutables directement sur PDF / Word / Créatif)
    const { tools, collectedActions } = buildPlumeNativeTools({
      defaultPage: 2,
      documentMode: 'pdf-faithful',
      hasAttachedImage: true,
    });
    assert.ok(tools.plume_replace_text && tools.plume_add_text && tools.plume_add_table && tools.plume_insert_page);
    assert.ok(tools.plume_insert_attached_image);

    const execRes = await tools.plume_replace_text.execute(
      { page: 2, findText: 'Ancien titre', replaceText: 'Nouveau titre officiel', bold: true },
      { toolCallId: 'tc_1', messages: [] }
    );
    assert.equal(execRes.ok, true);
    assert.equal(collectedActions.length, 1);
    assert.equal(collectedActions[0].type, 'REPLACE_TEXT');
    assert.equal(collectedActions[0].payload.replaceText, 'Nouveau titre officiel');

    // Déduplication propre entre outil natif et fallback <PLUME_ACTIONS>
    const dupTag = extractPlumeActionsFromReply(
      'OK\n```plume_actions\n[{"type":"REPLACE_TEXT","page":2,"payload":{"page":2,"findText":"Ancien titre","replaceText":"Nouveau titre officiel","bold":true}}]\n```',
      2
    );
    assert.equal(dupTag.actions.length, 1);
    const merged = mergePlumeActions(collectedActions, dupTag.actions);
    assert.equal(merged.length, 1, 'Les actions identiques outil natif + balise doivent être dédupliquées');

    // 2. Réparation JSON tronqué sur generate-doc
    const truncated = extractJsonObjectFromAiText('{"title":"Rapport Pro","category":"rapport","sections":[{"title":"Intro","blocks":[{"type":"paragraph","text":"Bonjour"');
    assert.ok(truncated && truncated.title === 'Rapport Pro', 'Le JSON légèrement tronqué doit être réparé');

    // 3. Export PDF avec police serif + souligné + barré (Ruban Word)
    const basePdf = await PDFDocument.create();
    basePdf.addPage([595.28, 841.89]);
    const styledPdf = await exportPatchedPdfWithOverlays(await basePdf.save(), [
      {
        id: 'ov_word_style',
        page: 1,
        kind: 'replace_text',
        xPct: 10,
        yPct: 15,
        wPct: 60,
        hPct: 5,
        text: 'Titre formaté style Word',
        fontFamily: 'Times New Roman',
        fontSize: 14,
        bold: true,
        underline: true,
        strikethrough: true,
        color: '#1E3A8A',
        bgColor: '#FFFFFF',
      },
    ]);
    assert.equal((await PDFDocument.load(styledPdf)).getPageCount(), 1);

    // 4. Contrats UI : Ruban Word style Menu Moyenne, zéro pointage/carré PDF, chat écrit dans le fond de page
    const ribbonSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'components', 'WordStyleRibbon.tsx'),
      'utf8'
    );
    assert.ok(ribbonSrc.includes('Police & Couleurs') && ribbonSrc.includes('Alignement') && ribbonSrc.includes('Insertion'));

    const pdfCanvasSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'components', 'PdfInteractivePageCanvas.tsx'),
      'utf8'
    );
    assert.ok(!pdfCanvasSrc.includes('draftBox'), 'Aucun outil de pointage / tracé de carré ne doit rester sur le PDF');
    assert.ok(!pdfCanvasSrc.includes('cursor-crosshair'), 'Aucun curseur crosshair de pointage ne doit rester');

    const chatSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'components', 'AssistantPanel.tsx'),
      'utf8'
    );
    assert.ok(!chatSrc.includes('from-[#1E2534]'), 'Aucune bulle sombre entourée sur les messages utilisateur');
    assert.ok(chatSrc.includes('chat-selectable'), 'Les messages doivent être sélectionnables dans le fond de la page');
  });

  await t.test('14. LOT 1 — Compilateur OOXML Pro serveur (w:pgBorders, w:tblHeader, w:keepNext, images inline) + extract-media', async () => {
    // 1x1 PNG valide en base64
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const pngDataUrl = `data:image/png;base64,${tinyPngBase64}`;

    const sampleDoc = {
      title: 'Rapport BTS Électrotechnique 2026',
      subtitle: 'Étude et câblage du coffret industriel',
      author: 'Kouassi Delmas',
      organization: 'DKD Technologies',
      dateLabel: 'Décembre 2026',
      category: 'rapport',
      theme: 'moderne',
      orientation: 'portrait' as const,
      showBorder: true,
      borderStyle: 'double' as const,
      showCover: true,
      accentColor: '#1E3A8A',
      fontFamily: 'Carlito',
      marginsCm: 2.2,
      sections: [
        {
          id: 'sec-1',
          title: 'Chapitre 1 : Présentation & Chiffrage',
          blocks: [
            { id: 'blk-h1', type: 'heading' as const, text: '1.1 Bilan financier' },
            { id: 'blk-p1', type: 'paragraph' as const, text: 'Le coût global validé s’élève à 4 950 000 FCFA TTC.' },
            {
              id: 'blk-t1',
              type: 'table' as const,
              table: {
                title: 'Devis estimatif',
                headers: ['Désignation', 'Qté', 'Montant'],
                rows: [
                  ['Coffret TGBT', '1', '3 200 000 FCFA'],
                  ['Total Général', '—', '4 950 000 FCFA'],
                ],
                highlightRows: [1],
                highlightColor: '#FEF08A',
              },
            },
            {
              id: 'blk-img1',
              type: 'image' as const,
              imageUrl: pngDataUrl,
              widthCm: 12.5,
              align: 'center' as const,
              caption: 'Figure 1 : Coffret principal installé',
            },
          ],
        },
      ],
    };

    const docxBytes = await compileCreativeDocToDocx(sampleDoc);
    assert.equal(docxBytes[0], 0x50);
    assert.equal(docxBytes[1], 0x4b);

    const zip = await JSZip.loadAsync(docxBytes);
    const docXml = await zip.file('word/document.xml')!.async('string');
    assert.ok(docXml.includes('<w:pgBorders') && docXml.includes('w:val="double"'), 'Bordures double filet requises');
    assert.ok(docXml.includes('<w:tblHeader/>'), 'En-têtes de tableau répétés w:tblHeader requis');
    assert.ok(docXml.includes('<w:cantSplit/>'), 'Lignes insécables w:cantSplit requises');
    assert.ok(docXml.includes('w:tblLayout w:type="fixed"') && docXml.includes('<w:tblGrid>'), 'Colonnes verrouillées requises');
    assert.ok(docXml.includes('<w:keepNext/>'), 'Anti-titres orphelins & légende collée w:keepNext requis');
    assert.ok(docXml.includes('w:fill="FEF08A"'), 'Surlignage jaune sur la ligne Total requis');
    assert.ok(docXml.includes('<wp:inline'), 'Images verrouillées en ligne wp:inline requises');
    assert.ok(!docXml.includes('<wp:anchor'), 'AUCUNE image flottante wp:anchor autorisée (Secret n°3)');

    // Vérifier aussi la génération HTML5 @page pour Chromium Headless
    const html = buildRichDocumentHtml(sampleDoc);
    assert.ok(html.includes('@page') && html.includes('display: table-header-group') && html.includes('break-after: avoid'));

    // Vérifier l'extraction de médias embarqués word/media/* directement + via route API /extract-media
    const extracted = await extractDocxEmbeddedImages(docxBytes);
    assert.equal(extracted.length, 1, '1 image PNG embarquée doit être extraite');
    assert.equal(extracted[0].mimeType, 'image/png');

    // Créer un projet docx-imported, uploader le docx généré puis appeler /extract-media
    const projRes = await api('POST', '/api/plume/projects', {
      scUser: 'user_a',
      body: {
        title: 'Word Avec Photos',
        mode: 'docx-imported',
        sourceFormat: 'docx',
        fileName: 'rapport_photos.docx',
      },
    });
    assert.equal(projRes.status, 201);
    const docxProjId = projRes.data.project.id;

    const fd = new FormData();
    fd.append(
      'file',
      new File([docxBytes], 'rapport_photos.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
    );
    const binUp = await api('POST', `/api/plume/projects/${docxProjId}/binary`, { scUser: 'user_a', formData: fd });
    assert.equal(binUp.status, 201);

    const mediaRes = await api('POST', `/api/plume/projects/${docxProjId}/extract-media`, {
      scUser: 'user_a',
      body: {},
    });
    assert.equal(mediaRes.status, 201);
    assert.equal(mediaRes.data.extractedCount, 1);
    assert.ok(mediaRes.data.assets[0].id.startsWith('pas_'));
    assert.ok(mediaRes.data.assets[0].dataUrl.includes('/api/plume/assets/'));
  });

  await t.test('15. LOT 1 — 5 Outils chirurgicaux IA (Secrets n°1, n°3, n°4) : patch ciblé sans altérer le reste', async () => {
    const { tools, collectedActions } = buildPlumeNativeTools({
      defaultPage: 1,
      documentMode: 'creative',
      hasAttachedImage: false,
    });
    assert.ok(
      tools.update_block &&
        tools.move_or_resize_image &&
        tools.update_theme &&
        tools.insert_card_or_table &&
        tools.render_document,
      'Les 5 outils chirurgicaux doivent être exposés au SDK IA'
    );

    await tools.update_block.execute(
      {
        section_id: 'sec-2',
        block_id: 'blk-2a',
        text: 'Conclusion mise à jour avec précision.',
        style: { bold: true, color: '#1E3A8A' },
      },
      { toolCallId: 'c1', messages: [] }
    );
    await tools.move_or_resize_image.execute(
      { image_id: 'blk-img-coffret', target_section: 'sec-3', width_cm: 11.5, align: 'center', caption: 'Photo coffret déplacée' },
      { toolCallId: 'c2', messages: [] }
    );
    await tools.update_theme.execute(
      { accent_color: '#0F766E', border_style: 'double', margins: 2.4, font_family: 'Carlito' },
      { toolCallId: 'c3', messages: [] }
    );
    await tools.insert_card_or_table.execute(
      {
        section_id: 'sec-2',
        kind: 'table',
        title: 'Récapitulatif coûts',
        headers: ['Poste', 'Montant'],
        rows: [
          ['Câblage', '1 200 000 FCFA'],
          ['Total', '1 200 000 FCFA'],
        ],
        highlight_rows: [1],
        highlight_color: '#FEF08A',
      },
      { toolCallId: 'c4', messages: [] }
    );
    await tools.render_document.execute({ format: 'both', run_vision_qa: false }, { toolCallId: 'c5', messages: [] });
    assert.equal(collectedActions.length, 5);

    const reportDoc = {
      title: 'Rapport 40 pages',
      accentColor: '#1E3A8A',
      showBorder: false,
      sections: [
        {
          id: 'sec-1',
          title: 'Budget & Équipe (Intouchable)',
          blocks: [
            { id: 'blk-1a', type: 'paragraph' as const, text: 'Responsable : Kouassi Delmas — Budget validé : 4 950 000 FCFA.' },
            { id: 'blk-img-coffret', type: 'image' as const, imageUrl: 'data:image/png;base64,AAA', caption: 'Coffret' },
          ],
        },
        {
          id: 'sec-2',
          title: 'Analyse',
          blocks: [{ id: 'blk-2a', type: 'paragraph' as const, text: 'Ancien brouillon.' }],
        },
        {
          id: 'sec-3',
          title: 'Annexes',
          blocks: [{ id: 'blk-3a', type: 'paragraph' as const, text: 'Liste des schémas.' }],
        },
      ],
    };

    const patched = applySurgicalDocumentPatches(reportDoc, collectedActions);
    assert.equal(patched.modified, true);
    // Secret n°1 & n°4 : Section 1 chiffres & noms propres 100 % INTACTS !
    assert.equal(
      patched.document.sections[0].blocks[0].text,
      'Responsable : Kouassi Delmas — Budget validé : 4 950 000 FCFA.',
      'Les sections non ciblées, chiffres et noms propres doivent rester strictement intacts'
    );
    // Bloc ciblé modifié chirurgicalement
    assert.equal(patched.document.sections[1].blocks[0].text, 'Conclusion mise à jour avec précision.');
    assert.equal(patched.document.sections[1].blocks[0].style?.bold, true);
    // Tableau inséré avec ligne Total surlignée
    assert.equal(patched.document.sections[1].blocks[1].type, 'table');
    assert.deepEqual(patched.document.sections[1].blocks[1].table?.highlightRows, [1]);
    // Image déplacée de sec-1 vers sec-3 à 11.5 cm
    assert.equal(patched.document.sections[0].blocks.some((b) => b.id === 'blk-img-coffret'), false);
    const movedImg = patched.document.sections[2].blocks.find((b) => b.id === 'blk-img-coffret');
    assert.ok(movedImg && movedImg.widthCm === 11.5 && movedImg.caption === 'Photo coffret déplacée');
    // Thème mis à jour
    assert.equal(patched.document.accentColor, '#0F766E');
    assert.equal(patched.document.borderStyle, 'double');
    assert.equal(patched.document.showBorder, true);
  });

  await t.test('16. LOT 1 — Boucle QA (suppression pages blanches), route /render, artefacts R2 signés & purge DELETE', async () => {
    // 1. Vérifier que stripAccidentalBlankPdfPages retire réellement une page blanche accidentelle
    const pdfWithBlank = await PDFDocument.create();
    const font = await pdfWithBlank.embedFont(StandardFonts.Helvetica);
    const p1 = pdfWithBlank.addPage([595, 842]);
    p1.drawText('Page 1 : Rapport officiel StudyCloud', { x: 50, y: 780, size: 14, font });
    pdfWithBlank.addPage([595, 842]); // Page 2 accidentellement vide !
    const p3 = pdfWithBlank.addPage([595, 842]);
    p3.drawText('Page 3 : Conclusion valide', { x: 50, y: 780, size: 14, font });
    const rawWithBlank = new Uint8Array(await pdfWithBlank.save());

    const qaBlankRes = await stripAccidentalBlankPdfPages(rawWithBlank);
    assert.equal(qaBlankRes.blankPagesRemoved, 1, 'La page blanche accidentelle doit être retirée automatiquement');
    assert.equal(qaBlankRes.pageCount, 2, 'Le PDF propre doit contenir exactement 2 pages');

    // 2. Route POST /api/plume/projects/:id/render -> génère PDF + DOCX en R2 + URLs signées + rapport QA
    const createRes = await api('POST', '/api/plume/projects', {
      scUser: 'user_a',
      body: {
        title: 'Rapport Compilé Serveur',
        category: 'rapport',
        mode: 'creative',
        document: {
          title: 'Rapport Compilé Serveur',
          subtitle: 'Test E2E compilation',
          author: 'Delmas',
          organization: 'DKD',
          dateLabel: '2026',
          category: 'rapport',
          theme: 'moderne',
          orientation: 'portrait',
          showBorder: true,
          showCover: false,
          accentColor: '#1E3A8A',
          sections: [
            {
              id: 'sec-r1',
              title: 'Synthèse',
              blocks: [
                { id: 'blk-r1', type: 'paragraph', text: 'Contenu compilé et vérifié côté serveur.' },
                {
                  id: 'blk-r2',
                  type: 'table',
                  table: {
                    headers: ['Indicateur', 'Valeur'],
                    rows: [['Disponibilité', '99,9 %']],
                  },
                },
              ],
            },
          ],
        },
      },
    });
    assert.equal(createRes.status, 201);
    const renderProjId = createRes.data.project.id;

    const renderRes = await api('POST', `/api/plume/projects/${renderProjId}/render`, {
      scUser: 'user_a',
      body: { format: 'both', runVisionQa: false },
    });
    assert.equal(renderRes.status, 200);
    assert.equal(renderRes.data.ok, true);
    assert.ok(renderRes.data.pdfUrl && renderRes.data.docxUrl);
    assert.ok(renderRes.data.qaReport && renderRes.data.qaReport.score >= 90);
    assert.equal(renderRes.data.qaReport.blankPagesRemoved, 0);

    // Télécharger les 2 artefacts compilés via leurs URLs signées sans cookie ni Bearer
    const pdfPath = new URL(renderRes.data.pdfUrl).pathname + new URL(renderRes.data.pdfUrl).search;
    const docxPath = new URL(renderRes.data.docxUrl).pathname + new URL(renderRes.data.docxUrl).search;

    const pdfDl = await api('GET', pdfPath);
    assert.equal(pdfDl.status, 200);
    const pdfArr = pdfDl.bytes!;
    assert.equal(String.fromCharCode(...pdfArr.slice(0, 4)), '%PDF');

    const docxDl = await api('GET', docxPath);
    assert.equal(docxDl.status, 200);
    const docxArr = docxDl.bytes!;
    assert.equal(docxArr[0], 0x50);
    assert.equal(docxArr[1], 0x4b);

    // Vérifier comptabilisation stockage + purge propre lors de DELETE
    const beforeDel = await computePlumeStudioStorageForOwner(db, 'user_a');
    assert.ok(beforeDel.r2Bytes >= pdfArr.byteLength + docxArr.byteLength);

    const delRes = await api('DELETE', `/api/plume/projects/${renderProjId}`, { scUser: 'user_a' });
    assert.equal(delRes.status, 200);
    const compiledLeft = await db
      .prepare('SELECT COUNT(*) as c FROM plume_compiled_artifacts WHERE project_id = ?')
      .bind(renderProjId)
      .first();
    assert.equal(Number(compiledLeft?.c || 0), 0, 'Les artefacts compilés doivent être purgés avec le projet');
    assert.ok(bucket.store.size >= 0);
  });

  await t.test('17. LOT 2 — Microservice Linux (LibreOffice + polices Carlito/Caladea/Liberation + pdftoppm) & sécurité config', async () => {
    const dockerfile = fs.readFileSync(
      path.join(process.cwd(), 'services', 'plume-office-engine', 'Dockerfile'),
      'utf8'
    );
    assert.ok(dockerfile.includes('libreoffice-writer'), 'LibreOffice Writer requis');
    assert.ok(dockerfile.includes('fonts-crosextra-carlito'), 'Police Carlito (Calibri) requise (Secret n°2)');
    assert.ok(dockerfile.includes('fonts-crosextra-caladea'), 'Police Caladea (Cambria) requise (Secret n°2)');
    assert.ok(dockerfile.includes('fonts-liberation'), 'Police Liberation (Arial/Times) requise (Secret n°2)');
    assert.ok(dockerfile.includes('poppler-utils'), 'poppler-utils (pdftoppm) requis pour le contrôle visuel');
    assert.ok(dockerfile.includes('fc-cache'), 'Mise à jour du cache polices fc-cache requise');

    const appPy = fs.readFileSync(
      path.join(process.cwd(), 'services', 'plume-office-engine', 'app.py'),
      'utf8'
    );
    assert.ok(appPy.includes('/convert-docx-to-pdf') && appPy.includes('soffice') && appPy.includes('pdftoppm'));
    assert.ok(appPy.includes('/render-html-pdf') && appPy.includes('WeasyPrint') || appPy.includes('weasyprint'));
    assert.ok(appPy.includes('/extract') && appPy.includes('fitz') && appPy.includes('pdfplumber'));
    assert.ok(appPy.includes('PLUME_OFFICE_SECRET'), 'Authentification Bearer requise');

    const wranglerToml = fs.readFileSync(path.join(process.cwd(), 'worker', 'wrangler.toml'), 'utf8');
    assert.ok(wranglerToml.includes('[browser]') && wranglerToml.includes('binding = "BROWSER"'), 'Binding Cloudflare Browser Rendering requis');

    const dashWrangler = fs.readFileSync(
      path.join(process.cwd(), 'worker', 'wrangler.tableaux-de-bord.toml'),
      'utf8'
    );
    assert.ok(
      dashWrangler.includes('DASHBOARD_AUTH_LOCK_ENABLED = "false"'),
      'DASHBOARD_AUTH_LOCK_ENABLED doit rester false'
    );

    assert.ok(
      fs.existsSync(path.join(process.cwd(), '.github', 'workflows', 'deploy-plume-office-engine.yml')),
      'Workflow CI/CD LOT 2 requis'
    );
  });

  await t.test('18. Anti-rechargement & stabilité UI : 0 reload PDF/Word à l’édition, 0 reset chat, rendu live chirurgical', async () => {
    const appSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'PlumeStudioApp.tsx'),
      'utf8'
    );
    assert.ok(
      appSrc.includes('loadedBinaryKeyRef') && appSrc.includes('[binaryProjectId, binaryKind]'),
      'loadCloudBinary ne doit dépendre que de [binaryProjectId, binaryKind], jamais de activeProject entier'
    );
    assert.ok(
      !appSrc.includes('[activeProject, isPdfProject, isDocxProject]'),
      'activeProject ne doit plus figurer dans les dépendances de loadCloudBinary'
    );
    assert.ok(
      !appSrc.includes('${activeCustomVersion?.id || \'orig\'}-single-') &&
        !appSrc.includes('${activeCustomVersion?.id || \'orig\'}-${pageNum}'),
      'Les clés React des pages PDF ne doivent pas contenir activeCustomVersion?.id (zéro remontage au changement de version)'
    );

    const pdfCanvasSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'components', 'PdfPageCanvas.tsx'),
      'utf8'
    );
    assert.ok(pdfCanvasSrc.includes('export const PdfPageCanvas = memo('), 'PdfPageCanvas doit être mémoïsé');
    assert.ok(pdfCanvasSrc.includes('bufferCanvas'), 'PdfPageCanvas doit utiliser un canvas offscreen anti-flash');
    assert.ok(
      pdfCanvasSrc.includes('[pdfDoc, pageNumber, scale, shouldRender]'),
      'Le rendu canvas ne doit pas dépendre des callbacks onPageDimensions/onVisible'
    );

    const wordWsSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'components', 'WordFaithfulWorkspace.tsx'),
      'utf8'
    );
    assert.ok(
      wordWsSrc.includes('skipNextRenderSigRef') && wordWsSrc.includes('replaceChildren'),
      'WordFaithfulWorkspace doit faire un swap offscreen et ne pas recharger le DOM après sauvegarde locale'
    );
    assert.ok(!wordWsSrc.includes("containerRef.current.innerHTML = ''"), 'Ne plus vider brutalement le DOM Word');

    const chatSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'components', 'AssistantPanel.tsx'),
      'utf8'
    );
    assert.ok(!chatSrc.includes('}, [documentId, mode]);'), 'Le chat IA ne doit pas se vider quand le mode de vue change');

    const creativeWsSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'plumestudio', 'components', 'CreativeDocumentWorkspace.tsx'),
      'utf8'
    );
    assert.ok(
      creativeWsSrc.includes('highlightRows') && creativeWsSrc.includes('block.widthCm'),
      'L’aperçu créatif doit refléter en direct highlightRows et widthCm'
    );
  });
});
