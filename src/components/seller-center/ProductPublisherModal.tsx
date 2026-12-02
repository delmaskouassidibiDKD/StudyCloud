/**
 * Formulaire Simplifié & Professionnel de Publication & Édition Produit (7 Sections)
 * - 1. Général (Nom*, Description*, Catégorie officielle Admin*, Catégorie boutique, État*, Préparation*, Origine*)
 * - 2. Médias (Photos obligatoires + Glisser-déposer + Vidéo démo optionnelle <= 60s avec aperçu & suppression)
 * - 3. Dimensions (Optionnel — adaptées à la catégorie + Convertisseur d'unités + Dimensions colis + Specs libres)
 * - 4. Variantes (Optionnel — Couleur, Taille, Capacité, Prix, Stock, SKU)
 * - 5. Prix, Stock & Marge (Prix*, Stock*, Promo auto post-publication uniquement, Prix de gros, Tarifs dégressifs)
 * - 6. Visibilité & Publication (Publique/Privée, Immédiate/Brouillon/Programmée, Tags & Mots-clés)
 * - 7. Aperçu client StudyMarket & Score de qualité
 */
import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  Star,
  Trash2,
  Plus,
  Loader2,
  ArrowLeftRight,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Video,
  GripVertical,
  Package,
  Tag,
  ShieldCheck,
  FolderPlus,
  TrendingDown,
  Info,
  Sparkles,
  Languages,
  Zap,
  Coins,
} from 'lucide-react';
import {
  SMART_PRODUCT_CATEGORIES,
  type CustomSpecItem,
  type MarketplaceOfficialCategory,
  type ProductVariant,
  type SellerProduct,
  type SellerShopCategory,
  type TieredPriceRule,
} from './types';
import {
  SellerCenterAPI,
  analyzeImageQuality,
  convertMeasurementUnit,
  formatFcfa,
  getVideoDurationSeconds,
  optimizeSellerProductWithAi,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';
import { getOpenRouterPublicStatus, type OpenRouterPublicStatus } from '../../services/api';
import { sellerInputClass } from './SellerUiPrimitives';

interface Props {
  open: boolean;
  onClose: () => void;
  editingProduct: SellerProduct | null;
  shopName: string;
  marketplaceCategories: MarketplaceOfficialCategory[];
  shopCategories: SellerShopCategory[];
  activeStoreId: string;
  isDark: boolean;
  onSaved: () => void;
  notify: (msg: string) => void;
}

const SECTIONS = [
  { id: 1, label: '1. Général' },
  { id: 2, label: '2. Médias' },
  { id: 3, label: '3. Dimensions' },
  { id: 4, label: '4. Variantes' },
  { id: 5, label: '5. Prix & Stock' },
  { id: 6, label: '6. Visibilité' },
  { id: 7, label: '7. Aperçu' },
];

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

export const ProductPublisherModal: React.FC<Props> = ({
  open,
  onClose,
  editingProduct,
  shopName,
  marketplaceCategories,
  shopCategories,
  isDark,
  onSaved,
  notify,
}) => {
  const officialCats = marketplaceCategories.length > 0 ? marketplaceCategories : FALLBACK_OFFICIAL_CATEGORIES;

  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [aiBusy, setAiBusy] = useState<'optimize' | 'translate_en' | null>(null);
  const [aiMode, setAiMode] = useState<'standard' | 'powerful'>('standard');
  const [aiError, setAiError] = useState<string>('');
  const [powerStatus, setPowerStatus] = useState<OpenRouterPublicStatus>({
    powerModeEnabled: true,
    isBudgetAvailable: true,
    activeModelId: 'google/gemini-4-neon',
    activeModelName: 'Mode Puissant',
    maxImagesPerCall: 8,
    minUserCreditsRequired: 0.5,
  });

  useEffect(() => {
    if (!open) return;
    getOpenRouterPublicStatus()
      .then((st) => {
        setPowerStatus(st);
        if (!st.powerModeEnabled) setAiMode('standard');
      })
      .catch(() => {});
  }, [open]);

  const handleRunProductAi = async (action: 'optimize' | 'translate_en') => {
    if (!title.trim() || title.trim().length < 3) {
      notify('Saisissez d’abord au moins un nom de produit (3 caractères minimum).');
      return;
    }
    setAiError('');
    setAiBusy(action);
    try {
      const effectiveMode = aiMode === 'powerful' && powerStatus.powerModeEnabled ? 'powerful' : 'standard';
      const out = await optimizeSellerProductWithAi({
        mode: effectiveMode,
        action,
        title: title.trim(),
        description: description.trim(),
        category,
        price: priceNum ? `${priceNum} ${currency}` : undefined,
        activePowerModelId: powerStatus.activeModelId,
      });
      if (out.title) setTitle(out.title);
      if (out.description) setDescription(out.description);
      if (out.tags && out.tags.length > 0) setTagsText(out.tags.join(', '));
      if (out.keywords) setKeywords(out.keywords);
      const credNote = out.creditsDeducted && out.creditsDeducted > 0
        ? ` (${out.creditsDeducted.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} crédit IA)`
        : '';
      notify(
        action === 'translate_en'
          ? `Fiche traduite en anglais avec succès${credNote} !`
          : `Titre, description et mots-clés optimisés par l’IA${credNote} !`
      );
    } catch (err: any) {
      if (err?.isPurchasedCreditsRequired || err?.code === 'PURCHASED_CREDITS_REQUIRED') {
        setAiError("Le Mode Puissant nécessite des crédits IA achetés. Passez en Mode Moyen ou rechargez vos crédits.");
      } else if (err?.isInsufficientCredits || err?.code === 'INSUFFICIENT_CREDITS' || err?.status === 402) {
        setAiError("Votre solde de crédits IA est épuisé (0 crédit). Rechargez vos crédits IA pour utiliser cette option.");
      } else {
        setAiError(err?.message || "Erreur lors de l'optimisation par IA.");
      }
    } finally {
      setAiBusy(null);
    }
  };
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const vidInputRef = useRef<HTMLInputElement>(null);

  // Catégories boutique locales (synchronisées + création instantanée)
  const [localShopCats, setLocalShopCats] = useState<SellerShopCategory[]>(shopCategories || []);
  const [creatingShopCat, setCreatingShopCat] = useState(false);
  const [newShopCatName, setNewShopCatName] = useState('');
  const [savingShopCat, setSavingShopCat] = useState(false);

  // 1. Infos générales
  const [title, setTitle] = useState(editingProduct?.title || '');
  const [description, setDescription] = useState(editingProduct?.description || '');
  const [brand, setBrand] = useState(editingProduct?.brand || '');
  const [sku, setSku] = useState(editingProduct?.sku || `DKD-${Date.now().toString().slice(-6)}`);
  const [originCountry, setOriginCountry] = useState(editingProduct?.origin_country || "Côte d'Ivoire");
  const [conditionState, setConditionState] = useState<'neuf' | 'occasion' | 'reconditionne'>(
    editingProduct?.condition_state || 'neuf'
  );
  const [warranty, setWarranty] = useState(editingProduct?.warranty || '');
  const [prepDelay, setPrepDelay] = useState(editingProduct?.prep_delay || '24h');
  const [originType, setOriginType] = useState<'local' | 'importe'>(editingProduct?.origin_type || 'local');

  // Catégorie officielle Admin (OBLIGATOIRE) + Catégorie personnelle de la boutique (OPTIONNELLE)
  const initialCat = editingProduct?.category || officialCats[0]?.name || 'Fournitures & Scolaire';
  const [category, setCategory] = useState(initialCat);
  const matchedOfficialCat = useMemo(
    () => officialCats.find((c) => c.name.toLowerCase() === category.toLowerCase()) || officialCats[0],
    [officialCats, category]
  );
  const [subcategory, setSubcategory] = useState(
    editingProduct?.subcategory || matchedOfficialCat?.subcategories?.[0] || ''
  );
  const [shopCategoryId, setShopCategoryId] = useState(editingProduct?.shop_category_id || '');

  // 2. Médias
  const [images, setImages] = useState<{ url: string; quality?: string; warning?: string }[]>(
    (editingProduct?.images || []).map((u) => ({ url: u, quality: 'Excellente' }))
  );
  const [videoUrl, setVideoUrl] = useState(editingProduct?.video_url || '');
  const [clearVideo, setClearVideo] = useState(false);

  // 3. Dimensions intelligentes (Optionnelles)
  const [dimensions, setDimensions] = useState<Record<string, any>>(editingProduct?.dimensions || {});
  const [unitOverrides, setUnitOverrides] = useState<Record<string, string>>(
    editingProduct?.dimensions?._units || {}
  );
  const [customSpecs, setCustomSpecs] = useState<CustomSpecItem[]>(editingProduct?.custom_specs || []);

  // 4. Variantes (Optionnelles)
  const [variants, setVariants] = useState<ProductVariant[]>(editingProduct?.variants || []);

  // 5. Prix, Stock & Commercialisation
  const [priceNum, setPriceNum] = useState<string>(editingProduct?.price_num ? String(editingProduct.price_num) : '');
  const [currency, setCurrency] = useState(editingProduct?.currency || 'FCFA');
  const [wholesalePrice, setWholesalePrice] = useState<string>(
    editingProduct?.wholesale_price ? String(editingProduct.wholesale_price) : ''
  );
  const [minOrderQty, setMinOrderQty] = useState<string>(String(editingProduct?.min_order_qty || 1));
  const [tieredPricing, setTieredPricing] = useState<TieredPriceRule[]>(editingProduct?.tiered_pricing || []);
  const [costPrice, setCostPrice] = useState<string>(
    editingProduct?.cost_price ? String(editingProduct.cost_price) : ''
  );
  const [extraFees, setExtraFees] = useState<string>(
    editingProduct?.extra_fees ? String(editingProduct.extra_fees) : ''
  );
  const commissionRate = 0;
  const [stockQty, setStockQty] = useState<string>(String(editingProduct?.stock_qty ?? 10));
  const [lowStockThreshold, setLowStockThreshold] = useState<string>(
    String(editingProduct?.low_stock_threshold ?? 5)
  );

  // 6. Visibilité & Publication
  const [tagsText, setTagsText] = useState((editingProduct?.tags || []).join(', '));
  const [keywords, setKeywords] = useState(editingProduct?.keywords || '');
  const [visibility, setVisibility] = useState<'public' | 'private'>(editingProduct?.visibility || 'public');
  const [publishMode, setPublishMode] = useState<'published' | 'draft' | 'scheduled'>(
    editingProduct?.status === 'draft'
      ? 'draft'
      : editingProduct?.status === 'scheduled'
      ? 'scheduled'
      : 'published'
  );
  const [scheduledPublishAt, setScheduledPublishAt] = useState(editingProduct?.scheduled_publish_at || '');

  // Calcul en direct de la règle Promo Post-Publication + Marge nette
  const isAlreadyPublished = Boolean(
    editingProduct &&
      (Number(editingProduct.was_published || 0) === 1 || editingProduct.status === 'published')
  );
  const prevPublishedPrice = Math.round(Number(editingProduct?.price_num || 0));
  const prevCompareAtPrice = Math.round(Number(editingProduct?.compare_at_price || 0));

  const financials = useMemo(() => {
    const curPrice = Math.round(Number(priceNum) || 0);
    let previewCompareAt = 0;
    let discountPct = 0;
    let priceChangeStatus: 'none' | 'reduced' | 'increased' | 'unchanged' = 'none';

    if (isAlreadyPublished && curPrice > 0) {
      if (curPrice < prevPublishedPrice) {
        previewCompareAt = prevCompareAtPrice > prevPublishedPrice ? prevCompareAtPrice : prevPublishedPrice;
        discountPct = previewCompareAt > curPrice ? Math.round(((previewCompareAt - curPrice) / previewCompareAt) * 100) : 0;
        priceChangeStatus = 'reduced';
      } else if (curPrice > prevPublishedPrice) {
        previewCompareAt = 0;
        discountPct = 0;
        priceChangeStatus = 'increased';
      } else {
        previewCompareAt = prevCompareAtPrice > curPrice ? prevCompareAtPrice : 0;
        discountPct = previewCompareAt > curPrice ? Math.round(((previewCompareAt - curPrice) / previewCompareAt) * 100) : 0;
        priceChangeStatus = 'unchanged';
      }
    }

    const comm = Math.round((curPrice * commissionRate) / 100);
    const cost = Number(costPrice) || 0;
    const extra = Number(extraFees) || 0;
    const netMargin = Math.round(curPrice - cost - extra - comm);
    const marginPct = curPrice > 0 ? Math.round((netMargin / curPrice) * 100) : 0;
    return { curPrice, previewCompareAt, discountPct, priceChangeStatus, comm, netMargin, marginPct };
  }, [priceNum, isAlreadyPublished, prevPublishedPrice, prevCompareAtPrice, commissionRate, costPrice, extraFees]);

  // Profil de dimensions intelligent selon la catégorie Admin sélectionnée
  const smartProfileKey = useMemo(() => {
    const prof = matchedOfficialCat?.smart_profile || '';
    if (prof && SMART_PRODUCT_CATEGORIES[prof]) return prof;
    if (SMART_PRODUCT_CATEGORIES[category]) return category;
    const lower = category.toLowerCase();
    if (lower.includes('fourniture') || lower.includes('scolaire')) return 'Fournitures';
    if (lower.includes('livre') || lower.includes('pdf') || lower.includes('document')) return 'Livres';
    if (lower.includes('vêtement') || lower.includes('mode')) return 'Vêtements';
    if (lower.includes('chaussure')) return 'Chaussures';
    if (lower.includes('cosmétique') || lower.includes('beauté')) return 'Cosmétiques';
    if (lower.includes('sac') || lower.includes('bagage')) return 'Sacs';
    if (lower.includes('meuble') || lower.includes('maison')) return 'Meubles';
    if (lower.includes('aliment')) return 'Alimentation';
    if (lower.includes('sport')) return 'Sport';
    if (lower.includes('service') || lower.includes('formation')) return 'Services';
    return 'Électronique';
  }, [matchedOfficialCat, category]);

  const catSpec = SMART_PRODUCT_CATEGORIES[smartProfileKey] || SMART_PRODUCT_CATEGORIES['Électronique'];

  const qualityAudit = useMemo(() => {
    let score = 0;
    const checks: { ok: boolean; label: string; optional?: boolean }[] = [];

    const c1 = images.length >= 3;
    if (c1) score += 24;
    else if (images.length >= 1) score += 14;
    checks.push({ ok: c1, label: 'Au moins 3 photos nettes du produit (1 obligatoire)' });

    const c2 = title.trim().length >= 12;
    if (c2) score += 14;
    checks.push({ ok: c2, label: 'Titre clair et descriptif (>= 12 caractères)' });

    const c3 = description.trim().length >= 100;
    if (c3) score += 20;
    else if (description.trim().length >= 35) score += 11;
    checks.push({ ok: c3, label: 'Description détaillée (>= 100 caractères)' });

    const c4 = Number(priceNum) > 0;
    if (c4) score += 12;
    checks.push({ ok: c4, label: 'Prix de vente renseigné' });

    const c5 =
      Object.entries(dimensions).some(([k, v]) => k !== '_units' && String(v || '').trim() !== '') ||
      customSpecs.length > 0;
    if (c5) score += 12;
    checks.push({ ok: c5, label: 'Dimensions / caractéristiques techniques (optionnel)', optional: true });

    const c7 = Number(stockQty) > 0;
    if (c7) score += 10;
    checks.push({ ok: c7, label: 'Stock disponible (> 0)' });

    if (sku.trim().length > 0) score += 3;

    const c8 = Boolean(videoUrl.trim() && !clearVideo);
    if (c8) score += 5;
    checks.push({ ok: c8, label: 'Vidéo de démonstration <= 60s (optionnel)', optional: true });

    return { score: Math.min(100, score), checks };
  }, [images, title, description, priceNum, dimensions, customSpecs, stockQty, sku, videoUrl, clearVideo]);

  if (!open) return null;

  const handleQuickCreateShopCat = async () => {
    const clean = newShopCatName.trim();
    if (clean.length < 2) {
      notify('Entrez au moins 2 caractères pour le nom de la catégorie boutique.');
      return;
    }
    setSavingShopCat(true);
    try {
      const res = await SellerCenterAPI.saveShopCategory({ name: clean });
      if (res.category) {
        setLocalShopCats((prev) => [...prev, res.category]);
        setShopCategoryId(res.category.id);
        setNewShopCatName('');
        setCreatingShopCat(false);
        notify(`Catégorie boutique « ${res.category.name} » créée et sélectionnée !`);
      }
    } catch (err: any) {
      notify(err?.message || 'Impossible de créer cette catégorie boutique.');
    } finally {
      setSavingShopCat(false);
    }
  };

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      for (const file of Array.from(files).slice(0, 8)) {
        if (!file.type.startsWith('image/')) {
          notify(`Fichier ignoré : « ${file.name} » n’est pas une image.`);
          continue;
        }
        const qa = await analyzeImageQuality(file);
        const uploaded = await uploadSellerFileToR2(file, 'products');
        setImages((prev) => [
          ...prev,
          { url: uploaded.url, quality: qa.qualityLabel, warning: qa.warning },
        ]);
      }
      notify('Photo(s) ajoutée(s) avec succès !');
    } catch (err: any) {
      notify(err?.message || 'Échec de l’importation de la photo.');
    } finally {
      setUploadingMedia(false);
      if (imgInputRef.current) imgInputRef.current.value = '';
    }
  };

  const handleVideoUpload = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      notify('Veuillez choisir un fichier vidéo valide (MP4 ou WebM).');
      return;
    }
    if (file.size > 35 * 1024 * 1024) {
      notify('Vidéo trop lourde (maximum 35 Mo pour 1 minute). Compressez votre vidéo avant envoi.');
      return;
    }
    setUploadingMedia(true);
    try {
      const dur = await getVideoDurationSeconds(file);
      if (dur > 60) {
        notify(`Vidéo refusée (${dur} secondes) : la durée maximale autorisée est strictement de 1 minute (60 secondes).`);
        return;
      }
      const uploaded = await uploadSellerFileToR2(file, 'videos');
      setVideoUrl(uploaded.url);
      setClearVideo(false);
      notify(`Vidéo de démonstration (${dur}s) rattachée à l’article avec succès !`);
    } catch (err: any) {
      notify(err?.message || 'Impossible d’importer cette vidéo.');
    } finally {
      setUploadingMedia(false);
      if (vidInputRef.current) vidInputRef.current.value = '';
    }
  };

  const handleRemoveVideo = () => {
    setVideoUrl('');
    setClearVideo(true);
    notify('Vidéo retirée de l’article — enregistrez pour confirmer.');
  };

  const handleToggleUnit = (fieldKey: string, baseUnit: string, altUnit: string) => {
    const curUnit = unitOverrides[fieldKey] || baseUnit;
    const nextUnit = curUnit === baseUnit ? altUnit : baseUnit;
    const curVal = Number(dimensions[fieldKey]);
    if (Number.isFinite(curVal) && curVal !== 0) {
      const converted = convertMeasurementUnit(curVal, curUnit, nextUnit);
      setDimensions((prev) => ({ ...prev, [fieldKey]: converted }));
    }
    setUnitOverrides((prev) => ({ ...prev, [fieldKey]: nextUnit }));
  };

  const addVariant = () => {
    setVariants((prev) => [
      ...prev,
      {
        id: `var_${Date.now()}_${prev.length}`,
        label: `Variante #${prev.length + 1}`,
        color: '',
        size: '',
        capacity: '',
        material: '',
        model: '',
        price: Number(priceNum) || 0,
        stock: 5,
        sku: `${sku}-V${prev.length + 1}`,
        weight_kg: 0,
        image_url: images[0]?.url || '',
      },
    ]);
  };

  const handleSubmit = async () => {
    // Validation stricte de TOUS les champs obligatoires (tout sauf vidéo, dimensions/cm, variantes, prix de gros, catégorie boutique)
    if (!title.trim() || title.trim().length < 3) {
      setStep(1);
      notify('Champ obligatoire : le nom du produit doit contenir au moins 3 caractères.');
      return;
    }
    if (!description.trim() || description.trim().length < 10) {
      setStep(1);
      notify('Champ obligatoire : la description détaillée doit contenir au moins 10 caractères.');
      return;
    }
    if (!category.trim()) {
      setStep(1);
      notify('Champ obligatoire : choisissez une catégorie officielle StudyMarket.');
      return;
    }
    if (!prepDelay.trim() || !originCountry.trim()) {
      setStep(1);
      notify('Champs obligatoires : renseignez le délai de préparation et le pays.');
      return;
    }
    if (images.length === 0) {
      setStep(2);
      notify('Champ obligatoire : ajoutez au moins 1 photo de votre produit.');
      return;
    }
    if (!priceNum || Number(priceNum) <= 0) {
      setStep(5);
      notify('Champ obligatoire : indiquez un prix de vente valide (> 0).');
      return;
    }
    if (stockQty === '' || Number(stockQty) < 0) {
      setStep(5);
      notify('Champ obligatoire : indiquez la quantité disponible en stock.');
      return;
    }
    if (publishMode === 'scheduled' && !scheduledPublishAt) {
      setStep(6);
      notify('Indiquez la date et l’heure de publication programmée.');
      return;
    }

    setSaving(true);
    try {
      const res = await SellerCenterAPI.saveProduct({
        id: editingProduct?.id,
        title: title.trim(),
        description: description.trim(),
        price: `${Math.round(Number(priceNum))} ${currency}`,
        currency,
        category: category.trim(),
        subcategory: subcategory.trim(),
        shop_category_id: shopCategoryId,
        images: images.map((i) => i.url),
        video_url: clearVideo ? '' : videoUrl.trim(),
        clear_video: clearVideo,
        sku: sku.trim(),
        brand: brand.trim(),
        origin_country: originCountry.trim(),
        condition_state: conditionState,
        warranty: warranty.trim(),
        prep_delay: prepDelay.trim(),
        origin_type: originType,
        wholesale_price: Number(wholesalePrice) || 0,
        min_order_qty: Math.max(1, Number(minOrderQty) || 1),
        cost_price: Number(costPrice) || 0,
        extra_fees: Number(extraFees) || 0,
        commission_rate: 0,
        stock_qty: Math.max(0, Number(stockQty) || 0),
        low_stock_threshold: Math.max(1, Number(lowStockThreshold) || 5),
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        keywords: keywords.trim(),
        visibility,
        status: publishMode,
        scheduled_publish_at: publishMode === 'scheduled' ? scheduledPublishAt : '',
        dimensions: { ...dimensions, _units: unitOverrides },
        custom_specs: customSpecs.filter((s) => s.key.trim() && s.value.trim()),
        variants,
        tiered_pricing: tieredPricing.filter((t) => t.min_qty >= 2 && t.unit_price > 0),
      });
      window.dispatchEvent(new Event('studycloud_products_updated'));
      if (res.discount_pct && res.discount_pct > 0) {
        notify(`Fiche mise à jour avec promotion automatique -${res.discount_pct}% !`);
      } else {
        notify(
          editingProduct
            ? 'Fiche produit mise à jour avec succès !'
            : publishMode === 'draft'
            ? 'Brouillon enregistré !'
            : publishMode === 'scheduled'
            ? 'Publication programmée enregistrée !'
            : 'Produit publié sur StudyMarket !'
        );
      }
      onSaved();
      onClose();
    } catch (e: any) {
      notify(e?.message || 'Erreur lors de l’enregistrement du produit.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-5xl h-[94dvh] flex flex-col rounded-2xl sm:rounded-3xl border shadow-2xl overflow-hidden ${
          isDark ? 'bg-[#0e111a] border-[#252d42] text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header + Score Qualité live */}
        <div
          className={`px-4 sm:px-6 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark ? 'bg-[#0b0d14] border-[#1f2636]' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-base font-black truncate">
                {editingProduct ? `Modifier : ${editingProduct.title}` : 'Publier un produit'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                  qualityAudit.score >= 80
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : qualityAudit.score >= 55
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-rose-500/20 text-rose-400'
                }`}
              >
                Qualité {qualityAudit.score}/100
              </span>
            </div>
            <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Les champs marqués <span className="text-orange-400 font-bold">*</span> sont obligatoires • Vidéo et dimensions sont optionnelles
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-white/10 cursor-pointer shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation 7 étapes propres */}
        <div
          className={`px-3 sm:px-6 py-2 border-b flex items-center gap-1.5 overflow-x-auto shrink-0 ${
            isDark ? 'bg-[#111520] border-[#1f2636]' : 'bg-white border-slate-200'
          }`}
        >
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition ${
                step === s.id
                  ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/30'
                  : isDark
                  ? 'bg-[#181d2c] text-slate-400 hover:text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Corps scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* SECTION 1 : INFORMATIONS GÉNÉRALES & DOUBLE CATÉGORISATION */}
          {step === 1 && (
            <div className="space-y-4">
              {/* Double Catégorisation : Catégorie officielle Admin (obligatoire) + Catégorie Boutique (personnelle) */}
              <div
                className={`p-3.5 rounded-2xl border space-y-3 ${
                  isDark ? 'bg-[#121622] border-orange-500/30' : 'bg-orange-50/50 border-orange-200'
                }`}
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-black mb-1">
                      Catégorie officielle StudyMarket <span className="text-orange-400">*</span>
                    </label>
                    <select
                      value={category}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        setCategory(nextName);
                        const found = officialCats.find((c) => c.name === nextName);
                        setSubcategory(found?.subcategories?.[0] || '');
                      }}
                      className={sellerInputClass(isDark)}
                    >
                      {officialCats.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.icon ? `${c.icon} ` : ''}{c.name}
                        </option>
                      ))}
                      {!officialCats.some((c) => c.name === category) && category && (
                        <option value={category}>{category}</option>
                      )}
                    </select>
                    <p className="text-[10px] opacity-65 mt-1">
                      Choix obligatoire parmi les catégories officielles pour apparaître dans le bon rayon.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">
                      Sous-catégorie <span className="text-[10px] opacity-60 font-normal">(optionnel)</span>
                    </label>
                    {matchedOfficialCat?.subcategories && matchedOfficialCat.subcategories.length > 0 ? (
                      <select
                        value={subcategory}
                        onChange={(e) => setSubcategory(e.target.value)}
                        className={sellerInputClass(isDark)}
                      >
                        <option value="">Aucune sous-catégorie précise</option>
                        {matchedOfficialCat.subcategories.map((sc) => (
                          <option key={sc} value={sc}>
                            {sc}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={subcategory}
                        onChange={(e) => setSubcategory(e.target.value)}
                        placeholder="Précisez une sous-catégorie (optionnel)"
                        className={sellerInputClass(isDark)}
                      />
                    )}
                  </div>
                </div>

                {/* Catégorie personnelle de la boutique */}
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold">
                      Catégorie dans MA boutique{' '}
                      <span className="text-[10px] opacity-65 font-normal">(optionnel — visible dans votre vitrine)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setCreatingShopCat((v) => !v)}
                      className="text-[11px] font-extrabold text-orange-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>{creatingShopCat ? 'Fermer' : '+ Créer une catégorie boutique'}</span>
                    </button>
                  </div>

                  <select
                    value={shopCategoryId}
                    onChange={(e) => setShopCategoryId(e.target.value)}
                    className={sellerInputClass(isDark)}
                  >
                    <option value="">Aucune section boutique (affiché dans « Tout »)</option>
                    {localShopCats.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.name}
                      </option>
                    ))}
                  </select>

                  {creatingShopCat && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={newShopCatName}
                        onChange={(e) => setNewShopCatName(e.target.value)}
                        placeholder="Ex: Calculatrices Pro, Packs Rentrée, Meilleures ventes..."
                        className={`flex-1 ${sellerInputClass(isDark)}`}
                      />
                      <button
                        type="button"
                        disabled={savingShopCat}
                        onClick={handleQuickCreateShopCat}
                        className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {savingShopCat ? 'Création...' : 'Créer & choisir'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Barre IA Fiche Produit (Mode Moyen Workers AI & Mode Puissant OpenRouter — Crédits IA) */}
              <div className={`p-3 rounded-2xl border space-y-2 ${isDark ? 'bg-[#131724] border-orange-500/30' : 'bg-orange-50/60 border-orange-200'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-black">
                    <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                    <span>Assistant IA Fiche Produit</span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 text-[9.5px] font-bold">
                      <Coins className="w-2.5 h-2.5" /> Crédits IA
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-zinc-900 border border-zinc-700/80">
                      <button
                        type="button"
                        onClick={() => setAiMode('standard')}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer ${
                          aiMode === 'standard' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Moyen
                      </button>
                      <button
                        type="button"
                        disabled={!powerStatus.powerModeEnabled}
                        onClick={() => setAiMode('powerful')}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer disabled:opacity-40 ${
                          aiMode === 'powerful' && powerStatus.powerModeEnabled
                            ? 'bg-gradient-to-r from-violet-600 to-orange-500 text-white'
                            : 'text-zinc-400 hover:text-amber-300'
                        }`}
                      >
                        <Zap className="w-2.5 h-2.5 text-amber-300" />
                        <span>Puissant</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(aiBusy)}
                      onClick={() => handleRunProductAi('optimize')}
                      className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                    >
                      {aiBusy === 'optimize' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                      <span>Optimiser</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(aiBusy)}
                      onClick={() => handleRunProductAi('translate_en')}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                        isDark ? 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200' : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                      }`}
                    >
                      {aiBusy === 'translate_en' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Languages className="w-3 h-3 text-sky-400" />}
                      <span>Traduire EN</span>
                    </button>
                  </div>
                </div>
                {aiError && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-semibold">
                    <span>{aiError}</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab: 'ai' } }));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-[10.5px] font-extrabold cursor-pointer shrink-0"
                    >
                      Recharger Crédits IA
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    Nom du produit <span className="text-orange-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Calculatrice scientifique Casio FX-991EX"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    Description détaillée <span className="text-orange-400">*</span>
                  </label>
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Décrivez les atouts, matériaux, contenu de la boîte, conseils d'utilisation..."
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    État du produit <span className="text-orange-400">*</span>
                  </label>
                  <select
                    value={conditionState}
                    onChange={(e) => setConditionState(e.target.value as any)}
                    className={sellerInputClass(isDark)}
                  >
                    <option value="neuf">Neuf</option>
                    <option value="occasion">Occasion</option>
                    <option value="reconditionne">Reconditionné</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Délai de préparation <span className="text-orange-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={prepDelay}
                    onChange={(e) => setPrepDelay(e.target.value)}
                    placeholder="Ex: 2h, 24h, 48h"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Origine <span className="text-orange-400">*</span>
                  </label>
                  <select
                    value={originType}
                    onChange={(e) => setOriginType(e.target.value as any)}
                    className={sellerInputClass(isDark)}
                  >
                    <option value="local">Produit local</option>
                    <option value="importe">Produit importé</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Pays d’origine / disponibilité <span className="text-orange-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={originCountry}
                    onChange={(e) => setOriginCountry(e.target.value)}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Marque <span className="text-[10px] opacity-60 font-normal">(optionnel)</span>
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Ex: Casio, Samsung, Nike, Artisanal"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Garantie <span className="text-[10px] opacity-60 font-normal">(optionnel)</span>
                  </label>
                  <input
                    type="text"
                    value={warranty}
                    onChange={(e) => setWarranty(e.target.value)}
                    placeholder="Ex: 3 mois, 1 an, Aucune"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    Référence interne SKU <span className="text-[10px] opacity-60 font-normal">(générée automatiquement)</span>
                  </label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className={sellerInputClass(isDark)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2 : PHOTOS (OBLIGATOIRE) & VIDÉO <= 60s (OPTIONNELLE, GÉRABLE & SUPPRIMABLE) */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-black">
                    Photos du produit <span className="text-orange-400">*</span>
                  </h4>
                  <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Ajoutez au moins 1 photo nette • Glissez-déposez pour définir la photo principale
                  </p>
                </div>
                <button
                  type="button"
                  disabled={uploadingMedia}
                  onClick={() => imgInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {uploadingMedia ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>Ajouter des photos</span>
                </button>
                <input
                  ref={imgInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handlePhotoUpload(e.target.files)}
                />
              </div>

              {images.length === 0 ? (
                <div
                  onClick={() => imgInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition ${
                    isDark ? 'border-[#29334d] hover:border-orange-500/60 bg-[#121622]' : 'border-slate-300 hover:border-orange-400 bg-slate-50'
                  }`}
                >
                  <Upload className="w-8 h-8 text-orange-400 mx-auto mb-2" />
                  <div className="text-xs font-bold">Cliquez pour importer une ou plusieurs photos (obligatoire)</div>
                  <div className="text-[11px] opacity-60 mt-1">La 1ʳᵉ photo sera l’image principale visible par les clients</div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {images.map((img, idx) => (
                    <div
                      key={idx}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx === null || dragIdx === idx) return;
                        const next = [...images];
                        const [moved] = next.splice(dragIdx, 1);
                        next.splice(idx, 0, moved);
                        setImages(next);
                        setDragIdx(null);
                      }}
                      className={`rounded-2xl border overflow-hidden relative group ${
                        idx === 0 ? 'border-orange-500 ring-2 ring-orange-500/30' : isDark ? 'border-[#252e44]' : 'border-slate-200'
                      }`}
                    >
                      <img src={img.url} alt="" className="w-full h-36 object-cover" />
                      <div className="absolute top-1.5 left-1.5 flex items-center gap-1">
                        <span className="p-1 rounded-lg bg-black/65 text-white cursor-grab">
                          <GripVertical className="w-3 h-3" />
                        </span>
                        {idx === 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-orange-500 text-white text-[9.5px] font-black">
                            Principale
                          </span>
                        )}
                      </div>
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...images];
                              const [chosen] = next.splice(idx, 1);
                              setImages([chosen, ...next]);
                            }}
                            className="p-1.5 rounded-lg bg-black/65 text-amber-400 hover:bg-black cursor-pointer"
                            title="Définir comme photo principale"
                          >
                            <Star className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 rounded-lg bg-black/65 text-rose-400 hover:bg-black cursor-pointer"
                          title="Supprimer cette photo"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="p-2 text-[10px] flex items-center justify-between gap-1 bg-black/45 text-white">
                        <span>Qualité : {img.quality || 'OK'}</span>
                        {img.warning && (
                          <span title={img.warning}>
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Bloc Vidéo rattachée à l'article : <= 60s strict, aperçu lecteur & suppression facile */}
              <div
                className={`p-4 rounded-2xl border space-y-3 ${
                  isDark ? 'bg-[#121622] border-[#252e44]' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-black flex items-center gap-1.5">
                      <Video className="w-4 h-4 text-orange-400" />
                      <span>Vidéo de démonstration de l’article</span>
                      <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold">Optionnel • Max 1 min (60s)</span>
                    </div>
                    <p className="text-[11px] opacity-70 mt-0.5">
                      Les acheteurs auront un bouton « Vidéo » sur votre article pour la regarder. Limite stricte : 60 secondes / 35 Mo max.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => vidInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/35 text-orange-400 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {uploadingMedia ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Video className="w-3.5 h-3.5" />}
                      <span>{videoUrl ? 'Remplacer la vidéo' : 'Importer une vidéo (<= 60s)'}</span>
                    </button>
                    {videoUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveVideo}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Supprimer la vidéo</span>
                      </button>
                    )}
                    <input
                      ref={vidInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,video/*"
                      className="hidden"
                      onChange={(e) => handleVideoUpload(e.target.files?.[0] || null)}
                    />
                  </div>
                </div>

                {videoUrl ? (
                  <div className="rounded-xl overflow-hidden bg-black border border-white/10 max-w-md">
                    <video
                      src={videoUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-56 object-contain"
                    />
                  </div>
                ) : (
                  <div className="text-[11px] opacity-65 italic">
                    Aucune vidéo attachée — côté acheteur, le bouton Vidéo indiquera « Pas de vidéo pour cet article ».
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 3 : DIMENSIONS INTELLIGENTES + CONVERTISSEUR + COLIS (OPTIONNEL) */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs flex items-center gap-2">
                <Info className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  Cette section est <strong>optionnelle</strong> : remplissez uniquement les mesures utiles (cm, poids, volume…) pour rassurer vos clients.
                </span>
              </div>

              <div className={`p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-[#242c40]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-xs font-black text-orange-400">
                  Dimensions adaptées à « {category} » (Convertisseur d’unités intégré)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {catSpec.fields.map((f) => {
                    const activeUnit = unitOverrides[f.key] || f.unit || '';
                    return (
                      <div key={f.key}>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold">
                            {f.label} {activeUnit ? `(${activeUnit})` : ''}
                          </label>
                          {f.unit && f.convertibleTo && (
                            <button
                              type="button"
                              onClick={() => handleToggleUnit(f.key, f.unit!, f.convertibleTo!)}
                              className="text-[10px] font-extrabold text-orange-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3 h-3" />
                              <span>{activeUnit === f.unit ? `→ ${f.convertibleTo}` : `→ ${f.unit}`}</span>
                            </button>
                          )}
                        </div>
                        {f.type === 'select' ? (
                          <select
                            value={dimensions[f.key] || ''}
                            onChange={(e) => setDimensions({ ...dimensions, [f.key]: e.target.value })}
                            className={sellerInputClass(isDark)}
                          >
                            <option value="">Choisir...</option>
                            {(f.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={f.type}
                            step="any"
                            value={dimensions[f.key] ?? ''}
                            onChange={(e) => setDimensions({ ...dimensions, [f.key]: e.target.value })}
                            placeholder={f.placeholder || ''}
                            className={sellerInputClass(isDark)}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Caractéristiques personnalisées */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black">Caractéristiques personnalisées (optionnel)</span>
                  <button
                    type="button"
                    onClick={() => setCustomSpecs((p) => [...p, { key: '', value: '', unit: '' }])}
                    className="px-2.5 py-1 rounded-lg bg-orange-500/15 text-orange-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Ajouter un champ</span>
                  </button>
                </div>
                {customSpecs.map((sp, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      placeholder="Nom (ex: Autonomie)"
                      value={sp.key}
                      onChange={(e) => setCustomSpecs((p) => p.map((x, idx) => (idx === i ? { ...x, key: e.target.value } : x)))}
                      className={`col-span-4 ${sellerInputClass(isDark)}`}
                    />
                    <input
                      type="text"
                      placeholder="Valeur (ex: 40)"
                      value={sp.value}
                      onChange={(e) => setCustomSpecs((p) => p.map((x, idx) => (idx === i ? { ...x, value: e.target.value } : x)))}
                      className={`col-span-5 ${sellerInputClass(isDark)}`}
                    />
                    <input
                      type="text"
                      placeholder="Unité (h)"
                      value={sp.unit || ''}
                      onChange={(e) => setCustomSpecs((p) => p.map((x, idx) => (idx === i ? { ...x, unit: e.target.value } : x)))}
                      className={`col-span-2 ${sellerInputClass(isDark)}`}
                    />
                    <button
                      type="button"
                      onClick={() => setCustomSpecs((p) => p.filter((_, idx) => idx !== i))}
                      className="col-span-1 p-2 text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION 4 : VARIANTES (OPTIONNEL) */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-black">Variantes du produit (optionnel)</h4>
                  <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Déclinez votre produit par Couleur, Taille, Capacité ou Modèle — chaque variante a son prix et son stock.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addVariant}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Ajouter une variante</span>
                </button>
              </div>

              {variants.length === 0 ? (
                <div className={`p-8 rounded-2xl border border-dashed text-center text-xs ${isDark ? 'border-[#252e44] text-slate-400' : 'border-slate-300 text-slate-500'}`}>
                  Aucune variante configurée (produit simple). Cliquez sur « Ajouter une variante » si cet article existe en plusieurs tailles, couleurs ou capacités.
                </div>
              ) : (
                <div className="space-y-3">
                  {variants.map((v, idx) => (
                    <div key={v.id} className={`p-3.5 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-[#252e44]' : 'bg-slate-50 border-slate-200'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-orange-400">Variante #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => setVariants((p) => p.filter((_, i) => i !== idx))}
                          className="text-rose-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Supprimer
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <input placeholder="Libellé (ex: Noir / XL)" value={v.label} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))} className={sellerInputClass(isDark)} />
                        <input placeholder="Couleur" value={v.color || ''} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, color: e.target.value } : x)))} className={sellerInputClass(isDark)} />
                        <input placeholder="Taille / Pointure" value={v.size || ''} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, size: e.target.value } : x)))} className={sellerInputClass(isDark)} />
                        <input placeholder="Capacité / Modèle" value={v.capacity || ''} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, capacity: e.target.value } : x)))} className={sellerInputClass(isDark)} />
                        <input type="number" placeholder="Prix (FCFA)" value={v.price} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, price: Number(e.target.value) } : x)))} className={sellerInputClass(isDark)} />
                        <input type="number" placeholder="Stock" value={v.stock} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, stock: Number(e.target.value) } : x)))} className={sellerInputClass(isDark)} />
                        <input placeholder="SKU variante" value={v.sku} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, sku: e.target.value } : x)))} className={`col-span-2 ${sellerInputClass(isDark)}`} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SECTION 5 : PRIX, PROMO AUTO POST-PUBLICATION, STOCK, TARIFS DÉGRESSIFS & MARGE */}
          {step === 5 && (
            <div className="space-y-4">
              {/* Règle Promo Post-Publication transparente */}
              {!isAlreadyPublished ? (
                <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-500/30 text-xs flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-black text-sky-300">Règle des promotions (prix barré & badge -%)</div>
                    <p className="opacity-85 mt-0.5">
                      Lors de la première publication, seul le prix normal s’affiche. Pour activer automatiquement un <strong>prix barré et un pourcentage de réduction (ex. -23%)</strong>, réduisez simplement le prix de ce produit après sa publication.
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                    financials.priceChangeStatus === 'reduced'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : financials.priceChangeStatus === 'increased'
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                      : 'bg-white/5 border-white/15'
                  }`}
                >
                  <TrendingDown className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  <div>
                    {financials.priceChangeStatus === 'reduced' ? (
                      <>
                        <div className="font-black text-emerald-300">
                          Promotion automatique activée : -{financials.discountPct} % !
                        </div>
                        <p className="mt-0.5">
                          Côté acheteur : prix affiché <strong>{formatFcfa(financials.curPrice)}</strong> avec ancien prix barré{' '}
                          <span className="line-through opacity-75">{formatFcfa(financials.previewCompareAt)}</span> et badge{' '}
                          <strong>-{financials.discountPct}%</strong>.
                        </p>
                      </>
                    ) : financials.priceChangeStatus === 'increased' ? (
                      <>
                        <div className="font-black text-amber-300">Hausse de prix détectée</div>
                        <p className="mt-0.5">
                          Le prix augmente par rapport au prix publié ({formatFcfa(prevPublishedPrice)}) : <strong>aucun prix barré ni badge promo</strong> ne sera affiché.
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="font-black">Produit déjà publié — Prix actuel : {formatFcfa(prevPublishedPrice)}</div>
                        <p className="opacity-80 mt-0.5">
                          Baissez le prix ci-dessous pour afficher automatiquement l’ancien prix barré et le badge <strong>-%</strong>. Si vous l’augmentez, aucune promo ne s’affichera.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2 sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    Prix de vente <span className="text-orange-400">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={priceNum}
                    onChange={(e) => setPriceNum(e.target.value)}
                    placeholder="Ex: 10000"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Devise</label>
                  <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={sellerInputClass(isDark)}>
                    <option value="FCFA">FCFA (XOF)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Stock disponible <span className="text-orange-400">*</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={stockQty}
                    onChange={(e) => setStockQty(e.target.value)}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Seuil alerte stock</label>
                  <input
                    type="number"
                    min={1}
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Prix de gros <span className="text-[10px] opacity-60 font-normal">(optionnel)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={wholesalePrice}
                    onChange={(e) => setWholesalePrice(e.target.value)}
                    placeholder="Ex: 8000"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Qté minimale commande</label>
                  <input
                    type="number"
                    min={1}
                    value={minOrderQty}
                    onChange={(e) => setMinOrderQty(e.target.value)}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Coût d’achat <span className="text-[10px] opacity-60 font-normal">(privé)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    placeholder="Ex: 5500"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="col-span-2 sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    Frais supplémentaires <span className="text-[10px] opacity-60 font-normal">(privé — emballage, transport)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={extraFees}
                    onChange={(e) => setExtraFees(e.target.value)}
                    placeholder="Ex: 500"
                    className={sellerInputClass(isDark)}
                  />
                </div>
              </div>

              {/* Calculateur de marge en direct */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-orange-500/10 to-transparent border border-emerald-500/30 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="opacity-65">Prix client final</div>
                  <div className="text-sm font-black mt-0.5">{formatFcfa(financials.curPrice)}</div>
                </div>
                <div>
                  <div className="opacity-65">Commission StudyCloud (0%)</div>
                  <div className="text-sm font-black text-emerald-400 mt-0.5">0 FCFA</div>
                </div>
                <div>
                  <div className="opacity-65">Bénéfice net estimé</div>
                  <div className={`text-sm font-black mt-0.5 ${financials.netMargin >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {formatFcfa(financials.netMargin)}
                  </div>
                </div>
                <div>
                  <div className="opacity-65">Marge bénéficiaire</div>
                  <div className={`text-sm font-black mt-0.5 ${financials.marginPct >= 20 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {financials.marginPct}%
                  </div>
                </div>
              </div>

              {/* Tarifs dégressifs selon quantité (appliqués automatiquement au checkout acheteur) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-black">Tarifs dégressifs par quantité (optionnel)</span>
                    <div className="text-[10.5px] opacity-65">Appliqués automatiquement côté acheteur dès que la quantité atteinte correspond au palier.</div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setTieredPricing((p) => [
                        ...p,
                        { min_qty: (p.length + 1) * 5, unit_price: Math.round((Number(priceNum) || 5000) * 0.9) },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-orange-500/15 text-orange-400 text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    + Ajouter un palier
                  </button>
                </div>
                {tieredPricing.map((tier, idx) => (
                  <div key={idx} className="grid grid-cols-11 gap-2 items-center">
                    <input
                      type="number"
                      min={2}
                      placeholder="À partir de X unités"
                      value={tier.min_qty}
                      onChange={(e) => setTieredPricing((p) => p.map((x, i) => (i === idx ? { ...x, min_qty: Number(e.target.value) } : x)))}
                      className={`col-span-5 ${sellerInputClass(isDark)}`}
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="Prix unitaire (FCFA)"
                      value={tier.unit_price}
                      onChange={(e) => setTieredPricing((p) => p.map((x, i) => (i === idx ? { ...x, unit_price: Number(e.target.value) } : x)))}
                      className={`col-span-5 ${sellerInputClass(isDark)}`}
                    />
                    <button
                      type="button"
                      onClick={() => setTieredPricing((p) => p.filter((_, i) => i !== idx))}
                      className="col-span-1 text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION 6 : VISIBILITÉ & PUBLICATION */}
          {step === 6 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold mb-1">Visibilité</label>
                <select value={visibility} onChange={(e) => setVisibility(e.target.value as any)} className={sellerInputClass(isDark)}>
                  <option value="public">Publique (visible sur StudyMarket)</option>
                  <option value="private">Privée (masquée du catalogue public)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Mode de publication</label>
                <select value={publishMode} onChange={(e) => setPublishMode(e.target.value as any)} className={sellerInputClass(isDark)}>
                  <option value="published">Publication immédiate</option>
                  <option value="draft">Enregistrer comme brouillon</option>
                  <option value="scheduled">Publication programmée (date & heure)</option>
                </select>
              </div>
              {publishMode === 'scheduled' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    Date & heure de mise en ligne automatique <span className="text-orange-400">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledPublishAt}
                    onChange={(e) => setScheduledPublishAt(e.target.value)}
                    className={sellerInputClass(isDark)}
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-bold mb-1">
                  Tags produit <span className="text-[10px] opacity-60 font-normal">(optionnel, séparés par virgules)</span>
                </label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="campus, rentrée, neuf, original"
                  className={sellerInputClass(isDark)}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">
                  Mots-clés de recherche <span className="text-[10px] opacity-60 font-normal">(optionnel)</span>
                </label>
                <input
                  type="text"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="calculatrice, scientifique, maths, examen"
                  className={sellerInputClass(isDark)}
                />
              </div>
            </div>
          )}

          {/* SECTION 7 : APERÇU CLIENT STUDYMARKET + SCORE QUALITÉ */}
          {step === 7 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className={`lg:col-span-7 p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-[#252e44]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[10.5px] font-black uppercase tracking-wider text-orange-400 flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5" /> Prévisualisation exacte côté acheteur ({shopName})
                </div>
                <div className="rounded-2xl overflow-hidden bg-white text-slate-900 border border-slate-200 shadow-lg">
                  <div className="aspect-[16/10] bg-slate-100 relative overflow-hidden">
                    {images[0] ? (
                      <img src={images[0].url} alt="" className="w-full h-full object-contain p-2" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-400">
                        <Package className="w-10 h-10" />
                      </div>
                    )}
                    {financials.discountPct > 0 && (
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-rose-600 text-white text-xs font-black">
                        -{financials.discountPct}%
                      </span>
                    )}
                    {videoUrl && !clearVideo && (
                      <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/80 text-white text-[10px] font-black flex items-center gap-1">
                        <Video className="w-3 h-3 text-orange-400" /> Vidéo
                      </span>
                    )}
                    <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10px] font-bold">
                      {category}{subcategory ? ` • ${subcategory}` : ''}
                    </span>
                  </div>
                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-black text-base leading-snug">{title || 'Nom du produit'}</h4>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                          Number(stockQty) > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {Number(stockQty) > 0 ? `En stock (${stockQty})` : 'Rupture'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-black text-slate-950">{formatFcfa(financials.curPrice)}</span>
                      {financials.previewCompareAt > financials.curPrice && (
                        <span className="text-xs line-through text-slate-400">{formatFcfa(financials.previewCompareAt)}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-3">{description || 'Description du produit...'}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
                      {brand && <span className="px-2 py-0.5 rounded-lg bg-slate-100 font-bold">Marque : {brand}</span>}
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 font-bold">État : {conditionState}</span>
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 font-bold">Prép : {prepDelay}</span>
                      {variants.length > 0 && (
                        <span className="px-2 py-0.5 rounded-lg bg-orange-100 text-orange-700 font-bold">
                          {variants.length} variante(s)
                        </span>
                      )}
                      {tieredPricing.length > 0 && (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 font-bold">
                          Tarifs dégressifs
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Score Qualité */}
              <div className={`lg:col-span-5 p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-[#252e44]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-orange-400" />
                    <span className="text-sm font-black">Score Qualité Fiche</span>
                  </div>
                  <span className="text-2xl font-black text-orange-400">{qualityAudit.score}/100</span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-700/40 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-orange-500 to-emerald-400 transition-all"
                    style={{ width: `${qualityAudit.score}%` }}
                  />
                </div>
                <div className="space-y-1.5">
                  {qualityAudit.checks.map((ck, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs">
                      {ck.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${ck.optional ? 'text-slate-400' : 'text-amber-400'}`} />
                      )}
                      <span className={ck.ok ? 'opacity-90' : ck.optional ? 'opacity-65' : 'text-amber-300 font-semibold'}>
                        {ck.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Pied de modale */}
        <div
          className={`px-4 sm:px-6 py-3 border-t flex items-center justify-between gap-2 shrink-0 ${
            isDark ? 'bg-[#0b0d14] border-[#1f2636]' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="px-3.5 py-2 rounded-xl border border-slate-500/30 text-xs font-bold disabled:opacity-35 cursor-pointer"
          >
            Précédent
          </button>
          <div className="flex items-center gap-2">
            {step < 7 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(7, s + 1))}
                className="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
              >
                Suivant →
              </button>
            )}
            <button
              type="button"
              disabled={saving || uploadingMedia}
              onClick={handleSubmit}
              className="px-4 sm:px-5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Tag className="w-3.5 h-3.5" />}
              <span>
                {editingProduct
                  ? 'Enregistrer'
                  : publishMode === 'draft'
                  ? 'Sauver brouillon'
                  : publishMode === 'scheduled'
                  ? 'Programmer'
                  : 'Publier le produit'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
