import React, { useId } from 'react';

/**
 * Logo 3D « StudyHR » — Emblème vectoriel 3D sculpté sans fond blanc
 * (cohérent avec MaintPro3DIcon, NoteFlow3DIcon et ClipChatLogo).
 * Bouclier hexagonal bleu nuit / bleu électrique (#435BFF) / violet (#755BFF),
 * anneau de cohésion d'équipe argenté et silhouettes exécutives en relief + écusson de conformité émeraude (#27C58A).
 */
export const StudyHr3DIcon: React.FC<{ className?: string; size?: number }> = ({
  className = 'w-full h-full',
  size,
}) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const idAura = `shrAura-${uid}`;
  const idDepth = `shrDepth-${uid}`;
  const idShield = `shrShield-${uid}`;
  const idRim = `shrRim-${uid}`;
  const idFigureMain = `shrFigMain-${uid}`;
  const idFigureSide = `shrFigSide-${uid}`;
  const idBadge = `shrBadge-${uid}`;

  return (
    <div
      className={`relative flex items-center justify-center shrink-0 ${size ? '' : className}`}
      style={size ? { width: size, height: size } : undefined}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 100 100"
        className="w-full h-full filter drop-shadow-[0_6px_14px_rgba(12,18,46,0.45)]"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={idAura} cx="50%" cy="48%" r="48%">
            <stop offset="0%" stopColor="#435BFF" stopOpacity="0.38" />
            <stop offset="60%" stopColor="#755BFF" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#050817" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={idDepth} x1="16" y1="14" x2="86" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E2B6B" />
            <stop offset="100%" stopColor="#050817" />
          </linearGradient>

          <linearGradient id={idShield} x1="14" y1="10" x2="86" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#5B73FF" />
            <stop offset="48%" stopColor="#435BFF" />
            <stop offset="100%" stopColor="#6D4CFF" />
          </linearGradient>

          <linearGradient id={idRim} x1="18" y1="12" x2="82" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C7D2FE" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#818CF8" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#312E81" stopOpacity="0.8" />
          </linearGradient>

          <linearGradient id={idFigureMain} x1="36" y1="26" x2="64" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#E2E8F8" />
            <stop offset="100%" stopColor="#9DB2E8" />
          </linearGradient>

          <linearGradient id={idFigureSide} x1="20" y1="36" x2="80" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#DBEAFE" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#818CF8" stopOpacity="0.72" />
          </linearGradient>

          <linearGradient id={idBadge} x1="62" y1="62" x2="90" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="55%" stopColor="#27C58A" />
            <stop offset="100%" stopColor="#0F766E" />
          </linearGradient>
        </defs>

        {/* Halo doux bleu/violet */}
        <circle cx="50" cy="50" r="46" fill={`url(#${idAura})`} />

        {/* Extrusion 3D arrière du bouclier hexagonal arrondi */}
        <g transform="translate(0, 4.5)">
          <path
            d="M44.5 11.2a11 11 0 0 1 11 0l24.2 14a11 11 0 0 1 5.5 9.5v28a11 11 0 0 1-5.5 9.5l-24.2 14a11 11 0 0 1-11 0l-24.2-14a11 11 0 0 1-5.5-9.5v-28a11 11 0 0 1 5.5-9.5l24.2-14Z"
            fill={`url(#${idDepth})`}
          />
        </g>

        {/* Face avant du bouclier 3D */}
        <path
          d="M44.5 9.2a11 11 0 0 1 11 0l24.2 14a11 11 0 0 1 5.5 9.5v28a11 11 0 0 1-5.5 9.5l-24.2 14a11 11 0 0 1-11 0l-24.2-14a11 11 0 0 1-5.5-9.5v-28a11 11 0 0 1 5.5-9.5l24.2-14Z"
          fill={`url(#${idShield})`}
          stroke={`url(#${idRim})`}
          strokeWidth="1.8"
        />

        {/* Cadre interne sombre structuré (rappelle le fond #090E22 de StudyHR) */}
        <path
          d="M45.8 18.2a8.4 8.4 0 0 1 8.4 0l17.8 10.3a8.4 8.4 0 0 1 4.2 7.3v20.4a8.4 8.4 0 0 1-4.2 7.3L54.2 73.8a8.4 8.4 0 0 1-8.4 0L28 63.5a8.4 8.4 0 0 1-4.2-7.3V35.8a8.4 8.4 0 0 1 4.2-7.3l17.8-10.3Z"
          fill="#090E22"
          fillOpacity="0.88"
          stroke="#435BFF"
          strokeOpacity="0.5"
          strokeWidth="1.2"
        />

        {/* Lignes fines d'organigramme en arrière-plan */}
        <path
          d="M34 52h32M50 38v14"
          stroke="#435BFF"
          strokeOpacity="0.55"
          strokeWidth="1.6"
          strokeLinecap="round"
        />

        {/* Silhouette collaborateur gauche */}
        <circle cx="34.5" cy="44" r="5.2" fill={`url(#${idFigureSide})`} />
        <path
          d="M26.5 60.5c0-4.4 3.6-7.5 8-7.5 2.4 0 4.5.9 5.9 2.4"
          stroke={`url(#${idFigureSide})`}
          strokeWidth="4.2"
          strokeLinecap="round"
        />

        {/* Silhouette collaborateur droite */}
        <circle cx="65.5" cy="44" r="5.2" fill={`url(#${idFigureSide})`} />
        <path
          d="M73.5 60.5c0-4.4-3.6-7.5-8-7.5-2.4 0-4.5.9-5.9 2.4"
          stroke={`url(#${idFigureSide})`}
          strokeWidth="4.2"
          strokeLinecap="round"
        />

        {/* Silhouette centrale exécutive (premier plan 3D) */}
        <circle
          cx="50"
          cy="38.2"
          r="7.4"
          fill={`url(#${idFigureMain})`}
          stroke="#090E22"
          strokeWidth="1.2"
        />
        <path
          d="M36.8 63.5c0-6.8 5.9-11.7 13.2-11.7s13.2 4.9 13.2 11.7a3.2 3.2 0 0 1-3.2 3.2H40a3.2 3.2 0 0 1-3.2-3.2Z"
          fill={`url(#${idFigureMain})`}
          stroke="#090E22"
          strokeWidth="1.2"
        />

        {/* Reflet spéculaire discret en haut du bouclier */}
        <path
          d="M31 19.5L47 10.6a6 6 0 0 1 6 0l16 8.9"
          stroke="#FFFFFF"
          strokeOpacity="0.45"
          strokeWidth="1.6"
          strokeLinecap="round"
        />

        {/* Écusson de validation RH émeraude (#27C58A) */}
        <g transform="translate(64, 63)">
          <rect
            x="0"
            y="0"
            width="25"
            height="25"
            rx="7.5"
            fill={`url(#${idBadge})`}
            stroke="#A7F3D0"
            strokeWidth="1.5"
          />
          <path
            d="M7 12.8l3.7 3.7 7.6-7.8"
            stroke="#FFFFFF"
            strokeWidth="2.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
};
