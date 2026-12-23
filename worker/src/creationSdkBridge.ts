/**
 * StudyCloud — Pont SDK Multimodal (« Noyau du Menu de Création »)
 *
 * Connecte directement les assistants métiers (MaintPro, Axio / StudyHR, etc.)
 * au moteur IA multimodal du Menu de Création (`workshop-backend` via Cloudflare Service Binding
 * `WORKSHOP_BACKEND`, zéro erreur 1042) ainsi qu'aux modèles externes configurés (OpenRouter / Gemini / etc.) :
 * - Routage prioritaire :
 *   1. Modèle externe explicitement sélectionné avec sa clé (ex. DKD / OpenRouter / Gemini / Anthropic / OpenAI)
 *   2. Service Binding `WORKSHOP_BACKEND` (`/api/ai/chat`) pour Vision / PDF / Audio / Vidéo et modèles hébergés
 *      (ex. Google Gemini 4 Neon via le même moteur que le Menu de Création)
 *   3. Repli propre Cloudflare Workers AI (Qwen 3.8 27B / Llama 4 Scout / Llama 3.3 70B FP8 Fast)
 * - Transcription audio / vidéo ultra-rapide via Cloudflare Whisper (`whisper-large-v3-turbo`)
 * - Passe automatique de récupération d'actions structurées (```actions```) pour exécution rapide sur tous les menus
 */

export const DEFAULT_CREATION_SDK_URL = 'https://workshop-backend.delmaskouassidibi.workers.dev';
export const DEFAULT_WORKSHOP_VISION_MODEL = 'google/gemini-4-neon';
export const QWEN_VISION_MODEL_ID = '@cf/qwen/qwen3.8-27b';
export const FAST_VISION_MODEL_ID = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const BACKUP_VISION_MODEL_ID = '@cf/meta/llama-3.2-11b-vision-instruct';
export const FAST_TEXT_MODEL_ID = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const GEMMA_MULTIMODAL_MODEL_ID = '@cf/google/gemma-4-26b-a4b-it';

export interface CreationSdkVisualFrame {
  base64: string;
  mimeType: string;
  name?: string;
  timestamp?: number;
}

export interface CreationSdkAudioClip {
  name: string;
  mimeType: string;
  dataUrl: string;
}

export interface CreationSdkChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

export interface CreationSdkCallResult {
  ok: boolean;
  text: string;
  promptTokens: number;
  completionTokens: number;
  engineLabel: string;
  modelId: string;
  provider: string;
  error?: string;
}

export function resolveCreationSdkUrl(rawEnv: any): string {
  const candidate = String(
    rawEnv?.AI_WORKER_URL ||
      rawEnv?.CREATION_AI_SDK_URL ||
      rawEnv?.DELMAS_AI_SDK_URL ||
      DEFAULT_CREATION_SDK_URL
  ).trim();
  if (!candidate) return DEFAULT_CREATION_SDK_URL;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
      return DEFAULT_CREATION_SDK_URL;
    }
    return candidate.replace(/\/+$/, '');
  } catch {
    return DEFAULT_CREATION_SDK_URL;
  }
}

/**
 * Encapsule un appel Cloudflare Workers AI avec un délai strict (Promise.race)
 * pour garantir qu'aucun modèle ne bloque jamais la requête.
 */
export async function runWorkersAiBounded(
  aiBinding: any,
  modelId: string,
  payload: Record<string, any>,
  timeoutMs = 18_000
): Promise<{ ok: boolean; data?: any; error?: string }> {
  if (!aiBinding || typeof aiBinding.run !== 'function') {
    return { ok: false, error: 'Binding Workers AI indisponible.' };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timeout Workers AI (${timeoutMs}ms)`)), timeoutMs);
    });
    const data = await Promise.race([aiBinding.run(modelId, payload), timeoutPromise]);
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || 'Erreur Workers AI.') };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function normalizeTextCandidate(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) {
    return val
      .map((part: any) => (typeof part === 'string' ? part : String(part?.text || part?.content || '')))
      .join('')
      .trim();
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, any>;
    const inner = obj.content ?? obj.text ?? obj.response ?? obj.answer ?? obj.description;
    if (typeof inner === 'string') return inner.trim();
  }
  return '';
}

export function extractWorkersAiText(raw: any): string {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.trim();
  const candidates = [
    raw?.choices?.[0]?.message?.content,
    raw?.result?.choices?.[0]?.message?.content,
    raw?.response,
    raw?.result?.response,
    raw?.answer,
    raw?.result?.answer,
    raw?.description,
    raw?.result?.description,
    raw?.output_text,
    raw?.text,
  ];
  for (const c of candidates) {
    const txt = normalizeTextCandidate(c);
    if (txt) return txt;
  }
  return '';
}

export function isVisionRefusalText(text: string): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (trimmed.length < 8) return true;
  return /\b(je ne peux pas voir|je n['’]ai pas acc[èe]s [àa] l['’]image|je n['’]ai pas pu lire l['’]image|je ne peux pas traiter ou analyser des images|je ne peux pas analyser d['’]images|impossible de voir l['’]image|je ne vois pas l['’]image|aucune image n['’]a [ée]t[ée] fournie|je suis d[ée]sol[ée],? mais je ne peux pas r[ée]pondre|indisponibilit[ée] temporaire du moteur|cannot view images|cannot see the image|unable to view the image|unable to read the image|don['’]t have the ability to view images|no image was provided|i['’]m sorry,? i can['’]t assist)\b/i.test(
    trimmed
  );
}

function normalizeImageDataUrl(raw: string, mimeType = 'image/jpeg'): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('data:image/')) return s;
  return `data:${mimeType || 'image/jpeg'};base64,${s}`;
}

function decodeImageDataUrlToBytes(dataUrl: string, maxBytes = 1_500_000): Uint8Array | null {
  if (typeof dataUrl !== 'string' || !dataUrl) return null;
  const commaIdx = dataUrl.indexOf(',');
  const b64 = (commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl).replace(/\s+/g, '');
  if (!b64 || b64.length > Math.ceil((maxBytes * 4) / 3) + 64) return null;
  try {
    const binary = atob(b64);
    if (binary.length === 0 || binary.length > maxBytes) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeAudioDataUrlToBytes(dataUrl: string, maxBytes = 4 * 1024 * 1024): Uint8Array | null {
  if (typeof dataUrl !== 'string' || !dataUrl) return null;
  const trimmed = dataUrl.trim();
  const commaIdx = trimmed.indexOf(',');
  const b64 = commaIdx >= 0 ? trimmed.slice(commaIdx + 1) : trimmed;
  if (!b64 || b64.length > Math.ceil((maxBytes * 4) / 3) + 64) return null;
  try {
    const binary = atob(b64.replace(/\s+/g, ''));
    if (binary.length === 0 || binary.length > maxBytes) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Transcription audio/vidéo ultra-rapide via Cloudflare Whisper (`whisper-large-v3-turbo` puis `whisper`).
 */
export async function transcribeAudioFast(
  rawEnv: any,
  audioDataUrl: string,
  langCode = 'fr'
): Promise<{ ok: boolean; text: string; error?: string }> {
  const aiBinding = rawEnv?.AI;
  if (!aiBinding || typeof aiBinding.run !== 'function') {
    return { ok: false, text: '', error: 'Moteur audio indisponible.' };
  }
  const bytes = decodeAudioDataUrlToBytes(audioDataUrl, 4 * 1024 * 1024);
  if (!bytes) {
    return { ok: false, text: '', error: 'Fichier audio invalide ou trop volumineux (max 4 Mo).' };
  }

  const commaIdx = audioDataUrl.indexOf(',');
  const base64Clean = (commaIdx >= 0 ? audioDataUrl.slice(commaIdx + 1) : audioDataUrl).replace(/\s+/g, '');
  const turboRes = await runWorkersAiBounded(
    aiBinding,
    '@cf/openai/whisper-large-v3-turbo',
    {
      audio: base64Clean,
      language: langCode.slice(0, 2) || 'fr',
      task: 'transcribe',
    },
    14_000
  );
  if (turboRes.ok) {
    const txt = String(turboRes.data?.text || turboRes.data?.result?.text || '').trim();
    if (txt) return { ok: true, text: txt };
  }

  const stdRes = await runWorkersAiBounded(
    aiBinding,
    '@cf/openai/whisper',
    { audio: Array.from(bytes) },
    12_000
  );
  if (stdRes.ok) {
    const txt = String(stdRes.data?.text || stdRes.data?.result?.text || '').trim();
    if (txt) return { ok: true, text: txt };
  }

  return { ok: false, text: '', error: turboRes.error || stdRes.error || 'Transcription audio vide.' };
}

function approxTokens(text: string, visualCount: number): number {
  return Math.max(40, Math.ceil(text.length / 4) + visualCount * 350);
}

/**
 * Appelle le moteur IA multimodal du Menu de Création (`workshop-backend/api/ai/chat`)
 * directement via le Cloudflare Service Binding `WORKSHOP_BACKEND` (RPC interne, zéro Error 1042),
 * avec repli HTTP uniquement si le Service Binding n'est pas configuré.
 */
export async function callCreationMenuSdkFast(params: {
  rawEnv: any;
  authHeader?: string | null;
  userId: string;
  conversationId: string;
  assistantApp: 'maintpro' | 'axio';
  systemPrompt: string;
  userPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachedFileContent?: string;
  attachedFileName?: string;
  visualImages?: CreationSdkVisualFrame[];
  videoFrames?: CreationSdkVisualFrame[];
  audioClips?: CreationSdkAudioClip[];
  preferredModel?: string;
  powerMode?: boolean;
  timeoutMs?: number;
}): Promise<CreationSdkCallResult> {
  const serviceBinding = params.rawEnv?.WORKSHOP_BACKEND;
  const hasServiceBinding = Boolean(serviceBinding && typeof serviceBinding.fetch === 'function');
  const sdkUrl = resolveCreationSdkUrl(params.rawEnv);
  const visuals = Array.isArray(params.visualImages) ? params.visualImages.slice(0, 6) : [];
  const vFrames = Array.isArray(params.videoFrames) ? params.videoFrames.slice(0, 6) : [];
  const audios = Array.isArray(params.audioClips) ? params.audioClips.slice(0, 2) : [];

  const normalizedVisuals = visuals
    .map((v, idx) => ({
      base64: normalizeImageDataUrl(v.base64, v.mimeType || 'image/jpeg'),
      mimeType: v.mimeType || 'image/jpeg',
      name: v.name || `visual_${idx + 1}.jpg`,
    }))
    .filter((v) => Boolean(v.base64));

  const normalizedVideoFrames = vFrames
    .map((f, idx) => ({
      base64: normalizeImageDataUrl(f.base64, f.mimeType || 'image/jpeg'),
      mimeType: f.mimeType || 'image/jpeg',
      timestamp: typeof f.timestamp === 'number' ? f.timestamp : idx * 2,
    }))
    .filter((f) => Boolean(f.base64));

  const primaryVisual = normalizedVisuals[0] || normalizedVideoFrames[0] || null;
  const documentImages = normalizedVisuals.length > 0 ? normalizedVisuals : undefined;
  const videoFramesPayload = normalizedVideoFrames.length > 0 ? normalizedVideoFrames : undefined;

  const estPromptTokens = approxTokens(
    params.systemPrompt + '\n' + params.userPrompt + '\n' + (params.attachedFileContent || ''),
    normalizedVisuals.length + normalizedVideoFrames.length
  );

  const requestedModel = String(params.preferredModel || '').trim();
  const isOpenRouterModel = Boolean(requestedModel && requestedModel.includes('/') && !requestedModel.startsWith('@cf/'));
  const usePowerMode = Boolean(params.powerMode || isOpenRouterModel);

  const payload: Record<string, any> = {
    system: params.systemPrompt,
    prompt: params.userPrompt,
    message: params.userPrompt,
    history: [
      { role: 'system', content: params.systemPrompt },
      ...params.history.slice(-16).map((h) => ({
        role: h.role,
        content: String(h.content || '').slice(0, 2400),
      })),
    ],
    userId: params.userId,
    conversationId: params.conversationId,
    conversation_id: params.conversationId,
    model: isOpenRouterModel ? requestedModel : usePowerMode ? DEFAULT_WORKSHOP_VISION_MODEL : requestedModel || 'agent-delmas',
    delmasMode: usePowerMode ? 'powerful' : 'standard',
    powerMode: usePowerMode,
    isPowerMode: usePowerMode,
    engine: usePowerMode ? 'openrouter' : 'standard',
    assistantApp: params.assistantApp,
    skipCreationRouting: true,
    ...(params.attachedFileContent ? { attachedFileContent: params.attachedFileContent.slice(0, 24_000) } : {}),
    ...(params.attachedFileName ? { attachedFileName: params.attachedFileName } : {}),
    ...(primaryVisual
      ? {
          imageBase64: primaryVisual.base64,
          mimeType: primaryVisual.mimeType || 'image/jpeg',
          mediaType: 'image',
        }
      : {}),
    ...(documentImages ? { documentImages } : {}),
    ...(videoFramesPayload ? { videoFrames: videoFramesPayload } : {}),
    ...(audios[0]
      ? {
          audioBase64: audios[0].dataUrl,
          audioMimeType: audios[0].mimeType || 'audio/mpeg',
        }
      : {}),
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-user-id': params.userId,
    'x-studycloud-source': params.assistantApp,
  };
  if (params.authHeader && /^Bearer\s+\S+/i.test(params.authHeader)) {
    headers['Authorization'] = params.authHeader;
  }

  try {
    const reqUrl = hasServiceBinding ? 'https://workshop-backend/api/ai/chat' : `${sdkUrl}/api/ai/chat`;
    const reqInit: RequestInit = {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(params.timeoutMs || 28_000),
    };
    const res: Response = hasServiceBinding
      ? await serviceBinding.fetch(reqUrl, reqInit)
      : await fetch(reqUrl, reqInit);

    if (!res.ok) {
      return {
        ok: false,
        text: '',
        promptTokens: estPromptTokens,
        completionTokens: 0,
        engineLabel: 'Workshop Backend',
        modelId: requestedModel || 'workshop-backend',
        provider: 'openrouter',
        error: `Workshop HTTP ${res.status}`,
      };
    }

    const data: any = await res.json().catch(() => null);
    const text = String(
      data?.response || data?.chat_response || data?.text || data?.answer || ''
    ).trim();
    if (!text || text.length < 4 || /^<!doctype html/i.test(text)) {
      return {
        ok: false,
        text: '',
        promptTokens: estPromptTokens,
        completionTokens: 0,
        engineLabel: 'Workshop Backend',
        modelId: requestedModel || 'workshop-backend',
        provider: 'openrouter',
        error: 'Réponse Workshop vide.',
      };
    }

    if ((normalizedVisuals.length > 0 || normalizedVideoFrames.length > 0) && isVisionRefusalText(text)) {
      return {
        ok: false,
        text: '',
        promptTokens: estPromptTokens,
        completionTokens: 0,
        engineLabel: 'Workshop Backend',
        modelId: requestedModel || 'workshop-backend',
        provider: 'openrouter',
        error: 'Refus de lecture visuelle par le moteur.',
      };
    }

    const pTok = Number(data?.usage?.prompt_tokens || data?.promptTokens || estPromptTokens);
    const cTok = Number(data?.usage?.completion_tokens || data?.completionTokens || Math.ceil(text.length / 4));
    const resolvedModelId = String(
      data?.openrouter_model || data?.model_id || (usePowerMode ? requestedModel || DEFAULT_WORKSHOP_VISION_MODEL : 'agent-delmas')
    );
    return {
      ok: true,
      text,
      promptTokens: pTok,
      completionTokens: cTok,
      engineLabel: String(data?.model || 'Agent Delmas Multimodal'),
      modelId: resolvedModelId,
      provider: usePowerMode ? 'openrouter' : 'cloudflare',
    };
  } catch (err: any) {
    return {
      ok: false,
      text: '',
      promptTokens: estPromptTokens,
      completionTokens: 0,
      engineLabel: 'Workshop Backend',
      modelId: requestedModel || 'workshop-backend',
      provider: 'openrouter',
      error: String(err?.message || 'Erreur appel Workshop Backend.'),
    };
  }
}

/**
 * Lance plusieurs promesses en parallèle et résout IMMÉDIATEMENT dès que la première
 * retourne une valeur non-nulle.
 */
async function raceFirstTruthy<T>(tasks: Array<Promise<T | null>>): Promise<T | null> {
  if (tasks.length === 0) return null;
  return new Promise<T | null>((resolve) => {
    let settled = false;
    let remaining = tasks.length;
    for (const p of tasks) {
      p.then((val) => {
        if (!settled && val) {
          settled = true;
          resolve(val);
          return;
        }
        remaining--;
        if (!settled && remaining === 0) {
          settled = true;
          resolve(null);
        }
      }).catch(() => {
        remaining--;
        if (!settled && remaining === 0) {
          settled = true;
          resolve(null);
        }
      });
    }
  });
}

/**
 * Repli Vision Workers AI (utilisé uniquement si le modèle externe ET le Service Binding
 * `WORKSHOP_BACKEND` sont indisponibles).
 */
async function extractVisualContentWorkersAiFallback(params: {
  aiBinding: any;
  frames: CreationSdkVisualFrame[];
  rawUserPrompt: string;
  assistantApp: 'maintpro' | 'axio';
}): Promise<{
  ok: boolean;
  text: string;
  modelId: string;
  label: string;
  promptTokens: number;
  completionTokens: number;
  error?: string;
}> {
  const { aiBinding, frames, rawUserPrompt, assistantApp } = params;
  const normalizedFrames = frames
    .slice(0, 4)
    .map((f, idx) => ({
      url: normalizeImageDataUrl(f.base64, f.mimeType || 'image/jpeg'),
      mimeType: f.mimeType || 'image/jpeg',
      name: f.name || `image_${idx + 1}.jpg`,
    }))
    .filter((f) => Boolean(f.url));

  if (normalizedFrames.length === 0) {
    return { ok: false, text: '', modelId: QWEN_VISION_MODEL_ID, label: 'Vision', promptTokens: 0, completionTokens: 0, error: 'Aucune image valide.' };
  }

  const domainHint =
    assistantApp === 'maintpro'
      ? 'dates, numéros, zones/machines (ZON./MAC.), problèmes, actions effectuées ou à faire, équipes/responsables, délais, statuts (OK/Fait/En cours), prix/montants FCFA, lieux/villes, références pièces ou devis/factures'
      : 'noms et prénoms, matricules, postes, sections/départements, téléphones, emails, horaires/pointages, dates de congés, contrats, salaires/primes, annonces ou tableaux RH';

  const cleanUserGoal = String(rawUserPrompt || '').trim().slice(0, 380);
  const ocrPrompt = [
    'Tu es un lecteur visuel et OCR strict de haute précision.',
    `Observe attentivement ${normalizedFrames.length > 1 ? `ces ${normalizedFrames.length} images` : 'cette image'} et transcris FIDÈLEMENT en français UNIQUEMENT ce qui est réellement visible :`,
    '1) Type de document ou scène visible.',
    `2) Transcription EXHAUSTIVE et EXACTE de tout le texte et de toutes les lignes/colonnes de tableaux visibles (en tableau Markdown propre si c’est un tableau), sans JAMAIS inventer ni deviner un mot illisible — indique [illisible] si un mot est vraiment flou (${domainHint}).`,
    cleanUserGoal ? `Demande de l’utilisateur à propos de cette image : « ${cleanUserGoal} ».` : '',
    'Ne refuse pas et n’invente aucune donnée absente de l’image.',
  ]
    .filter(Boolean)
    .join('\n');

  const multiImageUserContent: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [
    { type: 'text', text: ocrPrompt },
    ...normalizedFrames.map((f) => ({
      type: 'image_url' as const,
      image_url: { url: f.url },
    })),
  ];

  const estVisionPromptTokens = approxTokens(ocrPrompt, normalizedFrames.length);
  const errors: string[] = [];

  const tryVisionModel = async (opts: {
    modelId: string;
    label: string;
    payload: Record<string, any>;
    timeoutMs: number;
  }) => {
    const res = await runWorkersAiBounded(aiBinding, opts.modelId, opts.payload, opts.timeoutMs);
    if (!res.ok) {
      errors.push(`${opts.modelId}: ${res.error || 'err'}`);
      return null;
    }
    const text = extractWorkersAiText(res.data);
    if (!text || isVisionRefusalText(text)) {
      errors.push(`${opts.modelId}: empty_or_refusal`);
      return null;
    }
    return {
      ok: true,
      text,
      modelId: opts.modelId,
      label: opts.label,
      promptTokens: Number(res.data?.usage?.prompt_tokens || estVisionPromptTokens),
      completionTokens: Number(res.data?.usage?.completion_tokens || Math.ceil(text.length / 4)),
    };
  };

  // Course parallèle Qwen 3.8 27B (no-thinking) + Llama 4 Scout 17B
  const wave1Winner = await raceFirstTruthy([
    tryVisionModel({
      modelId: QWEN_VISION_MODEL_ID,
      label: 'Agent Delmas Vision HD',
      payload: {
        messages: [{ role: 'user', content: multiImageUserContent }],
        max_tokens: 1800,
        temperature: 0.1,
        chat_template_kwargs: { enable_thinking: false },
      },
      timeoutMs: 20_000,
    }),
    tryVisionModel({
      modelId: FAST_VISION_MODEL_ID,
      label: 'Agent Delmas Vision Rapide',
      payload: {
        messages: [{ role: 'user', content: multiImageUserContent }],
        max_tokens: 1800,
        temperature: 0.1,
      },
      timeoutMs: 20_000,
    }),
  ]);
  if (wave1Winner) return wave1Winner;

  // Ultime secours natif Gemma 4 26B multimodal
  const gemmaRes = await tryVisionModel({
    modelId: GEMMA_MULTIMODAL_MODEL_ID,
    label: 'Agent Delmas Vision',
    payload: {
      messages: [{ role: 'user', content: multiImageUserContent }],
      max_tokens: 1800,
      temperature: 0.1,
    },
    timeoutMs: 20_000,
  });
  if (gemmaRes) return gemmaRes;

  // Secours absolu binaire Llama 3.2 uniquement si tout le reste est indisponible
  const primaryBytes = decodeImageDataUrlToBytes(normalizedFrames[0].url);
  if (primaryBytes) {
    const llama32Bytes = await tryVisionModel({
      modelId: BACKUP_VISION_MODEL_ID,
      label: 'Agent Delmas Vision',
      payload: {
        prompt: ocrPrompt,
        image: Array.from(primaryBytes),
        max_tokens: 1400,
        temperature: 0.1,
      },
      timeoutMs: 16_000,
    });
    if (llama32Bytes) return llama32Bytes;
  }

  return {
    ok: false,
    text: '',
    modelId: QWEN_VISION_MODEL_ID,
    label: 'Vision',
    promptTokens: estVisionPromptTokens,
    completionTokens: 0,
    error: errors.join(' | ') || 'Lecture visuelle indisponible.',
  };
}

/**
 * Chaîne multimodale unifiée (zéro bricolage) :
 * 1) Modèle externe explicitement sélectionné avec sa clé (ex. DKD / OpenRouter / Gemini / OpenAI / Anthropic) -> appel direct multimodal
 * 2) Modèle hébergé sur `workshop-backend` OU présence de visuels (images / pages PDF scannées / frames vidéo) ->
 *    Service Binding `WORKSHOP_BACKEND` (`/api/ai/chat`) utilisant le même moteur Vision/Multimodal que le Menu de Création
 *    (Google Gemini 4 Neon / OpenRouter) avec zéro erreur 1042 !
 * 3) Repli propre Cloudflare Workers AI :
 *    - Avec visuels : OCR Qwen 3.8 27B / Llama 4 Scout -> raisonnement Llama 3.3 70B FP8 Fast
 *    - Sans visuels : Llama 3.3 70B FP8 Fast -> Llama 4 Scout -> Gemma 4 -> WORKSHOP_BACKEND
 */
export async function invokeFastMultimodalPipeline(params: {
  rawEnv: any;
  authHeader?: string | null;
  userId: string;
  conversationId: string;
  assistantApp: 'maintpro' | 'axio';
  systemPrompt: string;
  userPrompt: string;
  rawUserPrompt?: string;
  compactReferenceHint?: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  llmMessages: CreationSdkChatMessage[];
  attachedFileContent?: string;
  attachedFileName?: string;
  visualImages?: CreationSdkVisualFrame[];
  videoFrames?: CreationSdkVisualFrame[];
  audioClips?: CreationSdkAudioClip[];
  hasExternalConfiguredModel: boolean;
  workshopPreferredModel?: string;
  preferWorkshopBackend?: boolean;
  externalInvoke?: () => Promise<{ ok: boolean; text: string; promptTokens: number; completionTokens: number; error?: string }>;
  maxTokens?: number;
  temperature?: number;
}): Promise<CreationSdkCallResult> {
  const visuals = Array.isArray(params.visualImages) ? params.visualImages : [];
  const vFrames = Array.isArray(params.videoFrames) ? params.videoFrames : [];
  const allVisualFrames = [...visuals, ...vFrames];
  const hasVisuals = allVisualFrames.length > 0;
  const maxTokens = params.maxTokens || 3000;
  const temperature = params.temperature ?? 0.2;
  const estPromptTokens = approxTokens(
    params.systemPrompt + '\n' + params.userPrompt,
    allVisualFrames.length
  );

  let lastError = '';
  const hasWorkshopBinding = Boolean(
    params.rawEnv?.WORKSHOP_BACKEND && typeof params.rawEnv.WORKSHOP_BACKEND.fetch === 'function'
  );

  // Étape 1 : Modèle externe explicitement sélectionné avec sa clé directe (DKD / OpenRouter / Gemini / OpenAI / Anthropic...)
  if (params.hasExternalConfiguredModel && params.externalInvoke) {
    const ext = await params.externalInvoke();
    if (ext.ok && ext.text && !(hasVisuals && isVisionRefusalText(ext.text))) {
      return {
        ok: true,
        text: ext.text,
        promptTokens: ext.promptTokens,
        completionTokens: ext.completionTokens,
        engineLabel: 'Configured Provider',
        modelId: 'configured-external',
        provider: 'external',
      };
    }
    if (ext.error) lastError = ext.error;
  }

  // Étape 2 : Service Binding WORKSHOP_BACKEND (même moteur frontier que le Menu de Création — Gemini 4 Neon / OpenRouter)
  // Utilisé en priorité absolue pour :
  //  - tout modèle dont le secret est hébergé sur workshop-backend (ex. google/gemini-4-neon)
  //  - toute demande avec images / PDF scannés / frames vidéo (précision OCR manuscrite maximale)
  if (hasWorkshopBinding && (hasVisuals || params.preferWorkshopBackend)) {
    const preferredWorkshopModel =
      params.workshopPreferredModel || (hasVisuals ? DEFAULT_WORKSHOP_VISION_MODEL : undefined);

    const workshopPowerful = await callCreationMenuSdkFast({
      rawEnv: params.rawEnv,
      authHeader: params.authHeader,
      userId: params.userId,
      conversationId: params.conversationId,
      assistantApp: params.assistantApp,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      history: params.history,
      attachedFileContent: params.attachedFileContent,
      attachedFileName: params.attachedFileName,
      visualImages: visuals,
      videoFrames: vFrames,
      audioClips: params.audioClips,
      preferredModel: preferredWorkshopModel,
      powerMode: true,
      timeoutMs: 28_000,
    });
    if (workshopPowerful.ok && workshopPowerful.text) {
      return workshopPowerful;
    }
    if (workshopPowerful.error) lastError = workshopPowerful.error;

    // Si le mode OpenRouter puissant échoue temporairement sur workshop-backend, essayer son mode standard
    const workshopStandard = await callCreationMenuSdkFast({
      rawEnv: params.rawEnv,
      authHeader: params.authHeader,
      userId: params.userId,
      conversationId: params.conversationId,
      assistantApp: params.assistantApp,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      history: params.history,
      attachedFileContent: params.attachedFileContent,
      attachedFileName: params.attachedFileName,
      visualImages: visuals,
      videoFrames: vFrames,
      audioClips: params.audioClips,
      preferredModel: 'agent-delmas',
      powerMode: false,
      timeoutMs: 22_000,
    });
    if (workshopStandard.ok && workshopStandard.text) {
      return workshopStandard;
    }
    if (workshopStandard.error) lastError = workshopStandard.error;
  }

  const aiBinding = params.rawEnv?.AI;

  // Étape 3A : Repli visuel Workers AI (uniquement si Modèle externe + WORKSHOP_BACKEND n'ont pas répondu)
  if (hasVisuals) {
    const cleanGoal = String(params.rawUserPrompt || '').trim() || params.userPrompt.slice(0, 500);
    const vis = await extractVisualContentWorkersAiFallback({
      aiBinding,
      frames: allVisualFrames,
      rawUserPrompt: cleanGoal,
      assistantApp: params.assistantApp,
    });

    if (vis.ok && vis.text) {
      const namesList = allVisualFrames.map((f, i) => f.name || `image_${i + 1}.jpg`).join(', ');
      const step2UserParts: string[] = [
        `DEMANDE DE L’UTILISATEUR (PRIORITÉ ABSOLUE) :\n${cleanGoal}`,
        `<attached_image_visual_content files="${namesList}">\n${vis.text}\n</attached_image_visual_content>`,
      ];
      if (params.attachedFileContent) {
        step2UserParts.push(params.attachedFileContent.slice(0, 18_000));
      }
      step2UserParts.push(
        [
          'CONSIGNES STRICTES POUR TA RÉPONSE :',
          '- Le contenu réel de l’image jointe figure intégralement dans `<attached_image_visual_content>` ci-dessus.',
          '- Réponds DIRECTEMENT à partir de ce contenu visuel (ne dis JAMAIS que tu ne vois pas l’image et n’invente AUCUNE donnée absente de l’image).',
          '- Restitue clairement toutes les données extraites de l’image (en tableau Markdown propre si c’est un tableau ou une liste).',
          '- Si la demande de l’utilisateur implique d’enregistrer, ajouter, mettre, importer ou créer des éléments dans le tableau de suivi ou un autre menu, génère IMMÉDIATEMENT le bloc ` ```actions ` JSON complet avec TOUTES les lignes/éléments extraits.',
        ].join('\n')
      );
      if (params.compactReferenceHint) {
        step2UserParts.push(
          `[RÉFÉRENCE TECHNIQUE UNIQUEMENT POUR CIBLER LES NOMS EXISTANTS LORS D’UNE ACTION — NE PAS RÉSUMER CES DONNÉES À LA PLACE DE L’IMAGE]\n${params.compactReferenceHint.slice(0, 3800)}`
        );
      }

      const step2Messages: CreationSdkChatMessage[] = [
        { role: 'system', content: params.systemPrompt },
        ...params.history.slice(-14).map((h) => ({ role: h.role, content: String(h.content || '').slice(0, 2200) })),
        { role: 'user', content: step2UserParts.join('\n\n') },
      ];

      const reasoningChain = [
        { modelId: FAST_TEXT_MODEL_ID, timeoutMs: 18_000, label: 'Agent Delmas Vision + 70B' },
        { modelId: FAST_VISION_MODEL_ID, timeoutMs: 16_000, label: 'Agent Delmas Vision' },
      ];

      for (const rStep of reasoningChain) {
        const rRes = await runWorkersAiBounded(
          aiBinding,
          rStep.modelId,
          {
            messages: step2Messages,
            max_tokens: maxTokens,
            temperature,
          },
          rStep.timeoutMs
        );
        if (rRes.ok) {
          const finalTxt = extractWorkersAiText(rRes.data);
          if (finalTxt && !isVisionRefusalText(finalTxt)) {
            const pTok = vis.promptTokens + Number(rRes.data?.usage?.prompt_tokens || Math.ceil(step2UserParts.join('\n').length / 4));
            const cTok = vis.completionTokens + Number(rRes.data?.usage?.completion_tokens || Math.ceil(finalTxt.length / 4));
            return {
              ok: true,
              text: finalTxt,
              promptTokens: pTok,
              completionTokens: cTok,
              engineLabel: rStep.label,
              modelId: vis.modelId,
              provider: 'cloudflare',
            };
          }
        }
      }

      return {
        ok: true,
        text: vis.text,
        promptTokens: vis.promptTokens,
        completionTokens: vis.completionTokens,
        engineLabel: vis.label,
        modelId: vis.modelId,
        provider: 'cloudflare',
      };
    }

    lastError = vis.error || lastError || 'Extraction visuelle vide.';
  } else {
    // Étape 3B : Voie TEXTE rapide (zéro visuel)
    const cfTextChain = [
      { modelId: FAST_TEXT_MODEL_ID, timeoutMs: 18_000, label: 'Agent Delmas Rapide 70B', maxTok: maxTokens },
      { modelId: FAST_VISION_MODEL_ID, timeoutMs: 18_000, label: 'Agent Delmas Rapide', maxTok: maxTokens },
      { modelId: GEMMA_MULTIMODAL_MODEL_ID, timeoutMs: 20_000, label: 'Agent Delmas', maxTok: Math.max(maxTokens, 4096) },
    ];

    for (const step of cfTextChain) {
      const cfRes = await runWorkersAiBounded(
        aiBinding,
        step.modelId,
        {
          messages: params.llmMessages,
          max_tokens: step.maxTok,
          temperature,
        },
        step.timeoutMs
      );
      if (cfRes.ok) {
        const text = extractWorkersAiText(cfRes.data);
        if (text) {
          const pTok = Number(cfRes.data?.usage?.prompt_tokens || estPromptTokens);
          const cTok = Number(cfRes.data?.usage?.completion_tokens || Math.ceil(text.length / 4));
          return {
            ok: true,
            text,
            promptTokens: pTok,
            completionTokens: cTok,
            engineLabel: step.label,
            modelId: step.modelId,
            provider: 'cloudflare',
          };
        }
        lastError = 'Réponse texte vide.';
      } else if (cfRes.error) {
        lastError = cfRes.error;
      }
    }

    // Repli texte via WORKSHOP_BACKEND si Workers AI local échoue
    if (hasWorkshopBinding) {
      const sdkText = await callCreationMenuSdkFast({
        rawEnv: params.rawEnv,
        authHeader: params.authHeader,
        userId: params.userId,
        conversationId: params.conversationId,
        assistantApp: params.assistantApp,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        history: params.history,
        attachedFileContent: params.attachedFileContent,
        attachedFileName: params.attachedFileName,
        preferredModel: params.workshopPreferredModel || DEFAULT_WORKSHOP_VISION_MODEL,
        powerMode: true,
        timeoutMs: 22_000,
      });
      if (sdkText.ok && sdkText.text) {
        return sdkText;
      }
    }
  }

  return {
    ok: false,
    text: '',
    promptTokens: estPromptTokens,
    completionTokens: 0,
    engineLabel: 'Fallback',
    modelId: FAST_TEXT_MODEL_ID,
    provider: 'cloudflare',
    error: lastError || 'Moteurs IA momentanément indisponibles.',
  };
}

const ACTION_INTENT_RE =
  /\b(ajoute[rz]?|ajouter|enregistre[rz]?|enregistrer|rempli[rs]?|remplir|ins[èe]re[rz]?|ins[ée]rer|cr[ée]e[rz]?|cr[ée]er|mets?|mettre|envoie[rz]?|envoyer|transf[èe]re[rz]?|transf[ée]rer|fais|faire|ex[ée]cute[rz]?|ex[ée]cuter|m[èe]ne[rz]?|mener|modifie[rz]?|modifier|importe[rz]?|importer|saisi[rs]?|saisir|tableau|tableaux|suivi|t[âa]che|t[âa]ches|intervention|interventions|pointe[rz]?|pointer|inscris?|inscrire|planifie[rz]?|planifier|coche[rz]?|cocher|valide[rz]?|synchronise[rz]?|supprime[rz]?|efface[rz]?|facture|devis|convoque[rz]?|annonce|employ[ée]s?|section|[ée]quipe|[ée]quipement|machine|stock|pi[èe]ce|cong[ée]|contrat|paie|salaire)\b/i;

/**
 * Détermine si une réponse IA devrait contenir un bloc ```actions``` exécutable.
 */
export function shouldTriggerActionRecovery(params: {
  userPrompt: string;
  assistantAnswer: string;
  hasAttachments: boolean;
  existingActionsCount: number;
}): boolean {
  if (params.existingActionsCount > 0) return false;
  if (!params.assistantAnswer || params.assistantAnswer.length < 20) return false;

  const answerHasStructuredData =
    /\|[^|\n]+\|[^|\n]+\|/.test(params.assistantAnswer) ||
    /(?:^|\n)\s*(?:[-*•]|\d+\.)\s+\*{0,2}[^\n]{5,}/m.test(params.assistantAnswer);

  if (params.hasAttachments && (ACTION_INTENT_RE.test(params.userPrompt) || answerHasStructuredData)) {
    return true;
  }
  if (ACTION_INTENT_RE.test(params.userPrompt)) {
    return true;
  }
  return false;
}

/**
 * Passe éclair de récupération d'actions structurées (```actions```) — 100% serveur.
 */
export async function recoverStructuredActionsFast(params: {
  rawEnv: any;
  authHeader?: string | null;
  userId: string;
  conversationId: string;
  assistantApp: 'maintpro' | 'axio';
  userPrompt: string;
  assistantAnswer: string;
  allowedActionsSchema: string;
  compactEntitiesHint: string;
}): Promise<string> {
  const appSpecificRules =
    params.assistantApp === 'maintpro'
      ? [
          '- Si l’utilisateur demande d’envoyer, mettre, ajouter, remplir ou importer des données/tâches d’une image ou d’un fichier dans le **tableau de suivi** (ou si le contenu extrait est une liste/tableau d’interventions ou travaux), génère une action `ADD_WORKBOARD_ROWS` avec `sheetName: "Travaux Journaliers"` (ou le nom exact de la feuille mentionnée), `syncToMonth: true`, et toutes les lignes extraites (`DATE`, `ZON./MAC.`, `PROBLEME`, `ACTION`, `EQUIPE`, `DELAI`, `S`, et si présents `PRIX (FCFA)` / `costFcfa` et `LIEU / ZONE` / `location`).',
          '- Si l’utilisateur demande de créer un ordre de travail / tâche dans le planning ou une demande d’intervention, génère `CREATE_TASK` ou `CREATE_REQUEST` pour chaque élément extrait.',
          '- Si l’image/fichier est un devis ou une facture à enregistrer, génère `CREATE_BILLING_DOC`.',
        ]
      : [
          '- Si l’utilisateur demande d’ajouter/inscrire des personnes d’une image ou d’un fichier dans Axio, génère `CREATE_EMPLOYEE` (et `CREATE_SECTION` avant si de nouvelles sections sont mentionnées).',
          '- Si l’image/fichier contient des présences, congés, contrats, annonces ou salaires à enregistrer, génère les actions correspondantes (`RECORD_ATTENDANCE`, `CREATE_LEAVE_REQUEST`, `CREATE_CONTRACT`, `CREATE_ANNOUNCEMENT`, `SAVE_PAYROLL_VARIABLE`).',
        ];

  const recoverySystem = [
    `Tu es un extracteur d'actions JSON strict pour ${params.assistantApp === 'maintpro' ? 'StudyCloud Maintenance (MaintPro)' : 'Axio (Gestion Entreprise)'}.`,
    'Ta SEULE mission : convertir la demande utilisateur et les données déjà extraites de l’image/du fichier ci-dessous en un bloc ```actions contenant un tableau JSON valide d’actions exécutables.',
    'RÈGLES STRICTES :',
    '- Réponds UNIQUEMENT par un bloc ```actions ... ``` contenant un tableau JSON valide `[...]`. Aucun texte avant ni après.',
    '- N’invente JAMAIS de données absentes. Si l’utilisateur posait uniquement une question de lecture/description sans demander d’enregistrement ET qu’aucun tableau exploitable d’actions n’est demandé, renvoie ```actions\n[]\n```.',
    '- Conserve TOUTES les lignes/éléments extraits du document ou de l’image sans en omettre.',
    ...appSpecificRules,
    '- Schémas d’actions autorisés :',
    params.allowedActionsSchema,
  ].join('\n');

  const recoveryUser = [
    `Demande de l'utilisateur :\n${params.userPrompt.slice(0, 1500)}`,
    `Contenu et données extraits de l'image / du fichier :\n${params.assistantAnswer.slice(0, 8000)}`,
    params.compactEntitiesHint ? `Référence des noms existants (pour cibler la bonne feuille/section) :\n${params.compactEntitiesHint.slice(0, 2500)}` : '',
    'Génère maintenant UNIQUEMENT le bloc ```actions JSON complet.',
  ]
    .filter(Boolean)
    .join('\n\n');

  // 1. Workers AI FP8 Fast (ultra-rapide ~1.5s pour du JSON pur)
  const fastRes = await runWorkersAiBounded(
    params.rawEnv?.AI,
    FAST_TEXT_MODEL_ID,
    {
      messages: [
        { role: 'system', content: recoverySystem },
        { role: 'user', content: recoveryUser },
      ],
      max_tokens: 2400,
      temperature: 0.1,
    },
    12_000
  );
  if (fastRes.ok) {
    const txt = extractWorkersAiText(fastRes.data);
    if (txt && txt.includes('[')) return txt;
  }

  // 2. Repli Llama 4 Scout (rapide sur JSON)
  const scoutRes = await runWorkersAiBounded(
    params.rawEnv?.AI,
    FAST_VISION_MODEL_ID,
    {
      messages: [
        { role: 'system', content: recoverySystem },
        { role: 'user', content: recoveryUser },
      ],
      max_tokens: 2400,
      temperature: 0.1,
    },
    12_000
  );
  if (scoutRes.ok) {
    const txt = extractWorkersAiText(scoutRes.data);
    if (txt && txt.includes('[')) return txt;
  }

  // 3. Repli WORKSHOP_BACKEND Service Binding pour JSON complexe
  if (params.rawEnv?.WORKSHOP_BACKEND && typeof params.rawEnv.WORKSHOP_BACKEND.fetch === 'function') {
    const wsRes = await callCreationMenuSdkFast({
      rawEnv: params.rawEnv,
      authHeader: params.authHeader,
      userId: params.userId,
      conversationId: params.conversationId,
      assistantApp: params.assistantApp,
      systemPrompt: recoverySystem,
      userPrompt: recoveryUser,
      history: [],
      preferredModel: DEFAULT_WORKSHOP_VISION_MODEL,
      powerMode: true,
      timeoutMs: 14_000,
    });
    if (wsRes.ok && wsRes.text && wsRes.text.includes('[')) return wsRes.text;
  }

  return '';
}
