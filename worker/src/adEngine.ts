/**
 * ============================================================================
 * STUDYMARKET — MOTEUR PUBLICITAIRE ENTREPRISE, CARTE PUB VISA & ANTI-FRAUDE
 * ============================================================================
 * - 4 formats réels : Produit Sponsorisé, Bannière Carrousel, Boutique à la Une, Vente Flash
 * - 4 portées de ciblage : Produits sélectionnés, Toute la boutique, Catégorie, La boutique
 * - 2 modèles économiques : Packs Forfaitaires (durée / vues garanties) + Budget Performance (CPC / CPM)
 * - Carte Pub Virtuelle Visa liée 1-to-1 au compte StudyCloud (`seller_ad_wallets`)
 * - Crédit Cadeau de Bienvenue configurable par l'Admin à la création de boutique
 * - Validation manuelle Admin (prête pour future modération IA) + remboursement auto atomique si refus
 * - Anti-fraude : déduplication stricte SQL (UNIQUE), blocage auto-clics vendeur, verrous atomiques
 * ============================================================================
 */

import {
  rankAdPlacements,
  type AdCardSeenRecord,
  type AdRankingUserContext,
  type SponsoredCampaignCandidate,
} from './marketplaceRecommendation';

/**
 * Grille tarifaire progressive par produit supplémentaire (1 produit inclus dans le tarif de base).
 * Garantit qu'un vendeur publiant 10, 30 ou 100 articles paie un tarif proportionnel au volume diffusé.
 */
export const AD_EXTRA_PRODUCT_DAILY_RATES: Record<string, { tier1: number; tier2: number; tier3: number }> = {
  sponsored_product: { tier1: 150, tier2: 100, tier3: 60 },
  carousel_banner: { tier1: 250, tier2: 160, tier3: 90 },
  flash_deal: { tier1: 250, tier2: 160, tier3: 90 },
  global_campaign: { tier1: 350, tier2: 220, tier3: 120 },
  featured_shop: { tier1: 0, tier2: 0, tier3: 0 },
};

export function computeAdExtraProductSurcharge(
  adFormat: string,
  productCount: number,
  durationDays: number
): {
  billedProductCount: number;
  extraProducts: number;
  perDaySurchargeFcfa: number;
  totalSurchargeFcfa: number;
  perProductTier1Daily: number;
} {
  const safeCount = Math.max(1, Math.min(500, Math.round(Number(productCount || 1) || 1)));
  const safeDays = Math.max(1, Math.min(90, Math.round(Number(durationDays || 1) || 1)));
  const rates = AD_EXTRA_PRODUCT_DAILY_RATES[adFormat] || AD_EXTRA_PRODUCT_DAILY_RATES.sponsored_product;
  const extra = Math.max(0, safeCount - 1);
  if (extra === 0 || rates.tier1 <= 0) {
    return {
      billedProductCount: safeCount,
      extraProducts: 0,
      perDaySurchargeFcfa: 0,
      totalSurchargeFcfa: 0,
      perProductTier1Daily: rates.tier1,
    };
  }
  const tier1Qty = Math.min(extra, 9); // produits 2 à 10
  const tier2Qty = Math.min(Math.max(0, extra - 9), 20); // produits 11 à 30
  const tier3Qty = Math.max(0, extra - 29); // produits 31+
  const perDaySurchargeFcfa = Math.round(
    tier1Qty * rates.tier1 + tier2Qty * rates.tier2 + tier3Qty * rates.tier3
  );
  const totalSurchargeFcfa = Math.round(perDaySurchargeFcfa * safeDays);
  return {
    billedProductCount: safeCount,
    extraProducts: extra,
    perDaySurchargeFcfa,
    totalSurchargeFcfa,
    perProductTier1Daily: rates.tier1,
  };
}

export const AD_CURRENCY_RATES_FROM_XOF: Record<
  string,
  { code: string; symbol: string; name: string; rateFromXof: number; decimals: number }
> = {
  XOF: { code: 'XOF', symbol: 'FCFA', name: 'Franc CFA (UEMOA)', rateFromXof: 1, decimals: 0 },
  XAF: { code: 'XAF', symbol: 'FCFA', name: 'Franc CFA (CEMAC)', rateFromXof: 1, decimals: 0 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', rateFromXof: 1 / 655.957, decimals: 2 },
  USD: { code: 'USD', symbol: '$', name: 'Dollar US', rateFromXof: 1 / 610, decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', name: 'Livre Sterling', rateFromXof: 1 / 775, decimals: 2 },
  CAD: { code: 'CAD', symbol: 'CA$', name: 'Dollar Canadien', rateFromXof: 1 / 445, decimals: 2 },
  CHF: { code: 'CHF', symbol: 'CHF', name: 'Franc Suisse', rateFromXof: 1 / 695, decimals: 2 },
  MAD: { code: 'MAD', symbol: 'MAD', name: 'Dirham Marocain', rateFromXof: 1 / 61, decimals: 2 },
  NGN: { code: 'NGN', symbol: '₦', name: 'Naira Nigérian', rateFromXof: 2.55, decimals: 0 },
  GHS: { code: 'GHS', symbol: 'GH₵', name: 'Cedi Ghanéen', rateFromXof: 1 / 40, decimals: 2 },
};

export interface AdGlobalConfig {
  welcome_ad_credit_fcfa: number;
  default_cpc_fcfa: number;
  default_cpm_fcfa: number;
  min_daily_budget_fcfa: number;
  max_daily_budget_fcfa: number;
  moderation_mode: 'manual' | 'ai_assisted' | 'auto_verified';
  auto_approve_verified_shops: number;
  updated_at?: string;
}

export interface StudyMarketAdPlanPreset {
  id: string;
  name: string;
  badge: string;
  description: string;
  price: number;
  duration_days: number;
  billing_mode: 'manual' | 'auto' | 'infinite';
  sort_order: number;
  ad_format:
    | 'sponsored_product'
    | 'carousel_banner'
    | 'featured_shop'
    | 'flash_deal'
    | 'global_campaign'
    | 'wallet_credit';
  ad_billing_model: 'pack_duration' | 'pack_views' | 'cpc' | 'cpm';
  target_impressions: number;
  features: { text: string; enabled: boolean }[];
}

export const DEFAULT_STUDYMARKET_AD_PLANS: StudyMarketAdPlanPreset[] = [
  {
    id: 'sm_ad_pack_24h',
    name: 'Boost Express 24h',
    badge: '',
    description: 'Mise en avant immédiate de vos produits sur StudyMarket pendant 24 heures.',
    price: 1000,
    duration_days: 1,
    billing_mode: 'manual',
    sort_order: 1,
    ad_format: 'sponsored_product',
    ad_billing_model: 'pack_duration',
    target_impressions: 1200,
    features: [
      { text: 'Produit sponsorisé en tête Accueil & Catégories (24h)', enabled: true },
      { text: 'Ciblage produits sélectionnés, catégorie ou toute la boutique', enabled: true },
      { text: 'Statistiques temps réel (vues, clics, CTR, ventes)', enabled: true },
      { text: 'Crédité sur votre Carte Pub StudyMarket liée au compte', enabled: true },
    ],
  },
  {
    id: 'sm_ad_pack_3d',
    name: 'Boost Croissance 3 Jours',
    badge: '',
    description: 'Idéal pour lancer un article ou accélérer vos ventes sur 72 heures.',
    price: 2500,
    duration_days: 3,
    billing_mode: 'manual',
    sort_order: 2,
    ad_format: 'sponsored_product',
    ad_billing_model: 'pack_duration',
    target_impressions: 3500,
    features: [
      { text: 'Diffusion continue 3 jours (Accueil, Recherche & Similaires)', enabled: true },
      { text: 'Ciblage par mots-clés de recherche inclus', enabled: true },
      { text: 'Pause automatique en cas de rupture de stock', enabled: true },
      { text: 'Protection anti-fraude sur les clics et impressions', enabled: true },
    ],
  },
  {
    id: 'sm_ad_pack_7d',
    name: 'Boost Pro 7 Jours',
    badge: 'Populaire',
    description: 'Visibilité maximale pendant une semaine complète sur tous les emplacements produits.',
    price: 5000,
    duration_days: 7,
    billing_mode: 'manual',
    sort_order: 3,
    ad_format: 'sponsored_product',
    ad_billing_model: 'pack_duration',
    target_impressions: 10000,
    features: [
      { text: '7 jours de diffusion prioritaire sur Accueil, Recherche & Rayons', enabled: true },
      { text: 'Compatible multi-produits, catégorie ou catalogue complet', enabled: true },
      { text: 'Suivi ROI / ROAS et commandes attribuées en direct', enabled: true },
      { text: 'Arrêt et libération du solde non consommé à tout moment', enabled: true },
    ],
  },
  {
    id: 'sm_ad_flash_48h',
    name: 'Vente Flash Sponsorisée 48h',
    badge: 'Flash',
    description: 'Carte compte à rebours haute conversion dans le carrousel Accueil et l’onglet Offres.',
    price: 3500,
    duration_days: 2,
    billing_mode: 'manual',
    sort_order: 4,
    ad_format: 'flash_deal',
    ad_billing_model: 'pack_duration',
    target_impressions: 5000,
    features: [
      { text: 'Carte FLASH avec compte à rebours temps réel sur l’Accueil', enabled: true },
      { text: 'Placement prioritaire dans le menu Offres StudyMarket', enabled: true },
      { text: 'Affichage du prix barré et du pourcentage de réduction', enabled: true },
      { text: 'Idéal pour écouler un stock rapidement', enabled: true },
    ],
  },
  {
    id: 'sm_ad_shop_7d',
    name: 'Boutique à la Une 7 Jours',
    badge: '',
    description: 'Faites connaître votre marque dans le carrousel Boutiques et en tête de vos spécialités.',
    price: 8000,
    duration_days: 7,
    billing_mode: 'manual',
    sort_order: 5,
    ad_format: 'featured_shop',
    ad_billing_model: 'pack_duration',
    target_impressions: 12000,
    features: [
      { text: 'Carrousel principal du menu Boutiques StudyMarket', enabled: true },
      { text: 'Position prioritaire dans vos spécialités (jusqu’à 5)', enabled: true },
      { text: 'Suggestion prioritaire dans la barre de recherche', enabled: true },
      { text: 'Développe vos abonnés boutique et contacts ClipTok', enabled: true },
    ],
  },
  {
    id: 'sm_ad_banner_7d',
    name: 'Bannière Carrousel Accueil 7 Jours',
    badge: 'Premium',
    description: 'Emplacement visuel premium dans le grand carrousel défilant de l’Accueil et des Catégories.',
    price: 10000,
    duration_days: 7,
    billing_mode: 'manual',
    sort_order: 6,
    ad_format: 'carousel_banner',
    ad_billing_model: 'pack_duration',
    target_impressions: 18000,
    features: [
      { text: 'Grande bannière interactive sur l’Accueil & les Catégories', enabled: true },
      { text: 'Visuel personnalisé, titre, accroche et bouton d’action', enabled: true },
      { text: 'Redirection directe vers vos produits, catégorie ou boutique', enabled: true },
      { text: 'Validation qualité et statistiques détaillées par jour', enabled: true },
    ],
  },
  {
    id: 'sm_ad_global_7d',
    name: 'Campagne Globale Tout-en-un 7 Jours',
    badge: 'Complet',
    description: 'Combine Produit Sponsorisé, Bannière Carrousel Accueil et Carte Chrono dans le menu Offres.',
    price: 12000,
    duration_days: 7,
    billing_mode: 'manual',
    sort_order: 7,
    ad_format: 'global_campaign',
    ad_billing_model: 'pack_duration',
    target_impressions: 25000,
    features: [
      { text: 'Produit remonté en tête (Accueil, Recherche & Catégories)', enabled: true },
      { text: 'Carte Carrousel personnalisée dans le défilement Accueil', enabled: true },
      { text: 'Carte Vente Flash avec compte à rebours dans le menu Offres', enabled: true },
      { text: 'Un seul budget centralisé et statistiques unifiées en direct', enabled: true },
    ],
  },
  {
    id: 'sm_ad_credit_10k',
    name: 'Recharge Carte Pub — 10 000 FCFA',
    badge: '',
    description: 'Crédit publicitaire flexible consommé progressivement au clic (CPC) ou aux 1 000 vues (CPM).',
    price: 10000,
    duration_days: 30,
    billing_mode: 'manual',
    sort_order: 7,
    ad_format: 'wallet_credit',
    ad_billing_model: 'cpc',
    target_impressions: 20000,
    features: [
      { text: '10 000 FCFA crédités immédiatement sur votre Carte Pub Visa', enabled: true },
      { text: 'Utilisable sur les 4 formats pub (Packs ou Budget CPC/CPM)', enabled: true },
      { text: 'Débit progressif uniquement sur clics ou vues réels vérifiés', enabled: true },
      { text: 'Remboursement automatique sur la carte si une pub est refusée', enabled: true },
    ],
  },
  {
    id: 'sm_ad_credit_25k',
    name: 'Recharge Carte Pub Entreprise — 25 000 FCFA',
    badge: 'Entreprise',
    description: 'Budget publicitaire multi-campagnes conçu pour les marques, boutiques pro et grossistes.',
    price: 25000,
    duration_days: 60,
    billing_mode: 'manual',
    sort_order: 8,
    ad_format: 'wallet_credit',
    ad_billing_model: 'cpc',
    target_impressions: 50000,
    features: [
      { text: '25 000 FCFA crédités sur votre Carte Pub StudyMarket', enabled: true },
      { text: 'Lancez plusieurs campagnes simultanées (Bannières + Produits + Flash)', enabled: true },
      { text: 'Contrôle strict du budget journalier et pause en un clic', enabled: true },
      { text: 'Convertisseur multi-devises intégré (FCFA, EUR, USD, GBP...)', enabled: true },
    ],
  },
];

let _adTablesEnsured = false;

async function safeExec(db: any, sql: string, params: any[] = []): Promise<any> {
  try {
    const stmt = db.prepare(sql);
    return params.length ? await stmt.bind(...params).run() : await stmt.run();
  } catch {
    return null;
  }
}

async function safeAll(db: any, sql: string, params: any[] = []): Promise<any[]> {
  try {
    const stmt = db.prepare(sql);
    const res = params.length ? await stmt.bind(...params).all() : await stmt.all();
    return Array.isArray(res?.results) ? res.results : [];
  } catch {
    return [];
  }
}

async function safeFirst(db: any, sql: string, params: any[] = []): Promise<any | null> {
  try {
    const stmt = db.prepare(sql);
    return params.length ? await stmt.bind(...params).first() : await stmt.first();
  } catch {
    return null;
  }
}

export function cleanAdText(val: any, maxLen = 200): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeAdImageUrl(raw: any): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if ((s.startsWith('/') && !s.startsWith('//')) || s.startsWith('https://') || s.startsWith('http://')) {
    if (/javascript:|data:text\/html/i.test(s)) return '';
    return s.slice(0, 600);
  }
  return '';
}

function parseJsonSafe<T>(raw: any, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const ALLOWED_AD_THEMES = [
  'dark',
  'orange',
  'amber',
  'flash',
  'slate',
  'xmas_countdown',
  'xmas_emerald',
  'xmas_midnight',
  'flash_vip_black',
  'flash_diagonal',
  'flash_neon_pulse',
  'minimal_white',
  'promo_ticket',
] as const;

export type AdCreativeMode = 'global' | 'per_product';

export function normalizeCreativeMode(
  raw: any,
  fallbackOverrides?: Record<string, any> | null
): AdCreativeMode {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'per_product') return 'per_product';
  if (s === 'global') return 'global';
  if (fallbackOverrides && typeof fallbackOverrides === 'object' && Object.keys(fallbackOverrides).length > 0) {
    return 'per_product';
  }
  return 'global';
}

export interface SanitizedAdOverrideResult {
  entry: Record<string, any> | null;
  error?: string;
}

export function sanitizeAdOverrideEntry(rawVal: any): SanitizedAdOverrideResult {
  if (!rawVal || typeof rawVal !== 'object' || Array.isArray(rawVal)) {
    return { entry: null };
  }
  const v: any = rawVal;
  const origP = Math.max(0, Math.min(50_000_000, Math.round(Number(v.flashOriginalPrice ?? v.flash_original_price ?? 0) || 0)));
  const promoP = Math.max(0, Math.min(50_000_000, Math.round(Number(v.flashPromoPrice ?? v.flash_promo_price ?? 0) || 0)));
  if (origP > 0 && promoP > 0 && promoP >= origP) {
    return {
      entry: null,
      error: 'Le prix réduit Flash d’un produit doit être strictement inférieur à son prix normal.',
    };
  }
  let pct = Math.max(
    0,
    Math.min(95, Math.round(Number(v.flashDiscountPct ?? v.flash_discount_pct ?? 0) || 0))
  );
  if (origP > 0 && promoP > 0 && promoP < origP) {
    pct = Math.max(1, Math.min(95, Math.round(((origP - promoP) / origP) * 100)));
  }

  const headline = cleanAdText(v.headline, 90);
  const subtitle = cleanAdText(v.subtitle, 140);
  const badge = cleanAdText(v.badge, 32);
  const cta = cleanAdText(v.cta, 32);
  const rawTheme = String(v.theme || '').trim();
  const theme = (ALLOWED_AD_THEMES as readonly string[]).includes(rawTheme) ? rawTheme : '';
  const rawFlashTheme = String(v.flashTheme ?? v.flash_theme ?? '').trim();
  const flashTheme = (ALLOWED_AD_THEMES as readonly string[]).includes(rawFlashTheme) ? rawFlashTheme : '';
  const imageUrl = sanitizeAdImageUrl(v.imageUrl ?? v.image_url);

  const out: Record<string, any> = {};
  if (headline) out.headline = headline;
  if (subtitle) out.subtitle = subtitle;
  if (badge) out.badge = badge;
  if (cta) out.cta = cta;
  if (theme) out.theme = theme;
  if (flashTheme) out.flashTheme = flashTheme;
  if (imageUrl) out.imageUrl = imageUrl;
  if (origP > 0) out.flashOriginalPrice = origP;
  if (promoP > 0) out.flashPromoPrice = promoP;
  if (pct > 0) out.flashDiscountPct = pct;

  return { entry: Object.keys(out).length > 0 ? out : null };
}

export function sanitizePerProductOverridesMap(
  raw: any,
  allowedProductIds?: Set<string> | null
): { map: Record<string, any>; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { map: {} };
  }
  const out: Record<string, any> = {};
  const entries = Object.entries(raw).slice(0, 400);
  for (const [pidRaw, val] of entries) {
    const pid = cleanAdText(pidRaw, 80);
    if (!pid || pid === '__proto__' || pid === 'constructor' || pid === 'prototype') continue;
    if (allowedProductIds && !allowedProductIds.has(pid)) continue;
    const { entry, error } = sanitizeAdOverrideEntry(val);
    if (error) return { map: out, error };
    if (entry) {
      out[pid] = entry;
    }
  }
  return { map: out };
}

export function resolveProductAdCreative(params: {
  creativeMode: AdCreativeMode;
  adFormat: string;
  targetScope: string;
  productIdsCount: number;
  shopName: string;
  campaignName: string;
  targetCategory: string;
  creativeTheme: string;
  creativeFlashTheme: string;
  creativeHeadline: string;
  creativeSubtitle: string;
  creativeBadge: string;
  creativeCta: string;
  customCreativeImg: string;
  shopFallbackImg: string;
  flashOriginalPrice: number;
  flashPromoPrice: number;
  flashDiscountPct: number;
  pr: {
    id?: string;
    title?: string;
    category?: string;
    numericPrice?: number;
    image?: string;
  } | null;
  prodOv?: Record<string, any> | null;
}) {
  const {
    creativeMode,
    adFormat,
    targetScope,
    productIdsCount,
    shopName,
    campaignName,
    targetCategory,
    creativeTheme,
    creativeFlashTheme,
    creativeHeadline,
    creativeSubtitle,
    creativeBadge,
    creativeCta,
    customCreativeImg,
    shopFallbackImg,
    flashOriginalPrice,
    flashPromoPrice,
    flashDiscountPct,
    pr,
    prodOv,
  } = params;

  const isGlobal = adFormat === 'global_campaign';
  const isFlashCapable = adFormat === 'flash_deal' || isGlobal;
  const ov = creativeMode === 'per_product' && prodOv && typeof prodOv === 'object' ? prodOv : {};

  const campCarouselTheme =
    (ALLOWED_AD_THEMES as readonly string[]).includes(String(creativeTheme || ''))
      ? String(creativeTheme)
      : adFormat === 'flash_deal'
      ? 'flash'
      : 'dark';
  const campFlashTheme = isGlobal
    ? (ALLOWED_AD_THEMES as readonly string[]).includes(String(creativeFlashTheme || ''))
      ? String(creativeFlashTheme)
      : 'flash'
    : (ALLOWED_AD_THEMES as readonly string[]).includes(String(creativeTheme || ''))
    ? String(creativeTheme)
    : 'flash';

  const ovThemeRaw = String(ov.theme || '').trim();
  const ovFlashThemeRaw = String(ov.flashTheme ?? ov.flash_theme ?? '').trim();
  const resolvedCarouselTheme =
    (ALLOWED_AD_THEMES as readonly string[]).includes(ovThemeRaw) ? ovThemeRaw : campCarouselTheme;
  const resolvedFlashTheme =
    (ALLOWED_AD_THEMES as readonly string[]).includes(ovFlashThemeRaw)
      ? ovFlashThemeRaw
      : !isGlobal && (ALLOWED_AD_THEMES as readonly string[]).includes(ovThemeRaw)
      ? ovThemeRaw
      : campFlashTheme;

  const ovImg = sanitizeAdImageUrl(ov.imageUrl ?? ov.image_url);
  const prodImg = pr?.image ? sanitizeAdImageUrl(pr.image) : '';
  const bannerImage =
    creativeMode === 'per_product'
      ? ovImg || prodImg || customCreativeImg || shopFallbackImg
      : customCreativeImg || prodImg || shopFallbackImg;
  // Pour la fiche produit (grille), on n'écrase la photo catalogue que si le vendeur a importé une image dédiée
  const productCardCustomImage =
    creativeMode === 'per_product' ? ovImg || '' : customCreativeImg || '';

  const ovHeadline = cleanAdText(ov.headline, 90);
  const ovSubtitle = cleanAdText(ov.subtitle, 140);
  const ovBadge = cleanAdText(ov.badge, 32);
  const ovCta = cleanAdText(ov.cta, 32);

  const campHeadline = cleanAdText(creativeHeadline, 90);
  const campHeadlineIsCampName = Boolean(campHeadline && campaignName && campHeadline === cleanAdText(campaignName, 90));
  const explicitCollectiveHeadline = campHeadline && !campHeadlineIsCampName ? campHeadline : '';

  const campSubtitle = cleanAdText(creativeSubtitle, 140);
  const campBadge = cleanAdText(creativeBadge, 32);
  const campCta = cleanAdText(creativeCta, 32);

  const prTitle = pr ? cleanAdText(pr.title, 90) : '';
  const prodNumericPrice = Math.max(0, Math.round(Number(pr?.numericPrice || 0) || 0));

  const ovOrigRaw = ov.flashOriginalPrice ?? ov.flash_original_price;
  const ovPromoRaw = ov.flashPromoPrice ?? ov.flash_promo_price;
  const ovPctRaw = ov.flashDiscountPct ?? ov.flash_discount_pct;

  const resolvedOrig = Math.max(
    0,
    Math.round(Number(ovOrigRaw ?? flashOriginalPrice ?? prodNumericPrice ?? 0) || 0)
  );
  const resolvedPromo = Math.max(
    0,
    Math.round(Number(ovPromoRaw ?? flashPromoPrice ?? 0) || 0)
  );
  const pct =
    resolvedOrig > 0 && resolvedPromo > 0 && resolvedPromo < resolvedOrig
      ? Math.max(1, Math.min(95, Math.round(((resolvedOrig - resolvedPromo) / resolvedOrig) * 100)))
      : Math.max(0, Math.min(95, Math.round(Number(ovPctRaw ?? flashDiscountPct ?? 0) || 0)));

  const cardTitle =
    ovHeadline ||
    (creativeMode === 'global' ? explicitCollectiveHeadline : '') ||
    prTitle ||
    campHeadline ||
    cleanAdText(campaignName, 90);

  const productGridHeadline =
    ovHeadline ||
    (creativeMode === 'global' && productIdsCount <= 1 ? explicitCollectiveHeadline : '');

  const formattedPriceText =
    isFlashCapable && resolvedPromo > 0
      ? `${resolvedPromo.toLocaleString('fr-FR')} FCFA`
      : prodNumericPrice > 0
      ? `${prodNumericPrice.toLocaleString('fr-FR')} FCFA`
      : '';

  const cardSub =
    ovSubtitle ||
    campSubtitle ||
    (isFlashCapable && resolvedPromo > 0
      ? `Prix flash ${resolvedPromo.toLocaleString('fr-FR')} FCFA • ${shopName}`
      : [formattedPriceText, shopName || 'Boutique', String(pr?.category || targetCategory || '')]
          .filter(Boolean)
          .join(' • '));

  const productGridSubtitle =
    ovSubtitle ||
    campSubtitle ||
    (creativeMode === 'global' && productIdsCount > 1 && explicitCollectiveHeadline ? explicitCollectiveHeadline : '');

  const cardCta =
    ovCta ||
    campCta ||
    (pr ? 'Voir le produit' : targetScope === 'shop' ? 'Voir la boutique' : 'Découvrir');

  const cardBadge =
    ovBadge ||
    campBadge ||
    (adFormat === 'flash_deal' ? (pct > 0 ? `FLASH -${pct}%` : 'OFFRE FLASH') : 'SPONSORISÉ');

  return {
    resolvedCarouselTheme,
    resolvedFlashTheme,
    bannerImage,
    productCardCustomImage,
    cardTitle,
    productGridHeadline,
    cardSub,
    productGridSubtitle,
    cardCta,
    cardBadge,
    flashBadge:
      ovBadge || campBadge || (pct > 0 ? `FLASH -${pct}%` : 'VENTE FLASH'),
    sponsoredBadge:
      ovBadge ||
      campBadge ||
      (adFormat === 'flash_deal' ? 'OFFRE FLASH' : isGlobal ? 'SPONSORISÉ' : 'Sponsorisé'),
    resolvedOrig,
    resolvedPromo,
    pct,
  };
}

export function computeCardLast4ForUser(userId: string): string {
  const src = String(userId || 'studycloud');
  let hash = 2166136261;
  for (let i = 0; i < src.length; i++) {
    hash ^= src.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = Math.abs(hash) % 9000 + 1000;
  return String(num);
}

export async function sha256HexShort(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function ensureStudyMarketAdTables(db: any): Promise<void> {
  if (!db || _adTablesEnsured) return;
  _adTablesEnsured = true;

  const stmts = [
    `CREATE TABLE IF NOT EXISTS ad_global_config (
      id TEXT PRIMARY KEY,
      welcome_ad_credit_fcfa REAL DEFAULT 2000,
      default_cpc_fcfa REAL DEFAULT 25,
      default_cpm_fcfa REAL DEFAULT 500,
      min_daily_budget_fcfa REAL DEFAULT 500,
      max_daily_budget_fcfa REAL DEFAULT 500000,
      moderation_mode TEXT DEFAULT 'manual',
      auto_approve_verified_shops INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `INSERT OR IGNORE INTO ad_global_config (
      id, welcome_ad_credit_fcfa, default_cpc_fcfa, default_cpm_fcfa,
      min_daily_budget_fcfa, max_daily_budget_fcfa, moderation_mode, auto_approve_verified_shops
    ) VALUES ('default', 2000, 25, 500, 500, 500000, 'manual', 0)`,
    `CREATE TABLE IF NOT EXISTS seller_ad_wallets (
      user_id TEXT PRIMARY KEY,
      card_bin TEXT DEFAULT '4532',
      card_number_last4 TEXT DEFAULT '',
      gift_balance_fcfa REAL DEFAULT 0,
      paid_balance_fcfa REAL DEFAULT 0,
      reserved_balance_fcfa REAL DEFAULT 0,
      total_gifted_fcfa REAL DEFAULT 0,
      total_recharged_fcfa REAL DEFAULT 0,
      total_spent_fcfa REAL DEFAULT 0,
      welcome_credit_granted INTEGER DEFAULT 0,
      welcome_credit_granted_at TEXT DEFAULT '',
      preferred_currency TEXT DEFAULT 'XOF',
      is_free_ads_enabled INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_ad_wallet_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      entry_type TEXT NOT NULL,
      amount_fcfa REAL NOT NULL,
      balance_type TEXT DEFAULT 'paid',
      campaign_id TEXT DEFAULT '',
      payment_reference TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ad_ledger_user ON seller_ad_wallet_ledger(user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ad_ledger_ref ON seller_ad_wallet_ledger(payment_reference)`,
    `CREATE TABLE IF NOT EXISTS seller_ad_campaigns (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      promote_type TEXT DEFAULT 'product',
      target_ids_json TEXT DEFAULT '[]',
      objective TEXT DEFAULT 'sales',
      targeting_json TEXT DEFAULT '{}',
      daily_budget REAL DEFAULT 1000,
      total_budget REAL DEFAULT 7000,
      duration_days INTEGER DEFAULT 7,
      start_date TEXT DEFAULT '',
      end_date TEXT DEFAULT '',
      status TEXT DEFAULT 'active',
      impressions INTEGER DEFAULT 0,
      reach INTEGER DEFAULT 0,
      clicks INTEGER DEFAULT 0,
      video_views INTEGER DEFAULT 0,
      add_to_cart INTEGER DEFAULT 0,
      orders_generated INTEGER DEFAULT 0,
      revenue_generated REAL DEFAULT 0,
      spent REAL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS ad_tracking_events (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT DEFAULT '',
      event_type TEXT NOT NULL,
      placement TEXT DEFAULT 'accueil',
      viewer_key TEXT NOT NULL,
      time_bucket TEXT NOT NULL,
      cost_fcfa REAL DEFAULT 0,
      revenue_fcfa REAL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(campaign_id, event_type, viewer_key, time_bucket)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ad_events_campaign ON ad_tracking_events(campaign_id, event_type, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS ad_daily_stats (
      campaign_id TEXT NOT NULL,
      day_key TEXT NOT NULL,
      impressions INTEGER DEFAULT 0,
      clicks INTEGER DEFAULT 0,
      add_to_cart INTEGER DEFAULT 0,
      cliptok_leads INTEGER DEFAULT 0,
      orders_count INTEGER DEFAULT 0,
      revenue_fcfa REAL DEFAULT 0,
      spent_fcfa REAL DEFAULT 0,
      PRIMARY KEY(campaign_id, day_key)
    )`,
  ];

  for (const sql of stmts) {
    await safeExec(db, sql);
  }

  // Colonnes avancées sur seller_ad_campaigns (vérifiées via PRAGMA pour zéro lenteur inutile)
  const pragmaRows = await safeAll(db, 'PRAGMA table_info(seller_ad_campaigns)');
  const existingCols = new Set(pragmaRows.map((r: any) => String(r?.name || '').toLowerCase()));
  const alterCols: Array<[string, string]> = [
    ['ad_format', "TEXT DEFAULT 'sponsored_product'"],
    ['target_scope', "TEXT DEFAULT 'selected_products'"],
    ['target_category', "TEXT DEFAULT ''"],
    ['billing_model', "TEXT DEFAULT 'pack_duration'"],
    ['plan_id', "TEXT DEFAULT ''"],
    ['target_impressions', 'INTEGER DEFAULT 0'],
    ['cpc_rate_fcfa', 'REAL DEFAULT 25'],
    ['cpm_rate_fcfa', 'REAL DEFAULT 500'],
    ['remaining_budget_fcfa', 'REAL DEFAULT 0'],
    ['gift_used_fcfa', 'REAL DEFAULT 0'],
    ['paid_used_fcfa', 'REAL DEFAULT 0'],
    ['payment_status', "TEXT DEFAULT 'paid'"],
    ['payment_reference', "TEXT DEFAULT ''"],
    ['approval_status', "TEXT DEFAULT 'pending_review'"],
    ['rejection_reason', "TEXT DEFAULT ''"],
    ['reviewed_by', "TEXT DEFAULT ''"],
    ['reviewed_at', "TEXT DEFAULT ''"],
    ['ai_review_score', 'REAL DEFAULT 0'],
    ['ai_review_notes', "TEXT DEFAULT ''"],
    ['creative_headline', "TEXT DEFAULT ''"],
    ['creative_subtitle', "TEXT DEFAULT ''"],
    ['creative_badge', "TEXT DEFAULT ''"],
    ['creative_cta', "TEXT DEFAULT ''"],
    ['creative_image_url', "TEXT DEFAULT ''"],
    ['creative_theme', "TEXT DEFAULT 'dark'"],
    ['creative_flash_theme', "TEXT DEFAULT ''"],
    ['creative_mode', "TEXT DEFAULT 'global'"],
    ['excluded_ids_json', "TEXT DEFAULT '[]'"],
    ['per_product_overrides_json', "TEXT DEFAULT '{}'"],
    ['flash_discount_pct', 'REAL DEFAULT 0'],
    ['flash_original_price', 'REAL DEFAULT 0'],
    ['flash_promo_price', 'REAL DEFAULT 0'],
    ['flash_end_at', "TEXT DEFAULT ''"],
    ['is_free_privileged_ad', 'INTEGER DEFAULT 0'],
    ['keywords_json', "TEXT DEFAULT '[]'"],
    ['cliptok_leads', 'INTEGER DEFAULT 0'],
    ['refunded_remaining_at', "TEXT DEFAULT ''"],
    ['updated_at', "TEXT DEFAULT CURRENT_TIMESTAMP"],
  ];

  for (const [col, def] of alterCols) {
    if (!existingCols.has(col)) {
      await safeExec(db, `ALTER TABLE seller_ad_campaigns ADD COLUMN ${col} ${def}`);
    }
  }

  const walPragma = await safeAll(db, 'PRAGMA table_info(seller_ad_wallets)');
  const walCols = new Set(walPragma.map((r: any) => String(r?.name || '').toLowerCase()));
  if (!walCols.has('is_free_ads_enabled')) {
    await safeExec(db, 'ALTER TABLE seller_ad_wallets ADD COLUMN is_free_ads_enabled INTEGER DEFAULT 0');
  }

  await safeExec(
    db,
    `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_live ON seller_ad_campaigns(approval_status, status, ad_format)`
  );
  await safeExec(
    db,
    `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_seller ON seller_ad_campaigns(seller_id, created_at DESC)`
  );
}

/**
 * Enregistre officiellement l'application StudyMarket dans `monetized_apps`
 * et crée les offres publicitaires par défaut dans `app_subscription_plans`
 * (sans jamais écraser les modifications personnalisées de l'Admin).
 */
export async function ensureStudyMarketAppSeeded(db: any): Promise<void> {
  if (!db) return;

  await safeExec(
    db,
    `INSERT OR IGNORE INTO monetized_apps (
      app_key, name, icon, description, is_paid, trial_days, grace_period_days, is_active, sort_order
    ) VALUES (
      'studymarket',
      'StudyMarket — Publicités & Boost',
      'SM',
      'Offres publicitaires et crédits Carte Pub Visa pour promouvoir vos produits, bannières carrousel, ventes flash et boutiques sur StudyMarket.',
      0,
      0,
      0,
      1,
      2
    )`
  );

  // Ne semer les offres par défaut que si aucun plan `studymarket` n'existe encore,
  // + garantir la présence du pack Campagne Globale (`sm_ad_global_7d`) sans écraser les modifs Admin
  const existingCount = await safeFirst(
    db,
    `SELECT COUNT(*) AS cnt FROM app_subscription_plans WHERE app_key = 'studymarket'`
  );
  const plansToSeed =
    Number(existingCount?.cnt || 0) === 0
      ? DEFAULT_STUDYMARKET_AD_PLANS
      : DEFAULT_STUDYMARKET_AD_PLANS.filter((p) => p.id === 'sm_ad_global_7d');

  for (const p of plansToSeed) {
    const conversions = {
      XOF: p.price,
      EUR: Math.round((p.price / 655.957) * 100) / 100,
      USD: Math.round((p.price / 610) * 100) / 100,
    };
    await safeExec(
      db,
      `INSERT OR IGNORE INTO app_subscription_plans (
        id, app_key, name, badge, description, price, primary_currency,
        currencies_enabled, currency_conversions, billing_mode, duration_days,
        is_auto_billing, allow_auto, allow_manual, is_infinite, features, is_active, sort_order
      ) VALUES (?, 'studymarket', ?, ?, ?, ?, 'XOF', ?, ?, ?, ?, 0, 0, 1, 0, ?, 1, ?)`,
      [
        p.id,
        p.name,
        p.badge,
        p.description,
        p.price,
        JSON.stringify(['XOF', 'EUR', 'USD']),
        JSON.stringify(conversions),
        p.billing_mode,
        p.duration_days,
        JSON.stringify(p.features),
        p.sort_order,
      ]
    );
  }
}

export async function readAdGlobalConfig(db: any): Promise<AdGlobalConfig> {
  await ensureStudyMarketAdTables(db);
  const row = await safeFirst(db, `SELECT * FROM ad_global_config WHERE id = 'default' LIMIT 1`);
  return {
    welcome_ad_credit_fcfa: Math.max(0, Number(row?.welcome_ad_credit_fcfa ?? 2000)),
    default_cpc_fcfa: Math.max(5, Number(row?.default_cpc_fcfa ?? 25)),
    default_cpm_fcfa: Math.max(50, Number(row?.default_cpm_fcfa ?? 500)),
    min_daily_budget_fcfa: Math.max(100, Number(row?.min_daily_budget_fcfa ?? 500)),
    max_daily_budget_fcfa: Math.max(1000, Number(row?.max_daily_budget_fcfa ?? 500000)),
    moderation_mode:
      row?.moderation_mode === 'ai_assisted'
        ? 'ai_assisted'
        : row?.moderation_mode === 'auto_verified'
        ? 'auto_verified'
        : 'manual',
    auto_approve_verified_shops: Number(row?.auto_approve_verified_shops ?? 0) === 1 ? 1 : 0,
    updated_at: String(row?.updated_at || ''),
  };
}

/**
 * Initialise la Carte Pub Visa d'un compte vendeur (strictement lié à `user_id`)
 * et attribue de façon atomique (1 seule fois à vie) le crédit cadeau de bienvenue défini par l'Admin
 * dès que le compte possède une boutique.
 */
export async function ensureSellerAdWallet(
  db: any,
  userId: string,
  options?: { grantWelcomeIfEligible?: boolean; sellerShopName?: string }
): Promise<any> {
  await ensureStudyMarketAdTables(db);
  const uid = String(userId || '').trim();
  if (!uid) return null;

  const last4 = computeCardLast4ForUser(uid);
  await safeExec(
    db,
    `INSERT OR IGNORE INTO seller_ad_wallets (
      user_id, card_bin, card_number_last4, gift_balance_fcfa, paid_balance_fcfa,
      reserved_balance_fcfa, total_gifted_fcfa, total_recharged_fcfa, total_spent_fcfa,
      welcome_credit_granted, preferred_currency
    ) VALUES (?, '4532', ?, 0, 0, 0, 0, 0, 0, 0, 'XOF')`,
    [uid, last4]
  );

  let wallet = await safeFirst(db, `SELECT * FROM seller_ad_wallets WHERE user_id = ? LIMIT 1`, [uid]);

  // Vérifier l'attribution atomique du crédit cadeau de bienvenue pour toute boutique créée
  if (options?.grantWelcomeIfEligible && wallet && Number(wallet.welcome_credit_granted || 0) === 0) {
    const shopRow = await safeFirst(db, `SELECT user_id, shop_name FROM shop_profiles WHERE user_id = ? LIMIT 1`, [uid]);
    if (shopRow || options?.sellerShopName) {
      const cfg = await readAdGlobalConfig(db);
      const giftAmount = Math.max(0, Math.round(cfg.welcome_ad_credit_fcfa));
      const nowIso = new Date().toISOString();
      if (giftAmount > 0) {
        // Verrou SQL atomique : impossible d'attribuer le cadeau deux fois même en requêtes concurrentes
        const grantRes = await safeExec(
          db,
          `UPDATE seller_ad_wallets
           SET gift_balance_fcfa = gift_balance_fcfa + ?,
               total_gifted_fcfa = total_gifted_fcfa + ?,
               welcome_credit_granted = 1,
               welcome_credit_granted_at = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND COALESCE(welcome_credit_granted, 0) = 0`,
          [giftAmount, giftAmount, nowIso, uid]
        );
        if (Number(grantRes?.meta?.changes || 0) === 1) {
          await safeExec(
            db,
            `INSERT INTO seller_ad_wallet_ledger (
              id, user_id, seller_id, entry_type, amount_fcfa, balance_type, note
            ) VALUES (?, ?, ?, 'welcome_gift', ?, 'gift', ?)`,
            [
              `adled_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              uid,
              uid,
              giftAmount,
              `Crédit publicitaire de bienvenue offert à l’ouverture de votre boutique (${giftAmount.toLocaleString('fr-FR')} FCFA).`,
            ]
          );
          wallet = await safeFirst(db, `SELECT * FROM seller_ad_wallets WHERE user_id = ? LIMIT 1`, [uid]);
        }
      }
    }
  }

  return wallet;
}

/**
 * Recalcule exactement le solde engagé (`reserved_balance_fcfa`) d'une Carte Pub Visa
 * à partir des campagnes actives / en attente réelles en base.
 */
export async function syncWalletReservedBalance(db: any, userId: string): Promise<void> {
  const uid = String(userId || '').trim();
  if (!uid) return;
  const row = await safeFirst(
    db,
    `SELECT COALESCE(SUM(CASE WHEN remaining_budget_fcfa > 0 THEN remaining_budget_fcfa ELSE 0 END), 0) AS active_reserved
     FROM seller_ad_campaigns
     WHERE seller_id = ?
       AND COALESCE(payment_status, 'paid') = 'paid'
       AND status IN ('active', 'paused')
       AND COALESCE(approval_status, 'pending_review') IN ('pending_review', 'approved')`,
    [uid]
  );
  const reserved = Math.max(0, Math.round((Number(row?.active_reserved || 0) + Number.EPSILON) * 100) / 100);
  await safeExec(
    db,
    `UPDATE seller_ad_wallets SET reserved_balance_fcfa = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
    [reserved, uid]
  );
}

/**
 * Débite atomiquement la Carte Pub Visa (Crédit Cadeau d'abord, puis Crédit Payé).
 * Retourne `ok: false` si le solde est insuffisant (anti-double-dépense garanti au niveau SQL).
 */
export async function debitSellerAdWalletForCampaign(
  db: any,
  params: { userId: string; amountFcfa: number; campaignId: string; note: string }
): Promise<{ ok: boolean; giftUsed: number; paidUsed: number; error?: string }> {
  const uid = String(params.userId || '').trim();
  const amount = Math.max(0, Math.round(Number(params.amountFcfa || 0)));
  if (!uid || amount <= 0) {
    return { ok: false, giftUsed: 0, paidUsed: 0, error: 'Montant publicitaire invalide.' };
  }

  const wallet = await ensureSellerAdWallet(db, uid, { grantWelcomeIfEligible: true });
  const availGift = Math.max(0, Number(wallet?.gift_balance_fcfa || 0));
  const availPaid = Math.max(0, Number(wallet?.paid_balance_fcfa || 0));
  if (availGift + availPaid < amount) {
    return {
      ok: false,
      giftUsed: 0,
      paidUsed: 0,
      error: `Solde insuffisant sur votre Carte Pub (${Math.floor(availGift + availPaid).toLocaleString('fr-FR')} FCFA disponibles pour ${amount.toLocaleString('fr-FR')} FCFA requis).`,
    };
  }

  const giftUsed = Math.min(availGift, amount);
  const paidUsed = Math.max(0, amount - giftUsed);

  const debitRes = await safeExec(
    db,
    `UPDATE seller_ad_wallets
     SET gift_balance_fcfa = gift_balance_fcfa - ?,
         paid_balance_fcfa = paid_balance_fcfa - ?,
         reserved_balance_fcfa = reserved_balance_fcfa + ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?
       AND gift_balance_fcfa >= ?
       AND paid_balance_fcfa >= ?`,
    [giftUsed, paidUsed, amount, uid, giftUsed, paidUsed]
  );

  if (Number(debitRes?.meta?.changes || 0) !== 1) {
    return {
      ok: false,
      giftUsed: 0,
      paidUsed: 0,
      error: 'Opération interrompue (solde modifié simultanément). Veuillez actualiser et réessayer.',
    };
  }

  const balanceType = giftUsed > 0 && paidUsed > 0 ? 'mixed' : giftUsed > 0 ? 'gift' : 'paid';
  await safeExec(
    db,
    `INSERT INTO seller_ad_wallet_ledger (
      id, user_id, seller_id, entry_type, amount_fcfa, balance_type, campaign_id, note
    ) VALUES (?, ?, ?, 'campaign_lock', ?, ?, ?, ?)`,
    [
      `adled_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      uid,
      uid,
      -amount,
      balanceType,
      params.campaignId,
      cleanAdText(params.note, 260),
    ]
  );

  return { ok: true, giftUsed, paidUsed };
}

/**
 * Rembourse de façon strictement atomique (1 seule fois maximum) le budget non consommé
 * d'une campagne (refus Admin, arrêt manuel, ou fin de période CPC/CPM avec reliquat).
 */
export async function refundUnusedCampaignBudget(
  db: any,
  campaignId: string,
  reason: string
): Promise<{ refunded: number; giftRefunded: number; paidRefunded: number }> {
  const cid = String(campaignId || '').trim();
  if (!cid) return { refunded: 0, giftRefunded: 0, paidRefunded: 0 };

  const camp = await safeFirst(db, `SELECT * FROM seller_ad_campaigns WHERE id = ? LIMIT 1`, [cid]);
  if (!camp || String(camp.refunded_remaining_at || '').trim() !== '') {
    return { refunded: 0, giftRefunded: 0, paidRefunded: 0 };
  }
  if (String(camp.payment_status || '') !== 'paid') {
    return { refunded: 0, giftRefunded: 0, paidRefunded: 0 };
  }

  const totalBudget = Math.max(0, Number(camp.total_budget || 0));
  const spent = Math.max(0, Number(camp.spent || 0));
  const remaining = Math.max(
    0,
    Math.min(totalBudget, Math.round(Number(camp.remaining_budget_fcfa ?? Math.max(0, totalBudget - spent))))
  );
  if (remaining <= 0) {
    await safeExec(
      db,
      `UPDATE seller_ad_campaigns SET remaining_budget_fcfa = 0, refunded_remaining_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [new Date().toISOString(), cid]
    );
    await syncWalletReservedBalance(db, String(camp.seller_id));
    return { refunded: 0, giftRefunded: 0, paidRefunded: 0 };
  }

  const nowIso = new Date().toISOString();
  // Verrou atomique anti-double-remboursement
  const lockRes = await safeExec(
    db,
    `UPDATE seller_ad_campaigns
     SET remaining_budget_fcfa = 0,
         refunded_remaining_at = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND COALESCE(refunded_remaining_at, '') = ''`,
    [nowIso, cid]
  );
  if (Number(lockRes?.meta?.changes || 0) !== 1) {
    return { refunded: 0, giftRefunded: 0, paidRefunded: 0 };
  }

  // Répartition proportionnelle exacte entre crédit cadeau et crédit payé
  const giftOrig = Math.max(0, Number(camp.gift_used_fcfa || 0));
  const paidOrig = Math.max(0, Number(camp.paid_used_fcfa || 0));
  const sumOrig = giftOrig + paidOrig;
  let giftRefunded = 0;
  let paidRefunded = remaining;
  if (sumOrig > 0) {
    // Rembourser d'abord la part payée réelle puis la part cadeau (favorable au vendeur, sans jamais dépasser l'apport initial)
    paidRefunded = Math.min(paidOrig, remaining);
    giftRefunded = Math.min(giftOrig, Math.max(0, remaining - paidRefunded));
  }

  const uid = String(camp.seller_id);
  await ensureSellerAdWallet(db, uid);
  await safeExec(
    db,
    `UPDATE seller_ad_wallets
     SET gift_balance_fcfa = gift_balance_fcfa + ?,
         paid_balance_fcfa = paid_balance_fcfa + ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?`,
    [giftRefunded, paidRefunded, uid]
  );

  await safeExec(
    db,
    `INSERT INTO seller_ad_wallet_ledger (
      id, user_id, seller_id, entry_type, amount_fcfa, balance_type, campaign_id, note
    ) VALUES (?, ?, ?, 'campaign_refund', ?, ?, ?, ?)`,
    [
      `adled_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      uid,
      uid,
      remaining,
      giftRefunded > 0 && paidRefunded > 0 ? 'mixed' : giftRefunded > 0 ? 'gift' : 'paid',
      cid,
      cleanAdText(reason || `Retour du solde non consommé (${remaining.toLocaleString('fr-FR')} FCFA) sur la Carte Pub.`, 260),
    ]
  );

  await syncWalletReservedBalance(db, uid);
  return { refunded: remaining, giftRefunded, paidRefunded };
}

/**
 * Crédite la Carte Pub Visa d'un utilisateur suite à un paiement Paystack vérifié côté serveur
 * (idempotent via `payment_reference`), et active automatiquement la campagne en attente si `campaignId` est lié.
 */
export async function creditSellerAdWalletFromPaystack(
  db: any,
  params: {
    userId: string;
    amountFcfa: number;
    reference: string;
    planId?: string;
    planName?: string;
    campaignId?: string;
  }
): Promise<{ credited: number; campaignActivated: boolean; alreadyProcessed: boolean }> {
  await ensureStudyMarketAdTables(db);
  const uid = String(params.userId || '').trim();
  const ref = String(params.reference || '').trim();
  const amount = Math.max(0, Math.round(Number(params.amountFcfa || 0)));
  if (!uid || !ref || amount <= 0) {
    return { credited: 0, campaignActivated: false, alreadyProcessed: false };
  }

  // Idempotence stricte sur la référence Paystack
  const existingLedger = await safeFirst(
    db,
    `SELECT id FROM seller_ad_wallet_ledger WHERE payment_reference = ? AND entry_type = 'paystack_topup' LIMIT 1`,
    [ref]
  );
  if (existingLedger) {
    return { credited: 0, campaignActivated: false, alreadyProcessed: true };
  }

  await ensureSellerAdWallet(db, uid, { grantWelcomeIfEligible: true });

  await safeExec(
    db,
    `UPDATE seller_ad_wallets
     SET paid_balance_fcfa = paid_balance_fcfa + ?,
         total_recharged_fcfa = total_recharged_fcfa + ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?`,
    [amount, amount, uid]
  );

  await safeExec(
    db,
    `INSERT INTO seller_ad_wallet_ledger (
      id, user_id, seller_id, entry_type, amount_fcfa, balance_type, campaign_id, payment_reference, note
    ) VALUES (?, ?, ?, 'paystack_topup', ?, 'paid', ?, ?, ?)`,
    [
      `adled_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      uid,
      uid,
      amount,
      String(params.campaignId || ''),
      ref,
      cleanAdText(
        params.planName
          ? `Paiement Paystack vérifié — ${params.planName} (+${amount.toLocaleString('fr-FR')} FCFA)`
          : `Recharge Carte Pub Visa via Paystack (+${amount.toLocaleString('fr-FR')} FCFA)`,
        260
      ),
    ]
  );

  let campaignActivated = false;
  const linkedCampId = String(params.campaignId || '').trim();
  if (linkedCampId) {
    const camp = await safeFirst(
      db,
      `SELECT * FROM seller_ad_campaigns WHERE id = ? AND seller_id = ? AND payment_status = 'pending_payment' LIMIT 1`,
      [linkedCampId, uid]
    );
    if (camp) {
      const needed = Math.max(0, Math.round(Number(camp.total_budget || amount)));
      const debit = await debitSellerAdWalletForCampaign(db, {
        userId: uid,
        amountFcfa: needed,
        campaignId: linkedCampId,
        note: `Financement campagne « ${camp.name} » (${needed.toLocaleString('fr-FR')} FCFA)`,
      });
      if (debit.ok) {
        const cfg = await readAdGlobalConfig(db);
        const shopRow = await safeFirst(db, `SELECT is_verified FROM shop_profiles WHERE user_id = ? LIMIT 1`, [uid]);
        const autoApprove =
          cfg.moderation_mode === 'auto_verified' &&
          cfg.auto_approve_verified_shops === 1 &&
          Number(shopRow?.is_verified || 0) === 1;
        const nextApproval = autoApprove ? 'approved' : 'pending_review';
        await safeExec(
          db,
          `UPDATE seller_ad_campaigns
           SET payment_status = 'paid',
               payment_reference = ?,
               approval_status = ?,
               status = 'active',
               remaining_budget_fcfa = ?,
               gift_used_fcfa = ?,
               paid_used_fcfa = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND seller_id = ?`,
          [ref, nextApproval, needed, debit.giftUsed, debit.paidUsed, linkedCampId, uid]
        );
        await syncWalletReservedBalance(db, uid);
        if (autoApprove) {
          await syncProductBoostFlagsForSeller(db, uid);
        }
        campaignActivated = true;
      }
    }
  }

  return { credited: amount, campaignActivated, alreadyProcessed: false };
}

/**
 * Résout tous les IDs produits ciblés par une campagne (selon sa portée :
 * `selected_products`, `all_shop_products`, `category`, ou `shop`).
 */
export async function resolveCampaignProductIds(db: any, camp: any): Promise<string[]> {
  const scope = String(camp.target_scope || 'selected_products');
  const sellerId = String(camp.seller_id || '');
  if (!sellerId) return [];

  const excludedSet = new Set(
    parseJsonSafe<string[]>(camp.excluded_ids_json, [])
      .map((x) => String(x || '').trim())
      .filter(Boolean)
  );

  let rawIds: string[] = [];
  if (scope === 'selected_products') {
    rawIds = parseJsonSafe<string[]>(camp.target_ids_json, []).map((x) => String(x || '').trim()).filter(Boolean);
  } else if (scope === 'all_shop_products') {
    const rows = await safeAll(
      db,
      `SELECT id FROM products
       WHERE seller_id = ?
         AND COALESCE(status, 'published') = 'published'
         AND COALESCE(visibility, 'public') = 'public'
         AND COALESCE(moderation_status, 'active') = 'active'
         AND COALESCE(stock_qty, 1) > 0
       ORDER BY created_at DESC LIMIT 200`,
      [sellerId]
    );
    rawIds = rows.map((r: any) => String(r.id));
  } else if (scope === 'category') {
    const cat = String(camp.target_category || '').trim().toLowerCase();
    if (!cat) return [];
    const rows = await safeAll(
      db,
      `SELECT id FROM products
       WHERE seller_id = ?
         AND COALESCE(status, 'published') = 'published'
         AND COALESCE(visibility, 'public') = 'public'
         AND COALESCE(moderation_status, 'active') = 'active'
         AND COALESCE(stock_qty, 1) > 0
         AND (
           LOWER(COALESCE(category, '')) LIKE ?
           OR LOWER(COALESCE(subcategory, '')) LIKE ?
           OR LOWER(COALESCE(categories_json, '')) LIKE ?
         )
       ORDER BY created_at DESC LIMIT 200`,
      [sellerId, `%${cat}%`, `%${cat}%`, `%${cat}%`]
    );
    rawIds = rows.map((r: any) => String(r.id));
  } else {
    return [];
  }

  if (excludedSet.size === 0) return rawIds;
  return rawIds.filter((id) => !excludedSet.has(id));
}

/**
 * Synchronise le drapeau `products.is_boosted` pour tous les produits d'un vendeur
 * en fonction uniquement de ses campagnes approuvées et actives en cours.
 */
export async function syncProductBoostFlagsForSeller(db: any, sellerId: string): Promise<void> {
  const sid = String(sellerId || '').trim();
  if (!sid) return;

  const activeCamps = await safeAll(
    db,
    `SELECT * FROM seller_ad_campaigns
     WHERE seller_id = ?
       AND status = 'active'
       AND COALESCE(approval_status, 'pending_review') = 'approved'
       AND COALESCE(payment_status, 'paid') = 'paid'`,
    [sid]
  );

  // Remettre à 0 tous les produits du vendeur avant d'appliquer les campagnes réellement actives
  await safeExec(
    db,
    `UPDATE products SET is_boosted = 0, boost_formula = '', boost_end_date = '' WHERE seller_id = ?`,
    [sid]
  );

  const boostedMap = new Map<string, { formula: string; endDate: string }>();
  for (const camp of activeCamps) {
    if (String(camp.ad_format || '') === 'featured_shop' && String(camp.target_scope || '') === 'shop') {
      continue;
    }
    const pids = await resolveCampaignProductIds(db, camp);
    const formula = String(camp.ad_format || 'sponsored_product');
    const endDate = String(camp.end_date || '');
    for (const pid of pids) {
      boostedMap.set(pid, { formula, endDate });
    }
  }

  for (const [pid, meta] of boostedMap.entries()) {
    await safeExec(
      db,
      `UPDATE products SET is_boosted = 1, boost_formula = ?, boost_end_date = ? WHERE id = ? AND seller_id = ?`,
      [meta.formula, meta.endDate, pid, sid]
    );
  }
}

/**
 * Réconcilie les consommations progressives (durée, vues, CPC/CPM),
 * termine automatiquement les campagnes expirées ou épuisées, met en pause si rupture de stock,
 * et met à jour le solde engagé sur la Carte Pub Visa.
 */
export async function reconcileAndSyncAdCampaigns(db: any, sellerId?: string): Promise<void> {
  await ensureStudyMarketAdTables(db);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const whereSeller = sellerId ? ` AND seller_id = ?` : '';
  const params = sellerId ? [sellerId] : [];
  const rows = await safeAll(
    db,
    `SELECT * FROM seller_ad_campaigns
     WHERE status = 'active'
       AND COALESCE(approval_status, 'pending_review') = 'approved'
       AND COALESCE(payment_status, 'paid') = 'paid'${whereSeller}`,
    params
  );

  const touchedSellers = new Set<string>();

  for (const camp of rows) {
    const cid = String(camp.id);
    const sid = String(camp.seller_id);
    const isFreePriv = Number(camp.is_free_privileged_ad || 0) === 1;
    const totalBudget = Math.max(0, Number(camp.total_budget || 0));
    const billingModel = String(camp.billing_model || 'pack_duration');
    const startMs = Date.parse(String(camp.start_date || camp.created_at || nowIso));
    const rawEnd = String(camp.flash_end_at || camp.end_date || '').trim();
    const endMs = rawEnd ? Date.parse(rawEnd.length <= 10 ? `${rawEnd}T23:59:59Z` : rawEnd) : NaN;
    const isExpiredByDate = Number.isFinite(endMs) && nowMs >= endMs;

    let nextSpent = Math.max(0, Number(camp.spent || 0));
    let nextRemaining = Math.max(0, Number(camp.remaining_budget_fcfa ?? Math.max(0, totalBudget - nextSpent)));
    let shouldComplete = false;

    if (isFreePriv) {
      // Compte privilège pubs gratuites (0 FCFA) : expire uniquement par la date/heure de fin (ou plafond vues)
      nextSpent = 0;
      nextRemaining = 0;
      const reachedFreeViews =
        billingModel === 'pack_views' && Number(camp.target_impressions || 0) > 0 && Number(camp.impressions || 0) >= Number(camp.target_impressions);
      if (isExpiredByDate || reachedFreeViews) {
        shouldComplete = true;
      }
    } else if (billingModel === 'pack_duration') {
      if (isExpiredByDate) {
        nextSpent = totalBudget;
        nextRemaining = 0;
        shouldComplete = true;
      } else if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
        const elapsedRatio = Math.max(0, Math.min(1, (nowMs - startMs) / (endMs - startMs)));
        nextSpent = Math.round(totalBudget * elapsedRatio);
        nextRemaining = Math.max(0, totalBudget - nextSpent);
      }
    } else if (billingModel === 'pack_views') {
      const targetImp = Math.max(1, Number(camp.target_impressions || 1000));
      const curImp = Math.max(0, Number(camp.impressions || 0));
      const ratio = Math.min(1, curImp / targetImp);
      nextSpent = Math.round(totalBudget * ratio);
      nextRemaining = Math.max(0, totalBudget - nextSpent);
      if (curImp >= targetImp || isExpiredByDate) {
        if (curImp >= targetImp) {
          nextSpent = totalBudget;
          nextRemaining = 0;
        }
        shouldComplete = true;
      }
    } else {
      // CPC / CPM : le coût est déduit à chaque clic/impression réel
      nextRemaining = Math.max(0, Math.round((totalBudget - nextSpent) * 100) / 100);
      if (nextRemaining <= 0 || isExpiredByDate) {
        shouldComplete = true;
      }
    }

    const prevSpent = Number(camp.spent || 0);
    const spentDelta = Math.max(0, nextSpent - prevSpent);

    if (shouldComplete) {
      await safeExec(
        db,
        `UPDATE seller_ad_campaigns
         SET status = 'completed',
             spent = ?,
             remaining_budget_fcfa = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nextSpent, nextRemaining, cid]
      );
      if (spentDelta > 0) {
        await safeExec(
          db,
          `UPDATE seller_ad_wallets SET total_spent_fcfa = total_spent_fcfa + ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
          [spentDelta, sid]
        );
      }
      // Si c'était du CPC/CPM ou pack vues expiré avec reliquat non dépensé, restituer le reliquat sur la Carte Pub !
      if (nextRemaining > 0 && (billingModel === 'cpc' || billingModel === 'cpm' || billingModel === 'pack_views')) {
        await refundUnusedCampaignBudget(
          db,
          cid,
          `Fin de campagne « ${camp.name} » : restitution du budget non consommé (${Math.round(nextRemaining).toLocaleString('fr-FR')} FCFA).`
        );
      }
      touchedSellers.add(sid);
    } else if (Math.abs(nextSpent - prevSpent) >= 1 || Math.abs(nextRemaining - Number(camp.remaining_budget_fcfa || 0)) >= 1) {
      await safeExec(
        db,
        `UPDATE seller_ad_campaigns
         SET spent = ?,
             remaining_budget_fcfa = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nextSpent, nextRemaining, cid]
      );
      if (spentDelta > 0) {
        await safeExec(
          db,
          `UPDATE seller_ad_wallets SET total_spent_fcfa = total_spent_fcfa + ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
          [spentDelta, sid]
        );
      }
      touchedSellers.add(sid);
    }

    // Pause automatique si tous les produits ciblés sont en rupture de stock
    if (!shouldComplete && String(camp.target_scope || '') === 'selected_products') {
      const pids = parseJsonSafe<string[]>(camp.target_ids_json, []).filter(Boolean);
      if (pids.length > 0) {
        const placeholders = pids.map(() => '?').join(',');
        const inStockRow = await safeFirst(
          db,
          `SELECT COUNT(*) AS cnt FROM products WHERE seller_id = ? AND id IN (${placeholders}) AND COALESCE(stock_qty, 0) > 0`,
          [sid, ...pids]
        );
        if (Number(inStockRow?.cnt || 0) === 0) {
          await safeExec(
            db,
            `UPDATE seller_ad_campaigns SET status = 'paused', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [cid]
          );
          touchedSellers.add(sid);
        }
      }
    }
  }

  for (const sid of touchedSellers) {
    await syncWalletReservedBalance(db, sid);
    await syncProductBoostFlagsForSeller(db, sid);
  }

  // Expirer automatiquement les Offres Flash gratuites (seller_promotions) arrivées à échéance
  const expiredFlashRows = await safeAll(
    db,
    `SELECT id, seller_id FROM seller_promotions
     WHERE promo_type = 'flash_sale' AND status = 'active' AND COALESCE(end_date, '') != ''${whereSeller}`,
    params
  );
  const expiredFlashSellers = new Set<string>();
  for (const fp of expiredFlashRows) {
    const rawEnd = String(fp.end_date || '').trim();
    const fpEndMs = Date.parse(rawEnd.length <= 10 ? `${rawEnd}T23:59:59Z` : rawEnd);
    if (Number.isFinite(fpEndMs) && nowMs >= fpEndMs) {
      await safeExec(db, `UPDATE seller_promotions SET status = 'ended' WHERE id = ?`, [fp.id]);
      expiredFlashSellers.add(String(fp.seller_id));
    }
  }
  for (const sid of expiredFlashSellers) {
    await syncSellerFlashSaleProducts(db, sid);
  }
}

/**
 * Applique ou rétablit les vrais prix promo sur `products` à partir des Offres Flash actives (`seller_promotions`).
 */
export async function syncSellerFlashSaleProducts(db: any, sellerId: string): Promise<void> {
  const sid = String(sellerId || '').trim();
  if (!sid) return;
  const nowMs = Date.now();
  const flashPromos = await safeAll(
    db,
    `SELECT * FROM seller_promotions WHERE seller_id = ? AND promo_type = 'flash_sale' ORDER BY created_at DESC`,
    [sid]
  );

  // Trouver les produits concernés par au moins une offre flash de ce vendeur
  const allAffectedPids = new Set<string>();
  const activeByPid = new Map<string, { promo: any; startIso: string; endIso: string }>();

  for (const fp of flashPromos) {
    const pids = parseJsonSafe<string[]>(fp.product_ids_json, []).filter(Boolean);
    pids.forEach((id) => allAffectedPids.add(id));
    if (String(fp.status || '') !== 'active') continue;
    const rawStart = String(fp.start_date || '').trim();
    const rawEnd = String(fp.end_date || '').trim();
    const startMs = rawStart ? Date.parse(rawStart.length <= 10 ? `${rawStart}T00:00:00Z` : rawStart) : 0;
    const endMs = rawEnd ? Date.parse(rawEnd.length <= 10 ? `${rawEnd}T23:59:59Z` : rawEnd) : NaN;
    if (Number.isFinite(startMs) && nowMs < startMs) continue;
    if (Number.isFinite(endMs) && nowMs >= endMs) continue;
    const startIso = Number.isFinite(startMs) && startMs > 0 ? new Date(startMs).toISOString() : new Date().toISOString();
    const endIso = Number.isFinite(endMs) ? new Date(endMs).toISOString() : '';
    for (const pid of pids) {
      if (!activeByPid.has(pid)) {
        activeByPid.set(pid, { promo: fp, startIso, endIso });
      }
    }
  }

  for (const pid of allAffectedPids) {
    const prod = await safeFirst(db, `SELECT id, price, compare_at_price, promo_price FROM products WHERE id = ? AND seller_id = ? LIMIT 1`, [pid, sid]);
    if (!prod) continue;
    const baseNum = (() => {
      const cleaned = String(prod.price || '0').replace(/[^0-9.,]/g, '').replace(',', '.');
      const n = parseFloat(cleaned);
      return Number.isFinite(n) && n > 0 ? n : 0;
    })();
    const active = activeByPid.get(pid);
    if (active && baseNum > 0) {
      const dType = String(active.promo.discount_type || 'percent');
      const dVal = Math.max(0, Number(active.promo.discount_value || 0));
      const promoNum =
        dType === 'fixed'
          ? Math.max(100, Math.round(baseNum - dVal))
          : Math.max(100, Math.round(baseNum * (1 - Math.min(90, dVal) / 100)));
      if (promoNum > 0 && promoNum < baseNum) {
        const pct = Math.max(1, Math.min(95, Math.round(((baseNum - promoNum) / baseNum) * 100)));
        await safeExec(
          db,
          `UPDATE products
           SET promo_price = ?, promo_start = ?, promo_end = ?, compare_at_price = ?, discount_pct = ?
           WHERE id = ? AND seller_id = ?`,
          [promoNum, active.startIso, active.endIso, baseNum, pct, pid, sid]
        );
      }
    } else {
      // Fin d'offre flash : rétablir proprement le prix normal
      await safeExec(
        db,
        `UPDATE products
         SET promo_price = 0, promo_start = '', promo_end = '', discount_pct = 0
         WHERE id = ? AND seller_id = ?`,
        [pid, sid]
      );
    }
  }
}

/**
 * Retourne toutes les publicités approuvées & actives prêtes à être diffusées en direct sur StudyMarket.
 */
export interface ActiveAdsContext {
  userId?: string | null;
  seed?: string | null;
  category?: string | null;
  query?: string | null;
}

async function loadAdPacingAndFrequencyMaps(
  db: any,
  userId?: string | null
): Promise<{
  spentTodayByCampaign: Map<string, number>;
  userImpsByCampaign: Map<string, number>;
  userClickedCampaigns: Set<string>;
  cardImpressions72h: Map<string, AdCardSeenRecord>;
}> {
  const todayKey = new Date().toISOString().slice(0, 10);
  const spentTodayByCampaign = new Map<string, number>();
  const userImpsByCampaign = new Map<string, number>();
  const userClickedCampaigns = new Set<string>();
  const cardImpressions72h = new Map<string, AdCardSeenRecord>();

  const hasRealUser = Boolean(userId && userId !== 'default-user' && userId !== 'anonymous');
  const [dailyRows, userEventRows, userCardRows] = await Promise.all([
    safeAll(
      db,
      `SELECT campaign_id, COALESCE(spent_fcfa, 0) AS spent_fcfa
       FROM ad_daily_stats
       WHERE day_key = ?`,
      [todayKey]
    ),
    hasRealUser
      ? safeAll(
          db,
          `SELECT campaign_id, event_type, COUNT(*) AS cnt
           FROM ad_tracking_events
           WHERE (viewer_key = ? OR viewer_key = ?)
             AND datetime(created_at) >= datetime('now', '-24 hours')
           GROUP BY campaign_id, event_type`,
          [String(userId), `u:${String(userId)}`]
        )
      : Promise.resolve([]),
    hasRealUser
      ? safeAll(
          db,
          `SELECT campaign_id, COALESCE(product_id, '') AS product_id, event_type,
                  COUNT(*) AS cnt, MAX(created_at) AS last_seen
           FROM ad_tracking_events
           WHERE (viewer_key = ? OR viewer_key = ?)
             AND datetime(created_at) >= datetime('now', '-72 hours')
           GROUP BY campaign_id, COALESCE(product_id, ''), event_type`,
          [String(userId), `u:${String(userId)}`]
        )
      : Promise.resolve([]),
  ]);

  for (const r of dailyRows) {
    const cid = String(r?.campaign_id || '');
    if (cid) spentTodayByCampaign.set(cid, Math.max(0, Number(r?.spent_fcfa || 0)));
  }
  for (const ev of userEventRows) {
    const cid = String(ev?.campaign_id || '');
    const evType = String(ev?.event_type || '');
    const cnt = Math.max(0, Number(ev?.cnt || 0));
    if (!cid) continue;
    if (evType === 'impression') {
      userImpsByCampaign.set(cid, (userImpsByCampaign.get(cid) || 0) + cnt);
    } else if (evType === 'click' || evType === 'add_to_cart') {
      userClickedCampaigns.add(cid);
    }
  }
  for (const cr of userCardRows) {
    const cid = String(cr?.campaign_id || '');
    const pid = String(cr?.product_id || '');
    if (!cid) continue;
    const key = `${cid}:${pid || cid}`;
    const evType = String(cr?.event_type || '');
    const cnt = Math.max(0, Number(cr?.cnt || 0));
    const parsedMs = cr?.last_seen ? Date.parse(String(cr.last_seen).includes('T') ? String(cr.last_seen) : `${String(cr.last_seen)}Z`) : 0;
    const prev = cardImpressions72h.get(key) || { count: 0, lastSeenMs: 0, clicked: false };
    if (evType === 'impression') {
      prev.count += cnt;
      if (Number.isFinite(parsedMs) && parsedMs > prev.lastSeenMs) prev.lastSeenMs = parsedMs;
    } else if (evType === 'click' || evType === 'add_to_cart') {
      prev.clicked = true;
    }
    cardImpressions72h.set(key, prev);
  }

  return { spentTodayByCampaign, userImpsByCampaign, userClickedCampaigns, cardImpressions72h };
}

/**
 * Résout les candidats sponsorisés (sponsored_product / flash_deal) actifs pour
 * injection native côté serveur dans GET /api/products (positions 2, 7, 13, 19…).
 */
export async function getEligibleSponsoredProductCandidates(
  db: any,
  productById: Map<string, any>,
  userId?: string | null
): Promise<SponsoredCampaignCandidate[]> {
  if (productById.size === 0) return [];
  await reconcileAndSyncAdCampaigns(db);

  const [activeRows, pacing] = await Promise.all([
    safeAll(
      db,
      `SELECT c.*
       FROM seller_ad_campaigns c
       LEFT JOIN shop_profiles sp ON sp.user_id = c.seller_id
       LEFT JOIN user_moderation_restrictions umr ON umr.user_id = c.seller_id
       WHERE c.status = 'active'
         AND COALESCE(c.approval_status, 'pending_review') = 'approved'
         AND COALESCE(c.payment_status, 'paid') = 'paid'
         AND COALESCE(c.ad_format, 'sponsored_product') IN ('sponsored_product', 'flash_deal', 'global_campaign')
         AND COALESCE(sp.is_blocked, 0) = 0
         AND COALESCE(umr.shop_blocked, 0) = 0
       ORDER BY COALESCE(c.is_free_privileged_ad, 0) ASC, c.daily_budget DESC, c.created_at DESC
       LIMIT 60`
    ),
    loadAdPacingAndFrequencyMaps(db, userId),
  ]);

  const candidates: SponsoredCampaignCandidate[] = [];
  for (const camp of activeRows) {
    const cid = String(camp.id);
    const sid = String(camp.seller_id);
    const adFormat = String(camp.ad_format || 'sponsored_product');
    const isFreePriv = Number(camp.is_free_privileged_ad || 0) === 1;
    const priorityRank = isFreePriv ? 1 : 0;
    const badge =
      cleanAdText(camp.creative_badge, 32) ||
      (adFormat === 'flash_deal' ? 'OFFRE FLASH' : adFormat === 'global_campaign' ? 'À LA UNE' : 'Sponsorisé');
    const keywords = parseJsonSafe<string[]>(camp.keywords_json, []);
    const targetCategory = String(camp.target_category || '');
    const productIds = await resolveCampaignProductIds(db, camp);
    const spentToday = pacing.spentTodayByCampaign.get(cid) || 0;
    const recentUserImpressions = pacing.userImpsByCampaign.get(cid) || 0;
    const recentUserClicked = pacing.userClickedCampaigns.has(cid);

    for (const pid of productIds) {
      const prod = productById.get(String(pid));
      if (!prod) continue;
      candidates.push({
        product: prod,
        campaignId: cid,
        sellerId: sid,
        adFormat,
        badge,
        priorityRank,
        isFreePrivileged: isFreePriv,
        dailyBudget: Math.max(0, Number(camp.daily_budget || 0)),
        spentToday,
        billingModel: String(camp.billing_model || 'pack_duration'),
        impressions: Math.max(0, Number(camp.impressions || 0)),
        clicks: Math.max(0, Number(camp.clicks || 0)),
        targetCategory,
        keywords,
        targetingJson: String(camp.targeting_json || '{}'),
        recentUserImpressions,
        recentUserClicked,
        flashEndAt: String(camp.flash_end_at || camp.end_date || ''),
        flashDiscountPct: Math.max(0, Number(camp.flash_discount_pct || 0)),
      });
    }
  }

  return candidates;
}

/**
 * Retourne les publicités actives personnalisées (AdRank + Pacing + Frequency Cap + Rotation)
 */
export async function getActiveStudyMarketAds(
  db: any,
  context: ActiveAdsContext = {}
): Promise<{
  sponsoredProducts: Record<
    string,
    {
      campaignId: string;
      sellerId: string;
      adFormat: string;
      badge: string;
      headline?: string;
      subtitle?: string;
      cta?: string;
      theme?: string;
      imageUrl?: string;
      creativeMode?: AdCreativeMode;
      keywords: string[];
      targetCategory: string;
      priorityRank: number;
      isFreePrivileged: boolean;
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
    endAt: string;
    flashDiscountPct: number;
    flashOriginalPrice: number;
    flashPromoPrice: number;
    isFreePrivileged: boolean;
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
    isFreePrivileged: boolean;
  }>;
  flashDealsHero: Array<{
    campaignId: string;
    sellerId: string;
    shopName: string;
    adFormat: 'flash_deal' | 'global_campaign';
    targetScope: string;
    targetCategory: string;
    productId: string;
    productIds: string[];
    productCount: number;
    badge: string;
    title: string;
    subtitle: string;
    cta: string;
    image: string;
    images: string[];
    theme: string;
    endAt: string;
    discountPct: number;
    originalPrice: number;
    promoPrice: number;
    isFreePrivileged: boolean;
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
      endAt: string;
      badge: string;
      headline?: string;
      subtitle?: string;
      cta?: string;
    }
  >;
  featuredShopIds: Record<string, { campaignId: string; badge: string; priorityRank: number; isFreePrivileged: boolean }>;
}> {
  await reconcileAndSyncAdCampaigns(db);
  const hasRealUser = Boolean(context.userId && context.userId !== 'default-user' && context.userId !== 'anonymous');
  const [pacing, userProfileRow, recentUserInterRows, userMatieresRows] = await Promise.all([
    loadAdPacingAndFrequencyMaps(db, context.userId),
    hasRealUser
      ? safeFirst(db, 'SELECT school, filiere, country FROM users WHERE id = ? LIMIT 1', [String(context.userId)])
      : Promise.resolve(null),
    hasRealUser
      ? safeAll(
          db,
          `SELECT upi.product_id, upi.interaction_type, p.category, p.title, p.brand
           FROM user_product_interactions upi
           JOIN products p ON p.id = upi.product_id
           WHERE upi.user_id = ?
           ORDER BY datetime(upi.created_at) DESC
           LIMIT 45`,
          [String(context.userId)]
        )
      : Promise.resolve([]),
    hasRealUser
      ? safeAll(
          db,
          `SELECT name FROM matieres WHERE user_id = ? LIMIT 20`,
          [String(context.userId)]
        )
      : Promise.resolve([]),
  ]);

  const preferredCategoriesSet = new Set<string>();
  const preferredKeywordsSet = new Set<string>();
  const likedProductIdsSet = new Set<string>();
  for (const row of recentUserInterRows) {
    const cat = String(row?.category || '').trim();
    if (cat) preferredCategoriesSet.add(cat);
    const interType = String(row?.interaction_type || '').toLowerCase();
    if (interType === 'favorite' || interType === 'cart_add' || interType === 'click' || interType === 'purchase') {
      if (row?.product_id) likedProductIdsSet.add(String(row.product_id));
      const brand = String(row?.brand || '').trim();
      if (brand.length >= 3) preferredKeywordsSet.add(brand);
      for (const tok of String(row?.title || '').split(/[\s,.;:/\-_()+]+/)) {
        const cleanTok = tok.trim();
        if (cleanTok.length >= 4) preferredKeywordsSet.add(cleanTok);
      }
    }
  }
  const userDomainKeywordsSet = new Set<string>();
  for (const rawDomain of [
    String(userProfileRow?.filiere || ''),
    String(userProfileRow?.school || ''),
    ...userMatieresRows.map((m: any) => String(m?.name || '')),
  ]) {
    for (const tok of rawDomain.split(/[\s,.;:/\-_()+]+/)) {
      const cleanTok = tok.trim();
      if (cleanTok.length >= 3) userDomainKeywordsSet.add(cleanTok);
    }
  }

  // PRIORITÉ STRICTE : Les campagnes PAYANTES (is_free_privileged_ad = 0) passent TOUJOURS avant les comptes pubs gratuites (1)
  const activeRows = await safeAll(
    db,
    `SELECT c.*,
            COALESCE(sp.shop_name, u.name, 'Boutique StudyMarket') AS shop_name,
            COALESCE(sp.shop_avatar_url, '') AS shop_avatar_url,
            COALESCE(sp.shop_banner_url, '') AS shop_banner_url,
            COALESCE(sp.shop_category, '') AS shop_category,
            COALESCE(sp.shop_specialties_json, '[]') AS shop_specialties_json,
            COALESCE(sp.city, '') AS shop_city,
            COALESCE(sp.country, '') AS shop_country,
            COALESCE(sp.is_blocked, 0) AS shop_is_blocked
     FROM seller_ad_campaigns c
     LEFT JOIN shop_profiles sp ON sp.user_id = c.seller_id
     LEFT JOIN users u ON u.id = c.seller_id
     LEFT JOIN user_moderation_restrictions umr ON umr.user_id = c.seller_id
     WHERE c.status = 'active'
       AND COALESCE(c.approval_status, 'pending_review') = 'approved'
       AND COALESCE(c.payment_status, 'paid') = 'paid'
       AND COALESCE(sp.is_blocked, 0) = 0
       AND COALESCE(umr.shop_blocked, 0) = 0
     ORDER BY COALESCE(c.is_free_privileged_ad, 0) ASC, c.daily_budget DESC, c.created_at DESC
     LIMIT 80`
  );

  const sponsoredProducts: Record<string, any> = {};
  const carouselBanners: any[] = [];
  const featuredShops: any[] = [];
  const flashDealsHero: any[] = [];
  const flashDealProductIds: Record<string, any> = {};
  const featuredShopIds: Record<string, any> = {};

  for (const camp of activeRows) {
    const cid = String(camp.id);
    const sid = String(camp.seller_id);
    const adFormat = String(camp.ad_format || 'sponsored_product');
    const scope = String(camp.target_scope || 'selected_products');
    const isFreePriv = Number(camp.is_free_privileged_ad || 0) === 1;
    const priorityRank = isFreePriv ? 1 : 0;
    const keywords = parseJsonSafe<string[]>(camp.keywords_json, []);
    const targetCategory = String(camp.target_category || '');
    const productIds = await resolveCampaignProductIds(db, camp);
    const rawEndAt = String(camp.flash_end_at || camp.end_date || '').trim();
    const endAtIso = rawEndAt
      ? rawEndAt.length <= 10
        ? `${rawEndAt}T23:59:59Z`
        : rawEndAt
      : '';

    // Charger les produits réels de la campagne (1 produit = 1 carte individuelle dédiée, jamais un bloc collé !)
    const customCreativeImg = sanitizeAdImageUrl(camp.creative_image_url);
    const shopFallbackImg =
      sanitizeAdImageUrl(camp.shop_banner_url) || sanitizeAdImageUrl(camp.shop_avatar_url);
    const campaignProductRows: any[] = [];
    const productRowById = new Map<string, any>();
    if (productIds.length > 0) {
      const fetchIds = productIds.slice(0, 60);
      const placeholders = fetchIds.map(() => '?').join(',');
      const rows = await safeAll(
        db,
        `SELECT id, title, description, category, subcategory, brand, price, promo_price, image_urls_json
         FROM products
         WHERE id IN (${placeholders})`,
        fetchIds
      );
      for (const r of rows) {
        productRowById.set(String(r.id), r);
      }
      for (const pid of fetchIds) {
        const pr = productRowById.get(String(pid));
        if (pr) campaignProductRows.push(pr);
      }
    }

    const extractFirstProductImage = (pr: any): string => {
      if (!pr?.image_urls_json) return '';
      const imgs = parseJsonSafe<string[]>(pr.image_urls_json, []);
      for (const raw of imgs) {
        const clean = sanitizeAdImageUrl(raw);
        if (clean) return clean;
      }
      return '';
    };
    const parsePriceNumber = (raw: any): number => {
      if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
      const digits = String(raw || '').replace(/[^\d]/g, '');
      return digits ? Math.max(0, parseInt(digits, 10) || 0) : 0;
    };

    const isGlobal = adFormat === 'global_campaign';
    const isFlashCapable = adFormat === 'flash_deal' || isGlobal;
    const perProductOverrides = parseJsonSafe<Record<string, any>>(camp.per_product_overrides_json, {});
    const creativeMode = normalizeCreativeMode(camp.creative_mode, perProductOverrides);
    const endAtMs = endAtIso ? Date.parse(endAtIso) : NaN;
    const isFlashExpired = Boolean(Number.isFinite(endAtMs) && Date.now() >= endAtMs);

    if (adFormat === 'sponsored_product' || isFlashCapable) {
      for (const pid of productIds) {
        const pr = productRowById.get(String(pid)) || null;
        const resolved = resolveProductAdCreative({
          creativeMode,
          adFormat,
          targetScope: scope,
          productIdsCount: productIds.length,
          shopName: String(camp.shop_name || 'Boutique'),
          campaignName: String(camp.name || ''),
          targetCategory,
          creativeTheme: String(camp.creative_theme || ''),
          creativeFlashTheme: String(camp.creative_flash_theme || ''),
          creativeHeadline: String(camp.creative_headline || ''),
          creativeSubtitle: String(camp.creative_subtitle || ''),
          creativeBadge: String(camp.creative_badge || ''),
          creativeCta: String(camp.creative_cta || ''),
          customCreativeImg,
          shopFallbackImg,
          flashOriginalPrice: Number(camp.flash_original_price || 0),
          flashPromoPrice: Number(camp.flash_promo_price || 0),
          flashDiscountPct: Number(camp.flash_discount_pct || 0),
          pr: pr
            ? {
                id: String(pr.id),
                title: String(pr.title || ''),
                category: String(pr.category || ''),
                numericPrice: parsePriceNumber(pr.price),
                image: extractFirstProductImage(pr),
              }
            : null,
          prodOv: perProductOverrides[pid] || null,
        });

        if (!sponsoredProducts[pid]) {
          sponsoredProducts[pid] = {
            campaignId: cid,
            sellerId: sid,
            adFormat,
            badge: resolved.sponsoredBadge,
            headline: resolved.productGridHeadline,
            subtitle: resolved.productGridSubtitle,
            cta: resolved.cardCta,
            theme: resolved.resolvedCarouselTheme,
            imageUrl: resolved.productCardCustomImage,
            creativeMode,
            keywords,
            targetCategory,
            priorityRank,
            isFreePrivileged: isFreePriv,
          };
        }
        if (isFlashCapable && !isFlashExpired && !flashDealProductIds[pid]) {
          flashDealProductIds[pid] = {
            campaignId: cid,
            discountPct: resolved.pct,
            originalPrice: resolved.resolvedOrig,
            promoPrice: resolved.resolvedPromo,
            endDate: String(camp.end_date || ''),
            endAt: endAtIso,
            badge: resolved.flashBadge,
            headline: resolved.productGridHeadline,
            subtitle: resolved.productGridSubtitle,
            cta: resolved.cardCta,
          };
        }
      }
    }

    if (adFormat === 'carousel_banner' || isFlashCapable) {
      // 1 PRODUIT = 1 CARTE SÉPARÉE (si portée boutique uniquement -> 1 carte boutique)
      const isProductCards = scope !== 'shop' && campaignProductRows.length > 0;
      const cardUnits: Array<{ prod: any | null; pid: string }> = isProductCards
        ? campaignProductRows.map((pr) => ({ prod: pr, pid: String(pr.id) }))
        : [{ prod: null, pid: '' }];

      for (const unit of cardUnits) {
        const pid = unit.pid;
        const pr = unit.prod;
        const prodImg = pr ? extractFirstProductImage(pr) : '';
        const prodNumericPrice = pr ? parsePriceNumber(pr.price) : 0;

        const resolved = resolveProductAdCreative({
          creativeMode,
          adFormat,
          targetScope: pr ? 'selected_products' : scope,
          productIdsCount: cardUnits.length,
          shopName: String(camp.shop_name || 'Boutique'),
          campaignName: String(camp.name || ''),
          targetCategory,
          creativeTheme: String(camp.creative_theme || ''),
          creativeFlashTheme: String(camp.creative_flash_theme || ''),
          creativeHeadline: String(camp.creative_headline || ''),
          creativeSubtitle: String(camp.creative_subtitle || ''),
          creativeBadge: String(camp.creative_badge || ''),
          creativeCta: String(camp.creative_cta || ''),
          customCreativeImg,
          shopFallbackImg,
          flashOriginalPrice: Number(camp.flash_original_price || 0),
          flashPromoPrice: Number(camp.flash_promo_price || 0),
          flashDiscountPct: Number(camp.flash_discount_pct || 0),
          pr: pr
            ? {
                id: String(pr.id),
                title: String(pr.title || ''),
                category: String(pr.category || ''),
                numericPrice: prodNumericPrice,
                image: prodImg,
              }
            : null,
          prodOv: pid ? perProductOverrides[pid] || null : null,
        });

        const cardCategory = String(pr?.category || targetCategory || '');
        const cardKeywords = Array.from(
          new Set([
            ...keywords,
            ...(pr?.category ? [String(pr.category)] : []),
            ...(pr?.subcategory ? [String(pr.subcategory)] : []),
            ...(pr?.brand ? [String(pr.brand)] : []),
            ...String(pr?.title || '')
              .split(/[\s,.;:/\-_()+]+/)
              .map((w) => w.trim())
              .filter((w) => w.length >= 3)
              .slice(0, 8),
          ])
        );

        if (!(adFormat === 'flash_deal' && isFlashExpired)) {
          carouselBanners.push({
            campaignId: cid,
            sellerId: sid,
            shopName: String(camp.shop_name || 'Boutique'),
            adFormat: adFormat === 'flash_deal' ? 'flash_deal' : 'carousel_banner',
            targetScope: pr ? 'selected_products' : scope,
            targetCategory: cardCategory,
            productId: pid,
            productIds: pid ? [pid] : [],
            productCount: pid ? 1 : 0,
            badge: resolved.cardBadge,
            title: resolved.cardTitle,
            subtitle: resolved.cardSub,
            cta: resolved.cardCta,
            image: resolved.bannerImage,
            images: resolved.bannerImage ? [resolved.bannerImage] : [],
            theme: resolved.resolvedCarouselTheme,
            endDate: String(camp.end_date || ''),
            endAt: endAtIso,
            flashDiscountPct: resolved.pct,
            flashOriginalPrice: resolved.resolvedOrig,
            flashPromoPrice: resolved.resolvedPromo,
            keywords: cardKeywords,
            isFreePrivileged: isFreePriv,
          });
        }

        if (isFlashCapable && !isFlashExpired) {
          flashDealsHero.push({
            campaignId: cid,
            sellerId: sid,
            shopName: String(camp.shop_name || 'Boutique'),
            adFormat: isGlobal ? 'global_campaign' : 'flash_deal',
            targetScope: pr ? 'selected_products' : scope,
            targetCategory: cardCategory,
            productId: pid,
            productIds: pid ? [pid] : [],
            productCount: pid ? 1 : 0,
            badge: resolved.flashBadge,
            title: resolved.cardTitle,
            subtitle: resolved.cardSub,
            cta: resolved.cardCta,
            image: resolved.bannerImage,
            images: resolved.bannerImage ? [resolved.bannerImage] : [],
            theme: resolved.resolvedFlashTheme,
            endAt: endAtIso,
            discountPct: resolved.pct,
            originalPrice: resolved.resolvedOrig,
            promoPrice: resolved.resolvedPromo,
            keywords: cardKeywords,
            isFreePrivileged: isFreePriv,
          });
        }
      }
    }

    // Fallback image pour Boutique à la Une
    const fallbackImage = customCreativeImg || shopFallbackImg || (campaignProductRows[0] ? extractFirstProductImage(campaignProductRows[0]) : '');

    if (adFormat === 'featured_shop') {
      if (!featuredShopIds[sid]) {
        featuredShopIds[sid] = {
          campaignId: cid,
          badge: cleanAdText(camp.creative_badge, 32) || 'Boutique Sponsorisée',
          priorityRank,
          isFreePrivileged: isFreePriv,
        };
      }
      featuredShops.push({
        campaignId: cid,
        sellerId: sid,
        shopName: String(camp.shop_name || 'Boutique'),
        shopAvatar: sanitizeAdImageUrl(camp.shop_avatar_url),
        shopBanner: sanitizeAdImageUrl(camp.shop_banner_url),
        shopCategory: String(camp.shop_category || ''),
        shopSpecialties: parseJsonSafe<string[]>(camp.shop_specialties_json, []),
        city: String(camp.shop_city || ''),
        country: String(camp.shop_country || ''),
        badge: cleanAdText(camp.creative_badge, 32) || 'BOUTIQUE À LA UNE',
        title: cleanAdText(camp.creative_headline, 90) || String(camp.shop_name || camp.name),
        subtitle:
          cleanAdText(camp.creative_subtitle, 140) ||
          `${[camp.shop_city, camp.shop_country].filter(Boolean).join(', ') || 'Boutique vérifiée'} • Catalogue officiel`,
        cta: cleanAdText(camp.creative_cta, 32) || 'Visiter la boutique',
        image: fallbackImage,
        theme: String(camp.creative_theme || 'dark'),
        keywords,
        isFreePrivileged: isFreePriv,
      });
    }
  }

  // Fusionner les vraies Offres Flash gratuites (créées par les vendeurs dans Promotions & Coupons)
  const nowMs = Date.now();
  const sellerFlashRows = await safeAll(
    db,
    `SELECT pr.*, COALESCE(sp.is_blocked, 0) AS shop_blocked
     FROM seller_promotions pr
     LEFT JOIN shop_profiles sp ON sp.user_id = pr.seller_id
     WHERE pr.promo_type = 'flash_sale'
       AND pr.status = 'active'
       AND COALESCE(sp.is_blocked, 0) = 0
     ORDER BY pr.created_at DESC
     LIMIT 60`
  );
  for (const fp of sellerFlashRows) {
    const rawStart = String(fp.start_date || '').trim();
    const rawEnd = String(fp.end_date || '').trim();
    const startMs = rawStart ? Date.parse(rawStart.length <= 10 ? `${rawStart}T00:00:00Z` : rawStart) : 0;
    const endMs = rawEnd ? Date.parse(rawEnd.length <= 10 ? `${rawEnd}T23:59:59Z` : rawEnd) : NaN;
    if (Number.isFinite(startMs) && nowMs < startMs) continue;
    if (Number.isFinite(endMs) && nowMs >= endMs) continue;
    const endAtIso = Number.isFinite(endMs) ? new Date(endMs).toISOString() : '';
    const pids = parseJsonSafe<string[]>(fp.product_ids_json, []).filter(Boolean);
    const pct = fp.discount_type === 'percent' ? Math.max(0, Math.round(Number(fp.discount_value || 0))) : 0;
    for (const pid of pids) {
      if (!flashDealProductIds[pid]) {
        flashDealProductIds[pid] = {
          campaignId: '',
          promotionId: String(fp.id),
          discountPct: pct,
          originalPrice: 0,
          promoPrice: 0,
          endDate: rawEnd.slice(0, 10),
          endAt: endAtIso,
          badge: pct > 0 ? `FLASH -${pct}%` : 'OFFRE FLASH',
        };
      }
    }
  }

  const metaByCampaignId = new Map<
    string,
    {
      dailyBudget: number;
      spentToday: number;
      billingModel: string;
      impressions: number;
      clicks: number;
      targetingJson?: string;
      recentUserImpressions: number;
      recentUserClicked?: boolean;
    }
  >();
  for (const camp of activeRows) {
    const cid = String(camp.id);
    metaByCampaignId.set(cid, {
      dailyBudget: Math.max(0, Number(camp.daily_budget || 0)),
      spentToday: pacing.spentTodayByCampaign.get(cid) || 0,
      billingModel: String(camp.billing_model || 'pack_duration'),
      impressions: Math.max(0, Number(camp.impressions || 0)),
      clicks: Math.max(0, Number(camp.clicks || 0)),
      targetingJson: String(camp.targeting_json || '{}'),
      recentUserImpressions: pacing.userImpsByCampaign.get(cid) || 0,
      recentUserClicked: pacing.userClickedCampaigns.has(cid),
    });
  }

  // Fenêtre de rotation progressive (20 min) combinée à l'identifiant utilisateur :
  // deux utilisateurs différents reçoivent des cartes différentes, et un même utilisateur découvre de nouvelles cartes au fil du temps
  const effectiveAdSeed =
    (context.seed && context.seed.trim()) ||
    `${context.userId || 'guest'}:${Math.floor(Date.now() / (1000 * 60 * 20))}`;
  const adUserContext: AdRankingUserContext = {
    userId: context.userId ? String(context.userId) : undefined,
    preferredCategories: Array.from(preferredCategoriesSet),
    preferredKeywords: Array.from(preferredKeywordsSet).slice(0, 30),
    userDomainKeywords: Array.from(userDomainKeywordsSet).slice(0, 25),
    likedProductIds: Array.from(likedProductIdsSet).slice(0, 30),
    userCountry: String(userProfileRow?.country || ''),
    userFiliere: String(userProfileRow?.filiere || ''),
    userSchool: String(userProfileRow?.school || ''),
    activeCategory: String(context.category || ''),
    searchQuery: String(context.query || ''),
    cardImpressions72h: pacing.cardImpressions72h,
  };

  // Diffusion sélective intelligente : max 2 cartes par campagne/boutique à la fois par utilisateur,
  // les autres cartes tournent progressivement sur les sessions / minutes / jours suivants.
  const rankedBanners = rankAdPlacements(carouselBanners, metaByCampaignId, effectiveAdSeed, adUserContext, {
    maxPerCampaign: 2,
    maxPerSeller: 2,
    maxTotal: 8,
  });
  const rankedFlashHeroes = rankAdPlacements(flashDealsHero, metaByCampaignId, effectiveAdSeed, adUserContext, {
    maxPerCampaign: 2,
    maxPerSeller: 2,
    maxTotal: 10,
  });
  const rankedFeaturedShops = rankAdPlacements(
    featuredShops.map((sh) => ({ ...sh, targetCategory: sh.shopCategory })),
    metaByCampaignId,
    effectiveAdSeed,
    adUserContext,
    { maxPerCampaign: 1, maxPerSeller: 1, maxTotal: 8 }
  );

  return {
    sponsoredProducts,
    carouselBanners: rankedBanners,
    featuredShops: rankedFeaturedShops,
    flashDealsHero: rankedFlashHeroes,
    flashDealProductIds,
    featuredShopIds,
  };
}

/**
 * Enregistre un événement publicitaire réel (impression, clic, ajout panier, contact ClipTok)
 * avec déduplication anti-fraude stricte et débit progressif en temps réel pour les campagnes CPC / CPM.
 */
export async function trackStudyMarketAdEvent(
  db: any,
  request: Request,
  body: any,
  viewerUserId?: string | null
): Promise<{ tracked: boolean; deduplicated?: boolean; costCharged?: number }> {
  await ensureStudyMarketAdTables(db);
  const campaignId = cleanAdText(body?.campaignId || body?.campaign_id, 80);
  const eventType = String(body?.eventType || body?.event_type || 'impression').trim().toLowerCase();
  const productId = cleanAdText(body?.productId || body?.product_id, 80);
  const placement = cleanAdText(body?.placement || 'accueil', 40);

  if (!campaignId || !['impression', 'click', 'add_to_cart', 'cliptok'].includes(eventType)) {
    return { tracked: false };
  }

  const camp = await safeFirst(
    db,
    `SELECT * FROM seller_ad_campaigns
     WHERE id = ?
       AND status = 'active'
       AND COALESCE(approval_status, 'pending_review') = 'approved'
       AND COALESCE(payment_status, 'paid') = 'paid'
     LIMIT 1`,
    [campaignId]
  );
  if (!camp) return { tracked: false };

  const sellerId = String(camp.seller_id);
  // Anti-fraude : ignorer les propres vues / clics du propriétaire de la boutique
  if (viewerUserId && String(viewerUserId) === sellerId) {
    return { tracked: false, deduplicated: true };
  }

  // Empreinte anonyme sécurisée (compte utilisateur ou IP + User-Agent)
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'anon';
  const ua = (request.headers.get('User-Agent') || '').slice(0, 120);
  const viewerKey = viewerUserId
    ? `u_${String(viewerUserId)}`
    : `g_${await sha256HexShort(`${ip}|${ua}`)}`;

  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const hourBucket = now.toISOString().slice(0, 13); // Déduplication par fenêtre d'1 heure !
  const timeBucket = eventType === 'add_to_cart' || eventType === 'cliptok' ? `${dayKey}` : hourBucket;

  // Coût à appliquer selon le modèle économique (CPC ou CPM uniquement ; 0 FCFA pour un compte privilège pubs gratuites)
  const isFreePriv = Number(camp.is_free_privileged_ad || 0) === 1;
  const billingModel = String(camp.billing_model || 'pack_duration');
  const remaining = Math.max(0, Number(camp.remaining_budget_fcfa ?? Math.max(0, Number(camp.total_budget || 0) - Number(camp.spent || 0))));
  let costFcfa = 0;
  if (!isFreePriv && billingModel === 'cpc' && eventType === 'click' && remaining > 0) {
    costFcfa = Math.min(remaining, Math.max(1, Number(camp.cpc_rate_fcfa || 25)));
  } else if (!isFreePriv && billingModel === 'cpm' && eventType === 'impression' && remaining > 0) {
    const perImp = Math.max(0.05, Number(camp.cpm_rate_fcfa || 500) / 1000);
    costFcfa = Math.min(remaining, Math.round(perImp * 1000) / 1000);
  }

  // Insertion avec contrainte UNIQUE anti-fraude
  const insertRes = await safeExec(
    db,
    `INSERT OR IGNORE INTO ad_tracking_events (
      id, campaign_id, seller_id, product_id, event_type, placement, viewer_key, time_bucket, cost_fcfa, revenue_fcfa
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      `adev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      campaignId,
      sellerId,
      productId,
      eventType,
      placement,
      viewerKey,
      timeBucket,
      costFcfa,
    ]
  );

  if (Number(insertRes?.meta?.changes || 0) !== 1) {
    return { tracked: false, deduplicated: true };
  }

  // Incrémenter les compteurs réels de la campagne et déduire le coût CPC/CPM si applicable
  const colDelta = {
    imp: eventType === 'impression' ? 1 : 0,
    clk: eventType === 'click' ? 1 : 0,
    atc: eventType === 'add_to_cart' ? 1 : 0,
    clip: eventType === 'cliptok' ? 1 : 0,
  };

  // Vérifier si c'est un visiteur unique (reach)
  let reachDelta = 0;
  if (eventType === 'impression') {
    const prevViewer = await safeFirst(
      db,
      `SELECT COUNT(*) AS cnt FROM ad_tracking_events WHERE campaign_id = ? AND event_type = 'impression' AND viewer_key = ?`,
      [campaignId, viewerKey]
    );
    if (Number(prevViewer?.cnt || 0) <= 1) reachDelta = 1;
  }

  const nextSpent = Math.min(Number(camp.total_budget || 0), Math.round((Number(camp.spent || 0) + costFcfa) * 100) / 100);
  const nextRemaining = Math.max(0, Math.round((Number(camp.total_budget || 0) - nextSpent) * 100) / 100);
  const nextImp = Number(camp.impressions || 0) + colDelta.imp;
  const reachedViewsCap =
    billingModel === 'pack_views' && Number(camp.target_impressions || 0) > 0 && nextImp >= Number(camp.target_impressions);
  const exhaustedBudget = !isFreePriv && (billingModel === 'cpc' || billingModel === 'cpm') && nextRemaining <= 0;
  const nextStatus = reachedViewsCap || exhaustedBudget ? 'completed' : 'active';

  await safeExec(
    db,
    `UPDATE seller_ad_campaigns
     SET impressions = impressions + ?,
         reach = reach + ?,
         clicks = clicks + ?,
         add_to_cart = add_to_cart + ?,
         cliptok_leads = COALESCE(cliptok_leads, 0) + ?,
         spent = CASE WHEN billing_model IN ('cpc', 'cpm') THEN ? ELSE spent END,
         remaining_budget_fcfa = CASE WHEN billing_model IN ('cpc', 'cpm') THEN ? ELSE remaining_budget_fcfa END,
         status = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      colDelta.imp,
      reachDelta,
      colDelta.clk,
      colDelta.atc,
      colDelta.clip,
      nextSpent,
      nextRemaining,
      nextStatus,
      campaignId,
    ]
  );

  // Statistiques journalières (graphique Seller Center)
  await safeExec(
    db,
    `INSERT INTO ad_daily_stats (campaign_id, day_key, impressions, clicks, add_to_cart, cliptok_leads, orders_count, revenue_fcfa, spent_fcfa)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
     ON CONFLICT(campaign_id, day_key) DO UPDATE SET
       impressions = impressions + excluded.impressions,
       clicks = clicks + excluded.clicks,
       add_to_cart = add_to_cart + excluded.add_to_cart,
       cliptok_leads = cliptok_leads + excluded.cliptok_leads,
       spent_fcfa = spent_fcfa + excluded.spent_fcfa`,
    [campaignId, dayKey, colDelta.imp, colDelta.clk, colDelta.atc, colDelta.clip, costFcfa]
  );

  if (costFcfa > 0) {
    await safeExec(
      db,
      `UPDATE seller_ad_wallets SET total_spent_fcfa = total_spent_fcfa + ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
      [costFcfa, sellerId]
    );
    await syncWalletReservedBalance(db, sellerId);
  }
  if (nextStatus === 'completed') {
    await syncWalletReservedBalance(db, sellerId);
    await syncProductBoostFlagsForSeller(db, sellerId);
  }

  return { tracked: true, costCharged: costFcfa };
}

/**
 * Attribue automatiquement une commande réelle à la campagne publicitaire active correspondante
 * (pour calculer un vrai ROI / ROAS vérifié dans le tableau de bord vendeur).
 */
export async function attributeOrderToActiveAds(
  db: any,
  params: { sellerId: string; productId: string; buyerId: string; orderAmountFcfa: number }
): Promise<void> {
  try {
    await ensureStudyMarketAdTables(db);
    const sid = String(params.sellerId || '');
    const pid = String(params.productId || '');
    const amount = Math.max(0, Number(params.orderAmountFcfa || 0));
    if (!sid || !pid || amount <= 0) return;

    const activeCamps = await safeAll(
      db,
      `SELECT * FROM seller_ad_campaigns
       WHERE seller_id = ?
         AND status = 'active'
         AND COALESCE(approval_status, 'pending_review') = 'approved'
         AND COALESCE(payment_status, 'paid') = 'paid'
       ORDER BY created_at DESC LIMIT 10`,
      [sid]
    );

    let matchedCampId = '';
    for (const c of activeCamps) {
      const scope = String(c.target_scope || 'selected_products');
      if (scope === 'shop' || scope === 'all_shop_products') {
        matchedCampId = String(c.id);
        break;
      }
      const pids = await resolveCampaignProductIds(db, c);
      if (pids.includes(pid)) {
        matchedCampId = String(c.id);
        break;
      }
    }
    if (!matchedCampId) return;

    const dayKey = new Date().toISOString().slice(0, 10);
    await safeExec(
      db,
      `UPDATE seller_ad_campaigns
       SET orders_generated = orders_generated + 1,
           revenue_generated = revenue_generated + ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [amount, matchedCampId]
    );
    await safeExec(
      db,
      `INSERT INTO ad_daily_stats (campaign_id, day_key, impressions, clicks, add_to_cart, cliptok_leads, orders_count, revenue_fcfa, spent_fcfa)
       VALUES (?, ?, 0, 0, 0, 0, 1, ?, 0)
       ON CONFLICT(campaign_id, day_key) DO UPDATE SET
         orders_count = orders_count + 1,
         revenue_fcfa = revenue_fcfa + excluded.revenue_fcfa`,
      [matchedCampId, dayKey, amount]
    );
  } catch {
    // Non-bloquant sur le passage de commande
  }
}

/**
 * Construit le payload complet pour la section Publicités & Carte Pub Visa du Seller Center.
 */
export async function buildSellerAdsDashboardPayload(db: any, sellerId: string): Promise<any> {
  await ensureStudyMarketAdTables(db);
  await ensureStudyMarketAppSeeded(db);
  await reconcileAndSyncAdCampaigns(db, sellerId);

  const [config, wallet, campaigns, ledger, plans, dailyStatsRows] = await Promise.all([
    readAdGlobalConfig(db),
    ensureSellerAdWallet(db, sellerId, { grantWelcomeIfEligible: true }),
    safeAll(db, `SELECT * FROM seller_ad_campaigns WHERE seller_id = ? ORDER BY created_at DESC LIMIT 80`, [sellerId]),
    safeAll(db, `SELECT * FROM seller_ad_wallet_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 60`, [sellerId]),
    safeAll(
      db,
      `SELECT * FROM app_subscription_plans WHERE app_key = 'studymarket' AND COALESCE(is_active, 1) = 1 ORDER BY sort_order ASC, price ASC`
    ),
    safeAll(
      db,
      `SELECT d.day_key,
              SUM(d.impressions) AS impressions,
              SUM(d.clicks) AS clicks,
              SUM(d.add_to_cart) AS add_to_cart,
              SUM(d.cliptok_leads) AS cliptok_leads,
              SUM(d.orders_count) AS orders_count,
              SUM(d.revenue_fcfa) AS revenue_fcfa,
              SUM(d.spent_fcfa) AS spent_fcfa
       FROM ad_daily_stats d
       INNER JOIN seller_ad_campaigns c ON c.id = d.campaign_id
       WHERE c.seller_id = ?
       GROUP BY d.day_key
       ORDER BY d.day_key DESC
       LIMIT 30`,
      [sellerId]
    ),
  ]);

  const presetMetaMap = new Map(DEFAULT_STUDYMARKET_AD_PLANS.map((p) => [p.id, p]));
  const formattedPlans = plans.map((p: any) => {
    const preset = presetMetaMap.get(String(p.id));
    return {
      id: String(p.id),
      app_key: String(p.app_key || 'studymarket'),
      name: String(p.name || ''),
      badge: String(p.badge || ''),
      description: String(p.description || ''),
      price: Number(p.price || 0),
      primary_currency: String(p.primary_currency || 'XOF'),
      duration_days: Number(p.duration_days || 7),
      billing_mode: String(p.billing_mode || 'manual'),
      features: parseJsonSafe<any[]>(p.features, []),
      ad_format: preset?.ad_format || 'sponsored_product',
      ad_billing_model: preset?.ad_billing_model || 'pack_duration',
      target_impressions: preset?.target_impressions || Math.max(1000, Math.round(Number(p.price || 1000) * 1.5)),
    };
  });

  const formattedCampaigns = campaigns.map((c: any) => {
    const totalBudget = Math.max(0, Number(c.total_budget || 0));
    const spent = Math.max(0, Number(c.spent || 0));
    const remaining = Math.max(0, Number(c.remaining_budget_fcfa ?? Math.max(0, totalBudget - spent)));
    const impressions = Math.max(0, Number(c.impressions || 0));
    const clicks = Math.max(0, Number(c.clicks || 0));
    const revenue = Math.max(0, Number(c.revenue_generated || 0));
    return {
      id: String(c.id),
      name: String(c.name || ''),
      promote_type: String(c.promote_type || 'product'),
      ad_format: String(c.ad_format || 'sponsored_product'),
      target_scope: String(c.target_scope || 'selected_products'),
      target_category: String(c.target_category || ''),
      target_ids: parseJsonSafe<string[]>(c.target_ids_json, []),
      excluded_ids: parseJsonSafe<string[]>(c.excluded_ids_json, []),
      per_product_overrides: parseJsonSafe<Record<string, any>>(c.per_product_overrides_json, {}),
      creative_mode: normalizeCreativeMode(
        c.creative_mode,
        parseJsonSafe<Record<string, any>>(c.per_product_overrides_json, {})
      ),
      objective: String(c.objective || 'sales'),
      billing_model: String(c.billing_model || 'pack_duration'),
      plan_id: String(c.plan_id || ''),
      target_impressions: Number(c.target_impressions || 0),
      cpc_rate_fcfa: Number(c.cpc_rate_fcfa || config.default_cpc_fcfa),
      cpm_rate_fcfa: Number(c.cpm_rate_fcfa || config.default_cpm_fcfa),
      targeting: parseJsonSafe<Record<string, any>>(c.targeting_json, {}),
      keywords: parseJsonSafe<string[]>(c.keywords_json, []),
      daily_budget: Number(c.daily_budget || 0),
      total_budget: totalBudget,
      spent,
      remaining_budget_fcfa: remaining,
      gift_used_fcfa: Number(c.gift_used_fcfa || 0),
      paid_used_fcfa: Number(c.paid_used_fcfa || 0),
      duration_days: Number(c.duration_days || 7),
      start_date: String(c.start_date || ''),
      end_date: String(c.end_date || ''),
      status: String(c.status || 'active'),
      payment_status: String(c.payment_status || 'paid'),
      payment_reference: String(c.payment_reference || ''),
      approval_status: String(c.approval_status || 'pending_review'),
      rejection_reason: String(c.rejection_reason || ''),
      reviewed_at: String(c.reviewed_at || ''),
      ai_review_score: Number(c.ai_review_score || 0),
      ai_review_notes: String(c.ai_review_notes || ''),
      creative_headline: String(c.creative_headline || ''),
      creative_subtitle: String(c.creative_subtitle || ''),
      creative_badge: String(c.creative_badge || ''),
      creative_cta: String(c.creative_cta || ''),
      creative_image_url: String(c.creative_image_url || ''),
      creative_theme: String(c.creative_theme || 'dark'),
      creative_flash_theme: String(c.creative_flash_theme || ''),
      flash_discount_pct: Number(c.flash_discount_pct || 0),
      flash_original_price: Number(c.flash_original_price || 0),
      flash_promo_price: Number(c.flash_promo_price || 0),
      flash_end_at: String(c.flash_end_at || ''),
      is_free_privileged_ad: Number(c.is_free_privileged_ad || 0) === 1,
      impressions,
      reach: Number(c.reach || 0),
      clicks,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
      add_to_cart: Number(c.add_to_cart || 0),
      cliptok_leads: Number(c.cliptok_leads || 0),
      orders_generated: Number(c.orders_generated || 0),
      revenue_generated: revenue,
      roas: spent > 0 ? Math.round((revenue / spent) * 100) / 100 : 0,
      created_at: String(c.created_at || ''),
      updated_at: String(c.updated_at || ''),
    };
  });

  // Campagnes en cours affichées dynamiquement sur la Carte Pub Visa (disparaissent dès qu'elles sont terminées)
  const activeCardAllocations = formattedCampaigns
    .filter(
      (c) =>
        c.payment_status === 'paid' &&
        (c.status === 'active' || c.status === 'paused') &&
        (c.approval_status === 'approved' || c.approval_status === 'pending_review') &&
        c.remaining_budget_fcfa > 0
    )
    .map((c) => ({
      id: c.id,
      name: c.name,
      ad_format: c.ad_format,
      billing_model: c.billing_model,
      approval_status: c.approval_status,
      status: c.status,
      total_budget: c.total_budget,
      spent: c.spent,
      remaining_budget_fcfa: c.remaining_budget_fcfa,
      end_date: c.end_date,
    }));

  const giftBalance = Math.max(0, Number(wallet?.gift_balance_fcfa || 0));
  const paidBalance = Math.max(0, Number(wallet?.paid_balance_fcfa || 0));
  const reservedBalance = activeCardAllocations.reduce((s, a) => s + a.remaining_budget_fcfa, 0);

  return {
    config,
    currencies: AD_CURRENCY_RATES_FROM_XOF,
    wallet: {
      user_id: String(wallet?.user_id || sellerId),
      card_bin: String(wallet?.card_bin || '4532'),
      card_number_last4: String(wallet?.card_number_last4 || computeCardLast4ForUser(sellerId)),
      gift_balance_fcfa: Math.round(giftBalance),
      paid_balance_fcfa: Math.round(paidBalance),
      available_balance_fcfa: Math.round(giftBalance + paidBalance),
      reserved_balance_fcfa: Math.round(reservedBalance),
      total_card_value_fcfa: Math.round(giftBalance + paidBalance + reservedBalance),
      total_gifted_fcfa: Math.round(Number(wallet?.total_gifted_fcfa || 0)),
      total_recharged_fcfa: Math.round(Number(wallet?.total_recharged_fcfa || 0)),
      total_spent_fcfa: Math.round(Number(wallet?.total_spent_fcfa || 0)),
      welcome_credit_granted: Number(wallet?.welcome_credit_granted || 0) === 1,
      welcome_credit_granted_at: String(wallet?.welcome_credit_granted_at || ''),
      preferred_currency: String(wallet?.preferred_currency || 'XOF'),
      is_free_ads_enabled: Number(wallet?.is_free_ads_enabled || 0) === 1,
      active_allocations: activeCardAllocations,
    },
    campaigns: formattedCampaigns,
    ledger: ledger.map((l: any) => ({
      id: String(l.id),
      entry_type: String(l.entry_type || ''),
      amount_fcfa: Number(l.amount_fcfa || 0),
      balance_type: String(l.balance_type || 'paid'),
      campaign_id: String(l.campaign_id || ''),
      payment_reference: String(l.payment_reference || ''),
      note: String(l.note || ''),
      created_at: String(l.created_at || ''),
    })),
    plans: formattedPlans,
    dailyStats: dailyStatsRows.reverse().map((r: any) => ({
      day: String(r.day_key || ''),
      impressions: Number(r.impressions || 0),
      clicks: Number(r.clicks || 0),
      add_to_cart: Number(r.add_to_cart || 0),
      cliptok_leads: Number(r.cliptok_leads || 0),
      orders: Number(r.orders_count || 0),
      revenue: Number(r.revenue_fcfa || 0),
      spent: Number(r.spent_fcfa || 0),
    })),
  };
}
