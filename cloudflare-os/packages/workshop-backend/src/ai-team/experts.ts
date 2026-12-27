/**
 * ============================================================================
 * STUDYCLOUD - EXPERTS SPÉCIALISÉS D'AGENT DELMAS (OPTION B — 100 % ACTIFS)
 * ============================================================================
 * Flotte 100 % active Cloudflare Workers AI (zéro modèle supprimé le 20 nov. 2026) :
 *   1. Audio STT     : Whisper Large v3 Turbo (@cf/openai/whisper-large-v3-turbo) + secours Whisper
 *   2. Vision & OCR  : Gemma 4 26B (@cf/google/gemma-4-26b-a4b-it) + secours Llama 4 Scout 17B
 *   3. Maths/Calcul  : GPT-OSS 120B (@cf/openai/gpt-oss-120b) + secours Gemma 4 26B
 *   4. Code & Algo   : GPT-OSS 120B (@cf/openai/gpt-oss-120b) + secours Gemma 4 26B
 * ============================================================================
 */

import { ExpertReport } from "./types.js";
import { OPTION_B_MODELS } from "./delmasRouter.js";

function base64ToUint8Array(base64Str: string): Uint8Array {
  const clean = base64Str.replace(/^data:[^;]+;base64,/, "").trim();
  const binaryString = atob(clean);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Expert Audio : Transcrit l'audio ou note vocale via Whisper Large v3 Turbo (secours Whisper)
 */
export async function callWhisperExpert(
  audioBase64: string,
  cfToken: string,
  accountId: string
): Promise<ExpertReport> {
  try {
    const cleanB64 = audioBase64.includes("base64,")
      ? audioBase64.split("base64,")[1].trim()
      : audioBase64.trim();
    const bytes = base64ToUint8Array(cleanB64);
    if (bytes.length === 0) {
      return { expert: "whisper-audio", status: "skipped", summary: "Audio vide", content: "" };
    }

    // Tentative 1 : Whisper Large v3 Turbo (JSON base64)
    try {
      const turboUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${OPTION_B_MODELS.AUDIO_WHISPER_TURBO}`;
      const turboRes = await fetch(turboUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ audio: cleanB64 }),
      });
      if (turboRes.ok) {
        const data: any = await turboRes.json();
        const transcription = data?.result?.text || data?.text || "";
        if (transcription.trim()) {
          return {
            expert: "whisper-audio",
            status: "success",
            summary: "Audio retranscrit par Whisper Large v3 Turbo",
            content: transcription.trim(),
          };
        }
      }
    } catch {}

    // Tentative 2 : Secours Whisper standard (octet-stream puis JSON array)
    const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${OPTION_B_MODELS.AUDIO_WHISPER_BACKUP}`;
    let res = await fetch(cfUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfToken}`,
        "Content-Type": "application/octet-stream",
      },
      body: bytes as any,
    });

    if (!res.ok) {
      res = await fetch(cfUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ audio: Array.from(bytes.slice(0, 1000000)) }),
      });
    }

    if (res.ok) {
      const data: any = await res.json();
      const transcription = data?.result?.text || data?.text || "";
      if (transcription.trim()) {
        return {
          expert: "whisper-audio",
          status: "success",
          summary: "Audio retranscrit par Whisper",
          content: transcription.trim(),
        };
      }
    }
    return {
      expert: "whisper-audio",
      status: "failed",
      summary: "Échec transcription audio",
      content: "",
    };
  } catch (err: any) {
    return {
      expert: "whisper-audio",
      status: "failed",
      summary: `Erreur audio: ${err?.message}`,
      content: "",
    };
  }
}

// Cache en mémoire borné (max 64 entrées) STRICTEMENT isolé par userId + empreinte multi-zones Base64
const MAX_VISION_OCR_CACHE = 64;
const visionOcrCache = new Map<string, string>();

/**
 * Expert Vision & OCR : Analyse images, schémas, PDF scannés et exercices manuscrits
 * via Gemma 4 26B Vision (principal) + Llama 4 Scout 17B Vision (secours).
 */
export async function callVisionExpert(
  imageBase64: string,
  cfToken: string,
  accountId: string,
  userPrompt?: string,
  visionModelOverride?: string,
  fallbackVisionModel?: string,
  ownerUserId?: string
): Promise<ExpertReport> {
  try {
    const rawB64 = imageBase64.includes("base64,")
      ? imageBase64.split("base64,")[1].trim()
      : imageBase64.trim();

    if (!rawB64 || rawB64.length < 20) {
      return {
        expert: "gemma-vision",
        status: "failed",
        summary: "Base64 image vide ou invalide",
        content: "",
      };
    }

    const detectedMime = imageBase64.startsWith("data:image/png")
      ? "image/png"
      : imageBase64.startsWith("data:image/webp")
      ? "image/webp"
      : "image/jpeg";
    const dataUrl = `data:${detectedMime};base64,${rawB64}`;

    const studentDemand = (userPrompt || "").trim();
    const safeUid = String(ownerUserId || "").trim();
    const midStart = Math.max(0, Math.floor(rawB64.length / 2) - 48);
    const cacheKey = safeUid
      ? `${safeUid}:${rawB64.length}:${rawB64.slice(0, 64)}:${rawB64.slice(midStart, midStart + 96)}:${rawB64.slice(-64)}:${studentDemand.slice(0, 64)}`
      : "";
    if (cacheKey && visionOcrCache.has(cacheKey)) {
      const cachedContent = visionOcrCache.get(cacheKey)!;
      return {
        expert: "gemma-vision",
        status: "success",
        summary: "Contenu visuel extrait (cache instantané)",
        content: cachedContent,
      };
    }

    const promptVision = `Tu es le moteur d'analyse visuelle haute précision d'Agent Delmas (StudyCloud).
CONSIGNE DE L'ÉTUDIANT : "${studentDemand || "Analyse fidèlement ce visuel et extrais tout le contenu utile."}"

DIRECTIVES STRICTES :
1. TRANSCRIPTION EXACTE : Extrais intégralement le texte visible, les numéros de questions, les valeurs numériques avec leurs unités, les tableaux et toutes les formules mathématiques en LaTeX ($...$ ou $$...$$ avec \\dfrac{}{}).
2. SCHÉMAS, GRAPHIQUES & FIGURES : Décris avec précision chaque composant, axe, courbe, étiquette ou relation visible.
3. SI C'EST UN EXERCICE À RÉSOUDRE : Prépare toutes les données numériques exactes et les équations nécessaires sans rien inventer.`;

    // Proposition A : Llama 4 Scout 17B en 1er (vision rapide 2-4s), puis Gemma 4 26B en secours si non surchargé explicitement
    const primaryFastVision =
      visionModelOverride && visionModelOverride !== OPTION_B_MODELS.TUTOR_VISION
        ? visionModelOverride
        : OPTION_B_MODELS.FALLBACK_MULTIMODAL;
    const secondaryVision =
      primaryFastVision === OPTION_B_MODELS.FALLBACK_MULTIMODAL
        ? OPTION_B_MODELS.TUTOR_VISION
        : fallbackVisionModel || OPTION_B_MODELS.FALLBACK_MULTIMODAL;
    const visionCandidates = Array.from(new Set([primaryFastVision, secondaryVision]));

    const refusalRx =
      /\b(je ne peux pas (?:voir|lire|analyser)|impossible de (?:voir|lire)|aucune image n['’]a [ée]t[ée]|cannot (?:see|view|read) (?:the |this )?image|no image was provided)\b/i;

    const chatUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
    for (let idx = 0; idx < visionCandidates.length; idx++) {
      const model = visionCandidates[idx];
      const timeoutMs = idx === 0 ? 14_000 : 16_000;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(chatUrl, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${cfToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model,
              messages: [
                {
                  role: "user",
                  content: [
                    { type: "text", text: promptVision },
                    { type: "image_url", image_url: { url: dataUrl } },
                  ],
                },
              ],
              max_tokens: 2400,
            }),
            signal: controller.signal,
          });

          if (res.ok) {
            const data: any = await res.json();
            const runContent = String(data?.choices?.[0]?.message?.content || "").trim();
            if (runContent.length > 10 && !refusalRx.test(runContent)) {
              if (cacheKey) {
                if (visionOcrCache.size >= MAX_VISION_OCR_CACHE) {
                  const oldestKey = visionOcrCache.keys().next().value;
                  if (oldestKey) visionOcrCache.delete(oldestKey);
                }
                visionOcrCache.set(cacheKey, runContent);
              }
              return {
                expert: "gemma-vision",
                status: "success",
                summary: `Analyse visuelle réussie (${model})`,
                content: runContent,
                promptTokens: Number(data?.usage?.prompt_tokens || Math.ceil((promptVision.length + 1200) / 4)),
                completionTokens: Number(data?.usage?.completion_tokens || Math.ceil(runContent.length / 4)),
                modelUsed: model,
              };
            }
          }
        } finally {
          clearTimeout(timeoutId);
        }
      } catch {
        // Passe au modèle vision suivant
      }
    }

    return {
      expert: "gemma-vision",
      status: "failed",
      summary: "Échec analyse visuelle multimodale",
      content: "",
    };
  } catch (err: any) {
    return {
      expert: "gemma-vision",
      status: "failed",
      summary: `Erreur Vision: ${err?.message}`,
      content: "",
    };
  }
}

/**
 * Expert Math & Raisonnement : Vérifie les calculs lourds via GPT-OSS 120B (secours Gemma 4 26B)
 */
export async function callMathExpert(
  userPrompt: string,
  context: string,
  cfToken: string,
  accountId: string,
  reasoningModelOverride?: string
): Promise<ExpertReport> {
  const candidates = Array.from(
    new Set([reasoningModelOverride || OPTION_B_MODELS.REASONING_CODE, OPTION_B_MODELS.TUTOR_VISION])
  );
  const chatUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;

  for (const model of candidates) {
    try {
      const res = await fetch(chatUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "Tu es le vérificateur scientifique et mathématique interne d'Agent Delmas. Résous avec rigueur les calculs et démonstrations demandés. Écris les fractions verticales avec \\dfrac{numérateur}{dénominateur} et encadre les résultats finaux avec \\boxed{...}.",
            },
            {
              role: "user",
              content: `Contexte du document : ${context.slice(0, 12000)}\n\nCalcul ou démonstration à résoudre : ${userPrompt}`,
            },
          ],
          max_tokens: 4096,
        }),
      });

      if (res.ok) {
        const data: any = await res.json();
        const msg = data?.choices?.[0]?.message;
        const content = msg?.content || msg?.reasoning_content || "";
        if (content.trim()) {
          return {
            expert: "gpt-oss-math",
            status: "success",
            summary: `Calculs vérifiés (${model})`,
            content: content.trim(),
          };
        }
      }
    } catch {}
  }

  return {
    expert: "gpt-oss-math",
    status: "failed",
    summary: "Échec vérification mathématique",
    content: "",
  };
}

/**
 * Expert Code & Algorithmique : Résout programmation et algorithmes via GPT-OSS 120B (secours Gemma 4 26B)
 */
export async function callCodeExpert(
  userPrompt: string,
  context: string,
  cfToken: string,
  accountId: string,
  reasoningModelOverride?: string
): Promise<ExpertReport> {
  const candidates = Array.from(
    new Set([reasoningModelOverride || OPTION_B_MODELS.REASONING_CODE, OPTION_B_MODELS.TUTOR_VISION])
  );
  const chatUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;

  for (const model of candidates) {
    try {
      const res = await fetch(chatUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "Tu es le spécialiste informatique et algorithmique interne d'Agent Delmas. Produis un code propre, commenté et exécutable, explique l'algorithme et la complexité temps/mémoire, et donne un exemple de test concret.",
            },
            {
              role: "user",
              content: `Contexte du cours : ${context.slice(0, 12000)}\n\nDemande de code ou d'algorithme : ${userPrompt}`,
            },
          ],
          max_tokens: 4096,
        }),
      });

      if (res.ok) {
        const data: any = await res.json();
        const msg = data?.choices?.[0]?.message;
        const content = msg?.content || msg?.reasoning_content || "";
        if (content.trim()) {
          return {
            expert: "gpt-oss-code",
            status: "success",
            summary: `Code et algorithme résolus (${model})`,
            content: content.trim(),
          };
        }
      }
    } catch {}
  }

  return {
    expert: "gpt-oss-code",
    status: "failed",
    summary: "Échec génération code",
    content: "",
  };
}
