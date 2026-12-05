export interface GenerateGeminiOptions {
  /** Conservé uniquement pour compatibilité de signature — la clé est gérée exclusivement côté serveur. */
  apiKey?: string;
  model?: string;
  systemPrompt?: string;
  userPrompt: string;
  history?: Array<{ role: string; content: string }>;
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  docContent?: string;
  docName?: string;
  imageBase64?: string;
  audioBase64?: string;
  videoBase64?: string;
  videoUrl?: string;
  mediaBlob?: Blob;
  mimeType?: string;
  audioMimeType?: string;
  documentBase64?: string;
  documentMimeType?: string;
  documentImages?: Array<{ base64: string; mimeType?: string; name?: string }>;
  videoFrames?: Array<{ base64: string; mimeType?: string; timestamp?: number }>;
  videoMimeType?: string;
  mediaType?: string;
  /** Callback optionnel pour streaming token par token (affichage immédiat) */
  onChunk?: (chunk: string) => void;
  signal?: AbortSignal;
}

const DEFAULT_CLIENT_MODEL = 'gemini-4-hydrogen';

function cleanTechnicalMediaJargon(text: string): string {
  if (!text) return text;
  return text
    .replace(/^.*(?:j['’]ai bien re[çc]u les \d+ images cl[ée]s|clich[ée]s captur[ée]s au cours de la vid[ée]o).*$/gim, '')
    .replace(/^.*voici une analyse d[ée]taill[ée]e de l['’][ée]volution des sc[èe]nes.*$/gim, '')
    .replace(/^(?:#+\s*)?(?:\d+\.\s*)?Sc[èe]ne\s*[àa]\s*\d+(?:\.\d+)?s\s*:?/gim, '')
    .replace(/^\s*[-*•]\s*Description\s+visuelle\s*:\s*/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildRequestBody(options: GenerateGeminiOptions): Record<string, unknown> {
  let effectiveSystemPrompt = (options.systemPrompt || '').trim();
  if (options.docContent && !effectiveSystemPrompt.includes(options.docContent.slice(0, 100))) {
    const title = options.docName || 'Document joint';
    effectiveSystemPrompt += `\n\n[CONTENU DU DOCUMENT « ${title} »] :\n${options.docContent.slice(0, 45000)}`;
  }

  return {
    model: options.model || DEFAULT_CLIENT_MODEL,
    systemPrompt: effectiveSystemPrompt,
    userPrompt: options.userPrompt || 'Bonjour !',
    history: options.history,
    maxOutputTokens: options.maxOutputTokens,
    responseMimeType: options.responseMimeType,
    imageBase64: options.imageBase64,
    mimeType: options.mimeType,
    audioBase64: options.audioBase64,
    audioMimeType: options.audioMimeType,
    videoBase64: options.videoBase64,
    videoMimeType: options.videoMimeType,
    documentBase64: options.documentBase64,
    documentMimeType: options.documentMimeType,
    documentImages: options.documentImages,
    videoFrames: options.videoFrames,
  };
}

/**
 * Service client de discussion textuelle et multimodale Gemini.
 * Tous les appels au SDK @google/genai sont exécutés côté serveur via /api/gemini/*.
 */
export async function callGoogleGenAi(options: GenerateGeminiOptions): Promise<string> {
  const payload = buildRequestBody(options);

  if (options.onChunk && typeof options.onChunk === 'function') {
    const response = await fetch('/api/gemini/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: options.signal,
    });

    if (!response.ok) {
      let errMsg = `Erreur serveur Gemini (${response.status})`;
      try {
        const errData = await response.json();
        if (errData?.error) errMsg = String(errData.error);
      } catch {}
      throw new Error(errMsg);
    }

    if (!response.body) {
      throw new Error('Flux de réponse Gemini indisponible.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split('\n\n');
      buffer = events.pop() || '';

      for (const rawEvent of events) {
        const line = rawEvent
          .split('\n')
          .find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const parsed = JSON.parse(jsonStr) as { text?: string; error?: string; done?: boolean };
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (parsed.text) {
            fullText += parsed.text;
            options.onChunk(parsed.text);
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
            throw parseErr;
          }
        }
      }
    }

    return cleanTechnicalMediaJargon(fullText);
  }

  const response = await fetch('/api/gemini/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: options.signal,
  });

  if (!response.ok) {
    let errMsg = `Erreur serveur Gemini (${response.status})`;
    try {
      const errData = await response.json();
      if (errData?.error) errMsg = String(errData.error);
    } catch {}
    throw new Error(errMsg);
  }

  const data = (await response.json()) as { text?: string; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }

  return cleanTechnicalMediaJargon(data.text || '');
}
