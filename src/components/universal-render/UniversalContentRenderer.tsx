import React, { Suspense, lazy, Component, useState, useEffect, useRef, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { UniversalItem } from './types';
import { Loader2, X, Sparkles, RefreshCw, AlertCircle, Maximize2, Minimize2, ZoomIn, ZoomOut, Download, Sun, Moon } from 'lucide-react';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { resolveFreshSandboxImageUrl } from '../../services/liveVoiceEngine';
import { downloadStudyCreation } from '../../utils/creationDownloader';

const HUMAN_TYPE_LABELS: Record<string, string> = {
  'infographie-image': 'Infographie HD',
  'image-generation': 'Image IA',
  'image-enhance': 'Photo retouchée',
  'infographie': 'Infographie',
  'infographic': 'Infographie',
  'resume': 'Fiche de résumé',
  'summary': 'Fiche de résumé',
  'questionnaire': 'QCM',
  'quiz': 'QCM',
  'qcm': 'QCM',
  'questionnaire-test': 'Test noté',
  'vrai-ou-faux': 'Vrai / Faux',
  'vrai-faux': 'Vrai / Faux',
  'vrai-ou-faux-test': 'Test Vrai / Faux',
  'carte-mentale': 'Carte mentale',
  'mindmap': 'Carte mentale',
  'carte-mentale-2': 'Carte conceptuelle',
  'carte-mentale-conceptuelle': 'Carte conceptuelle',
  'carte-memoire': 'Flashcards',
  'flashcards': 'Flashcards',
  'exercices-ecrits': 'Exercices',
  'exercices': 'Exercices',
  'devoir-complet': 'Devoir complet',
  'devoir': 'Devoir complet',
  'pdf': 'Document PDF',
  'document': 'Document',
};

function safeLazy<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T } | any>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      const mod = await factory();
      if (!mod) {
        throw new Error('Module import returned undefined');
      }
      return mod.default ? mod : { default: mod };
    } catch (err: any) {
      console.warn('[UniversalContentRenderer] Dynamic import error:', err);
      const reloadKey = 'studycloud_chunk_fail_reload';
      if (!sessionStorage.getItem(reloadKey)) {
        sessionStorage.setItem(reloadKey, '1');
        window.location.reload();
      }
      throw err;
    }
  });
}

const VideoRenderer = safeLazy(() => import('./renderers/VideoRenderer'));
const AudioRenderer = safeLazy(() => import('./renderers/AudioRenderer'));
const ThreeDRenderer = safeLazy(() => import('./renderers/ThreeDRenderer'));
const PdfRenderer = safeLazy(() => import('./renderers/PdfRenderer'));
const ChartRenderer = safeLazy(() => import('./renderers/ChartRenderer'));
const DiagramRenderer = safeLazy(() => import('./renderers/DiagramRenderer'));
const TextCodeRenderer = safeLazy(() => import('./renderers/TextCodeRenderer'));
const AiPedagogyRenderer = safeLazy(() => import('./renderers/AiPedagogyRenderer'));

class StudioErrorBoundary extends React.Component {
  props!: { children?: React.ReactNode };
  state = { hasError: false, error: null as Error | null };
  setState!: (state: any) => void;

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[StudioErrorBoundary caught error]:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-zinc-300 space-y-4 bg-zinc-900/60">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-sm">
            <h4 className="text-sm font-bold text-white">Affichage temporairement indisponible</h4>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {this.state.error?.message || "Le module n'a pas pu s'afficher correctement."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold shadow-md transition-all cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Réessayer l'affichage</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface UniversalContentRendererProps {
  item: UniversalItem | any;
  onClose?: () => void;
  isFullscreen?: boolean;
}

export function UniversalContentRenderer({ item, onClose }: UniversalContentRendererProps) {
  const [contentZoom, setContentZoom] = useState(100);
  const [isViewerFullscreen, setIsViewerFullscreen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    setContentZoom(100);
    setIsViewerFullscreen(false);
  }, [item?.id]);

  useEffect(() => {
    if (!isViewerFullscreen) return;
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsViewerFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [isViewerFullscreen]);

  if (!item) return null;

  // Normalisation du type et des données (gère aussi content JSON stringifié depuis D1)
  const rawType = (item.type || item.toolType || '').toString().toLowerCase().trim();
  const title = item.title || item.name || 'Création';
  const rawDataCandidate = item.data || item.content || item;
  const data = (() => {
    let cur: any = rawDataCandidate;
    if (typeof cur === 'string') {
      try {
        const parsed = JSON.parse(cur);
        if (parsed && typeof parsed === 'object') cur = parsed;
      } catch {}
    }
    // Désemballer l'enveloppe cloud D1 `{ status: 'ready', stage: 4, data: { affirmations/questions/... } }`
    if (
      cur &&
      typeof cur === 'object' &&
      !Array.isArray(cur) &&
      cur.data &&
      typeof cur.data === 'object' &&
      (cur.status === 'ready' || typeof cur.stage === 'number' || typeof cur.progressPercent === 'number' || typeof cur.qaScore === 'number')
    ) {
      cur = cur.data;
    }
    if (cur && typeof cur === 'object' && !Array.isArray(cur) && cur.creation_data && typeof cur.creation_data === 'object') {
      cur = cur.creation_data;
    }
    return cur;
  })();

  // Détection automatique du type si non spécifié explicitement
  let detectedType = rawType;
  if (!detectedType || detectedType === 'generic') {
    const url = (data?.url || data?.audioUrl || data?.videoUrl || '').toLowerCase();
    if (url.match(/\.(mp4|webm|mov|mkv)(\?.*)?$/) || url.includes('youtube.com') || url.includes('youtu.be')) {
      detectedType = 'video';
    } else if (url.match(/\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/)) {
      detectedType = 'audio';
    } else if (url.match(/\.pdf(\?.*)?$/)) {
      detectedType = 'pdf';
    } else if (data?.chartData || data?.chartType) {
      detectedType = 'chart';
    } else if (data?.nodes || data?.links) {
      detectedType = 'diagram';
    } else if (data?.code || data?.language) {
      detectedType = 'code';
    } else if (typeof data?.text === 'string' || typeof data?.content === 'string') {
      detectedType = 'text';
    }
  }

  const renderContent = () => {
    switch (detectedType) {
      case 'video':
      case 'stream':
      case 'live_stream':
        return <VideoRenderer data={data} title={title} />;

      case 'audio':
      case 'sound':
      case 'voice':
      case 'music':
        return <AudioRenderer data={data} title={title} />;

      case '3d':
      case 'model':
      case 'three':
        return <ThreeDRenderer data={data} title={title} />;

      case 'pdf':
      case 'document_pdf':
      case 'document':
      case 'polycopie': {
        const rawUrl = data?.url || data?.pdfUrl || '';
        const isExternalPdfUrl = typeof rawUrl === 'string' &&
          (rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:application/pdf')) &&
          !data.pages && !data.chapters && !data.sections && !data.pdf_document;
        if (isExternalPdfUrl) {
          return <PdfRenderer data={data} title={title} />;
        }
        return (
          <AiPedagogyRenderer
            type="pdf"
            data={data.content || data}
            title={title}
            sourceFileName={item.sourceFileName}
          />
        );
      }

      case 'chart':
      case 'graph':
      case 'stats':
        return <ChartRenderer data={data} title={title} />;

      case 'diagram':
      case 'diagramme':
      case 'schema':
      case 'flowchart':
        return <DiagramRenderer data={data} title={title} />;

      case 'text':
      case 'code':
      case 'markdown':
      case 'latex':
      case 'note':
        return <TextCodeRenderer data={data} title={title} />;

      case 'quiz':
      case 'qcm':
      case 'questionnaire':
      case 'questionnaire-test':
      case 'vrai-faux':
      case 'vrai-ou-faux':
      case 'vrai-ou-faux-test':
      case 'mindmap':
      case 'carte-mentale':
      case 'carte-mentale-2':
      case 'carte-mentale-conceptuelle':
      case 'mindmap2':
      case 'flashcards':
      case 'carte-memoire':
      case 'resume':
      case 'summary':
      case 'infographie':
      case 'infographic':
      case 'exercices-ecrits':
      case 'exercices':
      case 'devoir-complet':
      case 'devoir':
        return (
          <AiPedagogyRenderer
            type={detectedType}
            data={data.content || data}
            title={title}
            sourceFileName={item.sourceFileName}
          />
        );

      case 'image-generation':
      case 'infographie-image':
      case 'image-enhance': {
        const innerData = data?.content && typeof data.content === 'object' ? data.content : data;
        const rawImgUrl = innerData?.imageUrl || innerData?.heroImageUrl || innerData?.url || '';
        const freshUrl = resolveFreshSandboxImageUrl(rawImgUrl);
        if (!freshUrl) {
          return (
            <div className="w-full h-full min-h-[320px] flex flex-col items-center justify-center p-6 text-center bg-[#121622] text-zinc-200 space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h4 className="text-sm font-bold text-white">Aperçu image non disponible</h4>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Cette ancienne création ne contient pas d'affiche image. Relancez la création depuis le menu Création pour générer la nouvelle grande infographie illustrée.
                </p>
              </div>
            </div>
          );
        }
        return (
          <StandaloneImageViewer
            src={freshUrl}
            title={title}
            isInfographic={detectedType === 'infographie-image'}
          />
        );
      }

      default:
        // Si du HTML autonome est fourni
        if (item.htmlPreview || data.html) {
          return (
            <div className="w-full h-full p-4 overflow-auto">
              <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.htmlPreview || data.html) }} />
            </div>
          );
        }

        // Rendu texte/code/données de repli
        return <TextCodeRenderer data={data} title={title} />;
    }
  };

  const isWhiteDoc = ['resume', 'summary'].includes(detectedType);
  const isStandaloneImage = ['image-generation', 'infographie-image', 'image-enhance'].includes(detectedType);
  const displayTypeLabel = HUMAN_TYPE_LABELS[detectedType] || detectedType;

  const handleUniversalDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      await downloadStudyCreation(item);
    } finally {
      setTimeout(() => setIsDownloading(false), 500);
    }
  };

  const viewerElement = (
    <div
      data-viewer-fullscreen={isViewerFullscreen ? 'true' : 'false'}
      className={`${
        isViewerFullscreen ? 'fixed inset-0 z-[9999999] w-screen h-screen' : 'w-full h-full relative'
      } flex flex-col ${isWhiteDoc ? 'bg-white text-stone-900' : 'bg-[#0D1017] text-zinc-100'} overflow-hidden`}
    >
      {/* Barre d'en-tête propre avec Zoom, Plein écran et Téléchargement universel */}
      <div
        className={`w-full flex items-center justify-between gap-2 px-3 sm:px-4 py-2 ${
          isWhiteDoc
            ? 'bg-white border-b border-stone-200 text-stone-900'
            : 'bg-[#141824] border-b border-zinc-800 text-zinc-100'
        } shrink-0 z-10`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className={`w-3.5 h-3.5 ${isWhiteDoc ? 'text-indigo-600' : 'text-orange-400'} shrink-0`} />
          <span className={`text-xs font-bold ${isWhiteDoc ? 'text-stone-900' : 'text-zinc-100'} truncate`}>
            {title}
          </span>
          {displayTypeLabel && (
            <span
              className={`hidden sm:inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                isWhiteDoc
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                  : 'bg-zinc-800/90 text-zinc-300 border border-zinc-700/80'
              } shrink-0`}
            >
              {displayTypeLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isStandaloneImage && (
            <>
              <button
                type="button"
                onClick={() => setContentZoom((z) => Math.max(70, z - 10))}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isWhiteDoc ? 'text-stone-600 hover:bg-stone-100' : 'text-zinc-300 hover:bg-zinc-800'
                }`}
                title="Réduire le zoom"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setContentZoom(100)}
                className={`text-[10px] font-mono px-1 py-0.5 rounded cursor-pointer ${
                  isWhiteDoc ? 'text-stone-700 hover:bg-stone-100' : 'text-zinc-300 hover:bg-zinc-800'
                }`}
                title="Réinitialiser à 100%"
              >
                {contentZoom}%
              </button>
              <button
                type="button"
                onClick={() => setContentZoom((z) => Math.min(160, z + 10))}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isWhiteDoc ? 'text-stone-600 hover:bg-stone-100' : 'text-zinc-300 hover:bg-zinc-800'
                }`}
                title="Agrandir le zoom"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsViewerFullscreen((f) => !f)}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  isViewerFullscreen
                    ? 'bg-orange-500 hover:bg-orange-400 text-white font-bold text-[11px]'
                    : isWhiteDoc
                    ? 'text-stone-600 hover:bg-stone-100'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
                title={isViewerFullscreen ? 'Quitter le plein écran (Échap)' : 'Afficher en plein écran'}
              >
                {isViewerFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                {isViewerFullscreen && <span>Réduire</span>}
              </button>
              <button
                type="button"
                onClick={handleUniversalDownload}
                disabled={isDownloading}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60"
                title="Télécharger cette création"
              >
                {isDownloading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span className="hidden md:inline">Télécharger</span>
              </button>
            </>
          )}

          {onClose && (
            <button
              type="button"
              onClick={() => {
                setIsViewerFullscreen(false);
                onClose();
              }}
              className={`p-1.5 rounded-lg ${
                isWhiteDoc
                  ? 'text-stone-500 hover:text-stone-900 hover:bg-stone-100'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
              } transition-colors cursor-pointer shrink-0`}
              title="Fermer la création"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Corps du renderer avec StudioErrorBoundary, Suspense et zoom universel */}
      <div className="flex-1 w-full min-h-0 overflow-auto relative">
        <StudioErrorBoundary>
          <Suspense
            fallback={
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-zinc-400">
                <Loader2 className="w-8 h-8 animate-spin text-orange-400 mb-2" />
                <span className="text-xs">Chargement du contenu...</span>
              </div>
            }
          >
            {isStandaloneImage || contentZoom === 100 ? (
              renderContent()
            ) : (
              <div
                style={{
                  zoom: contentZoom / 100,
                }}
                className="w-full min-h-full"
              >
                {renderContent()}
              </div>
            )}
          </Suspense>
        </StudioErrorBoundary>
      </div>
    </div>
  );

  if (isViewerFullscreen && typeof document !== 'undefined') {
    return createPortal(viewerElement, document.body);
  }
  return viewerElement;
}

function StandaloneImageViewer({
  src,
  title,
  isInfographic = false,
}: {
  src: string;
  title: string;
  isInfographic?: boolean;
}) {
  const MIN_ZOOM = 50;
  const MAX_ZOOM = 400;

  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [zoom, setZoom] = useState<number>(100);
  const [isFull, setIsFull] = useState<boolean>(false);
  const [lightBackdrop, setLightBackdrop] = useState<boolean>(isInfographic);
  const [viewportWidth, setViewportWidth] = useState<number>(0);
  const [isDraggingMouse, setIsDraggingMouse] = useState<boolean>(false);
  const [isPinching, setIsPinching] = useState<boolean>(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef<number>(100);
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);
  const pinchStateRef = useRef<{
    active: boolean;
    initialDist: number;
    initialZoom: number;
    contentX: number;
    contentY: number;
  }>({
    active: false,
    initialDist: 0,
    initialZoom: 100,
    contentX: 0,
    contentY: 0,
  });
  const mouseDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    startScrollTop: 0,
  });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const touchMovedRef = useRef<boolean>(false);

  zoomRef.current = zoom;

  useEffect(() => {
    setStatus('loading');
    setZoom(100);
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ left: 0, top: 0 });
    }
  }, [src]);

  useEffect(() => {
    setLightBackdrop(isInfographic);
  }, [isInfographic]);

  useEffect(() => {
    if (!isFull) return;
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setZoom(100);
        setIsFull(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [isFull]);

  const toggleFullscreen = useCallback(() => {
    setZoom(100);
    setIsFull((f) => !f);
  }, []);

  // Mesurer dynamiquement la largeur réelle du conteneur pour calculer un rendu 2D sans rognage gauche/droite
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      setViewportWidth(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [isFull]);

  // Appliquer immédiatement le recalage de scroll après un changement de zoom pour éviter tout saut visuel
  useLayoutEffect(() => {
    if (!pendingScrollRef.current || !viewportRef.current) return;
    const { left, top } = pendingScrollRef.current;
    pendingScrollRef.current = null;
    viewportRef.current.scrollLeft = Math.max(0, left);
    viewportRef.current.scrollTop = Math.max(0, top);
  }, [zoom]);

  const applyZoomAtClientPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoomRaw)));
      const prevZoom = zoomRef.current;
      if (nextZoom === prevZoom) return;

      const vp = viewportRef.current;
      if (vp) {
        const rect = vp.getBoundingClientRect();
        const localX = clientX !== undefined ? clientX - rect.left : vp.clientWidth / 2;
        const localY = clientY !== undefined ? clientY - rect.top : vp.clientHeight / 2;
        const contentX = vp.scrollLeft + localX;
        const contentY = vp.scrollTop + localY;
        const ratio = nextZoom / prevZoom;
        pendingScrollRef.current = {
          left: Math.max(0, contentX * ratio - localX),
          top: Math.max(0, contentY * ratio - localY),
        };
      }
      setZoom(nextZoom);
    },
    []
  );

  // Gestion tactile mobile : zoom fluide à 2 doigts (pinch-to-zoom) + double-tap zoom + glissement libre 2D
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const getTouchDistance = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = getTouchDistance(t1, t2);
        if (dist <= 0) return;
        const rect = vp.getBoundingClientRect();
        const midX = (t1.clientX + t2.clientX) / 2 - rect.left;
        const midY = (t1.clientY + t2.clientY) / 2 - rect.top;
        pinchStateRef.current = {
          active: true,
          initialDist: dist,
          initialZoom: zoomRef.current,
          contentX: vp.scrollLeft + midX,
          contentY: vp.scrollTop + midY,
        };
        touchMovedRef.current = true;
        setIsPinching(true);
      } else if (e.touches.length === 1) {
        touchMovedRef.current = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStateRef.current.active) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = getTouchDistance(t1, t2);
        if (dist <= 0 || pinchStateRef.current.initialDist <= 0) return;

        const rect = vp.getBoundingClientRect();
        const midX = (t1.clientX + t2.clientX) / 2 - rect.left;
        const midY = (t1.clientY + t2.clientY) / 2 - rect.top;

        const nextZoom = Math.max(
          MIN_ZOOM,
          Math.min(
            MAX_ZOOM,
            Math.round(pinchStateRef.current.initialZoom * (dist / pinchStateRef.current.initialDist))
          )
        );
        const ratio = nextZoom / pinchStateRef.current.initialZoom;
        pendingScrollRef.current = {
          left: Math.max(0, pinchStateRef.current.contentX * ratio - midX),
          top: Math.max(0, pinchStateRef.current.contentY * ratio - midY),
        };
        if (nextZoom !== zoomRef.current) {
          setZoom(nextZoom);
        } else {
          vp.scrollLeft = Math.max(0, pinchStateRef.current.contentX * ratio - midX);
          vp.scrollTop = Math.max(0, pinchStateRef.current.contentY * ratio - midY);
        }
      } else if (e.touches.length === 1) {
        touchMovedRef.current = true;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (pinchStateRef.current.active && e.touches.length < 2) {
        pinchStateRef.current.active = false;
        setIsPinching(false);
        return;
      }

      // Double-tap rapide pour zoomer/dézoomer à l'endroit touché
      if (e.touches.length === 0 && !touchMovedRef.current && e.changedTouches.length === 1) {
        const touch = e.changedTouches[0];
        const now = Date.now();
        const prev = lastTapRef.current;
        if (
          prev &&
          now - prev.time < 280 &&
          Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 32
        ) {
          lastTapRef.current = null;
          const targetZoom = zoomRef.current > 115 ? 100 : 200;
          applyZoomAtClientPoint(targetZoom, touch.clientX, touch.clientY);
        } else {
          lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 15 : -15;
      applyZoomAtClientPoint(zoomRef.current + delta, e.clientX, e.clientY);
    };

    vp.addEventListener('touchstart', onTouchStart, { passive: true });
    vp.addEventListener('touchmove', onTouchMove, { passive: false });
    vp.addEventListener('touchend', onTouchEnd, { passive: true });
    vp.addEventListener('touchcancel', onTouchEnd, { passive: true });
    vp.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      vp.removeEventListener('touchstart', onTouchStart);
      vp.removeEventListener('touchmove', onTouchMove);
      vp.removeEventListener('touchend', onTouchEnd);
      vp.removeEventListener('touchcancel', onTouchEnd);
      vp.removeEventListener('wheel', onWheel);
    };
  }, [applyZoomAtClientPoint, isFull]);

  // Glisser-déplacer à la souris sur ordinateur lorsque l'image est agrandie
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!mouseDragRef.current.active || !viewportRef.current) return;
      const dx = e.clientX - mouseDragRef.current.startX;
      const dy = e.clientY - mouseDragRef.current.startY;
      viewportRef.current.scrollLeft = mouseDragRef.current.startScrollLeft - dx;
      viewportRef.current.scrollTop = mouseDragRef.current.startScrollTop - dy;
    };
    const onMouseUp = () => {
      if (!mouseDragRef.current.active) return;
      mouseDragRef.current.active = false;
      setIsDraggingMouse(false);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 100 || e.button !== 0 || !viewportRef.current) return;
    e.preventDefault();
    mouseDragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: viewportRef.current.scrollLeft,
      startScrollTop: viewportRef.current.scrollTop,
    };
    setIsDraggingMouse(true);
  };

  const handleDownload = async () => {
    try {
      const resp = await fetch(src);
      if (!resp.ok) throw new Error('download failed');
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = `${(title || 'infographie-studycloud').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60)}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    } catch {
      const a = document.createElement('a');
      a.href = src;
      a.download = `${(title || 'infographie-studycloud').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60)}.png`;
      a.click();
    }
  };

  const horizontalPad = viewportWidth >= 640 ? 48 : 24;
  const availableWidth = Math.max(240, (viewportWidth || 360) - horizontalPad);
  const baseWidth = Math.min(
    availableWidth,
    isFull ? 1380 : isInfographic ? 1080 : 920
  );
  const displayWidthPx = Math.round(baseWidth * (zoom / 100));
  const canvasWidthPx = Math.max(viewportWidth || availableWidth, displayWidthPx + horizontalPad);

  const fitFullViewport = isFull && zoom === 100 && !isInfographic;

  const viewerContent = (
    <div
      data-testid="standalone-image-viewer"
      data-fullscreen={isFull ? 'true' : 'false'}
      className={
        isFull
          ? `fixed inset-0 z-[9999999] w-screen h-screen flex flex-col overflow-hidden ${lightBackdrop ? 'bg-[#F3F4F6]' : 'bg-[#080B12]'}`
          : `w-full h-full flex flex-col ${lightBackdrop ? 'bg-[#F3F4F6]' : 'bg-[#111521]'}`
      }
    >
      {/* Barre d'actions image / affiche */}
      <div
        className={`flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b shrink-0 ${
          lightBackdrop
            ? 'bg-white border-zinc-200 text-zinc-900'
            : 'bg-[#151A28] border-zinc-800 text-zinc-100'
        }`}
      >
        <span className={`text-xs font-bold truncate ${lightBackdrop ? 'text-zinc-900' : 'text-zinc-200'}`}>
          {title}
        </span>
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setLightBackdrop((v) => !v)}
            className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
              lightBackdrop
                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                : 'bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200'
            }`}
            title={lightBackdrop ? 'Fond sombre' : 'Fond clair'}
          >
            {lightBackdrop ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => applyZoomAtClientPoint(zoom - 25)}
            className={`p-1.5 rounded-lg cursor-pointer ${
              lightBackdrop
                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                : 'bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200'
            }`}
            title="Réduire"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(100);
              if (viewportRef.current) {
                viewportRef.current.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
              }
            }}
            className={`text-[11px] font-mono min-w-[40px] text-center cursor-pointer rounded px-1 py-0.5 ${
              lightBackdrop ? 'text-zinc-700 hover:bg-zinc-100' : 'text-zinc-300 hover:bg-zinc-800'
            }`}
            title="Réinitialiser à 100%"
          >
            {zoom}%
          </button>
          <button
            type="button"
            onClick={() => applyZoomAtClientPoint(zoom + 25)}
            className={`p-1.5 rounded-lg cursor-pointer ${
              lightBackdrop
                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                : 'bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200'
            }`}
            title="Agrandir"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer shadow-sm"
            title={isFull ? 'Quitter le plein écran' : 'Afficher en plein écran'}
          >
            {isFull ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className={isFull ? 'inline' : 'hidden sm:inline'}>{isFull ? 'Réduire' : 'Plein écran'}</span>
          </button>
          {status === 'loaded' && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer shadow-sm"
              title="Télécharger l'affiche en PNG HD"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PNG HD</span>
            </button>
          )}
          {isFull && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                lightBackdrop
                  ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                  : 'bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200'
              }`}
              title="Fermer le plein écran (Échap)"
              aria-label="Fermer le plein écran"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Zone de rendu grande image zoomable (pincement 2 doigts + glissement libre gauche/droite/haut/bas) */}
      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onDoubleClick={(e) => {
          const targetZoom = zoom > 115 ? 100 : 200;
          applyZoomAtClientPoint(targetZoom, e.clientX, e.clientY);
        }}
        style={{
          touchAction: isPinching ? 'none' : 'pan-x pan-y',
          WebkitOverflowScrolling: 'touch',
        }}
        className={`flex-1 w-full min-h-0 overflow-auto select-none ${
          zoom > 100
            ? isDraggingMouse
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : 'cursor-default'
        }`}
      >
        {status === 'error' ? (
          <div className="w-full h-full min-h-[300px] flex items-center justify-center p-4">
            <div className="flex flex-col items-center justify-center text-center max-w-sm p-6 rounded-2xl bg-[#181D2B] border border-zinc-700/80 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-white">Image non disponible</h4>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Le fichier image n'a pas pu être chargé. Vérifiez votre connexion ou relancez la création depuis le menu Création.
              </p>
              <button
                type="button"
                onClick={() => setStatus('loading')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Réessayer</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            style={
              fitFullViewport
                ? { width: '100%', height: '100%' }
                : { width: `${canvasWidthPx}px`, minHeight: '100%' }
            }
            className={`relative flex justify-center p-3 sm:p-6 box-border ${
              fitFullViewport ? 'items-center' : 'items-start'
            }`}
          >
            {status === 'loading' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-zinc-500 pointer-events-none">
                <Loader2 className="w-7 h-7 animate-spin text-orange-500" />
                <span className="text-xs font-medium">Chargement de l'affiche HD...</span>
              </div>
            )}
            <img
              src={src}
              alt={title}
              draggable={false}
              crossOrigin="anonymous"
              style={
                fitFullViewport
                  ? {
                      maxWidth: 'calc(100vw - 48px)',
                      maxHeight: 'calc(100vh - 96px)',
                      width: 'auto',
                      height: 'auto',
                    }
                  : {
                      width: `${displayWidthPx}px`,
                      maxWidth: 'none',
                    }
              }
              className={`block object-contain rounded-2xl shadow-2xl transition-opacity duration-300 ${
                fitFullViewport ? '' : 'h-auto'
              } ${
                lightBackdrop ? 'border border-zinc-200 bg-white' : 'border border-white/10'
              } ${status === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
              onLoad={() => setStatus('loaded')}
              onError={() => setStatus('error')}
            />
          </div>
        )}
      </div>
    </div>
  );

  if (isFull && typeof document !== 'undefined') {
    return (
      <>
        <div className={`w-full h-full flex items-center justify-center ${lightBackdrop ? 'bg-[#F3F4F6]' : 'bg-[#111521]'}`}>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer shadow-sm"
          >
            <Minimize2 className="w-4 h-4" />
            <span>Quitter le plein écran</span>
          </button>
        </div>
        {createPortal(viewerContent, document.body)}
      </>
    );
  }

  return viewerContent;
}

export default UniversalContentRenderer;
