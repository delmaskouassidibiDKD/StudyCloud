/**
 * Formulaire Ultra-Complet de Publication & Édition Produit (8 Sections — Pages 10–16, 39, 41)
 * - 1. Infos générales + DKD AI Product Studio
 * - 2. Multi-photos + Drag & Drop + Qualité auto + Vidéo démo (<= 60s)
 * - 3. Dimensions intelligentes (12 catégories) + Convertisseur d'unités + Dimensions colis séparées
 * - 4. Variantes complètes (prix, promo, stock, SKU, photo, poids/dims)
 * - 5. Prix, promos, prix de gros, tarifs dégressifs, coût d'achat, commission & marge en direct
 * - 6. Catégorie, sous-catégorie, tags, mots-clés, visibilité, publication programmée
 * - 7. SEO & aperçu résultat de recherche
 * - 8. Prévisualisation client DKD-Market + Product Quality Score (0–100)
 */
import React, { useState, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  Star,
  Trash2,
  Plus,
  Sparkles,
  Loader2,
  ArrowLeftRight,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Video,
  GripVertical,
  Search,
  Package,
  Tag,
  ShieldCheck,
} from 'lucide-react';
import {
  SMART_PRODUCT_CATEGORIES,
  type CustomSpecItem,
  type ProductVariant,
  type SellerProduct,
  type TieredPriceRule,
} from './types';
import {
  SellerCenterAPI,
  analyzeImageQuality,
  askDkdSellerAi,
  convertMeasurementUnit,
  formatFcfa,
  getVideoDurationSeconds,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';
import { sellerInputClass } from './SellerUiPrimitives';

interface Props {
  open: boolean;
  onClose: () => void;
  editingProduct: SellerProduct | null;
  shopName: string;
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
  { id: 5, label: '5. Prix & Marge' },
  { id: 6, label: '6. Visibilité' },
  { id: 7, label: '7. SEO' },
  { id: 8, label: '8. Aperçu' },
];

export const ProductPublisherModal: React.FC<Props> = ({
  open,
  onClose,
  editingProduct,
  shopName,
  activeStoreId,
  isDark,
  onSaved,
  notify,
}) => {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const vidInputRef = useRef<HTMLInputElement>(null);

  // 1. Infos générales
  const [title, setTitle] = useState(editingProduct?.title || '');
  const [description, setDescription] = useState(editingProduct?.description || '');
  const [brand, setBrand] = useState(editingProduct?.brand || '');
  const [manufacturer, setManufacturer] = useState(editingProduct?.manufacturer || '');
  const [sku, setSku] = useState(editingProduct?.sku || `DKD-${Date.now().toString().slice(-6)}`);
  const [barcode, setBarcode] = useState(editingProduct?.barcode || '');
  const [originCountry, setOriginCountry] = useState(editingProduct?.origin_country || "Côte d'Ivoire");
  const [conditionState, setConditionState] = useState<'neuf' | 'occasion' | 'reconditionne'>(
    editingProduct?.condition_state || 'neuf'
  );
  const [warranty, setWarranty] = useState(editingProduct?.warranty || '3 mois');
  const [prepDelay, setPrepDelay] = useState(editingProduct?.prep_delay || '24h');
  const [originType, setOriginType] = useState<'local' | 'importe'>(editingProduct?.origin_type || 'local');

  // 2. Médias
  const [images, setImages] = useState<{ url: string; quality?: string; warning?: string }[]>(
    (editingProduct?.images || []).map((u) => ({ url: u, quality: 'Excellente' }))
  );
  const [videoUrl, setVideoUrl] = useState(editingProduct?.video_url || '');

  // 3. Catégorie & Dimensions intelligentes
  const initialCat =
    editingProduct?.category && SMART_PRODUCT_CATEGORIES[editingProduct.category]
      ? editingProduct.category
      : 'Électronique';
  const [category, setCategory] = useState(initialCat);
  const [subcategory, setSubcategory] = useState(
    editingProduct?.subcategory || SMART_PRODUCT_CATEGORIES[initialCat].subcategories[0]
  );
  const [dimensions, setDimensions] = useState<Record<string, any>>(editingProduct?.dimensions || {});
  const [unitOverrides, setUnitOverrides] = useState<Record<string, string>>({});
  const [customSpecs, setCustomSpecs] = useState<CustomSpecItem[]>(editingProduct?.custom_specs || []);
  const [pkgDims, setPkgDims] = useState<{ length_cm: string; width_cm: string; height_cm: string; weight_kg: string }>({
    length_cm: String(editingProduct?.package_dimensions?.length_cm || ''),
    width_cm: String(editingProduct?.package_dimensions?.width_cm || ''),
    height_cm: String(editingProduct?.package_dimensions?.height_cm || ''),
    weight_kg: String(editingProduct?.package_dimensions?.weight_kg || ''),
  });

  // 4. Variantes
  const [variants, setVariants] = useState<ProductVariant[]>(editingProduct?.variants || []);

  // 5. Prix & Commercialisation
  const [priceNum, setPriceNum] = useState<string>(String(editingProduct?.price_num || ''));
  const [currency, setCurrency] = useState(editingProduct?.currency || 'FCFA');
  const [promoPrice, setPromoPrice] = useState<string>(
    editingProduct?.promo_price ? String(editingProduct.promo_price) : ''
  );
  const [promoStart, setPromoStart] = useState(editingProduct?.promo_start || '');
  const [promoEnd, setPromoEnd] = useState(editingProduct?.promo_end || '');
  const [wholesalePrice, setWholesalePrice] = useState<string>(
    editingProduct?.wholesale_price ? String(editingProduct.wholesale_price) : ''
  );
  const [minOrderQty, setMinOrderQty] = useState<string>(String(editingProduct?.min_order_qty || 1));
  const [tieredPricing, setTieredPricing] = useState<TieredPriceRule[]>(
    editingProduct?.tiered_pricing || []
  );
  const [costPrice, setCostPrice] = useState<string>(
    editingProduct?.cost_price ? String(editingProduct.cost_price) : ''
  );
  const [extraFees, setExtraFees] = useState<string>(
    editingProduct?.extra_fees ? String(editingProduct.extra_fees) : ''
  );
  const [commissionRate, setCommissionRate] = useState<string>(String(editingProduct?.commission_rate ?? 5));
  const [stockQty, setStockQty] = useState<string>(String(editingProduct?.stock_qty ?? 10));
  const [lowStockThreshold, setLowStockThreshold] = useState<string>(
    String(editingProduct?.low_stock_threshold ?? 5)
  );

  // 6. Visibilité & Publication
  const [tagsText, setTagsText] = useState((editingProduct?.tags || []).join(', '));
  const [keywords, setKeywords] = useState(editingProduct?.keywords || '');
  const [targetAudience, setTargetAudience] = useState(editingProduct?.target_audience || 'Tous publics');
  const [availableCountries, setAvailableCountries] = useState(
    editingProduct?.available_countries || "Côte d'Ivoire, Sénégal, Bénin, Togo"
  );
  const [visibility, setVisibility] = useState<'public' | 'private'>(editingProduct?.visibility || 'public');
  const [publishMode, setPublishMode] = useState<'published' | 'draft' | 'scheduled'>(
    editingProduct?.status === 'draft'
      ? 'draft'
      : editingProduct?.status === 'scheduled'
      ? 'scheduled'
      : 'published'
  );
  const [scheduledPublishAt, setScheduledPublishAt] = useState(editingProduct?.scheduled_publish_at || '');

  // 7. SEO
  const [seoTitle, setSeoTitle] = useState(editingProduct?.seo_title || '');
  const [seoDescription, setSeoDescription] = useState(editingProduct?.seo_description || '');
  const [customSlug, setCustomSlug] = useState(editingProduct?.custom_slug || '');

  // Calculs financiers & Quality Score en direct
  const financials = useMemo(() => {
    const base = Number(priceNum) || 0;
    const promo = Number(promoPrice) || 0;
    const effective = promo > 0 && promo < base ? promo : base;
    const discountPct = base > 0 && promo > 0 && promo < base ? Math.round(((base - promo) / base) * 100) : 0;
    const comm = Math.round((effective * (Number(commissionRate) || 5)) / 100);
    const cost = Number(costPrice) || 0;
    const extra = Number(extraFees) || 0;
    const netMargin = Math.round(effective - cost - extra - comm);
    const marginPct = effective > 0 ? Math.round((netMargin / effective) * 100) : 0;
    return { base, promo, effective, discountPct, comm, netMargin, marginPct };
  }, [priceNum, promoPrice, commissionRate, costPrice, extraFees]);

  const qualityAudit = useMemo(() => {
    let score = 0;
    const checks: { ok: boolean; label: string }[] = [];
    const c1 = images.length >= 3;
    if (c1) score += 20;
    else if (images.length >= 1) score += 10;
    checks.push({ ok: c1, label: 'Au moins 3 photos HD du produit' });

    const c2 = title.trim().length >= 15;
    if (c2) score += 12;
    checks.push({ ok: c2, label: 'Titre descriptif (>= 15 caractères)' });

    const c3 = description.trim().length >= 120;
    if (c3) score += 16;
    else if (description.trim().length >= 40) score += 8;
    checks.push({ ok: c3, label: 'Description riche (>= 120 caractères)' });

    const c4 = Number(priceNum) > 0;
    if (c4) score += 10;
    checks.push({ ok: c4, label: 'Prix de vente défini' });

    const c5 = Object.values(dimensions).some((v) => String(v || '').trim() !== '') || customSpecs.length > 0;
    if (c5) score += 12;
    checks.push({ ok: c5, label: 'Dimensions & caractéristiques renseignées' });

    const c6 = Boolean(pkgDims.weight_kg || pkgDims.length_cm);
    if (c6) score += 6;
    checks.push({ ok: c6, label: 'Dimensions / poids du colis pour la livraison' });

    const c7 = Number(stockQty) > 0;
    if (c7) score += 8;
    checks.push({ ok: c7, label: 'Stock disponible (> 0)' });

    const c8 = sku.trim().length > 0;
    if (c8) score += 6;
    checks.push({ ok: c8, label: 'Référence SKU attribuée' });

    const c9 = Boolean(seoTitle.trim() || keywords.trim());
    if (c9) score += 5;
    checks.push({ ok: c9, label: 'SEO & mots-clés optimisés' });

    const c10 = Boolean(videoUrl.trim());
    if (c10) score += 5;
    checks.push({ ok: c10, label: 'Vidéo de démonstration ajoutée' });

    return { score: Math.min(100, score), checks };
  }, [images, title, description, priceNum, dimensions, customSpecs, pkgDims, stockQty, sku, seoTitle, keywords, videoUrl]);

  if (!open) return null;

  const catSpec = SMART_PRODUCT_CATEGORIES[category] || SMART_PRODUCT_CATEGORIES['Électronique'];

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      for (const file of Array.from(files).slice(0, 6)) {
        const qa = await analyzeImageQuality(file);
        try {
          const uploaded = await uploadSellerFileToR2(file, 'products');
          setImages((prev) => [
            ...prev,
            { url: uploaded.url, quality: qa.qualityLabel, warning: qa.warning },
          ]);
        } catch {
          setImages((prev) => [
            ...prev,
            { url: qa.previewUrl, quality: qa.qualityLabel, warning: qa.warning },
          ]);
        }
      }
      notify('Photo(s) ajoutée(s) et contrôlée(s) automatiquement !');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleVideoUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingMedia(true);
    try {
      const dur = await getVideoDurationSeconds(file);
      if (dur > 60) {
        notify(`Vidéo trop longue (${dur}s) — la règle DKD limite les vidéos produits à 60 secondes maximum.`);
        return;
      }
      const uploaded = await uploadSellerFileToR2(file, 'videos');
      setVideoUrl(uploaded.url);
      notify(`Vidéo de démonstration (${dur}s) envoyée sur Cloudflare R2 !`);
    } catch (err: any) {
      notify(err.message || 'Échec upload vidéo');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleAiStudioAssist = async (mode: 'optimize' | 'translate_en') => {
    if (!title.trim() && !description.trim()) {
      notify('Saisissez au moins un nom de produit avant de lancer DKD AI Product Studio.');
      return;
    }
    setAiBusy(true);
    try {
      const prompt =
        mode === 'translate_en'
          ? `Traduis en anglais commercial clair cette fiche produit (garde le format JSON strict {"title":"...","description":"...","seoTitle":"...","keywords":"..."}):\nTitre: ${title}\nDescription: ${description}`
          : `Améliore cette fiche produit pour DKD-Market (catégorie ${category}, prix ${priceNum || '?'} FCFA). Réponds UNIQUEMENT en JSON strict {"title":"titre vendeur clair","description":"description structurée convaincante >= 150 caractères","seoTitle":"titre SEO <= 60 car","seoDescription":"méta description <= 155 car","keywords":"5 à 8 mots-clés séparés par virgules"}.\nProduit actuel: ${title}\nDescription actuelle: ${description}`;
      const raw = await askDkdSellerAi(prompt, `Boutique: ${shopName} | Catégorie: ${category}`);
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        if (parsed.title) setTitle(String(parsed.title));
        if (parsed.description) setDescription(String(parsed.description));
        if (parsed.seoTitle) setSeoTitle(String(parsed.seoTitle));
        if (parsed.seoDescription) setSeoDescription(String(parsed.seoDescription));
        if (parsed.keywords) setKeywords(String(parsed.keywords));
        notify('DKD AI Product Studio a optimisé votre fiche — vérifiez puis validez !');
      } else {
        setDescription(raw.slice(0, 700));
        notify('Suggestion DKD AI appliquée dans la description.');
      }
    } catch (e: any) {
      notify(e.message || 'DKD AI Product Studio indisponible');
    } finally {
      setAiBusy(false);
    }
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
        promo_price: Number(promoPrice) || 0,
        stock: 5,
        sku: `${sku}-V${prev.length + 1}`,
        weight_kg: Number(pkgDims.weight_kg) || 0,
        image_url: images[0]?.url || '',
      },
    ]);
  };

  const handleSubmit = async () => {
    if (!title.trim()) {
      setStep(1);
      notify('Le nom du produit est obligatoire.');
      return;
    }
    if (!priceNum || Number(priceNum) <= 0) {
      setStep(5);
      notify('Veuillez définir un prix de vente valide.');
      return;
    }
    setSaving(true);
    try {
      await SellerCenterAPI.saveProduct({
        id: editingProduct?.id,
        title: title.trim(),
        description: description.trim(),
        price: `${Number(priceNum)} ${currency}`,
        currency,
        category,
        subcategory,
        images: images.map((i) => i.url),
        video_url: videoUrl.trim(),
        sku: sku.trim(),
        barcode: barcode.trim(),
        brand: brand.trim(),
        manufacturer: manufacturer.trim(),
        origin_country: originCountry.trim(),
        condition_state: conditionState,
        warranty: warranty.trim(),
        prep_delay: prepDelay.trim(),
        origin_type: originType,
        promo_price: Number(promoPrice) || 0,
        promo_start: promoStart,
        promo_end: promoEnd,
        wholesale_price: Number(wholesalePrice) || 0,
        min_order_qty: Math.max(1, Number(minOrderQty) || 1),
        cost_price: Number(costPrice) || 0,
        extra_fees: Number(extraFees) || 0,
        commission_rate: Number(commissionRate) || 5,
        stock_qty: Math.max(0, Number(stockQty) || 0),
        low_stock_threshold: Math.max(1, Number(lowStockThreshold) || 5),
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        keywords: keywords.trim(),
        target_audience: targetAudience.trim(),
        available_countries: availableCountries.trim(),
        visibility,
        status: publishMode,
        scheduled_publish_at: publishMode === 'scheduled' ? scheduledPublishAt : '',
        seo_title: seoTitle.trim() || title.trim(),
        seo_description: seoDescription.trim() || description.trim().slice(0, 160),
        custom_slug: customSlug.trim(),
        dimensions: { ...dimensions, _units: unitOverrides },
        package_dimensions: {
          length_cm: Number(pkgDims.length_cm) || 0,
          width_cm: Number(pkgDims.width_cm) || 0,
          height_cm: Number(pkgDims.height_cm) || 0,
          weight_kg: Number(pkgDims.weight_kg) || 0,
        },
        custom_specs: customSpecs.filter((s) => s.key.trim() && s.value.trim()),
        variants,
        tiered_pricing: tieredPricing.filter((t) => t.min_qty > 0 && t.unit_price > 0),
        store_id: activeStoreId === 'primary' ? '' : activeStoreId,
      });
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(editingProduct ? 'Fiche produit mise à jour dans D1 !' : 'Produit publié sur DKD-Market !');
      onSaved();
      onClose();
    } catch (e: any) {
      notify(e.message || 'Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs" onClick={onClose}>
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
                {editingProduct ? `Modifier : ${editingProduct.title}` : 'Publier un produit — Formulaire Intelligent'}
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
              8 sections intelligentes adaptées automatiquement à la catégorie « {category} »
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-white/10 cursor-pointer shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation 8 étapes */}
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
          {/* SECTION 1 : INFORMATIONS GÉNÉRALES + DKD AI PRODUCT STUDIO */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-orange-500/15 via-amber-500/10 to-transparent border border-orange-500/30 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-orange-400 shrink-0" />
                  <div className="text-xs">
                    <span className="font-black text-orange-400">DKD AI Product Studio</span>
                    <span className="opacity-80 ml-1.5">Améliorez titre, description, SEO et traduction en 1 clic</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAiStudioAssist('optimize')}
                    className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>Optimiser par IA</span>
                  </button>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAiStudioAssist('translate_en')}
                    className="px-2.5 py-1.5 rounded-xl border border-orange-500/35 text-orange-400 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Traduire EN
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold mb-1">Nom du produit *</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Casque Bluetooth ANC Pro Studio Sans Fil"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold mb-1">Description détaillée *</label>
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Décrivez les atouts, matériaux, contenu de la boîte, conseils d'utilisation..."
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Marque</label>
                  <input type="text" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Ex: Samsung, Nike, Artisanal" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Fabricant</label>
                  <input type="text" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} placeholder="Nom du fabricant" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Référence SKU unique</label>
                  <input type="text" value={sku} onChange={(e) => setSku(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Code-barres EAN / UPC (si disponible)</label>
                  <input type="text" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Ex: 3760123456789" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Pays de fabrication</label>
                  <input type="text" value={originCountry} onChange={(e) => setOriginCountry(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">État du produit</label>
                  <select value={conditionState} onChange={(e) => setConditionState(e.target.value as any)} className={sellerInputClass(isDark)}>
                    <option value="neuf">Neuf</option>
                    <option value="occasion">Occasion</option>
                    <option value="reconditionne">Reconditionné</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Garantie</label>
                  <input type="text" value={warranty} onChange={(e) => setWarranty(e.target.value)} placeholder="Ex: 6 mois, 1 an, Aucune" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Délai de préparation</label>
                  <input type="text" value={prepDelay} onChange={(e) => setPrepDelay(e.target.value)} placeholder="Ex: 2h, 24h, 48h" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Origine</label>
                  <select value={originType} onChange={(e) => setOriginType(e.target.value as any)} className={sellerInputClass(isDark)}>
                    <option value="local">Produit local</option>
                    <option value="importe">Produit importé</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2 : PHOTOS & VIDÉOS */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-black">Galerie Photos & Vidéo de démonstration</h4>
                  <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Glissez-déposez pour réorganiser l’ordre • Contrôle automatique de qualité • Vidéo max 60s
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => imgInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    {uploadingMedia ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    <span>Ajouter des photos</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => vidInputRef.current?.click()}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                      isDark ? 'bg-[#171c2b] border-[#283148] text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    <Video className="w-4 h-4 text-orange-400" />
                    <span>Vidéo démo</span>
                  </button>
                  <input ref={imgInputRef} type="file" multiple accept="image/*" className="hidden" onChange={(e) => handlePhotoUpload(e.target.files)} />
                  <input ref={vidInputRef} type="file" accept="video/*" className="hidden" onChange={(e) => handleVideoUpload(e.target.files?.[0] || null)} />
                </div>
              </div>

              {images.length === 0 ? (
                <div
                  onClick={() => imgInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition ${
                    isDark ? 'border-[#29334d] hover:border-orange-500/60 bg-[#121622]' : 'border-slate-300 hover:border-orange-400 bg-slate-50'
                  }`}
                >
                  <Upload className="w-8 h-8 text-orange-400 mx-auto mb-2" />
                  <div className="text-xs font-bold">Cliquez pour importer plusieurs photos haute résolution</div>
                  <div className="text-[11px] opacity-60 mt-1">La 1re photo sera votre photo principale sur DKD-Market</div>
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
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="p-2 text-[10px] flex items-center justify-between gap-1 bg-black/40 text-white">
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

              <div className="space-y-2 pt-2">
                <label className="block text-xs font-bold">URL Vidéo de démonstration (R2 ou lien direct — max 60s)</label>
                <input
                  type="text"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://... (ou utilisez le bouton Vidéo démo ci-dessus)"
                  className={sellerInputClass(isDark)}
                />
              </div>
            </div>
          )}

          {/* SECTION 3 : DIMENSIONS INTELLIGENTES (12 CATÉGORIES) + CONVERTISSEUR + COLIS */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Catégorie du produit (adapte les champs automatiquement)</label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const c = e.target.value;
                      setCategory(c);
                      setSubcategory(SMART_PRODUCT_CATEGORIES[c]?.subcategories?.[0] || '');
                    }}
                    className={sellerInputClass(isDark)}
                  >
                    {Object.keys(SMART_PRODUCT_CATEGORIES).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Sous-catégorie</label>
                  <select value={subcategory} onChange={(e) => setSubcategory(e.target.value)} className={sellerInputClass(isDark)}>
                    {catSpec.subcategories.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className={`p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-[#242c40]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-black text-orange-400">
                    Champs intelligents pour « {category} » (Convertisseur d’unités intégré)
                  </div>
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
                              title="Convertir automatiquement l'unité"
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

              {/* Dimensions du COLIS (séparées pour calcul frais de livraison) */}
              <div className={`p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-sky-500/30' : 'bg-sky-50/50 border-sky-200'}`}>
                <div className="text-xs font-black text-sky-400">
                  📦 Dimensions du colis emballé (distinctes du produit — calcul automatique des frais de livraison)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold mb-1">Longueur colis (cm)</label>
                    <input type="number" step="0.1" value={pkgDims.length_cm} onChange={(e) => setPkgDims({ ...pkgDims, length_cm: e.target.value })} className={sellerInputClass(isDark)} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">Largeur colis (cm)</label>
                    <input type="number" step="0.1" value={pkgDims.width_cm} onChange={(e) => setPkgDims({ ...pkgDims, width_cm: e.target.value })} className={sellerInputClass(isDark)} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">Hauteur colis (cm)</label>
                    <input type="number" step="0.1" value={pkgDims.height_cm} onChange={(e) => setPkgDims({ ...pkgDims, height_cm: e.target.value })} className={sellerInputClass(isDark)} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">Poids total colis (kg)</label>
                    <input type="number" step="0.01" value={pkgDims.weight_kg} onChange={(e) => setPkgDims({ ...pkgDims, weight_kg: e.target.value })} className={sellerInputClass(isDark)} />
                  </div>
                </div>
              </div>

              {/* Caractéristiques personnalisées */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black">Caractéristiques personnalisées</span>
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

          {/* SECTION 4 : VARIANTES */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-black">Variantes du produit (Couleur, Taille, Capacité, Matière, Modèle)</h4>
                  <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Chaque variante possède son propre prix, prix promo, stock, SKU, poids/dimensions et sa photo.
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
                  Aucune variante configurée (produit simple). Cliquez sur « Ajouter une variante » pour gérer couleurs, tailles ou capacités.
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
                        <input type="number" placeholder="Prix promo" value={v.promo_price || ''} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, promo_price: Number(e.target.value) } : x)))} className={sellerInputClass(isDark)} />
                        <input type="number" placeholder="Stock" value={v.stock} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, stock: Number(e.target.value) } : x)))} className={sellerInputClass(isDark)} />
                        <input placeholder="SKU variante" value={v.sku} onChange={(e) => setVariants((p) => p.map((x, i) => (i === idx ? { ...x, sku: e.target.value } : x)))} className={sellerInputClass(isDark)} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SECTION 5 : PRIX, PROMOS, GROS, TARIFS DÉGRESSIFS & MARGE EN DIRECT */}
          {step === 5 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Prix de vente *</label>
                  <input type="number" value={priceNum} onChange={(e) => setPriceNum(e.target.value)} placeholder="15000" className={sellerInputClass(isDark)} />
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
                  <label className="block text-xs font-bold mb-1">Prix promotionnel</label>
                  <input type="number" value={promoPrice} onChange={(e) => setPromoPrice(e.target.value)} placeholder="12500" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Réduction calculée</label>
                  <div className={`px-3 py-2 rounded-xl border text-xs font-black text-emerald-400 ${isDark ? 'bg-[#0b0e16] border-[#252d40]' : 'bg-emerald-50 border-emerald-200'}`}>
                    {financials.discountPct > 0 ? `-${financials.discountPct}%` : 'Aucune promo'}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Début promotion</label>
                  <input type="date" value={promoStart} onChange={(e) => setPromoStart(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Fin promotion</label>
                  <input type="date" value={promoEnd} onChange={(e) => setPromoEnd(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Prix de gros</label>
                  <input type="number" value={wholesalePrice} onChange={(e) => setWholesalePrice(e.target.value)} placeholder="10000" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Qté minimale commande</label>
                  <input type="number" min={1} value={minOrderQty} onChange={(e) => setMinOrderQty(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Stock disponible</label>
                  <input type="number" min={0} value={stockQty} onChange={(e) => setStockQty(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Seuil alerte stock</label>
                  <input type="number" min={1} value={lowStockThreshold} onChange={(e) => setLowStockThreshold(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Coût d’achat unitaire</label>
                  <input type="number" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} placeholder="7000" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Frais supplémentaires</label>
                  <input type="number" value={extraFees} onChange={(e) => setExtraFees(e.target.value)} placeholder="500" className={sellerInputClass(isDark)} />
                </div>
              </div>

              {/* Calculateur de marge en direct */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-orange-500/10 to-transparent border border-emerald-500/30 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="opacity-65">Prix client final</div>
                  <div className="text-sm font-black mt-0.5">{formatFcfa(financials.effective)}</div>
                </div>
                <div>
                  <div className="opacity-65">Commission DKD ({commissionRate}%)</div>
                  <div className="text-sm font-black text-amber-400 mt-0.5">-{formatFcfa(financials.comm)}</div>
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

              {/* Tarifs dégressifs selon quantité (Smart Bundle & Group Buying) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black">Tarifs dégressifs par quantité (ex: 5 articles = prix réduit)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setTieredPricing((p) => [
                        ...p,
                        { min_qty: (p.length + 1) * 5, unit_price: Math.round((Number(priceNum) || 5000) * 0.9) },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-orange-500/15 text-orange-400 text-[11px] font-bold cursor-pointer"
                  >
                    + Ajouter un palier
                  </button>
                </div>
                {tieredPricing.map((tier, idx) => (
                  <div key={idx} className="grid grid-cols-11 gap-2 items-center">
                    <input
                      type="number"
                      placeholder="À partir de X unités"
                      value={tier.min_qty}
                      onChange={(e) => setTieredPricing((p) => p.map((x, i) => (i === idx ? { ...x, min_qty: Number(e.target.value) } : x)))}
                      className={`col-span-5 ${sellerInputClass(isDark)}`}
                    />
                    <input
                      type="number"
                      placeholder="Prix unitaire (FCFA)"
                      value={tier.unit_price}
                      onChange={(e) => setTieredPricing((p) => p.map((x, i) => (i === idx ? { ...x, unit_price: Number(e.target.value) } : x)))}
                      className={`col-span-5 ${sellerInputClass(isDark)}`}
                    />
                    <button type="button" onClick={() => setTieredPricing((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-rose-400 cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECTION 6 : CATÉGORIE & VISIBILITÉ */}
          {step === 6 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold mb-1">Tags produit (séparés par virgules)</label>
                <input type="text" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="promo, tendance, campus, original" className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Mots-clés de recherche</label>
                <input type="text" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="casque bluetooth, écouteurs, audio" className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Public cible</label>
                <input type="text" value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Pays de disponibilité</label>
                <input type="text" value={availableCountries} onChange={(e) => setAvailableCountries(e.target.value)} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Visibilité</label>
                <select value={visibility} onChange={(e) => setVisibility(e.target.value as any)} className={sellerInputClass(isDark)}>
                  <option value="public">Publique (visible sur DKD-Market)</option>
                  <option value="private">Privée (lien direct uniquement)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Publication</label>
                <select value={publishMode} onChange={(e) => setPublishMode(e.target.value as any)} className={sellerInputClass(isDark)}>
                  <option value="published">Publication immédiate</option>
                  <option value="draft">Enregistrer comme brouillon</option>
                  <option value="scheduled">Publication programmée</option>
                </select>
              </div>
              {publishMode === 'scheduled' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">Date & heure de publication programmée</label>
                  <input type="datetime-local" value={scheduledPublishAt} onChange={(e) => setScheduledPublishAt(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
              )}
            </div>
          )}

          {/* SECTION 7 : RÉFÉRENCEMENT (SEO) */}
          {step === 7 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">Titre SEO</label>
                  <input type="text" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} placeholder={title || 'Titre optimisé recherche'} className={sellerInputClass(isDark)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">Description SEO (méta)</label>
                  <textarea rows={3} value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} placeholder="Description concise qui donne envie de cliquer..." className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">URL personnalisée (slug)</label>
                  <input
                    type="text"
                    value={customSlug}
                    onChange={(e) => setCustomSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                    placeholder="mon-produit-phare"
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Mots-clés SEO</label>
                  <input type="text" value={keywords} onChange={(e) => setKeywords(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
              </div>

              {/* Aperçu résultat de recherche */}
              <div className={`p-4 rounded-2xl border space-y-1 ${isDark ? 'bg-[#121622] border-[#252e44]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[10px] font-black uppercase tracking-wider text-orange-400 flex items-center gap-1">
                  <Search className="w-3 h-3" /> Aperçu du résultat de recherche DKD-Market
                </div>
                <div className="text-xs text-emerald-400 font-mono truncate">
                  https://dkd-market.com/p/{customSlug || sku.toLowerCase()}
                </div>
                <div className="text-sm font-bold text-sky-400 truncate">
                  {seoTitle || title || 'Titre de votre produit'} — {shopName}
                </div>
                <div className={`text-xs line-clamp-2 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  {seoDescription || description || 'Votre description SEO apparaîtra ici devant les acheteurs.'}
                </div>
              </div>
            </div>
          )}

          {/* SECTION 8 : PRÉVISUALISATION CLIENT DKD-MARKET + SCORE DE QUALITÉ */}
          {step === 8 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Aperçu Carte Client */}
              <div className={`lg:col-span-7 p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-[#252e44]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[10.5px] font-black uppercase tracking-wider text-orange-400 flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5" /> Prévisualisation client sur DKD-Market
                </div>
                <div className="rounded-2xl overflow-hidden bg-white text-slate-900 border border-slate-200 shadow-lg">
                  <div className="aspect-[16/10] bg-slate-100 relative overflow-hidden">
                    {images[0] ? (
                      <img src={images[0].url} alt="" className="w-full h-full object-cover" />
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
                    <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10px] font-bold">
                      {category} • {subcategory}
                    </span>
                  </div>
                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-black text-base leading-snug">{title || 'Nom du produit'}</h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold shrink-0">
                        {Number(stockQty) > 0 ? `En stock (${stockQty})` : 'Rupture'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-black text-orange-600">{formatFcfa(financials.effective)}</span>
                      {financials.discountPct > 0 && (
                        <span className="text-xs line-through text-slate-400">{formatFcfa(financials.base)}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-3">{description || 'Description du produit...'}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
                      {brand && <span className="px-2 py-0.5 rounded-lg bg-slate-100 font-bold">Marque : {brand}</span>}
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 font-bold">État : {conditionState}</span>
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 font-bold">Prép : {prepDelay}</span>
                      {variants.length > 0 && <span className="px-2 py-0.5 rounded-lg bg-orange-100 text-orange-700 font-bold">{variants.length} variante(s)</span>}
                    </div>
                  </div>
                </div>
              </div>

              {/* Product Quality Score (Page 39) */}
              <div className={`lg:col-span-5 p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-[#121622] border-[#252e44]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-orange-400" />
                    <span className="text-sm font-black">Product Quality Score</span>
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
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                      <span className={ck.ok ? 'opacity-90' : 'text-amber-300 font-semibold'}>{ck.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Pied de modale (Navigation Précédent / Suivant / Publier) */}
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
            {step < 8 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(8, s + 1))}
                className="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
              >
                Suivant →
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={handleSubmit}
              className="px-4 sm:px-5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Tag className="w-3.5 h-3.5" />}
              <span>{editingProduct ? 'Enregistrer' : publishMode === 'draft' ? 'Sauver brouillon' : 'Publier sur DKD-Market'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
