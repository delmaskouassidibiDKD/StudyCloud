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
import {
  computeSmartFileEdit,
  FORBIDDEN_PUBLISH_DIRS,
  SandboxWorkspaceEngine,
  WORKSPACE_ROOT,
  type DirectoryBackupGatewayBinding,
  type WorkspaceArchiveRecord,
} from "./sandboxEngine";

export {
  assertSafeShellCommand,
  escapeHtmlBasic,
  isProtectedWorkspacePath,
  normalizeWorkspaceRelPath,
  sanitizeDevPort,
  validateSafeDevCommand,
} from "./phase1Guards";
export { FORBIDDEN_PUBLISH_DIRS, computeSmartFileEdit } from "./sandboxEngine";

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
 * Durable Object propriétaire d'une machine Linux isolée (Cloudflare Container + `@cloudflare/sandbox` 1.0.3)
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
  private wsEngine: SandboxWorkspaceEngine | null = null;
  private lastBackupAtMs = 0;

  private getEngine(container: Container): SandboxWorkspaceEngine {
    if (!this.wsEngine) {
      const gateway = (this.ctx as any)?.exports?.DirectoryBackupGateway as
        | DirectoryBackupGatewayBinding
        | undefined;
      this.wsEngine = new SandboxWorkspaceEngine(container, this.env.BUCKET, gateway);
    }
    return this.wsEngine;
  }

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

  override async alarm(): Promise<void> {
    if (this.activeAgentJobId) {
      await this.ctx.storage.setAlarm(Date.now() + AGENT_HEARTBEAT_ALARM_MS).catch(() => {});
      return;
    }
    const orphanJobId = this.getMetaValue("active_agent_job_id");
    const orphanUserId = this.getMetaValue("active_agent_user_id");
    const orphanProjectId =
      this.getMetaValue("active_agent_project_id") ||
      this.currentProjectId ||
      this.getMetaValue("project_id") ||
      undefined;
    if (orphanJobId) {
      this.deleteMetaValue("active_agent_job_id");
      this.deleteMetaValue("active_agent_user_id");
      this.deleteMetaValue("active_agent_project_id");
      this.deleteMetaValue("active_agent_started_at");
      if (this.env.DB) {
        await updateAgentJobCheckpoint(this.env.DB, orphanJobId, {
          status: "error",
          phase: "error",
          statusMessage:
            "Création interrompue par un redémarrage serveur. Vos crédits non consommés ont été remboursés.",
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
    } catch {}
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
    const engine = this.getEngine(container);
    if (content) {
      await engine.writeTextFile(".env", content);
      const chmodProc = await container.exec(["chmod", "600", `${WORKSPACE_ROOT}/.env`]);
      await chmodProc.output().catch(() => {});
    } else {
      await engine.removePath(".env").catch(() => {});
    }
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
    } catch {}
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

  private getSavedArchiveRecord(): WorkspaceArchiveRecord | null {
    const raw = this.getMetaValue("latest_backup_record");
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as WorkspaceArchiveRecord) : null;
    } catch {
      return null;
    }
  }

  async backupWorkspaceSnapshotToR2(projectId?: string, force = false): Promise<WorkspaceArchiveRecord | null> {
    if (!this.ctx.container?.running || !this.env.BUCKET) return null;
    const now = Date.now();
    if (!force && now - this.lastBackupAtMs < 4_000) return this.getSavedArchiveRecord();
    const uid = this.ownerUserId || this.getMetaValue("owner_user_id");
    const pid = projectId || this.currentProjectId || this.getMetaValue("project_id");
    if (!uid || !pid) return null;

    this.lastBackupAtMs = now;
    const engine = this.getEngine(this.ctx.container);
    const prev = this.getSavedArchiveRecord();
    const rec = await engine
      .backupWorkspaceToR2({ userId: uid, projectId: pid, previousRecord: prev })
      .catch(() => null);
    if (rec) {
      this.setMetaValue("latest_backup_record", JSON.stringify(rec));
    }
    return rec;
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
      this.wsEngine?.resetContainerState();
      this.wsEngine = null;
      this.workspaceInitialized = false;
      this.devServerPort = null;
      this.devServerCommand = null;
      this.apiServerPort = null;
      this.deleteMetaValue("dev_server_port");
      this.deleteMetaValue("dev_server_command");
      this.deleteMetaValue("api_server_port");
      coldStarted = true;
    }

    await container.setInactivityTimeout(IDLE_TIMEOUT_MS).catch(() => {});
    const engine = this.getEngine(container);

    if (!this.workspaceInitialized) {
      const initProc = await container.exec(["sh", "-c", `mkdir -p ${WORKSPACE_ROOT}`]);
      await initProc.output();
      this.workspaceInitialized = true;
    }

    if (coldStarted) {
      // 1. Restauration atomique R2 (`DirectoryBackup` @cloudflare/sandbox 1.0.3 ou archive SHA-256)
      const archiveRecord = this.getSavedArchiveRecord();
      if (archiveRecord) {
        await engine.restoreWorkspaceFromR2(archiveRecord).catch(() => false);
      }

      // 2. Application du miroir SQLite DO (garantit 0 perte sur les dernières écritures avant éviction)
      const mirrored = this.readAllMirrorFiles();
      const restoredPaths = new Set(mirrored.map((m) => m.path));
      if (mirrored.length > 0) {
        await engine.hydrateBatch({ entries: mirrored }).catch(() => 0);
      }

      // 3. Restauration des binaires volumineux R2 (> 1.8 Mo)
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
            await engine.hydrateBatch({ entries: r2Entries }).catch(() => 0);
          }
        } catch {}
      }

      // 4. Restauration isolée des secrets `.env` (hors backups et hors miroir files.json)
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

  async hydrateFiles(projectId: string, files: Record<string, string>, force = false): Promise<{ hydrated: number }> {
    this.currentProjectId = projectId;
    const entries = Object.entries(files || {});
    if (entries.length === 0) return { hydrated: 0 };

    const container = await this.ensureContainerReady(projectId);
    const engine = this.getEngine(container);
    const existing = await engine.listWorkspaceFiles().catch(() => []);
    const existingSet = new Set(existing.map((e) => e.path));

    const safeMap: Record<string, string> = {};
    for (const [k, v] of entries) {
      try {
        const clean = sanitizeRelPath(k);
        if (this.isIgnoredMirrorPath(clean)) continue;
        if (!force && existing.length > 0 && existingSet.has(clean)) continue;
        const contentStr = String(v ?? "");
        safeMap[clean] = contentStr;
        this.saveFileToMirror(clean, contentStr, false);
      } catch {}
    }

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

    const hydrated = await engine.hydrateBatch({ files: safeMap, deletes: pathsToDelete });
    this.ctx.waitUntil(this.backupWorkspaceSnapshotToR2(projectId, force).catch(() => null));
    return { hydrated };
  }

  async listFiles(projectId?: string, subDir = ""): Promise<SandboxFileEntry[]> {
    const cleanSub = subDir ? sanitizeRelPath(subDir) : "";
    const container = await this.ensureContainerReady(projectId);
    return this.getEngine(container).listWorkspaceFiles(cleanSub).catch(() => []);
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
    const container = await this.ensureContainerReady(projectId);
    return this.getEngine(container)
      .readTextFile(clean)
      .catch(() => ({ exists: false, content: "", size: 0 }));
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
    const str = String(content ?? "");
    const container = await this.ensureContainerReady(projectId);
    const res = await this.getEngine(container).writeTextFile(clean, str);
    this.saveFileToMirror(clean, str, false);
    return res;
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
      return {
        ok: false,
        path: clean,
        content: "",
        error: `Édition directe de ${clean} bloquée par sécurité (fichier protégé).`,
      };
    }
    const container = await this.ensureContainerReady(projectId);
    const engine = this.getEngine(container);
    const existing = await engine.readTextFile(clean, 2_000_000).catch(() => ({
      exists: false,
      content: "",
      size: 0,
    }));
    if (!existing.exists) {
      return { ok: false, path: clean, content: "", error: "Fichier introuvable" };
    }

    const outcome = computeSmartFileEdit(existing.content, target, replacement, clean);
    if (outcome.ok) {
      await engine.writeTextFile(clean, outcome.content);
      this.saveFileToMirror(clean, outcome.content, false);
    }
    return outcome;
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
    const container = await this.ensureContainerReady(projectId);
    await this.getEngine(container).removePath(clean);
    this.deleteFileFromMirror(clean);
    const uid = this.ownerUserId || this.getMetaValue("owner_user_id");
    const pid = projectId || this.currentProjectId || this.getMetaValue("project_id");
    if (uid && pid && this.env.BUCKET) {
      const { binariesPrefix } = buildUserWorkspaceR2Keys(uid, pid);
      await this.env.BUCKET.delete(`${binariesPrefix}${clean}`).catch(() => {});
    }
    return { ok: true, path: clean };
  }

  async writeBinaryFile(
    relPath: string,
    base64Content: string,
    projectId?: string
  ): Promise<{ ok: boolean; path: string; size: number }> {
    const clean = sanitizeRelPath(relPath);
    const trimmedB64 = base64Content.trim();
    const bytes = base64ToUint8(trimmedB64);
    const container = await this.ensureContainerReady(projectId);
    const written = await this.getEngine(container).writeBinaryBytes(clean, bytes, trimmedB64);
    this.saveFileToMirror(clean, trimmedB64, true);

    const uid = this.ownerUserId || this.getMetaValue("owner_user_id");
    const pid = projectId || this.currentProjectId || this.getMetaValue("project_id");
    if (uid && pid && this.env.BUCKET) {
      try {
        const { binariesPrefix } = buildUserWorkspaceR2Keys(uid, pid);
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
      } catch {}
    }
    return written;
  }

  async searchCode(
    query: string,
    subDir = "",
    projectId?: string
  ): Promise<{ matches: Array<{ path: string; line: number; text: string }>; total: number }> {
    const cleanSub = subDir ? sanitizeRelPath(subDir) : "";
    const container = await this.ensureContainerReady(projectId);
    return this.getEngine(container)
      .searchWorkspaceCode(query, cleanSub)
      .catch(() => ({ matches: [], total: 0 }));
  }

  async getServerLogs(projectId?: string): Promise<string> {
    const res = await this.execCommand(
      `cat /tmp/dkd-dev.log 2>/dev/null | tail -n 45; if [ -f /tmp/dkd-api.log ]; then echo "--- API SQLite ---"; cat /tmp/dkd-api.log 2>/dev/null | tail -n 30; fi`,
      projectId,
      6000
    );
    return (res.stdout || res.stderr || "").trim();
  }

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
      } catch {}
    }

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

  async exportSnapshot(projectId?: string): Promise<{ files: Record<string, string>; totalBytes: number }> {
    const mirrorFiles = this.readAllMirrorTextFiles();
    let diskFiles: Record<string, string> = {};
    try {
      const container = await this.ensureContainerReady(projectId);
      diskFiles = await this.getEngine(container).exportTextSnapshot();
    } catch {
      diskFiles = {};
    }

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
      this.ctx.waitUntil(this.backupWorkspaceSnapshotToR2(projectId).catch(() => null));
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

  async startDevServer(
    projectId: string,
    customCommand?: string,
    preferredPort?: number
  ): Promise<{ ok: boolean; port: number; command: string; logs: string }> {
    this.currentProjectId = projectId;
    const container = await this.ensureContainerReady(projectId);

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
      await this.ensureNodeModulesFast(projectId);
    }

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
        } catch {}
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

    await this.execCommand(
      `if [ -f /tmp/dkd-dev.pid ]; then kill -9 $(cat /tmp/dkd-dev.pid) 2>/dev/null || true; rm -f /tmp/dkd-dev.pid; fi; pkill -f "vite --host" 2>/dev/null || true; pkill -f "dkd-dev-server" 2>/dev/null || true; rm -f /tmp/dkd-dev.log`,
      projectId,
      10_000
    ).catch(() => {});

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
      } catch {}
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

  async buildForPublish(projectId: string): Promise<{
    ok: boolean;
    error?: string;
    buildLog: string;
    assets: Array<{ path: string; base64: string; contentType: string; size: number }>;
  }> {
    this.currentProjectId = projectId;
    const pkg = await this.readFile("package.json", projectId);
    let buildLog = "";
    let outDir = WORKSPACE_ROOT;

    if (pkg.exists) {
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
      const buildCmd = isVitePkg ? "npx vite build --base=./" : "npm run build";
      const res = await this.execCommand(buildCmd, projectId, 110_000);
      buildLog += "\n" + this.redactProjectSecrets(res.stdout + "\n" + res.stderr);
      if (!res.ok) {
        return { ok: false, error: "La compilation de production a échoué.", buildLog, assets: [] };
      }
      outDir = `${WORKSPACE_ROOT}/dist`;
    }

    try {
      const container = await this.ensureContainerReady(projectId);
      // Utilise FORBIDDEN_PUBLISH_DIRS pour exclure server/, data/, .dkd/, .git/, node_modules/ et .env*
      const assets = await this.getEngine(container).collectBuildAssets(outDir);
      if (!Array.isArray(assets) || assets.length === 0) {
        return { ok: false, error: "Aucun fichier compilé trouvé dans dist/.", buildLog, assets: [] };
      }
      return { ok: true, buildLog, assets };
    } catch {
      return { ok: false, error: "Impossible de collecter les fichiers compilés.", buildLog, assets: [] };
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/__internal/agent" && request.method === "POST") {
      const payload: any = await request.json().catch(() => null);
      if (!payload || !payload.projectId || !payload.userId) {
        return new Response(JSON.stringify({ success: false, error: "Payload agent invalide." }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }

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
              this.ctx.waitUntil(this.backupWorkspaceSnapshotToR2(String(payload.projectId), true).catch(() => null));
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
    const isVite = Boolean(this.devServerCommand?.includes("--base /preview/"));
    const targetPath = isVite ? url.pathname + url.search : subPath + url.search;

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
