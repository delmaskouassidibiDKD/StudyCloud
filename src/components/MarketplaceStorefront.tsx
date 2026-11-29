import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  Mail,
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
} from 'lucide-react';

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

type MarketCategoryId = 'all' | 'fournitures' | 'electronique' | 'livres' | 'formations' | 'services' | 'accessoires';

interface MarketCategoryConfig {
  id: Exclude<MarketCategoryId, 'all'>;
  label: string;
  shortLabel: string;
  keywords: string[];
}

const MARKET_CATEGORIES: MarketCategoryConfig[] = [
  {
    id: 'fournitures',
    label: 'Fournitures',
    shortLabel: 'Fournitures',
    keywords: ['matériel scolaire', 'calculatrice', 'règle', 'géométr', 'cahier', 'stylo', 'trousse', 'compas', 'équerre', 'fourniture', 'scolaire'],
  },
  {
    id: 'electronique',
    label: 'Électronique',
    shortLabel: 'Électronique',
    keywords: ['électronique', 'electronique', 'calculatrice', 'ordinateur', 'pc', 'laptop', 'téléphone', 'phone', 'casque', 'écouteur', 'montre', 'tablette', 'chargeur', 'clé usb', 'tech'],
  },
  {
    id: 'livres',
    label: 'Livres & PDF',
    shortLabel: 'Livres & PDF',
    keywords: ['vente digital', 'pdf', 'livre', 'document', 'cours', 'annale', 'fascicule', 'manuel', 'ebook', 'e-book', 'sujet', 'corrigé'],
  },
  {
    id: 'formations',
    label: 'Formations',
    shortLabel: 'Formations',
    keywords: ['formation', 'cours particuliers', 'coaching', 'bootcamp', 'vidéo', 'atelier', 'certification'],
  },
  {
    id: 'services',
    label: 'Services',
    shortLabel: 'Services',
    keywords: ['service', 'tutorat', 'impression', 'reliure', 'saisie', 'rédaction', 'traduction', 'aide', 'mémoire'],
  },
  {
    id: 'accessoires',
    label: 'Accessoires',
    shortLabel: 'Accessoires',
    keywords: ['autre', 'mode', 'sac', 'tenue', 'blouse', 'accessoire', 'beauté', 'sport', 'maison', 'chaussure', 'vêtement'],
  },
];

const TESTIMONIALS = [
  {
    name: 'Amina Koné',
    role: 'Acheteuse vérifiée • BTS Électrotechnique',
    initials: 'AK',
    avatarBg: 'from-rose-500 to-orange-500',
    quote: '« Super produits, livraison rapide sur le campus et vendeurs très réactifs. StudyMarket est devenu mon réflexe pour mes fournitures ! »',
  },
  {
    name: 'Jean-Marc Kouassi',
    role: 'Acheteur vérifié • Licence Informatique',
    initials: 'JK',
    avatarBg: 'from-blue-600 to-indigo-600',
    quote: '« J’ai trouvé ma calculatrice scientifique et mes fascicules de TD en quelques clics. Les prix sont transparents et adaptés aux étudiants. »',
  },
  {
    name: 'Fatoumata Diallo',
    role: 'Acheteuse vérifiée • Génie Civil',
    initials: 'FD',
    avatarBg: 'from-emerald-500 to-teal-600',
    quote: '« Interface très fluide, commande directe sécurisée avec les boutiques vérifiées. Je recommande à tous les étudiants ! »',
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

const formatFakeOldPrice = (priceStr?: string): string | null => {
  const num = parseNumericPrice(priceStr);
  if (!num) return null;
  const old = Math.round((num * 1.25) / 50) * 50 || Math.round(num * 1.25);
  const currency = priceStr?.replace(/[\d\s.,]+/g, '').trim() || 'FCFA';
  return `${old.toLocaleString('fr-FR')} ${currency}`;
};

const CategoryStudioArt: React.FC<{ id: Exclude<MarketCategoryId, 'all'>; className?: string }> = ({ id, className = 'w-11 h-11' }) => {
  switch (id) {
    case 'fournitures':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="calcBody" x1="12" y1="8" x2="44" y2="54" gradientUnits="userSpaceOnUse">
              <stop stopColor="#475569" />
              <stop offset="1" stopColor="#1E293B" />
            </linearGradient>
            <linearGradient id="rulerGold" x1="36" y1="10" x2="54" y2="56" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FDE047" />
              <stop offset="1" stopColor="#F59E0B" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="22" ry="4" fill="#0F172A" fillOpacity="0.1" />
          <rect x="38" y="10" width="13" height="44" rx="3" fill="url(#rulerGold)" />
          <path d="M38 18h5M38 24h3M38 30h5M38 36h3M38 42h5M38 48h3" stroke="#92400E" strokeWidth="1.5" strokeLinecap="round" />
          <rect x="13" y="12" width="28" height="42" rx="6" fill="url(#calcBody)" />
          <rect x="17" y="16" width="20" height="10" rx="2.5" fill="#CCFBF1" />
          <path d="M22 21h10" stroke="#0F766E" strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="32" r="2.2" fill="#E2E8F0" />
          <circle cx="27" cy="32" r="2.2" fill="#E2E8F0" />
          <circle cx="34" cy="32" r="2.2" fill="#FB923C" />
          <circle cx="20" cy="39" r="2.2" fill="#E2E8F0" />
          <circle cx="27" cy="39" r="2.2" fill="#E2E8F0" />
          <circle cx="34" cy="39" r="2.2" fill="#FB923C" />
          <rect x="18" y="45" width="11" height="4.5" rx="2" fill="#38BDF8" />
          <circle cx="34" cy="47.2" r="2.2" fill="#F97316" />
        </svg>
      );
    case 'electronique':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="hpBand" x1="12" y1="8" x2="52" y2="48" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F1F5F9" />
              <stop offset="0.5" stopColor="#CBD5E1" />
              <stop offset="1" stopColor="#94A3B8" />
            </linearGradient>
            <linearGradient id="hpCup" x1="0" y1="28" x2="0" y2="52" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F8FAFC" />
              <stop offset="1" stopColor="#CBD5E1" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="20" ry="4" fill="#0F172A" fillOpacity="0.11" />
          <path d="M14 34C14 20.5 22 12 32 12C42 12 50 20.5 50 34" stroke="url(#hpBand)" strokeWidth="6" strokeLinecap="round" />
          <path d="M18 33C18 22 24 16 32 16C40 16 46 22 46 33" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.8" strokeLinecap="round" />
          <rect x="10" y="30" width="11" height="20" rx="5.5" fill="url(#hpCup)" stroke="#94A3B8" strokeWidth="1.2" />
          <rect x="19" y="32" width="4" height="16" rx="2" fill="#475569" />
          <rect x="43" y="30" width="11" height="20" rx="5.5" fill="url(#hpCup)" stroke="#94A3B8" strokeWidth="1.2" />
          <rect x="41" y="32" width="4" height="16" rx="2" fill="#475569" />
        </svg>
      );
    case 'livres':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="bkBlue" x1="10" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
              <stop stopColor="#3B82F6" />
              <stop offset="1" stopColor="#1D4ED8" />
            </linearGradient>
            <linearGradient id="bkRed" x1="16" y1="8" x2="54" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FB7185" />
              <stop offset="1" stopColor="#E11D48" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="22" ry="4" fill="#0F172A" fillOpacity="0.1" />
          <rect x="12" y="28" width="38" height="22" rx="4" fill="url(#bkBlue)" />
          <rect x="16" y="32" width="30" height="4" rx="2" fill="#FFFFFF" fillOpacity="0.85" />
          <rect x="16" y="13" width="34" height="20" rx="4" fill="url(#bkRed)" />
          <rect x="20" y="17" width="18" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.9" />
          <rect x="20" y="23" width="12" height="2.5" rx="1.25" fill="#FFE4E6" />
          <rect x="40" y="16" width="6" height="14" rx="1.5" fill="#FFFFFF" fillOpacity="0.25" />
        </svg>
      );
    case 'formations':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="capGrad" x1="8" y1="12" x2="56" y2="42" gradientUnits="userSpaceOnUse">
              <stop stopColor="#334155" />
              <stop offset="1" stopColor="#0F172A" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="55" rx="20" ry="4" fill="#0F172A" fillOpacity="0.11" />
          <path d="M32 14L8 25L32 36L56 25L32 14Z" fill="url(#capGrad)" />
          <path d="M18 30V43C18 46.5 24.3 49 32 49C39.7 49 46 46.5 46 43V30L32 36.5L18 30Z" fill="#1E293B" />
          <path d="M51 27.5V41" stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="51" cy="43" r="3" fill="#FBBF24" />
          <circle cx="32" cy="25" r="2.2" fill="#FBBF24" />
        </svg>
      );
    case 'services':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="bagTan" x1="12" y1="18" x2="52" y2="52" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F59E0B" />
              <stop offset="1" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="21" ry="4" fill="#0F172A" fillOpacity="0.1" />
          <path d="M24 22V17C24 14.8 25.8 13 28 13H36C38.2 13 40 14.8 40 17V22" stroke="#78350F" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="11" y="21" width="42" height="30" rx="6" fill="url(#bagTan)" />
          <path d="M11 31H53" stroke="#92400E" strokeWidth="2" />
          <rect x="27" y="28" width="10" height="7" rx="2" fill="#FEF3C7" stroke="#92400E" strokeWidth="1.5" />
        </svg>
      );
    case 'accessoires':
    default:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <defs>
            <linearGradient id="packCream" x1="14" y1="12" x2="50" y2="54" gradientUnits="userSpaceOnUse">
              <stop stopColor="#E7D7C1" />
              <stop offset="1" stopColor="#C2A382" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="56" rx="20" ry="4" fill="#0F172A" fillOpacity="0.1" />
          <path d="M24 19V15C24 12.2 26.2 10 29 10H35C37.8 10 40 12.2 40 15V19" stroke="#8C6D4F" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="16" y="18" width="32" height="35" rx="10" fill="url(#packCream)" />
          <rect x="21" y="32" width="22" height="15" rx="5" fill="#D4B899" stroke="#A68666" strokeWidth="1.2" />
          <path d="M26 36H38" stroke="#785A3E" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
  }
};

const BlueEssentialsStudioScene: React.FC = () => (
  <svg viewBox="0 0 260 175" className="w-full h-full object-contain drop-shadow-md" fill="none">
    <defs>
      <linearGradient id="sofaFabric" x1="40" y1="75" x2="215" y2="150" gradientUnits="userSpaceOnUse">
        <stop stopColor="#475569" />
        <stop offset="1" stopColor="#1E293B" />
      </linearGradient>
      <linearGradient id="cushionTone" x1="60" y1="88" x2="180" y2="128" gradientUnits="userSpaceOnUse">
        <stop stopColor="#64748B" />
        <stop offset="1" stopColor="#334155" />
      </linearGradient>
      <linearGradient id="wallFrame" x1="120" y1="12" x2="178" y2="66" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#E2E8F0" />
      </linearGradient>
    </defs>
    <rect x="116" y="10" width="54" height="52" rx="6" fill="url(#wallFrame)" stroke="#CBD5E1" strokeWidth="2.5" />
    <path d="M128 36L143 21L158 36L143 51L128 36Z" fill="#93C5FD" fillOpacity="0.65" />
    <circle cx="143" cy="36" r="7" fill="#1D4ED8" fillOpacity="0.3" />
    <path d="M236 125C228 112 228 96 239 86C244 98 244 114 236 125Z" fill="#15803D" />
    <path d="M236 125C244 110 251 102 256 96C255 110 247 120 236 125Z" fill="#22C55E" />
    <path d="M234 126C222 118 214 108 212 96C224 102 232 114 234 126Z" fill="#16A34A" />
    <rect x="223" y="124" width="24" height="24" rx="5" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.5" />
    <ellipse cx="136" cy="160" rx="100" ry="7" fill="#0F172A" fillOpacity="0.16" />
    <rect x="52" y="148" width="6" height="11" rx="2" fill="#78350F" />
    <rect x="212" y="148" width="6" height="11" rx="2" fill="#78350F" />
    <rect x="44" y="86" width="182" height="56" rx="12" fill="url(#sofaFabric)" />
    <rect x="56" y="92" width="76" height="32" rx="8" fill="url(#cushionTone)" />
    <rect x="138" y="92" width="76" height="32" rx="8" fill="url(#cushionTone)" />
    <rect x="40" y="110" width="18" height="38" rx="7" fill="#334155" />
    <rect x="212" y="110" width="18" height="38" rx="7" fill="#334155" />
    <rect x="54" y="124" width="162" height="26" rx="6" fill="#1E293B" />
    <rect x="64" y="100" width="26" height="24" rx="6" transform="rotate(-8 64 100)" fill="#F8FAFC" />
    <rect x="178" y="98" width="26" height="24" rx="6" transform="rotate(8 178 98)" fill="#DBEAFE" />
    <rect x="92" y="138" width="84" height="7" rx="3.5" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.5" />
    <path d="M104 145L100 158M164 145L168 158" stroke="#94A3B8" strokeWidth="3" strokeLinecap="round" />
    <rect x="116" y="120" width="36" height="18" rx="3" fill="#0F172A" stroke="#94A3B8" strokeWidth="1.5" />
    <rect x="119" y="123" width="30" height="12" rx="1.5" fill="#38BDF8" />
    <rect x="110" y="137" width="48" height="2.5" rx="1.25" fill="#CBD5E1" />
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
  const [activeCategory, setActiveCategory] = useState<MarketCategoryId>('all');
  const [selectedSellerFilter, setSelectedSellerFilter] = useState<{ id: string; name: string } | null>(null);
  const [isWishlistViewOpen, setIsWishlistViewOpen] = useState(false);
  const [isCategoriesDrawerOpen, setIsCategoriesDrawerOpen] = useState(false);
  const [isShopsDrawerOpen, setIsShopsDrawerOpen] = useState(false);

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

  // Carrousel avis
  const [testimonialIdx, setTestimonialIdx] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      setTestimonialIdx((prev) => (prev + 1) % TESTIMONIALS.length);
    }, 6000);
    return () => clearInterval(t);
  }, []);

  // Newsletter fonctionnelle
  const [newsletterEmail, setNewsletterEmail] = useState(() => {
    try {
      return localStorage.getItem('studycloud_market_newsletter_email') || '';
    } catch {
      return '';
    }
  });
  const [newsletterSubscribed, setNewsletterSubscribed] = useState(() => {
    try {
      return Boolean(localStorage.getItem('studycloud_market_newsletter_email'));
    } catch {
      return false;
    }
  });

  const handleSubscribeNewsletter = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newsletterEmail.trim();
    if (!trimmed || !trimmed.includes('@')) return;
    try {
      localStorage.setItem('studycloud_market_newsletter_email', trimmed);
    } catch {}
    setNewsletterSubscribed(true);
  };

  const flashDealRef = useRef<HTMLDivElement>(null);
  const catalogSectionRef = useRef<HTMLDivElement>(null);

  const scrollToRef = (ref: React.RefObject<HTMLDivElement | null>) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const resetToHome = () => {
    setIsCartViewOpen(false);
    setActiveCategory('all');
    setSelectedSellerFilter(null);
    setIsWishlistViewOpen(false);
    setSearchQuery('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Boutiques réelles extraites dynamiquement
  const shopsList = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; school?: string; country?: string; avatar?: string; count: number; isFollowed: boolean }
    >();
    productsList.forEach((p) => {
      const sId = String(p.sellerId || p.seller_id || p.sellerName || 'boutique');
      const sName = p.sellerName || p.seller_name || 'Boutique StudyCloud';
      const existing = map.get(sId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(sId, {
          id: sId,
          name: sName,
          school: p.sellerSchool || p.seller_school,
          country: p.sellerCountry || p.seller_country,
          avatar: p.sellerAvatarUrl || p.seller_avatar_url,
          count: 1,
          isFollowed: followedSellerIds.includes(sId),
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

  const filteredProducts = useMemo(() => {
    return productsList.filter((item) => {
      if (isWishlistViewOpen && !wishlistIds.includes(item.id)) return false;
      if (selectedSellerFilter) {
        const sId = String(item.sellerId || item.seller_id || item.sellerName || 'boutique');
        if (sId !== selectedSellerFilter.id) return false;
      }
      if (!matchesCategory(item, activeCategory)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${item.title} ${item.description} ${item.category} ${item.sellerName || ''} ${item.price}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [productsList, isWishlistViewOpen, wishlistIds, selectedSellerFilter, activeCategory, searchQuery]);

  const flashDealProduct = useMemo(() => {
    const withImage = productsList.filter((p) => (p.imageUrls && p.imageUrls.length > 0) || p.imageUrl);
    return withImage.find((p) => p.isBoosted || p.is_boosted) || withImage[0] || productsList[0] || null;
  }, [productsList]);

  const featuredProducts = useMemo(() => {
    const boostedFirst = [...filteredProducts].sort((a, b) => Number(Boolean(b.isBoosted)) - Number(Boolean(a.isBoosted)));
    return boostedFirst.slice(0, 4);
  }, [filteredProducts]);

  const cartProducts = useMemo(
    () => productsList.filter((item) => cartItemIds.includes(item.id)),
    [productsList, cartItemIds]
  );

  const isFilteredMode =
    isWishlistViewOpen ||
    Boolean(selectedSellerFilter) ||
    activeCategory !== 'all' ||
    Boolean(searchQuery.trim());

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const currentTestimonial = TESTIMONIALS[testimonialIdx];
  const getProductImage = (item: MarketplaceProductItem) =>
    item.imageUrls && item.imageUrls.length > 0 ? item.imageUrls[0] : item.imageUrl || '';

  return (
    <div className="w-full min-h-screen bg-[#FFFFFF] dark:bg-[#0b0f19] text-slate-900 dark:text-white transition-colors">
      {/* =================================================================== */}
      {/* EN-TÊTE FIXE STUDYMARKET COLLÉ SOUS L'EN-TÊTE BIBLIOTHÈQUE / ZOOM   */}
      {/* Contient : ☰ + Logo/Nom + 5 Nav Desktop + 3 Boutons + Recherche     */}
      {/* =================================================================== */}
      <header
        className={`fixed top-[48px] md:top-[52px] left-0 right-0 ${
          isSidebarHidden ? 'md:left-0' : 'md:left-64'
        } z-30 bg-[#FFFFFF]/98 dark:bg-[#0e1526]/98 backdrop-blur-xl border-b border-slate-200/85 dark:border-slate-800 shadow-[0_6px_22px_-12px_rgba(15,23,42,0.12)] dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.7)] transition-all`}
      >
        <div className={`w-full ${isSidebarHidden ? 'max-w-[1440px]' : 'max-w-[1360px]'} mx-auto px-3 sm:px-5 lg:px-8 py-2 sm:py-2.5 space-y-2`}>
          {/* Ligne 1 : ☰ + Logo/StudyMarket (gauche) | 5 Boutons Navigation Desktop (centre) | Profil/Favoris/Panier (droite) */}
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            {/* Gauche : 3 traits + Logo + Nom */}
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setIsCategoriesDrawerOpen(true)}
                className="p-1.5 sm:p-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer shrink-0"
                title="Menu des catégories"
              >
                <Menu className="w-5 h-5 stroke-[2.2]" />
              </button>

              <button
                type="button"
                onClick={resetToHome}
                className="flex items-center gap-2 text-left cursor-pointer group min-w-0"
              >
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] shadow-[0_6px_14px_-3px_rgba(29,78,216,0.5)] flex items-center justify-center text-white shrink-0 relative overflow-hidden">
                  <div className="absolute inset-0 bg-gradient-to-b from-white/25 to-transparent pointer-events-none" />
                  <Store className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.3] relative z-10" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm sm:text-lg font-black text-slate-900 dark:text-white tracking-tight leading-none group-hover:text-[#1D4ED8] transition-colors truncate">
                    StudyMarket
                  </div>
                  <div className="hidden sm:block text-[10px] font-medium text-slate-400 dark:text-slate-400 mt-0.5 truncate">
                    Achetez malin, étudiez mieux
                  </div>
                </div>
              </button>
            </div>

            {/* Centre (Ordinateur uniquement) : Les 5 boutons de navigation juste au-dessus du champ de recherche */}
            <nav className="hidden md:flex items-center justify-center gap-1 lg:gap-1.5 flex-1 min-w-0">
              <button
                type="button"
                onClick={resetToHome}
                className={`px-2.5 lg:px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  !isFilteredMode && !isCartViewOpen
                    ? 'bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Home className="w-3.5 h-3.5 shrink-0" />
                <span>Accueil</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsCartViewOpen(false);
                  setIsCategoriesDrawerOpen(true);
                }}
                className={`px-2.5 lg:px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  activeCategory !== 'all' && !isCartViewOpen
                    ? 'bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span>Catégories</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsCartViewOpen(false);
                  setActiveCategory('all');
                  setSelectedSellerFilter(null);
                  setIsWishlistViewOpen(false);
                  setTimeout(() => scrollToRef(flashDealRef), 80);
                }}
                className="px-2.5 lg:px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#1D4ED8] dark:hover:text-blue-400 transition-all cursor-pointer whitespace-nowrap"
              >
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span>Offres</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsCartViewOpen(false);
                  setIsWishlistViewOpen((prev) => !prev);
                  setTimeout(() => scrollToRef(catalogSectionRef), 80);
                }}
                className={`px-2.5 lg:px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  isWishlistViewOpen && !isCartViewOpen
                    ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 shrink-0 ${isWishlistViewOpen ? 'fill-rose-500 text-rose-500' : ''}`} />
                <span>Favoris</span>
                {wishlistIds.length > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#1D4ED8] text-white text-[9.5px] font-black flex items-center justify-center">
                    {wishlistIds.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsCartViewOpen(false);
                  setIsShopsDrawerOpen(true);
                }}
                className={`px-2.5 lg:px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  selectedSellerFilter && !isCartViewOpen
                    ? 'bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Store className="w-3.5 h-3.5 shrink-0" />
                <span>Boutiques</span>
              </button>
            </nav>

            {/* Droite : Les 3 icônes (Boutiques/Compte, Favoris + badge, Panier + badge) */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsShopsDrawerOpen(true)}
                className="p-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#1D4ED8] transition cursor-pointer relative"
                title="Boutiques vérifiées StudyCloud"
              >
                <User className="w-5 h-5 stroke-[2]" />
                {shopsList.length > 0 && (
                  <span className="hidden sm:flex absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-slate-800 dark:bg-slate-600 text-white text-[9px] font-black items-center justify-center">
                    {shopsList.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsCartViewOpen(false);
                  setIsWishlistViewOpen((prev) => !prev);
                  if (!isWishlistViewOpen) {
                    setTimeout(() => scrollToRef(catalogSectionRef), 80);
                  }
                }}
                className={`p-2 rounded-xl transition cursor-pointer relative ${
                  isWishlistViewOpen && !isCartViewOpen
                    ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#1D4ED8]'
                }`}
                title="Mes favoris"
              >
                <Heart className={`w-5 h-5 stroke-[2] ${isWishlistViewOpen && !isCartViewOpen ? 'fill-rose-500 text-rose-500' : ''}`} />
                {wishlistIds.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#1D4ED8] text-white text-[9.5px] font-black flex items-center justify-center shadow-xs">
                    {wishlistIds.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsCartViewOpen(!isCartViewOpen)}
                className={`p-2 rounded-xl transition cursor-pointer relative ${
                  isCartViewOpen
                    ? 'bg-blue-50 dark:bg-blue-500/20 text-[#1D4ED8] dark:text-blue-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#1D4ED8]'
                }`}
                title="Mon panier"
              >
                <ShoppingCart className="w-5 h-5 stroke-[2]" />
                {cartItemIds.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#1D4ED8] text-white text-[9.5px] font-black flex items-center justify-center shadow-xs">
                    {cartItemIds.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Ligne 2 : Champ de recherche raccourci et parfaitement centré */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setIsCartViewOpen(false);
              scrollToRef(catalogSectionRef);
            }}
            className="w-full max-w-md md:max-w-xl mx-auto flex items-center bg-[#F8FAFC] dark:bg-[#141e34] border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-[0_3px_12px_-4px_rgba(15,23,42,0.08)] overflow-hidden focus-within:bg-[#FFFFFF] dark:focus-within:bg-[#16223c] focus-within:ring-2 focus-within:ring-[#1D4ED8]/30 focus-within:border-[#1D4ED8] transition-all"
          >
            <div className="pl-3 text-slate-400 shrink-0">
              <Search className="w-4 h-4" />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (isCartViewOpen) setIsCartViewOpen(false);
              }}
              placeholder="Rechercher des produits, boutiques, marques..."
              className="flex-1 bg-transparent px-2.5 py-2 text-xs sm:text-[13px] font-medium text-slate-800 dark:text-white placeholder-slate-400 outline-none min-w-0"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 mr-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
                title="Effacer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              className="px-4 sm:px-5 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white flex items-center justify-center transition cursor-pointer shrink-0"
              title="Rechercher"
            >
              <Search className="w-4 h-4 stroke-[2.3]" />
            </button>
          </form>
        </div>
      </header>

      {/* =================================================================== */}
      {/* CONTENU DÉFILANT PLEINE PAGE (Sous les 2 en-têtes fixes collés)     */}
      {/* =================================================================== */}
      <div className={`w-full ${isSidebarHidden ? 'max-w-[1440px]' : 'max-w-[1360px]'} mx-auto pt-[152px] sm:pt-[160px] md:pt-[162px] px-3 sm:px-5 lg:px-8 pb-24 md:pb-12`}>
        {isCartViewOpen ? (
          /* ================================================================= */
          /* VUE PANIER MODERNISÉE                                             */
          /* ================================================================= */
          <div className="space-y-5 animate-fadeIn">
            <div className="bg-[#F8FAFC] dark:bg-[#11192c] rounded-2xl border border-slate-200/80 dark:border-slate-700/60 p-3 sm:p-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsCartViewOpen(false)}
                className="px-3 py-2 rounded-xl bg-[#FFFFFF] dark:bg-[#1c2842] hover:bg-slate-100 dark:hover:bg-[#263659] text-slate-800 dark:text-white font-bold text-xs flex items-center gap-1.5 border border-slate-200/80 dark:border-slate-700 shadow-2xs transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour</span>
              </button>

              <div className="flex items-center gap-2 font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 text-[#1D4ED8] dark:text-blue-400 shrink-0" />
                <span className="truncate">Mon Panier ({cartProducts.length})</span>
              </div>

              <div className="w-16 hidden sm:block shrink-0" />
            </div>

            {cartProducts.length === 0 ? (
              <div className="bg-[#F8FAFC] dark:bg-[#11192c] rounded-3xl border border-slate-200/80 dark:border-slate-700/60 p-10 sm:p-12 text-center">
                <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center mx-auto mb-3.5">
                  <ShoppingCart className="w-7 h-7" />
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">Votre panier est vide</h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                  Parcourez StudyMarket et ajoutez vos fournitures, livres et articles favoris au panier !
                </p>
                <button
                  type="button"
                  onClick={() => setIsCartViewOpen(false)}
                  className="mt-5 px-5 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-xs shadow-md transition cursor-pointer"
                >
                  Découvrir la Marketplace
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                {cartProducts.map((item) => {
                  const imgUrl = getProductImage(item);
                  const isFav = wishlistIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectProduct(item)}
                      className="bg-[#FFFFFF] dark:bg-[#11192c] rounded-2xl border border-slate-200/80 dark:border-slate-700/60 overflow-hidden shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between cursor-pointer group"
                    >
                      <div>
                        <div className="relative h-32 sm:h-44 bg-[#F8FAFC] dark:bg-[#16213b] p-2.5 flex items-center justify-center overflow-hidden">
                          {imgUrl ? (
                            <img src={imgUrl} alt={item.title} className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300" />
                          ) : (
                            <Package className="w-9 h-9 text-slate-300" />
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleWishlist(item.id);
                            }}
                            className="absolute top-2 right-2 w-7 h-7 rounded-full bg-[#FFFFFF] dark:bg-[#1c2842] shadow-sm flex items-center justify-center text-slate-500 hover:text-rose-500 transition cursor-pointer"
                          >
                            <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
                          </button>
                        </div>
                        <div className="p-2.5 sm:p-3.5 space-y-1">
                          <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white line-clamp-2 group-hover:text-[#1D4ED8] transition-colors">
                            {item.title}
                          </h4>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                            {item.sellerName || item.seller_name || 'Boutique StudyCloud'}
                          </p>
                        </div>
                      </div>

                      <div className="p-2.5 sm:p-3.5 pt-0 space-y-2">
                        <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">{item.price}</div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOrderProduct(item);
                            }}
                            className="flex-1 py-1.5 sm:py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-[11px] sm:text-xs shadow-xs transition cursor-pointer truncate"
                          >
                            Commander
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleCartItem(item.id, item.title);
                            }}
                            className="px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 text-rose-600 dark:text-rose-400 font-bold text-[11px] sm:text-xs transition cursor-pointer shrink-0"
                            title="Retirer du panier"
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
        ) : (
          /* ================================================================= */
          /* VITRINE E-COMMERCE PLEINE PAGE                                    */
          /* ================================================================= */
          <div className="space-y-5 sm:space-y-7">
            {/* Barre de navigation rapide mobile (sur ordinateur ces 5 boutons sont dans l'en-tête fixe en haut) */}
            <div className="flex md:hidden items-center justify-between gap-1 bg-[#F8FAFC] dark:bg-[#11192c] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-1">
              <button
                type="button"
                onClick={resetToHome}
                className={`flex-1 py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer ${
                  !isFilteredMode ? 'bg-[#FFFFFF] dark:bg-[#1c2842] text-[#1D4ED8] dark:text-blue-400 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                <span className="truncate">Accueil</span>
              </button>

              <button
                type="button"
                onClick={() => setIsCategoriesDrawerOpen(true)}
                className={`flex-1 py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer ${
                  activeCategory !== 'all' ? 'bg-[#FFFFFF] dark:bg-[#1c2842] text-[#1D4ED8] dark:text-blue-400 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="truncate">Catégories</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveCategory('all');
                  setSelectedSellerFilter(null);
                  setIsWishlistViewOpen(false);
                  setTimeout(() => scrollToRef(flashDealRef), 80);
                }}
                className="flex-1 py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-slate-500 dark:text-slate-400 transition cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5" />
                <span className="truncate">Offres</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsWishlistViewOpen((prev) => !prev);
                  setTimeout(() => scrollToRef(catalogSectionRef), 80);
                }}
                className={`flex-1 py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer ${
                  isWishlistViewOpen ? 'bg-[#FFFFFF] dark:bg-[#1c2842] text-rose-600 dark:text-rose-400 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <div className="relative">
                  <Heart className={`w-3.5 h-3.5 ${isWishlistViewOpen ? 'fill-rose-500 text-rose-500' : ''}`} />
                  {wishlistIds.length > 0 && (
                    <span className="absolute -top-1 -right-2 min-w-[13px] h-[13px] px-0.5 rounded-full bg-[#1D4ED8] text-white text-[8px] font-black flex items-center justify-center">
                      {wishlistIds.length}
                    </span>
                  )}
                </div>
                <span className="truncate">Favoris</span>
              </button>

              <button
                type="button"
                onClick={() => setIsShopsDrawerOpen(true)}
                className={`flex-1 py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer ${
                  selectedSellerFilter ? 'bg-[#FFFFFF] dark:bg-[#1c2842] text-[#1D4ED8] dark:text-blue-400 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Store className="w-3.5 h-3.5" />
                <span className="truncate">Boutiques</span>
              </button>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* 3. BANDEAU DES 7 CATÉGORIES (Scroll fluide mobile / 7 cols PC)*/}
            {/* ------------------------------------------------------------- */}
            <div className="flex overflow-x-auto no-scrollbar gap-2.5 pb-1 sm:grid sm:grid-cols-7 sm:gap-3.5 sm:overflow-visible">
              {MARKET_CATEGORIES.map((cat) => {
                const isSelected = activeCategory === cat.id && !isWishlistViewOpen;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setIsWishlistViewOpen(false);
                      setSelectedSellerFilter(null);
                      setActiveCategory((prev) => (prev === cat.id ? 'all' : cat.id));
                      setTimeout(() => scrollToRef(catalogSectionRef), 90);
                    }}
                    className="group flex flex-col items-center gap-1.5 cursor-pointer w-[68px] shrink-0 sm:w-auto"
                  >
                    <div
                      className={`w-[64px] h-[64px] sm:w-full sm:h-auto sm:aspect-square sm:max-w-[78px] rounded-2xl bg-[#FFFFFF] dark:bg-[#16213b] border flex items-center justify-center p-2 transition-all duration-200 ${
                        isSelected
                          ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/25 shadow-[0_8px_20px_-6px_rgba(29,78,216,0.35)] -translate-y-0.5'
                          : 'border-slate-200/75 dark:border-slate-700/70 shadow-[0_4px_14px_-4px_rgba(15,23,42,0.08)] group-hover:shadow-[0_10px_22px_-6px_rgba(15,23,42,0.14)] group-hover:-translate-y-0.5'
                      }`}
                    >
                      <CategoryStudioArt id={cat.id} className="w-10 h-10 sm:w-12 sm:h-12 group-hover:scale-105 transition-transform" />
                    </div>
                    <span
                      className={`text-[10.5px] sm:text-xs font-bold truncate max-w-full transition-colors ${
                        isSelected ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-slate-700 dark:text-slate-300 group-hover:text-[#1D4ED8]'
                      }`}
                    >
                      {cat.shortLabel}
                    </span>
                  </button>
                );
              })}

              {/* Tuile "Tout" (•••) */}
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('all');
                  setSelectedSellerFilter(null);
                  setIsWishlistViewOpen(false);
                  setIsCategoriesDrawerOpen(true);
                }}
                className="group flex flex-col items-center gap-1.5 cursor-pointer w-[68px] shrink-0 sm:w-auto"
              >
                <div
                  className={`w-[64px] h-[64px] sm:w-full sm:h-auto sm:aspect-square sm:max-w-[78px] rounded-2xl bg-[#FFFFFF] dark:bg-[#16213b] border flex items-center justify-center p-2 transition-all duration-200 ${
                    activeCategory === 'all' && !isWishlistViewOpen && !selectedSellerFilter
                      ? 'border-[#1D4ED8]/50 shadow-[0_6px_16px_-4px_rgba(29,78,216,0.18)]'
                      : 'border-slate-200/75 dark:border-slate-700/70 shadow-[0_4px_14px_-4px_rgba(15,23,42,0.08)] group-hover:-translate-y-0.5'
                  }`}
                >
                  <MoreHorizontal className="w-6 h-6 text-slate-800 dark:text-slate-200 group-hover:text-[#1D4ED8] transition-colors" />
                </div>
                <span className="text-[10.5px] sm:text-xs font-bold text-slate-700 dark:text-slate-300 group-hover:text-[#1D4ED8]">
                  Tout
                </span>
              </button>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* 4. HERO BANNER PUBLICITAIRE + 3 GARANTIES                     */}
            {/* ------------------------------------------------------------- */}
            {!isFilteredMode && (
              <div className="rounded-[22px] sm:rounded-[26px] overflow-hidden border border-slate-200/80 dark:border-slate-800 shadow-[0_14px_38px_-14px_rgba(15,23,42,0.12)] bg-[#F5F8FD] dark:bg-[#131d33]">
                <div className="relative min-h-[245px] sm:min-h-[300px] lg:min-h-[350px] flex items-center overflow-hidden">
                  <img
                    src="/marketplace/hero-banner.jpg"
                    alt="Vitrine StudyMarket"
                    className="absolute inset-0 w-full h-full object-cover object-right pointer-events-none select-none"
                  />
                  <div
                    className="absolute inset-0 pointer-events-none dark:hidden"
                    style={{
                      background:
                        'linear-gradient(90deg, #F4F7FC 0%, #F4F7FC 44%, rgba(244,247,252,0.92) 60%, rgba(244,247,252,0.28) 78%, rgba(244,247,252,0.02) 100%)',
                    }}
                  />
                  <div
                    className="absolute inset-0 pointer-events-none hidden dark:block"
                    style={{
                      background:
                        'linear-gradient(90deg, #0F172A 0%, #0F172A 46%, rgba(15,23,42,0.92) 62%, rgba(15,23,42,0.45) 80%, rgba(15,23,42,0.18) 100%)',
                    }}
                  />

                  {/* Badge circulaire doré "JUSQU'À 60% PROMO" */}
                  <div className="absolute top-3 right-3 sm:top-5 sm:right-6 z-20 w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#FBBF24] via-[#F59E0B] to-[#D97706] shadow-[0_10px_24px_-4px_rgba(245,158,11,0.55),inset_0_2px_4px_rgba(255,255,255,0.45)] flex flex-col items-center justify-center text-white leading-none select-none rotate-3">
                    <span className="text-[7px] sm:text-[9px] font-black uppercase tracking-wider opacity-95">JUSQU'À</span>
                    <span className="text-base sm:text-2xl font-black tracking-tight my-0.5">60%</span>
                    <span className="text-[7px] sm:text-[9px] font-extrabold uppercase tracking-widest opacity-95">PROMO</span>
                  </div>

                  {/* Contenu texte Hero (pr-16 sur mobile pour ne jamais toucher le badge doré) */}
                  <div className="relative z-10 w-full md:w-[58%] lg:w-[52%] p-4 sm:p-8 lg:p-10 space-y-2.5 sm:space-y-4">
                    <p className="text-[9.5px] sm:text-xs font-extrabold uppercase tracking-[0.14em] text-[#D97706] dark:text-amber-400 pr-14 sm:pr-0">
                      QUALITÉ PREMIUM, PRIX ÉTUDIANT.
                    </p>
                    <h1 className="text-xl sm:text-3xl lg:text-[42px] font-black text-slate-900 dark:text-white leading-[1.12] tracking-tight pr-14 sm:pr-0">
                      Tout ce dont vous avez besoin,{' '}
                      <span className="block sm:inline">
                        en <span className="text-[#1D4ED8] dark:text-blue-400">un seul endroit</span>
                      </span>
                    </h1>
                    <p className="text-[11.5px] sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md font-medium">
                      Découvrez les meilleurs produits des boutiques vérifiées StudyCloud. Meilleurs prix, qualité garantie et commande directe rapide.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => scrollToRef(catalogSectionRef)}
                        className="px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-xs sm:text-sm shadow-[0_10px_22px_-6px_rgba(29,78,216,0.55)] hover:-translate-y-0.5 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer"
                      >
                        <span>Acheter maintenant</span>
                        <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToRef(flashDealRef)}
                        className="px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl bg-[#FFFFFF] dark:bg-[#1c2842] hover:bg-slate-50 dark:hover:bg-[#243456] text-slate-800 dark:text-white font-bold text-xs sm:text-sm border border-slate-200 dark:border-slate-600/60 shadow-xs hover:-translate-y-0.5 transition-all cursor-pointer"
                      >
                        Voir les offres
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bandeau des 3 garanties */}
                <div className="bg-[#FFFFFF] dark:bg-[#11192c] border-t border-slate-200/70 dark:border-slate-800 px-3.5 sm:px-8 py-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight">Livraison Rapide</div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">Sur campus et à domicile</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <RotateCcw className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight">Échanges Faciles</div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">Boutiques étudiantes vérifiées</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight">Commande Sécurisée</div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">100 % protégé &amp; direct vendeur</div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ------------------------------------------------------------- */}
            {/* 5. BANNIÈRE BLEU ROYAL "⚡ OFFRE FLASH" + COMPTE À REBOURS    */}
            {/* ------------------------------------------------------------- */}
            {!isFilteredMode && (
              <div
                ref={flashDealRef}
                className="relative rounded-[22px] overflow-hidden bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#1D4ED8] p-4 sm:p-6 shadow-[0_16px_38px_-12px_rgba(29,78,216,0.5)] text-white scroll-mt-44"
              >
                <div
                  className="pointer-events-none absolute -top-24 left-1/3 w-96 h-96 rounded-full opacity-25 blur-3xl"
                  style={{ background: 'radial-gradient(circle, #60A5FA 0%, transparent 70%)' }}
                />

                <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-4 sm:gap-5">
                  <div className="flex items-center gap-3.5 sm:gap-6 w-full md:w-auto min-w-0">
                    <div
                      onClick={() => flashDealProduct && onSelectProduct(flashDealProduct)}
                      className="w-20 h-20 sm:w-28 sm:h-28 rounded-2xl bg-[#FFFFFF] p-2 shadow-lg flex items-center justify-center shrink-0 cursor-pointer hover:scale-105 transition-transform overflow-hidden"
                    >
                      {flashDealProduct && getProductImage(flashDealProduct) ? (
                        <img
                          src={getProductImage(flashDealProduct)}
                          alt={flashDealProduct.title}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <CategoryStudioArt id="fournitures" className="w-16 h-16 sm:w-20 sm:h-20" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-sm sm:text-lg font-black tracking-tight">
                        <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-[#FBBF24] fill-[#FBBF24] shrink-0" />
                        <span>Offre Flash</span>
                      </div>
                      <p className="text-xs sm:text-sm text-blue-100 font-medium truncate">
                        {flashDealProduct ? flashDealProduct.title : 'Offre à durée limitée'}
                      </p>
                      <div className="flex items-baseline gap-2 pt-0.5 flex-wrap">
                        <span className="text-[10px] sm:text-[11px] uppercase tracking-wider text-blue-200 font-bold">Prix Spécial</span>
                        <span className="text-lg sm:text-2xl font-black text-white">
                          {flashDealProduct ? flashDealProduct.price : 'Meilleur prix'}
                        </span>
                        {flashDealProduct && formatFakeOldPrice(flashDealProduct.price) && (
                          <span className="text-[11px] sm:text-sm text-blue-200/80 line-through font-semibold">
                            {formatFakeOldPrice(flashDealProduct.price)}
                          </span>
                        )}
                      </div>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (flashDealProduct) {
                              onSelectProduct(flashDealProduct);
                            } else {
                              scrollToRef(catalogSectionRef);
                            }
                          }}
                          className="px-4 sm:px-5 py-1.5 sm:py-2 rounded-xl bg-gradient-to-r from-[#FBBF24] to-[#F59E0B] hover:from-[#FCD34D] hover:to-[#F59E0B] text-slate-950 font-extrabold text-xs shadow-[0_6px_16px_-3px_rgba(245,158,11,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer"
                        >
                          Profiter de l'offre
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Compte à rebours 4 blocs parfaitement centré sur mobile et droite sur PC */}
                  <div className="grid grid-cols-4 gap-2 sm:gap-3 w-full max-w-[270px] sm:max-w-none sm:w-auto shrink-0">
                    {[
                      { value: pad2(countdown.days), label: 'JOURS' },
                      { value: pad2(countdown.hours), label: 'HRS' },
                      { value: pad2(countdown.mins), label: 'MINS' },
                      { value: pad2(countdown.secs), label: 'SECS' },
                    ].map((unit) => (
                      <div
                        key={unit.label}
                        className="h-14 sm:w-16 sm:h-[74px] rounded-xl border border-white/20 flex flex-col items-center justify-center shadow-inner"
                        style={{ backgroundColor: 'rgba(255, 255, 255, 0.14)' }}
                      >
                        <span className="text-base sm:text-2xl font-black tracking-tight leading-none">{unit.value}</span>
                        <span className="text-[8.5px] sm:text-[10px] font-bold tracking-widest text-blue-100 mt-1">{unit.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ------------------------------------------------------------- */}
            {/* 6. CATÉGORIES POPULAIRES                                      */}
            {/* ------------------------------------------------------------- */}
            {!isFilteredMode && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                    Catégories Populaires
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsCategoriesDrawerOpen(true)}
                    className="text-xs sm:text-sm font-bold text-[#1D4ED8] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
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
                          setTimeout(() => scrollToRef(catalogSectionRef), 90);
                        }}
                        className="group flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-[#F8FAFC] dark:bg-[#141e34] hover:bg-[#FFFFFF] dark:hover:bg-[#1b2945] border border-slate-200/75 dark:border-slate-700/60 shadow-2xs hover:shadow-md hover:-translate-y-0.5 transition-all text-left cursor-pointer min-w-0"
                      >
                        <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-xl bg-[#FFFFFF] dark:bg-[#1c2842] shadow-2xs flex items-center justify-center p-1.5 shrink-0">
                          <CategoryStudioArt id={cat.id} className="w-9 h-9 sm:w-11 sm:h-11 group-hover:scale-105 transition-transform" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-[#1D4ED8] transition-colors truncate">
                            {cat.label}
                          </div>
                          <div className="text-[10.5px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {count > 0 ? `${count} article${count > 1 ? 's' : ''}` : 'Découvrir'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ------------------------------------------------------------- */}
            {/* 7. PRODUITS EN VEDETTE (2 colonnes horizontales exactes)      */}
            {/* ------------------------------------------------------------- */}
            {!isFilteredMode && featuredProducts.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                    Produits en Vedette
                  </h2>
                  <button
                    type="button"
                    onClick={() => scrollToRef(catalogSectionRef)}
                    className="text-xs sm:text-sm font-bold text-[#1D4ED8] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Voir tout</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                  {featuredProducts.slice(0, 2).map((item, index) => {
                    const imgUrl = getProductImage(item);
                    const isInCart = cartItemIds.includes(item.id);
                    const isFav = wishlistIds.includes(item.id);
                    const badgeLabel = item.isBoosted ? 'VEDETTE' : index === 0 ? '-25%' : '-20%';
                    const oldPrice = formatFakeOldPrice(item.price);

                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectProduct(item)}
                        className="group bg-[#FFFFFF] dark:bg-[#11192c] rounded-2xl border border-slate-200/80 dark:border-slate-700/60 shadow-[0_6px_22px_-8px_rgba(15,23,42,0.09)] hover:shadow-[0_14px_30px_-10px_rgba(15,23,42,0.16)] hover:-translate-y-0.5 transition-all p-2.5 sm:p-4 flex items-stretch gap-3 sm:gap-4 cursor-pointer"
                      >
                        <div className="relative w-24 sm:w-40 md:w-44 h-28 sm:h-36 rounded-xl bg-[#F8FAFC] dark:bg-[#16213b] p-2 flex items-center justify-center shrink-0 overflow-hidden">
                          <span className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 z-10 px-1.5 sm:px-2 py-0.5 rounded-md bg-[#E11D48] text-white text-[9.5px] sm:text-[10px] font-black tracking-wide shadow-xs">
                            {badgeLabel}
                          </span>
                          {imgUrl ? (
                            <img
                              src={imgUrl}
                              alt={item.title}
                              loading="eager"
                              className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <Package className="w-9 h-9 text-slate-300" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                          <div>
                            <div className="flex items-start justify-between gap-1.5">
                              <h3 className="text-xs sm:text-base font-extrabold text-slate-900 dark:text-white line-clamp-2 leading-snug group-hover:text-[#1D4ED8] dark:group-hover:text-blue-400 transition-colors">
                                {item.title}
                              </h3>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleWishlist(item.id);
                                }}
                                className="p-1 sm:p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition cursor-pointer shrink-0"
                                title={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                              >
                                <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
                              </button>
                            </div>

                            <div className="flex items-center gap-1 mt-1 flex-wrap">
                              <div className="flex items-center gap-0.5 text-amber-400">
                                {[0, 1, 2, 3, 4].map((s) => (
                                  <Star key={s} className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-amber-400 text-amber-400" />
                                ))}
                              </div>
                              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-400 truncate">
                                ({Math.max(12, item.views || 0)}) • {item.sellerName || item.seller_name || 'Boutique'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-end justify-between gap-2 pt-1.5">
                            <div className="min-w-0">
                              <div className="flex items-baseline gap-1.5 flex-wrap">
                                <span className="text-sm sm:text-lg font-black text-slate-900 dark:text-white">
                                  {item.price}
                                </span>
                                {oldPrice && (
                                  <span className="text-[10px] sm:text-xs text-slate-400 line-through font-semibold">
                                    {oldPrice}
                                  </span>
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
                                className="hidden sm:inline-flex px-3 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold shadow-xs transition cursor-pointer"
                              >
                                Commander
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleCartItem(item.id, item.title);
                                }}
                                className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                                  isInCart
                                    ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white shadow-sm'
                                    : 'bg-[#FFFFFF] dark:bg-[#1c2842] border-slate-200 dark:border-slate-600 text-[#1D4ED8] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50'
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

            {/* ------------------------------------------------------------- */}
            {/* 8. CARTES PUBLICITAIRES ÉDITORIALES (Ambre + Bleu Ciel)       */}
            {/* ------------------------------------------------------------- */}
            {!isFilteredMode && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                    Recommandé par nos Boutiques
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsShopsDrawerOpen(true)}
                    className="text-xs sm:text-sm font-bold text-[#1D4ED8] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Voir les boutiques</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                  {/* Bannière Ambre Doré */}
                  <div className="relative rounded-2xl overflow-hidden min-h-[165px] sm:min-h-[195px] flex items-center bg-gradient-to-r from-[#FCD34D] via-[#FBBF24] to-[#F59E0B] shadow-[0_12px_28px_-10px_rgba(245,158,11,0.45)] group">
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
                      <h3 className="text-base sm:text-2xl font-black text-slate-950 leading-tight">
                        Collection Campus
                      </h3>
                      <p className="text-[11px] sm:text-sm font-semibold text-slate-900/85 leading-snug">
                        Jusqu'à -50% sur les fournitures &amp; accessoires
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCategory('fournitures');
                            setTimeout(() => scrollToRef(catalogSectionRef), 90);
                          }}
                          className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 shadow-md transition cursor-pointer"
                        >
                          <span>Découvrir</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Bannière Bleu Ciel */}
                  <div className="relative rounded-2xl overflow-hidden min-h-[165px] sm:min-h-[195px] flex items-center justify-between bg-gradient-to-r from-[#CBE4FF] via-[#B4D8FE] to-[#93C5FD] shadow-[0_12px_28px_-10px_rgba(59,130,246,0.35)] group">
                    <div className="relative z-10 p-4 sm:p-6 max-w-[58%] space-y-1.5 sm:space-y-2">
                      <h3 className="text-base sm:text-2xl font-black text-slate-950 leading-tight">
                        Essentiels Études &amp; Bureau
                      </h3>
                      <p className="text-[11px] sm:text-sm font-semibold text-slate-800/85 leading-snug">
                        Jusqu'à -40% sur le matériel high-tech &amp; cours
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCategory('electronique');
                            setTimeout(() => scrollToRef(catalogSectionRef), 90);
                          }}
                          className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 shadow-md transition cursor-pointer"
                        >
                          <span>Explorer</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="w-[44%] sm:w-[48%] h-[150px] sm:h-[185px] pr-2 sm:pr-3 flex items-end justify-end shrink-0 group-hover:scale-105 transition-transform duration-500">
                      <BlueEssentialsStudioScene />
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ------------------------------------------------------------- */}
            {/* 9. MEILLEURES VENTES & CATALOGUE COMPLET                      */}
            {/* ------------------------------------------------------------- */}
            <section ref={catalogSectionRef} className="space-y-3.5 scroll-mt-44">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                    {isWishlistViewOpen
                      ? `Mes Favoris (${filteredProducts.length})`
                      : selectedSellerFilter
                        ? `Boutique : ${selectedSellerFilter.name}`
                        : activeCategory !== 'all'
                          ? MARKET_CATEGORIES.find((c) => c.id === activeCategory)?.label || 'Catalogue'
                          : searchQuery.trim()
                            ? `Résultats pour « ${searchQuery.trim()} »`
                            : 'Meilleures Ventes'}
                  </h2>
                  {isFilteredMode && (
                    <button
                      type="button"
                      onClick={resetToHome}
                      className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 text-[11px] font-bold hover:bg-blue-100 transition flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>Tout afficher</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-slate-400">
                    {filteredProducts.length} produit{filteredProducts.length > 1 ? 's' : ''}
                  </span>
                  {!isFilteredMode && (
                    <button
                      type="button"
                      onClick={onRefresh}
                      className="text-xs sm:text-sm font-bold text-[#1D4ED8] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>Actualiser</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {isLoadingProducts && productsList.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3">
                  <RefreshCw className="w-8 h-8 animate-spin text-[#1D4ED8]" />
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    Chargement des produits de la Marketplace...
                  </p>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="bg-[#F8FAFC] dark:bg-[#141e34] rounded-2xl border border-slate-200/80 dark:border-slate-700/60 py-14 px-4 text-center space-y-2.5">
                  <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center mx-auto">
                    {isWishlistViewOpen ? <Heart className="w-7 h-7" /> : <Package className="w-7 h-7" />}
                  </div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {isWishlistViewOpen ? 'Aucun produit dans vos favoris' : 'Aucun produit trouvé'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                    {isWishlistViewOpen
                      ? 'Cliquez sur le cœur d’un article pour le retrouver facilement ici.'
                      : 'Essayez une autre catégorie ou réinitialisez vos filtres.'}
                  </p>
                  {isFilteredMode && (
                    <button
                      type="button"
                      onClick={resetToHome}
                      className="mt-2 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold cursor-pointer transition"
                    >
                      Voir tous les produits
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                  {filteredProducts.map((item, idx) => {
                    const imgUrl = getProductImage(item);
                    const isInCart = cartItemIds.includes(item.id);
                    const isFav = wishlistIds.includes(item.id);
                    const oldPrice = formatFakeOldPrice(item.price);
                    const badgeTags = ['-22%', '-18%', '-24%', '-20%', 'TOP'];
                    const badgeText = item.isBoosted ? 'VEDETTE' : badgeTags[idx % badgeTags.length];
                    const sellerName = item.sellerName || item.seller_name || 'Boutique StudyCloud';
                    const sellerId = String(item.sellerId || item.seller_id || sellerName);

                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectProduct(item)}
                        className="group bg-[#FFFFFF] dark:bg-[#11192c] rounded-2xl border border-slate-200/80 dark:border-slate-700/60 shadow-[0_4px_16px_-6px_rgba(15,23,42,0.08)] hover:shadow-[0_14px_30px_-10px_rgba(15,23,42,0.16)] hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between overflow-hidden cursor-pointer"
                      >
                        <div>
                          <div className="relative h-32 sm:h-44 bg-[#F8FAFC] dark:bg-[#16213b] p-2.5 sm:p-3 flex items-center justify-center overflow-hidden">
                            <span className="absolute top-2 left-2 z-10 px-1.5 sm:px-2 py-0.5 rounded-md bg-[#E11D48] text-white text-[9.5px] sm:text-[10px] font-black shadow-xs">
                              {badgeText}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWishlist(item.id);
                              }}
                              className="absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-[#FFFFFF] dark:bg-[#1c2842] shadow-sm flex items-center justify-center text-slate-400 hover:text-rose-500 transition cursor-pointer"
                              title={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                            >
                              <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
                            </button>

                            {imgUrl ? (
                              <img
                                src={imgUrl}
                                alt={item.title}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <Package className="w-9 h-9 text-slate-300" />
                            )}
                          </div>

                          <div className="p-2.5 sm:p-3 space-y-1">
                            <h3
                              className="text-xs sm:text-[13.5px] font-extrabold text-slate-900 dark:text-white line-clamp-2 leading-snug min-h-[32px] sm:min-h-[36px] group-hover:text-[#1D4ED8] dark:group-hover:text-blue-400 transition-colors"
                              title={item.title}
                            >
                              {item.title}
                            </h3>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSellerFilter({ id: sellerId, name: sellerName });
                                setIsWishlistViewOpen(false);
                              }}
                              className="text-[10px] sm:text-[10.5px] font-semibold text-slate-400 hover:text-[#1D4ED8] dark:hover:text-blue-400 truncate block max-w-full text-left cursor-pointer"
                              title={`Voir la boutique ${sellerName}`}
                            >
                              {sellerName}
                            </button>

                            <div className="flex items-center gap-1">
                              <div className="flex items-center gap-0.5">
                                {[0, 1, 2, 3, 4].map((s) => (
                                  <Star key={s} className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-amber-400 text-amber-400" />
                                ))}
                              </div>
                              <span className="text-[9.5px] sm:text-[10px] font-semibold text-slate-400">
                                ({Math.max(8, item.views || 0)})
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="p-2.5 sm:p-3 pt-0 space-y-2">
                          <div className="flex items-baseline gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-[15px] font-black text-slate-900 dark:text-white">
                              {item.price}
                            </span>
                            {oldPrice && (
                              <span className="text-[9.5px] sm:text-[11px] text-slate-400 line-through font-medium">
                                {oldPrice}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOrderProduct(item);
                              }}
                              className="flex-1 py-1.5 sm:py-2 px-1.5 sm:px-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-[10.5px] sm:text-xs shadow-xs transition cursor-pointer truncate"
                            >
                              Commander
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleCartItem(item.id, item.title);
                              }}
                              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center transition cursor-pointer shrink-0 ${
                                isInCart
                                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                                  : 'bg-[#FFFFFF] dark:bg-[#1c2842] border-slate-200 dark:border-slate-600 text-[#1D4ED8] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50'
                              }`}
                              title={isInCart ? 'Retirer du panier' : 'Ajouter au panier'}
                            >
                              {isInCart ? <Check className="w-3.5 h-3.5 stroke-[2.6]" /> : <ShoppingCart className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div ref={infiniteProductsSentinelRef} className="w-full py-2 flex items-center justify-center">
                {isLoadingMoreProducts && (
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 text-xs font-bold bg-[#FFFFFF] dark:bg-[#141e34] px-4 py-2 rounded-xl shadow-xs border border-slate-200 dark:border-slate-700">
                    <RefreshCw className="w-4 h-4 animate-spin text-[#1D4ED8]" />
                    <span>Chargement d'autres produits...</span>
                  </div>
                )}
              </div>
            </section>

            {/* ------------------------------------------------------------- */}
            {/* 10. AVIS ACHETEUR VÉRIFIÉ                                     */}
            {/* ------------------------------------------------------------- */}
            <section className="bg-[#F8FAFC] dark:bg-[#131d33] rounded-2xl border border-slate-200/75 dark:border-slate-800 p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
                <div className="flex items-center gap-3 shrink-0">
                  <div
                    className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br ${currentTestimonial.avatarBg} text-white font-black text-xs sm:text-sm flex items-center justify-center shadow-md`}
                  >
                    {currentTestimonial.initials}
                  </div>
                  <div>
                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                      {currentTestimonial.name}
                    </div>
                    <div className="text-[10.5px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {currentTestimonial.role}
                    </div>
                  </div>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 italic leading-relaxed flex-1">
                  {currentTestimonial.quote}
                </p>
              </div>
              <div className="flex items-center justify-center gap-1.5 mt-3.5">
                {TESTIMONIALS.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setTestimonialIdx(i)}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      testimonialIdx === i ? 'w-5 bg-[#1D4ED8]' : 'w-1.5 bg-slate-300 dark:bg-slate-600 hover:bg-slate-400'
                    }`}
                    aria-label={`Avis ${i + 1}`}
                  />
                ))}
              </div>
            </section>

            {/* ------------------------------------------------------------- */}
            {/* 11. BANDEAU NEWSLETTER                                        */}
            {/* ------------------------------------------------------------- */}
            <section className="rounded-2xl bg-[#EEF4FF] dark:bg-blue-950/35 border border-blue-200/70 dark:border-blue-500/20 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FFFFFF] dark:bg-blue-900/60 text-[#1D4ED8] dark:text-blue-300 shadow-xs flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                    Recevez nos offres exclusives &amp; nouveautés
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">
                    Inscrivez-vous aux alertes StudyMarket pour ne manquer aucune promotion étudiante.
                  </p>
                </div>
              </div>

              {newsletterSubscribed ? (
                <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold shrink-0">
                  <Check className="w-4 h-4 stroke-[2.6]" />
                  <span>Abonné aux offres StudyMarket !</span>
                </div>
              ) : (
                <form onSubmit={handleSubscribeNewsletter} className="flex items-center gap-2 w-full md:w-auto">
                  <input
                    type="email"
                    required
                    value={newsletterEmail}
                    onChange={(e) => setNewsletterEmail(e.target.value)}
                    placeholder="Entrez votre adresse email"
                    className="flex-1 md:w-60 px-3.5 py-2.5 rounded-xl bg-[#FFFFFF] dark:bg-[#11192c] border border-blue-200/80 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-[#1D4ED8]/30 min-w-0"
                  />
                  <button
                    type="submit"
                    className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-xs shadow-sm transition cursor-pointer shrink-0"
                  >
                    S'abonner
                  </button>
                </form>
              )}
            </section>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* TIROIR LATÉRAL : TOUTES LES CATÉGORIES                              */}
      {/* =================================================================== */}
      {isCategoriesDrawerOpen && (
        <div
          className="fixed inset-0 z-[100001] bg-slate-950/45 backdrop-blur-xs flex justify-start animate-fadeIn"
          onClick={() => setIsCategoriesDrawerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-80 max-w-[88vw] h-full bg-[#FFFFFF] dark:bg-[#11192c] shadow-2xl border-r border-slate-200 dark:border-slate-800 flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 font-black text-sm text-slate-900 dark:text-white">
                <LayoutGrid className="w-4 h-4 text-[#1D4ED8]" />
                <span>Toutes les catégories</span>
              </div>
              <button
                type="button"
                onClick={() => setIsCategoriesDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 space-y-1.5 overflow-y-auto flex-1">
              <button
                type="button"
                onClick={() => {
                  setIsCartViewOpen(false);
                  setActiveCategory('all');
                  setSelectedSellerFilter(null);
                  setIsWishlistViewOpen(false);
                  setIsCategoriesDrawerOpen(false);
                }}
                className={`w-full p-3 rounded-xl flex items-center justify-between text-xs font-bold transition cursor-pointer ${
                  activeCategory === 'all'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4" />
                  <span>Tous les produits</span>
                </span>
                <span className="text-[11px] font-black">{productsList.length}</span>
              </button>

              {MARKET_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setIsCartViewOpen(false);
                    setActiveCategory(cat.id);
                    setSelectedSellerFilter(null);
                    setIsWishlistViewOpen(false);
                    setIsCategoriesDrawerOpen(false);
                    setTimeout(() => scrollToRef(catalogSectionRef), 100);
                  }}
                  className={`w-full p-2.5 rounded-xl flex items-center justify-between text-xs font-bold transition cursor-pointer ${
                    activeCategory === cat.id
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#F8FAFC] dark:bg-[#1c2842] flex items-center justify-center p-1">
                      <CategoryStudioArt id={cat.id} className="w-7 h-7" />
                    </div>
                    <span>{cat.label}</span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-400">{categoryCounts[cat.id] || 0}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TIROIR LATÉRAL : BOUTIQUES VÉRIFIÉES STUDYCLOUD                     */}
      {/* =================================================================== */}
      {isShopsDrawerOpen && (
        <div
          className="fixed inset-0 z-[100001] bg-slate-950/45 backdrop-blur-xs flex justify-end animate-fadeIn"
          onClick={() => setIsShopsDrawerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-80 sm:w-96 max-w-[90vw] h-full bg-[#FFFFFF] dark:bg-[#11192c] shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 font-black text-sm text-slate-900 dark:text-white">
                <Store className="w-4 h-4 text-[#1D4ED8]" />
                <span>Boutiques vérifiées ({shopsList.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setIsShopsDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 space-y-2.5 overflow-y-auto flex-1">
              {shopsList.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-10">Aucune boutique active pour le moment.</p>
              ) : (
                shopsList.map((shop) => (
                  <button
                    key={shop.id}
                    type="button"
                    onClick={() => {
                      setIsCartViewOpen(false);
                      setSelectedSellerFilter({ id: shop.id, name: shop.name });
                      setActiveCategory('all');
                      setIsWishlistViewOpen(false);
                      setIsShopsDrawerOpen(false);
                      setTimeout(() => scrollToRef(catalogSectionRef), 100);
                    }}
                    className="w-full p-3 rounded-2xl bg-[#F8FAFC] dark:bg-[#16213b] hover:bg-blue-50/70 dark:hover:bg-blue-950/40 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-3 text-left transition cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white font-black text-xs flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
                        {shop.avatar ? (
                          <img src={shop.avatar} alt={shop.name} className="w-full h-full object-cover" />
                        ) : (
                          shop.name.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-[#1D4ED8] truncate flex items-center gap-1.5">
                          <span className="truncate">{shop.name}</span>
                          {shop.isFollowed && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-500/20 text-[#1D4ED8] dark:text-blue-300 text-[9px] font-black shrink-0">
                              Abonné
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate mt-0.5">
                          <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                          <span className="truncate">
                            {[shop.school, shop.country].filter(Boolean).join(' • ') || 'StudyCloud'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-xs font-extrabold text-[#1D4ED8] dark:text-blue-400 shrink-0">
                      <span>{shop.count}</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
