/**
 * ============================================================================
 * STUDYCLOUD - ORCHESTRATEUR CENTRAL AGENT DELMAS (OPTION B — 100 % ACTIF)
 * ============================================================================
 * Un seul visage pour l'étudiant : « Agent Delmas ».
 * En coulisses, Agent Delmas sélectionne intelligemment le meilleur modèle actif
 * de la flotte Option B (Gemma 4 26B, GPT-OSS 120B, GLM 4.7 Flash, Llama 4 Scout)
 * selon la nature exacte du problème, du document et des médias joints, avec
 * chaîne de secours automatique transparente (0 erreur 410, 0 modèle retiré).
 * ============================================================================
 */

import { OrchestrationInput, OrchestrationResult } from "./types.js";
import { callWhisperExpert, callVisionExpert } from "./experts.js";
import {
  AGENT_DELMAS_PUBLIC_NAME,
  DEFAULT_DELMAS_ROLE_CONFIG,
  OPTION_B_MODEL_METADATA,
  routeAgentDelmasModel,
} from "./delmasRouter.js";

export function isChefModel(targetModel: string): boolean {
  if (!targetModel) return true;
  const m = targetModel.toLowerCase();
  return (
    m === "agent-delmas" ||
    m.includes("delmas") ||
    m === "default" ||
    m.includes("chef") ||
    m.includes("multi-ia") ||
    m.includes("multi-agent") ||
    m.includes("llama-3.3") ||
    m.includes("gemma-4")
  );
}

export async function orchestrateMultiAgentTeam(
  input: OrchestrationInput
): Promise<OrchestrationResult> {
  const {
    targetModel,
    userPrompt,
    messages,
    systemPrompt,
    docContent = "",
    docName = "",
    imageBase64 = "",
    mimeType = "",
    audioBase64 = "",
    documentImages = [],
    cfToken,
    accountId,
    perceptionReport = "",
    roleConfig = DEFAULT_DELMAS_ROLE_CONFIG,
  } = input;

  if (!isChefModel(targetModel)) {
    return {
      isOrchestrated: false,
      expertsUsed: [],
      finalAnswer: "",
      effectiveModelUsed: targetModel,
    };
  }

  const hasSingleImage = Boolean(imageBase64 && imageBase64.length > 50);
  const hasDocImages = Array.isArray(documentImages) && documentImages.length > 0;
  const hasAudio = Boolean(audioBase64 && audioBase64.length > 50);

  // 1. Prétraitement multimodal parallèle uniquement si des médias non déjà extraits sont présents
  let audioTranscript = "";
  let extraVisionText = "";
  const expertsUsed: string[] = [];

  const mediaTasks: Array<Promise<void>> = [];

  if (hasAudio && !perceptionReport.includes("TRANSCRIPTION")) {
    mediaTasks.push(
      callWhisperExpert(audioBase64, cfToken, accountId).then((res) => {
        if (res.status === "success" && res.content) {
          audioTranscript = res.content;
          expertsUsed.push("whisper-audio");
        }
      })
    );
  }

  if (hasDocImages && !perceptionReport) {
    const pagesToInspect = documentImages.slice(0, 5);
    const pagePromises = pagesToInspect.map(async (pImg: any, idx: number) => {
      if (!pImg?.base64 || pImg.base64.length < 50) return "";
      const pageLabel = pImg.name || `${docName || "Document PDF"} (Page ${idx + 1})`;
      const res = await callVisionExpert(
        pImg.base64,
        cfToken,
        accountId,
        `${userPrompt}\n[Page analysée : ${pageLabel}]`,
        roleConfig.role_vision_model,
        roleConfig.role_fallback_model
      );
      if (res.status === "success" && res.content) {
        return `[${pageLabel}]\n${res.content}`;
      }
      return "";
    });
    mediaTasks.push(
      Promise.all(pagePromises).then((pages) => {
        const joined = pages.filter(Boolean).join("\n\n");
        if (joined) {
          extraVisionText = joined;
          expertsUsed.push("gemma-vision");
        }
      })
    );
  }

  if (mediaTasks.length > 0) {
    await Promise.allSettled(mediaTasks);
  }

  const combinedDocContext = [perceptionReport, extraVisionText, docContent, audioTranscript]
    .filter(Boolean)
    .join("\n\n");

  // 2. Décision intelligente du routeur Option B d'Agent Delmas
  const decision = routeAgentDelmasModel({
    roleConfig,
    userPrompt,
    docName,
    docContent: combinedDocContext,
    hasImageOrVisual: hasSingleImage || (hasDocImages && !combinedDocContext),
    isAgentCreationTask: false,
  });

  // 3. Construction du prompt système unifié Agent Delmas
  const adminExtraPrompt = roleConfig.system_instructions
    ? `\n\n[DIRECTIVES GLOBALES STUDYCLOUD] :\n${roleConfig.system_instructions}`
    : "";

  const agentIdentityHeader = `══════════════════════════════════════════════════════════════════════════════
[IDENTITÉ & RÈGLES PÉDAGOGIQUES — AGENT DELMAS (STUDYCLOUD)]
Tu es Agent Delmas, l'assistant pédagogique intelligent de StudyCloud. Tu t'adresses directement, chaleureusement et clairement à l'étudiant.

RÈGLE 1 — IDENTITÉ UNIQUE & ZÉRO JARGON INTERNE :
- Tu es simplement « Agent Delmas ». Ne mentionne JAMAIS de noms de modèles techniques (Llama, Gemma, GPT-OSS, GLM, DeepSeek, Kimi, Ollama, Workers AI) ni d'outils internes ("outil de vision", "rapport OCR", "sous-agent", "extraction brute").
- Parle naturellement : "Sur ton image...", "Dans ton cours...", "L'énoncé indique...".

RÈGLE 2 — RÉSOLUTION COMPLÈTE & RIGUEUR ACADÉMIQUE :
- Ne te contente jamais de conseils vagues quand l'étudiant demande une résolution : résous chaque question complètement étape par étape.
- Pour toute discipline scientifique ou mathématique : utilise LaTeX ($...$ / $$...$$) avec de vraies fractions verticales \\dfrac{num}{den} (jamais de slash '/') et encadre chaque résultat final avec \\boxed{...}.
- Pour les disciplines non scientifiques (Droit, Histoire, Littérature, Économie, SVT, Gestion...) : n'invente jamais de formules mathématiques hors sujet ; structure avec précision les notions, définitions, dates/articles, arguments et exemples réels du cours.

${decision.pedagogicalDirective}${adminExtraPrompt}
══════════════════════════════════════════════════════════════════════════════`;

  const enrichedSystemPrompt = systemPrompt
    ? `${agentIdentityHeader}\n\n${systemPrompt}`
    : agentIdentityHeader;

  // 4. Construction des messages (support multimodal natif pour Gemma 4 / Llama 4 Scout + texte propre pour les autres)
  const buildMessagesForModel = (modelId: string): any[] => {
    const meta = OPTION_B_MODEL_METADATA[modelId];
    const maxChars = meta?.maxContextChars || 75000;
    const canSeeImageDirectly = Boolean(meta?.supportsVision) && hasSingleImage;

    const cfMessages: any[] = [{ role: "system", content: enrichedSystemPrompt }];

    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const isLastUser = i === messages.length - 1 && m.role === "user";

      if (isLastUser) {
        const textContext = combinedDocContext
          ? `[DOCUMENT / COURS ACTIF DE L'ÉTUDIANT : « ${docName || "Document d'étude"} »] :\n${combinedDocContext.slice(0, maxChars)}\n\n`
          : "";

        const userTextPayload = `${textContext}[MESSAGE DE L'ÉTUDIANT] :\n${m.content}`;

        if (canSeeImageDirectly) {
          const cleanB64 = imageBase64.includes("base64,")
            ? imageBase64.split("base64,")[1].trim()
            : imageBase64.trim();
          const detectedMime =
            mimeType && mimeType.startsWith("image/")
              ? mimeType
              : imageBase64.startsWith("data:image/png")
              ? "image/png"
              : imageBase64.startsWith("data:image/webp")
              ? "image/webp"
              : "image/jpeg";

          cfMessages.push({
            role: "user",
            content: [
              { type: "text", text: userTextPayload },
              {
                type: "image_url",
                image_url: { url: `data:${detectedMime};base64,${cleanB64}` },
              },
            ],
          });
        } else {
          cfMessages.push({ role: "user", content: userTextPayload });
        }
      } else {
        cfMessages.push({ role: m.role, content: m.content });
      }
    }

    return cfMessages;
  };

  // 5. Exécution sur la chaîne Option B (avec extraction vision de secours si le modèle retenu n'est pas multimodal)
  let visionExtractedForTextFallback = "";
  const chatUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
  let lastErrorText = "";

  for (const candidateModel of decision.fallbackChain) {
    try {
      const meta = OPTION_B_MODEL_METADATA[candidateModel];
      if (hasSingleImage && !meta?.supportsVision && !combinedDocContext && !visionExtractedForTextFallback) {
        const vRes = await callVisionExpert(
          imageBase64,
          cfToken,
          accountId,
          userPrompt,
          roleConfig.role_vision_model,
          roleConfig.role_fallback_model
        );
        if (vRes.status === "success" && vRes.content) {
          visionExtractedForTextFallback = vRes.content;
        }
      }

      const payloadMessages = buildMessagesForModel(candidateModel);
      if (visionExtractedForTextFallback && payloadMessages.length > 0) {
        const last = payloadMessages[payloadMessages.length - 1];
        if (last.role === "user" && typeof last.content === "string") {
          last.content = `[CONTENU OBSERVÉ SUR L'IMAGE « ${docName || "Image"} »] :\n${visionExtractedForTextFallback}\n\n${last.content}`;
        }
      }

      const res = await fetch(chatUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: candidateModel,
          messages: payloadMessages,
          max_tokens: 8192,
        }),
      });

      if (!res.ok) {
        lastErrorText = `${candidateModel} HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`;
        continue;
      }

      const cfData: any = await res.json();
      const msg = cfData?.choices?.[0]?.message;
      const rawAns = msg?.content || msg?.reasoning_content || "";
      if (!rawAns || !String(rawAns).trim()) {
        lastErrorText = `${candidateModel} réponse vide`;
        continue;
      }

      const sanitizedAns = sanitizePedagogicalOutput(String(rawAns));
      return {
        isOrchestrated: true,
        expertsUsed: [...expertsUsed, candidateModel],
        finalAnswer: sanitizedAns,
        effectiveModelUsed: AGENT_DELMAS_PUBLIC_NAME,
        actualBackendModel: candidateModel,
        routingReason: decision.reason,
        promptTokens: Number(cfData?.usage?.prompt_tokens || 0),
        completionTokens: Number(cfData?.usage?.completion_tokens || 0),
        totalTokens: Number(cfData?.usage?.total_tokens || 0),
      };
    } catch (err: any) {
      lastErrorText = `${candidateModel}: ${err?.message || "erreur réseau"}`;
    }
  }

  throw new Error(`Agent Delmas: tous les modèles Option B ont échoué (${lastErrorText})`);
}

/**
 * Nettoie impérativement toute fuite accidentelle de vocabulaire technique
 * (outil de vision, expert vision, rapport OCR...) pour que la communication
 * envers l'étudiant reste 100% naturelle et pédagogique.
 */
export function sanitizePedagogicalOutput(text: string): string {
  if (!text || typeof text !== "string") return "";
  return text
    .replace(/(?:grâce à|via|selon|d'après|avec)\s+l'outil\s+de\s+vision/gi, "d'après votre document")
    .replace(/l'outil\s+de\s+vision\s+(?:a\s+extrait|montre|indique|permet\s+de)/gi, "l'image montre")
    .replace(/vous\s+pouvez\s+utiliser\s+l'outil\s+de\s+vision\s*(?:pour[^.\n]*)?[.]?/gi, "")
    .replace(/l'outil\s+de\s+vision/gi, "l'image")
    .replace(/expert\s+vision/gi, "l'analyse visuelle")
    .replace(/rapport\s+(?:ocr|vision|d'extraction)/gi, "énoncé de l'exercice")
    .trim();
}
