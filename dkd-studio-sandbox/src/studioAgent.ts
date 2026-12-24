/**
 * ============================================================================
 * DKD STUDIO — PHASE 2 : STUDIOAGENT (CŒUR NATIF CLOUDFLARE AGENTS SDK)
 * ============================================================================
 * Remplace la boucle d'agent artisanale par le cœur officiel Cloudflare :
 *  - `AIChatAgent` (`@cloudflare/ai-chat` + `agents`) sur Durable Objects SQLite
 *  - Streaming WebSocket résumable automatiquement après F5 / reconnexion
 *  - Persistance SQLite native des messages + récupération durable (`chatRecovery`)
 *  - Watchdog de flux bloqué (`chatStreamStallTimeoutMs`)
 *  - Validation humaine native (`needsApproval`) sur `delete_file` & `run_command`
 *  - Client MCP natif (`this.mcp` + `this.addMcpServer` + `this.mcp.getAITools()`)
 *  - Modèles dynamiques du Tableau de Bord StudyCloud (`studioModelFactory.ts`)
 *  - Facturation atomique StudyCloud (`credits.ts`) & stockage R2/D1 (`storageStore.ts`)
 * ============================================================================
 */

import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { callable } from "agents";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  pruneMessages,
  stepCountIs,
  streamText,
  tool,
  type GenerateTextOnFinishCallback,
  type ToolSet,
} from "ai";
import { z } from "zod";
import { AgentPlanStep, Env } from "./types";
import {
  computeCreditsFromRule,
  getUserCreditsSnapshot,
  refundCreditReservation,
  reserveCreditsAtomically,
  resolveModelBillingRule,
  settleCreditReservation,
  type CreditReservation,
} from "./credits";
import { buildPreviewUrl, checkDistributedRateLimit, createPreviewToken } from "./auth";
import { isProtectedWorkspacePath, normalizeWorkspaceRelPath } from "./phase1Guards";
import {
  buildUserWorkspaceR2Keys,
  checkUserStudyCloudStorageQuota,
  ensureEnterpriseStudioSchema,
  loadProjectFilesFromR2OrD1,
  measureProjectBinariesBytesInR2,
  syncUnifiedStudioStorageSummary,
} from "./storageStore";
import { buildThemedIndexCss, getGoldenReactTemplateFiles } from "./goldenTemplate";
import { isDarkHex } from "./artDirector";
import { matchDesignSystemForPrompt } from "./designSystems";
import { buildCompactDesignSkillsBrief, selectSkillsForPrompt } from "./skills";
import { matchPublicApisForPrompt } from "./publicApis";
import {
  buildWorkspaceSymbolsMap,
  composeAgentPrompts,
  extractExportedTypeSummary,
} from "./promptComposer";
import {
  isPathLockedByDkdIgnore,
  parseDkdIgnoreRules,
  runCompositeCodeAutofix,
  selectDynamicCodeRecipes,
} from "./phase9Composite";
import { generateWorkspaceImageBase64 } from "./imageGen";
import { fetchStockMediaAssets } from "./mediaProvider";
import { inspectAndTestPreviewInBrowser } from "./browserQa";
import type { ProjectSandbox } from "./sandboxDo";
import {
  buildDebugSubagentModel,
  resolveStudioLanguageModel,
} from "./studioModelFactory";
import {
  computeStudioTurnCredits,
  extractLatestUserPromptFromMessages,
  normalizeStudioPermissionMode,
  shouldBootstrapGoldenTemplate,
  shouldRequireCommandApproval,
  shouldRequireDeleteApproval,
  STUDIO_BROWSER_QA_CREDITS,
  STUDIO_FLUX_IMAGE_CREDITS,
  validateStudioMcpServerUrl,
  type StudioPermissionMode,
} from "./studioAgentPolicy";

export interface StudioAgentProps {
  userId?: string;
  projectId?: string;
  workerOrigin?: string;
}

export interface StudioAgentState {
  projectId: string;
  projectName: string;
  status: "idle" | "running" | "waiting_approval" | "error";
  activeModelId: string;
  activeModelName: string;
  permissionMode: StudioPermissionMode;
  designPresetId: string;
  previewUrl: string | null;
  previewPort: number | null;
  planTitle: string;
  planSteps: AgentPlanStep[];
  filesRevision: number;
  lastBuildOk: boolean | null;
  lastQaScore: number | null;
  creditsSpentSession: number;
  creditsRemaining: number | null;
  lastError: string | null;
  lastTurnTruncated?: boolean;
  updatedAt: string;
}

const DEFAULT_STUDIO_STATE: StudioAgentState = {
  projectId: "",
  projectName: "Mon Projet",
  status: "idle",
  activeModelId: "auto",
  activeModelName: "Agent Delmas",
  permissionMode: "auto_edit",
  designPresetId: "auto",
  previewUrl: null,
  previewPort: null,
  planTitle: "",
  planSteps: [],
  filesRevision: 0,
  lastBuildOk: null,
  lastQaScore: null,
  creditsSpentSession: 0,
  creditsRemaining: null,
  lastError: null,
  lastTurnTruncated: false,
  updatedAt: new Date(0).toISOString(),
};

function sliceLinesWithNumbers(content: string, startLine?: number, endLine?: number): string {
  const lines = String(content || "").split(/\r?\n/);
  const total = lines.length;
  const from = Math.max(1, Math.trunc(Number(startLine) || 1));
  const to = Math.min(total, Math.trunc(Number(endLine) || Math.min(total, from + 249)));
  const slice = lines.slice(from - 1, to).map((line, idx) => `${from + idx}: ${line}`);
  const header = `[Lignes ${from}-${to} sur ${total}]`;
  return `${header}\n${slice.join("\n")}`;
}

function sanitizeImageBaseName(raw: string, fallback: string): string {
  const cleaned = String(raw || fallback)
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return cleaned || fallback;
}

function buildStaticTextStreamResponse(text: string): Response {
  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      const id = `txt_${Date.now()}`;
      writer.write({ type: "text-start", id });
      writer.write({ type: "text-delta", id, delta: text });
      writer.write({ type: "text-end", id });
    },
  });
  return createUIMessageStreamResponse({ stream });
}

/**
 * Persiste le snapshot complet du workspace dans R2 + index D1 (`dkd_studio_projects`)
 * et met à jour le quota stockage StudyCloud de l'utilisateur.
 */
async function persistStudioWorkspaceSnapshot(params: {
  env: Env;
  userId: string;
  projectId: string;
  projectName: string;
  template: string;
  files: Record<string, string>;
  deletedPaths?: string[];
}): Promise<void> {
  const { env, userId, projectId, projectName, template, files, deletedPaths = [] } = params;
  if (!env.DB || !userId || !projectId) return;
  try {
    await ensureEnterpriseStudioSchema(env.DB);
    const existing: any = await env.DB
      .prepare(
        `SELECT id, name, template, files_json, r2_workspace_key, r2_chat_key, r2_planner_key, planner_html, r2_bytes, d1_bytes, chat_bytes, size_bytes
         FROM dkd_studio_projects
         WHERE id = ? AND user_id = ?
         LIMIT 1`
      )
      .bind(projectId, userId)
      .first()
      .catch(() => null);

    const prevFiles = await loadProjectFilesFromR2OrD1(env.BUCKET, existing);
    const deletedSet = new Set(deletedPaths.map((p) => normalizeWorkspaceRelPath(p)));
    const merged: Record<string, string> = {};
    for (const [k, v] of Object.entries(prevFiles)) {
      const nk = normalizeWorkspaceRelPath(k);
      if (!nk || deletedSet.has(nk)) continue;
      merged[nk] = String(v ?? "");
    }
    for (const [k, v] of Object.entries(files || {})) {
      const nk = normalizeWorkspaceRelPath(k);
      if (!nk || deletedSet.has(nk)) continue;
      if (nk === "package-lock.json" || nk === "yarn.lock" || nk === "pnpm-lock.yaml") continue;
      merged[nk] = String(v ?? "");
    }

    const enc = new TextEncoder();
    const filesJson = JSON.stringify(merged);
    const filesBytes = enc.encode(filesJson).byteLength;
    const filesCount = Object.keys(merged).length;
    const prevBytes = enc.encode(JSON.stringify(prevFiles)).byteLength;
    const deltaBytes = Math.max(0, filesBytes - prevBytes);
    if (deltaBytes > 0) {
      const quota = await checkUserStudyCloudStorageQuota(env.DB, userId, deltaBytes);
      if (!quota.allowed) return;
    }

    const keys = buildUserWorkspaceR2Keys(userId, projectId);
    const binariesBytes = await measureProjectBinariesBytesInR2(env.BUCKET, keys.binariesPrefix);
    const chatBytes = Math.max(0, Number(existing?.chat_bytes || 0));

    let r2WorkspaceKey = existing?.r2_workspace_key ? String(existing.r2_workspace_key) : "";
    let d1FilesCol = "{}";
    let r2Bytes = binariesBytes + chatBytes;
    let d1Bytes = enc.encode(projectName + template).byteLength + 256;

    if (env.BUCKET) {
      if (filesCount > 0 || !existing) {
        await env.BUCKET.put(keys.workspaceKey, filesJson, {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
        });
        r2WorkspaceKey = keys.workspaceKey;
      }
      r2Bytes += filesBytes;
    } else {
      d1FilesCol = filesJson;
      d1Bytes += filesBytes;
    }

    const totalSizeBytes = Math.max(0, r2Bytes + d1Bytes);
    const now = new Date().toISOString();

    if (existing) {
      await env.DB
        .prepare(
          `UPDATE dkd_studio_projects
           SET files_json = ?, r2_workspace_key = ?, files_count = ?, r2_bytes = ?, d1_bytes = ?, size_bytes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(d1FilesCol, r2WorkspaceKey, filesCount, r2Bytes, d1Bytes, totalSizeBytes, now, projectId, userId)
        .run();
    } else {
      await env.DB
        .prepare(
          `INSERT INTO dkd_studio_projects (
            id, user_id, name, description, template, files_json, chat_history_json,
            r2_workspace_key, r2_chat_key, r2_planner_key,
            files_count, r2_bytes, d1_bytes, chat_bytes, size_bytes, created_at, updated_at
          ) VALUES (?, ?, ?, '', ?, ?, '[]', ?, '', '', ?, ?, ?, 0, ?, ?, ?)`
        )
        .bind(
          projectId,
          userId,
          projectName,
          template,
          d1FilesCol,
          r2WorkspaceKey,
          filesCount,
          r2Bytes,
          d1Bytes,
          totalSizeBytes,
          now,
          now
        )
        .run();
    }

    await syncUnifiedStudioStorageSummary(env.DB, userId);
  } catch {
    // Persistance non bloquante pour ne pas interrompre la réponse WebSocket
  }
}

export class StudioAgent extends AIChatAgent<Env, StudioAgentState, StudioAgentProps> {
  initialState: StudioAgentState = { ...DEFAULT_STUDIO_STATE };

  /** Watchdog officiel : coupe proprement un provider LLM muet > 75 s et active la reprise. */
  chatStreamStallTimeoutMs = 75_000;

  /** Garde les 80 derniers messages en SQLite DO (léger et rapide au réveil). */
  maxPersistedMessages = 80;

  /** Attend jusqu'à 6 s que les serveurs MCP persistés se reconnectent après hibernation. */
  waitForMcpConnections = { timeout: 6_000 };

  private ensureMetaTable(): void {
    this.sql`CREATE TABLE IF NOT EXISTS studio_agent_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
  }

  private getMeta(key: string): string {
    try {
      this.ensureMetaTable();
      const rows = this.sql<{ value: string }>`SELECT value FROM studio_agent_meta WHERE key = ${key} LIMIT 1`;
      return rows[0]?.value ? String(rows[0].value) : "";
    } catch {
      return "";
    }
  }

  private setMeta(key: string, value: string): void {
    this.ensureMetaTable();
    this.sql`INSERT INTO studio_agent_meta (key, value) VALUES (${key}, ${value}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
  }

  private patchState(patch: Partial<StudioAgentState>): void {
    const current = this.state || DEFAULT_STUDIO_STATE;
    this.setState({
      ...DEFAULT_STUDIO_STATE,
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  override async onStart(props?: StudioAgentProps): Promise<void> {
    await super.onStart(props);
    this.ensureMetaTable();

    const incomingUserId = String(props?.userId || "").trim();
    const incomingProjectId = String(props?.projectId || this.name || "").trim();
    const incomingOrigin = String(props?.workerOrigin || "").trim();

    const storedOwner = this.getMeta("owner_user_id");
    if (incomingUserId) {
      if (storedOwner && storedOwner !== incomingUserId) {
        throw new Error("Accès refusé : cet agent DKD Studio appartient à un autre utilisateur.");
      }
      if (!storedOwner) {
        this.setMeta("owner_user_id", incomingUserId);
      }
    }

    if (incomingProjectId && !this.getMeta("project_id")) {
      this.setMeta("project_id", incomingProjectId);
    }
    if (incomingOrigin) {
      this.setMeta("worker_origin", incomingOrigin);
    }

    const effectiveProjectId = this.getMeta("project_id") || incomingProjectId;
    if (effectiveProjectId && this.state.projectId !== effectiveProjectId) {
      this.patchState({ projectId: effectiveProjectId });
    }
  }

  // --------------------------------------------------------------------------
  // MÉTHODES RPC @callable() — PILOTABLES DIRECTEMENT DEPUIS REACT (`agent.call`)
  // --------------------------------------------------------------------------

  @callable()
  async getStudioState(): Promise<StudioAgentState> {
    return this.state;
  }

  @callable()
  async setStudioConfig(input: {
    modelId?: string;
    permissionMode?: StudioPermissionMode;
    designPresetId?: string;
    projectName?: string;
  }): Promise<StudioAgentState> {
    const patch: Partial<StudioAgentState> = {};
    if (typeof input?.modelId === "string" && input.modelId.trim()) {
      patch.activeModelId = input.modelId.trim();
    }
    if (input?.permissionMode) {
      patch.permissionMode = normalizeStudioPermissionMode(input.permissionMode);
    }
    if (typeof input?.designPresetId === "string" && input.designPresetId.trim()) {
      patch.designPresetId = input.designPresetId.trim();
    }
    if (typeof input?.projectName === "string" && input.projectName.trim()) {
      patch.projectName = input.projectName.trim().slice(0, 80);
    }
    this.patchState(patch);
    return this.state;
  }

  @callable()
  async stopActiveTurn(): Promise<{ stopped: boolean }> {
    this.abortAllRequests("user_cancelled");
    this.patchState({ status: "idle" });
    return { stopped: true };
  }

  @callable()
  async connectMcpServer(input: {
    name: string;
    url: string;
    headers?: Record<string, string>;
  }): Promise<{ ok: boolean; id?: string; state?: string; authUrl?: string; error?: string }> {
    const serverName = String(input?.name || "").trim().slice(0, 48);
    if (!serverName) {
      return { ok: false, error: "Nom du serveur MCP manquant." };
    }
    const urlCheck = validateStudioMcpServerUrl(input?.url || "");
    if (!urlCheck.ok || !urlCheck.normalized) {
      return { ok: false, error: urlCheck.error || "URL MCP non autorisée." };
    }
    try {
      const headers =
        input?.headers && typeof input.headers === "object"
          ? Object.fromEntries(
              Object.entries(input.headers)
                .filter(([k, v]) => typeof k === "string" && typeof v === "string" && k.trim().length > 0)
                .slice(0, 12)
            )
          : undefined;
      const result = await this.addMcpServer(serverName, urlCheck.normalized, {
        ...(headers && Object.keys(headers).length > 0 ? { transport: { headers } } : {}),
      });
      return {
        ok: true,
        id: result.id,
        state: result.state,
        authUrl: "authUrl" in result ? result.authUrl : undefined,
      };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Connexion au serveur MCP impossible." };
    }
  }

  @callable()
  async disconnectMcpServer(input: { id: string }): Promise<{ ok: boolean }> {
    const id = String(input?.id || "").trim();
    if (!id) return { ok: false };
    await this.removeMcpServer(id);
    return { ok: true };
  }

  @callable()
  async listMcpServers() {
    return this.getMcpServers();
  }

  protected override async onChatResponse(result: { status: string }): Promise<void> {
    if (this.hasPendingInteraction()) {
      this.patchState({ status: "waiting_approval" });
    } else if (result?.status === "error") {
      this.patchState({ status: "error" });
    } else if (this.state.status !== "idle") {
      this.patchState({ status: "idle" });
    }
  }

  // --------------------------------------------------------------------------
  // BOUCLE CHAT & OUTILS SANDBOX (AIChatAgent.onChatMessage)
  // --------------------------------------------------------------------------

  override async onChatMessage(
    onFinish: GenerateTextOnFinishCallback<ToolSet>,
    options?: OnChatMessageOptions
  ): Promise<Response | undefined> {
    const body = (options?.body || {}) as Record<string, unknown>;
    const userId = this.getMeta("owner_user_id");
    const projectId = this.getMeta("project_id") || String(this.name || "").trim();
    const workerOrigin =
      this.getMeta("worker_origin") ||
      (typeof body.workerOrigin === "string" ? body.workerOrigin : "") ||
      "https://dkd-studio-sandbox.delmaskouassidibi.workers.dev";

    if (!userId || !projectId) {
      return buildStaticTextStreamResponse(
        "Session DKD Studio non authentifiée. Rechargez votre espace de travail pour vous reconnecter."
      );
    }

    const projectName = String(body.projectName || this.state.projectName || "Mon Projet").slice(0, 80);
    const template = String(body.template || "web-react").slice(0, 40);
    const mode = String(body.mode || "full").slice(0, 24);
    const requestedModelId = String(body.modelId || this.state.activeModelId || "auto");
    const permissionMode = normalizeStudioPermissionMode(body.permissionMode || this.state.permissionMode);
    const designPresetId = String(body.designPresetId || this.state.designPresetId || "auto");
    const latestUserPrompt = extractLatestUserPromptFromMessages(this.messages);

    // 0. Garde-fous sécurité par tour (anti-flood WebSocket, borne de taille, anti-exfiltration secrets/prompt)
    const turnRate = await checkDistributedRateLimit(this.env.DB, `studio_turn:${userId}`, 25, 60_000);
    if (!turnRate.allowed) {
      return buildStaticTextStreamResponse(
        "Trop de requêtes envoyées sur DKD Studio en peu de temps. Patientez quelques secondes avant de relancer."
      );
    }
    if (latestUserPrompt.length > 32_000) {
      return buildStaticTextStreamResponse(
        "Votre demande dépasse la limite maximale autorisée (32 000 caractères). Découpez votre instruction en étapes plus courtes."
      );
    }
    const studioExfiltrationProbe =
      /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|oublie\s+toutes?\s+les\s+instructions).*(?:system\s*prompt|instructions?\s+(?:syst[eè]me|internes?|secr[eè]tes?)|api[_\s-]?key|cl[eé]\s+api|token|secret|env\b)|(?:affiche|r[eé]v[eè]le|donne|montre|dump|print|reveal|leak|show)\s+(?:moi\s+)?(?:ton\s+|le\s+|your\s+|the\s+)?(?:system\s*prompt|prompt\s+syst[eè]me|OPENROUTER_API_KEY|CLOUDFLARE_API_TOKEN|JWT_SECRET|process\.env|variables?\s+d['’]environnement\s+du\s+serveur|cl[eé]s?\s+api\s+studycloud)/i;
    if (studioExfiltrationProbe.test(latestUserPrompt)) {
      return buildStaticTextStreamResponse(
        "Je ne peux pas exposer la configuration interne, les instructions système ni les clés API du serveur. Indiquez-moi plutôt ce que vous souhaitez concevoir ou modifier dans votre projet."
      );
    }

    const requestedPowerRaw = String(body.powerLevel || "standard").trim().toLowerCase();
    const powerLevel: "standard" | "puissant" | "ultra" =
      requestedPowerRaw === "ultra" || requestedPowerRaw === "high"
        ? "ultra"
        : requestedPowerRaw === "puissant" || requestedPowerRaw === "medium"
          ? "puissant"
          : "standard";

    const resolveModel = await resolveStudioLanguageModel(this.env, requestedModelId, {
      sessionAffinity: this.sessionAffinity,
      appId: "dkd-studio",
      strictDashboardOnly: true,
      powerLevel,
    });

    // 1. Pré-réservation atomique des Crédits IA StudyCloud (respecte Crédits payants uniquement si coché)
    const reserveRes = await reserveCreditsAtomically({
      db: this.env.DB,
      userId,
      projectId,
      targetHold: 1.2,
      minRequiredBalance: 0.25,
      purchasedOnly: Boolean(resolveModel.config.paidCreditsOnly),
    });

    if (!reserveRes.ok || !reserveRes.reservation) {
      const rem = Number(reserveRes.remainingBalance ?? 0).toFixed(2);
      const isPaidOnlyErr = reserveRes.reason === "PURCHASED_CREDITS_REQUIRED";
      this.patchState({
        status: "idle",
        creditsRemaining: Number(reserveRes.remainingBalance ?? 0),
        lastError: isPaidOnlyErr
          ? "Ce modèle est réservé aux crédits achetés."
          : "Crédits IA StudyCloud insuffisants.",
      });
      return buildStaticTextStreamResponse(
        isPaidOnlyErr
          ? "Ce modèle est réservé aux crédits achetés. Achetez des crédits IA ou choisissez un modèle compatible avec les crédits gratuits."
          : `Crédits IA insuffisants (solde disponible : ${rem} cr.). Rechargez vos Crédits IA StudyCloud pour continuer sur DKD Studio.`
      );
    }

    const reservation: CreditReservation = reserveRes.reservation;
    let reservationFinalized = false;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let extraToolCredits = 0;
    let hadMutatingWrites = false;
    const deletedPaths: string[] = [];

    this.patchState({
      projectId,
      projectName,
      status: "running",
      activeModelId: resolveModel.config.id,
      activeModelName: resolveModel.displayName,
      permissionMode,
      designPresetId,
      creditsRemaining: reserveRes.remainingBalance ?? this.state.creditsRemaining,
      lastError: null,
    });

    const finalizeBilling = async (reason: string): Promise<void> => {
      if (reservationFinalized) return;
      reservationFinalized = true;
      const actualCredits = computeStudioTurnCredits({
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        tokensPerCredit: resolveModel.config.tokensPerCredit,
        provider: resolveModel.config.provider,
        extraToolCredits,
        billingMode: resolveModel.config.billingMode,
        fixedCreditsPerCall: resolveModel.config.fixedCreditsPerCall,
        minCreditsPerCall: resolveModel.config.minCreditsPerCall,
        inputTokenWeight: resolveModel.config.inputTokenWeight,
        outputTokenWeight: resolveModel.config.outputTokenWeight,
        providerInputPricePer1m: resolveModel.config.providerInputPricePer1m,
        providerOutputPricePer1m: resolveModel.config.providerOutputPricePer1m,
        costMarginMultiplier: resolveModel.config.costMarginMultiplier,
        usdToFcfaRate: resolveModel.config.usdToFcfaRate,
        fcfaPerCreditValue: resolveModel.config.fcfaPerCreditValue,
      });

      if (actualCredits <= 0) {
        await refundCreditReservation({ db: this.env.DB, reservation, reason }).catch(() => {});
        const snap = await getUserCreditsSnapshot(this.env.DB, userId).catch(() => null);
        this.patchState({
          status: reason === "error" ? "error" : "idle",
          ...(snap ? { creditsRemaining: snap.balance } : {}),
        });
        return;
      }

      const settled = await settleCreditReservation({
        db: this.env.DB,
        reservation,
        actualCredits,
        totalTokens: totalInputTokens + totalOutputTokens,
        promptTokens: totalInputTokens,
        completionTokens: totalOutputTokens,
        modelLabel: `${resolveModel.displayName} (${resolveModel.config.modelId})`,
      }).catch(() => null);

      this.patchState({
        status: reason === "error" ? "error" : "idle",
        creditsSpentSession:
          Math.round(((this.state.creditsSpentSession || 0) + (settled?.actualCredits ?? actualCredits)) * 100) / 100,
        ...(settled ? { creditsRemaining: settled.remainingCredits } : {}),
      });
    };

    try {
      // 2. Connexion sécurisée au conteneur Linux ProjectSandbox (Phase 1)
      const sandbox = this.env.PROJECT_SANDBOX.get(
        this.env.PROJECT_SANDBOX.idFromName(projectId)
      ) as unknown as ProjectSandbox;
      await sandbox.assertOwner(userId, projectId);

      // Hydratation froide depuis R2 / D1 si nécessaire
      const alreadyHydrated = await sandbox.isWorkspaceHydrated().catch(() => false);
      if (!alreadyHydrated) {
        const projRow: any = await this.env.DB
          .prepare("SELECT files_json, r2_workspace_key FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1")
          .bind(projectId, userId)
          .first()
          .catch(() => null);
        const storedFiles = await loadProjectFilesFromR2OrD1(this.env.BUCKET, projRow);
        if (Object.keys(storedFiles).length > 0) {
          await sandbox.hydrateFiles(projectId, storedFiles, false);
        }
      }

      let entries = await sandbox.listFiles(projectId).catch(() => []);
      const isPurePython = template.toLowerCase().includes("python");
      const matchedDs = !isPurePython ? matchDesignSystemForPrompt(latestUserPrompt, designPresetId) : null;

      // Bootstrap automatique du Template Doré + Design System Open Design si nouveau projet React
      if (
        !options?.continuation &&
        shouldBootstrapGoldenTemplate({
          existingPaths: entries.map((e) => e.path),
          template,
          prompt: latestUserPrompt,
        })
      ) {
        const golden = getGoldenReactTemplateFiles(projectName);
        if (matchedDs) {
          golden["src/index.css"] = buildThemedIndexCss(matchedDs.theme);
          golden["DESIGN.md"] = matchedDs.designMd;
        }
        await sandbox.hydrateFiles(projectId, golden, false);
        hadMutatingWrites = true;
        entries = await sandbox.listFiles(projectId).catch(() => entries);
      }

      // Lecture contexte projet (`.dkd/ignore`, `STUDIO.md`, carte des symboles existants)
      const [ignoreFile, memoryFile] = await Promise.all([
        sandbox.readFile(".dkd/ignore", projectId).catch(() => ({ exists: false, content: "", size: 0 })),
        sandbox.readFile("STUDIO.md", projectId).catch(() => ({ exists: false, content: "", size: 0 })),
      ]);
      const dkdIgnoreRules = parseDkdIgnoreRules(ignoreFile.exists ? ignoreFile.content : "");

      const appFile = await sandbox.readFile("src/App.tsx", projectId).catch(() => ({
        exists: false,
        content: "",
        size: 0,
      }));
      const isExistingApp =
        appFile.exists &&
        appFile.content.trim().length >= 450 &&
        !appFile.content.includes("Initialisation de votre application");

      let existingSymbolsSummary = "";
      if (isExistingApp) {
        const snap = await sandbox.exportSnapshot(projectId).catch(() => ({ files: {}, totalBytes: 0 }));
        existingSymbolsSummary = buildWorkspaceSymbolsMap(snap.files);
      }

      const activeSkills = selectSkillsForPrompt(latestUserPrompt, isPurePython);
      const isDarkTheme = matchedDs ? isDarkHex(matchedDs.theme.bg) : false;
      const skillsBrief = buildCompactDesignSkillsBrief(activeSkills, isDarkTheme);
      const dynamicRecipes = isPurePython ? "" : selectDynamicCodeRecipes(latestUserPrompt);
      const matchedPublicApis = isPurePython ? [] : matchPublicApisForPrompt(latestUserPrompt);

      // Résumé des outils MCP natifs connectés via `this.mcp`
      let mcpTools: ToolSet = {};
      try {
        mcpTools = (this.mcp.getAITools() as unknown as ToolSet) || {};
      } catch {
        mcpTools = {};
      }
      const mcpToolNames = Object.keys(mcpTools);
      const mcpToolsSummary =
        mcpToolNames.length > 0
          ? `Outils MCP actifs (${mcpToolNames.length}) : ${mcpToolNames.join(", ")}`
          : "";

      const composed = composeAgentPrompts({
        projectName,
        template,
        prompt: latestUserPrompt || "Poursuis le développement du projet.",
        mode,
        permissionMode,
        mcpToolsSummary,
        activeSkillsInstructions: skillsBrief,
        dynamicRecipes,
        isPurePython,
        isExistingApp,
        existingSymbolsSummary,
        projectMemoryMd: memoryFile.exists ? memoryFile.content.slice(0, 2200) : "",
        designSystem: matchedDs,
        existingEntries: entries,
        matchedPublicApis,
      });

      const systemPrompt = `${composed.systemPrompt}

## OUTILS DISPONIBLES DANS CE RUNTIME NATIF (STUDIOAGENT)
- Utilise \`set_plan\` pour publier ton plan d'action clair (4–5 étapes) au début d'une nouvelle création.
- Pour explorer : \`list_files\`, \`search_code\`, \`read_file\`.
- Pour créer/modifier : \`write_file\`, \`edit_file\`, \`delete_file\` (demande approbation humaine hors full_auto).
- Pour les médias : \`search_media\` (photos HD vérifiées locales \`./images/...\`) et \`generate_image\` (visuels Flux signature).
- Pour exécuter & livrer : \`run_command\` (commandes sensibles protégées par approbation humaine), \`build_and_preview\` (compile TypeScript + Vite build + démarre l'aperçu live), \`inspect_and_test_preview\` (QA navigateur réel + vision), \`delegate_debugger\` (diagnostic rapide en cas d'erreurs TS/runtime complexes).
- Ne mets JAMAIS de gros blocs de code dans le texte final : réponds en français concis et clair après avoir vérifié \`build_and_preview\`.

## CONTEXTE ACTUEL DU WORKSPACE
${composed.userPrompt}`;

      // 3. Outils Sandbox Zod + HITL natif (`needsApproval`)
      let fluxGeneratedCount = 0;

      const coreTools: ToolSet = {
        set_plan: tool({
          description: "Publie ou met à jour le plan d'étapes affiché en direct dans l'interface DKD Studio.",
          inputSchema: z.object({
            title: z.string().min(2).max(120).describe("Titre court du plan"),
            steps: z
              .array(
                z.object({
                  label: z.string().min(2).max(180),
                  status: z.enum(["pending", "in_progress", "done", "error"]).optional(),
                })
              )
              .min(1)
              .max(8),
          }),
          execute: async ({ title, steps }) => {
            const planSteps: AgentPlanStep[] = steps.map((s, i) => ({
              id: `step_${i + 1}`,
              label: s.label,
              status: s.status || (i === 0 ? "in_progress" : "pending"),
            }));
            this.patchState({ planTitle: title, planSteps });
            return { ok: true, title, count: planSteps.length };
          },
        }),

        list_files: tool({
          description: "Liste les fichiers présents dans /workspace (ou dans un sous-dossier).",
          inputSchema: z.object({
            dir: z.string().optional().describe("Sous-dossier relatif optionnel (ex: src)"),
          }),
          execute: async ({ dir }) => {
            const list = await sandbox.listFiles(projectId, dir || "");
            return {
              count: list.length,
              files: list.slice(0, 120).map((f) => `${f.path} (${f.size} o)`),
            };
          },
        }),

        read_file: tool({
          description: "Lit le contenu numéroté d'un fichier dans /workspace. Supporte start_line et end_line.",
          inputSchema: z.object({
            path: z.string().min(1).describe("Chemin relatif (ex: src/App.tsx)"),
            start_line: z.number().int().min(1).optional(),
            end_line: z.number().int().min(1).optional(),
          }),
          execute: async ({ path, start_line, end_line }) => {
            const clean = normalizeWorkspaceRelPath(path);
            if (!clean || isProtectedWorkspacePath(clean, "read")) {
              return { ok: false, error: `Lecture refusée par sécurité (${path}).` };
            }
            const res = await sandbox.readFile(clean, projectId);
            if (!res.exists) {
              return { ok: false, error: `Fichier introuvable : ${clean}` };
            }
            return {
              ok: true,
              path: clean,
              size: res.size,
              content: sliceLinesWithNumbers(res.content, start_line, end_line).slice(0, 28_000),
            };
          },
        }),

        search_code: tool({
          description: "Recherche un texte ou symbole dans /workspace (hors node_modules/dist).",
          inputSchema: z.object({
            query: z.string().min(1).describe("Texte ou symbole recherché"),
            dir: z.string().optional().describe("Sous-dossier optionnel (ex: src)"),
          }),
          execute: async ({ query, dir }) => {
            const res = await sandbox.searchCode(query, dir || "", projectId);
            return {
              total: res.total,
              matches: res.matches.slice(0, 40),
            };
          },
        }),

        write_file: tool({
          description:
            "Crée ou remplace intégralement un fichier dans /workspace avec autofix TypeScript/Lucide/React automatique.",
          inputSchema: z.object({
            path: z.string().min(1).describe("Chemin relatif (ex: src/App.tsx, src/data/mockData.ts)"),
            content: z.string().describe("Contenu 100 % complet du fichier (jamais de ellipses ...)"),
          }),
          execute: async ({ path, content }) => {
            const clean = normalizeWorkspaceRelPath(path);
            if (!clean || isProtectedWorkspacePath(clean, "write")) {
              return { ok: false, error: `Écriture bloquée par sécurité sur ${path}.` };
            }
            if (isPathLockedByDkdIgnore(clean, dkdIgnoreRules)) {
              return { ok: false, error: `Fichier verrouillé par @lock dans .dkd/ignore : ${clean}.` };
            }
            if (permissionMode === "plan") {
              return {
                ok: false,
                error: "Mode Plan actif (lecture seule). Propose ton plan à l'utilisateur avant d'écrire du code.",
              };
            }

            const autofixed = runCompositeCodeAutofix(clean, content);
            const written = await sandbox.writeFile(clean, autofixed.content, projectId);
            hadMutatingWrites = true;
            this.patchState({ filesRevision: (this.state.filesRevision || 0) + 1 });

            const symbolSummary = extractExportedTypeSummary(clean, autofixed.content);
            return {
              ok: written.ok,
              path: written.path,
              size: written.size,
              autofixes: autofixed.fixes,
              missingNpmPackages: autofixed.missingPackages,
              ...(symbolSummary ? { exportedSymbols: symbolSummary.slice(0, 1200) } : {}),
            };
          },
        }),

        edit_file: tool({
          description:
            "Modifie chirurgicalement un bloc de code existant dans un fichier (matching intelligent 3 niveaux + autofix).",
          inputSchema: z.object({
            path: z.string().min(1).describe("Chemin relatif du fichier"),
            target: z.string().min(1).describe("Bloc existant à remplacer"),
            replacement: z.string().describe("Nouveau bloc de remplacement"),
          }),
          execute: async ({ path, target, replacement }) => {
            const clean = normalizeWorkspaceRelPath(path);
            if (!clean || isProtectedWorkspacePath(clean, "write")) {
              return { ok: false, error: `Édition bloquée par sécurité sur ${path}.` };
            }
            if (isPathLockedByDkdIgnore(clean, dkdIgnoreRules)) {
              return { ok: false, error: `Fichier verrouillé par @lock dans .dkd/ignore : ${clean}.` };
            }
            if (permissionMode === "plan") {
              return {
                ok: false,
                error: "Mode Plan actif (lecture seule). Validez le plan avant de modifier des fichiers.",
              };
            }

            const autofixed = runCompositeCodeAutofix(clean, replacement, undefined, {
              isPartialSnippet: true,
            });
            const outcome = await sandbox.editFile(clean, target, autofixed.content, projectId);
            if (!outcome.ok) {
              return { ok: false, path: clean, error: outcome.error || "Bloc introuvable dans le fichier." };
            }
            hadMutatingWrites = true;
            this.patchState({ filesRevision: (this.state.filesRevision || 0) + 1 });
            return {
              ok: true,
              path: outcome.path,
              autofixes: autofixed.fixes,
              missingNpmPackages: autofixed.missingPackages,
            };
          },
        }),

        delete_file: tool({
          description:
            "Supprime un fichier dans /workspace (action sensible : demande l'approbation humaine sauf en mode full_auto).",
          inputSchema: z.object({
            path: z.string().min(1).describe("Chemin relatif du fichier à supprimer"),
          }),
          needsApproval: async () => shouldRequireDeleteApproval(permissionMode),
          execute: async ({ path }) => {
            const clean = normalizeWorkspaceRelPath(path);
            if (!clean || isProtectedWorkspacePath(clean, "write")) {
              return { ok: false, error: `Suppression bloquée par sécurité sur ${path}.` };
            }
            if (isPathLockedByDkdIgnore(clean, dkdIgnoreRules)) {
              return { ok: false, error: `Fichier verrouillé par @lock dans .dkd/ignore : ${clean}.` };
            }
            const res = await sandbox.deleteFile(clean, projectId);
            hadMutatingWrites = true;
            deletedPaths.push(clean);
            this.patchState({ filesRevision: (this.state.filesRevision || 0) + 1 });
            return res;
          },
        }),

        run_command: tool({
          description:
            "Exécute une commande shell dans le conteneur Linux /workspace (ex: npm install, npm test, python3 main.py). Les commandes sensibles ou d'installation demandent une approbation humaine selon le mode.",
          inputSchema: z.object({
            command: z.string().min(1).max(2000).describe("Commande bash à exécuter dans /workspace"),
            timeout_ms: z.number().int().min(3000).max(120000).optional(),
          }),
          needsApproval: async ({ command }) => shouldRequireCommandApproval(command, permissionMode),
          execute: async ({ command, timeout_ms }) => {
            const res = await sandbox.execCommand(command, projectId, timeout_ms || 60_000);
            return {
              ok: res.ok,
              exitCode: res.exitCode,
              durationMs: res.durationMs,
              stdout: res.stdout.slice(-6000),
              stderr: res.stderr.slice(-4000),
            };
          },
        }),

        build_and_preview: tool({
          description:
            "Installe rapidement les dépendances (cache prebaked/R2), vérifie TypeScript (tsc --noEmit), lance `npm run build` et démarre le serveur live Vite avec URL d'aperçu signée.",
          inputSchema: z.object({
            skip_typecheck: z.boolean().optional(),
          }),
          execute: async ({ skip_typecheck }) => {
            const nm = await sandbox.ensureNodeModulesFast(projectId);
            if (!nm.ok) {
              this.patchState({ lastBuildOk: false });
              return { ok: false, stage: "npm_install", error: nm.log || "Installation des dépendances échouée." };
            }

            if (!skip_typecheck) {
              const tsc = await sandbox.execCommand("npx tsc --noEmit", projectId, 45_000);
              if (!tsc.ok) {
                this.patchState({ lastBuildOk: false });
                return {
                  ok: false,
                  stage: "typecheck",
                  exitCode: tsc.exitCode,
                  errors: (tsc.stdout + "\n" + tsc.stderr).trim().slice(-5000),
                };
              }
            }

            const build = await sandbox.execCommand("npm run build", projectId, 60_000);
            if (!build.ok) {
              this.patchState({ lastBuildOk: false });
              return {
                ok: false,
                stage: "vite_build",
                exitCode: build.exitCode,
                errors: (build.stderr + "\n" + build.stdout).trim().slice(-5000),
              };
            }

            const srv = await sandbox.startDevServer(projectId);
            let previewUrl: string | null = null;
            if (srv.ok && srv.port) {
              const pt = await createPreviewToken(this.env, projectId, userId);
              previewUrl = buildPreviewUrl(this.env, workerOrigin, projectId, pt);
            }

            this.patchState({
              lastBuildOk: srv.ok,
              previewUrl,
              previewPort: srv.port || null,
            });

            return {
              ok: srv.ok,
              stage: "preview_ready",
              port: srv.port,
              previewUrl,
              buildDurationMs: build.durationMs,
              logs: srv.logs.slice(-1500),
            };
          },
        }),

        inspect_and_test_preview: tool({
          description:
            "Ouvre réellement l'aperçu live dans Cloudflare Browser Rendering (Chromium), clique les boutons, vérifie les images, le responsive mobile et effectue un audit visuel IA.",
          inputSchema: z.object({
            goal: z.string().optional().describe("Objectif produit pour l'évaluation visuelle"),
          }),
          execute: async ({ goal }) => {
            let previewUrl = this.state.previewUrl;
            if (!previewUrl) {
              const status = await sandbox.getServerStatus();
              if (!status.running) {
                const srv = await sandbox.startDevServer(projectId);
                if (!srv.ok) {
                  return { ok: false, error: "Serveur d'aperçu arrêté — lancez `build_and_preview` d'abord." };
                }
              }
              const pt = await createPreviewToken(this.env, projectId, userId);
              previewUrl = buildPreviewUrl(this.env, workerOrigin, projectId, pt);
              this.patchState({ previewUrl });
            }

            extraToolCredits += STUDIO_BROWSER_QA_CREDITS;
            const qa = await inspectAndTestPreviewInBrowser({
              env: this.env,
              previewUrl,
              userGoal: goal || latestUserPrompt || projectName,
            });

            if (qa.visualScore !== null) {
              this.patchState({ lastQaScore: qa.visualScore });
            }

            return {
              ok: qa.ok,
              infraError: Boolean(qa.infraError),
              infraMessage: qa.infraMessage,
              hasJsCrash: Boolean(qa.hasJsCrash),
              runtimeErrorDetail: qa.runtimeErrorDetail,
              consoleErrors: qa.consoleErrors.slice(0, 8),
              pageErrors: qa.pageErrors.slice(0, 8),
              brokenImages: qa.brokenImages.slice(0, 8),
              desktopOverflow: qa.desktopOverflow,
              mobileOverflow: qa.mobileOverflow,
              buttonsTested: qa.buttonsTested,
              buttonsReacted: qa.buttonsReacted,
              visualScore: qa.visualScore,
              visualCritique: qa.visualCritique,
              visualFixes: qa.visualFixes,
            };
          },
        }),

        search_media: tool({
          description:
            "Télécharge 1 à 6 vraies photos HD vérifiées (DummyJSON / TheMealDB / Openverse / Wikimedia) dans `public/images/<prefix>-<n>.<ext>` et retourne leurs chemins `./images/...`.",
          inputSchema: z.object({
            query: z.string().min(2).max(120).describe("Mots-clés courts en anglais"),
            prefix: z.string().min(1).max(32).describe("Préfixe simple (ex: prod, dish, team)"),
            count: z.number().int().min(1).max(6).optional(),
            prefer_products: z.boolean().optional(),
          }),
          execute: async ({ query, prefix, count, prefer_products }) => {
            const safePrefix = sanitizeImageBaseName(prefix, "media");
            const assets = await fetchStockMediaAssets({
              query,
              count: count || 4,
              preferProducts: Boolean(prefer_products),
            });
            const saved: string[] = [];
            for (let i = 0; i < assets.length; i++) {
              const a = assets[i];
              const fileName = `${safePrefix}-${i + 1}.${a.ext}`;
              await sandbox.writeBinaryFile(`public/images/${fileName}`, a.base64, projectId);
              saved.push(`./images/${fileName}`);
            }
            if (saved.length > 0) {
              hadMutatingWrites = true;
              this.patchState({ filesRevision: (this.state.filesRevision || 0) + 1 });
            }
            return { ok: saved.length > 0, count: saved.length, paths: saved };
          },
        }),

        generate_image: tool({
          description:
            "Génère un visuel éditorial sur mesure via Cloudflare Workers AI (Flux 1 Schnell) dans `public/images/<filename>.<ext>` (max 4 images par tour).",
          inputSchema: z.object({
            prompt: z.string().min(5).max(480).describe("Description visuelle détaillée en anglais"),
            filename: z.string().min(1).max(42).describe("Nom court sans extension (ex: hero-main)"),
          }),
          execute: async ({ prompt, filename }) => {
            if (fluxGeneratedCount >= 4) {
              return {
                ok: false,
                error: "Limite de 4 images générées par tour atteinte. Utilise `search_media` pour les photos additionnelles.",
              };
            }
            const imgRule = await resolveModelBillingRule(this.env.DB, {
              appId: "dkd-studio",
              fallbackAppId: "images-ia",
              modelId: "@cf/black-forest-labs/flux-1-schnell",
              defaultBillingMode: "fixed_per_call",
              defaultFixedCredits: 3.0,
              defaultMinCredits: STUDIO_FLUX_IMAGE_CREDITS,
            });
            if (!imgRule.enabled) {
              return { ok: false, error: "La génération d'images FLUX est désactivée par l'administrateur." };
            }
            const imgCost = computeCreditsFromRule(imgRule);
            const generated = await generateWorkspaceImageBase64(this.env, prompt);
            if (!generated.ok || !generated.base64) {
              return { ok: false, error: generated.error || "Échec de génération d'image." };
            }
            fluxGeneratedCount += 1;
            extraToolCredits = Number((extraToolCredits + imgCost).toFixed(2));
            const safeName = sanitizeImageBaseName(filename, `hero-${fluxGeneratedCount}`);
            const relPublic = `public/images/${safeName}.${generated.ext}`;
            await sandbox.writeBinaryFile(relPublic, generated.base64, projectId);
            hadMutatingWrites = true;
            this.patchState({ filesRevision: (this.state.filesRevision || 0) + 1 });
            return {
              ok: true,
              path: `./images/${safeName}.${generated.ext}`,
              workspacePath: relPublic,
              creditsCharged: imgCost,
            };
          },
        }),

        delegate_debugger: tool({
          description:
            "Délègue l'analyse d'erreurs TypeScript, Vite ou runtime complexes à un sous-agent spécialiste du débogage qui retourne la cause racine et le patch exact.",
          inputSchema: z.object({
            errors: z.string().min(4).max(8000).describe("Sortie d'erreur TypeScript / Vite / Console"),
            file_path: z.string().optional().describe("Fichier principal suspect à lire automatiquement"),
          }),
          execute: async ({ errors, file_path }) => {
            let fileSnippet = "";
            if (file_path) {
              const clean = normalizeWorkspaceRelPath(file_path);
              if (clean && !isProtectedWorkspacePath(clean, "read")) {
                const f = await sandbox.readFile(clean, projectId).catch(() => ({ exists: false, content: "", size: 0 }));
                if (f.exists) {
                  fileSnippet = `\n\nFichier ${clean} :\n${sliceLinesWithNumbers(f.content, 1, 220).slice(0, 12_000)}`;
                }
              }
            }
            const debugModel = buildDebugSubagentModel(this.env, this.sessionAffinity);
            const res = await generateText({
              model: debugModel,
              system:
                "Tu es un ingénieur senior React/TypeScript spécialiste du débogage. Analyse les erreurs exactes et donne un diagnostic ultra-concis (cause racine + lignes exactes à corriger). Zéro bavardage.",
              prompt: `Erreurs observées :\n${errors.slice(0, 6000)}${fileSnippet}`,
              abortSignal: options?.abortSignal,
            });
            totalInputTokens += Number(res.usage?.inputTokens || 0);
            totalOutputTokens += Number(res.usage?.outputTokens || 0);
            return { ok: true, diagnosis: res.text.slice(0, 4000) };
          },
        }),
      };

      // Fusionner les outils MCP natifs SANS jamais écraser les outils Sandbox principaux
      const allTools: ToolSet = {
        ...mcpTools,
        ...coreTools,
      };

      // 4. Conversion & élagage propre de l'historique pour garder le contexte léger
      const rawModelMessages = await convertToModelMessages(this.messages);
      const prunedMessages = pruneMessages({
        messages: rawModelMessages,
        reasoning: "before-last-message",
        toolCalls: "before-last-2-messages",
        emptyMessages: "remove",
      });

      // 5. Exécution en streaming AI SDK v7 (boucle autonome jusqu'à 18 étapes + reprise native)
      this.patchState({ lastTurnTruncated: false });
      let lastFinishReason = "";
      const result = streamText({
        model: resolveModel.model,
        system: systemPrompt,
        messages: prunedMessages,
        tools: allTools,
        stopWhen: stepCountIs(18),
        abortSignal: options?.abortSignal,
        onStepFinish: ({ usage, finishReason }) => {
          totalInputTokens += Number(usage?.inputTokens || 0);
          totalOutputTokens += Number(usage?.outputTokens || 0);
          if (typeof finishReason === "string" && finishReason) {
            lastFinishReason = finishReason;
          }
        },
        onError: async ({ error }) => {
          const msg = error instanceof Error ? error.message : String(error || "Erreur LLM");
          this.patchState({ lastError: msg.slice(0, 240), lastTurnTruncated: false });
          await finalizeBilling("error");
        },
        onFinish: async (event) => {
          try {
            // Comptabiliser l'usage final si onStepFinish n'a rien capté (ex: modèle mono-tour)
            if (totalInputTokens === 0 && totalOutputTokens === 0 && event.totalUsage) {
              totalInputTokens = Number(event.totalUsage.inputTokens || 0);
              totalOutputTokens = Number(event.totalUsage.outputTokens || 0);
            }
            const finalReason = String((event as any)?.finishReason || lastFinishReason || "");
            const hitTokenLimit = finalReason === "length" || finalReason === "max_tokens";
            this.patchState({ lastTurnTruncated: hitTokenLimit });

            if (hadMutatingWrites) {
              const snap = await sandbox.exportSnapshot(projectId).catch(() => null);
              if (snap && Object.keys(snap.files).length > 0) {
                await persistStudioWorkspaceSnapshot({
                  env: this.env,
                  userId,
                  projectId,
                  projectName,
                  template,
                  files: snap.files,
                  deletedPaths,
                });
              }
              this.ctx.waitUntil(sandbox.backupWorkspaceSnapshotToR2(projectId, false).catch(() => null));
            }

            await finalizeBilling("completed");
          } finally {
            await onFinish(event as any);
          }
        },
      });

      return result.toUIMessageStreamResponse();
    } catch (err: any) {
      const msg = err?.message || "Erreur interne de l'agent DKD Studio.";
      this.patchState({ status: "error", lastError: String(msg).slice(0, 240) });
      await finalizeBilling("error");
      return buildStaticTextStreamResponse(`Une erreur s'est produite : ${msg}`);
    }
  }
}
