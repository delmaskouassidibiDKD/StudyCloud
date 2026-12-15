/**
 * ============================================================================
 * STUDYCLOUD — STUDYVOICEAGENT (MOTEUR VOCAL NATIF CLOUDFLARE AGENTS SDK)
 * ============================================================================
 * Architecture officielle Cloudflare temps réel (`withVoice` + Durable Objects) :
 *  - Transport WebSocket audio bidirectionnel natif (PC, Android & iPhone)
 *  - STT temps réel : `@cf/deepgram/nova-3` (`WorkersAINova3STT`, streaming PCM 16 kHz,
 *    VAD + endpointing serveur 320 ms, mode `fr` ou `multi` multilingue)
 *  - Cerveau IA streaming : `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (premiers mots < 350 ms)
 *    avec contexte du document actif et mémoire de reprise instantanée (« continue »)
 *  - TTS adaptatif :
 *      1. OpenAI `tts-1` ou Gemini Neural TTS si configurés en D1/env (FR & 99 langues en MP3/WAV -> AEC matériel !)
 *      2. Cloudflare Workers AI `@cf/deepgram/aura-2-en` / `@cf/deepgram/aura-2-es` (0 € natif -> AEC matériel !)
 *      3. Bascule fluide phrase par phrase vers la voix de l'appareil (`studycloud_browser_tts`)
 *         avec coupure micro synchronisée si aucun moteur serveur FR n'est configuré.
 * ============================================================================
 */

import { Agent, type Connection, type ConnectionContext } from "agents";
import {
  withVoice,
  WorkersAINova3STT,
  type TTSProvider,
  type Transcriber,
  type VoiceTurnContext,
} from "agents/voice";
import { Env } from "./types";
import { WORKERS_AI_MODELS } from "./llmProvider";

const VoiceAgentBase = withVoice(Agent, {
  audioFormat: "mp3",
  historyLimit: 16,
  maxMessageCount: 240,
});

interface VoiceSessionContext {
  assistantName: string;
  documentName: string;
  documentSummary: string;
  language: string;
  recentMessages: Array<{ role: "user" | "assistant"; content: string }>;
}

interface InterruptedState {
  fullText: string;
  spokenCount: number;
  sentences: string[];
  at: number;
}

function normalizeLangCode(raw: string): string {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "auto" || s === "multi") return "multi";
  const two = s.slice(0, 2);
  return /^[a-z]{2}$/.test(two) ? two : "fr";
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function cleanTextForVoiceSpeech(raw: string): string {
  let text = String(raw || "");
  text = text.replace(/```[\s\S]*?```/g, " Voici un exemple affiché à l'écran. ");
  text = text.replace(/\\boxed\{([^{}]+)\}/g, "$1");
  text = text.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "$1 sur $2");
  text = text.replace(/\\sqrt\{([^{}]+)\}/g, "racine de $1");
  text = text.replace(/\$\$?/g, " ");
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/^#{1,6}\s+/gm, "");
  text = text.replace(/(\*\*|__|\*|_|~~|`)/g, "");
  text = text.replace(/^\s*[-*•]\s+/gm, "");
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "");
  text = text.replace(/\s+/g, " ").trim();
  return text;
}

function detectSentenceLanguage(text: string, fallback = "fr"): string {
  const lower = String(text || "").toLowerCase();
  if (!lower) return fallback === "multi" ? "fr" : fallback;
  if (/[éèêëàâùûçôîïœ]/.test(lower) || /\b(le|la|les|des|une|est|sont|pour|avec|dans|vous|nous|c'est|qu'il|d'accord|bonjour|salut)\b/.test(lower)) {
    return "fr";
  }
  if (/[ñ¿¡]/.test(lower) || /\b(hola|para|como|está|estoy|gracias|buenos|puedo|tengo|porque)\b/.test(lower)) {
    return "es";
  }
  if (/\b(the|and|that|with|this|have|from|you|your|hello|sure|here|explain|let's|can|will)\b/.test(lower)) {
    return "en";
  }
  return fallback === "multi" ? "fr" : fallback;
}

function isResumeCommand(transcript: string): boolean {
  const norm = String(transcript || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!norm || norm.length < 4) return false;
  const words = norm.split(" ").filter(Boolean);
  if (words.length > 14) return false;

  if (
    /\b(?:continue|continuer|poursuis|poursuivre|reprends|reprendre)\b.*\b(?:faisais|disais|expliquais|train de|avant|la suite|ou tu|etais|tu viens)\b/i.test(
      norm
    )
  ) {
    return true;
  }

  if (words.length <= 7) {
    return /^(?:(?:oui|ok|d accord|daccord|excuse moi|excuse|pardon|desole|vas y|vasy|allez|tu peux|svp|stp|non rien|rien|c est bon|je voulais pas te couper|je ne voulais pas te couper)\s+)*(?:continue|continuer|poursuis|reprends|vas y|go on|keep going|carry on|continue please|please continue|sigue|continua|weiter|mach weiter)(?:\s+(?:stp|svp|s il te plait|please|la suite|un peu))?$/i.test(
      norm
    );
  }
  return false;
}

function wrapPcm24kToWav(pcmBytes: Uint8Array): ArrayBuffer {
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
  return wav.buffer;
}

/**
 * Synthétiseur vocal adaptatif compatible `withVoice` :
 * - Utilise OpenAI `tts-1` ou Gemini TTS s'ils sont configurés côté serveur (FR + 99 langues)
 * - Utilise Cloudflare Workers AI Deepgram Aura-2 nativement pour l'anglais et l'espagnol
 * - Retourne `null` proprement (sans erreur) pour les autres langues afin de déclencher
 *   le relais temps réel `studycloud_browser_tts` sur le même WebSocket.
 */
class StudyCloudNativeTTS implements TTSProvider {
  private env: Env;
  private getPreferredLanguage: () => string;
  private cachedKeys: { fetchedAt: number; openaiKey: string; geminiKey: string } | null = null;

  constructor(env: Env, getPreferredLanguage: () => string) {
    this.env = env;
    this.getPreferredLanguage = getPreferredLanguage;
  }

  private async resolveKeys(): Promise<{ openaiKey: string; geminiKey: string }> {
    if (this.cachedKeys && Date.now() - this.cachedKeys.fetchedAt < 60_000) {
      return this.cachedKeys;
    }
    let openaiKey = String(this.env.OPENAI_API_KEY || "").trim();
    let geminiKey = String(this.env.GEMINI_API_KEY || "").trim();
    if ((!openaiKey || !geminiKey) && this.env.DB && typeof this.env.DB.prepare === "function") {
      try {
        const cfg = await this.env.DB.prepare(
          "SELECT openai_api_key, gemini_api_key FROM robot_rouge_global_config WHERE id = 'default' LIMIT 1"
        ).first<any>();
        if (!openaiKey && cfg?.openai_api_key) openaiKey = String(cfg.openai_api_key).trim();
        if (!geminiKey && cfg?.gemini_api_key) geminiKey = String(cfg.gemini_api_key).trim();
      } catch {
        // Non-bloquant
      }
    }
    this.cachedKeys = { fetchedAt: Date.now(), openaiKey, geminiKey };
    return { openaiKey, geminiKey };
  }

  async synthesize(text: string, signal?: AbortSignal): Promise<ArrayBuffer | null> {
    const clean = cleanTextForVoiceSpeech(text);
    if (!clean) return null;

    const lang = detectSentenceLanguage(clean, this.getPreferredLanguage());
    const { openaiKey, geminiKey } = await this.resolveKeys();

    // 1. OpenAI TTS (`tts-1`, MP3 — ultra-rapide et naturel en FR + 50 langues)
    if (openaiKey) {
      try {
        const res = await fetch("https://api.openai.com/v1/audio/speech", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openaiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "tts-1",
            voice: "nova",
            input: clean.slice(0, 680),
            response_format: "mp3",
          }),
          signal,
        });
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 128) return buf;
        }
      } catch {
        if (signal?.aborted) return null;
      }
    }

    // 2. Gemini Neural TTS (`gemini-2.5-flash-preview-tts`, WAV — FR + 50 langues)
    if (geminiKey) {
      try {
        const res = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": geminiKey,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: clean.slice(0, 680) }] }],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: "Aoede" },
                  },
                },
              },
            }),
            signal,
          }
        );
        if (res.ok) {
          const data: any = await res.json().catch(() => null);
          const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (inline?.data && typeof inline.data === "string") {
            const rawBuf = base64ToArrayBuffer(inline.data);
            const mime = String(inline.mimeType || "").toLowerCase();
            if (mime.includes("mpeg") || mime.includes("mp3") || mime.includes("wav") || mime.includes("ogg")) {
              return rawBuf;
            }
            return wrapPcm24kToWav(new Uint8Array(rawBuf));
          }
        }
      } catch {
        if (signal?.aborted) return null;
      }
    }

    // 3. Cloudflare Workers AI Deepgram Aura-2 (0 € natif pour anglais `en` et espagnol `es`)
    if (this.env.AI && (lang === "en" || lang === "es")) {
      const cfModel = lang === "es" ? "@cf/deepgram/aura-2-es" : "@cf/deepgram/aura-2-en";
      const speaker = lang === "es" ? "celeste" : "luna";
      try {
        const cfRes: any = await this.env.AI.run(
          cfModel,
          { text: clean.slice(0, 680), speaker, encoding: "mp3" },
          { returnRawResponse: true }
        );
        if (cfRes instanceof Response && cfRes.ok) {
          const buf = await cfRes.arrayBuffer();
          if (buf.byteLength > 128) return buf;
        } else if (cfRes instanceof ArrayBuffer && cfRes.byteLength > 128) {
          return cfRes;
        } else if (cfRes instanceof Uint8Array && cfRes.byteLength > 128) {
          return cfRes.buffer.slice(cfRes.byteOffset, cfRes.byteOffset + cfRes.byteLength);
        }
      } catch {
        if (signal?.aborted) return null;
      }
    }

    // 4. Signal propre vers le relais navigateur `studycloud_browser_tts` dans afterSynthesize()
    return null;
  }
}

export class StudyVoiceAgent extends VoiceAgentBase<Env> {
  private sessionCtxByConn = new Map<string, VoiceSessionContext>();
  private connLangByConn = new Map<string, string>();
  private activeTurnBufferByConn = new Map<string, { fullText: string; spokenSentences: string[] }>();
  private interruptedByConn = new Map<string, InterruptedState>();
  private ttsSeqCounter = 0;

  tts = new StudyCloudNativeTTS(this.env, () => {
    const firstLang = this.connLangByConn.values().next().value;
    return firstLang || "fr";
  });

  override onConnect(connection: Connection, ctx: ConnectionContext): void {
    try {
      const url = new URL(ctx.request.url);
      const lang = normalizeLangCode(url.searchParams.get("lang") || "fr");
      this.connLangByConn.set(connection.id, lang);
    } catch {
      this.connLangByConn.set(connection.id, "fr");
    }
  }

  override onClose(connection: Connection): void {
    this.sessionCtxByConn.delete(connection.id);
    this.connLangByConn.delete(connection.id);
    this.activeTurnBufferByConn.delete(connection.id);
    this.interruptedByConn.delete(connection.id);
  }

  override createTranscriber(connection: Connection): Transcriber {
    const lang = this.connLangByConn.get(connection.id) || "fr";
    return new WorkersAINova3STT(this.env.AI, {
      language: lang,
      endpointingMs: 320,
      utteranceEndMs: 1000,
      smartFormat: true,
      punctuate: true,
      sampleRate: 16000,
    });
  }

  override onMessage(connection: Connection, message: string | ArrayBuffer | ArrayBufferView): void {
    if (typeof message !== "string") return;
    try {
      const parsed = JSON.parse(message);
      if (!parsed || typeof parsed !== "object") return;

      if (parsed.type === "studycloud_context") {
        const prev = this.sessionCtxByConn.get(connection.id);
        const lang = normalizeLangCode(parsed.language || prev?.language || this.connLangByConn.get(connection.id) || "fr");
        this.connLangByConn.set(connection.id, lang);
        const recentRaw = Array.isArray(parsed.recentMessages) ? parsed.recentMessages : [];
        const recentMessages = recentRaw
          .slice(-8)
          .map((m: any) => ({
            role: m?.role === "assistant" ? ("assistant" as const) : ("user" as const),
            content: String(m?.content || "").slice(0, 600),
          }))
          .filter((m: any) => m.content.trim().length > 0);

        this.sessionCtxByConn.set(connection.id, {
          assistantName: String(parsed.assistantName || "Agent Delmas").slice(0, 60),
          documentName: String(parsed.documentName || "").slice(0, 140),
          documentSummary: String(parsed.documentSummary || "").slice(0, 3200),
          language: lang,
          recentMessages,
        });
      } else if (parsed.type === "studycloud_set_language") {
        const nextLang = normalizeLangCode(parsed.language || "fr");
        this.connLangByConn.set(connection.id, nextLang);
        const prev = this.sessionCtxByConn.get(connection.id);
        if (prev) {
          prev.language = nextLang;
        }
      } else if (parsed.type === "studycloud_save_remainder") {
        const remText = cleanTextForVoiceSpeech(String(parsed.text || "")).slice(0, 2400);
        if (remText.length >= 6) {
          const sentences = (remText.match(/[^.!?。！？؟]+[.!?。！？؟]*\s*/g) || [remText])
            .map((s) => s.trim())
            .filter((s) => s.length >= 2);
          if (sentences.length > 0) {
            this.interruptedByConn.set(connection.id, {
              fullText: remText,
              spokenCount: 0,
              sentences,
              at: Date.now(),
            });
          }
        }
      }
    } catch {
      // Ignorer les trames non JSON
    }
  }

  override onInterrupt(connection: Connection): void {
    const active = this.activeTurnBufferByConn.get(connection.id);
    if (active && active.fullText.length > 20) {
      const allSentences = (cleanTextForVoiceSpeech(active.fullText).match(/[^.!?。！？؟]+[.!?。！？؟]*\s*/g) || [])
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      const spokenCount = Math.max(0, active.spokenSentences.length - 1);
      if (allSentences.length > spokenCount) {
        this.interruptedByConn.set(connection.id, {
          fullText: active.fullText,
          spokenCount,
          sentences: allSentences,
          at: Date.now(),
        });
      }
    }
    try {
      connection.send(JSON.stringify({ type: "studycloud_interrupted" }));
    } catch {}
  }

  override beforeSynthesize(text: string, connection: Connection): string | null {
    const cleaned = cleanTextForVoiceSpeech(text);
    if (!cleaned || cleaned.length < 2) return null;
    const active = this.activeTurnBufferByConn.get(connection.id);
    if (active) {
      active.spokenSentences.push(cleaned);
    }
    return cleaned;
  }

  override afterSynthesize(
    audio: ArrayBuffer | null,
    text: string,
    connection: Connection
  ): ArrayBuffer | null {
    const lang = detectSentenceLanguage(text, this.connLangByConn.get(connection.id) || "fr");
    if (audio && audio.byteLength > 128) {
      try {
        connection.send(JSON.stringify({ type: "studycloud_tts_mode", mode: "server_audio", language: lang }));
      } catch {}
      return audio;
    }

    // Relais temps réel phrase par phrase vers la voix de l'appareil si pas de TTS serveur FR
    try {
      connection.send(
        JSON.stringify({
          type: "studycloud_browser_tts",
          text,
          language: lang,
          seq: ++this.ttsSeqCounter,
        })
      );
    } catch {}
    return null;
  }

  override async onTurn(transcript: string, context: VoiceTurnContext): Promise<AsyncIterable<string>> {
    const cleanTranscript = String(transcript || "").trim();
    const connId = context.connection.id;
    const sessionCtx = this.sessionCtxByConn.get(connId);
    const connLang = this.connLangByConn.get(connId) || sessionCtx?.language || "fr";

    // 1. REPRISE INSTANTANÉE (0 ms) si l'utilisateur dit « continue ce que tu étais en train de faire »
    const savedInterrupted = this.interruptedByConn.get(connId);
    if (
      savedInterrupted &&
      Date.now() - savedInterrupted.at < 90_000 &&
      isResumeCommand(cleanTranscript)
    ) {
      this.interruptedByConn.delete(connId);
      const remaining = savedInterrupted.sentences.slice(savedInterrupted.spokenCount).join(" ").trim();
      if (remaining.length >= 6) {
        this.activeTurnBufferByConn.set(connId, { fullText: remaining, spokenSentences: [] });
        return (async function* () {
          yield remaining;
        })();
      }
    }

    this.interruptedByConn.delete(connId);
    const turnBuffer = { fullText: "", spokenSentences: [] as string[] };
    this.activeTurnBufferByConn.set(connId, turnBuffer);

    const assistantName = sessionCtx?.assistantName || "Agent Delmas";
    const docBlock = sessionCtx?.documentName
      ? `\nDocument actif ouvert par l'étudiant : "${sessionCtx.documentName}".${
          sessionCtx.documentSummary ? `\nRésumé / extrait du document :\n${sessionCtx.documentSummary}` : ""
        }`
      : "";

    const langDirective =
      connLang === "multi"
        ? "Réponds toujours dans la langue exacte utilisée par l'utilisateur dans son dernier message."
        : connLang === "en"
        ? "Reply in natural spoken English unless the user explicitly speaks another language."
        : connLang === "es"
        ? "Responde en español oral natural salvo que el usuario hable otro idioma."
        : "Réponds en français oral naturel, fluide et chaleureux (sauf si l'utilisateur te parle dans une autre langue, auquel cas adapte-toi immédiatement).";

    const systemPrompt = [
      `Tu es ${assistantName}, l'assistant vocal pédagogique en direct de StudyCloud.`,
      langDirective,
      "STYLE ORAL HUMAIN :",
      "- Parle comme un vrai humain en conversation directe : naturel, direct, chaleureux, concis (2 à 4 phrases claires par tour, sauf si on te demande un développement détaillé).",
      "- Réponds immédiatement sans jamais dire « attends je réfléchis » ni de préambule inutile.",
      "- Zéro Markdown (**gras**, # titres, listes à puces, blocs de code, LaTeX brut) : formule tout comme on le prononce à voix haute.",
      "- Si l'utilisateur t'a interrompu puis te demande de continuer, poursuis naturellement ton explication.",
      docBlock,
    ]
      .filter(Boolean)
      .join("\n");

    const historyMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
    ];

    // Injecter l'historique récent du chat écrit si le DO vocal vient d'ouvrir
    const doHistory = context.messages || [];
    if (doHistory.length === 0 && sessionCtx?.recentMessages?.length) {
      for (const m of sessionCtx.recentMessages.slice(-6)) {
        historyMessages.push({ role: m.role, content: m.content });
      }
    } else {
      for (const m of doHistory.slice(-10)) {
        historyMessages.push({ role: m.role, content: m.content });
      }
    }
    historyMessages.push({ role: "user", content: cleanTranscript });

    const ai = this.env.AI;
    const signal = context.signal;

    // Streaming direct Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) -> TTFT ~250 ms
    async function* streamWorkersAiReply(): AsyncGenerator<string> {
      try {
        const rawStream = await ai.run(WORKERS_AI_MODELS.FALLBACK_TEXT, {
          messages: historyMessages,
          stream: true,
          max_tokens: 340,
          temperature: 0.65,
        });

        if (rawStream && typeof rawStream.getReader === "function") {
          const reader = rawStream.getReader();
          const decoder = new TextDecoder();
          let sseBuf = "";
          try {
            while (true) {
              if (signal.aborted) break;
              const { value, done } = await reader.read();
              if (done) break;
              sseBuf += decoder.decode(value, { stream: true });
              const lines = sseBuf.split("\n");
              sseBuf = lines.pop() || "";
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload || payload === "[DONE]") continue;
                try {
                  const parsed = JSON.parse(payload);
                  const delta =
                    typeof parsed?.response === "string"
                      ? parsed.response
                      : typeof parsed?.choices?.[0]?.delta?.content === "string"
                      ? parsed.choices[0].delta.content
                      : "";
                  if (delta) {
                    turnBuffer.fullText += delta;
                    yield delta;
                  }
                } catch {
                  // Ignorer les fragments SSE partiels
                }
              }
            }
          } finally {
            try {
              reader.releaseLock();
            } catch {}
          }
          if (turnBuffer.fullText.trim()) return;
        } else if (rawStream && typeof rawStream?.response === "string" && rawStream.response.trim()) {
          turnBuffer.fullText = rawStream.response.trim();
          yield turnBuffer.fullText;
          return;
        }
      } catch {
        if (signal.aborted) return;
      }

      // Secours ultra-rapide si le streaming SSE a rencontré un accroc
      try {
        const fallbackRes: any = await ai.run(WORKERS_AI_MODELS.FALLBACK_TEXT, {
          messages: historyMessages,
          max_tokens: 300,
          temperature: 0.6,
        });
        const text = String(fallbackRes?.response || "").trim();
        if (text) {
          turnBuffer.fullText = text;
          yield text;
          return;
        }
      } catch {}

      const errMsg = "Je t'écoute, peux-tu répéter ta question ?";
      turnBuffer.fullText = errMsg;
      yield errMsg;
    }

    return streamWorkersAiReply();
  }
}
