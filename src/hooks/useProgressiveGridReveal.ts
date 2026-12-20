import { useState, useEffect, useRef, useCallback } from 'react';
import type React from 'react';

interface ProgressiveGridOptions {
  /** Nombre d'éléments affichés dès le premier lot (défaut : 18) */
  initialBatch?: number;
  /** Nombre d'éléments ajoutés à chaque lot lors du défilement (défaut : 18) */
  stepBatch?: number;
  /** Clé qui réinitialise la pagination (ex: dossier ouvert, recherche, tri) */
  resetKey?: string | number | null;
}

/**
 * Gère l'affichage progressif par lots + la révélation visuelle successive
 * des cartes dans Classeur et tous les menus Espace Cloud :
 * - Ne monte jamais 200 cartes d'un coup dans le DOM
 * - Révèle chaque vague de cartes de manière douce et ordonnée (délai échelonné 32 ms)
 * - Charge automatiquement le lot suivant via IntersectionObserver à l'approche du bas
 */
export function useProgressiveGridReveal(
  totalCount: number,
  options: ProgressiveGridOptions = {}
) {
  const { initialBatch = 18, stepBatch = 18, resetKey = '' } = options;
  const [visibleCount, setVisibleCount] = useState<number>(initialBatch);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(initialBatch);
  }, [resetKey, initialBatch]);

  useEffect(() => {
    if (visibleCount >= totalCount) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + stepBatch, totalCount));
        }
      },
      { rootMargin: '320px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, totalCount, stepBatch]);

  const loadMore = useCallback(() => {
    setVisibleCount((prev) => Math.min(prev + stepBatch, totalCount));
  }, [stepBatch, totalCount]);

  const getRevealStyle = useCallback(
    (index: number): React.CSSProperties => ({
      animationDelay: `${Math.min(index % stepBatch, 11) * 32}ms`,
    }),
    [stepBatch]
  );

  return {
    visibleCount,
    hasMore: visibleCount < totalCount,
    remainingCount: Math.max(0, totalCount - visibleCount),
    sentinelRef,
    loadMore,
    getRevealStyle,
  };
}
