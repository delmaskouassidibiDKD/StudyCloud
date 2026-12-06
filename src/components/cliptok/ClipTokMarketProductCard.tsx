import React from 'react';
import {
  BadgeCheck,
  Check,
  Heart,
  MessageCircle,
  Package,
  ShoppingCart,
  Star,
  Store,
  Video,
} from 'lucide-react';
import type { MarketplaceProductItem } from '../MarketplaceStorefront';
import { getProductCardDkdSummary, getCurrencySymbol } from '../seller-center/dkdMarketCatalog';
import { ProductCardVariantStrip } from '../marketplace/MarketplaceVisualPrimitives';

function parseNumericPrice(priceStr?: string): number | null {
  if (!priceStr) return null;
  const cleaned = String(priceStr).replace(/\s+/g, '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) || num <= 0 ? null : num;
}

function getRealProductPromo(
  item: Pick<MarketplaceProductItem, 'price' | 'currency' | 'compare_at_price'>
): { oldPriceText: string; discountPct: number } | null {
  const num = parseNumericPrice(item.price);
  const compareAt = Math.round(Number(item.compare_at_price || 0));
  if (!num || compareAt <= num) return null;
  const discountPct = Math.round(((compareAt - num) / compareAt) * 100);
  if (discountPct <= 0) return null;
  const currency = item.currency || item.price?.replace(/[\d\s.,]+/g, '').trim() || 'FCFA';
  return {
    oldPriceText: `${compareAt.toLocaleString('fr-FR')} ${currency}`,
    discountPct,
  };
}

export function getClipTokProductImage(item: MarketplaceProductItem): string {
  if (Array.isArray(item.imageUrls) && item.imageUrls.length > 0 && item.imageUrls[0]) {
    return item.imageUrls[0];
  }
  return item.imageUrl || '';
}

interface ClipTokMarketProductCardProps {
  item: MarketplaceProductItem;
  isLight?: boolean;
  isInCart?: boolean;
  isFavorite?: boolean;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onOrderProduct: (item: MarketplaceProductItem) => void;
  onChatSeller: (item: MarketplaceProductItem) => void;
  onVisitShop?: (shop: { id: string; name: string }) => void;
  onToggleCart?: (item: MarketplaceProductItem) => void;
  onToggleFavorite?: (productId: string) => void;
}

/**
 * Carte produit identique à l'accueil StudyMarket, intégrée dans ClipTok Business :
 * - Même affichage prix, gros/détail, variantes (max 2 + "+N"), boutique tronquée + badge certifié
 * - Boutons "Discuter" et "Commander" ouvrant les menus StudyMarket directement DANS ClipTok
 */
export const ClipTokMarketProductCard: React.FC<ClipTokMarketProductCardProps> = ({
  item,
  isLight = false,
  isInCart = false,
  isFavorite = false,
  onSelectProduct,
  onOrderProduct,
  onChatSeller,
  onVisitShop,
  onToggleCart,
  onToggleFavorite,
}) => {
  const imgUrl = getClipTokProductImage(item);
  const realPromo = getRealProductPromo(item);
  const oldPrice = realPromo?.oldPriceText || null;
  const isOutOfStock = item.stock_qty !== undefined && Number(item.stock_qty) <= 0;
  const hasVideo = Boolean(item.video_url && item.video_url.trim());
  const realReviewsCount = Number(item.reviews_count || 0);
  const realAvgRating = Number(item.avg_rating || 0);
  const sellerName = item.sellerName || item.seller_name || 'Boutique StudyMarket';
  const sellerId = String(item.sellerId || item.seller_id || '').trim();
  const isShopVerified = Number(item.shop_is_verified || 0) === 1;
  const dkdInfo = getProductCardDkdSummary(item);
  const currSym = getCurrencySymbol(item.currency);
  const showUnitSuffix =
    dkdInfo.saleMode === 'wholesale_only' || Boolean(dkdInfo.unitName && dkdInfo.unitName !== 'Pièce');
  const isSponsoredItem = Boolean(item._ad_is_sponsored || item.isBoosted || item.is_boosted);

  return (
    <div
      onClick={() => onSelectProduct(item)}
      className={`group rounded-xl border transition-all duration-200 flex flex-col justify-between overflow-hidden cursor-pointer h-full min-w-0 hover:-translate-y-0.5 ${
        isLight
          ? 'bg-white border-stone-200/85 hover:border-purple-300 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.06)] hover:shadow-[0_10px_24px_-10px_rgba(124,58,237,0.16)]'
          : 'bg-[#161126] border-[#A855F7]/20 hover:border-[#C084FC]/55 shadow-[0_4px_14px_-6px_rgba(0,0,0,0.45)]'
      }`}
    >
      <div>
        {/* Zone image studio identique StudyMarket */}
        <div
          className={`relative h-32 sm:h-40 border-b pt-6 pb-2 px-2 flex items-center justify-center overflow-hidden ${
            isLight ? 'bg-[#F5F4F2] border-stone-100' : 'bg-[#1F1836] border-[#A855F7]/15'
          }`}
        >
          <div className="absolute top-1 left-1 z-10 flex flex-col items-start gap-1 max-w-[78%]">
            {isSponsoredItem && (
              <div className="inline-flex items-center px-1.5 py-[2px] rounded bg-slate-900/90 text-white text-[8px] font-bold uppercase tracking-wider border border-white/15">
                Sponsorisé
              </div>
            )}
            {realPromo && (
              <div className="inline-flex items-center px-1.5 py-[2px] rounded bg-rose-600 text-white text-[8.5px] font-black leading-none">
                -{realPromo.discountPct} %
              </div>
            )}
            {item.product_label && (
              <div className="inline-flex items-center px-1.5 py-[2px] rounded bg-[#FF6B00] text-white text-[8px] font-black leading-none truncate max-w-full">
                {item.product_label}
              </div>
            )}
            {hasVideo && (
              <div className="inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded bg-black/75 text-white text-[8px] font-extrabold backdrop-blur-xs">
                <Video className="w-2.5 h-2.5 text-orange-400" />
                <span>Vidéo</span>
              </div>
            )}
          </div>

          {isOutOfStock ? (
            <div className="absolute bottom-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[8px] font-black uppercase">
              Rupture
            </div>
          ) : dkdInfo.saleMode === 'wholesale_only' ? (
            <div className="absolute bottom-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded bg-red-600 text-white text-[8px] font-black uppercase tracking-wide">
              EN GROS{dkdInfo.wholesaleMinOrder > 1 ? ` · Min ${dkdInfo.wholesaleMinOrder}` : ''}
            </div>
          ) : dkdInfo.saleMode === 'normal_with_wholesale' ? (
            <div className="absolute bottom-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded bg-blue-600/95 text-white text-[8px] font-black">
              Détail &amp; Gros
            </div>
          ) : null}

          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(item.id);
              }}
              className={`absolute top-1.5 right-1.5 z-10 w-7 h-7 rounded-lg border flex items-center justify-center transition cursor-pointer ${
                isLight
                  ? 'bg-white/95 border-stone-200 text-stone-500 hover:text-rose-500'
                  : 'bg-[#140F24]/90 border-[#A855F7]/25 text-[#C4B5FD] hover:text-rose-400'
              }`}
              title={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            >
              <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>
          )}

          {imgUrl ? (
            <img
              src={imgUrl}
              alt={item.title}
              loading="lazy"
              className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <Package className={`w-9 h-9 ${isLight ? 'text-stone-300' : 'text-[#6D5F8A]'}`} />
          )}

          {onToggleCart && (
            <button
              type="button"
              disabled={isOutOfStock && !isInCart}
              onClick={(e) => {
                e.stopPropagation();
                if (isOutOfStock && !isInCart) return;
                onToggleCart(item);
              }}
              className={`absolute bottom-1.5 right-1.5 z-10 w-7 h-7 rounded-lg flex items-center justify-center shadow-sm transition cursor-pointer active:scale-90 disabled:opacity-40 ${
                isInCart
                  ? 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/40'
                  : isLight
                  ? 'bg-white/95 border border-stone-200 text-stone-900 hover:bg-emerald-50 hover:text-emerald-700'
                  : 'bg-[#140F24]/90 border border-[#A855F7]/30 text-white hover:bg-emerald-500/20 hover:text-emerald-300'
              }`}
              title={isInCart ? 'Retirer du panier' : 'Ajouter au panier'}
            >
              {isInCart ? <Check className="w-3.5 h-3.5 stroke-[2.6]" /> : <ShoppingCart className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {/* Texte produit */}
        <div className="p-2.5 space-y-1">
          <h3
            className={`text-xs font-bold line-clamp-2 leading-snug min-h-[32px] ${
              isLight ? 'text-stone-950' : 'text-white'
            }`}
            title={item.title}
          >
            {item.title}
          </h3>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (sellerId && onVisitShop) {
                onVisitShop({ id: sellerId, name: sellerName });
              }
            }}
            className={`flex items-center gap-1 min-w-0 max-w-full text-[10.5px] font-medium text-left cursor-pointer ${
              isLight ? 'text-stone-500 hover:text-stone-950' : 'text-[#B4A7CF] hover:text-white'
            }`}
            title={`Visiter la boutique ${sellerName}${isShopVerified ? ' · Certifiée' : ''}`}
          >
            <Store className="w-3 h-3 text-blue-500 shrink-0" />
            <span className="truncate min-w-0">{sellerName}</span>
            {isShopVerified && (
              <BadgeCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" aria-label="Boutique certifiée" />
            )}
          </button>

          {realReviewsCount > 0 && (
            <div className="flex items-center gap-1 pt-0.5">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`w-2.5 h-2.5 ${
                      s <= Math.round(realAvgRating)
                        ? 'fill-amber-400 text-amber-400'
                        : isLight
                        ? 'text-stone-300'
                        : 'text-[#443860]'
                    }`}
                  />
                ))}
              </div>
              <span className={`text-[10px] font-semibold ${isLight ? 'text-stone-500' : 'text-[#A79BC2]'}`}>
                {realAvgRating.toFixed(1)} ({realReviewsCount})
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Prix + Variantes + Boutons Discuter & Commander */}
      <div className="px-2.5 pb-2.5 pt-0 space-y-1.5">
        <div>
          <div className="flex items-baseline gap-1 flex-wrap">
            <span className={`text-sm font-black ${isLight ? 'text-stone-950' : 'text-white'}`}>
              {item.price}
            </span>
            {showUnitSuffix && (
              <span className={`text-[9.5px] font-bold ${isLight ? 'text-stone-500' : 'text-[#A79BC2]'}`}>
                /{dkdInfo.unitAbbr}
              </span>
            )}
            {oldPrice && dkdInfo.saleMode !== 'wholesale_only' && (
              <span className="text-[10px] text-stone-400 line-through font-medium">{oldPrice}</span>
            )}
          </div>

          {dkdInfo.saleMode === 'normal_with_wholesale' && dkdInfo.wholesaleMinPrice > 0 && (
            <div className="text-[9.5px] font-extrabold text-blue-500 truncate mt-0.5">
              Gros dès {dkdInfo.wholesaleMinPrice.toLocaleString('fr-FR')} {currSym}/{dkdInfo.wholesaleUnitAbbr}
              {dkdInfo.wholesaleMinOrder > 1 ? ` (min. ${dkdInfo.wholesaleMinOrder})` : ''}
            </div>
          )}

          {dkdInfo.saleMode === 'wholesale_only' && (
            <div className="text-[9.5px] font-extrabold text-rose-500 truncate mt-0.5">
              Min. {dkdInfo.wholesaleMinOrder} {dkdInfo.wholesaleUnitAbbr}
              {dkdInfo.hasTiers ? ' · Paliers dégressifs' : ''}
            </div>
          )}

          <ProductCardVariantStrip dkdInfo={dkdInfo} />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChatSeller(item);
            }}
            className={`py-1.5 px-2 rounded-lg border font-bold text-[10.5px] active:scale-[0.98] transition cursor-pointer flex items-center justify-center gap-1 shrink-0 ${
              isLight
                ? 'border-stone-300 bg-white hover:border-purple-400 text-stone-900'
                : 'border-[#A855F7]/35 bg-[#1F1733] hover:border-[#E879F9] text-white'
            }`}
            title={`Discuter avec ${sellerName}`}
          >
            <MessageCircle className="w-3 h-3 text-[#C026D3] dark:text-[#E879F9] shrink-0" />
            <span>Discuter</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOrderProduct(item);
            }}
            className="flex-1 min-w-0 py-1.5 px-2 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] text-white font-bold text-[10.5px] active:scale-[0.98] transition cursor-pointer flex items-center justify-center"
          >
            <span className="truncate">Commander</span>
          </button>
        </div>
      </div>
    </div>
  );
};
