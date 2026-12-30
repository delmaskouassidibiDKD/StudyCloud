/**
 * StudyCloud — Architecture Edge IA & Fichiers 100 % Cloudflare Workers
 *
 * Zéro librairie Node.js (aucun fs, multer, pdf-parse, fluent-ffmpeg).
 * Pile 100 % Edge Open Source :
 *  1. Hono (`c.req.parseBody({ all: true })`) pour l'upload multipart/form-data
 *  2. Vercel AI SDK (`ai`) + `workers-ai-provider` + `@ai-sdk/openai-compatible` + `@ai-sdk/anthropic` + `@ai-sdk/google`
 *     -> branche TOUS les modèles configurés dans le tableau de bord admin sur un pipeline unifié !
 *  3. `env.AI.toMarkdown()` (avec secours Edge `unpdf`) pour extraire PDF / DOCX / XLSX / PPTX / CSV / TXT
 *  4. Images : validation magic bytes + conversion `Uint8Array` / Base64 pour les modèles Vision
 *  5. Audio : buffer direct -> `@cf/openai/whisper` (<= 10 Mo) ou URL signée Cloudflare R2 + Uppy (> 10 Mo)
 *  6. Vidéo : jamais traitée dans le Worker (rejet explicite si envoyée brute — extraction audio/frames côté client avec @ffmpeg/ffmpeg)
 */

import { Hono } from 'hono';
import { generateText, stepCountIs, streamText, type LanguageModel, type ModelMessage } from 'ai';
import { createWorkersAI } from 'workers-ai-provider';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { extractText as extractPdfTextEdge } from 'unpdf';
import { validateMaintAiProviderUrl } from './maintProSecurity';

export const EDGE_DIRECT_AUDIO_MAX_BYTES = 10 * 1024 * 1024; // 10 Mo -> au-delà : Uppy + R2 présigné
export const EDGE_R2_AUDIO_MAX_BYTES = 100 * 1024 * 1024; // 100 Mo max en streaming R2
export const EDGE_IMAGE_MAX_BYTES = 10 * 1024 * 1024; // 10 Mo max par image
export const EDGE_DOC_MAX_BYTES = 15 * 1024 * 1024; // 15 Mo max par document
export const EDGE_MAX_MARKDOWN_CHARS = 28_000;

export const EDGE_CF_AGENT_DELMAS_ID = '@cf/google/gemma-4-26b-a4b-it';
export const EDGE_CF_SCOUT_VISION_ID = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const EDGE_CF_FAST_TEXT_ID = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const EDGE_CF_WHISPER_ID = '@cf/openai/whisper';
export const EDGE_CF_WHISPER_TURBO_ID = '@cf/openai/whisper-large-v3-turbo';

const FORBIDDEN_EXT_RE =
  /\.(exe|bat|cmd|ps1|sh|bash|zsh|js|mjs|cjs|vbs|scr|msi|dll|php|py|rb|pl|html|htm|svg|xlsm|docm|pptm|jar|apk|hta)(\.|$)/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|avi|mkv|flv|wmv|3gp)$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|m4a|ogg|opus|aac|flac|webm)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;
const DOC_EXT_RE = /\.(pdf|docx|pptx|xlsx|xls|csv|txt|md|rtf|odt|ods|odp|json)$/i;

export interface DashboardAiModelSpec {
  id?: string;
  model_id: string;
  provider: string;
  name?: string;
  nickname?: string;
  supports_power_levels?: boolean;
  direct_file_mode?: boolean;
  paid_credits_only?: boolean;
  _apiUrl?: string;
  _apiToken?: string;
  _supportsVision?: boolean;
  _viaWorkshopBackend?: boolean;
}

export type EdgePowerLevel = 'standard' | 'puissant' | 'ultra';

export interface EdgeVisualInput {
  base64: string;
  mimeType?: string;
  name?: string;
  timestamp?: number;
}

export interface EdgeAudioInput {
  name: string;
  mimeType: string;
  dataUrl: string;
}

export interface EdgeIngestedItem {
  kind: 'image' | 'document' | 'audio';
  name: string;
  mimeType: string;
  sizeBytes: number;
  markdown?: string;
  transcript?: string;
  dataUrl?: string;
  extractor: string;
  pages?: number;
}

export interface EdgeGenerateResult {
  ok: boolean;
  text: string;
  promptTokens: number;
  completionTokens: number;
  engineLabel: string;
  modelId: string;
  provider: string;
  error?: string;
  toolCallCount?: number;
  extractedVisualDigest?: string;
  finishReason?: string;
  truncated?: boolean;
}

// ============================================================================
// 1. UTILITAIRES BINAIRES 100 % EDGE (Web Standards — zéro Buffer Node.js)
// ============================================================================

export function sanitizeEdgeFileName(raw: string, fallback = 'fichier'): string {
  const cleaned = String(raw || '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/\.\.+/g, '.')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (!bytes || bytes.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF .... WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function uint8ArrayToDataUrl(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${uint8ArrayToBase64(bytes)}`;
}

export function base64DataUrlToBytes(
  rawInput: string,
  defaultMime = 'image/jpeg'
): { bytes: Uint8Array; mimeType: string; dataUrl: string } | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  let mimeType = defaultMime;
  let b64 = trimmed;
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(trimmed);
  if (match) {
    mimeType = match[1].toLowerCase().trim();
    b64 = match[2];
  }
  const cleanB64 = b64.replace(/\s+/g, '');
  if (!cleanB64) return null;

  try {
    const bin = atob(cleanB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return {
      bytes,
      mimeType,
      dataUrl: `data:${mimeType};base64,${cleanB64}`,
    };
  } catch {
    return null;
  }
}

function approxTokens(text: string, visualCount = 0): number {
  return Math.max(40, Math.ceil((text || '').length / 4) + visualCount * 900);
}

function isVisionRefusalText(text: string): boolean {
  const norm = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!norm || norm.length > 900) return false;
  return (
    /je ne peux pas (voir|lire|visualiser|analyser|consulter|acceder a) (l'|cette |les )?(image|photo|capture|fichier|piece jointe)/.test(
      norm
    ) ||
    /je n'ai pas (acces|la capacite) (de voir|a l'image|aux images|visuelle)/.test(norm) ||
    /i cannot (see|view|read|access) (the |this )?(image|photo|attachment)/.test(norm) ||
    /as a text-based|en tant que modele textuel/.test(norm)
  );
}

export function isModelVisionCapable(model: DashboardAiModelSpec): boolean {
  if (model.direct_file_mode === true) return true;
  if (model.direct_file_mode === false) return false;
  if (model._supportsVision === true) return true;
  if (model._supportsVision === false) return false;
  const id = String(model.model_id || '').toLowerCase();
  const provider = String(model.provider || '').toLowerCase();
  if (provider === 'cloudflare' || id.startsWith('@cf/')) {
    return (
      id.includes('gemma-4') ||
      id.includes('llama-4') ||
      id.includes('llama-3.2-11b-vision') ||
      id.includes('qwen2.5-vl') ||
      id.includes('qwen3.8') ||
      id.includes('vision') ||
      id.includes('llava')
    );
  }
  if (provider === 'google' || provider === 'gemini') return true;
  if (provider === 'anthropic') return true;
  if (provider === 'openai') {
    return !/\b(o1-mini|text-embedding|whisper|tts-|gpt-3\.5)\b/i.test(id);
  }
  if (provider === 'xai') {
    return /vision|grok-2-vision|grok-3|grok-4/i.test(id);
  }
  if (provider === 'mistral') {
    return /pixtral|mistral-small-3|mistral-medium|mistral-large|magistral/i.test(id);
  }
  // OpenRouter, Groq, Together, Fireworks, DashScope, Moonshot, Z.ai, Custom OpenAI-compatible
  return /gemini|claude|gpt-4|gpt-5|\bo3\b|\bo4\b|grok-2-vision|grok-3|grok-4|qwen.*vl|qwen3\.5|qwen3\.8|llama-4|llama-3\.2.*vision|gemma-3|gemma-4|pixtral|mistral-small-3|mistral-medium|mistral-large|vision|muse-ember|sonar|kimi-vl|glm-4v|glm-4\.5v|glm-4\.6v|internvl|llava|nova-pro|nova-lite|omni|multimodal/i.test(
    id
  );
}

// ============================================================================
// 2. EXTRACTION DOCUMENTS EDGE : env.AI.toMarkdown() + secours unpdf
// ============================================================================

export async function extractDocumentToMarkdownEdge(
  aiBinding: any,
  fileName: string,
  mimeType: string,
  bytes: Uint8Array
): Promise<{ markdown: string; extractor: string; pages?: number }> {
  const safeName = sanitizeEdgeFileName(fileName, 'document');
  const lowerName = safeName.toLowerCase();
  const lowerMime = String(mimeType || '').toLowerCase();
  const isPdf = lowerName.endsWith('.pdf') || lowerMime.includes('pdf');
  const isPlainText =
    /\.(txt|md|csv|json)$/i.test(lowerName) ||
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json';

  // 1) Texte brut / CSV / Markdown : décodage UTF-8 direct ultra-rapide (< 1 ms)
  if (isPlainText) {
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    if (decoded) {
      return {
        markdown: decoded.slice(0, EDGE_MAX_MARKDOWN_CHARS),
        extractor: 'utf8-text',
      };
    }
  }

  // 2) Voie officielle Cloudflare Workers AI : env.AI.toMarkdown()
  if (aiBinding && typeof aiBinding.toMarkdown === 'function') {
    try {
      const blob = new Blob([bytes], { type: mimeType || 'application/octet-stream' });
      const rawResult = await aiBinding.toMarkdown([{ name: safeName, blob }]);
      const first = Array.isArray(rawResult) ? rawResult[0] : rawResult;
      const md = String(first?.data || first?.markdown || first?.text || '').trim();
      if (md && md.length >= 12 && first?.format !== 'error') {
        return {
          markdown: md.slice(0, EDGE_MAX_MARKDOWN_CHARS),
          extractor: 'workers-ai-toMarkdown',
        };
      }
    } catch {
      // Secours Edge ci-dessous
    }
  }

  // 3) Secours 100 % Edge pour PDF : `unpdf` (zéro Node.js fs / pdf-parse)
  if (isPdf) {
    try {
      const pdfRes = await extractPdfTextEdge(bytes, { mergePages: true });
      const text = Array.isArray(pdfRes?.text)
        ? pdfRes.text.join('\n\n').trim()
        : String(pdfRes?.text || '').trim();
      if (text) {
        return {
          markdown: text.slice(0, EDGE_MAX_MARKDOWN_CHARS),
          extractor: 'unpdf',
          pages: typeof pdfRes?.totalPages === 'number' ? pdfRes.totalPages : undefined,
        };
      }
    } catch {
      // PDF probablement scanné (image uniquement) — le client peut aussi envoyer des pages en image Vision
    }
  }

  return {
    markdown: '',
    extractor: 'none',
  };
}

// ============================================================================
// 3. TRANSCRIPTION AUDIO EDGE : @cf/openai/whisper (Buffer direct ou R2)
// ============================================================================

export async function transcribeAudioBufferEdge(
  aiBinding: any,
  bytes: Uint8Array,
  language = 'fr'
): Promise<{ ok: boolean; transcript: string; extractor: string; error?: string }> {
  if (!aiBinding || typeof aiBinding.run !== 'function') {
    return { ok: false, transcript: '', extractor: 'none', error: 'Binding Workers AI indisponible.' };
  }
  if (!bytes || bytes.byteLength < 64) {
    return { ok: false, transcript: '', extractor: 'none', error: 'Fichier audio vide.' };
  }

  // 1) Modèle standard @cf/openai/whisper avec buffer Uint8Array -> Array<number>
  try {
    const res = await aiBinding.run(EDGE_CF_WHISPER_ID, {
      audio: Array.from(bytes),
    });
    const text = String(res?.text || res?.response || '').trim();
    if (text) {
      return { ok: true, transcript: text, extractor: EDGE_CF_WHISPER_ID };
    }
  } catch {
    // Certains conteneurs audio (m4a/webm/ogg) sont mieux décodés par whisper-large-v3-turbo en base64
  }

  // 2) Secours Edge : @cf/openai/whisper-large-v3-turbo (Base64 + langue)
  try {
    const b64 = uint8ArrayToBase64(bytes);
    const res = await aiBinding.run(EDGE_CF_WHISPER_TURBO_ID, {
      audio: b64,
      task: 'transcribe',
      language: String(language || 'fr').slice(0, 5),
    });
    const text = String(res?.text || res?.response || '').trim();
    if (text) {
      return { ok: true, transcript: text, extractor: EDGE_CF_WHISPER_TURBO_ID };
    }
  } catch (e: any) {
    return {
      ok: false,
      transcript: '',
      extractor: EDGE_CF_WHISPER_ID,
      error: String(e?.message || 'Échec de transcription audio Whisper.'),
    };
  }

  return { ok: false, transcript: '', extractor: EDGE_CF_WHISPER_ID, error: 'Aucune parole détectée.' };
}

export async function transcribeAudioDataUrlEdge(
  aiBinding: any,
  dataUrl: string,
  language = 'fr'
): Promise<{ ok: boolean; text: string }> {
  const parsed = base64DataUrlToBytes(dataUrl, 'audio/mpeg');
  if (!parsed || parsed.bytes.byteLength > EDGE_DIRECT_AUDIO_MAX_BYTES) {
    return { ok: false, text: '' };
  }
  const tr = await transcribeAudioBufferEdge(aiBinding, parsed.bytes, language);
  return { ok: tr.ok, text: tr.transcript };
}

// ============================================================================
// 4. SIGNATURES HMAC-SHA256 POUR URL PRÉSIGNÉE CLOUDFLARE R2 (UPPY > 10 Mo)
// ============================================================================

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  return uint8ArrayToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecodeToBytes(b64u: string): Uint8Array | null {
  try {
    const pad = b64u.length % 4 === 0 ? '' : '='.repeat(4 - (b64u.length % 4));
    const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function getR2SignKey(rawEnv: any): Promise<CryptoKey> {
  const secret = String(
    rawEnv?.JWT_SECRET ||
      rawEnv?.MEDIA_SIGNING_SECRET ||
      rawEnv?.ADMIN_SECRET ||
      'studycloud-edge-r2-presign-secret-v1'
  );
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

interface PresignPayload {
  uid: string;
  key: string;
  mime: string;
  name: string;
  maxBytes: number;
  exp: number;
}

async function createR2PresignToken(rawEnv: any, payload: PresignPayload): Promise<string> {
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const key = await getR2SignKey(rawEnv);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

async function verifyR2PresignToken(rawEnv: any, token: string): Promise<PresignPayload | null> {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const sigBytes = base64UrlDecodeToBytes(sigB64);
  if (!sigBytes) return null;
  const key = await getR2SignKey(rawEnv);
  const ok = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payloadB64));
  if (!ok) return null;
  const payloadBytes = base64UrlDecodeToBytes(payloadB64);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as PresignPayload;
    if (!parsed?.uid || !parsed?.key || !parsed?.exp || Date.now() > parsed.exp) return null;
    if (!parsed.key.startsWith(`ai-uploads/${parsed.uid}/`)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function resolveAudioR2Bucket(rawEnv: any): any {
  return (
    rawEnv?.BUCKET_AUDIO ||
    rawEnv?.MON_R2_AUDIO ||
    rawEnv?.BUCKET ||
    rawEnv?.MON_R2_STUDYCLOUD ||
    null
  );
}

// ============================================================================
// 5. ROUTEUR HONO EDGE (/api/edge-ai/*) — c.req.parseBody() + R2 Uppy
// ============================================================================

export interface EdgeAiRouteAuthContext {
  rawEnv: any;
  origin: string;
  corsHeaders: Record<string, string>;
  getAuthUser: (request: Request) => Promise<{ userId?: string; email?: string; role?: string } | null>;
}

export async function handleEdgeAiRoutes(
  request: Request,
  path: string,
  ctx: EdgeAiRouteAuthContext
): Promise<Response | null> {
  if (!path.startsWith('/api/edge-ai/')) return null;

  const app = new Hono();

  // CORS Edge propre pour toutes les routes /api/edge-ai/*
  app.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: ctx.corsHeaders });
    }
    await next();
    for (const [k, v] of Object.entries(ctx.corsHeaders)) {
      c.res.headers.set(k, v);
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/edge-ai/ingest — Upload multipart/form-data via Hono parseBody()
  // --------------------------------------------------------------------------
  app.post('/api/edge-ai/ingest', async (c) => {
    const auth = await ctx.getAuthUser(c.req.raw);
    if (!auth?.userId) {
      return c.json({ ok: false, error: 'Authentification requise.' }, 401);
    }

    let body: Record<string, any>;
    try {
      body = await c.req.parseBody({ all: true });
    } catch {
      return c.json({ ok: false, error: 'Corps multipart/form-data invalide.' }, 400);
    }

    const language = String(body.language || 'fr').slice(0, 8);
    const rawFiles: File[] = [];
    const collectFile = (val: unknown) => {
      if (!val) return;
      if (Array.isArray(val)) {
        for (const v of val) collectFile(v);
      } else if (typeof val === 'object' && typeof (val as File).arrayBuffer === 'function') {
        rawFiles.push(val as File);
      }
    };
    collectFile(body.file);
    collectFile(body.files);
    collectFile(body['files[]']);

    if (rawFiles.length === 0) {
      return c.json({ ok: false, error: 'Aucun fichier reçu dans le formulaire multipart.' }, 400);
    }
    if (rawFiles.length > 6) {
      return c.json({ ok: false, error: 'Maximum 6 fichiers par envoi.' }, 400);
    }

    const items: EdgeIngestedItem[] = [];

    for (const file of rawFiles) {
      const safeName = sanitizeEdgeFileName(file.name || 'fichier');
      const mimeType = String(file.type || 'application/octet-stream').toLowerCase();
      const sizeBytes = Number(file.size || 0);

      if (sizeBytes <= 0) {
        return c.json({ ok: false, error: `Le fichier « ${safeName} » est vide.` }, 400);
      }
      if (FORBIDDEN_EXT_RE.test(safeName)) {
        return c.json(
          { ok: false, error: `Format interdit par sécurité (« ${safeName} »).` },
          400
        );
      }

      // Règle 6 : JAMAIS de traitement vidéo dans le Worker
      if (mimeType.startsWith('video/') || (VIDEO_EXT_RE.test(safeName) && !mimeType.startsWith('audio/'))) {
        return c.json(
          {
            ok: false,
            code: 'VIDEO_MUST_BE_CLIENT_EXTRACTED',
            error:
              'Les vidéos ne sont jamais traitées dans le Worker. Extrayez l’audio ou les images clés côté navigateur avec @ffmpeg/ffmpeg avant l’envoi.',
          },
          400
        );
      }

      // Règle 5 : Audio > 10 Mo -> rediriger vers URL présignée R2 + Uppy
      const isAudio = mimeType.startsWith('audio/') || AUDIO_EXT_RE.test(safeName);
      if (isAudio) {
        if (sizeBytes > EDGE_DIRECT_AUDIO_MAX_BYTES) {
          return c.json(
            {
              ok: false,
              code: 'AUDIO_REQUIRES_R2_PRESIGN',
              requiresR2Presign: true,
              presignEndpoint: '/api/edge-ai/r2/presign',
              maxDirectBytes: EDGE_DIRECT_AUDIO_MAX_BYTES,
              error: `Le fichier audio « ${safeName} » dépasse 10 Mo. Utilisez l’upload direct Cloudflare R2 (Uppy).`,
            },
            413
          );
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const tr = await transcribeAudioBufferEdge(ctx.rawEnv?.AI, bytes, language);
        if (!tr.ok || !tr.transcript) {
          return c.json(
            {
              ok: false,
              error: tr.error || `Impossible de transcrire l’audio « ${safeName} ».`,
            },
            422
          );
        }
        items.push({
          kind: 'audio',
          name: safeName,
          mimeType: mimeType || 'audio/mpeg',
          sizeBytes,
          transcript: tr.transcript,
          extractor: tr.extractor,
        });
        continue;
      }

      // Règle 4 : Images -> validation magic bytes + Uint8Array / Base64 pour Vision
      const isImage = mimeType.startsWith('image/') || IMAGE_EXT_RE.test(safeName);
      if (isImage) {
        if (sizeBytes > EDGE_IMAGE_MAX_BYTES) {
          return c.json(
            { ok: false, error: `L’image « ${safeName} » dépasse la limite de 10 Mo.` },
            413
          );
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const detectedMime = detectImageMimeFromBytes(bytes);
        if (!detectedMime) {
          return c.json(
            { ok: false, error: `L’image « ${safeName} » n’est pas un fichier PNG, JPEG ou WebP valide.` },
            400
          );
        }
        items.push({
          kind: 'image',
          name: safeName,
          mimeType: detectedMime,
          sizeBytes: bytes.byteLength,
          dataUrl: uint8ArrayToDataUrl(bytes, detectedMime),
          extractor: 'uint8array-vision',
        });
        continue;
      }

      // Règle 3 : PDF & Documents -> env.AI.toMarkdown() avec secours Edge unpdf
      if (DOC_EXT_RE.test(safeName) || mimeType.includes('pdf') || mimeType.startsWith('text/')) {
        if (sizeBytes > EDGE_DOC_MAX_BYTES) {
          return c.json(
            { ok: false, error: `Le document « ${safeName} » dépasse la limite de 15 Mo.` },
            413
          );
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const doc = await extractDocumentToMarkdownEdge(ctx.rawEnv?.AI, safeName, mimeType, bytes);
        items.push({
          kind: 'document',
          name: safeName,
          mimeType: mimeType || 'application/octet-stream',
          sizeBytes,
          markdown: doc.markdown,
          extractor: doc.extractor,
          pages: doc.pages,
        });
        continue;
      }

      return c.json(
        {
          ok: false,
          error: `Type de fichier non pris en charge (« ${safeName} »).`,
        },
        400
      );
    }

    return c.json({ ok: true, items }, 200);
  });

  // --------------------------------------------------------------------------
  // POST /api/edge-ai/r2/presign — URL présignée Cloudflare R2 pour Uppy (> 10 Mo)
  // --------------------------------------------------------------------------
  app.post('/api/edge-ai/r2/presign', async (c) => {
    const auth = await ctx.getAuthUser(c.req.raw);
    if (!auth?.userId) {
      return c.json({ ok: false, error: 'Authentification requise.' }, 401);
    }
    const bucket = resolveAudioR2Bucket(ctx.rawEnv);
    if (!bucket) {
      return c.json({ ok: false, error: 'Stockage Cloudflare R2 indisponible.' }, 503);
    }

    const body: any = await c.req.json().catch(() => ({}));
    const safeName = sanitizeEdgeFileName(body.fileName || body.name || 'audio.mp3', 'audio.mp3');
    const mimeType = String(body.mimeType || body.contentType || 'audio/mpeg').toLowerCase();
    const sizeBytes = Number(body.sizeBytes || 0);

    if (FORBIDDEN_EXT_RE.test(safeName) || VIDEO_EXT_RE.test(safeName)) {
      return c.json({ ok: false, error: 'Seuls les fichiers audio sont autorisés sur cet upload R2.' }, 400);
    }
    if (!mimeType.startsWith('audio/') && !AUDIO_EXT_RE.test(safeName)) {
      return c.json({ ok: false, error: 'Format audio requis.' }, 400);
    }
    if (sizeBytes <= 0 || sizeBytes > EDGE_R2_AUDIO_MAX_BYTES) {
      return c.json(
        { ok: false, error: 'Taille audio invalide (maximum 100 Mo via R2).' },
        413
      );
    }

    const userId = String(auth.userId);
    const uploadId = `aud_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const r2Key = `ai-uploads/${userId}/${uploadId}/${safeName}`;
    const expiresAt = Date.now() + 15 * 60 * 1000;
    const token = await createR2PresignToken(ctx.rawEnv, {
      uid: userId,
      key: r2Key,
      mime: mimeType || 'audio/mpeg',
      name: safeName,
      maxBytes: Math.min(EDGE_R2_AUDIO_MAX_BYTES, Math.max(sizeBytes + 65_536, EDGE_DIRECT_AUDIO_MAX_BYTES)),
      exp: expiresAt,
    });

    const reqUrl = new URL(c.req.url);
    const uploadUrl = `${reqUrl.origin}/api/edge-ai/r2/upload/${encodeURIComponent(token)}`;

    return c.json(
      {
        ok: true,
        uploadUrl,
        method: 'PUT',
        r2Key,
        fileName: safeName,
        mimeType: mimeType || 'audio/mpeg',
        expiresAt,
      },
      200
    );
  });

  // --------------------------------------------------------------------------
  // PUT /api/edge-ai/r2/upload/:token — Cible Uppy XHRUpload vers Cloudflare R2
  // --------------------------------------------------------------------------
  app.put('/api/edge-ai/r2/upload/:token', async (c) => {
    const token = c.req.param('token');
    const verified = await verifyR2PresignToken(ctx.rawEnv, token);
    if (!verified) {
      return c.json({ ok: false, error: 'Lien d’upload R2 invalide ou expiré.' }, 403);
    }
    const bucket = resolveAudioR2Bucket(ctx.rawEnv);
    if (!bucket) {
      return c.json({ ok: false, error: 'Stockage R2 indisponible.' }, 503);
    }

    const contentLength = Number(c.req.header('content-length') || 0);
    if (contentLength > verified.maxBytes) {
      return c.json({ ok: false, error: 'Fichier trop volumineux pour ce lien présigné.' }, 413);
    }

    const stream = c.req.raw.body;
    if (!stream) {
      return c.json({ ok: false, error: 'Corps de fichier manquant.' }, 400);
    }

    const putObj = await bucket.put(verified.key, stream, {
      httpMetadata: {
        contentType: verified.mime,
      },
      customMetadata: {
        userId: verified.uid,
        originalName: verified.name,
        uploadedAt: String(Date.now()),
      },
    });

    return c.json(
      {
        ok: true,
        r2Key: verified.key,
        name: verified.name,
        mimeType: verified.mime,
        sizeBytes: Number(putObj?.size || contentLength || 0),
      },
      200
    );
  });

  // --------------------------------------------------------------------------
  // POST /api/edge-ai/r2/transcribe — Transcrit l'audio stocké en R2 via Whisper
  // --------------------------------------------------------------------------
  app.post('/api/edge-ai/r2/transcribe', async (c) => {
    const auth = await ctx.getAuthUser(c.req.raw);
    if (!auth?.userId) {
      return c.json({ ok: false, error: 'Authentification requise.' }, 401);
    }
    const userId = String(auth.userId);
    const bucket = resolveAudioR2Bucket(ctx.rawEnv);
    if (!bucket) {
      return c.json({ ok: false, error: 'Stockage R2 indisponible.' }, 503);
    }

    const body: any = await c.req.json().catch(() => ({}));
    const r2Key = String(body.r2Key || '').trim();
    const language = String(body.language || 'fr').slice(0, 8);
    if (!r2Key || !r2Key.startsWith(`ai-uploads/${userId}/`)) {
      return c.json({ ok: false, error: 'Accès R2 refusé : clé non autorisée.' }, 403);
    }

    const obj = await bucket.get(r2Key);
    if (!obj) {
      return c.json({ ok: false, error: 'Fichier audio introuvable dans R2.' }, 404);
    }

    const buf = new Uint8Array(await obj.arrayBuffer());
    const chunkSize = 6 * 1024 * 1024; // 6 Mo par segment Whisper Edge
    const transcripts: string[] = [];

    try {
      if (buf.byteLength <= chunkSize) {
        const tr = await transcribeAudioBufferEdge(ctx.rawEnv?.AI, buf, language);
        if (tr.ok && tr.transcript) transcripts.push(tr.transcript);
      } else {
        const maxChunks = Math.min(8, Math.ceil(buf.byteLength / chunkSize));
        for (let i = 0; i < maxChunks; i++) {
          const slice = buf.subarray(i * chunkSize, Math.min(buf.byteLength, (i + 1) * chunkSize));
          if (slice.byteLength < 512) break;
          const tr = await transcribeAudioBufferEdge(ctx.rawEnv?.AI, slice, language);
          if (tr.ok && tr.transcript) transcripts.push(tr.transcript);
        }
      }
    } finally {
      // Nettoyage automatique du fichier temporaire R2 après transcription
      bucket.delete(r2Key).catch(() => {});
    }

    const fullTranscript = transcripts.join(' ').trim();
    if (!fullTranscript) {
      return c.json(
        { ok: false, error: 'Impossible de transcrire ce fichier audio depuis R2.' },
        422
      );
    }

    return c.json(
      {
        ok: true,
        transcript: fullTranscript,
        name: String(obj.customMetadata?.originalName || r2Key.split('/').pop() || 'audio'),
        sizeBytes: buf.byteLength,
        extractor: EDGE_CF_WHISPER_ID,
      },
      200
    );
  });

  return app.fetch(request, ctx.rawEnv);
}

// ============================================================================
// 6. FABRIQUE UNIFIÉE VERCEL AI SDK POUR TOUS LES MODÈLES DU TABLEAU DE BORD
// ============================================================================

function resolveOpenAiCompatibleBaseUrl(model: DashboardAiModelSpec): string {
  const custom = String(model._apiUrl || '').trim();
  if (custom) {
    const validated = validateMaintAiProviderUrl(custom);
    if (!validated) return '';
    return validated
      .replace(/\/chat\/completions\/?$/i, '')
      .replace(/\/responses\/?$/i, '')
      .replace(/\/+$/, '');
  }
  const p = String(model.provider || '').toLowerCase();
  if (p === 'openrouter') return 'https://openrouter.ai/api/v1';
  if (p === 'openai') return 'https://api.openai.com/v1';
  if (p === 'deepseek') return 'https://api.deepseek.com/v1';
  if (p === 'groq') return 'https://api.groq.com/openai/v1';
  if (p === 'mistral') return 'https://api.mistral.ai/v1';
  if (p === 'xai') return 'https://api.x.ai/v1';
  if (p === 'together') return 'https://api.together.xyz/v1';
  if (p === 'fireworks') return 'https://api.fireworks.ai/inference/v1';
  if (p === 'perplexity') return 'https://api.perplexity.ai';
  if (p === 'dashscope' || p === 'qwen') return 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
  if (p === 'moonshot' || p === 'kimi') return 'https://api.moonshot.ai/v1';
  if (p === 'zai' || p === 'zhipu') return 'https://api.z.ai/api/paas/v4';
  if (p === 'cerebras') return 'https://api.cerebras.ai/v1';
  if (p === 'sambanova') return 'https://api.sambanova.ai/v1';
  if (p === 'huggingface') return 'https://router.huggingface.co/v1';
  return 'https://openrouter.ai/api/v1';
}

/**
 * Corrige le bug de `workers-ai-provider@4.0.1` en streaming :
 * certains modèles Workers AI (GLM 4.7 Flash, Gemma 4, etc.) renvoient dans le MÊME chunk SSE
 * à la fois `response` ET `choices[0].delta.content`, ce qui doublait chaque mot et cassait le JSON.
 * Ce wrapper 100 % Edge (`TransformStream`) supprime `response` dès que `choices[0].delta` est présent.
 */
function createDeduplicatedWorkersAiBinding(rawBinding: any): any {
  if (!rawBinding || typeof rawBinding.run !== 'function') return rawBinding;
  const encoder = new TextEncoder();

  const dedupeSseStream = (source: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> => {
    const decoder = new TextDecoder();
    let buffer = '';

    const sanitizeSseLine = (rawLine: string): string => {
      const trimmed = rawLine.trim();
      if (!trimmed.startsWith('data:')) return rawLine;
      const payloadStr = trimmed.slice(5).trim();
      if (!payloadStr || payloadStr === '[DONE]') return rawLine;
      try {
        const obj = JSON.parse(payloadStr);
        if (
          obj &&
          typeof obj === 'object' &&
          Array.isArray(obj.choices) &&
          obj.choices[0]?.delta &&
          'response' in obj
        ) {
          delete obj.response;
          return `data: ${JSON.stringify(obj)}`;
        }
      } catch {
        // Ligne SSE partielle ou non JSON : retransmise telle quelle
      }
      return rawLine;
    };

    return source.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            controller.enqueue(encoder.encode(`${sanitizeSseLine(line)}\n`));
          }
        },
        flush(controller) {
          const rest = buffer + decoder.decode();
          if (rest) {
            controller.enqueue(encoder.encode(sanitizeSseLine(rest)));
          }
        },
      })
    );
  };

  return {
    run: async (model: string, inputs: any, options?: any) => {
      const res = await rawBinding.run(model, inputs, options);
      if (inputs?.stream === true && res && typeof (res as ReadableStream).pipeThrough === 'function') {
        return dedupeSseStream(res as ReadableStream<Uint8Array>);
      }
      return res;
    },
    toMarkdown:
      typeof rawBinding.toMarkdown === 'function'
        ? (...args: any[]) => rawBinding.toMarkdown(...args)
        : undefined,
  };
}

export function createDashboardLanguageModel(
  model: DashboardAiModelSpec,
  rawEnv: any,
  powerLevel?: EdgePowerLevel
): LanguageModel | null {
  const provider = String(model.provider || 'cloudflare').toLowerCase();
  const modelId = String(model.model_id || '').trim();
  if (!modelId) return null;

  // 1. Cloudflare Workers AI via `workers-ai-provider` (avec déduplication SSE Edge anti-doublons)
  if (provider === 'cloudflare' || modelId.startsWith('@cf/')) {
    if (!rawEnv?.AI) return null;
    const workersai = createWorkersAI({ binding: createDeduplicatedWorkersAiBinding(rawEnv.AI) });
    return workersai(modelId as any);
  }

  // 2. Google Gemini natif via `@ai-sdk/google`
  if (provider === 'google' || provider === 'gemini') {
    const apiKey = String(model._apiToken || rawEnv?.GEMINI_API_KEY || rawEnv?.GOOGLE_API_KEY || '').trim();
    if (!apiKey) return null;
    const google = createGoogleGenerativeAI({ apiKey });
    return google(modelId.replace(/^models\//i, ''));
  }

  // 3. Anthropic Claude natif via `@ai-sdk/anthropic`
  if (provider === 'anthropic') {
    const apiKey = String(model._apiToken || rawEnv?.ANTHROPIC_API_KEY || '').trim();
    if (!apiKey) return null;
    const anthropic = createAnthropic({ apiKey });
    return anthropic(modelId);
  }

  // 4. OpenRouter, OpenAI, DeepSeek, Groq, Mistral, xAI, Custom -> `@ai-sdk/openai-compatible`
  const apiKey = String(
    model._apiToken ||
      (provider === 'openrouter' ? rawEnv?.OPENROUTER_API_KEY : '') ||
      (provider === 'openai' ? rawEnv?.OPENAI_API_KEY : '') ||
      ''
  ).trim();
  if (!apiKey) return null;

  const baseURL = resolveOpenAiCompatibleBaseUrl(model);
  if (!baseURL) return null;
  const isOpenRouter = provider === 'openrouter' || baseURL.includes('openrouter.ai');
  const headers: Record<string, string> = {};
  if (isOpenRouter) {
    headers['HTTP-Referer'] = 'https://studycloud.app';
    headers['X-Title'] = 'StudyCloud AI';
  }
  const shouldInjectReasoning = Boolean(isOpenRouter && model.supports_power_levels && powerLevel);
  const openRouterReasoningFetch: typeof fetch | undefined = shouldInjectReasoning
    ? async (input, init) => {
        if (init && typeof init.body === 'string') {
          try {
            const parsed = JSON.parse(init.body);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              if (powerLevel === 'ultra') {
                parsed.reasoning = { effort: 'high' };
              } else if (powerLevel === 'puissant') {
                parsed.reasoning = { effort: 'medium' };
              } else {
                parsed.reasoning = { enabled: false };
              }
              return fetch(input, { ...init, body: JSON.stringify(parsed) });
            }
          } catch {}
        }
        return fetch(input, init);
      }
    : undefined;
  const compat = createOpenAICompatible({
    name: provider || 'openai-compatible',
    baseURL,
    apiKey,
    headers,
    ...(openRouterReasoningFetch ? { fetch: openRouterReasoningFetch } : {}),
  });
  return compat(modelId);
}

function buildVercelModelMessages(params: {
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userPrompt: string;
  visualBytes: Array<{ bytes: Uint8Array; mimeType: string; name?: string }>;
}): ModelMessage[] {
  const messages: ModelMessage[] = [];
  const hasVisuals = params.visualBytes.length > 0;
  // Quand une image/pièce jointe visuelle est présente, on garde un historique compact (6 derniers tours max 900 car.)
  // pour diviser le temps de pré-calcul (prefill) par 2 à 3 tout en préservant le fil de discussion.
  const maxHist = hasVisuals ? 6 : 14;
  const maxChars = hasVisuals ? 900 : 2000;
  for (const h of params.history.slice(-maxHist)) {
    const text = String(h.content || '').slice(0, maxChars).trim();
    if (!text) continue;
    messages.push({
      role: h.role === 'assistant' ? 'assistant' : 'user',
      content: text,
    });
  }

  if (hasVisuals) {
    const parts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; image: Uint8Array; mediaType: string }
    > = [{ type: 'text', text: params.userPrompt }];
    for (const img of params.visualBytes.slice(0, 4)) {
      parts.push({
        type: 'image',
        image: img.bytes,
        mediaType: img.mimeType,
      });
    }
    messages.push({
      role: 'user',
      content: parts,
    });
  } else {
    messages.push({
      role: 'user',
      content: params.userPrompt,
    });
  }

  return messages;
}

const SSE_TEXT_ENCODER = new TextEncoder();

export function formatSseChunk(event: string, data: unknown): Uint8Array {
  return SSE_TEXT_ENCODER.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function createSseResponse(
  origin: string | null,
  executor: (send: (event: string, data: unknown) => void) => Promise<void>
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Vary'] = 'Origin';
  } else {
    headers['Access-Control-Allow-Origin'] = '*';
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(formatSseChunk(event, data));
        } catch {
          closed = true;
        }
      };
      try {
        await executor(send);
      } catch (err: any) {
        send('error', { error: String(err?.message || 'Erreur lors du streaming IA.') });
      } finally {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // ignore close error
          }
        }
      }
    },
  });

  return new Response(stream, { status: 200, headers });
}

/**
 * Exécute un appel `streamText()` Vercel AI SDK avec émission en direct mot-par-mot (`onDelta`)
 * tout en masquant proprement les blocs structurés finaux (` ```actions`, ` ```followups`, ` ```chart`).
 */
async function runSingleStreamSdkCall(params: {
  languageModel: LanguageModel;
  systemPrompt: string;
  messages: ModelMessage[];
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  estPromptTokens: number;
  engineLabel: string;
  modelId: string;
  provider: string;
  expectVision?: boolean;
  tools?: Record<string, any>;
  maxSteps?: number;
  onDelta?: (visibleChunk: string) => void;
}): Promise<EdgeGenerateResult & { emittedAny?: boolean; toolCallCount?: number }> {
  let fullText = '';
  let emittedLength = 0;
  let stoppedLiveEmit = false;
  let emittedAny = false;

  const BLOCK_MARKERS = ['```actions', '```followups', '```chart', '```action'];
  const HOLD_TAIL = 14;

  const flushSafeDelta = (isFinal: boolean) => {
    if (!params.onDelta || stoppedLiveEmit) return;
    const lowerFull = fullText.toLowerCase();
    let blockStart = -1;
    for (const m of BLOCK_MARKERS) {
      const idx = lowerFull.indexOf(m, Math.max(0, emittedLength - 2));
      if (idx >= 0 && (blockStart === -1 || idx < blockStart)) {
        blockStart = idx;
      }
    }
    if (blockStart >= 0) {
      if (blockStart > emittedLength) {
        const chunk = fullText.slice(emittedLength, blockStart);
        if (chunk) {
          params.onDelta(chunk);
          emittedAny = true;
        }
        emittedLength = blockStart;
      }
      stoppedLiveEmit = true;
      return;
    }

    const safeEnd = isFinal ? fullText.length : Math.max(emittedLength, fullText.length - HOLD_TAIL);
    if (safeEnd > emittedLength) {
      const chunk = fullText.slice(emittedLength, safeEnd);
      if (chunk) {
        params.onDelta(chunk);
        emittedAny = true;
      }
      emittedLength = safeEnd;
    }
  };

  try {
    const hasTools = Boolean(params.tools && Object.keys(params.tools).length > 0);
    const result = streamText({
      model: params.languageModel,
      system: params.systemPrompt,
      messages: params.messages,
      maxOutputTokens: params.maxTokens,
      temperature: params.temperature,
      ...(hasTools
        ? {
            tools: params.tools,
            stopWhen: stepCountIs(Math.max(2, Math.min(params.maxSteps || 7, 8))),
          }
        : {}),
      abortSignal: AbortSignal.timeout(params.timeoutMs),
    });

    for await (const textPart of result.textStream) {
      if (!textPart) continue;
      fullText += textPart;
      flushSafeDelta(false);
    }
    flushSafeDelta(true);

    const stepsAny: any[] = await Promise.resolve((result as any).steps).catch(() => []);
    const toolCallCount = Array.isArray(stepsAny)
      ? stepsAny.reduce((acc, st) => acc + (Array.isArray(st?.toolCalls) ? st.toolCalls.length : 0), 0)
      : 0;

    const trimmed = fullText.trim();
    if ((!trimmed || trimmed.length < 2) && toolCallCount === 0) {
      return {
        ok: false,
        text: '',
        promptTokens: params.estPromptTokens,
        completionTokens: 0,
        engineLabel: params.engineLabel,
        modelId: params.modelId,
        provider: params.provider,
        error: 'Réponse vide du modèle.',
        emittedAny,
        toolCallCount,
      };
    }
    if (params.expectVision && !emittedAny && toolCallCount === 0 && isVisionRefusalText(trimmed)) {
      return {
        ok: false,
        text: '',
        promptTokens: params.estPromptTokens,
        completionTokens: 0,
        engineLabel: params.engineLabel,
        modelId: params.modelId,
        provider: params.provider,
        error: 'Le modèle a refusé la lecture visuelle.',
        emittedAny: false,
        toolCallCount,
      };
    }

    const usageAny: any = await Promise.resolve(result.usage).catch(() => ({}));
    const finishReason = String(await Promise.resolve((result as any).finishReason).catch(() => '') || '');
    const truncated = finishReason === 'length' || finishReason === 'max_tokens';
    const pTok = Number(usageAny?.inputTokens || usageAny?.promptTokens || params.estPromptTokens);
    const cTok = Number(usageAny?.outputTokens || usageAny?.completionTokens || Math.ceil(trimmed.length / 4));
    return {
      ok: true,
      text: trimmed,
      promptTokens: pTok,
      completionTokens: cTok,
      engineLabel: params.engineLabel,
      modelId: params.modelId,
      provider: params.provider,
      emittedAny,
      toolCallCount,
      finishReason: finishReason || undefined,
      truncated,
    };
  } catch (err: any) {
    return {
      ok: false,
      text: '',
      promptTokens: params.estPromptTokens,
      completionTokens: 0,
      engineLabel: params.engineLabel,
      modelId: params.modelId,
      provider: params.provider,
      error: String(err?.message || 'Erreur streaming SDK IA.'),
      emittedAny,
    };
  }
}

/**
 * Course parallèle entre 2 modèles Workers AI (le plus rapide gagne immédiatement).
 */
async function raceWorkersAiSdkCalls(
  candidates: Array<() => Promise<EdgeGenerateResult>>
): Promise<EdgeGenerateResult | null> {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) {
    const r = await candidates[0]();
    return r.ok && r.text ? r : null;
  }
  try {
    const winner = await Promise.any(
      candidates.map(async (fn) => {
        const res = await fn();
        if (!res.ok || !res.text) {
          throw new Error(res.error || 'empty');
        }
        return res;
      })
    );
    return winner;
  } catch {
    return null;
  }
}

async function runSingleSdkCall(params: {
  languageModel: LanguageModel;
  systemPrompt: string;
  messages: ModelMessage[];
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  estPromptTokens: number;
  engineLabel: string;
  modelId: string;
  provider: string;
  expectVision?: boolean;
  tools?: Record<string, any>;
  maxSteps?: number;
}): Promise<EdgeGenerateResult & { toolCallCount?: number }> {
  try {
    const hasTools = Boolean(params.tools && Object.keys(params.tools).length > 0);
    const res = await generateText({
      model: params.languageModel,
      system: params.systemPrompt,
      messages: params.messages,
      maxOutputTokens: params.maxTokens,
      temperature: params.temperature,
      ...(hasTools
        ? {
            tools: params.tools,
            stopWhen: stepCountIs(Math.max(2, Math.min(params.maxSteps || 7, 8))),
          }
        : {}),
      abortSignal: AbortSignal.timeout(params.timeoutMs),
    });
    const stepsAny: any[] = Array.isArray((res as any).steps) ? (res as any).steps : [];
    const toolCallCount = stepsAny.reduce(
      (acc, st) => acc + (Array.isArray(st?.toolCalls) ? st.toolCalls.length : 0),
      0
    );
    const text = String(res.text || '').trim();
    if ((!text || text.length < 2) && toolCallCount === 0) {
      return {
        ok: false,
        text: '',
        promptTokens: params.estPromptTokens,
        completionTokens: 0,
        engineLabel: params.engineLabel,
        modelId: params.modelId,
        provider: params.provider,
        error: 'Réponse vide du modèle.',
        toolCallCount,
      };
    }
    if (params.expectVision && toolCallCount === 0 && isVisionRefusalText(text)) {
      return {
        ok: false,
        text: '',
        promptTokens: params.estPromptTokens,
        completionTokens: 0,
        engineLabel: params.engineLabel,
        modelId: params.modelId,
        provider: params.provider,
        error: 'Le modèle a refusé la lecture visuelle.',
        toolCallCount,
      };
    }
    const usageAny: any = res.usage || {};
    const finishReason = String((res as any).finishReason || '');
    const truncated = finishReason === 'length' || finishReason === 'max_tokens';
    const pTok = Number(usageAny.inputTokens || usageAny.promptTokens || params.estPromptTokens);
    const cTok = Number(usageAny.outputTokens || usageAny.completionTokens || Math.ceil(text.length / 4));
    return {
      ok: true,
      text,
      promptTokens: pTok,
      completionTokens: cTok,
      engineLabel: params.engineLabel,
      modelId: params.modelId,
      provider: params.provider,
      toolCallCount,
      finishReason: finishReason || undefined,
      truncated,
    };
  } catch (err: any) {
    return {
      ok: false,
      text: '',
      promptTokens: params.estPromptTokens,
      completionTokens: 0,
      engineLabel: params.engineLabel,
      modelId: params.modelId,
      provider: params.provider,
      error: String(err?.message || 'Erreur appel SDK IA.'),
    };
  }
}

async function extractVisualMarkdownWithWorkersAiSdk(params: {
  rawEnv: any;
  visualBytes: Array<{ bytes: Uint8Array; mimeType: string; name?: string }>;
  rawUserPrompt: string;
  assistantApp: 'maintpro' | 'axio' | 'plume-studio';
}): Promise<{ ok: boolean; text: string; promptTokens: number; completionTokens: number; modelId: string }> {
  if (!params.rawEnv?.AI || params.visualBytes.length === 0) {
    return { ok: false, text: '', promptTokens: 0, completionTokens: 0, modelId: '' };
  }

  const workersai = createWorkersAI({ binding: createDeduplicatedWorkersAiBinding(params.rawEnv.AI) });
  const domainHint =
    params.assistantApp === 'maintpro'
      ? 'maintenance industrielle (tableau blanc manuscrit ou imprimé de suivi : N°, DATE, ZON./MAC., PROBLEME, E/ETAT, ACTION, P/PRIORITE, R/RAPPORTER, EQUIPE, DELAI, OK/SATISFAIT/S, PRIX FCFA, LIEU, devis, facture, plaque machine)'
      : 'gestion d’entreprise RH (employés, matricules, postes, sections, horaires, présences, congés, contrats, paie, annonces)';

  const ocrSystem = [
    'Tu es un lecteur visuel OCR expert en écriture manuscrite, tableaux blancs d’atelier et documents scannés.',
    `Domaine : ${domainHint}.`,
    'RÈGLES STRICTES :',
    '- Examine TRÈS ATTENTIVEMENT chaque cellule sous les en-têtes (même l’écriture manuscrite fine, pâle, au feutre bleu/noir/rouge ou inclinée).',
    '- Transcris FIDÈLEMENT TOUTES les colonnes ET TOUTES les lignes visibles en un tableau Markdown complet, ligne par ligne.',
    '- Si un mot manuscrit est partiellement lisible, transcris ta meilleure lecture fidèle (avec (?) uniquement si vraiment illisible) plutôt que de prétendre que le tableau est vide.',
    '- Ne saute AUCUNE ligne, ne résume pas, et n’invente aucune donnée absente de l’image.',
  ].join('\n');

  const ocrMessages = buildVercelModelMessages({
    history: [],
    userPrompt: `Lis attentivement chaque ligne (y compris l'écriture manuscrite) visible sur ces images et transcris le tableau complet en Markdown pour répondre à : "${params.rawUserPrompt.slice(0, 350)}"`,
    visualBytes: params.visualBytes,
  });

  const looksLikeEmptyTableRead = (txt: string): boolean => {
    const clean = txt.trim();
    if (clean.length < 180) return true;
    const pipeLines = clean.split('\n').filter((l) => l.includes('|')).length;
    // Un tableau qui n'a que l'en-tête + séparateur (<= 2 lignes "|") est probablement une lecture ratée
    if (pipeLines > 0 && pipeLines <= 2) return true;
    return /tableau\s+(est\s+)?(vide|vierge)|aucune\s+(ligne|donnée)\s+(n'est\s+)?(remplie|inscrite|visible)/i.test(clean);
  };

  let bestOcr: { ok: boolean; text: string; promptTokens: number; completionTokens: number; modelId: string } | null = null;
  const visionCandidates = [EDGE_CF_AGENT_DELMAS_ID, EDGE_CF_SCOUT_VISION_ID];
  for (const vid of visionCandidates) {
    const r = await runSingleSdkCall({
      languageModel: workersai(vid as any),
      systemPrompt: ocrSystem,
      messages: ocrMessages,
      maxTokens: 2800,
      temperature: 0.05,
      timeoutMs: 22_000,
      estPromptTokens: approxTokens(ocrSystem, params.visualBytes.length),
      engineLabel: 'Workers AI Vision',
      modelId: vid,
      provider: 'cloudflare',
      expectVision: true,
    });
    if (r.ok && r.text) {
      const candidate = {
        ok: true,
        text: r.text,
        promptTokens: r.promptTokens,
        completionTokens: r.completionTokens,
        modelId: vid,
      };
      if (!bestOcr || candidate.text.length > bestOcr.text.length) {
        bestOcr = candidate;
      }
      if (!looksLikeEmptyTableRead(r.text)) {
        return candidate;
      }
    }
  }
  if (bestOcr) return bestOcr;

  // Ultime secours Edge : env.AI.toMarkdown() directement sur les images
  if (typeof params.rawEnv.AI.toMarkdown === 'function') {
    try {
      const blobs = params.visualBytes.slice(0, 4).map((v, i) => ({
        name: v.name || `image_${i + 1}.jpg`,
        blob: new Blob([v.bytes], { type: v.mimeType }),
      }));
      const mdRes = await params.rawEnv.AI.toMarkdown(blobs);
      const arr = Array.isArray(mdRes) ? mdRes : [mdRes];
      const joined = arr
        .map((x: any) => String(x?.data || x?.markdown || '').trim())
        .filter(Boolean)
        .join('\n\n---\n\n');
      if (joined) {
        return {
          ok: true,
          text: joined.slice(0, EDGE_MAX_MARKDOWN_CHARS),
          promptTokens: 500,
          completionTokens: Math.ceil(joined.length / 4),
          modelId: 'workers-ai-toMarkdown',
        };
      }
    } catch {}
  }

  return { ok: false, text: '', promptTokens: 0, completionTokens: 0, modelId: '' };
}

/**
 * Exécute N'IMPORTE QUEL modèle IA sélectionné dans le tableau de bord StudyCloud
 * via Vercel AI SDK (`ai` + `workers-ai-provider` + providers externes),
 * avec streaming temps réel optionnel (`onDelta`), images en `Uint8Array`,
 * et course parallèle de secours Workers AI Edge.
 */
export async function generateWithEdgeAiSdk(params: {
  rawEnv: any;
  selectedModel: DashboardAiModelSpec;
  powerLevel?: EdgePowerLevel;
  assistantApp: 'maintpro' | 'axio' | 'plume-studio';
  systemPrompt: string;
  userPrompt: string;
  rawUserPrompt?: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  visualImages?: EdgeVisualInput[];
  videoFrames?: EdgeVisualInput[];
  compactReferenceHint?: string;
  maxTokens?: number;
  temperature?: number;
  tools?: Record<string, any>;
  maxSteps?: number;
  onDelta?: (visibleChunk: string) => void;
  workshopFallback?: () => Promise<EdgeGenerateResult>;
}): Promise<EdgeGenerateResult> {
  const maxTokens = params.maxTokens || 2200;
  const temperature = params.temperature ?? 0.2;
  const displayLabel = params.selectedModel.nickname || params.selectedModel.name || 'Agent Delmas';
  const wantStream = typeof params.onDelta === 'function';
  const hasTools = Boolean(params.tools && Object.keys(params.tools).length > 0);
  const maxSteps = params.maxSteps || 5;

  // Conversion stricte de toutes les images (et frames extraites côté client par @ffmpeg/ffmpeg) en Uint8Array
  const allVisuals = [...(params.visualImages || []), ...(params.videoFrames || [])].slice(0, 4);
  const visualBytes: Array<{ bytes: Uint8Array; mimeType: string; name?: string }> = [];
  for (const v of allVisuals) {
    const parsed = base64DataUrlToBytes(v.base64, v.mimeType || 'image/jpeg');
    if (parsed && parsed.bytes.byteLength > 32) {
      const safeMime = detectImageMimeFromBytes(parsed.bytes) || parsed.mimeType || 'image/jpeg';
      visualBytes.push({ bytes: parsed.bytes, mimeType: safeMime, name: v.name });
    }
  }
  const hasVisuals = visualBytes.length > 0;
  const estPromptTokens = approxTokens(params.systemPrompt + '\n' + params.userPrompt, visualBytes.length);

  let lastError = '';
  const selectedIsVision = isModelVisionCapable(params.selectedModel);
  const primaryLanguageModel = !params.selectedModel._viaWorkshopBackend
    ? createDashboardLanguageModel(params.selectedModel, params.rawEnv, params.powerLevel)
    : null;

  const invokeModel = async (opts: {
    languageModel: LanguageModel;
    systemPrompt: string;
    messages: ModelMessage[];
    maxTokens: number;
    temperature: number;
    timeoutMs: number;
    estPromptTokens: number;
    engineLabel: string;
    modelId: string;
    provider: string;
    expectVision?: boolean;
  }): Promise<EdgeGenerateResult> => {
    const toolOpts = hasTools ? { tools: params.tools, maxSteps } : {};
    if (wantStream) {
      const sr = await runSingleStreamSdkCall({ ...opts, ...toolOpts, onDelta: params.onDelta });
      if (sr.ok && (sr.text || (sr.toolCallCount || 0) > 0)) return sr;
      // Si le modèle a rejeté les tools natifs avant d'émettre du texte, réessayer proprement sans tools (fallback ```actions garanti)
      if (hasTools && !sr.emittedAny && (sr.toolCallCount || 0) === 0) {
        const retryNoTools = await runSingleStreamSdkCall({ ...opts, onDelta: params.onDelta });
        if (retryNoTools.ok && retryNoTools.text) return retryNoTools;
      }
      return sr;
    }
    const r = await runSingleSdkCall({ ...opts, ...toolOpts });
    if (r.ok && (r.text || (r.toolCallCount || 0) > 0)) return r;
    if (hasTools && (r.toolCallCount || 0) === 0) {
      const retryNoTools = await runSingleSdkCall(opts);
      if (retryNoTools.ok && retryNoTools.text) return retryNoTools;
    }
    return r;
  };

  // ==========================================================================
  // ÉTAPE 1 : MODÈLE EXACT CHOISI DANS LE TABLEAU DE BORD (Vercel AI SDK)
  // ==========================================================================
  const isExternalProvider =
    String(params.selectedModel.provider || '').toLowerCase() !== 'cloudflare' &&
    !String(params.selectedModel.model_id || '').startsWith('@cf/');
  const primaryTimeoutMs = isExternalProvider
    ? hasVisuals || hasTools
      ? 45_000
      : 32_000
    : hasVisuals
    ? 22_000
    : hasTools
    ? 22_000
    : 16_000;

  if (primaryLanguageModel) {
    if (!hasVisuals || selectedIsVision) {
      // Appel direct multimodal (texte + Uint8Array images) + outils natifs + streaming temps réel !
      const messages = buildVercelModelMessages({
        history: params.history,
        userPrompt: params.userPrompt,
        visualBytes: hasVisuals ? visualBytes : [],
      });
      const res = await invokeModel({
        languageModel: primaryLanguageModel,
        systemPrompt: params.systemPrompt,
        messages,
        maxTokens,
        temperature,
        timeoutMs: primaryTimeoutMs,
        estPromptTokens,
        engineLabel: displayLabel,
        modelId: params.selectedModel.model_id,
        provider: params.selectedModel.provider,
        expectVision: hasVisuals,
      });
      if (res.ok && (res.text || (res.toolCallCount || 0) > 0)) return res;
      if (res.error) lastError = res.error;
    } else if (hasVisuals && !selectedIsVision) {
      // Modèle choisi texte-seul (ex: Llama 3.3 70B / DeepSeek) -> lecture Vision rapide puis streaming avec le modèle choisi
      const ocr = await extractVisualMarkdownWithWorkersAiSdk({
        rawEnv: params.rawEnv,
        visualBytes,
        rawUserPrompt: params.rawUserPrompt || params.userPrompt.slice(0, 400),
        assistantApp: params.assistantApp,
      });
      if (ocr.ok && ocr.text) {
        const enrichedPrompt = [
          `DEMANDE DE L'UTILISATEUR :\n${params.rawUserPrompt || params.userPrompt}`,
          `<attached_image_visual_content>\n${ocr.text}\n</attached_image_visual_content>`,
          params.compactReferenceHint
            ? `[RÉFÉRENCE TECHNIQUE POUR ACTIONS UNIQUEMENT]\n${params.compactReferenceHint.slice(0, 2400)}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        const messages = buildVercelModelMessages({
          history: params.history,
          userPrompt: enrichedPrompt,
          visualBytes: [],
        });
        const res = await invokeModel({
          languageModel: primaryLanguageModel,
          systemPrompt: params.systemPrompt,
          messages,
          maxTokens,
          temperature,
          timeoutMs: isExternalProvider ? 36_000 : 20_000,
          estPromptTokens: estPromptTokens + ocr.promptTokens,
          engineLabel: displayLabel,
          modelId: params.selectedModel.model_id,
          provider: params.selectedModel.provider,
        });
        if (res.ok && (res.text || (res.toolCallCount || 0) > 0)) {
          return {
            ...res,
            promptTokens: res.promptTokens + ocr.promptTokens,
            completionTokens: res.completionTokens + ocr.completionTokens,
            extractedVisualDigest: ocr.text.slice(0, 3800),
          };
        }
        if (res.error) lastError = res.error;
      }
    }
  } else if (params.selectedModel._viaWorkshopBackend && params.workshopFallback) {
    const ws = await params.workshopFallback();
    if (ws.ok && ws.text) {
      if (params.onDelta) params.onDelta(ws.text.split(/```(?:actions|followups|chart)/i)[0]);
      return ws;
    }
    if (ws.error) lastError = ws.error;
  }

  // ==========================================================================
  // ÉTAPE 2 : SECOURS EDGE CLOUDFLARE WORKERS AI (`workers-ai-provider`)
  // En mode streaming : stream direct sur le modèle le plus rapide (Llama 4 Scout Vision / Llama 3.3 70B Fast)
  // En mode non-streaming : course parallèle `Promise.any` pour réponse ultra-rapide !
  // ==========================================================================
  if (params.rawEnv?.AI) {
    const workersai = createWorkersAI({ binding: createDeduplicatedWorkersAiBinding(params.rawEnv.AI) });

    if (hasVisuals) {
      // Llama 4 Scout est le modèle Vision Workers AI le plus rapide en latence premier token
      const visionFallbacks = [EDGE_CF_SCOUT_VISION_ID, EDGE_CF_AGENT_DELMAS_ID].filter(
        (id) => id !== params.selectedModel.model_id
      );
      const visMessages = buildVercelModelMessages({
        history: params.history,
        userPrompt: params.userPrompt,
        visualBytes,
      });

      if (wantStream && visionFallbacks.length > 0) {
        // Maximum 1 secours Vision direct (16 s) pour éviter les cascades lentes de 1 à 3 min
        const vid = visionFallbacks[0];
        const res = await runSingleStreamSdkCall({
          languageModel: workersai(vid as any),
          systemPrompt: params.systemPrompt,
          messages: visMessages,
          maxTokens,
          temperature,
          timeoutMs: 16_000,
          estPromptTokens,
          engineLabel: displayLabel,
          modelId: vid,
          provider: 'cloudflare',
          expectVision: true,
          onDelta: params.onDelta,
        });
        if (res.ok && res.text) return res;
        if (res.error) lastError = res.error;
      } else if (visionFallbacks.length > 0) {
        const winner = await raceWorkersAiSdkCalls(
          visionFallbacks.map(
            (vid) => () =>
              runSingleSdkCall({
                languageModel: workersai(vid as any),
                systemPrompt: params.systemPrompt,
                messages: visMessages,
                maxTokens,
                temperature,
                timeoutMs: 16_000,
                estPromptTokens,
                engineLabel: displayLabel,
                modelId: vid,
                provider: 'cloudflare',
                expectVision: true,
              })
          )
        );
        if (winner) return winner;
      }

      // Ultime secours OCR -> raisonnement Llama 3.3 70B Fast
      const ocr = await extractVisualMarkdownWithWorkersAiSdk({
        rawEnv: params.rawEnv,
        visualBytes,
        rawUserPrompt: params.rawUserPrompt || params.userPrompt.slice(0, 400),
        assistantApp: params.assistantApp,
      });
      if (ocr.ok && ocr.text) {
        const step2Messages = buildVercelModelMessages({
          history: params.history,
          userPrompt: [
            `DEMANDE DE L'UTILISATEUR :\n${params.rawUserPrompt || params.userPrompt}`,
            `<attached_image_visual_content>\n${ocr.text}\n</attached_image_visual_content>`,
          ].join('\n\n'),
          visualBytes: [],
        });
        const r = await invokeModel({
          languageModel: workersai(EDGE_CF_FAST_TEXT_ID as any),
          systemPrompt: params.systemPrompt,
          messages: step2Messages,
          maxTokens,
          temperature,
          timeoutMs: 15_000,
          estPromptTokens: estPromptTokens + ocr.promptTokens,
          engineLabel: displayLabel,
          modelId: EDGE_CF_FAST_TEXT_ID,
          provider: 'cloudflare',
        });
        if (r.ok && (r.text || (r.toolCallCount || 0) > 0)) {
          return { ...r, extractedVisualDigest: ocr.text.slice(0, 3800) };
        }
        if (params.onDelta) params.onDelta(ocr.text);
        return {
          ok: true,
          text: ocr.text,
          promptTokens: ocr.promptTokens,
          completionTokens: ocr.completionTokens,
          engineLabel: displayLabel,
          modelId: ocr.modelId || EDGE_CF_SCOUT_VISION_ID,
          provider: 'cloudflare',
          extractedVisualDigest: ocr.text.slice(0, 3800),
        };
      }
    } else {
      // Texte pur : Llama 3.3 70B fp8-fast en priorité (premier token < 0.8s)
      const textFallbacks = [
        EDGE_CF_FAST_TEXT_ID,
        EDGE_CF_AGENT_DELMAS_ID,
        EDGE_CF_SCOUT_VISION_ID,
      ].filter((id) => id !== params.selectedModel.model_id);
      const txtMessages = buildVercelModelMessages({
        history: params.history,
        userPrompt: params.userPrompt,
        visualBytes: [],
      });

      if (wantStream) {
        for (const tid of textFallbacks.slice(0, 2)) {
          const res = await runSingleStreamSdkCall({
            languageModel: workersai(tid as any),
            systemPrompt: params.systemPrompt,
            messages: txtMessages,
            maxTokens,
            temperature,
            timeoutMs: 16_000,
            estPromptTokens,
            engineLabel: displayLabel,
            modelId: tid,
            provider: 'cloudflare',
            onDelta: params.onDelta,
          });
          if (res.ok && res.text) return res;
          if (res.error) lastError = res.error;
        }
      } else {
        const winner = await raceWorkersAiSdkCalls(
          textFallbacks.slice(0, 2).map(
            (tid) => () =>
              runSingleSdkCall({
                languageModel: workersai(tid as any),
                systemPrompt: params.systemPrompt,
                messages: txtMessages,
                maxTokens,
                temperature,
                timeoutMs: 16_000,
                estPromptTokens,
                engineLabel: displayLabel,
                modelId: tid,
                provider: 'cloudflare',
              })
          )
        );
        if (winner) return winner;
      }
    }
  }

  return {
    ok: false,
    text: '',
    promptTokens: estPromptTokens,
    completionTokens: 0,
    engineLabel: displayLabel,
    modelId: params.selectedModel.model_id,
    provider: params.selectedModel.provider,
    error: lastError || 'Moteur IA temporairement indisponible.',
  };
}

/**
 * Passe éclair de récupération du bloc ```actions via Vercel AI SDK.
 * Utilise en priorité le modèle externe puissant choisi par l'utilisateur s'il existe,
 * puis repli Cloudflare Workers AI (Llama 3.3 70B Fast).
 */
export async function recoverActionsWithEdgeSdk(params: {
  rawEnv: any;
  selectedModel?: DashboardAiModelSpec;
  userPrompt: string;
  assistantAnswer: string;
  allowedActionsSchema: string;
  compactEntitiesHint?: string;
  memoryContext?: string;
  toolReadDigest?: string;
}): Promise<string> {
  const system = [
    'Tu es un générateur strict de bloc JSON ```actions pour StudyCloud Maintenance.',
    'Retourne UNIQUEMENT un bloc ```actions contenant un tableau JSON valide d’objets { "type": "...", "label": "...", "summary": "...", "payload": { ... } }.',
    'Schémas autorisés :',
    params.allowedActionsSchema,
    'Utilise les données réelles présentes dans la réponse, la mémoire de pièces jointes ou les lectures d’outils ci-dessous. Ne fabrique aucune donnée absente.',
    'Si aucune action concrète n’est demandée ou possible faute de données, retourne exactement ```actions\n[]\n```.',
  ].join('\n');

  const user = [
    `Demande utilisateur : ${params.userPrompt.slice(0, 700)}`,
    `Réponse / données extraites :\n${params.assistantAnswer.slice(0, 4800)}`,
    params.memoryContext ? `Mémoire récente (images/fichiers/enregistrements précédents) :\n${params.memoryContext.slice(0, 3200)}` : '',
    params.toolReadDigest ? `Données live lues dans MaintPro :\n${params.toolReadDigest.slice(0, 2600)}` : '',
    params.compactEntitiesHint ? `Référence existante :\n${params.compactEntitiesHint.slice(0, 2200)}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  // 1. Modèle externe puissant configuré par l'utilisateur en priorité
  if (
    params.selectedModel &&
    String(params.selectedModel.provider || '').toLowerCase() !== 'cloudflare' &&
    !String(params.selectedModel.model_id || '').startsWith('@cf/') &&
    !params.selectedModel._viaWorkshopBackend
  ) {
    const extLm = createDashboardLanguageModel(params.selectedModel, params.rawEnv);
    if (extLm) {
      const extRes = await runSingleSdkCall({
        languageModel: extLm,
        systemPrompt: system,
        messages: [{ role: 'user', content: user }],
        maxTokens: 2400,
        temperature: 0.1,
        timeoutMs: 18_000,
        estPromptTokens: approxTokens(system + user),
        engineLabel: 'External Edge Actions',
        modelId: params.selectedModel.model_id,
        provider: params.selectedModel.provider,
      });
      if (extRes.ok && extRes.text && extRes.text.includes('[')) return extRes.text;
    }
  }

  // 2. Repli rapide Cloudflare Workers AI (Llama 3.3 70B Fast)
  if (!params.rawEnv?.AI) return '';
  const workersai = createWorkersAI({ binding: createDeduplicatedWorkersAiBinding(params.rawEnv.AI) });
  const r = await runSingleSdkCall({
    languageModel: workersai(EDGE_CF_FAST_TEXT_ID as any),
    systemPrompt: system,
    messages: [{ role: 'user', content: user }],
    maxTokens: 1800,
    temperature: 0.1,
    timeoutMs: 13_000,
    estPromptTokens: approxTokens(system + user),
    engineLabel: 'Edge Actions',
    modelId: EDGE_CF_FAST_TEXT_ID,
    provider: 'cloudflare',
  });
  return r.ok ? r.text : '';
}
