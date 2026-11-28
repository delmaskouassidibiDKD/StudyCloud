import React from 'react';
import { createPortal } from 'react-dom';
import { ShieldOff, Headphones, Check } from 'lucide-react';

interface ShopBlockedModalProps {
  open: boolean;
  reason?: string;
  onClose: () => void;
  onContactSupport?: () => void;
}

export const ShopBlockedModal: React.FC<ShopBlockedModalProps> = ({
  open,
  reason,
  onClose,
  onContactSupport,
}) => {
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[1000090] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="w-full max-w-md bg-white dark:bg-[#0f172a] border-2 border-red-600 dark:border-red-500/70 rounded-2xl shadow-2xl overflow-hidden text-center">
        <div className="bg-gradient-to-r from-red-600 to-rose-700 px-6 py-5 text-white flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mb-3 shadow-md">
            <ShieldOff className="w-7 h-7 text-white" />
          </div>
          <h2 className="text-lg font-black leading-tight">Boutique temporairement bloquée</h2>
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-100 mt-1">
            Modération StudyCloud
          </p>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs sm:text-sm text-stone-700 dark:text-slate-200 leading-relaxed font-medium">
            Votre boutique a été bloquée suite à un manquement à nos conditions d&apos;utilisation. Vos ventes sont mises en pause et vos produits ne sont plus affichés dans l&apos;application jusqu&apos;au déblocage.
          </p>

          {reason && reason.trim() && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-left">
              <div className="text-[10px] font-black uppercase tracking-wider text-red-600 dark:text-red-400 mb-1">
                Motif indiqué par l&apos;équipe
              </div>
              <p className="text-xs text-red-900 dark:text-red-200 font-semibold leading-relaxed">
                {reason}
              </p>
            </div>
          )}

          <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
            Si vous pensez qu&apos;il s&apos;agit d&apos;une erreur ou souhaitez demander la réactivation de votre boutique, écrivez directement à notre service client.
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-2">
            {onContactSupport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onContactSupport();
                }}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-stone-900 dark:text-white border border-stone-300 dark:border-slate-600 text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Headphones className="w-4 h-4 text-orange-500" />
                <span>Écrire au support</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:flex-1 py-2.5 px-5 rounded-xl bg-gradient-to-r from-orange-600 to-red-600 hover:from-orange-700 hover:to-red-700 text-white text-xs sm:text-sm font-black shadow-md flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>OK</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
