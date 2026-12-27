import { checkSandboxAppAccess } from "./appAccessGuard";
import { Env } from "./types";
import {
  buildCorsHeaders,
  buildPreviewUrl,
  checkDistributedRateLimit,
  checkRateLimit,
  claimNewProjectOwnershipAtomically,
  createPreviewToken,
  createPrivateSiteUnlockToken,
  runAiWithConcurrencyBackoff,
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
import {
  computeCreditsFromRule,
  getUserCreditsSnapshot,
  refundCreditReservation,
  reserveCreditsAtomically,
  resolveModelBillingRule,
  settleCreditReservation,
} from "./credits";
import { resolveStudioCatalog } from "./llmProvider";
import {
  checkUserStudyCloudStorageQuota,
  ensureEnterpriseStudioSchema,
  loadProjectFilesFromR2OrD1,
  loadProjectSecretsFromR2,
  persistSingleFileDeltaToR2AndD1,
  recordUserR2StorageDelta,
  saveProjectSecretsToR2,
  syncUnifiedStudioStorageSummary,
  validateAndNormalizeSecrets,
} from "./storageStore";
import { routeAgentRequest } from "agents";
import { ProjectSandbox } from "./sandboxDo";
import { DirectoryBackupGateway } from "./sandboxEngine";
import { StudioAgent } from "./studioAgent";
import { CreationAgent } from "./creationAgent";
import {
  enhanceWorkspaceImageBase64,
  generateWorkspaceImageBase64,
  stripDataUrlBase64Prefix,
  synthesizeGroundedImagePrompt,
} from "./imageGen";
import { generateEducationalInfographicPosterPng } from "./infographicPoster";
import { streamText } from "ai";
import { formatLiveDateTimeContext, performLiveWebSearch, promptNeedsWebSearch } from "./webSearch";
import { normalizeStudioPowerLevel, resolveStudioLanguageModel } from "./studioModelFactory";

export { ProjectSandbox } from "./sandboxDo";
export { DirectoryBackupGateway };
export { StudioAgent };
export { CreationAgent };

function json(data: any, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
  });
}

function insufficientCreditsResponse(
  remainingCredits: number,
  requiredCredits: number,
  cors: Record<string, string>
): Response {
  const rem = Math.max(0, Math.round((Number(remainingCredits) || 0) * 100) / 100);
  const req = Math.max(0.01, Math.round((Number(requiredCredits) || 0.25) * 100) / 100);
  return json(
    {
      success: false,
      code: "INSUFFICIENT_CREDITS",
      remainingCredits: rem,
      requiredCredits: req,
      error: `Crédits IA insuffisants (solde actuel : ${rem} cr, requis : ${req} cr). Rechargez vos crédits IA pour continuer.`,
    },
    402,
    cors
  );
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
    // 0. Lecture directe du solde de crédits IA depuis D1 (user_ai_credits)
    //    Authentification StudyCloud JWT obligatoire — zéro usurpation d'userId
    // ------------------------------------------------------------------------
    if (url.pathname === "/api/ai/user/credits" && request.method === "GET") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) {
        return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      }
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }
      const snap = await getUserCreditsSnapshot(env.DB, auth.userId);
      return json(
        {
          success: true,
          aiBlocked: Boolean(snap.isBlocked),
          credits: {
            balance: snap.balance,
            credits_balance: snap.balance,
            remaining_credits: snap.balance,
            gift_remaining: snap.giftRemaining,
            purchased_remaining: snap.purchasedRemaining,
            totalPurchased: snap.purchasedRemaining,
            totalConsumed: snap.totalConsumed,
            tokensUsed: 0,
            tokens_per_credit: snap.tokensPerCredit,
            plan: snap.purchasedRemaining > 0 ? "IA Pro Étudiant" : "Étudiant Gratuit",
          },
        },
        200,
        cors
      );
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
    // 1A. Transcription vocale multilingue (99 langues) via Workers AI Whisper
    //     SÉCURITÉ : JWT obligatoire + vérification/débit atomique crédits IA + 10 Mo max
    // ------------------------------------------------------------------------
    if (url.pathname === "/api/voice/transcribe" && request.method === "POST") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) {
        return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      }
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }

      const rate = await checkDistributedRateLimit(env.DB, `voice_transcribe:${auth.userId}`, 30, 60_000);
      if (!rate.allowed) {
        return json({ success: false, error: "Trop de requêtes vocales. Patientez quelques secondes." }, 429, {
          ...cors,
          "Retry-After": String(rate.retryAfterSec),
        });
      }

      if (!env.AI) {
        return json({ success: false, error: "Service audio Cloudflare Workers AI indisponible." }, 503, cors);
      }
      if (!env.DB) {
        return json({ success: false, error: "Service de facturation crédits IA indisponible." }, 503, cors);
      }

      const contentType = String(request.headers.get("Content-Type") || "").toLowerCase();
      if (!contentType.includes("multipart/form-data")) {
        return json({ success: false, error: "Format multipart/form-data requis." }, 400, cors);
      }

      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return json({ success: false, error: "Impossible de lire les données audio." }, 400, cors);
      }

      const audioEntry = formData.get("audio");
      if (!audioEntry || typeof audioEntry === "string") {
        return json({ success: false, error: "Fichier audio manquant." }, 400, cors);
      }

      const audioBlob = audioEntry as Blob;
      const maxAudioBytes = 10 * 1024 * 1024; // 10 Mo max
      if (audioBlob.size < 200) {
        return json({ success: false, error: "Enregistrement audio trop court." }, 400, cors);
      }
      if (audioBlob.size > maxAudioBytes) {
        return json({ success: false, error: "Fichier audio trop volumineux (max 10 Mo)." }, 413, cors);
      }

      const mime = String(audioBlob.type || "").toLowerCase();
      if (mime && !mime.startsWith("audio/") && mime !== "application/octet-stream" && !mime.startsWith("video/webm")) {
        return json({ success: false, error: "Type MIME audio non pris en charge." }, 415, cors);
      }

      const transcribeRule = await resolveModelBillingRule(env.DB, {
        appId: "creation-ia",
        fallbackAppId: "assistant-delmas",
        modelId: "@cf/openai/whisper-large-v3-turbo",
        defaultBillingMode: "fixed_per_call",
        defaultFixedCredits: 0.5,
        defaultMinCredits: 0.5,
      });
      if (!transcribeRule.enabled) {
        return json({ success: false, error: "La transcription vocale IA est désactivée par l'administrateur." }, 403, cors);
      }
      const expectedCredits = computeCreditsFromRule(transcribeRule);
      const reserve = await reserveCreditsAtomically({
        db: env.DB,
        userId: auth.userId,
        actionType: "voice_transcribe",
        targetHold: expectedCredits,
        minRequiredBalance: expectedCredits,
        purchasedOnly: Boolean(transcribeRule.paidCreditsOnly),
      });
      if (!reserve.ok || !reserve.reservation) {
        if (reserve.reason === "DB_UNAVAILABLE") {
          return json({ success: false, error: "Vérification des crédits IA temporairement indisponible." }, 503, cors);
        }
        if (reserve.reason === "PURCHASED_CREDITS_REQUIRED") {
          return json(
            {
              success: false,
              code: "PAID_CREDITS_REQUIRED",
              error: "La transcription vocale IA est réservée aux crédits achetés.",
            },
            402,
            cors
          );
        }
        return insufficientCreditsResponse(reserve.remainingBalance || 0, expectedCredits, cors);
      }

      const rawLangHint = String(formData.get("language") || "").trim().toLowerCase();
      const langHint = /^[a-z]{2}$/.test(rawLangHint) ? rawLangHint : undefined;

      const bytes = new Uint8Array(await audioBlob.arrayBuffer());

      // Encodage base64 par blocs (sans débordement de pile) pour @cf/openai/whisper-large-v3-turbo
      let binStr = "";
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
        binStr += String.fromCharCode(...slice);
      }
      const audioBase64 = btoa(binStr);

      try {
        const turboInput: Record<string, any> = {
          audio: audioBase64,
          task: "transcribe",
        };
        if (langHint) turboInput.language = langHint;

        const turboRes: any = await (env.AI as any).run("@cf/openai/whisper-large-v3-turbo", turboInput);
        const text = String(turboRes?.text || "").trim();
        const detectedLanguage =
          typeof turboRes?.transcription_info?.language === "string"
            ? turboRes.transcription_info.language.trim().toLowerCase()
            : typeof turboRes?.language === "string"
            ? turboRes.language.trim().toLowerCase()
            : langHint || null;

        if (text) {
          const settled = await settleCreditReservation({
            db: env.DB,
            reservation: reserve.reservation,
            actualCredits: expectedCredits,
            promptTokens: Math.ceil(bytes.byteLength / 1000),
            completionTokens: Math.ceil(text.length / 4),
            totalTokens: Math.ceil(bytes.byteLength / 1000) + Math.ceil(text.length / 4),
            modelLabel: "@cf/openai/whisper-large-v3-turbo",
          });
          return json(
            {
              success: true,
              text,
              detectedLanguage,
              model: "@cf/openai/whisper-large-v3-turbo",
              creditsConsumed: settled.actualCredits,
              remainingCredits: settled.remainingCredits,
            },
            200,
            cors
          );
        }
      } catch {
        // Repli sur @cf/openai/whisper classique si turbo est momentanément indisponible
      }

      try {
        const whisperRes: any = await (env.AI as any).run("@cf/openai/whisper", {
          audio: Array.from(bytes),
        });
        const text = String(whisperRes?.text || "").trim();
        if (text) {
          const fbRule = await resolveModelBillingRule(env.DB, {
            appId: "creation-ia",
            fallbackAppId: "assistant-delmas",
            modelId: "@cf/openai/whisper",
            defaultBillingMode: "fixed_per_call",
            defaultFixedCredits: 0.5,
            defaultMinCredits: 0.5,
          });
          const actualCost = computeCreditsFromRule(fbRule);
          const settled = await settleCreditReservation({
            db: env.DB,
            reservation: reserve.reservation,
            actualCredits: actualCost,
            promptTokens: Math.ceil(bytes.byteLength / 1000),
            completionTokens: Math.ceil(text.length / 4),
            totalTokens: Math.ceil(bytes.byteLength / 1000) + Math.ceil(text.length / 4),
            modelLabel: "@cf/openai/whisper",
          });
          return json(
            {
              success: true,
              text,
              detectedLanguage: langHint || null,
              model: "@cf/openai/whisper",
              creditsConsumed: settled.actualCredits,
              remainingCredits: settled.remainingCredits,
            },
            200,
            cors
          );
        }
        await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "no_speech_detected" });
        return json({ success: false, error: "Aucune parole détectée dans l'audio." }, 422, cors);
      } catch {
        await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "whisper_error" });
        return json({ success: false, error: "Erreur lors de la transcription audio." }, 502, cors);
      }
    }

    // ------------------------------------------------------------------------
    // 1A-ter. Correction orthographique & ponctuation rapide du texte dicté / saisi
    //         Ne répond JAMAIS à la question : nettoie uniquement l'écriture.
    //         SÉCURITÉ : JWT obligatoire + débit atomique crédits IA.
    // ------------------------------------------------------------------------
    if (url.pathname === "/api/voice/proofread" && request.method === "POST") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) {
        return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      }
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }

      const rate = await checkDistributedRateLimit(env.DB, `voice_proofread:${auth.userId}`, 30, 60_000);
      if (!rate.allowed) {
        return json({ success: false, error: "Trop de demandes de correction. Patientez quelques secondes." }, 429, {
          ...cors,
          "Retry-After": String(rate.retryAfterSec),
        });
      }

      if (!env.AI) {
        return json({ success: false, error: "Service de correction indisponible." }, 503, cors);
      }
      if (!env.DB) {
        return json({ success: false, error: "Service de facturation crédits IA indisponible." }, 503, cors);
      }

      let body: any = null;
      try {
        body = await request.json();
      } catch {
        return json({ success: false, error: "Corps JSON invalide." }, 400, cors);
      }

      const rawText = String(body?.text || "").trim();
      if (rawText.length < 2) {
        return json({ success: false, error: "Texte trop court à corriger." }, 400, cors);
      }
      const boundedText = rawText.slice(0, 4000);

      const proofRule = await resolveModelBillingRule(env.DB, {
        appId: "creation-ia",
        fallbackAppId: "assistant-delmas",
        modelId: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        defaultBillingMode: "fixed_per_call",
        defaultFixedCredits: 0.25,
        defaultMinCredits: 0.25,
      });
      if (!proofRule.enabled) {
        return json({ success: false, error: "Le correcteur IA est désactivé par l'administrateur." }, 403, cors);
      }
      const estPromptTok = Math.max(60, Math.ceil((boundedText.length + 700) / 4));
      const estCredits = computeCreditsFromRule(proofRule, {
        promptTokens: estPromptTok,
        completionTokens: Math.ceil(boundedText.length / 4),
      });
      const reserve = await reserveCreditsAtomically({
        db: env.DB,
        userId: auth.userId,
        actionType: "voice_proofread",
        targetHold: estCredits,
        minRequiredBalance: Math.min(estCredits, proofRule.minCreditsPerCall),
        purchasedOnly: Boolean(proofRule.paidCreditsOnly),
      });
      if (!reserve.ok || !reserve.reservation) {
        if (reserve.reason === "DB_UNAVAILABLE") {
          return json({ success: false, error: "Vérification des crédits IA temporairement indisponible." }, 503, cors);
        }
        if (reserve.reason === "PURCHASED_CREDITS_REQUIRED") {
          return json(
            {
              success: false,
              code: "PAID_CREDITS_REQUIRED",
              error: "Le correcteur IA est réservé aux crédits achetés.",
            },
            402,
            cors
          );
        }
        return insufficientCreditsResponse(reserve.remainingBalance || 0, estCredits, cors);
      }

      const rawLangHint = String(body?.language || "").trim().slice(0, 12);
      const langInstruction = rawLangHint
        ? `Langue principale attendue : ${rawLangHint} (mais conserve toujours la langue réellement écrite dans <texte_brut>).`
        : "Conserve exactement la langue utilisée dans <texte_brut>.";

      const sysPrompt =
        "Tu es un correcteur orthographique, grammatical et syntaxique expert (niveau Antidote / académique). " +
        "Tu ne discutes JAMAIS avec l'utilisateur et tu ne réponds JAMAIS au contenu de sa phrase. " +
        "RÈGLES IMPÉRATIVES : " +
        "1. Lis uniquement le texte placé entre <texte_brut> et </texte_brut>. " +
        "2. Corrige TOUTES les fautes d'orthographe, de grammaire, de conjugaison, d'accords (genre/nombre), d'accents, d'homophones (a/à, et/est, ce/se, ces/ses, ou/où, é/er, ça/sa), de négation complète en français écrit (ex: « j'ai pas » -> « je n'ai pas », « c'est pas » -> « ce n'est pas »), de ponctuation, de majuscules, ainsi que le langage SMS/phonétique ou les erreurs de dictée vocale, pour produire une phrase claire, naturelle et irréprochable. " +
        "3. Garde EXACTEMENT le même sens, la même intention et le même type de phrase (une demande reste une demande, une affirmation reste une affirmation, une question reste une question). " +
        "4. INTERDICTION ABSOLUE de répondre au texte, d'ajouter des commentaires, d'expliquer les fautes, ou de proposer des questions / suggestions à l'utilisateur. " +
        "5. " + langInstruction + " " +
        "6. Réponds UNIQUEMENT par un objet JSON valide sur une seule ligne : {\"corrected\": \"...\"}.";

      const normalizeProofCompare = (s: string): string =>
        String(s || "")
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^\p{L}\p{N}\s]/gu, " ")
          .replace(/\s+/g, " ")
          .trim();

      const trigramSimilarity = (aRaw: string, bRaw: string): number => {
        const a = normalizeProofCompare(aRaw);
        const b = normalizeProofCompare(bRaw);
        if (a.length < 4 || b.length < 4) return 1;
        const setA = new Set<string>();
        const setB = new Set<string>();
        for (let i = 0; i <= a.length - 3; i++) setA.add(a.slice(i, i + 3));
        for (let i = 0; i <= b.length - 3; i++) setB.add(b.slice(i, i + 3));
        let inter = 0;
        for (const t of setA) {
          if (setB.has(t)) inter++;
        }
        const denom = Math.max(1, Math.min(setA.size, setB.size));
        return inter / denom;
      };

      const isPlausibleProofread = (original: string, candidate: string): boolean => {
        const orig = original.trim();
        const cand = candidate.trim();
        if (!cand || cand.length < 2) return false;
        if (cand === "[object Object]") return false;

        // Rejeter toute inflation anormale (signe d'une réponse IA ou d'une liste de propositions)
        const maxLen = orig.length <= 28 ? orig.length * 2.5 + 35 : orig.length * 1.65 + 50;
        const minLen = orig.length <= 16 ? 2 : Math.max(3, Math.floor(orig.length * 0.45) - 6);
        if (cand.length > maxLen || cand.length < minLen) return false;

        // Rejeter les listes numérotées / à puces créées artificiellement (propositions de questions)
        const origHasList = /(?:^|\n)\s*(?:[-*•]|\d+[.)])\s+/.test(orig);
        const candHasList = /(?:^|\n)\s*(?:[-*•]|\d+[.)])\s+/.test(cand);
        if (!origHasList && candHasList) return false;

        // Rejeter la multiplication de questions (l'IA qui propose des questions au lieu de corriger)
        const origQCount = (orig.match(/\?/g) || []).length;
        const candQCount = (cand.match(/\?/g) || []).length;
        if (candQCount >= 2 && candQCount > origQCount) return false;

        // Rejeter les réponses conversationnelles / propositions de l'assistant non présentes dans l'original
        const origNorm = normalizeProofCompare(orig);
        const candNorm = normalizeProofCompare(cand);
        const origFirstWord = origNorm.split(" ")[0] || "";
        const assistantChatterStart =
          /^(?:bien sur|avec plaisir|voici|voila quelques|voila des|voila le texte|texte corrige|correction|bonjour !|salut !|excellente question|je peux vous|je peux t|comment puis je|que souhaitez vous|que voulez vous|voulez vous|souhaitez vous|aimerais tu|veux tu que|n hesitez pas|sur quel sujet|pourriez vous preciser|sure|certainly|of course|here is|here are|would you like|what would you like)/i;
        if (assistantChatterStart.test(candNorm) && (!origFirstWord || !candNorm.startsWith(origFirstWord))) {
          return false;
        }

        // Rejeter si une phrase affirmative est transformée en question d'assistant (« Voulez-vous… ? »)
        const looksInterrogativeOrig =
          origQCount > 0 ||
          /\b(?:est ce|comment|pourquoi|quand|ou|quel|quelle|quels|quelles|qui|quoi|combien|peux tu|tu peux|pouvez vous|puis je|c est quoi|c koi|koi|kel|kelle|pk|pq|what|how|why|when|where|who|which|can you|could you|do you|does|is it|are you)\b/i.test(
            origNorm
          );
        if (
          !looksInterrogativeOrig &&
          candQCount > 0 &&
          /\b(?:voulez vous|souhaitez vous|veux tu|aimerais tu|avez vous besoin|que souhaitez|que voulez|sur quoi|quel sujet|would you like|do you want)\b/i.test(
            candNorm
          )
        ) {
          return false;
        }

        // Vérifier la fidélité au texte original (tolérant aux corrections SMS/phonétiques fortes sur phrases courtes)
        if (origNorm.length >= 20) {
          const triSim = trigramSimilarity(origNorm, candNorm);
          const origTokens = origNorm.split(" ").filter((w) => w.length >= 3);
          const candTokens = candNorm.split(" ").filter((w) => w.length >= 3);
          let tokenOverlap = 0;
          if (origTokens.length > 0 && candTokens.length > 0) {
            let hits = 0;
            for (const ot of origTokens) {
              const stem = ot.slice(0, Math.max(3, ot.length - 2));
              if (candTokens.some((ct) => ct === ot || ct.startsWith(stem) || ot.startsWith(ct.slice(0, Math.max(3, ct.length - 2))))) {
                hits++;
              }
            }
            tokenOverlap = hits / origTokens.length;
          }
          const minSim = origNorm.length >= 40 ? 0.28 : 0.2;
          if (Math.max(triSim, tokenOverlap) < minSim) {
            return false;
          }
        }

        return true;
      };

      const extractCorrectedText = (aiRes: any, original: string): string => {
        // 1. Workers AI parse automatiquement les réponses JSON valides en objet JS dans aiRes.response !
        if (aiRes?.response && typeof aiRes.response === "object") {
          const obj = aiRes.response as Record<string, unknown>;
          const direct =
            typeof obj.corrected === "string"
              ? obj.corrected
              : typeof obj.text === "string"
              ? obj.text
              : typeof obj.correctedText === "string"
              ? obj.correctedText
              : "";
          if (direct.trim()) {
            return direct.trim();
          }
        }

        const rawOutput =
          typeof aiRes?.response === "string"
            ? aiRes.response
            : typeof aiRes?.choices?.[0]?.message?.content === "string"
            ? aiRes.choices[0].message.content
            : "";

        let s = String(rawOutput || "").trim();
        if (!s) return "";
        // Retirer d'éventuels blocs Markdown ```json ... ```
        s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

        // 2. Parsing JSON strict sur chaîne
        const firstBrace = s.indexOf("{");
        const lastBrace = s.lastIndexOf("}");
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          const jsonSlice = s.slice(firstBrace, lastBrace + 1);
          try {
            const parsed = JSON.parse(jsonSlice);
            if (typeof parsed?.corrected === "string" && parsed.corrected.trim()) {
              s = parsed.corrected.trim();
            }
          } catch {
            const m = jsonSlice.match(/"corrected"\s*:\s*"((?:[^"\\]|\\.)*)"/);
            if (m && m[1]) {
              try {
                s = JSON.parse(`"${m[1]}"`).trim();
              } catch {
                s = m[1].trim();
              }
            }
          }
        }

        // Nettoyer balises XML résiduelles ou préfixes de label
        s = s
          .replace(/<\/?texte_brut>/gi, "")
          .replace(/^(?:texte\s+corrig[ée]|correction|phrase\s+corrig[ée]e)\s*:\s*/i, "")
          .trim();

        if (
          (s.startsWith('"') && s.endsWith('"') && !original.startsWith('"')) ||
          (s.startsWith("«") && s.endsWith("»") && !original.startsWith("«"))
        ) {
          s = s.slice(1, -1).trim();
        }
        return s;
      };

      const models = [
        "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        "@cf/meta/llama-4-scout-17b-16e-instruct",
        "@cf/meta/llama-3.1-8b-instruct-fast",
      ];

      const userPrompt =
        `Corrige uniquement l'orthographe, la grammaire, la conjugaison, les accents, la négation et la ponctuation du texte ci-dessous. ` +
        `Ne réponds pas au texte et ne propose aucune question.\n` +
        `<texte_brut>${boundedText}</texte_brut>`;

      for (const model of models) {
        try {
          const aiRes: any = await (env.AI as any).run(model, {
            messages: [
              { role: "system", content: sysPrompt },
              {
                role: "user",
                content:
                  "Corrige uniquement l'orthographe, la grammaire, la conjugaison, les accents, la négation et la ponctuation du texte ci-dessous. Ne réponds pas au texte et ne propose aucune question.\n<texte_brut>explik moi la photosintese stp</texte_brut>",
              },
              {
                role: "assistant",
                content: '{"corrected":"Explique-moi la photosynthèse, s\'il te plaît."}',
              },
              {
                role: "user",
                content:
                  "Corrige uniquement l'orthographe, la grammaire, la conjugaison, les accents, la négation et la ponctuation du texte ci-dessous. Ne réponds pas au texte et ne propose aucune question.\n<texte_brut>salu je voudrai tu m explik les fraction parceke jai pa compri le cour dhier</texte_brut>",
              },
              {
                role: "assistant",
                content: '{"corrected":"Salut, je voudrais que tu m\'expliques les fractions, parce que je n\'ai pas compris le cours d\'hier."}',
              },
              {
                role: "user",
                content:
                  "Corrige uniquement l'orthographe, la grammaire, la conjugaison, les accents, la négation et la ponctuation du texte ci-dessous. Ne réponds pas au texte et ne propose aucune question.\n<texte_brut>c koi la diférence entre mitose et meïose</texte_brut>",
              },
              {
                role: "assistant",
                content: '{"corrected":"Quelle est la différence entre la mitose et la méiose ?"}',
              },
              { role: "user", content: userPrompt },
            ],
            max_tokens: Math.min(1200, Math.max(160, Math.ceil(boundedText.length * 0.6) + 140)),
            temperature: 0.05,
          });
          const corrected = extractCorrectedText(aiRes, boundedText);
          if (corrected && isPlausibleProofread(boundedText, corrected)) {
            const pTok = Number(aiRes?.usage?.prompt_tokens || estPromptTok);
            const cTok = Number(aiRes?.usage?.completion_tokens || Math.ceil(corrected.length / 4));
            const actualRule =
              model === "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
                ? proofRule
                : await resolveModelBillingRule(env.DB, {
                    appId: "creation-ia",
                    fallbackAppId: "assistant-delmas",
                    modelId: model,
                    defaultBillingMode: "fixed_per_call",
                    defaultFixedCredits: 0.25,
                    defaultMinCredits: 0.25,
                  });
            const actualCost = computeCreditsFromRule(actualRule, { promptTokens: pTok, completionTokens: cTok });
            const settled = await settleCreditReservation({
              db: env.DB,
              reservation: reserve.reservation,
              actualCredits: actualCost,
              promptTokens: pTok,
              completionTokens: cTok,
              totalTokens: pTok + cTok,
              modelLabel: model,
            });
            return json(
              {
                success: true,
                correctedText: corrected,
                changed: corrected !== boundedText,
                model,
                creditsConsumed: settled.actualCredits,
                remainingCredits: settled.remainingCredits,
              },
              200,
              cors
            );
          }
        } catch {}
      }

      await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "proofread_fallback_unchanged" });
      return json({ success: true, correctedText: boundedText, changed: false, model: "fallback-unchanged" }, 200, cors);
    }

    // ------------------------------------------------------------------------
    // 1A-bis. Synthèse vocale neurale (<audio> compatible AEC matériel navigateur)
    //     Priorité 100 % CLOUDFLARE WORKERS AI (facture unifiée Cloudflare) :
    //       1. `@cf/myshell-ai/melotts` (FR, EN, ES, ZH, JA, KO — 100 % Cloudflare)
    //       2. `@cf/deepgram/aura-2-en` / `@cf/deepgram/aura-2-es` (EN/ES — 100 % Cloudflare)
    //       3. Optionnels externes (UNIQUEMENT si clé configurée ET activés dans Applications IA) :
    //          OpenAI `tts-1` / Google `gemini-2.5-flash-preview-tts`
    //       4. Signal propre `fallbackToBrowserTts: true` (0 crédit débité) si aucun moteur serveur.
    //     SÉCURITÉ : JWT obligatoire + débit atomique crédits IA + rate-limit strict (25/min).
    // ------------------------------------------------------------------------
    if (url.pathname === "/api/voice/speak" && request.method === "POST") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) {
        return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      }
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }

      const rate = await checkDistributedRateLimit(env.DB, `voice_speak:${auth.userId}`, 25, 60_000);
      if (!rate.allowed) {
        return json({ success: false, error: "Trop de requêtes de synthèse vocale. Patientez quelques secondes." }, 429, {
          ...cors,
          "Retry-After": String(rate.retryAfterSec),
        });
      }
      if (!env.DB) {
        return json({ success: false, error: "Service de facturation crédits IA indisponible." }, 503, cors);
      }

      let body: any = null;
      try {
        body = await request.json();
      } catch {
        return json({ success: false, error: "Corps JSON invalide." }, 400, cors);
      }

      const text = String(body?.text || "").replace(/\s+/g, " ").trim();
      if (!text || text.length > 700) {
        return json({ success: false, error: "Texte vocal requis (1 à 700 caractères)." }, 400, cors);
      }

      const rawLang = String(body?.language || "fr").trim().toLowerCase().slice(0, 2);
      const language = /^[a-z]{2}$/.test(rawLang) ? rawLang : "fr";
      const rawSpeed = Number(body?.speed);
      const speed = Number.isFinite(rawSpeed) ? Math.max(0.75, Math.min(1.45, rawSpeed)) : 1.0;

      // Résoudre les clés externes éventuelles + règles de facturation/activation du Tableau de Bord
      let openaiKey = String((env as any)?.OPENAI_API_KEY || "").trim();
      let geminiKey = String((env as any)?.GEMINI_API_KEY || "").trim();
      const auraModelId = language === "es" ? "@cf/deepgram/aura-2-es" : "@cf/deepgram/aura-2-en";
      const meloSupportedLangs = new Set(["fr", "en", "es", "zh", "ja", "ko"]);

      const [cfg, meloRule, auraRule, openaiRule, geminiRule] = await Promise.all([
        !openaiKey || !geminiKey
          ? env.DB.prepare("SELECT openai_api_key, gemini_api_key FROM robot_rouge_global_config WHERE id = 'default' LIMIT 1")
              .first<any>()
              .catch(() => null)
          : Promise.resolve(null),
        resolveModelBillingRule(env.DB, {
          appId: "creation-ia",
          fallbackAppId: "assistant-delmas",
          modelId: "@cf/myshell-ai/melotts",
          defaultBillingMode: "fixed_per_call",
          defaultFixedCredits: 1.5,
          defaultMinCredits: 1.5,
        }),
        resolveModelBillingRule(env.DB, {
          appId: "creation-ia",
          fallbackAppId: "assistant-delmas",
          modelId: auraModelId,
          defaultBillingMode: "fixed_per_call",
          defaultFixedCredits: 2.0,
          defaultMinCredits: 2.0,
        }),
        resolveModelBillingRule(env.DB, {
          appId: "creation-ia",
          fallbackAppId: "assistant-delmas",
          modelId: "tts-1",
          defaultBillingMode: "fixed_per_call",
          defaultFixedCredits: 2.5,
          defaultMinCredits: 2.5,
        }),
        resolveModelBillingRule(env.DB, {
          appId: "creation-ia",
          fallbackAppId: "assistant-delmas",
          modelId: "gemini-2.5-flash-preview-tts",
          defaultBillingMode: "fixed_per_call",
          defaultFixedCredits: 2.5,
          defaultMinCredits: 2.5,
        }),
      ]);

      if (!openaiKey && cfg?.openai_api_key) openaiKey = String(cfg.openai_api_key).trim();
      if (!geminiKey && cfg?.gemini_api_key) geminiKey = String(cfg.gemini_api_key).trim();

      const canUseMelo = Boolean(env.AI && meloSupportedLangs.has(language) && meloRule.enabled);
      const canUseAura = Boolean(env.AI && (language === "en" || language === "es") && auraRule.enabled);
      const canUseOpenAI = Boolean(openaiKey && openaiRule.enabled);
      const canUseGemini = Boolean(geminiKey && geminiRule.enabled);

      if (!canUseMelo && !canUseAura && !canUseOpenAI && !canUseGemini) {
        return json({ success: false, fallbackToBrowserTts: true, language }, 200, cors);
      }

      const candidateCosts: number[] = [];
      if (canUseMelo) candidateCosts.push(computeCreditsFromRule(meloRule));
      if (canUseAura) candidateCosts.push(computeCreditsFromRule(auraRule));
      if (canUseOpenAI) candidateCosts.push(computeCreditsFromRule(openaiRule));
      if (canUseGemini) candidateCosts.push(computeCreditsFromRule(geminiRule));
      const holdCredits = Math.max(...candidateCosts);
      const minNeeded = Math.min(...candidateCosts);

      const activeCandidateRules = [
        ...(canUseMelo ? [meloRule] : []),
        ...(canUseAura ? [auraRule] : []),
        ...(canUseOpenAI ? [openaiRule] : []),
        ...(canUseGemini ? [geminiRule] : []),
      ];
      const speakPaidOnly = activeCandidateRules.length > 0 && activeCandidateRules.every((r) => Boolean(r.paidCreditsOnly));
      const reserve = await reserveCreditsAtomically({
        db: env.DB,
        userId: auth.userId,
        actionType: "voice_speak",
        targetHold: holdCredits,
        minRequiredBalance: minNeeded,
        purchasedOnly: speakPaidOnly,
      });
      if (!reserve.ok || !reserve.reservation) {
        if (reserve.reason === "DB_UNAVAILABLE") {
          return json({ success: false, error: "Vérification des crédits IA temporairement indisponible." }, 503, cors);
        }
        if (reserve.reason === "PURCHASED_CREDITS_REQUIRED") {
          return json(
            {
              success: false,
              code: "PAID_CREDITS_REQUIRED",
              error: "La synthèse vocale IA est réservée aux crédits achetés.",
            },
            402,
            cors
          );
        }
        return insufficientCreditsResponse(reserve.remainingBalance || 0, minNeeded, cors);
      }

      const finishAudioResponse = async (
        bodyData: BodyInit,
        contentType: string,
        engineLabel: string,
        usedRule: typeof meloRule
      ): Promise<Response> => {
        const actualCost = computeCreditsFromRule(usedRule);
        const settled = await settleCreditReservation({
          db: env.DB,
          reservation: reserve.reservation!,
          actualCredits: actualCost,
          promptTokens: Math.ceil(text.length / 4),
          completionTokens: Math.ceil(text.length / 2),
          totalTokens: Math.ceil((text.length * 3) / 4),
          modelLabel: engineLabel,
        });
        return new Response(bodyData, {
          status: 200,
          headers: {
            ...cors,
            "Content-Type": contentType,
            "Cache-Control": "no-store",
            "X-Voice-Engine": engineLabel,
            "X-Credits-Consumed": String(settled.actualCredits),
            "X-Credits-Remaining": String(settled.remainingCredits),
          },
        });
      };

      // 1. PRIORITÉ 100 % CLOUDFLARE WORKERS AI : MeloTTS (FR, EN, ES, ZH, JA, KO)
      if (canUseMelo) {
        try {
          const meloLang = language === "ja" ? "jp" : language === "ko" ? "kr" : language;
          const meloRes: any = await (env.AI as any).run("@cf/myshell-ai/melotts", {
            prompt: text,
            lang: meloLang,
          });
          if (meloRes && typeof meloRes.audio === "string" && meloRes.audio.length > 100) {
            const audioBytes = base64ToUint8Array(meloRes.audio);
            return await finishAudioResponse(
              audioBytes as unknown as BodyInit,
              "audio/mpeg",
              "@cf/myshell-ai/melotts",
              meloRule
            );
          }
          if (meloRes instanceof Uint8Array || meloRes instanceof ArrayBuffer) {
            const len = meloRes instanceof Uint8Array ? meloRes.byteLength : meloRes.byteLength;
            if (len > 128) {
              return await finishAudioResponse(
                meloRes as unknown as BodyInit,
                "audio/mpeg",
                "@cf/myshell-ai/melotts",
                meloRule
              );
            }
          }
        } catch {
          // Bascule sur le moteur suivant
        }
      }

      // 2. CLOUDFLARE WORKERS AI : Deepgram Aura-2 (EN / ES natif)
      if (canUseAura) {
        const speaker = language === "es" ? "celeste" : "luna";
        try {
          const cfAudioRes: any = await (env.AI as any).run(
            auraModelId,
            { text, speaker, encoding: "mp3" },
            { returnRawResponse: true }
          );
          if (cfAudioRes instanceof Response && cfAudioRes.ok && cfAudioRes.body) {
            return await finishAudioResponse(
              cfAudioRes.body,
              cfAudioRes.headers.get("Content-Type") || "audio/mpeg",
              auraModelId,
              auraRule
            );
          }
          if (cfAudioRes instanceof ReadableStream) {
            return await finishAudioResponse(cfAudioRes, "audio/mpeg", auraModelId, auraRule);
          }
          if (cfAudioRes instanceof Uint8Array || cfAudioRes instanceof ArrayBuffer) {
            return await finishAudioResponse(cfAudioRes as unknown as BodyInit, "audio/mpeg", auraModelId, auraRule);
          }
        } catch {
          // Bascule sur le moteur suivant
        }
      }

      // 3. OPTIONNEL EXTERNE : OpenAI TTS (`tts-1`) — uniquement si clé configurée ET activé dans Applications IA
      if (canUseOpenAI) {
        try {
          const allowedVoices = new Set(["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"]);
          const requestedVoice = String(body?.voice || "").toLowerCase().trim();
          const voice = allowedVoices.has(requestedVoice) ? requestedVoice : "nova";
          const oaiRes = await fetch("https://api.openai.com/v1/audio/speech", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${openaiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "tts-1",
              voice,
              input: text,
              speed,
              response_format: "mp3",
            }),
            signal: AbortSignal.timeout(12_000),
          });
          if (oaiRes.ok && oaiRes.body) {
            return await finishAudioResponse(oaiRes.body, "audio/mpeg", "tts-1", openaiRule);
          }
        } catch {
          // Bascule sur le moteur suivant
        }
      }

      // 4. OPTIONNEL EXTERNE : Gemini Neural TTS — uniquement si clé configurée ET activé dans Applications IA
      if (canUseGemini) {
        try {
          const allowedGeminiVoices = new Set(["Kore", "Puck", "Aoede", "Charon", "Fenrir", "Leda", "Zephyr"]);
          const requestedVoice = String(body?.voice || "").trim();
          const voiceName = allowedGeminiVoices.has(requestedVoice) ? requestedVoice : "Aoede";
          const gemRes = await fetch(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": geminiKey,
              },
              body: JSON.stringify({
                contents: [{ parts: [{ text }] }],
                generationConfig: {
                  responseModalities: ["AUDIO"],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName },
                    },
                  },
                },
              }),
              signal: AbortSignal.timeout(14_000),
            }
          );
          if (gemRes.ok) {
            const gemData: any = await gemRes.json().catch(() => null);
            const inline = gemData?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
            if (inline?.data && typeof inline.data === "string") {
              const pcmBytes = base64ToUint8Array(inline.data);
              const mime = String(inline.mimeType || "").toLowerCase();
              if (mime.includes("mpeg") || mime.includes("mp3") || mime.includes("wav") || mime.includes("ogg")) {
                return await finishAudioResponse(
                  pcmBytes as unknown as BodyInit,
                  mime,
                  "gemini-2.5-flash-preview-tts",
                  geminiRule
                );
              }
              const sampleRate = 24000;
              const wav = new Uint8Array(44 + pcmBytes.length);
              const view = new DataView(wav.buffer);
              const writeStr = (off: number, s: string) => {
                for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
              };
              writeStr(0, "RIFF");
              view.setUint32(4, 36 + pcmBytes.length, true);
              writeStr(8, "WAVE");
              writeStr(12, "fmt ");
              view.setUint32(16, 16, true);
              view.setUint16(20, 1, true);
              view.setUint16(22, 1, true);
              view.setUint32(24, sampleRate, true);
              view.setUint32(28, sampleRate * 2, true);
              view.setUint16(32, 2, true);
              view.setUint16(34, 16, true);
              writeStr(36, "data");
              view.setUint32(40, pcmBytes.length, true);
              wav.set(pcmBytes, 44);
              return await finishAudioResponse(
                wav as unknown as BodyInit,
                "audio/wav",
                "gemini-2.5-flash-preview-tts",
                geminiRule
              );
            }
          }
        } catch {
          // Bascule sur la voix navigateur
        }
      }

      // Aucun audio généré côté serveur -> remboursement intégral immédiat
      await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "tts_browser_fallback" });
      return json(
        {
          success: false,
          fallbackToBrowserTts: true,
          language,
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

      const studioAppAccess = await checkSandboxAppAccess(env.DB, auth.userId, "red_robot").catch(() => null);
      if (studioAppAccess && !studioAppAccess.allowed) {
        return json(
          {
            success: false,
            code: "APP_PAYMENT_REQUIRED",
            appKey: "red_robot",
            status: studioAppAccess.status,
            error: studioAppAccess.reason || "Un abonnement actif est requis pour utiliser DKD Studio / Applications IA.",
          },
          402,
          cors
        );
      }

      const studioRate = await checkDistributedRateLimit(env.DB, `studio_agent:${auth.userId}`, 40, 60_000);
      if (!studioRate.allowed) {
        return json(
          {
            success: false,
            code: "RATE_LIMITED",
            error: "Trop de requêtes sur DKD Studio. Patientez quelques secondes avant de réessayer.",
          },
          429,
          cors
        );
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
    // 1C-bis. Discussion vocale directe ultra-rapide branchée sur le SDK `CreationAgent` :
    //     POST /api/voice/chat
    //     - Branchée directement sur la mémoire SQLite du Durable Object `CreationAgent` (< 5 ms) :
    //       connaît TOUS les fichiers de la conversation + fichier prioritaire sélectionné + créations
    //     - Interdit de réciter les noms bruts de fichiers (« J'ai sous les yeux le fichier... »)
    //     - Verrouille strictement la langue choisie (ex: français -> zéro mélange de langues)
    //     - Streaming immédiat @cf/meta/llama-3.3-70b-instruct-fp8-fast (budget tokens dynamique)
    //     - SÉCURITÉ : JWT StudyCloud obligatoire + isolation DO `(userId, convId)` + rate-limit
    // ------------------------------------------------------------------------
    // Génération d'images à la demande (chat vocal/texte) : texte -> image via
    // Workers AI (Flux/SDXL, voir imageGen.ts), stockage R2 privé, accès par
    // jeton de session (en-tête ou ?token= pour les balises <img>).
    const imageFileMatch = url.pathname.match(/^\/api\/images\/file\/([0-9a-f-]{36})\.(jpg|png|webp)$/i);
    if (imageFileMatch && request.method === "GET") {
      const queryToken = (url.searchParams.get("token") || "").trim();
      const authRequest =
        !request.headers.get("Authorization") && !request.headers.get("X-StudyCloud-Token") && queryToken
          ? new Request(url.origin + url.pathname, { headers: { Authorization: `Bearer ${queryToken}` } })
          : request;
      const auth = await resolveVerifiedStudyCloudUser(authRequest, env.DB);
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }
      const imgKey = `ai-images/${auth.userId}/${imageFileMatch[1]}.${imageFileMatch[2].toLowerCase()}`;
      const obj = await env.BUCKET.get(imgKey).catch(() => null);
      if (!obj) return json({ success: false, error: "Image introuvable." }, 404, cors);
      const contentType =
        obj.httpMetadata?.contentType ||
        (imageFileMatch[2].toLowerCase() === "png" ? "image/png" : imageFileMatch[2].toLowerCase() === "webp" ? "image/webp" : "image/jpeg");
      return new Response(obj.body, {
        headers: {
          ...cors,
          "Content-Type": contentType,
          "Cache-Control": "private, max-age=3600",
          "Cross-Origin-Resource-Policy": "cross-origin",
        },
      });
    }

    if (url.pathname === "/api/images/generate" && request.method === "POST") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      if (!auth.verified || !auth.userId) return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      const rate = await checkDistributedRateLimit(env.DB, `voice_image:${auth.userId}`, 10, 60_000);
      if (!rate.allowed) {
        return json({ success: false, error: "Trop de générations d'images. Patientez quelques secondes." }, 429, {
          ...cors,
          "Retry-After": String(rate.retryAfterSec),
        });
      }
      if (!env.DB) return json({ success: false, error: "Service de facturation crédits IA indisponible." }, 503, cors);

      let body: any = null;
      try {
        body = await request.json();
      } catch {
        return json({ success: false, error: "Corps JSON invalide." }, 400, cors);
      }
      const promptRaw = String(body?.prompt || "").trim().slice(0, 520);
      const kind = String(body?.kind || "image").trim().toLowerCase();
      const creationId = typeof body?.creationId === "string" ? body.creationId.trim().slice(0, 120) : "";
      if (!promptRaw) return json({ success: false, error: "Description d'image vide." }, 400, cors);
      const mode = String(body?.mode || (kind === "enhance" ? "enhance" : "generate")).trim().toLowerCase();

      // Validation préliminaire du mode enhance avant pré-réservation des crédits
      let sourceB64 = "";
      if (mode === "enhance") {
        sourceB64 = stripDataUrlBase64Prefix(String(body?.imageBase64 || ""));
        if (sourceB64.length < 100) {
          return json({ success: false, error: "Joignez une photo à améliorer." }, 400, cors);
        }
        if (sourceB64.length > 11_000_000) {
          return json({ success: false, error: "Image trop lourde à améliorer (8 Mo max)." }, 400, cors);
        }
        let isValidRasterHeader = false;
        try {
          const headB64 = sourceB64.slice(0, 48);
          const padLen = headB64.length % 4 === 0 ? 0 : 4 - (headB64.length % 4);
          const bin = atob(headB64 + "=".repeat(padLen));
          const b = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
          const asc = (s: number, e: number) => Array.from(b.slice(s, e)).map((c) => String.fromCharCode(c)).join("");
          const isJpeg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
          const isPng =
            b.length >= 8 &&
            b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
            b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
          const isGif = b.length >= 6 && (asc(0, 6) === "GIF87a" || asc(0, 6) === "GIF89a");
          const isBmp = b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d;
          const isWebp = b.length >= 12 && asc(0, 4) === "RIFF" && asc(8, 12) === "WEBP";
          const isAvifHeic =
            b.length >= 12 &&
            asc(4, 8) === "ftyp" &&
            ["avif", "avis", "heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(asc(8, 12).toLowerCase());
          isValidRasterHeader = isJpeg || isPng || isGif || isBmp || isWebp || isAvifHeic;
        } catch {}
        if (!isValidRasterHeader) {
          return json(
            {
              success: false,
              error: "Fichier non compatible : l'amélioration de photo accepte uniquement une image valide (JPG, PNG, WebP, GIF, BMP).",
            },
            400,
            cors
          );
        }
      }

      // 1. Pré-vérification du quota de stockage R2 AVANT de dépenser du calcul IA
      const estimatedR2Bytes = kind === "infographic" ? 1_500_000 : 512_000;
      const preQuota = await checkUserStudyCloudStorageQuota(env.DB, auth.userId, estimatedR2Bytes);
      if (!preQuota.allowed) {
        return json({ success: false, code: "STORAGE_QUOTA_EXCEEDED", error: preQuota.error || "Espace de stockage StudyCloud insuffisant." }, 413, cors);
      }

      // 2. Résolution dynamique du tarif depuis le Tableau de Bord (Applications IA -> Modèle)
      const primaryModelId =
        kind === "infographic"
          ? "pipeline:infographic-hd"
          : mode === "enhance"
          ? "@cf/black-forest-labs/flux-2-klein-9b"
          : "@cf/black-forest-labs/flux-1-schnell";
      const defaultFixed = kind === "infographic" ? 8.0 : mode === "enhance" ? 5.0 : 3.0;
      const actionType =
        kind === "infographic" ? "image_infographic" : mode === "enhance" ? "image_enhance" : "image_generate";

      const imgRule = await resolveModelBillingRule(env.DB, {
        appId: "creation-ia",
        fallbackAppIds: ["images-ia", "assistant-delmas"],
        modelId: primaryModelId,
        defaultBillingMode: "fixed_per_call",
        defaultFixedCredits: defaultFixed,
        defaultMinCredits: defaultFixed,
      });
      if (!imgRule.enabled) {
        return json({ success: false, error: "Ce service de génération visuelle est désactivé par l'administrateur." }, 403, cors);
      }

      const expectedCredits = computeCreditsFromRule(imgRule);
      const reserve = await reserveCreditsAtomically({
        db: env.DB,
        userId: auth.userId,
        projectId: creationId || null,
        actionType,
        targetHold: expectedCredits,
        minRequiredBalance: expectedCredits,
        purchasedOnly: Boolean(imgRule.paidCreditsOnly),
      });
      if (!reserve.ok || !reserve.reservation) {
        if (reserve.reason === "DB_UNAVAILABLE") {
          return json({ success: false, error: "Vérification des crédits IA temporairement indisponible." }, 503, cors);
        }
        if (reserve.reason === "PURCHASED_CREDITS_REQUIRED") {
          return json(
            {
              success: false,
              code: "PAID_CREDITS_REQUIRED",
              error: "Ce service de génération visuelle est réservé aux crédits achetés.",
            },
            402,
            cors
          );
        }
        return insufficientCreditsResponse(reserve.remainingBalance || 0, expectedCredits, cors);
      }

      const reportD1Stage = async (stage: number, progressPercent: number, progressText: string) => {
        if (!creationId || !env.DB) return;
        try {
          const payload = JSON.stringify({
            status: "generating",
            stage,
            totalStages: 4,
            progressPercent,
            progressText,
            updatedAt: Date.now(),
          });
          await env.DB.prepare(
            `UPDATE ai_generated_contents
             SET content_json = ?
             WHERE id = ? AND user_id = ?
               AND (content_json LIKE '%"status":"generating"%' OR content_json LIKE '%"status":"queued"%' OR content_json IS NULL)`
          )
            .bind(payload, creationId, auth.userId)
            .run();
        } catch {}
      };

      const saveImageAndSettle = async (params: {
        bytes: Uint8Array;
        ext: string;
        modelUsed?: string;
        title?: string;
        billingModelId: string;
        fallbackDefaultCredits: number;
      }): Promise<Response> => {
        // Vérification exacte du quota stockage R2 sur la taille réelle du fichier généré
        const exactQuota = await checkUserStudyCloudStorageQuota(env.DB, auth.userId!, params.bytes.byteLength);
        if (!exactQuota.allowed) {
          await refundCreditReservation({ db: env.DB, reservation: reserve.reservation!, reason: "r2_quota_exceeded" });
          return json(
            { success: false, code: "STORAGE_QUOTA_EXCEEDED", error: exactQuota.error || "Espace de stockage StudyCloud insuffisant." },
            413,
            cors
          );
        }

        const imgId = crypto.randomUUID();
        const imgKey = `ai-images/${auth.userId}/${imgId}.${params.ext}`;
        try {
          await env.BUCKET.put(imgKey, params.bytes, {
            httpMetadata: {
              contentType: params.ext === "png" ? "image/png" : params.ext === "webp" ? "image/webp" : "image/jpeg",
            },
          });
        } catch {
          await refundCreditReservation({ db: env.DB, reservation: reserve.reservation!, reason: "r2_put_failed" });
          return json({ success: false, error: "Stockage de l'image générée impossible." }, 500, cors);
        }

        await recordUserR2StorageDelta(env.DB, auth.userId!, params.bytes.byteLength);

        const finalRule =
          params.billingModelId === primaryModelId
            ? imgRule
            : await resolveModelBillingRule(env.DB, {
                appId: "creation-ia",
                fallbackAppIds: ["images-ia", "assistant-delmas"],
                modelId: params.billingModelId,
                defaultBillingMode: "fixed_per_call",
                defaultFixedCredits: params.fallbackDefaultCredits,
                defaultMinCredits: params.fallbackDefaultCredits,
              });
        const finalCost = computeCreditsFromRule(finalRule);
        const settled = await settleCreditReservation({
          db: env.DB,
          reservation: reserve.reservation!,
          actualCredits: finalCost,
          promptTokens: Math.ceil(promptRaw.length / 4),
          completionTokens: Math.ceil(params.bytes.byteLength / 1024),
          totalTokens: Math.ceil(promptRaw.length / 4) + Math.ceil(params.bytes.byteLength / 1024),
          modelLabel: params.billingModelId,
        });

        return json(
          {
            success: true,
            url: `/api/images/file/${imgId}.${params.ext}`,
            title: params.title || undefined,
            modelUsed: params.modelUsed || undefined,
            creditsConsumed: settled.actualCredits,
            remainingCredits: settled.remainingCredits,
          },
          200,
          cors
        );
      };

      try {
        if (mode === "enhance") {
          await reportD1Stage(2, 42, "Analyse de la photo et préparation des corrections…");
          const enhancePrompt =
            promptRaw && (promptRaw.length >= 16 || !/^(améliore|améliorer|corrige|embellis|retouche)\s*$/i.test(promptRaw))
              ? `${promptRaw}. Preserve the exact subject and composition of image 0, high sharpness, natural lighting, no watermark.`
              : "Enhance image 0: sharper details, balanced natural colors, improved lighting, strictly preserve the exact same subject and composition.";
          await reportD1Stage(3, 72, "Retouche HD et équilibrage des couleurs…");
          const generated = await enhanceWorkspaceImageBase64(env, sourceB64, enhancePrompt);
          if (!generated.ok || !generated.base64) {
            await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "enhance_failed" });
            return json({ success: false, error: "La génération d'image est temporairement indisponible. Réessayez dans quelques instants." }, 502, cors);
          }
          await reportD1Stage(4, 94, "Enregistrement de la photo retouchée…");
          const bytes = Uint8Array.from(atob(generated.base64), (c) => c.charCodeAt(0));
          return await saveImageAndSettle({
            bytes,
            ext: generated.ext,
            modelUsed: generated.modelUsed,
            billingModelId: generated.modelUsed || "@cf/black-forest-labs/flux-2-klein-9b",
            fallbackDefaultCredits: 5.0,
          });
        }

        if (kind === "infographic") {
          const incomingImages = Array.isArray(body?.images)
            ? body.images
                .filter((im: any) => im && typeof im.base64 === "string" && im.base64.length > 100)
                .slice(0, 3)
                .map((im: any) => ({
                  base64: stripDataUrlBase64Prefix(String(im.base64)),
                  mimeType: typeof im.mimeType === "string" ? im.mimeType : "image/jpeg",
                  name: typeof im.name === "string" ? im.name : undefined,
                }))
            : [];

          const posterRes = await generateEducationalInfographicPosterPng(env, {
            subject: promptRaw,
            courseText: String(body?.context || ""),
            courseImages: incomingImages,
            onProgress: reportD1Stage,
          });
          if (!posterRes.ok || !posterRes.bytes) {
            await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "infographic_failed" });
            return json(
              {
                success: false,
                error: posterRes.error || "La génération de l'infographie est temporairement indisponible. Réessayez dans quelques instants.",
              },
              502,
              cors
            );
          }

          await reportD1Stage(4, 96, "Enregistrement de l'affiche HD…");
          return await saveImageAndSettle({
            bytes: posterRes.bytes,
            ext: posterRes.ext,
            modelUsed: posterRes.modelUsed,
            title: posterRes.title,
            billingModelId: "pipeline:infographic-hd",
            fallbackDefaultCredits: 8.0,
          });
        }

        const fileContext = typeof body?.context === "string" ? body.context.trim() : "";
        const fileName = typeof body?.fileName === "string" ? body.fileName.trim() : "";
        let effectivePrompt = promptRaw;
        let synthesizedTitle: string | undefined;

        if (fileContext.length >= 20) {
          await reportD1Stage(2, 42, "Analyse du fichier et conception de la scène visuelle…");
          const grounded = await synthesizeGroundedImagePrompt(env, {
            userRequest: promptRaw,
            fileContext,
            fileName: fileName || undefined,
          });
          effectivePrompt = grounded.imagePrompt;
          synthesizedTitle = grounded.title;
        } else {
          await reportD1Stage(2, 44, "Préparation de la composition visuelle…");
        }
        await reportD1Stage(3, 68, "Génération de l'image haute définition…");
        const generated = await generateWorkspaceImageBase64(
          env,
          effectivePrompt,
          { width: 1024, height: 1024 },
          kind === "illustration" ? "illustration" : "photo"
        );
        if (!generated.ok || !generated.base64) {
          await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "image_generate_failed" });
          return json(
            {
              success: false,
              error: "La génération d'image est temporairement indisponible. Réessayez dans quelques instants.",
            },
            502,
            cors
          );
        }
        await reportD1Stage(4, 94, "Enregistrement de l'image…");
        const bytes = Uint8Array.from(atob(generated.base64), (c) => c.charCodeAt(0));
        const usedMod = generated.modelUsed || "@cf/black-forest-labs/flux-1-schnell";
        const fbDef =
          usedMod.includes("flux-2") || usedMod.includes("lucid-origin") ? 5.0 : 3.0;
        return await saveImageAndSettle({
          bytes,
          ext: generated.ext,
          modelUsed: usedMod,
          title: synthesizedTitle,
          billingModelId: usedMod,
          fallbackDefaultCredits: fbDef,
        });
      } catch (err: any) {
        await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "image_exception" });
        return json({ success: false, error: err?.message || "Erreur lors de la génération d'image." }, 500, cors);
      }
    }

    if (url.pathname === "/api/voice/chat" && request.method === "POST") {
      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) {
        return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      }
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }

      const rate = await checkDistributedRateLimit(env.DB, `voice_chat:${auth.userId}`, 45, 60_000);
      if (!rate.allowed) {
        return json({ success: false, error: "Trop de requêtes vocales. Patientez quelques secondes." }, 429, {
          ...cors,
          "Retry-After": String(rate.retryAfterSec),
        });
      }

      let body: any = null;
      try {
        body = await request.json();
      } catch {
        return json({ success: false, error: "Corps JSON invalide." }, 400, cors);
      }

      const message = String(body?.message || "").trim().slice(0, 1800);
      if (!message) {
        return json({ success: false, error: "Message vocal vide." }, 400, cors);
      }

      const rawLang = String(body?.language || "fr").trim().toLowerCase().slice(0, 2);
      const langCode = /^[a-z]{2}$/.test(rawLang) ? rawLang : "fr";
      const LANG_LABELS: Record<string, string> = {
        fr: "français",
        en: "English",
        es: "español",
        de: "Deutsch",
        it: "italiano",
        pt: "português",
        ar: "العربية",
        zh: "中文",
        ja: "日本語",
        ru: "русский",
        nl: "Nederlands",
        tr: "Türkçe",
        pl: "polski",
        ko: "한국어",
        hi: "हिन्दी",
      };
      const targetLangLabel = LANG_LABELS[langCode] || "français";
      const assistantName = String(body?.assistantName || "Agent Delmas").trim().slice(0, 60);
      const rawConvId = String(body?.conversationId || "").trim();
      const safeConvId = rawConvId.replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 96);
      const priorityFileId = String(body?.priorityFileId || "").trim().slice(0, 160);

      const cleanHumanTitle = (raw: string): string => {
        const t = String(raw || "")
          .trim()
          .replace(/\.[a-z0-9]{1,6}$/i, "")
          .replace(/^\d{10,14}[_-]+/, "")
          .replace(/[_-]+/g, " ")
          .replace(/\b(?:final|copie|copy|v\d+|rev\d+|scan|export|download)\b/gi, " ")
          .replace(/\s{2,}/g, " ")
          .trim();
        return t.length > 56 ? t.slice(0, 53).trim() + "…" : t;
      };

      // Validation stricte des éventuels fichiers fraîchement sélectionnés transmis par le client
      const fallbackFilesRaw = Array.isArray(body?.fallbackFiles) ? body.fallbackFiles.slice(0, 4) : [];
      const sanitizedFallbackFiles: Array<{
        fileId: string;
        fileName: string;
        mimeType?: string;
        extractedText?: string;
        isPriority?: boolean;
      }> = [];
      for (const f of fallbackFilesRaw) {
        const fId = String(f?.fileId || "").trim().slice(0, 160);
        const fName = String(f?.fileName || "").trim().slice(0, 200);
        if (!fId || !fName) continue;
        sanitizedFallbackFiles.push({
          fileId: fId,
          fileName: fName,
          mimeType: String(f?.mimeType || "").trim().slice(0, 100),
          extractedText: String(f?.extractedText || "").trim().slice(0, 60_000),
          isPriority: Boolean(f?.isPriority),
        });
      }

      // Compatibilité descendante si seul documentName / documentSummary est envoyé
      const legacyDocName = String(body?.documentName || "").trim().slice(0, 180);
      const legacyDocSummary = String(body?.documentSummary || "").trim().slice(0, 6000);
      if (sanitizedFallbackFiles.length === 0 && (legacyDocName || legacyDocSummary)) {
        sanitizedFallbackFiles.push({
          fileId: priorityFileId || legacyDocName || "active-doc",
          fileName: legacyDocName || "Document actif",
          extractedText: legacyDocSummary,
          isPriority: true,
        });
      }

      // Lecture temps réel (< 5 ms) depuis le Durable Object SDK `CreationAgent` scopé (userId, convId)
      let sdkBundle: {
        totalFiles: number;
        priorityFile: { fileId: string; humanTitle: string; rawName: string; summary: string } | null;
        catalogLines: string[];
        priorityExcerpt: string;
        secondaryExcerpts: Array<{ humanTitle: string; text: string }>;
        recentCreationTitles: string[];
        isCasualChitchat: boolean;
      } | null = null;

      if (safeConvId && safeConvId !== "default" && env.CREATION_AGENT) {
        try {
          const scopedDoName = `${auth.userId}__${safeConvId}`;
          const doId = env.CREATION_AGENT.idFromName(scopedDoName);
          const stub = env.CREATION_AGENT.get(doId);
          sdkBundle = await stub.getVoiceContextBundle({
            query: message,
            priorityFileId: priorityFileId || undefined,
            fallbackFiles: sanitizedFallbackFiles,
          });
        } catch {
          sdkBundle = null;
        }
      }

      const historyRaw = Array.isArray(body?.history) ? body.history : [];
      const historyMsgs: Array<{ role: "user" | "assistant"; content: string }> = historyRaw
        .slice(-8)
        .map((m: any) => ({
          role: m?.role === "assistant" ? ("assistant" as const) : ("user" as const),
          content: String(m?.content || "").trim().slice(0, 480),
        }))
        .filter((m: { content: string }) => m.content.length > 0);

      const clientTimeZone = String(body?.timeZone || "").trim().slice(0, 64);
      const liveDateTime = formatLiveDateTimeContext(clientTimeZone, langCode);

      const wantsDetailedAnswer =
        /\b(d[ée]taille|en d[ée]tail|explique(?:-moi)?\s+(?:bien|tout|en profondeur|compl[èe]tement)|d[ée]veloppe|r[ée]sume(?:-moi)?\s+(?:tout|le cours|le chapitre|le document)|[ée]tape par [ée]tape|donne(?:-moi)? des exemples|fais(?:-moi)? un cours|approfondis)\b/i.test(
          message
        );

      const systemParts: string[] = [
        `Tu es ${assistantName}, un assistant vocal brillant, chaleureux et ultra-naturel dans StudyCloud, directement relié aux documents de la conversation.`,
        `LANGUE : réponds naturellement en ${targetLangLabel}. Si l'utilisateur te parle clairement dans une autre langue (anglais, espagnol, allemand, arabe, chinois, etc.) ou te demande de parler une autre langue, réponds immédiatement et entièrement dans cette langue.`,
        liveDateTime.promptBlock,
        `DÉCLENCHEMENT DES CRÉATIONS (TRÈS IMPORTANT) :`,
        `- Si l'utilisateur demande de CRÉER, GÉNÉRER ou LANCER un support dans le menu Mes Créations (QCM, quiz, questionnaire, vrai ou faux, flashcards / cartes mémoires, carte mentale, fiche de résumé, exercices, devoir, image, document PDF), NE RÉCITE JAMAIS les questions ou la création à l'oral !`,
        `- Réponds alors EXCLUSIVEMENT par le jeton exact [[LAUNCH_CREATION]] (rien d'autre) afin que StudyCloud lance immédiatement l'agent de création avec le modèle choisi par l'utilisateur.`,
        `- Attention : si l'utilisateur demande simplement d'EXPLIQUER un cours ou de discuter (sans créer de support), réponds normalement à l'oral sans ce jeton.`,
        `RÈGLE ABSOLUE SUR LES NOMS DE FICHIERS (TRÈS IMPORTANT) :`,
        `- NE RÉCITE JAMAIS le nom brut d'un fichier, son extension (.pdf, .docx, .pptx, etc.), ses underscores (_), ses numéros techniques ou de longs titres complets.`,
        `- NE COMMENCE JAMAIS tes phrases par des formules robotiques comme « J'ai sous les yeux le fichier… », « D'après le document intitulé… », « Dans le fichier… » ou « J'ai bien reçu ton document ».`,
        `- Parle comme un humain intelligent : dis simplement « dans ton cours », « ici », « sur ce chapitre », ou évoque le thème en 2 ou 3 mots naturels — et ne cite le titre simplifié d'un document que si l'utilisateur te demande quels documents sont liés ou compare plusieurs fichiers.`,
        `INTELLIGENCE & STYLE ORAL NATUREL :`,
        `- Parle comme un vrai mentor cultivé et sympa : va droit au but dès les premiers mots, avec des explications limpides, un vrai raisonnement et des exemples concrets quand c'est utile.`,
        `- Si l'utilisateur veut simplement discuter de façon libre ou détendue, réponds naturellement sans le ramener de force vers ses cours ni lui imposer d'exercices.`,
        `- Dès qu'il pose une question sur un document (celui sélectionné en priorité ou un autre lié à la conversation), réponds directement à partir du vrai contenu fourni ci-dessous sans jamais prétendre que tu n'y as pas accès.`,
        wantsDetailedAnswer
          ? `FORMAT VOCAL : réponse claire, structurée oralement et riche (4 à 7 phrases fluides), sans aucun Markdown, puce, astérisque, émoji ni code brut.`
          : `FORMAT VOCAL : 2 à 4 phrases fluides, vivantes et percutantes (ou 1 à 2 phrases pour une salutation), faciles à écouter. Aucun Markdown, aucune puce, aucun astérisque, aucun émoji, aucun code brut.`,
      ];

      const fallbackHasText = sanitizedFallbackFiles.some((f) => (f.extractedText?.length || 0) >= 40);
      // Si le bundle DO connaît le fichier mais sans extrait exploitable alors
      // que le client a envoyé le vrai texte, préférer le contenu client :
      // sinon le modèle ne reçoit que le titre/catalogue et répond « probablement… ».
      const bundleUsable = Boolean(
        sdkBundle &&
          sdkBundle.totalFiles > 0 &&
          (sdkBundle.isCasualChitchat || sdkBundle.priorityExcerpt || !fallbackHasText)
      );
      if (bundleUsable && sdkBundle) {
        if (sdkBundle.isCasualChitchat) {
          systemParts.push(
            `\nNote silencieuse : ${sdkBundle.totalFiles} document(s) sont prêts en mémoire pour cette conversation si l'utilisateur pose une question dessus, mais ne les mentionne pas pour une simple salutation.`
          );
        } else {
          systemParts.push(
            `\nDOCUMENTS LIÉS À CETTE CONVERSATION (${sdkBundle.totalFiles} au total, numérotés #1, #2, #3...) :\n${sdkBundle.catalogLines.join("\n")}`
          );
          const explicitVoiceTarget = (sdkBundle.secondaryExcerpts as Array<{ humanTitle: string; text: string; order?: number; isExplicitTarget?: boolean }>).find(
            (s) => s.isExplicitTarget
          );
          if (explicitVoiceTarget) {
            systemParts.push(
              `\nDOCUMENT EXPLICITEMENT DEMANDÉ PAR L'UTILISATEUR (#${explicitVoiceTarget.order || "?"} — sujet : ${explicitVoiceTarget.humanTitle}) — RÉPONDS PRIORITAIREMENT À PARTIR DE CE DOCUMENT :\n${explicitVoiceTarget.text}`
            );
          }
          if (sdkBundle.priorityExcerpt) {
            systemParts.push(
              `\nCONTENU DU DOCUMENT PRIORITAIRE ACTUEL (sujet : ${sdkBundle.priorityFile?.humanTitle || "document principal"}) :\n${sdkBundle.priorityExcerpt}`
            );
          }
          for (const sec of sdkBundle.secondaryExcerpts as Array<{ humanTitle: string; text: string; order?: number; isExplicitTarget?: boolean }>) {
            if (sec.isExplicitTarget) continue;
            systemParts.push(`\nCONTENU D'UN AUTRE DOCUMENT LIÉ (#${sec.order || "?"} — sujet : ${sec.humanTitle}) :\n${sec.text}`);
          }
          if (sdkBundle.recentCreationTitles.length > 0) {
            systemParts.push(
              `\nSUPPORTS DÉJÀ CRÉÉS DANS CETTE CONVERSATION : ${sdkBundle.recentCreationTitles.join(" | ")}`
            );
          }
        }
      } else if (sanitizedFallbackFiles.length > 0 && fallbackHasText) {
        const primaryFb = sanitizedFallbackFiles.find((f) => f.isPriority) || sanitizedFallbackFiles[0];
        const otherFbs = sanitizedFallbackFiles.filter((f) => f !== primaryFb);
        const fbCatalog = [primaryFb, ...otherFbs].map(
          (f, idx) =>
            `${idx + 1}. ${idx === 0 ? "[PRIORITAIRE ACTUEL]" : `[LIÉ #${idx + 1}]`} Sujet : « ${cleanHumanTitle(f.fileName)} »`
        );
        systemParts.push(`\nDOCUMENTS LIÉS À CETTE CONVERSATION :\n${fbCatalog.join("\n")}`);
        if (primaryFb?.extractedText) {
          const rawPrimary = primaryFb.extractedText;
          let focusedPrimary = rawPrimary.slice(0, 6200);
          if (rawPrimary.length > 6200) {
            const qWords = message
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[^a-z0-9\s]/g, " ")
              .split(/\s+/)
              .filter((w) => w.length >= 4)
              .slice(0, 6);
            if (qWords.length > 0) {
              let bestPos = -1;
              let bestScore = 0;
              for (let p = 2600; p < rawPrimary.length - 400 && p < 120_000; p += 1000) {
                const win = rawPrimary
                  .slice(p, p + 1800)
                  .toLowerCase()
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "");
                let sc = 0;
                for (const w of qWords) if (win.includes(w)) sc++;
                if (sc > bestScore) {
                  bestScore = sc;
                  bestPos = p;
                }
              }
              if (bestPos > 0) {
                focusedPrimary = `${rawPrimary.slice(0, 2600).trim()}\n\n[Passage ciblé]\n${rawPrimary.slice(bestPos, bestPos + 3400).trim()}`;
              }
            }
          }
          systemParts.push(
            `\nCONTENU DU DOCUMENT PRIORITAIRE ACTUEL (sujet : ${cleanHumanTitle(primaryFb.fileName)}) :\n${focusedPrimary}`
          );
        } else {
          systemParts.push(
            `\nIMPORTANT : le document prioritaire « ${cleanHumanTitle(primaryFb.fileName)} » est connu par son titre, mais son contenu textuel n'a pas pu être lu dans cette conversation. Ne prétends pas connaître son contenu et n'invente aucun « probablement » : dis honnêtement que le texte n'est pas encore accessible et invite l'étudiant à le rouvrir ou le resélectionner, tout en répondant à partir de ses propres paroles.`
          );
        }
        for (const other of otherFbs.slice(0, 2)) {
          if (other.extractedText) {
            systemParts.push(
              `\nEXTRAIT D'UN AUTRE DOCUMENT LIÉ (sujet : ${cleanHumanTitle(other.fileName)}) :\n${other.extractedText.slice(0, 1800)}`
            );
          }
        }
      } else if ((sdkBundle && sdkBundle.totalFiles > 0) || sanitizedFallbackFiles.length > 0) {
        // Documents connus (catalogue) mais aucun contenu textuel exploitable,
        // ni côté DO ni côté client : catalogue + consigne d'honnêteté explicite,
        // jamais d'invention prudente (« probablement, on dirait que dans ton fichier… »).
        const catalogText =
          sdkBundle && sdkBundle.totalFiles > 0
            ? sdkBundle.catalogLines.join("\n")
            : sanitizedFallbackFiles
                .map((f, idx) => `${idx + 1}. Sujet : « ${cleanHumanTitle(f.fileName)} »`)
                .join("\n");
        const totalDocs =
          sdkBundle && sdkBundle.totalFiles > 0 ? sdkBundle.totalFiles : sanitizedFallbackFiles.length;
        systemParts.push(`\nDOCUMENTS LIÉS À CETTE CONVERSATION (${totalDocs} au total) :\n${catalogText}`);
        systemParts.push(
          `\nIMPORTANT : seul le catalogue (titres/thèmes) de ces documents est connu ici, leur contenu textuel n'est PAS fourni dans cette conversation. Ne prétends pas connaître leur contenu et n'invente aucun « probablement » : dis honnêtement que le texte du document n'est pas encore accessible et invite l'étudiant à le rouvrir ou le resélectionner, tout en répondant à partir de ses propres paroles.`
        );
      }

      // Recherche internet multi-sources déclenchée UNIQUEMENT APRÈS vérification & pré-réservation atomique des crédits
      // (empêche tout appel payant Tavily/Brave à 0 crédit).
      const wantsWebSearch = promptNeedsWebSearch(message);

      const aiMessages = [
        { role: "system", content: systemParts.join("\n") },
        ...historyMsgs,
        { role: "user", content: message },
      ];

      if (!env.DB) {
        return json({ success: false, error: "Service de facturation crédits IA indisponible." }, 503, cors);
      }

      const requestedVoiceModelId = String(body?.modelId || "").trim().slice(0, 180);
      const requestedPowerLevel = normalizeStudioPowerLevel(body?.powerLevel);

      let resolvedVoiceModel: Awaited<ReturnType<typeof resolveStudioLanguageModel>>;
      try {
        resolvedVoiceModel = await resolveStudioLanguageModel(env, requestedVoiceModelId || undefined, {
          appId: "creation-ia",
          fallbackAppIds: ["assistant-delmas"],
          strictDashboardOnly: true,
          powerLevel: requestedPowerLevel,
          sessionAffinity: safeConvId || undefined,
        });
      } catch (resolveErr: any) {
        return json(
          { success: false, error: resolveErr?.message || "Modèle IA indisponible pour la discussion vocale." },
          503,
          cors
        );
      }

      if (resolvedVoiceModel.config.paidCreditsOnly) {
        const snap = await getUserCreditsSnapshot(env.DB, auth.userId);
        if (!snap || Number(snap.purchasedRemaining || 0) <= 0) {
          return json(
            {
              success: false,
              code: "PAID_CREDITS_REQUIRED",
              error: `Le modèle « ${resolvedVoiceModel.displayName} » est réservé aux crédits payants.`,
            },
            402,
            cors
          );
        }
      }

      let voiceChatModel = resolvedVoiceModel.config.modelId || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
      const voiceChatRule = await resolveModelBillingRule(env.DB, {
        appId: "creation-ia",
        fallbackAppId: "assistant-delmas",
        modelId: voiceChatModel,
        defaultBillingMode: "sum_tokens",
        defaultTokensPerCredit: 1000,
        defaultMinCredits: 0.5,
      });
      if (!voiceChatRule.enabled) {
        return json({ success: false, error: "La discussion vocale IA est désactivée par l'administrateur." }, 403, cors);
      }

      const totalPromptChars = aiMessages.reduce((acc, m) => acc + String(m.content || "").length, 0);
      const estPromptTokens = Math.max(80, Math.ceil(totalPromptChars / 4));
      const maxOutTokens = wantsDetailedAnswer ? 520 : sdkBundle?.isCasualChitchat ? 140 : 280;
      const holdCredits = computeCreditsFromRule(voiceChatRule, {
        promptTokens: estPromptTokens,
        completionTokens: Math.ceil(maxOutTokens * 0.7),
      });
      const minNeeded = Math.max(0.05, voiceChatRule.minCreditsPerCall);

      const voicePaidOnly = Boolean(resolvedVoiceModel.config.paidCreditsOnly || voiceChatRule.paidCreditsOnly);
      const reserve = await reserveCreditsAtomically({
        db: env.DB,
        userId: auth.userId,
        projectId: safeConvId || null,
        actionType: "voice_chat",
        targetHold: holdCredits,
        minRequiredBalance: minNeeded,
        purchasedOnly: voicePaidOnly,
      });
      if (!reserve.ok || !reserve.reservation) {
        if (reserve.reason === "DB_UNAVAILABLE") {
          return json({ success: false, error: "Vérification des crédits IA temporairement indisponible." }, 503, cors);
        }
        if (reserve.reason === "PURCHASED_CREDITS_REQUIRED") {
          return json(
            {
              success: false,
              code: "PAID_CREDITS_REQUIRED",
              error: `Le modèle « ${resolvedVoiceModel.displayName} » est réservé aux crédits payants.`,
            },
            402,
            cors
          );
        }
        return insufficientCreditsResponse(reserve.remainingBalance || 0, minNeeded, cors);
      }

      try {
        if (wantsWebSearch) {
          try {
            const webRes = await performLiveWebSearch(message, {
              language: langCode,
              maxResults: 5,
              tavilyApiKey: env.TAVILY_API_KEY,
              braveApiKey: env.BRAVE_SEARCH_API_KEY,
            });
            if (webRes.formattedContext) {
              systemParts.push(`\n${webRes.formattedContext}`);
            }
          } catch {}
        }
        const voiceSystemPrompt = systemParts.join("\n");
        const voiceConversationMsgs = [
          ...historyMsgs,
          { role: "user" as const, content: message },
        ];

        const voiceCandidates: Array<{ model: any; modelId: string }> = [
          { model: resolvedVoiceModel.model, modelId: resolvedVoiceModel.config.modelId },
        ];
        if (resolvedVoiceModel.fallbackModel) {
          voiceCandidates.push({
            model: resolvedVoiceModel.fallbackModel,
            modelId: resolvedVoiceModel.fallbackConfig?.modelId || voiceChatModel,
          });
        }

        const encoder = new TextEncoder();
        const sseStream = new ReadableStream<Uint8Array>({
          async start(controller) {
            let emittedChars = 0;
            let actualInputTokens = 0;
            let actualOutputTokens = 0;
            let usedModelLabel = voiceChatModel;
            let succeeded = false;
            let lastStreamErr: any = null;

            for (const candidate of voiceCandidates) {
              let candidateEmitted = 0;
              let candidateErr: any = null;
              try {
                const res = streamText({
                  model: candidate.model,
                  system: voiceSystemPrompt,
                  messages: voiceConversationMsgs,
                  maxOutputTokens: maxOutTokens,
                  temperature: 0.42,
                  onStepFinish: ({ usage }) => {
                    actualInputTokens += Number(usage?.inputTokens || 0);
                    actualOutputTokens += Number(usage?.outputTokens || 0);
                  },
                  onError: ({ error }) => {
                    candidateErr = error;
                  },
                });

                for await (const part of res.fullStream) {
                  if (part.type === "text-delta" && typeof part.text === "string" && part.text.length > 0) {
                    candidateEmitted += part.text.length;
                    emittedChars += part.text.length;
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ response: part.text })}\n\n`));
                  } else if (part.type === "error") {
                    candidateErr = (part as any).error || new Error("Erreur flux vocal");
                    break;
                  }
                }

                if (candidateEmitted > 0) {
                  usedModelLabel = candidate.modelId;
                  succeeded = true;
                  break;
                }
                if (candidateErr) {
                  lastStreamErr = candidateErr;
                }
              } catch (candErr: any) {
                lastStreamErr = candErr;
                if (candidateEmitted > 0) {
                  usedModelLabel = candidate.modelId;
                  succeeded = true;
                  break;
                }
              }
            }

            // Ultime filet de sécurité Workers AI uniquement si aucun modèle configuré n'a émis de texte
            if (!succeeded && env.AI) {
              try {
                const cfFallbackId = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
                const rawFallback: any = await env.AI.run(cfFallbackId as any, {
                  messages: aiMessages,
                  max_tokens: maxOutTokens,
                  temperature: 0.42,
                  stream: false,
                });
                const fallbackTxt = String(rawFallback?.response || rawFallback?.choices?.[0]?.message?.content || "").trim();
                if (fallbackTxt) {
                  emittedChars += fallbackTxt.length;
                  usedModelLabel = cfFallbackId;
                  succeeded = true;
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ response: fallbackTxt })}\n\n`));
                }
              } catch (fbErr) {
                lastStreamErr = lastStreamErr || fbErr;
              }
            }

            if (emittedChars > 0) {
              controller.enqueue(encoder.encode("data: [DONE]\n\n"));
              const finalInTok = actualInputTokens > 0 ? actualInputTokens : estPromptTokens;
              const finalOutTok = actualOutputTokens > 0 ? actualOutputTokens : Math.max(12, Math.ceil(emittedChars / 4));
              const actualCost = computeCreditsFromRule(voiceChatRule, {
                promptTokens: finalInTok,
                completionTokens: finalOutTok,
              });
              ctx.waitUntil(
                settleCreditReservation({
                  db: env.DB,
                  reservation: reserve.reservation!,
                  actualCredits: actualCost,
                  promptTokens: finalInTok,
                  completionTokens: finalOutTok,
                  totalTokens: finalInTok + finalOutTok,
                  modelLabel: usedModelLabel,
                })
              );
            } else {
              if (lastStreamErr) {
                console.error("[voice/chat] Aucun flux vocal émis:", lastStreamErr);
              }
              ctx.waitUntil(
                refundCreditReservation({
                  db: env.DB,
                  reservation: reserve.reservation!,
                  reason: "voice_chat_empty_stream",
                })
              );
              controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            }
            controller.close();
          },
        });

        return new Response(sseStream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            ...cors,
          },
        });
      } catch (err: any) {
        await refundCreditReservation({ db: env.DB, reservation: reserve.reservation, reason: "voice_chat_error" });
        return json(
          { success: false, error: err?.message || "Erreur lors de la réponse vocale." },
          500,
          cors
        );
      }
    }

    // ------------------------------------------------------------------------
    // 1C. Cœur Natif Cloudflare Agents SDK — MENU DE CRÉATION :
    //     /(api/)?agents/creation-agent/:conversationId/*
    //     + REST rapide /api/creation-agent/:conversationId(/files)?
    //     SÉCURITÉ : JWT StudyCloud obligatoire + clé DO scopée par (userId, convId)
    // ------------------------------------------------------------------------
    const creationAgentMatch = url.pathname.match(/^\/(api\/)?agents\/creation-agent\/([^/]+)(\/.*)?$/);
    if (creationAgentMatch) {
      const hasApiPrefix = Boolean(creationAgentMatch[1]);
      const rawConvId = decodeURIComponent(creationAgentMatch[2] || "").trim();
      const safeConvId = rawConvId.replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 96);
      if (!safeConvId) {
        return json({ success: false, error: "Identifiant de conversation invalide." }, 400, cors);
      }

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

      const studySpaceAccess = await checkSandboxAppAccess(env.DB, auth.userId, "studyspace").catch(() => null);
      if (studySpaceAccess && !studySpaceAccess.allowed) {
        return json(
          {
            success: false,
            code: "APP_PAYMENT_REQUIRED",
            appKey: "studyspace",
            status: studySpaceAccess.status,
            error: studySpaceAccess.reason || "Un abonnement actif est requis pour utiliser StudySpace (Menu de Création).",
          },
          402,
          cors
        );
      }

      const agentRate = await checkDistributedRateLimit(env.DB, `creation_agent:${auth.userId}`, 40, 60_000);
      if (!agentRate.allowed) {
        return json({ success: false, error: "Trop de requêtes vers l'assistant de création. Patientez quelques secondes." }, 429, cors);
      }

      // Isolation cryptographique par utilisateur dans le nom d'instance DO :
      // Même si deux utilisateurs devinaient le même convId, ils n'accèdent jamais au même DO !
      const scopedDoName = `${auth.userId}__${safeConvId}`;
      const cleanUrl = new URL(request.url);
      if (queryToken) cleanUrl.searchParams.delete("token");
      cleanUrl.pathname = cleanUrl.pathname.replace(
        /^\/(api\/)?agents\/creation-agent\/[^/]+/,
        `/${hasApiPrefix ? "api/" : ""}agents/creation-agent/${encodeURIComponent(scopedDoName)}`
      );
      const forwardedRequest = new Request(cleanUrl.toString(), request);

      const agentRes = await routeAgentRequest(forwardedRequest, env, {
        prefix: hasApiPrefix ? "api/agents" : "agents",
        cors,
        props: {
          userId: auth.userId,
          conversationId: safeConvId,
          workerOrigin: url.origin,
        },
      });
      if (agentRes) return agentRes;
      return json({ success: false, error: "Route CreationAgent introuvable." }, 404, cors);
    }

    const creationRestMatch = url.pathname.match(/^\/api\/creation-agent\/([^/]+)(\/.*)?$/);
    if (creationRestMatch) {
      const safeConvId = decodeURIComponent(creationRestMatch[1] || "")
        .trim()
        .replace(/[^a-zA-Z0-9._:-]/g, "")
        .slice(0, 96);
      const subPath = creationRestMatch[2] || "";
      if (!safeConvId) {
        return json({ success: false, error: "Identifiant de conversation invalide." }, 400, cors);
      }

      const auth = await resolveVerifiedStudyCloudUser(request, env.DB);
      if (auth.blocked) return json({ success: false, error: "Compte StudyCloud bloqué." }, 403, cors);
      if (!auth.verified || !auth.userId) {
        return json({ success: false, error: "Session StudyCloud invalide ou expirée." }, 401, cors);
      }

      const restStudySpaceAccess = await checkSandboxAppAccess(env.DB, auth.userId, "studyspace").catch(() => null);
      if (restStudySpaceAccess && !restStudySpaceAccess.allowed) {
        return json(
          {
            success: false,
            code: "APP_PAYMENT_REQUIRED",
            appKey: "studyspace",
            status: restStudySpaceAccess.status,
            error: restStudySpaceAccess.reason || "Un abonnement actif est requis pour utiliser StudySpace (Menu de Création).",
          },
          402,
          cors
        );
      }

      const restRate = await checkDistributedRateLimit(env.DB, `creation_rest:${auth.userId}`, 60, 60_000);
      if (!restRate.allowed) {
        return json({ success: false, error: "Trop de requêtes sur vos fichiers de création. Réessayez dans quelques secondes." }, 429, cors);
      }

      const scopedDoName = `${auth.userId}__${safeConvId}`;
      const doId = env.CREATION_AGENT.idFromName(scopedDoName);
      const stub = env.CREATION_AGENT.get(doId);
      // Initialisation garantie sur DO à froid (évite 422 OCR & `{ stored: 0 }` R2 avant ouverture WebSocket)
      await stub.ensureOwnerContext(auth.userId, safeConvId);

      // DELETE /api/creation-agent/:conversationId -> purge complète de la mémoire DO
      if (subPath === "" && request.method === "DELETE") {
        await stub.purgeConversation();
        return json({ success: true, conversationId: safeConvId, purged: true }, 200, cors);
      }

      // GET /api/creation-agent/:conversationId/files -> liste ordonnée (fichier prioritaire en tête)
      if (subPath === "/files" && request.method === "GET") {
        const files = await stub.listFiles();
        return json({ success: true, conversationId: safeConvId, files }, 200, cors);
      }

      // POST /api/creation-agent/:conversationId/files -> indexation instantanée dans SQLite DO (tailles bornées)
      if (subPath === "/files" && request.method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const cleanFileId = String(body.fileId || body.id || "").trim().replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 128);
        const cleanFileName = String(body.fileName || body.name || "Document").trim().slice(0, 180) || "Document";
        const cleanMime = String(body.mimeType || body.type || "").trim().slice(0, 100);
        const cleanExtractedText = String(body.extractedText || body.text || "").slice(0, 600_000);
        const cleanImageBase64 = typeof body.imageBase64 === "string" && body.imageBase64.length <= 8_000_000
          ? body.imageBase64
          : undefined;
        const cleanDocumentImages = Array.isArray(body.documentImages)
          ? body.documentImages
              .filter((p: any) => p && typeof p.base64 === "string" && p.base64.length <= 8_000_000)
              .slice(0, 4)
              .map((p: any) => ({
                base64: String(p.base64),
                mimeType: typeof p.mimeType === "string" ? p.mimeType.slice(0, 64) : undefined,
                name: typeof p.name === "string" ? p.name.slice(0, 120) : undefined,
              }))
          : undefined;
        const cleanPageCount = Math.max(0, Math.min(5000, Math.floor(Number(body.pageCount || 0) || 0)));
        const res = await stub.upsertFile({
          fileId: cleanFileId,
          fileName: cleanFileName,
          mimeType: cleanMime,
          extractedText: cleanExtractedText,
          imageBase64: cleanImageBase64,
          documentImages: cleanDocumentImages,
          pageCount: cleanPageCount,
          setAsPriority: body.setAsPriority !== false,
        });
        return json({ success: res.ok, ...res }, res.ok ? 200 : 422, cors);
      }

      // POST /api/creation-agent/:conversationId/priority -> épingler un fichier en tête
      if (subPath === "/priority" && request.method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const res = await stub.setPriorityFile({ fileId: String(body.fileId || "") });
        return json({ success: res.ok, ...res }, 200, cors);
      }

      // GET /api/creation-agent/:conversationId/files/:fileId/text -> lire le texte indexé d'un fichier précis
      const getFileTextMatch = subPath.match(/^\/files\/([^/]+)\/text$/);
      if (getFileTextMatch && request.method === "GET") {
        const fileId = decodeURIComponent(getFileTextMatch[1] || "").trim();
        const res = await stub.getFileContent({ fileId });
        return json({ success: true, ...res }, 200, cors);
      }

      // GET /api/creation-agent/:conversationId/visuals -> liste des visuels/schémas privés de cette conversation
      if (subPath === "/visuals" && request.method === "GET") {
        const visuals = await stub.listAllVisuals();
        return json({ success: true, conversationId: safeConvId, visuals }, 200, cors);
      }

      // GET /api/creation-agent/:conversationId/visuals/image -> sert de manière STRICTEMENT isolée une page/schéma R2 du compte authentifié
      if (subPath === "/visuals/image" && request.method === "GET") {
        const fileIdParam = (url.searchParams.get("fileId") || "").trim().slice(0, 160);
        const fileNameParam = (url.searchParams.get("fileName") || "").trim().slice(0, 200);
        const pageParam = Number(url.searchParams.get("page") || 0) || undefined;
        const visualIndexParam = Number(url.searchParams.get("visualIndex") || 0) || undefined;
        const resolved = await stub.resolveVisualR2Key({
          fileId: fileIdParam || undefined,
          fileName: fileNameParam || undefined,
          page: pageParam,
          visualIndex: visualIndexParam,
        });
        if (!resolved.ok || !resolved.r2Key) {
          return json({ success: false, error: resolved.error || "Visuel introuvable." }, 404, cors);
        }
        // Double verrouillage cryptographique propriétaire avant toute lecture R2
        const safeOwnerPrefix = `users/${auth.userId.replace(/[^a-zA-Z0-9._-]/g, "_")}/`;
        if (!String(resolved.r2Key).startsWith(safeOwnerPrefix) || !env.BUCKET) {
          return json({ success: false, error: "Accès refusé (isolation stricte par compte)." }, 403, cors);
        }
        const r2Obj = await env.BUCKET.get(resolved.r2Key);
        if (!r2Obj) {
          return json({ success: false, error: "Image source introuvable dans le stockage privé." }, 404, cors);
        }
        const headers = new Headers(cors);
        headers.set("Content-Type", resolved.mimeType || r2Obj.httpMetadata?.contentType || "image/jpeg");
        headers.set("Cache-Control", "private, max-age=300");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("X-Visual-Page", String(resolved.pageNumber || ""));
        headers.set("X-Visual-Label", encodeURIComponent(String(resolved.label || "")));
        headers.set("Access-Control-Expose-Headers", "X-Visual-Page, X-Visual-Label");
        return new Response(r2Obj.body, { status: 200, headers });
      }

      // DELETE /api/creation-agent/:conversationId/files/:fileId -> retirer un fichier individuel
      const delFileMatch = subPath.match(/^\/files\/([^/]+)$/);
      if (delFileMatch && request.method === "DELETE") {
        const fileId = decodeURIComponent(delFileMatch[1] || "").trim();
        const res = await stub.removeFile({ fileId });
        return json({ success: res.ok, ...res }, 200, cors);
      }

      return json({ success: false, error: "Action CreationAgent inconnue." }, 404, cors);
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
          const rl = await checkDistributedRateLimit(env.DB, `site_unlock:${slug}:${clientIp}`, 12, 5 * 60_000);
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
      const requestedApp = String(url.searchParams.get("app") || "dkd-studio").trim() || "dkd-studio";
      const { models, maintenance } = await resolveStudioCatalog(env, { appId: requestedApp });
      const credits = auth.verified ? await getUserCreditsSnapshot(env.DB, auth.userId) : null;

      const publicModels = [
        {
          id: "agent-delmas",
          name: "Agent Delmas (Auto Code & Linux)",
          badge: "Recommandé",
          description: "Orchestre automatiquement le meilleur moteur IA actif + machine Linux isolée.",
          supportsPowerLevels: models.some((m) => m.isDefault && m.supportsPowerLevels) || Boolean(models[0]?.supportsPowerLevels),
          directFileMode: models.some((m) => m.isDefault && m.directFileMode) || Boolean(models[0]?.directFileMode),
          paidCreditsOnly: models.some((m) => m.isDefault && m.paidCreditsOnly) || false,
          supportsVision: models.some((m) => m.isDefault && m.supportsVision) || Boolean(models[0]?.supportsVision),
        },
        ...models.map((m) => ({
          id: m.id,
          name: m.name,
          badge: m.badge,
          provider: m.provider,
          isDefault: Boolean(m.isDefault),
          description: m.description,
          supportsPowerLevels: Boolean(m.supportsPowerLevels),
          directFileMode: Boolean(m.directFileMode),
          paidCreditsOnly: Boolean(m.paidCreditsOnly),
          supportsVision: Boolean(m.supportsVision),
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

      const sbAppAccess = await checkSandboxAppAccess(env.DB, auth.userId, "red_robot").catch(() => null);
      if (sbAppAccess && !sbAppAccess.allowed) {
        return json(
          {
            success: false,
            code: "APP_PAYMENT_REQUIRED",
            appKey: "red_robot",
            status: sbAppAccess.status,
            error: sbAppAccess.reason || "Un abonnement actif est requis pour utiliser DKD Studio / Applications IA.",
          },
          402,
          cors
        );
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

      // ANTI-SQUATTING `projectId` : seuls `/hydrate` et `/preview/start` peuvent enregistrer
      // atomiquement un nouveau projet dans D1 ; les autres routes exigent un projet existant appartenant à l'utilisateur.
      const canCreateProjectRoute =
        (action === "hydrate" && request.method === "POST") ||
        (action === "preview/start" && request.method === "POST");

      if (!ownership.exists) {
        if (canCreateProjectRoute) {
          ownership = await claimNewProjectOwnershipAtomically(env.DB, projectId, auth.userId);
          if (!ownership.allowed) {
            return json({ success: false, error: "Accès refusé à ce projet." }, 403, cors);
          }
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
        const rl = await checkDistributedRateLimit(env.DB, `exec:${auth.userId}`, 25, 60_000);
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
        const rl = await checkDistributedRateLimit(env.DB, `preview_start:${auth.userId}`, 15, 60_000);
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

      // POST /api/sandbox/:projectId/publish (Vrai `vite build` Linux -> R2 cloisonné par compte -> URL publique ou privée)
      if (action === "publish" && request.method === "POST") {
        const rl = await checkDistributedRateLimit(env.DB, `publish:${auth.userId}`, 8, 60_000);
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
