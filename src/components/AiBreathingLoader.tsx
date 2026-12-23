import React from 'react';

interface AiBreathingLoaderProps {
  /** 'sm' pour les badges/boutons/sidebar, 'md' pour la bulle de réponse IA */
  size?: 'sm' | 'md';
  /** Palette d'accentuation */
  tone?: 'indigo' | 'blue' | 'white';
  className?: string;
}

/**
 * Indicateur animé "petit / grand" (barres d'énergie pulsantes façon chargeur / IA entreprise),
 * remplaçant l'ancienne icône circulaire qui tourne.
 */
export const AiBreathingLoader: React.FC<AiBreathingLoaderProps> = ({
  size = 'md',
  tone = 'indigo',
  className = '',
}) => {
  const barColor =
    tone === 'white'
      ? 'bg-white'
      : tone === 'blue'
      ? 'bg-[#2457D6] dark:bg-blue-400'
      : 'bg-indigo-600 dark:bg-indigo-400';

  const orbRingColor =
    tone === 'white'
      ? 'bg-white/30'
      : tone === 'blue'
      ? 'bg-[#2457D6]/20 dark:bg-blue-400/25'
      : 'bg-indigo-500/20 dark:bg-indigo-400/25';

  if (size === 'sm') {
    return (
      <span
        className={`inline-flex items-center justify-center gap-[2px] h-3.5 shrink-0 ${className}`}
        aria-hidden="true"
      >
        <span className={`w-[3px] h-3 rounded-full ai-charge-bar ai-charge-bar-1 ${barColor}`} />
        <span className={`w-[3px] h-3 rounded-full ai-charge-bar ai-charge-bar-2 ${barColor}`} />
        <span className={`w-[3px] h-3 rounded-full ai-charge-bar ai-charge-bar-3 ${barColor}`} />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 shrink-0 ${className}`}
      aria-hidden="true"
    >
      <span className="relative flex h-4 w-4 items-center justify-center">
        <span className={`absolute inset-0 rounded-full ai-breathe-orb ${orbRingColor}`} />
        <span className={`relative h-2 w-2 rounded-full ai-breathe-core ${barColor}`} />
      </span>
      <span className="inline-flex items-end gap-[3px] h-4">
        <span className={`w-[3.5px] h-4 rounded-full ai-charge-bar ai-charge-bar-1 ${barColor}`} />
        <span className={`w-[3.5px] h-4 rounded-full ai-charge-bar ai-charge-bar-2 ${barColor}`} />
        <span className={`w-[3.5px] h-4 rounded-full ai-charge-bar ai-charge-bar-3 ${barColor}`} />
        <span className={`w-[3.5px] h-4 rounded-full ai-charge-bar ai-charge-bar-4 ${barColor}`} />
      </span>
    </span>
  );
};
