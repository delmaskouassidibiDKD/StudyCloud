import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Play, Pause, Loader2, Lock, AlertCircle } from 'lucide-react';
import { fetchClipTokEncryptedMediaBuffer } from '../../services/api';
import { decryptVoiceBufferToObjectUrl } from '../../utils/cliptokCrypto';

// Cache mémoire des URLs audio déjà déchiffrées (évite de re-télécharger pendant la session)
const decryptedVoiceUrlCache = new Map<string, string>();

interface ClipTokVoicePlayerProps {
  messageId: string;
  attachmentUrl: string;
  attachmentMime?: string;
  durationSec?: number;
  waveformJson?: string;
  isEncrypted?: boolean;
  encryptionIv?: string;
  encryptionKey?: string;
  isMine: boolean;
  isLight?: boolean;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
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
  durationSec = 0,
  waveformJson,
  isEncrypted = false,
  encryptionIv = '',
  encryptionKey = '',
  isMine,
  isLight = false,
}) => {
  const [audioUrl, setAudioUrl] = useState<string | null>(() => decryptedVoiceUrlCache.get(messageId) || null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec > 0 ? durationSec : 0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bars = useMemo(() => parseWaveformBars(waveformJson), [waveformJson]);

  useEffect(() => {
    if (durationSec > 0 && totalDuration === 0) {
      setTotalDuration(durationSec);
    }
  }, [durationSec, totalDuration]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const ensureAudioReady = async (): Promise<HTMLAudioElement | null> => {
    let url = audioUrl || decryptedVoiceUrlCache.get(messageId) || null;
    if (!url) {
      setIsDecrypting(true);
      setError(null);
      try {
        if (isEncrypted) {
          if (!encryptionKey || !encryptionIv) {
            throw new Error('Clé de déchiffrement en cours de synchronisation...');
          }
          const buf = await fetchClipTokEncryptedMediaBuffer(attachmentUrl);
          url = await decryptVoiceBufferToObjectUrl(buf, encryptionKey, encryptionIv, attachmentMime);
        } else {
          url = attachmentUrl;
        }
        decryptedVoiceUrlCache.set(messageId, url);
        setAudioUrl(url);
      } catch (err: any) {
        setError(err?.message || 'Lecture impossible');
        setIsDecrypting(false);
        return null;
      } finally {
        setIsDecrypting(false);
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

  const handleTogglePlay = async () => {
    if (isDecrypting) return;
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

  const handleSeekBar = async (idx: number) => {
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
        {/* Bouton Play / Pause */}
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
          title={isPlaying ? 'Mettre en pause' : 'Écouter le vocal'}
        >
          {isDecrypting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        {/* Forme d'onde interactive + durée */}
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-[2.5px] h-7">
            {bars.map((amp, i) => {
              const barRatio = (i + 0.5) / bars.length;
              const filled = barRatio <= progressRatio;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSeekBar(i)}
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
                  aria-label={`Aller à ${Math.round(barRatio * 100)}%`}
                />
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
            <span className={isMine ? 'text-white/85' : isLight ? 'text-slate-500' : 'text-[#B4A7CF]'}>
              {isPlaying || currentTime > 0 ? formatSec(currentTime) : formatSec(totalDuration)}
            </span>

            <div className="flex items-center gap-1.5">
              {isEncrypted && (
                <span
                  className={`inline-flex items-center gap-0.5 text-[9.5px] font-bold ${
                    isMine ? 'text-white/80' : isLight ? 'text-emerald-600' : 'text-emerald-400'
                  }`}
                  title="Vocal chiffré AES-256-GCM"
                >
                  <Lock className="w-2.5 h-2.5" />
                  <span>Chiffré</span>
                </span>
              )}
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
            </div>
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
