import React from 'react';

interface LavaPressing3DIconProps {
  className?: string;
}

/**
 * Icône officielle StudyCloud pour Lava Pressing :
 * Associe un cintre stylisé et une machine à laver professionnelle (bleu nuit #111827 + orange #F97316).
 */
export const LavaPressing3DIcon: React.FC<LavaPressing3DIconProps> = ({ className = 'w-16 h-16' }) => (
  <svg
    viewBox="0 0 88 88"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="lp-bg-grad" x1="8" y1="6" x2="80" y2="82" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1E293B" />
        <stop offset="55%" stopColor="#111827" />
        <stop offset="100%" stopColor="#090D16" />
      </linearGradient>
      <linearGradient id="lp-orange-grad" x1="16" y1="14" x2="72" y2="74" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FB923C" />
        <stop offset="100%" stopColor="#EA580C" />
      </linearGradient>
      <linearGradient id="lp-water-grad" x1="30" y1="48" x2="58" y2="66" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#2563EB" />
      </linearGradient>
      <linearGradient id="lp-body-grad" x1="20" y1="30" x2="68" y2="74" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F8FAFC" />
        <stop offset="100%" stopColor="#CBD5E1" />
      </linearGradient>
    </defs>

    {/* Cadre squircle professionnel */}
    <rect x="4" y="4" width="80" height="80" rx="22" fill="url(#lp-bg-grad)" stroke="rgba(255,255,255,0.16)" strokeWidth="2" />
    {/* Reflet haut subtil */}
    <path d="M26 6H62C72.5 6 82 15.5 82 26V28C66 20 22 20 6 28V26C6 15.5 15.5 6 26 6Z" fill="white" fillOpacity="0.06" />

    {/* Cintre orange au-dessus de la machine */}
    <path
      d="M40.5 15.5C40.5 13 42.4 11.2 44.8 11.2C47.1 11.2 48.8 12.8 48.8 14.9C48.8 16.6 47.4 17.7 45.4 18.6L44 19.3V21.5"
      stroke="url(#lp-orange-grad)"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M44 21.5L21.5 32.5H66.5L44 21.5Z"
      stroke="url(#lp-orange-grad)"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="#F97316"
      fillOpacity="0.18"
    />

    {/* Corps de la machine à laver professionnelle */}
    <rect x="19" y="31.5" width="50" height="43.5" rx="8" fill="url(#lp-body-grad)" stroke="#1E293B" strokeWidth="1.5" />
    {/* Bandeau de commande supérieur */}
    <path d="M19 39.5C19 35.1 22.6 31.5 27 31.5H61C65.4 31.5 69 35.1 69 39.5V41H19V39.5Z" fill="#1F2937" />
    <rect x="24" y="34.8" width="15" height="3.2" rx="1.6" fill="#475569" />
    <circle cx="56" cy="36.4" r="2.1" fill="#F97316" />
    <circle cx="62.5" cy="36.4" r="2.1" fill="#38BDF8" />

    {/* Hublot circulaire (tambour) */}
    <circle cx="44" cy="57.5" r="14.2" fill="#111827" stroke="url(#lp-orange-grad)" strokeWidth="3.2" />
    <circle cx="44" cy="57.5" r="9.8" fill="#0F172A" />

    {/* Vague d'eau + touche orange */}
    <path
      d="M34.6 58.3C37.4 55.2 40.8 55.2 44 57.8C47.2 60.4 50.6 60.4 53.4 57.5C53.2 62.9 49 67.2 44 67.2C39 67.2 34.8 63.1 34.6 58.3Z"
      fill="url(#lp-water-grad)"
    />
    <path
      d="M36.3 61C38.8 59 41.5 59.2 44.2 61C46.9 62.8 49.4 62.8 51.8 60.8C50.8 64.6 47.7 67.2 44 67.2C40.3 67.2 37.2 64.6 36.3 61Z"
      fill="#F97316"
      fillOpacity="0.72"
    />
    {/* Reflet verre hublot */}
    <path d="M38.5 52C39.6 50.6 41.3 49.8 43.2 49.7" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.75" />
  </svg>
);

export default LavaPressing3DIcon;
