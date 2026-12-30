import React from 'react';

/**
 * Icône 3D dédiée Plume Studio pour le tableau de bord StudyCloud :
 * Squircle encre profonde & ambre éditorial + page structurée + plume dorée lumineuse.
 */
export const PlumeStudio3DIcon: React.FC<{ className?: string }> = ({ className = 'w-16 h-16' }) => (
  <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    <defs>
      <linearGradient id="plumeBg" x1="12" y1="8" x2="108" y2="112" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1E293B" />
        <stop offset="55%" stopColor="#0F172A" />
        <stop offset="100%" stopColor="#1C1917" />
      </linearGradient>
      <linearGradient id="plumePaper" x1="26" y1="22" x2="82" y2="96" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFDF7" />
        <stop offset="100%" stopColor="#F1F5F9" />
      </linearGradient>
      <linearGradient id="plumeFeather" x1="48" y1="20" x2="98" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FDE68A" />
        <stop offset="45%" stopColor="#F97316" />
        <stop offset="100%" stopColor="#C2410C" />
      </linearGradient>
      <linearGradient id="plumeSheen" x1="16" y1="12" x2="72" y2="56" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.24" />
        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
      </linearGradient>
    </defs>

    {/* Base squircle */}
    <rect x="6" y="6" width="108" height="108" rx="28" fill="url(#plumeBg)" stroke="#F97316" strokeOpacity="0.35" strokeWidth="2" />
    <path d="M34 8H86C99 8 110 19 110 32V46C80 34 40 34 10 48V32C10 19 21 8 34 8Z" fill="url(#plumeSheen)" />

    {/* Page éditoriale structurée */}
    <rect x="24" y="22" width="56" height="76" rx="10" fill="url(#plumePaper)" />
    <rect x="33" y="34" width="28" height="5" rx="2.5" fill="#F97316" />
    <rect x="33" y="45" width="38" height="3.5" rx="1.75" fill="#94A3B8" />
    <rect x="33" y="54" width="34" height="3.5" rx="1.75" fill="#CBD5E1" />
    <rect x="33" y="63" width="38" height="3.5" rx="1.75" fill="#CBD5E1" />
    <rect x="33" y="72" width="24" height="3.5" rx="1.75" fill="#CBD5E1" />
    {/* Sceau / bandeau bas de page */}
    <rect x="33" y="83" width="18" height="6" rx="3" fill="#0F172A" opacity="0.85" />

    {/* Plume calligraphique dorée/orange en premier plan */}
    <path
      d="M95 20C76 23 61 36 53 56C49 66 47 76 46 86C58 84 69 78 79 68C90 57 96 41 95 20Z"
      fill="url(#plumeFeather)"
      stroke="#FFF7ED"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    {/* Nervure centrale de la plume */}
    <path d="M90 25C74 42 59 61 44 92" stroke="#FFFBEB" strokeWidth="2.6" strokeLinecap="round" />
    {/* Pointe d'encre */}
    <circle cx="44" cy="92" r="3.2" fill="#F97316" />
    {/* Éclat IA */}
    <path d="M95 76L97 81L102 83L97 85L95 90L93 85L88 83L93 81L95 76Z" fill="#FDE68A" />
  </svg>
);
