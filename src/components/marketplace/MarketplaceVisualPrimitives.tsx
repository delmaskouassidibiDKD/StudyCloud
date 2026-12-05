import React, { useState, useEffect, useRef } from 'react';
import {
  Store,
  Zap,
  Heart,
  Calculator,
  Laptop,
  Smartphone,
  Headphones,
  BookOpen,
  Shirt,
  ShoppingBag,
  Armchair,
  GraduationCap,
  Briefcase,
  Dumbbell,
  Truck,
  Layers,
  Home,
  Package,
} from 'lucide-react';
import {
  ShopSpecialtyId,
  getCategoryFallbackGradient,
  getCategoryMonogram,
} from './marketplaceTypes';
import type { ProductCardDkdSummary } from '../seller-center/dkdMarketCatalog';

export const ShopSpecialtyMiniIcon: React.FC<{ id: ShopSpecialtyId; className?: string }> = React.memo(
  ({ id, className = 'w-3.5 h-3.5' }) => {
    switch (id) {
      case 'all':
        return <Store className={className} />;
      case 'electrique':
      case 'electromenager':
      case 'depannage_tech':
        return <Zap className={className} />;
      case 'cosmetiques':
      case 'parfumerie':
      case 'coiffure':
      case 'sante':
        return <Heart className={className} />;
      case 'fournitures':
        return <Calculator className={className} />;
      case 'informatique':
      case 'gaming':
      case 'digital':
        return <Laptop className={className} />;
      case 'telephones':
        return <Smartphone className={className} />;
      case 'audio_photo':
        return <Headphones className={className} />;
      case 'livres':
        return <BookOpen className={className} />;
      case 'mode':
      case 'mode_femme':
      case 'mode_homme':
      case 'mode_africaine':
      case 'chaussures':
        return <Shirt className={className} />;
      case 'bagages':
      case 'bijoux':
      case 'optique':
        return <ShoppingBag className={className} />;
      case 'maison':
      case 'meubles':
      case 'cuisine':
        return <Armchair className={className} />;
      case 'formations':
        return <GraduationCap className={className} />;
      case 'services':
      case 'evenementiel':
        return <Briefcase className={className} />;
      case 'sport':
        return <Dumbbell className={className} />;
      case 'livraison':
      case 'auto_moto':
        return <Truck className={className} />;
      case 'grossiste':
        return <Layers className={className} />;
      case 'immobilier':
        return <Home className={className} />;
      case 'alimentation':
      case 'restauration':
      case 'patisserie':
      case 'agriculture':
      case 'bebe_enfants':
      case 'quincaillerie_btp':
      case 'animaux':
        return <Package className={className} />;
      default:
        return <Store className={className} />;
    }
  }
);

/**
 * Affiche le logo 3D officiel de la catégorie depuis la base de données D1 / R2.
 * Fallback monogramme coloré unique par catégorie uniquement si aucune image R2 n'est encore définie.
 */
export const CategoryLogoTile: React.FC<{
  logoUrl?: string;
  label: string;
  seed?: string;
  className?: string;
  imgClassName?: string;
  textClassName?: string;
}> = React.memo(
  ({
    logoUrl,
    label,
    seed = '',
    className = 'w-14 h-14 rounded-2xl',
    imgClassName = '',
    textClassName = 'text-xs font-black',
  }) => {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      setFailed(false);
    }, [logoUrl]);

    const cleanUrl = String(logoUrl || '').trim();
    if (cleanUrl && !failed) {
      return (
        <div
          className={`${className} overflow-hidden bg-stone-100 dark:bg-slate-800 flex items-center justify-center shrink-0`}
        >
          <img
            src={cleanUrl}
            alt={label}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setFailed(true)}
            className={`w-full h-full object-cover block pointer-events-none select-none ${imgClassName}`}
          />
        </div>
      );
    }

    const grad = getCategoryFallbackGradient(seed || label);
    return (
      <div
        className={`${className} overflow-hidden bg-gradient-to-br ${grad} text-white flex items-center justify-center shrink-0 select-none`}
        aria-label={label}
      >
        <span className={textClassName}>{getCategoryMonogram(label)}</span>
      </div>
    );
  }
);

/**
 * Illustration studio bureau & études tons chauds terracotta / crème (zéro bleu)
 */
export const WarmEssentialsStudioScene: React.FC = React.memo(() => (
  <svg viewBox="0 0 260 175" className="w-full h-full object-contain drop-shadow-md" fill="none">
    <defs>
      <linearGradient id="sofaWarm" x1="40" y1="75" x2="215" y2="150" gradientUnits="userSpaceOnUse">
        <stop stopColor="#44403C" />
        <stop offset="1" stopColor="#1C1917" />
      </linearGradient>
      <linearGradient id="cushionWarm" x1="60" y1="88" x2="180" y2="128" gradientUnits="userSpaceOnUse">
        <stop stopColor="#57534E" />
        <stop offset="1" stopColor="#292524" />
      </linearGradient>
      <linearGradient id="frameWarm" x1="120" y1="12" x2="178" y2="66" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FFFBEB" />
        <stop offset="1" stopColor="#FED7AA" />
      </linearGradient>
    </defs>
    <rect x="116" y="10" width="54" height="52" rx="6" fill="url(#frameWarm)" stroke="#FDBA74" strokeWidth="2.5" />
    <path d="M128 36L143 21L158 36L143 51L128 36Z" fill="#FB923C" fillOpacity="0.65" />
    <circle cx="143" cy="36" r="7" fill="#EA580C" fillOpacity="0.45" />
    <path d="M236 125C228 112 228 96 239 86C244 98 244 114 236 125Z" fill="#15803D" />
    <path d="M236 125C244 110 251 102 256 96C255 110 247 120 236 125Z" fill="#22C55E" />
    <path d="M234 126C222 118 214 108 212 96C224 102 232 114 234 126Z" fill="#16A34A" />
    <rect x="223" y="124" width="24" height="24" rx="5" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="1.5" />
    <ellipse cx="136" cy="160" rx="100" ry="7" fill="#431407" fillOpacity="0.16" />
    <rect x="52" y="148" width="6" height="11" rx="2" fill="#78350F" />
    <rect x="212" y="148" width="6" height="11" rx="2" fill="#78350F" />
    <rect x="44" y="86" width="182" height="56" rx="12" fill="url(#sofaWarm)" />
    <rect x="56" y="92" width="76" height="32" rx="8" fill="url(#cushionWarm)" />
    <rect x="138" y="92" width="76" height="32" rx="8" fill="url(#cushionWarm)" />
    <rect x="40" y="110" width="18" height="38" rx="7" fill="#292524" />
    <rect x="212" y="110" width="18" height="38" rx="7" fill="#292524" />
    <rect x="54" y="124" width="162" height="26" rx="6" fill="#1C1917" />
    <rect x="64" y="100" width="26" height="24" rx="6" transform="rotate(-8 64 100)" fill="#FFF7ED" />
    <rect x="178" y="98" width="26" height="24" rx="6" transform="rotate(8 178 98)" fill="#FED7AA" />
    <rect x="92" y="138" width="84" height="7" rx="3.5" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="1.5" />
    <path d="M104 145L100 158M164 145L168 158" stroke="#9A3412" strokeWidth="3" strokeLinecap="round" />
    <rect x="116" y="120" width="36" height="18" rx="3" fill="#1C1917" stroke="#FDBA74" strokeWidth="1.5" />
    <rect x="119" y="123" width="30" height="12" rx="1.5" fill="#FB923C" />
    <rect x="110" y="137" width="48" height="2.5" rx="1.25" fill="#FDBA74" />
  </svg>
));

/**
 * Image produit à chargement progressif façon grandes plateformes (shimmer doux -> fondu net)
 */
export const ProgressiveProductImage: React.FC<{ src: string; alt: string; className?: string }> = React.memo(
  ({ src, alt, className = '' }) => {
    const [loaded, setLoaded] = useState(false);
    const imgRef = useRef<HTMLImageElement | null>(null);

    useEffect(() => {
      setLoaded(false);
      if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
        setLoaded(true);
      }
    }, [src]);

    return (
      <div className="relative w-full h-full flex items-center justify-center">
        {!loaded && (
          <div className="absolute inset-2 rounded-lg skeleton-wave-box">
            <div className="skeleton-wave-shimmer" />
          </div>
        )}
        {src ? (
          <img
            ref={imgRef}
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
            className={`${className} transition-all duration-300 ease-out ${
              loaded ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.97]'
            }`}
          />
        ) : null}
      </div>
    );
  }
);

/**
 * Carte squelette Shimmer fidèle aux cartes produits (style Amazon / Jumia / Nike — zéro spinner)
 */
export const ProductCardSkeleton: React.FC<{ idx?: number }> = React.memo(({ idx = 0 }) => (
  <div
    style={{ animationDelay: `${Math.min(idx, 10) * 45}ms` }}
    className="market-card-reveal bg-[#FFFFFF] dark:bg-[#131926] rounded-xl border border-stone-200/75 dark:border-slate-800 overflow-hidden flex flex-col justify-between"
  >
    <div>
      <div className="relative h-36 sm:h-44 bg-[#F5F4F2] dark:bg-[#1a2233] border-b border-stone-100 dark:border-slate-800 p-3 flex items-center justify-center overflow-hidden">
        <div className="absolute top-1.5 left-1.5 w-11 h-4 rounded skeleton-wave-box">
          <div className="skeleton-wave-shimmer" />
        </div>
        <div className="absolute top-1.5 right-1.5 w-7 h-7 rounded-lg skeleton-wave-box">
          <div className="skeleton-wave-shimmer" />
        </div>
        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl skeleton-wave-box">
          <div className="skeleton-wave-shimmer" />
        </div>
      </div>

      <div className="p-2.5 sm:p-3 space-y-2">
        <div className="space-y-1.5">
          <div className="h-3.5 w-11/12 rounded skeleton-wave-box">
            <div className="skeleton-wave-shimmer" />
          </div>
          <div className="h-3.5 w-7/12 rounded skeleton-wave-box">
            <div className="skeleton-wave-shimmer" />
          </div>
        </div>
        <div className="h-3 w-1/3 rounded skeleton-wave-box">
          <div className="skeleton-wave-shimmer" />
        </div>
        <div className="h-2.5 w-20 rounded skeleton-wave-box">
          <div className="skeleton-wave-shimmer" />
        </div>
      </div>
    </div>

    <div className="px-2 sm:px-3 pb-2.5 sm:pb-3 pt-0 space-y-2">
      <div className="h-4 w-24 rounded skeleton-wave-box">
        <div className="skeleton-wave-shimmer" />
      </div>
      <div className="flex items-center gap-1.5">
        <div className="h-8 w-[42%] rounded-lg skeleton-wave-box">
          <div className="skeleton-wave-shimmer" />
        </div>
        <div className="h-8 flex-1 rounded-lg skeleton-wave-box">
          <div className="skeleton-wave-shimmer" />
        </div>
      </div>
    </div>
  </div>
));

/**
 * Ligne compacte unique de variantes pour les cartes produits (détail & gros) :
 * - Affiche au maximum 2 variantes (couleurs, tailles ou unités) sur 1 seule ligne sans jamais allonger la carte
 * - Ajoute un petit indicateur "+N" discret dès qu'il existe d'autres variantes ou paliers
 */
export const ProductCardVariantStrip: React.FC<{
  dkdInfo: ProductCardDkdSummary;
  compact?: boolean;
}> = React.memo(({ dkdInfo, compact = false }) => {
  const colors = Array.isArray(dkdInfo.colors) ? dkdInfo.colors : [];
  const sizes = Array.isArray(dkdInfo.sizes) ? dkdInfo.sizes : [];
  const units = Array.isArray(dkdInfo.units) ? dkdInfo.units : [];
  const isWholesale = dkdInfo.saleMode !== 'normal_only';

  const visibleColors = colors.slice(0, 2);
  const extraColors = Math.max(0, colors.length - 2);

  const visibleSizes = sizes.slice(0, 2);
  const extraSizes = Math.max(0, sizes.length - 2);

  const showUnits = colors.length === 0 && sizes.length === 0 && units.length > 1;
  const visibleUnits = showUnits ? units.slice(0, 2) : [];
  const extraUnits = showUnits ? Math.max(0, units.length - 2) : 0;

  const extraWholesaleTiers =
    isWholesale && dkdInfo.tiersCount > 2 ? dkdInfo.tiersCount - 2 : 0;
  const extraWholesaleUnits =
    isWholesale && !showUnits && units.length > 2 ? units.length - 2 : 0;

  if (
    visibleColors.length === 0 &&
    visibleSizes.length === 0 &&
    visibleUnits.length === 0 &&
    extraWholesaleTiers === 0
  ) {
    return null;
  }

  const dotCls = compact
    ? 'w-2.5 h-2.5 rounded-full border border-black/20 dark:border-white/25 shrink-0'
    : 'w-3 h-3 rounded-full border border-black/20 dark:border-white/25 shrink-0';

  const pillCls = compact
    ? 'inline-flex items-center px-1.5 py-[1px] rounded bg-stone-100 dark:bg-slate-800 text-[8.5px] font-bold text-stone-600 dark:text-slate-300 truncate min-w-0 max-w-[66px]'
    : 'inline-flex items-center px-1.5 py-[1px] rounded bg-stone-100 dark:bg-slate-800 text-[9px] font-bold text-stone-600 dark:text-slate-300 truncate min-w-0 max-w-[74px]';

  const plusCls = compact
    ? 'inline-flex items-center justify-center px-1 py-[1px] rounded bg-orange-50 dark:bg-orange-500/15 border border-orange-200/80 dark:border-orange-500/30 text-[8.5px] font-black text-[#C2410C] dark:text-orange-300 shrink-0 leading-none'
    : 'inline-flex items-center justify-center px-1.5 py-[1px] rounded bg-orange-50 dark:bg-orange-500/15 border border-orange-200/80 dark:border-orange-500/30 text-[9px] font-black text-[#C2410C] dark:text-orange-300 shrink-0 leading-none';

  const totalExtraOther = extraSizes + extraUnits + extraWholesaleUnits + (extraColors === 0 && extraSizes === 0 ? extraWholesaleTiers : 0);

  return (
    <div className="flex items-center gap-1 mt-1 flex-nowrap overflow-hidden min-w-0 h-[18px]">
      {visibleColors.length > 0 && (
        <div className="flex items-center gap-1 shrink-0">
          {visibleColors.map((c) => (
            <span
              key={c.name}
              title={c.name}
              className={dotCls}
              style={{ backgroundColor: c.hex }}
            />
          ))}
          {extraColors > 0 && (
            <span
              className={plusCls}
              title={`${extraColors} autre${extraColors > 1 ? 's' : ''} couleur${extraColors > 1 ? 's' : ''}`}
            >
              +{extraColors}
            </span>
          )}
        </div>
      )}

      {visibleSizes.length > 0 && (
        <span
          className={pillCls}
          title={sizes.join(', ')}
        >
          {visibleSizes.join(' · ')}
        </span>
      )}

      {visibleUnits.length > 0 && (
        <span
          className={pillCls}
          title={units.join(', ')}
        >
          {visibleUnits.join(' · ')}
        </span>
      )}

      {totalExtraOther > 0 && (
        <span
          className={plusCls}
          title={`+${totalExtraOther} autre${totalExtraOther > 1 ? 's' : ''} variante${totalExtraOther > 1 ? 's' : ''}`}
        >
          +{totalExtraOther}
        </span>
      )}
    </div>
  );
});
