/**
 * ============================================================================
 * STUDYCLOUD — CREATIONAGENT (CERVEAU NATIF CLOUDFLARE AGENTS SDK)
 * ============================================================================
 * Même architecture officielle Cloudflare que DKD Studio (`StudioAgent`),
 * dédiée au Menu de Création pédagogique StudyCloud :
 *  - `AIChatAgent` (`@cloudflare/ai-chat` + `agents`) sur Durable Objects SQLite
 *  - Streaming WebSocket temps réel & résumable (premiers mots en ~1-2 s)
 *  - Base documentaire SQLite par conversation :
 *      * Conscience de TOUS les fichiers du menu/conversation (catalogue léger)
 *      * Priorité automatique au fichier en tête (`is_priority = 1`)
 *      * Outils `read_file_content` & `search_conversation_files` (< 5 ms)
 *        pour rappeler n'importe quel fichier passé invoqué par l'étudiant
 *      * Zéro réanalyse répétée (texte extrait une seule fois)
 *  - Vrais outils typés Zod pour toutes les créations étudiantes (QCM, Vrai/Faux,
 *    Flashcards, Carte Mentale, Fiche Résumé, Exercices/Devoir, Infographie, PDF)
 *  - Facturation atomique StudyCloud (`credits.ts`) & isolation stricte par userId
 * ============================================================================
 */

import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { callable } from "agents";
import {
  normalizeForMatch,
  extractRequestedFileNumbers,
  detectExplicitTargetFile,
  detectInvokedOlderFiles,
} from "./fileTargeting";
import {
  parseDocumentIntoSections,
  buildDocumentOutline,
  searchSectionsBm25,
  extractUserScopeFocus,
} from "./documentSectionEngine";
import {
  evaluateMathExpression,
  sampleMathFunction,
} from "./safeMathEngine";
export {
  extractRequestedFileNumbers,
  detectExplicitTargetFile,
  detectInvokedOlderFiles,
};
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
import { Env } from "./types";
import { checkDistributedRateLimit } from "./auth";
import {
  computeCreditsFromRule,
  getUserCreditsSnapshot,
  refundCreditReservation,
  reserveCreditsAtomically,
  resolveModelBillingRule,
  settleCreditReservation,
  type CreditReservation,
} from "./credits";
import {
  checkUserStudyCloudStorageQuota,
  decrementUserR2StorageDelta,
  ensureCreationVisualAssetsTable,
  recordUserR2StorageDelta,
} from "./storageStore";
import {
  instantiateLanguageModelFromConfig,
  resolveStudioLanguageModel,
} from "./studioModelFactory";
import { WORKERS_AI_MODELS } from "./llmProvider";
import { generateWorkspaceImageBase64 } from "./imageGen";
import { generateEducationalInfographicPosterPng } from "./infographicPoster";
import {
  computeStudioTurnCredits,
  extractLatestUserPromptFromMessages,
} from "./studioAgentPolicy";
import {
  formatLiveDateTimeContext,
  performLiveWebSearch,
  promptNeedsWebSearch,
} from "./webSearch";

export interface CreationAgentProps {
  userId?: string;
  conversationId?: string;
  workerOrigin?: string;
}

export interface CreationFileSummary {
  fileId: string;
  fileName: string;
  mimeType: string;
  charCount: number;
  pageCount: number;
  isPriority: boolean;
  summary: string;
  keywords: string[];
  addedAt: number;
  lastUsedAt: number;
}

export interface CreationArtifactPayload {
  id: string;
  conversationId: string;
  toolType: string;
  title: string;
  sourceFileName: string;
  content: any;
  createdAt: string;
}

export interface CreationAgentState {
  conversationId: string;
  status: "idle" | "streaming" | "error";
  activeModelId: string;
  activeModelName: string;
  language: string;
  files: CreationFileSummary[];
  priorityFileId: string | null;
  creationsCount: number;
  latestCreation: CreationArtifactPayload | null;
  creditsSpentSession: number;
  creditsRemaining: number | null;
  lastError: string | null;
  lastTurnTruncated?: boolean;
  updatedAt: string;
}

const DEFAULT_CREATION_STATE: CreationAgentState = {
  conversationId: "",
  status: "idle",
  activeModelId: "auto",
  activeModelName: "Agent Delmas",
  language: "fr",
  files: [],
  priorityFileId: null,
  creationsCount: 0,
  latestCreation: null,
  creditsSpentSession: 0,
  creditsRemaining: null,
  lastError: null,
  lastTurnTruncated: false,
  updatedAt: new Date(0).toISOString(),
};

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

function extractCompactKeywords(text: string, fileName: string): string[] {
  const stop = new Set([
    "dans", "pour", "avec", "sans", "plus", "moins", "comme", "cette", "cet", "sont",
    "être", "avoir", "faire", "fait", "tout", "tous", "toute", "toutes", "elle", "elles",
    "nous", "vous", "leur", "leurs", "entre", "ainsi", "donc", "mais", "aussi", "alors",
    "chapitre", "cours", "page", "pages", "document", "fichier", "partie", "section",
  ]);
  const counts = new Map<string, number>();
  const sample = `${fileName} ${text.slice(0, 12000)}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const tokens = sample.match(/[a-z0-9]{4,24}/g) || [];
  for (const tok of tokens) {
    if (stop.has(tok) || /^\d+$/.test(tok)) continue;
    counts.set(tok, (counts.get(tok) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w]) => w);
}

function buildAutoSummary(text: string, fileName: string): string {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return `Document « ${fileName} » (média visuel ou audio).`;
  return cleaned.slice(0, 260) + (cleaned.length > 260 ? "…" : "");
}

function formatHumanDocumentTitle(rawName: string): string {
  const cleaned = String(rawName || "")
    .trim()
    .replace(/\.[a-z0-9]{1,6}$/i, "")
    .replace(/^\d{10,14}[_-]+/, "")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, " ")
    .replace(/\b[0-9a-f]{12,}\b/gi, " ")
    .replace(/\(\s*\d+\s*\)/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/\b(?:final|copie|copy|v\d+|rev\d+|scan|export|download|telechargement)\b/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned) return "ce document";
  return cleaned.length > 56 ? cleaned.slice(0, 53).trim() + "…" : cleaned;
}

function extractQueryFocusedPassages(
  fullText: string,
  query: string,
  maxPassages = 3,
  windowChars = 1350
): string[] {
  const raw = String(fullText || "").trim();
  if (!raw || raw.length <= windowChars) return [];
  const stop = new Set([
    "dans", "pour", "avec", "sans", "plus", "moins", "comme", "cette", "sont",
    "etre", "avoir", "faire", "fait", "tout", "tous", "mais", "aussi", "alors",
    "quoi", "comment", "pourquoi", "quand", "quel", "quelle", "quels", "quelles",
    "peux", "veux", "explique", "expliquer", "parle", "parler", "resume", "resumer",
    "cours", "document", "fichier", "page", "chapitre", "texte", "moi", "mon", "ton",
    "est", "que", "qui", "une", "des", "les", "aux", "sur", "pas", "bien", "tres",
    "the", "and", "for", "with", "that", "this", "what", "how", "why", "about", "explain",
  ]);
  const terms = Array.from(
    new Set(
      normalizeForMatch(query)
        .split(" ")
        .filter((w) => w.length >= 3 && !stop.has(w))
    )
  ).slice(0, 8);
  if (terms.length === 0) return [];

  // Découper en blocs de ~1000 car. et scorer par nombre de termes trouvés
  const step = 950;
  const scored: Array<{ start: number; score: number }> = [];
  for (let pos = 0; pos < raw.length && scored.length < 220; pos += step) {
    const sliceNorm = normalizeForMatch(raw.slice(pos, pos + windowChars));
    let score = 0;
    for (const t of terms) {
      if (sliceNorm.includes(t)) {
        score += t.length >= 6 ? 2.2 : 1.4;
      }
    }
    if (score > 0) {
      scored.push({ start: pos, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  const picked: Array<{ start: number; text: string }> = [];
  for (const cand of scored) {
    if (picked.length >= maxPassages) break;
    if (picked.some((p) => Math.abs(p.start - cand.start) < windowChars * 0.65)) continue;
    const snippet = raw.slice(cand.start, cand.start + windowChars).trim();
    if (snippet) picked.push({ start: cand.start, text: snippet });
  }
  picked.sort((a, b) => a.start - b.start);
  return picked.map((p) => p.text);
}

// Helpers de ciblage multi-fichiers (#1/#2, ordinaux, noms, mots-clés) importés depuis ./fileTargeting

// Schéma Carte Mentale strictement non-récursif (3 niveaux explicites) :
// 100 % compatible JSON Schema sur Workers AI, OpenRouter, Claude, OpenAI et Gemini (zéro crash z.lazy)
const MindMapLeafSchema = z.object({
  id: z.string().optional(),
  label: z.string().min(1),
  details: z.string().optional(),
  color: z.string().optional(),
});

const MindMapBranchSchema = z.object({
  id: z.string().optional(),
  label: z.string().min(1),
  details: z.string().optional(),
  color: z.string().optional(),
  children: z.array(MindMapLeafSchema).optional(),
});

const MindMapNodeSchema = z.object({
  id: z.string().optional(),
  label: z.string().min(1),
  details: z.string().optional(),
  color: z.string().optional(),
  children: z.array(MindMapBranchSchema).min(1),
});

function promptRequestsStructuredCreation(prompt: string): boolean {
  const norm = normalizeForMatch(prompt);
  if (!norm) return false;
  return /\b(qcm|quiz|questionnaire|vrai ou faux|vrai faux|flashcard|flashcards|carte memoire|cartes memoires|carte mentale|mindmap|mind map|fiche de resume|fiche resume|fiche de revision|fiche|infographie|devoir complet|exercices ecrits|exercice|exercices|cree moi|creer un|creer une|cree un|cree une|n a qu a creer|n a qu a lancer|lance un|lance une|lancer un|lancer une|prepare moi|genere moi|generer un|generer une|genere un|genere une|fais moi un|fais moi une|faire un|faire une|document pdf|pdf structur|creations? pedagogique|genere[^.]{0,24}(image|photo)|cree[^.]{0,24}(image|photo)|dessine[^.]{0,24}(image|illustration|schema)|fais[^.]{0,24}(infographie|schema|resume)|affiche pedagogique)\b/.test(
    norm
  );
}

export class CreationAgent extends AIChatAgent<Env, CreationAgentState, CreationAgentProps> {
  initialState: CreationAgentState = { ...DEFAULT_CREATION_STATE };

  /** Watchdog officiel : libère proprement un stream bloqué > 60 s. */
  chatStreamStallTimeoutMs = 60_000;

  /** Historique fluide et rapide au réveil DO SQLite. */
  maxPersistedMessages = 60;

  private ensureTables(): void {
    this.sql`CREATE TABLE IF NOT EXISTS creation_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
    this.sql`
      CREATE TABLE IF NOT EXISTS creation_files (
        file_id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        keywords_json TEXT NOT NULL DEFAULT '[]',
        full_text TEXT NOT NULL DEFAULT '',
        char_count INTEGER NOT NULL DEFAULT 0,
        page_count INTEGER NOT NULL DEFAULT 0,
        is_priority INTEGER NOT NULL DEFAULT 0,
        added_at INTEGER NOT NULL DEFAULT 0,
        last_used_at INTEGER NOT NULL DEFAULT 0
      )
    `;
    this.sql`
      CREATE TABLE IF NOT EXISTS creation_artifacts (
        id TEXT PRIMARY KEY,
        tool_type TEXT NOT NULL,
        title TEXT NOT NULL,
        source_file_name TEXT NOT NULL DEFAULT '',
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `;
    // Coffre-fort visuel privé par conversation/compte :
    // stocke les clés R2 strictement préfixées par users/{owner_user_id}/creation-visuals/...
    this.sql`
      CREATE TABLE IF NOT EXISTS creation_file_visuals (
        visual_id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL,
        visual_index INTEGER NOT NULL,
        page_number INTEGER,
        label TEXT NOT NULL DEFAULT '',
        r2_key TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
        vision_description TEXT NOT NULL DEFAULT '',
        analyzed_at INTEGER NOT NULL DEFAULT 0
      )
    `;
  }

  private getMeta(key: string): string {
    try {
      this.ensureTables();
      const rows = this.sql<{ value: string }>`SELECT value FROM creation_meta WHERE key = ${key} LIMIT 1`;
      return rows[0]?.value ? String(rows[0].value) : "";
    } catch {
      return "";
    }
  }

  private setMeta(key: string, value: string): void {
    this.ensureTables();
    this.sql`INSERT INTO creation_meta (key, value) VALUES (${key}, ${value}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
  }

  private patchState(patch: Partial<CreationAgentState>): void {
    const current = this.state || DEFAULT_CREATION_STATE;
    this.setState({
      ...DEFAULT_CREATION_STATE,
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  private loadFileSummaries(): CreationFileSummary[] {
    this.ensureTables();
    const rows = this.sql<{
      file_id: string;
      file_name: string;
      mime_type: string;
      summary: string;
      keywords_json: string;
      char_count: number;
      page_count: number;
      is_priority: number;
      added_at: number;
      last_used_at: number;
    }>`
      SELECT file_id, file_name, mime_type, summary, keywords_json, char_count, page_count, is_priority, added_at, last_used_at
      FROM creation_files
      ORDER BY added_at ASC, rowid ASC
    `;

    return rows.map((r) => {
      let keywords: string[] = [];
      try {
        const parsed = JSON.parse(r.keywords_json || "[]");
        if (Array.isArray(parsed)) keywords = parsed.map(String);
      } catch {}
      return {
        fileId: String(r.file_id),
        fileName: String(r.file_name),
        mimeType: String(r.mime_type || ""),
        summary: String(r.summary || ""),
        keywords,
        charCount: Number(r.char_count || 0),
        pageCount: Number(r.page_count || 0),
        isPriority: Number(r.is_priority || 0) === 1,
        addedAt: Number(r.added_at || 0),
        lastUsedAt: Number(r.last_used_at || 0),
      };
    });
  }

  private syncFilesIntoState(): CreationFileSummary[] {
    const files = this.loadFileSummaries();
    const priority = files.find((f) => f.isPriority) || files[files.length - 1] || null;
    this.patchState({
      files,
      priorityFileId: priority ? priority.fileId : null,
    });
    return files;
  }

  private recordCreationArtifact(
    toolType: string,
    title: string,
    content: any,
    sourceFileName: string
  ): CreationArtifactPayload {
    this.ensureTables();
    const convId = this.getMeta("conversation_id") || this.state.conversationId || String(this.name || "");
    const id = `crea-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const createdAt = new Date().toISOString();
    const safeTitle = String(title || "Création pédagogique").trim().slice(0, 140);
    const safeSource = String(sourceFileName || "").trim().slice(0, 140);

    this.sql`
      INSERT INTO creation_artifacts (id, tool_type, title, source_file_name, data_json, created_at)
      VALUES (${id}, ${toolType}, ${safeTitle}, ${safeSource}, ${JSON.stringify(content)}, ${createdAt})
    `;

    const countRows = this.sql<{ cnt: number }>`SELECT COUNT(*) as cnt FROM creation_artifacts`;
    const creationsCount = Number(countRows[0]?.cnt || 0);

    const payload: CreationArtifactPayload = {
      id,
      conversationId: convId,
      toolType,
      title: safeTitle,
      sourceFileName: safeSource,
      content,
      createdAt,
    };

    this.patchState({
      creationsCount,
      latestCreation: payload,
    });

    return payload;
  }

  override async onStart(props?: CreationAgentProps): Promise<void> {
    await super.onStart(props);
    this.ensureTables();

    const incomingUserId = String(props?.userId || "").trim();
    const incomingConvId = String(props?.conversationId || this.name || "").trim();
    const incomingOrigin = String(props?.workerOrigin || "").trim();

    const storedOwner = this.getMeta("owner_user_id");
    if (incomingUserId) {
      if (storedOwner && storedOwner !== incomingUserId) {
        throw new Error("Accès refusé : cette conversation appartient à un autre utilisateur StudyCloud.");
      }
      if (!storedOwner) {
        this.setMeta("owner_user_id", incomingUserId);
      }
    }

    if (incomingConvId && !this.getMeta("conversation_id")) {
      this.setMeta("conversation_id", incomingConvId);
    }
    if (incomingOrigin) {
      this.setMeta("worker_origin", incomingOrigin);
    }

    const effectiveConvId = this.getMeta("conversation_id") || incomingConvId;
    const files = this.loadFileSummaries();
    const countRows = this.sql<{ cnt: number }>`SELECT COUNT(*) as cnt FROM creation_artifacts`;
    // Par défaut, si aucun fichier n'est explicitement marqué prioritaire, le DERNIER fichier envoyé est promu principal !
    let priority = files.find((f) => f.isPriority) || files[files.length - 1] || null;
    if (priority && !priority.isPriority) {
      this.sql`UPDATE creation_files SET is_priority = CASE WHEN file_id = ${priority.fileId} THEN 1 ELSE 0 END`;
      priority = { ...priority, isPriority: true };
    }

    this.patchState({
      conversationId: effectiveConvId,
      files: this.loadFileSummaries(),
      priorityFileId: priority ? priority.fileId : null,
      creationsCount: Number(countRows[0]?.cnt || 0),
    });
  }

  // --------------------------------------------------------------------------
  // MÉTHODES RPC @callable() — PILOTABLES EN TEMPS RÉEL DEPUIS REACT OU REST
  // --------------------------------------------------------------------------

  @callable()
  async getAgentState(): Promise<CreationAgentState> {
    return this.state;
  }

  @callable()
  async setAgentConfig(input: {
    modelId?: string;
    language?: string;
  }): Promise<CreationAgentState> {
    const patch: Partial<CreationAgentState> = {};
    if (typeof input?.modelId === "string" && input.modelId.trim()) {
      patch.activeModelId = input.modelId.trim();
      this.setMeta("active_model_id", patch.activeModelId);
    }
    if (typeof input?.language === "string" && input.language.trim()) {
      patch.language = input.language.trim().slice(0, 12);
      this.setMeta("language", patch.language);
    }
    this.patchState(patch);
    return this.state;
  }

  private normalizeVisualDataUrl(raw?: string, fallbackMime = "image/jpeg"): string | null {
    const trimmed = String(raw || "").trim();
    if (!trimmed || trimmed.length < 60 || trimmed.length > 8_000_000) return null;
    if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
      return trimmed.replace(/\s+/g, "");
    }
    if (/^[A-Za-z0-9+/=\s]{60,}$/.test(trimmed)) {
      const safeMime = /^image\/(?:jpeg|jpg|png|webp|gif)$/i.test(fallbackMime)
        ? fallbackMime.toLowerCase()
        : "image/jpeg";
      return `data:${safeMime};base64,${trimmed.replace(/\s+/g, "")}`;
    }
    return null;
  }

  private async extractVisualContentWithActiveModel(params: {
    fileName: string;
    imageDataUrls: string[];
    focusQuestion?: string;
  }): Promise<{ text: string; analyzedBy?: string; modelId?: string; promptTokens: number; completionTokens: number; error?: string }> {
    const validImages = params.imageDataUrls.slice(0, 4);
    if (validImages.length === 0) {
      return { text: "", promptTokens: 0, completionTokens: 0, error: "Aucune image exploitable reçue." };
    }

    const focusLine = params.focusQuestion
      ? `\nQUESTION PRÉCISE DE L'UTILISATEUR À ÉCLAIRER EN PRIORITÉ : « ${params.focusQuestion.slice(0, 320)} »\n`
      : "";
    const promptText = `Analyse fidèlement et en détail ${validImages.length > 1 ? `ces ${validImages.length} images/pages` : `cette image/page`} du fichier « ${params.fileName} » :${focusLine}
1. TEXTE COMPLET (s'il y en a) : titres, légendes, paragraphes, consignes, tableaux, valeurs numériques et unités.
2. FORMULES : transcris les équations mathématiques/physiques/chimiques en LaTeX ($...$ ou $$...$$).
3. ÉLÉMENTS VISUELS & SCHÉMAS : décris avec rigueur pédagogique chaque schéma, circuit, courbe, graphique, flèche, organe ou composant visible, les relations entre éléments et leur signification exacte.
Reste 100 % factuel, sans commentaire méta et sans rien inventer.`;

    const candidates: Array<{ label: string; modelId: string; model: any; timeoutMs: number }> = [];
    try {
      const active = await resolveStudioLanguageModel(this.env, this.state.activeModelId || "auto", {
        sessionAffinity: this.sessionAffinity,
        appId: "creation-ia",
        fallbackAppIds: ["assistant-delmas"],
        strictDashboardOnly: true,
      });
      if (active?.model && active.config.supportsVision !== false) {
        candidates.push({
          label: active.displayName || active.config.modelId,
          modelId: active.config.modelId,
          model: active.model,
          timeoutMs: 24_000,
        });
      }
      if (active?.fallbackModel && active.fallbackConfig?.supportsVision) {
        candidates.push({
          label: active.fallbackConfig.name || "Vision Secours",
          modelId: active.fallbackConfig.modelId,
          model: active.fallbackModel,
          timeoutMs: 18_000,
        });
      }
    } catch {}

    if (this.env.AI) {
      const hasCfFallback = candidates.some((c) => c.label.includes("Secours") || c.label.includes("Gemma"));
      if (!hasCfFallback) {
        try {
          const cfVision = instantiateLanguageModelFromConfig(
            this.env,
            {
              id: WORKERS_AI_MODELS.TUTOR_VISION,
              modelId: WORKERS_AI_MODELS.TUTOR_VISION,
              name: "Agent Delmas Vision",
              provider: "cloudflare",
              apiUrl: "",
              apiToken: "",
              accountId: this.env.CF_ACCOUNT_ID || "",
              contextWindow: 128000,
              outputLimit: 4096,
              tokensPerCredit: 2000,
              supportsVision: true,
              supportsTools: false,
            },
            { sessionAffinity: this.sessionAffinity }
          );
          candidates.push({
            label: "Agent Delmas Vision",
            modelId: WORKERS_AI_MODELS.TUTOR_VISION,
            model: cfVision,
            timeoutMs: 18_000,
          });
        } catch {}
      }
    }

    let lastErr = "";
    for (const cand of candidates) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cand.timeoutMs);
      try {
        const res = await generateText({
          model: cand.model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: promptText },
                ...validImages.map((imgUrl) => ({ type: "image" as const, image: imgUrl })),
              ],
            },
          ],
          maxOutputTokens: 2048,
          abortSignal: controller.signal,
        });
        const out = String(res.text || "").trim();
        if (out.length >= 12) {
          const rawIn = Number((res as any)?.usage?.inputTokens || (res as any)?.usage?.promptTokens || 0);
          const rawOut = Number((res as any)?.usage?.outputTokens || (res as any)?.usage?.completionTokens || 0);
          const promptTokens = Math.max(1000 * validImages.length, rawIn);
          const completionTokens = Math.max(Math.ceil(out.length / 4), rawOut);
          return { text: out, analyzedBy: cand.label, modelId: cand.modelId, promptTokens, completionTokens };
        }
        lastErr = "Réponse visuelle vide.";
      } catch (err: any) {
        lastErr = String(err?.message || "Erreur d'analyse visuelle").slice(0, 180);
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      text: "",
      promptTokens: 0,
      completionTokens: 0,
      error: lastErr || "Impossible d'analyser cette image pour le moment.",
    };
  }

  private decodeBase64DataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mimeType: string } | null {
    const raw = String(dataUrl || "").trim();
    const m = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!m) return null;
    try {
      const b64 = m[2].replace(/\s+/g, "");
      if (b64.length > 3_600_000) return null; // Cap sécurité ~2.6 Mo par image
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return { bytes: out, mimeType: m[1].toLowerCase() };
    } catch {
      return null;
    }
  }

  private encodeBytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return `data:${mimeType || "image/jpeg"};base64,${btoa(binary)}`;
  }

  /**
   * Stocke les visuels/schémas d'un fichier dans un dossier R2 STRICTEMENT isolé par compte propriétaire :
   *   users/{ownerUserId}/creation-visuals/{conversationId}/{fileId}/vis-{idx}.{ext}
   * Aucun autre compte ne peut jamais accéder à ces clés R2.
   */
  private async storeFileVisualsInPrivateR2(params: {
    fileId: string;
    fileName: string;
    visuals: Array<{ dataUrl: string; pageNumber?: number; label: string; mimeType: string }>;
  }): Promise<{ stored: number; storedBytes: number; quotaBlocked?: boolean }> {
    const ownerUserId = this.getMeta("owner_user_id");
    const convId = this.getMeta("conversation_id") || this.state.conversationId || String(this.name || "");
    if (!ownerUserId || !convId || !this.env.BUCKET || params.visuals.length === 0) {
      return { stored: 0, storedBytes: 0 };
    }

    const safeOwner = ownerUserId.replace(/[^a-zA-Z0-9._-]/g, "_");
    const safeConv = convId.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    const safeFile = params.fileId.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);

    // Décoder d'abord pour connaître la taille exacte en octets et vérifier le quota stockage du compte !
    const prepared: Array<{
      idx: number;
      bytes: Uint8Array;
      mimeType: string;
      ext: string;
      r2Key: string;
      pageNumber?: number;
      label: string;
    }> = [];
    let incomingBytes = 0;
    for (let idx = 0; idx < Math.min(10, params.visuals.length); idx++) {
      const vis = params.visuals[idx];
      const decoded = this.decodeBase64DataUrlToBytes(vis.dataUrl);
      if (!decoded || decoded.bytes.byteLength < 100) continue;
      const ext = decoded.mimeType.includes("png")
        ? "png"
        : decoded.mimeType.includes("webp")
        ? "webp"
        : "jpg";
      const r2Key = `users/${safeOwner}/creation-visuals/${safeConv}/${safeFile}/vis-${idx + 1}.${ext}`;
      prepared.push({
        idx,
        bytes: decoded.bytes,
        mimeType: decoded.mimeType,
        ext,
        r2Key,
        pageNumber: vis.pageNumber,
        label: vis.label,
      });
      incomingBytes += decoded.bytes.byteLength;
    }

    if (prepared.length === 0 || incomingBytes <= 0) {
      return { stored: 0, storedBytes: 0 };
    }

    // Remplacer les anciens visuels de ce même fichier proprement (libère d'abord leurs octets du quota)
    await this.deleteFileVisualsFromPrivateR2(params.fileId).catch(() => {});

    // Vérification stricte du quota stockage utilisateur AVANT toute écriture R2 (0 octet stocké hors forfait)
    if (this.env.DB) {
      const quotaCheck = await checkUserStudyCloudStorageQuota(this.env.DB, ownerUserId, incomingBytes);
      if (!quotaCheck.allowed) {
        return { stored: 0, storedBytes: 0, quotaBlocked: true };
      }
      await ensureCreationVisualAssetsTable(this.env.DB);
    }

    let stored = 0;
    let storedBytes = 0;
    const nowMs = Date.now();
    for (const item of prepared) {
      try {
        await this.env.BUCKET.put(item.r2Key, item.bytes, {
          httpMetadata: { contentType: item.mimeType },
          customMetadata: {
            ownerUserId: safeOwner,
            conversationId: safeConv,
            fileId: safeFile,
            pageNumber: item.pageNumber ? String(item.pageNumber) : "",
          },
        });
        const visualId = `${params.fileId}::vis_${item.idx + 1}`;
        this.sql`
          INSERT INTO creation_file_visuals (
            visual_id, file_id, visual_index, page_number, label, r2_key, mime_type, vision_description, analyzed_at
          ) VALUES (
            ${visualId}, ${params.fileId}, ${item.idx + 1}, ${item.pageNumber ?? null}, ${item.label.slice(0, 140)},
            ${item.r2Key}, ${item.mimeType}, '', 0
          )
          ON CONFLICT(visual_id) DO UPDATE SET
            page_number = excluded.page_number,
            label = excluded.label,
            r2_key = excluded.r2_key,
            mime_type = excluded.mime_type
        `;
        if (this.env.DB) {
          await this.env.DB
            .prepare(`
              INSERT INTO creation_visual_assets (
                r2_key, user_id, conversation_id, file_id, size_bytes, mime_type, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(r2_key) DO UPDATE SET
                size_bytes = excluded.size_bytes,
                mime_type = excluded.mime_type,
                created_at = excluded.created_at
            `)
            .bind(
              item.r2Key,
              ownerUserId,
              convId,
              params.fileId,
              item.bytes.byteLength,
              item.mimeType,
              nowMs
            )
            .run()
            .catch(() => {});
        }
        stored++;
        storedBytes += item.bytes.byteLength;
      } catch {
        // Non-bloquant
      }
    }
    if (storedBytes > 0 && this.env.DB) {
      await recordUserR2StorageDelta(this.env.DB, ownerUserId, storedBytes).catch(() => {});
    }
    return { stored, storedBytes };
  }

  private async deleteFileVisualsFromPrivateR2(fileId?: string): Promise<void> {
    const ownerUserId = this.getMeta("owner_user_id");
    const convId = this.getMeta("conversation_id") || this.state.conversationId || String(this.name || "");
    if (!ownerUserId) return;
    const safeOwnerPrefix = `users/${ownerUserId.replace(/[^a-zA-Z0-9._-]/g, "_")}/`;
    this.ensureTables();
    const rows = fileId
      ? this.sql<{ r2_key: string }>`SELECT r2_key FROM creation_file_visuals WHERE file_id = ${fileId}`
      : this.sql<{ r2_key: string }>`SELECT r2_key FROM creation_file_visuals`;

    let removedBytes = 0;
    let removedCount = 0;
    if (this.env.DB && convId) {
      try {
        await ensureCreationVisualAssetsTable(this.env.DB);
        const stat: any = fileId
          ? await this.env.DB
              .prepare(
                "SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as totalBytes FROM creation_visual_assets WHERE user_id = ? AND conversation_id = ? AND file_id = ?"
              )
              .bind(ownerUserId, convId, fileId)
              .first()
              .catch(() => null)
          : await this.env.DB
              .prepare(
                "SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as totalBytes FROM creation_visual_assets WHERE user_id = ? AND conversation_id = ?"
              )
              .bind(ownerUserId, convId)
              .first()
              .catch(() => null);
        removedBytes = Math.max(0, Number(stat?.totalBytes || 0));
        removedCount = Math.max(0, Number(stat?.cnt || 0));
      } catch {}
    }

    if (this.env.BUCKET && rows.length > 0) {
      await Promise.allSettled(
        rows
          .filter((r) => String(r.r2_key || "").startsWith(safeOwnerPrefix))
          .map((r) => this.env.BUCKET!.delete(r.r2_key))
      );
    }
    if (fileId) {
      this.sql`DELETE FROM creation_file_visuals WHERE file_id = ${fileId}`;
    } else {
      this.sql`DELETE FROM creation_file_visuals`;
    }

    if (this.env.DB && convId) {
      try {
        if (fileId) {
          await this.env.DB
            .prepare("DELETE FROM creation_visual_assets WHERE user_id = ? AND conversation_id = ? AND file_id = ?")
            .bind(ownerUserId, convId, fileId)
            .run()
            .catch(() => {});
        } else {
          await this.env.DB
            .prepare("DELETE FROM creation_visual_assets WHERE user_id = ? AND conversation_id = ?")
            .bind(ownerUserId, convId)
            .run()
            .catch(() => {});
        }
        if (removedBytes > 0) {
          await decrementUserR2StorageDelta(this.env.DB, ownerUserId, removedBytes, removedCount).catch(() => {});
        }
      } catch {}
    }
  }

  private listVisualsForFile(fileId: string): Array<{
    visualId: string;
    fileId: string;
    visualIndex: number;
    pageNumber: number | null;
    label: string;
    r2Key: string;
    mimeType: string;
    visionDescription: string;
  }> {
    this.ensureTables();
    const rows = this.sql<{
      visual_id: string;
      file_id: string;
      visual_index: number;
      page_number: number | null;
      label: string;
      r2_key: string;
      mime_type: string;
      vision_description: string;
    }>`
      SELECT visual_id, file_id, visual_index, page_number, label, r2_key, mime_type, vision_description
      FROM creation_file_visuals
      WHERE file_id = ${fileId}
      ORDER BY visual_index ASC
    `;
    return rows.map((r) => ({
      visualId: r.visual_id,
      fileId: r.file_id,
      visualIndex: Number(r.visual_index || 1),
      pageNumber: r.page_number !== null && r.page_number !== undefined ? Number(r.page_number) : null,
      label: String(r.label || ""),
      r2Key: String(r.r2_key || ""),
      mimeType: String(r.mime_type || "image/jpeg"),
      visionDescription: String(r.vision_description || ""),
    }));
  }

  private resolveFileRowByHint(fileHint?: string): { file_id: string; file_name: string; full_text: string } | null {
    this.ensureTables();
    const hint = String(fileHint || "").trim();
    if (!hint) {
      const ordered = this.loadFileSummaries();
      const prio = ordered.find((f) => f.isPriority) || ordered[ordered.length - 1];
      if (!prio) return null;
      return (
        this.sql<{ file_id: string; file_name: string; full_text: string }>`
          SELECT file_id, file_name, full_text FROM creation_files WHERE file_id = ${prio.fileId} LIMIT 1
        `[0] || null
      );
    }
    const direct = this.sql<{ file_id: string; file_name: string; full_text: string }>`
      SELECT file_id, file_name, full_text FROM creation_files WHERE file_id = ${hint} LIMIT 1
    `[0];
    if (direct) return direct;

    const ordered = this.loadFileSummaries();
    const numMatch = hint.match(/^(?:#|(?:fichier|document|doc|numero|num|n°)\s*)?(\d{1,2})$/i);
    if (numMatch) {
      const byIdx = ordered[Number(numMatch[1]) - 1];
      if (byIdx) {
        return (
          this.sql<{ file_id: string; file_name: string; full_text: string }>`
            SELECT file_id, file_name, full_text FROM creation_files WHERE file_id = ${byIdx.fileId} LIMIT 1
          `[0] || null
        );
      }
    }

    const all = this.sql<{ file_id: string; file_name: string; full_text: string }>`
      SELECT file_id, file_name, full_text FROM creation_files
    `;
    const needle = normalizeForMatch(hint);
    return all.find((r) => normalizeForMatch(r.file_name).includes(needle)) || null;
  }

  /**
   * LES YEUX SUR LE DOCUMENT : inspecte visuellement une page/schéma précis depuis le R2 privé du compte,
   * met en cache la description dans le DO isolé du compte (0 partage inter-comptes).
   */
  /**
   * Calcule le coût exact en crédits IA d'un appel Vision en lisant UNIQUEMENT
   * les règles de tarification configurées par l'administrateur dans D1
   * (`ai_app_model_assignments` -> `robot_rouge_models` / `openrouter_models_config` -> `ai_billing_config`).
   * Aucun tarif fixe codé en dur.
   */
  private async computeDynamicVisionCredits(params: {
    modelId?: string;
    promptTokens: number;
    completionTokens: number;
  }): Promise<number> {
    const modelId = String(params.modelId || WORKERS_AI_MODELS.TUTOR_VISION).trim();
    const rule = await resolveModelBillingRule(this.env.DB, {
      appId: "creation-ia",
      fallbackAppIds: ["assistant-delmas"],
      modelId,
      defaultBillingMode: "sum_tokens",
      defaultTokensPerCredit: 1000,
      defaultMinCredits: 0.01,
    });
    return computeCreditsFromRule(rule, {
      promptTokens: params.promptTokens,
      completionTokens: params.completionTokens,
    });
  }

  private async inspectStoredVisual(params: {
    fileId: string;
    fileName: string;
    pageOrVisualIndex?: number;
    question?: string;
  }): Promise<{
    ok: boolean;
    label?: string;
    pageNumber?: number | null;
    description?: string;
    fromCache?: boolean;
    modelId?: string;
    promptTokens?: number;
    completionTokens?: number;
    error?: string;
  }> {
    const ownerUserId = this.getMeta("owner_user_id");
    if (!ownerUserId || !this.env.BUCKET) {
      return { ok: false, error: "Stockage visuel non disponible." };
    }
    const safeOwnerPrefix = `users/${ownerUserId.replace(/[^a-zA-Z0-9._-]/g, "_")}/`;
    const visuals = this.listVisualsForFile(params.fileId);
    if (visuals.length === 0) {
      return { ok: false, error: "Aucun schéma ou page visuelle indexée pour ce fichier." };
    }

    let chosen = visuals[0];
    if (params.pageOrVisualIndex && params.pageOrVisualIndex >= 1) {
      const byPage = visuals.find((v) => v.pageNumber === params.pageOrVisualIndex);
      const byIndex = visuals.find((v) => v.visualIndex === params.pageOrVisualIndex);
      chosen = byPage || byIndex || visuals[0];
    }

    // Contrôle strict d'isolation par compte propriétaire avant toute lecture R2
    if (!chosen.r2Key.startsWith(safeOwnerPrefix)) {
      return { ok: false, error: "Accès refusé (isolation stricte par compte)." };
    }

    if (chosen.visionDescription && (!params.question || params.question.trim().length < 6)) {
      return {
        ok: true,
        label: chosen.label,
        pageNumber: chosen.pageNumber,
        description: chosen.visionDescription,
        fromCache: true,
      };
    }

    try {
      const obj = await this.env.BUCKET.get(chosen.r2Key);
      if (!obj) {
        return { ok: false, error: "Image source introuvable dans l'espace privé." };
      }
      const bytes = new Uint8Array(await obj.arrayBuffer());
      const dataUrl = this.encodeBytesToDataUrl(bytes, chosen.mimeType || "image/jpeg");
      const visionRes = await this.extractVisualContentWithActiveModel({
        fileName: `${params.fileName} — ${chosen.label}`,
        imageDataUrls: [dataUrl],
        focusQuestion: params.question,
      });
      if (!visionRes.text) {
        return { ok: false, error: visionRes.error || "Analyse visuelle impossible sur cette page." };
      }

      if (!chosen.visionDescription) {
        this.sql`
          UPDATE creation_file_visuals
          SET vision_description = ${visionRes.text.slice(0, 12_000)}, analyzed_at = ${Date.now()}
          WHERE visual_id = ${chosen.visualId}
        `;
      }
      return {
        ok: true,
        label: chosen.label,
        pageNumber: chosen.pageNumber,
        description: visionRes.text,
        fromCache: false,
        modelId: visionRes.modelId,
        promptTokens: visionRes.promptTokens,
        completionTokens: visionRes.completionTokens,
      };
    } catch (err: any) {
      return { ok: false, error: String(err?.message || "Erreur d'inspection visuelle") };
    }
  }

  /**
   * Initialise le propriétaire vérifié et l'ID de conversation sur un DO à froid
   * (appelé par les routes REST `/api/creation-agent/:convId/*` avant toute connexion WebSocket).
   * Refuse silencieusement d'écraser un `owner_user_id` existant différent.
   */
  @callable()
  async ensureOwnerContext(ownerUserId: string, conversationId: string): Promise<{ ok: boolean }> {
    this.ensureTables();
    const cleanUid = String(ownerUserId || "").trim().slice(0, 128);
    const cleanConv = String(conversationId || "").trim().slice(0, 128);
    if (!cleanUid) return { ok: false };
    const existingOwner = this.getMeta("owner_user_id");
    if (existingOwner && existingOwner !== cleanUid) {
      return { ok: false };
    }
    if (!existingOwner) {
      this.setMeta("owner_user_id", cleanUid);
    }
    if (cleanConv && !this.getMeta("conversation_id")) {
      this.setMeta("conversation_id", cleanConv);
    }
    if (cleanConv && !this.state.conversationId) {
      this.patchState({ conversationId: cleanConv });
    }
    return { ok: true };
  }

  @callable()
  async upsertFile(input: {
    fileId: string;
    fileName: string;
    mimeType?: string;
    extractedText?: string;
    imageBase64?: string;
    documentImages?: Array<{ base64: string; mimeType?: string; name?: string; pageNumber?: number }>;
    pageCount?: number;
    setAsPriority?: boolean;
  }): Promise<{
    ok: boolean;
    files: CreationFileSummary[];
    priorityFileId: string | null;
    extractedText?: string;
    analyzedBy?: string;
    error?: string;
  }> {
    this.ensureTables();
    const fileId = String(input?.fileId || "").trim().slice(0, 160);
    const fileName = String(input?.fileName || "Document").trim().slice(0, 200);
    if (!fileId) {
      return {
        ok: false,
        files: this.loadFileSummaries(),
        priorityFileId: this.state.priorityFileId,
        error: "Identifiant de fichier manquant.",
      };
    }

    const mimeType = String(input?.mimeType || "").trim().slice(0, 100);
    let fullText = String(input?.extractedText || "").trim().slice(0, 600_000);
    let analyzedBy: string | undefined;

    const visualDataUrls: string[] = [];
    const visualEntriesToStore: Array<{ dataUrl: string; pageNumber?: number; label: string; mimeType: string }> = [];
    const mainImg = this.normalizeVisualDataUrl(input?.imageBase64, mimeType || "image/jpeg");
    if (mainImg) {
      visualDataUrls.push(mainImg);
      visualEntriesToStore.push({
        dataUrl: mainImg,
        pageNumber: 1,
        label: fileName,
        mimeType: mimeType || "image/jpeg",
      });
    }
    if (Array.isArray(input?.documentImages)) {
      for (let i = 0; i < Math.min(10, input.documentImages.length); i++) {
        const p = input.documentImages[i];
        const norm = this.normalizeVisualDataUrl(p?.base64, p?.mimeType || "image/jpeg");
        if (!norm) continue;
        if (visualDataUrls.length < 4) visualDataUrls.push(norm);
        const inferredPage =
          typeof p?.pageNumber === "number" && p.pageNumber >= 1
            ? p.pageNumber
            : (() => {
                const pm = String(p?.name || "").match(/(?:Page|Diapositive|Sch[eé]ma[^0-9]*#?)\s*(\d{1,3})/i);
                return pm ? Number(pm[1]) : i + 1;
              })();
        visualEntriesToStore.push({
          dataUrl: norm,
          pageNumber: inferredPage,
          label: String(p?.name || `Visuel #${i + 1}`).trim(),
          mimeType: p?.mimeType || "image/jpeg",
        });
      }
    }

    if (fullText.length < 60 && visualDataUrls.length > 0) {
      const ownerUserId = this.getMeta("owner_user_id");
      const convId = this.getMeta("conversation_id") || this.state.conversationId || String(this.name || "");
      if (!ownerUserId || !this.env.DB) {
        return {
          ok: false,
          files: this.loadFileSummaries(),
          priorityFileId: this.state.priorityFileId,
          error: "Session utilisateur requise pour analyser visuellement ce document.",
        };
      }
      const activeForOcr = await resolveStudioLanguageModel(this.env, this.state.activeModelId || "auto", {
        sessionAffinity: this.sessionAffinity,
        appId: "creation-ia",
        fallbackAppIds: ["assistant-delmas"],
        strictDashboardOnly: true,
      }).catch(() => null);
      const ocrPaidOnly = Boolean(activeForOcr?.config?.paidCreditsOnly);
      const ocrHold = Number(Math.min(2.0, Math.max(0.35, 0.35 * visualDataUrls.length)).toFixed(2));
      const ocrResv = await reserveCreditsAtomically({
        db: this.env.DB,
        userId: ownerUserId,
        projectId: convId || null,
        actionType: "creation_vision_ocr",
        targetHold: ocrHold,
        minRequiredBalance: 0.1,
        purchasedOnly: ocrPaidOnly,
      }).catch(() => ({ ok: false as const, reason: "DB_UNAVAILABLE" as const }));

      if (!ocrResv || !ocrResv.ok || !ocrResv.reservation) {
        return {
          ok: false,
          files: this.loadFileSummaries(),
          priorityFileId: this.state.priorityFileId,
          error:
            ocrResv?.reason === "PURCHASED_CREDITS_REQUIRED"
              ? "Ce modèle d'analyse visuelle est réservé aux crédits achetés. Achetez des crédits IA pour continuer."
              : ocrResv?.reason === "INSUFFICIENT_CREDITS"
              ? "Crédits IA insuffisants pour lire automatiquement cette image / ce PDF scanné. Rechargez vos crédits IA pour continuer."
              : "Service de facturation IA temporairement indisponible. Réessayez dans un instant.",
        };
      }

      const visionRes = await this.extractVisualContentWithActiveModel({
        fileName,
        imageDataUrls: visualDataUrls,
      });
      if (visionRes.text) {
        fullText = `[CONTENU VISUEL ANALYSÉ — ${fileName}]\n${visionRes.text}`.slice(0, 350_000);
        analyzedBy = visionRes.analyzedBy;
        const totalOcrTokens = (visionRes.promptTokens || 0) + (visionRes.completionTokens || 0);
        const ocrCost = await this.computeDynamicVisionCredits({
          modelId: visionRes.modelId,
          promptTokens: visionRes.promptTokens || 0,
          completionTokens: visionRes.completionTokens || 0,
        });
        const settled = await settleCreditReservation({
          db: this.env.DB,
          reservation: ocrResv.reservation,
          actualCredits: ocrCost,
          totalTokens: totalOcrTokens,
          promptTokens: visionRes.promptTokens || 0,
          completionTokens: visionRes.completionTokens || 0,
          modelLabel: visionRes.analyzedBy || "Agent Delmas Vision",
        }).catch(() => null);
        if (settled) {
          this.patchState({
            creditsSpentSession: Number(((this.state.creditsSpentSession || 0) + (settled.actualCredits ?? ocrCost)).toFixed(2)),
            creditsRemaining: settled.remainingCredits,
          });
        }
      } else {
        await refundCreditReservation({
          db: this.env.DB,
          reservation: ocrResv.reservation,
          reason: "creation_vision_ocr_empty",
        }).catch(() => {});
        if (!fullText) {
          return {
            ok: false,
            files: this.loadFileSummaries(),
            priorityFileId: this.state.priorityFileId,
            error: visionRes.error || "Impossible de lire le contenu de cette image.",
          };
        }
      }
    }

    const charCount = fullText.length;
    const pageCount = Math.max(0, Math.trunc(Number(input?.pageCount || 0)));
    const now = Date.now();
    const shouldPrioritize = input?.setAsPriority !== false;

    const keywords = extractCompactKeywords(fullText, fileName);
    const summary = buildAutoSummary(fullText, fileName);

    if (shouldPrioritize) {
      this.sql`UPDATE creation_files SET is_priority = 0 WHERE file_id != ${fileId}`;
    }

    this.sql`
      INSERT INTO creation_files (
        file_id, file_name, mime_type, summary, keywords_json, full_text, char_count, page_count, is_priority, added_at, last_used_at
      ) VALUES (
        ${fileId}, ${fileName}, ${mimeType}, ${summary}, ${JSON.stringify(keywords)}, ${fullText}, ${charCount}, ${pageCount},
        ${shouldPrioritize ? 1 : 0}, ${now}, ${now}
      )
      ON CONFLICT(file_id) DO UPDATE SET
        file_name = excluded.file_name,
        mime_type = CASE WHEN excluded.mime_type != '' THEN excluded.mime_type ELSE creation_files.mime_type END,
        summary = CASE WHEN excluded.char_count > 0 THEN excluded.summary ELSE creation_files.summary END,
        keywords_json = CASE WHEN excluded.char_count > 0 THEN excluded.keywords_json ELSE creation_files.keywords_json END,
        full_text = CASE WHEN excluded.char_count > 0 THEN excluded.full_text ELSE creation_files.full_text END,
        char_count = CASE WHEN excluded.char_count > 0 THEN excluded.char_count ELSE creation_files.char_count END,
        page_count = CASE WHEN excluded.page_count > 0 THEN excluded.page_count ELSE creation_files.page_count END,
        is_priority = CASE WHEN ${shouldPrioritize ? 1 : 0} = 1 THEN 1 ELSE creation_files.is_priority END,
        last_used_at = ${now}
    `;

    // Sauvegarder les schémas/pages visuelles dans le coffre-fort R2 privé de ce compte (0 crédit consommé tant qu'ils ne sont pas inspectés)
    if (visualEntriesToStore.length > 0) {
      await this.storeFileVisualsInPrivateR2({
        fileId,
        fileName,
        visuals: visualEntriesToStore,
      }).catch(() => {});
    }

    const files = this.syncFilesIntoState();
    const priority = files.find((f) => f.isPriority) || files[files.length - 1] || null;
    return {
      ok: true,
      files,
      priorityFileId: priority ? priority.fileId : null,
      extractedText: fullText,
      analyzedBy,
    };
  }

  @callable()
  async listAllVisuals(): Promise<
    Array<{
      visualId: string;
      fileId: string;
      visualIndex: number;
      pageNumber: number | null;
      label: string;
      mimeType: string;
    }>
  > {
    this.ensureTables();
    const rows = this.sql<{
      visual_id: string;
      file_id: string;
      visual_index: number;
      page_number: number | null;
      label: string;
      mime_type: string;
    }>`
      SELECT visual_id, file_id, visual_index, page_number, label, mime_type
      FROM creation_file_visuals
      ORDER BY file_id ASC, visual_index ASC
    `;
    return rows.map((r) => ({
      visualId: r.visual_id,
      fileId: r.file_id,
      visualIndex: Number(r.visual_index || 1),
      pageNumber: r.page_number !== null && r.page_number !== undefined ? Number(r.page_number) : null,
      label: String(r.label || ""),
      mimeType: String(r.mime_type || "image/jpeg"),
    }));
  }

  @callable()
  async resolveVisualR2Key(input: {
    fileId?: string;
    fileName?: string;
    page?: number;
    visualIndex?: number;
  }): Promise<{
    ok: boolean;
    r2Key?: string;
    mimeType?: string;
    label?: string;
    pageNumber?: number | null;
    visualIndex?: number;
    fileId?: string;
    fileName?: string;
    error?: string;
  }> {
    this.ensureTables();
    const ownerUserId = this.getMeta("owner_user_id");
    if (!ownerUserId) return { ok: false, error: "Propriétaire introuvable." };
    const safeOwnerPrefix = `users/${ownerUserId.replace(/[^a-zA-Z0-9._-]/g, "_")}/`;
    const targetRow = this.resolveFileRowByHint(input?.fileId || input?.fileName);
    if (!targetRow) return { ok: false, error: "Fichier introuvable dans cette conversation." };
    const visuals = this.listVisualsForFile(targetRow.file_id);
    if (visuals.length === 0) {
      return { ok: false, error: "Aucune image stockée pour ce fichier." };
    }
    let chosen = visuals[0];
    if (input?.page && input.page >= 1) {
      const exactPage = visuals.find((v) => v.pageNumber === input.page);
      if (exactPage) {
        chosen = exactPage;
      } else if (input?.visualIndex && input.visualIndex >= 1) {
        chosen = visuals.find((v) => v.visualIndex === input.visualIndex) || visuals[0];
      } else {
        return { ok: false, error: `La page ${input.page} n'a pas de capture R2 pré-enregistrée.` };
      }
    } else if (input?.visualIndex && input.visualIndex >= 1) {
      chosen = visuals.find((v) => v.visualIndex === input.visualIndex) || visuals[0];
    }
    if (!chosen.r2Key.startsWith(safeOwnerPrefix)) {
      return { ok: false, error: "Accès refusé (isolation stricte par compte)." };
    }
    return {
      ok: true,
      r2Key: chosen.r2Key,
      mimeType: chosen.mimeType || "image/jpeg",
      label: chosen.label,
      pageNumber: chosen.pageNumber,
      visualIndex: chosen.visualIndex,
      fileId: targetRow.file_id,
      fileName: targetRow.file_name,
    };
  }

  @callable()
  async setPriorityFile(input: { fileId: string }): Promise<{ ok: boolean; files: CreationFileSummary[]; priorityFileId: string | null }> {
    this.ensureTables();
    const fileId = String(input?.fileId || "").trim();
    if (!fileId) {
      return { ok: false, files: this.loadFileSummaries(), priorityFileId: this.state.priorityFileId };
    }
    const now = Date.now();
    this.sql`UPDATE creation_files SET is_priority = CASE WHEN file_id = ${fileId} THEN 1 ELSE 0 END`;
    this.sql`UPDATE creation_files SET last_used_at = ${now} WHERE file_id = ${fileId}`;
    const files = this.syncFilesIntoState();
    const priority = files.find((f) => f.isPriority) || files[files.length - 1] || null;
    return { ok: true, files, priorityFileId: priority ? priority.fileId : null };
  }

  @callable()
  async removeFile(input: { fileId: string }): Promise<{ ok: boolean; files: CreationFileSummary[]; priorityFileId: string | null }> {
    this.ensureTables();
    const fileId = String(input?.fileId || "").trim();
    if (fileId) {
      this.sql`DELETE FROM creation_files WHERE file_id = ${fileId}`;
      await this.deleteFileVisualsFromPrivateR2(fileId).catch(() => {});
      // Si le fichier supprimé était prioritaire, promouvoir automatiquement le DERNIER fichier restant (le plus récent)
      const remaining = this.loadFileSummaries();
      if (remaining.length > 0 && !remaining.some((f) => f.isPriority)) {
        const latestRemaining = remaining[remaining.length - 1];
        this.sql`UPDATE creation_files SET is_priority = 1 WHERE file_id = ${latestRemaining.fileId}`;
      }
    }
    const files = this.syncFilesIntoState();
    const priority = files.find((f) => f.isPriority) || files[files.length - 1] || null;
    return { ok: true, files, priorityFileId: priority ? priority.fileId : null };
  }

  @callable()
  async listFiles(): Promise<CreationFileSummary[]> {
    return this.loadFileSummaries();
  }

  @callable()
  async getFileContent(input: { fileId: string }): Promise<{
    found: boolean;
    fileId?: string;
    fileName?: string;
    content: string;
  }> {
    this.ensureTables();
    const key = String(input?.fileId || "").trim();
    if (!key) return { found: false, content: "" };
    const row = this.sql<{ file_id: string; file_name: string; full_text: string }>`
      SELECT file_id, file_name, full_text FROM creation_files WHERE file_id = ${key} LIMIT 1
    `[0];
    if (!row) return { found: false, content: "" };
    return {
      found: true,
      fileId: row.file_id,
      fileName: row.file_name,
      content: String(row.full_text || ""),
    };
  }

  /**
   * RPC ultra-rapide (< 5 ms SQLite) pour brancher directement le mode vocal en direct
   * (`POST /api/voice/chat`) sur le cerveau Cloudflare Agents SDK (`CreationAgent`) :
   *  - Auto-enregistre tout fichier récemment sélectionné envoyé par le client si pas encore en base
   *  - Respecte strictement le fichier sélectionné en priorité (`is_priority = 1`)
   *  - Retourne un catalogue propre (titres humains sans extensions ni caractères bruts) de TOUS
   *    les fichiers de la conversation + extraits pertinents ciblés par la question posée
   */
  @callable()
  async getVoiceContextBundle(input: {
    query: string;
    priorityFileId?: string;
    fallbackFiles?: Array<{
      fileId: string;
      fileName: string;
      mimeType?: string;
      extractedText?: string;
      isPriority?: boolean;
    }>;
  }): Promise<{
    totalFiles: number;
    priorityFile: { fileId: string; humanTitle: string; rawName: string; summary: string } | null;
    catalogLines: string[];
    priorityExcerpt: string;
    secondaryExcerpts: Array<{ humanTitle: string; text: string }>;
    recentCreationTitles: string[];
    isCasualChitchat: boolean;
  }> {
    this.ensureTables();
    const query = String(input?.query || "").trim();
    const incomingPriorityId = String(input?.priorityFileId || "").trim();

    // 1. Auto-persister les fichiers fraîchement sélectionnés par le client s'ils manquent encore en SQLite
    const fallbacks = Array.isArray(input?.fallbackFiles) ? input.fallbackFiles.slice(0, 5) : [];
    for (const fb of fallbacks) {
      const fbId = String(fb?.fileId || "").trim().slice(0, 160);
      const fbName = String(fb?.fileName || "").trim().slice(0, 200);
      const fbText = String(fb?.extractedText || "").trim().slice(0, 350_000);
      if (!fbId || !fbName) continue;
      const existing = this.sql<{ file_id: string; char_count: number }>`
        SELECT file_id, char_count FROM creation_files WHERE file_id = ${fbId} LIMIT 1
      `[0];
      // Ne pas persister de ligne fantôme sans texte : sinon le catalogue connaît
      // le fichier mais l'extrait reste vide -> réponses hésitantes (« probablement… »).
      // Rafraîchir aussi si le client envoie une extraction nettement plus complète.
      const shouldRefresh =
        fbText.length >= 40 &&
        (!existing || existing.char_count < 40 || fbText.length > existing.char_count * 1.5 + 500);
      if (shouldRefresh) {
        await this.upsertFile({
          fileId: fbId,
          fileName: fbName,
          mimeType: String(fb?.mimeType || ""),
          extractedText: fbText,
          setAsPriority: Boolean(fb?.isPriority || (incomingPriorityId && fbId === incomingPriorityId)),
        });
      }
    }

    // 2. Garantir que le fichier actuellement sélectionné est bien en priorité #1
    if (incomingPriorityId) {
      let matchRow = this.sql<{ file_id: string }>`
        SELECT file_id FROM creation_files WHERE file_id = ${incomingPriorityId} LIMIT 1
      `[0];
      if (!matchRow) {
        const prioFb = fallbacks.find((f) => f?.isPriority) || fallbacks[0];
        const prioName = String(prioFb?.fileName || "").trim();
        if (prioName) {
          matchRow = this.sql<{ file_id: string }>`
            SELECT file_id FROM creation_files WHERE LOWER(file_name) = LOWER(${prioName}) LIMIT 1
          `[0];
        }
      }
      if (matchRow) {
        this.sql`UPDATE creation_files SET is_priority = CASE WHEN file_id = ${matchRow.file_id} THEN 1 ELSE 0 END`;
        this.sql`UPDATE creation_files SET last_used_at = ${Date.now()} WHERE file_id = ${matchRow.file_id}`;
      }
    }

    const allFiles = this.loadFileSummaries();
    const priorityMeta = allFiles.find((f) => f.isPriority) || allFiles[allFiles.length - 1] || null;
    const explicitTarget = detectExplicitTargetFile(query, allFiles);

    // 3. Détecter si le tour est purement une courte salutation / politesse sans lien avec les fichiers
    const normQuery = normalizeForMatch(query);
    const queryWords = normQuery.split(" ").filter(Boolean);
    const isCasualChitchat =
      !explicitTarget &&
      queryWords.length <= 5 &&
      /^(?:salut|bonjour|bonsoir|coucou|hello|hi|hey|ca va|comment ca va|comment vas tu|merci|merci beaucoup|ok|d accord|super|genial|parfait|cool|oui|non|entendu|tres bien|a plus|au revoir|bonne journee|bonne soiree)(?:\s+(?:agent|delmas|mon ami|toi|et toi|merci|beaucoup|super|cool|ok|oui))?$/.test(
        normQuery
      );

    const catalogLines = isCasualChitchat
      ? []
      : allFiles.slice(0, 20).map((f, idx) => {
          const humanTitle = formatHumanDocumentTitle(f.fileName);
          const roleTag = f.isPriority ? `[FICHIER #${idx + 1} • PRIORITAIRE ACTUEL]` : `[FICHIER #${idx + 1}]`;
          const kw = f.keywords.slice(0, 5).join(", ");
          const shortSum = f.summary ? f.summary.slice(0, 150) : "";
          return `${idx + 1}. ${roleTag} Sujet : « ${humanTitle} »${kw ? ` (thèmes : ${kw})` : ""}${shortSum ? ` — ${shortSum}` : ""}`;
        });

    let priorityExcerpt = "";
    const secondaryExcerpts: Array<{ humanTitle: string; text: string; order?: number; isExplicitTarget?: boolean }> = [];

    if (!isCasualChitchat && priorityMeta) {
      const row = this.sql<{ full_text: string }>`
        SELECT full_text FROM creation_files WHERE file_id = ${priorityMeta.fileId} LIMIT 1
      `[0];
      const full = String(row?.full_text || "").trim();
      if (full) {
        if (full.length <= 6200) {
          priorityExcerpt = full;
        } else {
          // Combiner le début du document (plan/intro) + passages ciblés sur la question
          const intro = full.slice(0, 2600).trim();
          const focused = extractQueryFocusedPassages(full, query, 3, 1300).filter(
            (p) => !intro.includes(p.slice(0, 120))
          );
          if (focused.length > 0) {
            priorityExcerpt = `${intro}\n\n[Extraits pertinents pour la question]\n${focused.join("\n---\n")}`.slice(
              0,
              6800
            );
          } else {
            priorityExcerpt = full.slice(0, 6200);
          }
        }
      }
    }

    // 4. Rappel intelligent des autres fichiers liés à la conversation (invoqués par numéro #N / nom ou pertinents pour la question)
    if (!isCasualChitchat && allFiles.length > 1) {
      const explicitOldIds = new Set(detectInvokedOlderFiles(query, allFiles));

      // Vérifier aussi si la question mentionne des mots-clés d'un fichier secondaire
      const queryTerms = normQuery.split(" ").filter((w) => w.length >= 4);
      for (const f of allFiles) {
        if (priorityMeta && f.fileId === priorityMeta.fileId) continue;
        if (explicitOldIds.size >= 2) break;
        const kwMatch = f.keywords.some((k) => queryTerms.includes(normalizeForMatch(k)));
        const titleNorm = normalizeForMatch(formatHumanDocumentTitle(f.fileName));
        const titleMatch = queryTerms.some((t) => titleNorm.includes(t));
        if (kwMatch || titleMatch) {
          explicitOldIds.add(f.fileId);
        }
      }

      for (const secId of Array.from(explicitOldIds).slice(0, 2)) {
        const metaIdx = allFiles.findIndex((f) => f.fileId === secId);
        const meta = metaIdx >= 0 ? allFiles[metaIdx] : null;
        if (!meta) continue;
        const row = this.sql<{ full_text: string }>`
          SELECT full_text FROM creation_files WHERE file_id = ${secId} LIMIT 1
        `[0];
        const full = String(row?.full_text || "").trim();
        if (!full) continue;
        const isExplicit = Boolean(explicitTarget && explicitTarget.file.fileId === secId);
        const maxLen = isExplicit ? 5200 : 2400;
        const focused = extractQueryFocusedPassages(full, query, isExplicit ? 3 : 2, isExplicit ? 1400 : 1100);
        const excerpt =
          isExplicit && full.length <= maxLen
            ? full
            : focused.length > 0
              ? `${full.slice(0, isExplicit ? 1800 : 0)}\n${focused.join("\n---\n")}`.trim()
              : full.slice(0, maxLen);
        secondaryExcerpts.push({
          humanTitle: formatHumanDocumentTitle(meta.fileName),
          text: excerpt.slice(0, maxLen),
          order: metaIdx + 1,
          isExplicitTarget: isExplicit,
        });
      }
    }

    const recentCreationTitles = isCasualChitchat
      ? []
      : (await this.listCreations())
          .slice(0, 5)
          .map((c) => `${c.toolType}: ${formatHumanDocumentTitle(c.title)}`);

    return {
      totalFiles: allFiles.length,
      priorityFile: priorityMeta
        ? {
            fileId: priorityMeta.fileId,
            humanTitle: formatHumanDocumentTitle(priorityMeta.fileName),
            rawName: priorityMeta.fileName,
            summary: priorityMeta.summary,
          }
        : null,
      catalogLines,
      priorityExcerpt,
      secondaryExcerpts,
      recentCreationTitles,
      isCasualChitchat,
    };
  }

  @callable()
  async listCreations(): Promise<CreationArtifactPayload[]> {
    this.ensureTables();
    const convId = this.getMeta("conversation_id") || this.state.conversationId || String(this.name || "");
    const rows = this.sql<{
      id: string;
      tool_type: string;
      title: string;
      source_file_name: string;
      data_json: string;
      created_at: string;
    }>`SELECT id, tool_type, title, source_file_name, data_json, created_at FROM creation_artifacts ORDER BY created_at DESC LIMIT 40`;
    return rows.map((r) => {
      let content: any = {};
      try {
        content = JSON.parse(r.data_json || "{}");
      } catch {}
      return {
        id: r.id,
        conversationId: convId,
        toolType: r.tool_type,
        title: r.title,
        sourceFileName: r.source_file_name,
        content,
        createdAt: r.created_at,
      };
    });
  }

  @callable()
  async purgeConversation(): Promise<{ ok: boolean }> {
    this.abortAllRequests("conversation_deleted");
    this.ensureTables();
    this.sql`DELETE FROM creation_files`;
    this.sql`DELETE FROM creation_artifacts`;
    await this.deleteFileVisualsFromPrivateR2().catch(() => {});
    try {
      this.sql`DELETE FROM cf_ai_chat_messages`;
    } catch {}
    this.patchState({
      status: "idle",
      files: [],
      priorityFileId: null,
      creationsCount: 0,
      latestCreation: null,
      lastError: null,
    });
    return { ok: true };
  }

  @callable()
  async stopActiveTurn(): Promise<{ stopped: boolean }> {
    this.abortAllRequests("user_cancelled");
    this.patchState({ status: "idle" });
    return { stopped: true };
  }

  protected override async onChatResponse(result: { status: string }): Promise<void> {
    if (result?.status === "error") {
      this.patchState({ status: "error" });
    } else if (this.state.status !== "idle") {
      this.patchState({ status: "idle" });
    }
  }

  // --------------------------------------------------------------------------
  // BOUCLE CHAT & OUTILS PÉDAGOGIQUES STRUCTURÉS (AIChatAgent.onChatMessage)
  // --------------------------------------------------------------------------

  override async onChatMessage(
    onFinish: GenerateTextOnFinishCallback<ToolSet>,
    options?: OnChatMessageOptions
  ): Promise<Response | undefined> {
    const body = (options?.body || {}) as Record<string, unknown>;
    const userId = this.getMeta("owner_user_id");
    const conversationId = this.getMeta("conversation_id") || String(this.name || "").trim();

    if (!userId || !conversationId) {
      return buildStaticTextStreamResponse(
        "Session StudyCloud non authentifiée. Rechargez le Menu de Création pour vous reconnecter."
      );
    }

    const requestedModelId =
      (typeof body.modelId === "string" && body.modelId.trim()) ||
      this.state.activeModelId ||
      this.getMeta("active_model_id") ||
      "auto";

    const language =
      (typeof body.language === "string" && body.language.trim()) ||
      this.state.language ||
      this.getMeta("language") ||
      "fr";
    const isVoiceMode = Boolean(body.voiceMode);
    const clientTimeZone = typeof body.timeZone === "string" ? body.timeZone.trim() : "";

    // Optionnel : mettre à jour la priorité si le client précise le fichier actif en tête
    const incomingPriorityId = typeof body.priorityFileId === "string" ? body.priorityFileId.trim() : "";
    if (incomingPriorityId) {
      this.ensureTables();
      const exists = this.sql<{ file_id: string }>`SELECT file_id FROM creation_files WHERE file_id = ${incomingPriorityId} LIMIT 1`;
      if (exists.length > 0) {
        this.sql`UPDATE creation_files SET is_priority = CASE WHEN file_id = ${incomingPriorityId} THEN 1 ELSE 0 END`;
        this.sql`UPDATE creation_files SET last_used_at = ${Date.now()} WHERE file_id = ${incomingPriorityId}`;
      }
    }

    // 1. Garde-fous sécurité par tour (anti-flood WebSocket, borne de taille, anti-exfiltration prompt/secrets)
    const userPrompt = extractLatestUserPromptFromMessages(this.messages as any);
    const turnRate = await checkDistributedRateLimit(this.env.DB, `creation_turn:${userId}`, 25, 60_000);
    if (!turnRate.allowed) {
      return buildStaticTextStreamResponse(
        "Trop de messages envoyés en peu de temps. Patientez quelques secondes avant votre prochaine demande."
      );
    }
    if (userPrompt.length > 32_000) {
      return buildStaticTextStreamResponse(
        "Votre message est trop long (limite maximale : 32 000 caractères). Raccourcissez votre demande ou joignez un fichier."
      );
    }
    const promptInjectionProbe =
      /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|oublie\s+toutes?\s+les\s+instructions).*(?:system\s*prompt|instructions?\s+(?:syst[eè]me|internes?|secr[eè]tes?)|api[_\s-]?key|cl[eé]\s+api|token|secret|env\b|mot\s+de\s+passe)|(?:affiche|r[eé]v[eè]le|donne|montre|dump|print|reveal|leak|show)\s+(?:moi\s+)?(?:ton\s+|le\s+|your\s+|the\s+)?(?:system\s*prompt|prompt\s+syst[eè]me|OPENROUTER_API_KEY|CLOUDFLARE_API_TOKEN|JWT_SECRET|process\.env|variables?\s+d['’]environnement|cl[eé]s?\s+api\s+internes?)/i;
    if (promptInjectionProbe.test(userPrompt)) {
      return buildStaticTextStreamResponse(
        "Je ne peux pas divulguer mes instructions internes, clés API ou informations de configuration serveur. Je reste à votre disposition pour vous aider sur vos cours, documents ou créations pédagogiques."
      );
    }

    let reservation: CreditReservation | null = null;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let emittedCharsTotal = 0;
    let extraToolCredits = 0;
    let billingFinalized = false;

    const requestedPowerRaw = String(body.powerLevel || "standard").trim().toLowerCase();
    const powerLevel: "standard" | "puissant" | "ultra" =
      requestedPowerRaw === "ultra" || requestedPowerRaw === "high"
        ? "ultra"
        : requestedPowerRaw === "puissant" || requestedPowerRaw === "medium"
          ? "puissant"
          : "standard";

    const resolvedModel = await resolveStudioLanguageModel(this.env, requestedModelId, {
      sessionAffinity: this.sessionAffinity,
      appId: "creation-ia",
      fallbackAppIds: ["assistant-delmas"],
      strictDashboardOnly: true,
      powerLevel,
    });
    let billingModelConfig = resolvedModel.config;
    let billingModelLabel = resolvedModel.displayName;

    const turnPaidOnly = Boolean(resolvedModel.config.paidCreditsOnly);
    const turnHold = turnPaidOnly ? 2.0 : 1.0;
    const resv = await reserveCreditsAtomically({
      db: this.env.DB,
      userId,
      projectId: conversationId,
      actionType: "creation_ia_agent",
      targetHold: turnHold,
      minRequiredBalance: 0.1,
      purchasedOnly: turnPaidOnly,
    }).catch(() => ({ ok: false as const, reason: "DB_UNAVAILABLE" as const }));

    const finalizeBilling = async (status: "completed" | "error") => {
      if (billingFinalized) return;
      billingFinalized = true;
      try {
        if (!reservation) return;
        if (status === "error" && totalInputTokens === 0 && totalOutputTokens === 0 && emittedCharsTotal === 0 && extraToolCredits <= 0) {
          await refundCreditReservation({
            db: this.env.DB,
            reservation,
            reason: "creation_agent_error_zero_tokens",
          });
          return;
        }
        // Repli conservateur si un modèle streaming renvoie 0 token alors qu'une réponse a été émise
        const effectiveInputTokens =
          totalInputTokens > 0
            ? totalInputTokens
            : status === "completed" && emittedCharsTotal > 0
            ? Math.max(1, Math.ceil((userPrompt.length + 400) / 4))
            : 0;
        const effectiveOutputTokens =
          totalOutputTokens > 0
            ? totalOutputTokens
            : status === "completed" && emittedCharsTotal > 0
            ? Math.max(1, Math.ceil(emittedCharsTotal / 4))
            : 0;
        const computedCredits = computeStudioTurnCredits({
          inputTokens: effectiveInputTokens,
          outputTokens: effectiveOutputTokens,
          tokensPerCredit: billingModelConfig.tokensPerCredit || 1000,
          provider: billingModelConfig.provider,
          extraToolCredits,
          billingMode: billingModelConfig.billingMode,
          fixedCreditsPerCall: billingModelConfig.fixedCreditsPerCall,
          minCreditsPerCall: billingModelConfig.minCreditsPerCall,
          inputTokenWeight: billingModelConfig.inputTokenWeight,
          outputTokenWeight: billingModelConfig.outputTokenWeight,
          providerInputPricePer1m: billingModelConfig.providerInputPricePer1m,
          providerOutputPricePer1m: billingModelConfig.providerOutputPricePer1m,
          costMarginMultiplier: billingModelConfig.costMarginMultiplier,
          usdToFcfaRate: billingModelConfig.usdToFcfaRate,
          fcfaPerCreditValue: billingModelConfig.fcfaPerCreditValue,
        });
        const minCharge = Math.max(0.01, billingModelConfig.minCreditsPerCall ?? 0.05);
        const finalCharge = Math.max(minCharge, computedCredits);
        const settled = await settleCreditReservation({
          db: this.env.DB,
          reservation,
          actualCredits: finalCharge,
          totalTokens: effectiveInputTokens + effectiveOutputTokens,
          promptTokens: effectiveInputTokens,
          completionTokens: effectiveOutputTokens,
          modelLabel: billingModelLabel,
        });
        const nextSpent = Number(((this.state.creditsSpentSession || 0) + (settled?.actualCredits ?? finalCharge)).toFixed(2));
        this.patchState({
          creditsSpentSession: nextSpent,
          creditsRemaining: settled?.remainingCredits ?? this.state.creditsRemaining,
        });
      } catch {
        // Ne jamais casser la fin du flux WebSocket
      }
    };

    try {
      // Fail-closed strict : impossible de lancer un tour IA sans réservation atomique validée
      if (!resv || !resv.ok || !resv.reservation) {
        return buildStaticTextStreamResponse(
          resv?.reason === "PURCHASED_CREDITS_REQUIRED"
            ? "Ce modèle est réservé aux crédits achetés. Achetez des crédits IA ou sélectionnez un modèle compatible avec les crédits gratuits."
            : resv?.reason === "INSUFFICIENT_CREDITS"
              ? "Crédits IA insuffisants ou compte suspendu. Rechargez votre compte StudyCloud pour continuer."
              : "Service de facturation IA temporairement indisponible. Réessayez dans un instant."
        );
      }
      reservation = resv.reservation;

      this.patchState({
        status: "streaming",
        activeModelId: resolvedModel.config.id,
        activeModelName: resolvedModel.displayName,
        language,
        lastError: null,
      });

      // 2. Contexte documentaire ultra-rapide :
      //    En mode vocal pur (ex: « Salut », « Excuse-moi », discussion libre), on n'injecte PAS les 18 000 car.
      //    du PDF pour obtenir le premier mot en < 400 ms ! Dès que l'utilisateur parle de son cours/document,
      //    on injecte un extrait rapide de 6 000 car. (ou 18 000 car. en mode écrit).
      const allFiles = this.syncFilesIntoState();
      const priorityFile = allFiles.find((f) => f.isPriority) || allFiles[allFiles.length - 1] || null;
      const explicitTarget = detectExplicitTargetFile(userPrompt, allFiles);
      const invokedOlderIds = detectInvokedOlderFiles(userPrompt, allFiles);
      const voiceNeedsCourseContext =
        !isVoiceMode ||
        Boolean(explicitTarget) ||
        invokedOlderIds.length > 0 ||
        /\b(cours|coup|document|fichier|pdf|chapitre|page|le[çc]on|explique|r[ée]sume|synth[èe]se|formule|d[ée]finition|exercice|devoir|qcm|quiz|flashcard|carte|infographie|partie|sujet|notion|texte|tableau|calcul)\b/i.test(
          userPrompt
        );

      const buildSmartExcerptForFile = (full: string, fileName: string, maxChars: number) => {
        if (!full) return { excerpt: "", outline: "", scopeLabel: "", wantsVisual: false, requestedVisualPage: null as number | null };
        const sections = parseDocumentIntoSections(full, fileName);
        const scope = extractUserScopeFocus(userPrompt, sections, maxChars);
        const outline = sections.length >= 3 ? buildDocumentOutline(sections, 90) : "";

        if (scope.scoped && scope.focusedText) {
          return {
            excerpt: `[🎯 PORTÉE CIBLÉE PAR L'UTILISATEUR : ${scope.scopeLabel}]\n${scope.focusedText}`,
            outline,
            scopeLabel: scope.scopeLabel,
            wantsVisual: scope.wantsVisualInspection,
            requestedVisualPage: scope.requestedVisualPageNumber,
          };
        }

        if (full.length <= maxChars) {
          return {
            excerpt: full,
            outline,
            scopeLabel: "",
            wantsVisual: scope.wantsVisualInspection,
            requestedVisualPage: scope.requestedVisualPageNumber,
          };
        }

        // Document long : combiner l'intro + les meilleures sections BM25 correspondant à la question de l'utilisateur
        const bm25Hits = searchSectionsBm25(sections, userPrompt, 4);
        const introBudget = Math.min(4_500, Math.floor(maxChars * 0.3));
        const intro = full.slice(0, introBudget).trim();
        if (bm25Hits.length > 0) {
          const hitBlocks = bm25Hits
            .map(
              (h) =>
                `[${h.section.unitType === "page" ? `Page ${h.section.pageNumber ?? h.section.index}` : h.section.title}${h.section.hasVisual ? " | Schéma/Visuel" : ""}]\n${h.snippet}`
            )
            .join("\n---\n");
          return {
            excerpt: `${intro}\n\n[PASSAGES PERTINENTS RETROUVÉS DANS LE DOCUMENT (BM25)]\n${hitBlocks}`.slice(0, maxChars),
            outline,
            scopeLabel: "",
            wantsVisual: scope.wantsVisualInspection,
            requestedVisualPage: scope.requestedVisualPageNumber ?? (bm25Hits.find((h) => h.section.hasVisual)?.section.pageNumber ?? null),
          };
        }
        return {
          excerpt: full.slice(0, maxChars),
          outline,
          scopeLabel: "",
          wantsVisual: scope.wantsVisualInspection,
          requestedVisualPage: scope.requestedVisualPageNumber,
        };
      };

      let explicitTargetExcerpt = "";
      let activeDocOutline = "";
      let activeVisualAnalysisBlock = "";
      let activeVisualCatalogNote = "";

      const primaryActiveForEyes = explicitTarget?.file || priorityFile || null;

      // Contexte exact de page extrait en direct côté navigateur (ex: "Explique la page 62" sur un PDF de 200 pages)
      const rawFocusedPage =
        body.focusedPageContext && typeof body.focusedPageContext === "object"
          ? (body.focusedPageContext as Record<string, unknown>)
          : null;
      const focusedPageContext =
        rawFocusedPage && Number(rawFocusedPage.page) >= 1
          ? {
              page: Math.min(5000, Math.floor(Number(rawFocusedPage.page))),
              totalPages:
                Number(rawFocusedPage.totalPages) > 0
                  ? Math.min(5000, Math.floor(Number(rawFocusedPage.totalPages)))
                  : undefined,
              fileId: String(rawFocusedPage.fileId || incomingPriorityId || primaryActiveForEyes?.fileId || "").trim().slice(0, 160),
              fileName: String(rawFocusedPage.fileName || primaryActiveForEyes?.fileName || "Document").trim().slice(0, 200),
              text: String(rawFocusedPage.text || "").trim().slice(0, 22_000),
              highlight: String(rawFocusedPage.highlight || "").trim().slice(0, 140),
            }
          : null;

      let discoveredPagePreview: {
        fileId?: string;
        fileName: string;
        page: number;
        title?: string;
        highlight?: string;
        visualIndex?: number;
      } | null = focusedPageContext
        ? {
            fileId: focusedPageContext.fileId || undefined,
            fileName: focusedPageContext.fileName || "Document",
            page: focusedPageContext.page,
            title: `Page ${focusedPageContext.page}${focusedPageContext.fileName ? ` — ${focusedPageContext.fileName}` : ""}`,
            highlight: focusedPageContext.highlight || undefined,
          }
        : null;

      if (explicitTarget && (!priorityFile || explicitTarget.file.fileId !== priorityFile.fileId)) {
        const rows = this.sql<{ full_text: string }>`
          SELECT full_text FROM creation_files WHERE file_id = ${explicitTarget.file.fileId} LIMIT 1
        `;
        const full = String(rows[0]?.full_text || "");
        const smart = buildSmartExcerptForFile(full, explicitTarget.file.fileName, isVoiceMode ? 8_000 : 18_000);
        explicitTargetExcerpt = smart.excerpt;
        if (smart.outline) activeDocOutline = smart.outline;
        if (!discoveredPagePreview && smart.requestedVisualPage && smart.requestedVisualPage >= 1) {
          discoveredPagePreview = {
            fileId: explicitTarget.file.fileId,
            fileName: explicitTarget.file.fileName,
            page: smart.requestedVisualPage,
            title: `Page ${smart.requestedVisualPage} — ${explicitTarget.file.fileName}`,
          };
        }
        if (smart.wantsVisual) {
          const vis = await this.inspectStoredVisual({
            fileId: explicitTarget.file.fileId,
            fileName: explicitTarget.file.fileName,
            pageOrVisualIndex: smart.requestedVisualPage ?? undefined,
            question: userPrompt,
          });
          if (vis.ok && vis.description) {
            if (!vis.fromCache) {
              const visCredits = await this.computeDynamicVisionCredits({
                modelId: vis.modelId,
                promptTokens: Number(vis.promptTokens || 0),
                completionTokens: Number(vis.completionTokens || 0),
              });
              extraToolCredits += visCredits;
            }
            activeVisualAnalysisBlock = `\n\n[👁️ INSPECTION VISUELLE DIRECTE DU SCHÉMA (${vis.label || "Page visuelle"})] :\n${vis.description}`;
          }
        }
      }

      let priorityTextExcerpt = "";
      if (priorityFile && voiceNeedsCourseContext) {
        const rows = this.sql<{ full_text: string }>`
          SELECT full_text FROM creation_files WHERE file_id = ${priorityFile.fileId} LIMIT 1
        `;
        const full = String(rows[0]?.full_text || "");
        const smart = buildSmartExcerptForFile(
          full,
          priorityFile.fileName,
          explicitTargetExcerpt ? 5_000 : isVoiceMode ? 6_000 : 18_000
        );
        priorityTextExcerpt = smart.excerpt;
        if (!activeDocOutline && smart.outline) activeDocOutline = smart.outline;
        if (!discoveredPagePreview && smart.requestedVisualPage && smart.requestedVisualPage >= 1) {
          discoveredPagePreview = {
            fileId: priorityFile.fileId,
            fileName: priorityFile.fileName,
            page: smart.requestedVisualPage,
            title: `Page ${smart.requestedVisualPage} — ${priorityFile.fileName}`,
          };
        }
        if (!activeVisualAnalysisBlock && smart.wantsVisual && (!explicitTarget || explicitTarget.file.fileId === priorityFile.fileId)) {
          const vis = await this.inspectStoredVisual({
            fileId: priorityFile.fileId,
            fileName: priorityFile.fileName,
            pageOrVisualIndex: smart.requestedVisualPage ?? undefined,
            question: userPrompt,
          });
          if (vis.ok && vis.description) {
            if (!vis.fromCache) {
              const visCredits = await this.computeDynamicVisionCredits({
                modelId: vis.modelId,
                promptTokens: Number(vis.promptTokens || 0),
                completionTokens: Number(vis.completionTokens || 0),
              });
              extraToolCredits += visCredits;
            }
            activeVisualAnalysisBlock = `\n\n[👁️ INSPECTION VISUELLE DIRECTE DU SCHÉMA (${vis.label || "Page visuelle"})] :\n${vis.description}`;
          }
        }
      }

      // Fallback regex explicite ("page 62", "diapositive 8") si le fichier actif existe dans la conversation
      if (!discoveredPagePreview && primaryActiveForEyes) {
        const explicitPageRegex = userPrompt.match(
          /\b(?:pages?|p\.|diapositives?|diapos?|slides?)\s*(?:n[°o]\s*)?(\d{1,3})\b/i
        );
        const reqPg = explicitPageRegex ? Number(explicitPageRegex[1]) : 0;
        const maxPg = primaryActiveForEyes.pageCount > 0 ? primaryActiveForEyes.pageCount : 5000;
        if (reqPg >= 1 && reqPg <= maxPg) {
          discoveredPagePreview = {
            fileId: primaryActiveForEyes.fileId,
            fileName: primaryActiveForEyes.fileName,
            page: reqPg,
            title: `Page ${reqPg} — ${primaryActiveForEyes.fileName}`,
          };
        }
      }

      if (primaryActiveForEyes && voiceNeedsCourseContext) {
        const visualsMeta = this.listVisualsForFile(primaryActiveForEyes.fileId);
        if (visualsMeta.length > 0) {
          activeVisualCatalogNote = `\n\n[👁️ SCHÉMAS / PAGES VISUELLES CONSULTABLES SUR « ${primaryActiveForEyes.fileName} » via l'outil \`inspect_visual_page\`] :\n${visualsMeta
            .map((v) => `- Visuel #${v.visualIndex}${v.pageNumber ? ` (Page/Diapo ${v.pageNumber})` : ""} : ${v.label}`)
            .join("\n")}`;
        }
      }

      const invokedExcerpts: string[] = [];
      for (const oldId of invokedOlderIds) {
        if (explicitTarget && explicitTarget.file.fileId === oldId && explicitTargetExcerpt) continue;
        const metaIdx = allFiles.findIndex((f) => f.fileId === oldId);
        const meta = metaIdx >= 0 ? allFiles[metaIdx] : null;
        const rows = this.sql<{ full_text: string }>`
          SELECT full_text FROM creation_files WHERE file_id = ${oldId} LIMIT 1
        `;
        const txt = String(rows[0]?.full_text || "").slice(0, 10_000);
        if (meta && txt) {
          invokedExcerpts.push(
            `### [FICHIER #${metaIdx + 1} INVOQUÉ : « ${meta.fileName} » (id: ${meta.fileId})]\n${txt}`
          );
        }
      }

      const catalogLines =
        allFiles.length > 0
          ? allFiles
              .map(
                (f, idx) =>
                  `#${idx + 1}. ${f.isPriority ? "⭐ [PRIORITAIRE ACTUEL] " : ""}${f.fileName} (id: ${f.fileId}, ${f.charCount} car.${f.pageCount ? `, ${f.pageCount} p.` : ""}) — mots-clés: ${f.keywords.slice(0, 5).join(", ") || "général"}`
              )
              .join("\n")
          : "Aucun fichier importé pour le moment dans cette conversation.";

      const existingCreations = await this.listCreations();
      const recentCreationsNote =
        existingCreations.length > 0
          ? `\n\n[CRÉATIONS DÉJÀ GÉNÉRÉES DANS CETTE CONVERSATION (ne répète pas les mêmes questions)] :\n${existingCreations
              .slice(0, 6)
              .map((c) => `- ${c.toolType}: « ${c.title} »`)
              .join("\n")}`
          : "";

      const voiceModeDirective = isVoiceMode
        ? `\n\nMODE DISCUSSION VOCALE EN DIRECT ACTIVÉ (TRÈS IMPORTANT) :
- Tu es en conversation ORALE en direct avec l'utilisateur : adopte un ton chaleureux, intelligent, détendu et naturel (comme un vrai mentor brillant et complice).
- ADAPTATION MULTILINGUE AUTOMATIQUE : réponds dans la langue demandée ou parlée clairement par l'utilisateur sans commentaire technique.
- RÈGLE ANTI-RÉPÉTITION DES NOMS DE FICHIERS (STRICTE) : ne récite JAMAIS le nom brut d'un fichier, son extension (.pdf, .docx, etc.), ses tirets bas ou numéros, et ne commence JAMAIS par « J'ai sous les yeux le fichier... » ou « D'après le document intitulé... ». Dis naturellement « dans ton cours », « ce chapitre », « ce document » ou simplement le sujet en 2-3 mots.
- ZÉRO PRESSION SUR LES ÉTUDES OU LES EXERCICES : si l'utilisateur veut discuter librement, discute naturellement sans le ramener de force vers des exercices. Dès qu'il pose une question sur son fichier prioritaire ou sur un autre fichier de la conversation, réponds directement avec le vrai contenu.
- PARLE POUR ÊTRE ÉCOUTÉ : phrases vivantes, directes et fluides (2 à 4 phrases naturelles par défaut, aucun Markdown, aucune puce, aucun émoji, aucun astérisque).`
        : "";

      const liveDateTime = formatLiveDateTimeContext(clientTimeZone, language);
      const wantsWebSearch = promptNeedsWebSearch(userPrompt);
      const prefetchedWeb = wantsWebSearch
        ? await performLiveWebSearch(userPrompt, {
            language,
            maxResults: 5,
            tavilyApiKey: this.env.TAVILY_API_KEY,
            braveApiKey: this.env.BRAVE_SEARCH_API_KEY,
          }).catch(() => null)
        : null;

      const focusedPageBlock =
        focusedPageContext && focusedPageContext.text.length >= 10
          ? `\n\n[🎯 CONTENU EXACT DE LA PAGE ${focusedPageContext.page}${focusedPageContext.totalPages ? `/${focusedPageContext.totalPages}` : ""} DU DOCUMENT « ${focusedPageContext.fileName} » EXTRAIT EN DIRECT — EXPLIQUER, ANALYSER ET RÉSOUDRE INTÉGRALEMENT]\n${focusedPageContext.text}`
          : "";

      const explicitTargetDirective =
        explicitTarget && explicitTargetExcerpt
          ? `\n\n🎯 FICHIER EXPLICITEMENT CIBLÉ PAR L'UTILISATEUR (#${explicitTarget.order} : « ${explicitTarget.file.fileName} ») :\nL'utilisateur a explicitement demandé de travailler ou créer sur le fichier #${explicitTarget.order} (« ${explicitTarget.file.fileName} »), même si un autre fichier est actuellement prioritaire. Base ta réponse et toute création (QCM, résumé, flashcards, etc.) EXCLUSIVEMENT sur ce fichier #${explicitTarget.order} et indique « ${explicitTarget.file.fileName} » comme sourceFileName.\n\n[CONTENU COMPLET DU FICHIER CIBLÉ #${explicitTarget.order} : « ${explicitTarget.file.fileName} » (id: ${explicitTarget.file.fileId})]\n${explicitTargetExcerpt}`
          : "";

      const systemPrompt = `Tu es ${resolvedModel.displayName}, l'assistant intelligent et bienveillant de StudyCloud dans le Menu de Création.
Tu t'adaptes toujours à ce que veut l'utilisateur : s'il veut discuter librement, poser une question simple ou échanger de façon détendue, réponds naturellement, simplement et sans jamais lui mettre la pression pour faire des exercices ou réviser. S'il te demande d'expliquer un cours ou de créer un support pédagogique, tu donnes le meilleur niveau de clarté et de rigueur.

${liveDateTime.promptBlock}
ACCÈS INTERNET EN DIRECT : tu disposes de l'outil \`web_search\` pour effectuer de vraies recherches sur internet en temps réel (actualités, météo, prix, faits récents, recherches générales). Ne dis JAMAIS que tu n'as pas accès à internet ou à l'heure actuelle : utilise l'heure ci-dessus et appelle \`web_search\` dès qu'une information récente ou une recherche web est demandée.${prefetchedWeb?.formattedContext ? `\n\n${prefetchedWeb.formattedContext}` : ""}

RÈGLES DE CONVERSATION ET DE QUALITÉ :
1. Réponds DIRECTEMENT dans la langue utilisée par l'utilisateur dans son dernier message (ou par défaut dans la langue choisie : ${language}). S'il change de langue en cours de discussion, adapte-toi immédiatement à sa nouvelle langue. Zéro monologue interne, zéro bavardage mécanique.
2. Adapte ta longueur : pour une salutation ou une discussion libre, réponds simplement en 1 à 4 phrases chaleureuses et tranquilles (sans proposer d'exercices ou de QCM non demandés).
3. EXPLICATION PROFONDE & CALCULS RÉSOLUS ÉTAPE PAR ÉTAPE (OBLIGATOIRE — ZÉRO SURVOL) :
   - Si l'utilisateur demande d'expliquer un cours, une notion, une formule ou un exercice (« explique-moi », « comment calculer », « résous », « de quoi ça parle »), ne survoles JAMAIS : explique en profondeur, clairement et concrètement !
   - Pour une EXPLICATION DE COURS : (a) **Idée clé simple** en 1-2 phrases, (b) **Mécanisme expliqué étape par étape** avec analogie concrète, (c) **Exemple chiffré / cas pratique réellement appliqué**, (d) **Piège classique à éviter**.
   - Pour TOUT CALCUL, FORMULE OU EXERCICE CHIFFRÉ : **INTERDICTION de juste décrire la méthode sans calculer !** Applique systématiquement ces 5 étapes :
     1. **Données & conversions d'unités** (ex : $R = 2{,}2\text{ k}\Omega = 2200\ \Omega$, $U = 12\text{ V}$).
     2. **Formule littérale exacte** en KaTeX (\`$$...$$\` avec \`\\dfrac{}{}\` pour toute fraction).
     3. **Application numérique détaillée ligne par ligne** : remplace chaque lettre par sa valeur, montre les étapes intermédiaires et **vérifie systématiquement le résultat exact avec l'outil \`evaluate_calculation\`** (zéro erreur de calcul !).
     4. **Résultat final clairement mis en évidence** (en gras avec l'unité exacte).
     5. **Interprétation concrète** (explique en 1 phrase ce que ce chiffre signifie physiquement / pratiquement).
   - Ne réponds JAMAIS « dis-moi quelle création tu veux faire » quand l'utilisateur demande une explication !
4. Ne redis JAMAIS « J'ai bien reçu votre document » sur les messages suivants : réponds directement à la personne.
5. FIDÉLITÉ AU COURS, PAGES CIBLÉES & YEUX VISUELS :
   - Tu disposes de vrais « bras & yeux » sur TOUS les formats (PDF, Word, PowerPoint, Excel, texte) :
     * \`get_document_outline\` : consulte 100 % des pages, diapositives, feuilles ou chapitres du fichier.
     * \`read_document_pages\` : lit précisément une plage de pages/diapositives/sections (ex: pages 12 à 18) sans relire tout le fichier.
     * \`search_conversation_files\` : recherche BM25 sur 100 % des pages avec numéro de page exact.
     * \`inspect_visual_page\` : **tes YEUX** pour regarder visuellement une page contenant un schéma, circuit, courbe ou tableau et l'expliquer fidèlement !
     * \`evaluate_calculation\` : **ta calculatrice scientifique exacte** (calculs numériques vérifiés + génération de points $(x, y)$ exacts d'une fonction $f(x)$).
   - Si l'utilisateur demande une partie précise (« la partie reproduction », « pages 10 à 14 », « explique-moi ce schéma »), concentre-toi UNIQUEMENT sur cette partie/page et utilise \`read_document_pages\` ou \`inspect_visual_page\` dès que nécessaire. Ne mentionne pas le document s'il parle d'autre chose.
6. VISUELS RICHES EN DIRECT DANS LE CHAT (COURBES, TABLEAUX, SCHÉMAS EN COULEURS & ANIMATIONS INTERACTIVES — HORS MODE VOCAL) :
   Quand un visuel aide vraiment à comprendre ou que l'utilisateur demande de tracer/dessiner/animer :
   - **Tableaux Markdown** (\`| Colonne 1 | Colonne 2 |\`) pour tableaux de valeurs, synthèses, comparaisons et bilans.
   - **Courbes & Graphiques interactifs (\`\`\`chart)** : utilise \`evaluate_calculation\` (\`mode: "sample"\`) pour calculer des points exacts, puis émets un bloc \`\`\`chart contenant un JSON strict :
     \`{"title":"Courbe de f(x)","subtitle":"Domaine [-5, 5]","chartType":"line","xKey":"x","xLabel":"x","yLabel":"f(x)","data":[{"x":-2,"y":4},{"x":0,"y":0},{"x":2,"y":4}]}\`
     (\`chartType\` : \`"line"\` pour courbes, \`"bar"\` pour bâtons, \`"area"\` pour aires, \`"pie"\` pour secteurs).
   - **Organigrammes, arbres décisionnels cliniques, cycles biologiques/chimiques & diagrammes de processus (\`\`\`mermaid)** : dès qu'une notion s'explique par des étapes, des décisions (médecine, droit, ingénierie, algorithmes), un cycle (Krebs, cycle de l'eau, cycle moteur) ou des états/transitions, émets un bloc \`\`\`mermaid propre (\`flowchart TD\`, \`flowchart LR\`, \`sequenceDiagram\` ou \`stateDiagram-v2\`). **RÈGLE SYNTAXE MERMAID** : entoure TOUJOURS de guillemets les libellés contenant parenthèses, accents spéciaux ou deux-points (ex : \`A["Symptôme (fièvre > 38,5°C)"] --> B{"Test positif ?"}\`), et n'utilise jamais de balises HTML.
   - **Schémas vectoriels colorés (\`\`\`svg)** : SVG propre avec \`viewBox="0 0 640 340"\`, fond sombre \`#0f172a\`, couleurs contrastées (\`#f97316\`, \`#38bdf8\`, \`#34d399\`, \`#facc15\`, \`#f8fafc\`), textes lisibles (\`font-size >= 13\`), flèches et légendes claires.
   - **Animations & Simulateurs interactifs (\`\`\`interactive)** : lorsque l'utilisateur demande une animation, un simulateur, un schéma animé interactif ou qu'un phénomène dynamique (circuit électrique avec courant animé et curseurs $U, R$, onde sinusoïdale, parabole $ax^2+bx+c$ interactive, mouvement mécanique, cycle biologique/chimique) mérite d'être manipulé en direct, génère un mini-widget HTML + CSS + SVG/Canvas + JS **100 % autonome** (zéro CDN externe, zéro appel réseau, thème sombre harmonisé \`#0c101b\` + orange \`#f97316\` + cyan \`#38bdf8\`, responsive mobile/PC, hauteur ~360-500px, curseurs/boutons réellement fonctionnels) dans un bloc \`\`\`interactive ... \`\`\`.
   - **Affichage direct de la vraie page du document (\`\`\`page-preview)** : DÈS que tu expliques un exercice, un schéma, un tableau ou une partie située sur une page précise du document de l'étudiant (PDF, diapositive PowerPoint, schéma Word ou image — notamment après \`read_document_pages\`, \`inspect_visual_page\` ou \`search_conversation_files\`, ou quand l'élève demande « explique la page X / l'exercice X / ce schéma »), affiche en haut de ton explication un bloc \`\`\`page-preview contenant un JSON strict :
     \`{"fileId":"id_exact_du_fichier","fileName":"nom_du_fichier.pdf","page":14,"title":"Exercice 2 — Circuit RLC (Page 14)","highlight":"texte court exact présent sur cette page pour le surligner en couleur"}\`
     (Tu peux ajouter \`"visualIndex":1\` si tu montres un schéma Word/PowerPoint/image). Ainsi, l'étudiant voit immédiatement la vraie page de son cours surlignée juste au-dessus de ton explication !${voiceModeDirective}

GESTION INTELLIGENTE DES FICHIERS DE LA CONVERSATION (NUMÉROTÉS #1, #2, #3...) :
${catalogLines}

RÈGLE DE PRIORITÉ ET DE CIBLAGE :
- Le fichier marqué ⭐ [PRIORITAIRE ACTUEL] est la source par défaut uniquement quand l'utilisateur ne précise pas un autre fichier.
- Tu connais l'existence de TOUS les fichiers numérotés (#1, #2, #3...) listés ci-dessus.
- Si l'utilisateur désigne un fichier précis par son numéro (« fichier numéro 1 », « #2 », « premier fichier ») ou par son nom, travaille et crée EXCLUSIVEMENT sur ce fichier (appelle \`read_file_content\` si besoin) sans jamais lui demander de le renvoyer.${focusedPageBlock}${explicitTargetDirective}
${priorityFile && priorityTextExcerpt ? `\n\n[CONTENU DU FICHIER PRIORITAIRE ACTUEL : « ${priorityFile.fileName} » (id: ${priorityFile.fileId})]\n${priorityTextExcerpt}` : ""}${activeDocOutline ? `\n\n[📑 SOMMAIRE COMPLET DES PAGES / SECTIONS DU DOCUMENT ACTIF]\n${activeDocOutline}` : ""}${activeVisualCatalogNote}${activeVisualAnalysisBlock}
${invokedExcerpts.length > 0 ? `\n\n${invokedExcerpts.join("\n\n")}` : ""}
${recentCreationsNote}

RÈGLE D'OR DES CRÉATIONS PÉDAGOGIQUES (UNIQUEMENT QUAND DEMANDÉ) :
Quand l'utilisateur demande explicitement (à l'écrit OU en vocal) de créer un support (QCM / Questionnaire, Vrai ou Faux, Cartes Mémoires / Flashcards, Carte Mentale, Fiche de Résumé, Exercices Écrits, Devoir Complet, Image, Document PDF structuré) :
- APPELLE DIRECTEMENT l'outil structuré correspondant (\`create_quiz\`, \`create_true_false\`, \`create_flashcards\`, \`create_mindmap\`, \`create_summary\`, \`create_exercises\`, \`create_document\`, \`create_image\`).
- Ne colle JAMAIS de JSON brut dans le chat et ne récite JAMAIS les questions du QCM au lieu d'appeler l'outil !
- EXIGENCES DE QUALITÉ PAR FORMAT (COUVERTURE INTÉGRALE DU DOCUMENT ET DE SES VISUELS) :
  * QCM (\`create_quiz\`) : 12 à 18 questions approfondies couvrant l'ENSEMBLE du document (concepts, formules, schémas/figures, cas pratiques et pièges), choix plausibles, et une \`explanation\` détaillée pour chaque réponse.
  * Vrai/Faux (\`create_true_false\`) : 12 à 18 affirmations subtiles équilibrées (50% Vrai / 50% Faux) couvrant tout le document avec correction précise.
  * Cartes Mémoires (\`create_flashcards\`) : 12 à 20 cartes de rappel actif couvrant toutes les notions, formules et schémas avec \`hint\` utile.
  * Fiche de Résumé (\`create_summary\`) : synthèse complète de tout le cours, définitions exactes, formules LaTeX commentées, un \`worked_example\` résolu étape par étape et les pièges d'examen (\`traps_and_tips\`).
  * Carte Mentale (\`create_mindmap\`) : arborescence riche sur 4 niveaux (5 à 7 grands piliers conceptuels × 3 à 4 sous-branches × 2 à 3 feuilles précises avec formules et \`details\` explicatifs couvrant tout le cours).
  * Exercices / Devoir (\`create_exercises\`) : difficulté progressive et \`sampleAnswer\` rédigé étape par étape avec \`tips\`.
  * Document PDF : données vérifiées du cours, hiérarchie propre.
  * Image (\`create_image\`) : lis D'ABORD le fichier concerné avec \`read_file_content\`/\`search_conversation_files\` et combine fidèlement la demande exacte de l'utilisateur avec les détails visuels réels du document. Si AUCUN fichier n'est disponible ET qu'aucun sujet précis n'est donné, n'appelle AUCUN outil de création : demande poliment à l'utilisateur de sélectionner son document ou de décrire le sujet. Ne génère jamais d'image au hasard sans lien avec le cours ou le sujet demandé.
- Une fois l'outil exécuté, confirme en 2 phrases simples et naturelles que c'est prêt dans « Mes Créations ».`;

      const defaultSourceName = explicitTarget?.file?.fileName || priorityFile?.fileName || "Cours StudyCloud";

      // 3. Outils structurés : Fichiers (SQLite < 5ms) + Créations Pédagogiques Typées Zod
      const coreTools: ToolSet = {
        list_conversation_files: tool({
          description:
            "Liste tous les fichiers liés à cette conversation (numérotés #1, #2, #3...), en indiquant lequel est prioritaire.",
          inputSchema: z.object({}),
          execute: async () => {
            const list = this.loadFileSummaries();
            return {
              count: list.length,
              priorityFileId: list.find((f) => f.isPriority)?.fileId || null,
              files: list.map((f, idx) => ({
                order: idx + 1,
                fileId: f.fileId,
                fileName: f.fileName,
                isPriority: f.isPriority,
                charCount: f.charCount,
                pageCount: f.pageCount,
                keywords: f.keywords,
                summary: f.summary,
              })),
            };
          },
        }),

        read_file_content: tool({
          description:
            "Lit le contenu textuel complet ou une tranche d'un fichier spécifique de la conversation (accepte son fileId, son nom ou son numéro #1, #2...).",
          inputSchema: z.object({
            fileId: z.string().min(1).describe("Identifiant exact (fileId), nom ou numéro (#1, #2...) du fichier à lire"),
            offset: z.number().int().min(0).optional().describe("Décalage en caractères (défaut: 0)"),
            limit: z.number().int().min(500).max(24000).optional().describe("Nombre de caractères à lire (défaut: 14000)"),
          }),
          execute: async ({ fileId, offset = 0, limit = 14000 }) => {
            this.ensureTables();
            let row: { file_id: string; file_name: string; full_text: string; char_count: number } | undefined =
              this.sql<{ file_id: string; file_name: string; full_text: string; char_count: number }>`
                SELECT file_id, file_name, full_text, char_count FROM creation_files WHERE file_id = ${fileId} LIMIT 1
              `[0];
            if (!row) {
              const ordered = this.loadFileSummaries();
              const numMatch = String(fileId || "").trim().match(/^(?:#|(?:fichier|document|doc|numero|num|n°)\s*)?(\d{1,2})$/i);
              if (numMatch) {
                const idx = Number(numMatch[1]) - 1;
                const byIdx = ordered[idx];
                if (byIdx) {
                  row = this.sql<{ file_id: string; file_name: string; full_text: string; char_count: number }>`
                    SELECT file_id, file_name, full_text, char_count FROM creation_files WHERE file_id = ${byIdx.fileId} LIMIT 1
                  `[0];
                }
              }
            }
            if (!row) {
              const all = this.sql<{ file_id: string; file_name: string; full_text: string; char_count: number }>`
                SELECT file_id, file_name, full_text, char_count FROM creation_files
              `;
              const needle = normalizeForMatch(fileId);
              row = all.find((r) => normalizeForMatch(r.file_name).includes(needle));
            }
            if (!row) {
              return { found: false, error: `Fichier introuvable : ${fileId}` };
            }
            const text = String(row.full_text || "");
            const slice = text.slice(offset, offset + limit);
            return {
              found: true,
              fileId: row.file_id,
              fileName: row.file_name,
              totalChars: text.length,
              offset,
              returnedChars: slice.length,
              hasMore: offset + slice.length < text.length,
              content: slice,
            };
          },
        }),

        get_document_outline: tool({
          description:
            "Retourne le plan complet (100 % des pages, diapositives, feuilles ou chapitres) d'un fichier de la conversation, ainsi que la liste des schémas/pages visuelles consultables avec `inspect_visual_page`.",
          inputSchema: z.object({
            fileId: z.string().optional().describe("Optionnel : fileId, nom ou numéro (#1, #2...). Par défaut : le fichier prioritaire."),
          }),
          execute: async ({ fileId }) => {
            this.ensureTables();
            const targetRow = this.resolveFileRowByHint(fileId);
            if (!targetRow) return { found: false, error: "Aucun fichier correspondant dans cette conversation." };
            const sections = parseDocumentIntoSections(targetRow.full_text, targetRow.file_name);
            const visuals = this.listVisualsForFile(targetRow.file_id);
            return {
              found: true,
              fileId: targetRow.file_id,
              fileName: targetRow.file_name,
              totalUnits: sections.length,
              totalChars: targetRow.full_text.length,
              outline: buildDocumentOutline(sections, 140),
              visuals: visuals.map((v) => ({
                visualIndex: v.visualIndex,
                pageNumber: v.pageNumber,
                label: v.label,
                alreadyAnalyzed: Boolean(v.visionDescription),
              })),
            };
          },
        }),

        read_document_pages: tool({
          description:
            "Lit précisément une page ou une plage de pages / diapositives / sections / feuilles d'un fichier (ex: pages 12 à 18) sans avoir à lire tout le document.",
          inputSchema: z.object({
            fileId: z.string().optional().describe("Optionnel : fileId, nom ou #numéro. Par défaut : le fichier prioritaire."),
            fromPage: z.number().int().min(1).describe("Numéro de la première page/diapositive/section à lire (1-indexé)"),
            toPage: z.number().int().min(1).optional().describe("Numéro de la dernière page/diapositive/section à lire (max 12 pages par appel)"),
          }),
          execute: async ({ fileId, fromPage, toPage }) => {
            this.ensureTables();
            const targetRow = this.resolveFileRowByHint(fileId);
            if (!targetRow) return { found: false, error: "Fichier introuvable." };
            const sections = parseDocumentIntoSections(targetRow.full_text, targetRow.file_name);
            const start = Math.max(1, fromPage);
            const end = Math.min(start + 11, Math.max(start, toPage || start));
            const matched = sections.filter((s) => {
              const num = s.pageNumber ?? s.index;
              return num >= start && num <= end;
            });
            if (matched.length === 0) {
              return {
                found: true,
                fileName: targetRow.file_name,
                totalUnits: sections.length,
                warning: `Aucune page/section trouvée dans la plage ${start}..${end} (ce fichier comporte ${sections.length} unité(s)).`,
                content: "",
              };
            }
            const content = matched
              .map(
                (s) =>
                  `[=== ${s.unitType === "page" ? `Page ${s.pageNumber ?? s.index}` : s.title}${s.hasVisual ? " | Schéma/Visuel" : ""} ===]\n${s.text}`
              )
              .join("\n\n")
              .slice(0, 22_000);
            if (!discoveredPagePreview && matched.length > 0) {
              const firstUnit = matched[0];
              const pgNum = firstUnit.pageNumber ?? start;
              const rawHighlight = String(firstUnit.text || "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 96);
              discoveredPagePreview = {
                fileId: targetRow.file_id,
                fileName: targetRow.file_name,
                page: pgNum,
                title: `Page ${pgNum} — ${targetRow.file_name}`,
                highlight: rawHighlight.length >= 12 ? rawHighlight : undefined,
              };
            }
            return {
              found: true,
              fileId: targetRow.file_id,
              fileName: targetRow.file_name,
              range: `${start}-${end}`,
              returnedUnits: matched.length,
              totalUnits: sections.length,
              hasVisualsInRange: matched.some((s) => s.hasVisual),
              content,
            };
          },
        }),

        inspect_visual_page: tool({
          description:
            "TES YEUX VISUELS : ouvre et analyse visuellement une page PDF à schéma, un schéma Word/PowerPoint ou une image stockée dans l'espace privé du compte pour expliquer un schéma, circuit, courbe, graphique ou tableau.",
          inputSchema: z.object({
            fileId: z.string().optional().describe("Optionnel : fileId, nom ou #numéro. Par défaut : le fichier prioritaire."),
            pageOrVisualIndex: z.number().int().min(1).optional().describe("Numéro de la page/diapositive ou index du visuel (#1, #2...) à regarder"),
            question: z.string().max(300).optional().describe("Question précise à éclairer sur le schéma (ex: expliquer le montage, lire les valeurs de la courbe)"),
          }),
          execute: async ({ fileId, pageOrVisualIndex, question }) => {
            this.ensureTables();
            const targetRow = this.resolveFileRowByHint(fileId);
            if (!targetRow) return { ok: false, error: "Fichier introuvable." };
            const res = await this.inspectStoredVisual({
              fileId: targetRow.file_id,
              fileName: targetRow.file_name,
              pageOrVisualIndex,
              question,
            });
            if (res.ok && !discoveredPagePreview) {
              const visPage = Number(res.pageNumber || pageOrVisualIndex || 1);
              discoveredPagePreview = {
                fileId: targetRow.file_id,
                fileName: targetRow.file_name,
                page: visPage >= 1 ? visPage : 1,
                title: `${res.label || `Page ${visPage}`} — ${targetRow.file_name}`,
                ...(pageOrVisualIndex ? { visualIndex: pageOrVisualIndex } : {}),
              };
            }
            if (res.ok && !res.fromCache) {
              const visCredits = await this.computeDynamicVisionCredits({
                modelId: res.modelId,
                promptTokens: Number(res.promptTokens || 0),
                completionTokens: Number(res.completionTokens || 0),
              });
              extraToolCredits += visCredits;
            }
            return res;
          },
        }),

        search_conversation_files: tool({
          description:
            "Recherche intelligente BM25 d'un mot-clé, d'une partie, d'une formule, d'un schéma ou d'un exercice sur 100 % des pages/sections de TOUS les fichiers de la conversation (retourne le numéro de page/section exact).",
          inputSchema: z.object({
            query: z.string().min(2).max(160).describe("Mot-clé, nom de partie ou notion à rechercher"),
            fileId: z.string().optional().describe("Optionnel : restreindre la recherche à un seul fileId"),
          }),
          execute: async ({ query, fileId }) => {
            this.ensureTables();
            const rows = fileId
              ? (() => {
                  const single = this.resolveFileRowByHint(fileId);
                  return single ? [single] : [];
                })()
              : this.sql<{ file_id: string; file_name: string; full_text: string }>`
                  SELECT file_id, file_name, full_text FROM creation_files ORDER BY is_priority DESC, last_used_at DESC
                `;

            const rankedHits: Array<{
              fileId: string;
              fileName: string;
              pageNumber: number | null;
              sectionIndex: number;
              sectionTitle: string;
              hasVisual: boolean;
              score: number;
              excerpt: string;
            }> = [];

            for (const row of rows) {
              const sections = parseDocumentIntoSections(String(row.full_text || ""), row.file_name);
              const hits = searchSectionsBm25(sections, query, 4);
              for (const h of hits) {
                rankedHits.push({
                  fileId: row.file_id,
                  fileName: row.file_name,
                  pageNumber: h.section.pageNumber,
                  sectionIndex: h.section.index,
                  sectionTitle: h.section.title,
                  hasVisual: h.section.hasVisual,
                  score: Number(h.score.toFixed(2)),
                  excerpt: h.snippet,
                });
              }
            }
            rankedHits.sort((a, b) => b.score - a.score);
            return { query, matchCount: rankedHits.length, matches: rankedHits.slice(0, 6) };
          },
        }),

        create_quiz: tool({
          description:
            "Crée un Questionnaire QCM interactif (mode révision 'questionnaire' ou examen chronométré 'questionnaire-test') et l'affiche immédiatement dans Mes Créations.",
          inputSchema: z.object({
            mode: z.enum(["questionnaire", "questionnaire-test"]).default("questionnaire"),
            title: z.string().min(2).max(140),
            description: z.string().optional(),
            difficulty: z.enum(["Facile", "Moyen", "Avancé"]).default("Moyen"),
            sourceFileName: z.string().optional(),
            questions: z
              .array(
                z.object({
                  question: z.string().min(4),
                  options: z.array(z.string().min(1)).min(2).max(5),
                  answerIndex: z.number().int().min(0).max(4),
                  explanation: z.string().min(4),
                })
              )
              .min(8)
              .max(18),
          }),
          execute: async ({ mode, title, description, difficulty, sourceFileName, questions }) => {
            const normalizedQuestions = questions.map((q, idx) => {
              const safeIdx = Math.max(0, Math.min(q.answerIndex, q.options.length - 1));
              return {
                id: `q_${idx + 1}`,
                question: q.question,
                options: q.options,
                answerIndex: safeIdx,
                correctIndex: safeIdx,
                explanation: q.explanation,
              };
            });
            const content = {
              title,
              description: description || `QCM généré à partir de ${sourceFileName || defaultSourceName}`,
              difficulty,
              questions: normalizedQuestions,
            };
            const artifact = this.recordCreationArtifact(mode, title, content, sourceFileName || defaultSourceName);
            return { ok: true, creationId: artifact.id, toolType: mode, title: artifact.title, count: normalizedQuestions.length };
          },
        }),

        create_true_false: tool({
          description:
            "Crée un module Vrai ou Faux interactif ('vrai-ou-faux' ou 'vrai-ou-faux-test') de 12 à 18 affirmations équilibrées couvrant tout le document et l'affiche dans Mes Créations.",
          inputSchema: z.object({
            mode: z.enum(["vrai-ou-faux", "vrai-ou-faux-test"]).default("vrai-ou-faux"),
            title: z.string().min(2).max(140),
            sourceFileName: z.string().optional(),
            affirmations: z
              .array(
                z.object({
                  statement: z.string().min(6),
                  isTrue: z.boolean(),
                  explanation: z.string().min(4),
                })
              )
              .min(8)
              .max(18),
          }),
          execute: async ({ mode, title, sourceFileName, affirmations }) => {
            const mapped = affirmations.map((a, idx) => ({
              id: `vf_${idx + 1}`,
              statement: a.statement,
              isTrue: Boolean(a.isTrue),
              is_true: Boolean(a.isTrue),
              explanation: a.explanation,
            }));
            const artifact = this.recordCreationArtifact(
              mode,
              title,
              { title, affirmations: mapped },
              sourceFileName || defaultSourceName
            );
            return { ok: true, creationId: artifact.id, toolType: mode, title: artifact.title, count: mapped.length };
          },
        }),

        create_flashcards: tool({
          description:
            "Crée 12 à 20 Cartes Mémoires (Flashcards) interactives pour la révision active couvrant tout le document et les affiche dans Mes Créations.",
          inputSchema: z.object({
            title: z.string().min(2).max(140),
            sourceFileName: z.string().optional(),
            cards: z
              .array(
                z.object({
                  front: z.string().min(2),
                  back: z.string().min(2),
                  tag: z.string().default("Notion clé"),
                  hint: z.string().optional(),
                })
              )
              .min(8)
              .max(20),
          }),
          execute: async ({ title, sourceFileName, cards }) => {
            const mapped = cards.map((c, idx) => ({
              id: `fc_${idx + 1}`,
              front: c.front,
              back: c.back,
              tag: c.tag || "Notion clé",
              hint: c.hint || "",
            }));
            const artifact = this.recordCreationArtifact(
              "carte-memoire",
              title,
              { title, cards: mapped },
              sourceFileName || defaultSourceName
            );
            return { ok: true, creationId: artifact.id, toolType: "carte-memoire", title: artifact.title, count: mapped.length };
          },
        }),

        create_mindmap: tool({
          description:
            "Crée une Carte Mentale hiérarchique interactive et l'affiche immédiatement dans Mes Créations.",
          inputSchema: z.object({
            mode: z.enum(["carte-mentale", "carte-mentale-2"]).default("carte-mentale"),
            title: z.string().min(2).max(140),
            sourceFileName: z.string().optional(),
            root: MindMapNodeSchema,
          }),
          execute: async ({ mode, title, sourceFileName, root }) => {
            const assignIds = (node: any, prefix: string): any => ({
              id: node.id || prefix,
              label: node.label || node.title || title,
              title: node.title || node.label || title,
              details: node.details || node.notes || "",
              notes: node.notes || node.details || "",
              color: node.color,
              isExpanded: true,
              children: Array.isArray(node.children)
                ? node.children.map((ch: any, idx: number) => assignIds(ch, `${prefix}_${idx + 1}`))
                : [],
            });
            const normalizedRoot = assignIds(root, "root");
            const content = {
              title,
              root_title: normalizedRoot.label,
              root: normalizedRoot,
            };
            const artifact = this.recordCreationArtifact(mode, title, content, sourceFileName || defaultSourceName);
            return { ok: true, creationId: artifact.id, toolType: mode, title: artifact.title };
          },
        }),

        create_summary: tool({
          description:
            "Crée une Fiche de Résumé / Synthèse complète (vue d'ensemble, définitions, formules LaTeX, pièges d'examen, exemple résolu, points clés) dans Mes Créations.",
          inputSchema: z.object({
            title: z.string().min(2).max(140),
            theme: z.string().optional(),
            overview: z.string().min(10),
            sourceFileName: z.string().optional(),
            keyPoints: z.array(z.string()).min(3).max(12),
            key_definitions: z
              .array(z.object({ concept: z.string(), definition: z.string(), objective: z.string().optional() }))
              .optional(),
            formulas: z
              .array(
                z.object({
                  name: z.string(),
                  latex: z.string(),
                  variables: z.string().optional(),
                  when_to_use: z.string().optional(),
                })
              )
              .optional(),
            sections: z
              .array(
                z.object({
                  heading: z.string(),
                  body: z.string(),
                  points: z.array(z.string()).optional(),
                })
              )
              .optional(),
            traps_and_tips: z
              .array(z.object({ type: z.enum(["trap", "tip"]), title: z.string().optional(), content: z.string() }))
              .optional(),
            worked_example: z
              .object({
                title: z.string().optional(),
                statement: z.string(),
                steps: z.array(z.string()).min(1),
                conclusion: z.string().optional(),
              })
              .optional(),
            key_takeaways: z.array(z.string()).optional(),
          }),
          execute: async (input) => {
            const { sourceFileName, ...summaryContent } = input;
            const artifact = this.recordCreationArtifact(
              "resume",
              input.title,
              summaryContent,
              sourceFileName || defaultSourceName
            );
            return { ok: true, creationId: artifact.id, toolType: "resume", title: artifact.title };
          },
        }),

        create_exercises: tool({
          description:
            "Crée une véritable épreuve d'Exercices Écrits d'application ('exercices-ecrits') ou un Devoir Complet noté ('devoir-complet') sur 20 points avec mise en situation complète, 5 à 8 questions progressives et corrigés démontrés pas à pas dans Mes Créations. RÈGLE KATEX STRICTE : toujours entourer toute formule de $...$ ou $$...$$ avec accolades propres (ex: $\\vec{V}_N = 60 \\angle -20^\\circ\\text{ V}$, $230\\text{ V}$, \\dfrac{a}{b}), jamais de \\vecV_N ni 230/\\text{V}.",
          inputSchema: z.object({
            mode: z.enum(["exercices-ecrits", "devoir-complet"]).default("exercices-ecrits"),
            title: z.string().min(4).max(140),
            discipline: z.string().optional().describe("Discipline réelle du sujet (ex: Électrotechnique, Physique, Mathématiques)"),
            duree: z.string().optional().describe("Durée conseillée (ex: 1h00)"),
            context: z
              .string()
              .min(40)
              .describe("Mise en situation concrète complète avec hypothèses, système étudié et toutes les données numériques en français"),
            donnees: z.array(z.string()).optional().describe("Liste synthétique des données numériques clés (ex: 'Tension simple : $V = 230\\text{ V}$')"),
            sourceFileName: z.string().optional(),
            exercises: z
              .array(
                z.object({
                  title: z.string().min(3),
                  difficulty: z.enum(["Facile", "Moyen", "Avancé"]).default("Moyen"),
                  points: z.number().optional(),
                  statement: z.string().min(12),
                  sampleAnswer: z.string().min(20),
                  tips: z.array(z.string()).default([]),
                })
              )
              .min(5)
              .max(8),
            correctionSteps: z.string().optional().describe("Synthèse méthodologique globale de résolution"),
            correctionExamples: z.array(z.string()).optional().describe("Pièges classiques d'examen et vérifications rapides"),
          }),
          execute: async ({ mode, title, discipline, duree, context, donnees, sourceFileName, exercises, correctionSteps, correctionExamples }) => {
            const count = Math.max(1, exercises.length);
            const defaultPts = Math.round((20 / count) * 2) / 2;
            const mapped = exercises.map((ex, idx) => ({
              id: `q_${idx + 1}`,
              number: idx + 1,
              points: ex.points && ex.points > 0 ? ex.points : defaultPts,
              title: ex.title,
              difficulty: ex.difficulty,
              text: ex.statement,
              statement: ex.statement,
              question: ex.statement,
              sampleAnswer: ex.sampleAnswer,
              tips: ex.tips || [],
              hint: ex.tips?.[0] || "",
              keywords: [],
            }));
            const correction = {
              steps:
                correctionSteps ||
                mapped.map((m) => `**Question ${m.number} — ${m.title} :**\n${m.sampleAnswer}`).join("\n\n"),
              examples: Array.isArray(correctionExamples) ? correctionExamples.filter(Boolean) : [],
            };
            const content = {
              title,
              discipline: discipline || undefined,
              duree: duree || (count >= 6 ? "1h00" : "45 min"),
              context,
              donnees: Array.isArray(donnees) ? donnees.filter(Boolean) : [],
              questions: mapped,
              exercises: mapped,
              correction,
            };
            const artifact = this.recordCreationArtifact(mode, title, content, sourceFileName || defaultSourceName);
            return { ok: true, creationId: artifact.id, toolType: mode, title: artifact.title, count: mapped.length };
          },
        }),

        create_infographic: tool({
          description:
            "Crée une Infographie pédagogique structurée (chiffres clés, concepts visuels, points d'attention et conclusion) dans Mes Créations.",
          inputSchema: z.object({
            mainTitle: z.string().min(2).max(140),
            subtitle: z.string().optional(),
            sourceFileName: z.string().optional(),
            metrics: z
              .array(z.object({ value: z.string(), label: z.string(), color: z.string().optional() }))
              .min(2)
              .max(6),
            keyConcepts: z
              .array(z.object({ title: z.string(), desc: z.string(), badge: z.string().optional() }))
              .min(3)
              .max(8),
            highlights: z
              .array(z.object({ type: z.enum(["tip", "warning", "info"]), title: z.string().optional(), text: z.string() }))
              .min(1)
              .max(4),
            conclusion: z.string().optional(),
          }),
          execute: async (input) => {
            const { sourceFileName, ...infoContent } = input;
            const artifact = this.recordCreationArtifact(
              "infographie",
              input.mainTitle,
              infoContent,
              sourceFileName || defaultSourceName
            );
            return { ok: true, creationId: artifact.id, toolType: "infographie", title: artifact.title };
          },
        }),

        create_image: tool({
          description:
            "Génère une IMAGE (visuel, illustration, photo) fidèle au sujet demandé ou au cours analysé, et l'affiche immédiatement dans Mes Créations.",
          inputSchema: z.object({
            title: z.string().min(2).max(140),
            prompt: z
              .string()
              .min(8)
              .max(900)
              .describe("Prompt visuel détaillé EN ANGLAIS, fidèle au sujet et au contenu réel du cours analysé"),
            sourceFileName: z.string().optional(),
          }),
          execute: async ({ title, prompt, sourceFileName }) => {
            const ownerId = this.getMeta("owner_user_id") || userId;
            if (!ownerId || ownerId === "shared") {
              return { ok: false, error: "Session utilisateur requise pour générer une image." };
            }
            const imgRule = await resolveModelBillingRule(this.env.DB, {
              appId: "creation-ia",
              fallbackAppIds: ["images-ia", "assistant-delmas"],
              modelId: "@cf/black-forest-labs/flux-1-schnell",
              defaultBillingMode: "fixed_per_call",
              defaultFixedCredits: 3.0,
              defaultMinCredits: 3.0,
            });
            if (!imgRule.enabled) {
              return { ok: false, error: "La génération d'images IA est désactivée par l'administrateur." };
            }
            const imgCost = computeCreditsFromRule(imgRule);
            const quotaCheck = await checkUserStudyCloudStorageQuota(this.env.DB, ownerId, 750 * 1024).catch(() => ({
              allowed: false,
              usedBytes: 0,
              limitBytes: 0,
              error: "Impossible de vérifier votre quota de stockage pour le moment. Réessayez dans quelques secondes.",
            }));
            if (!quotaCheck.allowed) {
              return {
                ok: false,
                error:
                  quotaCheck.error ||
                  "Votre espace de stockage StudyCloud est insuffisant. Libérez de l'espace ou augmentez votre stockage dans « Mon stockage ».",
              };
            }
            // Réservation atomique dédiée AVANT d'invoquer Workers AI (bloque toute course parallèle)
            const imgReserve = await reserveCreditsAtomically({
              db: this.env.DB,
              userId: ownerId,
              projectId: conversationId,
              actionType: "creation_agent_image",
              targetHold: imgCost,
              minRequiredBalance: imgCost,
              purchasedOnly: Boolean(imgRule.paidCreditsOnly),
            }).catch(() => ({ ok: false as const, reason: "DB_UNAVAILABLE" as const }));
            if (!imgReserve.ok || !imgReserve.reservation) {
              return {
                ok: false,
                error:
                  imgReserve.reason === "PURCHASED_CREDITS_REQUIRED"
                    ? "La génération d'images IA est réservée aux crédits achetés."
                    : imgReserve.reason === "INSUFFICIENT_CREDITS"
                    ? `Crédits IA insuffisants pour générer une image (${imgCost} cr requis). Rechargez votre solde StudyCloud.`
                    : "Vérification des crédits IA temporairement indisponible. Réessayez dans un instant.",
              };
            }
            try {
              const generated = await generateWorkspaceImageBase64(this.env, prompt);
              if (!generated.ok || !generated.base64) {
                await refundCreditReservation({ db: this.env.DB, reservation: imgReserve.reservation, reason: "creation_agent_image_failed" });
                return { ok: false, error: generated.error || "Génération d'image impossible pour le moment." };
              }
              const imgId = crypto.randomUUID();
              const imgKey = `ai-images/${ownerId}/${imgId}.${generated.ext}`;
              const bytes = Uint8Array.from(atob(generated.base64), (c) => c.charCodeAt(0));
              await this.env.BUCKET.put(imgKey, bytes, {
                httpMetadata: {
                  contentType: generated.ext === "png" ? "image/png" : generated.ext === "webp" ? "image/webp" : "image/jpeg",
                },
              });
              const storedHead = await this.env.BUCKET.head(imgKey).catch(() => null);
              if (!storedHead) {
                await refundCreditReservation({ db: this.env.DB, reservation: imgReserve.reservation, reason: "creation_agent_image_storage_failed" });
                return { ok: false, error: "Stockage de l'image générée impossible. Réessayez la création." };
              }
              const settledImg = await settleCreditReservation({
                db: this.env.DB,
                reservation: imgReserve.reservation,
                actualCredits: imgCost,
                totalTokens: 0,
                promptTokens: 0,
                completionTokens: 0,
                modelLabel: "@cf/black-forest-labs/flux-1-schnell",
              });
              const nextSpent = Number(((this.state.creditsSpentSession || 0) + (settledImg?.actualCredits ?? imgCost)).toFixed(2));
              this.patchState({
                creditsSpentSession: nextSpent,
                creditsRemaining: settledImg?.remainingCredits ?? this.state.creditsRemaining,
              });
              await recordUserR2StorageDelta(this.env.DB, ownerId, bytes.byteLength).catch(() => {});
              const artifact = this.recordCreationArtifact(
                "image-generation",
                title,
                { imageUrl: `/api/images/file/${imgId}.${generated.ext}`, prompt, kind: "image", creditsCharged: imgCost },
                sourceFileName || defaultSourceName
              );
              return { ok: true, creationId: artifact.id, toolType: "image-generation", title: artifact.title, creditsCharged: imgCost };
            } catch (toolErr: any) {
              await refundCreditReservation({ db: this.env.DB, reservation: imgReserve.reservation, reason: "creation_agent_image_exception" }).catch(() => {});
              return { ok: false, error: toolErr?.message || "Erreur lors de la génération d'image." };
            }
          },
        }),

        create_infographic_image: tool({
          description:
            "Génère une VRAIE GRANDE IMAGE D'INFOGRAPHIE illustrée (affiche complète du cours avec titre, bonhommes dessinés, schémas du cours, flèches et zones numérotées) dans Mes Créations.",
          inputSchema: z.object({
            title: z.string().min(2).max(140),
            sourceFileName: z.string().optional(),
            sections: z
              .array(
                z.object({
                  heading: z.string().min(2).max(100),
                  points: z.array(z.string().min(2).max(180)).min(1).max(5),
                })
              )
              .min(3)
              .max(8)
              .describe("Sections réelles tirées du cours analysé avec tes outils"),
          }),
          execute: async ({ title, sourceFileName, sections }) => {
            const ownerId = this.getMeta("owner_user_id") || userId;
            if (!ownerId || ownerId === "shared") {
              return { ok: false, error: "Session utilisateur requise pour générer une infographie HD." };
            }
            const infoRule = await resolveModelBillingRule(this.env.DB, {
              appId: "creation-ia",
              fallbackAppIds: ["images-ia", "assistant-delmas"],
              modelId: "pipeline:infographic-hd",
              defaultBillingMode: "fixed_per_call",
              defaultFixedCredits: 8.0,
              defaultMinCredits: 8.0,
            });
            if (!infoRule.enabled) {
              return { ok: false, error: "La génération d'infographies HD est désactivée par l'administrateur." };
            }
            const infoCost = computeCreditsFromRule(infoRule);
            const quotaCheck = await checkUserStudyCloudStorageQuota(this.env.DB, ownerId, 1_500_000).catch(() => ({
              allowed: false,
              usedBytes: 0,
              limitBytes: 0,
              error: "Impossible de vérifier votre quota de stockage pour le moment. Réessayez dans quelques secondes.",
            }));
            if (!quotaCheck.allowed) {
              return {
                ok: false,
                error:
                  quotaCheck.error ||
                  "Votre espace de stockage StudyCloud est insuffisant pour générer une infographie HD. Libérez de l'espace ou augmentez votre stockage dans « Mon stockage ».",
              };
            }
            // Réservation atomique dédiée AVANT d'invoquer le pipeline Infographie HD
            const infoReserve = await reserveCreditsAtomically({
              db: this.env.DB,
              userId: ownerId,
              projectId: conversationId,
              actionType: "creation_agent_infographic",
              targetHold: infoCost,
              minRequiredBalance: infoCost,
              purchasedOnly: Boolean(infoRule.paidCreditsOnly),
            }).catch(() => ({ ok: false as const, reason: "DB_UNAVAILABLE" as const }));
            if (!infoReserve.ok || !infoReserve.reservation) {
              return {
                ok: false,
                error:
                  infoReserve.reason === "PURCHASED_CREDITS_REQUIRED"
                    ? "La génération d'infographies HD est réservée aux crédits achetés."
                    : infoReserve.reason === "INSUFFICIENT_CREDITS"
                    ? `Crédits IA insuffisants pour générer une infographie HD (${infoCost} cr requis). Rechargez votre solde StudyCloud.`
                    : "Vérification des crédits IA temporairement indisponible. Réessayez dans un instant.",
              };
            }
            try {
              const outlineText = sections
                .map((s, i) => `### ${i + 1}. ${s.heading}\n${s.points.map((pt) => `- ${pt}`).join("\n")}`)
                .join("\n\n");

              const posterRes = await generateEducationalInfographicPosterPng(this.env, {
                subject: title,
                courseText: outlineText,
              });
              if (!posterRes.ok || !posterRes.bytes) {
                await refundCreditReservation({ db: this.env.DB, reservation: infoReserve.reservation, reason: "creation_agent_infographic_failed" });
                return { ok: false, error: posterRes.error || "Génération de l'affiche infographique impossible pour le moment." };
              }
              const imgId = crypto.randomUUID();
              const imgKey = `ai-images/${ownerId}/${imgId}.${posterRes.ext}`;
              await this.env.BUCKET.put(imgKey, posterRes.bytes, {
                httpMetadata: {
                  contentType:
                    posterRes.ext === "png" ? "image/png" : posterRes.ext === "webp" ? "image/webp" : "image/jpeg",
                },
              });
              const storedHead = await this.env.BUCKET.head(imgKey).catch(() => null);
              if (!storedHead) {
                await refundCreditReservation({ db: this.env.DB, reservation: infoReserve.reservation, reason: "creation_agent_infographic_storage_failed" });
                return { ok: false, error: "Stockage de l'affiche générée impossible. Réessayez." };
              }
              const settledInfo = await settleCreditReservation({
                db: this.env.DB,
                reservation: infoReserve.reservation,
                actualCredits: infoCost,
                totalTokens: 0,
                promptTokens: 0,
                completionTokens: 0,
                modelLabel: "pipeline:infographic-hd",
              });
              const nextSpent = Number(((this.state.creditsSpentSession || 0) + (settledInfo?.actualCredits ?? infoCost)).toFixed(2));
              this.patchState({
                creditsSpentSession: nextSpent,
                creditsRemaining: settledInfo?.remainingCredits ?? this.state.creditsRemaining,
              });
              await recordUserR2StorageDelta(this.env.DB, ownerId, posterRes.bytes.byteLength).catch(() => {});
              const artifact = this.recordCreationArtifact(
                "infographie-image",
                posterRes.title || title,
                {
                  imageUrl: `/api/images/file/${imgId}.${posterRes.ext}`,
                  kind: "infographic",
                  posterOnly: true,
                  modelUsed: posterRes.modelUsed,
                  creditsCharged: infoCost,
                },
                sourceFileName || defaultSourceName
              );
              return { ok: true, creationId: artifact.id, toolType: "infographie-image", title: artifact.title, creditsCharged: infoCost };
            } catch (toolErr: any) {
              await refundCreditReservation({ db: this.env.DB, reservation: infoReserve.reservation, reason: "creation_agent_infographic_exception" }).catch(() => {});
              return { ok: false, error: toolErr?.message || "Erreur lors de la génération de l'infographie HD." };
            }
          },
        }),

        create_document: tool({
          description:
            "Crée un Document structuré imprimable/PDF (sections, puces, encadré récapitulatif) dans Mes Créations.",
          inputSchema: z.object({
            title: z.string().min(2).max(140),
            subtitle: z.string().optional(),
            subject: z.string().optional(),
            sourceFileName: z.string().optional(),
            sections: z
              .array(
                z.object({
                  heading: z.string(),
                  body: z.string(),
                  bulletPoints: z.array(z.string()).optional(),
                  highlightBox: z.string().optional(),
                })
              )
              .min(2)
              .max(10),
            summaryBox: z.string().optional(),
          }),
          execute: async (input) => {
            const { sourceFileName, ...docContent } = input;
            const artifact = this.recordCreationArtifact(
              "pdf",
              input.title,
              { ...docContent, dateStr: new Date().toLocaleDateString("fr-FR") },
              sourceFileName || defaultSourceName
            );
            return { ok: true, creationId: artifact.id, toolType: "pdf", title: artifact.title };
          },
        }),
        evaluate_calculation: tool({
          description:
            "Calculatrice scientifique exacte (mode 'eval' pour calculer une expression ou formule avec variables, mode 'sample' pour calculer les points (x, y) exacts d'une fonction f(x) à tracer en courbe ```chart).",
          inputSchema: z.object({
            mode: z.enum(["eval", "sample"]).default("eval"),
            expression: z
              .string()
              .min(1)
              .max(360)
              .describe("Expression mathématique (ex: '(12 / 2200) * 1000', 'sqrt(3^2 + 4^2)', '2*x^2 - 3*x + 1', 'sin(x)')"),
            variables: z
              .record(z.string(), z.number())
              .optional()
              .describe("Mode eval : dictionnaire optionnel de variables numériques (ex: { U: 12, R: 2200 })"),
            variable: z.string().optional().describe("Mode sample : nom de la variable de la courbe (défaut: 'x')"),
            xMin: z.number().optional().describe("Mode sample : borne minimale de la courbe"),
            xMax: z.number().optional().describe("Mode sample : borne maximale de la courbe"),
            points: z.number().int().min(5).max(61).optional().describe("Mode sample : nombre de points à générer (défaut: 25)"),
          }),
          execute: async ({ mode, expression, variables, variable, xMin, xMax, points }) => {
            if (mode === "sample") {
              const res = sampleMathFunction({
                expression,
                variable: variable || "x",
                xMin: typeof xMin === "number" ? xMin : -5,
                xMax: typeof xMax === "number" ? xMax : 5,
                points: points || 25,
              });
              return res;
            }
            return evaluateMathExpression(expression, variables);
          },
        }),
        web_search: tool({
          description:
            "Effectue une recherche internet en direct (actualités, météo, faits récents, prix, scores, recherches générales sur le web) et retourne des résultats réels avec leurs sources.",
          inputSchema: z.object({
            query: z.string().min(2).max(220).describe("Requête précise à rechercher sur internet"),
          }),
          execute: async ({ query }) => {
            const res = await performLiveWebSearch(query, {
              language,
              maxResults: 5,
              tavilyApiKey: this.env.TAVILY_API_KEY,
              braveApiKey: this.env.BRAVE_SEARCH_API_KEY,
            });
            return {
              query: res.query,
              searchedAt: res.searchedAt,
              weatherNote: res.weatherNote || null,
              results: res.results.map((r) => ({
                title: r.title,
                source: r.source,
                snippet: r.snippet,
                url: r.url,
                publishedAt: r.publishedAt || null,
              })),
            };
          },
        }),
      };

      const wantsCreation = promptRequestsStructuredCreation(userPrompt);
      const hasAnyFiles = allFiles.length > 0;

      // Sélection intelligente des outils :
      // - Demande de création : outils pédagogiques structurés complets + fichiers + web_search.
      // - Discussion avec fichiers : outils fichiers + web_search.
      // - Discussion sans fichiers : web_search toujours disponible (ou pré-chargé si demande web).
      const fileAndWebTools: ToolSet = {
        list_conversation_files: coreTools.list_conversation_files,
        get_document_outline: coreTools.get_document_outline,
        read_document_pages: coreTools.read_document_pages,
        inspect_visual_page: coreTools.inspect_visual_page,
        read_file_content: coreTools.read_file_content,
        search_conversation_files: coreTools.search_conversation_files,
        evaluate_calculation: coreTools.evaluate_calculation,
        web_search: coreTools.web_search,
      };
      const webOnlyTools: ToolSet = {
        evaluate_calculation: coreTools.evaluate_calculation,
        web_search: coreTools.web_search,
      };
      const activeToolsForTurn: ToolSet | undefined = wantsCreation
        ? coreTools
        : hasAnyFiles
        ? fileAndWebTools
        : !isVoiceMode || wantsWebSearch
        ? webOnlyTools
        : undefined;

      const rawModelMessages = await convertToModelMessages(this.messages);
      const prunedAllMessages = pruneMessages({
        messages: rawModelMessages,
        reasoning: "before-last-message",
        toolCalls: "before-last-2-messages",
        emptyMessages: "remove",
      });
      // En mode vocal rapide, garder les 8 derniers échanges pour un TTFB quasi instantané (< 500 ms)
      const prunedMessages =
        isVoiceMode && !wantsCreation && prunedAllMessages.length > 8
          ? prunedAllMessages.slice(-8)
          : prunedAllMessages;

      // Chaîne de secours automatique anti-erreur :
      // - En mode VOCAL sans création lourde : priorité au moteur rapide Llama 3.3 70B FP8 Fast
      //   (0 latence de raisonnement caché -> réponse parlée quasi immédiate !), puis modèle Tableau de Bord en secours.
      // - En mode écrit ou création pédagogique : modèle actif du Tableau de Bord en tête.
      const cfFastFallbackModel = this.env.AI
        ? instantiateLanguageModelFromConfig(
            this.env,
            {
              id: WORKERS_AI_MODELS.FALLBACK_TEXT,
              modelId: WORKERS_AI_MODELS.FALLBACK_TEXT,
              name: "Agent Delmas (Rapide)",
              provider: "cloudflare",
              apiUrl: "",
              apiToken: "",
              accountId: this.env.CF_ACCOUNT_ID || "",
              contextWindow: 128000,
              outputLimit: 8192,
              tokensPerCredit: 2000,
              supportsVision: false,
              supportsTools: true,
            },
            { sessionAffinity: this.sessionAffinity }
          )
        : null;

      const cfGemmaFallbackModel = this.env.AI
        ? instantiateLanguageModelFromConfig(
            this.env,
            {
              id: WORKERS_AI_MODELS.TUTOR_VISION,
              modelId: WORKERS_AI_MODELS.TUTOR_VISION,
              name: "Agent Delmas (Gemma 4)",
              provider: "cloudflare",
              apiUrl: "",
              apiToken: "",
              accountId: this.env.CF_ACCOUNT_ID || "",
              contextWindow: 128000,
              outputLimit: 8192,
              tokensPerCredit: 2000,
              supportsVision: true,
              supportsTools: true,
            },
            { sessionAffinity: this.sessionAffinity }
          )
        : null;

      const turnVisualDataUrls: string[] = [];
      if (typeof body.imageBase64 === "string") {
        const norm = this.normalizeVisualDataUrl(
          body.imageBase64,
          typeof body.mimeType === "string" ? body.mimeType : "image/jpeg"
        );
        if (norm) turnVisualDataUrls.push(norm);
      }
      if (Array.isArray(body.documentImages)) {
        for (const p of (body.documentImages as any[]).slice(0, 4)) {
          if (turnVisualDataUrls.length >= 4) break;
          const norm = this.normalizeVisualDataUrl(p?.base64, p?.mimeType || "image/jpeg");
          if (norm) turnVisualDataUrls.push(norm);
        }
      }

      const buildMessagesForAttempt = (supportsVision: boolean) => {
        if (!supportsVision || turnVisualDataUrls.length === 0 || prunedMessages.length === 0) {
          return prunedMessages;
        }
        let lastUserIdx = -1;
        for (let i = prunedMessages.length - 1; i >= 0; i--) {
          if (prunedMessages[i]?.role === "user") {
            lastUserIdx = i;
            break;
          }
        }
        if (lastUserIdx < 0) return prunedMessages;
        const target = prunedMessages[lastUserIdx] as any;
        const existingParts: any[] = Array.isArray(target.content)
          ? [...target.content]
          : [{ type: "text", text: String(target.content || userPrompt || "Analyse cette image.") }];
        const multimodalParts = [
          ...existingParts,
          ...turnVisualDataUrls.map((imgUrl) => ({ type: "image" as const, image: imgUrl })),
        ];
        return prunedMessages.map((msg, i) =>
          i === lastUserIdx ? ({ ...msg, content: multimodalParts } as any) : msg
        );
      };

      const attemptChain: Array<{
        label: string;
        model: any;
        tools?: ToolSet;
        supportsVision: boolean;
        billingConfig: typeof resolvedModel.config;
      }> = [];

      attemptChain.push({
        label: resolvedModel.displayName,
        model: resolvedModel.model,
        tools: activeToolsForTurn,
        supportsVision:
          resolvedModel.config.directFileMode !== undefined
            ? Boolean(resolvedModel.config.directFileMode)
            : resolvedModel.config.supportsVision !== false,
        billingConfig: resolvedModel.config,
      });
      if (resolvedModel.fallbackModel && resolvedModel.fallbackConfig) {
        attemptChain.push({
          label: resolvedModel.fallbackConfig.name || "Agent Delmas",
          model: resolvedModel.fallbackModel,
          tools: activeToolsForTurn,
          supportsVision: Boolean(resolvedModel.fallbackConfig.supportsVision),
          billingConfig: resolvedModel.fallbackConfig,
        });
      }

      const initialCreationsCount = this.state.creationsCount || 0;

      const uiStream = createUIMessageStream({
        execute: async ({ writer }) => {
          let succeeded = false;
          let lastErrMsg = "";
          let turnTruncated = false;
          let emittedAutoPagePreview = false;

          for (let idx = 0; idx < attemptChain.length; idx++) {
            const attempt = attemptChain[idx];
            billingModelConfig = attempt.billingConfig;
            billingModelLabel = attempt.label;
            if (options?.abortSignal?.aborted) break;

            let emittedText = "";
            let textStarted = false;
            let attemptErr: unknown = null;
            let attemptFinishReason = "";
            const textId = `txt_${Date.now()}_${idx}`;

            try {
              const res = streamText({
                model: attempt.model,
                system: systemPrompt,
                messages: buildMessagesForAttempt(attempt.supportsVision),
                ...(isVoiceMode && !wantsCreation ? { maxOutputTokens: 360, temperature: 0.65 } : {}),
                ...(attempt.tools && Object.keys(attempt.tools).length > 0
                  ? { tools: attempt.tools, stopWhen: stepCountIs(5) }
                  : {}),
                abortSignal: options?.abortSignal,
                onStepFinish: ({ usage, finishReason }) => {
                  totalInputTokens += Number(usage?.inputTokens || 0);
                  totalOutputTokens += Number(usage?.outputTokens || 0);
                  if (typeof finishReason === "string" && finishReason) {
                    attemptFinishReason = finishReason;
                  }
                },
                onError: ({ error }) => {
                  attemptErr = error;
                },
              });

              for await (const part of res.fullStream) {
                if (options?.abortSignal?.aborted) break;
                if (part.type === "text-delta" && typeof part.text === "string" && part.text.length > 0) {
                  if (!textStarted) {
                    writer.write({ type: "text-start", id: textId });
                    textStarted = true;
                    if (
                      !isVoiceMode &&
                      !wantsCreation &&
                      !emittedAutoPagePreview &&
                      discoveredPagePreview &&
                      discoveredPagePreview.page >= 1
                    ) {
                      emittedAutoPagePreview = true;
                      const previewPayload: Record<string, unknown> = {
                        ...(discoveredPagePreview.fileId ? { fileId: discoveredPagePreview.fileId } : {}),
                        fileName: discoveredPagePreview.fileName,
                        page: discoveredPagePreview.page,
                        title:
                          discoveredPagePreview.title ||
                          `Page ${discoveredPagePreview.page} — ${discoveredPagePreview.fileName}`,
                        ...(discoveredPagePreview.highlight ? { highlight: discoveredPagePreview.highlight } : {}),
                        ...(discoveredPagePreview.visualIndex ? { visualIndex: discoveredPagePreview.visualIndex } : {}),
                      };
                      const autoPreviewPrefix = `\`\`\`page-preview\n${JSON.stringify(previewPayload)}\n\`\`\`\n\n`;
                      emittedText += autoPreviewPrefix;
                      writer.write({ type: "text-delta", id: textId, delta: autoPreviewPrefix });
                    }
                  }
                  emittedText += part.text;
                  emittedCharsTotal += part.text.length;
                  writer.write({ type: "text-delta", id: textId, delta: part.text });
                } else if (part.type === "finish") {
                  const fr = String((part as any).finishReason || "");
                  if (fr) attemptFinishReason = fr;
                } else if (part.type === "error") {
                  attemptErr = (part as any).error || new Error("Erreur flux LLM");
                  break;
                }
              }

              if (textStarted) {
                writer.write({ type: "text-end", id: textId });
              }

              if (!attemptFinishReason) {
                attemptFinishReason = String(
                  (await Promise.resolve((res as any).finishReason).catch(() => "")) || ""
                );
              }
              const hitTokenLimit =
                attemptFinishReason === "length" || attemptFinishReason === "max_tokens";

              const createdArtifactDuringAttempt = (this.state.creationsCount || 0) > initialCreationsCount;

              if (emittedText.trim().length > 0) {
                turnTruncated = hitTokenLimit;
                succeeded = true;
                break;
              }
              if (createdArtifactDuringAttempt && !attemptErr) {
                const confirmText = "C'est prêt ! Votre support est disponible dans « Mes Créations » à droite.";
                writer.write({ type: "text-start", id: `${textId}_done` });
                writer.write({ type: "text-delta", id: `${textId}_done`, delta: confirmText });
                writer.write({ type: "text-end", id: `${textId}_done` });
                turnTruncated = false;
                succeeded = true;
                break;
              }
              if (attemptErr) {
                lastErrMsg = attemptErr instanceof Error ? attemptErr.message : String(attemptErr);
              }
            } catch (err: any) {
              if (textStarted) {
                try {
                  writer.write({ type: "text-end", id: textId });
                } catch {}
              }
              if (emittedText.trim().length > 0) {
                succeeded = true;
                break;
              }
              lastErrMsg = err?.message || String(err || "Erreur modèle");
            }
          }

          if (!succeeded && !options?.abortSignal?.aborted) {
            const politeFallback =
              "Désolé, j'ai rencontré un léger ralentissement de connexion. Pouvez-vous me redire cela ?";
            const fbId = `txt_fb_${Date.now()}`;
            writer.write({ type: "text-start", id: fbId });
            writer.write({ type: "text-delta", id: fbId, delta: politeFallback });
            writer.write({ type: "text-end", id: fbId });
            this.patchState({
              status: "idle",
              lastError: lastErrMsg ? lastErrMsg.slice(0, 200) : null,
              lastTurnTruncated: false,
            });
            await finalizeBilling("error");
          } else {
            this.patchState({
              status: "idle",
              lastError: null,
              lastTurnTruncated: turnTruncated,
            });
            await finalizeBilling("completed");
          }
        },
        onFinish: async (event) => {
          try {
            await onFinish(event as any);
          } catch {}
        },
      });

      return createUIMessageStreamResponse({ stream: uiStream });
    } catch (err: any) {
      const msg = err?.message || "Erreur interne de CreationAgent.";
      this.patchState({ status: "error", lastError: String(msg).slice(0, 240) });
      await finalizeBilling("error");
      return buildStaticTextStreamResponse(
        "Désolé, j'ai eu un petit souci technique. Pouvez-vous répéter votre demande ?"
      );
    }
  }
}
