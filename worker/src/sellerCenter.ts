/**
 * ============================================================================
 * DKD SELLER CENTER — BACKEND API & CLOUDFLARE D1 SCHEMA
 * ============================================================================
 * Module indépendant connecté aux vraies tables marketplace D1 :
 *   - shop_profiles, products, marketplace_orders, product_reviews,
 *     seller_follows, user_product_interactions, cart_items, cliptok_*
 * Isolation stricte par vendeur : un vendeur ne peut JAMAIS consulter ou
 * modifier les données privées d'un autre vendeur.
 * ============================================================================
 */

export interface SellerCenterContext {
  db: any;
  bucket: any;
  rawEnv: Record<string, any>;
  origin: string;
  getAuthUser: (request: Request, env: any) => Promise<any>;
  extractUserId: (request: Request, env: any, body?: any) => Promise<string | null>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
}

let _sellerSchemaEnsured = false;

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

function parseJsonSafe<T>(raw: any, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parsePriceNumber(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const cleaned = String(val || '0').replace(/[^0-9.,-]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function computeProductQualityScore(p: any): { score: number; tips: string[] } {
  let score = 0;
  const tips: string[] = [];
  const imgs = parseJsonSafe<string[]>(p.image_urls_json, []);
  if (imgs.length >= 3) score += 20;
  else if (imgs.length >= 1) {
    score += 10;
    tips.push('Ajoutez au moins 3 photos HD pour augmenter la conversion (+24%).');
  } else {
    tips.push('Ajoutez des photos nettes du produit.');
  }

  const titleLen = String(p.title || '').trim().length;
  if (titleLen >= 15) score += 12;
  else tips.push('Rédigez un titre plus descriptif (au moins 15 caractères).');

  const descLen = String(p.description || '').trim().length;
  if (descLen >= 120) score += 16;
  else if (descLen >= 40) {
    score += 8;
    tips.push('Enrichissez la description (bénéfices, matériaux, utilisation — min. 120 caractères).');
  } else {
    tips.push('Ajoutez une description détaillée du produit.');
  }

  if (parsePriceNumber(p.price) > 0) score += 10;
  else tips.push('Renseignez un prix de vente valide.');

  const dims = parseJsonSafe<Record<string, any>>(p.dimensions_json, {});
  const specs = parseJsonSafe<any[]>(p.custom_specs_json, []);
  if (Object.keys(dims).length > 0 || specs.length > 0) score += 12;
  else tips.push('Ajoutez les dimensions ou caractéristiques techniques adaptées à la catégorie.');

  const pkgDims = parseJsonSafe<Record<string, any>>(p.package_dimensions_json, {});
  if (Object.keys(pkgDims).length > 0) score += 6;
  else tips.push('Renseignez les dimensions du colis pour le calcul automatique de la livraison.');

  if (Number(p.stock_qty ?? 1) > 0) score += 8;
  else tips.push('Mettez à jour le stock disponible (actuellement en rupture).');

  if (String(p.sku || '').trim().length > 0) score += 6;
  else tips.push('Attribuez une référence SKU unique pour le suivi inventaire.');

  if (String(p.seo_title || '').trim().length > 0 || String(p.keywords || '').trim().length > 0) score += 5;
  else tips.push('Optimisez les mots-clés et le titre SEO pour apparaître en tête des recherches.');

  if (String(p.video_url || '').trim().length > 0) score += 5;
  else tips.push('Ajoutez une courte vidéo de démonstration (max 60s) pour booster les ventes.');

  return { score: Math.min(100, score), tips };
}

export async function ensureSellerCenterTables(db: any): Promise<void> {
  if (!db || _sellerSchemaEnsured) return;
  _sellerSchemaEnsured = true;

  // 1. Colonnes étendues sur shop_profiles
  const shopAlters = [
    "ALTER TABLE shop_profiles ADD COLUMN shop_description TEXT DEFAULT ''",
    "ALTER TABLE shop_profiles ADD COLUMN shop_banner_url TEXT DEFAULT ''",
    "ALTER TABLE shop_profiles ADD COLUMN address TEXT DEFAULT ''",
    "ALTER TABLE shop_profiles ADD COLUMN country TEXT DEFAULT 'Côte d''Ivoire'",
    "ALTER TABLE shop_profiles ADD COLUMN city TEXT DEFAULT 'Abidjan'",
    "ALTER TABLE shop_profiles ADD COLUMN email TEXT DEFAULT ''",
    "ALTER TABLE shop_profiles ADD COLUMN hours_json TEXT DEFAULT '{}'",
    "ALTER TABLE shop_profiles ADD COLUMN terms_of_sale TEXT DEFAULT ''",
    "ALTER TABLE shop_profiles ADD COLUMN return_policy TEXT DEFAULT ''",
    "ALTER TABLE shop_profiles ADD COLUMN theme_accent TEXT DEFAULT '#f97316'",
    "ALTER TABLE shop_profiles ADD COLUMN featured_product_ids_json TEXT DEFAULT '[]'",
    "ALTER TABLE shop_profiles ADD COLUMN promo_banner_text TEXT DEFAULT ''",
    "ALTER TABLE shop_profiles ADD COLUMN display_order_mode TEXT DEFAULT 'newest'",
    "ALTER TABLE shop_profiles ADD COLUMN is_verified INTEGER DEFAULT 0",
    "ALTER TABLE shop_profiles ADD COLUMN active_store_id TEXT DEFAULT ''",
  ];
  for (const sql of shopAlters) await safeExec(db, sql);

  // 2. Colonnes étendues sur products (formulaire intelligent 8 sections + stocks + SEO)
  const productAlters = [
    "ALTER TABLE products ADD COLUMN sku TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN barcode TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN brand TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN manufacturer TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN origin_country TEXT DEFAULT 'Côte d''Ivoire'",
    "ALTER TABLE products ADD COLUMN condition_state TEXT DEFAULT 'neuf'",
    "ALTER TABLE products ADD COLUMN warranty TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN prep_delay TEXT DEFAULT '24h'",
    "ALTER TABLE products ADD COLUMN origin_type TEXT DEFAULT 'local'",
    "ALTER TABLE products ADD COLUMN promo_price REAL DEFAULT 0",
    "ALTER TABLE products ADD COLUMN promo_start TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN promo_end TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN wholesale_price REAL DEFAULT 0",
    "ALTER TABLE products ADD COLUMN min_order_qty INTEGER DEFAULT 1",
    "ALTER TABLE products ADD COLUMN cost_price REAL DEFAULT 0",
    "ALTER TABLE products ADD COLUMN extra_fees REAL DEFAULT 0",
    "ALTER TABLE products ADD COLUMN commission_rate REAL DEFAULT 5.0",
    "ALTER TABLE products ADD COLUMN stock_qty INTEGER DEFAULT 10",
    "ALTER TABLE products ADD COLUMN stock_reserved INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN stock_in_transit INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN stock_defective INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN stock_returned INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN low_stock_threshold INTEGER DEFAULT 5",
    "ALTER TABLE products ADD COLUMN subcategory TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN tags_json TEXT DEFAULT '[]'",
    "ALTER TABLE products ADD COLUMN keywords TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN target_audience TEXT DEFAULT 'Tous'",
    "ALTER TABLE products ADD COLUMN available_countries TEXT DEFAULT 'Côte d''Ivoire'",
    "ALTER TABLE products ADD COLUMN visibility TEXT DEFAULT 'public'",
    "ALTER TABLE products ADD COLUMN status TEXT DEFAULT 'published'",
    "ALTER TABLE products ADD COLUMN scheduled_publish_at TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN seo_title TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN seo_description TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN custom_slug TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN dimensions_json TEXT DEFAULT '{}'",
    "ALTER TABLE products ADD COLUMN package_dimensions_json TEXT DEFAULT '{}'",
    "ALTER TABLE products ADD COLUMN custom_specs_json TEXT DEFAULT '[]'",
    "ALTER TABLE products ADD COLUMN variants_json TEXT DEFAULT '[]'",
    "ALTER TABLE products ADD COLUMN tiered_pricing_json TEXT DEFAULT '[]'",
    "ALTER TABLE products ADD COLUMN video_url TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN quality_score INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN favorites_count INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN clicks_count INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN shares_count INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN store_id TEXT DEFAULT ''",
    "ALTER TABLE products ADD COLUMN lifecycle_json TEXT DEFAULT '[]'",
  ];
  for (const sql of productAlters) await safeExec(db, sql);

  // 3. Colonnes étendues sur marketplace_orders (11 statuts, suivi, livraisons, retours, litiges)
  const orderAlters = [
    "ALTER TABLE marketplace_orders ADD COLUMN buyer_phone TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN shipping_address TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN shipping_city TEXT DEFAULT 'Abidjan'",
    "ALTER TABLE marketplace_orders ADD COLUMN shipping_country TEXT DEFAULT 'Côte d''Ivoire'",
    "ALTER TABLE marketplace_orders ADD COLUMN variant_label TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN shipping_fee REAL DEFAULT 0",
    "ALTER TABLE marketplace_orders ADD COLUMN commission_amount REAL DEFAULT 0",
    "ALTER TABLE marketplace_orders ADD COLUMN net_seller_amount REAL DEFAULT 0",
    "ALTER TABLE marketplace_orders ADD COLUMN payment_method TEXT DEFAULT 'Mobile Money'",
    "ALTER TABLE marketplace_orders ADD COLUMN payment_status TEXT DEFAULT 'paid'",
    "ALTER TABLE marketplace_orders ADD COLUMN tracking_number TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN carrier TEXT DEFAULT 'DKD Express'",
    "ALTER TABLE marketplace_orders ADD COLUMN shipping_label_ref TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN dispute_reason TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN return_reason TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN return_proof_url TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN events_json TEXT DEFAULT '[]'",
    "ALTER TABLE marketplace_orders ADD COLUMN store_id TEXT DEFAULT ''",
    "ALTER TABLE marketplace_orders ADD COLUMN funds_released INTEGER DEFAULT 0",
  ];
  for (const sql of orderAlters) await safeExec(db, sql);

  // 4. Colonnes étendues sur product_reviews
  const reviewAlters = [
    "ALTER TABLE product_reviews ADD COLUMN seller_reply TEXT DEFAULT ''",
    "ALTER TABLE product_reviews ADD COLUMN seller_reply_at TEXT DEFAULT ''",
    "ALTER TABLE product_reviews ADD COLUMN media_urls_json TEXT DEFAULT '[]'",
    "ALTER TABLE product_reviews ADD COLUMN is_reported INTEGER DEFAULT 0",
    "ALTER TABLE product_reviews ADD COLUMN report_reason TEXT DEFAULT ''",
    "ALTER TABLE product_reviews ADD COLUMN verification_requested INTEGER DEFAULT 0",
    "ALTER TABLE product_reviews ADD COLUMN is_question INTEGER DEFAULT 0",
  ];
  for (const sql of reviewAlters) await safeExec(db, sql);

  // 5. Tables dédiées Seller Center (strictement scopées seller_id)
  const createTables = [
    `CREATE TABLE IF NOT EXISTS seller_stores (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'Vente digital (PDF)',
      description TEXT DEFAULT '',
      logo_url TEXT DEFAULT '',
      banner_url TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      whatsapp TEXT DEFAULT '',
      city TEXT DEFAULT 'Abidjan',
      country TEXT DEFAULT 'Côte d''Ivoire',
      accent_color TEXT DEFAULT '#f97316',
      is_primary INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_warehouses (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      location TEXT DEFAULT '',
      city TEXT DEFAULT 'Abidjan',
      capacity INTEGER DEFAULT 1000,
      is_default INTEGER DEFAULT 0,
      stocks_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_stock_movements (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_title TEXT DEFAULT '',
      warehouse_id TEXT DEFAULT '',
      target_warehouse_id TEXT DEFAULT '',
      movement_type TEXT NOT NULL,
      qty_delta INTEGER NOT NULL,
      stock_after INTEGER DEFAULT 0,
      reason TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_suppliers (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      contact_name TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      city TEXT DEFAULT '',
      lead_time_days INTEGER DEFAULT 5,
      default_unit_cost REAL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_purchase_orders (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT DEFAULT '',
      reference TEXT NOT NULL,
      items_json TEXT DEFAULT '[]',
      total_cost REAL DEFAULT 0,
      status TEXT DEFAULT 'ordered',
      expected_date TEXT DEFAULT '',
      invoice_ref TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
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
    `CREATE TABLE IF NOT EXISTS seller_promotions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      promo_type TEXT NOT NULL,
      title TEXT NOT NULL,
      code TEXT DEFAULT '',
      discount_type TEXT DEFAULT 'percent',
      discount_value REAL DEFAULT 10,
      min_purchase REAL DEFAULT 0,
      min_qty INTEGER DEFAULT 1,
      tiers_json TEXT DEFAULT '[]',
      product_ids_json TEXT DEFAULT '[]',
      audience TEXT DEFAULT 'all',
      start_date TEXT DEFAULT '',
      end_date TEXT DEFAULT '',
      usage_count INTEGER DEFAULT 0,
      usage_limit INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_wallet_transactions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      tx_type TEXT NOT NULL,
      origin TEXT DEFAULT '',
      reference TEXT NOT NULL,
      amount REAL NOT NULL,
      fee_amount REAL DEFAULT 0,
      net_amount REAL NOT NULL,
      status TEXT DEFAULT 'available',
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_payout_methods (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      account_label TEXT NOT NULL,
      account_number TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_payout_requests (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      reference TEXT NOT NULL,
      amount REAL NOT NULL,
      provider TEXT NOT NULL,
      account_number TEXT NOT NULL,
      status TEXT DEFAULT 'processing',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_videos (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      video_url TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      duration_sec INTEGER DEFAULT 30,
      product_id TEXT DEFAULT '',
      product_title TEXT DEFAULT '',
      views INTEGER DEFAULT 0,
      likes INTEGER DEFAULT 0,
      comments_count INTEGER DEFAULT 0,
      shares INTEGER DEFAULT 0,
      subs_gained INTEGER DEFAULT 0,
      orders_attributed INTEGER DEFAULT 0,
      avg_watch_sec REAL DEFAULT 18,
      retention_pct REAL DEFAULT 62,
      feed_expires_at TEXT DEFAULT '',
      status TEXT DEFAULT 'published',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_lives (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title TEXT NOT NULL,
      scheduled_at TEXT NOT NULL,
      status TEXT DEFAULT 'scheduled',
      product_ids_json TEXT DEFAULT '[]',
      pinned_product_id TEXT DEFAULT '',
      viewers_peak INTEGER DEFAULT 0,
      viewers_total INTEGER DEFAULT 0,
      clicks INTEGER DEFAULT 0,
      orders_count INTEGER DEFAULT 0,
      gmv REAL DEFAULT 0,
      duration_min INTEGER DEFAULT 0,
      comments_json TEXT DEFAULT '[]',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_customer_groups (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      color TEXT DEFAULT '#f97316',
      customer_ids_json TEXT DEFAULT '[]',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_quick_replies (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      shortcut TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_announcements (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      kind TEXT DEFAULT 'announcement',
      product_id TEXT DEFAULT '',
      reach_count INTEGER DEFAULT 0,
      likes_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_collections (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      product_ids_json TEXT DEFAULT '[]',
      display_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_team_members (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT DEFAULT 'Gestionnaire commandes',
      permissions_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'active',
      last_login_at TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_activity_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT DEFAULT '',
      ip_hint TEXT DEFAULT 'Web / App',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_meta_settings (
      seller_id TEXT PRIMARY KEY,
      loyalty_json TEXT DEFAULT '{}',
      security_json TEXT DEFAULT '{}',
      dashboard_widgets_json TEXT DEFAULT '[]',
      sales_goals_json TEXT DEFAULT '{}',
      ab_tests_json TEXT DEFAULT '[]',
      calendar_events_json TEXT DEFAULT '[]',
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
  ];

  for (const sql of createTables) {
    await safeExec(db, sql);
  }
}

async function logSellerAction(db: any, sellerId: string, actorName: string, action: string, details = '') {
  const id = `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await safeExec(
    db,
    `INSERT INTO seller_activity_logs (id, seller_id, actor_name, action, details) VALUES (?, ?, ?, ?, ?)`,
    [id, sellerId, actorName || 'Propriétaire', action, details.slice(0, 300)]
  );
}

export async function handleSellerCenterRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  ctx: SellerCenterContext
): Promise<Response | null> {
  if (!path.startsWith('/api/seller/')) return null;

  const { db, origin, jsonResponse, errorResponse } = ctx;
  if (!db) return errorResponse('Base D1 indisponible', 503, origin);

  await ensureSellerCenterTables(db);

  // Authentification stricte du vendeur (isolation absolue)
  let body: any = {};
  if (method !== 'GET' && method !== 'HEAD') {
    body = await request.json().catch(() => ({}));
  }

  let sellerId = await ctx.extractUserId(request, ctx.rawEnv, body);
  if (!sellerId) {
    const authUser = await ctx.getAuthUser(request, ctx.rawEnv);
    if (authUser?.id) sellerId = String(authUser.id);
  }
  if (!sellerId || sellerId === 'default-user') {
    return errorResponse('Authentification vendeur requise.', 401, origin);
  }

  // ==========================================================================
  // 1. GET /api/seller/bootstrap — Tableau complet en 1 appel
  // ==========================================================================
  if (path === '/api/seller/bootstrap' && method === 'GET') {
    const period = url.searchParams.get('period') || '30d';
    const customStart = url.searchParams.get('start') || '';
    const customEnd = url.searchParams.get('end') || '';

    const [
      shopProfile,
      productsRaw,
      ordersRaw,
      followersRows,
      interactionsRows,
      abandonedCartsRows,
      reviewsRaw,
      storesRaw,
      warehousesRaw,
      stockMovementsRaw,
      suppliersRaw,
      purchaseOrdersRaw,
      adCampaignsRaw,
      promotionsRaw,
      walletTxRaw,
      payoutMethodsRaw,
      payoutRequestsRaw,
      videosRaw,
      livesRaw,
      customerGroupsRaw,
      quickRepliesRaw,
      announcementsRaw,
      collectionsRaw,
      teamMembersRaw,
      activityLogsRaw,
      metaSettingsRaw,
      unreadMsgsRow,
    ] = await Promise.all([
      safeFirst(db, 'SELECT * FROM shop_profiles WHERE user_id = ?', [sellerId]),
      safeAll(db, 'SELECT * FROM products WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM marketplace_orders WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT user_id, created_at FROM seller_follows WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(
        db,
        `SELECT i.product_id, i.user_id, i.interaction_type, i.created_at
         FROM user_product_interactions i
         INNER JOIN products p ON p.id = i.product_id
         WHERE p.seller_id = ?
         ORDER BY i.created_at DESC
         LIMIT 500`,
        [sellerId]
      ),
      safeAll(
        db,
        `SELECT c.id, c.user_id, c.product_id, c.quantity, c.added_at,
                p.title AS product_title, p.price AS product_price, p.image_urls_json,
                u.name AS buyer_name, u.phone AS buyer_phone
         FROM cart_items c
         INNER JOIN products p ON p.id = c.product_id
         LEFT JOIN users u ON u.id = c.user_id
         WHERE p.seller_id = ? AND c.user_id != ?
         ORDER BY c.added_at DESC
         LIMIT 100`,
        [sellerId, sellerId]
      ),
      safeAll(
        db,
        `SELECT r.*, p.title AS product_title, p.image_urls_json AS product_image_json
         FROM product_reviews r
         INNER JOIN products p ON p.id = r.product_id
         WHERE p.seller_id = ?
         ORDER BY r.created_at DESC
         LIMIT 200`,
        [sellerId]
      ),
      safeAll(db, 'SELECT * FROM seller_stores WHERE seller_id = ? ORDER BY is_primary DESC, created_at ASC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_warehouses WHERE seller_id = ? ORDER BY is_default DESC, created_at ASC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_stock_movements WHERE seller_id = ? ORDER BY created_at DESC LIMIT 150', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_suppliers WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_purchase_orders WHERE seller_id = ? ORDER BY created_at DESC LIMIT 100', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_ad_campaigns WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_promotions WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_wallet_transactions WHERE seller_id = ? ORDER BY created_at DESC LIMIT 200', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_payout_methods WHERE seller_id = ? ORDER BY is_default DESC, created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_payout_requests WHERE seller_id = ? ORDER BY created_at DESC LIMIT 100', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_videos WHERE seller_id = ? ORDER BY created_at DESC LIMIT 100', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_lives WHERE seller_id = ? ORDER BY scheduled_at DESC LIMIT 50', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_customer_groups WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_quick_replies WHERE seller_id = ? ORDER BY created_at ASC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_announcements WHERE seller_id = ? ORDER BY created_at DESC LIMIT 60', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_collections WHERE seller_id = ? ORDER BY display_order ASC, created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_team_members WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_activity_logs WHERE seller_id = ? ORDER BY created_at DESC LIMIT 100', [sellerId]),
      safeFirst(db, 'SELECT * FROM seller_meta_settings WHERE seller_id = ?', [sellerId]),
      safeFirst(
        db,
        `SELECT COALESCE(SUM(CASE WHEN participant_a = ? THEN unread_a ELSE unread_b END), 0) AS unread
         FROM cliptok_conversations
         WHERE participant_a = ? OR participant_b = ?`,
        [sellerId, sellerId, sellerId]
      ),
    ]);

    // Auto-initialiser un entrepôt par défaut & des réponses rapides si vide
    let warehouses = warehousesRaw;
    if (warehouses.length === 0) {
      const defWhId = `wh_${sellerId}_main`;
      await safeExec(
        db,
        `INSERT OR IGNORE INTO seller_warehouses (id, seller_id, name, location, city, capacity, is_default)
         VALUES (?, ?, 'Entrepôt Principal', 'Boutique centrale', ?, 2000, 1)`,
        [defWhId, sellerId, shopProfile?.city || 'Abidjan']
      );
      warehouses = await safeAll(db, 'SELECT * FROM seller_warehouses WHERE seller_id = ?', [sellerId]);
    }

    let quickReplies = quickRepliesRaw;
    if (quickReplies.length === 0) {
      const defaults = [
        ['qr1', '/dispo', 'Disponibilité confirmée', 'Bonjour ! Oui, cet article est bien disponible en stock. Souhaitez-vous passer commande ?'],
        ['qr2', '/livraison', 'Délai de livraison', 'La livraison est assurée sous 24h à Abidjan et 48-72h vers les autres villes.'],
        ['qr3', '/merci', 'Remerciement commande', 'Merci beaucoup pour votre commande ! Nous préparons votre colis avec soin.'],
      ];
      for (const [sfx, sc, title, txt] of defaults) {
        await safeExec(
          db,
          `INSERT OR IGNORE INTO seller_quick_replies (id, seller_id, shortcut, title, body) VALUES (?, ?, ?, ?, ?)`,
          [`${sfx}_${sellerId}`, sellerId, sc, title, txt]
        );
      }
      quickReplies = await safeAll(db, 'SELECT * FROM seller_quick_replies WHERE seller_id = ?', [sellerId]);
    }

    // Price Intelligence agrégé & anonymisé (catégories publiques DKD-Market sans exposer aucun vendeur privé)
    const sellerCategories = Array.from(new Set(productsRaw.map((p: any) => p.category).filter(Boolean))).slice(0, 12);
    const priceBenchmarks: Record<string, { avgPrice: number; minPrice: number; maxPrice: number; sampleCount: number }> = {};
    for (const cat of sellerCategories) {
      const rows = await safeAll(
        db,
        `SELECT price FROM products WHERE category = ? AND moderation_status = 'active' LIMIT 120`,
        [cat]
      );
      const nums = rows.map((r: any) => parsePriceNumber(r.price)).filter((n) => n > 0);
      if (nums.length > 0) {
        const sum = nums.reduce((a, b) => a + b, 0);
        priceBenchmarks[cat] = {
          avgPrice: Math.round(sum / nums.length),
          minPrice: Math.round(Math.min(...nums)),
          maxPrice: Math.round(Math.max(...nums)),
          sampleCount: nums.length,
        };
      }
    }

    // Normalisation produits + quality score
    const products = productsRaw.map((p: any) => {
      const images = parseJsonSafe<string[]>(p.image_urls_json, []);
      const q = computeProductQualityScore(p);
      return {
        ...p,
        price_num: parsePriceNumber(p.price),
        images,
        imageUrl: images[0] || '',
        tags: parseJsonSafe<string[]>(p.tags_json, []),
        dimensions: parseJsonSafe<Record<string, any>>(p.dimensions_json, {}),
        package_dimensions: parseJsonSafe<Record<string, any>>(p.package_dimensions_json, {}),
        custom_specs: parseJsonSafe<any[]>(p.custom_specs_json, []),
        variants: parseJsonSafe<any[]>(p.variants_json, []),
        tiered_pricing: parseJsonSafe<any[]>(p.tiered_pricing_json, []),
        lifecycle: parseJsonSafe<any[]>(p.lifecycle_json, []),
        quality_score: q.score,
        quality_tips: q.tips,
        stock_qty: Number(p.stock_qty ?? 10),
        stock_reserved: Number(p.stock_reserved ?? 0),
        stock_in_transit: Number(p.stock_in_transit ?? 0),
        stock_defective: Number(p.stock_defective ?? 0),
        stock_returned: Number(p.stock_returned ?? 0),
        low_stock_threshold: Number(p.low_stock_threshold ?? 5),
        views: Number(p.views || 0),
        sales: Number(p.sales || 0),
        favorites_count: Number(p.favorites_count || 0),
        clicks_count: Number(p.clicks_count || 0),
        shares_count: Number(p.shares_count || 0),
        status: p.moderation_status === 'rejected'
          ? 'refused'
          : p.moderation_status === 'suspended'
          ? 'suspended'
          : (p.status || 'published'),
      };
    });

    // Normalisation commandes + calcul portefeuille temps réel
    const orders = ordersRaw.map((o: any) => {
      const total = Number(o.total_amount || 0) || (parsePriceNumber(o.product_price) * Number(o.quantity || 1));
      const comm = Number(o.commission_amount || 0) || Math.round(total * 0.05);
      const net = Number(o.net_seller_amount || 0) || Math.max(0, total - comm);
      return {
        ...o,
        total_amount: total,
        commission_amount: comm,
        net_seller_amount: net,
        events: parseJsonSafe<any[]>(o.events_json, []),
      };
    });

    // Calcul des 3 montants financiers distincts : En attente / Disponible / Retiré
    const deliveredNet = orders
      .filter((o: any) => o.status === 'delivered')
      .reduce((acc: number, o: any) => acc + Number(o.net_seller_amount || 0), 0);
    const pendingOrderNet = orders
      .filter((o: any) => ['pending', 'new', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status))
      .reduce((acc: number, o: any) => acc + Number(o.net_seller_amount || 0), 0);
    const totalCommission = orders
      .filter((o: any) => !['cancelled', 'refunded'].includes(o.status))
      .reduce((acc: number, o: any) => acc + Number(o.commission_amount || 0), 0);
    const totalRefunds = orders
      .filter((o: any) => ['returned', 'refunded'].includes(o.status))
      .reduce((acc: number, o: any) => acc + Number(o.total_amount || 0), 0);
    const totalAdSpend = adCampaignsRaw.reduce((acc: number, c: any) => acc + Number(c.spent || 0), 0);
    const withdrawnTotal = payoutRequestsRaw
      .filter((r: any) => ['completed', 'paid', 'processing'].includes(r.status))
      .reduce((acc: number, r: any) => acc + Number(r.amount || 0), 0);
    const manualCredits = walletTxRaw
      .filter((t: any) => t.tx_type === 'sale' && t.status === 'available')
      .reduce((acc: number, t: any) => acc + Number(t.net_amount || 0), 0);
    const availableBalance = Math.max(0, Math.round(deliveredNet + manualCredits - withdrawnTotal - totalAdSpend));

    return jsonResponse(
      {
        success: true,
        period,
        customStart,
        customEnd,
        sellerId,
        unreadMessages: Number(unreadMsgsRow?.unread || 0),
        shopProfile: shopProfile
          ? {
              ...shopProfile,
              hours: parseJsonSafe<Record<string, any>>(shopProfile.hours_json, {}),
              featured_product_ids: parseJsonSafe<string[]>(shopProfile.featured_product_ids_json, []),
            }
          : null,
        stores: storesRaw,
        products,
        orders,
        followers: followersRows,
        interactions: interactionsRows,
        abandonedCarts: abandonedCartsRows.map((c: any) => ({
          ...c,
          product_image: parseJsonSafe<string[]>(c.image_urls_json, [])[0] || '',
          unit_price: parsePriceNumber(c.product_price),
        })),
        reviews: reviewsRaw.map((r: any) => ({
          ...r,
          media_urls: parseJsonSafe<string[]>(r.media_urls_json, []),
          product_image: parseJsonSafe<string[]>(r.product_image_json, [])[0] || '',
        })),
        warehouses: warehouses.map((w: any) => ({
          ...w,
          stocks: parseJsonSafe<Record<string, number>>(w.stocks_json, {}),
        })),
        stockMovements: stockMovementsRaw,
        suppliers: suppliersRaw,
        purchaseOrders: purchaseOrdersRaw.map((po: any) => ({
          ...po,
          items: parseJsonSafe<any[]>(po.items_json, []),
        })),
        adCampaigns: adCampaignsRaw.map((c: any) => ({
          ...c,
          target_ids: parseJsonSafe<string[]>(c.target_ids_json, []),
          targeting: parseJsonSafe<Record<string, any>>(c.targeting_json, {}),
        })),
        promotions: promotionsRaw.map((pr: any) => ({
          ...pr,
          tiers: parseJsonSafe<any[]>(pr.tiers_json, []),
          product_ids: parseJsonSafe<string[]>(pr.product_ids_json, []),
        })),
        wallet: {
          pendingBalance: Math.round(pendingOrderNet),
          availableBalance,
          withdrawnBalance: Math.round(withdrawnTotal),
          totalRevenue: Math.round(
            orders
              .filter((o: any) => !['cancelled', 'refunded'].includes(o.status))
              .reduce((acc: number, o: any) => acc + Number(o.total_amount || 0), 0)
          ),
          totalCommission: Math.round(totalCommission),
          totalAdSpend: Math.round(totalAdSpend),
          totalRefunds: Math.round(totalRefunds),
          transactions: walletTxRaw,
          payoutMethods: payoutMethodsRaw,
          payoutRequests: payoutRequestsRaw,
        },
        videos: videosRaw,
        lives: livesRaw.map((l: any) => ({
          ...l,
          product_ids: parseJsonSafe<string[]>(l.product_ids_json, []),
          comments: parseJsonSafe<any[]>(l.comments_json, []),
        })),
        customerGroups: customerGroupsRaw.map((g: any) => ({
          ...g,
          customer_ids: parseJsonSafe<string[]>(g.customer_ids_json, []),
        })),
        quickReplies,
        announcements: announcementsRaw,
        collections: collectionsRaw.map((c: any) => ({
          ...c,
          product_ids: parseJsonSafe<string[]>(c.product_ids_json, []),
        })),
        teamMembers: teamMembersRaw.map((tm: any) => ({
          ...tm,
          permissions: parseJsonSafe<string[]>(tm.permissions_json, []),
        })),
        activityLogs: activityLogsRaw,
        metaSettings: {
          loyalty: parseJsonSafe<Record<string, any>>(metaSettingsRaw?.loyalty_json, {
            enabled: true,
            pointsPer1000Fcfa: 10,
            rewardThreshold: 100,
            rewardValueFcfa: 1000,
            referralBonusFcfa: 500,
          }),
          security: parseJsonSafe<Record<string, any>>(metaSettingsRaw?.security_json, {
            twoFactorEnabled: false,
            loginAlerts: true,
            newOrderAlerts: true,
            verificationStatus: shopProfile?.is_verified ? 'verified' : 'unverified',
          }),
          dashboardWidgets: parseJsonSafe<any[]>(metaSettingsRaw?.dashboard_widgets_json, []),
          salesGoals: parseJsonSafe<Record<string, any>>(metaSettingsRaw?.sales_goals_json, {
            dailyTarget: 25000,
            weeklyTarget: 150000,
            monthlyTarget: 600000,
          }),
          abTests: parseJsonSafe<any[]>(metaSettingsRaw?.ab_tests_json, []),
          calendarEvents: parseJsonSafe<any[]>(metaSettingsRaw?.calendar_events_json, []),
        },
        priceBenchmarks,
      },
      200,
      origin
    );
  }

  // ==========================================================================
  // 2. PRODUITS (CRÉATION / ÉDITION COMPLÈTE / ACTIONS EN MASSE / ANALYSE)
  // ==========================================================================
  if (path === '/api/seller/products' && method === 'POST') {
    const shop = await safeFirst(db, 'SELECT * FROM shop_profiles WHERE user_id = ?', [sellerId]);
    if (shop?.is_blocked === 1) {
      return errorResponse(shop.block_reason || 'Votre boutique est suspendue.', 403, origin);
    }
    const id = String(body.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`).trim();
    const existing = await safeFirst(db, 'SELECT id, seller_id, lifecycle_json FROM products WHERE id = ?', [id]);
    if (existing && existing.seller_id !== sellerId) {
      return errorResponse('Accès refusé à ce produit.', 403, origin);
    }

    const title = String(body.title || '').trim();
    if (!title) return errorResponse('Nom du produit requis.', 400, origin);

    const currency = String(body.currency || 'FCFA').trim();
    const priceNum = parsePriceNumber(body.price);
    const priceText = String(body.price || `${priceNum} ${currency}`).includes(currency)
      ? String(body.price)
      : `${priceNum} ${currency}`;
    const imagesArr = Array.isArray(body.images) ? body.images : parseJsonSafe<string[]>(body.imageUrlsJson, []);
    const imagesJson = JSON.stringify(imagesArr);
    const nowIso = new Date().toISOString();

    const prevLifecycle = existing ? parseJsonSafe<any[]>(existing.lifecycle_json, []) : [];
    const nextLifecycle = [
      ...prevLifecycle,
      {
        at: nowIso,
        event: existing ? 'Modification de la fiche produit' : 'Création du produit',
        detail: `${title} • ${priceText} • Stock: ${Number(body.stock_qty ?? 10)}`,
      },
    ].slice(-40);

    const productObjForScore = {
      title,
      description: body.description || '',
      price: priceText,
      image_urls_json: imagesJson,
      dimensions_json: JSON.stringify(body.dimensions || {}),
      package_dimensions_json: JSON.stringify(body.package_dimensions || {}),
      custom_specs_json: JSON.stringify(body.custom_specs || []),
      stock_qty: Number(body.stock_qty ?? 10),
      sku: body.sku || '',
      seo_title: body.seo_title || '',
      keywords: body.keywords || '',
      video_url: body.video_url || '',
    };
    const qScore = computeProductQualityScore(productObjForScore).score;

    const sku = String(body.sku || `DKD-${id.slice(-6).toUpperCase()}`).trim();

    await db
      .prepare(
        `INSERT INTO products (
          id, seller_id, seller_name, seller_phone, seller_whatsapp, seller_avatar_url, seller_country,
          title, description, price, currency, category, subcategory, image_urls_json,
          sku, barcode, brand, manufacturer, origin_country, condition_state, warranty, prep_delay, origin_type,
          promo_price, promo_start, promo_end, wholesale_price, min_order_qty, cost_price, extra_fees, commission_rate,
          stock_qty, low_stock_threshold, tags_json, keywords, target_audience, available_countries,
          visibility, status, scheduled_publish_at, seo_title, seo_description, custom_slug,
          dimensions_json, package_dimensions_json, custom_specs_json, variants_json, tiered_pricing_json,
          video_url, quality_score, store_id, lifecycle_json, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, CURRENT_TIMESTAMP
        )
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          description = excluded.description,
          price = excluded.price,
          currency = excluded.currency,
          category = excluded.category,
          subcategory = excluded.subcategory,
          image_urls_json = excluded.image_urls_json,
          sku = excluded.sku,
          barcode = excluded.barcode,
          brand = excluded.brand,
          manufacturer = excluded.manufacturer,
          origin_country = excluded.origin_country,
          condition_state = excluded.condition_state,
          warranty = excluded.warranty,
          prep_delay = excluded.prep_delay,
          origin_type = excluded.origin_type,
          promo_price = excluded.promo_price,
          promo_start = excluded.promo_start,
          promo_end = excluded.promo_end,
          wholesale_price = excluded.wholesale_price,
          min_order_qty = excluded.min_order_qty,
          cost_price = excluded.cost_price,
          extra_fees = excluded.extra_fees,
          commission_rate = excluded.commission_rate,
          stock_qty = excluded.stock_qty,
          low_stock_threshold = excluded.low_stock_threshold,
          tags_json = excluded.tags_json,
          keywords = excluded.keywords,
          target_audience = excluded.target_audience,
          available_countries = excluded.available_countries,
          visibility = excluded.visibility,
          status = excluded.status,
          scheduled_publish_at = excluded.scheduled_publish_at,
          seo_title = excluded.seo_title,
          seo_description = excluded.seo_description,
          custom_slug = excluded.custom_slug,
          dimensions_json = excluded.dimensions_json,
          package_dimensions_json = excluded.package_dimensions_json,
          custom_specs_json = excluded.custom_specs_json,
          variants_json = excluded.variants_json,
          tiered_pricing_json = excluded.tiered_pricing_json,
          video_url = excluded.video_url,
          quality_score = excluded.quality_score,
          store_id = excluded.store_id,
          lifecycle_json = excluded.lifecycle_json,
          updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        id,
        sellerId,
        shop?.shop_name || body.sellerName || 'Ma Boutique',
        shop?.shop_phone || body.sellerPhone || '',
        shop?.shop_whatsapp || body.sellerWhatsapp || '',
        shop?.shop_avatar_url || body.sellerAvatarUrl || '',
        shop?.country || "Côte d'Ivoire",
        title,
        String(body.description || ''),
        priceText,
        currency,
        String(body.category || shop?.shop_category || 'Électronique'),
        String(body.subcategory || ''),
        imagesJson,
        sku,
        String(body.barcode || ''),
        String(body.brand || ''),
        String(body.manufacturer || ''),
        String(body.origin_country || "Côte d'Ivoire"),
        String(body.condition_state || 'neuf'),
        String(body.warranty || ''),
        String(body.prep_delay || '24h'),
        String(body.origin_type || 'local'),
        Number(body.promo_price || 0),
        String(body.promo_start || ''),
        String(body.promo_end || ''),
        Number(body.wholesale_price || 0),
        Math.max(1, parseInt(body.min_order_qty || 1, 10)),
        Number(body.cost_price || 0),
        Number(body.extra_fees || 0),
        Number(body.commission_rate ?? 5.0),
        Math.max(0, parseInt(body.stock_qty ?? 10, 10)),
        Math.max(1, parseInt(body.low_stock_threshold ?? 5, 10)),
        JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
        String(body.keywords || ''),
        String(body.target_audience || 'Tous'),
        String(body.available_countries || "Côte d'Ivoire"),
        String(body.visibility || 'public'),
        String(body.status || 'published'),
        String(body.scheduled_publish_at || ''),
        String(body.seo_title || title),
        String(body.seo_description || String(body.description || '').slice(0, 160)),
        String(body.custom_slug || ''),
        JSON.stringify(body.dimensions || {}),
        JSON.stringify(body.package_dimensions || {}),
        JSON.stringify(Array.isArray(body.custom_specs) ? body.custom_specs : []),
        JSON.stringify(Array.isArray(body.variants) ? body.variants : []),
        JSON.stringify(Array.isArray(body.tiered_pricing) ? body.tiered_pricing : []),
        String(body.video_url || ''),
        qScore,
        String(body.store_id || ''),
        JSON.stringify(nextLifecycle)
      )
      .run();

    await logSellerAction(db, sellerId, shop?.shop_name || 'Vendeur', existing ? 'Produit modifié' : 'Produit publié', title);
    return jsonResponse({ success: true, id, sku, quality_score: qScore }, 201, origin);
  }

  // Actions multiples en masse sur les produits
  if (path === '/api/seller/products/bulk' && method === 'POST') {
    const action = String(body.action || '').trim();
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : [];
    if (ids.length === 0) return errorResponse('Aucun produit sélectionné.', 400, origin);

    let affected = 0;
    for (const pid of ids) {
      const row = await safeFirst(db, 'SELECT * FROM products WHERE id = ? AND seller_id = ?', [pid, sellerId]);
      if (!row) continue;

      if (action === 'delete') {
        await safeExec(db, 'DELETE FROM products WHERE id = ? AND seller_id = ?', [pid, sellerId]);
        affected++;
      } else if (action === 'publish' || action === 'hide' || action === 'archive' || action === 'draft') {
        const nextStatus = action === 'publish' ? 'published' : action === 'hide' ? 'hidden' : action === 'archive' ? 'archived' : 'draft';
        const nextVis = action === 'hide' ? 'private' : 'public';
        await safeExec(
          db,
          `UPDATE products SET status = ?, visibility = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`,
          [nextStatus, nextVis, pid, sellerId]
        );
        affected++;
      } else if (action === 'duplicate') {
        const dupId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await safeExec(
          db,
          `INSERT INTO products (
            id, seller_id, seller_name, seller_phone, seller_whatsapp, seller_avatar_url, seller_country,
            title, description, price, currency, category, subcategory, image_urls_json,
            sku, brand, condition_state, cost_price, promo_price, stock_qty, low_stock_threshold,
            dimensions_json, package_dimensions_json, custom_specs_json, variants_json, tiered_pricing_json,
            status, visibility, quality_score
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'public', ?)`,
          [
            dupId,
            sellerId,
            row.seller_name,
            row.seller_phone,
            row.seller_whatsapp,
            row.seller_avatar_url,
            row.seller_country,
            `${row.title} (Copie)`,
            row.description,
            row.price,
            row.currency,
            row.category,
            row.subcategory || '',
            row.image_urls_json || '[]',
            `${row.sku || 'DKD'}-COPY`,
            row.brand || '',
            row.condition_state || 'neuf',
            Number(row.cost_price || 0),
            Number(row.promo_price || 0),
            Number(row.stock_qty ?? 10),
            Number(row.low_stock_threshold ?? 5),
            row.dimensions_json || '{}',
            row.package_dimensions_json || '{}',
            row.custom_specs_json || '[]',
            row.variants_json || '[]',
            row.tiered_pricing_json || '[]',
            Number(row.quality_score || 0),
          ]
        );
        affected++;
      } else if (action === 'mass_price') {
        const mode = String(body.mode || 'percent');
        const val = Number(body.value || 0);
        const curPrice = parsePriceNumber(row.price);
        const nextNum =
          mode === 'fixed'
            ? Math.max(0, Math.round(val))
            : Math.max(0, Math.round(curPrice * (1 + val / 100)));
        const nextPriceStr = `${nextNum} ${row.currency || 'FCFA'}`;
        await safeExec(
          db,
          `UPDATE products SET price = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`,
          [nextPriceStr, pid, sellerId]
        );
        affected++;
      } else if (action === 'mass_stock') {
        const mode = String(body.mode || 'set');
        const val = parseInt(body.value || 0, 10);
        const curQty = Number(row.stock_qty ?? 0);
        const nextQty = mode === 'add' ? Math.max(0, curQty + val) : Math.max(0, val);
        await safeExec(
          db,
          `UPDATE products SET stock_qty = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`,
          [nextQty, pid, sellerId]
        );
        affected++;
      }
    }

    await logSellerAction(db, sellerId, 'Vendeur', `Action en masse : ${action}`, `${affected} produit(s)`);
    return jsonResponse({ success: true, affected }, 200, origin);
  }

  // ==========================================================================
  // 3. COMMANDES & LIVRAISONS / RETOURS (11 STATUTS + SUIVI + LITIGES)
  // ==========================================================================
  const orderMatch = path.match(/^\/api\/seller\/orders\/([^/]+)\/action$/);
  if (orderMatch && method === 'POST') {
    const orderId = decodeURIComponent(orderMatch[1]);
    const order = await safeFirst(
      db,
      'SELECT * FROM marketplace_orders WHERE id = ? AND seller_id = ?',
      [orderId, sellerId]
    );
    if (!order) return errorResponse('Commande introuvable.', 404, origin);

    const nextStatus = String(body.status || order.status).trim();
    const trackingNumber = body.tracking_number !== undefined ? String(body.tracking_number).trim() : (order.tracking_number || '');
    const carrier = body.carrier !== undefined ? String(body.carrier).trim() : (order.carrier || 'DKD Express');
    const shippingFee = body.shipping_fee !== undefined ? Number(body.shipping_fee) : Number(order.shipping_fee || 0);
    const disputeReason = body.dispute_reason !== undefined ? String(body.dispute_reason) : (order.dispute_reason || '');
    const returnReason = body.return_reason !== undefined ? String(body.return_reason) : (order.return_reason || '');
    const returnProofUrl = body.return_proof_url !== undefined ? String(body.return_proof_url) : (order.return_proof_url || '');
    const shippingLabelRef = body.shipping_label_ref || order.shipping_label_ref || (nextStatus === 'ready_to_ship' || nextStatus === 'shipped' ? `LBL-${order.order_ref || order.id.slice(-6)}` : '');

    const events = parseJsonSafe<any[]>(order.events_json, []);
    events.push({
      at: new Date().toISOString(),
      status: nextStatus,
      label: body.event_label || `Statut passé à : ${nextStatus}`,
      note: body.note || trackingNumber || disputeReason || returnReason || '',
    });

    await db
      .prepare(
        `UPDATE marketplace_orders
         SET status = ?, tracking_number = ?, carrier = ?, shipping_fee = ?,
             shipping_label_ref = ?, dispute_reason = ?, return_reason = ?, return_proof_url = ?,
             events_json = ?, funds_released = CASE WHEN ? = 'delivered' THEN 1 ELSE funds_released END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND seller_id = ?`
      )
      .bind(
        nextStatus,
        trackingNumber,
        carrier,
        shippingFee,
        shippingLabelRef,
        disputeReason,
        returnReason,
        returnProofUrl,
        JSON.stringify(events.slice(-40)),
        nextStatus,
        orderId,
        sellerId
      )
      .run();

    // Si livrée pour la première fois : enregistrer dans le journal financier vendeur
    if (nextStatus === 'delivered' && Number(order.funds_released || 0) !== 1) {
      const total = Number(order.total_amount || 0) || (parsePriceNumber(order.product_price) * Number(order.quantity || 1));
      const comm = Math.round(total * 0.05);
      const net = Math.max(0, total - comm);
      await safeExec(
        db,
        `INSERT OR IGNORE INTO seller_wallet_transactions (id, seller_id, tx_type, origin, reference, amount, fee_amount, net_amount, status, note)
         VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, 'available', ?)`,
        [
          `tx_ord_${orderId}`,
          sellerId,
          `Commande #${order.order_ref || orderId.slice(-6)}`,
          order.order_ref || orderId,
          total,
          comm,
          net,
          order.product_title || 'Vente DKD-Market',
        ]
      );
    }

    await logSellerAction(db, sellerId, 'Vendeur', `Commande #${order.order_ref || orderId.slice(-6)} -> ${nextStatus}`, trackingNumber || '');
    return jsonResponse({ success: true, status: nextStatus, tracking_number: trackingNumber, shipping_label_ref: shippingLabelRef, events }, 200, origin);
  }

  // ==========================================================================
  // 4. INVENTAIRE, ENTREPÔTS, TRANSFERTS & FOURNISSEURS
  // ==========================================================================
  if (path === '/api/seller/inventory/warehouses' && method === 'POST') {
    const id = String(body.id || `wh_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    const name = String(body.name || '').trim();
    if (!name) return errorResponse('Nom de l’entrepôt requis.', 400, origin);
    await db
      .prepare(
        `INSERT INTO seller_warehouses (id, seller_id, name, location, city, capacity, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, location = excluded.location, city = excluded.city, capacity = excluded.capacity`
      )
      .bind(id, sellerId, name, String(body.location || ''), String(body.city || 'Abidjan'), Number(body.capacity || 1000), body.is_default ? 1 : 0)
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/inventory/adjust' && method === 'POST') {
    const productId = String(body.product_id || '').trim();
    const product = await safeFirst(db, 'SELECT * FROM products WHERE id = ? AND seller_id = ?', [productId, sellerId]);
    if (!product) return errorResponse('Produit introuvable.', 404, origin);

    const delta = parseInt(body.qty_delta || 0, 10);
    const bucketField = String(body.bucket || 'stock_qty');
    const allowedBuckets = ['stock_qty', 'stock_reserved', 'stock_in_transit', 'stock_defective', 'stock_returned'];
    const safeField = allowedBuckets.includes(bucketField) ? bucketField : 'stock_qty';
    const currentVal = Number(product[safeField] ?? 0);
    const nextVal = body.absolute !== undefined ? Math.max(0, parseInt(body.absolute, 10)) : Math.max(0, currentVal + delta);

    await safeExec(
      db,
      `UPDATE products SET ${safeField} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`,
      [nextVal, productId, sellerId]
    );

    // Si entrepôt / transfert spécifié, mettre à jour stocks_json
    const warehouseId = String(body.warehouse_id || '');
    const targetWarehouseId = String(body.target_warehouse_id || '');
    if (warehouseId && targetWarehouseId && warehouseId !== targetWarehouseId && Math.abs(delta) > 0) {
      const srcWh = await safeFirst(db, 'SELECT * FROM seller_warehouses WHERE id = ? AND seller_id = ?', [warehouseId, sellerId]);
      const dstWh = await safeFirst(db, 'SELECT * FROM seller_warehouses WHERE id = ? AND seller_id = ?', [targetWarehouseId, sellerId]);
      if (srcWh && dstWh) {
        const qtyMove = Math.abs(delta);
        const srcStocks = parseJsonSafe<Record<string, number>>(srcWh.stocks_json, {});
        const dstStocks = parseJsonSafe<Record<string, number>>(dstWh.stocks_json, {});
        srcStocks[productId] = Math.max(0, Number(srcStocks[productId] || 0) - qtyMove);
        dstStocks[productId] = Number(dstStocks[productId] || 0) + qtyMove;
        await safeExec(db, 'UPDATE seller_warehouses SET stocks_json = ? WHERE id = ?', [JSON.stringify(srcStocks), warehouseId]);
        await safeExec(db, 'UPDATE seller_warehouses SET stocks_json = ? WHERE id = ?', [JSON.stringify(dstStocks), targetWarehouseId]);
      }
    }

    const mvId = `mv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await safeExec(
      db,
      `INSERT INTO seller_stock_movements (id, seller_id, product_id, product_title, warehouse_id, target_warehouse_id, movement_type, qty_delta, stock_after, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        mvId,
        sellerId,
        productId,
        product.title,
        warehouseId,
        targetWarehouseId,
        String(body.movement_type || (delta >= 0 ? 'in' : 'out')),
        delta,
        nextVal,
        String(body.reason || 'Ajustement manuel'),
      ]
    );

    return jsonResponse({ success: true, next_stock: nextVal, movement_id: mvId }, 200, origin);
  }

  if (path === '/api/seller/inventory/suppliers' && method === 'POST') {
    const id = String(body.id || `sup_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    const name = String(body.name || '').trim();
    if (!name) return errorResponse('Nom du fournisseur requis.', 400, origin);
    await db
      .prepare(
        `INSERT INTO seller_suppliers (id, seller_id, name, contact_name, phone, email, city, lead_time_days, default_unit_cost, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, contact_name = excluded.contact_name, phone = excluded.phone,
           email = excluded.email, city = excluded.city, lead_time_days = excluded.lead_time_days,
           default_unit_cost = excluded.default_unit_cost, notes = excluded.notes`
      )
      .bind(
        id,
        sellerId,
        name,
        String(body.contact_name || ''),
        String(body.phone || ''),
        String(body.email || ''),
        String(body.city || ''),
        Math.max(1, parseInt(body.lead_time_days || 5, 10)),
        Number(body.default_unit_cost || 0),
        String(body.notes || '')
      )
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/inventory/purchase-orders' && method === 'POST') {
    const id = String(body.id || `po_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    const ref = String(body.reference || `PO-${Date.now().toString().slice(-6)}`);
    await db
      .prepare(
        `INSERT INTO seller_purchase_orders (id, seller_id, supplier_id, supplier_name, reference, items_json, total_cost, status, expected_date, invoice_ref)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, total_cost = excluded.total_cost, invoice_ref = excluded.invoice_ref`
      )
      .bind(
        id,
        sellerId,
        String(body.supplier_id || ''),
        String(body.supplier_name || 'Fournisseur'),
        ref,
        JSON.stringify(Array.isArray(body.items) ? body.items : []),
        Number(body.total_cost || 0),
        String(body.status || 'ordered'),
        String(body.expected_date || ''),
        String(body.invoice_ref || '')
      )
      .run();
    return jsonResponse({ success: true, id, reference: ref }, 201, origin);
  }

  // ==========================================================================
  // 5. DKD ADS CENTER (PUBLICITÉS) & PROMOTIONS / COUPONS
  // ==========================================================================
  if (path === '/api/seller/ads' && method === 'POST') {
    const id = String(body.id || `ad_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    const name = String(body.name || 'Campagne DKD').trim();
    const targetIds = Array.isArray(body.target_ids) ? body.target_ids : [];
    const duration = Math.max(1, parseInt(body.duration_days || 7, 10));
    const dailyBudget = Math.max(500, Number(body.daily_budget || 1000));
    const totalBudget = Math.max(dailyBudget, Number(body.total_budget || dailyBudget * duration));
    const status = String(body.status || 'active');

    await db
      .prepare(
        `INSERT INTO seller_ad_campaigns (
          id, seller_id, name, promote_type, target_ids_json, objective, targeting_json,
          daily_budget, total_budget, duration_days, start_date, end_date, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name, promote_type = excluded.promote_type, target_ids_json = excluded.target_ids_json,
          objective = excluded.objective, targeting_json = excluded.targeting_json,
          daily_budget = excluded.daily_budget, total_budget = excluded.total_budget,
          duration_days = excluded.duration_days, start_date = excluded.start_date,
          end_date = excluded.end_date, status = excluded.status`
      )
      .bind(
        id,
        sellerId,
        name,
        String(body.promote_type || 'product'),
        JSON.stringify(targetIds),
        String(body.objective || 'sales'),
        JSON.stringify(body.targeting || {}),
        dailyBudget,
        totalBudget,
        duration,
        String(body.start_date || new Date().toISOString().slice(0, 10)),
        String(body.end_date || new Date(Date.now() + duration * 86400000).toISOString().slice(0, 10)),
        status
      )
      .run();

    // Synchroniser aussi le drapeau is_boosted sur les produits ciblés dans la marketplace
    for (const pid of targetIds) {
      await safeExec(
        db,
        `UPDATE products SET is_boosted = ?, boost_formula = ?, boost_end_date = ? WHERE id = ? AND seller_id = ?`,
        [status === 'active' ? 1 : 0, name, String(body.end_date || ''), pid, sellerId]
      );
    }

    await logSellerAction(db, sellerId, 'Vendeur', `Campagne pub : ${name}`, `${totalBudget} FCFA (${status})`);
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/ads/status' && method === 'POST') {
    const id = String(body.id || '').trim();
    const status = String(body.status || 'paused').trim();
    await safeExec(db, 'UPDATE seller_ad_campaigns SET status = ? WHERE id = ? AND seller_id = ?', [status, id, sellerId]);
    return jsonResponse({ success: true, id, status }, 200, origin);
  }

  if (path === '/api/seller/promotions' && method === 'POST') {
    const id = String(body.id || `prm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    await db
      .prepare(
        `INSERT INTO seller_promotions (
          id, seller_id, promo_type, title, code, discount_type, discount_value,
          min_purchase, min_qty, tiers_json, product_ids_json, audience, start_date, end_date, usage_limit, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title, code = excluded.code, discount_type = excluded.discount_type,
          discount_value = excluded.discount_value, min_purchase = excluded.min_purchase,
          min_qty = excluded.min_qty, tiers_json = excluded.tiers_json, product_ids_json = excluded.product_ids_json,
          audience = excluded.audience, start_date = excluded.start_date, end_date = excluded.end_date,
          usage_limit = excluded.usage_limit, status = excluded.status`
      )
      .bind(
        id,
        sellerId,
        String(body.promo_type || 'coupon'),
        String(body.title || 'Offre promotionnelle'),
        String(body.code || '').toUpperCase().trim(),
        String(body.discount_type || 'percent'),
        Number(body.discount_value || 10),
        Number(body.min_purchase || 0),
        Math.max(1, parseInt(body.min_qty || 1, 10)),
        JSON.stringify(Array.isArray(body.tiers) ? body.tiers : []),
        JSON.stringify(Array.isArray(body.product_ids) ? body.product_ids : []),
        String(body.audience || 'all'),
        String(body.start_date || new Date().toISOString().slice(0, 10)),
        String(body.end_date || ''),
        parseInt(body.usage_limit || 0, 10),
        String(body.status || 'active')
      )
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/promotions/delete' && method === 'POST') {
    await safeExec(db, 'DELETE FROM seller_promotions WHERE id = ? AND seller_id = ?', [String(body.id || ''), sellerId]);
    return jsonResponse({ success: true }, 200, origin);
  }

  // ==========================================================================
  // 6. FINANCES & PORTEFEUILLE (RETRAITS & MOYENS DE RÉCEPTION)
  // ==========================================================================
  if (path === '/api/seller/wallet/payout-methods' && method === 'POST') {
    const id = String(body.id || `pm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    if (body.is_default) {
      await safeExec(db, 'UPDATE seller_payout_methods SET is_default = 0 WHERE seller_id = ?', [sellerId]);
    }
    await db
      .prepare(
        `INSERT INTO seller_payout_methods (id, seller_id, provider, account_label, account_number, is_default)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, account_label = excluded.account_label, account_number = excluded.account_number, is_default = excluded.is_default`
      )
      .bind(id, sellerId, String(body.provider || 'Wave'), String(body.account_label || 'Compte principal'), String(body.account_number || ''), body.is_default ? 1 : 0)
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/wallet/withdraw' && method === 'POST') {
    const amount = Number(body.amount || 0);
    if (amount < 500) return errorResponse('Montant minimum de retrait : 500 FCFA.', 400, origin);
    const id = `wd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const ref = `RET-${Date.now().toString().slice(-7)}`;
    const provider = String(body.provider || 'Wave');
    const accountNumber = String(body.account_number || '').trim();
    if (!accountNumber) return errorResponse('Numéro de compte / téléphone requis.', 400, origin);

    await db
      .prepare(
        `INSERT INTO seller_payout_requests (id, seller_id, reference, amount, provider, account_number, status)
         VALUES (?, ?, ?, ?, ?, ?, 'processing')`
      )
      .bind(id, sellerId, ref, amount, provider, accountNumber)
      .run();

    await safeExec(
      db,
      `INSERT INTO seller_wallet_transactions (id, seller_id, tx_type, origin, reference, amount, fee_amount, net_amount, status, note)
       VALUES (?, ?, 'withdrawal', ?, ?, ?, 0, ?, 'processing', ?)`,
      [`tx_${id}`, sellerId, `Retrait ${provider}`, ref, -amount, -amount, `Vers ${accountNumber}`]
    );

    await logSellerAction(db, sellerId, 'Vendeur', 'Demande de retrait', `${amount} FCFA via ${provider} (${accountNumber})`);
    return jsonResponse({ success: true, id, reference: ref }, 201, origin);
  }

  // ==========================================================================
  // 7. AVIS & RÉPUTATION
  // ==========================================================================
  const reviewMatch = path.match(/^\/api\/seller\/reviews\/([^/]+)\/action$/);
  if (reviewMatch && method === 'POST') {
    const reviewId = decodeURIComponent(reviewMatch[1]);
    const rev = await safeFirst(
      db,
      `SELECT r.id FROM product_reviews r INNER JOIN products p ON p.id = r.product_id WHERE r.id = ? AND p.seller_id = ?`,
      [reviewId, sellerId]
    );
    if (!rev) return errorResponse('Avis introuvable.', 404, origin);

    const action = String(body.action || 'reply');
    if (action === 'reply') {
      await safeExec(
        db,
        `UPDATE product_reviews SET seller_reply = ?, seller_reply_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [String(body.reply || '').trim(), reviewId]
      );
    } else if (action === 'report') {
      await safeExec(
        db,
        `UPDATE product_reviews SET is_reported = 1, report_reason = ? WHERE id = ?`,
        [String(body.reason || 'Avis suspect signalé par le vendeur'), reviewId]
      );
    } else if (action === 'verify') {
      await safeExec(db, `UPDATE product_reviews SET verification_requested = 1 WHERE id = ?`, [reviewId]);
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  // ==========================================================================
  // 8. CRM (GROUPES CLIENTS & RÉPONSES RAPIDES) & COMMUNAUTÉ / COLLECTIONS
  // ==========================================================================
  if (path === '/api/seller/crm/groups' && method === 'POST') {
    const id = String(body.id || `grp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    await db
      .prepare(
        `INSERT INTO seller_customer_groups (id, seller_id, name, description, color, customer_ids_json)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, color = excluded.color, customer_ids_json = excluded.customer_ids_json`
      )
      .bind(id, sellerId, String(body.name || 'Nouveau groupe'), String(body.description || ''), String(body.color || '#f97316'), JSON.stringify(Array.isArray(body.customer_ids) ? body.customer_ids : []))
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/crm/quick-replies' && method === 'POST') {
    const id = String(body.id || `qr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    await db
      .prepare(
        `INSERT INTO seller_quick_replies (id, seller_id, shortcut, title, body)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET shortcut = excluded.shortcut, title = excluded.title, body = excluded.body`
      )
      .bind(id, sellerId, String(body.shortcut || '/msg'), String(body.title || 'Réponse rapide'), String(body.body || ''))
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/crm/quick-replies/delete' && method === 'POST') {
    await safeExec(db, 'DELETE FROM seller_quick_replies WHERE id = ? AND seller_id = ?', [String(body.id || ''), sellerId]);
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/community/announcements' && method === 'POST') {
    const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const followers = await safeFirst(db, 'SELECT COUNT(*) AS c FROM seller_follows WHERE seller_id = ?', [sellerId]);
    await db
      .prepare(
        `INSERT INTO seller_announcements (id, seller_id, title, body, kind, product_id, reach_count)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, sellerId, String(body.title || 'Annonce boutique'), String(body.body || ''), String(body.kind || 'announcement'), String(body.product_id || ''), Number(followers?.c || 0))
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/collections' && method === 'POST') {
    const id = String(body.id || `col_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    await db
      .prepare(
        `INSERT INTO seller_collections (id, seller_id, name, description, cover_url, product_ids_json, display_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, cover_url = excluded.cover_url, product_ids_json = excluded.product_ids_json, display_order = excluded.display_order`
      )
      .bind(id, sellerId, String(body.name || 'Collection'), String(body.description || ''), String(body.cover_url || ''), JSON.stringify(Array.isArray(body.product_ids) ? body.product_ids : []), Number(body.display_order || 0))
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  // ==========================================================================
  // 9. VIDÉOS (<= 60s / 7 JOURS) & LIVES COMMERCIAUX
  // ==========================================================================
  if (path === '/api/seller/media/videos' && method === 'POST') {
    const duration = Math.max(1, Math.min(60, parseInt(body.duration_sec || 30, 10)));
    if (Number(body.duration_sec || 0) > 60) {
      return errorResponse('Règle DKD : la durée maximale d’une vidéo commerciale est de 60 secondes.', 400, origin);
    }
    const id = String(body.id || `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    await db
      .prepare(
        `INSERT INTO seller_videos (id, seller_id, title, description, video_url, thumbnail_url, duration_sec, product_id, product_title, feed_expires_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, description = excluded.description, product_id = excluded.product_id, product_title = excluded.product_title`
      )
      .bind(
        id,
        sellerId,
        String(body.title || 'Vidéo produit'),
        String(body.description || ''),
        String(body.video_url || ''),
        String(body.thumbnail_url || ''),
        duration,
        String(body.product_id || ''),
        String(body.product_title || ''),
        expiresAt
      )
      .run();
    return jsonResponse({ success: true, id, feed_expires_at: expiresAt }, 201, origin);
  }

  if (path === '/api/seller/media/videos/delete' && method === 'POST') {
    await safeExec(db, 'DELETE FROM seller_videos WHERE id = ? AND seller_id = ?', [String(body.id || ''), sellerId]);
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/media/lives' && method === 'POST') {
    const id = String(body.id || `live_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    await db
      .prepare(
        `INSERT INTO seller_lives (id, seller_id, title, scheduled_at, status, product_ids_json, pinned_product_id, comments_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title, scheduled_at = excluded.scheduled_at, status = excluded.status,
           product_ids_json = excluded.product_ids_json, pinned_product_id = excluded.pinned_product_id,
           comments_json = excluded.comments_json`
      )
      .bind(
        id,
        sellerId,
        String(body.title || 'Live Shopping DKD'),
        String(body.scheduled_at || new Date().toISOString()),
        String(body.status || 'scheduled'),
        JSON.stringify(Array.isArray(body.product_ids) ? body.product_ids : []),
        String(body.pinned_product_id || ''),
        JSON.stringify(Array.isArray(body.comments) ? body.comments : [])
      )
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  // ==========================================================================
  // 10. PARAMÈTRES BOUTIQUE, MULTI-STORES, ÉQUIPE, SÉCURITÉ, WIDGETS, OBJECTIFS
  // ==========================================================================
  if (path === '/api/seller/settings/profile' && method === 'POST') {
    await db
      .prepare(
        `INSERT INTO shop_profiles (
          user_id, shop_name, shop_phone, shop_whatsapp, shop_avatar_url, shop_category,
          shop_description, shop_banner_url, address, country, city, email, hours_json,
          terms_of_sale, return_policy, theme_accent, featured_product_ids_json, promo_banner_text, display_order_mode, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id) DO UPDATE SET
          shop_name = excluded.shop_name,
          shop_phone = excluded.shop_phone,
          shop_whatsapp = excluded.shop_whatsapp,
          shop_avatar_url = CASE WHEN excluded.shop_avatar_url != '' THEN excluded.shop_avatar_url ELSE shop_profiles.shop_avatar_url END,
          shop_category = excluded.shop_category,
          shop_description = excluded.shop_description,
          shop_banner_url = CASE WHEN excluded.shop_banner_url != '' THEN excluded.shop_banner_url ELSE shop_profiles.shop_banner_url END,
          address = excluded.address,
          country = excluded.country,
          city = excluded.city,
          email = excluded.email,
          hours_json = excluded.hours_json,
          terms_of_sale = excluded.terms_of_sale,
          return_policy = excluded.return_policy,
          theme_accent = excluded.theme_accent,
          featured_product_ids_json = excluded.featured_product_ids_json,
          promo_banner_text = excluded.promo_banner_text,
          display_order_mode = excluded.display_order_mode,
          updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        sellerId,
        String(body.shop_name || 'Ma Boutique').trim(),
        String(body.shop_phone || ''),
        String(body.shop_whatsapp || ''),
        String(body.shop_avatar_url || ''),
        String(body.shop_category || 'Électronique'),
        String(body.shop_description || ''),
        String(body.shop_banner_url || ''),
        String(body.address || ''),
        String(body.country || "Côte d'Ivoire"),
        String(body.city || 'Abidjan'),
        String(body.email || ''),
        JSON.stringify(body.hours || {}),
        String(body.terms_of_sale || ''),
        String(body.return_policy || ''),
        String(body.theme_accent || '#f97316'),
        JSON.stringify(Array.isArray(body.featured_product_ids) ? body.featured_product_ids : []),
        String(body.promo_banner_text || ''),
        String(body.display_order_mode || 'newest')
      )
      .run();

    await logSellerAction(db, sellerId, 'Vendeur', 'Paramètres boutique mis à jour', String(body.shop_name || ''));
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/settings/stores' && method === 'POST') {
    const id = String(body.id || `store_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    const name = String(body.name || '').trim();
    if (!name) return errorResponse('Nom de la boutique requis.', 400, origin);
    await db
      .prepare(
        `INSERT INTO seller_stores (id, seller_id, name, category, description, logo_url, banner_url, phone, whatsapp, city, country, accent_color, is_primary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, category = excluded.category, description = excluded.description, accent_color = excluded.accent_color`
      )
      .bind(
        id,
        sellerId,
        name,
        String(body.category || 'Électronique'),
        String(body.description || ''),
        String(body.logo_url || ''),
        String(body.banner_url || ''),
        String(body.phone || ''),
        String(body.whatsapp || ''),
        String(body.city || 'Abidjan'),
        String(body.country || "Côte d'Ivoire"),
        String(body.accent_color || '#f97316'),
        body.is_primary ? 1 : 0
      )
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/settings/team' && method === 'POST') {
    const id = String(body.id || `emp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
    await db
      .prepare(
        `INSERT INTO seller_team_members (id, seller_id, name, email, role, permissions_json, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, role = excluded.role, permissions_json = excluded.permissions_json, status = excluded.status`
      )
      .bind(
        id,
        sellerId,
        String(body.name || 'Collaborateur'),
        String(body.email || ''),
        String(body.role || 'Gestionnaire commandes'),
        JSON.stringify(Array.isArray(body.permissions) ? body.permissions : ['orders', 'messages']),
        String(body.status || 'active')
      )
      .run();
    await logSellerAction(db, sellerId, 'Propriétaire', 'Membre d’équipe ajouté/modifié', `${body.name} (${body.role})`);
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/settings/team/delete' && method === 'POST') {
    await safeExec(db, 'DELETE FROM seller_team_members WHERE id = ? AND seller_id = ?', [String(body.id || ''), sellerId]);
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/settings/meta' && method === 'POST') {
    const existing = await safeFirst(db, 'SELECT * FROM seller_meta_settings WHERE seller_id = ?', [sellerId]);
    const loyalty = body.loyalty !== undefined ? JSON.stringify(body.loyalty) : (existing?.loyalty_json || '{}');
    const security = body.security !== undefined ? JSON.stringify(body.security) : (existing?.security_json || '{}');
    const widgets = body.dashboardWidgets !== undefined ? JSON.stringify(body.dashboardWidgets) : (existing?.dashboard_widgets_json || '[]');
    const goals = body.salesGoals !== undefined ? JSON.stringify(body.salesGoals) : (existing?.sales_goals_json || '{}');
    const abTests = body.abTests !== undefined ? JSON.stringify(body.abTests) : (existing?.ab_tests_json || '[]');
    const calendar = body.calendarEvents !== undefined ? JSON.stringify(body.calendarEvents) : (existing?.calendar_events_json || '[]');

    await db
      .prepare(
        `INSERT INTO seller_meta_settings (
          seller_id, loyalty_json, security_json, dashboard_widgets_json,
          sales_goals_json, ab_tests_json, calendar_events_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(seller_id) DO UPDATE SET
          loyalty_json = excluded.loyalty_json,
          security_json = excluded.security_json,
          dashboard_widgets_json = excluded.dashboard_widgets_json,
          sales_goals_json = excluded.sales_goals_json,
          ab_tests_json = excluded.ab_tests_json,
          calendar_events_json = excluded.calendar_events_json,
          updated_at = CURRENT_TIMESTAMP`
      )
      .bind(sellerId, loyalty, security, widgets, goals, abTests, calendar)
      .run();

    return jsonResponse({ success: true }, 200, origin);
  }

  return errorResponse('Route Seller Center introuvable.', 404, origin);
}
