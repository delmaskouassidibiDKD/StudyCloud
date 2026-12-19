import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import type { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const parsed = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return Number(process.env.PORT) || 3000;
}

const PORT = resolveServerPort();
const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

const ALLOWED_GEMINI_MODELS = new Set<string>([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.5-transcribe',
]);

const ALLOWED_INLINE_MIME_PREFIXES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'audio/',
  'video/',
];

const MAX_INLINE_BASE64_CHARS = 28 * 1024 * 1024;
const MAX_HISTORY_TURNS = 40;

const MULTIMEDIA_SYSTEM_DIRECTIVE = `\n\n══════════════════════════════════════════════════════════════════════════════
[DIRECTIVES MULTIMÉDIAS STRICTES - VIDÉO, AUDIO, IMAGE, DOCUMENT] :
1. DÉTECTION DU TYPE DE CONTENU :
   - VIDÉO : Si le document est une vidéo (WhatsApp, MP4, WebM, etc.), traite-le formellement comme une VIDÉO.
   - AUDIO : Si le document est un fichier sonore (vocal WhatsApp, MP3, WAV, podcast, cours audio), traite-le formellement comme un ENREGISTREMENT AUDIO.
   - IMAGE : Si le document est une image, photo ou scan, traite-le comme une IMAGE.
   - DOCUMENT (PDF, Word, etc.) : Si le document est un PDF, un fichier Word ou un texte, traite-le formellement comme un DOCUMENT. Analyse son contenu textuel ET observe attentivement tous ses éléments visuels (images, schémas, dessins, graphiques, figures géométriques, diagrammes, courbes, tableaux, formules manuscrites ou encadrées).

2. STYLE NATUREL ET HUMAIN :
   - INTERDICTION STRICTE DE JARGON TECHNIQUE : Ne mentionne JAMAIS de termes internes de traitement ou d'ingénierie (interdiction absolue de dire "j'ai reçu X images clés", "clichés capturés", "frames", "échantillons", "rapport ocr", ou de découper artificiellement la réponse par "Scène à X.Xs").
   - Parle directement et naturellement (ex: "Ce document présente...", "Dans ce document PDF, on observe...", "Cette vidéo montre...", "Cet enregistrement audio présente...").

3. ANALYSE GLOBALE HARMONIEUSE :
   - Pour une vidéo : Décris le contenu visuel ET intègre naturellement l'ambiance et la piste sonore.
   - Pour un audio : Retranscris et synthétise ce qui est dit, les intervenants, le ton et les notions clés.
   - Pour un document (PDF, Word) : Intègre à la fois le texte du cours et l'analyse visuelle de TOUS les schémas, graphiques, illustrations ou figures présents.
══════════════════════════════════════════════════════════════════════════════`;

interface GeminiProxyBody {
  model?: unknown;
  systemPrompt?: unknown;
  userPrompt?: unknown;
  history?: unknown;
  maxOutputTokens?: unknown;
  responseMimeType?: unknown;
  imageBase64?: unknown;
  mimeType?: unknown;
  audioBase64?: unknown;
  audioMimeType?: unknown;
  videoBase64?: unknown;
  videoMimeType?: unknown;
  documentBase64?: unknown;
  documentMimeType?: unknown;
  documentImages?: unknown;
  videoFrames?: unknown;
}

interface InlinePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
}

interface TextPart {
  text: string;
}

type ContentPart = InlinePart | TextPart;

interface ChatTurn {
  role: 'user' | 'model';
  parts: ContentPart[];
}

async function getGeminiClient(): Promise<GoogleGenAI> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  const { GoogleGenAI: GoogleGenAICtor } = await import('@google/genai');
  return new GoogleGenAICtor({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveSafeModel(rawModel: unknown): string {
  if (typeof rawModel !== 'string') return DEFAULT_GEMINI_MODEL;
  const trimmed = rawModel.trim();
  if (ALLOWED_GEMINI_MODELS.has(trimmed)) {
    return trimmed;
  }
  return DEFAULT_GEMINI_MODEL;
}

function isAllowedMimeType(mime: string): boolean {
  const lower = mime.toLowerCase().trim();
  return ALLOWED_INLINE_MIME_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? lower.startsWith(prefix) : lower === prefix
  );
}

function stripBase64DataPrefix(raw: string): string {
  return raw.includes('base64,') ? raw.split('base64,')[1].trim() : raw.trim();
}

function pushSafeInlinePart(parts: ContentPart[], rawBase64: unknown, mime: string): void {
  if (typeof rawBase64 !== 'string' || rawBase64.length <= 50) return;
  if (!isAllowedMimeType(mime)) return;
  const clean = stripBase64DataPrefix(rawBase64);
  if (!clean || clean.length >= MAX_INLINE_BASE64_CHARS) return;
  parts.push({
    inlineData: {
      mimeType: mime,
      data: clean,
    },
  });
}

function buildGeminiRequest(body: GeminiProxyBody): {
  model: string;
  contents: ChatTurn[];
  config: Record<string, unknown>;
} {
  const model = resolveSafeModel(body.model);
  const rawContents: ChatTurn[] = [];

  if (Array.isArray(body.history)) {
    const recentHistory = body.history.slice(-MAX_HISTORY_TURNS);
    for (const item of recentHistory) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { role?: unknown; content?: unknown };
      if (typeof rec.content !== 'string' || !rec.content.trim()) continue;
      if (rec.role === 'system') continue;
      const role: 'user' | 'model' =
        rec.role === 'assistant' || rec.role === 'ai' || rec.role === 'model' ? 'model' : 'user';
      rawContents.push({
        role,
        parts: [{ text: rec.content.trim() }],
      });
    }
  }

  const currentParts: ContentPart[] = [];

  // 1. Video inline
  if (typeof body.videoBase64 === 'string' && body.videoBase64.length > 50) {
    let effectiveVideoMime =
      (typeof body.videoMimeType === 'string' && body.videoMimeType) ||
      (typeof body.mimeType === 'string' && body.mimeType) ||
      'video/mp4';
    if (body.videoBase64.includes('video/webm')) effectiveVideoMime = 'video/webm';
    else if (body.videoBase64.includes('video/quicktime')) effectiveVideoMime = 'video/quicktime';
    else if (body.videoBase64.includes('video/ogg')) effectiveVideoMime = 'video/ogg';
    pushSafeInlinePart(currentParts, body.videoBase64, effectiveVideoMime);
  }

  // 2. Audio inline
  if (typeof body.audioBase64 === 'string' && body.audioBase64.length > 50) {
    let effectiveAudioMime =
      (typeof body.audioMimeType === 'string' && body.audioMimeType) || 'audio/mp3';
    if (body.audioBase64.includes('audio/wav')) effectiveAudioMime = 'audio/wav';
    else if (body.audioBase64.includes('audio/ogg') || body.audioBase64.includes('audio/opus'))
      effectiveAudioMime = 'audio/ogg';
    else if (body.audioBase64.includes('audio/m4a') || body.audioBase64.includes('audio/x-m4a'))
      effectiveAudioMime = 'audio/m4a';
    else if (body.audioBase64.includes('audio/webm')) effectiveAudioMime = 'audio/webm';
    else if (body.audioBase64.includes('audio/aac')) effectiveAudioMime = 'audio/aac';
    pushSafeInlinePart(currentParts, body.audioBase64, effectiveAudioMime);
  }

  // 3. Document PDF inline
  if (typeof body.documentBase64 === 'string' && body.documentBase64.length > 50) {
    let effectiveDocMime =
      (typeof body.documentMimeType === 'string' && body.documentMimeType) || 'application/pdf';
    if (body.documentBase64.includes('application/pdf')) effectiveDocMime = 'application/pdf';
    pushSafeInlinePart(currentParts, body.documentBase64, effectiveDocMime);
  }

  // 4. Extracted document images
  if (Array.isArray(body.documentImages)) {
    for (const dImg of body.documentImages.slice(0, 12)) {
      if (typeof dImg === 'string') {
        pushSafeInlinePart(currentParts, dImg, 'image/jpeg');
      } else if (dImg && typeof dImg === 'object') {
        const rec = dImg as { base64?: unknown; mimeType?: unknown };
        const mime = typeof rec.mimeType === 'string' ? rec.mimeType : 'image/jpeg';
        pushSafeInlinePart(currentParts, rec.base64, mime);
      }
    }
  }

  // 5. Direct image inline
  if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 50) {
    let effectiveMime = (typeof body.mimeType === 'string' && body.mimeType) || 'image/jpeg';
    if (body.imageBase64.includes('image/png')) effectiveMime = 'image/png';
    else if (body.imageBase64.includes('image/webp')) effectiveMime = 'image/webp';
    else if (body.imageBase64.includes('image/gif')) effectiveMime = 'image/gif';
    else if (body.imageBase64.includes('application/pdf')) effectiveMime = 'application/pdf';
    pushSafeInlinePart(currentParts, body.imageBase64, effectiveMime);
  }

  // 6. Video frames fallback
  if (
    !(typeof body.videoBase64 === 'string' && body.videoBase64.length > 50) &&
    Array.isArray(body.videoFrames)
  ) {
    for (const frame of body.videoFrames.slice(0, 16)) {
      if (!frame || typeof frame !== 'object') continue;
      const rec = frame as { base64?: unknown; mimeType?: unknown };
      const mime = typeof rec.mimeType === 'string' ? rec.mimeType : 'image/jpeg';
      pushSafeInlinePart(currentParts, rec.base64, mime);
    }
  }

  const userPrompt =
    typeof body.userPrompt === 'string' && body.userPrompt.trim().length > 0
      ? body.userPrompt.trim()
      : 'Bonjour !';

  currentParts.push({ text: userPrompt });
  rawContents.push({ role: 'user', parts: currentParts });

  // Strict user/model alternation required by Gemini
  const sanitizedContents: ChatTurn[] = [];
  for (const turn of rawContents) {
    if (!turn.parts.length) continue;
    if (sanitizedContents.length === 0) {
      if (turn.role === 'model') {
        sanitizedContents.push({ role: 'user', parts: [{ text: 'Bonjour' }] });
      }
      sanitizedContents.push(turn);
    } else {
      const prev = sanitizedContents[sanitizedContents.length - 1];
      if (prev.role === turn.role) {
        prev.parts.push(...turn.parts);
      } else {
        sanitizedContents.push(turn);
      }
    }
  }

  const baseSystemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt.trim() : '';
  const config: Record<string, unknown> = {
    systemInstruction: `${baseSystemPrompt}${MULTIMEDIA_SYSTEM_DIRECTIVE}`,
  };

  if (
    typeof body.maxOutputTokens === 'number' &&
    Number.isFinite(body.maxOutputTokens) &&
    body.maxOutputTokens > 0 &&
    body.maxOutputTokens <= 65536
  ) {
    config.maxOutputTokens = Math.floor(body.maxOutputTokens);
  }

  if (body.responseMimeType === 'application/json' || body.responseMimeType === 'text/plain') {
    config.responseMimeType = body.responseMimeType;
  }

  return { model, contents: sanitizedContents, config };
}

function getUpstreamErrorStatus(err: unknown): number {
  const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
  if (typeof status === 'number' && status >= 400 && status < 600) {
    return status;
  }
  const msg = String((err as Error)?.message || '').toLowerCase();
  if (msg.includes('api_key') || msg.includes('not configured')) return 503;
  if (msg.includes('permission_denied') || msg.includes('403')) return 403;
  if (msg.includes('resource_exhausted') || msg.includes('429')) return 429;
  if (msg.includes('not_found') || msg.includes('404')) return 404;
  return 500;
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: { model: string; contents: ChatTurn[]; config: Record<string, unknown> },
  maxRetries = 2
) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastError = err;
      const status = getUpstreamErrorStatus(err);
      if ((status === 429 || status === 503) && attempt < maxRetries) {
        const delayMs = 500 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function hasGeminiPayload(body: GeminiProxyBody): boolean {
  if (typeof body.userPrompt === 'string' && body.userPrompt.trim().length > 0) return true;
  if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 50) return true;
  if (typeof body.audioBase64 === 'string' && body.audioBase64.length > 50) return true;
  if (typeof body.videoBase64 === 'string' && body.videoBase64.length > 50) return true;
  if (typeof body.documentBase64 === 'string' && body.documentBase64.length > 50) return true;
  if (Array.isArray(body.documentImages) && body.documentImages.length > 0) return true;
  if (Array.isArray(body.videoFrames) && body.videoFrames.length > 0) return true;
  if (Array.isArray(body.history) && body.history.length > 0) return true;
  return false;
}

function formatGeminiErrorMessage(err: unknown, fallback: string): string {
  const status = getUpstreamErrorStatus(err);
  console.error('[StudyCloud Gemini Proxy Error]', err instanceof Error ? err.message : err);
  if (status === 429) return 'Limite de requêtes atteinte. Veuillez patienter quelques instants.';
  if (status === 503) return 'Service IA temporairement indisponible. Veuillez réessayer.';
  if (status === 403 || status === 401) return 'Accès au service IA refusé.';
  return fallback;
}

const TRUSTED_PROXY_ORIGIN_PATTERNS: RegExp[] = [
  /^https:\/\/([a-z0-9-]+\.)?dkd-technologies\.com$/i,
  /^https:\/\/([a-z0-9-]+\.)?delmaskouassidibi\.workers\.dev$/i,
  /^https:\/\/([a-z0-9-]+\.)?studycloud\.workers\.dev$/i,
  /^https:\/\/([a-z0-9-]+\.)?pages\.dev$/i,
  /^https:\/\/([a-z0-9-]+\.)+run\.app$/i,
  /^https:\/\/([a-z0-9-]+\.)+googleusercontent\.com$/i,
  /^https?:\/\/localhost(:\d+)?$/i,
  /^https?:\/\/127\.0\.0\.1(:\d+)?$/i,
];

function isTrustedProxyOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin) return true; // Same-origin non-CORS or server-to-server request
  try {
    const parsed = new URL(origin);
    if (host && parsed.host.toLowerCase() === host.toLowerCase()) return true;
    return TRUSTED_PROXY_ORIGIN_PATTERNS.some((re) => re.test(origin));
  } catch {
    return false;
  }
}

const geminiRateLimitMap = new Map<string, { count: number; resetAt: number }>();
const GEMINI_RATE_LIMIT_MAX = 30;
const GEMINI_RATE_LIMIT_WINDOW_MS = 60 * 1000;

function checkGeminiRateLimit(req: Request): boolean {
  const ip =
    String(req.headers['cf-connecting-ip'] || '') ||
    String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.ip ||
    'unknown';
  const now = Date.now();
  const entry = geminiRateLimitMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    geminiRateLimitMap.set(ip, { count: 1, resetAt: now + GEMINI_RATE_LIMIT_WINDOW_MS });
    if (geminiRateLimitMap.size > 5000) {
      for (const [k, v] of geminiRateLimitMap.entries()) {
        if (v.resetAt <= now) geminiRateLimitMap.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= GEMINI_RATE_LIMIT_MAX) return false;
  entry.count += 1;
  return true;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers + HTTPS enforcement in production
  app.use((req: Request, res: Response, next) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    if (process.env.NODE_ENV === 'production' && !isLocalHost && forwardedProto === 'http') {
      res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
      return;
    }

    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()');
    next();
  });

  app.use(express.json({ limit: '35mb' }));

  app.get('/api/gemini/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    });
  });

  app.post('/api/gemini/generate', async (req: Request, res: Response) => {
    if (!isTrustedProxyOrigin(req)) {
      res.status(403).json({ error: 'Origine non autorisée.' });
      return;
    }
    if (!checkGeminiRateLimit(req)) {
      res.status(429).json({ error: 'Trop de requêtes IA. Veuillez patienter une minute.' });
      return;
    }
    try {
      if (!req.body || typeof req.body !== 'object' || !hasGeminiPayload(req.body as GeminiProxyBody)) {
        res.status(400).json({ error: 'Requête vide : fournissez un message ou un média.' });
        return;
      }
      const ai = await getGeminiClient();
      const { model, contents, config } = buildGeminiRequest(req.body as GeminiProxyBody);
      const response = await generateWithRetry(ai, { model, contents, config });
      res.json({
        text: response.text || '',
        model,
      });
    } catch (err: unknown) {
      const status = getUpstreamErrorStatus(err);
      const message = formatGeminiErrorMessage(err, 'Erreur lors de la génération IA.');
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/stream', async (req: Request, res: Response) => {
    if (!isTrustedProxyOrigin(req)) {
      res.status(403).json({ error: 'Origine non autorisée.' });
      return;
    }
    if (!checkGeminiRateLimit(req)) {
      res.status(429).json({ error: 'Trop de requêtes IA. Veuillez patienter une minute.' });
      return;
    }
    if (!req.body || typeof req.body !== 'object' || !hasGeminiPayload(req.body as GeminiProxyBody)) {
      res.status(400).json({ error: 'Requête vide : fournissez un message ou un média.' });
      return;
    }

    let ai: GoogleGenAI;
    try {
      ai = await getGeminiClient();
    } catch (err: unknown) {
      const message = formatGeminiErrorMessage(err, 'Service IA non configuré.');
      res.status(503).json({ error: message });
      return;
    }

    const { model, contents, config } = buildGeminiRequest(req.body as GeminiProxyBody);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    try {
      const stream = await ai.models.generateContentStream({ model, contents, config });
      for await (const chunk of stream) {
        if (closed) break;
        const text = chunk.text || '';
        if (text) {
          res.write(`data: ${JSON.stringify({ text })}\n\n`);
        }
      }
      if (!closed) {
        res.write(`data: ${JSON.stringify({ done: true, model })}\n\n`);
        res.end();
      }
    } catch (err: unknown) {
      if (!closed) {
        const message = formatGeminiErrorMessage(err, 'Erreur lors de la réponse IA.');
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  let viteInstance: any = null;
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Application temporairement indisponible.');
      }
    });
  } else {
    // Initialize Vite concurrently while binding port 3000 immediately so dev health checks never time out
    const viteReadyPromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      })
    );
    let viteMiddleware: any = null;
    viteReadyPromise
      .then((vite) => {
        viteInstance = vite;
        viteMiddleware = vite.middlewares;
      })
      .catch((err) => {
        console.error('[StudyCloud Server] Failed to initialize Vite dev middleware:', err);
      });

    app.use(async (req: Request, res: Response, next) => {
      try {
        if (!viteMiddleware) {
          const vite = await viteReadyPromise;
          viteInstance = vite;
          viteMiddleware = vite.middlewares;
        }
        viteMiddleware(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[StudyCloud Server] Running on http://0.0.0.0:${PORT}`);
  });

  httpServer.on('error', (err) => {
    console.error('[StudyCloud Server] HTTP server error:', err);
  });

  const shutdown = () => {
    Promise.resolve(viteInstance?.close?.())
      .catch(() => {})
      .finally(() => {
        httpServer.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 1500).unref();
      });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('[StudyCloud Server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[StudyCloud Server] Uncaught exception:', err);
});

startServer().catch((err) => {
  console.error('[StudyCloud Server] Failed to start:', err);
  process.exit(1);
});
