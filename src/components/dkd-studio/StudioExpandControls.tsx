import React from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { ViewerSuperExpandButton } from '../ViewerSuperExpandButton';
import {
  useViewerExpandLevel,
  setViewerExpandLevel,
  resetViewerExpand,
} from '../../utils/viewerExpandManager';

interface StudioExpandControlsProps {
  className?: string;
}

/**
 * Contrôles d'agrandissement progressif StudyCloud (toujours visibles sur l'accueil et dans l'IDE) :
 * - Desktop :
 *   1) Bouton 2 flèches (Maximize2 / Minimize2) :
 *      - Niveau 0 -> Niveau 1 : agrandit l'espace central (masque la barre supérieure blanche StudyCloud, garde la barre latérale gauche).
 *      - Niveau >= 1 -> Niveau 0 : revient à l'affichage normal (moitié / barres visibles).
 *   2) Bouton Plein écran à 2 points (ViewerSuperExpandButton) :
 *      - Niveau 0 ou 1 -> Niveau 2 : plein écran total (masque la barre latérale gauche ET la barre supérieure StudyCloud).
 *      - Niveau >= 2 -> Niveau 1 : réaffiche la barre latérale gauche.
 * - Mobile :
 *   - Bouton 2 flèches : bascule entre Niveau 0 (normal) et Niveau 3 (plein écran total sans barre haute ni barre basse).
 */
export const StudioExpandControls: React.FC<StudioExpandControlsProps> = ({ className = '' }) => {
  const viewerExpandLevel = useViewerExpandLevel();
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  const handleToggleStandardExpand = () => {
    const mobileNow = typeof window !== 'undefined' && window.innerWidth < 768;
    if (mobileNow) {
      if (viewerExpandLevel >= 1) {
        resetViewerExpand();
      } else {
        setViewerExpandLevel(3);
      }
      return;
    }

    if (viewerExpandLevel >= 1) {
      resetViewerExpand();
    } else {
      setViewerExpandLevel(1);
    }
  };

  return (
    <div className={`flex items-center gap-1.5 shrink-0 ${className}`}>
      {/* Bouton Plein écran progressif à 2 points (Desktop uniquement : fait disparaître la barre latérale gauche) */}
      <ViewerSuperExpandButton
        expandLevel={viewerExpandLevel}
        onExpandChange={() => {
          if (viewerExpandLevel >= 2) {
            setViewerExpandLevel(1);
          } else {
            setViewerExpandLevel(2);
          }
        }}
      />

      {/* Bouton Zoom 2 flèches (Desktop: agrandir d'abord niveau 1 / réduire niveau 0 | Mobile: plein écran total) */}
      <button
        type="button"
        onClick={handleToggleStandardExpand}
        className={`h-8 w-8 rounded-full flex items-center justify-center border transition-all cursor-pointer shadow-sm active:scale-95 shrink-0 ${
          viewerExpandLevel >= 1
            ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 ring-2 ring-blue-400/35'
            : 'bg-[#1c1c1e] hover:bg-blue-600/80 text-white border-neutral-600/80'
        }`}
        title={
          viewerExpandLevel >= 1
            ? 'Réduire (revenir à l’affichage normal)'
            : isMobile
              ? 'Plein écran'
              : 'Agrandir l’espace central (masquer la barre supérieure)'
        }
        aria-label={viewerExpandLevel >= 1 ? 'Réduire la vue' : 'Agrandir la vue'}
      >
        {viewerExpandLevel >= 1 ? (
          <Minimize2 className="w-3.5 h-3.5 stroke-[2.2]" />
        ) : (
          <Maximize2 className="w-3.5 h-3.5 stroke-[2.2]" />
        )}
      </button>
    </div>
  );
};
