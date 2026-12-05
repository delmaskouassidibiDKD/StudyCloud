import React from 'react';
import {
  Home,
  Zap,
  Store,
  Heart,
  ShoppingCart,
  ClipboardList,
  ChevronRight,
  Check,
  RefreshCw,
  X,
  SlidersHorizontal,
  Eye,
} from 'lucide-react';
import { DnaLogo } from '../DnaLogo';
import type {
  MarketSection,
  MarketplaceProductItem,
  SaleModeFilter,
  ShopVideoRecord,
  SortMode,
} from './marketplaceTypes';

interface MarketplaceUtilityDrawerProps {
  open: boolean;
  onClose: () => void;
  activeSection: MarketSection;
  wishlistCount: number;
  cartCount: number;
  ordersCount: number;
  sortMode: SortMode;
  onSelectSection: (section: MarketSection) => void;
  onSelectSortMode: (mode: SortMode) => void;
  onRefresh: () => void;
}

export const MarketplaceUtilityDrawer: React.FC<MarketplaceUtilityDrawerProps> = React.memo(
  ({
    open,
    onClose,
    activeSection,
    wishlistCount,
    cartCount,
    ordersCount,
    sortMode,
    onSelectSection,
    onSelectSortMode,
    onRefresh,
  }) => {
    if (!open) return null;

    return (
      <div
        className="fixed inset-0 z-[100001] bg-stone-950/45 backdrop-blur-xs flex justify-start animate-fadeIn"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-80 max-w-[88vw] h-full bg-[#FAF8F6] dark:bg-[#121826] shadow-2xl border-r border-stone-200/80 dark:border-slate-800 flex flex-col"
        >
          <div className="px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between bg-[#FFFFFF] dark:bg-[#171e2e]">
            <div className="flex items-center gap-2.5">
              <DnaLogo className="w-7 h-7 shrink-0" glow={true} />
              <span className="font-black text-base tracking-tight">
                <span className="text-[#EA580C]">Study</span>
                <span className="text-stone-950 dark:text-white">Market</span>
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-stone-500 hover:text-stone-950 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-5 overflow-y-auto flex-1">
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-black uppercase tracking-wider text-stone-400 px-2 mb-2">
                Navigation StudyMarket
              </div>
              {(
                [
                  { id: 'accueil', label: 'Accueil', Icon: Home },
                  { id: 'offres', label: 'Offres Flash & Bons Plans', Icon: Zap },
                  { id: 'boutiques', label: 'Boutiques Vérifiées', Icon: Store },
                  { id: 'favoris', label: `Mes Favoris (${wishlistCount})`, Icon: Heart },
                  { id: 'panier', label: `Mon Panier (${cartCount})`, Icon: ShoppingCart },
                  { id: 'commandes', label: `Mes Commandes (${ordersCount})`, Icon: ClipboardList },
                ] as const
              ).map((item) => {
                const Icon = item.Icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSection(item.id)}
                    className={`w-full px-3.5 py-2.5 rounded-lg flex items-center justify-between text-xs font-bold transition cursor-pointer ${
                      active
                        ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950'
                        : 'text-stone-800 dark:text-slate-200 hover:bg-stone-200/60 dark:hover:bg-white/5'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 opacity-50" />
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5 pt-3 border-t border-stone-200/80 dark:border-slate-800">
              <div className="text-[10.5px] font-black uppercase tracking-wider text-stone-400 px-2 mb-2">
                Trier les produits
              </div>
              {(
                [
                  { id: 'recommended', label: 'Recommandés pour vous' },
                  { id: 'price_asc', label: 'Prix croissant' },
                  { id: 'price_desc', label: 'Prix décroissant' },
                  { id: 'rating_desc', label: 'Les mieux notés' },
                  { id: 'recent', label: 'Nouveautés' },
                  { id: 'popular', label: 'Les plus populaires' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onSelectSortMode(opt.id);
                    onClose();
                  }}
                  className={`w-full px-3.5 py-2 rounded-lg flex items-center justify-between text-xs font-bold transition cursor-pointer ${
                    sortMode === opt.id
                      ? 'bg-stone-200/80 dark:bg-slate-800 text-stone-950 dark:text-white'
                      : 'text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-white/5'
                  }`}
                >
                  <span>{opt.label}</span>
                  {sortMode === opt.id && <Check className="w-4 h-4 text-stone-950 dark:text-white" />}
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-stone-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onRefresh();
                  onClose();
                }}
                className="w-full py-2.5 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Actualiser le catalogue</span>
              </button>
            </div>
          </div>

          <div className="shrink-0 p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-stone-200/80 dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#171e2e]">
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(
                  new CustomEvent('studycloud_open_shop_portal', { detail: { mode: 'create' } })
                );
              }}
              className="w-full py-2.5 px-3.5 rounded-xl bg-[#EA580C] hover:bg-[#D94E08] text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm transition cursor-pointer active:scale-[0.98]"
            >
              <Store className="w-4 h-4 shrink-0" />
              <span>Créer ma boutique</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
);

interface MarketplaceSortFilterSheetProps {
  open: boolean;
  onClose: () => void;
  saleModeFilter: SaleModeFilter;
  sortMode: SortMode;
  onSelectSaleMode: (mode: SaleModeFilter) => void;
  onSelectSortMode: (mode: SortMode) => void;
}

export const MarketplaceSortFilterSheet: React.FC<MarketplaceSortFilterSheetProps> = React.memo(
  ({ open, onClose, saleModeFilter, sortMode, onSelectSaleMode, onSelectSortMode }) => {
    if (!open) return null;

    return (
      <div
        className="fixed inset-0 z-[100001] bg-stone-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-md bg-[#FFFFFF] dark:bg-[#131926] rounded-t-2xl sm:rounded-2xl border border-stone-200 dark:border-slate-700 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-4"
        >
          <div className="flex items-center justify-between border-b border-stone-200/80 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2 font-black text-sm text-stone-950 dark:text-white">
              <SlidersHorizontal className="w-4 h-4 text-stone-800 dark:text-white" />
              <span>Trier &amp; Affiner les résultats</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-stone-400 hover:text-stone-950 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">
              Type de vente
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: 'Tous' },
                  { id: 'retail', label: "À l'unité" },
                  { id: 'wholesale', label: 'En gros' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectSaleMode(m.id);
                    onClose();
                  }}
                  className={`px-2.5 py-2 rounded-lg border text-xs font-extrabold transition cursor-pointer ${
                    saleModeFilter === m.id
                      ? 'bg-[#FF6B00] border-[#FF6B00] text-white'
                      : 'bg-[#FAF8F6] dark:bg-[#1a2233] border-stone-200 dark:border-slate-700 text-stone-800 dark:text-slate-200 hover:border-[#FF6B00]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">
              Ordre d'affichage
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {(
                [
                  { id: 'recommended', label: 'Recommandés par défaut' },
                  { id: 'price_asc', label: 'Prix : du moins cher au plus cher' },
                  { id: 'price_desc', label: 'Prix : du plus cher au moins cher' },
                  { id: 'rating_desc', label: 'Les mieux notés (étoiles)' },
                  { id: 'recent', label: 'Nouveautés (plus récents)' },
                  { id: 'popular', label: 'Les plus consultés / populaires' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onSelectSortMode(opt.id);
                    onClose();
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-left text-xs font-bold flex items-center justify-between transition cursor-pointer ${
                    sortMode === opt.id
                      ? 'bg-stone-900 dark:bg-white border-stone-900 dark:border-white text-white dark:text-stone-950'
                      : 'bg-[#FAF8F6] dark:bg-[#1a2233] border-stone-200 dark:border-slate-700 text-stone-800 dark:text-slate-200 hover:border-stone-400'
                  }`}
                >
                  <span>{opt.label}</span>
                  {sortMode === opt.id && <Check className="w-4 h-4" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
);

interface MarketplaceShopVideoModalProps {
  video: ShopVideoRecord | null;
  productsList: MarketplaceProductItem[];
  onClose: () => void;
  onSelectProduct: (item: MarketplaceProductItem) => void;
}

export const MarketplaceShopVideoModal: React.FC<MarketplaceShopVideoModalProps> = React.memo(
  ({ video, productsList, onClose, onSelectProduct }) => {
    if (!video) return null;

    const linkedProd = video.product_id
      ? productsList.find((p) => p.id === video.product_id)
      : null;

    return (
      <div
        className="fixed inset-0 z-[100030] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fadeIn"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl rounded-2xl overflow-hidden bg-[#101522] text-white border border-white/10 shadow-2xl"
        >
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-sm font-black truncate">{video.title}</h4>
              <div className="text-[11px] text-slate-400 flex items-center gap-2">
                <span>⏱ {video.duration_sec}s</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <Eye className="w-3 h-3 text-sky-400" /> {Number(video.views || 0).toLocaleString('fr-FR')} vue(s)
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
              aria-label="Fermer la vidéo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="bg-black flex items-center justify-center max-h-[65vh]">
            {video.video_url ? (
              <video
                src={video.video_url}
                poster={video.thumbnail_url || undefined}
                controls
                autoPlay
                playsInline
                className="w-full max-h-[65vh] object-contain"
              />
            ) : null}
          </div>
          {(video.description || linkedProd) && (
            <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-white/10">
              <div className="min-w-0 space-y-0.5">
                {video.description && (
                  <p className="text-xs text-slate-300 leading-relaxed">{video.description}</p>
                )}
                {linkedProd && (
                  <div className="text-[11px] text-orange-400 font-bold truncate">
                    📦 {linkedProd.title} • {linkedProd.price}
                  </div>
                )}
              </div>
              {linkedProd && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectProduct(linkedProd);
                  }}
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-black shrink-0 cursor-pointer"
                >
                  Voir le produit →
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);
