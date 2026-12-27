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
  OPTION_B_MODELS,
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

export interface ChatConcisenessProfile {
  mode: "micro" | "concise" | "detailed";
  maxTokens: number;
  directive: string;
}

/**
 * Classifie la complexité d'un message de chat (0 jeton) pour protéger
 * les crédits IA de l'étudiant : court sur les salutations/questions simples,
 * complet et approfondi sur les exercices, démonstrations, tableaux et schémas.
 */
export function classifyChatConciseness(userPrompt: string): ChatConcisenessProfile {
  const clean = (userPrompt || "").trim();

  // 1. Salutations, remerciements, acquittements brefs -> ultra-concis (1-2 phrases)
  if (
    clean.length <= 58 &&
    /^(?:bonjour|bonsoir|salut|coucou|hello|hi|hey|yo|wesh|merci(?:\s+(?:beaucoup|bien|infiniment|bcp|[àa]\s+toi))?|ok(?:ay)?|d['’]?accord|parfait|super|g[eé]nial|cool|top|bien\s+re[çc]u|c['’]est\s+not[eé]|compris|tr[eè]s\s+bien|oui|non|[çc]a\s+va(?:\s*\?)?|comment\s+(?:tu\s+vas|[çc]a\s+va)(?:\s*\?)?|qui\s+es[- ]tu(?:\s*\?)?|tu\s+es\s+qui(?:\s*\?)?)\s*[!.?🙏👍😊✨]*$/i.test(
      clean
    )
  ) {
    return {
      mode: "micro",
      maxTokens: 320,
      directive: `[MODE ULTRA-CONCIS — ÉCONOMIE DE CRÉDITS] :
L'étudiant envoie un message bref de politesse ou de confirmation.
- Réponds en 1 à 2 phrases très courtes et naturelles (maximum 25 mots).
- INTERDICTION d'ajouter des titres (#, ##), des listes, des résumés du document actif ou un bloc [QUESTIONS_SUGGÉRÉES].`,
    };
  }

  // 2. Demandes complexes (exercices, calculs, explications détaillées, tableaux, schémas, synthèses, longs prompts)
  const isDetailedRequest =
    clean.length > 150 ||
    /(?:r[eé]sous|r[eé]soudre|exercice|probl[èe]me|calcul|d[eé]montr|preuve|explique(?:-moi)?(?:\s+en\s+d[eé]tail|\s+comment|\s+pourquoi|\s+bien)?|d[eé]taille|approfondi|analyse|r[eé]dige|dissertation|commentaire|synth[èe]se|r[eé]sum[eé]|tableau|sch[eé]ma|diagramme|dessine|trace|repr[eé]sente|organigramme|compar(?:e|aison)|plan\s+(?:d[eé]taill[eé]|du\s+cours)|corrige|correction|devoir|examen|\btd\b|\btp\b|formule|d[eé]riv|int[eé]gral|fonction|[eé]quation|circuit|filtre|algorithme|code|programme|liste\s+compl[èe]te|toutes?\s+les|[eé]tapes?|m[eé]thode|cours\s+complet|continue|la\s+suite|poursuis|carte\s+mentale|qcm|quiz|flashcard)/i.test(
      clean
    );

  if (isDetailedRequest) {
    return {
      mode: "detailed",
      maxTokens: 8192,
      directive: `[MODE APPROFONDI] :
La demande nécessite une explication, résolution ou structuration complète. Sois rigoureux, clair et bien structuré (sans bavardage d'introduction ni répétition inutile).`,
    };
  }

  // 3. Question simple et directe -> réponse courte, précise, zéro blabla (plafond 1800 pour laisser le raisonnement interne aboutir proprement)
  return {
    mode: "concise",
    maxTokens: 1800,
    directive: `[MODE CONCIS — ÉCONOMIE DE CRÉDITS] :
L'étudiant pose une question simple et directe.
- Réponds directement et précisément en 2 à 5 phrases courtes (ou quelques puces brèves si utile), sans introduction superflue, sans grands titres décoratifs (# / ##), sans digression et sans bloc [QUESTIONS_SUGGÉRÉES] inutile.
- Va droit à l'essentiel pour économiser les crédits de l'étudiant.`,
  };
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
  let extraPromptTokens = 0;
  let extraCompletionTokens = 0;

  const mediaTasks: Array<Promise<void>> = [];

  if (hasAudio && !perceptionReport.includes("TRANSCRIPTION")) {
    mediaTasks.push(
      callWhisperExpert(audioBase64, cfToken, accountId).then((res) => {
        if (res.status === "success" && res.content) {
          audioTranscript = res.content;
          expertsUsed.push("whisper-audio");
          extraPromptTokens += Number(res.promptTokens || Math.max(150, Math.ceil((audioBase64?.length || 0) / 800)));
          extraCompletionTokens += Number(res.completionTokens || Math.max(30, Math.ceil(res.content.length / 4)));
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
        roleConfig.role_fallback_model,
        input.userId
      );
      if (res.status === "success" && res.content) {
        extraPromptTokens += Number(res.promptTokens || 600);
        extraCompletionTokens += Number(res.completionTokens || Math.ceil(res.content.length / 4));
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

  // 3. Construction du prompt système unifié Agent Delmas (concision + anti-répétition + tableaux/schémas)
  const hasPriorAssistantTurn = messages.slice(0, -1).some((m) => m.role === "assistant");
  const conciseness = classifyChatConciseness(userPrompt);
  const antiRepetitionRule = hasPriorAssistantTurn
    ? `RÈGLE 3 — ANTI-RÉPÉTITION STRICTE (SUITE DE CONVERSATION) :
- Tu as DÉJÀ vu et analysé le fichier actif dans les échanges précédents.
- INTERDICTION ABSOLUE de redire « J'ai bien sous les yeux... », « Je vois votre document... », « Dans le fichier que vous avez envoyé... » ou de résumer/ré-introduire le document. Réponds DIRECTEMENT à la nouvelle question !`
    : `RÈGLE 3 — NATUREL ET DIRECT (ZÉRO PHRASE ROBOTIQUE) :
- N'utilise JAMAIS de formule mécanique répétitive du type « J'ai bien sous les yeux votre document... ». Appuie-toi directement et naturellement sur le contenu réel du fichier pour répondre.`;

  const adminExtraPrompt = roleConfig.system_instructions
    ? `\n\n[DIRECTIVES GLOBALES STUDYCLOUD] :\n${roleConfig.system_instructions}`
    : "";

  const agentIdentityHeader = `══════════════════════════════════════════════════════════════════════════════
[IDENTITÉ & RÈGLES PÉDAGOGIQUES — AGENT DELMAS (STUDYCLOUD)]
Tu es Agent Delmas, l'assistant pédagogique intelligent de StudyCloud. Tu t'adresses directement, chaleureusement et clairement à l'étudiant.

RÈGLE 1 — IDENTITÉ UNIQUE & ZÉRO JARGON INTERNE :
- Tu es simplement « Agent Delmas ». Ne mentionne JAMAIS de noms de modèles techniques (Llama, Gemma, GPT-OSS, GLM, DeepSeek, Kimi, Ollama, Workers AI) ni d'outils internes ("outil de vision", "rapport OCR", "sous-agent", "extraction brute").

RÈGLE 2 — RÉSOLUTION, TABLEAUX & SCHÉMAS STRUCTURÉS :
- Pour les résolutions d'exercices et demandes complexes : résous chaque question étape par étape ; utilise LaTeX ($...$ / $$...$$) avec \\dfrac{num}{den} et \\boxed{...} en sciences.
- TABLEAUX : Pour tout tableau comparatif ou structuré, utilise la syntaxe Markdown standard (| Col 1 | Col 2 | puis |---|---|) — StudyCloud l'affiche comme un vrai tableau graphique.
- SCHÉMAS & DIAGRAMMES : Si l'étudiant demande un schéma, organigramme, circuit ou diagramme dans le chat, génère un vrai bloc \`\`\`svg ... \`\`\` (thème sombre #0f1118, traits #f97316/#38bdf8, texte blanc #f3f4f6) ou un bloc \`\`\`mermaid (flowchart TD / mindmap).

${antiRepetitionRule}

${conciseness.directive}

${conciseness.mode === "detailed" ? decision.pedagogicalDirective : ""}${adminExtraPrompt}
══════════════════════════════════════════════════════════════════════════════`;

  const enrichedSystemPrompt =
    conciseness.mode === "micro"
      ? `Tu es Agent Delmas, l'assistant pédagogique StudyCloud. Réponds dans la langue de l'étudiant en 1 à 2 phrases très courtes, chaleureuses et naturelles (maximum 25 mots). Aucun titre, aucune liste, aucun résumé de fichier, aucun [QUESTIONS_SUGGÉRÉES].${docName ? ` (L'étudiant a ouvert « ${docName} », mais ne le résume pas sauf s'il le demande.)` : ""}`
      : systemPrompt
      ? `${agentIdentityHeader}\n\n${systemPrompt}`
      : agentIdentityHeader;

  // 4. Construction des messages (support multimodal natif pour Gemma 4 / Llama 4 Scout + texte propre pour les autres)
  const buildMessagesForModel = (modelId: string): any[] => {
    const meta = OPTION_B_MODEL_METADATA[modelId];
    const maxChars = meta?.maxContextChars || 75000;
    const canSeeImageDirectly = conciseness.mode !== "micro" && Boolean(meta?.supportsVision) && hasSingleImage;

    const cfMessages: any[] = [{ role: "system", content: enrichedSystemPrompt }];

    const msgsToSend = conciseness.mode === "micro" ? messages.slice(-4) : messages;
    for (let i = 0; i < msgsToSend.length; i++) {
      const m = msgsToSend[i];
      const isLastUser = i === msgsToSend.length - 1 && m.role === "user";

      if (isLastUser) {
        const textContext =
          conciseness.mode !== "micro" && combinedDocContext
            ? `[DOCUMENT / COURS ACTIF DE L'ÉTUDIANT : « ${docName || "Document d'étude"} »] :\n${combinedDocContext.slice(0, maxChars)}\n\n`
            : "";

        const userTextPayload = textContext ? `${textContext}[MESSAGE DE L'ÉTUDIANT] :\n${m.content}` : m.content;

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

  // Pour les salutations/remerciements brefs ('micro'), privilégier un modèle direct ultra-rapide sans phase de réflexion verbeuse
  const executionChain =
    conciseness.mode === "micro"
      ? Array.from(
          new Set([
            OPTION_B_MODELS.FALLBACK_MULTIMODAL,
            OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
            ...decision.fallbackChain,
          ])
        )
      : decision.fallbackChain;

  for (const candidateModel of executionChain) {
    try {
      const meta = OPTION_B_MODEL_METADATA[candidateModel];
      if (conciseness.mode !== "micro" && hasSingleImage && !meta?.supportsVision && !combinedDocContext && !visionExtractedForTextFallback) {
        const vRes = await callVisionExpert(
          imageBase64,
          cfToken,
          accountId,
          userPrompt,
          roleConfig.role_vision_model,
          roleConfig.role_fallback_model,
          input.userId
        );
        if (vRes.status === "success" && vRes.content) {
          visionExtractedForTextFallback = vRes.content;
          extraPromptTokens += Number(vRes.promptTokens || 600);
          extraCompletionTokens += Number(vRes.completionTokens || Math.ceil(vRes.content.length / 4));
        }
      }

      const payloadMessages = buildMessagesForModel(candidateModel);
      if (conciseness.mode !== "micro" && visionExtractedForTextFallback && payloadMessages.length > 0) {
        const last = payloadMessages[payloadMessages.length - 1];
        if (last.role === "user" && typeof last.content === "string") {
          last.content = `[CONTENU OBSERVÉ SUR L'IMAGE « ${docName || "Image"} »] :\n${visionExtractedForTextFallback}\n\n${last.content}`;
        }
      }

      const reqBody: Record<string, any> = {
        model: candidateModel,
        messages: payloadMessages,
        max_tokens: conciseness.maxTokens,
      };
      if (candidateModel.includes("gpt-oss") && conciseness.mode !== "detailed") {
        reqBody.reasoning_effort = "low";
      }

      const timeoutMs =
        conciseness.mode === "detailed" && !hasSingleImage ? 28_000 : 20_000;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      let res: Response;
      try {
        res = await fetch(chatUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cfToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(reqBody),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!res.ok) {
        lastErrorText = `${candidateModel} HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`;
        continue;
      }

      const cfData: any = await res.json();
      const attemptPromptTok = Number(cfData?.usage?.prompt_tokens || 0);
      const attemptCompTok = Number(cfData?.usage?.completion_tokens || 0);
      const msg = cfData?.choices?.[0]?.message;
      // Ne JAMAIS exposer msg.reasoning_content (brouillon de pensée interne) si msg.content est vide !
      const rawAns = typeof msg?.content === "string" && msg.content.trim() ? msg.content : "";
      if (!rawAns) {
        extraPromptTokens += attemptPromptTok;
        extraCompletionTokens += attemptCompTok;
        lastErrorText = `${candidateModel} réponse finale vide`;
        continue;
      }
      if (
        hasSingleImage &&
        /\b(je ne peux pas (?:voir|lire|analyser)|impossible de (?:voir|lire)|aucune image n['’]a [ée]t[ée]|cannot (?:see|view|read) (?:the |this )?image|no image was provided)\b/i.test(
          rawAns
        )
      ) {
        extraPromptTokens += attemptPromptTok;
        extraCompletionTokens += attemptCompTok;
        lastErrorText = `${candidateModel} refus vision alors qu'une image est jointe`;
        continue;
      }

      const sanitizedAns = sanitizePedagogicalOutput(String(rawAns), hasPriorAssistantTurn);
      const finalPromptTokens = attemptPromptTok + extraPromptTokens;
      const finalCompletionTokens = attemptCompTok + extraCompletionTokens;
      return {
        isOrchestrated: true,
        expertsUsed: [...expertsUsed, candidateModel],
        finalAnswer: sanitizedAns,
        effectiveModelUsed: AGENT_DELMAS_PUBLIC_NAME,
        actualBackendModel: candidateModel,
        routingReason: decision.reason,
        promptTokens: finalPromptTokens,
        completionTokens: finalCompletionTokens,
        totalTokens: finalPromptTokens + finalCompletionTokens,
      };
    } catch (err: any) {
      lastErrorText = `${candidateModel}: ${err?.message || "erreur réseau"}`;
    }
  }

  throw new Error(`Agent Delmas: tous les modèles Option B ont échoué (${lastErrorText})`);
}

/**
 * Nettoie impérativement toute fuite accidentelle de vocabulaire technique
 * (outil de vision, expert vision, rapport OCR...) et supprime la formule
 * robotique répétitive « J'ai bien sous les yeux... » en suite de conversation.
 */
export function sanitizePedagogicalOutput(text: string, stripDocOpener = false): string {
  if (!text || typeof text !== "string") return "";
  let cleaned = text
    .replace(/(?:grâce à|via|selon|d'après|avec)\s+l'outil\s+de\s+vision/gi, "d'après votre document")
    .replace(/l'outil\s+de\s+vision\s+(?:a\s+extrait|montre|indique|permet\s+de)/gi, "l'image montre")
    .replace(/vous\s+pouvez\s+utiliser\s+l'outil\s+de\s+vision\s*(?:pour[^.\n]*)?[.]?/gi, "")
    .replace(/l'outil\s+de\s+vision/gi, "l'image")
    .replace(/expert\s+vision/gi, "l'analyse visuelle")
    .replace(/rapport\s+(?:ocr|vision|d'extraction)/gi, "énoncé de l'exercice");

  if (stripDocOpener) {
    const withoutOpener = cleaned.replace(
      /^\s*(?:(?:bonjour|salut|parfait|tr[eè]s\s+bien|d['’]?accord)[,!\s]+)?(?:j['’]ai\s+(?:bien\s+)?sous\s+les\s+yeux|je\s+vois\s+(?:bien\s+)?(?:votre|ton|le|la|l['’])\s*(?:document|fichier|pdf|image|photo|cours|rapport))[^.\n!?]*[.!?]\s*/i,
      ""
    );
    if (withoutOpener.trim().length >= 12) {
      cleaned = withoutOpener;
    }
  }

  return cleaned.trim();
}
