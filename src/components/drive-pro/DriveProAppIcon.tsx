import React from 'react';

/**
 * Logo géométrique provisoire pour « Espace Cloud Pro » (StudyCloud Drive)
 * — Utilisé à la fois dans la grille Page 1 (derrière Espace Cloud) et en marque compacte dans la TopBar.
 * — Conçu pour être remplacé facilement par votre logo final à tout moment.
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
      <linearGradient id="dpTileBg" x1="8" y1="6" x2="80" y2="82" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#22313D" />
        <stop offset="100%" stopColor="#13202A" />
      </linearGradient>
      <linearGradient id="dpBlueAccent" x1="22" y1="22" x2="68" y2="68" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#29B8D7" />
        <stop offset="55%" stopColor="#1764F5" />
        <stop offset="100%" stopColor="#1457E8" />
      </linearGradient>
    </defs>
    {/* Tuile sombre ardoise pro */}
    <rect x="4" y="4" width="80" height="80" rx="20" fill="url(#dpTileBg)" stroke="#2F4352" strokeWidth="2.5" />
    {/* Dossier doré arrière */}
    <path
      d="M19 30C19 27.24 21.24 25 24 25H37.2C38.6 25 39.92 25.62 40.82 26.68L43.5 29.85C44.07 30.52 44.9 30.9 45.78 30.9H64C66.76 30.9 69 33.14 69 35.9V60C69 62.76 66.76 65 64 65H24C21.24 65 19 62.76 19 60V30Z"
      fill="#F4B94F"
      fillOpacity="0.95"
    />
    {/* Carte de fichiers bleu pro au premier plan */}
    <path
      d="M22 39C22 36.24 24.24 34 27 34H61C63.76 34 66 36.24 66 39V60C66 62.76 63.76 65 61 65H27C24.24 65 22 62.76 22 60V39Z"
      fill="url(#dpBlueAccent)"
    />
    {/* Trois micro-barres de fichiers (DOC cyan, XLS vert, PDF corail) */}
    <rect x="29" y="42" width="10" height="14" rx="2.5" fill="#29B8D7" />
    <rect x="42" y="42" width="10" height="14" rx="2.5" fill="#18C76A" />
    <rect x="55" y="42" width="5.5" height="14" rx="2" fill="#E85E55" />
    {/* Badge PRO discret */}
    <rect x="48" y="13" width="27" height="13" rx="6.5" fill="#1457E8" stroke="#172630" strokeWidth="1.5" />
    <text
      x="61.5"
      y="22.3"
      textAnchor="middle"
      fill="#FFFFFF"
      fontFamily="Inter, system-ui, sans-serif"
      fontWeight="800"
      fontSize="7.5"
      letterSpacing="0.06em"
    >
      PRO
    </text>
  </svg>
);

/**
 * Marque géométrique compacte dans le coin supérieur gauche de la TopBar (fidèle au prisme coloré de la capture)
 */
export const DriveProTopLogo: React.FC<{ size?: number }> = ({ size = 26 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path d="M16 3L29 16L16 29L3 16L16 3Z" fill="#22313D" />
    <path d="M16 3L29 16L16 16V3Z" fill="#E85E55" />
    <path d="M16 3L3 16L16 16V3Z" fill="#F4B94F" />
    <path d="M3 16L16 29V16H3Z" fill="#1457E8" />
    <path d="M29 16L16 29V16H29Z" fill="#29B8D7" />
    <rect x="12.5" y="12.5" width="7" height="7" rx="1.5" transform="rotate(45 16 16)" fill="#202D39" />
  </svg>
);
