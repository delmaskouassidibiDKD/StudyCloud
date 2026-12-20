import React, { useId } from 'react';

/**
 * Logo 3D "MaintPro" — Objet 3D flottant sans fond blanc (cohérent avec NoteFlow3DIcon & ClipChatLogo).
 * Engrenage de précision acier/bleu saphir StudyCloud + clé plate forgée + écusson de validation vert émeraude.
 * Utilise useId() afin que chaque instance SVG (desktop, mobile, grille d'apps) ait ses propres dégradés
 * sans collision d'ID lorsqu'un conteneur parent est masqué (display: none sur mobile).
 */
export const MaintPro3DIcon: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const idAura = `mpAura-${uid}`;
  const idGearFront = `mpGearFront-${uid}`;
  const idGearDepth = `mpGearDepth-${uid}`;
  const idRingInner = `mpRingInner-${uid}`;
  const idWrench = `mpWrench-${uid}`;
  const idAccentGold = `mpAccentGold-${uid}`;

  return (
    <div className={`relative flex items-center justify-center ${className}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 100 100"
        className="w-full h-full filter drop-shadow-[0_4px_10px_rgba(15,23,42,0.35)]"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={idAura} cx="50%" cy="50%" r="46%">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.34" />
            <stop offset="68%" stopColor="#0051C3" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#0051C3" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={idGearFront} x1="16" y1="14" x2="84" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="45%" stopColor="#1D4ED8" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>

          <linearGradient id={idGearDepth} x1="20" y1="22" x2="82" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E3A8A" />
            <stop offset="100%" stopColor="#090F24" />
          </linearGradient>

          <linearGradient id={idRingInner} x1="28" y1="24" x2="72" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="55%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>

          <linearGradient id={idWrench} x1="22" y1="22" x2="80" y2="80" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="38%" stopColor="#E2E8F0" />
            <stop offset="78%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#64748B" />
          </linearGradient>

          <linearGradient id={idAccentGold} x1="60" y1="58" x2="90" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="55%" stopColor="#059669" />
            <stop offset="100%" stopColor="#065F46" />
          </linearGradient>
        </defs>

        {/* Halo subtil */}
        <circle cx="50" cy="50" r="45" fill={`url(#${idAura})`} />

        {/* Ombre 3D de l'engrenage */}
        <g transform="translate(0, 4)">
          <path
            d="M44 12h12l2.5 8.2a29.5 29.5 0 0 1 8.4 3.5l7.4-4 8.5 8.5-4 7.4a29.5 29.5 0 0 1 3.5 8.4L90 46.5v12l-8.2 2.5a29.5 29.5 0 0 1-3.5 8.4l4 7.4-8.5 8.5-7.4-4a29.5 29.5 0 0 1-8.4 3.5L56 93H44l-2.5-8.2a29.5 29.5 0 0 1-8.4-3.5l-7.4 4-8.5-8.5 4-7.4a29.5 29.5 0 0 1-3.5-8.4L10 58.5v-12l8.2-2.5a29.5 29.5 0 0 1 3.5-8.4l-4-7.4 8.5-8.5 7.4 4a29.5 29.5 0 0 1 8.4-3.5L44 12Z"
            fill={`url(#${idGearDepth})`}
          />
        </g>

        {/* Engrenage principal bleu saphir */}
        <path
          d="M44 10h12l2.5 8.2a29.5 29.5 0 0 1 8.4 3.5l7.4-4 8.5 8.5-4 7.4a29.5 29.5 0 0 1 3.5 8.4L90 44.5v12l-8.2 2.5a29.5 29.5 0 0 1-3.5 8.4l4 7.4-8.5 8.5-7.4-4a29.5 29.5 0 0 1-8.4 3.5L56 91H44l-2.5-8.2a29.5 29.5 0 0 1-8.4-3.5l-7.4 4-8.5-8.5 4-7.4a29.5 29.5 0 0 1-3.5-8.4L10 56.5v-12l8.2-2.5a29.5 29.5 0 0 1 3.5-8.4l-4-7.4 8.5-8.5 7.4 4a29.5 29.5 0 0 1 8.4-3.5L44 10Z"
          fill={`url(#${idGearFront})`}
          stroke="#7DD3FC"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />

        {/* Anneau métallique interne */}
        <circle cx="50" cy="50.5" r="23" fill="#0F172A" stroke={`url(#${idRingInner})`} strokeWidth="4" />
        <circle cx="50" cy="50.5" r="16.5" fill="#1E293B" stroke="#38BDF8" strokeOpacity="0.35" strokeWidth="1.2" />

        {/* Clé plate industrielle croisée */}
        <path
          d="M65.4 31.2a10.5 10.5 0 0 0-12.7 13.4L34.2 63.1a5.2 5.2 0 1 0 7.4 7.4l18.5-18.5a10.5 10.5 0 0 0 13.4-12.7l-6.1 6.1-5.6-1.5-1.5-5.6 5.1-7.1Z"
          fill={`url(#${idWrench})`}
          stroke="#0F172A"
          strokeOpacity="0.35"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <circle cx="38" cy="66.8" r="2.1" fill="#1D4ED8" />

        {/* Écusson de contrôle / validation vert émeraude en bas à droite */}
        <g transform="translate(62, 61)">
          <rect x="0" y="0" width="27" height="27" rx="8" fill={`url(#${idAccentGold})`} stroke="#A7F3D0" strokeWidth="1.6" />
          <path
            d="M7.5 13.8L11.8 18L19.8 9.6"
            stroke="#FFFFFF"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
};
