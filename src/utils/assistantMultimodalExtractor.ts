/**
 * StudyCloud — Préparation Multimodale Rapide pour tous les Assistants IA
 * (MaintPro, Axio / StudyHR, Menu Moyennes, Boutique / Seller Center)
 *
 * Prend en charge en quelques millisecondes :
 * - Images (PNG, JPEG, WebP) haute netteté pour OCR / Vision tableaux manuscrits
 * - PDF (texte + rendu visuel automatique des pages scannées / illustrées `documentImages`)
 * - Documents Office & texte (DOCX, PPTX, XLSX, XLS, CSV, TXT, MD) avec images embarquées
 * - Audio (MP3, WAV, M4A, OGG, WEBM, AAC) prêt pour Whisper & SDK Création
 * - Vidéo (MP4, WEBM, MOV) avec extraction éclair de keyframes (`videoFrames`) + métadonnées
 */

import { extractDocumentDetails } from '../services/documentTextExtractor';
import {
  EDGE_DIRECT_AUDIO_MAX_BYTES,
  EDGE_R2_AUDIO_MAX_BYTES,
  EDGE_VIDEO_CLIENT_MAX_BYTES,
  extractVideoClientSideWithFfmpeg,
  ingestFileViaHonoEdge,
  uploadLargeAudioViaUppyR2,
} from '../services/edgeAiUploadService';

export type AssistantMediaKind = 'image' | 'file' | 'audio' | 'video';

export interface AssistantVisualFrame {
  base64: string;
  mimeType: string;
  name?: string;
  timestamp?: number;
}

export interface PreparedAssistantAttachment {
  id: string;
  name: string;
  kind: AssistantMediaKind;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
  previewUrl?: string;
  textContent?: string;
  documentImages?: AssistantVisualFrame[];
  videoFrames?: AssistantVisualFrame[];
  audioDataUrl?: string;
  audioMimeType?: string;
  visualPagesCount?: number;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;
const DOC_EXT_RE = /\.(pdf|docx|pptx|xlsx|xls|csv|txt|md)$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|m4a|ogg|webm|aac|opus)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)$/i;
const DANGEROUS_EXT_RE =
  /\.(exe|bat|cmd|ps1|sh|js|mjs|cjs|vbs|scr|msi|dll|php|py|rb|pl|html|htm|svg|xml|xlsm|docm|pptm|jar|apk|hta)(\.|$)/i;

export const ASSISTANT_MULTIMODAL_ACCEPT =
  '.png,.jpg,.jpeg,.webp,.pdf,.docx,.pptx,.xlsx,.xls,.csv,.txt,.md,.mp3,.wav,.m4a,.ogg,.aac,.mp4,.webm,.mov,image/png,image/jpeg,image/webp,application/pdf,audio/*,video/mp4,video/webm,video/quicktime';

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
    reader.readAsDataURL(blob);
  });
}

function approxDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  return Math.round((b64.length * 3) / 4);
}

export function detectAssistantAttachmentKind(file: File): AssistantMediaKind {
  const name = String(file.name || '').trim();
  const mime = String(file.type || '').toLowerCase();
  if (!name || DANGEROUS_EXT_RE.test(name)) {
    throw new Error(
      `Format non autorisé par sécurité (« ${name || 'fichier'} »). Les scripts, macros et exécutables sont bloqués.`
    );
  }
  if (mime.startsWith('image/') || IMAGE_EXT_RE.test(name)) {
    if (!IMAGE_EXT_RE.test(name) && !/^image\/(png|jpeg|jpg|webp)$/.test(mime)) {
      throw new Error('Seules les images PNG, JPEG et WebP sont acceptées.');
    }
    return 'image';
  }
  if (mime.startsWith('video/') || (VIDEO_EXT_RE.test(name) && !mime.startsWith('audio/'))) {
    return 'video';
  }
  if (mime.startsWith('audio/') || AUDIO_EXT_RE.test(name)) {
    return 'audio';
  }
  if (DOC_EXT_RE.test(name)) {
    return 'file';
  }
  throw new Error(
    `Format non pris en charge (« ${name} »). Formats acceptés : Images, PDF, Word, Excel, PowerPoint, CSV, TXT, Audio (MP3/WAV/M4A/OGG) et Vidéo (MP4/WEBM/MOV).`
  );
}

/**
 * Optimise une image pour la Vision IA (netteté OCR maximale en JPEG universel < 320 Ko pour réponse Cloudflare ultra-rapide).
 */
export async function compressImageForVisionFast(
  fileOrBlob: Blob,
  maxSide = 1200,
  maxBytes = 320_000
): Promise<{ dataUrl: string; mimeType: string; sizeBytes: number }> {
  const objectUrl = URL.createObjectURL(fileOrBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image illisible ou corrompue.'));
      el.src = objectUrl;
    });
    const ratio = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexte graphique indisponible.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.82;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    let bytes = approxDataUrlBytes(dataUrl);
    while (bytes > maxBytes && quality > 0.45) {
      quality -= 0.09;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      bytes = approxDataUrlBytes(dataUrl);
    }
    return { dataUrl, mimeType: 'image/jpeg', sizeBytes: bytes };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresse et normalise un dataUrl existant en JPEG propre (< 320 Ko, max 1200px)
 * afin d'éviter les timeouts / refus Cloudflare Vision sur les PNG/WebP lourds.
 */
export async function ensureCompactVisualDataUrl(
  dataUrl: string,
  maxSide = 1200,
  maxBytes = 320_000
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
  const isAlreadyCompactJpeg =
    dataUrl.startsWith('data:image/jpeg;base64,') && approxDataUrlBytes(dataUrl) <= maxBytes;
  if (isAlreadyCompactJpeg) return dataUrl;
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return dataUrl;
  }
  try {
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const res = await compressImageForVisionFast(blob, maxSide, maxBytes);
    return res.dataUrl;
  } catch {
    return dataUrl;
  }
}

/**
 * Extrait rapidement jusqu'à 4 images clés (keyframes JPEG) d'une vidéo locale côté navigateur (~1 seconde).
 */
export async function extractVideoKeyframesFast(
  file: File,
  maxFrames = 4
): Promise<{ frames: AssistantVisualFrame[]; durationSec: number; width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Délai dépassé lors de la lecture vidéo.')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Vidéo illisible ou codec non pris en charge par ce navigateur.'));
      };
      video.src = objectUrl;
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const count = duration < 2 ? 1 : Math.min(maxFrames, Math.max(2, Math.ceil(duration / 6)));
    const timestamps: number[] = [];
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? Math.min(0.4, duration * 0.25) : (duration * (i + 0.5)) / count;
      timestamps.push(Math.max(0.05, Math.min(duration - 0.05, t)));
    }

    const scale = Math.min(1, 1120 / Math.max(width, height));
    const cw = Math.max(1, Math.round(width * scale));
    const ch = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible pour la vidéo.');

    const frames: AssistantVisualFrame[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      await new Promise<void>((resolve) => {
        const tOut = window.setTimeout(() => resolve(), 2500);
        video.onseeked = () => {
          window.clearTimeout(tOut);
          resolve();
        };
        try {
          video.currentTime = ts;
        } catch {
          window.clearTimeout(tOut);
          resolve();
        }
      });
      ctx.drawImage(video, 0, 0, cw, ch);
      const jpegUrl = canvas.toDataURL('image/jpeg', 0.78);
      frames.push({
        base64: jpegUrl,
        mimeType: 'image/jpeg',
        name: `${file.name}_t${Math.round(ts)}s.jpg`,
        timestamp: Math.round(ts * 10) / 10,
      });
    }

    return { frames, durationSec: Math.round(duration * 10) / 10, width, height };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Prépare n'importe quel fichier (Image, PDF scanné/illustré, Office, Audio, Vidéo)
 * via l'architecture 100 % Cloudflare Workers Edge :
 *  - Hono multipart (`POST /api/edge-ai/ingest`) -> `env.AI.toMarkdown()` / `unpdf` / Vision Uint8Array / `@cf/openai/whisper`
 *  - Audio > 10 Mo -> URL présignée Cloudflare R2 + Uppy (`@uppy/core` + `@uppy/xhr-upload`)
 *  - Vidéo -> JAMAIS envoyée au Worker ; extraction audio + images clés côté navigateur avec `@ffmpeg/ffmpeg`
 */
export async function prepareAssistantAttachmentFast(file: File): Promise<PreparedAssistantAttachment> {
  if (!file || file.size === 0) {
    throw new Error(`Le fichier « ${file?.name || 'sans nom'} » est vide.`);
  }
  const kind = detectAssistantAttachmentKind(file);
  const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  // 1. IMAGES : compression nette -> validation Edge Hono (magic bytes + Uint8Array/Base64 Vision)
  if (kind === 'image') {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error(`L'image « ${file.name} » dépasse 15 Mo.`);
    }
    const compressed = await compressImageForVisionFast(file);
    let finalDataUrl = compressed.dataUrl;
    let finalMime = compressed.mimeType;
    let finalSize = compressed.sizeBytes;

    try {
      const resp = await fetch(compressed.dataUrl);
      const blob = await resp.blob();
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      const compactFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
      const ingested = await ingestFileViaHonoEdge(compactFile);
      if (ingested.dataUrl && ingested.dataUrl.startsWith('data:image/')) {
        finalDataUrl = ingested.dataUrl;
        finalMime = ingested.mimeType || 'image/jpeg';
        finalSize = ingested.sizeBytes || compressed.sizeBytes;
      }
    } catch {
      // Secours local si hors-ligne temporaire : l'image compressée est déjà prête en base64 -> Uint8Array côté Worker
    }

    return {
      id,
      name: file.name,
      kind: 'image',
      mimeType: finalMime,
      sizeBytes: finalSize,
      dataUrl: finalDataUrl,
      previewUrl: finalDataUrl,
    };
  }

  // 2. AUDIO : <= 10 Mo -> Hono multipart + @cf/openai/whisper ; > 10 Mo -> Uppy + URL présignée Cloudflare R2
  if (kind === 'audio') {
    if (file.size > EDGE_R2_AUDIO_MAX_BYTES) {
      throw new Error(`Le fichier audio « ${file.name} » dépasse la limite maximale de 100 Mo.`);
    }

    if (file.size > EDGE_DIRECT_AUDIO_MAX_BYTES) {
      const r2Tr = await uploadLargeAudioViaUppyR2(file, 'fr');
      return {
        id,
        name: file.name,
        kind: 'audio',
        mimeType: r2Tr.mimeType || file.type || 'audio/mpeg',
        sizeBytes: file.size,
        textContent: `[Transcription audio Whisper via Cloudflare R2 — ${file.name}]\n${r2Tr.transcript}`,
      };
    }

    try {
      const ingested = await ingestFileViaHonoEdge(file, 'fr');
      if (ingested.transcript && ingested.transcript.trim()) {
        return {
          id,
          name: file.name,
          kind: 'audio',
          mimeType: ingested.mimeType || file.type || 'audio/mpeg',
          sizeBytes: file.size,
          textContent: `[Transcription audio Whisper Edge — ${file.name}]\n${ingested.transcript.trim()}`,
        };
      }
    } catch (err: any) {
      // Si le serveur signale 413 AUDIO_REQUIRES_R2_PRESIGN, bascule directe vers Uppy R2
      if (err?.requiresR2Presign || err?.code === 'AUDIO_REQUIRES_R2_PRESIGN') {
        const r2Tr = await uploadLargeAudioViaUppyR2(file, 'fr');
        return {
          id,
          name: file.name,
          kind: 'audio',
          mimeType: r2Tr.mimeType || file.type || 'audio/mpeg',
          sizeBytes: file.size,
          textContent: `[Transcription audio Whisper via Cloudflare R2 — ${file.name}]\n${r2Tr.transcript}`,
        };
      }
      // Si fichier <= 4 Mo et erreur transitoire, envoi fallback pour transcription côté /assist
      if (file.size <= 4 * 1024 * 1024) {
        const dataUrl = await readBlobAsDataUrl(file);
        return {
          id,
          name: file.name,
          kind: 'audio',
          mimeType: file.type || 'audio/mpeg',
          sizeBytes: file.size,
          dataUrl,
        };
      }
      throw err;
    }

    throw new Error(`Impossible de transcrire le fichier audio « ${file.name} ».`);
  }

  // 3. VIDÉO : JAMAIS envoyée au Worker — extraction audio + keyframes côté navigateur avec @ffmpeg/ffmpeg
  if (kind === 'video') {
    if (file.size > EDGE_VIDEO_CLIENT_MAX_BYTES) {
      throw new Error(`La vidéo « ${file.name} » dépasse la limite de 100 Mo.`);
    }

    const extracted = await extractVideoClientSideWithFfmpeg(file, 4, async (f, max) => {
      const fb = await extractVideoKeyframesFast(f, max);
      return {
        frames: fb.frames.map((fr, idx) => ({
          base64: fr.base64,
          mimeType: fr.mimeType,
          name: fr.name || `${f.name}_frame_${idx + 1}.jpg`,
          timestamp: typeof fr.timestamp === 'number' ? fr.timestamp : idx * 3,
        })),
        durationSec: fb.durationSec,
        width: fb.width,
        height: fb.height,
      };
    });

    let audioTranscript = '';
    if (extracted.audioFile && extracted.audioFile.size > 512) {
      try {
        if (extracted.audioFile.size > EDGE_DIRECT_AUDIO_MAX_BYTES) {
          const r2Tr = await uploadLargeAudioViaUppyR2(extracted.audioFile, 'fr');
          audioTranscript = r2Tr.transcript.trim();
        } else {
          const tr = await ingestFileViaHonoEdge(extracted.audioFile, 'fr');
          audioTranscript = String(tr.transcript || '').trim();
        }
      } catch {
        // Si la vidéo n'a pas de parole intelligible, on conserve tout de même les keyframes extraites
      }
    }

    const summaryParts = [
      `Vidéo « ${file.name} » — Durée : ${extracted.durationSec}s · Résolution : ${extracted.width}x${extracted.height} · ${extracted.frames.length} images clés extraites côté navigateur (${extracted.engine}).`,
    ];
    if (audioTranscript) {
      summaryParts.push(`[Transcription audio extraite de la vidéo]\n${audioTranscript}`);
    }

    return {
      id,
      name: file.name,
      kind: 'video',
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
      previewUrl: extracted.frames[0]?.base64,
      videoFrames: extracted.frames.length > 0 ? extracted.frames : undefined,
      visualPagesCount: extracted.frames.length || undefined,
      textContent: summaryParts.join('\n\n'),
    };
  }

  // 4. DOCUMENTS (PDF, DOCX, PPTX, XLSX, XLS, CSV, TXT, MD)
  //    Voie principale 100 % Edge : Hono multipart -> env.AI.toMarkdown() + secours Edge unpdf
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(`Le document « ${file.name} » dépasse la limite de 15 Mo.`);
  }
  const isPdf = file.type.includes('pdf') || file.name.toLowerCase().endsWith('.pdf');

  let edgeMarkdown = '';
  try {
    const ingested = await ingestFileViaHonoEdge(file, 'fr');
    edgeMarkdown = String(ingested.markdown || '').trim().slice(0, 24_000);
  } catch {
    // Secours local ci-dessous si erreur réseau transitoire
  }

  let cleanText = edgeMarkdown;
  const compactDocImages: AssistantVisualFrame[] = [];

  // Si le document est un PDF scanné (peu ou pas de texte Markdown extrait) ou si l'extraction Edge n'a rien renvoyé,
  // on complète avec l'extracteur local (qui rend aussi les pages PDF scannées en images Vision).
  if (!cleanText || (isPdf && cleanText.length < 80)) {
    try {
      const details = await extractDocumentDetails({
        id,
        name: file.name,
        type: file.type || (isPdf ? 'application/pdf' : 'application/octet-stream'),
        file,
        blob: file,
        _needsCanvas: isPdf,
      });

      if (!cleanText) {
        const rawText = String(details.textContent || '').trim();
        cleanText =
          rawText.startsWith('[Document PDF') && rawText.length < 180 ? '' : rawText.slice(0, 24_000);
      }

      const rawDocImages = Array.isArray(details.documentImages) ? details.documentImages.slice(0, 5) : [];
      for (let i = 0; i < rawDocImages.length; i++) {
        const di = rawDocImages[i];
        if (!di?.base64) continue;
        const normalized = di.base64.startsWith('data:')
          ? di.base64
          : `data:${di.mimeType || 'image/jpeg'};base64,${di.base64}`;
        const compact = await ensureCompactVisualDataUrl(normalized, 1280, 750_000);
        compactDocImages.push({
          base64: compact,
          mimeType: 'image/jpeg',
          name: di.name || `${file.name} — Page ${i + 1}`,
        });
      }
    } catch {
      // Si cleanText existe déjà depuis Edge toMarkdown/unpdf, on continue sereinement
    }
  }

  if (!cleanText && compactDocImages.length === 0) {
    throw new Error(
      `Aucun contenu exploitable n'a pu être extrait de « ${file.name} ». Essayez d'importer une capture d'écran ou un PDF lisible.`
    );
  }

  return {
    id,
    name: file.name,
    kind: 'file',
    mimeType: file.type || (isPdf ? 'application/pdf' : 'text/plain'),
    sizeBytes: file.size,
    textContent: cleanText || undefined,
    documentImages: compactDocImages.length > 0 ? compactDocImages : undefined,
    previewUrl: compactDocImages[0]?.base64,
    visualPagesCount: compactDocImages.length || undefined,
  };
}

/**
 * Extrait les images (captures d'écran, images copiées) et fichiers collés depuis le presse-papiers (Ctrl+V / Cmd+V).
 * Donne automatiquement un nom propre avec extension valide aux images collées sans nom afin que la validation serveur les accepte toujours.
 */
export function extractFilesFromClipboard(clipboardData: DataTransfer | null | undefined): File[] {
  if (!clipboardData) return [];
  const rawFiles: File[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (f: File | null) => {
    if (!f || f.size === 0) return;
    const dedupeKey = `${f.name}::${f.type}::${f.size}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    rawFiles.push(f);
  };

  if (clipboardData.items && clipboardData.items.length > 0) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item && item.kind === 'file') {
        pushUnique(item.getAsFile());
      }
    }
  }

  if (rawFiles.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      pushUnique(clipboardData.files[i]);
    }
  }

  const now = new Date();
  const stamp = `${String(now.getHours()).padStart(2, '0')}h${String(now.getMinutes()).padStart(2, '0')}m${String(now.getSeconds()).padStart(2, '0')}`;

  return rawFiles.map((file, idx) => {
    const trimmedName = (file.name || '').trim();
    const isGenericImageName =
      !trimmedName ||
      /^image(\.[a-z0-9]+)?$/i.test(trimmedName) ||
      /^blob(\.[a-z0-9]+)?$/i.test(trimmedName) ||
      /^pasted/i.test(trimmedName);

    if (file.type.startsWith('image/') && isGenericImageName) {
      const extFromMime =
        file.type === 'image/jpeg' || file.type === 'image/jpg'
          ? 'jpg'
          : file.type === 'image/webp'
            ? 'webp'
            : file.type === 'image/gif'
              ? 'gif'
              : 'png';
      const suffix = rawFiles.length > 1 ? `_${idx + 1}` : '';
      const cleanName = `Capture_${stamp}${suffix}.${extFromMime}`;
      return new File([file], cleanName, {
        type: file.type || `image/${extFromMime}`,
        lastModified: file.lastModified || Date.now(),
      });
    }

    if (!trimmedName || !trimmedName.includes('.')) {
      const mimeExt = file.type.includes('pdf')
        ? 'pdf'
        : file.type.includes('png')
          ? 'png'
          : file.type.includes('jpeg')
            ? 'jpg'
            : file.type.includes('webp')
              ? 'webp'
              : file.type.includes('plain')
                ? 'txt'
                : 'bin';
      return new File([file], `Fichier_${stamp}_${idx + 1}.${mimeExt}`, {
        type: file.type || 'application/octet-stream',
        lastModified: file.lastModified || Date.now(),
      });
    }

    return file;
  });
}
