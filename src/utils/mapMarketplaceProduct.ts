/**
 * Normalise une ligne produit brute issue de Cloudflare D1 (`/api/products` ou `/api/products/:id`)
 * en objet MarketplaceProductItem complet pour Accueil, Catégories, Offres, Favoris, Boutique et Fiche Produit.
 */
function safeParseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapApiRowToMarketplaceProduct(row: any): any {
  if (!row) return null;
  let imgs: string[] = [];
  if (Array.isArray(row.imageUrls) && row.imageUrls.length > 0) {
    imgs = row.imageUrls.filter(Boolean);
  } else if (Array.isArray(row.images) && row.images.length > 0) {
    imgs = row.images.filter(Boolean);
  } else {
    const parsedImgs = safeParseJson<string[]>(row.image_urls_json, []);
    imgs = Array.isArray(parsedImgs) ? parsedImgs.filter(Boolean) : [];
  }
  const sellerName = row.shop_name || row.seller_name || row.sellerName || 'Boutique';
  return {
    ...row,
    id: String(row.id),
    sellerId: row.seller_id || row.sellerId,
    seller_id: row.seller_id || row.sellerId,
    sellerName,
    seller_name: sellerName,
    sellerSchool: row.seller_school || row.sellerSchool || '',
    seller_school: row.seller_school || row.sellerSchool || '',
    sellerFiliere: row.seller_filiere || row.sellerFiliere || '',
    seller_filiere: row.seller_filiere || row.sellerFiliere || '',
    sellerCountry: row.shop_country || row.seller_country || row.sellerCountry || "Côte d'Ivoire",
    seller_country: row.shop_country || row.seller_country || row.sellerCountry || "Côte d'Ivoire",
    sellerPhone: row.seller_phone || row.sellerPhone || '',
    seller_phone: row.seller_phone || row.sellerPhone || '',
    sellerWhatsapp: row.seller_whatsapp || row.sellerWhatsapp || '',
    seller_whatsapp: row.seller_whatsapp || row.sellerWhatsapp || '',
    sellerAvatarUrl: row.shop_avatar_url || row.seller_avatar_url || row.sellerAvatarUrl || undefined,
    seller_avatar_url: row.shop_avatar_url || row.seller_avatar_url || row.sellerAvatarUrl || undefined,
    title: row.title || '',
    description: row.description || '',
    price: row.price || '0 FCFA',
    currency: row.currency || 'FCFA',
    category: row.category || '',
    subcategory: row.subcategory || '',
    categories_json: row.categories_json || '[]',
    shop_category_id: row.shop_category_id || '',
    shop_category_name: row.resolved_shop_category_name || row.shop_category_name || '',
    shop_name: sellerName,
    shop_category: row.shop_category || '',
    shop_avatar_url: row.shop_avatar_url || row.seller_avatar_url || row.sellerAvatarUrl || '',
    shop_banner_url: row.shop_banner_url || '',
    shop_description: row.shop_description || '',
    shop_city: row.shop_city || '',
    shop_country: row.shop_country || row.seller_country || "Côte d'Ivoire",
    shop_hours_json: row.shop_hours_json || '{}',
    shop_terms_of_sale: row.shop_terms_of_sale || '',
    shop_return_policy: row.shop_return_policy || '',
    shop_theme_accent: row.shop_theme_accent || '#f97316',
    shop_promo_banner_text: row.shop_promo_banner_text || '',
    shop_display_order_mode: row.shop_display_order_mode || 'newest',
    shop_banner_fit_mode: row.shop_banner_fit_mode === 'reduced' ? 'reduced' : 'full',
    shop_banner_pos_y: Number(row.shop_banner_pos_y ?? 50),
    shop_is_verified: Number(row.shop_is_verified || 0),
    imageUrl: imgs[0] || row.imageUrl || undefined,
    imageUrls: imgs,
    images: imgs,
    image_urls_json: row.image_urls_json || JSON.stringify(imgs),
    date: row.created_at ? new Date(row.created_at).toLocaleDateString('fr-FR') : row.date || '01/09/2026',
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    views: Number(row.views || 0),
    sales: Number(row.sales || 0),
    avg_rating: Number(row.avg_rating || 0),
    reviews_count: Number(row.reviews_count || 0),
    sku: row.sku || '',
    brand: row.brand || '',
    origin_country: row.origin_country || '',
    condition_state: row.condition_state || 'neuf',
    warranty: row.warranty || '',
    prep_delay: row.prep_delay || '',
    origin_type: row.origin_type || 'local',
    promo_price: Number(row.promo_price || 0),
    compare_at_price: Number(row.compare_at_price || 0),
    original_price: Number(row.original_price || 0),
    was_published: Number(row.was_published ?? 1),
    wholesale_price: Number(row.wholesale_price || 0),
    min_order_qty: Number(row.min_order_qty || 1),
    stock_qty: row.stock_qty !== undefined && row.stock_qty !== null ? Number(row.stock_qty) : 10,
    low_stock_threshold: Number(row.low_stock_threshold ?? 5),
    video_url: row.video_url || '',
    favorites_count: Number(row.favorites_count || 0),
    variants: Array.isArray(row.variants) ? row.variants : safeParseJson<any[]>(row.variants_json, []),
    tiered_pricing: Array.isArray(row.tiered_pricing)
      ? row.tiered_pricing
      : safeParseJson<any[]>(row.tiered_pricing_json, []),
    dimensions:
      row.dimensions && typeof row.dimensions === 'object'
        ? row.dimensions
        : safeParseJson<Record<string, any>>(row.dimensions_json, {}),
    custom_specs: Array.isArray(row.custom_specs)
      ? row.custom_specs
      : safeParseJson<any[]>(row.custom_specs_json, []),
    sale_mode: row.sale_mode || 'normal_only',
    unit: row.unit || 'Pièce',
    units: Array.isArray(row.units) ? row.units : safeParseJson<any[]>(row.units_json, []),
    unit_pricing: Array.isArray(row.unit_pricing)
      ? row.unit_pricing
      : safeParseJson<any[]>(row.unit_pricing_json, []),
    wholesale_params: Array.isArray(row.wholesale_params)
      ? row.wholesale_params
      : safeParseJson<any[]>(row.wholesale_params_json, []),
    product_label: row.product_label || '',
    diff_prices: Boolean(Number(row.diff_prices || 0)),
    isBoosted: Boolean(row.is_boosted || row.isBoosted),
    is_boosted: Boolean(row.is_boosted || row.isBoosted),
    boostStatus: row.is_boosted || row.isBoosted ? 'active' : undefined,
    boostFormula: row.boost_formula || undefined,
    boostViewsTarget: row.boost_views_target || undefined,
    boostViewsCurrent: Number(row.views || 0),
    boostEndDate: row.boost_end_date || undefined,
    _relevance_score: row._relevance_score,
    _quality_score: row._quality_score,
    _shop_quality_score: row._shop_quality_score,
    _ad_is_sponsored: Boolean(row._ad_is_sponsored),
    _ad_campaign_id: row._ad_campaign_id || undefined,
    _ad_badge: row._ad_badge || undefined,
    _ad_format: row._ad_format || undefined,
    _ad_priority_rank: row._ad_priority_rank !== undefined ? Number(row._ad_priority_rank) : undefined,
  };
}
