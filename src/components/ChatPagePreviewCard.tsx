import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  ExternalLink,
  Highlighter,
  Loader2,
  Maximize2,
  PenTool,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getFileBlob, getFileBlobUrl, resolveCleanDocumentBlob } from '../services/localFileStorage';
import { getWorkerApiUrl } from '../services/api';
import { getStudyCloudSessionToken, SANDBOX_WORKER_URL } from './dkd-studio/sandboxClient';

if (typeof window !== 'undefined' && !(pdfjsLib as any).GlobalWorkerOptions?.workerSrc) {
  (pdfjsLib as any).GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
}

export interface ChatPagePreviewSpec {
  fileId?: string;
  fileName?: string;
  page?: number;
  visualIndex?: number;
  title?: string;
  highlight?: string;
}

export interface ChatPagePreviewContext {
  conversationId: string;
  activeItem?: any;
  attachedResources?: any[];
  studyMenuFiles?: any[];
  sessionDocs?: Array<{
    fileId: string;
    fileName: string;
    mimeType?: string;
    r2Key?: string;
    pageCount?: number;
  }>;
  onOpenInViewer?: (file: any) => void;
}

interface DrawStroke {
  color: string;
  width: number;
  alpha: number;
  points: Array<{ x: number; y: number }>;
}

const DRAW_PRESETS = [
  { id: 'highlighter', label: 'Surligneur', color: '#facc15', width: 22, alpha: 0.34, icon: 'highlight' },
  { id: 'orange', label: 'Orange', color: '#f97316', width: 3.5, alpha: 0.95, icon: 'pen' },
  { id: 'cyan', label: 'Cyan', color: '#38bdf8', width: 3.5, alpha: 0.95, icon: 'pen' },
  { id: 'red', label: 'Rouge', color: '#f43f5e', width: 3.5, alpha: 0.95, icon: 'pen' },
] as const;

export function parsePagePreviewSpec(raw: string): ChatPagePreviewSpec | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:page-preview|page|doc-page|extract)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== 'object') return null;
    const rawPage = Number(parsed.page ?? parsed.pageNumber ?? parsed.slide ?? 0);
    const rawVisualIdx = Number(parsed.visualIndex ?? parsed.visual ?? 0);
    return {
      fileId: typeof parsed.fileId === 'string' ? parsed.fileId.trim().slice(0, 160) : undefined,
      fileName: typeof parsed.fileName === 'string' ? parsed.fileName.trim().slice(0, 220) : undefined,
      page: Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : undefined,
      visualIndex: Number.isFinite(rawVisualIdx) && rawVisualIdx >= 1 ? Math.floor(rawVisualIdx) : undefined,
      title: typeof parsed.title === 'string' ? parsed.title.trim().slice(0, 140) : undefined,
      highlight: typeof parsed.highlight === 'string' ? parsed.highlight.trim().slice(0, 220) : undefined,
    };
  } catch {
    return null;
  }
}

function normStr(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPdfCandidate(item: any, fileName?: string): boolean {
  const name = String(fileName || item?.name || item?.title || item?.fileName || '').toLowerCase();
  const mime = String(item?.mimeType || item?.type || '').toLowerCase();
  return mime.includes('pdf') || name.endsWith('.pdf');
}

function isRasterImageCandidate(item: any, fileName?: string): boolean {
  const name = String(fileName || item?.name || item?.title || item?.fileName || '').toLowerCase();
  const mime = String(item?.mimeType || item?.type || '').toLowerCase();
  return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(name);
}

/**
 * Localise et surligne sur le canvas PDF les lignes correspondant au texte `highlight` indiqué par l'IA.
 */
async function paintPdfHighlightOnCanvas(
  page: any,
  viewport: any,
  ctx: CanvasRenderingContext2D,
  highlightText: string
): Promise<boolean> {
  const cleanNeedle = normStr(highlightText);
  if (cleanNeedle.length < 3) return false;

  const needleTokens = cleanNeedle.split(' ').filter((t) => t.length >= 3);
  if (needleTokens.length === 0) return false;

  try {
    const textContent = await page.getTextContent();
    const items: any[] = Array.isArray(textContent?.items) ? textContent.items : [];
    if (items.length === 0) return false;

    // Regrouper les fragments par ligne (même coordonnée Y approximative)
    interface LineBox {
      text: string;
      norm: string;
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
    }

    const lines: LineBox[] = [];
    for (const it of items) {
      const str = String(it?.str || '').trim();
      if (!str || !Array.isArray(it?.transform)) continue;
      const tx = (pdfjsLib as any).Util.transform(viewport.transform, it.transform);
      const x = Number(tx[4] || 0);
      const fontHeight = Math.max(10, Math.hypot(Number(tx[2] || 0), Number(tx[3] || 0)));
      const yTop = Number(tx[5] || 0) - fontHeight * 0.9;
      const w = Math.max(fontHeight * 0.6, Number(it.width || 0) * viewport.scale);
      const yBottom = yTop + fontHeight * 1.15;

      const existing = lines.find((ln) => Math.abs(ln.minY - yTop) < fontHeight * 0.65);
      if (existing) {
        existing.text += ' ' + str;
        existing.norm = normStr(existing.text);
        existing.minX = Math.min(existing.minX, x);
        existing.maxX = Math.max(existing.maxX, x + w);
        existing.minY = Math.min(existing.minY, yTop);
        existing.maxY = Math.max(existing.maxY, yBottom);
      } else {
        lines.push({
          text: str,
          norm: normStr(str),
          minX: x,
          minY: yTop,
          maxX: x + w,
          maxY: yBottom,
        });
      }
    }

    // Scorer chaque ligne selon la correspondance exacte ou par mots-clés
    const matched: LineBox[] = [];
    for (const ln of lines) {
      if (!ln.norm) continue;
      if (ln.norm.includes(cleanNeedle) || (cleanNeedle.length >= 12 && ln.norm.includes(cleanNeedle.slice(0, 18)))) {
        matched.push(ln);
        continue;
      }
      let hits = 0;
      for (const tok of needleTokens) {
        if (ln.norm.includes(tok)) hits++;
      }
      const threshold = needleTokens.length <= 2 ? needleTokens.length : Math.max(2, Math.ceil(needleTokens.length * 0.55));
      if (hits >= threshold) {
        matched.push(ln);
      }
    }

    if (matched.length === 0) return false;

    // Peindre un surlignage élégant orange/or + barre verticale d'appel sur la gauche
    ctx.save();
    for (const box of matched.slice(0, 8)) {
      const padX = 6;
      const padY = 3;
      const rx = Math.max(0, box.minX - padX);
      const ry = Math.max(0, box.minY - padY);
      const rw = Math.min(viewport.width - rx, box.maxX - box.minX + padX * 2);
      const rh = Math.max(14, box.maxY - box.minY + padY * 2);

      ctx.fillStyle = 'rgba(250, 204, 21, 0.30)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(Math.max(0, rx - 4), ry, 4, rh);
    }
    ctx.restore();
    return true;
  } catch {
    return false;
  }
}

export const ChatPagePreviewCard: React.FC<{
  rawContent: string;
  isStreaming?: boolean;
  context?: ChatPagePreviewContext;
}> = ({ rawContent, isStreaming, context }) => {
  const spec = useMemo(() => parsePagePreviewSpec(rawContent), [rawContent]);
  const [currentPage, setCurrentPage] = useState<number>(spec?.page || 1);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [imageUrl, setImageUrl] = useState<string>('');
  const [imageDims, setImageDims] = useState<{ w: number; h: number }>({ w: 800, h: 1040 });
  const [highlightFound, setHighlightFound] = useState<boolean>(false);
  const [resolvedLabel, setResolvedLabel] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);

  // Outil d'annotation / surligneur interactif intégré (zéro dépendance externe)
  const [drawMode, setDrawMode] = useState<boolean>(false);
  const [activePresetId, setActivePresetId] = useState<(typeof DRAW_PRESETS)[number]['id']>('highlighter');
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<any>(null);
  const objectUrlRef = useRef<string>('');

  useEffect(() => {
    if (spec?.page && spec.page >= 1) setCurrentPage(spec.page);
  }, [spec?.page]);

  // Trouver le fichier correspondant dans la conversation courante
  const matchedFile = useMemo(() => {
    if (!context) return null;
    const candidates: any[] = [
      ...(context.activeItem ? [context.activeItem] : []),
      ...(Array.isArray(context.attachedResources) ? context.attachedResources : []),
      ...(Array.isArray(context.studyMenuFiles) ? context.studyMenuFiles : []),
      ...(Array.isArray(context.sessionDocs)
        ? context.sessionDocs.map((d) => ({
            id: d.fileId,
            fileId: d.fileId,
            name: d.fileName,
            fileName: d.fileName,
            mimeType: d.mimeType,
            r2Key: d.r2Key,
            pageCount: d.pageCount,
          }))
        : []),
    ];
    if (candidates.length === 0) return null;
    if (spec?.fileId) {
      const byId = candidates.find(
        (c) => String(c?.id || c?.fileId || '') === spec.fileId
      );
      if (byId) return byId;
    }
    if (spec?.fileName) {
      const targetNorm = normStr(spec.fileName);
      const byName = candidates.find((c) => {
        const cn = normStr(c?.name || c?.fileName || c?.title || '');
        return cn && (cn === targetNorm || cn.includes(targetNorm) || targetNorm.includes(cn));
      });
      if (byName) return byName;
    }
    return candidates[0] || null;
  }, [context, spec?.fileId, spec?.fileName]);

  const displayFileName =
    spec?.fileName || matchedFile?.name || matchedFile?.fileName || matchedFile?.title || 'Document';

  // Rendu d'une page PDF précise (avec surlignage automatique si spec.highlight)
  const renderPdfPageFromDoc = useCallback(
    async (pdfDoc: any, pageNum: number, highlightText?: string) => {
      const clampedPage = Math.max(1, Math.min(pdfDoc.numPages || 1, pageNum));
      const page = await pdfDoc.getPage(clampedPage);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(1.85, Math.max(1.1, 1180 / Math.max(300, baseViewport.width)));
      const viewport = page.getViewport({ scale: targetScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponible');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      let foundHL = false;
      if (highlightText && highlightText.trim().length >= 3) {
        foundHL = await paintPdfHighlightOnCanvas(page, viewport, ctx, highlightText);
      }

      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      setImageDims({ w: canvas.width, h: canvas.height });
      setImageUrl(dataUrl);
      setHighlightFound(foundHL);
      setTotalPages(pdfDoc.numPages || 1);
      setCurrentPage(clampedPage);
      setResolvedLabel(`Page ${clampedPage}${pdfDoc.numPages ? ` / ${pdfDoc.numPages}` : ''}`);
      setStrokes([]);
    },
    []
  );

  // Chargement principal : PDF natif via pdfjs-dist (n'importe quelle page 1..200!) -> secours R2 authentifié
  useEffect(() => {
    if (!spec || isStreaming) return;
    let cancelled = false;

    const cleanupObjUrl = () => {
      if (objectUrlRef.current) {
        try {
          URL.revokeObjectURL(objectUrlRef.current);
        } catch {}
        objectUrlRef.current = '';
      }
    };

    const loadPreview = async () => {
      setLoading(true);
      setLoadError('');
      setHighlightFound(false);

      try {
        const wantPage = spec.page || 1;
        const fileId = spec.fileId || String(matchedFile?.id || matchedFile?.fileId || '');

        // Voie 1 : Si PDF disponible localement (IndexedDB / File / R2 / téléchargement authentifié StudyCloud) -> rendu HD exact de LA page demandée + surlignage
        if (isPdfCandidate(matchedFile, displayFileName)) {
          let pdfBlob: Blob | null = null;
          if (matchedFile?.file instanceof Blob) {
            pdfBlob = matchedFile.file;
          } else if (fileId) {
            pdfBlob = await getFileBlob(fileId).catch(() => null);
          }
          if (!pdfBlob && fileId) {
            try {
              const bUrl = await getFileBlobUrl(fileId).catch(() => null);
              if (bUrl) {
                const r = await fetch(bUrl).catch(() => null);
                if (r && r.ok) {
                  const b = await r.blob();
                  if (b.size > 200) pdfBlob = b;
                }
              }
            } catch {}
          }
          if (!pdfBlob && (fileId || matchedFile)) {
            const targetUrl =
              matchedFile?.url ||
              matchedFile?.fileUrl ||
              matchedFile?.file_url ||
              matchedFile?.previewUrl ||
              matchedFile?.downloadUrl ||
              '';
            const r2Key = matchedFile?.r2_key || matchedFile?.r2Key || '';
            pdfBlob = await resolveCleanDocumentBlob({
              fileId: fileId || undefined,
              url: targetUrl || undefined,
              r2Key: r2Key || undefined,
              baseUrl: getWorkerApiUrl(),
              mimeType: matchedFile?.mimeType || matchedFile?.type || 'application/pdf',
            }).catch(() => null);
          }
          if (!pdfBlob && fileId) {
            try {
              const token = getStudyCloudSessionToken();
              const apiBase = getWorkerApiUrl();
              if (token && apiBase) {
                const dlRes = await fetch(
                  `${apiBase}/api/study-files/${encodeURIComponent(fileId)}/download`,
                  { headers: { Authorization: `Bearer ${token}` } }
                );
                if (dlRes.ok) {
                  const b = await dlRes.blob();
                  if (b.size > 200) pdfBlob = b;
                }
              }
            } catch {}
          }

          if (pdfBlob && !cancelled) {
            const ab = await pdfBlob.arrayBuffer();
            const typed = new Uint8Array(ab);
            let pdfDoc: any = null;
            try {
              pdfDoc = await (pdfjsLib as any).getDocument({
                data: typed.slice(),
                cMapPacked: true,
                isEvalSupported: false,
              }).promise;
            } catch {
              pdfDoc = await (pdfjsLib as any).getDocument({
                data: typed.slice(),
                cMapPacked: true,
                isEvalSupported: false,
                disableWorker: true,
              }).promise;
            }
            if (cancelled) return;
            pdfDocRef.current = pdfDoc;
            await renderPdfPageFromDoc(pdfDoc, wantPage, spec.highlight);
            setLoading(false);
            return;
          }
        }

        // Voie 2 : Image locale directe (photo d'exercice, schéma image)
        if (isRasterImageCandidate(matchedFile, displayFileName)) {
          let imgBlob: Blob | null = null;
          if (matchedFile?.file instanceof Blob) {
            imgBlob = matchedFile.file;
          } else if (fileId) {
            imgBlob = await getFileBlob(fileId).catch(() => null);
            if (!imgBlob) {
              imgBlob = await resolveCleanDocumentBlob({
                fileId,
                url: matchedFile?.url || matchedFile?.fileUrl || undefined,
                r2Key: matchedFile?.r2_key || matchedFile?.r2Key || undefined,
                baseUrl: getWorkerApiUrl(),
                mimeType: matchedFile?.mimeType || matchedFile?.type || 'image/jpeg',
              }).catch(() => null);
            }
          }
          if (imgBlob && !cancelled) {
            cleanupObjUrl();
            const objUrl = URL.createObjectURL(imgBlob);
            objectUrlRef.current = objUrl;
            setImageUrl(objUrl);
            setResolvedLabel(displayFileName);
            setLoading(false);
            return;
          }
        }

        // Voie 3 : Visuel R2 privé strictement authentifié sur CreationAgent (diapos PPTX, schémas Word, PDF scannés, multi-appareils)
        const convId = context?.conversationId;
        const token = getStudyCloudSessionToken();
        if (convId && token) {
          const qs = new URLSearchParams();
          if (fileId) qs.set('fileId', fileId);
          if (displayFileName) qs.set('fileName', displayFileName);
          if (spec.page) qs.set('page', String(spec.page));
          if (spec.visualIndex) qs.set('visualIndex', String(spec.visualIndex));
          const r2Res = await fetch(
            `${SANDBOX_WORKER_URL}/api/creation-agent/${encodeURIComponent(convId)}/visuals/image?${qs.toString()}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (r2Res.ok && !cancelled) {
            const blob = await r2Res.blob();
            if (blob.size > 100 && !cancelled) {
              cleanupObjUrl();
              const objUrl = URL.createObjectURL(blob);
              objectUrlRef.current = objUrl;
              const rawLbl = r2Res.headers.get('X-Visual-Label');
              const decodedLbl = rawLbl ? decodeURIComponent(rawLbl) : '';
              setImageUrl(objUrl);
              setResolvedLabel(decodedLbl || (spec.page ? `Page ${spec.page}` : displayFileName));
              setLoading(false);
              return;
            }
          }
        }

        if (!cancelled) {
          setLoadError('Aperçu visuel indisponible sur cet appareil (ouvrez le document à gauche pour consulter la page).');
        }
      } catch {
        if (!cancelled) {
          setLoadError("Impossible de charger l'aperçu de cette page.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadPreview();
    return () => {
      cancelled = true;
      cleanupObjUrl();
    };
  }, [spec, isStreaming, matchedFile, displayFileName, context?.conversationId, renderPdfPageFromDoc]);

  // Redessiner les annotations de l'utilisateur sur le canvas transparent
  useEffect(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.save();
      ctx.globalAlpha = s.alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(s.points[0].x * canvas.width, s.points[0].y * canvas.height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x * canvas.width, s.points[i].y * canvas.height);
      }
      ctx.stroke();
      ctx.restore();
    }
  }, [strokes, imageDims.w, imageDims.h, fullscreen]);

  const getRelPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const preset = DRAW_PRESETS.find((p) => p.id === activePresetId) || DRAW_PRESETS[0];
    const pt = getRelPoint(e);
    const newStroke: DrawStroke = {
      color: preset.color,
      width: preset.width,
      alpha: preset.alpha,
      points: [pt, { x: pt.x + 0.0005, y: pt.y + 0.0005 }],
    };
    activeStrokeRef.current = newStroke;
    setStrokes((prev) => [...prev, newStroke]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode || !activeStrokeRef.current) return;
    const pt = getRelPoint(e);
    activeStrokeRef.current.points.push(pt);
    setStrokes((prev) => [...prev.slice(0, -1), { ...activeStrokeRef.current! }]);
  };

  const handlePointerUp = () => {
    activeStrokeRef.current = null;
  };

  const handleFlipPage = async (delta: number) => {
    if (!pdfDocRef.current || totalPages <= 1) return;
    const next = Math.max(1, Math.min(totalPages, currentPage + delta));
    if (next === currentPage) return;
    setLoading(true);
    try {
      await renderPdfPageFromDoc(
        pdfDocRef.current,
        next,
        next === spec?.page ? spec?.highlight : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadAnnotatedPng = () => {
    if (!imageUrl) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const out = document.createElement('canvas');
      out.width = img.naturalWidth || imageDims.w;
      out.height = img.naturalHeight || imageDims.h;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, out.width, out.height);
      for (const s of strokes) {
        if (s.points.length < 2) continue;
        ctx.save();
        ctx.globalAlpha = s.alpha;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = (s.width / Math.max(1, imageDims.w)) * out.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(s.points[0].x * out.width, s.points[0].y * out.height);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x * out.width, s.points[i].y * out.height);
        }
        ctx.stroke();
        ctx.restore();
      }
      const a = document.createElement('a');
      a.href = out.toDataURL('image/png');
      a.download = `extrait_page_${currentPage}_studycloud.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };
    img.src = imageUrl;
  };

  if (isStreaming || !spec) {
    if (isStreaming) {
      return (
        <div className="my-4 rounded-2xl border border-amber-500/35 bg-[#0e121c] p-4 flex items-center gap-3 text-xs sm:text-sm text-amber-100">
          <BookOpen className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
          <span>Extraction visuelle de la page du document en cours…</span>
        </div>
      );
    }
    return null;
  }

  const renderCard = (isModal: boolean) => (
    <div
      className={
        isModal
          ? 'w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl border border-amber-500/45 bg-[#0d111a] shadow-2xl overflow-hidden'
          : 'my-4 rounded-2xl border border-amber-500/40 bg-[#0d111a] shadow-xl overflow-hidden w-full'
      }
    >
      {/* En-tête de l'extrait visuel */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#151a26] border-b border-zinc-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 shrink-0">
            <BookOpen className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-white truncate">
              {spec.title || `Extrait du document — ${resolvedLabel || displayFileName}`}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-zinc-400 truncate">
              <span className="truncate">{displayFileName}</span>
              {resolvedLabel && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-semibold shrink-0">
                  {resolvedLabel}
                </span>
              )}
              {highlightFound && (
                <span className="px-1.5 py-0.5 rounded bg-yellow-400/20 text-yellow-200 font-semibold shrink-0">
                  Passage surligné
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Contrôles : Navigation PDF, Surligneur/Stylo, Zoom, Plein écran */}
        <div className="flex items-center gap-1 flex-wrap">
          {totalPages > 1 && (
            <div className="flex items-center gap-0.5 bg-[#0c1018] px-1 py-0.5 rounded-lg border border-zinc-800 mr-1">
              <button
                type="button"
                disabled={currentPage <= 1 || loading}
                onClick={() => handleFlipPage(-1)}
                className="p-1 text-zinc-300 hover:text-white disabled:opacity-35 cursor-pointer"
                title="Page précédente"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono text-zinc-300 px-1">
                {currentPage}/{totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages || loading}
                onClick={() => handleFlipPage(1)}
                className="p-1 text-zinc-300 hover:text-white disabled:opacity-35 cursor-pointer"
                title="Page suivante"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {imageUrl && (
            <button
              type="button"
              onClick={() => setDrawMode((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                drawMode
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
              }`}
              title="Annoter ou surligner la page"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Annoter</span>
            </button>
          )}

          {isModal && imageUrl && (
            <div className="flex items-center gap-0.5 bg-[#0c1018] px-1 py-0.5 rounded-lg border border-zinc-800">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                className="p-1 text-zinc-300 hover:text-white cursor-pointer"
                title="Dézoomer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono text-zinc-300 px-1">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                className="p-1 text-zinc-300 hover:text-white cursor-pointer"
                title="Zoomer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {imageUrl && (
            <button
              type="button"
              onClick={handleDownloadAnnotatedPng}
              className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Télécharger l'extrait en PNG"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          {matchedFile && context?.onOpenInViewer && (
            <button
              type="button"
              onClick={() => context.onOpenInViewer?.(matchedFile)}
              className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Ouvrir le fichier complet"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}

          {imageUrl && (
            <button
              type="button"
              onClick={() => {
                setFullscreen(!isModal);
                setZoom(1);
              }}
              className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title={isModal ? 'Fermer' : 'Agrandir la page'}
            >
              {isModal ? <X className="w-4 h-4" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Barre d'outils d'annotation active (surligneur / stylos / annuler / effacer) */}
      {drawMode && imageUrl && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#111520] border-b border-zinc-800 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            {DRAW_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setActivePresetId(p.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                  activePresetId === p.id
                    ? 'border-white bg-white/10 text-white font-bold'
                    : 'border-zinc-700/80 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                {p.icon === 'highlight' && <Highlighter className="w-3 h-3" />}
                <span>{p.label}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={strokes.length === 0}
              onClick={() => setStrokes((prev) => prev.slice(0, -1))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
              title="Annuler le dernier trait"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Annuler</span>
            </button>
            <button
              type="button"
              disabled={strokes.length === 0}
              onClick={() => setStrokes([])}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-zinc-300 hover:text-rose-300 hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
              title="Tout effacer"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Effacer</span>
            </button>
          </div>
        </div>
      )}

      {/* Corps visuel de la page */}
      <div
        className={`relative bg-[#090c14] overflow-auto custom-scrollbar flex items-start justify-center p-2.5 sm:p-4 ${
          isModal ? 'flex-1' : 'max-h-[470px]'
        }`}
      >
        {loading ? (
          <div className="py-12 flex flex-col items-center gap-2.5 text-zinc-400 text-xs">
            <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
            <span>Chargement de la page {currentPage}…</span>
          </div>
        ) : loadError ? (
          <div className="py-8 px-4 text-center text-xs sm:text-sm text-zinc-400 max-w-md">
            {loadError}
          </div>
        ) : imageUrl ? (
          <div
            className="relative inline-block rounded-xl overflow-hidden shadow-2xl border border-zinc-700/70 bg-white transition-transform origin-top"
            style={{
              width: isModal ? `${Math.round(zoom * 100)}%` : '100%',
              maxWidth: isModal ? `${Math.round(zoom * 920)}px` : '680px',
            }}
          >
            <img
              src={imageUrl}
              alt={spec.title || `Page ${currentPage}`}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  setImageDims({ w: el.naturalWidth, h: el.naturalHeight });
                }
              }}
              className="w-full h-auto block select-none"
              draggable={false}
            />
            <canvas
              ref={drawCanvasRef}
              width={imageDims.w}
              height={imageDims.h}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ touchAction: drawMode ? 'none' : 'auto' }}
              className={`absolute inset-0 w-full h-full ${
                drawMode ? 'cursor-crosshair pointer-events-auto' : 'pointer-events-none'
              }`}
            />
          </div>
        ) : null}
      </div>

      {/* Bandeau discret rappelant l'extrait ciblé par l'IA */}
      {spec.highlight && (
        <div className="px-3.5 py-2 bg-[#121622] border-t border-zinc-800/80 text-[11px] text-zinc-300 flex items-center gap-2">
          <Highlighter className="w-3.5 h-3.5 text-yellow-400 shrink-0" />
          <span className="truncate">
            <strong className="text-amber-200">Passage ciblé :</strong> « {spec.highlight} »
          </span>
        </div>
      )}
    </div>
  );

  return (
    <>
      {renderCard(false)}
      {fullscreen && (
        <div
          className="fixed inset-0 z-[125] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5"
          onClick={() => setFullscreen(false)}
        >
          <div className="w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            {renderCard(true)}
          </div>
        </div>
      )}
    </>
  );
};
