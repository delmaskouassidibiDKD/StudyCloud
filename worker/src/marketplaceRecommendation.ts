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

export interface CollectiveEngagementRow {
  user_id: string;
  product_id: string;
  signal_type: string;
  created_at?: string | null;
}

export interface CollectiveSearchDemandRow {
  query_norm: string;
  search_count: number;
  last_searched_at?: string | null;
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
  communitySignals?: CollectiveEngagementRow[];
  communitySearches?: CollectiveSearchDemandRow[];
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

const COLLECTIVE_SIGNAL_WEIGHTS: Record<string, number> = {
  order: 10.0,
  cart_add: 6.5,
  review: 5.5,
  favorite: 4.5,
  share: 4.0,
  click: 2.2,
  view: 1.2,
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

  // E. Notes & avis réels du produit (pondérés par volume d'avis pour la fiabilité)
  const avgRating = Number(prod?.avg_rating || 0);
  const reviewsCount = Number(prod?.reviews_count || 0);
  if (reviewsCount >= 1) {
    const confidenceBonus = Math.min(4, Math.floor(Math.log2(reviewsCount + 1)));
    if (avgRating >= 4.5) score += 8 + confidenceBonus;
    else if (avgRating >= 4.0) score += 5 + Math.min(3, confidenceBonus);
    else if (avgRating >= 3.5) score += 2;
    else if (avgRating > 0 && avgRating < 2.5 && reviewsCount >= 2) score -= 9;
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

  // Note globale réelle de la boutique (moyenne de tous les avis produits de la boutique)
  const shopAvgRating = Number(prod?.shop_avg_rating || 0);
  const shopReviewsCount = Number(prod?.shop_reviews_count || 0);
  if (shopReviewsCount >= 1) {
    const shopConfidence = Math.min(3, Math.max(0, Math.floor(Math.log2(shopReviewsCount + 1) - 1)));
    if (shopAvgRating >= 4.6) score += 9 + shopConfidence;
    else if (shopAvgRating >= 4.2) score += 6 + Math.min(2, shopConfidence);
    else if (shopAvgRating >= 3.8) score += 3;
    else if (shopAvgRating > 0 && shopAvgRating < 2.8 && shopReviewsCount >= 3) score -= 8;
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
 * PHASE 5 — Intelligence collective :
 * 1) Tendances collectives récentes (commandes > paniers > avis/commentaires > favoris > partages > clics)
 *    Dédupliquées par (utilisateur, produit, type d'action) avec décroissance temporelle.
 */
export function computeCollectiveTrendScores(
  signals: CollectiveEngagementRow[] = [],
  nowMs = Date.now(),
  excludeUserId?: string | null
): Map<string, { score: number; uniqueUsers: number; rawWeight: number }> {
  const result = new Map<string, { score: number; uniqueUsers: number; rawWeight: number }>();
  if (!Array.isArray(signals) || signals.length === 0) return result;

  const excludedUid = String(excludeUserId || '').trim();
  const dedupedWeight = new Map<string, { pid: string; uid: string; weight: number }>();

  for (const row of signals) {
    const uid = String(row?.user_id || '').trim();
    const pid = String(row?.product_id || '').trim();
    if (!uid || !pid) continue;
    if (excludedUid && uid === excludedUid) continue;

    const sigType = normalizeText(row?.signal_type);
    if (sigType === 'impression') continue;
    const baseW = COLLECTIVE_SIGNAL_WEIGHTS[sigType];
    if (!baseW) continue;

    const ageDays = getAgeDays(row?.created_at, nowMs);
    if (ageDays > 35) continue;
    const decay = Math.max(0.18, Math.exp(-ageDays / 10));
    const w = baseW * decay;

    const key = `${uid}::${pid}::${sigType}`;
    const prev = dedupedWeight.get(key);
    if (!prev || w > prev.weight) {
      dedupedWeight.set(key, { pid, uid, weight: w });
    }
  }

  const accByProduct = new Map<string, { rawWeight: number; users: Set<string> }>();
  for (const entry of dedupedWeight.values()) {
    let cur = accByProduct.get(entry.pid);
    if (!cur) {
      cur = { rawWeight: 0, users: new Set<string>() };
      accByProduct.set(entry.pid, cur);
    }
    cur.rawWeight += entry.weight;
    cur.users.add(entry.uid);
  }

  for (const [pid, acc] of accByProduct.entries()) {
    const uniqueUsers = acc.users.size;
    const score = Math.min(34, Math.log1p(acc.rawWeight) * 9.5) + Math.min(10, uniqueUsers * 2.0);
    result.set(pid, { score, uniqueUsers, rawWeight: acc.rawWeight });
  }

  return result;
}

/**
 * PHASE 5 — Demande de recherche collective :
 * Valorise les produits qui correspondent aux mots-clés les plus recherchés récemment
 * par l'ensemble de la communauté StudyMarket.
 */
export function computeCollectiveSearchDemandScore(
  prod: any,
  searches: CollectiveSearchDemandRow[] = [],
  nowMs = Date.now()
): number {
  if (!prod || !Array.isArray(searches) || searches.length === 0) return 0;

  const titleN = normalizeSearchText(prod.title);
  const brandN = normalizeSearchText(`${prod.brand || ''} ${prod.sku || ''}`);
  const catN = normalizeSearchText(
    `${prod.category || ''} ${prod.subcategory || ''} ${prod.categories_json || ''} ${prod.resolved_shop_category_name || ''}`
  );
  const descN = normalizeSearchText(`${prod.description || ''} ${prod.keywords || ''} ${prod.tags_json || ''}`);
  const primaryHay = `${titleN} ${brandN} ${catN}`;

  let totalSignal = 0;
  for (const entry of searches) {
    const qNorm = normalizeSearchText(entry?.query_norm);
    const cnt = Number(entry?.search_count || 0);
    if (qNorm.length < 2 || cnt <= 0) continue;

    const tokens = Array.from(new Set(qNorm.split(/\s+/).filter((t) => t.length >= 2))).slice(0, 5);
    const effectiveTokens = tokens.length > 0 ? tokens : [qNorm];

    let matchFactor = 0;
    if (titleN && (titleN === qNorm || hasWordStartMatch(titleN, qNorm))) {
      matchFactor = 1.0;
    } else if (brandN && hasWordStartMatch(brandN, qNorm)) {
      matchFactor = 0.82;
    } else if (catN && hasWordStartMatch(catN, qNorm)) {
      matchFactor = 0.75;
    } else if (effectiveTokens.length > 1 && effectiveTokens.every((tk) => hasWordStartMatch(primaryHay, tk))) {
      matchFactor = 0.72;
    } else if (qNorm.length >= 3 && descN && hasWordStartMatch(descN, qNorm)) {
      matchFactor = 0.38;
    }

    if (matchFactor <= 0) continue;

    const ageDays = entry?.last_searched_at ? getAgeDays(entry.last_searched_at, nowMs) : 3;
    const decay = Math.max(0.25, Math.exp(-ageDays / 10));
    totalSignal += matchFactor * Math.log1p(cnt) * decay;
  }

  return Math.min(22, totalSignal * 5.2);
}

/**
 * Construit le graphe pondéré utilisateur -> produit à partir des signaux communautaires
 * (en excluant l'utilisateur actif et les impressions passives).
 */
function buildOtherUsersProductGraph(
  signals: CollectiveEngagementRow[],
  nowMs: number,
  excludeUserId?: string | null
): Map<string, Map<string, number>> {
  const excludedUid = String(excludeUserId || '').trim();
  const byUser = new Map<string, Map<string, number>>();
  const seenTriple = new Set<string>();

  for (const row of signals) {
    const uid = String(row?.user_id || '').trim();
    const pid = String(row?.product_id || '').trim();
    if (!uid || !pid) continue;
    if (excludedUid && uid === excludedUid) continue;

    const sigType = normalizeText(row?.signal_type);
    if (sigType === 'impression') continue;
    const baseW = COLLECTIVE_SIGNAL_WEIGHTS[sigType];
    if (!baseW) continue;

    const triple = `${uid}::${pid}::${sigType}`;
    if (seenTriple.has(triple)) continue;
    seenTriple.add(triple);

    const ageDays = getAgeDays(row?.created_at, nowMs);
    if (ageDays > 45) continue;
    const decay = Math.max(0.2, Math.exp(-ageDays / 18));
    const w = baseW * decay;

    let userProds = byUser.get(uid);
    if (!userProds) {
      userProds = new Map<string, number>();
      byUser.set(uid, userProds);
    }
    userProds.set(pid, Math.min(22, (userProds.get(pid) || 0) + w));
  }

  return byUser;
}

/**
 * PHASE 5 — Filtrage collaboratif utilisateur (Accueil) :
 * « Les autres utilisateurs ayant aimé, mis au panier, commenté ou commandé les mêmes articles que vous
 *   ont aussi aimé / commandé ces produits. »
 */
export function computeCollaborativeScoresForUser(
  seedProductWeights: Map<string, number>,
  communitySignals: CollectiveEngagementRow[] = [],
  nowMs = Date.now(),
  excludeUserId?: string | null
): Map<string, number> {
  const scores = new Map<string, number>();
  if (seedProductWeights.size === 0 || !Array.isArray(communitySignals) || communitySignals.length === 0) {
    return scores;
  }

  const byUser = buildOtherUsersProductGraph(communitySignals, nowMs, excludeUserId);
  const rawAcc = new Map<string, { weight: number; neighbors: number }>();

  for (const userProds of byUser.values()) {
    if (userProds.size < 2) continue;

    let overlap = 0;
    for (const [seedPid, seedW] of seedProductWeights.entries()) {
      const otherW = userProds.get(seedPid);
      if (otherW) {
        overlap += Math.min(seedW, otherW);
      }
    }
    if (overlap <= 0) continue;

    const similarity = Math.min(4.5, overlap / Math.sqrt(userProds.size + 1));
    for (const [candPid, candW] of userProds.entries()) {
      if (seedProductWeights.has(candPid)) continue;
      const prev = rawAcc.get(candPid) || { weight: 0, neighbors: 0 };
      prev.weight += similarity * Math.log1p(candW);
      prev.neighbors += 1;
      rawAcc.set(candPid, prev);
    }
  }

  for (const [pid, acc] of rawAcc.entries()) {
    const score = Math.min(36, Math.log1p(acc.weight) * 12.0) + Math.min(8, acc.neighbors * 2.2);
    scores.set(pid, Math.min(44, score));
  }

  return scores;
}

/**
 * PHASE 5 — Filtrage collaboratif item-à-item (Fiche produit : "Produits recommandés" & "Dans la boutique") :
 * « Les autres utilisateurs qui ont consulté, aimé, ajouté au panier ou commandé CE produit
 *   ont aussi aimé / commandé ceux-ci. »
 */
export function computeCollaborativeScoresForItem(
  anchorProductId: string,
  communitySignals: CollectiveEngagementRow[] = [],
  nowMs = Date.now(),
  excludeUserId?: string | null
): Map<string, { score: number; coUsers: number }> {
  const scores = new Map<string, { score: number; coUsers: number }>();
  const anchorId = String(anchorProductId || '').trim();
  if (!anchorId || !Array.isArray(communitySignals) || communitySignals.length === 0) {
    return scores;
  }

  const byUser = buildOtherUsersProductGraph(communitySignals, nowMs, excludeUserId);
  const rawAcc = new Map<string, { weight: number; coUsers: number }>();

  for (const userProds of byUser.values()) {
    const anchorW = userProds.get(anchorId);
    if (!anchorW || userProds.size < 2) continue;

    const norm = Math.sqrt(userProds.size);
    for (const [otherPid, otherW] of userProds.entries()) {
      if (otherPid === anchorId) continue;
      const pairStrength = (Math.sqrt(anchorW * otherW) / norm) * 1.4;
      const prev = rawAcc.get(otherPid) || { weight: 0, coUsers: 0 };
      prev.weight += pairStrength;
      prev.coUsers += 1;
      rawAcc.set(otherPid, prev);
    }
  }

  for (const [pid, acc] of rawAcc.entries()) {
    const score = Math.min(42, Math.log1p(acc.weight) * 11.5 + Math.min(8, acc.coUsers * 2.0));
    scores.set(pid, { score, coUsers: acc.coUsers });
  }

  return scores;
}

/**
 * Moteur principal de classement organique (Phases 1 + 5 : Qualité + Activité perso + Intelligence collective + Filtrage collaboratif)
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
    communitySignals = [],
    communitySearches = [],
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

  // Graines de produits de l'utilisateur actif pour le filtrage collaboratif
  const userSeedProductWeights = new Map<string, number>();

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

    userSeedProductWeights.set(pid, Math.min(20, (userSeedProductWeights.get(pid) || 0) + w));

    const refProd = productById.get(pid);
    if (refProd) {
      absorbProductAffinity(refProd, w);
    }
  }

  for (const pid of cartSet) {
    userSeedProductWeights.set(pid, Math.min(20, (userSeedProductWeights.get(pid) || 0) + 5.5));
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
    if (pid) {
      userSeedProductWeights.set(
        pid,
        Math.min(24, (userSeedProductWeights.get(pid) || 0) + 9.0 * Math.max(0.25, Math.exp(-ageDays / 30)))
      );
    }
    if (sid) {
      sellerAffinity.set(sid, (sellerAffinity.get(sid) || 0) + 4.0);
    }
    const refProd = pid ? productById.get(pid) : null;
    if (refProd) {
      absorbProductAffinity(refProd, 5.5 * Math.max(0.25, Math.exp(-ageDays / 30)));
    }
  }

  // Intelligence collective & filtrage collaboratif issus des AUTRES utilisateurs
  const collectiveTrendMap = computeCollectiveTrendScores(communitySignals, nowMs, userId);
  const collabUserMap = computeCollaborativeScoresForUser(userSeedProductWeights, communitySignals, nowMs, userId);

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

    // 3. Récence, popularité historique & intelligence collective des AUTRES utilisateurs
    const ageDays = getAgeDays(prod.created_at, nowMs);
    const recencyScore = ageDays < 1 ? 18 : ageDays < 7 ? 12 : ageDays < 30 ? 6 : 1;
    const popularityScore = Math.min(
      14,
      (Number(prod.sales || 0) * 2.5) +
      (Number(prod.views || 0) * 0.15) +
      (Number(prod.favorites_count || 0) * 1.2)
    );
    const collectiveTrendScore = collectiveTrendMap.get(pid)?.score || 0;
    const searchDemandScore = computeCollectiveSearchDemandScore(prod, communitySearches, nowMs);
    const collabScore = purchasedProductSet.has(pid) ? 0 : (collabUserMap.get(pid) || 0);
    const collectiveScore = collectiveTrendScore + searchDemandScore + collabScore;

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
      freshnessPenalty -= (isFavoritedOrInCart ? 38 : 42) * seenPenaltyFactor;
    } else if (isViewedOrClicked && !isFavoritedOrInCart) {
      freshnessPenalty -= 18 * seenPenaltyFactor;
    } else if (isImpressedOnly) {
      // Produit déjà affiché à l'écran (≥ 1 s) sans clic : laisse progressivement place aux nouveautés
      freshnessPenalty -= 14 * seenPenaltyFactor;
    } else if (!isSeen && (bestCatScore > 0 || collectiveScore >= 12)) {
      // Bonus découverte ciblée : nouveau produit jamais affiché dans une catégorie aimée ou plébiscité par la communauté
      freshnessPenalty += 8;
    }

    // 5. Rotation déterministe par session (sessionSeed)
    // Produit une variation organique ±14 pts d'une session à l'autre, stable pendant le scroll
    const sessionUnit = hashToUnit(`${effectiveSeed}:${pid}`);
    const sessionJitter = (sessionUnit - 0.5) * 28;

    // Score de découverte (~20 % du fil) : qualité + tendances collectives + recherches populaires + non vus + nouveautés
    const discoveryJitter = (hashToUnit(`disc:${effectiveSeed}:${pid}`) - 0.5) * 26;
    const discoveryScore =
      qualityScore * 0.9 +
      shopScore * 0.8 +
      recencyScore * 1.1 +
      collectiveTrendScore * 0.75 +
      searchDemandScore * 0.8 +
      collabScore * 0.6 +
      (isSeen ? -40 * seenPenaltyFactor : 16) +
      (isRecentlyPurchased ? -40 : 0) +
      discoveryJitter;

    const totalScore =
      qualityScore +
      shopScore +
      affinityScore +
      recencyScore +
      popularityScore +
      collectiveScore +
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
  flashEndAt?: string;
  flashDiscountPct?: number;
}

export interface AdCardSeenRecord {
  count: number;
  lastSeenMs: number;
  clicked: boolean;
}

export interface AdRankingUserContext {
  userId?: string;
  preferredCategories?: string[];
  preferredKeywords?: string[];
  userDomainKeywords?: string[];
  likedProductIds?: string[];
  userCountry?: string;
  userCity?: string;
  userFiliere?: string;
  userSchool?: string;
  activeCategory?: string;
  searchQuery?: string;
  cardImpressions72h?: Map<string, AdCardSeenRecord>;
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
    if (kw.length >= 3 && textBlob.includes(kw)) {
      kwMatches++;
      if (kwMatches >= 4) break;
    }
  }
  relevanceScore += kwMatches * 6;

  // Domaine d'inscription de l'utilisateur (filière, établissement, matières suivies)
  const domainKws = (userContext.userDomainKeywords || []).map(normalizeText).filter((k) => k.length >= 3);
  let domainMatches = 0;
  for (const dk of domainKws) {
    if (textBlob.includes(dk)) {
      domainMatches++;
      if (domainMatches >= 3) break;
    }
  }
  if (domainMatches > 0) {
    relevanceScore += Math.min(26, domainMatches * 11);
  }

  // Affinité forte si le produit appartient aux articles aimés / mis en favoris / panier par cet utilisateur
  const candProdId = String(cand.product?.id || '');
  if (candProdId && Array.isArray(userContext.likedProductIds) && userContext.likedProductIds.includes(candProdId)) {
    relevanceScore += 18;
  }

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
  if (uFiliere) {
    if (targetFiliere && (targetFiliere.includes(uFiliere) || uFiliere.includes(targetFiliere))) {
      relevanceScore += 14;
    } else if (textBlob.includes(uFiliere)) {
      relevanceScore += 12;
    }
  }
  const uSchool = normalizeText(userContext.userSchool);
  if (uSchool && textBlob.includes(uSchool)) {
    relevanceScore += 8;
  }

  // 6. Qualité produit & boutique (héritée de la Phase 1)
  const qualityBonus =
    Number(cand.product?._quality_score || 0) * 0.25 +
    Number(cand.product?._shop_quality_score || 0) * 0.2;

  // 7. Plafond de fréquence intelligent PAR CARTE (attendre minutes / heures / jours avant de remonter la même carte)
  const recentImps = Math.max(0, Number(cand.recentUserImpressions || 0));
  const cardKey = `${cand.campaignId}:${candProdId}`;
  const cardSeen = userContext.cardImpressions72h?.get(cardKey);
  const nowMs = Date.now();
  let freqPenalty = 0;

  if (cardSeen) {
    const minutesSinceLastSeen = cardSeen.lastSeenMs > 0 ? (nowMs - cardSeen.lastSeenMs) / 60000 : 9999;
    if (minutesSinceLastSeen < 35 && !cardSeen.clicked) {
      // Carte vue très récemment sans clic : mise en pause temporaire pour laisser d'autres cartes défiler
      freqPenalty -= 95;
    } else if (minutesSinceLastSeen < 240 && cardSeen.count >= 2 && !cardSeen.clicked) {
      // Vue plusieurs fois dans les dernières heures : attente plus longue (heures / jours)
      freqPenalty -= 75;
    } else if (cardSeen.count >= 3 && !cardSeen.clicked) {
      freqPenalty -= 60;
    } else if (cardSeen.count >= 1) {
      freqPenalty -= 22;
    }
  } else {
    // Bonus d'exploration : carte encore jamais étudiée auprès de cet utilisateur
    freqPenalty += 14;
  }

  if (recentImps >= 6 && !cand.recentUserClicked) {
    freqPenalty -= 35;
  } else if (recentImps >= 3) {
    freqPenalty -= 14;
  }

  // 8. Rotation équitable par vague utilisateur + fenêtre temporelle (utilisateurs différents = cartes différentes)
  const jitter = (hashToUnit(`ad:${seed}:${cand.campaignId}:${candProdId}`) - 0.5) * 24;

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

export interface RankAdPlacementsOptions {
  maxPerCampaign?: number;
  maxPerSeller?: number;
  maxTotal?: number;
}

/**
 * Trie et sélectionne les cartes individuelles (carrousel, offres flash, boutiques à la une)
 * via l'algorithme intelligent StudyMarket :
 * - Étudie le domaine d'inscription et les affinités produits de chaque utilisateur
 * - Ne diffuse PAS toutes les cartes d'une campagne d'un coup : choisit 1 à 2 cartes pertinentes par campagne
 *   puis fait tourner les autres cartes au fil des minutes / jours et selon les utilisateurs.
 */
export function rankAdPlacements<
  T extends {
    campaignId: string;
    sellerId?: string;
    productId?: string;
    title?: string;
    subtitle?: string;
    isFreePrivileged?: boolean;
    targetCategory?: string;
    keywords?: string[];
  }
>(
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
  userContext: AdRankingUserContext = {},
  options: RankAdPlacementsOptions = {}
): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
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
    const pid = String(item.productId || item.campaignId);
    const res = scoreSponsoredCandidate(
      {
        product: {
          id: pid,
          title: item.title || '',
          description: item.subtitle || '',
          category: item.targetCategory || '',
        },
        campaignId: item.campaignId,
        sellerId: String(item.sellerId || ''),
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

  const maxPerCampaign = Math.max(1, Number(options.maxPerCampaign || 2));
  const maxPerSeller = Math.max(1, Number(options.maxPerSeller || 2));
  const maxTotal = Math.max(1, Number(options.maxTotal || 12));

  // Sélection progressive & équilibrée :
  // - Limite le nombre de cartes d'une même campagne/boutique affichées au même moment à un utilisateur
  // - Alterne entre vendeurs pour une découverte naturelle, sans jamais inonder le carrousel
  const picked: T[] = [];
  const countByCampaign = new Map<string, number>();
  const countBySeller = new Map<string, number>();
  const usedCardKeys = new Set<string>();
  let lastSellerId = '';

  const pickPass = (avoidSameSellerRun: boolean) => {
    for (const entry of scored) {
      if (picked.length >= maxTotal) break;
      const cid = String(entry.item.campaignId || '');
      const sid = String(entry.item.sellerId || cid);
      const cardKey = `${cid}:${String(entry.item.productId || '')}`;
      if (usedCardKeys.has(cardKey)) continue;
      if ((countByCampaign.get(cid) || 0) >= maxPerCampaign) continue;
      if ((countBySeller.get(sid) || 0) >= maxPerSeller) continue;
      if (avoidSameSellerRun && lastSellerId && sid === lastSellerId) continue;

      picked.push(entry.item);
      usedCardKeys.add(cardKey);
      countByCampaign.set(cid, (countByCampaign.get(cid) || 0) + 1);
      countBySeller.set(sid, (countBySeller.get(sid) || 0) + 1);
      lastSellerId = sid;
    }
  };

  pickPass(true);
  if (picked.length < maxTotal) {
    pickPass(false);
  }

  return picked;
}

// ============================================================================
// PHASE 3 : MOTEUR DE RECHERCHE & SUGGESTIONS PRÉCISES (TEXTE + ÉTOILES + PRIX)
// ============================================================================

export function normalizeSearchText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Vérifie si la requête apparaît en tout début de chaîne ou juste après un séparateur de mot.
 * Évite les faux positifs parasites comme "NN" dans "cartonnées", "Annales" ou "Dictionnaires".
 */
export function hasWordStartMatch(haystackNorm: string, queryNorm: string): boolean {
  if (!haystackNorm || !queryNorm) return false;
  let pos = haystackNorm.indexOf(queryNorm);
  while (pos !== -1) {
    if (pos === 0) return true;
    const prevChar = haystackNorm[pos - 1];
    if (!/[a-z0-9]/.test(prevChar)) return true;
    pos = haystackNorm.indexOf(queryNorm, pos + 1);
  }
  return false;
}

/**
 * Score de correspondance pour une catégorie / sous-catégorie en autocomplétion ou recherche.
 * Pour les requêtes courtes (<= 2 caractères), impose un début de mot exact (pas au milieu d'un mot).
 */
export function scoreCategorySuggestionMatch(
  label: string,
  qNorm: string,
  tokens: string[],
  isSubcategory = false
): number {
  const nameNorm = normalizeSearchText(label);
  if (!nameNorm || !qNorm) return 0;
  const isShortSingle = qNorm.length <= 2 && tokens.length <= 1;
  const baseOffset = isSubcategory ? -10 : 0;

  if (nameNorm === qNorm) return 160 + baseOffset;
  if (nameNorm.startsWith(qNorm)) return 120 + baseOffset;
  if (hasWordStartMatch(nameNorm, qNorm)) return 92 + baseOffset;
  if (isShortSingle) return 0;

  if (nameNorm.includes(qNorm)) return 62 + baseOffset;
  if (tokens.length > 1 && tokens.every((tk) => hasWordStartMatch(nameNorm, tk))) {
    return 72 + baseOffset;
  }
  if (tokens.length > 1 && tokens.every((tk) => nameNorm.includes(tk))) {
    return 52 + baseOffset;
  }
  return 0;
}

function getEffectiveSearchPrice(row: any): number | null {
  return parseNumericPrice(row?.promo_price) || parseNumericPrice(row?.price);
}

/**
 * Classement intelligent des résultats de recherche StudyMarket :
 * - Recherche multi-champs : Titre > Marque/SKU > Catégorie > Boutique > Description & mots-clés
 * - Précision début de mot (élimine le bruit sur les requêtes courtes comme "NN")
 * - Intègre les étoiles du produit + les étoiles globales de la boutique
 * - Intègre le rapport qualité/prix (compétitivité par rapport aux résultats trouvés + vraies promos)
 * - Supporte les tris : relevance, price_asc, price_desc, rating_desc, recent, popular
 */
export function scoreMarketplaceSearchProducts(
  rows: any[],
  rawQuery: string,
  sort = 'relevance'
): any[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return rows;

  const tokens = Array.from(new Set(qNorm.split(/\s+/).filter((t) => t.length >= 2))).slice(0, 6);
  const effectiveTokens = tokens.length > 0 ? tokens : [qNorm];
  const isShortSingle = qNorm.length <= 2 && effectiveTokens.length === 1;

  // Passe 1 : Pertinence textuelle pure pour filtrer les vrais résultats correspondants
  const matched: Array<{ row: any; textScore: number; effPrice: number | null }> = [];

  for (const row of rows) {
    const titleN = normalizeSearchText(row.title);
    const brandN = normalizeSearchText(`${row.brand || ''} ${row.sku || ''}`);
    const catN = normalizeSearchText(
      `${row.category || ''} ${row.subcategory || ''} ${row.categories_json || ''} ${row.resolved_shop_category_name || ''}`
    );
    const shopN = normalizeSearchText(`${row.shop_name || ''} ${row.seller_name || ''} ${row.shop_category || ''}`);
    const descN = normalizeSearchText(`${row.description || ''} ${row.keywords || ''} ${row.tags_json || ''}`);
    const fullHay = `${titleN} ${brandN} ${catN} ${shopN} ${descN}`;

    let textScore = 0;

    if (titleN === qNorm) textScore += 320;
    else if (titleN.startsWith(qNorm)) textScore += 225;
    else if (hasWordStartMatch(titleN, qNorm)) textScore += 180;
    else if (!isShortSingle && titleN.includes(qNorm)) textScore += 120;

    if (brandN) {
      if (brandN === qNorm || hasWordStartMatch(brandN, qNorm)) textScore += 100;
      else if (!isShortSingle && brandN.includes(qNorm)) textScore += 70;
    }

    if (catN) {
      if (hasWordStartMatch(catN, qNorm)) textScore += 88;
      else if (!isShortSingle && catN.includes(qNorm)) textScore += 60;
    }

    if (shopN) {
      if (hasWordStartMatch(shopN, qNorm)) textScore += 80;
      else if (!isShortSingle && shopN.includes(qNorm)) textScore += 55;
    }

    if (descN) {
      if (hasWordStartMatch(descN, qNorm)) textScore += 48;
      else if (!isShortSingle && descN.includes(qNorm)) textScore += 26;
    }

    if (!isShortSingle) {
      let matchedCount = 0;
      let titleWordMatches = 0;
      for (const tk of effectiveTokens) {
        if (hasWordStartMatch(fullHay, tk)) {
          matchedCount++;
          textScore += 30;
        } else if (fullHay.includes(tk)) {
          matchedCount++;
          textScore += 18;
        }
        if (hasWordStartMatch(titleN, tk)) {
          titleWordMatches++;
          textScore += 26;
        } else if (titleN.includes(tk)) {
          textScore += 12;
        }
      }
      if (matchedCount === effectiveTokens.length && effectiveTokens.length > 1) {
        textScore += 75;
      }
      if (titleWordMatches === effectiveTokens.length && effectiveTokens.length > 1) {
        textScore += 45;
      }
    }

    if (textScore > 0) {
      matched.push({
        row,
        textScore,
        effPrice: getEffectiveSearchPrice(row),
      });
    }
  }

  if (matched.length === 0) return [];

  // Prix médian parmi les résultats correspondants pour calculer le rapport qualité/prix
  const validPrices = matched
    .map((m) => m.effPrice)
    .filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  const medianPrice = validPrices.length >= 2 ? validPrices[Math.floor(validPrices.length / 2)] : null;

  // Passe 2 : Score composite (pertinence texte + étoiles produit + étoiles boutique + prix/promo + stock)
  const scored = matched.map(({ row, textScore, effPrice }) => {
    let totalScore = textScore;

    // 1. Étoiles du produit
    const prodAvg = Number(row.avg_rating || 0);
    const prodRevCount = Number(row.reviews_count || 0);
    if (prodRevCount >= 1) {
      const conf = Math.min(4, Math.floor(Math.log2(prodRevCount + 1)));
      if (prodAvg >= 4.5) totalScore += 14 + conf;
      else if (prodAvg >= 4.0) totalScore += 8 + Math.min(3, conf);
      else if (prodAvg >= 3.5) totalScore += 3;
      else if (prodAvg > 0 && prodAvg < 2.5 && prodRevCount >= 2) totalScore -= 12;
    }

    // 2. Étoiles globales de la boutique
    const shopAvg = Number(row.shop_avg_rating || 0);
    const shopRevCount = Number(row.shop_reviews_count || 0);
    if (shopRevCount >= 1) {
      const shopConf = Math.min(3, Math.max(0, Math.floor(Math.log2(shopRevCount + 1) - 1)));
      if (shopAvg >= 4.6) totalScore += 10 + shopConf;
      else if (shopAvg >= 4.2) totalScore += 6 + Math.min(2, shopConf);
      else if (shopAvg >= 3.8) totalScore += 3;
      else if (shopAvg > 0 && shopAvg < 2.8 && shopRevCount >= 3) totalScore -= 10;
    }
    if (Number(row.shop_is_verified || 0) === 1 || row.shop_is_verified === true) {
      totalScore += 5;
    }

    // 3. Rapport qualité/prix & vraies réductions (à pertinence équivalente, le meilleur prix remonte)
    const discountPct = computeRealDiscountPercent(row);
    if (discountPct > 0) {
      totalScore += Math.min(10, Math.round(discountPct / 3));
    }
    if (medianPrice && effPrice && effPrice > 0) {
      const ratio = effPrice / medianPrice;
      if (ratio <= 0.7) totalScore += 12;
      else if (ratio <= 0.9) totalScore += 8;
      else if (ratio <= 1.05) totalScore += 4;
      else if (ratio >= 2.5) totalScore -= 4;
    }

    // 4. Stock, popularité équilibrée et boost
    if (row.stock_qty !== null && row.stock_qty !== undefined && row.stock_qty !== '') {
      const qty = Number(row.stock_qty);
      if (Number.isFinite(qty) && qty <= 0) {
        totalScore -= 40;
      }
    }
    if (Number(row.is_boosted || 0) === 1 || row.is_boosted === true) {
      totalScore += 14;
    }
    totalScore += Math.min(18, Number(row.sales || 0) * 2.5 + Number(row.views || 0) / 20);

    // Note bayésienne combinée (produit + boutique) pour le tri "Mieux notés"
    const bayesianRating =
      (prodAvg * prodRevCount + shopAvg * Math.min(5, shopRevCount) * 0.5 + 3.5 * 2) /
      (prodRevCount + Math.min(5, shopRevCount) * 0.5 + 2);

    return {
      row,
      totalScore,
      effPrice: effPrice ?? 999999999,
      bayesianRating,
      totalReviews: prodRevCount + shopRevCount,
    };
  });

  const cleanSort = String(sort || 'relevance').trim().toLowerCase();
  if (cleanSort === 'price_asc') {
    scored.sort((a, b) => a.effPrice - b.effPrice || b.totalScore - a.totalScore);
  } else if (cleanSort === 'price_desc') {
    scored.sort((a, b) => {
      const pa = a.effPrice >= 999999999 ? -1 : a.effPrice;
      const pb = b.effPrice >= 999999999 ? -1 : b.effPrice;
      return pb - pa || b.totalScore - a.totalScore;
    });
  } else if (cleanSort === 'rating_desc') {
    scored.sort(
      (a, b) =>
        b.bayesianRating - a.bayesianRating ||
        b.totalReviews - a.totalReviews ||
        b.totalScore - a.totalScore
    );
  } else if (cleanSort === 'recent') {
    scored.sort(
      (a, b) =>
        String(b.row.created_at || '').localeCompare(String(a.row.created_at || '')) ||
        b.totalScore - a.totalScore
    );
  } else if (cleanSort === 'popular') {
    scored.sort(
      (a, b) =>
        Number(b.row.sales || 0) * 6 +
        Number(b.row.views || 0) +
        Number(b.row.reviews_count || 0) * 8 -
        (Number(a.row.sales || 0) * 6 +
          Number(a.row.views || 0) +
          Number(a.row.reviews_count || 0) * 8) ||
        b.totalScore - a.totalScore
    );
  } else {
    scored.sort((a, b) => b.totalScore - a.totalScore);
  }

  return scored.map((x) => x.row);
}

// ============================================================================
// PHASE 4 : RECOMMANDATIONS CONTEXTUELLES FICHE PRODUIT
// - Dans la boutique (cross-sell, même catégorie, meilleures ventes, promos, produit ouvert en fin)
// - Produits recommandés (alternatives directes + produits complémentaires + affinité perso + autres boutiques)
// ============================================================================

const COMPLEMENTARY_CLUSTERS: Array<{ source: string[]; complements: string[] }> = [
  {
    source: ['calculatrice', 'geometrie', 'regle', 'compas', 'equerre', 'rapporteur', 'fourniture', 'scolaire', 'stylo', 'cahier', 'trousse'],
    complements: ['cahier', 'trousse', 'stylo', 'geometrie', 'calculatrice', 'annales', 'livre', 'manuel', 'sac', 'classeur', 'agenda', 'fourniture'],
  },
  {
    source: ['livre', 'manuel', 'annales', 'dictionnaire', 'roman', 'pdf', 'cours', 'document', 'fascicule'],
    complements: ['cahier', 'stylo', 'surligneur', 'classeur', 'calculatrice', 'agenda', 'sac', 'fourniture', 'livre', 'annales'],
  },
  {
    source: ['ordinateur', 'laptop', 'pc', 'macbook', 'tablette', 'ipad', 'informatique'],
    complements: ['souris', 'clavier', 'sac', 'sacoche', 'cle usb', 'disque', 'casque', 'ecouteur', 'chargeur', 'support', 'adaptateur', 'hub', 'accessoire'],
  },
  {
    source: ['telephone', 'smartphone', 'iphone', 'samsung', 'tecno', 'infinix', 'redmi', 'xiaomi'],
    complements: ['coque', 'ecouteur', 'airpods', 'casque', 'chargeur', 'powerbank', 'batterie', 'cable', 'verre', 'montre', 'accessoire'],
  },
  {
    source: ['vetement', 'chemise', 't-shirt', 'tshirt', 'pantalon', 'jean', 'robe', 'veste', 'mode', 'habit', 'pull'],
    complements: ['chaussure', 'basket', 'sneaker', 'sac', 'ceinture', 'montre', 'lunette', 'casquette', 'parfum', 'bijou', 'accessoire'],
  },
  {
    source: ['chaussure', 'basket', 'sneaker', 'sandale', 'botte', 'talon'],
    complements: ['chaussette', 'sac', 'pantalon', 'vetement', 't-shirt', 'montre', 'ceinture', 'mode', 'accessoire'],
  },
  {
    source: ['beaute', 'cosmetique', 'creme', 'savon', 'parfum', 'maquillage', 'cheveux', 'soin'],
    complements: ['parfum', 'creme', 'lotion', 'brosse', 'trousse', 'accessoire', 'bijou', 'miroir', 'soin', 'beaute'],
  },
  {
    source: ['bureau', 'chaise', 'lampe', 'maison', 'chambre', 'rangement'],
    complements: ['lampe', 'rangement', 'organiseur', 'multiprise', 'support', 'carnet', 'horloge', 'decoration'],
  },
];

function buildProductTextBlob(prod: any): string {
  return normalizeSearchText(
    `${prod?.title || ''} ${prod?.category || ''} ${prod?.subcategory || ''} ${prod?.categories_json || ''} ${prod?.brand || ''} ${prod?.shop_category_name || ''} ${prod?.resolved_shop_category_name || ''}`
  );
}

export function isComplementaryProduct(currentProd: any, candidateProd: any): boolean {
  if (!currentProd || !candidateProd) return false;
  const srcBlob = buildProductTextBlob(currentProd);
  const candBlob = buildProductTextBlob(candidateProd);
  if (!srcBlob || !candBlob) return false;

  for (const cluster of COMPLEMENTARY_CLUSTERS) {
    const srcMatches = cluster.source.some((kw) => srcBlob.includes(kw));
    if (!srcMatches) continue;
    if (cluster.complements.some((kw) => candBlob.includes(kw))) {
      return true;
    }
  }
  return false;
}

/**
 * Trie intelligemment les produits de la section "Dans la boutique" (panneau droit fiche produit) :
 * - Met en priorité les autres articles de la même catégorie ou complémentaires dans cette boutique
 * - Valorise les meilleures ventes, les meilleures notes et les vraies promotions
 * - Pousse les ruptures de stock vers le bas
 * - Place le produit déjà ouvert tout à la fin pour encourager l'ajout d'autres articles au panier
 */
export function rankInShopCrossSellProducts(
  shopProducts: any[],
  currentProduct: any,
  options: {
    communitySignals?: CollectiveEngagementRow[];
    currentUserId?: string | null;
    nowMs?: number;
  } = {}
): any[] {
  if (!Array.isArray(shopProducts) || shopProducts.length <= 1 || !currentProduct) {
    return Array.isArray(shopProducts) ? shopProducts : [];
  }

  const currentId = String(currentProduct.id || '');
  const curPrimaryCat = normalizeSearchText(currentProduct.category);
  const curSubCat = normalizeSearchText(currentProduct.subcategory);
  const curShopCatId = String(currentProduct.shop_category_id || '').trim();
  const curBrand = normalizeSearchText(currentProduct.brand);
  const curTokens = new Set(tokenize(`${currentProduct.title || ''} ${currentProduct.subcategory || ''}`).slice(0, 10));
  const curPrice = parseNumericPrice(currentProduct.promo_price) || parseNumericPrice(currentProduct.price);
  const nowMs = options.nowMs ?? Date.now();
  const itemCollabMap = computeCollaborativeScoresForItem(
    currentId,
    options.communitySignals || [],
    nowMs,
    options.currentUserId
  );
  const trendMap = computeCollectiveTrendScores(options.communitySignals || [], nowMs, options.currentUserId);

  const scored = shopProducts.map((prod) => {
    const pid = String(prod.id || '');
    const isCurrent = pid !== '' && pid === currentId;
    if (isCurrent) {
      return { prod, score: -10000, isCurrent: true };
    }

    let score = 0;
    const pCats = getProductCategories(prod).map(normalizeSearchText);
    const pPrimaryCat = normalizeSearchText(prod.category);
    const pSubCat = normalizeSearchText(prod.subcategory);
    const pShopCatId = String(prod.shop_category_id || '').trim();
    const pBrand = normalizeSearchText(prod.brand);

    // 1. Proximité de rayon / catégorie dans la boutique
    if (curShopCatId && pShopCatId && curShopCatId === pShopCatId) score += 28;
    if (curSubCat && (pSubCat === curSubCat || pCats.includes(curSubCat))) score += 30;
    else if (curPrimaryCat && (pPrimaryCat === curPrimaryCat || pCats.includes(curPrimaryCat))) score += 22;

    // 2. Produit complémentaire dans la même boutique
    if (isComplementaryProduct(currentProduct, prod)) {
      score += 18;
    }

    // 3. Mots-clés ou marque en commun
    if (curBrand && pBrand && curBrand === pBrand) score += 10;
    let sharedKw = 0;
    for (const tk of tokenize(`${prod.title || ''} ${prod.subcategory || ''}`).slice(0, 10)) {
      if (curTokens.has(tk)) {
        sharedKw++;
        if (sharedKw >= 3) break;
      }
    }
    score += sharedKw * 6;

    // 4. Meilleures ventes, promos réelles, vidéo, étoiles & dynamique collective récente
    score += Math.min(28, Number(prod.sales || 0) * 4 + Number(prod.favorites_count || 0) * 1.5);
    const collabBoost = (itemCollabMap.get(pid)?.score || 0) * 0.45;
    const recentTrendBoost = (trendMap.get(pid)?.score || 0) * 0.25;
    score += Math.min(24, collabBoost + recentTrendBoost);
    const discountPct = computeRealDiscountPercent(prod);
    if (discountPct > 0) {
      score += Math.min(14, Math.round(discountPct / 2.5));
    }
    if (typeof prod.video_url === 'string' && prod.video_url.trim().length > 8) {
      score += 10;
    }

    const avgRating = Number(prod.avg_rating || 0);
    const revCount = Number(prod.reviews_count || 0);
    if (revCount >= 1) {
      if (avgRating >= 4.5) score += 16;
      else if (avgRating >= 4.0) score += 10;
      else if (avgRating >= 3.5) score += 4;
      else if (avgRating > 0 && avgRating < 2.5 && revCount >= 2) score -= 12;
    }

    // 5. Prix accessible / complémentaire au panier
    const pPrice = parseNumericPrice(prod.promo_price) || parseNumericPrice(prod.price);
    if (curPrice && pPrice && pPrice <= curPrice * 1.6) {
      score += 6;
    }

    // 6. Fraîcheur et disponibilité stock
    const ageDays = getAgeDays(prod.created_at, nowMs);
    if (ageDays < 7) score += 6;
    else if (ageDays < 30) score += 3;

    if (prod.stock_qty !== null && prod.stock_qty !== undefined && prod.stock_qty !== '') {
      const qty = Number(prod.stock_qty);
      if (Number.isFinite(qty) && qty <= 0) {
        score -= 45;
      }
    }

    return { prod, score, isCurrent: false };
  });

  scored.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    return String(b.prod.created_at || '').localeCompare(String(a.prod.created_at || ''));
  });

  return scored.map((x) => x.prod);
}

/**
 * Recommandations intelligentes sous une fiche produit ("Produits recommandés") :
 * Combine 4 signaux complémentaires tout en privilégiant les AUTRES boutiques (zéro doublon avec "Dans la boutique") :
 *  1. Alternatives directes (même catégorie/sous-catégorie, gamme de prix proche/compétitive, promos)
 *  2. Produits complémentaires (utiles avec l'article consulté : ex. calculatrice -> géométrie, cahiers, annales)
 *  3. Filtrage collaboratif & tendances collectives (« les autres utilisateurs qui ont ouvert/aimé/commandé cet article ont aussi aimé/commandé ceux-ci »)
 *  4. Affinité personnelle de l'acheteur + étoiles produit + étoiles globales boutique + diversité vendeur
 */
export function rankRecommendedForProduct(
  candidates: any[],
  currentProduct: any,
  options: {
    sessionSeed?: string | null;
    communitySignals?: CollectiveEngagementRow[];
    communitySearches?: CollectiveSearchDemandRow[];
    currentUserId?: string | null;
    nowMs?: number;
  } = {}
): any[] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  if (!currentProduct) return candidates;

  const currentId = String(currentProduct.id || '');
  const currentSellerId = String(currentProduct.seller_id || currentProduct.sellerId || '');
  const curPrimaryCat = normalizeSearchText(currentProduct.category);
  const curSubCat = normalizeSearchText(currentProduct.subcategory);
  const curCats = new Set(getProductCategories(currentProduct).map(normalizeSearchText));
  const curBrand = normalizeSearchText(currentProduct.brand);
  const curTokens = new Set(
    tokenize(`${currentProduct.title || ''} ${currentProduct.subcategory || ''} ${currentProduct.brand || ''}`).slice(0, 12)
  );
  const curPrice = parseNumericPrice(currentProduct.promo_price) || parseNumericPrice(currentProduct.price);
  const seed = (options.sessionSeed && options.sessionSeed.trim()) || `pdp:${currentId}`;
  const nowMs = options.nowMs ?? Date.now();
  const itemCollabMap = computeCollaborativeScoresForItem(
    currentId,
    options.communitySignals || [],
    nowMs,
    options.currentUserId
  );
  const trendMap = computeCollectiveTrendScores(options.communitySignals || [], nowMs, options.currentUserId);
  const communitySearches = options.communitySearches || [];

  const pool = candidates
    .filter((p) => String(p.id || '') !== currentId)
    .map((prod) => {
      const pid = String(prod.id || '');
      const sellerId = String(prod.seller_id || prod.sellerId || '');
      const isDifferentShop = Boolean(currentSellerId && sellerId && sellerId !== currentSellerId);
      const pCats = getProductCategories(prod).map(normalizeSearchText);
      const pPrimaryCat = normalizeSearchText(prod.category);
      const pSubCat = normalizeSearchText(prod.subcategory);
      const pBrand = normalizeSearchText(prod.brand);

      // 1. Alternatives directes
      let directAltScore = 0;
      const sameSub = Boolean(curSubCat && (pSubCat === curSubCat || pCats.includes(curSubCat)));
      const samePrimary = Boolean(
        curPrimaryCat && (pPrimaryCat === curPrimaryCat || pCats.includes(curPrimaryCat) || pCats.some((c) => curCats.has(c)))
      );
      if (sameSub) directAltScore += 32;
      if (samePrimary) directAltScore += 30;
      if (curBrand && pBrand && curBrand === pBrand) directAltScore += 12;

      let sharedKw = 0;
      for (const tk of tokenize(`${prod.title || ''} ${prod.subcategory || ''} ${prod.description || ''}`).slice(0, 14)) {
        if (curTokens.has(tk)) {
          sharedKw++;
          if (sharedKw >= 4) break;
        }
      }
      directAltScore += sharedKw * 6;

      // Proximité / compétitivité prix par rapport au produit consulté
      const pPrice = parseNumericPrice(prod.promo_price) || parseNumericPrice(prod.price);
      if (curPrice && pPrice && pPrice > 0) {
        const ratio = pPrice / curPrice;
        if (ratio >= 0.45 && ratio <= 1.05) directAltScore += 18;
        else if (ratio > 1.05 && ratio <= 1.75) directAltScore += 12;
        else if (ratio >= 0.25 && ratio <= 2.4) directAltScore += 5;
      }

      // 2. Produits complémentaires (synergie d'usage)
      const complementary = isComplementaryProduct(currentProduct, prod);
      const complementaryScore = complementary ? (samePrimary ? 16 : 34) : 0;

      // 3. Filtrage collaboratif (« les autres acheteurs qui ont consulté/aimé/commandé cet article ont aussi aimé/commandé celui-ci »)
      //    + dynamique collective récente
      const collabItemScore = itemCollabMap.get(pid)?.score || 0;
      const collectivePulseScore = Math.min(
        14,
        (trendMap.get(pid)?.score || 0) * 0.25 +
          computeCollectiveSearchDemandScore(prod, communitySearches, nowMs) * 0.25
      );

      // 4. Qualité produit + étoiles produit + étoiles globales boutique + affinité organique utilisateur
      let qualityAndRatings = 0;
      const organicRel = Number(prod._relevance_score || 0);
      qualityAndRatings += Math.max(-20, Math.min(40, organicRel * 0.35));

      const prodAvg = Number(prod.avg_rating || 0);
      const prodRevCount = Number(prod.reviews_count || 0);
      if (prodRevCount >= 1) {
        if (prodAvg >= 4.5) qualityAndRatings += 14;
        else if (prodAvg >= 4.0) qualityAndRatings += 8;
        else if (prodAvg < 2.5 && prodRevCount >= 2) qualityAndRatings -= 12;
      }

      const shopAvg = Number(prod.shop_avg_rating || 0);
      const shopRevCount = Number(prod.shop_reviews_count || 0);
      if (shopRevCount >= 1) {
        if (shopAvg >= 4.5) qualityAndRatings += 10;
        else if (shopAvg >= 4.0) qualityAndRatings += 6;
        else if (shopAvg < 2.8 && shopRevCount >= 3) qualityAndRatings -= 8;
      }

      const discountPct = computeRealDiscountPercent(prod);
      if (discountPct > 0) qualityAndRatings += Math.min(10, Math.round(discountPct / 3));

      if (prod.stock_qty !== null && prod.stock_qty !== undefined && prod.stock_qty !== '') {
        const qty = Number(prod.stock_qty);
        if (Number.isFinite(qty) && qty <= 0) qualityAndRatings -= 45;
      }

      // 5. Priorité forte aux AUTRES boutiques (pour ne pas répéter "Dans la boutique")
      const otherShopBonus = isDifferentShop ? 45 : -20;

      // Légère rotation déterministe par session
      const jitter = (hashToUnit(`pdp-rec:${seed}:${pid}`) - 0.5) * 10;

      const totalScore =
        directAltScore +
        complementaryScore +
        collabItemScore +
        collectivePulseScore +
        qualityAndRatings +
        otherShopBonus +
        jitter;
      const bucket: 'alternative' | 'complementary' | 'discovery' =
        samePrimary || sameSub || sharedKw >= 2
          ? 'alternative'
          : complementary || collabItemScore >= 12
            ? 'complementary'
            : 'discovery';

      return { prod, sellerId, totalScore, bucket, isDifferentShop };
    });

  // Trier par score décroissant puis assurer un bon mélange (alternatives + complémentaires + diversité vendeurs)
  pool.sort((a, b) => b.totalScore - a.totalScore);

  const result: typeof pool = [];
  const usedIds = new Set<string>();
  const recentSellers: string[] = [];

  const pickBest = (preferredBucket?: 'alternative' | 'complementary' | 'discovery') => {
    const windowSize = 36;
    let scanned = 0;
    for (const c of pool) {
      const id = String(c.prod.id);
      if (usedIds.has(id)) continue;
      if (preferredBucket && c.bucket !== preferredBucket) continue;
      scanned++;
      const lastSeller = recentSellers[recentSellers.length - 1] || '';
      if (!lastSeller || c.sellerId !== lastSeller || scanned >= windowSize) {
        return c;
      }
    }
    return null;
  };

  while (result.length < pool.length) {
    const pos = result.length;
    // Pattern équilibré : tous les 3 articles on glisse un produit complémentaire s'il y en a un pertinent
    let chosen: (typeof pool)[number] | null = null;
    if (pos > 0 && (pos + 1) % 3 === 0) {
      chosen = pickBest('complementary');
    }
    if (!chosen) {
      chosen = pickBest();
    }
    if (!chosen) {
      chosen = pool.find((c) => !usedIds.has(String(c.prod.id))) || null;
    }
    if (!chosen) break;
    usedIds.add(String(chosen.prod.id));
    recentSellers.push(chosen.sellerId);
    result.push(chosen);
  }

  return result.map((r) => r.prod);
}

// ============================================================================
// PHASE 6 : ALGORITHME DU MENU "BOUTIQUES" (RECOMMANDÉES, SPÉCIALITÉS & MINIATURES)
// ============================================================================

export interface ShopRankingInput {
  shops: any[];
  productsBySeller: Map<string, any[]>;
  userId?: string | null;
  sessionSeed?: string | null;
  specialtyTerms?: string[];
  nowMs?: number;
  userProfile?: {
    country?: string | null;
    city?: string | null;
  } | null;
  followedSellerIds?: string[];
  userInteractions?: UserProductInteractionRow[];
  userCartProductIds?: string[];
  userOrders?: UserOrderRow[];
  communitySignals?: CollectiveEngagementRow[];
  communitySearches?: CollectiveSearchDemandRow[];
  videoSellerIds?: Set<string>;
  featuredAdRankBySeller?: Map<string, number>; // 0 = Payant, 1 = Privilège gratuit
}

function productMatchesAnyTerm(prod: any, termsNorm: string[]): boolean {
  if (!prod || termsNorm.length === 0) return false;
  const hay = normalizeSearchText(
    `${prod.title || ''} ${prod.category || ''} ${prod.subcategory || ''} ${prod.categories_json || ''} ${prod.brand || ''} ${prod.description || ''}`
  );
  if (!hay) return false;
  return termsNorm.some((term) => term.length >= 2 && (hasWordStartMatch(hay, term) || hay.includes(term)));
}

/**
 * Sélectionne les meilleurs produits d'une boutique pour ses miniatures de carte (2 à 4 produits) :
 * - Priorise les produits qui correspondent à la spécialité/catégorie active (si filtrée)
 * - Priorise les articles avec photo réelle, meilleures étoiles, meilleures ventes,
 *   dynamique collective récente (commandes/paniers/favoris/avis), vraies promos et vidéo
 * - Pousse les ruptures de stock vers le bas
 */
export function rankShopPreviewProducts(
  products: any[],
  options: {
    specialtyTerms?: string[];
    communitySignals?: CollectiveEngagementRow[];
    currentUserId?: string | null;
    nowMs?: number;
    limit?: number;
  } = {}
): any[] {
  if (!Array.isArray(products) || products.length === 0) return [];
  const limit = Math.max(1, options.limit ?? 4);
  const nowMs = options.nowMs ?? Date.now();
  const termsNorm = (options.specialtyTerms || []).map(normalizeSearchText).filter((t) => t.length >= 2);
  const trendMap = computeCollectiveTrendScores(options.communitySignals || [], nowMs, options.currentUserId);

  const scored = products.map((prod) => {
    const pid = String(prod?.id || '');
    let score = 0;

    // 1. Photo réelle obligatoire pour une belle miniature
    const imgs = safeParseJson<unknown[]>(prod?.image_urls_json, []);
    const hasImg = Array.isArray(imgs) && imgs.some((u) => typeof u === 'string' && u.trim().length > 5);
    if (hasImg) score += 32;

    // 2. Correspondance directe avec la spécialité / catégorie consultée
    if (termsNorm.length > 0 && productMatchesAnyTerm(prod, termsNorm)) {
      score += 48;
    }

    // 3. Étoiles & volume d'avis réels du produit
    const avgRating = Number(prod?.avg_rating || 0);
    const revCount = Number(prod?.reviews_count || 0);
    if (revCount >= 1) {
      if (avgRating >= 4.5) score += 18 + Math.min(4, Math.floor(Math.log2(revCount + 1)));
      else if (avgRating >= 4.0) score += 11;
      else if (avgRating >= 3.5) score += 5;
      else if (avgRating > 0 && avgRating < 2.5 && revCount >= 2) score -= 14;
    }

    // 4. Ventes réelles, favoris & dynamique collective récente (autres acheteurs)
    score += Math.min(24, Math.log1p(Math.max(0, Number(prod?.sales || 0))) * 9.5);
    score += Math.min(10, Math.log1p(Math.max(0, Number(prod?.favorites_count || 0))) * 4.5);
    score += Math.min(20, (trendMap.get(pid)?.score || 0) * 0.5);

    // 5. Promo réelle & vidéo
    const discountPct = computeRealDiscountPercent(prod);
    if (discountPct > 0) score += Math.min(12, Math.round(discountPct / 3));
    if (typeof prod?.video_url === 'string' && prod.video_url.trim().length > 8) score += 8;

    // 6. Légère fraîcheur
    const ageDays = getAgeDays(prod?.created_at, nowMs);
    if (ageDays < 7) score += 5;
    else if (ageDays < 30) score += 2;

    // 7. Rupture de stock strictement après les articles disponibles
    let isOutOfStock = false;
    if (prod?.stock_qty !== null && prod?.stock_qty !== undefined && prod?.stock_qty !== '') {
      const qty = Number(prod.stock_qty);
      if (Number.isFinite(qty) && qty <= 0) {
        isOutOfStock = true;
        score -= 45;
      }
    }

    return { prod, score, isOutOfStock };
  });

  scored.sort((a, b) => {
    if (a.isOutOfStock !== b.isOutOfStock) return a.isOutOfStock ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    return String(b.prod?.created_at || '').localeCompare(String(a.prod?.created_at || ''));
  });

  return scored.slice(0, limit).map((x) => x.prod);
}

/**
 * Classement intelligent du menu "Boutiques" ("Boutiques recommandées" & chaque spécialité/catégorie) :
 * 1. Priorité stricte aux campagnes publicitaires Boutique actives (Payantes > Privilèges gratuits)
 * 2. Note globale en étoiles de la boutique & volume d'avis clients vérifiés
 * 3. Dynamique collective récente des AUTRES utilisateurs (commandes, paniers, avis, favoris, clics, recherches populaires, abonnés)
 * 4. Affinité personnalisée avec l'utilisateur actif (catégories consultées/aimées, collaboratif, boutiques suivies, pays/ville)
 * 5. Qualité & sérieux de la vitrine (logo, bannière, horaires, vidéos, promos, badge vérifié, catalogue actif équilibré)
 * 6. Pertinence spécialité quand une catégorie de gauche est sélectionnée + rotation douce par session
 */
export function rankMarketplaceShops(input: ShopRankingInput): any[] {
  const {
    shops,
    productsBySeller,
    userId,
    sessionSeed,
    specialtyTerms = [],
    nowMs = Date.now(),
    userProfile,
    followedSellerIds = [],
    userInteractions = [],
    userCartProductIds = [],
    userOrders = [],
    communitySignals = [],
    communitySearches = [],
    videoSellerIds = new Set<string>(),
    featuredAdRankBySeller = new Map<string, number>(),
  } = input;

  if (!Array.isArray(shops) || shops.length === 0) return [];

  const effectiveSeed =
    (sessionSeed && sessionSeed.trim()) ||
    `shops:${userId || 'guest'}:${Math.floor(nowMs / (1000 * 60 * 30))}`;
  const termsNorm = specialtyTerms.map(normalizeSearchText).filter((t) => t.length >= 2);
  const isSpecialtyMode = termsNorm.length > 0;

  // Index produit -> produit & produit -> vendeur
  const productById = new Map<string, any>();
  const sellerByProductId = new Map<string, string>();
  for (const [sid, list] of productsBySeller.entries()) {
    for (const p of list || []) {
      const pid = String(p?.id || '');
      if (!pid) continue;
      productById.set(pid, p);
      sellerByProductId.set(pid, sid);
    }
  }

  // 1. Affinité personnelle de l'utilisateur (catégories, vendeurs, graines collaboratives)
  const followedSet = new Set(followedSellerIds.map((id) => String(id)));
  const userCatAffinity = new Map<string, number>();
  const userSellerAffinity = new Map<string, number>();
  const userSeedProductWeights = new Map<string, number>();

  const absorbProdForUser = (pid: string, w: number) => {
    if (!pid || w <= 0) return;
    userSeedProductWeights.set(pid, Math.min(22, (userSeedProductWeights.get(pid) || 0) + w));
    const prod = productById.get(pid);
    const sid = sellerByProductId.get(pid) || String(prod?.seller_id || '');
    if (sid) {
      userSellerAffinity.set(sid, (userSellerAffinity.get(sid) || 0) + w);
    }
    if (prod) {
      for (const cat of getProductCategories(prod)) {
        userCatAffinity.set(cat, (userCatAffinity.get(cat) || 0) + w);
      }
    }
  };

  for (const inter of userInteractions) {
    const pid = String(inter?.product_id || '');
    const type = normalizeText(inter?.interaction_type || 'view');
    if (!pid || type === 'impression') continue;
    const baseW = INTERACTION_WEIGHTS[type] ?? 1.0;
    const decay = Math.max(0.2, Math.exp(-getAgeDays(inter?.created_at, nowMs) / 14));
    absorbProdForUser(pid, baseW * decay);
  }
  for (const pid of userCartProductIds) {
    absorbProdForUser(String(pid), 5.0);
  }
  for (const ord of userOrders) {
    const pid = String(ord?.product_id || '');
    const sid = String(ord?.seller_id || '');
    const decay = Math.max(0.25, Math.exp(-getAgeDays(ord?.created_at, nowMs) / 30));
    if (pid) absorbProdForUser(pid, 8.0 * decay);
    else if (sid) userSellerAffinity.set(sid, (userSellerAffinity.get(sid) || 0) + 6.0 * decay);
  }

  const maxUserCatAff = Math.max(1, ...Array.from(userCatAffinity.values()));
  const maxUserSellerAff = Math.max(1, ...Array.from(userSellerAffinity.values()));

  // 2. Dynamique collective récente & filtrage collaboratif (agrégés par boutique)
  const productTrendMap = computeCollectiveTrendScores(communitySignals, nowMs, userId);
  const collabProductMap = computeCollaborativeScoresForUser(userSeedProductWeights, communitySignals, nowMs, userId);

  // Comptage d'acheteurs uniques récents par boutique (exclut l'utilisateur actif)
  const excludedUid = String(userId || '').trim();
  const uniqueShopUsers = new Map<string, Set<string>>();
  for (const sig of communitySignals) {
    const uid = String(sig?.user_id || '').trim();
    const pid = String(sig?.product_id || '').trim();
    if (!uid || !pid || (excludedUid && uid === excludedUid)) continue;
    if (normalizeText(sig?.signal_type) === 'impression') continue;
    const sid = sellerByProductId.get(pid);
    if (!sid) continue;
    let set = uniqueShopUsers.get(sid);
    if (!set) {
      set = new Set<string>();
      uniqueShopUsers.set(sid, set);
    }
    set.add(uid);
  }

  const uCountry = normalizeSearchText(userProfile?.country);
  const uCity = normalizeSearchText(userProfile?.city);

  const scored = shops.map((sh) => {
    const sid = String(sh?.id || '');
    const shopProds = productsBySeller.get(sid) || [];
    const productCount = Math.max(Number(sh?.product_count || 0), shopProds.length);
    const subscriberCount = Math.max(0, Number(sh?.subscriber_count || 0));

    // A. Étoiles globales de la boutique & avis clients vérifiés
    let ratingScore = 0;
    const avgRating = Number(sh?.avg_rating ?? sh?.shop_avg_rating ?? 0);
    const reviewsCount = Number(sh?.reviews_count ?? sh?.shop_reviews_count ?? 0);
    if (reviewsCount >= 1) {
      const conf = Math.min(8, Math.floor(Math.log2(reviewsCount + 1) * 2.2));
      if (avgRating >= 4.6) ratingScore = 24 + conf;
      else if (avgRating >= 4.2) ratingScore = 16 + Math.min(5, conf);
      else if (avgRating >= 3.8) ratingScore = 8 + Math.min(2, conf);
      else if (avgRating > 0 && avgRating < 2.8 && reviewsCount >= 3) ratingScore = -22;
    }

    // B. Dynamique collective récente des AUTRES utilisateurs sur les produits de la boutique
    let rawShopTrend = 0;
    let shopTotalSales = 0;
    let promoProductsCount = 0;
    let hasDirectProductVideo = false;
    let bestCollabProdScore = 0;
    let sumTopCollab = 0;
    let shopSearchDemand = 0;
    const shopCatSet = new Set<string>();

    for (const p of shopProds) {
      const pid = String(p?.id || '');
      const t = productTrendMap.get(pid);
      if (t) rawShopTrend += t.rawWeight;
      shopTotalSales += Math.max(0, Number(p?.sales || 0));
      if (computeRealDiscountPercent(p) > 0) promoProductsCount++;
      if (typeof p?.video_url === 'string' && p.video_url.trim().length > 8) hasDirectProductVideo = true;
      const cScore = collabProductMap.get(pid) || 0;
      if (cScore > bestCollabProdScore) bestCollabProdScore = cScore;
      sumTopCollab += cScore;
      const pDemand = computeCollectiveSearchDemandScore(p, communitySearches, nowMs);
      if (pDemand > shopSearchDemand) shopSearchDemand = pDemand;
      for (const c of getProductCategories(p)) shopCatSet.add(c);
    }

    // Demande de recherche sur le nom / spécialités de la boutique elle-même
    const shopNameNorm = normalizeSearchText(sh?.shop_name);
    const shopSpecsList: string[] = Array.isArray(sh?.shop_specialties)
      ? sh.shop_specialties.map((x: any) => String(x || '').trim()).filter(Boolean)
      : [];
    const shopMetaNorm = normalizeSearchText(`${shopNameNorm} ${sh?.shop_category || ''} ${shopSpecsList.join(' ')}`);
    for (const sRow of communitySearches) {
      const qn = normalizeSearchText(sRow?.query_norm);
      const cnt = Number(sRow?.search_count || 0);
      if (qn.length < 2 || cnt <= 0) continue;
      if (hasWordStartMatch(shopNameNorm, qn) || hasWordStartMatch(shopMetaNorm, qn)) {
        const ageDays = sRow?.last_searched_at ? getAgeDays(sRow.last_searched_at, nowMs) : 3;
        const decay = Math.max(0.25, Math.exp(-ageDays / 10));
        shopSearchDemand = Math.max(shopSearchDemand, Math.min(18, Math.log1p(cnt) * 6.5 * decay));
      }
    }

    const recentUniqueShoppers = uniqueShopUsers.get(sid)?.size || 0;
    const collectiveTrendScore =
      Math.min(28, Math.log1p(rawShopTrend) * 8.2) +
      Math.min(10, recentUniqueShoppers * 2.5);
    const salesAndFollowersScore =
      Math.min(16, Math.log1p(shopTotalSales) * 5.2) +
      Math.min(12, Math.log1p(subscriberCount) * 4.2);
    const searchDemandScore = Math.min(16, shopSearchDemand * 0.8);

    // C. Affinité personnalisée avec l'utilisateur actif (plus forte en mode "Recommandées")
    let affinityScore = 0;
    const affFactor = isSpecialtyMode ? 0.55 : 1.0;

    if (followedSet.has(sid)) {
      affinityScore += 18 * affFactor;
    }

    const sellerAff = userSellerAffinity.get(sid) || 0;
    if (sellerAff > 0) {
      affinityScore += Math.min(16, (sellerAff / maxUserSellerAff) * 16) * affFactor;
    }

    // Affinité catégories (produits de la boutique + spécialités déclarées)
    let bestCatMatch = 0;
    for (const cat of shopCatSet) {
      const w = userCatAffinity.get(cat) || 0;
      if (w > 0) bestCatMatch = Math.max(bestCatMatch, (w / maxUserCatAff) * 32);
    }
    for (const [uCat, w] of userCatAffinity.entries()) {
      if (uCat.length >= 3 && shopMetaNorm.includes(uCat)) {
        bestCatMatch = Math.max(bestCatMatch, (w / maxUserCatAff) * 26);
      }
    }
    affinityScore += bestCatMatch * affFactor;

    // Filtrage collaboratif boutique (« d'autres acheteurs proches de vous aiment cette boutique »)
    const shopCollabScore = Math.min(22, bestCollabProdScore * 0.4 + Math.min(8, sumTopCollab * 0.12));
    affinityScore += shopCollabScore * affFactor;

    // Proximité géographique (pays / ville)
    const sCountry = normalizeSearchText(sh?.country);
    const sCity = normalizeSearchText(sh?.city);
    if (uCountry && sCountry && (sCountry.includes(uCountry) || uCountry.includes(sCountry))) {
      affinityScore += 10;
    }
    if (uCity && sCity && (sCity.includes(uCity) || uCity.includes(sCity))) {
      affinityScore += 6;
    }

    // D. Qualité & complétude de la vitrine (logo, bannière, horaires, vidéos, promos, vérifiée, catalogue équilibré)
    const rawCompleteness = computeShopCompletenessScore({
      shop_banner_url: sh?.shop_banner_url,
      shop_avatar_url: sh?.shop_avatar_url,
      shop_hours_json: sh?.hours_json,
      shop_description: sh?.shop_description,
      shop_city: sh?.city,
      shop_country: sh?.country,
      shop_category: sh?.shop_category,
      shop_terms_of_sale: sh?.terms_of_sale,
      shop_return_policy: sh?.return_policy,
      seller_phone: sh?.shop_phone,
      seller_whatsapp: sh?.shop_whatsapp,
      shop_promo_banner_text: sh?.promo_banner_text,
      shop_is_verified: sh?.is_verified,
      shop_avg_rating: 0, // déjà comptabilisé proprement dans ratingScore ci-dessus
      shop_reviews_count: 0,
    });
    let storefrontQuality = Math.min(28, rawCompleteness * 0.65);
    if (videoSellerIds.has(sid) || hasDirectProductVideo) storefrontQuality += 10;
    if (promoProductsCount > 0) storefrontQuality += Math.min(8, 4 + promoProductsCount * 2);
    // Taille catalogue logarithmique : valorise un catalogue actif sans laisser la quantité écraser la qualité
    storefrontQuality += Math.min(12, Math.log1p(productCount) * 4.5);

    // E. Pertinence spécialité quand une catégorie de gauche est sélectionnée
    let specialtyScore = 0;
    if (isSpecialtyMode) {
      const primarySpecNorm = normalizeSearchText(shopSpecsList[0] || sh?.shop_category || '');
      const allSpecsNorm = normalizeSearchText(`${sh?.shop_category || ''} ${shopSpecsList.join(' ')}`);
      if (primarySpecNorm && termsNorm.some((t) => primarySpecNorm.includes(t) || t.includes(primarySpecNorm))) {
        specialtyScore += 22;
      } else if (allSpecsNorm && termsNorm.some((t) => allSpecsNorm.includes(t))) {
        specialtyScore += 12;
      }
      const matchingProds = shopProds.filter((p) => productMatchesAnyTerm(p, termsNorm));
      if (matchingProds.length > 0) {
        specialtyScore += Math.min(18, Math.log1p(matchingProds.length) * 8);
      }
    }

    // F. Rotation douce déterministe par session (±10 pts, stable pendant la pagination)
    const sessionJitter = (hashToUnit(`shop:${effectiveSeed}:${sid}`) - 0.5) * 20;

    const totalScore =
      ratingScore +
      collectiveTrendScore +
      salesAndFollowersScore +
      searchDemandScore +
      affinityScore +
      storefrontQuality +
      specialtyScore +
      sessionJitter;

    const adRank = featuredAdRankBySeller.has(sid) ? Number(featuredAdRankBySeller.get(sid)) : 2;

    return {
      shop: {
        ...sh,
        _shop_rank_score: Math.round(totalScore),
      },
      adRank,
      totalScore,
    };
  });

  scored.sort((a, b) => {
    // Priorité stricte : Campagnes Boutique payantes (0) > Privilège gratuites (1) > Organiques (2)
    if (a.adRank !== b.adRank) return a.adRank - b.adRank;
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    return hashToUnit(`${effectiveSeed}:tie:${b.shop.id}`) - hashToUnit(`${effectiveSeed}:tie:${a.shop.id}`);
  });

  return scored.map((x) => x.shop);
}

// ============================================================================
// PHASE 7 : MOTEUR DÉDIÉ MENU OFFRES (5 ONGLETS CÔTÉ SERVEUR SUR TOUT D1)
// ============================================================================

export type OfferMode = 'all' | 'wholesale' | 'boosted' | 'budget' | 'recent';
export type OfferSaleMode = 'all' | 'wholesale' | 'retail';
export type OfferSortMode = 'recommended' | 'price_asc' | 'price_desc' | 'popular' | 'rating_desc' | 'recent';

export interface OffersRankingInput extends MarketplaceRankingInput {
  offerMode: OfferMode;
  saleMode?: OfferSaleMode;
  sort?: OfferSortMode;
  sponsoredCandidates?: SponsoredCampaignCandidate[];
  userAdContext?: AdRankingUserContext;
}

export interface WholesaleMetrics {
  isWholesale: boolean;
  lowestWholesalePrice: number | null;
  savingsPct: number;
  tiersCount: number;
  minOrderQty: number;
}

/**
 * Détecte de manière fiable si un produit est éligible à la vente en gros
 * et calcule l'économie réelle (%) entre le prix détail et le meilleur palier gros.
 */
export function computeWholesaleMetrics(prod: any): WholesaleMetrics {
  const saleMode = normalizeText(prod?.sale_mode);
  const directWholesalePrice = parseNumericPrice(prod?.wholesale_price);
  const rawParams = safeParseJson<any[]>(prod?.wholesale_params_json, []);
  const rawTiers = safeParseJson<any[]>(prod?.tiered_pricing_json, []);
  const paramsArr = Array.isArray(rawParams) ? rawParams : [];
  const tiersArr = Array.isArray(rawTiers) ? rawTiers : [];

  const tierPrices: number[] = [];
  const tierMinQtys: number[] = [];

  if (directWholesalePrice) {
    tierPrices.push(directWholesalePrice);
  }
  const directMoq = Number(prod?.min_order_qty || 0);
  if (Number.isFinite(directMoq) && directMoq > 0) {
    tierMinQtys.push(directMoq);
  }

  for (const entry of [...paramsArr, ...tiersArr]) {
    if (!entry || typeof entry !== 'object') continue;
    const p =
      parseNumericPrice(entry.price) ||
      parseNumericPrice(entry.unitPrice) ||
      parseNumericPrice(entry.unit_price) ||
      parseNumericPrice(entry.wholesale_price) ||
      parseNumericPrice(entry.wholesalePrice);
    if (p) tierPrices.push(p);
    const mq = Number(
      entry.minQty ?? entry.min_qty ?? entry.minOrderQty ?? entry.min_order_qty ?? entry.min ?? entry.qty ?? 0
    );
    if (Number.isFinite(mq) && mq > 0) tierMinQtys.push(mq);
  }

  const isWholesale =
    saleMode === 'wholesale_only' ||
    saleMode === 'normal_with_wholesale' ||
    Boolean(directWholesalePrice) ||
    paramsArr.length > 0 ||
    tiersArr.length > 0;

  const lowestWholesalePrice = tierPrices.length > 0 ? Math.min(...tierPrices) : null;
  const minOrderQty = tierMinQtys.length > 0 ? Math.min(...tierMinQtys) : directMoq > 0 ? directMoq : 1;
  const tiersCount = Math.max(paramsArr.length, tiersArr.length, directWholesalePrice ? 1 : 0);

  const retailPrice = parseNumericPrice(prod?.price);
  let savingsPct = 0;
  if (retailPrice && lowestWholesalePrice && lowestWholesalePrice < retailPrice) {
    savingsPct = Math.min(90, Math.round(((retailPrice - lowestWholesalePrice) / retailPrice) * 100));
  }

  return {
    isWholesale,
    lowestWholesalePrice,
    savingsPct,
    tiersCount,
    minOrderQty,
  };
}

export function isWholesaleProduct(prod: any): boolean {
  return computeWholesaleMetrics(prod).isWholesale;
}

function getEffectiveOfferPrice(prod: any, wholesale: WholesaleMetrics): number | null {
  const basePrice = parseNumericPrice(prod?.price);
  const promoPrice = parseNumericPrice(prod?.promo_price);
  if (basePrice && promoPrice && promoPrice < basePrice) return promoPrice;
  if (basePrice) return basePrice;
  if (promoPrice) return promoPrice;
  if (wholesale.lowestWholesalePrice) return wholesale.lowestWholesalePrice;
  return null;
}

function computeOfferFlashUrgency(
  prod: any,
  flashInfo: { endAt?: string; discountPct?: number; isFlashCampaign: boolean } | undefined,
  nowMs: number
): { isActiveFlash: boolean; urgencyScore: number; flashDiscountPct: number } {
  const candidatesEndIso: string[] = [];
  let isActiveFlash = false;
  let flashDiscountPct = 0;

  if (flashInfo?.isFlashCampaign) {
    isActiveFlash = true;
    flashDiscountPct = Math.max(flashDiscountPct, Number(flashInfo.discountPct || 0));
    if (flashInfo.endAt) candidatesEndIso.push(flashInfo.endAt);
  }

  const promoEndRaw = String(prod?.promo_end || '').trim();
  if (promoEndRaw) {
    const endTs = Date.parse(promoEndRaw.length <= 10 ? `${promoEndRaw}T23:59:59Z` : promoEndRaw);
    if (Number.isFinite(endTs) && endTs > nowMs) {
      isActiveFlash = true;
      candidatesEndIso.push(promoEndRaw);
    }
  }

  if (!isActiveFlash) {
    return { isActiveFlash: false, urgencyScore: 0, flashDiscountPct: 0 };
  }

  let minHoursLeft = Infinity;
  for (const raw of candidatesEndIso) {
    const ts = Date.parse(raw.length <= 10 ? `${raw}T23:59:59Z` : raw);
    if (Number.isFinite(ts) && ts > nowMs) {
      const h = (ts - nowMs) / (1000 * 60 * 60);
      if (h < minHoursLeft) minHoursLeft = h;
    }
  }

  let urgencyScore = 8;
  if (minHoursLeft <= 6) urgencyScore = 24;
  else if (minHoursLeft <= 24) urgencyScore = 18;
  else if (minHoursLeft <= 72) urgencyScore = 12;

  return { isActiveFlash: true, urgencyScore, flashDiscountPct };
}

function applyOffersDiversity<T extends { product: any; sellerId: string; primaryCategory: string }>(
  ordered: T[],
  maxSellerRun = 2,
  maxCatRun = 2
): T[] {
  if (ordered.length <= 2) return ordered;
  const remaining = [...ordered];
  const result: T[] = [];
  const recentSellers: string[] = [];
  const recentCategories: string[] = [];

  const canPlace = (item: T, sellerLimit: number, catLimit: number): boolean => {
    if (sellerLimit > 0 && item.sellerId) {
      let run = 0;
      for (let i = recentSellers.length - 1; i >= 0; i--) {
        if (recentSellers[i] === item.sellerId) run++;
        else break;
      }
      if (run >= sellerLimit) return false;
    }
    if (catLimit > 0 && item.primaryCategory) {
      let run = 0;
      for (let i = recentCategories.length - 1; i >= 0; i--) {
        if (recentCategories[i] === item.primaryCategory) run++;
        else break;
      }
      if (run >= catLimit) return false;
    }
    return true;
  };

  while (remaining.length > 0) {
    const windowSize = Math.min(remaining.length, 30);
    let pickIdx = -1;

    // Passe 1 : diversité vendeur + catégorie
    for (let i = 0; i < windowSize; i++) {
      if (canPlace(remaining[i], Math.min(1, maxSellerRun), maxCatRun)) {
        pickIdx = i;
        break;
      }
    }
    // Passe 2 : diversité souple
    if (pickIdx === -1) {
      for (let i = 0; i < windowSize; i++) {
        if (canPlace(remaining[i], maxSellerRun, maxCatRun)) {
          pickIdx = i;
          break;
        }
      }
    }
    if (pickIdx === -1) pickIdx = 0;

    const [chosen] = remaining.splice(pickIdx, 1);
    result.push(chosen);
    recentSellers.push(chosen.sellerId);
    recentCategories.push(chosen.primaryCategory);
  }

  return result;
}

/**
 * Classement intelligent dédié au menu Offres (Phase 7) sur TOUT le catalogue D1 avant pagination :
 *  - 'all'       (Toutes les offres) : Offres Flash actives & urgentes > vraies réductions (%) >
 *                                      paliers gros & aubaines catégorie + affinité perso + pubs natives
 *  - 'wholesale' (Vente en gros)     : Filtre strict sur tout D1 + économie gros (%) + paliers + MOQ accessible + fiabilité
 *  - 'boosted'   (Produits Vedettes) : Tier 1 campagnes sponsorisées (Payant > Privilège gratuit) +
 *                                      Tier 2 étoiles bayésiennes, ventes, tendances collectives & vidéo
 *  - 'budget'    (Petits prix)       : Vrais petits prix sur tout D1 + aubaines catégorie + promos + garde-fou qualité/stock
 *  - 'recent'    (Nouveautés)        : Fraîcheur chronologique forte (created_at) + qualité + affinité douce + diversité vendeur
 */
export function rankOffersProducts(input: OffersRankingInput): any[] {
  const {
    products,
    offerMode = 'all',
    saleMode = 'all',
    sort = 'recommended',
    sponsoredCandidates = [],
    userAdContext = {},
    sessionSeed,
    nowMs = Date.now(),
    communitySignals = [],
    userId = null,
    sellerVideos = [],
  } = input;

  if (!Array.isArray(products) || products.length === 0) return [];
  const effectiveSeed = (sessionSeed && sessionSeed.trim()) || 'offers-default-seed';

  // 1. Pré-filtre mode de vente (En gros / Détail) sur TOUT le catalogue D1 avant classement & pagination
  let filteredPool = products;
  if (offerMode === 'wholesale' || saleMode === 'wholesale') {
    filteredPool = products.filter((p) => isWholesaleProduct(p));
  } else if (saleMode === 'retail') {
    filteredPool = products.filter((p) => normalizeText(p?.sale_mode) !== 'wholesale_only');
  }

  if (filteredPool.length === 0) return [];

  // 2. Si l'utilisateur a choisi un tri manuel explicite (Prix ↑, Prix ↓, Populaires, Mieux notés, Nouveautés),
  //    on l'applique sur TOUT le pool filtré avant pagination.
  const cleanSort = normalizeText(sort || 'recommended') as OfferSortMode;
  if (
    cleanSort === 'price_asc' ||
    cleanSort === 'price_desc' ||
    cleanSort === 'popular' ||
    cleanSort === 'rating_desc' ||
    cleanSort === 'recent'
  ) {
    return sortProductsServerSide(filteredPool, cleanSort);
  }

  // 3. Base organique Phases 1 + 5 (qualité, boutique, affinité perso, tendances collectives, collab, seenIds)
  const organicRanked = rankMarketplaceProducts({
    ...input,
    products: filteredPool,
    sessionSeed: effectiveSeed,
    nowMs,
  });

  const organicScoreById = new Map<string, number>();
  const qualityScoreById = new Map<string, number>();
  const shopScoreById = new Map<string, number>();
  for (const p of organicRanked) {
    const pid = String(p.id || '');
    organicScoreById.set(pid, Number(p._relevance_score || 0));
    qualityScoreById.set(pid, Number(p._quality_score || 0));
    shopScoreById.set(pid, Number(p._shop_quality_score || 0));
  }

  // 4. Signaux collectifs, vidéos, campagnes Flash & prix médians par catégorie sur tout le pool
  const collectiveTrendMap = computeCollectiveTrendScores(communitySignals, nowMs, userId);

  const videoProductIds = new Set<string>();
  const videoSellerIds = new Set<string>();
  for (const sv of sellerVideos) {
    if (sv?.product_id) videoProductIds.add(String(sv.product_id));
    if (sv?.seller_id) videoSellerIds.add(String(sv.seller_id));
  }

  const allowedIds = new Set(organicRanked.map((p) => String(p.id || '')));
  const eligibleSponsoredForPool = sponsoredCandidates.filter((c) => allowedIds.has(String(c?.product?.id || '')));

  const flashCampaignByProductId = new Map<string, { endAt?: string; discountPct?: number; isFlashCampaign: boolean }>();
  for (const c of eligibleSponsoredForPool) {
    if (c.adFormat === 'flash_deal') {
      const pid = String(c.product.id);
      const prev = flashCampaignByProductId.get(pid);
      const disc = Math.max(0, Number(c.flashDiscountPct || 0));
      if (!prev || disc > Number(prev.discountPct || 0)) {
        flashCampaignByProductId.set(pid, {
          endAt: c.flashEndAt,
          discountPct: disc,
          isFlashCampaign: true,
        });
      }
    }
  }

  const wholesaleById = new Map<string, WholesaleMetrics>();
  const effPriceById = new Map<string, number | null>();
  const catPrices = new Map<string, number[]>();
  const allValidPrices: number[] = [];

  for (const p of organicRanked) {
    const pid = String(p.id || '');
    const ws = computeWholesaleMetrics(p);
    wholesaleById.set(pid, ws);
    const ep = getEffectiveOfferPrice(p, ws);
    effPriceById.set(pid, ep);
    if (ep && ep > 0) {
      allValidPrices.push(ep);
      const primaryCat = getProductCategories(p)[0] || 'autres';
      const arr = catPrices.get(primaryCat) || [];
      arr.push(ep);
      catPrices.set(primaryCat, arr);
    }
  }

  allValidPrices.sort((a, b) => a - b);
  const globalMedianPrice =
    allValidPrices.length > 0 ? allValidPrices[Math.floor(allValidPrices.length / 2)] : null;
  const catMedianMap = new Map<string, number>();
  for (const [cat, arr] of catPrices.entries()) {
    arr.sort((a, b) => a - b);
    if (arr.length >= 2) {
      catMedianMap.set(cat, arr[Math.floor(arr.length / 2)]);
    }
  }

  // Rang percentile de prix (0 = le moins cher du catalogue, 1 = le plus cher)
  const priceSortedIds = organicRanked
    .map((p) => ({ id: String(p.id || ''), price: effPriceById.get(String(p.id || '')) }))
    .filter((x): x is { id: string; price: number } => Boolean(x.price && x.price > 0))
    .sort((a, b) => a.price - b.price);
  const pricePercentileById = new Map<string, number>();
  const denom = Math.max(1, priceSortedIds.length - 1);
  priceSortedIds.forEach((entry, idx) => {
    pricePercentileById.set(entry.id, priceSortedIds.length === 1 ? 0 : idx / denom);
  });

  interface OfferScored {
    product: any;
    offerScore: number;
    sellerId: string;
    primaryCategory: string;
    createdTs: number;
    effPrice: number;
    isOutOfStock: boolean;
  }

  const scoredItems: OfferScored[] = organicRanked.map((prod) => {
    const pid = String(prod.id || '');
    const sellerId = String(prod.seller_id || '');
    const primaryCategory = getProductCategories(prod)[0] || 'autres';
    const ws = wholesaleById.get(pid) || computeWholesaleMetrics(prod);
    const effPrice = effPriceById.get(pid);
    const catMedian = catMedianMap.get(primaryCategory) ?? globalMedianPrice;
    const organicScore = organicScoreById.get(pid) || 0;
    const qualityScore = qualityScoreById.get(pid) || 0;
    const shopScore = shopScoreById.get(pid) || 0;
    const trendScore = collectiveTrendMap.get(pid)?.score || 0;

    const flashMeta = computeOfferFlashUrgency(prod, flashCampaignByProductId.get(pid), nowMs);
    const discountPct = Math.max(computeRealDiscountPercent(prod), flashMeta.flashDiscountPct);

    const stockRaw = prod?.stock_qty;
    const stockNum =
      stockRaw !== null && stockRaw !== undefined && stockRaw !== '' ? Number(stockRaw) : null;
    const isOutOfStock = stockNum !== null && Number.isFinite(stockNum) && stockNum <= 0;

    const avgRating = Number(prod?.avg_rating || 0);
    const reviewsCount = Number(prod?.reviews_count || 0);
    const shopAvg = Number(prod?.shop_avg_rating || 0);
    const shopReviews = Number(prod?.shop_reviews_count || 0);
    const isVerified = Number(prod?.shop_is_verified || 0) === 1 || prod?.shop_is_verified === true;
    const sales = Math.max(0, Number(prod?.sales || 0));
    const favorites = Math.max(0, Number(prod?.favorites_count || 0));
    const hasVideo =
      (typeof prod?.video_url === 'string' && prod.video_url.trim().length > 8) ||
      videoProductIds.has(pid) ||
      videoSellerIds.has(sellerId);
    const images = safeParseJson<unknown[]>(prod?.image_urls_json, []);
    const hasImage = Array.isArray(images) && images.some((u) => typeof u === 'string' && u.trim().length > 5);

    // Note bayésienne fiable (évite qu'une seule note 5★ écrase 20 avis 4.8★)
    const bayesianProdRating =
      reviewsCount > 0 ? (avgRating * reviewsCount + 3.6 * 2) / (reviewsCount + 2) : 0;
    const isPoorlyRated = reviewsCount >= 2 && avgRating > 0 && avgRating < 2.8;

    const createdTsRaw = prod?.created_at ? new Date(String(prod.created_at)).getTime() : NaN;
    const createdTs = Number.isFinite(createdTsRaw) ? createdTsRaw : 0;
    const ageHours = createdTs > 0 ? Math.max(0, (nowMs - createdTs) / (1000 * 60 * 60)) : 24 * 90;
    const ageDays = ageHours / 24;

    let offerScore = 0;

    if (offerMode === 'all') {
      // ── ONGLET 1 : TOUTES LES OFFRES (Score Bon Plan Intelligent) ──
      // 1. Ventes Flash actives & urgence fin proche
      if (flashMeta.isActiveFlash) {
        offerScore += 58 + flashMeta.urgencyScore;
      }
      // 2. Réductions réelles graduées (%)
      if (discountPct >= 40) offerScore += 56;
      else if (discountPct >= 25) offerScore += 44;
      else if (discountPct >= 15) offerScore += 34;
      else if (discountPct >= 5) offerScore += 22;
      else if (discountPct > 0) offerScore += 14;

      // 3. Avantage tarifs gros / paliers dégressifs
      if (ws.isWholesale) {
        offerScore += ws.savingsPct >= 15 ? 24 : ws.savingsPct > 0 ? 16 : 10;
      }

      // 4. Rapport qualité / prix relatif dans sa catégorie
      if (effPrice && catMedian && catMedian > 0) {
        const ratio = effPrice / catMedian;
        if (ratio <= 0.65) offerScore += 22;
        else if (ratio <= 0.85) offerScore += 14;
        else if (ratio <= 1.0) offerScore += 6;
      }

      // 5. Personnalisation, qualité fiche/boutique & tendances collectives
      offerScore += organicScore * 0.5;
      if (isVerified) offerScore += 6;
      if (isPoorlyRated) offerScore -= 22;
      if (isOutOfStock) offerScore -= 65;
    } else if (offerMode === 'wholesale') {
      // ── ONGLET 2 : VENTE EN GROS (Score Grossiste D1) ──
      offerScore += Math.min(38, ws.savingsPct * 1.15);
      offerScore += Math.min(12, ws.tiersCount * 4);
      if (ws.minOrderQty >= 2 && ws.minOrderQty <= 15) offerScore += 10;
      else if (ws.minOrderQty <= 50) offerScore += 6;
      else if (ws.minOrderQty <= 100) offerScore += 2;

      if (discountPct > 0) offerScore += Math.min(20, discountPct * 0.6);
      if (isVerified) offerScore += 10;
      if (bayesianProdRating >= 4.2) offerScore += 16;
      else if (bayesianProdRating >= 3.8) offerScore += 8;
      if (shopReviews >= 2 && shopAvg >= 4.2) offerScore += 8;

      offerScore += qualityScore * 0.35 + organicScore * 0.4 + trendScore * 0.4;
      if (isPoorlyRated) offerScore -= 22;
      if (isOutOfStock) {
        offerScore -= 70;
      } else if (stockNum !== null && ws.minOrderQty > 1 && stockNum < ws.minOrderQty) {
        offerScore -= 35;
      }
    } else if (offerMode === 'boosted') {
      // ── ONGLET 3 : PRODUITS VEDETTES (Tier 2 organique — Stars & Best-Sellers) ──
      if (reviewsCount >= 1) {
        const conf = Math.min(8, Math.log2(reviewsCount + 1) * 2.4);
        if (bayesianProdRating >= 4.4) offerScore += 34 + conf;
        else if (bayesianProdRating >= 4.0) offerScore += 22 + conf * 0.7;
        else if (bayesianProdRating >= 3.6) offerScore += 10;
        else if (isPoorlyRated) offerScore -= 30;
      }
      if (shopReviews >= 1 && shopAvg >= 4.2) {
        offerScore += 12 + Math.min(6, Math.log2(shopReviews + 1) * 1.8);
      }
      if (isVerified) offerScore += 10;

      offerScore += Math.min(34, Math.log1p(sales) * 12);
      offerScore += Math.min(14, Math.log1p(favorites) * 5.2);
      offerScore += trendScore * 0.85;
      if (hasVideo) offerScore += 14;
      if (discountPct >= 10) offerScore += 10;
      offerScore += qualityScore * 0.35 + shopScore * 0.25 + organicScore * 0.3;
      if (isOutOfStock) offerScore -= 75;
    } else if (offerMode === 'budget') {
      // ── ONGLET 4 : PETITS PRIX (Accessibilité Prix + Rapport Qualité/Prix) ──
      if (!effPrice || effPrice <= 0) {
        offerScore -= 120;
      } else {
        const pct = pricePercentileById.get(pid) ?? 0.5;
        // Plus le prix est bas sur tout le catalogue, plus le score est élevé (0..56)
        offerScore += (1 - pct) * 56;
        // Bonus courbe logarithmique absolue (ex: 300 FCFA >> 5 000 FCFA >> 45 000 FCFA)
        offerScore += Math.max(0, 32 - Math.log10(Math.max(100, effPrice)) * 6.5);

        // Aubaine relative dans sa catégorie (un sac PC 2x moins cher que la moyenne de sa catégorie)
        if (catMedian && catMedian > 0) {
          const ratio = effPrice / catMedian;
          if (ratio <= 0.55) offerScore += 22;
          else if (ratio <= 0.8) offerScore += 14;
          else if (ratio <= 1.0) offerScore += 6;
          else if (ratio >= 2.2) offerScore -= 10;
        }
      }

      if (discountPct > 0) offerScore += Math.min(22, discountPct * 0.65);
      if (hasImage) offerScore += 6;
      if (bayesianProdRating >= 4.0) offerScore += 10;
      else if (isPoorlyRated) offerScore -= 30;
      if (isOutOfStock) offerScore -= 80;

      // Affinité utilisateur douce + micro-rotation (±3 pts, ne perturbe pas la hiérarchie petits prix)
      offerScore += Math.max(-8, Math.min(16, organicScore * 0.14));
      offerScore += (hashToUnit(`budget:${effectiveSeed}:${pid}`) - 0.5) * 6;
    } else if (offerMode === 'recent') {
      // ── ONGLET 5 : NOUVEAUTÉS (Fraîcheur Chronologique + Pertinence Douce) ──
      if (ageHours < 6) offerScore += 115;
      else if (ageHours < 24) offerScore += 102;
      else if (ageHours < 72) offerScore += 86;
      else if (ageDays < 7) offerScore += 68;
      else if (ageDays < 14) offerScore += 48;
      else if (ageDays < 30) offerScore += 28;
      else offerScore += Math.max(0, 22 - Math.log1p(ageDays - 30) * 5);

      // Tie-break continu chronologique pour que le plus récent reste devant à tranche égale
      offerScore -= Math.min(14, ageHours * 0.015);

      offerScore += qualityScore * 0.28;
      if (discountPct > 0) offerScore += 10;
      offerScore += Math.max(-6, Math.min(18, organicScore * 0.15));
      if (isPoorlyRated) offerScore -= 18;
      if (isOutOfStock) offerScore -= 60;
    }

    return {
      product: {
        ...prod,
        _offer_score: Math.round(offerScore),
        _offer_mode: offerMode,
      },
      offerScore,
      sellerId,
      primaryCategory,
      createdTs,
      effPrice: effPrice ?? 999999999,
      isOutOfStock,
    };
  });

  // 5. Tri principal selon le mode (articles en stock toujours devant les ruptures de stock)
  scoredItems.sort((a, b) => {
    if (a.isOutOfStock !== b.isOutOfStock) return a.isOutOfStock ? 1 : -1;
    if (b.offerScore !== a.offerScore) return b.offerScore - a.offerScore;
    if (offerMode === 'recent' && b.createdTs !== a.createdTs) return b.createdTs - a.createdTs;
    if (offerMode === 'budget' && a.effPrice !== b.effPrice) return a.effPrice - b.effPrice;
    return hashToUnit(`off:${effectiveSeed}:${b.product.id}`) - hashToUnit(`off:${effectiveSeed}:${a.product.id}`);
  });

  // 6. Mode 'boosted' : Tier 1 = campagnes sponsorisées actives (Payant > Privilège gratuit),
  //    Tier 2 = meilleurs produits organiques vedettes (étoiles, ventes, vidéo) sans doublon.
  if (offerMode === 'boosted') {
    const scoredAdsByProd = new Map<
      string,
      { cand: SponsoredCampaignCandidate; score: number; priorityRank: number }
    >();
    for (const cand of eligibleSponsoredForPool) {
      const pid = String(cand?.product?.id || '');
      if (!pid) continue;
      const evalRes = scoreSponsoredCandidate(cand, effectiveSeed, userAdContext);
      if (!evalRes.eligible) continue;
      const prev = scoredAdsByProd.get(pid);
      if (!prev || evalRes.score > prev.score) {
        scoredAdsByProd.set(pid, {
          cand,
          score: evalRes.score,
          priorityRank: cand.isFreePrivileged || cand.priorityRank === 1 ? 1 : 0,
        });
      }
    }

    const tier1AdsRaw = Array.from(scoredAdsByProd.values())
      .sort((a, b) => {
        if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
        return b.score - a.score;
      })
      .map((entry) => {
        const pid = String(entry.cand.product.id);
        const enrichedProd = organicRanked.find((p) => String(p.id) === pid) || entry.cand.product;
        return {
          product: {
            ...enrichedProd,
            _offer_mode: 'boosted',
            _ad_is_sponsored: true,
            _ad_campaign_id: entry.cand.campaignId,
            _ad_badge: entry.cand.badge || 'Sponsorisé',
            _ad_priority_rank: entry.priorityRank,
            _ad_is_free_privileged: entry.priorityRank === 1,
            _ad_format: entry.cand.adFormat,
          },
          sellerId: String(entry.cand.sellerId || enrichedProd?.seller_id || ''),
          primaryCategory: getProductCategories(enrichedProd)[0] || 'autres',
          priorityRank: entry.priorityRank,
        };
      });

    // Garder strictement les payants avant les privilèges gratuits tout en évitant le monopole d'un vendeur
    const paidTier1 = applyOffersDiversity(
      tier1AdsRaw.filter((x) => x.priorityRank === 0),
      2,
      3
    );
    const freeTier1 = applyOffersDiversity(
      tier1AdsRaw.filter((x) => x.priorityRank === 1),
      2,
      3
    );
    const tier1 = [...paidTier1, ...freeTier1];
    const tier1Ids = new Set(tier1.map((x) => String(x.product.id)));

    const tier2Pool = scoredItems.filter((x) => !tier1Ids.has(String(x.product.id)));
    const tier2InStock = applyOffersDiversity(tier2Pool.filter((x) => !x.isOutOfStock), 2, 2);
    const tier2Oos = applyOffersDiversity(tier2Pool.filter((x) => x.isOutOfStock), 2, 2);
    const tier2 = [...tier2InStock, ...tier2Oos];

    return [...tier1.map((x) => x.product), ...tier2.map((x) => x.product)];
  }

  // 7. Diversité vendeur / catégorie pour 'all', 'wholesale', 'budget', 'recent'
  //    (les articles en stock sont toujours diversifiés séparément devant les ruptures)
  const catDiversity = offerMode === 'recent' ? 3 : 2;
  const diversified = [
    ...applyOffersDiversity(scoredItems.filter((x) => !x.isOutOfStock), 2, catDiversity),
    ...applyOffersDiversity(scoredItems.filter((x) => x.isOutOfStock), 2, catDiversity),
  ].map((x) => x.product);

  // 8. Injection native des produits sponsorisés (Phase 2) adaptée à chaque onglet
  if (eligibleSponsoredForPool.length > 0 && offerMode !== 'budget') {
    const slotPositions =
      offerMode === 'recent'
        ? [2, 8, 14, 20, 26, 32, 38, 44]
        : DEFAULT_NATIVE_AD_SLOTS;
    return interleaveSponsoredProducts(diversified, eligibleSponsoredForPool, {
      sessionSeed: effectiveSeed,
      userContext: userAdContext,
      slotPositions,
    });
  }

  return diversified;
}

// ============================================================================
// PHASE 8 : MOTEUR INTELLIGENT CATÉGORIES & SOUS-CATÉGORIES (D1 + ANTI-VIDE)
// ============================================================================

function isProductOutOfStock(prod: any): boolean {
  const raw = prod?.stock_qty;
  if (raw === null || raw === undefined || raw === '') return false;
  const qty = Number(raw);
  return Number.isFinite(qty) && qty <= 0;
}

/**
 * Tri serveur déterministe sur tout le pool filtré avant pagination,
 * garantissant toujours les articles en stock devant les ruptures de stock.
 */
export function sortProductsServerSide(
  products: any[],
  sortMode: OfferSortMode
): any[] {
  if (!Array.isArray(products) || products.length <= 1) return products;
  const withMeta = products.map((prod) => {
    const ws = computeWholesaleMetrics(prod);
    const effPrice = getEffectiveOfferPrice(prod, ws);
    const isOos = isProductOutOfStock(prod);
    const pop =
      Number(prod?.sales || 0) * 6 +
      Number(prod?.favorites_count || 0) * 3 +
      Number(prod?.reviews_count || 0) * 4 +
      Number(prod?.views || 0) * 0.25;
    const prodAvg = Number(prod?.avg_rating || 0);
    const prodRev = Number(prod?.reviews_count || 0);
    const shopAvg = Number(prod?.shop_avg_rating || 0);
    const shopRev = Number(prod?.shop_reviews_count || 0);
    const bayesianRating =
      (prodAvg * prodRev + shopAvg * Math.min(5, shopRev) * 0.5 + 3.5 * 2) /
      (prodRev + Math.min(5, shopRev) * 0.5 + 2);
    const createdTsRaw = prod?.created_at ? new Date(String(prod.created_at)).getTime() : NaN;
    const createdTs = Number.isFinite(createdTsRaw) ? createdTsRaw : 0;
    return {
      prod,
      effPrice,
      isOos,
      pop,
      bayesianRating,
      totalReviews: prodRev + shopRev,
      createdTs,
    };
  });

  if (sortMode === 'price_asc') {
    withMeta.sort((a, b) => {
      if (a.isOos !== b.isOos) return a.isOos ? 1 : -1;
      return (a.effPrice ?? 999999999) - (b.effPrice ?? 999999999) || b.pop - a.pop;
    });
  } else if (sortMode === 'price_desc') {
    withMeta.sort((a, b) => {
      if (a.isOos !== b.isOos) return a.isOos ? 1 : -1;
      return (b.effPrice ?? -1) - (a.effPrice ?? -1) || b.pop - a.pop;
    });
  } else if (sortMode === 'rating_desc') {
    withMeta.sort((a, b) => {
      if (a.isOos !== b.isOos) return a.isOos ? 1 : -1;
      return (
        b.bayesianRating - a.bayesianRating ||
        b.totalReviews - a.totalReviews ||
        b.pop - a.pop
      );
    });
  } else if (sortMode === 'recent') {
    withMeta.sort((a, b) => {
      if (a.isOos !== b.isOos) return a.isOos ? 1 : -1;
      return b.createdTs - a.createdTs || b.pop - a.pop;
    });
  } else {
    // 'popular'
    withMeta.sort((a, b) => {
      if (a.isOos !== b.isOos) return a.isOos ? 1 : -1;
      return b.pop - a.pop || (a.effPrice ?? 999999999) - (b.effPrice ?? 999999999);
    });
  }

  return withMeta.map((x) => x.prod);
}

function getNormalizedProductCategoryTokens(prod: any): string[] {
  const out = new Set<string>();
  const addVal = (v: unknown) => {
    const n = normalizeSearchText(v);
    if (n) out.add(n);
  };
  addVal(prod?.category);
  addVal(prod?.subcategory);
  const rawArr = safeParseJson<unknown[]>(prod?.categories_json, []);
  if (Array.isArray(rawArr)) {
    for (const item of rawArr) addVal(item);
  }
  if (Array.isArray(prod?.categories)) {
    for (const item of prod.categories) addVal(item);
  }
  return Array.from(out);
}

export interface OfficialCategoryRecord {
  id: string;
  slug: string;
  name: string;
  short_label?: string;
  description?: string;
  icon?: string;
  logo_url?: string;
  subcategories?: string[];
  smart_profile?: string;
  display_order?: number;
  featured_home?: number;
  is_active?: number;
}

/**
 * Matching exact & sans limite de 60 sous-catégories entre un produit D1 et
 * une catégorie officielle (par id, slug, name, short_label) ou une sous-catégorie précise.
 * Insensible à la casse et aux accents.
 */
export function matchesOfficialCategory(
  prod: any,
  targetCategory: string,
  officialCategories: OfficialCategoryRecord[] = []
): boolean {
  const targetNorm = normalizeSearchText(targetCategory);
  if (!targetNorm || targetNorm === 'tous' || targetNorm === 'all') return true;

  const prodTokens = getNormalizedProductCategoryTokens(prod);
  if (prodTokens.length === 0) return false;

  const matchedUniv = officialCategories.find(
    (c) =>
      normalizeSearchText(c.id) === targetNorm ||
      normalizeSearchText(c.slug) === targetNorm ||
      normalizeSearchText(c.name) === targetNorm ||
      (c.short_label && normalizeSearchText(c.short_label) === targetNorm)
  );

  const acceptedSet = new Set<string>([targetNorm]);
  if (matchedUniv) {
    const addNorm = (v: unknown) => {
      const n = normalizeSearchText(v);
      if (n) acceptedSet.add(n);
    };
    addNorm(matchedUniv.id);
    addNorm(matchedUniv.slug);
    addNorm(matchedUniv.name);
    addNorm(matchedUniv.short_label);
    if (Array.isArray(matchedUniv.subcategories)) {
      for (const sub of matchedUniv.subcategories) addNorm(sub);
    }
  }

  for (const tok of prodTokens) {
    if (acceptedSet.has(tok)) return true;
  }
  return false;
}

export interface CategoryIntelligenceInput {
  categories: OfficialCategoryRecord[];
  products: any[];
  userId?: string | null;
  userProfile?: {
    school?: string | null;
    filiere?: string | null;
    country?: string | null;
  } | null;
  userMatiereNames?: string[];
  interactions?: UserProductInteractionRow[];
  cartProductIds?: string[];
  orders?: UserOrderRow[];
  communitySignals?: CollectiveEngagementRow[];
  communitySearches?: CollectiveSearchDemandRow[];
  nowMs?: number;
}

/**
 * Enrichit et classe intelligemment les catégories officielles D1 et leurs sous-catégories :
 * - Calcule `product_count` réel par catégorie et `subcategory_counts` par sous-catégorie
 * - Remonte automatiquement les sous-catégories peuplées (count > 0) en tête,
 *   classées par demande collective + affinité utilisateur + volume d'articles
 * - Préserve l'ordre officiel Admin (`display_order`) sur `categories` et expose
 *   `recommendedCategoryIds` (top catégories personnalisées pour cet utilisateur)
 */
export function rankCategoriesAndSubcategories(input: CategoryIntelligenceInput): {
  categories: Array<
    OfficialCategoryRecord & {
      product_count: number;
      subcategory_counts: Record<string, number>;
      active_subcategories_count: number;
      _category_score: number;
    }
  >;
  recommendedCategoryIds: string[];
} {
  const {
    categories,
    products,
    userId = null,
    userProfile = null,
    userMatiereNames = [],
    interactions = [],
    cartProductIds = [],
    orders = [],
    communitySignals = [],
    communitySearches = [],
    nowMs = Date.now(),
  } = input;

  if (!Array.isArray(categories) || categories.length === 0) {
    return { categories: [], recommendedCategoryIds: [] };
  }

  const productById = new Map<string, any>();
  const productTokensById = new Map<string, string[]>();
  for (const p of products || []) {
    const pid = String(p?.id || '');
    if (!pid) continue;
    productById.set(pid, p);
    productTokensById.set(pid, getNormalizedProductCategoryTokens(p));
  }

  // Affinité utilisateur par token de catégorie / sous-catégorie
  const userTokenAffinity = new Map<string, number>();
  const addUserProdAffinity = (pid: string, weight: number) => {
    const toks = productTokensById.get(pid);
    if (!toks) return;
    for (const tk of toks) {
      userTokenAffinity.set(tk, (userTokenAffinity.get(tk) || 0) + weight);
    }
  };

  for (const inter of interactions) {
    const pid = String(inter?.product_id || '');
    if (!pid) continue;
    const t = normalizeText(inter?.interaction_type || 'view');
    const baseW = INTERACTION_WEIGHTS[t] ?? 1.0;
    const decay = Math.max(0.2, Math.exp(-getAgeDays(inter?.created_at, nowMs) / 14));
    addUserProdAffinity(pid, baseW * decay);
  }
  for (const pid of cartProductIds) {
    addUserProdAffinity(String(pid), 4.5);
  }
  for (const ord of orders) {
    const pid = String(ord?.product_id || '');
    if (!pid) continue;
    const decay = Math.max(0.25, Math.exp(-getAgeDays(ord?.created_at, nowMs) / 30));
    addUserProdAffinity(pid, 6.0 * decay);
  }

  // Tendances collectives (Phase 5) par produit → projetées sur ses tokens catégories
  const collectiveTrendMap = computeCollectiveTrendScores(communitySignals, nowMs, userId);
  const collectiveTokenTrend = new Map<string, number>();
  for (const [pid, trend] of collectiveTrendMap.entries()) {
    const toks = productTokensById.get(pid);
    if (!toks) continue;
    for (const tk of toks) {
      collectiveTokenTrend.set(tk, (collectiveTokenTrend.get(tk) || 0) + trend.score);
    }
  }

  // Demande de recherche communautaire (Phase 5)
  const searchBoostForLabel = (labelNorm: string): number => {
    if (!labelNorm || labelNorm.length < 2) return 0;
    let best = 0;
    for (const sRow of communitySearches) {
      const qn = normalizeSearchText(sRow?.query_norm);
      const cnt = Number(sRow?.search_count || 0);
      if (qn.length < 2 || cnt <= 0) continue;
      if (hasWordStartMatch(labelNorm, qn) || (qn.length >= 3 && hasWordStartMatch(qn, labelNorm))) {
        const ageDays = sRow?.last_searched_at ? getAgeDays(sRow.last_searched_at, nowMs) : 3;
        const decay = Math.max(0.25, Math.exp(-ageDays / 10));
        best = Math.max(best, Math.min(20, Math.log1p(cnt) * 6.5 * decay));
      }
    }
    return best;
  };

  const userFiliereNorm = normalizeSearchText(userProfile?.filiere);
  const userMatieresNorm = userMatiereNames.map(normalizeSearchText).filter((m) => m.length >= 3);

  const enriched = categories.map((cat) => {
    const subs = Array.isArray(cat.subcategories)
      ? cat.subcategories.map((s) => String(s || '').trim()).filter(Boolean)
      : [];

    const catAccepted = new Set<string>();
    const addNorm = (v: unknown) => {
      const n = normalizeSearchText(v);
      if (n) catAccepted.add(n);
    };
    addNorm(cat.id);
    addNorm(cat.slug);
    addNorm(cat.name);
    addNorm(cat.short_label);
    const subNormToOriginal = new Map<string, string>();
    for (const sub of subs) {
      const sn = normalizeSearchText(sub);
      if (sn) {
        catAccepted.add(sn);
        if (!subNormToOriginal.has(sn)) subNormToOriginal.set(sn, sub);
      }
    }

    let productCount = 0;
    let inStockCount = 0;
    const subCounts: Record<string, number> = {};
    const subDemand = new Map<string, number>();

    for (const p of products || []) {
      const pid = String(p?.id || '');
      const toks = productTokensById.get(pid) || getNormalizedProductCategoryTokens(p);
      let matchedCat = false;
      const matchedSubsForProd = new Set<string>();

      for (const tk of toks) {
        if (catAccepted.has(tk)) matchedCat = true;
        const origSub = subNormToOriginal.get(tk);
        if (origSub) matchedSubsForProd.add(origSub);
      }

      if (matchedCat) {
        productCount++;
        if (!isProductOutOfStock(p)) inStockCount++;
      }
      if (matchedSubsForProd.size > 0) {
        const prodMomentum =
          Number(p?.sales || 0) * 2.5 +
          Number(p?.favorites_count || 0) * 1.2 +
          Number(p?.views || 0) * 0.1 +
          (collectiveTrendMap.get(pid)?.score || 0);
        for (const origSub of matchedSubsForProd) {
          subCounts[origSub] = (subCounts[origSub] || 0) + 1;
          subDemand.set(origSub, (subDemand.get(origSub) || 0) + prodMomentum);
        }
      }
    }

    // Tri intelligent des sous-catégories : peuplées (count > 0) TOUJOURS avant les vides
    const rankedSubs = subs
      .map((sub, origIdx) => {
        const sn = normalizeSearchText(sub);
        const cnt = subCounts[sub] || 0;
        const uAff = userTokenAffinity.get(sn) || 0;
        const cTrend = collectiveTokenTrend.get(sn) || 0;
        const sDemand = searchBoostForLabel(sn);
        const pMomentum = subDemand.get(sub) || 0;
        const score =
          (cnt > 0 ? 1000 : 0) +
          Math.min(40, Math.log1p(cnt) * 16) +
          Math.min(35, uAff * 4.5) +
          Math.min(25, Math.log1p(pMomentum) * 6) +
          Math.min(20, cTrend * 0.5) +
          sDemand;
        return { sub, cnt, score, origIdx };
      })
      .sort((a, b) => {
        if (a.cnt > 0 !== b.cnt > 0) return a.cnt > 0 ? -1 : 1;
        if (b.score !== a.score) return b.score - a.score;
        return a.origIdx - b.origIdx;
      })
      .map((x) => x.sub);

    const activeSubcategoriesCount = Object.values(subCounts).filter((n) => n > 0).length;

    // Score global personnalisé de la catégorie (pour le bloc "Pour vous")
    let catUserAff = 0;
    let catCollective = 0;
    for (const tk of catAccepted) {
      catUserAff += userTokenAffinity.get(tk) || 0;
      catCollective += collectiveTokenTrend.get(tk) || 0;
    }

    const catTextNorm = normalizeSearchText(`${cat.name} ${cat.short_label || ''} ${cat.description || ''} ${subs.slice(0, 15).join(' ')}`);
    let profileMatchScore = 0;
    if (userFiliereNorm && userFiliereNorm.length >= 3 && catTextNorm.includes(userFiliereNorm)) {
      profileMatchScore += 22;
    }
    for (const m of userMatieresNorm) {
      if (catTextNorm.includes(m)) {
        profileMatchScore += 14;
        break;
      }
    }

    const searchDemand = Math.max(
      searchBoostForLabel(normalizeSearchText(cat.name)),
      searchBoostForLabel(normalizeSearchText(cat.short_label || ''))
    );

    const categoryScore =
      (inStockCount > 0 ? 40 : productCount > 0 ? 15 : 0) +
      Math.min(28, Math.log1p(inStockCount) * 12) +
      Math.min(55, Math.log1p(catUserAff) * 18) +
      Math.min(24, Math.log1p(catCollective) * 8) +
      searchDemand +
      profileMatchScore;

    return {
      ...cat,
      subcategories: rankedSubs,
      product_count: productCount,
      subcategory_counts: subCounts,
      active_subcategories_count: activeSubcategoriesCount,
      _category_score: Math.round(categoryScore),
      _has_signal: inStockCount > 0 || catUserAff > 0 || profileMatchScore > 0,
    };
  });

  // Top catégories recommandées pour cet utilisateur (priorité aux catégories peuplées / aimées)
  const recommendedCategoryIds = [...enriched]
    .filter((c) => c._has_signal && c._category_score >= 25)
    .sort((a, b) => {
      if (b._category_score !== a._category_score) return b._category_score - a._category_score;
      return Number(a.display_order || 999) - Number(b.display_order || 999);
    })
    .slice(0, 5)
    .map((c) => c.id);

  return {
    categories: enriched.map(({ _has_signal, ...rest }) => rest),
    recommendedCategoryIds,
  };
}

export interface CategoryProductsRankingInput extends MarketplaceRankingInput {
  category?: string | null;
  search?: string | null;
  saleMode?: OfferSaleMode;
  sort?: OfferSortMode;
  sponsoredCandidates?: SponsoredCampaignCandidate[];
  userAdContext?: AdRankingUserContext;
}

/**
 * Classement dédié à l'intérieur d'un rayon / catégorie (Phase 8) :
 * - Filtre `saleMode` (En gros / À l'unité) côté serveur sur tout le rayon avant pagination
 * - Si recherche texte intra-rayon (`search`) : utilise le moteur Phase 3 (`scoreMarketplaceSearchProducts`)
 *   au lieu d'un brut SQL LIKE trié par date
 * - Si tri manuel (`price_asc`, `price_desc`, `rating_desc`, `recent`, `popular`) :
 *   tri serveur sur tout le rayon avec en-stock toujours avant rupture
 * - Sinon (`recommended`) : Phases 1 + 5 (`rankMarketplaceProducts`), en-stock avant rupture,
 *   et Phase 2 (`interleaveSponsoredProducts`) ciblé sur la catégorie active
 */
export function rankCategoryProducts(input: CategoryProductsRankingInput): any[] {
  const {
    products,
    search = '',
    saleMode = 'all',
    sort = 'recommended',
    sponsoredCandidates = [],
    userAdContext = {},
    sessionSeed,
    nowMs = Date.now(),
  } = input;

  if (!Array.isArray(products) || products.length === 0) return [];
  const effectiveSeed = (sessionSeed && sessionSeed.trim()) || 'cat-default-seed';

  // 1. Pré-filtre mode de vente sur TOUT le rayon avant classement & pagination
  let pool = products;
  if (saleMode === 'wholesale') {
    pool = products.filter((p) => isWholesaleProduct(p));
  } else if (saleMode === 'retail') {
    pool = products.filter((p) => normalizeText(p?.sale_mode) !== 'wholesale_only');
  }
  if (pool.length === 0) return [];

  const cleanSearch = String(search || '').trim();
  const cleanSort = normalizeText(sort || 'recommended') as OfferSortMode;

  // 2. Recherche intra-rayon → Phase 3 (pertinence texte sans accents + étoiles produit/boutique + rapport qualité/prix)
  if (cleanSearch.length > 0) {
    const searchSort = cleanSort === 'recommended' ? 'relevance' : cleanSort;
    const searched = scoreMarketplaceSearchProducts(pool, cleanSearch, searchSort);
    return [
      ...searched.filter((p) => !isProductOutOfStock(p)),
      ...searched.filter((p) => isProductOutOfStock(p)),
    ];
  }

  // 3. Tri manuel explicite côté serveur sur tout le rayon
  if (
    cleanSort === 'price_asc' ||
    cleanSort === 'price_desc' ||
    cleanSort === 'popular' ||
    cleanSort === 'rating_desc' ||
    cleanSort === 'recent'
  ) {
    return sortProductsServerSide(pool, cleanSort);
  }

  // 4. Mode Recommandé : Phases 1 + 5 + en-stock strict devant ruptures + Phase 2 pubs ciblées rayon
  const organic = rankMarketplaceProducts({
    ...input,
    products: pool,
    sessionSeed: effectiveSeed,
    nowMs,
  });

  const stockOrdered = [
    ...organic.filter((p) => !isProductOutOfStock(p)),
    ...organic.filter((p) => isProductOutOfStock(p)),
  ];

  const allowedIds = new Set(stockOrdered.map((p) => String(p.id || '')));
  const eligibleAds = sponsoredCandidates.filter((c) => allowedIds.has(String(c?.product?.id || '')));
  if (eligibleAds.length > 0) {
    return interleaveSponsoredProducts(stockOrdered, eligibleAds, {
      sessionSeed: effectiveSeed,
      userContext: userAdContext,
    });
  }

  return stockOrdered;
}

/**
 * Génère jusqu'à `limit` suggestions complémentaires en stock depuis le reste du catalogue
 * lorsqu'une catégorie ou sous-catégorie contient peu ou 0 produit (anti-page vide).
 */
export function buildCategoryFallbackSuggestions(
  allProducts: any[],
  excludeProductIds: Set<string>,
  rankingInput: Omit<MarketplaceRankingInput, 'products'>,
  limit = 8
): any[] {
  const candidates = (allProducts || []).filter(
    (p) => p?.id && !excludeProductIds.has(String(p.id)) && !isProductOutOfStock(p)
  );
  if (candidates.length === 0) return [];
  const ranked = rankMarketplaceProducts({
    ...rankingInput,
    products: candidates,
  });
  return ranked.slice(0, Math.max(1, limit));
}






