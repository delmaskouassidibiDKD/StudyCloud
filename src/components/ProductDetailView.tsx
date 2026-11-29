import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  Menu,
  Flag,
  Store,
  Package,
  ShoppingCart,
  Share2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  BadgeCheck,
  Phone,
  GraduationCap,
  Sparkles,
  CheckCircle2,
  Eye,
  LayoutGrid,
  MessageCircle,
} from 'lucide-react';
import { DnaLogo } from './DnaLogo';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { setViewerExpandLevel } from '../utils/viewerExpandManager';
import { StudyCloudAPI } from '../services/api';
import { ReportContentTarget } from './ReportContentModal';
import { MarketplaceProductItem } from './MarketplaceStorefront';
import { ClipTokInitialTarget } from './ClipTokView';
import { useBackHandler } from '../services/backNavigation';

interface ProductDetailViewProps {
  product: MarketplaceProductItem;
  productsList: MarketplaceProductItem[];
  isSidebarHidden: boolean;
  cartItemIds: string[];
  followedSellerIds: string[];
  isSubscribed: boolean;
  setIsSubscribed: React.Dispatch<React.SetStateAction<boolean>>;
  setFollowedSellerIds: React.Dispatch<React.SetStateAction<string[]>>;
  shopName: string;
  shopPhone: string;
  shopAvatarUrl?: string;
  onClose: () => void;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onToggleCart: (productId: string, title?: string) => void;
  onOrderProduct: (item: MarketplaceProductItem) => void;
  onReport: (target: ReportContentTarget) => void;
  onOpenClipTok?: (target: ClipTokInitialTarget) => void;
  triggerToast: (msg: string) => void;
}

export const ProductDetailView: React.FC<ProductDetailViewProps> = ({
  product,
  productsList,
  isSidebarHidden,
  cartItemIds,
  followedSellerIds,
  isSubscribed,
  setIsSubscribed,
  setFollowedSellerIds,
  shopName,
  shopPhone,
  shopAvatarUrl,
  onClose,
  onSelectProduct,
  onToggleCart,
  onOrderProduct,
  onReport,
  onOpenClipTok,
  triggerToast,
}) => {
  // Panneau latéral du produit sélectionné (repliable de manière fluide)
  const [isDetailPanelOpen, setIsDetailPanelOpen] = useState(true);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [justCopiedShare, setJustCopiedShare] = useState(false);

  // Visionneuse photo plein écran avec zoom interactif
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const modalScrollRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);
  const hasDraggedRef = useRef(false);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const lastTapRef = useRef<number>(0);

  // Images réelles du produit (sans duplication factice)
  const rawImages = useMemo(() => {
    const imgs =
      product.imageUrls && product.imageUrls.length > 0
        ? product.imageUrls.filter(Boolean)
        : product.imageUrl
        ? [product.imageUrl]
        : [];
    // Dédupliquer tout en conservant l'ordre
    return Array.from(new Set(imgs));
  }, [product]);

  // Informations de la boutique vendeuse
  const currentSellerId = product.sellerId || product.seller_id || '';
  const currentSellerName = product.sellerName || product.seller_name || shopName || 'Boutique StudyCloud';
  const currentSellerPhone = product.sellerPhone || product.seller_phone || shopPhone || '';
  const currentSellerAvatar = product.sellerAvatarUrl || product.seller_avatar_url || shopAvatarUrl || '';
  const currentSellerSchool = product.sellerSchool || product.seller_school || '';
  const currentSellerFiliere = product.sellerFiliere || product.seller_filiere || '';
  const isCurrentSellerSubscribed = currentSellerId
    ? followedSellerIds.includes(currentSellerId)
    : isSubscribed;

  // Produits de la même boutique vs toute la marketplace
  const { sameShopProducts, allSortedProducts } = useMemo(() => {
    const normalize = (v?: string) => (v || '').trim().toLowerCase();
    const targetId = normalize(currentSellerId);
    const targetName = normalize(currentSellerName);

    const isSameSeller = (p: MarketplaceProductItem) => {
      const pId = normalize(p.sellerId || p.seller_id);
      const pName = normalize(p.sellerName || p.seller_name);
      if (targetId && pId) return pId === targetId;
      if (targetName && pName) return pName === targetName;
      return p.id === product.id;
    };

    const shopOnly = productsList.filter(isSameSeller);
    // Garantir que le produit actuel figure dans la liste boutique même si chargé isolément
    const shopWithCurrent = shopOnly.some((p) => p.id === product.id)
      ? shopOnly
      : [product, ...shopOnly];

    const others = productsList.filter((p) => !shopWithCurrent.some((sp) => sp.id === p.id));
    return {
      sameShopProducts: shopWithCurrent,
      allSortedProducts: [...shopWithCurrent, ...others],
    };
  }, [productsList, product, currentSellerId, currentSellerName]);

  // Onglet actif : 'shop' par défaut si la boutique possède au moins 3 produits, sinon 'all' pour afficher 3 produits/ligne directement
  const [gridScope, setGridScope] = useState<'shop' | 'all'>(() =>
    sameShopProducts.length >= 3 ? 'shop' : 'all'
  );

  // Réinitialiser l'état visuel à chaque changement de produit sélectionné
  useEffect(() => {
    setActiveImageIndex(0);
    setIsDescriptionExpanded(false);
    setShowActionMenu(false);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  }, [product.id]);

  // Si l'utilisateur ouvre la boutique d'un autre vendeur
  useEffect(() => {
    if (gridScope === 'shop' && sameShopProducts.length < 2 && allSortedProducts.length > sameShopProducts.length) {
      setGridScope('all');
    }
  }, [sameShopProducts.length, allSortedProducts.length, gridScope]);

  // Fermer le menu 3-traits au clic extérieur
  useEffect(() => {
    if (!showActionMenu) return;
    const handleOutside = () => setShowActionMenu(false);
    window.addEventListener('click', handleOutside);
    return () => window.removeEventListener('click', handleOutside);
  }, [showActionMenu]);

  // Gestion bouton retour mobile pour la lightbox plein écran
  useBackHandler(
    'product-image-lightbox',
    isLightboxOpen,
    () => {
      setIsLightboxOpen(false);
      setZoomScale(1);
      setPanOffset({ x: 0, y: 0 });
    },
    105
  );

  const resetZoom = useCallback(() => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  const clampZoom = useCallback((next: number) => Math.min(4, Math.max(1, Number(next.toFixed(2)))), []);

  const handleZoomIn = useCallback(() => {
    setZoomScale((prev) => clampZoom(prev + 0.5));
  }, [clampZoom]);

  const handleZoomOut = useCallback(() => {
    setZoomScale((prev) => {
      const next = clampZoom(prev - 0.5);
      if (next <= 1) setPanOffset({ x: 0, y: 0 });
      return next;
    });
  }, [clampZoom]);

  const openLightbox = useCallback(() => {
    if (rawImages.length === 0) return;
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setIsLightboxOpen(true);
  }, [rawImages.length]);

  const closeLightbox = useCallback(() => {
    setIsLightboxOpen(false);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  const goToPrevImage = useCallback(() => {
    if (rawImages.length <= 1) return;
    setActiveImageIndex((prev) => (prev - 1 + rawImages.length) % rawImages.length);
    resetZoom();
  }, [rawImages.length, resetZoom]);

  const goToNextImage = useCallback(() => {
    if (rawImages.length <= 1) return;
    setActiveImageIndex((prev) => (prev + 1) % rawImages.length);
    resetZoom();
  }, [rawImages.length, resetZoom]);

  // Raccourcis clavier dans la lightbox (Escape, flèches, +, -, 0)
  useEffect(() => {
    if (!isLightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToPrevImage();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToNextImage();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        resetZoom();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLightboxOpen, closeLightbox, goToPrevImage, goToNextImage, handleZoomIn, handleZoomOut, resetZoom]);

  // Gestion zoom à la molette dans la lightbox
  const handleLightboxWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    setZoomScale((prev) => {
      const next = clampZoom(prev + delta);
      if (next <= 1) setPanOffset({ x: 0, y: 0 });
      return next;
    });
  };

  // Drag-to-pan à la souris ou au doigt unique lorsque zoom > 1
  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoomScale <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    hasDraggedRef.current = false;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      originX: panOffset.x,
      originY: panOffset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current || zoomScale <= 1) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      hasDraggedRef.current = true;
    }
    const maxPan = 260 * zoomScale;
    setPanOffset({
      x: Math.max(-maxPan, Math.min(maxPan, dragStartRef.current.originX + dx)),
      y: Math.max(-maxPan, Math.min(maxPan, dragStartRef.current.originY + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setIsDragging(false);
      dragStartRef.current = null;
    }
  };

  // Double-clic / double-tap pour basculer 1x <-> 2.5x
  const handleImageToggleDoubleZoom = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (hasDraggedRef.current) {
      hasDraggedRef.current = false;
      return;
    }
    if (zoomScale > 1) {
      resetZoom();
    } else {
      setZoomScale(2.5);
    }
  };

  // Pinch-to-zoom tactile à 2 doigts sur mobile
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartScaleRef.current = zoomScale;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        if (zoomScale > 1) {
          resetZoom();
        } else {
          setZoomScale(2.5);
        }
      }
      lastTapRef.current = now;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / pinchStartDistRef.current;
      const next = clampZoom(pinchStartScaleRef.current * ratio);
      setZoomScale(next);
      if (next <= 1) setPanOffset({ x: 0, y: 0 });
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  // Abonnement vendeur
  const handleToggleFollow = async () => {
    const currentUserId = localStorage.getItem('unifolder_user_id') || 'default-user';
    const targetSellerId = currentSellerId || 'default-seller';
    const willFollow = !isCurrentSellerSubscribed;

    setIsSubscribed(willFollow);
    if (willFollow) {
      setFollowedSellerIds((prev) => [...new Set([...prev, targetSellerId])]);
      triggerToast(`Vous êtes maintenant abonné à ${currentSellerName} !`);
    } else {
      setFollowedSellerIds((prev) => prev.filter((id) => id !== targetSellerId));
      triggerToast(`Désabonné de ${currentSellerName}.`);
    }

    try {
      await StudyCloudAPI.toggleSellerFollow(currentUserId, targetSellerId, willFollow ? 'follow' : 'unfollow');
    } catch (e) {
      console.warn('Erreur toggle follow seller:', e);
    }
  };

  // Partage réel du lien produit/boutique
  const handleShareShop = async () => {
    const shareUrl = `${window.location.origin}/?product=${encodeURIComponent(product.id)}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {
      // fallback silencieux
    }
    setJustCopiedShare(true);
    triggerToast('Lien de la boutique et du produit copié !');
    window.setTimeout(() => setJustCopiedShare(false), 2200);
  };

  // Sélection d'un produit dans la grille : ouvre/réaffiche le panneau de manière fluide
  const handleCardClick = (item: MarketplaceProductItem) => {
    onSelectProduct(item);
    setIsDetailPanelOpen(true);
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && modalScrollRef.current) {
      modalScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const displayedProducts = gridScope === 'shop' ? sameShopProducts : allSortedProducts;
  const isProductInCart = cartItemIds.includes(product.id);
  const currentPhoto = rawImages[activeImageIndex] || rawImages[0] || null;
  const hasMultiplePhotos = rawImages.length > 1;

  return (
    <div
      id="product-detail-modal"
      ref={modalScrollRef}
      className={`fixed inset-0 ${
        isSidebarHidden ? 'md:left-0' : 'md:left-64'
      } z-[100000] bg-[#FDF6EE] dark:bg-[#0B0F17] flex flex-col animate-fadeIn overflow-y-auto text-left transition-[left] duration-300`}
    >
      {/* ===================== TOP STICKY HEADER ===================== */}
      <header className="sticky top-0 z-30 bg-[#FFF9F2]/95 dark:bg-[#101622]/95 backdrop-blur-md px-3 sm:px-5 lg:px-6 py-2.5 flex items-center justify-between gap-2 border-b border-orange-200/80 dark:border-slate-800 shadow-[0_2px_12px_rgba(234,88,12,0.06)]">
        {/* Gauche : Retour + Identité Boutique / Produit */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              setShowActionMenu(false);
              onClose();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FFFFFF] dark:bg-[#192132] hover:bg-orange-50 dark:hover:bg-[#232D42] text-stone-900 dark:text-white font-extrabold text-xs rounded-xl transition-all cursor-pointer border border-orange-200/90 dark:border-slate-700 shadow-xs active:scale-95 shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[#EA580C]" />
            <span>Retour</span>
          </button>

          <div className="hidden sm:flex items-center gap-2 min-w-0 pl-1 border-l border-orange-200/80 dark:border-slate-700/80">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#F97316] to-[#EA580C] flex items-center justify-center shadow-xs shrink-0">
              <DnaLogo size={17} />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-black text-[#EA580C] dark:text-orange-400 uppercase tracking-wider shrink-0">
                  StudyMarket
                </span>
                <span className="text-stone-300 dark:text-slate-600">•</span>
                <span className="text-xs font-extrabold text-stone-800 dark:text-slate-100 truncate max-w-[200px] lg:max-w-[320px]">
                  {currentSellerName}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-stone-500 dark:text-slate-400 truncate max-w-[240px] lg:max-w-[380px]">
                {product.title}
              </p>
            </div>
          </div>
        </div>

        {/* Droite : Basculer la fiche produit + Plein écran (masquer sidebar) + Menu 3 traits */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Bouton fluide pour masquer / réafficher le panneau produit sélectionné */}
          <button
            type="button"
            onClick={() => setIsDetailPanelOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-extrabold text-xs transition-all cursor-pointer border active:scale-95 ${
              isDetailPanelOpen
                ? 'bg-[#FFFFFF] dark:bg-[#192132] hover:bg-orange-50 dark:hover:bg-[#232D42] text-stone-800 dark:text-slate-100 border-orange-200/90 dark:border-slate-700 shadow-xs'
                : 'bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white border-orange-400/70 shadow-md shadow-orange-500/20'
            }`}
            title={
              isDetailPanelOpen
                ? 'Masquer la fiche pour afficher tous les produits sur tout l’écran'
                : 'Réafficher la fiche du produit sélectionné'
            }
          >
            {isDetailPanelOpen ? (
              <>
                <PanelLeftClose className="w-3.5 h-3.5 text-[#EA580C]" />
                <span className="hidden xs:inline">Masquer la fiche</span>
                <span className="xs:hidden">Grille</span>
              </>
            ) : (
              <>
                <PanelLeftOpen className="w-3.5 h-3.5 text-white" />
                <span>Voir la fiche</span>
              </>
            )}
          </button>

          {/* Bouton Plein écran pour masquer la barre latérale StudyCloud (desktop) */}
          <ViewerSuperExpandButton
            accent="orange"
            expandLevel={isSidebarHidden ? 2 : 1}
            onExpandChange={(nextLevel) => setViewerExpandLevel(nextLevel >= 2 ? 2 : 0)}
          />

          {/* Menu 3 traits : Modération & Signalement */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowActionMenu((prev) => !prev);
              }}
              className="p-2 rounded-xl bg-[#FFFFFF] dark:bg-[#192132] hover:bg-orange-50 dark:hover:bg-[#232D42] text-stone-800 dark:text-white border border-orange-200/90 dark:border-slate-700 transition cursor-pointer flex items-center justify-center shadow-xs"
              title="Options et signalement"
              aria-label="Options produit"
            >
              <Menu className="w-4 h-4 stroke-[2.4]" />
            </button>

            {showActionMenu && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-full mt-2 w-60 bg-[#FFFFFF] dark:bg-[#151D2E] border border-orange-200 dark:border-slate-700 rounded-2xl shadow-2xl py-1.5 z-50 animate-fadeIn"
              >
                <div className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-stone-400 dark:text-slate-400 border-b border-orange-100 dark:border-slate-800 mb-1">
                  Modération &amp; Signalement
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowActionMenu(false);
                    onReport({
                      targetType: 'product',
                      targetId: product.id,
                      targetTitle: product.title || 'Produit Marketplace',
                      targetSubtitle: `${product.price || ''}${currentSellerName ? ` • ${currentSellerName}` : ''}`,
                    });
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 transition cursor-pointer"
                >
                  <Flag className="w-4 h-4 shrink-0" />
                  <span>Signaler ce produit</span>
                </button>
                {currentSellerId && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionMenu(false);
                      onReport({
                        targetType: 'shop',
                        targetId: String(currentSellerId),
                        targetTitle: `Boutique : ${currentSellerName}`,
                        targetSubtitle: 'Signalement de la boutique vendeuse',
                      });
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-2.5 transition cursor-pointer"
                  >
                    <Store className="w-4 h-4 shrink-0" />
                    <span>Signaler cette boutique</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ===================== FULL-WIDTH BODY CONTENT ===================== */}
      <div className="flex-1 w-full px-3 sm:px-5 lg:px-6 py-4 pb-12">
        <div className="flex flex-col lg:flex-row items-start w-full">
          {/* ============ PANNEAU GAUCHE : PRODUIT SÉLECTIONNÉ (REPLIABLE FLUIDEMENT) ============ */}
          <aside
            aria-hidden={!isDetailPanelOpen}
            className={`transition-all duration-300 ease-out shrink-0 lg:sticky lg:top-[68px] ${
              isDetailPanelOpen
                ? 'w-full lg:w-[375px] xl:w-[415px] 2xl:w-[450px] opacity-100 translate-x-0 mb-5 lg:mb-0 lg:mr-5 max-h-[2400px]'
                : 'w-full lg:w-0 max-h-0 lg:max-h-[2400px] opacity-0 -translate-x-4 pointer-events-none overflow-hidden mb-0 lg:mr-0'
            }`}
          >
            <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-3xl border border-orange-200/90 dark:border-slate-700/80 shadow-[0_12px_36px_-10px_rgba(234,88,12,0.14)] overflow-hidden">
              {/* Mini barre du panneau : Catégorie + Bouton fermer le panneau */}
              <div className="px-4 py-2.5 bg-gradient-to-r from-[#FFF7ED] to-[#FFEDD5]/60 dark:from-[#1B2234] dark:to-[#171D2C] border-b border-orange-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1C1917] text-white text-[10px] font-black tracking-wider uppercase shrink-0 shadow-xs">
                    <DnaLogo size={12} />
                    <span>StudyCloud</span>
                  </span>
                  {product.category && (
                    <span className="px-2.5 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-[#C2410C] dark:text-orange-300 border border-orange-200 dark:border-orange-800/60 text-[10px] font-extrabold truncate">
                      {product.category}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setIsDetailPanelOpen(false)}
                  className="p-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#232D42] hover:bg-orange-100 dark:hover:bg-slate-700 text-stone-600 dark:text-slate-300 hover:text-[#EA580C] border border-orange-200/80 dark:border-slate-600 transition cursor-pointer shrink-0 flex items-center gap-1 text-[11px] font-bold"
                  title="Fermer ce panneau pour afficher tous les produits sur tout l'écran"
                  aria-label="Fermer la fiche produit"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>

              {/* Galerie photo cliquable pour zoom plein écran */}
              <div className="p-3.5 pb-2">
                <div
                  onClick={openLightbox}
                  className={`relative w-full h-64 sm:h-72 lg:h-[300px] rounded-2xl bg-[#FAF6F0] dark:bg-[#0C111C] border border-orange-100 dark:border-slate-800 flex items-center justify-center overflow-hidden group ${
                    currentPhoto ? 'cursor-zoom-in' : ''
                  }`}
                  title={currentPhoto ? 'Cliquer pour ouvrir en plein écran et zoomer' : undefined}
                >
                  {currentPhoto ? (
                    <>
                      <img
                        src={currentPhoto}
                        alt={`${product.title} - Photo ${activeImageIndex + 1}`}
                        className="w-full h-full object-contain p-3 transition-transform duration-300 group-hover:scale-[1.03] select-none"
                      />

                      {/* Bouton discret d'invitation au zoom plein écran */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openLightbox();
                        }}
                        className="absolute bottom-3 left-3 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-stone-900/80 hover:bg-[#EA580C] text-white text-[11px] font-extrabold backdrop-blur-sm shadow-md transition-all cursor-pointer"
                        title="Agrandir et zoomer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span>Zoom plein écran</span>
                      </button>

                      {/* Compteur photo */}
                      <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-stone-900/80 text-white font-extrabold text-[10px] backdrop-blur-sm">
                        {activeImageIndex + 1} / {rawImages.length}
                      </span>

                      {/* Flèches Précédent / Suivant si plusieurs photos */}
                      {hasMultiplePhotos && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              goToPrevImage();
                            }}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-stone-900/75 hover:bg-[#EA580C] text-white flex items-center justify-center shadow-md transition cursor-pointer"
                            aria-label="Image précédente"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              goToNextImage();
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-stone-900/75 hover:bg-[#EA580C] text-white flex items-center justify-center shadow-md transition cursor-pointer"
                            aria-label="Image suivante"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-stone-300 dark:text-slate-600 gap-2">
                      <Package className="w-14 h-14 stroke-[1.3]" />
                      <span className="text-xs font-bold text-stone-400">Aucun aperçu disponible</span>
                    </div>
                  )}
                </div>

                {/* Bandeau de miniatures cliquables si plusieurs images */}
                {hasMultiplePhotos && (
                  <div className="flex items-center gap-2 mt-2.5 overflow-x-auto pb-1 scrollbar-none">
                    {rawImages.map((imgUrl, idx) => (
                      <button
                        key={`${product.id}-thumb-${idx}`}
                        type="button"
                        onClick={() => setActiveImageIndex(idx)}
                        className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 p-1 bg-[#FAF6F0] dark:bg-[#0E1422] transition-all cursor-pointer ${
                          idx === activeImageIndex
                            ? 'border-[#EA580C] shadow-sm scale-[1.03]'
                            : 'border-orange-100 dark:border-slate-700 opacity-70 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={imgUrl}
                          alt={`Miniature ${idx + 1}`}
                          className="w-full h-full object-contain rounded-lg"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Détails produit : Titre, Prix, Badges, Description */}
              <div className="px-4 pb-4 pt-1 space-y-3.5">
                <div className="space-y-1.5">
                  <h1 className="font-black text-lg sm:text-xl text-stone-900 dark:text-white leading-snug tracking-tight">
                    {product.title}
                  </h1>

                  <div className="flex items-baseline justify-between gap-2 flex-wrap pt-0.5">
                    <div className="font-black text-2xl sm:text-[26px] text-[#EA580C] dark:text-[#FB923C] tracking-tight">
                      {product.price}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {typeof product.views === 'number' && product.views > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-orange-200/70 dark:border-slate-700 text-[10px] font-bold">
                          <Eye className="w-3 h-3 text-[#EA580C]" />
                          {product.views}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 text-[10px] font-extrabold">
                        <CheckCircle2 className="w-3 h-3" />
                        Disponible
                      </span>
                    </div>
                  </div>
                </div>

                {/* Description structurée */}
                <div className="p-3 rounded-2xl bg-[#FFFBF5] dark:bg-[#0E1422] border border-orange-200/60 dark:border-slate-800 space-y-1.5">
                  <h4 className="font-black text-[10px] uppercase tracking-wider text-[#C2410C] dark:text-orange-400">
                    Description du produit
                  </h4>
                  <p
                    className={`text-xs text-stone-700 dark:text-slate-300 leading-relaxed whitespace-pre-line font-medium ${
                      !isDescriptionExpanded && product.description && product.description.length > 110
                        ? 'line-clamp-3'
                        : ''
                    }`}
                  >
                    {product.description || 'Aucune description détaillée fournie pour ce produit.'}
                  </p>
                  {product.description && product.description.length > 110 && (
                    <button
                      type="button"
                      onClick={() => setIsDescriptionExpanded((prev) => !prev)}
                      className="text-[11px] font-extrabold text-[#EA580C] hover:text-[#C2410C] flex items-center gap-1 cursor-pointer pt-1"
                    >
                      <span>{isDescriptionExpanded ? 'Réduire' : 'Lire la suite'}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${isDescriptionExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                  )}
                </div>

                {/* Boutons d'action principaux */}
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onToggleCart(product.id, product.title)}
                    className={`py-3 px-3.5 font-extrabold text-xs rounded-2xl border transition-all cursor-pointer flex items-center justify-center gap-1.5 shrink-0 active:scale-95 ${
                      isProductInCart
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                        : 'bg-[#FFF7ED] dark:bg-[#1C2436] hover:bg-orange-100 dark:hover:bg-[#253048] text-stone-800 dark:text-slate-100 border-orange-200 dark:border-slate-700'
                    }`}
                    title={isProductInCart ? 'Retirer du panier' : 'Ajouter au panier'}
                  >
                    <ShoppingCart
                      className={`w-4 h-4 ${
                        isProductInCart ? 'text-[#EA580C] fill-[#EA580C]/20' : 'text-[#EA580C]'
                      }`}
                    />
                    <span>{isProductInCart ? 'Ajouté ✓' : 'Panier'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOrderProduct(product)}
                    className="flex-1 py-3 px-4 bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white font-black text-sm rounded-2xl transition-all cursor-pointer text-center shadow-[0_6px_18px_-4px_rgba(234,88,12,0.55)] active:scale-[0.98]"
                  >
                    Commander maintenant
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* ============ COLONNE DROITE : BOUTIQUE & GRILLE PRODUITS (3/LIGNE OU PLEIN ÉCRAN) ============ */}
          <main className="flex-1 min-w-0 w-full space-y-4 transition-all duration-300">
            {/* Carte profil de la boutique (Design moderne et compact StudyCloud Orange) */}
            <section className="bg-[#FFFFFF] dark:bg-[#131926] rounded-3xl border border-orange-200/90 dark:border-slate-700/80 p-3.5 sm:p-4 shadow-[0_6px_24px_-8px_rgba(234,88,12,0.1)]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                {/* Identité Boutique */}
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-100 dark:from-orange-950/70 dark:to-amber-950/70 border-2 border-orange-300/90 dark:border-orange-700/70 overflow-hidden shrink-0 shadow-sm flex items-center justify-center font-black text-[#C2410C] dark:text-orange-300 text-base">
                    {currentSellerAvatar ? (
                      <img
                        src={currentSellerAvatar}
                        alt={currentSellerName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      currentSellerName.substring(0, 2).toUpperCase()
                    )}
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h2 className="font-black text-base sm:text-lg text-stone-900 dark:text-white truncate">
                        {currentSellerName}
                      </h2>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950/60 text-[#EA580C] dark:text-orange-300 border border-orange-200/80 dark:border-orange-800/60 text-[10px] font-extrabold shrink-0">
                        <BadgeCheck className="w-3 h-3" />
                        Boutique vérifiée
                      </span>
                    </div>

                    <div className="flex items-center flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone-600 dark:text-slate-300 font-semibold">
                      {currentSellerPhone && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <Phone className="w-3 h-3 text-[#EA580C] shrink-0" />
                          {currentSellerPhone}
                        </span>
                      )}
                      {(currentSellerSchool || currentSellerFiliere) && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-stone-500 dark:text-slate-400 truncate">
                          <GraduationCap className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          {[currentSellerSchool, currentSellerFiliere].filter(Boolean).join(' • ')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions Boutique : Discuter ClipTok + S'abonner + Partager */}
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  {onOpenClipTok && currentSellerId && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenClipTok({
                          targetUserId: String(currentSellerId),
                          targetName: currentSellerName,
                          targetAvatar: currentSellerAvatar,
                          targetPhone: currentSellerPhone,
                          targetRole: 'boutique',
                          product,
                        })
                      }
                      className="flex-1 sm:flex-none px-4 py-2.5 bg-gradient-to-r from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white font-extrabold text-xs rounded-2xl shadow-[0_6px_18px_-4px_rgba(192,38,211,0.55)] cursor-pointer transition-all flex items-center justify-center gap-1.5 active:scale-95"
                      title={`Discuter avec ${currentSellerName} sur ClipTok`}
                    >
                      <MessageCircle className="w-3.5 h-3.5 fill-white/15" />
                      <span>ClipTok</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleToggleFollow}
                    className={`flex-1 sm:flex-none px-4 py-2.5 font-extrabold text-xs rounded-2xl border transition-all cursor-pointer active:scale-95 ${
                      isCurrentSellerSubscribed
                        ? 'bg-orange-50 dark:bg-orange-950/50 text-[#C2410C] dark:text-orange-300 border-orange-300 dark:border-orange-700'
                        : 'bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white border-orange-400 shadow-md shadow-orange-500/20'
                    }`}
                  >
                    {isCurrentSellerSubscribed ? 'Abonné ✓' : "S'abonner"}
                  </button>

                  <button
                    type="button"
                    onClick={handleShareShop}
                    className="flex-1 sm:flex-none px-4 py-2.5 bg-[#FFFBF5] dark:bg-[#1B2335] hover:bg-orange-50 dark:hover:bg-[#242F46] text-stone-800 dark:text-slate-100 font-extrabold text-xs rounded-2xl border border-orange-200 dark:border-slate-700 cursor-pointer transition-all flex items-center justify-center gap-1.5 active:scale-95"
                  >
                    {justCopiedShare ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700 dark:text-emerald-400">Copié</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5 text-[#EA580C]" />
                        <span>Partager</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {/* En-tête de la grille produits + Sélecteur Boutique / Marketplace */}
            <div className="flex items-center justify-between flex-wrap gap-2.5 px-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setGridScope('shop')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer border flex items-center gap-1.5 ${
                    gridScope === 'shop'
                      ? 'bg-[#EA580C] text-white border-[#EA580C] shadow-sm shadow-orange-500/25'
                      : 'bg-[#FFFFFF] dark:bg-[#131926] text-stone-700 dark:text-slate-300 border-orange-200/80 dark:border-slate-700 hover:bg-orange-50 dark:hover:bg-[#1C2436]'
                  }`}
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Produits de la boutique</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                      gridScope === 'shop'
                        ? 'bg-black/20 text-white'
                        : 'bg-orange-100 dark:bg-slate-800 text-[#C2410C] dark:text-orange-300'
                    }`}
                  >
                    {sameShopProducts.length}
                  </span>
                </button>

                {allSortedProducts.length > sameShopProducts.length && (
                  <button
                    type="button"
                    onClick={() => setGridScope('all')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer border flex items-center gap-1.5 ${
                      gridScope === 'all'
                        ? 'bg-[#EA580C] text-white border-[#EA580C] shadow-sm shadow-orange-500/25'
                        : 'bg-[#FFFFFF] dark:bg-[#131926] text-stone-700 dark:text-slate-300 border-orange-200/80 dark:border-slate-700 hover:bg-orange-50 dark:hover:bg-[#1C2436]'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Toute la Marketplace</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                        gridScope === 'all'
                          ? 'bg-black/20 text-white'
                          : 'bg-orange-100 dark:bg-slate-800 text-[#C2410C] dark:text-orange-300'
                      }`}
                    >
                      {allSortedProducts.length}
                    </span>
                  </button>
                )}
              </div>

              <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#EA580C]" />
                {isDetailPanelOpen
                  ? 'Cliquez un produit pour voir ses détails'
                  : 'Mode grille complète — cliquez un produit pour ouvrir sa fiche'}
              </span>
            </div>

            {/* Grille Produits : 3 produits sur la même ligne quand le panneau est ouvert, jusqu'à 5 en plein écran */}
            <div
              className={`grid gap-3 sm:gap-3.5 transition-all duration-300 ${
                isDetailPanelOpen
                  ? 'grid-cols-2 sm:grid-cols-3'
                  : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'
              }`}
            >
              {displayedProducts.map((item, idx) => {
                const displayImages =
                  item.imageUrls && item.imageUrls.length > 0
                    ? item.imageUrls.filter(Boolean)
                    : item.imageUrl
                    ? [item.imageUrl]
                    : [];
                const isSelected = item.id === product.id;
                const inCart = cartItemIds.includes(item.id);
                const itemIsSameShop = sameShopProducts.some((sp) => sp.id === item.id);

                return (
                  <article
                    key={`${item.id}-detail-grid-${idx}`}
                    onClick={() => handleCardClick(item)}
                    className={`bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl overflow-hidden flex flex-col justify-between text-left cursor-pointer group transition-all duration-200 hover:-translate-y-0.5 ${
                      isSelected
                        ? 'border-2 border-[#EA580C] ring-2 ring-orange-400/35 shadow-[0_8px_24px_-6px_rgba(234,88,12,0.28)]'
                        : 'border border-orange-200/80 dark:border-slate-700/80 hover:border-[#EA580C]/70 shadow-xs hover:shadow-lg'
                    }`}
                  >
                    <div>
                      {/* Zone Image Produit */}
                      <div className="w-full h-40 sm:h-44 lg:h-48 bg-[#FAF6F0] dark:bg-[#0D121E] relative overflow-hidden flex items-center justify-center p-2.5 border-b border-orange-100/80 dark:border-slate-800">
                        {isSelected && (
                          <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full bg-[#EA580C] text-white text-[9px] font-black uppercase tracking-wider shadow-sm">
                            Sélectionné
                          </span>
                        )}
                        {!isSelected && gridScope === 'all' && itemIsSameShop && (
                          <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/80 text-[#C2410C] dark:text-orange-300 border border-orange-200 dark:border-orange-800 text-[9px] font-extrabold">
                            Cette boutique
                          </span>
                        )}

                        {/* Bouton panier rapide circulaire */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleCart(item.id, item.title);
                          }}
                          className={`absolute bottom-2 right-2 z-10 w-8 h-8 rounded-full flex items-center justify-center shadow-md transition-all cursor-pointer active:scale-90 ${
                            inCart
                              ? 'bg-stone-900 text-orange-400 ring-2 ring-orange-400'
                              : 'bg-[#EA580C] hover:bg-[#C2410C] text-white'
                          }`}
                          title={inCart ? 'Retirer du panier' : 'Ajouter au panier'}
                          aria-label={inCart ? 'Retirer du panier' : 'Ajouter au panier'}
                        >
                          {inCart ? (
                            <Check className="w-4 h-4 stroke-[2.6]" />
                          ) : (
                            <ShoppingCart className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {displayImages.length > 0 ? (
                          <img
                            src={displayImages[0]}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-stone-300 dark:text-slate-600">
                            <Package className="w-10 h-10 stroke-[1.4]" />
                          </div>
                        )}
                      </div>

                      {/* Titre & Description */}
                      <div className="p-2.5 sm:p-3 space-y-1">
                        <h4
                          className="font-extrabold text-xs sm:text-[13px] text-stone-900 dark:text-white line-clamp-2 leading-snug group-hover:text-[#EA580C] transition-colors min-h-[2.2rem]"
                          title={item.title}
                        >
                          {item.title}
                        </h4>
                        {item.description && (
                          <p
                            className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate"
                            title={item.description}
                          >
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Prix & Bouton Commander Orange */}
                    <div className="px-2.5 sm:px-3 pb-2.5 sm:pb-3 pt-0.5 space-y-2">
                      <div className="font-black text-sm sm:text-[15px] text-[#EA580C] dark:text-[#FB923C] truncate">
                        {item.price}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOrderProduct(item);
                        }}
                        className="w-full py-2 bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white font-extrabold text-[11px] sm:text-xs rounded-xl shadow-xs transition-all cursor-pointer text-center active:scale-[0.98]"
                      >
                        Commander
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </main>
        </div>
      </div>

      {/* ===================== VISIONNEUSE PLEIN ÉCRAN AVEC ZOOM INTERACTIF ===================== */}
      {isLightboxOpen && currentPhoto && (
        <div
          className="fixed inset-0 z-[100020] bg-[#090B10]/96 backdrop-blur-md flex flex-col select-none animate-fadeIn"
          onWheel={handleLightboxWheel}
        >
          {/* Barre supérieure Lightbox : Titre + Contrôles de Zoom + Fermer */}
          <div className="px-3 sm:px-6 py-3 flex items-center justify-between gap-3 border-b border-white/10 bg-black/40 z-20">
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="px-2.5 py-1 rounded-lg bg-[#EA580C] text-white text-[11px] font-black shrink-0">
                {activeImageIndex + 1} / {rawImages.length}
              </span>
              <span className="text-xs sm:text-sm font-bold text-white/90 truncate">
                {product.title}
              </span>
            </div>

            {/* Contrôles de Zoom */}
            <div className="flex items-center gap-1 sm:gap-1.5 bg-stone-900/90 border border-stone-700/80 rounded-2xl p-1 shrink-0">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomScale <= 1}
                className="p-1.5 sm:p-2 rounded-xl text-white hover:bg-stone-700/80 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                title="Dézoomer (-)"
                aria-label="Dézoomer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={resetZoom}
                className="px-2 sm:px-2.5 py-1 rounded-xl text-xs font-black text-orange-300 hover:bg-stone-700/80 transition cursor-pointer min-w-[52px] text-center"
                title="Réinitialiser le zoom (100%)"
              >
                {Math.round(zoomScale * 100)}%
              </button>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomScale >= 4}
                className="p-1.5 sm:p-2 rounded-xl text-white hover:bg-stone-700/80 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                title="Zoomer (+)"
                aria-label="Zoomer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              {zoomScale > 1 && (
                <button
                  type="button"
                  onClick={resetZoom}
                  className="p-1.5 sm:p-2 rounded-xl text-stone-200 hover:text-white hover:bg-stone-700/80 transition cursor-pointer"
                  title="Réinitialiser"
                  aria-label="Réinitialiser le zoom"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={closeLightbox}
              className="flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl bg-stone-900/90 hover:bg-[#EA580C] text-white text-xs font-extrabold border border-stone-700/80 transition cursor-pointer shrink-0"
              title="Fermer (Échap)"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Fermer</span>
            </button>
          </div>

          {/* Zone centrale interactive (Zoom molette, double-clic, glisser-déplacer, pincement mobile) */}
          <div
            className={`flex-1 relative flex items-center justify-center overflow-hidden touch-none ${
              zoomScale > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
            }`}
            onClick={() => {
              if (zoomScale === 1 && !hasDraggedRef.current) {
                closeLightbox();
              }
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            <img
              src={currentPhoto}
              alt={`${product.title} - Zoom`}
              draggable={false}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={handleImageToggleDoubleZoom}
              style={{
                transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoomScale})`,
                transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="max-w-[92vw] max-h-[78vh] object-contain rounded-xl shadow-2xl select-none"
            />

            {/* Flèches Précédent / Suivant si plusieurs photos */}
            {hasMultiplePhotos && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToPrevImage();
                  }}
                  className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 hover:bg-[#EA580C] text-white border border-white/20 flex items-center justify-center shadow-xl transition cursor-pointer z-20"
                  aria-label="Photo précédente"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToNextImage();
                  }}
                  className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 hover:bg-[#EA580C] text-white border border-white/20 flex items-center justify-center shadow-xl transition cursor-pointer z-20"
                  aria-label="Photo suivante"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </>
            )}

            {/* Aide discrète en bas de la zone d'image */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-black/65 border border-white/15 text-[11px] font-semibold text-white/80 pointer-events-none whitespace-nowrap">
              {zoomScale > 1
                ? 'Glissez pour déplacer • Double-cliquez pour réinitialiser'
                : 'Molette, pincement ou double-clic pour zoomer'}
            </div>
          </div>

          {/* Miniatures en bas de la lightbox si plusieurs photos */}
          {hasMultiplePhotos && (
            <div className="px-4 py-3 bg-black/50 border-t border-white/10 flex items-center justify-center gap-2 overflow-x-auto z-20">
              {rawImages.map((imgUrl, idx) => (
                <button
                  key={`lb-thumb-${idx}`}
                  type="button"
                  onClick={() => {
                    setActiveImageIndex(idx);
                    resetZoom();
                  }}
                  className={`w-14 h-14 rounded-xl overflow-hidden border-2 p-1 bg-stone-900/90 shrink-0 transition cursor-pointer ${
                    idx === activeImageIndex
                      ? 'border-[#EA580C] scale-105'
                      : 'border-stone-700/80 opacity-65 hover:opacity-100'
                  }`}
                >
                  <img src={imgUrl} alt={`Aperçu ${idx + 1}`} className="w-full h-full object-contain rounded-md" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
