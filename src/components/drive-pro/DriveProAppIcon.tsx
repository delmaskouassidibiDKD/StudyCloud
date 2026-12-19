import React from 'react';
import { DnaLogo } from '../DnaLogo';

/**
 * Logo 3D officiel pour « Espace Cloud Pro » dans la grille Page 1 (à côté d'Espace Cloud)
 * Style 3D jumeau d'Espace Cloud : dossier 3D entièrement orange, papier bleu à l'intérieur,
 * et nuage 3D bleu brillant collé au centre.
 */
export const DriveProAppIcon: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => (
  <svg
    viewBox="0 0 100 90"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      {/* Dégradé Onglet arrière 3D Orange */}
      <linearGradient id="dp3dFolderBackGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FB923C" />
        <stop offset="100%" stopColor="#C2410C" />
      </linearGradient>

      {/* Dégradé Orange Vibrant 3D pour la face avant du dossier */}
      <linearGradient id="dp3dFolderFrontGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FED7AA" />
        <stop offset="32%" stopColor="#FB923C" />
        <stop offset="72%" stopColor="#EA580C" />
        <stop offset="100%" stopColor="#C2410C" />
      </linearGradient>

      {/* Feuille de papier BLEU 3D qui dépasse à l'intérieur */}
      <linearGradient id="dp3dBluePaperGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#DBEAFE" />
        <stop offset="45%" stopColor="#60A5FA" />
        <stop offset="100%" stopColor="#2563EB" />
      </linearGradient>

      {/* Dégradé Bleu Ciel / Azur 3D brillant pour le nuage collé au centre */}
      <linearGradient id="dp3dBlueCloudGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#E0F2FE" />
        <stop offset="28%" stopColor="#38BDF8" />
        <stop offset="70%" stopColor="#0284C7" />
        <stop offset="100%" stopColor="#0369A1" />
      </linearGradient>

      {/* Ombre portée douce sous le nuage bleu 3D */}
      <filter id="dp3dCloudShadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="#431407" floodOpacity="0.32" />
      </filter>
    </defs>

    {/* Dos du dossier 3D entièrement orange avec onglet arrière */}
    <path
      d="M 14 18 C 14 14 17 12 21 12 L 42 12 C 45 12 48 15 50 18 L 54 22 L 86 22 C 90 22 93 25 93 29 L 93 42 L 14 42 Z"
      fill="url(#dp3dFolderBackGrad)"
      stroke="#18181B"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />

    {/* Feuille de papier BLEU qui dépasse à l'intérieur du dossier orange */}
    <rect
      x="22"
      y="16"
      width="56"
      height="30"
      rx="3.5"
      fill="url(#dp3dBluePaperGrad)"
      stroke="#1E3A8A"
      strokeWidth="1"
    />
    <line x1="30" y1="22" x2="68" y2="22" stroke="#EFF6FF" strokeWidth="2" strokeLinecap="round" />
    <line x1="30" y1="27" x2="54" y2="27" stroke="#BFDBFE" strokeWidth="2" strokeLinecap="round" />

    {/* Corps principal avant du dossier en 3D orange lumineux */}
    <path
      d="
        M 14 26
        L 44 26
        C 48 26 50 28 52 31
        C 54 34 56 36 60 36
        L 86 36
        C 91 36 94 39 94 44
        L 94 77
        C 94 82 91 85 86 85
        L 14 85
        C 9 85 6 82 6 77
        L 6 32
        C 6 28 9 26 14 26
        Z
      "
      fill="url(#dp3dFolderFrontGrad)"
      stroke="#18181B"
      strokeWidth="1.3"
      strokeLinejoin="round"
      strokeLinecap="round"
    />

    {/* Liseré lumineux chaud sur le pli supérieur du rabat orange */}
    <path
      d="M 14 28 L 43 28 C 47 28 49 30 51 33 C 53 36 55 38 59 38 L 86 38"
      stroke="#FFEDD5"
      strokeWidth="1.5"
      strokeLinecap="round"
    />

    {/* ========================================================= */}
    {/* NUAGE BLEU 3D COLLÉ AU MILIEU DU DOSSIER ORANGE           */}
    {/* ========================================================= */}
    <g filter="url(#dp3dCloudShadow)">
      <path
        d="
          M 38 67
          C 30 67 24 61.5 24 55
          C 24 49 28.5 44.5 34.5 44
          C 37 36.5 44 34 51 37
          C 55.5 33.5 62.5 35 66 39.5
          C 72 40.5 76 45.5 76 52
          C 76 59.5 71 67 62 67
          Z
        "
        fill="url(#dp3dBlueCloudGrad)"
        stroke="#0C4A6E"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />

      {/* Reflets brillants bleu-blanc sur les dômes supérieurs du nuage bleu */}
      <path
        d="M 40 43 C 43.5 38 48 37 53 38"
        stroke="#F0F9FF"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M 58 37.5 C 61 37 64 38.5 66 41"
        stroke="#E0F2FE"
        strokeWidth="1.3"
        strokeLinecap="round"
      />

      {/* Petite étincelle bleu clair scintillante assortie à côté du nuage */}
      <path
        d="M 74 38 L 75.5 42 L 79.5 43.5 L 75.5 45 L 74 49 L 72.5 45 L 68.5 43.5 L 72.5 42 Z"
        fill="#BAE6FD"
        stroke="#0369A1"
        strokeWidth="0.6"
      />
    </g>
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
