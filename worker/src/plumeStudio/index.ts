/**
 * ============================================================================
 * PLUME STUDIO — ROUTEUR CLOUDFLARE WORKER (/api/plume/*)
 * ============================================================================
 * - 100 % D1 + R2 lié au compte StudyCloud (`user_id` strict sur chaque requête)
 * - Facturation crédits IA + stockage StudyCloud (quota check + recalculate)
 * - 5 routes IA SDK unifié + CRUD Projets / Versions / Binaires PDF-DOCX / Visuels / Chat / Notes
 */
import { checkUserAppAccess } from '../paystackBilling';
import { getPlumeAiCreditsBreakdown } from './credits';
import {
  ALLOWED_PLUME_CATEGORIES,
  PLUME_JSON_CONTRACT_HINT,
  attachIdsToCreativeDocument,
  executePlumeAiCall,
  extractJsonObjectFromAiText,
  resolvePlumeAiModels,
  sanitizePlumeSvg,
  serializePlumeModelForClient,
} from './aiEngine';
import { computePlumeStudioStorageForOwner, ensurePlumeStudioSchema } from './schema';
import {
  buildPlumeArmsSystemPrompt,
  buildPlumeNativeTools,
  createPlumeActionsStreamFilter,
  extractPlumeActionsFromReply,
  mergePlumeActions,
} from './plumeActions';
import {
  buildRichDocumentHtml,
  compileCreativeDocToDocx,
  detectRasterDimensions,
  extractDocxEmbeddedImages,
  type CompilerCreativeDocument,
  type ResolvedImageBinary,
} from './ooxmlCompiler';
import {
  compileCreativeDocFallbackPdf,
  renderHtmlToPdfViaCloudflareBrowser,
} from './browserPdfRenderer';
import {
  convertDocxToPdfViaOfficeEngine,
  isOfficeEngineConfigured,
} from './officeEngineBridge';
import {
  auditAndNormalizeDocumentBeforeRender,
  runDocumentQualityAudit,
} from './documentQaLoop';

export { computePlumeStudioStorageForOwner, ensurePlumeStudioSchema };

export interface PlumeStudioDeps {
  db: any;
  bucket?: any;
  rawEnv: any;
  origin: string;
  jwtSecret: string;
  getAuthUser: (request: Request) => Promise<{ userId?: string; id?: string; email?: string; name?: string } | null>;
  corsHeaders: (origin: string) => Record<string, string>;
  jsonResponse: (data: any, status: number, origin: string) => Response;
  errorResponse: (message: string, status: number, origin: string, extra?: Record<string, any>) => Response;
  checkStorageQuota?: (uid: string, incomingBytes?: number) => Promise<any>;
  recalculateUserStorage?: (uid: string) => Promise<any>;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const ALLOWED_ASPECT_RATIOS = new Set(['3:4', '16:9', '1:1']);
const MAX_BINARY_BYTES = 24 * 1024 * 1024; // 24 Mo max par document PDF/DOCX importé
const MAX_ASSET_BYTES = 6 * 1024 * 1024;

function ok(deps: PlumeStudioDeps, data: any, status = 200): Response {
  return deps.jsonResponse(data, status, deps.origin);
}

function fail(deps: PlumeStudioDeps, message: string, status = 400, extra?: Record<string, any>): Response {
  return deps.errorResponse(message, status, deps.origin, extra);
}

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

async function signAssetHmac(assetId: string, userId: string, exp: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret || 'studycloud-plume-fallback'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${assetId}:${userId}:${exp}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

function verifyBinaryMagic(bytes: Uint8Array): 'pdf' | 'docx' | null {
  if (bytes.length < 4) return null;
  // PDF: %PDF
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  // DOCX (ZIP): PK\x03\x04
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'docx';
  return null;
}

function detectImageBytesMime(bytes: Uint8Array): string | null {
  if (bytes.length < 8) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  const head = new TextDecoder().decode(bytes.slice(0, 200)).trim();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function hydrateProjectRow(
  db: any,
  row: any,
  apiOrigin: string,
  jwtSecret: string,
  includeDetails = true
) {
  let doc: any = undefined;
  if (row.document_json) {
    try {
      doc = JSON.parse(String(row.document_json));
    } catch {}
  }

  let customVersions: any[] = [];
  let assets: any[] = [];
  if (includeDetails) {
    const [verRes, assetRes] = await Promise.all([
      db
        .prepare('SELECT * FROM plume_project_versions WHERE user_id = ? AND project_id = ? ORDER BY created_at DESC')
        .bind(row.user_id, row.id)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare('SELECT * FROM plume_assets WHERE user_id = ? AND project_id = ? ORDER BY created_at DESC')
        .bind(row.user_id, row.id)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    customVersions = (verRes?.results || []).map((v: any) => {
      let parsed: any = undefined;
      try {
        parsed = JSON.parse(String(v.document_json || '{}'));
      } catch {}
      if (parsed && typeof parsed === 'object' && parsed.__plumeVersionKind) {
        return {
          id: String(v.id),
          label: String(v.label || 'Version'),
          description: String(v.description || ''),
          createdAt: String(v.created_at || ''),
          kind: String(parsed.__plumeVersionKind),
          document: parsed.document || undefined,
          faithfulData: parsed.faithfulData || { overlays: [], insertedPages: [], wordPatches: [] },
        };
      }
      return {
        id: String(v.id),
        label: String(v.label || 'Version'),
        description: String(v.description || ''),
        createdAt: String(v.created_at || ''),
        kind: 'creative',
        document: parsed,
      };
    });

    const exp = Math.floor(Date.now() / 1000) + 86400; // 24h signed asset URL
    assets = await Promise.all(
      (assetRes?.results || []).map(async (a: any) => {
        const sig = await signAssetHmac(String(a.id), String(row.user_id), exp, jwtSecret);
        const signedUrl = `${apiOrigin}/api/plume/assets/${encodeURIComponent(a.id)}?u=${encodeURIComponent(
          row.user_id
        )}&exp=${exp}&sig=${sig}`;
        return {
          id: String(a.id),
          label: String(a.label || 'Visuel'),
          prompt: String(a.prompt || ''),
          dataUrl: signedUrl,
          aspectRatio: String(a.aspect_ratio || '16:9'),
          createdAt: String(a.created_at || ''),
        };
      })
    );
  }

  return {
    id: String(row.id),
    title: String(row.title || 'Sans titre'),
    subtitle: String(row.subtitle || ''),
    category: String(row.category || 'rapport'),
    mode: String(row.mode || 'creative'),
    pageCount: Number(row.page_count || 1),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    pinned: Number(row.pinned || 0) === 1,
    fileName: row.file_name ? String(row.file_name) : undefined,
    sourceFormat: row.source_format ? String(row.source_format) : undefined,
    hasBinary: Boolean(row.r2_binary_key),
    binarySizeBytes: Number(row.r2_binary_size || 0),
    thumbnailDataUrl: row.thumbnail_url ? String(row.thumbnail_url) : undefined,
    document: doc,
    assets,
    customVersions,
    activeCustomVersionId: row.active_version_id ? String(row.active_version_id) : null,
  };
}

export async function handlePlumeStudioRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  deps: PlumeStudioDeps
): Promise<Response | null> {
  if (!path.startsWith('/api/plume/')) return null;

  await ensurePlumeStudioSchema(deps.db);

  // --------------------------------------------------------------------------
  // 0. LECTURE SIGNÉE D'UN ASSET VISUEL R2 (/api/plume/assets/:assetId?u=&exp=&sig=)
  // --------------------------------------------------------------------------
  const assetGet = path.match(/^\/api\/plume\/assets\/([^/]+)$/);
  if (assetGet && method === 'GET') {
    const assetId = decodeURIComponent(assetGet[1]);
    const uParam = String(url.searchParams.get('u') || '').trim();
    const exp = Number(url.searchParams.get('exp') || 0);
    const sig = String(url.searchParams.get('sig') || '').trim();

    let authorizedUserId = '';
    if (uParam && exp > Math.floor(Date.now() / 1000) && sig) {
      const expected = await signAssetHmac(assetId, uParam, exp, deps.jwtSecret);
      if (sig === expected) authorizedUserId = uParam;
    }
    if (!authorizedUserId) {
      const scUser = await deps.getAuthUser(request).catch(() => null);
      authorizedUserId = String(scUser?.userId || scUser?.id || '').trim();
    }
    if (!authorizedUserId) return fail(deps, 'Accès média non autorisé.', 401);

    const row = await deps.db
      .prepare('SELECT * FROM plume_assets WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(assetId, authorizedUserId)
      .first()
      .catch(() => null);
    if (!row || !deps.bucket) return fail(deps, 'Visuel introuvable.', 404);

    const obj = await deps.bucket.get(String(row.r2_key)).catch(() => null);
    if (!obj) return fail(deps, 'Fichier R2 introuvable.', 404);
    const headers = new Headers(deps.corsHeaders(deps.origin));
    headers.set('Content-Type', String(row.mime_type || obj.httpMetadata?.contentType || 'image/svg+xml'));
    headers.set('Cache-Control', 'private, max-age=3600');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // 0b. TÉLÉCHARGEMENT SIGNÉ D'UN ARTEFACT COMPILÉ SERVEUR (.pdf / .docx)
  // --------------------------------------------------------------------------
  const compiledGet = path.match(/^\/api\/plume\/compiled\/([^/]+)$/);
  if (compiledGet && method === 'GET') {
    const artifactId = decodeURIComponent(compiledGet[1]);
    const uParam = String(url.searchParams.get('u') || '').trim();
    const exp = Number(url.searchParams.get('exp') || 0);
    const sig = String(url.searchParams.get('sig') || '').trim();

    let authorizedUserId = '';
    if (uParam && exp > Math.floor(Date.now() / 1000) && sig) {
      const expected = await signAssetHmac(`compiled:${artifactId}`, uParam, exp, deps.jwtSecret);
      if (sig === expected) authorizedUserId = uParam;
    }
    if (!authorizedUserId) {
      const scUser = await deps.getAuthUser(request).catch(() => null);
      authorizedUserId = String(scUser?.userId || scUser?.id || '').trim();
    }
    if (!authorizedUserId) return fail(deps, 'Accès document compilé non autorisé.', 401);

    const row = await deps.db
      .prepare('SELECT * FROM plume_compiled_artifacts WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(artifactId, authorizedUserId)
      .first()
      .catch(() => null);
    if (!row || !deps.bucket) return fail(deps, 'Document compilé introuvable.', 404);

    const obj = await deps.bucket.get(String(row.r2_key)).catch(() => null);
    if (!obj) return fail(deps, 'Fichier R2 compilé introuvable.', 404);

    const safeFileName = String(row.file_name || 'Plume_Studio.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const headers = new Headers(deps.corsHeaders(deps.origin));
    headers.set('Content-Type', String(row.mime_type || 'application/pdf'));
    headers.set('Content-Disposition', `attachment; filename="${safeFileName}"`);
    headers.set('Cache-Control', 'private, max-age=1800');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // AUTHENTIFICATION STUDYCLOUD + CONTRÔLE MONÉTISATION OBLIGATOIRE
  // --------------------------------------------------------------------------
  const scUser = await deps.getAuthUser(request).catch(() => null);
  const userId = String(scUser?.userId || scUser?.id || '').trim();
  if (!userId) return fail(deps, 'Authentification StudyCloud requise.', 401);

  try {
    const access = await checkUserAppAccess(deps.db, userId, 'plume_studio');
    if (access && access.allowed === false) {
      return ok(
        deps,
        {
          error: access.reason || 'Abonnement requis pour accéder à Plume Studio.',
          code: 'APP_ACCESS_DENIED',
          app_key: 'plume_studio',
        },
        403
      );
    }
  } catch {
    // Non bloquant en environnement de test sans table app_monetization
  }

  // --------------------------------------------------------------------------
  // 1. MODÈLES IA CONFIGURÉS + SOLDE CRÉDITS UTILISATEUR
  // --------------------------------------------------------------------------
  if (path === '/api/plume/ai/models' && method === 'GET') {
    const [{ models }, breakdown] = await Promise.all([
      resolvePlumeAiModels(deps.db, deps.rawEnv),
      getPlumeAiCreditsBreakdown(deps.db, userId),
    ]);
    return ok(deps, {
      app_id: 'plume-studio',
      models: models.map(serializePlumeModelForClient),
      credits: {
        remaining: breakdown.creditsBalance,
        paid: breakdown.purchasedRemaining,
        free: breakdown.giftRemaining,
      },
    });
  }

  // --------------------------------------------------------------------------
  // 2. CRUD PROJETS 100 % D1 + R2 (PERSISTANCE MULTI-APPAREILS)
  // --------------------------------------------------------------------------
  if (path === '/api/plume/projects' && method === 'GET') {
    const [projRes, breakdown] = await Promise.all([
      deps.db
        .prepare('SELECT * FROM plume_projects WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC LIMIT 120')
        .bind(userId)
        .all()
        .catch(() => ({ results: [] })),
      getPlumeAiCreditsBreakdown(deps.db, userId),
    ]);
    const projects = await Promise.all(
      (projRes?.results || []).map((r: any) => hydrateProjectRow(deps.db, r, url.origin, deps.jwtSecret, true))
    );
    return ok(deps, {
      projects,
      credits: {
        remaining: breakdown.creditsBalance,
        paid: breakdown.purchasedRemaining,
        free: breakdown.giftRemaining,
      },
    });
  }

  if (path === '/api/plume/projects' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const id = typeof body.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(body.id) ? body.id : genId('plm');
    const title = String(body.title || body.document?.title || 'Nouveau document').trim().slice(0, 180);
    const subtitle = String(body.subtitle || body.document?.subtitle || '').trim().slice(0, 320);
    const category = String(body.category || body.document?.category || 'rapport').slice(0, 32);
    const mode =
      body.mode === 'pdf-imported'
        ? 'pdf-imported'
        : body.mode === 'docx-imported'
          ? 'docx-imported'
          : 'creative';
    const pageCount = Math.max(1, Math.min(2000, Math.round(Number(body.pageCount || 1))));
    const docJson = body.document ? JSON.stringify(body.document) : '';
    const thumb = typeof body.thumbnailDataUrl === 'string' ? body.thumbnailDataUrl.slice(0, 450_000) : '';

    if (deps.checkStorageQuota && docJson.length > 0) {
      const q = await deps.checkStorageQuota(userId, docJson.length + thumb.length).catch(() => ({ allowed: true }));
      if (q && q.allowed === false) {
        return fail(deps, q.error || 'Quota de stockage StudyCloud atteint.', 413, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    await deps.db
      .prepare(
        `INSERT INTO plume_projects (
          id, user_id, title, subtitle, category, mode, page_count, pinned,
          file_name, source_format, thumbnail_url, document_json, active_version_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          subtitle = excluded.subtitle,
          category = excluded.category,
          page_count = excluded.page_count,
          pinned = excluded.pinned,
          thumbnail_url = CASE WHEN excluded.thumbnail_url != '' THEN excluded.thumbnail_url ELSE plume_projects.thumbnail_url END,
          document_json = CASE WHEN excluded.document_json != '' THEN excluded.document_json ELSE plume_projects.document_json END,
          active_version_id = excluded.active_version_id,
          updated_at = CURRENT_TIMESTAMP
        WHERE plume_projects.user_id = excluded.user_id`
      )
      .bind(
        id,
        userId,
        title,
        subtitle,
        category,
        mode,
        pageCount,
        body.pinned ? 1 : 0,
        String(body.fileName || '').slice(0, 180),
        String(body.sourceFormat || '').slice(0, 16),
        thumb,
        docJson,
        String(body.activeCustomVersionId || '').slice(0, 64)
      )
      .run();

    // Synchroniser les versions éventuellement envoyées (créatives OU fidèles pdf-overlay / docx-faithful)
    if (Array.isArray(body.customVersions)) {
      for (const v of body.customVersions.slice(0, 20)) {
        if (!v?.id || (!v?.document && !v?.faithfulData)) continue;
        const payloadJson =
          v.kind === 'pdf-overlay' || v.kind === 'docx-faithful' || v.faithfulData
            ? JSON.stringify({
                __plumeVersionKind: v.kind || 'pdf-overlay',
                faithfulData: v.faithfulData || { overlays: [], insertedPages: [], wordPatches: [] },
                document: v.document || null,
              })
            : JSON.stringify(v.document);
        await deps.db
          .prepare(
            `INSERT INTO plume_project_versions (id, user_id, project_id, label, description, document_json)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET label = excluded.label, description = excluded.description, document_json = excluded.document_json
             WHERE plume_project_versions.user_id = excluded.user_id`
          )
          .bind(
            String(v.id).slice(0, 64),
            userId,
            id,
            String(v.label || 'Version').slice(0, 80),
            String(v.description || '').slice(0, 320),
            payloadJson
          )
          .run()
          .catch(() => {});
      }
    }

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    const row = await deps.db
      .prepare('SELECT * FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(id, userId)
      .first();
    if (!row) return fail(deps, 'Impossible d’enregistrer ce projet (identifiant réservé).', 403);
    const project = await hydrateProjectRow(deps.db, row, url.origin, deps.jwtSecret, true);
    return ok(deps, { project }, 201);
  }

  const projMatch = path.match(/^\/api\/plume\/projects\/([^/]+)$/);
  if (projMatch && method === 'GET') {
    const projId = decodeURIComponent(projMatch[1]);
    const row = await deps.db
      .prepare('SELECT * FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!row) return fail(deps, 'Projet introuvable.', 404);
    const project = await hydrateProjectRow(deps.db, row, url.origin, deps.jwtSecret, true);
    return ok(deps, { project });
  }

  if (projMatch && method === 'PUT') {
    const projId = decodeURIComponent(projMatch[1]);
    const existing = await deps.db
      .prepare('SELECT * FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Projet introuvable.', 404);

    const body: any = await request.json().catch(() => ({}));
    const nextDocJson = body.document !== undefined ? JSON.stringify(body.document) : String(existing.document_json || '');
    const nextThumb =
      typeof body.thumbnailDataUrl === 'string' ? body.thumbnailDataUrl.slice(0, 450_000) : String(existing.thumbnail_url || '');

    await deps.db
      .prepare(
        `UPDATE plume_projects SET
          title = ?, subtitle = ?, category = ?, page_count = ?, pinned = ?,
          thumbnail_url = ?, document_json = ?, active_version_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        String(body.title ?? existing.title).trim().slice(0, 180) || existing.title,
        String(body.subtitle ?? existing.subtitle ?? '').trim().slice(0, 320),
        String(body.category ?? existing.category).slice(0, 32),
        body.pageCount !== undefined ? Math.max(1, Math.min(2000, Math.round(Number(body.pageCount)))) : existing.page_count,
        body.pinned !== undefined ? (body.pinned ? 1 : 0) : existing.pinned,
        nextThumb,
        nextDocJson,
        body.activeCustomVersionId !== undefined ? String(body.activeCustomVersionId || '').slice(0, 64) : existing.active_version_id,
        projId,
        userId
      )
      .run();

    if (Array.isArray(body.customVersions)) {
      const keptIds: string[] = [];
      for (const v of body.customVersions.slice(0, 20)) {
        if (!v?.id || (!v?.document && !v?.faithfulData)) continue;
        const vid = String(v.id).slice(0, 64);
        keptIds.push(vid);
        const payloadJson =
          v.kind === 'pdf-overlay' || v.kind === 'docx-faithful' || v.faithfulData
            ? JSON.stringify({
                __plumeVersionKind: v.kind || 'pdf-overlay',
                faithfulData: v.faithfulData || { overlays: [], insertedPages: [], wordPatches: [] },
                document: v.document || null,
              })
            : JSON.stringify(v.document);
        await deps.db
          .prepare(
            `INSERT INTO plume_project_versions (id, user_id, project_id, label, description, document_json)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET label = excluded.label, description = excluded.description, document_json = excluded.document_json
             WHERE plume_project_versions.user_id = excluded.user_id`
          )
          .bind(
            vid,
            userId,
            projId,
            String(v.label || 'Version').slice(0, 80),
            String(v.description || '').slice(0, 320),
            payloadJson
          )
          .run()
          .catch(() => {});
      }
      if (keptIds.length === 0) {
        await deps.db
          .prepare('DELETE FROM plume_project_versions WHERE user_id = ? AND project_id = ?')
          .bind(userId, projId)
          .run()
          .catch(() => {});
      } else {
        const ph = keptIds.map(() => '?').join(',');
        await deps.db
          .prepare(`DELETE FROM plume_project_versions WHERE user_id = ? AND project_id = ? AND id NOT IN (${ph})`)
          .bind(userId, projId, ...keptIds)
          .run()
          .catch(() => {});
      }
    }

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    const updated = await deps.db
      .prepare('SELECT * FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first();
    const project = await hydrateProjectRow(deps.db, updated, url.origin, deps.jwtSecret, true);
    return ok(deps, { project });
  }

  if (projMatch && method === 'DELETE') {
    const projId = decodeURIComponent(projMatch[1]);
    const existing = await deps.db
      .prepare('SELECT id, r2_binary_key FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Projet introuvable.', 404);

    const [assetsRes, compiledRes] = await Promise.all([
      deps.db
        .prepare('SELECT r2_key FROM plume_assets WHERE user_id = ? AND project_id = ?')
        .bind(userId, projId)
        .all()
        .catch(() => ({ results: [] })),
      deps.db
        .prepare('SELECT r2_key FROM plume_compiled_artifacts WHERE user_id = ? AND project_id = ?')
        .bind(userId, projId)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    if (deps.bucket) {
      if (existing.r2_binary_key) {
        await deps.bucket.delete(String(existing.r2_binary_key)).catch(() => {});
      }
      for (const a of (assetsRes?.results || []) as any[]) {
        if (a.r2_key) await deps.bucket.delete(String(a.r2_key)).catch(() => {});
      }
      for (const c of (compiledRes?.results || []) as any[]) {
        if (c.r2_key) await deps.bucket.delete(String(c.r2_key)).catch(() => {});
      }
    }

    await Promise.all([
      deps.db.prepare('DELETE FROM plume_project_versions WHERE user_id = ? AND project_id = ?').bind(userId, projId).run(),
      deps.db.prepare('DELETE FROM plume_assets WHERE user_id = ? AND project_id = ?').bind(userId, projId).run(),
      deps.db.prepare('DELETE FROM plume_compiled_artifacts WHERE user_id = ? AND project_id = ?').bind(userId, projId).run(),
      deps.db.prepare('DELETE FROM plume_chat_messages WHERE user_id = ? AND project_id = ?').bind(userId, projId).run(),
      deps.db.prepare('DELETE FROM plume_notes WHERE user_id = ? AND project_id = ?').bind(userId, projId).run(),
      deps.db.prepare('DELETE FROM plume_projects WHERE user_id = ? AND id = ?').bind(userId, projId).run(),
    ]);

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }
    return ok(deps, { ok: true, id: projId });
  }

  // --------------------------------------------------------------------------
  // 3. UPLOAD & LECTURE BINAIRES IMPORTÉS PDF/DOCX EN R2 (LIÉS AU STOCKAGE)
  // --------------------------------------------------------------------------
  const binMatch = path.match(/^\/api\/plume\/projects\/([^/]+)\/binary$/);
  if (binMatch && method === 'POST') {
    const projId = decodeURIComponent(binMatch[1]);
    const existing = await deps.db
      .prepare('SELECT id, r2_binary_key FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Projet introuvable.', 404);
    if (!deps.bucket) return fail(deps, 'Stockage cloud R2 indisponible.', 503);

    const formData = await request.formData().catch(() => null);
    const file = formData?.get('file') as File | null;
    if (!file || typeof file.arrayBuffer !== 'function') {
      return fail(deps, 'Fichier PDF ou Word (.docx) requis.', 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BINARY_BYTES) {
      return fail(deps, 'Fichier vide ou supérieur à 24 Mo.', 400);
    }
    const fmt = verifyBinaryMagic(bytes);
    if (!fmt) {
      return fail(deps, 'Format non autorisé : seuls les fichiers PDF et Word (.docx) valides sont acceptés.', 400);
    }
    if (deps.checkStorageQuota) {
      const q = await deps.checkStorageQuota(userId, bytes.byteLength).catch(() => ({ allowed: true }));
      if (q && q.allowed === false) {
        return fail(deps, q.error || 'Quota de stockage StudyCloud atteint.', 413, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    const r2Key = `plume-studio/${userId}/${projId}/source_${Date.now()}.${fmt}`;
    await deps.bucket.put(r2Key, bytes, {
      httpMetadata: {
        contentType:
          fmt === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    });
    if (existing.r2_binary_key && existing.r2_binary_key !== r2Key) {
      await deps.bucket.delete(String(existing.r2_binary_key)).catch(() => {});
    }

    await deps.db
      .prepare(
        `UPDATE plume_projects SET
          r2_binary_key = ?, r2_binary_size = ?, file_name = ?, source_format = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`
      )
      .bind(r2Key, bytes.byteLength, String(file.name || `document.${fmt}`).slice(0, 180), fmt, projId, userId)
      .run();

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }
    return ok(deps, { ok: true, size_bytes: bytes.byteLength, format: fmt }, 201);
  }

  if (binMatch && method === 'GET') {
    const projId = decodeURIComponent(binMatch[1]);
    const row = await deps.db
      .prepare('SELECT r2_binary_key, file_name, source_format FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!row || !row.r2_binary_key || !deps.bucket) return fail(deps, 'Fichier binaire introuvable.', 404);
    const obj = await deps.bucket.get(String(row.r2_binary_key)).catch(() => null);
    if (!obj) return fail(deps, 'Fichier cloud introuvable.', 404);
    const headers = new Headers(deps.corsHeaders(deps.origin));
    headers.set(
      'Content-Type',
      row.source_format === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf'
    );
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // 4. CHAT & NOTES PERSISTÉS EN D1 PAR PROJET (CONTRÔLE PROPRIÉTAIRE STRICT)
  // --------------------------------------------------------------------------
  const chatHistMatch = path.match(/^\/api\/plume\/projects\/([^/]+)\/chat$/);
  if (chatHistMatch && method === 'GET') {
    const projId = decodeURIComponent(chatHistMatch[1]);
    const owns = await deps.db
      .prepare('SELECT id FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!owns) return fail(deps, 'Projet introuvable.', 404);
    const res = await deps.db
      .prepare(
        'SELECT id, role, text, meta_json, created_at FROM plume_chat_messages WHERE user_id = ? AND project_id = ? ORDER BY created_at ASC LIMIT 80'
      )
      .bind(userId, projId)
      .all()
      .catch(() => ({ results: [] }));
    const messages = (res?.results || []).map((m: any) => {
      let meta: any = {};
      try {
        meta = JSON.parse(String(m.meta_json || '{}'));
      } catch {}
      return { id: m.id, role: m.role, text: m.text, ...meta, createdAt: m.created_at };
    });
    return ok(deps, { messages });
  }

  if (chatHistMatch && method === 'DELETE') {
    const projId = decodeURIComponent(chatHistMatch[1]);
    const owns = await deps.db
      .prepare('SELECT id FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!owns) return fail(deps, 'Projet introuvable.', 404);
    await deps.db
      .prepare('DELETE FROM plume_chat_messages WHERE user_id = ? AND project_id = ?')
      .bind(userId, projId)
      .run();
    return ok(deps, { ok: true });
  }

  const notesMatch = path.match(/^\/api\/plume\/projects\/([^/]+)\/notes$/);
  if (notesMatch && method === 'GET') {
    const projId = decodeURIComponent(notesMatch[1]);
    const owns = await deps.db
      .prepare('SELECT id FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!owns) return fail(deps, 'Projet introuvable.', 404);
    const res = await deps.db
      .prepare(
        'SELECT id, page_number as page, content as text, resolved, created_at as createdAt FROM plume_notes WHERE user_id = ? AND project_id = ? ORDER BY created_at DESC'
      )
      .bind(userId, projId)
      .all()
      .catch(() => ({ results: [] }));
    return ok(deps, {
      notes: (res?.results || []).map((n: any) => ({ ...n, resolved: Number(n.resolved || 0) === 1 })),
    });
  }

  if (notesMatch && method === 'PUT') {
    const projId = decodeURIComponent(notesMatch[1]);
    const owns = await deps.db
      .prepare('SELECT id FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!owns) return fail(deps, 'Projet introuvable.', 404);
    const body: any = await request.json().catch(() => ({}));
    const notes = Array.isArray(body.notes) ? body.notes.slice(0, 200) : [];
    await deps.db
      .prepare('DELETE FROM plume_notes WHERE user_id = ? AND project_id = ?')
      .bind(userId, projId)
      .run();
    for (const n of notes) {
      if (!n?.text) continue;
      await deps.db
        .prepare(
          'INSERT INTO plume_notes (id, user_id, project_id, page_number, content, resolved) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .bind(
          String(n.id || genId('note')).slice(0, 64),
          userId,
          projId,
          Math.max(1, Math.round(Number(n.page || 1))),
          String(n.text).slice(0, 2000),
          n.resolved ? 1 : 0
        )
        .run()
        .catch(() => {});
    }
    return ok(deps, { ok: true, count: notes.length });
  }

  // --------------------------------------------------------------------------
  // 5. UPLOAD VISUEL UTILISATEUR EN R2 (/api/plume/projects/:id/assets)
  // --------------------------------------------------------------------------
  const assetPost = path.match(/^\/api\/plume\/projects\/([^/]+)\/assets$/);
  if (assetPost && method === 'POST') {
    const projId = decodeURIComponent(assetPost[1]);
    const existing = await deps.db
      .prepare('SELECT id FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!existing) return fail(deps, 'Projet introuvable.', 404);
    if (!deps.bucket) return fail(deps, 'Stockage R2 indisponible.', 503);

    const formData = await request.formData().catch(() => null);
    const file = formData?.get('file') as File | null;
    const label = String(formData?.get('label') || file?.name || 'Image').slice(0, 120);
    const aspectRatio = ALLOWED_ASPECT_RATIOS.has(String(formData?.get('aspectRatio') || ''))
      ? String(formData?.get('aspectRatio'))
      : '16:9';
    if (!file || typeof file.arrayBuffer !== 'function') return fail(deps, 'Image requise.', 400);

    let bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ASSET_BYTES) {
      return fail(deps, 'Image invalide ou supérieure à 6 Mo.', 400);
    }
    const mime = detectImageBytesMime(bytes);
    if (!mime || !ALLOWED_IMAGE_MIMES.has(mime)) {
      return fail(deps, 'Format image non autorisé (PNG, JPG, WebP, SVG).', 400);
    }
    if (mime === 'image/svg+xml') {
      const clean = sanitizePlumeSvg(new TextDecoder().decode(bytes));
      if (!clean) return fail(deps, 'SVG invalide.', 400);
      bytes = new TextEncoder().encode(clean);
    }
    if (deps.checkStorageQuota) {
      const q = await deps.checkStorageQuota(userId, bytes.byteLength).catch(() => ({ allowed: true }));
      if (q && q.allowed === false) {
        return fail(deps, q.error || 'Quota de stockage atteint.', 413, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    const assetId = genId('pas');
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/svg+xml' ? 'svg' : 'jpg';
    const r2Key = `plume-studio/${userId}/${projId}/${assetId}.${ext}`;
    await deps.bucket.put(r2Key, bytes, { httpMetadata: { contentType: mime } });
    await deps.db
      .prepare(
        'INSERT INTO plume_assets (id, user_id, project_id, label, prompt, aspect_ratio, mime_type, r2_key, size_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(assetId, userId, projId, label, '', aspectRatio, mime, r2Key, bytes.byteLength)
      .run();

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    const exp = Math.floor(Date.now() / 1000) + 86400;
    const sig = await signAssetHmac(assetId, userId, exp, deps.jwtSecret);
    const dataUrl = `${url.origin}/api/plume/assets/${encodeURIComponent(assetId)}?u=${encodeURIComponent(
      userId
    )}&exp=${exp}&sig=${sig}`;

    return ok(
      deps,
      {
        asset: { id: assetId, label, aspectRatio, dataUrl, createdAt: new Date().toISOString() },
      },
      201
    );
  }

  // --------------------------------------------------------------------------
  // 5b. EXTRACTION DES MÉDIAS EMBARQUÉS WORD (.docx word/media/*) -> R2
  // --------------------------------------------------------------------------
  const extractMediaMatch = path.match(/^\/api\/plume\/projects\/([^/]+)\/extract-media$/);
  if (extractMediaMatch && method === 'POST') {
    const projId = decodeURIComponent(extractMediaMatch[1]);
    const row = await deps.db
      .prepare('SELECT id, r2_binary_key, source_format FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!row) return fail(deps, 'Projet introuvable.', 404);
    if (!row.r2_binary_key || !deps.bucket) {
      return ok(deps, { extractedCount: 0, assets: [] });
    }
    if (String(row.source_format || '') !== 'docx') {
      return ok(deps, { extractedCount: 0, assets: [], note: 'Extraction word/media réservée aux fichiers .docx.' });
    }

    const obj = await deps.bucket.get(String(row.r2_binary_key)).catch(() => null);
    if (!obj) return fail(deps, 'Binaire original introuvable en R2.', 404);
    const docxBytes = new Uint8Array(await obj.arrayBuffer());
    const mediaList = await extractDocxEmbeddedImages(docxBytes, 25).catch(() => []);
    if (mediaList.length === 0) {
      return ok(deps, { extractedCount: 0, assets: [] });
    }

    const totalIncoming = mediaList.reduce((acc, m) => acc + m.bytes.byteLength, 0);
    if (deps.checkStorageQuota && totalIncoming > 0) {
      const q = await deps.checkStorageQuota(userId, totalIncoming).catch(() => ({ allowed: true }));
      if (q && q.allowed === false) {
        return fail(deps, q.error || 'Quota de stockage StudyCloud atteint.', 413, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    const exp = Math.floor(Date.now() / 1000) + 86400;
    const savedAssets: any[] = [];
    for (const m of mediaList) {
      const assetId = genId('pas');
      const ext = m.mimeType === 'image/png' ? 'png' : m.mimeType === 'image/webp' ? 'webp' : 'jpg';
      const r2Key = `plume-studio/${userId}/${projId}/${assetId}.${ext}`;
      await deps.bucket.put(r2Key, m.bytes, { httpMetadata: { contentType: m.mimeType } });
      const ratio = m.height > m.width * 1.15 ? '3:4' : Math.abs(m.width - m.height) < m.width * 0.15 ? '1:1' : '16:9';
      await deps.db
        .prepare(
          'INSERT INTO plume_assets (id, user_id, project_id, label, prompt, aspect_ratio, mime_type, r2_key, size_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(assetId, userId, projId, m.fileName.slice(0, 120), 'Extrait du fichier Word original', ratio, m.mimeType, r2Key, m.bytes.byteLength)
        .run();
      const sig = await signAssetHmac(assetId, userId, exp, deps.jwtSecret);
      const dataUrl = `${url.origin}/api/plume/assets/${encodeURIComponent(assetId)}?u=${encodeURIComponent(
        userId
      )}&exp=${exp}&sig=${sig}`;
      savedAssets.push({
        id: assetId,
        label: m.fileName,
        aspectRatio: ratio,
        width: m.width,
        height: m.height,
        dataUrl,
        createdAt: new Date().toISOString(),
      });
    }

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    return ok(deps, { extractedCount: savedAssets.length, assets: savedAssets }, 201);
  }

  // --------------------------------------------------------------------------
  // 5c. COMPILATION SERVEUR PRO (.docx OOXML Pro + .pdf Chromium/LibreOffice + QA)
  // --------------------------------------------------------------------------
  const renderMatch = path.match(/^\/api\/plume\/projects\/([^/]+)\/render$/);
  if (renderMatch && method === 'POST') {
    const projId = decodeURIComponent(renderMatch[1]);
    const row = await deps.db
      .prepare('SELECT * FROM plume_projects WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(projId, userId)
      .first()
      .catch(() => null);
    if (!row) return fail(deps, 'Projet introuvable.', 404);

    const body: any = await request.json().catch(() => ({}));
    const reqFormat = ['pdf', 'docx', 'both'].includes(String(body.format || '').toLowerCase())
      ? String(body.format).toLowerCase()
      : 'both';
    const runVisionQa = Boolean(body.runVisionQa);

    // 1. Résoudre le document structuré cible (priorité : body.document -> version active -> document_json du projet)
    let sourceDoc: CompilerCreativeDocument | null =
      body.document && typeof body.document === 'object' ? (body.document as CompilerCreativeDocument) : null;
    if (!sourceDoc && row.active_version_id) {
      const verRow = await deps.db
        .prepare('SELECT document_json FROM plume_project_versions WHERE id = ? AND user_id = ? AND project_id = ? LIMIT 1')
        .bind(String(row.active_version_id), userId, projId)
        .first()
        .catch(() => null);
      if (verRow?.document_json) {
        try {
          const parsedVer = JSON.parse(String(verRow.document_json));
          sourceDoc = parsedVer?.__plumeVersionKind ? parsedVer.document || null : parsedVer;
        } catch {}
      }
    }
    if (!sourceDoc && row.document_json) {
      try {
        sourceDoc = JSON.parse(String(row.document_json));
      } catch {}
    }
    if (!sourceDoc || !Array.isArray(sourceDoc.sections)) {
      return fail(
        deps,
        'Ce projet ne contient pas encore de source structurée compilable (créez un document créatif ou une version structurée).',
        400
      );
    }

    // 2. Précharger les images R2 du projet (`plume_assets`) pour les embarquer proprement en ligne
    const resolvedImages = new Map<string, ResolvedImageBinary>();
    if (deps.bucket) {
      const assetRows = await deps.db
        .prepare('SELECT id, r2_key, mime_type FROM plume_assets WHERE user_id = ? AND project_id = ? LIMIT 25')
        .bind(userId, projId)
        .all()
        .catch(() => ({ results: [] }));
      for (const a of (assetRows?.results || []) as any[]) {
        try {
          const obj = await deps.bucket.get(String(a.r2_key));
          if (!obj) continue;
          const bytes = new Uint8Array(await obj.arrayBuffer());
          const dims = detectRasterDimensions(bytes);
          if (!dims) continue;
          const entry: ResolvedImageBinary = {
            bytes,
            mimeType: dims.mimeType,
            width: dims.width,
            height: dims.height,
          };
          resolvedImages.set(String(a.id), entry);
          // Associer aussi les URLs signées contenant `/api/plume/assets/${a.id}`
          for (const sec of sourceDoc.sections) {
            for (const blk of sec.blocks || []) {
              if (blk.type === 'image' && blk.imageUrl && blk.imageUrl.includes(`/api/plume/assets/${a.id}`)) {
                resolvedImages.set(blk.imageUrl, entry);
              }
            }
          }
          if (sourceDoc.coverImageUrl && sourceDoc.coverImageUrl.includes(`/api/plume/assets/${a.id}`)) {
            resolvedImages.set(sourceDoc.coverImageUrl, entry);
          }
        } catch {}
      }
    }

    // 3. Audit structurel & normalisation AVANT compilation (Secret n°5)
    const preAudit = auditAndNormalizeDocumentBeforeRender(sourceDoc);
    const cleanDoc = preAudit.normalizedDoc;

    // 4. Compilation OOXML Pro (.docx) côté serveur
    const needDocx = reqFormat === 'docx' || reqFormat === 'both' || isOfficeEngineConfigured(deps.rawEnv);
    const docxBytes = needDocx ? await compileCreativeDocToDocx(cleanDoc, resolvedImages) : null;

    // 5. Compilation PDF haute fidélité : LOT 2 LibreOffice Linux -> LOT 1 Cloudflare Chromium -> Fallback pdf-lib
    let rawPdfBytes: Uint8Array | null = null;
    let pdfEngine = 'edge-ooxml-only';
    let pagePreviewsPngBase64: string[] = [];

    if (reqFormat === 'pdf' || reqFormat === 'both') {
      // Priorité 1 : Microservice Linux LOT 2 (`soffice --headless --convert-to pdf` + `pdftoppm`)
      if (docxBytes && isOfficeEngineConfigured(deps.rawEnv)) {
        const officeRes = await convertDocxToPdfViaOfficeEngine(deps.rawEnv, docxBytes, {
          renderPngPreviews: runVisionQa,
          maxPreviewPages: 2,
        });
        if (officeRes) {
          rawPdfBytes = officeRes.pdfBytes;
          pagePreviewsPngBase64 = officeRes.pagePreviewsPngBase64;
          pdfEngine = officeRes.engine;
        }
      }

      // Priorité 2 : Cloudflare Browser Rendering (`env.BROWSER` Chromium Headless + HTML5 @page)
      if (!rawPdfBytes && deps.rawEnv?.BROWSER) {
        try {
          const richHtml = buildRichDocumentHtml(cleanDoc, resolvedImages);
          const cfRes = await renderHtmlToPdfViaCloudflareBrowser({
            browserBinding: deps.rawEnv.BROWSER,
            html: richHtml,
            landscape: cleanDoc.orientation === 'landscape',
            captureScreenshots: runVisionQa,
          });
          rawPdfBytes = cfRes.pdfBytes;
          pagePreviewsPngBase64 = cfRes.pagePreviewsPngBase64;
          pdfEngine = cfRes.engine;
        } catch {
          rawPdfBytes = null;
        }
      }

      // Priorité 3 : Fallback autonome pdf-lib Edge (garanti sans crash)
      if (!rawPdfBytes) {
        rawPdfBytes = await compileCreativeDocFallbackPdf(cleanDoc);
        pdfEngine = 'edge-pdflib-fallback';
      }
    }

    // 6. Boucle de vérification qualité automatique (Secret n°5 : suppression pages blanches + Vision QA optionnel)
    let finalPdfBytes = rawPdfBytes;
    let qaReport: any = {
      ok: preAudit.issues.length === 0,
      score: Math.max(50, 100 - preAudit.issues.length * 8),
      pageCount: Math.max(1, cleanDoc.sections.length),
      blankPagesRemoved: 0,
      tablesChecked: preAudit.tablesChecked,
      imagesChecked: preAudit.imagesChecked,
      headingsChecked: preAudit.headingsChecked,
      issues: preAudit.issues,
      autoFixesApplied: preAudit.autoFixesApplied,
      engine: pdfEngine,
    };

    if (rawPdfBytes) {
      const qaResult = await runDocumentQualityAudit({
        doc: cleanDoc,
        pdfBytes: rawPdfBytes,
        engine: pdfEngine,
        pagePreviewsPngBase64,
        preAudit,
        runVisionQa,
        visionDeps: runVisionQa
          ? {
              db: deps.db,
              rawEnv: deps.rawEnv,
              userId,
              modelId: typeof body.modelId === 'string' ? body.modelId : undefined,
              powerLevel: body.powerLevel,
            }
          : undefined,
      });
      finalPdfBytes = qaResult.finalPdfBytes;
      qaReport = qaResult.report;
    }

    // 7. Persistance en R2 + D1 (`plume_compiled_artifacts`) avec contrôle quota & remplacement propre
    const incomingSize =
      (reqFormat !== 'pdf' && docxBytes ? docxBytes.byteLength : 0) +
      (finalPdfBytes ? finalPdfBytes.byteLength : 0);

    if (deps.checkStorageQuota && incomingSize > 0) {
      const q = await deps.checkStorageQuota(userId, incomingSize).catch(() => ({ allowed: true }));
      if (q && q.allowed === false) {
        return fail(deps, q.error || 'Quota de stockage StudyCloud atteint.', 413, { code: 'STORAGE_QUOTA_EXCEEDED' });
      }
    }

    const baseSlug =
      String(cleanDoc.title || row.title || 'Plume_Studio')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 56) || 'Plume_Studio';

    const exp = Math.floor(Date.now() / 1000) + 86400;
    const storeArtifact = async (fmt: 'pdf' | 'docx', bytes: Uint8Array, mime: string, engineLabel: string) => {
      const artifactId = genId('pca');
      const fileName = `${baseSlug}.${fmt}`;
      const r2Key = `plume-studio/${userId}/${projId}/compiled/${artifactId}.${fmt}`;

      // Purger les anciens artefacts compilés de même format pour ce projet afin de ne pas gonfler le quota
      const prevRows = await deps.db
        .prepare('SELECT id, r2_key FROM plume_compiled_artifacts WHERE user_id = ? AND project_id = ? AND format = ?')
        .bind(userId, projId, fmt)
        .all()
        .catch(() => ({ results: [] }));
      if (deps.bucket) {
        await deps.bucket.put(r2Key, bytes, { httpMetadata: { contentType: mime } });
        for (const pr of (prevRows?.results || []) as any[]) {
          if (pr.r2_key) await deps.bucket.delete(String(pr.r2_key)).catch(() => {});
        }
      }
      await deps.db
        .prepare('DELETE FROM plume_compiled_artifacts WHERE user_id = ? AND project_id = ? AND format = ?')
        .bind(userId, projId, fmt)
        .run()
        .catch(() => {});
      await deps.db
        .prepare(
          `INSERT INTO plume_compiled_artifacts (id, user_id, project_id, format, engine, file_name, mime_type, r2_key, size_bytes, qa_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(artifactId, userId, projId, fmt, engineLabel, fileName, mime, r2Key, bytes.byteLength, JSON.stringify(qaReport))
        .run();

      const sig = await signAssetHmac(`compiled:${artifactId}`, userId, exp, deps.jwtSecret);
      const signedUrl = `${url.origin}/api/plume/compiled/${encodeURIComponent(artifactId)}?u=${encodeURIComponent(
        userId
      )}&exp=${exp}&sig=${sig}`;
      return { id: artifactId, url: signedUrl, fileName, sizeBytes: bytes.byteLength };
    };

    const pdfArtifact =
      finalPdfBytes && deps.bucket
        ? await storeArtifact('pdf', finalPdfBytes, 'application/pdf', pdfEngine)
        : null;
    const docxArtifact =
      (reqFormat === 'docx' || reqFormat === 'both') && docxBytes && deps.bucket
        ? await storeArtifact(
            'docx',
            docxBytes,
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'ooxml-pro-edge'
          )
        : null;

    if (deps.recalculateUserStorage) {
      await deps.recalculateUserStorage(userId).catch(() => {});
    }

    return ok(deps, {
      ok: true,
      engine: pdfEngine,
      pdfArtifact,
      docxArtifact,
      pdfUrl: pdfArtifact?.url || null,
      docxUrl: docxArtifact?.url || null,
      qaReport,
    });
  }

  // ==========================================================================
  // 6. ROUTES IA PLUME STUDIO (SDK IA + MODÈLES TABLEAU DE BORD + CRÉDITS IA)
  // ==========================================================================

  // 6a. Assistant Chat Streaming SSE (/api/plume/assistant/chat)
  if (path === '/api/plume/assistant/chat' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages = rawMessages
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.text === 'string' && m.text.trim())
      .slice(-24)
      .map((m: any) => ({ role: m.role as 'user' | 'assistant', content: String(m.text).trim().slice(0, 12000) }));

    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      return fail(deps, 'Message utilisateur requis.', 400);
    }

    const projectId = String(body.projectId || '').trim().slice(0, 64);
    const documentTitle = String(body.documentTitle || 'Document sans titre').trim().slice(0, 200);
    const currentPage = Math.max(1, Math.round(Number(body.currentPage || 1)));
    const totalPages = Math.max(1, Math.round(Number(body.totalPages || 1)));
    const documentOutline = String(body.documentOutline || '').trim().slice(0, 8000);
    const pageText = String(body.pageText || '').trim().slice(0, 24000);

    const visualImages: Array<{ base64: string; mimeType: string; name?: string }> = [];
    if (body.imageAttachment && typeof body.imageAttachment.data === 'string') {
      const mime = String(body.imageAttachment.mimeType || 'image/png');
      if (ALLOWED_IMAGE_MIMES.has(mime) && body.imageAttachment.data.length <= 8_000_000) {
        visualImages.push({
          base64: body.imageAttachment.data.replace(/\s+/g, ''),
          mimeType: mime,
          name: String(body.imageAttachment.label || 'image').slice(0, 120),
        });
      }
    }

    const documentMode =
      body.documentMode === 'pdf-faithful'
        ? 'pdf-faithful'
        : body.documentMode === 'docx-faithful'
          ? 'docx-faithful'
          : 'creative';
    const isViewingOriginal = Boolean(body.isViewingOriginal);

    const systemPrompt = buildPlumeArmsSystemPrompt({
      documentMode,
      documentTitle,
      currentPage,
      totalPages,
      isViewingOriginal,
      hasAttachedImage: visualImages.length > 0,
      documentOutline,
      pageText,
    });

    const latestUserPrompt = messages[messages.length - 1].content;
    const history = messages.slice(0, -1);

    // Sauvegarder le message utilisateur en D1 si un projectId est fourni
    if (projectId) {
      await deps.db
        .prepare('INSERT INTO plume_chat_messages (id, user_id, project_id, role, text, meta_json) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(
          genId('pcm'),
          userId,
          projectId,
          'user',
          latestUserPrompt,
          JSON.stringify(body.imageAttachment?.label ? { imageLabel: body.imageAttachment.label } : {})
        )
        .run()
        .catch(() => {});
    }

    const encoder = new TextEncoder();
    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();

    // File d'écriture strictement sérialisée : zéro perte de chunk ni fermeture prématurée
    let writeChain: Promise<void> = Promise.resolve();
    const enqueueWrite = (payload: Record<string, unknown>) => {
      const bytes = encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
      writeChain = writeChain.then(() => writer.write(bytes)).catch(() => {});
      return writeChain;
    };

    const { tools: plumeTools, collectedActions } = buildPlumeNativeTools({
      defaultPage: currentPage,
      documentMode,
      hasAttachedImage: visualImages.length > 0,
    });

    const runPromise = (async () => {
      let streamedVisibleAny = false;
      const streamFilter = createPlumeActionsStreamFilter((visibleChunk) => {
        streamedVisibleAny = true;
        enqueueWrite({ type: 'delta', text: visibleChunk });
      });
      try {
        const res = await executePlumeAiCall({
          db: deps.db,
          rawEnv: deps.rawEnv,
          userId,
          action: 'chat',
          requestedModelId: typeof body.modelId === 'string' ? body.modelId : undefined,
          powerLevel: body.powerLevel,
          systemPrompt,
          userPrompt: latestUserPrompt,
          history,
          visualImages: visualImages.length > 0 ? visualImages : undefined,
          tools: plumeTools,
          maxSteps: 4,
          onDelta: (chunk) => {
            streamFilter.push(chunk);
          },
        });

        if (!res.ok) {
          await enqueueWrite({ type: 'error', error: res.error, code: res.code });
        } else {
          streamFilter.flush();
          const { cleanText, actions: tagActions } = extractPlumeActionsFromReply(res.text || '', currentPage);
          const mergedActions = mergePlumeActions(collectedActions, tagActions);
          const finalText =
            cleanText ||
            (mergedActions.length > 0
              ? `J’ai préparé ${mergedActions.length} modification(s) sur votre Version modifiée (l’Original reste intact à droite).`
              : '');

          if (!streamedVisibleAny && finalText) {
            await enqueueWrite({ type: 'delta', text: finalText });
          }
          if (mergedActions.length > 0) {
            await enqueueWrite({ type: 'actions', actions: mergedActions });
          }
          if (projectId && (finalText || mergedActions.length > 0)) {
            await deps.db
              .prepare(
                'INSERT INTO plume_chat_messages (id, user_id, project_id, role, text, meta_json) VALUES (?, ?, ?, ?, ?, ?)'
              )
              .bind(
                genId('pcm'),
                userId,
                projectId,
                'assistant',
                finalText,
                JSON.stringify({
                  engineLabel: res.engineLabel,
                  creditsDeducted: res.creditsDeducted,
                  proposedActions: mergedActions,
                })
              )
              .run()
              .catch(() => {});
          }
          await enqueueWrite({
            type: 'done',
            creditsDeducted: res.creditsDeducted,
            creditsRemaining: res.creditsRemaining,
            engineLabel: res.engineLabel,
          });
        }
      } catch (err: any) {
        await enqueueWrite({ type: 'error', error: err?.message || 'Erreur lors de la réponse IA.' });
      } finally {
        await writeChain.catch(() => {});
        try {
          await writer.close();
        } catch {}
      }
    })();

    void runPromise;

    const headers = new Headers(deps.corsHeaders(deps.origin));
    headers.set('Content-Type', 'text/event-stream; charset=utf-8');
    headers.set('Cache-Control', 'no-cache, no-transform');
    return new Response(readable, { status: 200, headers });
  }

  // 6b. Génération d'un document complet (/api/plume/studio/generate-doc)
  if (path === '/api/plume/studio/generate-doc' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const prompt = String(body.prompt || '').trim();
    const requestedCategory = ALLOWED_PLUME_CATEGORIES.has(String(body.category || ''))
      ? String(body.category)
      : undefined;
    if (!prompt || prompt.length > 4000) {
      return fail(deps, 'Décrivez votre idée (entre 1 et 4000 caractères).', 400);
    }

    const categoryHint = requestedCategory
      ? `Catégorie choisie par l’utilisateur : "${requestedCategory}".`
      : 'Déduis la meilleure catégorie parmi rapport, ebook, cv, certificat, fiction ou devis.';

    const systemPrompt = [
      'Tu es un directeur éditorial et rédacteur expert de Plume Studio. Tu crées des documents complets, riches, publiables et immédiatement prêts à être imprimés ou vendus en français.',
      categoryHint,
      'Règles strictes par type de document :',
      '- certificat : orientation="landscape", theme="certificat", showBorder=true, showCover=false, 1 seule section solennelle avec titre officiel, paragraphes cérémoniels précis, citation/mention et bloc "signature" avec double signataire et lieu/date.',
      '- cv : orientation="portrait", theme="moderne", showBorder=false, showCover=false, 4 à 5 sections claires (Profil, Expériences, Compétences clés, Formation, Langues & Atouts).',
      '- fiction : orientation="portrait", theme="livre", showBorder=false, showCover=true, 3 à 4 chapitres ou scènes vivants.',
      '- ebook : orientation="portrait", theme="editorial", showBorder=false, showCover=true, 4 chapitres complets et actionnables avec listes, citation et au moins 1 tableau.',
      '- rapport : orientation="portrait", theme="moderne", showBorder=true, showCover=true, 4 à 6 sections structurées (Introduction, Contexte / Présentation, Analyse & Travaux réalisés, Tableau synthétique / Bilan, Recommandations & Conclusion).',
      '- devis : orientation="portrait", theme="moderne", showBorder=true, showCover=false, 2 à 3 sections incluant un bloc "table" chiffré en FCFA avec totaux cohérents et bloc "signature".',
      'Écris un contenu substantiel, professionnel, naturel, sans placeholders vagues.',
      PLUME_JSON_CONTRACT_HINT,
    ].join('\n');

    const aiRes = await executePlumeAiCall({
      db: deps.db,
      rawEnv: deps.rawEnv,
      userId,
      action: 'generate_doc',
      requestedModelId: typeof body.modelId === 'string' ? body.modelId : undefined,
      powerLevel: body.powerLevel,
      systemPrompt,
      userPrompt: `Crée le document complet suivant :\n\n${prompt}`,
      temperature: 0.3,
    });

    if (!aiRes.ok) {
      return fail(deps, aiRes.error || 'Échec de la génération.', aiRes.status, aiRes.code ? { code: aiRes.code } : undefined);
    }

    const parsed = extractJsonObjectFromAiText(aiRes.text);
    if (!parsed) {
      return fail(deps, 'Le modèle IA n’a pas retourné un document structuré exploitable. Réessayez ou changez de modèle.', 502);
    }

    const document = attachIdsToCreativeDocument(parsed);
    const summaryNote =
      typeof parsed.summaryNote === 'string' && parsed.summaryNote.trim()
        ? parsed.summaryNote.trim()
        : `Document « ${document.title} » généré avec ${document.sections.length} section(s).`;

    return ok(deps, {
      document,
      summaryNote,
      creditsDeducted: aiRes.creditsDeducted,
      creditsRemaining: aiRes.creditsRemaining,
      engineLabel: aiRes.engineLabel,
    });
  }

  // 6c. Modification directe d'un document (/api/plume/studio/edit-doc)
  if (path === '/api/plume/studio/edit-doc' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const instruction = String(body.instruction || '').trim();
    const currentDoc = body.document;
    if (!instruction || instruction.length > 4000 || !currentDoc || typeof currentDoc !== 'object') {
      return fail(deps, 'Instruction ou document actuel invalide.', 400);
    }

    const coverImageUrl = typeof currentDoc.coverImageUrl === 'string' ? currentDoc.coverImageUrl : undefined;
    const existingImages = new Map<string, { imageUrl: string; caption?: string }>();
    const rawSections = Array.isArray(currentDoc.sections) ? currentDoc.sections : [];
    const strippedDoc = {
      ...currentDoc,
      coverImageUrl: undefined,
      sections: rawSections.map((sec: any) => {
        const title = typeof sec?.title === 'string' ? sec.title : '';
        const blocks = Array.isArray(sec?.blocks) ? sec.blocks : [];
        const cleanBlocks = [];
        for (const blk of blocks) {
          if (blk?.type === 'image' && typeof blk.imageUrl === 'string') {
            existingImages.set(title.toLowerCase(), {
              imageUrl: blk.imageUrl,
              caption: typeof blk.caption === 'string' ? blk.caption : '',
            });
          } else {
            cleanBlocks.push(blk);
          }
        }
        return { title, subtitle: sec?.subtitle, blocks: cleanBlocks };
      }),
    };

    const systemPrompt = [
      'Tu es l’éditeur en chef de Plume Studio. Applique précisément la modification demandée par l’utilisateur sur le document JSON fourni.',
      'Conserve toutes les sections et informations existantes que l’utilisateur n’a pas demandé de supprimer.',
      PLUME_JSON_CONTRACT_HINT,
    ].join('\n');

    const aiRes = await executePlumeAiCall({
      db: deps.db,
      rawEnv: deps.rawEnv,
      userId,
      action: 'edit_doc',
      requestedModelId: typeof body.modelId === 'string' ? body.modelId : undefined,
      powerLevel: body.powerLevel,
      systemPrompt,
      userPrompt: `DOCUMENT ACTUEL (JSON) :\n${JSON.stringify(strippedDoc).slice(0, 26000)}\n\nMODIFICATION DEMANDÉE :\n${instruction}`,
      temperature: 0.25,
    });

    if (!aiRes.ok) {
      return fail(deps, aiRes.error || 'Échec de la modification.', aiRes.status, aiRes.code ? { code: aiRes.code } : undefined);
    }

    const parsed = extractJsonObjectFromAiText(aiRes.text);
    if (!parsed) {
      return fail(deps, 'Impossible d’interpréter la mise à jour du document. Réessayez.', 502);
    }

    const updatedDoc = attachIdsToCreativeDocument(parsed, existingImages, coverImageUrl);
    const summaryNote =
      typeof parsed.summaryNote === 'string' && parsed.summaryNote.trim()
        ? parsed.summaryNote.trim()
        : 'Document mis à jour dans l’aperçu à droite.';

    return ok(deps, {
      document: updatedDoc,
      summaryNote,
      creditsDeducted: aiRes.creditsDeducted,
      creditsRemaining: aiRes.creditsRemaining,
      engineLabel: aiRes.engineLabel,
    });
  }

  // 6d. Création d'une nouvelle version nommée (/api/plume/studio/create-version)
  if (path === '/api/plume/studio/create-version' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const instruction = String(body.instruction || '').trim();
    const requestedLabel = String(body.versionLabel || '').trim();
    const currentDoc = body.document && typeof body.document === 'object' ? body.document : null;
    if (!instruction || instruction.length > 4000) {
      return fail(deps, 'Décrivez les modifications souhaitées pour cette nouvelle version.', 400);
    }

    let coverImageUrl: string | undefined;
    const existingImages = new Map<string, { imageUrl: string; caption?: string }>();
    let userPayload = '';

    if (currentDoc) {
      coverImageUrl = typeof currentDoc.coverImageUrl === 'string' ? currentDoc.coverImageUrl : undefined;
      const rawSections = Array.isArray(currentDoc.sections) ? currentDoc.sections : [];
      const strippedDoc = {
        ...currentDoc,
        coverImageUrl: undefined,
        sections: rawSections.map((sec: any) => {
          const title = typeof sec?.title === 'string' ? sec.title : '';
          const blocks = Array.isArray(sec?.blocks) ? sec.blocks : [];
          const cleanBlocks = [];
          for (const blk of blocks) {
            if (blk?.type === 'image' && typeof blk.imageUrl === 'string') {
              existingImages.set(title.toLowerCase(), {
                imageUrl: blk.imageUrl,
                caption: typeof blk.caption === 'string' ? blk.caption : '',
              });
            } else {
              cleanBlocks.push(blk);
            }
          }
          return { title, subtitle: sec?.subtitle, blocks: cleanBlocks };
        }),
      };
      userPayload = `DOCUMENT DE BASE (JSON) :\n${JSON.stringify(strippedDoc).slice(0, 26000)}\n\nNOUVELLE VERSION DEMANDÉE${
        requestedLabel ? ` (Nom souhaité : ${requestedLabel})` : ''
      } :\n${instruction}`;
    } else {
      userPayload = [
        `DOCUMENT SOURCE : ${String(body.sourceTitle || 'Document existant').slice(0, 180)}`,
        body.sourceOutline ? `SOMMAIRE DU DOCUMENT SOURCE :\n${String(body.sourceOutline).slice(0, 5000)}` : '',
        body.sourceExcerpt ? `EXTRAIT DE LA PAGE COURANTE :\n${String(body.sourceExcerpt).slice(0, 8000)}` : '',
        `NOUVELLE VERSION DEMANDÉE${requestedLabel ? ` (Nom souhaité : ${requestedLabel})` : ''} :\n${instruction}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    }

    const systemPrompt = [
      'Tu es l’éditeur en chef de Plume Studio. Tu crées une NOUVELLE VERSION complète, structurée, publiable et exportable en PDF et Word à partir du document source et des consignes de l’utilisateur.',
      'Ajoute aussi un champ "versionLabel" (nom court et clair pour l’onglet, max 26 caractères, ex: "Version jury", "Version anglaise").',
      PLUME_JSON_CONTRACT_HINT,
    ].join('\n');

    const aiRes = await executePlumeAiCall({
      db: deps.db,
      rawEnv: deps.rawEnv,
      userId,
      action: 'create_version',
      requestedModelId: typeof body.modelId === 'string' ? body.modelId : undefined,
      powerLevel: body.powerLevel,
      systemPrompt,
      userPrompt: userPayload,
      temperature: 0.3,
    });

    if (!aiRes.ok) {
      return fail(deps, aiRes.error || 'Échec de la création de version.', aiRes.status, aiRes.code ? { code: aiRes.code } : undefined);
    }

    const parsed = extractJsonObjectFromAiText(aiRes.text);
    if (!parsed) {
      return fail(deps, 'Impossible d’interpréter la nouvelle version générée. Réessayez.', 502);
    }

    const newDoc = attachIdsToCreativeDocument(parsed, existingImages, coverImageUrl);
    const versionLabel =
      requestedLabel ||
      (typeof parsed.versionLabel === 'string' && parsed.versionLabel.trim()
        ? parsed.versionLabel.trim().slice(0, 28)
        : 'Nouvelle version');
    const summaryNote =
      typeof parsed.summaryNote === 'string' && parsed.summaryNote.trim()
        ? parsed.summaryNote.trim()
        : `Nouvelle version « ${versionLabel} » créée avec succès.`;

    return ok(deps, {
      versionLabel,
      document: newDoc,
      summaryNote,
      creditsDeducted: aiRes.creditsDeducted,
      creditsRemaining: aiRes.creditsRemaining,
      engineLabel: aiRes.engineLabel,
    });
  }

  // 6e. Génération d'un visuel éditorial SVG stocké en R2 (/api/plume/studio/generate-visual)
  if (path === '/api/plume/studio/generate-visual' && method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const prompt = String(body.prompt || '').trim();
    const aspectRatio = ALLOWED_ASPECT_RATIOS.has(String(body.aspectRatio || ''))
      ? String(body.aspectRatio)
      : '16:9';
    const documentTitle = String(body.documentTitle || '').trim().slice(0, 140);
    const projectId = String(body.projectId || '').trim().slice(0, 64);

    if (!prompt || prompt.length > 1000) {
      return fail(deps, 'Décrivez le visuel à générer (1 à 1000 caractères).', 400);
    }

    const dims =
      aspectRatio === '3:4'
        ? { w: 600, h: 800 }
        : aspectRatio === '1:1'
          ? { w: 640, h: 640 }
          : { w: 880, h: 495 };

    const systemPrompt = [
      'Tu es un directeur artistique et illustrateur vectoriel d’édition (couvertures de rapports, e-books, illustrations éditoriales, sceaux de certificats, schémas propres).',
      `Génère UNIQUEMENT un code SVG autonome et valide avec viewBox="0 0 ${dims.w} ${dims.h}" width="${dims.w}" height="${dims.h}" xmlns="http://www.w3.org/2000/svg".`,
      'Composition riche et moderne : dégradés subtils (<linearGradient>/<radialGradient>), formes géométriques/organiques, contrastes maîtrisés.',
      'N’utilise JAMAIS d’images externes, <script>, <foreignObject> ni liens externes.',
      'Retourne uniquement le bloc <svg>...</svg> sans aucun texte avant ou après.',
    ].join('\n');

    const aiRes = await executePlumeAiCall({
      db: deps.db,
      rawEnv: deps.rawEnv,
      userId,
      action: 'generate_visual',
      requestedModelId: typeof body.modelId === 'string' ? body.modelId : undefined,
      powerLevel: body.powerLevel,
      systemPrompt,
      userPrompt: `Sujet du visuel : ${prompt}${documentTitle ? `\nContexte du document : ${documentTitle}` : ''}\nFormat : ${aspectRatio} (${dims.w}×${dims.h}).`,
      maxTokens: 3200,
      temperature: 0.45,
    });

    if (!aiRes.ok) {
      return fail(deps, aiRes.error || 'Échec de la génération du visuel.', aiRes.status, aiRes.code ? { code: aiRes.code } : undefined);
    }

    const cleanSvg = sanitizePlumeSvg(aiRes.text);
    if (!cleanSvg) {
      return fail(deps, 'Impossible de générer le visuel vectoriel. Reformulez la description.', 502);
    }

    const svgBytes = new TextEncoder().encode(cleanSvg);
    let assetUrl = `data:image/svg+xml;base64,${utf8ToBase64(cleanSvg)}`;
    let assetId = genId('pas');

    // Persister en R2 + D1 si un projet actif existe & bucket disponible
    if (projectId && deps.bucket) {
      const r2Key = `plume-studio/${userId}/${projectId}/${assetId}.svg`;
      await deps.bucket.put(r2Key, svgBytes, { httpMetadata: { contentType: 'image/svg+xml' } }).catch(() => {});
      await deps.db
        .prepare(
          'INSERT INTO plume_assets (id, user_id, project_id, label, prompt, aspect_ratio, mime_type, r2_key, size_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(assetId, userId, projectId, prompt.slice(0, 64), prompt.slice(0, 400), aspectRatio, 'image/svg+xml', r2Key, svgBytes.byteLength)
        .run()
        .catch(() => {});
      const exp = Math.floor(Date.now() / 1000) + 86400;
      const sig = await signAssetHmac(assetId, userId, exp, deps.jwtSecret);
      assetUrl = `${url.origin}/api/plume/assets/${encodeURIComponent(assetId)}?u=${encodeURIComponent(
        userId
      )}&exp=${exp}&sig=${sig}`;
      if (deps.recalculateUserStorage) {
        await deps.recalculateUserStorage(userId).catch(() => {});
      }
    }

    return ok(deps, {
      id: assetId,
      dataUrl: assetUrl,
      inlineDataUrl: `data:image/svg+xml;base64,${utf8ToBase64(cleanSvg)}`,
      aspectRatio,
      label: prompt.slice(0, 64),
      creditsDeducted: aiRes.creditsDeducted,
      creditsRemaining: aiRes.creditsRemaining,
      engineLabel: aiRes.engineLabel,
    });
  }

  return fail(deps, 'Endpoint Plume Studio introuvable.', 404);
}
