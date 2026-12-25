import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FolderInput,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { renderAsync } from 'docx-preview';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { DriveProFileIcon } from '../drive-pro/DriveProFileIcons';
import { formatDriveBytes } from '../drive-pro/types';
import { isSafeDownloadUrl } from './StudyHrUi';
import type { StudyHrDocument } from './types';

type PreviewKind =
  | 'pdf'
  | 'image'
  | 'text'
  | 'csv'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'audio'
  | 'video'
  | 'unsupported';

function getFileExt(fileName: string): string {
  const m = String(fileName || '').match(/\.([a-zA-Z0-9]{1,8})$/);
  return m ? m[1].toLowerCase() : '';
}

function detectPreviewKind(extension: string, mimeType: string): PreviewKind {
  const ext = String(extension || '').toLowerCase();
  const mime = String(mimeType || '').toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'].includes(ext) || mime.startsWith('image/')) {
    return 'image';
  }
  if (ext === 'csv') return 'csv';
  if (['txt', 'md', 'json', 'log', 'xml', 'yml', 'yaml'].includes(ext) || mime.startsWith('text/')) {
    return 'text';
  }
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx';
  if (ext === 'pptx') return 'pptx';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) || mime.startsWith('audio/')) return 'audio';
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext) || mime.startsWith('video/')) return 'video';
  return 'unsupported';
}

function parseCsvRows(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 300);
  const sep = lines[0]?.includes(';') && !lines[0]?.includes(',') ? ';' : ',';
  return lines.map((line) => line.split(sep).map((cell) => cell.replace(/^"|"$/g, '').trim()));
}

function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function buildAxioForceDownloadUrl(rawUrl?: string | null): string {
  if (!rawUrl || !isSafeDownloadUrl(rawUrl)) return '';
  return rawUrl.includes('?') ? `${rawUrl}&dl=1` : `${rawUrl}?dl=1`;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

const AxioVideoPlayer: React.FC<{ src: string; title: string }> = ({ src, title }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused || vid.ended) void vid.play().catch(() => {});
    else vid.pause();
  };

  const skipBy = (delta: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    const max = Number.isFinite(vid.duration) ? vid.duration : duration;
    const next = Math.min(max || 0, Math.max(0, vid.currentTime + delta));
    vid.currentTime = next;
    setCurrentTime(next);
  };

  const toggleFullscreen = () => {
    const container = containerRef.current;
    const vid = videoRef.current as any;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    if (container && container.requestFullscreen) {
      void container.requestFullscreen().catch(() => {
        if (vid?.webkitEnterFullscreen) vid.webkitEnterFullscreen();
      });
    } else if (vid?.webkitEnterFullscreen) {
      vid.webkitEnterFullscreen();
    }
  };

  const playedPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div ref={containerRef} className="axio-media-dark flex-1 min-h-0 w-full flex flex-col bg-[#0B1117] overflow-hidden">
      <div className="flex-1 min-h-0 w-full p-2 sm:p-4 flex items-center justify-center overflow-hidden">
        <div className="relative w-full h-full max-w-5xl rounded-lg bg-black border border-[#243440] overflow-hidden flex items-center justify-center shadow-2xl">
          {mediaError ? (
            <div className="p-6 text-center text-[13px] text-[#FCA5A5] max-w-sm">{mediaError}</div>
          ) : (
            <>
              <video
                ref={videoRef}
                src={src}
                playsInline
                preload="metadata"
                aria-label={title}
                onClick={togglePlay}
                onLoadedMetadata={(e) => {
                  const vid = e.currentTarget;
                  if (Number.isFinite(vid.duration)) setDuration(vid.duration);
                  vid.playbackRate = playbackRate;
                }}
                onTimeUpdate={(e) => {
                  const vid = e.currentTarget;
                  setCurrentTime(vid.currentTime);
                  if (Number.isFinite(vid.duration) && vid.duration > 0) setDuration(vid.duration);
                }}
                onPlay={() => {
                  setIsPlaying(true);
                  setIsBuffering(false);
                }}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                onWaiting={() => setIsBuffering(true)}
                onCanPlay={() => setIsBuffering(false)}
                onError={() =>
                  setMediaError('Impossible de lire ce format vidéo dans le navigateur. Téléchargez le fichier pour le lire.')
                }
                className="w-full h-full max-w-full max-h-full object-contain cursor-pointer"
              />
              {!isPlaying && !isBuffering && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label="Lire la vidéo"
                  className="absolute w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#435BFF]/90 hover:bg-[#556BFF] text-white shadow-2xl flex items-center justify-center transition-transform hover:scale-105 cursor-pointer"
                >
                  <Play className="w-6 h-6 sm:w-7 sm:h-7 ml-0.5 fill-white" />
                </button>
              )}
              {isBuffering && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
                  <Loader2 className="w-8 h-8 animate-spin text-[#435BFF]" />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="shrink-0 bg-[#141E27] border-t border-[#293746] px-3 sm:px-5 py-2.5 sm:py-3">
        <div className="max-w-5xl mx-auto space-y-2">
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] sm:text-[12px] font-medium text-[#E7EDF2] tabular-nums shrink-0 min-w-[40px]">
              {formatMediaTime(currentTime)}
            </span>
            <div className="relative flex-1 h-5 flex items-center">
              <div className="w-full h-1.5 rounded-full bg-[#243440] overflow-hidden relative">
                <div className="absolute inset-y-0 left-0 bg-[#435BFF]" style={{ width: `${playedPercent}%` }} />
              </div>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.1}
                value={Math.min(currentTime, duration || 0)}
                aria-label="Avancement de la vidéo"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (videoRef.current) videoRef.current.currentTime = v;
                  setCurrentTime(v);
                }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </div>
            <span className="text-[11px] sm:text-[12px] text-[#9AAAB6] tabular-nums shrink-0 min-w-[40px] text-right">
              {formatMediaTime(duration)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={togglePlay}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#435BFF] hover:bg-[#556BFF] text-white text-[12px] font-medium cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5 fill-white" /> : <Play className="w-3.5 h-3.5 fill-white" />}
                <span className="hidden sm:inline">{isPlaying ? 'Pause' : 'Lecture'}</span>
              </button>
              <button
                type="button"
                onClick={() => skipBy(-10)}
                className="inline-flex items-center gap-1 h-8 px-2 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[11.5px] text-[#E7EDF2] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>10s</span>
              </button>
              <button
                type="button"
                onClick={() => skipBy(10)}
                className="inline-flex items-center gap-1 h-8 px-2 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[11.5px] text-[#E7EDF2] cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>10s</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  const vid = videoRef.current;
                  if (!vid) return;
                  const nextMuted = !muted;
                  vid.muted = nextMuted;
                  setMuted(nextMuted);
                }}
                className="p-2 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[#E7EDF2] cursor-pointer"
              >
                {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5 text-[#FCA5A5]" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  if (videoRef.current) {
                    videoRef.current.volume = val;
                    videoRef.current.muted = val === 0;
                    setMuted(val === 0);
                  }
                }}
                className="hidden sm:block w-20 h-1.5 rounded-lg appearance-none bg-[#243440] accent-[#435BFF] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => {
                  const idx = PLAYBACK_RATES.indexOf(playbackRate);
                  const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
                  setPlaybackRate(next);
                  if (videoRef.current) videoRef.current.playbackRate = next;
                }}
                className="h-8 px-2.5 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[11.5px] font-medium text-[#E7EDF2] tabular-nums cursor-pointer"
              >
                {playbackRate}×
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                className="p-2 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[#E7EDF2] cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const AxioAudioPlayer: React.FC<{ src: string; doc: StudyHrDocument; ext: string }> = ({ src, doc, ext }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused || el.ended) void el.play().catch(() => {});
    else el.pause();
  };

  const skipBy = (delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    const next = Math.min(el.duration || duration || 0, Math.max(0, el.currentTime + delta));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const playedPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="axio-media-dark flex-1 min-h-0 overflow-y-auto flex items-center justify-center p-4 sm:p-6 bg-[#0B1117]">
      <div className="w-full max-w-lg rounded-xl bg-[#1B2632] border border-[#293746] shadow-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3.5">
          <DriveProFileIcon extension={ext} mimeType={doc.mimeType} size={48} className="shrink-0" />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-[#E7EDF2] truncate">{doc.title}</div>
            <div className="text-[12px] text-[#7E94A6] mt-0.5">
              {formatDriveBytes(doc.sizeBytes)} · Audio
            </div>
          </div>
        </div>

        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          className="hidden"
        />

        <div className="flex items-center gap-2.5">
          <span className="text-[11.5px] text-[#E7EDF2] tabular-nums shrink-0 min-w-[40px]">
            {formatMediaTime(currentTime)}
          </span>
          <div className="relative flex-1 h-5 flex items-center">
            <div className="w-full h-1.5 rounded-full bg-[#141E27] overflow-hidden relative">
              <div className="absolute inset-y-0 left-0 bg-[#435BFF]" style={{ width: `${playedPercent}%` }} />
            </div>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              aria-label="Avancement audio"
              onChange={(e) => {
                const v = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = v;
                setCurrentTime(v);
              }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>
          <span className="text-[11.5px] text-[#9AAAB6] tabular-nums shrink-0 min-w-[40px] text-right">
            {formatMediaTime(duration)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#435BFF] hover:bg-[#556BFF] text-white text-[12.5px] font-medium cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white" />}
              <span>{isPlaying ? 'Pause' : 'Lecture'}</span>
            </button>
            <button
              type="button"
              onClick={() => skipBy(-10)}
              className="inline-flex items-center gap-1 h-9 px-2.5 rounded-md bg-[#141E27] hover:bg-[#243440] border border-[#293746] text-[12px] text-[#E7EDF2] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>10s</span>
            </button>
            <button
              type="button"
              onClick={() => skipBy(10)}
              className="inline-flex items-center gap-1 h-9 px-2.5 rounded-md bg-[#141E27] hover:bg-[#243440] border border-[#293746] text-[12px] text-[#E7EDF2] cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>10s</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              if (audioRef.current) {
                audioRef.current.muted = !muted;
                setMuted(!muted);
              }
            }}
            className="p-2 rounded-md bg-[#141E27] hover:bg-[#243440] border border-[#293746] text-[#E7EDF2] cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#FCA5A5]" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};

export const StudyHrDocumentPreviewModal: React.FC<{
  doc: StudyHrDocument | null;
  ownerLabel?: string;
  canManage?: boolean;
  onClose: () => void;
  onRename?: (doc: StudyHrDocument) => void;
  onMove?: (doc: StudyHrDocument) => void;
  onDelete?: (doc: StudyHrDocument) => void;
}> = ({ doc, ownerLabel, canManage = false, onClose, onRename, onMove, onDelete }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotation, setImgRotation] = useState(0);
  const [textContent, setTextContent] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [docxBuffer, setDocxBuffer] = useState<ArrayBuffer | null>(null);
  const [xlsxSheets, setXlsxSheets] = useState<Record<string, any[][]>>({});
  const [activeSheet, setActiveSheet] = useState('');
  const [pptxSlides, setPptxSlides] = useState<Array<{ num: number; texts: string[] }>>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);

  const docxHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  useEffect(() => {
    if (!docxBuffer || !docxHostRef.current) return;
    let cancelled = false;
    const host = docxHostRef.current;
    host.innerHTML = '';
    renderAsync(docxBuffer, host, undefined, {
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
    }).catch(() => {
      if (!cancelled) {
        setPreviewError('Aperçu Word indisponible pour ce document. Téléchargez-le pour l’ouvrir.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [docxBuffer]);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    let createdBlobUrl: string | null = null;

    setBlobUrl(null);
    setPreviewError(null);
    setTextContent('');
    setDocxBuffer(null);
    setXlsxSheets({});
    setActiveSheet('');
    setPptxSlides([]);
    setActiveSlideIdx(0);
    setImgZoom(1);
    setImgRotation(0);

    const ext = getFileExt(doc.fileName);
    const kind = detectPreviewKind(ext, doc.mimeType);
    const safeUrl = doc.downloadUrl && isSafeDownloadUrl(doc.downloadUrl) ? doc.downloadUrl : '';

    if (!safeUrl) {
      setPreviewError('Lien sécurisé indisponible. Actualisez la page puis réessayez.');
      setLoadingPreview(false);
      return;
    }

    if (kind === 'unsupported') {
      setLoadingPreview(false);
      return;
    }

    if (kind === 'image' || kind === 'audio' || kind === 'video') {
      setLoadingPreview(false);
      return;
    }

    const loadContent = async () => {
      setLoadingPreview(true);
      try {
        const resp = await fetch(safeUrl);
        if (!resp.ok) throw new Error(`Impossible de charger ce fichier (code ${resp.status}).`);
        const buf = await resp.arrayBuffer();
        if (cancelled) return;

        if (kind === 'pdf') {
          const blob = new Blob([buf], { type: 'application/pdf' });
          createdBlobUrl = URL.createObjectURL(blob);
          setBlobUrl(createdBlobUrl);
        } else if (kind === 'text' || kind === 'csv') {
          const decoded = new TextDecoder('utf-8', { fatal: false }).decode(buf);
          setTextContent(decoded.slice(0, 400_000));
        } else if (kind === 'docx') {
          setDocxBuffer(buf);
        } else if (kind === 'xlsx') {
          const wb = XLSX.read(buf, { type: 'array' });
          const sheetsMap: Record<string, any[][]> = {};
          for (const name of wb.SheetNames) {
            const ws = wb.Sheets[name];
            sheetsMap[name] = (XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][]).slice(0, 300);
          }
          setXlsxSheets(sheetsMap);
          setActiveSheet(wb.SheetNames[0] || '');
        } else if (kind === 'pptx') {
          const zip = await JSZip.loadAsync(buf);
          const slideFiles = Object.keys(zip.files)
            .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
            .sort((a, b) => {
              const na = Number(/slide(\d+)\.xml/i.exec(a)?.[1] || 0);
              const nb = Number(/slide(\d+)\.xml/i.exec(b)?.[1] || 0);
              return na - nb;
            });
          const slides: Array<{ num: number; texts: string[] }> = [];
          for (let i = 0; i < slideFiles.length; i++) {
            const xml = await zip.files[slideFiles[i]].async('text');
            const matches = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g))
              .map((m) =>
                m[1]
                  .replace(/&amp;/g, '&')
                  .replace(/&lt;/g, '<')
                  .replace(/&gt;/g, '>')
                  .replace(/&quot;/g, '"')
                  .trim()
              )
              .filter(Boolean);
            slides.push({ num: i + 1, texts: matches });
          }
          setPptxSlides(slides);
          setActiveSlideIdx(0);
        }
      } catch (err: any) {
        if (!cancelled) setPreviewError(err?.message || 'Erreur lors du chargement du fichier.');
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    };

    void loadContent();

    return () => {
      cancelled = true;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [doc?.id, doc?.downloadUrl]);

  if (!doc) return null;

  const ext = getFileExt(doc.fileName);
  const kind = detectPreviewKind(ext, doc.mimeType);
  const safeInlineUrl = doc.downloadUrl && isSafeDownloadUrl(doc.downloadUrl) ? doc.downloadUrl : '';
  const forceDownloadUrl = buildAxioForceDownloadUrl(doc.downloadUrl);

  const previewMarkup = (
    <div className="fixed inset-0 z-[99995] bg-black/90 flex flex-col">
      {/* Barre supérieure du lecteur intégré Axio (style Espace Cloud Pro) */}
      <header className="h-14 px-2.5 sm:px-4 bg-[#10172D] border-b border-[#293451] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Retour aux fichiers"
            title="Retour"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#151E38] hover:bg-[#1D284A] border border-[#293451] text-[#F4F6FF] text-[12px] font-semibold shrink-0 cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Retour</span>
          </button>
          <DriveProFileIcon extension={ext} mimeType={doc.mimeType} size={26} className="shrink-0 hidden xs:block" />
          <div className="min-w-0">
            <h2 className="text-[13.5px] sm:text-[14px] font-semibold text-[#F4F6FF] truncate">{doc.title}</h2>
            <p className="text-[11px] text-[#8DA0FF] truncate">
              {formatDriveBytes(doc.sizeBytes)} · {doc.category || 'Document'}
              {ownerLabel ? ` · ${ownerLabel}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {forceDownloadUrl && (
            <a
              href={forceDownloadUrl}
              download={doc.fileName}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#435BFF] hover:bg-[#556BFF] text-white text-[12px] font-semibold cursor-pointer shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Télécharger</span>
            </a>
          )}
          {canManage && onRename && (
            <button
              type="button"
              onClick={() => onRename(doc)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#151E38] hover:bg-[#1D284A] border border-[#293451] text-[#F4F6FF] text-[12px] font-medium cursor-pointer transition-colors"
              title="Renommer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Renommer</span>
            </button>
          )}
          {canManage && onMove && (
            <button
              type="button"
              onClick={() => onMove(doc)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#151E38] hover:bg-[#1D284A] border border-[#293451] text-[#F4F6FF] text-[12px] font-medium cursor-pointer transition-colors"
              title="Déplacer / Classer"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Déplacer</span>
            </button>
          )}
          {canManage && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(doc)}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#F16B78]/15 hover:bg-[#F16B78]/25 border border-[#F16B78]/40 text-[#F16B78] cursor-pointer transition-colors"
              title="Supprimer"
              aria-label="Supprimer le fichier"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le lecteur"
            title="Fermer"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#151E38] hover:bg-[#1D284A] border border-[#293451] text-[#F4F6FF] cursor-pointer ml-0.5 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Corps du lecteur */}
      <div className="flex-1 min-h-0 flex flex-col bg-[#090E22] overflow-hidden relative">
        {loadingPreview ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[#A3AEC7]">
            <Loader2 className="w-7 h-7 animate-spin text-[#435BFF]" />
            <span className="text-[13px]">Ouverture sécurisée du document…</span>
          </div>
        ) : previewError ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
            <DriveProFileIcon extension={ext} mimeType={doc.mimeType} size={56} className="mb-4" />
            <p className="text-[13.5px] font-medium text-[#F16B78] mb-4">{previewError}</p>
            {forceDownloadUrl && (
              <a
                href={forceDownloadUrl}
                download={doc.fileName}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#435BFF] hover:bg-[#556BFF] text-white text-[13px] font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger le fichier original</span>
              </a>
            )}
          </div>
        ) : kind === 'pdf' && blobUrl ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="md:hidden flex items-center justify-between px-3 py-2 bg-[#10172D] border-b border-[#293451] text-[12px] shrink-0">
              <span className="text-[#A3AEC7]">Lecteur PDF intégré</span>
              <a
                href={blobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#8DA0FF] font-medium hover:underline"
              >
                Ouvrir en plein écran
              </a>
            </div>
            <iframe
              src={blobUrl}
              title={doc.title}
              className="flex-1 min-h-0 w-full h-full border-0 bg-[#0B1120]"
            />
          </div>
        ) : kind === 'image' && safeInlineUrl ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex items-center justify-center gap-2 py-2 bg-[#10172D] border-b border-[#293451] shrink-0">
              <button
                type="button"
                onClick={() => setImgZoom((z) => Math.max(0.25, z - 0.25))}
                className="p-1.5 rounded-lg bg-[#151E38] border border-[#293451] text-[#F4F6FF] hover:bg-[#1D284A] cursor-pointer"
                title="Zoom -"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setImgZoom(1);
                  setImgRotation(0);
                }}
                title="Réinitialiser"
                className="text-[12px] font-semibold text-[#A3AEC7] hover:text-[#F4F6FF] min-w-[48px] text-center tabular-nums cursor-pointer"
              >
                {Math.round(imgZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setImgZoom((z) => Math.min(4, z + 0.25))}
                className="p-1.5 rounded-lg bg-[#151E38] border border-[#293451] text-[#F4F6FF] hover:bg-[#1D284A] cursor-pointer"
                title="Zoom +"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setImgRotation((r) => (r + 90) % 360)}
                className="p-1.5 rounded-lg bg-[#151E38] border border-[#293451] text-[#F4F6FF] hover:bg-[#1D284A] cursor-pointer"
                title="Pivoter"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-3 sm:p-6">
              <img
                src={safeInlineUrl}
                alt={doc.title}
                style={{ transform: `scale(${imgZoom}) rotate(${imgRotation}deg)` }}
                className="max-w-full max-h-full object-contain transition-transform duration-150 rounded shadow-2xl"
              />
            </div>
          </div>
        ) : kind === 'csv' ? (
          <div className="flex-1 min-h-0 overflow-auto p-2.5 sm:p-4">
            <div className="rounded-xl bg-[#10172D] border border-[#293451] overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <tbody>
                  {parseCsvRows(textContent).map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={
                        rIdx === 0
                          ? 'bg-[#151E38] font-semibold text-[#F4F6FF] border-b border-[#293451]'
                          : 'border-b border-[#293451]/50 text-[#F4F6FF] hover:bg-[#151E38]/60'
                      }
                    >
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2 whitespace-nowrap">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : kind === 'text' ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2.5 sm:p-4">
            <div className="flex justify-end mb-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(textContent).catch(() => {});
                  setCopiedText(true);
                  setTimeout(() => setCopiedText(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#151E38] hover:bg-[#1D284A] border border-[#293451] text-[12px] font-medium text-[#F4F6FF] cursor-pointer"
              >
                {copiedText ? <Check className="w-3.5 h-3.5 text-[#27C58A]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedText ? 'Copié' : 'Copier le texte'}</span>
              </button>
            </div>
            <pre className="flex-1 min-h-0 overflow-auto rounded-xl bg-[#050817] border border-[#293451] p-3 sm:p-4 text-[12.5px] leading-relaxed text-[#F4F6FF] font-mono whitespace-pre-wrap break-words">
              {textContent}
            </pre>
          </div>
        ) : kind === 'docx' ? (
          <div className="flex-1 min-h-0 overflow-auto p-2.5 sm:p-5 bg-[#090E22]">
            <div
              ref={docxHostRef}
              className="max-w-4xl mx-auto bg-white text-black rounded-xl shadow-2xl p-3 sm:p-6 min-h-[320px] overflow-x-auto"
            />
          </div>
        ) : kind === 'xlsx' ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2.5 sm:p-4">
            {Object.keys(xlsxSheets).length > 1 && (
              <div className="flex items-center gap-1.5 mb-3 overflow-x-auto pb-1 shrink-0">
                {Object.keys(xlsxSheets).map((sheetName) => (
                  <button
                    key={sheetName}
                    type="button"
                    onClick={() => setActiveSheet(sheetName)}
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-medium shrink-0 cursor-pointer ${
                      activeSheet === sheetName
                        ? 'bg-[#27C58A] text-[#051B11]'
                        : 'bg-[#10172D] text-[#A3AEC7] border border-[#293451] hover:text-white'
                    }`}
                  >
                    {sheetName}
                  </button>
                ))}
              </div>
            )}
            <div className="flex-1 min-h-0 overflow-auto rounded-xl bg-[#10172D] border border-[#293451]">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <tbody>
                  {(xlsxSheets[activeSheet] || []).map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={
                        rIdx === 0
                          ? 'bg-[#151E38] font-semibold text-[#F4F6FF] border-b border-[#293451]'
                          : 'border-b border-[#293451]/50 text-[#F4F6FF]'
                      }
                    >
                      {(Array.isArray(row) ? row : []).map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2 border-r border-[#293451]/40 whitespace-nowrap">
                          {cell !== undefined && cell !== null ? String(cell) : ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : kind === 'pptx' ? (
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center p-3 sm:p-6">
            {pptxSlides.length > 0 ? (
              <div className="w-full max-w-3xl my-auto">
                <div className="rounded-xl bg-[#10172D] border border-[#293451] p-5 sm:p-8 min-h-[240px] sm:min-h-[320px] flex flex-col justify-center space-y-3 shadow-2xl">
                  <div className="text-[11px] uppercase tracking-wider text-[#F4B94F] font-semibold">
                    Diapositive {pptxSlides[activeSlideIdx]?.num} / {pptxSlides.length}
                  </div>
                  {(pptxSlides[activeSlideIdx]?.texts || []).length > 0 ? (
                    pptxSlides[activeSlideIdx].texts.map((t, i) => (
                      <p
                        key={i}
                        className={
                          i === 0
                            ? 'text-[17px] sm:text-[20px] font-semibold text-[#F4F6FF]'
                            : 'text-[13px] sm:text-[14px] text-[#A3AEC7] leading-relaxed'
                        }
                      >
                        {t}
                      </p>
                    ))
                  ) : (
                    <p className="text-[13px] text-[#6E7CA0]">Diapositive visuelle sans texte extractible.</p>
                  )}
                </div>
                <div className="flex items-center justify-center gap-3 mt-4">
                  <button
                    type="button"
                    disabled={activeSlideIdx === 0}
                    onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#151E38] border border-[#293451] text-[12px] text-[#F4F6FF] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" /> Précédente
                  </button>
                  <span className="text-[12px] text-[#A3AEC7]">
                    {activeSlideIdx + 1} / {pptxSlides.length}
                  </span>
                  <button
                    type="button"
                    disabled={activeSlideIdx >= pptxSlides.length - 1}
                    onClick={() => setActiveSlideIdx((i) => Math.min(pptxSlides.length - 1, i + 1))}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#151E38] border border-[#293451] text-[12px] text-[#F4F6FF] disabled:opacity-40 cursor-pointer"
                  >
                    Suivante <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-[#A3AEC7]">
                Aucune diapositive lisible. Téléchargez la présentation pour l’ouvrir.
              </p>
            )}
          </div>
        ) : kind === 'audio' && safeInlineUrl ? (
          <AxioAudioPlayer src={safeInlineUrl} doc={doc} ext={ext} />
        ) : kind === 'video' && safeInlineUrl ? (
          <AxioVideoPlayer src={safeInlineUrl} title={doc.title} />
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
            <DriveProFileIcon extension={ext} mimeType={doc.mimeType} size={64} className="mb-4" />
            <h3 className="text-[16px] font-semibold text-[#F4F6FF]">{doc.title}</h3>
            <p className="text-[13px] text-[#A3AEC7] mt-1.5 leading-relaxed">
              L’aperçu intégré n’est pas disponible pour le format{' '}
              <strong className="text-[#F4F6FF]">.{(ext || 'inconnu').toUpperCase()}</strong>.
            </p>
            <p className="text-[12px] text-[#6E7CA0] mt-1">
              Taille : {formatDriveBytes(doc.sizeBytes)} · {doc.fileName}
            </p>
            {forceDownloadUrl && (
              <a
                href={forceDownloadUrl}
                download={doc.fileName}
                className="mt-5 inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#435BFF] hover:bg-[#556BFF] text-white text-[13px] font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger le fichier</span>
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(previewMarkup, document.body) : previewMarkup;
};
