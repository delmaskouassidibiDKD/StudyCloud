import { Env } from "./types";
import {
  buildCorsHeaders,
  createPreviewToken,
  resolveVerifiedStudyCloudUser,
  sanitizeProjectId,
  verifyPreviewToken,
  verifyProjectOwnership,
} from "./auth";
import { getUserCreditsSnapshot } from "./credits";
import { resolveStudioCatalog } from "./llmProvider";
import { runAutonomousAgentSse } from "./agentLoop";
import {
  getLatestProjectAgentJob,
  listUserActiveAgentJobs,
  requestCancelProjectAgentJobs,
} from "./agentJobs";
import type { ProjectSandbox } from "./sandboxDo";

export { ProjectSandbox } from "./sandboxDo";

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

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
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
      return json({ success: true, service: "dkd-studio-sandbox", runtime: "cloudflare-containers-debian-trixie" }, 200, cors);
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
      const cookies = parseCookies(request.headers.get("Cookie"));
      const cookieKey = `dkd_pv_${projectId}`;
      const pt = queryPt || cookies[cookieKey] || "";

      // Vérifier que le jeton HMAC n'est pas expiré (et déposer un cookie pour les sous-requêtes JS/CSS/HMR)
      const valid = pt ? await verifyPreviewToken(env, projectId, pt) : false;
      if (!valid) {
        return new Response("Session d'aperçu expirée. Actualisez depuis DKD Studio.", { status: 401 });
      }

      const stub = env.PROJECT_SANDBOX.get(env.PROJECT_SANDBOX.idFromName(projectId));
      const upstream = await stub.fetch(request);

      if (queryPt) {
        const headers = new Headers(upstream.headers);
        headers.append(
          "Set-Cookie",
          `${cookieKey}=${encodeURIComponent(queryPt)}; Path=/preview/${projectId}; SameSite=None; Secure; HttpOnly; Max-Age=21600`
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
    // 3. Sites publiés multi-fichiers depuis R2 : GET /sites/:slug/*
    // ------------------------------------------------------------------------
    const siteMatch = url.pathname.match(/^\/sites\/([a-z0-9-]+)(?:\/(.*))?$/i);
    if (siteMatch && request.method === "GET") {
      const slug = sanitizeSlug(siteMatch[1]);
      const assetPath = (siteMatch[2] || "index.html").replace(/^\/+/, "") || "index.html";
      const r2Key = `dkd-studio-sites/${slug}/${assetPath}`;

      let obj = await env.BUCKET.get(r2Key);
      if (!obj && !assetPath.includes(".")) {
        // SPA fallback -> index.html
        obj = await env.BUCKET.get(`dkd-studio-sites/${slug}/index.html`);
      }
      if (!obj) {
        return new Response("Site ou ressource introuvable.", { status: 404 });
      }
      const headers = new Headers();
      headers.set("Content-Type", obj.httpMetadata?.contentType || "text/html; charset=utf-8");
      headers.set("Cache-Control", assetPath === "index.html" ? "public, max-age=60" : "public, max-age=31536000, immutable");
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

      const ownership = await verifyProjectOwnership(env.DB, projectId, auth.userId);
      if (!ownership.allowed) {
        return json({ success: false, error: "Accès refusé à ce projet." }, 403, cors);
      }

      const stub = env.PROJECT_SANDBOX.get(env.PROJECT_SANDBOX.idFromName(projectId)) as unknown as ProjectSandbox;

      // Helper pour hydrater depuis D1 si le conteneur démarre à froid
      const hydrateFromDbIfNeeded = async (overrideFiles?: Record<string, string>) => {
        if (overrideFiles && Object.keys(overrideFiles).length > 0) {
          await stub.hydrateFiles(projectId, overrideFiles, false);
          return;
        }
        if (ownership.row?.files_json) {
          try {
            const parsed = JSON.parse(ownership.row.files_json);
            if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
              await stub.hydrateFiles(projectId, parsed, false);
            }
          } catch {}
        }
      };

      // POST /api/sandbox/:projectId/hydrate
      if (action === "hydrate" && request.method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const files = body?.files && typeof body.files === "object" ? body.files : undefined;
        await hydrateFromDbIfNeeded(files);
        const list = await stub.listFiles(projectId);
        const status = await stub.getServerStatus();
        let previewUrl: string | null = null;
        if (status.running && status.port) {
          const pt = await createPreviewToken(env, projectId, auth.userId);
          previewUrl = `${url.origin}/preview/${projectId}/?pt=${encodeURIComponent(pt)}`;
        }
        return json({ success: true, filesCount: list.length, filesList: list, previewUrl, server: status }, 200, cors);
      }

      // GET /api/sandbox/:projectId/files
      if (action === "files" && request.method === "GET") {
        await hydrateFromDbIfNeeded();
        const snapshot = await stub.exportSnapshot(projectId);
        return json({ success: true, files: snapshot.files, totalBytes: snapshot.totalBytes }, 200, cors);
      }

      // PUT /api/sandbox/:projectId/file
      if (action === "file" && request.method === "PUT") {
        const body: any = await request.json().catch(() => null);
        if (!body?.path) return json({ success: false, error: "Chemin manquant." }, 400, cors);
        await hydrateFromDbIfNeeded();
        const res = await stub.writeFile(String(body.path), String(body.content ?? ""), projectId);
        return json({ success: true, ...res }, 200, cors);
      }

      // DELETE /api/sandbox/:projectId/file
      if (action === "file" && request.method === "DELETE") {
        const path = url.searchParams.get("path") || "";
        if (!path) return json({ success: false, error: "Chemin manquant." }, 400, cors);
        await hydrateFromDbIfNeeded();
        const res = await stub.deleteFile(path, projectId);
        return json({ success: true, ...res }, 200, cors);
      }

      // POST /api/sandbox/:projectId/exec (Terminal interactif réel Linux)
      if (action === "exec" && request.method === "POST") {
        const body: any = await request.json().catch(() => null);
        const command = String(body?.command || "").trim();
        if (!command) return json({ success: false, error: "Commande vide." }, 400, cors);
        await hydrateFromDbIfNeeded();
        const res = await stub.execCommand(command, projectId, 95_000);
        const list = await stub.listFiles(projectId);
        return json({ success: true, ...res, filesCount: list.length }, 200, cors);
      }

      // POST /api/sandbox/:projectId/preview/start
      if (action === "preview/start" && request.method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        await hydrateFromDbIfNeeded(body?.files);
        const srv = await stub.startDevServer(
          projectId,
          body?.command ? String(body.command) : undefined,
          body?.port ? Number(body.port) : undefined
        );
        let previewUrl: string | null = null;
        if (srv.ok) {
          const pt = await createPreviewToken(env, projectId, auth.userId);
          previewUrl = `${url.origin}/preview/${projectId}/?pt=${encodeURIComponent(pt)}`;
        }
        return json({ success: srv.ok, previewUrl, ...srv }, srv.ok ? 200 : 500, cors);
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

        // Rafraîchir un jeton HMAC d'aperçu si un serveur tourne ou si le job a un previewPort
        let livePreviewUrl = job.previewUrl;
        try {
          const st = await stub.getServerStatus();
          if (st.running && st.port) {
            const pt = await createPreviewToken(env, projectId, auth.userId);
            livePreviewUrl = `${url.origin}/preview/${projectId}/?pt=${encodeURIComponent(pt)}`;
          }
        } catch {}

        // Retourner les fichiers live fusionnés avec D1 (jamais de snapshot tronqué !)
        let files: Record<string, string> | undefined;
        const wantFiles = url.searchParams.get("includeFiles") === "1" || job.status === "done";
        if (wantFiles) {
          let dbFiles: Record<string, string> = {};
          if (ownership.row?.files_json) {
            try {
              const parsed = JSON.parse(ownership.row.files_json);
              if (parsed && typeof parsed === "object") dbFiles = parsed;
            } catch {}
          }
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

        return json(
          {
            success: true,
            job: { ...job, previewUrl: livePreviewUrl },
            files: files || null,
          },
          200,
          cors
        );
      }

      // POST /api/sandbox/:projectId/agent/cancel (Annulation EXPLICITE uniquement via bouton Stop)
      if (action === "agent/cancel" && request.method === "POST") {
        const cancelled = await requestCancelProjectAgentJobs(env.DB, projectId, auth.userId);
        return json({ success: true, cancelled }, 200, cors);
      }

      // POST /api/sandbox/:projectId/agent (BOUCLE AUTONOME DÉTACHÉE EN ARRIÈRE-PLAN + SSE!)
      if (action === "agent" && request.method === "POST") {
        const body: any = await request.json().catch(() => null);
        if (!body) return json({ success: false, error: "JSON invalide." }, 400, cors);

        let initialFiles: Record<string, string> | undefined =
          body.files && typeof body.files === "object" ? body.files : undefined;
        if ((!initialFiles || Object.keys(initialFiles).length === 0) && ownership.row?.files_json) {
          try {
            initialFiles = JSON.parse(ownership.row.files_json);
          } catch {}
        }

        return runAutonomousAgentSse({
          request,
          env,
          ctx,
          userId: auth.userId,
          projectId,
          projectName: String(body.projectName || ownership.row?.name || "Nouvelle application"),
          template: String(body.template || ownership.row?.template || "web-react"),
          prompt: String(body.prompt || "").trim(),
          mode: String(body.mode || "agent").toLowerCase(),
          modelId: String(body.modelId || "agent-delmas"),
          history: Array.isArray(body.history) ? body.history : [],
          imageDataUrl: typeof body.imageDataUrl === "string" ? body.imageDataUrl : null,
          initialFiles,
          corsHeaders: cors,
        });
      }

      // POST /api/sandbox/:projectId/publish (Vrai `vite build` Linux -> R2 -> URL publique)
      if (action === "publish" && request.method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        await hydrateFromDbIfNeeded(body?.files);

        const slug = sanitizeSlug(body?.slug || ownership.row?.name || projectId) || `app-${projectId.slice(-6)}`;
        const built = await stub.buildForPublish(projectId);
        if (!built.ok) {
          return json({ success: false, error: built.error, buildLog: built.buildLog }, 400, cors);
        }

        let totalSize = 0;
        for (const asset of built.assets) {
          const bytes = base64ToUint8Array(asset.base64);
          totalSize += bytes.byteLength;
          await env.BUCKET.put(`dkd-studio-sites/${slug}/${asset.path}`, bytes, {
            httpMetadata: { contentType: asset.contentType },
          });
        }

        const publishedUrl = `${url.origin}/sites/${slug}`;
        const now = new Date().toISOString();

        await env.DB
          .prepare(`
            UPDATE dkd_studio_projects
            SET published_slug = ?, published_url = ?, is_published = 1, published_at = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
          `)
          .bind(slug, publishedUrl, now, now, projectId, auth.userId)
          .run()
          .catch(() => {});

        return json(
          {
            success: true,
            slug,
            publishedUrl,
            filesPublished: built.assets.length,
            sizeBytes: totalSize,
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
