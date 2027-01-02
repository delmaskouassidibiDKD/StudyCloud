/**
 * ============================================================================
 * LAVA PRESSING — SCHÉMA BASE DE DONNÉES CLOUDFLARE D1 (MULTI-TENANT STRICT)
 * ============================================================================
 * Toutes les données métier portent `tenant_id` avec index dédiés et contraintes
 * d'unicité par pressing. Tous les montants sont stockés en entiers FCFA (XOF).
 */

const initializedLavaPressingDbs = new WeakSet<object>();

export const DEFAULT_ORDER_STATUSES = [
  { key: 'received', label: 'Reçu', enabled: true },
  { key: 'pending', label: 'En attente', enabled: true },
  { key: 'washing', label: 'En lavage', enabled: true },
  { key: 'dry_cleaning', label: 'Nettoyage à sec', enabled: true },
  { key: 'drying', label: 'Séchage', enabled: true },
  { key: 'ironing', label: 'Repassage', enabled: true },
  { key: 'quality_check', label: 'Contrôle qualité', enabled: true },
  { key: 'ready', label: 'Prêt à récupérer', enabled: true },
  { key: 'partially_picked_up', label: 'Partiellement remis', enabled: true },
  { key: 'picked_up', label: 'Remis au client', enabled: true },
  { key: 'anomaly', label: 'En anomalie', enabled: true },
  { key: 'cancelled', label: 'Annulé', enabled: true },
] as const;

export const DEFAULT_TENANT_SETTINGS = {
  allow_partial_payments: true,
  allow_deferred_payments: true,
  allow_partial_pickups: true,
  enable_garment_tags: true,
  enable_qr_codes: true,
  enable_delivery: true,
  enable_boutique: true,
  enable_cash_sessions: true,
  enable_email_notifications: true,
  enable_whatsapp_button: true,
  payment_methods: [
    { key: 'cash', label: 'Espèces', is_digital: false, enabled: true },
    { key: 'orange_money', label: 'Orange Money', is_digital: true, enabled: true },
    { key: 'mtn_momo', label: 'MTN MoMo', is_digital: true, enabled: true },
    { key: 'moov_money', label: 'Moov Money', is_digital: true, enabled: true },
    { key: 'wave', label: 'Wave', is_digital: true, enabled: true },
    { key: 'card', label: 'Carte bancaire', is_digital: true, enabled: true },
    { key: 'bank_transfer', label: 'Virement bancaire', is_digital: true, enabled: true },
  ],
  workflow_steps: DEFAULT_ORDER_STATUSES,
  notification_templates: {
    order_created:
      'Bonjour {first_name}, votre dépôt a bien été enregistré chez {pressing_name}. Référence : {order_ref}. Date prévue de retrait : {expected_date}.',
    order_ready:
      'Bonjour {first_name}, votre commande {order_ref} est prête à être récupérée chez {pressing_name}. Montant restant : {balance} FCFA. Merci de votre confiance.',
    payment_received:
      'Bonjour {first_name}, nous avons bien reçu votre paiement de {amount} FCFA pour la commande {order_ref}. Solde restant : {balance} FCFA.',
    pickup_confirmed:
      'Bonjour {first_name}, le retrait de votre commande {order_ref} chez {pressing_name} est confirmé. À bientôt !',
    order_delayed:
      'Bonjour {first_name}, votre commande {order_ref} chez {pressing_name} connaît un léger retard. Nous vous prévenons dès qu’elle est prête.',
  },
  date_format: 'DD/MM/YYYY',
  timezone: 'Africa/Abidjan',
  language: 'fr',
};

export const INITIAL_GARMENT_CATEGORIES = [
  { name: 'Chemises', icon_key: 'shirt', default_price: 500, image_url: '/assets/lava-pressing/img-07-clothes-hangers.jpg' },
  { name: 'T-shirts', icon_key: 'shirt', default_price: 400, image_url: '/assets/lava-pressing/img-07-clothes-hangers.jpg' },
  { name: 'Pantalons', icon_key: 'layers', default_price: 700, image_url: '/assets/lava-pressing/img-06-ironing-pro.jpg' },
  { name: 'Jeans', icon_key: 'layers', default_price: 800, image_url: '/assets/lava-pressing/img-06-ironing-pro.jpg' },
  { name: 'Costumes', icon_key: 'briefcase', default_price: 2000, image_url: '/assets/lava-pressing/img-05-dry-cleaning.jpg' },
  { name: 'Vestes', icon_key: 'briefcase', default_price: 1500, image_url: '/assets/lava-pressing/img-05-dry-cleaning.jpg' },
  { name: 'Robes', icon_key: 'sparkles', default_price: 1500, image_url: '/assets/lava-pressing/img-07-clothes-hangers.jpg' },
  { name: 'Jupes', icon_key: 'sparkles', default_price: 700, image_url: '/assets/lava-pressing/img-07-clothes-hangers.jpg' },
  { name: 'Manteaux', icon_key: 'shield', default_price: 2500, image_url: '/assets/lava-pressing/img-05-dry-cleaning.jpg' },
  { name: 'Draps', icon_key: 'bed', default_price: 1500, image_url: '/assets/lava-pressing/img-03-folded-clothes.jpg' },
  { name: 'Couvertures', icon_key: 'bed', default_price: 2500, image_url: '/assets/lava-pressing/img-03-folded-clothes.jpg' },
  { name: 'Serviettes', icon_key: 'wind', default_price: 500, image_url: '/assets/lava-pressing/img-03-folded-clothes.jpg' },
  { name: 'Rideaux', icon_key: 'home', default_price: 2000, image_url: '/assets/lava-pressing/img-03-folded-clothes.jpg' },
  { name: 'Autres', icon_key: 'tag', default_price: 1000, image_url: '/assets/lava-pressing/img-08-laundry-basket.jpg' },
];

export const INITIAL_SERVICES = [
  {
    name: 'Lavage et repassage',
    description: 'Lavage complet, séchage contrôlé et repassage vapeur professionnel.',
    default_price_xof: 500,
    duration_hours: 48,
    conditions_text: 'Service standard recommandé pour chemises, pantalons et tenues du quotidien.',
    image_url: '/assets/lava-pressing/img-03-folded-clothes.jpg',
  },
  {
    name: 'Lavage simple',
    description: 'Nettoyage en machine professionnelle avec lessive hypoallergénique et pliage soigné.',
    default_price_xof: 400,
    duration_hours: 24,
    conditions_text: 'Sans repassage.',
    image_url: '/assets/lava-pressing/img-08-laundry-basket.jpg',
  },
  {
    name: 'Lavage délicat',
    description: 'Programme doux basse température pour textiles fragiles, soie, lin et dentelles.',
    default_price_xof: 1000,
    duration_hours: 48,
    conditions_text: 'Contrôle des étiquettes d’entretien inclus.',
    image_url: '/assets/lava-pressing/img-07-clothes-hangers.jpg',
  },
  {
    name: 'Nettoyage à sec',
    description: 'Traitement professionnel à sec pour costumes, vestes, manteaux et robes habillées.',
    default_price_xof: 2000,
    duration_hours: 72,
    conditions_text: 'Idéal pour les textiles ne supportant pas l’eau.',
    image_url: '/assets/lava-pressing/img-05-dry-cleaning.jpg',
  },
  {
    name: 'Repassage uniquement',
    description: 'Repassage vapeur haute précision sur table aspirante et mise sur cintre.',
    default_price_xof: 300,
    duration_hours: 24,
    conditions_text: 'Vêtements fournis propres.',
    image_url: '/assets/lava-pressing/img-06-ironing-pro.jpg',
  },
  {
    name: 'Détachage spécial',
    description: 'Traitement ciblé des taches tenaces (encre, graisse, vin, maquillage).',
    default_price_xof: 800,
    duration_hours: 48,
    conditions_text: 'Selon la nature du textile et l’ancienneté de la tache.',
    image_url: '/assets/lava-pressing/img-04-employee-pressing.jpg',
  },
  {
    name: 'Traitement express 24h',
    description: 'Prise en charge prioritaire avec restitution rapide sous 24 heures.',
    default_price_xof: 1500,
    duration_hours: 24,
    conditions_text: 'Sous réserve de dépôt avant 14h.',
    image_url: '/assets/lava-pressing/img-11-delivery-service.jpg',
  },
];

export function resolveDefaultGarmentImageUrl(name?: string | null, category?: string | null): string {
  const s = `${name || ''} ${category || ''}`.toLowerCase();
  if (s.includes('costume') || s.includes('veste') || s.includes('blazer') || s.includes('manteau')) {
    return '/assets/lava-pressing/img-05-dry-cleaning.jpg';
  }
  if (s.includes('chemise') || s.includes('polo') || s.includes('t-shirt') || s.includes('robe') || s.includes('jupe') || s.includes('boubou')) {
    return '/assets/lava-pressing/img-07-clothes-hangers.jpg';
  }
  if (s.includes('drap') || s.includes('couette') || s.includes('couverture') || s.includes('rideau') || s.includes('serviette') || s.includes('maison')) {
    return '/assets/lava-pressing/img-03-folded-clothes.jpg';
  }
  if (s.includes('pantalon') || s.includes('jean')) {
    return '/assets/lava-pressing/img-06-ironing-pro.jpg';
  }
  return '/assets/lava-pressing/img-08-laundry-basket.jpg';
}

export function resolveDefaultServiceImageUrl(name?: string | null): string {
  const s = String(name || '').toLowerCase();
  if (s.includes('sec') || s.includes('costume')) return '/assets/lava-pressing/img-05-dry-cleaning.jpg';
  if (s.includes('repassage') && !s.includes('lavage')) return '/assets/lava-pressing/img-06-ironing-pro.jpg';
  if (s.includes('délicat') || s.includes('delicat') || s.includes('soie')) return '/assets/lava-pressing/img-07-clothes-hangers.jpg';
  if (s.includes('détach') || s.includes('detach')) return '/assets/lava-pressing/img-04-employee-pressing.jpg';
  if (s.includes('express') || s.includes('24h') || s.includes('livr')) return '/assets/lava-pressing/img-11-delivery-service.jpg';
  if (s.includes('simple') || s.includes('pli')) return '/assets/lava-pressing/img-08-laundry-basket.jpg';
  return '/assets/lava-pressing/img-03-folded-clothes.jpg';
}

async function runQuiet(db: any, sql: string): Promise<void> {
  try {
    await db.prepare(sql).run();
  } catch (err: any) {
    const msg = String(err?.message || err || '').toLowerCase();
    if (!msg.includes('already exists') && !msg.includes('duplicate column')) {
      console.warn('[LavaPressing Schema Warning]:', err?.message || err);
    }
  }
}

export async function ensureLavaPressingSchema(db: any): Promise<void> {
  if (!db) return;
  if (initializedLavaPressingDbs.has(db)) return;

  const statements: string[] = [
    // 1. Tenants (Pressings)
    `CREATE TABLE IF NOT EXISTS lp_tenants (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT 'Lava Pressing',
      tagline TEXT DEFAULT 'Propre. Rapide. Fiable.',
      description TEXT DEFAULT 'Votre pressing professionnel : lavage, nettoyage à sec, repassage et entretien soigné de vos vêtements.',
      logo_url TEXT DEFAULT '',
      cover_url TEXT DEFAULT '/assets/lava-pressing/img-02-dashboard-hero.jpg',
      primary_color TEXT DEFAULT '#F97316',
      secondary_color TEXT DEFAULT '#111827',
      accent_color TEXT DEFAULT '#FB923C',
      client_bg_color TEXT DEFAULT '#F8FAFC',
      phone TEXT DEFAULT '',
      whatsapp TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      commune TEXT DEFAULT '',
      opening_hours TEXT DEFAULT 'Lun - Sam : 07h30 - 19h30',
      currency TEXT DEFAULT 'FCFA',
      order_prefix TEXT DEFAULT 'LP',
      default_turnaround_hours INTEGER DEFAULT 48,
      receipt_footer TEXT DEFAULT 'Merci de votre confiance. Les vêtements non retirés après 60 jours ne sont plus garantis.',
      settings_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active',
      suspension_reason TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_tenants_owner ON lp_tenants(owner_user_id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_tenants_slug ON lp_tenants(slug)`,

    // 2. Employés & Permissions RBAC
    `CREATE TABLE IF NOT EXISTS lp_employees (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      studycloud_user_id TEXT DEFAULT '',
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      job_title TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'receptionist',
      login_identifier TEXT NOT NULL,
      password_hash TEXT NOT NULL DEFAULT '',
      permissions_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active',
      hired_at TEXT DEFAULT '',
      last_login_at TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_emp_tenant_login ON lp_employees(tenant_id, login_identifier)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_emp_tenant ON lp_employees(tenant_id, status)`,

    // 3. Sessions (Employés & Clients)
    `CREATE TABLE IF NOT EXISTS lp_sessions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      actor_type TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER DEFAULT NULL,
      ip TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_sessions_actor ON lp_sessions(tenant_id, actor_type, actor_id)`,

    // 4. Rate-limiting anti brute-force
    `CREATE TABLE IF NOT EXISTS lp_auth_rate_limits (
      rate_key TEXT PRIMARY KEY,
      fail_count INTEGER DEFAULT 0,
      locked_until_ms INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,

    // 5. Journal d'activité (append-only)
    `CREATE TABLE IF NOT EXISTS lp_activity_logs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      actor_type TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT DEFAULT '',
      target_id TEXT DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_logs_tenant ON lp_activity_logs(tenant_id, created_at DESC)`,

    // 6. Clients
    `CREATE TABLE IF NOT EXISTS lp_customers (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      customer_code TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL,
      secondary_phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      commune TEXT DEFAULT '',
      quartier TEXT DEFAULT '',
      address TEXT DEFAULT '',
      birth_date TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      notification_consent INTEGER DEFAULT 1,
      notification_channels_json TEXT DEFAULT '{"internal":true,"email":true,"whatsapp":true,"sms":false}',
      registration_mode TEXT DEFAULT 'assisted',
      status TEXT NOT NULL DEFAULT 'active',
      account_status TEXT NOT NULL DEFAULT 'pending_activation',
      password_hash TEXT DEFAULT '',
      last_visit_at TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_cust_tenant_phone ON lp_customers(tenant_id, phone_normalized)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_cust_tenant_code ON lp_customers(tenant_id, customer_code)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_cust_tenant_status ON lp_customers(tenant_id, status)`,

    // 7. Liens d'activation client à usage unique & durée limitée
    `CREATE TABLE IF NOT EXISTS lp_customer_activation_tokens (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      used_at INTEGER DEFAULT NULL,
      created_by TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_act_customer ON lp_customer_activation_tokens(tenant_id, customer_id)`,

    // 8. QR Codes clients opaques (zéro donnée personnelle en clair)
    `CREATE TABLE IF NOT EXISTS lp_customer_qr_codes (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      qr_token TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      revoked_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_qr_customer ON lp_customer_qr_codes(tenant_id, customer_id, is_active)`,

    // 9. Catégories de vêtements
    `CREATE TABLE IF NOT EXISTS lp_garment_categories (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      icon_key TEXT DEFAULT 'shirt',
      sort_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_gcat_tenant ON lp_garment_categories(tenant_id, sort_order)`,

    // 10. Catalogue des vêtements
    `CREATE TABLE IF NOT EXISTS lp_garments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      default_price_xof INTEGER NOT NULL DEFAULT 500,
      allowed_service_ids_json TEXT DEFAULT '[]',
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_garments_tenant ON lp_garments(tenant_id, category_id, is_active)`,

    // 11. Services configurables
    `CREATE TABLE IF NOT EXISTS lp_services (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      default_price_xof INTEGER NOT NULL DEFAULT 500,
      duration_hours INTEGER DEFAULT 48,
      conditions_text TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_services_tenant ON lp_services(tenant_id, sort_order)`,

    // 12. Matrice tarifs par vêtement × service
    `CREATE TABLE IF NOT EXISTS lp_garment_service_prices (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      garment_id TEXT NOT NULL,
      service_id TEXT NOT NULL,
      price_xof INTEGER NOT NULL DEFAULT 500,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_gsp_unique ON lp_garment_service_prices(tenant_id, garment_id, service_id)`,

    // 13. Commandes & dépôts
    `CREATE TABLE IF NOT EXISTS lp_orders (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      order_ref TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'received',
      priority TEXT NOT NULL DEFAULT 'normal',
      fulfillment_mode TEXT NOT NULL DEFAULT 'pickup',
      deposited_at TEXT DEFAULT CURRENT_TIMESTAMP,
      expected_ready_at TEXT DEFAULT '',
      ready_at TEXT DEFAULT NULL,
      picked_up_at TEXT DEFAULT NULL,
      subtotal_xof INTEGER NOT NULL DEFAULT 0,
      extra_fees_xof INTEGER NOT NULL DEFAULT 0,
      discount_xof INTEGER NOT NULL DEFAULT 0,
      total_xof INTEGER NOT NULL DEFAULT 0,
      paid_xof INTEGER NOT NULL DEFAULT 0,
      refunded_xof INTEGER NOT NULL DEFAULT 0,
      balance_xof INTEGER NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      items_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      cancel_reason TEXT DEFAULT '',
      cancelled_at TEXT DEFAULT NULL,
      created_by_id TEXT DEFAULT '',
      created_by_name TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_orders_ref ON lp_orders(tenant_id, order_ref)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_orders_customer ON lp_orders(tenant_id, customer_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_orders_status ON lp_orders(tenant_id, status, expected_ready_at)`,

    // 14. Articles déposés dans chaque commande (snapshot des tarifs + suivi individuel)
    `CREATE TABLE IF NOT EXISTS lp_order_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      item_tag_code TEXT NOT NULL,
      garment_id TEXT DEFAULT '',
      garment_name TEXT NOT NULL,
      service_id TEXT DEFAULT '',
      service_name TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price_xof INTEGER NOT NULL DEFAULT 0,
      line_total_xof INTEGER NOT NULL DEFAULT 0,
      color TEXT DEFAULT '',
      brand TEXT DEFAULT '',
      description TEXT DEFAULT '',
      defects TEXT DEFAULT '',
      stains TEXT DEFAULT '',
      accessories TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      special_instructions TEXT DEFAULT '',
      item_status TEXT NOT NULL DEFAULT 'received',
      picked_up_qty INTEGER NOT NULL DEFAULT 0,
      picked_up_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_oitems_tag ON lp_order_items(tenant_id, item_tag_code)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_oitems_order ON lp_order_items(tenant_id, order_id)`,

    // 15. Historique des transitions de statut
    `CREATE TABLE IF NOT EXISTS lp_order_status_history (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      old_status TEXT DEFAULT '',
      new_status TEXT NOT NULL,
      actor_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      comment TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_osh_order ON lp_order_status_history(tenant_id, order_id, created_at DESC)`,

    // 16. Contrôle qualité avant passage à Prêt
    `CREATE TABLE IF NOT EXISTS lp_quality_checks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      all_items_present INTEGER NOT NULL DEFAULT 1,
      no_residual_stains INTEGER NOT NULL DEFAULT 1,
      ironing_ok INTEGER NOT NULL DEFAULT 1,
      folding_ok INTEGER NOT NULL DEFAULT 1,
      tags_verified INTEGER NOT NULL DEFAULT 1,
      notes TEXT DEFAULT '',
      checked_by_id TEXT DEFAULT '',
      checked_by_name TEXT DEFAULT '',
      checked_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_qc_order ON lp_quality_checks(tenant_id, order_id)`,

    // 17. Paiements (transactions distinctes avec clé d'idempotence)
    `CREATE TABLE IF NOT EXISTS lp_payments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      payment_ref TEXT NOT NULL,
      idempotency_key TEXT DEFAULT NULL,
      customer_id TEXT DEFAULT '',
      order_id TEXT DEFAULT '',
      shop_sale_id TEXT DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'pressing',
      amount_xof INTEGER NOT NULL,
      method TEXT NOT NULL DEFAULT 'cash',
      is_digital INTEGER NOT NULL DEFAULT 0,
      external_ref TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'confirmed',
      cashier_id TEXT DEFAULT '',
      cashier_name TEXT DEFAULT '',
      cash_session_id TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_pay_ref ON lp_payments(tenant_id, payment_ref)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_pay_idemp ON lp_payments(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS idx_lp_pay_order ON lp_payments(tenant_id, order_id)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_pay_date ON lp_payments(tenant_id, created_at DESC)`,

    // 18. Remboursements tracés
    `CREATE TABLE IF NOT EXISTS lp_refunds (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      refund_ref TEXT NOT NULL,
      payment_id TEXT DEFAULT '',
      order_id TEXT NOT NULL,
      customer_id TEXT DEFAULT '',
      amount_xof INTEGER NOT NULL,
      method TEXT NOT NULL DEFAULT 'cash',
      reason TEXT NOT NULL,
      actor_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      cash_session_id TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_refunds_order ON lp_refunds(tenant_id, order_id)`,

    // 19. Factures & reçus numérotés
    `CREATE TABLE IF NOT EXISTS lp_invoices (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      invoice_number TEXT NOT NULL,
      invoice_type TEXT NOT NULL DEFAULT 'order',
      order_id TEXT DEFAULT '',
      shop_sale_id TEXT DEFAULT '',
      customer_id TEXT DEFAULT '',
      total_xof INTEGER NOT NULL DEFAULT 0,
      paid_xof INTEGER NOT NULL DEFAULT 0,
      balance_xof INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_inv_num ON lp_invoices(tenant_id, invoice_number)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_inv_cust ON lp_invoices(tenant_id, customer_id, created_at DESC)`,

    // 20. Fournisseurs
    `CREATE TABLE IF NOT EXISTS lp_suppliers (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_suppliers_tenant ON lp_suppliers(tenant_id)`,

    // 21. Produits boutique & Consommables pressing (stocks)
    `CREATE TABLE IF NOT EXISTS lp_products (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Vêtements',
      item_kind TEXT NOT NULL DEFAULT 'boutique',
      image_url TEXT DEFAULT '',
      description TEXT DEFAULT '',
      purchase_price_xof INTEGER NOT NULL DEFAULT 0,
      sale_price_xof INTEGER NOT NULL DEFAULT 0,
      stock_qty INTEGER NOT NULL DEFAULT 0,
      alert_threshold INTEGER NOT NULL DEFAULT 5,
      unit_label TEXT DEFAULT 'unité',
      supplier_id TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_prod_sku ON lp_products(tenant_id, sku)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_prod_kind ON lp_products(tenant_id, item_kind, is_active)`,

    // 22. Ventes boutique
    `CREATE TABLE IF NOT EXISTS lp_shop_sales (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      sale_ref TEXT NOT NULL,
      customer_id TEXT DEFAULT '',
      customer_name TEXT DEFAULT 'Client comptoir',
      subtotal_xof INTEGER NOT NULL DEFAULT 0,
      discount_xof INTEGER NOT NULL DEFAULT 0,
      total_xof INTEGER NOT NULL DEFAULT 0,
      cost_total_xof INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      external_ref TEXT DEFAULT '',
      cashier_id TEXT DEFAULT '',
      cashier_name TEXT DEFAULT '',
      cash_session_id TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_sales_ref ON lp_shop_sales(tenant_id, sale_ref)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_sales_date ON lp_shop_sales(tenant_id, created_at DESC)`,

    // 23. Lignes de vente boutique
    `CREATE TABLE IF NOT EXISTS lp_shop_sale_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      sale_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      purchase_price_xof INTEGER NOT NULL DEFAULT 0,
      unit_price_xof INTEGER NOT NULL DEFAULT 0,
      line_total_xof INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_sitems_sale ON lp_shop_sale_items(tenant_id, sale_id)`,

    // 24. Mouvements de stock
    `CREATE TABLE IF NOT EXISTS lp_stock_movements (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      quantity_delta INTEGER NOT NULL,
      previous_qty INTEGER NOT NULL DEFAULT 0,
      new_qty INTEGER NOT NULL DEFAULT 0,
      unit_cost_xof INTEGER NOT NULL DEFAULT 0,
      reason TEXT DEFAULT '',
      reference_id TEXT DEFAULT '',
      actor_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_smov_prod ON lp_stock_movements(tenant_id, product_id, created_at DESC)`,

    // 25. Dépenses
    `CREATE TABLE IF NOT EXISTS lp_expenses (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      category TEXT NOT NULL,
      amount_xof INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      description TEXT DEFAULT '',
      receipt_url TEXT DEFAULT '',
      actor_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      cash_session_id TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_exp_tenant ON lp_expenses(tenant_id, expense_date DESC)`,

    // 26. Livraisons
    `CREATE TABLE IF NOT EXISTS lp_deliveries (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      fee_xof INTEGER NOT NULL DEFAULT 0,
      scheduled_at TEXT DEFAULT '',
      driver_employee_id TEXT DEFAULT '',
      driver_name TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'to_prepare',
      proof_note TEXT DEFAULT '',
      proof_photo_url TEXT DEFAULT '',
      delivered_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_deliv_tenant ON lp_deliveries(tenant_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_deliv_driver ON lp_deliveries(tenant_id, driver_employee_id)`,

    // 27. Notifications & historique anti-doublon
    `CREATE TABLE IF NOT EXISTS lp_notifications (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      order_id TEXT DEFAULT '',
      event_type TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'internal',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      dedup_key TEXT DEFAULT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'sent',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_notif_dedup ON lp_notifications(tenant_id, dedup_key) WHERE dedup_key IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS idx_lp_notif_cust ON lp_notifications(tenant_id, customer_id, created_at DESC)`,

    // 28. Sessions de caisse & clôture journalière
    `CREATE TABLE IF NOT EXISTS lp_cash_sessions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      cashier_id TEXT NOT NULL,
      cashier_name TEXT NOT NULL DEFAULT '',
      opening_float_xof INTEGER NOT NULL DEFAULT 0,
      cash_in_xof INTEGER NOT NULL DEFAULT 0,
      cash_out_xof INTEGER NOT NULL DEFAULT 0,
      cash_payments_xof INTEGER NOT NULL DEFAULT 0,
      digital_payments_xof INTEGER NOT NULL DEFAULT 0,
      refunds_cash_xof INTEGER NOT NULL DEFAULT 0,
      theoretical_cash_xof INTEGER NOT NULL DEFAULT 0,
      counted_cash_xof INTEGER DEFAULT NULL,
      discrepancy_xof INTEGER DEFAULT NULL,
      discrepancy_note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      opened_at TEXT DEFAULT CURRENT_TIMESTAMP,
      closed_at TEXT DEFAULT NULL,
      validated_by TEXT DEFAULT '',
      validated_at TEXT DEFAULT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_cash_tenant ON lp_cash_sessions(tenant_id, status, opened_at DESC)`,

    // 29. Mouvements de caisse manuels (entrées / sorties autorisées)
    `CREATE TABLE IF NOT EXISTS lp_cash_movements (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      cash_session_id TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      amount_xof INTEGER NOT NULL,
      reason TEXT NOT NULL,
      actor_id TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_cmov_session ON lp_cash_movements(tenant_id, cash_session_id)`,
    // 30. Messagerie directe client <-> pressing (discussions type WhatsApp)
    `CREATE TABLE IF NOT EXISTS lp_messages (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      order_id TEXT DEFAULT '',
      order_ref TEXT DEFAULT '',
      sender_type TEXT NOT NULL,
      sender_id TEXT DEFAULT '',
      sender_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      is_read_by_client INTEGER NOT NULL DEFAULT 0,
      is_read_by_staff INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_msg_tenant_cust ON lp_messages(tenant_id, customer_id, created_at ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_msg_staff_unread ON lp_messages(tenant_id, is_read_by_staff, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_lp_msg_client_unread ON lp_messages(tenant_id, customer_id, is_read_by_client)`,
    // 31. Adresses enregistrées, favoris, panier/préférences et jetons de transition client
    `CREATE TABLE IF NOT EXISTS lp_client_addresses (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'Domicile',
      recipient_name TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      commune TEXT DEFAULT '',
      quartier TEXT DEFAULT '',
      landmark TEXT DEFAULT '',
      details TEXT DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_lp_caddr_owner ON lp_client_addresses(owner_key, is_default DESC, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS lp_client_favorites (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      item_type TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_cfav_unique ON lp_client_favorites(owner_key, item_type, tenant_id, item_id)`,
    `CREATE TABLE IF NOT EXISTS lp_client_state (
      owner_key TEXT PRIMARY KEY,
      cart_json TEXT DEFAULT '{}',
      preferences_json TEXT DEFAULT '{}',
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS lp_handoff_tokens (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      tenant_id TEXT DEFAULT '',
      actor_id TEXT DEFAULT '',
      payload_json TEXT DEFAULT '{}',
      expires_at INTEGER NOT NULL,
      used_at INTEGER DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `ALTER TABLE lp_orders ADD COLUMN deposit_photos_json TEXT DEFAULT '[]'`,
    `ALTER TABLE lp_orders ADD COLUMN pickup_address TEXT DEFAULT ''`,
    `ALTER TABLE lp_orders ADD COLUMN delivery_address TEXT DEFAULT ''`,
    `ALTER TABLE lp_orders ADD COLUMN contact_phone TEXT DEFAULT ''`,
    `ALTER TABLE lp_orders ADD COLUMN scheduled_pickup_at TEXT DEFAULT ''`,
    `ALTER TABLE lp_orders ADD COLUMN price_revision_status TEXT DEFAULT ''`,
    `ALTER TABLE lp_orders ADD COLUMN revised_total_xof INTEGER DEFAULT NULL`,
    `ALTER TABLE lp_orders ADD COLUMN price_revision_note TEXT DEFAULT ''`,
    `ALTER TABLE lp_services ADD COLUMN image_url TEXT DEFAULT ''`,
    `ALTER TABLE lp_products ADD COLUMN compare_at_price_xof INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE lp_shop_sales ADD COLUMN order_status TEXT NOT NULL DEFAULT 'confirmed'`,
    `ALTER TABLE lp_shop_sales ADD COLUMN fulfillment_mode TEXT NOT NULL DEFAULT 'pickup'`,
    `ALTER TABLE lp_shop_sales ADD COLUMN delivery_address TEXT DEFAULT ''`,
  ];

  for (const sql of statements) {
    await runQuiet(db, sql);
  }

  initializedLavaPressingDbs.add(db);
}

/**
 * Charge le catalogue standard (catégories, vêtements avec leurs photos par défaut,
 * services avec leurs photos par défaut) à la demande explicite du gérant.
 * Ne détruit aucune donnée existante : complète uniquement les éléments manquants
 * et rattache les photos par défaut aux éléments encore sans image.
 */
export async function seedInitialCatalogForTenant(
  db: any,
  tenantId: string
): Promise<{ addedCategories: number; addedGarments: number; addedServices: number; updatedPhotos: number }> {
  let addedCategories = 0;
  let addedGarments = 0;
  let addedServices = 0;
  let updatedPhotos = 0;

  const [catsRes, garsRes, svcsRes] = await Promise.all([
    db.prepare('SELECT id, name FROM lp_garment_categories WHERE tenant_id = ?').bind(tenantId).all().catch(() => ({ results: [] })),
    db.prepare('SELECT id, name, category_id, image_url FROM lp_garments WHERE tenant_id = ?').bind(tenantId).all().catch(() => ({ results: [] })),
    db.prepare('SELECT id, name, image_url FROM lp_services WHERE tenant_id = ?').bind(tenantId).all().catch(() => ({ results: [] })),
  ]);

  const catByName = new Map<string, string>();
  const catNameById = new Map<string, string>();
  for (const row of catsRes?.results || []) {
    catByName.set(String(row.name || '').trim().toLowerCase(), String(row.id));
    catNameById.set(String(row.id), String(row.name || ''));
  }

  const garByName = new Map<string, any>();
  for (const row of garsRes?.results || []) {
    garByName.set(String(row.name || '').trim().toLowerCase(), row);
    // Complète la photo par défaut si le vêtement existant n'a encore aucune image
    if (!String(row.image_url || '').trim()) {
      const catName = catNameById.get(String(row.category_id || '')) || '';
      const defImg = resolveDefaultGarmentImageUrl(row.name, catName);
      await db
        .prepare('UPDATE lp_garments SET image_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
        .bind(defImg, row.id, tenantId)
        .run()
        .catch(() => {});
      updatedPhotos++;
    }
  }

  for (let i = 0; i < INITIAL_GARMENT_CATEGORIES.length; i++) {
    const c = INITIAL_GARMENT_CATEGORIES[i];
    let catId = catByName.get(c.name.toLowerCase());
    if (!catId) {
      catId = `lpcat_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await db
        .prepare(
          `INSERT INTO lp_garment_categories (id, tenant_id, name, icon_key, sort_order, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        )
        .bind(catId, tenantId, c.name, c.icon_key, i + 1)
        .run();
      catByName.set(c.name.toLowerCase(), catId);
      addedCategories++;
    }

    const singularName =
      c.name.endsWith('s') && c.name !== 'Jeans' && c.name !== 'Autres' ? c.name.slice(0, -1) : c.name;
    if (!garByName.has(singularName.toLowerCase())) {
      const garmentId = `lpgar_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await db
        .prepare(
          `INSERT INTO lp_garments (id, tenant_id, category_id, name, description, image_url, default_price_xof, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .bind(
          garmentId,
          tenantId,
          catId,
          singularName,
          `Entretien professionnel — ${c.name}`,
          c.image_url,
          c.default_price,
          i + 1
        )
        .run();
      garByName.set(singularName.toLowerCase(), { id: garmentId, name: singularName });
      addedGarments++;
    }
  }

  const svcByName = new Map<string, any>();
  for (const row of svcsRes?.results || []) {
    svcByName.set(String(row.name || '').trim().toLowerCase(), row);
    if (!String(row.image_url || '').trim()) {
      const defImg = resolveDefaultServiceImageUrl(row.name);
      await db
        .prepare('UPDATE lp_services SET image_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
        .bind(defImg, row.id, tenantId)
        .run()
        .catch(() => {});
      updatedPhotos++;
    }
  }

  for (let i = 0; i < INITIAL_SERVICES.length; i++) {
    const s = INITIAL_SERVICES[i];
    if (!svcByName.has(s.name.toLowerCase())) {
      const svcId = `lpsvc_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await db
        .prepare(
          `INSERT INTO lp_services (id, tenant_id, name, description, image_url, default_price_xof, duration_hours, conditions_text, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .bind(svcId, tenantId, s.name, s.description, s.image_url, s.default_price_xof, s.duration_hours, s.conditions_text, i + 1)
        .run();
      svcByName.set(s.name.toLowerCase(), { id: svcId, name: s.name });
      addedServices++;
    }
  }

  return { addedCategories, addedGarments, addedServices, updatedPhotos };
}

/**
 * Calcule le stockage utilisé par Lava Pressing (D1 + R2) pour le compte StudyCloud propriétaire.
 */
export async function computeLavaPressingStorageForOwner(
  db: any,
  ownerUserId: string
): Promise<{ d1Bytes: number; r2Bytes: number; filesCount: number; rowsCount: number }> {
  if (!db || !ownerUserId) return { d1Bytes: 0, r2Bytes: 0, filesCount: 0, rowsCount: 0 };
  try {
    const tenants = await db
      .prepare('SELECT id FROM lp_tenants WHERE owner_user_id = ?')
      .bind(ownerUserId)
      .all()
      .catch(() => ({ results: [] }));
    const tenantIds = (tenants?.results || []).map((t: any) => String(t.id));
    if (tenantIds.length === 0) return { d1Bytes: 0, r2Bytes: 0, filesCount: 0, rowsCount: 0 };

    const placeholders = tenantIds.map(() => '?').join(',');
    const countTables = [
      'lp_customers',
      'lp_orders',
      'lp_order_items',
      'lp_payments',
      'lp_products',
      'lp_shop_sales',
      'lp_expenses',
      'lp_notifications',
      'lp_activity_logs',
    ];
    let totalRows = tenantIds.length;
    for (const tbl of countTables) {
      const r = await db
        .prepare(`SELECT COUNT(*) as cnt FROM ${tbl} WHERE tenant_id IN (${placeholders})`)
        .bind(...tenantIds)
        .first()
        .catch(() => ({ cnt: 0 }));
      totalRows += Number(r?.cnt || 0);
    }
    return {
      d1Bytes: totalRows * 384,
      r2Bytes: 0,
      filesCount: 0,
      rowsCount: totalRows,
    };
  } catch {
    return { d1Bytes: 0, r2Bytes: 0, filesCount: 0, rowsCount: 0 };
  }
}
