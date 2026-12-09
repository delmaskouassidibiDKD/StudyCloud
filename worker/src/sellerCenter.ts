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

import { FULL_MARKETPLACE_TAXONOMY } from './marketplaceTaxonomy';
import {
  AD_CURRENCY_RATES_FROM_XOF,
  buildSellerAdsDashboardPayload,
  cleanAdText,
  computeAdExtraProductSurcharge,
  debitSellerAdWalletForCampaign,
  ensureSellerAdWallet,
  ensureStudyMarketAdTables,
  ensureStudyMarketAppSeeded,
  readAdGlobalConfig,
  refundUnusedCampaignBudget,
  sanitizeAdImageUrl,
  syncProductBoostFlagsForSeller,
  syncSellerFlashSaleProducts,
  syncWalletReservedBalance,
} from './adEngine';

export interface SellerCenterContext {
  db: any;
  bucket: any;
  rawEnv: Record<string, any>;
  origin: string;
  getAuthUser: (request: Request, env: any) => Promise<any>;
  extractUserId: (request: Request, env: any, body?: any) => Promise<string | null>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  checkStorageQuota?: (userId: string, incomingBytes?: number) => Promise<{
    allowed: boolean;
    error?: string;
    totalAllowedMb?: number;
    totalUsedMb?: number;
    remainingBytes?: number;
  }>;
  recalculateUserStorage?: (userId: string) => Promise<any>;
  waitUntil?: (promise: Promise<any>) => void;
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
  if (imgs.length >= 3) score += 24;
  else if (imgs.length >= 1) {
    score += 14;
    tips.push('Ajoutez au moins 3 photos nettes pour augmenter les ventes.');
  } else {
    tips.push('Ajoutez des photos nettes du produit.');
  }

  const titleLen = String(p.title || '').trim().length;
  if (titleLen >= 12) score += 14;
  else tips.push('Rédigez un titre plus descriptif (au moins 12 caractères).');

  const descLen = String(p.description || '').trim().length;
  if (descLen >= 100) score += 20;
  else if (descLen >= 35) {
    score += 11;
    tips.push('Enrichissez la description (bénéfices, matériaux, utilisation — min. 100 caractères).');
  } else {
    tips.push('Ajoutez une description détaillée du produit.');
  }

  if (parsePriceNumber(p.price) > 0) score += 12;
  else tips.push('Renseignez un prix de vente valide.');

  const dims = parseJsonSafe<Record<string, any>>(p.dimensions_json, {});
  const specs = parseJsonSafe<any[]>(p.custom_specs_json, []);
  const hasDimVal = Object.entries(dims).some(([k, v]) => k !== '_units' && String(v || '').trim() !== '');
  if (hasDimVal || specs.length > 0) score += 12;
  else tips.push('Optionnel : ajoutez les dimensions ou caractéristiques techniques.');

  if (Number(p.stock_qty ?? 0) > 0) score += 10;
  else tips.push('Mettez à jour le stock disponible (actuellement en rupture).');

  if (String(p.sku || '').trim().length > 0) score += 3;

  if (String(p.video_url || '').trim().length > 0) score += 5;
  else tips.push('Optionnel : ajoutez une courte vidéo de démonstration (max 60s).');

  return { score: Math.min(100, score), tips };
}

export const DEFAULT_MARKETPLACE_CATEGORIES: {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  subcategories: string[];
  smart_profile: string;
  display_order: number;
}[] = [
  {
    id: 'mcat_fournitures',
    slug: 'fournitures-scolaire',
    name: 'Fournitures & Scolaire',
    description: 'Calculatrices, règles, géométrie, cahiers, stylos',
    icon: '📐',
    subcategories: ['Calculatrices', 'Instruments géométriques', 'Cahiers & Blocs', 'Stylos & Trousses', 'Matériel de bureau'],
    smart_profile: 'Fournitures',
    display_order: 1,
  },
  {
    id: 'mcat_livres',
    slug: 'livres-documents-pdf',
    name: 'Livres & Documents PDF',
    description: 'Cours, annales, fascicules, manuels, e-books',
    icon: '📚',
    subcategories: ['Livres imprimés', 'Fascicules & Annales', 'Documents PDF / Numériques', 'Manuels universitaires'],
    smart_profile: 'Livres',
    display_order: 2,
  },
  {
    id: 'mcat_electronique',
    slug: 'electronique-tech',
    name: 'Électronique & Tech',
    description: 'Casques, gadgets, montres, chargeurs, accessoires tech',
    icon: '🎧',
    subcategories: ['Audio & Casques', 'Accessoires & Câbles', 'Montres connectées', 'Gadgets & High-Tech'],
    smart_profile: 'Électronique',
    display_order: 3,
  },
  {
    id: 'mcat_informatique',
    slug: 'informatique-pc',
    name: 'Informatique & PC',
    description: 'Ordinateurs portables, souris, claviers, SSD, imprimantes',
    icon: '💻',
    subcategories: ['Ordinateurs portables', 'Souris & Claviers', 'Stockage & SSD / USB', 'Imprimantes & Écrans'],
    smart_profile: 'Électronique',
    display_order: 4,
  },
  {
    id: 'mcat_telephones',
    slug: 'telephones-audio',
    name: 'Téléphones & Audio',
    description: 'Smartphones, écouteurs Bluetooth, powerbanks, coques',
    icon: '📱',
    subcategories: ['Smartphones', 'Écouteurs Bluetooth', 'Powerbanks & Chargeurs', 'Coques & Protections'],
    smart_profile: 'Électronique',
    display_order: 5,
  },
  {
    id: 'mcat_mode',
    slug: 'mode-vetements',
    name: 'Mode & Vêtements',
    description: 'T-shirts, chemises, robes, pantalons, tenues campus',
    icon: '👕',
    subcategories: ['T-shirts & Chemises', 'Pantalons & Jeans', 'Robes & Ensembles', 'Vestes & Pulls', 'Tenues traditionnelles'],
    smart_profile: 'Vêtements',
    display_order: 6,
  },
  {
    id: 'mcat_chaussures',
    slug: 'chaussures',
    name: 'Chaussures',
    description: 'Baskets, sneakers, chaussures habillées, sandales',
    icon: '👟',
    subcategories: ['Baskets & Sneakers', 'Chaussures habillées', 'Sandales & Claquettes', 'Bottes'],
    smart_profile: 'Chaussures',
    display_order: 7,
  },
  {
    id: 'mcat_cosmetiques',
    slug: 'cosmetiques-beaute',
    name: 'Cosmétiques & Beauté',
    description: 'Parfums, crèmes, soins visage/corps, cheveux, maquillage',
    icon: '💄',
    subcategories: ['Soins visage & corps', 'Parfums', 'Cheveux', 'Maquillage & Hygiène'],
    smart_profile: 'Cosmétiques',
    display_order: 8,
  },
  {
    id: 'mcat_bagages',
    slug: 'sacs-bagages',
    name: 'Sacs & Bagages',
    description: 'Sacs à dos, sacoches PC, cartables, pochettes, valises',
    icon: '🎒',
    subcategories: ['Sacs à dos', 'Sacoches ordinateur', 'Sacs à main', 'Valises & Voyages'],
    smart_profile: 'Sacs',
    display_order: 9,
  },
  {
    id: 'mcat_maison',
    slug: 'maison-bureau',
    name: 'Maison & Bureau',
    description: 'Lampes, bureaux, chaises, rangement, électroménager',
    icon: '🪑',
    subcategories: ['Bureaux & Chaises', 'Lampes & Éclairage', 'Rangement', 'Petit électroménager'],
    smart_profile: 'Meubles',
    display_order: 10,
  },
  {
    id: 'mcat_formations',
    slug: 'formations-cours',
    name: 'Formations & Cours',
    description: 'Cours particuliers, coaching, ateliers, formations en ligne',
    icon: '🎓',
    subcategories: ['Cours particuliers', 'Formations vidéo', 'Coaching & Prépa examens', 'Ateliers pratiques'],
    smart_profile: 'Services',
    display_order: 11,
  },
  {
    id: 'mcat_services',
    slug: 'services-campus',
    name: 'Services',
    description: 'Impression, reliure, rédaction, saisie, réparation, livraison',
    icon: '🛠️',
    subcategories: ['Impression & Reliure', 'Rédaction & Traduction', 'Réparation & Maintenance', 'Livraison & Courses'],
    smart_profile: 'Services',
    display_order: 12,
  },
  {
    id: 'mcat_sport',
    slug: 'sport-bien-etre',
    name: 'Sport & Bien-être',
    description: 'Équipements sportifs, maillots, fitness, santé',
    icon: '⚽',
    subcategories: ['Fitness & Musculation', 'Maillots & Tenues sport', 'Accessoires sport', 'Bien-être'],
    smart_profile: 'Sport',
    display_order: 13,
  },
  {
    id: 'mcat_alimentation',
    slug: 'alimentation',
    name: 'Alimentation',
    description: 'Snacks, boissons, jus naturels, pâtisserie, produits bio',
    icon: '🍎',
    subcategories: ['Épicerie & Snacks', 'Boissons & Jus', 'Pâtisserie', 'Produits frais & Bio'],
    smart_profile: 'Alimentation',
    display_order: 14,
  },
];

export async function ensureMarketplaceCategoriesSeeded(db: any): Promise<any[]> {
  await safeExec(
    db,
    `CREATE TABLE IF NOT EXISTS marketplace_categories (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      short_label TEXT DEFAULT '',
      description TEXT DEFAULT '',
      icon TEXT DEFAULT '📦',
      logo_url TEXT DEFAULT '',
      subcategories_json TEXT DEFAULT '[]',
      smart_profile TEXT DEFAULT 'Électronique',
      display_order INTEGER DEFAULT 0,
      featured_home INTEGER DEFAULT 1,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`
  );
  await safeExec(db, "ALTER TABLE marketplace_categories ADD COLUMN logo_url TEXT DEFAULT ''");
  await safeExec(db, "ALTER TABLE marketplace_categories ADD COLUMN short_label TEXT DEFAULT ''");
  await safeExec(db, 'ALTER TABLE marketplace_categories ADD COLUMN featured_home INTEGER DEFAULT 1');

  const cntRow = await safeFirst(db, 'SELECT COUNT(*) AS cnt FROM marketplace_categories');
  if (!cntRow || Number(cntRow.cnt || 0) === 0) {
    for (const c of FULL_MARKETPLACE_TAXONOMY) {
      await safeExec(
        db,
        `INSERT OR IGNORE INTO marketplace_categories (id, slug, name, short_label, description, icon, logo_url, subcategories_json, smart_profile, display_order, featured_home, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          c.id,
          c.slug,
          c.name,
          c.short_label,
          c.description,
          c.icon,
          c.logo_url,
          JSON.stringify(c.subcategories),
          c.smart_profile,
          c.display_order,
          c.featured_home,
        ]
      );
    }
  }
  const rows = await safeAll(
    db,
    `SELECT * FROM marketplace_categories WHERE COALESCE(is_active, 1) = 1 ORDER BY display_order ASC, name ASC`
  );
  return rows.map((r: any) => ({
    id: String(r.id),
    slug: String(r.slug || ''),
    name: String(r.name || ''),
    short_label: String(r.short_label || ''),
    description: String(r.description || ''),
    icon: String(r.icon || '📦'),
    logo_url: String(r.logo_url || ''),
    subcategories: parseJsonSafe<string[]>(r.subcategories_json, []),
    smart_profile: String(r.smart_profile || 'Électronique'),
    display_order: Number(r.display_order || 0),
    featured_home: Number(r.featured_home ?? 1),
    is_active: Number(r.is_active ?? 1),
  }));
}

export const FULL_SHOP_SPECIALTIES_CATALOG: {
  id: string;
  slug: string;
  name: string;
  short_label: string;
  description: string;
  keywords: string[];
  display_order: number;
}[] = [
  { id: 'electrique', slug: 'electrique', name: 'Vente de produits électriques & Tech', short_label: 'Produits électriques', description: 'Matériel électrique, lampes, câbles, multiprises, composants & énergie', keywords: ['électri', 'electri', 'électron', 'electron', 'electrotechnique', 'calculatrice', 'chargeur', 'câble', 'lampe', 'ventilateur', 'tech', 'énergie', 'solaire'], display_order: 1 },
  { id: 'fournitures', slug: 'fournitures', name: 'Fournitures scolaires & Bureau', short_label: 'Fournitures scolaires', description: 'Cahiers, stylos, calculatrices, règles, kits géométrie & matériel de bureau', keywords: ['fourniture', 'scolaire', 'géométr', 'règle', 'cahier', 'stylo', 'calculatrice', 'trousse', 'compas', 'bureau', 'papeterie'], display_order: 2 },
  { id: 'livres', slug: 'livres', name: 'Librairie, Cours & Documents PDF', short_label: 'Livres & PDF', description: 'Livres, manuels, annales, fascicules, cours imprimés et ebooks PDF', keywords: ['livre', 'pdf', 'cours', 'annale', 'fascicule', 'manuel', 'ebook', 'vente digital', 'document', 'librairie'], display_order: 3 },
  { id: 'informatique', slug: 'informatique', name: 'Informatique, PC & Accessoires', short_label: 'Informatique & PC', description: 'Ordinateurs portables, PC bureau, claviers, souris, disques SSD & imprimantes', keywords: ['ordinateur', 'pc', 'laptop', 'macbook', 'clavier', 'souris', 'ssd', 'informatique', 'imprimante', 'clé usb'], display_order: 4 },
  { id: 'telephones', slug: 'telephones', name: 'Téléphones, Smartphones & Accessoires', short_label: 'Téléphones & Mobile', description: 'Smartphones, tablettes, coques, chargeurs rapides, powerbanks & montres connectées', keywords: ['téléphone', 'smartphone', 'iphone', 'samsung', 'tecno', 'infinix', 'xiaomi', 'powerbank', 'coque', 'tablette'], display_order: 5 },
  { id: 'audio_photo', slug: 'audio_photo', name: 'Audio, Photo & Vidéo', short_label: 'Audio & Photo', description: 'Casques, écouteurs Bluetooth, enceintes, micros, caméras, trépieds & ring lights', keywords: ['audio', 'casque', 'écouteur', 'airpods', 'enceinte', 'micro', 'caméra', 'photo', 'vidéo', 'trépied', 'ring light'], display_order: 6 },
  { id: 'cosmetiques', slug: 'cosmetiques', name: 'Vente de produits cosmétiques & Beauté', short_label: 'Cosmétiques & Beauté', description: 'Soins visage & corps, crèmes, maquillage, lotions, savons & hygiène', keywords: ['cosmétique', 'cosmetique', 'beauté', 'crème', 'savon', 'lotion', 'soin', 'maquillage', 'hygiène', 'skincare'], display_order: 7 },
  { id: 'parfumerie', slug: 'parfumerie', name: 'Parfumerie & Senteurs', short_label: 'Parfumerie', description: 'Parfums homme & femme, eaux de toilette, brumes, encens & diffuseurs', keywords: ['parfum', 'eau de parfum', 'brume', 'déodorant', 'encens', 'senteur', 'oud', 'musc'], display_order: 8 },
  { id: 'coiffure', slug: 'coiffure', name: 'Coiffure, Perruques & Soins Capillaires', short_label: 'Coiffure & Perruques', description: 'Perruques, mèches, tissages, huiles capillaires, tondeuses & accessoires cheveux', keywords: ['perruque', 'mèche', 'tissage', 'cheveux', 'coiffure', 'tondeuse', 'lisseur', 'shampoing', 'capillaire'], display_order: 9 },
  { id: 'mode', slug: 'mode', name: 'Mode, Vêtements & Prêt-à-Porter', short_label: 'Mode & Vêtements', description: 'Prêt-à-porter mixte, ensembles, t-shirts, chemises, pantalons & tenues pro', keywords: ['mode', 'vêtement', 't-shirt', 'chemise', 'pantalon', 'tenue', 'blouse', 'prêt-à-porter', 'boutique mode'], display_order: 10 },
  { id: 'mode_femme', slug: 'mode_femme', name: 'Mode Femme & Robes', short_label: 'Mode Femme', description: 'Robes, ensembles féminins, tailleurs, jupes, lingerie & vêtements tendance femme', keywords: ['robe', 'femme', 'jupe', 'tailleur', 'lingerie', 'abayas', 'ensemble femme', 'mode féminine'], display_order: 11 },
  { id: 'mode_homme', slug: 'mode_homme', name: 'Mode Homme & Costumes', short_label: 'Mode Homme', description: 'Costumes, polos, chemises, jeans, streetwear & tenues élégantes homme', keywords: ['homme', 'costume', 'polo', 'jean', 'streetwear', 'veste', 'blazer', 'mode masculine'], display_order: 12 },
  { id: 'chaussures', slug: 'chaussures', name: 'Chaussures, Baskets & Sneakers', short_label: 'Chaussures & Baskets', description: 'Sneakers, baskets sport, mocassins, escarpins, sandales & chaussures de ville', keywords: ['chaussure', 'basket', 'sneaker', 'nike', 'adidas', 'mocassin', 'sandale', 'escarpin', 'botte'], display_order: 13 },
  { id: 'bagages', slug: 'bagages', name: 'Sacs, Bagages & Maroquinerie', short_label: 'Sacs & Bagages', description: 'Sacs à dos, sacs à main, sacoches PC, portefeuilles, cartables & valises', keywords: ['sac', 'bagage', 'étui', 'sacoche', 'cartable', 'valise', 'pochette', 'portefeuille', 'maroquinerie'], display_order: 14 },
  { id: 'bijoux', slug: 'bijoux', name: 'Bijoux, Montres & Accessoires Mode', short_label: 'Bijoux & Montres', description: 'Montres classiques & luxe, bracelets, colliers, bagues, boucles & ceintures', keywords: ['bijou', 'montre', 'bracelet', 'collier', 'bague', 'boucle', 'ceinture', 'accessoire mode', 'or', 'argent'], display_order: 15 },
  { id: 'optique', slug: 'optique', name: 'Optique & Lunetterie', short_label: 'Optique & Lunettes', description: 'Lunettes de soleil, lunettes anti-lumière bleue, montures & accessoires optiques', keywords: ['lunette', 'optique', 'monture', 'solaire', 'anti-lumière', 'verre'], display_order: 16 },
  { id: 'mode_africaine', slug: 'mode_africaine', name: 'Mode Africaine, Wax & Artisanat', short_label: 'Wax & Artisanat', description: 'Pagne wax, bazin, kita, tenues traditionnelles, couture sur mesure & artisanat local', keywords: ['wax', 'pagne', 'bazin', 'kita', 'africain', 'couture', 'artisanat', 'boubou', 'traditionnel'], display_order: 17 },
  { id: 'maison', slug: 'maison', name: 'Maison, Décoration & Rangement', short_label: 'Maison & Déco', description: 'Décoration intérieure, rideaux, draps, linge de maison, rangement & luminaires', keywords: ['maison', 'décoration', 'rideau', 'drap', 'linge', 'rangement', 'luminaire', 'tapis', 'coussin'], display_order: 18 },
  { id: 'electromenager', slug: 'electromenager', name: 'Électroménager & Climatisation', short_label: 'Électroménager', description: 'Réfrigérateurs, gazinières, micro-ondes, mixeurs, ventilateurs, climatiseurs & fers', keywords: ['électroménager', 'frigo', 'réfrigérateur', 'gazinière', 'micro-onde', 'mixeur', 'blender', 'climatiseur', 'fer à repasser'], display_order: 19 },
  { id: 'meubles', slug: 'meubles', name: 'Meubles, Literie & Mobilier Bureau', short_label: 'Meubles & Literie', description: 'Bureaux, chaises ergonomiques, matelas, lits, armoires, tables & salons', keywords: ['meuble', 'bureau', 'chaise', 'matelas', 'lit', 'armoire', 'canapé', 'salon', 'table', 'literie'], display_order: 20 },
  { id: 'cuisine', slug: 'cuisine', name: 'Cuisine, Vaisselle & Arts de la Table', short_label: 'Cuisine & Vaisselle', description: 'Marmites, poêles, thermos, gourdes, couverts, assiettes & ustensiles de cuisine', keywords: ['cuisine', 'vaisselle', 'marmite', 'poêle', 'thermos', 'gourde', 'assiette', 'ustensile', 'tasse'], display_order: 21 },
  { id: 'alimentation', slug: 'alimentation', name: 'Alimentation, Épicerie & Produits Locaux', short_label: 'Alimentation & Épicerie', description: 'Produits alimentaires, épices, miel, céréales, produits bio, snacks & vivriers', keywords: ['alimentation', 'épicerie', 'miel', 'épice', 'bio', 'riz', 'huile', 'snack', 'vivrier', 'chocolat', 'café'], display_order: 22 },
  { id: 'restauration', slug: 'restauration', name: 'Restauration, Fast-Food & Traiteur', short_label: 'Restauration & Traiteur', description: 'Plats préparés, livraison repas campus, grillades, fast-food & service traiteur', keywords: ['restaurant', 'repas', 'traiteur', 'fast-food', 'burger', 'pizza', 'grillade', 'garba', 'attiéké', 'plat'], display_order: 23 },
  { id: 'patisserie', slug: 'patisserie', name: 'Pâtisserie, Boulangerie & Boissons', short_label: 'Pâtisserie & Boissons', description: 'Gâteaux d’anniversaire, viennoiseries, crêpes, jus naturels, bissap & cocktails', keywords: ['gâteau', 'pâtisserie', 'boulangerie', 'jus', 'bissap', 'boisson', 'crêpe', 'viennoiserie', 'dessert'], display_order: 24 },
  { id: 'sante', slug: 'sante', name: 'Santé, Parapharmacie & Bien-être', short_label: 'Santé & Bien-être', description: 'Compléments alimentaires, produits naturels, parapharmacie, matériel médical & bien-être', keywords: ['santé', 'parapharmacie', 'complément', 'vitamine', 'médical', 'bien-être', 'plantes', 'tensiomètre'], display_order: 25 },
  { id: 'sport', slug: 'sport', name: 'Sport, Fitness & Musculation', short_label: 'Sport & Fitness', description: 'Maillots, équipements sportifs, haltères, tapis yoga, nutrition sportive & accessoires', keywords: ['sport', 'fitness', 'musculation', 'maillot', 'ballon', 'haltère', 'yoga', 'gym', 'vélo'], display_order: 26 },
  { id: 'gaming', slug: 'gaming', name: 'Jeux Vidéo, Consoles & Gaming', short_label: 'Gaming & Consoles', description: 'PS5, Xbox, Nintendo, manettes, chaises gamer, écrans, cartes cadeaux & jeux vidéo', keywords: ['gaming', 'console', 'ps5', 'ps4', 'xbox', 'manette', 'jeu vidéo', 'gamer', 'nintendo'], display_order: 27 },
  { id: 'digital', slug: 'digital', name: 'Produits Digitaux, Logiciels & Templates', short_label: 'Produits Digitaux', description: 'Logiciels, licences, templates Canva/Notion, packs graphiques, abonnements & ressources numériques', keywords: ['digital', 'logiciel', 'template', 'canva', 'notion', 'licence', 'numérique', 'abonnement', 'pack'], display_order: 28 },
  { id: 'formations', slug: 'formations', name: 'Formations, Cours & Coaching', short_label: 'Formations & Cours', description: 'Formations en ligne & présentiel, cours particuliers, tutorat, préparation examens & coaching', keywords: ['formation', 'coaching', 'tutorat', 'atelier', 'bootcamp', 'cours particuliers', 'répétiteur', 'langue'], display_order: 29 },
  { id: 'services', slug: 'services', name: 'Services, Impression, Reliure & Design', short_label: 'Services & Impression', description: 'Impression, photocopie, reliure mémoires, infographie, création logos, CV & bureautique', keywords: ['service', 'impression', 'photocopie', 'reliure', 'saisie', 'mémoire', 'design', 'logo', 'infographie', 'cv'], display_order: 30 },
  { id: 'depannage_tech', slug: 'depannage_tech', name: 'Dépannage Informatique, Mobile & Réseaux', short_label: 'Dépannage Tech', description: 'Réparation téléphones & PC, installation logiciels, maintenance informatique & Wi-Fi', keywords: ['réparation', 'dépannage', 'maintenance', 'écran cassé', 'installation', 'formatage', 'réseau'], display_order: 31 },
  { id: 'bebe_enfants', slug: 'bebe_enfants', name: 'Bébé, Enfants & Jouets', short_label: 'Bébé & Enfants', description: 'Vêtements enfants, puériculture, poussettes, couches, jouets éducatifs & articles bébé', keywords: ['bébé', 'enfant', 'jouet', 'puériculture', 'poussette', 'couche', 'layette', 'éducatif'], display_order: 32 },
  { id: 'auto_moto', slug: 'auto_moto', name: 'Auto, Moto & Accessoires Véhicules', short_label: 'Auto & Moto', description: 'Pièces auto/moto, casques, pneus, huiles moteur, accessoires habitacle & entretien véhicule', keywords: ['auto', 'moto', 'voiture', 'casque moto', 'pneu', 'pièce', 'véhicule', 'huile moteur', 'batterie'], display_order: 33 },
  { id: 'quincaillerie_btp', slug: 'quincaillerie_btp', name: 'Quincaillerie, Outillage & Matériaux BTP', short_label: 'Quincaillerie & BTP', description: 'Outils, perceuses, peinture, plomberie, serrurerie, électricité bâtiment & matériaux BTP', keywords: ['quincaillerie', 'outillage', 'btp', 'peinture', 'plomberie', 'perceuse', 'matériaux', 'fer', 'ciment'], display_order: 34 },
  { id: 'agriculture', slug: 'agriculture', name: 'Agriculture, Élevage & Agroalimentaire', short_label: 'Agriculture & Agro', description: 'Semences, matériel agricole, intrants, produits fermiers, élevage & transformation agro', keywords: ['agriculture', 'élevage', 'semence', 'ferme', 'agroalimentaire', 'volaille', 'engrais', 'récolte'], display_order: 35 },
  { id: 'evenementiel', slug: 'evenementiel', name: 'Événementiel, Photo, Sonorisation & Déco', short_label: 'Événementiel', description: 'Location matériel événementiel, sonorisation, décoration cérémonies, photographie & animation', keywords: ['événementiel', 'mariage', 'sonorisation', 'dj', 'photographe', 'location', 'déco fête', 'cérémonie'], display_order: 36 },
  { id: 'immobilier', slug: 'immobilier', name: 'Immobilier, Résidences & Colocation', short_label: 'Immobilier & Logement', description: 'Studios étudiants, chambres, résidences meublées, appartements, terrains & colocation', keywords: ['immobilier', 'studio', 'chambre', 'colocation', 'résidence', 'appartement', 'maison à louer', 'terrain'], display_order: 37 },
  { id: 'livraison', slug: 'livraison', name: 'Livraison, Coursier & Logistique', short_label: 'Livraison & Logistique', description: 'Livraison express colis, courses urbaines, déménagement, fret & transport logistique', keywords: ['livraison', 'coursier', 'colis', 'déménagement', 'transport', 'logistique', 'express'], display_order: 38 },
  { id: 'grossiste', slug: 'grossiste', name: 'Grossiste, Destockage & Import-Export', short_label: 'Grossiste & Import', description: 'Vente en gros, lots revendeurs, import-export Chine/Turquie/Dubaï & déstockage', keywords: ['grossiste', 'en gros', 'lot', 'revendeur', 'import', 'export', 'déstockage', 'fournisseur'], display_order: 39 },
  { id: 'animaux', slug: 'animaux', name: 'Animaux & Animalerie', short_label: 'Animaux & Animalerie', description: 'Croquettes, accessoires chiens & chats, cages, aquariophilie & soins vétérinaires', keywords: ['animal', 'animaux', 'chien', 'chat', 'croquette', 'animalerie', 'cage', 'aquarium'], display_order: 40 },
];

export function normalizeShopSpecialtiesInput(rawList: any, fallbackCategory?: string): string[] {
  const arr = Array.isArray(rawList)
    ? rawList
    : typeof rawList === 'string' && rawList.trim().startsWith('[')
    ? parseJsonSafe<string[]>(rawList, [])
    : [];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  const pushOne = (v: any) => {
    const s = cleanPlainText(v, 120);
    if (!s) return;
    const k = s.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    cleaned.push(s);
  };
  for (const item of arr) {
    if (cleaned.length >= 5) break;
    pushOne(item);
  }
  if (cleaned.length === 0 && fallbackCategory) {
    pushOne(fallbackCategory);
  }
  return cleaned.slice(0, 5);
}

export async function ensureShopSpecialtiesSeeded(db: any): Promise<any[]> {
  await safeExec(
    db,
    `CREATE TABLE IF NOT EXISTS shop_specialties (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      short_label TEXT DEFAULT '',
      description TEXT DEFAULT '',
      keywords_json TEXT DEFAULT '[]',
      display_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`
  );

  const cntRow = await safeFirst(db, 'SELECT COUNT(*) AS cnt FROM shop_specialties');
  if (!cntRow || Number(cntRow.cnt || 0) < FULL_SHOP_SPECIALTIES_CATALOG.length) {
    for (const sp of FULL_SHOP_SPECIALTIES_CATALOG) {
      await safeExec(
        db,
        `INSERT OR IGNORE INTO shop_specialties (id, slug, name, short_label, description, keywords_json, display_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          sp.id,
          sp.slug,
          sp.name,
          sp.short_label,
          sp.description,
          JSON.stringify(sp.keywords),
          sp.display_order,
        ]
      );
    }
  }

  const rows = await safeAll(
    db,
    `SELECT * FROM shop_specialties WHERE COALESCE(is_active, 1) = 1 ORDER BY display_order ASC, name ASC`
  );
  return rows.map((r: any) => ({
    id: String(r.id),
    slug: String(r.slug || r.id),
    name: String(r.name || ''),
    short_label: String(r.short_label || r.name || ''),
    description: String(r.description || ''),
    keywords: parseJsonSafe<string[]>(r.keywords_json, []),
    display_order: Number(r.display_order || 0),
    is_active: Number(r.is_active ?? 1),
  }));
}

async function ensureMissingColumnsForTables(
  db: any,
  altersByTable: Record<string, string[]>
): Promise<void> {
  const tableNames = Object.keys(altersByTable);
  const existingColsByTable: Record<string, Set<string>> = {};

  try {
    const pragmaResults = await db.batch(
      tableNames.map((t) => db.prepare(`PRAGMA table_info(${t})`))
    );
    tableNames.forEach((t, idx) => {
      const rows = Array.isArray(pragmaResults?.[idx]?.results) ? pragmaResults[idx].results : [];
      existingColsByTable[t] = new Set(rows.map((r: any) => String(r?.name || '').toLowerCase()));
    });
  } catch {
    for (const t of tableNames) {
      const rows = await safeAll(db, `PRAGMA table_info(${t})`);
      existingColsByTable[t] = new Set(rows.map((r: any) => String(r?.name || '').toLowerCase()));
    }
  }

  const missingAlters: string[] = [];
  for (const t of tableNames) {
    const existing = existingColsByTable[t] || new Set<string>();
    if (existing.size === 0) continue; // table n'existe pas encore
    for (const sql of altersByTable[t]) {
      const m = sql.match(/ADD\s+COLUMN\s+([a-zA-Z0-9_]+)/i);
      const colName = m ? m[1].toLowerCase() : '';
      if (!colName || !existing.has(colName)) {
        missingAlters.push(sql);
      }
    }
  }

  for (const sql of missingAlters) {
    await safeExec(db, sql);
  }
}

export async function ensureSellerCenterTables(db: any): Promise<void> {
  if (!db || _sellerSchemaEnsured) return;
  _sellerSchemaEnsured = true;

  // 1. Créer d'abord toutes les tables (en un seul batch D1 ultra-rapide)
  const createTables = [
    `CREATE TABLE IF NOT EXISTS product_review_helpful (
      review_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (review_id, user_id)
    )`,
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
    `CREATE TABLE IF NOT EXISTS seller_video_views (
      video_id TEXT NOT NULL,
      viewer_key TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (video_id, viewer_key)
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
      employee_user_id TEXT DEFAULT '',
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT NOT NULL,
      role TEXT DEFAULT 'Gestionnaire commandes',
      permissions_json TEXT DEFAULT '[]',
      invite_code TEXT DEFAULT '',
      invite_code_claimed INTEGER DEFAULT 0,
      invite_code_claimed_by TEXT DEFAULT '',
      invite_code_claimed_at TEXT DEFAULT '',
      joined_at TEXT DEFAULT '',
      active_session_token TEXT DEFAULT '',
      status TEXT DEFAULT 'active',
      last_login_at TEXT DEFAULT '',
      last_seen_at TEXT DEFAULT '',
      last_logout_at TEXT DEFAULT '',
      blocked_at TEXT DEFAULT '',
      blocked_reason TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_team_sessions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      employee_user_id TEXT NOT NULL,
      session_token TEXT NOT NULL,
      login_at TEXT DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TEXT DEFAULT CURRENT_TIMESTAMP,
      logout_at TEXT DEFAULT '',
      day_key TEXT DEFAULT '',
      month_key TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS seller_activity_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      actor_user_id TEXT DEFAULT '',
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT DEFAULT '',
      menu_id TEXT DEFAULT '',
      event_type TEXT DEFAULT 'action',
      ip_hint TEXT DEFAULT 'Web / App',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS shop_verification_requests (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      shop_name TEXT DEFAULT '',
      request_note TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      justification TEXT DEFAULT '',
      admin_message TEXT DEFAULT '',
      delivery_channel TEXT DEFAULT 'both',
      email_sent INTEGER DEFAULT 0,
      in_app_sent INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TEXT DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS seller_admin_messages (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      justification TEXT DEFAULT '',
      category TEXT DEFAULT 'shop_management',
      delivery_channel TEXT DEFAULT 'both',
      email_sent INTEGER DEFAULT 0,
      is_read INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_security_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      hits INTEGER DEFAULT 0,
      window_start_ms INTEGER NOT NULL,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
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
    `CREATE TABLE IF NOT EXISTS marketplace_categories (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      description TEXT DEFAULT '',
      icon TEXT DEFAULT '📦',
      subcategories_json TEXT DEFAULT '[]',
      smart_profile TEXT DEFAULT 'Électronique',
      display_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS seller_shop_categories (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      display_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(seller_id, name)
    )`,
    `CREATE TABLE IF NOT EXISTS seller_ai_conversations (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      actor_user_id TEXT DEFAULT '',
      title TEXT NOT NULL DEFAULT 'Nouvelle discussion',
      language TEXT DEFAULT 'fr',
      is_pinned INTEGER DEFAULT 0,
      last_message_preview TEXT DEFAULT '',
      message_count INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS seller_ai_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      content TEXT NOT NULL,
      attachments_json TEXT DEFAULT '[]',
      tokens INTEGER DEFAULT 0,
      credits_deducted REAL DEFAULT 0,
      model_used TEXT DEFAULT '',
      reaction TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS seller_ai_files (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_type TEXT DEFAULT 'document',
      mime_type TEXT DEFAULT '',
      size_bytes INTEGER DEFAULT 0,
      r2_key TEXT DEFAULT '',
      file_url TEXT DEFAULT '',
      preview_data_url TEXT DEFAULT '',
      extracted_text TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
  ];

  try {
    await db.batch(createTables.map((sql) => db.prepare(sql)));
  } catch {
    for (const sql of createTables) await safeExec(db, sql);
  }

  // 2. N'exécuter ALTER TABLE que pour les colonnes réellement manquantes (1 seul batch PRAGMA)
  await ensureMissingColumnsForTables(db, {
    shop_profiles: [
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
      "ALTER TABLE shop_profiles ADD COLUMN verification_status TEXT DEFAULT 'unverified'",
      "ALTER TABLE shop_profiles ADD COLUMN verification_requested_at TEXT DEFAULT ''",
      "ALTER TABLE shop_profiles ADD COLUMN verification_reviewed_at TEXT DEFAULT ''",
      "ALTER TABLE shop_profiles ADD COLUMN verification_justification TEXT DEFAULT ''",
      "ALTER TABLE shop_profiles ADD COLUMN verification_request_note TEXT DEFAULT ''",
      "ALTER TABLE shop_profiles ADD COLUMN banner_fit_mode TEXT DEFAULT 'full'",
      "ALTER TABLE shop_profiles ADD COLUMN banner_pos_y INTEGER DEFAULT 50",
      "ALTER TABLE shop_profiles ADD COLUMN is_blocked INTEGER DEFAULT 0",
      "ALTER TABLE shop_profiles ADD COLUMN block_reason TEXT DEFAULT ''",
      "ALTER TABLE shop_profiles ADD COLUMN shop_specialties_json TEXT DEFAULT '[]'",
    ],
    products: [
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
      "ALTER TABLE products ADD COLUMN commission_rate REAL DEFAULT 0",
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
      "ALTER TABLE products ADD COLUMN compare_at_price REAL DEFAULT 0",
      "ALTER TABLE products ADD COLUMN original_price REAL DEFAULT 0",
      "ALTER TABLE products ADD COLUMN was_published INTEGER DEFAULT 0",
      "ALTER TABLE products ADD COLUMN shop_category_id TEXT DEFAULT ''",
      "ALTER TABLE products ADD COLUMN shop_category_name TEXT DEFAULT ''",
      "ALTER TABLE products ADD COLUMN sale_mode TEXT DEFAULT 'normal_only'",
      "ALTER TABLE products ADD COLUMN unit TEXT DEFAULT 'Pièce'",
      "ALTER TABLE products ADD COLUMN units_json TEXT DEFAULT '[]'",
      "ALTER TABLE products ADD COLUMN unit_pricing_json TEXT DEFAULT '[]'",
      "ALTER TABLE products ADD COLUMN wholesale_params_json TEXT DEFAULT '[]'",
      "ALTER TABLE products ADD COLUMN product_label TEXT DEFAULT ''",
      "ALTER TABLE products ADD COLUMN diff_prices INTEGER DEFAULT 0",
      "ALTER TABLE products ADD COLUMN categories_json TEXT DEFAULT '[]'",
    ],
    user_product_interactions: [
      "ALTER TABLE user_product_interactions ADD COLUMN device_type TEXT DEFAULT 'mobile'",
    ],
    marketplace_orders: [
      "ALTER TABLE marketplace_orders ADD COLUMN buyer_phone TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN shipping_address TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN shipping_city TEXT DEFAULT 'Abidjan'",
      "ALTER TABLE marketplace_orders ADD COLUMN shipping_country TEXT DEFAULT 'Côte d''Ivoire'",
      "ALTER TABLE marketplace_orders ADD COLUMN variant_label TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN shipping_fee REAL DEFAULT 0",
      "ALTER TABLE marketplace_orders ADD COLUMN commission_amount REAL DEFAULT 0",
      "ALTER TABLE marketplace_orders ADD COLUMN net_seller_amount REAL DEFAULT 0",
      "ALTER TABLE marketplace_orders ADD COLUMN payment_method TEXT DEFAULT 'Paiement à la livraison'",
      "ALTER TABLE marketplace_orders ADD COLUMN payment_status TEXT DEFAULT 'cod'",
      "ALTER TABLE marketplace_orders ADD COLUMN tracking_number TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN carrier TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN courier_phone TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN shipping_label_ref TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN dispute_reason TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN return_reason TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN return_proof_url TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN events_json TEXT DEFAULT '[]'",
      "ALTER TABLE marketplace_orders ADD COLUMN store_id TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN funds_released INTEGER DEFAULT 0",
      "ALTER TABLE marketplace_orders ADD COLUMN stock_state TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN promo_code TEXT DEFAULT ''",
      "ALTER TABLE marketplace_orders ADD COLUMN discount_amount REAL DEFAULT 0",
    ],
    product_reviews: [
      "ALTER TABLE product_reviews ADD COLUMN seller_reply TEXT DEFAULT ''",
      "ALTER TABLE product_reviews ADD COLUMN seller_reply_at TEXT DEFAULT ''",
      "ALTER TABLE product_reviews ADD COLUMN media_urls_json TEXT DEFAULT '[]'",
      "ALTER TABLE product_reviews ADD COLUMN is_reported INTEGER DEFAULT 0",
      "ALTER TABLE product_reviews ADD COLUMN report_reason TEXT DEFAULT ''",
      "ALTER TABLE product_reviews ADD COLUMN verification_requested INTEGER DEFAULT 0",
      "ALTER TABLE product_reviews ADD COLUMN is_question INTEGER DEFAULT 0",
    ],
    seller_team_members: [
      "ALTER TABLE seller_team_members ADD COLUMN employee_user_id TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN phone TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN invite_code TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN invite_code_claimed INTEGER DEFAULT 0",
      "ALTER TABLE seller_team_members ADD COLUMN invite_code_claimed_by TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN invite_code_claimed_at TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN joined_at TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN active_session_token TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN last_seen_at TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN last_logout_at TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN blocked_at TEXT DEFAULT ''",
      "ALTER TABLE seller_team_members ADD COLUMN blocked_reason TEXT DEFAULT ''",
    ],
    seller_activity_logs: [
      "ALTER TABLE seller_activity_logs ADD COLUMN actor_user_id TEXT DEFAULT ''",
      "ALTER TABLE seller_activity_logs ADD COLUMN menu_id TEXT DEFAULT ''",
      "ALTER TABLE seller_activity_logs ADD COLUMN event_type TEXT DEFAULT 'action'",
    ],
    seller_stock_movements: [
      "ALTER TABLE seller_stock_movements ADD COLUMN actor_user_id TEXT DEFAULT ''",
      "ALTER TABLE seller_stock_movements ADD COLUMN actor_name TEXT DEFAULT ''",
    ],
  });

  await ensureMarketplaceCategoriesSeeded(db);
  await ensureShopSpecialtiesSeeded(db);

  // 3. Index & rattrapage en un seul batch D1
  const postSqls = [
    "CREATE INDEX IF NOT EXISTS idx_team_seller_emp ON seller_team_members(seller_id, employee_user_id)",
    "CREATE INDEX IF NOT EXISTS idx_team_code ON seller_team_members(invite_code)",
    "CREATE INDEX IF NOT EXISTS idx_team_sessions_member ON seller_team_sessions(member_id, login_at)",
    "CREATE INDEX IF NOT EXISTS idx_verif_req_seller ON shop_verification_requests(seller_id, status)",
    "CREATE INDEX IF NOT EXISTS idx_admin_msg_seller ON seller_admin_messages(seller_id, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_shop_cat_seller ON seller_shop_categories(seller_id, display_order)",
    "CREATE INDEX IF NOT EXISTS idx_prod_shop_cat ON products(seller_id, shop_category_id)",
    "UPDATE products SET was_published = 1 WHERE COALESCE(status, 'published') = 'published' AND COALESCE(was_published, 0) = 0",
  ];
  try {
    await db.batch(postSqls.map((sql) => db.prepare(sql)));
  } catch {
    for (const sql of postSqls) await safeExec(db, sql);
  }
  await ensureStudyMarketAdTables(db).catch(() => {});
  await ensureStudyMarketAppSeeded(db).catch(() => {});
}

const ALL_SELLER_MENU_PERMISSIONS = [
  'overview',
  'orders',
  'products',
  'inventory',
  'statistics',
  'ads',
  'promotions',
  'messages_crm',
  'reviews',
  'loyalty',
  'videos_lives',
  'finances',
  'shipping_returns',
  'invoices_docs',
  'settings',
];

function generateSecretToken(prefix = 'sess'): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

async function generateUniqueInviteCode(db: any): Promise<string> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 15; attempt++) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    const code = `DKD-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
    const exists = await safeFirst(db, 'SELECT id FROM seller_team_members WHERE invite_code = ?', [code]);
    if (!exists) return code;
  }
  return `DKD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function resolveRequiredMenusForRoute(path: string): string[] | null {
  if (path.startsWith('/api/seller/products')) return ['products'];
  if (path.startsWith('/api/seller/shop-categories')) return ['products'];
  if (path.startsWith('/api/seller/orders')) return ['orders', 'shipping_returns'];
  if (path.startsWith('/api/seller/inventory')) return ['inventory'];
  if (path.startsWith('/api/seller/ads')) return ['ads'];
  if (path.startsWith('/api/seller/promotions')) return ['promotions'];
  if (path.startsWith('/api/seller/wallet')) return ['finances'];
  if (path.startsWith('/api/seller/reviews')) return ['reviews'];
  if (path.startsWith('/api/seller/crm')) return ['messages_crm'];
  if (path.startsWith('/api/seller/community')) return ['loyalty'];
  if (path.startsWith('/api/seller/collections')) return ['products'];
  if (path.startsWith('/api/seller/media')) return ['videos_lives'];
  if (path.startsWith('/api/seller/settings')) return ['settings'];
  return null;
}

function cleanPlainText(val: any, maxLen = 500): string {
  return String(val ?? '')
    .replace(/\u0000/g, '')
    .replace(/<\s*\/?\s*(script|iframe|object|embed|style|svg|math)[^>]*>/gi, '')
    .replace(/\bon\w+\s*=\s*(['"]?)[^'"\s>]+\1/gi, '')
    .replace(/javascript\s*:/gi, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeSafeMediaUrl(val: any): string {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (s.length > 2048 || /[<>"'\s]/.test(s)) return '';
  if (/^https:\/\//i.test(s) || /^\/api\/cloud\/file\//i.test(s) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(s)) {
    return s;
  }
  return '';
}

function sanitizeHexColor(val: any, fallback = '#f97316'): string {
  const s = String(val ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

function sanitizeDisplayOrderMode(val: any): string {
  const s = String(val ?? '').trim();
  return ['newest', 'best_sellers', 'price_asc', 'promos'].includes(s) ? s : 'newest';
}

async function isRateLimited(db: any, bucketKey: string, maxHits: number, windowMs: number): Promise<boolean> {
  const row = await safeFirst(
    db,
    'SELECT hits, window_start_ms FROM seller_security_rate_limits WHERE bucket_key = ?',
    [bucketKey]
  );
  if (!row) return false;
  const now = Date.now();
  if (now - Number(row.window_start_ms || 0) > windowMs) {
    await safeExec(db, 'DELETE FROM seller_security_rate_limits WHERE bucket_key = ?', [bucketKey]);
    return false;
  }
  return Number(row.hits || 0) >= maxHits;
}

async function recordRateLimitHit(db: any, bucketKey: string, windowMs: number): Promise<void> {
  const now = Date.now();
  const row = await safeFirst(
    db,
    'SELECT hits, window_start_ms FROM seller_security_rate_limits WHERE bucket_key = ?',
    [bucketKey]
  );
  if (!row || now - Number(row.window_start_ms || 0) > windowMs) {
    await safeExec(
      db,
      `INSERT INTO seller_security_rate_limits (bucket_key, hits, window_start_ms, updated_at)
       VALUES (?, 1, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(bucket_key) DO UPDATE SET hits = 1, window_start_ms = excluded.window_start_ms, updated_at = CURRENT_TIMESTAMP`,
      [bucketKey, now]
    );
  } else {
    await safeExec(
      db,
      `UPDATE seller_security_rate_limits SET hits = hits + 1, updated_at = CURRENT_TIMESTAMP WHERE bucket_key = ?`,
      [bucketKey]
    );
  }
}

async function clearRateLimit(db: any, bucketKey: string): Promise<void> {
  await safeExec(db, 'DELETE FROM seller_security_rate_limits WHERE bucket_key = ?', [bucketKey]);
}

function isOnlineRecent(lastSeenAt?: string, lastLogoutAt?: string): boolean {
  if (!lastSeenAt) return false;
  const seenMs = Date.parse(lastSeenAt);
  if (!Number.isFinite(seenMs)) return false;
  if (lastLogoutAt) {
    const outMs = Date.parse(lastLogoutAt);
    if (Number.isFinite(outMs) && outMs >= seenMs) return false;
  }
  return Date.now() - seenMs <= 95 * 1000;
}

async function logSellerAction(
  db: any,
  sellerId: string,
  actorName: string,
  action: string,
  details = '',
  actorUserId = '',
  menuId = '',
  eventType = 'action'
) {
  const id = `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await safeExec(
    db,
    `INSERT INTO seller_activity_logs (id, seller_id, actor_user_id, actor_name, action, details, menu_id, event_type)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, sellerId, actorUserId || '', actorName || 'Propriétaire', action, details.slice(0, 350), menuId || '', eventType || 'action']
  );
}

/**
 * Réserve automatiquement le stock lors de la création d'une commande client.
 * Empêche le sur-stockage (rupture) et synchronise la variante si présente.
 */
export async function reserveOrderStockOnCreate(
  db: any,
  params: {
    product: any;
    orderId: string;
    orderRef: string;
    quantity: number;
    variantLabel?: string;
    buyerId?: string;
    buyerName?: string;
  }
): Promise<{ ok: boolean; error?: string; stockAfter?: number }> {
  const { product, orderId, orderRef, quantity, variantLabel = '', buyerId = '', buyerName = 'Client' } = params;
  const qty = Math.max(1, Math.round(Number(quantity) || 1));
  const currentAvail = Math.max(0, Number(product.stock_qty ?? 0));
  if (currentAvail < qty) {
    return {
      ok: false,
      error:
        currentAvail === 0
          ? `« ${product.title || 'Cet article'} » est actuellement en rupture de stock.`
          : `Stock insuffisant pour « ${product.title || 'cet article'} » (${currentAvail} disponible(s)).`,
    };
  }

  const nextAvail = Math.max(0, currentAvail - qty);
  const nextReserved = Math.max(0, Number(product.stock_reserved ?? 0)) + qty;

  // Déduire également la variante correspondante si renseignée
  let updatedVariantsJson: string | null = null;
  if (variantLabel) {
    const vars = parseJsonSafe<any[]>(product.variants_json, []);
    const idx = vars.findIndex(
      (v: any) =>
        String(v?.label || '').toLowerCase() === variantLabel.toLowerCase() ||
        String(v?.id || '') === variantLabel
    );
    if (idx >= 0) {
      vars[idx] = { ...vars[idx], stock: Math.max(0, Number(vars[idx].stock ?? 0) - qty) };
      updatedVariantsJson = JSON.stringify(vars);
    }
  }

  if (updatedVariantsJson !== null) {
    await safeExec(
      db,
      `UPDATE products SET stock_qty = ?, stock_reserved = ?, variants_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [nextAvail, nextReserved, updatedVariantsJson, product.id]
    );
  } else {
    await safeExec(
      db,
      `UPDATE products SET stock_qty = ?, stock_reserved = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [nextAvail, nextReserved, product.id]
    );
  }

  await safeExec(
    db,
    `UPDATE marketplace_orders SET stock_state = 'reserved' WHERE id = ?`,
    [orderId]
  );

  const mvId = `mv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await safeExec(
    db,
    `INSERT INTO seller_stock_movements (id, seller_id, product_id, product_title, warehouse_id, target_warehouse_id, movement_type, qty_delta, stock_after, reason, actor_user_id, actor_name)
     VALUES (?, ?, ?, ?, '', '', 'order_reserved', ?, ?, ?, ?, ?)`,
    [
      mvId,
      String(product.seller_id || ''),
      String(product.id),
      String(product.title || 'Produit'),
      -qty,
      nextAvail,
      `Réservation auto — commande #${orderRef}`,
      buyerId,
      buyerName,
    ]
  );

  return { ok: true, stockAfter: nextAvail };
}

/**
 * Transitions automatiques et 100 % idempotentes du stock selon le statut d'une commande :
 *   - shipped / in_transit : Réservé -> En transit
 *   - delivered            : Sortie définitive du Réservé / En transit
 *   - cancelled / refunded : Restitution auto vers Stock disponible (+ variante + retrait vente)
 *   - returned             : Passage en Stock retourné
 */
export async function applyOrderStockTransition(
  db: any,
  order: any,
  nextStatus: string,
  actorName = 'Système',
  actorUserId = ''
): Promise<void> {
  if (!order || !order.product_id) return;
  const prod = await safeFirst(db, 'SELECT * FROM products WHERE id = ?', [order.product_id]);
  if (!prod) return;

  const qty = Math.max(1, Math.round(Number(order.quantity || 1)));
  const prevState = String(order.stock_state || '');
  const ref = String(order.order_ref || String(order.id || '').slice(-6));
  const curAvail = Math.max(0, Number(prod.stock_qty ?? 0));
  const curReserved = Math.max(0, Number(prod.stock_reserved ?? 0));
  const curTransit = Math.max(0, Number(prod.stock_in_transit ?? 0));
  const curReturned = Math.max(0, Number(prod.stock_returned ?? 0));

  const recordMove = async (movementType: string, qtyDelta: number, stockAfter: number, reason: string) => {
    const mvId = `mv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await safeExec(
      db,
      `INSERT INTO seller_stock_movements (id, seller_id, product_id, product_title, warehouse_id, target_warehouse_id, movement_type, qty_delta, stock_after, reason, actor_user_id, actor_name)
       VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?)`,
      [mvId, String(prod.seller_id || ''), String(prod.id), String(prod.title || 'Produit'), movementType, qtyDelta, stockAfter, reason, actorUserId, actorName]
    );
  };

  if (nextStatus === 'shipped' || nextStatus === 'in_transit') {
    if (prevState === 'reserved') {
      await safeExec(
        db,
        `UPDATE products SET stock_reserved = ?, stock_in_transit = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [Math.max(0, curReserved - qty), curTransit + qty, prod.id]
      );
      await safeExec(db, `UPDATE marketplace_orders SET stock_state = 'in_transit' WHERE id = ?`, [order.id]);
      await recordMove('order_shipped', 0, curAvail, `Expédition commande #${ref} (en livraison)`);
    }
    return;
  }

  const syncDeliveredSales = async () => {
    await safeExec(
      db,
      `UPDATE products
       SET sales = COALESCE((SELECT SUM(COALESCE(quantity, 1)) FROM marketplace_orders WHERE product_id = ? AND status = 'delivered'), 0)
       WHERE id = ?`,
      [prod.id, prod.id]
    );
  };

  if (nextStatus === 'delivered') {
    if (prevState === 'reserved' || prevState === 'in_transit') {
      const nextRes = prevState === 'reserved' ? Math.max(0, curReserved - qty) : curReserved;
      const nextTr = prevState === 'in_transit' ? Math.max(0, curTransit - qty) : curTransit;
      await safeExec(
        db,
        `UPDATE products SET stock_reserved = ?, stock_in_transit = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextRes, nextTr, prod.id]
      );
      await safeExec(db, `UPDATE marketplace_orders SET stock_state = 'delivered' WHERE id = ?`, [order.id]);
      await recordMove('order_delivered', 0, curAvail, `Livraison confirmée — commande #${ref}`);
    } else if (!prevState) {
      await safeExec(db, `UPDATE marketplace_orders SET stock_state = 'delivered' WHERE id = ?`, [order.id]);
    }
    await syncDeliveredSales();
    return;
  }

  if (nextStatus === 'cancelled' || nextStatus === 'refunded') {
    if (prevState === 'reserved' || prevState === 'in_transit') {
      const nextAvail = curAvail + qty;
      const nextRes = prevState === 'reserved' ? Math.max(0, curReserved - qty) : curReserved;
      const nextTr = prevState === 'in_transit' ? Math.max(0, curTransit - qty) : curTransit;

      // Restituer aussi le stock de la variante si applicable
      let updatedVariantsJson: string | null = null;
      const varLabel = String(order.variant_label || '').trim();
      if (varLabel) {
        const vars = parseJsonSafe<any[]>(prod.variants_json, []);
        const idx = vars.findIndex(
          (v: any) =>
            String(v?.label || '').toLowerCase() === varLabel.toLowerCase() ||
            String(v?.id || '') === varLabel
        );
        if (idx >= 0) {
          vars[idx] = { ...vars[idx], stock: Math.max(0, Number(vars[idx].stock ?? 0)) + qty };
          updatedVariantsJson = JSON.stringify(vars);
        }
      }

      if (updatedVariantsJson !== null) {
        await safeExec(
          db,
          `UPDATE products SET stock_qty = ?, stock_reserved = ?, stock_in_transit = ?, variants_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [nextAvail, nextRes, nextTr, updatedVariantsJson, prod.id]
        );
      } else {
        await safeExec(
          db,
          `UPDATE products SET stock_qty = ?, stock_reserved = ?, stock_in_transit = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [nextAvail, nextRes, nextTr, prod.id]
        );
      }
      await safeExec(db, `UPDATE marketplace_orders SET stock_state = 'restored' WHERE id = ?`, [order.id]);
      await recordMove('order_cancelled', qty, nextAvail, `Restitution auto — commande #${ref} annulée`);
    }
    await syncDeliveredSales();
    return;
  }

  if (nextStatus === 'returned') {
    if (prevState !== 'returned') {
      const nextRes = prevState === 'reserved' ? Math.max(0, curReserved - qty) : curReserved;
      const nextTr = prevState === 'in_transit' ? Math.max(0, curTransit - qty) : curTransit;
      await safeExec(
        db,
        `UPDATE products SET stock_reserved = ?, stock_in_transit = ?, stock_returned = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextRes, nextTr, curReturned + qty, prod.id]
      );
      await safeExec(db, `UPDATE marketplace_orders SET stock_state = 'returned' WHERE id = ?`, [order.id]);
      await recordMove('order_returned', 0, curAvail, `Retour client — commande #${ref}`);
    }
    await syncDeliveredSales();
  }
}

export async function evaluateSellerPromoCode(
  db: any,
  rawCode: string,
  sellerSubtotals: Record<string, number>
): Promise<{
  valid: boolean;
  error?: string;
  promo?: {
    id: string;
    seller_id: string;
    title: string;
    code: string;
    discount_type: 'percent' | 'fixed';
    discount_value: number;
    min_purchase: number;
    usage_count: number;
    usage_limit: number;
  };
  eligibleSubtotal?: number;
  discountAmount?: number;
}> {
  await ensureSellerCenterTables(db);
  const cleanCode = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (!cleanCode) {
    return { valid: false, error: 'Veuillez saisir un code promo.' };
  }

  const sellerIds = Object.keys(sellerSubtotals).filter((k) => k && Number(sellerSubtotals[k] || 0) > 0);
  if (sellerIds.length === 0) {
    return { valid: false, error: 'Aucun article éligible dans votre commande.' };
  }

  const placeholders = sellerIds.map(() => '?').join(', ');
  const rows = await safeAll(
    db,
    `SELECT * FROM seller_promotions
     WHERE UPPER(TRIM(code)) = ? AND seller_id IN (${placeholders})
     ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at DESC
     LIMIT 5`,
    [cleanCode, ...sellerIds]
  );

  if (rows.length === 0) {
    return { valid: false, error: 'Code promo introuvable pour cette boutique.' };
  }

  const promo = rows[0];
  const status = String(promo.status || 'active').toLowerCase();
  if (status !== 'active') {
    return { valid: false, error: 'Ce code promo est actuellement désactivé par le vendeur.' };
  }

  const today = new Date().toISOString().slice(0, 10);
  const startDate = String(promo.start_date || '').trim().slice(0, 10);
  const endDate = String(promo.end_date || '').trim().slice(0, 10);
  if (startDate && today < startDate) {
    return { valid: false, error: `Ce code promo sera valable à partir du ${startDate}.` };
  }
  if (endDate && today > endDate) {
    return { valid: false, error: 'Ce code promo a expiré.' };
  }

  const usageCount = Math.max(0, Number(promo.usage_count || 0));
  const usageLimit = Math.max(0, Number(promo.usage_limit || 0));
  if (usageLimit > 0 && usageCount >= usageLimit) {
    return { valid: false, error: "Ce code promo a atteint sa limite d'utilisations." };
  }

  const sellerId = String(promo.seller_id || '');
  const eligibleSubtotal = Math.max(0, Math.round(Number(sellerSubtotals[sellerId] || 0)));
  const minPurchase = Math.max(0, Math.round(Number(promo.min_purchase || 0)));
  if (minPurchase > 0 && eligibleSubtotal < minPurchase) {
    return {
      valid: false,
      error: `Montant minimum requis chez cette boutique : ${minPurchase.toLocaleString('fr-FR')} FCFA.`,
    };
  }

  const discountType: 'percent' | 'fixed' = String(promo.discount_type || 'percent') === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Number(promo.discount_value || 0);
  const discountAmount =
    discountType === 'percent'
      ? Math.min(eligibleSubtotal, Math.round((eligibleSubtotal * Math.min(90, Math.max(1, discountValue))) / 100))
      : Math.min(eligibleSubtotal, Math.max(0, Math.round(discountValue)));

  if (discountAmount <= 0) {
    return { valid: false, error: 'Ce code promo ne génère aucune remise sur cette commande.' };
  }

  return {
    valid: true,
    promo: {
      id: String(promo.id),
      seller_id: sellerId,
      title: String(promo.title || cleanCode),
      code: cleanCode,
      discount_type: discountType,
      discount_value: discountValue,
      min_purchase: minPurchase,
      usage_count: usageCount,
      usage_limit: usageLimit,
    },
    eligibleSubtotal,
    discountAmount,
  };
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

  // Authentification JWT cryptographique STRICTE (ZÉRO confiance en x-user-id ou ?userId= falsifiables !)
  let body: any = {};
  if (method !== 'GET' && method !== 'HEAD') {
    body = await request.json().catch(() => ({}));
  }

  const authPayload = await ctx.getAuthUser(request, ctx.rawEnv);
  const actorUserId = String(authPayload?.userId || authPayload?.id || '').trim();
  if (!actorUserId || actorUserId === 'default-user') {
    return errorResponse('Authentification JWT requise. Veuillez vous reconnecter à votre compte StudyCloud.', 401, origin);
  }

  const actorUserRow = await safeFirst(
    db,
    'SELECT id, name, email, phone, avatar_url, is_blocked FROM users WHERE id = ?',
    [actorUserId]
  );
  if (!actorUserRow || Number(actorUserRow.is_blocked || 0) === 1) {
    return errorResponse('Compte utilisateur introuvable ou suspendu.', 403, origin);
  }
  const actorDisplayName = String(actorUserRow.name || 'Utilisateur').trim();
  const actorEmailLower = String(actorUserRow.email || '').trim().toLowerCase();
  const clientIp = String(request.headers.get('CF-Connecting-IP') || 'unknown').slice(0, 64);

  // ==========================================================================
  // 0. ROUTES COLLABORATION (INDÉPENDANTES DU PROPRIÉTAIRE DE LA BOUTIQUE)
  // ==========================================================================
  if (path === '/api/seller/collab/workspaces' && method === 'GET') {
    const [ownShop, collabRows] = await Promise.all([
      safeFirst(
        db,
        'SELECT user_id, shop_name, shop_avatar_url, shop_category, is_verified, verification_status, is_blocked FROM shop_profiles WHERE user_id = ?',
        [actorUserId]
      ),
      safeAll(
        db,
        `SELECT tm.id AS member_id, tm.seller_id AS shop_id, tm.role, tm.permissions_json, tm.status, tm.joined_at, tm.last_seen_at,
                sp.shop_name, sp.shop_avatar_url, sp.shop_category, sp.is_verified, sp.is_blocked
         FROM seller_team_members tm
         INNER JOIN shop_profiles sp ON sp.user_id = tm.seller_id
         WHERE tm.employee_user_id = ? AND tm.joined_at != ''
         ORDER BY tm.joined_at DESC`,
        [actorUserId]
      ),
    ]);

    // Anti-doublon automatique : si par erreur deux lignes existent pour la même boutique + utilisateur, on supprime le doublon
    const seenShopIds = new Set<string>();
    const collaborations: any[] = [];
    for (const row of collabRows) {
      const sid = String(row.shop_id || '');
      if (seenShopIds.has(sid)) {
        await safeExec(db, 'DELETE FROM seller_team_members WHERE id = ?', [row.member_id]);
        continue;
      }
      seenShopIds.add(sid);
      collaborations.push({
        member_id: row.member_id,
        shop_id: sid,
        shop_name: row.shop_name || 'Boutique',
        shop_avatar_url: row.shop_avatar_url || '',
        shop_category: row.shop_category || '',
        is_verified: Number(row.is_verified || 0),
        is_blocked: Number(row.is_blocked || 0),
        role: row.role || 'Collaborateur',
        permissions: parseJsonSafe<string[]>(row.permissions_json, []),
        status: row.status || 'active',
        joined_at: row.joined_at || '',
      });
    }

    return jsonResponse(
      {
        success: true,
        actor: {
          id: actorUserId,
          name: actorDisplayName,
          email: String(actorUserRow?.email || ''),
          phone: String(actorUserRow?.phone || ''),
        },
        ownShop: ownShop
          ? {
              shop_id: ownShop.user_id,
              shop_name: ownShop.shop_name,
              shop_avatar_url: ownShop.shop_avatar_url || '',
              shop_category: ownShop.shop_category || '',
              is_verified: Number(ownShop.is_verified || 0),
              verification_status: ownShop.verification_status || (ownShop.is_verified ? 'verified' : 'unverified'),
              is_blocked: Number(ownShop.is_blocked || 0),
            }
          : null,
        collaborations,
      },
      200,
      origin
    );
  }

  if (path === '/api/seller/collab/join' && method === 'POST') {
    // Protection anti-brute-force : max 5 tentatives échouées par 15 minutes par compte et par IP
    const rlUserKey = `join_u_${actorUserId}`;
    const rlIpKey = `join_ip_${clientIp}`;
    const window15m = 15 * 60 * 1000;
    if ((await isRateLimited(db, rlUserKey, 5, window15m)) || (await isRateLimited(db, rlIpKey, 10, window15m))) {
      return errorResponse(
        'Trop de tentatives incorrectes détectées. Par mesure de sécurité, veuillez patienter 15 minutes avant de réessayer.',
        429,
        origin
      );
    }

    const inputShopName = cleanPlainText(body.shop_name, 120);
    const inputOwnerEmail = cleanPlainText(body.owner_email || body.email, 160).toLowerCase();
    const inputOwnerName = cleanPlainText(body.owner_name || body.user_name, 120);
    const inputCode = cleanPlainText(body.secret_code, 48).toUpperCase();

    if (!inputShopName || !inputOwnerEmail || !inputOwnerName || !inputCode) {
      return errorResponse(
        'Veuillez renseigner le nom de la boutique, l’email du propriétaire, le nom d’utilisateur du propriétaire et le code secret.',
        400,
        origin
      );
    }

    const recordJoinFail = async () => {
      await Promise.all([
        recordRateLimitHit(db, rlUserKey, window15m),
        recordRateLimitHit(db, rlIpKey, window15m),
      ]);
    };

    // 1. Rechercher le code secret unique + infos du PROPRIÉTAIRE de la boutique en base D1
    const matchingMembers = await safeAll(
      db,
      `SELECT tm.*,
              sp.shop_name, sp.shop_avatar_url, sp.shop_category, sp.email AS shop_pro_email, sp.is_blocked,
              owner_u.name AS owner_user_name, owner_u.email AS owner_user_email
       FROM seller_team_members tm
       INNER JOIN shop_profiles sp ON sp.user_id = tm.seller_id
       INNER JOIN users owner_u ON owner_u.id = tm.seller_id
       WHERE UPPER(TRIM(tm.invite_code)) = ?`,
      [inputCode]
    );

    if (matchingMembers.length === 0) {
      await recordJoinFail();
      return errorResponse('Code secret invalide, supprimé ou inexistant.', 404, origin);
    }

    // Sécurité anti-doublon : si deux enregistrements partagent par erreur le même code, supprimer le doublon automatiquement
    if (matchingMembers.length > 1) {
      for (const extra of matchingMembers.slice(1)) {
        await safeExec(db, 'DELETE FROM seller_team_members WHERE id = ?', [extra.id]);
      }
    }
    const member = matchingMembers[0];

    if (String(member.seller_id) === actorUserId) {
      return errorResponse('Vous êtes déjà propriétaire de cette boutique.', 400, origin);
    }

    if (Number(member.is_blocked || 0) === 1) {
      return errorResponse('Cette boutique est actuellement suspendue par la modération.', 403, origin);
    }

    // 2. Vérifier le NOM EXACT de la boutique
    if (String(member.shop_name || '').trim().toLowerCase() !== inputShopName.toLowerCase()) {
      await recordJoinFail();
      return errorResponse('Le nom de la boutique ne correspond pas à ce code secret.', 400, origin);
    }

    // 3. Vérifier l'EMAIL DU PROPRIÉTAIRE de la boutique (compte StudyCloud du propriétaire ou email pro boutique)
    const ownerAccountEmail = String(member.owner_user_email || '').trim().toLowerCase();
    const shopProEmail = String(member.shop_pro_email || '').trim().toLowerCase();
    if (inputOwnerEmail !== ownerAccountEmail && (!shopProEmail || inputOwnerEmail !== shopProEmail)) {
      await recordJoinFail();
      return errorResponse('L’email du propriétaire de la boutique est incorrect.', 400, origin);
    }

    // 4. Vérifier le NOM D'UTILISATEUR DU PROPRIÉTAIRE de la boutique
    const normInputOwnerName = inputOwnerName.toLowerCase().replace(/\s+/g, ' ');
    const normActualOwnerName = String(member.owner_user_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!normActualOwnerName || normInputOwnerName !== normActualOwnerName) {
      await recordJoinFail();
      return errorResponse('Le nom d’utilisateur du propriétaire de la boutique est incorrect.', 400, origin);
    }

    // 5. Vérifier que le collaborateur n'est pas bloqué
    if (String(member.status || 'active') === 'blocked') {
      return errorResponse(
        'Votre accès collaborateur sur cette boutique a été bloqué par l’administrateur de la boutique.',
        403,
        origin
      );
    }

    // 6. Double sécurité anti-usurpation : vérifier que le COMPTE STUDYCLOUD CONNECTÉ est bien le collaborateur invité !
    const invitedEmail = String(member.email || '').trim().toLowerCase();
    if (member.employee_user_id && String(member.employee_user_id) !== actorUserId) {
      await recordJoinFail();
      await logSellerAction(
        db,
        String(member.seller_id),
        actorDisplayName,
        'Tentative bloquée : mauvais compte StudyCloud',
        `Un autre compte (${actorEmailLower}) a tenté d’utiliser le code de ${member.name}`,
        actorUserId,
        'settings',
        'security'
      );
      return errorResponse(
        'Ce code secret est strictement attribué à un autre compte StudyCloud et ne peut pas être utilisé par votre compte.',
        403,
        origin
      );
    }
    if (invitedEmail && actorEmailLower && invitedEmail !== actorEmailLower) {
      await recordJoinFail();
      return errorResponse(
        'Votre compte StudyCloud connecté ne correspond pas à l’email du collaborateur autorisé pour ce code.',
        403,
        origin
      );
    }
    if (
      Number(member.invite_code_claimed || 0) === 1 &&
      member.invite_code_claimed_by &&
      String(member.invite_code_claimed_by) !== actorUserId
    ) {
      await recordJoinFail();
      return errorResponse(
        'Ce code secret a déjà été utilisé par un autre utilisateur. Un code ne peut jamais servir pour deux personnes.',
        409,
        origin
      );
    }

    await Promise.all([clearRateLimit(db, rlUserKey), clearRateLimit(db, rlIpKey)]);

    // 7. Fermer toute autre session active pour ce collaborateur (unicité de session)
    const nowIso = new Date().toISOString();
    const dayKey = nowIso.slice(0, 10);
    const monthKey = nowIso.slice(0, 7);
    const sessionToken = generateSecretToken('csess');

    await safeExec(
      db,
      `UPDATE seller_team_sessions SET is_active = 0, logout_at = CASE WHEN logout_at = '' THEN ? ELSE logout_at END
       WHERE member_id = ? AND is_active = 1`,
      [nowIso, member.id]
    );

    // 8. Valider la jonction en base D1
    await db
      .prepare(
        `UPDATE seller_team_members
         SET employee_user_id = ?,
             phone = COALESCE(NULLIF(?, ''), phone),
             invite_code_claimed = 1,
             invite_code_claimed_by = ?,
             invite_code_claimed_at = CASE WHEN invite_code_claimed_at = '' THEN ? ELSE invite_code_claimed_at END,
             joined_at = CASE WHEN joined_at = '' THEN ? ELSE joined_at END,
             active_session_token = ?,
             last_login_at = ?,
             last_seen_at = ?
         WHERE id = ?`
      )
      .bind(
        actorUserId,
        String(actorUserRow?.phone || ''),
        actorUserId,
        nowIso,
        nowIso,
        sessionToken,
        nowIso,
        nowIso,
        member.id
      )
      .run();

    // 9. Enregistrer la session datée (jour / mois / heure)
    const sessId = `tsess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await safeExec(
      db,
      `INSERT INTO seller_team_sessions (id, seller_id, member_id, employee_user_id, session_token, login_at, last_seen_at, day_key, month_key, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [sessId, member.seller_id, member.id, actorUserId, sessionToken, nowIso, nowIso, dayKey, monthKey]
    );

    await logSellerAction(
      db,
      String(member.seller_id),
      actorDisplayName,
      'Connexion collaborateur réussie',
      `A rejoint la boutique « ${member.shop_name} » (${member.role})`,
      actorUserId,
      'overview',
      'login'
    );

    return jsonResponse(
      {
        success: true,
        message: `Boutique « ${member.shop_name} » rejointe avec succès !`,
        sessionToken,
        shop: {
          shop_id: String(member.seller_id),
          shop_name: member.shop_name,
          shop_avatar_url: member.shop_avatar_url || '',
          shop_category: member.shop_category || '',
          role: member.role,
          permissions: parseJsonSafe<string[]>(member.permissions_json, []),
        },
      },
      200,
      origin
    );
  }

  // ==========================================================================
  // RÉSOLUTION STRICTE DU CONTEXTE BOUTIQUE (PROPRIÉTAIRE VS COLLABORATEUR)
  // ==========================================================================
  const requestedShopId = String(
    request.headers.get('X-Seller-Shop-Id') ||
      request.headers.get('x-seller-shop-id') ||
      url.searchParams.get('shopId') ||
      ''
  ).trim();
  const collabSessionToken = String(
    request.headers.get('X-Collab-Session-Token') ||
      request.headers.get('x-collab-session-token') ||
      ''
  ).trim();

  let sellerId = actorUserId;
  let isCollaborator = false;
  let collabMember: any = null;
  let activePermissions: string[] = [...ALL_SELLER_MENU_PERMISSIONS];
  let actorLabel = actorDisplayName || 'Propriétaire';

  if (requestedShopId && requestedShopId !== actorUserId) {
    // Vérifier en base de données l'accès collaborateur réel
    const memberRows = await safeAll(
      db,
      `SELECT tm.*, COALESCE(NULLIF(u.phone, ''), tm.phone) AS live_phone,
              COALESCE(NULLIF(u.name, ''), tm.name) AS live_name
       FROM seller_team_members tm
       LEFT JOIN users u ON u.id = tm.employee_user_id
       WHERE tm.seller_id = ? AND tm.employee_user_id = ? AND tm.joined_at != ''
       ORDER BY tm.joined_at ASC`,
      [requestedShopId, actorUserId]
    );

    if (memberRows.length === 0) {
      return jsonResponse(
        {
          success: false,
          code: 'COLLAB_REMOVED',
          error: "Vous n'avez plus accès à cette boutique. Contactez l'administrateur de la boutique.",
        },
        403,
        origin
      );
    }

    // Sécurité anti-doublon : supprimer tout doublon si présent
    if (memberRows.length > 1) {
      for (const dup of memberRows.slice(1)) {
        await safeExec(db, 'DELETE FROM seller_team_members WHERE id = ?', [dup.id]);
      }
    }

    collabMember = memberRows[0];

    if (String(collabMember.status || 'active') === 'blocked') {
      return jsonResponse(
        {
          success: false,
          code: 'COLLAB_BLOCKED',
          error: "Votre accès collaborateur a été bloqué par l'administrateur de la boutique.",
        },
        403,
        origin
      );
    }

    // Vérifier aussi qu'aucun deuxième utilisateur n'est connecté avec le même code secret
    if (collabMember.invite_code) {
      const duplicateCodeUsers = await safeAll(
        db,
        `SELECT id, employee_user_id FROM seller_team_members
         WHERE invite_code = ? AND id != ?`,
        [collabMember.invite_code, collabMember.id]
      );
      if (duplicateCodeUsers.length > 0) {
        for (const extra of duplicateCodeUsers) {
          await safeExec(db, 'DELETE FROM seller_team_members WHERE id = ?', [extra.id]);
        }
      }
    }

    // Maintenir une seule session active par collaborateur et mettre à jour la présence
    const nowIso = new Date().toISOString();
    let effectiveToken = collabSessionToken || String(collabMember.active_session_token || '');
    if (!effectiveToken) {
      effectiveToken = generateSecretToken('csess');
    }
    if (collabMember.active_session_token && collabSessionToken && collabMember.active_session_token !== collabSessionToken) {
      // Fermer l'ancienne session concurrente
      await safeExec(
        db,
        `UPDATE seller_team_sessions SET is_active = 0, logout_at = ? WHERE member_id = ? AND session_token != ? AND is_active = 1`,
        [nowIso, collabMember.id, collabSessionToken]
      );
    }
    await safeExec(
      db,
      `UPDATE seller_team_members SET last_seen_at = ?, active_session_token = ? WHERE id = ?`,
      [nowIso, effectiveToken, collabMember.id]
    );
    const activeSess = await safeFirst(
      db,
      `SELECT id FROM seller_team_sessions WHERE member_id = ? AND is_active = 1 ORDER BY login_at DESC LIMIT 1`,
      [collabMember.id]
    );
    if (activeSess) {
      await safeExec(db, `UPDATE seller_team_sessions SET last_seen_at = ? WHERE id = ?`, [nowIso, activeSess.id]);
    } else {
      const sessId = `tsess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await safeExec(
        db,
        `INSERT INTO seller_team_sessions (id, seller_id, member_id, employee_user_id, session_token, login_at, last_seen_at, day_key, month_key, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [sessId, requestedShopId, collabMember.id, actorUserId, effectiveToken, nowIso, nowIso, nowIso.slice(0, 10), nowIso.slice(0, 7)]
      );
      await safeExec(db, `UPDATE seller_team_members SET last_login_at = ? WHERE id = ?`, [nowIso, collabMember.id]);
    }

    sellerId = requestedShopId;
    isCollaborator = true;
    activePermissions = parseJsonSafe<string[]>(collabMember.permissions_json, []);
    actorLabel = `${collabMember.live_name || actorDisplayName} (${collabMember.role || 'Collaborateur'})`;

    // Bloquer les routes réservées au propriétaire (gestion équipe, codes, vérification)
    if (
      path.startsWith('/api/seller/settings/team') ||
      path === '/api/seller/settings/verification-request' ||
      path === '/api/seller/admin-messages/read'
    ) {
      return jsonResponse(
        {
          success: false,
          code: 'OWNER_ONLY',
          error: "Cette section est strictement réservée à l'administrateur propriétaire de la boutique.",
        },
        403,
        origin
      );
    }

    // Vérification stricte par menu avant toute action API
    const requiredMenus = resolveRequiredMenusForRoute(path);
    if (requiredMenus && !requiredMenus.some((m) => activePermissions.includes(m))) {
      return jsonResponse(
        {
          success: false,
          code: 'MENU_FORBIDDEN',
          menu: requiredMenus[0],
          error: "Vous n'êtes pas autorisé à accéder à ce menu. Demandez l'accès à l'administrateur de la boutique.",
        },
        403,
        origin
      );
    }
  }

  // ==========================================================================
  // CONTRÔLE STRICT DU QUOTA DE STOCKAGE STUDYCLOUD (D1 + R2) — RIEN DE GRATUIT
  // ==========================================================================
  // La vente est gratuite, mais 100 % de l'occupation D1/R2 est facturée au
  // propriétaire de la boutique (sellerId). On ne bloque jamais les suppressions,
  // les déconnexions ou les libérations d'espace.
  const isStorageFreeingOrControlRoute =
    method === 'GET' ||
    method === 'HEAD' ||
    method === 'DELETE' ||
    path.endsWith('/delete') ||
    path.endsWith('/delete-draft') ||
    path === '/api/seller/collab/heartbeat' ||
    path === '/api/seller/collab/check-menu' ||
    path === '/api/seller/collab/logout' ||
    path === '/api/seller/admin-messages/read' ||
    path === '/api/seller/settings/team/lookup-user' ||
    path === '/api/seller/ads/currency' ||
    path === '/api/seller/ads/status' ||
    path === '/api/seller/promotions/status' ||
    path === '/api/seller/settings/team/toggle' ||
    path === '/api/seller/wallet/payout-methods/default' ||
    (path === '/api/seller/products/bulk' && ['delete', 'archive', 'draft'].includes(String(body?.action || '').toLowerCase()));

  if (!isStorageFreeingOrControlRoute && ctx.checkStorageQuota) {
    let incomingBytes = 256;
    try {
      const serialized = JSON.stringify(body || {});
      incomingBytes = Math.max(256, new TextEncoder().encode(serialized).byteLength + 160);
    } catch {
      incomingBytes = 512;
    }
    const quotaCheck = await ctx.checkStorageQuota(sellerId, incomingBytes);
    if (!quotaCheck.allowed) {
      return jsonResponse(
        {
          success: false,
          code: 'STORAGE_LIMIT_EXCEEDED',
          isStorageLimitExceeded: true,
          error:
            quotaCheck.error ||
            "L'espace de stockage StudyCloud de cette boutique est plein. Libérez de l'espace ou augmentez votre forfait stockage pour continuer à enregistrer des données.",
          totalAllowedMb: quotaCheck.totalAllowedMb,
          totalUsedMb: quotaCheck.totalUsedMb,
        },
        413,
        origin
      );
    }
  }

  const executeSellerRoute = async (): Promise<Response> => {
  // Endpoints de présence / vérification menu / déconnexion collaborateur
  if (path === '/api/seller/collab/check-menu' && method === 'POST') {
    const menuId = String(body.menu_id || 'overview').trim();
    const menuLabel = String(body.menu_label || menuId).trim();
    if (isCollaborator && !activePermissions.includes(menuId)) {
      await logSellerAction(
        db,
        sellerId,
        actorLabel,
        'Tentative accès menu non autorisé',
        `Menu refusé : ${menuLabel}`,
        actorUserId,
        menuId,
        'security'
      );
      return jsonResponse(
        {
          success: false,
          allowed: false,
          code: 'MENU_FORBIDDEN',
          error: "Vous n'êtes pas autorisé à accéder à ce menu. Demandez l'accès à l'administrateur de la boutique.",
        },
        403,
        origin
      );
    }
    if (isCollaborator) {
      await logSellerAction(
        db,
        sellerId,
        actorLabel,
        `Menu ouvert : ${menuLabel}`,
        `Accès vérifié par la base de données`,
        actorUserId,
        menuId,
        'menu_visit'
      );
    }
    return jsonResponse({ success: true, allowed: true, permissions: activePermissions }, 200, origin);
  }

  if (path === '/api/seller/collab/heartbeat' && method === 'POST') {
    return jsonResponse(
      {
        success: true,
        isCollaborator,
        permissions: activePermissions,
        status: collabMember?.status || 'active',
        serverTime: new Date().toISOString(),
      },
      200,
      origin
    );
  }

  if (path === '/api/seller/collab/logout' && method === 'POST') {
    if (isCollaborator && collabMember) {
      const nowIso = new Date().toISOString();
      await safeExec(
        db,
        `UPDATE seller_team_sessions SET is_active = 0, logout_at = ? WHERE member_id = ? AND is_active = 1`,
        [nowIso, collabMember.id]
      );
      await safeExec(
        db,
        `UPDATE seller_team_members SET last_logout_at = ?, active_session_token = '' WHERE id = ?`,
        [nowIso, collabMember.id]
      );
      await logSellerAction(
        db,
        sellerId,
        actorLabel,
        'Déconnexion collaborateur',
        'A quitté l’espace de la boutique',
        actorUserId,
        '',
        'logout'
      );
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  // ==========================================================================
  // 1. GET /api/seller/bootstrap — Tableau complet en 1 appel
  // ==========================================================================
  if (path === '/api/seller/bootstrap' && method === 'GET') {
    const period = url.searchParams.get('period') || '30d';
    const customStart = url.searchParams.get('start') || '';
    const customEnd = url.searchParams.get('end') || '';

    // Auto-publier les produits programmés dont l'heure de publication est arrivée
    await safeExec(
      db,
      `UPDATE products
       SET status = 'published', was_published = 1, updated_at = CURRENT_TIMESTAMP
       WHERE seller_id = ?
         AND status = 'scheduled'
         AND scheduled_publish_at != ''
         AND datetime(replace(scheduled_publish_at, 'T', ' ')) <= datetime('now')`,
      [sellerId]
    );

    const [
      shopProfile,
      productsRaw,
      ordersRaw,
      followersRows,
      interactionsRows,
      abandonedCartsRows,
      reviewsRaw,
      stockMovementsRaw,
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
      teamMembersRaw,
      teamSessionsRaw,
      activityLogsRaw,
      metaSettingsRaw,
      unreadMsgsRow,
      adminMessagesRaw,
      verificationRequestsRaw,
      marketplaceCategories,
      shopSpecialtiesCatalog,
      shopCategoriesRaw,
      productMessagesRows,
    ] = await Promise.all([
      safeFirst(db, 'SELECT * FROM shop_profiles WHERE user_id = ?', [sellerId]),
      safeAll(db, 'SELECT * FROM products WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM marketplace_orders WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(
        db,
        `SELECT sf.user_id, sf.created_at,
                COALESCE(NULLIF(u.name, ''), 'Client StudyCloud') AS user_name,
                COALESCE(u.phone, '') AS user_phone,
                COALESCE(u.avatar_url, '') AS user_avatar
         FROM seller_follows sf
         LEFT JOIN users u ON u.id = sf.user_id
         WHERE sf.seller_id = ? AND sf.user_id != ?
         ORDER BY sf.created_at DESC`,
        [sellerId, sellerId]
      ),
      safeAll(
        db,
        `SELECT i.product_id, i.user_id, i.interaction_type, COALESCE(i.device_type, 'mobile') AS device_type, i.created_at
         FROM user_product_interactions i
         INNER JOIN products p ON p.id = i.product_id
         WHERE p.seller_id = ? AND COALESCE(i.user_id, '') != ? AND COALESCE(i.user_id, '') != ''
         ORDER BY i.created_at DESC
         LIMIT 2000`,
        [sellerId, sellerId]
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
         WHERE p.seller_id = ? AND COALESCE(r.user_id, '') != ?
         ORDER BY r.created_at DESC
         LIMIT 200`,
        [sellerId, sellerId]
      ),
      safeAll(db, 'SELECT * FROM seller_stock_movements WHERE seller_id = ? ORDER BY created_at DESC LIMIT 150', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_ad_campaigns WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_promotions WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_wallet_transactions WHERE seller_id = ? ORDER BY created_at DESC LIMIT 200', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_payout_methods WHERE seller_id = ? ORDER BY is_default DESC, created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_payout_requests WHERE seller_id = ? ORDER BY created_at DESC LIMIT 100', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_videos WHERE seller_id = ? ORDER BY created_at DESC LIMIT 100', [sellerId]),
      Promise.resolve([]),
      safeAll(db, 'SELECT * FROM seller_customer_groups WHERE seller_id = ? ORDER BY created_at DESC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_quick_replies WHERE seller_id = ? ORDER BY created_at ASC', [sellerId]),
      safeAll(db, 'SELECT * FROM seller_announcements WHERE seller_id = ? ORDER BY created_at DESC LIMIT 60', [sellerId]),
      isCollaborator
        ? Promise.resolve([])
        : safeAll(
            db,
            `SELECT tm.*,
                    COALESCE(NULLIF(u.name, ''), tm.name) AS live_name,
                    COALESCE(NULLIF(u.phone, ''), tm.phone) AS live_phone,
                    COALESCE(NULLIF(u.email, ''), tm.email) AS live_email,
                    COALESCE(u.avatar_url, '') AS live_avatar_url
             FROM seller_team_members tm
             LEFT JOIN users u ON u.id = tm.employee_user_id
             WHERE tm.seller_id = ?
             ORDER BY tm.created_at DESC`,
            [sellerId]
          ),
      isCollaborator
        ? Promise.resolve([])
        : safeAll(
            db,
            'SELECT * FROM seller_team_sessions WHERE seller_id = ? ORDER BY login_at DESC LIMIT 300',
            [sellerId]
          ),
      safeAll(db, 'SELECT * FROM seller_activity_logs WHERE seller_id = ? ORDER BY created_at DESC LIMIT 200', [sellerId]),
      safeFirst(db, 'SELECT * FROM seller_meta_settings WHERE seller_id = ?', [sellerId]),
      safeFirst(
        db,
        `SELECT COALESCE(SUM(CASE WHEN participant_a = ? THEN unread_a ELSE unread_b END), 0) AS unread
         FROM cliptok_conversations
         WHERE participant_a = ? OR participant_b = ?`,
        [sellerId, sellerId, sellerId]
      ),
      isCollaborator
        ? Promise.resolve([])
        : safeAll(
            db,
            'SELECT * FROM seller_admin_messages WHERE seller_id = ? ORDER BY created_at DESC LIMIT 40',
            [sellerId]
          ),
      isCollaborator
        ? Promise.resolve([])
        : safeAll(
            db,
            'SELECT * FROM shop_verification_requests WHERE seller_id = ? ORDER BY created_at DESC LIMIT 15',
            [sellerId]
          ),
      ensureMarketplaceCategoriesSeeded(db),
      ensureShopSpecialtiesSeeded(db),
      safeAll(
        db,
        'SELECT * FROM seller_shop_categories WHERE seller_id = ? ORDER BY display_order ASC, name ASC',
        [sellerId]
      ),
      safeAll(
        db,
        `SELECT product_id, COUNT(*) AS cnt
         FROM cliptok_conversations
         WHERE (participant_a = ? OR participant_b = ?) AND COALESCE(product_id, '') != ''
         GROUP BY product_id`,
        [sellerId, sellerId]
      ),
    ]);

    // Auto-initialiser des réponses rapides si vide (Multi-Entrepôts supprimé)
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

    // Agrégation 100 % réelle des interactions, avis, messages et catégories boutique par produit
    const shopCatMap = new Map<string, string>();
    for (const sc of shopCategoriesRaw) {
      shopCatMap.set(String(sc.id), String(sc.name || ''));
    }

    // Déduplication stricte des interactions par (product_id, user_id, interaction_type) :
    // 1 utilisateur = 1 seule vue / 1 seul clic / 1 seul partage / 1 seul favori par produit !
    const seenInterKeys = new Set<string>();
    const dedupInteractionsRows: any[] = [];
    for (const inter of interactionsRows) {
      const pid = String(inter.product_id || '');
      const uKey = String(inter.user_id || '').trim();
      const itType = String(inter.interaction_type || 'view');
      if (!pid || !uKey || uKey === sellerId) continue;
      const dedupKey = `${pid}|${uKey}|${itType}`;
      if (seenInterKeys.has(dedupKey)) continue;
      seenInterKeys.add(dedupKey);
      dedupInteractionsRows.push(inter);
    }

    const interactionsByProd = new Map<string, any[]>();
    for (const inter of dedupInteractionsRows) {
      const pid = String(inter.product_id || '');
      if (!interactionsByProd.has(pid)) interactionsByProd.set(pid, []);
      interactionsByProd.get(pid)!.push(inter);
    }

    // Déduplication stricte des avis par (product_id, user_id) : 1 note max par utilisateur & par produit
    const seenReviewKeys = new Set<string>();
    const dedupReviewsRaw: any[] = [];
    for (const rv of reviewsRaw) {
      const pid = String(rv.product_id || '');
      const uKey = String(rv.user_id || '').trim();
      if (!pid || !uKey || uKey === sellerId) continue;
      const rk = `${pid}|${uKey}`;
      if (seenReviewKeys.has(rk)) continue;
      seenReviewKeys.add(rk);
      dedupReviewsRaw.push(rv);
    }

    const reviewsByProd = new Map<string, { sum: number; count: number }>();
    for (const rv of dedupReviewsRaw) {
      const pid = String(rv.product_id || '');
      const cur = reviewsByProd.get(pid) || { sum: 0, count: 0 };
      cur.sum += Number(rv.rating || 0);
      cur.count += 1;
      reviewsByProd.set(pid, cur);
    }

    // Ventes réelles par produit calculées STRICTEMENT sur les commandes livrées (status = 'delivered')
    const deliveredSalesByProd = new Map<string, number>();
    for (const o of ordersRaw) {
      if (String(o.status || '') === 'delivered') {
        const pid = String(o.product_id || '');
        deliveredSalesByProd.set(pid, (deliveredSalesByProd.get(pid) || 0) + Math.max(1, Number(o.quantity || 1)));
      }
    }

    const messagesByProd = new Map<string, number>();
    for (const pm of productMessagesRows) {
      messagesByProd.set(String(pm.product_id || ''), Number(pm.cnt || 0));
    }

    const cartsByProd = new Map<string, number>();
    for (const ci of abandonedCartsRows) {
      const pid = String(ci.product_id || '');
      cartsByProd.set(pid, (cartsByProd.get(pid) || 0) + 1);
    }

    // Normalisation produits + quality score + métriques 100 % réelles
    const products = productsRaw.map((p: any) => {
      const pid = String(p.id);
      const images = parseJsonSafe<string[]>(p.image_urls_json, []);
      const q = computeProductQualityScore(p);
      const priceNum = parsePriceNumber(p.price);
      const compareAt = Number(p.compare_at_price || 0);
      const discountPct =
        compareAt > priceNum && priceNum > 0
          ? Math.round(((compareAt - priceNum) / compareAt) * 100)
          : 0;

      const pInters = interactionsByProd.get(pid) || [];
      const uniqueImpressionSet = new Set<string>();
      const uniqueViewSet = new Set<string>();
      const uniqueClickSet = new Set<string>();
      const uniqueFavSet = new Set<string>();
      const uniqueShareSet = new Set<string>();
      const uniqueVisitorSet = new Set<string>();
      let realCartAddsFromInter = 0;
      let mobileCount = 0;
      let desktopCount = 0;
      const hourlyBuckets = [0, 0, 0, 0, 0, 0]; // 00-04, 04-08, 08-12, 12-16, 16-20, 20-24
      for (const it of pInters) {
        const itType = String(it.interaction_type || 'view');
        const uKey = String(it.user_id || '').trim();
        if (!uKey || uKey === sellerId) continue;
        if (itType === 'impression') uniqueImpressionSet.add(uKey);
        if (itType === 'view') uniqueViewSet.add(uKey);
        if (itType === 'click') uniqueClickSet.add(uKey);
        if (itType === 'favorite') uniqueFavSet.add(uKey);
        if (itType === 'share') uniqueShareSet.add(uKey);
        if (itType === 'impression' || itType === 'view' || itType === 'click') uniqueVisitorSet.add(uKey);
        if (itType === 'cart_add') realCartAddsFromInter += 1;
        if (itType === 'view' || itType === 'impression') {
          if (String(it.device_type || 'mobile') === 'desktop') desktopCount += 1;
          else mobileCount += 1;
          try {
            const rawTs = String(it.created_at || '');
            const iso = rawTs.includes('T') ? rawTs : rawTs.replace(' ', 'T') + (rawTs.endsWith('Z') ? '' : 'Z');
            const dt = new Date(iso);
            if (!isNaN(dt.getTime())) {
              const bucket = Math.min(5, Math.floor(dt.getUTCHours() / 4));
              hourlyBuckets[bucket] += 1;
            }
          } catch {}
        }
      }
      const uniqueImpressionsCount = Math.max(uniqueImpressionSet.size, Number(p.impressions_count || 0));
      const uniqueViewsCount = uniqueViewSet.size;
      const uniqueClicksCount = uniqueClickSet.size;
      const effectiveClicksOrViews = Math.max(uniqueViewsCount, uniqueClicksCount);
      const ctrPct =
        uniqueImpressionsCount > 0
          ? +Math.min(100, (effectiveClicksOrViews / uniqueImpressionsCount) * 100).toFixed(1)
          : 0;
      const uniqueFavsCount = uniqueFavSet.size;
      const uniqueSharesCount = uniqueShareSet.size;
      const deliveredSalesCount = deliveredSalesByProd.get(pid) || 0;
      const revStat = reviewsByProd.get(pid);
      const avgRating = revStat && revStat.count > 0 ? +(revStat.sum / revStat.count).toFixed(1) : 0;
      const reviewsCount = revStat ? revStat.count : 0;
      const totalDevices = mobileCount + desktopCount;
      const shopCatId = String(p.shop_category_id || '');
      const resolvedShopCatName = (shopCatId && shopCatMap.get(shopCatId)) || String(p.shop_category_name || '');

      return {
        ...p,
        commission_rate: 0,
        price_num: priceNum,
        compare_at_price: compareAt > priceNum ? compareAt : 0,
        original_price: Number(p.original_price || priceNum),
        was_published: Number(p.was_published || (p.status === 'published' ? 1 : 0)),
        discount_pct: discountPct,
        promo_price: compareAt > priceNum ? priceNum : 0,
        shop_category_id: shopCatId,
        shop_category_name: resolvedShopCatName,
        categories: (() => {
          const parsedCats = parseJsonSafe<string[]>(p.categories_json, []).filter(Boolean);
          if (parsedCats.length > 0) return parsedCats.slice(0, 3);
          return [String(p.category || '').trim(), String(p.subcategory || '').trim()].filter(Boolean).slice(0, 3);
        })(),
        images,
        imageUrl: images[0] || '',
        tags: parseJsonSafe<string[]>(p.tags_json, []),
        dimensions: parseJsonSafe<Record<string, any>>(p.dimensions_json, {}),
        package_dimensions: parseJsonSafe<Record<string, any>>(p.package_dimensions_json, {}),
        custom_specs: parseJsonSafe<any[]>(p.custom_specs_json, []),
        variants: parseJsonSafe<any[]>(p.variants_json, []),
        tiered_pricing: parseJsonSafe<any[]>(p.tiered_pricing_json, []),
        sale_mode: ['normal_with_wholesale', 'normal_only', 'wholesale_only'].includes(String(p.sale_mode || ''))
          ? String(p.sale_mode)
          : 'normal_only',
        unit: String(p.unit || 'Pièce'),
        units: parseJsonSafe<string[]>(p.units_json, []),
        unit_pricing: parseJsonSafe<any[]>(p.unit_pricing_json, []),
        wholesale_params: parseJsonSafe<any[]>(p.wholesale_params_json, []),
        product_label: String(p.product_label || ''),
        diff_prices: Boolean(Number(p.diff_prices || 0)),
        lifecycle: parseJsonSafe<any[]>(p.lifecycle_json, []),
        quality_score: q.score,
        quality_tips: q.tips,
        stock_qty: Number(p.stock_qty ?? 10),
        stock_reserved: Number(p.stock_reserved ?? 0),
        stock_in_transit: Number(p.stock_in_transit ?? 0),
        stock_defective: Number(p.stock_defective ?? 0),
        stock_returned: Number(p.stock_returned ?? 0),
        low_stock_threshold: Number(p.low_stock_threshold ?? 5),
        impressions_count: uniqueImpressionsCount,
        ctr: ctrPct,
        views: uniqueViewsCount,
        sales: deliveredSalesCount,
        favorites_count: uniqueFavsCount,
        clicks_count: uniqueClicksCount,
        shares_count: uniqueSharesCount,
        avg_rating: avgRating,
        reviews_count: reviewsCount,
        analytics: {
          impressions_count: uniqueImpressionsCount,
          ctr: ctrPct,
          unique_visitors: uniqueVisitorSet.size,
          clicks_count: uniqueClicksCount,
          cart_adds: Math.max(realCartAddsFromInter, cartsByProd.get(pid) || 0),
          favorites_count: uniqueFavsCount,
          shares_count: uniqueSharesCount,
          messages_count: messagesByProd.get(pid) || 0,
          avg_rating: avgRating,
          reviews_count: reviewsCount,
          mobile_count: mobileCount,
          desktop_count: desktopCount,
          mobile_pct: totalDevices > 0 ? Math.round((mobileCount / totalDevices) * 100) : 0,
          desktop_pct: totalDevices > 0 ? Math.round((desktopCount / totalDevices) * 100) : 0,
          hourly_views: [
            { h: '00h-04h', vues: hourlyBuckets[0] },
            { h: '04h-08h', vues: hourlyBuckets[1] },
            { h: '08h-12h', vues: hourlyBuckets[2] },
            { h: '12h-16h', vues: hourlyBuckets[3] },
            { h: '16h-20h', vues: hourlyBuckets[4] },
            { h: '20h-00h', vues: hourlyBuckets[5] },
          ],
        },
        status: p.moderation_status === 'rejected'
          ? 'refused'
          : p.moderation_status === 'suspended'
          ? 'suspended'
          : (p.status || 'published'),
      };
    });

    // Normalisation commandes + calcul portefeuille temps réel (Commission 0 % par défaut)
    const orders = ordersRaw.map((o: any) => {
      const total = Number(o.total_amount || 0) || (parsePriceNumber(o.product_price) * Number(o.quantity || 1));
      const comm = Math.max(0, Number(o.commission_amount || 0));
      const net = Number(o.net_seller_amount || 0) > 0 ? Number(o.net_seller_amount) : Math.max(0, total - comm);
      const payMethod = String(o.payment_method || 'Paiement à la livraison');
      const payStatus =
        String(o.payment_status || '') ||
        (o.status === 'delivered' ? 'paid' : o.status === 'refunded' ? 'refunded' : payMethod === 'Paiement à la livraison' ? 'cod' : 'pending');
      return {
        ...o,
        total_amount: total,
        shipping_fee: Math.max(0, Number(o.shipping_fee || 0)),
        commission_amount: comm,
        net_seller_amount: net,
        promo_code: String(o.promo_code || ''),
        discount_amount: Math.max(0, Number(o.discount_amount || 0)),
        payment_method: payMethod,
        payment_status: payStatus,
        carrier: String(o.carrier || ''),
        courier_phone: String(o.courier_phone || ''),
        tracking_number: String(o.tracking_number || ''),
        events: parseJsonSafe<any[]>(o.events_json, []),
      };
    });

    // Calcul financier autonome de la boutique (0 % commission StudyCloud, zéro retrait plateforme)
    const productCostMap = new Map<string, number>();
    for (const p of products) {
      productCostMap.set(String(p.id), Math.max(0, Number(p.cost_price || 0)));
    }

    const deliveredOrders = orders.filter((o: any) => o.status === 'delivered');
    const deliveredRevenue = deliveredOrders.reduce((acc: number, o: any) => acc + Number(o.total_amount || 0), 0);
    const deliveredNet = deliveredOrders.reduce((acc: number, o: any) => acc + Number(o.net_seller_amount || 0), 0);
    const productCostOfGoods = deliveredOrders.reduce(
      (acc: number, o: any) => acc + (productCostMap.get(String(o.product_id)) || 0) * Math.max(1, Number(o.quantity || 1)),
      0
    );
    const shippingFeesCollected = deliveredOrders.reduce((acc: number, o: any) => acc + Math.max(0, Number(o.shipping_fee || 0)), 0);

    const pendingOrderNet = orders
      .filter((o: any) => ['pending', 'new', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status))
      .reduce((acc: number, o: any) => acc + Number(o.total_amount || 0), 0);
    const totalCommission = orders
      .filter((o: any) => !['cancelled', 'refunded'].includes(o.status))
      .reduce((acc: number, o: any) => acc + Number(o.commission_amount || 0), 0);
    const totalRefunds = orders
      .filter((o: any) => ['returned', 'refunded'].includes(o.status))
      .reduce((acc: number, o: any) => acc + Number(o.total_amount || 0), 0);
    const totalAdSpend = adCampaignsRaw.reduce((acc: number, c: any) => acc + Number(c.spent || 0), 0);

    // Entrées & dépenses manuelles saisies par le vendeur dans sa comptabilité boutique
    const manualIncome = walletTxRaw
      .filter((t: any) => t.tx_type === 'manual_income' || (t.tx_type === 'sale' && t.status === 'available' && !String(t.id || '').startsWith('tx_ord_')))
      .reduce((acc: number, t: any) => acc + Math.max(0, Number(t.net_amount || 0)), 0);
    const manualExpenses = walletTxRaw
      .filter((t: any) => t.tx_type === 'expense')
      .reduce((acc: number, t: any) => acc + Math.abs(Number(t.net_amount || t.amount || 0)), 0);

    // Trésorerie nette encaissée & Bénéfice net estimé (100 % réel)
    const availableBalance = Math.max(0, Math.round(deliveredNet + manualIncome - manualExpenses - totalAdSpend));
    const estimatedNetProfit = Math.round(deliveredRevenue + manualIncome - productCostOfGoods - manualExpenses - totalCommission - totalAdSpend);

    // Répartition des encaissements par mode de paiement
    const byPaymentMethodMap: Record<string, { method: string; count: number; total: number }> = {};
    for (const o of deliveredOrders) {
      const m = String(o.payment_method || 'Paiement à la livraison');
      if (!byPaymentMethodMap[m]) byPaymentMethodMap[m] = { method: m, count: 0, total: 0 };
      byPaymentMethodMap[m].count += 1;
      byPaymentMethodMap[m].total += Number(o.total_amount || 0);
    }
    const byPaymentMethod = Object.values(byPaymentMethodMap).sort((a, b) => b.total - a.total);

    const hasPerm = (m: string) => !isCollaborator || activePermissions.includes(m);
    const verifStatus =
      shopProfile?.verification_status ||
      (Number(shopProfile?.is_verified || 0) === 1 ? 'verified' : 'unverified');

    const sessionsByMember = new Map<string, any[]>();
    for (const s of teamSessionsRaw) {
      const mid = String(s.member_id || '');
      if (!sessionsByMember.has(mid)) sessionsByMember.set(mid, []);
      sessionsByMember.get(mid)!.push(s);
    }

    const enrichedTeamMembers = teamMembersRaw.map((tm: any) => {
      const memberSessions = sessionsByMember.get(String(tm.id)) || [];
      return {
        id: tm.id,
        seller_id: tm.seller_id,
        employee_user_id: tm.employee_user_id || '',
        name: tm.live_name || tm.name || 'Collaborateur',
        phone: tm.live_phone || tm.phone || '',
        email: tm.live_email || tm.email || '',
        avatar_url: tm.live_avatar_url || '',
        role: tm.role || 'Collaborateur',
        permissions: parseJsonSafe<string[]>(tm.permissions_json, []),
        invite_code: tm.invite_code || '',
        invite_code_claimed: Number(tm.invite_code_claimed || 0),
        invite_code_claimed_at: tm.invite_code_claimed_at || '',
        joined_at: tm.joined_at || '',
        status: tm.status || 'active',
        is_online: isOnlineRecent(tm.last_seen_at, tm.last_logout_at),
        last_login_at: tm.last_login_at || '',
        last_seen_at: tm.last_seen_at || '',
        last_logout_at: tm.last_logout_at || '',
        blocked_at: tm.blocked_at || '',
        blocked_reason: tm.blocked_reason || '',
        created_at: tm.created_at || '',
        sessions_count: memberSessions.length,
      };
    });

    const parsedSec = parseJsonSafe<Record<string, any>>(metaSettingsRaw?.security_json, {
      loginAlerts: true,
      newOrderAlerts: true,
      verificationStatus: verifStatus,
    });

    return jsonResponse(
      {
        success: true,
        period,
        customStart,
        customEnd,
        sellerId,
        accessContext: {
          isCollaborator,
          actorUserId,
          actorName: actorDisplayName,
          actorEmail: String(actorUserRow.email || ''),
          shopOwnerId: sellerId,
          role: isCollaborator ? String(collabMember?.role || 'Collaborateur') : 'Propriétaire',
          permissions: activePermissions,
          memberId: collabMember?.id || '',
        },
        unreadMessages: hasPerm('messages_crm') || hasPerm('overview') ? Number(unreadMsgsRow?.unread || 0) : 0,
        shopProfile: shopProfile
          ? {
              ...shopProfile,
              shop_specialties: normalizeShopSpecialtiesInput(
                shopProfile.shop_specialties_json,
                shopProfile.shop_category
              ),
              verification_status: verifStatus,
              hours: parseJsonSafe<Record<string, any>>(shopProfile.hours_json, {}),
              featured_product_ids: parseJsonSafe<string[]>(shopProfile.featured_product_ids_json, []),
            }
          : null,
        stores: [],
        products:
          hasPerm('products') || hasPerm('inventory') || hasPerm('overview') || hasPerm('statistics') || hasPerm('ads') || hasPerm('promotions') || hasPerm('videos_lives') || hasPerm('invoices_docs')
            ? products
            : [],
        orders:
          hasPerm('orders') || hasPerm('inventory') || hasPerm('shipping_returns') || hasPerm('overview') || hasPerm('statistics') || hasPerm('finances') || hasPerm('invoices_docs') || hasPerm('messages_crm')
            ? orders
            : [],
        followers: hasPerm('loyalty') || hasPerm('overview') || hasPerm('statistics') ? followersRows : [],
        interactions: hasPerm('overview') || hasPerm('statistics') || hasPerm('products') ? dedupInteractionsRows : [],
        abandonedCarts:
          hasPerm('promotions') || hasPerm('overview')
            ? abandonedCartsRows.map((c: any) => ({
                ...c,
                product_image: parseJsonSafe<string[]>(c.image_urls_json, [])[0] || '',
                unit_price: parsePriceNumber(c.product_price),
              }))
            : [],
        reviews:
          hasPerm('reviews') || hasPerm('overview')
            ? dedupReviewsRaw.map((r: any) => ({
                ...r,
                media_urls: parseJsonSafe<string[]>(r.media_urls_json, []),
                product_image: parseJsonSafe<string[]>(r.product_image_json, [])[0] || '',
              }))
            : [],
        warehouses: [],
        stockMovements: hasPerm('inventory') ? stockMovementsRaw : [],
        suppliers: [],
        purchaseOrders: [],
        adCampaigns:
          hasPerm('ads') || hasPerm('overview') || hasPerm('statistics') || hasPerm('invoices_docs')
            ? adCampaignsRaw.map((c: any) => ({
                ...c,
                target_ids: parseJsonSafe<string[]>(c.target_ids_json, []),
                targeting: parseJsonSafe<Record<string, any>>(c.targeting_json, {}),
              }))
            : [],
        promotions: hasPerm('promotions')
          ? promotionsRaw.map((pr: any) => ({
              ...pr,
              tiers: parseJsonSafe<any[]>(pr.tiers_json, []),
              product_ids: parseJsonSafe<string[]>(pr.product_ids_json, []),
            }))
          : [],
        wallet: hasPerm('finances') || hasPerm('overview') || hasPerm('statistics') || hasPerm('invoices_docs')
          ? {
              pendingBalance: Math.round(pendingOrderNet),
              availableBalance,
              withdrawnBalance: Math.round(manualExpenses),
              deliveredRevenue: Math.round(deliveredRevenue),
              manualIncome: Math.round(manualIncome),
              manualExpenses: Math.round(manualExpenses),
              productCostOfGoods: Math.round(productCostOfGoods),
              shippingFeesCollected: Math.round(shippingFeesCollected),
              estimatedNetProfit,
              byPaymentMethod,
              totalRevenue: Math.round(deliveredRevenue),
              totalCommission: Math.round(totalCommission),
              totalAdSpend: Math.round(totalAdSpend),
              totalRefunds: Math.round(totalRefunds),
              transactions: hasPerm('finances') ? walletTxRaw : [],
              payoutMethods: hasPerm('finances') ? payoutMethodsRaw : [],
              payoutRequests: [],
            }
          : {
              pendingBalance: 0,
              availableBalance: 0,
              withdrawnBalance: 0,
              deliveredRevenue: 0,
              manualIncome: 0,
              manualExpenses: 0,
              productCostOfGoods: 0,
              shippingFeesCollected: 0,
              estimatedNetProfit: 0,
              byPaymentMethod: [],
              totalRevenue: 0,
              totalCommission: 0,
              totalAdSpend: 0,
              totalRefunds: 0,
              transactions: [],
              payoutMethods: [],
              payoutRequests: [],
            },
        videos: hasPerm('videos_lives') ? videosRaw : [],
        lives: [],
        customerGroups: hasPerm('messages_crm')
          ? customerGroupsRaw.map((g: any) => ({
              ...g,
              customer_ids: parseJsonSafe<string[]>(g.customer_ids_json, []),
            }))
          : [],
        quickReplies: hasPerm('messages_crm') ? quickReplies : [],
        announcements: hasPerm('loyalty') ? announcementsRaw : [],
        collections: [],
        marketplaceCategories,
        shopSpecialties: shopSpecialtiesCatalog,
        shopCategories:
          hasPerm('products') || hasPerm('inventory') || hasPerm('overview')
            ? shopCategoriesRaw.map((sc: any) => ({
                id: String(sc.id),
                seller_id: String(sc.seller_id),
                name: String(sc.name || ''),
                description: String(sc.description || ''),
                display_order: Number(sc.display_order || 0),
                product_count: products.filter((p: any) => String(p.shop_category_id || '') === String(sc.id)).length,
                created_at: sc.created_at,
              }))
            : [],
        teamMembers: enrichedTeamMembers,
        activityLogs: isCollaborator
          ? activityLogsRaw.filter((a: any) => String(a.actor_user_id || '') === actorUserId)
          : activityLogsRaw,
        adminMessages: adminMessagesRaw,
        verificationRequests: verificationRequestsRaw,
        metaSettings: {
          loyalty: parseJsonSafe<Record<string, any>>(metaSettingsRaw?.loyalty_json, {
            enabled: true,
            pointsPer1000Fcfa: 10,
            rewardThreshold: 100,
            rewardValueFcfa: 1000,
            referralBonusFcfa: 500,
          }),
          security: {
            loginAlerts: parsedSec?.loginAlerts !== false,
            newOrderAlerts: parsedSec?.newOrderAlerts !== false,
            verificationStatus: verifStatus,
            verificationJustification: shopProfile?.verification_justification || '',
            verificationRequestedAt: shopProfile?.verification_requested_at || '',
            verificationReviewedAt: shopProfile?.verification_reviewed_at || '',
          },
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
  // 2A. CATÉGORIES PERSONNELLES DE LA BOUTIQUE (CRÉATION / ÉDITION / SUPPRESSION)
  // ==========================================================================
  if (path === '/api/seller/shop-categories' && method === 'POST') {
    const catId = cleanPlainText(body.id || '', 80) || `scat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const catName = cleanPlainText(body.name, 60);
    const catDesc = cleanPlainText(body.description, 220);
    const displayOrder = Math.max(0, Math.min(999, parseInt(body.display_order ?? 0, 10) || 0));

    if (!catName || catName.length < 2) {
      return errorResponse('Le nom de la catégorie boutique doit contenir au moins 2 caractères.', 400, origin);
    }

    const existing = await safeFirst(
      db,
      'SELECT id, seller_id FROM seller_shop_categories WHERE id = ?',
      [catId]
    );
    if (existing && String(existing.seller_id) !== sellerId) {
      return errorResponse('Accès refusé à cette catégorie boutique.', 403, origin);
    }

    const dup = await safeFirst(
      db,
      'SELECT id FROM seller_shop_categories WHERE seller_id = ? AND LOWER(TRIM(name)) = LOWER(?) AND id != ?',
      [sellerId, catName, catId]
    );
    if (dup) {
      return errorResponse('Une catégorie de votre boutique porte déjà ce nom.', 409, origin);
    }

    if (existing) {
      await db
        .prepare(
          `UPDATE seller_shop_categories
           SET name = ?, description = ?, display_order = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND seller_id = ?`
        )
        .bind(catName, catDesc, displayOrder, catId, sellerId)
        .run();
      await safeExec(
        db,
        'UPDATE products SET shop_category_name = ? WHERE seller_id = ? AND shop_category_id = ?',
        [catName, sellerId, catId]
      );
    } else {
      await db
        .prepare(
          `INSERT INTO seller_shop_categories (id, seller_id, name, description, display_order)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(catId, sellerId, catName, catDesc, displayOrder)
        .run();
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      existing ? 'Catégorie boutique modifiée' : 'Catégorie boutique créée',
      catName,
      actorUserId,
      'products'
    );

    return jsonResponse(
      {
        success: true,
        category: {
          id: catId,
          seller_id: sellerId,
          name: catName,
          description: catDesc,
          display_order: displayOrder,
        },
      },
      existing ? 200 : 201,
      origin
    );
  }

  const delShopCatMatch = path.match(/^\/api\/seller\/shop-categories\/([^/]+)$/);
  if (delShopCatMatch && method === 'DELETE') {
    const catId = decodeURIComponent(delShopCatMatch[1]);
    const existing = await safeFirst(
      db,
      'SELECT id, name FROM seller_shop_categories WHERE id = ? AND seller_id = ?',
      [catId, sellerId]
    );
    if (!existing) return errorResponse('Catégorie boutique introuvable.', 404, origin);

    await safeExec(db, 'DELETE FROM seller_shop_categories WHERE id = ? AND seller_id = ?', [catId, sellerId]);
    await safeExec(
      db,
      `UPDATE products SET shop_category_id = '', shop_category_name = '' WHERE seller_id = ? AND shop_category_id = ?`,
      [sellerId, catId]
    );
    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      'Catégorie boutique supprimée',
      String(existing.name || catId),
      actorUserId,
      'products'
    );
    return jsonResponse({ success: true }, 200, origin);
  }

  // ==========================================================================
  // 2B. PRODUITS (CRÉATION / ÉDITION COMPLÈTE / PROMO AUTO POST-PUBLICATION / BULK)
  // ==========================================================================
  if (path === '/api/seller/products' && method === 'POST') {
    const shop = await safeFirst(db, 'SELECT * FROM shop_profiles WHERE user_id = ?', [sellerId]);
    if (shop?.is_blocked === 1) {
      return errorResponse(shop.block_reason || 'Votre boutique est suspendue.', 403, origin);
    }
    const id = cleanPlainText(body.id || '', 90) || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = await safeFirst(
      db,
      'SELECT id, seller_id, price, compare_at_price, original_price, was_published, status, video_url, lifecycle_json FROM products WHERE id = ?',
      [id]
    );
    if (existing && String(existing.seller_id) !== sellerId) {
      return errorResponse('Accès refusé à ce produit.', 403, origin);
    }

    // Validation & nettoyage stricts des champs obligatoires
    const title = cleanPlainText(body.title, 180);
    if (!title || title.length < 3) {
      return errorResponse('Le nom du produit est obligatoire (minimum 3 caractères).', 400, origin);
    }
    const description = cleanPlainText(body.description, 4000);
    if (!description || description.length < 10) {
      return errorResponse('La description détaillée du produit est obligatoire (minimum 10 caractères).', 400, origin);
    }

    const ALLOWED_CURRENCIES = ['FCFA', 'XOF', 'EUR', 'USD', 'GHS', 'NGN', 'MAD'];
    const currency = ALLOWED_CURRENCIES.includes(String(body.currency || 'FCFA').trim().toUpperCase())
      ? String(body.currency || 'FCFA').trim().toUpperCase()
      : 'FCFA';

    // Mode de vente DKD-MARKET (détail seul, détail + gros, gros uniquement)
    const ALLOWED_SALE_MODES = ['normal_with_wholesale', 'normal_only', 'wholesale_only'];
    const safeSaleMode = ALLOWED_SALE_MODES.includes(String(body.sale_mode || ''))
      ? String(body.sale_mode)
      : 'normal_only';
    const safeDiffPrices = body.diff_prices ? 1 : 0;
    const safeProductLabel = cleanPlainText(body.product_label || body.label || '', 40);

    // Nettoyage unités & grilles tarifaires détail (unit_pricing) & gros (wholesale_params)
    const sanitizeColorEntries = (arr: any) =>
      (Array.isArray(arr) ? arr : [])
        .slice(0, 30)
        .map((c: any) => ({
          value: cleanPlainText(c?.value || '', 40),
          linkedSize: cleanPlainText(c?.linkedSize || '', 40),
        }))
        .filter((c: any) => c.value);

    const sanitizeSizeEntries = (arr: any) =>
      (Array.isArray(arr) ? arr : [])
        .slice(0, 30)
        .map((s: any) => ({
          value: cleanPlainText(s?.value || '', 40),
          linkedColor: cleanPlainText(s?.linkedColor || '', 40),
        }))
        .filter((s: any) => s.value);

    const cleanUnitPricing = (Array.isArray(body.unit_pricing) ? body.unit_pricing : [])
      .slice(0, 12)
      .map((up: any) => {
        const uName = cleanPlainText(up?.unit || '', 40);
        const uAbbr = cleanPlainText(up?.unit_abbr || '', 16);
        const tiers = (Array.isArray(up?.tiers) ? up.tiers : [])
          .slice(0, 10)
          .map((t: any) => {
            const colors = sanitizeColorEntries(t?.colors);
            const sizes = sanitizeSizeEntries(t?.sizes);
            return {
              qty: Math.max(1, parseInt(String(t?.qty || 1), 10) || 1),
              price: Math.max(0, Math.round(Number(t?.price || 0))),
              ...(cleanPlainText(t?.color || '', 160) ? { color: cleanPlainText(t?.color, 160) } : {}),
              ...(cleanPlainText(t?.size || '', 160) ? { size: cleanPlainText(t?.size, 160) } : {}),
              ...(colors.length > 0 ? { colors } : {}),
              ...(sizes.length > 0 ? { sizes } : {}),
            };
          })
          .filter((t: any) => t.price > 0);
        return { unit: uName, ...(uAbbr ? { unit_abbr: uAbbr } : {}), tiers };
      })
      .filter((up: any) => up.unit && up.tiers.length > 0);

    const cleanWholesaleParams = (Array.isArray(body.wholesale_params) ? body.wholesale_params : [])
      .slice(0, 12)
      .map((wp: any) => {
        const uName = cleanPlainText(wp?.unit || '', 40);
        const uAbbr = cleanPlainText(wp?.unit_abbr || '', 16);
        const minOrd = Math.max(1, parseInt(String(wp?.min_order || 1), 10) || 1);
        const colors = sanitizeColorEntries(wp?.colors);
        const sizes = sanitizeSizeEntries(wp?.sizes);
        const tiers = (Array.isArray(wp?.tiers) ? wp.tiers : [])
          .slice(0, 8)
          .map((t: any) => ({
            from: Math.max(1, parseInt(String(t?.from || minOrd), 10) || minOrd),
            to: t?.to !== null && t?.to !== undefined && String(t.to).trim() !== '' && Number(t.to) > 0
              ? Math.max(1, parseInt(String(t.to), 10) || 0)
              : null,
            price: Math.max(0, Math.round(Number(t?.price || 0))),
          }))
          .filter((t: any) => t.price > 0)
          .sort((a: any, b: any) => a.from - b.from);
        return {
          unit: uName,
          ...(uAbbr ? { unit_abbr: uAbbr } : {}),
          min_order: tiers[0]?.from || minOrd,
          ...(cleanPlainText(wp?.color || '', 160) ? { color: cleanPlainText(wp?.color, 160) } : {}),
          ...(cleanPlainText(wp?.size || '', 160) ? { size: cleanPlainText(wp?.size, 160) } : {}),
          ...(colors.length > 0 ? { colors } : {}),
          ...(sizes.length > 0 ? { sizes } : {}),
          tiers,
        };
      })
      .filter((wp: any) => wp.unit && wp.tiers.length > 0);

    const rawUnitsList = Array.isArray(body.units)
      ? body.units.map((u: any) => cleanPlainText(typeof u === 'string' ? u : u?.name || '', 40)).filter(Boolean)
      : [];
    const derivedUnits = Array.from(
      new Set([
        ...rawUnitsList,
        ...cleanUnitPricing.map((u: any) => u.unit),
        ...cleanWholesaleParams.map((w: any) => w.unit),
      ])
    ).slice(0, 20);
    const safeMainUnit =
      cleanPlainText(body.unit || '', 40) ||
      derivedUnits[0] ||
      'Pièce';

    // Calcul du prix principal & gestion vente en gros uniquement / paliers détail
    let rawCatalogPrice = Math.round(parsePriceNumber(body.price));
    if (safeSaleMode === 'wholesale_only') {
      const firstWholesaleTierPrice = cleanWholesaleParams[0]?.tiers?.[0]?.price || 0;
      if (firstWholesaleTierPrice > 0) {
        rawCatalogPrice = firstWholesaleTierPrice;
      }
    } else if (safeDiffPrices === 1 && rawCatalogPrice <= 0) {
      const firstNormalTierPrice = cleanUnitPricing[0]?.tiers?.[0]?.price || 0;
      if (firstNormalTierPrice > 0) {
        rawCatalogPrice = firstNormalTierPrice;
      }
    }

    if (!Number.isFinite(rawCatalogPrice) || rawCatalogPrice <= 0 || rawCatalogPrice > 500_000_000) {
      return errorResponse(
        safeSaleMode === 'wholesale_only'
          ? 'Veuillez configurer au moins un palier de prix en gros valide (> 0).'
          : 'Veuillez renseigner un prix de vente valide (> 0).',
        400,
        origin
      );
    }

    // Prix promo explicite DKD-MARKET (si strictement inférieur au prix normal)
    const explicitPromoNum = Math.round(parsePriceNumber(body.promo_price));
    const hasExplicitPromo =
      safeSaleMode !== 'wholesale_only' &&
      safeDiffPrices === 0 &&
      explicitPromoNum > 0 &&
      explicitPromoNum < rawCatalogPrice;

    const priceNum = hasExplicitPromo ? explicitPromoNum : rawCatalogPrice;
    const priceText = `${priceNum} ${currency}`;

    // Validation stricte des photos (au moins 1 photo obligatoire + URL sécurisée)
    const rawImagesArr = Array.isArray(body.images) ? body.images : parseJsonSafe<string[]>(body.imageUrlsJson, []);
    const imagesArr = rawImagesArr
      .map((u: any) => sanitizeSafeMediaUrl(u))
      .filter(Boolean)
      .slice(0, 12);
    if (imagesArr.length === 0) {
      return errorResponse('Ajoutez au moins une photo valide du produit.', 400, origin);
    }
    const imagesJson = JSON.stringify(imagesArr);

    // Validation multi-catégories officielles Admin (1 obligatoire, jusqu'à 3 maximum par produit)
    const officialCategories = await ensureMarketplaceCategoriesSeeded(db);
    const universeByLower = new Map<string, any>();
    const subToUniverse = new Map<string, { subName: string; universeName: string }>();
    for (const c of officialCategories) {
      universeByLower.set(String(c.name || '').toLowerCase(), c);
      for (const s of Array.isArray(c.subcategories) ? c.subcategories : []) {
        const cleanSub = String(s || '').trim();
        if (cleanSub) subToUniverse.set(cleanSub.toLowerCase(), { subName: cleanSub, universeName: String(c.name) });
      }
    }

    const rawCategoriesInput: string[] = Array.isArray(body.categories) && body.categories.length > 0
      ? body.categories.map((x: any) => cleanPlainText(x, 100)).filter(Boolean)
      : [cleanPlainText(body.category, 100), cleanPlainText(body.subcategory, 100)].filter(Boolean);

    const dedupedCategories: string[] = [];
    let resolvedPrimaryUniverse = '';
    let resolvedFirstSub = cleanPlainText(body.subcategory, 100);

    for (const rawCat of rawCategoriesInput) {
      if (dedupedCategories.length >= 3) break;
      const low = rawCat.toLowerCase();
      const matchedUniv = universeByLower.get(low);
      const matchedSub = subToUniverse.get(low);
      let canonicalLabel = rawCat;
      if (matchedUniv) {
        canonicalLabel = String(matchedUniv.name);
        if (!resolvedPrimaryUniverse) resolvedPrimaryUniverse = canonicalLabel;
      } else if (matchedSub) {
        canonicalLabel = matchedSub.subName;
        if (!resolvedPrimaryUniverse) resolvedPrimaryUniverse = matchedSub.universeName;
        if (!resolvedFirstSub) resolvedFirstSub = matchedSub.subName;
      } else if (!existing && officialCategories.length > 0) {
        // Ignorer une catégorie non reconnue si on a déjà d'autres valides
        continue;
      }
      if (!dedupedCategories.some((x) => x.toLowerCase() === canonicalLabel.toLowerCase())) {
        dedupedCategories.push(canonicalLabel);
      }
    }

    if (dedupedCategories.length === 0) {
      const requestedCategory = cleanPlainText(body.category, 100);
      if (!requestedCategory) {
        return errorResponse('Veuillez choisir entre 1 et 3 catégories officielles pour publier cet article.', 400, origin);
      }
      if (!existing && officialCategories.length > 0) {
        return errorResponse('Catégorie non reconnue. Choisissez jusqu’à 3 catégories officielles proposées.', 400, origin);
      }
      dedupedCategories.push(requestedCategory);
      resolvedPrimaryUniverse = requestedCategory;
    }

    const safeCategories = dedupedCategories.slice(0, 3);
    const safeCategoriesJson = JSON.stringify(safeCategories);
    const safeCategory = resolvedPrimaryUniverse || safeCategories[0];
    const safeSubcategory = resolvedFirstSub || (safeCategories.find((x) => x.toLowerCase() !== safeCategory.toLowerCase()) || '');

    // Catégorie personnelle de la boutique (OPTIONNELLE, strictement scopée sellerId)
    let safeShopCatId = cleanPlainText(body.shop_category_id, 80);
    let safeShopCatName = '';
    if (safeShopCatId) {
      const shopCatRow = await safeFirst(
        db,
        'SELECT id, name FROM seller_shop_categories WHERE id = ? AND seller_id = ?',
        [safeShopCatId, sellerId]
      );
      if (shopCatRow) {
        safeShopCatId = String(shopCatRow.id);
        safeShopCatName = String(shopCatRow.name || '');
      } else {
        safeShopCatId = '';
      }
    }

    // Vidéo optionnelle (<= 60s vérifié côté client, URL sécurisée, suppression propre si clear_video ou vide)
    const safeVideoUrl = body.clear_video ? '' : sanitizeSafeMediaUrl(body.video_url);

    // Statut & Visibilité validés
    const allowedStatuses = ['published', 'draft', 'scheduled', 'hidden', 'archived'];
    const rawStatus = String(body.status || 'published').trim();
    const safeStatus = allowedStatuses.includes(rawStatus) ? rawStatus : 'published';
    const safeVisibility = String(body.visibility || 'public').trim() === 'private' ? 'private' : 'public';
    const safeScheduledAt = safeStatus === 'scheduled' ? cleanPlainText(body.scheduled_publish_at, 40) : '';

    const safeStockQty = Math.max(0, Math.min(999999, parseInt(String(body.stock_qty ?? 10), 10) || 0));
    const safeLowStock = Math.max(1, Math.min(10000, parseInt(String(body.low_stock_threshold ?? 5), 10) || 5));

    // =========================================================================
    // RÈGLE MÉTIER STRICTE PRIX BARRÉ / PROMO (-XX%) :
    // - JAMAIS lors de la première publication (création / brouillon jamais publié)
    // - UNIQUEMENT quand un produit DÉJÀ PUBLIÉ voit son prix RÉDUIT
    // - Si le vendeur AUGMENTE le prix -> promo supprimée (aucun prix barré / -%)
    // =========================================================================
    let nextWasPublished = safeStatus === 'published' ? 1 : 0;
    let nextOriginalPrice = hasExplicitPromo ? rawCatalogPrice : priceNum;
    let nextCompareAtPrice = hasExplicitPromo ? rawCatalogPrice : 0;
    let nextPromoPrice = hasExplicitPromo ? priceNum : 0;
    let priceEventNote = hasExplicitPromo
      ? `Prix promo configuré (-${Math.round(((rawCatalogPrice - priceNum) / rawCatalogPrice) * 100)}%) : ${rawCatalogPrice} → ${priceNum} ${currency}`
      : '';

    if (existing && !hasExplicitPromo) {
      const alreadyPublished =
        Number(existing.was_published || 0) === 1 || String(existing.status || 'published') === 'published';
      const prevPrice = Math.round(parsePriceNumber(existing.price));
      const prevCompareAt = Math.round(Number(existing.compare_at_price || 0));
      const prevOriginal = Math.round(Number(existing.original_price || 0)) || prevPrice;
      nextWasPublished = alreadyPublished || safeStatus === 'published' ? 1 : 0;

      if (!alreadyPublished) {
        // Toujours en brouillon jamais publié : aucun prix barré / promo
        nextOriginalPrice = priceNum;
        nextCompareAtPrice = 0;
        nextPromoPrice = 0;
      } else if (priceNum < prevPrice) {
        // RÉDUCTION DE PRIX sur un produit déjà publié -> active le prix barré + -XX% !
        nextCompareAtPrice = prevCompareAt > prevPrice ? prevCompareAt : prevPrice;
        nextOriginalPrice = prevOriginal > 0 ? prevOriginal : nextCompareAtPrice;
        nextPromoPrice = priceNum;
        const pct = Math.round(((nextCompareAtPrice - priceNum) / nextCompareAtPrice) * 100);
        priceEventNote = `Baisse de prix (-${pct}%) : ${nextCompareAtPrice} → ${priceNum} ${currency}`;
      } else if (priceNum > prevPrice) {
        // AUGMENTATION DE PRIX -> aucune promo / aucun prix barré !
        nextCompareAtPrice = 0;
        nextPromoPrice = 0;
        nextOriginalPrice = priceNum;
        priceEventNote = `Hausse de prix : ${prevPrice} → ${priceNum} ${currency} (aucune promo)`;
      } else {
        // Prix inchangé -> conserver exactement l'état promo actuel
        nextCompareAtPrice = prevCompareAt > priceNum ? prevCompareAt : 0;
        nextOriginalPrice = prevOriginal > 0 ? prevOriginal : priceNum;
        nextPromoPrice = nextCompareAtPrice > priceNum ? priceNum : 0;
      }
    } else if (existing && hasExplicitPromo) {
      nextWasPublished =
        Number(existing.was_published || 0) === 1 || String(existing.status || 'published') === 'published' || safeStatus === 'published'
          ? 1
          : 0;
    }

    // Nettoyage des variantes, tarifs dégressifs et caractéristiques personnalisées
    const cleanVariants = (Array.isArray(body.variants) ? body.variants : []).slice(0, 60).map((v: any, idx: number) => ({
      id: cleanPlainText(v?.id || `var_${idx + 1}`, 60),
      label: cleanPlainText(v?.label || `Variante #${idx + 1}`, 80),
      color: cleanPlainText(v?.color || '', 40),
      size: cleanPlainText(v?.size || '', 40),
      capacity: cleanPlainText(v?.capacity || '', 50),
      material: cleanPlainText(v?.material || '', 50),
      model: cleanPlainText(v?.model || '', 50),
      price: Math.max(0, Math.round(Number(v?.price) || priceNum)),
      promo_price: 0,
      stock: Math.max(0, Math.min(999999, parseInt(String(v?.stock ?? 0), 10) || 0)),
      sku: cleanPlainText(v?.sku || '', 60),
      weight_kg: Math.max(0, Number(v?.weight_kg) || 0),
      image_url: sanitizeSafeMediaUrl(v?.image_url || ''),
    }));

    let cleanTiered = (Array.isArray(body.tiered_pricing) ? body.tiered_pricing : [])
      .slice(0, 15)
      .map((t: any) => ({
        min_qty: Math.max(2, parseInt(String(t?.min_qty || 0), 10) || 0),
        unit_price: Math.max(1, Math.round(Number(t?.unit_price || 0))),
      }))
      .filter((t: any) => t.min_qty >= 2 && t.unit_price > 0)
      .sort((a: any, b: any) => a.min_qty - b.min_qty);

    // Synchroniser tiered_pricing, wholesale_price et min_order_qty à partir de wholesale_params pour compatibilité globale
    if (cleanTiered.length === 0 && cleanWholesaleParams.length > 0 && cleanWholesaleParams[0].tiers.length > 0) {
      cleanTiered = cleanWholesaleParams[0].tiers
        .map((t: any) => ({ min_qty: Math.max(2, Number(t.from || 2)), unit_price: Math.max(1, Number(t.price || 0)) }))
        .filter((t: any) => t.unit_price > 0);
    }
    const derivedWholesalePrice =
      cleanWholesaleParams[0]?.tiers?.[0]?.price || Math.max(0, Math.round(Number(body.wholesale_price || 0)));
    const derivedMinOrderQty =
      safeSaleMode === 'wholesale_only'
        ? Math.max(1, Number(cleanWholesaleParams[0]?.min_order || body.min_order_qty || 1))
        : Math.max(1, parseInt(String(body.min_order_qty || 1), 10) || 1);

    const cleanCustomSpecs = (Array.isArray(body.custom_specs) ? body.custom_specs : [])
      .slice(0, 25)
      .map((s: any) => ({
        key: cleanPlainText(s?.key, 60),
        value: cleanPlainText(s?.value, 140),
        unit: cleanPlainText(s?.unit, 20),
      }))
      .filter((s: any) => s.key && s.value);

    const cleanTags = (Array.isArray(body.tags) ? body.tags : [])
      .map((t: any) => cleanPlainText(t, 40))
      .filter(Boolean)
      .slice(0, 15);

    const nowIso = new Date().toISOString();
    const prevLifecycle = existing ? parseJsonSafe<any[]>(existing.lifecycle_json, []) : [];
    const nextLifecycle = [
      ...prevLifecycle,
      {
        at: nowIso,
        event: existing
          ? priceEventNote || 'Modification de la fiche produit'
          : safeStatus === 'draft'
          ? 'Enregistré en brouillon'
          : safeStatus === 'scheduled'
          ? 'Publication programmée'
          : 'Produit publié',
        detail: `${actorLabel} • ${title} • ${priceText} • Stock: ${safeStockQty}`,
      },
    ].slice(-40);

    const sku = cleanPlainText(body.sku, 60) || `DKD-${id.slice(-6).toUpperCase()}`;
    const safeBrand = cleanPlainText(body.brand, 80);
    const safeOriginCountry = cleanPlainText(body.origin_country, 80) || "Côte d'Ivoire";
    const safeCondition = ['neuf', 'occasion', 'reconditionne'].includes(String(body.condition_state || 'neuf'))
      ? String(body.condition_state)
      : 'neuf';
    const safeWarranty = cleanPlainText(body.warranty, 80);
    const safePrepDelay = cleanPlainText(body.prep_delay, 60) || '24h';
    const safeOriginType = String(body.origin_type || 'local') === 'importe' ? 'importe' : 'local';
    const safeKeywords = cleanPlainText(body.keywords, 300);
    const safeTargetAudience = cleanPlainText(body.target_audience, 100) || 'Tous publics';
    const safeAvailableCountries = cleanPlainText(body.available_countries, 220) || "Côte d'Ivoire";

    const productObjForScore = {
      title,
      description,
      price: priceText,
      image_urls_json: imagesJson,
      dimensions_json: JSON.stringify(body.dimensions || {}),
      package_dimensions_json: JSON.stringify(body.package_dimensions || {}),
      custom_specs_json: JSON.stringify(cleanCustomSpecs),
      stock_qty: safeStockQty,
      sku,
      video_url: safeVideoUrl,
    };
    const qScore = computeProductQualityScore(productObjForScore).score;

    await db
      .prepare(
        `INSERT INTO products (
          id, seller_id, seller_name, seller_phone, seller_whatsapp, seller_avatar_url, seller_country,
          title, description, price, currency, category, subcategory, categories_json, shop_category_id, shop_category_name, image_urls_json,
          sku, barcode, brand, manufacturer, origin_country, condition_state, warranty, prep_delay, origin_type,
          promo_price, compare_at_price, original_price, was_published, promo_start, promo_end,
          wholesale_price, min_order_qty, cost_price, extra_fees, commission_rate,
          stock_qty, low_stock_threshold, tags_json, keywords, target_audience, available_countries,
          visibility, status, scheduled_publish_at, seo_title, seo_description, custom_slug,
          dimensions_json, package_dimensions_json, custom_specs_json, variants_json, tiered_pricing_json,
          sale_mode, unit, units_json, unit_pricing_json, wholesale_params_json, product_label, diff_prices,
          video_url, quality_score, store_id, lifecycle_json, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, '', ?, '', ?, ?, ?, ?, ?,
          ?, ?, ?, ?, '', '',
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, '', '', '',
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, '', ?, CURRENT_TIMESTAMP
        )
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          description = excluded.description,
          price = excluded.price,
          currency = excluded.currency,
          category = excluded.category,
          subcategory = excluded.subcategory,
          categories_json = excluded.categories_json,
          shop_category_id = excluded.shop_category_id,
          shop_category_name = excluded.shop_category_name,
          image_urls_json = excluded.image_urls_json,
          sku = excluded.sku,
          brand = excluded.brand,
          origin_country = excluded.origin_country,
          condition_state = excluded.condition_state,
          warranty = excluded.warranty,
          prep_delay = excluded.prep_delay,
          origin_type = excluded.origin_type,
          promo_price = excluded.promo_price,
          compare_at_price = excluded.compare_at_price,
          original_price = excluded.original_price,
          was_published = excluded.was_published,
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
          dimensions_json = excluded.dimensions_json,
          package_dimensions_json = excluded.package_dimensions_json,
          custom_specs_json = excluded.custom_specs_json,
          variants_json = excluded.variants_json,
          tiered_pricing_json = excluded.tiered_pricing_json,
          sale_mode = excluded.sale_mode,
          unit = excluded.unit,
          units_json = excluded.units_json,
          unit_pricing_json = excluded.unit_pricing_json,
          wholesale_params_json = excluded.wholesale_params_json,
          product_label = excluded.product_label,
          diff_prices = excluded.diff_prices,
          video_url = excluded.video_url,
          quality_score = excluded.quality_score,
          lifecycle_json = excluded.lifecycle_json,
          updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        id,
        sellerId,
        shop?.shop_name || 'Ma Boutique',
        shop?.shop_phone || '',
        shop?.shop_whatsapp || '',
        shop?.shop_avatar_url || '',
        shop?.country || "Côte d'Ivoire",
        title,
        description,
        priceText,
        currency,
        safeCategory,
        safeSubcategory,
        safeCategoriesJson,
        safeShopCatId,
        safeShopCatName,
        imagesJson,
        sku,
        safeBrand,
        safeOriginCountry,
        safeCondition,
        safeWarranty,
        safePrepDelay,
        safeOriginType,
        nextPromoPrice,
        nextCompareAtPrice,
        nextOriginalPrice,
        nextWasPublished,
        derivedWholesalePrice,
        derivedMinOrderQty,
        Math.max(0, Math.round(Number(body.cost_price || 0))),
        Math.max(0, Math.round(Number(body.extra_fees || 0))),
        0,
        safeStockQty,
        safeLowStock,
        JSON.stringify(cleanTags),
        safeKeywords,
        safeTargetAudience,
        safeAvailableCountries,
        safeVisibility,
        safeStatus,
        safeScheduledAt,
        JSON.stringify(body.dimensions || {}),
        JSON.stringify(body.package_dimensions || {}),
        JSON.stringify(cleanCustomSpecs),
        JSON.stringify(cleanVariants),
        JSON.stringify(cleanTiered),
        safeSaleMode,
        safeMainUnit,
        JSON.stringify(derivedUnits),
        JSON.stringify(cleanUnitPricing),
        JSON.stringify(cleanWholesaleParams),
        safeProductLabel,
        safeDiffPrices,
        safeVideoUrl,
        qScore,
        JSON.stringify(nextLifecycle)
      )
      .run();

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      existing ? (priceEventNote ? 'Prix produit modifié' : 'Produit modifié') : 'Produit publié',
      priceEventNote ? `${title} — ${priceEventNote}` : `${title} (${priceText})`,
      actorUserId,
      'products'
    );
    const savedDiscountPct =
      nextCompareAtPrice > priceNum ? Math.round(((nextCompareAtPrice - priceNum) / nextCompareAtPrice) * 100) : 0;
    return jsonResponse(
      {
        success: true,
        id,
        sku,
        quality_score: qScore,
        compare_at_price: nextCompareAtPrice,
        discount_pct: savedDiscountPct,
      },
      201,
      origin
    );
  }

  // Actions multiples en masse sur les produits
  if (path === '/api/seller/products/bulk' && method === 'POST') {
    const action = String(body.action || '').trim();
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 100) : [];
    if (ids.length === 0) return errorResponse('Aucun produit sélectionné.', 400, origin);

    let affected = 0;
    for (const pid of ids) {
      const row = await safeFirst(db, 'SELECT * FROM products WHERE id = ? AND seller_id = ?', [pid, sellerId]);
      if (!row) continue;

      if (action === 'delete') {
        await safeExec(db, 'DELETE FROM products WHERE id = ? AND seller_id = ?', [pid, sellerId]);
        await safeExec(db, 'DELETE FROM cart_items WHERE product_id = ?', [pid]);
        await safeExec(db, 'DELETE FROM user_product_interactions WHERE product_id = ?', [pid]);
        affected++;
      } else if (action === 'publish' || action === 'hide' || action === 'archive' || action === 'draft') {
        const nextStatus = action === 'publish' ? 'published' : action === 'hide' ? 'hidden' : action === 'archive' ? 'archived' : 'draft';
        const nextVis = action === 'hide' ? 'private' : 'public';
        const markPublished = action === 'publish' ? 1 : Number(row.was_published || 0);
        await safeExec(
          db,
          `UPDATE products SET status = ?, visibility = ?, was_published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`,
          [nextStatus, nextVis, markPublished, pid, sellerId]
        );
        affected++;
      } else if (action === 'duplicate') {
        const dupId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const curNum = Math.round(parsePriceNumber(row.price));
        await safeExec(
          db,
          `INSERT INTO products (
            id, seller_id, seller_name, seller_phone, seller_whatsapp, seller_avatar_url, seller_country,
            title, description, price, currency, category, subcategory, shop_category_id, shop_category_name, image_urls_json,
            sku, brand, condition_state, warranty, prep_delay, origin_type, origin_country,
            cost_price, promo_price, compare_at_price, original_price, was_published, wholesale_price, min_order_qty,
            stock_qty, low_stock_threshold,
            dimensions_json, package_dimensions_json, custom_specs_json, variants_json, tiered_pricing_json,
            sale_mode, unit, units_json, unit_pricing_json, wholesale_params_json, product_label, diff_prices,
            video_url, status, visibility, quality_score
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'public', ?)`,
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
            row.shop_category_id || '',
            row.shop_category_name || '',
            row.image_urls_json || '[]',
            `${row.sku || 'DKD'}-COPY`,
            row.brand || '',
            row.condition_state || 'neuf',
            row.warranty || '',
            row.prep_delay || '24h',
            row.origin_type || 'local',
            row.origin_country || "Côte d'Ivoire",
            Number(row.cost_price || 0),
            curNum,
            Number(row.wholesale_price || 0),
            Math.max(1, Number(row.min_order_qty || 1)),
            Number(row.stock_qty ?? 10),
            Number(row.low_stock_threshold ?? 5),
            row.dimensions_json || '{}',
            row.package_dimensions_json || '{}',
            row.custom_specs_json || '[]',
            row.variants_json || '[]',
            row.tiered_pricing_json || '[]',
            row.sale_mode || 'normal_only',
            row.unit || 'Pièce',
            row.units_json || '[]',
            row.unit_pricing_json || '[]',
            row.wholesale_params_json || '[]',
            row.product_label || '',
            Number(row.diff_prices || 0),
            row.video_url || '',
            Number(row.quality_score || 0),
          ]
        );
        affected++;
      } else if (action === 'mass_price') {
        const mode = String(body.mode || 'percent');
        const val = Number(body.value || 0);
        const curPrice = Math.round(parsePriceNumber(row.price));
        const nextNum =
          mode === 'fixed'
            ? Math.max(1, Math.round(val))
            : Math.max(1, Math.round(curPrice * (1 + val / 100)));
        const nextPriceStr = `${nextNum} ${row.currency || 'FCFA'}`;

        // Appliquer exactement la même règle promo post-publication !
        const alreadyPub = Number(row.was_published || 0) === 1 || String(row.status || 'published') === 'published';
        const prevCompareAt = Math.round(Number(row.compare_at_price || 0));
        let nextCompareAt = prevCompareAt;
        let nextPromo = Number(row.promo_price || 0);
        let nextOrig = Math.round(Number(row.original_price || curPrice));

        if (!alreadyPub) {
          nextCompareAt = 0;
          nextPromo = 0;
          nextOrig = nextNum;
        } else if (nextNum < curPrice) {
          nextCompareAt = prevCompareAt > curPrice ? prevCompareAt : curPrice;
          nextPromo = nextNum;
          if (!nextOrig) nextOrig = nextCompareAt;
        } else if (nextNum > curPrice) {
          nextCompareAt = 0;
          nextPromo = 0;
          nextOrig = nextNum;
        }

        // Synchroniser unit_pricing_json & wholesale_params_json avec le nouveau prix pour éviter tout décalage fiche/checkout
        const ratio = curPrice > 0 ? nextNum / curPrice : 1;
        const rowDiffPrices = Number(row.diff_prices || 0) === 1;
        const rowSaleMode = String(row.sale_mode || 'normal_only');
        let nextUnitPricingJson = String(row.unit_pricing_json || '[]');
        let nextWholesaleParamsJson = String(row.wholesale_params_json || '[]');
        let nextWholesalePrice = Number(row.wholesale_price || 0);
        try {
          const parsedUp = parseJsonSafe<any[]>(row.unit_pricing_json, []);
          if (parsedUp.length > 0) {
            const updatedUp = parsedUp.map((up) => ({
              ...up,
              tiers: (Array.isArray(up?.tiers) ? up.tiers : []).map((t: any, idx: number) => {
                const oldP = Math.round(Number(t?.price || 0));
                if (!rowDiffPrices && idx === 0) return { ...t, price: nextNum };
                if (oldP > 0 && ratio > 0) return { ...t, price: Math.max(1, Math.round(oldP * ratio)) };
                return t;
              }),
            }));
            nextUnitPricingJson = JSON.stringify(updatedUp);
          }
        } catch {}
        try {
          const parsedWp = parseJsonSafe<any[]>(row.wholesale_params_json, []);
          if (parsedWp.length > 0 && rowSaleMode === 'wholesale_only') {
            const updatedWp = parsedWp.map((wp) => ({
              ...wp,
              tiers: (Array.isArray(wp?.tiers) ? wp.tiers : []).map((t: any, idx: number) => {
                const oldP = Math.round(Number(t?.price || 0));
                if (mode === 'fixed' && idx === 0) return { ...t, price: nextNum };
                if (oldP > 0 && ratio > 0) return { ...t, price: Math.max(1, Math.round(oldP * ratio)) };
                return t;
              }),
            }));
            nextWholesaleParamsJson = JSON.stringify(updatedWp);
            if (updatedWp[0]?.tiers?.[0]?.price) {
              nextWholesalePrice = Math.round(Number(updatedWp[0].tiers[0].price));
            }
          }
        } catch {}

        const prevLc = parseJsonSafe<any[]>(row.lifecycle_json, []);
        const lcEvent =
          alreadyPub && nextNum < curPrice
            ? `Baisse de prix (-${Math.round(((nextCompareAt - nextNum) / nextCompareAt) * 100)}%) : ${nextCompareAt} → ${nextNum} ${row.currency || 'FCFA'}`
            : `Mise à jour prix : ${curPrice} → ${nextNum} ${row.currency || 'FCFA'}`;
        const nextLc = [
          ...prevLc,
          { at: new Date().toISOString(), event: lcEvent, detail: `${actorLabel} • Action prix` },
        ].slice(-40);

        await safeExec(
          db,
          `UPDATE products
           SET price = ?, compare_at_price = ?, promo_price = ?, original_price = ?,
               unit_pricing_json = ?, wholesale_params_json = ?, wholesale_price = ?,
               lifecycle_json = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND seller_id = ?`,
          [
            nextPriceStr,
            nextCompareAt,
            nextPromo,
            nextOrig,
            nextUnitPricingJson,
            nextWholesaleParamsJson,
            nextWholesalePrice,
            JSON.stringify(nextLc),
            pid,
            sellerId,
          ]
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

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `Action en masse : ${action}`,
      `${affected} produit(s)`,
      actorUserId,
      'products'
    );
    return jsonResponse({ success: true, affected }, 200, origin);
  }

  // ==========================================================================
  // 3. COMMANDES & LIVRAISONS / RETOURS (STATUTS SÉCURISÉS + SUIVI + 0% COMM)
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

    const ALLOWED_STATUSES = [
      'new',
      'pending',
      'to_confirm',
      'confirmed',
      'preparing',
      'ready_to_ship',
      'shipped',
      'in_transit',
      'delivered',
      'cancelled',
      'dispute',
      'returned',
      'refunded',
    ];
    const requestedStatus = body.status !== undefined ? String(body.status).trim().toLowerCase() : String(order.status || 'pending');
    if (!ALLOWED_STATUSES.includes(requestedStatus)) {
      return errorResponse('Statut de commande non autorisé.', 400, origin);
    }
    const nextStatus = requestedStatus;

    const trackingNumber =
      body.tracking_number !== undefined
        ? cleanPlainText(body.tracking_number, 80)
        : String(order.tracking_number || '');
    const carrier =
      body.carrier !== undefined
        ? cleanPlainText(body.carrier, 90)
        : String(order.carrier || '');
    const courierPhone =
      body.courier_phone !== undefined
        ? cleanPlainText(body.courier_phone, 36)
        : String(order.courier_phone || '');
    const shippingFee =
      body.shipping_fee !== undefined
        ? Math.max(0, Math.min(10000000, Math.round(Number(body.shipping_fee) || 0)))
        : Math.max(0, Number(order.shipping_fee || 0));
    const disputeReason =
      body.dispute_reason !== undefined
        ? cleanPlainText(body.dispute_reason, 400)
        : String(order.dispute_reason || '');
    const returnReason =
      body.return_reason !== undefined
        ? cleanPlainText(body.return_reason, 400)
        : String(order.return_reason || '');
    const returnProofUrl =
      body.return_proof_url !== undefined
        ? sanitizeSafeMediaUrl(body.return_proof_url)
        : String(order.return_proof_url || '');
    const shippingLabelRef =
      cleanPlainText(body.shipping_label_ref, 80) ||
      String(order.shipping_label_ref || '') ||
      (nextStatus === 'ready_to_ship' || nextStatus === 'shipped' || nextStatus === 'in_transit'
        ? `LBL-${order.order_ref || order.id.slice(-6)}`
        : '');

    const allowedPayStatuses = ['pending', 'paid', 'cod', 'refunded'];
    let nextPaymentStatus = String(order.payment_status || 'cod');
    if (body.payment_status && allowedPayStatuses.includes(String(body.payment_status).trim().toLowerCase())) {
      nextPaymentStatus = String(body.payment_status).trim().toLowerCase();
    } else if (nextStatus === 'delivered') {
      nextPaymentStatus = 'paid';
    } else if (nextStatus === 'refunded') {
      nextPaymentStatus = 'refunded';
    }

    const nextCancelledBy =
      nextStatus === 'cancelled'
        ? (order.cancelled_by || 'seller')
        : order.cancelled_by || null;

    const total = Number(order.total_amount || 0) || (parsePriceNumber(order.product_price) * Number(order.quantity || 1));
    // Commission DKD = 0 % par défaut (Net vendeur = 100 % du total)
    const comm = Math.max(0, Number(order.commission_amount || 0));
    const net = Math.max(0, total - comm);

    const events = parseJsonSafe<any[]>(order.events_json, []);
    const statusChanged = nextStatus !== String(order.status || 'pending');
    const payChanged = nextPaymentStatus !== String(order.payment_status || 'cod');
    const eventNoteParts = [
      cleanPlainText(body.note, 250),
      carrier && (nextStatus === 'shipped' || nextStatus === 'in_transit') ? `Livreur : ${carrier}${courierPhone ? ` (${courierPhone})` : ''}` : '',
      trackingNumber && (nextStatus === 'shipped' || nextStatus === 'in_transit') ? `Suivi : ${trackingNumber}` : '',
      nextStatus === 'dispute' ? disputeReason : '',
      nextStatus === 'returned' || nextStatus === 'refunded' ? returnReason : '',
    ].filter(Boolean);

    const defaultEventLabel =
      !statusChanged && payChanged
        ? nextPaymentStatus === 'paid'
          ? 'Paiement confirmé manuellement par le vendeur'
          : 'Paiement remis en attente par le vendeur'
        : `Statut passé à : ${nextStatus}`;

    events.push({
      at: new Date().toISOString(),
      status: nextStatus,
      label: cleanPlainText(body.event_label, 140) || defaultEventLabel,
      note: eventNoteParts.join(' • '),
      actor: actorLabel,
    });

    await db
      .prepare(
        `UPDATE marketplace_orders
         SET status = ?, cancelled_by = ?, tracking_number = ?, carrier = ?, courier_phone = ?,
             shipping_fee = ?, shipping_label_ref = ?, payment_status = ?,
             commission_amount = ?, net_seller_amount = ?,
             dispute_reason = ?, return_reason = ?, return_proof_url = ?,
             events_json = ?, funds_released = CASE WHEN ? = 'delivered' THEN 1 ELSE funds_released END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND seller_id = ?`
      )
      .bind(
        nextStatus,
        nextCancelledBy,
        trackingNumber,
        carrier,
        courierPhone,
        shippingFee,
        shippingLabelRef,
        nextPaymentStatus,
        comm,
        net,
        disputeReason,
        returnReason,
        returnProofUrl,
        JSON.stringify(events.slice(-40)),
        nextStatus,
        orderId,
        sellerId
      )
      .run();

    // Synchroniser automatiquement le stock selon le nouveau statut de la commande (idempotent)
    await applyOrderStockTransition(db, order, nextStatus, actorLabel, actorUserId);

    // Si livrée pour la première fois : enregistrer dans le journal financier vendeur (0 % commission)
    if (nextStatus === 'delivered' && Number(order.funds_released || 0) !== 1) {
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
          order.product_title || 'Vente StudyMarket',
        ]
      );
    }

    const logMenu = ['ready_to_ship', 'shipped', 'in_transit', 'returned', 'dispute', 'refunded'].includes(nextStatus)
      ? 'shipping_returns'
      : 'orders';

    // Notifier l'acheteur en temps réel dans sa cloche de notifications lors d'un changement de statut
    const buyerTargetId = String(order.buyer_id || '').trim();
    if (statusChanged && buyerTargetId && !buyerTargetId.startsWith('manual_') && buyerTargetId !== sellerId) {
      const statusTextMap: Record<string, string> = {
        confirmed: 'confirmée par la boutique',
        preparing: 'en cours de préparation',
        ready_to_ship: 'prête à être expédiée',
        shipped: 'expédiée et remise au livreur',
        in_transit: 'en cours de livraison',
        delivered: 'marquée comme livrée',
        cancelled: 'annulée par le vendeur',
        refunded: 'remboursée',
        returned: 'retour enregistré',
        dispute: 'litige mis à jour',
      };
      const friendlySt = statusTextMap[nextStatus] || `statut mis à jour (${nextStatus})`;
      const refNum = order.order_ref || orderId.slice(-6);
      const extraDetails = [
        carrier ? `Livreur : ${carrier}${courierPhone ? ` (${courierPhone})` : ''}` : '',
        trackingNumber ? `Suivi : #${trackingNumber}` : '',
      ]
        .filter(Boolean)
        .join(' • ');
      await safeExec(
        db,
        `INSERT INTO notifications (id, user_id, title, description, item_ref, type, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, 'marketplace_order', 0, CURRENT_TIMESTAMP)`,
        [
          `notif_ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          buyerTargetId,
          `Commande #${refNum} ${friendlySt}`,
          `${String(order.product_title || 'Produit')}${extraDetails ? ` — ${extraDetails}` : ''}`,
          orderId,
        ]
      );
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `Commande #${order.order_ref || orderId.slice(-6)} → ${nextStatus}`,
      [carrier, trackingNumber].filter(Boolean).join(' • '),
      actorUserId,
      logMenu
    );
    return jsonResponse(
      {
        success: true,
        status: nextStatus,
        carrier,
        courier_phone: courierPhone,
        tracking_number: trackingNumber,
        shipping_fee: shippingFee,
        shipping_label_ref: shippingLabelRef,
        payment_status: nextPaymentStatus,
        events,
      },
      200,
      origin
    );
  }

  // ==========================================================================
  // 3B. VENTE MANUELLE (BOUTIQUE PHYSIQUE / WHATSAPP / HORS-LIGNE)
  // ==========================================================================
  if (path === '/api/seller/orders/manual' && method === 'POST') {
    const productId = cleanPlainText(body.product_id, 90);
    if (!productId) return errorResponse('Veuillez sélectionner un produit du catalogue.', 400, origin);

    const prod = await safeFirst(db, 'SELECT * FROM products WHERE id = ? AND seller_id = ?', [productId, sellerId]);
    if (!prod) return errorResponse('Produit introuvable dans votre boutique.', 404, origin);

    const qty = Math.max(1, Math.min(999, Math.round(Number(body.quantity || 1))));
    const curAvail = Math.max(0, Number(prod.stock_qty ?? 0));
    if (curAvail < qty) {
      return errorResponse(
        curAvail === 0
          ? `« ${prod.title || 'Ce produit'} » est en rupture de stock (0 disponible).`
          : `Stock insuffisant pour « ${prod.title || 'ce produit'} » (${curAvail} disponible(s)).`,
        409,
        origin
      );
    }

    const reqVarId = cleanPlainText(body.variant_id, 80);
    let variantLabel = cleanPlainText(body.variant_label, 100);
    const variants = parseJsonSafe<any[]>(prod.variants_json, []);
    let matchedVarIdx = -1;
    let matchedVar: any = null;
    if ((reqVarId || variantLabel) && Array.isArray(variants) && variants.length > 0) {
      matchedVarIdx = variants.findIndex(
        (v: any) =>
          (reqVarId && String(v?.id || '') === reqVarId) ||
          (variantLabel && String(v?.label || '').toLowerCase() === variantLabel.toLowerCase())
      );
      if (matchedVarIdx >= 0) {
        matchedVar = variants[matchedVarIdx];
        if (!variantLabel && matchedVar.label) variantLabel = cleanPlainText(matchedVar.label, 100);
        const varStock = Math.max(0, Number(matchedVar.stock ?? 0));
        if (varStock < qty) {
          return errorResponse(
            `Stock insuffisant pour la variante « ${variantLabel} » (${varStock} disponible(s)).`,
            409,
            origin
          );
        }
      }
    }

    // Prix unitaire : valeur saisie par le vendeur ou prix catalogue / variante / palier dégressif
    const customUnitPrice = Math.round(Number(body.unit_price || 0));
    let unitNum = customUnitPrice > 0 ? customUnitPrice : Number(matchedVar?.price || 0) > 0 ? Math.round(Number(matchedVar.price)) : parsePriceNumber(prod.price);
    if (customUnitPrice <= 0 && !(matchedVar && Number(matchedVar.price || 0) > 0)) {
      const tiers = parseJsonSafe<any[]>(prod.tiered_pricing_json, [])
        .map((t: any) => ({ min_qty: Math.round(Number(t?.min_qty || 0)), unit_price: Math.round(Number(t?.unit_price || 0)) }))
        .filter((t) => t.min_qty >= 2 && t.unit_price > 0 && qty >= t.min_qty)
        .sort((a, b) => b.min_qty - a.min_qty);
      if (tiers.length > 0 && (unitNum <= 0 || tiers[0].unit_price < unitNum)) {
        unitNum = tiers[0].unit_price;
      }
    }
    if (unitNum <= 0) {
      return errorResponse('Veuillez indiquer un prix unitaire valide (en FCFA).', 400, origin);
    }

    const totalAmount = Math.round(unitNum * qty);
    const shippingFee = Math.max(0, Math.min(10000000, Math.round(Number(body.shipping_fee || 0))));
    const ALLOWED_MANUAL_PAYS = [
      'Espèces (Boutique)',
      'Mobile Money',
      'Paiement à la livraison',
      'Retrait en boutique',
      'Virement / Autre',
    ];
    const rawPayMethod = cleanPlainText(body.payment_method, 60);
    const paymentMethod = ALLOWED_MANUAL_PAYS.includes(rawPayMethod) ? rawPayMethod : 'Espèces (Boutique)';
    const nextStatus = String(body.status || 'delivered').trim().toLowerCase() === 'confirmed' ? 'confirmed' : 'delivered';
    const nextPaymentStatus =
      nextStatus === 'delivered'
        ? 'paid'
        : paymentMethod === 'Paiement à la livraison'
        ? 'cod'
        : String(body.payment_status || '').trim().toLowerCase() === 'paid'
        ? 'paid'
        : 'pending';

    const shopRow = await safeFirst(
      db,
      'SELECT shop_name, shop_avatar_url, shop_phone, shop_whatsapp, city FROM shop_profiles WHERE user_id = ?',
      [sellerId]
    );
    const buyerName = cleanPlainText(body.buyer_name, 100) || 'Client boutique';
    const buyerPhone = cleanPlainText(body.buyer_phone, 36);
    const shippingCity = cleanPlainText(body.shipping_city, 80) || String(shopRow?.city || 'Abidjan');
    const shippingAddress =
      cleanPlainText(body.shipping_address, 240) ||
      (paymentMethod === 'Espèces (Boutique)' || paymentMethod === 'Retrait en boutique' ? 'Vente directe en boutique' : '');
    const orderNote = cleanPlainText(body.note, 400);

    const imgs = parseJsonSafe<string[]>(prod.image_urls_json, []);
    const firstImg = imgs[0] || '';
    const orderId = `ord-man-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const orderRef = `MAN-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const buyerId = `manual_${sellerId.slice(0, 10)}_${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();
    const prodCurr = String(prod.currency || 'FCFA').trim() || 'FCFA';
    const unitPriceFormatted = `${unitNum.toLocaleString('fr-FR')} ${prodCurr}`;
    const carrier =
      paymentMethod === 'Espèces (Boutique)' || paymentMethod === 'Retrait en boutique'
        ? 'Remise directe boutique'
        : cleanPlainText(body.carrier, 90);
    const initEvents = [
      {
        at: nowIso,
        status: nextStatus,
        label:
          nextStatus === 'delivered'
            ? 'Vente manuelle enregistrée (livrée & encaissée)'
            : 'Commande manuelle enregistrée (confirmée)',
        note: [paymentMethod, buyerName, orderNote].filter(Boolean).join(' • '),
        actor: actorLabel,
      },
    ];

    await db
      .prepare(
        `INSERT INTO marketplace_orders (
          id, order_ref, buyer_id, buyer_name, buyer_phone,
          shipping_address, shipping_city, shipping_country,
          seller_id, seller_name, seller_avatar, seller_phone,
          product_id, product_title, product_price, product_image, variant_label,
          quantity, total_amount, shipping_fee, commission_amount, net_seller_amount,
          promo_code, discount_amount,
          payment_method, payment_status, carrier,
          status, stock_state, funds_released, events_json, note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, '', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        orderId,
        orderRef,
        buyerId,
        buyerName,
        buyerPhone,
        shippingAddress,
        shippingCity,
        "Côte d'Ivoire",
        sellerId,
        String(shopRow?.shop_name || 'Ma Boutique'),
        String(shopRow?.shop_avatar_url || ''),
        String(shopRow?.shop_whatsapp || shopRow?.shop_phone || ''),
        String(prod.id),
        String(prod.title || 'Produit'),
        unitPriceFormatted,
        firstImg,
        variantLabel,
        qty,
        totalAmount,
        shippingFee,
        totalAmount,
        paymentMethod,
        nextPaymentStatus,
        carrier,
        nextStatus,
        nextStatus === 'delivered' ? 'delivered' : '',
        nextStatus === 'delivered' ? 1 : 0,
        JSON.stringify(initEvents),
        orderNote,
        nowIso,
        nowIso
      )
      .run();

    if (nextStatus === 'delivered') {
      const nextAvail = Math.max(0, curAvail - qty);
      if (matchedVarIdx >= 0) {
        variants[matchedVarIdx] = {
          ...variants[matchedVarIdx],
          stock: Math.max(0, Number(variants[matchedVarIdx].stock ?? 0) - qty),
        };
        await safeExec(
          db,
          `UPDATE products SET stock_qty = ?, variants_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [nextAvail, JSON.stringify(variants), prod.id]
        );
      } else {
        await safeExec(
          db,
          `UPDATE products SET stock_qty = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [nextAvail, prod.id]
        );
      }
      await safeExec(
        db,
        `UPDATE products
         SET sales = COALESCE((SELECT SUM(COALESCE(quantity, 1)) FROM marketplace_orders WHERE product_id = ? AND status = 'delivered'), 0)
         WHERE id = ?`,
        [prod.id, prod.id]
      );
      const mvId = `mv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await safeExec(
        db,
        `INSERT INTO seller_stock_movements (id, seller_id, product_id, product_title, warehouse_id, target_warehouse_id, movement_type, qty_delta, stock_after, reason, actor_user_id, actor_name)
         VALUES (?, ?, ?, ?, '', '', 'manual_sale', ?, ?, ?, ?, ?)`,
        [
          mvId,
          sellerId,
          String(prod.id),
          String(prod.title || 'Produit'),
          -qty,
          nextAvail,
          `Vente manuelle #${orderRef} (${buyerName})`,
          actorUserId,
          actorLabel,
        ]
      );
      await safeExec(
        db,
        `INSERT OR IGNORE INTO seller_wallet_transactions (id, seller_id, tx_type, origin, reference, amount, fee_amount, net_amount, status, note)
         VALUES (?, ?, 'sale', ?, ?, ?, 0, ?, 'available', ?)`,
        [
          `tx_ord_${orderId}`,
          sellerId,
          `Vente manuelle #${orderRef}`,
          orderRef,
          totalAmount,
          totalAmount,
          `${prod.title || 'Produit'} (${paymentMethod})`,
        ]
      );
    } else {
      await reserveOrderStockOnCreate(db, {
        product: prod,
        orderId,
        orderRef,
        quantity: qty,
        variantLabel,
        buyerId,
        buyerName,
      });
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `Vente manuelle #${orderRef} (${nextStatus === 'delivered' ? 'livrée' : 'confirmée'})`,
      `${prod.title || 'Produit'} ×${qty} • ${totalAmount.toLocaleString('fr-FR')} FCFA • ${buyerName}`,
      actorUserId,
      'orders'
    );

    return jsonResponse(
      {
        success: true,
        order: {
          id: orderId,
          order_ref: orderRef,
          product_id: String(prod.id),
          product_title: String(prod.title || 'Produit'),
          variant_label: variantLabel,
          quantity: qty,
          total_amount: totalAmount,
          shipping_fee: shippingFee,
          status: nextStatus,
          payment_method: paymentMethod,
          payment_status: nextPaymentStatus,
          buyer_name: buyerName,
          buyer_phone: buyerPhone,
          created_at: nowIso,
        },
      },
      201,
      origin
    );
  }

  // ==========================================================================
  // 4. INVENTAIRE, STOCKS & MATRICE RAPIDE DES VARIANTES (100 % SÉCURISÉ D1)
  // ==========================================================================
  if (path === '/api/seller/inventory/adjust' && method === 'POST') {
    const productId = cleanPlainText(body.product_id, 90);
    const product = await safeFirst(db, 'SELECT * FROM products WHERE id = ? AND seller_id = ?', [productId, sellerId]);
    if (!product) return errorResponse('Produit introuvable.', 404, origin);

    const bucketField = String(body.bucket || 'stock_qty').trim();
    const allowedBuckets = ['stock_qty', 'stock_reserved', 'stock_in_transit', 'stock_defective', 'stock_returned'];
    const safeField = allowedBuckets.includes(bucketField) ? bucketField : 'stock_qty';
    const currentVal = Math.max(0, Number(product[safeField] ?? 0));

    let nextVal = currentVal;
    let effectiveDelta = 0;
    if (body.absolute !== undefined && body.absolute !== null && body.absolute !== '') {
      nextVal = Math.max(0, Math.min(999999, parseInt(String(body.absolute), 10) || 0));
      effectiveDelta = nextVal - currentVal;
    } else {
      const rawDelta = parseInt(String(body.qty_delta || 0), 10) || 0;
      nextVal = Math.max(0, Math.min(999999, currentVal + rawDelta));
      effectiveDelta = nextVal - currentVal;
    }

    const safeReason = cleanPlainText(body.reason, 200) || 'Ajustement manuel';
    const allowedMoveTypes = ['in', 'out', 'physical_inventory', 'adjustment'];
    const safeMoveType = allowedMoveTypes.includes(String(body.movement_type || ''))
      ? String(body.movement_type)
      : effectiveDelta >= 0
      ? 'in'
      : 'out';

    await safeExec(
      db,
      `UPDATE products SET ${safeField} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`,
      [nextVal, productId, sellerId]
    );

    const mvId = `mv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await safeExec(
      db,
      `INSERT INTO seller_stock_movements (id, seller_id, product_id, product_title, warehouse_id, target_warehouse_id, movement_type, qty_delta, stock_after, reason, actor_user_id, actor_name)
       VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?)`,
      [
        mvId,
        sellerId,
        productId,
        String(product.title || 'Produit'),
        safeMoveType,
        effectiveDelta,
        nextVal,
        safeField === 'stock_qty' ? safeReason : `[${safeField.replace('stock_', '')}] ${safeReason}`,
        actorUserId,
        actorLabel,
      ]
    );

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `Stock ajusté (${effectiveDelta >= 0 ? `+${effectiveDelta}` : effectiveDelta})`,
      `${product.title} • ${safeReason} → ${nextVal} u.`,
      actorUserId,
      'inventory'
    );

    return jsonResponse({ success: true, next_stock: nextVal, movement_id: mvId }, 200, origin);
  }

  // Édition rapide du stock et/ou du prix d'une variante depuis Inventaire -> onglet Variantes
  if (path === '/api/seller/inventory/variant-adjust' && method === 'POST') {
    const productId = cleanPlainText(body.product_id, 90);
    const variantId = cleanPlainText(body.variant_id, 80);
    if (!productId || !variantId) {
      return errorResponse('Produit et variante requis.', 400, origin);
    }

    const product = await safeFirst(db, 'SELECT * FROM products WHERE id = ? AND seller_id = ?', [productId, sellerId]);
    if (!product) return errorResponse('Produit introuvable.', 404, origin);

    const variants = parseJsonSafe<any[]>(product.variants_json, []);
    const idx = variants.findIndex((v: any) => String(v?.id || '') === variantId);
    if (idx < 0) return errorResponse('Variante introuvable sur ce produit.', 404, origin);

    const targetVar = variants[idx];
    const prevVarStock = Math.max(0, Number(targetVar.stock ?? 0));
    const nextVarStock =
      body.stock !== undefined && body.stock !== ''
        ? Math.max(0, Math.min(999999, parseInt(String(body.stock), 10) || 0))
        : prevVarStock;
    const prevVarPrice = Math.max(0, Math.round(Number(targetVar.price ?? parsePriceNumber(product.price))));
    const nextVarPrice =
      body.price !== undefined && body.price !== ''
        ? Math.max(1, Math.min(500_000_000, Math.round(Number(body.price) || prevVarPrice)))
        : prevVarPrice;

    variants[idx] = {
      ...targetVar,
      stock: nextVarStock,
      price: nextVarPrice,
    };

    const syncTotalStock = body.sync_total_stock !== false;
    const totalVarStock = variants.reduce((acc: number, v: any) => acc + Math.max(0, Number(v?.stock ?? 0)), 0);
    const nextProductStock = syncTotalStock ? totalVarStock : Math.max(0, Number(product.stock_qty ?? 0));

    await db
      .prepare(`UPDATE products SET variants_json = ?, stock_qty = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`)
      .bind(JSON.stringify(variants), nextProductStock, productId, sellerId)
      .run();

    const deltaVar = nextVarStock - prevVarStock;
    const varLabel = cleanPlainText(targetVar.label || targetVar.color || targetVar.size || 'Variante', 80);
    const reason = cleanPlainText(body.reason, 180) || `Mise à jour variante « ${varLabel} »`;

    if (deltaVar !== 0) {
      const mvId = `mv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await safeExec(
        db,
        `INSERT INTO seller_stock_movements (id, seller_id, product_id, product_title, warehouse_id, target_warehouse_id, movement_type, qty_delta, stock_after, reason, actor_user_id, actor_name)
         VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?)`,
        [
          mvId,
          sellerId,
          productId,
          `${product.title} (${varLabel})`,
          deltaVar >= 0 ? 'in' : 'out',
          deltaVar,
          nextVarStock,
          reason,
          actorUserId,
          actorLabel,
        ]
      );
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `Variante modifiée : ${varLabel}`,
      `${product.title} • Stock: ${prevVarStock}→${nextVarStock} • Prix: ${nextVarPrice} FCFA`,
      actorUserId,
      'inventory'
    );

    return jsonResponse(
      {
        success: true,
        variant: variants[idx],
        total_stock: nextProductStock,
      },
      200,
      origin
    );
  }

  // ==========================================================================
  // 5. PUBLICITÉS ENTREPRISE STUDYMARKET (4 FORMATS + CARTE PUB VISA + PAYSTACK)
  // ==========================================================================
  if (path === '/api/seller/ads/dashboard' && method === 'GET') {
    const payload = await buildSellerAdsDashboardPayload(db, sellerId);
    return jsonResponse({ success: true, ...payload }, 200, origin);
  }

  if (path === '/api/seller/ads/currency' && method === 'POST') {
    const curr = String(body.currency || 'XOF').trim().toUpperCase();
    if (!AD_CURRENCY_RATES_FROM_XOF[curr]) {
      return errorResponse('Devise non supportée.', 400, origin);
    }
    await ensureSellerAdWallet(db, sellerId, { grantWelcomeIfEligible: true });
    await safeExec(
      db,
      `UPDATE seller_ad_wallets SET preferred_currency = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
      [curr, sellerId]
    );
    return jsonResponse({ success: true, preferred_currency: curr }, 200, origin);
  }

  if (path === '/api/seller/ads' && method === 'POST') {
    if (await isRateLimited(db, `ads_create:${actorUserId}:${clientIp}`, 25, 60_000)) {
      return errorResponse('Trop de requêtes publicitaires en une minute. Veuillez patienter quelques instants.', 429, origin);
    }

    await ensureStudyMarketAdTables(db);
    await ensureStudyMarketAppSeeded(db);
    const shopRow = await safeFirst(
      db,
      'SELECT user_id, shop_name, is_verified, is_blocked FROM shop_profiles WHERE user_id = ? LIMIT 1',
      [sellerId]
    );
    if (!shopRow) {
      return errorResponse('Créez d’abord votre boutique avant de lancer une campagne publicitaire.', 400, origin);
    }
    if (Number(shopRow.is_blocked || 0) === 1) {
      return errorResponse('Votre boutique est actuellement suspendue. Impossible de créer une publicité.', 403, origin);
    }

    const cfg = await readAdGlobalConfig(db);
    const adFormat = ['sponsored_product', 'carousel_banner', 'featured_shop', 'flash_deal', 'global_campaign'].includes(
      String(body.ad_format || '')
    )
      ? String(body.ad_format)
      : 'sponsored_product';

    const targetScope = ['selected_products', 'all_shop_products', 'category', 'shop'].includes(
      String(body.target_scope || '')
    )
      ? String(body.target_scope)
      : adFormat === 'featured_shop'
      ? 'shop'
      : 'selected_products';

    const objective = ['views', 'clicks', 'sales', 'messages', 'followers'].includes(String(body.objective || ''))
      ? String(body.objective)
      : 'sales';

    // Exclusions produits évaluées AVANT le calcul du volume facturé
    const rawExcludedIds = Array.isArray(body.excluded_ids)
      ? body.excluded_ids.map((x: any) => cleanAdText(x, 80)).filter(Boolean).slice(0, 500)
      : [];
    const excludedIds = Array.from(new Set(rawExcludedIds));
    const excludedSet = new Set(excludedIds);

    // Vérification stricte de la portée cible (anti-IDOR : un vendeur ne peut promouvoir QUE ses propres produits)
    let verifiedProductIds: string[] = [];
    let targetCategory = cleanAdText(body.target_category, 120);
    let effectiveProductCount = 1;

    if (targetScope === 'selected_products') {
      const rawIds = Array.isArray(body.target_ids)
        ? body.target_ids.map((x: any) => cleanAdText(x, 80)).filter(Boolean).slice(0, 200)
        : [];
      if (rawIds.length === 0) {
        return errorResponse('Sélectionnez au moins un produit de votre boutique pour cette campagne.', 400, origin);
      }
      const placeholders = rawIds.map(() => '?').join(',');
      const ownedRows = await safeAll(
        db,
        `SELECT id FROM products WHERE seller_id = ? AND id IN (${placeholders})`,
        [sellerId, ...rawIds]
      );
      verifiedProductIds = ownedRows.map((r: any) => String(r.id)).filter((id) => !excludedSet.has(id));
      if (verifiedProductIds.length === 0) {
        return errorResponse('Aucun des produits sélectionnés n’appartient à votre boutique.', 403, origin);
      }
      effectiveProductCount = verifiedProductIds.length;
    } else if (targetScope === 'category') {
      if (!targetCategory) {
        return errorResponse('Choisissez une catégorie à promouvoir.', 400, origin);
      }
      const catRows = await safeAll(
        db,
        `SELECT id FROM products WHERE seller_id = ? AND COALESCE(status, 'published') = 'published' AND LOWER(TRIM(COALESCE(category, ''))) = LOWER(TRIM(?)) LIMIT 500`,
        [sellerId, targetCategory]
      );
      const activeCatIds = catRows.map((r: any) => String(r.id)).filter((id) => !excludedSet.has(id));
      if (activeCatIds.length === 0) {
        return errorResponse('Publiez au moins un produit dans cette catégorie avant de lancer cette campagne.', 400, origin);
      }
      effectiveProductCount = activeCatIds.length;
    } else if (targetScope === 'all_shop_products') {
      const allRows = await safeAll(
        db,
        `SELECT id FROM products WHERE seller_id = ? AND COALESCE(status, 'published') = 'published' LIMIT 500`,
        [sellerId]
      );
      const activeAllIds = allRows.map((r: any) => String(r.id)).filter((id) => !excludedSet.has(id));
      if (activeAllIds.length === 0) {
        return errorResponse('Publiez au moins un produit avant de promouvoir tous les produits de la boutique.', 400, origin);
      }
      effectiveProductCount = activeAllIds.length;
    } else {
      effectiveProductCount = 1;
    }

    // Calcul du modèle économique et du tarif 100 % côté serveur (ZÉRO confiance aux prix client !)
    // + Majoration progressive obligatoire selon le nombre réel de produits diffusés
    const rawBillingModel = String(body.billing_model || 'pack_duration').trim();
    const billingModel = ['pack_duration', 'pack_views', 'cpc', 'cpm'].includes(rawBillingModel)
      ? rawBillingModel
      : 'pack_duration';
    const planId = cleanAdText(body.plan_id, 80);

    let durationDays = Math.max(1, Math.min(90, Math.round(Number(body.duration_days || 7) || 7)));
    let dailyBudget = Math.max(cfg.min_daily_budget_fcfa, Math.round(Number(body.daily_budget || 1000) || 1000));
    let baseBudgetFcfa = 0;
    let productSurchargeFcfa = 0;
    let totalBudget = 0;
    let targetImpressions = 0;

    if ((billingModel === 'pack_duration' || billingModel === 'pack_views') && planId) {
      const planRow = await safeFirst(
        db,
        `SELECT * FROM app_subscription_plans WHERE id = ? AND app_key = 'studymarket' AND COALESCE(is_active, 1) = 1 LIMIT 1`,
        [planId]
      );
      if (!planRow) {
        return errorResponse('Le pack publicitaire sélectionné n’est plus disponible.', 404, origin);
      }
      durationDays = Math.max(1, Math.min(365, Number(planRow.duration_days || 7)));
      baseBudgetFcfa = Math.max(500, Math.round(Number(planRow.price || 0)));
      const vol = computeAdExtraProductSurcharge(adFormat, targetScope === 'shop' ? 1 : effectiveProductCount, durationDays);
      productSurchargeFcfa = vol.totalSurchargeFcfa;
      totalBudget = Math.min(5000000, baseBudgetFcfa + productSurchargeFcfa);
      dailyBudget = Math.max(100, Math.round(totalBudget / durationDays));
      targetImpressions = billingModel === 'pack_views' ? Math.max(500, Math.round(totalBudget * 1.5)) : 0;
    } else if (billingModel === 'pack_views') {
      targetImpressions = Math.max(1000, Math.min(500000, Math.round(Number(body.target_impressions || 2000) || 2000)));
      baseBudgetFcfa = Math.max(500, Math.round((targetImpressions / 1000) * cfg.default_cpm_fcfa));
      const vol = computeAdExtraProductSurcharge(adFormat, targetScope === 'shop' ? 1 : effectiveProductCount, 1);
      // Supplément de diffusion par carte produit supplémentaire pour les packs de vues
      productSurchargeFcfa = Math.round(vol.perDaySurchargeFcfa * 2);
      totalBudget = Math.min(5000000, baseBudgetFcfa + productSurchargeFcfa);
      dailyBudget = Math.max(100, Math.round(totalBudget / durationDays));
    } else if (billingModel === 'pack_duration') {
      // Pack sur mesure par durée sans plan prédéfini
      const baseRateByFormat: Record<string, number> = {
        sponsored_product: 800,
        flash_deal: 1500,
        featured_shop: 1200,
        carousel_banner: 1500,
        global_campaign: 2200,
      };
      const perDay = baseRateByFormat[adFormat] || 800;
      baseBudgetFcfa = Math.max(500, Math.round(perDay * durationDays));
      const vol = computeAdExtraProductSurcharge(adFormat, targetScope === 'shop' ? 1 : effectiveProductCount, durationDays);
      productSurchargeFcfa = vol.totalSurchargeFcfa;
      totalBudget = Math.min(5000000, baseBudgetFcfa + productSurchargeFcfa);
      dailyBudget = Math.max(perDay, Math.round(totalBudget / durationDays));
    } else {
      // Mode Entreprise Performance (CPC ou CPM) : plancher journalier indexé sur le nombre de produits
      const vol = computeAdExtraProductSurcharge(adFormat, targetScope === 'shop' ? 1 : effectiveProductCount, durationDays);
      const effectiveMinDaily = cfg.min_daily_budget_fcfa + vol.perDaySurchargeFcfa;
      if (dailyBudget < effectiveMinDaily) {
        dailyBudget = effectiveMinDaily;
      }
      if (dailyBudget > cfg.max_daily_budget_fcfa) {
        return errorResponse(
          `Le budget journalier dépasse la limite autorisée (${cfg.max_daily_budget_fcfa.toLocaleString('fr-FR')} FCFA). Réduisez le nombre de produits ou ajustez votre durée.`,
          400,
          origin
        );
      }
      baseBudgetFcfa = Math.round(Math.max(cfg.min_daily_budget_fcfa, Number(body.daily_budget || cfg.min_daily_budget_fcfa)) * durationDays);
      productSurchargeFcfa = Math.max(0, Math.round(dailyBudget * durationDays) - baseBudgetFcfa);
      totalBudget = Math.round(dailyBudget * durationDays);
      if (totalBudget < 500 || totalBudget > 5000000) {
        return errorResponse('Budget total de campagne hors limites autorisées (500 à 5 000 000 FCFA).', 400, origin);
      }
    }

    const name =
      cleanAdText(body.name, 100) ||
      `${
        adFormat === 'carousel_banner'
          ? 'Bannière'
          : adFormat === 'featured_shop'
          ? 'Boutique à la Une'
          : adFormat === 'flash_deal'
          ? 'Vente Flash'
          : adFormat === 'global_campaign'
          ? 'Campagne Globale'
          : 'Boost Produit'
      } — ${String(shopRow.shop_name || 'Campagne')}`;
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.start_date || ''))
      ? String(body.start_date)
      : new Date().toISOString().slice(0, 10);
    const startMs = Date.parse(`${startDate}T00:00:00Z`) || Date.now();
    const endDate = new Date(startMs + durationDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const keywordsArr = Array.isArray(body.keywords)
      ? body.keywords.map((k: any) => cleanAdText(k, 40)).filter(Boolean).slice(0, 20)
      : String(body.keywords || '')
          .split(',')
          .map((k) => cleanAdText(k, 40))
          .filter(Boolean)
          .slice(0, 20);

    const targetingObj = {
      country: cleanAdText(body.targeting?.country || "Côte d'Ivoire", 60),
      city: cleanAdText(body.targeting?.city || '', 60),
      school: cleanAdText(body.targeting?.school || '', 80),
      category: targetCategory || cleanAdText(body.targeting?.category || '', 80),
      audienceSegment: ['all', 'new', 'returning'].includes(String(body.targeting?.audienceSegment || ''))
        ? String(body.targeting.audienceSegment)
        : 'all',
    };

    const creativeHeadline = cleanAdText(body.creative_headline || name, 90);
    const creativeSubtitle = cleanAdText(body.creative_subtitle || '', 150);
    const creativeBadge = cleanAdText(body.creative_badge || '', 32);
    const creativeCta = cleanAdText(body.creative_cta || '', 32);
    const creativeImageUrl = sanitizeAdImageUrl(body.creative_image_url);
    const ALLOWED_AD_THEMES = [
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
    ];
    const creativeTheme = ALLOWED_AD_THEMES.includes(String(body.creative_theme || ''))
      ? String(body.creative_theme)
      : adFormat === 'flash_deal'
      ? 'flash'
      : 'dark';
    const creativeFlashTheme =
      adFormat === 'global_campaign'
        ? ALLOWED_AD_THEMES.includes(String(body.creative_flash_theme || ''))
          ? String(body.creative_flash_theme)
          : 'flash'
        : '';

    // (excludedIds déjà résolu plus haut avant le calcul tarifaire par volume)

    // Personnalisation individuelle produit par produit (textes + prix flash réduit)
    const sanitizePerProductOverrides = (raw: any): Record<string, any> => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
      const out: Record<string, any> = {};
      const entries = Object.entries(raw).slice(0, 200);
      for (const [pidRaw, val] of entries) {
        const pid = cleanAdText(pidRaw, 80);
        if (!pid || !val || typeof val !== 'object') continue;
        const v: any = val;
        const headline = cleanAdText(v.headline, 90);
        const subtitle = cleanAdText(v.subtitle, 140);
        const badge = cleanAdText(v.badge, 32);
        const cta = cleanAdText(v.cta, 32);
        const orig = Math.max(0, Math.round(Number(v.flashOriginalPrice || 0) || 0));
        const promo = Math.max(0, Math.round(Number(v.flashPromoPrice || 0) || 0));
        let pct = Math.max(0, Math.min(95, Math.round(Number(v.flashDiscountPct || 0) || 0)));
        if (orig > 0 && promo > 0 && promo < orig) {
          pct = Math.max(1, Math.min(95, Math.round(((orig - promo) / orig) * 100)));
        }
        if (headline || subtitle || badge || cta || promo > 0 || pct > 0) {
          out[pid] = {
            ...(headline ? { headline } : {}),
            ...(subtitle ? { subtitle } : {}),
            ...(badge ? { badge } : {}),
            ...(cta ? { cta } : {}),
            ...(orig > 0 ? { flashOriginalPrice: orig } : {}),
            ...(promo > 0 && (orig === 0 || promo < orig) ? { flashPromoPrice: promo } : {}),
            ...(pct > 0 ? { flashDiscountPct: pct } : {}),
          };
        }
      }
      return out;
    };
    const perProductOverrides = sanitizePerProductOverrides(body.per_product_overrides);

    const flashOriginalPrice = Math.max(0, Math.round(Number(body.flash_original_price || 0) || 0));
    const flashPromoPrice = Math.max(0, Math.round(Number(body.flash_promo_price || 0) || 0));
    if (flashPromoPrice > 0 && flashOriginalPrice > 0 && flashPromoPrice >= flashOriginalPrice) {
      return errorResponse(
        'Le prix Flash réduit doit être strictement inférieur au prix normal du produit.',
        400,
        origin
      );
    }
    const flashDiscountPct =
      flashOriginalPrice > 0 && flashPromoPrice > 0 && flashPromoPrice < flashOriginalPrice
        ? Math.max(1, Math.min(95, Math.round(((flashOriginalPrice - flashPromoPrice) / flashOriginalPrice) * 100)))
        : Math.max(0, Math.min(95, Math.round(Number(body.flash_discount_pct || 0) || 0)));

    const rawFlashEnd = String(body.flash_end_at || '').trim();
    let flashEndAt = '';
    if (rawFlashEnd && Number.isFinite(Date.parse(rawFlashEnd))) {
      const parsedEnd = new Date(rawFlashEnd);
      if (parsedEnd.getTime() > Date.now() + 60_000) {
        flashEndAt = parsedEnd.toISOString();
      }
    }
    if (!flashEndAt && (adFormat === 'flash_deal' || adFormat === 'global_campaign')) {
      flashEndAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
    }

    const campaignId = `ad_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const wallet = await ensureSellerAdWallet(db, sellerId, { grantWelcomeIfEligible: true });
    // Privilège Pubs Gratuites (Priorité Basse) — lu STRICTEMENT côté serveur depuis D1 (coché par l'Admin uniquement !)
    const isFreePrivilegedAccount = Number(wallet?.is_free_ads_enabled || 0) === 1;
    const availableWallet = Math.max(0, Number(wallet?.gift_balance_fcfa || 0) + Number(wallet?.paid_balance_fcfa || 0));

    // RÈGLE STRICTE CARTE PUB PRÉCHARGÉE :
    // Un vendeur doit d'abord recharger sa Carte Pub Visa avant de lancer une campagne.
    // Si la carte est vide ou insuffisante, le serveur refuse et invite à recharger la carte d'abord.
    if (!isFreePrivilegedAccount) {
      if (availableWallet <= 0) {
        return jsonResponse(
          {
            success: false,
            error:
              'Votre Carte Pub Visa est vide (0 FCFA). Rechargez d’abord votre carte publicitaire avant de lancer une campagne.',
            code: 'AD_CARD_EMPTY',
            walletBalanceFcfa: 0,
            totalBudgetFcfa: totalBudget,
            missingFcfa: totalBudget,
          },
          402,
          origin
        );
      }
      if (availableWallet < totalBudget) {
        const missingFcfa = Math.ceil(totalBudget - availableWallet);
        return jsonResponse(
          {
            success: false,
            error: `Solde insuffisant sur votre Carte Pub Visa (${Math.round(availableWallet).toLocaleString('fr-FR')} FCFA disponibles pour ${totalBudget.toLocaleString('fr-FR')} FCFA requis). Rechargez d’abord votre carte d’au moins ${missingFcfa.toLocaleString('fr-FR')} FCFA.`,
            code: 'AD_CARD_INSUFFICIENT',
            walletBalanceFcfa: Math.round(availableWallet),
            totalBudgetFcfa: totalBudget,
            missingFcfa,
          },
          402,
          origin
        );
      }
    }

    let paymentStatus: 'paid' | 'pending_payment' = 'paid';
    let giftUsed = 0;
    let paidUsed = 0;
    let approvalStatus: 'pending_review' | 'approved' = 'pending_review';
    let initialStatus: 'active' | 'paused' = 'active';
    let finalDailyBudget = dailyBudget;
    let finalTotalBudget = totalBudget;
    const isFreePrivilegedFlag = isFreePrivilegedAccount ? 1 : 0;

    if (isFreePrivilegedAccount) {
      // Compte autorisé par l'Admin : 0 FCFA, diffusion immédiate, priorité STRICTEMENT derrière les pubs payantes
      paymentStatus = 'paid';
      approvalStatus = 'approved';
      initialStatus = 'active';
      finalDailyBudget = 0;
      finalTotalBudget = 0;
      await safeExec(
        db,
        `INSERT INTO seller_ad_wallet_ledger (
          id, user_id, seller_id, entry_type, amount_fcfa, balance_type, campaign_id, note
        ) VALUES (?, ?, ?, 'free_privileged_campaign', 0, 'gift', ?, ?)`,
        [
          `adled_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          sellerId,
          sellerId,
          campaignId,
          cleanAdText(`Campagne privilège gratuite (priorité basse) « ${name} »`, 260),
        ]
      );
    } else {
      const debit = await debitSellerAdWalletForCampaign(db, {
        userId: sellerId,
        amountFcfa: totalBudget,
        campaignId,
        note: `Campagne « ${name} » (${totalBudget.toLocaleString('fr-FR')} FCFA)`,
      });
      if (!debit.ok) {
        return jsonResponse(
          {
            success: false,
            error: debit.error || 'Solde insuffisant sur votre Carte Pub Visa. Rechargez d’abord votre carte.',
            code: 'AD_CARD_INSUFFICIENT',
            walletBalanceFcfa: Math.round(availableWallet),
            totalBudgetFcfa: totalBudget,
            missingFcfa: Math.max(0, Math.ceil(totalBudget - availableWallet)),
          },
          402,
          origin
        );
      }
      paymentStatus = 'paid';
      giftUsed = debit.giftUsed;
      paidUsed = debit.paidUsed;
      const autoApprove =
        cfg.moderation_mode === 'auto_verified' &&
        cfg.auto_approve_verified_shops === 1 &&
        Number(shopRow.is_verified || 0) === 1;
      approvalStatus = autoApprove ? 'approved' : 'pending_review';
      initialStatus = 'active';
    }

    const promoteTypeLegacy =
      targetScope === 'shop' ? 'shop' : targetScope === 'selected_products' && verifiedProductIds.length > 1 ? 'multi_products' : 'product';

    await safeExec(
      db,
      `INSERT INTO seller_ad_campaigns (
        id, seller_id, name, promote_type, target_ids_json, excluded_ids_json, per_product_overrides_json,
        objective, targeting_json, daily_budget, total_budget, duration_days, start_date, end_date, status,
        ad_format, target_scope, target_category, billing_model, plan_id, target_impressions,
        cpc_rate_fcfa, cpm_rate_fcfa, remaining_budget_fcfa, gift_used_fcfa, paid_used_fcfa,
        payment_status, approval_status, creative_headline, creative_subtitle, creative_badge,
        creative_cta, creative_image_url, creative_theme, creative_flash_theme, flash_discount_pct,
        flash_original_price, flash_promo_price, flash_end_at, is_free_privileged_ad, keywords_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        campaignId,
        sellerId,
        name,
        promoteTypeLegacy,
        JSON.stringify(verifiedProductIds),
        JSON.stringify(excludedIds),
        JSON.stringify(perProductOverrides),
        objective,
        JSON.stringify(targetingObj),
        finalDailyBudget,
        finalTotalBudget,
        durationDays,
        startDate,
        flashEndAt ? flashEndAt.slice(0, 10) : endDate,
        initialStatus,
        adFormat,
        targetScope,
        targetCategory,
        billingModel,
        planId,
        targetImpressions,
        cfg.default_cpc_fcfa,
        cfg.default_cpm_fcfa,
        paymentStatus === 'paid' && !isFreePrivilegedAccount ? finalTotalBudget : 0,
        giftUsed,
        paidUsed,
        paymentStatus,
        approvalStatus,
        creativeHeadline,
        creativeSubtitle,
        creativeBadge,
        creativeCta,
        creativeImageUrl,
        creativeTheme,
        creativeFlashTheme,
        flashDiscountPct,
        flashOriginalPrice,
        flashPromoPrice,
        flashEndAt,
        isFreePrivilegedFlag,
        JSON.stringify(keywordsArr),
      ]
    );

    await syncWalletReservedBalance(db, sellerId);
    if (approvalStatus === 'approved') {
      await syncProductBoostFlagsForSeller(db, sellerId);
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      isFreePrivilegedAccount
        ? `Campagne pub gratuite (priorité basse) lancée en direct`
        : `Campagne pub financée via Carte Pub Visa et soumise à validation (${finalTotalBudget.toLocaleString('fr-FR')} FCFA)`,
      campaignId,
      actorUserId,
      'ads'
    );

    return jsonResponse(
      {
        success: true,
        id: campaignId,
        payment_status: paymentStatus,
        approval_status: approvalStatus,
        is_free_privileged_ad: isFreePrivilegedAccount,
        requiresPayment: false,
        billedProductCount: targetScope === 'shop' ? 1 : effectiveProductCount,
        baseBudgetFcfa,
        productSurchargeFcfa,
        totalBudgetFcfa: finalTotalBudget,
        walletBalanceFcfa: Math.max(0, Math.round(availableWallet - finalTotalBudget)),
        amountDueFcfa: 0,
        useWalletBalance: true,
      },
      200,
      origin
    );
  }

  if (path === '/api/seller/ads/status' && method === 'POST') {
    const id = cleanPlainText(body.id, 80);
    const reqStatus = String(body.status || 'paused').trim().toLowerCase();
    if (!['active', 'paused', 'stopped'].includes(reqStatus)) {
      return errorResponse('Statut publicitaire invalide.', 400, origin);
    }

    const existingAd = await safeFirst(
      db,
      'SELECT * FROM seller_ad_campaigns WHERE id = ? AND seller_id = ?',
      [id, sellerId]
    );
    if (!existingAd) return errorResponse('Campagne introuvable.', 404, origin);

    if (reqStatus === 'active') {
      if (String(existingAd.payment_status || '') !== 'paid') {
        return errorResponse('Réglez d’abord cette campagne avant de l’activer.', 402, origin);
      }
      if (String(existingAd.approval_status || '') !== 'approved') {
        return errorResponse('Cette campagne attend encore la validation de l’administrateur.', 403, origin);
      }
      const isFreeAd = Number(existingAd.is_free_privileged_ad || 0) === 1;
      if (!isFreeAd && Number(existingAd.remaining_budget_fcfa || 0) <= 0) {
        return errorResponse('Le budget de cette campagne est entièrement consommé.', 400, origin);
      }
    }

    await safeExec(
      db,
      'UPDATE seller_ad_campaigns SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?',
      [reqStatus, id, sellerId]
    );

    let refunded = 0;
    if (reqStatus === 'stopped') {
      // Si la campagne n'a pas encore été validée OU est en mode CPC/CPM/vues, restituer le budget restant sur la Carte Pub !
      const bm = String(existingAd.billing_model || 'pack_duration');
      const appr = String(existingAd.approval_status || 'pending_review');
      if (appr === 'pending_review' || bm === 'cpc' || bm === 'cpm' || bm === 'pack_views') {
        const refRes = await refundUnusedCampaignBudget(
          db,
          id,
          `Arrêt de la campagne « ${existingAd.name} » : restitution du budget non consommé sur votre Carte Pub.`
        );
        refunded = refRes.refunded;
      }
    }

    await syncWalletReservedBalance(db, sellerId);
    await syncProductBoostFlagsForSeller(db, sellerId);
    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `Campagne pub ${reqStatus === 'stopped' ? 'arrêtée' : reqStatus === 'active' ? 'reprise' : 'mise en pause'}`,
      id,
      actorUserId,
      'ads'
    );
    return jsonResponse({ success: true, id, status: reqStatus, refunded_fcfa: refunded }, 200, origin);
  }

  if (
    (path === '/api/seller/ads/delete-draft' || path === '/api/seller/ads/delete-campaign') &&
    method === 'POST'
  ) {
    const id = cleanPlainText(body.id, 80);
    if (!id) {
      return errorResponse('Identifiant de campagne manquant.', 400, origin);
    }
    const camp = await safeFirst(
      db,
      `SELECT id, name, status, approval_status, payment_status
       FROM seller_ad_campaigns
       WHERE id = ? AND seller_id = ?
       LIMIT 1`,
      [id, sellerId]
    );
    if (!camp) {
      return errorResponse('Campagne introuvable.', 404, origin);
    }

    const st = String(camp.status || '');
    const appr = String(camp.approval_status || '');
    const pay = String(camp.payment_status || '');
    const isDeletable =
      pay === 'pending_payment' ||
      st === 'stopped' ||
      st === 'completed' ||
      appr === 'rejected' ||
      appr === 'suspended';

    if (!isDeletable) {
      return errorResponse(
        'Arrêtez d’abord cette campagne avant de la supprimer définitivement de votre historique.',
        400,
        origin
      );
    }

    await safeExec(db, `DELETE FROM ad_tracking_events WHERE campaign_id = ?`, [id]);
    await safeExec(db, `DELETE FROM ad_daily_stats WHERE campaign_id = ?`, [id]);
    await safeExec(db, `DELETE FROM seller_ad_campaigns WHERE id = ? AND seller_id = ?`, [id, sellerId]);
    await syncWalletReservedBalance(db, sellerId);
    await syncProductBoostFlagsForSeller(db, sellerId);
    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `Campagne pub supprimée définitivement (${camp.name || id})`,
      id,
      actorUserId,
      'ads'
    );
    return jsonResponse({ success: true, id, deleted: true }, 200, origin);
  }

  if (path === '/api/seller/ads/update-products' && method === 'POST') {
    const id = cleanPlainText(body.id, 80);
    if (!id) {
      return errorResponse('Identifiant de campagne manquant.', 400, origin);
    }
    const camp = await safeFirst(
      db,
      `SELECT id, seller_id, name, target_scope, target_ids_json, excluded_ids_json, per_product_overrides_json
       FROM seller_ad_campaigns
       WHERE id = ? AND seller_id = ?
       LIMIT 1`,
      [id, sellerId]
    );
    if (!camp) {
      return errorResponse('Campagne introuvable.', 404, origin);
    }

    const parseJsonSafe = <T,>(raw: any, fb: T): T => {
      try {
        return raw ? JSON.parse(String(raw)) : fb;
      } catch {
        return fb;
      }
    };

    const targetIds: string[] = Array.isArray(parseJsonSafe(camp.target_ids_json, []))
      ? parseJsonSafe<string[]>(camp.target_ids_json, []).map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    const excludedSet = new Set<string>(
      Array.isArray(parseJsonSafe(camp.excluded_ids_json, []))
        ? parseJsonSafe<string[]>(camp.excluded_ids_json, []).map((x) => String(x || '').trim()).filter(Boolean)
        : []
    );
    let overridesMap: Record<string, any> =
      parseJsonSafe(camp.per_product_overrides_json, {}) &&
      typeof parseJsonSafe(camp.per_product_overrides_json, {}) === 'object'
        ? parseJsonSafe<Record<string, any>>(camp.per_product_overrides_json, {})
        : {};

    const excludeId = cleanPlainText(body.exclude_product_id, 80);
    const restoreId = cleanPlainText(body.restore_product_id, 80);

    if (excludeId) {
      excludedSet.add(excludeId);
    }
    if (restoreId) {
      excludedSet.delete(restoreId);
    }

    if (body.per_product_overrides && typeof body.per_product_overrides === 'object' && !Array.isArray(body.per_product_overrides)) {
      const nextOverrides: Record<string, any> = { ...overridesMap };
      for (const [rawPid, rawVal] of Object.entries(body.per_product_overrides)) {
        const pid = cleanPlainText(rawPid, 80);
        if (!pid) continue;
        if (rawVal === null) {
          delete nextOverrides[pid];
          continue;
        }
        if (typeof rawVal !== 'object' || Array.isArray(rawVal)) continue;
        const v = rawVal as any;
        const origP = Math.max(0, Math.min(50_000_000, Math.round(Number(v.flash_original_price || 0))));
        const promoP = Math.max(0, Math.min(50_000_000, Math.round(Number(v.flash_promo_price || 0))));
        if (origP > 0 && promoP > 0 && promoP >= origP) {
          return errorResponse(
            'Le prix réduit Flash d’un produit doit être strictement inférieur à son prix normal.',
            400,
            origin
          );
        }
        const computedPct =
          origP > 0 && promoP > 0 && promoP < origP
            ? Math.max(1, Math.min(95, Math.round(((origP - promoP) / origP) * 100)))
            : Math.max(0, Math.min(95, Math.round(Number(v.flash_discount_pct || 0))));

        const cleanEntry: Record<string, any> = {};
        const h = cleanPlainText(v.headline, 120);
        const s = cleanPlainText(v.subtitle, 160);
        const b = cleanPlainText(v.badge, 40);
        const c = cleanPlainText(v.cta, 40);
        if (h) cleanEntry.headline = h;
        if (s) cleanEntry.subtitle = s;
        if (b) cleanEntry.badge = b;
        if (c) cleanEntry.cta = c;
        if (origP > 0) cleanEntry.flash_original_price = origP;
        if (promoP > 0) cleanEntry.flash_promo_price = promoP;
        if (computedPct > 0) cleanEntry.flash_discount_pct = computedPct;

        if (Object.keys(cleanEntry).length > 0) {
          nextOverrides[pid] = cleanEntry;
        } else {
          delete nextOverrides[pid];
        }
      }
      // Cap total stored overrides safely
      const capped: Record<string, any> = {};
      for (const [k, v] of Object.entries(nextOverrides).slice(0, 400)) {
        capped[k] = v;
      }
      overridesMap = capped;
    }

    const finalExcluded = Array.from(excludedSet).slice(0, 5000);
    const nowIso = new Date().toISOString();

    await safeExec(
      db,
      `UPDATE seller_ad_campaigns
       SET excluded_ids_json = ?, per_product_overrides_json = ?, updated_at = ?
       WHERE id = ? AND seller_id = ?`,
      [JSON.stringify(finalExcluded), JSON.stringify(overridesMap), nowIso, id, sellerId]
    );

    await syncProductBoostFlagsForSeller(db, sellerId);
    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      excludeId
        ? `Produit retiré de la campagne « ${camp.name || id} »`
        : restoreId
        ? `Produit réintégré dans la campagne « ${camp.name || id} »`
        : `Personnalisation des produits mise à jour sur « ${camp.name || id} »`,
      id,
      actorUserId,
      'ads'
    );

    return jsonResponse(
      {
        success: true,
        id,
        excluded_ids: finalExcluded,
        per_product_overrides: overridesMap,
        target_ids: targetIds,
      },
      200,
      origin
    );
  }

  if (path === '/api/seller/promotions' && method === 'POST') {
    const id = cleanPlainText(body.id, 80) || `prm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = await safeFirst(db, 'SELECT id, seller_id, promo_type FROM seller_promotions WHERE id = ?', [id]);
    if (existing && String(existing.seller_id) !== sellerId) {
      return errorResponse('Accès refusé à cette promotion.', 403, origin);
    }

    const promoType: 'promo_code' | 'flash_sale' =
      String(body.promo_type || 'promo_code').trim().toLowerCase() === 'flash_sale' ? 'flash_sale' : 'promo_code';

    const discountType: 'percent' | 'fixed' = String(body.discount_type || 'percent') === 'fixed' ? 'fixed' : 'percent';
    const rawVal = Math.round(Number(body.discount_value || 0));
    if (discountType === 'percent' && (rawVal < 1 || rawVal > 90)) {
      return errorResponse('La remise en pourcentage doit être comprise entre 1 % et 90 %.', 400, origin);
    }
    if (discountType === 'fixed' && (rawVal < 50 || rawVal > 50_000_000)) {
      return errorResponse('La remise fixe doit être au minimum de 50 FCFA.', 400, origin);
    }

    // CAS A : OFFRE FLASH GRATUITE À COMPTE À REBOURS SUR PRODUITS
    if (promoType === 'flash_sale') {
      const rawIds = Array.isArray(body.product_ids)
        ? body.product_ids.map((x: any) => cleanPlainText(x, 80)).filter(Boolean).slice(0, 40)
        : [];
      if (rawIds.length === 0) {
        return errorResponse('Sélectionnez au moins un produit pour votre Offre Flash.', 400, origin);
      }
      const placeholders = rawIds.map(() => '?').join(',');
      const ownedRows = await safeAll(
        db,
        `SELECT id FROM products WHERE seller_id = ? AND id IN (${placeholders})`,
        [sellerId, ...rawIds]
      );
      const verifiedPids = ownedRows.map((r: any) => String(r.id));
      if (verifiedPids.length === 0) {
        return errorResponse('Aucun des produits sélectionnés n’appartient à votre boutique.', 403, origin);
      }
      const startIsoRaw = cleanPlainText(body.start_date, 32) || new Date().toISOString();
      const endIsoRaw = cleanPlainText(body.end_date, 32);
      const startMs = Date.parse(startIsoRaw.length <= 10 ? `${startIsoRaw}T00:00:00Z` : startIsoRaw);
      const endMs = endIsoRaw ? Date.parse(endIsoRaw.length <= 10 ? `${endIsoRaw}T23:59:59Z` : endIsoRaw) : NaN;
      if (!Number.isFinite(endMs) || endMs <= Date.now() + 60_000) {
        return errorResponse('Indiquez une date et heure de fin future pour le compte à rebours de l’Offre Flash.', 400, origin);
      }
      if (Number.isFinite(startMs) && endMs <= startMs) {
        return errorResponse('La fin de l’Offre Flash doit être postérieure au début.', 400, origin);
      }
      const finalStart = Number.isFinite(startMs) ? new Date(startMs).toISOString() : new Date().toISOString();
      const finalEnd = new Date(endMs).toISOString();
      const title = cleanPlainText(body.title, 100) || `Offre Flash -${rawVal}${discountType === 'percent' ? '%' : ' FCFA'}`;
      const status = String(body.status || 'active') === 'paused' ? 'paused' : 'active';

      if (existing) {
        await db
          .prepare(
            `UPDATE seller_promotions
             SET promo_type = 'flash_sale', title = ?, code = '', discount_type = ?, discount_value = ?,
                 product_ids_json = ?, start_date = ?, end_date = ?, status = ?
             WHERE id = ? AND seller_id = ?`
          )
          .bind(title, discountType, rawVal, JSON.stringify(verifiedPids), finalStart, finalEnd, status, id, sellerId)
          .run();
      } else {
        await db
          .prepare(
            `INSERT INTO seller_promotions (
              id, seller_id, promo_type, title, code, discount_type, discount_value,
              min_purchase, min_qty, tiers_json, product_ids_json, audience, start_date, end_date, usage_limit, status
            ) VALUES (?, ?, 'flash_sale', ?, '', ?, ?, 0, 1, '[]', ?, 'all', ?, ?, 0, ?)`
          )
          .bind(id, sellerId, title, discountType, rawVal, JSON.stringify(verifiedPids), finalStart, finalEnd, status)
          .run();
      }

      await syncSellerFlashSaleProducts(db, sellerId);
      await logSellerAction(
        db,
        sellerId,
        actorLabel,
        existing ? `Offre Flash modifiée : ${title}` : `Offre Flash créée : ${title}`,
        `${verifiedPids.length} produit(s) · ${discountType === 'percent' ? `-${rawVal}%` : `-${rawVal} FCFA`} jusqu'au ${finalEnd.slice(0, 16).replace('T', ' ')}`,
        actorUserId,
        'promotions'
      );
      return jsonResponse({ success: true, id, promo_type: 'flash_sale' }, existing ? 200 : 201, origin);
    }

    // CAS B : CODE PROMO CLASSIQUE
    const cleanCode = String(body.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 24);
    if (cleanCode.length < 3) {
      return errorResponse('Le code promo doit contenir au moins 3 caractères (lettres ou chiffres).', 400, origin);
    }

    const dupCode = await safeFirst(
      db,
      'SELECT id FROM seller_promotions WHERE seller_id = ? AND UPPER(TRIM(code)) = ? AND id != ?',
      [sellerId, cleanCode, id]
    );
    if (dupCode) {
      return errorResponse(`Le code promo « ${cleanCode} » existe déjà dans votre boutique.`, 409, origin);
    }

    const title = cleanPlainText(body.title, 100) || `Code ${cleanCode}`;
    const minPurchase = Math.max(0, Math.min(500_000_000, Math.round(Number(body.min_purchase || 0))));
    const usageLimit = Math.max(0, Math.min(1_000_000, parseInt(String(body.usage_limit || 0), 10) || 0));
    const startDate = cleanPlainText(body.start_date, 16) || new Date().toISOString().slice(0, 10);
    const endDate = cleanPlainText(body.end_date, 16);
    if (endDate && startDate && endDate < startDate) {
      return errorResponse('La date de fin doit être postérieure à la date de début.', 400, origin);
    }
    const status = String(body.status || 'active') === 'paused' ? 'paused' : 'active';

    if (existing) {
      await db
        .prepare(
          `UPDATE seller_promotions
           SET promo_type = 'promo_code', title = ?, code = ?, discount_type = ?, discount_value = ?,
               min_purchase = ?, start_date = ?, end_date = ?, usage_limit = ?, status = ?
           WHERE id = ? AND seller_id = ?`
        )
        .bind(title, cleanCode, discountType, rawVal, minPurchase, startDate, endDate, usageLimit, status, id, sellerId)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO seller_promotions (
            id, seller_id, promo_type, title, code, discount_type, discount_value,
            min_purchase, min_qty, tiers_json, product_ids_json, audience, start_date, end_date, usage_limit, status
          ) VALUES (?, ?, 'promo_code', ?, ?, ?, ?, ?, 1, '[]', '[]', 'all', ?, ?, ?, ?)`
        )
        .bind(id, sellerId, title, cleanCode, discountType, rawVal, minPurchase, startDate, endDate, usageLimit, status)
        .run();
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      existing ? `Code promo modifié : ${cleanCode}` : `Code promo créé : ${cleanCode}`,
      `${discountType === 'percent' ? `-${rawVal}%` : `-${rawVal} FCFA`}${minPurchase > 0 ? ` • Min ${minPurchase} FCFA` : ''}`,
      actorUserId,
      'promotions'
    );
    return jsonResponse({ success: true, id, code: cleanCode }, existing ? 200 : 201, origin);
  }

  if (path === '/api/seller/promotions/status' && method === 'POST') {
    const id = cleanPlainText(body.id, 80);
    const nextStatus = String(body.status || '').trim().toLowerCase() === 'paused' ? 'paused' : 'active';
    const existing = await safeFirst(db, 'SELECT id, code, promo_type, title FROM seller_promotions WHERE id = ? AND seller_id = ?', [id, sellerId]);
    if (!existing) return errorResponse('Promotion introuvable.', 404, origin);
    await safeExec(
      db,
      'UPDATE seller_promotions SET status = ? WHERE id = ? AND seller_id = ?',
      [nextStatus, id, sellerId]
    );
    if (String(existing.promo_type || '') === 'flash_sale') {
      await syncSellerFlashSaleProducts(db, sellerId);
    }
    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      `${String(existing.promo_type) === 'flash_sale' ? 'Offre Flash' : 'Code promo'} ${nextStatus === 'active' ? 'activé' : 'mis en pause'}`,
      String(existing.code || existing.title || id),
      actorUserId,
      'promotions'
    );
    return jsonResponse({ success: true, id, status: nextStatus }, 200, origin);
  }

  if (path === '/api/seller/promotions/delete' && method === 'POST') {
    const id = cleanPlainText(body.id, 80);
    if (!id) return errorResponse('Promotion introuvable.', 400, origin);
    const existing = await safeFirst(db, 'SELECT id, promo_type FROM seller_promotions WHERE id = ? AND seller_id = ?', [id, sellerId]);
    await safeExec(db, 'DELETE FROM seller_promotions WHERE id = ? AND seller_id = ?', [id, sellerId]);
    if (existing && String(existing.promo_type || '') === 'flash_sale') {
      await syncSellerFlashSaleProducts(db, sellerId);
    }
    await logSellerAction(db, sellerId, actorLabel, 'Promotion supprimée', id, actorUserId, 'promotions');
    return jsonResponse({ success: true }, 200, origin);
  }

  // ==========================================================================
  // 6. FINANCES & COMPTABILITÉ AUTONOME BOUTIQUE (0 % COMM, SANS RETRAIT PLATEFORME)
  // ==========================================================================
  if (path === '/api/seller/wallet/payout-methods' && method === 'POST') {
    if (isCollaborator) {
      return errorResponse("Seul le propriétaire de la boutique peut modifier les comptes de paiement.", 403, origin);
    }
    const allowedProviders = ['Wave', 'Orange Money', 'MTN MoMo', 'Moov Money', 'Virement Bancaire', 'Autre'];
    const rawProvider = cleanPlainText(body.provider, 40) || 'Wave';
    const provider = allowedProviders.includes(rawProvider) ? rawProvider : 'Autre';
    const accountLabel = cleanPlainText(body.account_label, 80) || 'Compte principal';
    const accountNumber = cleanPlainText(body.account_number, 60);
    if (!accountNumber || accountNumber.length < 6) {
      return errorResponse('Numéro de compte ou téléphone valide requis.', 400, origin);
    }
    const id = cleanPlainText(body.id, 80) || `pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (body.is_default) {
      await safeExec(db, 'UPDATE seller_payout_methods SET is_default = 0 WHERE seller_id = ?', [sellerId]);
    }
    await db
      .prepare(
        `INSERT INTO seller_payout_methods (id, seller_id, provider, account_label, account_number, is_default)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, account_label = excluded.account_label, account_number = excluded.account_number, is_default = excluded.is_default`
      )
      .bind(id, sellerId, provider, accountLabel, accountNumber, body.is_default ? 1 : 0)
      .run();
    await logSellerAction(db, sellerId, actorLabel, 'Compte paiement enregistré', `${provider} • ${accountNumber}`, actorUserId, 'finances');
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/wallet/payout-methods/default' && method === 'POST') {
    if (isCollaborator) {
      return errorResponse("Seul le propriétaire de la boutique peut modifier le compte principal.", 403, origin);
    }
    const id = cleanPlainText(body.id, 80);
    if (!id) return errorResponse('Compte introuvable.', 400, origin);
    await safeExec(db, 'UPDATE seller_payout_methods SET is_default = 0 WHERE seller_id = ?', [sellerId]);
    await safeExec(db, 'UPDATE seller_payout_methods SET is_default = 1 WHERE id = ? AND seller_id = ?', [id, sellerId]);
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/wallet/payout-methods/delete' && method === 'POST') {
    if (isCollaborator) {
      return errorResponse("Seul le propriétaire de la boutique peut supprimer un compte de paiement.", 403, origin);
    }
    const id = cleanPlainText(body.id, 80);
    if (!id) return errorResponse('Compte introuvable.', 400, origin);
    await safeExec(db, 'DELETE FROM seller_payout_methods WHERE id = ? AND seller_id = ?', [id, sellerId]);
    await logSellerAction(db, sellerId, actorLabel, 'Compte paiement supprimé', id, actorUserId, 'finances');
    return jsonResponse({ success: true }, 200, origin);
  }

  // Enregistrer une dépense ou une recette manuelle dans la comptabilité autonome de la boutique
  if (path === '/api/seller/wallet/entry' && method === 'POST') {
    const entryKind = String(body.kind || 'expense').trim().toLowerCase() === 'manual_income' ? 'manual_income' : 'expense';
    const rawAmount = Math.round(Number(body.amount || 0));
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 1000000000) {
      return errorResponse('Montant invalide (doit être supérieur à 0 FCFA).', 400, origin);
    }
    const category = cleanPlainText(body.category, 80) || (entryKind === 'expense' ? 'Dépense boutique' : 'Vente directe boutique');
    const note = cleanPlainText(body.note, 220);
    const id = `tx_man_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const ref = `${entryKind === 'expense' ? 'DEP' : 'REC'}-${Date.now().toString().slice(-6)}`;
    const signedAmount = entryKind === 'expense' ? -rawAmount : rawAmount;

    await db
      .prepare(
        `INSERT INTO seller_wallet_transactions (id, seller_id, tx_type, origin, reference, amount, fee_amount, net_amount, status, note)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'recorded', ?)`
      )
      .bind(id, sellerId, entryKind, category, ref, signedAmount, signedAmount, note || `Saisi par ${actorLabel}`)
      .run();

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      entryKind === 'expense' ? `Dépense enregistrée (-${rawAmount} FCFA)` : `Recette enregistrée (+${rawAmount} FCFA)`,
      `${category}${note ? ` • ${note}` : ''}`,
      actorUserId,
      'finances'
    );
    return jsonResponse({ success: true, id, reference: ref }, 201, origin);
  }

  if (path === '/api/seller/wallet/entry/delete' && method === 'POST') {
    const id = cleanPlainText(body.id, 90);
    if (!id || id.startsWith('tx_ord_')) {
      return errorResponse('Impossible de supprimer une écriture automatique liée à une commande.', 400, origin);
    }
    await safeExec(
      db,
      "DELETE FROM seller_wallet_transactions WHERE id = ? AND seller_id = ? AND tx_type IN ('expense', 'manual_income')",
      [id, sellerId]
    );
    await logSellerAction(db, sellerId, actorLabel, 'Écriture manuelle supprimée', id, actorUserId, 'finances');
    return jsonResponse({ success: true }, 200, origin);
  }

  // ==========================================================================
  // 7. AVIS & RÉPUTATION (RÉPONSE PUBLIQUE MODIFIABLE + SIGNALEMENT ADMIN)
  // ==========================================================================
  const reviewMatch = path.match(/^\/api\/seller\/reviews\/([^/]+)\/action$/);
  if (reviewMatch && method === 'POST') {
    const reviewId = decodeURIComponent(reviewMatch[1]);
    const rev = await safeFirst(
      db,
      `SELECT r.id, p.title AS product_title FROM product_reviews r INNER JOIN products p ON p.id = r.product_id WHERE r.id = ? AND p.seller_id = ?`,
      [reviewId, sellerId]
    );
    if (!rev) return errorResponse('Avis introuvable.', 404, origin);

    const action = String(body.action || 'reply').trim().toLowerCase();
    if (action === 'reply') {
      const cleanReply = cleanPlainText(body.reply, 1000);
      if (!cleanReply) return errorResponse('Veuillez écrire une réponse.', 400, origin);
      await safeExec(
        db,
        `UPDATE product_reviews SET seller_reply = ?, seller_reply_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [cleanReply, reviewId]
      );
      await logSellerAction(db, sellerId, actorLabel, 'Réponse publiée sur avis client', rev.product_title || reviewId, actorUserId, 'reviews');
    } else if (action === 'report') {
      const cleanReason = cleanPlainText(body.reason, 400) || 'Avis abusif ou suspect signalé par le vendeur';
      await safeExec(
        db,
        `UPDATE product_reviews SET is_reported = 1, report_reason = ? WHERE id = ?`,
        [cleanReason, reviewId]
      );
      await logSellerAction(db, sellerId, actorLabel, 'Avis signalé à la modération', `${rev.product_title || ''} • ${cleanReason}`, actorUserId, 'reviews');
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  // ==========================================================================
  // 8. CRM (GROUPES CLIENTS & RÉPONSES RAPIDES) & COMMUNAUTÉ / ANNONCES
  // ==========================================================================
  if (path === '/api/seller/crm/groups' && method === 'POST') {
    const id = cleanPlainText(body.id, 80) || `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const name = cleanPlainText(body.name, 80) || 'Nouveau groupe';
    const desc = cleanPlainText(body.description, 220);
    const color = sanitizeHexColor(body.color, '#f97316');
    const cids = Array.isArray(body.customer_ids)
      ? body.customer_ids.map((x: any) => cleanPlainText(x, 90)).filter(Boolean).slice(0, 500)
      : [];
    await db
      .prepare(
        `INSERT INTO seller_customer_groups (id, seller_id, name, description, color, customer_ids_json)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, color = excluded.color, customer_ids_json = excluded.customer_ids_json`
      )
      .bind(id, sellerId, name, desc, color, JSON.stringify(cids))
      .run();
    await logSellerAction(db, sellerId, actorLabel, 'Groupe clients enregistré', `${name} (${cids.length} clients)`, actorUserId, 'messages_crm');
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/crm/groups/delete' && method === 'POST') {
    const id = cleanPlainText(body.id, 80);
    if (!id) return errorResponse('Groupe introuvable.', 400, origin);
    await safeExec(db, 'DELETE FROM seller_customer_groups WHERE id = ? AND seller_id = ?', [id, sellerId]);
    await logSellerAction(db, sellerId, actorLabel, 'Groupe clients supprimé', id, actorUserId, 'messages_crm');
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/crm/quick-replies' && method === 'POST') {
    const id = cleanPlainText(body.id, 80) || `qr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const shortcut = cleanPlainText(body.shortcut, 30) || '/msg';
    const title = cleanPlainText(body.title, 80) || 'Réponse rapide';
    const qrBody = cleanPlainText(body.body, 800);
    if (!qrBody) return errorResponse('Contenu de la réponse rapide requis.', 400, origin);
    await db
      .prepare(
        `INSERT INTO seller_quick_replies (id, seller_id, shortcut, title, body)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET shortcut = excluded.shortcut, title = excluded.title, body = excluded.body`
      )
      .bind(id, sellerId, shortcut, title, qrBody)
      .run();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/crm/quick-replies/delete' && method === 'POST') {
    await safeExec(db, 'DELETE FROM seller_quick_replies WHERE id = ? AND seller_id = ?', [cleanPlainText(body.id, 80), sellerId]);
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/community/announcements' && method === 'POST') {
    const title = cleanPlainText(body.title, 120);
    const annBody = cleanPlainText(body.body, 1000);
    if (!title || !annBody) return errorResponse('Titre et message requis.', 400, origin);
    const allowedKinds = ['announcement', 'new_arrival', 'subscriber_offer'];
    const kind = allowedKinds.includes(String(body.kind || '')) ? String(body.kind) : 'announcement';
    const productId = cleanPlainText(body.product_id, 90);
    const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const followers = await safeFirst(db, 'SELECT COUNT(*) AS c FROM seller_follows WHERE seller_id = ?', [sellerId]);
    await db
      .prepare(
        `INSERT INTO seller_announcements (id, seller_id, title, body, kind, product_id, reach_count)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, sellerId, title, annBody, kind, productId, Number(followers?.c || 0))
      .run();
    await logSellerAction(db, sellerId, actorLabel, 'Annonce boutique publiée', title, actorUserId, 'loyalty');
    return jsonResponse({ success: true, id }, 201, origin);
  }

  if (path === '/api/seller/community/announcements/delete' && method === 'POST') {
    const id = cleanPlainText(body.id, 80);
    if (!id) return errorResponse('Annonce introuvable.', 400, origin);
    await safeExec(db, 'DELETE FROM seller_announcements WHERE id = ? AND seller_id = ?', [id, sellerId]);
    await logSellerAction(db, sellerId, actorLabel, 'Annonce boutique supprimée', id, actorUserId, 'loyalty');
    return jsonResponse({ success: true }, 200, origin);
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
  // 9. VIDÉOS PRODUITS (<= 60s — SYNCHRONISÉES AVEC PRODUITS & VITRINE BOUTIQUE)
  // ==========================================================================
  if (path === '/api/seller/media/videos' && method === 'POST') {
    const rawDuration = Number(body.duration_sec || 0);
    if (rawDuration > 60) {
      return errorResponse('Règle boutique : la durée maximale d’une vidéo produit est de 60 secondes.', 400, origin);
    }
    const duration = Math.max(1, Math.min(60, Math.round(rawDuration || 30)));
    const safeVideoUrl = sanitizeSafeMediaUrl(body.video_url);
    if (!safeVideoUrl) {
      return errorResponse('Veuillez importer une vidéo valide (MP4 / WebM / MOV, max 60s).', 400, origin);
    }

    const id = cleanPlainText(body.id, 80) || `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = await safeFirst(db, 'SELECT id, seller_id FROM seller_videos WHERE id = ?', [id]);
    if (existing && String(existing.seller_id) !== sellerId) {
      return errorResponse('Accès refusé à cette vidéo.', 403, origin);
    }

    let linkedProductId = cleanPlainText(body.product_id, 90);
    let linkedProductTitle = '';
    let fallbackThumb = sanitizeSafeMediaUrl(body.thumbnail_url);

    if (linkedProductId) {
      const prod = await safeFirst(
        db,
        'SELECT id, title, image_urls_json FROM products WHERE id = ? AND seller_id = ?',
        [linkedProductId, sellerId]
      );
      if (prod) {
        linkedProductTitle = String(prod.title || '');
        if (!fallbackThumb) {
          const imgs = parseJsonSafe<string[]>(prod.image_urls_json, []);
          fallbackThumb = sanitizeSafeMediaUrl(imgs[0] || '');
        }
      } else {
        linkedProductId = '';
      }
    }

    const safeTitle = cleanPlainText(body.title, 120) || linkedProductTitle || 'Vidéo produit';
    const safeDesc = cleanPlainText(body.description, 500);

    if (existing) {
      await db
        .prepare(
          `UPDATE seller_videos
           SET title = ?, description = ?, video_url = ?, thumbnail_url = ?, duration_sec = ?, product_id = ?, product_title = ?, status = 'published'
           WHERE id = ? AND seller_id = ?`
        )
        .bind(safeTitle, safeDesc, safeVideoUrl, fallbackThumb, duration, linkedProductId, linkedProductTitle, id, sellerId)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO seller_videos (
            id, seller_id, title, description, video_url, thumbnail_url, duration_sec,
            product_id, product_title, views, likes, comments_count, shares, subs_gained, orders_attributed,
            avg_watch_sec, retention_pct, feed_expires_at, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, '', 'published')`
        )
        .bind(id, sellerId, safeTitle, safeDesc, safeVideoUrl, fallbackThumb, duration, linkedProductId, linkedProductTitle)
        .run();
    }

    // Synchroniser automatiquement avec la fiche produit (bouton Vidéo côté acheteur)
    if (linkedProductId) {
      await safeExec(
        db,
        `UPDATE products SET video_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ?`,
        [safeVideoUrl, linkedProductId, sellerId]
      );
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      existing ? 'Vidéo produit modifiée' : 'Vidéo produit publiée',
      `${safeTitle} (${duration}s)${linkedProductTitle ? ` • ${linkedProductTitle}` : ''}`,
      actorUserId,
      'videos_lives'
    );
    return jsonResponse({ success: true, id, video_url: safeVideoUrl, product_id: linkedProductId }, existing ? 200 : 201, origin);
  }

  if (path === '/api/seller/media/videos/delete' && method === 'POST') {
    const id = cleanPlainText(body.id, 80);
    if (!id) return errorResponse('Vidéo introuvable.', 400, origin);
    const existing = await safeFirst(
      db,
      'SELECT id, title, video_url, product_id FROM seller_videos WHERE id = ? AND seller_id = ?',
      [id, sellerId]
    );
    if (!existing) return errorResponse('Vidéo introuvable.', 404, origin);

    await safeExec(db, 'DELETE FROM seller_videos WHERE id = ? AND seller_id = ?', [id, sellerId]);

    // Si cette vidéo était celle affichée sur la fiche produit, basculer vers une autre vidéo du produit ou vider proprement
    if (existing.product_id && existing.video_url) {
      const nextVid = await safeFirst(
        db,
        `SELECT video_url FROM seller_videos WHERE seller_id = ? AND product_id = ? AND COALESCE(video_url, '') != '' ORDER BY datetime(created_at) DESC LIMIT 1`,
        [sellerId, existing.product_id]
      );
      await safeExec(
        db,
        `UPDATE products SET video_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND seller_id = ? AND video_url = ?`,
        [String(nextVid?.video_url || ''), existing.product_id, sellerId, existing.video_url]
      );
    }

    await logSellerAction(db, sellerId, actorLabel, 'Vidéo produit supprimée', String(existing.title || id), actorUserId, 'videos_lives');
    return jsonResponse({ success: true }, 200, origin);
  }

  if (path === '/api/seller/media/lives' && method === 'POST') {
    return errorResponse('Les Lives commerciaux ne sont pas actifs. Utilisez les Vidéos produits (≤ 60s).', 410, origin);
  }

  // ==========================================================================
  // 10. PARAMÈTRES BOUTIQUE, ÉQUIPE, SÉCURITÉ, WIDGETS, OBJECTIFS
  // ==========================================================================
  if (path === '/api/seller/settings/profile' && method === 'POST') {
    const blockedCheck = await safeFirst(db, 'SELECT is_blocked, block_reason FROM shop_profiles WHERE user_id = ?', [sellerId]);
    if (Number(blockedCheck?.is_blocked || 0) === 1) {
      return errorResponse(blockedCheck?.block_reason || 'Boutique suspendue par la modération.', 403, origin);
    }

    const safeShopName = cleanPlainText(body.shop_name || 'Ma Boutique', 100) || 'Ma Boutique';
    const safeShopPhone = cleanPlainText(body.shop_phone, 40);
    const safeShopWhatsapp = cleanPlainText(body.shop_whatsapp, 40);
    const safeAvatarUrl = body.clear_avatar ? '' : sanitizeSafeMediaUrl(body.shop_avatar_url);
    const safeBannerUrl = body.clear_banner ? '' : sanitizeSafeMediaUrl(body.shop_banner_url);
    const safeSpecialties = normalizeShopSpecialtiesInput(
      body.shop_specialties ?? body.shopSpecialties,
      body.shop_category || 'Vente de produits électriques & Tech'
    );
    const safeCategory = safeSpecialties[0] || cleanPlainText(body.shop_category || 'Vente de produits électriques & Tech', 120);
    const safeSpecialtiesJson = JSON.stringify(safeSpecialties);
    const safeDescription = cleanPlainText(body.shop_description, 2000);
    const safeAddress = cleanPlainText(body.address, 250);
    const safeCountry = cleanPlainText(body.country || "Côte d'Ivoire", 80);
    const safeCity = cleanPlainText(body.city || 'Abidjan', 80);
    const safeEmail = cleanPlainText(body.email, 160);
    const safeHoursText = cleanPlainText(body.hours?.text ?? body.hours_text ?? '', 160);
    const safeTerms = cleanPlainText(body.terms_of_sale, 2000);
    const safeReturnPolicy = cleanPlainText(body.return_policy, 2000);
    const safeAccent = sanitizeHexColor(body.theme_accent, '#f97316');
    const safePromoBanner = cleanPlainText(body.promo_banner_text, 220);
    const safeDisplayOrder = sanitizeDisplayOrderMode(body.display_order_mode);
    const safeBannerFit = body.banner_fit_mode === 'reduced' ? 'reduced' : 'full';
    const safeBannerPosY = Math.max(0, Math.min(100, Math.round(Number(body.banner_pos_y ?? 50) || 50)));
    const clearAvatarFlag = body.clear_avatar ? 1 : 0;
    const clearBannerFlag = body.clear_banner ? 1 : 0;

    await db
      .prepare(
        `INSERT INTO shop_profiles (
          user_id, shop_name, shop_phone, shop_whatsapp, shop_avatar_url, shop_category, shop_specialties_json,
          shop_description, shop_banner_url, address, country, city, email, hours_json,
          terms_of_sale, return_policy, theme_accent, featured_product_ids_json, promo_banner_text, display_order_mode,
          banner_fit_mode, banner_pos_y, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id) DO UPDATE SET
          shop_name = excluded.shop_name,
          shop_phone = excluded.shop_phone,
          shop_whatsapp = excluded.shop_whatsapp,
          shop_avatar_url = CASE WHEN ? = 1 THEN '' WHEN excluded.shop_avatar_url != '' THEN excluded.shop_avatar_url ELSE shop_profiles.shop_avatar_url END,
          shop_category = excluded.shop_category,
          shop_specialties_json = excluded.shop_specialties_json,
          shop_description = excluded.shop_description,
          shop_banner_url = CASE WHEN ? = 1 THEN '' WHEN excluded.shop_banner_url != '' THEN excluded.shop_banner_url ELSE shop_profiles.shop_banner_url END,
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
          banner_fit_mode = excluded.banner_fit_mode,
          banner_pos_y = excluded.banner_pos_y,
          updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        sellerId,
        safeShopName,
        safeShopPhone,
        safeShopWhatsapp,
        safeAvatarUrl,
        safeCategory,
        safeSpecialtiesJson,
        safeDescription,
        safeBannerUrl,
        safeAddress,
        safeCountry,
        safeCity,
        safeEmail,
        JSON.stringify({ text: safeHoursText }),
        safeTerms,
        safeReturnPolicy,
        safeAccent,
        JSON.stringify(Array.isArray(body.featured_product_ids) ? body.featured_product_ids.slice(0, 50) : []),
        safePromoBanner,
        safeDisplayOrder,
        safeBannerFit,
        safeBannerPosY,
        clearAvatarFlag,
        clearBannerFlag
      )
      .run();

    // Initialiser la Carte Pub Visa de la boutique et créditer atomiquement le crédit cadeau de bienvenue défini par l'Admin
    await ensureSellerAdWallet(db, sellerId, { grantWelcomeIfEligible: true, sellerShopName: safeShopName }).catch(() => {});

    // Synchroniser immédiatement l'identité de la boutique sur tous les produits déjà publiés de ce compte
    await safeExec(
      db,
      `UPDATE products
       SET seller_name = ?,
           seller_phone = CASE WHEN ? != '' THEN ? ELSE seller_phone END,
           seller_whatsapp = CASE WHEN ? != '' THEN ? ELSE seller_whatsapp END,
           seller_avatar_url = CASE WHEN ? = 1 THEN '' WHEN ? != '' THEN ? ELSE seller_avatar_url END
       WHERE seller_id = ?`,
      [safeShopName, safeShopPhone, safeShopPhone, safeShopWhatsapp, safeShopWhatsapp, clearAvatarFlag, safeAvatarUrl, safeAvatarUrl, sellerId]
    );

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      'Paramètres boutique mis à jour',
      `${safeShopName} (${safeCategory})`,
      actorUserId,
      'settings',
      'action'
    );
    return jsonResponse({ success: true }, 200, origin);
  }

  // Vérification de compte StudyCloud par email avant ajout collaborateur (avec anti-énumération)
  if (path === '/api/seller/settings/team/lookup-user' && method === 'POST') {
    const rlLookupKey = `lookup_${actorUserId}`;
    const window15m = 15 * 60 * 1000;
    if (await isRateLimited(db, rlLookupKey, 20, window15m)) {
      return errorResponse('Trop de recherches effectuées. Veuillez patienter quelques minutes.', 429, origin);
    }
    await recordRateLimitHit(db, rlLookupKey, window15m);

    const email = cleanPlainText(body.email, 160).toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return errorResponse('Format d’email invalide.', 400, origin);
    }
    const userRow = await safeFirst(
      db,
      'SELECT id, name, email, phone, avatar_url FROM users WHERE LOWER(TRIM(email)) = ?',
      [email]
    );
    if (!userRow) {
      return jsonResponse(
        {
          success: false,
          found: false,
          error: 'Aucun compte StudyCloud trouvé avec cet email. Le collaborateur doit créer un compte StudyCloud avant d’être ajouté.',
        },
        404,
        origin
      );
    }
    if (String(userRow.id) === sellerId) {
      return errorResponse('Vous ne pouvez pas vous ajouter vous-même comme collaborateur.', 400, origin);
    }
    return jsonResponse(
      {
        success: true,
        found: true,
        user: {
          id: userRow.id,
          name: userRow.name || '',
          email: userRow.email || email,
          phone: userRow.phone || '',
          avatar_url: userRow.avatar_url || '',
        },
      },
      200,
      origin
    );
  }

  // Ajout ou modification d'un collaborateur (compte StudyCloud obligatoire + numéro live + code secret unique)
  if (path === '/api/seller/settings/team' && method === 'POST') {
    const email = cleanPlainText(body.email, 160).toLowerCase();
    const inputName = cleanPlainText(body.name, 100);
    const inputPhone = cleanPlainText(body.phone, 40);
    const role = cleanPlainText(body.role || 'Gestionnaire commandes', 80) || 'Gestionnaire commandes';
    const permissions = Array.isArray(body.permissions)
      ? Array.from(
          new Set(
            body.permissions
              .map((p: any) => String(p).trim())
              .filter((p: string) => ALL_SELLER_MENU_PERMISSIONS.includes(p))
          )
        )
      : ['overview', 'orders', 'messages_crm'];

    if (!email) return errorResponse('L’email StudyCloud du collaborateur est obligatoire.', 400, origin);

    // 1. Vérifier que le collaborateur possède un vrai compte StudyCloud
    const targetUser = await safeFirst(
      db,
      'SELECT id, name, email, phone, avatar_url FROM users WHERE LOWER(TRIM(email)) = ?',
      [email]
    );
    if (!targetUser) {
      return errorResponse(
        'Cet utilisateur n’a pas encore de compte sur StudyCloud. Il doit d’abord créer un compte avec cet email.',
        404,
        origin
      );
    }
    if (String(targetUser.id) === sellerId) {
      return errorResponse('Vous êtes déjà le propriétaire de cette boutique.', 400, origin);
    }

    const existingId = String(body.id || '').trim();
    const livePhone = String(targetUser.phone || inputPhone || '').trim();
    const finalName = inputName || String(targetUser.name || 'Collaborateur').trim();

    if (existingId) {
      const existingRow = await safeFirst(
        db,
        'SELECT * FROM seller_team_members WHERE id = ? AND seller_id = ?',
        [existingId, sellerId]
      );
      if (!existingRow) return errorResponse('Collaborateur introuvable.', 404, origin);

      await db
        .prepare(
          `UPDATE seller_team_members
           SET employee_user_id = ?, name = ?, phone = ?, email = ?, role = ?, permissions_json = ?
           WHERE id = ? AND seller_id = ?`
        )
        .bind(targetUser.id, finalName, livePhone, targetUser.email || email, role, JSON.stringify(permissions), existingId, sellerId)
        .run();

      await logSellerAction(
        db,
        sellerId,
        actorLabel,
        'Permissions collaborateur modifiées',
        `${finalName} (${role}) — ${permissions.length} accès`,
        actorUserId,
        'settings',
        'security'
      );
      return jsonResponse({ success: true, id: existingId, invite_code: existingRow.invite_code || '' }, 200, origin);
    }

    // Empêcher les doublons pour le même compte StudyCloud sur cette boutique
    const alreadyAdded = await safeFirst(
      db,
      'SELECT id FROM seller_team_members WHERE seller_id = ? AND (employee_user_id = ? OR LOWER(TRIM(email)) = ?)',
      [sellerId, targetUser.id, email]
    );
    if (alreadyAdded) {
      return errorResponse('Cet utilisateur est déjà enregistré dans votre équipe. Modifiez ses permissions directement.', 409, origin);
    }

    const id = `emp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const inviteCode = await generateUniqueInviteCode(db);

    await db
      .prepare(
        `INSERT INTO seller_team_members (
          id, seller_id, employee_user_id, name, phone, email, role, permissions_json,
          invite_code, invite_code_claimed, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'active')`
      )
      .bind(id, sellerId, targetUser.id, finalName, livePhone, targetUser.email || email, role, JSON.stringify(permissions), inviteCode)
      .run();

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      'Collaborateur ajouté (code secret généré)',
      `${finalName} (${targetUser.email || email}) • Rôle : ${role} • ${permissions.length} menu(s) autorisé(s)`,
      actorUserId,
      'settings',
      'security'
    );
    return jsonResponse({ success: true, id, invite_code: inviteCode, live_phone: livePhone }, 201, origin);
  }

  // Gestion du code secret (régénérer ou supprimer SANS affecter un collaborateur déjà connecté)
  if (path === '/api/seller/settings/team/code' && method === 'POST') {
    const memberId = String(body.id || '').trim();
    const action = String(body.action || 'regenerate').trim();
    const member = await safeFirst(db, 'SELECT * FROM seller_team_members WHERE id = ? AND seller_id = ?', [memberId, sellerId]);
    if (!member) return errorResponse('Collaborateur introuvable.', 404, origin);

    if (action === 'delete') {
      await db
        .prepare(`UPDATE seller_team_members SET invite_code = '' WHERE id = ? AND seller_id = ?`)
        .bind(memberId, sellerId)
        .run();
      await logSellerAction(
        db,
        sellerId,
        actorLabel,
        'Code secret supprimé',
        `Code supprimé pour ${member.name} (accès connecté préservé)`,
        actorUserId,
        'settings',
        'security'
      );
      return jsonResponse({ success: true, invite_code: '' }, 200, origin);
    }

    const nextCode = await generateUniqueInviteCode(db);
    await db
      .prepare(
        `UPDATE seller_team_members
         SET invite_code = ?, invite_code_claimed = 0, invite_code_claimed_by = '', invite_code_claimed_at = ''
         WHERE id = ? AND seller_id = ?`
      )
      .bind(nextCode, memberId, sellerId)
      .run();
    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      'Nouveau code secret généré',
      `Nouveau code unique généré pour ${member.name}`,
      actorUserId,
      'settings',
      'security'
    );
    return jsonResponse({ success: true, invite_code: nextCode }, 200, origin);
  }

  // Bloquer / Débloquer un collaborateur
  if (path === '/api/seller/settings/team/toggle-block' && method === 'POST') {
    const memberId = String(body.id || '').trim();
    const reason = String(body.reason || '').trim();
    const member = await safeFirst(db, 'SELECT * FROM seller_team_members WHERE id = ? AND seller_id = ?', [memberId, sellerId]);
    if (!member) return errorResponse('Collaborateur introuvable.', 404, origin);

    const nextStatus = member.status === 'blocked' ? 'active' : 'blocked';
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `UPDATE seller_team_members
         SET status = ?,
             blocked_at = ?,
             blocked_reason = ?,
             active_session_token = CASE WHEN ? = 'blocked' THEN '' ELSE active_session_token END
         WHERE id = ? AND seller_id = ?`
      )
      .bind(nextStatus, nextStatus === 'blocked' ? nowIso : '', nextStatus === 'blocked' ? reason : '', nextStatus, memberId, sellerId)
      .run();

    if (nextStatus === 'blocked') {
      await safeExec(
        db,
        `UPDATE seller_team_sessions SET is_active = 0, logout_at = ? WHERE member_id = ? AND is_active = 1`,
        [nowIso, memberId]
      );
    }

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      nextStatus === 'blocked' ? 'Collaborateur bloqué' : 'Collaborateur débloqué',
      `${member.name}${reason ? ` — Motif : ${reason}` : ''}`,
      actorUserId,
      'settings',
      'security'
    );
    return jsonResponse({ success: true, status: nextStatus }, 200, origin);
  }

  // Supprimer définitivement un collaborateur
  if (path === '/api/seller/settings/team/delete' && method === 'POST') {
    const memberId = String(body.id || '').trim();
    const member = await safeFirst(db, 'SELECT name FROM seller_team_members WHERE id = ? AND seller_id = ?', [memberId, sellerId]);
    await safeExec(db, 'DELETE FROM seller_team_members WHERE id = ? AND seller_id = ?', [memberId, sellerId]);
    await safeExec(db, 'UPDATE seller_team_sessions SET is_active = 0, logout_at = CURRENT_TIMESTAMP WHERE member_id = ? AND seller_id = ?', [memberId, sellerId]);
    if (member) {
      await logSellerAction(db, sellerId, actorLabel, 'Collaborateur supprimé', member.name, actorUserId, 'settings', 'security');
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  // Journal détaillé d'un collaborateur (en ligne, heures connexion/déconnexion, jours/mois, activités & menus visités)
  if (path === '/api/seller/settings/team/activity' && method === 'GET') {
    const memberId = String(url.searchParams.get('memberId') || '').trim();
    if (!memberId) return errorResponse('memberId requis.', 400, origin);

    const member = await safeFirst(
      db,
      `SELECT tm.*,
              COALESCE(NULLIF(u.name, ''), tm.name) AS live_name,
              COALESCE(NULLIF(u.phone, ''), tm.phone) AS live_phone,
              COALESCE(NULLIF(u.email, ''), tm.email) AS live_email,
              COALESCE(u.avatar_url, '') AS live_avatar_url
       FROM seller_team_members tm
       LEFT JOIN users u ON u.id = tm.employee_user_id
       WHERE tm.id = ? AND tm.seller_id = ?`,
      [memberId, sellerId]
    );
    if (!member) return errorResponse('Collaborateur introuvable.', 404, origin);

    const [sessions, activities] = await Promise.all([
      safeAll(
        db,
        `SELECT * FROM seller_team_sessions WHERE member_id = ? AND seller_id = ? ORDER BY login_at DESC LIMIT 200`,
        [memberId, sellerId]
      ),
      safeAll(
        db,
        `SELECT * FROM seller_activity_logs
         WHERE seller_id = ? AND (actor_user_id = ? OR LOWER(actor_name) LIKE ?)
         ORDER BY created_at DESC LIMIT 200`,
        [sellerId, member.employee_user_id || '__none__', `%${String(member.live_name || member.name || '').toLowerCase()}%`]
      ),
    ]);

    const daysActive = Array.from(new Set(sessions.map((s: any) => s.day_key || String(s.login_at || '').slice(0, 10)).filter(Boolean)));
    const monthsActive = Array.from(new Set(sessions.map((s: any) => s.month_key || String(s.login_at || '').slice(0, 7)).filter(Boolean)));
    const menusVisited = Array.from(new Set(activities.map((a: any) => a.menu_id).filter(Boolean)));

    return jsonResponse(
      {
        success: true,
        member: {
          id: member.id,
          name: member.live_name || member.name,
          phone: member.live_phone || member.phone || '',
          email: member.live_email || member.email || '',
          avatar_url: member.live_avatar_url || '',
          role: member.role,
          status: member.status,
          permissions: parseJsonSafe<string[]>(member.permissions_json, []),
          is_online: isOnlineRecent(member.last_seen_at, member.last_logout_at),
          last_login_at: member.last_login_at || '',
          last_seen_at: member.last_seen_at || '',
          last_logout_at: member.last_logout_at || '',
          joined_at: member.joined_at || '',
        },
        summary: {
          totalSessions: sessions.length,
          daysActive,
          monthsActive,
          menusVisited,
        },
        sessions,
        activities,
      },
      200,
      origin
    );
  }

  // Demande officielle de vérification boutique (transmise au menu Admin « Gestion des Boutiques »)
  if (path === '/api/seller/settings/verification-request' && method === 'POST') {
    const shop = await safeFirst(db, 'SELECT * FROM shop_profiles WHERE user_id = ?', [sellerId]);
    if (!shop) return errorResponse('Créez d’abord votre boutique avant de demander la vérification.', 400, origin);
    if (Number(shop.is_verified || 0) === 1 && shop.verification_status === 'verified') {
      return errorResponse('Votre boutique est déjà vérifiée !', 400, origin);
    }

    const requestNote = cleanPlainText(body.note, 600);
    const reqId = `vreq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `UPDATE shop_profiles
         SET verification_status = 'pending',
             verification_requested_at = ?,
             verification_request_note = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ?`
      )
      .bind(nowIso, requestNote, sellerId)
      .run();

    await db
      .prepare(
        `INSERT INTO shop_verification_requests (id, seller_id, shop_name, request_note, status, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?)`
      )
      .bind(reqId, sellerId, shop.shop_name || 'Ma Boutique', requestNote, nowIso)
      .run();

    await logSellerAction(
      db,
      sellerId,
      actorLabel,
      'Demande de vérification boutique envoyée',
      requestNote || 'En attente de validation par l’administrateur StudyCloud',
      actorUserId,
      'settings',
      'security'
    );

    return jsonResponse({ success: true, id: reqId, status: 'pending' }, 201, origin);
  }

  if (path === '/api/seller/admin-messages/read' && method === 'POST') {
    const msgId = String(body.id || '').trim();
    if (msgId) {
      await safeExec(db, 'UPDATE seller_admin_messages SET is_read = 1 WHERE id = ? AND seller_id = ?', [msgId, sellerId]);
    } else {
      await safeExec(db, 'UPDATE seller_admin_messages SET is_read = 1 WHERE seller_id = ?', [sellerId]);
    }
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

  // ==========================================================================
  // 14. ASSISTANT IA VENDEUR (CONVERSATIONS, MESSAGES & DOSSIER FICHIERS D1)
  // ==========================================================================
  if (path === '/api/seller/ai/conversations' && method === 'GET') {
    const rows = await safeAll(
      db,
      `SELECT id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at
       FROM seller_ai_conversations
       WHERE seller_id = ?
       ORDER BY is_pinned DESC, updated_at DESC
       LIMIT 100`,
      [sellerId]
    );
    return jsonResponse(
      {
        success: true,
        conversations: rows.map((r: any) => ({
          id: String(r.id),
          title: String(r.title || 'Nouvelle discussion'),
          language: String(r.language || 'fr'),
          isPinned: Number(r.is_pinned || 0) === 1,
          lastMessagePreview: String(r.last_message_preview || ''),
          messageCount: Number(r.message_count || 0),
          createdAt: Number(r.created_at || Date.now()),
          updatedAt: Number(r.updated_at || Date.now()),
        })),
      },
      200,
      origin
    );
  }

  if (path === '/api/seller/ai/conversations' && method === 'POST') {
    const convId = cleanPlainText(body.id, 90) || `sai_conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const title = cleanPlainText(body.title, 160) || 'Nouvelle discussion';
    const lang = cleanPlainText(body.language, 16) || 'fr';
    const isPinned = body.isPinned === true || body.is_pinned === 1 ? 1 : 0;
    const now = Date.now();
    const existing = await safeFirst(
      db,
      'SELECT id, title, language, is_pinned, last_message_preview, message_count FROM seller_ai_conversations WHERE id = ? AND seller_id = ?',
      [convId, sellerId]
    );
    if (existing) {
      const nextTitle = body.title !== undefined ? title : String(existing.title || 'Nouvelle discussion');
      const nextLang = body.language !== undefined ? lang : String(existing.language || 'fr');
      const nextPinned = body.isPinned !== undefined || body.is_pinned !== undefined ? isPinned : Number(existing.is_pinned || 0);
      await db
        .prepare(
          `UPDATE seller_ai_conversations
           SET title = ?, language = ?, is_pinned = ?, updated_at = ?
           WHERE id = ? AND seller_id = ?`
        )
        .bind(nextTitle, nextLang, nextPinned, now, convId, sellerId)
        .run();
      return jsonResponse(
        {
          success: true,
          conversation: {
            id: convId,
            title: nextTitle,
            language: nextLang,
            isPinned: nextPinned === 1,
            lastMessagePreview: String(existing.last_message_preview || ''),
            messageCount: Number(existing.message_count || 0),
            updatedAt: now,
          },
        },
        200,
        origin
      );
    }
    await db
      .prepare(
        `INSERT INTO seller_ai_conversations (id, seller_id, actor_user_id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?)`
      )
      .bind(convId, sellerId, actorUserId, title, lang, isPinned, now, now)
      .run();
    return jsonResponse(
      {
        success: true,
        conversation: {
          id: convId,
          title,
          language: lang,
          isPinned: isPinned === 1,
          lastMessagePreview: '',
          messageCount: 0,
          createdAt: now,
          updatedAt: now,
        },
      },
      201,
      origin
    );
  }

  const aiConvMatch = path.match(/^\/api\/seller\/ai\/conversations\/([^/]+)$/);
  if (aiConvMatch) {
    const convId = decodeURIComponent(aiConvMatch[1]);
    if (method === 'GET') {
      const conv = await safeFirst(
        db,
        'SELECT * FROM seller_ai_conversations WHERE id = ? AND seller_id = ?',
        [convId, sellerId]
      );
      if (!conv) return errorResponse('Discussion introuvable.', 404, origin);
      const msgs = await safeAll(
        db,
        'SELECT * FROM seller_ai_messages WHERE conversation_id = ? AND seller_id = ? ORDER BY created_at ASC LIMIT 300',
        [convId, sellerId]
      );
      const files = await safeAll(
        db,
        'SELECT * FROM seller_ai_files WHERE conversation_id = ? AND seller_id = ? ORDER BY created_at ASC LIMIT 40',
        [convId, sellerId]
      );
      return jsonResponse(
        {
          success: true,
          conversation: {
            id: String(conv.id),
            title: String(conv.title || 'Nouvelle discussion'),
            language: String(conv.language || 'fr'),
            isPinned: Number(conv.is_pinned || 0) === 1,
            lastMessagePreview: String(conv.last_message_preview || ''),
            messageCount: Number(conv.message_count || 0),
            createdAt: Number(conv.created_at || Date.now()),
            updatedAt: Number(conv.updated_at || Date.now()),
          },
          messages: msgs.map((m: any) => ({
            id: String(m.id),
            sender: m.sender === 'user' ? 'user' : 'ai',
            content: String(m.content || ''),
            attachments: parseJsonSafe<any[]>(m.attachments_json, []),
            tokens: Number(m.tokens || 0),
            credits_deducted: Number(m.credits_deducted || 0),
            modelUsed: String(m.model_used || ''),
            reaction: m.reaction === 'like' || m.reaction === 'dislike' ? m.reaction : null,
            createdAt: Number(m.created_at || Date.now()),
          })),
          files: files.map((f: any) => ({
            id: String(f.id),
            conversationId: String(f.conversation_id),
            fileName: String(f.file_name || 'Fichier'),
            fileType: String(f.file_type || 'document'),
            mimeType: String(f.mime_type || ''),
            sizeBytes: Number(f.size_bytes || 0),
            r2Key: String(f.r2_key || ''),
            url: String(f.file_url || ''),
            previewDataUrl: String(f.preview_data_url || ''),
            extractedText: String(f.extracted_text || ''),
            createdAt: Number(f.created_at || Date.now()),
          })),
        },
        200,
        origin
      );
    }
    if (method === 'DELETE') {
      await safeExec(db, 'DELETE FROM seller_ai_messages WHERE conversation_id = ? AND seller_id = ?', [convId, sellerId]);
      await safeExec(db, 'DELETE FROM seller_ai_files WHERE conversation_id = ? AND seller_id = ?', [convId, sellerId]);
      await safeExec(db, 'DELETE FROM seller_ai_conversations WHERE id = ? AND seller_id = ?', [convId, sellerId]);
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  const aiMsgSaveMatch = path.match(/^\/api\/seller\/ai\/conversations\/([^/]+)\/messages$/);
  if (aiMsgSaveMatch && method === 'POST') {
    const convId = decodeURIComponent(aiMsgSaveMatch[1]);
    const now = Date.now();
    const convTitle = cleanPlainText(body.conversationTitle, 160) || 'Nouvelle discussion';
    const lang = cleanPlainText(body.language, 16) || 'fr';
    await safeExec(
      db,
      `INSERT OR IGNORE INTO seller_ai_conversations (id, seller_id, actor_user_id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, '', 0, ?, ?)`,
      [convId, sellerId, actorUserId, convTitle, lang, now, now]
    );
    const incomingMsgs = Array.isArray(body.messages) ? body.messages : [];
    let lastPreview = '';
    for (const m of incomingMsgs.slice(0, 10)) {
      const mId = cleanPlainText(m.id, 90) || `saim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const sender = m.sender === 'user' ? 'user' : 'ai';
      const content = String(m.content || '').slice(0, 60000);
      if (!content && (!Array.isArray(m.attachments) || m.attachments.length === 0)) continue;
      const attJson = JSON.stringify(Array.isArray(m.attachments) ? m.attachments.slice(0, 6) : []);
      const tokens = Math.max(0, Math.round(Number(m.tokens || 0)));
      const creditsDed = Math.max(0, Number(m.credits_deducted || 0));
      const modelUsed = cleanPlainText(m.modelUsed || m.model_used || '', 120);
      const createdAt = Number(m.createdAt || now);
      await db
        .prepare(
          `INSERT INTO seller_ai_messages (id, conversation_id, seller_id, sender, content, attachments_json, tokens, credits_deducted, model_used, reaction, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
           ON CONFLICT(id) DO UPDATE SET
             content = excluded.content,
             tokens = excluded.tokens,
             credits_deducted = excluded.credits_deducted,
             model_used = excluded.model_used`
        )
        .bind(mId, convId, sellerId, sender, content, attJson, tokens, creditsDed, modelUsed, createdAt)
        .run();
      lastPreview = content.replace(/\s+/g, ' ').trim().slice(0, 140);
    }
    const cntRow = await safeFirst(
      db,
      'SELECT COUNT(*) AS cnt FROM seller_ai_messages WHERE conversation_id = ? AND seller_id = ?',
      [convId, sellerId]
    );
    const totalMsgs = Number(cntRow?.cnt || 0);
    await db
      .prepare(
        `UPDATE seller_ai_conversations
         SET title = CASE WHEN title = 'Nouvelle discussion' AND ? != '' THEN ? ELSE title END,
             language = ?,
             last_message_preview = CASE WHEN ? != '' THEN ? ELSE last_message_preview END,
             message_count = ?,
             updated_at = ?
         WHERE id = ? AND seller_id = ?`
      )
      .bind(convTitle, convTitle, lang, lastPreview, lastPreview, totalMsgs, now, convId, sellerId)
      .run();
    return jsonResponse({ success: true, messageCount: totalMsgs }, 200, origin);
  }

  const aiReactMatch = path.match(/^\/api\/seller\/ai\/messages\/([^/]+)\/reaction$/);
  if (aiReactMatch && method === 'POST') {
    const msgId = decodeURIComponent(aiReactMatch[1]);
    const reaction = body.reaction === 'like' || body.reaction === 'dislike' ? body.reaction : '';
    await safeExec(
      db,
      'UPDATE seller_ai_messages SET reaction = ? WHERE id = ? AND seller_id = ?',
      [reaction, msgId, sellerId]
    );
    return jsonResponse({ success: true }, 200, origin);
  }

  const aiFileSaveMatch = path.match(/^\/api\/seller\/ai\/conversations\/([^/]+)\/files$/);
  if (aiFileSaveMatch && method === 'POST') {
    const convId = decodeURIComponent(aiFileSaveMatch[1]);
    const now = Date.now();
    const convTitle = cleanPlainText(body.conversationTitle, 160) || 'Nouvelle discussion';
    const lang = cleanPlainText(body.language, 16) || 'fr';
    await safeExec(
      db,
      `INSERT OR IGNORE INTO seller_ai_conversations (id, seller_id, actor_user_id, title, language, is_pinned, last_message_preview, message_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, '', 0, ?, ?)`,
      [convId, sellerId, actorUserId, convTitle, lang, now, now]
    );
    const fId = cleanPlainText(body.id, 90) || `saif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const fileName = cleanPlainText(body.fileName, 180) || 'Fichier';
    const fileType = cleanPlainText(body.fileType, 32) || 'document';
    const mimeType = cleanPlainText(body.mimeType, 100);
    const sizeBytes = Math.max(0, Math.round(Number(body.sizeBytes || 0)));
    const r2Key = cleanPlainText(body.r2Key, 300);
    const fileUrl = sanitizeSafeMediaUrl(body.url);
    const previewDataUrl =
      typeof body.previewDataUrl === 'string' && body.previewDataUrl.startsWith('data:image/')
        ? body.previewDataUrl.slice(0, 60000)
        : '';
    const extractedText = String(body.extractedText || '').slice(0, 80000);
    await db
      .prepare(
        `INSERT INTO seller_ai_files (id, conversation_id, seller_id, file_name, file_type, mime_type, size_bytes, r2_key, file_url, preview_data_url, extracted_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           extracted_text = CASE WHEN excluded.extracted_text != '' THEN excluded.extracted_text ELSE seller_ai_files.extracted_text END,
           file_url = CASE WHEN excluded.file_url != '' THEN excluded.file_url ELSE seller_ai_files.file_url END`
      )
      .bind(fId, convId, sellerId, fileName, fileType, mimeType, sizeBytes, r2Key, fileUrl, previewDataUrl, extractedText, now)
      .run();
    return jsonResponse(
      {
        success: true,
        file: {
          id: fId,
          conversationId: convId,
          fileName,
          fileType,
          mimeType,
          sizeBytes,
          r2Key,
          url: fileUrl,
          previewDataUrl,
          extractedText,
          createdAt: now,
        },
      },
      201,
      origin
    );
  }

  const aiFileDelMatch = path.match(/^\/api\/seller\/ai\/files\/([^/]+)$/);
  if (aiFileDelMatch && method === 'DELETE') {
    const fId = decodeURIComponent(aiFileDelMatch[1]);
    const existingAiFile = await safeFirst(
      db,
      'SELECT r2_key FROM seller_ai_files WHERE id = ? AND seller_id = ? LIMIT 1',
      [fId, sellerId]
    );
    await safeExec(db, 'DELETE FROM seller_ai_files WHERE id = ? AND seller_id = ?', [fId, sellerId]);
    if (existingAiFile?.r2_key && ctx.bucket && typeof ctx.bucket.delete === 'function') {
      await ctx.bucket.delete(String(existingAiFile.r2_key)).catch(() => {});
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  return errorResponse('Route Seller Center introuvable.', 404, origin);
  };

  const sellerResponse = await executeSellerRoute();

  // Recalcul temps réel de user_storage_usage après toute écriture/suppression réussie du Seller Center
  if (
    method !== 'GET' &&
    method !== 'HEAD' &&
    sellerResponse &&
    sellerResponse.status >= 200 &&
    sellerResponse.status < 300 &&
    path !== '/api/seller/collab/heartbeat' &&
    path !== '/api/seller/collab/check-menu' &&
    path !== '/api/seller/settings/team/lookup-user' &&
    ctx.recalculateUserStorage
  ) {
    const recalcPromise = ctx.recalculateUserStorage(sellerId).catch(() => {});
    if (ctx.waitUntil) {
      ctx.waitUntil(recalcPromise);
    }
  }

  return sellerResponse;
}
