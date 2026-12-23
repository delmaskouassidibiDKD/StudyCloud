/**
 * StudyCloud — Client Upload & Prétraitement Edge 100 % Compatible Cloudflare Workers
 *
 * - Envoi multipart/form-data vers Hono (`POST /api/edge-ai/ingest`) pour :
 *     • PDF / DOCX / XLSX / PPTX / CSV / TXT -> `env.AI.toMarkdown()` + secours `unpdf`
 *     • Images -> validation magic bytes + Uint8Array / Base64 pour Vision
 *     • Audio <= 10 Mo -> `@cf/openai/whisper` direct
 * - Audio > 10 Mo (jusqu'à 100 Mo) :
 *     • URL présignée Cloudflare R2 (`POST /api/edge-ai/r2/presign`)
 *     • Upload direct navigateur via Uppy (`@uppy/core` + `@uppy/xhr-upload`)
 *     • Transcription Whisper depuis R2 (`POST /api/edge-ai/r2/transcribe`)
 * - Vidéo :
 *     • JAMAIS envoyée brute au Worker
 *     • Extraction côté navigateur de l'audio (MP3 mono 16 kHz) et/ou des images clés (JPEG)
 *       via `@ffmpeg/ffmpeg` + `@ffmpeg/util` (avec secours `<video>/<canvas>` si WASM indisponible).
 */

import Uppy from '@uppy/core';
import XHRUpload from '@uppy/xhr-upload';
import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';

export const EDGE_DIRECT_AUDIO_MAX_BYTES = 10 * 1024 * 1024; // 10 Mo -> au-delà : Uppy + R2 présigné
export const EDGE_R2_AUDIO_MAX_BYTES = 100 * 1024 * 1024; // 100 Mo max via R2
export const EDGE_VIDEO_CLIENT_MAX_BYTES = 100 * 1024 * 1024; // 100 Mo traités 100 % côté navigateur

export interface EdgeIngestItemResponse {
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

export interface EdgeVideoExtractionFrame {
  base64: string;
  mimeType: string;
  name: string;
  timestamp: number;
}

export interface EdgeClientVideoExtraction {
  frames: EdgeVideoExtractionFrame[];
  audioFile: File | null;
  durationSec: number;
  width: number;
  height: number;
  engine: 'ffmpeg-wasm' | 'html5-canvas';
}

function getEdgeApiBase(): string {
  return String(getWorkerApiUrl() || '').replace(/\/+$/, '');
}

async function fetchWithEdgeAuth(
  path: string,
  init: RequestInit,
  allowRetry = true
): Promise<Response> {
  const base = getEdgeApiBase();
  const token = getUnifiedAuthToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const resp = await fetch(`${base}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (resp.status === 401 && allowRetry) {
    try {
      const refreshed = await refreshStudyCloudSession();
      if (refreshed) {
        return fetchWithEdgeAuth(path, init, false);
      }
    } catch {
      // Laisse remonter le 401 original
    }
  }
  return resp;
}

/**
 * Lit un flux SSE (`text/event-stream`) envoyé par `/api/maintpro/ai/assist` ou `/api/studyhr/ai/assist`
 * en émettant chaque fragment de texte en direct via `onDelta`, puis résout la réponse finale complète `done`.
 */
export async function consumeEdgeAiSseStream<T>(
  response: Response,
  onDelta?: (deltaText: string) => void,
  onStatus?: (statusPayload: { stage?: string; label?: string; trace?: any }) => void
): Promise<T> {
  const ct = String(response.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('text/event-stream') || !response.body) {
    return (await response.json()) as T;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalPayload: T | null = null;
  let streamError: string | null = null;

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    const rawData = dataLines.join('\n').trim();
    if (!rawData) return;
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }
    if (eventName === 'delta' && typeof parsed?.text === 'string' && parsed.text) {
      onDelta?.(parsed.text);
    } else if (eventName === 'status' && parsed && typeof parsed === 'object') {
      onStatus?.(parsed);
    } else if (eventName === 'done') {
      finalPayload = parsed as T;
    } else if (eventName === 'error') {
      streamError = String(parsed?.error || 'Erreur lors du streaming IA.');
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const blk of blocks) {
        if (blk.trim()) processBlock(blk);
      }
    }
    if (buffer.trim()) {
      processBlock(buffer);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  if (streamError) {
    throw new Error(streamError);
  }
  if (!finalPayload) {
    throw new Error('Réponse incomplète du flux IA.');
  }
  return finalPayload;
}

/**
 * 1. Envoi multipart/form-data vers Hono (`c.req.parseBody()`) dans le Cloudflare Worker.
 */
export async function ingestFileViaHonoEdge(
  file: File,
  language = 'fr'
): Promise<EdgeIngestItemResponse> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('language', language);

  const resp = await fetchWithEdgeAuth('/api/edge-ai/ingest', {
    method: 'POST',
    body: form,
  });

  const payload: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !payload?.ok) {
    const err = new Error(
      String(payload?.error || `Erreur lors de l'analyse Edge (${resp.status}).`)
    ) as Error & { status?: number; code?: string; requiresR2Presign?: boolean };
    err.status = resp.status;
    err.code = payload?.code;
    err.requiresR2Presign = Boolean(payload?.requiresR2Presign);
    throw err;
  }

  const first = Array.isArray(payload.items) ? payload.items[0] : null;
  if (!first) {
    throw new Error('Réponse vide du pipeline Edge IA.');
  }
  return first as EdgeIngestItemResponse;
}

/**
 * 2. Audio > 10 Mo : demande une URL présignée Cloudflare R2, envoie via Uppy (`@uppy/core` + `@uppy/xhr-upload`),
 *    puis déclenche la transcription `@cf/openai/whisper` depuis R2 dans le Worker.
 */
export async function uploadLargeAudioViaUppyR2(
  file: File,
  language = 'fr',
  onProgress?: (percent: number) => void
): Promise<{
  transcript: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  extractor: string;
}> {
  if (file.size > EDGE_R2_AUDIO_MAX_BYTES) {
    throw new Error(`Le fichier audio « ${file.name} » dépasse la limite maximale de 100 Mo.`);
  }

  // Étape A : obtenir l'URL présignée R2 sécurisée pour cet utilisateur
  const presignResp = await fetchWithEdgeAuth('/api/edge-ai/r2/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || 'audio/mpeg',
      sizeBytes: file.size,
    }),
  });
  const presignData: any = await presignResp.json().catch(() => ({}));
  if (!presignResp.ok || !presignData?.ok || !presignData?.uploadUrl || !presignData?.r2Key) {
    throw new Error(
      String(presignData?.error || 'Impossible de préparer l’envoi Cloudflare R2 pour cet audio.')
    );
  }

  // Étape B : upload binaire PUT direct vers Cloudflare R2 avec Uppy
  const uppy = new Uppy({
    autoProceed: false,
    allowMultipleUploadBatches: false,
    restrictions: {
      maxNumberOfFiles: 1,
      maxFileSize: EDGE_R2_AUDIO_MAX_BYTES,
    },
  });

  try {
    uppy.use(XHRUpload, {
      endpoint: String(presignData.uploadUrl),
      method: 'PUT',
      formData: false,
      withCredentials: false,
      timeout: 120_000,
      headers: {
        'Content-Type': String(presignData.mimeType || file.type || 'audio/mpeg'),
      },
    });

    if (onProgress) {
      uppy.on('upload-progress', (_file, progress) => {
        if (progress?.bytesTotal && progress.bytesTotal > 0) {
          onProgress(Math.min(99, Math.round((progress.bytesUploaded / progress.bytesTotal) * 100)));
        }
      });
    }

    uppy.addFile({
      name: String(presignData.fileName || file.name),
      type: String(presignData.mimeType || file.type || 'audio/mpeg'),
      data: file,
    });

    const uploadResult = await uppy.upload();
    if (!uploadResult || (uploadResult.failed && uploadResult.failed.length > 0)) {
      const failReason = uploadResult?.failed?.[0]?.error || 'Échec de l’envoi audio vers Cloudflare R2.';
      throw new Error(String(failReason));
    }
    onProgress?.(100);
  } finally {
    try {
      uppy.destroy();
    } catch {
      // ignore cleanup error
    }
  }

  // Étape C : lancer la transcription Whisper depuis R2 (nettoyage R2 automatique côté Worker)
  const transcribeResp = await fetchWithEdgeAuth('/api/edge-ai/r2/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      r2Key: String(presignData.r2Key),
      language,
    }),
  });
  const trData: any = await transcribeResp.json().catch(() => ({}));
  if (!transcribeResp.ok || !trData?.ok || !trData?.transcript) {
    throw new Error(
      String(trData?.error || 'Impossible de transcrire le fichier audio depuis Cloudflare R2.')
    );
  }

  return {
    transcript: String(trData.transcript),
    name: String(trData.name || file.name),
    mimeType: String(presignData.mimeType || file.type || 'audio/mpeg'),
    sizeBytes: Number(trData.sizeBytes || file.size),
    extractor: String(trData.extractor || '@cf/openai/whisper (R2)'),
  };
}

// ============================================================================
// 3. EXTRACTION VIDÉO 100 % CÔTÉ NAVIGATEUR VIA `@ffmpeg/ffmpeg`
//    (La vidéo n'est JAMAIS envoyée au Worker — uniquement l'audio extrait & keyframes)
// ============================================================================

let sharedFfmpegInstance: any = null;
let ffmpegLoadPromise: Promise<any> | null = null;

async function getBrowserFfmpeg(): Promise<any> {
  if (sharedFfmpegInstance) return sharedFfmpegInstance;
  if (ffmpegLoadPromise) return ffmpegLoadPromise;

  ffmpegLoadPromise = (async () => {
    const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
      import('@ffmpeg/ffmpeg'),
      import('@ffmpeg/util'),
    ]);
    const ffmpeg = new FFmpeg();
    // Version mono-thread ESM (fonctionne dans tous les navigateurs sans SharedArrayBuffer / COOP)
    const coreBase = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
    const [coreURL, wasmURL] = await Promise.all([
      toBlobURL(`${coreBase}/ffmpeg-core.js`, 'text/javascript'),
      toBlobURL(`${coreBase}/ffmpeg-core.wasm`, 'application/wasm'),
    ]);
    await ffmpeg.load({ coreURL, wasmURL });
    sharedFfmpegInstance = ffmpeg;
    return ffmpeg;
  })().catch((err) => {
    ffmpegLoadPromise = null;
    throw err;
  });

  return ffmpegLoadPromise;
}

function uint8ToBase64Client(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

async function probeVideoMetadataBrowser(
  file: File
): Promise<{ durationSec: number; width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 6000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('unreadable'));
      };
      video.src = objectUrl;
    });
    return {
      durationSec: Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 10) / 10 : 10,
      width: video.videoWidth || 1280,
      height: video.videoHeight || 720,
    };
  } catch {
    return { durationSec: 10, width: 1280, height: 720 };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Extrait dans le navigateur avec `@ffmpeg/ffmpeg` :
 * - La piste audio compressée (MP3 mono 16 kHz 48 kbps) prête pour `@cf/openai/whisper` (ou Uppy R2 si > 10 Mo)
 * - Jusqu'à `maxFrames` images clés JPEG prêtes pour le modèle Vision (`Uint8Array`)
 */
export async function extractVideoClientSideWithFfmpeg(
  file: File,
  maxFrames = 4,
  fallbackCanvasExtractor?: (
    file: File,
    maxFrames: number
  ) => Promise<{ frames: EdgeVideoExtractionFrame[]; durationSec: number; width: number; height: number }>
): Promise<EdgeClientVideoExtraction> {
  if (file.size > EDGE_VIDEO_CLIENT_MAX_BYTES) {
    throw new Error(`La vidéo « ${file.name} » dépasse la limite de 100 Mo.`);
  }

  const meta = await probeVideoMetadataBrowser(file);

  try {
    const [ffmpeg, { fetchFile }] = await Promise.all([
      getBrowserFfmpeg(),
      import('@ffmpeg/util'),
    ]);

    const extMatch = /\.([a-z0-9]{2,5})$/i.exec(file.name || '');
    const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const inputName = `in_${uid}.${ext}`;
    const audioOutName = `aud_${uid}.mp3`;
    const framePrefix = `fr_${uid}_`;

    const frames: EdgeVideoExtractionFrame[] = [];
    let audioFile: File | null = null;

    try {
      await ffmpeg.writeFile(inputName, await fetchFile(file));

      // 1) Extraction piste audio compacte (MP3 mono 16 kHz optimisé pour Whisper)
      try {
        const audioExit = await ffmpeg.exec([
          '-i',
          inputName,
          '-vn',
          '-ac',
          '1',
          '-ar',
          '16000',
          '-b:a',
          '48k',
          '-t',
          '600',
          audioOutName,
        ]);
        if (audioExit === 0) {
          const audioBytes = (await ffmpeg.readFile(audioOutName)) as Uint8Array;
          if (audioBytes && audioBytes.byteLength > 512) {
            const safeAudioCopy = new Uint8Array(audioBytes.byteLength);
            safeAudioCopy.set(audioBytes);
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'video';
            audioFile = new File([safeAudioCopy], `${baseName}_audio.mp3`, {
              type: 'audio/mpeg',
            });
          }
        }
      } catch {
        // Certaines vidéos n'ont pas de piste audio — on continue avec les images clés
      }

      // 2) Extraction des images clés JPEG (<= maxFrames)
      const count = meta.durationSec < 2 ? 1 : Math.min(maxFrames, Math.max(2, Math.ceil(meta.durationSec / 6)));
      const fps = Math.max(0.05, count / Math.max(1, meta.durationSec));
      try {
        const frameExit = await ffmpeg.exec([
          '-i',
          inputName,
          '-vf',
          `fps=${fps.toFixed(4)},scale='min(1120,iw)':-2`,
          '-frames:v',
          String(count),
          '-q:v',
          '4',
          `${framePrefix}%02d.jpg`,
        ]);
        if (frameExit === 0) {
          for (let i = 1; i <= count; i++) {
            const fname = `${framePrefix}${String(i).padStart(2, '0')}.jpg`;
            try {
              const rawImg = (await ffmpeg.readFile(fname)) as Uint8Array;
              if (rawImg && rawImg.byteLength > 128) {
                const ts = Math.round(((meta.durationSec * (i - 0.5)) / count) * 10) / 10;
                frames.push({
                  base64: `data:image/jpeg;base64,${uint8ToBase64Client(rawImg)}`,
                  mimeType: 'image/jpeg',
                  name: `${file.name}_t${Math.round(ts)}s.jpg`,
                  timestamp: Math.max(0, ts),
                });
              }
            } catch {
              break;
            }
          }
        }
      } catch {
        // fallback canvas ci-dessous si aucune frame extraite
      }

      if (frames.length === 0 && fallbackCanvasExtractor) {
        const fb = await fallbackCanvasExtractor(file, maxFrames).catch(() => null);
        if (fb?.frames?.length) {
          frames.push(...fb.frames);
        }
      }

      if (frames.length === 0 && !audioFile) {
        throw new Error('Aucune image clé ni piste audio n’a pu être extraite de cette vidéo.');
      }

      return {
        frames,
        audioFile,
        durationSec: meta.durationSec,
        width: meta.width,
        height: meta.height,
        engine: 'ffmpeg-wasm',
      };
    } finally {
      // Nettoyage mémoire virtuelle FFmpeg
      const toDelete = [inputName, audioOutName];
      for (let i = 1; i <= maxFrames + 1; i++) {
        toDelete.push(`${framePrefix}${String(i).padStart(2, '0')}.jpg`);
      }
      await Promise.all(
        toDelete.map((f) =>
          ffmpeg.deleteFile(f).catch(() => {
            // ignore missing temp file
          })
        )
      );
    }
  } catch (ffmpegErr) {
    // Secours navigateur sans jamais envoyer la vidéo brute au Worker
    if (fallbackCanvasExtractor) {
      const fb = await fallbackCanvasExtractor(file, maxFrames);
      return {
        frames: fb.frames,
        audioFile: null,
        durationSec: fb.durationSec,
        width: fb.width,
        height: fb.height,
        engine: 'html5-canvas',
      };
    }
    throw ffmpegErr;
  }
}
