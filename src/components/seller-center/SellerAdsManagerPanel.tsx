/**
 * ============================================================================
 * STUDYMARKET — GESTIONNAIRE PUBLICITAIRE ENTREPRISE (SELLER CENTER)
 * ============================================================================
 * - 4 formats : Produit Sponsorisé, Bannière Carrousel, Boutique à la Une, Vente Flash
 * - 4 cibles : Certains produits, Tous les produits, Une catégorie, La boutique
 * - 2 modèles : Packs Forfaitaires StudyMarket + Performance CPC / CPM
 * - Carte Pub Virtuelle Visa liée au compte D1 + Convertisseur multi-devises
 * - Paiement Paystack intégré (Wave, Orange Money, MTN MoMo, Visa/Mastercard)
 * - Design professionnel sans emoji ni artifice
 * ============================================================================
 */
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Megaphone,
  Plus,
  RefreshCw,
  Pause,
  Play,
  Square,
  Trash2,
  Eye,
  MousePointerClick,
  ShoppingBag,
  TrendingUp,
  Target,
  Store,
  LayoutTemplate,
  Zap,
  Layers,
  CheckCircle2,
  Clock,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  CreditCard,
  Search,
  Upload,
  ChevronRight,
  ChevronLeft,
  SlidersHorizontal,
  BarChart3,
  FileText,
  X,
  Loader2,
  ArrowUpRight,
  Monitor,
  Smartphone,
  Info,
  Copy,
  RotateCcw,
} from 'lucide-react';
import { SellerCard, sellerInputClass } from './SellerUiPrimitives';
import {
  StudyMarketAdVisaCard,
  FALLBACK_AD_CURRENCIES,
  formatConvertedAdMoney,
  type AdCurrencySpec,
  type AdWalletState,
} from './StudyMarketAdVisaCard';
import { StudyCloudPaymentView, type StudyCloudPaymentTarget } from '../StudyCloudPaymentView';
import {
  getPaymentGatewayConfig,
  readCachedPaymentGatewayConfig,
  type PaymentGatewayConfig,
} from '../../services/paystackBillingApi';
import { SellerCenterAPI, uploadSellerFileToR2 } from '../../services/sellerCenterApi';
import {
  AdBannerTemplateCard,
  getAdTemplateSpec,
  getDefaultTemplateForAdFormat,
  getSponsoredProductThemeStyle,
  getTemplatesForAdFormat,
} from '../marketplace/AdBannerTemplateCard';
import type { SellerBootstrapData } from './types';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

type AdSubTab = 'overview' | 'create' | 'offers' | 'ledger';
type AdFormat = 'sponsored_product' | 'carousel_banner' | 'featured_shop' | 'flash_deal';
type TargetScope = 'selected_products' | 'all_shop_products' | 'category' | 'shop';
type BillingModel = 'pack_duration' | 'pack_views' | 'cpc' | 'cpm';
type CardCustomizationMode = 'collective' | 'individual';

interface ProductCardFormConfig {
  theme: string;
  headline: string;
  subtitle: string;
  badge: string;
  cta: string;
  image_url: string;
  flash_discount_pct: number;
  flash_original_price: number;
  flash_promo_price: number;
}

const AD_FORMAT_CARDS: Array<{
  id: AdFormat;
  title: string;
  subtitle: string;
  placements: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'sponsored_product',
    title: 'Produit Sponsorisé',
    subtitle: 'Remonte vos articles en tête des recherches, de l’Accueil et des produits similaires.',
    placements: 'Accueil · Recherche · Catégories · Produits similaires',
    Icon: Target,
  },
  {
    id: 'carousel_banner',
    title: 'Bannière Carrousel',
    subtitle: 'Affiche une bannière visuelle grand format dans le carrousel défilant de l’Accueil.',
    placements: 'Carrousel Accueil · Mini-bannière Catégories',
    Icon: LayoutTemplate,
  },
  {
    id: 'featured_shop',
    title: 'Boutique à la Une',
    subtitle: 'Met votre marque en tête du menu Boutiques, de vos spécialités et des suggestions.',
    placements: 'Carrousel Boutiques · Spécialités · Recherche',
    Icon: Store,
  },
  {
    id: 'flash_deal',
    title: 'Vente Flash Sponsorisée',
    subtitle: 'Carte compte à rebours avec prix barré et pourcentage de réduction sur l’Accueil et Offres.',
    placements: 'Carrousel Accueil · Onglet Offres Flash',
    Icon: Zap,
  },
];

const OBJECTIVE_OPTIONS = [
  { id: 'sales', label: 'Ventes & commandes', desc: 'Optimisé pour convertir en commandes' },
  { id: 'clicks', label: 'Trafic & clics', desc: 'Attire des visiteurs qualifiés vers vos fiches' },
  { id: 'views', label: 'Notoriété & vues', desc: 'Maximise l’exposition de vos offres' },
  { id: 'messages', label: 'Messages ClipTok', desc: 'Génère des discussions directes avec les acheteurs' },
  { id: 'followers', label: 'Abonnés boutique', desc: 'Développe votre communauté sur StudyMarket' },
] as const;

const FORMAT_LABELS: Record<string, string> = {
  sponsored_product: 'Produit Sponsorisé',
  carousel_banner: 'Bannière Carrousel',
  featured_shop: 'Boutique à la Une',
  flash_deal: 'Vente Flash',
};

const SCOPE_LABELS: Record<string, string> = {
  selected_products: 'Produits sélectionnés',
  all_shop_products: 'Tous les produits de la boutique',
  category: 'Catégorie ciblée',
  shop: 'La boutique elle-même',
};

const BILLING_LABELS: Record<string, string> = {
  pack_duration: 'Pack Durée',
  pack_views: 'Pack Vues',
  cpc: 'Performance CPC (au clic)',
  cpm: 'Performance CPM (1 000 vues)',
};

const LEDGER_LABELS: Record<string, string> = {
  welcome_gift: 'Crédit cadeau de bienvenue',
  admin_gift: 'Crédit cadeau administrateur',
  admin_adjust: 'Ajustement administrateur',
  paystack_topup: 'Recharge Paystack vérifiée',
  campaign_lock: 'Allocation budget campagne',
  campaign_spend: 'Consommation campagne',
  campaign_refund: 'Restitution budget non consommé',
  campaign_release: 'Libération solde campagne',
  free_privileged_campaign: 'Campagne Privilège Gratuite (Priorité basse)',
};

function getCampaignBadgeInfo(c: any): { label: string; cls: string } {
  if (c.payment_status === 'pending_payment') {
    return { label: 'Paiement en attente', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30' };
  }
  if (c.approval_status === 'rejected') {
    return { label: 'Refusée (remboursée)', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
  }
  if (c.approval_status === 'suspended') {
    return { label: 'Suspendue (Admin)', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
  }
  if (c.status === 'completed') {
    return { label: 'Terminée', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' };
  }
  if (c.status === 'stopped') {
    return { label: 'Arrêtée', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' };
  }
  if (c.approval_status === 'pending_review') {
    return { label: 'En validation Admin', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' };
  }
  if (c.status === 'paused') {
    return { label: 'En pause', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' };
  }
  return { label: 'Active · En diffusion', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
}

export const SellerAdsManagerPanel: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [subTab, setSubTab] = useState<AdSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof SellerCenterAPI.getAdsDashboard>> | null>(null);
  const [currency, setCurrency] = useState<string>('XOF');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [detailCampaign, setDetailCampaign] = useState<any | null>(null);
  const [busyCampId, setBusyCampId] = useState<string>('');

  // Passerelle Paystack
  const [paymentConfig, setPaymentConfig] = useState<PaymentGatewayConfig>(() => readCachedPaymentGatewayConfig());
  const [activePaymentTarget, setActivePaymentTarget] = useState<StudyCloudPaymentTarget | null>(null);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [customRechargeAmount, setCustomRechargeAmount] = useState<number>(5000);

  // Assistant Création de Campagne (4 étapes)
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [previewDevice, setPreviewDevice] = useState<'pc' | 'mobile'>('pc');
  const [productSearch, setProductSearch] = useState('');
  const [uploadingCreative, setUploadingCreative] = useState(false);
  const [uploadingProductCardId, setUploadingProductCardId] = useState<string>('');
  const [activeProductCardId, setActiveProductCardId] = useState<string>('');
  const [submittingCampaign, setSubmittingCampaign] = useState(false);
  const [form, setForm] = useState({
    name: '',
    ad_format: 'sponsored_product' as AdFormat,
    objective: 'sales' as 'sales' | 'clicks' | 'views' | 'messages' | 'followers',
    target_scope: 'selected_products' as TargetScope,
    target_ids: [] as string[],
    target_category: '',
    billing_model: 'pack_duration' as BillingModel,
    plan_id: '',
    duration_days: 7,
    daily_budget: 1000,
    target_impressions: 5000,
    start_date: new Date().toISOString().slice(0, 10),
    keywords: '',
    country: data.shopProfile?.country || "Côte d'Ivoire",
    city: data.shopProfile?.city || 'Abidjan',
    school: '',
    creative_headline: '',
    creative_subtitle: '',
    creative_badge: '',
    creative_cta: '',
    creative_image_url: '',
    creative_theme: getDefaultTemplateForAdFormat('sponsored_product'),
    card_customization_mode: 'collective' as CardCustomizationMode,
    product_cards: {} as Record<string, ProductCardFormConfig>,
    flash_discount_pct: 20,
    flash_original_price: 0,
    flash_promo_price: 0,
    flash_end_at: '',
    payment_mode: 'auto' as 'auto' | 'wallet' | 'paystack_diff' | 'paystack_full',
  });

  const loadAdsDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const [res, payCfg] = await Promise.all([
          SellerCenterAPI.getAdsDashboard(),
          getPaymentGatewayConfig(false).catch(() => readCachedPaymentGatewayConfig()),
        ]);
        if (res?.success) {
          setDashboard(res);
          if (res.wallet?.preferred_currency) {
            setCurrency(res.wallet.preferred_currency);
          }
        }
        if (payCfg) setPaymentConfig(payCfg);
      } catch (err: any) {
        notify(err?.message || 'Impossible de charger les données publicitaires.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    loadAdsDashboard(false);
  }, [loadAdsDashboard]);

  // Synchronisation après un paiement Paystack réussi
  useEffect(() => {
    const onPaymentVerified = () => {
      loadAdsDashboard(true);
      onRefresh();
      window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
    };
    window.addEventListener('studycloud_payment_verified', onPaymentVerified);
    return () => window.removeEventListener('studycloud_payment_verified', onPaymentVerified);
  }, [loadAdsDashboard, onRefresh]);

  const currenciesMap: Record<string, AdCurrencySpec> = dashboard?.currencies || FALLBACK_AD_CURRENCIES;
  const fmt = useCallback(
    (fcfa: number) => formatConvertedAdMoney(fcfa, currency, currenciesMap),
    [currency, currenciesMap]
  );

  const handleCurrencyChange = async (code: string) => {
    setCurrency(code);
    try {
      await SellerCenterAPI.setAdCardCurrency(code);
    } catch {
      // Non-bloquant
    }
  };

  const wallet: AdWalletState = dashboard?.wallet || {
    user_id: '',
    card_bin: '4532',
    card_number_last4: '0000',
    gift_balance_fcfa: 0,
    paid_balance_fcfa: 0,
    available_balance_fcfa: 0,
    reserved_balance_fcfa: 0,
    total_card_value_fcfa: 0,
    total_gifted_fcfa: 0,
    total_recharged_fcfa: 0,
    total_spent_fcfa: 0,
    welcome_credit_granted: false,
    welcome_credit_granted_at: '',
    preferred_currency: 'XOF',
    is_free_ads_enabled: false,
    active_allocations: [],
  };
  const isFreePrivilegedAccount = Boolean(wallet.is_free_ads_enabled);

  const campaigns = dashboard?.campaigns || [];
  const plans = dashboard?.plans || [];
  const ledger = dashboard?.ledger || [];
  const dailyStats = dashboard?.dailyStats || [];
  const adConfig = dashboard?.config || {
    welcome_ad_credit_fcfa: 2000,
    default_cpc_fcfa: 25,
    default_cpm_fcfa: 500,
    min_daily_budget_fcfa: 500,
    max_daily_budget_fcfa: 500000,
    moderation_mode: 'manual',
    auto_approve_verified_shops: 0,
  };

  const publishedProducts = useMemo(
    () => (data.products || []).filter((p) => p.status === 'published' && p.visibility !== 'private'),
    [data.products]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    publishedProducts.forEach((p) => {
      if (p.category) set.add(p.category);
      if (Array.isArray(p.categories)) p.categories.forEach((c) => c && set.add(c));
    });
    (data.marketplaceCategories || []).forEach((c) => {
      if (c?.name) set.add(c.name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [publishedProducts, data.marketplaceCategories]);

  const filteredProductsForPicker = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return publishedProducts;
    return publishedProducts.filter(
      (p) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q)
    );
  }, [publishedProducts, productSearch]);

  // KPI globaux réels
  const kpis = useMemo(() => {
    const totalImpressions = campaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
    const totalClicks = campaigns.reduce((s, c) => s + Number(c.clicks || 0), 0);
    const totalCart = campaigns.reduce((s, c) => s + Number(c.add_to_cart || 0), 0);
    const totalCliptok = campaigns.reduce((s, c) => s + Number(c.cliptok_leads || 0), 0);
    const totalOrders = campaigns.reduce((s, c) => s + Number(c.orders_generated || 0), 0);
    const totalRevenue = campaigns.reduce((s, c) => s + Number(c.revenue_generated || 0), 0);
    const totalSpent = campaigns.reduce((s, c) => s + Number(c.spent || 0), 0);
    const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
    const roas = totalSpent > 0 ? totalRevenue / totalSpent : 0;
    const activeCount = campaigns.filter((c) => c.status === 'active' && c.approval_status === 'approved' && c.payment_status === 'paid').length;
    const pendingCount = campaigns.filter((c) => c.approval_status === 'pending_review' && c.payment_status === 'paid').length;
    return {
      totalImpressions,
      totalClicks,
      totalCart,
      totalCliptok,
      totalOrders,
      totalRevenue,
      totalSpent,
      ctr,
      roas,
      activeCount,
      pendingCount,
    };
  }, [campaigns]);

  const filteredCampaigns = useMemo(() => {
    if (statusFilter === 'all') return campaigns;
    if (statusFilter === 'active') {
      return campaigns.filter((c) => c.status === 'active' && c.approval_status === 'approved' && c.payment_status === 'paid');
    }
    if (statusFilter === 'pending_review') {
      return campaigns.filter((c) => c.approval_status === 'pending_review' && c.payment_status === 'paid');
    }
    if (statusFilter === 'pending_payment') {
      return campaigns.filter((c) => c.payment_status === 'pending_payment');
    }
    if (statusFilter === 'paused') {
      return campaigns.filter((c) => c.status === 'paused' && c.payment_status === 'paid');
    }
    if (statusFilter === 'completed') {
      return campaigns.filter((c) => c.status === 'completed' || c.status === 'stopped');
    }
    if (statusFilter === 'rejected') {
      return campaigns.filter((c) => c.approval_status === 'rejected' || c.approval_status === 'suspended');
    }
    return campaigns;
  }, [campaigns, statusFilter]);

  // Calcul temps réel du coût estimé du formulaire (aligné avec le serveur)
  const selectedPlanObj = useMemo(() => plans.find((p) => p.id === form.plan_id) || null, [plans, form.plan_id]);
  const estimatedCostFcfa = useMemo(() => {
    if ((form.billing_model === 'pack_duration' || form.billing_model === 'pack_views') && selectedPlanObj) {
      return Math.max(500, Math.round(Number(selectedPlanObj.price || 0)));
    }
    if (form.billing_model === 'pack_views') {
      return Math.max(500, Math.round((Math.max(1000, form.target_impressions) / 1000) * adConfig.default_cpm_fcfa));
    }
    if (form.billing_model === 'pack_duration') {
      const rateByFormat: Record<AdFormat, number> = {
        sponsored_product: 800,
        flash_deal: 1500,
        featured_shop: 1200,
        carousel_banner: 1500,
      };
      return Math.max(500, Math.round((rateByFormat[form.ad_format] || 800) * Math.max(1, form.duration_days)));
    }
    return Math.max(500, Math.round(Math.max(adConfig.min_daily_budget_fcfa, form.daily_budget) * Math.max(1, form.duration_days)));
  }, [form, selectedPlanObj, adConfig]);

  const missingWalletFcfa = Math.max(0, estimatedCostFcfa - wallet.available_balance_fcfa);

  // Liste exacte des produits inclus dans la campagne selon la portée choisie
  const campaignTargetProducts = useMemo(() => {
    if (form.target_scope === 'shop') return [];
    if (form.target_scope === 'selected_products') {
      return form.target_ids
        .map((id) => publishedProducts.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p));
    }
    if (form.target_scope === 'category') {
      const catNeedle = form.target_category.trim().toLowerCase();
      if (!catNeedle) return [];
      return publishedProducts.filter(
        (p) =>
          String(p.category || '').toLowerCase() === catNeedle ||
          (Array.isArray(p.categories) && p.categories.some((c) => String(c || '').toLowerCase() === catNeedle))
      );
    }
    return publishedProducts;
  }, [form.target_scope, form.target_ids, form.target_category, publishedProducts]);

  // Produit actuellement sélectionné pour l'édition individuelle ou l'aperçu
  const activeEditingProduct = useMemo(() => {
    if (campaignTargetProducts.length === 0) return null;
    return campaignTargetProducts.find((p) => p.id === activeProductCardId) || campaignTargetProducts[0];
  }, [campaignTargetProducts, activeProductCardId]);

  useEffect(() => {
    if (campaignTargetProducts.length === 0) {
      if (activeProductCardId) setActiveProductCardId('');
      return;
    }
    if (!campaignTargetProducts.some((p) => p.id === activeProductCardId)) {
      setActiveProductCardId(campaignTargetProducts[0].id);
    }
  }, [campaignTargetProducts, activeProductCardId]);

  // Produit principal sélectionné pour l'aperçu temps réel
  const primarySelectedProduct = activeEditingProduct || publishedProducts[0] || null;

  const formatTemplates = useMemo(() => getTemplatesForAdFormat(form.ad_format), [form.ad_format]);

  const makeDefaultProductCard = useCallback(
    (prod: (typeof publishedProducts)[number]): ProductCardFormConfig => {
      const basePrice = Number(prod.price_num || 0);
      const pct = Math.max(0, Number(form.flash_discount_pct || 20));
      const promoCalc = basePrice > 0 && pct > 0 ? Math.max(100, Math.round(basePrice * (1 - pct / 100))) : 0;
      return {
        theme: form.creative_theme || getDefaultTemplateForAdFormat(form.ad_format),
        headline: prod.title || form.creative_headline || '',
        subtitle: form.creative_subtitle || '',
        badge: form.creative_badge || '',
        cta: form.creative_cta || '',
        image_url: '',
        flash_discount_pct: pct,
        flash_original_price: basePrice,
        flash_promo_price: promoCalc,
      };
    },
    [form.ad_format, form.creative_theme, form.creative_headline, form.creative_subtitle, form.creative_badge, form.creative_cta, form.flash_discount_pct]
  );

  const updateProductCardField = useCallback(
    (prod: (typeof publishedProducts)[number], patch: Partial<ProductCardFormConfig>) => {
      setForm((f) => {
        const current = f.product_cards[prod.id] || makeDefaultProductCard(prod);
        return {
          ...f,
          product_cards: {
            ...f.product_cards,
            [prod.id]: {
              ...current,
              ...patch,
            },
          },
        };
      });
    },
    [makeDefaultProductCard]
  );

  const activeIndividualConfig = useMemo<ProductCardFormConfig | null>(() => {
    if (!activeEditingProduct) return null;
    return form.product_cards[activeEditingProduct.id] || makeDefaultProductCard(activeEditingProduct);
  }, [activeEditingProduct, form.product_cards, makeDefaultProductCard]);

  const customizedProductsCount = useMemo(() => {
    if (form.card_customization_mode !== 'individual') return 0;
    return campaignTargetProducts.filter((p) => Boolean(form.product_cards[p.id])).length;
  }, [form.card_customization_mode, campaignTargetProducts, form.product_cards]);

  const collectiveGalleryImages = useMemo(() => {
    const imgs: string[] = [];
    if (form.creative_image_url) imgs.push(form.creative_image_url);
    for (const p of campaignTargetProducts) {
      const u = p.images?.[0] || p.imageUrl || '';
      if (u && !imgs.includes(u)) imgs.push(u);
      if (imgs.length >= 4) break;
    }
    if (imgs.length === 0) {
      const fallback = data.shopProfile?.shop_banner_url || data.shopProfile?.shop_avatar_url || '';
      if (fallback) imgs.push(fallback);
    }
    return imgs;
  }, [form.creative_image_url, campaignTargetProducts, data.shopProfile]);

  const previewImage =
    form.card_customization_mode === 'individual' && activeEditingProduct && form.target_scope !== 'shop'
      ? activeIndividualConfig?.image_url ||
        activeEditingProduct.images?.[0] ||
        activeEditingProduct.imageUrl ||
        form.creative_image_url ||
        data.shopProfile?.shop_banner_url ||
        data.shopProfile?.shop_avatar_url ||
        ''
      : form.creative_image_url ||
        primarySelectedProduct?.images?.[0] ||
        primarySelectedProduct?.imageUrl ||
        data.shopProfile?.shop_banner_url ||
        data.shopProfile?.shop_avatar_url ||
        '';

  const handleUploadCreativeImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      notify('Image trop lourde (maximum 6 Mo).');
      return;
    }
    setUploadingCreative(true);
    try {
      const up = await uploadSellerFileToR2(file, 'branding');
      if (up?.url) {
        setForm((f) => ({ ...f, creative_image_url: up.url }));
        notify('Visuel publicitaire téléversé avec succès.');
      }
    } catch (err: any) {
      notify(err?.message || 'Erreur lors du téléversement du visuel.');
    } finally {
      setUploadingCreative(false);
      e.target.value = '';
    }
  };

  const handleUploadProductCardImage = async (
    prod: (typeof publishedProducts)[number],
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      notify('Image trop lourde (maximum 6 Mo).');
      return;
    }
    setUploadingProductCardId(prod.id);
    try {
      const up = await uploadSellerFileToR2(file, 'branding');
      if (up?.url) {
        updateProductCardField(prod, { image_url: up.url });
        notify(`Visuel personnalisé enregistré pour « ${prod.title} ».`);
      }
    } catch (err: any) {
      notify(err?.message || 'Erreur lors du téléversement du visuel produit.');
    } finally {
      setUploadingProductCardId('');
      e.target.value = '';
    }
  };

  const openPaystackForRecharge = (amountFcfa: number, title?: string, planId?: string) => {
    const safeAmt = Math.max(500, Math.round(amountFcfa));
    setRechargeModalOpen(false);
    setActivePaymentTarget({
      productType: 'app',
      productId: planId || 'studymarket_ad_custom_topup',
      productName: title || `Recharge Carte Pub StudyMarket (${safeAmt.toLocaleString('fr-FR')} FCFA)`,
      subtitle: 'Crédité immédiatement sur votre Carte Pub Visa StudyMarket liée à votre compte',
      appKey: 'studymarket',
      amountFcfa: safeAmt,
      billingCycle: 'one_time',
      billingMode: 'manual',
      durationDays: 30,
      customAmountFcfa: planId ? undefined : safeAmt,
    });
  };

  const openPaystackForCampaign = (campId: string, campName: string, amountDueFcfa: number, useWalletBalance: boolean) => {
    setActivePaymentTarget({
      productType: 'app',
      productId: 'studymarket_ad_campaign_pay',
      productName: `Campagne StudyMarket — ${campName}`,
      subtitle: useWalletBalance
        ? 'Complément de paiement sécurisé (complète votre solde Carte Pub)'
        : 'Règlement intégral de votre campagne publicitaire',
      appKey: 'studymarket',
      amountFcfa: Math.max(100, Math.round(amountDueFcfa)),
      billingCycle: 'one_time',
      billingMode: 'manual',
      durationDays: Math.max(1, form.duration_days),
      adCampaignId: campId,
      useWalletBalance,
    });
  };

  const handleSubmitCampaign = async () => {
    if (submittingCampaign) return;
    if (form.target_scope === 'selected_products' && form.target_ids.length === 0) {
      notify('Sélectionnez au moins un produit à promouvoir.');
      setWizardStep(2);
      return;
    }
    if (form.target_scope === 'category' && !form.target_category) {
      notify('Choisissez une catégorie cible.');
      setWizardStep(2);
      return;
    }

    const effectivePaymentMode = isFreePrivilegedAccount
      ? 'wallet'
      : form.payment_mode === 'paystack_full'
      ? 'paystack_full'
      : form.payment_mode === 'paystack_diff'
      ? 'paystack'
      : wallet.available_balance_fcfa >= estimatedCostFcfa
      ? 'wallet'
      : 'paystack';

    const flashEndIso =
      form.ad_format === 'flash_deal' && form.flash_end_at
        ? (() => {
            const parsed = Date.parse(form.flash_end_at);
            return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
          })()
        : '';

    const effectiveCardMode: CardCustomizationMode =
      form.target_scope === 'shop' ? 'collective' : form.card_customization_mode;
    const productCardsPayload: Record<string, ProductCardFormConfig> = {};
    if (effectiveCardMode === 'individual') {
      for (const p of campaignTargetProducts) {
        if (form.product_cards[p.id]) {
          productCardsPayload[p.id] = form.product_cards[p.id];
        }
      }
    }

    setSubmittingCampaign(true);
    try {
      const res = await SellerCenterAPI.saveAdCampaign({
        name: form.name.trim() || form.creative_headline.trim() || `${FORMAT_LABELS[form.ad_format]} — ${data.shopProfile?.shop_name || 'Boutique'}`,
        ad_format: form.ad_format,
        objective: form.objective,
        target_scope: form.target_scope,
        target_ids: form.target_scope === 'selected_products' ? form.target_ids : [],
        target_category: form.target_scope === 'category' ? form.target_category : '',
        billing_model: form.billing_model,
        plan_id: form.plan_id || '',
        duration_days: selectedPlanObj ? selectedPlanObj.duration_days : form.duration_days,
        daily_budget: form.daily_budget,
        target_impressions: form.target_impressions,
        start_date: form.start_date,
        keywords: form.keywords,
        targeting: {
          country: form.country,
          city: form.city,
          school: form.school,
          category: form.target_category,
        },
        creative_headline: form.creative_headline.trim(),
        creative_subtitle: form.creative_subtitle.trim(),
        creative_badge: form.creative_badge.trim(),
        creative_cta: form.creative_cta.trim(),
        creative_image_url: form.creative_image_url,
        creative_theme: form.creative_theme,
        card_customization_mode: effectiveCardMode,
        product_cards: productCardsPayload,
        flash_discount_pct: form.ad_format === 'flash_deal' ? form.flash_discount_pct : 0,
        flash_original_price: form.ad_format === 'flash_deal' ? form.flash_original_price : 0,
        flash_promo_price: form.ad_format === 'flash_deal' ? form.flash_promo_price : 0,
        flash_end_at: flashEndIso,
        payment_mode: effectivePaymentMode,
      });

      if (res.requiresPayment && res.amountDueFcfa && res.amountDueFcfa > 0) {
        notify('Campagne préparée. Finalisez le règlement sécurisé pour la soumettre à validation.');
        openPaystackForCampaign(
          res.id,
          form.name.trim() || FORMAT_LABELS[form.ad_format],
          res.amountDueFcfa,
          res.useWalletBalance !== false
        );
      } else {
        notify(
          res.is_free_privileged_ad
            ? 'Campagne publiée gratuitement en direct (priorité basse derrière les publicités payantes).'
            : res.approval_status === 'approved'
            ? 'Campagne réglée sur votre Carte Pub et diffusée en direct sur StudyMarket.'
            : 'Campagne réglée sur votre Carte Pub et transmise pour validation par l’administrateur.'
        );
        setSubTab('overview');
        setWizardStep(1);
        window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
      }
      await loadAdsDashboard(true);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de créer cette campagne.');
    } finally {
      setSubmittingCampaign(false);
    }
  };

  const handleCampaignStatusAction = async (camp: any, nextStatus: 'active' | 'paused' | 'stopped') => {
    setBusyCampId(camp.id);
    try {
      const res = await SellerCenterAPI.setAdStatus(camp.id, nextStatus);
      const refundNote =
        res.refunded_fcfa && res.refunded_fcfa > 0
          ? ` Solde restitué sur votre Carte Pub : ${fmt(res.refunded_fcfa)}.`
          : '';
      notify(
        nextStatus === 'active'
          ? 'Campagne réactivée en direct.'
          : nextStatus === 'paused'
          ? 'Campagne mise en pause.'
          : `Campagne arrêtée.${refundNote}`
      );
      window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
      await loadAdsDashboard(true);
    } catch (err: any) {
      notify(err?.message || 'Impossible de modifier le statut.');
    } finally {
      setBusyCampId('');
    }
  };

  const handleDeleteDraft = async (campId: string) => {
    setBusyCampId(campId);
    try {
      await SellerCenterAPI.deleteAdDraft(campId);
      notify('Brouillon supprimé.');
      await loadAdsDashboard(true);
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer ce brouillon.');
    } finally {
      setBusyCampId('');
    }
  };

  const selectOfferForBuilder = (plan: (typeof plans)[number]) => {
    if (plan.ad_format === 'wallet_credit') {
      openPaystackForRecharge(plan.price, plan.name, plan.id);
      return;
    }
    const fmtId: AdFormat =
      plan.ad_format === 'carousel_banner' ||
      plan.ad_format === 'featured_shop' ||
      plan.ad_format === 'flash_deal'
        ? plan.ad_format
        : 'sponsored_product';
    setForm((f) => ({
      ...f,
      ad_format: fmtId,
      target_scope: fmtId === 'featured_shop' ? 'shop' : f.target_scope,
      card_customization_mode: fmtId === 'featured_shop' ? 'collective' : f.card_customization_mode,
      creative_theme: getDefaultTemplateForAdFormat(fmtId),
      billing_model: 'pack_duration',
      plan_id: plan.id,
      duration_days: plan.duration_days || 7,
      name: `${plan.name} — ${data.shopProfile?.shop_name || 'Boutique'}`,
    }));
    setWizardStep(2);
    setSubTab('create');
  };

  const maxDailyImp = useMemo(
    () => Math.max(1, ...dailyStats.map((d) => Math.max(d.impressions, d.clicks))),
    [dailyStats]
  );

  const selectedThemeSpec = getAdTemplateSpec(form.creative_theme);

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* En-tête exécutif */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-orange-500" />
            <span>Publicités &amp; Marketing StudyMarket</span>
          </h2>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Pilotez vos campagnes sponsorisées, votre Carte Pub Visa et vos performances réelles en direct.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadAdsDashboard(true)}
            disabled={refreshing}
            className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
              isDark
                ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setWizardStep(1);
              setSubTab('create');
            }}
            className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            <span>Nouvelle campagne</span>
          </button>
        </div>
      </div>

      {/* Bandeau Compte Privilège Publicités Gratuites (activé par l'Admin) */}
      {isFreePrivilegedAccount && (
        <div
          className={`rounded-2xl border px-4 py-3 flex items-start gap-3 text-xs ${
            isDark
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-black">
              Compte Privilège Publicités Gratuites activé (Priorité Basse)
            </div>
            <p className="opacity-85 leading-relaxed">
              Toutes les fonctionnalités publicitaires (4 formats, 4 cibles, Ventes Flash) sont accessibles gratuitement (0 FCFA) avec diffusion immédiate. Vos annonces passent automatiquement après toutes les campagnes payantes des vendeurs et s’affichent en tête lorsqu’aucune publicité payante n’est active.
            </p>
          </div>
        </div>
      )}

      {/* Barre de navigation interne propre (zéro emoji) */}
      <div className={`flex flex-wrap gap-1.5 p-1.5 rounded-2xl border ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
        {(
          [
            { id: 'overview', label: 'Vue d’ensemble & Campagnes', Icon: BarChart3, count: campaigns.length },
            { id: 'create', label: 'Créer une publicité', Icon: Plus },
            { id: 'offers', label: 'Offres StudyMarket', Icon: Layers, count: plans.length },
            { id: 'ledger', label: 'Relevé & Sécurité', Icon: ShieldCheck, count: ledger.length },
          ] as const
        ).map((tab) => {
          const Icon = tab.Icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                active
                  ? 'bg-orange-600 text-white shadow-sm'
                  : isDark
                  ? 'text-slate-300 hover:bg-white/5'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {'count' in tab && typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    active ? 'bg-white/20 text-white' : isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loading && !dashboard ? (
        <SellerCard isDark={isDark} className="p-10 flex flex-col items-center justify-center gap-2 text-xs">
          <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
          <span className="opacity-75 font-semibold">Chargement sécurisé de votre espace publicitaire...</span>
        </SellerCard>
      ) : (
        <>
          {/* ============================================================== */}
          {/* ONGLET 1 : VUE D'ENSEMBLE, CARTE PUB VISA & CAMPAGNES          */}
          {/* ============================================================== */}
          {subTab === 'overview' && (
            <div className="space-y-4">
              {/* Grille supérieure : Carte Visa à gauche + KPI & Graphique à droite */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-5">
                  <StudyMarketAdVisaCard
                    wallet={wallet}
                    shopName={data.shopProfile?.shop_name || 'Ma Boutique'}
                    currency={currency}
                    currencies={currenciesMap}
                    onChangeCurrency={handleCurrencyChange}
                    onRechargeClick={() => setRechargeModalOpen(true)}
                    onViewOffersClick={() => setSubTab('offers')}
                    onViewLedgerClick={() => setSubTab('ledger')}
                    isDark={isDark}
                  />
                </div>

                <div className="xl:col-span-7 space-y-4">
                  {/* 6 KPI réels */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {[
                      {
                        label: 'Impressions vérifiées',
                        value: kpis.totalImpressions.toLocaleString('fr-FR'),
                        sub: `${kpis.activeCount} campagne${kpis.activeCount > 1 ? 's' : ''} active${kpis.activeCount > 1 ? 's' : ''}`,
                        Icon: Eye,
                        accent: 'text-sky-500',
                      },
                      {
                        label: 'Clics & Taux CTR',
                        value: kpis.totalClicks.toLocaleString('fr-FR'),
                        sub: `CTR moyen : ${kpis.ctr.toFixed(2)}%`,
                        Icon: MousePointerClick,
                        accent: 'text-orange-500',
                      },
                      {
                        label: 'Panier & ClipTok',
                        value: (kpis.totalCart + kpis.totalCliptok).toLocaleString('fr-FR'),
                        sub: `${kpis.totalCart} paniers · ${kpis.totalCliptok} contacts`,
                        Icon: ShoppingBag,
                        accent: 'text-indigo-500',
                      },
                      {
                        label: 'Commandes attribuées',
                        value: kpis.totalOrders.toLocaleString('fr-FR'),
                        sub: kpis.pendingCount > 0 ? `${kpis.pendingCount} en validation Admin` : 'Suivi en temps réel',
                        Icon: CheckCircle2,
                        accent: 'text-emerald-500',
                      },
                      {
                        label: 'CA généré & ROAS',
                        value: fmt(kpis.totalRevenue),
                        sub: `Rentabilité ROAS : ${kpis.roas.toFixed(2)}x`,
                        Icon: TrendingUp,
                        accent: 'text-emerald-500',
                      },
                      {
                        label: 'Total dépensé pub',
                        value: fmt(kpis.totalSpent),
                        sub: `Engagé restant : ${fmt(wallet.reserved_balance_fcfa)}`,
                        Icon: CreditCard,
                        accent: 'text-amber-500',
                      },
                    ].map((kpi) => {
                      const Icon = kpi.Icon;
                      return (
                        <SellerCard key={kpi.label} isDark={isDark} className="p-3.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className={`text-[10.5px] font-bold uppercase tracking-wide truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {kpi.label}
                            </span>
                            <Icon className={`w-4 h-4 shrink-0 ${kpi.accent}`} />
                          </div>
                          <div className="text-base sm:text-lg font-black tabular-nums truncate">{kpi.value}</div>
                          <div className={`text-[10.5px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {kpi.sub}
                          </div>
                        </SellerCard>
                      );
                    })}
                  </div>

                  {/* Graphique d'évolution journalière réelle */}
                  <SellerCard isDark={isDark} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-wider">Évolution journalière (30 derniers jours)</h3>
                        <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Impressions uniques, clics vérifiés et commandes attribuées par jour
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-[10.5px] font-bold">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" /> Impressions
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded-sm bg-orange-500" /> Clics
                        </span>
                      </div>
                    </div>

                    {dailyStats.length === 0 ? (
                      <div className={`py-8 text-center text-xs rounded-xl border border-dashed ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                        Les courbes apparaîtront automatiquement dès les premières impressions et clics réels sur vos campagnes.
                      </div>
                    ) : (
                      <div className="h-36 flex items-end gap-1.5 pt-2 overflow-x-auto">
                        {dailyStats.map((d) => {
                          const impH = Math.max(6, Math.round((d.impressions / maxDailyImp) * 100));
                          const clkH = Math.max(4, Math.round((d.clicks / maxDailyImp) * 100));
                          return (
                            <div
                              key={d.day}
                              className="flex-1 min-w-[26px] flex flex-col items-center gap-1 group"
                              title={`${d.day} : ${d.impressions} vues, ${d.clicks} clics, ${d.orders} cmd, ${fmt(d.spent)} dépensés`}
                            >
                              <div className="w-full h-24 flex items-end justify-center gap-0.5">
                                <div className="w-2.5 rounded-t bg-sky-500/80 group-hover:bg-sky-400 transition-all" style={{ height: `${impH}%` }} />
                                <div className="w-2.5 rounded-t bg-orange-500/90 group-hover:bg-orange-400 transition-all" style={{ height: `${clkH}%` }} />
                              </div>
                              <span className="text-[9.5px] opacity-60 font-mono">{d.day.slice(5)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </SellerCard>
                </div>
              </div>

              {/* Liste complète des campagnes avec filtres et tous leurs paramètres */}
              <SellerCard isDark={isDark} className="p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <h3 className="text-sm font-black">Vos campagnes publicitaires ({filteredCampaigns.length})</h3>
                    <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Chaque demande est vérifiée par l’administrateur avant diffusion. En cas de refus, 100 % du montant est recrédité automatiquement sur votre Carte Pub.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: 'Toutes' },
                      { id: 'active', label: 'Actives' },
                      { id: 'pending_review', label: 'En validation' },
                      { id: 'pending_payment', label: 'À régler' },
                      { id: 'paused', label: 'En pause' },
                      { id: 'completed', label: 'Terminées' },
                      { id: 'rejected', label: 'Refusées' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                          statusFilter === f.id
                            ? 'bg-orange-600 text-white'
                            : isDark
                            ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredCampaigns.length === 0 ? (
                  <div className={`py-10 text-center rounded-2xl border border-dashed space-y-2.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                    <Megaphone className="w-8 h-8 mx-auto text-orange-500/60" />
                    <div className="text-sm font-bold">Aucune campagne dans cette vue</div>
                    <p className={`text-xs max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Lancez votre première campagne Produit Sponsorisé, Bannière Carrousel, Boutique à la Une ou Vente Flash en utilisant votre crédit cadeau ou Paystack.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setWizardStep(1);
                        setSubTab('create');
                      }}
                      className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Créer une campagne
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredCampaigns.map((c) => {
                      const badge = getCampaignBadgeInfo(c);
                      const pctConsumed =
                        c.total_budget > 0
                          ? Math.min(100, Math.max(0, Math.round((c.spent / c.total_budget) * 100)))
                          : 0;
                      const isBusy = busyCampId === c.id;

                      return (
                        <div
                          key={c.id}
                          className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 transition ${
                            isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50/70 border-slate-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              {c.creative_image_url ? (
                                <img
                                  src={c.creative_image_url}
                                  alt={c.name}
                                  className="w-12 h-12 rounded-xl object-cover border border-white/10 shrink-0 bg-slate-800"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-xl bg-orange-500/15 border border-orange-500/25 text-orange-500 flex items-center justify-center shrink-0">
                                  <Megaphone className="w-5 h-5" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h4 className="text-sm font-black truncate">{c.name}</h4>
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                  {Boolean(c.is_free_privileged_ad) && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-500/15 text-amber-400 border-amber-500/30">
                                      Privilège Gratuit · Priorité Basse
                                    </span>
                                  )}
                                </div>
                                <div className={`text-[11px] mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                                  <span className="font-semibold">{FORMAT_LABELS[c.ad_format] || c.ad_format}</span>
                                  <span>·</span>
                                  <span>{SCOPE_LABELS[c.target_scope] || c.target_scope}</span>
                                  {c.target_scope === 'selected_products' && (
                                    <span>({(c.target_ids || []).length} produit{(c.target_ids || []).length > 1 ? 's' : ''})</span>
                                  )}
                                  {c.target_scope === 'category' && c.target_category && <span>({c.target_category})</span>}
                                  <span>·</span>
                                  <span>
                                    {c.card_customization_mode === 'individual'
                                      ? 'Cartes individuelles / produit'
                                      : `Carte collective (${getAdTemplateSpec(c.creative_theme).shortLabel})`}
                                  </span>
                                  <span>·</span>
                                  <span>{BILLING_LABELS[c.billing_model] || c.billing_model}</span>
                                  <span>·</span>
                                  <span>{c.start_date} → {c.end_date}</span>
                                </div>
                                {c.approval_status === 'rejected' && c.rejection_reason && (
                                  <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-400 text-[11px] flex items-center gap-1.5">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>Motif de refus : {c.rejection_reason} (montant recrédité sur votre Carte Pub)</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Actions campagne */}
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setDetailCampaign(c)}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                  isDark ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" /> Paramètres
                              </button>

                              {c.payment_status === 'pending_payment' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openPaystackForCampaign(
                                        c.id,
                                        c.name,
                                        Math.max(100, c.total_budget - wallet.available_balance_fcfa),
                                        true
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" /> Payer maintenant
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDeleteDraft(c.id)}
                                    className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer"
                                    title="Supprimer ce brouillon"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}

                              {c.payment_status === 'paid' && c.approval_status === 'approved' && c.status === 'active' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleCampaignStatusAction(c, 'paused')}
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border border-amber-500/30 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Pause className="w-3.5 h-3.5" /> Pause
                                </button>
                              )}

                              {c.payment_status === 'paid' && c.approval_status === 'approved' && c.status === 'paused' && (c.remaining_budget_fcfa > 0 || Boolean(c.is_free_privileged_ad)) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleCampaignStatusAction(c, 'active')}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5" /> Reprendre
                                </button>
                              )}

                              {c.payment_status === 'paid' &&
                                (c.status === 'active' || c.status === 'paused') &&
                                (c.approval_status === 'approved' || c.approval_status === 'pending_review') && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleCampaignStatusAction(c, 'stopped')}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Square className="w-3 h-3" /> Arrêter
                                  </button>
                                )}
                            </div>
                          </div>

                          {/* Barre de consommation + Métriques temps réel */}
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center pt-2 border-t border-slate-500/15">
                            <div className="lg:col-span-5 space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-bold">
                                <span className="opacity-75">Consommé : {fmt(c.spent)}</span>
                                <span className="text-orange-500">Restant : {fmt(c.remaining_budget_fcfa)}</span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all"
                                  style={{ width: `${pctConsumed}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[10px] opacity-65">
                                <span>Budget total : {fmt(c.total_budget)}</span>
                                <span>{pctConsumed}% utilisé</span>
                              </div>
                            </div>

                            <div className="lg:col-span-7 grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
                              {[
                                { k: 'Vues', v: Number(c.impressions || 0).toLocaleString('fr-FR') },
                                { k: 'Clics', v: Number(c.clicks || 0).toLocaleString('fr-FR') },
                                { k: 'CTR', v: `${Number(c.ctr || 0).toFixed(1)}%` },
                                { k: 'Commandes', v: Number(c.orders_generated || 0).toLocaleString('fr-FR') },
                                { k: 'ROAS', v: `${Number(c.roas || 0).toFixed(2)}x` },
                              ].map((m) => (
                                <div
                                  key={m.k}
                                  className={`rounded-xl px-2 py-1.5 border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-slate-200'}`}
                                >
                                  <div className="text-[9.5px] uppercase font-bold opacity-60">{m.k}</div>
                                  <div className="text-xs font-black tabular-nums">{m.v}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </SellerCard>
            </div>
          )}

          {/* ============================================================== */}
          {/* ONGLET 2 : ASSISTANT DE CRÉATION (4 ÉTAPES + APERÇU PC/MOBILE) */}
          {/* ============================================================== */}
          {subTab === 'create' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Formulaire guidé en 4 étapes */}
              <SellerCard isDark={isDark} className="xl:col-span-7 p-4 sm:p-5 space-y-5">
                {/* Indicateur d'étapes */}
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { n: 1 as const, label: '1. Format' },
                    { n: 2 as const, label: '2. Cible' },
                    { n: 3 as const, label: '3. Visuel & Ciblage' },
                    { n: 4 as const, label: '4. Budget & Paiement' },
                  ].map((st) => (
                    <button
                      key={st.n}
                      type="button"
                      onClick={() => setWizardStep(st.n)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold text-center transition cursor-pointer border ${
                        wizardStep === st.n
                          ? 'bg-orange-600 text-white border-orange-500'
                          : wizardStep > st.n
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : isDark
                          ? 'bg-slate-900 text-slate-400 border-slate-800'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* ÉTAPE 1 : FORMAT & OBJECTIF */}
                {wizardStep === 1 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-black">Choisissez votre format publicitaire</h3>
                      <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Tous les formats sont connectés directement aux emplacements réels de StudyMarket.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {AD_FORMAT_CARDS.map((card) => {
                        const Icon = card.Icon;
                        const active = form.ad_format === card.id;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() =>
                              setForm((f) => {
                                const validForFmt = getTemplatesForAdFormat(card.id);
                                const keepTheme = validForFmt.some((t) => t.id === f.creative_theme)
                                  ? f.creative_theme
                                  : getDefaultTemplateForAdFormat(card.id);
                                return {
                                  ...f,
                                  ad_format: card.id,
                                  target_scope:
                                    card.id === 'featured_shop'
                                      ? 'shop'
                                      : f.target_scope === 'shop'
                                      ? 'selected_products'
                                      : f.target_scope,
                                  card_customization_mode:
                                    card.id === 'featured_shop' ? 'collective' : f.card_customization_mode,
                                  creative_theme: keepTheme,
                                };
                              })
                            }
                            className={`p-3.5 rounded-2xl border text-left space-y-2 transition cursor-pointer ${
                              active
                                ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/40'
                                : isDark
                                ? 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                                : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${active ? 'bg-orange-600 text-white' : 'bg-orange-500/15 text-orange-500'}`}>
                                <Icon className="w-4 h-4" />
                              </div>
                              {active && <CheckCircle2 className="w-4 h-4 text-orange-500" />}
                            </div>
                            <div className="text-xs font-black">{card.title}</div>
                            <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                              {card.subtitle}
                            </p>
                            <div className="text-[10px] font-bold text-orange-500 pt-0.5">{card.placements}</div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-2 pt-2">
                      <label className="text-xs font-black block">Objectif principal de la campagne</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {OBJECTIVE_OPTIONS.map((obj) => (
                          <button
                            key={obj.id}
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, objective: obj.id }))}
                            className={`px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                              form.objective === obj.id
                                ? 'border-orange-500 bg-orange-500/10'
                                : isDark
                                ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="text-xs font-bold">{obj.label}</div>
                            <div className="text-[10.5px] opacity-65 mt-0.5">{obj.desc}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* ÉTAPE 2 : CIBLE DE LA PUBLICITÉ (4 OPTIONS EXACTES) */}
                {wizardStep === 2 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-black">Que souhaitez-vous promouvoir ?</h3>
                      <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Choisissez des produits précis, tout votre catalogue, une catégorie entière ou votre boutique elle-même.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(
                        [
                          {
                            id: 'selected_products' as TargetScope,
                            title: 'Certains produits',
                            desc: 'Sélectionnez 1 ou plusieurs articles précis de votre catalogue.',
                          },
                          {
                            id: 'all_shop_products' as TargetScope,
                            title: 'Tous les produits de ma boutique',
                            desc: `Pousse automatiquement vos ${publishedProducts.length} articles publiés.`,
                          },
                          {
                            id: 'category' as TargetScope,
                            title: 'Une catégorie entière',
                            desc: 'Met en avant tous vos produits appartenant à un rayon précis.',
                          },
                          {
                            id: 'shop' as TargetScope,
                            title: 'La boutique elle-même',
                            desc: 'Promouvoir votre marque, votre vitrine et vos spécialités.',
                          },
                        ]
                      ).map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, target_scope: sc.id }))}
                          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                            form.target_scope === sc.id
                              ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/35'
                              : isDark
                              ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black">{sc.title}</span>
                            {form.target_scope === sc.id && <CheckCircle2 className="w-4 h-4 text-orange-500 shrink-0" />}
                          </div>
                          <p className="text-[11px] opacity-70 mt-1">{sc.desc}</p>
                        </button>
                      ))}
                    </div>

                    {form.target_scope === 'selected_products' && (
                      <div className="space-y-2.5 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-bold">
                            Sélectionnez vos produits ({form.target_ids.length} sélectionné{form.target_ids.length > 1 ? 's' : ''})
                          </label>
                          {form.target_ids.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, target_ids: [] }))}
                              className="text-[11px] font-bold text-orange-500 cursor-pointer"
                            >
                              Tout désélectionner
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                          <input
                            type="text"
                            value={productSearch}
                            onChange={(e) => setProductSearch(e.target.value)}
                            placeholder="Rechercher un produit de votre boutique..."
                            className={`${sellerInputClass(isDark)} pl-9`}
                          />
                        </div>
                        <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                          {filteredProductsForPicker.length === 0 ? (
                            <div className="text-xs opacity-65 py-6 text-center">
                              Aucun produit publié trouvé dans votre boutique.
                            </div>
                          ) : (
                            filteredProductsForPicker.map((p) => {
                              const checked = form.target_ids.includes(p.id);
                              const img = p.images?.[0] || p.imageUrl || '';
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() =>
                                    setForm((f) => {
                                      const nextIds = checked
                                        ? f.target_ids.filter((id) => id !== p.id)
                                        : [...f.target_ids, p.id];
                                      return {
                                        ...f,
                                        target_ids: nextIds,
                                        flash_original_price:
                                          !checked && f.flash_original_price === 0 ? Number(p.price_num || 0) : f.flash_original_price,
                                      };
                                    })
                                  }
                                  className={`w-full p-2.5 rounded-xl border flex items-center gap-2.5 text-left transition cursor-pointer ${
                                    checked
                                      ? 'border-orange-500 bg-orange-500/10'
                                      : isDark
                                      ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                  }`}
                                >
                                  {img ? (
                                    <img src={img} alt={p.title} className="w-10 h-10 rounded-lg object-cover shrink-0 bg-slate-800" />
                                  ) : (
                                    <div className="w-10 h-10 rounded-lg bg-slate-800 shrink-0" />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-bold truncate">{p.title}</div>
                                    <div className="text-[10.5px] opacity-65 truncate">
                                      {p.price} · {p.category} · Stock : {p.stock_qty}
                                    </div>
                                  </div>
                                  <div
                                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                      checked ? 'bg-orange-600 border-orange-500 text-white' : 'border-slate-500/40'
                                    }`}
                                  >
                                    {checked && <CheckCircle2 className="w-3.5 h-3.5" />}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    {form.target_scope === 'category' && (
                      <div className="space-y-2">
                        <label className="text-xs font-bold block">Choisissez la catégorie à promouvoir</label>
                        <select
                          value={form.target_category}
                          onChange={(e) => setForm((f) => ({ ...f, target_category: e.target.value }))}
                          className={sellerInputClass(isDark)}
                        >
                          <option value="">— Sélectionner une catégorie —</option>
                          {availableCategories.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {form.target_scope === 'all_shop_products' && (
                      <div className={`p-3 rounded-xl border text-xs ${isDark ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
                        Tous vos produits publiés et en stock ({publishedProducts.length} articles) seront promus automatiquement et synchronisés si vous ajoutez de nouveaux produits.
                      </div>
                    )}

                    {form.target_scope === 'shop' && (
                      <div className={`p-3 rounded-xl border text-xs ${isDark ? 'bg-sky-500/10 border-sky-500/25 text-sky-300' : 'bg-sky-50 border-sky-200 text-sky-800'}`}>
                        Votre boutique <strong>{data.shopProfile?.shop_name}</strong> sera mise en avant sur StudyMarket (carrousel Boutiques, spécialités et recherche).
                      </div>
                    )}
                  </div>
                )}

                {/* ÉTAPE 3 : VISUEL, CARTES COLLECTIVE / INDIVIDUELLE & CIBLAGE */}
                {wizardStep === 3 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-black">Cartes publicitaires, informations &amp; ciblage</h3>
                      <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Choisissez une carte unique appliquée à tous les produits de la campagne, ou personnalisez chaque produit individuellement (modèle de carte, titre, accroche, badge, bouton et visuel).
                      </p>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold block mb-1">Nom interne de la campagne</label>
                      <input
                        type="text"
                        value={form.name}
                        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder={`Ex : Lancement ${data.shopProfile?.shop_name || 'Rentrée'}`}
                        className={sellerInputClass(isDark)}
                      />
                    </div>

                    {/* Sélecteur Collectif vs Individuel (dès que la campagne cible des produits) */}
                    {form.target_scope !== 'shop' && (
                      <div className="space-y-2">
                        <label className="text-xs font-black block">
                          Application de la carte aux produits ({campaignTargetProducts.length} produit{campaignTargetProducts.length > 1 ? 's' : ''})
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, card_customization_mode: 'collective' }))}
                            className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                              form.card_customization_mode === 'collective'
                                ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/35'
                                : isDark
                                ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-black">Carte collective (tous les produits)</span>
                              {form.card_customization_mode === 'collective' && (
                                <CheckCircle2 className="w-4 h-4 text-orange-500 shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] opacity-70 mt-1">
                              La carte choisie et ses informations s’appliquent uniformément à tous les produits de la campagne.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, card_customization_mode: 'individual' }))}
                            className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                              form.card_customization_mode === 'individual'
                                ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/35'
                                : isDark
                                ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-black">Carte et infos par produit</span>
                              {form.card_customization_mode === 'individual' && (
                                <CheckCircle2 className="w-4 h-4 text-orange-500 shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] opacity-70 mt-1">
                              Chaque produit possède son propre modèle de carte et ses propres textes, badges, boutons et visuels.
                            </p>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* ========================================================== */}
                    {/* MODE COLLECTIF OU BOUTIQUE À LA UNE                        */}
                    {/* ========================================================== */}
                    {(form.card_customization_mode === 'collective' || form.target_scope === 'shop') && (
                      <div className={`space-y-3.5 p-3.5 rounded-2xl border ${isDark ? 'bg-slate-900/45 border-slate-800' : 'bg-slate-50/70 border-slate-200'}`}>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-black">
                              Modèle de carte ({formatTemplates.length} modèles disponibles)
                            </label>
                            {form.target_scope !== 'shop' && campaignTargetProducts.length > 0 && (
                              <span className="text-[10.5px] font-bold text-orange-500">
                                Appliqué aux {campaignTargetProducts.length} produit{campaignTargetProducts.length > 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {formatTemplates.map((tpl) => {
                              const selected = form.creative_theme === tpl.id;
                              return (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  onClick={() => setForm((f) => ({ ...f, creative_theme: tpl.id }))}
                                  className={`p-2 rounded-xl border text-left transition cursor-pointer space-y-1.5 ${
                                    selected
                                      ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/40'
                                      : isDark
                                      ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                  }`}
                                >
                                  <AdBannerTemplateCard
                                    templateId={tpl.id}
                                    adFormat={form.ad_format}
                                    size="thumbnail"
                                    badge={form.creative_badge || tpl.defaultBadge}
                                    title={form.creative_headline || primarySelectedProduct?.title || data.shopProfile?.shop_name || 'Votre offre'}
                                    subtitle={form.creative_subtitle}
                                    cta={form.creative_cta || tpl.defaultCta}
                                    image={collectiveGalleryImages[0] || previewImage}
                                    images={collectiveGalleryImages}
                                    productCount={campaignTargetProducts.length}
                                    discountPct={form.ad_format === 'flash_deal' ? form.flash_discount_pct : 0}
                                    originalPrice={form.ad_format === 'flash_deal' ? form.flash_original_price : 0}
                                    promoPrice={form.ad_format === 'flash_deal' ? form.flash_promo_price : 0}
                                  />
                                  <div className="flex items-center justify-between gap-1 px-0.5">
                                    <span className="text-[11px] font-black truncate">{tpl.label}</span>
                                    {selected && <CheckCircle2 className="w-3.5 h-3.5 text-orange-500 shrink-0" />}
                                  </div>
                                  <p className="text-[10px] opacity-65 line-clamp-1 px-0.5">{tpl.description}</p>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div className="sm:col-span-2">
                            <label className="text-[11px] font-bold block mb-1">Titre collectif affiché sur la carte</label>
                            <input
                              type="text"
                              maxLength={90}
                              value={form.creative_headline}
                              onChange={(e) => setForm((f) => ({ ...f, creative_headline: e.target.value }))}
                              placeholder={primarySelectedProduct?.title || data.shopProfile?.shop_name || 'Votre titre accrocheur'}
                              className={sellerInputClass(isDark)}
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="text-[11px] font-bold block mb-1">Sous-titre / Accroche commerciale collective</label>
                            <input
                              type="text"
                              maxLength={140}
                              value={form.creative_subtitle}
                              onChange={(e) => setForm((f) => ({ ...f, creative_subtitle: e.target.value }))}
                              placeholder="Ex : Livraison rapide Abidjan · Paiement à la livraison"
                              className={sellerInputClass(isDark)}
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-bold block mb-1">Badge (étiquette haute)</label>
                            <input
                              type="text"
                              maxLength={28}
                              value={form.creative_badge}
                              onChange={(e) => setForm((f) => ({ ...f, creative_badge: e.target.value }))}
                              placeholder={selectedThemeSpec.defaultBadge}
                              className={sellerInputClass(isDark)}
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-bold block mb-1">Texte du bouton d’action (CTA)</label>
                            <input
                              type="text"
                              maxLength={28}
                              value={form.creative_cta}
                              onChange={(e) => setForm((f) => ({ ...f, creative_cta: e.target.value }))}
                              placeholder={selectedThemeSpec.defaultCta}
                              className={sellerInputClass(isDark)}
                            />
                          </div>
                        </div>

                        {form.ad_format === 'flash_deal' && (
                          <div className={`p-3 rounded-xl border grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${isDark ? 'bg-rose-500/10 border-rose-500/25' : 'bg-rose-50 border-rose-200'}`}>
                            <div>
                              <label className="text-[10.5px] font-bold block mb-1">Réduction (%)</label>
                              <input
                                type="number"
                                min={1}
                                max={90}
                                value={form.flash_discount_pct}
                                onChange={(e) => setForm((f) => ({ ...f, flash_discount_pct: Number(e.target.value) || 0 }))}
                                className={sellerInputClass(isDark)}
                              />
                            </div>
                            <div>
                              <label className="text-[10.5px] font-bold block mb-1">Fin exacte du compte à rebours</label>
                              <input
                                type="datetime-local"
                                value={form.flash_end_at}
                                onChange={(e) => setForm((f) => ({ ...f, flash_end_at: e.target.value }))}
                                className={sellerInputClass(isDark)}
                              />
                            </div>
                            <div>
                              <label className="text-[10.5px] font-bold block mb-1">Prix barré (FCFA)</label>
                              <input
                                type="number"
                                min={0}
                                value={form.flash_original_price}
                                onChange={(e) => setForm((f) => ({ ...f, flash_original_price: Number(e.target.value) || 0 }))}
                                className={sellerInputClass(isDark)}
                              />
                            </div>
                            <div>
                              <label className="text-[10.5px] font-bold block mb-1">Prix Flash (FCFA)</label>
                              <input
                                type="number"
                                min={0}
                                value={form.flash_promo_price}
                                onChange={(e) => setForm((f) => ({ ...f, flash_promo_price: Number(e.target.value) || 0 }))}
                                className={sellerInputClass(isDark)}
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5">
                          <label className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${isDark ? 'bg-slate-900 border-slate-700 hover:bg-slate-800' : 'bg-white border-slate-300 hover:bg-slate-50'}`}>
                            {uploadingCreative ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-orange-500" />}
                            <span>{uploadingCreative ? 'Téléversement...' : 'Téléverser une image personnalisée'}</span>
                            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleUploadCreativeImage} />
                          </label>
                          {form.creative_image_url && (
                            <button
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, creative_image_url: '' }))}
                              className="text-[11px] font-bold text-rose-400 cursor-pointer"
                            >
                              Utiliser les photos des produits
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* ========================================================== */}
                    {/* MODE INDIVIDUEL : CARTE & INFOS PAR PRODUIT                */}
                    {/* ========================================================== */}
                    {form.card_customization_mode === 'individual' && form.target_scope !== 'shop' && (
                      <div className="space-y-3.5">
                        {campaignTargetProducts.length === 0 ? (
                          <div className={`p-4 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${isDark ? 'bg-amber-500/10 border-amber-500/25 text-amber-300' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                            <span>Sélectionnez d’abord des produits à l’étape 2 pour personnaliser la carte de chaque produit.</span>
                            <button
                              type="button"
                              onClick={() => setWizardStep(2)}
                              className="px-3 py-1.5 rounded-lg bg-orange-600 text-white font-bold cursor-pointer"
                            >
                              Choisir des produits
                            </button>
                          </div>
                        ) : (
                          <>
                            {/* Sélecteur horizontal / grille des produits de la campagne */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <label className="text-xs font-black">
                                  Choisissez le produit à configurer ({customizedProductsCount}/{campaignTargetProducts.length} personnalisé{customizedProductsCount > 1 ? 's' : ''})
                                </label>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                                {campaignTargetProducts.map((prod) => {
                                  const isSelectedProd = activeEditingProduct?.id === prod.id;
                                  const savedCfg = form.product_cards[prod.id];
                                  const prodThumb = savedCfg?.image_url || prod.images?.[0] || prod.imageUrl || '';
                                  const tplSpec = getAdTemplateSpec(savedCfg?.theme || form.creative_theme);
                                  return (
                                    <button
                                      key={prod.id}
                                      type="button"
                                      onClick={() => setActiveProductCardId(prod.id)}
                                      className={`p-2 rounded-xl border flex items-center gap-2.5 text-left transition cursor-pointer ${
                                        isSelectedProd
                                          ? 'border-orange-500 bg-orange-500/12 ring-1 ring-orange-500/40'
                                          : isDark
                                          ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                                          : 'border-slate-200 bg-white hover:border-slate-300'
                                      }`}
                                    >
                                      {prodThumb ? (
                                        <img src={prodThumb} alt={prod.title} className="w-9 h-9 rounded-lg object-cover shrink-0 bg-slate-800" />
                                      ) : (
                                        <div className="w-9 h-9 rounded-lg bg-slate-800 shrink-0" />
                                      )}
                                      <div className="min-w-0 flex-1">
                                        <div className="text-[11.5px] font-bold truncate">{prod.title}</div>
                                        <div className="flex items-center gap-1.5 mt-0.5">
                                          <span className="text-[10px] opacity-70 truncate">{tplSpec.shortLabel}</span>
                                          <span
                                            className={`px-1.5 py-[1px] rounded text-[9px] font-black ${
                                              savedCfg
                                                ? 'bg-emerald-500/15 text-emerald-500'
                                                : isDark
                                                ? 'bg-slate-800 text-slate-400'
                                                : 'bg-slate-100 text-slate-500'
                                            }`}
                                          >
                                            {savedCfg ? 'Personnalisé' : 'Par défaut'}
                                          </span>
                                        </div>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Éditeur complet pour le produit actif */}
                            {activeEditingProduct && activeIndividualConfig && (
                              <div className={`p-3.5 rounded-2xl border space-y-3.5 ${isDark ? 'bg-slate-900/55 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-500/15">
                                  <div className="min-w-0">
                                    <div className="text-xs font-black truncate">
                                      Configuration de la carte : {activeEditingProduct.title}
                                    </div>
                                    <div className="text-[10.5px] opacity-65">
                                      Prix catalogue : {activeEditingProduct.price} · {activeEditingProduct.category}
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {campaignTargetProducts.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setForm((f) => {
                                            const nextCards = { ...f.product_cards };
                                            for (const p of campaignTargetProducts) {
                                              const prevCfg = nextCards[p.id] || makeDefaultProductCard(p);
                                              nextCards[p.id] = {
                                                ...prevCfg,
                                                theme: activeIndividualConfig.theme,
                                                badge: activeIndividualConfig.badge,
                                                cta: activeIndividualConfig.cta,
                                                subtitle: activeIndividualConfig.subtitle,
                                              };
                                            }
                                            return { ...f, product_cards: nextCards };
                                          });
                                          notify('Modèle et accroche appliqués à tous les produits de la campagne.');
                                        }}
                                        className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                          isDark ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200' : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
                                        }`}
                                      >
                                        <Copy className="w-3 h-3" /> Appliquer ce style à tous
                                      </button>
                                    )}
                                    {form.product_cards[activeEditingProduct.id] && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setForm((f) => {
                                            const nextCards = { ...f.product_cards };
                                            delete nextCards[activeEditingProduct.id];
                                            return { ...f, product_cards: nextCards };
                                          });
                                        }}
                                        className="px-2 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <RotateCcw className="w-3 h-3" /> Réinitialiser
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Choix du modèle de carte pour CE produit */}
                                <div className="space-y-2">
                                  <label className="text-[11px] font-bold block">
                                    Carte publicitaire pour « {activeEditingProduct.title} »
                                  </label>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {formatTemplates.map((tpl) => {
                                      const selected = activeIndividualConfig.theme === tpl.id;
                                      return (
                                        <button
                                          key={tpl.id}
                                          type="button"
                                          onClick={() => updateProductCardField(activeEditingProduct, { theme: tpl.id })}
                                          className={`p-2 rounded-xl border text-left transition cursor-pointer space-y-1.5 ${
                                            selected
                                              ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/40'
                                              : isDark
                                              ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                                              : 'border-slate-200 bg-white hover:border-slate-300'
                                          }`}
                                        >
                                          <AdBannerTemplateCard
                                            templateId={tpl.id}
                                            adFormat={form.ad_format}
                                            size="thumbnail"
                                            badge={activeIndividualConfig.badge || tpl.defaultBadge}
                                            title={activeIndividualConfig.headline || activeEditingProduct.title}
                                            subtitle={activeIndividualConfig.subtitle}
                                            cta={activeIndividualConfig.cta || tpl.defaultCta}
                                            image={
                                              activeIndividualConfig.image_url ||
                                              activeEditingProduct.images?.[0] ||
                                              activeEditingProduct.imageUrl ||
                                              ''
                                            }
                                            discountPct={
                                              form.ad_format === 'flash_deal'
                                                ? activeIndividualConfig.flash_discount_pct
                                                : 0
                                            }
                                            originalPrice={
                                              form.ad_format === 'flash_deal'
                                                ? activeIndividualConfig.flash_original_price
                                                : 0
                                            }
                                            promoPrice={
                                              form.ad_format === 'flash_deal'
                                                ? activeIndividualConfig.flash_promo_price
                                                : 0
                                            }
                                          />
                                          <div className="flex items-center justify-between gap-1 px-0.5">
                                            <span className="text-[11px] font-black truncate">{tpl.label}</span>
                                            {selected && <CheckCircle2 className="w-3.5 h-3.5 text-orange-500 shrink-0" />}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Informations individuelles de la carte du produit */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div className="sm:col-span-2">
                                    <label className="text-[11px] font-bold block mb-1">Titre sur la carte de ce produit</label>
                                    <input
                                      type="text"
                                      maxLength={90}
                                      value={activeIndividualConfig.headline}
                                      onChange={(e) => updateProductCardField(activeEditingProduct, { headline: e.target.value })}
                                      placeholder={activeEditingProduct.title}
                                      className={sellerInputClass(isDark)}
                                    />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="text-[11px] font-bold block mb-1">Sous-titre / Accroche pour ce produit</label>
                                    <input
                                      type="text"
                                      maxLength={140}
                                      value={activeIndividualConfig.subtitle}
                                      onChange={(e) => updateProductCardField(activeEditingProduct, { subtitle: e.target.value })}
                                      placeholder={`${data.shopProfile?.shop_name || 'Boutique'} · Disponible maintenant`}
                                      className={sellerInputClass(isDark)}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[11px] font-bold block mb-1">Badge du produit</label>
                                    <input
                                      type="text"
                                      maxLength={28}
                                      value={activeIndividualConfig.badge}
                                      onChange={(e) => updateProductCardField(activeEditingProduct, { badge: e.target.value })}
                                      placeholder={getAdTemplateSpec(activeIndividualConfig.theme).defaultBadge}
                                      className={sellerInputClass(isDark)}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[11px] font-bold block mb-1">Bouton d’action (CTA)</label>
                                    <input
                                      type="text"
                                      maxLength={28}
                                      value={activeIndividualConfig.cta}
                                      onChange={(e) => updateProductCardField(activeEditingProduct, { cta: e.target.value })}
                                      placeholder={getAdTemplateSpec(activeIndividualConfig.theme).defaultCta}
                                      className={sellerInputClass(isDark)}
                                    />
                                  </div>
                                </div>

                                {form.ad_format === 'flash_deal' && (
                                  <div className={`p-3 rounded-xl border grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${isDark ? 'bg-rose-500/10 border-rose-500/25' : 'bg-rose-50 border-rose-200'}`}>
                                    <div>
                                      <label className="text-[10.5px] font-bold block mb-1">Réduction pour ce produit (%)</label>
                                      <input
                                        type="number"
                                        min={1}
                                        max={90}
                                        value={activeIndividualConfig.flash_discount_pct}
                                        onChange={(e) =>
                                          updateProductCardField(activeEditingProduct, {
                                            flash_discount_pct: Number(e.target.value) || 0,
                                          })
                                        }
                                        className={sellerInputClass(isDark)}
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10.5px] font-bold block mb-1">Fin compte à rebours (campagne)</label>
                                      <input
                                        type="datetime-local"
                                        value={form.flash_end_at}
                                        onChange={(e) => setForm((f) => ({ ...f, flash_end_at: e.target.value }))}
                                        className={sellerInputClass(isDark)}
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10.5px] font-bold block mb-1">Prix barré (FCFA)</label>
                                      <input
                                        type="number"
                                        min={0}
                                        value={activeIndividualConfig.flash_original_price}
                                        onChange={(e) =>
                                          updateProductCardField(activeEditingProduct, {
                                            flash_original_price: Number(e.target.value) || 0,
                                          })
                                        }
                                        className={sellerInputClass(isDark)}
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10.5px] font-bold block mb-1">Prix Flash (FCFA)</label>
                                      <input
                                        type="number"
                                        min={0}
                                        value={activeIndividualConfig.flash_promo_price}
                                        onChange={(e) =>
                                          updateProductCardField(activeEditingProduct, {
                                            flash_promo_price: Number(e.target.value) || 0,
                                          })
                                        }
                                        className={sellerInputClass(isDark)}
                                      />
                                    </div>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2.5">
                                  <label className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${isDark ? 'bg-slate-900 border-slate-700 hover:bg-slate-800' : 'bg-white border-slate-300 hover:bg-slate-50'}`}>
                                    {uploadingProductCardId === activeEditingProduct.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Upload className="w-3.5 h-3.5 text-orange-500" />
                                    )}
                                    <span>
                                      {uploadingProductCardId === activeEditingProduct.id
                                        ? 'Téléversement...'
                                        : 'Image spécifique pour ce produit'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/png,image/jpeg,image/webp"
                                      className="hidden"
                                      onChange={(e) => handleUploadProductCardImage(activeEditingProduct, e)}
                                    />
                                  </label>
                                  {activeIndividualConfig.image_url && (
                                    <button
                                      type="button"
                                      onClick={() => updateProductCardField(activeEditingProduct, { image_url: '' })}
                                      className="text-[11px] font-bold text-rose-400 cursor-pointer"
                                    >
                                      Revenir à la photo du catalogue
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {/* Ciblage géographique & mots-clés */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-500/15">
                      <div className="sm:col-span-2">
                        <label className="text-[11px] font-bold block mb-1">Mots-clés de recherche ciblés (séparés par virgules)</label>
                        <input
                          type="text"
                          value={form.keywords}
                          onChange={(e) => setForm((f) => ({ ...f, keywords: e.target.value }))}
                          placeholder="Ex : calculatrice, ordinateur, écouteurs, baskets, parfum"
                          className={sellerInputClass(isDark)}
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold block mb-1">Pays ciblé</label>
                        <input
                          type="text"
                          value={form.country}
                          onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                          className={sellerInputClass(isDark)}
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold block mb-1">Ville ciblée</label>
                        <input
                          type="text"
                          value={form.city}
                          onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                          className={sellerInputClass(isDark)}
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold block mb-1">Campus / Établissement (optionnel)</label>
                        <input
                          type="text"
                          value={form.school}
                          onChange={(e) => setForm((f) => ({ ...f, school: e.target.value }))}
                          placeholder="Tous les campus"
                          className={sellerInputClass(isDark)}
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold block mb-1">Date de démarrage</label>
                        <input
                          type="date"
                          value={form.start_date}
                          onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                          className={sellerInputClass(isDark)}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* ÉTAPE 4 : TARIFICATION (PACKS + PERFORMANCE CPC/CPM) & PAIEMENT */}
                {wizardStep === 4 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-black">Modèle de facturation &amp; règlement sécurisé</h3>
                      <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Choisissez un Pack Forfaitaire simple ou un Budget Journalier Performance (CPC / CPM).
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          { id: 'pack_duration' as BillingModel, title: 'Pack Durée', desc: 'Tarif fixe garanti' },
                          { id: 'pack_views' as BillingModel, title: 'Pack Vues', desc: 'Impressions ciblées' },
                          { id: 'cpc' as BillingModel, title: 'Budget CPC', desc: `${adConfig.default_cpc_fcfa} FCFA / clic` },
                          { id: 'cpm' as BillingModel, title: 'Budget CPM', desc: `${adConfig.default_cpm_fcfa} FCFA / 1000 vues` },
                        ]
                      ).map((bm) => (
                        <button
                          key={bm.id}
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              billing_model: bm.id,
                              plan_id: bm.id === 'pack_duration' ? f.plan_id : '',
                            }))
                          }
                          className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                            form.billing_model === bm.id
                              ? 'border-orange-500 bg-orange-500/10'
                              : isDark
                              ? 'border-slate-800 bg-slate-900/50'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="text-xs font-black">{bm.title}</div>
                          <div className="text-[10px] opacity-65 mt-0.5">{bm.desc}</div>
                        </button>
                      ))}
                    </div>

                    {form.billing_model === 'pack_duration' && (
                      <div className="space-y-2.5">
                        <label className="text-xs font-bold block">Choisissez une offre StudyMarket (ou durée libre)</label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {plans
                            .filter((p) => p.ad_format !== 'wallet_credit')
                            .map((p) => {
                              const selected = form.plan_id === p.id;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() =>
                                    setForm((f) => ({
                                      ...f,
                                      plan_id: selected ? '' : p.id,
                                      duration_days: p.duration_days || 7,
                                    }))
                                  }
                                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                                    selected
                                      ? 'border-orange-500 bg-orange-500/12'
                                      : isDark
                                      ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-black truncate">{p.name}</span>
                                    <span className="text-xs font-black text-orange-500 shrink-0">{fmt(p.price)}</span>
                                  </div>
                                  <div className="text-[10.5px] opacity-65 mt-0.5">
                                    {p.duration_days} jour{p.duration_days > 1 ? 's' : ''} · {p.description}
                                  </div>
                                </button>
                              );
                            })}
                        </div>
                        {!form.plan_id && (
                          <div>
                            <label className="text-[11px] font-bold block mb-1">Durée sur mesure (jours)</label>
                            <input
                              type="number"
                              min={1}
                              max={90}
                              value={form.duration_days}
                              onChange={(e) => setForm((f) => ({ ...f, duration_days: Math.max(1, Math.min(90, Number(e.target.value) || 1)) }))}
                              className={sellerInputClass(isDark)}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {form.billing_model === 'pack_views' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] font-bold block mb-1">Objectif d’impressions garanties</label>
                          <select
                            value={form.target_impressions}
                            onChange={(e) => setForm((f) => ({ ...f, target_impressions: Number(e.target.value) || 2000 }))}
                            className={sellerInputClass(isDark)}
                          >
                            {[1000, 2000, 5000, 10000, 25000, 50000, 100000].map((v) => (
                              <option key={v} value={v}>
                                {v.toLocaleString('fr-FR')} impressions uniques
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] font-bold block mb-1">Fenêtre maximale (jours)</label>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={form.duration_days}
                            onChange={(e) => setForm((f) => ({ ...f, duration_days: Math.max(1, Math.min(60, Number(e.target.value) || 7)) }))}
                            className={sellerInputClass(isDark)}
                          />
                        </div>
                      </div>
                    )}

                    {(form.billing_model === 'cpc' || form.billing_model === 'cpm') && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-[11px] font-bold block mb-1">
                              Budget journalier (FCFA) · Min {adConfig.min_daily_budget_fcfa.toLocaleString('fr-FR')}
                            </label>
                            <input
                              type="number"
                              min={adConfig.min_daily_budget_fcfa}
                              max={adConfig.max_daily_budget_fcfa}
                              step={100}
                              value={form.daily_budget}
                              onChange={(e) => setForm((f) => ({ ...f, daily_budget: Number(e.target.value) || adConfig.min_daily_budget_fcfa }))}
                              className={sellerInputClass(isDark)}
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold block mb-1">Durée (jours)</label>
                            <input
                              type="number"
                              min={1}
                              max={90}
                              value={form.duration_days}
                              onChange={(e) => setForm((f) => ({ ...f, duration_days: Math.max(1, Math.min(90, Number(e.target.value) || 1)) }))}
                              className={sellerInputClass(isDark)}
                            />
                          </div>
                        </div>
                        <div className={`p-3 rounded-xl border text-xs ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                          {form.billing_model === 'cpc' ? (
                            <span>
                              Estimation : jusqu’à <strong>{Math.floor(estimatedCostFcfa / Math.max(1, adConfig.default_cpc_fcfa)).toLocaleString('fr-FR')} clics qualifiés</strong> ({adConfig.default_cpc_fcfa} FCFA/clic). Le budget non consommé en fin de campagne est restitué sur votre Carte Pub.
                            </span>
                          ) : (
                            <span>
                              Estimation : jusqu’à <strong>{Math.floor((estimatedCostFcfa / Math.max(1, adConfig.default_cpm_fcfa)) * 1000).toLocaleString('fr-FR')} impressions</strong> ({adConfig.default_cpm_fcfa} FCFA / 1 000 vues). Débit progressif réel.
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Récapitulatif financier & Choix du règlement */}
                    {isFreePrivilegedAccount ? (
                      <div className={`rounded-2xl border p-4 space-y-2 ${isDark ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-emerald-50 border-emerald-200'}`}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold">Montant à régler (Compte Privilège Gratuit)</span>
                          <span className="text-base font-black text-emerald-500 tabular-nums">{fmt(0)}</span>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${isDark ? 'text-emerald-200/90' : 'text-emerald-900'}`}>
                          Diffusion immédiate sans paiement et sans débit sur votre Carte Pub Visa. Cette campagne est classée en <strong>priorité basse</strong> : toute campagne payante d’un vendeur s’affichera toujours avant elle.
                        </p>
                      </div>
                    ) : (
                      <div className={`rounded-2xl border p-4 space-y-3 ${isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="opacity-75">Coût total de la campagne</span>
                          <span className="text-base font-black text-orange-500 tabular-nums">{fmt(estimatedCostFcfa)}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="opacity-75">Solde disponible sur votre Carte Pub Visa</span>
                          <span className="font-bold text-emerald-500 tabular-nums">{fmt(wallet.available_balance_fcfa)}</span>
                        </div>
                        {wallet.gift_balance_fcfa > 0 && (
                          <div className="text-[11px] text-emerald-400">
                            Votre crédit cadeau ({fmt(wallet.gift_balance_fcfa)}) est utilisé en priorité automatiquement.
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-500/15">
                          <button
                            type="button"
                            disabled={wallet.available_balance_fcfa < estimatedCostFcfa}
                            onClick={() => setForm((f) => ({ ...f, payment_mode: 'wallet' }))}
                            className={`p-3 rounded-xl border text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                              form.payment_mode === 'wallet' || (form.payment_mode === 'auto' && missingWalletFcfa === 0)
                                ? 'border-emerald-500 bg-emerald-500/10'
                                : isDark
                                ? 'border-slate-800 bg-slate-900'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="text-xs font-black">Régler via Carte Pub Visa</div>
                            <div className="text-[10.5px] opacity-70 mt-0.5">
                              {missingWalletFcfa === 0 ? 'Solde suffisant · Débit sécurisé instantané' : `Manque ${fmt(missingWalletFcfa)}`}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, payment_mode: missingWalletFcfa > 0 ? 'paystack_diff' : 'paystack_full' }))}
                            className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                              form.payment_mode === 'paystack_diff' ||
                              form.payment_mode === 'paystack_full' ||
                              (form.payment_mode === 'auto' && missingWalletFcfa > 0)
                                ? 'border-orange-500 bg-orange-500/10'
                                : isDark
                                ? 'border-slate-800 bg-slate-900'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="text-xs font-black">Payer par Paystack (Mobile Money / Carte)</div>
                            <div className="text-[10.5px] opacity-70 mt-0.5">
                              {missingWalletFcfa > 0
                                ? `Complément à régler : ${fmt(missingWalletFcfa)}`
                                : `Règlement direct : ${fmt(estimatedCostFcfa)}`}
                            </div>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Navigation Précédent / Suivant / Lancer */}
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-500/15">
                  <button
                    type="button"
                    disabled={wizardStep === 1}
                    onClick={() => setWizardStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                      isDark ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <ChevronLeft className="w-4 h-4" /> Précédent
                  </button>

                  {wizardStep < 4 ? (
                    <button
                      type="button"
                      onClick={() => setWizardStep((s) => Math.min(4, s + 1) as 1 | 2 | 3 | 4)}
                      className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      Continuer <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submittingCampaign}
                      onClick={handleSubmitCampaign}
                      className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-black inline-flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-60"
                    >
                      {submittingCampaign ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                      <span>
                        {isFreePrivilegedAccount
                          ? 'Publier gratuitement en direct'
                          : missingWalletFcfa > 0 || form.payment_mode === 'paystack_full' || form.payment_mode === 'paystack_diff'
                          ? 'Procéder au paiement sécurisé'
                          : 'Valider & soumettre la campagne'}
                      </span>
                    </button>
                  )}
                </div>
              </SellerCard>

              {/* Panneau droit : Aperçu en direct PC & Mobile */}
              <div className="xl:col-span-5 space-y-3">
                <SellerCard isDark={isDark} className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase tracking-wider">Aperçu temps réel StudyMarket</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('pc')}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          previewDevice === 'pc' ? 'bg-orange-600 text-white' : isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" /> PC
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          previewDevice === 'mobile' ? 'bg-orange-600 text-white' : isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" /> Mobile
                      </button>
                    </div>
                  </div>

                  {/* Sélecteur produit pour prévisualiser chaque carte */}
                  {form.target_scope !== 'shop' && campaignTargetProducts.length > 1 && (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="opacity-70 truncate">
                        Aperçu produit ({campaignTargetProducts.findIndex((p) => p.id === activeEditingProduct?.id) + 1}/{campaignTargetProducts.length}) :{' '}
                        <strong className="opacity-100">{activeEditingProduct?.title}</strong>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const idx = campaignTargetProducts.findIndex((p) => p.id === activeEditingProduct?.id);
                            const prev = campaignTargetProducts[(idx - 1 + campaignTargetProducts.length) % campaignTargetProducts.length];
                            if (prev) setActiveProductCardId(prev.id);
                          }}
                          className={`p-1 rounded-lg border cursor-pointer ${isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'}`}
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const idx = campaignTargetProducts.findIndex((p) => p.id === activeEditingProduct?.id);
                            const next = campaignTargetProducts[(idx + 1) % campaignTargetProducts.length];
                            if (next) setActiveProductCardId(next.id);
                          }}
                          className={`p-1 rounded-lg border cursor-pointer ${isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'}`}
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Rendu fidèle de la bannière ou carte produit */}
                  {(() => {
                    const isIndividual = form.card_customization_mode === 'individual' && form.target_scope !== 'shop';
                    const effCfg = isIndividual && activeIndividualConfig ? activeIndividualConfig : null;
                    const effTheme = effCfg?.theme || form.creative_theme;
                    const effSpec = getAdTemplateSpec(effTheme);
                    const effBadge = effCfg?.badge || form.creative_badge || effSpec.defaultBadge;
                    const effTitle =
                      effCfg?.headline ||
                      (isIndividual ? activeEditingProduct?.title : '') ||
                      form.creative_headline ||
                      (form.ad_format === 'featured_shop'
                        ? data.shopProfile?.shop_name || 'Votre Boutique'
                        : primarySelectedProduct?.title || 'Votre offre StudyMarket');
                    const effSubtitle =
                      effCfg?.subtitle ||
                      form.creative_subtitle ||
                      `${data.shopProfile?.shop_name || 'Boutique'} · Disponible sur StudyMarket`;
                    const effCta = effCfg?.cta || form.creative_cta || effSpec.defaultCta;
                    const effDiscountPct =
                      form.ad_format === 'flash_deal' ? effCfg?.flash_discount_pct ?? form.flash_discount_pct : 0;
                    const effOriginalPrice =
                      form.ad_format === 'flash_deal' ? effCfg?.flash_original_price ?? form.flash_original_price : 0;
                    const effPromoPrice =
                      form.ad_format === 'flash_deal' ? effCfg?.flash_promo_price ?? form.flash_promo_price : 0;
                    const spStyle = getSponsoredProductThemeStyle(effTheme);

                    return (
                      <div className={`mx-auto transition-all ${previewDevice === 'mobile' ? 'max-w-[300px]' : 'w-full'}`}>
                        {form.ad_format === 'sponsored_product' ? (
                          <div className={`rounded-2xl border overflow-hidden shadow-md ${spStyle.cardBorderCls} ${isDark ? 'bg-[#131926]' : 'bg-white'}`}>
                            <div className="relative h-40 bg-slate-100 dark:bg-slate-800 flex items-center justify-center p-3">
                              <span className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${spStyle.badgeCls}`}>
                                {effBadge}
                              </span>
                              {previewImage ? (
                                <img src={previewImage} alt="Aperçu" className="max-h-full max-w-full object-contain" />
                              ) : (
                                <Target className="w-8 h-8 opacity-30" />
                              )}
                            </div>
                            <div className="p-3 space-y-1">
                              <div className="text-xs font-bold line-clamp-2">{effTitle}</div>
                              <div className="text-[11px] opacity-65 line-clamp-1">{effSubtitle}</div>
                              <div className={`text-sm font-black pt-1 ${spStyle.accentPriceCls}`}>
                                {primarySelectedProduct?.price || 'Prix du catalogue'}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <AdBannerTemplateCard
                            templateId={effTheme}
                            adFormat={form.ad_format}
                            badge={effBadge}
                            title={effTitle}
                            subtitle={effSubtitle}
                            cta={effCta}
                            image={previewImage}
                            images={!isIndividual && form.target_scope !== 'shop' ? collectiveGalleryImages : undefined}
                            productCount={!isIndividual && form.target_scope !== 'shop' ? campaignTargetProducts.length : 1}
                            discountPct={effDiscountPct}
                            originalPrice={effOriginalPrice}
                            promoPrice={effPromoPrice}
                            endAt={form.flash_end_at}
                            size={previewDevice === 'mobile' ? 'preview' : 'carousel'}
                            compactMobile={previewDevice === 'mobile'}
                          />
                        )}
                      </div>
                    );
                  })()}

                  {/* Résumé paramètres configurés */}
                  <div className={`rounded-xl border p-3 text-[11px] space-y-1.5 ${isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex justify-between">
                      <span className="opacity-65">Format</span>
                      <span className="font-bold">{FORMAT_LABELS[form.ad_format]}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="opacity-65">Portée cible</span>
                      <span className="font-bold">{SCOPE_LABELS[form.target_scope]}</span>
                    </div>
                    {form.target_scope !== 'shop' && (
                      <div className="flex justify-between">
                        <span className="opacity-65">Gestion des cartes</span>
                        <span className="font-bold">
                          {form.card_customization_mode === 'individual'
                            ? `Individuelle (${customizedProductsCount}/${campaignTargetProducts.length})`
                            : `Collective (${selectedThemeSpec.shortLabel})`}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="opacity-65">Modèle</span>
                      <span className="font-bold">{BILLING_LABELS[form.billing_model]}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="opacity-65">Budget estimé</span>
                      <span className="font-black text-orange-500">{fmt(estimatedCostFcfa)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="opacity-65">Validation</span>
                      <span className="font-bold text-amber-500">Vérification Admin avant diffusion</span>
                    </div>
                  </div>
                </SellerCard>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* ONGLET 3 : OFFRES STUDYMARKET (SYNC ABONNEMENTS APPLICATIONS)  */}
          {/* ============================================================== */}
          {subTab === 'offers' && (
            <div className="space-y-4">
              <SellerCard isDark={isDark} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black">Offres officielles StudyMarket — Publicités &amp; Boost</h3>
                  <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Synchronisées en direct avec la section « Mes abonnements → Applications → StudyMarket ». Tout achat crédite immédiatement votre Carte Pub Visa liée à votre compte.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRechargeModalOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" /> Recharge montant libre
                </button>
              </SellerCard>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {plans.map((plan) => (
                  <SellerCard key={plan.id} isDark={isDark} className="p-4 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-black leading-snug">{plan.name}</h4>
                        {plan.badge && (
                          <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-500 border border-orange-500/30 text-[10px] font-black uppercase shrink-0">
                            {plan.badge}
                          </span>
                        )}
                      </div>
                      <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        {plan.description}
                      </p>
                      <div className="pt-1">
                        <div className="text-2xl font-black tabular-nums">{fmt(plan.price)}</div>
                        <div className="text-[11px] opacity-65">
                          {plan.ad_format === 'wallet_credit'
                            ? 'Crédit rechargeable progressif (CPC / CPM / Packs)'
                            : `Durée : ${plan.duration_days} jour${plan.duration_days > 1 ? 's' : ''}`}
                        </div>
                      </div>
                      <ul className="space-y-1.5 pt-2 border-t border-slate-500/15">
                        {(plan.features || [])
                          .filter((f) => f && f.enabled !== false && f.text)
                          .map((f, idx) => (
                            <li key={idx} className="text-[11.5px] flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                              <span className="opacity-85">{f.text}</span>
                            </li>
                          ))}
                      </ul>
                    </div>

                    <div className="flex flex-col gap-2 pt-2 border-t border-slate-500/15">
                      <button
                        type="button"
                        onClick={() => openPaystackForRecharge(plan.price, plan.name, plan.id)}
                        className="w-full py-2 px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold cursor-pointer transition"
                      >
                        Acheter via Paystack &amp; créditer la carte
                      </button>
                      {plan.ad_format !== 'wallet_credit' && (
                        <button
                          type="button"
                          onClick={() => selectOfferForBuilder(plan)}
                          className={`w-full py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition ${
                            isDark ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200' : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          Configurer une campagne avec ce pack
                        </button>
                      )}
                    </div>
                  </SellerCard>
                ))}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* ONGLET 4 : RELEVÉ IMMUABLE & GARANTIES SÉCURITÉ                */}
          {/* ============================================================== */}
          {subTab === 'ledger' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  {
                    title: 'Liaison stricte au compte',
                    desc: 'Chaque solde, campagne et paiement Paystack est vérifié côté serveur par jeton JWT cryptographique.',
                  },
                  {
                    title: 'Vues qualifiées ≥ 1 s & anti-fraude',
                    desc: 'Une impression n’est comptée que lorsque l’annonce reste visible à ≥ 50 % pendant ≥ 1 seconde à l’écran. Les scrolls rapides et auto-vues vendeur sont filtrés.',
                  },
                  {
                    title: 'Remboursement automatique',
                    desc: 'En cas de refus Admin ou de reliquat CPC/CPM en fin de campagne, le crédit retourne automatiquement sur votre carte.',
                  },
                ].map((s) => (
                  <SellerCard key={s.title} isDark={isDark} className="p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-black text-emerald-500">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{s.title}</span>
                    </div>
                    <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                      {s.desc}
                    </p>
                  </SellerCard>
                ))}
              </div>

              <SellerCard isDark={isDark} className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-black flex items-center gap-2">
                    <FileText className="w-4 h-4 text-orange-500" />
                    Relevé sécurisé de la Carte Pub Visa ({ledger.length})
                  </h3>
                  <span className="text-[11px] font-bold opacity-65">Devise affichée : {currency}</span>
                </div>

                {ledger.length === 0 ? (
                  <p className="text-xs opacity-65 py-6 text-center">Aucun mouvement enregistré sur votre carte pour le moment.</p>
                ) : (
                  <div className="divide-y divide-slate-500/15">
                    {ledger.map((item) => {
                      const isPositive = Number(item.amount_fcfa) >= 0;
                      return (
                        <div key={item.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold">
                              {LEDGER_LABELS[item.entry_type] || item.entry_type}
                            </div>
                            <div className="text-[11px] opacity-65 truncate">{item.note}</div>
                            <div className="text-[10px] opacity-50 font-mono mt-0.5">
                              {item.created_at} {item.payment_reference ? `· Réf : ${item.payment_reference}` : ''}
                            </div>
                          </div>
                          <div className={`text-sm font-black tabular-nums shrink-0 ${isPositive ? 'text-emerald-500' : 'text-orange-500'}`}>
                            {isPositive ? '+' : '-'}
                            {fmt(Math.abs(Number(item.amount_fcfa || 0)))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </SellerCard>
            </div>
          )}
        </>
      )}

      {/* MODALE RECHARGE CARTE PUB VISA (PORTAL) */}
      {rechargeModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100075] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setRechargeModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
                isDark ? 'bg-[#0f172a] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black">Recharger votre Carte Pub Visa</h3>
                <button type="button" onClick={() => setRechargeModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-500/15 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                Le montant est vérifié côté serveur via Paystack (Wave, Orange Money, MTN MoMo ou Visa/Mastercard) et crédité immédiatement sur votre carte.
              </p>

              <div className="grid grid-cols-3 gap-2">
                {[1000, 2500, 5000, 10000, 25000, 50000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setCustomRechargeAmount(amt)}
                    className={`py-2 px-2 rounded-xl border text-xs font-black tabular-nums cursor-pointer transition ${
                      customRechargeAmount === amt
                        ? 'border-orange-500 bg-orange-600 text-white'
                        : isDark
                        ? 'border-slate-800 bg-slate-900 text-slate-200'
                        : 'border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    {amt.toLocaleString('fr-FR')} F
                  </button>
                ))}
              </div>

              <div>
                <label className="text-[11px] font-bold block mb-1">Montant personnalisé (FCFA — min 500 FCFA)</label>
                <input
                  type="number"
                  min={500}
                  max={2000000}
                  step={100}
                  value={customRechargeAmount}
                  onChange={(e) => setCustomRechargeAmount(Math.max(500, Number(e.target.value) || 500))}
                  className={sellerInputClass(isDark)}
                />
                {currency !== 'XOF' && (
                  <div className="text-[11px] opacity-70 mt-1">
                    Équivalent affiché : <strong>{fmt(customRechargeAmount)}</strong>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRechargeModalOpen(false)}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600'}`}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => openPaystackForRecharge(customRechargeAmount)}
                  className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-black cursor-pointer"
                >
                  Continuer vers Paystack
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MODALE DÉTAILS COMPLETS D'UNE CAMPAGNE (PORTAL) */}
      {detailCampaign &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100075] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setDetailCampaign(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${
                isDark ? 'bg-[#0f172a] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Info className="w-4 h-4 text-orange-500 shrink-0" />
                  <h3 className="text-sm font-black truncate">{detailCampaign.name}</h3>
                </div>
                <button type="button" onClick={() => setDetailCampaign(null)} className="p-1 rounded-lg hover:bg-slate-500/15 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {[
                  ['Format', FORMAT_LABELS[detailCampaign.ad_format] || detailCampaign.ad_format],
                  ['Portée cible', SCOPE_LABELS[detailCampaign.target_scope] || detailCampaign.target_scope],
                  [
                    'Gestion des cartes',
                    detailCampaign.card_customization_mode === 'individual'
                      ? `Individuelle par produit (${Object.keys(detailCampaign.product_cards || {}).length})`
                      : `Collective (${getAdTemplateSpec(detailCampaign.creative_theme).label})`,
                  ],
                  ['Facturation', BILLING_LABELS[detailCampaign.billing_model] || detailCampaign.billing_model],
                  ['Statut validation', detailCampaign.approval_status],
                  ['Statut paiement', detailCampaign.payment_status],
                  ['Période', `${detailCampaign.start_date} → ${detailCampaign.end_date}`],
                  ['Budget total', fmt(detailCampaign.total_budget)],
                  ['Budget consommé', fmt(detailCampaign.spent)],
                  ['Solde restant', fmt(detailCampaign.remaining_budget_fcfa)],
                  ['Part crédit cadeau / payé', `${fmt(detailCampaign.gift_used_fcfa)} / ${fmt(detailCampaign.paid_used_fcfa)}`],
                  ['Impressions / Portée', `${detailCampaign.impressions} / ${detailCampaign.reach}`],
                  ['Clics / CTR', `${detailCampaign.clicks} (${Number(detailCampaign.ctr || 0).toFixed(2)}%)`],
                  ['Paniers / Contacts ClipTok', `${Number(detailCampaign.add_to_cart || 0)} / ${Number(detailCampaign.cliptok_leads || 0)}`],
                  ['Commandes / CA', `${detailCampaign.orders_generated} (${fmt(detailCampaign.revenue_generated)})`],
                  ['ROAS', `${Number(detailCampaign.roas || 0).toFixed(2)}x`],
                ].map(([k, v]) => (
                  <div key={String(k)} className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="text-[10px] uppercase font-bold opacity-60">{k}</div>
                    <div className="font-bold mt-0.5 truncate">{v}</div>
                  </div>
                ))}
              </div>

              {detailCampaign.card_customization_mode === 'individual' &&
                detailCampaign.product_cards &&
                Object.keys(detailCampaign.product_cards).length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold opacity-70">Cartes personnalisées par produit</div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {Object.entries(detailCampaign.product_cards as Record<string, ProductCardFormConfig>).map(
                        ([pid, cfg]) => {
                          const pObj = publishedProducts.find((p) => p.id === pid);
                          return (
                            <div
                              key={pid}
                              className={`p-2 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                                isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-bold truncate">{cfg.headline || pObj?.title || pid}</div>
                                <div className="opacity-65 truncate">
                                  {getAdTemplateSpec(cfg.theme).label}
                                  {cfg.badge ? ` · ${cfg.badge}` : ''}
                                </div>
                              </div>
                            </div>
                          );
                        }
                      )}
                    </div>
                  </div>
                )}

              {Array.isArray(detailCampaign.keywords) && detailCampaign.keywords.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-bold opacity-70">Mots-clés ciblés</div>
                  <div className="flex flex-wrap gap-1.5">
                    {detailCampaign.keywords.map((kw: string) => (
                      <span key={kw} className="px-2 py-0.5 rounded-md bg-orange-500/15 text-orange-400 text-[11px] font-bold">
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* OVERLAY PAIEMENT PAYSTACK STUDYCLOUD (PORTAL) */}
      {activePaymentTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100080] bg-[#121012]">
            <StudyCloudPaymentView
              target={activePaymentTarget}
              paymentConfig={paymentConfig}
              onBack={() => setActivePaymentTarget(null)}
              onSuccess={() => {
                setActivePaymentTarget(null);
                setSubTab('overview');
                setWizardStep(1);
                loadAdsDashboard(true);
                onRefresh();
                notify('Paiement confirmé. Votre Carte Pub Visa et votre campagne ont été mises à jour.');
                window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
              }}
            />
          </div>,
          document.body
        )}
    </div>
  );
};
