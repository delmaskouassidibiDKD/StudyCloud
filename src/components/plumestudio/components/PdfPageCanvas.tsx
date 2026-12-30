import { memo, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

interface PdfTextSpanItem {
  id: number;
  str: string;
  left: number;
  top: number;
  fontSize: number;
  width: number;
  angle: number;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  sectionTitle?: string;
  scale: number;
  lazy?: boolean;
  className?: string;
  onVisible?: (pageNumber: number) => void;
  onPageDimensions?: (dims: { width: number; height: number }) => void;
}

function PdfPageCanvasImpl({
  pdfDoc,
  pageNumber,
  sectionTitle,
  scale,
  lazy = false,
  className = '',
  onVisible,
  onPageDimensions,
}: PdfPageCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const onVisibleRef = useRef(onVisible);
  const onPageDimensionsRef = useRef(onPageDimensions);
  const lastRenderedKeyRef = useRef<string>('');

  onVisibleRef.current = onVisible;
  onPageDimensionsRef.current = onPageDimensions;

  const [shouldRender, setShouldRender] = useState(!lazy);
  const [rendered, setRendered] = useState(false);
  const [pageRatio, setPageRatio] = useState(1.4142); // Standard A4 ratio fallback
  const [textSpans, setTextSpans] = useState<PdfTextSpanItem[]>([]);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number } | null>(null);

  // Track visibility for lazy rendering & active-page tracking in continuous mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const loadObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldRender(true);
          }
        }
      },
      { rootMargin: '500px 0px' }
    );

    if (lazy) {
      loadObserver.observe(el);
    }

    let activeObserver: IntersectionObserver | null = null;
    if (onVisibleRef.current) {
      activeObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.45) {
              onVisibleRef.current?.(pageNumber);
            }
          }
        },
        { threshold: [0.45, 0.7] }
      );
      activeObserver.observe(el);
    }

    return () => {
      loadObserver.disconnect();
      activeObserver?.disconnect();
    };
  }, [lazy, pageNumber]);

  useEffect(() => {
    if (!shouldRender) return;
    if (pdfDoc.loadingTask.destroyed || pageNumber < 1 || pageNumber > pdfDoc.numPages) return;

    const renderKey = `${pageNumber}@${scale.toFixed(3)}`;
    let cancelled = false;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled || pdfDoc.loadingTask.destroyed) return;

        const baseViewport = page.getViewport({ scale: 1 });
        setPageRatio(baseViewport.height / baseViewport.width);
        onPageDimensionsRef.current?.({ width: baseViewport.width, height: baseViewport.height });

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled || pdfDoc.loadingTask.destroyed) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssWidth = Math.floor(viewport.width);
        const cssHeight = Math.floor(viewport.height);

        // Rendu offscreen pour éviter tout flash blanc lors d'un changement de zoom
        const bufferCanvas = document.createElement('canvas');
        bufferCanvas.width = Math.floor(viewport.width * dpr);
        bufferCanvas.height = Math.floor(viewport.height * dpr);
        const bufferCtx = bufferCanvas.getContext('2d');
        if (!bufferCtx) return;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
          renderTaskRef.current = null;
        }

        const renderTask = page.render({
          canvasContext: bufferCtx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });

        renderTaskRef.current = renderTask;
        await renderTask.promise;

        if (cancelled || pdfDoc.loadingTask.destroyed) return;

        // Copier instantanément le rendu terminé vers le canvas visible (0 clignotement)
        canvas.width = bufferCanvas.width;
        canvas.height = bufferCanvas.height;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
        const visCtx = canvas.getContext('2d');
        if (visCtx) {
          visCtx.drawImage(bufferCanvas, 0, 0);
        }

        lastRenderedKeyRef.current = renderKey;
        setViewportDims({ width: cssWidth, height: cssHeight });
        setRendered(true);

        // Build aligned transparent text layer so users can highlight & click text directly
        try {
          const textContent = await page.getTextContent();
          if (cancelled || pdfDoc.loadingTask.destroyed) return;

          const items: PdfTextSpanItem[] = [];
          let spanId = 0;
          for (const rawItem of textContent.items) {
            if (!('str' in rawItem) || !rawItem.str) continue;
            const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
            const fontSize = Math.max(6, Math.hypot(tx[2], tx[3]));
            const angle = Math.atan2(tx[1], tx[0]);
            const left = tx[4];
            const top = tx[5] - fontSize * 0.85;
            const width = Math.max(4, rawItem.width * scale);
            items.push({
              id: spanId++,
              str: rawItem.str,
              left,
              top,
              fontSize,
              width,
              angle,
            });
          }
          if (!cancelled) {
            setTextSpans(items);
          }
        } catch {
          // Text layer is optional enhancement; ignore extraction errors on scanned PDFs
        }
      } catch (err: unknown) {
        if (cancelled || pdfDoc.loadingTask.destroyed) return;
        const errorName = err instanceof Error ? err.name : '';
        const errorMsg = err instanceof Error ? err.message : String(err);
        const isExpectedCancel =
          errorName === 'RenderingCancelledException' ||
          errorMsg.includes('Transport destroyed') ||
          errorMsg.includes('Worker was destroyed') ||
          errorMsg.includes('Rendering cancelled');
        if (!isExpectedCancel) {
          console.error(`Erreur de rendu page ${pageNumber}:`, err);
        }
      }
    };

    // Ne jamais vider l'image existante si c'est juste un changement de zoom sur la même page
    if (!lastRenderedKeyRef.current.startsWith(`${pageNumber}@`)) {
      setRendered(false);
      setTextSpans([]);
    }
    void renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {}
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, scale, shouldRender]);

  const estimatedWidth = Math.floor(595 * scale);
  const estimatedHeight = Math.floor(estimatedWidth * pageRatio);

  return (
    <div
      ref={containerRef}
      data-doc-page-number={pageNumber}
      data-doc-section-title={sectionTitle || `Page ${pageNumber}`}
      className={`relative bg-white shadow-sm ring-1 ring-slate-200/90 overflow-hidden ${className}`}
      style={{
        minWidth: `${estimatedWidth}px`,
        minHeight: rendered ? undefined : `${estimatedHeight}px`,
      }}
    >
      {!rendered && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-white text-slate-400"
          aria-hidden="true"
        >
          <div className="w-2/3 space-y-3 opacity-50">
            <div className="h-3 bg-slate-200 rounded w-1/3" />
            <div className="h-2.5 bg-slate-100 rounded w-full" />
            <div className="h-2.5 bg-slate-100 rounded w-5/6" />
            <div className="h-2.5 bg-slate-100 rounded w-4/6" />
          </div>
          <span className="mt-6 font-mono text-xs tabular-nums text-slate-400">
            Page {pageNumber}
          </span>
        </div>
      )}
      <canvas ref={canvasRef} className="block" />

      {/* Transparent Selectable Text Layer over PDF Canvas */}
      {rendered && viewportDims && textSpans.length > 0 && (
        <div
          className="doc-selectable-text absolute top-0 left-0 overflow-hidden"
          style={{ width: `${viewportDims.width}px`, height: `${viewportDims.height}px` }}
        >
          {textSpans.map((span) => (
            <span
              key={span.id}
              className="absolute whitespace-pre text-transparent selection:bg-cyan-400/35 cursor-text leading-none"
              style={{
                left: `${span.left}px`,
                top: `${span.top}px`,
                fontSize: `${span.fontSize}px`,
                minWidth: `${span.width}px`,
                transformOrigin: '0% 0%',
                transform: Math.abs(span.angle) > 0.01 ? `rotate(${span.angle}rad)` : undefined,
              }}
            >
              {span.str}{' '}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export const PdfPageCanvas = memo(PdfPageCanvasImpl);
