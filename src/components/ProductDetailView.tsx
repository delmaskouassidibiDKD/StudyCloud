import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  MoreVertical,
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
  Heart,
  Star,
  MessageCircle,
  Send,
  Trash2,
  ArrowRight,
  Video,
  Play,
} from 'lucide-react';
import { DnaLogo } from './DnaLogo';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { setViewerExpandLevel } from '../utils/viewerExpandManager';
import { StudyCloudAPI } from '../services/api';
import { ReportContentTarget } from './ReportContentModal';
import { MarketplaceProductItem } from './MarketplaceStorefront';
import { ClipTokInitialTarget } from './ClipTokView';
import { useBackHandler } from '../services/backNavigation';

interface ProductReviewItem {
  id: string;
  product_id: string;
  user_id: string;
  user_name: string;
  user_avatar?: string;
  rating: number;
  comment: string;
  seller_reply?: string;
  seller_reply_at?: string;
  created_at: string;
}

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

const parseNumericPrice = (priceStr?: string): number | null => {
  if (!priceStr) return null;
  const cleaned = priceStr.replace(/\s+/g, '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) || num <= 0 ? null : num;
};

const getRealProductPromo = (
  item: Pick<MarketplaceProductItem, 'price' | 'currency' | 'compare_at_price'>
): { oldPriceText: string; discountPct: number } | null => {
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
};

const formatReviewDate = (raw?: string): string => {
  if (!raw) return 'À l’instant';
  try {
    const iso = raw.includes('T') ? raw : raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z');
    const dt = new Date(iso);
    if (isNaN(dt.getTime())) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
    if (diffSec < 60) return 'À l’instant';
    if (diffSec < 3600) return `Il y a ${Math.floor(diffSec / 60)} min`;
    if (diffSec < 86400) return `Il y a ${Math.floor(diffSec / 3600)} h`;
    if (diffSec < 86400 * 30) return `Il y a ${Math.floor(diffSec / 86400)} j`;
    return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
};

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
  // Desktop : panneau latéral gauche repliable fluidement
  const [isDetailPanelOpen, setIsDetailPanelOpen] = useState(true);
  const [desktopRightTab, setDesktopRightTab] = useState<'shop' | 'similar'>('shop');

  // Mobile : vue directe produit -> clic "Voir la boutique" -> vue boutique -> clic produit -> retour revient à la boutique
  const [mobileView, setMobileView] = useState<'product' | 'shop'>('product');
  const [openedFromShop, setOpenedFromShop] = useState(false);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [justCopiedShare, setJustCopiedShare] = useState(false);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [noVideoNotice, setNoVideoNotice] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');

  useEffect(() => {
    setIsVideoModalOpen(false);
    setNoVideoNotice(false);
    const vars = Array.isArray(product.variants) ? product.variants : [];
    setSelectedVariantId(vars.length > 0 ? String(vars[0].id || '') : '');
  }, [product.id]);

  // Favoris (cœur synchronisé avec StudyMarket + D1 en temps réel)
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('studycloud_market_wishlist');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const isFavorited = wishlistIds.includes(product.id);

  const handleToggleItemFavorite = useCallback((itemId: string) => {
    const uid = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || 'anonymous';
    setWishlistIds((prev) => {
      const exists = prev.includes(itemId);
      const next = exists ? prev.filter((id) => id !== itemId) : [...prev, itemId];
      try {
        localStorage.setItem('studycloud_market_wishlist', JSON.stringify(next));
        window.dispatchEvent(new Event('studycloud-wishlist-updated'));
      } catch {}
      StudyCloudAPI.trackProductInteraction(uid, itemId, exists ? 'unfavorite' : 'favorite').catch(() => {});
      triggerToast(exists ? 'Retiré des favoris' : 'Ajouté aux favoris');
      return next;
    });
  }, [triggerToast]);

  const handleToggleFavorite = () => {
    handleToggleItemFavorite(product.id);
  };

  // Avis & Commentaires (Cloudflare D1 en direct)
  const [reviews, setReviews] = useState<ProductReviewItem[]>([]);
  const [averageRating, setAverageRating] = useState<number>(0);
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);
  const [reviewRatingInput, setReviewRatingInput] = useState<number>(5);
  const [reviewHoverRating, setReviewHoverRating] = useState<number>(0);
  const [reviewCommentInput, setReviewCommentInput] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  const currentUserId =
    typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') || '' : '';

  // Visionneuse photo plein écran avec zoom interactif
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const modalScrollRef = useRef<HTMLDivElement | null>(null);
  const desktopLeftScrollRef = useRef<HTMLElement | null>(null);
  const mobileReviewsSectionRef = useRef<HTMLDivElement | null>(null);
  const desktopReviewsSectionRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);
  const hasDraggedRef = useRef(false);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const lastTapRef = useRef<number>(0);

  // Images réelles du produit
  const rawImages = useMemo(() => {
    const imgs =
      product.imageUrls && product.imageUrls.length > 0
        ? product.imageUrls.filter(Boolean)
        : product.imageUrl
        ? [product.imageUrl]
        : [];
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

  // Produits de la boutique vs Produits similaires (toute la Marketplace, pas uniquement cette boutique)
  const { sameShopProducts, similarProducts } = useMemo(() => {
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
    const shopWithCurrent = shopOnly.some((p) => p.id === product.id)
      ? shopOnly
      : [product, ...shopOnly];

    // Produits similaires à travers TOUTE la Marketplace (priorité catégorie + mots-clés similaires, puis autres boutiques)
    const targetCat = normalize(product.category);
    const targetWords = normalize(product.title)
      .split(/[^a-z0-9à-ÿ]+/i)
      .filter((w) => w.length >= 3);

    const candidates = productsList
      .filter((p) => p.id !== product.id)
      .map((p) => {
        let score = 0;
        if (targetCat && normalize(p.category) === targetCat) score += 10;
        const pTitle = normalize(p.title);
        const pDesc = normalize(p.description);
        for (const w of targetWords) {
          if (pTitle.includes(w)) score += 4;
          else if (pDesc.includes(w)) score += 1;
        }
        // Favoriser légèrement la diversité des autres boutiques tout en gardant les vrais similaires
        if (!isSameSeller(p)) score += 2;
        return { p, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.p);

    return {
      sameShopProducts: shopWithCurrent,
      similarProducts: candidates,
    };
  }, [productsList, product, currentSellerId, currentSellerName]);

  // Charger les avis D1 en direct pour le produit affiché (et pré-remplir si l'utilisateur a déjà noté)
  useEffect(() => {
    let active = true;
    setIsLoadingReviews(true);
    setReviews([]);
    setAverageRating(0);
    setReviewCommentInput('');
    setReviewRatingInput(5);

    StudyCloudAPI.getProductReviews(product.id)
      .then((res) => {
        if (!active) return;
        if (res && res.success && Array.isArray(res.reviews)) {
          setReviews(res.reviews);
          setAverageRating(Number(res.averageRating || 0));
          const mine = currentUserId ? res.reviews.find((r: any) => String(r.user_id) === String(currentUserId)) : null;
          if (mine) {
            setReviewRatingInput(Math.max(1, Math.min(5, Number(mine.rating) || 5)));
            setReviewCommentInput(String(mine.comment || ''));
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingReviews(false);
      });

    return () => {
      active = false;
    };
  }, [product.id, currentUserId]);

  // Réinitialiser l'état visuel à chaque changement de produit
  useEffect(() => {
    setActiveImageIndex(0);
    setIsDescriptionExpanded(false);
    setShowActionMenu(false);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  }, [product.id]);

  // Fermer le menu 3-points au clic extérieur
  useEffect(() => {
    if (!showActionMenu) return;
    const handleOutside = () => setShowActionMenu(false);
    window.addEventListener('click', handleOutside);
    return () => window.removeEventListener('click', handleOutside);
  }, [showActionMenu]);

  // Gestion bouton retour mobile pour la lightbox plein écran
  useBackHandler(
    isLightboxOpen,
    () => {
      setIsLightboxOpen(false);
      setZoomScale(1);
      setPanOffset({ x: 0, y: 0 });
    },
    'product-image-lightbox'
  );

  // Gestion bouton retour mobile pour la navigation Boutique <-> Produit
  useBackHandler(
    mobileView === 'shop' || openedFromShop,
    () => {
      if (mobileView === 'product' && openedFromShop) {
        setMobileView('shop');
        setOpenedFromShop(false);
        modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (mobileView === 'shop') {
        setMobileView('product');
        setOpenedFromShop(false);
        modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    'product-shop-nav'
  );

  const handleHeaderBack = () => {
    setShowActionMenu(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      // Sur mobile : si on est dans un produit ouvert depuis la boutique -> revenir à la boutique
      if (mobileView === 'product' && openedFromShop) {
        setMobileView('shop');
        setOpenedFromShop(false);
        modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      // Si on est dans la vue boutique -> revenir au produit
      if (mobileView === 'shop') {
        setMobileView('product');
        setOpenedFromShop(false);
        modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    onClose();
  };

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

  const handleLightboxWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    setZoomScale((prev) => {
      const next = clampZoom(prev + delta);
      if (next <= 1) setPanOffset({ x: 0, y: 0 });
      return next;
    });
  };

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
      } catch {}
      setIsDragging(false);
      dragStartRef.current = null;
    }
  };

  const handleImageToggleDoubleZoom = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (hasDraggedRef.current) {
      hasDraggedRef.current = false;
      return;
    }
    if (zoomScale > 1) resetZoom();
    else setZoomScale(2.5);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartScaleRef.current = zoomScale;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        if (zoomScale > 1) resetZoom();
        else setZoomScale(2.5);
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
    const uid = localStorage.getItem('unifolder_user_id') || 'default-user';
    const targetSellerId = currentSellerId || 'default-seller';
    const willFollow = !isCurrentSellerSubscribed;

    setIsSubscribed(willFollow);
    if (willFollow) {
      setFollowedSellerIds((prev) => [...new Set([...prev, targetSellerId])]);
      triggerToast(`Abonné à ${currentSellerName}`);
    } else {
      setFollowedSellerIds((prev) => prev.filter((id) => id !== targetSellerId));
      triggerToast(`Désabonné de ${currentSellerName}`);
    }

    try {
      await StudyCloudAPI.toggleSellerFollow(uid, targetSellerId, willFollow ? 'follow' : 'unfollow');
    } catch (e) {
      console.warn('Erreur toggle follow seller:', e);
    }
  };

  // Partage du lien produit (comptabilisé en temps réel dans D1)
  const handleShareShop = async () => {
    const shareUrl = `${window.location.origin}/?product=${encodeURIComponent(product.id)}`;
    const uid = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || 'anonymous';
    StudyCloudAPI.trackProductInteraction(uid, product.id, 'share').catch(() => {});
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {}
    setJustCopiedShare(true);
    triggerToast('Lien copié dans le presse-papiers');
    window.setTimeout(() => setJustCopiedShare(false), 2200);
  };

  // Publication ou modification de l'avis unique de l'utilisateur
  const isOwnProduct = Boolean(
    currentUserId && currentUserId !== 'default-user' && currentSellerId && String(currentUserId) === String(currentSellerId)
  );
  const myExistingReview = useMemo(
    () => (currentUserId && currentUserId !== 'default-user' ? reviews.find((r) => String(r.user_id) === String(currentUserId)) || null : null),
    [reviews, currentUserId]
  );

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = reviewCommentInput.trim();
    if (text.length < 2 || isSubmittingReview) return;
    if (!currentUserId || currentUserId === 'default-user') {
      triggerToast('Connectez-vous pour publier un avis.');
      return;
    }
    if (isOwnProduct) {
      triggerToast('Vous ne pouvez pas noter votre propre produit.');
      return;
    }

    setIsSubmittingReview(true);
    try {
      const res = await StudyCloudAPI.postProductReview(product.id, {
        rating: reviewRatingInput,
        comment: text,
      });
      if (res && res.success) {
        if (Array.isArray(res.reviews)) {
          setReviews(res.reviews);
          setAverageRating(Number(res.averageRating || reviewRatingInput));
        } else if (res.review) {
          setReviews((prev) => [res.review, ...prev.filter((r) => String(r.user_id) !== String(currentUserId))]);
        }
        triggerToast(res.updated || myExistingReview ? 'Votre avis et votre note ont été mis à jour !' : 'Votre avis a été publié !');
      }
    } catch (err: any) {
      triggerToast(err?.message || "Impossible d'envoyer l'avis.");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    try {
      const res = await StudyCloudAPI.deleteProductReview(product.id, reviewId);
      if (res?.success) {
        setReviews((prev) => {
          const next = prev.filter((r) => r.id !== reviewId);
          const avg =
            next.length > 0
              ? Number((next.reduce((s, r) => s + r.rating, 0) / next.length).toFixed(1))
              : 0;
          setAverageRating(avg);
          return next;
        });
        setReviewCommentInput('');
        setReviewRatingInput(5);
        triggerToast('Avis supprimé');
      }
    } catch {
      triggerToast('Erreur lors de la suppression');
    }
  };

  // Ouvrir un produit depuis la vue boutique mobile (mémorise le retour vers la boutique)
  const handleOpenProductFromMobileShop = (item: MarketplaceProductItem) => {
    onSelectProduct(item);
    setOpenedFromShop(true);
    setMobileView('product');
    modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Ouvrir un produit similaire sur mobile (reste dans le flux produit)
  const handleOpenSimilarOnMobile = (item: MarketplaceProductItem) => {
    onSelectProduct(item);
    setOpenedFromShop(false);
    setMobileView('product');
    modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Ouvrir un produit dans la grille PC (remet uniquement la colonne gauche produit en haut, sans bouger la droite)
  const handleDesktopCardClick = (item: MarketplaceProductItem) => {
    onSelectProduct(item);
    setIsDetailPanelOpen(true);
    desktopLeftScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openClipTokForSeller = () => {
    if (!onOpenClipTok || !currentSellerId) {
      triggerToast('Messagerie ClipTok indisponible pour ce vendeur');
      return;
    }
    onOpenClipTok({
      targetUserId: String(currentSellerId),
      targetName: currentSellerName,
      targetAvatar: currentSellerAvatar,
      targetPhone: currentSellerPhone,
      targetRole: 'boutique',
      product,
    });
  };

  const scrollToReviews = (target: 'mobile' | 'desktop') => {
    const el = target === 'mobile' ? mobileReviewsSectionRef.current : desktopReviewsSectionRef.current;
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const isProductInCart = cartItemIds.includes(product.id);
  const currentPhoto = rawImages[activeImageIndex] || rawImages[0] || null;
  const hasMultiplePhotos = rawImages.length > 1;
  const productVariants = Array.isArray(product.variants) ? product.variants : [];
  const activeVariant = productVariants.find((v: any) => String(v.id || '') === selectedVariantId) || null;
  const effectiveDisplayPrice =
    activeVariant && Number(activeVariant.price) > 0
      ? `${Math.round(Number(activeVariant.price)).toLocaleString('fr-FR')} ${product.currency || 'FCFA'}`
      : product.price;
  const effectiveStock =
    activeVariant && activeVariant.stock !== undefined
      ? Number(activeVariant.stock)
      : product.stock_qty !== undefined
      ? Number(product.stock_qty)
      : 10;
  const isOutOfStock = effectiveStock <= 0;
  const realPromo = getRealProductPromo(product);
  const oldPrice = !activeVariant ? realPromo?.oldPriceText || null : null;
  const hasProductVideo = Boolean(product.video_url && product.video_url.trim());
  const displayedAvgRating = reviews.length > 0 ? averageRating.toFixed(1).replace('.', ',') : '—';

  const handleOpenProductVideo = () => {
    if (hasProductVideo) {
      setNoVideoNotice(false);
      setIsVideoModalOpen(true);
    } else {
      setNoVideoNotice(true);
      triggerToast('Pas de vidéo pour cet article');
      window.setTimeout(() => setNoVideoNotice(false), 3500);
    }
  };

  // Rendu partagé d'une carte produit sobre (prix noir, promo RÉELLE uniquement, zéro surcharge)
  const renderCleanProductTile = (
    item: MarketplaceProductItem,
    idx: number,
    onClickItem: (it: MarketplaceProductItem) => void,
    highlightSelected = false
  ) => {
    const imgs =
      item.imageUrls && item.imageUrls.length > 0
        ? item.imageUrls.filter(Boolean)
        : item.imageUrl
        ? [item.imageUrl]
        : [];
    const isSelected = highlightSelected && item.id === product.id;
    const inCart = cartItemIds.includes(item.id);
    const isTileFav = wishlistIds.includes(item.id);
    const tilePromo = getRealProductPromo(item);
    const tileHasVideo = Boolean(item.video_url && item.video_url.trim());

    return (
      <article
        key={`${item.id}-tile-${idx}`}
        onClick={() => onClickItem(item)}
        style={{ animationDelay: `${Math.min(idx % 10, 8) * 45}ms` }}
        className={`market-card-reveal group flex flex-col justify-between text-left cursor-pointer rounded-xl overflow-hidden bg-[#FFFFFF] dark:bg-[#131926] transition-all duration-200 ${
          isSelected
            ? 'ring-2 ring-stone-900 dark:ring-orange-400 shadow-md'
            : 'border border-stone-200/70 dark:border-slate-800 hover:border-stone-300 dark:hover:border-slate-600 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.06)] hover:shadow-md'
        }`}
      >
        <div>
          <div className="relative w-full h-36 sm:h-44 bg-[#F3F2F0] dark:bg-[#192131] flex items-center justify-center pt-6 pb-2 px-2.5 sm:pt-7 sm:pb-2.5 sm:px-3 overflow-hidden">
            {tilePromo && (
              <div className="absolute top-1 left-1 z-10 inline-flex items-center px-1.5 py-[2px] rounded bg-rose-600 text-white shadow-2xs">
                <span className="text-[8.5px] sm:text-[9px] font-black leading-none">
                  -{tilePromo.discountPct} %
                </span>
              </div>
            )}
            {tileHasVideo && (
              <div className={`absolute ${tilePromo ? 'top-6' : 'top-1.5'} left-1.5 z-10 inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded bg-black/75 text-white text-[8px] font-extrabold`}>
                <Video className="w-2.5 h-2.5 text-orange-400" />
                <span>Vidéo</span>
              </div>
            )}

            {/* Bouton Cœur Favoris synchronisé (présent sur toutes les cartes similaires et boutique) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleToggleItemFavorite(item.id);
              }}
              className="absolute top-1.5 right-1.5 z-10 w-7 h-7 rounded-lg bg-[#FFFFFF]/95 dark:bg-[#232d42] border border-stone-200/80 dark:border-slate-700 shadow-2xs flex items-center justify-center text-stone-500 hover:text-stone-950 transition cursor-pointer active:scale-90"
              title={isTileFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
              aria-label={isTileFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            >
              <Heart className={`w-3.5 h-3.5 ${isTileFav ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>

            {isSelected && (
              <span className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-[8.5px] font-black uppercase tracking-wide">
                Actuel
              </span>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCart(item.id, item.title);
              }}
              className={`absolute bottom-2 right-2 z-10 w-8 h-8 rounded-lg flex items-center justify-center shadow-sm transition-all cursor-pointer active:scale-95 ${
                inCart
                  ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300/90 dark:border-emerald-500/40'
                  : 'bg-[#FFFFFF]/95 dark:bg-[#111725] text-stone-900 dark:text-white hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 border border-stone-200/80 dark:border-slate-700'
              }`}
              title={inCart ? 'Retirer du panier' : 'Ajouter au panier'}
              aria-label={inCart ? 'Retirer du panier' : 'Ajouter au panier'}
            >
              {inCart ? <Check className="w-4 h-4 stroke-[2.6]" /> : <ShoppingCart className="w-3.5 h-3.5" />}
            </button>

            {imgs.length > 0 ? (
              <img
                src={imgs[0]}
                alt={item.title}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <Package className="w-9 h-9 text-stone-300 dark:text-slate-600 stroke-[1.4]" />
            )}
          </div>

          <div className="p-2.5 pb-1.5 space-y-0.5">
            <h4
              className="font-bold text-xs sm:text-[13px] text-stone-950 dark:text-white line-clamp-2 leading-snug min-h-[2.1rem]"
              title={item.title}
            >
              {item.title}
            </h4>
            {(item.sellerName || item.seller_name) && (
              <p className="inline-flex items-center gap-1 max-w-full text-[10.5px] font-medium text-stone-500 dark:text-slate-400 truncate">
                <Store className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">{item.sellerName || item.seller_name}</span>
              </p>
            )}
          </div>
        </div>

        <div className="px-2 sm:px-2.5 pb-2.5 pt-1 space-y-2">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="font-black text-sm sm:text-[15px] text-stone-950 dark:text-white truncate">
              {item.price}
            </span>
            {tilePromo && (
              <span className="text-[10px] text-stone-400 line-through font-medium">
                {tilePromo.oldPriceText}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenClipTok && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const tileSellerId = String(item.sellerId || item.seller_id || currentSellerId || '');
                  const tileSellerName = item.sellerName || item.seller_name || currentSellerName;
                  onOpenClipTok({
                    targetUserId: tileSellerId,
                    targetName: tileSellerName,
                    targetAvatar: item.sellerAvatarUrl || item.seller_avatar_url,
                    targetPhone: item.sellerPhone || item.seller_phone,
                    targetRole: 'boutique',
                    product: item,
                  });
                }}
                className="py-2 px-1.5 sm:px-2 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#192233] hover:border-purple-400 dark:hover:border-purple-500 text-stone-900 dark:text-white font-bold text-[10px] sm:text-[11px] transition-colors cursor-pointer flex items-center justify-center gap-1 shrink-0 active:scale-[0.98]"
                title={`Discuter avec ${item.sellerName || item.seller_name || 'la boutique'} sur ClipTok`}
              >
                <MessageCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#C026D3] dark:text-[#E879F9] shrink-0" />
                <span>Discuter</span>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOrderProduct(item);
              }}
              className="flex-1 min-w-0 py-2 px-2 bg-[#EA580C] hover:bg-[#D94E08] text-white font-bold text-[10.5px] sm:text-xs rounded-lg transition-colors cursor-pointer text-center active:scale-[0.98] truncate"
            >
              Commander
            </button>
          </div>
        </div>
      </article>
    );
  };

  // Bloc Avis & Commentaires partagé (plat dans le fond de la page, zéro bloc encadré)
  const renderReviewsBlock = (sectionRef: React.RefObject<HTMLDivElement | null>) => (
    <section
      ref={sectionRef}
      className="pt-5 mt-5 border-t border-stone-200/80 dark:border-slate-800 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm sm:text-[15px] font-black text-stone-950 dark:text-white tracking-tight">
            Avis &amp; Commentaires
          </h3>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-stone-700 dark:text-slate-300">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            <span>{displayedAvgRating}</span>
            {reviews.length > 0 && (
              <span className="text-stone-400 font-medium">({reviews.length})</span>
            )}
          </span>
        </div>
      </div>

      {/* Formulaire compact d'avis unique & modifiable (bloqué pour le propriétaire du produit) */}
      {isOwnProduct ? (
        <p className="text-xs text-stone-500 dark:text-slate-400 italic py-1">
          Vous êtes le vendeur de cet article : vous pouvez répondre aux avis clients depuis votre espace vendeur.
        </p>
      ) : (
      <form onSubmit={handleSubmitReview} className="space-y-2.5">
        {myExistingReview && (
          <div className="text-[11px] font-semibold text-orange-600 dark:text-orange-400">
            Vous avez déjà noté ce produit ({myExistingReview.rating}★) — vous pouvez modifier votre note ou votre commentaire ci-dessous.
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-stone-600 dark:text-slate-400">
            {myExistingReview ? 'Modifier votre note :' : 'Votre note :'}
          </span>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((starVal) => {
              const filled = starVal <= (reviewHoverRating || reviewRatingInput);
              return (
                <button
                  key={starVal}
                  type="button"
                  onMouseEnter={() => setReviewHoverRating(starVal)}
                  onMouseLeave={() => setReviewHoverRating(0)}
                  onClick={() => setReviewRatingInput(starVal)}
                  className="p-0.5 cursor-pointer transition-transform active:scale-90"
                  aria-label={`${starVal} étoile${starVal > 1 ? 's' : ''}`}
                >
                  <Star
                    className={`w-4 h-4 transition-colors ${
                      filled
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-stone-300 dark:text-slate-600'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={reviewCommentInput}
            onChange={(e) => setReviewCommentInput(e.target.value)}
            maxLength={500}
            placeholder={myExistingReview ? 'Modifier votre avis sur ce produit...' : 'Écrire un avis sur ce produit...'}
            className="flex-1 min-w-0 bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200 dark:border-slate-700 focus:border-stone-900 dark:focus:border-slate-400 rounded-lg px-3 py-2 text-xs text-stone-900 dark:text-white placeholder-stone-400 outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={isSubmittingReview || reviewCommentInput.trim().length < 2}
            className="px-3.5 py-2 rounded-lg bg-stone-950 dark:bg-white hover:bg-stone-800 dark:hover:bg-stone-200 text-white dark:text-stone-950 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{myExistingReview ? 'Modifier mon avis' : 'Publier'}</span>
          </button>
        </div>
      </form>
      )}

      {/* Liste des commentaires réels (lignes fines, aucun bloc lourd) */}
      {isLoadingReviews ? (
        <p className="text-xs text-stone-400 font-medium py-2">Chargement des avis...</p>
      ) : reviews.length === 0 ? (
        <p className="text-xs text-stone-500 dark:text-slate-400 py-1">
          Aucun avis pour le moment. Soyez le premier à donner votre avis sur ce produit.
        </p>
      ) : (
        <div className="divide-y divide-stone-200/75 dark:divide-slate-800/80">
          {reviews.map((rev) => (
            <div key={rev.id} className="py-3 first:pt-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-stone-200 dark:bg-slate-800 text-stone-800 dark:text-slate-200 font-black text-[10px] flex items-center justify-center overflow-hidden shrink-0">
                    {rev.user_avatar ? (
                      <img src={rev.user_avatar} alt={rev.user_name} className="w-full h-full object-cover" />
                    ) : (
                      (rev.user_name || 'C').slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-950 dark:text-white truncate">
                      {rev.user_name}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`w-2.5 h-2.5 ${
                              s <= rev.rating
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-stone-300 dark:text-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] text-stone-400 font-medium">
                        {formatReviewDate(rev.created_at)}
                      </span>
                    </div>
                  </div>
                </div>

                {currentUserId && rev.user_id === currentUserId && (
                  <button
                    type="button"
                    onClick={() => handleDeleteReview(rev.id)}
                    className="p-1 text-stone-400 hover:text-stone-900 dark:hover:text-white transition cursor-pointer"
                    title="Supprimer mon avis"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-xs text-stone-700 dark:text-slate-300 leading-relaxed pl-9">
                {rev.comment}
              </p>
              {rev.seller_reply && (
                <div className="ml-9 mt-1.5 p-2.5 rounded-xl bg-orange-50/90 dark:bg-orange-500/10 border border-orange-200/80 dark:border-orange-500/25 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="font-black text-orange-600 dark:text-orange-400 inline-flex items-center gap-1">
                      <Store className="w-3 h-3" /> Réponse de {product.shop_name || product.sellerName || 'la boutique'}
                    </span>
                    {rev.seller_reply_at && (
                      <span className="text-[10px] text-stone-400">{formatReviewDate(rev.seller_reply_at)}</span>
                    )}
                  </div>
                  <p className="text-xs text-stone-800 dark:text-slate-200 leading-relaxed">{rev.seller_reply}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  // Bloc Galerie + Détails du produit (100 % plat dans le fond de la page, identique Mobile & Gauche PC)
  const renderFlatProductShowcase = (mode: 'mobile' | 'desktop') => (
    <div className="w-full">
      {/* Zone photo studio neutre (cliquable pour zoom plein écran, aucune bordure lourde) */}
      <div
        onClick={openLightbox}
        className={`relative w-full ${
          mode === 'mobile' ? 'h-[290px] sm:h-[340px]' : 'h-[320px] xl:h-[360px]'
        } rounded-2xl bg-[#F2F1EF] dark:bg-[#131926] flex items-center justify-center overflow-hidden group ${
          currentPhoto ? 'cursor-zoom-in' : ''
        }`}
        title={currentPhoto ? 'Cliquer pour agrandir et zoomer' : undefined}
      >
        {currentPhoto ? (
          <>
            <img
              src={currentPhoto}
              alt={`${product.title} - Photo ${activeImageIndex + 1}`}
              className="w-full h-full object-contain p-4 transition-transform duration-300 group-hover:scale-[1.03] select-none"
            />

            {/* Bouton zoom discret */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openLightbox();
              }}
              className="absolute bottom-3 left-3 w-8 h-8 rounded-lg bg-stone-950/75 hover:bg-stone-950 text-white flex items-center justify-center backdrop-blur-sm transition cursor-pointer"
              title="Zoom plein écran"
              aria-label="Zoom plein écran"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {hasMultiplePhotos && (
              <>
                <span className="absolute bottom-3 right-3 px-2 py-0.5 rounded-md bg-stone-950/75 text-white font-bold text-[10px] backdrop-blur-sm">
                  {activeImageIndex + 1} / {rawImages.length}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToPrevImage();
                  }}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-stone-950/65 hover:bg-stone-950 text-white flex items-center justify-center transition cursor-pointer"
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
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-stone-950/65 hover:bg-stone-950 text-white flex items-center justify-center transition cursor-pointer"
                  aria-label="Image suivante"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center text-stone-400 gap-2">
            <Package className="w-14 h-14 stroke-[1.2]" />
            <span className="text-xs font-medium">Aucun aperçu disponible</span>
          </div>
        )}
      </div>

      {/* Bandeau de miniatures horizontales + Bouton Vidéo de l'article */}
      <div className="flex items-center justify-between gap-2 mt-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar flex-1 min-w-0">
          {rawImages.map((imgUrl, idx) => (
            <button
              key={`${mode}-thumb-${product.id}-${idx}`}
              type="button"
              onClick={() => setActiveImageIndex(idx)}
              className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 p-1 bg-[#F2F1EF] dark:bg-[#131926] transition-all cursor-pointer ${
                idx === activeImageIndex
                  ? 'ring-1.5 ring-stone-950 dark:ring-white opacity-100'
                  : 'ring-1 ring-stone-200/80 dark:ring-slate-800 opacity-65 hover:opacity-100'
              }`}
            >
              <img
                src={imgUrl}
                alt={`Aperçu ${idx + 1}`}
                className="w-full h-full object-contain rounded-lg"
              />
            </button>
          ))}
        </div>

        {/* Bouton Vidéo de l'article (lit la vidéo rattachée, sinon affiche « Pas de vidéo pour cet article ») */}
        <button
          type="button"
          onClick={handleOpenProductVideo}
          className={`h-11 px-3 rounded-xl font-extrabold text-xs flex items-center gap-1.5 shrink-0 transition cursor-pointer active:scale-95 border ${
            hasProductVideo
              ? 'bg-stone-950 dark:bg-orange-500 text-white border-transparent shadow-sm hover:brightness-110'
              : 'bg-[#F2F1EF] dark:bg-[#151C2B] text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700 hover:border-stone-400'
          }`}
          title={hasProductVideo ? 'Regarder la vidéo de démonstration' : 'Aucune vidéo disponible pour cet article'}
        >
          <Play className={`w-3.5 h-3.5 ${hasProductVideo ? 'fill-white text-white' : ''}`} />
          <span>Vidéo</span>
        </button>
      </div>

      {noVideoNotice && (
        <div className="mt-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300/80 dark:border-amber-500/35 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-center gap-2 animate-fadeIn">
          <Video className="w-4 h-4 shrink-0" />
          <span>Pas de vidéo pour cet article.</span>
        </div>
      )}

      {/* Titre (noir) + Petit bouton Cœur à droite — directement sur le fond */}
      <div className="mt-4 flex items-start justify-between gap-3">
        <h1 className="text-[19px] sm:text-[21px] font-black text-stone-950 dark:text-white leading-snug tracking-tight">
          {product.title}
        </h1>
        <button
          type="button"
          onClick={handleToggleFavorite}
          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition cursor-pointer active:scale-90 ${
            isFavorited
              ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/40'
              : 'text-stone-600 dark:text-slate-300 hover:text-stone-950 dark:hover:text-white hover:bg-stone-200/60 dark:hover:bg-slate-800'
          }`}
          title={isFavorited ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          aria-label="Favoris"
        >
          <Heart className={`w-5 h-5 ${isFavorited ? 'fill-rose-600 text-rose-600' : 'stroke-[1.9]'}`} />
        </button>
      </div>

      {/* Prix réel + Prix barré & badge -XX% UNIQUEMENT si prix baissé après publication + Stock réel */}
      <div className="mt-1.5 flex items-center gap-2.5 flex-wrap">
        <span className="text-2xl sm:text-[26px] font-black text-stone-950 dark:text-white tracking-tight">
          {effectiveDisplayPrice}
        </span>
        {oldPrice && (
          <span className="text-xs sm:text-sm text-stone-400 line-through font-medium">
            {oldPrice}
          </span>
        )}
        {realPromo && !activeVariant && (
          <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-xs font-black">
            -{realPromo.discountPct} %
          </span>
        )}
        <span
          className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${
            isOutOfStock
              ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
              : effectiveStock <= Number(product.low_stock_threshold || 5)
              ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
              : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {isOutOfStock
            ? 'Rupture de stock'
            : effectiveStock <= Number(product.low_stock_threshold || 5)
            ? `Plus que ${effectiveStock} en stock`
            : `En stock (${effectiveStock})`}
        </span>
      </div>

      {/* Sélecteur de variantes (Couleur, Taille, Capacité) si configurées */}
      {productVariants.length > 0 && (
        <div className="mt-3.5 space-y-1.5">
          <div className="text-[11px] font-black uppercase tracking-wider text-stone-600 dark:text-slate-400">
            Choisir une variante
          </div>
          <div className="flex flex-wrap gap-1.5">
            {productVariants.map((v: any, vIdx: number) => {
              const vId = String(v.id || vIdx);
              const selected = vId === selectedVariantId;
              const vOut = Number(v.stock ?? 0) <= 0;
              const labelTxt = [v.label, v.color, v.size, v.capacity].filter(Boolean).join(' • ');
              return (
                <button
                  key={vId}
                  type="button"
                  onClick={() => setSelectedVariantId(vId)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
                    selected
                      ? 'bg-stone-950 dark:bg-orange-500 text-white border-transparent shadow-xs'
                      : 'bg-white dark:bg-[#151C2B] border-stone-200 dark:border-slate-700 text-stone-800 dark:text-slate-200 hover:border-stone-400'
                  } ${vOut ? 'opacity-50 line-through' : ''}`}
                >
                  {labelTxt || `Option ${vIdx + 1}`}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Tarifs dégressifs / Prix de gros si définis par le vendeur */}
      {((Array.isArray(product.tiered_pricing) && product.tiered_pricing.length > 0) ||
        Number(product.wholesale_price || 0) > 0) && (
        <div className="mt-3 p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/25 space-y-1">
          <div className="text-[11px] font-black text-emerald-800 dark:text-emerald-300">
            Tarifs dégressifs & Achat en gros
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px] font-bold text-stone-800 dark:text-slate-200">
            {(product.tiered_pricing || []).map((t: any, idx: number) => (
              <span key={idx} className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/70 border border-emerald-200/80 dark:border-emerald-500/30">
                Dès {t.min_qty} u. : {Number(t.unit_price).toLocaleString('fr-FR')} {product.currency || 'FCFA'}/u
              </span>
            ))}
            {Number(product.wholesale_price || 0) > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/70 border border-emerald-200/80 dark:border-emerald-500/30">
                Prix de gros : {Number(product.wholesale_price).toLocaleString('fr-FR')} {product.currency || 'FCFA'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Ligne professionnelle : Étoiles / Avis + Petit bouton S'abonner + Bouton Voir la boutique (mobile) */}
      <div className="mt-3.5 flex items-center flex-wrap gap-2">
        <button
          type="button"
          onClick={() => scrollToReviews(mode)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F2F1EF] dark:bg-[#151C2B] hover:bg-stone-200/80 dark:hover:bg-slate-800 text-xs font-bold text-stone-900 dark:text-white transition cursor-pointer"
          title="Voir les avis et commentaires"
        >
          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
          <span>{displayedAvgRating}</span>
          <span className="text-stone-500 dark:text-slate-400 font-medium">
            ({reviews.length > 0 ? `${reviews.length} avis` : 'Avis'})
          </span>
        </button>

        {/* Petit bouton S'abonner rouge vif (comme image 2) -> sobre gris une fois abonné */}
        <button
          type="button"
          onClick={handleToggleFollow}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer active:scale-95 ${
            isCurrentSellerSubscribed
              ? 'bg-stone-200/90 dark:bg-slate-800 text-stone-900 dark:text-white'
              : 'bg-[#FE2C55] hover:bg-[#E62248] text-white'
          }`}
        >
          {isCurrentSellerSubscribed ? 'Abonné ✓' : "S'abonner"}
        </button>

        {/* Bouton Voir la boutique (sur mobile ouvre la page boutique complète) */}
        {mode === 'mobile' && (
          <button
            type="button"
            onClick={() => {
              setMobileView('shop');
              setOpenedFromShop(false);
              modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F2F1EF] dark:bg-[#151C2B] hover:bg-stone-200/80 dark:hover:bg-slate-800 text-stone-900 dark:text-white text-xs font-bold transition cursor-pointer active:scale-95"
          >
            <Store className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate max-w-[140px]">Voir la boutique</span>
            <ArrowRight className="w-3 h-3 text-stone-500 shrink-0" />
          </button>
        )}

        {mode === 'desktop' && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-stone-600 dark:text-slate-300 truncate">
            <Store className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate max-w-[180px]">{currentSellerName}</span>
            <BadgeCheck className="w-3.5 h-3.5 text-stone-800 dark:text-slate-200 shrink-0" />
          </span>
        )}
      </div>

      {/* Boutons d'action rectangulaires sur Ordinateur : Panier (vert léger si ajouté) + Discuter devant Commander */}
      {mode === 'desktop' && (
        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            disabled={isOutOfStock && !isProductInCart}
            onClick={() => {
              if (isOutOfStock && !isProductInCart) return;
              onToggleCart(product.id, product.title);
            }}
            className={`h-11 px-3.5 rounded-lg font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shrink-0 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed ${
              isProductInCart
                ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-300/90 dark:border-emerald-500/40'
                : 'border border-stone-300 dark:border-slate-700 bg-transparent hover:border-stone-900 dark:hover:border-slate-400 text-stone-950 dark:text-white'
            }`}
            title={isOutOfStock && !isProductInCart ? 'Rupture de stock' : isProductInCart ? 'Retirer du panier' : 'Ajouter au panier'}
          >
            {isProductInCart ? (
              <>
                <Check className="w-4 h-4 stroke-[2.6]" />
                <span>Ajouté</span>
              </>
            ) : (
              <>
                <ShoppingCart className="w-4 h-4 stroke-[2]" />
                <span>Panier</span>
              </>
            )}
          </button>

          {onOpenClipTok && currentSellerId && (
            <button
              type="button"
              onClick={openClipTokForSeller}
              className="h-11 px-3.5 rounded-lg border border-stone-300 dark:border-slate-700 hover:border-purple-400 dark:hover:border-purple-500 bg-[#FFFFFF] dark:bg-[#192233] text-stone-950 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0"
              title={`Discuter avec ${currentSellerName} sur ClipTok`}
            >
              <MessageCircle className="w-4 h-4 text-[#C026D3] dark:text-[#E879F9] shrink-0" />
              <span>Discuter</span>
            </button>
          )}

          <button
            type="button"
            disabled={isOutOfStock}
            onClick={() => !isOutOfStock && onOrderProduct(product)}
            className="flex-1 h-11 px-4 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] disabled:bg-stone-400 dark:disabled:bg-slate-700 disabled:cursor-not-allowed text-white font-extrabold text-sm transition-colors cursor-pointer text-center active:scale-[0.98]"
          >
            {isOutOfStock ? 'Rupture de stock' : 'Commander'}
          </button>
        </div>
      )}

      {/* Description directement sur le fond de la page */}
      <div className="mt-5 pt-4 border-t border-stone-200/80 dark:border-slate-800 space-y-1.5">
        <h3 className="text-xs font-black uppercase tracking-wider text-stone-900 dark:text-white">
          Description
        </h3>
        <p
          className={`text-xs sm:text-[13px] text-stone-700 dark:text-slate-300 leading-relaxed whitespace-pre-line ${
            !isDescriptionExpanded && product.description && product.description.length > 140
              ? 'line-clamp-3'
              : ''
          }`}
        >
          {product.description || 'Aucune description détaillée fournie pour ce produit.'}
        </p>
        {product.description && product.description.length > 140 && (
          <button
            type="button"
            onClick={() => setIsDescriptionExpanded((prev) => !prev)}
            className="text-xs font-bold text-stone-900 dark:text-white hover:underline flex items-center gap-1 cursor-pointer pt-0.5"
          >
            <span>{isDescriptionExpanded ? 'Réduire' : 'Lire la suite'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${isDescriptionExpanded ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      </div>

      {/* Caractéristiques & Dimensions de l'article (si renseignées) */}
      {(() => {
        const metaChips: { label: string; val: string }[] = [];
        if (product.brand) metaChips.push({ label: 'Marque', val: product.brand });
        if (product.condition_state) {
          const condMap: Record<string, string> = { neuf: 'Neuf', occasion: 'Occasion', reconditionne: 'Reconditionné' };
          metaChips.push({ label: 'État', val: condMap[product.condition_state] || product.condition_state });
        }
        if (product.warranty) metaChips.push({ label: 'Garantie', val: product.warranty });
        if (product.prep_delay) metaChips.push({ label: 'Préparation', val: product.prep_delay });
        if (product.origin_country) metaChips.push({ label: 'Pays', val: product.origin_country });
        if (product.shop_category_name) metaChips.push({ label: 'Rayon boutique', val: product.shop_category_name });
        const dimUnits = (product.dimensions && product.dimensions._units) || {};
        if (product.dimensions && typeof product.dimensions === 'object') {
          Object.entries(product.dimensions).forEach(([k, v]) => {
            if (k === '_units' || v === '' || v === null || v === undefined) return;
            const unit = dimUnits[k] ? ` ${dimUnits[k]}` : '';
            metaChips.push({ label: k.replace(/_/g, ' '), val: `${v}${unit}` });
          });
        }
        (product.custom_specs || []).forEach((s) => {
          if (s.key && s.value) metaChips.push({ label: s.key, val: `${s.value}${s.unit ? ` ${s.unit}` : ''}` });
        });
        if (metaChips.length === 0) return null;
        return (
          <div className="mt-4 pt-3.5 border-t border-stone-200/80 dark:border-slate-800 space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-stone-900 dark:text-white">
              Caractéristiques & Détails
            </h3>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              {metaChips.slice(0, 12).map((c, idx) => (
                <div key={idx} className="px-2.5 py-1.5 rounded-lg bg-[#F2F1EF] dark:bg-[#131926] flex items-center justify-between gap-2">
                  <span className="text-stone-500 dark:text-slate-400 capitalize truncate">{c.label}</span>
                  <span className="font-bold text-stone-900 dark:text-white truncate">{c.val}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Avis & Commentaires (étoiles + commentaires réels D1) */}
      {renderReviewsBlock(mode === 'mobile' ? mobileReviewsSectionRef : desktopReviewsSectionRef)}
    </div>
  );

  // Menu déroulant ⋮ (Partager + Signalement)
  const renderActionMenu = () => (
    <div className="relative">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setShowActionMenu((prev) => !prev);
        }}
        className="w-9 h-9 rounded-lg hover:bg-stone-200/70 dark:hover:bg-slate-800 text-stone-900 dark:text-white transition cursor-pointer flex items-center justify-center"
        title="Options"
        aria-label="Options"
      >
        <MoreVertical className="w-5 h-5 stroke-[2]" />
      </button>

      {showActionMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-full mt-1.5 w-56 bg-[#FFFFFF] dark:bg-[#151D2E] border border-stone-200 dark:border-slate-700 rounded-xl shadow-xl py-1.5 z-50 animate-fadeIn"
        >
          <button
            type="button"
            onClick={() => {
              setShowActionMenu(false);
              handleShareShop();
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-stone-800 dark:text-slate-100 hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center gap-2.5 transition cursor-pointer"
          >
            <Share2 className="w-4 h-4 text-stone-600 dark:text-slate-300 shrink-0" />
            <span>Partager ce lien</span>
          </button>
          <div className="my-1 border-t border-stone-100 dark:border-slate-800" />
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
            className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-stone-700 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center gap-2.5 transition cursor-pointer"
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
              className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-stone-700 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center gap-2.5 transition cursor-pointer"
            >
              <Store className="w-4 h-4 shrink-0" />
              <span>Signaler cette boutique</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      id="product-detail-modal"
      ref={modalScrollRef}
      className={`fixed inset-0 ${
        isSidebarHidden ? 'md:left-0' : 'md:left-64'
      } z-[100000] bg-[#FAF8F6] dark:bg-[#0B0F17] flex flex-col animate-fadeIn overflow-y-auto lg:overflow-hidden text-left transition-[left] duration-300`}
    >
      {/* ===================== HEADER PLAT UNIFORME ===================== */}
      <header className="sticky top-0 z-30 shrink-0 bg-[#FAF8F6]/95 dark:bg-[#0B0F17]/95 backdrop-blur-md px-3 sm:px-5 lg:px-6 py-2.5 flex items-center justify-between gap-2 border-b border-stone-200/75 dark:border-slate-800/80">
        {/* Gauche : Retour (sur mobile revient à la boutique si ouvert depuis la boutique) */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleHeaderBack}
            className="h-9 px-2.5 lg:px-3.5 rounded-lg hover:bg-stone-200/70 dark:hover:bg-slate-800 text-stone-950 dark:text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0"
            aria-label="Retour"
          >
            <ArrowLeft className="w-5 h-5 lg:w-4 lg:h-4 stroke-[2.2]" />
            <span className="hidden lg:inline">Retour</span>
            {mobileView === 'product' && openedFromShop && (
              <span className="lg:hidden text-[11px] font-bold text-stone-700 dark:text-slate-300">
                Boutique
              </span>
            )}
          </button>

          {/* Fil d'Ariane discret sur PC (sans logo ADN devant StudyMarket) */}
          <div className="hidden lg:flex items-center gap-2 min-w-0 pl-2 border-l border-stone-200 dark:border-slate-800">
            <span className="text-xs font-extrabold text-stone-900 dark:text-white shrink-0">
              StudyMarket
            </span>
            <span className="text-stone-300 dark:text-slate-600">/</span>
            <span className="text-xs font-semibold text-stone-600 dark:text-slate-300 truncate max-w-[260px]">
              {currentSellerName}
            </span>
          </div>
        </div>

        {/* Titre centré sur Mobile (exactement comme la maquette) */}
        <div className="lg:hidden text-sm font-extrabold text-stone-950 dark:text-white truncate text-center flex-1 px-1">
          {mobileView === 'shop' ? currentSellerName : 'Détail du produit'}
        </div>

        {/* Droite : Contrôles PC + Options ⋮ */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsDetailPanelOpen((prev) => !prev)}
            className="hidden lg:flex items-center gap-1.5 h-9 px-3 rounded-lg border border-stone-300 dark:border-slate-700 hover:bg-stone-200/60 dark:hover:bg-slate-800 text-stone-900 dark:text-white font-bold text-xs transition cursor-pointer active:scale-95"
            title={isDetailPanelOpen ? 'Masquer la fiche produit' : 'Afficher la fiche produit'}
          >
            {isDetailPanelOpen ? (
              <>
                <PanelLeftClose className="w-3.5 h-3.5" />
                <span>Masquer la fiche</span>
              </>
            ) : (
              <>
                <PanelLeftOpen className="w-3.5 h-3.5" />
                <span>Voir la fiche</span>
              </>
            )}
          </button>

          <div className="hidden md:block">
            <ViewerSuperExpandButton
              accent="orange"
              expandLevel={isSidebarHidden ? 2 : 1}
              onExpandChange={(nextLevel) => setViewerExpandLevel(nextLevel >= 2 ? 2 : 0)}
            />
          </div>

          {renderActionMenu()}
        </div>
      </header>

      {/* =================================================================== */}
      {/* VERSION TÉLÉPHONE (< lg) : PRODUIT DIRECT OU VUE BOUTIQUE COMPLÈTE  */}
      {/* =================================================================== */}
      <div className="lg:hidden flex-1 w-full">
        {mobileView === 'product' ? (
          <>
            <div className="px-4 pt-3 pb-24">
              {renderFlatProductShowcase('mobile')}

              {/* Produits similaires en bas quand on défile (toute la Marketplace, pas forcément la boutique) */}
              {similarProducts.length > 0 && (
                <section className="pt-6 mt-6 border-t border-stone-200/80 dark:border-slate-800 space-y-3.5">
                  <h3 className="text-[15px] font-black text-stone-950 dark:text-white tracking-tight">
                    Produits similaires
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    {similarProducts.map((item, idx) =>
                      renderCleanProductTile(item, idx, handleOpenSimilarOnMobile, false)
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* Barre fixe d'achat en bas sur téléphone : Panier (vert léger si ajouté) + Discuter devant Commander orange */}
            <div className="fixed bottom-0 left-0 right-0 z-40 bg-[#FAF8F6]/98 dark:bg-[#0B0F17]/98 backdrop-blur-xl border-t border-stone-200/85 dark:border-slate-800 px-3.5 py-2.5 flex items-center gap-2 shadow-[0_-4px_16px_-6px_rgba(0,0,0,0.08)]">
              <button
                type="button"
                onClick={() => onToggleCart(product.id, product.title)}
                className={`h-11 w-11 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 transition cursor-pointer active:scale-95 ${
                  isProductInCart
                    ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300/90 dark:border-emerald-500/40'
                    : 'border border-stone-300 dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#192233] text-stone-950 dark:text-white'
                }`}
                title={isProductInCart ? 'Retirer du panier' : 'Ajouter au panier'}
                aria-label={isProductInCart ? 'Retirer du panier' : 'Ajouter au panier'}
              >
                {isProductInCart ? (
                  <Check className="w-5 h-5 stroke-[2.6]" />
                ) : (
                  <ShoppingCart className="w-5 h-5 stroke-[2]" />
                )}
              </button>

              {onOpenClipTok && currentSellerId && (
                <button
                  type="button"
                  onClick={openClipTokForSeller}
                  className="h-11 px-3.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#192233] text-stone-950 dark:text-white hover:border-purple-400 font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 transition cursor-pointer active:scale-95"
                  title={`Discuter avec ${currentSellerName} sur ClipTok`}
                >
                  <MessageCircle className="w-4 h-4 text-[#C026D3] dark:text-[#E879F9] shrink-0" />
                  <span>Discuter</span>
                </button>
              )}

              <button
                type="button"
                disabled={isOutOfStock}
                onClick={() => !isOutOfStock && onOrderProduct(product)}
                className="flex-1 h-11 px-4 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] disabled:bg-stone-400 dark:disabled:bg-slate-700 disabled:cursor-not-allowed text-white font-extrabold text-sm transition-colors cursor-pointer text-center active:scale-[0.98]"
              >
                {isOutOfStock ? 'Rupture de stock' : 'Commander'}
              </button>
            </div>
          </>
        ) : (
          /* VUE BOUTIQUE SUR TÉLÉPHONE (après clic sur "Voir la boutique") */
          <div className="px-4 pt-4 pb-14 space-y-5 animate-fadeIn">
            {/* En-tête Boutique plat dans le fond de la page (sans bloc encadré) */}
            <div className="space-y-3.5 pb-4 border-b border-stone-200/80 dark:border-slate-800">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-xl bg-stone-900 dark:bg-slate-800 text-white font-black text-base overflow-hidden shrink-0 flex items-center justify-center">
                  {currentSellerAvatar ? (
                    <img src={currentSellerAvatar} alt={currentSellerName} className="w-full h-full object-cover" />
                  ) : (
                    currentSellerName.substring(0, 2).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <h2 className="font-black text-lg text-stone-950 dark:text-white truncate">
                      {currentSellerName}
                    </h2>
                    <BadgeCheck className="w-4 h-4 text-stone-900 dark:text-white shrink-0" />
                  </div>
                  {currentSellerPhone && (
                    <p className="text-xs text-stone-600 dark:text-slate-400 flex items-center gap-1.5">
                      <Phone className="w-3 h-3 shrink-0" />
                      <span>{currentSellerPhone}</span>
                    </p>
                  )}
                  {(currentSellerSchool || currentSellerFiliere) && (
                    <p className="text-[11px] text-stone-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                      <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {[currentSellerSchool, currentSellerFiliere].filter(Boolean).join(' • ')}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              {/* Actions Boutique rectangulaires */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleFollow}
                  className={`flex-1 h-9 px-3 rounded-lg font-bold text-xs transition cursor-pointer active:scale-95 ${
                    isCurrentSellerSubscribed
                      ? 'bg-stone-200 dark:bg-slate-800 text-stone-900 dark:text-white'
                      : 'bg-[#FE2C55] hover:bg-[#E62248] text-white'
                  }`}
                >
                  {isCurrentSellerSubscribed ? 'Abonné ✓' : "S'abonner"}
                </button>

                {onOpenClipTok && currentSellerId && (
                  <button
                    type="button"
                    onClick={openClipTokForSeller}
                    className="flex-1 h-9 px-3 rounded-lg border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>ClipTok</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleShareShop}
                  className="h-9 px-3 rounded-lg border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0"
                >
                  {justCopiedShare ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                  <span>{justCopiedShare ? 'Copié' : 'Partager'}</span>
                </button>
              </div>
            </div>

            {/* Tous les produits de cette boutique */}
            <div className="space-y-3">
              <h3 className="text-sm font-black text-stone-950 dark:text-white">
                Articles de la boutique
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {sameShopProducts.map((item, idx) =>
                  renderCleanProductTile(item, idx, handleOpenProductFromMobileShop, false)
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* VERSION ORDINATEUR (lg+) : 2 COLONNES À DÉFILEMENT INDÉPENDANT      */}
      {/* Gauche = Produit + Avis + Produits similaires (#FAF8F6)             */}
      {/* Droite = Boutique fond très légèrement orangé (#FCF3E9)             */}
      {/* =================================================================== */}
      <div className="hidden lg:flex flex-1 min-h-0 w-full overflow-hidden">
        {/* Colonne Gauche : Fiche Produit + Produits similaires — défile indépendamment de la droite */}
        <aside
          ref={desktopLeftScrollRef}
          aria-hidden={!isDetailPanelOpen}
          className={`h-full overflow-y-auto custom-scrollbar bg-[#FAF8F6] dark:bg-[#0B0F17] transition-all duration-300 ease-out shrink-0 ${
            isDetailPanelOpen
              ? 'w-[430px] xl:w-[480px] 2xl:w-[520px] opacity-100 translate-x-0 px-5 xl:px-6 py-5 pb-16'
              : 'w-0 opacity-0 -translate-x-4 pointer-events-none overflow-hidden px-0 py-0'
          }`}
        >
          {renderFlatProductShowcase('desktop')}

          {/* Produits similaires en bas de la colonne gauche (comme sur téléphone) */}
          {similarProducts.length > 0 && (
            <section className="pt-6 mt-6 border-t border-stone-200/80 dark:border-slate-800 space-y-3.5">
              <h3 className="text-sm font-black text-stone-950 dark:text-white tracking-tight">
                Produits similaires
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {similarProducts.map((item, idx) =>
                  renderCleanProductTile(item, idx, handleDesktopCardClick, false)
                )}
              </div>
            </section>
          )}
        </aside>

        {/* Colonne Droite : Boutique fond très doucement orangé — défile indépendamment de la gauche */}
        <main
          className={`flex-1 min-w-0 h-full overflow-y-auto custom-scrollbar px-5 xl:px-7 py-5 pb-16 space-y-6 bg-[#FCF3E9] dark:bg-[#10141F] transition-all duration-300 ${
            isDetailPanelOpen ? 'border-l border-orange-200/50 dark:border-slate-800/80' : ''
          }`}
        >
          {/* En-tête Boutique plat dans le fond (sans encadrement en bloc) */}
          <section className="pb-4 border-b border-orange-200/45 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-13 h-13 rounded-xl bg-stone-900 dark:bg-slate-800 text-white font-black text-base overflow-hidden shrink-0 flex items-center justify-center">
                {currentSellerAvatar ? (
                  <img src={currentSellerAvatar} alt={currentSellerName} className="w-full h-full object-cover" />
                ) : (
                  currentSellerName.substring(0, 2).toUpperCase()
                )}
              </div>

              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-black text-lg text-stone-950 dark:text-white truncate">
                    {currentSellerName}
                  </h2>
                  <BadgeCheck className="w-4 h-4 text-stone-900 dark:text-white shrink-0" />
                </div>
                <div className="flex items-center flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone-600 dark:text-slate-400 font-medium">
                  {currentSellerPhone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3 shrink-0" />
                      {currentSellerPhone}
                    </span>
                  )}
                  {(currentSellerSchool || currentSellerFiliere) && (
                    <span className="inline-flex items-center gap-1 truncate">
                      <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                      {[currentSellerSchool, currentSellerFiliere].filter(Boolean).join(' • ')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Boutons Boutique rectangulaires sobres */}
            <div className="flex items-center gap-2 shrink-0">
              {onOpenClipTok && currentSellerId && (
                <button
                  type="button"
                  onClick={openClipTokForSeller}
                  className="h-9 px-3.5 rounded-lg border border-stone-300/90 dark:border-slate-700 bg-[#FFFFFF]/80 dark:bg-transparent hover:border-stone-900 dark:hover:border-slate-400 text-stone-950 dark:text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>ClipTok</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleFollow}
                className={`h-9 px-4 rounded-lg font-bold text-xs transition cursor-pointer active:scale-95 ${
                  isCurrentSellerSubscribed
                    ? 'bg-stone-200 dark:bg-slate-800 text-stone-900 dark:text-white'
                    : 'bg-[#FE2C55] hover:bg-[#E62248] text-white'
                }`}
              >
                {isCurrentSellerSubscribed ? 'Abonné ✓' : "S'abonner"}
              </button>

              <button
                type="button"
                onClick={handleShareShop}
                className="h-9 px-3.5 rounded-lg border border-stone-300/90 dark:border-slate-700 bg-[#FFFFFF]/80 dark:bg-transparent hover:border-stone-900 dark:hover:border-slate-400 text-stone-900 dark:text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer active:scale-95"
              >
                {justCopiedShare ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{justCopiedShare ? 'Copié' : 'Partager'}</span>
              </button>
            </div>
          </section>

          {/* Sélecteur d'onglets plat : Boutique / Produits similaires */}
          <div className="flex items-center gap-5 border-b border-orange-200/45 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDesktopRightTab('shop')}
              className={`pb-2.5 text-xs font-extrabold transition cursor-pointer border-b-2 -mb-px ${
                desktopRightTab === 'shop'
                  ? 'border-stone-950 dark:border-white text-stone-950 dark:text-white'
                  : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              Produits de la boutique
            </button>
            {similarProducts.length > 0 && (
              <button
                type="button"
                onClick={() => setDesktopRightTab('similar')}
                className={`pb-2.5 text-xs font-extrabold transition cursor-pointer border-b-2 -mb-px ${
                  desktopRightTab === 'similar'
                    ? 'border-stone-950 dark:border-white text-stone-950 dark:text-white'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                Produits similaires
              </button>
            )}
          </div>

          {/* Grille principale 3 produits / ligne (jusqu'à 6 en plein écran quand la fiche gauche est masquée) */}
          <div
            className={`grid gap-3.5 transition-all duration-300 ${
              isDetailPanelOpen
                ? 'grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
                : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
            }`}
          >
            {(desktopRightTab === 'shop' ? sameShopProducts : similarProducts).map((item, idx) =>
              renderCleanProductTile(item, idx, handleDesktopCardClick, desktopRightTab === 'shop')
            )}
          </div>

          {/* Produits similaires affichés automatiquement sous la boutique si on est sur l'onglet boutique */}
          {desktopRightTab === 'shop' && similarProducts.length > 0 && (
            <section className="pt-5 border-t border-orange-200/45 dark:border-slate-800 space-y-3.5">
              <h3 className="text-sm font-black text-stone-950 dark:text-white tracking-tight">
                Produits similaires sur StudyMarket
              </h3>
              <div
                className={`grid gap-3.5 ${
                  isDetailPanelOpen
                    ? 'grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
                    : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
                }`}
              >
                {similarProducts.slice(0, 8).map((item, idx) =>
                  renderCleanProductTile(item, idx, handleDesktopCardClick, false)
                )}
              </div>
            </section>
          )}
        </main>
      </div>

      {/* ===================== VISIONNEUSE PLEIN ÉCRAN AVEC ZOOM INTERACTIF ===================== */}
      {isLightboxOpen && currentPhoto && (
        <div
          className="fixed inset-0 z-[100020] bg-[#090B10]/96 backdrop-blur-md flex flex-col select-none animate-fadeIn"
          onWheel={handleLightboxWheel}
        >
          <div className="px-3 sm:px-6 py-3 flex items-center justify-between gap-3 border-b border-white/10 bg-black/40 z-20">
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="px-2.5 py-1 rounded-md bg-white/15 text-white text-[11px] font-black shrink-0">
                {activeImageIndex + 1} / {rawImages.length}
              </span>
              <span className="text-xs sm:text-sm font-bold text-white/90 truncate">
                {product.title}
              </span>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 bg-stone-900/90 border border-stone-700/80 rounded-lg p-1 shrink-0">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomScale <= 1}
                className="p-1.5 sm:p-2 rounded-md text-white hover:bg-stone-700/80 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                title="Dézoomer (-)"
                aria-label="Dézoomer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={resetZoom}
                className="px-2 sm:px-2.5 py-1 rounded-md text-xs font-black text-white hover:bg-stone-700/80 transition cursor-pointer min-w-[52px] text-center"
                title="Réinitialiser le zoom (100%)"
              >
                {Math.round(zoomScale * 100)}%
              </button>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomScale >= 4}
                className="p-1.5 sm:p-2 rounded-md text-white hover:bg-stone-700/80 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                title="Zoomer (+)"
                aria-label="Zoomer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              {zoomScale > 1 && (
                <button
                  type="button"
                  onClick={resetZoom}
                  className="p-1.5 sm:p-2 rounded-md text-stone-200 hover:text-white hover:bg-stone-700/80 transition cursor-pointer"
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
              className="flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-lg bg-stone-900/90 hover:bg-stone-800 text-white text-xs font-bold border border-stone-700/80 transition cursor-pointer shrink-0"
              title="Fermer (Échap)"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Fermer</span>
            </button>
          </div>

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

            {hasMultiplePhotos && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToPrevImage();
                  }}
                  className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg bg-black/60 hover:bg-black/85 text-white border border-white/20 flex items-center justify-center shadow-xl transition cursor-pointer z-20"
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
                  className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg bg-black/60 hover:bg-black/85 text-white border border-white/20 flex items-center justify-center shadow-xl transition cursor-pointer z-20"
                  aria-label="Photo suivante"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </>
            )}

            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-lg bg-black/65 border border-white/15 text-[11px] font-semibold text-white/80 pointer-events-none whitespace-nowrap">
              {zoomScale > 1
                ? 'Glissez pour déplacer • Double-cliquez pour réinitialiser'
                : 'Molette, pincement ou double-clic pour zoomer'}
            </div>
          </div>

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
                  className={`w-14 h-14 rounded-lg overflow-hidden border-2 p-1 bg-stone-900/90 shrink-0 transition cursor-pointer ${
                    idx === activeImageIndex
                      ? 'border-white scale-105'
                      : 'border-stone-700/80 opacity-60 hover:opacity-100'
                  }`}
                >
                  <img src={imgUrl} alt={`Aperçu ${idx + 1}`} className="w-full h-full object-contain rounded-sm" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Lecteur Vidéo de démonstration de l'article (<= 60s) */}
      {isVideoModalOpen && hasProductVideo && (
        <div
          className="fixed inset-0 z-[100020] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-3 sm:p-6 animate-fadeIn"
          onClick={() => setIsVideoModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl overflow-hidden bg-[#0e111a] border border-white/15 shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <Video className="w-4 h-4 text-orange-400 shrink-0" />
                <span className="text-xs sm:text-sm font-black truncate">Vidéo : {product.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsVideoModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                aria-label="Fermer la vidéo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center">
              <video
                src={product.video_url}
                controls
                autoPlay
                playsInline
                className="w-full max-h-[75dvh] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
