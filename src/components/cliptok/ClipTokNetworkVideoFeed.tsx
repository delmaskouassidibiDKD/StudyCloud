import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Eye,
  Flame,
  Loader2,
  MessageCircle,
  Package,
  Play,
  Share2,
  ShoppingBag,
  Sparkles,
  Store,
  Users,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { StudyCloudAPI } from '../../services/api';
import { mapApiRowToMarketplaceProduct } from '../../utils/mapMarketplaceProduct';
import type { MarketplaceProductItem } from '../MarketplaceStorefront';

export interface ClipTokVideoShopItem {
  id: string;
  shop_name: string;
  shop_category?: string;
  shop_avatar_url?: string;
  shop_banner_url?: string;
  shop_description?: string;
  shop_phone?: string;
  city?: string;
  country?: string;
  theme_accent?: string;
  is_verified?: number;
  product_count?: number;
  subscriber_count?: number;
  video_count?: number;
  latest_thumbnail?: string;
  has_active_ad?: boolean;
}

export interface ClipTokVideoFeedRow {
  id: string;
  has_linked_product?: boolean;
  seller_id: string;
  shop_name?: string;
  shop_avatar_url?: string;
  shop_is_verified?: number;
  shop_subscriber_count?: number;
  shop_city?: string;
  shop_country?: string;
  seller_phone?: string;
  title: string;
  description?: string;
  price?: string;
  currency?: string;
  image_urls_json?: string;
  video_url: string;
  thumbnail_url?: string;
  video_entry_id?: string;
  seller_video_id?: string;
  video_title?: string;
  video_description?: string;
  video_duration_sec?: number;
  video_views?: number;
  is_boosted?: number;
  _ad_is_sponsored?: boolean;
  _ad_campaign_id?: string;
  [key: string]: any;
}

interface ClipTokNetworkVideoFeedProps {
  videos: ClipTokVideoFeedRow[];
  videoShops: ClipTokVideoShopItem[];
  selectedShopId: string | null;
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  isLight: boolean;
  myUserId: string;
  followedSellerIds: string[];
  onSelectShopFilter: (sellerId: string | null) => void;
  onLoadMore: () => void;
  onOpenShopStorefront: (shop: { id: string; name: string }) => void;
  onChatWithShop: (shop: {
    id: string;
    name: string;
    avatar: string;
    phone: string;
    product?: MarketplaceProductItem;
  }) => void;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onOrderProduct: (item: MarketplaceProductItem) => void;
  onToggleFollow: (sellerId: string) => Promise<{ isFollowing: boolean; subscriberCount?: number } | void>;
  triggerToast?: (msg: string) => void;
}

function extractFirstProductImage(row: ClipTokVideoFeedRow): string {
  if (row.image_urls_json) {
    try {
      const arr = typeof row.image_urls_json === 'string' ? JSON.parse(row.image_urls_json) : row.image_urls_json;
      if (Array.isArray(arr) && arr[0]) return String(arr[0]);
    } catch {}
  }
  return row.thumbnail_url || '';
}

function formatPriceDisplay(row: ClipTokVideoFeedRow): string {
  const raw = String(row.price || '').trim();
  if (!raw) return '';
  if (/[a-zA-Z€$£]/.test(raw)) return raw;
  const num = Number(raw.replace(/\s+/g, '').replace(',', '.'));
  if (!isNaN(num) && num > 0) {
    return `${num.toLocaleString('fr-FR')} ${row.currency || 'FCFA'}`;
  }
  return `${raw} ${row.currency || 'FCFA'}`;
}

interface VideoSlideProps {
  row: ClipTokVideoFeedRow;
  isActive: boolean;
  isMuted: boolean;
  myUserId: string;
  isFollowed: boolean;
  liveSubCount: number;
  onToggleMute: () => void;
  onOpenShopStorefront: (shop: { id: string; name: string }) => void;
  onChatWithShop: (row: ClipTokVideoFeedRow, prod?: MarketplaceProductItem) => void;
  onSelectProduct: (prod: MarketplaceProductItem) => void;
  onOrderProduct: (prod: MarketplaceProductItem) => void;
  onFollowClick: (sellerId: string) => void;
  onShareClick: (row: ClipTokVideoFeedRow) => void;
}

const FacebookStyleVideoSlide: React.FC<VideoSlideProps> = ({
  row,
  isActive,
  isMuted,
  myUserId,
  isFollowed,
  liveSubCount,
  onToggleMute,
  onOpenShopStorefront,
  onChatWithShop,
  onSelectProduct,
  onOrderProduct,
  onFollowClick,
  onShareClick,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackedViewRef = useRef(false);
  const [isPausedManual, setIsPausedManual] = useState(false);
  const [progressPct, setProgressPct] = useState(0);

  const productObj = React.useMemo(() => mapApiRowToMarketplaceProduct(row), [row]);
  const productThumb = extractFirstProductImage(row);
  const priceText = formatPriceDisplay(row);
  const shopName = String(row.shop_name || row.seller_name || 'Boutique StudyMarket');
  const isVerified = Number(row.shop_is_verified || 0) === 1;
  const isSponsored = Boolean(row._ad_is_sponsored || Number(row.is_boosted || 0) === 1);
  const canOrder = row.has_linked_product !== false && Boolean(priceText);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (isActive && !isPausedManual) {
      vid.play().catch(() => {});
      if (!trackedViewRef.current) {
        trackedViewRef.current = true;
        if (row.seller_video_id) {
          StudyCloudAPI.trackShopVideoView(row.seller_video_id).catch(() => {});
        }
        if (myUserId && row.id && !String(row.id).startsWith('sv_')) {
          StudyCloudAPI.trackProductInteraction(myUserId, row.id, 'view').catch(() => {});
        }
      }
    } else {
      vid.pause();
    }
  }, [isActive, isPausedManual, row.seller_video_id, row.id, myUserId]);

  useEffect(() => {
    if (!isActive) setIsPausedManual(false);
  }, [isActive]);

  const handleTogglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      setIsPausedManual(false);
      vid.play().catch(() => {});
    } else {
      setIsPausedManual(true);
      vid.pause();
    }
  };

  return (
    <div className="relative w-full h-full snap-start shrink-0 bg-[#07050C] flex items-center justify-center overflow-hidden select-none">
      {/* Fond flouté ambiant pour vidéos verticales ou horizontales */}
      {(productThumb || row.shop_avatar_url) && (
        <img
          src={productThumb || row.shop_avatar_url}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-3xl opacity-30 pointer-events-none"
        />
      )}

      {/* Lecteur vidéo principal (clic = pause/lecture) */}
      <video
        ref={videoRef}
        src={row.video_url}
        poster={row.thumbnail_url || productThumb || undefined}
        playsInline
        loop
        muted={isMuted}
        preload={isActive ? 'auto' : 'metadata'}
        onClick={handleTogglePlay}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration > 0) {
            setProgressPct(Math.min(100, (el.currentTime / el.duration) * 100));
          }
        }}
        className="relative z-10 w-full h-full max-w-[540px] object-contain sm:object-cover cursor-pointer"
      />

      {/* Indicateur Pause central */}
      {isPausedManual && (
        <button
          type="button"
          onClick={handleTogglePlay}
          className="absolute z-20 w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/25 text-white flex items-center justify-center shadow-2xl cursor-pointer"
          aria-label="Reprendre la vidéo"
        >
          <Play className="w-8 h-8 fill-white ml-1" />
        </button>
      )}

      {/* Dégradé inférieur pour lisibilité parfaite */}
      <div className="absolute inset-x-0 bottom-0 h-[52%] bg-gradient-to-t from-black/95 via-black/55 to-transparent pointer-events-none z-10" />

      {/* Bouton Son / Muet en haut à droite */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleMute();
        }}
        className="absolute top-16 right-3 sm:right-5 z-30 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 text-white flex items-center justify-center backdrop-blur-md transition cursor-pointer"
        title={isMuted ? 'Activer le son' : 'Couper le son'}
      >
        {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </button>

      {/* Colonne d'actions flottantes à droite (style Facebook Reels / Watch) */}
      <div className="absolute right-3 sm:right-5 bottom-[148px] sm:bottom-[156px] z-30 flex flex-col items-center gap-3.5">
        {/* Avatar boutique + bouton S'abonner rapide */}
        <div className="relative flex flex-col items-center">
          <button
            type="button"
            onClick={() => onOpenShopStorefront({ id: row.seller_id, name: shopName })}
            className="w-11 h-11 rounded-full p-[2px] bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] shadow-lg cursor-pointer"
            title={`Voir la boutique ${shopName}`}
          >
            <div className="w-full h-full rounded-full overflow-hidden bg-[#181229] text-white font-black text-xs flex items-center justify-center">
              {row.shop_avatar_url ? (
                <img src={row.shop_avatar_url} alt={shopName} className="w-full h-full object-cover" />
              ) : (
                shopName.slice(0, 2).toUpperCase()
              )}
            </div>
          </button>
          {row.seller_id !== myUserId && (
            <button
              type="button"
              onClick={() => onFollowClick(row.seller_id)}
              className={`-mt-2.5 w-5 h-5 rounded-full border-2 border-black flex items-center justify-center text-white text-[10px] font-black shadow cursor-pointer ${
                isFollowed ? 'bg-emerald-500' : 'bg-[#EC4899]'
              }`}
              title={isFollowed ? 'Abonné' : "S'abonner à cette boutique"}
            >
              {isFollowed ? <Check className="w-3 h-3 stroke-[3]" /> : '+'}
            </button>
          )}
        </div>

        {/* Discuter */}
        <button
          type="button"
          onClick={() => onChatWithShop(row, productObj || undefined)}
          className="flex flex-col items-center gap-1 text-white cursor-pointer group"
        >
          <span className="w-10 h-10 rounded-full bg-black/55 group-hover:bg-[#C026D3] border border-white/20 backdrop-blur-md flex items-center justify-center transition">
            <MessageCircle className="w-4.5 h-4.5" />
          </span>
          <span className="text-[10px] font-bold drop-shadow">Discuter</span>
        </button>

        {/* Boutique */}
        <button
          type="button"
          onClick={() => onOpenShopStorefront({ id: row.seller_id, name: shopName })}
          className="flex flex-col items-center gap-1 text-white cursor-pointer group"
        >
          <span className="w-10 h-10 rounded-full bg-black/55 group-hover:bg-orange-500 border border-white/20 backdrop-blur-md flex items-center justify-center transition">
            <Store className="w-4.5 h-4.5" />
          </span>
          <span className="text-[10px] font-bold drop-shadow">Boutique</span>
        </button>

        {/* Partager */}
        <button
          type="button"
          onClick={() => onShareClick(row)}
          className="flex flex-col items-center gap-1 text-white cursor-pointer group"
        >
          <span className="w-10 h-10 rounded-full bg-black/55 group-hover:bg-white/25 border border-white/20 backdrop-blur-md flex items-center justify-center transition">
            <Share2 className="w-4 h-4" />
          </span>
          <span className="text-[10px] font-bold drop-shadow">Partager</span>
        </button>
      </div>

      {/* Overlay inférieur : Infos boutique + Carte Produit Associé (Image + Prix + Discuter / Commander) */}
      <div className="absolute inset-x-0 bottom-0 z-20 px-3 sm:px-5 pb-4 pt-2 max-w-[600px] mx-auto space-y-2.5">
        <div className="pr-14 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {isSponsored && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-600 text-white text-[9.5px] font-black uppercase tracking-wide shadow">
                <Flame className="w-2.5 h-2.5" />
                <span>Sponsorisé</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => onOpenShopStorefront({ id: row.seller_id, name: shopName })}
              className="inline-flex items-center gap-1 text-white hover:underline cursor-pointer"
            >
              <span className="text-sm font-black drop-shadow">{shopName}</span>
              {isVerified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
            </button>
            <span className="text-[11px] font-semibold text-white/75">
              • {liveSubCount.toLocaleString('fr-FR')} abonné{liveSubCount > 1 ? 's' : ''}
            </span>
            {Number(row.video_views || 0) > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[10.5px] text-white/70">
                <Eye className="w-3 h-3" />
                {Number(row.video_views).toLocaleString('fr-FR')}
              </span>
            )}
          </div>

          <p className="text-xs text-white/90 font-medium line-clamp-2 leading-snug drop-shadow">
            {row.video_title || row.title}
            {row.video_description ? ` — ${row.video_description}` : ''}
          </p>
        </div>

        {/* CARTE PRODUIT ASSOCIÉ EN BAS (Image du produit + Prix + Commander & Discuter) */}
        <div className="rounded-2xl bg-[#140F22]/90 backdrop-blur-xl border border-[#C084FC]/35 p-2.5 shadow-2xl flex items-center gap-3">
          <button
            type="button"
            onClick={() => productObj && canOrder && onSelectProduct(productObj)}
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-white/95 p-1 flex items-center justify-center overflow-hidden shrink-0 cursor-pointer shadow-md"
          >
            {productThumb ? (
              <img src={productThumb} alt={row.title} className="w-full h-full object-contain" />
            ) : (
              <Package className="w-6 h-6 text-slate-400" />
            )}
          </button>

          <div
            onClick={() => productObj && canOrder && onSelectProduct(productObj)}
            className="flex-1 min-w-0 cursor-pointer"
          >
            <div className="text-xs sm:text-[13px] font-extrabold text-white line-clamp-1">
              {row.title}
            </div>
            {priceText ? (
              <div className="text-sm sm:text-base font-black text-[#FBBF24] mt-0.5 leading-tight">
                {priceText}
              </div>
            ) : (
              <div className="text-[11px] font-bold text-[#E879F9] mt-0.5">Découvrir la boutique</div>
            )}
            {row.shop_city && (
              <div className="text-[10px] text-[#C4B5FD]/80 truncate mt-0.5">{row.shop_city}</div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onChatWithShop(row, productObj || undefined)}
              className="px-2.5 py-2 rounded-xl bg-[#271D42] hover:bg-[#352659] border border-[#C084FC]/40 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer active:scale-95"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#E879F9]" />
              <span>Discuter</span>
            </button>

            {canOrder && productObj ? (
              <button
                type="button"
                onClick={() => onOrderProduct(productObj)}
                className="px-3 py-2 rounded-xl bg-[#EA580C] hover:bg-[#D94E08] text-white text-[11px] font-black flex items-center justify-center gap-1 shadow-md cursor-pointer active:scale-95"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Commander</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenShopStorefront({ id: row.seller_id, name: shopName })}
                className="px-3 py-2 rounded-xl bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[11px] font-black cursor-pointer"
              >
                Boutique
              </button>
            )}
          </div>
        </div>

        {/* Barre de progression vidéo discrète tout en bas */}
        <div className="w-full h-1 rounded-full bg-white/20 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#A855F7] via-[#D946EF] to-[#F97316] transition-[width] duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    </div>
  );
};

/**
 * Flux vidéo continu style Facebook Watch / Reels pour le menu Réseau de ClipTok :
 * - Par défaut : Suggestions & Recommandés (mettant en avant les publicités / produits boostés)
 * - Au clic sur une boutique vidéo : flux continu des produits vidéo de cette boutique
 */
export const ClipTokNetworkVideoFeed: React.FC<ClipTokNetworkVideoFeedProps> = ({
  videos,
  videoShops,
  selectedShopId,
  loading,
  hasMore,
  loadingMore,
  isLight,
  myUserId,
  followedSellerIds,
  onSelectShopFilter,
  onLoadMore,
  onOpenShopStorefront,
  onChatWithShop,
  onSelectProduct,
  onOrderProduct,
  onToggleFollow,
  triggerToast,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [subOverrides, setSubOverrides] = useState<Record<string, number>>({});

  const selectedShop = selectedShopId ? videoShops.find((s) => s.id === selectedShopId) || null : null;

  useEffect(() => {
    setActiveIndex(0);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [selectedShopId]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || el.clientHeight <= 0) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx !== activeIndex && idx >= 0 && idx < videos.length) {
      setActiveIndex(idx);
    }
    if (hasMore && !loadingMore && idx >= videos.length - 3) {
      onLoadMore();
    }
  };

  const handleFollowShop = async (sellerId: string) => {
    const res = await onToggleFollow(sellerId);
    if (res && typeof res.subscriberCount === 'number') {
      setSubOverrides((prev) => ({ ...prev, [sellerId]: res.subscriberCount! }));
    }
  };

  const handleShareVideo = async (row: ClipTokVideoFeedRow) => {
    const shareText = `${row.title} — ${formatPriceDisplay(row)} chez ${row.shop_name || 'StudyMarket'} sur ClipTok Business`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: row.title, text: shareText });
        return;
      }
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        triggerToast?.('Lien/infos produit copiés pour partage !');
      }
    } catch {}
  };

  return (
    <div className="relative w-full h-full bg-[#07050C] overflow-hidden flex flex-col">
      {/* Bandeau supérieur flottant : Suggestions / Boutique active + barre rapide mobile */}
      <div className="absolute top-0 inset-x-0 z-30 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-3 sm:px-5 pt-3 pb-4 pointer-events-none">
        <div className="flex items-center justify-between gap-2 pointer-events-auto">
          {selectedShopId ? (
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => onSelectShopFilter(null)}
                className="px-2.5 py-1.5 rounded-full bg-black/60 hover:bg-black/85 border border-white/20 text-white text-[11px] font-extrabold flex items-center gap-1 backdrop-blur-md cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Suggestions</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenShopStorefront({
                    id: selectedShopId,
                    name: selectedShop?.shop_name || videos[0]?.shop_name || 'Boutique',
                  })
                }
                className="flex items-center gap-1.5 min-w-0 px-2.5 py-1 rounded-full bg-black/55 border border-white/15 text-white backdrop-blur-md cursor-pointer"
              >
                <span className="text-xs font-extrabold truncate">
                  {selectedShop?.shop_name || videos[0]?.shop_name || 'Boutique'}
                </span>
                {Number(selectedShop?.is_verified || videos[0]?.shop_is_verified || 0) === 1 && (
                  <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                )}
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 border border-[#C084FC]/40 text-white text-xs font-extrabold backdrop-blur-md">
              <Sparkles className="w-3.5 h-3.5 text-[#E879F9]" />
              <span>Suggestions &amp; Publicités</span>
            </div>
          )}

          {videos.length > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-black/55 border border-white/15 text-white/85 text-[10.5px] font-bold backdrop-blur-md shrink-0">
              {Math.min(activeIndex + 1, videos.length)} / {videos.length}
            </span>
          )}
        </div>

        {/* Sélecteur horizontal des boutiques vidéo sur mobile */}
        {videoShops.length > 0 && (
          <div className="md:hidden flex items-center gap-2 overflow-x-auto no-scrollbar pt-2.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => onSelectShopFilter(null)}
              className={`px-3 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                !selectedShopId
                  ? 'bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white border-transparent'
                  : 'bg-black/55 text-white/85 border-white/20'
              }`}
            >
              ✨ Pour vous
            </button>
            {videoShops.map((sh) => {
              const active = selectedShopId === sh.id;
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => onSelectShopFilter(sh.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap border flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
                    active
                      ? 'bg-white text-slate-950 border-white'
                      : 'bg-black/55 text-white border-white/20'
                  }`}
                >
                  {sh.shop_avatar_url && (
                    <img src={sh.shop_avatar_url} alt={sh.shop_name} className="w-4 h-4 rounded-full object-cover" />
                  )}
                  <span className="max-w-[110px] truncate">{sh.shop_name}</span>
                  <span className="text-[9.5px] opacity-70">({sh.video_count || 1})</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Flux vertical continu snap-y */}
      {loading && videos.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-white/80">
          <Loader2 className="w-8 h-8 animate-spin text-[#D946EF]" />
          <span className="text-xs font-bold">Chargement du flux vidéo StudyMarket...</span>
        </div>
      ) : videos.length === 0 ? (
        <div
          className={`flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 ${
            isLight ? 'bg-[#F7F5FC] text-slate-800' : 'bg-[#0C0815] text-white'
          }`}
        >
          <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#A855F7]/25 to-[#EC4899]/25 border border-[#C084FC]/40 flex items-center justify-center text-[#E879F9]">
            <Video className="w-8 h-8" />
          </div>
          <h3 className="text-base font-black">Aucune vidéo produit disponible</h3>
          <p className="text-xs opacity-70 max-w-sm leading-relaxed">
            Dès qu&apos;une boutique associe une vidéo de démonstration à ses produits, elle apparaîtra automatiquement ici dans le flux continu.
          </p>
          {selectedShopId && (
            <button
              type="button"
              onClick={() => onSelectShopFilter(null)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-xs font-extrabold cursor-pointer"
            >
              Revenir aux Suggestions
            </button>
          )}
        </div>
      ) : (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
        >
          {videos.map((row, idx) => (
            <FacebookStyleVideoSlide
              key={`${row.video_entry_id || row.id}-${idx}`}
              row={row}
              isActive={idx === activeIndex}
              isMuted={isMuted}
              myUserId={myUserId}
              isFollowed={followedSellerIds.includes(row.seller_id)}
              liveSubCount={
                subOverrides[row.seller_id] !== undefined
                  ? subOverrides[row.seller_id]
                  : Number(row.shop_subscriber_count || 0)
              }
              onToggleMute={() => setIsMuted((m) => !m)}
              onOpenShopStorefront={onOpenShopStorefront}
              onChatWithShop={(r, prod) =>
                onChatWithShop({
                  id: r.seller_id,
                  name: r.shop_name || r.seller_name || 'Boutique',
                  avatar: r.shop_avatar_url || '',
                  phone: r.seller_phone || '',
                  product: prod,
                })
              }
              onSelectProduct={onSelectProduct}
              onOrderProduct={onOrderProduct}
              onFollowClick={handleFollowShop}
              onShareClick={handleShareVideo}
            />
          ))}
        </div>
      )}
    </div>
  );
};
