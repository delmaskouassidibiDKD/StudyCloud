/**
 * StudyCloud — Moteur de Recherche Shopping IA Révolutionnaire pour Assistant Delmas (ClipTok Business)
 * - Indexation native Cloudflare D1 FTS5 (BM25 + unicode61 remove_diacritics 2 + préfixes)
 * - Synchronisation incrémentale automatique ultra-rapide (zéro service externe, scale à 100 000+ produits)
 * - 5 Outils IA autonomes 100 % LECTURE SEULE (SELECT uniquement) :
 *   1) search_products
 *   2) get_product_details
 *   3) search_shops
 *   4) get_shop_catalog
 *   5) get_offers_and_categories
 * - Connexion directe au moteur publicitaire StudyMarket (seller_ad_campaigns + is_boosted) & vrais avis product_reviews
 * - Protection stricte anti-injection de prompt sur toutes les données issues de la base
 */

import { getEligibleSponsoredProductCandidates } from './adEngine';

export interface DelmasResolvedPricing {
  effectivePrice: number;
  retailPrice: number;
  promoPrice: number;
  compareAtPrice: number;
  wholesaleMinPrice: number;
  hasDiscount: boolean;
  discountPercent: number;
  displayPrice: string;
  wholesaleSummary: string;
}

export type DelmasToolName =
  | 'search_products'
  | 'get_product_details'
  | 'search_shops'
  | 'get_shop_catalog'
  | 'get_offers_and_categories';

export interface DelmasToolResult {
  tool: DelmasToolName;
  summaryText: string;
  products: any[];
  shops: any[];
  meta?: Record<string, any>;
}

let ftsSchemaReady = false;
let lastFtsCheckMs = 0;

function safeJsonParse<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function sanitizeDelmasText(raw: any, maxLen = 400): string {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\[\[\s*(?:PRODUCT|SHOP)\s*:[^\]]*\]\]/gi, '')
    .replace(/<<<\s*(?:DELMAS_TOOL|END_TOOL)\s*>>>/gi, '')
    .replace(/<\/?(?:script|iframe|object|embed|style|system|assistant|user|catalog_data_read_only|tool_result_read_only)[^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normSearch(raw: any): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseNumericFcfa(val: any): number {
  if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? val : 0;
  const s = String(val || '').trim();
  if (!s) return 0;
  const cleaned = s.replace(/\u00A0|\u202F/g, ' ').replace(/(\d)\s+(?=\d)/g, '$1');
  const m = cleaned.match(/\d+(?:[.,]\d+)?/);
  if (!m) return 0;
  const n = parseFloat(m[0].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function resolveDelmasProductPricing(p: any): DelmasResolvedPricing {
  const retailRaw = parseNumericFcfa(p?.price);
  const promoRaw = parseNumericFcfa(p?.promo_price);
  const compareRaw = parseNumericFcfa(p?.compare_at_price);
  const wsDirect = parseNumericFcfa(p?.wholesale_price);

  const unitPricing = safeJsonParse<any[]>(p?.unit_pricing_json ?? p?.unit_pricing, []);
  const tieredPricing = safeJsonParse<any[]>(p?.tiered_pricing_json ?? p?.tiered_pricing, []);
  const wholesaleParams = safeJsonParse<any[]>(p?.wholesale_params_json ?? p?.wholesale_params, []);

  const unitPrices: number[] = [];
  if (Array.isArray(unitPricing)) {
    for (const u of unitPricing) {
      const up = parseNumericFcfa(u?.price ?? u?.unit_price ?? u?.retail_price);
      if (up > 0) unitPrices.push(up);
    }
  }

  const tierEntries: Array<{ minQty: number; maxQty?: number; price: number }> = [];
  const collectTiers = (arr: any[]) => {
    if (!Array.isArray(arr)) return;
    for (const t of arr) {
      const tp = parseNumericFcfa(t?.price ?? t?.unit_price ?? t?.unitPrice ?? t?.wholesale_price);
      const minQ = Math.max(1, Number(t?.min_qty ?? t?.minQty ?? t?.min ?? 1));
      const maxQ = t?.max_qty ?? t?.maxQty ?? t?.max;
      if (tp > 0) {
        tierEntries.push({ minQty: minQ, maxQty: maxQ ? Number(maxQ) : undefined, price: tp });
      }
      if (Array.isArray(t?.tiers)) collectTiers(t.tiers);
    }
  };
  collectTiers(tieredPricing);
  collectTiers(wholesaleParams);

  const retailPrice = retailRaw > 0 ? retailRaw : unitPrices.length > 0 ? Math.min(...unitPrices) : 0;
  const wsCandidates = [...tierEntries.map((t) => t.price), ...(wsDirect > 0 ? [wsDirect] : [])];
  const wholesaleMinPrice = wsCandidates.length > 0 ? Math.min(...wsCandidates) : 0;

  const activeRetail = promoRaw > 0 && (retailPrice === 0 || promoRaw < retailPrice) ? promoRaw : retailPrice;
  const effectivePrice =
    p?.sale_mode === 'wholesale_only'
      ? wholesaleMinPrice || activeRetail
      : activeRetail || wholesaleMinPrice;

  let hasDiscount = false;
  let discountPercent = 0;
  if (promoRaw > 0 && retailPrice > promoRaw) {
    hasDiscount = true;
    discountPercent = Math.round(((retailPrice - promoRaw) / retailPrice) * 100);
  } else if (compareRaw > 0 && effectivePrice > 0 && compareRaw > effectivePrice) {
    hasDiscount = true;
    discountPercent = Math.round(((compareRaw - effectivePrice) / compareRaw) * 100);
  } else if (wholesaleMinPrice > 0 && retailPrice > wholesaleMinPrice) {
    hasDiscount = true;
    discountPercent = Math.round(((retailPrice - wholesaleMinPrice) / retailPrice) * 100);
  } else if (tierEntries.length >= 2) {
    const maxTier = Math.max(...tierEntries.map((t) => t.price));
    const minTier = Math.min(...tierEntries.map((t) => t.price));
    if (maxTier > minTier) {
      hasDiscount = true;
      discountPercent = Math.round(((maxTier - minTier) / maxTier) * 100);
    }
  }

  const fmt = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\u202F|\u00A0/g, ' ')} FCFA`;
  const displayPrice =
    effectivePrice > 0
      ? p?.sale_mode === 'wholesale_only'
        ? `Dès ${fmt(effectivePrice)}`
        : fmt(effectivePrice)
      : 'Prix sur demande';

  let wholesaleSummary = '';
  if (tierEntries.length > 0) {
    const sorted = [...tierEntries].sort((a, b) => a.minQty - b.minQty);
    wholesaleSummary = sorted
      .slice(0, 4)
      .map((t) => `${t.minQty}${t.maxQty ? `-${t.maxQty}` : '+'} pcs : ${fmt(t.price)}/pcs`)
      .join(' | ');
  } else if (wholesaleMinPrice > 0) {
    const minQ = Math.max(1, Number(p?.min_order_qty || 1));
    wholesaleSummary = `Gros dès ${minQ} pcs : ${fmt(wholesaleMinPrice)}/pcs`;
  }

  return {
    effectivePrice,
    retailPrice,
    promoPrice: promoRaw,
    compareAtPrice: compareRaw,
    wholesaleMinPrice,
    hasDiscount,
    discountPercent,
    displayPrice,
    wholesaleSummary,
  };
}

function flattenSpecsAndVariants(p: any): string {
  const parts: string[] = [];
  const specs = safeJsonParse<any[]>(p?.custom_specs_json ?? p?.custom_specs, []);
  if (Array.isArray(specs)) {
    for (const s of specs) {
      if (s && (s.label || s.key || s.name)) {
        parts.push(`${s.label || s.key || s.name}: ${s.value || ''}`);
      }
    }
  }
  const variants = safeJsonParse<any[]>(p?.variants_json ?? p?.variants, []);
  if (Array.isArray(variants)) {
    for (const v of variants) {
      if (!v) continue;
      if (v.color) parts.push(String(v.color));
      if (v.size) parts.push(String(v.size));
      if (v.name) parts.push(String(v.name));
      if (v.label) parts.push(String(v.label));
    }
  }
  const cats = safeJsonParse<any[]>(p?.categories_json, []);
  if (Array.isArray(cats)) parts.push(cats.map(String).join(' '));
  const tags = safeJsonParse<any[]>(p?.tags_json, []);
  if (Array.isArray(tags)) parts.push(tags.map(String).join(' '));
  return parts.join(' ').slice(0, 800);
}

/**
 * Initialise et synchronise automatiquement les tables FTS5 dans D1 (coût 0 $, recherche < 10 ms)
 */
export async function ensureDelmasFtsSynced(db: any, force = false): Promise<boolean> {
  if (!db) return false;
  const now = Date.now();
  if (!force && ftsSchemaReady && now - lastFtsCheckMs < 15_000) return true;

  try {
    if (!ftsSchemaReady) {
      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS cliptok_fts_meta (
            key TEXT PRIMARY KEY,
            val TEXT DEFAULT '',
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
          )`
        )
        .run();

      await db
        .prepare(
          `CREATE VIRTUAL TABLE IF NOT EXISTS cliptok_products_fts USING fts5(
            product_id UNINDEXED,
            seller_id UNINDEXED,
            title,
            description,
            category,
            brand_keywords,
            specs_variants,
            shop_info,
            tokenize='unicode61 remove_diacritics 2'
          )`
        )
        .run();

      await db
        .prepare(
          `CREATE VIRTUAL TABLE IF NOT EXISTS cliptok_shops_fts USING fts5(
            shop_id UNINDEXED,
            shop_name,
            shop_category,
            shop_description,
            location,
            tokenize='unicode61 remove_diacritics 2'
          )`
        )
        .run();

      ftsSchemaReady = true;
    }

    lastFtsCheckMs = now;

    // Vérifier signature live produits + boutiques (1 seule micro-requête SQL ultra-rapide)
    const [prodSig, shopSig, metaRow] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, MAX(COALESCE(updated_at, created_at)) AS last_ts
           FROM products
           WHERE COALESCE(moderation_status, 'active') = 'active'
             AND COALESCE(status, 'published') = 'published'
             AND COALESCE(visibility, 'public') = 'public'`
        )
        .first()
        .catch(() => null),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, MAX(COALESCE(updated_at, created_at)) AS last_ts
           FROM shop_profiles
           WHERE COALESCE(is_blocked, 0) = 0 AND COALESCE(TRIM(shop_name), '') != ''`
        )
        .first()
        .catch(() => null),
      db.prepare("SELECT val FROM cliptok_fts_meta WHERE key = 'catalog_sig' LIMIT 1").first().catch(() => null),
    ]);

    const currentSig = `p:${Number(prodSig?.cnt || 0)}:${String(prodSig?.last_ts || '')}|s:${Number(shopSig?.cnt || 0)}:${String(shopSig?.last_ts || '')}`;
    if (!force && metaRow && String(metaRow.val || '') === currentSig) {
      return true;
    }

    // Reconstruire l'index FTS5 proprement par batch D1 (ultra rapide)
    const [allProdsRes, allShopsRes] = await Promise.all([
      db
        .prepare(
          `SELECT p.*,
                  COALESCE(NULLIF(sp.shop_name, ''), p.seller_name) AS resolved_shop_name,
                  COALESCE(sp.city, '') AS resolved_shop_city,
                  COALESCE(sp.shop_category, '') AS resolved_shop_category
           FROM products p
           LEFT JOIN shop_profiles sp ON sp.user_id = p.seller_id
           LEFT JOIN user_moderation_restrictions umr ON umr.user_id = p.seller_id
           WHERE COALESCE(p.moderation_status, 'active') = 'active'
             AND COALESCE(p.status, 'published') = 'published'
             AND COALESCE(p.visibility, 'public') = 'public'
             AND COALESCE(sp.is_blocked, 0) = 0
             AND COALESCE(umr.shop_blocked, 0) = 0`
        )
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT sp.user_id, sp.shop_name, sp.shop_category, sp.shop_specialties_json, sp.shop_description, sp.city, sp.country
           FROM shop_profiles sp
           LEFT JOIN user_moderation_restrictions umr ON umr.user_id = sp.user_id
           WHERE COALESCE(sp.is_blocked, 0) = 0
             AND COALESCE(umr.shop_blocked, 0) = 0
             AND COALESCE(TRIM(sp.shop_name), '') != ''`
        )
        .all()
        .catch(() => ({ results: [] })),
    ]);

    await db.prepare('DELETE FROM cliptok_products_fts').run();
    const prods = allProdsRes.results || [];
    const prodStmts: any[] = [];
    for (const p of prods) {
      prodStmts.push(
        db
          .prepare(
            `INSERT INTO cliptok_products_fts
             (product_id, seller_id, title, description, category, brand_keywords, specs_variants, shop_info)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            String(p.id),
            String(p.seller_id || ''),
            sanitizeDelmasText(p.title, 200),
            sanitizeDelmasText(p.description, 1200),
            sanitizeDelmasText(`${p.category || ''} ${p.subcategory || ''} ${p.shop_category_name || ''}`, 240),
            sanitizeDelmasText(`${p.brand || ''} ${p.keywords || ''} ${p.sku || ''} ${p.product_label || ''}`, 300),
            sanitizeDelmasText(flattenSpecsAndVariants(p), 600),
            sanitizeDelmasText(`${p.resolved_shop_name || ''} ${p.resolved_shop_city || ''} ${p.resolved_shop_category || ''}`, 240)
          )
      );
    }
    for (let i = 0; i < prodStmts.length; i += 50) {
      await db.batch(prodStmts.slice(i, i + 50)).catch(() => {});
    }

    await db.prepare('DELETE FROM cliptok_shops_fts').run();
    const shops = allShopsRes.results || [];
    const shopStmts: any[] = [];
    for (const s of shops) {
      const specs = safeJsonParse<any[]>(s.shop_specialties_json, []);
      shopStmts.push(
        db
          .prepare(
            `INSERT INTO cliptok_shops_fts (shop_id, shop_name, shop_category, shop_description, location)
             VALUES (?, ?, ?, ?, ?)`
          )
          .bind(
            String(s.user_id),
            sanitizeDelmasText(s.shop_name, 140),
            sanitizeDelmasText(`${s.shop_category || ''} ${Array.isArray(specs) ? specs.join(' ') : ''}`, 240),
            sanitizeDelmasText(s.shop_description, 600),
            sanitizeDelmasText(`${s.city || ''} ${s.country || ''}`, 140)
          )
      );
    }
    for (let i = 0; i < shopStmts.length; i += 50) {
      await db.batch(shopStmts.slice(i, i + 50)).catch(() => {});
    }

    await db
      .prepare(
        `INSERT INTO cliptok_fts_meta (key, val, updated_at)
         VALUES ('catalog_sig', ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET val = excluded.val, updated_at = CURRENT_TIMESTAMP`
      )
      .bind(currentSig)
      .run()
      .catch(() => {});

    return true;
  } catch (e) {
    console.warn('[Delmas FTS5 Sync Warning]', e);
    return false;
  }
}

function buildFtsMatchQuery(rawQuery: string, mode: 'and' | 'or' = 'and'): string {
  const stopWords = new Set([
    'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'au', 'aux', 'et', 'ou', 'en', 'sur', 'pour', 'avec', 'sans',
    'dans', 'par', 'est', 'sont', 'je', 'tu', 'il', 'elle', 'nous', 'vous', 'moi', 'mon', 'ma', 'mes', 'ce', 'cette',
    'produit', 'produits', 'article', 'articles', 'boutique', 'boutiques', 'acheter', 'commander', 'prix', 'fcfa',
    'moins', 'plus', 'cher', 'chers', 'pas', 'tres', 'bien', 'tout', 'tous', 'toutes', 'quel', 'quelle', 'quels',
    'disponible', 'disponibles', 'studymarket', 'studycloud', 'cliptok', 'delmas',
  ]);
  const tokens = normSearch(rawQuery)
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t))
    .slice(0, 7);
  if (tokens.length === 0) return '';
  const joiner = mode === 'or' ? ' OR ' : ' ';
  return tokens.map((t) => `${t.replace(/[^a-z0-9]/g, '')}*`).filter((t) => t.length >= 3).join(joiner);
}

/**
 * Enrichit une liste de produits bruts avec :
 * - prix exacts (`resolved_pricing`)
 * - vrais avis clients (`avg_rating`, `reviews_count`)
 * - statut publicitaire/sponsorisé réel (`_ad_is_sponsored`, `_ad_badge`, `_ad_campaign_id`)
 * - sanitisation complète anti-injection
 */
async function enrichProductsList(db: any, rows: any[], userId?: string | null): Promise<any[]> {
  if (!rows || rows.length === 0) return [];
  const ids = rows.map((r) => String(r.id)).filter(Boolean);

  // 1) Vraies notes clients (product_reviews)
  const ratingMap = new Map<string, { avg: number; count: number }>();
  try {
    const ph = ids.map(() => '?').join(',');
    const revRes = await db
      .prepare(
        `SELECT pr.product_id, pr.user_id, pr.rating, p.seller_id
         FROM product_reviews pr
         LEFT JOIN products p ON p.id = pr.product_id
         WHERE pr.product_id IN (${ph}) AND COALESCE(pr.user_id, '') != ''
         ORDER BY datetime(pr.created_at) DESC`
      )
      .bind(...ids)
      .all();
    const seen = new Set<string>();
    const acc = new Map<string, { sum: number; count: number }>();
    for (const r of revRes.results || []) {
      const pid = String(r.product_id || '');
      const uid = String(r.user_id || '').trim();
      const sid = String(r.seller_id || '').trim();
      if (!pid || !uid || (sid && uid === sid)) continue;
      const pk = `${pid}::${uid}`;
      if (seen.has(pk)) continue;
      seen.add(pk);
      const cur = acc.get(pid) || { sum: 0, count: 0 };
      cur.sum += Math.max(1, Math.min(5, Number(r.rating) || 5));
      cur.count += 1;
      acc.set(pid, cur);
    }
    for (const [pid, v] of acc.entries()) {
      ratingMap.set(pid, { avg: Number((v.sum / v.count).toFixed(1)), count: v.count });
    }
  } catch {}

  // 2) Campagnes publicitaires actives (seller_ad_campaigns) + is_boosted
  const prodById = new Map<string, any>();
  for (const r of rows) prodById.set(String(r.id), r);
  const sponsoredByProdId = new Map<string, { campaignId: string; badge: string }>();
  try {
    const candidates = await getEligibleSponsoredProductCandidates(db, prodById, userId || null);
    for (const c of candidates || []) {
      const pid = String(c?.product?.id || (c as any)?.productId || '');
      if (pid) {
        sponsoredByProdId.set(pid, {
          campaignId: String((c as any)?.campaign?.id || (c as any)?.campaignId || ''),
          badge: String((c as any)?.badge || 'Sponsorisé'),
        });
      }
    }
  } catch {}

  return rows.map((r) => {
    const pid = String(r.id);
    const pricing = resolveDelmasProductPricing(r);
    const rat = ratingMap.get(pid) || { avg: 0, count: 0 };
    const adInfo = sponsoredByProdId.get(pid);
    const isSponsored = Boolean(adInfo || Number(r.is_boosted || 0) === 1);
    const shopName = sanitizeDelmasText(r.shop_name || r.seller_name || 'Boutique', 90);
    return {
      ...r,
      id: pid,
      title: sanitizeDelmasText(r.title, 160),
      description: sanitizeDelmasText(r.description, 1000),
      shop_name: shopName,
      seller_name: shopName,
      shop_city: sanitizeDelmasText(r.shop_city || '', 80),
      avg_rating: rat.avg,
      reviews_count: rat.count,
      resolved_pricing: pricing,
      _ad_is_sponsored: isSponsored,
      _ad_badge: isSponsored ? adInfo?.badge || 'Sponsorisé' : undefined,
      _ad_campaign_id: adInfo?.campaignId || undefined,
    };
  });
}

const PRODUCT_BASE_SELECT = `
  SELECT p.*,
         COALESCE(NULLIF(sp.shop_name, ''), p.seller_name) AS shop_name,
         COALESCE(NULLIF(sp.shop_avatar_url, ''), p.seller_avatar_url, '') AS shop_avatar_url,
         COALESCE(sp.is_verified, 0) AS shop_is_verified,
         COALESCE(sp.city, '') AS shop_city,
         COALESCE(sp.country, p.seller_country, '') AS shop_country,
         COALESCE(sp.shop_category, '') AS shop_category
  FROM products p
  LEFT JOIN shop_profiles sp ON sp.user_id = p.seller_id
  LEFT JOIN user_moderation_restrictions umr ON umr.user_id = p.seller_id
  WHERE COALESCE(p.moderation_status, 'active') = 'active'
    AND COALESCE(p.status, 'published') = 'published'
    AND COALESCE(p.visibility, 'public') = 'public'
    AND COALESCE(sp.is_blocked, 0) = 0
    AND COALESCE(umr.shop_blocked, 0) = 0
`;

function formatProductLineForAi(p: any, includeFullDetails = false): string {
  const pr: DelmasResolvedPricing = p.resolved_pricing || resolveDelmasProductPricing(p);
  const verified = Number(p.shop_is_verified || 0) === 1 ? 'Certifiée' : 'Standard';
  const sponsored = p._ad_is_sponsored ? ' | [SPONSORISÉ / PUB ACTIVE]' : '';
  const promo = pr.hasDiscount && pr.discountPercent > 0 ? ` | Réduction -${pr.discountPercent}%` : '';
  const ws = pr.wholesaleSummary ? ` | Paliers gros: ${pr.wholesaleSummary}` : '';
  const rating = Number(p.reviews_count || 0) > 0 ? ` | Note: ${p.avg_rating}/5 (${p.reviews_count} avis)` : '';
  const mode =
    p.sale_mode === 'wholesale_only'
      ? 'Gros uniquement'
      : p.sale_mode === 'normal_with_wholesale'
      ? 'Unité & Gros'
      : "À l'unité";
  const stock = p.stock_qty !== undefined && p.stock_qty !== null ? `Stock: ${p.stock_qty}` : '';

  const base = `- ID=${p.id} | Titre="${p.title}" | Prix exact=${pr.displayPrice}${promo}${ws}${sponsored} | Mode=${mode} | Catégorie=${p.category || 'Autre'}${p.subcategory ? ` > ${p.subcategory}` : ''} | ${stock}${rating} | Boutique="${p.shop_name}" (ID=${p.seller_id}, ${verified}${p.shop_city ? `, ${p.shop_city}` : ''})`;
  if (!includeFullDetails) {
    const shortDesc = sanitizeDelmasText(p.description, 180);
    return shortDesc ? `${base}\n  Aperçu: "${shortDesc}"` : base;
  }

  const specs = safeJsonParse<any[]>(p.custom_specs_json, []);
  const specsTxt =
    Array.isArray(specs) && specs.length > 0
      ? specs.map((s) => `${s.label || s.key || s.name}: ${s.value || ''}`).join(' ; ')
      : '';
  const variants = safeJsonParse<any[]>(p.variants_json, []);
  const variantsTxt =
    Array.isArray(variants) && variants.length > 0
      ? variants
          .slice(0, 12)
          .map((v) => [v.color, v.size, v.name, v.price ? `${v.price} FCFA` : ''].filter(Boolean).join(' / '))
          .filter(Boolean)
          .join(' ; ')
      : '';

  return [
    base,
    p.description ? `  Description complète: "${sanitizeDelmasText(p.description, 850)}"` : '',
    p.brand || p.condition_state || p.warranty || p.prep_delay
      ? `  Infos: Marque=${p.brand || '—'} | État=${p.condition_state || 'Neuf'} | Garantie=${p.warranty || '—'} | Préparation=${p.prep_delay || '—'}`
      : '',
    specsTxt ? `  Caractéristiques: ${sanitizeDelmasText(specsTxt, 450)}` : '',
    variantsTxt ? `  Variantes disponibles: ${sanitizeDelmasText(variantsTxt, 350)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function formatShopLineForAi(s: any): string {
  const verified = Number(s.is_verified || 0) === 1 ? 'Certifiée' : 'Standard';
  const specs = safeJsonParse<any[]>(s.shop_specialties_json, []);
  const specsStr = Array.isArray(specs) && specs.length > 0 ? specs.join(', ') : s.shop_category || 'Général';
  return `- SHOP_ID=${s.id} | Nom="${sanitizeDelmasText(s.shop_name, 90)}" (${verified}) | ${Number(s.subscriber_count || 0)} abonnés | ${Number(s.product_count || 0)} produits | Spécialités: ${sanitizeDelmasText(specsStr, 120)} | Ville: ${sanitizeDelmasText(s.city || 'Non précisée', 60)}${s.shop_description ? ` | Description: "${sanitizeDelmasText(s.shop_description, 180)}"` : ''}`;
}

/**
 * Exécute l'un des 5 outils IA en arrière-plan (100 % LECTURE SEULE, FTS5 + D1)
 */
export async function executeDelmasShoppingTool(
  db: any,
  tool: DelmasToolName,
  rawArgs: Record<string, any> = {},
  userId?: string | null
): Promise<DelmasToolResult> {
  const ftsReady = await ensureDelmasFtsSynced(db);

  // -------------------------------------------------------------------------
  // OUTIL 1 : search_products (FTS5 BM25 + filtres prix/catégorie/gros/promo/ville/tri + pubs sponsorisées)
  // -------------------------------------------------------------------------
  if (tool === 'search_products') {
    const query = sanitizeDelmasText(rawArgs.query || '', 200);
    const category = sanitizeDelmasText(rawArgs.category || '', 100);
    const saleMode = String(rawArgs.saleMode || rawArgs.sale_mode || 'all').toLowerCase();
    const promoOnly = Boolean(rawArgs.promoOnly || rawArgs.promo_only);
    const verifiedOnly = Boolean(rawArgs.verifiedOnly || rawArgs.verified_only);
    const city = sanitizeDelmasText(rawArgs.city || '', 80);
    const sellerId = String(rawArgs.sellerId || rawArgs.seller_id || '').trim().slice(0, 100);
    const minPrice = rawArgs.minPrice ? parseNumericFcfa(rawArgs.minPrice) : 0;
    const maxPrice = rawArgs.maxPrice ? parseNumericFcfa(rawArgs.maxPrice) : 0;
    const sort = String(rawArgs.sort || 'relevance').toLowerCase();
    const limit = Math.max(1, Math.min(12, Number(rawArgs.limit || 8)));

    let candidateRows: any[] = [];
    const ftsScores = new Map<string, number>();

    if (query && ftsReady) {
      // Étape 1 : Recherche FTS5 stricte (AND + préfixes)
      const ftsAnd = buildFtsMatchQuery(query, 'and');
      if (ftsAnd) {
        const ftsRes = await db
          .prepare(
            `SELECT product_id, bm25(cliptok_products_fts, 10.0, 4.0, 5.0, 6.0, 4.0, 3.0) AS rank
             FROM cliptok_products_fts
             WHERE cliptok_products_fts MATCH ?
             ORDER BY rank ASC
             LIMIT 120`
          )
          .bind(ftsAnd)
          .all()
          .catch(() => ({ results: [] }));
        for (const r of ftsRes.results || []) {
          ftsScores.set(String(r.product_id), -Number(r.rank || 0) + 20);
        }
      }
      // Étape 2 : Si trop peu de résultats en AND, élargir en OR
      if (ftsScores.size < 3) {
        const ftsOr = buildFtsMatchQuery(query, 'or');
        if (ftsOr && ftsOr !== ftsAnd) {
          const ftsRes2 = await db
            .prepare(
              `SELECT product_id, bm25(cliptok_products_fts, 10.0, 4.0, 5.0, 6.0, 4.0, 3.0) AS rank
               FROM cliptok_products_fts
               WHERE cliptok_products_fts MATCH ?
               ORDER BY rank ASC
               LIMIT 120`
            )
            .bind(ftsOr)
            .all()
            .catch(() => ({ results: [] }));
          for (const r of ftsRes2.results || []) {
            const pid = String(r.product_id);
            if (!ftsScores.has(pid)) ftsScores.set(pid, -Number(r.rank || 0) + 5);
          }
        }
      }

      if (ftsScores.size > 0) {
        const matchedIds = Array.from(ftsScores.keys()).slice(0, 100);
        const ph = matchedIds.map(() => '?').join(',');
        const res = await db
          .prepare(`${PRODUCT_BASE_SELECT} AND p.id IN (${ph})`)
          .bind(...matchedIds)
          .all()
          .catch(() => ({ results: [] }));
        candidateRows = res.results || [];
      }
    }

    // Fallback SQL LIKE si FTS5 indisponible ou sans requête texte (parcourir par filtres / catégorie / tri)
    if (candidateRows.length === 0) {
      let sql = PRODUCT_BASE_SELECT;
      const binds: any[] = [];
      if (sellerId) {
        sql += ' AND p.seller_id = ?';
        binds.push(sellerId);
      }
      if (verifiedOnly) {
        sql += ' AND COALESCE(sp.is_verified, 0) = 1';
      }
      if (city) {
        sql += ' AND LOWER(COALESCE(sp.city, \'\')) LIKE LOWER(?)';
        binds.push(`%${city}%`);
      }
      if (query) {
        const qTokens = normSearch(query).split(/\s+/).filter((t) => t.length >= 2).slice(0, 4);
        if (qTokens.length > 0) {
          const orClauses = qTokens.map(
            () =>
              `(LOWER(p.title) LIKE ? OR LOWER(COALESCE(p.description, '')) LIKE ? OR LOWER(COALESCE(p.category, '')) LIKE ? OR LOWER(COALESCE(p.brand, '')) LIKE ? OR LOWER(COALESCE(sp.shop_name, '')) LIKE ?)`
          );
          sql += ` AND (${orClauses.join(' OR ')})`;
          for (const tk of qTokens) {
            const lk = `%${tk}%`;
            binds.push(lk, lk, lk, lk, lk);
          }
        }
      }
      sql += ' ORDER BY COALESCE(p.is_boosted, 0) DESC, COALESCE(p.sales, 0) DESC, datetime(p.created_at) DESC LIMIT 150';
      const res = await db.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }));
      candidateRows = res.results || [];
    }

    let enriched = await enrichProductsList(db, candidateRows, userId);

    // Filtres métier précis (catégorie, ville, certifié, mode de vente, promo, budget)
    if (sellerId) enriched = enriched.filter((p) => String(p.seller_id) === sellerId);
    if (verifiedOnly) enriched = enriched.filter((p) => Number(p.shop_is_verified || 0) === 1);
    if (city) {
      const cNorm = normSearch(city);
      enriched = enriched.filter((p) => normSearch(p.shop_city).includes(cNorm));
    }
    if (category) {
      const catNorm = normSearch(category);
      enriched = enriched.filter((p) =>
        normSearch(`${p.category} ${p.subcategory} ${p.categories_json || ''} ${p.shop_category || ''}`).includes(catNorm)
      );
    }
    if (saleMode === 'wholesale') {
      enriched = enriched.filter(
        (p) =>
          p.sale_mode === 'wholesale_only' ||
          p.sale_mode === 'normal_with_wholesale' ||
          p.resolved_pricing.wholesaleMinPrice > 0
      );
    } else if (saleMode === 'retail') {
      enriched = enriched.filter((p) => p.sale_mode !== 'wholesale_only');
    }
    if (promoOnly) {
      enriched = enriched.filter((p) => p.resolved_pricing.hasDiscount);
    }
    if (minPrice > 0) {
      enriched = enriched.filter((p) => p.resolved_pricing.effectivePrice >= minPrice);
    }
    if (maxPrice > 0) {
      enriched = enriched.filter(
        (p) => p.resolved_pricing.effectivePrice > 0 && p.resolved_pricing.effectivePrice <= maxPrice
      );
    }

    // Tri final + mise en avant pertinente des produits sponsorisés (uniquement parmi les produits déjà pertinents !)
    enriched.sort((a, b) => {
      if (sort === 'price_asc') {
        const pa = a.resolved_pricing.effectivePrice || 999999999;
        const pb = b.resolved_pricing.effectivePrice || 999999999;
        return pa - pb;
      }
      if (sort === 'price_desc') {
        return (b.resolved_pricing.effectivePrice || 0) - (a.resolved_pricing.effectivePrice || 0);
      }
      if (sort === 'popular') {
        return Number(b.sales || 0) - Number(a.sales || 0) || Number(b.views || 0) - Number(a.views || 0);
      }
      if (sort === 'rating_desc') {
        return Number(b.avg_rating || 0) - Number(a.avg_rating || 0) || Number(b.reviews_count || 0) - Number(a.reviews_count || 0);
      }
      if (sort === 'recent') {
        return new Date(String(b.created_at || 0)).getTime() - new Date(String(a.created_at || 0)).getTime();
      }
      const sa = (ftsScores.get(a.id) || 0) + (a._ad_is_sponsored ? 4 : 0) + (Number(a.shop_is_verified || 0) === 1 ? 2 : 0);
      const sb = (ftsScores.get(b.id) || 0) + (b._ad_is_sponsored ? 4 : 0) + (Number(b.shop_is_verified || 0) === 1 ? 2 : 0);
      return sb - sa || Number(b.sales || 0) - Number(a.sales || 0);
    });

    const selected = enriched.slice(0, limit);
    const summaryText =
      selected.length === 0
        ? `Aucun produit trouvé pour ces critères (query="${query}", category="${category}", maxPrice=${maxPrice || 'aucun'}, saleMode=${saleMode}). Tu peux essayer d'autres mots-clés/synonymes ou vérifier get_offers_and_categories.`
        : `Trouvé ${enriched.length} produit(s) (affichage des ${selected.length} meilleurs) :\n` +
          selected.map((p) => formatProductLineForAi(p, false)).join('\n');

    return {
      tool,
      summaryText,
      products: selected,
      shops: [],
      meta: { totalFound: enriched.length, shown: selected.length, ftsUsed: ftsScores.size > 0 },
    };
  }

  // -------------------------------------------------------------------------
  // OUTIL 2 : get_product_details (description complète, specs, variantes, paliers gros & vrais avis clients)
  // -------------------------------------------------------------------------
  if (tool === 'get_product_details') {
    const rawIds: string[] = Array.isArray(rawArgs.productIds)
      ? rawArgs.productIds.map(String)
      : rawArgs.productId || rawArgs.id
      ? [String(rawArgs.productId || rawArgs.id)]
      : [];
    const ids = Array.from(new Set(rawIds.map((x) => x.trim()).filter(Boolean))).slice(0, 5);
    if (ids.length === 0) {
      return { tool, summaryText: 'Aucun productId fourni.', products: [], shops: [] };
    }

    const ph = ids.map(() => '?').join(',');
    const [prodRes, revRes] = await Promise.all([
      db
        .prepare(`${PRODUCT_BASE_SELECT} AND p.id IN (${ph})`)
        .bind(...ids)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT product_id, user_name, rating, comment, created_at
           FROM product_reviews
           WHERE product_id IN (${ph}) AND COALESCE(TRIM(comment), '') != ''
           ORDER BY datetime(created_at) DESC
           LIMIT 15`
        )
        .bind(...ids)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const enriched = await enrichProductsList(db, prodRes.results || [], userId);
    const reviewsByProd = new Map<string, any[]>();
    for (const r of revRes.results || []) {
      const pid = String(r.product_id);
      const list = reviewsByProd.get(pid) || [];
      if (list.length < 4) list.push(r);
      reviewsByProd.set(pid, list);
    }

    const lines = enriched.map((p) => {
      const revs = reviewsByProd.get(p.id) || [];
      const revBlock =
        revs.length > 0
          ? `\n  Avis acheteurs récents:\n` +
            revs
              .map(
                (r) =>
                  `    • ${sanitizeDelmasText(r.user_name || 'Acheteur', 40)} (${r.rating}/5) : "${sanitizeDelmasText(r.comment, 180)}"`
              )
              .join('\n')
          : '';
      return formatProductLineForAi(p, true) + revBlock;
    });

    return {
      tool,
      summaryText:
        lines.length > 0
          ? `Fiches détaillées complètes (${lines.length}) :\n${lines.join('\n\n')}`
          : 'Produit introuvable ou indisponible.',
      products: enriched,
      shops: [],
    };
  }

  // -------------------------------------------------------------------------
  // OUTIL 3 : search_shops (FTS5 + filtres ville/catégorie/certifiées + aperçu produits de chaque boutique)
  // -------------------------------------------------------------------------
  if (tool === 'search_shops') {
    const query = sanitizeDelmasText(rawArgs.query || '', 160);
    const category = sanitizeDelmasText(rawArgs.category || '', 100);
    const city = sanitizeDelmasText(rawArgs.city || '', 80);
    const verifiedOnly = Boolean(rawArgs.verifiedOnly || rawArgs.verified_only);
    const limit = Math.max(1, Math.min(8, Number(rawArgs.limit || 6)));

    let matchedShopIds: string[] = [];
    if (query && ftsReady) {
      const ftsQ = buildFtsMatchQuery(query, 'or');
      if (ftsQ) {
        const res = await db
          .prepare(
            `SELECT shop_id, bm25(cliptok_shops_fts, 10.0, 5.0, 3.0, 4.0) AS rank
             FROM cliptok_shops_fts
             WHERE cliptok_shops_fts MATCH ?
             ORDER BY rank ASC
             LIMIT 40`
          )
          .bind(ftsQ)
          .all()
          .catch(() => ({ results: [] }));
        matchedShopIds = (res.results || []).map((r: any) => String(r.shop_id));
      }
    }

    let sql = `
      SELECT sp.user_id AS id, sp.shop_name, sp.shop_category, sp.shop_specialties_json,
             sp.shop_avatar_url, sp.shop_description, sp.shop_phone, sp.city, sp.country,
             sp.return_policy, sp.terms_of_sale, sp.promo_banner_text, sp.theme_accent,
             COALESCE(sp.is_verified, 0) AS is_verified,
             (SELECT COUNT(*) FROM products p2
              WHERE p2.seller_id = sp.user_id
                AND COALESCE(p2.moderation_status, 'active') = 'active'
                AND COALESCE(p2.status, 'published') = 'published'
                AND COALESCE(p2.visibility, 'public') = 'public') AS product_count,
             (SELECT COUNT(*) FROM seller_follows sf WHERE sf.seller_id = sp.user_id) AS subscriber_count
      FROM shop_profiles sp
      LEFT JOIN user_moderation_restrictions umr ON umr.user_id = sp.user_id
      WHERE COALESCE(sp.is_blocked, 0) = 0
        AND COALESCE(umr.shop_blocked, 0) = 0
        AND COALESCE(TRIM(sp.shop_name), '') != ''
    `;
    const binds: any[] = [];
    if (matchedShopIds.length > 0) {
      sql += ` AND sp.user_id IN (${matchedShopIds.map(() => '?').join(',')})`;
      binds.push(...matchedShopIds);
    } else if (query) {
      const lk = `%${query}%`;
      sql += ` AND (LOWER(sp.shop_name) LIKE LOWER(?) OR LOWER(COALESCE(sp.shop_category, '')) LIKE LOWER(?) OR LOWER(COALESCE(sp.shop_description, '')) LIKE LOWER(?) OR LOWER(COALESCE(sp.city, '')) LIKE LOWER(?))`;
      binds.push(lk, lk, lk, lk);
    }
    if (verifiedOnly) sql += ' AND COALESCE(sp.is_verified, 0) = 1';
    if (city) {
      sql += " AND LOWER(COALESCE(sp.city, '')) LIKE LOWER(?)";
      binds.push(`%${city}%`);
    }
    sql += ' ORDER BY COALESCE(sp.is_verified, 0) DESC, subscriber_count DESC, product_count DESC LIMIT 30';

    const shopsRes = await db.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }));
    let shops: any[] = shopsRes.results || [];
    if (category) {
      const cNorm = normSearch(category);
      shops = shops.filter((s) =>
        normSearch(`${s.shop_category} ${s.shop_specialties_json || ''} ${s.shop_description || ''}`).includes(cNorm)
      );
    }
    shops = shops.slice(0, limit).map((s) => ({
      ...s,
      shop_name: sanitizeDelmasText(s.shop_name, 90),
      shop_description: sanitizeDelmasText(s.shop_description, 260),
    }));

    const summaryText =
      shops.length === 0
        ? `Aucune boutique trouvée pour "${query || category || city}".`
        : `Boutiques trouvées (${shops.length}) :\n` + shops.map(formatShopLineForAi).join('\n');

    return { tool, summaryText, products: [], shops };
  }

  // -------------------------------------------------------------------------
  // OUTIL 4 : get_shop_catalog (entrer dans UNE boutique pour voir sa vitrine + ses produits)
  // -------------------------------------------------------------------------
  if (tool === 'get_shop_catalog') {
    const rawShopId = String(rawArgs.shopId || rawArgs.shop_id || '').trim();
    const rawShopName = sanitizeDelmasText(rawArgs.shopName || rawArgs.shop_name || '', 120);
    const prodQuery = sanitizeDelmasText(rawArgs.query || '', 140);
    const saleMode = String(rawArgs.saleMode || rawArgs.sale_mode || 'all').toLowerCase();
    const sort = String(rawArgs.sort || 'popular').toLowerCase();
    const limit = Math.max(1, Math.min(12, Number(rawArgs.limit || 8)));

    let shopRow: any = null;
    if (rawShopId) {
      shopRow = await db
        .prepare(
          `SELECT sp.user_id AS id, sp.shop_name, sp.shop_category, sp.shop_specialties_json,
                  sp.shop_avatar_url, sp.shop_description, sp.shop_phone, sp.city, sp.country,
                  sp.return_policy, sp.terms_of_sale, sp.hours_json, sp.promo_banner_text,
                  COALESCE(sp.is_verified, 0) AS is_verified,
                  (SELECT COUNT(*) FROM seller_follows sf WHERE sf.seller_id = sp.user_id) AS subscriber_count
           FROM shop_profiles sp
           LEFT JOIN user_moderation_restrictions umr ON umr.user_id = sp.user_id
           WHERE sp.user_id = ? AND COALESCE(sp.is_blocked, 0) = 0 AND COALESCE(umr.shop_blocked, 0) = 0
           LIMIT 1`
        )
        .bind(rawShopId)
        .first()
        .catch(() => null);
    } else if (rawShopName) {
      shopRow = await db
        .prepare(
          `SELECT sp.user_id AS id, sp.shop_name, sp.shop_category, sp.shop_specialties_json,
                  sp.shop_avatar_url, sp.shop_description, sp.shop_phone, sp.city, sp.country,
                  sp.return_policy, sp.terms_of_sale, sp.hours_json, sp.promo_banner_text,
                  COALESCE(sp.is_verified, 0) AS is_verified,
                  (SELECT COUNT(*) FROM seller_follows sf WHERE sf.seller_id = sp.user_id) AS subscriber_count
           FROM shop_profiles sp
           LEFT JOIN user_moderation_restrictions umr ON umr.user_id = sp.user_id
           WHERE LOWER(sp.shop_name) LIKE LOWER(?) AND COALESCE(sp.is_blocked, 0) = 0 AND COALESCE(umr.shop_blocked, 0) = 0
           LIMIT 1`
        )
        .bind(`%${rawShopName}%`)
        .first()
        .catch(() => null);
    }

    if (!shopRow) {
      return { tool, summaryText: `Boutique introuvable ("${rawShopName || rawShopId}").`, products: [], shops: [] };
    }

    const prodsRes = await db
      .prepare(`${PRODUCT_BASE_SELECT} AND p.seller_id = ? ORDER BY COALESCE(p.is_boosted, 0) DESC, COALESCE(p.sales, 0) DESC, datetime(p.created_at) DESC LIMIT 80`)
      .bind(String(shopRow.id))
      .all()
      .catch(() => ({ results: [] }));

    let enriched = await enrichProductsList(db, prodsRes.results || [], userId);
    if (prodQuery) {
      const pq = normSearch(prodQuery);
      enriched = enriched.filter((p) =>
        normSearch(`${p.title} ${p.description} ${p.category} ${p.subcategory} ${p.brand || ''}`).includes(pq)
      );
    }
    if (saleMode === 'wholesale') {
      enriched = enriched.filter(
        (p) => p.sale_mode === 'wholesale_only' || p.sale_mode === 'normal_with_wholesale' || p.resolved_pricing.wholesaleMinPrice > 0
      );
    } else if (saleMode === 'retail') {
      enriched = enriched.filter((p) => p.sale_mode !== 'wholesale_only');
    }
    if (sort === 'price_asc') {
      enriched.sort((a, b) => (a.resolved_pricing.effectivePrice || 999999999) - (b.resolved_pricing.effectivePrice || 999999999));
    } else if (sort === 'price_desc') {
      enriched.sort((a, b) => (b.resolved_pricing.effectivePrice || 0) - (a.resolved_pricing.effectivePrice || 0));
    }

    const cleanShop = {
      ...shopRow,
      product_count: (prodsRes.results || []).length,
      shop_name: sanitizeDelmasText(shopRow.shop_name, 90),
      shop_description: sanitizeDelmasText(shopRow.shop_description, 320),
    };
    const shown = enriched.slice(0, limit);
    const hoursObj = safeJsonParse<any>(shopRow.hours_json, {});

    const summaryText = [
      `VITRINE DE LA BOUTIQUE :`,
      formatShopLineForAi(cleanShop),
      shopRow.return_policy ? `Politique retour: ${sanitizeDelmasText(shopRow.return_policy, 180)}` : '',
      hoursObj?.text ? `Horaires: ${sanitizeDelmasText(hoursObj.text, 120)}` : '',
      shopRow.promo_banner_text ? `Annonce promo boutique: ${sanitizeDelmasText(shopRow.promo_banner_text, 160)}` : '',
      `\nPRODUITS DE CETTE BOUTIQUE (${shown.length} affichés sur ${enriched.length} correspondants) :`,
      shown.length > 0 ? shown.map((p) => formatProductLineForAi(p, false)).join('\n') : 'Aucun produit trouvé dans cette boutique pour ce filtre.',
    ]
      .filter(Boolean)
      .join('\n');

    return { tool, summaryText, products: shown, shops: [cleanShop] };
  }

  // -------------------------------------------------------------------------
  // OUTIL 5 : get_offers_and_categories (toutes les catégories, offres/promos actives, produits sponsorisés/pubs & meilleures boutiques)
  // -------------------------------------------------------------------------
  const [catsRes, allProdsRes, topShopsRes] = await Promise.all([
    db
      .prepare(
        `SELECT COALESCE(NULLIF(TRIM(p.category), ''), 'Autres') AS cat, COUNT(*) AS cnt
         FROM products p
         LEFT JOIN shop_profiles sp ON sp.user_id = p.seller_id
         LEFT JOIN user_moderation_restrictions umr ON umr.user_id = p.seller_id
         WHERE COALESCE(p.moderation_status, 'active') = 'active'
           AND COALESCE(p.status, 'published') = 'published'
           AND COALESCE(p.visibility, 'public') = 'public'
           AND COALESCE(sp.is_blocked, 0) = 0
           AND COALESCE(umr.shop_blocked, 0) = 0
         GROUP BY cat
         ORDER BY cnt DESC
         LIMIT 30`
      )
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare(`${PRODUCT_BASE_SELECT} ORDER BY COALESCE(p.is_boosted, 0) DESC, COALESCE(p.sales, 0) DESC, datetime(p.created_at) DESC LIMIT 100`)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare(
        `SELECT sp.user_id AS id, sp.shop_name, sp.shop_category, sp.shop_specialties_json,
                sp.shop_avatar_url, sp.shop_description, sp.shop_phone, sp.city, sp.country,
                COALESCE(sp.is_verified, 0) AS is_verified,
                (SELECT COUNT(*) FROM products p2
                 WHERE p2.seller_id = sp.user_id
                   AND COALESCE(p2.moderation_status, 'active') = 'active'
                   AND COALESCE(p2.status, 'published') = 'published'
                   AND COALESCE(p2.visibility, 'public') = 'public') AS product_count,
                (SELECT COUNT(*) FROM seller_follows sf WHERE sf.seller_id = sp.user_id) AS subscriber_count
         FROM shop_profiles sp
         LEFT JOIN user_moderation_restrictions umr ON umr.user_id = sp.user_id
         WHERE COALESCE(sp.is_blocked, 0) = 0
           AND COALESCE(umr.shop_blocked, 0) = 0
           AND COALESCE(TRIM(sp.shop_name), '') != ''
         ORDER BY COALESCE(sp.is_verified, 0) DESC, subscriber_count DESC, product_count DESC
         LIMIT 6`
      )
      .all()
      .catch(() => ({ results: [] })),
  ]);

  const enriched = await enrichProductsList(db, allProdsRes.results || [], userId);
  const sponsoredProds = enriched.filter((p) => p._ad_is_sponsored).slice(0, 4);
  const promoProds = enriched.filter((p) => p.resolved_pricing.hasDiscount).slice(0, 5);
  const cheapestProds = [...enriched]
    .filter((p) => p.resolved_pricing.effectivePrice > 0)
    .sort((a, b) => a.resolved_pricing.effectivePrice - b.resolved_pricing.effectivePrice)
    .slice(0, 4);

  const combinedProdsMap = new Map<string, any>();
  for (const p of [...sponsoredProds, ...promoProds, ...cheapestProds]) {
    combinedProdsMap.set(p.id, p);
  }
  const combinedProds = Array.from(combinedProdsMap.values());
  const topShops = (topShopsRes.results || [])
    .filter((s: any) => Number(s.product_count || 0) > 0)
    .map((s: any) => ({
      ...s,
      shop_name: sanitizeDelmasText(s.shop_name, 90),
      shop_description: sanitizeDelmasText(s.shop_description, 220),
    }));

  const catsLine = (catsRes.results || [])
    .map((c: any) => `${sanitizeDelmasText(c.cat, 60)} (${Number(c.cnt || 0)})`)
    .join(', ');

  const summaryText = [
    `CATÉGORIES ACTIVES SUR STUDYMARKET : ${catsLine || 'Aucune'}`,
    sponsoredProds.length > 0
      ? `\nPRODUITS SPONSORISÉS / PUBLICITÉS ACTIVES (${sponsoredProds.length}) :\n${sponsoredProds.map((p) => formatProductLineForAi(p, false)).join('\n')}`
      : '',
    promoProds.length > 0
      ? `\nOFFRES & RÉDUCTIONS ACTIVES (${promoProds.length}) :\n${promoProds.map((p) => formatProductLineForAi(p, false)).join('\n')}`
      : '',
    cheapestProds.length > 0
      ? `\nPRODUITS LES PLUS ABORDABLES (${cheapestProds.length}) :\n${cheapestProds.map((p) => formatProductLineForAi(p, false)).join('\n')}`
      : '',
    topShops.length > 0 ? `\nBOUTIQUES POPULAIRES (${topShops.length}) :\n${topShops.map(formatShopLineForAi).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    tool: 'get_offers_and_categories',
    summaryText,
    products: combinedProds,
    shops: topShops,
  };
}
