import React from 'react';
import { Mic, Lock, ChevronUp, ChevronLeft, Trash2, Pause, Play, Send, Loader2 } from 'lucide-react';

interface ClipTokVoiceRecorderBarProps {
  mode: 'holding' | 'locked';
  isPaused: boolean;
  isUploading: boolean;
  elapsedSec: number;
  waveformBars: number[];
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
  isUploading,
  elapsedSec,
  waveformBars,
  slideOffsetX,
  slideOffsetY,
  isLight = false,
  isKeyboardOpen = false,
  onCancel,
  onLock,
  onTogglePause,
  onSend,
}) => {
  const bottomPadClass = isKeyboardOpen ? 'pb-2.5' : 'pb-[max(0.85rem,env(safe-area-inset-bottom))]';

  // =========================================================================
  // IMAGE 3 : MODE MAINTIEN / GLISSER POUR ANNULER OU VERROUILLER EN HAUT
  // =========================================================================
  if (mode === 'holding') {
    const cancelProgress = Math.min(1, Math.max(0, -slideOffsetX / 80));
    const lockProgress = Math.min(1, Math.max(0, -slideOffsetY / 60));

    return (
      <div className={`relative px-3 pt-2 ${bottomPadClass} select-none touch-none`}>
        {/* Capsule flottante cadenas au-dessus du micro (Image 3) */}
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
                ? 'bg-[#22C55E] text-[#052E16] border-[#4ADE80]'
                : isLight
                ? 'bg-white/95 text-slate-800 border-slate-200'
                : 'bg-[#1D1E24]/95 text-white border-white/15'
            }`}
            title="Verrouiller l'enregistrement (mains libres)"
          >
            <Lock className="w-4 h-4" />
            <ChevronUp className="w-3.5 h-3.5 opacity-80 animate-bounce" />
          </button>
        </div>

        {/* Barre inférieure Image 3 : [Micro rouge 0:02   < Faire glisser pour annuler] + [Gros micro vert] */}
        <div className="flex items-center gap-2.5">
          <div
            className={`flex-1 min-w-0 h-[50px] rounded-full px-4 flex items-center justify-between gap-2 border shadow-lg ${
              isLight
                ? 'bg-white border-slate-200 text-slate-900'
                : 'bg-[#1E2026]/95 border-white/10 text-white'
            }`}
          >
            <div className="flex items-center gap-2.5 shrink-0">
              <Mic className="w-5 h-5 text-rose-500 animate-pulse" />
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
                isLight ? 'text-slate-500 hover:text-rose-600' : 'text-[#A0A6B2] hover:text-rose-400'
              }`}
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="truncate">Faire glisser pour annuler</span>
            </button>
          </div>

          {/* Gros bouton Micro rond vibrant (Image 3) */}
          <div
            className="w-[58px] h-[58px] rounded-full bg-[#22C55E] text-[#052E16] flex items-center justify-center shrink-0 shadow-[0_8px_28px_rgba(34,197,94,0.55)] ring-4 ring-[#22C55E]/25 transition-transform"
            style={{ transform: `scale(${1.04 - cancelProgress * 0.14})` }}
          >
            <Mic className="w-6 h-6 stroke-[2.4]" />
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // IMAGE 2 : MODE VERROUILLÉ / MAINS LIBRES (TIMER + WAVEFORM + POUBELLE / PAUSE / ENVOYER)
  // =========================================================================
  const displayBars = waveformBars.length >= 20 ? waveformBars.slice(-28) : [
    ...Array(Math.max(0, 28 - waveformBars.length)).fill(0.16),
    ...waveformBars,
  ];

  return (
    <div
      className={`rounded-t-[24px] px-4 pt-3.5 ${bottomPadClass} border-t shadow-[0_-10px_32px_rgba(0,0,0,0.45)] space-y-4 select-none ${
        isLight
          ? 'bg-white border-slate-200 text-slate-900'
          : 'bg-[#12161B]/98 border-white/10 text-white'
      }`}
    >
      {/* Ligne supérieure : Chronomètre à gauche + Onde audio en direct à droite (Image 2) */}
      <div className="flex items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-2 shrink-0">
          {!isPaused && <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />}
          <span className="text-[20px] font-semibold tabular-nums tracking-tight">
            {formatTimer(elapsedSec)}
          </span>
          {isPaused && (
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${isLight ? 'bg-slate-100 text-slate-500' : 'bg-white/10 text-slate-300'}`}>
              En pause
            </span>
          )}
        </div>

        <div className="flex-1 max-w-[230px] flex items-center justify-end gap-[3px] h-9">
          {displayBars.map((amp, idx) => (
            <span
              key={idx}
              style={{ height: `${Math.round(Math.max(16, Math.min(100, amp * 100)))}%` }}
              className={`w-[3px] rounded-full transition-[height] duration-75 ${
                isPaused
                  ? isLight
                    ? 'bg-slate-400'
                    : 'bg-slate-500'
                  : isLight
                  ? 'bg-slate-700'
                  : 'bg-[#D1D5DB]'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Ligne inférieure : Poubelle rouge + Pilule Pause/Reprendre + Bouton Envoyer vert (Image 2) */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={isUploading}
          onClick={onCancel}
          className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer disabled:opacity-40 ${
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
          disabled={isUploading}
          onClick={onTogglePause}
          className={`flex-1 h-12 rounded-full font-bold text-[15px] flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-40 ${
            isLight
              ? 'bg-slate-200 hover:bg-slate-300 text-slate-900'
              : 'bg-[#262B31] hover:bg-[#31373F] text-white'
          }`}
          title={isPaused ? "Reprendre l'enregistrement" : "Mettre en pause"}
        >
          {isPaused ? (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span>Reprendre</span>
            </>
          ) : (
            <>
              <Pause className="w-4 h-4 fill-current" />
              <span>Pause</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={isUploading}
          onClick={onSend}
          className="w-12 h-12 rounded-full bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] flex items-center justify-center shrink-0 shadow-[0_6px_22px_rgba(34,197,94,0.5)] active:scale-95 transition cursor-pointer disabled:opacity-60"
          title="Chiffrer et envoyer le message vocal"
        >
          {isUploading ? (
            <Loader2 className="w-5 h-5 animate-spin text-[#052E16]" />
          ) : (
            <Send className="w-5 h-5 fill-current" />
          )}
        </button>
      </div>
    </div>
  );
};
