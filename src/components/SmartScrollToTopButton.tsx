import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';

/**
 * Bouton flèche flottant intelligent "Remonter en haut"
 * - Fonctionne partout dans l'application (scroll global window ET conteneurs internes overflow-y-auto)
 * - Apparaît UNIQUEMENT quand l'utilisateur défile vers le HAUT (après avoir descendu > 160px)
 * - Disparaît immédiatement s'il redescend ou arrive en haut
 * - Disparaît automatiquement après 3 secondes si l'écran ne défile plus vers le haut
 * - Clic : remonte automatiquement tout en haut avec un défilement fluide
 */
export const SmartScrollToTopButton: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const activeTargetRef = useRef<Window | HTMLElement | null>(null);
  const lastScrollTopMapRef = useRef<WeakMap<object, number>>(new WeakMap());
  const hideTimerRef = useRef<number | null>(null);
  const isProgrammaticScrollRef = useRef(false);

  useEffect(() => {
    const clearHideTimer = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };

    const scheduleAutoHide = () => {
      clearHideTimer();
      hideTimerRef.current = window.setTimeout(() => {
        setVisible(false);
      }, 3000);
    };

    const handleScrollTarget = (target: Window | HTMLElement) => {
      const currentTop =
        target === window
          ? window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0
          : (target as HTMLElement).scrollTop || 0;

      const mapKey: object = target === window ? window : target;
      const prevTop = lastScrollTopMapRef.current.get(mapKey);
      lastScrollTopMapRef.current.set(mapKey, currentTop);

      if (currentTop <= 60) {
        isProgrammaticScrollRef.current = false;
        clearHideTimer();
        setVisible(false);
        return;
      }

      if (isProgrammaticScrollRef.current) return;
      if (prevTop === undefined) return;

      const delta = currentTop - prevTop;

      if (delta < -6 && currentTop > 160) {
        // L'utilisateur défile vers le HAUT : afficher la flèche et lancer/relancer le timer de 3s
        activeTargetRef.current = target;
        setVisible(true);
        scheduleAutoHide();
      } else if (delta > 6) {
        // L'utilisateur redescend : masquer immédiatement
        clearHideTimer();
        setVisible(false);
      }
    };

    const onWindowScroll = () => {
      handleScrollTarget(window);
    };

    const onCaptureScroll = (ev: Event) => {
      const el = ev.target;
      if (!el || el === document || el === window) {
        handleScrollTarget(window);
        return;
      }
      if (el instanceof HTMLElement) {
        // Ne jamais afficher le bouton "Remonter en haut" sur les chats IA (ils ont leur propre bouton "Descendre en bas")
        if (el.closest('[data-ai-chat-scroll="true"]')) {
          clearHideTimer();
          setVisible(false);
          return;
        }
        // Ignorer les petits bandeaux horizontaux sans réel défilement vertical
        if (el.scrollHeight - el.clientHeight < 140) return;
        handleScrollTarget(el);
      }
    };

    window.addEventListener('scroll', onWindowScroll, { passive: true });
    document.addEventListener('scroll', onCaptureScroll, { capture: true, passive: true });

    return () => {
      clearHideTimer();
      window.removeEventListener('scroll', onWindowScroll);
      document.removeEventListener('scroll', onCaptureScroll, { capture: true } as any);
    };
  }, []);

  const handleScrollToTop = () => {
    const target = activeTargetRef.current || window;
    isProgrammaticScrollRef.current = true;
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setVisible(false);

    try {
      if (target === window) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (target instanceof HTMLElement) {
        target.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch {
      if (target === window) window.scrollTo(0, 0);
      else if (target instanceof HTMLElement) target.scrollTop = 0;
    }

    window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 900);
  };

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={handleScrollToTop}
      aria-label="Remonter en haut de la page"
      title="Remonter en haut"
      className="fixed right-4 sm:right-6 bottom-24 md:bottom-8 z-[99980] w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-stone-900/92 dark:bg-white/95 text-white dark:text-stone-950 shadow-[0_8px_24px_rgba(0,0,0,0.28)] hover:bg-[#EA580C] dark:hover:bg-[#EA580C] hover:text-white dark:hover:text-white flex items-center justify-center cursor-pointer transition-all duration-200 active:scale-90 animate-fadeIn backdrop-blur-md"
    >
      <ArrowUp className="w-5 h-5 stroke-[2.5]" />
    </button>
  );
};
