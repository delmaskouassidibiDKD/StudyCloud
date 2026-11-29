import React, { useState, useEffect, useMemo } from 'react';
import {
  Menu,
  Search,
  User,
  Heart,
  ShoppingCart,
  ArrowRight,
  Zap,
  Star,
  Truck,
  RotateCcw,
  ShieldCheck,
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
} from 'lucide-react';
import { DnaLogo } from './DnaLogo';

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
  onToggleCartItem: (productId: string, productTitle: string) => void;
  onOrderProduct: (product: { id: string; title: string }) => void;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onRefresh: () => void;
}

type MarketSection = 'accueil' | 'categories' | 'offres' | 'favoris' | 'boutiques' | 'panier';
type MarketCategoryId = 'all' | 'fournitures' | 'electronique' | 'livres' | 'formations' | 'services' | 'accessoires';
type SortMode = 'recommended' | 'price_asc' | 'price_desc' | 'popular';
type OfferTab = 'all' | 'boosted' | 'budget' | 'recent';

interface MarketCategoryConfig {
  id: Exclude<MarketCategoryId, 'all'>;
  label: string;
  shortLabel: string;
  subtitle: string;
  keywords: string[];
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
    subtitle: 'PC, casques, écouteurs, accessoires tech',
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
    subtitle: 'Sacs, tenues, gadgets & autres articles',
    keywords: ['autre', 'mode', 'sac', 'tenue', 'blouse', 'accessoire', 'beauté', 'sport', 'maison', 'chaussure', 'vêtement'],
  },
];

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

const formatOldPrice = (priceStr?: string): string | null => {
  const num = parseNumericPrice(priceStr);
  if (!num) return null;
  const old = Math.round((num * 1.25) / 50) * 50 || Math.round(num * 1.25);
  const currency = priceStr?.replace(/[\d\s.,]+/g, '').trim() || 'FCFA';
  return `${old.toLocaleString('fr-FR')} ${currency}`;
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
  onToggleCartItem,
  onOrderProduct,
  onSelectProduct,
  onRefresh,
}) => {
  // Menus dédiés indépendants : Accueil, Catégories, Offres, Favoris, Boutiques, Panier
  const [activeSection, setActiveSection] = useState<MarketSection>(isCartViewOpen ? 'panier' : 'accueil');
  const [activeCategory, setActiveCategory] = useState<MarketCategoryId>('all');
  const [selectedShop, setSelectedShop] = useState<{ id: string; name: string } | null>(null);
  const [shopFilterTab, setShopFilterTab] = useState<'all' | 'followed'>('all');
  const [shopSearch, setShopSearch] = useState('');
  const [offerTab, setOfferTab] = useState<OfferTab>('all');
  const [sortMode, setSortMode] = useState<SortMode>('recommended');
  const [showSortFilterSheet, setShowSortFilterSheet] = useState(false);
  const [isUtilityDrawerOpen, setIsUtilityDrawerOpen] = useState(false);

  // Synchronisation avec isCartViewOpen
  useEffect(() => {
    if (isCartViewOpen) {
      setActiveSection('panier');
    } else if (activeSection === 'panier') {
      setActiveSection('accueil');
    }
  }, [isCartViewOpen]);

  const navigateSection = (section: MarketSection) => {
    setActiveSection(section);
    setIsCartViewOpen(section === 'panier');
    setIsUtilityDrawerOpen(false);
    if (section !== 'boutiques') {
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

  const toggleWishlist = (productId: string) => {
    setWishlistIds((prev) => (prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]));
  };

  // Compte à rebours Offre Flash en direct
  const [countdown, setCountdown] = useState({ days: 2, hours: 12, mins: 45, secs: 30 });
  useEffect(() => {
    const STORAGE_KEY = 'studycloud_flash_deal_end_ts';
    let endTs = 0;
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEY) || 0);
      if (saved > Date.now() + 60000) {
        endTs = saved;
      } else {
        endTs = Date.now() + (2 * 86400 + 12 * 3600 + 45 * 60 + 30) * 1000;
        localStorage.setItem(STORAGE_KEY, String(endTs));
      }
    } catch {
      endTs = Date.now() + (2 * 86400 + 12 * 3600 + 45 * 60 + 30) * 1000;
    }

    const tick = () => {
      const diff = Math.max(0, Math.floor((endTs - Date.now()) / 1000));
      setCountdown({
        days: Math.floor(diff / 86400),
        hours: Math.floor((diff % 86400) / 3600),
        mins: Math.floor((diff % 3600) / 60),
        secs: diff % 60,
      });
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const getProductImage = (item: MarketplaceProductItem) =>
    item.imageUrls && item.imageUrls.length > 0 ? item.imageUrls[0] : item.imageUrl || '';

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
    return copy;
  };

  // Boutiques réelles avec aperçu de leurs produits
  const shopsList = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        school?: string;
        filiere?: string;
        country?: string;
        avatar?: string;
        count: number;
        totalViews: number;
        isFollowed: boolean;
        products: MarketplaceProductItem[];
      }
    >();
    productsList.forEach((p) => {
      const sId = String(p.sellerId || p.seller_id || p.sellerName || 'boutique');
      const sName = p.sellerName || p.seller_name || 'Boutique StudyCloud';
      const existing = map.get(sId);
      if (existing) {
        existing.count += 1;
        existing.totalViews += p.views || 0;
        existing.products.push(p);
      } else {
        map.set(sId, {
          id: sId,
          name: sName,
          school: p.sellerSchool || p.seller_school,
          filiere: p.sellerFiliere || p.seller_filiere,
          country: p.sellerCountry || p.seller_country,
          avatar: p.sellerAvatarUrl || p.seller_avatar_url,
          count: 1,
          totalViews: p.views || 0,
          isFollowed: followedSellerIds.includes(sId),
          products: [p],
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [productsList, followedSellerIds]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    MARKET_CATEGORIES.forEach((cat) => {
      counts[cat.id] = productsList.filter((p) => matchesCategory(p, cat.id)).length;
    });
    return counts;
  }, [productsList]);

  // Recherche globale appliquée à tous les produits
  const searchedProducts = useMemo(() => {
    if (!searchQuery.trim()) return productsList;
    const q = searchQuery.toLowerCase();
    return productsList.filter((item) => {
      const hay = `${item.title} ${item.description} ${item.category} ${item.sellerName || ''} ${item.price}`.toLowerCase();
      return hay.includes(q);
    });
  }, [productsList, searchQuery]);

  const homeProducts = useMemo(() => sortProducts(searchedProducts), [searchedProducts, sortMode]);

  const categoryProducts = useMemo(
    () => sortProducts(searchedProducts.filter((p) => matchesCategory(p, activeCategory))),
    [searchedProducts, activeCategory, sortMode]
  );

  const offerProducts = useMemo(() => {
    let base = [...searchedProducts];
    if (offerTab === 'boosted') {
      const boosted = base.filter((p) => p.isBoosted || p.is_boosted);
      base = boosted.length > 0 ? boosted : base;
    } else if (offerTab === 'budget') {
      base.sort((a, b) => (parseNumericPrice(a.price) ?? 999999999) - (parseNumericPrice(b.price) ?? 999999999));
      return base;
    } else if (offerTab === 'recent') {
      return base;
    }
    return sortProducts(base);
  }, [searchedProducts, offerTab, sortMode]);

  const wishlistProducts = useMemo(
    () => sortProducts(searchedProducts.filter((p) => wishlistIds.includes(p.id))),
    [searchedProducts, wishlistIds, sortMode]
  );

  const cartProducts = useMemo(
    () => productsList.filter((item) => cartItemIds.includes(item.id)),
    [productsList, cartItemIds]
  );

  const cartEstimatedTotal = useMemo(() => {
    return cartProducts.reduce((acc, item) => acc + (parseNumericPrice(item.price) || 0), 0);
  }, [cartProducts]);

  const flashDealProduct = useMemo(() => {
    const withImage = productsList.filter((p) => getProductImage(p));
    return withImage.find((p) => p.isBoosted || p.is_boosted) || withImage[0] || productsList[0] || null;
  }, [productsList]);

  const featuredProducts = useMemo(() => {
    const boostedFirst = [...searchedProducts].sort((a, b) => Number(Boolean(b.isBoosted)) - Number(Boolean(a.isBoosted)));
    return boostedFirst.slice(0, 2);
  }, [searchedProducts]);

  const pad2 = (n: number) => String(n).padStart(2, '0');

  // =========================================================================
  // CARTE PRODUIT VERTICALE MODERNE (Style Loportunité + StudyCloud Orange)
  // =========================================================================
  const renderProductCard = (item: MarketplaceProductItem, idx: number, showFlashSplit = false) => {
    const imgUrl = getProductImage(item);
    const isInCart = cartItemIds.includes(item.id);
    const isFav = wishlistIds.includes(item.id);
    const oldPrice = formatOldPrice(item.price);
    const percents = ['-24 %', '-18 %', '-20 %', '-15 %', '-22 %'];
    const discountText = percents[idx % percents.length];
    const sellerName = item.sellerName || item.seller_name || 'Boutique StudyCloud';
    const sellerId = String(item.sellerId || item.seller_id || sellerName);

    return (
      <div
        key={item.id}
        onClick={() => onSelectProduct(item)}
        className="group bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700/80 shadow-[0_4px_16px_-6px_rgba(124,45,18,0.10)] hover:shadow-[0_14px_30px_-10px_rgba(234,88,12,0.22)] hover:border-orange-300 dark:hover:border-orange-500/50 hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between overflow-hidden cursor-pointer"
      >
        <div>
          {/* Zone image propre avec badge FLASH + cœur favoris + bouton panier rond orange */}
          <div className="relative h-36 sm:h-44 bg-[#FFFBF7] dark:bg-[#1a2233] border-b border-orange-100/90 dark:border-slate-800 p-2.5 sm:p-3 flex items-center justify-center overflow-hidden">
            {/* Badge FLASH bordeaux + blanc style Loportunité */}
            {showFlashSplit || item.isBoosted ? (
              <div className="absolute top-2 left-2 z-10 inline-flex items-center rounded-full overflow-hidden shadow-sm border border-[#9F1239]/25">
                <span className="px-2 py-0.5 bg-gradient-to-r from-[#9F1239] to-[#BE123C] text-white text-[9px] sm:text-[10px] font-black tracking-wide flex items-center gap-0.5">
                  <Zap className="w-2.5 h-2.5 text-amber-300 fill-amber-300" />
                  <span>{item.isBoosted ? 'VEDETTE' : 'FLASH'}</span>
                </span>
                <span className="px-1.5 py-0.5 bg-[#FFFFFF] text-[#9F1239] text-[9px] sm:text-[10px] font-black">
                  {discountText}
                </span>
              </div>
            ) : (
              <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full bg-gradient-to-r from-[#EA580C] to-[#DC2626] text-white text-[9.5px] sm:text-[10px] font-black shadow-xs">
                {discountText}
              </span>
            )}

            {/* Bouton Cœur Favoris */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleWishlist(item.id);
              }}
              className="absolute top-2 right-2 z-10 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#FFFFFF] dark:bg-[#232d42] border border-orange-100 dark:border-slate-700 shadow-sm flex items-center justify-center text-stone-400 hover:text-rose-500 transition cursor-pointer"
              title={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            >
              <Heart className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>

            {/* Photo produit */}
            {imgUrl ? (
              <img
                src={imgUrl}
                alt={item.title}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <Package className="w-10 h-10 text-orange-200 dark:text-slate-600" />
            )}

            {/* Bouton Panier circulaire orange (signature image Loportunité) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCartItem(item.id, item.title);
              }}
              className={`absolute bottom-2 right-2 z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shadow-[0_6px_16px_-3px_rgba(234,88,12,0.55)] transition-all cursor-pointer active:scale-90 ${
                isInCart
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-gradient-to-br from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white'
              }`}
              title={isInCart ? 'Retirer du panier' : 'Ajouter au panier'}
            >
              {isInCart ? <Check className="w-4 h-4 stroke-[2.8]" /> : <ShoppingCart className="w-4 h-4 stroke-[2.2]" />}
            </button>
          </div>

          {/* Détails texte bien lisibles */}
          <div className="p-2.5 sm:p-3.5 space-y-1">
            <h3
              className="text-xs sm:text-[14px] font-extrabold text-stone-900 dark:text-white line-clamp-2 leading-snug min-h-[34px] sm:min-h-[40px] group-hover:text-[#EA580C] dark:group-hover:text-orange-400 transition-colors"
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
              className="inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-semibold text-stone-500 dark:text-slate-400 hover:text-[#EA580C] dark:hover:text-orange-400 truncate max-w-full text-left cursor-pointer"
              title={`Visiter la boutique ${sellerName}`}
            >
              <Store className="w-3 h-3 text-[#EA580C] shrink-0" />
              <span className="truncate">{sellerName}</span>
            </button>

            <div className="flex items-center gap-1 pt-0.5">
              <div className="flex items-center gap-0.5">
                {[0, 1, 2, 3, 4].map((s) => (
                  <Star key={s} className="w-3 h-3 fill-amber-400 text-amber-400" />
                ))}
              </div>
              <span className="text-[10px] font-semibold text-stone-400">
                ({Math.max(8, item.views || 0)})
              </span>
            </div>
          </div>
        </div>

        {/* Prix + Bouton Commander en ORANGE vif */}
        <div className="px-2.5 sm:px-3.5 pb-3 pt-0 space-y-2">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-sm sm:text-base font-black text-stone-950 dark:text-white">
              {item.price}
            </span>
            {oldPrice && (
              <span className="text-[10px] sm:text-[11px] text-stone-400 line-through font-medium">
                {oldPrice}
              </span>
            )}
            <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">
              {discountText}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOrderProduct(item);
            }}
            className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white font-extrabold text-xs shadow-[0_6px_16px_-4px_rgba(234,88,12,0.48)] hover:-translate-y-[1px] active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-1.5"
          >
            <span>Commander</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  // Barre de tri / filtre compacte style Loportunité
  const renderSortFilterBar = (count: number) => (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2 px-3 rounded-2xl bg-[#FFFFFF] dark:bg-[#131926] border border-orange-200/80 dark:border-slate-700/80 shadow-2xs">
      <div className="flex items-center gap-2 text-xs font-bold text-stone-700 dark:text-slate-200">
        <span className="w-2 h-2 rounded-full bg-[#EA580C]" />
        <span>
          {count} article{count > 1 ? 's' : ''} disponible{count > 1 ? 's' : ''}
        </span>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setShowSortFilterSheet(true)}
          className="px-3 py-1.5 rounded-full bg-stone-900 dark:bg-[#232b3e] hover:bg-stone-800 text-white text-[11px] sm:text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-orange-400" />
          <span>Filtrer</span>
          <span className="text-white/30">|</span>
          <ArrowUpDown className="w-3.5 h-3.5 text-orange-400" />
          <span>Trier</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full min-h-screen bg-[#FDF6EE] dark:bg-[#0b0f19] text-stone-900 dark:text-white transition-colors">
      {/* =================================================================== */}
      {/* EN-TÊTE FIXE STUDYMARKET COLLÉ SOUS L'EN-TÊTE BIBLIOTHÈQUE / ZOOM   */}
      {/* Logo ADN StudyCloud + 5 Menus dédiés + 3 Icônes + Recherche pilule  */}
      {/* =================================================================== */}
      <header
        className={`fixed top-[48px] md:top-[52px] left-0 right-0 ${
          isSidebarHidden ? 'md:left-0' : 'md:left-64'
        } z-30 bg-[#FFFFFF]/98 dark:bg-[#101624]/98 backdrop-blur-xl border-b border-orange-200/85 dark:border-slate-800 shadow-[0_8px_24px_-12px_rgba(124,45,18,0.14)] dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.72)] transition-all`}
      >
        <div className={`w-full ${isSidebarHidden ? 'max-w-[1440px]' : 'max-w-[1360px]'} mx-auto px-3 sm:px-5 lg:px-8 py-2 sm:py-2.5 space-y-2`}>
          {/* Ligne 1 : ☰ + Logo ADN StudyMarket | 5 Menus dédiés (Desktop) | Profil / Favoris / Panier */}
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            {/* Gauche : Bouton 3 traits (outils/tri, sans catégories) + Logo ADN + StudyMarket */}
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setIsUtilityDrawerOpen(true)}
                className="p-1.5 sm:p-2 rounded-xl text-stone-700 dark:text-slate-200 hover:bg-orange-50 dark:hover:bg-white/10 hover:text-[#EA580C] transition cursor-pointer shrink-0 border border-transparent hover:border-orange-200/70"
                title="Menu & Options StudyMarket"
              >
                <Menu className="w-5 h-5 stroke-[2.2]" />
              </button>

              <button
                type="button"
                onClick={() => navigateSection('accueil')}
                className="flex items-center gap-2 text-left cursor-pointer group min-w-0"
              >
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-[#261710] via-[#1C120C] to-[#0F0B08] border border-orange-500/45 shadow-[0_6px_16px_-4px_rgba(234,88,12,0.5)] flex items-center justify-center shrink-0 relative overflow-hidden">
                  <DnaLogo className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" glow={true} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm sm:text-lg font-black tracking-tight leading-none truncate">
                    <span className="text-[#EA580C]">Study</span>
                    <span className="text-stone-900 dark:text-white">Market</span>
                  </div>
                  <div className="hidden sm:block text-[10px] font-semibold text-stone-400 dark:text-slate-400 mt-0.5 truncate">
                    Achetez malin, étudiez mieux
                  </div>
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
                  { id: 'boutiques', label: 'Boutiques', Icon: Store, badge: shopsList.length },
                ] as const
              ).map((nav) => {
                const Icon = nav.Icon;
                const isActive = activeSection === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => navigateSection(nav.id)}
                    className={`px-2.5 lg:px-3.5 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap border ${
                      isActive
                        ? 'bg-gradient-to-r from-[#FFF1E6] to-[#FFEDD5] dark:from-orange-500/20 dark:to-orange-600/15 text-[#EA580C] dark:text-orange-400 border-orange-300/80 dark:border-orange-500/40 shadow-2xs'
                        : 'text-stone-600 dark:text-slate-300 border-transparent hover:bg-orange-50/70 dark:hover:bg-white/10 hover:text-[#EA580C] dark:hover:text-orange-400'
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

            {/* Droite : Les 3 icônes (Boutiques, Favoris, Panier) */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigateSection('boutiques')}
                className={`p-2 rounded-xl transition cursor-pointer relative ${
                  activeSection === 'boutiques'
                    ? 'bg-orange-100 dark:bg-orange-500/20 text-[#EA580C] dark:text-orange-400'
                    : 'text-stone-700 dark:text-slate-200 hover:bg-orange-50 dark:hover:bg-white/10 hover:text-[#EA580C]'
                }`}
                title="Boutiques vérifiées"
              >
                <User className="w-5 h-5 stroke-[2]" />
              </button>

              <button
                type="button"
                onClick={() => navigateSection(activeSection === 'favoris' ? 'accueil' : 'favoris')}
                className={`p-2 rounded-xl transition cursor-pointer relative ${
                  activeSection === 'favoris'
                    ? 'bg-orange-100 dark:bg-orange-500/20 text-[#EA580C] dark:text-orange-400'
                    : 'text-stone-700 dark:text-slate-200 hover:bg-orange-50 dark:hover:bg-white/10 hover:text-[#EA580C]'
                }`}
                title="Mes favoris"
              >
                <Heart className={`w-5 h-5 stroke-[2] ${activeSection === 'favoris' ? 'fill-[#EA580C] text-[#EA580C]' : ''}`} />
                {wishlistIds.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#EA580C] text-white text-[9.5px] font-black flex items-center justify-center shadow-xs">
                    {wishlistIds.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigateSection(activeSection === 'panier' ? 'accueil' : 'panier')}
                className={`p-2 rounded-xl transition cursor-pointer relative ${
                  activeSection === 'panier'
                    ? 'bg-orange-100 dark:bg-orange-500/20 text-[#EA580C] dark:text-orange-400'
                    : 'text-stone-700 dark:text-slate-200 hover:bg-orange-50 dark:hover:bg-white/10 hover:text-[#EA580C]'
                }`}
                title="Mon panier"
              >
                <ShoppingCart className="w-5 h-5 stroke-[2]" />
                {cartItemIds.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#EA580C] text-white text-[9.5px] font-black flex items-center justify-center shadow-xs">
                    {cartItemIds.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Ligne 2 : Barre de recherche pilule raccourcie & parfaitement centrée + bouton orange "Rechercher" */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (activeSection === 'panier') navigateSection('accueil');
            }}
            className="w-full max-w-md md:max-w-xl mx-auto flex items-center bg-[#FFFBF7] dark:bg-[#171f32] border border-orange-200/90 dark:border-slate-700 rounded-full p-1 pl-3.5 shadow-[0_3px_12px_-4px_rgba(124,45,18,0.10)] focus-within:bg-[#FFFFFF] dark:focus-within:bg-[#1a243a] focus-within:ring-2 focus-within:ring-orange-400/35 focus-within:border-[#EA580C] transition-all"
          >
            <Search className="w-4 h-4 text-stone-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeSection === 'panier') setIsCartViewOpen(false);
              }}
              placeholder="Rechercher un produit, une boutique..."
              className="flex-1 bg-transparent px-2.5 py-1 text-xs sm:text-[13px] font-medium text-stone-800 dark:text-white placeholder-stone-400 outline-none min-w-0"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 mr-1 text-stone-400 hover:text-stone-700 dark:hover:text-white rounded-full cursor-pointer shrink-0"
                title="Effacer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              className="px-3.5 sm:px-5 py-1.5 rounded-full bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white text-xs font-extrabold shadow-sm transition cursor-pointer shrink-0"
            >
              Rechercher
            </button>
          </form>
        </div>
      </header>

      {/* =================================================================== */}
      {/* CONTENU DÉFILANT PLEINE PAGE (FOND LÉGÈREMENT ORANGÉ #FDF6EE)       */}
      {/* =================================================================== */}
      <div className={`w-full ${isSidebarHidden ? 'max-w-[1440px]' : 'max-w-[1360px]'} mx-auto pt-[150px] sm:pt-[158px] md:pt-[160px] px-3 sm:px-5 lg:px-8 pb-24 md:pb-12`}>
        {/* Barre de navigation rapide mobile (5 menus dédiés sur mobile) */}
        <div className="flex md:hidden items-center justify-between gap-1 bg-[#FFFFFF] dark:bg-[#131926] border border-orange-200/80 dark:border-slate-800 rounded-2xl p-1 mb-4 shadow-2xs">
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
                onClick={() => navigateSection(nav.id)}
                className={`flex-1 py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer ${
                  isActive
                    ? 'bg-gradient-to-b from-[#FFF1E6] to-[#FFEDD5] dark:from-orange-500/20 dark:to-orange-600/15 text-[#EA580C] dark:text-orange-400 border border-orange-300/70 dark:border-orange-500/40 shadow-2xs'
                    : 'text-stone-500 dark:text-slate-400 border border-transparent'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-3.5 h-3.5 ${nav.id === 'favoris' && isActive ? 'fill-[#EA580C]' : ''}`} />
                  {'badge' in nav && nav.badge > 0 && (
                    <span className="absolute -top-1 -right-2 min-w-[13px] h-[13px] px-0.5 rounded-full bg-[#EA580C] text-white text-[8px] font-black flex items-center justify-center">
                      {nav.badge}
                    </span>
                  )}
                </div>
                <span className="truncate">{nav.label}</span>
              </button>
            );
          })}
        </div>

        {/* ================================================================= */}
        {/* MENU 1 : ACCUEIL                                                  */}
        {/* ================================================================= */}
        {activeSection === 'accueil' && (
          <div className="space-y-5 sm:space-y-7 animate-fadeIn">
            {/* Bandeau rapide de 7 catégories (clic ouvre directement le menu dédié Catégories) */}
            <div className="flex overflow-x-auto no-scrollbar gap-2.5 pb-1 sm:grid sm:grid-cols-7 sm:gap-3.5 sm:overflow-visible">
              {MARKET_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat.id);
                    navigateSection('categories');
                  }}
                  className="group flex flex-col items-center gap-1.5 cursor-pointer w-[68px] shrink-0 sm:w-auto"
                >
                  <div className="w-[64px] h-[64px] sm:w-full sm:h-auto sm:aspect-square sm:max-w-[78px] rounded-2xl bg-[#FFFFFF] dark:bg-[#161e2e] border border-orange-200/80 dark:border-slate-700/80 shadow-[0_4px_14px_-4px_rgba(124,45,18,0.10)] group-hover:border-[#EA580C] group-hover:shadow-[0_10px_22px_-6px_rgba(234,88,12,0.22)] group-hover:-translate-y-0.5 flex items-center justify-center p-2 transition-all duration-200">
                    <CategoryStudioArt id={cat.id} className="w-10 h-10 sm:w-12 sm:h-12 group-hover:scale-105 transition-transform" />
                  </div>
                  <span className="text-[10.5px] sm:text-xs font-bold text-stone-700 dark:text-slate-300 group-hover:text-[#EA580C] truncate max-w-full transition-colors">
                    {cat.shortLabel}
                  </span>
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  setActiveCategory('all');
                  navigateSection('categories');
                }}
                className="group flex flex-col items-center gap-1.5 cursor-pointer w-[68px] shrink-0 sm:w-auto"
              >
                <div className="w-[64px] h-[64px] sm:w-full sm:h-auto sm:aspect-square sm:max-w-[78px] rounded-2xl bg-[#FFFFFF] dark:bg-[#161e2e] border border-orange-200/80 dark:border-slate-700/80 shadow-[0_4px_14px_-4px_rgba(124,45,18,0.10)] group-hover:border-[#EA580C] group-hover:-translate-y-0.5 flex items-center justify-center p-2 transition-all duration-200">
                  <MoreHorizontal className="w-6 h-6 text-[#EA580C]" />
                </div>
                <span className="text-[10.5px] sm:text-xs font-bold text-stone-700 dark:text-slate-300 group-hover:text-[#EA580C]">
                  Tout
                </span>
              </button>
            </div>

            {/* Hero Publicitaire (100 % tons chauds orange/crème, zéro bleu) */}
            {!searchQuery.trim() && (
              <div className="rounded-[22px] sm:rounded-[26px] overflow-hidden border border-orange-200/90 dark:border-slate-800 shadow-[0_14px_38px_-14px_rgba(124,45,18,0.16)] bg-[#FFF8F1] dark:bg-[#141a29]">
                <div className="relative min-h-[245px] sm:min-h-[300px] lg:min-h-[345px] flex items-center overflow-hidden">
                  <img
                    src="/marketplace/hero-banner.jpg"
                    alt="Vitrine StudyMarket"
                    className="absolute inset-0 w-full h-full object-cover object-right pointer-events-none select-none"
                  />
                  <div
                    className="absolute inset-0 pointer-events-none dark:hidden"
                    style={{
                      background:
                        'linear-gradient(90deg, #FFF7EE 0%, #FFF7EE 44%, rgba(255,247,238,0.92) 60%, rgba(255,247,238,0.28) 78%, rgba(255,247,238,0.04) 100%)',
                    }}
                  />
                  <div
                    className="absolute inset-0 pointer-events-none hidden dark:block"
                    style={{
                      background:
                        'linear-gradient(90deg, #111520 0%, #111520 46%, rgba(17,21,32,0.92) 62%, rgba(17,21,32,0.45) 80%, rgba(17,21,32,0.18) 100%)',
                    }}
                  />

                  {/* Badge circulaire doré-orange */}
                  <div className="absolute top-3 right-3 sm:top-5 sm:right-6 z-20 w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#FBBF24] via-[#F97316] to-[#EA580C] shadow-[0_10px_24px_-4px_rgba(234,88,12,0.55),inset_0_2px_4px_rgba(255,255,255,0.45)] flex flex-col items-center justify-center text-white leading-none select-none rotate-3">
                    <span className="text-[7px] sm:text-[9px] font-black uppercase tracking-wider opacity-95">JUSQU'À</span>
                    <span className="text-base sm:text-2xl font-black tracking-tight my-0.5">60%</span>
                    <span className="text-[7px] sm:text-[9px] font-extrabold uppercase tracking-widest opacity-95">PROMO</span>
                  </div>

                  <div className="relative z-10 w-full md:w-[58%] lg:w-[52%] p-4 sm:p-8 lg:p-10 space-y-2.5 sm:space-y-4">
                    <p className="text-[9.5px] sm:text-xs font-extrabold uppercase tracking-[0.14em] text-[#C2410C] dark:text-orange-400 pr-14 sm:pr-0">
                      QUALITÉ PREMIUM, PRIX ÉTUDIANT.
                    </p>
                    <h1 className="text-xl sm:text-3xl lg:text-[42px] font-black text-stone-950 dark:text-white leading-[1.12] tracking-tight pr-14 sm:pr-0">
                      Tout ce dont vous avez besoin,{' '}
                      <span className="block sm:inline">
                        en <span className="text-[#EA580C] dark:text-orange-400">un seul endroit</span>
                      </span>
                    </h1>
                    <p className="text-[11.5px] sm:text-sm text-stone-600 dark:text-slate-300 leading-relaxed max-w-md font-medium">
                      Découvrez les meilleurs produits des boutiques vérifiées StudyCloud. Meilleurs prix, qualité garantie et commande directe rapide.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => navigateSection('categories')}
                        className="px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white font-extrabold text-xs sm:text-sm shadow-[0_10px_22px_-6px_rgba(234,88,12,0.55)] hover:-translate-y-0.5 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer"
                      >
                        <span>Acheter maintenant</span>
                        <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateSection('offres')}
                        className="px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl bg-[#FFFFFF] dark:bg-[#1e2638] hover:bg-orange-50 dark:hover:bg-[#273147] text-stone-800 dark:text-white font-bold text-xs sm:text-sm border border-orange-200 dark:border-slate-600 shadow-xs hover:-translate-y-0.5 transition-all cursor-pointer"
                      >
                        Voir les offres
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bandeau des 3 garanties */}
                <div className="bg-[#FFFFFF] dark:bg-[#131926] border-t border-orange-200/75 dark:border-slate-800 px-3.5 sm:px-8 py-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-orange-50 dark:bg-orange-500/15 border border-orange-200/70 dark:border-orange-500/30 text-[#EA580C] dark:text-orange-400 flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-stone-900 dark:text-white leading-tight">Livraison Rapide</div>
                      <div className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate">Sur campus et à domicile</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-orange-50 dark:bg-orange-500/15 border border-orange-200/70 dark:border-orange-500/30 text-[#EA580C] dark:text-orange-400 flex items-center justify-center shrink-0">
                      <RotateCcw className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-stone-900 dark:text-white leading-tight">Échanges Faciles</div>
                      <div className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate">Boutiques étudiantes vérifiées</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-orange-50 dark:bg-orange-500/15 border border-orange-200/70 dark:border-orange-500/30 text-[#EA580C] dark:text-orange-400 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-stone-900 dark:text-white leading-tight">Commande Sécurisée</div>
                      <div className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate">100 % protégé &amp; direct vendeur</div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Bannière Offre Flash — Dégradé Charbon & Orange Vif (zéro bleu!) */}
            {!searchQuery.trim() && (
              <div className="relative rounded-[22px] overflow-hidden bg-gradient-to-r from-[#1F120C] via-[#9A3412] to-[#EA580C] border border-orange-400/30 p-4 sm:p-6 shadow-[0_16px_38px_-12px_rgba(234,88,12,0.45)] text-white">
                <div
                  className="pointer-events-none absolute -top-24 right-1/4 w-96 h-96 rounded-full opacity-25 blur-3xl"
                  style={{ background: 'radial-gradient(circle, #FBBF24 0%, transparent 70%)' }}
                />

                <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-4 sm:gap-5">
                  <div className="flex items-center gap-3.5 sm:gap-6 w-full md:w-auto min-w-0">
                    <div
                      onClick={() => flashDealProduct && onSelectProduct(flashDealProduct)}
                      className="w-20 h-20 sm:w-28 sm:h-28 rounded-2xl bg-[#FFFFFF] border-2 border-orange-200 p-2 shadow-lg flex items-center justify-center shrink-0 cursor-pointer hover:scale-105 transition-transform overflow-hidden"
                    >
                      {flashDealProduct && getProductImage(flashDealProduct) ? (
                        <img src={getProductImage(flashDealProduct)} alt={flashDealProduct.title} className="w-full h-full object-contain" />
                      ) : (
                        <CategoryStudioArt id="fournitures" className="w-16 h-16 sm:w-20 sm:h-20" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-sm sm:text-lg font-black tracking-tight">
                        <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-[#FDE047] fill-[#FDE047] shrink-0" />
                        <span>Offre Flash</span>
                      </div>
                      <p className="text-xs sm:text-sm text-orange-100 font-medium truncate">
                        {flashDealProduct ? flashDealProduct.title : 'Offre à durée limitée'}
                      </p>
                      <div className="flex items-baseline gap-2 pt-0.5 flex-wrap">
                        <span className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-200 font-bold">Prix Spécial</span>
                        <span className="text-lg sm:text-2xl font-black text-white">
                          {flashDealProduct ? flashDealProduct.price : 'Meilleur prix'}
                        </span>
                        {flashDealProduct && formatOldPrice(flashDealProduct.price) && (
                          <span className="text-[11px] sm:text-sm text-orange-200/80 line-through font-semibold">
                            {formatOldPrice(flashDealProduct.price)}
                          </span>
                        )}
                      </div>
                      <div className="pt-1 flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => (flashDealProduct ? onSelectProduct(flashDealProduct) : navigateSection('offres'))}
                          className="px-4 sm:px-5 py-1.5 sm:py-2 rounded-xl bg-gradient-to-r from-[#FDE047] to-[#F59E0B] hover:from-[#FEF08A] hover:to-[#FBBF24] text-stone-950 font-extrabold text-xs shadow-md hover:-translate-y-0.5 transition-all cursor-pointer"
                        >
                          Profiter de l'offre
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateSection('offres')}
                          className="px-3 py-1.5 sm:py-2 rounded-xl border border-white/30 hover:bg-white/10 text-white font-bold text-xs transition cursor-pointer"
                        >
                          Toutes les offres →
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Compte à rebours 4 blocs */}
                  <div className="grid grid-cols-4 gap-2 sm:gap-3 w-full max-w-[270px] sm:max-w-none sm:w-auto shrink-0">
                    {[
                      { value: pad2(countdown.days), label: 'JOURS' },
                      { value: pad2(countdown.hours), label: 'HRS' },
                      { value: pad2(countdown.mins), label: 'MINS' },
                      { value: pad2(countdown.secs), label: 'SECS' },
                    ].map((unit) => (
                      <div
                        key={unit.label}
                        className="h-14 sm:w-16 sm:h-[74px] rounded-xl border border-white/25 flex flex-col items-center justify-center shadow-inner"
                        style={{ backgroundColor: 'rgba(0, 0, 0, 0.25)' }}
                      >
                        <span className="text-base sm:text-2xl font-black tracking-tight leading-none">{unit.value}</span>
                        <span className="text-[8.5px] sm:text-[10px] font-bold tracking-widest text-amber-200 mt-1">{unit.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Catégories Populaires */}
            {!searchQuery.trim() && (
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-orange-200/75 dark:border-slate-800 pb-2">
                  <h2 className="text-base sm:text-xl font-black text-stone-900 dark:text-white tracking-tight">
                    Catégories Populaires
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCategory('all');
                      navigateSection('categories');
                    }}
                    className="text-xs sm:text-sm font-extrabold text-[#EA580C] dark:text-orange-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Voir tout</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                  {MARKET_CATEGORIES.slice(0, 4).map((cat) => {
                    const count = categoryCounts[cat.id] || 0;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setActiveCategory(cat.id);
                          navigateSection('categories');
                        }}
                        className="group flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#131926] border border-orange-200/80 dark:border-slate-700/80 shadow-xs hover:shadow-md hover:border-[#EA580C] hover:-translate-y-0.5 transition-all text-left cursor-pointer min-w-0"
                      >
                        <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-xl bg-[#FFF7ED] dark:bg-[#1c2436] border border-orange-100 dark:border-slate-700 flex items-center justify-center p-1.5 shrink-0">
                          <CategoryStudioArt id={cat.id} className="w-9 h-9 sm:w-11 sm:h-11 group-hover:scale-105 transition-transform" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-extrabold text-stone-900 dark:text-white group-hover:text-[#EA580C] transition-colors truncate">
                            {cat.shortLabel}
                          </div>
                          <div className="text-[10.5px] sm:text-[11px] font-semibold text-stone-500 dark:text-slate-400 mt-0.5 truncate">
                            {count > 0 ? `${count} article${count > 1 ? 's' : ''}` : 'Découvrir'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Produits en Vedette (2 colonnes horizontales, boutons orange) */}
            {!searchQuery.trim() && featuredProducts.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-orange-200/75 dark:border-slate-800 pb-2">
                  <h2 className="text-base sm:text-xl font-black text-stone-900 dark:text-white tracking-tight">
                    Produits en Vedette
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigateSection('offres')}
                    className="text-xs sm:text-sm font-extrabold text-[#EA580C] dark:text-orange-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Voir tout</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                  {featuredProducts.map((item, index) => {
                    const imgUrl = getProductImage(item);
                    const isInCart = cartItemIds.includes(item.id);
                    const isFav = wishlistIds.includes(item.id);
                    const oldPrice = formatOldPrice(item.price);
                    const discount = index === 0 ? '-25 %' : '-20 %';

                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectProduct(item)}
                        className="group bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/85 dark:border-slate-700/80 shadow-[0_6px_22px_-8px_rgba(124,45,18,0.12)] hover:shadow-[0_14px_30px_-10px_rgba(234,88,12,0.22)] hover:border-orange-300 hover:-translate-y-0.5 transition-all p-3 sm:p-4 flex items-stretch gap-3.5 sm:gap-4 cursor-pointer"
                      >
                        <div className="relative w-28 sm:w-40 md:w-44 h-32 sm:h-36 rounded-xl bg-[#FFFBF7] dark:bg-[#1a2233] border border-orange-100 dark:border-slate-800 p-2 flex items-center justify-center shrink-0 overflow-hidden">
                          <div className="absolute top-2 left-2 z-10 inline-flex items-center rounded-full overflow-hidden shadow-xs border border-[#9F1239]/25">
                            <span className="px-1.5 py-0.5 bg-[#9F1239] text-white text-[9px] font-black flex items-center gap-0.5">
                              <Zap className="w-2.5 h-2.5 text-amber-300 fill-amber-300" />
                              <span>FLASH</span>
                            </span>
                            <span className="px-1.5 py-0.5 bg-[#FFFFFF] text-[#9F1239] text-[9px] font-black">
                              {discount}
                            </span>
                          </div>
                          {imgUrl ? (
                            <img src={imgUrl} alt={item.title} loading="eager" className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300" />
                          ) : (
                            <Package className="w-9 h-9 text-orange-200" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                          <div>
                            <div className="flex items-start justify-between gap-1.5">
                              <h3 className="text-xs sm:text-base font-extrabold text-stone-900 dark:text-white line-clamp-2 leading-snug group-hover:text-[#EA580C] transition-colors">
                                {item.title}
                              </h3>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleWishlist(item.id);
                                }}
                                className="p-1.5 rounded-full text-stone-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition cursor-pointer shrink-0"
                              >
                                <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              <div className="flex items-center gap-0.5">
                                {[0, 1, 2, 3, 4].map((s) => (
                                  <Star key={s} className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-amber-400 text-amber-400" />
                                ))}
                              </div>
                              <span className="text-[10.5px] sm:text-[11px] font-semibold text-stone-400 truncate">
                                ({Math.max(12, item.views || 0)}) • {item.sellerName || item.seller_name || 'Boutique'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-end justify-between gap-2 pt-2">
                            <div className="min-w-0">
                              <div className="flex items-baseline gap-1.5 flex-wrap">
                                <span className="text-sm sm:text-lg font-black text-stone-950 dark:text-white">{item.price}</span>
                                {oldPrice && (
                                  <span className="text-[10px] sm:text-xs text-stone-400 line-through font-semibold">{oldPrice}</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOrderProduct(item);
                                }}
                                className="px-3 sm:px-4 py-2 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white text-[11px] sm:text-xs font-extrabold shadow-sm transition cursor-pointer"
                              >
                                Commander
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleCartItem(item.id, item.title);
                                }}
                                className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer shadow-sm ${
                                  isInCart
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-orange-100 dark:bg-orange-500/20 text-[#EA580C] dark:text-orange-400 hover:bg-[#EA580C] hover:text-white'
                                }`}
                                title={isInCart ? 'Retirer du panier' : 'Ajouter au panier'}
                              >
                                {isInCart ? <Check className="w-4 h-4 stroke-[2.6]" /> : <ShoppingCart className="w-4 h-4" />}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 2 Cartes Publicitaires Éditoriales (Ambre Doré + Crème Terracotta — zéro bleu!) */}
            {!searchQuery.trim() && (
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-orange-200/75 dark:border-slate-800 pb-2">
                  <h2 className="text-base sm:text-xl font-black text-stone-900 dark:text-white tracking-tight">
                    Recommandé par nos Boutiques
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigateSection('boutiques')}
                    className="text-xs sm:text-sm font-extrabold text-[#EA580C] dark:text-orange-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Voir les boutiques</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                  {/* Bannière Ambre Doré */}
                  <div className="relative rounded-2xl overflow-hidden min-h-[168px] sm:min-h-[198px] flex items-center bg-gradient-to-r from-[#FCD34D] via-[#FBBF24] to-[#F59E0B] border border-amber-300 shadow-[0_12px_28px_-10px_rgba(245,158,11,0.45)] group">
                    <img
                      src="/marketplace/promo-amber.jpg"
                      alt="Collection Campus"
                      className="absolute inset-0 w-full h-full object-cover object-top scale-[1.06] group-hover:scale-[1.09] transition-transform duration-500 pointer-events-none select-none"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(90deg, rgba(251,191,36,0.97) 0%, rgba(251,191,36,0.88) 48%, rgba(251,191,36,0.14) 74%, transparent 100%)',
                      }}
                    />
                    <div className="relative z-10 p-4 sm:p-6 max-w-[66%] space-y-1.5 sm:space-y-2">
                      <h3 className="text-base sm:text-2xl font-black text-stone-950 leading-tight">Collection Campus</h3>
                      <p className="text-[11px] sm:text-sm font-semibold text-stone-900/85 leading-snug">
                        Jusqu'à -50% sur les fournitures &amp; accessoires
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCategory('fournitures');
                            navigateSection('categories');
                          }}
                          className="px-4 py-2 rounded-xl bg-stone-950 hover:bg-stone-800 text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1.5 shadow-md transition cursor-pointer"
                        >
                          <span>Découvrir</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Bannière Crème Pêche / Terracotta (zéro bleu!) */}
                  <div className="relative rounded-2xl overflow-hidden min-h-[168px] sm:min-h-[198px] flex items-center justify-between bg-gradient-to-r from-[#FFEDD5] via-[#FED7AA] to-[#FDBA74] border border-orange-300/80 shadow-[0_12px_28px_-10px_rgba(234,88,12,0.30)] group">
                    <div className="relative z-10 p-4 sm:p-6 max-w-[58%] space-y-1.5 sm:space-y-2">
                      <h3 className="text-base sm:text-2xl font-black text-stone-950 leading-tight">
                        Essentiels Études &amp; Bureau
                      </h3>
                      <p className="text-[11px] sm:text-sm font-semibold text-stone-800/85 leading-snug">
                        Jusqu'à -40% sur le matériel high-tech &amp; cours
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCategory('electronique');
                            navigateSection('categories');
                          }}
                          className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1.5 shadow-md transition cursor-pointer"
                        >
                          <span>Explorer</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="w-[44%] sm:w-[48%] h-[150px] sm:h-[185px] pr-2 sm:pr-3 flex items-end justify-end shrink-0 group-hover:scale-105 transition-transform duration-500">
                      <WarmEssentialsStudioScene />
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Meilleures Ventes / Catalogue complet */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-orange-200/75 dark:border-slate-800 pb-2">
                <h2 className="text-base sm:text-xl font-black text-stone-900 dark:text-white tracking-tight">
                  {searchQuery.trim() ? `Résultats pour « ${searchQuery.trim()} »` : 'Meilleures Ventes'}
                </h2>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="text-xs sm:text-sm font-extrabold text-[#EA580C] dark:text-orange-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>Actualiser</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {renderSortFilterBar(homeProducts.length)}

              {isLoadingProducts && productsList.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3">
                  <RefreshCw className="w-8 h-8 animate-spin text-[#EA580C]" />
                  <p className="text-xs font-bold text-stone-500 dark:text-slate-400">Chargement des produits...</p>
                </div>
              ) : homeProducts.length === 0 ? (
                <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700 py-14 px-4 text-center space-y-2.5">
                  <div className="w-14 h-14 rounded-2xl bg-orange-50 dark:bg-orange-500/15 text-[#EA580C] flex items-center justify-center mx-auto">
                    <Package className="w-7 h-7" />
                  </div>
                  <h3 className="text-base font-extrabold text-stone-900 dark:text-white">Aucun produit trouvé</h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400">Essayez un autre mot-clé ou actualisez.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                  {homeProducts.map((item, idx) => renderProductCard(item, idx, idx < 4))}
                </div>
              )}

              <div ref={infiniteProductsSentinelRef} className="w-full py-2 flex items-center justify-center">
                {isLoadingMoreProducts && (
                  <div className="flex items-center gap-2 text-stone-600 dark:text-slate-300 text-xs font-bold bg-[#FFFFFF] dark:bg-[#131926] px-4 py-2 rounded-xl shadow-xs border border-orange-200 dark:border-slate-700">
                    <RefreshCw className="w-4 h-4 animate-spin text-[#EA580C]" />
                    <span>Chargement d'autres produits...</span>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* ================================================================= */}
        {/* MENU 2 : CATÉGORIES (Page dédiée complète)                        */}
        {/* ================================================================= */}
        {activeSection === 'categories' && (
          <div className="space-y-5 animate-fadeIn">
            {/* En-tête du menu Catégories */}
            <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/85 dark:border-slate-700/80 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white flex items-center justify-center shadow-md shrink-0">
                  <LayoutGrid className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg sm:text-2xl font-black text-stone-950 dark:text-white tracking-tight">
                    Catégories StudyMarket
                  </h1>
                  <p className="text-xs text-stone-500 dark:text-slate-400 font-medium">
                    Explorez nos rayons par univers pour trouver rapidement vos fournitures et services.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigateSection('accueil')}
                className="self-start sm:self-auto px-3.5 py-2 rounded-xl bg-orange-50 dark:bg-[#1e2638] hover:bg-orange-100 text-[#C2410C] dark:text-orange-400 border border-orange-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Accueil</span>
              </button>
            </div>

            {/* Grille interactive de toutes les catégories */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => setActiveCategory('all')}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                  activeCategory === 'all'
                    ? 'bg-gradient-to-r from-[#FFF1E6] to-[#FFEDD5] dark:from-orange-500/20 dark:to-orange-600/15 border-[#EA580C] ring-2 ring-orange-400/30 shadow-md'
                    : 'bg-[#FFFFFF] dark:bg-[#131926] border-orange-200/80 dark:border-slate-700/80 hover:border-orange-300 shadow-2xs'
                }`}
              >
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-black text-stone-900 dark:text-white truncate">Tout le catalogue</div>
                  <div className="text-[11px] font-bold text-[#EA580C] dark:text-orange-400 mt-0.5">
                    {productsList.length} articles
                  </div>
                </div>
              </button>

              {MARKET_CATEGORIES.map((cat) => {
                const isSelected = activeCategory === cat.id;
                const count = categoryCounts[cat.id] || 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                      isSelected
                        ? 'bg-gradient-to-r from-[#FFF1E6] to-[#FFEDD5] dark:from-orange-500/20 dark:to-orange-600/15 border-[#EA580C] ring-2 ring-orange-400/30 shadow-md'
                        : 'bg-[#FFFFFF] dark:bg-[#131926] border-orange-200/80 dark:border-slate-700/80 hover:border-orange-300 shadow-2xs'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-xl bg-[#FFF7ED] dark:bg-[#1c2436] border border-orange-100 dark:border-slate-700 flex items-center justify-center p-1.5 shrink-0">
                      <CategoryStudioArt id={cat.id} className="w-9 h-9" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-black text-stone-900 dark:text-white truncate">{cat.shortLabel}</div>
                      <div className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate">{cat.subtitle}</div>
                      <div className="text-[10.5px] font-extrabold text-[#EA580C] dark:text-orange-400 mt-0.5">
                        {count} article{count > 1 ? 's' : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Produits du rayon sélectionné */}
            <div className="space-y-3.5 pt-2">
              <div className="flex items-center justify-between border-b border-orange-200/75 dark:border-slate-800 pb-2">
                <h2 className="text-base sm:text-lg font-black text-stone-900 dark:text-white">
                  {activeCategory === 'all'
                    ? 'Tous les articles'
                    : MARKET_CATEGORIES.find((c) => c.id === activeCategory)?.label}
                </h2>
                {activeCategory !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setActiveCategory('all')}
                    className="text-xs font-bold text-[#EA580C] hover:underline cursor-pointer"
                  >
                    Réinitialiser
                  </button>
                )}
              </div>

              {renderSortFilterBar(categoryProducts.length)}

              {categoryProducts.length === 0 ? (
                <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700 py-14 px-4 text-center space-y-2.5">
                  <Package className="w-10 h-10 text-orange-300 mx-auto" />
                  <h3 className="text-base font-extrabold text-stone-900 dark:text-white">Aucun article dans ce rayon</h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400">Découvrez les autres catégories ou affichez tout le catalogue.</p>
                  <button
                    type="button"
                    onClick={() => setActiveCategory('all')}
                    className="mt-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white text-xs font-extrabold cursor-pointer"
                  >
                    Voir tous les produits
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                  {categoryProducts.map((item, idx) => renderProductCard(item, idx, true))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* MENU 3 : OFFRES FLASH & BONS PLANS (Page dédiée complète)         */}
        {/* ================================================================= */}
        {activeSection === 'offres' && (
          <div className="space-y-5 animate-fadeIn">
            {/* Hero dédié Offres Flash (100 % Orange / Bordeaux / Charbon) */}
            <div className="relative rounded-[24px] overflow-hidden bg-gradient-to-r from-[#1C100B] via-[#9A3412] to-[#EA580C] border border-orange-400/40 p-5 sm:p-7 shadow-[0_16px_40px_-14px_rgba(234,88,12,0.5)] text-white">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="space-y-2 max-w-xl">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-amber-200 text-[11px] font-black uppercase tracking-wider">
                    <Flame className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />
                    <span>Ventes Flash &amp; Bons Plans StudyMarket</span>
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
                    Profitez des meilleures offres étudiantes du moment
                  </h1>
                  <p className="text-xs sm:text-sm text-orange-100/90 font-medium">
                    Sélection des produits vedettes, petits prix et nouveautés publiés par nos boutiques vérifiées.
                  </p>
                </div>

                <div className="grid grid-cols-4 gap-2 sm:gap-3 w-full max-w-[270px] sm:max-w-none sm:w-auto shrink-0">
                  {[
                    { value: pad2(countdown.days), label: 'JOURS' },
                    { value: pad2(countdown.hours), label: 'HRS' },
                    { value: pad2(countdown.mins), label: 'MINS' },
                    { value: pad2(countdown.secs), label: 'SECS' },
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="h-14 sm:w-16 sm:h-[74px] rounded-xl border border-white/25 flex flex-col items-center justify-center"
                      style={{ backgroundColor: 'rgba(0, 0, 0, 0.28)' }}
                    >
                      <span className="text-base sm:text-2xl font-black leading-none">{unit.value}</span>
                      <span className="text-[8.5px] sm:text-[10px] font-bold tracking-widest text-amber-200 mt-1">{unit.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Onglets de filtre Offres */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {(
                [
                  { id: 'all', label: 'Toutes les offres', Icon: Zap },
                  { id: 'boosted', label: 'Produits Vedettes', Icon: Sparkles },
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
                    className={`px-3.5 py-2 rounded-full text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white border-orange-400 shadow-sm'
                        : 'bg-[#FFFFFF] dark:bg-[#131926] text-stone-700 dark:text-slate-200 border-orange-200/80 dark:border-slate-700 hover:border-orange-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {renderSortFilterBar(offerProducts.length)}

            {offerProducts.length === 0 ? (
              <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700 py-14 text-center">
                <Tag className="w-10 h-10 text-orange-300 mx-auto mb-2" />
                <h3 className="text-base font-extrabold text-stone-900 dark:text-white">Aucune offre disponible</h3>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                {offerProducts.map((item, idx) => renderProductCard(item, idx, true))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* MENU 4 : BOUTIQUES VÉRIFIÉES (Page dédiée + Vue intérieure)       */}
        {/* ================================================================= */}
        {activeSection === 'boutiques' && (() => {
          const activeShopObj = selectedShop ? shopsList.find((s) => s.id === selectedShop.id) : null;

          // Vue à l'intérieur d'une boutique choisie
          if (selectedShop) {
            const shopProducts = sortProducts(
              searchedProducts.filter((p) => String(p.sellerId || p.seller_id || p.sellerName || 'boutique') === selectedShop.id)
            );
            return (
              <div className="space-y-5 animate-fadeIn">
                <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/85 dark:border-slate-700/80 p-4 sm:p-6 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-orange-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setSelectedShop(null)}
                      className="px-3.5 py-2 rounded-xl bg-orange-50 dark:bg-[#1e2638] hover:bg-orange-100 text-[#C2410C] dark:text-orange-400 border border-orange-200 dark:border-slate-700 text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Toutes les boutiques</span>
                    </button>
                    {activeShopObj?.isFollowed && (
                      <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
                        Abonné ✓
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-[#F97316] to-[#C2410C] text-white font-black text-xl flex items-center justify-center overflow-hidden shadow-md shrink-0 border-2 border-orange-200">
                      {activeShopObj?.avatar ? (
                        <img src={activeShopObj.avatar} alt={selectedShop.name} className="w-full h-full object-cover" />
                      ) : (
                        selectedShop.name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h1 className="text-xl sm:text-2xl font-black text-stone-950 dark:text-white truncate">
                          {selectedShop.name}
                        </h1>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-500/20 text-[#C2410C] dark:text-orange-300 text-[10px] font-black">
                          <BadgeCheck className="w-3.5 h-3.5" />
                          <span>Vérifiée</span>
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                        <MapPin className="w-3.5 h-3.5 text-[#EA580C]" />
                        <span>
                          {[activeShopObj?.school, activeShopObj?.filiere, activeShopObj?.country].filter(Boolean).join(' • ') ||
                            'Boutique StudyCloud'}
                        </span>
                      </p>
                      <div className="text-xs font-extrabold text-[#EA580C] dark:text-orange-400">
                        {shopProducts.length} produit{shopProducts.length > 1 ? 's' : ''} en vente
                      </div>
                    </div>
                  </div>
                </div>

                {renderSortFilterBar(shopProducts.length)}

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                  {shopProducts.map((item, idx) => renderProductCard(item, idx, true))}
                </div>
              </div>
            );
          }

          // Répertoire complet des Boutiques
          const displayedShops = shopsList.filter((shop) => {
            if (shopFilterTab === 'followed' && !shop.isFollowed) return false;
            if (shopSearch.trim()) {
              const q = shopSearch.toLowerCase();
              const hay = `${shop.name} ${shop.school || ''} ${shop.country || ''}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          return (
            <div className="space-y-5 animate-fadeIn">
              <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/85 dark:border-slate-700/80 p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white flex items-center justify-center shadow-md shrink-0">
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <h1 className="text-lg sm:text-2xl font-black text-stone-950 dark:text-white tracking-tight">
                      Boutiques Vérifiées ({shopsList.length})
                    </h1>
                    <p className="text-xs text-stone-500 dark:text-slate-400 font-medium">
                      Visitez les boutiques étudiantes et commandez directement auprès des vendeurs.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:flex-initial">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={shopSearch}
                      onChange={(e) => setShopSearch(e.target.value)}
                      placeholder="Filtrer une boutique..."
                      className="w-full sm:w-48 pl-8 pr-3 py-1.5 rounded-full bg-[#FFFBF7] dark:bg-[#1a2233] border border-orange-200 dark:border-slate-700 text-xs font-semibold outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShopFilterTab('all')}
                    className={`px-3 py-1.5 rounded-full text-xs font-extrabold border transition cursor-pointer ${
                      shopFilterTab === 'all'
                        ? 'bg-[#EA580C] text-white border-[#EA580C]'
                        : 'bg-[#FFFFFF] dark:bg-[#1a2233] text-stone-700 dark:text-slate-200 border-orange-200 dark:border-slate-700'
                    }`}
                  >
                    Toutes
                  </button>
                  <button
                    type="button"
                    onClick={() => setShopFilterTab('followed')}
                    className={`px-3 py-1.5 rounded-full text-xs font-extrabold border transition cursor-pointer ${
                      shopFilterTab === 'followed'
                        ? 'bg-[#EA580C] text-white border-[#EA580C]'
                        : 'bg-[#FFFFFF] dark:bg-[#1a2233] text-stone-700 dark:text-slate-200 border-orange-200 dark:border-slate-700'
                    }`}
                  >
                    Abonnements ({followedSellerIds.length})
                  </button>
                </div>
              </div>

              {displayedShops.length === 0 ? (
                <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700 py-14 text-center space-y-2">
                  <Store className="w-10 h-10 text-orange-300 mx-auto" />
                  <h3 className="text-base font-extrabold text-stone-900 dark:text-white">Aucune boutique trouvée</h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400">
                    {shopFilterTab === 'followed'
                      ? "Vous n'êtes encore abonné à aucune boutique."
                      : 'Aucune boutique ne correspond à votre filtre.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {displayedShops.map((shop) => (
                    <div
                      key={shop.id}
                      onClick={() => setSelectedShop({ id: shop.id, name: shop.name })}
                      className="group bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/85 dark:border-slate-700/80 p-4 shadow-xs hover:shadow-lg hover:border-[#EA580C] hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-4"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-[#F97316] to-[#C2410C] text-white font-black text-sm flex items-center justify-center overflow-hidden shadow-sm shrink-0">
                          {shop.avatar ? (
                            <img src={shop.avatar} alt={shop.name} className="w-full h-full object-cover" />
                          ) : (
                            shop.name.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="text-sm sm:text-base font-black text-stone-900 dark:text-white group-hover:text-[#EA580C] truncate">
                              {shop.name}
                            </h3>
                            <BadgeCheck className="w-4 h-4 text-[#EA580C] shrink-0" />
                          </div>
                          <p className="text-[11px] text-stone-500 dark:text-slate-400 flex items-center gap-1 truncate mt-0.5">
                            <MapPin className="w-3 h-3 text-[#EA580C] shrink-0" />
                            <span className="truncate">
                              {[shop.school, shop.country].filter(Boolean).join(' • ') || 'StudyCloud'}
                            </span>
                          </p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <span className="px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-[#C2410C] dark:text-orange-300 text-[10px] font-extrabold">
                              {shop.count} produit{shop.count > 1 ? 's' : ''}
                            </span>
                            {shop.isFollowed && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                                Abonné ✓
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Miniatures des 3 premiers produits de la boutique */}
                      <div className="grid grid-cols-3 gap-2">
                        {shop.products.slice(0, 3).map((p) => {
                          const pImg = getProductImage(p);
                          return (
                            <div
                              key={p.id}
                              className="aspect-square rounded-xl bg-[#FFFBF7] dark:bg-[#1a2233] border border-orange-100 dark:border-slate-800 p-1.5 flex items-center justify-center overflow-hidden"
                            >
                              {pImg ? (
                                <img src={pImg} alt={p.title} className="w-full h-full object-contain" loading="lazy" />
                              ) : (
                                <Package className="w-6 h-6 text-orange-200" />
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        className="w-full py-2 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] group-hover:from-[#EA580C] group-hover:to-[#C2410C] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition"
                      >
                        <span>Visiter la boutique</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* ================================================================= */}
        {/* MENU 5 : FAVORIS (Page dédiée complète)                           */}
        {/* ================================================================= */}
        {activeSection === 'favoris' && (
          <div className="space-y-5 animate-fadeIn">
            <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/85 dark:border-slate-700/80 p-4 sm:p-5 shadow-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-rose-500 to-[#EA580C] text-white flex items-center justify-center shadow-md shrink-0">
                  <Heart className="w-5 h-5 fill-white" />
                </div>
                <div>
                  <h1 className="text-lg sm:text-2xl font-black text-stone-950 dark:text-white tracking-tight">
                    Mes Favoris ({wishlistProducts.length})
                  </h1>
                  <p className="text-xs text-stone-500 dark:text-slate-400 font-medium">
                    Retrouvez tous les articles que vous avez enregistrés.
                  </p>
                </div>
              </div>

              {wishlistIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setWishlistIds([])}
                  className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-xs font-bold transition cursor-pointer shrink-0"
                >
                  Vider
                </button>
              )}
            </div>

            {wishlistProducts.length === 0 ? (
              <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700 py-14 px-4 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-orange-50 dark:bg-orange-500/15 text-[#EA580C] flex items-center justify-center mx-auto">
                  <Heart className="w-7 h-7" />
                </div>
                <h3 className="text-base font-extrabold text-stone-900 dark:text-white">Aucun produit favori</h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                  Appuyez sur le cœur d'un produit pour l'ajouter à votre sélection personnelle.
                </p>
                <button
                  type="button"
                  onClick={() => navigateSection('accueil')}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white font-extrabold text-xs shadow-md cursor-pointer"
                >
                  Explorer StudyMarket
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                {wishlistProducts.map((item, idx) => renderProductCard(item, idx, true))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* MENU 6 : MON PANIER (Page dédiée complète)                        */}
        {/* ================================================================= */}
        {activeSection === 'panier' && (
          <div className="space-y-5 animate-fadeIn">
            <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/85 dark:border-slate-700/80 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigateSection('accueil')}
                  className="px-3 py-2 rounded-xl bg-orange-50 dark:bg-[#1e2638] hover:bg-orange-100 text-[#C2410C] dark:text-orange-400 border border-orange-200 dark:border-slate-700 font-extrabold text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Retour</span>
                </button>
                <div>
                  <h1 className="text-base sm:text-xl font-black text-stone-950 dark:text-white flex items-center gap-2">
                    <ShoppingCart className="w-5 h-5 text-[#EA580C]" />
                    <span>Mon Panier ({cartProducts.length})</span>
                  </h1>
                  {cartEstimatedTotal > 0 && (
                    <p className="text-xs font-extrabold text-[#EA580C] dark:text-orange-400">
                      Total estimé : {cartEstimatedTotal.toLocaleString('fr-FR')} FCFA
                    </p>
                  )}
                </div>
              </div>
            </div>

            {cartProducts.length === 0 ? (
              <div className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700 p-12 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-orange-50 dark:bg-orange-500/15 text-[#EA580C] flex items-center justify-center mx-auto">
                  <ShoppingCart className="w-7 h-7" />
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-stone-900 dark:text-white">Votre panier est vide</h3>
                <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                  Ajoutez des articles depuis StudyMarket pour préparer vos commandes rapidement !
                </p>
                <button
                  type="button"
                  onClick={() => navigateSection('accueil')}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white font-extrabold text-xs shadow-md transition cursor-pointer"
                >
                  Découvrir la Marketplace
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                {cartProducts.map((item) => {
                  const imgUrl = getProductImage(item);
                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectProduct(item)}
                      className="bg-[#FFFFFF] dark:bg-[#131926] rounded-2xl border border-orange-200/80 dark:border-slate-700/80 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between cursor-pointer group"
                    >
                      <div>
                        <div className="relative h-36 sm:h-44 bg-[#FFFBF7] dark:bg-[#1a2233] border-b border-orange-100 dark:border-slate-800 p-2.5 flex items-center justify-center">
                          {imgUrl ? (
                            <img src={imgUrl} alt={item.title} className="w-full h-full object-contain group-hover:scale-105 transition-transform" />
                          ) : (
                            <Package className="w-9 h-9 text-orange-200" />
                          )}
                        </div>
                        <div className="p-2.5 sm:p-3 space-y-1">
                          <h4 className="font-extrabold text-xs sm:text-sm text-stone-900 dark:text-white line-clamp-2 group-hover:text-[#EA580C]">
                            {item.title}
                          </h4>
                          <p className="text-[10.5px] text-stone-500 dark:text-slate-400 truncate">
                            {item.sellerName || item.seller_name || 'Boutique StudyCloud'}
                          </p>
                        </div>
                      </div>

                      <div className="p-2.5 sm:p-3 pt-0 space-y-2">
                        <div className="text-sm sm:text-base font-black text-stone-950 dark:text-white">{item.price}</div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOrderProduct(item);
                            }}
                            className="flex-1 py-2 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white font-extrabold text-[11px] sm:text-xs shadow-xs transition cursor-pointer truncate"
                          >
                            Commander
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleCartItem(item.id, item.title);
                            }}
                            className="px-2.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 text-rose-600 dark:text-rose-400 font-bold text-[11px] sm:text-xs transition cursor-pointer shrink-0"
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
            className="w-80 max-w-[88vw] h-full bg-[#FFFFFF] dark:bg-[#121826] shadow-2xl border-r border-orange-200 dark:border-slate-800 flex flex-col"
          >
            <div className="px-5 py-4 border-b border-orange-100 dark:border-slate-800 flex items-center justify-between bg-[#FFF8F1] dark:bg-[#171e2e]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#1C120C] border border-orange-500/40 flex items-center justify-center">
                  <DnaLogo className="w-5 h-5" glow={true} />
                </div>
                <span className="font-black text-base tracking-tight">
                  <span className="text-[#EA580C]">Study</span>
                  <span className="text-stone-900 dark:text-white">Market</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsUtilityDrawerOpen(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-white hover:bg-orange-100/60 dark:hover:bg-white/10 cursor-pointer"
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
                    { id: 'boutiques', label: `Boutiques Vérifiées (${shopsList.length})`, Icon: Store },
                    { id: 'favoris', label: `Mes Favoris (${wishlistIds.length})`, Icon: Heart },
                    { id: 'panier', label: `Mon Panier (${cartItemIds.length})`, Icon: ShoppingCart },
                  ] as const
                ).map((item) => {
                  const Icon = item.Icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateSection(item.id)}
                      className={`w-full px-3.5 py-2.5 rounded-xl flex items-center justify-between text-xs font-extrabold transition cursor-pointer ${
                        active
                          ? 'bg-orange-50 dark:bg-orange-500/20 text-[#EA580C] dark:text-orange-400 border border-orange-200 dark:border-orange-500/40'
                          : 'text-stone-700 dark:text-slate-200 hover:bg-orange-50/60 dark:hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 text-[#EA580C]" />
                        <span>{item.label}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 opacity-50" />
                    </button>
                  );
                })}
              </div>

              {/* Options de tri */}
              <div className="space-y-1.5 pt-3 border-t border-orange-100 dark:border-slate-800">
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
                    className={`w-full px-3.5 py-2 rounded-xl flex items-center justify-between text-xs font-bold transition cursor-pointer ${
                      sortMode === opt.id
                        ? 'bg-orange-50 dark:bg-orange-500/20 text-[#EA580C] dark:text-orange-400'
                        : 'text-stone-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-white/5'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {sortMode === opt.id && <Check className="w-4 h-4 text-[#EA580C]" />}
                  </button>
                ))}
              </div>

              <div className="pt-3 border-t border-orange-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    onRefresh();
                    setIsUtilityDrawerOpen(false);
                  }}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Actualiser le catalogue</span>
                </button>
              </div>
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
            className="w-full sm:max-w-md bg-[#FFFFFF] dark:bg-[#131926] rounded-t-3xl sm:rounded-3xl border border-orange-200 dark:border-slate-700 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-orange-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 font-black text-sm text-stone-900 dark:text-white">
                <SlidersHorizontal className="w-4 h-4 text-[#EA580C]" />
                <span>Trier &amp; Affiner les résultats</span>
              </div>
              <button
                type="button"
                onClick={() => setShowSortFilterSheet(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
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
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-left text-xs font-extrabold flex items-center justify-between transition cursor-pointer ${
                      sortMode === opt.id
                        ? 'bg-orange-50 dark:bg-orange-500/20 border-[#EA580C] text-[#EA580C] dark:text-orange-400'
                        : 'bg-[#FFFBF7] dark:bg-[#1a2233] border-orange-100 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-orange-300'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {sortMode === opt.id && <Check className="w-4 h-4 text-[#EA580C]" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
