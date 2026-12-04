import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Menu,
  Search,
  User,
  Heart,
  ShoppingCart,
  ArrowRight,
  Zap,
  Star,
  Home,
  LayoutGrid,
  Tag,
  X,
  Check,
  Package,
  RefreshCw,
  Store,
  MoreHorizontal,
  ArrowLeft,
  Sparkles,
  ChevronRight,
  MapPin,
  SlidersHorizontal,
  ArrowUpDown,
  BadgeCheck,
  Flame,
  TrendingUp,
  MessageCircle,
  Calculator,
  Headphones,
  BookOpen,
  GraduationCap,
  Briefcase,
  Laptop,
  Smartphone,
  ShoppingBag,
  Shirt,
  Armchair,
  Dumbbell,
  ClipboardList,
  Clock,
  CheckCircle2,
  XCircle,
  Truck,
  Video,
  Phone,
  AlertTriangle,
  RotateCcw,
  Camera,
  Loader2,
  PackageCheck,
  ExternalLink,
  Play,
  Eye,
  Layers,
  Bookmark,
  FileText,
  Award,
  Megaphone,
  Users,
} from 'lucide-react';
import { DnaLogo } from './DnaLogo';
import { ClipTokInitialTarget } from './ClipTokView';
import { useBackHandler } from '../services/backNavigation';
import { StudyCloudAPI, getWorkerApiUrl } from '../services/api';
import { mapApiRowToMarketplaceProduct } from '../utils/mapMarketplaceProduct';
import { getProductCardDkdSummary, getCurrencySymbol } from './seller-center/dkdMarketCatalog';

export interface MarketplaceProductItem {
  id: string;
  sellerId?: string;
  seller_id?: string;
  sellerName?: string;
  seller_name?: string;
  sellerSchool?: string;
  seller_school?: string;
  sellerFiliere?: string;
  seller_filiere?: string;
  sellerCountry?: string;
  seller_country?: string;
  sellerPhone?: string;
  seller_phone?: string;
  sellerWhatsapp?: string;
  seller_whatsapp?: string;
  sellerAvatarUrl?: string;
  seller_avatar_url?: string;
  shop_name?: string;
  shop_category?: string;
  categories?: string[];
  shop_avatar_url?: string;
  shop_banner_url?: string;
  shop_description?: string;
  shop_city?: string;
  shop_country?: string;
  shop_hours_json?: string;
  shop_terms_of_sale?: string;
  shop_return_policy?: string;
  shop_theme_accent?: string;
  shop_promo_banner_text?: string;
  shop_display_order_mode?: string;
  shop_banner_fit_mode?: string;
  shop_banner_pos_y?: number;
  shop_is_verified?: number;
  promo_price?: number;
  compare_at_price?: number;
  original_price?: number;
  was_published?: number;
  stock_qty?: number;
  low_stock_threshold?: number;
  video_url?: string;
  brand?: string;
  condition_state?: string;
  warranty?: string;
  prep_delay?: string;
  origin_country?: string;
  origin_type?: string;
  sku?: string;
  subcategory?: string;
  shop_category_id?: string;
  shop_category_name?: string;
  wholesale_price?: number;
  min_order_qty?: number;
  variants?: any[];
  tiered_pricing?: any[];
  sale_mode?: 'normal_with_wholesale' | 'normal_only' | 'wholesale_only' | string;
  unit?: string;
  units?: string[];
  unit_pricing?: any[];
  wholesale_params?: any[];
  product_label?: string;
  diff_prices?: boolean;
  dimensions?: Record<string, any>;
  custom_specs?: { key: string; value: string; unit?: string }[];
  avg_rating?: number;
  reviews_count?: number;
  favorites_count?: number;
  title: string;
  description: string;
  price: string;
  currency?: string;
  category: string;
  date: string;
  views?: number;
  sales?: number;
  imageUrl?: string;
  imageUrls?: string[];
  isBoosted?: boolean;
  is_boosted?: boolean;
  boostStatus?: 'active' | 'completed';
  boostFormula?: string;
  boostViewsTarget?: number;
  boostViewsCurrent?: number;
  boostEndDate?: string;
  _relevance_score?: number;
}

interface MarketplaceOrderItem {
  id: string;
  order_ref: string;
  buyer_id: string;
  buyer_name: string;
  buyer_phone?: string;
  shipping_address?: string;
  shipping_city?: string;
  shipping_country?: string;
  seller_id: string;
  seller_name: string;
  seller_avatar?: string;
  seller_phone?: string;
  seller_city?: string;
  product_id: string;
  product_title: string;
  product_price: string;
  currency?: string;
  product_image?: string;
  variant_label?: string;
  quantity: number;
  total_amount: number;
  shipping_fee?: number;
  promo_code?: string;
  discount_amount?: number;
  payment_method?: string;
  payment_status?: string;
  carrier?: string;
  courier_phone?: string;
  tracking_number?: string;
  dispute_reason?: string;
  return_reason?: string;
  return_proof_url?: string;
  events?: Array<{ at: string; status: string; label: string; note?: string; actor?: string }>;
  status: string;
  cancelled_by?: 'buyer' | 'seller' | null;
  note?: string;
  created_at: string;
  updated_at: string;
}

interface MarketplaceStorefrontProps {
  productsList: MarketplaceProductItem[];
  isLoadingProducts: boolean;
  isLoadingMoreProducts: boolean;
  infiniteProductsSentinelRef: React.RefObject<HTMLDivElement | null>;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  cartItemIds: string[];
  isCartViewOpen: boolean;
  setIsCartViewOpen: (v: boolean) => void;
  followedSellerIds: string[];
  isSidebarHidden?: boolean;
  clipTokUnreadCount?: number;
  onOpenClipTok?: (target?: ClipTokInitialTarget) => void;
  onToggleCartItem: (productId: string, productTitle: string) => void;
  onOrderProduct: (product: { id: string; title: string }) => void;
  onOrderCartProducts?: (items: MarketplaceProductItem[]) => Promise<{ success: boolean; count: number; error?: string; openedModal?: boolean }>;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onRefresh: () => void;
  onActiveSectionChange?: (section: MarketSection) => void;
}

type MarketSection = 'accueil' | 'categories' | 'offres' | 'favoris' | 'boutiques' | 'panier' | 'commandes' | 'recherche';
type OrderStatusFilter = 'all' | 'pending' | 'preparing' | 'shipped' | 'delivered' | 'issues' | 'cancelled';
type MarketCategoryId = string;
type CategoryViewMode = 'split' | 'expanded_categories' | 'category_feed';
type ShopViewMode = 'split' | 'expanded_shops' | 'favorite_shops';
type ShopSpecialtyId = string;
type SortMode = 'recommended' | 'price_asc' | 'price_desc' | 'popular';
type OfferTab = 'all' | 'wholesale' | 'boosted' | 'budget' | 'recent';
type SaleModeFilter = 'all' | 'wholesale' | 'retail';

interface ShopSpecialtyConfig {
  id: string;
  label: string;
  shortLabel: string;
  keywords: string[];
}

const SHOP_SPECIALTIES: ShopSpecialtyConfig[] = [
  {
    id: 'electrique',
    label: 'Vente de produits électriques & Tech',
    shortLabel: 'Produits électriques',
    keywords: ['électri', 'electri', 'électron', 'electron', 'electrotechnique', 'calculatrice', 'chargeur', 'câble', 'lampe', 'ventilateur', 'tech', 'audio', 'casque'],
  },
  {
    id: 'cosmetiques',
    label: 'Vente de produits cosmétiques & Beauté',
    shortLabel: 'Produits cosmétiques',
    keywords: ['cosmétique', 'cosmetique', 'beauté', 'parfum', 'crème', 'savon', 'lotion', 'soin', 'maquillage', 'cheveux', 'hygiène'],
  },
  {
    id: 'fournitures',
    label: 'Fournitures scolaires & Bureau',
    shortLabel: 'Fournitures scolaires',
    keywords: ['fourniture', 'scolaire', 'géométr', 'règle', 'cahier', 'stylo', 'calculatrice', 'trousse', 'compas', 'bureau'],
  },
  {
    id: 'informatique',
    label: 'Informatique, PC & Accessoires',
    shortLabel: 'Informatique & PC',
    keywords: ['ordinateur', 'pc', 'laptop', 'macbook', 'clavier', 'souris', 'ssd', 'informatique', 'imprimante'],
  },
  {
    id: 'telephones',
    label: 'Téléphones, Smartphones & Audio',
    shortLabel: 'Téléphones & Audio',
    keywords: ['téléphone', 'smartphone', 'iphone', 'samsung', 'tecno', 'infinix', 'airpods', 'écouteur', 'powerbank', 'coque'],
  },
  {
    id: 'livres',
    label: 'Librairie, Cours & Documents PDF',
    shortLabel: 'Livres & PDF',
    keywords: ['livre', 'pdf', 'cours', 'annale', 'fascicule', 'manuel', 'ebook', 'vente digital', 'document'],
  },
  {
    id: 'mode',
    label: 'Mode, Vêtements & Chaussures',
    shortLabel: 'Mode & Vêtements',
    keywords: ['mode', 'vêtement', 'chaussure', 'basket', 't-shirt', 'robe', 'chemise', 'pantalon', 'tenue', 'blouse'],
  },
  {
    id: 'bagages',
    label: 'Sacs, Bagages & Maroquinerie',
    shortLabel: 'Sacs & Bagages',
    keywords: ['sac', 'bagage', 'étui', 'sacoche', 'cartable', 'valise', 'pochette'],
  },
  {
    id: 'maison',
    label: 'Maison, Bureau & Électroménager',
    shortLabel: 'Maison & Électro.',
    keywords: ['maison', 'cuisine', 'électroménager', 'gazinière', 'meuble', 'chaise', 'rangement'],
  },
  {
    id: 'formations',
    label: 'Formations, Cours & Coaching',
    shortLabel: 'Formations & Cours',
    keywords: ['formation', 'coaching', 'tutorat', 'atelier', 'bootcamp', 'cours particuliers'],
  },
  {
    id: 'services',
    label: 'Services, Impression & Reliure',
    shortLabel: 'Services Campus',
    keywords: ['service', 'impression', 'reliure', 'rédaction', 'saisie', 'traduction', 'mémoire'],
  },
  {
    id: 'sport',
    label: 'Sport, Fitness & Bien-être',
    shortLabel: 'Sport & Bien-être',
    keywords: ['sport', 'fitness', 'football', 'maillot', 'santé', 'bien-être'],
  },
];

const ShopSpecialtyMiniIcon: React.FC<{ id: ShopSpecialtyId; className?: string }> = ({ id, className = 'w-3.5 h-3.5' }) => {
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
};

interface MarketCategoryConfig {
  id: Exclude<MarketCategoryId, 'all'>;
  label: string;
  shortLabel: string;
  subtitle: string;
  keywords: string[];
  logoUrl?: string;
  subcategories?: string[];
  featuredHome?: boolean;
}

const MARKET_CATEGORIES: MarketCategoryConfig[] = [
  {
    id: 'fournitures',
    label: 'Fournitures & Scolaire',
    shortLabel: 'Fournitures',
    subtitle: 'Calculatrices, règles, géométrie, cahiers',
    keywords: ['matériel scolaire', 'calculatrice', 'règle', 'géométr', 'cahier', 'stylo', 'trousse', 'compas', 'équerre', 'fourniture', 'scolaire'],
  },
  {
    id: 'electronique',
    label: 'Électronique & Tech',
    shortLabel: 'Électronique',
    subtitle: 'Casques, écouteurs, gadgets, accessoires tech',
    keywords: ['électronique', 'electronique', 'calculatrice', 'ordinateur', 'pc', 'laptop', 'téléphone', 'phone', 'casque', 'écouteur', 'montre', 'tablette', 'chargeur', 'clé usb', 'tech'],
  },
  {
    id: 'livres',
    label: 'Livres & Documents PDF',
    shortLabel: 'Livres & PDF',
    subtitle: 'Cours, annales, fascicules, e-books',
    keywords: ['vente digital', 'pdf', 'livre', 'document', 'cours', 'annale', 'fascicule', 'manuel', 'ebook', 'e-book', 'sujet', 'corrigé'],
  },
  {
    id: 'formations',
    label: 'Formations & Cours',
    shortLabel: 'Formations',
    subtitle: 'Cours particuliers, coaching, ateliers',
    keywords: ['formation', 'cours particuliers', 'coaching', 'bootcamp', 'vidéo', 'atelier', 'certification'],
  },
  {
    id: 'services',
    label: 'Services & Tutorat',
    shortLabel: 'Services',
    subtitle: 'Impression, reliure, rédaction, tutorat',
    keywords: ['service', 'tutorat', 'impression', 'reliure', 'saisie', 'rédaction', 'traduction', 'aide', 'mémoire'],
  },
  {
    id: 'accessoires',
    label: 'Accessoires & Campus',
    shortLabel: 'Accessoires',
    subtitle: 'Blouses, gadgets, essentiels étudiants',
    keywords: ['autre', 'blouse', 'accessoire', 'beauté', 'campus', 'gadget', 'porte-clé', 'gourde'],
  },
  {
    id: 'informatique',
    label: 'Informatique & PC',
    shortLabel: 'Informatique',
    subtitle: 'Ordinateurs portables, souris, claviers, SSD',
    keywords: ['ordinateur', 'pc', 'laptop', 'macbook', 'souris', 'clavier', 'disque', 'ssd', 'ram', 'imprimante', 'écran', 'informatique'],
  },
  {
    id: 'telephones',
    label: 'Téléphones & Audio',
    shortLabel: 'Téléphones',
    subtitle: 'Smartphones, écouteurs Bluetooth, chargeurs',
    keywords: ['téléphone', 'smartphone', 'iphone', 'samsung', 'tecno', 'infinix', 'airpods', 'écouteur', 'chargeur', 'powerbank', 'coque', 'audio'],
  },
  {
    id: 'bagages',
    label: 'Sacs, Bagages & Étuis',
    shortLabel: 'Sacs & Étuis',
    subtitle: 'Sacs à dos, sacoches PC, trousses, pochettes',
    keywords: ['sac', 'bagage', 'étui', 'sacoche', 'valise', 'pochette', 'cartable', 'trousse'],
  },
  {
    id: 'mode',
    label: 'Mode & Chaussures',
    shortLabel: 'Mode',
    subtitle: 'Vêtements, baskets, chemises, tenues campus',
    keywords: ['mode', 'vêtement', 'chaussure', 'basket', 'sneaker', 't-shirt', 'chemise', 'robe', 'pantalon', 'veste', 'tenue'],
  },
  {
    id: 'maison',
    label: 'Maison & Bureau',
    shortLabel: 'Maison & Bureau',
    subtitle: 'Lampes de bureau, chaises, rangement, cuisine',
    keywords: ['maison', 'bureau', 'lampe', 'chaise', 'table', 'rangement', 'ventilateur', 'cuisine', 'électroménager'],
  },
  {
    id: 'sport',
    label: 'Sport & Bien-être',
    shortLabel: 'Sport & Santé',
    subtitle: 'Équipements sport, fitness, soins, hygiène',
    keywords: ['sport', 'fitness', 'football', 'maillot', 'santé', 'hygiène', 'soin', 'parfum', 'crème'],
  },
];

/**
 * Petite icône vectorielle compacte devant chaque nom de catégorie (sidebar gauche)
 */
const CategoryMiniIcon: React.FC<{ id: MarketCategoryId; className?: string }> = ({ id, className = 'w-3.5 h-3.5' }) => {
  switch (id) {
    case 'all':
      return <Sparkles className={className} />;
    case 'fournitures':
      return <Calculator className={className} />;
    case 'electronique':
      return <Headphones className={className} />;
    case 'livres':
      return <BookOpen className={className} />;
    case 'formations':
      return <GraduationCap className={className} />;
    case 'services':
      return <Briefcase className={className} />;
    case 'informatique':
      return <Laptop className={className} />;
    case 'telephones':
      return <Smartphone className={className} />;
    case 'bagages':
      return <ShoppingBag className={className} />;
    case 'mode':
      return <Shirt className={className} />;
    case 'maison':
      return <Armchair className={className} />;
    case 'sport':
      return <Dumbbell className={className} />;
    case 'accessoires':
    default:
      return <Package className={className} />;
  }
};

const matchesCategory = (item: MarketplaceProductItem, catId: MarketCategoryId): boolean => {
  if (catId === 'all') return true;
  const cfg = MARKET_CATEGORIES.find((c) => c.id === catId);
  if (!cfg) return true;
  const haystack = `${item.category || ''} ${item.title || ''} ${item.description || ''}`.toLowerCase();
  return cfg.keywords.some((kw) => haystack.includes(kw));
};

const parseNumericPrice = (priceStr?: string): number | null => {
  if (!priceStr) return null;
  const cleaned = priceStr.replace(/\s+/g, '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) || num <= 0 ? null : num;
};

// Règle promo réelle : prix barré + badge -XX% UNIQUEMENT si compare_at_price > prix actuel (baisse après publication)
const getRealProductPromo = (
  item: Pick<MarketplaceProductItem, 'price' | 'currency' | 'compare_at_price'>
): { oldPriceText: string; discountPct: number } | null => {
  const curNum = parseNumericPrice(item.price);
  const compareAt = Math.round(Number(item.compare_at_price || 0));
  if (!curNum || compareAt <= curNum) return null;
  const discountPct = Math.round(((compareAt - curNum) / compareAt) * 100);
  if (discountPct <= 0) return null;
  const currency = item.currency || item.price?.replace(/[\d\s.,]+/g, '').trim() || 'FCFA';
  return {
    oldPriceText: `${compareAt.toLocaleString('fr-FR')} ${currency}`,
    discountPct,
  };
};

/**
 * Icônes studio 3D palette chaude (100 % sans bleu)
 */
const CategoryStudioArt: React.FC<{ id: Exclude<MarketCategoryId, 'all'>; className?: string }> = ({ id, className = 'w-11 h-11' }) => {
  switch (id) {
    case 'fournitures':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="calcBodyWarm" x1="12" y1="8" x2="44" y2="54" gradientUnits="userSpaceOnUse">
              <stop stopColor="#44403C" />
              <stop offset="1" stopColor="#1C1917" />
            </linearGradient>
            <linearGradient id="rulerWarm" x1="36" y1="10" x2="54" y2="56" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FDE047" />
              <stop offset="1" stopColor="#F97316" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="22" ry="4" fill="#431407" fillOpacity="0.12" />
          <rect x="38" y="10" width="13" height="44" rx="3" fill="url(#rulerWarm)" />
          <path d="M38 18h5M38 24h3M38 30h5M38 36h3M38 42h5M38 48h3" stroke="#7C2D12" strokeWidth="1.5" strokeLinecap="round" />
          <rect x="13" y="12" width="28" height="42" rx="6" fill="url(#calcBodyWarm)" />
          <rect x="17" y="16" width="20" height="10" rx="2.5" fill="#FFEDD5" />
          <path d="M22 21h10" stroke="#C2410C" strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="32" r="2.2" fill="#E7E5E4" />
          <circle cx="27" cy="32" r="2.2" fill="#E7E5E4" />
          <circle cx="34" cy="32" r="2.2" fill="#FB923C" />
          <circle cx="20" cy="39" r="2.2" fill="#E7E5E4" />
          <circle cx="27" cy="39" r="2.2" fill="#E7E5E4" />
          <circle cx="34" cy="39" r="2.2" fill="#FB923C" />
          <rect x="18" y="45" width="11" height="4.5" rx="2" fill="#F97316" />
          <circle cx="34" cy="47.2" r="2.2" fill="#F59E0B" />
        </svg>
      );
    case 'electronique':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="hpBandWarm" x1="12" y1="8" x2="52" y2="48" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F5F5F4" />
              <stop offset="0.5" stopColor="#D6D3D1" />
              <stop offset="1" stopColor="#A8A29E" />
            </linearGradient>
            <linearGradient id="hpCupWarm" x1="0" y1="28" x2="0" y2="52" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FAFAF9" />
              <stop offset="1" stopColor="#D6D3D1" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="20" ry="4" fill="#431407" fillOpacity="0.12" />
          <path d="M14 34C14 20.5 22 12 32 12C42 12 50 20.5 50 34" stroke="url(#hpBandWarm)" strokeWidth="6" strokeLinecap="round" />
          <path d="M18 33C18 22 24 16 32 16C40 16 46 22 46 33" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" strokeLinecap="round" />
          <rect x="10" y="30" width="11" height="20" rx="5.5" fill="url(#hpCupWarm)" stroke="#A8A29E" strokeWidth="1.2" />
          <rect x="19" y="32" width="4" height="16" rx="2" fill="#EA580C" />
          <rect x="43" y="30" width="11" height="20" rx="5.5" fill="url(#hpCupWarm)" stroke="#A8A29E" strokeWidth="1.2" />
          <rect x="41" y="32" width="4" height="16" rx="2" fill="#EA580C" />
        </svg>
      );
    case 'livres':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="bkAmber" x1="10" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FB923C" />
              <stop offset="1" stopColor="#C2410C" />
            </linearGradient>
            <linearGradient id="bkCrimson" x1="16" y1="8" x2="54" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F43F5E" />
              <stop offset="1" stopColor="#BE123C" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="22" ry="4" fill="#431407" fillOpacity="0.12" />
          <rect x="12" y="28" width="38" height="22" rx="4" fill="url(#bkAmber)" />
          <rect x="16" y="32" width="30" height="4" rx="2" fill="#FFFFFF" fillOpacity="0.85" />
          <rect x="16" y="13" width="34" height="20" rx="4" fill="url(#bkCrimson)" />
          <rect x="20" y="17" width="18" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.92" />
          <rect x="20" y="23" width="12" height="2.5" rx="1.25" fill="#FFE4E6" />
          <rect x="40" y="16" width="6" height="14" rx="1.5" fill="#FFFFFF" fillOpacity="0.25" />
        </svg>
      );
    case 'formations':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="capWarm" x1="8" y1="12" x2="56" y2="42" gradientUnits="userSpaceOnUse">
              <stop stopColor="#44403C" />
              <stop offset="1" stopColor="#1C1917" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="55" rx="20" ry="4" fill="#431407" fillOpacity="0.12" />
          <path d="M32 14L8 25L32 36L56 25L32 14Z" fill="url(#capWarm)" />
          <path d="M18 30V43C18 46.5 24.3 49 32 49C39.7 49 46 46.5 46 43V30L32 36.5L18 30Z" fill="#292524" />
          <path d="M51 27.5V41" stroke="#F97316" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="51" cy="43" r="3" fill="#FB923C" />
          <circle cx="32" cy="25" r="2.2" fill="#FBBF24" />
        </svg>
      );
    case 'services':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="bagWarm" x1="12" y1="18" x2="52" y2="52" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F59E0B" />
              <stop offset="1" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="21" ry="4" fill="#431407" fillOpacity="0.12" />
          <path d="M24 22V17C24 14.8 25.8 13 28 13H36C38.2 13 40 14.8 40 17V22" stroke="#78350F" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="11" y="21" width="42" height="30" rx="6" fill="url(#bagWarm)" />
          <path d="M11 31H53" stroke="#92400E" strokeWidth="2" />
          <rect x="27" y="28" width="10" height="7" rx="2" fill="#FEF3C7" stroke="#92400E" strokeWidth="1.5" />
        </svg>
      );
    case 'informatique':
      return (
        <div className={`${className} rounded-xl bg-gradient-to-br from-stone-800 to-stone-950 text-orange-400 flex items-center justify-center shadow-xs`}>
          <Laptop className="w-[56%] h-[56%] stroke-[2]" />
        </div>
      );
    case 'telephones':
      return (
        <div className={`${className} rounded-xl bg-gradient-to-br from-amber-100 to-orange-200 text-stone-900 flex items-center justify-center shadow-xs`}>
          <Smartphone className="w-[56%] h-[56%] stroke-[2]" />
        </div>
      );
    case 'bagages':
      return (
        <div className={`${className} rounded-xl bg-gradient-to-br from-orange-100 to-amber-200 text-amber-900 flex items-center justify-center shadow-xs`}>
          <ShoppingBag className="w-[56%] h-[56%] stroke-[2]" />
        </div>
      );
    case 'mode':
      return (
        <div className={`${className} rounded-xl bg-gradient-to-br from-rose-100 to-orange-100 text-stone-900 flex items-center justify-center shadow-xs`}>
          <Shirt className="w-[56%] h-[56%] stroke-[2]" />
        </div>
      );
    case 'maison':
      return (
        <div className={`${className} rounded-xl bg-gradient-to-br from-stone-100 to-amber-100 text-amber-900 flex items-center justify-center shadow-xs`}>
          <Armchair className="w-[56%] h-[56%] stroke-[2]" />
        </div>
      );
    case 'sport':
      return (
        <div className={`${className} rounded-xl bg-gradient-to-br from-emerald-100 to-teal-100 text-emerald-800 flex items-center justify-center shadow-xs`}>
          <Dumbbell className="w-[56%] h-[56%] stroke-[2]" />
        </div>
      );
    case 'accessoires':
    default:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="packWarm" x1="14" y1="12" x2="50" y2="54" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FDBA74" />
              <stop offset="1" stopColor="#C2410C" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="20" ry="4" fill="#431407" fillOpacity="0.12" />
          <path d="M24 19V15C24 12.2 26.2 10 29 10H35C37.8 10 40 12.2 40 15V19" stroke="#7C2D12" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="16" y="18" width="32" height="35" rx="10" fill="url(#packWarm)" />
          <rect x="21" y="32" width="22" height="15" rx="5" fill="#FFEDD5" stroke="#EA580C" strokeWidth="1.2" />
          <path d="M26 36H38" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
  }
};

/**
 * Illustration studio bureau & études tons chauds terracotta / crème (zéro bleu)
 */
const WarmEssentialsStudioScene: React.FC = () => (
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
);

/**
 * Image produit à chargement progressif façon grandes plateformes (shimmer doux -> fondu net)
 */
const ProgressiveProductImage: React.FC<{ src: string; alt: string; className?: string }> = ({
  src,
  alt,
  className = '',
}) => {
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
    </div>
  );
};

/**
 * Carte squelette Shimmer fidèle aux cartes produits (style Amazon / Jumia / Nike — zéro spinner)
 */
const ProductCardSkeleton: React.FC<{ idx?: number }> = ({ idx = 0 }) => (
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
);

export const MarketplaceStorefront: React.FC<MarketplaceStorefrontProps> = ({
  productsList,
  isLoadingProducts,
  isLoadingMoreProducts,
  infiniteProductsSentinelRef,
  searchQuery,
  setSearchQuery,
  cartItemIds,
  isCartViewOpen,
  setIsCartViewOpen,
  followedSellerIds,
  isSidebarHidden = false,
  clipTokUnreadCount = 0,
  onOpenClipTok,
  onToggleCartItem,
  onOrderProduct,
  onOrderCartProducts,
  onSelectProduct,
  onRefresh,
  onActiveSectionChange,
}) => {
  // Menus dédiés indépendants : Accueil, Catégories, Offres, Favoris, Boutiques, Panier
  const [activeSection, setActiveSection] = useState<MarketSection>(isCartViewOpen ? 'panier' : 'accueil');
  useEffect(() => {
    onActiveSectionChange?.(activeSection);
  }, [activeSection, onActiveSectionChange]);
  const [activeCategory, setActiveCategory] = useState<MarketCategoryId>('all');
  // Modes du menu Catégories : 'split' (Alibaba gauche/droite), 'expanded_categories' (plein écran catégories), 'category_feed' (produits du rayon style accueil)
  const [catViewMode, setCatViewMode] = useState<CategoryViewMode>('split');
  const [catFeedOrigin, setCatFeedOrigin] = useState<'accueil' | 'split' | 'expanded_categories'>('expanded_categories');
  const [isCatSearchOpen, setIsCatSearchOpen] = useState(false);
  const [catSearchQuery, setCatSearchQuery] = useState('');
  const catSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [isCatFeedSearchOpen, setIsCatFeedSearchOpen] = useState(false);
  const [catFeedSearchQuery, setCatFeedSearchQuery] = useState('');
  const catFeedSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedShop, setSelectedShop] = useState<{ id: string; name: string } | null>(null);
  const [selectedShopCategoryId, setSelectedShopCategoryId] = useState<string>('all');
  const [remoteOfficialCategories, setRemoteOfficialCategories] = useState<
    {
      id: string;
      slug: string;
      name: string;
      short_label?: string;
      description?: string;
      icon?: string;
      logo_url?: string;
      subcategories?: string[];
      display_order?: number;
      featured_home?: number;
    }[]
  >([]);
  const [activeSubcategoryFilter, setActiveSubcategoryFilter] = useState<string>('');
  const [remoteShopCategories, setRemoteShopCategories] = useState<
    { id: string; seller_id: string; name: string; description?: string; display_order?: number }[]
  >([]);
  const [remoteShopSpecialties, setRemoteShopSpecialties] = useState<ShopSpecialtyConfig[]>([]);

  // Charger en direct les catégories officielles Admin, les catégories boutique ET les 40+ spécialités boutiques depuis D1
  useEffect(() => {
    let active = true;
    const loadCats = async () => {
      try {
        const [res, specRes] = await Promise.all([
          StudyCloudAPI.getMarketplaceCategories(),
          StudyCloudAPI.getShopSpecialties().catch(() => null),
        ]);
        if (!active) return;
        if (res?.success) {
          if (Array.isArray(res.categories)) setRemoteOfficialCategories(res.categories);
          if (Array.isArray(res.shopCategories)) setRemoteShopCategories(res.shopCategories);
        }
        if (specRes?.success && Array.isArray(specRes.specialties) && specRes.specialties.length > 0) {
          setRemoteShopSpecialties(
            specRes.specialties.map((s) => ({
              id: String(s.id || s.slug),
              label: String(s.name || s.short_label || ''),
              shortLabel: String(s.short_label || s.name || ''),
              keywords: Array.isArray(s.keywords) ? s.keywords : [],
            }))
          );
        }
      } catch {}
    };
    loadCats();
    window.addEventListener('studycloud_products_updated', loadCats);
    return () => {
      active = false;
      window.removeEventListener('studycloud_products_updated', loadCats);
    };
  }, []);

  const effectiveShopSpecialties = useMemo<ShopSpecialtyConfig[]>(() => {
    return remoteShopSpecialties.length > 0 ? remoteShopSpecialties : SHOP_SPECIALTIES;
  }, [remoteShopSpecialties]);

  // Réinitialiser le rayon boutique sélectionné & charger les actualités + vidéos en direct quand on ouvre une boutique
  const [shopAnnouncements, setShopAnnouncements] = useState<
    { id: string; seller_id: string; title: string; body: string; kind: string; product_id?: string; created_at: string }[]
  >([]);
  const [shopVideos, setShopVideos] = useState<
    {
      id: string;
      seller_id: string;
      title: string;
      description?: string;
      video_url: string;
      thumbnail_url?: string;
      duration_sec: number;
      product_id?: string;
      product_title?: string;
      views: number;
      created_at: string;
    }[]
  >([]);
  const [activeShopVideo, setActiveShopVideo] = useState<{
    id: string;
    seller_id: string;
    title: string;
    description?: string;
    video_url: string;
    thumbnail_url?: string;
    duration_sec: number;
    product_id?: string;
    product_title?: string;
    views: number;
    created_at: string;
  } | null>(null);

  const handleOpenShopVideo = (vid: (typeof shopVideos)[number]) => {
    setActiveShopVideo(vid);
    StudyCloudAPI.trackShopVideoView(vid.id)
      .then((res) => {
        if (res?.success && typeof res.views === 'number') {
          setShopVideos((prev) => prev.map((v) => (v.id === vid.id ? { ...v, views: res.views } : v)));
          setActiveShopVideo((cur) => (cur && cur.id === vid.id ? { ...cur, views: res.views } : cur));
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    setSelectedShopCategoryId('all');
    if (!selectedShop?.id) {
      setShopAnnouncements([]);
      setShopVideos([]);
      setActiveShopVideo(null);
      return;
    }
    let alive = true;
    StudyCloudAPI.getShopAnnouncements(selectedShop.id)
      .then((res) => {
        if (alive && res?.success && Array.isArray(res.announcements)) {
          setShopAnnouncements(res.announcements);
        }
      })
      .catch(() => {
        if (alive) setShopAnnouncements([]);
      });
    StudyCloudAPI.getShopVideos(selectedShop.id)
      .then((res) => {
        if (alive && res?.success && Array.isArray(res.videos)) {
          setShopVideos(res.videos);
        }
      })
      .catch(() => {
        if (alive) setShopVideos([]);
      });
    return () => {
      alive = false;
    };
  }, [selectedShop?.id]);

  // Source de vérité unique depuis D1 + Tableau de bord Admin (logos 3D plein carré + 850+ sous-catégories)
  const effectiveMarketCategories = useMemo<MarketCategoryConfig[]>(() => {
    if (remoteOfficialCategories.length === 0) {
      return [...MARKET_CATEGORIES];
    }
    const sorted = [...remoteOfficialCategories].sort(
      (a, b) => Number(a.display_order || 999) - Number(b.display_order || 999)
    );
    const seen = new Set<string>();
    const built: MarketCategoryConfig[] = [];
    for (const rc of sorted) {
      const n = String(rc.name || '').trim();
      if (!n) continue;
      const nLow = n.toLowerCase();
      if (seen.has(nLow)) continue;
      seen.add(nLow);
      const subs = Array.isArray(rc.subcategories)
        ? rc.subcategories.map((s) => String(s || '').trim()).filter(Boolean)
        : [];
      const shortLbl = String(rc.short_label || '').trim() || (n.length > 16 ? `${n.slice(0, 14)}…` : n);
      const legacyMatch = MARKET_CATEGORIES.find(
        (m) =>
          m.label.toLowerCase() === nLow ||
          m.shortLabel.toLowerCase() === shortLbl.toLowerCase() ||
          rc.slug?.includes(String(m.id))
      );
      built.push({
        id: (legacyMatch ? legacyMatch.id : `adm_${rc.slug || rc.id}`) as any,
        label: n,
        shortLabel: shortLbl,
        subtitle: rc.description || subs.slice(0, 3).join(', ') || 'Rayon officiel StudyMarket',
        keywords: Array.from(
          new Set([
            nLow,
            shortLbl.toLowerCase(),
            ...subs.map((s) => s.toLowerCase()),
            ...(legacyMatch ? legacyMatch.keywords : []),
          ])
        ),
        logoUrl: String(rc.logo_url || '').trim() || undefined,
        subcategories: subs,
        featuredHome: Number(rc.featured_home ?? 1) === 1,
      });
    }
    return built.length > 0 ? built : [...MARKET_CATEGORIES];
  }, [remoteOfficialCategories]);

  const homeFeaturedCategories = useMemo(
    () => effectiveMarketCategories.filter((c) => c.featuredHome !== false),
    [effectiveMarketCategories]
  );

  const matchesEffectiveCategory = (item: MarketplaceProductItem, catId: MarketCategoryId): boolean => {
    if (catId === 'all') return true;
    const cfg = effectiveMarketCategories.find((c) => c.id === catId);
    if (!cfg) return matchesCategory(item, catId);
    let itemCats: string[] = [];
    try {
      const rawJson = (item as any).categories_json;
      if (typeof rawJson === 'string' && rawJson.trim()) {
        const parsed = JSON.parse(rawJson);
        if (Array.isArray(parsed)) itemCats = parsed.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
      } else if (Array.isArray((item as any).categories)) {
        itemCats = (item as any).categories.map((x: any) => String(x || '').trim().toLowerCase()).filter(Boolean);
      }
    } catch {}
    const itemCat = String(item.category || '').toLowerCase().trim();
    const itemSub = String(item.subcategory || '').toLowerCase().trim();
    if (itemCat) itemCats.push(itemCat);
    if (itemSub) itemCats.push(itemSub);

    const labelLow = cfg.label.toLowerCase();
    const shortLow = cfg.shortLabel.toLowerCase();
    const subSet = new Set((cfg.subcategories || []).map((s) => s.toLowerCase()));

    // 1. Correspondance directe sur l'une des 3 catégories choisies par le vendeur ou une sous-catégorie de cet univers
    if (itemCats.some((c) => c === labelLow || c === shortLow || subSet.has(c))) return true;
    // 2. Correspondance textuelle étendue (fallback anciens articles)
    const haystack = `${itemCats.join(' ')} ${item.title || ''} ${item.description || ''}`.toLowerCase();
    return cfg.keywords.some((kw) => kw.length >= 3 && haystack.includes(kw));
  };

  // Contraste automatique pour les couleurs d'accentuation claires (ex: Blanc, Jaune) vs foncées (Noir, Bleu, Orange)
  const getAccentContrastText = (hexColor?: string): string => {
    const h = String(hexColor || '#f97316').replace('#', '').trim();
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#ffffff';
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.72 ? '#0f172a' : '#ffffff';
  };

  const isVeryLightAccent = (hexColor?: string): boolean => getAccentContrastText(hexColor) === '#0f172a';

  // Ouvrir directement une boutique (depuis Seller Center ou scan du QR Code / lien direct ?shop=...)
  useEffect(() => {
    const applyPendingShop = (detail?: { id?: string; name?: string }) => {
      let target = detail;
      if (!target?.id) {
        try {
          const raw = sessionStorage.getItem('studycloud_pending_open_shop');
          if (raw) target = JSON.parse(raw);
        } catch {}
      }
      if (!target?.id && typeof window !== 'undefined') {
        try {
          const urlShop = new URLSearchParams(window.location.search).get('shop');
          if (urlShop) target = { id: urlShop, name: '' };
        } catch {}
      }
      if (target?.id) {
        try {
          sessionStorage.removeItem('studycloud_pending_open_shop');
        } catch {}
        setActiveSection('boutiques');
        setSelectedShop({ id: String(target.id), name: String(target.name || 'Boutique') });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    applyPendingShop();
    const onOpenShop = (ev: any) => applyPendingShop(ev?.detail);
    window.addEventListener('studycloud_open_shop_preview', onOpenShop);
    return () => window.removeEventListener('studycloud_open_shop_preview', onOpenShop);
  }, []);
  const [shopViewMode, setShopViewMode] = useState<ShopViewMode>('split');
  const [activeShopSpecialty, setActiveShopSpecialty] = useState<ShopSpecialtyId>('all');
  const [expandedShopSpecialty, setExpandedShopSpecialty] = useState<ShopSpecialtyId>('all');
  const [isShopSearchOpen, setIsShopSearchOpen] = useState(false);
  const [isFullShopSearchOpen, setIsFullShopSearchOpen] = useState(false);
  const shopSearchInputRef = useRef<HTMLInputElement | null>(null);
  const fullShopSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [shopInsideSearch, setShopInsideSearch] = useState('');
  const [isShopInsideSearchOpen, setIsShopInsideSearchOpen] = useState(false);
  const shopInsideSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [favoriteShopIds, setFavoriteShopIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('studycloud_favorite_shops');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const toggleFavoriteShop = (shopId: string) => {
    setFavoriteShopIds((prev) => {
      const next = prev.includes(shopId) ? prev.filter((id) => id !== shopId) : [...prev, shopId];
      try {
        localStorage.setItem('studycloud_favorite_shops', JSON.stringify(next));
      } catch {}
      return next;
    });
  };
  const [shopSearch, setShopSearch] = useState('');
  const [offerTab, setOfferTab] = useState<OfferTab>('all');
  const [sortMode, setSortMode] = useState<SortMode>('recommended');
  const [saleModeFilter, setSaleModeFilter] = useState<SaleModeFilter>('all');
  const [showSortFilterSheet, setShowSortFilterSheet] = useState(false);

  // États du menu "Mes Commandes" (D1 cloud en direct) & commande globale du panier
  const [ordersList, setOrdersList] = useState<MarketplaceOrderItem[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);
  const [ordersLoadError, setOrdersLoadError] = useState('');
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatusFilter>('all');
  const [orderSortDir, setOrderSortDir] = useState<'newest' | 'oldest'>('newest');
  const [openOrderMenuId, setOpenOrderMenuId] = useState<string | null>(null);
  const [openOrderMenuPos, setOpenOrderMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const orderMenuPortalRef = useRef<HTMLDivElement | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [confirmingReceiptId, setConfirmingReceiptId] = useState<string | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<MarketplaceOrderItem | null>(null);
  const [returnOrderTarget, setReturnOrderTarget] = useState<MarketplaceOrderItem | null>(null);
  const [returnKind, setReturnKind] = useState<'returned' | 'dispute'>('returned');
  const [returnReasonInput, setReturnReasonInput] = useState('');
  const [returnProofUrl, setReturnProofUrl] = useState('');
  const [uploadingReturnProof, setUploadingReturnProof] = useState(false);
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const buyerReturnProofRef = useRef<HTMLInputElement | null>(null);
  const [isOrderingAllCart, setIsOrderingAllCart] = useState(false);
  const [orderFeedbackBanner, setOrderFeedbackBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadBuyerOrders = async () => {
    const uId = typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') || '' : '';
    if (!uId || uId === 'default-user') {
      setOrdersList([]);
      setOrdersLoadError('');
      return;
    }
    setIsLoadingOrders(true);
    setOrdersLoadError('');
    try {
      const res = await StudyCloudAPI.getMarketplaceOrders('buyer');
      if (res && res.success && Array.isArray(res.orders)) {
        setOrdersList(res.orders);
      } else {
        setOrdersLoadError('Impossible de charger vos commandes pour le moment.');
      }
    } catch (err: any) {
      console.warn('Erreur chargement commandes:', err);
      setOrdersLoadError(err?.message || 'Erreur lors du chargement de vos commandes.');
    } finally {
      setIsLoadingOrders(false);
    }
  };

  useEffect(() => {
    if (activeSection === 'commandes' || activeSection === 'panier') {
      loadBuyerOrders();
    }
  }, [activeSection]);

  useEffect(() => {
    const onUpdated = () => {
      loadBuyerOrders();
    };
    const onOpenOrders = () => {
      setActiveSection('commandes');
      setIsCartViewOpen(false);
      loadBuyerOrders();
    };
    window.addEventListener('studycloud-orders-updated', onUpdated);
    window.addEventListener('studycloud-open-orders', onOpenOrders);
    return () => {
      window.removeEventListener('studycloud-orders-updated', onUpdated);
      window.removeEventListener('studycloud-open-orders', onOpenOrders);
    };
  }, []);

  useEffect(() => {
    if (!openOrderMenuId) return;
    const handleOutside = (e: PointerEvent) => {
      if (orderMenuPortalRef.current?.contains(e.target as Node)) return;
      setOpenOrderMenuId(null);
      setOpenOrderMenuPos(null);
    };
    const handleClose = () => {
      setOpenOrderMenuId(null);
      setOpenOrderMenuPos(null);
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
    };
  }, [openOrderMenuId]);

  const handleCancelOrder = async (orderId: string) => {
    setOpenOrderMenuId(null);
    setCancellingOrderId(orderId);
    try {
      const res = await StudyCloudAPI.updateMarketplaceOrderStatus(orderId, 'cancelled');
      if (res && res.success) {
        await loadBuyerOrders();
        setOrderFeedbackBanner({ type: 'success', text: 'Commande annulée avec succès.' });
        window.setTimeout(() => setOrderFeedbackBanner(null), 3500);
      }
    } catch (err: any) {
      setOrderFeedbackBanner({ type: 'error', text: err?.message || "Impossible d'annuler cette commande." });
      window.setTimeout(() => setOrderFeedbackBanner(null), 3500);
    } finally {
      setCancellingOrderId(null);
    }
  };

  const handleConfirmBuyerReceipt = async (order: MarketplaceOrderItem) => {
    setOpenOrderMenuId(null);
    setConfirmingReceiptId(order.id);
    try {
      const res = await StudyCloudAPI.updateMarketplaceOrderStatus(order.id, 'delivered');
      if (res && res.success) {
        await loadBuyerOrders();
        setTrackingOrder((prev) => (prev && prev.id === order.id ? { ...prev, ...(res.order || {}), status: 'delivered' } : prev));
        setOrderFeedbackBanner({ type: 'success', text: `Réception de la commande #${order.order_ref} confirmée ! Merci pour votre achat.` });
        window.setTimeout(() => setOrderFeedbackBanner(null), 4000);
      }
    } catch (err: any) {
      setOrderFeedbackBanner({ type: 'error', text: err?.message || 'Impossible de confirmer la réception.' });
      window.setTimeout(() => setOrderFeedbackBanner(null), 3500);
    } finally {
      setConfirmingReceiptId(null);
    }
  };

  const openBuyerReturnModal = (order: MarketplaceOrderItem) => {
    setOpenOrderMenuId(null);
    setReturnOrderTarget(order);
    setReturnKind('returned');
    setReturnReasonInput('');
    setReturnProofUrl('');
  };

  const handleUploadBuyerReturnProof = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setOrderFeedbackBanner({ type: 'error', text: 'Veuillez sélectionner une photo (JPG, PNG ou WebP).' });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setOrderFeedbackBanner({ type: 'error', text: 'Photo trop lourde (8 Mo maximum).' });
      return;
    }
    setUploadingReturnProof(true);
    try {
      const uId = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || 'buyer';
      const cleanUser = uId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'buyer';
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const key = `marketplace/returns/${cleanUser}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
      const up = await StudyCloudAPI.uploadFileToR2(file, key, file.type || undefined, file.size);
      if (up?.url) {
        setReturnProofUrl(up.url);
      }
    } catch (err: any) {
      setOrderFeedbackBanner({ type: 'error', text: err?.message || "Échec de l'envoi de la photo." });
    } finally {
      setUploadingReturnProof(false);
    }
  };

  const handleSubmitBuyerReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnOrderTarget || !returnReasonInput.trim()) return;
    setSubmittingReturn(true);
    try {
      const res = await StudyCloudAPI.updateMarketplaceOrderStatus(returnOrderTarget.id, returnKind, {
        reason: returnReasonInput.trim(),
        proofUrl: returnProofUrl || undefined,
      });
      if (res && res.success) {
        await loadBuyerOrders();
        setReturnOrderTarget(null);
        setTrackingOrder(null);
        setOrderFeedbackBanner({
          type: 'success',
          text:
            returnKind === 'returned'
              ? 'Demande de retour transmise au vendeur.'
              : 'Signalement envoyé au vendeur avec suivi enregistré.',
        });
        window.setTimeout(() => setOrderFeedbackBanner(null), 4500);
      }
    } catch (err: any) {
      setOrderFeedbackBanner({ type: 'error', text: err?.message || "Impossible d'envoyer votre demande." });
      window.setTimeout(() => setOrderFeedbackBanner(null), 4000);
    } finally {
      setSubmittingReturn(false);
    }
  };
  const [isUtilityDrawerOpen, setIsUtilityDrawerOpen] = useState(false);
  const [isSearchBarOpen, setIsSearchBarOpen] = useState<boolean>(() => Boolean(searchQuery.trim()));
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxContainerRef = useRef<HTMLDivElement | null>(null);

  // =========================================================================
  // RECHERCHE PROFESSIONNELLE D1 : AUTOCOMPLÉTION EN DIRECT + PAGE DÉDIÉE
  // Saisir dans le champ ne filtre jamais la page derrière : la base D1 propose
  // produits (avec image), boutiques et catégories, puis la validation ouvre
  // la page dédiée Résultats + Suggestions en fin de résultats.
  // =========================================================================
  const [searchDraft, setSearchDraft] = useState<string>(() => searchQuery || '');
  const [submittedSearchQuery, setSubmittedSearchQuery] = useState<string>('');
  const [searchReturnSection, setSearchReturnSection] = useState<Exclude<MarketSection, 'recherche'>>('accueil');
  const [isSuggestOpen, setIsSuggestOpen] = useState<boolean>(false);
  const [isLoadingSuggest, setIsLoadingSuggest] = useState<boolean>(false);
  const [suggestData, setSuggestData] = useState<{
    query: string;
    products: {
      id: string;
      title: string;
      price: any;
      promo_price?: any;
      currency?: string;
      image_url?: string;
      category?: string;
      seller_id?: string;
      shop_name?: string;
    }[];
    shops: {
      id: string;
      shop_name: string;
      shop_category?: string;
      shop_avatar_url?: string;
      city?: string;
      is_verified?: boolean;
      product_count?: number;
    }[];
    categories: {
      id: string;
      slug: string;
      name: string;
      parent_id?: string;
      parent_name?: string;
      is_subcategory?: boolean;
      logo_url?: string;
    }[];
  }>({ query: '', products: [], shops: [], categories: [] });
  const suggestReqIdRef = useRef<number>(0);

  const [searchResults, setSearchResults] = useState<MarketplaceProductItem[]>([]);
  const [searchMatchedShops, setSearchMatchedShops] = useState<
    {
      id: string;
      shop_name: string;
      shop_category?: string;
      shop_avatar_url?: string;
      city?: string;
      is_verified?: boolean;
      product_count?: number;
    }[]
  >([]);
  const [searchMatchedCategories, setSearchMatchedCategories] = useState<
    {
      id: string;
      slug: string;
      name: string;
      parent_id?: string;
      parent_name?: string;
      is_subcategory?: boolean;
    }[]
  >([]);
  const [searchPage, setSearchPage] = useState<number>(1);
  const [searchTotal, setSearchTotal] = useState<number>(0);
  const [searchHasMore, setSearchHasMore] = useState<boolean>(false);
  const [isLoadingSearch, setIsLoadingSearch] = useState<boolean>(false);
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState<boolean>(false);
  const [searchSort, setSearchSort] = useState<'relevance' | 'price_asc' | 'price_desc' | 'recent' | 'popular'>('relevance');
  const [searchSaleMode, setSearchSaleMode] = useState<'all' | 'retail' | 'wholesale'>('all');
  const searchInfiniteSentinelRef = useRef<HTMLDivElement | null>(null);

  const [postSearchSuggestions, setPostSearchSuggestions] = useState<MarketplaceProductItem[]>([]);
  const [postSearchPage, setPostSearchPage] = useState<number>(1);
  const [postSearchHasMore, setPostSearchHasMore] = useState<boolean>(false);
  const [isLoadingPostSearch, setIsLoadingPostSearch] = useState<boolean>(false);
  const [isLoadingMorePostSearch, setIsLoadingMorePostSearch] = useState<boolean>(false);
  const postSearchFetchedKeyRef = useRef<string>('');
  const postSearchSentinelRef = useRef<HTMLDivElement | null>(null);

  const headerRef = useRef<HTMLElement | null>(null);
  const mobileMarketNavRef = useRef<HTMLElement | null>(null);
  const [mainBottomNavHeight, setMainBottomNavHeight] = useState<number>(59);
  const [splitHeaderBottomPx, setSplitHeaderBottomPx] = useState<number>(98);
  const [splitMobileBottomPx, setSplitMobileBottomPx] = useState<number>(104);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  // Mini carte publicitaire Split Catégories :
  // - Mobile : 1 carte toutes les 2s, boucle infinie en avant sans jamais repartir en arrière
  // - PC : 2 cartes côte à côte en même temps, défilement doux continu infini sans jamais revenir en arrière
  const [miniAdIndex, setMiniAdIndex] = useState<number>(0);
  const [miniAdInstantReset, setMiniAdInstantReset] = useState<boolean>(false);
  const miniAdPausedRef = useRef<boolean>(false);
  const splitDesktopAdRef = useRef<HTMLDivElement | null>(null);
  const splitDesktopAdPausedRef = useRef<boolean>(false);
  const splitDesktopAdResumeAtRef = useRef<number>(0);
  const splitDesktopAdSubPxRef = useRef<number>(0);
  const splitDesktopAdLastLeftRef = useRef<number>(0);
  const splitDesktopAdDragRef = useRef<{ active: boolean; startX: number; startScrollLeft: number; didDrag: boolean }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    didDrag: false,
  });

  // Carrousel publicitaire interactif : défilement fluide auto + pause au toucher/glisser + reprise rapide exacte
  const promoViewportRef = useRef<HTMLDivElement | null>(null);
  const promoUserActiveRef = useRef<boolean>(false);
  const promoResumeAtRef = useRef<number>(0);
  const promoSubPixelRef = useRef<number>(0);
  const promoLastAutoLeftRef = useRef<number>(0);
  const promoDragStateRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    didDrag: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, didDrag: false });

  // Carrousel infini lent & interactif des catégories 3D à l'accueil (même principe que les pubs, plus lent, reprise à l'endroit exact)
  const catMarqueeViewportRef = useRef<HTMLDivElement | null>(null);
  const catMarqueeUserActiveRef = useRef<boolean>(false);
  const catMarqueeResumeAtRef = useRef<number>(0);
  const catMarqueeSubPixelRef = useRef<number>(0);
  const catMarqueeLastAutoLeftRef = useRef<number>(0);
  const catMarqueeDragStateRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    didDrag: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, didDrag: false });

  useEffect(() => {
    if (activeSection !== 'accueil' || homeFeaturedCategories.length <= 1) return;
    let rafId = 0;
    let lastTime = performance.now();

    const stepCatFrame = (now: number) => {
      const dt = Math.min(48, Math.max(0, now - lastTime)) / 1000;
      lastTime = now;

      const el = catMarqueeViewportRef.current;
      if (el) {
        const halfWidth = el.scrollWidth / 2;
        if (halfWidth > 10 && !catMarqueeUserActiveRef.current && now >= catMarqueeResumeAtRef.current) {
          // Défilement doux et lent (~2x plus lent que la carte publicitaire)
          const speedPxPerSec = window.innerWidth < 768 ? 16 : 20;
          catMarqueeSubPixelRef.current += speedPxPerSec * dt;
          if (catMarqueeSubPixelRef.current >= 1) {
            const delta = Math.floor(catMarqueeSubPixelRef.current);
            catMarqueeSubPixelRef.current -= delta;
            let nextLeft = el.scrollLeft + delta;
            if (nextLeft >= halfWidth) {
              nextLeft -= halfWidth;
            }
            catMarqueeLastAutoLeftRef.current = nextLeft;
            el.scrollLeft = nextLeft;
          }
        }
      }

      rafId = window.requestAnimationFrame(stepCatFrame);
    };

    rafId = window.requestAnimationFrame(stepCatFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeSection, homeFeaturedCategories.length]);

  const handleCatMarqueeTouchStart = () => {
    catMarqueeUserActiveRef.current = true;
    catMarqueeSubPixelRef.current = 0;
    const el = catMarqueeViewportRef.current;
    if (el) {
      const halfWidth = el.scrollWidth / 2;
      if (halfWidth > 10 && el.scrollLeft <= 2) {
        el.scrollLeft = halfWidth;
        catMarqueeLastAutoLeftRef.current = halfWidth;
      }
    }
  };

  const handleCatMarqueeTouchEnd = () => {
    catMarqueeUserActiveRef.current = false;
    catMarqueeResumeAtRef.current = performance.now() + 800;
  };

  const handleCatMarqueeMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = catMarqueeViewportRef.current;
    if (!el) return;
    catMarqueeUserActiveRef.current = true;
    catMarqueeSubPixelRef.current = 0;
    const halfWidth = el.scrollWidth / 2;
    if (halfWidth > 10 && el.scrollLeft <= 2) {
      el.scrollLeft = halfWidth;
      catMarqueeLastAutoLeftRef.current = halfWidth;
    }
    catMarqueeDragStateRef.current = {
      active: true,
      startX: e.pageX,
      startScrollLeft: el.scrollLeft,
      didDrag: false,
    };
  };

  const handleCatMarqueeMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const drag = catMarqueeDragStateRef.current;
    const el = catMarqueeViewportRef.current;
    if (!drag.active || !el) return;
    const dx = e.pageX - drag.startX;
    if (Math.abs(dx) > 5) {
      drag.didDrag = true;
    }
    const halfWidth = el.scrollWidth / 2;
    let target = drag.startScrollLeft - dx;
    if (halfWidth > 10) {
      if (target < 0) {
        target += halfWidth;
        drag.startScrollLeft += halfWidth;
      } else if (target >= halfWidth) {
        target -= halfWidth;
        drag.startScrollLeft -= halfWidth;
      }
    }
    el.scrollLeft = target;
    catMarqueeLastAutoLeftRef.current = target;
  };

  const handleCatMarqueeMouseUpOrLeave = () => {
    if (catMarqueeDragStateRef.current.active) {
      catMarqueeDragStateRef.current.active = false;
      catMarqueeUserActiveRef.current = false;
      catMarqueeResumeAtRef.current = performance.now() + 800;
      window.setTimeout(() => {
        catMarqueeDragStateRef.current.didDrag = false;
      }, 60);
    }
  };

  const handleCatMarqueeWheel = () => {
    catMarqueeSubPixelRef.current = 0;
    catMarqueeResumeAtRef.current = performance.now() + 850;
  };

  const handleCatMarqueeScroll = () => {
    const el = catMarqueeViewportRef.current;
    if (!el) return;
    const diff = Math.abs(el.scrollLeft - catMarqueeLastAutoLeftRef.current);
    if (diff > 3) {
      const halfWidth = el.scrollWidth / 2;
      if (halfWidth > 10) {
        if (el.scrollLeft >= halfWidth) {
          el.scrollLeft -= halfWidth;
        } else if (el.scrollLeft <= 0) {
          el.scrollLeft += halfWidth;
        }
      }
      catMarqueeLastAutoLeftRef.current = el.scrollLeft;
      catMarqueeSubPixelRef.current = 0;
      if (!catMarqueeUserActiveRef.current) {
        catMarqueeResumeAtRef.current = performance.now() + 800;
      }
    }
  };

  const isHorizontalPromoCarouselVisible =
    (activeSection === 'accueil' && !searchQuery.trim()) ||
    (activeSection === 'categories' && (catViewMode === 'expanded_categories' || catViewMode === 'category_feed')) ||
    (activeSection === 'boutiques' && !selectedShop && shopViewMode !== 'split');

  useEffect(() => {
    if (!isHorizontalPromoCarouselVisible) return;
    let rafId = 0;
    let lastTime = performance.now();

    const stepFrame = (now: number) => {
      const dt = Math.min(48, Math.max(0, now - lastTime)) / 1000;
      lastTime = now;

      const el = promoViewportRef.current;
      if (el) {
        const halfWidth = el.scrollWidth / 2;
        if (halfWidth > 10 && !promoUserActiveRef.current && now >= promoResumeAtRef.current) {
          const speedPxPerSec = window.innerWidth < 768 ? 36 : 44;
          promoSubPixelRef.current += speedPxPerSec * dt;
          if (promoSubPixelRef.current >= 1) {
            const delta = Math.floor(promoSubPixelRef.current);
            promoSubPixelRef.current -= delta;
            let nextLeft = el.scrollLeft + delta;
            if (nextLeft >= halfWidth) {
              nextLeft -= halfWidth;
            }
            promoLastAutoLeftRef.current = nextLeft;
            el.scrollLeft = nextLeft;
          }
        }
      }

      rafId = window.requestAnimationFrame(stepFrame);
    };

    rafId = window.requestAnimationFrame(stepFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isHorizontalPromoCarouselVisible]);

  const handlePromoTouchStart = () => {
    promoUserActiveRef.current = true;
    promoSubPixelRef.current = 0;
    const el = promoViewportRef.current;
    if (el) {
      const halfWidth = el.scrollWidth / 2;
      if (halfWidth > 10 && el.scrollLeft <= 2) {
        el.scrollLeft = halfWidth;
        promoLastAutoLeftRef.current = halfWidth;
      }
    }
  };

  const handlePromoTouchEnd = () => {
    promoUserActiveRef.current = false;
    // Reprise rapide (~750 ms) exactement à l'endroit où l'utilisateur s'est arrêté
    promoResumeAtRef.current = performance.now() + 750;
  };

  const handlePromoMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = promoViewportRef.current;
    if (!el) return;
    promoUserActiveRef.current = true;
    promoSubPixelRef.current = 0;
    const halfWidth = el.scrollWidth / 2;
    if (halfWidth > 10 && el.scrollLeft <= 2) {
      el.scrollLeft = halfWidth;
      promoLastAutoLeftRef.current = halfWidth;
    }
    promoDragStateRef.current = {
      active: true,
      startX: e.pageX,
      startScrollLeft: el.scrollLeft,
      didDrag: false,
    };
  };

  const handlePromoMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const drag = promoDragStateRef.current;
    const el = promoViewportRef.current;
    if (!drag.active || !el) return;
    const dx = e.pageX - drag.startX;
    if (Math.abs(dx) > 5) {
      drag.didDrag = true;
    }
    const halfWidth = el.scrollWidth / 2;
    let target = drag.startScrollLeft - dx;
    if (halfWidth > 10) {
      if (target < 0) {
        target += halfWidth;
        drag.startScrollLeft += halfWidth;
      } else if (target >= halfWidth) {
        target -= halfWidth;
        drag.startScrollLeft -= halfWidth;
      }
    }
    el.scrollLeft = target;
    promoLastAutoLeftRef.current = target;
  };

  const handlePromoMouseUpOrLeave = () => {
    if (promoDragStateRef.current.active) {
      promoDragStateRef.current.active = false;
      promoUserActiveRef.current = false;
      promoResumeAtRef.current = performance.now() + 750;
      window.setTimeout(() => {
        promoDragStateRef.current.didDrag = false;
      }, 60);
    }
  };

  const handlePromoWheel = () => {
    promoSubPixelRef.current = 0;
    promoResumeAtRef.current = performance.now() + 850;
  };

  const handlePromoScroll = () => {
    const el = promoViewportRef.current;
    if (!el) return;
    const diff = Math.abs(el.scrollLeft - promoLastAutoLeftRef.current);
    if (diff > 3) {
      // Défilement manuel ou inertie tactile : boucler proprement et reprendre juste après l'arrêt
      const halfWidth = el.scrollWidth / 2;
      if (halfWidth > 10) {
        if (el.scrollLeft >= halfWidth) {
          el.scrollLeft -= halfWidth;
        } else if (el.scrollLeft <= 0) {
          el.scrollLeft += halfWidth;
        }
      }
      promoLastAutoLeftRef.current = el.scrollLeft;
      promoSubPixelRef.current = 0;
      if (!promoUserActiveRef.current) {
        promoResumeAtRef.current = performance.now() + 750;
      }
    }
  };

  // Mesure exacte en temps réel des barres fixes (en-tête StudyMarket + barre mobile StudyCloud + barre StudyMarket mobile)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const measure = () => {
      const mobile = window.innerWidth < 768;
      setIsMobileViewport(mobile);

      let bottomNavH = 59;
      const el = document.querySelector('.bottom-nav') as HTMLElement | null;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.height > 20) {
          bottomNavH = Math.round(rect.height);
          setMainBottomNavHeight(bottomNavH);
        }
      }

      if (headerRef.current) {
        const hRect = headerRef.current.getBoundingClientRect();
        if (hRect.bottom > 40) {
          setSplitHeaderBottomPx(Math.ceil(hRect.bottom));
        }
      }

      let marketNavH = 44;
      if (mobileMarketNavRef.current) {
        const mRect = mobileMarketNavRef.current.getBoundingClientRect();
        if (mRect.height > 20) {
          marketNavH = Math.round(mRect.height);
        }
      }
      setSplitMobileBottomPx(mobile ? bottomNavH + marketNavH : 0);
    };
    measure();
    window.addEventListener('resize', measure);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && headerRef.current) {
      ro = new ResizeObserver(() => measure());
      ro.observe(headerRef.current);
    }
    const timer = window.setTimeout(measure, 180);
    const timer2 = window.setTimeout(measure, 450);
    return () => {
      window.removeEventListener('resize', measure);
      if (ro) ro.disconnect();
      window.clearTimeout(timer);
      window.clearTimeout(timer2);
    };
  }, [isSearchBarOpen, activeSection, catViewMode, shopViewMode, selectedShop]);

  // Gestion bouton retour mobile / navigateur pour les sous-vues Recherche, Catégories, Boutiques et Mes Commandes
  useBackHandler(
    activeSection === 'recherche' ||
      (activeSection === 'categories' && catViewMode !== 'split') ||
      (activeSection === 'boutiques' && (Boolean(selectedShop) || shopViewMode !== 'split')) ||
      activeSection === 'commandes',
    () => {
      if (activeSection === 'recherche') {
        setIsSuggestOpen(false);
        setActiveSection(searchReturnSection || 'accueil');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeSection === 'commandes') {
        navigateSection('panier');
      } else if (activeSection === 'boutiques') {
        if (selectedShop) {
          setSelectedShop(null);
          setShopInsideSearch('');
          setIsShopInsideSearchOpen(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else if (shopViewMode !== 'split') {
          setShopViewMode('split');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } else if (catViewMode === 'category_feed') {
        if (catFeedOrigin === 'accueil') {
          setActiveSection('accueil');
          setCatViewMode('split');
        } else {
          setCatViewMode(catFeedOrigin);
        }
        setActiveSubcategoryFilter('');
        setCatFeedSearchQuery('');
        setIsCatFeedSearchOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (catViewMode === 'expanded_categories') {
        setCatViewMode('split');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    'studymarket-categories-nav'
  );

  const toggleSearchBar = () => {
    setIsSearchBarOpen((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => searchInputRef.current?.focus(), 60);
      } else {
        setIsSuggestOpen(false);
      }
      return next;
    });
  };

  // Fermer le menu d'autocomplétion au clic extérieur ou touche Échap
  useEffect(() => {
    if (!isSuggestOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (searchBoxContainerRef.current && !searchBoxContainerRef.current.contains(e.target as Node)) {
        setIsSuggestOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSuggestOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [isSuggestOpen]);

  // Autocomplétion EN DIRECT depuis la base D1 pendant la saisie (zéro filtrage de la page derrière)
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (!isSearchBarOpen || !isSuggestOpen || trimmed.length < 1) {
      if (!trimmed) {
        setSuggestData({ query: '', products: [], shops: [], categories: [] });
        setIsLoadingSuggest(false);
      }
      return;
    }

    const reqId = ++suggestReqIdRef.current;
    setIsLoadingSuggest(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await StudyCloudAPI.getMarketplaceSearchSuggest(trimmed);
        if (suggestReqIdRef.current !== reqId) return;
        if (res && res.success) {
          setSuggestData({
            query: res.query || trimmed,
            products: Array.isArray(res.products) ? res.products : [],
            shops: Array.isArray(res.shops) ? res.shops : [],
            categories: Array.isArray(res.categories) ? res.categories : [],
          });
        }
      } catch {
        if (suggestReqIdRef.current === reqId) {
          setSuggestData({ query: trimmed, products: [], shops: [], categories: [] });
        }
      } finally {
        if (suggestReqIdRef.current === reqId) {
          setIsLoadingSuggest(false);
        }
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [searchDraft, isSearchBarOpen, isSuggestOpen]);

  // Lancer la recherche complète -> ouvre la page dédiée Résultats chargée en direct depuis D1
  const launchMarketplaceSearch = useCallback(
    (rawQuery: string) => {
      const q = rawQuery.trim();
      if (!q) return;
      if (activeSection !== 'recherche') {
        setSearchReturnSection(activeSection);
      }
      setSearchDraft(q);
      setSubmittedSearchQuery(q);
      setIsSuggestOpen(false);
      setIsCartViewOpen(false);
      setIsUtilityDrawerOpen(false);
      setSelectedShop(null);
      setSearchSort('relevance');
      setSearchSaleMode('all');
      setSearchResults([]);
      setSearchMatchedShops([]);
      setSearchMatchedCategories([]);
      setSearchPage(1);
      setSearchTotal(0);
      setSearchHasMore(false);
      setPostSearchSuggestions([]);
      setPostSearchPage(1);
      setPostSearchHasMore(false);
      postSearchFetchedKeyRef.current = '';
      setActiveSection('recherche');
      searchInputRef.current?.blur();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activeSection, setIsCartViewOpen]
  );

  // Chargement page 1 de la page Résultats de recherche EN DIRECT depuis D1
  useEffect(() => {
    if (activeSection !== 'recherche' || !submittedSearchQuery.trim()) return;
    let cancelled = false;
    setIsLoadingSearch(true);
    setSearchPage(1);
    setPostSearchSuggestions([]);
    setPostSearchPage(1);
    setPostSearchHasMore(false);
    postSearchFetchedKeyRef.current = '';

    StudyCloudAPI.searchMarketplace({
      q: submittedSearchQuery.trim(),
      page: 1,
      limit: 20,
      sort: searchSort,
      saleMode: searchSaleMode,
    })
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data.map(mapApiRowToMarketplaceProduct) : [];
        setSearchResults(rows);
        setSearchMatchedShops(Array.isArray(res?.shops) ? res.shops : []);
        setSearchMatchedCategories(Array.isArray(res?.categories) ? res.categories : []);
        setSearchTotal(Number(res?.pagination?.total ?? rows.length));
        setSearchHasMore(Boolean(res?.pagination?.hasMore));
      })
      .catch(() => {
        if (!cancelled) {
          setSearchResults([]);
          setSearchTotal(0);
          setSearchHasMore(false);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSearch(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSection, submittedSearchQuery, searchSort, searchSaleMode]);

  // Pagination progressive des résultats de recherche au défilement
  const loadMoreSearchResults = useCallback(async () => {
    if (isLoadingSearch || isLoadingMoreSearch || !searchHasMore || !submittedSearchQuery.trim()) return;
    setIsLoadingMoreSearch(true);
    const nextPage = searchPage + 1;
    try {
      const res = await StudyCloudAPI.searchMarketplace({
        q: submittedSearchQuery.trim(),
        page: nextPage,
        limit: 20,
        sort: searchSort,
        saleMode: searchSaleMode,
      });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map(mapApiRowToMarketplaceProduct);
        setSearchResults((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
        });
        setSearchPage(nextPage);
        setSearchHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setSearchHasMore(false);
      }
    } catch {
      setSearchHasMore(false);
    } finally {
      setIsLoadingMoreSearch(false);
    }
  }, [isLoadingSearch, isLoadingMoreSearch, searchHasMore, submittedSearchQuery, searchPage, searchSort, searchSaleMode]);

  useEffect(() => {
    if (
      activeSection !== 'recherche' ||
      !searchInfiniteSentinelRef.current ||
      !searchHasMore ||
      isLoadingSearch ||
      isLoadingMoreSearch
    ) {
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMoreSearchResults();
      },
      { threshold: 0.1, rootMargin: '260px' }
    );
    obs.observe(searchInfiniteSentinelRef.current);
    return () => obs.disconnect();
  }, [activeSection, searchHasMore, isLoadingSearch, isLoadingMoreSearch, loadMoreSearchResults]);

  // Suggestions post-recherche automatiques D1 dès que les résultats exacts sont terminés (ou si 0 résultat)
  useEffect(() => {
    if (
      activeSection !== 'recherche' ||
      !submittedSearchQuery.trim() ||
      isLoadingSearch ||
      searchHasMore
    ) {
      return;
    }
    const fetchKey = `${submittedSearchQuery}::${searchSort}::${searchSaleMode}::${searchResults.length}`;
    if (postSearchFetchedKeyRef.current === fetchKey) return;
    postSearchFetchedKeyRef.current = fetchKey;

    let cancelled = false;
    setIsLoadingPostSearch(true);
    setPostSearchPage(1);
    const excludeIds = searchResults.map((p) => p.id);
    const relatedCats = Array.from(
      new Set(
        searchResults
          .flatMap((p) => [p.category, p.subcategory || '', ...(Array.isArray(p.categories) ? p.categories : [])])
          .map((x) => String(x || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 10);

    StudyCloudAPI.getMarketplacePostSearchSuggestions({
      excludeIds,
      categories: relatedCats,
      page: 1,
      limit: 16,
    })
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data.map(mapApiRowToMarketplaceProduct) : [];
        setPostSearchSuggestions(rows);
        setPostSearchHasMore(Boolean(res?.pagination?.hasMore));
      })
      .catch(() => {
        if (!cancelled) {
          setPostSearchSuggestions([]);
          setPostSearchHasMore(false);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPostSearch(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSection, submittedSearchQuery, searchSort, searchSaleMode, isLoadingSearch, searchHasMore, searchResults]);

  const loadMorePostSearchSuggestions = useCallback(async () => {
    if (isLoadingPostSearch || isLoadingMorePostSearch || !postSearchHasMore) return;
    setIsLoadingMorePostSearch(true);
    const nextPage = postSearchPage + 1;
    try {
      const excludeIds = [
        ...searchResults.map((p) => p.id),
        ...postSearchSuggestions.map((p) => p.id),
      ];
      const relatedCats = Array.from(
        new Set(searchResults.map((p) => String(p.category || '').trim()).filter(Boolean))
      ).slice(0, 10);
      const res = await StudyCloudAPI.getMarketplacePostSearchSuggestions({
        excludeIds,
        categories: relatedCats,
        page: nextPage,
        limit: 16,
      });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map(mapApiRowToMarketplaceProduct);
        setPostSearchSuggestions((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
        });
        setPostSearchPage(nextPage);
        setPostSearchHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setPostSearchHasMore(false);
      }
    } catch {
      setPostSearchHasMore(false);
    } finally {
      setIsLoadingMorePostSearch(false);
    }
  }, [isLoadingPostSearch, isLoadingMorePostSearch, postSearchHasMore, postSearchPage, searchResults, postSearchSuggestions]);

  useEffect(() => {
    if (
      activeSection !== 'recherche' ||
      !postSearchSentinelRef.current ||
      !postSearchHasMore ||
      isLoadingPostSearch ||
      isLoadingMorePostSearch
    ) {
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMorePostSearchSuggestions();
      },
      { threshold: 0.1, rootMargin: '260px' }
    );
    obs.observe(postSearchSentinelRef.current);
    return () => obs.disconnect();
  }, [activeSection, postSearchHasMore, isLoadingPostSearch, isLoadingMorePostSearch, loadMorePostSearchSuggestions]);

  // Synchronisation avec isCartViewOpen
  useEffect(() => {
    if (isCartViewOpen) {
      setActiveSection('panier');
    } else if (activeSection === 'panier') {
      setActiveSection('accueil');
    }
  }, [isCartViewOpen]);

  const openCategoryFeedDirect = (
    catId: MarketCategoryId,
    origin: 'accueil' | 'split' | 'expanded_categories' = 'accueil',
    presetSubcategory = ''
  ) => {
    setActiveSection('categories');
    setIsCartViewOpen(false);
    setIsUtilityDrawerOpen(false);
    setIsSuggestOpen(false);
    setSelectedShop(null);
    setActiveCategory(catId);
    setActiveSubcategoryFilter(presetSubcategory);
    setCatFeedOrigin(origin);
    setCatViewMode('category_feed');
    setCatSearchQuery('');
    setIsCatSearchOpen(false);
    setCatFeedSearchQuery('');
    setIsCatFeedSearchOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Ouverture directe d'un produit depuis l'autocomplétion D1
  const handlePickSuggestedProduct = async (item: {
    id: string;
    title: string;
    price: any;
    promo_price?: any;
    currency?: string;
    image_url?: string;
    category?: string;
    seller_id?: string;
    shop_name?: string;
  }) => {
    setIsSuggestOpen(false);
    searchInputRef.current?.blur();
    try {
      const res = await StudyCloudAPI.getProductById(item.id);
      if (res?.success && res.data) {
        onSelectProduct(mapApiRowToMarketplaceProduct(res.data));
        return;
      }
    } catch {}
    onSelectProduct(
      mapApiRowToMarketplaceProduct({
        id: item.id,
        title: item.title,
        price: item.price,
        promo_price: item.promo_price,
        currency: item.currency || 'FCFA',
        category: item.category || '',
        seller_id: item.seller_id || '',
        shop_name: item.shop_name || '',
        image_urls_json: item.image_url ? JSON.stringify([item.image_url]) : '[]',
      })
    );
  };

  // Ouverture directe d'une catégorie ou sous-catégorie proposée par D1
  const handlePickSuggestedCategory = (cat: {
    id: string;
    slug: string;
    name: string;
    parent_id?: string;
    parent_name?: string;
    is_subcategory?: boolean;
  }) => {
    setIsSuggestOpen(false);
    searchInputRef.current?.blur();
    const targetId = cat.is_subcategory ? cat.parent_id || cat.slug || cat.id : cat.slug || cat.id;
    const matched = effectiveMarketCategories.find(
      (c) =>
        c.id === targetId ||
        c.id === cat.id ||
        c.id === cat.slug ||
        c.label.toLowerCase() === (cat.parent_name || cat.name).toLowerCase() ||
        c.shortLabel.toLowerCase() === (cat.parent_name || cat.name).toLowerCase()
    );
    if (matched) {
      openCategoryFeedDirect(
        matched.id,
        activeSection === 'accueil' ? 'accueil' : 'split',
        cat.is_subcategory ? cat.name : ''
      );
    } else {
      launchMarketplaceSearch(cat.name);
    }
  };

  const navigateSection = (section: MarketSection, presetCategory?: MarketCategoryId) => {
    setActiveSection(section);
    setIsCartViewOpen(section === 'panier');
    setIsUtilityDrawerOpen(false);
    setIsSuggestOpen(false);
    if (section === 'categories') {
      setCatViewMode('split');
      setActiveCategory(presetCategory ?? 'all');
      setActiveSubcategoryFilter('');
      setCatSearchQuery('');
      setIsCatSearchOpen(false);
      setCatFeedSearchQuery('');
      setIsCatFeedSearchOpen(false);
    }
    if (section === 'boutiques') {
      setShopViewMode('split');
      setShopInsideSearch('');
      setIsShopInsideSearchOpen(false);
    } else {
      setSelectedShop(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Favoris persistés localement
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('studycloud_market_wishlist');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('studycloud_market_wishlist', JSON.stringify(wishlistIds));
    } catch {}
  }, [wishlistIds]);

  // Synchronisation temps réel avec les favoris ajoutés depuis la fiche produit / produits similaires
  useEffect(() => {
    const syncWishlist = () => {
      try {
        const saved = localStorage.getItem('studycloud_market_wishlist');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setWishlistIds(parsed);
        }
      } catch {}
    };
    window.addEventListener('studycloud-wishlist-updated', syncWishlist);
    return () => window.removeEventListener('studycloud-wishlist-updated', syncWishlist);
  }, []);

  const toggleWishlist = (productId: string) => {
    const uid = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || 'anonymous';
    setWishlistIds((prev) => {
      const exists = prev.includes(productId);
      const next = exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      try {
        localStorage.setItem('studycloud_market_wishlist', JSON.stringify(next));
        window.dispatchEvent(new Event('studycloud-wishlist-updated'));
      } catch {}
      StudyCloudAPI.trackProductInteraction(uid, productId, exists ? 'unfavorite' : 'favorite').catch(() => {});
      return next;
    });
  };

  const getProductImage = (item: MarketplaceProductItem) =>
    item.imageUrls && item.imageUrls.length > 0 ? item.imageUrls[0] : item.imageUrl || '';

  // =========================================================================
  // CHARGEMENT EN DIRECT DEPUIS D1 — STRICTEMENT PAR MENU ACTIF + DÉFILEMENT PROGRESSIF
  // (Ne charge jamais les menus inactifs, et charge au fur et à mesure par pages de 16)
  // =========================================================================

  // 1) MENU CATÉGORIES (uniquement lorsque activeSection === 'categories')
  const [liveCatProducts, setLiveCatProducts] = useState<MarketplaceProductItem[]>([]);
  const [catPage, setCatPage] = useState(1);
  const [catHasMore, setCatHasMore] = useState(false);
  const [isLoadingCatProducts, setIsLoadingCatProducts] = useState(false);
  const [isLoadingMoreCatProducts, setIsLoadingMoreCatProducts] = useState(false);
  const catSentinelRef = useRef<HTMLDivElement | null>(null);

  const activeCategoryQueryLabel = useMemo(() => {
    if (activeSubcategoryFilter.trim()) return activeSubcategoryFilter.trim();
    if (activeCategory === 'all') return '';
    const cfg = effectiveMarketCategories.find((c) => c.id === activeCategory);
    return cfg?.label || '';
  }, [activeCategory, activeSubcategoryFilter, effectiveMarketCategories]);

  useEffect(() => {
    if (activeSection !== 'categories' || catViewMode === 'expanded_categories') return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setIsLoadingCatProducts(true);
      setCatPage(1);
      const qSearch = (catFeedSearchQuery.trim() || searchQuery.trim()) || undefined;
      StudyCloudAPI.getProducts({
        category: activeCategoryQueryLabel || undefined,
        search: qSearch,
        page: 1,
        limit: 16,
      })
        .then((res) => {
          if (!alive) return;
          if (res?.success && Array.isArray(res.data)) {
            setLiveCatProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
            setCatHasMore(Boolean(res.pagination?.hasMore));
          } else {
            setLiveCatProducts([]);
            setCatHasMore(false);
          }
        })
        .catch(() => {
          if (alive) {
            setLiveCatProducts([]);
            setCatHasMore(false);
          }
        })
        .finally(() => {
          if (alive) setIsLoadingCatProducts(false);
        });
    }, catFeedSearchQuery || searchQuery ? 200 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [activeSection, catViewMode, activeCategoryQueryLabel, catFeedSearchQuery, searchQuery]);

  const loadMoreCatProducts = useCallback(async () => {
    if (activeSection !== 'categories' || isLoadingCatProducts || isLoadingMoreCatProducts || !catHasMore) return;
    setIsLoadingMoreCatProducts(true);
    const nextPage = catPage + 1;
    try {
      const qSearch = (catFeedSearchQuery.trim() || searchQuery.trim()) || undefined;
      const res = await StudyCloudAPI.getProducts({
        category: activeCategoryQueryLabel || undefined,
        search: qSearch,
        page: nextPage,
        limit: 16,
      });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean);
        setLiveCatProducts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
        });
        setCatPage(nextPage);
        setCatHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setCatHasMore(false);
      }
    } catch {
      setCatHasMore(false);
    } finally {
      setIsLoadingMoreCatProducts(false);
    }
  }, [activeSection, isLoadingCatProducts, isLoadingMoreCatProducts, catHasMore, catPage, activeCategoryQueryLabel, catFeedSearchQuery, searchQuery]);

  useEffect(() => {
    if (activeSection !== 'categories' || !catSentinelRef.current || !catHasMore || isLoadingCatProducts || isLoadingMoreCatProducts) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMoreCatProducts();
      },
      { threshold: 0.1, rootMargin: '220px' }
    );
    obs.observe(catSentinelRef.current);
    return () => obs.disconnect();
  }, [activeSection, catHasMore, isLoadingCatProducts, isLoadingMoreCatProducts, loadMoreCatProducts]);

  // 2) MENU OFFRES (uniquement lorsque activeSection === 'offres')
  const [liveOfferProducts, setLiveOfferProducts] = useState<MarketplaceProductItem[]>([]);
  const [offerPage, setOfferPage] = useState(1);
  const [offerHasMore, setOfferHasMore] = useState(false);
  const [offerUsedStrictPromo, setOfferUsedStrictPromo] = useState(false);
  const [isLoadingOfferProducts, setIsLoadingOfferProducts] = useState(false);
  const [isLoadingMoreOfferProducts, setIsLoadingMoreOfferProducts] = useState(false);
  const offerSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeSection !== 'offres') return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      setIsLoadingOfferProducts(true);
      setOfferPage(1);
      try {
        const qSearch = searchQuery.trim() || undefined;
        let res = offerTab === 'all'
          ? await StudyCloudAPI.getProducts({ onlyOffers: true, search: qSearch, page: 1, limit: 16 }).catch(() => null)
          : null;
        let usedStrict = Boolean(res?.success && Array.isArray(res.data) && res.data.length > 0);
        if (!usedStrict) {
          res = await StudyCloudAPI.getProducts({ search: qSearch, page: 1, limit: 16 });
        }
        if (!alive) return;
        setOfferUsedStrictPromo(usedStrict);
        if (res?.success && Array.isArray(res.data)) {
          setLiveOfferProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
          setOfferHasMore(Boolean(res.pagination?.hasMore));
        } else {
          setLiveOfferProducts([]);
          setOfferHasMore(false);
        }
      } catch {
        if (alive) {
          setLiveOfferProducts([]);
          setOfferHasMore(false);
        }
      } finally {
        if (alive) setIsLoadingOfferProducts(false);
      }
    }, searchQuery ? 200 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [activeSection, offerTab, searchQuery]);

  const loadMoreOfferProducts = useCallback(async () => {
    if (activeSection !== 'offres' || isLoadingOfferProducts || isLoadingMoreOfferProducts || !offerHasMore) return;
    setIsLoadingMoreOfferProducts(true);
    const nextPage = offerPage + 1;
    try {
      const res = await StudyCloudAPI.getProducts({
        onlyOffers: offerUsedStrictPromo || undefined,
        search: searchQuery.trim() || undefined,
        page: nextPage,
        limit: 16,
      });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean);
        setLiveOfferProducts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
        });
        setOfferPage(nextPage);
        setOfferHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setOfferHasMore(false);
      }
    } catch {
      setOfferHasMore(false);
    } finally {
      setIsLoadingMoreOfferProducts(false);
    }
  }, [activeSection, isLoadingOfferProducts, isLoadingMoreOfferProducts, offerHasMore, offerPage, offerUsedStrictPromo, searchQuery]);

  useEffect(() => {
    if (activeSection !== 'offres' || !offerSentinelRef.current || !offerHasMore || isLoadingOfferProducts || isLoadingMoreOfferProducts) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMoreOfferProducts();
      },
      { threshold: 0.1, rootMargin: '220px' }
    );
    obs.observe(offerSentinelRef.current);
    return () => obs.disconnect();
  }, [activeSection, offerHasMore, isLoadingOfferProducts, isLoadingMoreOfferProducts, loadMoreOfferProducts]);

  // 3) MENU FAVORIS (uniquement lorsque activeSection === 'favoris')
  const [liveFavProducts, setLiveFavProducts] = useState<MarketplaceProductItem[]>([]);
  const [isLoadingFavProducts, setIsLoadingFavProducts] = useState(false);

  useEffect(() => {
    if (activeSection !== 'favoris') return;
    if (wishlistIds.length === 0) {
      setLiveFavProducts([]);
      setIsLoadingFavProducts(false);
      return;
    }
    let alive = true;
    setIsLoadingFavProducts(true);
    StudyCloudAPI.getProducts({ ids: wishlistIds, page: 1, limit: 48 })
      .then((res) => {
        if (!alive) return;
        if (res?.success && Array.isArray(res.data)) {
          setLiveFavProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
        } else {
          setLiveFavProducts([]);
        }
      })
      .catch(() => {
        if (alive) setLiveFavProducts([]);
      })
      .finally(() => {
        if (alive) setIsLoadingFavProducts(false);
      });
    return () => {
      alive = false;
    };
  }, [activeSection, wishlistIds]);

  // 4) MENU PANIER (uniquement lorsque activeSection === 'panier' — récupère tous les articles du panier depuis D1)
  const [liveCartProducts, setLiveCartProducts] = useState<MarketplaceProductItem[]>([]);
  useEffect(() => {
    if (activeSection !== 'panier') return;
    if (cartItemIds.length === 0) {
      setLiveCartProducts([]);
      return;
    }
    let alive = true;
    StudyCloudAPI.getProducts({ ids: cartItemIds, page: 1, limit: 48 })
      .then((res) => {
        if (alive && res?.success && Array.isArray(res.data)) {
          setLiveCartProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeSection, cartItemIds]);

  // 5) ANNUAIRE BOUTIQUES EN DIRECT D1 (uniquement lorsque activeSection === 'boutiques' && !selectedShop)
  type NormalizedShopEntry = {
    id: string;
    name: string;
    school?: string;
    filiere?: string;
    country?: string;
    city?: string;
    avatar?: string;
    shopCategory?: string;
    shopSpecialties?: string[];
    bannerUrl?: string;
    description?: string;
    hoursText?: string;
    termsOfSale?: string;
    returnPolicy?: string;
    themeAccent?: string;
    promoBannerText?: string;
    displayOrderMode?: string;
    bannerFitMode?: 'full' | 'reduced';
    bannerPosY?: number;
    isVerified: boolean;
    count: number;
    subscriberCount?: number;
    totalViews: number;
    isFollowed: boolean;
    products: MarketplaceProductItem[];
  };

  const mapApiShopToEntry = useCallback(
    (sh: any): NormalizedShopEntry => {
      let parsedHours = '';
      if (sh.hours_json) {
        try {
          const hObj = typeof sh.hours_json === 'string' ? JSON.parse(sh.hours_json) : sh.hours_json;
          parsedHours = String(hObj?.text || '').trim();
        } catch {}
      }
      const previews: MarketplaceProductItem[] = Array.isArray(sh.preview_products)
        ? sh.preview_products
            .map((p: any) =>
              mapApiRowToMarketplaceProduct({
                ...p,
                seller_id: sh.id,
                shop_name: sh.shop_name,
                shop_avatar_url: sh.shop_avatar_url,
              })
            )
            .filter(Boolean)
        : [];
      const parsedSpecs: string[] = Array.isArray(sh.shop_specialties)
        ? sh.shop_specialties.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 5)
        : typeof sh.shop_specialties_json === 'string'
        ? (() => {
            try {
              const p = JSON.parse(sh.shop_specialties_json);
              return Array.isArray(p) ? p.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 5) : [];
            } catch {
              return [];
            }
          })()
        : [];
      const fallbackSpecList =
        parsedSpecs.length > 0 ? parsedSpecs : sh.shop_category ? [String(sh.shop_category).trim()] : [];
      return {
        id: String(sh.id),
        name: String(sh.shop_name || 'Boutique StudyMarket'),
        school: sh.school || '',
        filiere: '',
        country: sh.country || "Côte d'Ivoire",
        city: sh.city || '',
        avatar: sh.shop_avatar_url || '',
        shopCategory: fallbackSpecList[0] || sh.shop_category || '',
        shopSpecialties: fallbackSpecList,
        bannerUrl: sh.shop_banner_url || '',
        description: sh.shop_description || '',
        hoursText: parsedHours,
        termsOfSale: sh.terms_of_sale || '',
        returnPolicy: sh.return_policy || '',
        themeAccent: sh.theme_accent || '#EA580C',
        promoBannerText: sh.promo_banner_text || '',
        displayOrderMode: sh.display_order_mode || 'newest',
        bannerFitMode: sh.banner_fit_mode === 'reduced' ? 'reduced' : 'full',
        bannerPosY: Number(sh.banner_pos_y ?? 50),
        isVerified: Number(sh.is_verified || 0) === 1,
        count: Number(sh.product_count || previews.length || 0),
        subscriberCount: Number(sh.subscriber_count || 0),
        totalViews: 0,
        isFollowed: followedSellerIds.includes(String(sh.id)),
        products: previews,
      };
    },
    [followedSellerIds]
  );

  const [liveDirectoryShops, setLiveDirectoryShops] = useState<NormalizedShopEntry[]>([]);
  const [shopsPage, setShopsPage] = useState(1);
  const [shopsHasMore, setShopsHasMore] = useState(false);
  const [isLoadingDirectoryShops, setIsLoadingDirectoryShops] = useState(false);
  const [isLoadingMoreDirectoryShops, setIsLoadingMoreDirectoryShops] = useState(false);
  const shopsSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeSection !== 'boutiques' || selectedShop) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setIsLoadingDirectoryShops(true);
      setShopsPage(1);
      StudyCloudAPI.getMarketplaceShops({
        search: shopSearch.trim() || undefined,
        page: 1,
        limit: 16,
      })
        .then((res) => {
          if (!alive) return;
          if (res?.success && Array.isArray(res.shops)) {
            setLiveDirectoryShops(res.shops.map(mapApiShopToEntry));
            setShopsHasMore(Boolean(res.pagination?.hasMore));
          } else {
            setLiveDirectoryShops([]);
            setShopsHasMore(false);
          }
        })
        .catch(() => {
          if (alive) {
            setLiveDirectoryShops([]);
            setShopsHasMore(false);
          }
        })
        .finally(() => {
          if (alive) setIsLoadingDirectoryShops(false);
        });
    }, shopSearch ? 220 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [activeSection, selectedShop, shopSearch, mapApiShopToEntry]);

  const loadMoreDirectoryShops = useCallback(async () => {
    if (activeSection !== 'boutiques' || selectedShop || isLoadingDirectoryShops || isLoadingMoreDirectoryShops || !shopsHasMore) return;
    setIsLoadingMoreDirectoryShops(true);
    const nextPage = shopsPage + 1;
    try {
      const res = await StudyCloudAPI.getMarketplaceShops({
        search: shopSearch.trim() || undefined,
        page: nextPage,
        limit: 16,
      });
      if (res?.success && Array.isArray(res.shops) && res.shops.length > 0) {
        const mapped = res.shops.map(mapApiShopToEntry);
        setLiveDirectoryShops((prev) => {
          const seen = new Set(prev.map((s) => s.id));
          return [...prev, ...mapped.filter((s) => !seen.has(s.id))];
        });
        setShopsPage(nextPage);
        setShopsHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setShopsHasMore(false);
      }
    } catch {
      setShopsHasMore(false);
    } finally {
      setIsLoadingMoreDirectoryShops(false);
    }
  }, [activeSection, selectedShop, isLoadingDirectoryShops, isLoadingMoreDirectoryShops, shopsHasMore, shopsPage, shopSearch, mapApiShopToEntry]);

  useEffect(() => {
    if (activeSection !== 'boutiques' || selectedShop || !shopsSentinelRef.current || !shopsHasMore || isLoadingDirectoryShops || isLoadingMoreDirectoryShops) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMoreDirectoryShops();
      },
      { threshold: 0.1, rootMargin: '220px' }
    );
    obs.observe(shopsSentinelRef.current);
    return () => obs.disconnect();
  }, [activeSection, selectedShop, shopsHasMore, isLoadingDirectoryShops, isLoadingMoreDirectoryShops, loadMoreDirectoryShops]);

  // 6) VITRINE BOUTIQUE OUVERTE EN DIRECT D1 (uniquement lorsque activeSection === 'boutiques' && selectedShop)
  const [selectedShopLiveProfile, setSelectedShopLiveProfile] = useState<any | null>(null);
  const [selectedShopProducts, setSelectedShopProducts] = useState<MarketplaceProductItem[]>([]);
  const [selectedShopPage, setSelectedShopPage] = useState(1);
  const [selectedShopHasMore, setSelectedShopHasMore] = useState(false);
  const [isLoadingSelectedShop, setIsLoadingSelectedShop] = useState(false);
  const [isLoadingMoreSelectedShop, setIsLoadingMoreSelectedShop] = useState(false);
  const selectedShopSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeSection !== 'boutiques' || !selectedShop?.id) {
      if (!selectedShop) {
        setSelectedShopLiveProfile(null);
        setSelectedShopProducts([]);
        setSelectedShopHasMore(false);
      }
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      setIsLoadingSelectedShop(true);
      setSelectedShopPage(1);
      Promise.all([
        StudyCloudAPI.getShopProfile(selectedShop.id).catch(() => null),
        StudyCloudAPI.getProducts({
          sellerId: selectedShop.id,
          search: shopInsideSearch.trim() || undefined,
          page: 1,
          limit: 16,
        }).catch(() => null),
      ])
        .then(([profRes, prodRes]) => {
          if (!alive) return;
          if (profRes?.success && profRes.data) {
            setSelectedShopLiveProfile(profRes.data);
          }
          if (prodRes?.success && Array.isArray(prodRes.data)) {
            setSelectedShopProducts(prodRes.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
            setSelectedShopHasMore(Boolean(prodRes.pagination?.hasMore));
          } else {
            setSelectedShopProducts([]);
            setSelectedShopHasMore(false);
          }
        })
        .finally(() => {
          if (alive) setIsLoadingSelectedShop(false);
        });
    }, shopInsideSearch ? 220 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [activeSection, selectedShop?.id, shopInsideSearch]);

  const loadMoreSelectedShopProducts = useCallback(async () => {
    if (activeSection !== 'boutiques' || !selectedShop?.id || isLoadingSelectedShop || isLoadingMoreSelectedShop || !selectedShopHasMore) return;
    setIsLoadingMoreSelectedShop(true);
    const nextPage = selectedShopPage + 1;
    try {
      const res = await StudyCloudAPI.getProducts({
        sellerId: selectedShop.id,
        search: shopInsideSearch.trim() || undefined,
        page: nextPage,
        limit: 16,
      });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean);
        setSelectedShopProducts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
        });
        setSelectedShopPage(nextPage);
        setSelectedShopHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setSelectedShopHasMore(false);
      }
    } catch {
      setSelectedShopHasMore(false);
    } finally {
      setIsLoadingMoreSelectedShop(false);
    }
  }, [activeSection, selectedShop?.id, isLoadingSelectedShop, isLoadingMoreSelectedShop, selectedShopHasMore, selectedShopPage, shopInsideSearch]);

  useEffect(() => {
    if (activeSection !== 'boutiques' || !selectedShop?.id || !selectedShopSentinelRef.current || !selectedShopHasMore || isLoadingSelectedShop || isLoadingMoreSelectedShop) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMoreSelectedShopProducts();
      },
      { threshold: 0.1, rootMargin: '220px' }
    );
    obs.observe(selectedShopSentinelRef.current);
    return () => obs.disconnect();
  }, [activeSection, selectedShop?.id, selectedShopHasMore, isLoadingSelectedShop, isLoadingMoreSelectedShop, loadMoreSelectedShopProducts]);

  // =========================================================================
  // PUBLICITÉS APPROUVÉES EN DIRECT DEPUIS D1 + SUIVI ANTI-FRAUDE
  // =========================================================================
  const [liveAds, setLiveAds] = useState<{
    sponsoredProducts: Record<
      string,
      {
        campaignId: string;
        sellerId: string;
        adFormat: string;
        badge: string;
        keywords: string[];
        targetCategory: string;
        priorityRank?: number;
        isFreePrivileged?: boolean;
      }
    >;
    carouselBanners: Array<{
      campaignId: string;
      sellerId: string;
      shopName: string;
      adFormat: 'carousel_banner' | 'flash_deal';
      targetScope: string;
      targetCategory: string;
      productId: string;
      productIds: string[];
      badge: string;
      title: string;
      subtitle: string;
      cta: string;
      image: string;
      theme: string;
      endDate: string;
      endAt?: string;
      flashDiscountPct: number;
      flashOriginalPrice: number;
      flashPromoPrice: number;
      isFreePrivileged?: boolean;
    }>;
    featuredShops: Array<{
      campaignId: string;
      sellerId: string;
      shopName: string;
      shopAvatar: string;
      shopBanner: string;
      shopCategory: string;
      shopSpecialties: string[];
      city: string;
      country: string;
      badge: string;
      title: string;
      subtitle: string;
      cta: string;
      image: string;
      theme: string;
      keywords: string[];
      isFreePrivileged?: boolean;
    }>;
    flashDealsHero: Array<{
      campaignId: string;
      sellerId: string;
      shopName: string;
      targetScope: string;
      targetCategory: string;
      productId: string;
      badge: string;
      title: string;
      subtitle: string;
      cta: string;
      image: string;
      endAt: string;
      discountPct: number;
      originalPrice: number;
      promoPrice: number;
      isFreePrivileged?: boolean;
    }>;
    flashDealProductIds: Record<
      string,
      {
        campaignId: string;
        promotionId?: string;
        discountPct: number;
        originalPrice: number;
        promoPrice: number;
        endDate: string;
        endAt?: string;
        badge: string;
      }
    >;
    featuredShopIds: Record<string, { campaignId: string; badge: string; priorityRank?: number; isFreePrivileged?: boolean }>;
  }>({
    sponsoredProducts: {},
    carouselBanners: [],
    featuredShops: [],
    flashDealsHero: [],
    flashDealProductIds: {},
    featuredShopIds: {},
  });

  const [activeFlashHeroIdx, setActiveFlashHeroIdx] = useState(0);
  const [liveNowMs, setLiveNowMs] = useState(() => Date.now());

  // Horloge temps réel (1s) uniquement lorsqu'il existe au moins une vraie Offre Flash active
  useEffect(() => {
    const hasLiveFlash =
      liveAds.flashDealsHero.length > 0 ||
      Object.keys(liveAds.flashDealProductIds).length > 0 ||
      liveAds.carouselBanners.some((b) => b.adFormat === 'flash_deal');
    if (!hasLiveFlash) return;
    const t = window.setInterval(() => setLiveNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [liveAds.flashDealsHero.length, liveAds.flashDealProductIds, liveAds.carouselBanners]);

  const computeRealRemaining = useCallback((endAtIso?: string) => {
    if (!endAtIso) return null;
    const targetMs = Date.parse(endAtIso.length <= 10 ? `${endAtIso}T23:59:59Z` : endAtIso);
    if (!Number.isFinite(targetMs)) return null;
    const diff = Math.max(0, targetMs - liveNowMs);
    if (diff <= 0) return { days: 0, hours: 0, mins: 0, secs: 0, expired: true, shortLabel: 'Terminée' };
    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const shortLabel =
      days > 0
        ? `${days}j ${String(hours).padStart(2, '0')}h`
        : hours > 0
        ? `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`
        : `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
    return { days, hours, mins, secs, expired: false, shortLabel };
  }, [liveNowMs]);

  const trackedAdEventsRef = useRef<Set<string>>(new Set());
  const trackAdEvent = useCallback(
    (campaignId: string, eventType: 'impression' | 'click' | 'add_to_cart' | 'cliptok', productId = '', placement = 'accueil') => {
      if (!campaignId) return;
      const dedupeKey = `${campaignId}:${eventType}:${productId}`;
      if (eventType === 'impression' && trackedAdEventsRef.current.has(dedupeKey)) return;
      if (eventType === 'impression') trackedAdEventsRef.current.add(dedupeKey);
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('sc_auth_token') || '' : '';
      const base = getWorkerApiUrl().replace(/\/+$/, '');
      fetch(`${base}/api/marketplace/ads/track`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ campaignId, eventType, productId, placement }),
      }).catch(() => {});
    },
    []
  );

  const fetchLiveMarketplaceAds = useCallback(async () => {
    try {
      const base = getWorkerApiUrl().replace(/\/+$/, '');
      const res = await fetch(`${base}/api/marketplace/active-ads?_t=${Date.now()}`);
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json && json.success) {
        setLiveAds({
          sponsoredProducts: json.sponsoredProducts || {},
          carouselBanners: Array.isArray(json.carouselBanners) ? json.carouselBanners : [],
          featuredShops: Array.isArray(json.featuredShops) ? json.featuredShops : [],
          flashDealsHero: Array.isArray(json.flashDealsHero) ? json.flashDealsHero : [],
          flashDealProductIds: json.flashDealProductIds || {},
          featuredShopIds: json.featuredShopIds || {},
        });
      }
    } catch {
      // Non-bloquant
    }
  }, []);

  useEffect(() => {
    fetchLiveMarketplaceAds();
    const onAdsUpdated = () => fetchLiveMarketplaceAds();
    window.addEventListener('studycloud_marketplace_ads_updated', onAdsUpdated);
    return () => window.removeEventListener('studycloud_marketplace_ads_updated', onAdsUpdated);
  }, [fetchLiveMarketplaceAds]);

  // Enregistrer 1 impression unique pour les bannières et produits sponsorisés visibles dans la section active
  useEffect(() => {
    if (activeSection === 'accueil' || activeSection === 'categories') {
      liveAds.carouselBanners.slice(0, 6).forEach((b) => {
        trackAdEvent(b.campaignId, 'impression', b.productId || '', activeSection);
      });
    }
    if (activeSection === 'boutiques') {
      liveAds.featuredShops.slice(0, 6).forEach((sh) => {
        trackAdEvent(sh.campaignId, 'impression', '', 'boutiques');
      });
    }
    if (activeSection === 'offres') {
      liveAds.flashDealsHero.slice(0, 4).forEach((fh) => {
        trackAdEvent(fh.campaignId, 'impression', fh.productId || '', 'offres');
      });
    }
    const visibleSponsored = productsList
      .filter((p) => Boolean(liveAds.sponsoredProducts[p.id]))
      .slice(0, 12);
    visibleSponsored.forEach((p) => {
      const sp = liveAds.sponsoredProducts[p.id];
      if (sp?.campaignId) trackAdEvent(sp.campaignId, 'impression', p.id, activeSection);
    });
  }, [activeSection, liveAds, productsList, trackAdEvent]);

  // Boutiques réelles : source D1 directe — Priorité stricte : Payantes (0) -> Privilège gratuites (1) -> Organiques (2)
  const shopsList = useMemo<NormalizedShopEntry[]>(() => {
    const getShopRank = (id: string) => {
      const f = liveAds.featuredShopIds[id];
      if (!f) return 2;
      return f.isFreePrivileged || f.priorityRank === 1 ? 1 : 0;
    };
    const sortWithFeatured = (list: NormalizedShopEntry[]) =>
      [...list].sort((a, b) => getShopRank(a.id) - getShopRank(b.id));
    if (liveDirectoryShops.length > 0) {
      return sortWithFeatured(
        liveDirectoryShops.map((sh) => ({
          ...sh,
          isFollowed: followedSellerIds.includes(sh.id),
        }))
      );
    }
    const map = new Map<string, NormalizedShopEntry>();
    productsList.forEach((p) => {
      const sId = String(p.sellerId || p.seller_id || p.sellerName || 'boutique');
      const sName = p.shop_name || p.sellerName || p.seller_name || 'Boutique StudyCloud';
      let parsedHours = '';
      if (p.shop_hours_json) {
        try {
          const hObj = JSON.parse(p.shop_hours_json);
          parsedHours = String(hObj?.text || '').trim();
        } catch {}
      }
      const existing = map.get(sId);
      if (existing) {
        existing.count += 1;
        existing.totalViews += p.views || 0;
        existing.products.push(p);
        if (!existing.shopCategory && p.shop_category) existing.shopCategory = p.shop_category;
        if (!existing.bannerUrl && p.shop_banner_url) existing.bannerUrl = p.shop_banner_url;
        if (!existing.description && p.shop_description) existing.description = p.shop_description;
        if (!existing.city && p.shop_city) existing.city = p.shop_city;
        if (!existing.hoursText && parsedHours) existing.hoursText = parsedHours;
        if (!existing.termsOfSale && p.shop_terms_of_sale) existing.termsOfSale = p.shop_terms_of_sale;
        if (!existing.returnPolicy && p.shop_return_policy) existing.returnPolicy = p.shop_return_policy;
        if (!existing.promoBannerText && p.shop_promo_banner_text) existing.promoBannerText = p.shop_promo_banner_text;
        if (p.shop_theme_accent && p.shop_theme_accent !== '#f97316') existing.themeAccent = p.shop_theme_accent;
        if (p.shop_banner_fit_mode) existing.bannerFitMode = p.shop_banner_fit_mode === 'reduced' ? 'reduced' : 'full';
        if (p.shop_banner_pos_y !== undefined) existing.bannerPosY = Number(p.shop_banner_pos_y);
        if (Number(p.shop_is_verified || 0) === 1) existing.isVerified = true;
      } else {
        map.set(sId, {
          id: sId,
          name: sName,
          school: p.sellerSchool || p.seller_school,
          filiere: p.sellerFiliere || p.seller_filiere,
          country: p.shop_country || p.sellerCountry || p.seller_country,
          city: p.shop_city || '',
          avatar: p.shop_avatar_url || p.sellerAvatarUrl || p.seller_avatar_url,
          shopCategory: p.shop_category || '',
          bannerUrl: p.shop_banner_url || '',
          description: p.shop_description || '',
          hoursText: parsedHours,
          termsOfSale: p.shop_terms_of_sale || '',
          returnPolicy: p.shop_return_policy || '',
          themeAccent: p.shop_theme_accent || '#f97316',
          promoBannerText: p.shop_promo_banner_text || '',
          displayOrderMode: p.shop_display_order_mode || 'newest',
          bannerFitMode: p.shop_banner_fit_mode === 'reduced' ? 'reduced' : 'full',
          bannerPosY: Number(p.shop_banner_pos_y ?? 50),
          isVerified: Number(p.shop_is_verified || 0) === 1,
          count: 1,
          totalViews: p.views || 0,
          isFollowed: followedSellerIds.includes(sId),
          products: [p],
        });
      }
    });
    return sortWithFeatured(Array.from(map.values()).sort((a, b) => b.count - a.count));
  }, [liveDirectoryShops, productsList, followedSellerIds, liveAds.featuredShopIds]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    effectiveMarketCategories.forEach((cat) => {
      counts[cat.id] = productsList.filter((p) => matchesEffectiveCategory(p, cat.id)).length;
    });
    return counts;
  }, [productsList, effectiveMarketCategories]);

  // Filtre mode de vente (Détail / En gros) appliqué à l'Accueil sans filtrer pendant la saisie dans le champ de recherche
  const searchedProducts = useMemo(() => {
    let base = productsList;
    if (saleModeFilter === 'wholesale') {
      base = base.filter(
        (item) =>
          item.sale_mode === 'wholesale_only' ||
          item.sale_mode === 'normal_with_wholesale' ||
          (Array.isArray(item.wholesale_params) && item.wholesale_params.length > 0) ||
          Number(item.wholesale_price || 0) > 0
      );
    } else if (saleModeFilter === 'retail') {
      base = base.filter((item) => item.sale_mode !== 'wholesale_only');
    }
    return base;
  }, [productsList, saleModeFilter]);

  const applySaleModeFilter = (list: MarketplaceProductItem[]): MarketplaceProductItem[] => {
    if (saleModeFilter === 'wholesale') {
      return list.filter(
        (item) =>
          item.sale_mode === 'wholesale_only' ||
          item.sale_mode === 'normal_with_wholesale' ||
          (Array.isArray(item.wholesale_params) && item.wholesale_params.length > 0) ||
          Number(item.wholesale_price || 0) > 0
      );
    }
    if (saleModeFilter === 'retail') {
      return list.filter((item) => item.sale_mode !== 'wholesale_only');
    }
    return list;
  };

  const getSponsoredProductRank = useCallback(
    (item: MarketplaceProductItem): number => {
      const sp = liveAds.sponsoredProducts[item.id];
      if (sp) return sp.isFreePrivileged || sp.priorityRank === 1 ? 1 : 0;
      if (item.isBoosted || item.is_boosted) return 0;
      return 2;
    },
    [liveAds.sponsoredProducts]
  );

  const sortProducts = (list: MarketplaceProductItem[]): MarketplaceProductItem[] => {
    const copy = [...list];
    if (sortMode === 'price_asc') {
      return copy.sort((a, b) => (parseNumericPrice(a.price) ?? 999999999) - (parseNumericPrice(b.price) ?? 999999999));
    }
    if (sortMode === 'price_desc') {
      return copy.sort((a, b) => (parseNumericPrice(b.price) ?? 0) - (parseNumericPrice(a.price) ?? 0));
    }
    if (sortMode === 'popular') {
      return copy.sort((a, b) => (b.views || 0) + (b.sales || 0) * 5 - ((a.views || 0) + (a.sales || 0) * 5));
    }
    // Priorité stricte : Campagnes payantes (0) -> Comptes privilège gratuits (1) -> Organiques (2)
    return copy.sort((a, b) => getSponsoredProductRank(a) - getSponsoredProductRank(b));
  };

  const homeProducts = useMemo(() => sortProducts(searchedProducts), [searchedProducts, sortMode, getSponsoredProductRank]);

  // Menu Catégories : alimenté 100 % en direct par Cloudflare D1 (paginé au défilement)
  const categoryProducts = useMemo(
    () => sortProducts(applySaleModeFilter(liveCatProducts)),
    [liveCatProducts, saleModeFilter, sortMode, getSponsoredProductRank]
  );

  // Menu Offres : alimenté 100 % en direct par Cloudflare D1 (paginé au défilement)
  const offerProducts = useMemo(() => {
    let base = [...applySaleModeFilter(liveOfferProducts)];
    if (offerTab === 'wholesale') {
      base = base.filter(
        (p) =>
          p.sale_mode === 'wholesale_only' ||
          p.sale_mode === 'normal_with_wholesale' ||
          (Array.isArray(p.wholesale_params) && p.wholesale_params.length > 0) ||
          Number(p.wholesale_price || 0) > 0
      );
    } else if (offerTab === 'boosted') {
      const boosted = base.filter((p) => p.isBoosted || p.is_boosted || Boolean(liveAds.sponsoredProducts[p.id]));
      base = boosted.length > 0 ? boosted : base;
    } else if (offerTab === 'budget') {
      base.sort((a, b) => (parseNumericPrice(a.price) ?? 999999999) - (parseNumericPrice(b.price) ?? 999999999));
      return base;
    } else if (offerTab === 'recent') {
      return base;
    }
    return sortProducts(base);
  }, [liveOfferProducts, offerTab, saleModeFilter, sortMode, liveAds.sponsoredProducts, getSponsoredProductRank]);

  // Menu Favoris : alimenté 100 % en direct par Cloudflare D1
  const wishlistProducts = useMemo(
    () => sortProducts(applySaleModeFilter(liveFavProducts.filter((p) => wishlistIds.includes(p.id)))),
    [liveFavProducts, wishlistIds, saleModeFilter, sortMode, getSponsoredProductRank]
  );

  // Menu Panier : fusionne D1 direct + cache courant pour ne jamais perdre un article d'une autre page
  const cartProducts = useMemo(() => {
    const byId = new Map<string, MarketplaceProductItem>();
    for (const p of productsList) {
      if (cartItemIds.includes(p.id)) byId.set(p.id, p);
    }
    for (const p of liveCartProducts) {
      if (cartItemIds.includes(p.id)) byId.set(p.id, p);
    }
    return Array.from(byId.values());
  }, [productsList, liveCartProducts, cartItemIds]);

  const activeSectionLoading =
    (activeSection === 'accueil' && (isLoadingProducts || isLoadingMoreProducts)) ||
    (activeSection === 'categories' && (isLoadingCatProducts || isLoadingMoreCatProducts)) ||
    (activeSection === 'offres' && (isLoadingOfferProducts || isLoadingMoreOfferProducts)) ||
    (activeSection === 'favoris' && isLoadingFavProducts) ||
    (activeSection === 'boutiques' && !selectedShop && (isLoadingDirectoryShops || isLoadingMoreDirectoryShops)) ||
    (activeSection === 'boutiques' && Boolean(selectedShop) && (isLoadingSelectedShop || isLoadingMoreSelectedShop)) ||
    (activeSection === 'recherche' && (isLoadingSearch || isLoadingMoreSearch || isLoadingPostSearch || isLoadingMorePostSearch));

  const cartEstimatedTotal = useMemo(() => {
    return cartProducts.reduce((acc, item) => {
      const info = getProductCardDkdSummary(item);
      const unitP = info.displayPriceNum || parseNumericPrice(item.price) || 0;
      const qty = info.saleMode === 'wholesale_only' ? Math.max(1, info.wholesaleMinOrder) : 1;
      return acc + unitP * qty;
    }, 0);
  }, [cartProducts]);

  const handleOrderAllCartItems = async () => {
    if (cartProducts.length === 0 || isOrderingAllCart) return;
    setIsOrderingAllCart(true);
    setOrderFeedbackBanner(null);
    try {
      if (onOrderCartProducts) {
        const res = await onOrderCartProducts(cartProducts);
        if (res.openedModal) {
          return;
        }
        if (res.success) {
          setOrderFeedbackBanner({
            type: 'success',
            text: `${res.count} commande${res.count > 1 ? 's' : ''} enregistrée${res.count > 1 ? 's' : ''} ! Suivez leur confirmation ici.`,
          });
          navigateSection('commandes');
          window.setTimeout(() => setOrderFeedbackBanner(null), 4500);
        } else {
          setOrderFeedbackBanner({ type: 'error', text: res.error || 'Connexion requise pour commander.' });
          window.setTimeout(() => setOrderFeedbackBanner(null), 4000);
        }
      } else {
        onOrderProduct(cartProducts[0]);
      }
    } finally {
      setIsOrderingAllCart(false);
    }
  };

  const featuredProducts = useMemo(() => {
    const boostedFirst = [...searchedProducts].sort((a, b) => getSponsoredProductRank(a) - getSponsoredProductRank(b));
    return boostedFirst.slice(0, 2);
  }, [searchedProducts, getSponsoredProductRank]);

  const pad2 = (n: number) => String(n).padStart(2, '0');

  // =========================================================================
  // CARTE PRODUIT VERTICALE MODERNE (Style Loportunité + StudyCloud Orange)
  // =========================================================================
  const renderProductCard = (item: MarketplaceProductItem, idx: number, showFlashSplit = false) => {
    const imgUrl = getProductImage(item);
    const isInCart = cartItemIds.includes(item.id);
    const isFav = wishlistIds.includes(item.id);
    const realPromo = getRealProductPromo(item);
    const oldPrice = realPromo?.oldPriceText || null;
    const isOutOfStock = item.stock_qty !== undefined && Number(item.stock_qty) <= 0;
    const hasVideo = Boolean(item.video_url && item.video_url.trim());
    const realReviewsCount = Number(item.reviews_count || 0);
    const realAvgRating = Number(item.avg_rating || 0);
    const sellerName = item.sellerName || item.seller_name || 'Boutique StudyCloud';
    const sellerId = String(item.sellerId || item.seller_id || sellerName);
    const dkdInfo = getProductCardDkdSummary(item);
    const currSym = getCurrencySymbol(item.currency);
    const showUnitSuffix = dkdInfo.saleMode === 'wholesale_only' || (dkdInfo.unitName && dkdInfo.unitName !== 'Pièce');

    const activeSponsor = liveAds.sponsoredProducts[item.id];
    const activeFlash = liveAds.flashDealProductIds[item.id];
    const isSponsoredItem = Boolean(activeSponsor || item.isBoosted || item.is_boosted);

    return (
      <div
        key={item.id}
        onClick={() => {
          const uid = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || 'anonymous';
          StudyCloudAPI.trackProductInteraction(uid, item.id, 'click').catch(() => {});
          if (activeSponsor?.campaignId) {
            trackAdEvent(activeSponsor.campaignId, 'click', item.id, activeSection);
          }
          onSelectProduct(item);
        }}
        style={{ animationDelay: `${Math.min(idx % 12, 10) * 50}ms` }}
        className="market-card-reveal group bg-[#FFFFFF] dark:bg-[#131926] rounded-xl border border-stone-200/75 dark:border-slate-800 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.06)] hover:shadow-[0_10px_24px_-10px_rgba(0,0,0,0.14)] hover:border-stone-300 dark:hover:border-slate-600 hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between overflow-hidden cursor-pointer"
      >
        <div>
          {/* Zone image studio neutre avec badge promo RÉEL + étiquette + mode de vente DKD-MARKET */}
          <div className="relative h-36 sm:h-44 bg-[#F5F4F2] dark:bg-[#1a2233] border-b border-stone-100 dark:border-slate-800 pt-6 pb-2 px-2.5 sm:pt-7 sm:pb-2.5 sm:px-3 flex items-center justify-center overflow-hidden">
            <div className="absolute top-1 left-1 z-10 flex flex-col items-start gap-1 max-w-[78%]">
              {activeFlash ? (
                <div className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded bg-gradient-to-r from-orange-600 to-rose-600 text-white text-[8px] sm:text-[8.5px] font-black uppercase tracking-wide shadow-2xs">
                  <span>{activeFlash.discountPct > 0 ? `FLASH -${activeFlash.discountPct}%` : activeFlash.badge || 'OFFRE FLASH'}</span>
                  {(() => {
                    const rem = computeRealRemaining(activeFlash.endAt || activeFlash.endDate);
                    return rem && !rem.expired ? (
                      <span className="px-1 py-[1px] rounded bg-black/30 text-[7.5px] font-mono tabular-nums">
                        {rem.shortLabel}
                      </span>
                    ) : null;
                  })()}
                </div>
              ) : isSponsoredItem ? (
                <div className="inline-flex items-center px-1.5 py-[2px] rounded bg-slate-900/90 dark:bg-slate-800 text-white text-[8px] font-bold uppercase tracking-wider border border-white/15 shadow-2xs">
                  Sponsorisé
                </div>
              ) : null}
              {realPromo && !activeFlash && (
                <div className="inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded bg-rose-600 text-white shadow-2xs">
                  <span className="text-[8.5px] sm:text-[9.5px] font-black leading-none">
                    -{realPromo.discountPct} %
                  </span>
                </div>
              )}
              {item.product_label && (
                <div className="inline-flex items-center px-1.5 py-[2px] rounded bg-[#FF6B00] text-white text-[8px] font-black leading-none shadow-2xs truncate max-w-full">
                  {item.product_label}
                </div>
              )}
              {hasVideo && (
                <div
                  className="inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded bg-black/75 text-white text-[8px] font-extrabold backdrop-blur-xs"
                  title="Vidéo de démonstration disponible"
                >
                  <Video className="w-2.5 h-2.5 text-orange-400" />
                  <span>Vidéo</span>
                </div>
              )}
            </div>

            {isOutOfStock ? (
              <div className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[8.5px] font-black uppercase">
                Rupture
              </div>
            ) : dkdInfo.saleMode === 'wholesale_only' ? (
              <div className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded bg-red-600 text-white text-[8px] font-black uppercase tracking-wide shadow-2xs">
                EN GROS{dkdInfo.wholesaleMinOrder > 1 ? ` · Min ${dkdInfo.wholesaleMinOrder}` : ''}
              </div>
            ) : dkdInfo.saleMode === 'normal_with_wholesale' ? (
              <div className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded bg-blue-600/95 text-white text-[8px] font-black shadow-2xs">
                Détail &amp; Gros
              </div>
            ) : null}

            {/* Bouton Cœur Favoris */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleWishlist(item.id);
              }}
              className="absolute top-1.5 right-1.5 z-10 w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#FFFFFF]/95 dark:bg-[#232d42] border border-stone-200/80 dark:border-slate-700 shadow-2xs flex items-center justify-center text-stone-500 hover:text-stone-950 transition cursor-pointer"
              title={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            >
              <Heart className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>

            {/* Photo produit à apparition progressive */}
            {imgUrl ? (
              <ProgressiveProductImage
                src={imgUrl}
                alt={item.title}
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <Package className="w-10 h-10 text-stone-300 dark:text-slate-600" />
            )}

            {/* Bouton Panier compact — vert léger lorsqu'ajouté au panier */}
            <button
              type="button"
              disabled={isOutOfStock && !isInCart}
              onClick={(e) => {
                e.stopPropagation();
                if (isOutOfStock && !isInCart) return;
                onToggleCartItem(item.id, item.title);
              }}
              className={`absolute bottom-2 right-2 z-10 w-8 h-8 rounded-lg flex items-center justify-center shadow-sm transition-all cursor-pointer active:scale-90 disabled:opacity-45 disabled:cursor-not-allowed ${
                isInCart
                  ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300/90 dark:border-emerald-500/40'
                  : 'bg-[#FFFFFF]/95 dark:bg-[#131926] border border-stone-200/90 dark:border-slate-700 text-stone-900 dark:text-white hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300'
              }`}
              title={isOutOfStock && !isInCart ? 'Rupture de stock' : isInCart ? 'Retirer du panier' : 'Ajouter au panier'}
            >
              {isInCart ? <Check className="w-4 h-4 stroke-[2.6]" /> : <ShoppingCart className="w-3.5 h-3.5 stroke-[2.1]" />}
            </button>
          </div>

          {/* Détails texte sobres en noir/gris professionnel (lignes logo boutique en bleu uniquement) */}
          <div className="p-2.5 sm:p-3 space-y-1">
            <h3
              className="text-xs sm:text-[13.5px] font-bold text-stone-950 dark:text-white line-clamp-2 leading-snug min-h-[34px] sm:min-h-[38px]"
              title={item.title}
            >
              {item.title}
            </h3>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedShop({ id: sellerId, name: sellerName });
                navigateSection('boutiques');
              }}
              className="inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-medium text-stone-500 dark:text-slate-400 hover:text-stone-950 dark:hover:text-white truncate max-w-full text-left cursor-pointer"
              title={`Visiter la boutique ${sellerName}`}
            >
              <Store className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="truncate">{sellerName}</span>
            </button>

            <div className="flex items-center gap-1 pt-0.5">
              {realReviewsCount > 0 ? (
                <>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-3 h-3 ${s <= Math.round(realAvgRating) ? 'fill-amber-400 text-amber-400' : 'text-stone-300 dark:text-slate-600'}`}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] font-semibold text-stone-500 dark:text-slate-400">
                    {realAvgRating.toFixed(1)} ({realReviewsCount})
                  </span>
                </>
              ) : (
                <span className="text-[10px] font-medium text-stone-400">
                  {item.views ? `${item.views} vue${item.views > 1 ? 's' : ''}` : 'Nouveau'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Prix en NOIR franc + Unité + Indicateur Gros + Couleurs configurées */}
        <div className="px-2 sm:px-3 pb-2.5 sm:pb-3 pt-0 space-y-1.5">
          <div>
            <div className="flex items-baseline gap-1 flex-wrap">
              <span className="text-sm sm:text-base font-black text-stone-950 dark:text-white">
                {item.price}
              </span>
              {showUnitSuffix && (
                <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400">
                  /{dkdInfo.unitAbbr}
                </span>
              )}
              {oldPrice && dkdInfo.saleMode !== 'wholesale_only' && (
                <span className="text-[10px] sm:text-[11px] text-stone-400 line-through font-medium">
                  {oldPrice}
                </span>
              )}
            </div>

            {dkdInfo.saleMode === 'normal_with_wholesale' && dkdInfo.wholesaleMinPrice > 0 && (
              <div className="text-[10px] font-extrabold text-blue-600 dark:text-blue-400 truncate mt-0.5">
                Gros dès {dkdInfo.wholesaleMinPrice.toLocaleString('fr-FR')} {currSym}/{dkdInfo.wholesaleUnitAbbr}
                {dkdInfo.wholesaleMinOrder > 1 ? ` (min. ${dkdInfo.wholesaleMinOrder})` : ''}
              </div>
            )}

            {dkdInfo.saleMode === 'wholesale_only' && (
              <div className="text-[10px] font-extrabold text-red-600 dark:text-red-400 truncate mt-0.5">
                Min. {dkdInfo.wholesaleMinOrder} {dkdInfo.wholesaleUnitAbbr}
                {dkdInfo.hasTiers ? ' · Paliers dégressifs' : ''}
              </div>
            )}

            {(dkdInfo.colors.length > 0 || dkdInfo.sizesCount > 0) && (
              <div className="flex items-center gap-1 mt-1 flex-wrap">
                {dkdInfo.colors.slice(0, 5).map((c) => (
                  <span
                    key={c.name}
                    title={c.name}
                    className="w-3 h-3 rounded-full border border-black/20 dark:border-white/25 shrink-0"
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
                {dkdInfo.colors.length > 5 && (
                  <span className="text-[9px] font-bold text-stone-500 dark:text-slate-400">
                    +{dkdInfo.colors.length - 5}
                  </span>
                )}
                {dkdInfo.sizesCount > 0 && (
                  <span className="text-[9px] font-bold px-1.5 py-[1px] rounded bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300">
                    {dkdInfo.sizesCount} taille{dkdInfo.sizesCount > 1 ? 's' : ''}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {onOpenClipTok && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenClipTok({
                    targetUserId: sellerId,
                    targetName: sellerName,
                    targetAvatar: item.sellerAvatarUrl || item.seller_avatar_url,
                    targetPhone: item.sellerPhone || item.seller_phone,
                    targetRole: 'boutique',
                    product: item,
                  });
                }}
                className="py-2 px-1.5 sm:px-2.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#192233] hover:border-purple-400 dark:hover:border-purple-500 text-stone-900 dark:text-white font-bold text-[10px] sm:text-[11.5px] active:scale-[0.98] transition-colors cursor-pointer flex items-center justify-center gap-1 shrink-0"
                title={`Discuter avec ${sellerName} sur ClipTok`}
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
              className="flex-1 min-w-0 py-2 px-2 sm:px-3 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] text-white font-bold text-[10.5px] sm:text-xs active:scale-[0.98] transition-colors cursor-pointer flex items-center justify-center gap-1"
            >
              <span className="truncate">Commander</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Liste 100 % réelle des cartes publicitaires (uniquement campagnes D1 actives — payantes en premier, privilège gratuites en dernier)
  // S'il n'y a aucune campagne active, retourne [] (rien ne s'affiche ni ne défile)
  const promoCards = useMemo(() => {
    type PromoCardEntry = {
      id: string;
      badge: string;
      title: string;
      subtitle: string;
      cta: string;
      image?: string;
      variant: 'hero' | 'amber' | 'flash' | 'terracotta' | 'dark' | 'boosted';
      priorityRank: number;
      onClick: () => void;
    };

    const mapThemeToVariant = (theme: string, isFlash: boolean): PromoCardEntry['variant'] => {
      if (isFlash || theme === 'flash') return 'flash';
      if (theme === 'orange') return 'boosted';
      if (theme === 'amber') return 'amber';
      if (theme === 'slate') return 'terracotta';
      return 'dark';
    };

    const realDbBanners: PromoCardEntry[] = liveAds.carouselBanners
      .filter((b) => {
        if (b.adFormat === 'flash_deal') {
          const rem = computeRealRemaining(b.endAt || b.endDate);
          if (rem?.expired) return false;
        }
        return true;
      })
      .map((b) => {
        const rem = b.adFormat === 'flash_deal' ? computeRealRemaining(b.endAt || b.endDate) : null;
        return {
          id: `live-ad-banner-${b.campaignId}`,
          badge:
            b.adFormat === 'flash_deal'
              ? `${b.badge || 'VENTE FLASH'}${rem && !rem.expired ? ` · ${rem.shortLabel}` : ''}`
              : b.badge || 'SPONSORISÉ',
          title: b.title,
          subtitle: b.subtitle,
          cta: b.cta || 'Découvrir',
          image: b.image || undefined,
          variant: mapThemeToVariant(b.theme, b.adFormat === 'flash_deal'),
          priorityRank: b.isFreePrivileged ? 1 : 0,
          onClick: async () => {
            trackAdEvent(b.campaignId, 'click', b.productId || '', activeSection);
            if (b.targetScope === 'category' && b.targetCategory) {
              openCategoryFeedDirect(b.targetCategory, activeSection === 'categories' ? 'split' : 'accueil');
              return;
            }
            if (b.targetScope === 'shop' || b.targetScope === 'all_shop_products') {
              setSelectedShop({ id: b.sellerId, name: b.shopName });
              setShopInsideSearch('');
              setIsShopInsideSearchOpen(false);
              navigateSection('boutiques');
              return;
            }
            if (b.productId) {
              const foundLocal = productsList.find((p) => p.id === b.productId);
              if (foundLocal) {
                onSelectProduct(foundLocal);
                return;
              }
              try {
                const detailRes = await StudyCloudAPI.getProductById(b.productId);
                const rawProd = detailRes?.data || (detailRes as any)?.product;
                if (detailRes?.success && rawProd) {
                  onSelectProduct(mapApiRowToMarketplaceProduct(rawProd));
                  return;
                }
              } catch {}
            }
            setSelectedShop({ id: b.sellerId, name: b.shopName });
            navigateSection('boutiques');
          },
        };
      });

    const boostedAds: PromoCardEntry[] = productsList
      .filter((p) => Boolean(liveAds.sponsoredProducts[p.id]) && getProductImage(p))
      .filter((p) => !liveAds.carouselBanners.some((b) => b.productId === p.id))
      .sort((a, b) => getSponsoredProductRank(a) - getSponsoredProductRank(b))
      .slice(0, 6)
      .map((p) => {
        const sp = liveAds.sponsoredProducts[p.id];
        return {
          id: `ad-boost-${p.id}`,
          badge: sp?.badge || 'SPONSORISÉ',
          title: p.title,
          subtitle: `${p.price} • ${p.sellerName || p.seller_name || 'Boutique'}`,
          cta: 'Voir le produit',
          image: getProductImage(p),
          variant: 'boosted' as const,
          priorityRank: sp?.isFreePrivileged || sp?.priorityRank === 1 ? 1 : 0,
          onClick: () => {
            if (sp?.campaignId) trackAdEvent(sp.campaignId, 'click', p.id, activeSection);
            onSelectProduct(p);
          },
        };
      });

    // Strict : toutes les campagnes payantes (priorityRank=0) AVANT les campagnes privilège gratuites (priorityRank=1)
    return [...realDbBanners, ...boostedAds].sort((a, b) => a.priorityRank - b.priorityRank);
  }, [
    productsList,
    liveAds.carouselBanners,
    liveAds.sponsoredProducts,
    activeSection,
    trackAdEvent,
    computeRealRemaining,
    getSponsoredProductRank,
  ]);

  // Helper de correspondance Boutique <-> Spécialité (supporte les 5 spécialités D1 d'une boutique !)
  const shopMatchesSpecialty = (shop: (typeof shopsList)[number], specId: ShopSpecialtyId): boolean => {
    if (specId === 'all') return true;
    const spec = effectiveShopSpecialties.find((s) => s.id === specId);
    if (!spec) return true;
    const declaredList = Array.from(
      new Set(
        [
          ...(Array.isArray(shop.shopSpecialties) ? shop.shopSpecialties : []),
          shop.shopCategory || '',
        ]
          .map((x) => String(x || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    if (declaredList.length > 0) {
      const targetNames = [spec.id.toLowerCase(), spec.label.toLowerCase(), spec.shortLabel.toLowerCase()];
      if (declaredList.some((d) => targetNames.some((t) => d === t || d.includes(t) || t.includes(d)))) {
        return true;
      }
      // Si la boutique a des spécialités officielles explicitement choisies en base, on vérifie qu'au moins une correspond
      const hasOfficialDeclared = declaredList.some((d) =>
        effectiveShopSpecialties.some(
          (s) =>
            s.label.toLowerCase() === d ||
            s.shortLabel.toLowerCase() === d ||
            s.id.toLowerCase() === d
        )
      );
      if (hasOfficialDeclared) {
        return false;
      }
    }
    const hay = [
      ...declaredList,
      shop.name,
      shop.school || '',
      shop.filiere || '',
      ...shop.products.map((p) => `${p.category || ''} ${p.title || ''} ${p.description || ''}`),
    ]
      .join(' ')
      .toLowerCase();
    return spec.keywords.some((kw) => hay.includes(kw.toLowerCase()));
  };

  // Cartes publicitaires 100 % réelles dédiées aux Boutiques (uniquement campagnes D1 Boutique à la Une — payantes avant privilège)
  const shopPromoCards = useMemo(() => {
    type PromoCardItem = (typeof promoCards)[number];
    const realFeaturedShopAds: PromoCardItem[] = liveAds.featuredShops
      .map((sh, idx) => ({
        id: `live-shop-ad-${sh.campaignId}`,
        badge: sh.badge || 'BOUTIQUE SPONSORISÉE',
        title: sh.title || sh.shopName,
        subtitle: sh.subtitle || `${[sh.city, sh.country].filter(Boolean).join(', ') || 'Boutique officielle'} • Catalogue vérifié`,
        cta: sh.cta || 'Visiter la boutique',
        image: sh.image || sh.shopBanner || sh.shopAvatar || undefined,
        variant:
          sh.theme === 'orange'
            ? ('boosted' as const)
            : sh.theme === 'amber'
            ? ('amber' as const)
            : idx % 2 === 0
            ? ('boosted' as const)
            : ('dark' as const),
        priorityRank: sh.isFreePrivileged ? 1 : 0,
        onClick: () => {
          trackAdEvent(sh.campaignId, 'click', '', 'boutiques');
          setSelectedShop({ id: sh.sellerId, name: sh.shopName });
          setShopInsideSearch('');
          setIsShopInsideSearchOpen(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        },
      }))
      .sort((a, b) => a.priorityRank - b.priorityRank);

    return realFeaturedShopAds;
  }, [liveAds.featuredShops, trackAdEvent]);

  const isSplitAdActive =
    (activeSection === 'categories' && catViewMode === 'split') ||
    (activeSection === 'boutiques' && !selectedShop && shopViewMode === 'split');
  const activeSplitCardsCount = activeSection === 'boutiques' ? shopPromoCards.length : promoCards.length;

  useEffect(() => {
    setMiniAdInstantReset(true);
    setMiniAdIndex(0);
    const t = window.setTimeout(() => setMiniAdInstantReset(false), 60);
    return () => window.clearTimeout(t);
  }, [activeSection, shopViewMode, catViewMode]);

  // Rotation automatique 1-par-1 toutes les 2 secondes sur mobile (boucle infinie en avant sans jamais revenir en arrière)
  useEffect(() => {
    if (!isSplitAdActive || !isMobileViewport || activeSplitCardsCount <= 1) return;
    const timer = window.setInterval(() => {
      if (!miniAdPausedRef.current) {
        setMiniAdInstantReset(false);
        setMiniAdIndex((prev) => (prev >= activeSplitCardsCount ? 1 : prev + 1));
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isSplitAdActive, isMobileViewport, activeSplitCardsCount]);

  // Réinitialisation silencieuse à 0 dès que la carte clonée (fin de boucle) termine sa glissade en avant
  useEffect(() => {
    if (!isSplitAdActive || miniAdIndex !== activeSplitCardsCount || activeSplitCardsCount <= 1) return;
    const resetTimer = window.setTimeout(() => {
      setMiniAdInstantReset(true);
      setMiniAdIndex(0);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setMiniAdInstantReset(false));
      });
    }, 520);
    return () => window.clearTimeout(resetTimer);
  }, [isSplitAdActive, miniAdIndex, activeSplitCardsCount]);

  // Défilement doux et continu infini sur Ordinateur uniquement à partir de 3 vraies campagnes
  useEffect(() => {
    if (!isSplitAdActive || isMobileViewport || activeSplitCardsCount < 3) return;
    let rafId = 0;
    let lastTime = performance.now();

    const stepSplitAd = (now: number) => {
      const dt = Math.min(48, Math.max(0, now - lastTime)) / 1000;
      lastTime = now;
      const el = splitDesktopAdRef.current;
      if (el) {
        const halfWidth = el.scrollWidth / 2;
        if (halfWidth > 10 && !splitDesktopAdPausedRef.current && now >= splitDesktopAdResumeAtRef.current) {
          splitDesktopAdSubPxRef.current += 28 * dt;
          if (splitDesktopAdSubPxRef.current >= 1) {
            const delta = Math.floor(splitDesktopAdSubPxRef.current);
            splitDesktopAdSubPxRef.current -= delta;
            let nextLeft = el.scrollLeft + delta;
            if (nextLeft >= halfWidth) {
              nextLeft -= halfWidth;
            }
            splitDesktopAdLastLeftRef.current = nextLeft;
            el.scrollLeft = nextLeft;
          }
        }
      }
      rafId = window.requestAnimationFrame(stepSplitAd);
    };

    rafId = window.requestAnimationFrame(stepSplitAd);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isSplitAdActive, isMobileViewport, activeSplitCardsCount]);

  // Carrousel publicitaire horizontal interactif partagé :
  // - 0 campagne réelle : masqué complètement (retourne null, aucun espace vide)
  // - 1 ou 2 campagnes : affichage statique propre sans duplication ni boucle artificielle
  // - 3+ campagnes : défilement continu interactif infini
  const renderInteractivePromoCarousel = (customCards: typeof promoCards = promoCards) => {
    if (!customCards || customCards.length === 0) return null;

    const renderSinglePromoCard = (ad: (typeof promoCards)[number], keyStr: string, checkDrag: boolean) => (
      <div
        key={keyStr}
        onClick={() => {
          if (checkDrag && promoDragStateRef.current.didDrag) return;
          ad.onClick();
        }}
        className={`relative h-[116px] sm:h-[138px] lg:h-[152px] rounded-2xl overflow-hidden cursor-pointer group border transition-all shadow-[0_8px_22px_-10px_rgba(124,45,18,0.22)] hover:shadow-[0_12px_28px_-8px_rgba(234,88,12,0.38)] ${
          ad.variant === 'hero'
            ? 'bg-[#FFF7EE] dark:bg-[#171D2C] border-orange-200/90 dark:border-slate-700'
            : ad.variant === 'amber'
            ? 'bg-gradient-to-r from-[#FCD34D] via-[#FBBF24] to-[#F59E0B] border-amber-300'
            : ad.variant === 'flash'
            ? 'bg-gradient-to-r from-[#1F120C] via-[#9A3412] to-[#EA580C] border-orange-400/50 text-white'
            : ad.variant === 'terracotta'
            ? 'bg-gradient-to-r from-[#FFEDD5] via-[#FED7AA] to-[#FDBA74] border-orange-300'
            : ad.variant === 'boosted'
            ? 'bg-gradient-to-r from-[#2A140B] via-[#7C2D12] to-[#C2410C] border-orange-400/60 text-white'
            : 'bg-gradient-to-r from-[#1C1410] via-[#3B1E12] to-[#9A3412] border-orange-500/40 text-white'
        }`}
      >
        {(ad.variant === 'hero' || ad.variant === 'amber') && ad.image && (
          <>
            <img
              src={ad.image}
              alt={ad.title}
              className="absolute inset-0 w-full h-full object-cover object-right group-hover:scale-105 transition-transform duration-500 pointer-events-none select-none"
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  ad.variant === 'hero'
                    ? 'linear-gradient(90deg, rgba(255,247,238,0.98) 0%, rgba(255,247,238,0.92) 55%, rgba(255,247,238,0.18) 88%, transparent 100%)'
                    : 'linear-gradient(90deg, rgba(251,191,36,0.97) 0%, rgba(251,191,36,0.86) 56%, rgba(251,191,36,0.15) 86%, transparent 100%)',
              }}
            />
          </>
        )}

        <div className="relative z-10 h-full p-2.5 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 flex flex-col justify-between h-full">
            <div className="space-y-1">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8.5px] sm:text-[9.5px] font-black uppercase tracking-wider ${
                  ad.variant === 'hero' || ad.variant === 'terracotta'
                    ? 'bg-[#EA580C] text-white'
                    : ad.variant === 'amber'
                    ? 'bg-stone-950 text-amber-300'
                    : 'bg-[#FDE047] text-stone-950'
                }`}
              >
                <Zap className="w-2.5 h-2.5 fill-current shrink-0" />
                <span className="truncate">{ad.badge}</span>
              </span>

              <h3
                className={`text-[11.5px] sm:text-sm lg:text-[15px] font-black leading-tight line-clamp-2 ${
                  ad.variant === 'hero' || ad.variant === 'amber' || ad.variant === 'terracotta'
                    ? 'text-stone-950'
                    : 'text-white'
                }`}
              >
                {ad.title}
              </h3>

              <p
                className={`hidden sm:block text-[10.5px] lg:text-[11px] font-semibold line-clamp-1 ${
                  ad.variant === 'hero' || ad.variant === 'amber' || ad.variant === 'terracotta'
                    ? 'text-stone-700'
                    : 'text-orange-100/90'
                }`}
              >
                {ad.subtitle}
              </p>
            </div>

            <div className="pt-1">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9.5px] sm:text-[11px] font-extrabold shadow-xs ${
                  ad.variant === 'hero' || ad.variant === 'terracotta'
                    ? 'bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white'
                    : ad.variant === 'amber'
                    ? 'bg-stone-950 text-white'
                    : 'bg-[#FFFFFF] text-[#C2410C]'
                }`}
              >
                <span>{ad.cta}</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            </div>
          </div>

          {(ad.variant === 'flash' || ad.variant === 'boosted' || ad.variant === 'dark') && ad.image && (
            <div className="w-16 h-16 sm:w-20 sm:h-20 lg:w-24 lg:h-24 rounded-xl bg-[#FFFFFF] p-1.5 shadow-md shrink-0 flex items-center justify-center overflow-hidden">
              <img
                src={ad.image}
                alt={ad.title}
                className="w-full h-full object-contain group-hover:scale-105 transition-transform"
              />
            </div>
          )}

          {ad.variant === 'terracotta' && (
            <div className="hidden sm:flex w-20 lg:w-24 h-24 shrink-0 items-end justify-end">
              {ad.image ? (
                <div className="w-20 h-20 rounded-xl bg-white p-1.5 shadow-md overflow-hidden flex items-center justify-center">
                  <img src={ad.image} alt={ad.title} className="w-full h-full object-contain" />
                </div>
              ) : (
                <WarmEssentialsStudioScene />
              )}
            </div>
          )}
        </div>
      </div>
    );

    if (customCards.length <= 2) {
      return (
        <div
          className={`grid gap-2.5 sm:gap-3 ${
            customCards.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
          }`}
        >
          {customCards.map((ad, idx) => renderSinglePromoCard(ad, `static-ad-${ad.id}-${idx}`, false))}
        </div>
      );
    }

    const marqueeItems = [...customCards, ...customCards];
    return (
      <div
        ref={promoViewportRef}
        onTouchStart={handlePromoTouchStart}
        onTouchEnd={handlePromoTouchEnd}
        onTouchCancel={handlePromoTouchEnd}
        onMouseDown={handlePromoMouseDown}
        onMouseMove={handlePromoMouseMove}
        onMouseUp={handlePromoMouseUpOrLeave}
        onMouseLeave={handlePromoMouseUpOrLeave}
        onWheel={handlePromoWheel}
        onScroll={handlePromoScroll}
        className="studymarket-promo-viewport rounded-2xl select-none"
      >
        <div className="studymarket-promo-track">
          {marqueeItems.map((ad, idx) => (
            <div key={`${ad.id}-${idx}`} className="studymarket-promo-slot">
              {renderSinglePromoCard(ad, `marquee-ad-${ad.id}-${idx}`, true)}
            </div>
          ))}
        </div>
      </div>
    );
  };

  // Petite carte publicitaire fixe en haut de la colonne droite Catégories & Boutiques :
  // - 0 campagne : masquée (retourne null)
  // - PC : 1 ou 2 campagnes en grille statique propre ; 3+ en défilement continu infini
  // - Mobile : 1 campagne statique ; 2+ en rotation 1-par-1 toutes les 2s
  const renderMiniRotatingAdBanner = (customCards: typeof promoCards = promoCards) => {
    if (!customCards || customCards.length === 0) return null;

    const renderMiniCardContent = (ad: (typeof promoCards)[number], keyStr: string, onCardClick: () => void) => (
      <div
        key={keyStr}
        onClick={onCardClick}
        className={`w-full relative h-[74px] sm:h-[86px] md:h-[92px] rounded-xl overflow-hidden cursor-pointer flex items-center justify-between gap-2.5 px-3 sm:px-4 shadow-xs ${
          ad.variant === 'hero'
            ? 'bg-[#FFF5E8] dark:bg-[#171D2C] text-stone-950 dark:text-white border border-orange-200/70 dark:border-slate-700'
            : ad.variant === 'amber'
            ? 'bg-gradient-to-r from-[#FCD34D] via-[#FBBF24] to-[#F59E0B] text-stone-950'
            : ad.variant === 'flash'
            ? 'bg-gradient-to-r from-[#1F120C] via-[#9A3412] to-[#EA580C] text-white'
            : ad.variant === 'terracotta'
            ? 'bg-gradient-to-r from-[#FFEDD5] via-[#FED7AA] to-[#FDBA74] text-stone-950'
            : ad.variant === 'boosted'
            ? 'bg-gradient-to-r from-[#2A140B] via-[#7C2D12] to-[#C2410C] text-white'
            : 'bg-gradient-to-r from-[#1C1410] via-[#3B1E12] to-[#9A3412] text-white'
        }`}
      >
        {(ad.variant === 'hero' || ad.variant === 'amber') && ad.image && (
          <>
            <img
              src={ad.image}
              alt={ad.title}
              className="absolute inset-0 w-full h-full object-cover object-right pointer-events-none select-none"
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  ad.variant === 'hero'
                    ? 'linear-gradient(90deg, rgba(255,245,232,0.97) 0%, rgba(255,245,232,0.90) 58%, rgba(255,245,232,0.18) 90%, transparent 100%)'
                    : 'linear-gradient(90deg, rgba(251,191,36,0.96) 0%, rgba(251,191,36,0.85) 58%, rgba(251,191,36,0.15) 90%, transparent 100%)',
              }}
            />
          </>
        )}

        <div className="relative z-10 min-w-0 flex-1 space-y-0.5">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-[2px] rounded text-[8px] sm:text-[9px] font-black uppercase tracking-wider ${
              ad.variant === 'hero' || ad.variant === 'terracotta'
                ? 'bg-[#EA580C] text-white'
                : ad.variant === 'amber'
                ? 'bg-stone-950 text-amber-300'
                : 'bg-[#FDE047] text-stone-950'
            }`}
          >
            <Zap className="w-2.5 h-2.5 fill-current shrink-0" />
            <span className="truncate">{ad.badge}</span>
          </span>
          <div className="text-[11.5px] sm:text-[13px] font-black leading-tight line-clamp-1">
            {ad.title}
          </div>
          <div
            className={`text-[9.5px] sm:text-[11px] font-medium line-clamp-1 ${
              ad.variant === 'hero' || ad.variant === 'amber' || ad.variant === 'terracotta'
                ? 'text-stone-700'
                : 'text-orange-100/90'
            }`}
          >
            {ad.subtitle}
          </div>
        </div>

        {(ad.variant === 'flash' || ad.variant === 'boosted' || ad.variant === 'dark') && ad.image && (
          <div className="relative z-10 w-12 h-12 sm:w-14 sm:h-14 rounded-lg bg-[#FFFFFF] p-1 shadow-sm shrink-0 flex items-center justify-center overflow-hidden">
            <img src={ad.image} alt={ad.title} className="w-full h-full object-contain" />
          </div>
        )}
      </div>
    );

    // VERSION ORDINATEUR : 1 ou 2 campagnes en grille statique ; 3+ en boucle continue fluide
    if (!isMobileViewport) {
      if (customCards.length <= 2) {
        return (
          <div className={`grid gap-2.5 ${customCards.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {customCards.map((ad, idx) =>
              renderMiniCardContent(ad, `split-static-card-${ad.id}-${idx}`, ad.onClick)
            )}
          </div>
        );
      }
      const loopItems = [...customCards, ...customCards];
      return (
        <div
          ref={splitDesktopAdRef}
          onMouseDown={(e) => {
            const el = splitDesktopAdRef.current;
            if (!el) return;
            splitDesktopAdPausedRef.current = true;
            splitDesktopAdSubPxRef.current = 0;
            const halfWidth = el.scrollWidth / 2;
            if (halfWidth > 10 && el.scrollLeft <= 2) {
              el.scrollLeft = halfWidth;
              splitDesktopAdLastLeftRef.current = halfWidth;
            }
            splitDesktopAdDragRef.current = {
              active: true,
              startX: e.pageX,
              startScrollLeft: el.scrollLeft,
              didDrag: false,
            };
          }}
          onMouseMove={(e) => {
            const drag = splitDesktopAdDragRef.current;
            const el = splitDesktopAdRef.current;
            if (!drag.active || !el) return;
            const dx = e.pageX - drag.startX;
            if (Math.abs(dx) > 5) drag.didDrag = true;
            const halfWidth = el.scrollWidth / 2;
            let target = drag.startScrollLeft - dx;
            if (halfWidth > 10) {
              if (target < 0) {
                target += halfWidth;
                drag.startScrollLeft += halfWidth;
              } else if (target >= halfWidth) {
                target -= halfWidth;
                drag.startScrollLeft -= halfWidth;
              }
            }
            el.scrollLeft = target;
            splitDesktopAdLastLeftRef.current = target;
          }}
          onMouseUp={() => {
            if (splitDesktopAdDragRef.current.active) {
              splitDesktopAdDragRef.current.active = false;
              splitDesktopAdPausedRef.current = false;
              splitDesktopAdResumeAtRef.current = performance.now() + 750;
              window.setTimeout(() => {
                splitDesktopAdDragRef.current.didDrag = false;
              }, 60);
            }
          }}
          onMouseLeave={() => {
            if (splitDesktopAdDragRef.current.active) {
              splitDesktopAdDragRef.current.active = false;
              splitDesktopAdPausedRef.current = false;
              splitDesktopAdResumeAtRef.current = performance.now() + 750;
              window.setTimeout(() => {
                splitDesktopAdDragRef.current.didDrag = false;
              }, 60);
            }
          }}
          onWheel={() => {
            splitDesktopAdSubPxRef.current = 0;
            splitDesktopAdResumeAtRef.current = performance.now() + 800;
          }}
          onScroll={() => {
            const el = splitDesktopAdRef.current;
            if (!el) return;
            if (Math.abs(el.scrollLeft - splitDesktopAdLastLeftRef.current) > 3) {
              const halfWidth = el.scrollWidth / 2;
              if (halfWidth > 10) {
                if (el.scrollLeft >= halfWidth) el.scrollLeft -= halfWidth;
                else if (el.scrollLeft <= 0) el.scrollLeft += halfWidth;
              }
              splitDesktopAdLastLeftRef.current = el.scrollLeft;
              splitDesktopAdSubPxRef.current = 0;
              if (!splitDesktopAdPausedRef.current) {
                splitDesktopAdResumeAtRef.current = performance.now() + 750;
              }
            }
          }}
          className="studymarket-split-ad-viewport rounded-xl select-none"
        >
          <div className="studymarket-promo-track">
            {loopItems.map((ad, idx) => (
              <div key={`split-pc-ad-${ad.id}-${idx}`} className="studymarket-split-ad-slot">
                {renderMiniCardContent(ad, `split-pc-card-${ad.id}-${idx}`, () => {
                  if (splitDesktopAdDragRef.current.didDrag) return;
                  ad.onClick();
                })}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // VERSION TÉLÉPHONE : 1 carte compacte toutes les 2 secondes en boucle infinie avant (sans retour arrière ni points)
    const mobileLoopCards = customCards.length > 1 ? [...customCards, customCards[0]] : customCards;
    return (
      <div
        className="relative w-full overflow-hidden rounded-xl select-none"
        onTouchStart={() => {
          miniAdPausedRef.current = true;
        }}
        onTouchEnd={() => {
          window.setTimeout(() => {
            miniAdPausedRef.current = false;
          }, 800);
        }}
      >
        <div
          className={`flex ${miniAdInstantReset ? 'transition-none' : 'transition-transform duration-500 ease-out'}`}
          style={{ transform: `translate3d(-${miniAdIndex * 100}%, 0, 0)` }}
        >
          {mobileLoopCards.map((ad, idx) => (
            <div key={`mini-mob-ad-${ad.id}-${idx}`} className="w-full shrink-0">
              {renderMiniCardContent(ad, `mini-mob-card-${ad.id}-${idx}`, ad.onClick)}
            </div>
          ))}
        </div>
      </div>
    );
  };

  // Barre de tri / filtre compacte (sans compteur global d'articles, design épuré)
  const renderSortFilterBar = (_count?: number) => (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/80 dark:border-slate-800">
      <div className="flex items-center gap-2 text-xs font-bold text-stone-800 dark:text-slate-200">
        <span className="w-1.5 h-1.5 rounded-full bg-stone-900 dark:bg-white" />
        <span>Sélection StudyMarket</span>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setSaleModeFilter((prev) => (prev === 'wholesale' ? 'all' : 'wholesale'))}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-extrabold flex items-center gap-1 transition cursor-pointer border ${
            saleModeFilter === 'wholesale'
              ? 'bg-red-600 border-red-600 text-white shadow-xs'
              : 'bg-stone-50 dark:bg-[#1a2233] border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-[#FF6B00]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>En gros</span>
        </button>
        <button
          type="button"
          onClick={() => setShowSortFilterSheet(true)}
          className="px-3 py-1.5 rounded-lg bg-stone-900 dark:bg-[#232b3e] hover:bg-stone-800 text-white text-[11px] sm:text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-stone-300" />
          <span>Filtrer</span>
          <span className="text-white/25">|</span>
          <ArrowUpDown className="w-3.5 h-3.5 text-stone-300" />
          <span>Trier</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-clip min-h-dvh bg-[#FAF8F6] dark:bg-[#0b0f19] text-stone-950 dark:text-white transition-colors">
      {/* =================================================================== */}
      {/* EN-TÊTE FIXE COMPACTE STUDYMARKET COLLÉE SOUS L'EN-TÊTE BIBLIOTHÈQUE */}
      {/* =================================================================== */}
      <header
        ref={headerRef}
        className={`fixed top-[48px] md:top-[52px] left-0 right-0 ${
          isSidebarHidden ? 'md:left-0' : 'md:left-64'
        } z-40 bg-[#FFFFFF]/98 dark:bg-[#101624]/98 backdrop-blur-xl border-b border-stone-200/80 dark:border-slate-800 shadow-[0_4px_14px_-12px_rgba(0,0,0,0.12)] dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.72)] transition-all`}
      >
        <div className="w-full px-3 sm:px-4 md:px-5 py-1 sm:py-1.5">
          {/* Ligne 1 ultra-compacte : ☰ + Logo ADN StudyMarket | 5 Menus (Desktop) | Loupe simple + ClipTok + Panier */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-4">
            {/* Gauche : Bouton 3 traits + Logo ADN + StudyMarket */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setIsUtilityDrawerOpen(true)}
                className="p-1 sm:p-1.5 rounded-xl text-stone-700 dark:text-slate-200 hover:bg-orange-50 dark:hover:bg-white/10 hover:text-[#EA580C] transition cursor-pointer shrink-0"
                title="Menu & Options StudyMarket"
              >
                <Menu className="w-5 h-5 stroke-[2.2]" />
              </button>

              <button
                type="button"
                onClick={() => navigateSection('accueil')}
                className="flex items-center gap-1.5 sm:gap-2 text-left cursor-pointer group min-w-0"
              >
                <DnaLogo
                  className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] group-hover:scale-105 transition-transform"
                  glow={true}
                />
                <div className="text-[15px] sm:text-xl font-black tracking-tight leading-none truncate">
                  <span className="text-[#EA580C]">Study</span>
                  <span className="text-stone-900 dark:text-white">Market</span>
                </div>
              </button>
            </div>

            {/* Centre (Desktop) : Les 5 menus dédiés (Accueil, Catégories, Offres, Favoris, Boutiques) */}
            <nav className="hidden md:flex items-center justify-center gap-1 lg:gap-1.5 flex-1 min-w-0">
              {(
                [
                  { id: 'accueil', label: 'Accueil', Icon: Home },
                  { id: 'categories', label: 'Catégories', Icon: LayoutGrid },
                  { id: 'offres', label: 'Offres', Icon: Tag },
                  { id: 'favoris', label: 'Favoris', Icon: Heart, badge: wishlistIds.length },
                  { id: 'boutiques', label: 'Boutiques', Icon: Store },
                ] as const
              ).map((nav) => {
                const Icon = nav.Icon;
                const isActive = activeSection === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => {
                      if (nav.id === 'boutiques') setSelectedShop(null);
                      navigateSection(nav.id);
                    }}
                    className={`px-2.5 lg:px-3.5 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'text-[#EA580C] dark:text-orange-400'
                        : 'text-stone-600 dark:text-slate-300 hover:text-[#EA580C] dark:hover:text-orange-400'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${nav.id === 'favoris' && isActive ? 'fill-[#EA580C]' : ''}`} />
                    <span>{nav.label}</span>
                    {'badge' in nav && nav.badge > 0 && (
                      <span
                        className={`min-w-[16px] h-4 px-1 rounded-full text-[9.5px] font-black flex items-center justify-center ${
                          isActive
                            ? 'bg-[#EA580C] text-white'
                            : 'bg-orange-100 dark:bg-orange-500/20 text-[#C2410C] dark:text-orange-300'
                        }`}
                      >
                        {nav.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Droite : Bouton Loupe simple (sans entourement coloré) + ClipTok compact + Panier */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              {/* Bouton Loupe simple sans bordure ni fond coloré (Image 1) */}
              <button
                type="button"
                onClick={toggleSearchBar}
                className={`p-1.5 rounded-full transition-colors cursor-pointer relative flex items-center justify-center active:scale-95 ${
                  isSearchBarOpen || activeSection === 'recherche'
                    ? 'text-[#EA580C] dark:text-orange-400'
                    : 'text-stone-700 dark:text-slate-200 hover:text-[#EA580C]'
                }`}
                title={isSearchBarOpen ? 'Masquer la recherche' : 'Rechercher un produit, une boutique ou une catégorie'}
                aria-label="Rechercher"
                aria-expanded={isSearchBarOpen}
              >
                <Search className="w-[19px] h-[19px] stroke-[2.2]" />
                {(activeSection === 'recherche' && submittedSearchQuery) && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#EA580C] ring-2 ring-[#FFFFFF] dark:ring-[#101624]" />
                )}
              </button>

              {/* Bouton ClipTok — Compact en hauteur sur mobile, mis en valeur sur ordinateur */}
              <button
                type="button"
                onClick={() => onOpenClipTok && onOpenClipTok()}
                className="px-1 py-0.5 md:px-3.5 md:py-1.5 rounded-xl md:rounded-2xl transition-all cursor-pointer relative flex flex-col md:flex-row items-center justify-center md:gap-2 hover:bg-purple-50 dark:hover:bg-purple-950/40 md:bg-gradient-to-r md:from-[#A855F7] md:via-[#C026D3] md:to-[#EC4899] md:hover:brightness-110 md:shadow-[0_6px_20px_-4px_rgba(192,38,211,0.65)] active:scale-95 group"
                title="Ouvrir ClipTok — Discuter avec les clients et boutiques"
              >
                <div className="relative w-6 h-6 md:w-7 md:h-7 rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] md:bg-none md:bg-black/20 text-white flex items-center justify-center shadow-[0_3px_10px_-2px_rgba(192,38,211,0.6)] md:shadow-none group-hover:scale-105 transition-transform">
                  <MessageCircle className="w-3.5 h-3.5 md:w-4 md:h-4 stroke-[2.4] fill-white/15" />
                  {clipTokUnreadCount > 0 && (
                    <span className="absolute -top-1 -right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#EC4899] md:bg-amber-300 border border-white md:border-[#C026D3] text-white md:text-stone-950 text-[8.5px] font-black flex items-center justify-center shadow-sm">
                      {clipTokUnreadCount > 99 ? '99+' : clipTokUnreadCount}
                    </span>
                  )}
                </div>
                <span className="text-[8.5px] md:text-[13px] font-black leading-none mt-0.5 md:mt-0 tracking-tight text-[#9333EA] dark:text-[#E879F9] md:text-white md:dark:text-white">
                  ClipTok
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigateSection(activeSection === 'panier' ? 'accueil' : 'panier')}
                className={`p-1.5 md:p-2 rounded-full transition cursor-pointer relative ${
                  activeSection === 'panier'
                    ? 'text-[#EA580C] dark:text-orange-400'
                    : 'text-stone-700 dark:text-slate-200 hover:text-[#EA580C]'
                }`}
                title="Mon panier"
              >
                <ShoppingCart className="w-5 h-5 stroke-[2]" />
                {cartItemIds.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#EA580C] text-white text-[9px] font-black flex items-center justify-center shadow-xs">
                    {cartItemIds.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Ligne 2 (Dépliable à la demande via le bouton loupe) — Autocomplétion temps réel D1 (Produits + images, Boutiques, Catégories) */}
          {isSearchBarOpen && (
            <div ref={searchBoxContainerRef} className="relative mt-1.5 w-full max-w-md md:max-w-2xl mx-auto">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (searchDraft.trim()) {
                    launchMarketplaceSearch(searchDraft);
                  }
                }}
                className="w-full flex items-center bg-[#FFFFFF] dark:bg-[#171f32] border border-stone-300 dark:border-slate-600 rounded-xl p-1 pl-3 shadow-xs focus-within:border-[#EA580C] dark:focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-500/15 transition-all animate-fadeIn"
              >
                <Search className="w-4 h-4 text-stone-500 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchDraft}
                  onFocus={() => {
                    if (searchDraft.trim().length >= 1) setIsSuggestOpen(true);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchDraft(val);
                    setIsSuggestOpen(val.trim().length >= 1);
                  }}
                  placeholder="Rechercher un produit, une boutique, une catégorie..."
                  className="flex-1 bg-transparent px-2.5 py-1 text-xs sm:text-[13px] font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                  autoComplete="off"
                />
                {searchDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      setSuggestData({ query: '', products: [], shops: [], categories: [] });
                      setIsSuggestOpen(false);
                      searchInputRef.current?.focus();
                    }}
                    className="p-1 mr-1 text-stone-400 hover:text-stone-800 dark:hover:text-white rounded-md cursor-pointer shrink-0"
                    title="Effacer la saisie"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="submit"
                  className="px-3.5 sm:px-4 py-1.5 rounded-lg bg-stone-900 dark:bg-white hover:bg-[#EA580C] dark:hover:bg-orange-400 text-white dark:text-stone-950 dark:hover:text-white text-xs font-bold transition cursor-pointer shrink-0"
                >
                  Rechercher
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSuggestOpen(false);
                    setIsSearchBarOpen(false);
                  }}
                  className="ml-1 p-1.5 rounded-md text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-700 transition cursor-pointer shrink-0"
                  title="Fermer la barre de recherche"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>

              {/* Panneau d'autocomplétion instantanée D1 : Produits (avec miniature), Boutiques & Catégories */}
              {isSuggestOpen && searchDraft.trim().length >= 1 && (
                <div
                  className="absolute left-0 right-0 top-full mt-1.5 z-[60] rounded-2xl bg-[#FFFFFF] dark:bg-[#121929] border border-stone-200/95 dark:border-slate-700/90 shadow-[0_22px_50px_-14px_rgba(15,23,42,0.34)] dark:shadow-[0_26px_60px_-12px_rgba(0,0,0,0.85)] overflow-hidden animate-fadeIn"
                  style={{ maxHeight: 'min(68vh, calc(var(--sc-vv-h, 80dvh) - 9rem))' }}
                >
                  <div className="overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800/80" style={{ maxHeight: 'inherit' }}>
                    {isLoadingSuggest &&
                    suggestData.products.length === 0 &&
                    suggestData.shops.length === 0 &&
                    suggestData.categories.length === 0 ? (
                      <div className="p-3.5 space-y-2.5">
                        {[0, 1, 2].map((sIdx) => (
                          <div key={sIdx} className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-lg bg-stone-100 dark:bg-slate-800 animate-pulse shrink-0" />
                            <div className="flex-1 space-y-1.5">
                              <div className="h-3 w-3/4 rounded bg-stone-100 dark:bg-slate-800 animate-pulse" />
                              <div className="h-2.5 w-1/3 rounded bg-stone-100 dark:bg-slate-800 animate-pulse" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        {/* 1. Produits correspondants (avec miniature produit à côté) */}
                        {suggestData.products.length > 0 && (
                          <div className="py-1.5">
                            <div className="px-3.5 py-1 flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-stone-400 dark:text-slate-500">
                              <span>Produits</span>
                              {isLoadingSuggest && <Loader2 className="w-3 h-3 animate-spin text-[#EA580C]" />}
                            </div>
                            {suggestData.products.map((prod) => {
                              const displayNum = Number(prod.promo_price || 0) > 0 ? Number(prod.promo_price) : parseNumericPrice(prod.price);
                              const currencySym = getCurrencySymbol(prod.currency || 'FCFA');
                              const priceLabel =
                                displayNum && Number.isFinite(displayNum)
                                  ? `${displayNum.toLocaleString('fr-FR')} ${currencySym}`
                                  : String(prod.price || '');
                              return (
                                <button
                                  key={`sug-p-${prod.id}`}
                                  type="button"
                                  onClick={() => handlePickSuggestedProduct(prod)}
                                  className="w-full px-3.5 py-2 hover:bg-stone-50 dark:hover:bg-slate-800/80 flex items-center gap-3 text-left transition cursor-pointer group"
                                >
                                  <div className="w-10 h-10 rounded-lg bg-[#F5F4F2] dark:bg-[#1B2436] border border-stone-200/70 dark:border-slate-700/70 overflow-hidden flex items-center justify-center shrink-0 p-0.5">
                                    {prod.image_url ? (
                                      <img
                                        src={prod.image_url}
                                        alt={prod.title}
                                        className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                                        loading="lazy"
                                      />
                                    ) : (
                                      <Package className="w-4 h-4 text-stone-400" />
                                    )}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-xs sm:text-[13px] font-bold text-stone-900 dark:text-white truncate group-hover:text-[#EA580C] dark:group-hover:text-orange-400 transition-colors">
                                      {prod.title}
                                    </div>
                                    <div className="flex items-center gap-1.5 text-[10.5px] text-stone-500 dark:text-slate-400 truncate mt-0.5">
                                      {prod.shop_name && <span className="truncate">{prod.shop_name}</span>}
                                      {prod.shop_name && prod.category && <span>·</span>}
                                      {prod.category && <span className="truncate opacity-80">{prod.category}</span>}
                                    </div>
                                  </div>
                                  <div className="text-xs font-black text-[#EA580C] dark:text-orange-400 shrink-0 whitespace-nowrap">
                                    {priceLabel}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* 2. Boutiques correspondantes */}
                        {suggestData.shops.length > 0 && (
                          <div className="py-1.5">
                            <div className="px-3.5 py-1 text-[10px] font-black uppercase tracking-wider text-stone-400 dark:text-slate-500">
                              Boutiques
                            </div>
                            {suggestData.shops.map((sh) => (
                              <button
                                key={`sug-s-${sh.id}`}
                                type="button"
                                onClick={() => {
                                  setIsSuggestOpen(false);
                                  searchInputRef.current?.blur();
                                  setSelectedShop({ id: sh.id, name: sh.shop_name });
                                  setActiveSection('boutiques');
                                  setIsCartViewOpen(false);
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="w-full px-3.5 py-2 hover:bg-stone-50 dark:hover:bg-slate-800/80 flex items-center gap-3 text-left transition cursor-pointer group"
                              >
                                <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800/60 overflow-hidden flex items-center justify-center shrink-0">
                                  {sh.shop_avatar_url ? (
                                    <img src={sh.shop_avatar_url} alt={sh.shop_name} className="w-full h-full object-cover" loading="lazy" />
                                  ) : (
                                    <Store className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="text-xs sm:text-[13px] font-extrabold text-stone-900 dark:text-white flex items-center gap-1 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                    <span className="truncate">{sh.shop_name}</span>
                                    {sh.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                                  </div>
                                  <div className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate">
                                    {sh.shop_category || 'Boutique StudyMarket'}
                                    {sh.city ? ` · ${sh.city}` : ''}
                                    {typeof sh.product_count === 'number' && sh.product_count > 0
                                      ? ` · ${sh.product_count} article${sh.product_count > 1 ? 's' : ''}`
                                      : ''}
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-slate-800 text-[10px] font-bold text-stone-600 dark:text-slate-300 shrink-0">
                                  Boutique
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* 3. Catégories & Sous-catégories correspondantes */}
                        {suggestData.categories.length > 0 && (
                          <div className="py-1.5">
                            <div className="px-3.5 py-1 text-[10px] font-black uppercase tracking-wider text-stone-400 dark:text-slate-500">
                              Catégories
                            </div>
                            {suggestData.categories.map((cat, idx) => (
                              <button
                                key={`sug-c-${cat.id}-${cat.name}-${idx}`}
                                type="button"
                                onClick={() => handlePickSuggestedCategory(cat)}
                                className="w-full px-3.5 py-2 hover:bg-stone-50 dark:hover:bg-slate-800/80 flex items-center gap-3 text-left transition cursor-pointer group"
                              >
                                <div className="w-8 h-8 rounded-lg bg-orange-50 dark:bg-orange-500/15 border border-orange-200/70 dark:border-orange-500/25 flex items-center justify-center shrink-0">
                                  <LayoutGrid className="w-3.5 h-3.5 text-[#EA580C] dark:text-orange-400" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="text-xs sm:text-[13px] font-bold text-stone-900 dark:text-white truncate group-hover:text-[#EA580C] dark:group-hover:text-orange-400">
                                    {cat.name}
                                  </div>
                                  {cat.is_subcategory && cat.parent_name && (
                                    <div className="text-[10px] text-stone-500 dark:text-slate-400 truncate">
                                      Dans {cat.parent_name}
                                    </div>
                                  )}
                                </div>
                                <ChevronRight className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Aucun résultat instantané */}
                        {!isLoadingSuggest &&
                          suggestData.products.length === 0 &&
                          suggestData.shops.length === 0 &&
                          suggestData.categories.length === 0 && (
                            <div className="px-4 py-4 text-center text-xs text-stone-500 dark:text-slate-400">
                              Aucune suggestion directe pour « <span className="font-bold text-stone-800 dark:text-white">{searchDraft.trim()}</span> ». Lancez la recherche pour voir les recommandations.
                            </div>
                          )}

                        {/* Pied de menu : lancer la recherche complète */}
                        <button
                          type="button"
                          onClick={() => launchMarketplaceSearch(searchDraft)}
                          className="w-full px-3.5 py-2.5 bg-stone-50/90 dark:bg-[#172035] hover:bg-orange-50 dark:hover:bg-orange-500/15 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Search className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                            <span className="text-xs font-extrabold text-stone-900 dark:text-white truncate">
                              Voir tous les résultats pour « {searchDraft.trim()} »
                            </span>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Barre de progression ultra-fine façon grandes plateformes (uniquement pour le menu actif) */}
        {activeSectionLoading && (
          <div className="absolute bottom-0 left-0 right-0 h-[2.5px] overflow-hidden bg-stone-200/60 dark:bg-slate-800/80 pointer-events-none">
            <div className="h-full w-1/2 bg-gradient-to-r from-transparent via-[#EA580C] to-transparent market-top-loader-bar" />
          </div>
        )}
      </header>

      {/* =================================================================== */}
      {/* CONTENU DÉFILANT PLEINE LARGEUR (ZÉRO MARGE VIDE SUR LES CÔTÉS)     */}
      {/* =================================================================== */}
      <div
        className={`w-full min-w-0 max-w-full ${
          isSearchBarOpen
            ? 'pt-[156px] sm:pt-[164px] md:pt-[172px]'
            : 'pt-[108px] sm:pt-[114px] md:pt-[122px]'
        } px-3 sm:px-4 md:px-5 pb-[calc(132px+var(--sc-kb-h,0px))] md:pb-12 transition-[padding] duration-200`}
      >

        {/* ================================================================= */}
        {/* MENU 1 : ACCUEIL                                                  */}
        {/* ================================================================= */}
        {activeSection === 'accueil' && (
          <div className="space-y-5 sm:space-y-7 animate-fadeIn min-w-0 w-full max-w-full">
            {/* Bandeau catégories 3D plein carré à défilement continu lent & manuel (boucle infinie sans coupure) + bouton "Tout" épinglé à droite */}
            <div className="relative w-full max-w-full min-w-0 overflow-hidden">
              <div
                ref={catMarqueeViewportRef}
                onTouchStart={handleCatMarqueeTouchStart}
                onTouchEnd={handleCatMarqueeTouchEnd}
                onTouchCancel={handleCatMarqueeTouchEnd}
                onMouseDown={handleCatMarqueeMouseDown}
                onMouseMove={handleCatMarqueeMouseMove}
                onMouseUp={handleCatMarqueeMouseUpOrLeave}
                onMouseLeave={handleCatMarqueeMouseUpOrLeave}
                onWheel={handleCatMarqueeWheel}
                onScroll={handleCatMarqueeScroll}
                className="flex items-center justify-start overflow-x-auto no-scrollbar pt-1 pb-1.5 w-full max-w-full select-none cursor-grab active:cursor-grabbing"
              >
                {[0, 1].map((dupIdx) => (
                  <div
                    key={`cat-track-${dupIdx}`}
                    aria-hidden={dupIdx === 1 ? true : undefined}
                    className="flex items-center gap-2.5 sm:gap-3.5 md:gap-4 pr-2.5 sm:pr-3.5 md:pr-4 shrink-0"
                  >
                    {homeFeaturedCategories.map((cat) => (
                      <button
                        key={`${dupIdx}-${cat.id}`}
                        type="button"
                        onClick={() => {
                          if (catMarqueeDragStateRef.current.didDrag) return;
                          openCategoryFeedDirect(cat.id, 'accueil');
                        }}
                        className="group flex flex-col items-center gap-1.5 cursor-pointer w-[68px] sm:w-[82px] md:w-[88px] shrink-0"
                      >
                        <div className="w-[62px] h-[62px] sm:w-[72px] sm:h-[72px] rounded-2xl overflow-hidden shadow-[0_6px_18px_-6px_rgba(0,0,0,0.22)] group-hover:-translate-y-0.5 group-hover:shadow-[0_10px_24px_-6px_rgba(234,88,12,0.32)] flex items-center justify-center transition-all duration-200 bg-stone-100 dark:bg-slate-800">
                          {cat.logoUrl ? (
                            <img
                              src={cat.logoUrl}
                              alt={cat.shortLabel}
                              loading="lazy"
                              draggable={false}
                              className="w-full h-full object-cover block pointer-events-none select-none group-hover:scale-105 transition-transform duration-200"
                            />
                          ) : (
                            <CategoryStudioArt id={cat.id} className="w-11 h-11 sm:w-12 sm:h-12 group-hover:scale-105 transition-transform" />
                          )}
                        </div>
                        <span className="text-[10.5px] sm:text-xs font-bold text-stone-800 dark:text-slate-300 group-hover:text-stone-950 dark:group-hover:text-white truncate max-w-full transition-colors">
                          {cat.shortLabel}
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>

              {/* Bouton Tout (...) épinglé au bord droit — ne bouge jamais */}
              <div className="pointer-events-none absolute right-0 top-0 bottom-0 z-10 flex items-center pl-5 sm:pl-7 bg-gradient-to-l from-[#FAF8F6] via-[#FAF8F6] via-80% to-transparent dark:from-[#0b0f19] dark:via-[#0b0f19]">
                <button
                  type="button"
                  onClick={() => navigateSection('categories', 'all')}
                  className="pointer-events-auto group flex flex-col items-center gap-1.5 cursor-pointer w-[68px] sm:w-[82px] md:w-[88px] shrink-0 pt-1 pb-1.5"
                  title="Toutes les catégories"
                >
                  <div className="w-[62px] h-[62px] sm:w-[70px] sm:h-[70px] rounded-xl bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-200/90 dark:border-slate-700/90 shadow-[0_4px_14px_-4px_rgba(0,0,0,0.10)] group-hover:border-stone-400 dark:group-hover:border-slate-500 group-hover:-translate-y-0.5 flex items-center justify-center p-2 transition-all duration-200">
                    <MoreHorizontal className="w-6 h-6 text-stone-800 dark:text-slate-100" />
                  </div>
                  <span className="text-[10.5px] sm:text-xs font-bold text-stone-800 dark:text-slate-300 group-hover:text-stone-950 dark:group-hover:text-white">
                    Tout
                  </span>
                </button>
              </div>
            </div>

            {/* Carrousel publicitaire interactif partagé (3 cartes PC / 2 cartes mobile) */}
            {!searchQuery.trim() && renderInteractivePromoCarousel()}

            {/* ================================================================= */}
            {/* PRODUITS IMMÉDIATEMENT APRÈS LES PUBLICITÉS (EXACT DEMANDE USER)  */}
            {/* ================================================================= */}
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-stone-200/80 dark:border-slate-800 pb-2">
                <h2 className="text-base sm:text-xl font-black text-stone-950 dark:text-white tracking-tight flex items-center gap-2">
                  <span>Produits populaires</span>
                </h2>
              </div>

              {isLoadingProducts && productsList.length === 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                  {Array.from({ length: 12 }).map((_, sIdx) => (
                    <ProductCardSkeleton key={`home-skel-${sIdx}`} idx={sIdx} />
                  ))}
                </div>
              ) : homeProducts.length === 0 ? (
                <div className="py-14 px-4 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-xl bg-stone-200/70 dark:bg-slate-800 text-stone-700 dark:text-slate-300 flex items-center justify-center mx-auto">
                    <Package className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-extrabold text-stone-950 dark:text-white">Aucun produit trouvé</h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400">Essayez un autre mot-clé ou actualisez.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                  {homeProducts.map((item, idx) => renderProductCard(item, idx, idx < 4))}
                  {isLoadingMoreProducts &&
                    Array.from({ length: 4 }).map((_, mIdx) => (
                      <ProductCardSkeleton key={`more-skel-${mIdx}`} idx={mIdx} />
                    ))}
                </div>
              )}

              <div ref={infiniteProductsSentinelRef} className="w-full h-4" />
            </section>
          </div>
        )}

        {/* ================================================================= */}
        {/* MENU 2 : CATÉGORIES — 3 VUES PRO (SPLIT ALIBABA / PLEIN ÉCRAN / RAYON) */}
        {/* ================================================================= */}
        {activeSection === 'categories' && (() => {
          const normalizedCatQ = catSearchQuery.trim().toLowerCase();
          const filteredCategories = normalizedCatQ
            ? effectiveMarketCategories.filter((c) =>
                `${c.label} ${c.shortLabel} ${c.subtitle} ${c.keywords.join(' ')}`.toLowerCase().includes(normalizedCatQ)
              )
            : effectiveMarketCategories;

          const activeCatObj = activeCategory === 'all' ? null : effectiveMarketCategories.find((c) => c.id === activeCategory) || null;
          const splitRightProducts = categoryProducts;

          // ===============================================================
          // MODE 1 : VUE SPLIT (Par défaut — exact style Image 1, Mobile + PC)
          // Gauche : Catégories avec mini-icônes + bouton flèche → en haut
          // Droite : Fond doux orangé (#FCF3E9) + mini-pub 2s fixe en haut +
          //          petits produits carrés (photo + nom uniquement)
          // ===============================================================
          if (catViewMode === 'split') {
            return (
              <div
                style={{
                  top: `${splitHeaderBottomPx}px`,
                  bottom: isMobileViewport ? `${splitMobileBottomPx}px` : '0px',
                }}
                className={`fixed left-0 right-0 ${
                  isSidebarHidden ? 'md:left-0' : 'md:left-64'
                } z-20 flex flex-col bg-[#FAF8F6] dark:bg-[#0b0f19] animate-fadeIn transition-[left,top] duration-200`}
              >
                {/* En-tête compact Catégories + bouton Loupe juste derrière l'écriture "Catégories" */}
                <div className="shrink-0 px-3 sm:px-4 md:px-5 py-2 bg-[#FFFFFF] dark:bg-[#101624] border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <h1 className="text-base sm:text-lg font-black text-stone-950 dark:text-white tracking-tight shrink-0">
                      Catégories
                    </h1>

                    {/* Bouton Loupe juste derrière "Catégories" pour rechercher vite une catégorie */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsCatSearchOpen((prev) => {
                          const next = !prev;
                          if (next) {
                            window.setTimeout(() => catSearchInputRef.current?.focus(), 60);
                          } else {
                            setCatSearchQuery('');
                          }
                          return next;
                        });
                      }}
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center transition cursor-pointer shrink-0 active:scale-95 ${
                        isCatSearchOpen || catSearchQuery
                          ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950'
                          : 'bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-700'
                      }`}
                      title="Rechercher une catégorie"
                      aria-label="Rechercher une catégorie"
                    >
                      <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                    </button>

                    {/* Champ de recherche rapide de catégorie déplié à côté de la loupe */}
                    {isCatSearchOpen && (
                      <div className="flex-1 max-w-xs flex items-center bg-[#FAF8F6] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 rounded-lg px-2.5 py-1 animate-fadeIn">
                        <input
                          ref={catSearchInputRef}
                          type="text"
                          value={catSearchQuery}
                          onChange={(e) => setCatSearchQuery(e.target.value)}
                          placeholder="Trouver une catégorie..."
                          className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                        />
                        {catSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setCatSearchQuery('')}
                            className="p-0.5 text-stone-400 hover:text-stone-800 dark:hover:text-white cursor-pointer shrink-0"
                            aria-label="Effacer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Raccourci discret vers la vue produits complète du rayon choisi */}
                  <button
                    type="button"
                    onClick={() => {
                      setCatFeedOrigin('split');
                      setCatFeedSearchQuery('');
                      setIsCatFeedSearchOpen(false);
                      setCatViewMode('category_feed');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FCF3E9] dark:bg-[#192131] hover:bg-orange-100/70 dark:hover:bg-slate-800 text-stone-900 dark:text-white border border-orange-200/60 dark:border-slate-700 text-[11px] font-bold transition cursor-pointer shrink-0"
                  >
                    <span>{activeCatObj ? `Ouvrir ${activeCatObj.shortLabel}` : 'Voir tout en détail'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                {/* Corps Split 2 colonnes indépendantes (Mobile + Ordinateur) */}
                <div className="flex-1 min-h-0 flex w-full overflow-hidden">
                  {/* COLONNE GAUCHE : Bouton flèche → en haut + Liste des catégories (mini-icônes compactes) */}
                  <aside className="w-[118px] sm:w-[164px] md:w-[228px] lg:w-[258px] shrink-0 h-full flex flex-col bg-[#FAF8F6] dark:bg-[#0D1320] border-r border-stone-200/80 dark:border-slate-800">
                    {/* En haut de la colonne gauche : bouton flèche → pour étendre les catégories sur tout l'écran */}
                    <div className="shrink-0 p-1.5 sm:p-2 border-b border-stone-200/75 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setCatViewMode('expanded_categories');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="w-full py-1.5 px-2 sm:px-2.5 rounded-lg bg-[#FFFFFF] dark:bg-[#161E2E] hover:bg-stone-100 dark:hover:bg-slate-800 border border-stone-200/90 dark:border-slate-700 text-stone-900 dark:text-white text-[10px] sm:text-xs font-extrabold flex items-center justify-between gap-1 transition cursor-pointer active:scale-95 shadow-2xs"
                        title="Afficher toutes les catégories sur tout l'écran"
                      >
                        <span className="truncate">Tout voir</span>
                        <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#EA580C] shrink-0 stroke-[2.4]" />
                      </button>
                    </div>

                    {/* Liste défilable indépendamment à gauche */}
                    <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-1">
                      {/* Recommandés (par défaut quand aucune catégorie précise n'est sélectionnée) */}
                      {!normalizedCatQ && (
                        <button
                          type="button"
                          onClick={() => setActiveCategory('all')}
                          className={`relative w-full px-2 sm:px-3 py-2.5 sm:py-3 text-left flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                            activeCategory === 'all'
                              ? 'bg-[#FCF3E9] dark:bg-[#141A29] text-stone-950 dark:text-white font-black'
                              : 'text-stone-600 dark:text-slate-400 hover:bg-stone-200/45 dark:hover:bg-white/5 font-semibold'
                          }`}
                        >
                          {activeCategory === 'all' && (
                            <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#EA580C]" />
                          )}
                          <CategoryMiniIcon
                            id="all"
                            className={`w-3.5 h-3.5 shrink-0 ${
                              activeCategory === 'all' ? 'text-[#EA580C]' : 'text-stone-400 dark:text-slate-500'
                            }`}
                          />
                          <span className="text-[11px] sm:text-xs leading-tight line-clamp-2">
                            Recommandés
                          </span>
                        </button>
                      )}

                      {filteredCategories.length === 0 ? (
                        <div className="px-2.5 py-6 text-center text-[11px] text-stone-400 font-medium">
                          Aucune catégorie trouvée
                        </div>
                      ) : (
                        filteredCategories.map((cat) => {
                          const isSelected = activeCategory === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => {
                                setActiveCategory(cat.id);
                                setActiveSubcategoryFilter('');
                              }}
                              className={`relative w-full px-2 sm:px-3 py-2.5 sm:py-3 text-left flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#FCF3E9] dark:bg-[#141A29] text-stone-950 dark:text-white font-black'
                                  : 'text-stone-600 dark:text-slate-400 hover:bg-stone-200/45 dark:hover:bg-white/5 font-semibold'
                              }`}
                            >
                              {isSelected && (
                                <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#EA580C]" />
                              )}
                              <CategoryMiniIcon
                                id={cat.id}
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isSelected ? 'text-[#EA580C]' : 'text-stone-400 dark:text-slate-500'
                                }`}
                              />
                              <span className="text-[11px] sm:text-xs leading-tight line-clamp-2">
                                {cat.shortLabel}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </aside>

                  {/* COLONNE DROITE : Fond légèrement orangé (#FCF3E9) + Mini-pub fixe 2s + Produits carrés (nom seul) */}
                  <main className="flex-1 min-w-0 h-full flex flex-col bg-[#FCF3E9] dark:bg-[#10141F] overflow-hidden">
                    {/* Mini carte publicitaire rotative — uniquement si au moins 1 vraie campagne D1 active */}
                    {promoCards.length > 0 && (
                      <div className="shrink-0 px-2.5 sm:px-4 pt-2.5 pb-2 border-b border-orange-200/40 dark:border-slate-800/80 bg-[#FCF3E9] dark:bg-[#10141F]">
                        {renderMiniRotatingAdBanner()}
                      </div>
                    )}

                    {/* Zone produits défilable indépendamment sous la bannière publicitaire */}
                    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-2.5 sm:px-4 pt-3 pb-6 space-y-4">
                      {/* Titre de la section droite */}
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-xs sm:text-[15px] font-black text-stone-950 dark:text-white tracking-tight truncate">
                          {activeCatObj ? activeCatObj.label : 'Recommandations'}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setCatFeedOrigin('split');
                            setCatFeedSearchQuery('');
                            setIsCatFeedSearchOpen(false);
                            setCatViewMode('category_feed');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="text-[10.5px] sm:text-xs font-bold text-stone-700 dark:text-slate-300 hover:text-[#EA580C] inline-flex items-center gap-0.5 cursor-pointer shrink-0 transition-colors"
                        >
                          <span>Tout voir</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {activeCatObj && activeCatObj.subcategories && activeCatObj.subcategories.length > 0 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                          <button
                            type="button"
                            onClick={() => setActiveSubcategoryFilter('')}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer transition ${
                              !activeSubcategoryFilter
                                ? 'bg-[#EA580C] text-white'
                                : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-300 border border-stone-200 dark:border-slate-700'
                            }`}
                          >
                            Tout ({activeCatObj.subcategories.length})
                          </button>
                          {activeCatObj.subcategories.map((sub) => (
                            <button
                              key={sub}
                              type="button"
                              onClick={() => setActiveSubcategoryFilter(activeSubcategoryFilter === sub ? '' : sub)}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer transition ${
                                activeSubcategoryFilter === sub
                                  ? 'bg-[#EA580C] text-white'
                                  : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:border-orange-400'
                              }`}
                            >
                              {sub}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Grille de petits carrés produits avec leur nom SEULEMENT (3/ligne mobile, jusqu'à 7/ligne PC) */}
                      {isLoadingCatProducts && splitRightProducts.length === 0 ? (
                        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-2.5 sm:gap-3">
                          {Array.from({ length: 12 }).map((_, skIdx) => (
                            <div key={`sq-skel-${skIdx}`} className="space-y-1.5">
                              <div className="aspect-square rounded-xl skeleton-wave-box">
                                <div className="skeleton-wave-shimmer" />
                              </div>
                              <div className="h-2.5 w-4/5 mx-auto rounded skeleton-wave-box">
                                <div className="skeleton-wave-shimmer" />
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : splitRightProducts.length === 0 ? (
                        <div className="py-8 px-4 text-center space-y-2 rounded-xl bg-[#FFFFFF]/75 dark:bg-[#151C2B]/75 border border-stone-200/70 dark:border-slate-800">
                          <Package className="w-7 h-7 text-stone-400 mx-auto" />
                          <p className="text-xs font-bold text-stone-800 dark:text-slate-200">
                            {activeSubcategoryFilter
                              ? `Aucun article dans « ${activeSubcategoryFilter} » pour le moment`
                              : activeCatObj
                              ? `Aucun article dans « ${activeCatObj.shortLabel} » pour le moment`
                              : 'Aucun article trouvé pour le moment'}
                          </p>
                          {(activeCategory !== 'all' || activeSubcategoryFilter) && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveSubcategoryFilter('');
                                setActiveCategory('all');
                              }}
                              className="text-[11px] font-extrabold text-[#EA580C] hover:underline cursor-pointer"
                            >
                              Afficher les recommandations
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-2.5 sm:gap-3">
                            {splitRightProducts.map((item, idx) => {
                              const imgUrl = getProductImage(item);
                              return (
                                <button
                                  key={`sq-${item.id}`}
                                  type="button"
                                  onClick={() => onSelectProduct(item)}
                                  style={{ animationDelay: `${Math.min(idx % 14, 10) * 35}ms` }}
                                  className="market-card-reveal group flex flex-col items-center text-center cursor-pointer focus:outline-none"
                                >
                                  <div className="relative w-full aspect-square rounded-xl bg-[#FFFFFF] dark:bg-[#161E2E] border border-stone-200/75 dark:border-slate-800 p-1.5 sm:p-2 flex items-center justify-center overflow-hidden shadow-[0_2px_8px_-4px_rgba(0,0,0,0.06)] group-hover:shadow-md group-hover:-translate-y-0.5 transition-all">
                                    {imgUrl ? (
                                      <ProgressiveProductImage
                                        src={imgUrl}
                                        alt={item.title}
                                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                                      />
                                    ) : (
                                      <Package className="w-6 h-6 text-stone-300 dark:text-slate-600" />
                                    )}
                                  </div>
                                  <span className="mt-1.5 text-[10px] sm:text-[11.5px] font-semibold text-stone-900 dark:text-slate-200 line-clamp-2 leading-tight w-full px-0.5">
                                    {item.title}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {isLoadingMoreCatProducts && (
                            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-2.5 sm:gap-3 pt-2">
                              {Array.from({ length: 4 }).map((_, skIdx) => (
                                <div key={`sq-more-skel-${skIdx}`} className="aspect-square rounded-xl skeleton-wave-box">
                                  <div className="skeleton-wave-shimmer" />
                                </div>
                              ))}
                            </div>
                          )}
                          <div ref={catSentinelRef} className="w-full h-4" />
                        </>
                      )}
                    </div>
                  </main>
                </div>
              </div>
            );
          }

          // ===============================================================
          // MODE 2 : PLEIN ÉCRAN CATÉGORIES UNIQUEMENT (après clic sur flèche →)
          // En haut : Retour + Recherche catégorie + Carrousel pub comme à l'accueil
          // Contenu : Uniquement toutes les catégories sur tout l'écran
          // ===============================================================
          if (catViewMode === 'expanded_categories') {
            return (
              <div className="space-y-5 animate-fadeIn">
                {/* Barre supérieure : Retour + Titre + Recherche rapide de catégorie */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-stone-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCatViewMode('split');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1e2638] hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-900 dark:text-white border border-stone-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Retour</span>
                    </button>
                    <h1 className="text-base sm:text-xl font-black text-stone-950 dark:text-white tracking-tight truncate">
                      Toutes les catégories
                    </h1>
                  </div>

                  {/* Champ de recherche rapide pour trouver et cliquer une catégorie */}
                  <div className="w-full sm:w-72 flex items-center bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 focus-within:border-stone-900 dark:focus-within:border-white rounded-lg px-3 py-1.5 transition-colors">
                    <Search className="w-3.5 h-3.5 text-stone-500 shrink-0 mr-2" />
                    <input
                      type="text"
                      value={catSearchQuery}
                      onChange={(e) => setCatSearchQuery(e.target.value)}
                      placeholder="Rechercher une catégorie..."
                      className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                    />
                    {catSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setCatSearchQuery('')}
                        className="p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Carrousel publicitaire défilant en haut (identique à l'accueil) */}
                {renderInteractivePromoCarousel()}

                {/* Grille plein écran des CATÉGORIES SEULEMENT */}
                {filteredCategories.length === 0 ? (
                  <div className="py-14 text-center space-y-2">
                    <LayoutGrid className="w-9 h-9 text-stone-300 mx-auto" />
                    <h3 className="text-sm font-extrabold text-stone-950 dark:text-white">
                      Aucune catégorie pour « {catSearchQuery} »
                    </h3>
                    <button
                      type="button"
                      onClick={() => setCatSearchQuery('')}
                      className="px-4 py-1.5 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-xs font-bold cursor-pointer"
                    >
                      Afficher toutes les catégories
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                    {/* Carte Recommandations / Tout le catalogue */}
                    {!normalizedCatQ && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCategory('all');
                          setCatFeedOrigin('expanded_categories');
                          setCatFeedSearchQuery('');
                          setIsCatFeedSearchOpen(false);
                          setCatViewMode('category_feed');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="market-card-reveal group p-3.5 rounded-xl bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/80 dark:border-slate-800 hover:border-stone-400 dark:hover:border-slate-600 hover:-translate-y-0.5 transition-all text-left flex flex-col items-center justify-center gap-2.5 cursor-pointer shadow-[0_2px_10px_-4px_rgba(0,0,0,0.06)]"
                      >
                        <div className="w-14 h-14 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-950 flex items-center justify-center group-hover:scale-105 transition-transform">
                          <LayoutGrid className="w-6 h-6" />
                        </div>
                        <div className="text-center space-y-0.5 w-full">
                          <div className="text-xs sm:text-sm font-black text-stone-950 dark:text-white truncate">
                            Recommandations
                          </div>
                          <div className="text-[10.5px] text-stone-500 dark:text-slate-400 line-clamp-1">
                            Tous les rayons
                          </div>
                        </div>
                      </button>
                    )}

                    {filteredCategories.map((cat, idx) => (
                      <button
                        key={`full-cat-${cat.id}`}
                        type="button"
                        onClick={() => {
                          setActiveCategory(cat.id);
                          setCatFeedOrigin('expanded_categories');
                          setCatFeedSearchQuery('');
                          setIsCatFeedSearchOpen(false);
                          setCatViewMode('category_feed');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        style={{ animationDelay: `${Math.min(idx, 12) * 35}ms` }}
                        className="market-card-reveal group p-3.5 rounded-xl bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/80 dark:border-slate-800 hover:border-stone-400 dark:hover:border-slate-600 hover:-translate-y-0.5 transition-all text-left flex flex-col items-center justify-center gap-2.5 cursor-pointer shadow-[0_2px_10px_-4px_rgba(0,0,0,0.06)]"
                      >
                        <div className="w-14 h-14 rounded-xl bg-[#F5F4F2] dark:bg-[#1c2436] flex items-center justify-center p-2 group-hover:scale-105 transition-transform">
                          <CategoryStudioArt id={cat.id} className="w-10 h-10" />
                        </div>
                        <div className="text-center space-y-0.5 w-full">
                          <div className="text-xs sm:text-sm font-black text-stone-950 dark:text-white truncate">
                            {cat.shortLabel}
                          </div>
                          <div className="text-[10.5px] text-stone-500 dark:text-slate-400 line-clamp-1">
                            {cat.subtitle}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          // ===============================================================
          // MODE 3 : PRODUITS DU RAYON (100 % D1 en direct + pagination progressive au défilement + zéro pub défilante)
          // ===============================================================
          const feedQuery = catFeedSearchQuery.trim().toLowerCase();
          const displayedFeedProducts = categoryProducts;

          return (
            <div className="space-y-4 animate-fadeIn min-w-0 w-full max-w-full">
              {/* Barre supérieure : Retour au menu précédent + Titre du rayon + Bouton recherche */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-stone-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (catFeedOrigin === 'accueil') {
                        setActiveSection('accueil');
                        setCatViewMode('split');
                      } else {
                        setCatViewMode(catFeedOrigin);
                      }
                      setActiveSubcategoryFilter('');
                      setCatFeedSearchQuery('');
                      setIsCatFeedSearchOpen(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1e2638] hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-900 dark:text-white border border-stone-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Retour</span>
                  </button>

                  <div className="flex items-center gap-2 min-w-0">
                    <CategoryMiniIcon id={activeCategory} className="w-4 h-4 text-[#EA580C] shrink-0" />
                    <h1 className="text-base sm:text-xl font-black text-stone-950 dark:text-white tracking-tight truncate">
                      {activeCatObj ? activeCatObj.label : 'Recommandations StudyMarket'}
                    </h1>
                  </div>
                </div>

                {/* Bouton / champ recherche dans ce rayon */}
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  {isCatFeedSearchOpen ? (
                    <div className="flex-1 sm:w-64 flex items-center bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 focus-within:border-stone-900 dark:focus-within:border-white rounded-lg px-2.5 py-1.5 animate-fadeIn">
                      <Search className="w-3.5 h-3.5 text-stone-500 shrink-0 mr-2" />
                      <input
                        ref={catFeedSearchInputRef}
                        type="text"
                        value={catFeedSearchQuery}
                        onChange={(e) => setCatFeedSearchQuery(e.target.value)}
                        placeholder={`Rechercher dans ${activeCatObj ? activeCatObj.shortLabel : 'ce rayon'}...`}
                        className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCatFeedSearchQuery('');
                          setIsCatFeedSearchOpen(false);
                        }}
                        className="p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                        aria-label="Fermer la recherche"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setIsCatFeedSearchOpen(true);
                        window.setTimeout(() => catFeedSearchInputRef.current?.focus(), 60);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 hover:border-stone-900 text-stone-800 dark:text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Rechercher</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Sous-catégories alignées horizontalement (quand on entre via une catégorie) — zéro pub défilante */}
              {activeCatObj && activeCatObj.subcategories && activeCatObj.subcategories.length > 0 && (
                <div className="w-full max-w-full min-w-0 overflow-hidden">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 w-full max-w-full">
                    <button
                      type="button"
                      onClick={() => setActiveSubcategoryFilter('')}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer transition ${
                        !activeSubcategoryFilter
                          ? 'bg-[#EA580C] text-white shadow-xs'
                          : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:border-orange-400'
                      }`}
                    >
                      Tout ({activeCatObj.subcategories.length})
                    </button>
                    {activeCatObj.subcategories.map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setActiveSubcategoryFilter(activeSubcategoryFilter === sub ? '' : sub)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer transition ${
                          activeSubcategoryFilter === sub
                            ? 'bg-[#EA580C] text-white shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:border-orange-400'
                        }`}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Produits du rayon chargés en direct depuis D1 avec pagination progressive au défilement */}
              {isLoadingCatProducts && displayedFeedProducts.length === 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                  {Array.from({ length: 12 }).map((_, sIdx) => (
                    <ProductCardSkeleton key={`cat-feed-skel-${sIdx}`} idx={sIdx} />
                  ))}
                </div>
              ) : displayedFeedProducts.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2.5">
                  <Package className="w-9 h-9 text-stone-300 mx-auto" />
                  <h3 className="text-base font-extrabold text-stone-950 dark:text-white">
                    {feedQuery
                      ? `Aucun résultat pour « ${catFeedSearchQuery} »`
                      : activeSubcategoryFilter
                      ? `Aucun produit dans « ${activeSubcategoryFilter} » pour le moment`
                      : 'Aucun produit dans ce rayon pour le moment'}
                  </h3>
                  <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                    {feedQuery && (
                      <button
                        type="button"
                        onClick={() => setCatFeedSearchQuery('')}
                        className="px-4 py-2 rounded-lg bg-stone-200 dark:bg-slate-800 text-stone-900 dark:text-white text-xs font-bold cursor-pointer"
                      >
                        Effacer la recherche
                      </button>
                    )}
                    {activeSubcategoryFilter && (
                      <button
                        type="button"
                        onClick={() => setActiveSubcategoryFilter('')}
                        className="px-4 py-2 rounded-lg bg-stone-200 dark:bg-slate-800 text-stone-900 dark:text-white text-xs font-bold cursor-pointer"
                      >
                        Tout le rayon
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubcategoryFilter('');
                        setActiveCategory('all');
                      }}
                      className="px-4 py-2 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-xs font-bold cursor-pointer"
                    >
                      Voir tout le catalogue
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                    {displayedFeedProducts.map((item, idx) => renderProductCard(item, idx, true))}
                    {isLoadingMoreCatProducts &&
                      Array.from({ length: 4 }).map((_, mIdx) => (
                        <ProductCardSkeleton key={`cat-more-skel-${mIdx}`} idx={mIdx} />
                      ))}
                  </div>
                  <div ref={catSentinelRef} className="w-full h-4" />
                </>
              )}
            </div>
          );
        })()}

        {/* ================================================================= */}
        {/* MENU 3 : OFFRES FLASH & BONS PLANS (100 % D1 — zéro fausse carte) */}
        {/* ================================================================= */}
        {activeSection === 'offres' && (() => {
          const activeFlashHeroes = liveAds.flashDealsHero
            .map((h) => ({ hero: h, rem: computeRealRemaining(h.endAt) }))
            .filter((entry) => entry.rem && !entry.rem.expired);
          const currentEntry =
            activeFlashHeroes.length > 0
              ? activeFlashHeroes[activeFlashHeroIdx % activeFlashHeroes.length]
              : null;

          const handleOpenFlashHero = async (hero: (typeof liveAds.flashDealsHero)[number]) => {
            trackAdEvent(hero.campaignId, 'click', hero.productId || '', 'offres');
            if (hero.targetScope === 'category' && hero.targetCategory) {
              openCategoryFeedDirect(hero.targetCategory, 'accueil');
              return;
            }
            if (hero.targetScope === 'shop' || hero.targetScope === 'all_shop_products') {
              setSelectedShop({ id: hero.sellerId, name: hero.shopName });
              setShopInsideSearch('');
              setIsShopInsideSearchOpen(false);
              navigateSection('boutiques');
              return;
            }
            if (hero.productId) {
              const foundLocal =
                liveOfferProducts.find((p) => p.id === hero.productId) ||
                productsList.find((p) => p.id === hero.productId);
              if (foundLocal) {
                onSelectProduct(foundLocal);
                return;
              }
              try {
                const detailRes = await StudyCloudAPI.getProductById(hero.productId);
                const rawProd = detailRes?.data || (detailRes as any)?.product;
                if (detailRes?.success && rawProd) {
                  onSelectProduct(mapApiRowToMarketplaceProduct(rawProd));
                  return;
                }
              } catch {}
            }
            setSelectedShop({ id: hero.sellerId, name: hero.shopName });
            navigateSection('boutiques');
          };

          return (
          <div className="space-y-4 sm:space-y-5 animate-fadeIn">
            {/* Hero Offre Flash 100 % RÉEL depuis D1 — masqué proprement si aucune campagne Vente Flash active */}
            {currentEntry && currentEntry.rem && (
              <div
                onClick={() => handleOpenFlashHero(currentEntry.hero)}
                className="relative rounded-2xl sm:rounded-[22px] overflow-hidden bg-gradient-to-r from-[#1C100B] via-[#9A3412] to-[#EA580C] border border-orange-400/35 p-3.5 sm:p-5 md:p-6 shadow-[0_12px_30px_-14px_rgba(234,88,12,0.45)] text-white cursor-pointer group transition-all hover:shadow-[0_16px_36px_-12px_rgba(234,88,12,0.58)]"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-5">
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                    {currentEntry.hero.image && (
                      <div className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-xl bg-white p-1.5 shadow-lg shrink-0 flex items-center justify-center overflow-hidden">
                        <img
                          src={currentEntry.hero.image}
                          alt={currentEntry.hero.title}
                          className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                        />
                      </div>
                    )}
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FDE047] text-stone-950 text-[9.5px] sm:text-[10px] font-black uppercase tracking-wider">
                          <Zap className="w-3 h-3 fill-current" />
                          <span>{currentEntry.hero.badge || 'VENTE FLASH'}</span>
                        </span>
                        {currentEntry.hero.discountPct > 0 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-white text-[#C2410C] text-[10px] font-black">
                            -{Math.round(currentEntry.hero.discountPct)}%
                          </span>
                        )}
                        <span className="text-[10.5px] font-semibold text-orange-100/90 truncate">
                          {currentEntry.hero.shopName}
                        </span>
                      </div>

                      <h1 className="text-[15px] sm:text-xl md:text-2xl font-black tracking-tight leading-snug line-clamp-2">
                        {currentEntry.hero.title}
                      </h1>

                      <p className="hidden sm:block text-xs text-orange-100/90 font-medium line-clamp-1">
                        {currentEntry.hero.subtitle}
                      </p>

                      {currentEntry.hero.promoPrice > 0 && (
                        <div className="flex items-baseline gap-2 pt-0.5">
                          <span className="text-sm sm:text-lg font-black text-[#FDE047]">
                            {Math.round(currentEntry.hero.promoPrice).toLocaleString('fr-FR')} FCFA
                          </span>
                          {currentEntry.hero.originalPrice > currentEntry.hero.promoPrice && (
                            <span className="text-[11px] sm:text-xs font-semibold text-orange-200/80 line-through">
                              {Math.round(currentEntry.hero.originalPrice).toLocaleString('fr-FR')} FCFA
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end justify-between gap-2.5 shrink-0">
                    <div className="grid grid-cols-4 gap-1.5 sm:gap-2 w-full max-w-[236px] sm:max-w-none sm:w-auto">
                      {[
                        { value: pad2(currentEntry.rem.days), label: 'JOURS' },
                        { value: pad2(currentEntry.rem.hours), label: 'HRS' },
                        { value: pad2(currentEntry.rem.mins), label: 'MINS' },
                        { value: pad2(currentEntry.rem.secs), label: 'SECS' },
                      ].map((unit) => (
                        <div
                          key={unit.label}
                          className="h-10 sm:w-14 sm:h-[58px] md:w-16 md:h-[62px] rounded-lg sm:rounded-xl border border-white/25 flex flex-col items-center justify-center"
                          style={{ backgroundColor: 'rgba(0, 0, 0, 0.28)' }}
                        >
                          <span className="text-sm sm:text-xl font-black leading-none">{unit.value}</span>
                          <span className="text-[7px] sm:text-[8.5px] font-bold tracking-widest text-amber-200 mt-0.5">
                            {unit.label}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-[#C2410C] text-[11px] font-extrabold shadow-xs">
                        <span>{currentEntry.hero.cta || 'Profiter de l’offre'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                      {activeFlashHeroes.length > 1 && (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {activeFlashHeroes.map((entry, idx) => (
                            <button
                              key={entry.hero.campaignId}
                              type="button"
                              onClick={() => setActiveFlashHeroIdx(idx)}
                              aria-label={`Offre Flash ${idx + 1}`}
                              className={`h-2 rounded-full transition-all cursor-pointer ${
                                idx === activeFlashHeroIdx % activeFlashHeroes.length
                                  ? 'w-5 bg-[#FDE047]'
                                  : 'w-2 bg-white/40 hover:bg-white/70'
                              }`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Onglets de filtre Offres — boutons rectangulaires sobres */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {(
                [
                  { id: 'all', label: 'Toutes les offres', Icon: Zap },
                  { id: 'wholesale', label: 'Vente en gros', Icon: Layers },
                  { id: 'boosted', label: 'Produits Vedettes', Icon: Award },
                  { id: 'budget', label: 'Petits prix', Icon: Tag },
                  { id: 'recent', label: 'Nouveautés', Icon: TrendingUp },
                ] as const
              ).map((tab) => {
                const Icon = tab.Icon;
                const active = offerTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOfferTab(tab.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950 border-stone-900 dark:border-white'
                        : 'bg-[#FFFFFF] dark:bg-[#131926] text-stone-700 dark:text-slate-200 border-stone-200/85 dark:border-slate-700 hover:border-stone-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {renderSortFilterBar(offerProducts.length)}

            {isLoadingOfferProducts && offerProducts.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                {Array.from({ length: 8 }).map((_, sIdx) => (
                  <ProductCardSkeleton key={`offer-skel-${sIdx}`} idx={sIdx} />
                ))}
              </div>
            ) : offerProducts.length === 0 ? (
              <div className="py-14 text-center">
                <Tag className="w-10 h-10 text-stone-300 mx-auto mb-2" />
                <h3 className="text-base font-extrabold text-stone-950 dark:text-white">Aucune offre disponible</h3>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                  {offerProducts.map((item, idx) => renderProductCard(item, idx, true))}
                  {isLoadingMoreOfferProducts &&
                    Array.from({ length: 4 }).map((_, mIdx) => (
                      <ProductCardSkeleton key={`offer-more-skel-${mIdx}`} idx={mIdx} />
                    ))}
                </div>
                <div ref={offerSentinelRef} className="w-full h-4" />
              </>
            )}
          </div>
          );
        })()}

        {/* ================================================================= */}
        {/* MENU 4 : BOUTIQUES VÉRIFIÉES (Split Spécialités + Plein Écran +   */}
        {/* Mes Boutiques Favorites + Vue Intérieure avec Loupe & Étoile)     */}
        {/* ================================================================= */}
        {activeSection === 'boutiques' && (() => {
          const activeShopObj = selectedShop ? shopsList.find((s) => s.id === selectedShop.id) : null;

          // Carte boutique professionnelle compacte :
          // - Étoile jaune (ajouter/retirer des boutiques favorites)
          // - 2 aperçus produits uniquement
          // - Bouton orange rectangulaire "Voir la boutique"
          const renderShopCard = (
            shop: (typeof shopsList)[number],
            idx: number,
            compactInSplit = false
          ) => {
            const isFavShop = favoriteShopIds.includes(shop.id);
            const previewProducts = shop.products.slice(0, 2);
            return (
              <div
                key={shop.id}
                onClick={() => {
                  setSelectedShop({ id: shop.id, name: shop.name });
                  setShopInsideSearch('');
                  setIsShopInsideSearchOpen(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                style={{ animationDelay: `${Math.min(idx % 12, 10) * 35}ms` }}
                className={`market-card-reveal group bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/80 dark:border-slate-800 hover:border-orange-300/90 dark:hover:border-slate-600 hover:shadow-[0_10px_24px_-12px_rgba(234,88,12,0.22)] transition-all cursor-pointer flex flex-col justify-between min-w-0 ${
                  compactInSplit
                    ? 'rounded-lg sm:rounded-xl p-1.5 sm:p-3 gap-1.5 sm:gap-2.5'
                    : 'rounded-xl p-2 sm:p-3 gap-2 sm:gap-2.5'
                }`}
              >
                {/* En-tête boutique : avatar + nom + vérifié + bouton étoile jaune favori */}
                <div className={`flex items-start justify-between ${compactInSplit ? 'gap-1 sm:gap-2' : 'gap-1.5 sm:gap-2'}`}>
                  <div className={`flex items-start min-w-0 flex-1 ${compactInSplit ? 'gap-1.5 sm:gap-2' : 'gap-1.5 sm:gap-2'}`}>
                    <div
                      className={`bg-stone-900 dark:bg-stone-800 text-white font-black flex items-center justify-center overflow-hidden shrink-0 ${
                        compactInSplit
                          ? 'w-6 h-6 sm:w-10 sm:h-10 rounded-md sm:rounded-lg text-[9px] sm:text-xs'
                          : 'w-7 h-7 sm:w-10 sm:h-10 rounded-lg text-[10px] sm:text-xs'
                      }`}
                    >
                      {shop.avatar ? (
                        <img src={shop.avatar} alt={shop.name} className="w-full h-full object-cover" />
                      ) : (
                        shop.name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
                        <h3
                          className={`font-black text-stone-950 dark:text-white truncate leading-tight ${
                            compactInSplit ? 'text-[10px] sm:text-[13px]' : 'text-[11px] sm:text-[13px]'
                          }`}
                        >
                          {shop.name}
                        </h3>
                        {shop.isVerified && (
                          <BadgeCheck
                            className={`text-blue-600 dark:text-blue-400 shrink-0 ${
                              compactInSplit ? 'w-2.5 h-2.5 sm:w-3.5 sm:h-3.5' : 'w-3 h-3 sm:w-3.5 sm:h-3.5'
                            }`}
                          />
                        )}
                      </div>
                      <p
                        className={`text-stone-500 dark:text-slate-400 flex items-center gap-0.5 sm:gap-1 truncate mt-0.5 ${
                          compactInSplit ? 'text-[8.5px] sm:text-[10px]' : 'text-[9.5px] sm:text-[10px]'
                        }`}
                      >
                        <MapPin className="w-2 h-2 sm:w-2.5 sm:h-2.5 text-stone-400 shrink-0" />
                        <span className="truncate">
                          {[shop.school, shop.country].filter(Boolean).join(' • ') || 'StudyCloud'}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Bouton Enregistrer la boutique (sobre, style pro — zéro étoile gadget) */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavoriteShop(shop.id);
                    }}
                    className={`border flex items-center justify-center shrink-0 transition cursor-pointer active:scale-90 ${
                      compactInSplit
                        ? 'w-5 h-5 sm:w-7 sm:h-7 rounded-md sm:rounded-lg'
                        : 'w-6 h-6 sm:w-7 sm:h-7 rounded-lg'
                    } ${
                      isFavShop
                        ? 'bg-stone-900 dark:bg-white border-stone-900 dark:border-white text-white dark:text-stone-950'
                        : 'bg-[#FAF8F6] dark:bg-[#1a2233] border-stone-200/80 dark:border-slate-700 text-stone-400 hover:text-stone-900 dark:hover:text-white hover:border-stone-400'
                    }`}
                    title={isFavShop ? 'Retirer des boutiques enregistrées' : 'Enregistrer cette boutique'}
                    aria-label={isFavShop ? 'Retirer des boutiques enregistrées' : 'Enregistrer cette boutique'}
                  >
                    <Bookmark
                      className={`${
                        compactInSplit ? 'w-2.5 h-2.5 sm:w-3.5 sm:h-3.5' : 'w-3 h-3 sm:w-3.5 sm:h-3.5'
                      } ${isFavShop ? 'fill-current' : ''}`}
                    />
                  </button>
                </div>

                {/* Aperçu de 2 produits seulement */}
                <div className={`grid grid-cols-2 ${compactInSplit ? 'gap-1 sm:gap-1.5' : 'gap-1 sm:gap-1.5'}`}>
                  {previewProducts.map((p) => {
                    const pImg = getProductImage(p);
                    return (
                      <div
                        key={p.id}
                        className={`aspect-square bg-[#F5F4F2] dark:bg-[#1a2233] border border-stone-100 dark:border-slate-800 flex items-center justify-center overflow-hidden ${
                          compactInSplit ? 'rounded-md sm:rounded-lg p-0.5 sm:p-1.5' : 'rounded-lg p-1 sm:p-1.5'
                        }`}
                      >
                        {pImg ? (
                          <ProgressiveProductImage
                            src={pImg}
                            alt={p.title}
                            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <Package className="w-4 h-4 sm:w-5 sm:h-5 text-stone-300 dark:text-slate-600" />
                        )}
                      </div>
                    );
                  })}
                  {previewProducts.length === 1 && (
                    <div
                      className={`aspect-square bg-[#FAF8F6] dark:bg-[#161e2e] border border-dashed border-stone-200/80 dark:border-slate-800 flex items-center justify-center ${
                        compactInSplit ? 'rounded-md sm:rounded-lg' : 'rounded-lg'
                      }`}
                    >
                      <Store className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-300 dark:text-slate-600" />
                    </div>
                  )}
                </div>

                {/* Bouton rectangulaire "Voir la boutique" teinté avec la couleur choisie par le vendeur */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedShop({ id: shop.id, name: shop.name });
                    setShopInsideSearch('');
                    setIsShopInsideSearchOpen(false);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  style={{
                    backgroundColor: shop.themeAccent || '#EA580C',
                    color: getAccentContrastText(shop.themeAccent || '#EA580C'),
                    border: isVeryLightAccent(shop.themeAccent) ? '1px solid #cbd5e1' : 'none',
                  }}
                  className={`w-full hover:brightness-105 font-extrabold flex items-center justify-center transition cursor-pointer active:scale-[0.98] shadow-2xs ${
                    compactInSplit
                      ? 'py-1 sm:py-2 px-1 sm:px-2 rounded-md sm:rounded-lg text-[9.5px] sm:text-xs gap-1'
                      : 'py-1.5 sm:py-2 px-2 rounded-lg text-[10.5px] sm:text-xs gap-1 sm:gap-1.5'
                  }`}
                >
                  {compactInSplit ? (
                    <>
                      <span className="sm:hidden truncate">Voir</span>
                      <span className="hidden sm:inline truncate">Voir la boutique</span>
                    </>
                  ) : (
                    <span className="truncate">Voir la boutique</span>
                  )}
                  <ArrowRight className={`${compactInSplit ? 'w-2.5 h-2.5 sm:w-3.5 sm:h-3.5' : 'w-3 h-3 sm:w-3.5 sm:h-3.5'} shrink-0`} />
                </button>
              </div>
            );
          };

          // ===============================================================
          // VUE INTÉRIEURE D'UNE BOUTIQUE (Style Page Pro Facebook : Retour EN HAUT,
          // Bannière continue bord à bord mince sur PC, ZÉRO cadre autour, 100 % D1 live)
          // ===============================================================
          if (selectedShop) {
            const isSelectedShopFav = favoriteShopIds.includes(selectedShop.id);
            const liveHoursText = (() => {
              const rawH = selectedShopLiveProfile?.hours_json;
              if (!rawH) return activeShopObj?.hoursText || '';
              try {
                const parsed = typeof rawH === 'string' ? JSON.parse(rawH) : rawH;
                return String(parsed?.text || '').trim() || activeShopObj?.hoursText || '';
              } catch {
                return activeShopObj?.hoursText || '';
              }
            })();

            const resolvedShop = {
              id: selectedShop.id,
              name: selectedShopLiveProfile?.shop_name || activeShopObj?.name || selectedShop.name,
              avatar: selectedShopLiveProfile?.shop_avatar_url || activeShopObj?.avatar || '',
              bannerUrl: selectedShopLiveProfile?.shop_banner_url || activeShopObj?.bannerUrl || '',
              bannerFitMode:
                (selectedShopLiveProfile?.banner_fit_mode || activeShopObj?.bannerFitMode) === 'reduced'
                  ? ('reduced' as const)
                  : ('full' as const),
              bannerPosY: Number(selectedShopLiveProfile?.banner_pos_y ?? activeShopObj?.bannerPosY ?? 50),
              shopCategory: selectedShopLiveProfile?.shop_category || activeShopObj?.shopCategory || '',
              shopSpecialties: (() => {
                const raw = Array.isArray(selectedShopLiveProfile?.shop_specialties)
                  ? selectedShopLiveProfile.shop_specialties
                  : Array.isArray(activeShopObj?.shopSpecialties)
                  ? activeShopObj.shopSpecialties
                  : [];
                const cleaned = Array.from(new Set(raw.map((s: any) => String(s || '').trim()).filter(Boolean))).slice(0, 5) as string[];
                if (cleaned.length > 0) return cleaned;
                const fallback = String(selectedShopLiveProfile?.shop_category || activeShopObj?.shopCategory || '').trim();
                return fallback ? [fallback] : [];
              })(),
              city: selectedShopLiveProfile?.city || activeShopObj?.city || '',
              country: selectedShopLiveProfile?.country || activeShopObj?.country || '',
              school: activeShopObj?.school || '',
              hoursText: liveHoursText,
              description: selectedShopLiveProfile?.shop_description || activeShopObj?.description || '',
              termsOfSale: selectedShopLiveProfile?.terms_of_sale || activeShopObj?.termsOfSale || '',
              returnPolicy: selectedShopLiveProfile?.return_policy || activeShopObj?.returnPolicy || '',
              promoBannerText: selectedShopLiveProfile?.promo_banner_text || activeShopObj?.promoBannerText || '',
              themeAccent: selectedShopLiveProfile?.theme_accent || activeShopObj?.themeAccent || '#EA580C',
              displayOrderMode: selectedShopLiveProfile?.display_order_mode || activeShopObj?.displayOrderMode || 'newest',
              isVerified: Number(selectedShopLiveProfile?.is_verified ?? (activeShopObj?.isVerified ? 1 : 0)) === 1,
              subscriberCount: Number(selectedShopLiveProfile?.subscriber_count ?? activeShopObj?.subscriberCount ?? 0),
              isFollowed: followedSellerIds.includes(selectedShop.id),
            };

            const rawShopProducts = applySaleModeFilter(selectedShopProducts);
            const orderMode = resolvedShop.displayOrderMode;
            const orderedShopProducts =
              orderMode === 'best_sellers'
                ? [...rawShopProducts].sort((a, b) => Number(b.sales || 0) - Number(a.sales || 0))
                : orderMode === 'price_asc'
                ? [...rawShopProducts].sort(
                    (a, b) => (parseNumericPrice(a.price) ?? 999999999) - (parseNumericPrice(b.price) ?? 999999999)
                  )
                : orderMode === 'promos'
                ? [...rawShopProducts].sort((a, b) => Number(b.promo_price || 0) - Number(a.promo_price || 0))
                : sortProducts(rawShopProducts);
            const allShopProducts = orderedShopProducts;

            // Catégories personnalisées créées par cette boutique (en base + produits rattachés)
            const shopOwnCategories = (() => {
              const map = new Map<string, { id: string; name: string; count: number }>();
              for (const sc of remoteShopCategories) {
                if (String(sc.seller_id) === String(selectedShop.id)) {
                  map.set(String(sc.id), { id: String(sc.id), name: String(sc.name), count: 0 });
                }
              }
              for (const p of allShopProducts) {
                const cid = String(p.shop_category_id || '').trim();
                const cname = String(p.shop_category_name || '').trim();
                if (cid && cname) {
                  const cur = map.get(cid);
                  if (cur) cur.count += 1;
                  else map.set(cid, { id: cid, name: cname, count: 1 });
                }
              }
              return Array.from(map.values());
            })();

            const shopProducts = allShopProducts.filter((p) => {
              if (
                selectedShopCategoryId !== 'all' &&
                String(p.shop_category_id || '') !== selectedShopCategoryId
              ) {
                return false;
              }
              return true;
            });

            const accentColor = resolvedShop.themeAccent || '#EA580C';
            const accentText = getAccentContrastText(accentColor);
            const lightAccent = isVeryLightAccent(accentColor);
            const bannerFit = resolvedShop.bannerFitMode;
            const bannerPosY = resolvedShop.bannerPosY;

            return (
              <div className="space-y-4 animate-fadeIn">
                {/* BARRE SUPÉRIEURE AU-DESSUS DE LA COUVERTURE (Image 3 : Bouton Retour tout en haut à gauche) */}
                <div className="flex items-center justify-between gap-2 -mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedShop(null);
                      setShopInsideSearch('');
                      setIsShopInsideSearchOpen(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#161e2e] hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-900 dark:text-white border border-stone-200/90 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Retour</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsShopInsideSearchOpen((prev) => {
                          const next = !prev;
                          if (next) {
                            window.setTimeout(() => shopInsideSearchInputRef.current?.focus(), 60);
                          } else {
                            setShopInsideSearch('');
                          }
                          return next;
                        });
                      }}
                      className={`md:hidden w-8 h-8 rounded-lg border flex items-center justify-center transition cursor-pointer active:scale-95 ${
                        isShopInsideSearchOpen || shopInsideSearch
                          ? 'bg-stone-900 dark:bg-white border-stone-900 dark:border-white text-white dark:text-stone-950'
                          : 'bg-[#FFFFFF] dark:bg-[#161e2e] border-stone-200/90 dark:border-slate-700 text-stone-700 dark:text-slate-200'
                      }`}
                      title="Rechercher un produit dans cette boutique"
                      aria-label="Rechercher un produit dans cette boutique"
                    >
                      <Search className="w-4 h-4 stroke-[2.2]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleFavoriteShop(selectedShop.id)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer active:scale-95 ${
                        isSelectedShopFav
                          ? 'bg-stone-900 dark:bg-white border-stone-900 dark:border-white text-white dark:text-stone-950'
                          : 'bg-[#FFFFFF] dark:bg-[#161e2e] border-stone-200/90 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-stone-400'
                      }`}
                      title={isSelectedShopFav ? 'Retirer des boutiques enregistrées' : 'Enregistrer cette boutique'}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${isSelectedShopFav ? 'fill-current' : ''}`} />
                      <span>{isSelectedShopFav ? 'Enregistrée' : 'Enregistrer'}</span>
                    </button>
                  </div>
                </div>

                {/* COUVERTURE CONTINUE BORD À BORD DE A À Z (Image 2 : zéro cadre, mince sur PC, hauteur conservée sur mobile) */}
                {resolvedShop.bannerUrl && (
                  <div className="relative -mx-3 sm:-mx-4 md:-mx-5 h-44 sm:h-52 md:h-[210px] lg:h-[235px] xl:h-[250px] overflow-hidden bg-stone-200 dark:bg-slate-900">
                    {bannerFit === 'reduced' ? (
                      <>
                        <img
                          src={resolvedShop.bannerUrl}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-85 brightness-95"
                        />
                        <img
                          src={resolvedShop.bannerUrl}
                          alt={resolvedShop.name}
                          className="relative z-10 w-full h-full object-contain block"
                          style={{ objectPosition: `center ${bannerPosY}%` }}
                        />
                      </>
                    ) : (
                      <img
                        src={resolvedShop.bannerUrl}
                        alt={resolvedShop.name}
                        className="w-full h-full object-cover block"
                        style={{ objectPosition: `center ${bannerPosY}%` }}
                      />
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/35 via-black/10 to-transparent pointer-events-none" />
                  </div>
                )}

                {/* IDENTITÉ BOUTIQUE DIRECTEMENT SUR LE FOND DE LA PAGE (Style Facebook Pro, ZÉRO ligne autour) */}
                <section
                  className={`${
                    resolvedShop.bannerUrl ? '-mt-10 sm:-mt-12 relative z-10' : 'pt-1'
                  } pb-4 border-b border-stone-200/80 dark:border-slate-800 space-y-3.5`}
                >
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                    <div className="flex items-end gap-3.5 sm:gap-4 min-w-0">
                      <div
                        className={`w-20 h-20 sm:w-24 sm:h-24 rounded-2xl font-black text-xl flex items-center justify-center overflow-hidden shrink-0 shadow-md ${
                          resolvedShop.bannerUrl
                            ? 'ring-4 ring-[#FAF8F6] dark:ring-[#0b0f19] bg-white dark:bg-slate-900'
                            : 'bg-stone-900 dark:bg-slate-800'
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

                      <div className="space-y-1 min-w-0 flex-1 pb-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h1 className="text-xl sm:text-2xl lg:text-[26px] font-black text-stone-950 dark:text-white tracking-tight truncate">
                            {resolvedShop.name}
                          </h1>
                          {resolvedShop.isVerified && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/12 text-blue-600 dark:text-blue-400 text-[10.5px] font-bold">
                              <BadgeCheck className="w-3.5 h-3.5" />
                              <span>Vérifiée</span>
                            </span>
                          )}
                          {resolvedShop.shopSpecialties && resolvedShop.shopSpecialties.length > 0 ? (
                            resolvedShop.shopSpecialties.map((spTag) => (
                              <span
                                key={`vitrine-sp-${spTag}`}
                                className="px-2 py-0.5 rounded-md bg-stone-200/75 dark:bg-slate-800 text-stone-700 dark:text-slate-300 text-[10.5px] font-bold"
                              >
                                {spTag}
                              </span>
                            ))
                          ) : resolvedShop.shopCategory ? (
                            <span className="px-2 py-0.5 rounded-md bg-stone-200/75 dark:bg-slate-800 text-stone-700 dark:text-slate-300 text-[10.5px] font-bold">
                              {resolvedShop.shopCategory}
                            </span>
                          ) : null}
                          {resolvedShop.isFollowed && (
                            <span className="px-2 py-0.5 rounded-md bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-[10.5px] font-bold">
                              Abonné
                            </span>
                          )}
                        </div>

                        <div className="flex items-center flex-wrap gap-x-3.5 gap-y-1 text-xs text-stone-600 dark:text-slate-400 font-medium">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            <span>
                              {[resolvedShop.city, resolvedShop.country, resolvedShop.school, resolvedShop.hoursText]
                                .filter(Boolean)
                                .join(' · ') || 'Boutique StudyMarket'}
                            </span>
                          </span>
                          {resolvedShop.subscriberCount > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              <span>
                                {resolvedShop.subscriberCount} abonné{resolvedShop.subscriberCount > 1 ? 's' : ''}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions droites : Recherche produits dans la boutique (PC) + ClipTok */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="hidden md:flex items-center w-64 lg:w-72 bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-200 dark:border-slate-700 focus-within:border-stone-900 dark:focus-within:border-white rounded-lg px-2.5 py-2 transition-colors">
                        <Search className="w-3.5 h-3.5 text-stone-400 shrink-0 mr-2" />
                        <input
                          type="text"
                          value={shopInsideSearch}
                          onChange={(e) => setShopInsideSearch(e.target.value)}
                          placeholder="Rechercher dans cette boutique..."
                          className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                        />
                        {shopInsideSearch && (
                          <button
                            type="button"
                            onClick={() => setShopInsideSearch('')}
                            className="p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                            aria-label="Effacer la recherche"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {onOpenClipTok && selectedShop.id && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenClipTok({
                              targetUserId: selectedShop.id,
                              targetName: resolvedShop.name,
                              targetAvatar: resolvedShop.avatar,
                              targetRole: 'boutique',
                              product: allShopProducts[0],
                            })
                          }
                          className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition active:scale-95"
                        >
                          <MessageCircle className="w-3.5 h-3.5 fill-white/15" />
                          <span>Discuter sur ClipTok</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {resolvedShop.description && (
                    <p className="text-xs sm:text-[13px] text-stone-600 dark:text-slate-300 leading-relaxed max-w-3xl break-words">
                      {resolvedShop.description}
                    </p>
                  )}

                  {(resolvedShop.returnPolicy || resolvedShop.termsOfSale) && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11.5px] text-stone-500 dark:text-slate-400">
                      {resolvedShop.returnPolicy && (
                        <span className="inline-flex items-center gap-1.5">
                          <RotateCcw className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                          <span>{resolvedShop.returnPolicy}</span>
                        </span>
                      )}
                      {resolvedShop.termsOfSale && (
                        <span className="inline-flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                          <span>{resolvedShop.termsOfSale}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {resolvedShop.promoBannerText && (
                    <div
                      className="px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2"
                      style={{
                        backgroundColor: lightAccent ? '#f1f5f9' : `${accentColor}14`,
                        color: lightAccent ? '#0f172a' : accentColor,
                      }}
                    >
                      <Tag className="w-3.5 h-3.5 shrink-0" />
                      <span className="break-words">{resolvedShop.promoBannerText}</span>
                    </div>
                  )}

                  {/* Champ de recherche produits dépliable sur Mobile dans la boutique */}
                  {isShopInsideSearchOpen && (
                    <div className="md:hidden flex items-center bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 focus-within:border-stone-900 dark:focus-within:border-white rounded-lg px-3 py-2 animate-fadeIn">
                      <Search className="w-3.5 h-3.5 text-stone-500 shrink-0 mr-2" />
                      <input
                        ref={shopInsideSearchInputRef}
                        type="text"
                        value={shopInsideSearch}
                        onChange={(e) => setShopInsideSearch(e.target.value)}
                        placeholder={`Rechercher un produit chez ${resolvedShop.name}...`}
                        className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                      />
                      {shopInsideSearch && (
                        <button
                          type="button"
                          onClick={() => setShopInsideSearch('')}
                          className="p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                          aria-label="Effacer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </section>

                {/* Actualités & Annonces publiées par cette boutique */}
                {shopAnnouncements.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-stone-900 dark:text-white">
                      <Megaphone className="w-3.5 h-3.5 text-stone-600 dark:text-slate-300" />
                      <span>Actualités de la boutique ({shopAnnouncements.length})</span>
                    </div>
                    <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                      {shopAnnouncements.slice(0, 6).map((ann) => {
                        const kindLabel =
                          ann.kind === 'new_arrival'
                            ? 'Nouveauté'
                            : ann.kind === 'subscriber_offer'
                            ? 'Offre abonnés'
                            : 'Annonce';
                        const linkedProd = ann.product_id
                          ? allShopProducts.find((p) => p.id === ann.product_id)
                          : null;
                        return (
                          <div
                            key={ann.id}
                            className="min-w-[250px] max-w-[320px] shrink-0 p-3 rounded-xl bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/80 dark:border-slate-800 space-y-1.5 shadow-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="px-2 py-0.5 rounded-full text-[9.5px] font-black"
                                style={
                                  lightAccent
                                    ? { backgroundColor: '#f1f5f9', color: '#0f172a' }
                                    : { backgroundColor: `${accentColor}1f`, color: accentColor }
                                }
                              >
                                {kindLabel}
                              </span>
                              <span className="text-[10px] text-stone-400">
                                {new Date(ann.created_at).toLocaleDateString('fr-FR')}
                              </span>
                            </div>
                            <div className="text-xs font-extrabold text-stone-950 dark:text-white line-clamp-1">
                              {ann.title}
                            </div>
                            <p className="text-[11px] text-stone-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                              {ann.body}
                            </p>
                            {linkedProd && (
                              <button
                                type="button"
                                onClick={() => onSelectProduct(linkedProd)}
                                className="text-[10.5px] font-black hover:underline cursor-pointer inline-flex items-center gap-1 pt-0.5"
                                style={{ color: lightAccent ? '#ea580c' : accentColor }}
                              >
                                <Package className="w-3 h-3" />
                                <span className="truncate max-w-[200px]">Voir : {linkedProd.title}</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Vidéos produits publiées par cette boutique */}
                {shopVideos.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-stone-900 dark:text-white">
                      <Video className="w-3.5 h-3.5 text-stone-600 dark:text-slate-300" />
                      <span>Vidéos de la boutique ({shopVideos.length})</span>
                    </div>
                    <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                      {shopVideos.map((vid) => {
                        const linkedProd = vid.product_id
                          ? allShopProducts.find((p) => p.id === vid.product_id)
                          : null;
                        const posterImg = vid.thumbnail_url || (linkedProd ? getProductImage(linkedProd) : '');
                        return (
                          <button
                            key={vid.id}
                            type="button"
                            onClick={() => handleOpenShopVideo(vid)}
                            className="group min-w-[185px] sm:min-w-[210px] max-w-[220px] shrink-0 text-left rounded-xl overflow-hidden bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/80 dark:border-slate-800 hover:border-orange-400/70 shadow-xs transition cursor-pointer"
                          >
                            <div className="relative h-28 bg-stone-950 flex items-center justify-center overflow-hidden">
                              {posterImg ? (
                                <img
                                  src={posterImg}
                                  alt={vid.title}
                                  className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
                                />
                              ) : (
                                <Video className="w-8 h-8 text-stone-600" />
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent flex items-center justify-center">
                                <div className="w-9 h-9 rounded-full bg-orange-500/90 group-hover:bg-orange-500 text-white flex items-center justify-center shadow-lg transition-transform group-hover:scale-110">
                                  <Play className="w-4 h-4 fill-white ml-0.5" />
                                </div>
                              </div>
                              <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9.5px] font-black">
                                {vid.duration_sec}s
                              </span>
                              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9.5px] font-bold flex items-center gap-0.5">
                                <Eye className="w-2.5 h-2.5 text-sky-300" />
                                {Number(vid.views || 0).toLocaleString('fr-FR')}
                              </span>
                            </div>
                            <div className="p-2.5 space-y-0.5">
                              <div className="text-[11.5px] font-extrabold text-stone-950 dark:text-white line-clamp-1">
                                {vid.title}
                              </div>
                              <div className="text-[10px] text-orange-500 font-bold truncate">
                                {linkedProd?.title || vid.product_title || 'Présentation boutique'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sections / Catégories personnalisées de cette boutique (« Tout » + rayons créés par le vendeur) */}
                {shopOwnCategories.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setSelectedShopCategoryId('all')}
                      style={
                        selectedShopCategoryId === 'all'
                          ? {
                              backgroundColor: accentColor,
                              color: accentText,
                              borderColor: lightAccent ? '#94a3b8' : accentColor,
                            }
                          : undefined
                      }
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                        selectedShopCategoryId === 'all'
                          ? 'shadow-sm'
                          : 'bg-white dark:bg-[#131926] border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-stone-400'
                      }`}
                    >
                      Tout ({allShopProducts.length})
                    </button>
                    {shopOwnCategories.map((sc) => {
                      const active = selectedShopCategoryId === sc.id;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setSelectedShopCategoryId(sc.id)}
                          style={
                            active
                              ? {
                                  backgroundColor: accentColor,
                                  color: accentText,
                                  borderColor: lightAccent ? '#94a3b8' : accentColor,
                                }
                              : undefined
                          }
                          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                            active
                              ? 'shadow-sm'
                              : 'bg-white dark:bg-[#131926] border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-stone-400'
                          }`}
                        >
                          {sc.name} ({sc.count})
                        </button>
                      );
                    })}
                  </div>
                )}

                {renderSortFilterBar(shopProducts.length)}

                {isLoadingSelectedShop && shopProducts.length === 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                    {Array.from({ length: 12 }).map((_, sIdx) => (
                      <ProductCardSkeleton key={`shop-prod-skel-${sIdx}`} idx={sIdx} />
                    ))}
                  </div>
                ) : shopProducts.length === 0 ? (
                  <div className="py-12 text-center space-y-2.5">
                    <Package className="w-9 h-9 text-stone-300 dark:text-slate-600 mx-auto" />
                    <h3 className="text-sm sm:text-base font-extrabold text-stone-950 dark:text-white">
                      {shopInsideSearch ? `Aucun produit trouvé pour « ${shopInsideSearch} »` : 'Aucun produit publié'}
                    </h3>
                    {shopInsideSearch && (
                      <button
                        type="button"
                        onClick={() => setShopInsideSearch('')}
                        className="px-3.5 py-1.5 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-xs font-bold cursor-pointer"
                      >
                        Afficher tous les produits de la boutique
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                      {shopProducts.map((item, idx) => renderProductCard(item, idx, true))}
                      {isLoadingMoreSelectedShop &&
                        Array.from({ length: 4 }).map((_, mIdx) => (
                          <ProductCardSkeleton key={`shop-prod-more-${mIdx}`} idx={mIdx} />
                        ))}
                    </div>
                    <div ref={selectedShopSentinelRef} className="w-full h-4" />
                  </>
                )}
              </div>
            );
          }

          // Filtrage des spécialités D1 (40+) et boutiques pour Split / Plein Écran / Favorites
          const normalizedShopQ = shopSearch.trim().toLowerCase();
          const filteredSpecialties = normalizedShopQ
            ? effectiveShopSpecialties.filter((sp) =>
                `${sp.label} ${sp.shortLabel} ${sp.keywords.join(' ')}`.toLowerCase().includes(normalizedShopQ)
              )
            : effectiveShopSpecialties;

          const activeSpecialtyObj =
            activeShopSpecialty === 'all'
              ? null
              : effectiveShopSpecialties.find((s) => s.id === activeShopSpecialty) || null;

          const favoriteShops = shopsList.filter((shop) => favoriteShopIds.includes(shop.id));

          const searchFilteredShops = normalizedShopQ
            ? shopsList.filter((shop) => {
                const hay = [
                  shop.name,
                  shop.school || '',
                  shop.filiere || '',
                  shop.country || '',
                  ...shop.products.map((p) => `${p.title} ${p.category || ''}`),
                ]
                  .join(' ')
                  .toLowerCase();
                return hay.includes(normalizedShopQ);
              })
            : shopsList;

          const splitRightShops =
            activeShopSpecialty === 'all'
              ? searchFilteredShops
              : searchFilteredShops.filter((shop) => shopMatchesSpecialty(shop, activeShopSpecialty));

          // ===============================================================
          // MODE 1 : VUE SPLIT BOUTIQUES (Par défaut — même architecture pro que Catégories)
          // Gauche : Flèche → (Tout voir plein écran) + Spécialités (Produits électriques, Cosmétiques...)
          // Droite : Fond léger orangé (#FCF3E9) + Pubs boutiques défilantes fixes + 4 boutiques/ligne PC
          // ===============================================================
          if (shopViewMode === 'split') {
            return (
              <div
                style={{
                  top: `${splitHeaderBottomPx}px`,
                  bottom: isMobileViewport ? `${splitMobileBottomPx}px` : '0px',
                }}
                className={`fixed left-0 right-0 ${
                  isSidebarHidden ? 'md:left-0' : 'md:left-64'
                } z-20 flex flex-col bg-[#FAF8F6] dark:bg-[#0b0f19] animate-fadeIn transition-[left,top] duration-200`}
              >
                {/* En-tête compact : Boutiques + bouton Loupe recherche + bouton Mes boutiques favorites */}
                <div className="shrink-0 px-3 sm:px-4 md:px-5 py-2 bg-[#FFFFFF] dark:bg-[#101624] border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <h1 className="text-base sm:text-lg font-black text-stone-950 dark:text-white tracking-tight shrink-0">
                      Boutiques
                    </h1>

                    {/* Bouton Loupe juste derrière "Boutiques" */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsShopSearchOpen((prev) => {
                          const next = !prev;
                          if (next) {
                            window.setTimeout(() => shopSearchInputRef.current?.focus(), 60);
                          } else {
                            setShopSearch('');
                          }
                          return next;
                        });
                      }}
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center transition cursor-pointer shrink-0 active:scale-95 ${
                        isShopSearchOpen || shopSearch
                          ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950'
                          : 'bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-700'
                      }`}
                      title="Rechercher une boutique ou spécialité"
                      aria-label="Rechercher une boutique ou spécialité"
                    >
                      <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                    </button>

                    {/* Champ de recherche rapide déplié */}
                    {isShopSearchOpen && (
                      <div className="flex-1 max-w-xs flex items-center bg-[#FAF8F6] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 rounded-lg px-2.5 py-1 animate-fadeIn">
                        <input
                          ref={shopSearchInputRef}
                          type="text"
                          value={shopSearch}
                          onChange={(e) => setShopSearch(e.target.value)}
                          placeholder="Chercher une boutique..."
                          className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                        />
                        {shopSearch && (
                          <button
                            type="button"
                            onClick={() => setShopSearch('')}
                            className="p-0.5 text-stone-400 hover:text-stone-800 dark:hover:text-white cursor-pointer shrink-0"
                            aria-label="Effacer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bouton "Boutiques enregistrées" sobre et professionnel */}
                  <button
                    type="button"
                    onClick={() => {
                      setShopViewMode('favorite_shops');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-900 dark:text-white border border-stone-200 dark:border-slate-700 text-[11px] sm:text-xs font-extrabold transition cursor-pointer shrink-0 active:scale-95"
                    title="Afficher mes boutiques enregistrées"
                  >
                    <Bookmark className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Boutiques enregistrées</span>
                    <span className="sm:hidden">Enregistrées</span>
                    {favoriteShops.length > 0 && (
                      <span className="px-1.5 py-[1px] rounded bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-[10px] font-black leading-none">
                        {favoriteShops.length}
                      </span>
                    )}
                  </button>
                </div>

                {/* Corps Split 2 colonnes indépendantes */}
                <div className="flex-1 min-h-0 flex w-full overflow-hidden">
                  {/* COLONNE GAUCHE : Flèche → (Tout voir plein écran) + Spécialités */}
                  <aside className="w-[104px] sm:w-[162px] md:w-[204px] lg:w-[224px] shrink-0 h-full flex flex-col bg-[#FAF8F6] dark:bg-[#0D1320] border-r border-stone-200/80 dark:border-slate-800">
                    {/* En haut de la colonne gauche : bouton flèche → pour afficher TOUTES les boutiques sur tout l'écran */}
                    <div className="shrink-0 p-1.5 sm:p-2 border-b border-stone-200/75 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedShopSpecialty('all');
                          setIsFullShopSearchOpen(false);
                          setShopViewMode('expanded_shops');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="w-full py-1.5 px-2 sm:px-2.5 rounded-lg bg-[#FFFFFF] dark:bg-[#161E2E] hover:bg-stone-100 dark:hover:bg-slate-800 border border-stone-200/90 dark:border-slate-700 text-stone-900 dark:text-white text-[10px] sm:text-xs font-extrabold flex items-center justify-between gap-1 transition cursor-pointer active:scale-95 shadow-2xs"
                        title="Afficher toutes les boutiques sur tout l'écran"
                      >
                        <span className="truncate">Tout voir</span>
                        <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#EA580C] shrink-0 stroke-[2.4]" />
                      </button>
                    </div>

                    {/* Liste des spécialités défilable indépendamment */}
                    <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-1">
                      {/* Recommandées par défaut (quand aucune spécialité n'est cliquée) */}
                      {!normalizedShopQ && (
                        <button
                          type="button"
                          onClick={() => setActiveShopSpecialty('all')}
                          className={`relative w-full px-2 sm:px-3 py-2.5 sm:py-3 text-left flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                            activeShopSpecialty === 'all'
                              ? 'bg-[#FCF3E9] dark:bg-[#141A29] text-stone-950 dark:text-white font-black'
                              : 'text-stone-600 dark:text-slate-400 hover:bg-stone-200/45 dark:hover:bg-white/5 font-semibold'
                          }`}
                        >
                          {activeShopSpecialty === 'all' && (
                            <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#EA580C]" />
                          )}
                          <ShopSpecialtyMiniIcon
                            id="all"
                            className={`w-3.5 h-3.5 shrink-0 ${
                              activeShopSpecialty === 'all' ? 'text-[#EA580C]' : 'text-stone-400 dark:text-slate-500'
                            }`}
                          />
                          <span className="text-[11px] sm:text-xs leading-tight line-clamp-2">
                            Recommandées
                          </span>
                        </button>
                      )}

                      {filteredSpecialties.length === 0 ? (
                        <div className="px-2.5 py-6 text-center text-[11px] text-stone-400 font-medium">
                          Aucune spécialité
                        </div>
                      ) : (
                        filteredSpecialties.map((spec) => {
                          const isSelected = activeShopSpecialty === spec.id;
                          return (
                            <button
                              key={spec.id}
                              type="button"
                              onClick={() => setActiveShopSpecialty(spec.id)}
                              className={`relative w-full px-2 sm:px-3 py-2.5 sm:py-3 text-left flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#FCF3E9] dark:bg-[#141A29] text-stone-950 dark:text-white font-black'
                                  : 'text-stone-600 dark:text-slate-400 hover:bg-stone-200/45 dark:hover:bg-white/5 font-semibold'
                              }`}
                            >
                              {isSelected && (
                                <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#EA580C]" />
                              )}
                              <ShopSpecialtyMiniIcon
                                id={spec.id}
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isSelected ? 'text-[#EA580C]' : 'text-stone-400 dark:text-slate-500'
                                }`}
                              />
                              <span className="text-[11px] sm:text-xs leading-tight line-clamp-2">
                                {spec.shortLabel}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </aside>

                  {/* COLONNE DROITE : Fond légèrement orangé (#FCF3E9) + Pubs boutiques fixes + 4 boutiques/ligne PC */}
                  <main className="flex-1 min-w-0 h-full flex flex-col bg-[#FCF3E9] dark:bg-[#10141F] overflow-hidden">
                    {/* Cartes publicitaires des boutiques fixes en haut — uniquement si au moins 1 vraie campagne Boutique active */}
                    {shopPromoCards.length > 0 && (
                      <div className="shrink-0 px-2.5 sm:px-4 pt-2.5 pb-2 border-b border-orange-200/40 dark:border-slate-800/80 bg-[#FCF3E9] dark:bg-[#10141F]">
                        {renderMiniRotatingAdBanner(shopPromoCards)}
                      </div>
                    )}

                    {/* Zone boutiques défilable indépendamment (2 boutiques/ligne sur portable, 4 sur PC) */}
                    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-1.5 sm:px-4 pt-2.5 sm:pt-3 pb-6 space-y-3 sm:space-y-4">
                      <div className="flex items-center justify-between gap-1.5 sm:gap-2 px-0.5">
                        <h2 className="text-[11.5px] sm:text-[15px] font-black text-stone-950 dark:text-white tracking-tight truncate">
                          {activeSpecialtyObj ? activeSpecialtyObj.label : 'Boutiques recommandées'}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedShopSpecialty(activeShopSpecialty);
                            setIsFullShopSearchOpen(false);
                            setShopViewMode('expanded_shops');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="text-[10px] sm:text-xs font-bold text-stone-700 dark:text-slate-300 hover:text-[#EA580C] inline-flex items-center gap-0.5 cursor-pointer shrink-0 transition-colors"
                        >
                          <span>Tout voir</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isLoadingDirectoryShops && shopsList.length === 0 ? (
                        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-3">
                          {Array.from({ length: 8 }).map((_, sIdx) => (
                            <div
                              key={`shop-skel-${sIdx}`}
                              className="bg-[#FFFFFF] dark:bg-[#131926] rounded-lg sm:rounded-xl border border-stone-200/80 dark:border-slate-800 p-1.5 sm:p-3 space-y-2"
                            >
                              <div className="flex items-center gap-1.5 sm:gap-2">
                                <div className="w-6 h-6 sm:w-9 sm:h-9 rounded-md sm:rounded-lg skeleton-wave-box shrink-0">
                                  <div className="skeleton-wave-shimmer" />
                                </div>
                                <div className="flex-1 space-y-1">
                                  <div className="h-2.5 sm:h-3 w-3/4 rounded skeleton-wave-box">
                                    <div className="skeleton-wave-shimmer" />
                                  </div>
                                  <div className="h-2 sm:h-2.5 w-1/2 rounded skeleton-wave-box">
                                    <div className="skeleton-wave-shimmer" />
                                  </div>
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-1 sm:gap-1.5">
                                <div className="aspect-square rounded-md sm:rounded-lg skeleton-wave-box">
                                  <div className="skeleton-wave-shimmer" />
                                </div>
                                <div className="aspect-square rounded-md sm:rounded-lg skeleton-wave-box">
                                  <div className="skeleton-wave-shimmer" />
                                </div>
                              </div>
                              <div className="h-6 sm:h-8 rounded-md sm:rounded-lg skeleton-wave-box">
                                <div className="skeleton-wave-shimmer" />
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : splitRightShops.length === 0 ? (
                        <div className="space-y-4">
                          <div className="py-5 px-3 text-center space-y-1.5 rounded-xl bg-[#FFFFFF]/70 dark:bg-[#151C2B]/70 border border-orange-200/45 dark:border-slate-800">
                            <Store className="w-7 h-7 text-stone-400 mx-auto" />
                            <p className="text-xs font-bold text-stone-800 dark:text-slate-200">
                              {activeSpecialtyObj
                                ? `Aucune boutique dans « ${activeSpecialtyObj.shortLabel} » pour le moment`
                                : 'Aucune boutique ne correspond à votre recherche'}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveShopSpecialty('all');
                                setShopSearch('');
                              }}
                              className="text-[11px] font-extrabold text-[#EA580C] hover:underline cursor-pointer"
                            >
                              Voir les boutiques recommandées
                            </button>
                          </div>

                          {shopsList.length > 0 && (
                            <div className="space-y-2">
                              <h3 className="text-xs sm:text-sm font-black text-stone-900 dark:text-white px-0.5">
                                Boutiques recommandées pour vous
                              </h3>
                              <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-3">
                                {shopsList.map((shop, idx) => renderShopCard(shop, idx, true))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-3">
                            {splitRightShops.map((shop, idx) => renderShopCard(shop, idx, true))}
                          </div>
                          {isLoadingMoreDirectoryShops && (
                            <div className="py-2 text-center text-xs font-semibold text-stone-400">
                              Chargement des boutiques suivantes…
                            </div>
                          )}
                          <div ref={shopsSentinelRef} className="w-full h-4" />
                        </>
                      )}
                    </div>
                  </main>
                </div>
              </div>
            );
          }

          // ===============================================================
          // MODE 2 & 3 : PLEIN ÉCRAN (TOUTES LES BOUTIQUES, SPÉCIALITÉ OU MES FAVORITES)
          // Barre haut : [← Retour] | [🔍 Loupe / Champ compact] | [⭐ Favorites (N)]
          // Ligne 2    : Titre ("Toutes les boutiques" / Spécialité / "Mes favorites") + [Toutes]
          // Grille     : 2 boutiques/ligne sur portable, 4 sur ordinateur
          // ===============================================================
          const isFavoritesView = shopViewMode === 'favorite_shops';
          const activeExpandedSpecialtyObj =
            !isFavoritesView && expandedShopSpecialty !== 'all'
              ? effectiveShopSpecialties.find((s) => s.id === expandedShopSpecialty) || null
              : null;

          const baseFullShops = isFavoritesView
            ? favoriteShops
            : activeExpandedSpecialtyObj
            ? shopsList.filter((shop) => shopMatchesSpecialty(shop, activeExpandedSpecialtyObj.id))
            : shopsList;

          const fullDisplayedShops = normalizedShopQ
            ? baseFullShops.filter((shop) => {
                const hay = [
                  shop.name,
                  shop.school || '',
                  shop.filiere || '',
                  shop.country || '',
                  ...shop.products.map((p) => `${p.title} ${p.category || ''}`),
                ]
                  .join(' ')
                  .toLowerCase();
                return hay.includes(normalizedShopQ);
              })
            : baseFullShops;

          const fullViewHeading = isFavoritesView
            ? 'Mes boutiques favorites'
            : activeExpandedSpecialtyObj
            ? activeExpandedSpecialtyObj.label
            : 'Toutes les boutiques';

          const isShowingAllShops = !isFavoritesView && !activeExpandedSpecialtyObj;

          return (
            <div className="space-y-3.5 sm:space-y-5 animate-fadeIn">
              {/* En-tête compact à 2 niveaux (Image 2) */}
              <div className="space-y-2.5 pb-2.5 border-b border-stone-200/80 dark:border-slate-800">
                {/* Ligne 1 : [← Retour] | [🔍 Loupe / Champ compact au milieu] | [⭐ Favorites en haut à droite] */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsFullShopSearchOpen(false);
                      setShopViewMode('split');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1e2638] hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-900 dark:text-white border border-stone-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Retour</span>
                  </button>

                  {/* Zone centrale : Bouton Loupe qui déploie un champ court et bien calibré juste à sa place */}
                  <div className="flex-1 min-w-0 flex items-center justify-center">
                    {isFullShopSearchOpen || shopSearch ? (
                      <div className="w-full max-w-[175px] sm:max-w-[260px] flex items-center bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 focus-within:border-[#EA580C] rounded-lg px-2 py-1 transition-colors animate-fadeIn">
                        <Search className="w-3.5 h-3.5 text-stone-500 shrink-0 mr-1.5" />
                        <input
                          ref={fullShopSearchInputRef}
                          type="text"
                          value={shopSearch}
                          onChange={(e) => setShopSearch(e.target.value)}
                          placeholder="Chercher..."
                          className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setShopSearch('');
                            setIsFullShopSearchOpen(false);
                          }}
                          className="p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-white cursor-pointer shrink-0"
                          aria-label="Fermer la recherche"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setIsFullShopSearchOpen(true);
                          window.setTimeout(() => fullShopSearchInputRef.current?.focus(), 60);
                        }}
                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#FFFFFF] dark:bg-[#161e2e] hover:bg-stone-100 dark:hover:bg-slate-800 border border-stone-200/90 dark:border-slate-700 text-stone-700 dark:text-slate-200 flex items-center justify-center transition cursor-pointer active:scale-95 shrink-0 shadow-2xs"
                        title="Rechercher une boutique"
                        aria-label="Rechercher une boutique"
                      >
                        <Search className="w-4 h-4 stroke-[2.2]" />
                      </button>
                    )}
                  </div>

                  {/* Bouton Boutiques enregistrées en haut à droite */}
                  <button
                    type="button"
                    onClick={() => {
                      setShopViewMode('favorite_shops');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 shrink-0 active:scale-95 ${
                      isFavoritesView
                        ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950 border-stone-900 dark:border-white'
                        : 'bg-[#FFFFFF] dark:bg-[#1a2233] text-stone-700 dark:text-slate-200 border-stone-200/85 dark:border-slate-700 hover:border-stone-400'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 shrink-0 ${isFavoritesView ? 'fill-current' : ''}`} />
                    <span>Enregistrées ({favoriteShops.length})</span>
                  </button>
                </div>

                {/* Ligne 2 : Titre déplacé vers le bas ("Toutes les boutiques" ou Spécialité choisie) + Bouton "Toutes" */}
                <div className="flex items-center justify-between gap-2">
                  <h1 className="text-sm sm:text-lg font-black text-stone-950 dark:text-white tracking-tight flex items-center gap-1.5 min-w-0">
                    {isFavoritesView && (
                      <Bookmark className="w-4 h-4 sm:w-5 sm:h-5 text-stone-800 dark:text-white shrink-0" />
                    )}
                    {activeExpandedSpecialtyObj && (
                      <ShopSpecialtyMiniIcon
                        id={activeExpandedSpecialtyObj.id}
                        className="w-4 h-4 text-[#EA580C] shrink-0"
                      />
                    )}
                    <span className="truncate">{fullViewHeading}</span>
                    <span className="text-[11px] sm:text-xs font-bold text-stone-400 dark:text-slate-500 shrink-0">
                      ({fullDisplayedShops.length})
                    </span>
                  </h1>

                  <button
                    type="button"
                    onClick={() => {
                      setExpandedShopSpecialty('all');
                      setShopViewMode('expanded_shops');
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold border transition cursor-pointer shrink-0 active:scale-95 ${
                      isShowingAllShops
                        ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950 border-stone-900 dark:border-white'
                        : 'bg-[#FFFFFF] dark:bg-[#1a2233] text-stone-700 dark:text-slate-200 border-stone-200/85 dark:border-slate-700 hover:border-stone-400'
                    }`}
                  >
                    Toutes
                  </button>
                </div>
              </div>

              {/* Cartes publicitaires des boutiques qui défilent en haut */}
              {renderInteractivePromoCarousel(shopPromoCards)}

              {/* Grille 2 boutiques sur la même ligne sur portable, 4 sur ordinateur */}
              {isLoadingDirectoryShops && fullDisplayedShops.length === 0 ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
                  {Array.from({ length: 8 }).map((_, sIdx) => (
                    <div
                      key={`full-shop-skel-${sIdx}`}
                      className="h-52 rounded-xl bg-stone-200/60 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              ) : fullDisplayedShops.length === 0 ? (
                <div className="py-12 text-center space-y-2.5">
                  {isFavoritesView ? (
                    <Bookmark className="w-10 h-10 text-stone-300 mx-auto" />
                  ) : (
                    <Store className="w-10 h-10 text-stone-300 mx-auto" />
                  )}
                  <h3 className="text-sm sm:text-base font-extrabold text-stone-950 dark:text-white">
                    {isFavoritesView
                      ? 'Aucune boutique enregistrée pour le moment'
                      : activeExpandedSpecialtyObj
                      ? `Aucune boutique dans « ${activeExpandedSpecialtyObj.shortLabel} » pour le moment`
                      : 'Aucune boutique trouvée'}
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                    {isFavoritesView
                      ? 'Appuyez sur le signet sur n’importe quelle boutique pour l’enregistrer ici et la retrouver rapidement.'
                      : activeExpandedSpecialtyObj
                      ? 'Aucune boutique vérifiée ne correspond encore à cette spécialité.'
                      : 'Aucune boutique ne correspond à votre recherche.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShopSearch('');
                      setExpandedShopSpecialty('all');
                      setShopViewMode('expanded_shops');
                    }}
                    className="px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] text-white text-xs font-extrabold cursor-pointer"
                  >
                    {isFavoritesView || activeExpandedSpecialtyObj
                      ? 'Découvrir toutes les boutiques'
                      : 'Réinitialiser la recherche'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
                    {fullDisplayedShops.map((shop, idx) => renderShopCard(shop, idx, false))}
                  </div>
                  {!isFavoritesView && isLoadingMoreDirectoryShops && (
                    <div className="py-2 text-center text-xs font-semibold text-stone-400">
                      Chargement des boutiques suivantes…
                    </div>
                  )}
                  {!isFavoritesView && <div ref={shopsSentinelRef} className="w-full h-4" />}
                </>
              )}
            </div>
          );
        })()}

        {/* ================================================================= */}
        {/* MENU 5 : FAVORIS (En-tête ultra-compact sur mobile — Image 2)     */}
        {/* ================================================================= */}
        {activeSection === 'favoris' && (
          <div className="space-y-3.5 sm:space-y-5 animate-fadeIn">
            <div className="pb-2 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Heart className="w-4 h-4 sm:w-5 sm:h-5 text-rose-500 fill-rose-500 shrink-0" />
                <h1 className="text-sm sm:text-xl font-black text-stone-950 dark:text-white tracking-tight truncate">
                  Mes Favoris ({wishlistProducts.length})
                </h1>
              </div>

              {wishlistIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setWishlistIds([])}
                  className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-slate-800 border border-stone-300 dark:border-slate-700 hover:bg-stone-100 text-stone-800 dark:text-slate-200 text-[11px] sm:text-xs font-bold transition cursor-pointer shrink-0"
                >
                  Vider
                </button>
              )}
            </div>

            {isLoadingFavProducts && wishlistProducts.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                {Array.from({ length: 8 }).map((_, sIdx) => (
                  <ProductCardSkeleton key={`fav-skel-${sIdx}`} idx={sIdx} />
                ))}
              </div>
            ) : wishlistProducts.length === 0 ? (
              <div className="py-14 px-4 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-stone-200/60 dark:bg-slate-800 text-stone-700 dark:text-slate-300 flex items-center justify-center mx-auto">
                  <Heart className="w-6 h-6" />
                </div>
                <h3 className="text-base font-extrabold text-stone-950 dark:text-white">Aucun produit favori</h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                  Appuyez sur le cœur d'un produit pour l'ajouter à votre sélection personnelle.
                </p>
                <button
                  type="button"
                  onClick={() => navigateSection('accueil')}
                  className="px-5 py-2.5 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 font-bold text-xs cursor-pointer"
                >
                  Explorer StudyMarket
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                {wishlistProducts.map((item, idx) => renderProductCard(item, idx, true))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* MENU 6 : MON PANIER (Bande haute compacte + Mes commandes + Total fixe en bas) */}
        {/* ================================================================= */}
        {activeSection === 'panier' && (
          <div className={`space-y-3.5 sm:space-y-5 animate-fadeIn ${cartProducts.length > 0 ? 'pb-20 sm:pb-24' : ''}`}>
            {/* Bande haute réduite verticalement + bouton "Voir mes commandes" à droite */}
            <div className="pb-2 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => navigateSection('accueil')}
                  className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1e2638] hover:bg-stone-100 text-stone-900 dark:text-white border border-stone-300 dark:border-slate-700 font-bold text-xs flex items-center gap-1 transition cursor-pointer shrink-0 active:scale-95"
                  title="Retour à l'accueil"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Retour</span>
                </button>
                <h1 className="text-sm sm:text-lg font-black text-stone-950 dark:text-white flex items-center gap-1.5 truncate">
                  <ShoppingCart className="w-4 h-4 text-stone-900 dark:text-white shrink-0" />
                  <span className="truncate">Mon Panier ({cartProducts.length})</span>
                </h1>
              </div>

              <button
                type="button"
                onClick={() => navigateSection('commandes')}
                className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-stone-900 dark:bg-white hover:bg-stone-800 dark:hover:bg-stone-200 text-white dark:text-stone-950 font-bold text-[11px] sm:text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95"
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span>Mes commandes</span>
                {ordersList.filter((o) =>
                  ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status)
                ).length > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded bg-[#EA580C] text-white text-[9.5px] font-black flex items-center justify-center">
                    {
                      ordersList.filter((o) =>
                        ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status)
                      ).length
                    }
                  </span>
                )}
              </button>
            </div>

            {orderFeedbackBanner && (
              <div
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 animate-fadeIn ${
                  orderFeedbackBanner.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                <span>{orderFeedbackBanner.text}</span>
                <button
                  type="button"
                  onClick={() => setOrderFeedbackBanner(null)}
                  className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {cartProducts.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-stone-200/60 dark:bg-slate-800 text-stone-700 dark:text-slate-300 flex items-center justify-center mx-auto">
                  <ShoppingCart className="w-6 h-6" />
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-stone-950 dark:text-white">Votre panier est vide</h3>
                <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                  Ajoutez des articles depuis StudyMarket pour préparer vos commandes rapidement !
                </p>
                <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => navigateSection('accueil')}
                    className="px-4 py-2 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 font-bold text-xs transition cursor-pointer"
                  >
                    Découvrir la Marketplace
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateSection('commandes')}
                    className="px-4 py-2 rounded-lg bg-[#FFFFFF] dark:bg-slate-800 border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>Voir mes commandes</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                {cartProducts.map((item) => {
                  const imgUrl = getProductImage(item);
                  const cInfo = getProductCardDkdSummary(item);
                  const cShowUnit = cInfo.saleMode === 'wholesale_only' || (cInfo.unitName && cInfo.unitName !== 'Pièce');
                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectProduct(item)}
                      className="bg-[#FFFFFF] dark:bg-[#131926] rounded-xl border border-stone-200/80 dark:border-slate-800 overflow-hidden hover:border-stone-400 transition-all flex flex-col justify-between cursor-pointer group"
                    >
                      <div>
                        <div className="relative h-36 sm:h-44 bg-[#F5F4F2] dark:bg-[#1a2233] p-2.5 flex items-center justify-center">
                          {cInfo.saleMode === 'wholesale_only' ? (
                            <span className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded bg-red-600 text-white text-[8px] font-black uppercase">
                              EN GROS · Min {cInfo.wholesaleMinOrder}
                            </span>
                          ) : cInfo.saleMode === 'normal_with_wholesale' ? (
                            <span className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded bg-blue-600/95 text-white text-[8px] font-black">
                              Détail &amp; Gros
                            </span>
                          ) : null}
                          {imgUrl ? (
                            <ProgressiveProductImage
                              src={imgUrl}
                              alt={item.title}
                              className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                            />
                          ) : (
                            <Package className="w-9 h-9 text-stone-300" />
                          )}
                        </div>
                        <div className="p-2.5 sm:p-3 space-y-1">
                          <h4 className="font-bold text-xs sm:text-sm text-stone-950 dark:text-white line-clamp-2">
                            {item.title}
                          </h4>
                          <p className="text-[10.5px] text-stone-500 dark:text-slate-400 inline-flex items-center gap-1 max-w-full truncate">
                            <Store className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span className="truncate">{item.sellerName || item.seller_name || 'Boutique StudyCloud'}</span>
                          </p>
                        </div>
                      </div>

                      <div className="p-2.5 sm:p-3 pt-0 space-y-2">
                        <div>
                          <div className="text-sm sm:text-base font-black text-stone-950 dark:text-white">
                            {item.price}
                            {cShowUnit && (
                              <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 ml-0.5">
                                /{cInfo.unitAbbr}
                              </span>
                            )}
                          </div>
                          {cInfo.saleMode === 'wholesale_only' && cInfo.wholesaleMinOrder > 1 && (
                            <div className="text-[10px] font-bold text-red-600 dark:text-red-400">
                              Min. {cInfo.wholesaleMinOrder} {cInfo.wholesaleUnitAbbr}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOrderProduct(item);
                            }}
                            className="flex-1 py-2 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] text-white font-bold text-[11px] sm:text-xs transition cursor-pointer truncate"
                          >
                            Commander
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleCartItem(item.id, item.title);
                            }}
                            className="px-2.5 py-2 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-700 dark:text-slate-300 font-bold text-[11px] sm:text-xs transition cursor-pointer shrink-0"
                          >
                            Retirer
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* BARRE FIXE EN BAS DU PANIER : Prix total de tout le panier + Bouton Commander tout */}
            {cartProducts.length > 0 && (
              <div
                style={{ bottom: isMobileViewport ? `${splitMobileBottomPx}px` : '0px' }}
                className={`fixed left-0 right-0 ${
                  isSidebarHidden ? 'md:left-0' : 'md:left-64'
                } z-[99997] bg-[#FFFFFF]/98 dark:bg-[#101624]/98 backdrop-blur-xl border-t border-stone-200/90 dark:border-slate-800 px-3 sm:px-5 py-2 shadow-[0_-4px_16px_-6px_rgba(0,0,0,0.09)] flex items-center justify-between gap-3 transition-[left] duration-200`}
              >
                <div className="min-w-0">
                  <div className="text-[10px] sm:text-[11px] font-semibold text-stone-500 dark:text-slate-400 leading-tight">
                    Total panier ({cartProducts.length} {cartProducts.length > 1 ? 'articles' : 'article'})
                  </div>
                  <div className="text-base sm:text-lg font-black text-stone-950 dark:text-white leading-tight truncate">
                    {cartEstimatedTotal.toLocaleString('fr-FR')} FCFA
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isOrderingAllCart}
                  onClick={handleOrderAllCartItems}
                  className="px-4 sm:px-6 py-2 sm:py-2.5 rounded-lg bg-[#EA580C] hover:bg-[#D94E08] disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm transition cursor-pointer active:scale-[0.98] shrink-0 flex items-center gap-1.5 shadow-xs"
                >
                  <span>{isOrderingAllCart ? 'Validation...' : 'Commander tout'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* MENU 7 : MES COMMANDES (Suivi temps réel, 11 statuts, Réception, Retours) */}
        {/* ================================================================= */}
        {activeSection === 'commandes' && (() => {
          const q = orderSearchQuery.trim().toLowerCase();
          const matchBuyerFilter = (status: string) => {
            if (orderStatusFilter === 'all') return true;
            if (orderStatusFilter === 'pending') return ['new', 'pending', 'to_confirm'].includes(status);
            if (orderStatusFilter === 'preparing') return ['confirmed', 'preparing', 'ready_to_ship'].includes(status);
            if (orderStatusFilter === 'shipped') return ['shipped', 'in_transit'].includes(status);
            if (orderStatusFilter === 'delivered') return status === 'delivered';
            if (orderStatusFilter === 'issues') return ['dispute', 'returned', 'refunded'].includes(status);
            if (orderStatusFilter === 'cancelled') return status === 'cancelled';
            return true;
          };

          const filteredOrders = ordersList
            .filter((ord) => {
              if (!matchBuyerFilter(ord.status)) return false;
              if (q) {
                const hay = `${ord.product_title} ${ord.variant_label || ''} ${ord.seller_name} ${ord.order_ref} ${ord.product_price} ${ord.shipping_city || ''} ${ord.tracking_number || ''} ${ord.carrier || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            })
            .sort((a, b) => {
              const ta = new Date(a.created_at || 0).getTime();
              const tb = new Date(b.created_at || 0).getTime();
              return orderSortDir === 'newest' ? tb - ta : ta - tb;
            });

          const formatOrderDate = (raw?: string) => {
            if (!raw) return '';
            try {
              const iso = raw.includes('T') ? raw : raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z');
              const dt = new Date(iso);
              if (isNaN(dt.getTime())) return '';
              return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
            } catch {
              return '';
            }
          };

          const getStatusVisual = (ord: MarketplaceOrderItem) => {
            switch (ord.status) {
              case 'confirmed':
                return {
                  label: 'Confirmée par le vendeur',
                  shortLabel: 'Confirmée',
                  step: 2,
                  cls: 'bg-blue-100 dark:bg-blue-500/20 text-blue-800 dark:text-blue-300 border-blue-300/80 dark:border-blue-500/35',
                  Icon: CheckCircle2,
                };
              case 'preparing':
                return {
                  label: 'En préparation',
                  shortLabel: 'Préparation',
                  step: 3,
                  cls: 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border-indigo-300/80 dark:border-indigo-500/35',
                  Icon: Package,
                };
              case 'ready_to_ship':
                return {
                  label: 'Prête à expédier',
                  shortLabel: 'Colis prêt',
                  step: 3,
                  cls: 'bg-violet-100 dark:bg-violet-500/20 text-violet-800 dark:text-violet-300 border-violet-300/80 dark:border-violet-500/35',
                  Icon: PackageCheck,
                };
              case 'shipped':
                return {
                  label: 'Expédiée — remise au livreur',
                  shortLabel: 'Expédiée',
                  step: 4,
                  cls: 'bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border-cyan-300/80 dark:border-cyan-500/35',
                  Icon: Truck,
                };
              case 'in_transit':
                return {
                  label: 'En transit — en route',
                  shortLabel: 'En transit',
                  step: 4,
                  cls: 'bg-teal-100 dark:bg-teal-500/20 text-teal-800 dark:text-teal-300 border-teal-300/80 dark:border-teal-500/35',
                  Icon: Truck,
                };
              case 'delivered':
                return {
                  label: 'Livrée',
                  shortLabel: 'Livrée',
                  step: 5,
                  cls: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300/80 dark:border-emerald-500/35',
                  Icon: CheckCircle2,
                };
              case 'dispute':
                return {
                  label: 'Problème / Litige ouvert',
                  shortLabel: 'Litige',
                  step: 0,
                  cls: 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-300/80 dark:border-rose-500/35',
                  Icon: AlertTriangle,
                };
              case 'returned':
                return {
                  label: 'Retour demandé',
                  shortLabel: 'Retour',
                  step: 0,
                  cls: 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-500/35',
                  Icon: RotateCcw,
                };
              case 'refunded':
                return {
                  label: 'Remboursée',
                  shortLabel: 'Remboursée',
                  step: 0,
                  cls: 'bg-stone-200 dark:bg-slate-700 text-stone-700 dark:text-slate-200 border-stone-300 dark:border-slate-600',
                  Icon: RotateCcw,
                };
              case 'cancelled':
                return {
                  label: ord.cancelled_by === 'seller' ? 'Annulée par le vendeur' : 'Annulée',
                  shortLabel: 'Annulée',
                  step: 0,
                  cls: 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-300/80 dark:border-rose-500/35',
                  Icon: XCircle,
                };
              case 'new':
              case 'to_confirm':
              case 'pending':
              default:
                return {
                  label: 'En attente de confirmation',
                  shortLabel: 'En attente',
                  step: 1,
                  cls: 'bg-amber-100/90 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border-amber-300/80 dark:border-amber-500/35',
                  Icon: Clock,
                };
            }
          };

          const openOrderProductDetail = (ord: MarketplaceOrderItem) => {
            const matched = productsList.find((p) => p.id === ord.product_id);
            if (matched) {
              onSelectProduct(matched);
            } else {
              onSelectProduct({
                id: ord.product_id,
                sellerId: ord.seller_id,
                seller_id: ord.seller_id,
                sellerName: ord.seller_name,
                seller_name: ord.seller_name,
                sellerAvatarUrl: ord.seller_avatar,
                sellerPhone: ord.seller_phone,
                title: ord.product_title,
                description: '',
                price: ord.product_price,
                category: 'Marketplace',
                date: formatOrderDate(ord.created_at),
                imageUrl: ord.product_image,
                imageUrls: ord.product_image ? [ord.product_image] : [],
              });
            }
          };

          return (
            <div className="space-y-4 animate-fadeIn">
              {/* En-tête compact Mes Commandes */}
              <div className="pb-2.5 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => navigateSection('panier')}
                    className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1e2638] hover:bg-stone-100 text-stone-900 dark:text-white border border-stone-300 dark:border-slate-700 font-bold text-xs flex items-center gap-1 transition cursor-pointer shrink-0 active:scale-95"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span className="hidden sm:inline">Panier</span>
                  </button>
                  <h1 className="text-sm sm:text-xl font-black text-stone-950 dark:text-white flex items-center gap-2 truncate">
                    <ClipboardList className="w-4 h-4 sm:w-5 sm:h-5 text-stone-900 dark:text-white shrink-0" />
                    <span className="truncate">Mes Commandes</span>
                  </h1>
                </div>

                <button
                  type="button"
                  onClick={loadBuyerOrders}
                  className="px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 hover:border-stone-900 text-stone-800 dark:text-white text-[11px] sm:text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Actualiser</span>
                </button>
              </div>

              {ordersLoadError && (
                <div className="px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center justify-between gap-2 animate-fadeIn">
                  <span>{ordersLoadError}</span>
                  <button
                    type="button"
                    onClick={loadBuyerOrders}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black cursor-pointer shrink-0"
                  >
                    Réessayer
                  </button>
                </div>
              )}

              {orderFeedbackBanner && (
                <div
                  className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 animate-fadeIn ${
                    orderFeedbackBanner.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  <span>{orderFeedbackBanner.text}</span>
                  <button
                    type="button"
                    onClick={() => setOrderFeedbackBanner(null)}
                    className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Barre compacte : 7 filtres par statut + Recherche + Tri */}
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 order-2 lg:order-1">
                  {(
                    [
                      { id: 'all', label: 'Toutes' },
                      { id: 'pending', label: 'En attente' },
                      { id: 'preparing', label: 'En préparation' },
                      { id: 'shipped', label: 'Expédiées' },
                      { id: 'delivered', label: 'Livrées' },
                      { id: 'issues', label: 'Retours / Litiges' },
                      { id: 'cancelled', label: 'Annulées' },
                    ] as const
                  ).map((st) => {
                    const active = orderStatusFilter === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setOrderStatusFilter(st.id)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950 border-stone-900 dark:border-white'
                            : 'bg-[#FFFFFF] dark:bg-[#131926] text-stone-700 dark:text-slate-300 border-stone-200/90 dark:border-slate-800 hover:border-stone-400'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 order-1 lg:order-2 w-full lg:w-auto">
                  <div className="flex-1 lg:flex-initial lg:w-[300px] xl:w-[340px] flex items-center bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 focus-within:border-stone-900 dark:focus-within:border-white rounded-lg px-3 py-1.5 transition-colors">
                    <Search className="w-3.5 h-3.5 text-stone-500 shrink-0 mr-2" />
                    <input
                      type="text"
                      value={orderSearchQuery}
                      onChange={(e) => setOrderSearchQuery(e.target.value)}
                      placeholder="Rechercher par produit, n° commande ou suivi..."
                      className="flex-1 bg-transparent text-xs font-medium text-stone-900 dark:text-white placeholder-stone-400 outline-none min-w-0"
                    />
                    {orderSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setOrderSearchQuery('')}
                        className="p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setOrderSortDir((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
                    className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#161e2e] border border-stone-300 dark:border-slate-700 hover:border-stone-900 text-stone-800 dark:text-white text-[11px] sm:text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0"
                    title="Changer l'ordre d'affichage"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5" />
                    <span>{orderSortDir === 'newest' ? 'Récentes' : 'Anciennes'}</span>
                  </button>
                </div>
              </div>

              {/* Grille commandes */}
              {isLoadingOrders && ordersList.length === 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={`ord-skel-${idx}`}
                      className="bg-[#FFFFFF] dark:bg-[#131926] rounded-xl border border-stone-200/80 dark:border-slate-800 p-3 flex items-center gap-3"
                    >
                      <div className="w-16 h-16 rounded-lg skeleton-wave-box shrink-0">
                        <div className="skeleton-wave-shimmer" />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-2/3 rounded skeleton-wave-box">
                          <div className="skeleton-wave-shimmer" />
                        </div>
                        <div className="h-3 w-1/3 rounded skeleton-wave-box">
                          <div className="skeleton-wave-shimmer" />
                        </div>
                        <div className="flex gap-2">
                          <div className="h-7 w-20 rounded-lg skeleton-wave-box">
                            <div className="skeleton-wave-shimmer" />
                          </div>
                          <div className="h-7 w-24 rounded-lg skeleton-wave-box">
                            <div className="skeleton-wave-shimmer" />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-3">
                  <div className="w-12 h-12 rounded-xl bg-stone-200/60 dark:bg-slate-800 text-stone-700 dark:text-slate-300 flex items-center justify-center mx-auto">
                    <ClipboardList className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-extrabold text-stone-950 dark:text-white">
                    {orderSearchQuery || orderStatusFilter !== 'all'
                      ? 'Aucune commande correspondante'
                      : 'Aucune commande pour le moment'}
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                    {orderSearchQuery || orderStatusFilter !== 'all'
                      ? 'Essayez un autre filtre ou mot-clé.'
                      : 'Vos commandes passées sur StudyMarket apparaîtront ici avec leur suivi en direct.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (orderSearchQuery || orderStatusFilter !== 'all') {
                        setOrderSearchQuery('');
                        setOrderStatusFilter('all');
                      } else {
                        navigateSection('accueil');
                      }
                    }}
                    className="px-4 py-2 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 font-bold text-xs cursor-pointer"
                  >
                    {orderSearchQuery || orderStatusFilter !== 'all' ? 'Réinitialiser les filtres' : 'Explorer StudyMarket'}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredOrders.map((ord, idx) => {
                    const statusMeta = getStatusVisual(ord);
                    const StatusIcon = statusMeta.Icon;
                    const canCancel = ['new', 'pending', 'to_confirm', 'confirmed', 'preparing'].includes(ord.status);
                    const canConfirmReceipt = ['ready_to_ship', 'shipped', 'in_transit'].includes(ord.status);
                    const canRequestReturn = ['shipped', 'in_transit', 'delivered'].includes(ord.status);
                    const isMenuOpen = openOrderMenuId === ord.id;

                    return (
                      <div
                        key={ord.id}
                        onClick={() => setTrackingOrder(ord)}
                        style={{ animationDelay: `${Math.min(idx, 10) * 40}ms` }}
                        className="market-card-reveal relative bg-[#FFFFFF] dark:bg-[#131926] rounded-xl border border-stone-200/80 dark:border-slate-800 hover:border-stone-400 dark:hover:border-slate-600 p-2.5 sm:p-3 transition-all cursor-pointer flex items-start gap-2.5 sm:gap-3"
                      >
                        {/* Photo produit */}
                        <div className="w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-lg bg-[#F5F4F2] dark:bg-[#1a2233] border border-stone-200/60 dark:border-slate-800 p-1 shrink-0 flex items-center justify-center overflow-hidden">
                          {ord.product_image ? (
                            <ProgressiveProductImage
                              src={ord.product_image}
                              alt={ord.product_title}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <Package className="w-7 h-7 text-stone-300 dark:text-slate-600" />
                          )}
                        </div>

                        {/* Détails + Statut + Actions */}
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="text-xs sm:text-sm font-extrabold text-stone-950 dark:text-white line-clamp-1 leading-snug">
                                {ord.product_title}
                              </h3>
                              {ord.variant_label && (
                                <div className="mt-0.5 inline-block max-w-full px-1.5 py-0.5 rounded bg-[#FF6B00]/10 text-[#FF6B00] text-[10px] font-extrabold leading-snug break-words">
                                  {ord.variant_label}
                                </div>
                              )}
                              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[10.5px] sm:text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                                <span className="inline-flex items-center gap-1 truncate max-w-[150px] sm:max-w-[200px]">
                                  <Store className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                                  <span className="truncate font-medium">{ord.seller_name}</span>
                                </span>
                                {ord.order_ref && (
                                  <span className="text-[10px] font-mono text-stone-400">#{ord.order_ref}</span>
                                )}
                                {ord.created_at && (
                                  <span className="text-[10px] text-stone-400">{formatOrderDate(ord.created_at)}</span>
                                )}
                              </div>
                            </div>

                            {/* Menu 3 traits (rendu en portail au-dessus de toutes les commandes sur mobile & PC) */}
                            <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isMenuOpen) {
                                    setOpenOrderMenuId(null);
                                    setOpenOrderMenuPos(null);
                                    return;
                                  }
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const vw = window.innerWidth;
                                  const vh = window.visualViewport?.height || window.innerHeight;
                                  const menuW = Math.min(232, vw - 20);
                                  const itemCount = 3 + (canRequestReturn ? 1 : 0) + (canCancel ? 1 : 0);
                                  const estH = itemCount * 40 + 20;
                                  const left = Math.max(10, Math.min(rect.right - menuW, vw - menuW - 10));
                                  let top = rect.bottom + 6;
                                  if (top + estH > vh - 12 && rect.top > estH + 14) {
                                    top = Math.max(12, rect.top - estH - 6);
                                  } else {
                                    top = Math.max(12, Math.min(top, vh - estH - 12));
                                  }
                                  setOpenOrderMenuPos({ top, left, width: menuW });
                                  setOpenOrderMenuId(ord.id);
                                }}
                                className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer active:scale-95 ${
                                  isMenuOpen
                                    ? 'bg-stone-200 dark:bg-slate-700 text-stone-950 dark:text-white'
                                    : 'hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-700 dark:text-slate-200'
                                }`}
                                title="Options de la commande"
                                aria-label="Options de la commande"
                              >
                                <Menu className="w-4 h-4 stroke-[2.2]" />
                              </button>

                              {isMenuOpen &&
                                openOrderMenuPos &&
                                typeof document !== 'undefined' &&
                                createPortal(
                                  <div
                                    ref={orderMenuPortalRef}
                                    onClick={(e) => e.stopPropagation()}
                                    style={{
                                      position: 'fixed',
                                      top: `${openOrderMenuPos.top}px`,
                                      left: `${openOrderMenuPos.left}px`,
                                      width: `${openOrderMenuPos.width}px`,
                                    }}
                                    className="bg-[#FFFFFF] dark:bg-[#171f32] border border-stone-200 dark:border-slate-700 rounded-xl shadow-[0_20px_48px_-10px_rgba(15,23,42,0.42)] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.85)] py-1.5 z-[100060] animate-fadeIn"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenOrderMenuId(null);
                                        setOpenOrderMenuPos(null);
                                        setTrackingOrder(ord);
                                      }}
                                      className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-stone-800 dark:text-slate-100 hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                                    >
                                      <Truck className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                                      <span>Suivi &amp; chronologie</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenOrderMenuId(null);
                                        setOpenOrderMenuPos(null);
                                        openOrderProductDetail(ord);
                                      }}
                                      className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-stone-800 dark:text-slate-100 hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                                    >
                                      <Package className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                                      <span>Voir le produit</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenOrderMenuId(null);
                                        setOpenOrderMenuPos(null);
                                        setSelectedShop({ id: ord.seller_id, name: ord.seller_name });
                                        navigateSection('boutiques');
                                      }}
                                      className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-stone-800 dark:text-slate-100 hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                                    >
                                      <Store className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                      <span>Voir la boutique</span>
                                    </button>
                                    {canRequestReturn && (
                                      <>
                                        <div className="my-1 border-t border-stone-100 dark:border-slate-800" />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenOrderMenuPos(null);
                                            openBuyerReturnModal(ord);
                                          }}
                                          className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/15 flex items-center gap-2.5 cursor-pointer"
                                        >
                                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                          <span>Retour / Signaler un problème</span>
                                        </button>
                                      </>
                                    )}
                                    {canCancel && (
                                      <>
                                        <div className="my-1 border-t border-stone-100 dark:border-slate-800" />
                                        <button
                                          type="button"
                                          disabled={cancellingOrderId === ord.id}
                                          onClick={() => {
                                            setOpenOrderMenuPos(null);
                                            handleCancelOrder(ord.id);
                                          }}
                                          className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                                        >
                                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                                          <span>{cancellingOrderId === ord.id ? 'Annulation...' : 'Annuler la commande'}</span>
                                        </button>
                                      </>
                                    )}
                                  </div>,
                                  document.body
                                )}
                            </div>
                          </div>

                          {/* Prix + Badge statut temps réel */}
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="text-sm sm:text-base font-black text-stone-950 dark:text-white">
                              {ord.total_amount > 0
                                ? `${Math.round(ord.total_amount).toLocaleString('fr-FR')} ${getCurrencySymbol(ord.currency)}`
                                : ord.product_price}
                              {ord.quantity > 1 && (
                                <span className="text-xs font-bold text-stone-500 ml-1">×{ord.quantity}</span>
                              )}
                            </span>

                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] sm:text-[11px] font-bold ${statusMeta.cls}`}
                            >
                              <StatusIcon className="w-3 h-3 shrink-0" />
                              <span className="hidden sm:inline">{statusMeta.label}</span>
                              <span className="sm:hidden">{statusMeta.shortLabel}</span>
                            </span>

                            {ord.promo_code && Number(ord.discount_amount || 0) > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                                🎟 {ord.promo_code} (-{Math.round(Number(ord.discount_amount)).toLocaleString('fr-FR')} {getCurrencySymbol(ord.currency)})
                              </span>
                            )}
                          </div>

                          {/* Infos livreur / suivi en direct si expédiée */}
                          {(ord.carrier || ord.tracking_number) && (
                            <div className="text-[10.5px] font-bold text-cyan-700 dark:text-cyan-400 flex items-center flex-wrap gap-x-2 gap-y-0.5">
                              <span>🚚 {ord.carrier || 'Livreur'}</span>
                              {ord.tracking_number && <span className="font-mono">#{ord.tracking_number}</span>}
                            </div>
                          )}

                          {/* Actions rapides */}
                          <div className="flex items-center flex-wrap gap-1.5 pt-0.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setTrackingOrder(ord)}
                              className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-stone-900 dark:bg-white text-white dark:text-stone-950 font-bold text-[10.5px] sm:text-xs flex items-center gap-1 transition cursor-pointer active:scale-95"
                            >
                              <Truck className="w-3.5 h-3.5 shrink-0" />
                              <span>Suivi</span>
                            </button>

                            {canConfirmReceipt && (
                              <button
                                type="button"
                                disabled={confirmingReceiptId === ord.id}
                                onClick={() => handleConfirmBuyerReceipt(ord)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10.5px] sm:text-xs flex items-center gap-1 transition cursor-pointer active:scale-95 disabled:opacity-50"
                              >
                                {confirmingReceiptId === ord.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>J’ai reçu</span>
                              </button>
                            )}

                            {onOpenClipTok && ord.seller_id && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenClipTok({
                                    targetUserId: ord.seller_id,
                                    targetName: ord.seller_name,
                                    targetAvatar: ord.seller_avatar,
                                    targetPhone: ord.seller_phone,
                                    targetRole: 'boutique',
                                    product: productsList.find((p) => p.id === ord.product_id),
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#192233] hover:border-purple-400 text-stone-900 dark:text-white font-bold text-[10.5px] sm:text-xs flex items-center gap-1 transition cursor-pointer active:scale-95"
                              >
                                <MessageCircle className="w-3.5 h-3.5 text-[#C026D3] dark:text-[#E879F9] shrink-0" />
                                <span>ClipTok</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* MODALE SUIVI COMPLET CÔTÉ ACHETEUR */}
              {trackingOrder && (() => {
                const stMeta = getStatusVisual(trackingOrder);
                const canReceipt = ['ready_to_ship', 'shipped', 'in_transit'].includes(trackingOrder.status);
                const canReturn = ['shipped', 'in_transit', 'delivered'].includes(trackingOrder.status);
                const steps = [
                  { n: 1, label: 'Commandée' },
                  { n: 2, label: 'Confirmée' },
                  { n: 3, label: 'Préparée' },
                  { n: 4, label: 'Expédiée' },
                  { n: 5, label: 'Livrée' },
                ];
                return (
                  <div
                    className="fixed inset-0 z-[100025] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn"
                    style={{ paddingBottom: 'var(--sc-kb-h, 0px)' }}
                    onClick={() => setTrackingOrder(null)}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{ maxHeight: 'calc(var(--sc-vv-h, 90dvh) - 0.5rem)' }}
                      className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto pb-[env(safe-area-inset-bottom)] rounded-t-3xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#111725] text-stone-900 dark:text-white border border-stone-200 dark:border-slate-800 shadow-2xl"
                    >
                      <div className="sticky top-0 z-10 px-4 py-3.5 border-b border-stone-200 dark:border-slate-800 bg-[#FFFFFF]/95 dark:bg-[#111725]/95 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-black truncate">
                            Suivi commande #{trackingOrder.order_ref}
                          </h3>
                          <p className="text-[11px] text-stone-500 dark:text-slate-400 truncate">
                            {trackingOrder.product_title} {trackingOrder.variant_label ? `(${trackingOrder.variant_label})` : ''} ×{trackingOrder.quantity}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTrackingOrder(null)}
                          className="w-8 h-8 rounded-xl hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="p-4 sm:p-5 space-y-4 text-xs">
                        {/* Barre d'avancement visuelle */}
                        {stMeta.step > 0 ? (
                          <div className="grid grid-cols-5 gap-1">
                            {steps.map((s) => {
                              const done = stMeta.step >= s.n;
                              return (
                                <div key={s.n} className="text-center space-y-1">
                                  <div
                                    className={`h-1.5 rounded-full ${
                                      done ? 'bg-orange-500' : 'bg-stone-200 dark:bg-slate-800'
                                    }`}
                                  />
                                  <div className={`text-[9.5px] font-bold ${done ? 'text-orange-500' : 'text-stone-400'}`}>
                                    {s.label}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className={`px-3 py-2 rounded-xl border text-xs font-bold ${stMeta.cls}`}>
                            {stMeta.label}
                          </div>
                        )}

                        {/* Coordonnées & Livreur */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-stone-50 dark:bg-slate-900/60 border border-stone-200 dark:border-slate-800">
                          <div>
                            <span className="opacity-60">Boutique :</span> <strong>{trackingOrder.seller_name}</strong>
                          </div>
                          <div>
                            <span className="opacity-60">Montant :</span>{' '}
                            <strong className="text-orange-500">
                              {Math.round(trackingOrder.total_amount || 0).toLocaleString('fr-FR')} {getCurrencySymbol(trackingOrder.currency)}
                            </strong>
                            {Number(trackingOrder.shipping_fee || 0) > 0 && (
                              <span className="ml-1 opacity-70">(+ {Math.round(Number(trackingOrder.shipping_fee)).toLocaleString('fr-FR')} F livr.)</span>
                            )}
                          </div>
                          <div>
                            <span className="opacity-60">Livreur / Transport :</span>{' '}
                            <strong>{trackingOrder.carrier || 'En attente d’expédition'}</strong>
                          </div>
                          <div>
                            <span className="opacity-60">N° de suivi :</span>{' '}
                            <strong className="font-mono text-cyan-600 dark:text-cyan-400">
                              {trackingOrder.tracking_number || 'En attente'}
                            </strong>
                          </div>
                          {trackingOrder.courier_phone && (
                            <div className="sm:col-span-2">
                              <span className="opacity-60">Téléphone du livreur :</span>{' '}
                              <a
                                href={`tel:${trackingOrder.courier_phone}`}
                                className="font-extrabold text-cyan-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1"
                              >
                                <Phone className="w-3 h-3" /> {trackingOrder.courier_phone}
                              </a>
                            </div>
                          )}
                          <div className="sm:col-span-2">
                            <span className="opacity-60">Livraison :</span>{' '}
                            <strong>
                              {trackingOrder.shipping_address ? `${trackingOrder.shipping_address}, ` : ''}
                              {trackingOrder.shipping_city || 'Abidjan'}
                            </strong>
                            {trackingOrder.buyer_phone ? ` • ${trackingOrder.buyer_phone}` : ''}
                          </div>
                          <div className="sm:col-span-2">
                            <span className="opacity-60">Mode de paiement :</span>{' '}
                            <strong>{trackingOrder.payment_method || 'Paiement à la livraison'}</strong>
                          </div>
                        </div>

                        {(trackingOrder.return_reason || trackingOrder.dispute_reason || trackingOrder.return_proof_url) && (
                          <div className="p-3 rounded-xl border border-amber-400/40 bg-amber-50 dark:bg-amber-500/10 space-y-1.5">
                            <div className="font-black text-amber-700 dark:text-amber-400">Dossier retour / signalement</div>
                            <div>{trackingOrder.return_reason || trackingOrder.dispute_reason}</div>
                            {trackingOrder.return_proof_url && (
                              <a
                                href={trackingOrder.return_proof_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-orange-500 font-bold hover:underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5" /> Voir la preuve photo
                              </a>
                            )}
                          </div>
                        )}

                        {/* Historique temps réel */}
                        <div className="space-y-2">
                          <div className="font-black text-orange-500 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5" /> Chronologie de la commande
                          </div>
                          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                            {(trackingOrder.events && trackingOrder.events.length > 0
                              ? trackingOrder.events
                              : [{ at: trackingOrder.created_at, status: trackingOrder.status, label: 'Commande enregistrée', note: trackingOrder.note }]
                            ).map((ev, idx) => (
                              <div key={idx} className="pl-2.5 border-l-2 border-orange-500/50">
                                <div className="font-bold">{ev.label}</div>
                                {ev.note && <div className="text-[11px] opacity-75">{ev.note}</div>}
                                <div className="text-[10px] opacity-55 font-mono">
                                  {new Date(ev.at).toLocaleString('fr-FR')}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Boutons d'action acheteur */}
                        <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-200 dark:border-slate-800">
                          {canReceipt && (
                            <button
                              type="button"
                              disabled={confirmingReceiptId === trackingOrder.id}
                              onClick={() => handleConfirmBuyerReceipt(trackingOrder)}
                              className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {confirmingReceiptId === trackingOrder.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>J’ai reçu ma commande</span>
                            </button>
                          )}
                          {canReturn && (
                            <button
                              type="button"
                              onClick={() => openBuyerReturnModal(trackingOrder)}
                              className="py-2.5 px-3 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Retour / Problème</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* MODALE DEMANDE DE RETOUR / SIGNALEMENT CÔTÉ ACHETEUR */}
              {returnOrderTarget && (
                <div
                  className="fixed inset-0 z-[100030] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn"
                  style={{ paddingBottom: 'var(--sc-kb-h, 0px)' }}
                  onClick={() => setReturnOrderTarget(null)}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{ maxHeight: 'calc(var(--sc-vv-h, 92dvh) - 0.5rem)' }}
                    className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto pb-[max(0.75rem,env(safe-area-inset-bottom))] rounded-t-3xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#111725] text-stone-900 dark:text-white border border-stone-200 dark:border-slate-800 shadow-2xl"
                  >
                    <div className="px-4 py-3.5 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-black">Retour ou problème — #{returnOrderTarget.order_ref}</h3>
                        <p className="text-[11px] text-stone-500 dark:text-slate-400">
                          Votre demande remonte immédiatement dans l’espace du vendeur
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReturnOrderTarget(null)}
                        className="w-8 h-8 rounded-xl hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <form onSubmit={handleSubmitBuyerReturn} className="p-4 space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setReturnKind('returned')}
                          className={`py-2 px-3 rounded-xl border font-bold cursor-pointer ${
                            returnKind === 'returned'
                              ? 'bg-orange-500 text-white border-orange-500'
                              : 'border-stone-300 dark:border-slate-700'
                          }`}
                        >
                          Demander un retour
                        </button>
                        <button
                          type="button"
                          onClick={() => setReturnKind('dispute')}
                          className={`py-2 px-3 rounded-xl border font-bold cursor-pointer ${
                            returnKind === 'dispute'
                              ? 'bg-rose-500 text-white border-rose-500'
                              : 'border-stone-300 dark:border-slate-700'
                          }`}
                        >
                          Signaler un problème
                        </button>
                      </div>

                      <div>
                        <label className="block font-bold mb-1">Expliquez le motif *</label>
                        <textarea
                          rows={3}
                          required
                          value={returnReasonInput}
                          onChange={(e) => setReturnReasonInput(e.target.value)}
                          placeholder="Ex : Taille trop petite, article endommagé à la livraison, couleur différente..."
                          className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none focus:border-orange-500"
                        />
                      </div>

                      <div className="space-y-2">
                        <button
                          type="button"
                          disabled={uploadingReturnProof}
                          onClick={() => buyerReturnProofRef.current?.click()}
                          className="px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          {uploadingReturnProof ? (
                            <Loader2 className="w-4 h-4 animate-spin text-orange-500" />
                          ) : (
                            <Camera className="w-4 h-4 text-orange-500" />
                          )}
                          <span>{returnProofUrl ? 'Photo jointe ✓ (remplacer)' : 'Ajouter une photo preuve (optionnel)'}</span>
                        </button>
                        <input
                          ref={buyerReturnProofRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleUploadBuyerReturnProof(e.target.files?.[0] || null)}
                        />
                        {returnProofUrl && (
                          <div className="flex items-center gap-2">
                            <img src={returnProofUrl} alt="Preuve" className="w-14 h-14 rounded-lg object-cover border border-stone-300 dark:border-slate-700" />
                            <button
                              type="button"
                              onClick={() => setReturnProofUrl('')}
                              className="text-rose-500 font-bold hover:underline cursor-pointer"
                            >
                              Retirer
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setReturnOrderTarget(null)}
                          className="px-3.5 py-2 rounded-xl border border-stone-300 dark:border-slate-700 font-bold cursor-pointer"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={submittingReturn || uploadingReturnProof}
                          className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {submittingReturn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          <span>Envoyer au vendeur</span>
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ================================================================= */}
        {/* PAGE DÉDIÉE : RÉSULTATS DE RECHERCHE D1 + SUGGESTIONS EN FIN      */}
        {/* Style professionnel identique au menu rayon Catégories            */}
        {/* ================================================================= */}
        {activeSection === 'recherche' && (
          <div className="space-y-5 animate-fadeIn min-w-0 w-full max-w-full">
            {/* Barre supérieure : Retour + Titre recherche + Contrôles de tri & mode de vente */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-stone-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection(searchReturnSection || 'accueil');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1e2638] hover:bg-stone-100 dark:hover:bg-slate-800 text-stone-900 dark:text-white border border-stone-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Retour</span>
                </button>

                <div className="min-w-0">
                  <h1 className="text-sm sm:text-lg font-black text-stone-950 dark:text-white tracking-tight truncate">
                    Résultats pour « {submittedSearchQuery} »
                  </h1>
                  <p className="text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    {isLoadingSearch
                      ? 'Recherche en direct...'
                      : `${searchTotal} produit${searchTotal > 1 ? 's' : ''} trouvé${searchTotal > 1 ? 's' : ''}`}
                  </p>
                </div>
              </div>

              {/* Tri & Type de vente (interroge D1 en direct) */}
              <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
                <div className="inline-flex items-center rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#131926] p-0.5">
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
                      onClick={() => setSearchSaleMode(m.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                        searchSaleMode === m.id
                          ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950'
                          : 'text-stone-600 dark:text-slate-300 hover:text-stone-950 dark:hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#131926]">
                  <ArrowUpDown className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                  <select
                    value={searchSort}
                    onChange={(e) => setSearchSort(e.target.value as any)}
                    aria-label="Trier les résultats"
                    className="bg-transparent text-xs font-bold text-stone-900 dark:text-white outline-none cursor-pointer"
                  >
                    <option value="relevance" className="text-stone-900">Pertinence</option>
                    <option value="recent" className="text-stone-900">Plus récents</option>
                    <option value="price_asc" className="text-stone-900">Prix croissant</option>
                    <option value="price_desc" className="text-stone-900">Prix décroissant</option>
                    <option value="popular" className="text-stone-900">Populaires</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Boutiques correspondantes à la recherche (bandeau horizontal sobre) */}
            {searchMatchedShops.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs sm:text-sm font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                    <Store className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Boutiques correspondantes</span>
                  </h2>
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
                  {searchMatchedShops.map((sh) => (
                    <button
                      key={`res-shop-${sh.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedShop({ id: sh.id, name: sh.shop_name });
                        setActiveSection('boutiques');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="shrink-0 w-[210px] sm:w-[240px] p-2.5 rounded-xl bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/85 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500/70 transition flex items-center gap-2.5 text-left cursor-pointer group"
                    >
                      <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200/60 dark:border-blue-800/50 overflow-hidden flex items-center justify-center shrink-0">
                        {sh.shop_avatar_url ? (
                          <img src={sh.shop_avatar_url} alt={sh.shop_name} className="w-full h-full object-cover" loading="lazy" />
                        ) : (
                          <Store className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-stone-900 dark:text-white flex items-center gap-1 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400">
                          <span className="truncate">{sh.shop_name}</span>
                          {sh.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                        </div>
                        <div className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate">
                          {sh.shop_category || 'Boutique'} · {sh.product_count || 0} art.
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Catégories associées à la recherche (pilules cliquables alignées comme le menu Catégories) */}
            {searchMatchedCategories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {searchMatchedCategories.map((cat, idx) => (
                  <button
                    key={`res-cat-${cat.id}-${cat.name}-${idx}`}
                    type="button"
                    onClick={() => handlePickSuggestedCategory(cat)}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/90 dark:border-slate-700 hover:border-[#EA580C] dark:hover:border-orange-400 text-xs font-bold text-stone-800 dark:text-slate-200 hover:text-[#EA580C] dark:hover:text-orange-400 inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <LayoutGrid className="w-3 h-3 text-[#EA580C]" />
                    <span>{cat.name}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Grille principale des produits correspondants (chargée progressivement depuis D1) */}
            {isLoadingSearch ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                {Array.from({ length: 12 }).map((_, i) => (
                  <ProductCardSkeleton key={`search-skel-${i}`} />
                ))}
              </div>
            ) : searchResults.length === 0 ? (
              <div className="rounded-2xl bg-[#FFFFFF] dark:bg-[#131926] border border-stone-200/80 dark:border-slate-800 p-6 sm:p-8 text-center space-y-2.5">
                <Search className="w-9 h-9 text-stone-300 dark:text-slate-600 mx-auto" />
                <h2 className="text-sm sm:text-base font-black text-stone-900 dark:text-white">
                  Aucun produit exact trouvé pour « {submittedSearchQuery} »
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 max-w-md mx-auto">
                  Vérifiez l&apos;orthographe, essayez un terme plus général ou découvrez nos suggestions ci-dessous.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                  {searchResults.map((item, idx) => renderProductCard(item, idx))}
                </div>

                {/* Sentinelle pagination progressive des résultats exacts */}
                <div ref={searchInfiniteSentinelRef} className="w-full py-2 flex justify-center">
                  {isLoadingMoreSearch && (
                    <div className="inline-flex items-center gap-2 text-xs font-bold text-stone-500 dark:text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-[#EA580C]" />
                      <span>Chargement d&apos;autres résultats...</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* =============================================================== */}
            {/* SUGGESTIONS POST-RECHERCHE D1 (apparaît dès que la recherche    */}
            {/* exacte est terminée ou vide, avec défilement progressif infini) */}
            {/* =============================================================== */}
            {!isLoadingSearch && !searchHasMore && (
              <section className="pt-6 mt-2 border-t border-stone-200/90 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm sm:text-base font-black text-stone-950 dark:text-white tracking-tight">
                      {searchResults.length > 0
                        ? 'Vous aimerez aussi'
                        : 'Suggestions qui pourraient vous intéresser'}
                    </h2>
                    <p className="text-[11px] text-stone-500 dark:text-slate-400">
                      Sélection proposée en direct pour poursuivre votre découverte
                    </p>
                  </div>
                </div>

                {isLoadingPostSearch && postSearchSuggestions.length === 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <ProductCardSkeleton key={`post-skel-${i}`} />
                    ))}
                  </div>
                ) : postSearchSuggestions.length > 0 ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3.5">
                      {postSearchSuggestions.map((item, idx) => renderProductCard(item, idx))}
                    </div>

                    <div ref={postSearchSentinelRef} className="w-full py-3 flex justify-center">
                      {isLoadingMorePostSearch && (
                        <div className="inline-flex items-center gap-2 text-xs font-bold text-stone-500 dark:text-slate-400">
                          <Loader2 className="w-4 h-4 animate-spin text-[#EA580C]" />
                          <span>Chargement d&apos;autres suggestions...</span>
                        </div>
                      )}
                    </div>
                  </>
                ) : null}
              </section>
            )}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* MENU 3 TRAITS (Navigation rapide + Tri + Actualiser — SANS catégories) */}
      {/* =================================================================== */}
      {isUtilityDrawerOpen && (
        <div
          className="fixed inset-0 z-[100001] bg-stone-950/45 backdrop-blur-xs flex justify-start animate-fadeIn"
          onClick={() => setIsUtilityDrawerOpen(false)}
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
                onClick={() => setIsUtilityDrawerOpen(false)}
                className="p-1.5 rounded-lg text-stone-500 hover:text-stone-950 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-5 overflow-y-auto flex-1">
              {/* Navigation des menus StudyMarket */}
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-black uppercase tracking-wider text-stone-400 px-2 mb-2">
                  Navigation StudyMarket
                </div>
                {(
                  [
                    { id: 'accueil', label: 'Accueil', Icon: Home },
                    { id: 'offres', label: 'Offres Flash & Bons Plans', Icon: Zap },
                    { id: 'boutiques', label: 'Boutiques Vérifiées', Icon: Store },
                    { id: 'favoris', label: `Mes Favoris (${wishlistIds.length})`, Icon: Heart },
                    { id: 'panier', label: `Mon Panier (${cartItemIds.length})`, Icon: ShoppingCart },
                    { id: 'commandes', label: `Mes Commandes (${ordersList.length})`, Icon: ClipboardList },
                  ] as const
                ).map((item) => {
                  const Icon = item.Icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateSection(item.id)}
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

              {/* Options de tri */}
              <div className="space-y-1.5 pt-3 border-t border-stone-200/80 dark:border-slate-800">
                <div className="text-[10.5px] font-black uppercase tracking-wider text-stone-400 px-2 mb-2">
                  Trier les produits
                </div>
                {(
                  [
                    { id: 'recommended', label: 'Recommandés pour vous' },
                    { id: 'price_asc', label: 'Prix croissant' },
                    { id: 'price_desc', label: 'Prix décroissant' },
                    { id: 'popular', label: 'Les plus populaires' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSortMode(opt.id);
                      setIsUtilityDrawerOpen(false);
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
                    setIsUtilityDrawerOpen(false);
                  }}
                  className="w-full py-2.5 rounded-lg bg-stone-900 dark:bg-white text-white dark:text-stone-950 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Actualiser le catalogue</span>
                </button>
              </div>
            </div>

            {/* Pied du tiroir : Bouton "Créer ma boutique" (ouvre directement le portail création / gestion boutique) */}
            <div className="shrink-0 p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-stone-200/80 dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#171e2e]">
              <button
                type="button"
                onClick={() => {
                  setIsUtilityDrawerOpen(false);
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
      )}

      {/* =================================================================== */}
      {/* FENÊTRE MODALE FILTRER / TRIER                                      */}
      {/* =================================================================== */}
      {showSortFilterSheet && (
        <div
          className="fixed inset-0 z-[100001] bg-stone-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn"
          onClick={() => setShowSortFilterSheet(false)}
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
                onClick={() => setShowSortFilterSheet(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-950 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">Type de vente</div>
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
                      setSaleModeFilter(m.id);
                      setShowSortFilterSheet(false);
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
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">Ordre d'affichage</div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    { id: 'recommended', label: 'Recommandés par défaut' },
                    { id: 'price_asc', label: 'Prix : du moins cher au plus cher' },
                    { id: 'price_desc', label: 'Prix : du plus cher au moins cher' },
                    { id: 'popular', label: 'Les plus consultés / populaires' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSortMode(opt.id);
                      setShowSortFilterSheet(false);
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
      )}
      {/* Lecteur modal d'une vidéo produit de la boutique */}
      {activeShopVideo && (() => {
        const linkedProd = activeShopVideo.product_id
          ? productsList.find((p) => p.id === activeShopVideo.product_id)
          : null;
        return (
          <div
            className="fixed inset-0 z-[100030] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fadeIn"
            onClick={() => setActiveShopVideo(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl rounded-2xl overflow-hidden bg-[#101522] text-white border border-white/10 shadow-2xl"
            >
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm font-black truncate">{activeShopVideo.title}</h4>
                  <div className="text-[11px] text-slate-400 flex items-center gap-2">
                    <span>⏱ {activeShopVideo.duration_sec}s</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <Eye className="w-3 h-3 text-sky-400" /> {Number(activeShopVideo.views || 0).toLocaleString('fr-FR')} vue(s)
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveShopVideo(null)}
                  className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Fermer la vidéo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="bg-black flex items-center justify-center max-h-[65vh]">
                <video
                  src={activeShopVideo.video_url}
                  poster={activeShopVideo.thumbnail_url || undefined}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-[65vh] object-contain"
                />
              </div>
              {(activeShopVideo.description || linkedProd) && (
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-white/10">
                  <div className="min-w-0 space-y-0.5">
                    {activeShopVideo.description && (
                      <p className="text-xs text-slate-300 leading-relaxed">{activeShopVideo.description}</p>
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
                        setActiveShopVideo(null);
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
      })()}

      {/* =================================================================== */}
      {/* BARRE DE NAVIGATION FIXE EN BAS SUR TÉLÉPHONE (IMAGE 1)             */}
      {/* Collée juste au-dessus de la barre noire principale StudyCloud      */}
      {/* Boutons compacts, sans entourement orange (bouton coloré direct)    */}
      {/* =================================================================== */}
      <nav
        ref={mobileMarketNavRef}
        aria-label="Navigation StudyMarket mobile"
        style={{ bottom: `${mainBottomNavHeight}px` }}
        className="sc-hide-on-kb flex md:hidden fixed left-0 right-0 z-[99998] items-center justify-around bg-[#FFFFFF]/98 dark:bg-[#101624]/98 backdrop-blur-xl border-t border-stone-200/85 dark:border-slate-800 px-1 py-1 shadow-[0_-4px_14px_-6px_rgba(0,0,0,0.08)]"
      >
        {(
          [
            { id: 'accueil', label: 'Accueil', Icon: Home },
            { id: 'categories', label: 'Catégories', Icon: LayoutGrid },
            { id: 'offres', label: 'Offres', Icon: Tag },
            { id: 'favoris', label: 'Favoris', Icon: Heart, badge: wishlistIds.length },
            { id: 'boutiques', label: 'Boutiques', Icon: Store },
          ] as const
        ).map((nav) => {
          const Icon = nav.Icon;
          const isActive = activeSection === nav.id;
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => {
                if (nav.id === 'boutiques') setSelectedShop(null);
                navigateSection(nav.id);
              }}
              className={`flex-1 py-0.5 px-0.5 flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer active:scale-95 ${
                isActive
                  ? 'text-[#EA580C] dark:text-orange-400 font-black'
                  : 'text-stone-500 dark:text-slate-400 font-semibold'
              }`}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={`w-[15px] h-[15px] ${
                    isActive ? 'stroke-[2.5]' : 'stroke-[1.9]'
                  } ${nav.id === 'favoris' && isActive ? 'fill-[#EA580C] dark:fill-orange-400' : ''}`}
                />
                {'badge' in nav && nav.badge > 0 && (
                  <span className="absolute -top-1 -right-2 min-w-[12px] h-[12px] px-0.5 rounded-full bg-[#EA580C] text-white text-[7.5px] font-black flex items-center justify-center leading-none">
                    {nav.badge}
                  </span>
                )}
              </div>
              <span className="text-[9px] leading-tight truncate">{nav.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
