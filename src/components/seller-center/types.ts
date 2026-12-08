import type {
  SaleMode,
  DkdUnitPricingParam,
  DkdWholesaleParam,
} from './dkdMarketCatalog';

export type { SaleMode, DkdUnitPricingParam, DkdWholesaleParam };

/**
 * DKD Seller Center — Types centralisés (16 menus + 25 outils avancés)
 */

export const SELLER_BRAND_NAME = 'DKD-Market';
export const SELLER_CENTER_TITLE = 'DKD Seller Center';

export interface ShopSpecialtyOption {
  id: string;
  label: string;
  shortLabel: string;
  description?: string;
}

/**
 * Catalogue complet des 40 spécialités officielles (synchronisé avec la table D1 shop_specialties)
 */
export const SHOP_SPECIALTIES_CATALOG: ShopSpecialtyOption[] = [
  { id: 'electrique', label: 'Vente de produits électriques & Tech', shortLabel: 'Produits électriques' },
  { id: 'fournitures', label: 'Fournitures scolaires & Bureau', shortLabel: 'Fournitures scolaires' },
  { id: 'livres', label: 'Librairie, Cours & Documents PDF', shortLabel: 'Livres & PDF' },
  { id: 'informatique', label: 'Informatique, PC & Accessoires', shortLabel: 'Informatique & PC' },
  { id: 'telephones', label: 'Téléphones, Smartphones & Accessoires', shortLabel: 'Téléphones & Mobile' },
  { id: 'audio_photo', label: 'Audio, Photo & Vidéo', shortLabel: 'Audio & Photo' },
  { id: 'cosmetiques', label: 'Vente de produits cosmétiques & Beauté', shortLabel: 'Cosmétiques & Beauté' },
  { id: 'parfumerie', label: 'Parfumerie & Senteurs', shortLabel: 'Parfumerie' },
  { id: 'coiffure', label: 'Coiffure, Perruques & Soins Capillaires', shortLabel: 'Coiffure & Perruques' },
  { id: 'mode', label: 'Mode, Vêtements & Prêt-à-Porter', shortLabel: 'Mode & Vêtements' },
  { id: 'mode_femme', label: 'Mode Femme & Robes', shortLabel: 'Mode Femme' },
  { id: 'mode_homme', label: 'Mode Homme & Costumes', shortLabel: 'Mode Homme' },
  { id: 'chaussures', label: 'Chaussures, Baskets & Sneakers', shortLabel: 'Chaussures & Baskets' },
  { id: 'bagages', label: 'Sacs, Bagages & Maroquinerie', shortLabel: 'Sacs & Bagages' },
  { id: 'bijoux', label: 'Bijoux, Montres & Accessoires Mode', shortLabel: 'Bijoux & Montres' },
  { id: 'optique', label: 'Optique & Lunetterie', shortLabel: 'Optique & Lunettes' },
  { id: 'mode_africaine', label: 'Mode Africaine, Wax & Artisanat', shortLabel: 'Wax & Artisanat' },
  { id: 'maison', label: 'Maison, Décoration & Rangement', shortLabel: 'Maison & Déco' },
  { id: 'electromenager', label: 'Électroménager & Climatisation', shortLabel: 'Électroménager' },
  { id: 'meubles', label: 'Meubles, Literie & Mobilier Bureau', shortLabel: 'Meubles & Literie' },
  { id: 'cuisine', label: 'Cuisine, Vaisselle & Arts de la Table', shortLabel: 'Cuisine & Vaisselle' },
  { id: 'alimentation', label: 'Alimentation, Épicerie & Produits Locaux', shortLabel: 'Alimentation & Épicerie' },
  { id: 'restauration', label: 'Restauration, Fast-Food & Traiteur', shortLabel: 'Restauration & Traiteur' },
  { id: 'patisserie', label: 'Pâtisserie, Boulangerie & Boissons', shortLabel: 'Pâtisserie & Boissons' },
  { id: 'sante', label: 'Santé, Parapharmacie & Bien-être', shortLabel: 'Santé & Bien-être' },
  { id: 'sport', label: 'Sport, Fitness & Musculation', shortLabel: 'Sport & Fitness' },
  { id: 'gaming', label: 'Jeux Vidéo, Consoles & Gaming', shortLabel: 'Gaming & Consoles' },
  { id: 'digital', label: 'Produits Digitaux, Logiciels & Templates', shortLabel: 'Produits Digitaux' },
  { id: 'formations', label: 'Formations, Cours & Coaching', shortLabel: 'Formations & Cours' },
  { id: 'services', label: 'Services, Impression, Reliure & Design', shortLabel: 'Services & Impression' },
  { id: 'depannage_tech', label: 'Dépannage Informatique, Mobile & Réseaux', shortLabel: 'Dépannage Tech' },
  { id: 'bebe_enfants', label: 'Bébé, Enfants & Jouets', shortLabel: 'Bébé & Enfants' },
  { id: 'auto_moto', label: 'Auto, Moto & Accessoires Véhicules', shortLabel: 'Auto & Moto' },
  { id: 'quincaillerie_btp', label: 'Quincaillerie, Outillage & Matériaux BTP', shortLabel: 'Quincaillerie & BTP' },
  { id: 'agriculture', label: 'Agriculture, Élevage & Agroalimentaire', shortLabel: 'Agriculture & Agro' },
  { id: 'evenementiel', label: 'Événementiel, Photo, Sonorisation & Déco', shortLabel: 'Événementiel' },
  { id: 'immobilier', label: 'Immobilier, Résidences & Colocation', shortLabel: 'Immobilier & Logement' },
  { id: 'livraison', label: 'Livraison, Coursier & Logistique', shortLabel: 'Livraison & Logistique' },
  { id: 'grossiste', label: 'Grossiste, Destockage & Import-Export', shortLabel: 'Grossiste & Import' },
  { id: 'animaux', label: 'Animaux & Animalerie', shortLabel: 'Animaux & Animalerie' },
];

export interface SellerPermissionOption {
  id: string;
  label: string;
  group: string;
  desc: string;
}

export const SELLER_PERMISSION_CATALOG: SellerPermissionOption[] = [
  { id: 'overview', label: "Vue d'ensemble (Tableau de bord)", group: 'Pilotage', desc: 'Indicateurs clés et résumé de la boutique' },
  { id: 'orders', label: 'Commandes', group: 'Pilotage', desc: 'Voir, confirmer, préparer et suivre les commandes' },
  { id: 'products', label: 'Mes produits', group: 'Catalogue', desc: 'Publier, modifier, dupliquer, catégoriser ou archiver les produits' },
  { id: 'inventory', label: 'Inventaire & stocks', group: 'Catalogue', desc: 'Gérer les stocks, variantes, mouvements et import/export Excel' },
  { id: 'statistics', label: 'Statistiques', group: 'Croissance', desc: 'Consulter les performances réelles, prix marché, marge et géographie' },
  { id: 'ads', label: 'Publicités & marketing', group: 'Croissance', desc: 'Créer et piloter les campagnes sponsorisées StudyMarket et la Carte Pub Visa' },
  { id: 'promotions', label: 'Promotions & coupons', group: 'Croissance', desc: 'Créer des codes promo boutique et relancer les paniers abandonnés' },
  { id: 'messages_crm', label: 'Messages & clients', group: 'Relation client', desc: 'Répondre aux clients ClipChat et gérer le CRM' },
  { id: 'reviews', label: 'Avis & évaluations', group: 'Relation client', desc: 'Consulter et répondre aux avis clients' },
  { id: 'loyalty', label: 'Communauté & annonces', group: 'Relation client', desc: 'Publier des annonces boutique, voir les abonnés et favoris' },
  { id: 'videos_lives', label: 'Vidéos produits', group: 'Contenu', desc: 'Publier des vidéos produits courtes (≤ 60s) sur votre vitrine' },
  { id: 'finances', label: 'Finances & portefeuille', group: 'Opérations', desc: 'Comptabilité boutique, chiffre d’affaires, dépenses & bilans' },
  { id: 'shipping_returns', label: 'Livraisons & retours', group: 'Opérations', desc: 'Expéditions, numéros de suivi, retours et litiges' },
  { id: 'invoices_docs', label: 'Factures & documents', group: 'Administration', desc: 'Télécharger factures, rapports, QR et catalogue PDF' },
  { id: 'settings', label: 'Paramètres boutique (infos & visuels)', group: 'Administration', desc: 'Modifier les infos et visuels (hors gestion équipe/suppression)' },
];

export interface CollabWorkspaceItem {
  member_id?: string;
  shop_id: string;
  shop_name: string;
  shop_avatar_url?: string;
  shop_category?: string;
  is_verified?: number;
  verification_status?: string;
  is_blocked?: number;
  role?: string;
  permissions?: string[];
  status?: string;
  joined_at?: string;
}

export interface SellerTeamMemberItem {
  id: string;
  seller_id?: string;
  employee_user_id?: string;
  name: string;
  phone?: string;
  email: string;
  avatar_url?: string;
  role: string;
  permissions: string[];
  invite_code?: string;
  invite_code_claimed?: number;
  invite_code_claimed_at?: string;
  joined_at?: string;
  status: string;
  is_online?: boolean;
  last_login_at?: string;
  last_seen_at?: string;
  last_logout_at?: string;
  blocked_at?: string;
  blocked_reason?: string;
  created_at?: string;
  sessions_count?: number;
}

export interface SellerAdminMessage {
  id: string;
  seller_id: string;
  title: string;
  message: string;
  justification?: string;
  category: string;
  delivery_channel: string;
  email_sent: number;
  is_read: number;
  created_at: string;
}

export interface ShopVerificationRequestItem {
  id: string;
  seller_id: string;
  shop_name: string;
  request_note: string;
  status: 'pending' | 'approved' | 'rejected';
  justification: string;
  admin_message: string;
  delivery_channel: string;
  created_at: string;
  reviewed_at: string;
}

export type SellerMenuId =
  | 'overview'
  | 'orders'
  | 'products'
  | 'inventory'
  | 'statistics'
  | 'ads'
  | 'promotions'
  | 'messages_crm'
  | 'reviews'
  | 'finances'
  | 'shipping_returns'
  | 'loyalty'
  | 'videos_lives'
  | 'invoices_docs'
  | 'settings';

export type SellerPeriodId =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | '3m'
  | '6m'
  | 'year'
  | 'custom';

export interface ProductVariant {
  id: string;
  label: string;
  color?: string;
  size?: string;
  capacity?: string;
  material?: string;
  model?: string;
  price: number;
  promo_price?: number;
  stock: number;
  sku: string;
  weight_kg?: number;
  dimensions?: string;
  image_url?: string;
}

export interface TieredPriceRule {
  min_qty: number;
  unit_price: number;
}

export interface CustomSpecItem {
  key: string;
  value: string;
  unit?: string;
}

export interface MarketplaceOfficialCategory {
  id: string;
  slug: string;
  name: string;
  short_label?: string;
  description?: string;
  icon?: string;
  logo_url?: string;
  subcategories: string[];
  smart_profile?: string;
  display_order?: number;
  featured_home?: number;
  is_active?: number;
}

export interface SellerShopCategory {
  id: string;
  seller_id?: string;
  name: string;
  description?: string;
  display_order?: number;
  product_count?: number;
  created_at?: string;
}

export interface ProductRealAnalytics {
  impressions_count?: number;
  ctr?: number;
  unique_visitors: number;
  clicks_count: number;
  cart_adds: number;
  favorites_count: number;
  shares_count: number;
  messages_count: number;
  avg_rating: number;
  reviews_count: number;
  mobile_count: number;
  desktop_count: number;
  mobile_pct: number;
  desktop_pct: number;
  hourly_views: { h: string; vues: number }[];
}

export interface SellerProduct {
  id: string;
  seller_id?: string;
  title: string;
  description: string;
  price: string;
  price_num: number;
  compare_at_price?: number;
  original_price?: number;
  was_published?: number;
  discount_pct?: number;
  currency: string;
  category: string;
  subcategory?: string;
  categories?: string[];
  shop_category_id?: string;
  shop_category_name?: string;
  images: string[];
  imageUrl?: string;
  sku: string;
  barcode?: string;
  brand?: string;
  manufacturer?: string;
  origin_country?: string;
  condition_state?: 'neuf' | 'occasion' | 'reconditionne';
  warranty?: string;
  prep_delay?: string;
  origin_type?: 'local' | 'importe';
  promo_price?: number;
  promo_start?: string;
  promo_end?: string;
  wholesale_price?: number;
  min_order_qty?: number;
  cost_price?: number;
  extra_fees?: number;
  commission_rate?: number;
  stock_qty: number;
  stock_reserved: number;
  stock_in_transit: number;
  stock_defective: number;
  stock_returned: number;
  low_stock_threshold: number;
  tags: string[];
  keywords?: string;
  target_audience?: string;
  available_countries?: string;
  visibility: 'public' | 'private';
  status:
    | 'published'
    | 'pending_review'
    | 'draft'
    | 'refused'
    | 'suspended'
    | 'scheduled'
    | 'archived'
    | 'hidden';
  scheduled_publish_at?: string;
  seo_title?: string;
  seo_description?: string;
  custom_slug?: string;
  dimensions: Record<string, any>;
  package_dimensions: Record<string, any>;
  custom_specs: CustomSpecItem[];
  variants: ProductVariant[];
  tiered_pricing: TieredPriceRule[];
  sale_mode?: SaleMode;
  unit?: string;
  units?: string[];
  unit_pricing?: DkdUnitPricingParam[];
  wholesale_params?: DkdWholesaleParam[];
  product_label?: string;
  diff_prices?: boolean;
  video_url?: string;
  quality_score: number;
  quality_tips?: string[];
  impressions_count?: number;
  ctr?: number;
  views: number;
  sales: number;
  favorites_count: number;
  clicks_count: number;
  shares_count: number;
  avg_rating?: number;
  reviews_count?: number;
  analytics?: ProductRealAnalytics;
  is_boosted?: number | boolean;
  boost_formula?: string;
  boost_end_date?: string;
  store_id?: string;
  lifecycle?: { at: string; event: string; detail?: string }[];
  created_at?: string;
  updated_at?: string;
}

export type OrderStatus =
  | 'new'
  | 'pending'
  | 'to_confirm'
  | 'confirmed'
  | 'preparing'
  | 'ready_to_ship'
  | 'shipped'
  | 'in_transit'
  | 'delivered'
  | 'cancelled'
  | 'dispute'
  | 'returned'
  | 'refunded';

export interface SellerOrder {
  id: string;
  order_ref: string;
  buyer_id: string;
  buyer_name?: string;
  buyer_phone?: string;
  shipping_address?: string;
  shipping_city?: string;
  shipping_country?: string;
  product_id: string;
  product_title: string;
  product_price: string;
  product_image?: string;
  variant_label?: string;
  quantity: number;
  total_amount: number;
  shipping_fee: number;
  commission_amount: number;
  net_seller_amount: number;
  promo_code?: string;
  discount_amount?: number;
  payment_method: string;
  payment_status: string;
  status: OrderStatus;
  cancelled_by?: 'buyer' | 'seller' | null;
  tracking_number?: string;
  carrier?: string;
  courier_phone?: string;
  shipping_label_ref?: string;
  dispute_reason?: string;
  return_reason?: string;
  return_proof_url?: string;
  note?: string;
  events: { at: string; status: string; label: string; note?: string; actor?: string }[];
  created_at: string;
  updated_at?: string;
}

export interface SellerReview {
  id: string;
  product_id: string;
  product_title?: string;
  product_image?: string;
  user_id: string;
  user_name: string;
  user_avatar?: string;
  rating: number;
  comment: string;
  seller_reply?: string;
  seller_reply_at?: string;
  media_urls?: string[];
  is_reported?: number;
  report_reason?: string;
  verification_requested?: number;
  is_question?: number;
  created_at: string;
}

export interface SellerWarehouse {
  id: string;
  name: string;
  location: string;
  city: string;
  capacity: number;
  is_default: number;
  stocks: Record<string, number>;
}

export interface SellerStockMovement {
  id: string;
  product_id: string;
  product_title: string;
  warehouse_id?: string;
  target_warehouse_id?: string;
  movement_type: string;
  qty_delta: number;
  stock_after: number;
  reason: string;
  actor_user_id?: string;
  actor_name?: string;
  created_at: string;
}

export interface SellerSupplier {
  id: string;
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  city: string;
  lead_time_days: number;
  default_unit_cost: number;
  notes: string;
}

export interface SellerPurchaseOrder {
  id: string;
  supplier_id: string;
  supplier_name: string;
  reference: string;
  items: { product_title: string; qty: number; unit_cost: number }[];
  total_cost: number;
  status: 'draft' | 'ordered' | 'in_transit' | 'received' | 'cancelled';
  expected_date: string;
  invoice_ref: string;
  created_at: string;
}

export interface SellerAdCampaign {
  id: string;
  name: string;
  promote_type: 'product' | 'multi_products' | 'shop' | 'video' | 'collection' | 'promo';
  target_ids: string[];
  objective: 'views' | 'clicks' | 'sales' | 'messages' | 'followers' | 'visits' | 'collection';
  targeting: {
    country?: string;
    city?: string;
    category?: string;
    interests?: string;
    customerType?: string;
    audienceSegment?: 'all' | 'new' | 'returning' | 'retargeting';
    consentRetargeting?: boolean;
  };
  daily_budget: number;
  total_budget: number;
  duration_days: number;
  start_date: string;
  end_date: string;
  status: 'active' | 'paused' | 'stopped' | 'completed';
  impressions: number;
  reach: number;
  clicks: number;
  video_views: number;
  add_to_cart: number;
  orders_generated: number;
  revenue_generated: number;
  spent: number;
  created_at: string;
}

export interface SellerPromotion {
  id: string;
  promo_type:
    | 'promo_code'
    | 'coupon'
    | 'flash_sale'
    | 'loyalty'
    | 'welcome'
    | 'volume'
    | 'bundle'
    | 'subscriber'
    | 'referral'
    | 'affiliate'
    | 'cart_recovery';
  title: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_purchase: number;
  min_qty: number;
  tiers: TieredPriceRule[];
  product_ids: string[];
  audience: string;
  start_date: string;
  end_date: string;
  usage_count: number;
  usage_limit: number;
  status: 'active' | 'paused' | 'ended';
}

export interface SellerWalletData {
  pendingBalance: number;
  availableBalance: number;
  withdrawnBalance: number;
  deliveredRevenue?: number;
  manualIncome?: number;
  manualExpenses?: number;
  productCostOfGoods?: number;
  shippingFeesCollected?: number;
  estimatedNetProfit?: number;
  byPaymentMethod?: { method: string; count: number; total: number }[];
  totalRevenue: number;
  totalCommission: number;
  totalAdSpend: number;
  totalRefunds: number;
  transactions: {
    id: string;
    tx_type: string;
    origin: string;
    reference: string;
    amount: number;
    fee_amount: number;
    net_amount: number;
    status: string;
    note: string;
    created_at: string;
  }[];
  payoutMethods: {
    id: string;
    provider: string;
    account_label: string;
    account_number: string;
    is_default: number;
  }[];
  payoutRequests: {
    id: string;
    reference: string;
    amount: number;
    provider: string;
    account_number: string;
    status: string;
    created_at: string;
  }[];
}

export interface SellerVideo {
  id: string;
  title: string;
  description: string;
  video_url: string;
  thumbnail_url: string;
  duration_sec: number;
  product_id: string;
  product_title: string;
  views: number;
  likes: number;
  comments_count: number;
  shares: number;
  subs_gained: number;
  orders_attributed: number;
  avg_watch_sec: number;
  retention_pct: number;
  feed_expires_at: string;
  status: string;
  created_at: string;
}

export interface SellerLive {
  id: string;
  title: string;
  scheduled_at: string;
  status: 'scheduled' | 'live' | 'ended';
  product_ids: string[];
  pinned_product_id: string;
  viewers_peak: number;
  viewers_total: number;
  clicks: number;
  orders_count: number;
  gmv: number;
  duration_min: number;
  comments: { id: string; user: string; text: string; reply?: string; at: string }[];
}

export interface SellerBootstrapData {
  sellerId: string;
  period: SellerPeriodId;
  unreadMessages: number;
  accessContext?: {
    isCollaborator: boolean;
    actorUserId: string;
    actorName: string;
    actorEmail?: string;
    shopOwnerId: string;
    role: string;
    permissions: string[];
    memberId?: string;
  };
  shopProfile: Record<string, any> | null;
  stores: any[];
  products: SellerProduct[];
  orders: SellerOrder[];
  followers: { user_id: string; user_name?: string; user_phone?: string; user_avatar?: string; created_at: string }[];
  interactions: { product_id: string; user_id: string; interaction_type: string; device_type?: string; created_at: string }[];
  abandonedCarts: {
    id: string;
    user_id: string;
    product_id: string;
    quantity: number;
    added_at: string;
    product_title: string;
    product_price: string;
    product_image: string;
    unit_price: number;
    buyer_name?: string;
    buyer_phone?: string;
  }[];
  reviews: SellerReview[];
  warehouses: SellerWarehouse[];
  stockMovements: SellerStockMovement[];
  suppliers: SellerSupplier[];
  purchaseOrders: SellerPurchaseOrder[];
  adCampaigns: SellerAdCampaign[];
  promotions: SellerPromotion[];
  wallet: SellerWalletData;
  videos: SellerVideo[];
  lives: SellerLive[];
  customerGroups: { id: string; name: string; description: string; color: string; customer_ids: string[] }[];
  quickReplies: { id: string; shortcut: string; title: string; body: string }[];
  announcements: { id: string; title: string; body: string; kind: string; product_id?: string; reach_count: number; likes_count: number; created_at: string }[];
  collections: { id: string; name: string; description: string; cover_url?: string; product_ids: string[]; display_order: number }[];
  marketplaceCategories?: MarketplaceOfficialCategory[];
  shopSpecialties?: {
    id: string;
    slug: string;
    name: string;
    short_label: string;
    description?: string;
    keywords?: string[];
  }[];
  shopCategories?: SellerShopCategory[];
  teamMembers: SellerTeamMemberItem[];
  activityLogs: { id: string; actor_user_id?: string; actor_name: string; action: string; details: string; menu_id?: string; event_type?: string; ip_hint: string; created_at: string }[];
  adminMessages?: SellerAdminMessage[];
  verificationRequests?: ShopVerificationRequestItem[];
  metaSettings: {
    loyalty: {
      enabled: boolean;
      pointsPer1000Fcfa: number;
      rewardThreshold: number;
      rewardValueFcfa: number;
      referralBonusFcfa: number;
    };
    security: {
      twoFactorEnabled?: boolean;
      loginAlerts: boolean;
      newOrderAlerts: boolean;
      verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
      verificationJustification?: string;
      verificationRequestedAt?: string;
      verificationReviewedAt?: string;
    };
    dashboardWidgets: { id: string; label: string; visible: boolean }[];
    salesGoals: { dailyTarget: number; weeklyTarget: number; monthlyTarget: number };
    abTests: {
      id: string;
      name: string;
      productId: string;
      variantA: string;
      variantB: string;
      viewsA: number;
      clicksA: number;
      viewsB: number;
      clicksB: number;
      status: 'running' | 'completed';
      createdAt: string;
    }[];
    calendarEvents: {
      id: string;
      title: string;
      date: string;
      type: 'promo' | 'campaign' | 'live' | 'delivery' | 'event';
      note?: string;
    }[];
  };
  priceBenchmarks: Record<string, { avgPrice: number; minPrice: number; maxPrice: number; sampleCount: number }>;
}

/**
 * 12 Catégories intelligentes avec leurs champs de dimensions/caractéristiques dédiés (Pages 12–13 du Cahier des Charges)
 */
export interface CategoryDimensionField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  unit?: string;
  convertibleTo?: string;
  options?: string[];
  placeholder?: string;
}

export const SMART_PRODUCT_CATEGORIES: Record<
  string,
  { label: string; subcategories: string[]; fields: CategoryDimensionField[] }
> = {
  'Fournitures': {
    label: 'Fournitures & Scolaire',
    subcategories: ['Calculatrices', 'Instruments géométriques', 'Cahiers & Blocs', 'Stylos & Trousses', 'Matériel de bureau'],
    fields: [
      { key: 'length_cm', label: 'Longueur', type: 'number', unit: 'cm', convertibleTo: 'mm', placeholder: '18' },
      { key: 'width_cm', label: 'Largeur', type: 'number', unit: 'cm', convertibleTo: 'mm', placeholder: '9' },
      { key: 'weight_g', label: 'Poids', type: 'number', unit: 'g', convertibleTo: 'kg', placeholder: '150' },
      { key: 'material', label: 'Matière', type: 'text', placeholder: 'Plastique ABS / Métal' },
      { key: 'pack_qty', label: 'Nombre de pièces', type: 'number', placeholder: '1' },
    ],
  },
  'Livres': {
    label: 'Livres & Documents PDF',
    subcategories: ['Livres imprimés', 'Fascicules & Annales', 'Documents PDF / Numériques', 'Manuels universitaires'],
    fields: [
      { key: 'pages_count', label: 'Nombre de pages', type: 'number', placeholder: '120' },
      { key: 'format', label: 'Format', type: 'select', options: ['A4', 'A5', 'Poche', 'PDF Numérique', 'Relié'] },
      { key: 'language', label: 'Langue', type: 'select', options: ['Français', 'Anglais', 'Bilingue'] },
      { key: 'level', label: 'Niveau / Filière', type: 'text', placeholder: 'Licence / Terminale / Prépa' },
    ],
  },
  'Sacs': {
    label: 'Sacs & Bagages',
    subcategories: ['Sacs à dos', 'Sacoches ordinateur', 'Sacs à main', 'Valises & Voyages'],
    fields: [
      { key: 'height_cm', label: 'Hauteur', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '45' },
      { key: 'width_cm', label: 'Largeur', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '32' },
      { key: 'depth_cm', label: 'Profondeur', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '18' },
      { key: 'capacity_l', label: 'Capacité', type: 'number', unit: 'L', placeholder: '25' },
      { key: 'material', label: 'Matière', type: 'text', placeholder: 'Tissu imperméable / Cuir' },
    ],
  },
  'Sport': {
    label: 'Sport & Bien-être',
    subcategories: ['Fitness & Musculation', 'Maillots & Tenues sport', 'Accessoires sport', 'Bien-être'],
    fields: [
      { key: 'size_range', label: 'Taille', type: 'select', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Unique'] },
      { key: 'weight_kg', label: 'Poids', type: 'number', unit: 'kg', convertibleTo: 'g', placeholder: '1.5' },
      { key: 'material', label: 'Matière', type: 'text', placeholder: 'Polyester respirant / Acier' },
    ],
  },
  'Vêtements': {
    label: 'Vêtements',
    subcategories: ['T-shirts & Chemises', 'Pantalons & Jeans', 'Robes & Ensembles', 'Vestes & Pulls', 'Tenues traditionnelles'],
    fields: [
      { key: 'size_range', label: 'Tailles disponibles', type: 'select', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XS à XXL'] },
      { key: 'gender', label: 'Genre', type: 'select', options: ['Mixte', 'Homme', 'Femme', 'Enfant'] },
      { key: 'chest_cm', label: 'Tour de poitrine', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '96' },
      { key: 'length_cm', label: 'Longueur vêtement', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '72' },
      { key: 'waist_cm', label: 'Tour de taille', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '82' },
      { key: 'fabric', label: 'Matière principale', type: 'text', placeholder: '100% Coton' },
    ],
  },
  'Chaussures': {
    label: 'Chaussures',
    subcategories: ['Baskets & Sneakers', 'Chaussures habillées', 'Sandales & Claquettes', 'Bottes'],
    fields: [
      { key: 'shoe_size', label: 'Pointure (EU)', type: 'text', placeholder: '38 - 45' },
      { key: 'foot_length_cm', label: 'Longueur du pied', type: 'number', unit: 'cm', convertibleTo: 'mm', placeholder: '26.5' },
      { key: 'sole_material', label: 'Semelle', type: 'text', placeholder: 'Caoutchouc antidérapant' },
    ],
  },
  'Électronique': {
    label: 'Électronique',
    subcategories: ['Smartphones & Tablettes', 'Ordinateurs & PC', 'Audio & Casques', 'Accessoires & Câbles', 'Calculatrices & Tech'],
    fields: [
      { key: 'length_cm', label: 'Longueur', type: 'number', unit: 'cm', convertibleTo: 'mm', placeholder: '15.5' },
      { key: 'width_cm', label: 'Largeur', type: 'number', unit: 'cm', convertibleTo: 'mm', placeholder: '7.6' },
      { key: 'height_cm', label: 'Hauteur / Épaisseur', type: 'number', unit: 'cm', convertibleTo: 'mm', placeholder: '0.8' },
      { key: 'weight_kg', label: 'Poids', type: 'number', unit: 'kg', convertibleTo: 'g', placeholder: '0.21' },
      { key: 'storage_gb', label: 'Capacité / Mémoire', type: 'text', placeholder: '128 Go / 8 Go RAM' },
    ],
  },
  'Meubles': {
    label: 'Meubles',
    subcategories: ['Bureaux & Chaises', 'Salon & Canapés', 'Rangement & Étagères', 'Literie'],
    fields: [
      { key: 'width_cm', label: 'Largeur', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '120' },
      { key: 'height_cm', label: 'Hauteur', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '75' },
      { key: 'depth_cm', label: 'Profondeur', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '60' },
      { key: 'weight_kg', label: 'Poids', type: 'number', unit: 'kg', convertibleTo: 'g', placeholder: '18' },
    ],
  },
  'Alimentation': {
    label: 'Alimentation',
    subcategories: ['Épicerie & Snacks', 'Boissons & Jus', 'Produits frais & Bio', 'Pâtisserie'],
    fields: [
      { key: 'net_weight_g', label: 'Poids net', type: 'number', unit: 'g', convertibleTo: 'kg', placeholder: '500' },
      { key: 'volume_ml', label: 'Volume', type: 'number', unit: 'ml', convertibleTo: 'L', placeholder: '1000' },
      { key: 'expiry_info', label: 'DLC / Conservation', type: 'text', placeholder: '6 mois au frais' },
    ],
  },
  'Matériaux': {
    label: 'Matériaux',
    subcategories: ['Construction & BTP', 'Électricité & Câblage', 'Plomberie', 'Quincaillerie'],
    fields: [
      { key: 'length_cm', label: 'Longueur', type: 'number', unit: 'cm', convertibleTo: 'm', placeholder: '200' },
      { key: 'thickness_mm', label: 'Épaisseur', type: 'number', unit: 'mm', convertibleTo: 'cm', placeholder: '12' },
      { key: 'diameter_mm', label: 'Diamètre', type: 'number', unit: 'mm', convertibleTo: 'cm', placeholder: '25' },
      { key: 'weight_kg', label: 'Poids', type: 'number', unit: 'kg', convertibleTo: 'g', placeholder: '4.5' },
    ],
  },
  'Cosmétiques': {
    label: 'Cosmétiques',
    subcategories: ['Soins visage & corps', 'Parfums', 'Cheveux', 'Maquillage'],
    fields: [
      { key: 'volume_ml', label: 'Volume', type: 'number', unit: 'ml', convertibleTo: 'L', placeholder: '200' },
      { key: 'weight_g', label: 'Poids', type: 'number', unit: 'g', convertibleTo: 'kg', placeholder: '150' },
      { key: 'container', label: 'Contenance / Format', type: 'text', placeholder: 'Flacon pompe 200 ml' },
    ],
  },
  'Immobilier': {
    label: 'Immobilier',
    subcategories: ['Studios & Chambres', 'Appartements', 'Bureaux & Commerces', 'Terrains'],
    fields: [
      { key: 'surface_m2', label: 'Surface habitable', type: 'number', unit: 'm²', placeholder: '45' },
      { key: 'rooms_count', label: 'Nombre de pièces', type: 'number', placeholder: '2' },
      { key: 'neighborhood', label: 'Quartier / Commune', type: 'text', placeholder: 'Cocody Angré' },
    ],
  },
  'Véhicules': {
    label: 'Véhicules',
    subcategories: ['Voitures', 'Motos & Scooters', 'Vélos & Trottinettes', 'Pièces détachées'],
    fields: [
      { key: 'mileage_km', label: 'Kilométrage', type: 'number', unit: 'km', placeholder: '45000' },
      { key: 'engine_cc', label: 'Cylindrée', type: 'number', unit: 'cm³', placeholder: '1600' },
      { key: 'year', label: 'Année', type: 'number', placeholder: '2022' },
      { key: 'fuel', label: 'Carburant', type: 'select', options: ['Essence', 'Diesel', 'Électrique', 'Hybride'] },
    ],
  },
  'Bijoux': {
    label: 'Bijoux',
    subcategories: ['Montres', 'Bagues & Alliances', 'Colliers & Bracelets', 'Boucles d’oreilles'],
    fields: [
      { key: 'jewelry_size', label: 'Taille', type: 'text', placeholder: '54 / Ajustable' },
      { key: 'diameter_mm', label: 'Diamètre', type: 'number', unit: 'mm', convertibleTo: 'cm', placeholder: '18' },
      { key: 'weight_g', label: 'Poids', type: 'number', unit: 'g', convertibleTo: 'kg', placeholder: '12.5' },
      { key: 'metal', label: 'Métal / Matériau', type: 'text', placeholder: 'Acier inoxydable plaqué or' },
    ],
  },
  'Machines': {
    label: 'Machines',
    subcategories: ['Électroménager', 'Outillage électrique', 'Groupes électrogènes', 'Machines agricoles & pro'],
    fields: [
      { key: 'power_w', label: 'Puissance', type: 'number', unit: 'W', convertibleTo: 'kW', placeholder: '1500' },
      { key: 'voltage_v', label: 'Tension', type: 'number', unit: 'V', placeholder: '220' },
      { key: 'frequency_hz', label: 'Fréquence', type: 'number', unit: 'Hz', placeholder: '50' },
      { key: 'weight_kg', label: 'Poids', type: 'number', unit: 'kg', convertibleTo: 'g', placeholder: '14' },
    ],
  },
  'Services': {
    label: 'Services',
    subcategories: ['Formations & Cours particuliers', 'Vente digital (PDF)', 'Impression & Bureautique', 'Réparation & Maintenance', 'Livraison & Courses'],
    fields: [
      { key: 'duration', label: 'Durée de prestation', type: 'text', placeholder: '2 heures / 1 semaine' },
      { key: 'service_unit', label: 'Unité de prestation', type: 'select', options: ['Par séance', 'Par heure', 'Forfait complet', 'Par document', 'Mensuel'] },
      { key: 'service_zone', label: 'Zone d’intervention', type: 'text', placeholder: 'Abidjan & En ligne' },
    ],
  },
};

export const ORDER_STATUS_META: Record<
  string,
  { label: string; color: string; bg: string; step: number }
> = {
  new: { label: 'Nouvelle', color: 'text-sky-400', bg: 'bg-sky-500/15 border-sky-500/35', step: 1 },
  pending: { label: 'En attente', color: 'text-amber-400', bg: 'bg-amber-500/15 border-amber-500/35', step: 1 },
  to_confirm: { label: 'À confirmer', color: 'text-orange-400', bg: 'bg-orange-500/15 border-orange-500/35', step: 2 },
  confirmed: { label: 'Confirmée', color: 'text-blue-400', bg: 'bg-blue-500/15 border-blue-500/35', step: 2 },
  preparing: { label: 'En préparation', color: 'text-indigo-400', bg: 'bg-indigo-500/15 border-indigo-500/35', step: 3 },
  ready_to_ship: { label: 'Prête à expédier', color: 'text-violet-400', bg: 'bg-violet-500/15 border-violet-500/35', step: 4 },
  shipped: { label: 'En livraison', color: 'text-cyan-400', bg: 'bg-cyan-500/15 border-cyan-500/35', step: 5 },
  in_transit: { label: 'En livraison', color: 'text-teal-400', bg: 'bg-teal-500/15 border-teal-500/35', step: 5 },
  delivered: { label: 'Livrée', color: 'text-emerald-400', bg: 'bg-emerald-500/15 border-emerald-500/35', step: 7 },
  cancelled: { label: 'Annulée', color: 'text-rose-400', bg: 'bg-rose-500/15 border-rose-500/35', step: 0 },
  dispute: { label: 'Litige', color: 'text-red-400', bg: 'bg-red-500/15 border-red-500/35', step: 0 },
  returned: { label: 'Retour', color: 'text-amber-300', bg: 'bg-amber-500/15 border-amber-500/35', step: 0 },
  refunded: { label: 'Remboursée', color: 'text-zinc-400', bg: 'bg-zinc-500/15 border-zinc-500/35', step: 0 },
};
