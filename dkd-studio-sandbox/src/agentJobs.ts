/**
 * ============================================================================
 * DKD STUDIO — PERSISTANCE D1 DES JOBS AGENT EN ARRIÈRE-PLAN
 * ============================================================================
 * Permet à Agent Delmas de continuer sa création en arrière-plan même si :
 *  - l'utilisateur recharge la page, quitte DKD Studio ou change d'onglet,
 *  - une mise à jour StudyCloud recharge l'application,
 *  - l'ordinateur se met en veille ou se déconnecte.
 * Seul un clic explicite sur "Stop" (POST /agent/cancel) annule la tâche.
 * ============================================================================
 */

import { AgentPlanStep } from "./types";

export interface AgentJobActivity {
  id: string;
  tool: string;
  label: string;
  status: "running" | "done" | "error";
  summary?: string;
  path?: string;
  command?: string;
}

export interface AgentJobTerminalLine {
  stream: "cmd" | "stdout" | "stderr";
  text: string;
}

export interface AgentJobSnapshot {
  id: string;
  projectId: string;
  projectName: string;
  userId: string;
  prompt: string;
  status: "running" | "done" | "error" | "cancelled";
  phase: string;
  statusMessage: string;
  planTitle: string;
  planSteps: AgentPlanStep[];
  activities: AgentJobActivity[];
  terminalLines: AgentJobTerminalLine[];
  lastThought: string;
  qaReport: any | null;
  summary: string;
  previewUrl: string | null;
  previewPort: number | null;
  filesCount: number;
  sizeBytes: number;
  stepsExecuted: number;
  modelDisplay: string;
  credits: any | null;
  errorMessage: string;
  cancelRequested: boolean;
  createdAt: string;
  updatedAt: string;
}

let tableEnsured = false;

export async function ensureAgentJobsTable(db: D1Database): Promise<void> {
  if (tableEnsured) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS dkd_studio_agent_jobs (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          project_name TEXT NOT NULL DEFAULT '',
          prompt TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'running',
          phase TEXT NOT NULL DEFAULT 'booting',
          status_message TEXT NOT NULL DEFAULT '',
          plan_title TEXT NOT NULL DEFAULT '',
          plan_json TEXT NOT NULL DEFAULT '[]',
          activities_json TEXT NOT NULL DEFAULT '[]',
          terminal_json TEXT NOT NULL DEFAULT '[]',
          last_thought TEXT NOT NULL DEFAULT '',
          qa_json TEXT,
          summary TEXT NOT NULL DEFAULT '',
          preview_url TEXT,
          preview_port INTEGER,
          files_count INTEGER NOT NULL DEFAULT 0,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          steps_executed INTEGER NOT NULL DEFAULT 0,
          model_display TEXT NOT NULL DEFAULT 'Agent Delmas',
          credits_json TEXT,
          error_message TEXT NOT NULL DEFAULT '',
          cancel_requested INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `)
      .run();
    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_dkd_agent_jobs_proj ON dkd_studio_agent_jobs (project_id, updated_at DESC)`)
      .run()
      .catch(() => {});
    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_dkd_agent_jobs_user ON dkd_studio_agent_jobs (user_id, status, updated_at DESC)`)
      .run()
      .catch(() => {});
    tableEnsured = true;
  } catch {
    // Non-bloquant
  }
}

export async function createAgentJobRecord(
  db: D1Database,
  params: {
    jobId: string;
    projectId: string;
    userId: string;
    projectName: string;
    prompt: string;
  }
): Promise<void> {
  await ensureAgentJobsTable(db);
  const now = new Date().toISOString();
  try {
    // Marquer d'éventuels anciens jobs en cours sur ce même projet comme remplacés
    await db
      .prepare(
        `UPDATE dkd_studio_agent_jobs SET status = 'cancelled', cancel_requested = 1, updated_at = ?
         WHERE project_id = ? AND user_id = ? AND status = 'running'`
      )
      .bind(now, params.projectId, params.userId)
      .run()
      .catch(() => {});

    await db
      .prepare(`
        INSERT INTO dkd_studio_agent_jobs (
          id, project_id, user_id, project_name, prompt, status, phase, status_message,
          plan_title, plan_json, activities_json, terminal_json, last_thought,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'running', 'booting', 'Démarrage de la machine Linux isolée…', ?, '[]', '[]', '[]', '', ?, ?)
      `)
      .bind(
        params.jobId,
        params.projectId,
        params.userId,
        params.projectName.slice(0, 120),
        params.prompt.slice(0, 2000),
        params.projectName.slice(0, 120),
        now,
        now
      )
      .run();
  } catch {
    // Non-bloquant
  }
}

export async function updateAgentJobCheckpoint(
  db: D1Database,
  jobId: string,
  patch: Partial<{
    status: "running" | "done" | "error" | "cancelled";
    phase: string;
    statusMessage: string;
    planTitle: string;
    planSteps: AgentPlanStep[];
    activities: AgentJobActivity[];
    terminalLines: AgentJobTerminalLine[];
    lastThought: string;
    qaReport: any | null;
    summary: string;
    previewUrl: string | null;
    previewPort: number | null;
    filesCount: number;
    sizeBytes: number;
    stepsExecuted: number;
    modelDisplay: string;
    credits: any | null;
    errorMessage: string;
  }>
): Promise<void> {
  const now = new Date().toISOString();
  const sets: string[] = ["updated_at = ?"];
  const binds: any[] = [now];

  if (patch.status !== undefined) {
    sets.push("status = ?");
    binds.push(patch.status);
  }
  if (patch.phase !== undefined) {
    sets.push("phase = ?");
    binds.push(patch.phase);
  }
  if (patch.statusMessage !== undefined) {
    sets.push("status_message = ?");
    binds.push(patch.statusMessage.slice(0, 400));
  }
  if (patch.planTitle !== undefined) {
    sets.push("plan_title = ?");
    binds.push(patch.planTitle.slice(0, 160));
  }
  if (patch.planSteps !== undefined) {
    sets.push("plan_json = ?");
    binds.push(JSON.stringify(patch.planSteps));
  }
  if (patch.activities !== undefined) {
    sets.push("activities_json = ?");
    binds.push(JSON.stringify(patch.activities.slice(-40)));
  }
  if (patch.terminalLines !== undefined) {
    sets.push("terminal_json = ?");
    binds.push(
      JSON.stringify(
        patch.terminalLines.slice(-45).map((l) => ({
          stream: l.stream,
          text: String(l.text || "").slice(0, 1200),
        }))
      )
    );
  }
  if (patch.lastThought !== undefined) {
    sets.push("last_thought = ?");
    binds.push(patch.lastThought.slice(0, 500));
  }
  if (patch.qaReport !== undefined) {
    sets.push("qa_json = ?");
    binds.push(patch.qaReport ? JSON.stringify(patch.qaReport) : null);
  }
  if (patch.summary !== undefined) {
    sets.push("summary = ?");
    binds.push(patch.summary.slice(0, 2000));
  }
  if (patch.previewUrl !== undefined) {
    sets.push("preview_url = ?");
    binds.push(patch.previewUrl);
  }
  if (patch.previewPort !== undefined) {
    sets.push("preview_port = ?");
    binds.push(patch.previewPort);
  }
  if (patch.filesCount !== undefined) {
    sets.push("files_count = ?");
    binds.push(patch.filesCount);
  }
  if (patch.sizeBytes !== undefined) {
    sets.push("size_bytes = ?");
    binds.push(patch.sizeBytes);
  }
  if (patch.stepsExecuted !== undefined) {
    sets.push("steps_executed = ?");
    binds.push(patch.stepsExecuted);
  }
  if (patch.modelDisplay !== undefined) {
    sets.push("model_display = ?");
    binds.push(patch.modelDisplay);
  }
  if (patch.credits !== undefined) {
    sets.push("credits_json = ?");
    binds.push(patch.credits ? JSON.stringify(patch.credits) : null);
  }
  if (patch.errorMessage !== undefined) {
    sets.push("error_message = ?");
    binds.push(patch.errorMessage.slice(0, 1000));
  }

  binds.push(jobId);

  try {
    await db
      .prepare(`UPDATE dkd_studio_agent_jobs SET ${sets.join(", ")} WHERE id = ?`)
      .bind(...binds)
      .run();
  } catch {
    // Non-bloquant
  }
}

export async function isAgentJobCancelled(db: D1Database, jobId: string): Promise<boolean> {
  try {
    const row: any = await db
      .prepare("SELECT cancel_requested, status FROM dkd_studio_agent_jobs WHERE id = ? LIMIT 1")
      .bind(jobId)
      .first();
    return Boolean(row && (Number(row.cancel_requested) === 1 || row.status === "cancelled"));
  } catch {
    return false;
  }
}

export async function requestCancelProjectAgentJobs(
  db: D1Database,
  projectId: string,
  userId: string
): Promise<boolean> {
  await ensureAgentJobsTable(db);
  const now = new Date().toISOString();
  try {
    const res = await db
      .prepare(`
        UPDATE dkd_studio_agent_jobs
        SET cancel_requested = 1, status = 'cancelled', phase = 'done', status_message = 'Création annulée par l’utilisateur.', updated_at = ?
        WHERE project_id = ? AND user_id = ? AND status = 'running'
      `)
      .bind(now, projectId, userId)
      .run();
    return Boolean(res?.meta?.changes && res.meta.changes > 0);
  } catch {
    return false;
  }
}

function mapJobRow(row: any): AgentJobSnapshot {
  const safeParse = <T>(raw: any, fallback: T): T => {
    if (!raw || typeof raw !== "string") return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  let status = String(row.status || "running") as AgentJobSnapshot["status"];
  const updatedMs = row.updated_at ? new Date(row.updated_at).getTime() : Date.now();
  // Si un job reste muet > 8 minutes sans battement de cœur, éviter un spinner infini
  if (status === "running" && Number.isFinite(updatedMs) && Date.now() - updatedMs > 8 * 60_000) {
    status = "error";
  }

  return {
    id: String(row.id),
    projectId: String(row.project_id),
    projectName: String(row.project_name || ""),
    userId: String(row.user_id),
    prompt: String(row.prompt || ""),
    status,
    phase: String(row.phase || "coding"),
    statusMessage: String(row.status_message || ""),
    planTitle: String(row.plan_title || ""),
    planSteps: safeParse<AgentPlanStep[]>(row.plan_json, []),
    activities: safeParse<AgentJobActivity[]>(row.activities_json, []),
    terminalLines: safeParse<AgentJobTerminalLine[]>(row.terminal_json, []),
    lastThought: String(row.last_thought || ""),
    qaReport: safeParse<any | null>(row.qa_json, null),
    summary: String(row.summary || ""),
    previewUrl: row.preview_url ? String(row.preview_url) : null,
    previewPort: row.preview_port != null ? Number(row.preview_port) : null,
    filesCount: Number(row.files_count || 0),
    sizeBytes: Number(row.size_bytes || 0),
    stepsExecuted: Number(row.steps_executed || 0),
    modelDisplay: String(row.model_display || "Agent Delmas"),
    credits: safeParse<any | null>(row.credits_json, null),
    errorMessage:
      status === "error" && !row.error_message && Date.now() - updatedMs > 8 * 60_000
        ? "La tâche en arrière-plan a expiré. Relancez la génération pour poursuivre."
        : String(row.error_message || ""),
    cancelRequested: Number(row.cancel_requested) === 1,
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
  };
}

export async function getLatestProjectAgentJob(
  db: D1Database,
  projectId: string,
  userId: string
): Promise<AgentJobSnapshot | null> {
  await ensureAgentJobsTable(db);
  try {
    const row: any = await db
      .prepare(`
        SELECT * FROM dkd_studio_agent_jobs
        WHERE project_id = ? AND user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
      `)
      .bind(projectId, userId)
      .first();
    return row ? mapJobRow(row) : null;
  } catch {
    return null;
  }
}

export async function listUserActiveAgentJobs(
  db: D1Database,
  userId: string
): Promise<Array<{ jobId: string; projectId: string; projectName: string; status: string; phase: string; statusMessage: string; updatedAt: string }>> {
  await ensureAgentJobsTable(db);
  try {
    const cutoff = new Date(Date.now() - 8 * 60_000).toISOString();
    const res = await db
      .prepare(`
        SELECT id, project_id, project_name, status, phase, status_message, updated_at
        FROM dkd_studio_agent_jobs
        WHERE user_id = ? AND status = 'running' AND updated_at > ?
        ORDER BY updated_at DESC
        LIMIT 10
      `)
      .bind(userId, cutoff)
      .all();
    return (res.results || []).map((r: any) => ({
      jobId: String(r.id),
      projectId: String(r.project_id),
      projectName: String(r.project_name || ""),
      status: String(r.status),
      phase: String(r.phase || "coding"),
      statusMessage: String(r.status_message || ""),
      updatedAt: String(r.updated_at || ""),
    }));
  } catch {
    return [];
  }
}
