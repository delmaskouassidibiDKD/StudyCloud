import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft } from 'lucide-react';
import {
  backNavigation,
  isIosBackPillEnabled,
  isIosDevice,
  isStandalonePwa,
  subscribeIosBackPillPreference,
  useBackStackState,
} from '../services/backNavigation';

const PILL_Y_STORAGE_KEY = 'studycloud_ios_back_pill_y_pct';

/**
 * Contrôle de navigation Retour dédié iPhone / iPad (iOS) :
 *  1. Complète les boutons natifs `< >` de Safari iOS (déjà activés par `backNavigation` via pushState).
 *  2. Indispensable en mode PWA installé sur l'écran d'accueil iPhone (où Apple masque la barre `< >` de Safari)
 *     et utile lorsque Safari replie sa barre basse au défilement.
 *  3. Ajoute le geste de glissement depuis le bord gauche (edge swipe back) en mode PWA iOS autonome.
 *  4. Apparaît UNIQUEMENT sur iOS ET UNIQUEMENT lorsqu'on est à l'intérieur d'un menu, d'une sous-app,
 *     d'un dossier ou d'un lecteur de fichier (`canGoBack === true`). Disparaît automatiquement sur les écrans racines.
 *  5. Déplaçable verticalement le long du bord gauche pour ne jamais gêner un bouton ou du texte.
 */
export const IosBackFloatingControl: React.FC = () => {
  const [isIos] = useState<boolean>(() => isIosDevice());
  const [isStandalone] = useState<boolean>(() => isStandalonePwa());
  const { canGoBack, depth } = useBackStackState();
  const pillEnabled = useSyncExternalStore(
    subscribeIosBackPillPreference,
    isIosBackPillEnabled,
    () => true
  );

  // Position verticale enregistrée en % de la hauteur d'écran (par défaut 68 % — juste au-dessus du pouce, loin de la barre basse)
  const [yPercent, setYPercent] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem(PILL_Y_STORAGE_KEY));
      if (Number.isFinite(raw) && raw >= 18 && raw <= 78) return raw;
    } catch {}
    return 68;
  });

  // État du geste de glissement depuis le bord gauche (iOS PWA autonome)
  const [swipeProgress, setSwipeProgress] = useState<number>(0);
  const swipeProgressRef = useRef<number>(0);
  const swipeStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lockedHorizontal: boolean;
  }>({ active: false, startX: 0, startY: 0, lockedHorizontal: false });

  // État du drag vertical du bouton flottant `<`
  const dragRef = useRef<{
    tracking: boolean;
    moved: boolean;
    startY: number;
    startPct: number;
  }>({ tracking: false, moved: false, startY: 0, startPct: 68 });

  // Geste natif de glissement depuis le bord gauche en mode iOS PWA autonome (quand Safari n'intercepte plus le bord)
  useEffect(() => {
    if (!isIos || !isStandalone || !canGoBack) {
      swipeProgressRef.current = 0;
      setSwipeProgress(0);
      return;
    }

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      // Zone active très fine sur le bord gauche (0 à 24px) pour ne jamais interférer avec le scroll ou les carrousels
      if (t.clientX <= 24 && t.clientY > 48 && t.clientY < window.innerHeight - 64) {
        swipeStateRef.current = {
          active: true,
          startX: t.clientX,
          startY: t.clientY,
          lockedHorizontal: false,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const st = swipeStateRef.current;
      if (!st.active || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - st.startX;
      const dy = Math.abs(t.clientY - st.startY);

      if (!st.lockedHorizontal) {
        if (dy > 18 && dy > Math.abs(dx)) {
          st.active = false;
          swipeProgressRef.current = 0;
          setSwipeProgress(0);
          return;
        }
        if (dx > 14 && dx > dy * 1.5) {
          st.lockedHorizontal = true;
        } else {
          return;
        }
      }

      const progress = Math.max(0, Math.min(1, dx / 92));
      swipeProgressRef.current = progress;
      setSwipeProgress(progress);
    };

    const onTouchEnd = () => {
      const st = swipeStateRef.current;
      if (!st.active) return;
      const shouldGoBack = st.lockedHorizontal && swipeProgressRef.current >= 0.72;
      st.active = false;
      st.lockedHorizontal = false;
      swipeProgressRef.current = 0;
      setSwipeProgress(0);
      if (shouldGoBack) {
        backNavigation.goBack();
      }
    };

    const onTouchCancel = () => {
      swipeStateRef.current.active = false;
      swipeStateRef.current.lockedHorizontal = false;
      swipeProgressRef.current = 0;
      setSwipeProgress(0);
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [isIos, isStandalone, canGoBack]);

  if (!isIos || !canGoBack) {
    return null;
  }

  const handleTouchStartPill = (e: React.TouchEvent<HTMLButtonElement>) => {
    if (e.touches.length !== 1) return;
    dragRef.current = {
      tracking: true,
      moved: false,
      startY: e.touches[0].clientY,
      startPct: yPercent,
    };
  };

  const handleTouchMovePill = (e: React.TouchEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d.tracking || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - d.startY;
    if (Math.abs(dy) > 10) {
      d.moved = true;
      const vh = Math.max(320, window.innerHeight || 700);
      const nextPct = Math.max(18, Math.min(78, d.startPct + (dy / vh) * 100));
      setYPercent(nextPct);
    }
  };

  const handleTouchEndPill = () => {
    const d = dragRef.current;
    if (!d.tracking) return;
    d.tracking = false;
    if (d.moved) {
      try {
        localStorage.setItem(PILL_Y_STORAGE_KEY, String(Math.round(yPercent)));
      } catch {}
    }
  };

  const handleClickPill = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    backNavigation.goBack();
  };

  return (
    <>
      {/* Indicateur visuel du geste de glissement bord gauche (iOS PWA autonome) */}
      {swipeProgress > 0.04 && (
        <div
          aria-hidden="true"
          className="fixed left-0 top-1/2 -translate-y-1/2 z-[999998] pointer-events-none transition-transform duration-75"
          style={{
            transform: `translate3d(${Math.round(swipeProgress * 26) - 10}px, -50%, 0) scale(${0.82 + swipeProgress * 0.24})`,
            opacity: Math.min(1, swipeProgress * 1.4),
          }}
        >
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center shadow-xl border backdrop-blur-xl transition-colors ${
              swipeProgress >= 0.72
                ? 'bg-orange-500 text-white border-orange-300/80'
                : 'bg-slate-900/85 text-white border-white/25'
            }`}
          >
            <ChevronLeft className="w-5 h-5 stroke-[2.8] -ml-0.5" />
          </div>
        </div>
      )}

      {/* Bouton flottant discret style iOS `<` (déplaçable verticalement, désactivable dans Paramètres) */}
      {pillEnabled && (
        <button
          type="button"
          onClick={handleClickPill}
          onTouchStart={handleTouchStartPill}
          onTouchMove={handleTouchMovePill}
          onTouchEnd={handleTouchEndPill}
          aria-label="Revenir en arrière"
          title="Revenir en arrière (glisser verticalement pour déplacer)"
          style={{
            top: `${yPercent}%`,
            left: 'max(0px, env(safe-area-inset-left, 0px))',
            transform: 'translateY(-50%)',
          }}
          className="fixed z-[999990] h-11 w-8 rounded-r-2xl bg-slate-900/80 dark:bg-slate-950/85 text-white border border-l-0 border-white/25 shadow-[0_6px_20px_rgba(0,0,0,0.28)] backdrop-blur-xl flex flex-col items-center justify-center gap-0.5 active:scale-95 active:bg-orange-600/90 transition-colors touch-none select-none cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5 stroke-[2.7] -ml-0.5" />
          {depth > 1 && (
            <span className="text-[8px] font-black leading-none text-orange-300/95 tracking-tight">
              {depth}
            </span>
          )}
        </button>
      )}
    </>
  );
};
