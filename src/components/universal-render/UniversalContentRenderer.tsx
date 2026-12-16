import React, { Suspense, lazy, Component, useState, useEffect } from 'react';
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
  }, [item?.id]);

  useEffect(() => {
    if (!isViewerFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsViewerFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isViewerFullscreen]);

  if (!item) return null;

  // Normalisation du type et des données (gère aussi content JSON stringifié depuis D1)
  const rawType = (item.type || item.toolType || '').toString().toLowerCase().trim();
  const title = item.title || item.name || 'Création';
  const rawDataCandidate = item.data || item.content || item;
  const data = (() => {
    if (typeof rawDataCandidate === 'string') {
      try {
        const parsed = JSON.parse(rawDataCandidate);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {}
    }
    return rawDataCandidate;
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

  return (
    <div
      className={`${
        isViewerFullscreen ? 'fixed inset-0 z-[9998]' : 'w-full h-full relative'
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
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isWhiteDoc ? 'text-stone-600 hover:bg-stone-100' : 'text-zinc-300 hover:bg-zinc-800'
                }`}
                title={isViewerFullscreen ? 'Quitter le plein écran' : 'Afficher en plein écran'}
              >
                {isViewerFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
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
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [zoom, setZoom] = useState(100);
  const [isFull, setIsFull] = useState(false);
  const [lightBackdrop, setLightBackdrop] = useState(isInfographic);

  useEffect(() => {
    setStatus('loading');
    setZoom(100);
  }, [src]);

  useEffect(() => {
    setLightBackdrop(isInfographic);
  }, [isInfographic]);

  useEffect(() => {
    if (!isFull) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFull]);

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

  return (
    <div
      className={
        isFull
          ? `fixed inset-0 z-[9999] flex flex-col ${lightBackdrop ? 'bg-[#F3F4F6]' : 'bg-[#0B0E17]'}`
          : `w-full h-full flex flex-col ${lightBackdrop ? 'bg-[#F3F4F6]' : 'bg-[#111521]'}`
      }
    >
      {/* Barre d'actions image / affiche */}
      <div
        className={`flex items-center justify-between gap-2 px-4 py-2.5 border-b shrink-0 ${
          lightBackdrop
            ? 'bg-white border-zinc-200 text-zinc-900'
            : 'bg-[#151A28] border-zinc-800 text-zinc-100'
        }`}
      >
        <span className={`text-xs font-bold truncate ${lightBackdrop ? 'text-zinc-900' : 'text-zinc-200'}`}>
          {title}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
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
            onClick={() => setZoom((z) => Math.max(50, z - 20))}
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
            onClick={() => setZoom(100)}
            className={`text-[11px] font-mono min-w-[40px] text-center cursor-pointer rounded px-1 py-0.5 ${
              lightBackdrop ? 'text-zinc-700 hover:bg-zinc-100' : 'text-zinc-300 hover:bg-zinc-800'
            }`}
            title="Réinitialiser à 100%"
          >
            {zoom}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(250, z + 20))}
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
            onClick={() => setIsFull((f) => !f)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer shadow-sm"
            title={isFull ? 'Quitter le plein écran' : 'Afficher en plein écran'}
          >
            {isFull ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isFull ? 'Réduire' : 'Plein écran'}</span>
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
        </div>
      </div>

      {/* Zone de rendu grande image zoomable */}
      <div className="flex-1 w-full min-h-[320px] overflow-auto flex items-start justify-center p-3 sm:p-6">
        {status === 'error' ? (
          <div className="my-auto flex flex-col items-center justify-center text-center max-w-sm p-6 rounded-2xl bg-[#181D2B] border border-zinc-700/80 space-y-3">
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
        ) : (
          <div className="relative flex items-center justify-center min-h-[260px] w-full">
            {status === 'loading' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-zinc-500">
                <Loader2 className="w-7 h-7 animate-spin text-orange-500" />
                <span className="text-xs font-medium">Chargement de l'affiche HD...</span>
              </div>
            )}
            <img
              src={src}
              alt={title}
              crossOrigin="anonymous"
              style={{
                width:
                  zoom === 100
                    ? isFull
                      ? 'min(96vw, 1380px)'
                      : isInfographic
                      ? 'min(100%, 1080px)'
                      : 'min(100%, 920px)'
                    : `${zoom}%`,
                maxWidth: zoom <= 100 ? '100%' : 'none',
              }}
              className={`h-auto object-contain rounded-2xl shadow-2xl transition-opacity duration-300 ${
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
}

export default UniversalContentRenderer;
