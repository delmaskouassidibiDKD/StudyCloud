import React, { useEffect, useState } from 'react';
import { ArrowRight, Flame, Sparkles, Tag, Zap } from 'lucide-react';

export type AdTemplateCategory = 'christmas' | 'flash' | 'classic' | 'promo';
export type AdFormatKey = 'sponsored_product' | 'carousel_banner' | 'featured_shop' | 'flash_deal';

export interface AdTemplateSpec {
  id: string;
  label: string;
  shortLabel: string;
  category: AdTemplateCategory;
  categoryLabel: string;
  description: string;
  recommendedFormats: AdFormatKey[];
  defaultBadge: string;
  defaultCta: string;
  hasCountdown?: boolean;
  isFestive?: boolean;
}

export const AD_TEMPLATE_CATALOG: AdTemplateSpec[] = [
  // === NOËL & FÊTES (inspirés des cartes festives haut de gamme) ===
  {
    id: 'xmas_countdown',
    label: 'Noël — Compte à Rebours Rouge',
    shortLabel: 'Noël Chrono',
    category: 'christmas',
    categoryLabel: 'Noël & Fêtes',
    description: 'Rouge carmin, flocons, boules suspendues et 4 cases compte à rebours.',
    recommendedFormats: ['carousel_banner', 'flash_deal', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'SPÉCIAL NOËL',
    defaultCta: 'Découvrir les offres',
    hasCountdown: true,
    isFestive: true,
  },
  {
    id: 'xmas_emerald',
    label: 'Noël — Sapin & Or Éditorial',
    shortLabel: 'Noël Sapin Or',
    category: 'christmas',
    categoryLabel: 'Noël & Fêtes',
    description: 'Vert sapin profond, typographie champagne doré et cadeaux de fête.',
    recommendedFormats: ['carousel_banner', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'UN CADEAU POUR VOUS',
    defaultCta: 'Découvrir la collection',
    isFestive: true,
  },
  {
    id: 'xmas_midnight',
    label: 'Noël — Nuit Festive & Cadeaux',
    shortLabel: 'Noël Nuit',
    category: 'christmas',
    categoryLabel: 'Noël & Fêtes',
    description: 'Fond nuit étoilée, neige douce, cadeaux festifs et bouton blanc pur.',
    recommendedFormats: ['carousel_banner', 'featured_shop', 'flash_deal', 'sponsored_product'],
    defaultBadge: 'COLLECTION DE FÊTES',
    defaultCta: 'Voir la sélection',
    isFestive: true,
  },

  // === VENTE FLASH (4 modèles haute conversion) ===
  {
    id: 'flash',
    label: 'Flash — Éclair Rouge & Orange',
    shortLabel: 'Flash Éclair',
    category: 'flash',
    categoryLabel: 'Vente Flash',
    description: 'Dégradé rouge feu, chrono en direct, prix barré et badge réduction.',
    recommendedFormats: ['flash_deal', 'carousel_banner', 'sponsored_product'],
    defaultBadge: 'VENTE FLASH',
    defaultCta: 'Profiter du prix flash',
    hasCountdown: true,
  },
  {
    id: 'flash_vip_black',
    label: 'Flash — Black Friday Or & Noir',
    shortLabel: 'Black Or',
    category: 'flash',
    categoryLabel: 'Vente Flash',
    description: 'Noir obsidienne et or vif haute conversion pour offres exclusives.',
    recommendedFormats: ['flash_deal', 'carousel_banner', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'OFFRE VIP FLASH',
    defaultCta: 'Saisir l’offre',
    hasCountdown: true,
  },
  {
    id: 'flash_diagonal',
    label: 'Flash — Split Prix Choc',
    shortLabel: 'Split Choc',
    category: 'flash',
    categoryLabel: 'Vente Flash',
    description: 'Panneau rouge promotionnel à gauche + vitrine produit blanche à droite.',
    recommendedFormats: ['flash_deal', 'carousel_banner'],
    defaultBadge: 'PRIX CHOC',
    defaultCta: 'J’en profite',
    hasCountdown: true,
  },
  {
    id: 'flash_neon_pulse',
    label: 'Flash — Chrono Stock Limité',
    shortLabel: 'Stock Limité',
    category: 'flash',
    categoryLabel: 'Vente Flash',
    description: 'Bordeaux sombre intense, bandeau urgence et chrono à rebours.',
    recommendedFormats: ['flash_deal', 'carousel_banner'],
    defaultBadge: 'STOCK LIMITÉ',
    defaultCta: 'Commander vite',
    hasCountdown: true,
  },

  // === PROMO & LUXE ===
  {
    id: 'minimal_white',
    label: 'Minimaliste Blanc — Studio',
    shortLabel: 'Minimaliste',
    category: 'promo',
    categoryLabel: 'Promo & Luxe',
    description: 'Ivoire épuré, typographie noire raffinée et mise en valeur produit.',
    recommendedFormats: ['carousel_banner', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'SÉLECTION PREMIUM',
    defaultCta: 'Découvrir',
  },
  {
    id: 'promo_ticket',
    label: 'Ticket Coupon — Remise',
    shortLabel: 'Ticket Promo',
    category: 'promo',
    categoryLabel: 'Promo & Luxe',
    description: 'Style bon de réduction détachable avec vignette pourcentage.',
    recommendedFormats: ['carousel_banner', 'flash_deal', 'featured_shop'],
    defaultBadge: 'BON PROMO',
    defaultCta: 'Utiliser l’offre',
  },

  // === CLASSIQUES STUDYMARKET (compatibilité historique incluse) ===
  {
    id: 'orange',
    label: 'Orange StudyMarket',
    shortLabel: 'Orange Pro',
    category: 'classic',
    categoryLabel: 'Classiques',
    description: 'Signature chaleureuse StudyMarket, visibilité immédiate.',
    recommendedFormats: ['carousel_banner', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'SPONSORISÉ',
    defaultCta: 'Découvrir',
  },
  {
    id: 'dark',
    label: 'Sombre Exécutif',
    shortLabel: 'Exécutif',
    category: 'classic',
    categoryLabel: 'Classiques',
    description: 'Ardoise sombre élégante adaptée à tous les catalogues.',
    recommendedFormats: ['carousel_banner', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'SPONSORISÉ',
    defaultCta: 'Découvrir',
  },
  {
    id: 'amber',
    label: 'Ambre Doré',
    shortLabel: 'Ambre Or',
    category: 'classic',
    categoryLabel: 'Classiques',
    description: 'Jaune ambré lumineux à très fort contraste sur fond clair.',
    recommendedFormats: ['carousel_banner', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'À LA UNE',
    defaultCta: 'Voir l’offre',
  },
  {
    id: 'slate',
    label: 'Ardoise Studio',
    shortLabel: 'Studio',
    category: 'classic',
    categoryLabel: 'Classiques',
    description: 'Graphite moderne et épuré pour marques tech et mode.',
    recommendedFormats: ['carousel_banner', 'featured_shop', 'sponsored_product'],
    defaultBadge: 'OFFICIEL',
    defaultCta: 'Explorer',
  },
];

export const VALID_AD_TEMPLATE_IDS = AD_TEMPLATE_CATALOG.map((t) => t.id);

export function getAdTemplateSpec(themeId?: string | null): AdTemplateSpec {
  const found = AD_TEMPLATE_CATALOG.find((t) => t.id === themeId);
  return found || AD_TEMPLATE_CATALOG.find((t) => t.id === 'dark')!;
}

export function getSponsoredProductThemeStyle(themeId?: string | null): {
  cardBorderCls: string;
  badgeCls: string;
  badgePrefix?: string;
  accentPriceCls: string;
} {
  switch (themeId) {
    case 'xmas_countdown':
      return {
        cardBorderCls: 'border-red-300/90 dark:border-red-500/40 ring-1 ring-red-500/15',
        badgeCls: 'bg-gradient-to-r from-[#B91C1C] to-[#991B1B] text-white border border-amber-200/40',
        badgePrefix: '❄',
        accentPriceCls: 'text-[#B91C1C] dark:text-red-400',
      };
    case 'xmas_emerald':
      return {
        cardBorderCls: 'border-emerald-700/45 dark:border-emerald-500/40 ring-1 ring-emerald-700/15',
        badgeCls: 'bg-[#0B3B2E] text-[#F5DFB0] border border-[#D4AF37]/50',
        badgePrefix: '✦',
        accentPriceCls: 'text-[#0E4A3A] dark:text-emerald-400',
      };
    case 'xmas_midnight':
      return {
        cardBorderCls: 'border-slate-700/70 dark:border-amber-400/35 ring-1 ring-amber-400/15',
        badgeCls: 'bg-[#0B0D12] text-[#FDE68A] border border-amber-300/35',
        badgePrefix: '❄',
        accentPriceCls: 'text-orange-600 dark:text-amber-400',
      };
    case 'flash_vip_black':
      return {
        cardBorderCls: 'border-amber-400/70 dark:border-amber-400/45 ring-1 ring-amber-400/20',
        badgeCls: 'bg-zinc-950 text-amber-300 border border-amber-400/50',
        accentPriceCls: 'text-amber-600 dark:text-amber-400',
      };
    case 'flash':
    case 'flash_diagonal':
    case 'flash_neon_pulse':
      return {
        cardBorderCls: 'border-rose-300/90 dark:border-rose-500/40 ring-1 ring-rose-500/15',
        badgeCls: 'bg-gradient-to-r from-orange-600 to-rose-600 text-white border border-white/20',
        accentPriceCls: 'text-rose-600 dark:text-rose-400',
      };
    case 'orange':
      return {
        cardBorderCls: 'border-orange-300/90 dark:border-orange-500/40',
        badgeCls: 'bg-orange-600 text-white border border-orange-300/30',
        accentPriceCls: 'text-orange-600 dark:text-orange-400',
      };
    case 'amber':
      return {
        cardBorderCls: 'border-amber-300/90 dark:border-amber-500/40',
        badgeCls: 'bg-amber-400 text-stone-950 border border-amber-600/20',
        accentPriceCls: 'text-amber-700 dark:text-amber-400',
      };
    default:
      return {
        cardBorderCls: 'border-stone-200/75 dark:border-slate-800',
        badgeCls: 'bg-slate-900/90 dark:bg-slate-800 text-white border border-white/15',
        accentPriceCls: 'text-orange-500',
      };
  }
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
}

function computeCountdownParts(endAt?: string | null): CountdownParts | null {
  if (!endAt) return null;
  const trimmed = String(endAt).trim();
  if (!trimmed) return null;
  const iso = trimmed.length <= 10 ? `${trimmed}T23:59:59Z` : trimmed;
  const targetMs = Date.parse(iso);
  if (!Number.isFinite(targetMs)) return null;
  const diff = targetMs - Date.now();
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds, expired: false };
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function formatFcfa(v?: number | null): string {
  const num = Math.round(Number(v || 0));
  if (num <= 0) return '';
  return `${num.toLocaleString('fr-FR')} FCFA`;
}

export interface AdBannerTemplateCardProps {
  templateId?: string | null;
  adFormat?: AdFormatKey | string;
  badge?: string;
  title: string;
  subtitle?: string;
  cta?: string;
  image?: string;
  discountPct?: number;
  originalPrice?: number;
  promoPrice?: number;
  endAt?: string;
  /** Preview-only or demo countdown when no real endAt is configured yet */
  fallbackCountdown?: { days: number; hours: number; minutes: number; seconds: number };
  size?: 'thumbnail' | 'mini' | 'carousel' | 'preview';
  compactMobile?: boolean;
  onClick?: () => void;
  className?: string;
}

/* ============================================================================
 * DÉCORS SVG SUR-MESURE (légers, vectoriels, zéro ressource externe cassée)
 * ============================================================================ */

const XmasCrimsonArtwork: React.FC<{ isCompact: boolean }> = ({ isCompact }) => (
  <>
    {/* Flocons délicats en bas à gauche */}
    <svg
      aria-hidden="true"
      viewBox="0 0 180 120"
      className={`absolute left-0 bottom-0 pointer-events-none select-none ${
        isCompact ? 'w-20 h-14 opacity-65' : 'w-32 sm:w-40 h-24 opacity-80'
      }`}
    >
      <g fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity="0.72">
        {/* Grand flocon */}
        <g transform="translate(26 92)">
          <line x1="-14" y1="0" x2="14" y2="0" />
          <line x1="0" y1="-14" x2="0" y2="14" />
          <line x1="-10" y1="-10" x2="10" y2="10" />
          <line x1="-10" y1="10" x2="10" y2="-10" />
          <circle cx="0" cy="0" r="3" fill="#FFF7ED" />
        </g>
        {/* Flocon moyen */}
        <g transform="translate(64 102)" stroke="#FDE68A" opacity="0.85">
          <line x1="-10" y1="0" x2="10" y2="0" />
          <line x1="0" y1="-10" x2="0" y2="10" />
          <line x1="-7" y1="-7" x2="7" y2="7" />
          <line x1="-7" y1="7" x2="7" y2="-7" />
        </g>
        {/* Petit flocon haut gauche */}
        <g transform="translate(18 54)" opacity="0.65">
          <line x1="-7" y1="0" x2="7" y2="0" />
          <line x1="0" y1="-7" x2="0" y2="7" />
          <line x1="-5" y1="-5" x2="5" y2="5" />
          <line x1="-5" y1="5" x2="5" y2="-5" />
        </g>
        {/* Flocon doré */}
        <g transform="translate(96 108)" stroke="#FCD34D" opacity="0.65">
          <line x1="-8" y1="0" x2="8" y2="0" />
          <line x1="0" y1="-8" x2="0" y2="8" />
          <line x1="-5.5" y1="-5.5" x2="5.5" y2="5.5" />
          <line x1="-5.5" y1="5.5" x2="5.5" y2="-5.5" />
        </g>
      </g>
      <g fill="#FFFFFF" opacity="0.55">
        <circle cx="48" cy="76" r="1.8" />
        <circle cx="82" cy="88" r="1.4" />
        <circle cx="12" cy="34" r="1.5" />
        <circle cx="38" cy="108" r="2" />
        <circle cx="118" cy="104" r="1.5" fill="#FDE68A" />
      </g>
    </svg>

    {/* Boules de Noël suspendues en haut à droite */}
    <svg
      aria-hidden="true"
      viewBox="0 0 150 130"
      className={`absolute right-0 top-0 pointer-events-none select-none ${
        isCompact ? 'w-16 h-14 opacity-70' : 'w-28 sm:w-36 h-28 opacity-85'
      }`}
    >
      <g fill="none" stroke="#FEE2E2" strokeWidth="1.2" opacity="0.8">
        <line x1="88" y1="0" x2="88" y2="34" />
        <line x1="118" y1="0" x2="118" y2="58" />
        <line x1="138" y1="0" x2="138" y2="26" />
        {/* Petite boule gauche */}
        <circle cx="88" cy="48" r="13" fill="rgba(255,255,255,0.08)" stroke="#FECACA" strokeWidth="1.4" />
        <path d="M82 48h12M88 42v12M84 44l8 8M84 52l8-8" stroke="#FFFFFF" strokeWidth="1" opacity="0.85" />
        {/* Grande boule centrale */}
        <circle cx="118" cy="78" r="19" fill="rgba(255,255,255,0.09)" stroke="#FDE68A" strokeWidth="1.5" />
        <path d="M108 78h20M118 68v20M111 71l14 14M111 85l14-14" stroke="#FFFFFF" strokeWidth="1.1" opacity="0.85" />
        <circle cx="118" cy="78" r="4" fill="#FDE68A" opacity="0.65" />
        {/* Boule droite */}
        <circle cx="138" cy="37" r="10" fill="rgba(255,255,255,0.07)" stroke="#FECACA" strokeWidth="1.2" />
      </g>
      <g fill="#FEF08A" opacity="0.6">
        <circle cx="68" cy="18" r="1.6" />
        <circle cx="102" cy="22" r="1.4" />
        <circle cx="76" cy="72" r="1.3" />
      </g>
    </svg>
  </>
);

const XmasEmeraldArtwork: React.FC<{ isCompact: boolean }> = ({ isCompact }) => (
  <>
    {/* Lumières bokeh dorées subtiles */}
    <svg
      aria-hidden="true"
      viewBox="0 0 220 140"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
      preserveAspectRatio="xMaxYMid slice"
    >
      <defs>
        <radialGradient id="xmasGoldGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FDE68A" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="175" cy="26" r="24" fill="url(#xmasGoldGlow)" />
      <circle cx="198" cy="52" r="16" fill="url(#xmasGoldGlow)" />
      <circle cx="148" cy="36" r="14" fill="url(#xmasGoldGlow)" />
      <circle cx="185" cy="96" r="22" fill="url(#xmasGoldGlow)" />
      <circle cx="164" cy="22" r="2.2" fill="#FEF3C7" opacity="0.75" />
      <circle cx="194" cy="34" r="2.6" fill="#FDE68A" opacity="0.8" />
      <circle cx="142" cy="52" r="1.8" fill="#FEF3C7" opacity="0.65" />
      <circle cx="206" cy="74" r="2" fill="#FDE68A" opacity="0.7" />
      {/* Branches de sapin stylisées en arrière-plan droit */}
      {!isCompact && (
        <g stroke="#1D634E" strokeWidth="2.5" strokeLinecap="round" opacity="0.55">
          <path d="M135 140 L165 76 L195 140" fill="#0B3B2E" stroke="#25705A" strokeWidth="1.2" />
          <path d="M150 96 L180 42 L212 96" fill="#0A3328" stroke="#25705A" strokeWidth="1.2" />
        </g>
      )}
      {/* Fine neige douce au sol */}
      <path d="M0 132 Q60 124 120 131 T220 128 L220 140 L0 140 Z" fill="#F8FAFC" opacity="0.16" />
    </svg>
  </>
);

const XmasGiftBoxIllustration: React.FC<{ variant: 'emerald' | 'midnight'; className?: string }> = ({
  variant,
  className = 'w-14 h-14',
}) => (
  <svg aria-hidden="true" viewBox="0 0 80 80" className={className}>
    {variant === 'emerald' ? (
      <>
        {/* Boîte crème & ruban or */}
        <rect x="10" y="30" width="38" height="38" rx="4" fill="#F6EBDC" stroke="#D4AF37" strokeWidth="1.4" />
        <rect x="7" y="24" width="44" height="10" rx="3" fill="#FFF8EE" stroke="#D4AF37" strokeWidth="1.4" />
        <rect x="26" y="24" width="6" height="44" fill="#C99738" />
        <path d="M29 24 C21 12 12 18 22 24 C17 15 26 11 29 24 C32 11 41 15 36 24 C46 18 37 12 29 24 Z" fill="#E3B95B" />
        {/* Petite boîte vert sapin devant */}
        <rect x="42" y="42" width="28" height="26" rx="4" fill="#0F4C3A" stroke="#D4AF37" strokeWidth="1.3" />
        <rect x="39" y="38" width="34" height="7" rx="2.5" fill="#15614B" stroke="#D4AF37" strokeWidth="1.3" />
        <rect x="53.5" y="38" width="5" height="30" fill="#E3B95B" />
        {/* Boule rouge décorative */}
        <circle cx="38" cy="63" r="6.5" fill="#B91C1C" stroke="#FCA5A5" strokeWidth="0.8" />
        <circle cx="36" cy="61" r="1.8" fill="#FEE2E2" opacity="0.65" />
      </>
    ) : (
      <>
        {/* Sac / Cadeau rouge festif + boîte verte + étoile dorée */}
        <rect x="12" y="28" width="34" height="38" rx="6" fill="#C81E1E" stroke="#FCA5A5" strokeWidth="1.2" />
        <rect x="9" y="22" width="40" height="9" rx="3" fill="#DC2626" />
        <rect x="26" y="22" width="6" height="44" fill="#FBBF24" />
        <path d="M29 22 C20 11 13 17 23 22 C18 14 26 10 29 22 C32 10 40 14 35 22 C45 17 38 11 29 22 Z" fill="#FDE047" />
        {/* Cadeau vert à droite */}
        <rect x="42" y="40" width="26" height="26" rx="4" fill="#15803D" stroke="#86EFAC" strokeWidth="1" />
        <rect x="52.5" y="40" width="5" height="26" fill="#FACC15" />
        <rect x="42" y="50" width="26" height="4.5" fill="#FACC15" />
        {/* Étoile dorée */}
        <polygon
          points="38,50 40.3,55.2 46,55.7 41.6,59.4 43,65 38,62 33,65 34.4,59.4 30,55.7 35.7,55.2"
          fill="#FACC15"
        />
      </>
    )}
  </svg>
);

const XmasMidnightSnow: React.FC = () => (
  <svg aria-hidden="true" viewBox="0 0 240 120" className="absolute inset-0 w-full h-full pointer-events-none select-none">
    <g fill="#FFFFFF" opacity="0.45">
      <circle cx="18" cy="18" r="1.4" />
      <circle cx="46" cy="96" r="1.6" />
      <circle cx="94" cy="24" r="1.2" />
      <circle cx="132" cy="14" r="1.8" />
      <circle cx="164" cy="88" r="1.4" />
      <circle cx="204" cy="28" r="1.5" />
      <circle cx="224" cy="76" r="1.8" />
      <circle cx="72" cy="64" r="1.1" />
    </g>
    <g fill="#FDE68A" opacity="0.5">
      <circle cx="116" cy="102" r="1.4" />
      <circle cx="188" cy="18" r="1.6" />
      <circle cx="34" cy="54" r="1.3" />
    </g>
  </svg>
);

/* ============================================================================
 * COMPOSANT PRINCIPAL — RENDU 100 % UNIFIÉ (PREVIEW, MINIATURE, CARROUSEL, MINI)
 * ============================================================================ */

export const AdBannerTemplateCard: React.FC<AdBannerTemplateCardProps> = ({
  templateId,
  adFormat,
  badge,
  title,
  subtitle,
  cta,
  image,
  discountPct = 0,
  originalPrice = 0,
  promoPrice = 0,
  endAt,
  fallbackCountdown,
  size = 'carousel',
  compactMobile = false,
  onClick,
  className = '',
}) => {
  const spec = getAdTemplateSpec(templateId);
  const effectiveTheme = spec.id;
  const isThumb = size === 'thumbnail';
  const isMini = size === 'mini';
  const isPreview = size === 'preview';
  const isFlashFormat = adFormat === 'flash_deal';
  const wantsCountdown = Boolean(spec.hasCountdown || isFlashFormat);

  const [nowTick, setNowTick] = useState(0);
  useEffect(() => {
    if (!wantsCountdown || isThumb) return;
    if (!endAt && !fallbackCountdown) return;
    const timer = window.setInterval(() => setNowTick((t) => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, [wantsCountdown, isThumb, endAt, fallbackCountdown]);

  // Calcul du chrono temps réel (ou démo fluide dans l’aperçu vendeur)
  const countdown: CountdownParts | null = (() => {
    if (!wantsCountdown) return null;
    const real = computeCountdownParts(endAt);
    if (real) return real;
    const base = fallbackCountdown || { days: 0, hours: 11, minutes: 59, seconds: 54 };
    const totalBase = base.days * 86400 + base.hours * 3600 + base.minutes * 60 + base.seconds;
    const remaining = Math.max(0, totalBase - nowTick);
    return {
      days: Math.floor(remaining / 86400),
      hours: Math.floor((remaining % 86400) / 3600),
      minutes: Math.floor((remaining % 3600) / 60),
      seconds: remaining % 60,
      expired: false,
    };
  })();

  const displayBadge = (badge || '').trim() || spec.defaultBadge;
  const displayCta = (cta || '').trim() || spec.defaultCta;
  const displayTitle = (title || '').trim() || 'Votre offre StudyMarket';
  const displaySubtitle = (subtitle || '').trim();
  const hasDiscount = Number(discountPct || 0) > 0;
  const hasPricePair = Number(promoPrice || 0) > 0;

  // Hauteur responsive généreuse pour laisser le produit respirer en grand
  const containerHeightCls = isThumb
    ? 'h-[112px]'
    : isMini
    ? 'h-[82px] sm:h-[94px] md:h-[100px]'
    : isPreview
    ? compactMobile
      ? 'min-h-[152px]'
      : 'min-h-[172px]'
    : 'h-[130px] sm:h-[152px] lg:h-[168px]';

  // Rendu des 4 tuiles de compte à rebours (façon image 1 & vente flash haute conversion)
  const renderCountdownTiles = (style: 'white' | 'gold' | 'dark' | 'rose') => {
    if (!countdown) return null;
    const tiles = [
      { v: pad2(countdown.days), u: 'J' },
      { v: pad2(countdown.hours), u: 'H' },
      { v: pad2(countdown.minutes), u: 'M' },
      { v: pad2(countdown.seconds), u: 'S' },
    ];
    const boxCls =
      style === 'white'
        ? 'bg-white text-[#991B1B] shadow-sm border border-white/80'
        : style === 'gold'
        ? 'bg-amber-400/15 text-amber-300 border border-amber-400/45'
        : style === 'rose'
        ? 'bg-white/95 text-rose-950 border border-rose-200/80 shadow-xs'
        : 'bg-black/35 text-white border border-white/20';
    const sepCls = style === 'gold' ? 'text-amber-300/80' : 'text-white/85';

    return (
      <div className="inline-flex items-center gap-0.5 sm:gap-1 shrink-0" aria-label="Compte à rebours">
        {tiles.map((t, i) => (
          <React.Fragment key={t.u}>
            <div
              className={`rounded-md flex flex-col items-center justify-center font-black tabular-nums leading-none ${boxCls} ${
                isThumb
                  ? 'w-5 h-5 text-[8.5px]'
                  : isMini
                  ? 'w-5 h-5 sm:w-6 sm:h-6 text-[9px] sm:text-[10px]'
                  : 'w-7 h-7 sm:w-8 sm:h-8 text-[11px] sm:text-[12.5px]'
              }`}
            >
              <span>{t.v}</span>
              {!isThumb && !isMini && (
                <span className="text-[6.5px] font-bold opacity-60 tracking-tight mt-0.5">{t.u}</span>
              )}
            </div>
            {i < tiles.length - 1 && (
              <span className={`font-black leading-none ${sepCls} ${isThumb || isMini ? 'text-[8px]' : 'text-[10px]'}`}>
                :
              </span>
            )}
          </React.Fragment>
        ))}
      </div>
    );
  };

  // Rendu bloc prix barré + prix flash
  const renderPriceStrip = (darkSurface: boolean) => {
    if (!hasPricePair || isThumb) return null;
    return (
      <div className="inline-flex items-baseline gap-1.5 flex-wrap">
        <span
          className={`font-black tabular-nums ${
            isMini ? 'text-[10.5px]' : 'text-xs sm:text-sm'
          } ${darkSurface ? 'text-[#FDE047]' : 'text-[#C81E1E]'}`}
        >
          {formatFcfa(promoPrice)}
        </span>
        {Number(originalPrice || 0) > Number(promoPrice || 0) && (
          <span
            className={`line-through tabular-nums ${
              isMini ? 'text-[8.5px]' : 'text-[10px] sm:text-[11px]'
            } ${darkSurface ? 'text-white/60' : 'text-stone-400'}`}
          >
            {formatFcfa(originalPrice)}
          </span>
        )}
      </div>
    );
  };

  // Visuel produit GRAND FORMAT fondu sans bordure dans la moitié droite de la carte
  const renderBlendedProductBackdrop = (
    fadeColorHex: string,
    options?: {
      multiplyOnLight?: boolean;
      widthCls?: string;
      tintOpacity?: number;
    }
  ) => {
    if (!image) return null;
    const multiplyOnLight = Boolean(options?.multiplyOnLight);
    const widthCls =
      options?.widthCls ||
      (isThumb
        ? 'w-[50%]'
        : isMini
        ? 'w-[46%] sm:w-[48%]'
        : compactMobile
        ? 'w-[52%]'
        : 'w-[52%] sm:w-[54%]');

    const featherMask =
      'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.28) 14%, rgba(0,0,0,0.85) 34%, black 56%)';

    return (
      <div
        aria-hidden="true"
        className={`absolute inset-y-0 right-0 ${widthCls} pointer-events-none select-none overflow-hidden z-[5]`}
        style={{
          maskImage: featherMask,
          WebkitMaskImage: featherMask,
        }}
      >
        <img
          src={image}
          alt={displayTitle}
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover object-center scale-[1.06] group-hover:scale-110 transition-transform duration-500 ${
            multiplyOnLight ? 'mix-blend-multiply contrast-[1.06]' : ''
          }`}
        />
        {/* Fondu doux de couleur du thème pour fusionner parfaitement le produit dans la carte */}
        <div
          className="absolute inset-0"
          style={{
            background: multiplyOnLight
              ? `linear-gradient(90deg, ${fadeColorHex} 0%, ${fadeColorHex}88 18%, transparent 48%)`
              : `linear-gradient(90deg, ${fadeColorHex} 0%, ${fadeColorHex}CC 16%, ${fadeColorHex}2E 44%, transparent 72%), linear-gradient(180deg, ${fadeColorHex}22 0%, transparent 26%, transparent 76%, ${fadeColorHex}38 100%)`,
          }}
        />
      </div>
    );
  };

  // Largeur de la zone texte pour protéger la lisibilité devant le grand produit fondu
  const textZoneWidthCls = image
    ? isThumb
      ? 'max-w-[66%]'
      : isMini
      ? 'max-w-[66%] sm:max-w-[64%]'
      : compactMobile
      ? 'max-w-[66%]'
      : 'max-w-[62%] sm:max-w-[60%]'
    : 'w-full';

  /* ==========================================================================
   * 1. NOËL — COMPTE À REBOURS ROUGE (xmas_countdown) — Fidèle image 1
   * ========================================================================== */
  if (effectiveTheme === 'xmas_countdown') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-red-400/40 bg-gradient-to-r from-[#B9121B] via-[#C8161D] to-[#990F16] text-white shadow-[0_8px_22px_-10px_rgba(153,15,22,0.45)] transition-all ${className}`}
      >
        {renderBlendedProductBackdrop('#B9121B')}
        <div className="absolute inset-0 z-[8] pointer-events-none">
          <XmasCrimsonArtwork isCompact={isThumb || isMini} />
        </div>
        <div
          className={`relative z-20 h-full flex items-center justify-between gap-2 ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className={`min-w-0 flex-1 flex flex-col justify-between h-full ${textZoneWidthCls}`}>
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 rounded-full bg-white/15 border border-white/25 text-[#FEF3C7] font-extrabold uppercase tracking-wider backdrop-blur-[2px] ${
                    isThumb ? 'px-1.5 py-[1px] text-[7px]' : 'px-2 py-0.5 text-[8.5px] sm:text-[9px]'
                  }`}
                >
                  <Sparkles className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate max-w-[140px]">
                    {hasDiscount ? `${displayBadge} -${discountPct}%` : displayBadge}
                  </span>
                </span>
              </div>
              <h3
                className={`font-serif font-bold tracking-tight leading-tight text-white line-clamp-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] ${
                  isThumb
                    ? 'text-[11px]'
                    : isMini
                    ? 'text-xs sm:text-[13.5px]'
                    : 'text-sm sm:text-base lg:text-[17px]'
                }`}
              >
                {displayTitle}
              </h3>
              {displaySubtitle && !isThumb && (
                <p
                  className={`text-red-100/95 line-clamp-1 drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)] ${
                    isMini ? 'text-[9px] hidden sm:block' : 'text-[10.5px] sm:text-[11.5px]'
                  }`}
                >
                  {displaySubtitle}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap pt-1">
              {renderCountdownTiles('white')}
              {!isThumb && !isMini && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FEF3C7] text-[#991B1B] text-[10px] sm:text-[11px] font-black whitespace-nowrap shadow-sm">
                  <span>{displayCta}</span>
                  <ArrowRight className="w-3 h-3" />
                </span>
              )}
              {renderPriceStrip(true)}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 2. NOËL — SAPIN & OR ÉDITORIAL (xmas_emerald) — Fidèle image 3
   * ========================================================================== */
  if (effectiveTheme === 'xmas_emerald') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-[#D4AF37]/35 bg-gradient-to-r from-[#07261E] via-[#0B392D] to-[#114A3B] text-white shadow-[0_8px_24px_-10px_rgba(7,38,30,0.55)] transition-all ${className}`}
      >
        {renderBlendedProductBackdrop('#0B392D')}
        <div className="absolute inset-0 z-[8] pointer-events-none">
          <XmasEmeraldArtwork isCompact={isThumb || isMini} />
        </div>
        <div
          className={`relative z-20 h-full flex items-center justify-between gap-2.5 ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className={`min-w-0 flex-1 flex flex-col justify-between h-full ${textZoneWidthCls}`}>
            <div className="space-y-0.5">
              <div
                className={`font-bold uppercase tracking-[0.14em] text-[#E6C783] truncate ${
                  isThumb ? 'text-[6.5px]' : 'text-[8px] sm:text-[9px]'
                }`}
              >
                {hasDiscount ? `${displayBadge} · -${discountPct}%` : displayBadge}
              </div>
              <h3
                className={`font-serif font-bold leading-[1.15] text-[#FBF3E0] line-clamp-2 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] ${
                  isThumb
                    ? 'text-[11px]'
                    : isMini
                    ? 'text-xs sm:text-[13.5px]'
                    : 'text-sm sm:text-base lg:text-[17px]'
                }`}
              >
                {displayTitle}
              </h3>
              {displaySubtitle && !isThumb && (
                <p
                  className={`text-emerald-100/85 line-clamp-1 ${
                    isMini ? 'hidden sm:block text-[9px]' : 'text-[10.5px] sm:text-[11px]'
                  }`}
                >
                  {displaySubtitle}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <span
                className={`inline-flex items-center gap-1 rounded-full bg-[#B83B2E] hover:bg-[#A13024] text-white font-bold uppercase tracking-wider whitespace-nowrap shadow-sm ${
                  isThumb
                    ? 'px-2 py-0.5 text-[7px]'
                    : isMini
                    ? 'px-2 py-0.5 text-[8.5px]'
                    : 'px-3 py-1 text-[9.5px] sm:text-[10.5px]'
                }`}
              >
                <span>{displayCta}</span>
                <ArrowRight className="w-2.5 h-2.5" />
              </span>
              {renderPriceStrip(true)}
            </div>
          </div>

          {!image && (
            <div className="relative z-10 shrink-0 flex items-center">
              <XmasGiftBoxIllustration
                variant="emerald"
                className={
                  isThumb ? 'w-14 h-14' : isMini ? 'w-14 h-14 sm:w-16 sm:h-16' : 'w-20 h-20 sm:w-24 sm:h-24'
                }
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 3. NOËL — NUIT FESTIVE & CADEAUX (xmas_midnight) — Fidèle image 2
   * ========================================================================== */
  if (effectiveTheme === 'xmas_midnight') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-white/15 bg-gradient-to-r from-[#090B10] via-[#131720] to-[#0B0E14] text-white shadow-[0_8px_24px_-10px_rgba(0,0,0,0.65)] transition-all ${className}`}
      >
        {renderBlendedProductBackdrop('#0D1018')}
        <div className="absolute inset-0 z-[8] pointer-events-none">
          <XmasMidnightSnow />
        </div>
        {/* Subtil accent carmin latéral gauche */}
        <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-gradient-to-b from-[#DC2626] via-[#FACC15] to-[#15803D] pointer-events-none z-20" />

        <div
          className={`relative z-20 h-full flex items-center justify-between gap-2.5 ${
            isThumb ? 'pl-3 pr-2.5 py-2' : isMini ? 'pl-3.5 pr-3 py-2' : 'pl-4 sm:pl-5 pr-3.5 sm:pr-5 py-3'
          }`}
        >
          <div className={`min-w-0 flex-1 flex flex-col justify-between h-full ${textZoneWidthCls}`}>
            <div className="space-y-0.5">
              <div
                className={`font-serif italic text-[#FCD34D] truncate ${
                  isThumb ? 'text-[8px]' : 'text-[10px] sm:text-[11px]'
                }`}
              >
                {hasDiscount ? `${displayBadge} · -${discountPct}%` : displayBadge}
              </div>
              <h3
                className={`font-black leading-tight text-white line-clamp-2 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] ${
                  isThumb
                    ? 'text-[11px]'
                    : isMini
                    ? 'text-xs sm:text-[13px]'
                    : 'text-sm sm:text-base lg:text-[16px]'
                }`}
              >
                {displayTitle}
              </h3>
              {displaySubtitle && !isThumb && (
                <p
                  className={`text-slate-300 line-clamp-1 ${
                    isMini ? 'hidden sm:block text-[9px]' : 'text-[10.5px] sm:text-[11px]'
                  }`}
                >
                  {displaySubtitle}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 pt-1 flex-wrap">
              <span
                className={`inline-flex items-center gap-1 rounded-full bg-white text-slate-950 font-black whitespace-nowrap shadow-sm ${
                  isThumb
                    ? 'px-2 py-0.5 text-[7px]'
                    : isMini
                    ? 'px-2 py-0.5 text-[8.5px]'
                    : 'px-3 py-1 text-[10px] sm:text-[11px]'
                }`}
              >
                <span>{displayCta}</span>
                <ArrowRight className="w-2.5 h-2.5" />
              </span>
              {renderPriceStrip(true)}
            </div>
          </div>

          {!image && (
            <div className="relative z-10 shrink-0">
              <XmasGiftBoxIllustration
                variant="midnight"
                className={isThumb ? 'w-14 h-14' : isMini ? 'w-14 h-14 sm:w-16 sm:h-16' : 'w-20 h-20 sm:w-24 sm:h-24'}
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 4. FLASH — BLACK FRIDAY OR & NOIR (flash_vip_black)
   * ========================================================================== */
  if (effectiveTheme === 'flash_vip_black') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-amber-400/45 bg-gradient-to-r from-[#09090B] via-[#18181B] to-[#0F0F12] text-white shadow-[0_10px_26px_-10px_rgba(0,0,0,0.65)] transition-all ${className}`}
      >
        {renderBlendedProductBackdrop('#111114')}
        <div
          aria-hidden="true"
          className="absolute -right-8 -top-10 w-36 h-36 rounded-full border border-amber-400/20 pointer-events-none z-[8]"
        />
        <div
          className={`relative z-20 h-full flex items-center justify-between gap-2.5 ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className={`min-w-0 flex-1 flex flex-col justify-between h-full ${textZoneWidthCls}`}>
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 rounded bg-amber-400 text-zinc-950 font-black uppercase tracking-wider ${
                    isThumb ? 'px-1.5 py-[1px] text-[7px]' : 'px-2 py-0.5 text-[8.5px] sm:text-[9.5px]'
                  }`}
                >
                  <Zap className="w-2.5 h-2.5 fill-current shrink-0" />
                  <span className="truncate">{hasDiscount ? `-${discountPct}% · ${displayBadge}` : displayBadge}</span>
                </span>
              </div>
              <h3
                className={`font-black leading-tight text-white line-clamp-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] ${
                  isThumb ? 'text-[11px]' : isMini ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-base'
                }`}
              >
                {displayTitle}
              </h3>
              {displaySubtitle && !isThumb && !isMini && (
                <p className="text-[10.5px] text-zinc-300 line-clamp-1">{displaySubtitle}</p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap pt-1">
              {renderCountdownTiles('gold')}
              {renderPriceStrip(true)}
              {!isThumb && !isMini && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-zinc-950 text-[10px] sm:text-[11px] font-black whitespace-nowrap">
                  <span>{displayCta}</span>
                  <ArrowRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 5. FLASH — SPLIT PRIX CHOC (flash_diagonal)
   * ========================================================================== */
  if (effectiveTheme === 'flash_diagonal') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-red-200 dark:border-red-500/35 bg-[#FFFFFF] text-stone-950 shadow-[0_8px_22px_-10px_rgba(185,28,28,0.28)] transition-all ${className}`}
      >
        {/* Grand visuel produit plein cadre fondu sur toute la moitié droite blanche */}
        {image ? (
          <div className="absolute inset-y-0 right-0 w-[46%] sm:w-[48%] bg-white overflow-hidden pointer-events-none select-none z-[5]">
            <img
              src={image}
              alt={displayTitle}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center scale-[1.04] mix-blend-multiply contrast-[1.05] group-hover:scale-110 transition-transform duration-500"
            />
          </div>
        ) : (
          <div className="absolute inset-y-0 right-0 w-[38%] flex flex-col items-center justify-center text-center px-2 z-[5] pointer-events-none">
            <div className={`font-black text-[#DC2626] leading-none ${isThumb ? 'text-base' : 'text-xl sm:text-2xl'}`}>
              {hasDiscount ? `-${discountPct}%` : 'FLASH'}
            </div>
            {!isThumb && (
              <div className="text-[9px] font-extrabold text-stone-600 uppercase mt-0.5">{displayCta}</div>
            )}
          </div>
        )}

        {/* Panneau gauche diagonal rouge/orange par-dessus le bord gauche de la photo */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[66%] sm:w-[64%] bg-gradient-to-br from-[#B91C1C] via-[#DC2626] to-[#EA580C] pointer-events-none z-10 shadow-lg"
          style={{ clipPath: 'polygon(0 0, 100% 0, 86% 100%, 0 100%)' }}
        />

        <div
          className={`relative z-20 h-full flex items-center justify-between gap-2 ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className="min-w-0 w-[60%] sm:w-[58%] flex flex-col justify-between h-full text-white">
            <div className="space-y-0.5">
              <span
                className={`inline-flex items-center gap-1 rounded bg-[#FDE047] text-stone-950 font-black uppercase tracking-wider ${
                  isThumb ? 'px-1.5 py-[1px] text-[7px]' : 'px-2 py-0.5 text-[8.5px] sm:text-[9px]'
                }`}
              >
                <Flame className="w-2.5 h-2.5 fill-current shrink-0" />
                <span className="truncate">{hasDiscount ? `FLASH -${discountPct}%` : displayBadge}</span>
              </span>
              <h3
                className={`font-black leading-tight text-white line-clamp-1 ${
                  isThumb ? 'text-[10.5px]' : isMini ? 'text-xs' : 'text-sm sm:text-[15px]'
                }`}
              >
                {displayTitle}
              </h3>
              {!isThumb && renderPriceStrip(true)}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              {renderCountdownTiles('white')}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 6. FLASH — CHRONO STOCK LIMITÉ (flash_neon_pulse)
   * ========================================================================== */
  if (effectiveTheme === 'flash_neon_pulse') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-rose-500/45 bg-gradient-to-r from-[#1A0810] via-[#4C0519] to-[#881337] text-white shadow-[0_8px_24px_-10px_rgba(136,19,55,0.55)] transition-all ${className}`}
      >
        {renderBlendedProductBackdrop('#4C0519')}
        <div
          className={`relative z-20 h-full flex items-center justify-between gap-2.5 ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className={`min-w-0 flex-1 flex flex-col justify-between h-full ${textZoneWidthCls}`}>
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 rounded-full bg-rose-500 text-white font-black uppercase tracking-wider ${
                    isThumb ? 'px-1.5 py-[1px] text-[7px]' : 'px-2 py-0.5 text-[8.5px] sm:text-[9px]'
                  }`}
                >
                  <Flame className="w-2.5 h-2.5 fill-current shrink-0" />
                  <span className="truncate">{hasDiscount ? `${displayBadge} -${discountPct}%` : displayBadge}</span>
                </span>
                {!isThumb && !isMini && (
                  <span className="text-[9px] font-bold uppercase tracking-wider text-rose-200/95">
                    Offre à durée limitée
                  </span>
                )}
              </div>
              <h3
                className={`font-black leading-tight text-white line-clamp-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] ${
                  isThumb ? 'text-[11px]' : isMini ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-base'
                }`}
              >
                {displayTitle}
              </h3>
              {displaySubtitle && !isThumb && !isMini && (
                <p className="text-[10.5px] text-rose-100/85 line-clamp-1">{displaySubtitle}</p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap pt-1">
              {renderCountdownTiles('rose')}
              {renderPriceStrip(true)}
              {!isThumb && !isMini && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-rose-950 text-[10px] sm:text-[11px] font-black whitespace-nowrap">
                  <span>{displayCta}</span>
                  <ArrowRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 7. MINIMALISTE BLANC — STUDIO (minimal_white)
   * ========================================================================== */
  if (effectiveTheme === 'minimal_white') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-stone-200/95 bg-[#FAF8F5] text-stone-950 shadow-[0_6px_18px_-10px_rgba(28,25,23,0.16)] hover:border-stone-300 transition-all ${className}`}
      >
        {renderBlendedProductBackdrop('#FAF8F5', { multiplyOnLight: true })}
        <div
          className={`relative z-20 h-full flex items-center justify-between gap-2.5 ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className={`min-w-0 flex-1 flex flex-col justify-between h-full ${textZoneWidthCls}`}>
            <div className="space-y-0.5">
              <span
                className={`inline-flex items-center gap-1 rounded bg-orange-600/12 text-orange-700 font-extrabold uppercase tracking-wider ${
                  isThumb ? 'px-1.5 py-[1px] text-[7px]' : 'px-2 py-0.5 text-[8.5px] sm:text-[9px]'
                }`}
              >
                <span className="truncate">{hasDiscount ? `${displayBadge} -${discountPct}%` : displayBadge}</span>
              </span>
              <h3
                className={`font-black leading-tight text-stone-950 line-clamp-2 ${
                  isThumb ? 'text-[11px]' : isMini ? 'text-xs sm:text-[13.5px]' : 'text-sm sm:text-base'
                }`}
              >
                {displayTitle}
              </h3>
              {displaySubtitle && !isThumb && (
                <p
                  className={`text-stone-600 line-clamp-1 ${
                    isMini ? 'hidden sm:block text-[9px]' : 'text-[10.5px] sm:text-[11px]'
                  }`}
                >
                  {displaySubtitle}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <span
                className={`inline-flex items-center gap-1 rounded-lg bg-stone-950 text-white font-bold whitespace-nowrap ${
                  isThumb
                    ? 'px-2 py-0.5 text-[7px]'
                    : isMini
                    ? 'px-2 py-0.5 text-[8.5px]'
                    : 'px-3 py-1 text-[10px] sm:text-[11px]'
                }`}
              >
                <span>{displayCta}</span>
                <ArrowRight className="w-3 h-3" />
              </span>
              {renderPriceStrip(false)}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 8. TICKET COUPON — REMISE (promo_ticket)
   * ========================================================================== */
  if (effectiveTheme === 'promo_ticket') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-orange-200 bg-[#FFFBF5] text-stone-950 shadow-[0_8px_20px_-10px_rgba(234,88,12,0.22)] transition-all flex ${className}`}
      >
        {/* Souche gauche façon coupon détachable */}
        <div
          className={`relative z-20 shrink-0 bg-gradient-to-b from-[#EA580C] to-[#C2410C] text-white flex flex-col items-center justify-center text-center border-r-2 border-dashed border-white/60 ${
            isThumb ? 'w-[30%] px-1.5' : isMini ? 'w-[26%] sm:w-[22%] px-2' : 'w-[26%] sm:w-[23%] px-2.5'
          }`}
        >
          {/* Encoches circulaires haut & bas du ticket */}
          <span className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-white/95 pointer-events-none" />
          <span className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-white/95 pointer-events-none" />
          <Tag className={`${isThumb ? 'w-3 h-3 mb-0.5' : 'w-4 h-4 mb-1'} text-amber-200`} />
          <div className={`font-black leading-none tabular-nums ${isThumb ? 'text-xs' : isMini ? 'text-sm sm:text-base' : 'text-lg sm:text-xl'}`}>
            {hasDiscount ? `-${discountPct}%` : 'PROMO'}
          </div>
          <div className={`uppercase tracking-wider text-orange-100 font-bold mt-0.5 truncate max-w-full ${isThumb ? 'text-[6.5px]' : 'text-[8px]'}`}>
            {displayBadge}
          </div>
        </div>

        {/* Corps droit du ticket avec grand produit fondu sur la droite */}
        <div
          className={`relative flex-1 min-w-0 flex items-center justify-between gap-2 overflow-hidden ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-4 py-3'
          }`}
        >
          {renderBlendedProductBackdrop('#FFFBF5', {
            multiplyOnLight: true,
            widthCls: isThumb ? 'w-[44%]' : 'w-[46%] sm:w-[48%]',
          })}
          <div
            className={`relative z-20 min-w-0 flex-1 flex flex-col justify-between h-full ${
              image ? 'max-w-[65%] sm:max-w-[62%]' : 'w-full'
            }`}
          >
            <div className="space-y-0.5">
              <h3
                className={`font-black leading-tight text-stone-950 line-clamp-2 ${
                  isThumb ? 'text-[10.5px]' : isMini ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-[15px]'
                }`}
              >
                {displayTitle}
              </h3>
              {displaySubtitle && !isThumb && (
                <p className={`text-stone-600 line-clamp-1 ${isMini ? 'hidden sm:block text-[9px]' : 'text-[10.5px]'}`}>
                  {displaySubtitle}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 pt-1 flex-wrap">
              <span
                className={`inline-flex items-center gap-1 rounded-lg bg-[#EA580C] text-white font-extrabold whitespace-nowrap ${
                  isThumb ? 'px-1.5 py-0.5 text-[7px]' : 'px-2.5 py-1 text-[9.5px] sm:text-[10.5px]'
                }`}
              >
                <span>{displayCta}</span>
                <ArrowRight className="w-2.5 h-2.5" />
              </span>
              {renderPriceStrip(false)}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==========================================================================
   * 9. CLASSIQUES & FLASH STANDARD (flash, orange, amber, slate, dark)
   * ========================================================================== */
  const isAmber = effectiveTheme === 'amber';
  const isFlashStandard = effectiveTheme === 'flash';
  const fadeHex =
    effectiveTheme === 'flash'
      ? '#991B1B'
      : effectiveTheme === 'orange'
      ? '#7C2D12'
      : effectiveTheme === 'amber'
      ? '#FBBF24'
      : effectiveTheme === 'slate'
      ? '#27272A'
      : '#1E293B';

  const bgCls =
    effectiveTheme === 'flash'
      ? 'bg-gradient-to-r from-[#250A0A] via-[#991B1B] to-[#EA580C] border-orange-400/50 text-white'
      : effectiveTheme === 'orange'
      ? 'bg-gradient-to-r from-[#2A140B] via-[#7C2D12] to-[#C2410C] border-orange-400/55 text-white'
      : effectiveTheme === 'amber'
      ? 'bg-gradient-to-r from-[#FDE68A] via-[#FBBF24] to-[#F59E0B] border-amber-300 text-stone-950'
      : effectiveTheme === 'slate'
      ? 'bg-gradient-to-r from-[#18181B] via-[#27272A] to-[#3F3F46] border-zinc-600/60 text-white'
      : 'bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A] border-slate-700/80 text-white';

  return (
    <div
      onClick={onClick}
      className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border shadow-[0_8px_22px_-10px_rgba(15,23,42,0.28)] transition-all ${bgCls} ${className}`}
    >
      {renderBlendedProductBackdrop(fadeHex, { multiplyOnLight: isAmber })}
      <div
        className={`relative z-20 h-full flex items-center justify-between gap-2.5 ${
          isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
        }`}
      >
        <div className={`min-w-0 flex-1 flex flex-col justify-between h-full ${textZoneWidthCls}`}>
          <div className="space-y-0.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full font-black uppercase tracking-wider ${
                isThumb ? 'px-1.5 py-[1px] text-[7px]' : 'px-2 py-0.5 text-[8.5px] sm:text-[9.5px]'
              } ${isAmber ? 'bg-stone-950 text-amber-300' : 'bg-[#FDE047] text-stone-950'}`}
            >
              <Zap className="w-2.5 h-2.5 fill-current shrink-0" />
              <span className="truncate">
                {hasDiscount ? `${displayBadge} -${discountPct}%` : displayBadge}
              </span>
            </span>

            <h3
              className={`font-black leading-tight line-clamp-2 ${
                isThumb
                  ? 'text-[11px]'
                  : isMini
                  ? 'text-xs sm:text-[13px]'
                  : 'text-sm sm:text-[15px]'
              } ${isAmber ? 'text-stone-950' : 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]'}`}
            >
              {displayTitle}
            </h3>

            {displaySubtitle && !isThumb && (
              <p
                className={`line-clamp-1 ${
                  isMini ? 'hidden sm:block text-[9.5px]' : 'text-[10.5px] sm:text-[11px]'
                } ${isAmber ? 'text-stone-800/90' : 'text-white/85'}`}
              >
                {displaySubtitle}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-1">
            {isFlashStandard && renderCountdownTiles('white')}
            {renderPriceStrip(!isAmber)}
            {(!isThumb || !isFlashStandard) && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg font-extrabold whitespace-nowrap shadow-xs ${
                  isThumb
                    ? 'px-2 py-0.5 text-[7px]'
                    : isMini
                    ? 'px-2 py-0.5 text-[8.5px]'
                    : 'px-2.5 py-1 text-[10px] sm:text-[11px]'
                } ${isAmber ? 'bg-stone-950 text-white' : 'bg-white text-stone-950'}`}
              >
                <span>{displayCta}</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
