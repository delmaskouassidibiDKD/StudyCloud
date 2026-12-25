import React from 'react';

interface LaunchingRocketIconProps {
  className?: string;
}

/**
 * Icône vectorielle animée d'une fusée en plein décollage avec flammes vacillantes
 * et étincelles sous la tuyère (respecte prefers-reduced-motion).
 */
export const LaunchingRocketIcon: React.FC<LaunchingRocketIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`sc-launching-rocket-svg overflow-visible ${className}`}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="scRocketBodyGrad" x1="12" y1="3" x2="24" y2="23" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="55%" stopColor="#E2E8F0" />
        <stop offset="100%" stopColor="#94A3B8" />
      </linearGradient>
      <linearGradient id="scRocketNoseGrad" x1="18" y1="2" x2="18" y2="11" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FB923C" />
        <stop offset="55%" stopColor="#F97316" />
        <stop offset="100%" stopColor="#DC2626" />
      </linearGradient>
      <linearGradient id="scRocketFinGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#F97316" />
        <stop offset="100%" stopColor="#B91C1C" />
      </linearGradient>
      <linearGradient id="scRocketWindowGrad" x1="15" y1="11" x2="21" y2="17" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#7DD3FC" />
        <stop offset="100%" stopColor="#0284C7" />
      </linearGradient>
      <linearGradient id="scRocketFlameOuterGrad" x1="18" y1="23" x2="18" y2="35" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F97316" />
        <stop offset="55%" stopColor="#EF4444" />
        <stop offset="100%" stopColor="#DC2626" stopOpacity="0.15" />
      </linearGradient>
      <linearGradient id="scRocketFlameInnerGrad" x1="18" y1="23" x2="18" y2="33" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FEF9C3" />
        <stop offset="55%" stopColor="#FACC15" />
        <stop offset="100%" stopColor="#FB923C" stopOpacity="0.2" />
      </linearGradient>
    </defs>

    {/* Flammes de décollage animées */}
    <g className="sc-rocket-flame-outer">
      <path
        d="M14.2 23.2 C13.2 27.6 15.2 31.8 18 35.2 C20.8 31.8 22.8 27.6 21.8 23.2 Z"
        fill="url(#scRocketFlameOuterGrad)"
      />
    </g>
    <g className="sc-rocket-flame-inner">
      <path
        d="M15.6 23.2 C15.1 26.8 16.4 29.8 18 32.4 C19.6 29.8 20.9 26.8 20.4 23.2 Z"
        fill="url(#scRocketFlameInnerGrad)"
      />
    </g>

    {/* Petites étincelles propulsées vers le bas */}
    <circle cx="13" cy="30.5" r="1.05" fill="#FDBA74" className="sc-rocket-spark-1" />
    <circle cx="23" cy="29.8" r="0.95" fill="#FDE047" className="sc-rocket-spark-2" />
    <circle cx="18" cy="34.2" r="0.85" fill="#FB923C" className="sc-rocket-spark-3" />

    {/* Corps de la fusée en poussée verticale */}
    <g className="sc-rocket-body">
      {/* Aileron gauche */}
      <path
        d="M12.6 17.5 L7.8 22.6 C7.3 23.1 7.6 24 8.4 24 L12.8 22.8 Z"
        fill="url(#scRocketFinGrad)"
      />
      {/* Aileron droit */}
      <path
        d="M23.4 17.5 L28.2 22.6 C28.7 23.1 28.4 24 27.6 24 L23.2 22.8 Z"
        fill="url(#scRocketFinGrad)"
      />
      {/* Tuyère */}
      <path
        d="M14.6 22.2 H21.4 L22.2 24.4 H13.8 Z"
        fill="#475569"
      />
      {/* Fuselage principal */}
      <path
        d="M18 2.2 C14.1 6.2 12.2 11.4 12.2 17.6 L13.4 22.4 H22.6 L23.8 17.6 C23.8 11.4 21.9 6.2 18 2.2 Z"
        fill="url(#scRocketBodyGrad)"
        stroke="#0F172A"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      {/* Coiffe rouge-orange */}
      <path
        d="M18 2.2 C15.6 4.7 14 7.3 13.2 10 H22.8 C22 7.3 20.4 4.7 18 2.2 Z"
        fill="url(#scRocketNoseGrad)"
      />
      {/* Hublot bleu lumineux */}
      <circle cx="18" cy="14.5" r="2.9" fill="url(#scRocketWindowGrad)" stroke="#0F172A" strokeWidth="0.9" />
      <circle cx="17.1" cy="13.6" r="0.85" fill="#FFFFFF" fillOpacity="0.85" />
      {/* Bande décorative */}
      <rect x="13.4" y="19.6" width="9.2" height="1.5" rx="0.75" fill="#F97316" />
    </g>
  </svg>
);
