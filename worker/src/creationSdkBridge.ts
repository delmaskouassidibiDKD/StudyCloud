/**
 * StudyCloud — Pont SDK Multimodal Rapide (« Noyau du Menu de Création »)
 *
 * Connecte directement les assistants métiers (MaintPro, Axio / StudyHR, etc.)
 * au moteur IA multimodal rapide du Menu de Création (`workshop-backend.../api/ai/chat`)
 * avec :
 * - Routage prioritaire vers le SDK multimodal rapide (Vision, PDF scannés/illustrés, Audio, Vidéo)
 * - Transcription audio / vidéo ultra-rapide via Cloudflare Whisper (`whisper-large-v3-turbo`)
 * - Appels Workers AI strictement bornés dans le temps (anti-blocage Gemma-4 / timeout garanti)
 * - Repli instantané Vision (`@cf/meta/llama-4-scout-17b-16e-instruct`) et Texte rapide (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`)
 * - Passe automatique de récupération d'actions structurées (```actions```) pour exécution rapide sur tous les menus
 */

export const DEFAULT_CREATION_SDK_URL = 'https://workshop-backend.delmaskouassidibi.workers.dev';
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
 * pour garantir qu'aucun modèle ne bloque jamais la requête pendant des minutes.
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

export function extractWorkersAiText(raw: any): string {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.trim();
  const direct =
    raw?.response ??
    raw?.choices?.[0]?.message?.content ??
    raw?.result?.choices?.[0]?.message?.content ??
    raw?.result?.response ??
    raw?.text ??
    '';
  if (typeof direct === 'string') return direct.trim();
  if (Array.isArray(direct)) {
    return direct
      .map((part: any) => (typeof part === 'string' ? part : String(part?.text || '')))
      .join('')
      .trim();
  }
  return '';
}

function isVisionRefusalText(text: string): boolean {
  if (!text) return false;
  return /\b(je ne peux pas voir|je n['’]ai pas acc[èe]s [àa] l['’]image|impossible de voir l['’]image|je ne vois pas l['’]image|aucune image n['’]a [ée]t[ée] fournie|cannot view images|cannot see the image|don['’]t have the ability to view images|no image was provided)\b/i.test(
    text
  );
}

function buildSingleImageMessages(messages: CreationSdkChatMessage[]): CreationSdkChatMessage[] {
  let keptOne = false;
  return messages.map((m) => {
    if (typeof m.content === 'string') return m;
    const parts = m.content.filter((part) => {
      if (part.type === 'text') return true;
      if (!keptOne) {
        keptOne = true;
        return true;
      }
      return false;
    });
    return { ...m, content: parts };
  });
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

  // 1. Whisper Large v3 Turbo (format base64 attendu par Cloudflare)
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

  // 2. Repli Whisper standard (format tableau d'octets)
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
 * Appelle le SDK Multimodal Rapide du Menu de Création (`workshop-backend.../api/ai/chat`).
 * Transmet la consigne système métier, l'historique, les images, pages PDF rendues,
 * keyframes vidéo, audio et documents texte en une seule requête bornée (timeout 20s).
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
  timeoutMs?: number;
}): Promise<CreationSdkCallResult> {
  const sdkUrl = resolveCreationSdkUrl(params.rawEnv);
  const visuals = Array.isArray(params.visualImages) ? params.visualImages.slice(0, 6) : [];
  const vFrames = Array.isArray(params.videoFrames) ? params.videoFrames.slice(0, 6) : [];
  const audios = Array.isArray(params.audioClips) ? params.audioClips.slice(0, 2) : [];

  const primaryVisual = visuals[0] || vFrames[0] || null;
  const documentImages = visuals.length > 0
    ? visuals.map((v, idx) => ({
        base64: v.base64,
        mimeType: v.mimeType || 'image/jpeg',
        name: v.name || `visual_${idx + 1}.jpg`,
      }))
    : undefined;
  const videoFramesPayload = vFrames.length > 0
    ? vFrames.map((f, idx) => ({
        base64: f.base64,
        mimeType: f.mimeType || 'image/jpeg',
        timestamp: typeof f.timestamp === 'number' ? f.timestamp : idx * 2,
      }))
    : undefined;

  const estPromptTokens = approxTokens(
    params.systemPrompt + '\n' + params.userPrompt + '\n' + (params.attachedFileContent || ''),
    visuals.length + vFrames.length
  );

  const payload: Record<string, any> = {
    system: params.systemPrompt,
    prompt: params.userPrompt,
    message: params.userPrompt,
    history: [
      { role: 'system', content: params.systemPrompt },
      ...params.history.slice(-8).map((h) => ({
        role: h.role,
        content: String(h.content || '').slice(0, 1800),
      })),
    ],
    userId: params.userId,
    conversationId: params.conversationId,
    model: params.preferredModel || 'agent-delmas',
    delmasMode: 'standard',
    engine: 'standard',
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
    const res = await fetch(`${sdkUrl}/api/ai/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(params.timeoutMs || 20_000),
    });
    if (!res.ok) {
      return {
        ok: false,
        text: '',
        promptTokens: estPromptTokens,
        completionTokens: 0,
        engineLabel: 'Creation SDK',
        modelId: 'creation-sdk',
        provider: 'creation-sdk',
        error: `SDK HTTP ${res.status}`,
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
        engineLabel: 'Creation SDK',
        modelId: 'creation-sdk',
        provider: 'creation-sdk',
        error: 'Réponse SDK vide.',
      };
    }
    // Rejeter les faux messages de refus "je ne peux pas voir l'image" si une image était bien jointe
    if (
      (visuals.length > 0 || vFrames.length > 0) &&
      /\b(je ne peux pas voir|je n'ai pas acc[èe]s [àa] l'image|impossible de voir l'image|cannot view images|don't have the ability to view images)\b/i.test(
        text
      )
    ) {
      return {
        ok: false,
        text: '',
        promptTokens: estPromptTokens,
        completionTokens: 0,
        engineLabel: 'Creation SDK',
        modelId: 'creation-sdk',
        provider: 'creation-sdk',
        error: 'Vision non prise en charge par la route SDK, bascule sur Vision rapide.',
      };
    }

    const pTok = Number(data?.usage?.prompt_tokens || data?.promptTokens || estPromptTokens);
    const cTok = Number(data?.usage?.completion_tokens || data?.completionTokens || Math.ceil(text.length / 4));
    return {
      ok: true,
      text,
      promptTokens: pTok,
      completionTokens: cTok,
      engineLabel: String(data?.model || 'Agent Delmas SDK Multimodal'),
      modelId: String(data?.model_id || 'creation-sdk-fast'),
      provider: 'creation-sdk',
    };
  } catch (err: any) {
    return {
      ok: false,
      text: '',
      promptTokens: estPromptTokens,
      completionTokens: 0,
      engineLabel: 'Creation SDK',
      modelId: 'creation-sdk',
      provider: 'creation-sdk',
      error: String(err?.message || 'Erreur réseau SDK.'),
    };
  }
}

/**
 * Exécute la chaîne multimodale ultra-rapide :
 * 1) Si un modèle externe payant/personnalisé (OpenRouter/Gemini/OpenAI/Anthropic...) est explicitement sélectionné avec sa clé -> appel direct borné (20s)
 * 2) Sinon (ou en repli) -> SDK Multimodal Rapide du Menu de Création (`workshop-backend/api/ai/chat`, timeout 18s)
 *    Note : lorsque des visuels (images / pages PDF scannées / frames vidéo) sont présents, on privilégie directement
 *    la Vision rapide native (`@cf/meta/llama-4-scout-17b-16e-instruct`) si le SDK échoue ou renvoie un refus vision.
 * 3) Repli natif Workers AI strictement borné : Llama 4 Scout Vision (18s) / Llama 3.3 70B FP8 Fast (15s) / Gemma 4 (16s).
 */
export async function invokeFastMultimodalPipeline(params: {
  rawEnv: any;
  authHeader?: string | null;
  userId: string;
  conversationId: string;
  assistantApp: 'maintpro' | 'axio';
  systemPrompt: string;
  userPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  llmMessages: CreationSdkChatMessage[];
  attachedFileContent?: string;
  attachedFileName?: string;
  visualImages?: CreationSdkVisualFrame[];
  videoFrames?: CreationSdkVisualFrame[];
  audioClips?: CreationSdkAudioClip[];
  hasExternalConfiguredModel: boolean;
  externalInvoke?: () => Promise<{ ok: boolean; text: string; promptTokens: number; completionTokens: number; error?: string }>;
  maxTokens?: number;
  temperature?: number;
}): Promise<CreationSdkCallResult> {
  const visuals = Array.isArray(params.visualImages) ? params.visualImages : [];
  const vFrames = Array.isArray(params.videoFrames) ? params.videoFrames : [];
  const hasVisuals = visuals.length > 0 || vFrames.length > 0;
  const maxTokens = params.maxTokens || 2800;
  const temperature = params.temperature ?? 0.22;
  const estPromptTokens = approxTokens(
    params.systemPrompt + '\n' + params.userPrompt,
    visuals.length + vFrames.length
  );

  // Étape 1 : Modèle externe explicitement configuré par l'administrateur (OpenRouter, Gemini, OpenAI, Anthropic...)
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
  }

  // Étape 2 : Moteur natif Cloudflare Workers AI (zéro blocage 1042 worker-to-worker, vision ultra-rapide ~0.5s-2s)
  const aiBinding = params.rawEnv?.AI;
  const cfChain = hasVisuals
    ? [
        { modelId: FAST_VISION_MODEL_ID, timeoutMs: 24_000, label: 'Agent Delmas Vision Rapide', maxTok: maxTokens, singleImgFallback: false },
        { modelId: BACKUP_VISION_MODEL_ID, timeoutMs: 20_000, label: 'Agent Delmas Vision', maxTok: maxTokens, singleImgFallback: true },
        { modelId: GEMMA_MULTIMODAL_MODEL_ID, timeoutMs: 22_000, label: 'Agent Delmas Multimodal', maxTok: Math.max(maxTokens, 4096), singleImgFallback: false },
      ]
    : [
        { modelId: FAST_TEXT_MODEL_ID, timeoutMs: 18_000, label: 'Agent Delmas Rapide 70B', maxTok: maxTokens, singleImgFallback: false },
        { modelId: FAST_VISION_MODEL_ID, timeoutMs: 18_000, label: 'Agent Delmas Rapide', maxTok: maxTokens, singleImgFallback: false },
        { modelId: GEMMA_MULTIMODAL_MODEL_ID, timeoutMs: 20_000, label: 'Agent Delmas', maxTok: Math.max(maxTokens, 4096), singleImgFallback: false },
      ];

  let lastError = '';
  for (const step of cfChain) {
    const messagesToSend = step.singleImgFallback
      ? buildSingleImageMessages(params.llmMessages)
      : params.llmMessages;
    const cfRes = await runWorkersAiBounded(
      aiBinding,
      step.modelId,
      {
        messages: messagesToSend,
        max_tokens: step.maxTok,
        temperature,
      },
      step.timeoutMs
    );
    if (cfRes.ok) {
      const text = extractWorkersAiText(cfRes.data);
      if (text && !(hasVisuals && isVisionRefusalText(text))) {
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
      lastError = 'Réponse vide ou refus vision.';
    } else if (cfRes.error) {
      lastError = cfRes.error;
    }
  }

  // Étape 3 : Repli SDK externe du Menu de Création uniquement si le binding Workers AI natif n'a rien renvoyé
  const sdkRes = await callCreationMenuSdkFast({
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
    timeoutMs: 16_000,
  });
  if (sdkRes.ok && sdkRes.text) {
    return sdkRes;
  }

  return {
    ok: false,
    text: '',
    promptTokens: estPromptTokens,
    completionTokens: 0,
    engineLabel: 'Fallback',
    modelId: FAST_TEXT_MODEL_ID,
    provider: 'cloudflare',
    error: lastError || sdkRes.error || 'Moteurs IA momentanément indisponibles.',
  };
}

const ACTION_INTENT_RE =
  /\b(ajoute[rz]?|ajouter|enregistre[rz]?|enregistrer|rempli[rs]?|remplir|ins[èe]re[rz]?|ins[ée]rer|cr[ée]e[rz]?|cr[ée]er|mets?|mettre|envoie[rz]?|envoyer|transf[èe]re[rz]?|transf[ée]rer|fais|faire|ex[ée]cute[rz]?|ex[ée]cuter|m[èe]ne[rz]?|mener|modifie[rz]?|modifier|importe[rz]?|importer|saisi[rs]?|saisir|tableau|tableaux|suivi|t[âa]che|t[âa]ches|intervention|interventions|pointe[rz]?|pointer|inscris?|inscrire|planifie[rz]?|planifier|coche[rz]?|cocher|valide[rz]?|synchronise[rz]?|supprime[rz]?|efface[rz]?|facture|devis|convoque[rz]?|annonce|employ[ée]s?|section|[ée]quipe|[ée]quipement|machine|stock|pi[èe]ce|cong[ée]|contrat|paie|salaire)\b/i;

/**
 * Détermine si une réponse IA devrait contenir un bloc ```actions``` exécutable
 * (par ex. après import d'une photo de tableau / document / audio / vidéo ou demande d'enregistrement).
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
 * Passe éclair de récupération d'actions structurées (```actions```) — 100% serveur, timeout 12s.
 * Permet d'extraire immédiatement le bloc JSON d'actions exécutables même si le modèle vision
 * a seulement restitué un tableau Markdown ou une analyse texte propre.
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

  return '';
}
