/**
 * Catalogue & moteurs tarifaires repris intégralement de DKD-MARKET
 * (add-product.tsx + ProductDetailPage + BuyForMeSheet)
 * Partagé entre le menu de publication vendeur, la fiche produit et le module de commande StudyMarket.
 */

export type SaleMode = 'normal_with_wholesale' | 'normal_only' | 'wholesale_only';

export interface DkdUnitItem {
  id: string;
  name: string;
  abbr: string;
  examples?: string;
  custom?: boolean;
}

export interface DkdColorEntry {
  value: string;
  linkedSize: string;
}

export interface DkdSizeEntry {
  value: string;
  linkedColor: string;
}

/** Format stocké en D1 dans unit_pricing_json */
export interface DkdUnitPricingTier {
  qty: number;
  price: number;
  color?: string;
  size?: string;
  colors?: DkdColorEntry[];
  sizes?: DkdSizeEntry[];
}

export interface DkdUnitPricingParam {
  unit: string;
  unit_abbr?: string;
  tiers: DkdUnitPricingTier[];
}

/** Format stocké en D1 dans wholesale_params_json */
export interface DkdWholesaleTier {
  from: number;
  to: number | null;
  price: number;
}

export interface DkdWholesaleParam {
  unit: string;
  unit_abbr?: string;
  min_order: number;
  color?: string;
  size?: string;
  colors?: DkdColorEntry[];
  sizes?: DkdSizeEntry[];
  tiers: DkdWholesaleTier[];
}

export const DKD_SALE_MODE_OPTIONS: Array<{
  key: SaleMode;
  label: string;
  sub: string;
  badge: string;
}> = [
  {
    key: 'normal_with_wholesale',
    label: 'Vente au détail + Vente en gros',
    sub: "Vendez à l'unité ET en grande quantité aux revendeurs",
    badge: 'Détail & Gros',
  },
  {
    key: 'normal_only',
    label: 'Vente au détail — Prix unique',
    sub: 'Un prix public fixe pour tous, sans option gros',
    badge: 'Détail',
  },
  {
    key: 'wholesale_only',
    label: 'Vente en gros uniquement',
    sub: 'Exclusivement aux professionnels, par paliers de quantité',
    badge: 'En gros',
  },
];

export const DKD_CURRENCIES: Array<{ code: string; symbol: string; label: string }> = [
  { code: 'FCFA', symbol: 'FCFA', label: 'Franc CFA (FCFA)' },
  { code: 'XOF', symbol: 'FCFA', label: 'Franc CFA (XOF)' },
  { code: 'EUR', symbol: '€', label: 'Euro (EUR)' },
  { code: 'USD', symbol: '$', label: 'Dollar américain (USD)' },
  { code: 'GHS', symbol: '₵', label: 'Cedi ghanéen (GHS)' },
  { code: 'NGN', symbol: '₦', label: 'Naira nigérian (NGN)' },
  { code: 'MAD', symbol: 'DH', label: 'Dirham marocain (MAD)' },
];

export function getCurrencySymbol(code?: string): string {
  const clean = String(code || 'FCFA').trim().toUpperCase();
  const found = DKD_CURRENCIES.find((c) => c.code === clean);
  return found ? found.symbol : clean || 'FCFA';
}

export const DKD_LABELS: string[] = [
  'Nouveau',
  'Promo',
  'Bio',
  'Top Vente',
  'Exclusif',
  'Importé',
  'Local',
  'Artisanal',
];

export const DKD_UNITS: DkdUnitItem[] = [
  { id: 'piece', name: 'Pièce', abbr: 'pcs', examples: 'vêtements, téléphones, cahiers, chaussures' },
  { id: 'kg', name: 'Kilogramme', abbr: 'kg', examples: 'riz, sucre, fruits, légumes, viande' },
  { id: 'g', name: 'Gramme', abbr: 'g', examples: 'épices, or, médicaments, café' },
  { id: 'litre', name: 'Litre', abbr: 'L', examples: 'huile, lait, jus, eau, carburant' },
  { id: 'ml', name: 'Millilitre', abbr: 'ml', examples: 'parfums, cosmétiques, sirops' },
  { id: 'metre', name: 'Mètre', abbr: 'm', examples: 'tissu, câble électrique, tuyau, fil' },
  { id: 'carton', name: 'Carton', abbr: 'ctn', examples: 'boissons, savons, conserves, biscuits' },
  { id: 'sac', name: 'Sac', abbr: 'sac', examples: 'riz 25kg/50kg, ciment, farine, charbon' },
  { id: 'lot', name: 'Lot', abbr: 'lot', examples: 'ensemble groupé, pack multi-produits' },
  { id: 'boite', name: 'Boîte', abbr: 'bte', examples: 'médicaments, stylos, allumettes, conserves' },
  { id: 'palette', name: 'Palette', abbr: 'pal', examples: 'import/export, fret, commandes industrielles' },
  { id: 'paire', name: 'Paire', abbr: 'paire', examples: 'chaussures, gants, chaussettes, boucles' },
  { id: 'douzaine', name: 'Douzaine', abbr: 'dz', examples: 'œufs, cahiers, stylos, vêtements' },
  { id: 'rouleau', name: 'Rouleau', abbr: 'rlx', examples: 'tissu wax, film plastique, papier, fil' },
  { id: 'tonne', name: 'Tonne', abbr: 't', examples: 'ciment, sable, fer à béton, céréales' },
  { id: 'm2', name: 'Mètre carré', abbr: 'm²', examples: 'carrelage, moquette, bâche, tôle' },
  { id: 'm3', name: 'Mètre cube', abbr: 'm³', examples: 'sable, gravier, bois de construction' },
  { id: 'conteneur20', name: 'Conteneur 20ft', abbr: '20ft', examples: 'import maritime, gros volume' },
  { id: 'conteneur40', name: 'Conteneur 40ft', abbr: '40ft', examples: 'import maritime, très gros volume' },
  { id: 'caisse', name: 'Caisse', abbr: 'cse', examples: 'tomates, mangues, poissons, bouteilles' },
  { id: 'fut', name: 'Fût', abbr: 'fût', examples: 'huile 200L, produits chimiques, lubrifiants' },
  { id: 'bouteille', name: 'Bouteille', abbr: 'btl', examples: 'eau, vin, huile, shampoing, jus' },
  { id: 'sachet', name: 'Sachet', abbr: 'sct', examples: 'épices, lessive, sucre, lait en poudre' },
  { id: 'feuille', name: 'Feuille', abbr: 'fll', examples: 'tôle ondulée, contreplaqué, papier' },
  { id: 'paquet', name: 'Paquet', abbr: 'pqt', examples: 'pâtes, biscuits, mouchoirs, couches' },
  { id: 'set', name: 'Jeu / Set', abbr: 'set', examples: 'couverts, outils, kit cosmétique, vaisselle' },
  { id: 'botte', name: 'Botte', abbr: 'bte', examples: 'légumes frais, persil, menthe, fleurs' },
  { id: 'regime', name: 'Régime', abbr: 'rgm', examples: 'banane plantain, noix de palme, dattes' },
  { id: 'tige', name: 'Tige / Barre', abbr: 'tge', examples: 'fer à béton, tuyau PVC, profilé alu' },
  { id: 'bande', name: 'Bande', abbr: 'bde', examples: 'pagne, dentelle, élastique, ruban' },
  { id: 'licence', name: 'Licence', abbr: 'lic', examples: 'logiciel, formation, abonnement digital' },
  { id: 'utilisateur', name: 'Utilisateur', abbr: 'user', examples: 'compte SaaS, accès plateforme' },
  { id: 'heure', name: 'Heure', abbr: 'h', examples: 'coaching, cours particulier, prestation' },
  { id: 'jour', name: 'Jour', abbr: 'j', examples: 'location matériel, prestation journalière' },
];

export const DKD_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Noir', hex: '#111111' },
  { name: 'Blanc', hex: '#FFFFFF' },
  { name: 'Gris clair', hex: '#D1D5DB' },
  { name: 'Gris', hex: '#6B7280' },
  { name: 'Gris anthracite', hex: '#374151' },
  { name: 'Argent', hex: '#C0C0C0' },
  { name: 'Rouge', hex: '#EF4444' },
  { name: 'Rouge foncé', hex: '#991B1B' },
  { name: 'Bordeaux', hex: '#7F1D1D' },
  { name: 'Corail', hex: '#FF7F50' },
  { name: 'Saumon', hex: '#FA8072' },
  { name: 'Rose', hex: '#EC4899' },
  { name: 'Rose pâle', hex: '#FBCFE8' },
  { name: 'Fuchsia', hex: '#D946EF' },
  { name: 'Magenta', hex: '#C026D3' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Orange foncé', hex: '#EA580C' },
  { name: 'Abricot', hex: '#FB923C' },
  { name: 'Pêche', hex: '#FDBA74' },
  { name: 'Jaune', hex: '#EAB308' },
  { name: 'Jaune citron', hex: '#FACC15' },
  { name: 'Jaune moutarde', hex: '#CA8A04' },
  { name: 'Or', hex: '#D97706' },
  { name: 'Crème', hex: '#FEF3C7' },
  { name: 'Ivoire', hex: '#FFFBEB' },
  { name: 'Beige', hex: '#D6B898' },
  { name: 'Sable', hex: '#C2A882' },
  { name: 'Kaki', hex: '#6B7B3E' },
  { name: 'Olive', hex: '#556B2F' },
  { name: 'Vert', hex: '#22C55E' },
  { name: 'Vert clair', hex: '#86EFAC' },
  { name: 'Vert menthe', hex: '#34D399' },
  { name: 'Vert émeraude', hex: '#10B981' },
  { name: 'Vert foncé', hex: '#15803D' },
  { name: 'Vert sapin', hex: '#14532D' },
  { name: 'Turquoise', hex: '#06B6D4' },
  { name: 'Cyan', hex: '#22D3EE' },
  { name: 'Bleu ciel', hex: '#38BDF8' },
  { name: 'Bleu', hex: '#3B82F6' },
  { name: 'Bleu roi', hex: '#2563EB' },
  { name: 'Bleu marine', hex: '#1E3A8A' },
  { name: 'Bleu nuit', hex: '#172554' },
  { name: 'Indigo', hex: '#6366F1' },
  { name: 'Lavande', hex: '#C4B5FD' },
  { name: 'Violet', hex: '#8B5CF6' },
  { name: 'Pourpre', hex: '#7E22CE' },
  { name: 'Prune', hex: '#581C87' },
  { name: 'Marron', hex: '#78350F' },
  { name: 'Chocolat', hex: '#451A03' },
  { name: 'Camel', hex: '#B4783C' },
  { name: 'Multicolore', hex: '#FF6B00' },
];

export const DKD_CLOTHING_SIZES: string[] = [
  'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', 'Unique', 'Enfant', 'Bébé',
];

export const DKD_SHOE_SIZES: string[] = [
  '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '47', '48',
];

export const DKD_OTHER_SIZES: string[] = [
  'Petit (P)', 'Moyen (M)', 'Grand (G)', 'Très grand (TG)', 'Standard', 'Sur mesure',
];

export function findColorHex(colorName?: string): string {
  const target = String(colorName || '').trim().toLowerCase();
  if (!target) return '#FF6B00';
  const exact = DKD_COLORS.find((c) => c.name.toLowerCase() === target);
  if (exact) return exact.hex;
  const partial = DKD_COLORS.find((c) => target.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(target));
  return partial ? partial.hex : '#64748B';
}

export function findUnitByName(name?: string): DkdUnitItem {
  const clean = String(name || '').trim();
  if (!clean) return DKD_UNITS[0];
  const found = DKD_UNITS.find(
    (u) => u.name.toLowerCase() === clean.toLowerCase() || u.abbr.toLowerCase() === clean.toLowerCase()
  );
  if (found) return found;
  return {
    id: `custom_${clean.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
    name: clean,
    abbr: clean.slice(0, 6),
    custom: true,
  };
}

export function parseNumericPriceValue(val?: string | number): number {
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, val) : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/\s+/g, '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export interface ResolvedDisplayTier {
  from: number;
  to: number | null;
  price: number;
  label: string;
  discountPct: number;
  variantHint?: string;
}

export interface ProductCardDkdSummary {
  saleMode: SaleMode;
  unitName: string;
  unitAbbr: string;
  displayPriceNum: number;
  wholesaleMinPrice: number;
  wholesaleMinOrder: number;
  wholesaleUnitAbbr: string;
  colors: Array<{ name: string; hex: string }>;
  sizes: string[];
  sizesCount: number;
  units: string[];
  unitsCount: number;
  tiersCount: number;
  hasTiers: boolean;
}

/**
 * Résumé complet pour les cartes produits (StudyMarket, Boutique, Similaires, Mes Produits)
 * garantissant qu'aucun champ DKD-MARKET (mode, unité, gros, couleurs, tailles, paliers) n'est ignoré.
 */
export function getProductCardDkdSummary(product: PricingCapableProduct): ProductCardDkdSummary {
  const saleModeRaw = String(product.sale_mode || 'normal_only');
  const saleMode: SaleMode =
    saleModeRaw === 'wholesale_only' || saleModeRaw === 'normal_with_wholesale'
      ? saleModeRaw
      : 'normal_only';

  const catalogPrice = Math.round(parseNumericPriceValue(product.price));
  const wParams = Array.isArray(product.wholesale_params) ? product.wholesale_params : [];
  const uParams = Array.isArray(product.unit_pricing) ? product.unit_pricing : [];

  const primaryBlock = saleMode === 'wholesale_only' ? wParams[0] : uParams[0] || wParams[0];
  const uInfo = findUnitByName(primaryBlock?.unit || product.unit || 'Pièce');
  const unitName = primaryBlock?.unit || uInfo.name;
  const unitAbbr = primaryBlock?.unit_abbr || uInfo.abbr;

  // Prix wholesale minimum & quantité min
  let wholesaleMinPrice = 0;
  let wholesaleMinOrder = Math.max(1, Math.round(Number(product.min_order_qty || 1)));
  let wholesaleUnitAbbr = unitAbbr;
  if (wParams.length > 0) {
    const firstW = wParams[0];
    const wuInfo = findUnitByName(firstW.unit || product.unit || 'Pièce');
    wholesaleUnitAbbr = firstW.unit_abbr || wuInfo.abbr;
    wholesaleMinOrder = Math.max(1, Math.round(Number(firstW.min_order || firstW.tiers?.[0]?.from || product.min_order_qty || 1)));
    const allWTierPrices = wParams
      .flatMap((w) => (Array.isArray(w.tiers) ? w.tiers : []))
      .map((t) => Math.round(Number(t?.price || 0)))
      .filter((n) => n > 0);
    if (allWTierPrices.length > 0) wholesaleMinPrice = Math.min(...allWTierPrices);
  } else if (Number(product.wholesale_price || 0) > 0) {
    wholesaleMinPrice = Math.round(Number(product.wholesale_price));
  }

  // Prix principal affiché sur la carte
  let displayPriceNum = catalogPrice;
  if (saleMode === 'wholesale_only' && wParams[0]?.tiers?.[0]?.price) {
    displayPriceNum = Math.round(Number(wParams[0].tiers[0].price));
  } else if (displayPriceNum <= 0 && uParams[0]?.tiers?.[0]?.price) {
    displayPriceNum = Math.round(Number(uParams[0].tiers[0].price));
  }

  // Collecter TOUTES les couleurs & tailles de tous les blocs (détail + gros + legacy)
  const colorSet = new Map<string, string>();
  const sizeSet = new Set<string>();
  const pushFromBlock = (colors?: DkdColorEntry[], sizes?: DkdSizeEntry[], cStr?: string, sStr?: string) => {
    const res = collectColorsAndSizes(colors, sizes, cStr, sStr);
    res.colors.forEach((c) => {
      if (!colorSet.has(c.name)) colorSet.set(c.name, c.hex);
    });
    res.sizes.forEach((s) => sizeSet.add(s));
  };
  uParams.forEach((up) => {
    (up.tiers || []).forEach((t) => pushFromBlock(t.colors, t.sizes, t.color, t.size));
  });
  wParams.forEach((wp) => {
    pushFromBlock(wp.colors, wp.sizes, wp.color, wp.size);
  });
  if (colorSet.size === 0 && sizeSet.size === 0 && Array.isArray(product.variants)) {
    const res = collectColorsAndSizes(undefined, undefined, undefined, undefined, product.variants);
    res.colors.forEach((c) => {
      if (!colorSet.has(c.name)) colorSet.set(c.name, c.hex);
    });
    res.sizes.forEach((s) => sizeSet.add(s));
  }

  const unitNamesSet = new Set<string>();
  if (Array.isArray(product.units)) {
    product.units.forEach((u) => {
      const clean = String(u || '').trim();
      if (clean) unitNamesSet.add(clean);
    });
  }
  wParams.forEach((w) => {
    const clean = String(w?.unit || '').trim();
    if (clean) unitNamesSet.add(clean);
  });
  uParams.forEach((u) => {
    const clean = String(u?.unit || '').trim();
    if (clean) unitNamesSet.add(clean);
  });
  const unitsList = Array.from(unitNamesSet);
  const unitsCount = Math.max(unitsList.length, uParams.length, wParams.length, 1);

  const wTiersTotal = wParams.reduce((acc, w) => acc + (Array.isArray(w?.tiers) ? w.tiers.length : 0), 0);
  const uTiersTotal = uParams.reduce((acc, u) => acc + (Array.isArray(u?.tiers) ? u.tiers.length : 0), 0);
  const legacyTiersTotal = Array.isArray(product.tiered_pricing) ? product.tiered_pricing.length : 0;
  const tiersCount = Math.max(wTiersTotal, uTiersTotal, legacyTiersTotal);
  const hasTiers =
    wTiersTotal > 0 ||
    uParams.some((u) => (u.tiers?.length || 0) > 1) ||
    legacyTiersTotal > 0;

  return {
    saleMode,
    unitName,
    unitAbbr,
    displayPriceNum,
    wholesaleMinPrice,
    wholesaleMinOrder,
    wholesaleUnitAbbr,
    colors: Array.from(colorSet.entries()).map(([name, hex]) => ({ name, hex })),
    sizes: Array.from(sizeSet),
    sizesCount: sizeSet.size,
    units: unitsList,
    unitsCount,
    tiersCount,
    hasTiers,
  };
}

export interface ResolvedModePricing {
  mode: 'retail' | 'wholesale';
  unitName: string;
  unitAbbr: string;
  minOrder: number;
  unitPrice: number;
  referenceBasePrice: number;
  activeTierIndex: number;
  tiers: ResolvedDisplayTier[];
  colors: Array<{ name: string; hex: string; linkedSizes: string[] }>;
  sizes: string[];
}

export interface PricingCapableProduct {
  price?: string;
  currency?: string;
  sale_mode?: SaleMode | string;
  unit?: string;
  units?: string[];
  unit_pricing?: DkdUnitPricingParam[];
  wholesale_params?: DkdWholesaleParam[];
  wholesale_price?: number;
  min_order_qty?: number;
  tiered_pricing?: Array<{ min_qty: number; unit_price: number }>;
  variants?: Array<{ id?: string; label?: string; color?: string; size?: string; price?: number; stock?: number }>;
  compare_at_price?: number;
  promo_price?: number;
}

export function getAvailableOrderModes(product: PricingCapableProduct): Array<'retail' | 'wholesale'> {
  const saleMode = String(product.sale_mode || 'normal_only');
  const hasWholesaleParams = Array.isArray(product.wholesale_params) && product.wholesale_params.length > 0;
  const hasLegacyWholesale =
    Number(product.wholesale_price || 0) > 0 ||
    (Array.isArray(product.tiered_pricing) && product.tiered_pricing.length > 0 && saleMode === 'normal_with_wholesale');

  if (saleMode === 'wholesale_only') return ['wholesale'];
  if (saleMode === 'normal_with_wholesale' || hasWholesaleParams || hasLegacyWholesale) {
    return ['retail', 'wholesale'];
  }
  return ['retail'];
}

function collectColorsAndSizes(
  colorEntries?: DkdColorEntry[],
  sizeEntries?: DkdSizeEntry[],
  fallbackColorStr?: string,
  fallbackSizeStr?: string,
  legacyVariants?: Array<{ color?: string; size?: string }>
): { colors: Array<{ name: string; hex: string; linkedSizes: string[] }>; sizes: string[] } {
  const colorMap = new Map<string, Set<string>>();
  const sizeSet = new Set<string>();

  if (Array.isArray(colorEntries)) {
    for (const c of colorEntries) {
      const name = String(c?.value || '').trim();
      if (!name) continue;
      if (!colorMap.has(name)) colorMap.set(name, new Set());
      const ls = String(c?.linkedSize || '').trim();
      if (ls) {
        colorMap.get(name)!.add(ls);
        sizeSet.add(ls);
      }
    }
  }
  if (Array.isArray(sizeEntries)) {
    for (const s of sizeEntries) {
      const sz = String(s?.value || '').trim();
      if (!sz) continue;
      sizeSet.add(sz);
      const lc = String(s?.linkedColor || '').trim();
      if (lc) {
        if (!colorMap.has(lc)) colorMap.set(lc, new Set());
        colorMap.get(lc)!.add(sz);
      }
    }
  }

  if (colorMap.size === 0 && fallbackColorStr) {
    String(fallbackColorStr)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((raw) => {
        const m = raw.match(/^(.+?)\s*\((.+?)\)$/);
        if (m) {
          const cn = m[1].trim();
          const sz = m[2].trim();
          if (!colorMap.has(cn)) colorMap.set(cn, new Set());
          colorMap.get(cn)!.add(sz);
          sizeSet.add(sz);
        } else if (!colorMap.has(raw)) {
          colorMap.set(raw, new Set());
        }
      });
  }

  if (sizeSet.size === 0 && fallbackSizeStr) {
    String(fallbackSizeStr)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((raw) => {
        const m = raw.match(/^(.+?)\s*\((.+?)\)$/);
        if (m) {
          const sz = m[1].trim();
          const cn = m[2].trim();
          sizeSet.add(sz);
          if (!colorMap.has(cn)) colorMap.set(cn, new Set());
          colorMap.get(cn)!.add(sz);
        } else {
          sizeSet.add(raw);
        }
      });
  }

  if (colorMap.size === 0 && sizeSet.size === 0 && Array.isArray(legacyVariants)) {
    for (const v of legacyVariants) {
      const cn = String(v?.color || '').trim();
      const sz = String(v?.size || '').trim();
      if (cn) {
        if (!colorMap.has(cn)) colorMap.set(cn, new Set());
        if (sz) colorMap.get(cn)!.add(sz);
      }
      if (sz) sizeSet.add(sz);
    }
  }

  const colors = Array.from(colorMap.entries()).map(([name, linked]) => ({
    name,
    hex: findColorHex(name),
    linkedSizes: Array.from(linked),
  }));

  return { colors, sizes: Array.from(sizeSet) };
}

export function resolveModePricing(
  product: PricingCapableProduct,
  orderMode: 'retail' | 'wholesale',
  unitIndex: number,
  qty: number,
  selectedTierHint?: { color?: string; size?: string }
): ResolvedModePricing {
  const catalogPrice = Math.round(parseNumericPriceValue(product.price));
  const safeQty = Math.max(1, Math.round(Number(qty || 1)));

  if (orderMode === 'wholesale') {
    const wParams = Array.isArray(product.wholesale_params) ? product.wholesale_params : [];
    if (wParams.length > 0) {
      const block = wParams[Math.min(Math.max(0, unitIndex), wParams.length - 1)] || wParams[0];
      const uInfo = findUnitByName(block.unit || product.unit || 'Pièce');
      const unitAbbr = block.unit_abbr || uInfo.abbr;
      const minOrder = Math.max(1, Math.round(Number(block.min_order || block.tiers?.[0]?.from || product.min_order_qty || 1)));
      const rawTiers = (Array.isArray(block.tiers) ? block.tiers : [])
        .map((t) => ({
          from: Math.max(1, Math.round(Number(t?.from || minOrder))),
          to: t?.to !== null && t?.to !== undefined && Number(t.to) > 0 ? Math.round(Number(t.to)) : null,
          price: Math.max(0, Math.round(Number(t?.price || 0))),
        }))
        .filter((t) => t.price > 0)
        .sort((a, b) => a.from - b.from);

      const refBase = catalogPrice > 0 && rawTiers[0] && catalogPrice > rawTiers[0].price ? catalogPrice : rawTiers[0]?.price || catalogPrice;

      const displayTiers: ResolvedDisplayTier[] = rawTiers.map((t) => {
        const discountPct = refBase > t.price ? Math.round(((refBase - t.price) / refBase) * 100) : 0;
        const label = t.to ? `${t.from} – ${t.to} ${unitAbbr}` : `${t.from} ${unitAbbr} et +`;
        return { from: t.from, to: t.to, price: t.price, label, discountPct };
      });

      let activeIdx = 0;
      for (let i = 0; i < displayTiers.length; i++) {
        const t = displayTiers[i];
        if (safeQty >= t.from && (t.to === null || safeQty <= t.to)) {
          activeIdx = i;
          break;
        }
        if (safeQty >= t.from) activeIdx = i;
      }

      const unitPrice = displayTiers[activeIdx]?.price || catalogPrice;
      const { colors, sizes } = collectColorsAndSizes(block.colors, block.sizes, block.color, block.size, product.variants);

      return {
        mode: 'wholesale',
        unitName: block.unit || uInfo.name,
        unitAbbr,
        minOrder,
        unitPrice,
        referenceBasePrice: refBase,
        activeTierIndex: activeIdx,
        tiers: displayTiers,
        colors,
        sizes,
      };
    }

    // Legacy wholesale fallback (tiered_pricing + wholesale_price)
    const uInfo = findUnitByName(product.unit || 'Pièce');
    const minOrder = Math.max(1, Math.round(Number(product.min_order_qty || 1)));
    const legacyTiers = (Array.isArray(product.tiered_pricing) ? product.tiered_pricing : [])
      .map((t) => ({ min_qty: Math.round(Number(t?.min_qty || 0)), unit_price: Math.round(Number(t?.unit_price || 0)) }))
      .filter((t) => t.min_qty >= 2 && t.unit_price > 0)
      .sort((a, b) => a.min_qty - b.min_qty);

    const displayTiers: ResolvedDisplayTier[] = [];
    if (legacyTiers.length > 0) {
      for (let i = 0; i < legacyTiers.length; i++) {
        const cur = legacyTiers[i];
        const next = legacyTiers[i + 1];
        const to = next ? next.min_qty - 1 : null;
        const discountPct = catalogPrice > cur.unit_price ? Math.round(((catalogPrice - cur.unit_price) / catalogPrice) * 100) : 0;
        displayTiers.push({
          from: cur.min_qty,
          to,
          price: cur.unit_price,
          label: to ? `${cur.min_qty} – ${to} ${uInfo.abbr}` : `${cur.min_qty} ${uInfo.abbr} et +`,
          discountPct,
        });
      }
    } else if (Number(product.wholesale_price || 0) > 0) {
      const wp = Math.round(Number(product.wholesale_price));
      const discountPct = catalogPrice > wp ? Math.round(((catalogPrice - wp) / catalogPrice) * 100) : 0;
      displayTiers.push({
        from: minOrder,
        to: null,
        price: wp,
        label: `Dès ${minOrder} ${uInfo.abbr}`,
        discountPct,
      });
    }

    let activeIdx = 0;
    for (let i = 0; i < displayTiers.length; i++) {
      if (safeQty >= displayTiers[i].from) activeIdx = i;
    }
    const unitPrice = displayTiers[activeIdx]?.price || catalogPrice;
    const { colors, sizes } = collectColorsAndSizes(undefined, undefined, undefined, undefined, product.variants);

    return {
      mode: 'wholesale',
      unitName: uInfo.name,
      unitAbbr: uInfo.abbr,
      minOrder: displayTiers[0]?.from || minOrder,
      unitPrice,
      referenceBasePrice: catalogPrice || unitPrice,
      activeTierIndex: activeIdx,
      tiers: displayTiers,
      colors,
      sizes,
    };
  }

  // RETAIL MODE
  const nParams = Array.isArray(product.unit_pricing) ? product.unit_pricing : [];
  if (nParams.length > 0) {
    const block = nParams[Math.min(Math.max(0, unitIndex), nParams.length - 1)] || nParams[0];
    const uInfo = findUnitByName(block.unit || product.unit || 'Pièce');
    const unitAbbr = block.unit_abbr || uInfo.abbr;
    const rawTiers = (Array.isArray(block.tiers) ? block.tiers : [])
      .map((t) => ({
        qty: Math.max(1, Math.round(Number(t?.qty || 1))),
        price: Math.max(0, Math.round(Number(t?.price || catalogPrice))),
        color: t?.color,
        size: t?.size,
        colors: t?.colors,
        sizes: t?.sizes,
      }))
      .filter((t) => t.price > 0)
      .sort((a, b) => a.qty - b.qty);

    const refBase = rawTiers[0]?.price || catalogPrice;
    const hasDuplicateQty = rawTiers.some((t, i) => i > 0 && t.qty === rawTiers[i - 1].qty);
    const displayTiers: ResolvedDisplayTier[] = rawTiers.map((t, i) => {
      const next = rawTiers[i + 1];
      const nextDistinct = rawTiers.slice(i + 1).find((nt) => nt.qty > t.qty);
      const to = !hasDuplicateQty && next ? Math.max(t.qty, next.qty - 1) : !hasDuplicateQty && nextDistinct ? Math.max(t.qty, nextDistinct.qty - 1) : null;
      const discountPct = refBase > t.price ? Math.round(((refBase - t.price) / refBase) * 100) : 0;
      const vHint = [
        t.color || (Array.isArray(t.colors) ? t.colors.map((c) => c.value).filter(Boolean).join(', ') : ''),
        t.size || (Array.isArray(t.sizes) ? t.sizes.map((s) => s.value).filter(Boolean).join(', ') : ''),
      ]
        .filter(Boolean)
        .join(' · ');
      const baseLabel =
        rawTiers.length === 1 || hasDuplicateQty
          ? `Par ${t.qty} ${unitAbbr}`
          : to
          ? `${t.qty} – ${to} ${unitAbbr}`
          : `${t.qty} ${unitAbbr} et +`;
      const label = vHint && (hasDuplicateQty || rawTiers.length > 1) ? `${baseLabel} · ${vHint}` : baseLabel;
      return { from: t.qty, to, price: t.price, label, discountPct, ...(vHint ? { variantHint: vHint } : {}) };
    });

    let activeIdx = 0;
    const hintColor = String(selectedTierHint?.color || '').trim().toLowerCase();
    const hintSize = String(selectedTierHint?.size || '').trim().toLowerCase();
    if (hasDuplicateQty && (hintColor || hintSize)) {
      const matchedByVariant = rawTiers.findIndex((rt) => {
        if (safeQty < rt.qty) return false;
        const cMatch =
          !hintColor ||
          String(rt.color || '').toLowerCase().includes(hintColor) ||
          (Array.isArray(rt.colors) && rt.colors.some((c) => String(c.value || '').toLowerCase() === hintColor));
        const sMatch =
          !hintSize ||
          String(rt.size || '').toLowerCase().includes(hintSize) ||
          (Array.isArray(rt.sizes) && rt.sizes.some((s) => String(s.value || '').toLowerCase() === hintSize));
        return cMatch && sMatch;
      });
      if (matchedByVariant >= 0) {
        activeIdx = matchedByVariant;
      } else {
        for (let i = 0; i < displayTiers.length; i++) {
          if (safeQty >= displayTiers[i].from) activeIdx = i;
        }
      }
    } else {
      for (let i = 0; i < displayTiers.length; i++) {
        if (safeQty >= displayTiers[i].from) activeIdx = i;
      }
    }

    // Collecter TOUTES les couleurs & tailles de TOUS les paliers de cette unité pour qu'aucune variante ne soit jamais masquée
    const allColorEntries: DkdColorEntry[] = [];
    const allSizeEntries: DkdSizeEntry[] = [];
    const fallbackColors: string[] = [];
    const fallbackSizes: string[] = [];
    for (const rt of rawTiers) {
      if (rt.colors?.length) allColorEntries.push(...rt.colors);
      else if (rt.color) fallbackColors.push(rt.color);
      if (rt.sizes?.length) allSizeEntries.push(...rt.sizes);
      else if (rt.size) fallbackSizes.push(rt.size);
    }

    const { colors, sizes } = collectColorsAndSizes(
      allColorEntries.length > 0 ? allColorEntries : undefined,
      allSizeEntries.length > 0 ? allSizeEntries : undefined,
      fallbackColors.join(', ') || undefined,
      fallbackSizes.join(', ') || undefined,
      product.variants
    );

    return {
      mode: 'retail',
      unitName: block.unit || uInfo.name,
      unitAbbr,
      minOrder: rawTiers[0]?.qty || 1,
      unitPrice: displayTiers[activeIdx]?.price || catalogPrice,
      referenceBasePrice: refBase,
      activeTierIndex: activeIdx,
      tiers: displayTiers.length > 1 || (rawTiers[0]?.qty || 1) > 1 ? displayTiers : [],
      colors,
      sizes,
    };
  }

  // Legacy retail fallback
  const uInfo = findUnitByName(product.unit || 'Pièce');
  const minOrder = Math.max(1, Math.round(Number(product.min_order_qty || 1)));
  const legacyTiers = (Array.isArray(product.tiered_pricing) ? product.tiered_pricing : [])
    .map((t) => ({ min_qty: Math.round(Number(t?.min_qty || 0)), unit_price: Math.round(Number(t?.unit_price || 0)) }))
    .filter((t) => t.min_qty >= 2 && t.unit_price > 0 && (catalogPrice <= 0 || t.unit_price < catalogPrice))
    .sort((a, b) => a.min_qty - b.min_qty);

  const displayTiers: ResolvedDisplayTier[] = [];
  if (legacyTiers.length > 0) {
    displayTiers.push({
      from: minOrder,
      to: legacyTiers[0].min_qty - 1,
      price: catalogPrice,
      label: `${minOrder} – ${legacyTiers[0].min_qty - 1} ${uInfo.abbr}`,
      discountPct: 0,
    });
    for (let i = 0; i < legacyTiers.length; i++) {
      const cur = legacyTiers[i];
      const next = legacyTiers[i + 1];
      const to = next ? next.min_qty - 1 : null;
      const discountPct = catalogPrice > cur.unit_price ? Math.round(((catalogPrice - cur.unit_price) / catalogPrice) * 100) : 0;
      displayTiers.push({
        from: cur.min_qty,
        to,
        price: cur.unit_price,
        label: to ? `${cur.min_qty} – ${to} ${uInfo.abbr}` : `${cur.min_qty} ${uInfo.abbr} et +`,
        discountPct,
      });
    }
  }

  let activeIdx = 0;
  for (let i = 0; i < displayTiers.length; i++) {
    if (safeQty >= displayTiers[i].from) activeIdx = i;
  }

  const { colors, sizes } = collectColorsAndSizes(undefined, undefined, undefined, undefined, product.variants);

  return {
    mode: 'retail',
    unitName: uInfo.name,
    unitAbbr: uInfo.abbr,
    minOrder,
    unitPrice: displayTiers.length > 0 ? displayTiers[activeIdx]?.price || catalogPrice : catalogPrice,
    referenceBasePrice: catalogPrice,
    activeTierIndex: activeIdx,
    tiers: displayTiers,
    colors,
    sizes,
  };
}
