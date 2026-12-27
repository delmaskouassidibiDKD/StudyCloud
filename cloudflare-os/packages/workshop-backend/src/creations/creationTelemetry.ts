/**
 * ============================================================================
 * STUDYCLOUD - PHASE 3 : PROGRESSION TEMPS RÉEL 4 ÉTAPES & TÉLÉMÉTRIE ROI D1
 * ============================================================================
 * 1. Met à jour en direct l'étape courante (1/4 -> 4/4) d'une création async
 *    dans `ai_generated_contents` pour que le Studio de Créations affiche une
 *    barre de progression réelle côté serveur (même après verrouillage mobile).
 * 2. Enregistre chaque exécution dans `ai_creation_runs` (score QA, latence,
 *    cache SHA-256, branches parallèles, réparations chirurgicales, coût réel
 *    USD Cloudflare Workers AI, crédits facturés) pour le Tableau de bord Admin.
 * 3. Insère automatiquement une notification dans la table D1 `notifications`
 *    lorsqu'une création asynchrone se termine afin d'alerter l'étudiant.
 * ============================================================================
 */

import { OPTION_B_MODEL_METADATA } from "../ai-team/delmasRouter.js";

export type CreationStageNumber = 1 | 2 | 3 | 4;

export interface CreationStagePayload {
  stage: CreationStageNumber;
  totalStages: 4;
  stageKey: "analyzing" | "planning" | "generating" | "qa_verifying";
  progressPercent: number;
  progressText: string;
}

export const CREATION_STAGES: Record<CreationStageNumber, CreationStagePayload> = {
  1: {
    stage: 1,
    totalStages: 4,
    stageKey: "analyzing",
    progressPercent: 18,
    progressText: "Étape 1/4 • Analyse du document & lecture visuelle...",
  },
  2: {
    stage: 2,
    totalStages: 4,
    stageKey: "planning",
    progressPercent: 40,
    progressText: "Étape 2/4 • Cartographie des notions clés...",
  },
  3: {
    stage: 3,
    totalStages: 4,
    stageKey: "generating",
    progressPercent: 68,
    progressText: "Étape 3/4 • Rédaction parallèle par Agent Delmas...",
  },
  4: {
    stage: 4,
    totalStages: 4,
    stageKey: "qa_verifying",
    progressPercent: 92,
    progressText: "Étape 4/4 • Contrôle qualité 20/20 & mise en forme...",
  },
};

const ensuredCreationRunsDbs = new WeakSet<object>();
const cachedAiContentsColsByDb = new WeakMap<object, Set<string>>();

export async function ensureAiGeneratedContentsSchema(db: any): Promise<Set<string>> {
  if (!db) return new Set();
  const cached = cachedAiContentsColsByDb.get(db as object);
  if (cached) return cached;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_generated_contents (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          file_id TEXT,
          conversation_id TEXT,
          tool_type TEXT NOT NULL,
          title TEXT NOT NULL,
          content_json TEXT NOT NULL,
          source_file_name TEXT,
          is_pinned INTEGER DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `)
      .run()
      .catch(() => {});
    await db
      .prepare("ALTER TABLE ai_generated_contents ADD COLUMN conversation_id TEXT")
      .run()
      .catch(() => {});
    const info = await db
      .prepare("PRAGMA table_info(ai_generated_contents)")
      .all()
      .catch(() => ({ results: [] }));
    const cols = new Set<string>(
      Array.isArray(info?.results) ? info.results.map((r: any) => String(r.name || "").trim()) : []
    );
    if (cols.size > 0) cachedAiContentsColsByDb.set(db as object, cols);
    return cols;
  } catch {
    return new Set();
  }
}

export async function upsertAiGeneratedContent(params: {
  db: any;
  id: string;
  userId: string;
  conversationId?: string | null;
  toolType: string;
  title: string;
  contentObj: any;
  sourceFileName?: string | null;
}): Promise<boolean> {
  const { db, id, userId, conversationId, toolType, title, contentObj, sourceFileName } = params;
  if (!db || !id || !userId) return false;
  const cols = await ensureAiGeneratedContentsSchema(db);
  const contentStr = typeof contentObj === "string" ? contentObj : JSON.stringify(contentObj);
  const nowIso = new Date().toISOString();

  // Construction dynamique 100 % compatible avec le schéma réel de `ai_generated_contents` en D1
  const colNames: string[] = ["id", "user_id"];
  const vals: any[] = [id, userId];

  const maybeAdd = (name: string, val: any) => {
    if (cols.size === 0 || cols.has(name)) {
      colNames.push(name);
      vals.push(val);
    }
  };

  maybeAdd("conversation_id", conversationId || null);
  maybeAdd("tool_type", toolType || "creation");
  maybeAdd("type", toolType || "creation");
  maybeAdd("title", title || "Création Studio");
  maybeAdd("content_json", contentStr);
  maybeAdd("content", contentStr);
  maybeAdd("source_file_name", sourceFileName || null);
  maybeAdd("is_pinned", 0);
  maybeAdd("created_at", nowIso);
  maybeAdd("updated_at", nowIso);

  const placeholders = colNames.map(() => "?").join(", ");
  const updateSet = colNames
    .filter((c) => c !== "id" && c !== "user_id" && c !== "created_at")
    .map((c) => `${c} = excluded.${c}`)
    .join(", ");

  try {
    await db
      .prepare(`
        INSERT INTO ai_generated_contents (${colNames.join(", ")})
        VALUES (${placeholders})
        ON CONFLICT(id) DO UPDATE SET ${updateSet}
        WHERE ai_generated_contents.user_id = excluded.user_id
      `)
      .bind(...vals)
      .run();
    if (contentObj && typeof contentObj === "object" && contentObj.status === "ready") {
      const approxBytes = new TextEncoder().encode(contentStr).length + 256;
      await db
        .prepare(
          "UPDATE user_storage_usage SET total_d1_database_bytes = MAX(1024, COALESCE(total_d1_database_bytes, 0) + ?), updated_at = CURRENT_TIMESTAMP WHERE user_id = ?"
        )
        .bind(approxBytes, userId)
        .run()
        .catch(() => {});
    }
    return true;
  } catch {
    // Non-bloquant (ex: contrainte FK sur un userId de test synthétique)
    return false;
  }
}

export async function ensureCreationRunsTable(db: any): Promise<void> {
  if (!db || ensuredCreationRunsDbs.has(db as object)) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_creation_runs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          tool_type TEXT NOT NULL,
          title TEXT DEFAULT '',
          pole TEXT DEFAULT 'pole1_evaluation',
          model_used TEXT DEFAULT '',
          fan_out_branches INTEGER DEFAULT 1,
          surgical_repairs_count INTEGER DEFAULT 0,
          surgical_repairs_json TEXT DEFAULT '[]',
          qa_score INTEGER DEFAULT 100,
          vision_cache_hit INTEGER DEFAULT 0,
          blueprint_cache_hit INTEGER DEFAULT 0,
          prompt_tokens INTEGER DEFAULT 0,
          completion_tokens INTEGER DEFAULT 0,
          total_tokens INTEGER DEFAULT 0,
          estimated_cost_usd REAL DEFAULT 0,
          credits_deducted REAL DEFAULT 0,
          latency_ms INTEGER DEFAULT 0,
          status TEXT DEFAULT 'ready',
          stage INTEGER DEFAULT 1,
          progress_percent INTEGER DEFAULT 18,
          stage_key TEXT DEFAULT 'analyzing',
          progress_text TEXT DEFAULT '',
          updated_at INTEGER DEFAULT 0,
          created_at INTEGER NOT NULL
        )
      `)
      .run();
    await db.prepare("ALTER TABLE ai_creation_runs ADD COLUMN stage INTEGER DEFAULT 1").run().catch(() => {});
    await db.prepare("ALTER TABLE ai_creation_runs ADD COLUMN progress_percent INTEGER DEFAULT 18").run().catch(() => {});
    await db.prepare("ALTER TABLE ai_creation_runs ADD COLUMN stage_key TEXT DEFAULT 'analyzing'").run().catch(() => {});
    await db.prepare("ALTER TABLE ai_creation_runs ADD COLUMN progress_text TEXT DEFAULT ''").run().catch(() => {});
    await db.prepare("ALTER TABLE ai_creation_runs ADD COLUMN updated_at INTEGER DEFAULT 0").run().catch(() => {});
    await db
      .prepare("CREATE INDEX IF NOT EXISTS idx_ai_creation_runs_created ON ai_creation_runs(created_at DESC)")
      .run()
      .catch(() => {});
    ensuredCreationRunsDbs.add(db as object);
  } catch {
    // Non-bloquant
  }
}

/**
 * Estime le coût réel USD Cloudflare Workers AI d'un appel d'après la grille officielle Option B.
 */
export function estimateWorkersAiCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number
): number {
  const meta = OPTION_B_MODEL_METADATA[modelId] || {
    inputPricePer1M: 0.25,
    outputPricePer1M: 0.75,
  };
  const cost =
    (Math.max(0, promptTokens) / 1_000_000) * meta.inputPricePer1M +
    (Math.max(0, completionTokens) / 1_000_000) * meta.outputPricePer1M;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/**
 * Met à jour l'étape en temps réel (1/4 -> 4/4) d'une création asynchrone dans `ai_generated_contents`.
 * Opération ultra-légère (< 5ms en D1), entièrement non-bloquante.
 */
export async function updateAsyncCreationStage(params: {
  db: any;
  creationId: string;
  userId?: string;
  conversationId?: string | null;
  toolType: string;
  title: string;
  sourceFileName?: string | null;
  stage: CreationStageNumber;
  customText?: string;
}): Promise<void> {
  const { db, creationId, userId, conversationId, toolType, title, sourceFileName, stage, customText } = params;
  if (!db || !creationId) return;
  const preset = CREATION_STAGES[stage];
  const progressText = customText || preset.progressText;
  const now = Date.now();
  const payload = {
    status: "generating",
    title,
    toolType,
    stage: preset.stage,
    totalStages: preset.totalStages,
    stageKey: preset.stageKey,
    progressPercent: preset.progressPercent,
    progressText,
    updatedAt: now,
  };
  try {
    // 1. Mise à jour garantie dans `ai_creation_runs` (aucune contrainte FK héritée, lecture instantanée via /api/ai/creation-status)
    await ensureCreationRunsTable(db);
    await db
      .prepare(`
        INSERT INTO ai_creation_runs (
          id, user_id, tool_type, title, status, stage, progress_percent, stage_key, progress_text, updated_at, created_at
        ) VALUES (?, ?, ?, ?, 'generating', ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = 'generating',
          stage = excluded.stage,
          progress_percent = excluded.progress_percent,
          stage_key = excluded.stage_key,
          progress_text = excluded.progress_text,
          updated_at = excluded.updated_at
        WHERE ai_creation_runs.user_id = excluded.user_id
      `)
      .bind(
        creationId,
        userId || "default-user",
        toolType || "creation",
        String(title || "").slice(0, 180),
        preset.stage,
        preset.progressPercent,
        preset.stageKey,
        progressText,
        now,
        now
      )
      .run()
      .catch(() => {});

    // 2. Miroir dans `ai_generated_contents` pour le polling existant de RightMenu.tsx / aiBackgroundManager.ts
    if (userId) {
      await upsertAiGeneratedContent({
        db,
        id: creationId,
        userId,
        conversationId,
        toolType,
        title,
        contentObj: payload,
        sourceFileName,
      });
    } else {
      await db
        .prepare(`
          UPDATE ai_generated_contents
          SET content_json = ?, updated_at = ?
          WHERE id = ?
        `)
        .bind(JSON.stringify(payload), new Date(now).toISOString(), creationId)
        .run()
        .catch(() => {});
    }
  } catch {
    // Non-bloquant
  }
}

/**
 * Enregistre la télémétrie complète d'une génération dans `ai_creation_runs` pour le pilotage ROI Admin.
 */
export async function recordAiCreationRun(params: {
  db: any;
  creationId: string;
  userId: string;
  toolType: string;
  title: string;
  pole: string;
  modelUsed: string;
  fanOutBranches: number;
  surgicalRepairs: string[];
  qaScore: number;
  visionCacheHit: boolean;
  blueprintCacheHit: boolean;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  creditsDeducted: number;
  latencyMs: number;
  status: "ready" | "failed" | "refunded" | "insufficient_credits";
  progressText?: string;
}): Promise<void> {
  const { db } = params;
  if (!db) return;
  try {
    await ensureCreationRunsTable(db);
    const estCost = estimateWorkersAiCostUsd(
      params.modelUsed,
      params.promptTokens,
      params.completionTokens
    );
    const runId = params.creationId || `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO ai_creation_runs (
          id, user_id, tool_type, title, pole, model_used,
          fan_out_branches, surgical_repairs_count, surgical_repairs_json,
          qa_score, vision_cache_hit, blueprint_cache_hit,
          prompt_tokens, completion_tokens, total_tokens,
          estimated_cost_usd, credits_deducted, latency_ms, status,
          stage, progress_percent, stage_key, progress_text, updated_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          pole = excluded.pole,
          model_used = excluded.model_used,
          fan_out_branches = excluded.fan_out_branches,
          surgical_repairs_count = excluded.surgical_repairs_count,
          surgical_repairs_json = excluded.surgical_repairs_json,
          qa_score = excluded.qa_score,
          vision_cache_hit = excluded.vision_cache_hit,
          blueprint_cache_hit = excluded.blueprint_cache_hit,
          prompt_tokens = excluded.prompt_tokens,
          completion_tokens = excluded.completion_tokens,
          total_tokens = excluded.total_tokens,
          estimated_cost_usd = excluded.estimated_cost_usd,
          credits_deducted = excluded.credits_deducted,
          latency_ms = excluded.latency_ms,
          status = excluded.status,
          stage = excluded.stage,
          progress_percent = excluded.progress_percent,
          stage_key = excluded.stage_key,
          progress_text = excluded.progress_text,
          updated_at = excluded.updated_at
        WHERE ai_creation_runs.user_id = excluded.user_id
      `)
      .bind(
        runId,
        params.userId || "default-user",
        params.toolType || "creation",
        String(params.title || "").slice(0, 180),
        params.pole || "pole1_evaluation",
        params.modelUsed || "",
        Math.max(1, Number(params.fanOutBranches || 1)),
        Array.isArray(params.surgicalRepairs) ? params.surgicalRepairs.length : 0,
        JSON.stringify(Array.isArray(params.surgicalRepairs) ? params.surgicalRepairs : []),
        Math.max(0, Math.min(100, Math.round(Number(params.qaScore ?? 100)))),
        params.visionCacheHit ? 1 : 0,
        params.blueprintCacheHit ? 1 : 0,
        Math.max(0, Math.round(Number(params.promptTokens || 0))),
        Math.max(0, Math.round(Number(params.completionTokens || 0))),
        Math.max(0, Math.round(Number(params.totalTokens || 0))),
        estCost,
        Number(params.creditsDeducted || 0),
        Math.max(0, Math.round(Number(params.latencyMs || 0))),
        params.status,
        4,
        params.status === "ready" ? 100 : 0,
        params.status === "ready" ? "done" : params.status === "insufficient_credits" ? "insufficient_credits" : "failed",
        params.progressText ||
          (params.status === "ready"
            ? "Création prête !"
            : params.status === "insufficient_credits"
              ? "Crédit IA insuffisant"
              : "Échec (crédits remboursés)"),
        Date.now(),
        Date.now()
      )
      .run();
  } catch {
    // Non-bloquant
  }
}

/**
 * Insère une notification persistante dans la table D1 `notifications` (cloche StudyCloud)
 * lorsqu'une création asynchrone est prête afin que l'étudiant soit informé même s'il a quitté le Studio.
 */
export async function insertCreationReadyNotification(params: {
  db: any;
  userId: string;
  creationId: string;
  title: string;
  toolType: string;
  docName?: string;
}): Promise<void> {
  const { db, userId, creationId, title, toolType, docName } = params;
  if (!db || !userId || userId === "default-user") return;
  try {
    const notifId = `notif_crea_${creationId}_${Date.now()}`;
    const notifTitle = `Création prête : ${String(title || "Support Studio").slice(0, 80)}`;
    const desc = docName
      ? `Agent Delmas a terminé votre module (${toolType}) basé sur « ${docName} ». Cliquez pour l'ouvrir dans le Studio de Créations.`
      : `Agent Delmas a terminé votre module (${toolType}). Il est prêt dans votre Studio de Créations.`;
    const nowIso = new Date().toISOString();

    try {
      await db
        .prepare(`
          INSERT INTO notifications (id, user_id, title, description, item_ref, type, category, meta_json, is_read, created_at)
          VALUES (?, ?, ?, ?, ?, 'success', 'ai_creation', ?, 0, ?)
        `)
        .bind(
          notifId,
          userId,
          notifTitle,
          desc,
          creationId,
          JSON.stringify({ creationId, toolType, title, docName: docName || undefined }),
          nowIso
        )
        .run();
    } catch {
      // Compatibilité avec schéma minimal sans colonnes category/meta_json
      await db
        .prepare(`
          INSERT INTO notifications (id, user_id, title, description, item_ref, type, is_read, created_at)
          VALUES (?, ?, ?, ?, ?, 'success', 0, ?)
        `)
        .bind(notifId, userId, notifTitle, desc, creationId, nowIso)
        .run()
        .catch(() => {});
    }
  } catch {
    // Non-bloquant
  }
}
