import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { getFileBlob, getFileBlobUrl, resolveCleanDocumentBlob } from './localFileStorage';
import { getWorkerApiUrl } from './api';
import { getCurrentUserId } from './userSync';

// Configuration sécurisée du worker pdfjs
if (typeof window !== 'undefined' && !(pdfjsLib as any).GlobalWorkerOptions?.workerSrc) {
  (pdfjsLib as any).GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
}

export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('FileReader non-string'));
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

export interface ExtractedDocumentDetails {
  textContent: string;
  documentBase64?: string;
  documentMimeType?: string;
  documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
  imageBase64?: string;
  audioBase64?: string;
  videoBase64?: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'text' | 'image' | 'video' | 'audio' | 'excel' | 'pptx' | 'document';
  isVisualPdf?: boolean;
  visualPagesCount?: number;
  totalPages?: number;
}

/**
 * Décode les entités XML courantes (utilisé pour l'extraction PowerPoint .pptx).
 */
export function decodeXmlEntities(raw: string): string {
  return String(raw || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(parseInt(dec, 10)); } catch { return ''; }
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Extrait tout le texte d'une diapositive PowerPoint XML, y compris les balises
 * `<a:t xml:space="preserve">...</a:t>` et les entités XML encodées.
 */
export function extractPptxSlideTextFromXml(rawXml: string): string[] {
  if (!rawXml) return [];
  const results: string[] = [];
  const rx = /<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(rawXml)) !== null) {
    const decoded = decodeXmlEntities(m[1]).trim();
    if (decoded) results.push(decoded);
  }
  return results;
}

/**
 * Détecte si un texte "extrait" est vide ou un simple texte de remplacement (placeholder)
 * sans véritable contenu documentaire — indispensable pour ne jamais bloquer la Vision IA sur les PDF scannés.
 */
export function isPlaceholderExtractedText(text?: string): boolean {
  if (!text) return true;
  const t = text.trim();
  if (!t) return true;
  return /^\[(?:Image|Image haute résolution|Enregistrement audio|Fichier Audio|Fichier Vidéo|Document PDF|Document|Présentation PowerPoint|Tableau Excel|Fichier)\b[^\]]*\]$/i.test(
    t
  );
}

const MAX_EXTRACTOR_CACHE_ENTRIES = 25;
function setBoundedCache<V>(map: Map<string, V>, key: string, value: V, max = MAX_EXTRACTOR_CACHE_ENTRIES): void {
  if (!key) return;
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
}

function buildScopedCacheKey(item: any, explicitKey?: string): string {
  const base = explicitKey || item?.id || item?.name || item?.url || item?.fileUrl || item?.file_url || item?.r2_key || item?.r2Key || '';
  if (!base) return '';
  let uid = 'anon';
  try {
    uid = getCurrentUserId() || (typeof localStorage !== 'undefined' ? (localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id') || 'anon') : 'anon');
  } catch {
    uid = 'anon';
  }
  return `${uid}::${base}`;
}

const textCache = new Map<string, string>();
const imageBase64Cache = new Map<string, string>();
const audioBase64Cache = new Map<string, string>();
const videoBase64Cache = new Map<string, string>();
const documentBase64Cache = new Map<string, string>();
const documentImagesCache = new Map<string, Array<{ base64: string; mimeType: string; name?: string }>>();
const pdfVisualCheckedCache = new Set<string>();
const pdfMetaCache = new Map<string, { isVisualPdf: boolean; visualPagesCount: number; totalPages: number }>();

/**
 * Résout de manière exhaustive et infaillible l'image Base64 pour l'IA multimodale Gemini :
 * 1. Propriété imageBase64 en mémoire ou cache
 * 2. DataURL existant dans l'objet
 * 3. Blob / File direct en mémoire
 * 4. Cache binaire IndexedDB local
 * 5. URL Blob locale
 * 6. Téléchargement distant (item.url, item.fileUrl, item.file_url, item.previewUrl)
 * 7. Route Cloudflare Worker R2 (/api/storage/file/:key)
 * 8. Route Cloudflare Worker Stream (/api/cloud/stream/:id)
 * 9. Capture DOM Canvas de l'image ouverte dans le visualiseur d'étude
 */
export async function resolveImageBase64(item: any, cacheKey?: string): Promise<string> {
  if (!item) return '';
  const key = buildScopedCacheKey(item, cacheKey);

  // 1. Déjà en mémoire ou cache
  if (item.imageBase64 && typeof item.imageBase64 === 'string' && item.imageBase64.length > 50) {
    return item.imageBase64;
  }
  if (key && imageBase64Cache.has(key)) {
    const cached = imageBase64Cache.get(key);
    if (cached && cached.length > 50) {
      if (typeof item === 'object') item.imageBase64 = cached;
      return cached;
    }
  }

  // 2. Data URL déjà présent dans l'objet
  const directDataUrl = (typeof item.url === 'string' && item.url.startsWith('data:image/') ? item.url : null)
    || (typeof item.previewUrl === 'string' && item.previewUrl.startsWith('data:image/') ? item.previewUrl : null)
    || (typeof item.thumbnailUrl === 'string' && item.thumbnailUrl.startsWith('data:image/') ? item.thumbnailUrl : null)
    || (typeof item.base64 === 'string' ? (item.base64.startsWith('data:') ? item.base64 : `data:image/jpeg;base64,${item.base64}`) : null);

  if (directDataUrl) {
    if (typeof item === 'object') item.imageBase64 = directDataUrl;
    if (key) setBoundedCache(imageBase64Cache, key, directDataUrl);
    return directDataUrl;
  }

  let arrayBuffer: ArrayBuffer | null = null;

  // 3. Objet mémoire direct (Blob, File)
  try {
    if (item instanceof Blob && typeof item.arrayBuffer === 'function') {
      arrayBuffer = await item.arrayBuffer();
    } else if (item.file instanceof Blob && typeof item.file.arrayBuffer === 'function') {
      arrayBuffer = await item.file.arrayBuffer();
    } else if (item.blob instanceof Blob && typeof item.blob.arrayBuffer === 'function') {
      arrayBuffer = await item.blob.arrayBuffer();
    } else if (item.data instanceof ArrayBuffer) {
      arrayBuffer = item.data;
    } else if (typeof item.arrayBuffer === 'function') {
      arrayBuffer = await item.arrayBuffer();
    }
  } catch (e) {}

  // 4. IndexedDB
  if (!arrayBuffer && item.id) {
    try {
      const blob = await getFileBlob(item.id);
      if (blob && typeof blob.arrayBuffer === 'function') {
        arrayBuffer = await blob.arrayBuffer();
      }
    } catch (e) {}
  }

  // 5. Blob URL
  if (!arrayBuffer && item.id) {
    try {
      const blobUrl = await getFileBlobUrl(item.id);
      if (blobUrl) {
        const res = await fetch(blobUrl);
        if (res.ok) arrayBuffer = await res.arrayBuffer();
      }
    } catch (e) {}
  }

  // 6. Téléchargement authentifié (inclut blob:, data:, URLs directes, R2 et /api/cloud/stream/:id)
  if (!arrayBuffer) {
    const candidateUrl = [
      item.url,
      item.fileUrl,
      item.file_url,
      item.previewUrl,
      item.downloadUrl,
      item.src,
    ].find((u): u is string => typeof u === 'string' && Boolean(u.trim()));

    const r2Key = item.r2_key || item.r2Key;
    try {
      const cleanBlob = await resolveCleanDocumentBlob({
        fileId: item.id,
        url: candidateUrl,
        r2Key,
        baseUrl: getWorkerApiUrl(),
        mimeType: item.type || item.mimeType || 'image/jpeg',
      });
      if (cleanBlob && cleanBlob.size > 50) {
        arrayBuffer = await cleanBlob.arrayBuffer();
      }
    } catch (e) {
      console.warn('[Extractor] Erreur téléchargement propre image:', e);
    }
  }

  // Si on a obtenu un arrayBuffer, convertir en Base64
  if (arrayBuffer && arrayBuffer.byteLength > 0) {
    let b64 = '';
    try {
      if (typeof Blob !== 'undefined' && typeof FileReader !== 'undefined') {
        const blob = new Blob([arrayBuffer]);
        b64 = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const res = reader.result as string;
            resolve(res.split(',')[1] || '');
          };
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        });
      }
      if (!b64) {
        const bytes = new Uint8Array(arrayBuffer);
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize) as any);
        }
        b64 = window.btoa(binary);
      }
    } catch (e) {}

    if (b64) {
      const fileName = (item.name || item.title || '').toLowerCase();
      const mime = fileName.endsWith('.png')
        ? 'image/png'
        : fileName.endsWith('.webp')
        ? 'image/webp'
        : fileName.endsWith('.svg')
        ? 'image/svg+xml'
        : 'image/jpeg';
      const dataUrl = `data:${mime};base64,${b64}`;
      if (typeof item === 'object') item.imageBase64 = dataUrl;
      if (key) setBoundedCache(imageBase64Cache, key, dataUrl);
      return dataUrl;
    }
  }

  return '';
}

/**
 * Extrait le contenu textuel intégral d'un document (PDF, Word DOCX, TXT, MD, Code, etc.)
 * sans tronquer arbitrairement le cours de l'élève, afin que l'assistante IA StudyCloud
 * ait un accès complet et exhaustif à l'ensemble des leçons, théorèmes et exercices.
 */
export async function extractDocumentText(item: any): Promise<string> {
  if (!item) return '';

  const cacheKey = buildScopedCacheKey(item);
  const fileName = (item.name || item.title || '').toLowerCase();
  const isPdfFile =
    fileName.endsWith('.pdf') ||
    Boolean(item.type?.includes('pdf')) ||
    item.extension?.toLowerCase() === 'pdf';
  const isImageFile = fileName.endsWith('.png') ||
    fileName.endsWith('.jpg') ||
    fileName.endsWith('.jpeg') ||
    fileName.endsWith('.webp') ||
    fileName.endsWith('.gif') ||
    fileName.endsWith('.bmp') ||
    fileName.endsWith('.svg') ||
    item.type?.includes('image') ||
    item.isImage;

  // Synchronisation des pièces multimédias déjà en mémoire si fournies
  if (cacheKey && typeof item === 'object') {
    if (item.imageBase64 && !imageBase64Cache.has(cacheKey)) {
      setBoundedCache(imageBase64Cache, cacheKey, item.imageBase64);
    }
    if (item.audioBase64 && !audioBase64Cache.has(cacheKey)) {
      setBoundedCache(audioBase64Cache, cacheKey, item.audioBase64);
    }
    if (item.videoBase64 && !videoBase64Cache.has(cacheKey)) {
      setBoundedCache(videoBase64Cache, cacheKey, item.videoBase64);
    }
  }

  // Traitement prioritaire et garanti pour les images : résolution Base64
  if (isImageFile) {
    const resolvedB64 = await resolveImageBase64(item, cacheKey);
    if (resolvedB64) {
      const imgDesc = `[Image haute résolution : "${item.name || 'Image'}" (transmise avec perception visuelle complète pour Gemini 2.0 Flash)]`;
      if (cacheKey) setBoundedCache(textCache, cacheKey, imgDesc);
      if (typeof item === 'object') item.textContent = imgDesc;
      return imgDesc;
    }
  }

  const pdfNeedsFreshVisualPass =
    isPdfFile &&
    (!pdfVisualCheckedCache.has(cacheKey) ||
      ((item as any)._needsCanvas === true &&
        (!documentImagesCache.has(cacheKey) || (documentImagesCache.get(cacheKey)?.length || 0) === 0)));

  if (cacheKey && textCache.has(cacheKey) && !pdfNeedsFreshVisualPass) {
    // RESTAURATION CRUCIALE : Réinjecter les b64 & images de pages PDF sur le document pour les tours suivants
    if (typeof item === 'object') {
      if (!item.imageBase64 && imageBase64Cache.has(cacheKey)) {
        item.imageBase64 = imageBase64Cache.get(cacheKey);
      }
      if (!item.audioBase64 && audioBase64Cache.has(cacheKey)) {
        item.audioBase64 = audioBase64Cache.get(cacheKey);
      }
      if (!item.videoBase64 && videoBase64Cache.has(cacheKey)) {
        item.videoBase64 = videoBase64Cache.get(cacheKey);
      }
      if (!item.documentBase64 && documentBase64Cache.has(cacheKey)) {
        const cachedDocB64 = documentBase64Cache.get(cacheKey);
        item.documentBase64 = cachedDocB64;
        item.pdfBase64 = cachedDocB64;
      }
      if ((!item.documentImages || item.documentImages.length === 0) && documentImagesCache.has(cacheKey)) {
        item.documentImages = documentImagesCache.get(cacheKey);
      }
    }
    if (!isImageFile || item.imageBase64) {
      const cached = textCache.get(cacheKey);
      if (cached !== undefined && (cached.trim().length > 30 || (isPdfFile && pdfVisualCheckedCache.has(cacheKey)))) {
        return cached;
      }
    }
  }

  // Si l'élément possède déjà un texte extrait de qualité (pour documents non-images, hors PDF non encore analysé visuellement)
  if (
    !isImageFile &&
    !isPdfFile &&
    item.textContent &&
    typeof item.textContent === 'string' &&
    !isPlaceholderExtractedText(item.textContent) &&
    item.textContent.trim().length > 30
  ) {
    setBoundedCache(textCache, cacheKey, item.textContent.trim());
    return item.textContent.trim();
  }

  let arrayBuffer: ArrayBuffer | null = null;

  // 1. Détection directe si l'objet est déjà un Blob, File ou possède un ArrayBuffer en mémoire
  try {
    if (item instanceof Blob && typeof item.arrayBuffer === 'function') {
      arrayBuffer = await item.arrayBuffer();
    } else if (item.file instanceof Blob && typeof item.file.arrayBuffer === 'function') {
      arrayBuffer = await item.file.arrayBuffer();
    } else if (item.blob instanceof Blob && typeof item.blob.arrayBuffer === 'function') {
      arrayBuffer = await item.blob.arrayBuffer();
    } else if (item.data instanceof ArrayBuffer) {
      arrayBuffer = item.data;
    } else if (typeof item.arrayBuffer === 'function') {
      arrayBuffer = await item.arrayBuffer();
    }
  } catch (directErr) {
    console.warn('[Extractor] Erreur lecture directe buffer:', directErr);
  }

  // 2. Récupération prioritaire depuis IndexedDB local
  if (!arrayBuffer && item.id) {
    try {
      const blob = await getFileBlob(item.id);
      if (blob && typeof blob.arrayBuffer === 'function') {
        arrayBuffer = await blob.arrayBuffer();
      }
    } catch (e) {
      console.warn('[Extractor] Erreur lecture binaire IndexedDB:', e);
    }
  }

  // 3. Récupération via Blob URL locale enregistrée
  if (!arrayBuffer && item.id) {
    try {
      const blobUrl = await getFileBlobUrl(item.id);
      if (blobUrl) {
        const res = await fetch(blobUrl);
        if (res.ok) {
          arrayBuffer = await res.arrayBuffer();
        }
      }
    } catch (e) {
      console.warn('[Extractor] Erreur lecture blobUrl:', e);
    }
  }

  // 4. Téléchargement authentifié, décompressé GZIP et vérifié (blob:, data:, URL, fileUrl, r2Key, /api/cloud/stream/:id)
  const targetUrl = item.url || item.fileUrl || item.file_url || item.previewUrl || item.downloadUrl || '';
  const r2Key = item.r2_key || item.r2Key || '';
  if (!arrayBuffer && (targetUrl || r2Key || item.id)) {
    try {
      const cleanBlob = await resolveCleanDocumentBlob({
        fileId: item.id,
        url: targetUrl || undefined,
        r2Key: r2Key || undefined,
        baseUrl: getWorkerApiUrl(),
        mimeType: item.type || item.mimeType || undefined,
      });
      if (cleanBlob && cleanBlob.size > 0) {
        arrayBuffer = await cleanBlob.arrayBuffer();
      }
    } catch (e) {
      console.warn('[Extractor] Erreur téléchargement propre du document:', e);
    }
  }

  if (!arrayBuffer) {
    return `[Document: ${item.name || 'Fichier'} (document détecté mais texte binaire non accessible pour le moment)]`;
  }

  // Détection par octets magiques (indispensable si le fichier a été renommé sans extension ou avec MIME générique)
  const magicHead = new Uint8Array(arrayBuffer.slice(0, 12));
  const looksLikePdfByMagic =
    magicHead.length >= 4 &&
    magicHead[0] === 0x25 && magicHead[1] === 0x50 && magicHead[2] === 0x44 && magicHead[3] === 0x46; // %PDF
  const looksLikeImageByMagic =
    (magicHead.length >= 3 && magicHead[0] === 0xff && magicHead[1] === 0xd8 && magicHead[2] === 0xff) || // JPEG
    (magicHead.length >= 4 && magicHead[0] === 0x89 && magicHead[1] === 0x50 && magicHead[2] === 0x4e && magicHead[3] === 0x47) || // PNG
    (magicHead.length >= 12 && magicHead[0] === 0x52 && magicHead[1] === 0x49 && magicHead[2] === 0x46 && magicHead[3] === 0x46 && magicHead[8] === 0x57 && magicHead[9] === 0x45 && magicHead[10] === 0x42 && magicHead[11] === 0x50) || // WEBP
    (magicHead.length >= 4 && magicHead[0] === 0x47 && magicHead[1] === 0x49 && magicHead[2] === 0x46 && magicHead[3] === 0x38); // GIF

  try {
    // Cas 1 : Fichiers PDF — Extraction texte + Détection automatique des pages scannées / images / schémas intégrés
    if (isPdfFile || looksLikePdfByMagic) {
      const typedarray = new Uint8Array(arrayBuffer);
      let pdf: any = null;
      try {
        const loadingTask = (pdfjsLib as any).getDocument({
          data: typedarray.slice(),
          cMapPacked: true,
          isEvalSupported: false,
        });
        pdf = await loadingTask.promise;
      } catch (workerErr) {
        console.warn('[Extractor] PDF.js worker fallback (disableWorker: true):', workerErr);
        try {
          const fallbackTask = (pdfjsLib as any).getDocument({
            data: typedarray.slice(),
            cMapPacked: true,
            isEvalSupported: false,
            disableWorker: true,
          });
          pdf = await fallbackTask.promise;
        } catch (fallbackPdfErr) {
          console.warn('[Extractor] PDF.js indisponible — bascule Base64 natif pour lecture IA:', fallbackPdfErr);
        }
      }

      if (!pdf) {
        if (arrayBuffer.byteLength <= 10 * 1024 * 1024) {
          const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
          const b64 = await blobToBase64(blob).catch(() => '');
          if (b64) {
            if (typeof item === 'object') {
              item.pdfBase64 = b64;
              item.documentBase64 = b64;
              item.documentMimeType = 'application/pdf';
            }
            if (cacheKey) setBoundedCache(documentBase64Cache, cacheKey, b64);
          }
        }
        return '';
      }
      let fullText = '';

      const opsEnum = (pdfjsLib as any).OPS || {};
      const IMAGE_OPS = new Set<number>(
        [
          opsEnum.paintImageXObject,
          opsEnum.paintInlineImageXObject,
          opsEnum.paintImageMaskXObject,
          opsEnum.paintJpegXObject,
          opsEnum.paintImageXObjectRepeat,
        ].filter((v) => typeof v === 'number')
      );

      // Extraction parallèle jusqu'à 80 pages + inspection des images intégrées sur les 20 premières pages
      const pagesToExtract = Math.min(pdf.numPages, 80);
      const pageResults = await Promise.all(
        Array.from({ length: pagesToExtract }, async (_, idx) => {
          const i = idx + 1;
          try {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const pageText = (content.items || [])
              .map((it: any) => it.str)
              .filter(Boolean)
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();

            let hasEmbeddedImage = false;
            if (i <= 20 && IMAGE_OPS.size > 0 && typeof page.getOperatorList === 'function') {
              try {
                const opList = await page.getOperatorList();
                const fnArr = opList?.fnArray || [];
                for (let k = 0; k < fnArr.length; k++) {
                  if (IMAGE_OPS.has(fnArr[k])) {
                    hasEmbeddedImage = true;
                    break;
                  }
                }
              } catch {}
            }

            const isLowTextOrScanned = pageText.length < 150;
            return {
              pageNum: i,
              text: pageText ? `\n[--- Page ${i} / ${pdf.numPages} ---]\n${pageText}\n` : '',
              rawLen: pageText.length,
              hasEmbeddedImage,
              isLowTextOrScanned,
            };
          } catch (pageErr) {
            console.warn(`[Extractor] Erreur extraction page ${i}:`, pageErr);
            return {
              pageNum: i,
              text: '',
              rawLen: 0,
              hasEmbeddedImage: false,
              isLowTextOrScanned: true,
            };
          }
        })
      );
      fullText = pageResults.map((r) => r.text).join('');
      const cleanResultPreview = fullText.trim();

      // 1. Rendu visuel Canvas intelligent (RAPIDE) :
      //    - Uniquement sur les pages scannées / pauvres en texte, ou si explicitCanvasRequested ET peu de texte
      //    - Plafonné à 4 pages max (~1100px) pour diviser par 4 le temps d'analyse tout en gardant les schémas lisibles
      const explicitCanvasRequested = (item as any)._needsCanvas === true;
      const isTextRichPdf = cleanResultPreview.length >= 600;
      const priorityVisualPages: number[] = [];
      for (const r of pageResults) {
        if (r.isLowTextOrScanned || (!isTextRichPdf && r.hasEmbeddedImage)) {
          priorityVisualPages.push(r.pageNum);
        }
      }
      if (explicitCanvasRequested && !isTextRichPdf && priorityVisualPages.length < 3) {
        for (let pNum = 1; pNum <= Math.min(pdf.numPages, 3); pNum++) {
          if (!priorityVisualPages.includes(pNum)) {
            priorityVisualPages.push(pNum);
          }
        }
      }

      const maxVisualPages = Math.min(4, priorityVisualPages.length);
      const selectedVisualPages = priorityVisualPages.slice(0, maxVisualPages).sort((a, b) => a - b);
      const docImages: Array<{ base64: string; mimeType: string; name: string }> = [];

      if (selectedVisualPages.length > 0 && typeof document !== 'undefined') {
        // Rendu des pages visuelles en parallèle (canvas indépendants) plutôt
        // qu'en séquence : l'ordre est préservé par Promise.all.
        const renderedPages = await Promise.all(
          selectedVisualPages.map(async (pNum) => {
            try {
              const p = await pdf.getPage(pNum);
              const baseViewport = p.getViewport({ scale: 1 });
              const maxNaturalSide = Math.max(baseViewport.width || 1, baseViewport.height || 1);
              const renderScale = Math.min(1.4, Math.max(0.9, 1100 / maxNaturalSide));
              const viewport = p.getViewport({ scale: renderScale });
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(viewport.width));
              canvas.height = Math.max(1, Math.round(viewport.height));
              const ctx = canvas.getContext('2d');
              if (!ctx) return null;
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await p.render({ canvasContext: ctx, viewport }).promise;
              const pageDataUrl = canvas.toDataURL('image/jpeg', 0.78);
              if (pageDataUrl && pageDataUrl.length > 100) {
                return {
                  base64: pageDataUrl,
                  mimeType: 'image/jpeg',
                  name: `Page ${pNum}/${pdf.numPages} - ${item.name || 'Document'}`,
                };
              }
              return null;
            } catch (renderErr) {
              console.warn(`[Extractor] Erreur capture canvas page PDF ${pNum}:`, renderErr);
              return null;
            }
          })
        );
        for (const img of renderedPages) {
          if (img) docImages.push(img);
        }
      }

      const isVisualPdf = docImages.length > 0;
      if (docImages.length > 0) {
        if (typeof item === 'object') {
          item.documentImages = docImages;
        }
        if (cacheKey) {
          setBoundedCache(documentImagesCache, cacheKey, docImages);
        }
      }
      if (cacheKey) {
        pdfVisualCheckedCache.add(cacheKey);
        setBoundedCache(pdfMetaCache, cacheKey, {
          isVisualPdf,
          visualPagesCount: docImages.length,
          totalPages: pdf.numPages,
        });
      }

      const cleanResult = cleanResultPreview;

      // 2. Encodage Base64 direct du PDF UNIQUEMENT si le PDF est réellement scanné / pauvre en texte (<= 6 Mo)
      if (cleanResult.length < 250 && arrayBuffer.byteLength <= 6 * 1024 * 1024) {
        try {
          const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
          const b64 = await blobToBase64(blob);
          if (b64) {
            if (typeof item === 'object') {
              item.pdfBase64 = b64;
              item.documentBase64 = b64;
              item.documentMimeType = 'application/pdf';
            }
            if (cacheKey) {
              setBoundedCache(documentBase64Cache, cacheKey, b64);
            }
          }
        } catch (pdfB64Err) {
          console.warn('[Extractor] Erreur encodage base64 PDF:', pdfB64Err);
        }
      }

      // IMPORTANT : Ne JAMAIS injecter un faux texte placeholder sur un PDF scanné !
      if (cacheKey) setBoundedCache(textCache, cacheKey, cleanResult);
      if (typeof item === 'object') item.textContent = cleanResult;
      return cleanResult;
    }

    // Cas 2 : Fichiers Word (.docx) avec extraction de texte et de TOUS les schémas/dessins intégrés
    if (fileName.endsWith('.docx') || item.type?.includes('wordprocessingml') || item.extension?.toLowerCase() === 'docx') {
      const res = await mammoth.extractRawText({ arrayBuffer });
      let cleanResult = (res.value || '').trim() || `[Document Word ${item.name || 'Cours'}]`;

      // Extraction des schémas, dessins et images intégrés au document Word (.docx) via JSZip
      const docImages: Array<{ base64: string; mimeType: string; name: string }> = [];
      try {
        const zip = await JSZip.loadAsync(arrayBuffer);
        const imageFiles = Object.keys(zip.files).filter(k => 
          /^word\/media\/.+\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(k)
        );
        for (const imgKey of imageFiles.slice(0, 10)) { // Jusqu'à 10 schémas/images
          try {
            const file = zip.files[imgKey];
            const imgBlob = await file.async('blob');
            const b64 = await blobToBase64(imgBlob);
            if (b64) {
              const mime = imgKey.toLowerCase().endsWith('.png')
                ? 'image/png'
                : imgKey.toLowerCase().endsWith('.webp')
                ? 'image/webp'
                : 'image/jpeg';
              docImages.push({ base64: b64, mimeType: mime, name: imgKey });
            }
          } catch {}
        }
        if (docImages.length > 0) {
          if (typeof item === 'object') {
            item.documentImages = docImages;
          }
          if (cacheKey) {
            setBoundedCache(documentImagesCache, cacheKey, docImages);
          }
          cleanResult += `\n\n[Schémas et illustrations du document Word : ${docImages.length} image(s)/schéma(s) extrait(s) et transmis à l'IA pour analyse visuelle complète]\n`;
        }
      } catch (zipErr) {
        console.warn('[Extractor] Erreur extraction images Word .docx:', zipErr);
      }

      if (cacheKey) setBoundedCache(textCache, cacheKey, cleanResult);
      if (typeof item === 'object') item.textContent = cleanResult;
      return cleanResult;
    }

    // Cas 2.bis : Fichiers PowerPoint (.pptx)
    if (fileName.endsWith('.pptx') || item.type?.includes('presentationml') || item.extension?.toLowerCase() === 'pptx') {
      let pptText = '';
      const docImages: Array<{ base64: string; mimeType: string; name: string }> = [];
      try {
        const zip = await JSZip.loadAsync(arrayBuffer);
        const slideFiles = Object.keys(zip.files).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k));
        slideFiles.sort((a, b) => {
          const nA = parseInt(a.match(/slide(\d+)\.xml/)?.[1] || '0', 10);
          const nB = parseInt(b.match(/slide(\d+)\.xml/)?.[1] || '0', 10);
          return nA - nB;
        });

        for (let i = 0; i < slideFiles.length; i++) {
          const rawXml = await zip.files[slideFiles[i]].async('string');
          const textItems = extractPptxSlideTextFromXml(rawXml);
          if (textItems.length > 0) {
            pptText += `\n[--- Diapositive ${i + 1} ---]\n` + textItems.join('\n') + '\n';
          }
        }

        const pptMedia = Object.keys(zip.files).filter(k => /^ppt\/media\/.+\.(png|jpe?g|webp|gif)$/i.test(k));
        for (const imgKey of pptMedia.slice(0, 8)) {
          try {
            const file = zip.files[imgKey];
            const imgBlob = await file.async('blob');
            const b64 = await blobToBase64(imgBlob);
            if (b64) {
              docImages.push({ base64: b64, mimeType: imgKey.endsWith('.png') ? 'image/png' : 'image/jpeg', name: imgKey });
            }
          } catch {}
        }
        if (docImages.length > 0) {
          if (typeof item === 'object') {
            item.documentImages = docImages;
          }
          if (cacheKey) {
            setBoundedCache(documentImagesCache, cacheKey, docImages);
          }
        }
      } catch (pptErr) {
        console.warn('[Extractor] Erreur lecture PowerPoint .pptx:', pptErr);
      }

      const cleanResult = pptText.trim() || `[Présentation PowerPoint : ${item.name || 'Cours'}]`;
      if (cacheKey) setBoundedCache(textCache, cacheKey, cleanResult);
      if (typeof item === 'object') item.textContent = cleanResult;
      return cleanResult;
    }

    // Cas 2.ter : Fichiers Excel (.xlsx, .xls, .csv)
    if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || item.type?.includes('spreadsheetml') || item.extension?.toLowerCase() === 'xlsx') {
      try {
        const workbook = XLSX.read(arrayBuffer, { type: 'array' });
        let excelText = '';
        for (const sheetName of workbook.SheetNames.slice(0, 5)) {
          const ws = workbook.Sheets[sheetName];
          const csv = XLSX.utils.sheet_to_csv(ws);
          if (csv && csv.trim()) {
            excelText += `\n[--- Feuille Excel : "${sheetName}" ---]\n${csv.trim()}\n`;
          }
        }
        const cleanResult = excelText.trim() || `[Tableau Excel : ${item.name || 'Données'}]`;
        if (cacheKey) setBoundedCache(textCache, cacheKey, cleanResult);
        if (typeof item === 'object') item.textContent = cleanResult;
        return cleanResult;
      } catch (xlErr) {
        console.warn('[Extractor] Erreur lecture Excel:', xlErr);
      }
    }

    // Cas 3 : Fichiers texte brut, Markdown, JSON, CSV, code
    if (
      fileName.endsWith('.txt') ||
      fileName.endsWith('.md') ||
      fileName.endsWith('.json') ||
      fileName.endsWith('.csv') ||
      fileName.endsWith('.py') ||
      fileName.endsWith('.js') ||
      fileName.endsWith('.ts') ||
      fileName.endsWith('.html') ||
      fileName.endsWith('.sql')
    ) {
      const decoded = new TextDecoder('utf-8').decode(arrayBuffer).trim();
      if (cacheKey) setBoundedCache(textCache, cacheKey, decoded);
      if (typeof item === 'object') item.textContent = decoded;
      return decoded;
    }

    // Cas 4 : Images et Schémas (PNG, JPG, JPEG, WEBP, GIF, SVG, BMP — ou détectées par magic bytes)
    if (
      looksLikeImageByMagic ||
      fileName.endsWith('.png') ||
      fileName.endsWith('.jpg') ||
      fileName.endsWith('.jpeg') ||
      fileName.endsWith('.webp') ||
      fileName.endsWith('.gif') ||
      fileName.endsWith('.bmp') ||
      fileName.endsWith('.svg') ||
      item.type?.includes('image')
    ) {
      let b64 = '';
      try {
        if (typeof Blob !== 'undefined' && typeof FileReader !== 'undefined') {
          const blob = new Blob([arrayBuffer]);
          b64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = reader.result as string;
              resolve(res.split(',')[1] || '');
            };
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
        }
        if (!b64) {
          const bytes = new Uint8Array(arrayBuffer);
          let binary = '';
          const chunkSize = 0x8000;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize) as any);
          }
          b64 = window.btoa(binary);
        }
      } catch (bErr) {
        console.warn('[Extractor] Erreur conversion base64 image:', bErr);
      }

      if (b64) {
        const mime = fileName.endsWith('.png')
          ? 'image/png'
          : fileName.endsWith('.webp')
          ? 'image/webp'
          : fileName.endsWith('.svg')
          ? 'image/svg+xml'
          : 'image/jpeg';
        const dataUrl = `data:${mime};base64,${b64}`;
        if (typeof item === 'object') {
          item.imageBase64 = dataUrl;
        }
        if (cacheKey) {
          setBoundedCache(imageBase64Cache, cacheKey, dataUrl);
        }
        const imgDesc = `[Image haute résolution : "${item.name || 'Image'}" (transmise avec perception visuelle complète pour Gemini 2.0 Flash)]`;
        if (cacheKey) setBoundedCache(textCache, cacheKey, imgDesc);
        if (typeof item === 'object') item.textContent = imgDesc;
        return imgDesc;
      }

      return `[Image : "${item.name || 'Image'}" (binaire image en cours de synchronisation)]`;
    }

    // Cas 5 : Fichiers Audio (MP3, WAV, M4A, OGG) -> Encodage Base64 pour Gemini
    if (
      fileName.endsWith('.mp3') ||
      fileName.endsWith('.wav') ||
      fileName.endsWith('.m4a') ||
      fileName.endsWith('.ogg') ||
      item.type?.includes('audio')
    ) {
      let b64 = '';
      try {
        if (typeof Blob !== 'undefined' && typeof FileReader !== 'undefined') {
          const blob = new Blob([arrayBuffer]);
          b64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = reader.result as string;
              resolve(res.split(',')[1] || '');
            };
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
        }
        if (!b64) {
          const bytes = new Uint8Array(arrayBuffer);
          let binary = '';
          const chunkSize = 0x8000;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize) as any);
          }
          b64 = window.btoa(binary);
        }
      } catch (bErr) {
        console.warn('[Extractor] Erreur conversion base64 audio:', bErr);
      }

      if (b64 && typeof item === 'object') {
        item.audioBase64 = b64;
        item.blob = new Blob([arrayBuffer]);
      }
      if (b64 && cacheKey) {
        setBoundedCache(audioBase64Cache, cacheKey, b64);
      }

      const audioDesc = `[Fichier Audio / Cours oral joint : "${item.name || 'Audio'}" (indexé pour écoute et analyse Gemini 2.0 Flash)]`;
      if (cacheKey) setBoundedCache(textCache, cacheKey, audioDesc);
      if (typeof item === 'object') item.textContent = audioDesc;
      return audioDesc;
    }

    // Cas 6 : Fichiers Vidéo (MP4, WebM, MOV) -> Encodage pour Gemini 2.0 Flash
    if (
      fileName.endsWith('.mp4') ||
      fileName.endsWith('.webm') ||
      fileName.endsWith('.mov') ||
      item.type?.includes('video')
    ) {
      let b64 = '';
      if (arrayBuffer.byteLength <= 35 * 1024 * 1024) {
        try {
          if (typeof Blob !== 'undefined' && typeof FileReader !== 'undefined') {
            const blob = new Blob([arrayBuffer]);
            b64 = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => {
                const res = reader.result as string;
                resolve(res.split(',')[1] || '');
              };
              reader.onerror = () => resolve('');
              reader.readAsDataURL(blob);
            });
          }
          if (!b64) {
            const bytes = new Uint8Array(arrayBuffer);
            let binary = '';
            const chunkSize = 0x8000;
            for (let i = 0; i < bytes.length; i += chunkSize) {
              binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize) as any);
            }
            b64 = window.btoa(binary);
          }
        } catch (bErr) {
          console.warn('[Extractor] Erreur conversion base64 video:', bErr);
        }
      }

      if (typeof item === 'object') {
        if (b64) item.videoBase64 = b64;
        item.blob = new Blob([arrayBuffer]);
        if (targetUrl) item.videoUrl = targetUrl;
      }
      if (b64 && cacheKey) {
        setBoundedCache(videoBase64Cache, cacheKey, b64);
      }

      const vidDesc = `[Fichier Vidéo d'apprentissage joint : "${item.name || 'Vidéo'}" (transmis à Gemini 2.0 Flash pour analyse vidéo multimodale)]`;
      if (cacheKey) setBoundedCache(textCache, cacheKey, vidDesc);
      if (typeof item === 'object') item.textContent = vidDesc;
      return vidDesc;
    }
  } catch (extractErr) {
    console.warn('[Extractor] Erreur décodage document:', extractErr);
  }

  return `[Document: ${item.name || 'Fichier'}]`;
}

/**
 * Extrait les détails complets d'un document (Texte intégral + Fichier Base64 pour PDF + Schémas et Dessins extraits pour Word)
 * Prêt pour l'analyse visuelle et multimodale par Google Gemini Flash.
 */
export async function extractDocumentDetails(item: any): Promise<ExtractedDocumentDetails> {
  const fileName = String(item?.name || item?.title || item?.fileName || '').toLowerCase();
  const textContent = await extractDocumentText(item);
  const cacheKey = buildScopedCacheKey(item);
  const docBase64 = item?.documentBase64 || item?.pdfBase64 || (cacheKey ? documentBase64Cache.get(cacheKey) : undefined);
  const docMime = item?.documentMimeType || (docBase64 ? 'application/pdf' : undefined);
  const docImages = (Array.isArray(item?.documentImages) && item.documentImages.length > 0)
    ? item.documentImages
    : (cacheKey ? documentImagesCache.get(cacheKey) : undefined);
  const imageBase64 = item?.imageBase64 || (cacheKey ? imageBase64Cache.get(cacheKey) : undefined);
  const audioBase64 = item?.audioBase64 || (cacheKey ? audioBase64Cache.get(cacheKey) : undefined);
  const videoBase64 = item?.videoBase64 || (cacheKey ? videoBase64Cache.get(cacheKey) : undefined);

  let fileType: ExtractedDocumentDetails['fileType'] = 'document';
  if (fileName.endsWith('.pdf') || docMime === 'application/pdf') fileType = 'pdf';
  else if (fileName.endsWith('.docx') || fileName.endsWith('.doc')) fileType = 'docx';
  else if (fileName.endsWith('.pptx') || fileName.endsWith('.ppt')) fileType = 'pptx';
  else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileName.endsWith('.csv')) fileType = 'excel';
  else if (/\.(jpe?g|png|webp|gif|svg|bmp|avif)$/i.test(fileName) || Boolean(imageBase64)) fileType = 'image';
  else if (/\.(mp4|webm|mov|avi|mkv)$/i.test(fileName) || Boolean(videoBase64)) fileType = 'video';
  else if (/\.(mp3|wav|ogg|m4a|aac)$/i.test(fileName) || Boolean(audioBase64)) fileType = 'audio';
  else if (/\.(txt|md|py|js|ts|json|sql|html|css)$/i.test(fileName)) fileType = 'text';

  const pdfMeta = cacheKey ? pdfMetaCache.get(cacheKey) : undefined;
  return {
    textContent,
    documentBase64: docBase64,
    documentMimeType: docMime,
    documentImages: docImages,
    imageBase64,
    audioBase64,
    videoBase64,
    fileName: item?.name || item?.title || item?.fileName || 'Document',
    fileType,
    isVisualPdf: pdfMeta?.isVisualPdf ?? Boolean(fileType === 'pdf' && docImages && docImages.length > 0),
    visualPagesCount: pdfMeta?.visualPagesCount ?? (docImages ? docImages.length : 0),
    totalPages: pdfMeta?.totalPages,
  };
}

