import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';

export type AdTemplateCategory = 'christmas' | 'flash' | 'classic' | 'promo';
export type AdFormatKey =
  | 'sponsored_product'
  | 'carousel_banner'
  | 'featured_shop'
  | 'flash_deal'
  | 'global_campaign';

export interface AdTemplateSpec {
  id: string;
  label: string;
  shortLabel: string;
  category: AdTemplateCategory;
  categoryLabel: string;
  description: string;
  /** Formats autorisés : chaque format n'affiche STRICTEMENT que ses propres modèles */
  recommendedFormats: AdFormatKey[];
  defaultBadge: string;
  defaultCta: string;
  hasCountdown?: boolean;
  isFestive?: boolean;
}

export const AD_TEMPLATE_CATALOG: AdTemplateSpec[] = [
  // === CARTES COMPTE À REBOURS & VENTE FLASH (exclusivement Chrono / Offres Flash) ===
  {
    id: 'flash',
    label: 'Flash — Rouge & Orange',
    shortLabel: 'Flash Rouge',
    category: 'flash',
    categoryLabel: 'Vente Flash',
    description: 'Rouge intense, chrono en direct, prix barré et mise en avant produit.',
    recommendedFormats: ['flash_deal'],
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
    description: 'Noir profond et or vif haute conversion pour offres exclusives.',
    recommendedFormats: ['flash_deal', 'sponsored_product'],
    defaultBadge: 'OFFRE VIP FLASH',
    defaultCta: 'Saisir l’offre',
    hasCountdown: true,
  },
  {
    id: 'xmas_countdown',
    label: 'Noël — Compte à Rebours Rouge',
    shortLabel: 'Noël Chrono',
    category: 'christmas',
    categoryLabel: 'Noël & Fêtes',
    description: 'Rouge carmin, flocons, boules suspendues et 4 cases compte à rebours.',
    recommendedFormats: ['flash_deal', 'sponsored_product'],
    defaultBadge: 'SPÉCIAL NOËL',
    defaultCta: 'Découvrir les offres',
    hasCountdown: true,
    isFestive: true,
  },
  {
    id: 'flash_diagonal',
    label: 'Flash — Split Prix Choc',
    shortLabel: 'Prix Choc',
    category: 'flash',
    categoryLabel: 'Vente Flash',
    description: 'Zone rouge dynamique à gauche et grande vitrine produit soulignée or à droite.',
    recommendedFormats: ['flash_deal'],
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
    description: 'Bordeaux sombre intense, mention durée limitée et chrono à rebours.',
    recommendedFormats: ['flash_deal'],
    defaultBadge: 'STOCK LIMITÉ',
    defaultCta: 'Commander vite',
    hasCountdown: true,
  },

  // === NOËL & FÊTES (Cartes Carrousel & Boutiques) ===
  {
    id: 'xmas_emerald',
    label: 'Noël — Sapin & Or Éditorial',
    shortLabel: 'Noël Sapin Or',
    category: 'christmas',
    categoryLabel: 'Noël & Fêtes',
    description: 'Vert sapin profond, typographie champagne doré et lumières de fête.',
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
    description: 'Fond nuit étoilée, neige douce et bouton blanc contrasté.',
    recommendedFormats: ['carousel_banner', 'featured_shop'],
    defaultBadge: 'COLLECTION DE FÊTES',
    defaultCta: 'Voir la sélection',
    isFestive: true,
  },

  // === PROMO & STUDIO (Cartes Carrousel & Boutiques) ===
  {
    id: 'minimal_white',
    label: 'Minimaliste Blanc — Studio',
    shortLabel: 'Minimaliste',
    category: 'promo',
    categoryLabel: 'Promo & Studio',
    description: 'Ivoire épuré, typographie noire nette et vitrine produit grand format.',
    recommendedFormats: ['carousel_banner', 'featured_shop'],
    defaultBadge: 'SÉLECTION PREMIUM',
    defaultCta: 'Découvrir',
  },
  {
    id: 'promo_ticket',
    label: 'Ticket Coupon — Remise',
    shortLabel: 'Ticket Promo',
    category: 'promo',
    categoryLabel: 'Promo & Studio',
    description: 'Style bon de réduction détachable avec vignette pourcentage.',
    recommendedFormats: ['carousel_banner'],
    defaultBadge: 'BON PROMO',
    defaultCta: 'Utiliser l’offre',
  },

  // === CLASSIQUES STUDYMARKET (Carrousel, Boutique & Produit Sponsorisé) ===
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
    description: 'Jaune ambré lumineux à très fort contraste.',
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
    recommendedFormats: ['carousel_banner', 'featured_shop'],
    defaultBadge: 'OFFICIEL',
    defaultCta: 'Explorer',
  },
];

export const VALID_AD_TEMPLATE_IDS = AD_TEMPLATE_CATALOG.map((t) => t.id);

export function getAdTemplateSpec(themeId?: string | null): AdTemplateSpec {
  const found = AD_TEMPLATE_CATALOG.find((t) => t.id === themeId);
  return found || AD_TEMPLATE_CATALOG.find((t) => t.id === 'dark')!;
}

/**
 * Retourne STRICTEMENT les modèles dédiés à un format publicitaire donné.
 * Pour `global_campaign`, `slot` détermine si on sélectionne la carte Carrousel ou la carte Chrono Flash.
 */
export function getTemplatesForAdFormat(
  format: AdFormatKey,
  slot: 'carousel' | 'flash' = 'carousel'
): AdTemplateSpec[] {
  const effectiveFormat: AdFormatKey =
    format === 'global_campaign' ? (slot === 'flash' ? 'flash_deal' : 'carousel_banner') : format;
  return AD_TEMPLATE_CATALOG.filter((t) => t.recommendedFormats.includes(effectiveFormat));
}

export function getDefaultTemplateForAdFormat(
  format: AdFormatKey,
  slot: 'carousel' | 'flash' = 'carousel'
): string {
  const list = getTemplatesForAdFormat(format, slot);
  if (format === 'flash_deal' || (format === 'global_campaign' && slot === 'flash')) {
    return list[0]?.id || 'flash';
  }
  if (format === 'sponsored_product') return 'orange';
  return list.find((t) => t.id === 'orange')?.id || list[0]?.id || 'dark';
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
        cardBorderCls: 'border-red-300/90 dark:border-red-500/40',
        badgeCls: 'bg-[#B9121B] text-white',
        accentPriceCls: 'text-[#B9121B] dark:text-red-400',
      };
    case 'xmas_emerald':
      return {
        cardBorderCls: 'border-emerald-700/45 dark:border-emerald-500/40',
        badgeCls: 'bg-[#0B392D] text-[#F5DFB0]',
        accentPriceCls: 'text-[#0E4A3A] dark:text-emerald-400',
      };
    case 'xmas_midnight':
      return {
        cardBorderCls: 'border-slate-700/70 dark:border-amber-400/35',
        badgeCls: 'bg-[#0B0D12] text-[#FDE68A]',
        accentPriceCls: 'text-orange-600 dark:text-amber-400',
      };
    case 'flash_vip_black':
      return {
        cardBorderCls: 'border-amber-400/70 dark:border-amber-400/45',
        badgeCls: 'bg-zinc-950 text-amber-300',
        accentPriceCls: 'text-amber-600 dark:text-amber-400',
      };
    case 'flash':
    case 'flash_diagonal':
    case 'flash_neon_pulse':
      return {
        cardBorderCls: 'border-rose-300/90 dark:border-rose-500/40',
        badgeCls: 'bg-[#C81E1E] text-white',
        accentPriceCls: 'text-rose-600 dark:text-rose-400',
      };
    case 'orange':
      return {
        cardBorderCls: 'border-orange-300/90 dark:border-orange-500/40',
        badgeCls: 'bg-orange-600 text-white',
        accentPriceCls: 'text-orange-600 dark:text-orange-400',
      };
    case 'amber':
      return {
        cardBorderCls: 'border-amber-300/90 dark:border-amber-500/40',
        badgeCls: 'bg-amber-400 text-stone-950',
        accentPriceCls: 'text-amber-700 dark:text-amber-400',
      };
    default:
      return {
        cardBorderCls: 'border-stone-200/75 dark:border-slate-800',
        badgeCls: 'bg-slate-900/90 dark:bg-slate-800 text-white',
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
  /** Liste d'images lorsque plusieurs produits sont promus dans la même campagne */
  images?: string[];
  /** Nombre total de produits ciblés (affiche +N si > 4) */
  productCount?: number;
  discountPct?: number;
  originalPrice?: number;
  promoPrice?: number;
  endAt?: string;
  fallbackCountdown?: { days: number; hours: number; minutes: number; seconds: number };
  size?: 'thumbnail' | 'mini' | 'carousel' | 'preview' | 'hero';
  compactMobile?: boolean;
  onClick?: () => void;
  className?: string;
}

/* ============================================================================
 * DÉCORS VECTORIELS PROPRES (confinés à la partie couleur de la carte)
 * ============================================================================ */

const XmasCrimsonArtwork: React.FC<{ isCompact: boolean }> = ({ isCompact }) => (
  <>
    {/* Flocons délicats en bas à gauche */}
    <svg
      aria-hidden="true"
      viewBox="0 0 180 120"
      className={`absolute left-0 bottom-0 pointer-events-none select-none ${
        isCompact ? 'w-16 h-12 opacity-65' : 'w-28 sm:w-36 h-20 opacity-80'
      }`}
    >
      <g fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity="0.72">
        <g transform="translate(26 92)">
          <line x1="-14" y1="0" x2="14" y2="0" />
          <line x1="0" y1="-14" x2="0" y2="14" />
          <line x1="-10" y1="-10" x2="10" y2="10" />
          <line x1="-10" y1="10" x2="10" y2="-10" />
          <circle cx="0" cy="0" r="3" fill="#FFF7ED" />
        </g>
        <g transform="translate(64 102)" stroke="#FDE68A" opacity="0.85">
          <line x1="-10" y1="0" x2="10" y2="0" />
          <line x1="0" y1="-10" x2="0" y2="10" />
          <line x1="-7" y1="-7" x2="7" y2="7" />
          <line x1="-7" y1="7" x2="7" y2="-7" />
        </g>
        <g transform="translate(18 54)" opacity="0.65">
          <line x1="-7" y1="0" x2="7" y2="0" />
          <line x1="0" y1="-7" x2="0" y2="7" />
          <line x1="-5" y1="-5" x2="5" y2="5" />
          <line x1="-5" y1="5" x2="5" y2="-5" />
        </g>
      </g>
      <g fill="#FFFFFF" opacity="0.55">
        <circle cx="48" cy="76" r="1.8" />
        <circle cx="82" cy="88" r="1.4" />
        <circle cx="12" cy="34" r="1.5" />
        <circle cx="38" cy="108" r="2" />
      </g>
    </svg>

    {/* Boules de Noël suspendues en haut à droite de la zone rouge */}
    <svg
      aria-hidden="true"
      viewBox="0 0 150 130"
      className={`absolute right-0 top-0 pointer-events-none select-none ${
        isCompact ? 'w-14 h-12 opacity-75' : 'w-24 sm:w-28 h-24 opacity-90'
      }`}
    >
      <g fill="none" stroke="#FEE2E2" strokeWidth="1.2" opacity="0.85">
        <line x1="88" y1="0" x2="88" y2="30" />
        <line x1="118" y1="0" x2="118" y2="52" />
        <line x1="138" y1="0" x2="138" y2="24" />
        <circle cx="88" cy="44" r="12" fill="rgba(255,255,255,0.08)" stroke="#FECACA" strokeWidth="1.4" />
        <path d="M82 44h12M88 38v12M84 40l8 8M84 48l8-8" stroke="#FFFFFF" strokeWidth="1" opacity="0.85" />
        <circle cx="118" cy="72" r="17" fill="rgba(255,255,255,0.09)" stroke="#FDE68A" strokeWidth="1.5" />
        <path d="M109 72h18M118 63v18M111 65l14 14M111 79l14-14" stroke="#FFFFFF" strokeWidth="1.1" opacity="0.85" />
        <circle cx="118" cy="72" r="3.5" fill="#FDE68A" opacity="0.65" />
        <circle cx="138" cy="34" r="9" fill="rgba(255,255,255,0.07)" stroke="#FECACA" strokeWidth="1.2" />
      </g>
    </svg>
  </>
);

const XmasEmeraldArtwork: React.FC<{ isCompact: boolean }> = ({ isCompact }) => (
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
    <circle cx="178" cy="24" r="22" fill="url(#xmasGoldGlow)" />
    <circle cx="202" cy="54" r="16" fill="url(#xmasGoldGlow)" />
    <circle cx="152" cy="34" r="13" fill="url(#xmasGoldGlow)" />
    <circle cx="186" cy="100" r="20" fill="url(#xmasGoldGlow)" />
    <circle cx="166" cy="22" r="2.1" fill="#FEF3C7" opacity="0.75" />
    <circle cx="196" cy="34" r="2.4" fill="#FDE68A" opacity="0.8" />
    <circle cx="144" cy="52" r="1.7" fill="#FEF3C7" opacity="0.65" />
    {!isCompact && (
      <g stroke="#1D634E" strokeWidth="2" strokeLinecap="round" opacity="0.55">
        <path d="M142 140 L170 80 L198 140" fill="#0B3B2E" stroke="#25705A" strokeWidth="1.2" />
        <path d="M158 98 L186 44 L214 98" fill="#0A3328" stroke="#25705A" strokeWidth="1.2" />
      </g>
    )}
    <path d="M0 132 Q60 124 120 131 T220 128 L220 140 L0 140 Z" fill="#F8FAFC" opacity="0.16" />
  </svg>
);

const XmasGiftBoxIllustration: React.FC<{ variant: 'emerald' | 'midnight'; className?: string }> = ({
  variant,
  className = 'w-14 h-14',
}) => (
  <svg aria-hidden="true" viewBox="0 0 80 80" className={className}>
    {variant === 'emerald' ? (
      <>
        <rect x="10" y="30" width="38" height="38" rx="4" fill="#F6EBDC" stroke="#D4AF37" strokeWidth="1.4" />
        <rect x="7" y="24" width="44" height="10" rx="3" fill="#FFF8EE" stroke="#D4AF37" strokeWidth="1.4" />
        <rect x="26" y="24" width="6" height="44" fill="#C99738" />
        <path d="M29 24 C21 12 12 18 22 24 C17 15 26 11 29 24 C32 11 41 15 36 24 C46 18 37 12 29 24 Z" fill="#E3B95B" />
        <rect x="42" y="42" width="28" height="26" rx="4" fill="#0F4C3A" stroke="#D4AF37" strokeWidth="1.3" />
        <rect x="39" y="38" width="34" height="7" rx="2.5" fill="#15614B" stroke="#D4AF37" strokeWidth="1.3" />
        <rect x="53.5" y="38" width="5" height="30" fill="#E3B95B" />
        <circle cx="38" cy="63" r="6.5" fill="#B91C1C" stroke="#FCA5A5" strokeWidth="0.8" />
      </>
    ) : (
      <>
        <rect x="12" y="28" width="34" height="38" rx="6" fill="#C81E1E" stroke="#FCA5A5" strokeWidth="1.2" />
        <rect x="9" y="22" width="40" height="9" rx="3" fill="#DC2626" />
        <rect x="26" y="22" width="6" height="44" fill="#FBBF24" />
        <path d="M29 22 C20 11 13 17 23 22 C18 14 26 10 29 22 C32 10 40 14 35 22 C45 17 38 11 29 22 Z" fill="#FDE047" />
        <rect x="42" y="40" width="26" height="26" rx="4" fill="#15803D" stroke="#86EFAC" strokeWidth="1" />
        <rect x="52.5" y="40" width="5" height="26" fill="#FACC15" />
        <rect x="42" y="50" width="26" height="4.5" fill="#FACC15" />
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
 * COMPOSANT PRINCIPAL — CARTE EN 2 PARTIES (COULEUR & DÉCOR | VITRINE PRODUIT)
 * ============================================================================ */

export const AdBannerTemplateCard: React.FC<AdBannerTemplateCardProps> = ({
  templateId,
  adFormat,
  badge,
  title,
  subtitle,
  cta,
  image,
  images,
  productCount,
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
  const isHero = size === 'hero';
  const isFlashFormat = adFormat === 'flash_deal';
  const wantsCountdown = Boolean(spec.hasCountdown || isFlashFormat);

  const [nowTick, setNowTick] = useState(0);
  useEffect(() => {
    if (!wantsCountdown || isThumb) return;
    if (!endAt && !fallbackCountdown) return;
    const timer = window.setInterval(() => setNowTick((t) => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, [wantsCountdown, isThumb, endAt, fallbackCountdown]);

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

  // Liste dédupliquée d'images produits (supporte 1, 2, 3 ou 4+ produits sélectionnés)
  const resolvedImages: string[] = (() => {
    const list: string[] = [];
    if (Array.isArray(images)) {
      for (const u of images) {
        const clean = String(u || '').trim();
        if (clean && !list.includes(clean)) list.push(clean);
      }
    }
    const single = String(image || '').trim();
    if (single && list.length === 0) {
      list.push(single);
    }
    return list.slice(0, 4);
  })();

  const totalProducts = Math.max(Number(productCount || 0), resolvedImages.length);
  const hasProducts = resolvedImages.length > 0;
  const extraCount = totalProducts > 4 ? totalProducts - 4 : 0;

  const displayBadge = (badge || '').trim() || spec.defaultBadge;
  const displayCta = (cta || '').trim() || spec.defaultCta;
  const displayTitle = (title || '').trim() || 'Votre offre StudyMarket';
  const displaySubtitle = (subtitle || '').trim();
  const hasDiscount = Number(discountPct || 0) > 0;
  const hasPricePair = Number(promoPrice || 0) > 0;

  const containerHeightCls = isThumb
    ? 'h-[110px]'
    : isMini
    ? 'h-[82px] sm:h-[94px] md:h-[100px]'
    : isHero
    ? 'h-[156px] sm:h-[186px] md:h-[208px]'
    : isPreview
    ? compactMobile
      ? 'h-[146px]'
      : 'h-[166px]'
    : 'h-[126px] sm:h-[148px] lg:h-[164px]';

  // Rendu des 4 tuiles de compte à rebours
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
        ? 'bg-white text-[#991B1B] shadow-sm'
        : style === 'gold'
        ? 'bg-amber-400/15 text-amber-300 border border-amber-400/40'
        : style === 'rose'
        ? 'bg-white text-rose-950 shadow-xs'
        : 'bg-black/35 text-white';
    const sepCls = style === 'gold' ? 'text-amber-300/80' : 'text-white/85';

    return (
      <div className="inline-flex items-center gap-0.5 sm:gap-1 shrink-0" aria-label="Compte à rebours">
        {tiles.map((t, i) => (
          <React.Fragment key={t.u}>
            <div
              className={`rounded-md flex flex-col items-center justify-center font-black tabular-nums leading-none ${boxCls} ${
                isThumb
                  ? 'w-[18px] h-[18px] text-[8px]'
                  : isMini
                  ? 'w-5 h-5 sm:w-6 sm:h-6 text-[9px] sm:text-[10px]'
                  : isHero
                  ? 'w-8 h-9 sm:w-10 sm:h-11 text-[12px] sm:text-[15px]'
                  : compactMobile
                  ? 'w-6 h-6 text-[10px]'
                  : 'w-7 h-7 sm:w-8 sm:h-8 text-[11px] sm:text-[12.5px]'
              }`}
            >
              <span>{t.v}</span>
              {!isThumb && !isMini && !compactMobile && (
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

  // Prix barré + prix flash
  const renderPriceStrip = (darkSurface: boolean) => {
    if (!hasPricePair || isThumb) return null;
    return (
      <div className="inline-flex items-baseline gap-1.5 flex-wrap">
        <span
          className={`font-black tabular-nums ${
            isMini ? 'text-[10px]' : 'text-xs sm:text-sm'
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

  /* ==========================================================================
   * PARTIE DROITE DÉDIÉE AUX PRODUITS (1, 2, 3 OU 4+ PRODUITS GRAND FORMAT)
   * ========================================================================== */
  const renderRightProductZone = (opts?: {
    surfaceBgCls?: string;
    borderLeftCls?: string;
    widthCls?: string;
  }) => {
    if (!hasProducts) return null;
    const surfaceBgCls = opts?.surfaceBgCls || 'bg-[#FFFFFF]';
    const borderLeftCls = opts?.borderLeftCls || 'border-l border-black/8';
    const widthCls =
      opts?.widthCls ||
      (isThumb
        ? 'w-[37%]'
        : isMini
        ? 'w-[34%] sm:w-[32%]'
        : compactMobile
        ? 'w-[38%]'
        : 'w-[38%] sm:w-[37%]');

    const padCls = isThumb || isMini ? 'p-1' : 'p-2 sm:p-2.5';

    return (
      <div
        className={`relative shrink-0 h-full ${widthCls} ${surfaceBgCls} ${borderLeftCls} overflow-hidden flex items-center justify-center`}
      >
        {resolvedImages.length === 1 && (
          <div className={`w-full h-full flex items-center justify-center ${padCls}`}>
            <img
              src={resolvedImages[0]}
              alt={displayTitle}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
            />
          </div>
        )}

        {resolvedImages.length === 2 && (
          <div className={`w-full h-full grid grid-cols-2 gap-1 ${isThumb || isMini ? 'p-1' : 'p-1.5'}`}>
            {resolvedImages.map((src, idx) => (
              <div
                key={idx}
                className="w-full h-full rounded-md bg-stone-50/90 flex items-center justify-center overflow-hidden p-0.5"
              >
                <img
                  src={src}
                  alt={`${displayTitle} ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                />
              </div>
            ))}
          </div>
        )}

        {resolvedImages.length === 3 && (
          <div className={`w-full h-full grid grid-cols-2 grid-rows-2 gap-1 ${isThumb || isMini ? 'p-1' : 'p-1.5'}`}>
            <div className="row-span-2 rounded-md bg-stone-50/90 flex items-center justify-center overflow-hidden p-0.5">
              <img
                src={resolvedImages[0]}
                alt={`${displayTitle} 1`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="rounded-md bg-stone-50/90 flex items-center justify-center overflow-hidden p-0.5">
              <img
                src={resolvedImages[1]}
                alt={`${displayTitle} 2`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="rounded-md bg-stone-50/90 flex items-center justify-center overflow-hidden p-0.5">
              <img
                src={resolvedImages[2]}
                alt={`${displayTitle} 3`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
          </div>
        )}

        {resolvedImages.length >= 4 && (
          <div className={`w-full h-full grid grid-cols-2 grid-rows-2 gap-1 ${isThumb || isMini ? 'p-1' : 'p-1.5'}`}>
            {resolvedImages.slice(0, 4).map((src, idx) => (
              <div
                key={idx}
                className="relative rounded-md bg-stone-50/90 flex items-center justify-center overflow-hidden p-0.5"
              >
                <img
                  src={src}
                  alt={`${displayTitle} ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
                {idx === 3 && extraCount > 0 && (
                  <div className="absolute inset-0 bg-stone-950/65 text-white flex items-center justify-center font-black text-[11px] sm:text-xs tabular-nums">
                    +{extraCount}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Indicateur discret du nombre d'articles lorsque plusieurs produits sont sélectionnés */}
        {totalProducts > 1 && !isThumb && (
          <div className="absolute bottom-1 right-1 px-1.5 py-[1px] rounded bg-stone-900/80 text-white text-[8.5px] font-bold tabular-nums leading-tight">
            {totalProducts} articles
          </div>
        )}
      </div>
    );
  };

  /* ==========================================================================
   * 1. NOËL — COMPTE À REBOURS ROUGE (xmas_countdown)
   * ========================================================================== */
  if (effectiveTheme === 'xmas_countdown') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-red-400/40 bg-[#FFFFFF] shadow-[0_8px_22px_-10px_rgba(153,15,22,0.38)] transition-all flex ${className}`}
      >
        {/* Partie gauche : 100 % couleur rouge Noël + flocons + boules suspendues */}
        <div
          className={`relative flex-1 min-w-0 h-full bg-gradient-to-r from-[#B9121B] via-[#C8161D] to-[#9E0F16] text-white overflow-hidden flex flex-col justify-between ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className="absolute inset-0 pointer-events-none">
            <XmasCrimsonArtwork isCompact={isThumb || isMini} />
          </div>

          <div className="relative z-10 space-y-0.5">
            <div
              className={`font-bold uppercase tracking-[0.14em] text-[#FDE68A] truncate ${
                isThumb ? 'text-[7px]' : 'text-[8.5px] sm:text-[9.5px]'
              }`}
            >
              {hasDiscount ? `${displayBadge} · -${discountPct}%` : displayBadge}
            </div>
            <h3
              className={`font-serif font-bold tracking-tight leading-tight text-white line-clamp-1 ${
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
                className={`text-red-100/90 line-clamp-1 ${
                  isMini ? 'text-[9px] hidden sm:block' : 'text-[10.5px] sm:text-[11px]'
                }`}
              >
                {displaySubtitle}
              </p>
            )}
          </div>

          <div className="relative z-10 flex items-center gap-2 flex-wrap pt-1">
            {renderCountdownTiles('white')}
            {!isThumb && !isMini && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#FEF3C7] text-[#991B1B] text-[10px] sm:text-[11px] font-black whitespace-nowrap">
                <span>{displayCta}</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            )}
            {renderPriceStrip(true)}
          </div>
        </div>

        {/* Partie droite : grand espace produit dédié */}
        {renderRightProductZone({ borderLeftCls: 'border-l border-red-900/15' })}
      </div>
    );
  }

  /* ==========================================================================
   * 2. NOËL — SAPIN & OR ÉDITORIAL (xmas_emerald)
   * ========================================================================== */
  if (effectiveTheme === 'xmas_emerald') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-[#D4AF37]/40 bg-[#FFFFFF] shadow-[0_8px_24px_-10px_rgba(7,38,30,0.45)] transition-all flex ${className}`}
      >
        <div
          className={`relative flex-1 min-w-0 h-full bg-gradient-to-r from-[#07261E] via-[#0B392D] to-[#114A3B] text-white overflow-hidden flex items-center justify-between gap-2 ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className="absolute inset-0 pointer-events-none">
            <XmasEmeraldArtwork isCompact={isThumb || isMini} />
          </div>

          <div className="relative z-10 min-w-0 flex-1 flex flex-col justify-between h-full">
            <div className="space-y-0.5">
              <div
                className={`font-bold uppercase tracking-[0.14em] text-[#E6C783] truncate ${
                  isThumb ? 'text-[6.5px]' : 'text-[8px] sm:text-[9px]'
                }`}
              >
                {hasDiscount ? `${displayBadge} · -${discountPct}%` : displayBadge}
              </div>
              <h3
                className={`font-serif font-bold leading-[1.15] text-[#FBF3E0] line-clamp-2 ${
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

            <div className="flex items-center gap-2 pt-1 flex-wrap">
              <span
                className={`inline-flex items-center gap-1 rounded-md bg-[#B83B2E] text-white font-bold uppercase tracking-wider whitespace-nowrap ${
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

          {!hasProducts && (
            <div className="relative z-10 shrink-0">
              <XmasGiftBoxIllustration
                variant="emerald"
                className={isThumb ? 'w-12 h-12' : isMini ? 'w-14 h-14' : 'w-20 h-20'}
              />
            </div>
          )}
        </div>

        {renderRightProductZone({
          surfaceBgCls: 'bg-[#FFFDF9]',
          borderLeftCls: 'border-l border-[#D4AF37]/35',
        })}
      </div>
    );
  }

  /* ==========================================================================
   * 3. NOËL — NUIT FESTIVE & CADEAUX (xmas_midnight)
   * ========================================================================== */
  if (effectiveTheme === 'xmas_midnight') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-slate-700/70 bg-[#FFFFFF] shadow-[0_8px_24px_-10px_rgba(0,0,0,0.55)] transition-all flex ${className}`}
      >
        <div
          className={`relative flex-1 min-w-0 h-full bg-gradient-to-r from-[#090B10] via-[#131720] to-[#0B0E14] text-white overflow-hidden flex items-center justify-between gap-2 ${
            isThumb ? 'pl-3 pr-2.5 py-2' : isMini ? 'pl-3.5 pr-3 py-2' : 'pl-4 sm:pl-5 pr-3.5 sm:pr-5 py-3'
          }`}
        >
          <div className="absolute inset-0 pointer-events-none">
            <XmasMidnightSnow />
          </div>
          <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-gradient-to-b from-[#DC2626] via-[#FACC15] to-[#15803D] pointer-events-none" />

          <div className="relative z-10 min-w-0 flex-1 flex flex-col justify-between h-full">
            <div className="space-y-0.5">
              <div
                className={`font-serif italic text-[#FCD34D] truncate ${
                  isThumb ? 'text-[8px]' : 'text-[10px] sm:text-[11px]'
                }`}
              >
                {hasDiscount ? `${displayBadge} · -${discountPct}%` : displayBadge}
              </div>
              <h3
                className={`font-black leading-tight text-white line-clamp-2 ${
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
                className={`inline-flex items-center gap-1 rounded-md bg-white text-slate-950 font-black whitespace-nowrap ${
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

          {!hasProducts && (
            <div className="relative z-10 shrink-0">
              <XmasGiftBoxIllustration
                variant="midnight"
                className={isThumb ? 'w-12 h-12' : isMini ? 'w-14 h-14' : 'w-20 h-20'}
              />
            </div>
          )}
        </div>

        {renderRightProductZone({ borderLeftCls: 'border-l border-slate-800/30' })}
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
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-amber-400/50 bg-[#FFFFFF] shadow-[0_10px_26px_-10px_rgba(0,0,0,0.55)] transition-all flex ${className}`}
      >
        <div
          className={`relative flex-1 min-w-0 h-full bg-gradient-to-r from-[#09090B] via-[#18181B] to-[#0F0F12] text-white overflow-hidden flex flex-col justify-between ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className="relative z-10 space-y-0.5">
            <div
              className={`font-black uppercase tracking-[0.12em] text-amber-400 truncate ${
                isThumb ? 'text-[7px]' : 'text-[8.5px] sm:text-[9.5px]'
              }`}
            >
              {hasDiscount ? `-${discountPct}% · ${displayBadge}` : displayBadge}
            </div>
            <h3
              className={`font-black leading-tight text-white line-clamp-1 ${
                isThumb ? 'text-[11px]' : isMini ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-base'
              }`}
            >
              {displayTitle}
            </h3>
            {displaySubtitle && !isThumb && !isMini && (
              <p className="text-[10.5px] text-zinc-400 line-clamp-1">{displaySubtitle}</p>
            )}
          </div>

          <div className="relative z-10 flex items-center gap-2 flex-wrap pt-1">
            {renderCountdownTiles('gold')}
            {renderPriceStrip(true)}
            {!isThumb && !isMini && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-400 text-zinc-950 text-[10px] sm:text-[11px] font-black whitespace-nowrap">
                <span>{displayCta}</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            )}
          </div>
        </div>

        {renderRightProductZone({ borderLeftCls: 'border-l border-amber-400/40' })}
      </div>
    );
  }

  /* ==========================================================================
   * 5. FLASH — SPLIT DIAGONAL PRIX CHOC (flash_diagonal)
   * ========================================================================== */
  if (effectiveTheme === 'flash_diagonal') {
    return (
      <div
        onClick={onClick}
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-red-200 dark:border-red-500/35 bg-[#FFFFFF] text-stone-950 shadow-[0_8px_22px_-10px_rgba(185,28,28,0.28)] transition-all flex ${className}`}
      >
        <div
          className={`relative flex-1 min-w-0 h-full bg-gradient-to-br from-[#B91C1C] via-[#DC2626] to-[#EA580C] text-white overflow-hidden flex flex-col justify-between ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className="relative z-10 space-y-0.5">
            <div
              className={`font-black uppercase tracking-[0.12em] text-[#FEF08A] truncate ${
                isThumb ? 'text-[7px]' : 'text-[8.5px] sm:text-[9.5px]'
              }`}
            >
              {hasDiscount ? `FLASH -${discountPct}% · ${displayBadge}` : displayBadge}
            </div>
            <h3
              className={`font-black leading-tight text-white line-clamp-1 ${
                isThumb ? 'text-[10.5px]' : isMini ? 'text-xs' : 'text-sm sm:text-[15px]'
              }`}
            >
              {displayTitle}
            </h3>
            {!isThumb && renderPriceStrip(true)}
          </div>

          <div className="relative z-10 flex items-center gap-1.5 flex-wrap pt-0.5">
            {renderCountdownTiles('white')}
          </div>
        </div>

        {hasProducts ? (
          renderRightProductZone({ borderLeftCls: 'border-l-4 border-[#FDE047]' })
        ) : (
          <div className="w-[34%] h-full bg-white flex flex-col items-center justify-center text-center px-2 border-l-4 border-[#FDE047]">
            <div className={`font-black text-[#DC2626] leading-none ${isThumb ? 'text-base' : 'text-xl sm:text-2xl'}`}>
              {hasDiscount ? `-${discountPct}%` : 'FLASH'}
            </div>
            {!isThumb && (
              <div className="text-[9px] font-extrabold text-stone-600 uppercase mt-0.5">{displayCta}</div>
            )}
          </div>
        )}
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
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-rose-500/45 bg-[#FFFFFF] shadow-[0_8px_24px_-10px_rgba(136,19,55,0.45)] transition-all flex ${className}`}
      >
        <div
          className={`relative flex-1 min-w-0 h-full bg-gradient-to-r from-[#240712] via-[#5B0820] to-[#881337] text-white overflow-hidden flex flex-col justify-between ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className="relative z-10 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`font-black uppercase tracking-[0.12em] text-rose-200 truncate ${
                  isThumb ? 'text-[7px]' : 'text-[8.5px] sm:text-[9.5px]'
                }`}
              >
                {hasDiscount ? `${displayBadge} -${discountPct}%` : displayBadge}
              </span>
              {!isThumb && !isMini && (
                <span className="text-[9px] font-semibold text-rose-300/85">Durée limitée</span>
              )}
            </div>
            <h3
              className={`font-black leading-tight text-white line-clamp-1 ${
                isThumb ? 'text-[11px]' : isMini ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-base'
              }`}
            >
              {displayTitle}
            </h3>
            {displaySubtitle && !isThumb && !isMini && (
              <p className="text-[10.5px] text-rose-100/80 line-clamp-1">{displaySubtitle}</p>
            )}
          </div>

          <div className="relative z-10 flex items-center gap-2 flex-wrap pt-1">
            {renderCountdownTiles('rose')}
            {renderPriceStrip(true)}
            {!isThumb && !isMini && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white text-rose-950 text-[10px] sm:text-[11px] font-black whitespace-nowrap">
                <span>{displayCta}</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            )}
          </div>
        </div>

        {renderRightProductZone({ borderLeftCls: 'border-l border-rose-900/20' })}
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
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-stone-200/95 bg-[#FFFFFF] text-stone-950 shadow-[0_6px_18px_-10px_rgba(28,25,23,0.16)] hover:border-stone-300 transition-all flex ${className}`}
      >
        <div
          className={`relative flex-1 min-w-0 h-full bg-[#FAF8F5] flex flex-col justify-between ${
            isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
          }`}
        >
          <div className="space-y-0.5">
            <div
              className={`font-extrabold uppercase tracking-[0.12em] text-orange-700 truncate ${
                isThumb ? 'text-[7px]' : 'text-[8.5px] sm:text-[9.5px]'
              }`}
            >
              {hasDiscount ? `${displayBadge} · -${discountPct}%` : displayBadge}
            </div>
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

          <div className="flex items-center gap-2 pt-1 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 rounded-md bg-stone-950 text-white font-bold whitespace-nowrap ${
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

        {renderRightProductZone({ surfaceBgCls: 'bg-[#FFFFFF]', borderLeftCls: 'border-l border-stone-200/80' })}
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
        className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border border-orange-200 bg-[#FFFFFF] text-stone-950 shadow-[0_8px_20px_-10px_rgba(234,88,12,0.22)] transition-all flex ${className}`}
      >
        {/* Souche gauche façon coupon détachable */}
        <div
          className={`relative shrink-0 bg-gradient-to-b from-[#EA580C] to-[#C2410C] text-white flex flex-col items-center justify-center text-center border-r-2 border-dashed border-white/65 ${
            isThumb ? 'w-[26%] px-1' : isMini ? 'w-[22%] px-1.5' : 'w-[22%] px-2'
          }`}
        >
          <span className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-white pointer-events-none" />
          <span className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-white pointer-events-none" />
          <div className={`font-black leading-none tabular-nums ${isThumb ? 'text-xs' : isMini ? 'text-sm' : 'text-lg sm:text-xl'}`}>
            {hasDiscount ? `-${discountPct}%` : 'PROMO'}
          </div>
          <div className={`uppercase tracking-wider text-orange-100 font-bold mt-1 truncate max-w-full ${isThumb ? 'text-[6px]' : 'text-[8px]'}`}>
            {displayBadge}
          </div>
        </div>

        {/* Zone texte centre */}
        <div
          className={`flex-1 min-w-0 bg-[#FFFBF5] flex flex-col justify-between ${
            isThumb ? 'px-2 py-2' : isMini ? 'px-2.5 py-2' : 'px-3 sm:px-4 py-3'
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
              className={`inline-flex items-center gap-1 rounded-md bg-[#EA580C] text-white font-extrabold whitespace-nowrap ${
                isThumb ? 'px-1.5 py-0.5 text-[7px]' : 'px-2.5 py-1 text-[9.5px] sm:text-[10.5px]'
              }`}
            >
              <span>{displayCta}</span>
              <ArrowRight className="w-2.5 h-2.5" />
            </span>
            {renderPriceStrip(false)}
          </div>
        </div>

        {renderRightProductZone({
          widthCls: isThumb ? 'w-[30%]' : 'w-[32%]',
          surfaceBgCls: 'bg-[#FFFFFF]',
          borderLeftCls: 'border-l border-orange-100',
        })}
      </div>
    );
  }

  /* ==========================================================================
   * 9. CLASSIQUES & FLASH STANDARD (flash, orange, amber, slate, dark)
   * ========================================================================== */
  const isAmber = effectiveTheme === 'amber';
  const isFlashStandard = effectiveTheme === 'flash';

  const leftPanelBgCls =
    effectiveTheme === 'flash'
      ? 'bg-gradient-to-r from-[#250A0A] via-[#991B1B] to-[#EA580C] text-white'
      : effectiveTheme === 'orange'
      ? 'bg-gradient-to-r from-[#2A140B] via-[#7C2D12] to-[#C2410C] text-white'
      : effectiveTheme === 'amber'
      ? 'bg-gradient-to-r from-[#FDE68A] via-[#FBBF24] to-[#F59E0B] text-stone-950'
      : effectiveTheme === 'slate'
      ? 'bg-gradient-to-r from-[#18181B] via-[#27272A] to-[#3F3F46] text-white'
      : 'bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white';

  const outerBorderCls =
    effectiveTheme === 'flash'
      ? 'border-orange-400/50'
      : effectiveTheme === 'orange'
      ? 'border-orange-400/55'
      : effectiveTheme === 'amber'
      ? 'border-amber-300'
      : effectiveTheme === 'slate'
      ? 'border-zinc-500/45'
      : 'border-slate-700/60';

  return (
    <div
      onClick={onClick}
      className={`relative w-full ${containerHeightCls} rounded-2xl overflow-hidden cursor-pointer group border bg-[#FFFFFF] shadow-[0_8px_22px_-10px_rgba(15,23,42,0.28)] transition-all flex ${outerBorderCls} ${className}`}
    >
      <div
        className={`relative flex-1 min-w-0 h-full overflow-hidden flex flex-col justify-between ${leftPanelBgCls} ${
          isThumb ? 'px-2.5 py-2' : isMini ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-3'
        }`}
      >
        <div className="space-y-0.5">
          <div
            className={`font-black uppercase tracking-[0.12em] truncate ${
              isThumb ? 'text-[7px]' : 'text-[8.5px] sm:text-[9.5px]'
            } ${isAmber ? 'text-stone-900' : 'text-[#FDE047]'}`}
          >
            {hasDiscount ? `${displayBadge} · -${discountPct}%` : displayBadge}
          </div>

          <h3
            className={`font-black leading-tight line-clamp-2 ${
              isThumb
                ? 'text-[11px]'
                : isMini
                ? 'text-xs sm:text-[13px]'
                : 'text-sm sm:text-[15px]'
            } ${isAmber ? 'text-stone-950' : 'text-white'}`}
          >
            {displayTitle}
          </h3>

          {displaySubtitle && !isThumb && (
            <p
              className={`line-clamp-1 ${
                isMini ? 'hidden sm:block text-[9.5px]' : 'text-[10.5px] sm:text-[11px]'
              } ${isAmber ? 'text-stone-800/90' : 'text-white/80'}`}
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
              className={`inline-flex items-center gap-1 rounded-md font-extrabold whitespace-nowrap ${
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

      {renderRightProductZone({ borderLeftCls: 'border-l border-black/10' })}
    </div>
  );
};
