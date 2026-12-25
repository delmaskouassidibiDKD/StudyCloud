import React, { useEffect, useState } from 'react';
import { DnaLogo } from '../DnaLogo';
import { X } from 'lucide-react';
import { GmailBrandLogo } from './AuthBrandIcons';

interface PhonePushNotificationProps {
  title?: string;
  message: string;
  targetEmail?: string;
  onClose: () => void;
  durationMs?: number;
}

export function PhonePushNotification({
  title = 'StudyCloud',
  message,
  targetEmail,
  onClose,
  durationMs = 7000,
}: PhonePushNotificationProps) {
  const [progress, setProgress] = useState(100);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    // Jouer un son discret de notification WhatsApp / Smartphone
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const now = audioCtx.currentTime;
      // Première note douce
      const osc1 = audioCtx.createOscillator();
      const gain1 = audioCtx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now); // D5
      gain1.gain.setValueAtTime(0.2, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc1.connect(gain1);
      gain1.connect(audioCtx.destination);
      osc1.start(now);
      osc1.stop(now + 0.18);

      // Deuxième note (accord de carillon)
      const osc2 = audioCtx.createOscillator();
      const gain2 = audioCtx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880, now + 0.1); // A5
      gain2.gain.setValueAtTime(0.25, now + 0.1);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc2.connect(gain2);
      gain2.connect(audioCtx.destination);
      osc2.start(now + 0.1);
      osc2.stop(now + 0.35);
    } catch (e) {
      // Audio context non bloquant
    }

    // Animation d'entrée
    const timerIn = setTimeout(() => setIsVisible(true), 20);

    // Barre de progression
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remainingPct = Math.max(0, 100 - (elapsed / durationMs) * 100);
      setProgress(remainingPct);
      if (remainingPct <= 0) {
        clearInterval(interval);
        handleDismiss();
      }
    }, 50);

    return () => {
      clearTimeout(timerIn);
      clearInterval(interval);
    };
  }, [durationMs]);

  const handleDismiss = () => {
    setIsVisible(false);
    setTimeout(onClose, 300);
  };

  return (
    <div
      className={`fixed top-4 left-1/2 -translate-x-1/2 z-[999999] w-[94%] max-w-[420px] transition-all duration-200 ease-out select-none ${
        isVisible ? 'translate-y-0 opacity-100' : '-translate-y-8 opacity-0'
      }`}
    >
      <div
        className="relative overflow-hidden rounded-[4px] p-3.5 shadow-2xl cursor-pointer bg-[#0F172A] border border-white/20"
        onClick={handleDismiss}
      >
        {/* En-tête sobre */}
        <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-white/10">
          <div className="flex items-center gap-2">
            <DnaLogo className="w-4 h-4 shrink-0" glow={false} />
            <span className="text-[11px] font-bold text-white tracking-wider uppercase">
              {title}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] text-white/45 font-medium">Maintenant</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDismiss();
              }}
              className="w-5 h-5 rounded-[3px] bg-white/[0.06] hover:bg-white/15 border border-white/10 flex items-center justify-center text-white/60 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Corps du message */}
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-white leading-snug">
            {message}
          </p>
          {targetEmail && (
            <div className="flex items-center gap-2 text-[11px] font-mono text-orange-400 font-semibold break-all">
              <span className="w-4 h-4 rounded-[2px] bg-white flex items-center justify-center shrink-0">
                <GmailBrandLogo size={12} />
              </span>
              <span>Envoyé à : {targetEmail}</span>
            </div>
          )}
        </div>

        {/* Barre de progression fine */}
        <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-white/10">
          <div
            className="h-full bg-[#EA580C] transition-all duration-75"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  );
}
