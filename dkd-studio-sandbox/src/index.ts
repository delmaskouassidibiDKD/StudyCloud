import { Env } from "./types";
import {
  buildCorsHeaders,
  buildPreviewUrl,
  checkRateLimit,
  claimNewProjectOwnershipAtomically,
  createPreviewToken,
  createPrivateSiteUnlockToken,
  hashPrivateSiteKey,
  resolveVerifiedStudyCloudUser,
  sanitizeProjectId,
  verifyPreviewToken,
  verifyPrivateSiteKey,
  verifyPrivateSiteUnlockToken,
  verifyProjectOwnership,
} from "./auth";
import {
  extractPreviewTokenFromReferer,
  injectPublishedSiteShims,
  renderPrivateSiteGateHtml,
  sanitizeDevPort,
  validateSafeDevCommand,
} from "./phase1Guards";
import { getUserCreditsSnapshot, reconcileExpiredCreditReservations } from "./credits";
import { resolveStudioCatalog } from "./llmProvider";
import {
  getLatestProjectAgentJob,
  listUserActiveAgentJobs,
  requestCancelProjectAgentJobs,
} from "./agentJobs";
import {
  checkUserStudyCloudStorageQuota,
  ensureEnterpriseStudioSchema,
  loadProjectFilesFromR2OrD1,
  loadProjectSecretsFromR2,
  persistSingleFileDeltaToR2AndD1,
  saveProjectSecretsToR2,
  syncUnifiedStudioStorageSummary,
  validateAndNormalizeSecrets,
} from "./storageStore";
import {
  getPendingProjectInteraction,
  normalizePermissionMode,
  parseHooksConfig,
  resolveAgentInteraction,
} from "./phase7HooksPermissions";
import {
  discoverMcpToolsForServers,
  parseMcpConfigFromFile,
  serializeMcpConfig,
  validateMcpServerUrl,
  McpServerConfig,
} from "./phase7Mcp";
import { routeAgentRequest } from "agents";
import { ProjectSandbox } from "./sandboxDo";
import { DirectoryBackupGateway } from "./sandboxEngine";
import { StudioAgent } from "./studioAgent";

export { ProjectSandbox } from "./sandboxDo";
export { DirectoryBackupGateway };
export { StudioAgent };

function json(data: any, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
  });
}

function sanitizeSlug(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const rawV = part.slice(idx + 1).trim();
      if (!k) continue;
      try {
        out[k] = decodeURIComponent(rawV);
      } catch {
        out[k] = rawV;
      }
    }
  }
  return out;
}

function isContentHashedAssetPath(assetPath: string): boolean {
  return /^assets\/.+-[a-zA-Z0-9_-]{6,}\.(?:js|mjs|css|woff2?|ttf|png|jpe?g|webp|avif|svg)$/i.test(assetPath);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const cors = buildCorsHeaders(request);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    // ------------------------------------------------------------------------
    // 1. Santé du Worker
    // ------------------------------------------------------------------------
    if (url.pathname === "/api/health") {
      return json(
        {
          success: true,
          service: "dkd-studio-sandbox",
          runtime: "cloudflare-containers-debian-trixie",
          studioAgent: "cloudflare-agents-sdk-v2",
        },
        200,
        cors
      );
    }

    // ------------------------------------------------------------------------
    // 1B. Cœur Natif Cloudflare Agents SDK : /(api/)?agents/studio-agent/:projectId/*
    //     WebSocket résumable + persistance SQLite + HITL natif (needsApproval) + MCP
    //     SÉCURITÉ : Authentification StudyCloud JWT (Bearer ou ?token= pour WebSocket)
    //     + vérification stricte de propriété D1 avant d'atteindre le Durable Object.
    // ------------------------------------------------------------------------
    const studioAgentMatch = url.pathname.match(/^\/(api\/)?agents\/studio-agent\/([^/]+)(\/.*)?$/);
    if (studioAgentMatch) {
      const hasApiPrefix = Boolean(studioAgentMatch[1]);
      const rawProjectId = studioAgentMatch[2];
      const projectId = sanitizeProjectId(rawProjectId);
      if (!projectId) {
        return json({ success: false, error: "Identifiant de projet invalide." }, 400, cors);
      }

      // Les WebSockets navigateur ne peuvent pas envoyer d'en-tête Authorization custom :
      // accepter `?token=` uniquement ici puis le retirer de l'URL transmise au Durable Object.
      const queryToken = (url.searchParams.get("token") || "").trim();
      const authRequest =
        !request.headers.get("Authorization") && !request.headers.get("X-StudyCloud-Token") && queryToken
          ? new Request(url.origin + url.pathname, {
              headers: { Authorization: `Bearer ${queryToken}` },
            })
          : request;

      const auth = await resolveVerifiedStudyCloudUser(authRequest, env.DB);
      if (auth.blocked) {
        return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      }
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }

      await ensureEnterpriseStudioSchema(env.DB);
      let ownership = await verifyProjectOwnership(env.DB, projectId, auth.userId);
      if (!ownership.allowed) {
        return json({ success: false, error: "Accès refusé à ce projet." }, 403, cors);
      }
      if (!ownership.exists) {
        ownership = await claimNewProjectOwnershipAtomically(env.DB, projectId, auth.userId);
        if (!ownership.allowed) {
          return json({ success: false, error: "Accès refusé à ce projet." }, 403, cors);
        }
      }

      // Retirer le token de l'URL avant de transmettre la requête au Durable Object StudioAgent
      let forwardedRequest = request;
      if (queryToken) {
        const cleanUrl = new URL(request.url);
        cleanUrl.searchParams.delete("token");
        forwardedRequest = new Request(cleanUrl.toString(), request);
      }

      const agentRes = await routeAgentRequest(forwardedRequest, env, {
        prefix: hasApiPrefix ? "api/agents" : "agents",
        cors,
        props: {
          userId: auth.userId,
          projectId,
          workerOrigin: url.origin,
        },
      });
      if (agentRes) return agentRes;
      return json({ success: false, error: "Route StudioAgent introuvable." }, 404, cors);
    }

    // ------------------------------------------------------------------------
    // 2. Proxy Aperçu Live : GET /preview/:projectId/*
    //    Route directement le trafic HTTP/WebSocket vers le serveur dev du conteneur Linux !
    // ------------------------------------------------------------------------
    const previewMatch = url.pathname.match(/^\/preview\/([^/]+)(\/.*)?$/);
    if (previewMatch) {
      const projectId = sanitizeProjectId(previewMatch[1]);
      if (!projectId) return new Response("Projet invalide", { status: 400 });

      const queryPt = url.searchParams.get("pt") || "";
      const headerPt = (request.headers.get("X-DKD-Preview-Token") || "").trim();
      const cookies = parseCookies(request.headers.get("Cookie"));
      const cookieKey = `dkd_pv_${projectId}`;
      const refererPt = extractPreviewTokenFromReferer(
        request.headers.get("Referer"),
        url.origin,
        projectId
      );
      const pt = queryPt || headerPt || cookies[cookieKey] || refererPt || "";

      // Vérifier cryptographiquement la signature HMAC + propriété réelle du projet par l'utilisateur
      const verified = pt ? await verifyPreviewToken(env, projectId, pt) : { valid: false, userId: "" };
      if (!verified.valid || !verified.userId) {
        return new Response("Session d'aperçu invalide ou expirée. Actualisez depuis DKD Studio.", {
          status: 401,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "private, no-store",
          },
        });
      }
      const previewOwnership = await verifyProjectOwnership(env.DB, projectId, verified.userId);
      if (!previewOwnership.allowed) {
        return new Response("Accès refusé à cet aperçu.", {
          status: 403,
          headers: { "Cache-Control": "private, no-store" },
        });
      }

      const stub = env.PROJECT_SANDBOX.get(env.PROJECT_SANDBOX.idFromName(projectId)) as unknown as ProjectSandbox;
      try {
        await stub.assertOwner(verified.userId, projectId);
      } catch {
        return new Response("Accès refusé à cet aperçu.", {
          status: 403,
          headers: { "Cache-Control": "private, no-store" },
        });
      }
      const upstream = await stub.fetch(request);
      if (upstream.status === 101 && (upstream as any).webSocket) {
        return upstream;
      }

      const activePt = queryPt || headerPt;
      if (activePt) {
        const headers = new Headers(upstream.headers);
        headers.append(
          "Set-Cookie",
          `${cookieKey}=${encodeURIComponent(activePt)}; Path=/preview/${projectId}/; SameSite=None; Secure; HttpOnly; Partitioned; Max-Age=21600`
        );
        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers,
        });
      }
      return upstream;
    }

    // ------------------------------------------------------------------------
    // 3. Sites publiés multi-fichiers depuis R2 : GET / POST / PUT / DELETE /sites/:slug/*
    //    Redirection slash final + portail clé Privée + jeton d'assets `__at/:tok/`
    //    + CORS modules ES (`Access-Control-Allow-Origin: *`) + shim localStorage + isolation XSS
    // ------------------------------------------------------------------------
    const siteMatch = url.pathname.match(/^\/sites\/([a-z0-9-]+)(?:\/(.*))?$/i);
    if (siteMatch) {
      const slug = sanitizeSlug(siteMatch[1]);
      const hasTrailingSlashOrSubpath = url.pathname.startsWith(`/sites/${siteMatch[1]}/`);
      let rawSub = (siteMatch[2] || "index.html").replace(/\\/g, "/").replace(/^\/+/, "") || "index.html";
      if (!slug || rawSub.includes("..") || rawSub.includes("\0")) {
        return new Response("Ressource invalide.", { status: 400 });
      }

      // Extraire un éventuel préfixe de jeton d'assets privé `/sites/:slug/__at/:token/:assetPath`
      let urlAssetToken = "";
      const atMatch = rawSub.match(/^__at\/([^/]+)\/(.+)$/);
      if (atMatch) {
        try {
          urlAssetToken = decodeURIComponent(atMatch[1]);
        } catch {
          urlAssetToken = atMatch[1];
        }
        rawSub = atMatch[2].replace(/^\/+/, "") || "index.html";
      }
      const rawAsset = rawSub;
      const isApiSubpath = rawAsset === "api" || rawAsset.startsWith("api/");

      // Réponse JSON propre si un site statique publié tente un appel API (/sites/:slug/api/*) quelle que soit la méthode
      if (isApiSubpath) {
        return new Response(
          JSON.stringify({
            success: false,
            code: "STATIC_SITE_NO_BACKEND",
            error:
              "Cette URL StudyCloud R2 héberge le frontend statique compilé. Les routes /api/* SQLite tournent dans l'Aperçu Conteneur Linux ou via un hébergeur backend externe.",
          }),
          {
            status: 404,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Access-Control-Allow-Origin": "*",
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "no-store",
            },
          }
        );
      }

      if (request.method !== "GET" && request.method !== "POST") {
        return new Response("Méthode non autorisée.", { status: 405 });
      }

      // Rediriger `/sites/mon-app` -> `/sites/mon-app/` afin que `./assets/...` et `./images/...` ne fassent JAMAIS de 404 !
      if (request.method === "GET" && !hasTrailingSlashOrSubpath) {
        return Response.redirect(`${url.origin}/sites/${slug}/${url.search}`, 301);
      }

      const siteRecord: any = await env.DB
        .prepare(
          "SELECT user_id, title, r2_key, is_active, access_type, access_key FROM dkd_studio_published_sites WHERE slug = ? LIMIT 1"
        )
        .bind(slug)
        .first()
        .catch(() => null);

      if (!siteRecord || Number(siteRecord.is_active ?? 1) === 0) {
        return new Response(
          siteRecord ? "Ce site a été retiré d'Internet par son auteur." : "Site introuvable.",
          {
            status: 404,
            headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
          }
        );
      }

      const isPrivateSite =
        siteRecord?.access_type === "private" && Boolean(String(siteRecord?.access_key || "").trim());
      let verifiedPrivateToken = "";
      if (isPrivateSite) {
        const siteCookieKey = `dkd_site_${slug}`;
        const siteCookies = parseCookies(request.headers.get("Cookie"));
        const storedKey = String(siteRecord.access_key || "");

        if (request.method === "POST") {
          const clientIp = request.headers.get("CF-Connecting-IP") || "anon";
          const rl = checkRateLimit(`site_unlock:${slug}:${clientIp}`, 12, 5 * 60_000);
          if (!rl.allowed) {
            return new Response("Trop de tentatives. Réessayez dans quelques minutes.", {
              status: 429,
              headers: {
                "Content-Type": "text/plain; charset=utf-8",
                "Retry-After": String(rl.retryAfterSec),
                "Cache-Control": "private, no-store",
              },
            });
          }
          let providedKey = "";
          try {
            const fd = await request.formData();
            providedKey = String(fd.get("key") || "").trim();
          } catch {}
          const keyOk = await verifyPrivateSiteKey(slug, storedKey, providedKey);
          if (!keyOk) {
            return new Response(renderPrivateSiteGateHtml(siteRecord.title || slug, slug, true), {
              status: 401,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
                "Cache-Control": "private, no-store",
              },
            });
          }
          const unlockToken = await createPrivateSiteUnlockToken(env, slug, storedKey);
          return new Response(null, {
            status: 303,
            headers: {
              Location: `/sites/${slug}/`,
              "Set-Cookie": `${siteCookieKey}=${encodeURIComponent(unlockToken)}; Path=/sites/${slug}/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=43200`,
              "Cache-Control": "private, no-store",
            },
          });
        }

        const unlockCookie = siteCookies[siteCookieKey] || "";
        const candidateToken = urlAssetToken || unlockCookie;
        const tokenValid = candidateToken
          ? await verifyPrivateSiteUnlockToken(env, slug, storedKey, candidateToken)
          : false;
        if (!tokenValid) {
          const isRootOrHtml = rawAsset === "index.html" || !rawAsset.includes(".");
          if (isRootOrHtml && !urlAssetToken) {
            return new Response(renderPrivateSiteGateHtml(siteRecord.title || slug, slug, false), {
              status: 401,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
                "Cache-Control": "private, no-store",
              },
            });
          }
          return new Response("Accès privé requis.", {
            status: 401,
            headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
          });
        }
        verifiedPrivateToken = candidateToken;
      } else if (request.method === "POST") {
        return new Response("Méthode non autorisée.", { status: 405 });
      }

      const prefixes: string[] = [];
      if (siteRecord?.user_id) {
        const safeOwner = String(siteRecord.user_id).replace(/\.\./g, "_").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
        prefixes.push(`dkd-studio-sites/${safeOwner}/${slug}/`);
        prefixes.push(`dkd-studio-sites/${siteRecord.user_id}/${slug}/`);
      }
      // Compatibilité descendante avec d'anciens sites publiés avant le cloisonnement par user_id
      prefixes.push(`dkd-studio-sites/${slug}/`);

      let obj: R2ObjectBody | null = null;
      let servedPath = rawAsset;
      for (const prefix of prefixes) {
        obj = await env.BUCKET.get(`${prefix}${rawAsset}`);
        if (obj) break;
        if (!rawAsset.includes(".")) {
          obj = await env.BUCKET.get(`${prefix}index.html`);
          if (obj) {
            servedPath = "index.html";
            break;
          }
        }
      }

      if (!obj) {
        return new Response("Site ou ressource introuvable.", {
          status: 404,
          headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
        });
      }

      const contentType = obj.httpMetadata?.contentType || "text/html; charset=utf-8";
      const isHtmlDoc = contentType.toLowerCase().includes("text/html") || servedPath.endsWith(".html");
      const headers = new Headers();
      headers.set("Content-Type", contentType);
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Referrer-Policy", "no-referrer");
      headers.set(
        "Cache-Control",
        isPrivateSite
          ? isHtmlDoc
            ? "private, no-store"
            : "private, max-age=300"
          : isHtmlDoc
            ? "public, max-age=60"
            : isContentHashedAssetPath(servedPath)
              ? "public, max-age=31536000, immutable"
              : "public, max-age=300, must-revalidate"
      );

      if (isHtmlDoc) {
        if (siteRecord) {
          ctx.waitUntil(
            env.DB
              .prepare("UPDATE dkd_studio_published_sites SET views_count = COALESCE(views_count, 0) + 1 WHERE slug = ?")
              .bind(slug)
              .run()
              .catch(() => {})
          );
        }
        // Isolation XSS totale (origine opaque `null`) + shim localStorage/sessionStorage anti-SecurityError
        headers.set(
          "Content-Security-Policy",
          "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads"
        );
        let rawHtml = await obj.text();
        // Pour un site privé, injecter <base href="/sites/:slug/__at/:token/"> afin que les ES modules Vite
        // (`<script type="module" crossorigin>` + chunks dynamiques) chargent avec autorisation depuis l'origine opaque !
        if (isPrivateSite && verifiedPrivateToken) {
          const baseTag = `<base href="${url.origin}/sites/${slug}/__at/${encodeURIComponent(verifiedPrivateToken)}/">`;
          if (/<head[^>]*>/i.test(rawHtml)) {
            rawHtml = rawHtml.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
          } else {
            rawHtml = `${baseTag}${rawHtml}`;
          }
        }
        return new Response(injectPublishedSiteShims(rawHtml), { status: 200, headers });
      }

      // ESSENTIEL POUR VITE ES MODULES SOUS CSP SANDBOX :
      // Le HTML tourne en origine opaque `null`, donc `<script type="module" crossorigin>` exige ACAO: * sur les assets !
      headers.set("Access-Control-Allow-Origin", "*");
      headers.set("Cross-Origin-Resource-Policy", "cross-origin");
      return new Response(obj.body, { status: 200, headers });
    }

    // ------------------------------------------------------------------------
    // 4. Catalogue modèles + Crédits IA live : GET /api/models
    // ------------------------------------------------------------------------
    if (url.pathname === "/api/models" && request.method === "GET") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      const { models, maintenance } = await resolveStudioCatalog(env);
      const credits = auth.verified ? await getUserCreditsSnapshot(env.DB, auth.userId) : null;

      const publicModels = [
        {
          id: "agent-delmas",
          name: "Agent Delmas (Auto Code & Linux)",
          badge: "Recommandé",
          description: "Orchestre automatiquement le meilleur moteur IA actif + machine Linux isolée.",
        },
        ...models.map((m) => ({
          id: m.id,
          name: m.name,
          badge: m.badge,
          provider: m.provider,
          isDefault: Boolean(m.isDefault),
          description: m.description,
        })),
      ];

      return json(
        {
          success: true,
          models: publicModels,
          defaultModel: "agent-delmas",
          credits,
          maintenance,
          sandboxEngine: "cloudflare-containers",
        },
        200,
        cors
      );
    }

    // ------------------------------------------------------------------------
    // 4B. Tâches Agent en cours en arrière-plan : GET /api/sandbox/active-jobs
    // ------------------------------------------------------------------------
    if (url.pathname === "/api/sandbox/active-jobs" && request.method === "GET") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }
      const jobs = await listUserActiveAgentJobs(env.DB, auth.userId);
      return json({ success: true, jobs }, 200, cors);
    }

    // ------------------------------------------------------------------------
    // 5. Routes authentifiées Sandbox par projet : /api/sandbox/:projectId/...
    // ------------------------------------------------------------------------
    const sbMatch = url.pathname.match(/^\/api\/sandbox\/([^/]+)\/(.+)$/);
    if (sbMatch) {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) {
        return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      }
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }

      const projectId = sanitizeProjectId(sbMatch[1]);
      const action = sbMatch[2];
      if (!projectId) {
        return json({ success: false, error: "Identifiant de projet invalide." }, 400, cors);
      }

      await ensureEnterpriseStudioSchema(env.DB);

      let ownership = await verifyProjectOwnership(env.DB, projectId, auth.userId);
      if (!ownership.allowed) {
        return json({ success: false, error: "Accès refusé à ce projet." }, 403, cors);
      }

      // ANTI-SQUATTING `projectId` : seuls `/hydrate`, `/agent` et `/preview/start` peuvent enregistrer
      // atomiquement un nouveau projet dans D1 ; les autres routes exigent un projet existant appartenant à l'utilisateur.
      const canCreateProjectRoute =
        (action === "hydrate" && request.method === "POST") ||
        (action === "agent" && request.method === "POST") ||
        (action === "preview/start" && request.method === "POST");

      if (!ownership.exists) {
        if (canCreateProjectRoute) {
          ownership = await claimNewProjectOwnershipAtomically(env.DB, projectId, auth.userId);
          if (!ownership.allowed) {
            return json({ success: false, error: "Accès refusé à ce projet." }, 403, cors);
          }
        } else if (action === "agent/status") {
          // Ne JAMAIS toucher ni revendiquer le Durable Object d'un projet inexistant (anti-squatting DO)
          return json({ success: true, job: null, pendingInteraction: null, files: null }, 200, cors);
        } else if (action === "agent/cancel") {
          return json({ success: true, cancelled: false }, 200, cors);
        } else if (action === "preview/stop") {
          return json({ success: true }, 200, cors);
        } else {
          return json(
            { success: false, error: "Projet introuvable. Créez ou ouvrez d'abord un projet dans DKD Studio." },
            404,
            cors
          );
        }
      }

      const stub = env.PROJECT_SANDBOX.get(env.PROJECT_SANDBOX.idFromName(projectId)) as unknown as ProjectSandbox;
      try {
        await stub.assertOwner(auth.userId, projectId);
      } catch (ownErr: any) {
        return json({ success: false, error: ownErr?.message || "Accès refusé à cet espace." }, 403, cors);
      }

      // Helper pour hydrater depuis R2 (sans limite 1 Mo) ou D1 legacy uniquement si le conteneur démarre à froid
      const hydrateFromDbIfNeeded = async (overrideFiles?: Record<string, string>, forceOverwrite = false) => {
        if (overrideFiles && Object.keys(overrideFiles).length > 0) {
          await stub.hydrateFiles(projectId, overrideFiles, forceOverwrite);
          return;
        }
        const alreadyHydrated = await stub.isWorkspaceHydrated().catch(() => false);
        if (alreadyHydrated) return;
        const storedFiles = await loadProjectFilesFromR2OrD1(env.BUCKET, ownership.row);
        if (Object.keys(storedFiles).length > 0) {
          await stub.hydrateFiles(projectId, storedFiles, false);
        }
      };

      // POST /api/sandbox/:projectId/hydrate (force: true pour Rollback Git & Remplacement global)
      if (action === "hydrate" && request.method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const files = body?.files && typeof body.files === "object" ? body.files : undefined;
        const forceOverwrite = Boolean(body?.force);
        await hydrateFromDbIfNeeded(files, forceOverwrite);
        const list = await stub.listFiles(projectId);
        const status = await stub.getServerStatus();
        let previewUrl: string | null = null;
        if (status.running && status.port) {
          const pt = await createPreviewToken(env, projectId, auth.userId);
          previewUrl = buildPreviewUrl(env, url.origin, projectId, pt);
        }
        return json({ success: true, filesCount: list.length, filesList: list, previewUrl, server: status }, 200, cors);
      }

      // GET /api/sandbox/:projectId/files
      if (action === "files" && request.method === "GET") {
        await hydrateFromDbIfNeeded();
        const snapshot = await stub.exportSnapshot(projectId);
        return json({ success: true, files: snapshot.files, totalBytes: snapshot.totalBytes }, 200, cors);
      }

      // PUT /api/sandbox/:projectId/file (écrit dans le conteneur/DO ET persiste immédiatement dans R2 + D1)
      if (action === "file" && request.method === "PUT") {
        const body: any = await request.json().catch(() => null);
        if (!body?.path) return json({ success: false, error: "Chemin manquant." }, 400, cors);
        const filePath = String(body.path);
        const fileBase = filePath.replace(/\\/g, "/").split("/").pop() || "";
        if (fileBase === ".env" || (fileBase.startsWith(".env.") && !fileBase.endsWith(".example") && !fileBase.endsWith(".sample"))) {
          return json(
            { success: false, error: "Utilisez le gestionnaire Secrets (.env) pour modifier les variables d'environnement." },
            400,
            cors
          );
        }
        const fileContent = String(body.content ?? "");
        const contentBytes = new TextEncoder().encode(fileContent).byteLength;
        const quota = await checkUserStudyCloudStorageQuota(env.DB, auth.userId, contentBytes);
        if (!quota.allowed) {
          return json({ success: false, code: "STORAGE_QUOTA_EXCEEDED", error: quota.error || "Quota stockage dépassé." }, 413, cors);
        }
        await hydrateFromDbIfNeeded();
        const res = await stub.writeFile(filePath, fileContent, projectId);
        await persistSingleFileDeltaToR2AndD1({
          db: env.DB,
          bucket: env.BUCKET,
          userId: auth.userId,
          projectId,
          existingRow: ownership.row,
          path: res.path || filePath,
          content: fileContent,
          deleted: false,
        });
        return json({ success: true, ...res }, 200, cors);
      }

      // DELETE /api/sandbox/:projectId/file (supprime dans le conteneur/DO ET synchronise R2 + D1)
      if (action === "file" && request.method === "DELETE") {
        const path = url.searchParams.get("path") || "";
        if (!path) return json({ success: false, error: "Chemin manquant." }, 400, cors);
        await hydrateFromDbIfNeeded();
        const res = await stub.deleteFile(path, projectId);
        await persistSingleFileDeltaToR2AndD1({
          db: env.DB,
          bucket: env.BUCKET,
          userId: auth.userId,
          projectId,
          existingRow: ownership.row,
          path,
          deleted: true,
        });
        return json({ success: true, ...res }, 200, cors);
      }

      // POST /api/sandbox/:projectId/exec (Terminal interactif réel Linux — protégé par rate-limit, crédits/projet, ulimit & timeout)
      if (action === "exec" && request.method === "POST") {
        const rl = checkRateLimit(`exec:${auth.userId}`, 25, 60_000);
        if (!rl.allowed) {
          return json(
            { success: false, error: `Trop de commandes terminal. Réessayez dans ${rl.retryAfterSec}s.` },
            429,
            cors
          );
        }
        const creditsSnap = await getUserCreditsSnapshot(env.DB, auth.userId);
        const hasSavedContent =
          Number(ownership.row?.size_bytes || 0) > 0 ||
          (ownership.row?.r2_workspace_key && String(ownership.row.r2_workspace_key).length > 0);
        if (creditsSnap.balance < 0.05 && !hasSavedContent) {
          return json(
            {
              success: false,
              code: "INSUFFICIENT_CREDITS",
              error: "Solde de crédits IA requis pour exécuter des commandes dans un nouveau conteneur Linux.",
            },
            402,
            cors
          );
        }
        const body: any = await request.json().catch(() => null);
        const command = String(body?.command || "").trim();
        if (!command) return json({ success: false, error: "Commande vide." }, 400, cors);
        await hydrateFromDbIfNeeded();
        try {
          const res = await stub.execCommand(command, projectId, 45_000, { userTerminal: true });
          const list = await stub.listFiles(projectId);
          return json({ success: true, ...res, filesCount: list.length }, 200, cors);
        } catch (execErr: any) {
          return json({ success: false, error: execErr?.message || "Commande bloquée par sécurité." }, 400, cors);
        }
      }

      // POST /api/sandbox/:projectId/preview/start (protégé par rate-limit, crédits/projet, whitelist commande et bornage port)
      if (action === "preview/start" && request.method === "POST") {
        const rl = checkRateLimit(`preview_start:${auth.userId}`, 15, 60_000);
        if (!rl.allowed) {
          return json(
            { success: false, error: `Trop de démarrages serveur rapprochés. Réessayez dans ${rl.retryAfterSec}s.` },
            429,
            cors
          );
        }
        const body: any = await request.json().catch(() => ({}));
        const cmdCheck = validateSafeDevCommand(body?.command ? String(body.command) : undefined);
        if (!cmdCheck.ok) {
          return json({ success: false, error: cmdCheck.error }, 400, cors);
        }
        const safePort = sanitizeDevPort(body?.port ? Number(body.port) : undefined);
        const creditsSnap = await getUserCreditsSnapshot(env.DB, auth.userId);
        const hasSavedProject =
          Number(ownership.row?.files_count || 0) > 0 ||
          (ownership.row?.r2_workspace_key && String(ownership.row.r2_workspace_key).length > 0);
        if (creditsSnap.balance < 0.05 && !hasSavedProject) {
          return json(
            {
              success: false,
              code: "INSUFFICIENT_CREDITS",
              error: "Solde de crédits IA requis pour démarrer un serveur dans un nouveau conteneur Linux.",
            },
            402,
            cors
          );
        }
        await hydrateFromDbIfNeeded(body?.files);
        const projectSecrets = await loadProjectSecretsFromR2(env.BUCKET, auth.userId, projectId);
        if (projectSecrets.length > 0) {
          await stub.syncProjectSecrets(projectSecrets, projectId).catch(() => {});
        }
        const srv = await stub.startDevServer(projectId, cmdCheck.command, safePort);
        let previewUrl: string | null = null;
        if (srv.ok) {
          const pt = await createPreviewToken(env, projectId, auth.userId);
          previewUrl = buildPreviewUrl(env, url.origin, projectId, pt);
        }
        return json({ success: srv.ok, previewUrl, ...srv }, srv.ok ? 200 : 500, cors);
      }

      // GET /api/sandbox/:projectId/preview/token (Rafraîchir instantanément un jeton d'aperçu signé)
      if (action === "preview/token" && request.method === "GET") {
        const pt = await createPreviewToken(env, projectId, auth.userId);
        const previewUrl = buildPreviewUrl(env, url.origin, projectId, pt);
        return json({ success: true, previewUrl }, 200, cors);
      }

      // POST /api/sandbox/:projectId/preview/stop
      if (action === "preview/stop" && request.method === "POST") {
        await stub.stopDevServer(projectId);
        return json({ success: true }, 200, cors);
      }

      // GET /api/sandbox/:projectId/agent/status (Reprise live après rechargement / mise à jour !)
      if (action === "agent/status" && request.method === "GET") {
        const job = await getLatestProjectAgentJob(env.DB, projectId, auth.userId);
        if (!job) {
          return json({ success: true, job: null }, 200, cors);
        }

        // Toujours signer un jeton HMAC frais si un aperçu existe ou si le serveur tourne
        let livePreviewUrl = job.previewUrl;
        try {
          const st = await stub.getServerStatus();
          if ((st.running && st.port) || job.previewUrl) {
            const pt = await createPreviewToken(env, projectId, auth.userId);
            livePreviewUrl = buildPreviewUrl(env, url.origin, projectId, pt);
          }
        } catch {
          if (job.previewUrl) {
            const pt = await createPreviewToken(env, projectId, auth.userId);
            livePreviewUrl = buildPreviewUrl(env, url.origin, projectId, pt);
          }
        }

        // Rembourser automatiquement toute réservation held orpheline (> 12 min) si le job a expiré
        if (job.status === "error") {
          await reconcileExpiredCreditReservations(env.DB, auth.userId).catch(() => {});
        }

        // Ne JAMAIS scanner R2 + exportSnapshot() toutes les 2,2 s pendant que l'agent est en cours !
        // Les fichiers sont livrés uniquement quand la tâche est terminée (ou sur demande explicite hors exécution).
        let files: Record<string, string> | undefined;
        const wantFiles =
          job.status === "done" ||
          (url.searchParams.get("includeFiles") === "1" && job.status !== "running");
        if (wantFiles) {
          const dbFiles = await loadProjectFilesFromR2OrD1(env.BUCKET, ownership.row);
          let snapFiles: Record<string, string> = {};
          try {
            const snap = await stub.exportSnapshot(projectId);
            if (snap && snap.files && typeof snap.files === "object") {
              snapFiles = snap.files;
            }
          } catch {}
          const merged: Record<string, string> = { ...dbFiles, ...snapFiles };
          if (Object.keys(merged).length > 0) {
            files = merged;
          }
        }

        const pendingInteraction = await getPendingProjectInteraction(env.DB, projectId, auth.userId).catch(
          () => null
        );

        return json(
          {
            success: true,
            job: { ...job, previewUrl: livePreviewUrl },
            pendingInteraction,
            files: files || null,
          },
          200,
          cors
        );
      }

      // POST /api/sandbox/:projectId/agent/respond (Phase 7B : répondre à ask_user / plan_approval / permission_request)
      if (action === "agent/respond" && request.method === "POST") {
        const body: any = await request.json().catch(() => null);
        const interactionId = String(body?.interactionId || "").trim();
        const rawDecision = String(body?.decision || "answered").toLowerCase();
        const decision: "approved" | "rejected" | "answered" =
          rawDecision === "approved" || rawDecision === "rejected" ? rawDecision : "answered";
        const answer = String(body?.answer ?? "").trim();
        if (!interactionId) {
          return json({ success: false, error: "Identifiant d'interaction manquant." }, 400, cors);
        }
        const resolved = await resolveAgentInteraction(env.DB, {
          interactionId,
          projectId,
          userId: auth.userId,
          decision,
          answer,
        });
        return json({ success: true, resolved }, 200, cors);
      }

      // GET / PUT /api/sandbox/:projectId/mcp (Phase 7B : configuration & découverte des serveurs MCP du projet)
      if (action === "mcp" && request.method === "GET") {
        await hydrateFromDbIfNeeded();
        const f = await stub.readFile(".dkd/mcp.json", projectId, { allowProtected: true });
        const servers = parseMcpConfigFromFile(f.exists ? f.content : "");
        const shouldTest = url.searchParams.get("test") === "1";
        if (shouldTest && servers.length > 0) {
          const discovered = await discoverMcpToolsForServers(servers);
          return json(
            {
              success: true,
              servers,
              serverStatuses: discovered.serverStatuses,
              tools: discovered.tools.map((t) => ({
                name: t.qualifiedName,
                serverId: t.serverId,
                serverName: t.serverName,
                remoteToolName: t.remoteToolName,
                description: t.spec.description,
                readOnly: t.readOnly,
              })),
            },
            200,
            cors
          );
        }
        return json({ success: true, servers, serverStatuses: [], tools: [] }, 200, cors);
      }

      if (action === "mcp" && request.method === "PUT") {
        const body: any = await request.json().catch(() => null);
        const rawServers: any[] = Array.isArray(body?.servers) ? body.servers : [];
        const validated: McpServerConfig[] = [];
        for (const s of rawServers.slice(0, 6)) {
          const check = validateMcpServerUrl(String(s?.url || ""));
          if (!check.ok || !check.normalized) {
            return json({ success: false, error: check.error || "URL MCP invalide." }, 400, cors);
          }
          const safeHeaders: Record<string, string> = {};
          if (s?.headers && typeof s.headers === "object") {
            for (const [k, v] of Object.entries(s.headers)) {
              if (typeof k === "string" && typeof v === "string" && k.length < 64 && v.length < 1024) {
                safeHeaders[k] = v;
              }
            }
          }
          validated.push({
            id: String(s?.id || s?.name || `mcp_${validated.length + 1}`),
            name: String(s?.name || s?.id || "Serveur MCP").slice(0, 60),
            url: check.normalized,
            enabled: s?.enabled !== false,
            readOnly: Boolean(s?.readOnly),
            ...(Object.keys(safeHeaders).length > 0 ? { headers: safeHeaders } : {}),
          });
        }
        await hydrateFromDbIfNeeded();
        const serialized = serializeMcpConfig(validated);
        await stub.writeFile(".dkd/mcp.json", serialized, projectId, { allowProtected: true });
        await persistSingleFileDeltaToR2AndD1({
          db: env.DB,
          bucket: env.BUCKET,
          userId: auth.userId,
          projectId,
          existingRow: ownership.row,
          path: ".dkd/mcp.json",
          content: serialized,
          deleted: false,
        });
        const discovered =
          body?.test !== false && validated.length > 0
            ? await discoverMcpToolsForServers(validated)
            : { tools: [], serverStatuses: [] };
        return json(
          {
            success: true,
            servers: validated,
            serverStatuses: discovered.serverStatuses,
            toolsCount: discovered.tools.length,
          },
          200,
          cors
        );
      }

      // GET / PUT /api/sandbox/:projectId/secrets (Lot 4 : Gestionnaire .env / Secrets isolé du code source & R2 public)
      if (action === "secrets" && request.method === "GET") {
        const entries = await loadProjectSecretsFromR2(env.BUCKET, auth.userId, projectId);
        if (entries.length > 0) {
          await stub.syncProjectSecrets(entries, projectId).catch(() => {});
        }
        return json(
          {
            success: true,
            secrets: entries.map((e) => ({
              key: e.key,
              value: e.value,
              isPublicVite: e.key.startsWith("VITE_"),
              updatedAt: e.updatedAt,
            })),
          },
          200,
          cors
        );
      }

      if (action === "secrets" && request.method === "PUT") {
        const rl = checkRateLimit(`secrets:${auth.userId}`, 30, 60_000);
        if (!rl.allowed) {
          return json(
            { success: false, error: `Trop de modifications de secrets. Réessayez dans ${rl.retryAfterSec}s.` },
            429,
            cors
          );
        }
        const body: any = await request.json().catch(() => null);
        const validated = validateAndNormalizeSecrets(body?.secrets);
        if (!validated.ok) {
          return json({ success: false, error: validated.error }, 400, cors);
        }
        await saveProjectSecretsToR2(env.BUCKET, auth.userId, projectId, validated.entries);
        await stub.syncProjectSecrets(validated.entries, projectId);
        return json(
          {
            success: true,
            count: validated.entries.length,
            secrets: validated.entries.map((e) => ({
              key: e.key,
              value: e.value,
              isPublicVite: e.key.startsWith("VITE_"),
              updatedAt: e.updatedAt,
            })),
          },
          200,
          cors
        );
      }

      // GET / PUT /api/sandbox/:projectId/hooks (Phase 7B : règles déterministes .dkd/hooks.json)
      if (action === "hooks" && request.method === "GET") {
        await hydrateFromDbIfNeeded();
        const f = await stub.readFile(".dkd/hooks.json", projectId);
        return json({ success: true, hooks: parseHooksConfig(f.exists ? f.content : "") }, 200, cors);
      }

      if (action === "hooks" && request.method === "PUT") {
        const body: any = await request.json().catch(() => null);
        const hooksObj = body?.hooks && typeof body.hooks === "object" ? body.hooks : {};
        const serialized = JSON.stringify(hooksObj, null, 2);
        await hydrateFromDbIfNeeded();
        await stub.writeFile(".dkd/hooks.json", serialized, projectId);
        await persistSingleFileDeltaToR2AndD1({
          db: env.DB,
          bucket: env.BUCKET,
          userId: auth.userId,
          projectId,
          existingRow: ownership.row,
          path: ".dkd/hooks.json",
          content: serialized,
          deleted: false,
        });
        return json({ success: true, hooks: parseHooksConfig(serialized) }, 200, cors);
      }

      // POST /api/sandbox/:projectId/agent/cancel (Annulation EXPLICITE instantanée D1 + DO mémoire)
      if (action === "agent/cancel" && request.method === "POST") {
        const [cancelled] = await Promise.all([
          requestCancelProjectAgentJobs(env.DB, projectId, auth.userId),
          stub.cancelActiveAgentJob().catch(() => null),
        ]);
        return json({ success: true, cancelled }, 200, cors);
      }

      // POST /api/sandbox/:projectId/agent (EXÉCUTION AUTONOME HÉBERGÉE DANS LE DURABLE OBJECT + VERROU + HEARTBEAT ALARM + SSE!)
      if (action === "agent" && request.method === "POST") {
        const rl = checkRateLimit(`agent:${auth.userId}`, 12, 60_000);
        if (!rl.allowed) {
          return json(
            { success: false, error: `Trop de requêtes Agent Delmas. Réessayez dans ${rl.retryAfterSec}s.` },
            429,
            cors
          );
        }
        const body: any = await request.json().catch(() => null);
        if (!body) return json({ success: false, error: "JSON invalide." }, 400, cors);

        let initialFiles: Record<string, string> | undefined =
          body.files && typeof body.files === "object" ? body.files : undefined;
        if (!initialFiles || Object.keys(initialFiles).length === 0) {
          const storedFiles = await loadProjectFilesFromR2OrD1(env.BUCKET, ownership.row);
          if (Object.keys(storedFiles).length > 0) {
            initialFiles = storedFiles;
          }
        }

        const requestedMode = String(body.mode || "agent").toLowerCase();
        const permissionMode = normalizePermissionMode(body.permissionMode, requestedMode);

        return stub.fetch(
          new Request("https://do.internal/__internal/agent", {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({
              workerOrigin: url.origin,
              userId: auth.userId,
              projectId,
              projectName: String(body.projectName || ownership.row?.name || "Nouvelle application"),
              template: String(body.template || ownership.row?.template || "web-react"),
              prompt: String(body.prompt || "").trim(),
              mode: requestedMode,
              permissionMode,
              designPresetId: typeof body.designPresetId === "string" ? body.designPresetId.trim().slice(0, 48) : null,
              modelId: String(body.modelId || "agent-delmas"),
              history: Array.isArray(body.history) ? body.history : [],
              imageDataUrl: typeof body.imageDataUrl === "string" ? body.imageDataUrl : null,
              initialFiles,
              corsHeaders: cors,
            }),
          })
        );
      }

      // POST /api/sandbox/:projectId/publish (Vrai `vite build` Linux -> R2 cloisonné par compte -> URL publique ou privée)
      if (action === "publish" && request.method === "POST") {
        const rl = checkRateLimit(`publish:${auth.userId}`, 8, 60_000);
        if (!rl.allowed) {
          return json(
            { success: false, error: `Trop de publications rapprochées. Réessayez dans ${rl.retryAfterSec}s.` },
            429,
            cors
          );
        }
        const body: any = await request.json().catch(() => ({}));
        await hydrateFromDbIfNeeded(body?.files);
        const projectSecrets = await loadProjectSecretsFromR2(env.BUCKET, auth.userId, projectId);
        if (projectSecrets.length > 0) {
          await stub.syncProjectSecrets(projectSecrets, projectId).catch(() => {});
        }

        const slug = sanitizeSlug(body?.slug || ownership.row?.name || projectId) || `app-${projectId.slice(-6)}`;
        if (slug.length < 3) {
          return json({ success: false, error: "Le nom de lien doit contenir au moins 3 caractères." }, 400, cors);
        }

        // ANTI-VOL DE SLUG : vérifier que ce slug n'appartient pas déjà à un autre compte StudyCloud !
        const existingSlugOwner: any = await env.DB
          .prepare("SELECT user_id, size_bytes, r2_key, access_key FROM dkd_studio_published_sites WHERE slug = ? LIMIT 1")
          .bind(slug)
          .first()
          .catch(() => null);
        if (existingSlugOwner && String(existingSlugOwner.user_id) !== auth.userId) {
          return json(
            {
              success: false,
              error: `Le lien « ${slug} » est déjà réservé par un autre utilisateur. Choisissez un autre nom.`,
            },
            409,
            cors
          );
        }

        const accessType: "public" | "private" = body?.accessType === "private" ? "private" : "public";
        const rawAccessKeyFull = accessType === "private" ? String(body?.accessKey || "").trim() : "";
        const isEchoedExistingHash = rawAccessKeyFull.startsWith("sha256:");
        const rawAccessKey = isEchoedExistingHash ? "" : rawAccessKeyFull.slice(0, 64);
        let hashedAccessKey = "";
        if (accessType === "private") {
          if (rawAccessKey.length >= 6) {
            hashedAccessKey = await hashPrivateSiteKey(slug, rawAccessKey);
          } else if (
            rawAccessKey.length === 0 &&
            existingSlugOwner &&
            String(existingSlugOwner.user_id) === auth.userId &&
            String(existingSlugOwner.access_key || "").trim().length >= 3
          ) {
            hashedAccessKey = String(existingSlugOwner.access_key);
          } else if (rawAccessKey.length >= 3 && rawAccessKey.length < 6) {
            return json({ success: false, error: "Utilisez une clé d'accès privée d'au moins 6 caractères pour une sécurité optimale." }, 400, cors);
          } else {
            return json({ success: false, error: "Définissez une clé d'accès d'au moins 6 caractères." }, 400, cors);
          }
        }

        const built = await stub.buildForPublish(projectId);
        if (!built.ok) {
          return json({ success: false, error: built.error, buildLog: built.buildLog }, 400, cors);
        }

        const totalSize = built.assets.reduce((acc, a) => acc + Number(a.size || 0), 0);
        const prevSiteBytes = Number(existingSlugOwner?.size_bytes || 0);
        const deltaBytes = Math.max(0, totalSize - prevSiteBytes);
        const quota = await checkUserStudyCloudStorageQuota(env.DB, auth.userId, deltaBytes);
        if (!quota.allowed) {
          return json(
            {
              success: false,
              code: "STORAGE_QUOTA_EXCEEDED",
              error: quota.error || "Espace de stockage StudyCloud insuffisant pour publier cette application.",
            },
            413,
            cors
          );
        }

        const safeOwner = String(auth.userId).replace(/\.\./g, "_").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
        const targetPrefix = `dkd-studio-sites/${safeOwner}/${slug}/`;

        // Nettoyer les anciens fichiers orphelins (ex. anciens bundles Vite hashés) sous ce slug
        const deletePrefixObjects = async (prefix: string) => {
          let cursor: string | undefined = undefined;
          let guard = 0;
          do {
            const listed = await env.BUCKET.list({ prefix, cursor, limit: 200 });
            const keys = listed.objects.map((o) => o.key);
            if (keys.length > 0) await env.BUCKET.delete(keys).catch(() => {});
            cursor = listed.truncated ? listed.cursor : undefined;
            guard++;
          } while (cursor && guard < 10);
        };

        // Si le projet avait un ancien slug différent, nettoyer l'ancien site R2 + D1
        const prevProjRow: any = await env.DB
          .prepare("SELECT published_slug, publish_history_json FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1")
          .bind(projectId, auth.userId)
          .first()
          .catch(() => null);
        if (prevProjRow?.published_slug && prevProjRow.published_slug !== slug) {
          await deletePrefixObjects(`dkd-studio-sites/${safeOwner}/${prevProjRow.published_slug}/`).catch(() => {});
          await env.DB
            .prepare("DELETE FROM dkd_studio_published_sites WHERE slug = ? AND user_id = ?")
            .bind(prevProjRow.published_slug, auth.userId)
            .run()
            .catch(() => {});
        }

        // Uploader d'abord les nouveaux fichiers, puis supprimer uniquement les anciens fichiers orphelins (zéro coupure 404)
        const uploadedKeys = new Set<string>();
        for (const asset of built.assets) {
          const cleanAssetPath = String(asset.path || "").replace(/\\/g, "/").replace(/^\/+/, "");
          if (!cleanAssetPath || cleanAssetPath.includes("..")) continue;
          const fullKey = `${targetPrefix}${cleanAssetPath}`;
          const bytes = base64ToUint8Array(asset.base64);
          await env.BUCKET.put(fullKey, bytes, {
            httpMetadata: { contentType: asset.contentType },
          });
          uploadedKeys.add(fullKey);
        }

        // Nettoyer uniquement les anciens objets qui ne font plus partie de la nouvelle build
        let cleanupCursor: string | undefined = undefined;
        let cleanupGuard = 0;
        do {
          const listed = await env.BUCKET.list({ prefix: targetPrefix, cursor: cleanupCursor, limit: 200 });
          const staleKeys = listed.objects.map((o) => o.key).filter((k) => !uploadedKeys.has(k));
          if (staleKeys.length > 0) await env.BUCKET.delete(staleKeys).catch(() => {});
          cleanupCursor = listed.truncated ? listed.cursor : undefined;
          cleanupGuard++;
        } while (cleanupCursor && cleanupGuard < 10);

        // URL canonique avec slash final `/` pour garantir la résolution de `./assets/...` et `./images/...`
        const publishedUrl = `${url.origin}/sites/${slug}/`;
        const now = new Date().toISOString();
        const indexR2Key = `${targetPrefix}index.html`;
        const siteTitle = String(body?.title || ownership.row?.name || slug).slice(0, 80);

        let history: any[] = [];
        try {
          history = JSON.parse(prevProjRow?.publish_history_json || "[]");
        } catch {}
        if (!Array.isArray(history)) history = [];
        history.unshift({
          id: `pub_${Date.now()}`,
          slug,
          url: publishedUrl,
          title: siteTitle,
          accessType,
          sizeBytes: totalSize,
          publishedAt: now,
          status: "live",
        });
        history = history.slice(0, 20);

        await env.DB
          .prepare(`
            INSERT INTO dkd_studio_published_sites
              (slug, project_id, user_id, title, logo, r2_key, size_bytes, access_type, access_key, is_active, views_count, published_at, updated_at)
            VALUES (?, ?, ?, ?, 'DKD', ?, ?, ?, ?, 1, 0, ?, ?)
            ON CONFLICT(slug) DO UPDATE SET
              project_id = excluded.project_id,
              title = excluded.title,
              r2_key = excluded.r2_key,
              size_bytes = excluded.size_bytes,
              access_type = excluded.access_type,
              access_key = excluded.access_key,
              is_active = 1,
              updated_at = excluded.updated_at
          `)
          .bind(slug, projectId, auth.userId, siteTitle, indexR2Key, totalSize, accessType, hashedAccessKey, now, now)
          .run()
          .catch(() => {});

        await env.DB
          .prepare(`
            UPDATE dkd_studio_projects
            SET published_slug = ?, published_url = ?, is_published = 1, access_type = ?, access_key = ?,
                published_at = ?, publish_history_json = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
          `)
          .bind(slug, publishedUrl, accessType, hashedAccessKey, now, JSON.stringify(history), now, projectId, auth.userId)
          .run()
          .catch(() => {});

        await syncUnifiedStudioStorageSummary(env.DB, auth.userId);

        return json(
          {
            success: true,
            slug,
            publishedUrl,
            accessType,
            filesPublished: built.assets.length,
            sizeBytes: totalSize,
            publishedAt: now,
            publishHistory: history,
            buildLog: built.buildLog.slice(-3000),
          },
          200,
          cors
        );
      }
    }

    return json({ success: false, error: "Route introuvable." }, 404, cors);
  },
} satisfies ExportedHandler<Env>;
