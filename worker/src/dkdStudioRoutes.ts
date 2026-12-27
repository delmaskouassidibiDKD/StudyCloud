/**
 * ============================================================================
 * STUDYCLOUD - DKD STUDIO (IDE REPLIT) BACKEND ROUTES
 * ============================================================================
 * Gère :
 *  1. La sauvegarde cloud des projets IDE (D1 `dkd_studio_projects`)
 *  2. La comptabilisation réelle du stockage utilisateur (`dkd_studio_users` -> Mon stockage)
 *  3. La publication réelle en 1 clic sur Internet (R2 `dkd-studio-sites/` + `GET /sites/:slug`)
 *     avec isolation XSS stricte (`Content-Security-Policy: sandbox ...`)
 * ============================================================================
 */

import { checkUserAppAccess } from './paystackBilling';

export interface DkdStudioRouteDeps {
  db: any;
  bucket: any;
  rawEnv: any;
  origin: string;
  getAuthUser: (request: Request, db: any) => Promise<any>;
  extractUserId: (request: Request, url: URL, body?: any) => Promise<string | null>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string, extra?: Record<string, any>) => Response;
  checkStorageQuota: (userId: string, incomingBytes?: number) => Promise<{ allowed: boolean; error?: string; used?: number; limit?: number }>;
  recalculateUserStorage: (userId: string) => Promise<any>;
  waitUntil: (promise: Promise<any>) => void;
}

let _studioTablesReady = false;

export async function ensureDkdStudioTables(db: any): Promise<void> {
  if (!db || _studioTablesReady) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS dkd_studio_projects (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT DEFAULT '',
          template TEXT DEFAULT 'web-react',
          files_json TEXT NOT NULL DEFAULT '{}',
          size_bytes INTEGER DEFAULT 0,
          published_slug TEXT,
          published_url TEXT,
          is_published INTEGER DEFAULT 0,
          access_type TEXT DEFAULT 'public',
          access_key TEXT DEFAULT '',
          published_at TEXT,
          publish_history_json TEXT DEFAULT '[]',
          chat_history_json TEXT DEFAULT '[]',
          planner_html TEXT DEFAULT '',
          r2_workspace_key TEXT DEFAULT '',
          r2_chat_key TEXT DEFAULT '',
          r2_planner_key TEXT DEFAULT '',
          files_count INTEGER DEFAULT 0,
          r2_bytes INTEGER DEFAULT 0,
          d1_bytes INTEGER DEFAULT 0,
          chat_bytes INTEGER DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `)
      .run();

    const alterCols = [
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_workspace_key TEXT DEFAULT ''",
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_chat_key TEXT DEFAULT ''",
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_planner_key TEXT DEFAULT ''",
      "ALTER TABLE dkd_studio_projects ADD COLUMN files_count INTEGER DEFAULT 0",
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_bytes INTEGER DEFAULT 0",
      "ALTER TABLE dkd_studio_projects ADD COLUMN d1_bytes INTEGER DEFAULT 0",
      "ALTER TABLE dkd_studio_projects ADD COLUMN chat_bytes INTEGER DEFAULT 0",
    ];
    for (const sql of alterCols) {
      await db.prepare(sql).run().catch(() => {});
    }

    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_dkd_studio_projects_user ON dkd_studio_projects(user_id, updated_at)`)
      .run()
      .catch(() => {});

    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS dkd_studio_published_sites (
          slug TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          title TEXT NOT NULL,
          logo TEXT DEFAULT '🚀',
          r2_key TEXT NOT NULL,
          size_bytes INTEGER DEFAULT 0,
          access_type TEXT DEFAULT 'public',
          access_key TEXT DEFAULT '',
          is_active INTEGER DEFAULT 1,
          views_count INTEGER DEFAULT 0,
          published_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `)
      .run();

    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_dkd_studio_sites_user ON dkd_studio_published_sites(user_id)`)
      .run()
      .catch(() => {});

    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS dkd_studio_users (
          studio_username TEXT PRIMARY KEY,
          studycloud_user_id TEXT NOT NULL,
          display_name TEXT,
          email TEXT,
          workspaces_count INTEGER DEFAULT 0,
          blueprints_count INTEGER DEFAULT 0,
          outputs_count INTEGER DEFAULT 0,
          approx_storage_bytes INTEGER DEFAULT 0,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `)
      .run();

    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_dkd_studio_users_sc_uid ON dkd_studio_users(studycloud_user_id)`)
      .run()
      .catch(() => {});

    _studioTablesReady = true;
  } catch (err) {
    console.error('[DKD Studio] Erreur init tables D1:', err);
  }
}

function sanitizeSlug(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 48);
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function byteLengthUtf8(str: string): number {
  return new TextEncoder().encode(str || '').byteLength;
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ''));
  const bb = enc.encode(String(b || ''));
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function buildWorkspaceR2Keys(userId: string, projectId: string) {
  const safeUser = String(userId || '').replace(/\.\./g, '_').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'user';
  const safeProj = String(projectId || '').replace(/\.\./g, '_').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'project';
  const root = `dkd-studio-workspaces/${safeUser}/${safeProj}`;
  return {
    rootPrefix: `${root}/`,
    workspaceKey: `${root}/files.json`,
    chatKey: `${root}/chat.json`,
    plannerKey: `${root}/planner.html`,
    binariesPrefix: `${root}/binaries/`,
  };
}

async function measureR2PrefixBytes(bucket: any, prefix: string): Promise<{ count: number; bytes: number }> {
  if (!bucket || !prefix) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  let cursor: string | undefined;
  try {
    do {
      const listed = await bucket.list({ prefix, cursor, limit: 500 });
      for (const obj of listed.objects || []) {
        count++;
        bytes += Number(obj.size || 0);
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
  } catch {}
  return { count, bytes };
}

async function deleteR2Prefix(bucket: any, prefix: string): Promise<void> {
  if (!bucket || !prefix) return;
  let cursor: string | undefined;
  try {
    do {
      const listed = await bucket.list({ prefix, cursor, limit: 500 });
      const keys = (listed.objects || []).map((o: any) => o.key).filter(Boolean);
      if (keys.length > 0) {
        await bucket.delete(keys).catch(() => {});
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
  } catch {}
}

async function loadProjectFilesFromR2OrD1(bucket: any, row: any): Promise<Record<string, string>> {
  if (!row) return {};
  if (bucket && row.r2_workspace_key) {
    try {
      const obj = await bucket.get(String(row.r2_workspace_key));
      if (obj) {
        const parsed = JSON.parse(await obj.text());
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
  }
  try {
    const parsed = JSON.parse(row.files_json || '{}');
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}
  return {};
}

async function loadProjectChatFromR2OrD1(bucket: any, row: any): Promise<any[]> {
  if (!row) return [];
  if (bucket && row.r2_chat_key) {
    try {
      const obj = await bucket.get(String(row.r2_chat_key));
      if (obj) {
        const parsed = JSON.parse(await obj.text());
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
  }
  try {
    const parsed = JSON.parse(row.chat_history_json || '[]');
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return [];
}

async function loadProjectPlannerFromR2OrD1(bucket: any, row: any): Promise<string> {
  if (!row) return '';
  if (bucket && row.r2_planner_key) {
    try {
      const obj = await bucket.get(String(row.r2_planner_key));
      if (obj) return await obj.text();
    } catch {}
  }
  return String(row.planner_html || '');
}

/**
 * Calcule l'empreinte stockage RÉELLE (R2 + D1) de DKD Studio pour un utilisateur :
 * - R2 : fichiers projets (files.json), images/assets binaires (binaries/*), conversations IA (chat.json),
 *        documents Planner (planner.html) et sites web publiés (dkd-studio-sites/*).
 * - D1 : métadonnées de projets (`dkd_studio_projects`), sites publiés (`dkd_studio_published_sites`),
 *        et journaux d'exécution Agent Delmas (`dkd_studio_agent_jobs`).
 */
export async function computeDkdStudioStorageUsage(db: any, userId: string, rawEnv?: any) {
  const empty = {
    r2FilesCount: 0,
    r2Bytes: 0,
    d1RowsCount: 0,
    d1TextBytes: 0,
    d1EstimatedBytes: 0,
    projectsCount: 0,
    publishedSitesCount: 0,
    agentJobsCount: 0,
    chatBytes: 0,
    workspacesR2Bytes: 0,
    publishedSitesR2Bytes: 0,
    totalBytes: 0,
  };
  if (!db || !userId) return empty;

  try {
    const [projAgg, siteAgg, jobAgg]: any[] = await Promise.all([
      db
        .prepare(`
          SELECT
            COUNT(*) AS cnt,
            COALESCE(SUM(COALESCE(r2_bytes, 0)), 0) AS r2Bytes,
            COALESCE(SUM(COALESCE(chat_bytes, 0)), 0) AS chatBytes,
            COALESCE(SUM(COALESCE(files_count, 0)), 0) AS filesCount,
            COALESCE(SUM(
              CASE
                WHEN COALESCE(r2_workspace_key, '') != '' THEN COALESCE(d1_bytes, 256)
                ELSE LENGTH(COALESCE(files_json, '')) + LENGTH(COALESCE(chat_history_json, '')) +
                     LENGTH(COALESCE(planner_html, '')) + LENGTH(COALESCE(name, '')) +
                     LENGTH(COALESCE(description, '')) + LENGTH(COALESCE(publish_history_json, ''))
              END
            ), 0) AS d1TextBytes
          FROM dkd_studio_projects
          WHERE user_id = ?
        `)
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, r2Bytes: 0, chatBytes: 0, filesCount: 0, d1TextBytes: 0 })),
      db
        .prepare(`
          SELECT
            COUNT(*) AS cnt,
            COALESCE(SUM(COALESCE(size_bytes, 0)), 0) AS r2Bytes,
            COALESCE(SUM(LENGTH(COALESCE(slug, '')) + LENGTH(COALESCE(title, '')) + LENGTH(COALESCE(r2_key, ''))), 0) AS d1TextBytes
          FROM dkd_studio_published_sites
          WHERE user_id = ? AND is_active = 1
        `)
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, r2Bytes: 0, d1TextBytes: 0 })),
      db
        .prepare(`
          SELECT
            COUNT(*) AS cnt,
            COALESCE(SUM(
              LENGTH(COALESCE(prompt, '')) + LENGTH(COALESCE(plan_json, '')) +
              LENGTH(COALESCE(activities_json, '')) + LENGTH(COALESCE(terminal_json, '')) +
              LENGTH(COALESCE(summary, '')) + LENGTH(COALESCE(qa_report_json, ''))
            ), 0) AS d1TextBytes
          FROM dkd_studio_agent_jobs
          WHERE user_id = ?
        `)
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, d1TextBytes: 0 })),
    ]);

    const bucket = rawEnv?.BUCKET || rawEnv?.STUDYCLOUD_BUCKET || rawEnv?.R2_BUCKET || null;
    const safeUser = String(userId).replace(/\.\./g, '_').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'user';

    // Mesure directe R2 des workspaces et sites publiés pour garantir 100 % d'exactitude (incl. binaires & chats)
    let liveWorkspaceR2 = { count: 0, bytes: 0 };
    let liveSitesR2 = { count: 0, bytes: 0 };
    if (bucket) {
      [liveWorkspaceR2, liveSitesR2] = await Promise.all([
        measureR2PrefixBytes(bucket, `dkd-studio-workspaces/${safeUser}/`),
        measureR2PrefixBytes(bucket, `dkd-studio-sites/${safeUser}/`),
      ]);
    }

    const workspacesR2Bytes = Math.max(Number(projAgg?.r2Bytes || 0), liveWorkspaceR2.bytes);
    const publishedSitesR2Bytes = Math.max(Number(siteAgg?.r2Bytes || 0), liveSitesR2.bytes);
    const r2Bytes = workspacesR2Bytes + publishedSitesR2Bytes;
    const r2FilesCount = Math.max(
      liveWorkspaceR2.count + liveSitesR2.count,
      Number(projAgg?.cnt || 0) + Number(siteAgg?.cnt || 0)
    );

    const d1RowsCount = Number(projAgg?.cnt || 0) + Number(siteAgg?.cnt || 0) + Number(jobAgg?.cnt || 0);
    const d1TextBytes =
      Number(projAgg?.d1TextBytes || 0) +
      Number(siteAgg?.d1TextBytes || 0) +
      Number(jobAgg?.d1TextBytes || 0);
    const d1EstimatedBytes = d1RowsCount > 0 ? d1TextBytes + d1RowsCount * 160 : 0;

    return {
      r2FilesCount,
      r2Bytes,
      d1RowsCount,
      d1TextBytes,
      d1EstimatedBytes,
      projectsCount: Number(projAgg?.cnt || 0),
      publishedSitesCount: Number(siteAgg?.cnt || 0),
      agentJobsCount: Number(jobAgg?.cnt || 0),
      chatBytes: Number(projAgg?.chatBytes || 0),
      workspacesR2Bytes,
      publishedSitesR2Bytes,
      totalBytes: r2Bytes + d1EstimatedBytes,
    };
  } catch (err) {
    console.warn('[DKD Studio] computeDkdStudioStorageUsage warning:', err);
    return empty;
  }
}

async function syncUserDkdStudioStorageSummary(db: any, userId: string, rawEnv?: any): Promise<void> {
  if (!db || !userId) return;
  try {
    const usage = await computeDkdStudioStorageUsage(db, userId, rawEnv);
    const studioKey = `sc_ide_${userId}`;

    // Supprimer l'ancienne clé dupliquée `sc_<userId>` pour éviter tout double comptage
    const legacyKey = `sc_${userId.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 20)}`;
    if (legacyKey !== studioKey) {
      await db
        .prepare(`DELETE FROM dkd_studio_users WHERE studio_username = ? AND studycloud_user_id = ?`)
        .bind(legacyKey, userId)
        .run()
        .catch(() => {});
    }

    await db
      .prepare(`
        INSERT INTO dkd_studio_users (studio_username, studycloud_user_id, display_name, workspaces_count, blueprints_count, outputs_count, approx_storage_bytes, updated_at)
        VALUES (?, ?, 'DKD Studio IDE', ?, 0, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(studio_username) DO UPDATE SET
          studycloud_user_id = excluded.studycloud_user_id,
          workspaces_count = excluded.workspaces_count,
          outputs_count = excluded.outputs_count,
          approx_storage_bytes = excluded.approx_storage_bytes,
          updated_at = CURRENT_TIMESTAMP
      `)
      .bind(studioKey, userId, usage.projectsCount, usage.publishedSitesCount, usage.totalBytes)
      .run()
      .catch(() => {});
  } catch (err) {
    console.warn('[DKD Studio] syncUserDkdStudioStorageSummary warning:', err);
  }
}

function renderNotFoundSiteHtml(slug: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Site introuvable — DKD Studio</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: #0b0e17; color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      padding: 24px;
    }
    .card {
      max-width: 440px; width: 100%; background: #131826; border: 1px solid rgba(255,255,255,0.1);
      border-radius: 20px; padding: 32px; text-align: center; box-shadow: 0 24px 60px rgba(0,0,0,0.45);
    }
    .badge {
      display: inline-flex; align-items: center; justify-content: center;
      width: 52px; height: 52px; border-radius: 16px;
      background: rgba(255, 72, 1, 0.14); border: 1px solid rgba(255, 72, 1, 0.35);
      color: #ff6b2c; font-weight: 800; font-size: 18px; margin-bottom: 16px;
    }
    h1 { font-size: 20px; margin-bottom: 10px; }
    p { font-size: 14px; color: #94a3b8; line-height: 1.6; }
    code { color: #e2e8f0; background: rgba(255,255,255,0.06); padding: 2px 6px; border-radius: 6px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">DKD</div>
    <h1>Site introuvable ou retiré</h1>
    <p>L'application <code>${escapeHtml(slug)}</code> n'existe pas ou a été retirée d'Internet par son auteur depuis <strong>DKD Studio</strong>.</p>
  </div>
</body>
</html>`;
}

function renderPrivateKeyGateHtml(title: string, logo: string, wrongKey: boolean): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Accès protégé</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: #0b0e17; color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      padding: 24px;
    }
    .card {
      max-width: 400px; width: 100%; background: #131826; border: 1px solid rgba(255,255,255,0.1);
      border-radius: 20px; padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,0.45);
    }
    .head { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
    .logo { font-size: 26px; width: 46px; height: 46px; border-radius: 14px; background: rgba(255,255,255,0.06); display: flex; align-items: center; justify-content: center; }
    h1 { font-size: 17px; }
    .sub { font-size: 12px; color: #94a3b8; margin-top: 2px; }
    input {
      width: 100%; padding: 11px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.15);
      background: #0b0f1c; color: #fff; font-size: 14px; outline: none; margin-bottom: 12px;
    }
    input:focus { border-color: #ff6b2c; }
    button {
      width: 100%; padding: 11px 16px; border: 0; border-radius: 12px;
      background: #ff4801; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer;
    }
    button:hover { background: #e64000; }
    .err { color: #fb7185; font-size: 12px; margin-bottom: 10px; }
  </style>
</head>
<body>
  <form class="card" method="POST">
    <div class="head">
      <div class="logo">${escapeHtml(logo || '🔒')}</div>
      <div>
        <h1>${escapeHtml(title)}</h1>
        <div class="sub">Application privée — DKD Studio</div>
      </div>
    </div>
    ${wrongKey ? '<div class="err">Clé d\'accès incorrecte. Veuillez réessayer.</div>' : ''}
    <input type="password" name="key" placeholder="Entrez la clé d'accès..." required autofocus autocomplete="current-password" />
    <button type="submit">Déverrouiller l'application</button>
  </form>
</body>
</html>`;
}

export async function handleDkdStudioRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: DkdStudioRouteDeps
): Promise<Response | null> {
  const {
    db,
    bucket,
    origin,
    getAuthUser,
    jsonResponse,
    errorResponse,
    checkStorageQuota,
    recalculateUserStorage,
    waitUntil,
  } = deps;

  // ==========================================================================
  // 1. PUBLIC & PRIVATE SITE HOSTING : GET / POST /sites/:slug
  // ==========================================================================
  if ((method === 'GET' || method === 'POST') && path.startsWith('/sites/')) {
    await ensureDkdStudioTables(db);
    const rawSlug = decodeURIComponent(path.slice('/sites/'.length)).replace(/\/+$/, '');
    const slug = sanitizeSlug(rawSlug);
    if (!slug) {
      return new Response(renderNotFoundSiteHtml(rawSlug), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
      });
    }

    const site: any = await db
      .prepare(`SELECT * FROM dkd_studio_published_sites WHERE slug = ? AND is_active = 1 LIMIT 1`)
      .bind(slug)
      .first()
      .catch(() => null);

    if (!site || !site.r2_key || !bucket) {
      return new Response(renderNotFoundSiteHtml(slug), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
      });
    }

    const isPrivate = site.access_type === 'private' && Boolean(site.access_key);
    if (isPrivate) {
      let providedKey = '';
      if (method === 'POST') {
        try {
          const fd = await request.formData();
          providedKey = String(fd.get('key') || '').trim();
        } catch {}
      }
      if (!providedKey) {
        providedKey = String(url.searchParams.get('key') || '').trim();
      }
      if (!providedKey || !constantTimeEqual(providedKey, String(site.access_key))) {
        return new Response(renderPrivateKeyGateHtml(site.title || slug, site.logo || '🔒', providedKey.length > 0), {
          status: 401,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'private, no-store',
          },
        });
      }
    }

    const obj = await bucket.get(site.r2_key);
    if (!obj) {
      return new Response(renderNotFoundSiteHtml(slug), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
      });
    }

    waitUntil(
      db
        .prepare(`UPDATE dkd_studio_published_sites SET views_count = COALESCE(views_count, 0) + 1 WHERE slug = ?`)
        .bind(slug)
        .run()
        .catch(() => {})
    );

    const rawHtmlBody = await obj.text();
    const safeStorageShim = `<script>(function(){function mk(){var m=Object.create(null);return{get length(){return Object.keys(m).length;},key:function(i){return Object.keys(m)[i]||null;},getItem:function(k){return Object.prototype.hasOwnProperty.call(m,String(k))?m[String(k)]:null;},setItem:function(k,v){m[String(k)]=String(v);},removeItem:function(k){delete m[String(k)];},clear:function(){m=Object.create(null);}};}['localStorage','sessionStorage'].forEach(function(n){try{var s=window[n];s.setItem('__dkd_t','1');s.removeItem('__dkd_t');}catch(e){try{Object.defineProperty(window,n,{configurable:true,enumerable:true,value:mk()});}catch(_){}}});})();</script>`;
    const htmlBody = rawHtmlBody.includes('__dkd_t')
      ? rawHtmlBody
      : /<head[^>]*>/i.test(rawHtmlBody)
        ? rawHtmlBody.replace(/<head[^>]*>/i, (m) => `${m}\n  ${safeStorageShim}`)
        : `${safeStorageShim}\n${rawHtmlBody}`;
    // Isolation XSS maximale : `sandbox` sans `allow-same-origin` place le site dans une origine opaque
    // (le shim mémoire empêche tout crash SecurityError sur localStorage/sessionStorage).
    return new Response(htmlBody, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': isPrivate ? 'private, no-store' : 'public, max-age=30',
      },
    });
  }

  if (!path.startsWith('/api/studio/')) {
    return null;
  }

  await ensureDkdStudioTables(db);

  // Authentification stricte requise pour toutes les routes /api/studio/*
  // NB: getAuthUser retourne le payload JWT StudyCloud { userId, email, role }
  const authUser = await getAuthUser(request, db);
  const userId = String(authUser?.userId || authUser?.id || '').trim();
  if (!userId || userId === 'default-user') {
    return errorResponse('Session StudyCloud requise pour accéder à DKD Studio.', 401, origin);
  }

  // Contrôle d'accès monétisé côté serveur (actif uniquement si l'admin bascule 'red_robot' en Payant)
  const redRobotAccess = await checkUserAppAccess(db, userId, 'red_robot').catch(() => null);
  if (redRobotAccess && !redRobotAccess.allowed) {
    return jsonResponse(
      {
        success: false,
        code: 'APP_PAYMENT_REQUIRED',
        appKey: 'red_robot',
        status: redRobotAccess.status,
        error:
          redRobotAccess.reason ||
          "Un accès ou abonnement actif est requis pour utiliser DKD Studio / Applications IA.",
      },
      402,
      origin
    );
  }

  // ==========================================================================
  // 2. GET /api/studio/projects — Liste des projets de l'utilisateur
  // ==========================================================================
  if (path === '/api/studio/projects' && method === 'GET') {
    const rows = await db
      .prepare(`
        SELECT id, name, description, template, size_bytes, files_count, r2_bytes, d1_bytes, chat_bytes,
               published_slug, published_url, is_published, access_type, published_at, created_at, updated_at, files_json
        FROM dkd_studio_projects
        WHERE user_id = ?
        ORDER BY updated_at DESC
        LIMIT 100
      `)
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));

    const projects = (rows.results || []).map((r: any) => {
      let filesCount = Number(r.files_count || 0);
      if (filesCount === 0 && r.files_json && r.files_json !== '{}') {
        try {
          const parsed = JSON.parse(r.files_json || '{}');
          filesCount = Object.keys(parsed || {}).length;
        } catch {}
      }
      return {
        id: r.id,
        name: r.name,
        description: r.description || '',
        template: r.template || 'web-react',
        sizeBytes: Math.max(Number(r.size_bytes || 0), Number(r.r2_bytes || 0) + Number(r.d1_bytes || 0)),
        filesCount,
        publishedSlug: r.published_slug || null,
        publishedUrl: r.published_url || null,
        isPublished: Number(r.is_published || 0) === 1,
        accessType: r.access_type || 'public',
        publishedAt: r.published_at || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });

    return jsonResponse({ success: true, projects }, 200, origin);
  }

  // ==========================================================================
  // 3. GET /api/studio/projects/:id — Charger un projet complet (R2 sans limite + fallback D1)
  // ==========================================================================
  if (path.startsWith('/api/studio/projects/') && method === 'GET') {
    const projectId = decodeURIComponent(path.slice('/api/studio/projects/'.length)).trim();
    const row: any = await db
      .prepare(`SELECT * FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(projectId, userId)
      .first()
      .catch(() => null);

    if (!row) {
      return errorResponse('Projet introuvable.', 404, origin);
    }

    const [files, chatHistory, plannerHtml] = await Promise.all([
      loadProjectFilesFromR2OrD1(bucket, row),
      loadProjectChatFromR2OrD1(bucket, row),
      loadProjectPlannerFromR2OrD1(bucket, row),
    ]);
    let publishHistory: any[] = [];
    try { publishHistory = JSON.parse(row.publish_history_json || '[]'); } catch {}

    return jsonResponse({
      success: true,
      project: {
        id: row.id,
        name: row.name,
        description: row.description || '',
        template: row.template || 'web-react',
        files,
        sizeBytes: Math.max(Number(row.size_bytes || 0), Number(row.r2_bytes || 0) + Number(row.d1_bytes || 0)),
        publishedSlug: row.published_slug || null,
        publishedUrl: row.published_url || null,
        isPublished: Number(row.is_published || 0) === 1,
        accessType: row.access_type || 'public',
        // Ne jamais exposer le hash sha256:... brut dans la réponse API projet
        accessKey: String(row.access_key || '').startsWith('sha256:') ? '' : (row.access_key || ''),
        publishedAt: row.published_at || null,
        publishHistory,
        chatHistory,
        plannerHtml,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    }, 200, origin);
  }

  // ==========================================================================
  // 4. POST /api/studio/projects — Sauvegarde Entreprise R2 (SANS limite 1 Mo) + Index D1 + Quota Utilisateur
  // ==========================================================================
  if (path === '/api/studio/projects' && method === 'POST') {
    const body: any = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return errorResponse('Corps JSON invalide.', 400, origin);
    }

    const projectId = String(body.id || `proj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).trim().slice(0, 80);
    const name = String(body.name || 'Mon Projet').trim().slice(0, 80) || 'Mon Projet';
    const description = String(body.description || '').trim().slice(0, 300);
    const template = String(body.template || 'web-react').trim().slice(0, 40);
    const filesObj = body.files && typeof body.files === 'object' ? body.files : {};
    const fileKeys = Object.keys(filesObj);

    const cleanFiles: Record<string, string> = {};
    for (const k of fileKeys) {
      const cleanPath = String(k).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.\./g, '').trim().slice(0, 240);
      if (!cleanPath) continue;
      if (cleanPath === 'package-lock.json' || cleanPath === 'yarn.lock' || cleanPath === 'pnpm-lock.yaml') continue;
      cleanFiles[cleanPath] = String(filesObj[k] ?? '');
    }

    const existing: any = await db
      .prepare(`
        SELECT id, user_id, files_json, chat_history_json, planner_html,
               r2_workspace_key, r2_chat_key, r2_planner_key, r2_bytes, d1_bytes, size_bytes, created_at
        FROM dkd_studio_projects WHERE id = ? LIMIT 1
      `)
      .bind(projectId)
      .first()
      .catch(() => null);

    if (existing && String(existing.user_id) !== userId) {
      return errorResponse('Accès refusé à ce projet.', 403, origin);
    }

    // Garde-fou anti-perte R2/D1 : ne JAMAIS écraser un projet contenant déjà des fichiers avec `{}`
    // sauf demande explicite (`allowEmptyOverwrite: true`).
    let effectiveFiles = cleanFiles;
    if (existing && !body.allowEmptyOverwrite && Object.keys(cleanFiles).length === 0) {
      const existingFiles = await loadProjectFilesFromR2OrD1(bucket, existing);
      if (Object.keys(existingFiles).length > 0) {
        effectiveFiles = existingFiles;
      }
    }

    // Conserver 100 % des conversations IA (ZÉRO limite à 40 messages !)
    // Seules les propriétés transitoires UI (`snapshotBefore` / duplicate base64 `imagePreview`) sont retirées.
    const incomingChat = Array.isArray(body.chatHistory)
      ? body.chatHistory.map((m: any) => {
          if (!m || typeof m !== 'object') return m;
          const { snapshotBefore: _snap, ...rest } = m;
          if (rest.qaReport && typeof rest.qaReport === 'object' && rest.qaReport.screenshotDataUrl) {
            const { screenshotDataUrl: _ss, ...qaRest } = rest.qaReport;
            return { ...rest, qaReport: qaRest };
          }
          return rest;
        })
      : null;

    let effectiveChat = incomingChat;
    if (existing && (!effectiveChat || effectiveChat.length === 0) && !body.allowEmptyOverwrite) {
      const existingChat = await loadProjectChatFromR2OrD1(bucket, existing);
      if (existingChat.length > 0) {
        effectiveChat = existingChat;
      }
    }
    const finalChat = effectiveChat || [];
    const plannerHtml = String(body.plannerHtml ?? '');

    const filesJson = JSON.stringify(effectiveFiles);
    const chatHistoryJson = JSON.stringify(finalChat);
    const filesBytes = byteLengthUtf8(filesJson);
    const chatBytes = byteLengthUtf8(chatHistoryJson);
    const plannerBytes = byteLengthUtf8(plannerHtml);
    const filesCount = Object.keys(effectiveFiles).length;

    const r2Keys = buildWorkspaceR2Keys(userId, projectId);
    const binariesStats = await measureR2PrefixBytes(bucket, r2Keys.binariesPrefix);

    const d1MetaBytes = byteLengthUtf8(name + description + template) + 256;
    const newR2Bytes = bucket ? filesBytes + chatBytes + plannerBytes + binariesStats.bytes : 0;
    const newD1Bytes = bucket ? d1MetaBytes : d1MetaBytes + filesBytes + chatBytes + plannerBytes;
    const newSizeBytes = newR2Bytes + newD1Bytes;

    const prevBytes = Math.max(
      Number(existing?.size_bytes || 0),
      Number(existing?.r2_bytes || 0) + Number(existing?.d1_bytes || 0)
    );
    const deltaBytes = Math.max(0, newSizeBytes - prevBytes);
    if (deltaBytes > 0) {
      const quota = await checkStorageQuota(userId, deltaBytes);
      if (!quota.allowed) {
        return errorResponse(quota.error || 'Quota de stockage StudyCloud insuffisant.', 413, origin, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    let r2WorkspaceKey = '';
    let r2ChatKey = '';
    let r2PlannerKey = '';
    let d1FilesCol = '{}';
    let d1ChatCol = '[]';
    let d1PlannerCol = '';

    if (bucket) {
      // Stockage Entreprise illimité sur R2 (cloisonné strictement par userId)
      await Promise.all([
        bucket.put(r2Keys.workspaceKey, filesJson, {
          httpMetadata: { contentType: 'application/json; charset=utf-8' },
        }),
        bucket.put(r2Keys.chatKey, chatHistoryJson, {
          httpMetadata: { contentType: 'application/json; charset=utf-8' },
        }),
        plannerHtml
          ? bucket.put(r2Keys.plannerKey, plannerHtml, {
              httpMetadata: { contentType: 'text/html; charset=utf-8' },
            })
          : Promise.resolve(),
      ]);
      r2WorkspaceKey = r2Keys.workspaceKey;
      r2ChatKey = r2Keys.chatKey;
      r2PlannerKey = plannerHtml ? r2Keys.plannerKey : '';
    } else {
      d1FilesCol = filesJson;
      d1ChatCol = chatHistoryJson;
      d1PlannerCol = plannerHtml;
    }

    const nowIso = new Date().toISOString();
    if (existing) {
      await db
        .prepare(`
          UPDATE dkd_studio_projects
          SET name = ?, description = ?, template = ?,
              files_json = ?, chat_history_json = ?, planner_html = ?,
              r2_workspace_key = ?, r2_chat_key = ?, r2_planner_key = ?,
              files_count = ?, r2_bytes = ?, d1_bytes = ?, chat_bytes = ?, size_bytes = ?,
              updated_at = ?
          WHERE id = ? AND user_id = ?
        `)
        .bind(
          name, description, template,
          d1FilesCol, d1ChatCol, d1PlannerCol,
          r2WorkspaceKey, r2ChatKey, r2PlannerKey,
          filesCount, newR2Bytes, newD1Bytes, chatBytes, newSizeBytes,
          nowIso, projectId, userId
        )
        .run();
    } else {
      await db
        .prepare(`
          INSERT INTO dkd_studio_projects
            (id, user_id, name, description, template, files_json, chat_history_json, planner_html,
             r2_workspace_key, r2_chat_key, r2_planner_key, files_count, r2_bytes, d1_bytes, chat_bytes, size_bytes,
             created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          projectId, userId, name, description, template, d1FilesCol, d1ChatCol, d1PlannerCol,
          r2WorkspaceKey, r2ChatKey, r2PlannerKey, filesCount, newR2Bytes, newD1Bytes, chatBytes, newSizeBytes,
          nowIso, nowIso
        )
        .run();
    }

    await syncUserDkdStudioStorageSummary(db, userId, deps.rawEnv);
    waitUntil(recalculateUserStorage(userId).catch(() => {}));

    return jsonResponse({
      success: true,
      projectId,
      filesCount,
      sizeBytes: newSizeBytes,
      r2Bytes: newR2Bytes,
      d1Bytes: newD1Bytes,
      updatedAt: nowIso,
    }, 200, origin);
  }

  // ==========================================================================
  // 5. DELETE /api/studio/projects/:id — Supprimer un projet + tout son R2 + jobs + recalcul stockage
  // ==========================================================================
  if (path.startsWith('/api/studio/projects/') && method === 'DELETE') {
    const projectId = decodeURIComponent(path.slice('/api/studio/projects/'.length)).trim();
    const row: any = await db
      .prepare(`SELECT id, published_slug FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(projectId, userId)
      .first()
      .catch(() => null);

    if (!row) {
      return errorResponse('Projet introuvable.', 404, origin);
    }

    // 1. Nettoyer tous les fichiers R2 du workspace (code, conversations IA, planner, images binaires)
    const r2Keys = buildWorkspaceR2Keys(userId, projectId);
    await deleteR2Prefix(bucket, r2Keys.rootPrefix);

    // 2. Nettoyer le site publié R2 associé s'il existe
    if (row.published_slug) {
      const site: any = await db
        .prepare(`SELECT r2_key FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ? LIMIT 1`)
        .bind(row.published_slug, userId)
        .first()
        .catch(() => null);
      if (site?.r2_key && bucket) {
        await bucket.delete(site.r2_key).catch(() => {});
        const safeUser = String(userId).replace(/\.\./g, '_').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'user';
        await deleteR2Prefix(bucket, `dkd-studio-sites/${safeUser}/${row.published_slug}/`);
      }
      await db
        .prepare(`DELETE FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ?`)
        .bind(row.published_slug, userId)
        .run()
        .catch(() => {});
    }

    // 3. Nettoyer les jobs Agent Delmas liés à ce projet + le projet lui-même
    await db
      .prepare(`DELETE FROM dkd_studio_agent_jobs WHERE project_id = ? AND user_id = ?`)
      .bind(projectId, userId)
      .run()
      .catch(() => {});

    await db
      .prepare(`DELETE FROM dkd_studio_projects WHERE id = ? AND user_id = ?`)
      .bind(projectId, userId)
      .run();

    await syncUserDkdStudioStorageSummary(db, userId, deps.rawEnv);
    waitUntil(recalculateUserStorage(userId).catch(() => {}));

    return jsonResponse({ success: true, deletedId: projectId }, 200, origin);
  }

  // ==========================================================================
  // 6. POST /api/studio/publish — Publication réelle en 1 clic sur R2 (facturée dans le quota stockage)
  // ==========================================================================
  if (path === '/api/studio/publish' && method === 'POST') {
    const body: any = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return errorResponse('Données de publication invalides.', 400, origin);
    }

    const projectId = String(body.projectId || '').trim();
    const compiledHtml = String(body.compiledHtml || '');
    const title = String(body.title || 'Mon Application').trim().slice(0, 80) || 'Mon Application';
    const logo = String(body.logo || '🚀').trim().slice(0, 8);
    const accessType = body.accessType === 'private' ? 'private' : 'public';
    const rawSubmittedKey = accessType === 'private' ? String(body.accessKey || '').trim() : '';
    let accessKey = rawSubmittedKey.startsWith('sha256:') ? '' : rawSubmittedKey.slice(0, 64);
    const requestedSlug = sanitizeSlug(body.slug || title || projectId);

    if (!projectId) {
      return errorResponse('Identifiant de projet manquant.', 400, origin);
    }
    if (!compiledHtml || compiledHtml.length < 40) {
      return errorResponse('Le contenu HTML compilé est vide.', 400, origin);
    }
    if (requestedSlug.length < 3) {
      return errorResponse('Le nom de lien doit contenir au moins 3 caractères (lettres, chiffres ou tirets).', 400, origin);
    }
    if (!bucket) {
      return errorResponse('Stockage R2 temporairement indisponible.', 503, origin);
    }

    const htmlBytes = byteLengthUtf8(compiledHtml);

    const projectRow: any = await db
      .prepare(`SELECT id, published_slug, publish_history_json FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(projectId, userId)
      .first()
      .catch(() => null);

    if (!projectRow) {
      return errorResponse('Projet introuvable. Sauvegardez-le avant de publier.', 404, origin);
    }

    const existingSlugOwner: any = await db
      .prepare(`SELECT user_id, size_bytes, r2_key, access_key FROM dkd_studio_published_sites WHERE slug = ? LIMIT 1`)
      .bind(requestedSlug)
      .first()
      .catch(() => null);
    if (
      accessType === 'private' &&
      !accessKey &&
      existingSlugOwner &&
      String(existingSlugOwner.user_id) === userId &&
      String(existingSlugOwner.access_key || '').trim().length >= 3
    ) {
      accessKey = String(existingSlugOwner.access_key);
    }

    if (existingSlugOwner && String(existingSlugOwner.user_id) !== userId) {
      return errorResponse(`Le lien « ${requestedSlug} » est déjà utilisé par un autre utilisateur. Choisissez un autre nom.`, 409, origin);
    }

    const prevSiteBytes = Number(existingSlugOwner?.size_bytes || 0);
    const deltaBytes = Math.max(0, htmlBytes - prevSiteBytes);
    if (deltaBytes > 0) {
      const quota = await checkStorageQuota(userId, deltaBytes);
      if (!quota.allowed) {
        return errorResponse(quota.error || 'Quota de stockage StudyCloud insuffisant pour publier.', 413, origin, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    // Si l'utilisateur a changé de slug pour ce même projet, nettoyer l'ancien R2
    if (projectRow.published_slug && projectRow.published_slug !== requestedSlug) {
      const oldSite: any = await db
        .prepare(`SELECT r2_key FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ? LIMIT 1`)
        .bind(projectRow.published_slug, userId)
        .first()
        .catch(() => null);
      if (oldSite?.r2_key) {
        await bucket.delete(oldSite.r2_key).catch(() => {});
      }
      await db
        .prepare(`DELETE FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ?`)
        .bind(projectRow.published_slug, userId)
        .run()
        .catch(() => {});
    }

    const r2Key = `dkd-studio-sites/${userId}/${requestedSlug}/index.html`;
    await bucket.put(r2Key, compiledHtml, {
      httpMetadata: { contentType: 'text/html; charset=utf-8' },
    });

    const nowIso = new Date().toISOString();
    const publishedUrl = `${url.origin}/sites/${requestedSlug}`;

    await db
      .prepare(`
        INSERT INTO dkd_studio_published_sites
          (slug, project_id, user_id, title, logo, r2_key, size_bytes, access_type, access_key, is_active, views_count, published_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          project_id = excluded.project_id,
          title = excluded.title,
          logo = excluded.logo,
          r2_key = excluded.r2_key,
          size_bytes = excluded.size_bytes,
          access_type = excluded.access_type,
          access_key = excluded.access_key,
          is_active = 1,
          updated_at = excluded.updated_at
      `)
      .bind(requestedSlug, projectId, userId, title, logo, r2Key, htmlBytes, accessType, accessKey, nowIso, nowIso)
      .run();

    let history: any[] = [];
    try { history = JSON.parse(projectRow.publish_history_json || '[]'); } catch {}
    if (!Array.isArray(history)) history = [];
    history.unshift({
      id: `pub_${Date.now()}`,
      slug: requestedSlug,
      url: publishedUrl,
      title,
      accessType,
      sizeBytes: htmlBytes,
      publishedAt: nowIso,
      status: 'live',
    });
    history = history.slice(0, 20);

    await db
      .prepare(`
        UPDATE dkd_studio_projects
        SET published_slug = ?, published_url = ?, is_published = 1, access_type = ?, access_key = ?,
            published_at = ?, publish_history_json = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `)
      .bind(requestedSlug, publishedUrl, accessType, accessKey, nowIso, JSON.stringify(history), nowIso, projectId, userId)
      .run();

    await syncUserDkdStudioStorageSummary(db, userId, deps.rawEnv);
    waitUntil(recalculateUserStorage(userId).catch(() => {}));

    return jsonResponse({
      success: true,
      slug: requestedSlug,
      publishedUrl,
      sizeBytes: htmlBytes,
      publishedAt: nowIso,
      publishHistory: history,
    }, 200, origin);
  }

  // ==========================================================================
  // 7. POST /api/studio/unpublish — Retirer un site d'Internet
  // ==========================================================================
  if (path === '/api/studio/unpublish' && method === 'POST') {
    const body: any = await request.json().catch(() => null);
    const projectId = String(body?.projectId || '').trim();
    if (!projectId) {
      return errorResponse('Identifiant de projet manquant.', 400, origin);
    }

    const projectRow: any = await db
      .prepare(`SELECT id, published_slug, publish_history_json FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(projectId, userId)
      .first()
      .catch(() => null);

    if (!projectRow) {
      return errorResponse('Projet introuvable.', 404, origin);
    }

    if (projectRow.published_slug) {
      const site: any = await db
        .prepare(`SELECT r2_key FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ? LIMIT 1`)
        .bind(projectRow.published_slug, userId)
        .first()
        .catch(() => null);
      if (bucket) {
        if (site?.r2_key) {
          await bucket.delete(site.r2_key).catch(() => {});
        }
        const safeUser = String(userId).replace(/\.\./g, '_').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'user';
        // Supprimer l'intégralité des fichiers publiés (HTML + assets Vite JS/CSS/images)
        await deleteR2Prefix(bucket, `dkd-studio-sites/${safeUser}/${projectRow.published_slug}/`).catch(() => {});
        await deleteR2Prefix(bucket, `dkd-studio-sites/${userId}/${projectRow.published_slug}/`).catch(() => {});
      }
      await db
        .prepare(`UPDATE dkd_studio_published_sites SET is_active = 0, size_bytes = 0, updated_at = ? WHERE slug = ? AND user_id = ?`)
        .bind(new Date().toISOString(), projectRow.published_slug, userId)
        .run()
        .catch(() => {});
    }

    let history: any[] = [];
    try { history = JSON.parse(projectRow.publish_history_json || '[]'); } catch {}
    if (!Array.isArray(history)) history = [];
    history.unshift({
      id: `unpub_${Date.now()}`,
      slug: projectRow.published_slug || '',
      url: '',
      title: 'Site retiré d\'Internet',
      accessType: 'offline',
      sizeBytes: 0,
      publishedAt: new Date().toISOString(),
      status: 'removed',
    });

    await db
      .prepare(`
        UPDATE dkd_studio_projects
        SET is_published = 0, publish_history_json = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `)
      .bind(JSON.stringify(history.slice(0, 20)), new Date().toISOString(), projectId, userId)
      .run();

    await syncUserDkdStudioStorageSummary(db, userId, deps.rawEnv);
    waitUntil(recalculateUserStorage(userId).catch(() => {}));

    return jsonResponse({ success: true, publishHistory: history.slice(0, 20) }, 200, origin);
  }

  return errorResponse('Route DKD Studio introuvable.', 404, origin);
}
