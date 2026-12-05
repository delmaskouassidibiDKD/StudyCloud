/**
 * StudyMarket — Moteur de recommandation organique & score de qualité (Phase 1)
 *
 * Combine :
 *  1. Qualité & richesse produit (vidéo produit/boutique, réductions de prix réelles,
 *     multi-photos, description, caractéristiques spécifiques, avis, stock).
 *  2. Qualité & vitrine boutique (bannière vitrine, logo, horaires d'ouverture,
 *     description, localisation, conditions/retours, contact, badge vérifié).
 *  3. Affinité personnalisée par activité utilisateur (favoris, panier, partages,
 *     clics, vues pondérés dans le temps + commandes + vendeurs suivis + profil étudiant).
 *  4. Fraîcheur & anti-répétition (malus sur seenIds & produits déjà consultés/achetés,
 *     avec assouplissement automatique si le catalogue est petit).
 *  5. Rotation par session (sessionSeed stable en pagination, renouvelé à chaque visite)
 *     + ~20 % d'exploration + diversité anti-monopolisation (vendeur / catégorie).
 */

export interface UserProductInteractionRow {
  product_id: string;
  interaction_type?: string | null;
  created_at?: string | null;
}

export interface UserOrderRow {
  product_id?: string | null;
  seller_id?: string | null;
  created_at?: string | null;
}

export interface SellerVideoSummaryRow {
  seller_id?: string | null;
  product_id?: string | null;
}

export interface MarketplaceRankingInput {
  products: any[];
  userId?: string | null;
  sessionSeed?: string | null;
  seenIds?: string[];
  nowMs?: number;
  userProfile?: {
    school?: string | null;
    filiere?: string | null;
    country?: string | null;
  } | null;
  userMatiereNames?: string[];
  userFileKeywords?: string[];
  followedSellerIds?: string[];
  interactions?: UserProductInteractionRow[];
  cartProductIds?: string[];
  orders?: UserOrderRow[];
  sellerVideos?: SellerVideoSummaryRow[];
}

const STOP_WORDS = new Set([
  'pour', 'avec', 'sans', 'dans', 'plus', 'tres', 'très', 'bien', 'tout', 'tous',
  'cette', 'sont', 'être', 'etre', 'avoir', 'faire', 'comme', 'chez', 'vous', 'nous',
  'leur', 'leurs', 'mais', 'donc', 'alors', 'aussi', 'neuf', 'neuve', 'bon', 'bonne',
  'prix', 'promo', 'vente', 'achat', 'produit', 'article', 'qualite', 'qualité',
  'fcfa', 'xof', 'cfa', 'eur', 'usd', 'the', 'and', 'for', 'with', 'from',
]);

const INTERACTION_WEIGHTS: Record<string, number> = {
  favorite: 5.0,
  cart_add: 4.5,
  share: 3.5,
  click: 2.4,
  view: 1.0,
};

function normalizeText(value: unknown): string {
  return String(value ?? '').toLowerCase().trim();
}

function tokenize(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9à-ÿ]+/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function safeParseJson<T = unknown>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseNumericPrice(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;
  // Remove spaces, non-breaking spaces, currency letters
  const cleaned = str.replace(/[\s\u00A0,]/g, '').replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Hash déterministe FNV-1a → nombre dans [0, 1)
 * Permet une rotation fraîche à chaque nouveau sessionSeed tout en restant
 * 100 % stable pendant la pagination d'une même session.
 */
function hashToUnit(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

function getAgeDays(dateStr: unknown, nowMs: number): number {
  if (!dateStr) return 90;
  const ts = new Date(String(dateStr)).getTime();
  if (!Number.isFinite(ts)) return 90;
  return Math.max(0, (nowMs - ts) / (1000 * 60 * 60 * 24));
}

/**
 * Calcule le vrai pourcentage de réduction d'un produit (0 si aucune promo réelle).
 */
export function computeRealDiscountPercent(prod: any): number {
  const basePrice = parseNumericPrice(prod?.price);
  const promoPrice = parseNumericPrice(prod?.promo_price);
  const compareAt = parseNumericPrice(prod?.compare_at_price);
  const originalPrice = parseNumericPrice(prod?.original_price);

  if (basePrice && promoPrice && promoPrice < basePrice) {
    return Math.min(95, Math.round(((basePrice - promoPrice) / basePrice) * 100));
  }
  const higherRef = Math.max(compareAt || 0, originalPrice || 0);
  const effectivePrice = promoPrice || basePrice;
  if (effectivePrice && higherRef > effectivePrice) {
    return Math.min(95, Math.round(((higherRef - effectivePrice) / higherRef) * 100));
  }
  return 0;
}

function hasConfiguredBusinessHours(rawHours: unknown): boolean {
  const parsed = safeParseJson<any>(rawHours, null);
  if (!parsed) return false;
  if (typeof parsed === 'string') return parsed.trim().length >= 4;
  if (Array.isArray(parsed)) {
    return parsed.some((entry) => {
      if (!entry) return false;
      if (typeof entry === 'string') return entry.trim().length >= 3;
      if (typeof entry === 'object') {
        if (entry.closed === true || entry.isOpen === false) return false;
        return Boolean(entry.open || entry.close || entry.hours || entry.start || entry.end);
      }
      return false;
    });
  }
  if (typeof parsed === 'object') {
    const entries = Object.entries(parsed);
    if (entries.length === 0) return false;
    return entries.some(([, val]: [string, any]) => {
      if (!val) return false;
      if (typeof val === 'string') {
        const lower = val.toLowerCase().trim();
        return lower.length >= 3 && lower !== 'fermé' && lower !== 'ferme' && lower !== 'closed';
      }
      if (typeof val === 'object') {
        if (val.closed === true || val.isOpen === false || val.enabled === false) return false;
        return Boolean(val.open || val.close || val.start || val.end || val.hours || val.isOpen === true);
      }
      return Boolean(val);
    });
  }
  return false;
}

function countNonEmptyJsonItems(raw: unknown): number {
  const parsed = safeParseJson<any>(raw, null);
  if (!parsed) return 0;
  if (Array.isArray(parsed)) return parsed.filter((x) => x !== null && x !== undefined && x !== '').length;
  if (typeof parsed === 'object') {
    return Object.values(parsed).filter((v) => v !== null && v !== undefined && String(v).trim() !== '').length;
  }
  return 0;
}

/**
 * 1) Score qualité & richesse de la fiche produit (vidéo, promo, photos, infos spécifiques, avis, stock)
 */
export function computeProductQualityScore(
  prod: any,
  videoProductIds: Set<string>,
  videoSellerIds: Set<string>
): number {
  let score = 0;
  const prodId = String(prod?.id || '');
  const sellerId = String(prod?.seller_id || '');

  // A. Vidéo produit & vidéo vitrine liée
  const hasDirectVideo = typeof prod?.video_url === 'string' && prod.video_url.trim().length > 8;
  const hasLinkedShopVideo = prodId !== '' && videoProductIds.has(prodId);
  const hasSellerVideos = sellerId !== '' && videoSellerIds.has(sellerId);

  let videoPoints = 0;
  if (hasDirectVideo) videoPoints += 20;
  if (hasLinkedShopVideo) videoPoints += 16;
  videoPoints = Math.min(24, videoPoints);
  if (videoPoints === 0 && hasSellerVideos) {
    videoPoints += 6;
  }
  score += videoPoints;

  // B. Réductions de prix réelles + tarifs dégressifs/gros
  const discountPct = computeRealDiscountPercent(prod);
  if (discountPct >= 30) score += 18;
  else if (discountPct >= 15) score += 14;
  else if (discountPct >= 5) score += 10;
  else if (discountPct > 0) score += 5;

  const hasWholesaleOrTiered =
    Boolean(parseNumericPrice(prod?.wholesale_price)) ||
    countNonEmptyJsonItems(prod?.wholesale_params_json) > 0 ||
    countNonEmptyJsonItems(prod?.tiered_pricing_json) > 0;
  if (hasWholesaleOrTiered) {
    score += 4;
  }

  // C. Galerie photos
  const images = safeParseJson<unknown[]>(prod?.image_urls_json, []);
  const imageCount = Array.isArray(images)
    ? images.filter((u) => typeof u === 'string' && u.trim().length > 5).length
    : 0;
  if (imageCount >= 4) score += 8;
  else if (imageCount >= 2) score += 5;
  else if (imageCount === 1) score += 2;

  // D. Description & informations spécifiques du produit
  const descLen = String(prod?.description || '').trim().length;
  if (descLen >= 120) score += 5;
  else if (descLen >= 40) score += 3;

  let specificFieldsCount = 0;
  if (String(prod?.brand || '').trim().length >= 2) specificFieldsCount++;
  if (String(prod?.warranty || '').trim().length >= 2) specificFieldsCount++;
  if (String(prod?.condition_state || '').trim().length >= 2) specificFieldsCount++;
  if (String(prod?.origin_country || '').trim().length >= 2) specificFieldsCount++;
  if (String(prod?.prep_delay || '').trim().length >= 2) specificFieldsCount++;
  if (countNonEmptyJsonItems(prod?.dimensions_json) > 0) specificFieldsCount++;
  if (countNonEmptyJsonItems(prod?.custom_specs_json) > 0) specificFieldsCount++;
  if (countNonEmptyJsonItems(prod?.variants_json) > 0) specificFieldsCount++;
  score += Math.min(12, specificFieldsCount * 2);

  // E. Notes & avis réels
  const avgRating = Number(prod?.avg_rating || 0);
  const reviewsCount = Number(prod?.reviews_count || 0);
  if (reviewsCount >= 1) {
    if (avgRating >= 4.5) score += 8;
    else if (avgRating >= 4.0) score += 5;
    else if (avgRating >= 3.5) score += 2;
    else if (avgRating > 0 && avgRating < 2.5 && reviewsCount >= 2) score -= 8;
  }

  // F. Stock épuisé → malus pour éviter de pousser un article indisponible tout en haut
  if (prod?.stock_qty !== null && prod?.stock_qty !== undefined && prod?.stock_qty !== '') {
    const qty = Number(prod.stock_qty);
    if (Number.isFinite(qty) && qty <= 0) {
      score -= 25;
    }
  }

  return score;
}

/**
 * 2) Score qualité & complétude de la boutique (vitrine, logo, horaires, infos spécifiques, vérifiée)
 */
export function computeShopCompletenessScore(prod: any): number {
  let score = 0;

  // Vitrine / bannière
  if (typeof prod?.shop_banner_url === 'string' && prod.shop_banner_url.trim().length > 8) {
    score += 9;
  }

  // Logo / avatar boutique
  const logoUrl = String(prod?.shop_avatar_url || prod?.seller_avatar_url || '').trim();
  if (logoUrl.length > 8) {
    score += 7;
  }

  // Horaires d'ouverture renseignés
  if (hasConfiguredBusinessHours(prod?.shop_hours_json)) {
    score += 7;
  }

  // Description boutique
  if (String(prod?.shop_description || '').trim().length >= 20) {
    score += 4;
  }

  // Localisation (ville / pays)
  const hasCity = String(prod?.shop_city || '').trim().length >= 2;
  const hasCountry = String(prod?.shop_country || prod?.seller_country || '').trim().length >= 2;
  if (hasCity && hasCountry) score += 3;
  else if (hasCity || hasCountry) score += 1.5;

  // Catégorie boutique
  if (String(prod?.shop_category || '').trim().length >= 2) {
    score += 2;
  }

  // Informations spécifiques : conditions de vente / politique de retour
  const hasTerms = String(prod?.shop_terms_of_sale || '').trim().length >= 10;
  const hasReturns = String(prod?.shop_return_policy || '').trim().length >= 10;
  if (hasTerms && hasReturns) score += 4;
  else if (hasTerms || hasReturns) score += 2;

  // Contact direct (téléphone / WhatsApp)
  if (
    String(prod?.seller_phone || '').trim().length >= 6 ||
    String(prod?.seller_whatsapp || '').trim().length >= 6
  ) {
    score += 2;
  }

  // Bandeau promo vitrine
  if (String(prod?.shop_promo_banner_text || '').trim().length >= 5) {
    score += 2;
  }

  // Boutique vérifiée
  if (Number(prod?.shop_is_verified || 0) === 1 || prod?.shop_is_verified === true) {
    score += 6;
  }

  return score;
}

function getProductCategories(prod: any): string[] {
  const cats = new Set<string>();
  const primary = normalizeText(prod?.category);
  const sub = normalizeText(prod?.subcategory);
  if (primary) cats.add(primary);
  if (sub) cats.add(sub);
  const parsed = safeParseJson<unknown[]>(prod?.categories_json, []);
  if (Array.isArray(parsed)) {
    for (const c of parsed) {
      const nc = normalizeText(c);
      if (nc) cats.add(nc);
    }
  }
  return Array.from(cats);
}

/**
 * Moteur principal de classement organique Phase 1
 */
export function rankMarketplaceProducts(input: MarketplaceRankingInput): any[] {
  const {
    products,
    userId,
    sessionSeed,
    seenIds = [],
    nowMs = Date.now(),
    userProfile,
    userMatiereNames = [],
    userFileKeywords = [],
    followedSellerIds = [],
    interactions = [],
    cartProductIds = [],
    orders = [],
    sellerVideos = [],
  } = input;

  if (!Array.isArray(products) || products.length === 0) return [];

  // Graine de rotation : fournie par la session client, ou fenêtre horaire si absente
  const effectiveSeed =
    (sessionSeed && sessionSeed.trim()) ||
    `${userId || 'guest'}:${Math.floor(nowMs / (1000 * 60 * 30))}`;

  // Index des vidéos boutique (par produit & par vendeur)
  const videoProductIds = new Set<string>();
  const videoSellerIds = new Set<string>();
  for (const v of sellerVideos) {
    if (v?.product_id) videoProductIds.add(String(v.product_id));
    if (v?.seller_id) videoSellerIds.add(String(v.seller_id));
  }

  // Index rapide des produits par ID pour déduire l'affinité à partir des interactions
  const productById = new Map<string, any>();
  for (const p of products) {
    productById.set(String(p.id), p);
  }

  const followedSet = new Set(followedSellerIds.map((id) => String(id)));
  const seenSet = new Set(seenIds.map((id) => String(id)).filter(Boolean));
  const cartSet = new Set(cartProductIds.map((id) => String(id)).filter(Boolean));

  // Agrégation des signaux d'activité utilisateur
  const favoriteSet = new Set<string>();
  const viewedOrClickedSet = new Set<string>();
  const impressedOnlySet = new Set<string>();
  const purchasedProductSet = new Set<string>();
  const categoryAffinity = new Map<string, number>();
  const sellerAffinity = new Map<string, number>();
  const keywordAffinity = new Map<string, number>();
  const preferredPrices: number[] = [];

  const absorbProductAffinity = (prod: any, weight: number) => {
    if (!prod || weight <= 0) return;
    for (const cat of getProductCategories(prod)) {
      categoryAffinity.set(cat, (categoryAffinity.get(cat) || 0) + weight);
    }
    const sId = String(prod.seller_id || '');
    if (sId) {
      sellerAffinity.set(sId, (sellerAffinity.get(sId) || 0) + weight * 0.6);
    }
    const brand = normalizeText(prod.brand);
    if (brand.length >= 2) {
      keywordAffinity.set(brand, (keywordAffinity.get(brand) || 0) + weight * 1.4);
    }
    const kws = tokenize(`${prod.title || ''} ${prod.subcategory || ''}`).slice(0, 8);
    for (const kw of kws) {
      keywordAffinity.set(kw, (keywordAffinity.get(kw) || 0) + weight * 0.5);
    }
    const numPrice = parseNumericPrice(prod.promo_price) || parseNumericPrice(prod.price);
    if (numPrice) {
      preferredPrices.push(numPrice);
    }
  };

  for (const inter of interactions) {
    const pid = String(inter?.product_id || '');
    if (!pid) continue;
    const type = normalizeText(inter?.interaction_type || 'view');

    // Une impression écran (vue sans clic) indique que le produit a déjà été affiché
    // à l'utilisateur : ne pas le compter comme affinité positive, mais comme signal de fraîcheur.
    if (type === 'impression') {
      impressedOnlySet.add(pid);
      continue;
    }

    const baseWeight = INTERACTION_WEIGHTS[type] ?? 1.0;
    const ageDays = getAgeDays(inter?.created_at, nowMs);
    const decay = Math.exp(-ageDays / 14);
    const w = baseWeight * Math.max(0.2, decay);

    if (type === 'favorite') favoriteSet.add(pid);
    else if (type === 'cart_add') cartSet.add(pid);
    else if (type === 'view' || type === 'click') viewedOrClickedSet.add(pid);

    const refProd = productById.get(pid);
    if (refProd) {
      absorbProductAffinity(refProd, w);
    }
  }

  for (const pid of cartSet) {
    const refProd = productById.get(pid);
    if (refProd) absorbProductAffinity(refProd, 4.0);
  }

  for (const ord of orders) {
    const pid = String(ord?.product_id || '');
    const sid = String(ord?.seller_id || '');
    const ageDays = getAgeDays(ord?.created_at, nowMs);
    if (pid && ageDays <= 60) {
      purchasedProductSet.add(pid);
    }
    if (sid) {
      sellerAffinity.set(sid, (sellerAffinity.get(sid) || 0) + 4.0);
    }
    const refProd = pid ? productById.get(pid) : null;
    if (refProd) {
      absorbProductAffinity(refProd, 5.5 * Math.max(0.25, Math.exp(-ageDays / 30)));
    }
  }

  // Normalisation des poids d'affinité (pour éviter qu'un hyper-actif ne sature les scores)
  const maxCatAffinity = Math.max(1, ...Array.from(categoryAffinity.values()));
  const maxKwAffinity = Math.max(1, ...Array.from(keywordAffinity.values()));
  const maxSellerAffinity = Math.max(1, ...Array.from(sellerAffinity.values()));

  // Fourchette de prix médiane préférée
  let medianPreferredPrice: number | null = null;
  if (preferredPrices.length > 0) {
    preferredPrices.sort((a, b) => a - b);
    medianPreferredPrice = preferredPrices[Math.floor(preferredPrices.length / 2)];
  }

  const userSchool = normalizeText(userProfile?.school);
  const userFiliere = normalizeText(userProfile?.filiere);
  const userCountry = normalizeText(userProfile?.country);
  const cleanMatieres = userMatiereNames.map(normalizeText).filter(Boolean);
  const uniqueFileKeywords = Array.from(new Set(userFileKeywords.map(normalizeText).filter((w) => w.length >= 3))).slice(0, 40);

  // Assouplissement automatique de la pénalité "déjà vu" si l'utilisateur a déjà vu presque tout le catalogue
  const seenRatio = products.length > 0 ? seenSet.size / products.length : 0;
  const seenPenaltyFactor = seenRatio > 0.75 ? 0.35 : seenRatio > 0.5 ? 0.65 : 1.0;

  interface ScoredCandidate {
    product: any;
    totalScore: number;
    qualityScore: number;
    shopScore: number;
    affinityScore: number;
    discoveryScore: number;
    primaryCategory: string;
    sellerId: string;
    isSeen: boolean;
  }

  const candidates: ScoredCandidate[] = products.map((prod) => {
    const pid = String(prod.id || '');
    const sellerId = String(prod.seller_id || '');
    const pCategories = getProductCategories(prod);
    const primaryCategory = pCategories[0] || 'autres';
    const pTitle = normalizeText(prod.title);
    const pDesc = normalizeText(prod.description);
    const pBrand = normalizeText(prod.brand);
    const pSchool = normalizeText(prod.seller_school);
    const pFiliere = normalizeText(prod.seller_filiere);
    const pCountry = normalizeText(prod.shop_country || prod.seller_country);

    // 1. Qualité produit + qualité boutique (vidéo, réductions, vitrine, logo, horaires, infos spécifiques)
    const qualityScore = computeProductQualityScore(prod, videoProductIds, videoSellerIds);
    const shopScore = computeShopCompletenessScore(prod);

    // 2. Affinité personnalisée par activité + profil étudiant
    let affinityScore = 0;

    if (followedSet.has(sellerId)) {
      affinityScore += 32;
    }

    // Affinité catégories issue des interactions réelles
    let bestCatScore = 0;
    for (const cat of pCategories) {
      const raw = categoryAffinity.get(cat) || 0;
      if (raw > 0) {
        bestCatScore = Math.max(bestCatScore, (raw / maxCatAffinity) * 40);
      }
    }
    affinityScore += bestCatScore;

    // Affinité vendeur issue d'interactions/commandes passées
    const sAff = sellerAffinity.get(sellerId) || 0;
    if (sAff > 0) {
      affinityScore += Math.min(14, (sAff / maxSellerAffinity) * 14);
    }

    // Affinité mots-clés / marque issue des produits consultés/aimés
    let kwScore = 0;
    if (pBrand && keywordAffinity.has(pBrand)) {
      kwScore += ((keywordAffinity.get(pBrand) || 0) / maxKwAffinity) * 14;
    }
    const prodTokens = tokenize(`${pTitle} ${prod.subcategory || ''}`).slice(0, 10);
    let matchedAffinityKws = 0;
    for (const tok of prodTokens) {
      const w = keywordAffinity.get(tok);
      if (w) {
        kwScore += (w / maxKwAffinity) * 6;
        matchedAffinityKws++;
        if (matchedAffinityKws >= 3) break;
      }
    }
    affinityScore += Math.min(24, kwScore);

    // Affinité gamme de prix
    if (medianPreferredPrice) {
      const pPrice = parseNumericPrice(prod.promo_price) || parseNumericPrice(prod.price);
      if (pPrice) {
        const ratio = pPrice / medianPreferredPrice;
        if (ratio >= 0.4 && ratio <= 2.2) {
          affinityScore += 10;
        } else if (ratio >= 0.2 && ratio <= 3.5) {
          affinityScore += 4;
        }
      }
    }

    // Profil étudiant (filière, école, matières, pays, fichiers)
    if (
      userFiliere &&
      (pFiliere.includes(userFiliere) ||
        userFiliere.includes(pFiliere) ||
        pTitle.includes(userFiliere) ||
        pDesc.includes(userFiliere) ||
        pCategories.some((c) => c.includes(userFiliere)))
    ) {
      affinityScore += 22;
    }
    if (
      userSchool &&
      (pSchool.includes(userSchool) ||
        userSchool.includes(pSchool) ||
        pTitle.includes(userSchool) ||
        pDesc.includes(userSchool))
    ) {
      affinityScore += 18;
    }
    if (
      cleanMatieres.some(
        (m) =>
          pTitle.includes(m) ||
          pDesc.includes(m) ||
          pCategories.some((c) => c.includes(m) || m.includes(c))
      )
    ) {
      affinityScore += 18;
    }
    if (userCountry && pCountry && (pCountry.includes(userCountry) || userCountry.includes(pCountry))) {
      affinityScore += 10;
    }
    let matchedFileKws = 0;
    for (const kw of uniqueFileKeywords) {
      if (pTitle.includes(kw) || pDesc.includes(kw) || pCategories.some((c) => c.includes(kw))) {
        matchedFileKws++;
        if (matchedFileKws >= 3) break;
      }
    }
    affinityScore += matchedFileKws * 5;

    // 3. Récence & popularité équilibrée
    const ageDays = getAgeDays(prod.created_at, nowMs);
    const recencyScore = ageDays < 1 ? 18 : ageDays < 7 ? 12 : ageDays < 30 ? 6 : 1;
    const popularityScore = Math.min(
      14,
      (Number(prod.sales || 0) * 2.5) +
      (Number(prod.views || 0) * 0.15) +
      (Number(prod.favorites_count || 0) * 1.2)
    );

    // 4. Fraîcheur & anti-répétition (ne plus re-bloquer les mêmes produits en #1)
    const isSeen = seenSet.has(pid);
    const isFavoritedOrInCart = favoriteSet.has(pid) || cartSet.has(pid);
    const isViewedOrClicked = viewedOrClickedSet.has(pid);
    const isImpressedOnly = impressedOnlySet.has(pid) && !isViewedOrClicked && !isFavoritedOrInCart;
    const isRecentlyPurchased = purchasedProductSet.has(pid);

    let freshnessPenalty = 0;
    if (isRecentlyPurchased) {
      freshnessPenalty -= 38;
    } else if (isSeen) {
      freshnessPenalty -= (isFavoritedOrInCart ? 26 : 38) * seenPenaltyFactor;
    } else if (isViewedOrClicked && !isFavoritedOrInCart) {
      freshnessPenalty -= 18 * seenPenaltyFactor;
    } else if (isImpressedOnly) {
      // Produit déjà affiché à l'écran (≥ 1 s) sans clic : laisse progressivement place aux nouveautés
      freshnessPenalty -= 14 * seenPenaltyFactor;
    } else if (!isSeen && bestCatScore > 0) {
      // Bonus découverte ciblée : nouveau produit jamais affiché dans une catégorie aimée
      freshnessPenalty += 8;
    }

    // 5. Rotation déterministe par session (sessionSeed)
    // Produit une variation organique ±14 pts d'une session à l'autre, stable pendant le scroll
    const sessionUnit = hashToUnit(`${effectiveSeed}:${pid}`);
    const sessionJitter = (sessionUnit - 0.5) * 28;

    // Score de découverte (~20 % du fil) : privilégie produits de qualité + boutiques complètes + non vus + nouveautés
    const discoveryJitter = (hashToUnit(`disc:${effectiveSeed}:${pid}`) - 0.5) * 26;
    const discoveryScore =
      qualityScore * 0.9 +
      shopScore * 0.8 +
      recencyScore * 1.1 +
      (isSeen ? -40 * seenPenaltyFactor : 16) +
      (isRecentlyPurchased ? -40 : 0) +
      discoveryJitter;

    const totalScore =
      qualityScore +
      shopScore +
      affinityScore +
      recencyScore +
      popularityScore +
      freshnessPenalty +
      sessionJitter;

    return {
      product: {
        ...prod,
        _relevance_score: Math.round(totalScore),
        _quality_score: Math.round(qualityScore),
        _shop_quality_score: Math.round(shopScore),
      },
      totalScore,
      qualityScore,
      shopScore,
      affinityScore,
      discoveryScore,
      primaryCategory,
      sellerId,
      isSeen,
    };
  });

  // Pool principal (Exploitation ~80%) & Pool découverte (Exploration ~20%)
  const exploitPool = [...candidates].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    return hashToUnit(`${effectiveSeed}:tie:${b.product.id}`) - hashToUnit(`${effectiveSeed}:tie:${a.product.id}`);
  });

  const explorePool = [...candidates].sort((a, b) => {
    if (b.discoveryScore !== a.discoveryScore) return b.discoveryScore - a.discoveryScore;
    return hashToUnit(`disc:${effectiveSeed}:tie:${b.product.id}`) - hashToUnit(`disc:${effectiveSeed}:tie:${a.product.id}`);
  });

  // Mixage glissant avec diversité stricte :
  // - Max 2 produits consécutifs du même vendeur (idéalement 1 si alternative)
  // - Max 2 produits consécutifs de la même catégorie principale
  // - 1 slot d'exploration tous les 5 produits (positions 5, 10, 15...)
  const result: ScoredCandidate[] = [];
  const usedIds = new Set<string>();
  const recentSellers: string[] = [];
  const recentCategories: string[] = [];

  const canPlaceWithRule = (cand: ScoredCandidate, maxSellerRun: number, maxCatRun: number): boolean => {
    if (maxSellerRun > 0 && cand.sellerId) {
      let sellerRun = 0;
      for (let i = recentSellers.length - 1; i >= 0; i--) {
        if (recentSellers[i] === cand.sellerId) sellerRun++;
        else break;
      }
      if (sellerRun >= maxSellerRun) return false;
    }
    if (maxCatRun > 0 && cand.primaryCategory) {
      let catRun = 0;
      for (let i = recentCategories.length - 1; i >= 0; i--) {
        if (recentCategories[i] === cand.primaryCategory) catRun++;
        else break;
      }
      if (catRun >= maxCatRun) return false;
    }
    return true;
  };

  const pickFromPool = (pool: ScoredCandidate[], preferDifferentCat: boolean): ScoredCandidate | null => {
    const lastCat = recentCategories[recentCategories.length - 1] || '';
    const searchWindow = 40;

    // Passe 1 : diversité stricte (max 1 vendeur d'affilée, max 2 catégories d'affilée)
    let scanned = 0;
    for (const c of pool) {
      if (usedIds.has(String(c.product.id))) continue;
      scanned++;
      if (preferDifferentCat && lastCat && c.primaryCategory === lastCat && scanned < searchWindow) continue;
      if (canPlaceWithRule(c, 1, 2)) return c;
      if (scanned >= searchWindow) break;
    }

    // Passe 2 : diversité souple (max 2 vendeurs d'affilée, max 2 catégories d'affilée)
    scanned = 0;
    for (const c of pool) {
      if (usedIds.has(String(c.product.id))) continue;
      scanned++;
      if (canPlaceWithRule(c, 2, 2)) return c;
      if (scanned >= searchWindow) break;
    }

    // Passe 3 : premier candidat restant non utilisé
    for (const c of pool) {
      if (!usedIds.has(String(c.product.id))) return c;
    }
    return null;
  };

  while (result.length < candidates.length) {
    const slotIndex = result.length;
    const isExploreSlot = slotIndex > 0 && (slotIndex + 1) % 5 === 0;
    const chosen = isExploreSlot
      ? pickFromPool(explorePool, true) || pickFromPool(exploitPool, false)
      : pickFromPool(exploitPool, false);

    if (!chosen) break;
    usedIds.add(String(chosen.product.id));
    result.push(chosen);
    recentSellers.push(chosen.sellerId);
    recentCategories.push(chosen.primaryCategory);
  }

  return result.map((c) => c.product);
}

// ============================================================================
// PHASE 2 : AD RANK, PACING BUDGET JOURNALIER, FREQUENCY CAPPING & INJECTION
// ============================================================================

export interface SponsoredCampaignCandidate {
  product: any;
  campaignId: string;
  sellerId: string;
  adFormat: string;
  badge: string;
  priorityRank: number; // 0 = Payant, 1 = Privilège gratuit
  isFreePrivileged: boolean;
  dailyBudget: number;
  spentToday: number;
  billingModel: string;
  impressions: number;
  clicks: number;
  targetCategory?: string;
  keywords?: string[];
  targetingJson?: string;
  recentUserImpressions: number;
  recentUserClicked?: boolean;
}

export interface AdRankingUserContext {
  preferredCategories?: string[];
  preferredKeywords?: string[];
  userCountry?: string;
  userCity?: string;
  userFiliere?: string;
  userSchool?: string;
  activeCategory?: string;
  searchQuery?: string;
}

export interface InterleaveAdsOptions {
  sessionSeed?: string | null;
  userContext?: AdRankingUserContext;
  slotPositions?: number[]; // 0-indexed: default [1, 6, 12, 18, 24, 30, 36, 42, 48, 54] -> positions 2, 7, 13, 19...
  maxAds?: number;
}

export const DEFAULT_NATIVE_AD_SLOTS = [1, 6, 12, 18, 24, 30, 36, 42, 48, 54];

/**
 * Calcule le score AdRank d'une campagne pour un utilisateur donné :
 * - Priorité stricte : Payant (tier +1000) toujours devant Privilège gratuit (tier 0)
 * - Budget pacing journalier (skip si plafond journalier CPC/CPM atteint, atténuation > 80 %)
 * - Frequency capping (réduit la répétition pour un même utilisateur sur 24h)
 * - Pertinence utilisateur (catégories, mots-clés, pays/ville/filière, recherche/rayon actif)
 * - Qualité produit/boutique + taux de clic réel (CTR) + rotation déterministe par sessionSeed
 */
export function scoreSponsoredCandidate(
  cand: SponsoredCampaignCandidate,
  seed: string,
  userContext: AdRankingUserContext = {}
): { eligible: boolean; score: number } {
  const dailyBudget = Math.max(0, Number(cand.dailyBudget || 0));
  const spentToday = Math.max(0, Number(cand.spentToday || 0));
  const billing = normalizeText(cand.billingModel || 'pack_duration');

  // 1. Lissage / plafond journalier (Budget Pacing)
  if (dailyBudget > 0 && (billing === 'cpc' || billing === 'cpm') && spentToday >= dailyBudget) {
    return { eligible: false, score: -9999 };
  }
  let pacingAdjustment = 0;
  if (dailyBudget > 0 && spentToday >= dailyBudget * 0.8) {
    pacingAdjustment -= 16;
  } else if (dailyBudget > 0 && spentToday <= dailyBudget * 0.25) {
    pacingAdjustment += 6;
  }

  // 2. Priorité stricte Payant (0) > Privilège gratuit (1)
  const tierBase = cand.isFreePrivileged || cand.priorityRank === 1 ? 0 : 1000;

  // 3. Poids budgétaire logarithmique (un plus gros budget obtient plus de visibilité sans écraser la pertinence)
  const budgetScore = Math.log10(Math.max(100, dailyBudget || 1000)) * 12;

  // 4. Performance réelle (CTR)
  const imps = Math.max(0, Number(cand.impressions || 0));
  const clicks = Math.max(0, Number(cand.clicks || 0));
  const ctr = clicks / Math.max(25, imps);
  const ctrBonus = Math.min(20, ctr * 180);

  // 5. Pertinence utilisateur & contexte de navigation
  let relevanceScore = 0;
  const targetCat = normalizeText(cand.targetCategory || cand.product?.category);
  const prodCats = cand.product ? getProductCategories(cand.product) : targetCat ? [targetCat] : [];
  const campKeywords = (cand.keywords || []).map(normalizeText).filter(Boolean);
  const targeting = safeParseJson<Record<string, any>>(cand.targetingJson, {});
  const textBlob = normalizeText(
    `${cand.product?.title || ''} ${cand.product?.description || ''} ${cand.product?.brand || ''} ${targetCat} ${campKeywords.join(' ')}`
  );

  const activeCat = normalizeText(userContext.activeCategory);
  if (activeCat && activeCat !== 'tous' && activeCat !== 'all') {
    if (targetCat === activeCat || prodCats.some((c) => c.includes(activeCat) || activeCat.includes(c))) {
      relevanceScore += 22;
    }
  }

  const searchQ = normalizeText(userContext.searchQuery);
  if (searchQ) {
    const qTokens = tokenize(searchQ);
    let qMatches = 0;
    for (const qt of qTokens) {
      if (textBlob.includes(qt)) qMatches++;
    }
    if (qMatches > 0) {
      relevanceScore += Math.min(30, qMatches * 12);
    }
  }

  const prefCats = (userContext.preferredCategories || []).map(normalizeText).filter(Boolean);
  if (prefCats.length > 0 && prodCats.some((c) => prefCats.some((pc) => c === pc || c.includes(pc) || pc.includes(c)))) {
    relevanceScore += 20;
  }

  const prefKws = (userContext.preferredKeywords || []).map(normalizeText).filter(Boolean);
  let kwMatches = 0;
  for (const kw of prefKws) {
    if (textBlob.includes(kw)) {
      kwMatches++;
      if (kwMatches >= 3) break;
    }
  }
  relevanceScore += kwMatches * 5;

  // Ciblage géographique / académique configuré sur la campagne
  const targetCountries = Array.isArray(targeting?.countries)
    ? targeting.countries.map(normalizeText)
    : targeting?.country
      ? [normalizeText(targeting.country)]
      : [];
  const uCountry = normalizeText(userContext.userCountry);
  if (uCountry && targetCountries.length > 0 && targetCountries.some((tc) => tc.includes(uCountry) || uCountry.includes(tc))) {
    relevanceScore += 10;
  }
  const targetFiliere = normalizeText(targeting?.filiere || '');
  const uFiliere = normalizeText(userContext.userFiliere);
  if (uFiliere && targetFiliere && (targetFiliere.includes(uFiliere) || uFiliere.includes(targetFiliere))) {
    relevanceScore += 10;
  }

  // 6. Qualité produit & boutique (héritée de la Phase 1)
  const qualityBonus =
    Number(cand.product?._quality_score || 0) * 0.25 +
    Number(cand.product?._shop_quality_score || 0) * 0.2;

  // 7. Plafond de fréquence par utilisateur (Frequency Capping 24h)
  const recentImps = Math.max(0, Number(cand.recentUserImpressions || 0));
  let freqPenalty = 0;
  if (recentImps >= 5 && !cand.recentUserClicked) {
    freqPenalty -= 55;
  } else if (recentImps >= 3) {
    freqPenalty -= 28;
  } else if (recentImps >= 1) {
    freqPenalty -= 9;
  }

  // 8. Rotation équitable par sessionSeed
  const jitter = (hashToUnit(`ad:${seed}:${cand.campaignId}:${cand.product?.id || ''}`) - 0.5) * 18;

  return {
    eligible: true,
    score: tierBase + budgetScore + ctrBonus + relevanceScore + qualityBonus + pacingAdjustment + freqPenalty + jitter,
  };
}

/**
 * Intercale proprement les produits sponsorisés aux emplacements natifs (positions 2, 7, 13, 19…)
 * dans le fil organique Phase 1, sans doublons et sans 2 pubs consécutives du même vendeur.
 */
export function interleaveSponsoredProducts(
  organicProducts: any[],
  sponsoredCandidates: SponsoredCampaignCandidate[],
  options: InterleaveAdsOptions = {}
): any[] {
  if (!Array.isArray(organicProducts) || organicProducts.length === 0) return [];
  if (!Array.isArray(sponsoredCandidates) || sponsoredCandidates.length === 0) return organicProducts;

  const seed = (options.sessionSeed && options.sessionSeed.trim()) || 'default-ad-seed';
  const slots = options.slotPositions && options.slotPositions.length > 0 ? options.slotPositions : DEFAULT_NATIVE_AD_SLOTS;
  const maxAds = Math.min(options.maxAds ?? slots.length, Math.max(1, Math.floor(organicProducts.length / 4)));

  // Dédupliquer par produit en gardant la meilleure campagne (Payant avant Privilège gratuit)
  const bestByProductId = new Map<string, { cand: SponsoredCampaignCandidate; score: number }>();
  for (const cand of sponsoredCandidates) {
    const pid = String(cand?.product?.id || '');
    if (!pid) continue;
    const evalRes = scoreSponsoredCandidate(cand, seed, options.userContext);
    if (!evalRes.eligible) continue;
    const prev = bestByProductId.get(pid);
    if (!prev || evalRes.score > prev.score) {
      bestByProductId.set(pid, { cand, score: evalRes.score });
    }
  }

  const rankedPool = Array.from(bestByProductId.values()).sort((a, b) => b.score - a.score);
  if (rankedPool.length === 0) return organicProducts;

  // Sélectionner jusqu'à maxAds en évitant 2 pubs consécutives du même vendeur
  const selectedAds: Array<{ cand: SponsoredCampaignCandidate; score: number }> = [];
  const usedAdProdIds = new Set<string>();
  let lastAdSellerId = '';

  while (selectedAds.length < maxAds && selectedAds.length < rankedPool.length) {
    let pick = rankedPool.find(
      (entry) =>
        !usedAdProdIds.has(String(entry.cand.product.id)) &&
        String(entry.cand.sellerId) !== lastAdSellerId
    );
    if (!pick) {
      pick = rankedPool.find((entry) => !usedAdProdIds.has(String(entry.cand.product.id)));
    }
    if (!pick) break;
    usedAdProdIds.add(String(pick.cand.product.id));
    lastAdSellerId = String(pick.cand.sellerId || '');
    selectedAds.push(pick);
  }

  // Retirer du fil organique les produits promus en slots sponsorisés (zéro doublon)
  const remainingOrganic = organicProducts.filter((p) => !usedAdProdIds.has(String(p.id)));

  const output: any[] = [];
  let orgIdx = 0;
  let adIdx = 0;
  const targetTotal = remainingOrganic.length + selectedAds.length;

  for (let pos = 0; pos < targetTotal; pos++) {
    const isNativeAdSlot = adIdx < selectedAds.length && slots[adIdx] === pos;
    if (isNativeAdSlot) {
      const { cand, score } = selectedAds[adIdx];
      output.push({
        ...cand.product,
        is_boosted: true,
        isBoosted: true,
        _ad_is_sponsored: true,
        _ad_campaign_id: cand.campaignId,
        _ad_badge: cand.badge,
        _ad_format: cand.adFormat,
        _ad_priority_rank: cand.priorityRank,
        _ad_rank_score: Math.round(score),
        _ad_slot_index: pos,
      });
      adIdx++;
    } else if (orgIdx < remainingOrganic.length) {
      output.push(remainingOrganic[orgIdx++]);
    } else if (adIdx < selectedAds.length) {
      const { cand, score } = selectedAds[adIdx];
      output.push({
        ...cand.product,
        is_boosted: true,
        isBoosted: true,
        _ad_is_sponsored: true,
        _ad_campaign_id: cand.campaignId,
        _ad_badge: cand.badge,
        _ad_format: cand.adFormat,
        _ad_priority_rank: cand.priorityRank,
        _ad_rank_score: Math.round(score),
        _ad_slot_index: pos,
      });
      adIdx++;
    }
  }

  return output;
}

/**
 * Trie les bannières carrousel, offres flash et boutiques à la une
 * selon AdRank (Payant > Privilège gratuit + pertinence + pacing + frequency cap + rotation sessionSeed).
 */
export function rankAdPlacements<T extends { campaignId: string; isFreePrivileged?: boolean; targetCategory?: string; keywords?: string[] }>(
  items: T[],
  metaByCampaignId: Map<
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
  >,
  seed: string,
  userContext: AdRankingUserContext = {}
): T[] {
  if (!Array.isArray(items) || items.length <= 1) return items;
  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    const meta = metaByCampaignId.get(String(item.campaignId)) || {
      dailyBudget: 1000,
      spentToday: 0,
      billingModel: 'pack_duration',
      impressions: 0,
      clicks: 0,
      recentUserImpressions: 0,
    };
    const res = scoreSponsoredCandidate(
      {
        product: { id: item.campaignId, category: item.targetCategory || '' },
        campaignId: item.campaignId,
        sellerId: '',
        adFormat: 'placement',
        badge: '',
        priorityRank: item.isFreePrivileged ? 1 : 0,
        isFreePrivileged: Boolean(item.isFreePrivileged),
        dailyBudget: meta.dailyBudget,
        spentToday: meta.spentToday,
        billingModel: meta.billingModel,
        impressions: meta.impressions,
        clicks: meta.clicks,
        targetCategory: item.targetCategory || '',
        keywords: item.keywords || [],
        targetingJson: meta.targetingJson || '{}',
        recentUserImpressions: meta.recentUserImpressions,
        recentUserClicked: meta.recentUserClicked,
      },
      seed,
      userContext
    );
    if (res.eligible) {
      scored.push({ item, score: res.score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}

