import React, { useEffect, useRef } from 'react';
import { ArrowRight, BadgeCheck, Check, Package, Plus, Star, Store, Video } from 'lucide-react';
import {
  getRealProductPromo,
  type MarketplaceProductItem,
} from './marketplaceTypes';
import { ProgressiveProductImage } from './MarketplaceVisualPrimitives';
import { enqueueProductImpression } from '../../utils/marketplaceImpressions';

export type HorizontalShelfTheme = 'mint' | 'orange' | 'emerald' | 'violet';

export interface SponsoredMetaLike {
  campaignId: string;
  badge?: string;
  headline?: string;
  subtitle?: string;
  adFormat?: string;
  isFreePrivileged?: boolean;
}

export interface FlashMetaLike {
  campaignId?: string;
  discountPct?: number;
  originalPrice?: number;
  promoPrice?: number;
  endDate?: string;
  endAt?: string;
  badge?: string;
  headline?: string;
  subtitle?: string;
}

/**
 * Wrapper léger basé sur IntersectionObserver (standard IAB : ≥ 50 % visible pendant ≥ 1 seconde) :
 * - Enregistre automatiquement une impression écran qualifiée sur les produits normaux (en batch)
 * - Et une impression publicitaire vérifiée lorsque l'élément correspond à une campagne active
 * - Annule le chronomètre si l'utilisateur défile trop vite (< 1 s) pour zéro fausse vue
 */
export const SponsoredImpressionObserver: React.FC<{
  campaignId?: string;
  productId?: string;
  onImpression?: (campaignId: string, productId: string) => void;
  dwellMs?: number;
  className?: string;
  children: React.ReactNode;
}> = React.memo(({ campaignId, productId = '', onImpression, dwellMs = 1000, className, children }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const firedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    firedRef.current = false;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [campaignId, productId]);

  useEffect(() => {
    const cleanCampaignId = String(campaignId || '').trim();
    const cleanProductId = String(productId || '').trim();
    if ((!cleanCampaignId && !cleanProductId) || firedRef.current) return;
    const node = hostRef.current;
    if (!node) return;

    const clearPending = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const fireQualifiedView = () => {
      if (firedRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      firedRef.current = true;
      if (cleanProductId) {
        enqueueProductImpression(cleanProductId);
      }
      if (cleanCampaignId && onImpression) {
        onImpression(cleanCampaignId, cleanProductId);
      }
    };

    if (typeof IntersectionObserver === 'undefined') {
      timerRef.current = setTimeout(fireQualifiedView, dwellMs);
      return clearPending;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const qualified = entry.isIntersecting && entry.intersectionRatio >= 0.5;
          if (qualified && !firedRef.current) {
            if (!timerRef.current) {
              timerRef.current = setTimeout(() => {
                timerRef.current = null;
                fireQualifiedView();
                if (firedRef.current) obs.disconnect();
              }, dwellMs);
            }
          } else {
            clearPending();
          }
        }
      },
      { threshold: [0, 0.5] }
    );
    obs.observe(node);
    return () => {
      clearPending();
      obs.disconnect();
    };
  }, [campaignId, productId, onImpression, dwellMs]);

  return (
    <div ref={hostRef} className={className}>
      {children}
    </div>
  );
});

const THEME_STYLES: Record<
  HorizontalShelfTheme,
  {
    container: string;
    title: string;
    subtitle: string;
    ctaBtn: string;
  }
> = {
  mint: {
    container:
      'bg-[#DFF8EE] dark:bg-[#0f2922] border border-emerald-200/80 dark:border-emerald-800/60',
    title: 'text-[#0B7A4B] dark:text-emerald-300',
    subtitle: 'text-[#118B57] dark:text-emerald-400/90',
    ctaBtn:
      'bg-[#0B8754] hover:bg-[#096F44] text-white shadow-xs',
  },
  orange: {
    container:
      'bg-gradient-to-br from-[#F97316] to-[#EA580C] dark:from-[#c2410c] dark:to-[#9a3412] border border-orange-400/40',
    title: 'text-white',
    subtitle: 'text-orange-50/95',
    ctaBtn:
      'bg-white hover:bg-orange-50 text-[#EA580C] shadow-xs',
  },
  emerald: {
    container:
      'bg-gradient-to-br from-[#0F9D58] to-[#0B7E45] dark:from-[#065f46] dark:to-[#064e3b] border border-emerald-400/35',
    title: 'text-white',
    subtitle: 'text-emerald-50/90',
    ctaBtn:
      'bg-white hover:bg-emerald-50 text-[#0B7E45] shadow-xs',
  },
  violet: {
    container:
      'bg-[#EFE8FF] dark:bg-[#1e1836] border border-violet-200/85 dark:border-violet-800/60',
    title: 'text-[#5B21B6] dark:text-violet-200',
    subtitle: 'text-[#6D28D9] dark:text-violet-300/90',
    ctaBtn:
      'bg-[#6D28D9] hover:bg-[#5B21B6] text-white shadow-xs',
  },
};

function getPrimaryProductImage(item: MarketplaceProductItem): string | null {
  if (item.imageUrl && item.imageUrl.trim()) return item.imageUrl;
  if (Array.isArray(item.imageUrls) && item.imageUrls[0]) return item.imageUrls[0];
  return null;
}

export interface MarketplaceHorizontalShelfProps {
  title: string;
  subtitle?: string;
  theme?: HorizontalShelfTheme;
  products: MarketplaceProductItem[];
  cartItemIds: string[];
  sponsoredMap: Record<string, SponsoredMetaLike>;
  flashMap: Record<string, FlashMetaLike>;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onToggleCartItem: (item: MarketplaceProductItem, campaignId?: string) => void;
  onActionClick?: () => void;
  onTrackImpression: (campaignId: string, productId: string) => void;
  onTrackClick: (campaignId: string, productId: string) => void;
}

export const MarketplaceHorizontalShelf: React.FC<MarketplaceHorizontalShelfProps> = React.memo(
  ({
    title,
    subtitle,
    theme = 'mint',
    products,
    cartItemIds,
    sponsoredMap,
    flashMap,
    onSelectProduct,
    onToggleCartItem,
    onActionClick,
    onTrackImpression,
    onTrackClick,
  }) => {
    if (!Array.isArray(products) || products.length === 0) return null;
    const styles = THEME_STYLES[theme] || THEME_STYLES.mint;

    return (
      <section
        className={`rounded-2xl p-3 sm:p-4 space-y-3 overflow-hidden shadow-[0_6px_22px_-12px_rgba(0,0,0,0.16)] ${styles.container}`}
      >
        {/* En-tête du rayon horizontal (Titre + Sous-titre + Flèche circulaire →) */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className={`text-[17px] sm:text-xl font-black tracking-tight leading-tight ${styles.title}`}>
              {title}
            </h3>
            {subtitle && (
              <p className={`text-[11px] sm:text-xs font-extrabold uppercase tracking-wider mt-0.5 truncate ${styles.subtitle}`}>
                {subtitle}
              </p>
            )}
          </div>
          {onActionClick && (
            <button
              type="button"
              onClick={onActionClick}
              aria-label={`Voir plus : ${title}`}
              className={`shrink-0 h-8 sm:h-9 px-3.5 sm:px-4 rounded-full inline-flex items-center justify-center transition active:scale-95 cursor-pointer ${styles.ctaBtn}`}
            >
              <ArrowRight className="w-4 h-4 stroke-[2.5]" />
            </button>
          )}
        </div>

        {/* Rail horizontal fluide (snap-x) de cartes produits blanches */}
        <div className="flex items-stretch gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-0.5 -mx-0.5 px-0.5">
          {products.slice(0, 12).map((item) => {
            const imgUrl = getPrimaryProductImage(item);
            const isInCart = cartItemIds.includes(item.id);
            const isOutOfStock = item.stock_qty !== undefined && Number(item.stock_qty) <= 0;
            const realPromo = getRealProductPromo(item);
            const hasVideo = Boolean(item.video_url && item.video_url.trim());
            const avgRating = Number(item.avg_rating || 0);
            const reviewsCount = Number(item.reviews_count || 0);

            const sp = sponsoredMap[item.id];
            const rawFlash = flashMap[item.id];
            const flashEndRaw = rawFlash?.endAt || rawFlash?.endDate || '';
            const flashEndMs = flashEndRaw ? Date.parse(flashEndRaw.includes('T') ? flashEndRaw : `${flashEndRaw}T23:59:59Z`) : 0;
            const flash = rawFlash && !(Number.isFinite(flashEndMs) && flashEndMs > 0 && Date.now() >= flashEndMs)
              ? rawFlash
              : undefined;
            const campaignId = sp?.campaignId || item._ad_campaign_id || flash?.campaignId || '';
            const isSponsored = Boolean(sp || item._ad_is_sponsored || item.isBoosted || item.is_boosted);
            const discountPct = flash?.discountPct && flash.discountPct > 0
              ? Math.round(flash.discountPct)
              : realPromo?.discountPct || 0;
            const currSym = String(item.currency || '').toUpperCase() === 'EUR'
              ? '€'
              : String(item.currency || '').toUpperCase() === 'USD'
              ? '$'
              : 'FCFA';
            const hasFlashPromo = Boolean(flash && Number(flash.promoPrice || 0) > 0);
            const mainPriceText = hasFlashPromo
              ? `${Math.round(Number(flash!.promoPrice)).toLocaleString('fr-FR')} ${currSym}`
              : item.price;
            const oldPriceText = hasFlashPromo
              ? Number(flash!.originalPrice || 0) > Number(flash!.promoPrice || 0)
                ? `${Math.round(Number(flash!.originalPrice)).toLocaleString('fr-FR')} ${currSym}`
                : item.price !== mainPriceText
                ? item.price
                : realPromo?.oldPriceText || null
              : realPromo?.oldPriceText || null;
            const displayTitle =
              (flash?.headline && flash.headline.trim()) ||
              (sp?.headline && sp.headline.trim()) ||
              item.title;

            return (
              <SponsoredImpressionObserver
                key={`shelf-item-${item.id}`}
                campaignId={campaignId || undefined}
                productId={item.id}
                onImpression={onTrackImpression}
                className="w-[152px] sm:w-[172px] md:w-[184px] shrink-0 snap-start flex"
              >
                <div
                  onClick={() => {
                    if (campaignId) onTrackClick(campaignId, item.id);
                    onSelectProduct(item);
                  }}
                  className="w-full bg-white dark:bg-[#131926] rounded-xl overflow-hidden border border-black/5 dark:border-slate-800 shadow-[0_3px_12px_-4px_rgba(0,0,0,0.12)] hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between cursor-pointer group"
                >
                  {/* Zone photo carrée avec bouton flottant + / Panier et badge discret Ad / Vidéo */}
                  <div className="relative aspect-square w-full bg-[#F8F8F7] dark:bg-[#1a2233] flex items-center justify-center p-2 overflow-hidden">
                    {imgUrl ? (
                      <ProgressiveProductImage
                        src={imgUrl}
                        alt={item.title}
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <Package className="w-9 h-9 text-stone-300 dark:text-slate-600" />
                    )}

                    {/* Bouton circulaire flottant + / 1 (exact style des visuels) */}
                    <button
                      type="button"
                      disabled={isOutOfStock && !isInCart}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isOutOfStock && !isInCart) return;
                        onToggleCartItem(item, campaignId || undefined);
                      }}
                      title={isInCart ? 'Retirer du panier' : 'Ajouter au panier'}
                      className={`absolute top-2 right-2 z-10 w-8 h-8 rounded-full flex items-center justify-center shadow-md transition active:scale-90 cursor-pointer disabled:opacity-40 ${
                        isInCart
                          ? 'bg-[#1F2937] text-emerald-400 ring-2 ring-emerald-400/60'
                          : 'bg-[#27272A]/90 hover:bg-black text-white'
                      }`}
                    >
                      {isInCart ? (
                        <Check className="w-4 h-4 stroke-[2.8]" />
                      ) : (
                        <Plus className="w-4 h-4 stroke-[2.6]" />
                      )}
                    </button>

                    {/* Micro-badge Vidéo en haut à gauche si présent */}
                    {hasVideo && (
                      <span className="absolute top-2 left-2 z-10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[8.5px] font-bold backdrop-blur-xs">
                        <Video className="w-2.5 h-2.5 text-orange-400" />
                        <span>Vidéo</span>
                      </span>
                    )}

                    {/* Micro-badge discret Ad / Sponsorisé en bas à droite de la photo */}
                    {isSponsored && (
                      <span className="absolute bottom-1.5 right-1.5 z-10 px-1.5 py-[1px] rounded bg-black/55 text-white/95 text-[8.5px] font-bold tracking-wide backdrop-blur-xs">
                        {flash ? 'Flash' : 'Ad'}
                      </span>
                    )}
                  </div>

                  {/* Bloc texte : Titre 2 lignes + Note + Prix gras + Prix barré & badge -XX% vert */}
                  <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                    <div className="space-y-1 min-w-0">
                      <h4
                        className="text-[12px] sm:text-[12.5px] font-semibold text-stone-900 dark:text-slate-100 line-clamp-2 leading-snug min-h-[32px]"
                        title={displayTitle}
                      >
                        {displayTitle}
                      </h4>

                      {(item.sellerName || item.seller_name) && (
                        <div className="flex items-center gap-1 min-w-0 max-w-full text-[10px] font-medium text-stone-500 dark:text-slate-400">
                          <Store className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span className="truncate min-w-0">{item.sellerName || item.seller_name}</span>
                          {Number(item.shop_is_verified || 0) === 1 && (
                            <BadgeCheck
                              className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0"
                              aria-label="Boutique certifiée"
                            />
                          )}
                        </div>
                      )}

                      {reviewsCount > 0 && (
                        <div className="inline-flex items-center gap-1 text-[10.5px] font-bold text-stone-700 dark:text-slate-300">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                          <span>{avgRating.toFixed(1)}</span>
                          <span className="text-stone-400 dark:text-slate-500 font-medium">
                            ({reviewsCount})
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-0.5 pt-0.5 tabular-nums">
                      <div
                        className={`text-[13.5px] sm:text-[14.5px] font-black leading-tight truncate ${
                          hasFlashPromo ? 'text-rose-600 dark:text-rose-400' : 'text-stone-950 dark:text-white'
                        }`}
                      >
                        {mainPriceText}
                      </div>
                      {(oldPriceText || discountPct > 0) && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {oldPriceText && (
                            <span className="text-[10px] text-stone-400 dark:text-slate-500 line-through font-medium truncate">
                              {oldPriceText}
                            </span>
                          )}
                          {discountPct > 0 && (
                            <span className="inline-flex items-center px-1.5 py-[1px] rounded bg-[#0E8A4E] text-white text-[9.5px] font-black leading-tight">
                              -{discountPct}%
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </SponsoredImpressionObserver>
            );
          })}
        </div>
      </section>
    );
  }
);
