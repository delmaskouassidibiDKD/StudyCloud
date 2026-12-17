/**
 * Menu de Publication & Édition Produit — Portage complet de DKD-MARKET (add-product.tsx)
 * Intégré nativement au Tableau de Bord Vendeur StudyCloud :
 *  - 3 modes de vente : Vente au détail + Vente en gros | Vente au détail — Prix unique | Vente en gros uniquement
 *  - Guide complet interactif (?) en 8 étapes
 *  - 34 unités standard + créateur d'unités personnalisées + sélection multi-unités numérotée
 *  - Section Vente à l'unité : switch "Appliquer des prix différents", paliers, variantes Couleur & Taille liées
 *  - Section Vente en gros : blocs par unité duplicables, commande minimum synchronisée, 5 paliers chaînés validés en direct
 *  - Sélecteur visuel 51 couleurs + tailles (vêtements, pointures, autres, personnalisé)
 *  - IA Fiche Produit StudyCloud (Moyen / Puissant + Crédits IA), 0 % commission, catégories officielles & rayon boutique,
 *    upload photos/vidéo, et options avancées repliables (état, délai, dimensions, brouillon/programmé).
 */
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Plus,
  Trash2,
  Loader2,
  Check,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Search,
  ChevronDown,
  ChevronUp,
  Layers,
  Tag,
  Package,
  ShoppingCart,
  Palette,
  Ruler,
  Camera,
  Video,
  Sparkles,
  Languages,
  Zap,
  Coins,
  Lock,
  ArrowRight,
  Copy,
  SlidersHorizontal,
  Upload,
  FolderPlus,
  Star,
} from 'lucide-react';
import {
  SMART_PRODUCT_CATEGORIES,
  type CustomSpecItem,
  type MarketplaceOfficialCategory,
  type SellerProduct,
  type SellerShopCategory,
} from './types';
import {
  DKD_SALE_MODE_OPTIONS,
  DKD_CURRENCIES,
  DKD_LABELS,
  DKD_UNITS,
  DKD_COLORS,
  DKD_CLOTHING_SIZES,
  DKD_SHOE_SIZES,
  DKD_OTHER_SIZES,
  findColorHex,
  findUnitByName,
  getCurrencySymbol,
  type SaleMode,
  type DkdUnitItem,
  type DkdColorEntry,
  type DkdSizeEntry,
  type DkdUnitPricingParam,
  type DkdWholesaleParam,
} from './dkdMarketCatalog';
import {
  SellerCenterAPI,
  formatFcfa,
  getVideoDurationSeconds,
  optimizeSellerProductWithAi,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';
import {
  getOpenRouterPublicStatus,
  getUserAiCreditsLive,
  type OpenRouterPublicStatus,
} from '../../services/api';
import { PowerModePaidCreditsModal } from './PowerModePaidCreditsModal';

interface Props {
  open: boolean;
  onClose: () => void;
  editingProduct: SellerProduct | null;
  shopName: string;
  marketplaceCategories: MarketplaceOfficialCategory[];
  shopCategories: SellerShopCategory[];
  recentCategories?: string[];
  activeStoreId: string;
  isDark: boolean;
  onSaved: () => void;
  notify: (msg: string) => void;
}

interface NormalTierForm {
  qty: string;
  price: string;
  colorEnabled: boolean;
  sizeEnabled: boolean;
  colorEntries: DkdColorEntry[];
  sizeEntries: DkdSizeEntry[];
}

interface NormalUnitParamForm {
  unit: DkdUnitItem;
  normal_tiers: NormalTierForm[];
}

interface WholesaleTierForm {
  from: string;
  to: string;
  price: string;
}

interface WholesaleParamForm {
  unit: DkdUnitItem;
  min_order: string;
  colorEnabled: boolean;
  sizeEnabled: boolean;
  colorEntries: DkdColorEntry[];
  sizeEntries: DkdSizeEntry[];
  tiers: WholesaleTierForm[];
}

type VariantTarget = {
  scope: 'wholesale' | 'normal';
  entryType: 'color' | 'size';
  pi: number;
  ei: number;
  ti?: number;
};

const FALLBACK_OFFICIAL_CATEGORIES: MarketplaceOfficialCategory[] = [
  {
    id: 'mcat_fournitures',
    slug: 'fournitures-scolaire',
    name: 'Fournitures & Scolaire',
    icon: '📐',
    subcategories: ['Calculatrices', 'Instruments géométriques', 'Cahiers & Blocs', 'Stylos & Trousses'],
    smart_profile: 'Fournitures',
  },
  {
    id: 'mcat_livres',
    slug: 'livres-documents-pdf',
    name: 'Livres & Documents PDF',
    icon: '📚',
    subcategories: ['Livres imprimés', 'Fascicules & Annales', 'Documents PDF / Numériques'],
    smart_profile: 'Livres',
  },
  {
    id: 'mcat_electronique',
    slug: 'electronique-tech',
    name: 'Électronique & Tech',
    icon: '🎧',
    subcategories: ['Audio & Casques', 'Accessoires & Câbles', 'Montres connectées'],
    smart_profile: 'Électronique',
  },
  {
    id: 'mcat_mode',
    slug: 'mode-vetements',
    name: 'Mode & Vêtements',
    icon: '👕',
    subcategories: ['T-shirts & Chemises', 'Pantalons & Jeans', 'Robes & Ensembles'],
    smart_profile: 'Vêtements',
  },
];

const defaultNormalTier = (price = ''): NormalTierForm => ({
  qty: '1',
  price,
  colorEnabled: false,
  sizeEnabled: false,
  colorEntries: [],
  sizeEntries: [],
});

const defaultNormalParam = (unit: DkdUnitItem, price = ''): NormalUnitParamForm => ({
  unit,
  normal_tiers: [defaultNormalTier(price)],
});

const defaultWholesaleParam = (unit: DkdUnitItem): WholesaleParamForm => ({
  unit,
  min_order: '10',
  colorEnabled: false,
  sizeEnabled: false,
  colorEntries: [],
  sizeEntries: [],
  tiers: [{ from: '10', to: '', price: '' }],
});

const HELP_GUIDE_SECTIONS = [
  {
    color: '#FF6B00',
    title: '1. Les 3 modes de vente',
    body:
      "Choisissez le mode qui correspond à votre activité :\n\n" +
      "• Vente au détail + Vente en gros : vendez à la fois à l'unité ET en grande quantité aux revendeurs.\n" +
      "  Ex : Huile 5L à 3 500 FCFA l'unité pour les particuliers, et 2 800 FCFA par carton dès 12 unités.\n\n" +
      "• Vente au détail — Prix unique : un seul prix public fixe pour tout le monde (boutiques, mode, campus, électronique).\n\n" +
      "• Vente en gros uniquement : exclusivement par grandes quantités avec paliers dégressifs. Le prix au détail est verrouillé.",
  },
  {
    color: '#3B82F6',
    title: '2. Prix de vente, promotions & marge (0 % commission)',
    body:
      "Le prix de vente est le montant que le client paie normalement.\n\n" +
      "Si vous faites une promotion, remplissez aussi « Prix promo » : l'ancien prix sera automatiquement barré sur la fiche produit et le pourcentage de remise affiché.\n\n" +
      "StudyCloud prélève 0 % de commission : vous conservez 100 % de vos ventes. Le champ Coût d'achat est privé et sert à calculer votre marge nette réelle.",
  },
  {
    color: '#8B5CF6',
    title: '3. Paliers de prix (Prix différents par quantité)',
    body:
      "Activez « Appliquer des prix différents » en vente au détail ou ajoutez jusqu'à 5 paliers chaînés en vente en gros :\n" +
      "• 10 à 49 cartons → 5 000 FCFA / carton\n" +
      "• 50 à 99 cartons → 4 500 FCFA / carton\n" +
      "• 100 cartons et plus (∞) → 4 000 FCFA / carton\n\n" +
      "La fin de chaque palier fixe automatiquement le début du palier suivant, et le prix doit être strictement décroissant.",
  },
  {
    color: '#22C55E',
    title: '4. Unités de vente (34 standards + personnalisées)',
    body:
      "L'unité indique comment votre article est vendu : Pièce, Kg, Litre, Carton, Sac, Paire, Lot, Douzaine...\n\n" +
      "Vous pouvez sélectionner plusieurs unités (ex : vendu au Kg ET au Carton) ou créer vos propres unités personnalisées. En mode gros, utilisez « Dupliquer » pour créer des grilles séparées par couleur ou variante.",
  },
  {
    color: '#F59E0B',
    title: '5. Variantes — Couleurs et tailles liées',
    body:
      "Activez 🎨 Couleur et/ou 📐 Taille sur n'importe quel palier détail ou bloc gros.\n\n" +
      "Vous pouvez lier chaque couleur à une taille précise (ex : Rouge ↔ XL, Noir ↔ M) depuis le sélecteur visuel de 51 couleurs et tailles. Lors de la commande, l'acheteur pourra répartir facilement ses quantités par couleur et par taille !",
  },
  {
    color: '#14B8A6',
    title: '6. Photos (max 6) et vidéo de démonstration',
    body:
      "Ajoutez des photos nettes (minimum 1 requise, 3+ recommandées pour un score de qualité maximal) et une courte vidéo démo optionnelle (max 60 secondes) pour rassurer les acheteurs et vendre jusqu'à 5× plus vite.",
  },
  {
    color: '#A855F7',
    title: '7. Catégorie officielle, rayon boutique et stock',
    body:
      "Choisissez une catégorie officielle StudyMarket pour que les acheteurs vous trouvent immédiatement, et classez l'article dans un rayon de votre boutique si vous le souhaitez.",
  },
  {
    color: '#EF4444',
    title: '8. Champs obligatoires et vérifications',
    body:
      "Les champs marqués d'un * orange sont obligatoires. En cas d'oubli ou d'incohérence sur un palier (quantité ou prix), les champs concernés s'affichent en rouge avec une explication claire.",
  },
];

export const ProductPublisherModal: React.FC<Props> = ({
  open,
  onClose,
  editingProduct,
  shopName,
  marketplaceCategories,
  shopCategories,
  recentCategories = [],
  isDark,
  onSaved,
  notify,
}) => {
  const officialCats = marketplaceCategories.length > 0 ? marketplaceCategories : FALLBACK_OFFICIAL_CATEGORIES;

  // ── Core DKD-MARKET State ──
  const [saleMode, setSaleMode] = useState<SaleMode | ''>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [promoPriceStr, setPromoPriceStr] = useState('');
  const [currency, setCurrency] = useState('FCFA');
  const [stockStr, setStockStr] = useState('10');
  const [costPriceStr, setCostPriceStr] = useState('');
  const [extraFeesStr, setExtraFeesStr] = useState('');
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [expandedCatId, setExpandedCatId] = useState<string>('');
  const [shopCategoryId, setShopCategoryId] = useState('');
  const [productLabel, setProductLabel] = useState('');
  const [diffPrices, setDiffPrices] = useState(false);

  // Retail units & params
  const [normalUnits, setNormalUnits] = useState<DkdUnitItem[]>([DKD_UNITS[0]]);
  const [normalParams, setNormalParams] = useState<NormalUnitParamForm[]>([defaultNormalParam(DKD_UNITS[0])]);

  // Wholesale units & params
  const [wholesaleUnits, setWholesaleUnits] = useState<DkdUnitItem[]>([]);
  const [wholesaleParams, setWholesaleParams] = useState<WholesaleParamForm[]>([]);

  // Media
  const [images, setImages] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [clearVideoFlag, setClearVideoFlag] = useState(false);

  // StudyCloud optional advanced fields (collapsible)
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [sku, setSku] = useState('');
  const [brand, setBrand] = useState('');
  const [conditionState, setConditionState] = useState<'neuf' | 'occasion' | 'reconditionne'>('neuf');
  const [warranty, setWarranty] = useState('');
  const [prepDelay, setPrepDelay] = useState('24h');
  const [originType, setOriginType] = useState<'local' | 'importe'>('local');
  const [originCountry, setOriginCountry] = useState("Côte d'Ivoire");
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [status, setStatus] = useState<'published' | 'draft' | 'scheduled'>('published');
  const [scheduledPublishAt, setScheduledPublishAt] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [keywords, setKeywords] = useState('');
  const [dimensions, setDimensions] = useState<Record<string, any>>({});
  const [customSpecs, setCustomSpecs] = useState<CustomSpecItem[]>([]);

  // Validation & Busy states
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const [validationErrorsList, setValidationErrorsList] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // StudyCloud AI Fiche Produit (Moyen / Puissant + Crédits IA stricts)
  const [aiBusy, setAiBusy] = useState<'optimize' | 'translate_en' | null>(null);
  const [aiMode, setAiMode] = useState<'standard' | 'powerful'>('standard');
  const [aiError, setAiError] = useState('');
  const [purchasedCredits, setPurchasedCredits] = useState<number | null>(null);
  const [giftCredits, setGiftCredits] = useState<number | null>(null);
  const purchasedCreditsRef = useRef<number | null>(null);
  const [showPaidCreditsModal, setShowPaidCreditsModal] = useState(false);
  const [powerStatus, setPowerStatus] = useState<OpenRouterPublicStatus>({
    powerModeEnabled: true,
    isBudgetAvailable: true,
    activeModelId: 'google/gemini-4-neon',
    activeModelName: 'Mode Puissant',
    maxImagesPerCall: 8,
    minUserCreditsRequired: 0.5,
  });

  // Sub-modals (exact DKD-MARKET modals)
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showCurrencyModal, setShowCurrencyModal] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [showLabelModal, setShowLabelModal] = useState(false);

  // Multi-Unit Picker Modal
  const [showUnitModal, setShowUnitModal] = useState(false);
  const [unitModalTarget, setUnitModalTarget] = useState<'normal' | 'wholesale'>('normal');
  const [unitModalView, setUnitModalView] = useState<'list' | 'custom'>('list');
  const [unitSearch, setUnitSearch] = useState('');
  const [tempSelectedUnits, setTempSelectedUnits] = useState<DkdUnitItem[]>([]);
  const [customUnits, setCustomUnits] = useState<DkdUnitItem[]>([]);
  const [customForms, setCustomForms] = useState<Array<{ name: string; abbr: string; description: string }>>([
    { name: '', abbr: '', description: '' },
  ]);

  // Color / Size Picker Modal
  const [showVariantPicker, setShowVariantPicker] = useState<'color' | 'size' | null>(null);
  const [variantTarget, setVariantTarget] = useState<VariantTarget | null>(null);
  const [variantSearch, setVariantSearch] = useState('');
  const [showCustomVariant, setShowCustomVariant] = useState(false);
  const [customVariantValue, setCustomVariantValue] = useState('');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  const resolveActiveUserId = (): string | undefined => {
    if (typeof window === 'undefined') return undefined;
    try {
      const uid = localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id') || '';
      return uid && uid !== 'default-user' ? uid : undefined;
    } catch {
      return undefined;
    }
  };

  const refreshLiveAiCredits = async (): Promise<number> => {
    const uid = resolveActiveUserId();
    if (!uid) {
      setPurchasedCredits(0);
      purchasedCreditsRef.current = 0;
      setGiftCredits(0);
      return 0;
    }
    try {
      const res = await getUserAiCreditsLive(uid);
      if (res?.success && res.credits) {
        const bal = Number(res.credits.balance ?? (res.credits as any).credits_balance ?? 0);
        const paid = Math.max(0, Number(res.credits.purchased_remaining ?? 0));
        const gift =
          typeof res.credits.gift_remaining === 'number'
            ? Math.max(0, res.credits.gift_remaining)
            : Math.max(0, +(bal - paid).toFixed(2));
        setPurchasedCredits(paid);
        purchasedCreditsRef.current = paid;
        setGiftCredits(gift);
        return paid;
      }
    } catch {}
    return purchasedCreditsRef.current ?? 0;
  };

  // Load OpenRouter AI status + live AI credits on open
  useEffect(() => {
    if (!open) return;
    getOpenRouterPublicStatus()
      .then((st) => {
        setPowerStatus(st);
        if (!st.powerModeEnabled) setAiMode('standard');
      })
      .catch(() => {});
    refreshLiveAiCredits().then((paid) => {
      if (paid <= 0) setAiMode('standard');
    });
  }, [open]);

  // Hydrate form when opening for creation or edition
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setValidationErrorsList([]);
    setAiError('');
    setShowPaidCreditsModal(false);
    setShowAdvanced(false);

    if (editingProduct) {
      const p = editingProduct;
      const mode: SaleMode =
        p.sale_mode === 'normal_with_wholesale' || p.sale_mode === 'wholesale_only' || p.sale_mode === 'normal_only'
          ? p.sale_mode
          : (Array.isArray(p.wholesale_params) && p.wholesale_params.length > 0) ||
            Number(p.wholesale_price || 0) > 0
          ? 'normal_with_wholesale'
          : 'normal_only';

      setSaleMode(mode);
      setTitle(p.title || '');
      setDescription(p.description || '');
      const hasComparePromo = Number(p.compare_at_price || 0) > Number(p.price_num || 0) && Number(p.price_num || 0) > 0;
      setPriceStr(
        mode === 'wholesale_only'
          ? ''
          : hasComparePromo
          ? String(Math.round(Number(p.compare_at_price)))
          : p.price_num > 0
          ? String(Math.round(p.price_num))
          : ''
      );
      setPromoPriceStr(
        mode === 'wholesale_only' ? '' : hasComparePromo ? String(Math.round(Number(p.price_num))) : ''
      );
      setCurrency(p.currency || 'FCFA');
      setStockStr(String(p.stock_qty ?? 10));
      setCostPriceStr(p.cost_price ? String(p.cost_price) : '');
      setExtraFeesStr(p.extra_fees ? String(p.extra_fees) : '');
      const restoredCats =
        Array.isArray(p.categories) && p.categories.length > 0
          ? p.categories.filter(Boolean).slice(0, 3)
          : [p.category, p.subcategory].filter(Boolean).slice(0, 3) as string[];
      setSelectedCategories(restoredCats.length > 0 ? restoredCats : officialCats[0]?.name ? [officialCats[0].name] : []);
      setCategory(p.category || restoredCats[0] || officialCats[0]?.name || '');
      setSubcategory(p.subcategory || '');
      setShopCategoryId(p.shop_category_id || '');
      setProductLabel(p.product_label || '');
      setDiffPrices(Boolean(p.diff_prices));

      // Hydrate retail unit_pricing
      const restoredCustomUnits: DkdUnitItem[] = [];
      const existingUp = Array.isArray(p.unit_pricing) ? p.unit_pricing : [];
      if (existingUp.length > 0) {
        const hydratedNormalUnits: DkdUnitItem[] = [];
        const hydratedNormalParams: NormalUnitParamForm[] = existingUp.map((up) => {
          const baseU = findUnitByName(up.unit);
          const uItem: DkdUnitItem = { ...baseU, ...(up.unit_abbr ? { abbr: up.unit_abbr } : {}) };
          if (uItem.custom && !restoredCustomUnits.some((x) => x.id === uItem.id)) restoredCustomUnits.push(uItem);
          if (!hydratedNormalUnits.some((x) => x.id === uItem.id)) hydratedNormalUnits.push(uItem);
          const tiers: NormalTierForm[] = (Array.isArray(up.tiers) && up.tiers.length > 0 ? up.tiers : [{ qty: 1, price: p.price_num || 0 }]).map(
            (t) => {
              const cEntries: DkdColorEntry[] = Array.isArray(t.colors)
                ? t.colors.map((c) => ({ value: String(c.value || ''), linkedSize: String(c.linkedSize || '') })).filter((c) => c.value)
                : t.color
                ? String(t.color)
                    .split(',')
                    .map((x) => ({ value: x.trim(), linkedSize: '' }))
                    .filter((x) => x.value)
                : [];
              const sEntries: DkdSizeEntry[] = Array.isArray(t.sizes)
                ? t.sizes.map((s) => ({ value: String(s.value || ''), linkedColor: String(s.linkedColor || '') })).filter((s) => s.value)
                : t.size
                ? String(t.size)
                    .split(',')
                    .map((x) => ({ value: x.trim(), linkedColor: '' }))
                    .filter((x) => x.value)
                : [];
              return {
                qty: String(t.qty || 1),
                price: t.price ? String(Math.round(t.price)) : '',
                colorEnabled: cEntries.length > 0,
                sizeEnabled: sEntries.length > 0,
                colorEntries: cEntries,
                sizeEntries: sEntries,
              };
            }
          );
          return { unit: uItem, normal_tiers: tiers };
        });
        setNormalUnits(hydratedNormalUnits.length > 0 ? hydratedNormalUnits : [findUnitByName(p.unit || 'Pièce')]);
        setNormalParams(hydratedNormalParams);
      } else {
        const mainU = findUnitByName(p.unit || 'Pièce');
        const legacyColors: DkdColorEntry[] = [];
        const legacySizes: DkdSizeEntry[] = [];
        (p.variants || []).forEach((v) => {
          if (v.color && !legacyColors.some((c) => c.value === v.color)) {
            legacyColors.push({ value: v.color, linkedSize: v.size || '' });
          }
          if (v.size && !legacySizes.some((s) => s.value === v.size)) {
            legacySizes.push({ value: v.size, linkedColor: v.color || '' });
          }
        });
        setNormalUnits([mainU]);
        setNormalParams([
          {
            unit: mainU,
            normal_tiers: [
              {
                qty: '1',
                price: p.price_num > 0 ? String(Math.round(p.price_num)) : '',
                colorEnabled: legacyColors.length > 0,
                sizeEnabled: legacySizes.length > 0,
                colorEntries: legacyColors,
                sizeEntries: legacySizes,
              },
            ],
          },
        ]);
      }

      // Hydrate wholesale_params
      const existingWp = Array.isArray(p.wholesale_params) ? p.wholesale_params : [];
      if (existingWp.length > 0) {
        const hydratedWUnits: DkdUnitItem[] = [];
        const hydratedWParams: WholesaleParamForm[] = existingWp.map((wp) => {
          const baseU = findUnitByName(wp.unit);
          const uItem: DkdUnitItem = { ...baseU, ...(wp.unit_abbr ? { abbr: wp.unit_abbr } : {}) };
          if (uItem.custom && !restoredCustomUnits.some((x) => x.id === uItem.id)) restoredCustomUnits.push(uItem);
          if (!hydratedWUnits.some((x) => x.id === uItem.id)) hydratedWUnits.push(uItem);
          const cEntries: DkdColorEntry[] = Array.isArray(wp.colors)
            ? wp.colors.map((c) => ({ value: String(c.value || ''), linkedSize: String(c.linkedSize || '') })).filter((c) => c.value)
            : wp.color
            ? String(wp.color)
                .split(',')
                .map((x) => ({ value: x.trim(), linkedSize: '' }))
                .filter((x) => x.value)
            : [];
          const sEntries: DkdSizeEntry[] = Array.isArray(wp.sizes)
            ? wp.sizes.map((s) => ({ value: String(s.value || ''), linkedColor: String(s.linkedColor || '') })).filter((s) => s.value)
            : wp.size
            ? String(wp.size)
                .split(',')
                .map((x) => ({ value: x.trim(), linkedColor: '' }))
                .filter((x) => x.value)
            : [];
          const tiers: WholesaleTierForm[] = (Array.isArray(wp.tiers) && wp.tiers.length > 0
            ? wp.tiers
            : [{ from: wp.min_order || 10, to: null, price: p.wholesale_price || 0 }]
          ).map((t) => ({
            from: String(t.from || wp.min_order || 10),
            to: t.to !== null && t.to !== undefined ? String(t.to) : '',
            price: t.price ? String(Math.round(t.price)) : '',
          }));
          return {
            unit: uItem,
            min_order: String(wp.min_order || tiers[0]?.from || 10),
            colorEnabled: cEntries.length > 0,
            sizeEnabled: sEntries.length > 0,
            colorEntries: cEntries,
            sizeEntries: sEntries,
            tiers,
          };
        });
        setWholesaleUnits(hydratedWUnits);
        setWholesaleParams(hydratedWParams);
      } else if (
        mode !== 'normal_only' &&
        (Number(p.wholesale_price || 0) > 0 || (Array.isArray(p.tiered_pricing) && p.tiered_pricing.length > 0))
      ) {
        const wUnit = findUnitByName(p.unit || 'Pièce');
        const tiers: WholesaleTierForm[] =
          Array.isArray(p.tiered_pricing) && p.tiered_pricing.length > 0
            ? p.tiered_pricing.map((t, idx, arr) => ({
                from: String(t.min_qty),
                to: arr[idx + 1] ? String(Math.max(t.min_qty, arr[idx + 1].min_qty - 1)) : '',
                price: String(Math.round(t.unit_price)),
              }))
            : [{ from: String(Math.max(2, Number(p.min_order_qty || 10))), to: '', price: String(Math.round(Number(p.wholesale_price || 0))) }];
        setWholesaleUnits([wUnit]);
        setWholesaleParams([
          {
            unit: wUnit,
            min_order: tiers[0]?.from || '10',
            colorEnabled: false,
            sizeEnabled: false,
            colorEntries: [],
            sizeEntries: [],
            tiers,
          },
        ]);
      } else {
        setWholesaleUnits([]);
        setWholesaleParams([]);
      }

      setImages(Array.isArray(p.images) && p.images.length > 0 ? p.images : p.imageUrl ? [p.imageUrl] : []);
      setVideoUrl(p.video_url || '');
      setClearVideoFlag(false);
      setSku(p.sku || '');
      setBrand(p.brand || '');
      setConditionState(p.condition_state || 'neuf');
      setWarranty(p.warranty || '');
      setPrepDelay(p.prep_delay || '24h');
      setOriginType(p.origin_type || 'local');
      setOriginCountry(p.origin_country || "Côte d'Ivoire");
      setLowStockThreshold(String(p.low_stock_threshold ?? 5));
      setVisibility(p.visibility === 'private' ? 'private' : 'public');
      setStatus(p.status === 'draft' ? 'draft' : p.status === 'scheduled' ? 'scheduled' : 'published');
      setScheduledPublishAt(p.scheduled_publish_at || '');
      setTagsText((p.tags || []).join(', '));
      setKeywords(p.keywords || '');
      setDimensions(p.dimensions || {});
      setCustomSpecs(Array.isArray(p.custom_specs) ? p.custom_specs : []);
      if (restoredCustomUnits.length > 0) {
        setCustomUnits((prev) => {
          const next = [...prev];
          restoredCustomUnits.forEach((cu) => {
            if (!next.some((x) => x.id === cu.id)) next.push(cu);
          });
          return next;
        });
      }
    } else {
      // Fresh creation form (matches DKD-MARKET add-product.tsx)
      setSaleMode('');
      setTitle('');
      setDescription('');
      setPriceStr('');
      setPromoPriceStr('');
      setCurrency('FCFA');
      setStockStr('10');
      setCostPriceStr('');
      setExtraFeesStr('');
      setCategory('');
      setSubcategory('');
      setSelectedCategories([]);
      setShopCategoryId('');
      setProductLabel('');
      setDiffPrices(false);
      setNormalUnits([DKD_UNITS[0]]);
      setNormalParams([defaultNormalParam(DKD_UNITS[0])]);
      setWholesaleUnits([]);
      setWholesaleParams([]);
      setImages([]);
      setVideoUrl('');
      setClearVideoFlag(false);
      setSku('');
      setBrand('');
      setConditionState('neuf');
      setWarranty('');
      setPrepDelay('24h');
      setOriginType('local');
      setOriginCountry("Côte d'Ivoire");
      setLowStockThreshold('5');
      setVisibility('public');
      setStatus('published');
      setScheduledPublishAt('');
      setTagsText('');
      setKeywords('');
      setDimensions({});
      setCustomSpecs([]);
    }
  }, [open, editingProduct]);

  const hasNormal = saleMode === 'normal_only' || saleMode === 'normal_with_wholesale';
  const hasWholesale = saleMode === 'wholesale_only' || saleMode === 'normal_with_wholesale';
  const isWholesaleOnly = saleMode === 'wholesale_only';
  const currSymbol = getCurrencySymbol(currency);

  const selectedOfficialCat = useMemo(
    () => officialCats.find((c) => c.name.toLowerCase() === category.toLowerCase()) || null,
    [officialCats, category]
  );

  const smartProfileKey = useMemo(() => {
    const raw = selectedOfficialCat?.smart_profile || 'Électronique';
    return SMART_PRODUCT_CATEGORIES[raw] ? raw : 'Électronique';
  }, [selectedOfficialCat]);

  const effectiveRetailPriceNum = useMemo(() => {
    const p = Number(priceStr || 0);
    const pr = Number(promoPriceStr || 0);
    if (pr > 0 && pr < p) return pr;
    return p > 0 ? p : 0;
  }, [priceStr, promoPriceStr]);

  // Sync normal unit prices automatically when diffPrices is OFF (exact DKD-MARKET logic!)
  useEffect(() => {
    if (diffPrices || isWholesaleOnly) return;
    const synced = effectiveRetailPriceNum > 0 ? String(Math.round(effectiveRetailPriceNum)) : '';
    setNormalParams((prev) =>
      prev.map((np) => ({
        ...np,
        normal_tiers: np.normal_tiers.map((t, idx) => (idx === 0 ? { ...t, price: synced } : t)),
      }))
    );
  }, [effectiveRetailPriceNum, diffPrices, isWholesaleOnly]);

  // Live Quality Score
  const qualityScore = useMemo(() => {
    let score = 0;
    if (images.length >= 3) score += 24;
    else if (images.length >= 1) score += 14;
    if (title.trim().length >= 12) score += 14;
    else if (title.trim().length >= 3) score += 7;
    if (description.trim().length >= 100) score += 20;
    else if (description.trim().length >= 35) score += 11;
    const anyPrice =
      effectiveRetailPriceNum > 0 ||
      normalParams.some((np) => np.normal_tiers.some((t) => Number(t.price) > 0)) ||
      wholesaleParams.some((wp) => wp.tiers.some((t) => Number(t.price) > 0));
    if (anyPrice) score += 14;
    if (category) score += 8;
    if (Number(stockStr || 0) > 0) score += 10;
    if (videoUrl) score += 5;
    if (sku.trim() || customSpecs.length > 0 || productLabel) score += 5;
    return Math.min(100, score);
  }, [images.length, title, description, effectiveRetailPriceNum, normalParams, wholesaleParams, category, stockStr, videoUrl, sku, customSpecs.length, productLabel]);

  // Margin preview (0% commission)
  const netMarginPreview = useMemo(() => {
    const sell =
      isWholesaleOnly
        ? Number(wholesaleParams[0]?.tiers?.[0]?.price || 0)
        : effectiveRetailPriceNum || Number(normalParams[0]?.normal_tiers?.[0]?.price || 0);
    const cost = Number(costPriceStr || 0);
    const fees = Number(extraFeesStr || 0);
    if (sell <= 0 || (cost <= 0 && fees <= 0)) return null;
    const net = sell - cost - fees;
    const pct = Math.round((net / sell) * 100);
    return { sell, net, pct };
  }, [isWholesaleOnly, wholesaleParams, effectiveRetailPriceNum, normalParams, costPriceStr, extraFeesStr]);

  const handleOpenAiCreditsPurchase = () => {
    setShowPaidCreditsModal(false);
    onClose();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab: 'ai' } }));
    }
  };

  // Garde stricte Mode Puissant au clic sur le bouton « Puissant » : crédit IA ACHETÉ uniquement (jamais le crédit gratuit)
  const handleSelectAiMode = async (nextMode: 'standard' | 'powerful') => {
    if (nextMode === 'powerful') {
      if (!powerStatus.powerModeEnabled) {
        notify("Le Mode Puissant est temporairement désactivé par l'administrateur.");
        return;
      }
      const paidBal = await refreshLiveAiCredits();
      const minRequired = Math.max(0.01, Number(powerStatus.minUserCreditsRequired || 0.01));
      if (paidBal <= 0 || paidBal < minRequired) {
        setAiMode('standard');
        setShowPaidCreditsModal(true);
        return;
      }
    }
    setAiMode(nextMode);
    setAiError('');
  };

  // ── StudyCloud Real AI Fiche Produit ──
  const handleRunProductAi = async (action: 'optimize' | 'translate_en') => {
    if (!title.trim() || title.trim().length < 3) {
      notify("Saisissez d'abord le nom de l'article (3 caractères minimum).");
      return;
    }
    setAiError('');
    const effectiveMode = aiMode === 'powerful' && powerStatus.powerModeEnabled ? 'powerful' : 'standard';

    // Garde stricte Mode Puissant avant appel serveur : exige du crédit IA ACHETÉ (jamais le crédit gratuit)
    if (effectiveMode === 'powerful') {
      const paidBal = await refreshLiveAiCredits();
      const minRequired = Math.max(0.01, Number(powerStatus.minUserCreditsRequired || 0.01));
      if (paidBal <= 0 || paidBal < minRequired) {
        setShowPaidCreditsModal(true);
        return;
      }
    }

    setAiBusy(action);
    try {
      const out = await optimizeSellerProductWithAi({
        mode: effectiveMode,
        action,
        title: title.trim(),
        description: description.trim(),
        category: category || 'Général',
        price: effectiveRetailPriceNum > 0 ? `${effectiveRetailPriceNum} ${currency}` : undefined,
        activePowerModelId: powerStatus.activeModelId,
      });
      if (out.title) setTitle(out.title);
      if (out.description) setDescription(out.description);
      if (out.tags && out.tags.length > 0) setTagsText(out.tags.join(', '));
      if (out.keywords) setKeywords(out.keywords);
      refreshLiveAiCredits().catch(() => {});
      const credNote =
        out.creditsDeducted && out.creditsDeducted > 0
          ? ` (${out.creditsDeducted.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} crédit IA)`
          : '';
      notify(
        action === 'translate_en'
          ? `Fiche traduite en anglais${credNote} !`
          : `Description et titre optimisés par l'IA${credNote} !`
      );
    } catch (err: any) {
      if (err?.isPurchasedCreditsRequired || err?.code === 'PURCHASED_CREDITS_REQUIRED') {
        if (typeof err.purchased_remaining === 'number') {
          setPurchasedCredits(err.purchased_remaining);
          purchasedCreditsRef.current = err.purchased_remaining;
        }
        if (typeof err.gift_remaining === 'number') setGiftCredits(err.gift_remaining);
        setShowPaidCreditsModal(true);
        return;
      }
      const msg = err?.message || "Impossible d'exécuter l'IA pour le moment.";
      setAiError(msg);
      notify(msg);
    } finally {
      setAiBusy(null);
    }
  };

  // ── Mode Switch Handler (exact DKD-MARKET logic) ──
  const handleSelectSaleMode = (nextMode: SaleMode) => {
    setSaleMode(nextMode);
    setErrors((e) => ({ ...e, saleMode: false }));
    if (nextMode === 'wholesale_only') {
      setPriceStr('');
      setPromoPriceStr('');
      setDiffPrices(false);
    }
    if ((nextMode === 'normal_only' || nextMode === 'normal_with_wholesale') && normalUnits.length === 0) {
      setNormalUnits([DKD_UNITS[0]]);
      setNormalParams([defaultNormalParam(DKD_UNITS[0], effectiveRetailPriceNum > 0 ? String(effectiveRetailPriceNum) : '')]);
    }
  };

  // ── Multi-Unit Picker Apply (exact DKD-MARKET logic) ──
  const applyUnitSelection = () => {
    if (unitModalTarget === 'normal') {
      const chosen = tempSelectedUnits;
      setNormalUnits(chosen);
      setNormalParams((prev) =>
        chosen.map((u) => {
          const existing = prev.find((p) => p.unit.id === u.id);
          return existing || defaultNormalParam(u, !diffPrices && effectiveRetailPriceNum > 0 ? String(effectiveRetailPriceNum) : '');
        })
      );
      if (chosen.length > 0) setErrors((e) => ({ ...e, normalUnits: false }));
    } else {
      const chosen = tempSelectedUnits;
      setWholesaleUnits(chosen);
      setWholesaleParams((prev) => {
        const next: WholesaleParamForm[] = [];
        for (const u of chosen) {
          const matches = prev.filter((p) => p.unit.id === u.id);
          if (matches.length > 0) next.push(...matches);
          else next.push(defaultWholesaleParam(u));
        }
        return next;
      });
      if (chosen.length > 0) setErrors((e) => ({ ...e, units: false }));
    }
    setShowUnitModal(false);
  };

  const handleSaveCustomUnits = () => {
    const valid = customForms.filter((cf) => cf.name.trim().length > 0);
    if (valid.length === 0) {
      notify('Saisissez au moins un nom d’unité personnalisée.');
      return;
    }
    const created: DkdUnitItem[] = valid.map((cf, i) => ({
      id: `custom_${Date.now()}_${i}`,
      name: cf.name.trim(),
      abbr: cf.abbr.trim() || cf.name.trim().slice(0, 4),
      examples: cf.description.trim() || undefined,
      custom: true,
    }));
    setCustomUnits((prev) => [...prev, ...created]);
    setTempSelectedUnits((prev) => [...prev, ...created]);
    setUnitModalView('list');
  };

  // ── Normal Tiers & Variants Helpers (exact DKD-MARKET logic) ──
  const updateNormalTierField = (pi: number, ti: number, field: 'qty' | 'price', val: string) => {
    const clean = val.replace(/[^0-9]/g, '');
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) => (j === ti ? { ...t, [field]: clean } : t)),
            }
          : np
      )
    );
  };

  const addNormalTier = (pi: number) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: [
                ...np.normal_tiers,
                defaultNormalTier(!diffPrices && effectiveRetailPriceNum > 0 ? String(effectiveRetailPriceNum) : ''),
              ],
            }
          : np
      )
    );
  };

  const removeNormalTier = (pi: number, ti: number) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi ? { ...np, normal_tiers: np.normal_tiers.filter((_, j) => j !== ti) } : np
      )
    );
  };

  const updateNormalTierProps = (pi: number, ti: number, patch: Partial<NormalTierForm>) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) => (j === ti ? { ...t, ...patch } : t)),
            }
          : np
      )
    );
  };

  const addNormalColorEntry = (pi: number, ti: number) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) =>
                j === ti
                  ? { ...t, colorEnabled: true, colorEntries: [...t.colorEntries, { value: '', linkedSize: '' }] }
                  : t
              ),
            }
          : np
      )
    );
  };

  const addNormalSizeEntry = (pi: number, ti: number) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) =>
                j === ti
                  ? { ...t, sizeEnabled: true, sizeEntries: [...t.sizeEntries, { value: '', linkedColor: '' }] }
                  : t
              ),
            }
          : np
      )
    );
  };

  const updateNormalColorEntry = (pi: number, ti: number, ei: number, patch: Partial<DkdColorEntry>) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) =>
                j === ti
                  ? { ...t, colorEntries: t.colorEntries.map((c, k) => (k === ei ? { ...c, ...patch } : c)) }
                  : t
              ),
            }
          : np
      )
    );
  };

  const removeNormalColorEntry = (pi: number, ti: number, ei: number) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) => {
                if (j !== ti) return t;
                const next = t.colorEntries.filter((_, k) => k !== ei);
                return { ...t, colorEntries: next, colorEnabled: next.length > 0 };
              }),
            }
          : np
      )
    );
  };

  const updateNormalSizeEntry = (pi: number, ti: number, ei: number, patch: Partial<DkdSizeEntry>) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) =>
                j === ti
                  ? { ...t, sizeEntries: t.sizeEntries.map((s, k) => (k === ei ? { ...s, ...patch } : s)) }
                  : t
              ),
            }
          : np
      )
    );
  };

  const removeNormalSizeEntry = (pi: number, ti: number, ei: number) => {
    setNormalParams((prev) =>
      prev.map((np, i) =>
        i === pi
          ? {
              ...np,
              normal_tiers: np.normal_tiers.map((t, j) => {
                if (j !== ti) return t;
                const next = t.sizeEntries.filter((_, k) => k !== ei);
                return { ...t, sizeEntries: next, sizeEnabled: next.length > 0 };
              }),
            }
          : np
      )
    );
  };

  // ── Wholesale Params, Chained Tiers & Variants Helpers (exact DKD-MARKET logic!) ──
  const duplicateWholesaleParam = (pi: number) => {
    setWholesaleParams((prev) => {
      const orig = prev[pi];
      if (!orig) return prev;
      const clone: WholesaleParamForm = {
        ...orig,
        colorEntries: orig.colorEntries.map((c) => ({ ...c })),
        sizeEntries: orig.sizeEntries.map((s) => ({ ...s })),
        tiers: orig.tiers.map((t) => ({ ...t })),
      };
      const next = [...prev];
      next.splice(pi + 1, 0, clone);
      return next;
    });
  };

  const removeWholesaleParam = (pi: number) => {
    setWholesaleParams((prev) => prev.filter((_, i) => i !== pi));
  };

  const updateWholesaleParam = (pi: number, patch: Partial<WholesaleParamForm>) => {
    setWholesaleParams((prev) => prev.map((p, i) => (i === pi ? { ...p, ...patch } : p)));
  };

  const handleMinOrderChange = (pi: number, raw: string) => {
    const clean = raw.replace(/[^0-9]/g, '');
    setWholesaleParams((prev) =>
      prev.map((p, i) => {
        if (i !== pi) return p;
        const tiers = p.tiers.map((t, ti) => (ti === 0 ? { ...t, from: clean } : t));
        return { ...p, min_order: clean, tiers };
      })
    );
    if (errors[`min_order_${pi}`]) setErrors((e) => ({ ...e, [`min_order_${pi}`]: false }));
  };

  const addWholesaleTier = (pi: number) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) => {
        if (i !== pi || p.tiers.length >= 5) return p;
        const last = p.tiers[p.tiers.length - 1];
        const nextFrom = last?.to ? String(Number(last.to)) : '';
        return { ...p, tiers: [...p.tiers, { from: nextFrom, to: '', price: '' }] };
      })
    );
  };

  const removeWholesaleTier = (pi: number, ti: number) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) =>
        i === pi && p.tiers.length > 1 ? { ...p, tiers: p.tiers.filter((_, j) => j !== ti) } : p
      )
    );
  };

  const updateWholesaleTier = (pi: number, ti: number, field: 'from' | 'to' | 'price', raw: string) => {
    const clean = raw.replace(/[^0-9]/g, '');
    setWholesaleParams((prev) =>
      prev.map((p, i) => {
        if (i !== pi) return p;
        const tiers = p.tiers.map((t) => ({ ...t }));
        tiers[ti][field] = clean;
        // Chain: Palier 1 "from" syncs back to min_order
        let min_order = p.min_order;
        if (ti === 0 && field === 'from') min_order = clean;
        // Chain: Tier i "to" sets Tier i+1 "from" automatically (exact DKD-MARKET rule)
        if (field === 'to' && ti + 1 < tiers.length) {
          tiers[ti + 1].from = clean;
        }
        return { ...p, min_order, tiers };
      })
    );
    if (errors[`tiers_${pi}`]) setErrors((e) => ({ ...e, [`tiers_${pi}`]: false }));
  };

  const addWholesaleColorEntry = (pi: number) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) =>
        i === pi ? { ...p, colorEnabled: true, colorEntries: [...p.colorEntries, { value: '', linkedSize: '' }] } : p
      )
    );
  };

  const addWholesaleSizeEntry = (pi: number) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) =>
        i === pi ? { ...p, sizeEnabled: true, sizeEntries: [...p.sizeEntries, { value: '', linkedColor: '' }] } : p
      )
    );
  };

  const updateWholesaleColorEntry = (pi: number, ei: number, patch: Partial<DkdColorEntry>) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) =>
        i === pi ? { ...p, colorEntries: p.colorEntries.map((c, k) => (k === ei ? { ...c, ...patch } : c)) } : p
      )
    );
  };

  const removeWholesaleColorEntry = (pi: number, ei: number) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) => {
        if (i !== pi) return p;
        const next = p.colorEntries.filter((_, k) => k !== ei);
        return { ...p, colorEntries: next, colorEnabled: next.length > 0 };
      })
    );
  };

  const updateWholesaleSizeEntry = (pi: number, ei: number, patch: Partial<DkdSizeEntry>) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) =>
        i === pi ? { ...p, sizeEntries: p.sizeEntries.map((s, k) => (k === ei ? { ...s, ...patch } : s)) } : p
      )
    );
  };

  const removeWholesaleSizeEntry = (pi: number, ei: number) => {
    setWholesaleParams((prev) =>
      prev.map((p, i) => {
        if (i !== pi) return p;
        const next = p.sizeEntries.filter((_, k) => k !== ei);
        return { ...p, sizeEntries: next, sizeEnabled: next.length > 0 };
      })
    );
  };

  // ── Variant Picker Apply (exact DKD-MARKET cross-linking logic!) ──
  const openVariantPicker = (
    kind: 'color' | 'size',
    entryType: 'color' | 'size',
    scope: 'wholesale' | 'normal',
    pi: number,
    ei: number,
    ti?: number
  ) => {
    setVariantTarget({ scope, entryType, pi, ei, ti });
    setVariantSearch('');
    setShowCustomVariant(false);
    setCustomVariantValue('');
    setShowVariantPicker(kind);
  };

  const applyVariantSelection = (val: string) => {
    if (!variantTarget || !showVariantPicker) return;
    const { scope, entryType, pi, ei, ti = 0 } = variantTarget;
    if (scope === 'wholesale') {
      if (entryType === 'color') {
        if (showVariantPicker === 'color') updateWholesaleColorEntry(pi, ei, { value: val });
        else updateWholesaleColorEntry(pi, ei, { linkedSize: val });
      } else {
        if (showVariantPicker === 'size') updateWholesaleSizeEntry(pi, ei, { value: val });
        else updateWholesaleSizeEntry(pi, ei, { linkedColor: val });
      }
    } else {
      if (entryType === 'color') {
        if (showVariantPicker === 'color') updateNormalColorEntry(pi, ti, ei, { value: val });
        else updateNormalColorEntry(pi, ti, ei, { linkedSize: val });
      } else {
        if (showVariantPicker === 'size') updateNormalSizeEntry(pi, ti, ei, { value: val });
        else updateNormalSizeEntry(pi, ti, ei, { linkedColor: val });
      }
    }
    setShowVariantPicker(null);
    setShowCustomVariant(false);
    setCustomVariantValue('');
  };

  // ── Media Upload Handlers (StudyCloud storage) ──
  const handleUploadPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = Math.max(0, 6 - images.length);
    if (remaining === 0) {
      notify('Maximum 6 photos par article.');
      return;
    }
    const list = Array.from(files).slice(0, remaining);
    setUploadingMedia(true);
    try {
      const uploaded: string[] = [];
      for (const f of list) {
        if (!f.type.startsWith('image/')) continue;
        const uploadedObj = await uploadSellerFileToR2(f, 'products');
        if (uploadedObj?.url) uploaded.push(uploadedObj.url);
      }
      if (uploaded.length > 0) {
        setImages((prev) => [...prev, ...uploaded].slice(0, 6));
        setErrors((e) => ({ ...e, images: false }));
        notify(`${uploaded.length} photo(s) ajoutée(s) !`);
      }
    } catch (err: any) {
      notify(err?.message || "Erreur lors de l'envoi des photos.");
    } finally {
      setUploadingMedia(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleUploadVideo = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      notify('Sélectionnez un fichier vidéo valide (MP4 / WebM).');
      return;
    }
    if (file.size > 35 * 1024 * 1024) {
      notify('La vidéo ne doit pas dépasser 35 Mo.');
      return;
    }
    setUploadingMedia(true);
    try {
      const duration = await getVideoDurationSeconds(file).catch(() => 0);
      if (duration > 62) {
        notify('La vidéo doit durer 60 secondes maximum.');
        return;
      }
      const uploadedObj = await uploadSellerFileToR2(file, 'videos');
      if (uploadedObj?.url) {
        setVideoUrl(uploadedObj.url);
        setClearVideoFlag(false);
        notify('Vidéo de démonstration ajoutée !');
      }
    } catch (err: any) {
      notify(err?.message || "Erreur lors de l'envoi de la vidéo.");
    } finally {
      setUploadingMedia(false);
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  };

  // ── Validate & Submit ──
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const errs: Record<string, boolean> = {};

    if (!saleMode) errs.saleMode = true;
    if (title.trim().length < 3) errs.title = true;
    if (description.trim().length < 10) errs.description = true;
    if (!category) errs.category = true;
    if (images.length < 1) errs.images = true;

    const parsedPrice = Number(priceStr || 0);
    const parsedPromo = Number(promoPriceStr || 0);
    if (!isWholesaleOnly && !diffPrices) {
      if (!parsedPrice || parsedPrice <= 0) errs.price = true;
      if (promoPriceStr && (parsedPromo <= 0 || parsedPromo >= parsedPrice)) errs.promo = true;
    }

    if (hasNormal) {
      if (normalUnits.length === 0) errs.normalUnits = true;
      if (diffPrices) {
        const hasValidNormalTier = normalParams.some((np) => np.normal_tiers.some((t) => Number(t.price) > 0));
        if (!hasValidNormalTier) errs.normalTiers = true;
      }
    }

    if (hasWholesale) {
      if (wholesaleUnits.length === 0 || wholesaleParams.length === 0) errs.units = true;
      wholesaleParams.forEach((wp, pi) => {
        if (!wp.min_order || Number(wp.min_order) < 1) errs[`min_order_${pi}`] = true;
        const validTiers = wp.tiers.filter((t) => Number(t.from) > 0 && Number(t.price) > 0);
        if (validTiers.length === 0) errs[`tiers_${pi}`] = true;
        for (let ti = 0; ti < wp.tiers.length; ti++) {
          const t = wp.tiers[ti];
          if (t.to && Number(t.to) <= Number(t.from)) errs[`tiers_${pi}`] = true;
          if (ti > 0 && Number(t.price) > 0 && Number(wp.tiers[ti - 1].price) > 0 && Number(t.price) >= Number(wp.tiers[ti - 1].price)) {
            errs[`tiers_${pi}`] = true;
          }
        }
      });
    }

    if (Object.keys(errs).length > 0) {
      const missing: string[] = [];
      if (errs.saleMode) missing.push('Type de publication');
      if (errs.title) missing.push("Nom de l'article (3 car. min.)");
      if (errs.description) missing.push('Description détaillée (10 car. min.)');
      if (errs.price) missing.push('Prix de vente');
      if (errs.promo) missing.push('Prix promo (doit être inférieur au prix de vente)');
      if (errs.category) missing.push('Catégorie officielle');
      if (errs.images) missing.push('Au moins 1 photo du produit');
      if (errs.normalUnits) missing.push('Unité(s) de vente au détail');
      if (errs.normalTiers) missing.push('Prix des paliers au détail');
      if (errs.units) missing.push('Unité(s) de vente en gros');
      if (Object.keys(errs).some((k) => k.startsWith('min_order_'))) missing.push('Commande minimum en gros');
      if (Object.keys(errs).some((k) => k.startsWith('tiers_'))) missing.push('Paliers de prix en gros valides & dégressifs');
      setErrors(errs);
      setValidationErrorsList(missing);
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      notify(
        missing.length > 0
          ? `Champs obligatoires à compléter : ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ` (+${missing.length - 3})` : ''}.`
          : 'Veuillez compléter les champs obligatoires marqués en rouge.'
      );
      return;
    }
    setValidationErrorsList([]);

    // Build unit_pricing payload (exact DKD-MARKET structure)
    const unitPricingPayload: DkdUnitPricingParam[] = hasNormal
      ? normalParams
          .map((np) => ({
            unit: np.unit.name,
            unit_abbr: np.unit.abbr,
            tiers: np.normal_tiers
              .map((t) => {
                const effectivePrice = !diffPrices ? effectiveRetailPriceNum : Math.round(Number(t.price || 0));
                const colors = t.colorEnabled ? t.colorEntries.filter((c) => c.value.trim()) : [];
                const sizes = t.sizeEnabled ? t.sizeEntries.filter((s) => s.value.trim()) : [];
                const colorStr = colors
                  .map((c) => (c.linkedSize ? `${c.value.trim()} (${c.linkedSize.trim()})` : c.value.trim()))
                  .join(', ');
                const sizeStr = sizes
                  .map((s) => (s.linkedColor ? `${s.value.trim()} (${s.linkedColor.trim()})` : s.value.trim()))
                  .join(', ');
                return {
                  qty: Math.max(1, parseInt(t.qty || '1', 10) || 1),
                  price: effectivePrice,
                  ...(colorStr ? { color: colorStr } : {}),
                  ...(sizeStr ? { size: sizeStr } : {}),
                  ...(colors.length > 0 ? { colors } : {}),
                  ...(sizes.length > 0 ? { sizes } : {}),
                };
              })
              .filter((t) => t.price > 0),
          }))
          .filter((np) => np.tiers.length > 0)
      : [];

    // Build wholesale_params payload (exact DKD-MARKET structure)
    const wholesaleParamsPayload: DkdWholesaleParam[] = hasWholesale
      ? wholesaleParams
          .map((wp) => {
            const colors = wp.colorEnabled ? wp.colorEntries.filter((c) => c.value.trim()) : [];
            const sizes = wp.sizeEnabled ? wp.sizeEntries.filter((s) => s.value.trim()) : [];
            const colorStr = colors
              .map((c) => (c.linkedSize ? `${c.value.trim()} (${c.linkedSize.trim()})` : c.value.trim()))
              .join(', ');
            const sizeStr = sizes
              .map((s) => (s.linkedColor ? `${s.value.trim()} (${s.linkedColor.trim()})` : s.value.trim()))
              .join(', ');
            const tiers = wp.tiers
              .map((t) => ({
                from: Math.max(1, parseInt(t.from || wp.min_order || '1', 10) || 1),
                to: t.to.trim() ? Math.max(1, parseInt(t.to, 10) || 0) : null,
                price: Math.max(0, Math.round(Number(t.price || 0))),
              }))
              .filter((t) => t.price > 0);
            return {
              unit: wp.unit.name,
              unit_abbr: wp.unit.abbr,
              min_order: Math.max(1, parseInt(wp.min_order || '1', 10) || tiers[0]?.from || 1),
              ...(colorStr ? { color: colorStr } : {}),
              ...(sizeStr ? { size: sizeStr } : {}),
              ...(colors.length > 0 ? { colors } : {}),
              ...(sizes.length > 0 ? { sizes } : {}),
              tiers,
            };
          })
          .filter((wp) => wp.tiers.length > 0)
      : [];

    const allUnitNames = Array.from(
      new Set([
        ...(hasNormal ? normalUnits.map((u) => u.name) : []),
        ...(hasWholesale ? wholesaleUnits.map((u) => u.name) : []),
      ])
    );

    const payloadPrice = isWholesaleOnly
      ? wholesaleParamsPayload[0]?.tiers?.[0]?.price || 0
      : diffPrices
      ? unitPricingPayload[0]?.tiers?.[0]?.price || parsedPrice || 0
      : parsedPrice;

    const payloadPromo = !isWholesaleOnly && !diffPrices && parsedPromo > 0 && parsedPromo < parsedPrice ? parsedPromo : 0;

    // Éviter qu'un produit en gros publié avec le stock par défaut (10) soit bloqué par un min_order > 10
    const rawStockNum = Math.max(0, parseInt(stockStr || '10', 10) || 0);
    const maxWholesaleMinReq = hasWholesale
      ? wholesaleParamsPayload.reduce((mx, wp) => Math.max(mx, Number(wp.min_order || wp.tiers?.[0]?.from || 1)), 1)
      : 1;
    const effectiveStockToSave =
      hasWholesale && rawStockNum > 0 && rawStockNum < maxWholesaleMinReq ? maxWholesaleMinReq : rawStockNum;

    setSaving(true);
    try {
      await SellerCenterAPI.saveProduct({
        id: editingProduct?.id,
        title: title.trim(),
        description: description.trim(),
        price: payloadPrice,
        promo_price: payloadPromo,
        currency,
        category: category || selectedCategories[0] || '',
        subcategory: subcategory.trim() || (selectedCategories[1] || ''),
        categories: selectedCategories.length > 0 ? selectedCategories.slice(0, 3) : [category].filter(Boolean),
        shop_category_id: shopCategoryId,
        images,
        video_url: videoUrl,
        clear_video: clearVideoFlag,
        stock_qty: effectiveStockToSave,
        low_stock_threshold: Math.max(1, parseInt(lowStockThreshold || '5', 10) || 5),
        cost_price: Math.max(0, Math.round(Number(costPriceStr || 0))),
        extra_fees: Math.max(0, Math.round(Number(extraFeesStr || 0))),
        sale_mode: saleMode,
        diff_prices: diffPrices,
        unit: allUnitNames[0] || 'Pièce',
        units: allUnitNames,
        unit_pricing: unitPricingPayload,
        wholesale_params: wholesaleParamsPayload,
        product_label: productLabel,
        wholesale_price: wholesaleParamsPayload[0]?.tiers?.[0]?.price || 0,
        min_order_qty: isWholesaleOnly ? wholesaleParamsPayload[0]?.min_order || 1 : 1,
        tiered_pricing:
          wholesaleParamsPayload[0]?.tiers?.map((t) => ({ min_qty: Math.max(2, t.from), unit_price: t.price })) || [],
        sku: sku.trim(),
        brand: brand.trim(),
        condition_state: conditionState,
        warranty: warranty.trim(),
        prep_delay: prepDelay,
        origin_type: originType,
        origin_country: originCountry.trim() || "Côte d'Ivoire",
        visibility,
        status,
        scheduled_publish_at: status === 'scheduled' ? scheduledPublishAt : '',
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        keywords: keywords.trim(),
        dimensions,
        custom_specs: customSpecs.filter((s) => s.key.trim() && s.value.trim()),
      });

      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(
        editingProduct
          ? 'Article mis à jour avec succès sur StudyMarket !'
          : effectiveStockToSave > rawStockNum
          ? `Article publié ! Stock ajusté automatiquement à ${effectiveStockToSave} pour couvrir la commande minimum en gros.`
          : 'Article publié en direct sur StudyMarket !'
      );
      onSaved();
      onClose();
    } catch (err: any) {
      notify(err?.message || "Erreur lors de l'enregistrement de l'article.");
    } finally {
      setSaving(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const surfaceBg = isDark ? 'bg-[#0D1117] text-slate-100' : 'bg-[#F8FAFC] text-stone-900';
  const cardBg = isDark ? 'bg-[#161B26] border-slate-800' : 'bg-white border-stone-200';
  const subText = isDark ? 'text-slate-400' : 'text-stone-500';
  const inputBase = `w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition ${
    isDark
      ? 'bg-[#0F1520] border-slate-700 text-white placeholder-slate-500 focus:border-[#FF6B00]'
      : 'bg-white border-stone-300 text-stone-900 placeholder-stone-400 focus:border-[#FF6B00]'
  }`;

  const promoPct =
    Number(priceStr) > 0 && Number(promoPriceStr) > 0 && Number(promoPriceStr) < Number(priceStr)
      ? Math.round(((Number(priceStr) - Number(promoPriceStr)) / Number(priceStr)) * 100)
      : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[100050] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn"
      style={{
        paddingTop: 'max(0px, env(safe-area-inset-top))',
        paddingBottom: 'var(--sc-kb-h, 0px)',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          maxHeight: 'calc(var(--sc-vv-h, 96dvh) - env(safe-area-inset-top, 0px))',
        }}
        className={`w-full sm:max-w-3xl h-[96dvh] sm:h-[92dvh] rounded-t-3xl sm:rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${surfaceBg} ${
          isDark ? 'border-slate-800' : 'border-stone-200'
        }`}
      >
        {/* ══ HEADER FIXE (DKD-MARKET + Guide ? clignotant) ══ */}
        <div
          className={`shrink-0 px-4 sm:px-5 py-3.5 border-b flex items-center gap-3 ${
            isDark ? 'bg-[#111725] border-slate-800' : 'bg-white border-stone-200'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition ${
              isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-100 text-stone-700'
            }`}
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex-1 min-w-0">
            <h2 className="text-base sm:text-lg font-black truncate">
              {editingProduct ? "Modifier l'article" : 'Publier un article'}
            </h2>
            <p className={`text-[11px] truncate ${subText}`}>
              {shopName || 'Ma boutique'} · 0 % commission · Vente au détail &amp; en gros
            </p>
          </div>

          <div
            className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black border ${
              qualityScore >= 80
                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                : qualityScore >= 50
                ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
                : 'bg-slate-500/15 text-slate-400 border-slate-500/30'
            }`}
          >
            <Star className="w-3.5 h-3.5 fill-current" />
            <span>Qualité {qualityScore}/100</span>
          </div>

          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            className="w-9 h-9 rounded-full border-2 border-[#FF6B00] bg-[#FF6B00]/15 text-[#FF6B00] hover:bg-[#FF6B00] hover:text-white flex items-center justify-center cursor-pointer transition animate-pulse"
            title="Guide complet — Comment publier un article"
            aria-label="Guide complet"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
        </div>

        {/* ══ BANDEAU D'ALERTE FIXE : CHAMPS OBLIGATOIRES MANQUANTS (TOUJOURS VISIBLE AU-DESSUS DU FORMULAIRE) ══ */}
        {validationErrorsList.length > 0 && (
          <div className="shrink-0 px-4 sm:px-5 py-2.5 bg-rose-600 text-white border-b border-rose-500 flex items-start justify-between gap-2.5 text-xs shadow-md">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-200" />
              <div className="min-w-0 leading-snug">
                <span className="font-black">Champs obligatoires à compléter : </span>
                <span className="font-semibold text-rose-50">{validationErrorsList.join(' • ')}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setValidationErrorsList([])}
              className="p-0.5 rounded-lg hover:bg-white/15 text-white cursor-pointer shrink-0"
              aria-label="Fermer l'alerte"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ══ CORPS DÉFILANT ══ */}
        <form
          onSubmit={handleSubmit}
          ref={scrollBodyRef as any}
          className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6"
        >
          {/* ── SECTION 0 : TYPE DE PUBLICATION (3 MODES DKD-MARKET) ── */}
          <div
            className={`rounded-2xl border p-4 space-y-3 ${cardBg} ${
              errors.saleMode ? 'border-red-500 ring-2 ring-red-500/20' : ''
            }`}
          >
            <div>
              <div className="text-sm sm:text-[15px] font-black flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#FF6B00]" />
                <span>
                  Type de publication <span className="text-[#FF6B00]">*</span>
                </span>
              </div>
              <p className={`text-xs mt-0.5 ${subText}`}>
                Choisissez comment cet article sera vendu dans votre boutique StudyMarket
              </p>
              {errors.saleMode && (
                <p className="text-xs font-semibold text-red-500 mt-1">
                  Sélectionnez d&apos;abord un mode de vente pour afficher les options.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {DKD_SALE_MODE_OPTIONS.map((opt) => {
                const active = saleMode === opt.key;
                const Icon =
                  opt.key === 'normal_with_wholesale'
                    ? Layers
                    : opt.key === 'normal_only'
                    ? ShoppingCart
                    : Package;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSelectSaleMode(opt.key)}
                    className={`w-full text-left flex items-center gap-3 p-3 rounded-xl border-2 transition cursor-pointer ${
                      active
                        ? 'border-[#FF6B00] bg-[#FF6B00]/10 shadow-sm'
                        : isDark
                        ? 'border-slate-800 bg-[#0F1520] hover:border-slate-600'
                        : 'border-stone-200 bg-stone-50/70 hover:border-stone-300'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-[#FF6B00] text-white'
                          : isDark
                          ? 'bg-slate-800 text-slate-400'
                          : 'bg-stone-200/80 text-stone-600'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-extrabold text-sm leading-tight">{opt.label}</div>
                      <div className={`text-[11.5px] mt-0.5 ${subText}`}>{opt.sub}</div>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        active ? 'border-[#FF6B00] bg-[#FF6B00]' : isDark ? 'border-slate-600' : 'border-stone-300'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 text-white stroke-[3]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {saleMode !== '' && (
            <>
              {/* ── SECTION 1 : INFORMATIONS PRINCIPALES ── */}
              <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardBg}`}>
                <div className="flex items-center gap-2 text-sm font-black">
                  <Tag className="w-4 h-4 text-[#FF6B00]" />
                  <span>Informations principales</span>
                </div>

                {/* Nom de l'article */}
                <div>
                  <label className="block text-xs font-extrabold mb-1.5">
                    Nom de l&apos;article <span className="text-[#FF6B00]">*</span>
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (errors.title) setErrors((er) => ({ ...er, title: false }));
                    }}
                    placeholder="Ex : Tissu Wax Hollandais 6 yards, Calculatrice Casio fx-991EX..."
                    className={`${inputBase} ${errors.title ? 'border-red-500 ring-1 ring-red-500/30' : ''}`}
                  />
                  {errors.title && (
                    <p className="text-[11px] text-red-500 mt-1">Le nom doit contenir au moins 3 caractères.</p>
                  )}
                </div>

                {/* Description + Barre IA Fiche Produit StudyCloud */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                    <label className="text-xs font-extrabold">
                      Description détaillée <span className="text-[#FF6B00]">*</span>
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {/* Sélecteur Moyen / Puissant */}
                      <div
                        className={`inline-flex items-center rounded-lg p-0.5 border text-[10.5px] font-bold ${
                          isDark ? 'bg-[#0D1117] border-slate-700' : 'bg-stone-100 border-stone-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectAiMode('standard')}
                          className={`px-2 py-1 rounded-md cursor-pointer transition ${
                            aiMode === 'standard' ? 'bg-[#FF6B00] text-white' : subText
                          }`}
                        >
                          Moyen
                        </button>
                        <button
                          type="button"
                          disabled={!powerStatus.powerModeEnabled}
                          onClick={() => handleSelectAiMode('powerful')}
                          className={`px-2 py-1 rounded-md inline-flex items-center gap-0.5 cursor-pointer transition disabled:opacity-40 ${
                            aiMode === 'powerful' ? 'bg-violet-600 text-white' : subText
                          }`}
                        >
                          <Zap className="w-3 h-3" />
                          <span>Puissant</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(aiBusy)}
                        onClick={() => handleRunProductAi('optimize')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#FF6B00]/45 bg-[#FF6B00]/10 hover:bg-[#FF6B00]/20 text-[#FF6B00] text-[11px] font-extrabold cursor-pointer transition disabled:opacity-50"
                      >
                        {aiBusy === 'optimize' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>Générer / Optimiser IA</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(aiBusy)}
                        onClick={() => handleRunProductAi('translate_en')}
                        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition disabled:opacity-50 ${
                          isDark
                            ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-500'
                            : 'border-stone-300 bg-stone-50 text-stone-700 hover:bg-stone-100'
                        }`}
                        title="Traduire titre & description en anglais"
                      >
                        {aiBusy === 'translate_en' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Languages className="w-3.5 h-3.5" />
                        )}
                        <span>EN</span>
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      if (errors.description) setErrors((er) => ({ ...er, description: false }));
                    }}
                    placeholder="Décrivez la qualité, l'usage, les caractéristiques, les conditions de livraison..."
                    className={`${inputBase} resize-y ${errors.description ? 'border-red-500 ring-1 ring-red-500/30' : ''}`}
                  />
                  {errors.description && (
                    <p className="text-[11px] text-red-500 mt-1">
                      La description doit contenir au moins 10 caractères.
                    </p>
                  )}
                  {aiError && (
                    <p className="text-[11px] text-amber-500 mt-1 flex items-center gap-1">
                      <Coins className="w-3.5 h-3.5 shrink-0" />
                      <span>{aiError}</span>
                    </p>
                  )}
                </div>

                {/* Prix de vente + Devise */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-extrabold mb-1.5">
                      Prix de vente {!isWholesaleOnly && !diffPrices && <span className="text-[#FF6B00]">*</span>}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        disabled={isWholesaleOnly || diffPrices}
                        value={isWholesaleOnly || diffPrices ? '' : priceStr}
                        onChange={(e) => {
                          setPriceStr(e.target.value.replace(/[^0-9]/g, ''));
                          if (errors.price) setErrors((er) => ({ ...er, price: false }));
                        }}
                        placeholder={
                          isWholesaleOnly
                            ? 'Verrouillé (gros uniquement)'
                            : diffPrices
                            ? 'Verrouillé — définissez le prix par palier'
                            : 'Ex : 15000'
                        }
                        className={`${inputBase} ${
                          isWholesaleOnly || diffPrices ? 'opacity-60 cursor-not-allowed pr-9' : ''
                        } ${errors.price ? 'border-red-500 ring-1 ring-red-500/30' : ''}`}
                      />
                      {(isWholesaleOnly || diffPrices) && (
                        <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      )}
                    </div>
                    {errors.price && (
                      <p className="text-[11px] text-red-500 mt-1">Renseignez un prix de vente valide.</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">Devise</label>
                    <button
                      type="button"
                      onClick={() => setShowCurrencyModal(true)}
                      className={`${inputBase} flex items-center justify-between cursor-pointer font-bold`}
                    >
                      <span>
                        {currSymbol} ({currency})
                      </span>
                      <ChevronDown className="w-4 h-4 opacity-60" />
                    </button>
                  </div>
                </div>

                {/* Prix promo (optionnel) + aperçu vert barré */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">
                      Prix promo <span className={`font-normal ${subText}`}>(optionnel)</span>
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        disabled={isWholesaleOnly || diffPrices}
                        value={isWholesaleOnly || diffPrices ? '' : promoPriceStr}
                        onChange={(e) => {
                          setPromoPriceStr(e.target.value.replace(/[^0-9]/g, ''));
                          if (errors.promo) setErrors((er) => ({ ...er, promo: false }));
                        }}
                        placeholder={
                          isWholesaleOnly
                            ? 'Verrouillé (gros uniquement)'
                            : diffPrices
                            ? 'Verrouillé — prix par palier'
                            : 'Ex : 12000 (inférieur au prix normal)'
                        }
                        className={`${inputBase} ${
                          isWholesaleOnly || diffPrices ? 'opacity-60 cursor-not-allowed pr-9' : ''
                        } ${errors.promo ? 'border-red-500 ring-1 ring-red-500/30' : ''}`}
                      />
                      {(isWholesaleOnly || diffPrices) && (
                        <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      )}
                    </div>
                    {errors.promo && (
                      <p className="text-[11px] text-red-500 mt-1">
                        Le prix promo doit être strictement inférieur au prix de vente.
                      </p>
                    )}
                    {promoPct > 0 && !isWholesaleOnly && !diffPrices && (
                      <div className="mt-1.5 flex items-center gap-2 text-xs">
                        <span className="line-through text-stone-400">
                          {Number(priceStr).toLocaleString('fr-FR')} {currSymbol}
                        </span>
                        <span className="font-extrabold text-emerald-500">
                          {Number(promoPriceStr).toLocaleString('fr-FR')} {currSymbol} (-{promoPct}%) ✓
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">Stock disponible</label>
                    <input
                      type="number"
                      min={0}
                      value={stockStr}
                      onChange={(e) => setStockStr(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="Ex : 100"
                      className={inputBase}
                    />
                    {hasWholesale && (() => {
                      const reqMin = wholesaleParams.reduce(
                        (mx, wp) => Math.max(mx, Number(wp.min_order || wp.tiers?.[0]?.from || 1)),
                        1
                      );
                      const curStock = Number(stockStr || 0);
                      if (curStock > 0 && reqMin > curStock) {
                        return (
                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-500 font-semibold">
                            <span>Stock ({curStock}) &lt; Min. gros ({reqMin})</span>
                            <button
                              type="button"
                              onClick={() => setStockStr(String(reqMin * 5))}
                              className="px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 font-black cursor-pointer shrink-0"
                            >
                              Mettre {reqMin * 5}
                            </button>
                          </div>
                        );
                      }
                      return null;
                    })()}
                  </div>
                </div>

                {/* Coût d'achat & Frais (privés) + Marge nette 0 % commission */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">
                      Coût d&apos;achat unitaire <span className={`font-normal ${subText}`}>(privé, optionnel)</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={costPriceStr}
                      onChange={(e) => setCostPriceStr(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="Pour calculer votre bénéfice réel"
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">
                      Autres frais / emballage <span className={`font-normal ${subText}`}>(privé, optionnel)</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={extraFeesStr}
                      onChange={(e) => setExtraFeesStr(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="Ex : 500"
                      className={inputBase}
                    />
                  </div>
                </div>
                {netMarginPreview && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 border ${
                      netMarginPreview.net >= 0
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
                        : 'bg-red-500/10 border-red-500/30 text-red-500'
                    }`}
                  >
                    <span className="font-bold">Bénéfice net estimé par unité (0 % commission) :</span>
                    <span className="font-black">
                      {formatFcfa(netMarginPreview.net)} ({netMarginPreview.pct}%)
                    </span>
                  </div>
                )}

                {/* Catégorie officielle StudyMarket + Rayon Boutique + Étiquette (Label) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-extrabold">
                        Catégories StudyMarket <span className="text-[#FF6B00]">*</span>
                      </label>
                      <span className={`text-[10.5px] font-bold ${selectedCategories.length >= 3 ? 'text-[#FF6B00]' : subText}`}>
                        {selectedCategories.length}/3 max
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCategorySearch('');
                        setShowCategoryModal(true);
                        if (errors.category) setErrors((er) => ({ ...er, category: false }));
                      }}
                      className={`${inputBase} flex items-center justify-between gap-2 cursor-pointer text-left ${
                        errors.category ? 'border-red-500 ring-1 ring-red-500/30' : ''
                      }`}
                    >
                      <span className={selectedCategories.length > 0 || category ? 'font-bold truncate' : subText}>
                        {selectedCategories.length > 0
                          ? selectedCategories.join(' • ')
                          : selectedOfficialCat
                          ? selectedOfficialCat.name
                          : category || 'Choisir jusqu’à 3 catégories...'}
                      </span>
                      <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                    </button>
                    {selectedCategories.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {selectedCategories.map((catLabel, idx) => (
                          <span
                            key={catLabel}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                              idx === 0
                                ? 'bg-[#FF6B00]/15 text-[#FF6B00] border border-[#FF6B00]/30'
                                : isDark
                                ? 'bg-slate-800 text-slate-200 border border-slate-700'
                                : 'bg-stone-100 text-stone-800 border border-stone-200'
                            }`}
                          >
                            <span>{idx === 0 ? '1. ' : `${idx + 1}. `}{catLabel}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const next = selectedCategories.filter((x) => x !== catLabel);
                                setSelectedCategories(next);
                                const primary = next[0] || '';
                                const matchedUniv = officialCats.find(
                                  (c) =>
                                    c.name.toLowerCase() === primary.toLowerCase() ||
                                    (c.subcategories || []).some((s) => s.toLowerCase() === primary.toLowerCase())
                                );
                                setCategory(matchedUniv ? matchedUniv.name : primary);
                                setSubcategory(
                                  next.find((x) => !officialCats.some((c) => c.name.toLowerCase() === x.toLowerCase())) || ''
                                );
                              }}
                              className="hover:text-red-500 cursor-pointer"
                              aria-label="Retirer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    {errors.category && (
                      <p className="text-[11px] text-red-500 mt-1">Veuillez sélectionner entre 1 et 3 catégories.</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">
                      Étiquette / Badge <span className={`font-normal ${subText}`}>(optionnel)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowLabelModal(true)}
                      className={`${inputBase} flex items-center justify-between cursor-pointer text-left`}
                    >
                      <span className={productLabel ? 'font-bold text-[#FF6B00]' : subText}>
                        {productLabel || 'Aucune étiquette (Nouveau, Bio, Top Vente...)'}
                      </span>
                      <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                    </button>
                  </div>
                </div>

                {/* Sous-catégorie & Rayon personnel de la boutique */}
                {(selectedOfficialCat?.subcategories?.length || shopCategories.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selectedOfficialCat && selectedOfficialCat.subcategories.length > 0 && (
                      <div>
                        <label className="block text-xs font-extrabold mb-1.5">
                          Sous-catégorie <span className={`font-normal ${subText}`}>(optionnel)</span>
                        </label>
                        <select
                          value={subcategory}
                          onChange={(e) => setSubcategory(e.target.value)}
                          className={inputBase}
                        >
                          <option value="">-- Toutes sous-catégories --</option>
                          {selectedOfficialCat.subcategories.map((sub) => (
                            <option key={sub} value={sub}>
                              {sub}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {shopCategories.length > 0 && (
                      <div>
                        <label className="text-xs font-extrabold mb-1.5 flex items-center gap-1">
                          <FolderPlus className="w-3.5 h-3.5 text-[#FF6B00]" />
                          <span>Rayon dans MA boutique (optionnel)</span>
                        </label>
                        <select
                          value={shopCategoryId}
                          onChange={(e) => setShopCategoryId(e.target.value)}
                          className={inputBase}
                        >
                          <option value="">-- Aucun rayon spécifique --</option>
                          {shopCategories.map((sc) => (
                            <option key={sc.id} value={sc.id}>
                              {sc.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* ── SECTION 2 : POUR LA VENTE À L'UNITÉ (EXACT DKD-MARKET) ── */}
              {hasNormal && (
                <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardBg}`}>
                  <div
                    className={`rounded-xl px-3.5 py-2.5 border-l-4 border-[#FF6B00] flex items-center gap-2.5 ${
                      isDark ? 'bg-[#0F1520]' : 'bg-orange-50/70'
                    }`}
                  >
                    <ShoppingCart className="w-4 h-4 text-[#FF6B00] shrink-0" />
                    <div>
                      <div className="text-sm font-black">Pour la vente à l&apos;unité</div>
                      <div className={`text-[11px] ${subText}`}>
                        Unités de vente, paliers détail et variantes Couleur / Taille
                      </div>
                    </div>
                  </div>

                  {/* Sélecteur multi-unités détail */}
                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">
                      Unité(s) de vente à l&apos;unité <span className="text-[#FF6B00]">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setTempSelectedUnits(normalUnits);
                        setUnitModalTarget('normal');
                        setUnitModalView('list');
                        setUnitSearch('');
                        setShowUnitModal(true);
                      }}
                      className={`w-full rounded-xl border-2 px-3.5 py-2.5 text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                        errors.normalUnits
                          ? 'border-red-500'
                          : normalUnits.length > 0
                          ? 'border-[#FF6B00]/60'
                          : isDark
                          ? 'border-slate-700'
                          : 'border-stone-300'
                      } ${isDark ? 'bg-[#0F1520]' : 'bg-white'}`}
                    >
                      {normalUnits.length === 0 ? (
                        <span className={`text-sm ${subText}`}>Choisir les unités de vente...</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5 flex-1">
                          {normalUnits.map((u, idx) => (
                            <span
                              key={u.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FF6B00]/15 text-xs font-bold"
                            >
                              <span className="w-4 h-4 rounded-full bg-[#FF6B00] text-white text-[10px] font-black inline-flex items-center justify-center">
                                {idx + 1}
                              </span>
                              <span>{u.name}</span>
                              <span className={`text-[10px] ${subText}`}>({u.abbr})</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <ChevronDown className="w-4 h-4 text-[#FF6B00] shrink-0" />
                    </button>
                  </div>

                  {/* Switch "Appliquer des prix différents" (exact DKD-MARKET) */}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !diffPrices;
                      setDiffPrices(next);
                      if (next) {
                        setPriceStr('');
                        setPromoPriceStr('');
                      }
                    }}
                    className={`w-full rounded-xl border px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer transition ${
                      diffPrices
                        ? 'border-[#FF6B00] bg-[#FF6B00]/10'
                        : isDark
                        ? 'border-slate-700 bg-[#0F1520]'
                        : 'border-stone-200 bg-stone-50'
                    }`}
                  >
                    <div className="text-left">
                      <div className="text-xs sm:text-sm font-extrabold">
                        {diffPrices ? 'Prix différents par palier (activé)' : 'Appliquer des prix différents'}
                      </div>
                      <div className={`text-[11px] ${subText}`}>
                        {diffPrices
                          ? 'Définissez un prix indépendant par quantité ou par unité ci-dessous'
                          : 'Activez pour proposer plusieurs tarifs selon la quantité ou l’unité'}
                      </div>
                    </div>
                    <div
                      className={`w-11 h-6 rounded-full p-0.5 transition shrink-0 ${
                        diffPrices ? 'bg-[#FF6B00]' : isDark ? 'bg-slate-700' : 'bg-stone-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          diffPrices ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </div>
                  </button>

                  {errors.normalTiers && (
                    <p className="text-xs font-semibold text-red-500">
                      Définissez au moins un prix valide dans vos paliers à l&apos;unité.
                    </p>
                  )}

                  {/* Cartes par unité détail */}
                  <div className="space-y-3">
                    {normalParams.map((np, pi) => {
                      const isSizeLocked = np.unit.name.toLowerCase().includes('taille');
                      return (
                        <div
                          key={`${np.unit.id}-${pi}`}
                          className={`rounded-2xl border-2 border-[#FF6B00]/35 p-3.5 space-y-3 ${
                            isDark ? 'bg-[#0F1520]' : 'bg-orange-50/20'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-[#FF6B00] text-white text-xs font-black flex items-center justify-center shrink-0">
                              {pi + 1}
                            </span>
                            <span className="font-black text-sm text-[#FF6B00]">
                              Unité — {np.unit.name}
                            </span>
                            <span className={`text-xs ${subText}`}>({np.unit.abbr})</span>
                            {promoPct > 0 && !diffPrices && (
                              <span className="ml-auto px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-black">
                                Promo appliquée ✓
                              </span>
                            )}
                          </div>

                          {np.normal_tiers.map((tier, ti) => (
                            <div
                              key={ti}
                              className={`rounded-xl border p-3 space-y-2.5 ${
                                isDark ? 'bg-[#161B26] border-slate-800' : 'bg-white border-stone-200'
                              }`}
                            >
                              <div className="grid grid-cols-12 gap-2 items-end">
                                <div className="col-span-4">
                                  <label className={`block text-[11px] font-bold mb-1 ${subText}`}>
                                    Quantité ({np.unit.abbr})
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    value={tier.qty}
                                    onChange={(e) => updateNormalTierField(pi, ti, 'qty', e.target.value)}
                                    className={`${inputBase} text-center font-extrabold`}
                                  />
                                </div>
                                <div className={np.normal_tiers.length > 1 ? 'col-span-6' : 'col-span-8'}>
                                  <label className={`block text-[11px] font-bold mb-1 ${subText}`}>
                                    Prix ({currSymbol})
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    disabled={!diffPrices}
                                    value={tier.price}
                                    onChange={(e) => updateNormalTierField(pi, ti, 'price', e.target.value)}
                                    placeholder={!diffPrices ? 'Synchronisé au prix principal' : 'Ex : 5000'}
                                    className={`${inputBase} font-extrabold ${!diffPrices ? 'opacity-70 cursor-not-allowed' : ''}`}
                                  />
                                </div>
                                {np.normal_tiers.length > 1 && (
                                  <div className="col-span-2 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => removeNormalTier(pi, ti)}
                                      className="h-10 w-10 rounded-xl border border-red-500/40 bg-red-500/10 text-red-500 hover:bg-red-500/20 flex items-center justify-center cursor-pointer"
                                      title="Supprimer ce palier"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Boutons variantes 🎨 Couleur + 📐 Taille */}
                              <div className="grid grid-cols-2 gap-2 pt-1">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateNormalTierProps(pi, ti, {
                                        colorEnabled: !tier.colorEnabled,
                                        colorEntries: !tier.colorEnabled ? [{ value: '', linkedSize: '' }] : [],
                                      })
                                    }
                                    className={`flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
                                      tier.colorEnabled
                                        ? 'border-[#FF6B00] bg-[#FF6B00]/15 text-[#FF6B00]'
                                        : isDark
                                        ? 'border-slate-700 text-slate-400'
                                        : 'border-stone-200 text-stone-600'
                                    }`}
                                  >
                                    <Palette className="w-3.5 h-3.5 shrink-0" />
                                    <span>Couleur</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => addNormalColorEntry(pi, ti)}
                                    className="w-7 h-7 rounded-lg border border-[#FF6B00]/50 bg-[#FF6B00]/10 text-[#FF6B00] flex items-center justify-center cursor-pointer hover:bg-[#FF6B00]/20"
                                    title="Ajouter une couleur"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isSizeLocked}
                                    onClick={() =>
                                      updateNormalTierProps(pi, ti, {
                                        sizeEnabled: !tier.sizeEnabled,
                                        sizeEntries: !tier.sizeEnabled ? [{ value: '', linkedColor: '' }] : [],
                                      })
                                    }
                                    className={`flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
                                      tier.sizeEnabled
                                        ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                                        : isDark
                                        ? 'border-slate-700 text-slate-400'
                                        : 'border-stone-200 text-stone-600'
                                    }`}
                                  >
                                    <Ruler className="w-3.5 h-3.5 shrink-0" />
                                    <span>Taille{isSizeLocked ? ' (bloqué)' : ''}</span>
                                  </button>
                                  {!isSizeLocked && (
                                    <button
                                      type="button"
                                      onClick={() => addNormalSizeEntry(pi, ti)}
                                      className="w-7 h-7 rounded-lg border border-blue-500/50 bg-blue-500/10 text-blue-500 flex items-center justify-center cursor-pointer hover:bg-blue-500/20"
                                      title="Ajouter une taille"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Liste des ColorEntries (avec lien taille) */}
                              {tier.colorEnabled &&
                                tier.colorEntries.map((entry, ei) => (
                                  <div
                                    key={`nc-${ei}`}
                                    className="flex items-center gap-1.5 rounded-xl border border-[#FF6B00]/40 px-2.5 py-1.5"
                                  >
                                    <span
                                      className="w-5 h-5 rounded-full border border-stone-400/50 shrink-0"
                                      style={{ backgroundColor: findColorHex(entry.value) }}
                                    />
                                    <input
                                      type="text"
                                      value={entry.value}
                                      onChange={(e) => updateNormalColorEntry(pi, ti, ei, { value: e.target.value })}
                                      placeholder="Couleur (ex : Noir, Rouge)..."
                                      className="flex-1 min-w-0 bg-transparent text-xs font-semibold outline-none"
                                    />
                                    {entry.linkedSize && (
                                      <button
                                        type="button"
                                        onClick={() => openVariantPicker('size', 'color', 'normal', pi, ei, ti)}
                                        className="px-2 py-0.5 rounded-md bg-blue-500/15 border border-blue-500/40 text-blue-500 text-[10px] font-black cursor-pointer shrink-0"
                                        title="Taille liée"
                                      >
                                        📐 {entry.linkedSize}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openVariantPicker('color', 'color', 'normal', pi, ei, ti)}
                                      className="w-7 h-7 rounded-lg bg-[#FF6B00]/15 border border-[#FF6B00]/40 text-[#FF6B00] flex items-center justify-center cursor-pointer shrink-0"
                                      title="Choisir dans la palette de 51 couleurs"
                                    >
                                      <Palette className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openVariantPicker('size', 'color', 'normal', pi, ei, ti)}
                                      className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-500 flex items-center justify-center cursor-pointer shrink-0"
                                      title="Lier une taille à cette couleur"
                                    >
                                      <Ruler className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeNormalColorEntry(pi, ti, ei)}
                                      className="p-1 text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}

                              {/* Liste des SizeEntries (avec lien couleur) */}
                              {tier.sizeEnabled &&
                                !isSizeLocked &&
                                tier.sizeEntries.map((entry, ei) => (
                                  <div
                                    key={`ns-${ei}`}
                                    className="flex items-center gap-1.5 rounded-xl border border-blue-500/40 px-2.5 py-1.5"
                                  >
                                    <Ruler className="w-4 h-4 text-blue-500 shrink-0" />
                                    <input
                                      type="text"
                                      value={entry.value}
                                      onChange={(e) => updateNormalSizeEntry(pi, ti, ei, { value: e.target.value })}
                                      placeholder="Taille / Pointure (ex : M, XL, 42)..."
                                      className="flex-1 min-w-0 bg-transparent text-xs font-semibold outline-none"
                                    />
                                    {entry.linkedColor && (
                                      <button
                                        type="button"
                                        onClick={() => openVariantPicker('color', 'size', 'normal', pi, ei, ti)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FF6B00]/15 border border-[#FF6B00]/40 text-[#FF6B00] text-[10px] font-black cursor-pointer shrink-0"
                                        title="Couleur liée"
                                      >
                                        <span
                                          className="w-2.5 h-2.5 rounded-full"
                                          style={{ backgroundColor: findColorHex(entry.linkedColor) }}
                                        />
                                        <span>{entry.linkedColor}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openVariantPicker('size', 'size', 'normal', pi, ei, ti)}
                                      className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-500 flex items-center justify-center cursor-pointer shrink-0"
                                      title="Choisir une taille"
                                    >
                                      <Ruler className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openVariantPicker('color', 'size', 'normal', pi, ei, ti)}
                                      className="w-7 h-7 rounded-lg bg-[#FF6B00]/15 border border-[#FF6B00]/40 text-[#FF6B00] flex items-center justify-center cursor-pointer shrink-0"
                                      title="Lier une couleur à cette taille"
                                    >
                                      <Palette className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeNormalSizeEntry(pi, ti, ei)}
                                      className="p-1 text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                            </div>
                          ))}

                          {diffPrices && (
                            <button
                              type="button"
                              onClick={() => addNormalTier(pi)}
                              className="w-full py-2 rounded-xl border border-dashed border-[#FF6B00]/55 bg-[#FF6B00]/8 hover:bg-[#FF6B00]/15 text-[#FF6B00] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition"
                            >
                              <Plus className="w-4 h-4" />
                              <span>Ajouter un palier ({np.unit.name})</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── SECTION 3 : PHOTOS & VIDÉO ── */}
              <div className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${cardBg}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-black">
                    <Camera className="w-4 h-4 text-[#FF6B00]" />
                    <span>
                      Photos &amp; Vidéo <span className="text-[#FF6B00]">*</span>
                    </span>
                  </div>
                  <span
                    className={`text-xs font-extrabold ${
                      errors.images
                        ? 'text-red-500'
                        : images.length >= 3
                        ? 'text-emerald-500'
                        : images.length >= 1
                        ? 'text-amber-500'
                        : subText
                    }`}
                  >
                    {images.length}/6 photos {images.length >= 3 ? '✓ Optimal' : '(min. 1 · 3+ conseillées)'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  {/* Grille Photos (3/4) */}
                  <div className="sm:col-span-3">
                    <div className="flex flex-wrap gap-2.5">
                      {images.map((uri, idx) => (
                        <div
                          key={`${uri}-${idx}`}
                          className={`relative w-20 h-20 rounded-xl overflow-hidden border-2 ${
                            idx === 0 ? 'border-[#FF6B00]' : isDark ? 'border-slate-700' : 'border-stone-200'
                          }`}
                        >
                          <img src={uri} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                          {idx === 0 && (
                            <span className="absolute bottom-0 inset-x-0 bg-[#FF6B00]/90 text-white text-[9px] font-black text-center py-0.5">
                              Principale
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setImages((prev) => prev.filter((_, j) => j !== idx))}
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer hover:bg-red-600"
                            title="Retirer cette photo"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}

                      {images.length < 6 && (
                        <button
                          type="button"
                          disabled={uploadingMedia}
                          onClick={() => photoInputRef.current?.click()}
                          className={`w-20 h-20 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                            errors.images
                              ? 'border-red-500 bg-red-500/10 text-red-500'
                              : 'border-[#FF6B00]/50 hover:bg-[#FF6B00]/10 text-[#FF6B00]'
                          }`}
                        >
                          {uploadingMedia ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            <>
                              <Camera className="w-5 h-5" />
                              <span className="text-[10px] font-extrabold">Photo</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => handleUploadPhotos(e.target.files)}
                    />
                  </div>

                  {/* Colonne Vidéo (1/4) */}
                  <div className="sm:col-span-1">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-bold">
                        Vidéo <span className={`font-normal ${subText}`}>(facultatif)</span>
                      </span>
                      <span className={`text-[10px] ${subText}`}>max 60s</span>
                    </div>
                    <div
                      className={`relative h-20 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1 overflow-hidden ${
                        videoUrl
                          ? 'border-[#FF6B00] bg-[#FF6B00]/10'
                          : isDark
                          ? 'border-slate-700 bg-[#0F1520]'
                          : 'border-stone-300 bg-stone-50'
                      }`}
                    >
                      {videoUrl ? (
                        <>
                          <Video className="w-6 h-6 text-[#FF6B00]" />
                          <span className="text-[10px] font-extrabold text-[#FF6B00]">Vidéo ajoutée ✓</span>
                          <button
                            type="button"
                            onClick={() => {
                              setVideoUrl('');
                              setClearVideoFlag(true);
                            }}
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center cursor-pointer"
                            title="Supprimer la vidéo"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={uploadingMedia}
                          onClick={() => videoInputRef.current?.click()}
                          className="w-full h-full flex flex-col items-center justify-center gap-1 cursor-pointer hover:bg-[#FF6B00]/10 transition"
                        >
                          <Video className={`w-6 h-6 ${subText}`} />
                          <span className={`text-[10px] font-bold ${subText}`}>Ajouter vidéo</span>
                        </button>
                      )}
                    </div>
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      className="hidden"
                      onChange={(e) => handleUploadVideo(e.target.files)}
                    />
                  </div>
                </div>
                {errors.images && (
                  <p className="text-xs font-semibold text-red-500">Ajoutez au moins une photo de votre article.</p>
                )}
              </div>

              {/* ── SECTION 4 : POUR LA VENTE EN GROS (EXACT DKD-MARKET) ── */}
              {hasWholesale && (
                <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardBg}`}>
                  <div
                    className={`rounded-xl px-3.5 py-2.5 border-l-4 border-[#FF6B00] flex items-center gap-2.5 ${
                      isDark ? 'bg-[#0F1520]' : 'bg-orange-50/70'
                    }`}
                  >
                    <Package className="w-4 h-4 text-[#FF6B00] shrink-0" />
                    <div>
                      <div className="text-sm font-black">Pour la vente en gros</div>
                      <div className={`text-[11px] ${subText}`}>
                        Commandes en grande quantité · jusqu&apos;à 5 paliers dégressifs par unité
                      </div>
                    </div>
                  </div>

                  {/* Sélecteur multi-unités gros */}
                  <div>
                    <label className="block text-xs font-extrabold mb-1.5">
                      Unité(s) en gros <span className="text-[#FF6B00]">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setTempSelectedUnits(wholesaleUnits);
                        setUnitModalTarget('wholesale');
                        setUnitModalView('list');
                        setUnitSearch('');
                        setShowUnitModal(true);
                        if (errors.units) setErrors((er) => ({ ...er, units: false }));
                      }}
                      className={`w-full rounded-xl border-2 px-3.5 py-2.5 text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                        errors.units
                          ? 'border-red-500'
                          : wholesaleUnits.length > 0
                          ? 'border-[#FF6B00]/60'
                          : isDark
                          ? 'border-slate-700'
                          : 'border-stone-300'
                      } ${isDark ? 'bg-[#0F1520]' : 'bg-white'}`}
                    >
                      {wholesaleUnits.length === 0 ? (
                        <span className={`text-sm ${errors.units ? 'text-red-500 font-semibold' : subText}`}>
                          Choisir les unités en gros (Carton, Sac, Douzaine, Lot...)
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5 flex-1">
                          {wholesaleUnits.map((u, idx) => (
                            <span
                              key={u.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FF6B00]/15 text-xs font-bold"
                            >
                              <span className="w-4 h-4 rounded-full bg-[#FF6B00] text-white text-[10px] font-black inline-flex items-center justify-center">
                                {idx + 1}
                              </span>
                              <span>{u.name}</span>
                              <span className={`text-[10px] ${subText}`}>({u.abbr})</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <ChevronDown className="w-4 h-4 text-[#FF6B00] shrink-0" />
                    </button>
                    {errors.units && (
                      <p className="text-[11px] text-red-500 mt-1">
                        Choisissez au moins une unité de vente en gros.
                      </p>
                    )}
                  </div>

                  {/* Blocs par unité gros (avec Dupliquer, Commande min., Variantes, Paliers chaînés) */}
                  <div className="space-y-4">
                    {wholesaleParams.map((param, pi) => {
                      const isSizeLocked = param.unit.name.toLowerCase().includes('taille');
                      const firstIdx = wholesaleParams.findIndex((p) => p.unit.id === param.unit.id);
                      const isFirstOfUnit = pi === firstIdx;
                      return (
                        <div
                          key={`${param.unit.id}-${pi}`}
                          className={`rounded-2xl border-2 border-[#FF6B00]/45 p-3.5 sm:p-4 space-y-3.5 ${
                            isDark ? 'bg-[#0F1520]' : 'bg-orange-50/20'
                          }`}
                        >
                          {/* En-tête du bloc gros */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="w-6 h-6 rounded-full bg-[#FF6B00] text-white text-xs font-black flex items-center justify-center shrink-0">
                              {pi + 1}
                            </span>
                            <span className="font-black text-sm text-[#FF6B00]">
                              Gros — {param.unit.name}
                            </span>
                            <span className={`text-xs ${subText}`}>({param.unit.abbr})</span>
                            <div className="ml-auto flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => duplicateWholesaleParam(pi)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FF6B00]/15 border border-[#FF6B00]/45 text-[#FF6B00] hover:bg-[#FF6B00]/25 text-[11px] font-extrabold cursor-pointer transition"
                                title="Dupliquer cette unité pour définir un autre tarif par couleur/variante"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Dupliquer</span>
                              </button>
                              {!isFirstOfUnit && (
                                <button
                                  type="button"
                                  onClick={() => removeWholesaleParam(pi)}
                                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
                                  title="Supprimer ce doublon"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Commande minimum synchronisée avec Palier 1 */}
                          <div>
                            <label className="block text-xs font-extrabold mb-1">
                              Commande minimum ({param.unit.abbr}) <span className="text-[#FF6B00]">*</span>
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={param.min_order}
                              onChange={(e) => handleMinOrderChange(pi, e.target.value)}
                              placeholder={`Ex : 10 ${param.unit.name}`}
                              className={`${inputBase} ${errors[`min_order_${pi}`] ? 'border-red-500 ring-1 ring-red-500/30' : ''}`}
                            />
                          </div>

                          {/* Variantes Couleur & Taille du bloc gros */}
                          <div className="grid grid-cols-2 gap-2">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateWholesaleParam(pi, {
                                    colorEnabled: !param.colorEnabled,
                                    colorEntries: !param.colorEnabled ? [{ value: '', linkedSize: '' }] : [],
                                  })
                                }
                                className={`flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
                                  param.colorEnabled
                                    ? 'border-[#FF6B00] bg-[#FF6B00]/15 text-[#FF6B00]'
                                    : isDark
                                    ? 'border-slate-700 text-slate-400'
                                    : 'border-stone-200 text-stone-600'
                                }`}
                              >
                                <Palette className="w-3.5 h-3.5 shrink-0" />
                                <span>Couleur</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => addWholesaleColorEntry(pi)}
                                className="w-7 h-7 rounded-lg border border-[#FF6B00]/50 bg-[#FF6B00]/10 text-[#FF6B00] flex items-center justify-center cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isSizeLocked}
                                onClick={() =>
                                  updateWholesaleParam(pi, {
                                    sizeEnabled: !param.sizeEnabled,
                                    sizeEntries: !param.sizeEnabled ? [{ value: '', linkedColor: '' }] : [],
                                  })
                                }
                                className={`flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
                                  param.sizeEnabled
                                    ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                                    : isDark
                                    ? 'border-slate-700 text-slate-400'
                                    : 'border-stone-200 text-stone-600'
                                }`}
                              >
                                <Ruler className="w-3.5 h-3.5 shrink-0" />
                                <span>Taille{isSizeLocked ? ' (bloqué)' : ''}</span>
                              </button>
                              {!isSizeLocked && (
                                <button
                                  type="button"
                                  onClick={() => addWholesaleSizeEntry(pi)}
                                  className="w-7 h-7 rounded-lg border border-blue-500/50 bg-blue-500/10 text-blue-500 flex items-center justify-center cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* ColorEntries gros */}
                          {param.colorEnabled &&
                            param.colorEntries.map((entry, ei) => (
                              <div
                                key={`wc-${ei}`}
                                className="flex items-center gap-1.5 rounded-xl border border-[#FF6B00]/40 px-2.5 py-1.5"
                              >
                                <span
                                  className="w-5 h-5 rounded-full border border-stone-400/50 shrink-0"
                                  style={{ backgroundColor: findColorHex(entry.value) }}
                                />
                                <input
                                  type="text"
                                  value={entry.value}
                                  onChange={(e) => updateWholesaleColorEntry(pi, ei, { value: e.target.value })}
                                  placeholder="Couleur *"
                                  className="flex-1 min-w-0 bg-transparent text-xs font-semibold outline-none"
                                />
                                {entry.linkedSize && (
                                  <button
                                    type="button"
                                    onClick={() => openVariantPicker('size', 'color', 'wholesale', pi, ei)}
                                    className="px-2 py-0.5 rounded-md bg-blue-500/15 border border-blue-500/40 text-blue-500 text-[10px] font-black cursor-pointer shrink-0"
                                  >
                                    📐 {entry.linkedSize}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openVariantPicker('color', 'color', 'wholesale', pi, ei)}
                                  className="w-7 h-7 rounded-lg bg-[#FF6B00]/15 border border-[#FF6B00]/40 text-[#FF6B00] flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Palette className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openVariantPicker('size', 'color', 'wholesale', pi, ei)}
                                  className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-500 flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Ruler className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeWholesaleColorEntry(pi, ei)}
                                  className="p-1 text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}

                          {/* SizeEntries gros */}
                          {param.sizeEnabled &&
                            !isSizeLocked &&
                            param.sizeEntries.map((entry, ei) => (
                              <div
                                key={`ws-${ei}`}
                                className="flex items-center gap-1.5 rounded-xl border border-blue-500/40 px-2.5 py-1.5"
                              >
                                <Ruler className="w-4 h-4 text-blue-500 shrink-0" />
                                <input
                                  type="text"
                                  value={entry.value}
                                  onChange={(e) => updateWholesaleSizeEntry(pi, ei, { value: e.target.value })}
                                  placeholder="Taille *"
                                  className="flex-1 min-w-0 bg-transparent text-xs font-semibold outline-none"
                                />
                                {entry.linkedColor && (
                                  <button
                                    type="button"
                                    onClick={() => openVariantPicker('color', 'size', 'wholesale', pi, ei)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FF6B00]/15 border border-[#FF6B00]/40 text-[#FF6B00] text-[10px] font-black cursor-pointer shrink-0"
                                  >
                                    <span
                                      className="w-2.5 h-2.5 rounded-full"
                                      style={{ backgroundColor: findColorHex(entry.linkedColor) }}
                                    />
                                    <span>{entry.linkedColor}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openVariantPicker('size', 'size', 'wholesale', pi, ei)}
                                  className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-500 flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Ruler className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openVariantPicker('color', 'size', 'wholesale', pi, ei)}
                                  className="w-7 h-7 rounded-lg bg-[#FF6B00]/15 border border-[#FF6B00]/40 text-[#FF6B00] flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Palette className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeWholesaleSizeEntry(pi, ei)}
                                  className="p-1 text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}

                          {/* En-tête Paliers de prix (max 5) */}
                          <div className="flex items-center justify-between pt-1">
                            <span
                              className={`text-xs font-extrabold ${
                                errors[`tiers_${pi}`] ? 'text-red-500' : subText
                              }`}
                            >
                              Paliers de prix ({param.tiers.length}/5){errors[`tiers_${pi}`] ? ' *' : ''}
                            </span>
                            {param.tiers.length < 5 && (
                              <button
                                type="button"
                                onClick={() => addWholesaleTier(pi)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#FF6B00]/50 bg-[#FF6B00]/15 text-[#FF6B00] hover:bg-[#FF6B00]/25 text-xs font-extrabold cursor-pointer transition"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Ajouter un palier</span>
                              </button>
                            )}
                          </div>

                          {/* Cartes Paliers chaînés (Palier 1..5) */}
                          <div className="space-y-2.5">
                            {param.tiers.map((tier, ti) => {
                              const isLast = ti === param.tiers.length - 1;
                              const fromLocked = ti > 0;
                              const fromNum = Number(tier.from);
                              const toNum = Number(tier.to);
                              const prevPrice = ti > 0 ? Number(param.tiers[ti - 1].price) : null;
                              const toErr = Boolean(tier.to && tier.from && toNum <= fromNum);
                              const priceErr = Boolean(
                                ti > 0 && tier.price && prevPrice && prevPrice > 0 && Number(tier.price) >= prevPrice
                              );

                              return (
                                <div
                                  key={ti}
                                  className={`rounded-xl border-2 p-3 space-y-2.5 ${
                                    ti === 0 ? 'border-[#FF6B00]/65' : 'border-[#FF6B00]/30'
                                  } ${isDark ? 'bg-[#161B26]' : 'bg-white'}`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="px-2.5 py-0.5 rounded-full bg-[#FF6B00]/15 text-[#FF6B00] text-xs font-black">
                                      Palier {ti + 1}
                                    </span>
                                    {param.tiers.length > 1 && isLast && (
                                      <button
                                        type="button"
                                        onClick={() => removeWholesaleTier(pi, ti)}
                                        className="p-1 text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
                                        title="Supprimer le dernier palier"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>

                                  <div className="grid grid-cols-11 gap-2 items-center">
                                    <div className="col-span-5">
                                      <label
                                        className={`block text-[11px] font-bold mb-1 ${
                                          fromLocked ? subText : 'text-[#FF6B00]'
                                        }`}
                                      >
                                        À partir de ({param.unit.abbr})
                                      </label>
                                      <input
                                        type="number"
                                        min={1}
                                        disabled={fromLocked}
                                        value={tier.from}
                                        onChange={(e) => updateWholesaleTier(pi, ti, 'from', e.target.value)}
                                        placeholder="Ex : 10"
                                        className={`${inputBase} text-center font-black ${
                                          fromLocked ? 'opacity-65 cursor-not-allowed' : ''
                                        }`}
                                      />
                                      <div className={`text-[10px] mt-0.5 ${fromLocked ? subText : 'text-[#FF6B00]'}`}>
                                        {fromLocked ? `= fin palier ${ti}` : '= commande min.'}
                                      </div>
                                    </div>

                                    <div className="col-span-1 flex justify-center pt-3">
                                      <ArrowRight className={`w-4 h-4 ${subText}`} />
                                    </div>

                                    <div className="col-span-5">
                                      <label
                                        className={`block text-[11px] font-bold mb-1 ${
                                          toErr ? 'text-red-500' : subText
                                        }`}
                                      >
                                        {isLast ? "Jusqu'à (∞)" : `Jusqu'à (${param.unit.abbr})`}
                                      </label>
                                      <input
                                        type="number"
                                        min={1}
                                        value={tier.to}
                                        onChange={(e) => updateWholesaleTier(pi, ti, 'to', e.target.value)}
                                        placeholder={isLast ? '∞ vide = illimité' : 'Ex : 49'}
                                        className={`${inputBase} text-center font-black ${
                                          toErr ? 'border-red-500 text-red-500' : ''
                                        }`}
                                      />
                                      {toErr ? (
                                        <div className="text-[10px] text-red-500 font-bold mt-0.5">
                                          ⚠ doit être &gt; {tier.from}
                                        </div>
                                      ) : (
                                        !isLast && (
                                          <div className={`text-[10px] mt-0.5 ${subText}`}>
                                            fixe le début palier {ti + 2}
                                          </div>
                                        )
                                      )}
                                    </div>
                                  </div>

                                  <div
                                    className={`pt-2 border-t ${
                                      isDark ? 'border-slate-800' : 'border-stone-100'
                                    }`}
                                  >
                                    <label
                                      className={`block text-[11px] font-bold mb-1 ${
                                        priceErr ? 'text-red-500' : subText
                                      }`}
                                    >
                                      Prix par {param.unit.name} ({currSymbol})
                                      {priceErr ? ` — doit être < ${param.tiers[ti - 1].price}` : ''}
                                    </label>
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="number"
                                        min={1}
                                        value={tier.price}
                                        onChange={(e) => updateWholesaleTier(pi, ti, 'price', e.target.value)}
                                        placeholder="Ex : 4500"
                                        className={`${inputBase} text-center font-black ${
                                          priceErr ? 'border-red-500 text-red-500' : ''
                                        }`}
                                      />
                                      <span className="text-xs font-black text-[#FF6B00] shrink-0">
                                        {currSymbol} / {param.unit.abbr}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── SECTION 5 : OPTIONS AVANCÉES STUDYCLOUD (PLIABLE) ── */}
              <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-[#FF6B00]" />
                    <span className="text-xs sm:text-sm font-black">
                      Options avancées (État, Délai, Dimensions, Brouillon / Programmé)
                    </span>
                  </div>
                  {showAdvanced ? (
                    <ChevronUp className="w-4 h-4 opacity-70" />
                  ) : (
                    <ChevronDown className="w-4 h-4 opacity-70" />
                  )}
                </button>

                {showAdvanced && (
                  <div
                    className={`px-4 sm:px-5 pb-5 pt-2 border-t space-y-4 ${
                      isDark ? 'border-slate-800' : 'border-stone-100'
                    }`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">État du produit</label>
                        <select
                          value={conditionState}
                          onChange={(e) => setConditionState(e.target.value as any)}
                          className={inputBase}
                        >
                          <option value="neuf">Neuf</option>
                          <option value="occasion">Occasion</option>
                          <option value="reconditionne">Reconditionné</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Délai de préparation</label>
                        <select value={prepDelay} onChange={(e) => setPrepDelay(e.target.value)} className={inputBase}>
                          <option value="Immédiat (2h)">Immédiat (2h)</option>
                          <option value="24h">24h</option>
                          <option value="48h">48h</option>
                          <option value="3 à 5 jours">3 à 5 jours</option>
                          <option value="Sur commande (7j)">Sur commande (7j)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Origine</label>
                        <select
                          value={originType}
                          onChange={(e) => setOriginType(e.target.value as any)}
                          className={inputBase}
                        >
                          <option value="local">Local (en stock)</option>
                          <option value="importe">Importé</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Marque</label>
                        <input
                          type="text"
                          value={brand}
                          onChange={(e) => setBrand(e.target.value)}
                          placeholder="Ex : Samsung, Casio, Wax..."
                          className={inputBase}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Garantie</label>
                        <input
                          type="text"
                          value={warranty}
                          onChange={(e) => setWarranty(e.target.value)}
                          placeholder="Ex : 6 mois, 1 an..."
                          className={inputBase}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Référence / SKU</label>
                        <input
                          type="text"
                          value={sku}
                          onChange={(e) => setSku(e.target.value)}
                          placeholder="Auto-généré si vide"
                          className={inputBase}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Statut de publication</label>
                        <select
                          value={status}
                          onChange={(e) => setStatus(e.target.value as any)}
                          className={inputBase}
                        >
                          <option value="published">Publier immédiatement</option>
                          <option value="draft">Enregistrer en brouillon</option>
                          <option value="scheduled">Programmer une date</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Visibilité</label>
                        <select
                          value={visibility}
                          onChange={(e) => setVisibility(e.target.value as any)}
                          className={inputBase}
                        >
                          <option value="public">Publique (StudyMarket)</option>
                          <option value="private">Privée (masquée)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Seuil alerte stock faible</label>
                        <input
                          type="number"
                          min={1}
                          value={lowStockThreshold}
                          onChange={(e) => setLowStockThreshold(e.target.value.replace(/[^0-9]/g, ''))}
                          className={inputBase}
                        />
                      </div>
                    </div>

                    {status === 'scheduled' && (
                      <div>
                        <label className="block text-xs font-bold mb-1">Date &amp; heure de mise en ligne</label>
                        <input
                          type="datetime-local"
                          value={scheduledPublishAt}
                          onChange={(e) => setScheduledPublishAt(e.target.value)}
                          className={inputBase}
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Tags (séparés par des virgules)</label>
                        <input
                          type="text"
                          value={tagsText}
                          onChange={(e) => setTagsText(e.target.value)}
                          placeholder="Ex : wax, gros, campus, promo"
                          className={inputBase}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Pays d&apos;origine</label>
                        <input
                          type="text"
                          value={originCountry}
                          onChange={(e) => setOriginCountry(e.target.value)}
                          className={inputBase}
                        />
                      </div>
                    </div>

                    {/* Dimensions intelligentes rapides */}
                    {SMART_PRODUCT_CATEGORIES[smartProfileKey]?.fields?.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold">
                          Dimensions / Caractéristiques ({SMART_PRODUCT_CATEGORIES[smartProfileKey].label})
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {SMART_PRODUCT_CATEGORIES[smartProfileKey].fields.map((f) => (
                            <div key={f.key}>
                              <label className={`block text-[11px] font-semibold mb-1 ${subText}`}>
                                {f.label} {f.unit ? `(${f.unit})` : ''}
                              </label>
                              {f.type === 'select' && f.options ? (
                                <select
                                  value={dimensions[f.key] || ''}
                                  onChange={(e) => setDimensions((d) => ({ ...d, [f.key]: e.target.value }))}
                                  className={inputBase}
                                >
                                  <option value="">--</option>
                                  {f.options.map((op) => (
                                    <option key={op} value={op}>
                                      {op}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type={f.type === 'number' ? 'number' : 'text'}
                                  value={dimensions[f.key] || ''}
                                  onChange={(e) => setDimensions((d) => ({ ...d, [f.key]: e.target.value }))}
                                  placeholder={f.placeholder || ''}
                                  className={inputBase}
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </form>

        {/* ══ PIED DE PAGE FIXE (BOUTON PUBLIER) ══ */}
        <div
          className={`shrink-0 px-4 sm:px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t flex items-center justify-between gap-3 ${
            isDark ? 'bg-[#111725] border-slate-800' : 'bg-white border-stone-200'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold cursor-pointer transition ${
              isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-stone-300 hover:bg-stone-100'
            }`}
          >
            Annuler
          </button>

          <button
            type="button"
            disabled={saving || uploadingMedia || !saleMode}
            onClick={() => handleSubmit()}
            className="flex-1 sm:flex-initial sm:min-w-[240px] py-3 px-6 rounded-xl bg-[#FF6B00] hover:bg-[#ea6200] disabled:opacity-45 disabled:cursor-not-allowed text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer transition shadow-lg shadow-orange-500/20"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Enregistrement...</span>
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                <span>
                  {editingProduct
                    ? 'Enregistrer les modifications'
                    : status === 'draft'
                    ? 'Enregistrer le brouillon'
                    : "Publier l'article"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ══════════════════ MODALE 1 : GUIDE COMPLET (?) ══════════════════ */}
      {showHelpModal && (
        <div
          className="fixed inset-0 z-[100060] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ paddingBottom: 'var(--sc-kb-h, 0px)' }}
          onClick={() => setShowHelpModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ maxHeight: 'calc(var(--sc-vv-h, 88dvh) - 0.5rem)' }}
            className={`w-full sm:max-w-xl max-h-[88dvh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden ${surfaceBg} ${
              isDark ? 'border-slate-700' : 'border-stone-200'
            }`}
          >
            <div className="px-5 py-4 border-b border-stone-200/20 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#FF6B00]/15 text-[#FF6B00] flex items-center justify-center shrink-0">
                <HelpCircle className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h3 className="font-black text-base">Guide complet — Publier un article</h3>
                <p className={`text-[11px] ${subText}`}>Tout comprendre en 1 minute</p>
              </div>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="p-1.5 rounded-lg hover:bg-stone-500/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {HELP_GUIDE_SECTIONS.map((sec, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl border p-3.5 space-y-1.5 ${cardBg}`}
                >
                  <div className="font-extrabold text-sm" style={{ color: sec.color }}>
                    {sec.title}
                  </div>
                  <p className={`text-xs leading-relaxed whitespace-pre-line ${subText}`}>{sec.body}</p>
                </div>
              ))}
            </div>
            <div className="p-4 border-t border-stone-200/20">
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="w-full py-3 rounded-xl bg-[#FF6B00] text-white font-black text-sm cursor-pointer hover:bg-[#ea6200]"
              >
                J&apos;ai compris — Commencer à remplir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════ MODALE 2 : DEVISE ══════════════════ */}
      {showCurrencyModal && (
        <div
          className="fixed inset-0 z-[100060] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowCurrencyModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-4 space-y-2 ${surfaceBg} ${
              isDark ? 'border-slate-700' : 'border-stone-200'
            }`}
          >
            <div className="flex items-center justify-between pb-2">
              <h3 className="font-black text-base">Choisir la devise</h3>
              <button type="button" onClick={() => setShowCurrencyModal(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            {DKD_CURRENCIES.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => {
                  setCurrency(c.code);
                  setShowCurrencyModal(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl cursor-pointer transition ${
                  currency === c.code ? 'bg-[#FF6B00]/15 text-[#FF6B00]' : 'hover:bg-stone-500/10'
                }`}
              >
                <span className="font-black text-base w-12 text-left text-[#FF6B00]">{c.symbol}</span>
                <div className="flex-1 text-left">
                  <div className="font-bold text-sm">{c.label}</div>
                  <div className={`text-[11px] ${subText}`}>{c.code}</div>
                </div>
                {currency === c.code && <CheckCircle2 className="w-5 h-5 text-[#FF6B00]" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ══════════════════ MODALE 3 : ÉTIQUETTE / LABEL ══════════════════ */}
      {showLabelModal && (
        <div
          className="fixed inset-0 z-[100060] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowLabelModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-4 space-y-1.5 ${surfaceBg} ${
              isDark ? 'border-slate-700' : 'border-stone-200'
            }`}
          >
            <div className="flex items-center justify-between pb-2">
              <h3 className="font-black text-base">Choisir une étiquette</h3>
              <button type="button" onClick={() => setShowLabelModal(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setProductLabel('');
                setShowLabelModal(false);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl cursor-pointer ${
                !productLabel ? 'bg-[#FF6B00]/15 text-[#FF6B00] font-bold' : 'hover:bg-stone-500/10'
              }`}
            >
              <span className="text-sm">Aucune étiquette</span>
              {!productLabel && <CheckCircle2 className="w-5 h-5 text-[#FF6B00]" />}
            </button>
            {DKD_LABELS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => {
                  setProductLabel(l);
                  setShowLabelModal(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl cursor-pointer ${
                  productLabel === l ? 'bg-[#FF6B00]/15 text-[#FF6B00] font-bold' : 'hover:bg-stone-500/10'
                }`}
              >
                <span className="text-sm font-semibold">{l}</span>
                {productLabel === l && <CheckCircle2 className="w-5 h-5 text-[#FF6B00]" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ══════════════════ MODALE 4 : SÉLECTEUR MULTI-CATÉGORIES (MAX 3 + RECHERCHE + HABITUDES) ══════════════════ */}
      {showCategoryModal && (() => {
        const norm = (s: string) =>
          String(s || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
        const qNorm = norm(categorySearch.trim());

        const toggleCategoryChoice = (label: string, parentUniverseName?: string) => {
          const exists = selectedCategories.some((x) => x.toLowerCase() === label.toLowerCase());
          let next: string[];
          if (exists) {
            next = selectedCategories.filter((x) => x.toLowerCase() !== label.toLowerCase());
          } else {
            if (selectedCategories.length >= 3) {
              notify('Maximum 3 catégories par produit. Retirez-en une pour en ajouter une autre.');
              return;
            }
            next = [...selectedCategories, label];
          }
          setSelectedCategories(next);
          if (errors.category && next.length > 0) setErrors((er) => ({ ...er, category: false }));
          const firstChoice = next[0] || '';
          const matchedUniv = officialCats.find(
            (c) =>
              c.name.toLowerCase() === firstChoice.toLowerCase() ||
              (c.subcategories || []).some((s) => s.toLowerCase() === firstChoice.toLowerCase())
          );
          setCategory(matchedUniv ? matchedUniv.name : parentUniverseName || firstChoice);
          const firstSub =
            next.find((x) => !officialCats.some((c) => c.name.toLowerCase() === x.toLowerCase())) || '';
          setSubcategory(firstSub);
        };

        const flatMatches: { label: string; universe: MarketplaceOfficialCategory; isSub: boolean }[] = [];
        if (qNorm) {
          for (const c of officialCats) {
            if (norm(c.name).includes(qNorm) || norm(c.description || '').includes(qNorm)) {
              flatMatches.push({ label: c.name, universe: c, isSub: false });
            }
            for (const sub of c.subcategories || []) {
              if (norm(sub).includes(qNorm)) {
                flatMatches.push({ label: sub, universe: c, isSub: true });
              }
            }
          }
        }

        const totalAvailable = officialCats.reduce((sum, c) => sum + 1 + (c.subcategories?.length || 0), 0);

        return (
          <div
            className="fixed inset-0 z-[100060] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
            style={{ paddingBottom: 'var(--sc-kb-h, 0px)' }}
            onClick={() => setShowCategoryModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ maxHeight: 'calc(var(--sc-vv-h, 86dvh) - 0.5rem)' }}
              className={`w-full sm:max-w-xl h-[86dvh] sm:max-h-[84dvh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden ${surfaceBg} ${
                isDark ? 'border-slate-700' : 'border-stone-200'
              }`}
            >
              {/* En-tête + Barre de recherche instantanée */}
              <div className="p-3.5 border-b border-stone-200/20 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black">Choisir vos catégories ({selectedCategories.length}/3 max)</h3>
                    <p className={`text-[11px] ${subText}`}>
                      {totalAvailable} catégories disponibles • Les acheteurs trouveront votre article dans chaque catégorie choisie.
                    </p>
                  </div>
                  <button type="button" onClick={() => setShowCategoryModal(false)} className="p-1.5 rounded-lg hover:bg-stone-500/15 cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className={`flex items-center gap-2 px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-stone-50 border-stone-200'}`}>
                  <Search className="w-4 h-4 opacity-60 shrink-0" />
                  <input
                    type="text"
                    autoFocus
                    value={categorySearch}
                    onChange={(e) => setCategorySearch(e.target.value)}
                    placeholder="Rechercher vite (ex: calculatrice, perruque, solaire, iPhone, robe)..."
                    className="flex-1 bg-transparent text-xs sm:text-sm outline-none"
                  />
                  {categorySearch && (
                    <button type="button" onClick={() => setCategorySearch('')} className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {selectedCategories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedCategories.map((catLabel, idx) => (
                      <span
                        key={catLabel}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FF6B00] text-white text-[11px] font-bold"
                      >
                        <span>{idx + 1}. {catLabel}</span>
                        <button type="button" onClick={() => toggleCategoryChoice(catLabel)} className="cursor-pointer">
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Liste défilable */}
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {/* 1. Section Vos catégories habituelles (affichée en tête quand pas de recherche) */}
                {!qNorm && recentCategories.length > 0 && (
                  <div className="space-y-1.5">
                    <div className={`text-[11px] font-black uppercase tracking-wider px-1 ${subText}`}>
                      Vos catégories habituelles
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {recentCategories.map((rec) => {
                        const isPicked = selectedCategories.some((x) => x.toLowerCase() === rec.toLowerCase());
                        return (
                          <button
                            key={rec}
                            type="button"
                            onClick={() => toggleCategoryChoice(rec)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition flex items-center gap-1.5 ${
                              isPicked
                                ? 'bg-[#FF6B00] text-white'
                                : isDark
                                ? 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
                                : 'bg-orange-50 hover:bg-orange-100 text-stone-900 border border-orange-200'
                            }`}
                          >
                            <span>{rec}</span>
                            {isPicked && <CheckCircle2 className="w-3.5 h-3.5" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2. Résultats directs si recherche active */}
                {qNorm ? (
                  flatMatches.length === 0 ? (
                    <div className={`py-10 text-center text-xs ${subText}`}>
                      Aucune catégorie trouvée pour « {categorySearch} ». Essayez un mot plus court.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {flatMatches.slice(0, 80).map((m) => {
                        const isPicked = selectedCategories.some((x) => x.toLowerCase() === m.label.toLowerCase());
                        return (
                          <button
                            key={`${m.universe.id}-${m.label}`}
                            type="button"
                            onClick={() => toggleCategoryChoice(m.label, m.universe.name)}
                            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left cursor-pointer transition ${
                              isPicked ? 'bg-[#FF6B00]/15 text-[#FF6B00]' : 'hover:bg-stone-500/10'
                            }`}
                          >
                            <div className="w-9 h-9 rounded-xl overflow-hidden shrink-0 bg-stone-200 dark:bg-slate-800 flex items-center justify-center">
                              {m.universe.logo_url ? (
                                <img src={m.universe.logo_url} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-base">{m.universe.icon || '📦'}</span>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="font-bold text-xs sm:text-sm truncate">{m.label}</div>
                              <div className={`text-[10.5px] truncate ${subText}`}>
                                {m.isSub ? `Dans ${m.universe.name}` : m.universe.description || 'Univers principal'}
                              </div>
                            </div>
                            {isPicked && <CheckCircle2 className="w-4 h-4 text-[#FF6B00] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : (
                  /* 3. Liste complète des 32 Univers 3D + sous-catégories dépliables */
                  <div className="space-y-1.5">
                    <div className={`text-[11px] font-black uppercase tracking-wider px-1 ${subText}`}>
                      Tous les univers ({officialCats.length})
                    </div>
                    {officialCats.map((c) => {
                      const isUnivPicked = selectedCategories.some((x) => x.toLowerCase() === c.name.toLowerCase());
                      const isExpanded = expandedCatId === c.id;
                      const subs = c.subcategories || [];
                      return (
                        <div
                          key={c.id}
                          className={`rounded-xl border overflow-hidden ${
                            isDark ? 'border-slate-800 bg-slate-900/40' : 'border-stone-200/80 bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 px-2.5 py-2">
                            <button
                              type="button"
                              onClick={() => toggleCategoryChoice(c.name, c.name)}
                              className="flex-1 flex items-center gap-3 text-left min-w-0 cursor-pointer"
                            >
                              <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 bg-stone-200 dark:bg-slate-800 flex items-center justify-center">
                                {c.logo_url ? (
                                  <img src={c.logo_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                                ) : (
                                  <span className="text-lg">{c.icon || '📦'}</span>
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className={`font-bold text-xs sm:text-sm truncate ${isUnivPicked ? 'text-[#FF6B00]' : ''}`}>
                                  {c.name}
                                </div>
                                <div className={`text-[10.5px] truncate ${subText}`}>
                                  {subs.length} sous-catégories • {c.description}
                                </div>
                              </div>
                              {isUnivPicked && <CheckCircle2 className="w-4 h-4 text-[#FF6B00] shrink-0" />}
                            </button>
                            {subs.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedCatId(isExpanded ? '' : c.id)}
                                className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer shrink-0 ${
                                  isDark ? 'bg-slate-800 text-slate-300' : 'bg-stone-100 text-stone-700'
                                }`}
                              >
                                {isExpanded ? 'Masquer' : 'Préciser'}
                              </button>
                            )}
                          </div>
                          {isExpanded && subs.length > 0 && (
                            <div className={`px-3 pb-3 pt-1.5 border-t flex flex-wrap gap-1.5 ${isDark ? 'border-slate-800' : 'border-stone-100'}`}>
                              {subs.map((sub) => {
                                const subPicked = selectedCategories.some((x) => x.toLowerCase() === sub.toLowerCase());
                                return (
                                  <button
                                    key={sub}
                                    type="button"
                                    onClick={() => toggleCategoryChoice(sub, c.name)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                                      subPicked
                                        ? 'bg-[#FF6B00] text-white'
                                        : isDark
                                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                                        : 'bg-stone-100 hover:bg-orange-50 text-stone-800'
                                    }`}
                                  >
                                    {sub}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Pied de modale Valider */}
              <div className="p-3 border-t border-stone-200/20 flex items-center justify-between gap-3 shrink-0">
                <span className={`text-xs font-semibold ${subText}`}>
                  {selectedCategories.length === 0
                    ? 'Sélectionnez 1 à 3 catégories'
                    : `${selectedCategories.length} / 3 catégorie(s) sélectionnée(s)`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(false)}
                  className="px-5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#e56000] text-white text-xs font-black cursor-pointer"
                >
                  Valider
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ══════════════════ MODALE 5 : SÉLECTEUR MULTI-UNITÉS (34 + PERSONNALISÉ) ══════════════════ */}
      {showUnitModal && (
        <div
          className="fixed inset-0 z-[100060] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ paddingBottom: 'var(--sc-kb-h, 0px)' }}
          onClick={() => setShowUnitModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ maxHeight: 'calc(var(--sc-vv-h, 88dvh) - 0.5rem)' }}
            className={`w-full sm:max-w-lg h-[88dvh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden ${surfaceBg} ${
              isDark ? 'border-slate-700' : 'border-stone-200'
            }`}
          >
            {unitModalView === 'list' ? (
              <>
                <div className="px-4 py-3.5 border-b border-stone-200/20 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowUnitModal(false)}
                    className="p-1 rounded-lg hover:bg-stone-500/15 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <h3 className="font-black text-base flex-1">Unité(s) de vente</h3>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomForms([{ name: '', abbr: '', description: '' }]);
                      setUnitModalView('custom');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FF6B00]/50 bg-[#FF6B00]/15 text-[#FF6B00] text-xs font-extrabold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Personnalisé</span>
                  </button>
                </div>

                <div className="p-3 border-b border-stone-200/15">
                  <div className="flex items-center gap-2 rounded-xl border border-[#FF6B00]/45 px-3 py-2">
                    <Search className="w-4 h-4 opacity-60 shrink-0" />
                    <input
                      type="text"
                      value={unitSearch}
                      onChange={(e) => setUnitSearch(e.target.value)}
                      placeholder="Rechercher une unité (Pièce, Carton, Kg, Sac...)"
                      className="flex-1 bg-transparent text-sm outline-none"
                    />
                    {unitSearch && (
                      <button type="button" onClick={() => setUnitSearch('')} className="cursor-pointer">
                        <X className="w-4 h-4 opacity-60" />
                      </button>
                    )}
                  </div>
                </div>

                {tempSelectedUnits.length > 0 && (
                  <div className="px-3.5 py-2 bg-[#FF6B00]/10 flex items-center gap-2 overflow-x-auto">
                    <span className="text-xs font-black text-[#FF6B00] shrink-0">
                      {tempSelectedUnits.length} sélectionnée(s) :
                    </span>
                    {tempSelectedUnits.map((u, idx) => (
                      <span
                        key={u.id}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF6B00]/20 text-xs font-bold shrink-0"
                      >
                        <span className="text-[#FF6B00] font-black">{idx + 1}</span>
                        <span>{u.name}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex-1 overflow-y-auto divide-y divide-stone-200/10">
                  {[...customUnits, ...DKD_UNITS]
                    .filter(
                      (u) =>
                        !unitSearch.trim() ||
                        u.name.toLowerCase().includes(unitSearch.toLowerCase()) ||
                        u.abbr.toLowerCase().includes(unitSearch.toLowerCase()) ||
                        (u.examples || '').toLowerCase().includes(unitSearch.toLowerCase())
                    )
                    .map((u) => {
                      const selIdx = tempSelectedUnits.findIndex((x) => x.id === u.id);
                      const isSel = selIdx >= 0;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            setTempSelectedUnits((prev) =>
                              isSel ? prev.filter((x) => x.id !== u.id) : [...prev, u]
                            )
                          }
                          className={`w-full px-4 py-3 flex items-center gap-3 text-left cursor-pointer transition ${
                            isSel ? 'bg-[#FF6B00]/10' : 'hover:bg-stone-500/5'
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-sm">
                              {u.name}{' '}
                              <span className={`font-normal text-xs ${subText}`}>({u.abbr})</span>
                              {u.custom && (
                                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-[#FF6B00]/15 text-[#FF6B00] font-bold">
                                  Perso
                                </span>
                              )}
                            </div>
                            {u.examples && <div className={`text-xs truncate ${subText}`}>{u.examples}</div>}
                          </div>
                          <div
                            className={`w-7 h-7 rounded-full border-2 flex items-center justify-center text-xs font-black shrink-0 ${
                              isSel
                                ? 'border-[#FF6B00] bg-[#FF6B00] text-white'
                                : isDark
                                ? 'border-slate-600'
                                : 'border-stone-300'
                            }`}
                          >
                            {isSel ? selIdx + 1 : ''}
                          </div>
                        </button>
                      );
                    })}
                </div>

                <div className="p-3.5 border-t border-stone-200/20">
                  <button
                    type="button"
                    disabled={tempSelectedUnits.length === 0}
                    onClick={applyUnitSelection}
                    className="w-full py-3 rounded-xl bg-[#FF6B00] hover:bg-[#ea6200] disabled:opacity-45 text-white font-black text-sm cursor-pointer"
                  >
                    Valider ({tempSelectedUnits.length} unité{tempSelectedUnits.length > 1 ? 's' : ''})
                  </button>
                </div>
              </>
            ) : (
              /* Vue création d'unités personnalisées (exact DKD-MARKET) */
              <>
                <div className="px-4 py-3.5 border-b border-stone-200/20 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setUnitModalView('list')}
                    className="px-2 py-1 rounded-lg hover:bg-stone-500/15 text-xs font-bold cursor-pointer"
                  >
                    ← Retour
                  </button>
                  <h3 className="font-black text-base flex-1">Créer des unités personnalisées</h3>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {customForms.map((cf, idx) => (
                    <div key={idx} className={`rounded-xl border p-3.5 space-y-2.5 ${cardBg}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-xs text-[#FF6B00]">Unité personnalisée #{idx + 1}</span>
                        {customForms.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setCustomForms((prev) => prev.filter((_, j) => j !== idx))}
                            className="text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={cf.name}
                        onChange={(e) =>
                          setCustomForms((prev) => prev.map((x, j) => (j === idx ? { ...x, name: e.target.value } : x)))
                        }
                        placeholder="Nom (ex : Bidon 25L, Bassine, Demi-sac...)"
                        className={inputBase}
                      />
                      <input
                        type="text"
                        value={cf.abbr}
                        onChange={(e) =>
                          setCustomForms((prev) => prev.map((x, j) => (j === idx ? { ...x, abbr: e.target.value } : x)))
                        }
                        placeholder="Abréviation (ex : bid, bsn...)"
                        className={inputBase}
                      />
                      <input
                        type="text"
                        value={cf.description}
                        onChange={(e) =>
                          setCustomForms((prev) =>
                            prev.map((x, j) => (j === idx ? { ...x, description: e.target.value } : x))
                          )
                        }
                        placeholder="Exemples / précision (optionnel)"
                        className={inputBase}
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCustomForms((prev) => [...prev, { name: '', abbr: '', description: '' }])}
                    className="w-full py-2.5 rounded-xl border border-dashed border-[#FF6B00]/55 text-[#FF6B00] text-xs font-extrabold cursor-pointer"
                  >
                    + Ajouter une autre unité
                  </button>
                </div>
                <div className="p-3.5 border-t border-stone-200/20">
                  <button
                    type="button"
                    onClick={handleSaveCustomUnits}
                    className="w-full py-3 rounded-xl bg-[#FF6B00] text-white font-black text-sm cursor-pointer"
                  >
                    Ajouter et sélectionner
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════ MODALE 6 : PALETTE 51 COULEURS / TAILLES ══════════════════ */}
      {showVariantPicker && (
        <div
          className="fixed inset-0 z-[100060] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ paddingBottom: 'var(--sc-kb-h, 0px)' }}
          onClick={() => {
            setShowVariantPicker(null);
            setShowCustomVariant(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ maxHeight: 'calc(var(--sc-vv-h, 84dvh) - 0.5rem)' }}
            className={`w-full sm:max-w-lg max-h-[84dvh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden ${surfaceBg} ${
              isDark ? 'border-slate-700' : 'border-stone-200'
            }`}
          >
            <div className="px-4 py-3.5 border-b border-stone-200/20 flex items-center justify-between gap-2">
              <h3 className="font-black text-base">
                {showVariantPicker === 'color' ? 'Choisir une couleur (51 nuances)' : 'Choisir une taille'}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCustomVariant((v) => !v);
                    setCustomVariantValue('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#FF6B00]/50 bg-[#FF6B00]/15 text-[#FF6B00] text-xs font-extrabold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Personnaliser</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowVariantPicker(null)}
                  className="p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-3.5 space-y-2.5">
              {showCustomVariant ? (
                <div className={`rounded-xl border border-[#FF6B00]/40 p-3 space-y-2.5 ${cardBg}`}>
                  <input
                    type="text"
                    autoFocus
                    value={customVariantValue}
                    onChange={(e) => setCustomVariantValue(e.target.value)}
                    placeholder={
                      showVariantPicker === 'color'
                        ? 'Ex : Vert citron, Rose bonbon, Wax doré...'
                        : 'Ex : 43.5, Sur mesure, Taille 52...'
                    }
                    className={inputBase}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCustomVariant(false)}
                      className="flex-1 py-2 rounded-xl border text-xs font-bold cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={!customVariantValue.trim()}
                      onClick={() => applyVariantSelection(customVariantValue.trim())}
                      className="flex-1 py-2 rounded-xl bg-[#FF6B00] disabled:opacity-40 text-white text-xs font-black cursor-pointer"
                    >
                      Confirmer
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 rounded-xl border border-[#FF6B00]/45 px-3 py-2">
                    <Search className="w-4 h-4 opacity-60 shrink-0" />
                    <input
                      type="text"
                      value={variantSearch}
                      onChange={(e) => setVariantSearch(e.target.value)}
                      placeholder={
                        showVariantPicker === 'color' ? 'Rechercher une couleur...' : 'Rechercher une taille...'
                      }
                      className="flex-1 bg-transparent text-sm outline-none"
                    />
                  </div>
                  {variantSearch.trim() && (
                    <button
                      type="button"
                      onClick={() => applyVariantSelection(variantSearch.trim())}
                      className="w-full py-2 px-3 rounded-xl border border-dashed border-[#FF6B00]/55 bg-[#FF6B00]/10 text-[#FF6B00] text-xs font-extrabold text-left cursor-pointer"
                    >
                      + Utiliser « {variantSearch.trim()} »
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-3.5 pb-4">
              {showVariantPicker === 'color' ? (
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                  {DKD_COLORS.filter(
                    (c) => !variantSearch.trim() || c.name.toLowerCase().includes(variantSearch.toLowerCase())
                  ).map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => applyVariantSelection(c.name)}
                      className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-[#FF6B00]/10 border border-transparent hover:border-[#FF6B00]/40 cursor-pointer transition"
                    >
                      <span
                        className="w-9 h-9 rounded-full border-2 shadow-xs"
                        style={{
                          backgroundColor: c.hex,
                          borderColor: c.hex === '#FFFFFF' ? '#CBD5E1' : c.hex,
                        }}
                      />
                      <span className="text-[10.5px] font-semibold text-center leading-tight line-clamp-1">
                        {c.name}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-4">
                  {[
                    { title: 'Vêtements', list: DKD_CLOTHING_SIZES },
                    { title: 'Pointures', list: DKD_SHOE_SIZES },
                    { title: 'Autres formats', list: DKD_OTHER_SIZES },
                  ].map((grp) => {
                    const filtered = grp.list.filter(
                      (sz) => !variantSearch.trim() || sz.toLowerCase().includes(variantSearch.toLowerCase())
                    );
                    if (filtered.length === 0) return null;
                    return (
                      <div key={grp.title}>
                        <div className={`text-xs font-extrabold uppercase tracking-wide mb-2 ${subText}`}>
                          {grp.title}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {filtered.map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => applyVariantSelection(sz)}
                              className={`px-3.5 py-2 rounded-xl border text-xs font-extrabold cursor-pointer transition hover:border-[#FF6B00] hover:bg-[#FF6B00]/10 hover:text-[#FF6B00] ${
                                isDark ? 'border-slate-700 bg-[#161B26]' : 'border-stone-200 bg-white'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODALE CARRÉE CENTRÉE : CRÉDIT ACHETÉ REQUIS POUR LE MODE PUISSANT (IDENTIQUE AU MENU MOYENNE) */}
      <PowerModePaidCreditsModal
        open={showPaidCreditsModal}
        purchasedRemaining={purchasedCredits}
        giftRemaining={giftCredits}
        onClose={() => setShowPaidCreditsModal(false)}
        onBuyCredits={handleOpenAiCreditsPurchase}
        onSwitchToStandard={() => {
          setShowPaidCreditsModal(false);
          setAiMode('standard');
        }}
      />
    </div>,
    document.body
  );
};
