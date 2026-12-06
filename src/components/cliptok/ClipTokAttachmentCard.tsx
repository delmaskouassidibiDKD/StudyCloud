import React, { useState, useEffect, useCallback } from 'react';
import { ArrowDown, Play, Loader2, ZoomIn, Film, Check } from 'lucide-react';
import { FileIconBadge } from '../FileIconBadge';
import { fetchClipTokEncryptedMediaBuffer } from '../../services/api';
import { decryptMediaBufferToBlob } from '../../utils/cliptokCrypto';

// Cache mémoire des médias déjà déchiffrés en arrière-plan pour la session (zéro re-téléchargement)
const decryptedMediaUrlCache = new Map<string, string>();
const decryptedMediaBlobCache = new Map<string, Blob>();

export function getCachedDecryptedClipTokBlob(cacheKey: string): Blob | null {
  return decryptedMediaBlobCache.get(cacheKey) || null;
}

export function setCachedClipTokMediaUrl(cacheKey: string, url: string, blob?: Blob): void {
  if (url) decryptedMediaUrlCache.set(cacheKey, url);
  if (blob) decryptedMediaBlobCache.set(cacheKey, blob);
}

interface ClipTokAttachmentCardProps {
  messageId: string;
  kind: 'image' | 'video' | 'document';
  url: string;
  fileName: string;
  fileMime?: string;
  fileSize?: number;
  durationSec?: number;
  pageCount?: number;
  previewDataUrl?: string;
  localObjectUrl?: string;
  isEncrypted?: boolean;
  encryptionIv?: string;
  encryptionKey?: string;
  isMine: boolean;
  isDownloadedByMe: boolean;
  isUploading?: boolean;
  uploadProgress?: number;
  isLight?: boolean;
  onClaimDownload: (messageId: string) => Promise<boolean>;
  onZoomImage?: (url: string) => void;
  onNotify?: (msg: string) => void;
}

function formatFileSize(bytes?: number): string {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return '';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} ko`;
  return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export const ClipTokAttachmentCard: React.FC<ClipTokAttachmentCardProps> = ({
  messageId,
  kind,
  url,
  fileName,
  fileMime = 'application/octet-stream',
  fileSize,
  durationSec,
  pageCount,
  previewDataUrl,
  localObjectUrl,
  isEncrypted = false,
  encryptionIv = '',
  encryptionKey = '',
  isMine,
  isDownloadedByMe,
  isUploading = false,
  uploadProgress = 0,
  isLight = false,
  onClaimDownload,
  onZoomImage,
  onNotify,
}) => {
  const cacheKey = `${messageId}::${url}`;
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (localObjectUrl) return localObjectUrl;
    if (decryptedMediaUrlCache.has(cacheKey)) return decryptedMediaUrlCache.get(cacheKey) || null;
    const requiresAuthFetch = url.includes('/api/cliptok/media/');
    if (!isEncrypted && !requiresAuthFetch && url && (isMine || isDownloadedByMe)) return url;
    return null;
  });
  const [isDownloading, setIsDownloading] = useState(false);
  const [isPlayingVideo, setIsPlayingVideo] = useState(false);

  const ext = (fileName.split('.').pop() || '').toUpperCase();
  const sizeLabel = formatFileSize(fileSize);

  // Déchiffrement & chargement silencieux en arrière-plan (avec JWT strict pour tout média privé ClipTok)
  const loadMediaSilently = useCallback(async (): Promise<string | null> => {
    if (localObjectUrl) return localObjectUrl;
    const cached = decryptedMediaUrlCache.get(cacheKey);
    if (cached) {
      setResolvedUrl(cached);
      return cached;
    }
    if (!url) return null;

    if (!isEncrypted) {
      if (url.includes('/api/cliptok/media/')) {
        const buf = await fetchClipTokEncryptedMediaBuffer(url);
        const blob = new Blob([buf], { type: fileMime || 'application/octet-stream' });
        const objUrl = URL.createObjectURL(blob);
        decryptedMediaUrlCache.set(cacheKey, objUrl);
        decryptedMediaBlobCache.set(cacheKey, blob);
        setResolvedUrl(objUrl);
        return objUrl;
      }
      decryptedMediaUrlCache.set(cacheKey, url);
      setResolvedUrl(url);
      return url;
    }
    if (!encryptionKey || !encryptionIv) return null;

    const buf = await fetchClipTokEncryptedMediaBuffer(url);
    const blob = await decryptMediaBufferToBlob(buf, encryptionKey, encryptionIv, fileMime);
    const objUrl = URL.createObjectURL(blob);
    decryptedMediaUrlCache.set(cacheKey, objUrl);
    decryptedMediaBlobCache.set(cacheKey, blob);
    setResolvedUrl(objUrl);
    return objUrl;
  }, [cacheKey, localObjectUrl, url, isEncrypted, encryptionKey, encryptionIv, fileMime]);

  // Pour les images déjà possédées/téléchargées : charger automatiquement en arrière-plan
  useEffect(() => {
    if (kind !== 'image') return;
    if (resolvedUrl) return;
    if (!isMine && !isDownloadedByMe) return;
    if (isUploading) return;
    loadMediaSilently().catch(() => {});
  }, [kind, resolvedUrl, isMine, isDownloadedByMe, isUploading, loadMediaSilently]);

  // Clic téléchargement destinataire (enregistre la facturation stockage + télécharge & déchiffre en arrière-plan)
  const handleReceiverDownload = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isDownloading || isUploading) return;
    setIsDownloading(true);
    try {
      if (!isMine && !isDownloadedByMe) {
        const ok = await onClaimDownload(messageId);
        if (!ok) {
          setIsDownloading(false);
          return;
        }
      }
      const readyUrl = await loadMediaSilently();
      if (kind === 'video' && readyUrl) {
        setIsPlayingVideo(true);
      } else if (kind === 'document' && readyUrl) {
        const a = document.createElement('a');
        a.href = isEncrypted ? readyUrl : `${readyUrl}${readyUrl.includes('?') ? '&' : '?'}download=1`;
        a.download = fileName || 'document';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err: any) {
      if (onNotify) onNotify(err?.message || 'Téléchargement impossible.');
    } finally {
      setIsDownloading(false);
    }
  };

  // Clic ouvrir/télécharger un document déjà possédé
  const handleOpenDocument = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isUploading) return;
    if (!isMine && !isDownloadedByMe) {
      await handleReceiverDownload(e);
      return;
    }
    setIsDownloading(true);
    try {
      const readyUrl = resolvedUrl || (await loadMediaSilently());
      if (!readyUrl) throw new Error('Fichier indisponible.');
      const a = document.createElement('a');
      a.href = isEncrypted || readyUrl.startsWith('blob:') ? readyUrl : `${readyUrl}${readyUrl.includes('?') ? '&' : '?'}download=1`;
      a.download = fileName || 'document';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err: any) {
      if (onNotify) onNotify(err?.message || 'Ouverture du document impossible.');
    } finally {
      setIsDownloading(false);
    }
  };

  // =========================================================================
  // 1. IMAGE (Auto-chargée pour expéditeur / déjà téléchargée ; Flèche ↓ pour destinataire)
  // =========================================================================
  if (kind === 'image') {
    const needsDownload = !isMine && !isDownloadedByMe && !resolvedUrl;
    const displaySrc = resolvedUrl || previewDataUrl || '';

    return (
      <div className="relative rounded-xl overflow-hidden border border-white/15 bg-black/25 min-w-[180px] max-w-[270px]">
        {displaySrc ? (
          <img
            src={displaySrc}
            alt={fileName || 'Photo'}
            onClick={() => {
              if (!needsDownload && resolvedUrl && onZoomImage) onZoomImage(resolvedUrl);
            }}
            className={`max-h-64 w-full object-cover rounded-xl transition ${
              needsDownload ? 'blur-md scale-105 brightness-75' : 'cursor-zoom-in'
            }`}
          />
        ) : (
          <div className="w-[220px] h-[160px] flex items-center justify-center bg-black/20">
            <Loader2 className="w-6 h-6 animate-spin text-white/70" />
          </div>
        )}

        {/* Progression circulaire pendant l'envoi (Image 1) */}
        {isUploading && (
          <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
            <div className="w-12 h-12 rounded-full bg-black/70 border border-white/25 flex items-center justify-center text-[11px] font-black text-white shadow-lg">
              {uploadProgress > 0 && uploadProgress < 100 ? `${uploadProgress}%` : <Loader2 className="w-5 h-5 animate-spin" />}
            </div>
          </div>
        )}

        {/* Flèche ↓ Télécharger pour le destinataire avant téléchargement */}
        {needsDownload && !isUploading && (
          <button
            type="button"
            onClick={handleReceiverDownload}
            className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/35 hover:bg-black/45 transition cursor-pointer"
          >
            <span className="w-11 h-11 rounded-full bg-black/70 border border-white/30 text-white flex items-center justify-center shadow-lg">
              {isDownloading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ArrowDown className="w-5 h-5" />}
            </span>
            {sizeLabel && (
              <span className="px-2.5 py-0.5 rounded-full bg-black/70 text-[10.5px] font-bold text-white">
                {sizeLabel}
              </span>
            )}
          </button>
        )}

        {!needsDownload && !isUploading && resolvedUrl && onZoomImage && (
          <button
            type="button"
            onClick={() => onZoomImage(resolvedUrl)}
            className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/60 text-white opacity-80 hover:opacity-100 transition cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. VIDÉO <= 60s (Style exact bas de l'Image 1 : miniature + Play centré + 🎥 0:16)
  // =========================================================================
  if (kind === 'video') {
    const needsDownload = !isMine && !isDownloadedByMe && !resolvedUrl;
    const durLabel = formatDuration(durationSec);

    if (isPlayingVideo && resolvedUrl) {
      return (
        <div className="rounded-xl overflow-hidden border border-white/15 bg-black max-w-[290px]">
          <video
            src={resolvedUrl}
            controls
            autoPlay
            playsInline
            className="max-h-72 w-full object-contain bg-black rounded-xl"
          />
        </div>
      );
    }

    return (
      <div
        onClick={handleReceiverDownload}
        className="relative rounded-xl overflow-hidden border border-white/15 bg-[#090612] w-[245px] sm:w-[270px] min-h-[160px] max-h-[290px] cursor-pointer group"
      >
        {previewDataUrl ? (
          <img
            src={previewDataUrl}
            alt={fileName}
            className={`w-full max-h-[280px] object-cover ${needsDownload ? 'blur-[2px] brightness-75' : ''}`}
          />
        ) : (
          <div className="w-full h-[175px] bg-gradient-to-br from-[#23193F] to-[#110C20] flex items-center justify-center">
            <Film className="w-10 h-10 text-white/30" />
          </div>
        )}

        {/* Bouton central : Progression % (upload) / Flèche ↓ (destinataire) / Play (prêt) */}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/20 group-hover:bg-black/30 transition">
          <div className="w-13 h-13 rounded-full bg-black/60 backdrop-blur-sm border border-white/30 text-white flex items-center justify-center shadow-xl group-hover:scale-105 transition-transform">
            {isUploading ? (
              <span className="text-[11px] font-black">{uploadProgress > 0 ? `${uploadProgress}%` : '...'}</span>
            ) : isDownloading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : needsDownload ? (
              <ArrowDown className="w-6 h-6" />
            ) : (
              <Play className="w-6 h-6 fill-white ml-0.5" />
            )}
          </div>
          {needsDownload && sizeLabel && (
            <span className="px-2.5 py-0.5 rounded-full bg-black/70 text-[10.5px] font-bold text-white">
              {sizeLabel}
            </span>
          )}
        </div>

        {/* Badge durée bas-gauche identique Image 1 (🎥 0:16) */}
        {durLabel && (
          <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10.5px] font-bold inline-flex items-center gap-1 pointer-events-none">
            <Film className="w-3 h-3" />
            {durLabel}
          </span>
        )}
      </div>
    );
  }

  // =========================================================================
  // 3. DOCUMENT (STYLE EXACT IMAGE 1 : APERÇU 1ère PAGE + VRAI LOGO FICHIER + META + FLÈCHE ↓)
  // =========================================================================
  const needsDownload = !isMine && !isDownloadedByMe;
  const metaParts = [
    pageCount && pageCount > 0 ? `${pageCount} page${pageCount > 1 ? 's' : ''}` : '',
    isUploading && uploadProgress > 0 && uploadProgress < 100 ? `${uploadProgress} %` : sizeLabel,
    ext || 'DOC',
  ].filter(Boolean);

  // Rayon anneau de progression SVG (Image 1)
  const r = 14;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (Math.min(100, Math.max(5, uploadProgress)) / 100) * circ;

  return (
    <div
      onClick={handleOpenDocument}
      className={`rounded-xl overflow-hidden border transition cursor-pointer min-w-[235px] max-w-[300px] ${
        isMine
          ? 'bg-black/22 hover:bg-black/28 border-white/15 text-white'
          : isLight
          ? 'bg-slate-50 hover:bg-slate-100 border-purple-200/80 text-slate-900'
          : 'bg-[#120D1E]/95 hover:bg-[#19122B] border-[#A855F7]/25 text-white'
      }`}
    >
      {/* Aperçu de la 1ère page au-dessus de la carte (comme le fichier Word sur Image 1) */}
      {previewDataUrl && (
        <div className="w-full h-[92px] bg-white overflow-hidden border-b border-black/10 relative">
          <img
            src={previewDataUrl}
            alt={`Aperçu ${fileName}`}
            className="w-full h-full object-cover object-top"
          />
        </div>
      )}

      {/* Corps carte : Vrai logo du fichier + Nom + Pages/Taille/Extension + Flèche ↓ / Progression */}
      <div className="p-2.5 flex items-center gap-2.5">
        <FileIconBadge fileName={fileName} size={34} />

        <div className="flex-1 min-w-0">
          <div className="text-[12.5px] font-bold leading-snug line-clamp-2 break-words">
            {fileName}
          </div>
          <div
            className={`text-[10.5px] font-medium mt-0.5 truncate ${
              isMine ? 'text-white/75' : isLight ? 'text-slate-500' : 'text-[#A79BC2]'
            }`}
          >
            {metaParts.join(' • ')}
          </div>
        </div>

        {/* Indicateur droite : Progression circulaire (envoi) / Flèche ↓ (destinataire) / Discret téléchargé */}
        {isUploading ? (
          <div className="w-9 h-9 relative flex items-center justify-center shrink-0">
            <svg width="34" height="34" viewBox="0 0 34 34" className="-rotate-90">
              <circle cx="17" cy="17" r={r} stroke="rgba(255,255,255,0.22)" strokeWidth="2.6" fill="none" />
              <circle
                cx="17"
                cy="17"
                r={r}
                stroke="#E879F9"
                strokeWidth="2.6"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <span className="absolute text-[8.5px] font-black text-white">{uploadProgress || 0}%</span>
          </div>
        ) : isDownloading ? (
          <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center shrink-0">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        ) : needsDownload ? (
          <button
            type="button"
            onClick={handleReceiverDownload}
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 cursor-pointer ${
              isLight
                ? 'bg-purple-100 hover:bg-purple-200 text-purple-700'
                : 'bg-[#A855F7]/25 hover:bg-[#A855F7]/40 text-[#F0ABFC] border border-[#C084FC]/40'
            }`}
            title="Télécharger ce fichier dans votre compte"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
        ) : (
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 opacity-65 ${
              isMine ? 'bg-white/15 text-white' : isLight ? 'bg-purple-100 text-purple-700' : 'bg-white/10 text-[#E9D5FF]'
            }`}
            title="Enregistré dans votre compte — cliquez pour ouvrir"
          >
            <Check className="w-3.5 h-3.5" />
          </div>
        )}
      </div>
    </div>
  );
};
