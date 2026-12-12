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
          files_json TEXT NOT NULL,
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
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `)
      .run();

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

async function syncUserDkdStudioStorageSummary(db: any, userId: string): Promise<void> {
  if (!db || !userId) return;
  try {
    const [projStats, siteStats]: any[] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as totalBytes FROM dkd_studio_projects WHERE user_id = ?`)
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, totalBytes: 0 })),
      db
        .prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as totalBytes FROM dkd_studio_published_sites WHERE user_id = ? AND is_active = 1`)
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, totalBytes: 0 })),
    ]);

    const projectsCount = Number(projStats?.cnt || 0);
    const publishedCount = Number(siteStats?.cnt || 0);
    const totalBytes = Number(projStats?.totalBytes || 0) + Number(siteStats?.totalBytes || 0);
    const studioKey = `sc_ide_${userId}`;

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
      .bind(studioKey, userId, projectsCount, publishedCount, totalBytes)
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
  <form class="card" method="GET">
    <div class="head">
      <div class="logo">${escapeHtml(logo || '🔒')}</div>
      <div>
        <h1>${escapeHtml(title)}</h1>
        <div class="sub">Application privée — DKD Studio</div>
      </div>
    </div>
    ${wrongKey ? '<div class="err">Clé d\'accès incorrecte. Veuillez réessayer.</div>' : ''}
    <input type="password" name="key" placeholder="Entrez la clé d'accès..." required autofocus />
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
  // 1. PUBLIC SITE HOSTING : GET /sites/:slug
  // ==========================================================================
  if (method === 'GET' && path.startsWith('/sites/')) {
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

    if (site.access_type === 'private' && site.access_key) {
      const providedKey = String(url.searchParams.get('key') || '').trim();
      if (providedKey !== String(site.access_key)) {
        return new Response(renderPrivateKeyGateHtml(site.title || slug, site.logo || '🔒', providedKey.length > 0), {
          status: 401,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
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

    const htmlBody = await obj.text();
    // Isolation XSS maximale : `sandbox` sans `allow-same-origin` place le site dans une origine opaque
    // (le code publié par un étudiant ne peut jamais lire les cookies/sessions d'api-worker.dkd-technologies.com).
    return new Response(htmlBody, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'public, max-age=30',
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

  // ==========================================================================
  // 2. GET /api/studio/projects — Liste des projets de l'utilisateur
  // ==========================================================================
  if (path === '/api/studio/projects' && method === 'GET') {
    const rows = await db
      .prepare(`
        SELECT id, name, description, template, size_bytes, published_slug, published_url,
               is_published, access_type, published_at, created_at, updated_at, files_json
        FROM dkd_studio_projects
        WHERE user_id = ?
        ORDER BY updated_at DESC
        LIMIT 50
      `)
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));

    const projects = (rows.results || []).map((r: any) => {
      let filesCount = 0;
      try {
        const parsed = JSON.parse(r.files_json || '{}');
        filesCount = Object.keys(parsed || {}).length;
      } catch {}
      return {
        id: r.id,
        name: r.name,
        description: r.description || '',
        template: r.template || 'web-react',
        sizeBytes: Number(r.size_bytes || 0),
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
  // 3. GET /api/studio/projects/:id — Charger un projet complet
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

    let files: Record<string, string> = {};
    let chatHistory: any[] = [];
    let publishHistory: any[] = [];
    try { files = JSON.parse(row.files_json || '{}'); } catch {}
    try { chatHistory = JSON.parse(row.chat_history_json || '[]'); } catch {}
    try { publishHistory = JSON.parse(row.publish_history_json || '[]'); } catch {}

    return jsonResponse({
      success: true,
      project: {
        id: row.id,
        name: row.name,
        description: row.description || '',
        template: row.template || 'web-react',
        files,
        sizeBytes: Number(row.size_bytes || 0),
        publishedSlug: row.published_slug || null,
        publishedUrl: row.published_url || null,
        isPublished: Number(row.is_published || 0) === 1,
        accessType: row.access_type || 'public',
        accessKey: row.access_key || '',
        publishedAt: row.published_at || null,
        publishHistory,
        chatHistory,
        plannerHtml: row.planner_html || '',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    }, 200, origin);
  }

  // ==========================================================================
  // 4. POST /api/studio/projects — Créer / sauvegarder un projet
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

    if (fileKeys.length > 150) {
      return errorResponse('Un projet DKD Studio peut contenir au maximum 150 fichiers.', 400, origin);
    }

    const cleanFiles: Record<string, string> = {};
    for (const k of fileKeys) {
      const cleanPath = String(k).replace(/^\/+/, '').replace(/\.\./g, '').trim().slice(0, 180);
      if (!cleanPath) continue;
      if (cleanPath === 'package-lock.json' || cleanPath === 'yarn.lock' || cleanPath === 'pnpm-lock.yaml') continue;
      cleanFiles[cleanPath] = String(filesObj[k] ?? '');
    }

    const existing: any = await db
      .prepare(`SELECT id, user_id, files_json, size_bytes, created_at FROM dkd_studio_projects WHERE id = ? LIMIT 1`)
      .bind(projectId)
      .first()
      .catch(() => null);

    if (existing && String(existing.user_id) !== userId) {
      return errorResponse('Accès refusé à ce projet.', 403, origin);
    }

    // Garde-fou anti-perte D1 : ne JAMAIS écraser un projet contenant déjà des fichiers avec un objet vide `{}`
    // sauf demande explicite (`allowEmptyOverwrite: true`).
    let effectiveFiles = cleanFiles;
    if (existing?.files_json && !body.allowEmptyOverwrite) {
      try {
        const existingFiles = JSON.parse(existing.files_json || '{}');
        if (existingFiles && typeof existingFiles === 'object') {
          const existingCount = Object.keys(existingFiles).length;
          const incomingCount = Object.keys(cleanFiles).length;
          if (existingCount > 0 && incomingCount === 0) {
            effectiveFiles = existingFiles;
          }
        }
      } catch {}
    }

    const filesJson = JSON.stringify(effectiveFiles);
    if (byteLengthUtf8(filesJson) > 1_800_000) {
      return errorResponse('La taille maximale par projet est de 1,8 Mo.', 413, origin);
    }

    // Ne jamais stocker de grosses captures base64 dans chat_history_json D1 (risque SQLITE_TOOBIG > 1 Mo)
    const chatHistory = Array.isArray(body.chatHistory)
      ? body.chatHistory.slice(-40).map((m: any) => {
          if (!m || typeof m !== 'object') return m;
          const { imagePreview: _img, snapshotBefore: _snap, ...rest } = m;
          if (rest.qaReport && typeof rest.qaReport === 'object' && rest.qaReport.screenshotDataUrl) {
            const { screenshotDataUrl: _ss, ...qaRest } = rest.qaReport;
            return { ...rest, qaReport: qaRest };
          }
          return rest;
        })
      : [];
    const chatHistoryJson = JSON.stringify(chatHistory);
    const plannerHtml = String(body.plannerHtml || '').slice(0, 120_000);
    const newSizeBytes = byteLengthUtf8(filesJson) + byteLengthUtf8(chatHistoryJson) + byteLengthUtf8(plannerHtml);

    const prevBytes = Number(existing?.size_bytes || 0);
    const deltaBytes = Math.max(0, newSizeBytes - prevBytes);
    if (deltaBytes > 0) {
      const quota = await checkStorageQuota(userId, deltaBytes);
      if (!quota.allowed) {
        return errorResponse(quota.error || 'Quota de stockage StudyCloud insuffisant.', 413, origin, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    const nowIso = new Date().toISOString();
    if (existing) {
      await db
        .prepare(`
          UPDATE dkd_studio_projects
          SET name = ?, description = ?, template = ?, files_json = ?, size_bytes = ?,
              chat_history_json = ?, planner_html = ?, updated_at = ?
          WHERE id = ? AND user_id = ?
        `)
        .bind(name, description, template, filesJson, newSizeBytes, chatHistoryJson, plannerHtml, nowIso, projectId, userId)
        .run();
    } else {
      await db
        .prepare(`
          INSERT INTO dkd_studio_projects
            (id, user_id, name, description, template, files_json, size_bytes, chat_history_json, planner_html, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(projectId, userId, name, description, template, filesJson, newSizeBytes, chatHistoryJson, plannerHtml, nowIso, nowIso)
        .run();
    }

    await syncUserDkdStudioStorageSummary(db, userId);
    waitUntil(recalculateUserStorage(userId).catch(() => {}));

    return jsonResponse({
      success: true,
      projectId,
      sizeBytes: newSizeBytes,
      updatedAt: nowIso,
    }, 200, origin);
  }

  // ==========================================================================
  // 5. DELETE /api/studio/projects/:id — Supprimer un projet + site R2 associé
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

    if (row.published_slug) {
      const site: any = await db
        .prepare(`SELECT r2_key FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ? LIMIT 1`)
        .bind(row.published_slug, userId)
        .first()
        .catch(() => null);
      if (site?.r2_key && bucket) {
        await bucket.delete(site.r2_key).catch(() => {});
      }
      await db
        .prepare(`DELETE FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ?`)
        .bind(row.published_slug, userId)
        .run()
        .catch(() => {});
    }

    await db
      .prepare(`DELETE FROM dkd_studio_projects WHERE id = ? AND user_id = ?`)
      .bind(projectId, userId)
      .run();

    await syncUserDkdStudioStorageSummary(db, userId);
    waitUntil(recalculateUserStorage(userId).catch(() => {}));

    return jsonResponse({ success: true, deletedId: projectId }, 200, origin);
  }

  // ==========================================================================
  // 6. POST /api/studio/publish — Publication réelle en 1 clic sur R2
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
    const accessKey = accessType === 'private' ? String(body.accessKey || '').trim().slice(0, 64) : '';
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
    if (htmlBytes > 2_500_000) {
      return errorResponse('Le site compilé dépasse la limite de 2,5 Mo.', 413, origin);
    }

    const projectRow: any = await db
      .prepare(`SELECT id, published_slug, publish_history_json FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(projectId, userId)
      .first()
      .catch(() => null);

    if (!projectRow) {
      return errorResponse('Projet introuvable. Sauvegardez-le avant de publier.', 404, origin);
    }

    const existingSlugOwner: any = await db
      .prepare(`SELECT user_id, size_bytes, r2_key FROM dkd_studio_published_sites WHERE slug = ? LIMIT 1`)
      .bind(requestedSlug)
      .first()
      .catch(() => null);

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

    await syncUserDkdStudioStorageSummary(db, userId);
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
      if (site?.r2_key && bucket) {
        await bucket.delete(site.r2_key).catch(() => {});
      }
      await db
        .prepare(`UPDATE dkd_studio_published_sites SET is_active = 0, updated_at = ? WHERE slug = ? AND user_id = ?`)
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

    await syncUserDkdStudioStorageSummary(db, userId);
    waitUntil(recalculateUserStorage(userId).catch(() => {}));

    return jsonResponse({ success: true, publishHistory: history.slice(0, 20) }, 200, origin);
  }

  return errorResponse('Route DKD Studio introuvable.', 404, origin);
}
