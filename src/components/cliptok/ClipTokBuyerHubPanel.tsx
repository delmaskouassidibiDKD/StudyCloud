import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bookmark,
  CheckCircle2,
  Clock,
  Heart,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import { StudyCloudAPI } from '../../services/api';
import { mapApiRowToMarketplaceProduct } from '../../utils/mapMarketplaceProduct';
import type { MarketplaceProductItem } from '../MarketplaceStorefront';
import { ClipTokMarketProductCard, getClipTokProductImage } from './ClipTokMarketProductCard';

export type ClipTokBuyerHubTab = 'orders' | 'cart' | 'wishlist' | 'favorite_shops';

interface ClipTokBuyerHubPanelProps {
  initialTab: ClipTokBuyerHubTab;
  myUserId: string;
  isLight: boolean;
  cartItemIds: string[];
  wishlistIds: string[];
  favoriteShopIds: string[];
  onBack: () => void;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onOrderProduct: (item: MarketplaceProductItem) => void;
  onOrderCartProducts: (items: MarketplaceProductItem[]) => void;
  onToggleCart: (item: MarketplaceProductItem | string, title?: string) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleFavoriteShop: (shopId: string) => void;
  onOpenShopStorefront: (shop: { id: string; name: string }) => void;
  onChatWithSeller: (target: {
    id: string;
    name: string;
    avatar?: string;
    phone?: string;
    product?: MarketplaceProductItem;
  }) => void;
  triggerToast?: (msg: string) => void;
}

const ORDER_STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: 'En attente de préparation', color: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  confirmed: { label: 'Confirmée · En préparation', color: 'bg-sky-500/15 text-sky-400 border-sky-500/30' },
  preparing: { label: 'En préparation', color: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30' },
  ready: { label: 'Prête pour livraison', color: 'bg-purple-500/15 text-purple-400 border-purple-500/30' },
  shipped: { label: 'En cours de livraison', color: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  delivering: { label: 'Livreur en route', color: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  delivered: { label: 'Livrée & reçue', color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  completed: { label: 'Terminée', color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  cancelled: { label: 'Annulée', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
  returned: { label: 'Retournée', color: 'bg-orange-500/15 text-orange-400 border-orange-500/30' },
  dispute: { label: 'Litige en cours', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
};

function parseNumPrice(raw?: string): number {
  if (!raw) return 0;
  const cleaned = String(raw).replace(/\s+/g, '').replace(/[^\d.,]/g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Espace Achats intégré DIRECTEMENT DANS ClipTok (connecté en direct avec StudyMarket & D1) :
 * - Mes Commandes (suivi en temps réel, timeline, confirmer réception, annuler, discuter vendeur)
 * - Panier (synchronisé en direct avec StudyMarket + commander tout le panier dans ClipTok)
 * - Favoris Produits ❤️ (synchronisé avec studycloud_market_wishlist)
 * - Boutiques Favorites 🔖 (synchronisé avec studycloud_favorite_shops)
 */
export const ClipTokBuyerHubPanel: React.FC<ClipTokBuyerHubPanelProps> = ({
  initialTab,
  myUserId,
  isLight,
  cartItemIds,
  wishlistIds,
  favoriteShopIds,
  onBack,
  onSelectProduct,
  onOrderProduct,
  onOrderCartProducts,
  onToggleCart,
  onToggleWishlist,
  onToggleFavoriteShop,
  onOpenShopStorefront,
  onChatWithSeller,
  triggerToast,
}) => {
  const [activeTab, setActiveTab] = useState<ClipTokBuyerHubTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // 1) MES COMMANDES (D1)
  const [orders, setOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [orderFilter, setOrderFilter] = useState<'all' | 'active' | 'delivered' | 'cancelled'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!myUserId || myUserId === 'default-user') {
      setOrders([]);
      return;
    }
    setLoadingOrders(true);
    try {
      const res = await StudyCloudAPI.getMarketplaceOrders('buyer');
      if (res?.success && Array.isArray(res.orders)) {
        setOrders(res.orders);
      }
    } catch {
      // silencieux
    } finally {
      setLoadingOrders(false);
    }
  }, [myUserId]);

  useEffect(() => {
    if (activeTab === 'orders') loadOrders();
  }, [activeTab, loadOrders]);

  // 2) PANIER (D1 live synced)
  const [cartProducts, setCartProducts] = useState<MarketplaceProductItem[]>([]);
  const [loadingCart, setLoadingCart] = useState(false);

  useEffect(() => {
    if (activeTab !== 'cart') return;
    if (cartItemIds.length === 0) {
      setCartProducts([]);
      return;
    }
    let alive = true;
    setLoadingCart(true);
    StudyCloudAPI.getProducts({ ids: cartItemIds, page: 1, limit: 50 })
      .then((res) => {
        if (!alive) return;
        if (res?.success && Array.isArray(res.data)) {
          setCartProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
        }
      })
      .finally(() => {
        if (alive) setLoadingCart(false);
      });
    return () => {
      alive = false;
    };
  }, [activeTab, cartItemIds]);

  // 3) FAVORIS PRODUITS ❤️ (D1 live synced)
  const [favProducts, setFavProducts] = useState<MarketplaceProductItem[]>([]);
  const [loadingWishlist, setLoadingWishlist] = useState(false);

  useEffect(() => {
    if (activeTab !== 'wishlist') return;
    if (wishlistIds.length === 0) {
      setFavProducts([]);
      return;
    }
    let alive = true;
    setLoadingWishlist(true);
    StudyCloudAPI.getProducts({ ids: wishlistIds, page: 1, limit: 50 })
      .then((res) => {
        if (!alive) return;
        if (res?.success && Array.isArray(res.data)) {
          setFavProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
        }
      })
      .finally(() => {
        if (alive) setLoadingWishlist(false);
      });
    return () => {
      alive = false;
    };
  }, [activeTab, wishlistIds]);

  // 4) BOUTIQUES FAVORITES 🔖 (D1 live synced)
  const [favShops, setFavShops] = useState<any[]>([]);
  const [loadingFavShops, setLoadingFavShops] = useState(false);

  useEffect(() => {
    if (activeTab !== 'favorite_shops') return;
    if (favoriteShopIds.length === 0) {
      setFavShops([]);
      return;
    }
    let alive = true;
    setLoadingFavShops(true);
    StudyCloudAPI.getMarketplaceShops({ userId: myUserId || undefined, page: 1, limit: 48 })
      .then(async (res) => {
        if (!alive) return;
        const all = res?.success && Array.isArray(res.shops) ? res.shops : [];
        const matched = all.filter((s: any) => favoriteShopIds.includes(String(s.id)));
        const missingIds = favoriteShopIds.filter((id) => !matched.some((m: any) => String(m.id) === id));
        if (missingIds.length > 0) {
          const extras = await Promise.all(
            missingIds.slice(0, 12).map(async (sid) => {
              const p = await StudyCloudAPI.getShopProfile(sid).catch(() => null);
              if (p?.success && p.data) {
                return { id: sid, ...p.data, preview_products: [] };
              }
              return null;
            })
          );
          if (!alive) return;
          setFavShops([...matched, ...extras.filter(Boolean)]);
        } else {
          setFavShops(matched);
        }
      })
      .finally(() => {
        if (alive) setLoadingFavShops(false);
      });
    return () => {
      alive = false;
    };
  }, [activeTab, favoriteShopIds, myUserId]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      const st = String(o.status || 'pending').toLowerCase();
      if (orderFilter === 'active' && ['delivered', 'completed', 'cancelled', 'returned'].includes(st)) return false;
      if (orderFilter === 'delivered' && !['delivered', 'completed'].includes(st)) return false;
      if (orderFilter === 'cancelled' && !['cancelled', 'returned', 'dispute'].includes(st)) return false;
      if (!q) return true;
      return (
        String(o.order_ref || '').toLowerCase().includes(q) ||
        String(o.product_title || '').toLowerCase().includes(q) ||
        String(o.seller_name || '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderFilter, orderSearch]);

  const cartTotalFcfa = useMemo(
    () => cartProducts.reduce((sum, p) => sum + parseNumPrice(p.price), 0),
    [cartProducts]
  );

  const handleOrderStatusAction = async (orderId: string, nextStatus: 'delivered' | 'cancelled') => {
    setBusyOrderId(orderId);
    try {
      const res = await StudyCloudAPI.updateMarketplaceOrderStatus(orderId, nextStatus);
      if (res?.success) {
        triggerToast?.(
          nextStatus === 'delivered' ? 'Réception confirmée ! Merci pour votre achat.' : 'Commande annulée.'
        );
        await loadOrders();
      }
    } catch (err: any) {
      triggerToast?.(err?.message || 'Action impossible pour cette commande.');
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div
      className={`flex flex-col h-full w-full overflow-hidden ${
        isLight ? 'bg-[#F7F5FC] text-slate-900' : 'bg-[#0C0815] text-white'
      }`}
    >
      {/* En-tête Espace Achats */}
      <header
        className={`px-3 sm:px-5 py-3 border-b shrink-0 space-y-2.5 backdrop-blur-md z-20 ${
          isLight ? 'bg-white/95 border-purple-200/80' : 'bg-[#120D20]/95 border-[#A855F7]/25'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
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
              <h2 className="text-sm sm:text-base font-black truncate">Commandes, Panier &amp; Favoris</h2>
              <p className={`text-[10.5px] truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                Synchronisé en direct avec StudyMarket
              </p>
            </div>
          </div>

          {activeTab === 'orders' && (
            <button
              type="button"
              onClick={loadOrders}
              className={`p-2 rounded-xl border transition cursor-pointer ${
                isLight
                  ? 'bg-white hover:bg-purple-50 border-purple-200 text-slate-600'
                  : 'bg-[#1B142C] hover:bg-[#261D3E] border-[#A855F7]/25 text-[#C4B5FD]'
              }`}
              title="Actualiser mes commandes"
            >
              <RefreshCw className={`w-4 h-4 ${loadingOrders ? 'animate-spin text-[#D946EF]' : ''}`} />
            </button>
          )}
        </div>

        {/* 4 Onglets synchronisés StudyMarket */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'orders', label: 'Mes Commandes', Icon: Package, count: orders.length },
              { id: 'cart', label: 'Panier', Icon: ShoppingCart, count: cartItemIds.length },
              { id: 'wishlist', label: 'Favoris', Icon: Heart, count: wishlistIds.length },
              { id: 'favorite_shops', label: 'Boutiques', Icon: Bookmark, count: favoriteShopIds.length },
            ] as const
          ).map((t) => {
            const Icon = t.Icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap border transition cursor-pointer shrink-0 ${
                  active
                    ? 'bg-gradient-to-r from-[#9333EA] via-[#C026D3] to-[#EC4899] text-white border-transparent shadow-sm'
                    : isLight
                    ? 'bg-white hover:bg-purple-50 border-purple-200/80 text-slate-700'
                    : 'bg-[#171128] hover:bg-[#22193B] border-[#A855F7]/25 text-[#DDD6FE]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {t.count > 0 && (
                  <span
                    className={`px-1.5 py-[1px] rounded-full text-[10px] font-black ${
                      active ? 'bg-white/25 text-white' : isLight ? 'bg-purple-100 text-purple-700' : 'bg-[#2C204A] text-[#F0ABFC]'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Corps de l'onglet actif */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-5 pb-20 md:pb-8 space-y-3">
        {/* ================= 1. MES COMMANDES ================= */}
        {activeTab === 'orders' && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border flex-1 ${
                  isLight ? 'bg-white border-purple-200' : 'bg-[#171128] border-[#A855F7]/25'
                }`}
              >
                <Search className="w-3.5 h-3.5 opacity-60 shrink-0" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Rechercher par référence, produit ou boutique..."
                  className="flex-1 bg-transparent text-xs outline-none min-w-0"
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'Toutes' },
                    { id: 'active', label: 'En cours' },
                    { id: 'delivered', label: 'Livrées' },
                    { id: 'cancelled', label: 'Annulées' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOrderFilter(f.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer whitespace-nowrap ${
                      orderFilter === f.id
                        ? 'bg-[#C026D3] text-white border-[#C026D3]'
                        : isLight
                        ? 'bg-white border-purple-200 text-slate-600'
                        : 'bg-[#171128] border-[#A855F7]/25 text-[#B4A7CF]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingOrders && orders.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 opacity-75">
                <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                <span className="text-xs font-semibold">Chargement de vos commandes...</span>
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="py-14 text-center space-y-2 opacity-75">
                <Package className="w-10 h-10 mx-auto opacity-45" />
                <p className="text-sm font-extrabold">Aucune commande trouvée</p>
                <p className="text-xs opacity-80 max-w-xs mx-auto">
                  Toutes les commandes passées sur StudyMarket ou ClipTok apparaissent ici pour suivre leur préparation et livraison.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredOrders.map((ord) => {
                  const stKey = String(ord.status || 'pending').toLowerCase();
                  const meta = ORDER_STATUS_META[stKey] || {
                    label: ord.status || 'En cours',
                    color: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
                  };
                  const canConfirmReceipt = ['confirmed', 'preparing', 'ready', 'shipped', 'delivering'].includes(stKey);
                  const canCancel = stKey === 'pending';

                  return (
                    <div
                      key={ord.id}
                      className={`rounded-2xl border p-3.5 space-y-3 ${
                        isLight ? 'bg-white border-purple-200/80 shadow-xs' : 'bg-[#161126] border-[#A855F7]/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-black text-[#D946EF]">#{ord.order_ref}</span>
                          <span className="text-[11px] opacity-60">
                            • {new Date(ord.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </span>
                        </div>
                        <span className={`px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold ${meta.color}`}>
                          {meta.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <div
                          className={`w-16 h-16 rounded-xl p-1 flex items-center justify-center overflow-hidden shrink-0 ${
                            isLight ? 'bg-stone-100' : 'bg-[#221A38]'
                          }`}
                        >
                          {ord.product_image ? (
                            <img src={ord.product_image} alt={ord.product_title} className="w-full h-full object-contain" />
                          ) : (
                            <Package className="w-6 h-6 opacity-40" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="text-xs sm:text-sm font-extrabold line-clamp-1">{ord.product_title}</div>
                          <div className="text-xs font-black text-[#EA580C]">
                            {Number(ord.total_amount || 0).toLocaleString('fr-FR')} {ord.currency || 'FCFA'} · Qté {ord.quantity || 1}
                          </div>
                          {ord.variant_label && (
                            <div className="text-[11px] opacity-70 truncate">{ord.variant_label}</div>
                          )}
                          <div className="text-[11px] opacity-75 flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 font-bold">
                              <Store className="w-3 h-3 text-blue-500" />
                              {ord.seller_name || 'Boutique'}
                            </span>
                            {ord.payment_method && <span>• {ord.payment_method}</span>}
                          </div>
                        </div>
                      </div>

                      {(ord.tracking_number || ord.carrier || (Array.isArray(ord.events) && ord.events.length > 0)) && (
                        <div
                          className={`rounded-xl p-2.5 text-[11px] space-y-1 ${
                            isLight ? 'bg-purple-50/70 text-slate-700' : 'bg-[#1D1633] text-[#DDD6FE]'
                          }`}
                        >
                          {(ord.carrier || ord.tracking_number) && (
                            <div className="flex items-center gap-1.5 font-bold">
                              <Truck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                              <span>
                                {[ord.carrier, ord.tracking_number ? `Suivi : ${ord.tracking_number}` : '']
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </div>
                          )}
                          {Array.isArray(ord.events) && ord.events.length > 0 && (
                            <div className="flex items-center gap-1.5 opacity-85">
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>
                                Dernière étape : <strong>{ord.events[ord.events.length - 1]?.label || meta.label}</strong>
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onChatWithSeller({
                              id: String(ord.seller_id),
                              name: String(ord.seller_name || 'Boutique'),
                              avatar: ord.seller_avatar || '',
                              phone: ord.seller_phone || '',
                            })
                          }
                          className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer active:scale-95"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Discuter avec le vendeur</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onOpenShopStorefront({ id: String(ord.seller_id), name: String(ord.seller_name || 'Boutique') })
                          }
                          className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                            isLight
                              ? 'bg-white hover:bg-purple-50 border-purple-200 text-slate-700'
                              : 'bg-[#1F1733] hover:bg-[#2A1F46] border-[#A855F7]/30 text-[#E9D5FF]'
                          }`}
                        >
                          <Store className="w-3.5 h-3.5" />
                          <span>Voir la boutique</span>
                        </button>

                        {canConfirmReceipt && (
                          <button
                            type="button"
                            disabled={busyOrderId === ord.id}
                            onClick={() => handleOrderStatusAction(ord.id, 'delivered')}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>J&apos;ai reçu ma commande</span>
                          </button>
                        )}

                        {canCancel && (
                          <button
                            type="button"
                            disabled={busyOrderId === ord.id}
                            onClick={() => handleOrderStatusAction(ord.id, 'cancelled')}
                            className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Annuler</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ================= 2. PANIER (SYNCHRONISÉ STUDYMARKET) ================= */}
        {activeTab === 'cart' && (
          <>
            {loadingCart && cartProducts.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 opacity-75">
                <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                <span className="text-xs font-semibold">Chargement de votre panier...</span>
              </div>
            ) : cartProducts.length === 0 ? (
              <div className="py-14 text-center space-y-2 opacity-75">
                <ShoppingCart className="w-10 h-10 mx-auto opacity-45" />
                <p className="text-sm font-extrabold">Votre panier est vide</p>
                <p className="text-xs opacity-80">
                  Les articles ajoutés au panier dans StudyMarket ou ClipTok apparaissent instantanément ici.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {cartProducts.map((item) => {
                  const thumb = getClipTokProductImage(item);
                  const sId = String(item.sellerId || item.seller_id || '');
                  const sName = item.sellerName || item.seller_name || 'Boutique';
                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectProduct(item)}
                      className={`p-3 rounded-2xl border flex items-center gap-3 cursor-pointer transition ${
                        isLight
                          ? 'bg-white border-purple-200/80 hover:border-purple-400'
                          : 'bg-[#161126] border-[#A855F7]/25 hover:border-[#C084FC]/60'
                      }`}
                    >
                      <div
                        className={`w-16 h-16 rounded-xl p-1 flex items-center justify-center overflow-hidden shrink-0 ${
                          isLight ? 'bg-stone-100' : 'bg-[#221A38]'
                        }`}
                      >
                        {thumb ? (
                          <img src={thumb} alt={item.title} className="w-full h-full object-contain" />
                        ) : (
                          <Package className="w-6 h-6 opacity-40" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs sm:text-sm font-extrabold line-clamp-1">{item.title}</div>
                        <div className="text-sm font-black text-[#EA580C] mt-0.5">{item.price}</div>
                        <div className="text-[11px] opacity-70 truncate">{sName}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOrderProduct(item);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] text-white text-[11px] font-extrabold cursor-pointer"
                        >
                          Commander
                        </button>
                        {sId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onChatWithSeller({
                                id: sId,
                                name: sName,
                                avatar: item.sellerAvatarUrl || item.seller_avatar_url,
                                phone: item.sellerPhone || item.seller_phone,
                                product: item,
                              });
                            }}
                            className={`p-1.5 rounded-lg border cursor-pointer ${
                              isLight ? 'border-purple-200 text-purple-700' : 'border-[#A855F7]/35 text-[#E879F9]'
                            }`}
                            title="Discuter"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleCart(item);
                          }}
                          className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                          title="Retirer du panier"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div
                  className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
                    isLight ? 'bg-white border-purple-200' : 'bg-[#19122B] border-[#C084FC]/35'
                  }`}
                >
                  <div>
                    <div className="text-[11px] opacity-70 font-semibold">
                      Total estimé ({cartProducts.length} article{cartProducts.length > 1 ? 's' : ''})
                    </div>
                    <div className="text-base font-black text-[#EA580C]">
                      {cartTotalFcfa.toLocaleString('fr-FR')} FCFA
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOrderCartProducts(cartProducts)}
                    className="px-4 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#D94E08] text-white text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer active:scale-95"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>Commander le panier</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ================= 3. FAVORIS PRODUITS ❤️ (SYNCHRONISÉ STUDYMARKET) ================= */}
        {activeTab === 'wishlist' && (
          <>
            {loadingWishlist && favProducts.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 opacity-75">
                <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                <span className="text-xs font-semibold">Chargement de vos favoris...</span>
              </div>
            ) : favProducts.length === 0 ? (
              <div className="py-14 text-center space-y-2 opacity-75">
                <Heart className="w-10 h-10 mx-auto opacity-45" />
                <p className="text-sm font-extrabold">Aucun produit favori</p>
                <p className="text-xs opacity-80">
                  Cliquez sur le cœur ❤️ d&apos;un produit dans ClipTok ou StudyMarket pour le retrouver ici.
                </p>
              </div>
            ) : (
              <div
                className="grid gap-2.5 sm:gap-3"
                style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))' }}
              >
                {favProducts.map((item) => (
                  <ClipTokMarketProductCard
                    key={item.id}
                    item={item}
                    isLight={isLight}
                    isInCart={cartItemIds.includes(item.id)}
                    isFavorite={wishlistIds.includes(item.id)}
                    onSelectProduct={onSelectProduct}
                    onOrderProduct={onOrderProduct}
                    onVisitShop={onOpenShopStorefront}
                    onToggleCart={onToggleCart}
                    onToggleFavorite={onToggleWishlist}
                    onChatSeller={(p) =>
                      onChatWithSeller({
                        id: String(p.sellerId || p.seller_id || ''),
                        name: p.sellerName || p.seller_name || 'Boutique',
                        avatar: p.sellerAvatarUrl || p.seller_avatar_url,
                        phone: p.sellerPhone || p.seller_phone,
                        product: p,
                      })
                    }
                  />
                ))}
              </div>
            )}
          </>
        )}

        {/* ================= 4. BOUTIQUES FAVORITES 🔖 (SYNCHRONISÉ STUDYMARKET) ================= */}
        {activeTab === 'favorite_shops' && (
          <>
            {loadingFavShops && favShops.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 opacity-75">
                <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                <span className="text-xs font-semibold">Chargement de vos boutiques favorites...</span>
              </div>
            ) : favShops.length === 0 ? (
              <div className="py-14 text-center space-y-2 opacity-75">
                <Bookmark className="w-10 h-10 mx-auto opacity-45" />
                <p className="text-sm font-extrabold">Aucune boutique enregistrée</p>
                <p className="text-xs opacity-80">
                  Ajoutez vos boutiques préférées en favori depuis ClipTok ou StudyMarket pour y accéder en un clic.
                </p>
              </div>
            ) : (
              <div
                className="grid gap-3"
                style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}
              >
                {favShops.map((sh) => {
                  const sId = String(sh.id || sh.user_id || '');
                  const sName = String(sh.shop_name || 'Boutique StudyMarket');
                  const sSubs = Number(sh.subscriber_count || 0);
                  return (
                    <div
                      key={sId}
                      onClick={() => onOpenShopStorefront({ id: sId, name: sName })}
                      className={`p-3 rounded-2xl border flex flex-col justify-between gap-2.5 cursor-pointer transition ${
                        isLight
                          ? 'bg-white border-purple-200/80 hover:border-purple-400'
                          : 'bg-[#161126] border-[#A855F7]/25 hover:border-[#C084FC]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-stone-900 text-white font-black text-xs flex items-center justify-center overflow-hidden shrink-0">
                            {sh.shop_avatar_url ? (
                              <img src={sh.shop_avatar_url} alt={sName} className="w-full h-full object-cover" />
                            ) : (
                              sName.slice(0, 2).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span className="text-xs sm:text-sm font-black truncate">{sName}</span>
                              {Number(sh.is_verified || 0) === 1 && (
                                <BadgeCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                              )}
                            </div>
                            <div className="text-[10.5px] opacity-70 flex items-center gap-1 truncate">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">{[sh.city, sh.country].filter(Boolean).join(', ') || 'StudyMarket'}</span>
                            </div>
                            <div className="text-[10.5px] font-bold text-[#D946EF] flex items-center gap-1 mt-0.5">
                              <Users className="w-3 h-3" />
                              <span>
                                {sSubs.toLocaleString('fr-FR')} abonné{sSubs > 1 ? 's' : ''}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavoriteShop(sId);
                          }}
                          className={`p-1.5 rounded-lg border cursor-pointer shrink-0 ${
                            isLight
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-950 border-white'
                          }`}
                          title="Retirer des boutiques favorites"
                        >
                          <Bookmark className="w-3.5 h-3.5 fill-current" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenShopStorefront({ id: sId, name: sName });
                          }}
                          className="flex-1 py-1.5 px-2.5 rounded-xl bg-[#EA580C] hover:bg-[#D94E08] text-white text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <span>Voir la boutique</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onChatWithSeller({
                              id: sId,
                              name: sName,
                              avatar: sh.shop_avatar_url || '',
                              phone: sh.shop_phone || '',
                            });
                          }}
                          className={`p-2 rounded-xl border cursor-pointer ${
                            isLight ? 'border-purple-200 text-purple-700' : 'border-[#A855F7]/35 text-[#E879F9]'
                          }`}
                          title="Discuter"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
