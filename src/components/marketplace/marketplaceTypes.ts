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
  _quality_score?: number;
  _shop_quality_score?: number;
  _ad_is_sponsored?: boolean;
  _ad_campaign_id?: string;
  _ad_badge?: string;
  _ad_format?: string;
  _ad_priority_rank?: number;
}

export interface MarketplaceOrderItem {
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

export interface ShopVideoRecord {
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
}

export type MarketSection =
  | 'accueil'
  | 'categories'
  | 'offres'
  | 'favoris'
  | 'boutiques'
  | 'panier'
  | 'commandes'
  | 'recherche';
export type OrderStatusFilter = 'all' | 'pending' | 'preparing' | 'shipped' | 'delivered' | 'issues' | 'cancelled';
export type MarketCategoryId = string;
export type CategoryViewMode = 'split' | 'expanded_categories' | 'category_feed';
export type ShopViewMode = 'split' | 'expanded_shops' | 'favorite_shops';
export type ShopSpecialtyId = string;
export type SortMode = 'recommended' | 'price_asc' | 'price_desc' | 'popular' | 'rating_desc' | 'recent';
export type OfferTab = 'all' | 'wholesale' | 'boosted' | 'budget' | 'recent';
export type SaleModeFilter = 'all' | 'wholesale' | 'retail';

export interface ShopSpecialtyConfig {
  id: string;
  label: string;
  shortLabel: string;
  keywords: string[];
}

export interface MarketCategoryConfig {
  id: Exclude<MarketCategoryId, 'all'>;
  slug: string;
  label: string;
  shortLabel: string;
  subtitle: string;
  keywords: string[];
  logoUrl?: string;
  subcategories?: string[];
  featuredHome?: boolean;
  displayOrder?: number;
  productCount?: number;
  subcategoryCounts?: Record<string, number>;
  activeSubcategoriesCount?: number;
}

export const SHOP_SPECIALTIES: ShopSpecialtyConfig[] = [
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

export const CATEGORY_FALLBACK_GRADIENTS = [
  'from-orange-500 to-amber-600',
  'from-rose-500 to-pink-600',
  'from-indigo-500 to-violet-600',
  'from-emerald-500 to-teal-600',
  'from-sky-500 to-blue-600',
  'from-amber-500 to-red-500',
  'from-fuchsia-500 to-purple-600',
  'from-cyan-500 to-sky-600',
  'from-lime-600 to-emerald-600',
  'from-stone-700 to-stone-900',
  'from-red-500 to-orange-600',
  'from-teal-500 to-cyan-600',
];

export const getCategoryMonogram = (label: string): string => {
  const words = String(label || '')
    .replace(/&/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
  return String(label || 'SM').trim().slice(0, 2).toUpperCase();
};

export const getCategoryFallbackGradient = (seed: string): string => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_FALLBACK_GRADIENTS[hash % CATEGORY_FALLBACK_GRADIENTS.length];
};

export const parseNumericPrice = (priceStr?: string): number | null => {
  if (!priceStr) return null;
  const cleaned = priceStr.replace(/\s+/g, '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) || num <= 0 ? null : num;
};

// Règle promo réelle : prix barré + badge -XX% UNIQUEMENT si compare_at_price > prix actuel (baisse après publication)
export const getRealProductPromo = (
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
