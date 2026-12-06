import React, { useState, useRef, useEffect } from 'react';
import { Mic, Lock, ChevronUp, ChevronLeft, Trash2, Pause, Play, Send, Headphones } from 'lucide-react';

interface ClipTokVoiceRecorderBarProps {
  mode: 'holding' | 'locked';
  isPaused: boolean;
  elapsedSec: number;
  waveformBars: number[];
  previewAudioUrl?: string | null;
  slideOffsetX: number;
  slideOffsetY: number;
  isLight?: boolean;
  isKeyboardOpen?: boolean;
  onCancel: () => void;
  onLock: () => void;
  onTogglePause: () => void;
  onSend: () => void;
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export const ClipTokVoiceRecorderBar: React.FC<ClipTokVoiceRecorderBarProps> = ({
  mode,
  isPaused,
  elapsedSec,
  waveformBars,
  previewAudioUrl,
  slideOffsetX,
  slideOffsetY,
  isLight = false,
  isKeyboardOpen = false,
  onCancel,
  onLock,
  onTogglePause,
  onSend,
}) => {
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const bottomPadClass = isKeyboardOpen ? 'pb-2.5' : 'pb-[max(0.85rem,env(safe-area-inset-bottom))]';

  // Arrêter la pré-écoute si l'utilisateur reprend l'enregistrement ou annule
  useEffect(() => {
    if (!isPaused || !previewAudioUrl) {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      setIsPlayingPreview(false);
      setPreviewProgress(0);
    }
  }, [isPaused, previewAudioUrl]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, []);

  const handleTogglePreviewPlay = async () => {
    if (!previewAudioUrl) return;
    if (isPlayingPreview && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setIsPlayingPreview(false);
      return;
    }
    try {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      const el = new Audio(previewAudioUrl);
      el.ontimeupdate = () => {
        if (el.duration > 0) setPreviewProgress(Math.min(1, el.currentTime / el.duration));
      };
      el.onended = () => {
        setIsPlayingPreview(false);
        setPreviewProgress(0);
      };
      previewAudioRef.current = el;
      await el.play();
      setIsPlayingPreview(true);
    } catch {
      setIsPlayingPreview(false);
    }
  };

  // =========================================================================
  // MODE MAINTIEN (Couleur VIOLET ClipTok identique au bouton Envoyer)
  // =========================================================================
  if (mode === 'holding') {
    const cancelProgress = Math.min(1, Math.max(0, -slideOffsetX / 80));
    const lockProgress = Math.min(1, Math.max(0, -slideOffsetY / 60));

    return (
      <div className={`relative px-3 pt-2 ${bottomPadClass} select-none touch-none`}>
        {/* Capsule flottante cadenas au-dessus du micro */}
        <div
          className="absolute right-3.5 bottom-[74px] z-30 flex flex-col items-center gap-1.5"
          style={{
            transform: `translateY(${Math.max(-18, slideOffsetY * 0.3)}px) scale(${1 + lockProgress * 0.08})`,
          }}
        >
          <button
            type="button"
            onClick={onLock}
            className={`w-11 py-2.5 rounded-full border shadow-2xl flex flex-col items-center justify-center gap-1.5 cursor-pointer transition ${
              lockProgress > 0.55
                ? 'bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white border-[#F0ABFC]'
                : isLight
                ? 'bg-white/95 text-purple-700 border-purple-200'
                : 'bg-[#1D1631]/95 text-white border-[#A855F7]/35'
            }`}
            title="Verrouiller l'enregistrement"
          >
            <Lock className="w-4 h-4" />
            <ChevronUp className="w-3.5 h-3.5 opacity-80 animate-bounce" />
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className={`flex-1 min-w-0 h-[50px] rounded-full px-4 flex items-center justify-between gap-2 border shadow-lg ${
              isLight
                ? 'bg-white border-purple-200 text-slate-900'
                : 'bg-[#1F1833]/95 border-[#A855F7]/30 text-white'
            }`}
          >
            <div className="flex items-center gap-2.5 shrink-0">
              <Mic className="w-5 h-5 text-[#EC4899] animate-pulse" />
              <span className="text-[16px] font-semibold tabular-nums tracking-tight">
                {formatTimer(elapsedSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={onCancel}
              style={{
                transform: `translateX(${Math.max(-36, slideOffsetX * 0.45)}px)`,
                opacity: Math.max(0.25, 1 - cancelProgress * 0.7),
              }}
              className={`flex items-center gap-1 text-xs sm:text-[13px] font-medium cursor-pointer transition-opacity ${
                isLight ? 'text-slate-500 hover:text-rose-600' : 'text-[#B4A7CF] hover:text-rose-400'
              }`}
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="truncate">Faire glisser pour annuler</span>
            </button>
          </div>

          {/* Gros bouton Micro rond VIOLET ClipTok */}
          <div
            className="w-[58px] h-[58px] rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white flex items-center justify-center shrink-0 shadow-[0_8px_28px_rgba(192,38,211,0.65)] ring-4 ring-[#C026D3]/30 transition-transform"
            style={{ transform: `scale(${1.04 - cancelProgress * 0.14})` }}
          >
            <Mic className="w-6 h-6 stroke-[2.3]" />
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MODE MAINS LIBRES + PRÉ-ÉCOUTE AVANT ENVOI (Couleur VIOLET ClipTok)
  // =========================================================================
  const displayBars =
    waveformBars.length >= 20
      ? waveformBars.slice(-28)
      : [...Array(Math.max(0, 28 - waveformBars.length)).fill(0.16), ...waveformBars];

  return (
    <div
      className={`rounded-t-[24px] px-4 pt-3.5 ${bottomPadClass} border-t shadow-[0_-10px_32px_rgba(0,0,0,0.45)] space-y-3.5 select-none ${
        isLight
          ? 'bg-white border-purple-200 text-slate-900'
          : 'bg-[#140E24]/98 border-[#A855F7]/30 text-white'
      }`}
    >
      {/* Ligne supérieure : Chronomètre + Onde audio (interactive en pré-écoute) */}
      <div className="flex items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-2 shrink-0">
          {!isPaused && <span className="w-2.5 h-2.5 rounded-full bg-[#EC4899] animate-pulse" />}
          <span className="text-[20px] font-semibold tabular-nums tracking-tight">
            {formatTimer(elapsedSec)}
          </span>
          {isPaused && (
            <span
              className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
                isLight ? 'bg-purple-100 text-purple-700' : 'bg-[#A855F7]/25 text-[#F0ABFC]'
              }`}
            >
              En pause
            </span>
          )}
        </div>

        <div className="flex-1 max-w-[235px] flex items-center justify-end gap-[3px] h-9">
          {displayBars.map((amp, idx) => {
            const ratio = (idx + 0.5) / displayBars.length;
            const played = isPaused && previewProgress > 0 && ratio <= previewProgress;
            return (
              <span
                key={idx}
                style={{ height: `${Math.round(Math.max(16, Math.min(100, amp * 100)))}%` }}
                className={`w-[3px] rounded-full transition-[height,background-color] duration-75 ${
                  played
                    ? 'bg-[#EC4899]'
                    : isPaused
                    ? isLight
                      ? 'bg-purple-300'
                      : 'bg-[#8B7FA8]'
                    : isLight
                    ? 'bg-purple-600'
                    : 'bg-[#E9D5FF]'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Barre de pré-écoute avant envoi (disponible dès qu'on met sur Pause) */}
      {isPaused && previewAudioUrl && (
        <div
          className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-2xl border ${
            isLight
              ? 'bg-purple-50 border-purple-200 text-purple-900'
              : 'bg-[#21183A] border-[#A855F7]/35 text-[#F5D0FE]'
          }`}
        >
          <button
            type="button"
            onClick={handleTogglePreviewPlay}
            className="flex items-center gap-2 text-xs font-extrabold cursor-pointer"
          >
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white flex items-center justify-center shadow">
              {isPlayingPreview ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
            </span>
            <span>{isPlayingPreview ? 'Arrêter la pré-écoute' : 'Écouter avant d’envoyer'}</span>
          </button>
          <Headphones className="w-4 h-4 opacity-70 shrink-0" />
        </div>
      )}

      {/* Ligne inférieure : Poubelle + Pause/Reprendre + Envoyer VIOLET */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onCancel}
          className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer ${
            isLight
              ? 'bg-rose-100 hover:bg-rose-200 text-rose-600'
              : 'bg-[#361622] hover:bg-[#491D2D] text-[#FB7185]'
          }`}
          title="Supprimer ce message vocal"
        >
          <Trash2 className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onTogglePause}
          className={`flex-1 h-12 rounded-full font-bold text-[14.5px] flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer ${
            isLight
              ? 'bg-purple-100 hover:bg-purple-200 text-purple-900'
              : 'bg-[#251C3D] hover:bg-[#312550] text-white border border-[#A855F7]/30'
          }`}
          title={isPaused ? "Reprendre l'enregistrement" : "Mettre en pause pour écouter"}
        >
          {isPaused ? (
            <>
              <Mic className="w-4 h-4 text-[#E879F9]" />
              <span>Reprendre</span>
            </>
          ) : (
            <>
              <Pause className="w-4 h-4 fill-current" />
              <span>Pause</span>
            </>
          )}
        </button>

        {/* Bouton Envoyer VIOLET ClipTok (jamais vert, jamais de spinner bloquant) */}
        <button
          type="button"
          onClick={onSend}
          className="w-12 h-12 rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white flex items-center justify-center shrink-0 shadow-[0_6px_22px_rgba(192,38,211,0.65)] active:scale-95 transition cursor-pointer"
          title="Envoyer le message vocal"
        >
          <Send className="w-5 h-5 fill-current" />
        </button>
      </div>
    </div>
  );
};
