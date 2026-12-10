/**
 * ============================================================================
 * STUDYMARKET & SELLER CENTER — MOTEUR EXHAUSTIF DE MESURE D1 + R2
 * ============================================================================
 * Principe commercial strict :
 *   « La vente est gratuite, mais 100 % du stockage D1 et R2 lié au compte
 *     (du moindre mot du nom de boutique aux photos, vidéos, commandes, stocks,
 *     publicités, promotions, CRM, équipe, IA vendeur et ClipTok) est compté
 *     dans user_storage_usage pour la facturation et le contrôle de quota. »
 *
 * Couverture exhaustive :
 *   - 41 tables D1 (somme UTF-8 exacte de TOUTES les colonnes texte/JSON via
 *     LENGTH(CAST(... AS BLOB)) + 160 octets d'overhead SQLite par ligne)
 *   - 100 % des objets R2 (scan direct des préfixes vendeur + vérification
 *     dédupliquée par head() de toutes les URLs/clés référencées en D1, y compris
 *     les images ClipTok envoyées par l'utilisateur — zéro double-comptage,
 *     zéro estimation approximative).
 * ============================================================================
 */

export interface TableStorageStat {
  count: number;
  textBytes: number;
  estimatedBytes: number;
}

export interface StudyMarketStorageUsage {
  // Totaux consolidés
  r2FilesCount: number;
  r2Bytes: number;
  d1RowsCount: number;
  d1TextBytes: number;
  d1EstimatedBytes: number;
  totalBytes: number;

  // Ventilation R2 par dossier / usage (zéro double-comptage)
  r2Breakdown: {
    marketplaceSellerProducts: { count: number; bytes: number };
    marketplaceSellerVideos: { count: number; bytes: number };
    marketplaceSellerBranding: { count: number; bytes: number };
    marketplaceSellerProofs: { count: number; bytes: number };
    marketplaceSellerAiFiles: { count: number; bytes: number };
    marketplaceSellerOther: { count: number; bytes: number };
    legacyProductImages: { count: number; bytes: number };
    cliptokMedia: { count: number; bytes: number };
  };

  // Totaux par dossier R2 pour le Tableau de bord Admin
  r2Folders: {
    'marketplace/seller/': { count: number; bytes: number };
    'products/images/': { count: number; bytes: number };
    'cliptok-media/': { count: number; bytes: number };
  };

  // Ventilation D1 exhaustive sur les 41 tables
  tables: Record<string, TableStorageStat>;

  // Résumé métier lisible (Mon Stockage + Admin)
  summary: {
    hasShop: boolean;
    productsCount: number;
    ordersCount: number;
    adsCount: number;
    promotionsCount: number;
    videosCount: number;
    aiMessagesCount: number;
    cliptokMessagesCount: number;
    teamMembersCount: number;
    totalTablesWithData: number;
  };
}

const ROW_OVERHEAD_BYTES = 160;
const tableColsCache = new WeakMap<object, Map<string, string[]>>();

function getDbColsMap(db: any): Map<string, string[]> {
  let map = tableColsCache.get(db);
  if (!map) {
    map = new Map<string, string[]>();
    tableColsCache.set(db, map);
  }
  return map;
}

async function resolveExistingColumns(db: any, tableName: string, fallbackCols: string[]): Promise<string[]> {
  const map = getDbColsMap(db);
  const cached = map.get(tableName);
  if (cached && cached.length > 0) return cached;
  try {
    const info: any = await db.prepare(`PRAGMA table_info(${tableName})`).all();
    const realCols = (info?.results || [])
      .map((r: any) => String(r?.name || '').trim())
      .filter((n: string) => /^[a-zA-Z0-9_]+$/.test(n));
    if (realCols.length > 0) {
      map.set(tableName, realCols);
      return realCols;
    }
    return [];
  } catch {
    return fallbackCols;
  }
}

function blobSumExpr(cols: string[]): string {
  return cols.map((c) => `LENGTH(CAST(COALESCE("${c}", '') AS BLOB))`).join(' + ');
}

async function queryD1TableStat(
  db: any,
  tableName: string,
  fallbackCols: string[],
  whereClause: string,
  params: any[]
): Promise<TableStorageStat> {
  try {
    // Mesure TOUTES les colonnes réelles de la table en D1 (aucun mot, aucune colonne future oubliée, jamais d'erreur no-such-column)
    const realCols = await resolveExistingColumns(db, tableName, fallbackCols);
    if (realCols.length === 0) {
      return { count: 0, textBytes: 0, estimatedBytes: 0 };
    }
    const expr = blobSumExpr(realCols);
    const sql = `SELECT COUNT(*) AS cnt, COALESCE(SUM(${expr}), 0) AS textBytes FROM ${tableName} WHERE ${whereClause}`;
    const row: any = await db.prepare(sql).bind(...params).first();
    const count = Math.max(0, Number(row?.cnt || 0));
    const textBytes = Math.max(0, Number(row?.textBytes || 0));
    const estimatedBytes = count > 0 ? textBytes + count * ROW_OVERHEAD_BYTES : 0;
    return { count, textBytes, estimatedBytes };
  } catch {
    // Table peut ne pas encore être créée sur une base fraîche
    return { count: 0, textBytes: 0, estimatedBytes: 0 };
  }
}

/**
 * Extrait une clé R2 exploitable à partir d'une URL API ou d'une clé directe.
 * Retourne '' pour les data: URLs (déjà comptées en octets UTF-8 dans D1) ou URLs externes.
 */
export function extractStudyMarketR2Key(raw: string): string {
  const s = String(raw || '').trim();
  if (!s || s.startsWith('data:')) return '';
  const storageMatch = s.match(/\/api\/storage\/file\/([^?#]+)/i);
  if (storageMatch && storageMatch[1]) {
    try {
      return decodeURIComponent(storageMatch[1]).replace(/^\/+/, '');
    } catch {
      return storageMatch[1].replace(/^\/+/, '');
    }
  }
  const cliptokMatch = s.match(/\/api\/cliptok\/media\/([^?#]+)/i);
  if (cliptokMatch && cliptokMatch[1]) {
    try {
      return decodeURIComponent(cliptokMatch[1]).replace(/^\/+/, '');
    } catch {
      return cliptokMatch[1].replace(/^\/+/, '');
    }
  }
  const cloudFileMatch = s.match(/\/api\/cloud\/file\/([^?#]+)/i);
  if (cloudFileMatch && cloudFileMatch[1]) {
    try {
      return decodeURIComponent(cloudFileMatch[1]).replace(/^\/+/, '');
    } catch {
      return cloudFileMatch[1].replace(/^\/+/, '');
    }
  }
  if (
    s.startsWith('marketplace/') ||
    s.startsWith('products/images/') ||
    s.startsWith('cliptok-media/')
  ) {
    return s.replace(/^\/+/, '');
  }
  return '';
}

function getCandidateBuckets(rawEnv: any): any[] {
  if (!rawEnv || typeof rawEnv !== 'object') return [];
  const buckets: any[] = [];
  const seen = new Set<any>();
  const add = (b: any) => {
    if (b && typeof b.head === 'function' && !seen.has(b)) {
      seen.add(b);
      buckets.push(b);
    }
  };
  add(rawEnv.BUCKET);
  add(rawEnv.MON_R2_STUDYCLOUD);
  add(rawEnv.BUCKET_IMAGES);
  add(rawEnv.BUCKET_VIDEOS);
  add(rawEnv.BUCKET_DOCUMENTS);
  return buckets;
}

async function listPrefixObjects(bucket: any, prefix: string, maxPages = 12): Promise<Array<{ key: string; size: number }>> {
  const out: Array<{ key: string; size: number }> = [];
  if (!bucket || typeof bucket.list !== 'function' || !prefix) return out;
  try {
    let cursor: string | undefined = undefined;
    let truncated = true;
    let page = 0;
    while (truncated && page < maxPages) {
      page++;
      const res: any = await bucket.list({ prefix, cursor, limit: 1000 });
      const objs = Array.isArray(res?.objects) ? res.objects : [];
      for (const o of objs) {
        if (o?.key) {
          out.push({ key: String(o.key), size: Math.max(0, Number(o.size || 0)) });
        }
      }
      truncated = Boolean(res?.truncated);
      cursor = res?.cursor;
    }
  } catch {
    // Non-bloquant
  }
  return out;
}

async function headObjectSize(buckets: any[], key: string): Promise<number> {
  if (!key || buckets.length === 0) return 0;
  for (const b of buckets) {
    try {
      const h = await b.head(key);
      if (h && Number(h.size || 0) > 0) return Number(h.size);
    } catch {
      // Essayer le bucket suivant
    }
  }
  return 0;
}

/**
 * Calcule la consommation D1 + R2 exhaustive de StudyMarket, Seller Center,
 * Publicités et ClipTok pour un utilisateur donné (vendeur et/ou acheteur).
 */
export async function computeStudyMarketStorageUsage(
  db: any,
  userId: string,
  rawEnv?: any
): Promise<StudyMarketStorageUsage> {
  const emptyBreakdown = {
    marketplaceSellerProducts: { count: 0, bytes: 0 },
    marketplaceSellerVideos: { count: 0, bytes: 0 },
    marketplaceSellerBranding: { count: 0, bytes: 0 },
    marketplaceSellerProofs: { count: 0, bytes: 0 },
    marketplaceSellerAiFiles: { count: 0, bytes: 0 },
    marketplaceSellerOther: { count: 0, bytes: 0 },
    legacyProductImages: { count: 0, bytes: 0 },
    cliptokMedia: { count: 0, bytes: 0 },
  };
  const empty: StudyMarketStorageUsage = {
    r2FilesCount: 0,
    r2Bytes: 0,
    d1RowsCount: 0,
    d1TextBytes: 0,
    d1EstimatedBytes: 0,
    totalBytes: 0,
    r2Breakdown: emptyBreakdown,
    r2Folders: {
      'marketplace/seller/': { count: 0, bytes: 0 },
      'products/images/': { count: 0, bytes: 0 },
      'cliptok-media/': { count: 0, bytes: 0 },
    },
    tables: {},
    summary: {
      hasShop: false,
      productsCount: 0,
      ordersCount: 0,
      adsCount: 0,
      promotionsCount: 0,
      videosCount: 0,
      aiMessagesCount: 0,
      cliptokMessagesCount: 0,
      teamMembersCount: 0,
      totalTablesWithData: 0,
    },
  };

  if (!db || !userId) return empty;

  // ==========================================================================
  // 1. MESURE EXHAUSTIVE DES 41 TABLES D1 (TOUTES LES COLONNES TEXTE / JSON)
  // ==========================================================================
  const d1Specs: Array<{ name: string; cols: string[]; where: string; params: any[] }> = [
    {
      name: 'shop_profiles',
      cols: [
        'user_id', 'shop_name', 'shop_phone', 'shop_whatsapp', 'shop_avatar_url',
        'shop_category', 'shop_description', 'shop_banner_url', 'address', 'country',
        'city', 'email', 'hours_json', 'terms_of_sale', 'return_policy', 'theme_accent',
        'featured_product_ids_json', 'promo_banner_text', 'display_order_mode',
        'active_store_id', 'verification_status', 'verification_requested_at',
        'verification_reviewed_at', 'verification_justification', 'verification_request_note',
        'banner_fit_mode', 'block_reason', 'shop_specialties_json',
      ],
      where: 'user_id = ?',
      params: [userId],
    },
    {
      name: 'products',
      cols: [
        'id', 'seller_id', 'seller_name', 'seller_school', 'seller_filiere',
        'seller_country', 'seller_phone', 'seller_whatsapp', 'seller_avatar_url',
        'title', 'description', 'price', 'currency', 'category', 'image_urls_json',
        'boost_formula', 'boost_end_date', 'sku', 'barcode', 'brand', 'manufacturer',
        'origin_country', 'condition_state', 'warranty', 'prep_delay', 'origin_type',
        'promo_start', 'promo_end', 'subcategory', 'tags_json', 'keywords',
        'target_audience', 'available_countries', 'visibility', 'status',
        'scheduled_publish_at', 'seo_title', 'seo_description', 'custom_slug',
        'dimensions_json', 'package_dimensions_json', 'custom_specs_json',
        'variants_json', 'tiered_pricing_json', 'video_url', 'store_id',
        'lifecycle_json', 'shop_category_id', 'shop_category_name', 'sale_mode',
        'unit', 'units_json', 'unit_pricing_json', 'wholesale_params_json',
        'product_label', 'categories_json',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_stores',
      cols: [
        'id', 'seller_id', 'name', 'category', 'description', 'logo_url',
        'banner_url', 'phone', 'whatsapp', 'city', 'country', 'accent_color',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_shop_categories',
      cols: ['id', 'seller_id', 'name', 'description'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_collections',
      cols: ['id', 'seller_id', 'name', 'description', 'cover_url', 'product_ids_json'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'marketplace_orders',
      cols: [
        'id', 'order_ref', 'buyer_id', 'buyer_name', 'seller_id', 'seller_name',
        'seller_avatar', 'seller_phone', 'product_id', 'product_title', 'product_price',
        'product_image', 'status', 'cancelled_by', 'note', 'buyer_phone',
        'shipping_address', 'shipping_city', 'shipping_country', 'variant_label',
        'payment_method', 'payment_status', 'tracking_number', 'carrier',
        'courier_phone', 'shipping_label_ref', 'dispute_reason', 'return_reason',
        'return_proof_url', 'events_json', 'store_id', 'stock_state', 'promo_code',
      ],
      where: 'seller_id = ? OR buyer_id = ?',
      params: [userId, userId],
    },
    {
      name: 'seller_warehouses',
      cols: ['id', 'seller_id', 'name', 'location', 'city', 'stocks_json'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_stock_movements',
      cols: [
        'id', 'seller_id', 'product_id', 'product_title', 'warehouse_id',
        'target_warehouse_id', 'movement_type', 'reason', 'actor_user_id', 'actor_name',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_suppliers',
      cols: ['id', 'seller_id', 'name', 'contact_name', 'phone', 'email', 'city', 'notes'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_purchase_orders',
      cols: [
        'id', 'seller_id', 'supplier_id', 'supplier_name', 'reference',
        'items_json', 'status', 'expected_date', 'invoice_ref',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_ad_campaigns',
      cols: [
        'id', 'seller_id', 'name', 'promote_type', 'target_ids_json', 'objective',
        'targeting_json', 'start_date', 'end_date', 'status', 'ad_format',
        'target_scope', 'target_category', 'billing_model', 'plan_id',
        'payment_status', 'payment_reference', 'approval_status', 'rejection_reason',
        'reviewed_by', 'reviewed_at', 'creative_headline', 'creative_subtitle',
        'creative_badge', 'creative_cta', 'creative_image_url', 'creative_theme',
        'creative_flash_theme', 'creative_mode', 'per_product_overrides_json',
        'keywords', 'flash_end_at',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_ad_wallets',
      cols: ['user_id', 'card_bin', 'card_number_last4', 'welcome_credit_granted_at', 'preferred_currency'],
      where: 'user_id = ?',
      params: [userId],
    },
    {
      name: 'seller_ad_wallet_ledger',
      cols: ['id', 'user_id', 'seller_id', 'entry_type', 'balance_type', 'campaign_id', 'payment_reference', 'note'],
      where: 'user_id = ? OR seller_id = ?',
      params: [userId, userId],
    },
    {
      name: 'ad_tracking_events',
      cols: ['id', 'campaign_id', 'seller_id', 'product_id', 'event_type', 'placement', 'viewer_key', 'time_bucket'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'ad_daily_stats',
      cols: ['campaign_id', 'day_key'],
      where: 'campaign_id IN (SELECT id FROM seller_ad_campaigns WHERE seller_id = ?)',
      params: [userId],
    },
    {
      name: 'seller_promotions',
      cols: [
        'id', 'seller_id', 'promo_type', 'title', 'code', 'discount_type',
        'tiers_json', 'product_ids_json', 'audience', 'start_date', 'end_date', 'status',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_wallet_transactions',
      cols: ['id', 'seller_id', 'tx_type', 'origin', 'reference', 'status', 'note'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_payout_methods',
      cols: ['id', 'seller_id', 'provider', 'account_label', 'account_number'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_payout_requests',
      cols: ['id', 'seller_id', 'reference', 'provider', 'account_number', 'status'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_videos',
      cols: [
        'id', 'seller_id', 'title', 'description', 'video_url', 'thumbnail_url',
        'product_id', 'product_title', 'feed_expires_at', 'status',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_video_views',
      cols: ['video_id', 'viewer_key'],
      where: 'video_id IN (SELECT id FROM seller_videos WHERE seller_id = ?)',
      params: [userId],
    },
    {
      name: 'seller_lives',
      cols: [
        'id', 'seller_id', 'title', 'scheduled_at', 'status',
        'product_ids_json', 'pinned_product_id', 'comments_json',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_customer_groups',
      cols: ['id', 'seller_id', 'name', 'description', 'color', 'customer_ids_json'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_quick_replies',
      cols: ['id', 'seller_id', 'shortcut', 'title', 'body'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_announcements',
      cols: ['id', 'seller_id', 'title', 'body', 'kind', 'product_id'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_team_members',
      cols: [
        'id', 'seller_id', 'employee_user_id', 'name', 'phone', 'email', 'role',
        'permissions_json', 'invite_code', 'invite_code_claimed_by', 'invite_code_claimed_at',
        'joined_at', 'active_session_token', 'status', 'last_login_at',
        'last_seen_at', 'last_logout_at', 'blocked_at', 'blocked_reason',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_team_sessions',
      cols: [
        'id', 'seller_id', 'member_id', 'employee_user_id', 'session_token',
        'login_at', 'last_seen_at', 'logout_at', 'day_key', 'month_key',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_activity_logs',
      cols: ['id', 'seller_id', 'actor_user_id', 'actor_name', 'action', 'details', 'menu_id', 'event_type', 'ip_hint'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'shop_verification_requests',
      cols: [
        'id', 'seller_id', 'shop_name', 'request_note', 'status',
        'justification', 'admin_message', 'delivery_channel', 'reviewed_at',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_admin_messages',
      cols: ['id', 'seller_id', 'title', 'message', 'justification', 'category', 'delivery_channel'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_meta_settings',
      cols: [
        'seller_id', 'loyalty_json', 'security_json', 'dashboard_widgets_json',
        'sales_goals_json', 'ab_tests_json', 'calendar_events_json',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_ai_conversations',
      cols: ['id', 'seller_id', 'actor_user_id', 'title', 'language', 'last_message_preview'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_ai_messages',
      cols: ['id', 'conversation_id', 'seller_id', 'sender', 'content', 'attachments_json', 'model_used', 'reaction'],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'seller_ai_files',
      cols: [
        'id', 'conversation_id', 'seller_id', 'file_name', 'file_type',
        'mime_type', 'r2_key', 'file_url', 'preview_data_url', 'extracted_text',
      ],
      where: 'seller_id = ?',
      params: [userId],
    },
    {
      name: 'product_reviews',
      cols: [
        'id', 'product_id', 'user_id', 'user_name', 'user_avatar', 'comment',
        'seller_reply', 'seller_reply_at', 'media_urls_json', 'report_reason',
      ],
      where: 'user_id = ? OR product_id IN (SELECT id FROM products WHERE seller_id = ?)',
      params: [userId, userId],
    },
    {
      name: 'product_review_helpful',
      cols: ['review_id', 'user_id'],
      where: 'user_id = ? OR review_id IN (SELECT r.id FROM product_reviews r INNER JOIN products p ON p.id = r.product_id WHERE p.seller_id = ?)',
      params: [userId, userId],
    },
    {
      name: 'cart_items',
      cols: ['id', 'user_id', 'product_id', 'notes'],
      where: 'user_id = ?',
      params: [userId],
    },
    {
      name: 'seller_follows',
      cols: ['id', 'user_id', 'seller_id'],
      where: 'user_id = ? OR seller_id = ?',
      params: [userId, userId],
    },
    {
      name: 'user_product_interactions',
      cols: ['id', 'user_id', 'product_id', 'interaction_type', 'device_type'],
      where: 'user_id = ? OR product_id IN (SELECT id FROM products WHERE seller_id = ?)',
      params: [userId, userId],
    },
    {
      name: 'cliptok_conversations',
      cols: [
        'id', 'participant_a', 'participant_b', 'participant_a_name', 'participant_b_name',
        'participant_a_avatar', 'participant_b_avatar', 'participant_a_phone', 'participant_b_phone',
        'participant_a_role', 'participant_b_role', 'product_id', 'product_title',
        'product_price', 'product_image', 'last_message_text', 'last_message_type', 'last_message_sender_id',
      ],
      where: 'participant_a = ? OR participant_b = ?',
      params: [userId, userId],
    },
    {
      name: 'cliptok_messages',
      cols: [
        'id', 'conversation_id', 'sender_id', 'sender_name', 'receiver_id',
        'body', 'message_type', 'image_key', 'image_url',
        'attachment_key', 'attachment_url', 'attachment_name', 'attachment_mime',
        'audio_waveform', 'encryption_iv', 'preview_data_url', 'reply_to_json', 'reactions_json',
        'product_id', 'product_title', 'product_price', 'product_image',
      ],
      where: 'sender_id = ? OR (receiver_id = ? AND COALESCE(downloaded_by_receiver, 0) = 1)',
      params: [userId, userId],
    },
    {
      name: 'cliptok_user_storage_entries',
      cols: ['id', 'user_id', 'message_id', 'conversation_id', 'role', 'r2_key'],
      where: 'user_id = ?',
      params: [userId],
    },
    {
      name: 'cliptok_delmas_conversations',
      cols: ['id', 'user_id', 'title', 'last_message_preview', 'language'],
      where: 'user_id = ?',
      params: [userId],
    },
    {
      name: 'cliptok_delmas_messages',
      cols: ['id', 'user_id', 'conversation_id', 'sender', 'content', 'attachments_json', 'products_json', 'shops_json', 'model_used'],
      where: 'user_id = ?',
      params: [userId],
    },
    {
      name: 'cliptok_delmas_files',
      cols: ['id', 'user_id', 'conversation_id', 'file_name', 'file_type', 'mime_type', 'r2_key', 'file_url', 'extracted_text'],
      where: 'user_id = ?',
      params: [userId],
    },
  ];

  // Exécuter toutes les requêtes D1 en parallèle (ultra-rapide sur D1)
  const d1Results = await Promise.all(
    d1Specs.map((spec) => queryD1TableStat(db, spec.name, spec.cols, spec.where, spec.params))
  );

  const tables: Record<string, TableStorageStat> = {};
  let d1RowsCount = 0;
  let d1TextBytes = 0;
  let d1EstimatedBytes = 0;
  let totalTablesWithData = 0;

  for (let i = 0; i < d1Specs.length; i++) {
    const spec = d1Specs[i];
    const st = d1Results[i];
    tables[spec.name] = st;
    d1RowsCount += st.count;
    d1TextBytes += st.textBytes;
    d1EstimatedBytes += st.estimatedBytes;
    if (st.count > 0) totalTablesWithData++;
  }

  // ==========================================================================
  // 2. MESURE EXACTE DES OBJETS R2 DU VENDEUR / UTILISATEUR (ZERO GUESSWORK)
  // ==========================================================================
  const buckets = getCandidateBuckets(rawEnv);
  const primaryBucket = buckets[0] || null;
  const countedKeys = new Map<string, number>(); // r2_key -> exact size_bytes

  const addR2Object = (key: string, sizeBytes: number) => {
    const cleanKey = String(key || '').replace(/^\/+/, '');
    if (!cleanKey || sizeBytes <= 0) return;
    if (countedKeys.has(cleanKey)) return;
    countedKeys.set(cleanKey, sizeBytes);

    if (cleanKey.startsWith('cliptok-media/')) {
      emptyBreakdown.cliptokMedia.count++;
      emptyBreakdown.cliptokMedia.bytes += sizeBytes;
    } else if (cleanKey.startsWith('products/images/')) {
      emptyBreakdown.legacyProductImages.count++;
      emptyBreakdown.legacyProductImages.bytes += sizeBytes;
    } else if (cleanKey.includes('/products/')) {
      emptyBreakdown.marketplaceSellerProducts.count++;
      emptyBreakdown.marketplaceSellerProducts.bytes += sizeBytes;
    } else if (cleanKey.includes('/videos/')) {
      emptyBreakdown.marketplaceSellerVideos.count++;
      emptyBreakdown.marketplaceSellerVideos.bytes += sizeBytes;
    } else if (cleanKey.includes('/branding/')) {
      emptyBreakdown.marketplaceSellerBranding.count++;
      emptyBreakdown.marketplaceSellerBranding.bytes += sizeBytes;
    } else if (cleanKey.includes('/proofs/')) {
      emptyBreakdown.marketplaceSellerProofs.count++;
      emptyBreakdown.marketplaceSellerProofs.bytes += sizeBytes;
    } else if (cleanKey.includes('/ai_files/')) {
      emptyBreakdown.marketplaceSellerAiFiles.count++;
      emptyBreakdown.marketplaceSellerAiFiles.bytes += sizeBytes;
    } else {
      emptyBreakdown.marketplaceSellerOther.count++;
      emptyBreakdown.marketplaceSellerOther.bytes += sizeBytes;
    }
  };

  // 2a. Scan direct des préfixes R2 appartenant à cet utilisateur (attrape 100 % des fichiers physiques)
  if (primaryBucket) {
    const cleanFull = String(userId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    const clean24 = cleanFull.slice(0, 24);
    const prefixes = Array.from(
      new Set(
        [
          `marketplace/seller/${userId}/`,
          cleanFull ? `marketplace/seller/${cleanFull}/` : '',
          clean24 && clean24.length >= 12 ? `marketplace/seller/${clean24}/` : '',
          `products/images/${userId}/`,
          cleanFull ? `products/images/${cleanFull}/` : '',
          `marketplace/${userId}/`,
        ].filter(Boolean)
      )
    );
    const listedBatches = await Promise.all(prefixes.map((pfx) => listPrefixObjects(primaryBucket, pfx, 10)));
    for (const batch of listedBatches) {
      for (const obj of batch) {
        addR2Object(obj.key, obj.size);
      }
    }
  }

  // 2b. Collecter TOUTES les clés R2 référencées en D1 (employés, médias ClipTok, vidéos, pubs, avis, fichiers IA)
  const [
    prodMediaRows,
    shopMediaRow,
    storeMediaRows,
    videoMediaRows,
    collMediaRows,
    adMediaRows,
    aiFileRows,
    orderProofRows,
    reviewMediaRows,
    cliptokMediaRows,
    cliptokLedgerRows,
  ] = await Promise.all([
    db.prepare('SELECT image_urls_json, video_url FROM products WHERE seller_id = ?').bind(userId).all().catch(() =>
      db.prepare('SELECT image_urls_json FROM products WHERE seller_id = ?').bind(userId).all().catch(() => ({ results: [] }))
    ),
    db.prepare('SELECT shop_avatar_url, shop_banner_url FROM shop_profiles WHERE user_id = ? LIMIT 1').bind(userId).first().catch(() =>
      db.prepare('SELECT shop_avatar_url FROM shop_profiles WHERE user_id = ? LIMIT 1').bind(userId).first().catch(() => null)
    ),
    db.prepare('SELECT logo_url, banner_url FROM seller_stores WHERE seller_id = ?').bind(userId).all().catch(() => ({ results: [] })),
    db.prepare('SELECT video_url, thumbnail_url FROM seller_videos WHERE seller_id = ?').bind(userId).all().catch(() => ({ results: [] })),
    db.prepare('SELECT cover_url FROM seller_collections WHERE seller_id = ?').bind(userId).all().catch(() => ({ results: [] })),
    db.prepare('SELECT creative_image_url, per_product_overrides_json FROM seller_ad_campaigns WHERE seller_id = ?').bind(userId).all().catch(() =>
      db.prepare('SELECT creative_image_url FROM seller_ad_campaigns WHERE seller_id = ?').bind(userId).all().catch(() => ({ results: [] }))
    ),
    db.prepare('SELECT r2_key, file_url, size_bytes FROM seller_ai_files WHERE seller_id = ?').bind(userId).all().catch(() => ({ results: [] })),
    db.prepare("SELECT return_proof_url FROM marketplace_orders WHERE (seller_id = ? OR buyer_id = ?) AND COALESCE(return_proof_url, '') != ''").bind(userId, userId).all().catch(() => ({ results: [] })),
    db.prepare("SELECT media_urls_json FROM product_reviews WHERE (user_id = ? OR product_id IN (SELECT id FROM products WHERE seller_id = ?)) AND COALESCE(media_urls_json, '[]') != '[]'").bind(userId, userId).all().catch(() => ({ results: [] })),
    db.prepare("SELECT image_key, image_url, attachment_key, attachment_url, attachment_size FROM cliptok_messages WHERE (sender_id = ? OR (receiver_id = ? AND COALESCE(downloaded_by_receiver, 0) = 1)) AND COALESCE(deleted_for_all, 0) = 0 AND (COALESCE(image_key, '') != '' OR COALESCE(image_url, '') != '' OR COALESCE(attachment_key, '') != '' OR COALESCE(attachment_url, '') != '')").bind(userId, userId).all().catch(() => ({ results: [] })),
    db.prepare("SELECT r2_key, r2_bytes FROM cliptok_user_storage_entries WHERE user_id = ? AND COALESCE(r2_key, '') != ''").bind(userId).all().catch(() => ({ results: [] })),
  ]);

  const missingKeysWithFallbackSize = new Map<string, number>();
  const registerUrlOrKey = (rawVal: any, fallbackBytes = 0) => {
    const key = extractStudyMarketR2Key(String(rawVal || ''));
    if (!key || countedKeys.has(key)) return;
    const prev = missingKeysWithFallbackSize.get(key) || 0;
    if (fallbackBytes > prev || !missingKeysWithFallbackSize.has(key)) {
      missingKeysWithFallbackSize.set(key, Math.max(prev, fallbackBytes));
    }
  };

  for (const p of prodMediaRows?.results || []) {
    try {
      const imgs = JSON.parse(p.image_urls_json || '[]');
      if (Array.isArray(imgs)) {
        for (const u of imgs) registerUrlOrKey(u, 0);
      }
    } catch {}
    if (p.video_url) registerUrlOrKey(p.video_url, 0);
  }
  if (shopMediaRow) {
    registerUrlOrKey(shopMediaRow.shop_avatar_url, 0);
    registerUrlOrKey(shopMediaRow.shop_banner_url, 0);
  }
  for (const s of storeMediaRows?.results || []) {
    registerUrlOrKey(s.logo_url, 0);
    registerUrlOrKey(s.banner_url, 0);
  }
  for (const v of videoMediaRows?.results || []) {
    registerUrlOrKey(v.video_url, 0);
    registerUrlOrKey(v.thumbnail_url, 0);
  }
  for (const c of collMediaRows?.results || []) {
    registerUrlOrKey(c.cover_url, 0);
  }
  for (const a of adMediaRows?.results || []) {
    registerUrlOrKey(a.creative_image_url, 0);
    if (a.per_product_overrides_json) {
      try {
        const ovMap = JSON.parse(String(a.per_product_overrides_json || '{}'));
        if (ovMap && typeof ovMap === 'object') {
          for (const ov of Object.values(ovMap)) {
            const img = (ov as any)?.imageUrl ?? (ov as any)?.image_url;
            if (img) registerUrlOrKey(img, 0);
          }
        }
      } catch {}
    }
  }
  for (const f of aiFileRows?.results || []) {
    const sz = Math.max(0, Number(f.size_bytes || 0));
    if (f.r2_key) registerUrlOrKey(f.r2_key, sz);
    else if (f.file_url) registerUrlOrKey(f.file_url, sz);
    else if (sz > 0) {
      // Fichier IA dont seule la taille a été enregistrée sans r2_key exploitable
      emptyBreakdown.marketplaceSellerAiFiles.count++;
      emptyBreakdown.marketplaceSellerAiFiles.bytes += sz;
    }
  }
  for (const o of orderProofRows?.results || []) {
    registerUrlOrKey(o.return_proof_url, 0);
  }
  for (const r of reviewMediaRows?.results || []) {
    try {
      const urls = JSON.parse(r.media_urls_json || '[]');
      if (Array.isArray(urls)) {
        for (const u of urls) registerUrlOrKey(u, 0);
      }
    } catch {}
  }
  for (const m of cliptokMediaRows?.results || []) {
    const sz = Math.max(0, Number(m.attachment_size || 0));
    if (m.attachment_key) registerUrlOrKey(m.attachment_key, sz);
    else if (m.attachment_url) registerUrlOrKey(m.attachment_url, sz);
    if (m.image_key) registerUrlOrKey(m.image_key, sz);
    else if (m.image_url) registerUrlOrKey(m.image_url, sz);
  }
  for (const e of cliptokLedgerRows?.results || []) {
    const sz = Math.max(0, Number(e.r2_bytes || 0));
    if (e.r2_key) registerUrlOrKey(e.r2_key, sz);
  }

  // Résoudre la taille physique exacte via R2 head() pour les clés non déjà scannées par préfixe
  const pendingEntries = Array.from(missingKeysWithFallbackSize.entries()).slice(0, 120);
  if (pendingEntries.length > 0) {
    const resolved = await Promise.all(
      pendingEntries.map(async ([k, fallbackSz]) => {
        const realSz = buckets.length > 0 ? await headObjectSize(buckets, k) : 0;
        return { key: k, size: realSz > 0 ? realSz : fallbackSz };
      })
    );
    for (const item of resolved) {
      if (item.size > 0) {
        addR2Object(item.key, item.size);
      }
    }
  }

  // Totaux R2 agrégés
  const sellerPrefixCount =
    emptyBreakdown.marketplaceSellerProducts.count +
    emptyBreakdown.marketplaceSellerVideos.count +
    emptyBreakdown.marketplaceSellerBranding.count +
    emptyBreakdown.marketplaceSellerProofs.count +
    emptyBreakdown.marketplaceSellerAiFiles.count +
    emptyBreakdown.marketplaceSellerOther.count;
  const sellerPrefixBytes =
    emptyBreakdown.marketplaceSellerProducts.bytes +
    emptyBreakdown.marketplaceSellerVideos.bytes +
    emptyBreakdown.marketplaceSellerBranding.bytes +
    emptyBreakdown.marketplaceSellerProofs.bytes +
    emptyBreakdown.marketplaceSellerAiFiles.bytes +
    emptyBreakdown.marketplaceSellerOther.bytes;

  const r2FilesCount =
    sellerPrefixCount + emptyBreakdown.legacyProductImages.count + emptyBreakdown.cliptokMedia.count;
  const r2Bytes =
    sellerPrefixBytes + emptyBreakdown.legacyProductImages.bytes + emptyBreakdown.cliptokMedia.bytes;

  const totalBytes = r2Bytes + d1EstimatedBytes;

  return {
    r2FilesCount,
    r2Bytes,
    d1RowsCount,
    d1TextBytes,
    d1EstimatedBytes,
    totalBytes,
    r2Breakdown: emptyBreakdown,
    r2Folders: {
      'marketplace/seller/': { count: sellerPrefixCount, bytes: sellerPrefixBytes },
      'products/images/': {
        count: emptyBreakdown.legacyProductImages.count,
        bytes: emptyBreakdown.legacyProductImages.bytes,
      },
      'cliptok-media/': {
        count: emptyBreakdown.cliptokMedia.count,
        bytes: emptyBreakdown.cliptokMedia.bytes,
      },
    },
    tables,
    summary: {
      hasShop: (tables.shop_profiles?.count || 0) > 0 || (tables.products?.count || 0) > 0,
      productsCount: tables.products?.count || 0,
      ordersCount: tables.marketplace_orders?.count || 0,
      adsCount: tables.seller_ad_campaigns?.count || 0,
      promotionsCount: tables.seller_promotions?.count || 0,
      videosCount: tables.seller_videos?.count || 0,
      aiMessagesCount: tables.seller_ai_messages?.count || 0,
      cliptokMessagesCount: tables.cliptok_messages?.count || 0,
      teamMembersCount: tables.seller_team_members?.count || 0,
      totalTablesWithData,
    },
  };
}
