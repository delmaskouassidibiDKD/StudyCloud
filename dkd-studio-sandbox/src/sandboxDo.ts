import { DurableObject } from "cloudflare:workers";
import { Env } from "./types";
import { getGoldenReactTemplateFiles } from "./goldenTemplate";
import {
  buildUserWorkspaceR2Keys,
  formatDotEnvContent,
  loadProjectSecretsFromR2,
  ProjectSecretEntry,
} from "./storageStore";
import { computeDepsCacheKey, getFullStackSqliteBackendFiles } from "./phase6Enterprise";
import { runAutonomousAgentSse } from "./agentLoop";
import { reconcileExpiredCreditReservations } from "./credits";
import { updateAgentJobCheckpoint } from "./agentJobs";
import {
  assertSafeShellCommand,
  escapeHtmlBasic,
  isProtectedWorkspacePath,
  sanitizeDevPort,
  validateSafeDevCommand,
} from "./phase1Guards";
export {
  assertSafeShellCommand,
  escapeHtmlBasic,
  isProtectedWorkspacePath,
  normalizeWorkspaceRelPath,
  sanitizeDevPort,
  validateSafeDevCommand,
} from "./phase1Guards";

const WORKSPACE_ROOT = "/workspace";
const IDLE_TIMEOUT_MS = 10 * 60 * 1000; // 10 min d'inactivité avant mise en veille (ré-hydratation R2 automatique)
const AGENT_HEARTBEAT_ALARM_MS = 25_000;

export interface SandboxFileEntry {
  path: string;
  size: number;
}

export interface ExecCommandResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface DevServerStatus {
  running: boolean;
  port: number | null;
  command: string | null;
  projectId: string | null;
}

function sanitizeRelPath(raw: string): string {
  const cleaned = String(raw || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^workspace\//, "")
    .trim();
  if (!cleaned || cleaned.includes("\0")) {
    throw new Error("Chemin de fichier invalide.");
  }
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.some((p) => p === ".." || p === ".")) {
    throw new Error("Accès hors du dossier /workspace interdit.");
  }
  return parts.join("/");
}

const PREVIEW_FRAME_ANCESTORS_CSP =
  "frame-ancestors 'self' https://studycloud.delmaskouassidibi.workers.dev https://studycloud.dkd-technologies.com https://dkd-technologies.com https://www.dkd-technologies.com http://localhost:5173 http://localhost:3000; object-src 'none'; base-uri 'self'";

export function sanitizePreviewUpstreamHeaders(
  upstreamHeaders: Headers,
  options?: { isHtml?: boolean }
): Headers {
  const outHeaders = new Headers(upstreamHeaders);
  // Ne JAMAIS laisser le code utilisateur injecter des cookies, un Service Worker racine ou une politique CORS sur l'origine Worker
  for (const forbidden of [
    "Set-Cookie",
    "Service-Worker-Allowed",
    "Clear-Site-Data",
    "Access-Control-Allow-Origin",
    "Access-Control-Allow-Credentials",
    "Access-Control-Allow-Headers",
    "Access-Control-Allow-Methods",
    "X-Frame-Options",
    "Content-Security-Policy",
    "Content-Security-Policy-Report-Only",
  ]) {
    outHeaders.delete(forbidden);
  }
  outHeaders.set("X-Content-Type-Options", "nosniff");
  // same-origin permet au fallback extractPreviewTokenFromReferer (Safari/Brave/Incognito) de fonctionner sans jamais fuiter à l'extérieur
  outHeaders.set("Referrer-Policy", "same-origin");
  outHeaders.set("Cross-Origin-Opener-Policy", "same-origin");
  outHeaders.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  const ct = (outHeaders.get("Content-Type") || "").toLowerCase();
  if (options?.isHtml || ct.includes("text/html")) {
    outHeaders.set("Content-Security-Policy", PREVIEW_FRAME_ANCESTORS_CSP);
  }
  return outHeaders;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Durable Object propriétaire d'une vraie machine Linux isolée (Cloudflare Container Debian Trixie + Node.js 24)
 * dédiée à UN projet DKD Studio.
 */
export class ProjectSandbox extends DurableObject<Env> {
  private devServerPort: number | null = null;
  private devServerCommand: string | null = null;
  private apiServerPort: number | null = null;
  private currentProjectId: string | null = null;
  private ownerUserId: string | null = null;
  private workspaceInitialized = false;
  private fileStoreReady = false;
  private activeAgentJobId: string | null = null;
  private activeAgentPromise: Promise<void> | null = null;
  private cancelledAgentJobs = new Set<string>();
  private containerBootPromise: Promise<Container> | null = null;

  private deleteMetaValue(key: string): void {
    try {
      this.ensureFileStoreTable();
      this.ctx.storage.sql.exec(`DELETE FROM workspace_meta WHERE key = ?`, key);
    } catch {}
  }

  private restorePersistedServerMetaIfRunning(): void {
    if (!this.ctx.container?.running) return;
    if (!this.devServerPort) {
      const savedPort = Number(this.getMetaValue("dev_server_port") || 0);
      if (savedPort > 0) this.devServerPort = savedPort;
    }
    if (!this.devServerCommand) {
      const savedCmd = this.getMetaValue("dev_server_command");
      if (savedCmd) this.devServerCommand = savedCmd;
    }
    if (!this.apiServerPort) {
      const savedApiPort = Number(this.getMetaValue("api_server_port") || 0);
      if (savedApiPort > 0) this.apiServerPort = savedApiPort;
    }
  }

  async isWorkspaceHydrated(): Promise<boolean> {
    if (!this.ctx.container?.running || !this.workspaceInitialized) return false;
    return this.readAllMirrorFiles().length > 0;
  }

  async readMirrorTextFilesSnapshot(): Promise<Record<string, string>> {
    return this.readAllMirrorTextFiles();
  }

  async cancelActiveAgentJob(jobId?: string): Promise<{ ok: boolean; cancelledJobId: string | null }> {
    const targetId = jobId || this.activeAgentJobId;
    if (targetId) {
      this.cancelledAgentJobs.add(targetId);
    }
    if (this.activeAgentJobId) {
      this.cancelledAgentJobs.add(this.activeAgentJobId);
    }
    return { ok: true, cancelledJobId: targetId || null };
  }

  /**
   * Heartbeat & reprise automatique après éviction Durable Object :
   * - Tant qu'un job agent tourne dans ce DO, l'alarme le maintient actif au-delà des 30 s de déconnexion client.
   * - Si le DO a été redémarré brutalement en plein job, l'alarme clôture immédiatement le job D1 orphelin
   *   et rembourse la réservation de crédits `held` sans faire attendre 8 à 12 minutes à l'utilisateur.
   */
  override async alarm(): Promise<void> {
    if (this.activeAgentJobId) {
      await this.ctx.storage.setAlarm(Date.now() + AGENT_HEARTBEAT_ALARM_MS).catch(() => {});
      return;
    }
    const orphanJobId = this.getMetaValue("active_agent_job_id");
    const orphanUserId = this.getMetaValue("active_agent_user_id");
    const orphanProjectId = this.getMetaValue("active_agent_project_id") || this.currentProjectId || this.getMetaValue("project_id") || undefined;
    if (orphanJobId) {
      this.deleteMetaValue("active_agent_job_id");
      this.deleteMetaValue("active_agent_user_id");
      this.deleteMetaValue("active_agent_project_id");
      this.deleteMetaValue("active_agent_started_at");
      if (this.env.DB) {
        await updateAgentJobCheckpoint(this.env.DB, orphanJobId, {
          status: "error",
          phase: "error",
          statusMessage: "Création interrompue par un redémarrage serveur. Vos crédits non consommés ont été remboursés.",
          errorMessage: "Redémarrage temporaire du serveur pendant la création — relancez votre demande.",
        }).catch(() => {});
        if (orphanUserId) {
          await reconcileExpiredCreditReservations(this.env.DB, orphanUserId, {
            maxAgeMs: 1_000,
            activeJobWindowMs: 1_000,
            force: true,
            projectId: orphanProjectId,
          }).catch(() => {});
        }
      }
    }
  }

  private ensureFileStoreTable(): void {
    if (this.fileStoreReady) return;
    try {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS workspace_files (
          path TEXT PRIMARY KEY,
          content TEXT NOT NULL,
          is_binary INTEGER NOT NULL DEFAULT 0,
          size INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS workspace_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS workspace_secrets (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `);
      this.fileStoreReady = true;
    } catch {
      // Fallback non-bloquant si SQLite DO indisponible
    }
  }

  private getMetaValue(key: string): string | null {
    try {
      this.ensureFileStoreTable();
      const rows = this.ctx.storage.sql.exec(`SELECT value FROM workspace_meta WHERE key = ? LIMIT 1`, key).toArray();
      if (rows.length > 0 && rows[0]?.value != null) {
        return String(rows[0].value);
      }
    } catch {}
    return null;
  }

  private setMetaValue(key: string, value: string): void {
    try {
      this.ensureFileStoreTable();
      this.ctx.storage.sql.exec(
        `INSERT INTO workspace_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        key,
        value
      );
    } catch {}
  }

  /**
   * Verrouille strictement ce Durable Object au compte utilisateur StudyCloud propriétaire.
   * Empêche toute tentative d'accès cross-tenant même si un identifiant de projet était deviné.
   */
  async assertOwner(userId: string, projectId?: string): Promise<void> {
    const cleanUid = String(userId || "").trim();
    if (!cleanUid) {
      throw new Error("Identifiant utilisateur manquant.");
    }
    if (projectId) {
      this.currentProjectId = projectId;
      this.setMetaValue("project_id", projectId);
    }
    const existingOwner = this.ownerUserId || this.getMetaValue("owner_user_id");
    if (existingOwner && existingOwner !== cleanUid) {
      throw new Error("Accès refusé : cet espace appartient à un autre compte StudyCloud.");
    }
    if (!existingOwner) {
      this.setMetaValue("owner_user_id", cleanUid);
    }
    this.ownerUserId = cleanUid;
  }

  private isDotEnvSecretPath(relPath: string): boolean {
    const clean = relPath.replace(/^\/+/, "");
    const base = clean.split("/").pop() || "";
    return (
      base === ".env" ||
      (base.startsWith(".env.") && !base.endsWith(".example") && !base.endsWith(".sample"))
    );
  }

  private getStoredProjectSecretsEntries(): ProjectSecretEntry[] {
    try {
      this.ensureFileStoreTable();
      const rows = this.ctx.storage.sql
        .exec(`SELECT key, value, updated_at FROM workspace_secrets ORDER BY key ASC`)
        .toArray();
      return rows
        .map((r: any) => ({
          key: String(r.key || "").trim(),
          value: String(r.value ?? ""),
          updatedAt: String(r.updated_at || ""),
        }))
        .filter((e) => Boolean(e.key));
    } catch {
      return [];
    }
  }

  private getStoredProjectSecretsMap(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const e of this.getStoredProjectSecretsEntries()) {
      out[e.key] = e.value;
    }
    return out;
  }

  /**
   * Masque systématiquement toute valeur de secret projet (>= 4 car.) des sorties terminal/logs
   * avant retour vers le LLM, le SSE ou la persistance D1.
   */
  private redactProjectSecrets(text: string): string {
    if (!text) return text;
    const entries = this.getStoredProjectSecretsEntries();
    if (entries.length === 0) return text;
    let out = text;
    for (const e of entries) {
      const val = String(e.value || "");
      if (val.length >= 4 && out.includes(val)) {
        out = out.split(val).join("[REDACTED_SECRET]");
      }
    }
    return out;
  }

  async listProjectSecretKeys(): Promise<string[]> {
    return this.getStoredProjectSecretsEntries().map((e) => e.key);
  }

  private async writeDotEnvToRunningContainer(
    container: Container,
    entries: ProjectSecretEntry[]
  ): Promise<void> {
    const content = formatDotEnvContent(entries);
    const script = content
      ? `const fs=require('fs');const data=fs.readFileSync(0,'utf8');fs.writeFileSync('/workspace/.env',data,{encoding:'utf8',mode:0o600});`
      : `const fs=require('fs');try{fs.unlinkSync('/workspace/.env');}catch{}`;
    const proc = await container.exec(["node", "-e", script], {
      cwd: WORKSPACE_ROOT,
      stdin: content ? "pipe" : undefined,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (content && proc.stdin) {
      const w = proc.stdin.getWriter();
      await w.write(new TextEncoder().encode(content));
      await w.close();
    }
    await proc.output().catch(() => {});
  }

  async syncProjectSecrets(
    entries: ProjectSecretEntry[],
    projectId?: string
  ): Promise<{ ok: boolean; count: number }> {
    if (projectId) this.currentProjectId = projectId;
    const now = new Date().toISOString();
    try {
      this.ensureFileStoreTable();
      this.ctx.storage.sql.exec(`DELETE FROM workspace_secrets`);
      for (const e of entries) {
        this.ctx.storage.sql.exec(
          `INSERT INTO workspace_secrets (key, value, updated_at) VALUES (?, ?, ?)`,
          e.key,
          e.value,
          e.updatedAt || now
        );
      }
    } catch {}
    if (this.ctx.container?.running) {
      await this.writeDotEnvToRunningContainer(this.ctx.container, entries).catch(() => {});
    }
    return { ok: true, count: entries.length };
  }

  private isIgnoredMirrorPath(relPath: string): boolean {
    const clean = relPath.replace(/^\/+/, "");
    return (
      !clean ||
      this.isDotEnvSecretPath(clean) ||
      clean === "package-lock.json" ||
      clean === "yarn.lock" ||
      clean === "pnpm-lock.yaml" ||
      clean.startsWith("node_modules/") ||
      clean.startsWith(".git/") ||
      clean.startsWith("dist/") ||
      clean.startsWith(".vite/") ||
      /\.(?:sqlite|sqlite3|sqlite-wal|sqlite-shm|db|db-wal|db-shm)$/i.test(clean)
    );
  }

  private saveFileToMirror(relPath: string, content: string, isBinary = false): void {
    if (this.isIgnoredMirrorPath(relPath)) return;
    const size = new TextEncoder().encode(content).byteLength;
    // Miroir rapide SQLite DO jusqu'à 1.8 Mo par fichier (les binaires plus lourds sont aussi sur R2)
    if (size > 1_800_000) return;
    try {
      this.ensureFileStoreTable();
      this.ctx.storage.sql.exec(
        `INSERT INTO workspace_files (path, content, is_binary, size, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           content = excluded.content,
           is_binary = excluded.is_binary,
           size = excluded.size,
           updated_at = excluded.updated_at`,
        relPath,
        content,
        isBinary ? 1 : 0,
        size,
        new Date().toISOString()
      );
    } catch {
      // Non-bloquant
    }
  }

  private deleteFileFromMirror(relPath: string): void {
    try {
      this.ensureFileStoreTable();
      this.ctx.storage.sql.exec(`DELETE FROM workspace_files WHERE path = ? OR path LIKE ?`, relPath, `${relPath}/%`);
    } catch {}
  }

  private readAllMirrorFiles(): Array<{ path: string; content: string; isBinary: boolean; size: number }> {
    try {
      this.ensureFileStoreTable();
      const rows = this.ctx.storage.sql
        .exec(`SELECT path, content, is_binary, size FROM workspace_files ORDER BY path ASC`)
        .toArray();
      return rows.map((r: any) => ({
        path: String(r.path || ""),
        content: String(r.content ?? ""),
        isBinary: Number(r.is_binary || 0) === 1,
        size: Number(r.size || 0),
      }));
    } catch {
      return [];
    }
  }

  private readAllMirrorTextFiles(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const f of this.readAllMirrorFiles()) {
      if (!f.isBinary && !this.isIgnoredMirrorPath(f.path)) {
        out[f.path] = f.content;
      }
    }
    return out;
  }

  private async writeStoredFilesToContainer(
    container: Container,
    entries: Array<{ path: string; content: string; isBinary: boolean }>
  ): Promise<number> {
    if (entries.length === 0) return 0;
    const script = `
      const fs = require('fs');
      const path = require('path');
      const items = JSON.parse(fs.readFileSync(0, 'utf8'));
      let count = 0;
      for (const it of items) {
        const full = path.resolve('/workspace', it.path);
        if (!full.startsWith('/workspace/')) continue;
        fs.mkdirSync(path.dirname(full), { recursive: true });
        if (it.isBinary) {
          fs.writeFileSync(full, Buffer.from(it.content, 'base64'));
        } else {
          fs.writeFileSync(full, it.content, 'utf8');
        }
        count++;
      }
      process.stdout.write(JSON.stringify({ hydrated: count }));
    `;
    const proc = await container.exec(["node", "-e", script], {
      cwd: WORKSPACE_ROOT,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    if (proc.stdin) {
      const writer = proc.stdin.getWriter();
      await writer.write(new TextEncoder().encode(JSON.stringify(entries)));
      await writer.close();
    }
    const out = await proc.output();
    try {
      const parsed = JSON.parse(new TextDecoder().decode(out.stdout) || '{"hydrated":0}');
      return Number(parsed.hydrated || 0);
    } catch {
      return entries.length;
    }
  }

  private async ensureContainerReady(projectId?: string): Promise<Container> {
    if (projectId) this.currentProjectId = projectId;
    if (this.containerBootPromise) {
      return this.containerBootPromise;
    }
    const container = this.ctx.container;
    if (!container) {
      throw new Error("Binding Cloudflare Container non configuré sur ce Durable Object.");
    }
    if (container.running && this.workspaceInitialized) {
      await container.setInactivityTimeout(IDLE_TIMEOUT_MS).catch(() => {});
      return container;
    }
    this.containerBootPromise = this.bootContainerInternal(container, projectId).finally(() => {
      this.containerBootPromise = null;
    });
    return this.containerBootPromise;
  }

  private async bootContainerInternal(container: Container, _projectId?: string): Promise<Container> {
    let coldStarted = false;
    if (!container.running) {
      // Démarre l'image officielle Cloudflare-managed Linux (Debian Trixie + Node 24 + npm + bash) sans Docker local
      (container as any).start({
        image: "cloudflare/debian-trixie",
        entrypoint: ["sleep", "infinity"],
        instance: "standard-1",
        enableInternet: true,
        env: {
          HOME: "/root",
          TERM: "xterm-256color",
          FORCE_COLOR: "1",
          CI: "false",
          NODE_ENV: "development",
        },
      });
      this.workspaceInitialized = false;
      this.devServerPort = null;
      this.devServerCommand = null;
      this.apiServerPort = null;
      // Purge SQLite workspace_meta pour éviter de restaurer un port mort (boucle 503) après un redémarrage à froid
      this.deleteMetaValue("dev_server_port");
      this.deleteMetaValue("dev_server_command");
      this.deleteMetaValue("api_server_port");
      coldStarted = true;
    }

    await container.setInactivityTimeout(IDLE_TIMEOUT_MS).catch(() => {});

    if (!this.workspaceInitialized) {
      const initProc = await container.exec(["sh", "-c", `mkdir -p ${WORKSPACE_ROOT}`]);
      await initProc.output();
      this.workspaceInitialized = true;
    }

    // ANTI-PERTE CRITIQUE : si le conteneur Linux vient de redémarrer à froid (veille ou recyclage),
    // restaurer IMMÉDIATEMENT tous les fichiers depuis le miroir SQLite du Durable Object ET les binaires R2 !
    if (coldStarted) {
      const mirrored = this.readAllMirrorFiles();
      const restoredPaths = new Set(mirrored.map((m) => m.path));
      if (mirrored.length > 0) {
        await this.writeStoredFilesToContainer(container, mirrored).catch(() => {});
      }
      const uid = this.ownerUserId || this.getMetaValue("owner_user_id");
      const pid = this.currentProjectId || this.getMetaValue("project_id");
      if (uid && pid && this.env.BUCKET) {
        try {
          const { binariesPrefix } = buildUserWorkspaceR2Keys(uid, pid);
          const listed = await this.env.BUCKET.list({ prefix: binariesPrefix, limit: 200 });
          const r2Entries: Array<{ path: string; content: string; isBinary: boolean }> = [];
          for (const objInfo of listed.objects || []) {
            const rel = objInfo.key.slice(binariesPrefix.length);
            if (!rel || restoredPaths.has(rel)) continue;
            const obj = await this.env.BUCKET.get(objInfo.key);
            if (!obj) continue;
            const ab = await obj.arrayBuffer();
            r2Entries.push({
              path: rel,
              content: uint8ToBase64(new Uint8Array(ab)),
              isBinary: true,
            });
          }
          if (r2Entries.length > 0) {
            await this.writeStoredFilesToContainer(container, r2Entries).catch(() => {});
          }
        } catch {}
      }

      // Restaurer également les secrets .env du projet dans le conteneur Linux (hors miroir files.json)
      let secretEntries = this.getStoredProjectSecretsEntries();
      if (secretEntries.length === 0 && uid && pid && this.env.BUCKET) {
        secretEntries = await loadProjectSecretsFromR2(this.env.BUCKET, uid, pid).catch(() => []);
        if (secretEntries.length > 0) {
          await this.syncProjectSecrets(secretEntries, pid).catch(() => {});
        }
      } else if (secretEntries.length > 0) {
        await this.writeDotEnvToRunningContainer(container, secretEntries).catch(() => {});
      }
    }

    return container;
  }

  private async runNodeHelper(
    code: string,
    stdinPayload?: string,
    projectId?: string
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    const container = await this.ensureContainerReady(projectId);
    const proc = await container.exec(["node", "-e", code], {
      cwd: WORKSPACE_ROOT,
      stdin: stdinPayload !== undefined ? "pipe" : undefined,
      stdout: "pipe",
      stderr: "pipe",
    });

    if (stdinPayload !== undefined && proc.stdin) {
      const writer = proc.stdin.getWriter();
      await writer.write(new TextEncoder().encode(stdinPayload));
      await writer.close();
    }

    const out = await proc.output();
    return {
      exitCode: out.exitCode,
      stdout: new TextDecoder().decode(out.stdout),
      stderr: new TextDecoder().decode(out.stderr),
    };
  }

  /**
   * Hydrate le disque Linux `/workspace` depuis un snapshot D1 si le conteneur vient de démarrer à froid.
   */
  async hydrateFiles(projectId: string, files: Record<string, string>, force = false): Promise<{ hydrated: number }> {
    this.currentProjectId = projectId;
    const entries = Object.entries(files || {});
    if (entries.length === 0) return { hydrated: 0 };

    const existing = await this.listFiles(projectId);
    const existingSet = new Set(existing.map((e) => e.path));

    // Même si `force === false` et que quelques fichiers existent déjà sur disque,
    // restaurer les fichiers manquants (ex: récupération après redémarrage partiel) sans écraser ceux présents.
    const safeMap: Record<string, string> = {};
    for (const [k, v] of entries) {
      try {
        const clean = sanitizeRelPath(k);
        if (this.isIgnoredMirrorPath(clean)) continue;
        if (!force && existing.length > 0 && existingSet.has(clean)) continue;
        const contentStr = String(v ?? "");
        safeMap[clean] = contentStr;
        this.saveFileToMirror(clean, contentStr, false);
      } catch {
        // Ignore invalid paths
      }
    }

    // En mode `force === true` (Rollback Git ou Remplacement global), supprimer aussi les fichiers présents
    // dans /workspace qui ne figurent plus dans le snapshot cible (sans toucher à .env, node_modules, .git, data/).
    const keepPaths = new Set<string>(Object.keys(safeMap));
    const pathsToDelete: string[] = [];
    if (force) {
      for (const ex of existing) {
        if (!keepPaths.has(ex.path) && !this.isIgnoredMirrorPath(ex.path) && !ex.path.startsWith("data/")) {
          pathsToDelete.push(ex.path);
          this.deleteFileFromMirror(ex.path);
        }
      }
      for (const mf of this.readAllMirrorFiles()) {
        if (!mf.isBinary && !keepPaths.has(mf.path) && !mf.path.startsWith("data/")) {
          this.deleteFileFromMirror(mf.path);
        }
      }
    }

    if (Object.keys(safeMap).length === 0 && pathsToDelete.length === 0) {
      return { hydrated: 0 };
    }

    const script = `
      const fs = require('fs');
      const path = require('path');
      const raw = fs.readFileSync(0, 'utf8');
      const payload = JSON.parse(raw);
      const data = payload.files || {};
      const deletes = payload.deletes || [];
      let count = 0;
      for (const rel of deletes) {
        const full = path.resolve('/workspace', rel);
        if (!full.startsWith('/workspace/')) continue;
        try { fs.rmSync(full, { force: true }); } catch {}
      }
      for (const [rel, content] of Object.entries(data)) {
        const full = path.resolve('/workspace', rel);
        if (!full.startsWith('/workspace/')) continue;
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content, 'utf8');
        count++;
      }
      process.stdout.write(JSON.stringify({ hydrated: count }));
    `;
    const res = await this.runNodeHelper(
      script,
      JSON.stringify({ files: safeMap, deletes: pathsToDelete }),
      projectId
    );
    try {
      return JSON.parse(res.stdout || '{"hydrated":0}');
    } catch {
      return { hydrated: Object.keys(safeMap).length };
    }
  }

  async listFiles(projectId?: string, subDir = ""): Promise<SandboxFileEntry[]> {
    const cleanSub = subDir ? sanitizeRelPath(subDir) : "";
    const script = `
      const fs = require('fs');
      const path = require('path');
      const IGNORED = new Set(['node_modules', '.git', 'dist', '.vite', '.next', '__pycache__', '.cache']);
      const root = path.resolve('/workspace', ${JSON.stringify(cleanSub)});
      const out = [];
      function walk(dir) {
        if (!fs.existsSync(dir)) return;
        const items = fs.readdirSync(dir, { withFileTypes: true });
        for (const it of items) {
          if (IGNORED.has(it.name)) continue;
          if (it.name === '.env' || (it.name.startsWith('.env.') && !it.name.endsWith('.example') && !it.name.endsWith('.sample'))) continue;
          const full = path.join(dir, it.name);
          if (it.isDirectory()) {
            walk(full);
          } else if (it.isFile()) {
            const rel = path.relative('/workspace', full).replace(/\\\\/g, '/');
            const st = fs.statSync(full);
            out.push({ path: rel, size: st.size });
          }
        }
      }
      walk(root);
      out.sort((a, b) => a.path.localeCompare(b.path));
      process.stdout.write(JSON.stringify(out));
    `;
    const res = await this.runNodeHelper(script, undefined, projectId);
    try {
      return JSON.parse(res.stdout || "[]");
    } catch {
      return [];
    }
  }

  async readFile(
    relPath: string,
    projectId?: string,
    options?: { allowProtected?: boolean }
  ): Promise<{ exists: boolean; content: string; size: number }> {
    const clean = sanitizeRelPath(relPath);
    if (!options?.allowProtected && (this.isDotEnvSecretPath(clean) || clean === ".dkd/mcp.json")) {
      return { exists: false, content: "", size: 0 };
    }
    const script = `
      const fs = require('fs');
      const path = require('path');
      const full = path.resolve('/workspace', ${JSON.stringify(clean)});
      if (!full.startsWith('/workspace/') || !fs.existsSync(full)) {
        process.stdout.write(JSON.stringify({ exists: false, content: '', size: 0 }));
        process.exit(0);
      }
      const st = fs.statSync(full);
      if (st.size > 300000) {
        const buf = fs.readFileSync(full, 'utf8').slice(0, 300000);
        process.stdout.write(JSON.stringify({ exists: true, content: buf + '\\n... [tronqué >300Ko]', size: st.size }));
        process.exit(0);
      }
      process.stdout.write(JSON.stringify({ exists: true, content: fs.readFileSync(full, 'utf8'), size: st.size }));
    `;
    const res = await this.runNodeHelper(script, undefined, projectId);
    try {
      return JSON.parse(res.stdout);
    } catch {
      return { exists: false, content: "", size: 0 };
    }
  }

  async writeFile(
    relPath: string,
    content: string,
    projectId?: string,
    options?: { allowProtected?: boolean }
  ): Promise<{ ok: boolean; path: string; size: number }> {
    const clean = sanitizeRelPath(relPath);
    if (!options?.allowProtected && isProtectedWorkspacePath(clean, "write")) {
      throw new Error(`Écriture directe de ${clean} bloquée par sécurité (fichier protégé).`);
    }
    const script = `
      const fs = require('fs');
      const path = require('path');
      const full = path.resolve('/workspace', ${JSON.stringify(clean)});
      if (!full.startsWith('/workspace/')) throw new Error('Forbidden path');
      const content = fs.readFileSync(0, 'utf8');
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
      process.stdout.write(JSON.stringify({ ok: true, path: ${JSON.stringify(clean)}, size: Buffer.byteLength(content, 'utf8') }));
    `;
    const res = await this.runNodeHelper(script, String(content ?? ""), projectId);
    if (res.exitCode !== 0) {
      throw new Error(res.stderr || `Impossible d'écrire ${clean}`);
    }
    this.saveFileToMirror(clean, String(content ?? ""), false);
    return JSON.parse(res.stdout);
  }

  async editFile(
    relPath: string,
    target: string,
    replacement: string,
    projectId?: string,
    options?: { allowProtected?: boolean }
  ): Promise<{ ok: boolean; path: string; content: string; error?: string }> {
    const clean = sanitizeRelPath(relPath);
    if (!options?.allowProtected && isProtectedWorkspacePath(clean, "write")) {
      return { ok: false, path: clean, content: "", error: `Édition directe de ${clean} bloquée par sécurité (fichier protégé).` };
    }
    const script = `
      const fs = require('fs');
      const path = require('path');
      const full = path.resolve('/workspace', ${JSON.stringify(clean)});
      if (!full.startsWith('/workspace/') || !fs.existsSync(full)) {
        process.stdout.write(JSON.stringify({ ok: false, path: ${JSON.stringify(clean)}, content: '', error: 'Fichier introuvable' }));
        process.exit(0);
      }
      const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
      const rawCur = fs.readFileSync(full, 'utf8');
      const cur = rawCur.replace(/\\r\\n/g, '\\n');
      const target = String(payload.target || '').replace(/\\r\\n/g, '\\n');
      const replacement = String(payload.replacement ?? '').replace(/\\r\\n/g, '\\n');

      if (!target.trim()) {
        process.stdout.write(JSON.stringify({ ok: false, path: ${JSON.stringify(clean)}, content: rawCur, error: 'target vide : précise le bloc à remplacer ou utilise write_file.' }));
        process.exit(0);
      }

      // Niveau 1 : correspondance exacte (après normalisation CRLF -> LF)
      if (cur.includes(target)) {
        const next = cur.replace(target, () => replacement);
        fs.writeFileSync(full, next, 'utf8');
        process.stdout.write(JSON.stringify({ ok: true, path: ${JSON.stringify(clean)}, content: next }));
        process.exit(0);
      }

      const curLines = cur.split('\\n');
      const targetLines = target.split('\\n');
      // Retirer lignes vides de bordure du target pour tolérer un saut de ligne en trop
      while (targetLines.length > 1 && targetLines[0].trim() === '') targetLines.shift();
      while (targetLines.length > 1 && targetLines[targetLines.length - 1].trim() === '') targetLines.pop();

      const matchLines = (normFn) => {
        const tNorm = targetLines.map(normFn);
        const maxStart = curLines.length - tNorm.length;
        for (let i = 0; i <= maxStart; i++) {
          let ok = true;
          for (let j = 0; j < tNorm.length; j++) {
            if (normFn(curLines[i + j]) !== tNorm[j]) {
              ok = false;
              break;
            }
          }
          if (ok) return i;
        }
        return -1;
      };

      // Niveau 2 : correspondance tolérante à l'indentation (trim par ligne)
      let matchIdx = matchLines((l) => l.trim());
      // Niveau 3 : correspondance tolérante aux espaces internes multiples
      if (matchIdx < 0) {
        matchIdx = matchLines((l) => l.trim().replace(/\\s+/g, ' '));
      }

      if (matchIdx >= 0) {
        const baseIndent = (curLines[matchIdx].match(/^\\s*/) || [''])[0];
        const targetIndent = (targetLines[0].match(/^\\s*/) || [''])[0];
        const repLines = replacement.split('\\n').map((rl) => {
          if (!rl.trim()) return rl;
          if (targetIndent && rl.startsWith(targetIndent)) {
            return baseIndent + rl.slice(targetIndent.length);
          }
          return rl;
        });
        const nextLines = [
          ...curLines.slice(0, matchIdx),
          ...repLines,
          ...curLines.slice(matchIdx + targetLines.length),
        ];
        const next = nextLines.join('\\n');
        fs.writeFileSync(full, next, 'utf8');
        process.stdout.write(JSON.stringify({ ok: true, path: ${JSON.stringify(clean)}, content: next }));
        process.exit(0);
      }

      // Aide intelligente : renvoyer l'extrait numéroté le plus proche pour réussir au tour suivant
      const anchor = targetLines.find((l) => l.trim().length >= 8)?.trim() || targetLines[0].trim();
      const shortAnchor = anchor.slice(0, 40).toLowerCase();
      let nearIdx = -1;
      if (shortAnchor) {
        nearIdx = curLines.findIndex((l) => l.toLowerCase().includes(shortAnchor));
      }
      const hintSnippet =
        nearIdx >= 0
          ? '\\nExtrait exact autour de la ligne ' + (nearIdx + 1) + ' :\\n' +
            curLines
              .slice(Math.max(0, nearIdx - 4), Math.min(curLines.length, nearIdx + 14))
              .map((l, idx) => (Math.max(0, nearIdx - 4) + idx + 1) + ': ' + l)
              .join('\\n')
          : '';
      process.stdout.write(JSON.stringify({
        ok: false,
        path: ${JSON.stringify(clean)},
        content: rawCur,
        error: 'Bloc cible introuvable dans ' + ${JSON.stringify(clean)} + '. Utilise les lignes exactes ci-dessous ou write_file.' + hintSnippet
      }));
    `;
    const res = await this.runNodeHelper(script, JSON.stringify({ target, replacement }), projectId);
    try {
      const parsed = JSON.parse(res.stdout);
      if (parsed?.ok && typeof parsed.content === "string") {
        this.saveFileToMirror(clean, parsed.content, false);
      }
      return parsed;
    } catch {
      return { ok: false, path: clean, content: "", error: res.stderr || "Erreur édition fichier" };
    }
  }

  async deleteFile(
    relPath: string,
    projectId?: string,
    options?: { allowProtected?: boolean }
  ): Promise<{ ok: boolean; path: string }> {
    const clean = sanitizeRelPath(relPath);
    if (!options?.allowProtected && isProtectedWorkspacePath(clean, "write")) {
      throw new Error(`Suppression directe de ${clean} bloquée par sécurité (fichier protégé).`);
    }
    const script = `
      const fs = require('fs');
      const path = require('path');
      const full = path.resolve('/workspace', ${JSON.stringify(clean)});
      if (!full.startsWith('/workspace/')) throw new Error('Forbidden path');
      fs.rmSync(full, { recursive: true, force: true });
      process.stdout.write(JSON.stringify({ ok: true, path: ${JSON.stringify(clean)} }));
    `;
    await this.runNodeHelper(script, undefined, projectId);
    this.deleteFileFromMirror(clean);
    const uid = this.ownerUserId || this.getMetaValue("owner_user_id");
    const pid = projectId || this.currentProjectId || this.getMetaValue("project_id");
    if (uid && pid && this.env.BUCKET) {
      const { binariesPrefix } = buildUserWorkspaceR2Keys(uid, pid);
      await this.env.BUCKET.delete(`${binariesPrefix}${clean}`).catch(() => {});
    }
    return { ok: true, path: clean };
  }

  /**
   * Écrit un fichier binaire (ex: image générée par Flux ou téléchargée dans `public/images/...`) depuis base64,
   * et le réplique immédiatement sur R2 sous le compte de l'utilisateur (sans limite 1 Mo).
   */
  async writeBinaryFile(
    relPath: string,
    base64Content: string,
    projectId?: string
  ): Promise<{ ok: boolean; path: string; size: number }> {
    const clean = sanitizeRelPath(relPath);
    const script = `
      const fs = require('fs');
      const path = require('path');
      const full = path.resolve('/workspace', ${JSON.stringify(clean)});
      if (!full.startsWith('/workspace/')) throw new Error('Forbidden path');
      const b64 = fs.readFileSync(0, 'utf8').trim();
      const buf = Buffer.from(b64, 'base64');
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, buf);
      process.stdout.write(JSON.stringify({ ok: true, path: ${JSON.stringify(clean)}, size: buf.length }));
    `;
    const res = await this.runNodeHelper(script, base64Content, projectId);
    if (res.exitCode !== 0) {
      throw new Error(res.stderr || `Impossible d'écrire le binaire ${clean}`);
    }
    const trimmedB64 = base64Content.trim();
    this.saveFileToMirror(clean, trimmedB64, true);

    const uid = this.ownerUserId || this.getMetaValue("owner_user_id");
    const pid = projectId || this.currentProjectId || this.getMetaValue("project_id");
    if (uid && pid && this.env.BUCKET) {
      try {
        const { binariesPrefix } = buildUserWorkspaceR2Keys(uid, pid);
        const bytes = base64ToUint8(trimmedB64);
        const ext = clean.split(".").pop()?.toLowerCase() || "";
        const mimeMap: Record<string, string> = {
          png: "image/png",
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          webp: "image/webp",
          gif: "image/gif",
          svg: "image/svg+xml",
          ico: "image/x-icon",
          woff2: "font/woff2",
          mp3: "audio/mpeg",
          mp4: "video/mp4",
          pdf: "application/pdf",
        };
        await this.env.BUCKET.put(`${binariesPrefix}${clean}`, bytes, {
          httpMetadata: { contentType: mimeMap[ext] || "application/octet-stream" },
        });
      } catch {
        // Non-bloquant
      }
    }
    return JSON.parse(res.stdout);
  }

  /**
   * Recherche rapide (`grep`) dans le code source de `/workspace` (hors node_modules/dist/.git).
   */
  async searchCode(
    query: string,
    subDir = "",
    projectId?: string
  ): Promise<{ matches: Array<{ path: string; line: number; text: string }>; total: number }> {
    const cleanSub = subDir ? sanitizeRelPath(subDir) : "";
    const script = `
      const fs = require('fs');
      const path = require('path');
      const IGNORED = new Set(['node_modules', '.git', 'dist', '.vite', '__pycache__']);
      const q = JSON.parse(fs.readFileSync(0, 'utf8')).query.toLowerCase();
      const root = path.resolve('/workspace', ${JSON.stringify(cleanSub)});
      const matches = [];
      let total = 0;
      function walk(dir) {
        if (!fs.existsSync(dir)) return;
        for (const it of fs.readdirSync(dir, { withFileTypes: true })) {
          if (IGNORED.has(it.name)) continue;
          if (it.name === '.env' || (it.name.startsWith('.env.') && !it.name.endsWith('.example') && !it.name.endsWith('.sample'))) continue;
          const full = path.join(dir, it.name);
          if (it.isDirectory()) walk(full);
          else if (it.isFile()) {
            const st = fs.statSync(full);
            if (st.size > 200000) continue;
            const buf = fs.readFileSync(full);
            if (buf.includes(0)) continue;
            const rel = path.relative('/workspace', full).replace(/\\\\/g, '/');
            const lines = buf.toString('utf8').split(/\\r?\\n/);
            for (let i = 0; i < lines.length; i++) {
              if (lines[i].toLowerCase().includes(q)) {
                total++;
                if (matches.length < 40) {
                  matches.push({ path: rel, line: i + 1, text: lines[i].trim().slice(0, 180) });
                }
              }
            }
          }
        }
      }
      if (q) walk(root);
      process.stdout.write(JSON.stringify({ matches, total }));
    `;
    const res = await this.runNodeHelper(script, JSON.stringify({ query: String(query || "") }), projectId);
    try {
      return JSON.parse(res.stdout || '{"matches":[],"total":0}');
    } catch {
      return { matches: [], total: 0 };
    }
  }

  /**
   * Retourne les 50 dernières lignes de logs du serveur de développement (`/tmp/dkd-dev.log`)
   * et du mini-backend API SQLite (`/tmp/dkd-api.log`) si actif.
   */
  async getServerLogs(projectId?: string): Promise<string> {
    const res = await this.execCommand(
      `cat /tmp/dkd-dev.log 2>/dev/null | tail -n 45; if [ -f /tmp/dkd-api.log ]; then echo "--- API SQLite ---"; cat /tmp/dkd-api.log 2>/dev/null | tail -n 30; fi`,
      projectId,
      6000
    );
    return (res.stdout || res.stderr || "").trim();
  }

  /**
   * Phase 6 — Démarrage ultra-rapide (< 2s) de `node_modules` :
   *  1. Si déjà présent dans `/workspace/node_modules` -> 0 ms.
   *  2. Si image conteneur pré-cuite (`/opt/dkd-base/node_modules` + même hash) -> copie instantanée (< 0,2s).
   *  3. Sinon, vérifie le cache R2 chaud (`dkd-studio-cache/node_modules-<hash>.tar.gz`) et décompresse en flux (~1,5–2,5s).
   *  4. Uniquement lors du 1er cache-miss absolu : exécute `npm install`, puis publie le tarball dans R2 pour tous les projets suivants.
   */
  async ensureNodeModulesFast(projectId: string): Promise<{
    ok: boolean;
    source: "existing" | "image-prebaked" | "r2-cache" | "npm-install";
    durationMs: number;
    log: string;
    cacheSaved?: boolean;
  }> {
    const started = Date.now();
    const nmCheck = await this.execCommand(
      `[ -d /workspace/node_modules ] && [ -n "$(ls -A /workspace/node_modules 2>/dev/null)" ] && echo YES || echo NO`,
      projectId,
      8_000
    );
    if (nmCheck.stdout.includes("YES")) {
      return { ok: true, source: "existing", durationMs: Date.now() - started, log: "" };
    }

    const pkg = await this.readFile("package.json", projectId);
    if (!pkg.exists) {
      return { ok: true, source: "existing", durationMs: Date.now() - started, log: "" };
    }

    const depsInfo = await computeDepsCacheKey(pkg.content);

    // Voie 1 : Image conteneur pré-cuite (`/opt/dkd-base/node_modules`)
    if (depsInfo) {
      const prebaked = await this.execCommand(
        `if [ -d /opt/dkd-base/node_modules ] && [ -f /opt/dkd-base/deps-hash.txt ] && [ "$(cat /opt/dkd-base/deps-hash.txt)" = "${depsInfo.hash}" ]; then cp -a /opt/dkd-base/node_modules /workspace/node_modules && echo PREBAKED_OK; fi`,
        projectId,
        15_000
      );
      if (prebaked.stdout.includes("PREBAKED_OK")) {
        const ms = Date.now() - started;
        return {
          ok: true,
          source: "image-prebaked",
          durationMs: ms,
          log: `[Boot Rapide] node_modules restauré depuis l'image conteneur pré-installée (${(ms / 1000).toFixed(2)}s).`,
        };
      }
    }

    // Voie 2 : Cache R2 chaud (`dkd-studio-cache/node_modules-<hash>.tar.gz`) en streaming direct
    if (depsInfo && this.env.BUCKET) {
      try {
        const cachedObj = await this.env.BUCKET.get(depsInfo.cacheKey);
        if (cachedObj && cachedObj.body) {
          const container = await this.ensureContainerReady(projectId);
          const proc = await container.exec(["tar", "-xzf", "-", "-C", WORKSPACE_ROOT], {
            cwd: WORKSPACE_ROOT,
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
          });
          if (proc.stdin) {
            await cachedObj.body.pipeTo(proc.stdin);
          }
          const out = await proc.output();
          if (out.exitCode === 0) {
            const verify = await this.execCommand("[ -d /workspace/node_modules ] && echo OK || echo NO", projectId, 6_000);
            if (verify.stdout.includes("OK")) {
              const ms = Date.now() - started;
              return {
                ok: true,
                source: "r2-cache",
                durationMs: ms,
                log: `[Boot 2s] node_modules restauré depuis le cache R2 chaud (${depsInfo.depsCount} packages en ${(ms / 1000).toFixed(1)}s).`,
              };
            }
          }
        }
      } catch {
        // Fallback transparent vers npm install
      }
    }

    // Voie 3 : Premier `npm install` pour cette signature de dépendances, puis mise en cache R2
    const inst = await this.execCommand("npm install --no-audit --no-fund", projectId, 110_000);
    let cacheSaved = false;

    if (inst.ok && depsInfo && this.env.BUCKET) {
      try {
        const pack = await this.execCommand(
          `tar -czf /tmp/dkd-nm-cache.tar.gz -C /workspace node_modules && stat -c%s /tmp/dkd-nm-cache.tar.gz`,
          projectId,
          35_000
        );
        const sizeBytes = Number(pack.stdout.trim().split(/\s+/).pop() || 0);
        if (pack.ok && Number.isFinite(sizeBytes) && sizeBytes > 1024 && sizeBytes <= 45 * 1024 * 1024) {
          const container = await this.ensureContainerReady(projectId);
          const catProc = await container.exec(["cat", "/tmp/dkd-nm-cache.tar.gz"], {
            cwd: WORKSPACE_ROOT,
            stdout: "pipe",
            stderr: "pipe",
          });
          if (catProc.stdout) {
            const fls = new FixedLengthStream(sizeBytes);
            const pipePromise = catProc.stdout.pipeTo(fls.writable);
            await this.env.BUCKET.put(depsInfo.cacheKey, fls.readable, {
              httpMetadata: { contentType: "application/gzip" },
            });
            await pipePromise.catch(() => {});
            await catProc.output().catch(() => {});
            cacheSaved = true;
          }
        }
      } catch {
        // Mise en cache non-bloquante
      } finally {
        await this.execCommand("rm -f /tmp/dkd-nm-cache.tar.gz", projectId, 5_000).catch(() => {});
      }
    }

    const ms = Date.now() - started;
    const rawLog = (inst.stdout + "\n" + inst.stderr).trim().slice(-1800);
    const suffix = cacheSaved ? "\n[Boot 2s] Cache R2 node_modules enregistré pour les prochains démarrages." : "";
    return {
      ok: inst.ok,
      source: "npm-install",
      durationMs: ms,
      log: `${rawLog}${suffix}`.trim(),
      cacheSaved,
    };
  }

  /**
   * Injecte automatiquement le Template Doré « Zéro Erreur » (Vite + React + TS + Tailwind + UI Kit)
   * + le mini-backend API REST / SQLite (Phase 6) si demandé, puis restaure `node_modules` en ~2s.
   */
  async bootstrapGoldenWebTemplate(
    projectId: string,
    projectName: string,
    includeFullStackBackend = false
  ): Promise<{
    bootstrapped: boolean;
    installed: boolean;
    installSource: string;
    installDurationMs: number;
    installLog: string;
    fullStackEnabled: boolean;
    files: Record<string, string>;
  }> {
    const existing = await this.listFiles(projectId);
    if (existing.length > 0) {
      return {
        bootstrapped: false,
        installed: false,
        installSource: "existing",
        installDurationMs: 0,
        installLog: "",
        fullStackEnabled: false,
        files: {},
      };
    }

    const goldenFiles = getGoldenReactTemplateFiles(projectName);
    if (includeFullStackBackend) {
      const backendFiles = getFullStackSqliteBackendFiles(projectName);
      Object.assign(goldenFiles, backendFiles);
      try {
        const pkgObj = JSON.parse(goldenFiles["package.json"]);
        pkgObj.scripts = {
          ...(pkgObj.scripts || {}),
          server: "node server/index.mjs",
        };
        goldenFiles["package.json"] = JSON.stringify(pkgObj, null, 2);
      } catch {}
    }

    await this.hydrateFiles(projectId, goldenFiles, true);
    const fastInst = await this.ensureNodeModulesFast(projectId);
    return {
      bootstrapped: true,
      installed: fastInst.ok,
      installSource: fastInst.source,
      installDurationMs: fastInst.durationMs,
      installLog: fastInst.log,
      fullStackEnabled: includeFullStackBackend,
      files: goldenFiles,
    };
  }

  /**
   * Exporte tous les fichiers source du projet (hors node_modules/.git/dist/lockfiles) pour sauvegarde D1/R2.
   * Fusionne TOUJOURS avec le miroir SQLite persistant du Durable Object afin qu'un redémarrage
   * à froid du conteneur Linux ne puisse JAMAIS retourner un snapshot vide ou tronqué !
   */
  async exportSnapshot(projectId?: string): Promise<{ files: Record<string, string>; totalBytes: number }> {
    const mirrorFiles = this.readAllMirrorTextFiles();
    const script = `
      const fs = require('fs');
      const path = require('path');
      const IGNORED = new Set(['node_modules', '.git', 'dist', '.vite', '.next', '__pycache__', '.cache', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']);
      const files = {};
      let totalBytes = 0;
      const MAX_SINGLE_TEXT = 10 * 1024 * 1024;
      function walk(dir) {
        if (!fs.existsSync(dir)) return;
        for (const it of fs.readdirSync(dir, { withFileTypes: true })) {
          if (IGNORED.has(it.name)) continue;
          if (it.name === '.env' || (it.name.startsWith('.env.') && !it.name.endsWith('.example') && !it.name.endsWith('.sample'))) continue;
          const full = path.join(dir, it.name);
          if (it.isDirectory()) {
            walk(full);
          } else if (it.isFile()) {
            const st = fs.statSync(full);
            if (st.size > MAX_SINGLE_TEXT) continue;
            const rel = path.relative('/workspace', full).replace(/\\\\/g, '/');
            const buf = fs.readFileSync(full);
            if (buf.includes(0)) continue; // ignorer binaires (stockés séparément dans R2 binaries/)
            files[rel] = buf.toString('utf8');
            totalBytes += st.size;
          }
        }
      }
      walk('/workspace');
      process.stdout.write(JSON.stringify({ files, totalBytes }));
    `;
    let diskFiles: Record<string, string> = {};
    try {
      const res = await this.runNodeHelper(script, undefined, projectId);
      const parsed = JSON.parse(res.stdout || '{"files":{},"totalBytes":0}');
      if (parsed && parsed.files && typeof parsed.files === "object") {
        diskFiles = parsed.files;
      }
    } catch {
      diskFiles = {};
    }

    // Si le conteneur a répondu avec des fichiers sur disque, synchroniser aussi les suppressions (rm/mv)
    // afin que les fichiers supprimés par shell ne ressuscitent jamais. En revanche, si diskFiles est vide
    // (ex. conteneur en cours de redémarrage), le miroir SQLite protège intégralement contre la perte.
    const diskCount = Object.keys(diskFiles).length;
    const merged: Record<string, string> = {};
    if (diskCount > 0) {
      for (const [k, v] of Object.entries(diskFiles)) {
        if (this.isIgnoredMirrorPath(k)) continue;
        merged[k] = v;
        if (mirrorFiles[k] !== v) {
          this.saveFileToMirror(k, v, false);
        }
      }
      for (const mk of Object.keys(mirrorFiles)) {
        if (!(mk in diskFiles)) {
          this.deleteFileFromMirror(mk);
        }
      }
    } else {
      Object.assign(merged, mirrorFiles);
    }

    let totalBytes = 0;
    const enc = new TextEncoder();
    for (const v of Object.values(merged)) {
      totalBytes += enc.encode(v).byteLength;
    }

    return { files: merged, totalBytes };
  }

  /**
   * Exécute une vraie commande bash dans le conteneur Linux `/workspace` avec timeout de sécurité
   * et terminaison du groupe de processus (`timeout -k 3`) + `ulimit` sur terminal utilisateur.
   */
  async execCommand(
    command: string,
    projectId?: string,
    timeoutMs = 95_000,
    options?: { userTerminal?: boolean }
  ): Promise<ExecCommandResult> {
    assertSafeShellCommand(command, options);
    const effectiveTimeoutMs = options?.userTerminal
      ? Math.min(45_000, Math.max(5_000, timeoutMs))
      : Math.min(120_000, Math.max(5_000, timeoutMs));
    const timeoutSec = Math.max(3, Math.ceil(effectiveTimeoutMs / 1000));
    const started = Date.now();
    const container = await this.ensureContainerReady(projectId);
    const wrappedInner = options?.userTerminal
      ? `ulimit -u 128 -f 102400 2>/dev/null || true; ${command}`
      : command;
    const proc = await container.exec(
      ["timeout", "-k", "3", String(timeoutSec), "bash", "-lc", wrappedInner],
      {
        cwd: WORKSPACE_ROOT,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...this.getStoredProjectSecretsMap(),
          HOME: "/root",
          TERM: "xterm-256color",
          CI: "true",
          NPM_CONFIG_AUDIT: "false",
          NPM_CONFIG_FUND: "false",
        },
      }
    );

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        proc.kill(9);
      } catch {}
    }, effectiveTimeoutMs + 4_000);

    try {
      const out = await proc.output();
      if (out.exitCode === 124 || out.exitCode === 137) {
        timedOut = true;
      }
      const stdout = this.redactProjectSecrets(new TextDecoder().decode(out.stdout));
      const stderr = this.redactProjectSecrets(new TextDecoder().decode(out.stderr));
      return {
        ok: !timedOut && out.exitCode === 0,
        exitCode: timedOut ? 124 : out.exitCode,
        stdout: stdout.slice(-16000),
        stderr: (timedOut ? `${stderr}\n[Commande interrompue après ${timeoutSec}s]` : stderr).slice(-12000),
        durationMs: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Démarre un vrai serveur de développement (Vite, Express, static HTML, Python HTTP/FastAPI)
   * dans le conteneur Linux et attend que le port TCP soit réellement prêt.
   */
  async startDevServer(
    projectId: string,
    customCommand?: string,
    preferredPort?: number
  ): Promise<{ ok: boolean; port: number; command: string; logs: string }> {
    this.currentProjectId = projectId;
    const container = await this.ensureContainerReady(projectId);

    // Inspecter le workspace pour déterminer automatiquement la commande & le port
    const pkgRes = await this.readFile("package.json", projectId);
    const hasIndexHtml = (await this.readFile("index.html", projectId)).exists;
    const hasMainPy = (await this.readFile("main.py", projectId)).exists;

    const safePreferredPort = sanitizeDevPort(preferredPort);
    const cmdCheck = validateSafeDevCommand(customCommand);
    if (!cmdCheck.ok) {
      return { ok: false, port: safePreferredPort || 5173, command: String(customCommand || ""), logs: cmdCheck.error };
    }
    let port = safePreferredPort || 5173;
    let cmd = cmdCheck.command || "";

    if (!cmd) {
      if (pkgRes.exists) {
        let pkg: any = {};
        try {
          pkg = JSON.parse(pkgRes.content);
        } catch {}
        const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        if (allDeps.vite || String(pkg.scripts?.dev || "").includes("vite")) {
          port = preferredPort || 5173;
          // Auto-configurer vite.config pour autoriser le proxy Worker et le base path
          await this.ensureViteProxyConfig(projectId);
          cmd = `npx vite --host 0.0.0.0 --port ${port} --strictPort --base /preview/${projectId}/`;
        } else if (pkg.scripts?.dev) {
          port = preferredPort || 3000;
          cmd = `PORT=${port} npm run dev`;
        } else if (pkg.scripts?.start) {
          port = preferredPort || 3000;
          cmd = `PORT=${port} npm start`;
        }
      }
      if (!cmd && hasIndexHtml) {
        port = preferredPort || 4173;
        cmd = `npx -y serve -s . -l tcp://0.0.0.0:${port}`;
      } else if (!cmd && hasMainPy) {
        port = preferredPort || 8000;
        cmd = `python3 -m http.server ${port} --bind 0.0.0.0`;
      } else if (!cmd) {
        port = preferredPort || 5173;
        cmd = `npx vite --host 0.0.0.0 --port ${port} --strictPort --base /preview/${projectId}/`;
      }
    }

    if (pkgRes.exists) {
      // Phase 6 : restauration 2s depuis cache chaud R2 / image pré-cuite si node_modules absent après cold start
      await this.ensureNodeModulesFast(projectId);
    }

    // Phase 6 : démarrer automatiquement le mini-backend API REST + SQLite si `server/index.mjs` existe
    const hasSqliteApi = (await this.readFile("server/index.mjs", projectId)).exists;
    if (hasSqliteApi) {
      await this.execCommand(
        `if [ -f /tmp/dkd-api.pid ]; then kill -9 $(cat /tmp/dkd-api.pid) 2>/dev/null || true; rm -f /tmp/dkd-api.pid; fi; pkill -f "server/index.mjs" 2>/dev/null || true; rm -f /tmp/dkd-api.log`,
        projectId,
        8_000
      ).catch(() => {});

      const apiLaunch = `API_PORT=3001 DB_PATH=/workspace/data/app.sqlite nohup node /workspace/server/index.mjs > /tmp/dkd-api.log 2>&1 < /dev/null & echo $! > /tmp/dkd-api.pid`;
      const apiProc = await container.exec(["bash", "-lc", apiLaunch], {
        cwd: WORKSPACE_ROOT,
        env: {
          ...this.getStoredProjectSecretsMap(),
          HOME: "/root",
          API_PORT: "3001",
          DB_PATH: "/workspace/data/app.sqlite",
        },
      });
      await apiProc.output();

      let apiReady = false;
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise((r) => setTimeout(r, 250));
        try {
          const apiProbe = await container
            .getTcpPort(3001)
            .fetch(new Request("http://127.0.0.1:3001/api/health", { method: "GET" }));
          if (apiProbe.status >= 200 && apiProbe.status < 500) {
            apiReady = true;
            break;
          }
        } catch {
          // wait for SQLite API boot
        }
      }
      this.apiServerPort = apiReady ? 3001 : null;
      if (this.apiServerPort) {
        this.setMetaValue("api_server_port", String(this.apiServerPort));
      } else {
        this.deleteMetaValue("api_server_port");
      }
    } else {
      this.apiServerPort = null;
      this.deleteMetaValue("api_server_port");
    }

    // Arrêter proprement un éventuel serveur précédent sur ce port (y compris serveurs non-Vite via /tmp/dkd-dev.pid)
    await this.execCommand(
      `if [ -f /tmp/dkd-dev.pid ]; then kill -9 $(cat /tmp/dkd-dev.pid) 2>/dev/null || true; rm -f /tmp/dkd-dev.pid; fi; pkill -f "vite --host" 2>/dev/null || true; pkill -f "dkd-dev-server" 2>/dev/null || true; rm -f /tmp/dkd-dev.log`,
      projectId,
      10_000
    ).catch(() => {});

    // Lancer le serveur en arrière-plan détaché dans le conteneur Linux
    const launchCmd = `nohup bash -lc ${JSON.stringify(cmd)} > /tmp/dkd-dev.log 2>&1 < /dev/null & echo $! > /tmp/dkd-dev.pid`;
    const launchProc = await container.exec(["bash", "-lc", launchCmd], {
      cwd: WORKSPACE_ROOT,
      env: {
        ...this.getStoredProjectSecretsMap(),
        HOME: "/root",
        PORT: String(port),
        HOST: "0.0.0.0",
      },
    });
    await launchProc.output();

    // Sonder jusqu'à 20 secondes que le port écoute vraiment
    let ready = false;
    for (let attempt = 0; attempt < 25; attempt++) {
      await new Promise((r) => setTimeout(r, 650));
      try {
        const probeReq = new Request(`http://127.0.0.1:${port}/preview/${projectId}/`, { method: "GET" });
        const probeRes = await container.getTcpPort(port).fetch(probeReq);
        if (probeRes.status >= 200 && probeRes.status < 500) {
          ready = true;
          break;
        }
      } catch {
        // Not ready yet, keep polling
      }
    }

    const logCheck = await this.execCommand(
      `cat /tmp/dkd-dev.log 2>/dev/null | tail -n 35; if [ -f /tmp/dkd-api.log ]; then echo "--- API SQLite ---"; cat /tmp/dkd-api.log 2>/dev/null | tail -n 15; fi`,
      projectId,
      6000
    );

    if (ready && (!hasSqliteApi || Boolean(this.apiServerPort))) {
      this.devServerPort = port;
      this.devServerCommand = cmd;
      this.setMetaValue("dev_server_port", String(port));
      this.setMetaValue("dev_server_command", cmd);
      return { ok: true, port, command: cmd, logs: logCheck.stdout };
    }

    if (ready && hasSqliteApi && !this.apiServerPort) {
      return {
        ok: false,
        port,
        command: cmd,
        logs: `Le backend SQLite (server/index.mjs) n'a pas démarré sur :3001.\n${logCheck.stdout || logCheck.stderr}`,
      };
    }

    return {
      ok: false,
      port,
      command: cmd,
      logs: logCheck.stdout || logCheck.stderr || "Le serveur n'a pas ouvert le port dans le délai imparti.",
    };
  }

  /**
   * S'assure que `vite.config.*` accepte `server.allowedHosts: true` (requis sur Vite 6+ derrière proxy).
   */
  private async ensureViteProxyConfig(projectId: string): Promise<void> {
    const candidates = ["vite.config.ts", "vite.config.js", "vite.config.mjs"];
    for (const cfgFile of candidates) {
      const f = await this.readFile(cfgFile, projectId);
      if (f.exists) {
        if (!f.content.includes("allowedHosts")) {
          const patched = f.content.replace(
            /defineConfig\s*\(\s*\{/,
            `defineConfig({\n  server: { host: true, allowedHosts: true },`
          );
          if (patched !== f.content) {
            await this.writeFile(cfgFile, patched, projectId);
          }
        }
        return;
      }
    }
  }

  async stopDevServer(projectId?: string): Promise<{ ok: boolean }> {
    await this.execCommand(
      `if [ -f /tmp/dkd-dev.pid ]; then kill -9 $(cat /tmp/dkd-dev.pid) 2>/dev/null || true; rm -f /tmp/dkd-dev.pid; fi; if [ -f /tmp/dkd-api.pid ]; then kill -9 $(cat /tmp/dkd-api.pid) 2>/dev/null || true; rm -f /tmp/dkd-api.pid; fi; pkill -f "vite --host" 2>/dev/null || true; pkill -f "server/index.mjs" 2>/dev/null || true`,
      projectId,
      8000
    ).catch(() => {});
    this.devServerPort = null;
    this.devServerCommand = null;
    this.apiServerPort = null;
    this.deleteMetaValue("dev_server_port");
    this.deleteMetaValue("dev_server_command");
    this.deleteMetaValue("api_server_port");
    return { ok: true };
  }

  async getServerStatus(): Promise<DevServerStatus> {
    this.restorePersistedServerMetaIfRunning();
    const running = Boolean(this.ctx.container?.running && this.devServerPort);
    return {
      running,
      port: this.devServerPort,
      command: this.devServerCommand,
      projectId: this.currentProjectId,
    };
  }

  /**
   * Lance un vrai build de production (`npm run build`) et récupère tous les fichiers de `dist/`
   * (ou du dossier racine si projet HTML pur) encodés pour publication R2 en 1 clic.
   */
  async buildForPublish(projectId: string): Promise<{
    ok: boolean;
    error?: string;
    buildLog: string;
    assets: Array<{ path: string; base64: string; contentType: string; size: number }>;
  }> {
    this.currentProjectId = projectId;
    const pkg = await this.readFile("package.json", projectId);
    let buildLog = "";
    let outDir = "/workspace";

    if (pkg.exists) {
      // Phase 6 : restauration rapide depuis le cache chaud si node_modules absent
      const fastNm = await this.ensureNodeModulesFast(projectId);
      if (fastNm.log) buildLog += fastNm.log + "\n";
      if (!fastNm.ok) {
        return { ok: false, error: "L'installation des dépendances npm a échoué.", buildLog, assets: [] };
      }
      let isVitePkg = false;
      try {
        const parsedPkg = JSON.parse(pkg.content);
        const allDeps = { ...(parsedPkg?.dependencies || {}), ...(parsedPkg?.devDependencies || {}) };
        isVitePkg = Boolean(allDeps.vite || String(parsedPkg?.scripts?.build || "").includes("vite"));
      } catch {
        isVitePkg = false;
      }
      const buildCmd = isVitePkg
        ? "npx vite build --base=./"
        : "npm run build";
      const res = await this.execCommand(buildCmd, projectId, 110_000);
      buildLog += "\n" + this.redactProjectSecrets(res.stdout + "\n" + res.stderr);
      if (!res.ok) {
        return { ok: false, error: "La compilation de production a échoué.", buildLog, assets: [] };
      }
      outDir = "/workspace/dist";
    }

    const collectScript = `
      const fs = require('fs');
      const path = require('path');
      const root = ${JSON.stringify(outDir)};
      const MIME = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.json': 'application/json; charset=utf-8',
        '.ico': 'image/x-icon',
        '.woff2': 'font/woff2',
        '.txt': 'text/plain; charset=utf-8',
      };
      const assets = [];
      let total = 0;
      const MAX_TOTAL = 40 * 1024 * 1024;
      const FORBIDDEN_PUBLISH_DIRS = new Set(['node_modules', '.git', '.dkd', 'server', 'data', '.vite']);
      function walk(dir) {
        if (!fs.existsSync(dir)) return;
        for (const it of fs.readdirSync(dir, { withFileTypes: true })) {
          if (FORBIDDEN_PUBLISH_DIRS.has(it.name)) continue;
          if (it.name === '.env' || it.name.startsWith('.env.')) continue;
          if (/\.(?:sqlite|sqlite3|db|db-wal|db-shm)$/i.test(it.name)) continue;
          const full = path.join(dir, it.name);
          if (it.isDirectory()) walk(full);
          else if (it.isFile()) {
            const buf = fs.readFileSync(full);
            if (total + buf.length > MAX_TOTAL) continue;
            total += buf.length;
            const rel = path.relative(root, full).replace(/\\\\/g, '/');
            const ext = path.extname(rel).toLowerCase();
            assets.push({
              path: rel,
              base64: buf.toString('base64'),
              contentType: MIME[ext] || 'application/octet-stream',
              size: buf.length,
            });
          }
        }
      }
      walk(root);
      process.stdout.write(JSON.stringify(assets));
    `;

    const collectRes = await this.runNodeHelper(collectScript, undefined, projectId);
    try {
      const assets = JSON.parse(collectRes.stdout || "[]");
      if (!Array.isArray(assets) || assets.length === 0) {
        return { ok: false, error: "Aucun fichier compilé trouvé dans dist/.", buildLog, assets: [] };
      }
      return { ok: true, buildLog, assets };
    } catch {
      return { ok: false, error: "Impossible de collecter les fichiers compilés.", buildLog, assets: [] };
    }
  }

  /**
   * Proxy HTTP & WebSocket en direct vers le serveur de développement qui tourne dans le conteneur Linux.
   */
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Route interne DO : exécution autonome d'Agent Delmas avec verrou exclusif par projet + heartbeat alarm()
    // Jamais exposée publiquement (seul index.ts appelle https://do.internal/__internal/agent).
    if (url.pathname === "/__internal/agent" && request.method === "POST") {
      const payload: any = await request.json().catch(() => null);
      if (!payload || !payload.projectId || !payload.userId) {
        return new Response(JSON.stringify({ success: false, error: "Payload agent invalide." }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }

      // VERROU EXCLUSIF SYNCHRONE PAR PROJET (ferme la fenêtre TOCTOU sur double-clic)
      if (this.activeAgentJobId) {
        const prevId = this.activeAgentJobId;
        this.cancelledAgentJobs.add(prevId);
        if (this.env.DB && !prevId.startsWith("pending_")) {
          await this.env.DB
            .prepare(
              `UPDATE dkd_studio_agent_jobs SET status = 'cancelled', cancel_requested = 1, updated_at = ?
               WHERE id = ? AND status = 'running'`
            )
            .bind(new Date().toISOString(), prevId)
            .run()
            .catch(() => {});
        }
        if (this.activeAgentPromise) {
          await Promise.race([
            this.activeAgentPromise.catch(() => {}),
            new Promise((r) => setTimeout(r, 8_000)),
          ]);
        }
      }
      const pendingLockId = `pending_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      this.activeAgentJobId = pendingLockId;

      let handedOffToBg = false;
      try {
        const response = await runAutonomousAgentSse({
          request,
          env: this.env,
          ctx: {
            waitUntil: (p: Promise<any>) => this.ctx.waitUntil(p),
            passThroughOnException: () => {},
          } as unknown as ExecutionContext,
          selfStub: this,
          workerOrigin: String(payload.workerOrigin || url.origin),
          userId: String(payload.userId),
          projectId: String(payload.projectId),
          projectName: String(payload.projectName || "Nouvelle application"),
          template: String(payload.template || "web-react"),
          prompt: String(payload.prompt || ""),
          mode: String(payload.mode || "agent"),
          permissionMode: payload.permissionMode,
          designPresetId: typeof payload.designPresetId === "string" ? payload.designPresetId : null,
          modelId: String(payload.modelId || "agent-delmas"),
          history: Array.isArray(payload.history) ? payload.history : [],
          imageDataUrl: typeof payload.imageDataUrl === "string" ? payload.imageDataUrl : null,
          initialFiles: payload.initialFiles && typeof payload.initialFiles === "object" ? payload.initialFiles : undefined,
          corsHeaders: payload.corsHeaders && typeof payload.corsHeaders === "object" ? payload.corsHeaders : {},
          isCancelledLocal: (jobId: string) => this.cancelledAgentJobs.has(jobId),
          onBackgroundJobCreated: (jobId: string, bgPromise: Promise<void>) => {
            handedOffToBg = true;
            this.activeAgentJobId = jobId;
            this.setMetaValue("active_agent_job_id", jobId);
            this.setMetaValue("active_agent_user_id", String(payload.userId));
            this.setMetaValue("active_agent_project_id", String(payload.projectId));
            this.setMetaValue("active_agent_started_at", String(Date.now()));
            this.ctx.storage.setAlarm(Date.now() + AGENT_HEARTBEAT_ALARM_MS).catch(() => {});

            const tracked = bgPromise.finally(() => {
              if (this.activeAgentJobId === jobId) {
                this.activeAgentJobId = null;
                this.activeAgentPromise = null;
                this.deleteMetaValue("active_agent_job_id");
                this.deleteMetaValue("active_agent_user_id");
                this.deleteMetaValue("active_agent_project_id");
                this.deleteMetaValue("active_agent_started_at");
                this.ctx.storage.deleteAlarm().catch(() => {});
              }
              this.cancelledAgentJobs.delete(jobId);
            });
            this.activeAgentPromise = tracked;
            this.ctx.waitUntil(tracked);
          },
        });
        return response;
      } finally {
        if (!handedOffToBg && this.activeAgentJobId === pendingLockId) {
          this.activeAgentJobId = null;
        }
      }
    }

    const projectIdMatch = url.pathname.match(/^\/preview\/([^/]+)(\/.*)?$/);
    const projectId = projectIdMatch ? projectIdMatch[1] : this.currentProjectId || "";
    this.restorePersistedServerMetaIfRunning();

    if (!this.ctx.container?.running || !this.devServerPort) {
      // Tenter de redémarrer automatiquement le serveur de dev si le projet est déjà sur disque
      if (projectId) {
        const started = await this.startDevServer(projectId).catch(() => null);
        if (!started?.ok) {
          return new Response(
            `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121212;color:#d4d4d8;font-family:system-ui,sans-serif;text-align:center;padding:24px}</style></head><body><div><h3 style="margin:0 0 8px;color:#fff">Serveur d'aperçu en attente</h3><p style="font-size:13px;color:#a1a1aa">Lancez un prompt ou cliquez sur <strong>Exécuter</strong> pour démarrer votre application.</p></div></body></html>`,
            { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
      }
    }

    const container = this.ctx.container!;
    const subPath = projectIdMatch?.[2] || "/";

    // Phase 6 — Routage direct des appels API Full-Stack `/preview/<projectId>/api/*` vers le serveur Node 24 + SQLite (port 3001)
    if (this.apiServerPort && (subPath === "/api" || subPath.startsWith("/api/"))) {
      const apiUrl = `http://127.0.0.1:${this.apiServerPort}${subPath}${url.search}`;
      const apiHeaders = new Headers(request.headers);
      apiHeaders.set("Host", `127.0.0.1:${this.apiServerPort}`);
      const apiForwarded = new Request(apiUrl, {
        method: request.method,
        headers: apiHeaders,
        body: request.method !== "GET" && request.method !== "HEAD" ? request.body : undefined,
        redirect: "manual",
      });
      try {
        await container.setInactivityTimeout(IDLE_TIMEOUT_MS).catch(() => {});
        const apiRes = await container.getTcpPort(this.apiServerPort).fetch(apiForwarded);
        const outApiHeaders = sanitizePreviewUpstreamHeaders(apiRes.headers, { isHtml: false });
        outApiHeaders.set("Cache-Control", "no-store");
        return new Response(apiRes.body, {
          status: apiRes.status,
          statusText: apiRes.statusText,
          headers: outApiHeaders,
        });
      } catch (apiErr: any) {
        return new Response(
          JSON.stringify({ ok: false, error: apiErr?.message || "Serveur API SQLite indisponible." }),
          {
            status: 503,
            headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" },
          }
        );
      }
    }

    const port = this.devServerPort || 5173;

    // Pour Vite lancé avec `--base /preview/<projectId>/`, on conserve le chemin complet `/preview/<projectId>/...`
    // Pour un autre serveur (Express / Python / serve), on retire le préfixe `/preview/<projectId>`
    const isVite = Boolean(this.devServerCommand?.includes("--base /preview/"));
    const targetPath = isVite
      ? url.pathname + url.search
      : subPath + url.search;

    const targetUrl = `http://127.0.0.1:${port}${targetPath}`;
    const fwdHeaders = new Headers(request.headers);
    fwdHeaders.set("Host", `127.0.0.1:${port}`);

    const forwarded = new Request(targetUrl, {
      method: request.method,
      headers: fwdHeaders,
      body: request.method !== "GET" && request.method !== "HEAD" ? request.body : undefined,
      redirect: "manual",
    });

    try {
      await container.setInactivityTimeout(IDLE_TIMEOUT_MS).catch(() => {});
      const upstream = await container.getTcpPort(port).fetch(forwarded);
      // Préserver intégralement les upgrades WebSocket (Vite HMR 101 Switching Protocols)
      if (upstream.status === 101 && (upstream as any).webSocket) {
        return upstream;
      }
      const outHeaders = sanitizePreviewUpstreamHeaders(upstream.headers);
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: outHeaders,
      });
    } catch (err: any) {
      return new Response(
        `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121212;color:#fca5a5;font-family:system-ui,sans-serif;padding:24px;text-align:center}</style></head><body><div><h3>Serveur en cours de démarrage…</h3><p style="font-size:12px;color:#a1a1aa">${escapeHtmlBasic(String(err?.message || "Connexion au port " + port))}</p></div></body></html>`,
        {
          status: 503,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
          },
        }
      );
    }
  }
}
