/**
 * ============================================================================
 * STUDYCLOUD - MÉMOIRE DE SESSION DOCUMENTAIRE (NOTEBOOKLM-STYLE, D1 + R2)
 * ============================================================================
 * Persiste chaque document sélectionné ou importé dans une conversation :
 *  - Extraction texte + OCR Vision (Gemma 4 26B -> Llama 4 Scout 17B) + Whisper Audio
 *  - Stockage du texte intégral dans R2 (`session-docs/{user}/{hash}.txt`)
 *    et des métadonnées / mots-clés / statut dans D1 (`conversation_documents`)
 *  - Déduplication isolée par utilisateur (`(user_id, content_hash)`)
 *  - Hydratation automatique dans `/api/ai/chat` et `/api/ai/async-create`
 *    même après rechargement (F5) ou désélection du fichier à l'écran.
 * ============================================================================
 */

import { OPTION_B_MODELS } from "./ai-team/delmasRouter.js";
import { callWhisperExpert } from "./ai-team/experts.js";

export type SessionDocumentStatus = "indexing" | "ready" | "error";

export interface SessionDocumentMeta {
  id: string;
  conversationId: string;
  userId: string;
  fileId: string;
  fileName: string;
  mimeType: string;
  r2Key: string;
  contentHash: string;
  extractedTextR2Key: string;
  preview: string;
  charCount: number;
  pageCount: number;
  keywords: string[];
  status: SessionDocumentStatus;
  errorMessage: string;
  isSelected: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IngestSessionDocumentParams {
  db: D1Database | null;
  bucket: R2Bucket | null;
  cfAccountId?: string;
  cfToken?: string;
  userId: string;
  conversationId: string;
  fileId: string;
  fileName: string;
  mimeType?: string;
  r2Key?: string;
  extractedText?: string;
  imageBase64?: string;
  documentImages?: Array<{ base64: string; mimeType?: string; name?: string }>;
  audioBase64?: string;
  audioMimeType?: string;
  pageCount?: number;
  isSelected?: boolean;
  visionRunner?: (params: {
    targetImage: string;
    docName: string;
    mimeType?: string;
  }) => Promise<string>;
  whisperRunner?: (audioBase64: string) => Promise<string>;
  /**
   * Garde-fou facturation IA : appelé UNIQUEMENT avant un appel payant Whisper ou Vision OCR
   * (jamais pour un texte déjà extrait ni un hit de cache). Si retourne false -> aucun appel IA payant exécuté.
   */
  authorizeAiCost?: (params: { estimatedCalls: number; kind: "vision" | "whisper" }) => Promise<boolean>;
  /**
   * Garde-fou quota stockage R2 : vérifie que le compte utilisateur a la place pour stocker le texte extrait en R2.
   */
  checkStorageQuota?: (incomingBytes: number) => Promise<{ allowed: boolean; error?: string }>;
  /**
   * Callback déclenché après un put R2 réussi pour incrémenter immédiatement user_storage_usage.
   */
  onR2Stored?: (storedBytes: number) => Promise<void>;
}

export interface SessionIngestModelCall {
  modelId: string;
  promptTokens: number;
  completionTokens: number;
}

export interface SessionIngestAiUsage {
  visionCalls: number;
  whisperCalls: number;
  promptTokens: number;
  completionTokens: number;
  modelCalls: SessionIngestModelCall[];
}

export interface IngestSessionDocumentResult {
  success: boolean;
  status: SessionDocumentStatus;
  reusedFromCache: boolean;
  document: SessionDocumentMeta;
  error?: string;
  insufficientCredits?: boolean;
  storageQuotaExceeded?: boolean;
  aiUsage?: SessionIngestAiUsage;
}

export interface LoadedSessionDocumentsContext {
  hasDocuments: boolean;
  combinedText: string;
  primaryDocName: string;
  primaryFileId: string;
  allDocNames: string[];
  docsMeta: SessionDocumentMeta[];
  totalChars: number;
}

const ensuredDbs = new WeakSet<object>();

export async function ensureSessionDocumentsTable(db: D1Database | null): Promise<void> {
  if (!db) return;
  if (ensuredDbs.has(db as unknown as object)) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS conversation_documents (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          file_id TEXT NOT NULL,
          file_name TEXT NOT NULL,
          mime_type TEXT DEFAULT '',
          r2_key TEXT DEFAULT '',
          content_hash TEXT NOT NULL,
          extracted_text_r2_key TEXT DEFAULT '',
          extracted_preview TEXT DEFAULT '',
          char_count INTEGER DEFAULT 0,
          page_count INTEGER DEFAULT 0,
          keywords_json TEXT DEFAULT '[]',
          status TEXT DEFAULT 'ready',
          error_message TEXT DEFAULT '',
          is_currently_selected INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `)
      .run();
    await db
      .prepare(
        "CREATE INDEX IF NOT EXISTS idx_conv_docs_conv_user ON conversation_documents(conversation_id, user_id)"
      )
      .run();
    await db
      .prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_conv_docs_conv_file ON conversation_documents(conversation_id, user_id, file_id)"
      )
      .run();
    await db
      .prepare(
        "CREATE INDEX IF NOT EXISTS idx_conv_docs_user_hash ON conversation_documents(user_id, content_hash)"
      )
      .run();
    ensuredDbs.add(db as unknown as object);
  } catch (err) {
    console.warn("[SessionDocuments] ensureSessionDocumentsTable warning:", err);
  }
}

export function isPlaceholderDocumentText(text: string): boolean {
  const trimmed = String(text || "").trim();
  if (!trimmed) return true;
  if (
    /^\[(?:Image|Image haute résolution|Enregistrement audio|Fichier Audio|Fichier Vidéo|Document PDF|Document|Présentation PowerPoint|Tableau Excel|Fichier)\b[^\]]*\]$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (/^(?:image|photo|audio|vid[ée]o|document)\s+joint(?:e)?\.?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

const OCR_REFUSAL_PATTERNS: RegExp[] = [
  /je\s+ne\s+peux\s+pas\s+(?:voir|lire|analyser|acc[ée]der|traiter|visualiser)\s+(?:cette|l['’])?\s*(?:image|photo|fichier|document|page)/i,
  /impossible\s+de\s+(?:lire|voir|analyser|d[ée]chiffrer)\s+(?:cette|l['’])?\s*(?:image|document|fichier)/i,
  /aucune\s+image\s+n['’]a\s+[ée]t[ée]\s+(?:fournie|jointe|transmise|re[çc]ue)/i,
  /veuillez\s+(?:fournir|joindre|envoyer|t[ée]l[ée]verser)\s+(?:une\s+image|le\s+document|le\s+fichier)/i,
  /i\s+(?:cannot|can['’]t|am\s+unable\s+to)\s+(?:see|view|read|access|analyze|process)\s+(?:the|this)\s+(?:image|document|file|page)/i,
  /no\s+image\s+(?:was\s+)?(?:provided|attached|uploaded|found)/i,
  /as\s+an\s+ai(?:\s+language\s+model)?,?\s+i\s+(?:cannot|don['’]t\s+have\s+the\s+ability\s+to)\s+(?:view|see)\s+images/i,
  /en\s+tant\s+qu['’](?:ia|intelligence\s+artificielle),?\s+je\s+ne\s+peux\s+pas\s+(?:voir|lire)/i,
];

export function isInvalidOcrRefusal(text: string): boolean {
  const clean = String(text || "").trim();
  if (!clean || clean.length < 15) return true;
  // Un vrai document long (> 600 chars) qui contiendrait incidemment une phrase similaire n'est pas un refus OCR
  if (clean.length > 600) return false;
  return OCR_REFUSAL_PATTERNS.some((rx) => rx.test(clean));
}

const STOPWORDS_FR_EN = new Set([
  "les", "des", "une", "dans", "pour", "avec", "sur", "par", "plus", "tout", "tous", "toute",
  "toutes", "cette", "cet", "ces", "son", "ses", "leur", "leurs", "nous", "vous", "ils", "elles",
  "mais", "donc", "car", "comme", "ainsi", "alors", "entre", "sous", "chez", "vers", "sans",
  "etre", "être", "avoir", "faire", "peut", "peuvent", "sont", "etait", "était", "sera", "sont",
  "qui", "que", "quoi", "dont", "ou", "où", "quand", "comment", "pourquoi", "est", "sont",
  "page", "pages", "cours", "document", "fichier", "partie", "chapitre", "section", "exemple",
  "exemples", "exercice", "exercices", "question", "questions", "reponse", "réponse", "the",
  "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not",
  "but", "you", "your", "into", "about", "which", "when", "where", "will", "would", "can",
  "pdf", "docx", "pptx", "xlsx", "png", "jpg", "jpeg", "txt", "mp3", "wav", "m4a",
]);

const SHORT_DOMAIN_ACRONYMS = new Set([
  "adn", "arn", "atp", "pib", "tva", "sql", "aop", "ohm", "rc", "rl", "rlc", "ph", "cpu", "ram",
  "gpu", "api", "dom", "tcp", "udp", "dns", "ssh", "ssl", "tls", "jwt", "usb", "led", "irm",
  "ecg", "vih", "oms", "onu", "ue", "bce", "fmi", "ipc", "van", "tri", "caf", "bfr", "ebe",
]);

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function extractDocumentKeywords(text: string, fileName = "", limit = 25): string[] {
  const counts = new Map<string, { score: number; display: string }>();

  const addSource = (src: string, weight: number) => {
    if (!src) return;
    const rawTokens = src.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]{2,}/g) || [];
    for (const tok of rawTokens) {
      const cleanedDisplay = tok.replace(/^[_-]+|[_-]+$/g, "");
      if (!cleanedDisplay) continue;
      const norm = normalizeToken(cleanedDisplay);
      if (!norm) continue;
      if (/^\d+$/.test(norm)) continue;
      if (norm.length < 4 && !SHORT_DOMAIN_ACRONYMS.has(norm)) continue;
      if (STOPWORDS_FR_EN.has(norm)) continue;

      const existing = counts.get(norm);
      if (existing) {
        existing.score += weight;
      } else {
        counts.set(norm, { score: weight, display: cleanedDisplay.toLowerCase() });
      }
    }
  };

  // Bonus de poids au nom de fichier et aux titres/premières lignes
  addSource(fileName.replace(/\.[a-z0-9]{2,5}$/i, " "), 4);
  addSource(text.slice(0, 1800), 2);
  addSource(text.slice(1800, 45000), 1);

  return Array.from(counts.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.display);
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function computeUserScopedDocHash(params: {
  userId: string;
  fileName: string;
  extractedText?: string;
  imageBase64?: string;
  documentImages?: Array<{ base64: string; name?: string }>;
  audioBase64?: string;
}): Promise<string> {
  const cleanText = isPlaceholderDocumentText(params.extractedText || "")
    ? ""
    : String(params.extractedText || "").trim();
  const imgSig = params.imageBase64
    ? `img:${params.imageBase64.length}:${params.imageBase64.slice(0, 128)}:${params.imageBase64.slice(-64)}`
    : "";
  const docImgsSig = Array.isArray(params.documentImages) && params.documentImages.length > 0
    ? params.documentImages
        .slice(0, 12)
        .map((p, idx) => `p${idx}:${(p?.base64 || "").length}:${(p?.base64 || "").slice(0, 64)}`)
        .join("|")
    : "";
  const audioSig = params.audioBase64
    ? `aud:${params.audioBase64.length}:${params.audioBase64.slice(0, 128)}`
    : "";
  const textSig = cleanText
    ? `txt:${cleanText.length}:${cleanText.slice(0, 2000)}:${cleanText.slice(-500)}`
    : "";

  const material = [
    "sc_sess_doc_v1",
    String(params.userId || "anon").trim().toLowerCase(),
    String(params.fileName || "").trim().toLowerCase(),
    textSig,
    imgSig,
    docImgsSig,
    audioSig,
  ].join("::");
  return sha256Hex(material);
}

export function buildSessionDocR2Key(userId: string, contentHash: string): string {
  const safeUser = String(userId || "anon")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 64);
  const safeHash = String(contentHash || "doc").replace(/[^a-fA-F0-9]/g, "").slice(0, 64);
  return `session-docs/${safeUser}/${safeHash}.txt`;
}

async function runSessionVisionOcr(params: {
  targetImage: string;
  docName: string;
  mimeType?: string;
  cfAccountId: string;
  cfToken: string;
}): Promise<{ text: string; modelId: string; promptTokens: number; completionTokens: number }> {
  const { targetImage, docName, mimeType, cfAccountId, cfToken } = params;
  if (!targetImage || targetImage.length < 50 || !cfAccountId || !cfToken) {
    return { text: "", modelId: "", promptTokens: 0, completionTokens: 0 };
  }

  const cleanB64 = targetImage.includes("base64,")
    ? targetImage.split("base64,")[1].trim()
    : targetImage.trim();
  const detectedMime =
    mimeType && mimeType.startsWith("image/")
      ? mimeType
      : targetImage.startsWith("data:image/png")
      ? "image/png"
      : targetImage.startsWith("data:image/webp")
      ? "image/webp"
      : "image/jpeg";
  const dataUrl = `data:${detectedMime};base64,${cleanB64}`;

  const prompt = `Tu es le moteur d'analyse visuelle haute précision de StudyCloud pour « ${docName || "Image"} ».
Analyse fidèlement tout ce qui apparaît sur cette image/page :
1. TEXTE COMPLET (s'il y en a) : titres, paragraphes, consignes, exercices, tableaux, numéros et valeurs chiffrées avec unités.
2. FORMULES : écris toutes les équations mathématiques/physiques/chimiques en LaTeX standard ($...$ ou $$...$$).
3. ÉLÉMENTS VISUELS / PHOTOS / SCHÉMAS : décris factuellement et clairement ce que montre l'image (objets, personnes, machines, schémas, graphes, couleurs, contexte) même si l'image ne contient aucun texte.
Ne rajoute aucun commentaire méta et n'invente rien qui ne soit visible.`;

  // Proposition A : Llama 4 Scout 17B Vision en 1er (très rapide 2-4s), Gemma 4 26B en secours (16s)
  const visionChain = [
    { model: OPTION_B_MODELS.FALLBACK_MULTIMODAL, timeoutMs: 14_000 },
    { model: OPTION_B_MODELS.TUTOR_VISION, timeoutMs: 16_000 },
  ];
  for (const step of visionChain) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), step.timeoutMs);
      try {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${cfAccountId}/ai/v1/chat/completions`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${cfToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: step.model,
              messages: [
                {
                  role: "user",
                  content: [
                    { type: "text", text: prompt },
                    { type: "image_url", image_url: { url: dataUrl } },
                  ],
                },
              ],
              max_tokens: 2048,
            }),
            signal: controller.signal,
          }
        );
        if (res.ok) {
          const data: any = await res.json();
          const text = String(data?.choices?.[0]?.message?.content || "").trim();
          if (text.length >= 15 && !isInvalidOcrRefusal(text)) {
            const pTok = Math.max(1200, Number(data?.usage?.prompt_tokens || 0));
            const cTok = Math.max(Math.ceil(text.length / 3.8), Number(data?.usage?.completion_tokens || 0));
            return { text, modelId: step.model, promptTokens: pTok, completionTokens: cTok };
          }
        }
      } finally {
        clearTimeout(timeoutId);
      }
    } catch {
      // Essaie le modèle vision de secours
    }
  }
  return { text: "", modelId: "", promptTokens: 0, completionTokens: 0 };
}

function rowToMeta(row: any): SessionDocumentMeta {
  let keywords: string[] = [];
  try {
    const parsed = JSON.parse(String(row?.keywords_json || "[]"));
    if (Array.isArray(parsed)) keywords = parsed.map((k) => String(k));
  } catch {
    keywords = [];
  }
  const rawStatus = String(row?.status || "ready");
  const status: SessionDocumentStatus =
    rawStatus === "indexing" || rawStatus === "error" ? rawStatus : "ready";
  return {
    id: String(row?.id || ""),
    conversationId: String(row?.conversation_id || ""),
    userId: String(row?.user_id || ""),
    fileId: String(row?.file_id || ""),
    fileName: String(row?.file_name || "Document"),
    mimeType: String(row?.mime_type || ""),
    r2Key: String(row?.r2_key || ""),
    contentHash: String(row?.content_hash || ""),
    extractedTextR2Key: String(row?.extracted_text_r2_key || ""),
    preview: String(row?.extracted_preview || ""),
    charCount: Number(row?.char_count || 0),
    pageCount: Number(row?.page_count || 0),
    keywords,
    status,
    errorMessage: String(row?.error_message || ""),
    isSelected: Number(row?.is_currently_selected ?? 1) === 1,
    createdAt: String(row?.created_at || ""),
    updatedAt: String(row?.updated_at || ""),
  };
}

export async function ingestSessionDocument(
  params: IngestSessionDocumentParams
): Promise<IngestSessionDocumentResult> {
  const {
    db,
    bucket,
    cfAccountId = "",
    cfToken = "",
    userId,
    conversationId,
    fileId,
    fileName,
    mimeType = "",
    r2Key = "",
    extractedText = "",
    imageBase64 = "",
    documentImages = [],
    audioBase64 = "",
    pageCount = 0,
    isSelected = true,
    visionRunner,
    whisperRunner,
    authorizeAiCost,
    checkStorageQuota,
    onR2Stored,
  } = params;

  const aiUsage: SessionIngestAiUsage = {
    visionCalls: 0,
    whisperCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    modelCalls: [],
  };
  let aiBlockedByCredits = false;

  const cleanUserId = String(userId || "").trim();
  const cleanConvId = String(conversationId || "").trim();
  const cleanFileId = String(fileId || fileName || "").trim();
  const cleanFileName = String(fileName || "Document d'étude").trim();

  if (db) {
    await ensureSessionDocumentsTable(db);
  }

  const contentHash = await computeUserScopedDocHash({
    userId: cleanUserId,
    fileName: cleanFileName,
    extractedText,
    imageBase64,
    documentImages,
    audioBase64,
  });

  const nowIso = new Date().toISOString();
  const docRowId = `sdoc_${contentHash.slice(0, 12)}_${cleanFileId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) || "file"}`;
  const r2TextKey = buildSessionDocR2Key(cleanUserId, contentHash);

  // 1. Déduplication strictement isolée par utilisateur (`user_id` + `content_hash`)
  if (db && cleanUserId) {
    try {
      const cachedRow: any = await db
        .prepare(
          `SELECT * FROM conversation_documents
           WHERE user_id = ? AND content_hash = ? AND status = 'ready' AND char_count >= 20
           ORDER BY updated_at DESC LIMIT 1`
        )
        .bind(cleanUserId, contentHash)
        .first();

      if (cachedRow) {
        let verifiedReadable = String(cachedRow.extracted_preview || "").trim().length >= 20;
        const cachedR2Key = String(cachedRow.extracted_text_r2_key || "").trim();
        if (bucket && cachedR2Key) {
          try {
            const headObj = await bucket.get(cachedR2Key);
            if (headObj) {
              const txt = await headObj.text();
              if (txt && txt.trim().length >= 20 && !isInvalidOcrRefusal(txt)) {
                verifiedReadable = true;
              }
            }
          } catch {}
        }

        if (verifiedReadable) {
          const reusedId =
            cachedRow.conversation_id === cleanConvId && cachedRow.file_id === cleanFileId
              ? String(cachedRow.id)
              : docRowId;

          await db
            .prepare(`
              INSERT INTO conversation_documents (
                id, conversation_id, user_id, file_id, file_name, mime_type, r2_key,
                content_hash, extracted_text_r2_key, extracted_preview, char_count, page_count,
                keywords_json, status, error_message, is_currently_selected, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', '', ?, ?, ?)
              ON CONFLICT(conversation_id, user_id, file_id) DO UPDATE SET
                file_name = excluded.file_name,
                mime_type = excluded.mime_type,
                r2_key = CASE WHEN excluded.r2_key != '' THEN excluded.r2_key ELSE conversation_documents.r2_key END,
                content_hash = excluded.content_hash,
                extracted_text_r2_key = excluded.extracted_text_r2_key,
                extracted_preview = excluded.extracted_preview,
                char_count = excluded.char_count,
                page_count = excluded.page_count,
                keywords_json = excluded.keywords_json,
                status = 'ready',
                error_message = '',
                is_currently_selected = excluded.is_currently_selected,
                updated_at = excluded.updated_at
            `)
            .bind(
              reusedId,
              cleanConvId,
              cleanUserId,
              cleanFileId,
              cleanFileName,
              mimeType || String(cachedRow.mime_type || ""),
              r2Key || String(cachedRow.r2_key || ""),
              contentHash,
              cachedR2Key || r2TextKey,
              String(cachedRow.extracted_preview || ""),
              Number(cachedRow.char_count || 0),
              Number(pageCount || cachedRow.page_count || 0),
              String(cachedRow.keywords_json || "[]"),
              isSelected ? 1 : 0,
              nowIso,
              nowIso
            )
            .run();

          const freshRow: any = await db
            .prepare(
              "SELECT * FROM conversation_documents WHERE conversation_id = ? AND user_id = ? AND file_id = ? LIMIT 1"
            )
            .bind(cleanConvId, cleanUserId, cleanFileId)
            .first();

          return {
            success: true,
            status: "ready",
            reusedFromCache: true,
            aiUsage,
            document: rowToMeta(
              freshRow || {
                ...cachedRow,
                id: reusedId,
                conversation_id: cleanConvId,
                file_id: cleanFileId,
                file_name: cleanFileName,
                is_currently_selected: isSelected ? 1 : 0,
                updated_at: nowIso,
              }
            ),
          };
        }
      }
    } catch (cacheErr) {
      console.warn("[SessionDocuments] Deduplication lookup warning:", cacheErr);
    }
  }

  // 2. Assemblage du contenu textuel brut + Audio Whisper + Vision OCR si nécessaire
  const parts: string[] = [];
  const rawCleanText = isPlaceholderDocumentText(extractedText)
    ? ""
    : String(extractedText || "").trim();

  if (rawCleanText && !isInvalidOcrRefusal(rawCleanText)) {
    parts.push(rawCleanText);
  }

  // Audio -> Whisper transcription si texte absent ou très court (vérification crédits IA obligatoire avant appel)
  if (audioBase64 && audioBase64.length > 50 && rawCleanText.length < 40) {
    const allowedWhisper = authorizeAiCost
      ? await authorizeAiCost({ estimatedCalls: 1, kind: "whisper" }).catch(() => false)
      : true;
    if (!allowedWhisper) {
      aiBlockedByCredits = true;
    } else {
      try {
        let transcript = "";
        if (whisperRunner) {
          transcript = String(await whisperRunner(audioBase64)).trim();
        } else if (cfToken && cfAccountId) {
          const wRes = await callWhisperExpert(audioBase64, cfToken, cfAccountId);
          transcript = String(wRes?.content || "").trim();
        }
        if (transcript && transcript.length >= 10 && !isInvalidOcrRefusal(transcript)) {
          const wComp = Math.max(50, Math.ceil(transcript.length / 3.8));
          aiUsage.whisperCalls += 1;
          aiUsage.promptTokens += 600;
          aiUsage.completionTokens += wComp;
          aiUsage.modelCalls.push({
            modelId: "@cf/openai/whisper-large-v3-turbo",
            promptTokens: 600,
            completionTokens: wComp,
          });
          parts.push(`[TRANSCRIPTION AUDIO — ${cleanFileName}]\n${transcript}`);
        }
      } catch (wErr) {
        console.warn("[SessionDocuments] Whisper ingest warning:", wErr);
      }
    }
  }

  // Image seule -> OCR Vision (vérification crédits IA obligatoire avant appel)
  const runVision = async (targetImg: string, label: string, imgMime?: string): Promise<string> => {
    if (visionRunner) {
      const out = String(await visionRunner({ targetImage: targetImg, docName: label, mimeType: imgMime })).trim();
      if (out && !isInvalidOcrRefusal(out)) {
        const cTok = Math.max(50, Math.ceil(out.length / 3.8));
        aiUsage.visionCalls += 1;
        aiUsage.promptTokens += 1200;
        aiUsage.completionTokens += cTok;
        aiUsage.modelCalls.push({
          modelId: OPTION_B_MODELS.FALLBACK_MULTIMODAL,
          promptTokens: 1200,
          completionTokens: cTok,
        });
        return out;
      }
      return "";
    }
    const vRes = await runSessionVisionOcr({
      targetImage: targetImg,
      docName: label,
      mimeType: imgMime,
      cfAccountId,
      cfToken,
    });
    if (vRes.text) {
      aiUsage.visionCalls += 1;
      aiUsage.promptTokens += vRes.promptTokens;
      aiUsage.completionTokens += vRes.completionTokens;
      aiUsage.modelCalls.push({
        modelId: vRes.modelId || OPTION_B_MODELS.FALLBACK_MULTIMODAL,
        promptTokens: vRes.promptTokens,
        completionTokens: vRes.completionTokens,
      });
    }
    return vRes.text;
  };

  if (imageBase64 && imageBase64.length > 50 && rawCleanText.length < 180) {
    const allowedVision = authorizeAiCost
      ? await authorizeAiCost({ estimatedCalls: 1, kind: "vision" }).catch(() => false)
      : true;
    if (!allowedVision) {
      aiBlockedByCredits = true;
    } else {
      try {
        const ocrText = await runVision(imageBase64, cleanFileName, mimeType);
        if (ocrText) {
          parts.push(`[CONTENU VISUEL EXTRAIT — ${cleanFileName}]\n${ocrText}`);
        }
      } catch (vErr) {
        console.warn("[SessionDocuments] Single image OCR warning:", vErr);
      }
    }
  }

  // Pages visuelles (PDF scanné, schémas, DOCX/PPTX avec images) -> OCR parallèle borné (max 6 pages)
  // NOTE : si le document a déjà un texte riche (>= 200 car.), on évite de lancer automatiquement 6 appels Vision
  // coûteux dès l'import : les visuels restent inspectables à la demande via les "Yeux" (`inspect_visual_page`),
  // ce qui protège à la fois le solde de crédits de l'étudiant et les coûts Cloudflare.
  if (Array.isArray(documentImages) && documentImages.length > 0 && rawCleanText.length < 200) {
    const pagesToOcr = documentImages
      .filter((p) => p && typeof p.base64 === "string" && p.base64.length > 50)
      .slice(0, 6);
    if (pagesToOcr.length > 0) {
      const allowedBatchVision = authorizeAiCost
        ? await authorizeAiCost({ estimatedCalls: pagesToOcr.length, kind: "vision" }).catch(() => false)
        : true;
      if (!allowedBatchVision) {
        aiBlockedByCredits = true;
      } else {
        const ocrResults: string[] = [];
        const batchSize = 3;
        for (let i = 0; i < pagesToOcr.length; i += batchSize) {
          const chunk = pagesToOcr.slice(i, i + batchSize);
          const settled = await Promise.all(
            chunk.map(async (p, idx) => {
              const label = p.name || `${cleanFileName} (Page ${i + idx + 1})`;
              const out = await runVision(p.base64, label, p.mimeType);
              return out ? `[${label}]\n${out}` : "";
            })
          );
          for (const s of settled) {
            if (s) ocrResults.push(s);
          }
        }
        if (ocrResults.length > 0) {
          parts.push(`[OBSERVATIONS VISUELLES ET SCHÉMAS — ${cleanFileName}]\n${ocrResults.join("\n\n")}`);
        }
      }
    }
  }

  const finalFullText = parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join("\n\n")
    .trim();

  const isUsable = finalFullText.length >= 20 && !isInvalidOcrRefusal(finalFullText);

  if (!isUsable) {
    const errMsg = aiBlockedByCredits
      ? "Crédits IA insuffisants pour lire automatiquement ce fichier (image, audio ou PDF scanné). Rechargez votre solde de crédits IA pour continuer."
      : "Impossible d'extraire du texte lisible depuis ce document. Vérifiez que le fichier n'est pas vide, corrompu, protégé par mot de passe ou trop flou.";

    if (db && cleanConvId && cleanUserId && !aiBlockedByCredits) {
      await db
        .prepare(`
          INSERT INTO conversation_documents (
            id, conversation_id, user_id, file_id, file_name, mime_type, r2_key,
            content_hash, extracted_text_r2_key, extracted_preview, char_count, page_count,
            keywords_json, status, error_message, is_currently_selected, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', 0, ?, '[]', 'error', ?, ?, ?, ?)
          ON CONFLICT(conversation_id, user_id, file_id) DO UPDATE SET
            file_name = excluded.file_name,
            mime_type = excluded.mime_type,
            content_hash = excluded.content_hash,
            status = 'error',
            error_message = excluded.error_message,
            is_currently_selected = excluded.is_currently_selected,
            updated_at = excluded.updated_at
        `)
        .bind(
          docRowId,
          cleanConvId,
          cleanUserId,
          cleanFileId,
          cleanFileName,
          mimeType,
          r2Key,
          contentHash,
          Number(pageCount || 0),
          errMsg,
          isSelected ? 1 : 0,
          nowIso,
          nowIso
        )
        .run()
        .catch(() => {});
    }

    return {
      success: false,
      status: "error",
      reusedFromCache: false,
      error: errMsg,
      insufficientCredits: aiBlockedByCredits || undefined,
      aiUsage,
      document: {
        id: docRowId,
        conversationId: cleanConvId,
        userId: cleanUserId,
        fileId: cleanFileId,
        fileName: cleanFileName,
        mimeType,
        r2Key,
        contentHash,
        extractedTextR2Key: "",
        preview: "",
        charCount: 0,
        pageCount: Number(pageCount || 0),
        keywords: [],
        status: "error",
        errorMessage: errMsg,
        isSelected,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    };
  }

  // 3. Stockage du texte intégral dans R2 (soumis au quota stockage du compte utilisateur)
  const boundedFullText = finalFullText.slice(0, 600_000);
  const utf8Bytes = new TextEncoder().encode(boundedFullText).byteLength;
  let storedR2Key = "";
  let storageQuotaExceeded = false;
  if (bucket) {
    const quota = checkStorageQuota
      ? await checkStorageQuota(utf8Bytes).catch(() => ({ allowed: false, error: "Quota stockage indisponible." }))
      : { allowed: true };
    if (!quota.allowed) {
      storageQuotaExceeded = true;
    } else {
      try {
        await bucket.put(r2TextKey, boundedFullText, {
          httpMetadata: { contentType: "text/plain; charset=utf-8" },
          customMetadata: {
            userId: cleanUserId,
            fileName: cleanFileName.slice(0, 180),
            contentHash,
          },
        });
        storedR2Key = r2TextKey;
        if (onR2Stored) {
          await onR2Stored(utf8Bytes).catch(() => {});
        }
      } catch (r2Err) {
        console.warn("[SessionDocuments] R2 put warning (fallback preview D1):", r2Err);
      }
    }
  }

  const previewLimit = storedR2Key ? 4_000 : 28_000;
  const extractedPreview = boundedFullText.slice(0, previewLimit);
  const keywords = extractDocumentKeywords(boundedFullText, cleanFileName, 25);
  const keywordsJson = JSON.stringify(keywords);

  if (db && cleanConvId && cleanUserId) {
    await db
      .prepare(`
        INSERT INTO conversation_documents (
          id, conversation_id, user_id, file_id, file_name, mime_type, r2_key,
          content_hash, extracted_text_r2_key, extracted_preview, char_count, page_count,
          keywords_json, status, error_message, is_currently_selected, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', '', ?, ?, ?)
        ON CONFLICT(conversation_id, user_id, file_id) DO UPDATE SET
          file_name = excluded.file_name,
          mime_type = excluded.mime_type,
          r2_key = CASE WHEN excluded.r2_key != '' THEN excluded.r2_key ELSE conversation_documents.r2_key END,
          content_hash = excluded.content_hash,
          extracted_text_r2_key = excluded.extracted_text_r2_key,
          extracted_preview = excluded.extracted_preview,
          char_count = excluded.char_count,
          page_count = excluded.page_count,
          keywords_json = excluded.keywords_json,
          status = 'ready',
          error_message = '',
          is_currently_selected = excluded.is_currently_selected,
          updated_at = excluded.updated_at
      `)
      .bind(
        docRowId,
        cleanConvId,
        cleanUserId,
        cleanFileId,
        cleanFileName,
        mimeType,
        r2Key,
        contentHash,
        storedR2Key,
        extractedPreview,
        boundedFullText.length,
        Number(pageCount || 0),
        keywordsJson,
        isSelected ? 1 : 0,
        nowIso,
        nowIso
      )
      .run();
  }

  return {
    success: true,
    status: "ready",
    reusedFromCache: false,
    storageQuotaExceeded: storageQuotaExceeded || undefined,
    aiUsage,
    document: {
      id: docRowId,
      conversationId: cleanConvId,
      userId: cleanUserId,
      fileId: cleanFileId,
      fileName: cleanFileName,
      mimeType,
      r2Key,
      contentHash,
      extractedTextR2Key: storedR2Key,
      preview: extractedPreview,
      charCount: boundedFullText.length,
      pageCount: Number(pageCount || 0),
      keywords,
      status: "ready",
      errorMessage: "",
      isSelected,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  };
}

export async function listSessionDocuments(
  db: D1Database | null,
  conversationId: string,
  userId: string
): Promise<SessionDocumentMeta[]> {
  if (!db || !conversationId || !userId) return [];
  await ensureSessionDocumentsTable(db);
  try {
    const res = await db
      .prepare(
        `SELECT * FROM conversation_documents
         WHERE conversation_id = ? AND user_id = ?
         ORDER BY is_currently_selected DESC, updated_at DESC`
      )
      .bind(conversationId, userId)
      .all();
    return Array.isArray(res?.results) ? res.results.map(rowToMeta) : [];
  } catch (err) {
    console.warn("[SessionDocuments] listSessionDocuments warning:", err);
    return [];
  }
}

export async function removeSessionDocument(
  db: D1Database | null,
  bucket: R2Bucket | null,
  conversationId: string,
  docIdOrFileId: string,
  userId: string
): Promise<{ deleted: boolean }> {
  if (!db || !conversationId || !docIdOrFileId || !userId) return { deleted: false };
  await ensureSessionDocumentsTable(db);
  try {
    const targetRow: any = await db
      .prepare(
        `SELECT id, extracted_text_r2_key FROM conversation_documents
         WHERE conversation_id = ? AND user_id = ? AND (id = ? OR file_id = ?)
         LIMIT 1`
      )
      .bind(conversationId, userId, docIdOrFileId, docIdOrFileId)
      .first();

    if (!targetRow) return { deleted: false };

    await db
      .prepare(
        `DELETE FROM conversation_documents
         WHERE conversation_id = ? AND user_id = ? AND (id = ? OR file_id = ?)`
      )
      .bind(conversationId, userId, docIdOrFileId, docIdOrFileId)
      .run();

    // Ne supprimer le fichier texte R2 que si plus aucune autre conversation de cet utilisateur ne le référence
    const textKey = String(targetRow.extracted_text_r2_key || "").trim();
    if (bucket && textKey) {
      const refRow: any = await db
        .prepare("SELECT COUNT(*) AS cnt FROM conversation_documents WHERE extracted_text_r2_key = ?")
        .bind(textKey)
        .first()
        .catch(() => ({ cnt: 1 }));
      if (Number(refRow?.cnt || 0) === 0) {
        await bucket.delete(textKey).catch(() => {});
      }
    }

    return { deleted: true };
  } catch (err) {
    console.warn("[SessionDocuments] removeSessionDocument warning:", err);
    return { deleted: false };
  }
}

export async function updateSessionDocumentSelection(
  db: D1Database | null,
  conversationId: string,
  userId: string,
  selectedFileIds: string[]
): Promise<SessionDocumentMeta[]> {
  if (!db || !conversationId || !userId) return [];
  await ensureSessionDocumentsTable(db);
  const cleanIds = Array.from(
    new Set((selectedFileIds || []).map((id) => String(id || "").trim()).filter(Boolean))
  );
  try {
    await db
      .prepare(
        "UPDATE conversation_documents SET is_currently_selected = 0 WHERE conversation_id = ? AND user_id = ?"
      )
      .bind(conversationId, userId)
      .run();

    const nowIso = new Date().toISOString();
    for (const fid of cleanIds) {
      await db
        .prepare(
          `UPDATE conversation_documents
           SET is_currently_selected = 1, updated_at = ?
           WHERE conversation_id = ? AND user_id = ? AND (file_id = ? OR id = ?)`
        )
        .bind(nowIso, conversationId, userId, fid, fid)
        .run();
    }
  } catch (err) {
    console.warn("[SessionDocuments] updateSessionDocumentSelection warning:", err);
  }
  return listSessionDocuments(db, conversationId, userId);
}

export async function deleteAllSessionDocumentsForConversation(
  db: D1Database | null,
  bucket: R2Bucket | null,
  conversationId: string,
  userId: string
): Promise<void> {
  if (!db || !conversationId || !userId) return;
  await ensureSessionDocumentsTable(db);
  try {
    const existing = await db
      .prepare(
        "SELECT extracted_text_r2_key FROM conversation_documents WHERE conversation_id = ? AND user_id = ?"
      )
      .bind(conversationId, userId)
      .all();
    const keys = Array.isArray(existing?.results)
      ? existing.results
          .map((r: any) => String(r?.extracted_text_r2_key || "").trim())
          .filter(Boolean)
      : [];

    await db
      .prepare("DELETE FROM conversation_documents WHERE conversation_id = ? AND user_id = ?")
      .bind(conversationId, userId)
      .run();

    if (bucket && keys.length > 0) {
      for (const k of new Set(keys)) {
        const refRow: any = await db
          .prepare("SELECT COUNT(*) AS cnt FROM conversation_documents WHERE extracted_text_r2_key = ?")
          .bind(k)
          .first()
          .catch(() => ({ cnt: 1 }));
        if (Number(refRow?.cnt || 0) === 0) {
          await bucket.delete(k).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.warn("[SessionDocuments] deleteAllSessionDocumentsForConversation warning:", err);
  }
}

export async function loadSessionDocumentsContext(params: {
  db: D1Database | null;
  bucket: R2Bucket | null;
  conversationId: string;
  userId: string;
  primaryFileId?: string;
  primaryFileName?: string;
  preferPrimaryOnly?: boolean;
  maxTotalChars?: number;
}): Promise<LoadedSessionDocumentsContext> {
  const {
    db,
    bucket,
    conversationId,
    userId,
    primaryFileId = "",
    primaryFileName = "",
    preferPrimaryOnly = false,
    maxTotalChars = 120_000,
  } = params;

  const empty: LoadedSessionDocumentsContext = {
    hasDocuments: false,
    combinedText: "",
    primaryDocName: "",
    primaryFileId: "",
    allDocNames: [],
    docsMeta: [],
    totalChars: 0,
  };

  if (!db || !conversationId || !userId) return empty;
  const allDocs = await listSessionDocuments(db, conversationId, userId);
  const readyDocs = allDocs.filter(
    (d) => d.status === "ready" && (d.charCount >= 10 || (d.preview && d.preview.trim().length >= 10))
  );
  if (readyDocs.length === 0) return empty;

  const normPrimaryId = String(primaryFileId || "").trim();
  const normPrimaryName = String(primaryFileName || "").trim().toLowerCase();

  // Tri de priorité : 1) Fichier principal explicitement ciblé, 2) Fichiers actuellement sélectionnés (le plus récent en tête), 3) Dernier fichier envoyé dans la conversation
  const sortedDocs = [...readyDocs].sort((a, b) => {
    const aPrimary =
      (normPrimaryId && (a.fileId === normPrimaryId || a.id === normPrimaryId)) ||
      (normPrimaryName && a.fileName.trim().toLowerCase() === normPrimaryName)
        ? 1
        : 0;
    const bPrimary =
      (normPrimaryId && (b.fileId === normPrimaryId || b.id === normPrimaryId)) ||
      (normPrimaryName && b.fileName.trim().toLowerCase() === normPrimaryName)
        ? 1
        : 0;
    if (aPrimary !== bPrimary) return bPrimary - aPrimary;
    if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
    const bRef = b.updatedAt || b.createdAt || "";
    const aRef = a.updatedAt || a.createdAt || "";
    return bRef.localeCompare(aRef);
  });

  const selectedList = preferPrimaryOnly ? [sortedDocs[0]] : sortedDocs;

  // Lecture du texte intégral depuis R2 (avec repli sur extracted_preview D1)
  const loadedTexts = await Promise.all(
    selectedList.map(async (doc) => {
      let fullText = "";
      if (bucket && doc.extractedTextR2Key) {
        try {
          const obj = await bucket.get(doc.extractedTextR2Key);
          if (obj) {
            fullText = (await obj.text()).trim();
          }
        } catch {}
      }
      if (!fullText && doc.preview) {
        fullText = doc.preview.trim();
      }
      return { doc, text: fullText };
    })
  );

  const validEntries = loadedTexts.filter((e) => e.text.length >= 10);
  if (validEntries.length === 0) return empty;

  // Échantillonnage équilibré début / milieu / fin pour conserver l'essentiel d'un long document
  const sampleBalanced = (raw: string, budget: number): string => {
    if (raw.length <= budget) return raw;
    if (budget < 1200) return raw.slice(0, budget);
    const head = Math.floor(budget * 0.42);
    const mid = Math.floor(budget * 0.33);
    const tail = Math.max(200, budget - head - mid - 70);
    const midStart = Math.max(head, Math.floor((raw.length - mid) / 2));
    const tailStart = Math.max(midStart + mid, raw.length - tail);
    return [
      raw.slice(0, head).trim(),
      "\n[... EXTRAIT CENTRAL DU DOCUMENT ...]\n",
      raw.slice(midStart, midStart + mid).trim(),
      "\n[... FIN DU DOCUMENT ...]\n",
      raw.slice(tailStart).trim(),
    ].join("");
  };

  // Répartition strictement ÉGALE (50/50 pour 2 fichiers actifs) avec redistribution du surplus si un fichier est plus court
  const activeIndices: number[] = [];
  const memoryIndices: number[] = [];
  validEntries.forEach((entry, idx) => {
    const isPrimary =
      idx === 0 &&
      (entry.doc.isSelected || Boolean(normPrimaryId) || Boolean(normPrimaryName));
    if (isPrimary || entry.doc.isSelected) {
      activeIndices.push(idx);
    } else {
      memoryIndices.push(idx);
    }
  });
  const priorityIndices = activeIndices.length > 0 ? activeIndices : validEntries.map((_, i) => i);
  const budgets = new Array<number>(validEntries.length).fill(0);

  // Réserver 88 % du budget aux fichiers actifs (ou 100 % s'il n'y a pas d'anciens fichiers en mémoire)
  const activePool =
    memoryIndices.length > 0 && activeIndices.length > 0
      ? Math.floor(maxTotalChars * 0.88)
      : maxTotalChars;
  let leftover = activePool;

  // Attribution en 2 passes pour que les fichiers courts libèrent leur surplus aux fichiers longs
  const needMore: number[] = [];
  const equalShare = Math.floor(activePool / Math.max(1, priorityIndices.length));
  for (const idx of priorityIndices) {
    const len = validEntries[idx].text.length;
    if (len <= equalShare) {
      budgets[idx] = len;
      leftover -= len;
    } else {
      needMore.push(idx);
    }
  }
  if (needMore.length > 0 && leftover > 0) {
    const shareLong = Math.floor(leftover / needMore.length);
    for (const idx of needMore) {
      const alloc = Math.min(validEntries[idx].text.length, shareLong);
      budgets[idx] = alloc;
      leftover -= alloc;
    }
  }

  // Budget restant (12 % + surplus éventuel) réparti équitablement sur les documents en mémoire antérieure
  if (memoryIndices.length > 0 && activeIndices.length > 0) {
    const memPool = Math.max(0, maxTotalChars - activePool + Math.max(0, leftover));
    const memShare = Math.floor(memPool / memoryIndices.length);
    for (const idx of memoryIndices) {
      budgets[idx] = Math.min(validEntries[idx].text.length, memShare);
    }
  }

  const blocks: string[] = [];
  for (let i = 0; i < validEntries.length; i++) {
    const { doc, text } = validEntries[i];
    const budget = budgets[i];
    if (budget < 10) continue;
    const excerpt = sampleBalanced(text, budget);

    if (validEntries.length === 1) {
      blocks.push(excerpt);
    } else {
      const roleTag =
        i === 0 && (doc.isSelected || normPrimaryId || normPrimaryName)
          ? "DOCUMENT ACTIF PRINCIPAL"
          : doc.isSelected
          ? "DOCUMENT ACTIF JOINT (TRAITEMENT ÉGAL)"
          : "DOCUMENT EN MÉMOIRE DE SESSION";
      blocks.push(`═══ [${roleTag} ${i + 1}/${validEntries.length} : « ${doc.fileName} »] ═══\n${excerpt}`);
    }
  }

  const combinedText = blocks.join("\n\n");
  return {
    hasDocuments: combinedText.length >= 10,
    combinedText,
    primaryDocName: validEntries[0].doc.fileName,
    primaryFileId: validEntries[0].doc.fileId,
    allDocNames: validEntries.map((e) => e.doc.fileName),
    docsMeta: validEntries.map((e) => e.doc),
    totalChars: combinedText.length,
  };
}
