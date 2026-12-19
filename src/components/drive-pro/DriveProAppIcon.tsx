import React from 'react';
import { DnaLogo } from '../DnaLogo';

/**
 * Logo applicatif « Espace Cloud Pro » aux couleurs StudyCloud (Obsidienne + Orange/Ambre + ADN + fichiers 3D)
 * — Utilisé dans la grille Page 1 (derrière Espace Cloud) et facilement remplaçable à tout moment.
 */
export const DriveProAppIcon: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => (
  <svg
    viewBox="0 0 88 88"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="scTileBg" x1="8" y1="6" x2="80" y2="82" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1B2336" />
        <stop offset="100%" stopColor="#0C111C" />
      </linearGradient>
      <linearGradient id="scOrangeGrad" x1="18" y1="24" x2="70" y2="68" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FB923C" />
        <stop offset="50%" stopColor="#F97316" />
        <stop offset="100%" stopColor="#C2410C" />
      </linearGradient>
      <linearGradient id="scAmberTab" x1="19" y1="24" x2="69" y2="48" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FDE68A" />
        <stop offset="100%" stopColor="#F59E0B" />
      </linearGradient>
    </defs>
    {/* Tuile sombre obsidienne StudyCloud */}
    <rect x="4" y="4" width="80" height="80" rx="22" fill="url(#scTileBg)" stroke="#334155" strokeOpacity="0.6" strokeWidth="2" />
    {/* Halo orange discret */}
    <ellipse cx="44" cy="48" rx="26" ry="18" fill="#F97316" fillOpacity="0.16" />
    {/* Onglet supérieur ambre */}
    <path
      d="M19 31C19 28.24 21.24 26 24 26H36.8C38.2 26 39.52 26.62 40.42 27.68L43.1 30.85C43.67 31.52 44.5 31.9 45.38 31.9H64C66.76 31.9 69 34.14 69 36.9V60C69 62.76 66.76 65 64 65H24C21.24 65 19 62.76 19 60V31Z"
      fill="url(#scAmberTab)"
      fillOpacity="0.92"
    />
    {/* Corps principal orange StudyCloud */}
    <path
      d="M21 39.5C21 36.74 23.24 34.5 26 34.5H62C64.76 34.5 67 36.74 67 39.5V60C67 62.76 64.76 65 62 65H26C23.24 65 21 62.76 21 60V39.5Z"
      fill="url(#scOrangeGrad)"
    />
    {/* Reflet vitré supérieur */}
    <rect x="24" y="36" width="40" height="3" rx="1.5" fill="#FFFFFF" fillOpacity="0.28" />
    {/* Trois mini-feuillets 3D colorés (DOC, XLS, PDF) */}
    <rect x="28" y="43" width="10" height="14" rx="2.8" fill="#38BDF8" />
    <rect x="41" y="43" width="10" height="14" rx="2.8" fill="#34D399" />
    <rect x="54" y="43" width="6.5" height="14" rx="2.5" fill="#FB7185" />
    {/* Badge PRO orange */}
    <rect x="49" y="12.5" width="26.5" height="13" rx="6.5" fill="#F97316" stroke="#0C111C" strokeWidth="1.5" />
    <text
      x="62.2"
      y="21.8"
      textAnchor="middle"
      fill="#FFFFFF"
      fontFamily="Inter, system-ui, sans-serif"
      fontWeight="800"
      fontSize="7.4"
      letterSpacing="0.06em"
    >
      PRO
    </text>
  </svg>
);

/**
 * Logo ADN StudyCloud minimaliste et lumineux dans le coin supérieur gauche de la TopBar
 */
export const DriveProTopLogo: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <span
    className="inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-orange-500/20 via-amber-500/10 to-orange-600/20 border border-orange-500/35 shadow-[0_0_16px_rgba(249,115,22,0.2)]"
    style={{ width: size + 12, height: size + 12 }}
  >
    <DnaLogo
      width={size}
      height={size}
      glow
      className="text-orange-400"
      aria-hidden="true"
    />
  </span>
);
