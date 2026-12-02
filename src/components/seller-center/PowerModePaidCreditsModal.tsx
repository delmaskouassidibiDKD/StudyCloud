import React from 'react';
import { createPortal } from 'react-dom';
import { X, Zap } from 'lucide-react';

interface PowerModePaidCreditsModalProps {
  open: boolean;
  purchasedRemaining: number | null;
  giftRemaining: number | null;
  onClose: () => void;
  onBuyCredits: () => void;
  onSwitchToStandard: () => void;
}

function formatCreditNum(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return Number(Math.max(0, val)).toFixed(2).replace(/\.00$/, '');
}

/**
 * Modale carrée centrée identique au menu Moyenne (Assistant Delmas) et au menu Création :
 * Le Mode Puissant (OpenRouter) fonctionne STRICTEMENT avec du crédit IA acheté (jamais le crédit gratuit).
 */
export const PowerModePaidCreditsModal: React.FC<PowerModePaidCreditsModalProps> = ({
  open,
  purchasedRemaining,
  giftRemaining,
  onClose,
  onBuyCredits,
  onSwitchToStandard,
}) => {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100090] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="seller-paid-credits-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-[316px] sm:w-[356px] min-h-[316px] sm:min-h-[356px] rounded-[28px] bg-[#13151d] border border-amber-400/30 shadow-[0_28px_70px_-14px_rgba(0,0,0,0.88),0_0_40px_-12px_rgba(245,158,11,0.3)] overflow-hidden flex flex-col justify-between p-5 sm:p-6 text-center text-white select-none"
      >
        {/* Ligne lumineuse supérieure */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-400" />
        {/* Halo subtil */}
        <div className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-36 rounded-full bg-gradient-to-b from-amber-500/20 via-violet-600/15 to-transparent blur-2xl" />

        {/* Bouton fermer */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 w-7 h-7 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition cursor-pointer"
          title="Fermer"
          aria-label="Fermer"
        >
          <X className="w-3.5 h-3.5" />
        </button>

        {/* En-tête & message officiel */}
        <div className="relative pt-1 flex flex-col items-center">
          <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-amber-500 p-[1.5px] shadow-[0_10px_28px_-6px_rgba(168,85,247,0.65)] mb-3">
            <div className="w-full h-full rounded-[14.5px] bg-[#151722]/90 flex items-center justify-center">
              <Zap className="w-6 h-6 sm:w-7 sm:h-7 text-amber-300 fill-amber-400/90" />
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/12 border border-amber-400/25 text-amber-300 text-[9.5px] font-black tracking-wider uppercase mb-2">
            Mode Puissant
          </span>

          <h3
            id="seller-paid-credits-title"
            className="text-[16px] sm:text-[17px] font-black tracking-tight text-white leading-snug"
          >
            Crédit acheté requis
          </h3>

          <p className="mt-1.5 text-[12px] sm:text-[12.5px] text-zinc-300 leading-relaxed px-1">
            Vous n&apos;avez pas de crédit acheté. Le <strong className="text-white">Mode Puissant</strong> ne fonctionne pas avec le crédit gratuit.
          </p>
        </div>

        {/* Soldes Acheté vs Gratuit */}
        <div className="relative grid grid-cols-2 gap-2 my-3.5">
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-2.5 py-2 flex flex-col items-center">
            <span className="text-[9.5px] font-bold uppercase tracking-wide text-rose-300/90">
              Crédit acheté
            </span>
            <span className="text-sm font-black text-rose-300 mt-0.5">
              {formatCreditNum(purchasedRemaining ?? 0)}
            </span>
          </div>
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-2 flex flex-col items-center">
            <span className="text-[9.5px] font-bold uppercase tracking-wide text-emerald-300/90">
              Crédit gratuit
            </span>
            <span className="text-sm font-black text-emerald-300 mt-0.5">
              {formatCreditNum(giftRemaining)}
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="relative flex flex-col gap-2">
          <button
            type="button"
            onClick={onBuyCredits}
            className="w-full py-2.5 sm:py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-violet-600 hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[12px] sm:text-[12.5px] shadow-[0_10px_24px_-6px_rgba(249,115,22,0.55)] flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Zap className="w-4 h-4 fill-amber-200 text-amber-100 shrink-0" />
            <span>Acheter du crédit pour plus de puissance</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToStandard}
            className="w-full py-1.5 text-[11px] font-semibold text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
          >
            Passer en Mode Moyen (crédit gratuit)
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
