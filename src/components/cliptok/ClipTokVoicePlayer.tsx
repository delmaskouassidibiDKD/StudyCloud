import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Play, Pause, Loader2, ArrowDown, AlertCircle } from 'lucide-react';
import { fetchClipTokEncryptedMediaBuffer } from '../../services/api';
import { decryptVoiceBufferToObjectUrl } from '../../utils/cliptokCrypto';

// Cache mémoire des vocaux déjà déchiffrés en arrière-plan
const decryptedVoiceUrlCache = new Map<string, string>();

export function registerLocalVoiceUrl(messageId: string, url: string) {
  if (messageId && url) decryptedVoiceUrlCache.set(messageId, url);
}

interface ClipTokVoicePlayerProps {
  messageId: string;
  attachmentUrl: string;
  attachmentMime?: string;
  fileSize?: number;
  durationSec?: number;
  waveformJson?: string;
  localObjectUrl?: string;
  isEncrypted?: boolean;
  encryptionIv?: string;
  encryptionKey?: string;
  isMine: boolean;
  isDownloadedByMe: boolean;
  isLight?: boolean;
  onClaimDownload?: (messageId: string) => Promise<boolean>;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function formatSize(bytes?: number): string {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return '';
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} ko`;
  return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

function parseWaveformBars(raw?: string): number[] {
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length >= 6) {
        return parsed.slice(0, 32).map((v) => Math.max(0.14, Math.min(1, Number(v) || 0.25)));
      }
    } catch {}
  }
  return [
    0.25, 0.45, 0.72, 0.55, 0.9, 0.62, 0.35, 0.78, 0.95, 0.52,
    0.4, 0.68, 0.85, 0.48, 0.32, 0.76, 0.88, 0.6, 0.42, 0.7,
    0.54, 0.82, 0.46, 0.3, 0.65, 0.5, 0.34, 0.22,
  ];
}

export const ClipTokVoicePlayer: React.FC<ClipTokVoicePlayerProps> = ({
  messageId,
  attachmentUrl,
  attachmentMime = 'audio/webm',
  fileSize = 0,
  durationSec = 0,
  waveformJson,
  localObjectUrl,
  isEncrypted = false,
  encryptionIv = '',
  encryptionKey = '',
  isMine,
  isDownloadedByMe,
  isLight = false,
  onClaimDownload,
}) => {
  const [audioUrl, setAudioUrl] = useState<string | null>(
    () => localObjectUrl || decryptedVoiceUrlCache.get(messageId) || null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec > 0 ? durationSec : 0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bars = useMemo(() => parseWaveformBars(waveformJson), [waveformJson]);

  // Seuil 2 minutes (120s) : si reçu et >= 2 min et pas encore téléchargé -> bouton ↓ manuel !
  const needsManualDownload = !isMine && !isDownloadedByMe && !audioUrl && durationSec >= 120;

  useEffect(() => {
    if (durationSec > 0 && totalDuration === 0) {
      setTotalDuration(durationSec);
    }
  }, [durationSec, totalDuration]);

  useEffect(() => {
    if (localObjectUrl && !audioUrl) {
      decryptedVoiceUrlCache.set(messageId, localObjectUrl);
      setAudioUrl(localObjectUrl);
    }
  }, [localObjectUrl, audioUrl, messageId]);

  const fetchAndDecryptSilently = useCallback(async (): Promise<string | null> => {
    const existing = localObjectUrl || audioUrl || decryptedVoiceUrlCache.get(messageId) || null;
    if (existing) return existing;
    if (!attachmentUrl) return null;

    if (isEncrypted) {
      if (!encryptionKey || !encryptionIv) return null;
      const buf = await fetchClipTokEncryptedMediaBuffer(attachmentUrl);
      const url = await decryptVoiceBufferToObjectUrl(buf, encryptionKey, encryptionIv, attachmentMime);
      decryptedVoiceUrlCache.set(messageId, url);
      setAudioUrl(url);
      return url;
    }

    decryptedVoiceUrlCache.set(messageId, attachmentUrl);
    setAudioUrl(attachmentUrl);
    return attachmentUrl;
  }, [localObjectUrl, audioUrl, messageId, attachmentUrl, isEncrypted, encryptionKey, encryptionIv, attachmentMime]);

  // Téléchargement & déchiffrement 100% silencieux en arrière-plan à l'entrée dans la conversation
  // (pour l'expéditeur, ou pour le destinataire si vocal < 2 min ou déjà téléchargé)
  useEffect(() => {
    if (audioUrl || needsManualDownload || !attachmentUrl) return;
    let active = true;
    fetchAndDecryptSilently().catch(() => {
      if (active) {
        // réessayera au clic Play
      }
    });
    return () => {
      active = false;
    };
  }, [audioUrl, needsManualDownload, attachmentUrl, fetchAndDecryptSilently]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const ensureAudioReady = async (): Promise<HTMLAudioElement | null> => {
    let url = localObjectUrl || audioUrl || decryptedVoiceUrlCache.get(messageId) || null;
    if (!url) {
      setIsLoading(true);
      setError(null);
      try {
        if (needsManualDownload && onClaimDownload) {
          const ok = await onClaimDownload(messageId);
          if (!ok) {
            setIsLoading(false);
            return null;
          }
        }
        url = await fetchAndDecryptSilently();
        if (!url) throw new Error('Audio indisponible.');
      } catch (err: any) {
        setError(err?.message || 'Lecture impossible');
        setIsLoading(false);
        return null;
      } finally {
        setIsLoading(false);
      }
    }

    if (!audioRef.current) {
      const el = new Audio(url);
      el.preload = 'metadata';
      el.playbackRate = speed;
      el.onloadedmetadata = () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setTotalDuration(el.duration);
        }
      };
      el.ontimeupdate = () => {
        setCurrentTime(el.currentTime || 0);
      };
      el.onended = () => {
        setIsPlaying(false);
        setCurrentTime(0);
      };
      el.onerror = () => {
        setIsPlaying(false);
        setError('Format audio non pris en charge par cet appareil.');
      };
      audioRef.current = el;
    }

    return audioRef.current;
  };

  const handleTogglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isLoading) return;
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
      return;
    }
    const el = await ensureAudioReady();
    if (!el) return;
    try {
      el.playbackRate = speed;
      await el.play();
      setIsPlaying(true);
    } catch {
      setError('Touchez à nouveau pour lancer la lecture.');
    }
  };

  const handleSeekBar = async (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (needsManualDownload) return;
    const el = await ensureAudioReady();
    if (!el) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : totalDuration;
    if (dur > 0) {
      const target = (idx / bars.length) * dur;
      el.currentTime = target;
      setCurrentTime(target);
    }
  };

  const handleCycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: 1 | 1.5 | 2 = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const progressRatio = totalDuration > 0 ? Math.min(1, currentTime / totalDuration) : 0;

  return (
    <div className="min-w-[220px] sm:min-w-[255px] max-w-full py-0.5 select-none">
      <div className="flex items-center gap-2.5">
        {/* Bouton Play / Pause ou Flèche ↓ si vocal >= 2 min non encore téléchargé */}
        <button
          type="button"
          onClick={handleTogglePlay}
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer shadow-sm ${
            isMine
              ? 'bg-white/20 hover:bg-white/30 text-white'
              : isLight
              ? 'bg-[#9333EA] hover:bg-[#7E22CE] text-white'
              : 'bg-gradient-to-br from-[#A855F7] to-[#EC4899] text-white'
          }`}
          title={needsManualDownload ? 'Télécharger ce message vocal' : isPlaying ? 'Mettre en pause' : 'Écouter le vocal'}
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : needsManualDownload ? (
            <ArrowDown className="w-4 h-4" />
          ) : isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        {/* Forme d'onde interactive + durée (AUCUN cadenas affiché) */}
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-[2.5px] h-7">
            {bars.map((amp, i) => {
              const barRatio = (i + 0.5) / bars.length;
              const filled = barRatio <= progressRatio;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={(e) => handleSeekBar(i, e)}
                  style={{ height: `${Math.round(Math.max(20, amp * 100))}%` }}
                  className={`flex-1 min-w-[2.5px] max-w-[4px] rounded-full transition-colors cursor-pointer ${
                    filled
                      ? isMine
                        ? 'bg-white'
                        : isLight
                        ? 'bg-[#9333EA]'
                        : 'bg-[#E879F9]'
                      : isMine
                      ? 'bg-white/35'
                      : isLight
                      ? 'bg-slate-300'
                      : 'bg-white/25'
                  }`}
                  aria-label={`Position ${Math.round(barRatio * 100)}%`}
                />
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
            <span className={isMine ? 'text-white/85' : isLight ? 'text-slate-500' : 'text-[#B4A7CF]'}>
              {isPlaying || currentTime > 0 ? formatSec(currentTime) : formatSec(totalDuration)}
              {needsManualDownload && fileSize > 0 ? ` • ${formatSize(fileSize)}` : ''}
            </span>

            {!needsManualDownload && (
              <button
                type="button"
                onClick={handleCycleSpeed}
                className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black cursor-pointer transition ${
                  isMine
                    ? 'bg-white/20 hover:bg-white/30 text-white'
                    : isLight
                    ? 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                    : 'bg-white/10 hover:bg-white/20 text-[#E9D5FF]'
                }`}
                title="Changer la vitesse de lecture"
              >
                {speed}x
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="mt-1.5 flex items-center gap-1 text-[10px] font-semibold text-rose-200 bg-rose-500/20 px-2 py-1 rounded-lg">
          <AlertCircle className="w-3 h-3 shrink-0" />
          <span className="truncate">{error}</span>
        </div>
      )}
    </div>
  );
};
