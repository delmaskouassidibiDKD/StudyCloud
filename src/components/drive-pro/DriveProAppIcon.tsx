import React from 'react';
import { DnaLogo } from '../DnaLogo';

/**
 * Logo provisoire pour « Espace Cloud Pro » dans la grille Page 1 (derrière Espace Cloud)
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
        <stop offset="0%" stopColor="#22313F" />
        <stop offset="100%" stopColor="#131D27" />
      </linearGradient>
      <linearGradient id="dpFolderFront" x1="22" y1="34" x2="66" y2="66" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F8CA6B" />
        <stop offset="55%" stopColor="#F0B143" />
        <stop offset="100%" stopColor="#D69224" />
      </linearGradient>
      <linearGradient id="dpAccentPro" x1="48" y1="13" x2="75" y2="26" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#E47833" />
        <stop offset="100%" stopColor="#C85D1D" />
      </linearGradient>
    </defs>
    {/* Tuile sombre sobre */}
    <rect x="4" y="4" width="80" height="80" rx="18" fill="url(#dpTileBg)" stroke="#2E3F50" strokeWidth="2" />
    {/* Dos du dossier 3D */}
    <path
      d="M19 30C19 27.24 21.24 25 24 25H37.2C38.6 25 39.92 25.62 40.82 26.68L43.5 29.85C44.07 30.52 44.9 30.9 45.78 30.9H64C66.76 30.9 69 33.14 69 35.9V60C69 62.76 66.76 65 64 65H24C21.24 65 19 62.76 19 60V30Z"
      fill="#C98A22"
    />
    {/* Feuille blanche qui dépasse */}
    <rect x="25" y="29" width="38" height="16" rx="2.5" fill="#F8FAFC" />
    {/* Rabat avant 3D doré */}
    <path
      d="M19 37C19 34.24 21.24 32 24 32H64C66.76 32 69 34.24 69 37V60C69 62.76 66.76 65 64 65H24C21.24 65 19 62.76 19 60V37Z"
      fill="url(#dpFolderFront)"
    />
    {/* Biseau lumineux supérieur du rabat */}
    <path d="M22 33.2H66" stroke="#FFFFFF" strokeOpacity="0.48" strokeWidth="1.4" strokeLinecap="round" />
    {/* Mini documents 3D colorés (DOC, XLS, PDF) */}
    <rect x="27" y="41.5" width="9.5" height="14" rx="2" fill="#29B8D7" />
    <rect x="39.25" y="41.5" width="9.5" height="14" rx="2" fill="#18C76A" />
    <rect x="51.5" y="41.5" width="9.5" height="14" rx="2" fill="#E85E55" />
    {/* Badge PRO discret */}
    <rect x="49" y="13" width="26" height="12.5" rx="4" fill="url(#dpAccentPro)" stroke="#151F28" strokeWidth="1.3" />
    <text
      x="62"
      y="21.8"
      textAnchor="middle"
      fill="#FFFFFF"
      fontFamily="Inter, system-ui, sans-serif"
      fontWeight="800"
      fontSize="7.3"
      letterSpacing="0.06em"
    >
      PRO
    </text>
  </svg>
);

/**
 * Logo ADN officiel StudyCloud, sobre et net, dans le coin supérieur gauche de la TopBar
 */
export const DriveProTopLogo: React.FC<{ size?: number }> = ({ size = 25 }) => (
  <DnaLogo
    width={size}
    height={size}
    className="text-white"
    aria-hidden="true"
  />
);
