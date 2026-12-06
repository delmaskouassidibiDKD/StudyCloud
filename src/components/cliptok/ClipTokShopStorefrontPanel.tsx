import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  Check,
  Eye,
  FileText,
  Loader2,
  MapPin,
  Megaphone,
  MessageCircle,
  Package,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Store,
  Tag,
  Users,
  Video,
  X,
} from 'lucide-react';
import { StudyCloudAPI } from '../../services/api';
import { mapApiRowToMarketplaceProduct } from '../../utils/mapMarketplaceProduct';
import type { MarketplaceProductItem } from '../MarketplaceStorefront';
import { ClipTokMarketProductCard, getClipTokProductImage } from './ClipTokMarketProductCard';

function getAccentContrastText(hex?: string): string {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.65 ? '#0f172a' : '#ffffff';
}

function isVeryLightAccent(hex?: string): boolean {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.8;
}

interface ClipTokShopStorefrontPanelProps {
  shopId: string;
  initialShopName?: string;
  myUserId: string;
  isLight: boolean;
  cartItemIds: string[];
  wishlistIds: string[];
  followedSellerIds: string[];
  isFavoriteShop?: boolean;
  sessionSeed: string;
  onBack: () => void;
  onChatWithShop: (shop: {
    id: string;
    name: string;
    avatar: string;
    phone: string;
    product?: MarketplaceProductItem;
  }) => void;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onOrderProduct: (item: MarketplaceProductItem) => void;
  onToggleCart: (item: MarketplaceProductItem) => void;
  onToggleFavorite: (productId: string) => void;
  onToggleFavoriteShop?: (shopId: string) => void;
  onToggleFollow: (sellerId: string) => Promise<{ isFollowing: boolean; subscriberCount?: number } | void>;
  onOpenShopVideoFeed?: (sellerId: string) => void;
}

/**
 * Vitrine complète d'une boutique StudyMarket ouverte DIRECTEMENT DANS ClipTok Business :
 * - Bannière, logo, badge certifié, nombre d'abonnés RÉEL D1 + bouton S'abonner / Abonné
 * - Description, politiques, actualités, vidéos produits, catégories boutique, recherche interne
 * - Grille carrée des produits classés selon le même algorithme StudyMarket + achat/commande DANS ClipTok
 */
export const ClipTokShopStorefrontPanel: React.FC<ClipTokShopStorefrontPanelProps> = ({
  shopId,
  initialShopName = 'Boutique',
  myUserId,
  isLight,
  cartItemIds,
  wishlistIds,
  followedSellerIds,
  isFavoriteShop = false,
  sessionSeed,
  onBack,
  onChatWithShop,
  onSelectProduct,
  onOrderProduct,
  onToggleCart,
  onToggleFavorite,
  onToggleFavoriteShop,
  onToggleFollow,
  onOpenShopVideoFeed,
}) => {
  const [profile, setProfile] = useState<any | null>(null);
  const [products, setProducts] = useState<MarketplaceProductItem[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [videos, setVideos] = useState<any[]>([]);
  const [shopCategories, setShopCategories] = useState<{ id: string; name: string }[]>([]);
  const [selectedCatId, setSelectedCatId] = useState<string>('all');
  const [saleModeFilter, setSaleModeFilter] = useState<'all' | 'retail' | 'wholesale'>('all');
  const [sortMode, setSortMode] = useState<'recommended' | 'price_asc' | 'price_desc' | 'popular' | 'rating_desc' | 'recent'>('recommended');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [liveSubscriberCount, setLiveSubscriberCount] = useState<number | null>(null);
  const [activeVideoModal, setActiveVideoModal] = useState<any | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Chargement initial D1 de la boutique (profil + abonnés + annonces + vidéos + catégories)
  useEffect(() => {
    let alive = true;
    setProfile(null);
    setLiveSubscriberCount(null);
    setSelectedCatId('all');
    setSaleModeFilter('all');
    setSortMode('recommended');
    setSearchTerm('');

    Promise.all([
      StudyCloudAPI.getShopProfile(shopId).catch(() => null),
      StudyCloudAPI.getShopAnnouncements(shopId).catch(() => null),
      StudyCloudAPI.getShopVideos(shopId).catch(() => null),
      StudyCloudAPI.getMarketplaceCategories(shopId).catch(() => null),
    ]).then(([profRes, annRes, vidRes, catRes]) => {
      if (!alive) return;
      if (profRes?.success && profRes.data) {
        setProfile(profRes.data);
        setLiveSubscriberCount(Number(profRes.data.subscriber_count || 0));
      }
      if (annRes?.success && Array.isArray(annRes.announcements)) {
        setAnnouncements(annRes.announcements);
      } else {
        setAnnouncements([]);
      }
      if (vidRes?.success && Array.isArray(vidRes.videos)) {
        setVideos(vidRes.videos);
      } else {
        setVideos([]);
      }
      if (catRes?.success && Array.isArray(catRes.shopCategories)) {
        setShopCategories(
          catRes.shopCategories
            .filter((c: any) => String(c.seller_id) === String(shopId))
            .map((c: any) => ({ id: String(c.id), name: String(c.name || '') }))
            .filter((c: any) => c.name)
        );
      } else {
        setShopCategories([]);
      }
    });

    return () => {
      alive = false;
    };
  }, [shopId]);

  // Chargement des produits de la boutique avec le MÊME algorithme StudyMarket + filtres en gros/unité + tri D1
  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setPage(1);
      StudyCloudAPI.getProducts({
        sellerId: shopId,
        userId: myUserId || undefined,
        sessionSeed,
        search: searchTerm.trim() || undefined,
        saleMode: saleModeFilter !== 'all' ? saleModeFilter : undefined,
        sort: sortMode,
        page: 1,
        limit: 20,
      })
        .then((res) => {
          if (!alive) return;
          if (res?.success && Array.isArray(res.data)) {
            setProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
            setHasMore(Boolean(res.pagination?.hasMore));
          } else {
            setProducts([]);
            setHasMore(false);
          }
        })
        .catch(() => {
          if (alive) {
            setProducts([]);
            setHasMore(false);
          }
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, searchTerm ? 220 : 0);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [shopId, searchTerm, myUserId, sessionSeed, saleModeFilter, sortMode]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    const nextPage = page + 1;
    try {
      const res = await StudyCloudAPI.getProducts({
        sellerId: shopId,
        userId: myUserId || undefined,
        sessionSeed,
        search: searchTerm.trim() || undefined,
        saleMode: saleModeFilter !== 'all' ? saleModeFilter : undefined,
        sort: sortMode,
        page: nextPage,
        limit: 20,
      });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean);
        setProducts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
        });
        setPage(nextPage);
        setHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setHasMore(false);
      }
    } catch {
      setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  }, [loading, loadingMore, hasMore, page, shopId, myUserId, sessionSeed, searchTerm, saleModeFilter, sortMode]);

  useEffect(() => {
    if (!sentinelRef.current || !hasMore || loading || loadingMore) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { threshold: 0.1, rootMargin: '200px' }
    );
    obs.observe(sentinelRef.current);
    return () => obs.disconnect();
  }, [hasMore, loading, loadingMore, loadMore]);

  const resolvedShop = useMemo(() => {
    const hoursText = (() => {
      const rawH = profile?.hours_json;
      if (!rawH) return '';
      try {
        const parsed = typeof rawH === 'string' ? JSON.parse(rawH) : rawH;
        return String(parsed?.text || '').trim();
      } catch {
        return '';
      }
    })();

    const specialties = (() => {
      const raw = Array.isArray(profile?.shop_specialties) ? profile.shop_specialties : [];
      const cleaned = Array.from(new Set(raw.map((s: any) => String(s || '').trim()).filter(Boolean))).slice(0, 5) as string[];
      if (cleaned.length > 0) return cleaned;
      const fb = String(profile?.shop_category || '').trim();
      return fb ? [fb] : [];
    })();

    return {
      id: shopId,
      name: String(profile?.shop_name || initialShopName || 'Boutique StudyMarket'),
      avatar: String(profile?.shop_avatar_url || ''),
      bannerUrl: String(profile?.shop_banner_url || ''),
      bannerFitMode: profile?.banner_fit_mode === 'reduced' ? ('reduced' as const) : ('full' as const),
      bannerPosY: Number(profile?.banner_pos_y ?? 50),
      phone: String(profile?.shop_phone || profile?.shop_whatsapp || ''),
      city: String(profile?.city || ''),
      country: String(profile?.country || ''),
      hoursText,
      specialties,
      description: String(profile?.shop_description || ''),
      returnPolicy: String(profile?.return_policy || ''),
      termsOfSale: String(profile?.terms_of_sale || ''),
      promoBannerText: String(profile?.promo_banner_text || ''),
      themeAccent: String(profile?.theme_accent || '#EA580C'),
      isVerified: Number(profile?.is_verified || 0) === 1,
      subscriberCount: liveSubscriberCount !== null ? liveSubscriberCount : Number(profile?.subscriber_count || 0),
      isFollowed: followedSellerIds.includes(shopId),
    };
  }, [profile, shopId, initialShopName, liveSubscriberCount, followedSellerIds]);

  const ownCategories = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const c of shopCategories) {
      map.set(c.id, { id: c.id, name: c.name, count: 0 });
    }
    for (const p of products) {
      const cid = String(p.shop_category_id || '').trim();
      const cname = String(p.shop_category_name || '').trim();
      if (cid && cname) {
        const cur = map.get(cid);
        if (cur) cur.count += 1;
        else map.set(cid, { id: cid, name: cname, count: 1 });
      }
    }
    return Array.from(map.values()).filter((c) => c.count > 0 || shopCategories.some((sc) => sc.id === c.id));
  }, [shopCategories, products]);

  const displayedProducts = useMemo(() => {
    let list = selectedCatId === 'all' ? products : products.filter((p) => String(p.shop_category_id || '') === selectedCatId);
    if (saleModeFilter === 'wholesale') {
      list = list.filter(
        (p) =>
          p.sale_mode === 'wholesale_only' ||
          p.sale_mode === 'normal_with_wholesale' ||
          Number(p.wholesale_price || 0) > 0 ||
          (Array.isArray(p.tiered_pricing) && p.tiered_pricing.length > 0)
      );
    } else if (saleModeFilter === 'retail') {
      list = list.filter((p) => p.sale_mode !== 'wholesale_only');
    }
    return list;
  }, [products, selectedCatId, saleModeFilter]);

  const handleFollowClick = async () => {
    if (followBusy || !shopId) return;
    setFollowBusy(true);
    try {
      const res = await onToggleFollow(shopId);
      if (res && typeof res.subscriberCount === 'number') {
        setLiveSubscriberCount(res.subscriberCount);
      } else if (res) {
        setLiveSubscriberCount((prev) =>
          Math.max(0, (prev ?? resolvedShop.subscriberCount) + (res.isFollowing ? 1 : -1))
        );
      }
    } finally {
      setFollowBusy(false);
    }
  };

  const accentColor = resolvedShop.themeAccent || '#EA580C';
  const accentText = getAccentContrastText(accentColor);
  const lightAccent = isVeryLightAccent(accentColor);

  return (
    <div
      className={`flex flex-col h-full w-full overflow-hidden ${
        isLight ? 'bg-[#F7F5FC] text-slate-900' : 'bg-[#0C0815] text-white'
      }`}
    >
      {/* En-tête dédié style ClipTok (identique au niveau de finition du menu Profil) */}
      <header
        className={`px-3 sm:px-5 py-2.5 border-b flex items-center justify-between gap-2.5 shrink-0 backdrop-blur-md z-20 ${
          isLight ? 'bg-white/95 border-purple-200/80' : 'bg-[#120D20]/95 border-[#A855F7]/25'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className={`h-9 px-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95 ${
              isLight
                ? 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-800'
                : 'bg-[#1B142C] hover:bg-[#261D3E] border-[#A855F7]/30 text-[#E9D5FF]'
            }`}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-black truncate">{resolvedShop.name}</span>
              {resolvedShop.isVerified && <BadgeCheck className="w-4 h-4 text-blue-500 shrink-0" />}
            </div>
            <div className={`text-[10.5px] font-semibold truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
              Vitrine StudyMarket • {resolvedShop.subscriberCount.toLocaleString('fr-FR')} abonné
              {resolvedShop.subscriberCount > 1 ? 's' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onToggleFavoriteShop && (
            <button
              type="button"
              onClick={() => onToggleFavoriteShop(shopId)}
              title={isFavoriteShop ? 'Retirer des boutiques favorites' : 'Ajouter aux boutiques favorites'}
              className={`h-8 px-2.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border transition cursor-pointer active:scale-95 ${
                isFavoriteShop
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-500'
                  : isLight
                  ? 'bg-white hover:bg-amber-50 text-slate-600 border-purple-200'
                  : 'bg-[#1E1633] hover:bg-[#291E46] text-[#D8CCF0] border-[#A855F7]/30'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isFavoriteShop ? 'fill-amber-500 text-amber-500' : ''}`} />
              <span className="hidden md:inline">{isFavoriteShop ? 'Favorite' : 'Favori'}</span>
            </button>
          )}

          {shopId !== myUserId && (
            <button
              type="button"
              disabled={followBusy}
              onClick={handleFollowClick}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border transition cursor-pointer active:scale-95 disabled:opacity-50 ${
                resolvedShop.isFollowed
                  ? isLight
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-950 border-white'
                  : isLight
                  ? 'bg-white hover:bg-purple-50 text-purple-700 border-purple-300'
                  : 'bg-[#1E1633] hover:bg-[#291E46] text-[#F5D0FE] border-[#C084FC]/45'
              }`}
            >
              {resolvedShop.isFollowed ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : <Users className="w-3.5 h-3.5" />}
              <span>{resolvedShop.isFollowed ? 'Abonné' : "S'abonner"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onChatWithShop({
                id: shopId,
                name: resolvedShop.name,
                avatar: resolvedShop.avatar,
                phone: resolvedShop.phone,
              })
            }
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Discuter</span>
          </button>
        </div>
      </header>

      {/* Corps défilant identique à la boutique StudyMarket */}
      <div className="flex-1 overflow-y-auto pb-20 md:pb-8">
        {/* Couverture bannière bord à bord */}
        {resolvedShop.bannerUrl && (
          <div className="relative h-36 sm:h-48 lg:h-52 overflow-hidden bg-slate-900">
            {resolvedShop.bannerFitMode === 'reduced' ? (
              <>
                <img
                  src={resolvedShop.bannerUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-80"
                />
                <img
                  src={resolvedShop.bannerUrl}
                  alt={resolvedShop.name}
                  className="relative z-10 w-full h-full object-contain block"
                  style={{ objectPosition: `center ${resolvedShop.bannerPosY}%` }}
                />
              </>
            ) : (
              <img
                src={resolvedShop.bannerUrl}
                alt={resolvedShop.name}
                className="w-full h-full object-cover block"
                style={{ objectPosition: `center ${resolvedShop.bannerPosY}%` }}
              />
            )}
            <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 via-black/15 to-transparent pointer-events-none" />
          </div>
        )}

        <div className="px-3 sm:px-5 space-y-4">
          {/* Identité vitrine boutique */}
          <section
            className={`${resolvedShop.bannerUrl ? '-mt-10 relative z-10' : 'pt-4'} pb-4 border-b space-y-3 ${
              isLight ? 'border-purple-200/70' : 'border-[#A855F7]/20'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex items-end gap-3.5 min-w-0">
                <div
                  className={`w-20 h-20 rounded-2xl font-black text-xl flex items-center justify-center overflow-hidden shrink-0 shadow-lg ${
                    resolvedShop.bannerUrl
                      ? isLight
                        ? 'ring-4 ring-[#F7F5FC] bg-white'
                        : 'ring-4 ring-[#0C0815] bg-[#161126]'
                      : 'bg-slate-900'
                  }`}
                  style={{
                    backgroundColor: resolvedShop.avatar ? undefined : accentColor,
                    color: resolvedShop.avatar ? undefined : accentText,
                  }}
                >
                  {resolvedShop.avatar ? (
                    <img src={resolvedShop.avatar} alt={resolvedShop.name} className="w-full h-full object-cover" />
                  ) : (
                    resolvedShop.name.slice(0, 2).toUpperCase()
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1 pb-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="text-lg sm:text-2xl font-black tracking-tight truncate">{resolvedShop.name}</h2>
                    {resolvedShop.isVerified && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-500 text-[10.5px] font-bold">
                        <BadgeCheck className="w-3.5 h-3.5" />
                        <span>Certifiée</span>
                      </span>
                    )}
                    {resolvedShop.specialties.map((sp) => (
                      <span
                        key={sp}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          isLight ? 'bg-purple-100 text-purple-800' : 'bg-[#22193B] text-[#E9D5FF]'
                        }`}
                      >
                        {sp}
                      </span>
                    ))}
                  </div>

                  <div
                    className={`flex items-center flex-wrap gap-x-3.5 gap-y-1 text-xs font-medium ${
                      isLight ? 'text-slate-600' : 'text-[#B4A7CF]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 opacity-70 shrink-0" />
                      <span>
                        {[resolvedShop.city, resolvedShop.country, resolvedShop.hoursText].filter(Boolean).join(' · ') ||
                          'Boutique StudyMarket'}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-extrabold ${
                        isLight ? 'text-slate-900' : 'text-white'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5 text-[#D946EF] shrink-0" />
                      <span>
                        {resolvedShop.subscriberCount.toLocaleString('fr-FR')} abonné
                        {resolvedShop.subscriberCount > 1 ? 's' : ''}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Package className="w-3.5 h-3.5 opacity-70 shrink-0" />
                      <span>
                        {products.length} produit{products.length > 1 ? 's' : ''}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Recherche dans cette boutique */}
              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border w-full sm:w-64 shrink-0 ${
                  isLight
                    ? 'bg-white border-purple-200 focus-within:border-purple-500'
                    : 'bg-[#171128] border-[#A855F7]/30 focus-within:border-[#C084FC]'
                }`}
              >
                <Search className="w-3.5 h-3.5 opacity-60 shrink-0" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={`Rechercher chez ${resolvedShop.name}...`}
                  className="flex-1 bg-transparent text-xs outline-none min-w-0"
                />
                {searchTerm && (
                  <button type="button" onClick={() => setSearchTerm('')} className="opacity-60 hover:opacity-100 cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {resolvedShop.description && (
              <p className={`text-xs sm:text-[13px] leading-relaxed max-w-3xl break-words ${isLight ? 'text-slate-600' : 'text-[#C4B5FD]/90'}`}>
                {resolvedShop.description}
              </p>
            )}

            {(resolvedShop.returnPolicy || resolvedShop.termsOfSale) && (
              <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${isLight ? 'text-slate-500' : 'text-[#9B8FB8]'}`}>
                {resolvedShop.returnPolicy && (
                  <span className="inline-flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>{resolvedShop.returnPolicy}</span>
                  </span>
                )}
                {resolvedShop.termsOfSale && (
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span>{resolvedShop.termsOfSale}</span>
                  </span>
                )}
              </div>
            )}

            {resolvedShop.promoBannerText && (
              <div
                className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2"
                style={{
                  backgroundColor: lightAccent ? '#f1f5f9' : `${accentColor}1f`,
                  color: lightAccent ? '#0f172a' : accentColor,
                }}
              >
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span>{resolvedShop.promoBannerText}</span>
              </div>
            )}
          </section>

          {/* Actualités de la boutique */}
          {announcements.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-black">
                <Megaphone className="w-3.5 h-3.5 text-[#D946EF]" />
                <span>Actualités de la boutique ({announcements.length})</span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                {announcements.slice(0, 6).map((ann) => (
                  <div
                    key={ann.id}
                    className={`min-w-[230px] max-w-[300px] shrink-0 p-3 rounded-xl border space-y-1 ${
                      isLight ? 'bg-white border-purple-200/70' : 'bg-[#161126] border-[#A855F7]/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="px-2 py-0.5 rounded-full bg-[#C026D3]/15 text-[#E879F9] font-extrabold">
                        {ann.kind === 'new_arrival' ? 'Nouveauté' : ann.kind === 'subscriber_offer' ? 'Offre abonnés' : 'Annonce'}
                      </span>
                      <span className="opacity-55">{new Date(ann.created_at).toLocaleDateString('fr-FR')}</span>
                    </div>
                    <div className="text-xs font-extrabold line-clamp-1">{ann.title}</div>
                    <p className={`text-[11px] line-clamp-2 ${isLight ? 'text-slate-600' : 'text-[#B4A7CF]'}`}>{ann.body}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Vidéos produits de la boutique */}
          {videos.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black">
                  <Video className="w-3.5 h-3.5 text-[#D946EF]" />
                  <span>Vidéos de la boutique ({videos.length})</span>
                </div>
                {onOpenShopVideoFeed && (
                  <button
                    type="button"
                    onClick={() => onOpenShopVideoFeed(shopId)}
                    className="text-[11px] font-extrabold text-[#D946EF] hover:underline cursor-pointer"
                  >
                    Voir en flux continu →
                  </button>
                )}
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                {videos.map((vid) => {
                  const linkedProd = vid.product_id ? products.find((p) => p.id === vid.product_id) : null;
                  const poster = vid.thumbnail_url || (linkedProd ? getClipTokProductImage(linkedProd) : '');
                  return (
                    <button
                      key={vid.id}
                      type="button"
                      onClick={() => {
                        setActiveVideoModal(vid);
                        StudyCloudAPI.trackShopVideoView(vid.id).catch(() => {});
                      }}
                      className={`group min-w-[175px] max-w-[205px] shrink-0 text-left rounded-xl overflow-hidden border transition cursor-pointer ${
                        isLight ? 'bg-white border-purple-200/80' : 'bg-[#161126] border-[#A855F7]/25'
                      }`}
                    >
                      <div className="relative h-28 bg-black flex items-center justify-center overflow-hidden">
                        {poster ? (
                          <img src={poster} alt={vid.title} className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition" />
                        ) : (
                          <Video className="w-7 h-7 text-slate-600" />
                        )}
                        <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                          <div className="w-9 h-9 rounded-full bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white flex items-center justify-center shadow-lg">
                            <Play className="w-4 h-4 fill-white ml-0.5" />
                          </div>
                        </div>
                        {Number(vid.duration_sec || 0) > 0 && (
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9.5px] font-black">
                            {vid.duration_sec}s
                          </span>
                        )}
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9.5px] font-bold flex items-center gap-0.5">
                          <Eye className="w-2.5 h-2.5 text-sky-300" />
                          {Number(vid.views || 0)}
                        </span>
                      </div>
                      <div className="p-2">
                        <div className="text-[11px] font-extrabold line-clamp-1">{vid.title}</div>
                        <div className="text-[10px] text-[#E879F9] font-bold truncate">
                          {linkedProd?.title || vid.product_title || 'Présentation'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Rayons personnalisés de la boutique */}
          {ownCategories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCatId('all')}
                style={selectedCatId === 'all' ? { backgroundColor: accentColor, color: accentText } : undefined}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                  selectedCatId === 'all'
                    ? 'border-transparent shadow-sm'
                    : isLight
                    ? 'bg-white border-purple-200 text-slate-700'
                    : 'bg-[#171128] border-[#A855F7]/25 text-[#DDD6FE]'
                }`}
              >
                Tout ({products.length})
              </button>
              {ownCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCatId(cat.id)}
                  style={selectedCatId === cat.id ? { backgroundColor: accentColor, color: accentText } : undefined}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                    selectedCatId === cat.id
                      ? 'border-transparent shadow-sm'
                      : isLight
                      ? 'bg-white border-purple-200 text-slate-700'
                      : 'bg-[#171128] border-[#A855F7]/25 text-[#DDD6FE]'
                  }`}
                >
                  {cat.name} ({cat.count})
                </button>
              ))}
            </div>
          )}

          {/* Filtres Mode de vente (Tous / À l'unité / En gros) & Tri (identiques à StudyMarket) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: 'Tous' },
                  { id: 'retail', label: "À l'unité" },
                  { id: 'wholesale', label: 'En gros' },
                ] as const
              ).map((m) => {
                const active = saleModeFilter === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSaleModeFilter(m.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11.5px] font-extrabold whitespace-nowrap border transition cursor-pointer shrink-0 active:scale-95 ${
                      active
                        ? 'bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white border-transparent shadow-sm'
                        : isLight
                        ? 'bg-white border-purple-200 text-slate-700 hover:bg-purple-50'
                        : 'bg-[#171128] border-[#A855F7]/25 text-[#DDD6FE] hover:bg-[#22193B]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <SlidersHorizontal className="w-3.5 h-3.5 opacity-60 shrink-0" />
              {(
                [
                  { id: 'recommended', label: 'Recommandés' },
                  { id: 'price_asc', label: 'Moins chers' },
                  { id: 'price_desc', label: 'Plus chers' },
                  { id: 'popular', label: 'Plus achetés' },
                  { id: 'rating_desc', label: 'Mieux notés' },
                  { id: 'recent', label: 'Récents' },
                ] as const
              ).map((s) => {
                const active = sortMode === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSortMode(s.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap border transition cursor-pointer shrink-0 active:scale-95 ${
                      active
                        ? isLight
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-950 border-white'
                        : isLight
                        ? 'bg-white border-purple-200/80 text-slate-600 hover:bg-purple-50'
                        : 'bg-[#171128] border-[#A855F7]/20 text-[#C4B5FD] hover:bg-[#22193B]'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grille produits carrée — même algorithme StudyMarket */}
          {loading && displayedProducts.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 opacity-70">
              <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
              <span className="text-xs font-semibold">Chargement des produits de la boutique...</span>
            </div>
          ) : displayedProducts.length === 0 ? (
            <div className="py-12 text-center space-y-2 opacity-75">
              <Store className="w-9 h-9 mx-auto opacity-50" />
              <p className="text-xs font-bold">
                {searchTerm ? `Aucun produit trouvé pour « ${searchTerm} »` : 'Aucun produit publié dans cette boutique.'}
              </p>
            </div>
          ) : (
            <>
              <div
                className="grid gap-2.5 sm:gap-3"
                style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))' }}
              >
                {displayedProducts.map((prod) => (
                  <ClipTokMarketProductCard
                    key={prod.id}
                    item={prod}
                    isLight={isLight}
                    isInCart={cartItemIds.includes(prod.id)}
                    isFavorite={wishlistIds.includes(prod.id)}
                    onSelectProduct={onSelectProduct}
                    onOrderProduct={onOrderProduct}
                    onChatSeller={(p) =>
                      onChatWithShop({
                        id: shopId,
                        name: resolvedShop.name,
                        avatar: resolvedShop.avatar,
                        phone: resolvedShop.phone,
                        product: p,
                      })
                    }
                    onToggleCart={onToggleCart}
                    onToggleFavorite={onToggleFavorite}
                  />
                ))}
              </div>
              {loadingMore && (
                <div className="py-4 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-[#C026D3]" />
                </div>
              )}
              <div ref={sentinelRef} className="w-full h-4" />
            </>
          )}
        </div>
      </div>

      {/* Lecteur vidéo boutique rapide */}
      {activeVideoModal && (
        <div
          className="fixed inset-0 z-[100050] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setActiveVideoModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-2xl overflow-hidden bg-[#120D20] border border-[#A855F7]/35 shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between text-white">
              <span className="text-xs sm:text-sm font-extrabold truncate">{activeVideoModal.title || resolvedShop.name}</span>
              <button
                type="button"
                onClick={() => setActiveVideoModal(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <video
              src={activeVideoModal.video_url}
              controls
              autoPlay
              playsInline
              className="w-full max-h-[70vh] bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
