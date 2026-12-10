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
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  BarChart3,
  FileText,
  X,
  Loader2,
  ArrowUpRight,
  Monitor,
  Smartphone,
  Info,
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
import {
  AdBannerTemplateCard,
  getAdTemplateSpec,
  getDefaultTemplateForAdFormat,
  getSponsoredProductThemeStyle,
  getTemplatesForAdFormat,
  type AdTemplateCategory,
} from '../marketplace/AdBannerTemplateCard';
import { SellerCenterAPI, uploadSellerFileToR2 } from '../../services/sellerCenterApi';
import type { SellerBootstrapData } from './types';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

type AdSubTab = 'overview' | 'create' | 'offers' | 'ledger';
type AdFormat = 'sponsored_product' | 'carousel_banner' | 'featured_shop' | 'flash_deal' | 'global_campaign';
type TargetScope = 'selected_products' | 'all_shop_products' | 'category' | 'shop';
type BillingModel = 'pack_duration' | 'pack_views' | 'cpc' | 'cpm';

const AD_EXTRA_PRODUCT_DAILY_RATES: Record<
  AdFormat,
  { tier1: number; tier2: number; tier3: number; label: string }
> = {
  sponsored_product: { tier1: 150, tier2: 100, tier3: 60, label: '+150 F / art. / j' },
  carousel_banner: { tier1: 250, tier2: 160, tier3: 90, label: '+250 F / art. / j' },
  flash_deal: { tier1: 250, tier2: 160, tier3: 90, label: '+250 F / art. / j' },
  global_campaign: { tier1: 350, tier2: 220, tier3: 120, label: '+350 F / art. / j' },
  featured_shop: { tier1: 0, tier2: 0, tier3: 0, label: 'Vitrine globale' },
};

function computeClientAdExtraProductSurcharge(
  adFormat: AdFormat,
  productCount: number,
  durationDays: number
): {
  billedProductCount: number;
  extraProducts: number;
  perDaySurchargeFcfa: number;
  totalSurchargeFcfa: number;
} {
  const rates = AD_EXTRA_PRODUCT_DAILY_RATES[adFormat] || AD_EXTRA_PRODUCT_DAILY_RATES.sponsored_product;
  const safeCount = Math.max(0, Math.round(Number(productCount || 0)));
  const safeDays = Math.max(1, Math.min(90, Math.round(Number(durationDays || 1))));
  const extraProducts = Math.max(0, safeCount - 1);
  if (extraProducts <= 0 || rates.tier1 <= 0) {
    return {
      billedProductCount: safeCount,
      extraProducts: 0,
      perDaySurchargeFcfa: 0,
      totalSurchargeFcfa: 0,
    };
  }
  const tier1Count = Math.min(extraProducts, 9);
  const tier2Count = Math.min(Math.max(0, extraProducts - 9), 20);
  const tier3Count = Math.max(0, extraProducts - 29);
  const perDaySurchargeFcfa =
    tier1Count * rates.tier1 + tier2Count * rates.tier2 + tier3Count * rates.tier3;
  return {
    billedProductCount: safeCount,
    extraProducts,
    perDaySurchargeFcfa,
    totalSurchargeFcfa: perDaySurchargeFcfa * safeDays,
  };
}

const StudyMarketAdsLogo: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
    <rect width="40" height="40" rx="11" fill="url(#smAdsLogoGrad)" />
    <path
      d="M11 23.5V16.5C11 15.67 11.67 15 12.5 15H17.2L25.4 11.1C26.2 10.72 27.1 11.3 27.1 12.18V27.82C27.1 28.7 26.2 29.28 25.4 28.9L17.2 25H12.5C11.67 25 11 24.33 11 23.5Z"
      fill="white"
      fillOpacity="0.96"
    />
    <path
      d="M15.2 25L16.5 29.3C16.68 29.9 17.23 30.3 17.85 30.3H19.4C20.23 30.3 20.82 29.5 20.57 28.7L19.4 25"
      fill="white"
      fillOpacity="0.72"
    />
    <path
      d="M29.8 16.5C31.2 17.55 32 19.15 32 20.9C32 22.65 31.2 24.25 29.8 25.3"
      stroke="white"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <defs>
      <linearGradient id="smAdsLogoGrad" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
        <stop stopColor="#F97316" />
        <stop offset="1" stopColor="#EA580C" />
      </linearGradient>
    </defs>
  </svg>
);

const AD_FORMAT_CARDS: Array<{
  id: AdFormat;
  title: string;
  subtitle: string;
  placements: string;
  accentCls: string;
  fullWidth?: boolean;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'sponsored_product',
    title: 'Produit Sponsorisé',
    subtitle: 'Remonte chaque article en tête de l’Accueil, des recherches et des catégories.',
    placements: 'Accueil · Recherche · Catégories',
    accentCls: 'bg-orange-500/12 text-orange-500 border-orange-500/20',
    Icon: Target,
  },
  {
    id: 'carousel_banner',
    title: 'Bannière Carrousel',
    subtitle: '1 carte dédiée par produit dans le carrousel, diffusée par algorithme selon le profil acheteur.',
    placements: 'Carrousel Accueil · Haut de Catégories',
    accentCls: 'bg-sky-500/12 text-sky-500 border-sky-500/20',
    Icon: LayoutTemplate,
  },
  {
    id: 'flash_deal',
    title: 'Vente Flash & Chrono',
    subtitle: 'Carte individuelle avec compte à rebours et prix barré dans Offres, puis retour au prix normal.',
    placements: 'Menu Offres · Passage ciblé Accueil',
    accentCls: 'bg-rose-500/12 text-rose-500 border-rose-500/20',
    Icon: Zap,
  },
  {
    id: 'featured_shop',
    title: 'Boutique à la Une',
    subtitle: 'Propulse votre enseigne et votre vitrine en tête du menu Boutiques et de vos spécialités.',
    placements: 'Carrousel Boutiques · Recherche',
    accentCls: 'bg-emerald-500/12 text-emerald-500 border-emerald-500/20',
    Icon: Store,
  },
  {
    id: 'global_campaign',
    title: 'Campagne Globale Multi-Canaux',
    subtitle: 'Combine Produit Sponsorisé + Cartes Carrousel Accueil + Cartes Chrono Offres avec rotation intelligente.',
    placements: 'Accueil (Produit + Carrousel) · Menu Offres · Catégories',
    accentCls: 'bg-indigo-500/12 text-indigo-500 border-indigo-500/20',
    fullWidth: true,
    Icon: Layers,
  },
];

const OBJECTIVE_OPTIONS = [
  { id: 'sales', label: 'Ventes & commandes', desc: 'Optimisé pour convertir en commandes' },
  { id: 'clicks', label: 'Trafic & clics', desc: 'Attire des visiteurs qualifiés vers vos fiches' },
  { id: 'views', label: 'Notoriété & vues', desc: 'Maximise l’exposition de vos offres' },
  { id: 'messages', label: 'Messages ClipChat', desc: 'Génère des discussions directes avec les acheteurs' },
  { id: 'followers', label: 'Abonnés boutique', desc: 'Développe votre communauté sur StudyMarket' },
] as const;

const CATEGORY_FILTER_LABELS: Record<AdTemplateCategory, string> = {
  christmas: 'Noël & Fêtes',
  flash: 'Vente Flash',
  promo: 'Promo & Studio',
  classic: 'Classiques',
};

const FORMAT_LABELS: Record<string, string> = {
  sponsored_product: 'Produit Sponsorisé',
  carousel_banner: 'Bannière Carrousel',
  featured_shop: 'Boutique à la Une',
  flash_deal: 'Vente Flash & Chrono',
  global_campaign: 'Campagne Globale',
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
  const [manageProductsCampaign, setManageProductsCampaign] = useState<any | null>(null);
  const [manageProdSearch, setManageProdSearch] = useState('');
  const [manageProdTab, setManageProdTab] = useState<'active' | 'excluded'>('active');
  const [manageProdVisibleCount, setManageProdVisibleCount] = useState(50);
  const [editingModalProdId, setEditingModalProdId] = useState<string>('');
  const [modalOverrideDraft, setModalOverrideDraft] = useState<{
    theme: string;
    flash_theme: string;
    image_url: string;
    badge: string;
    headline: string;
    subtitle: string;
    cta: string;
    flash_original_price: number;
    flash_promo_price: number;
  }>({
    theme: '',
    flash_theme: '',
    image_url: '',
    badge: '',
    headline: '',
    subtitle: '',
    cta: '',
    flash_original_price: 0,
    flash_promo_price: 0,
  });
  const [savingManageProdId, setSavingManageProdId] = useState<string>('');
  const [uploadingModalImage, setUploadingModalImage] = useState(false);
  const [busyCampId, setBusyCampId] = useState<string>('');

  // Passerelle Paystack (utilisée uniquement pour recharger la Carte Pub Visa)
  const [paymentConfig, setPaymentConfig] = useState<PaymentGatewayConfig>(() => readCachedPaymentGatewayConfig());
  const [activePaymentTarget, setActivePaymentTarget] = useState<StudyCloudPaymentTarget | null>(null);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [customRechargeAmount, setCustomRechargeAmount] = useState<number>(5000);

  // Studio de création de campagne (flux vertical continu en 5 sections)
  const [previewDevice, setPreviewDevice] = useState<'pc' | 'mobile'>('pc');
  const [productSearch, setProductSearch] = useState('');
  const [pickerVisibleCount, setPickerVisibleCount] = useState(50);
  const [excludeSearch, setExcludeSearch] = useState('');
  const [excludeVisibleCount, setExcludeVisibleCount] = useState(40);
  const [overrideSearch, setOverrideSearch] = useState('');
  const [overrideVisibleCount, setOverrideVisibleCount] = useState(30);
  const [expandedOverrideProdId, setExpandedOverrideProdId] = useState<string>('');
  const [perProdTemplateSlot, setPerProdTemplateSlot] = useState<'carousel' | 'flash'>('carousel');
  const [uploadingOverrideProdId, setUploadingOverrideProdId] = useState<string>('');
  const [uploadingCreative, setUploadingCreative] = useState(false);
  const [submittingCampaign, setSubmittingCampaign] = useState(false);
  const [form, setForm] = useState({
    name: '',
    ad_format: 'sponsored_product' as AdFormat,
    objective: 'sales' as 'sales' | 'clicks' | 'views' | 'messages' | 'followers',
    target_scope: 'selected_products' as TargetScope,
    target_ids: [] as string[],
    excluded_ids: [] as string[],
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
    creative_mode: 'global' as 'global' | 'per_product',
    per_product_overrides: {} as Record<
      string,
      {
        theme?: string;
        flash_theme?: string;
        image_url?: string;
        headline?: string;
        subtitle?: string;
        badge?: string;
        cta?: string;
        flash_original_price?: number;
        flash_promo_price?: number;
        flash_discount_pct?: number;
      }
    >,
    creative_headline: '',
    creative_subtitle: '',
    creative_badge: '',
    creative_cta: '',
    creative_image_url: '',
    creative_theme: 'orange',
    creative_flash_theme: 'flash',
    flash_discount_pct: 10,
    flash_original_price: 0,
    flash_promo_price: 0,
    flash_end_at: '',
    payment_mode: 'wallet' as 'wallet',
  });
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<'all' | AdTemplateCategory>('all');
  const [templateDrawerOpen, setTemplateDrawerOpen] = useState<boolean>(false);
  const [globalTemplateSlot, setGlobalTemplateSlot] = useState<'carousel' | 'flash'>('carousel');
  const [globalPreviewTab, setGlobalPreviewTab] = useState<'carousel' | 'flash' | 'product'>('carousel');
  const [confirmDeleteCampId, setConfirmDeleteCampId] = useState<string>('');
  const [sponsoredPreviewIdx, setSponsoredPreviewIdx] = useState<number>(0);
  const [showAdvancedTargeting, setShowAdvancedTargeting] = useState<boolean>(false);
  // Aucun prix/budget n'est affiché ou pré-sélectionné tant que le vendeur n'a pas défini sa formule à l'étape 1
  const [budgetConfigured, setBudgetConfigured] = useState<boolean>(false);
  const [customDurationMode, setCustomDurationMode] = useState<boolean>(false);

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

  // Tous les produits dans la portée choisie AVANT exclusions (pour la recherche d'exclusion)
  const scopeBaseProducts = useMemo(() => {
    if (form.target_scope === 'selected_products') {
      const byId = new Map(publishedProducts.map((p) => [p.id, p]));
      return form.target_ids.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
    }
    if (form.target_scope === 'all_shop_products') {
      return publishedProducts;
    }
    if (form.target_scope === 'category' && form.target_category) {
      return publishedProducts.filter(
        (p) =>
          String(p.category || '').toLowerCase() === form.target_category.toLowerCase() ||
          (Array.isArray(p.categories) && p.categories.some((c) => c.toLowerCase() === form.target_category.toLowerCase()))
      );
    }
    return [];
  }, [form.target_scope, form.target_ids, form.target_category, publishedProducts]);

  // Liste complète des produits effectivement promus (après exclusions) pour la tarification & l'aperçu
  const targetedProductsActive = useMemo(() => {
    if (form.target_scope === 'shop') return [];
    const excludedSet = new Set(form.excluded_ids);
    return scopeBaseProducts.filter((p) => !excludedSet.has(p.id));
  }, [form.target_scope, scopeBaseProducts, form.excluded_ids]);

  const targetedProductsForPreview = useMemo(() => {
    if (form.target_scope === 'shop') return [];
    if (targetedProductsActive.length > 0) return targetedProductsActive;
    return publishedProducts.slice(0, 1);
  }, [form.target_scope, targetedProductsActive, publishedProducts]);

  const primarySelectedProduct = targetedProductsForPreview[0] || publishedProducts[0] || null;
  const activeSponsoredPreviewProduct =
    targetedProductsForPreview.length > 0
      ? targetedProductsForPreview[sponsoredPreviewIdx % targetedProductsForPreview.length]
      : primarySelectedProduct;

  // Calcul temps réel du coût exact (tarif de base + supplément dynamique par nombre de produits, 100 % aligné serveur)
  const selectedPlanObj = useMemo(() => plans.find((p) => p.id === form.plan_id) || null, [plans, form.plan_id]);
  const pricingBreakdown = useMemo(() => {
    const effectiveDurationDays =
      (form.billing_model === 'pack_duration' || form.billing_model === 'pack_views') && selectedPlanObj
        ? Math.max(1, Number(selectedPlanObj.duration_days || 7))
        : Math.max(1, Math.min(90, Number(form.duration_days || 7)));

    const rawProductCount =
      form.target_scope === 'shop' || form.ad_format === 'featured_shop'
        ? 0
        : Math.max(1, targetedProductsActive.length);

    const volumeInfo = computeClientAdExtraProductSurcharge(
      form.ad_format,
      rawProductCount,
      effectiveDurationDays
    );

    let baseBudgetFcfa = 0;
    let productSurchargeFcfa = volumeInfo.totalSurchargeFcfa;
    let effectiveMinDaily = adConfig.min_daily_budget_fcfa;
    let totalBudgetFcfa = 500;

    if ((form.billing_model === 'pack_duration' || form.billing_model === 'pack_views') && selectedPlanObj) {
      baseBudgetFcfa = Math.max(500, Math.round(Number(selectedPlanObj.price || 0)));
      totalBudgetFcfa = baseBudgetFcfa + productSurchargeFcfa;
    } else if (form.billing_model === 'pack_views') {
      baseBudgetFcfa = Math.max(
        500,
        Math.round((Math.max(1000, form.target_impressions) / 1000) * adConfig.default_cpm_fcfa)
      );
      productSurchargeFcfa = volumeInfo.perDaySurchargeFcfa * 2;
      totalBudgetFcfa = baseBudgetFcfa + productSurchargeFcfa;
    } else if (form.billing_model === 'pack_duration') {
      const rateByFormat: Record<AdFormat, number> = {
        sponsored_product: 800,
        flash_deal: 1500,
        featured_shop: 1200,
        carousel_banner: 1500,
        global_campaign: 2200,
      };
      baseBudgetFcfa = Math.max(500, Math.round((rateByFormat[form.ad_format] || 800) * effectiveDurationDays));
      totalBudgetFcfa = baseBudgetFcfa + productSurchargeFcfa;
    } else {
      effectiveMinDaily = Math.max(
        adConfig.min_daily_budget_fcfa,
        adConfig.min_daily_budget_fcfa + volumeInfo.perDaySurchargeFcfa
      );
      const effectiveDaily = Math.max(effectiveMinDaily, Number(form.daily_budget || 0));
      baseBudgetFcfa = Math.max(adConfig.min_daily_budget_fcfa, Number(form.daily_budget || 0)) * effectiveDurationDays;
      totalBudgetFcfa = Math.max(500, Math.round(effectiveDaily * effectiveDurationDays));
      productSurchargeFcfa = Math.max(0, totalBudgetFcfa - baseBudgetFcfa);
    }

    return {
      billedProductCount: volumeInfo.billedProductCount,
      extraProducts: volumeInfo.extraProducts,
      effectiveDurationDays,
      perDaySurchargeFcfa: volumeInfo.perDaySurchargeFcfa,
      baseBudgetFcfa,
      productSurchargeFcfa,
      effectiveMinDaily,
      totalBudgetFcfa,
    };
  }, [form, selectedPlanObj, adConfig, targetedProductsActive.length]);

  const estimatedCostFcfa = pricingBreakdown.totalBudgetFcfa;
  const missingWalletFcfa = Math.max(0, estimatedCostFcfa - wallet.available_balance_fcfa);

  const filteredProductsForExclusion = useMemo(() => {
    const q = excludeSearch.trim().toLowerCase();
    if (!q) return scopeBaseProducts;
    return scopeBaseProducts.filter(
      (p) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q)
    );
  }, [scopeBaseProducts, excludeSearch]);

  const filteredProductsForOverrides = useMemo(() => {
    const q = overrideSearch.trim().toLowerCase();
    if (!q) return targetedProductsActive;
    return targetedProductsActive.filter(
      (p) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q)
    );
  }, [targetedProductsActive, overrideSearch]);

  const setFlashDurationFromNow = useCallback((minutes: number) => {
    const target = new Date(Date.now() + minutes * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const localVal = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(
      target.getHours()
    )}:${pad(target.getMinutes())}`;
    setForm((f) => ({ ...f, flash_end_at: localVal }));
  }, []);

  const updatePerProductOverride = useCallback(
    (
      productId: string,
      patch: Partial<{
        theme: string;
        flash_theme: string;
        image_url: string;
        headline: string;
        subtitle: string;
        badge: string;
        cta: string;
        flash_original_price: number;
        flash_promo_price: number;
        flash_discount_pct: number;
      }>
    ) => {
      setForm((f) => {
        const cur = f.per_product_overrides[productId] || {};
        const merged = { ...cur, ...patch };
        const orig = Number(merged.flash_original_price || 0);
        const promo = Number(merged.flash_promo_price || 0);
        if (orig > 0 && promo > 0 && promo < orig) {
          merged.flash_discount_pct = Math.max(1, Math.min(95, Math.round(((orig - promo) / orig) * 100)));
        } else if (promo === 0) {
          merged.flash_discount_pct = 0;
        }
        return {
          ...f,
          per_product_overrides: {
            ...f.per_product_overrides,
            [productId]: merged,
          },
        };
      });
    },
    []
  );

  const applyCollectivePresetToProduct = useCallback((productId: string) => {
    setForm((f) => {
      const cur = f.per_product_overrides[productId] || {};
      const nextEntry = {
        ...cur,
        theme: f.creative_theme,
        ...(f.ad_format === 'global_campaign' ? { flash_theme: f.creative_flash_theme } : {}),
        ...(f.creative_image_url ? { image_url: f.creative_image_url } : {}),
        ...(f.creative_headline.trim() ? { headline: f.creative_headline.trim() } : {}),
        ...(f.creative_subtitle.trim() ? { subtitle: f.creative_subtitle.trim() } : {}),
        ...(f.creative_badge.trim() ? { badge: f.creative_badge.trim() } : {}),
        ...(f.creative_cta.trim() ? { cta: f.creative_cta.trim() } : {}),
        ...(f.flash_promo_price > 0
          ? {
              flash_original_price: f.flash_original_price,
              flash_promo_price: f.flash_promo_price,
              flash_discount_pct: f.flash_discount_pct,
            }
          : {}),
      };
      return {
        ...f,
        per_product_overrides: {
          ...f.per_product_overrides,
          [productId]: nextEntry,
        },
      };
    });
    notify('Modèle et informations collectifs appliqués à ce produit.');
  }, [notify]);

  const applyTemplateToAllProducts = useCallback(
    (sourceTheme?: string, sourceFlashTheme?: string) => {
      const targetIds = targetedProductsActive.map((p) => p.id);
      if (targetIds.length === 0) return;
      setForm((f) => {
        const useTheme = sourceTheme ?? f.creative_theme;
        const useFlashTheme = sourceFlashTheme ?? f.creative_flash_theme;
        const nextMap = { ...f.per_product_overrides };
        for (const pid of targetIds) {
          const cur = nextMap[pid] || {};
          nextMap[pid] = {
            ...cur,
            theme: useTheme,
            ...(f.ad_format === 'global_campaign' ? { flash_theme: useFlashTheme } : {}),
          };
        }
        return { ...f, per_product_overrides: nextMap };
      });
      notify(`Carte appliquée aux ${targetIds.length} produits de la campagne.`);
    },
    [targetedProductsActive, notify]
  );

  const resetProductOverride = useCallback(
    (productId: string) => {
      setForm((f) => {
        const next = { ...f.per_product_overrides };
        delete next[productId];
        return { ...f, per_product_overrides: next };
      });
    },
    []
  );

  const handleUploadOverrideImage = async (productId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      notify('Image trop lourde (maximum 6 Mo).');
      return;
    }
    setUploadingOverrideProdId(productId);
    try {
      const up = await uploadSellerFileToR2(file, 'branding');
      if (up?.url) {
        updatePerProductOverride(productId, { image_url: up.url });
        notify('Visuel personnalisé enregistré pour ce produit.');
      }
    } catch (err: any) {
      notify(err?.message || 'Erreur lors du téléversement du visuel.');
    } finally {
      setUploadingOverrideProdId('');
      e.target.value = '';
    }
  };

  // 1 produit = 1 carte dédiée : jamais de collage multi-produits sur une même carte
  const activePreviewProductOverride = useMemo(() => {
    if (
      form.target_scope === 'shop' ||
      form.ad_format === 'featured_shop' ||
      form.creative_mode !== 'per_product' ||
      !activeSponsoredPreviewProduct
    ) {
      return null;
    }
    return form.per_product_overrides[activeSponsoredPreviewProduct.id] || null;
  }, [form.target_scope, form.ad_format, form.creative_mode, form.per_product_overrides, activeSponsoredPreviewProduct]);

  const activePreviewProductImage = useMemo(() => {
    const ovImg = String(activePreviewProductOverride?.image_url || '').trim();
    if (ovImg) return ovImg;
    const prodImg =
      form.target_scope !== 'shop' && activeSponsoredPreviewProduct
        ? String(activeSponsoredPreviewProduct?.images?.[0] || activeSponsoredPreviewProduct?.imageUrl || '').trim()
        : '';
    if (form.creative_mode === 'per_product') {
      if (prodImg) return prodImg;
      if (form.creative_image_url) return form.creative_image_url;
    } else {
      if (form.creative_image_url) return form.creative_image_url;
      if (prodImg) return prodImg;
    }
    return String(
      data.shopProfile?.shop_banner_url || data.shopProfile?.shop_avatar_url || ''
    ).trim();
  }, [
    activePreviewProductOverride,
    form.creative_mode,
    form.creative_image_url,
    form.target_scope,
    activeSponsoredPreviewProduct,
    data.shopProfile,
  ]);

  const previewImages = useMemo(
    () => (activePreviewProductImage ? [activePreviewProductImage] : []),
    [activePreviewProductImage]
  );

  const previewImage = activePreviewProductImage;
  const previewProductCount = form.target_scope === 'shop' ? 0 : 1;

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

  const getTargetValidationError = (): string | null => {
    if (form.target_scope === 'selected_products') {
      if (publishedProducts.length === 0) {
        return 'Publiez au moins un produit dans votre boutique avant de lancer une publicité produit.';
      }
      if (form.target_ids.length === 0) {
        return 'Sélectionnez au moins un produit à promouvoir.';
      }
    }
    if (form.target_scope === 'all_shop_products') {
      if (publishedProducts.length === 0) {
        return 'Publiez au moins un produit dans votre boutique avant de promouvoir tous vos produits.';
      }
      if (targetedProductsActive.length === 0) {
        return 'Vous avez exclu tous vos produits. Réintégrez au moins un produit pour lancer cette publicité.';
      }
    }
    if (form.target_scope === 'category') {
      if (publishedProducts.length === 0) {
        return 'Publiez au moins un produit dans votre boutique avant de promouvoir une catégorie.';
      }
      if (!form.target_category) {
        return 'Choisissez une catégorie cible.';
      }
      if (targetedProductsActive.length === 0) {
        return 'Aucun produit actif restant dans cette catégorie (vérifiez vos exclusions).';
      }
    }
    return null;
  };

  const targetValidationError = getTargetValidationError();

  const flashPriceValidationError = useMemo(() => {
    const hasFlashLayer = form.ad_format === 'flash_deal' || form.ad_format === 'global_campaign';
    if (!hasFlashLayer) return null;
    if (form.flash_original_price > 0 && form.flash_promo_price > 0 && form.flash_promo_price >= form.flash_original_price) {
      return 'Le prix réduit Flash doit être strictement inférieur au prix normal.';
    }
    if (form.creative_mode === 'per_product') {
      for (const ov of Object.values(form.per_product_overrides)) {
        const o = Number(ov?.flash_original_price || 0);
        const p = Number(ov?.flash_promo_price || 0);
        if (o > 0 && p > 0 && p >= o) {
          return 'Un produit personnalisé a un prix réduit Flash supérieur ou égal à son prix normal.';
        }
      }
    }
    return null;
  }, [form.ad_format, form.flash_original_price, form.flash_promo_price, form.creative_mode, form.per_product_overrides]);

  const scrollToStudioSection = (secId: string) => {
    const el = document.getElementById(secId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmitCampaign = async () => {
    if (submittingCampaign) return;
    if (!budgetConfigured) {
      notify('Choisissez d’abord votre budget ou votre formule à l’étape 1.');
      scrollToStudioSection('sm-ad-sec-1');
      return;
    }
    const validationErr = getTargetValidationError();
    if (validationErr) {
      notify(validationErr);
      scrollToStudioSection('sm-ad-sec-3');
      return;
    }
    if (flashPriceValidationError) {
      notify(flashPriceValidationError);
      scrollToStudioSection('sm-ad-sec-4');
      return;
    }

    // Carte Pub Visa préchargée obligatoire (aucun paiement Paystack direct au lancement)
    if (!isFreePrivilegedAccount && missingWalletFcfa > 0) {
      notify(
        wallet.available_balance_fcfa <= 0
          ? 'Votre Carte Pub Visa est vide. Veuillez la recharger avant de lancer votre publicité.'
          : `Solde insuffisant sur votre Carte Pub Visa. Il manque ${fmt(missingWalletFcfa)} — rechargez votre carte avant de lancer.`
      );
      setCustomRechargeAmount(Math.max(500, Math.ceil(missingWalletFcfa / 100) * 100));
      setRechargeModalOpen(true);
      return;
    }

    const hasFlashLayer = form.ad_format === 'flash_deal' || form.ad_format === 'global_campaign';
    const flashEndIso =
      hasFlashLayer && form.flash_end_at
        ? (() => {
            const parsed = Date.parse(form.flash_end_at);
            return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
          })()
        : '';

    const activeSet = new Set(targetedProductsActive.map((p) => p.id));
    const effectiveCreativeMode =
      form.target_scope === 'shop' || form.ad_format === 'featured_shop' ? 'global' : form.creative_mode;
    const filteredOverrides: Record<string, any> = {};
    if (effectiveCreativeMode === 'per_product') {
      for (const [pid, ov] of Object.entries(form.per_product_overrides)) {
        if (!activeSet.has(pid) || !ov) continue;
        const hasAny =
          Boolean(ov.theme?.trim()) ||
          Boolean(ov.flash_theme?.trim()) ||
          Boolean(ov.image_url?.trim()) ||
          Boolean(ov.headline?.trim()) ||
          Boolean(ov.subtitle?.trim()) ||
          Boolean(ov.badge?.trim()) ||
          Boolean(ov.cta?.trim()) ||
          Number(ov.flash_promo_price || 0) > 0;
        if (hasAny) {
          filteredOverrides[pid] = {
            ...(ov.theme?.trim() ? { theme: ov.theme.trim() } : {}),
            ...(ov.flash_theme?.trim() && form.ad_format === 'global_campaign'
              ? { flashTheme: ov.flash_theme.trim() }
              : {}),
            ...(ov.image_url?.trim() ? { imageUrl: ov.image_url.trim() } : {}),
            ...(ov.headline?.trim() ? { headline: ov.headline.trim() } : {}),
            ...(ov.subtitle?.trim() ? { subtitle: ov.subtitle.trim() } : {}),
            ...(ov.badge?.trim() ? { badge: ov.badge.trim() } : {}),
            ...(ov.cta?.trim() ? { cta: ov.cta.trim() } : {}),
            ...(Number(ov.flash_original_price || 0) > 0
              ? { flashOriginalPrice: Number(ov.flash_original_price) }
              : {}),
            ...(Number(ov.flash_promo_price || 0) > 0
              ? { flashPromoPrice: Number(ov.flash_promo_price) }
              : {}),
            ...(Number(ov.flash_discount_pct || 0) > 0
              ? { flashDiscountPct: Number(ov.flash_discount_pct) }
              : {}),
          };
        }
      }
    }

    const computedGlobalPct =
      form.flash_original_price > 0 && form.flash_promo_price > 0 && form.flash_promo_price < form.flash_original_price
        ? Math.max(1, Math.min(95, Math.round(((form.flash_original_price - form.flash_promo_price) / form.flash_original_price) * 100)))
        : form.flash_discount_pct;

    setSubmittingCampaign(true);
    try {
      const res = await SellerCenterAPI.saveAdCampaign({
        name: form.name.trim() || form.creative_headline.trim() || `${FORMAT_LABELS[form.ad_format]} — ${data.shopProfile?.shop_name || 'Boutique'}`,
        ad_format: form.ad_format,
        objective: form.objective,
        target_scope: form.target_scope,
        target_ids: form.target_scope === 'selected_products' ? form.target_ids : [],
        excluded_ids: form.target_scope === 'shop' ? [] : form.excluded_ids,
        creative_mode: effectiveCreativeMode,
        per_product_overrides: filteredOverrides,
        target_category: form.target_scope === 'category' ? form.target_category : '',
        billing_model: form.billing_model,
        plan_id: form.plan_id || '',
        duration_days: selectedPlanObj ? selectedPlanObj.duration_days : form.duration_days,
        daily_budget: Math.max(form.daily_budget, pricingBreakdown.effectiveMinDaily),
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
        creative_flash_theme: form.ad_format === 'global_campaign' ? form.creative_flash_theme : '',
        flash_discount_pct: hasFlashLayer ? computedGlobalPct : 0,
        flash_original_price: hasFlashLayer ? form.flash_original_price : 0,
        flash_promo_price: hasFlashLayer ? form.flash_promo_price : 0,
        flash_end_at: flashEndIso,
        payment_mode: 'wallet',
      });

      notify(
        res.is_free_privileged_ad
          ? 'Campagne publiée gratuitement en direct (priorité basse derrière les publicités payantes).'
          : res.approval_status === 'approved'
          ? 'Campagne prélevée sur votre Carte Pub Visa et diffusée en direct sur StudyMarket.'
          : 'Campagne prélevée sur votre Carte Pub Visa et transmise pour validation par l’administrateur.'
      );
      setSubTab('overview');
      setBudgetConfigured(false);
      setCustomDurationMode(false);
      window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
      await loadAdsDashboard(true);
      onRefresh();
    } catch (err: any) {
      const msg = String(err?.message || 'Impossible de créer cette campagne.');
      notify(msg);
      if (msg.toLowerCase().includes('carte pub') || msg.toLowerCase().includes('recharger') || msg.toLowerCase().includes('solde insuffisant')) {
        setCustomRechargeAmount(Math.max(500, Math.ceil(Math.max(missingWalletFcfa, estimatedCostFcfa) / 100) * 100));
        setRechargeModalOpen(true);
      }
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

  const handleDeleteCampaignPermanently = async (campId: string) => {
    setBusyCampId(campId);
    try {
      await SellerCenterAPI.deleteAdDraft(campId);
      setConfirmDeleteCampId('');
      notify('Campagne supprimée définitivement de votre historique.');
      window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
      await loadAdsDashboard(true);
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer cette campagne.');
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
      plan.ad_format === 'flash_deal' ||
      plan.ad_format === 'global_campaign'
        ? plan.ad_format
        : 'sponsored_product';
    setForm((f) => ({
      ...f,
      ad_format: fmtId,
      target_scope: fmtId === 'featured_shop' ? 'shop' : f.target_scope === 'shop' ? 'selected_products' : f.target_scope,
      creative_theme: getDefaultTemplateForAdFormat(fmtId, 'carousel'),
      creative_flash_theme:
        fmtId === 'global_campaign' ? getDefaultTemplateForAdFormat('global_campaign', 'flash') : f.creative_flash_theme,
      billing_model: 'pack_duration',
      plan_id: plan.id,
      duration_days: plan.duration_days || 7,
      name: `${plan.name} — ${data.shopProfile?.shop_name || 'Boutique'}`,
    }));
    setTemplateCategoryFilter('all');
    setBudgetConfigured(true);
    setCustomDurationMode(false);
    setSubTab('create');
  };

  const maxDailyImp = useMemo(
    () => Math.max(1, ...dailyStats.map((d) => Math.max(d.impressions, d.clicks))),
    [dailyStats]
  );

  const selectedThemeSpec = getAdTemplateSpec(form.creative_theme);
  const selectedFlashThemeSpec = getAdTemplateSpec(form.creative_flash_theme);
  const sponsoredThemeStyle = getSponsoredProductThemeStyle(form.creative_theme);

  // Modèles STRICTEMENT filtrés pour le format actif (zéro mélange entre types de pub)
  const formatScopedTemplates = useMemo(
    () => getTemplatesForAdFormat(form.ad_format, globalTemplateSlot),
    [form.ad_format, globalTemplateSlot]
  );

  const availableTemplateSubCategories = useMemo(() => {
    const seen = new Set<AdTemplateCategory>();
    const list: Array<{ id: AdTemplateCategory; label: string }> = [];
    for (const t of formatScopedTemplates) {
      if (!seen.has(t.category)) {
        seen.add(t.category);
        list.push({ id: t.category, label: CATEGORY_FILTER_LABELS[t.category] || t.categoryLabel });
      }
    }
    return list;
  }, [formatScopedTemplates]);

  const visibleTemplates = useMemo(() => {
    if (templateCategoryFilter === 'all') return formatScopedTemplates;
    const filtered = formatScopedTemplates.filter((t) => t.category === templateCategoryFilter);
    return filtered.length > 0 ? filtered : formatScopedTemplates;
  }, [formatScopedTemplates, templateCategoryFilter]);

  const previewHeadlineText =
    form.creative_headline.trim() ||
    (form.ad_format === 'featured_shop'
      ? data.shopProfile?.shop_name || 'Votre Boutique Officielle'
      : primarySelectedProduct?.title || 'Offre Spéciale StudyMarket');

  const previewSubtitleText =
    form.creative_subtitle.trim() ||
    (form.ad_format === 'featured_shop'
      ? `${data.shopProfile?.shop_name || 'Boutique vérifiée'} · Catalogue officiel`
      : `${data.shopProfile?.shop_name || 'Votre boutique'} · Disponible sur StudyMarket`);

  const handleSelectAdFormat = (nextFormat: AdFormat) => {
    setForm((f) => {
      const allowedMain = getTemplatesForAdFormat(nextFormat, 'carousel');
      const nextTheme = allowedMain.some((t) => t.id === f.creative_theme)
        ? f.creative_theme
        : getDefaultTemplateForAdFormat(nextFormat, 'carousel');
      const allowedFlash = getTemplatesForAdFormat('flash_deal', 'flash');
      const nextFlashTheme = allowedFlash.some((t) => t.id === f.creative_flash_theme)
        ? f.creative_flash_theme
        : getDefaultTemplateForAdFormat('flash_deal', 'flash');
      const currentPlan = plans.find((p) => p.id === f.plan_id);
      const keepPlan = !currentPlan || currentPlan.ad_format === nextFormat;
      if (!keepPlan && f.billing_model === 'pack_duration') {
        setCustomDurationMode(true);
      }
      return {
        ...f,
        ad_format: nextFormat,
        plan_id: keepPlan ? f.plan_id : '',
        target_scope:
          nextFormat === 'featured_shop'
            ? 'shop'
            : f.target_scope === 'shop'
            ? 'selected_products'
            : f.target_scope,
        creative_theme: nextTheme,
        creative_flash_theme: nextFlashTheme,
      };
    });
    setTemplateCategoryFilter('all');
    setGlobalTemplateSlot('carousel');
    setGlobalPreviewTab('carousel');
  };

  const handleSelectPlanInBudget = (plan: any) => {
    const planFormat: AdFormat =
      plan.ad_format === 'carousel_banner' ||
      plan.ad_format === 'featured_shop' ||
      plan.ad_format === 'flash_deal' ||
      plan.ad_format === 'global_campaign'
        ? plan.ad_format
        : 'sponsored_product';
    setForm((f) => {
      const allowedMain = getTemplatesForAdFormat(planFormat, 'carousel');
      const nextTheme = allowedMain.some((t) => t.id === f.creative_theme)
        ? f.creative_theme
        : getDefaultTemplateForAdFormat(planFormat, 'carousel');
      const allowedFlash = getTemplatesForAdFormat('flash_deal', 'flash');
      const nextFlashTheme = allowedFlash.some((t) => t.id === f.creative_flash_theme)
        ? f.creative_flash_theme
        : getDefaultTemplateForAdFormat('flash_deal', 'flash');
      return {
        ...f,
        billing_model: 'pack_duration',
        plan_id: plan.id,
        ad_format: planFormat,
        target_scope:
          planFormat === 'featured_shop'
            ? 'shop'
            : f.target_scope === 'shop'
            ? 'selected_products'
            : f.target_scope,
        duration_days: Number(plan.duration_days || 7),
        creative_theme: nextTheme,
        creative_flash_theme: nextFlashTheme,
      };
    });
    setBudgetConfigured(true);
    setCustomDurationMode(false);
    setTemplateCategoryFilter('all');
    setGlobalTemplateSlot('carousel');
    setGlobalPreviewTab('carousel');
  };

  const renderTemplateGalleryPicker = (alwaysExpanded = false) => {
    const isGlobal = form.ad_format === 'global_campaign';
    const isProductCardMode = form.ad_format === 'sponsored_product';
    const activeThemeId = isGlobal && globalTemplateSlot === 'flash' ? form.creative_flash_theme : form.creative_theme;
    const activeCardFormatForPreview =
      isGlobal ? (globalTemplateSlot === 'flash' ? 'flash_deal' : 'carousel_banner') : form.ad_format;
    const isOpen = alwaysExpanded || templateDrawerOpen;

    return (
      <div
        className={`rounded-lg border transition-all overflow-hidden ${
          isDark ? 'border-slate-700/80 bg-[#0f172a]' : 'border-slate-200 bg-slate-50/60'
        }`}
      >
        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold">
              {form.creative_mode === 'per_product' && form.target_scope !== 'shop' && form.ad_format !== 'featured_shop'
                ? `Modèle par défaut (repli) — ${FORMAT_LABELS[form.ad_format]}`
                : `Modèle visuel — ${FORMAT_LABELS[form.ad_format]}`}
            </div>
            <div className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {isGlobal ? (
                <>
                  Carrousel : <strong className={isDark ? 'text-slate-100' : 'text-slate-900'}>{selectedThemeSpec.shortLabel}</strong> · Chrono Offres :{' '}
                  <strong className={isDark ? 'text-slate-100' : 'text-slate-900'}>{selectedFlashThemeSpec.shortLabel}</strong>
                </>
              ) : (
                <>
                  Modèle actif : <strong className={isDark ? 'text-slate-100' : 'text-slate-900'}>{selectedThemeSpec.label}</strong> ({formatScopedTemplates.length} disponibles)
                </>
              )}
              {form.creative_mode === 'per_product' && form.target_scope !== 'shop' && form.ad_format !== 'featured_shop' && (
                <span className="ml-1.5 text-[#0051c3] dark:text-blue-300 font-medium">
                  · Personnalisable produit par produit à l’étape 4
                </span>
              )}
            </div>
          </div>

          {!alwaysExpanded && (
            <button
              type="button"
              onClick={() => setTemplateDrawerOpen((o) => !o)}
              className={`px-3 py-1.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap shrink-0 ${
                isOpen
                  ? isDark
                    ? 'border-blue-400/60 bg-blue-500/15 text-blue-200'
                    : 'border-[#0051c3]/50 bg-[#eff6ff] text-[#0051c3]'
                  : isDark
                  ? 'border-slate-700 bg-slate-800 text-slate-200 hover:border-slate-600'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
              }`}
            >
              <span>{isOpen ? 'Masquer les modèles' : 'Changer de modèle'}</span>
              {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {isOpen && (
          <div className={`px-3.5 pb-3.5 pt-3 border-t space-y-3 animate-fadeIn ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            {isGlobal && (
              <div
                className={`grid grid-cols-2 gap-1 p-1 rounded-lg border ${
                  isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setGlobalTemplateSlot('carousel');
                    setGlobalPreviewTab('carousel');
                    setTemplateCategoryFilter('all');
                  }}
                  className={`py-1.5 px-2.5 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap truncate ${
                    globalTemplateSlot === 'carousel'
                      ? 'bg-[#0051c3] text-white'
                      : isDark
                      ? 'text-slate-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  1. Carte Carrousel ({selectedThemeSpec.shortLabel})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGlobalTemplateSlot('flash');
                    setGlobalPreviewTab('flash');
                    setTemplateCategoryFilter('all');
                  }}
                  className={`py-1.5 px-2.5 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap truncate ${
                    globalTemplateSlot === 'flash'
                      ? 'bg-[#0051c3] text-white'
                      : isDark
                      ? 'text-slate-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  2. Carte Chrono Offres ({selectedFlashThemeSpec.shortLabel})
                </button>
              </div>
            )}

            {availableTemplateSubCategories.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTemplateCategoryFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition whitespace-nowrap ${
                    templateCategoryFilter === 'all'
                      ? 'border-[#0051c3] bg-[#0051c3] text-white'
                      : isDark
                      ? 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-600'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                  }`}
                >
                  Tous ({formatScopedTemplates.length})
                </button>
                {availableTemplateSubCategories.map((cat) => {
                  const active = templateCategoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setTemplateCategoryFilter(cat.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition whitespace-nowrap ${
                        active
                          ? 'border-[#0051c3] bg-[#0051c3] text-white'
                          : isDark
                          ? 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-600'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            )}

            {isProductCardMode ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {visibleTemplates.map((tpl) => {
                  const isSelected = activeThemeId === tpl.id;
                  const pStyle = getSponsoredProductThemeStyle(tpl.id);
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, creative_theme: tpl.id }))}
                      className={`text-left rounded-lg p-2 border transition cursor-pointer flex flex-col gap-1.5 ${
                        isSelected
                          ? isDark
                            ? 'border-blue-400 bg-blue-500/15'
                            : 'border-[#0051c3] bg-[#eff6ff]'
                          : isDark
                          ? 'border-slate-700/80 bg-[#111827] hover:border-slate-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div
                        className={`rounded-md border overflow-hidden ${
                          isDark ? 'bg-[#131926]' : 'bg-white'
                        } ${pStyle.cardBorderCls}`}
                      >
                        <div className="relative h-16 bg-slate-100 dark:bg-slate-800 flex items-center justify-center p-1.5">
                          <span
                            className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[7.5px] font-bold uppercase tracking-wider ${pStyle.badgeCls}`}
                          >
                            {form.creative_badge.trim() || tpl.defaultBadge}
                          </span>
                          {previewImage ? (
                            <img
                              src={previewImage}
                              alt={tpl.shortLabel}
                              referrerPolicy="no-referrer"
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <Target className="w-5 h-5 opacity-30" />
                          )}
                        </div>
                        <div className="px-2 py-1.5">
                          <div className="text-[10px] font-semibold truncate">
                            {primarySelectedProduct?.title || 'Aperçu produit'}
                          </div>
                          <div className={`text-[10px] font-bold tabular-nums ${pStyle.accentPriceCls}`}>
                            {primarySelectedProduct?.price || 'Prix article'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-1 px-0.5">
                        <span className="text-[10.5px] font-semibold truncate">{tpl.shortLabel}</span>
                        {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400 shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {visibleTemplates.map((tpl) => {
                  const isSelected = activeThemeId === tpl.id;
                  const isFlashCard = activeCardFormatForPreview === 'flash_deal';
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() =>
                        setForm((f) =>
                          isGlobal && globalTemplateSlot === 'flash'
                            ? { ...f, creative_flash_theme: tpl.id }
                            : { ...f, creative_theme: tpl.id }
                        )
                      }
                      className={`group text-left rounded-lg p-2 border transition cursor-pointer flex flex-col gap-1.5 ${
                        isSelected
                          ? isDark
                            ? 'border-blue-400 bg-blue-500/15'
                            : 'border-[#0051c3] bg-[#eff6ff]'
                          : isDark
                          ? 'border-slate-700/80 bg-[#111827] hover:border-slate-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <AdBannerTemplateCard
                        templateId={tpl.id}
                        adFormat={activeCardFormatForPreview}
                        badge={form.creative_badge.trim() || tpl.defaultBadge}
                        title={
                          tpl.category === 'christmas' && !form.creative_headline.trim()
                            ? 'Offres Spéciales de Noël'
                            : previewHeadlineText
                        }
                        subtitle={previewSubtitleText}
                        cta={form.creative_cta.trim() || tpl.defaultCta}
                        image={previewImage}
                        images={previewImages}
                        productCount={previewProductCount}
                        discountPct={isFlashCard ? form.flash_discount_pct || 25 : tpl.id === 'promo_ticket' ? 20 : 0}
                        originalPrice={isFlashCard ? form.flash_original_price : 0}
                        promoPrice={isFlashCard ? form.flash_promo_price : 0}
                        endAt={isFlashCard ? form.flash_end_at : undefined}
                        size="thumbnail"
                        className="pointer-events-none"
                      />
                      <div className="flex items-start justify-between gap-2 px-0.5">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold leading-snug truncate">{tpl.label}</div>
                          <div className={`text-[10px] leading-snug line-clamp-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {tpl.description}
                          </div>
                        </div>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-[#0051c3] dark:text-blue-400 shrink-0 mt-0.5" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* En-tête logiciel StudyCloud épuré (style Classes / Moyenne) */}
      <div
        className={`rounded-xl border overflow-hidden ${
          isDark ? 'bg-[#111827] border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <StudyMarketAdsLogo className="w-9 h-9 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold tracking-tight truncate">
                StudyMarket Ads
              </h2>
              <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Gestion de campagnes · 1 produit = 1 carte dédiée · Prélèvement Carte Pub Visa
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadAdsDashboard(true)}
              disabled={refreshing}
              title="Actualiser les données"
              aria-label="Actualiser les données"
              className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer transition ${
                isDark
                  ? 'bg-[#0f172a] border-slate-700 text-slate-300 hover:bg-slate-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            {subTab !== 'create' && (
              <button
                type="button"
                onClick={() => setSubTab('create')}
                className="px-3.5 py-2 rounded-lg bg-[#0051c3] hover:bg-[#00409c] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nouvelle campagne</span>
              </button>
            )}
          </div>
        </div>

        {/* Navigation par onglets soulignés (sobre, structurée, sans encadrements confus) */}
        <div
          className={`px-4 sm:px-5 border-t flex items-center gap-1 sm:gap-5 overflow-x-auto ${
            isDark ? 'border-slate-800 bg-[#0f172a]/50' : 'border-slate-200 bg-slate-50/60'
          }`}
        >
          {(
            [
              { id: 'overview', label: `Campagnes (${campaigns.length})`, Icon: BarChart3 },
              { id: 'create', label: 'Nouvelle campagne', Icon: Plus },
              { id: 'offers', label: 'Tarifs & Offres', Icon: Layers },
              { id: 'ledger', label: 'Relevé & Sécurité', Icon: ShieldCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.Icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`py-2.5 px-2 sm:px-1 border-b-2 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 -mb-px ${
                  active
                    ? isDark
                      ? 'border-blue-400 text-blue-300'
                      : 'border-[#0051c3] text-[#0051c3]'
                    : isDark
                    ? 'border-transparent text-slate-400 hover:text-slate-200'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bandeau discret Compte Privilège Publicités Gratuites (si activé par l'Admin) */}
      {isFreePrivilegedAccount && (
        <div
          className={`rounded-xl border px-4 py-2.5 flex items-center gap-2.5 text-xs ${
            isDark
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
              : 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
          }`}
        >
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div className="leading-snug">
            <span className="font-semibold">Compte Privilège activé :</span>{' '}
            <span className="opacity-85">
              tous les formats sont diffusés gratuitement (0 FCFA) en priorité basse après les campagnes payantes.
            </span>
          </div>
        </div>
      )}

      {loading && !dashboard ? (
        <SellerCard isDark={isDark} className="p-10 flex flex-col items-center justify-center gap-2 text-xs">
          <Loader2 className="w-5 h-5 animate-spin text-[#0051c3] dark:text-blue-400" />
          <span className="opacity-75 font-medium">Chargement de votre espace publicitaire...</span>
        </SellerCard>
      ) : (
        <>
          {/* ============================================================== */}
          {/* ONGLET 1 : VUE D'ENSEMBLE, CARTE PUB VISA & CAMPAGNES          */}
          {/* ============================================================== */}
          {subTab === 'overview' && (
            <div className="space-y-4">
              {/* Grille supérieure : Carte Visa à gauche + 4 KPI consolidés & Graphique à droite */}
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
                  {/* 4 indicateurs clés consolidés (lisibilité exécutive) */}
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      {
                        label: 'Visibilité & Clics',
                        value: kpis.totalImpressions.toLocaleString('fr-FR'),
                        sub: `${kpis.totalClicks.toLocaleString('fr-FR')} clics · CTR ${kpis.ctr.toFixed(1)}% · ${kpis.activeCount} active${kpis.activeCount > 1 ? 's' : ''}`,
                        Icon: Eye,
                        iconBg: 'bg-sky-500/12 text-sky-500',
                      },
                      {
                        label: 'Conversions & Contacts',
                        value: kpis.totalOrders.toLocaleString('fr-FR'),
                        sub: `${kpis.totalCart} paniers · ${kpis.totalCliptok} ClipChat`,
                        Icon: ShoppingBag,
                        iconBg: 'bg-indigo-500/12 text-indigo-500',
                      },
                      {
                        label: 'Chiffre d’affaires pub',
                        value: fmt(kpis.totalRevenue),
                        sub: `Rentabilité ROAS : ${kpis.roas.toFixed(2)}x`,
                        Icon: TrendingUp,
                        iconBg: 'bg-emerald-500/12 text-emerald-500',
                      },
                      {
                        label: 'Budget consommé',
                        value: fmt(kpis.totalSpent),
                        sub: `Engagé actif : ${fmt(wallet.reserved_balance_fcfa)}`,
                        Icon: CreditCard,
                        iconBg: 'bg-orange-500/12 text-orange-500',
                      },
                    ].map((kpi) => {
                      const Icon = kpi.Icon;
                      return (
                        <SellerCard key={kpi.label} isDark={isDark} className="p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[11px] font-bold truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {kpi.label}
                            </span>
                            <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${kpi.iconBg}`}>
                              <Icon className="w-3.5 h-3.5" />
                            </span>
                          </div>
                          <div className="text-lg sm:text-xl font-black tabular-nums tracking-tight truncate">
                            {kpi.value}
                          </div>
                          <div className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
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
                      onClick={() => setSubTab('create')}
                      className="px-4 py-2 rounded-lg bg-[#0051c3] hover:bg-[#00409c] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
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
                                  <span>{BILLING_LABELS[c.billing_model] || c.billing_model}</span>
                                  <span>·</span>
                                  <span>{c.start_date} → {c.end_date}</span>
                                  {c.target_scope !== 'shop' && (
                                    <>
                                      <span>·</span>
                                      <span className="font-semibold text-[#0051c3] dark:text-blue-400">
                                        {c.creative_mode === 'per_product'
                                          ? `Cartes individuelles (${Object.keys(c.per_product_overrides || {}).length})`
                                          : 'Carte collective'}
                                      </span>
                                    </>
                                  )}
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
                              {c.target_scope !== 'shop' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManageProductsCampaign(c);
                                    setManageProdSearch('');
                                    setManageProdTab('active');
                                    setManageProdVisibleCount(50);
                                    setEditingModalProdId('');
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                    isDark
                                      ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                  }`}
                                  title="Rechercher, retirer ou personnaliser chaque produit de cette campagne"
                                >
                                  <ShoppingBag className="w-3.5 h-3.5 text-orange-500" />
                                  <span>
                                    Produits
                                    {Array.isArray(c.excluded_ids) && c.excluded_ids.length > 0
                                      ? ` (-${c.excluded_ids.length})`
                                      : ''}
                                  </span>
                                </button>
                              )}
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

                              {(c.payment_status === 'pending_payment' ||
                                c.status === 'stopped' ||
                                c.status === 'completed' ||
                                c.approval_status === 'rejected' ||
                                c.approval_status === 'suspended') &&
                                (confirmDeleteCampId === c.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleDeleteCampaignPermanently(c.id)}
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      {isBusy ? 'Suppression...' : 'Confirmer'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmDeleteCampId('')}
                                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                        isDark
                                          ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                                          : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                                      }`}
                                    >
                                      Annuler
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmDeleteCampId(c.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 border border-rose-500/30 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    title="Supprimer définitivement cette campagne de l'historique"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                                  </button>
                                ))}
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
          {/* ONGLET 2 : CRÉATION DE CAMPAGNE — FLUX VERTICAL CONTINU (1→5)  */}
          {/* ============================================================== */}
          {subTab === 'create' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Colonne gauche : Formulaire vertical unique, sections nettes et bien séparées */}
              <div
                className={`xl:col-span-7 rounded-xl border overflow-hidden divide-y ${
                  isDark
                    ? 'bg-[#111827] border-slate-800 divide-slate-800'
                    : 'bg-white border-slate-200 divide-slate-200'
                }`}
              >
                {/* Sommaire de navigation rapide (en une seule ligne propre) */}
                <div
                  className={`px-4 sm:px-6 py-3 flex items-center gap-2 overflow-x-auto ${
                    isDark ? 'bg-[#0f172a]' : 'bg-slate-50/90'
                  }`}
                >
                  {[
                    { id: 'sm-ad-sec-1', num: '1', label: 'Budget', done: budgetConfigured },
                    { id: 'sm-ad-sec-2', num: '2', label: 'Format', done: true },
                    { id: 'sm-ad-sec-3', num: '3', label: 'Produits', done: !targetValidationError },
                    { id: 'sm-ad-sec-4', num: '4', label: 'Contenu', done: !flashPriceValidationError },
                    {
                      id: 'sm-ad-sec-5',
                      num: '5',
                      label: 'Lancement',
                      done: budgetConfigured && !targetValidationError && !flashPriceValidationError,
                    },
                  ].map((item, idx) => (
                    <React.Fragment key={item.id}>
                      {idx > 0 && (
                        <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-slate-600' : 'text-slate-300'}`} />
                      )}
                      <button
                        type="button"
                        onClick={() => scrollToStudioSection(item.id)}
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-1 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                          item.done
                            ? isDark
                              ? 'text-slate-200 hover:bg-slate-800'
                              : 'text-slate-800 hover:bg-slate-200/70'
                            : isDark
                            ? 'text-slate-400 hover:bg-slate-800'
                            : 'text-slate-500 hover:bg-slate-200/70'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full text-[10px] font-bold inline-flex items-center justify-center ${
                            item.done
                              ? isDark
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-emerald-100 text-emerald-700'
                              : isDark
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {item.num}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    </React.Fragment>
                  ))}
                </div>

                {/* ========================================================== */}
                {/* SECTION 1 : BUDGET & FORMULE (TOUJOURS EN PREMIER)         */}
                {/* ========================================================== */}
                <section id="sm-ad-sec-1" className="p-5 sm:p-6 space-y-4 scroll-mt-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-md bg-[#0051c3] dark:bg-blue-600 text-white text-xs font-bold inline-flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <div>
                        <h3 className="text-sm font-bold tracking-tight">Budget &amp; formule publicitaire</h3>
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Définissez d’abord votre budget ou votre forfait avant de configurer le reste de la campagne.
                        </p>
                      </div>
                    </div>

                    {!isFreePrivilegedAccount && (
                      <div
                        className={`px-3 py-1.5 rounded-lg border text-[11px] flex items-center gap-2.5 shrink-0 ${
                          isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Carte Pub :</span>
                        <span className="font-bold tabular-nums">{fmt(wallet.available_balance_fcfa)}</span>
                        <button
                          type="button"
                          onClick={() => setRechargeModalOpen(true)}
                          className="font-semibold text-[#0051c3] dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Recharger
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Choix du mode de facturation (barre segmentée neutre & précise) */}
                  <div
                    className={`grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg border ${
                      isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-100/90 border-slate-200'
                    }`}
                  >
                    {(
                      [
                        { id: 'pack_duration' as BillingModel, title: 'Forfait Durée', sub: 'Prix fixe' },
                        { id: 'pack_views' as BillingModel, title: 'Pack Vues', sub: 'Impressions' },
                        { id: 'cpc' as BillingModel, title: 'Budget CPC', sub: `${adConfig.default_cpc_fcfa} F / clic` },
                        { id: 'cpm' as BillingModel, title: 'Budget CPM', sub: `${adConfig.default_cpm_fcfa} F / 1000` },
                      ]
                    ).map((bm) => {
                      const active = form.billing_model === bm.id;
                      return (
                        <button
                          key={bm.id}
                          type="button"
                          onClick={() => {
                            setForm((f) => ({
                              ...f,
                              billing_model: bm.id,
                              plan_id: bm.id === 'pack_duration' ? f.plan_id : '',
                            }));
                            if (bm.id === 'pack_duration') {
                              setBudgetConfigured(Boolean(form.plan_id) || customDurationMode);
                            } else {
                              setCustomDurationMode(false);
                              setBudgetConfigured(false);
                            }
                          }}
                          className={`px-2.5 py-2 rounded-md text-left transition cursor-pointer ${
                            active
                              ? isDark
                                ? 'bg-[#1e293b] text-white shadow-2xs'
                                : 'bg-white text-slate-900 shadow-2xs'
                              : isDark
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <div className={`text-xs font-semibold ${active ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                            {bm.title}
                          </div>
                          <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {bm.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Option A : Forfait Durée (liste structurée avec boutons radio propres) */}
                  {form.billing_model === 'pack_duration' && (
                    <div className="space-y-3">
                      <div
                        className={`rounded-lg border overflow-hidden divide-y ${
                          isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-200'
                        }`}
                      >
                        {plans
                          .filter((p) => p.ad_format !== 'wallet_credit')
                          .map((p) => {
                            const selected = budgetConfigured && !customDurationMode && form.plan_id === p.id;
                            const formatName =
                              FORMAT_LABELS[(p.ad_format as AdFormat) || 'sponsored_product'] || 'Produit Sponsorisé';
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => handleSelectPlanInBudget(p)}
                                className={`w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                                  selected
                                    ? isDark
                                      ? 'bg-blue-500/12'
                                      : 'bg-[#eff6ff]'
                                    : isDark
                                    ? 'bg-[#111827] hover:bg-slate-800/60'
                                    : 'bg-white hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-start gap-3 min-w-0">
                                  <span
                                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition ${
                                      selected
                                        ? 'border-[#0051c3] dark:border-blue-400'
                                        : isDark
                                        ? 'border-slate-600'
                                        : 'border-slate-300'
                                    }`}
                                  >
                                    {selected && (
                                      <span className="w-2 h-2 rounded-full bg-[#0051c3] dark:bg-blue-400" />
                                    )}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span
                                        className={`text-xs font-semibold ${
                                          selected ? 'text-[#0051c3] dark:text-blue-300' : ''
                                        }`}
                                      >
                                        {p.name}
                                      </span>
                                      <span
                                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                                          isDark
                                            ? 'bg-slate-800 text-slate-300'
                                            : 'bg-slate-100 text-slate-600'
                                        }`}
                                      >
                                        {formatName} · {p.duration_days} j
                                      </span>
                                    </div>
                                    <p className={`text-[11px] mt-0.5 line-clamp-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                      {p.description}
                                    </p>
                                  </div>
                                </div>
                                <span
                                  className={`text-xs font-bold tabular-nums shrink-0 ${
                                    selected
                                      ? 'text-[#0051c3] dark:text-blue-300'
                                      : isDark
                                      ? 'text-slate-200'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {fmt(p.price)}
                                </span>
                              </button>
                            );
                          })}

                        {/* Option durée libre sur mesure */}
                        <button
                          type="button"
                          onClick={() => {
                            setForm((f) => ({ ...f, billing_model: 'pack_duration', plan_id: '' }));
                            setCustomDurationMode(true);
                            setBudgetConfigured(true);
                          }}
                          className={`w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                            budgetConfigured && customDurationMode
                              ? isDark
                                ? 'bg-blue-500/12'
                                : 'bg-[#eff6ff]'
                              : isDark
                              ? 'bg-[#111827] hover:bg-slate-800/60'
                              : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition ${
                                budgetConfigured && customDurationMode
                                  ? 'border-[#0051c3] dark:border-blue-400'
                                  : isDark
                                  ? 'border-slate-600'
                                  : 'border-slate-300'
                              }`}
                            >
                              {budgetConfigured && customDurationMode && (
                                <span className="w-2 h-2 rounded-full bg-[#0051c3] dark:bg-blue-400" />
                              )}
                            </span>
                            <div>
                              <div
                                className={`text-xs font-semibold ${
                                  budgetConfigured && customDurationMode ? 'text-[#0051c3] dark:text-blue-300' : ''
                                }`}
                              >
                                Durée libre sur mesure
                              </div>
                              <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                Choisissez exactement le nombre de jours (1 à 90 jours) selon votre format.
                              </p>
                            </div>
                          </div>
                          <span className={`text-[11px] font-semibold shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Sur mesure
                          </span>
                        </button>
                      </div>

                      {budgetConfigured && customDurationMode && (
                        <div
                          className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div>
                            <label htmlFor="sm-ad-custom-days" className="text-xs font-semibold block">
                              Nombre de jours de diffusion
                            </label>
                            <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              Tarif journalier calculé automatiquement selon le format choisi à l’étape 2.
                            </span>
                          </div>
                          <input
                            id="sm-ad-custom-days"
                            type="number"
                            min={1}
                            max={90}
                            value={form.duration_days}
                            onChange={(e) => {
                              setForm((f) => ({
                                ...f,
                                duration_days: Math.max(1, Math.min(90, Number(e.target.value) || 1)),
                              }));
                              setBudgetConfigured(true);
                            }}
                            className={`${sellerInputClass(isDark)} sm:w-32 tabular-nums`}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Option B : Pack Vues */}
                  {form.billing_model === 'pack_views' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[2000, 5000, 10000, 25000].map((views) => {
                          const active = budgetConfigured && form.target_impressions === views;
                          const est = Math.max(500, Math.round((views / 1000) * adConfig.default_cpm_fcfa));
                          return (
                            <button
                              key={views}
                              type="button"
                              onClick={() => {
                                setForm((f) => ({ ...f, target_impressions: views, plan_id: '' }));
                                setBudgetConfigured(true);
                              }}
                              className={`p-3 rounded-lg border text-left transition cursor-pointer ${
                                active
                                  ? isDark
                                    ? 'border-blue-400 bg-blue-500/15'
                                    : 'border-[#0051c3] bg-[#eff6ff]'
                                  : isDark
                                  ? 'border-slate-800 bg-[#0f172a] hover:border-slate-700'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <div className={`text-xs font-bold tabular-nums ${active ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                                {views.toLocaleString('fr-FR')} vues
                              </div>
                              <div className={`text-[11px] mt-0.5 tabular-nums ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                Base {fmt(est)}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] font-semibold block mb-1">Volume exact d’impressions</label>
                          <select
                            value={form.target_impressions}
                            onChange={(e) => {
                              setForm((f) => ({ ...f, target_impressions: Number(e.target.value) || 2000, plan_id: '' }));
                              setBudgetConfigured(true);
                            }}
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
                          <label className="text-[11px] font-semibold block mb-1">Fenêtre maximale (jours)</label>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={form.duration_days}
                            onChange={(e) => {
                              setForm((f) => ({
                                ...f,
                                duration_days: Math.max(1, Math.min(60, Number(e.target.value) || 7)),
                              }));
                              setBudgetConfigured(true);
                            }}
                            className={`${sellerInputClass(isDark)} tabular-nums`}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Option C : Budget Journalier CPC ou CPM */}
                  {(form.billing_model === 'cpc' || form.billing_model === 'cpm') && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[1000, 2500, 5000, 10000].map((dailyAmt) => {
                          const effAmt = Math.max(dailyAmt, pricingBreakdown.effectiveMinDaily);
                          const active = budgetConfigured && form.daily_budget === effAmt;
                          return (
                            <button
                              key={dailyAmt}
                              type="button"
                              onClick={() => {
                                setForm((f) => ({ ...f, daily_budget: effAmt, plan_id: '' }));
                                setBudgetConfigured(true);
                              }}
                              className={`p-3 rounded-lg border text-left transition cursor-pointer ${
                                active
                                  ? isDark
                                    ? 'border-blue-400 bg-blue-500/15'
                                    : 'border-[#0051c3] bg-[#eff6ff]'
                                  : isDark
                                  ? 'border-slate-800 bg-[#0f172a] hover:border-slate-700'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <div className={`text-xs font-bold tabular-nums ${active ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                                {fmt(effAmt)}
                              </div>
                              <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                par jour
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] font-semibold block mb-1">
                            Budget journalier personnalisé (Min {pricingBreakdown.effectiveMinDaily.toLocaleString('fr-FR')} FCFA)
                          </label>
                          <input
                            type="number"
                            min={pricingBreakdown.effectiveMinDaily}
                            max={adConfig.max_daily_budget_fcfa}
                            step={100}
                            value={budgetConfigured ? Math.max(form.daily_budget, pricingBreakdown.effectiveMinDaily) : ''}
                            placeholder={`Ex : ${pricingBreakdown.effectiveMinDaily}`}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setForm((f) => ({
                                ...f,
                                daily_budget: val > 0 ? val : pricingBreakdown.effectiveMinDaily,
                                plan_id: '',
                              }));
                              setBudgetConfigured(val > 0);
                            }}
                            className={`${sellerInputClass(isDark)} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold block mb-1">Durée (jours)</label>
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={form.duration_days}
                            onChange={(e) => {
                              setForm((f) => ({
                                ...f,
                                duration_days: Math.max(1, Math.min(90, Number(e.target.value) || 1)),
                              }));
                              setBudgetConfigured(true);
                            }}
                            className={`${sellerInputClass(isDark)} tabular-nums`}
                          />
                        </div>
                      </div>

                      {budgetConfigured && (
                        <div
                          className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                            isDark ? 'bg-[#0f172a] border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {form.billing_model === 'cpc' ? (
                            <span>
                              Portée estimée : jusqu’à{' '}
                              <strong>{Math.floor(estimatedCostFcfa / Math.max(1, adConfig.default_cpc_fcfa)).toLocaleString('fr-FR')} clics</strong>{' '}
                              ({adConfig.default_cpc_fcfa} FCFA/clic). Le solde non consommé est restitué en fin de campagne.
                            </span>
                          ) : (
                            <span>
                              Portée estimée : jusqu’à{' '}
                              <strong>{Math.floor((estimatedCostFcfa / Math.max(1, adConfig.default_cpm_fcfa)) * 1000).toLocaleString('fr-FR')} impressions</strong>{' '}
                              ({adConfig.default_cpm_fcfa} FCFA / 1 000 vues).
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* ========================================================== */}
                {/* SECTION 2 : FORMAT PUBLICITAIRE & MODÈLE VISUEL            */}
                {/* ========================================================== */}
                <section id="sm-ad-sec-2" className="p-5 sm:p-6 space-y-4 scroll-mt-4">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-[#0051c3] dark:bg-blue-600 text-white text-xs font-bold inline-flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <div>
                      <h3 className="text-sm font-bold tracking-tight">Format publicitaire &amp; emplacement</h3>
                      <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Choisissez où vos cartes apparaissent sur StudyMarket. Le tarif s’adapte automatiquement si vous ajoutez plusieurs articles.
                      </p>
                    </div>
                  </div>

                  {/* Liste verticale propre (style tableau logiciel sans cadres orange) */}
                  <div
                    className={`rounded-lg border overflow-hidden divide-y ${
                      isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-200'
                    }`}
                  >
                    {AD_FORMAT_CARDS.map((card) => {
                      const Icon = card.Icon;
                      const active = form.ad_format === card.id;
                      const rateSpec = AD_EXTRA_PRODUCT_DAILY_RATES[card.id];
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => handleSelectAdFormat(card.id)}
                          className={`w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                            active
                              ? isDark
                                ? 'bg-blue-500/12'
                                : 'bg-[#eff6ff]'
                              : isDark
                              ? 'bg-[#111827] hover:bg-slate-800/60'
                              : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 mt-1 transition ${
                                active
                                  ? 'border-[#0051c3] dark:border-blue-400'
                                  : isDark
                                  ? 'border-slate-600'
                                  : 'border-slate-300'
                              }`}
                            >
                              {active && <span className="w-2 h-2 rounded-full bg-[#0051c3] dark:bg-blue-400" />}
                            </span>
                            <div
                              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                                active
                                  ? isDark
                                    ? 'bg-blue-500/20 border-blue-400/40 text-blue-300'
                                    : 'bg-white border-[#0051c3]/30 text-[#0051c3]'
                                  : isDark
                                  ? 'bg-slate-900 border-slate-700 text-slate-400'
                                  : 'bg-slate-50 border-slate-200 text-slate-600'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className={`text-xs font-semibold ${active ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                                {card.title}
                              </div>
                              <div className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                {card.placements}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-medium tabular-nums shrink-0 ${
                              active
                                ? 'text-[#0051c3] dark:text-blue-300 font-semibold'
                                : isDark
                                ? 'text-slate-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {rateSpec.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Objectif d'optimisation (ligne unique sobre) */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                    <div className="min-w-0">
                      <label htmlFor="sm-ad-objective" className="text-xs font-semibold block">
                        Objectif d’optimisation
                      </label>
                      <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Priorise les acheteurs les plus susceptibles de réaliser cette action.
                      </span>
                    </div>
                    <select
                      id="sm-ad-objective"
                      value={form.objective}
                      onChange={(e) => setForm((f) => ({ ...f, objective: e.target.value as any }))}
                      className={`${sellerInputClass(isDark)} sm:w-56 shrink-0`}
                    >
                      {OBJECTIVE_OPTIONS.map((obj) => (
                        <option key={obj.id} value={obj.id}>
                          {obj.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Choix Collectif vs Individuel pour l'application de la carte */}
                  {form.target_scope !== 'shop' && form.ad_format !== 'featured_shop' && (
                    <div
                      className={`p-3 rounded-lg border space-y-2 ${
                        isDark ? 'border-slate-800 bg-[#0f172a]/70' : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold">Application de la carte aux produits</div>
                        {form.creative_mode === 'per_product' && (
                          <button
                            type="button"
                            onClick={() => scrollToStudioSection('sm-ad-sec-4')}
                            className="text-[11px] font-semibold text-[#0051c3] dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Configurer par produit (étape 4) →
                          </button>
                        )}
                      </div>
                      <div
                        className={`p-1 rounded-lg border grid grid-cols-1 sm:grid-cols-2 gap-1 ${
                          isDark ? 'bg-[#111827] border-slate-800' : 'bg-slate-100/90 border-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, creative_mode: 'global' }))}
                          className={`p-2 rounded-md text-left transition cursor-pointer ${
                            form.creative_mode === 'global'
                              ? isDark
                                ? 'bg-[#1e293b] text-white shadow-2xs'
                                : 'bg-white text-slate-900 shadow-2xs'
                              : isDark
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <div className={`text-xs font-semibold ${form.creative_mode === 'global' ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                            Appliquer à tous les produits (collectif)
                          </div>
                          <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            La même carte choisie et ses informations pour toute la campagne.
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, creative_mode: 'per_product' }))}
                          className={`p-2 rounded-md text-left transition cursor-pointer ${
                            form.creative_mode === 'per_product'
                              ? isDark
                                ? 'bg-[#1e293b] text-white shadow-2xs'
                                : 'bg-white text-slate-900 shadow-2xs'
                              : isDark
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <div className={`text-xs font-semibold ${form.creative_mode === 'per_product' ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                            Spécifier pour chaque produit (individuel)
                          </div>
                          <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Carte, image et informations gérées individuellement par article.
                          </div>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Galerie de modèles visuels (repliée par défaut) */}
                  <div>{renderTemplateGalleryPicker(false)}</div>
                </section>

                {/* ========================================================== */}
                {/* SECTION 3 : PRODUITS À DIFFUSER (1 PRODUIT = 1 CARTE)      */}
                {/* ========================================================== */}
                <section id="sm-ad-sec-3" className="p-5 sm:p-6 space-y-4 scroll-mt-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-md bg-[#0051c3] dark:bg-blue-600 text-white text-xs font-bold inline-flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <div>
                        <h3 className="text-sm font-bold tracking-tight">Produits à diffuser</h3>
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Chaque article génère sa propre carte indépendante, diffusée progressivement selon les centres d’intérêt des acheteurs.
                        </p>
                      </div>
                    </div>

                    {form.target_scope !== 'shop' && (
                      <div className="text-right tabular-nums shrink-0">
                        <div className="text-xs font-bold text-[#0051c3] dark:text-blue-300">
                          {targetedProductsActive.length.toLocaleString('fr-FR')} carte{targetedProductsActive.length > 1 ? 's' : ''} produit
                        </div>
                        <div className={`text-[10.5px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {budgetConfigured && pricingBreakdown.productSurchargeFcfa > 0
                            ? `Volume : +${fmt(pricingBreakdown.productSurchargeFcfa)}`
                            : '1er produit inclus'}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Sélecteur de portée (liste radio propre en 2x2) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'selected_products' as TargetScope,
                          title: 'Certains produits',
                          desc: 'Sélection manuelle article par article.',
                        },
                        {
                          id: 'all_shop_products' as TargetScope,
                          title: `Tout le catalogue (${publishedProducts.length})`,
                          desc:
                            publishedProducts.length > 0
                              ? `1 carte dédiée pour vos ${publishedProducts.length} articles.`
                              : 'Aucun produit publié pour le moment.',
                        },
                        {
                          id: 'category' as TargetScope,
                          title: 'Une catégorie précise',
                          desc: '1 carte par produit dans le rayon choisi.',
                        },
                        {
                          id: 'shop' as TargetScope,
                          title: 'La boutique uniquement',
                          desc: 'Met en avant votre vitrine globale.',
                        },
                      ]
                    ).map((sc) => {
                      const active = form.target_scope === sc.id;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, target_scope: sc.id }))}
                          className={`p-3 rounded-lg border text-left flex items-start gap-2.5 transition cursor-pointer ${
                            active
                              ? isDark
                                ? 'border-blue-400 bg-blue-500/12'
                                : 'border-[#0051c3] bg-[#eff6ff]'
                              : isDark
                              ? 'border-slate-800 bg-[#0f172a] hover:border-slate-700'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                              active
                                ? 'border-[#0051c3] dark:border-blue-400'
                                : isDark
                                ? 'border-slate-600'
                                : 'border-slate-300'
                            }`}
                          >
                            {active && <span className="w-2 h-2 rounded-full bg-[#0051c3] dark:bg-blue-400" />}
                          </span>
                          <div className="min-w-0">
                            <div className={`text-xs font-semibold ${active ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                              {sc.title}
                            </div>
                            <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {sc.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {form.target_scope === 'selected_products' && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold">
                          Articles sélectionnés ({form.target_ids.length} / {publishedProducts.length.toLocaleString('fr-FR')})
                        </label>
                        {form.target_ids.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, target_ids: [] }))}
                            className="text-[11px] font-semibold text-[#0051c3] dark:text-blue-400 hover:underline cursor-pointer"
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
                          onChange={(e) => {
                            setProductSearch(e.target.value);
                            setPickerVisibleCount(50);
                          }}
                          placeholder="Rechercher par nom, référence SKU ou catégorie..."
                          className={`${sellerInputClass(isDark)} pl-9`}
                        />
                      </div>
                      <div
                        className={`max-h-64 overflow-y-auto rounded-lg border divide-y ${
                          isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-200'
                        }`}
                      >
                        {filteredProductsForPicker.length === 0 ? (
                          <div className="text-xs opacity-65 py-6 text-center">
                            Aucun produit publié trouvé pour cette recherche.
                          </div>
                        ) : (
                          <>
                            {filteredProductsForPicker.slice(0, pickerVisibleCount).map((p) => {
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
                                      const nextOrig =
                                        !checked && f.flash_original_price === 0 ? Number(p.price_num || 0) : f.flash_original_price;
                                      return {
                                        ...f,
                                        target_ids: nextIds,
                                        excluded_ids: f.excluded_ids.filter((id) => id !== p.id),
                                        flash_original_price: nextOrig,
                                      };
                                    })
                                  }
                                  className={`w-full px-3 py-2.5 flex items-center gap-3 text-left transition cursor-pointer ${
                                    checked
                                      ? isDark
                                        ? 'bg-blue-500/12'
                                        : 'bg-[#eff6ff]'
                                      : isDark
                                      ? 'bg-[#111827] hover:bg-slate-800/60'
                                      : 'bg-white hover:bg-slate-50'
                                  }`}
                                >
                                  <div
                                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                                      checked
                                        ? 'bg-[#0051c3] border-[#0051c3] dark:bg-blue-600 dark:border-blue-500 text-white'
                                        : isDark
                                        ? 'border-slate-600'
                                        : 'border-slate-300'
                                    }`}
                                  >
                                    {checked && <CheckCircle2 className="w-3 h-3" />}
                                  </div>
                                  {img ? (
                                    <img src={img} alt={p.title} className="w-9 h-9 rounded-md object-cover shrink-0 bg-slate-100 dark:bg-slate-800" />
                                  ) : (
                                    <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0" />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold truncate">{p.title}</div>
                                    <div className={`text-[10.5px] truncate tabular-nums ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                      {p.category} · Stock : {p.stock_qty}
                                    </div>
                                  </div>
                                  <div className="text-xs font-bold tabular-nums shrink-0">{p.price}</div>
                                </button>
                              );
                            })}
                            {filteredProductsForPicker.length > pickerVisibleCount && (
                              <button
                                type="button"
                                onClick={() => setPickerVisibleCount((c) => c + 50)}
                                className={`w-full py-2 text-[11px] font-semibold cursor-pointer transition ${
                                  isDark
                                    ? 'bg-[#0f172a] text-slate-300 hover:bg-slate-800'
                                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                Afficher 50 produits de plus ({filteredProductsForPicker.length - pickerVisibleCount} restants)
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {form.target_scope === 'category' && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold block">Catégorie cible</label>
                      <select
                        value={form.target_category}
                        onChange={(e) => setForm((f) => ({ ...f, target_category: e.target.value, excluded_ids: [] }))}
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

                  {form.target_scope === 'all_shop_products' &&
                    (publishedProducts.length > 0 ? (
                      <div
                        className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                          isDark
                            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        }`}
                      >
                        <strong>{targetedProductsActive.length.toLocaleString('fr-FR')}</strong> produit
                        {targetedProductsActive.length > 1 ? 's' : ''} inclus dans cette campagne
                        {form.excluded_ids.length > 0
                          ? ` (${form.excluded_ids.length} retiré${form.excluded_ids.length > 1 ? 's' : ''})`
                          : ''}.
                      </div>
                    ) : (
                      <div
                        className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                          isDark
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Publiez au moins un produit avant de lancer une campagne sur tout votre catalogue, ou sélectionnez <strong>« La boutique uniquement »</strong>.
                        </span>
                      </div>
                    ))}

                  {/* Exclusion individuelle fluide (compatible 10 000+ produits) */}
                  {(form.target_scope === 'all_shop_products' || form.target_scope === 'category') &&
                    scopeBaseProducts.length > 0 && (
                      <div
                        className={`p-3.5 rounded-lg border space-y-2.5 ${
                          isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold">Retirer des produits précis</div>
                            <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              Recherchez parmi vos {scopeBaseProducts.length.toLocaleString('fr-FR')} produits ciblés pour en exclure certains.
                            </div>
                          </div>
                          {form.excluded_ids.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, excluded_ids: [] }))}
                              className="text-[11px] font-semibold text-[#0051c3] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                            >
                              Tout réintégrer ({form.excluded_ids.length})
                            </button>
                          )}
                        </div>

                        <div className="relative">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                          <input
                            type="text"
                            value={excludeSearch}
                            onChange={(e) => {
                              setExcludeSearch(e.target.value);
                              setExcludeVisibleCount(40);
                            }}
                            placeholder="Rechercher un produit à retirer (nom, SKU, catégorie)..."
                            className={`${sellerInputClass(isDark)} pl-9`}
                          />
                        </div>

                        <div
                          className={`max-h-52 overflow-y-auto rounded-lg border divide-y ${
                            isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-200'
                          }`}
                        >
                          {filteredProductsForExclusion.length === 0 ? (
                            <div className="text-xs opacity-60 py-4 text-center">
                              Aucun produit trouvé pour « {excludeSearch} ».
                            </div>
                          ) : (
                            <>
                              {filteredProductsForExclusion.slice(0, excludeVisibleCount).map((p) => {
                                const isExcluded = form.excluded_ids.includes(p.id);
                                const img = p.images?.[0] || p.imageUrl || '';
                                return (
                                  <div
                                    key={p.id}
                                    className={`px-3 py-2 flex items-center gap-2.5 ${
                                      isExcluded
                                        ? isDark
                                          ? 'bg-rose-500/10 opacity-75'
                                          : 'bg-rose-50/70 opacity-80'
                                        : isDark
                                        ? 'bg-[#111827]'
                                        : 'bg-white'
                                    }`}
                                  >
                                    {img ? (
                                      <img src={img} alt={p.title} className="w-8 h-8 rounded object-cover shrink-0 bg-slate-800" />
                                    ) : (
                                      <div className="w-8 h-8 rounded bg-slate-200 dark:bg-slate-800 shrink-0" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className={`text-xs font-semibold truncate ${isExcluded ? 'line-through' : ''}`}>
                                        {p.title}
                                      </div>
                                      <div className={`text-[10.5px] truncate tabular-nums ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                        {p.price} · {p.category}
                                        {isExcluded ? ' · Exclu' : ''}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setForm((f) => ({
                                          ...f,
                                          excluded_ids: isExcluded
                                            ? f.excluded_ids.filter((id) => id !== p.id)
                                            : [...f.excluded_ids, p.id],
                                        }))
                                      }
                                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition shrink-0 ${
                                        isExcluded
                                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                          : isDark
                                          ? 'bg-slate-800 hover:bg-rose-500/20 text-rose-400 border border-slate-700'
                                          : 'bg-white hover:bg-rose-50 text-rose-600 border border-slate-200'
                                      }`}
                                    >
                                      {isExcluded ? 'Réintégrer' : 'Retirer'}
                                    </button>
                                  </div>
                                );
                              })}
                              {filteredProductsForExclusion.length > excludeVisibleCount && (
                                <button
                                  type="button"
                                  onClick={() => setExcludeVisibleCount((c) => c + 40)}
                                  className={`w-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                                    isDark
                                      ? 'bg-[#0f172a] text-slate-300 hover:bg-slate-800'
                                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  Afficher 40 produits de plus ({filteredProductsForExclusion.length - excludeVisibleCount} restants)
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}

                  {form.target_scope === 'shop' && (
                    <div
                      className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                        isDark ? 'bg-[#0f172a] border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      Votre vitrine <strong>{data.shopProfile?.shop_name}</strong> sera mise en avant sans supplément par article.
                    </div>
                  )}
                </section>

                {/* ========================================================== */}
                {/* SECTION 4 : CONTENU, PRIX FLASH & CIBLAGE AVANCÉ           */}
                {/* ========================================================== */}
                <section id="sm-ad-sec-4" className="p-5 sm:p-6 space-y-4 scroll-mt-4">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-[#0051c3] dark:bg-blue-600 text-white text-xs font-bold inline-flex items-center justify-center shrink-0 mt-0.5">
                      4
                    </span>
                    <div>
                      <h3 className="text-sm font-bold tracking-tight">Contenu, cartes &amp; gestion collective ou individuelle</h3>
                      <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Choisissez d’appliquer la même carte et les mêmes informations à tous vos produits, ou de gérer chaque produit individuellement.
                      </p>
                    </div>
                  </div>

                  {/* Mode Global vs Individuel par produit (toujours accessible hors mode boutique) */}
                  {form.target_scope !== 'shop' && form.ad_format !== 'featured_shop' && (
                    <div
                      className={`p-1 rounded-lg border grid grid-cols-1 sm:grid-cols-2 gap-1 ${
                        isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-100/90 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, creative_mode: 'global' }))}
                        className={`p-2.5 rounded-md text-left transition cursor-pointer ${
                          form.creative_mode === 'global'
                            ? isDark
                              ? 'bg-[#1e293b] text-white shadow-2xs'
                              : 'bg-white text-slate-900 shadow-2xs'
                            : isDark
                            ? 'text-slate-400 hover:text-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <div className={`text-xs font-semibold ${form.creative_mode === 'global' ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                          Mode collectif (tous les produits)
                        </div>
                        <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          La carte choisie et ces informations s’appliquent à tous les produits de la campagne.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, creative_mode: 'per_product' }))}
                        className={`p-2.5 rounded-md text-left transition cursor-pointer ${
                          form.creative_mode === 'per_product'
                            ? isDark
                              ? 'bg-[#1e293b] text-white shadow-2xs'
                              : 'bg-white text-slate-900 shadow-2xs'
                            : isDark
                            ? 'text-slate-400 hover:text-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <div className={`text-xs font-semibold ${form.creative_mode === 'per_product' ? 'text-[#0051c3] dark:text-blue-300' : ''}`}>
                          Mode individuel (par produit : {Object.keys(form.per_product_overrides).length})
                        </div>
                        <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Choisissez une carte, une image et des informations propres pour chaque produit.
                        </div>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold block mb-1">Nom interne de la campagne</label>
                      <input
                        type="text"
                        value={form.name}
                        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder={`Ex : Campagne ${data.shopProfile?.shop_name || 'Rentrée'}`}
                        className={sellerInputClass(isDark)}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold block mb-1">
                        {form.creative_mode === 'per_product' && form.target_scope !== 'shop'
                          ? 'Titre par défaut (pour les produits non personnalisés)'
                          : 'Titre affiché sur la carte'}
                      </label>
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
                      <label className="text-[11px] font-semibold block mb-1">
                        {form.creative_mode === 'per_product' && form.target_scope !== 'shop'
                          ? 'Sous-titre / Accroche par défaut'
                          : 'Sous-titre / Accroche commerciale'}
                      </label>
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
                      <label className="text-[11px] font-semibold block mb-1">
                        {form.creative_mode === 'per_product' && form.target_scope !== 'shop'
                          ? 'Étiquette haute par défaut (badge)'
                          : 'Étiquette haute (badge)'}
                      </label>
                      <input
                        type="text"
                        maxLength={28}
                        value={form.creative_badge}
                        onChange={(e) => setForm((f) => ({ ...f, creative_badge: e.target.value }))}
                        placeholder={
                          form.ad_format === 'flash_deal' || form.ad_format === 'global_campaign'
                            ? `FLASH -${form.flash_discount_pct || 10}%`
                            : 'SPONSORISÉ'
                        }
                        className={sellerInputClass(isDark)}
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold block mb-1">
                        {form.creative_mode === 'per_product' && form.target_scope !== 'shop'
                          ? 'Bouton d’action par défaut (CTA)'
                          : 'Texte du bouton d’action (CTA)'}
                      </label>
                      <input
                        type="text"
                        maxLength={28}
                        value={form.creative_cta}
                        onChange={(e) => setForm((f) => ({ ...f, creative_cta: e.target.value }))}
                        placeholder={form.target_scope === 'shop' ? 'Visiter la boutique' : 'Découvrir l’offre'}
                        className={sellerInputClass(isDark)}
                      />
                    </div>
                  </div>

                  {/* Bloc Prix Flash & Compte à rebours (retour automatique au prix initial) */}
                  {(form.ad_format === 'flash_deal' || form.ad_format === 'global_campaign') && (
                    <div
                      className={`p-4 rounded-lg border space-y-3 ${
                        isDark ? 'bg-[#0f172a] border-slate-700/90' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold">
                          {form.creative_mode === 'per_product' && form.target_scope !== 'shop'
                            ? 'Prix Flash par défaut & durée du compte à rebours'
                            : 'Prix réduit Flash & durée du compte à rebours'}
                        </div>
                        <div className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Saisissez le prix réduit (ex. 10 000 → 9 500 FCFA) : la remise s’affiche pendant le chrono puis revient au prix normal automatiquement.
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="text-[10.5px] font-semibold block mb-1">Prix initial (FCFA)</label>
                          <input
                            type="number"
                            min={0}
                            value={form.flash_original_price || ''}
                            placeholder={String(primarySelectedProduct?.price_num || 10000)}
                            onChange={(e) => {
                              const orig = Math.max(0, Math.round(Number(e.target.value) || 0));
                              setForm((f) => {
                                const nextPct =
                                  orig > 0 && f.flash_promo_price > 0 && f.flash_promo_price < orig
                                    ? Math.max(1, Math.min(95, Math.round(((orig - f.flash_promo_price) / orig) * 100)))
                                    : f.flash_discount_pct;
                                return { ...f, flash_original_price: orig, flash_discount_pct: nextPct };
                              });
                            }}
                            className={`${sellerInputClass(isDark)} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className="text-[10.5px] font-semibold block mb-1">Nouveau prix Flash (FCFA)</label>
                          <input
                            type="number"
                            min={0}
                            value={form.flash_promo_price || ''}
                            placeholder={
                              form.flash_original_price > 0
                                ? String(Math.round(form.flash_original_price * 0.9))
                                : '9000'
                            }
                            onChange={(e) => {
                              const promo = Math.max(0, Math.round(Number(e.target.value) || 0));
                              setForm((f) => {
                                const orig = f.flash_original_price || Number(primarySelectedProduct?.price_num || 0);
                                const nextPct =
                                  orig > 0 && promo > 0 && promo < orig
                                    ? Math.max(1, Math.min(95, Math.round(((orig - promo) / orig) * 100)))
                                    : f.flash_discount_pct;
                                return {
                                  ...f,
                                  flash_original_price: orig,
                                  flash_promo_price: promo,
                                  flash_discount_pct: nextPct,
                                };
                              });
                            }}
                            className={`${sellerInputClass(isDark)} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className="text-[10.5px] font-semibold block mb-1">Réduction (%)</label>
                          <input
                            type="number"
                            min={1}
                            max={95}
                            value={form.flash_discount_pct || ''}
                            onChange={(e) => {
                              const pct = Math.max(1, Math.min(95, Math.round(Number(e.target.value) || 0)));
                              setForm((f) => {
                                const orig = f.flash_original_price || Number(primarySelectedProduct?.price_num || 0);
                                const computedPromo = orig > 0 ? Math.max(50, Math.round(orig * (1 - pct / 100))) : f.flash_promo_price;
                                return {
                                  ...f,
                                  flash_original_price: orig,
                                  flash_discount_pct: pct,
                                  flash_promo_price: orig > 0 ? computedPromo : f.flash_promo_price,
                                };
                              });
                            }}
                            className={`${sellerInputClass(isDark)} tabular-nums`}
                          />
                        </div>
                      </div>

                      {form.flash_original_price > 0 &&
                        form.flash_promo_price > 0 &&
                        (form.flash_promo_price >= form.flash_original_price ? (
                          <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Le prix réduit Flash doit être strictement inférieur au prix initial.</span>
                          </div>
                        ) : (
                          <div
                            className={`px-3 py-2 rounded-md border text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 ${
                              isDark ? 'bg-[#111827] border-slate-700' : 'bg-white border-slate-200'
                            }`}
                          >
                            <span className="tabular-nums">
                              <span className="line-through opacity-55 mr-1.5">
                                {form.flash_original_price.toLocaleString('fr-FR')} FCFA
                              </span>
                              <span className="text-rose-600 dark:text-rose-400 font-bold">
                                {form.flash_promo_price.toLocaleString('fr-FR')} FCFA
                              </span>
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                                -{Math.max(1, Math.round(((form.flash_original_price - form.flash_promo_price) / form.flash_original_price) * 100))}%
                              </span>
                            </span>
                            <span className={`text-[10.5px] font-normal ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              Retour automatique au prix initial à la fin du chrono
                            </span>
                          </div>
                        ))}

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-[10.5px] font-semibold">Durée rapide ou date de fin exacte</label>
                          <div className="flex flex-wrap gap-1">
                            {[
                              { label: '15 min', min: 15 },
                              { label: '30 min', min: 30 },
                              { label: '1h', min: 60 },
                              { label: '6h', min: 360 },
                              { label: '24h', min: 1440 },
                              { label: '48h', min: 2880 },
                            ].map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => setFlashDurationFromNow(preset.min)}
                                className={`px-2 py-1 rounded-md border text-[10.5px] font-semibold cursor-pointer transition ${
                                  isDark
                                    ? 'border-slate-700 bg-[#111827] text-slate-200 hover:bg-slate-800'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          type="datetime-local"
                          value={form.flash_end_at}
                          onChange={(e) => setForm((f) => ({ ...f, flash_end_at: e.target.value }))}
                          className={sellerInputClass(isDark)}
                        />
                      </div>
                    </div>
                  )}

                  {/* Visuel personnalisé collectif optionnel */}
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label
                      className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                        isDark
                          ? 'bg-[#0f172a] border-slate-700 text-slate-200 hover:bg-slate-800'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {uploadingCreative ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400" />
                      )}
                      <span>
                        {uploadingCreative
                          ? 'Téléversement...'
                          : form.creative_mode === 'per_product' && form.target_scope !== 'shop'
                          ? 'Visuel par défaut (collectif / repli)'
                          : 'Importer un visuel personnalisé pour les cartes'}
                      </span>
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleUploadCreativeImage} />
                    </label>
                    {form.creative_image_url && (
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, creative_image_url: '' }))}
                        className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        Revenir à la photo de chaque produit
                      </button>
                    )}
                  </div>

                  {/* Gestion individuelle complète par produit (carte + image + infos) */}
                  {form.creative_mode === 'per_product' && form.target_scope !== 'shop' && form.ad_format !== 'featured_shop' && (
                    <div
                      className={`p-3.5 rounded-lg border space-y-3 ${
                        isDark ? 'bg-[#0f172a] border-blue-500/35' : 'bg-slate-50 border-[#0051c3]/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold">
                            Cartes &amp; informations individuelles ({targetedProductsActive.length.toLocaleString('fr-FR')} produit
                            {targetedProductsActive.length > 1 ? 's' : ''})
                          </div>
                          <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Assignez un modèle de carte, un visuel et des textes propres à chaque produit sélectionné.
                          </div>
                        </div>
                        {targetedProductsActive.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => applyTemplateToAllProducts()}
                              className={`px-2.5 py-1 rounded-md border text-[10.5px] font-semibold cursor-pointer transition ${
                                isDark
                                  ? 'border-slate-700 bg-[#111827] text-slate-200 hover:bg-slate-800'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              Appliquer le modèle par défaut à tous
                            </button>
                            {Object.keys(form.per_product_overrides).length > 0 && (
                              <button
                                type="button"
                                onClick={() => setForm((f) => ({ ...f, per_product_overrides: {} }))}
                                className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer px-1"
                              >
                                Tout réinitialiser
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {targetedProductsActive.length === 0 ? (
                        <div
                          className={`p-4 rounded-lg border border-dashed text-center space-y-2 ${
                            isDark ? 'border-slate-700 bg-[#111827]/70' : 'border-slate-300 bg-white'
                          }`}
                        >
                          <div className="text-xs font-semibold">Aucun produit encore sélectionné</div>
                          <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Sélectionnez d’abord vos produits à l’étape 3 pour personnaliser la carte et les informations de chacun.
                          </p>
                          <button
                            type="button"
                            onClick={() => scrollToStudioSection('sm-ad-sec-3')}
                            className="px-3 py-1.5 rounded-md bg-[#0051c3] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Choisir mes produits (étape 3)
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                            <input
                              type="text"
                              value={overrideSearch}
                              onChange={(e) => {
                                setOverrideSearch(e.target.value);
                                setOverrideVisibleCount(30);
                              }}
                              placeholder="Rechercher un produit à personnaliser..."
                              className={`${sellerInputClass(isDark)} pl-9`}
                            />
                          </div>

                          <div
                            className={`max-h-[34rem] overflow-y-auto rounded-lg border divide-y ${
                              isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-200'
                            }`}
                          >
                            {filteredProductsForOverrides.slice(0, overrideVisibleCount).map((p) => {
                              const ov = form.per_product_overrides[p.id] || {};
                              const isOpen = expandedOverrideProdId === p.id;
                              const hasCustom =
                                Boolean(ov.theme?.trim()) ||
                                Boolean(ov.flash_theme?.trim()) ||
                                Boolean(ov.image_url?.trim()) ||
                                Boolean(ov.headline?.trim()) ||
                                Boolean(ov.badge?.trim()) ||
                                Boolean(ov.subtitle?.trim()) ||
                                Boolean(ov.cta?.trim()) ||
                                Number(ov.flash_promo_price || 0) > 0;
                              const prodCatalogImg = p.images?.[0] || p.imageUrl || '';
                              const effectiveThumb = ov.image_url || prodCatalogImg;
                              const basePrice = Number(p.price_num || 0);
                              const isFlashFmt = form.ad_format === 'flash_deal' || form.ad_format === 'global_campaign';
                              const isGlobalFmt = form.ad_format === 'global_campaign';
                              const activeProdSlot = isGlobalFmt ? perProdTemplateSlot : 'carousel';
                              const prodScopedTemplates = getTemplatesForAdFormat(form.ad_format, activeProdSlot);
                              const currentProdTheme =
                                isGlobalFmt && perProdTemplateSlot === 'flash'
                                  ? ov.flash_theme || form.creative_flash_theme
                                  : ov.theme || form.creative_theme;
                              const prodThemeSpec = getAdTemplateSpec(ov.theme || form.creative_theme);
                              const prodFlashThemeSpec = isGlobalFmt
                                ? getAdTemplateSpec(ov.flash_theme || form.creative_flash_theme)
                                : null;

                              return (
                                <div
                                  key={p.id}
                                  className={
                                    hasCustom
                                      ? isDark
                                        ? 'bg-blue-500/8'
                                        : 'bg-[#eff6ff]/70'
                                      : isDark
                                      ? 'bg-[#111827]'
                                      : 'bg-white'
                                  }
                                >
                                  <div className="px-3 py-2.5 flex items-center gap-2.5">
                                    {effectiveThumb ? (
                                      <img
                                        src={effectiveThumb}
                                        alt={p.title}
                                        className="w-9 h-9 rounded object-cover shrink-0 bg-slate-800"
                                      />
                                    ) : (
                                      <div className="w-9 h-9 rounded bg-slate-200 dark:bg-slate-800 shrink-0" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="text-xs font-semibold truncate">{ov.headline?.trim() || p.title}</div>
                                      <div className={`text-[10.5px] truncate tabular-nums ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                        {p.price} · Carte :{' '}
                                        <span className="font-semibold text-[#0051c3] dark:text-blue-300">
                                          {prodThemeSpec.shortLabel}
                                          {prodFlashThemeSpec ? ` / ${prodFlashThemeSpec.shortLabel}` : ''}
                                        </span>
                                        {ov.image_url ? ' · Visuel perso' : ''}
                                        {ov.flash_promo_price && ov.flash_promo_price > 0
                                          ? ` → Flash ${ov.flash_promo_price.toLocaleString('fr-FR')} FCFA (-${ov.flash_discount_pct || 0}%)`
                                          : ''}
                                        {ov.badge ? ` · ${ov.badge}` : ''}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextOpen = !isOpen;
                                        setExpandedOverrideProdId(nextOpen ? p.id : '');
                                        if (nextOpen) {
                                          const previewIndex = targetedProductsForPreview.findIndex((tp) => tp.id === p.id);
                                          if (previewIndex >= 0) {
                                            setSponsoredPreviewIdx(previewIndex);
                                          }
                                          if (isFlashFmt && !ov.flash_original_price && basePrice > 0) {
                                            updatePerProductOverride(p.id, { flash_original_price: basePrice });
                                          }
                                        }
                                      }}
                                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer shrink-0 border transition ${
                                        isOpen
                                          ? 'border-[#0051c3] bg-[#0051c3] text-white dark:bg-blue-600 dark:border-blue-500'
                                          : isDark
                                          ? 'border-slate-700 bg-[#0f172a] text-slate-200 hover:bg-slate-800'
                                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      {isOpen ? 'Fermer' : hasCustom ? 'Modifier la carte' : 'Choisir sa carte'}
                                    </button>
                                  </div>

                                  {isOpen && (
                                    <div
                                      className={`px-3 pb-3.5 pt-3 border-t space-y-3 ${
                                        isDark ? 'border-slate-800 bg-[#0f172a]/70' : 'border-slate-200 bg-slate-50/90'
                                      }`}
                                    >
                                      {/* Barre d'actions rapides individuelles */}
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-[11px] font-bold">
                                          Carte dédiée — {p.title}
                                        </span>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => applyCollectivePresetToProduct(p.id)}
                                            className={`px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                                              isDark
                                                ? 'border-slate-700 bg-[#111827] text-slate-300 hover:bg-slate-800'
                                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                            }`}
                                          >
                                            Copier le modèle collectif
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              applyTemplateToAllProducts(
                                                ov.theme || form.creative_theme,
                                                ov.flash_theme || form.creative_flash_theme
                                              )
                                            }
                                            className={`px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                                              isDark
                                                ? 'border-slate-700 bg-[#111827] text-slate-300 hover:bg-slate-800'
                                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                            }`}
                                          >
                                            Appliquer cette carte à tous
                                          </button>
                                          {hasCustom && (
                                            <button
                                              type="button"
                                              onClick={() => resetProductOverride(p.id)}
                                              className="px-2 py-1 rounded text-[10px] font-semibold text-rose-500 hover:underline cursor-pointer"
                                            >
                                              Réinitialiser
                                            </button>
                                          )}
                                        </div>
                                      </div>

                                      {/* 1. Choix du modèle de carte propre à ce produit */}
                                      <div className="space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <label className="text-[10.5px] font-semibold">
                                            Modèle de carte pour ce produit
                                          </label>
                                          {isGlobalFmt && (
                                            <div
                                              className={`inline-flex p-0.5 rounded-md border ${
                                                isDark ? 'bg-[#111827] border-slate-800' : 'bg-white border-slate-200'
                                              }`}
                                            >
                                              <button
                                                type="button"
                                                onClick={() => setPerProdTemplateSlot('carousel')}
                                                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                                  perProdTemplateSlot === 'carousel'
                                                    ? 'bg-[#0051c3] text-white'
                                                    : 'opacity-70 hover:opacity-100'
                                                }`}
                                              >
                                                Carrousel ({prodThemeSpec.shortLabel})
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setPerProdTemplateSlot('flash')}
                                                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                                  perProdTemplateSlot === 'flash'
                                                    ? 'bg-[#0051c3] text-white'
                                                    : 'opacity-70 hover:opacity-100'
                                                }`}
                                              >
                                                Chrono Flash ({prodFlashThemeSpec?.shortLabel || 'Flash'})
                                              </button>
                                            </div>
                                          )}
                                        </div>

                                        {form.ad_format === 'sponsored_product' ? (
                                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                            {prodScopedTemplates.map((tpl) => {
                                              const isSel = currentProdTheme === tpl.id;
                                              const pSt = getSponsoredProductThemeStyle(tpl.id);
                                              return (
                                                <button
                                                  key={tpl.id}
                                                  type="button"
                                                  onClick={() => updatePerProductOverride(p.id, { theme: tpl.id })}
                                                  className={`p-1.5 rounded-md border text-left transition cursor-pointer flex items-center justify-between gap-1.5 ${
                                                    isSel
                                                      ? isDark
                                                        ? 'border-blue-400 bg-blue-500/15'
                                                        : 'border-[#0051c3] bg-[#eff6ff]'
                                                      : isDark
                                                      ? 'border-slate-700 bg-[#111827] hover:border-slate-600'
                                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                                  }`}
                                                >
                                                  <span className="flex items-center gap-1.5 min-w-0">
                                                    <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${pSt.badgeCls}`} />
                                                    <span className="text-[10.5px] font-semibold truncate">{tpl.shortLabel}</span>
                                                  </span>
                                                  {isSel && (
                                                    <CheckCircle2 className="w-3 h-3 text-[#0051c3] dark:text-blue-400 shrink-0" />
                                                  )}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        ) : (
                                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                            {prodScopedTemplates.map((tpl) => {
                                              const isSel = currentProdTheme === tpl.id;
                                              const isFlashPreview = activeProdSlot === 'flash' || form.ad_format === 'flash_deal';
                                              return (
                                                <button
                                                  key={tpl.id}
                                                  type="button"
                                                  onClick={() =>
                                                    updatePerProductOverride(
                                                      p.id,
                                                      isGlobalFmt && perProdTemplateSlot === 'flash'
                                                        ? { flash_theme: tpl.id }
                                                        : { theme: tpl.id }
                                                    )
                                                  }
                                                  className={`text-left rounded-md p-1.5 border transition cursor-pointer flex flex-col gap-1 ${
                                                    isSel
                                                      ? isDark
                                                        ? 'border-blue-400 bg-blue-500/15'
                                                        : 'border-[#0051c3] bg-[#eff6ff]'
                                                      : isDark
                                                      ? 'border-slate-700 bg-[#111827] hover:border-slate-600'
                                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                                  }`}
                                                >
                                                  <AdBannerTemplateCard
                                                    templateId={tpl.id}
                                                    adFormat={isFlashPreview ? 'flash_deal' : 'carousel_banner'}
                                                    badge={ov.badge?.trim() || form.creative_badge.trim() || tpl.defaultBadge}
                                                    title={ov.headline?.trim() || p.title}
                                                    subtitle={ov.subtitle?.trim() || p.price}
                                                    cta={ov.cta?.trim() || form.creative_cta.trim() || tpl.defaultCta}
                                                    image={effectiveThumb || undefined}
                                                    images={effectiveThumb ? [effectiveThumb] : []}
                                                    productCount={1}
                                                    discountPct={isFlashPreview ? ov.flash_discount_pct || form.flash_discount_pct || 20 : 0}
                                                    originalPrice={isFlashPreview ? ov.flash_original_price || basePrice : 0}
                                                    promoPrice={isFlashPreview ? ov.flash_promo_price || 0 : 0}
                                                    size="thumbnail"
                                                    className="pointer-events-none"
                                                  />
                                                  <div className="flex items-center justify-between gap-1 px-0.5">
                                                    <span className="text-[10px] font-semibold truncate">{tpl.shortLabel}</span>
                                                    {isSel && (
                                                      <CheckCircle2 className="w-3 h-3 text-[#0051c3] dark:text-blue-400 shrink-0" />
                                                    )}
                                                  </div>
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>

                                      {/* 2. Visuel propre à ce produit */}
                                      <div className="flex flex-wrap items-center gap-2">
                                        <label
                                          className={`px-2.5 py-1.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                                            isDark
                                              ? 'bg-[#111827] border-slate-700 text-slate-200 hover:bg-slate-800'
                                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          {uploadingOverrideProdId === p.id ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <Upload className="w-3 h-3 text-[#0051c3] dark:text-blue-400" />
                                          )}
                                          <span>
                                            {uploadingOverrideProdId === p.id
                                              ? 'Téléversement...'
                                              : ov.image_url
                                              ? 'Changer le visuel de cette carte'
                                              : 'Visuel personnalisé pour ce produit'}
                                          </span>
                                          <input
                                            type="file"
                                            accept="image/png,image/jpeg,image/webp"
                                            className="hidden"
                                            onChange={(e) => handleUploadOverrideImage(p.id, e)}
                                          />
                                        </label>
                                        {ov.image_url && (
                                          <button
                                            type="button"
                                            onClick={() => updatePerProductOverride(p.id, { image_url: '' })}
                                            className="text-[10.5px] font-semibold text-rose-500 hover:underline cursor-pointer"
                                          >
                                            Revenir à la photo du produit
                                          </button>
                                        )}
                                      </div>

                                      {/* 3. Informations propres à cette carte */}
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        <div className="sm:col-span-2">
                                          <label className="text-[10.5px] font-semibold block mb-0.5">Titre personnalisé</label>
                                          <input
                                            type="text"
                                            maxLength={90}
                                            value={ov.headline || ''}
                                            onChange={(e) => updatePerProductOverride(p.id, { headline: e.target.value })}
                                            placeholder={p.title}
                                            className={sellerInputClass(isDark)}
                                          />
                                        </div>
                                        <div>
                                          <label className="text-[10.5px] font-semibold block mb-0.5">Badge propre</label>
                                          <input
                                            type="text"
                                            maxLength={28}
                                            value={ov.badge || ''}
                                            onChange={(e) => updatePerProductOverride(p.id, { badge: e.target.value })}
                                            placeholder="Ex : PROMO, NOUVEAUTÉ..."
                                            className={sellerInputClass(isDark)}
                                          />
                                        </div>
                                        <div>
                                          <label className="text-[10.5px] font-semibold block mb-0.5">Texte du bouton (CTA)</label>
                                          <input
                                            type="text"
                                            maxLength={28}
                                            value={ov.cta || ''}
                                            onChange={(e) => updatePerProductOverride(p.id, { cta: e.target.value })}
                                            placeholder={form.creative_cta || 'Découvrir l’offre'}
                                            className={sellerInputClass(isDark)}
                                          />
                                        </div>
                                        <div className="sm:col-span-2">
                                          <label className="text-[10.5px] font-semibold block mb-0.5">Accroche courte (sous-titre)</label>
                                          <input
                                            type="text"
                                            maxLength={120}
                                            value={ov.subtitle || ''}
                                            onChange={(e) => updatePerProductOverride(p.id, { subtitle: e.target.value })}
                                            placeholder="Ex : Stock limité aujourd’hui"
                                            className={sellerInputClass(isDark)}
                                          />
                                        </div>
                                        {isFlashFmt && (
                                          <>
                                            <div>
                                              <label className="text-[10.5px] font-semibold block mb-0.5">Prix normal (FCFA)</label>
                                              <input
                                                type="number"
                                                min={0}
                                                value={ov.flash_original_price || basePrice || ''}
                                                onChange={(e) =>
                                                  updatePerProductOverride(p.id, {
                                                    flash_original_price: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                                  })
                                                }
                                                className={`${sellerInputClass(isDark)} tabular-nums`}
                                              />
                                            </div>
                                            <div>
                                              <label className="text-[10.5px] font-semibold block mb-0.5">
                                                Prix réduit Flash (FCFA)
                                                {ov.flash_discount_pct ? ` · -${ov.flash_discount_pct}%` : ''}
                                              </label>
                                              <input
                                                type="number"
                                                min={0}
                                                value={ov.flash_promo_price || ''}
                                                placeholder={basePrice > 0 ? String(Math.round(basePrice * 0.9)) : '9000'}
                                                onChange={(e) =>
                                                  updatePerProductOverride(p.id, {
                                                    flash_original_price: ov.flash_original_price || basePrice,
                                                    flash_promo_price: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                                  })
                                                }
                                                className={`${sellerInputClass(isDark)} tabular-nums`}
                                              />
                                            </div>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {filteredProductsForOverrides.length > overrideVisibleCount && (
                              <button
                                type="button"
                                onClick={() => setOverrideVisibleCount((c) => c + 30)}
                                className={`w-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                                  isDark ? 'bg-[#0f172a] text-slate-300' : 'bg-slate-50 text-slate-700'
                                }`}
                              >
                                Afficher 30 produits de plus ({filteredProductsForOverrides.length - overrideVisibleCount} restants)
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Ciblage avancé (replié par défaut) */}
                  <div
                    className={`rounded-lg border overflow-hidden ${
                      isDark ? 'border-slate-800 bg-[#0f172a]' : 'border-slate-200 bg-slate-50/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setShowAdvancedTargeting((v) => !v)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold flex items-center gap-1.5">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400" />
                          <span>Ciblage avancé (mots-clés, zone géographique, date)</span>
                        </div>
                        <div className={`text-[11px] mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {form.city || form.country} · Début {form.start_date}
                          {form.keywords.trim() ? ` · ${form.keywords.trim()}` : ' · Ciblage intelligent automatique'}
                        </div>
                      </div>
                      {showAdvancedTargeting ? (
                        <ChevronUp className="w-4 h-4 opacity-60 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                      )}
                    </button>

                    {showAdvancedTargeting && (
                      <div
                        className={`px-3.5 pb-3.5 pt-3 border-t grid grid-cols-1 sm:grid-cols-2 gap-3 ${
                          isDark ? 'border-slate-800 bg-[#111827]' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="sm:col-span-2">
                          <label className="text-[11px] font-semibold block mb-1">Mots-clés ciblés (séparés par virgules)</label>
                          <input
                            type="text"
                            value={form.keywords}
                            onChange={(e) => setForm((f) => ({ ...f, keywords: e.target.value }))}
                            placeholder="Ex : calculatrice, ordinateur, écouteurs, baskets, parfum"
                            className={sellerInputClass(isDark)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold block mb-1">Pays ciblé</label>
                          <input
                            type="text"
                            value={form.country}
                            onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                            className={sellerInputClass(isDark)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold block mb-1">Ville ciblée</label>
                          <input
                            type="text"
                            value={form.city}
                            onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                            className={sellerInputClass(isDark)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold block mb-1">Campus / Établissement (optionnel)</label>
                          <input
                            type="text"
                            value={form.school}
                            onChange={(e) => setForm((f) => ({ ...f, school: e.target.value }))}
                            placeholder="Tous les campus"
                            className={sellerInputClass(isDark)}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold block mb-1">Date de démarrage</label>
                          <input
                            type="date"
                            value={form.start_date}
                            onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                            className={sellerInputClass(isDark)}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* ========================================================== */}
                {/* SECTION 5 : VALIDATION FINANCIÈRE & LANCEMENT              */}
                {/* ========================================================== */}
                <section id="sm-ad-sec-5" className="p-5 sm:p-6 space-y-4 scroll-mt-4">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-[#0051c3] dark:bg-blue-600 text-white text-xs font-bold inline-flex items-center justify-center shrink-0 mt-0.5">
                      5
                    </span>
                    <div>
                      <h3 className="text-sm font-bold tracking-tight">Validation &amp; lancement</h3>
                      <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Vérifiez le détail de la facturation avant de lancer votre campagne.
                      </p>
                    </div>
                  </div>

                  {!budgetConfigured ? (
                    <div
                      className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="text-xs">
                        <div className="font-semibold">Aucun budget sélectionné pour le moment</div>
                        <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Choisissez d’abord votre formule ou votre somme à l’étape 1 pour calculer le montant exact.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => scrollToStudioSection('sm-ad-sec-1')}
                        className="px-3.5 py-2 rounded-lg border border-[#0051c3] text-[#0051c3] dark:border-blue-400 dark:text-blue-300 text-xs font-semibold hover:bg-[#eff6ff] dark:hover:bg-blue-500/15 transition cursor-pointer shrink-0"
                      >
                        Définir mon budget (étape 1)
                      </button>
                    </div>
                  ) : isFreePrivilegedAccount ? (
                    <div
                      className={`rounded-lg border p-4 space-y-2 ${
                        isDark ? 'bg-emerald-500/10 border-emerald-500/25' : 'bg-emerald-50/80 border-emerald-200'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Montant à régler (Compte Privilège)</span>
                        <span className="text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {fmt(0)}
                        </span>
                      </div>
                      <p className={`text-[11px] ${isDark ? 'text-emerald-200/85' : 'text-emerald-900/85'}`}>
                        Valeur tarifaire standard : {fmt(estimatedCostFcfa)}. Aucun débit sur votre Carte Pub Visa (diffusion immédiate en priorité basse).
                      </p>
                    </div>
                  ) : (
                    <div
                      className={`rounded-lg border p-4 space-y-3 ${
                        isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                            Base ({selectedPlanObj ? selectedPlanObj.name : FORMAT_LABELS[form.ad_format]} · {pricingBreakdown.effectiveDurationDays} j)
                          </span>
                          <span className="font-semibold tabular-nums">{fmt(pricingBreakdown.baseBudgetFcfa)}</span>
                        </div>
                        {form.target_scope !== 'shop' && (
                          <div className="flex items-center justify-between gap-2">
                            <span className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                              Volume ({pricingBreakdown.billedProductCount} carte{pricingBreakdown.billedProductCount > 1 ? 's' : ''} ·{' '}
                              {pricingBreakdown.extraProducts > 0
                                ? `1re incluse + ${pricingBreakdown.extraProducts} suppl.`
                                : '1re incluse'})
                            </span>
                            <span className="font-semibold tabular-nums">
                              {pricingBreakdown.productSurchargeFcfa > 0
                                ? `+ ${fmt(pricingBreakdown.productSurchargeFcfa)}`
                                : 'Inclus'}
                            </span>
                          </div>
                        )}
                        <div
                          className={`pt-2 border-t flex items-center justify-between ${
                            isDark ? 'border-slate-800' : 'border-slate-200'
                          }`}
                        >
                          <span className="font-bold">Total prélevé (vérifié serveur)</span>
                          <span className="text-base font-bold text-[#0051c3] dark:text-blue-400 tabular-nums">
                            {fmt(estimatedCostFcfa)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className={isDark ? 'text-slate-400' : 'text-slate-600'}>Solde disponible Carte Pub Visa</span>
                          <span
                            className={`font-bold tabular-nums ${
                              missingWalletFcfa === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmt(wallet.available_balance_fcfa)}
                          </span>
                        </div>
                      </div>

                      {wallet.gift_balance_fcfa > 0 && (
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          Votre crédit cadeau ({fmt(wallet.gift_balance_fcfa)}) est utilisé automatiquement en priorité.
                        </div>
                      )}

                      {missingWalletFcfa > 0 ? (
                        <div
                          className={`p-3 rounded-lg border space-y-2.5 ${
                            isDark ? 'bg-rose-500/10 border-rose-500/30 text-rose-200' : 'bg-rose-50 border-rose-200 text-rose-900'
                          }`}
                        >
                          <div className="flex items-start gap-2 text-xs">
                            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                            <div>
                              <div className="font-semibold">
                                {wallet.available_balance_fcfa <= 0
                                  ? 'Votre Carte Pub Visa est vide.'
                                  : `Solde insuffisant (il manque ${fmt(missingWalletFcfa)}).`}
                              </div>
                              <p className="text-[11px] opacity-85 mt-0.5">
                                Rechargez votre Carte Pub Visa avant de lancer la campagne.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setCustomRechargeAmount(Math.max(500, Math.ceil(missingWalletFcfa / 100) * 100));
                              setRechargeModalOpen(true);
                            }}
                            className="w-full py-2 px-3 rounded-lg bg-[#0051c3] hover:bg-[#00409c] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                          >
                            <CreditCard className="w-4 h-4" />
                            <span>Recharger ma Carte Pub Visa (+{fmt(missingWalletFcfa)})</span>
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`px-3 py-2 rounded-lg border flex items-center gap-2 text-[11px] ${
                            isDark ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200' : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>
                            Carte Pub prête. En cas de refus administrateur, 100 % du montant est recrédité automatiquement.
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Bouton final unique de lancement */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      {!budgetConfigured
                        ? 'Étape 1 requise : définissez votre budget.'
                        : targetValidationError
                        ? targetValidationError
                        : flashPriceValidationError
                        ? flashPriceValidationError
                        : 'Tous les paramètres sont prêts pour la mise en ligne.'}
                    </div>
                    <button
                      type="button"
                      disabled={
                        submittingCampaign ||
                        !budgetConfigured ||
                        Boolean(targetValidationError) ||
                        Boolean(flashPriceValidationError) ||
                        (!isFreePrivilegedAccount && missingWalletFcfa > 0)
                      }
                      onClick={handleSubmitCampaign}
                      className="px-5 py-2.5 rounded-lg bg-[#0051c3] hover:bg-[#00409c] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {submittingCampaign ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                      <span>
                        {!budgetConfigured
                          ? 'Définissez d’abord votre budget'
                          : isFreePrivilegedAccount
                          ? 'Publier gratuitement en direct'
                          : missingWalletFcfa > 0
                          ? 'Rechargez votre Carte Pub d’abord'
                          : `Lancer la campagne (${fmt(estimatedCostFcfa)})`}
                      </span>
                    </button>
                  </div>
                </section>
              </div>

              {/* ========================================================== */}
              {/* COLONNE DROITE STICKY : APERÇU RÉEL & RÉSUMÉ HONNÊTE       */}
              {/* ========================================================== */}
              <div className="xl:col-span-5 xl:sticky xl:top-4">
                <div
                  className={`rounded-xl border overflow-hidden ${
                    isDark ? 'bg-[#111827] border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  {/* Barre supérieure de l'aperçu */}
                  <div
                    className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${
                      isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-50/90 border-slate-200'
                    }`}
                  >
                    <span className="text-xs font-bold">Aperçu carte individuelle</span>
                    <div
                      className={`inline-flex items-center p-0.5 rounded-lg border ${
                        isDark ? 'bg-[#111827] border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('pc')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                          previewDevice === 'pc'
                            ? isDark
                              ? 'bg-[#1e293b] text-blue-300'
                              : 'bg-white text-[#0051c3] shadow-2xs'
                            : isDark
                            ? 'text-slate-400 hover:text-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" /> PC
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                          previewDevice === 'mobile'
                            ? isDark
                              ? 'bg-[#1e293b] text-blue-300'
                              : 'bg-white text-[#0051c3] shadow-2xs'
                            : isDark
                            ? 'text-slate-400 hover:text-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" /> Mobile
                      </button>
                    </div>
                  </div>

                  {/* Zone de rendu de la carte */}
                  <div className="p-4 space-y-3">
                    {form.ad_format === 'global_campaign' && (
                      <div
                        className={`grid grid-cols-3 gap-1 p-1 rounded-lg border ${
                          isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-100 border-slate-200'
                        }`}
                      >
                        {(
                          [
                            { id: 'carousel' as const, label: 'Carrousel' },
                            { id: 'flash' as const, label: 'Chrono Flash' },
                            { id: 'product' as const, label: 'Fiche Produit' },
                          ]
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              setGlobalPreviewTab(tab.id);
                              if (tab.id === 'carousel' || tab.id === 'flash') {
                                setGlobalTemplateSlot(tab.id);
                              }
                            }}
                            className={`py-1.5 px-1.5 rounded-md text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap truncate ${
                              globalPreviewTab === tab.id
                                ? isDark
                                  ? 'bg-[#1e293b] text-blue-300'
                                  : 'bg-white text-[#0051c3] shadow-2xs'
                                : isDark
                                ? 'text-slate-400 hover:text-slate-200'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Si aucun produit n'est encore sélectionné (hors mode boutique), état neutre sans faux prix */}
                    {form.target_scope !== 'shop' && targetedProductsActive.length === 0 ? (
                      <div
                        className={`rounded-lg border border-dashed p-6 text-center space-y-2 ${
                          isDark ? 'border-slate-700 bg-[#0f172a]/50' : 'border-slate-300 bg-slate-50/70'
                        }`}
                      >
                        <ShoppingBag className={`w-6 h-6 mx-auto ${isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                        <div className="text-xs font-semibold">Aucun produit sélectionné</div>
                        <p className={`text-[11px] max-w-xs mx-auto ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Sélectionnez au moins un produit à l’étape 3 pour visualiser sa carte publicitaire réelle avec son vrai prix.
                        </p>
                        <button
                          type="button"
                          onClick={() => scrollToStudioSection('sm-ad-sec-3')}
                          className="text-[11px] font-semibold text-[#0051c3] dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Aller à l’étape 3 (Produits)
                        </button>
                      </div>
                    ) : (
                      <div className={`mx-auto transition-all space-y-2.5 ${previewDevice === 'mobile' ? 'max-w-[290px]' : 'w-full'}`}>
                        {form.ad_format === 'sponsored_product' ||
                        (form.ad_format === 'global_campaign' && globalPreviewTab === 'product') ? (() => {
                          const prodOv = activePreviewProductOverride;
                          const effectiveProdTheme = prodOv?.theme?.trim() || form.creative_theme;
                          const prodSponsoredStyle = getSponsoredProductThemeStyle(effectiveProdTheme);
                          const prodSponsoredSpec = getAdTemplateSpec(effectiveProdTheme);
                          const previewBadgeTxt =
                            prodOv?.badge?.trim() || form.creative_badge || prodSponsoredSpec.defaultBadge || 'Sponsorisé';
                          const previewCardTitle =
                            prodOv?.headline?.trim() ||
                            activeSponsoredPreviewProduct?.title ||
                            form.creative_headline ||
                            'Votre produit sponsorisé';
                          const hasFlashPromoPreview =
                            form.ad_format === 'global_campaign' &&
                            Number(prodOv?.flash_promo_price || form.flash_promo_price || 0) > 0;
                          const flashPromoPreviewPrice = Number(prodOv?.flash_promo_price || form.flash_promo_price || 0);
                          const flashOrigPreviewPrice = Number(
                            prodOv?.flash_original_price ||
                              form.flash_original_price ||
                              activeSponsoredPreviewProduct?.price_num ||
                              0
                          );
                          return (
                            <div
                              className={`rounded-xl border overflow-hidden transition-all ${
                                isDark ? 'bg-[#0f172a]' : 'bg-white'
                              } ${prodSponsoredStyle.cardBorderCls}`}
                            >
                              <div className="relative h-40 bg-slate-100 dark:bg-slate-800 flex items-center justify-center p-3">
                                <span
                                  className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider inline-flex items-center gap-1 ${prodSponsoredStyle.badgeCls}`}
                                >
                                  <span>{previewBadgeTxt}</span>
                                </span>
                                {previewImage ? (
                                  <img
                                    src={previewImage}
                                    alt="Aperçu"
                                    referrerPolicy="no-referrer"
                                    className="max-h-full max-w-full object-contain"
                                  />
                                ) : (
                                  <Target className="w-8 h-8 opacity-30" />
                                )}
                              </div>
                              <div className="p-3 space-y-1">
                                <div className="text-xs font-bold line-clamp-2">{previewCardTitle}</div>
                                <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                  {prodOv?.subtitle?.trim() || form.creative_subtitle.trim() || data.shopProfile?.shop_name || 'Votre boutique'}
                                </div>
                                {hasFlashPromoPreview ? (
                                  <div className="flex items-baseline gap-1.5 pt-1 tabular-nums">
                                    <span className="text-sm font-bold text-rose-600 dark:text-rose-400">
                                      {flashPromoPreviewPrice.toLocaleString('fr-FR')} FCFA
                                    </span>
                                    {flashOrigPreviewPrice > flashPromoPreviewPrice && (
                                      <span className="text-[11px] line-through opacity-55">
                                        {flashOrigPreviewPrice.toLocaleString('fr-FR')} FCFA
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  activeSponsoredPreviewProduct?.price && (
                                    <div className={`text-sm font-bold pt-1 tabular-nums ${prodSponsoredStyle.accentPriceCls}`}>
                                      {activeSponsoredPreviewProduct.price}
                                    </div>
                                  )
                                )}
                              </div>
                            </div>
                          );
                        })() : (() => {
                          const isShowingFlash =
                            form.ad_format === 'flash_deal' ||
                            (form.ad_format === 'global_campaign' && globalPreviewTab === 'flash');
                          const prodOv = activePreviewProductOverride;
                          const previewTemplateId = isShowingFlash
                            ? form.ad_format === 'global_campaign'
                              ? prodOv?.flash_theme?.trim() || form.creative_flash_theme
                              : prodOv?.theme?.trim() || form.creative_theme
                            : prodOv?.theme?.trim() || form.creative_theme;
                          const previewSpec = getAdTemplateSpec(previewTemplateId);
                          const previewEffectiveFormat = isShowingFlash
                            ? 'flash_deal'
                            : form.ad_format === 'featured_shop'
                            ? 'featured_shop'
                            : 'carousel_banner';
                          const cardOrigPrice = isShowingFlash
                            ? Number(
                                prodOv?.flash_original_price ||
                                  form.flash_original_price ||
                                  activeSponsoredPreviewProduct?.price_num ||
                                  0
                              )
                            : 0;
                          const cardPromoPrice = isShowingFlash
                            ? Number(prodOv?.flash_promo_price || form.flash_promo_price || 0)
                            : 0;
                          const cardDiscountPct = isShowingFlash
                            ? Number(prodOv?.flash_discount_pct || form.flash_discount_pct || 0)
                            : 0;
                          return (
                            <AdBannerTemplateCard
                              templateId={previewTemplateId}
                              adFormat={previewEffectiveFormat}
                              badge={
                                prodOv?.badge?.trim() ||
                                form.creative_badge.trim() ||
                                (isShowingFlash
                                  ? previewSpec.defaultBadge || 'VENTE FLASH'
                                  : form.ad_format === 'featured_shop'
                                  ? previewSpec.isFestive
                                    ? previewSpec.defaultBadge
                                    : 'BOUTIQUE À LA UNE'
                                  : previewSpec.defaultBadge || 'SPONSORISÉ')
                              }
                              title={
                                prodOv?.headline?.trim() ||
                                (form.target_scope !== 'shop' && activeSponsoredPreviewProduct?.title
                                  ? form.creative_headline.trim() || activeSponsoredPreviewProduct.title
                                  : form.creative_headline.trim() ||
                                    (previewSpec.category === 'christmas'
                                      ? 'Offres Spéciales de Noël'
                                      : form.ad_format === 'featured_shop'
                                      ? data.shopProfile?.shop_name || 'Votre Boutique'
                                      : 'Votre offre mise en avant'))
                              }
                              subtitle={
                                prodOv?.subtitle?.trim() ||
                                form.creative_subtitle.trim() ||
                                (form.target_scope !== 'shop' && activeSponsoredPreviewProduct?.price
                                  ? `${data.shopProfile?.shop_name || 'Boutique'} · ${activeSponsoredPreviewProduct.price}`
                                  : `${data.shopProfile?.shop_name || 'Boutique'} · Disponible sur StudyMarket`)
                              }
                              cta={
                                prodOv?.cta?.trim() ||
                                form.creative_cta.trim() ||
                                (form.target_scope === 'shop' ? 'Voir la boutique' : previewSpec.defaultCta || 'Découvrir')
                              }
                              image={previewImage}
                              images={previewImages}
                              productCount={previewProductCount}
                              discountPct={cardDiscountPct}
                              originalPrice={cardOrigPrice}
                              promoPrice={cardPromoPrice}
                              endAt={isShowingFlash ? form.flash_end_at : undefined}
                              fallbackCountdown={{ days: 0, hours: 11, minutes: 59, seconds: 54 }}
                              size="preview"
                              compactMobile={previewDevice === 'mobile'}
                            />
                          );
                        })()}

                        {/* Sélecteur de cartes individuelles + état collectif/individuel */}
                        {form.target_scope !== 'shop' && targetedProductsForPreview.length >= 1 && (
                          <div
                            className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border text-[11px] ${
                              isDark ? 'bg-[#0f172a] border-slate-800' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-medium truncate tabular-nums">
                                Carte {(sponsoredPreviewIdx % targetedProductsForPreview.length) + 1} /{' '}
                                {targetedProductsForPreview.length} ·{' '}
                                {form.creative_mode === 'per_product' ? 'Mode individuel' : 'Mode collectif'}
                              </div>
                              {activeSponsoredPreviewProduct && (
                                <div className={`text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                  {activeSponsoredPreviewProduct.title}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {form.creative_mode === 'per_product' && activeSponsoredPreviewProduct && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setExpandedOverrideProdId(activeSponsoredPreviewProduct.id);
                                    scrollToStudioSection('sm-ad-sec-4');
                                  }}
                                  className="px-2 py-1 rounded border border-[#0051c3]/40 text-[#0051c3] dark:text-blue-300 text-[10px] font-semibold cursor-pointer hover:bg-[#eff6ff] dark:hover:bg-blue-500/15"
                                >
                                  Modifier
                                </button>
                              )}
                              {targetedProductsForPreview.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSponsoredPreviewIdx(
                                        (i) => (i - 1 + targetedProductsForPreview.length) % targetedProductsForPreview.length
                                      )
                                    }
                                    className={`p-1 rounded border cursor-pointer ${
                                      isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-white'
                                    }`}
                                    title="Carte produit précédente"
                                  >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSponsoredPreviewIdx((i) => (i + 1) % targetedProductsForPreview.length)
                                    }
                                    className={`p-1 rounded border cursor-pointer ${
                                      isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-white'
                                    }`}
                                    title="Carte produit suivante"
                                  >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Tableau récapitulatif honnête — zéro faux montant tant que l'étape 1 n'est pas choisie */}
                  <div
                    className={`border-t px-4 py-3 text-xs divide-y ${
                      isDark
                        ? 'bg-[#0f172a]/70 border-slate-800 divide-slate-800/80'
                        : 'bg-slate-50/70 border-slate-200 divide-slate-200/70'
                    }`}
                  >
                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Formule</span>
                      <span className={`font-semibold text-right ${!budgetConfigured ? 'italic opacity-65' : ''}`}>
                        {!budgetConfigured
                          ? 'À définir (étape 1)'
                          : selectedPlanObj
                          ? selectedPlanObj.name
                          : form.billing_model === 'pack_duration'
                          ? `Durée libre (${form.duration_days} j)`
                          : form.billing_model === 'pack_views'
                          ? `Pack ${form.target_impressions.toLocaleString('fr-FR')} vues`
                          : `${form.billing_model.toUpperCase()} (${form.duration_days} j)`}
                      </span>
                    </div>

                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Format</span>
                      <span className="font-semibold text-right">{FORMAT_LABELS[form.ad_format]}</span>
                    </div>

                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Cartes générées</span>
                      <span className="font-semibold text-right tabular-nums">
                        {form.target_scope === 'shop'
                          ? '1 carte boutique'
                          : targetedProductsActive.length > 0
                          ? `${targetedProductsActive.length} carte${targetedProductsActive.length > 1 ? 's' : ''} individuelle${targetedProductsActive.length > 1 ? 's' : ''}`
                          : 'Aucun produit'}
                      </span>
                    </div>

                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Diffusion</span>
                      <span className="font-medium text-right text-[#0051c3] dark:text-blue-400">
                        Algorithme intelligent · max 2/cycle
                      </span>
                    </div>

                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                        {isFreePrivilegedAccount ? 'Valeur tarifaire' : 'Base + volume'}
                      </span>
                      <span className="font-semibold text-right tabular-nums">
                        {!budgetConfigured
                          ? '—'
                          : `${fmt(pricingBreakdown.baseBudgetFcfa)}${
                              pricingBreakdown.productSurchargeFcfa > 0
                                ? ` + ${fmt(pricingBreakdown.productSurchargeFcfa)}`
                                : ''
                            }`}
                      </span>
                    </div>

                    <div className="pt-2.5 pb-0.5 flex items-baseline justify-between gap-2">
                      <span className="font-bold">Total à prélever</span>
                      {!budgetConfigured ? (
                        <span className={`text-xs font-medium italic ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          À définir (étape 1)
                        </span>
                      ) : isFreePrivilegedAccount ? (
                        <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {fmt(0)} (Privilège)
                        </span>
                      ) : (
                        <span className="text-sm font-bold text-[#0051c3] dark:text-blue-400 tabular-nums">
                          {fmt(estimatedCostFcfa)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* ONGLET 3 : TARIFS DYNAMIQUES & OFFRES STUDYMARKET              */}
          {/* ============================================================== */}
          {subTab === 'offers' && (
            <div className="space-y-4">
              <SellerCard isDark={isDark} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black">Offres officielles &amp; tarification par nombre de produits</h3>
                  <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Le 1er produit est toujours inclus. Chaque produit supplémentaire dispose de sa propre carte diffusée par l’algorithme avec un tarif journalier dégressif transparent.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRechargeModalOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" /> Recharger la Carte Pub
                </button>
              </SellerCard>

              {/* Grille tarifaire dynamique par volume de produits */}
              <SellerCard isDark={isDark} className="p-4 space-y-2.5 overflow-x-auto">
                <div className="text-xs font-black">Barème dégressif par produit supplémentaire (FCFA / article / jour)</div>
                <table className="w-full text-left text-[11.5px] border-collapse">
                  <thead>
                    <tr className={`border-b ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                      <th className="py-2 pr-3 font-bold">Format</th>
                      <th className="py-2 px-3 font-bold">1er produit</th>
                      <th className="py-2 px-3 font-bold">Produits 2 à 10</th>
                      <th className="py-2 px-3 font-bold">Produits 11 à 30</th>
                      <th className="py-2 pl-3 font-bold">31+ produits</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-500/10 tabular-nums">
                    {(
                      [
                        'sponsored_product',
                        'carousel_banner',
                        'flash_deal',
                        'global_campaign',
                        'featured_shop',
                      ] as AdFormat[]
                    ).map((fmtId) => {
                      const r = AD_EXTRA_PRODUCT_DAILY_RATES[fmtId];
                      return (
                        <tr key={fmtId}>
                          <td className="py-2 pr-3 font-bold">{FORMAT_LABELS[fmtId]}</td>
                          <td className="py-2 px-3 text-emerald-500 font-bold">Inclus</td>
                          <td className="py-2 px-3">{r.tier1 > 0 ? `+${r.tier1} FCFA` : 'Forfait boutique'}</td>
                          <td className="py-2 px-3">{r.tier2 > 0 ? `+${r.tier2} FCFA` : 'Forfait boutique'}</td>
                          <td className="py-2 pl-3">{r.tier3 > 0 ? `+${r.tier3} FCFA` : 'Forfait boutique'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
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
                  ['Paniers / Contacts ClipChat', `${Number(detailCampaign.add_to_cart || 0)} / ${Number(detailCampaign.cliptok_leads || 0)}`],
                  ['Commandes / CA', `${detailCampaign.orders_generated} (${fmt(detailCampaign.revenue_generated)})`],
                  ['ROAS', `${Number(detailCampaign.roas || 0).toFixed(2)}x`],
                ].map(([k, v]) => (
                  <div key={String(k)} className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="text-[10px] uppercase font-bold opacity-60">{k}</div>
                    <div className="font-bold mt-0.5 truncate">{v}</div>
                  </div>
                ))}
              </div>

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

      {/* MODALE GESTION DES PRODUITS D'UNE CAMPAGNE (RECHERCHE 10 000+, RETIRER, PERSONNALISER) */}
      {manageProductsCampaign &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const liveCamp = campaigns.find((x) => x.id === manageProductsCampaign.id) || manageProductsCampaign;
            const campExcludedSet = new Set<string>(
              Array.isArray(liveCamp.excluded_ids) ? liveCamp.excluded_ids.map((x: any) => String(x)) : []
            );
            const campOverrides: Record<string, any> =
              liveCamp.per_product_overrides && typeof liveCamp.per_product_overrides === 'object'
                ? liveCamp.per_product_overrides
                : {};
            const isFlashCamp = liveCamp.ad_format === 'flash_deal' || liveCamp.ad_format === 'global_campaign';

            const campScopeProducts = (() => {
              if (liveCamp.target_scope === 'selected_products') {
                const targetSet = new Set<string>(
                  Array.isArray(liveCamp.target_ids) ? liveCamp.target_ids.map((x: any) => String(x)) : []
                );
                return publishedProducts.filter((p) => targetSet.has(p.id));
              }
              if (liveCamp.target_scope === 'category' && liveCamp.target_category) {
                const catLc = String(liveCamp.target_category).toLowerCase();
                return publishedProducts.filter(
                  (p) =>
                    String(p.category || '').toLowerCase() === catLc ||
                    (Array.isArray(p.categories) && p.categories.some((c) => c.toLowerCase() === catLc))
                );
              }
              return publishedProducts;
            })();

            const activeList = campScopeProducts.filter((p) => !campExcludedSet.has(p.id));
            const excludedList = campScopeProducts.filter((p) => campExcludedSet.has(p.id));
            const baseList = manageProdTab === 'active' ? activeList : excludedList;
            const q = manageProdSearch.trim().toLowerCase();
            const filteredList = !q
              ? baseList
              : baseList.filter(
                  (p) =>
                    String(p.title || '').toLowerCase().includes(q) ||
                    String(p.category || '').toLowerCase().includes(q) ||
                    String(p.sku || '').toLowerCase().includes(q)
                );

            const handleToggleExclude = async (prodId: string, exclude: boolean) => {
              setSavingManageProdId(prodId);
              try {
                const res = await SellerCenterAPI.updateAdCampaignProducts({
                  id: liveCamp.id,
                  exclude_product_id: exclude ? prodId : undefined,
                  restore_product_id: !exclude ? prodId : undefined,
                });
                setManageProductsCampaign((prev: any) =>
                  prev
                    ? {
                        ...prev,
                        excluded_ids: res.excluded_ids,
                        per_product_overrides: res.per_product_overrides,
                      }
                    : null
                );
                notify(
                  exclude
                    ? 'Produit retiré de cette publicité. Il ne s’affiche plus en sponsorisé / Flash.'
                    : 'Produit réintégré dans cette publicité.'
                );
                window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
                await loadAdsDashboard(true);
              } catch (err: any) {
                notify(err?.message || 'Impossible de mettre à jour ce produit.');
              } finally {
                setSavingManageProdId('');
              }
            };

            const handleSaveModalOverride = async (prodId: string) => {
              if (
                modalOverrideDraft.flash_original_price > 0 &&
                modalOverrideDraft.flash_promo_price > 0 &&
                modalOverrideDraft.flash_promo_price >= modalOverrideDraft.flash_original_price
              ) {
                notify('Le prix réduit Flash doit être strictement inférieur au prix normal.');
                return;
              }
              setSavingManageProdId(prodId);
              try {
                const res = await SellerCenterAPI.updateAdCampaignProducts({
                  id: liveCamp.id,
                  creative_mode: 'per_product',
                  per_product_overrides: {
                    [prodId]: {
                      theme: modalOverrideDraft.theme.trim() || undefined,
                      flashTheme:
                        liveCamp.ad_format === 'global_campaign'
                          ? modalOverrideDraft.flash_theme.trim() || undefined
                          : undefined,
                      imageUrl: modalOverrideDraft.image_url.trim() || undefined,
                      badge: modalOverrideDraft.badge.trim() || undefined,
                      headline: modalOverrideDraft.headline.trim() || undefined,
                      subtitle: modalOverrideDraft.subtitle.trim() || undefined,
                      cta: modalOverrideDraft.cta.trim() || undefined,
                      flashOriginalPrice: isFlashCamp ? modalOverrideDraft.flash_original_price || undefined : undefined,
                      flashPromoPrice: isFlashCamp ? modalOverrideDraft.flash_promo_price || undefined : undefined,
                    },
                  },
                });
                setManageProductsCampaign((prev: any) =>
                  prev
                    ? {
                        ...prev,
                        creative_mode: res.creative_mode || 'per_product',
                        per_product_overrides: res.per_product_overrides,
                      }
                    : null
                );
                setEditingModalProdId('');
                notify('Carte et informations du produit enregistrées en direct.');
                window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
                await loadAdsDashboard(true);
              } catch (err: any) {
                notify(err?.message || 'Impossible d’enregistrer la personnalisation.');
              } finally {
                setSavingManageProdId('');
              }
            };

            const handleToggleCampaignCreativeMode = async (nextMode: 'global' | 'per_product') => {
              setSavingManageProdId('__mode__');
              try {
                const res = await SellerCenterAPI.updateAdCampaignProducts({
                  id: liveCamp.id,
                  creative_mode: nextMode,
                });
                setManageProductsCampaign((prev: any) =>
                  prev ? { ...prev, creative_mode: res.creative_mode || nextMode } : null
                );
                notify(
                  nextMode === 'global'
                    ? 'La carte collective et ses informations s’appliquent désormais à tous les produits.'
                    : 'Mode individuel activé : chaque produit utilise sa propre carte et ses informations.'
                );
                window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
                await loadAdsDashboard(true);
              } catch (err: any) {
                notify(err?.message || 'Impossible de modifier le mode des cartes.');
              } finally {
                setSavingManageProdId('');
              }
            };

            const liveCreativeMode: 'global' | 'per_product' =
              liveCamp.creative_mode === 'per_product' ||
              (!liveCamp.creative_mode && Object.keys(campOverrides).length > 0)
                ? 'per_product'
                : 'global';

            return (
              <div
                className="fixed inset-0 z-[100075] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
                onClick={() => setManageProductsCampaign(null)}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
                    isDark ? 'bg-[#0f172a] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
                  }`}
                >
                  <div className="px-5 py-4 border-b border-slate-500/15 flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                      <h3 className="text-sm font-black truncate">
                        Produits &amp; cartes — {liveCamp.name}
                      </h3>
                      <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Basculez entre carte collective et cartes individuelles ou personnalisez chaque produit en direct.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setManageProductsCampaign(null)}
                      className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="px-5 pt-3.5 pb-2.5 space-y-2.5 border-b border-slate-500/15 shrink-0">
                    <div
                      className={`p-1 rounded-xl border grid grid-cols-2 gap-1 ${
                        isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={savingManageProdId === '__mode__'}
                        onClick={() => handleToggleCampaignCreativeMode('global')}
                        className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                          liveCreativeMode === 'global'
                            ? isDark
                              ? 'bg-[#1e293b] text-blue-300 shadow-2xs'
                              : 'bg-white text-[#0051c3] shadow-2xs'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      >
                        Carte collective (pour tous)
                      </button>
                      <button
                        type="button"
                        disabled={savingManageProdId === '__mode__'}
                        onClick={() => handleToggleCampaignCreativeMode('per_product')}
                        className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                          liveCreativeMode === 'per_product'
                            ? isDark
                              ? 'bg-[#1e293b] text-blue-300 shadow-2xs'
                              : 'bg-white text-[#0051c3] shadow-2xs'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      >
                        Individuel par produit ({Object.keys(campOverrides).length})
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setManageProdTab('active');
                          setManageProdVisibleCount(50);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                          manageProdTab === 'active'
                            ? 'bg-orange-600 text-white'
                            : isDark
                            ? 'bg-slate-800 text-slate-300'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        Actifs dans la pub ({activeList.length.toLocaleString('fr-FR')})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManageProdTab('excluded');
                          setManageProdVisibleCount(50);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                          manageProdTab === 'excluded'
                            ? 'bg-rose-600 text-white'
                            : isDark
                            ? 'bg-slate-800 text-slate-300'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        Retirés de la pub ({excludedList.length.toLocaleString('fr-FR')})
                      </button>
                    </div>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                      <input
                        type="text"
                        value={manageProdSearch}
                        onChange={(e) => {
                          setManageProdSearch(e.target.value);
                          setManageProdVisibleCount(50);
                        }}
                        placeholder="Rechercher parmi vos produits (nom, référence SKU, catégorie)..."
                        className={`${sellerInputClass(isDark)} pl-9`}
                      />
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
                    {filteredList.length === 0 ? (
                      <div className="py-10 text-center text-xs opacity-65">
                        {manageProdTab === 'excluded'
                          ? 'Aucun produit retiré de cette campagne.'
                          : 'Aucun produit trouvé pour cette recherche.'}
                      </div>
                    ) : (
                      <>
                        {filteredList.slice(0, manageProdVisibleCount).map((p) => {
                          const img = p.images?.[0] || p.imageUrl || '';
                          const ov = campOverrides[p.id] || {};
                          const ovImg = String(ov.imageUrl ?? ov.image_url ?? '');
                          const ovOrig = Number(ov.flashOriginalPrice ?? ov.flash_original_price ?? 0);
                          const ovPromo = Number(ov.flashPromoPrice ?? ov.flash_promo_price ?? 0);
                          const ovPct = Number(ov.flashDiscountPct ?? ov.flash_discount_pct ?? 0);
                          const ovTheme = String(ov.theme || '');
                          const ovFlashTheme = String(ov.flashTheme ?? ov.flash_theme ?? '');
                          const isEditing = editingModalProdId === p.id;
                          const isSaving = savingManageProdId === p.id;
                          const basePrice = Number(p.price_num || 0);
                          const campMainTemplates = getTemplatesForAdFormat(
                            (liveCamp.ad_format || 'carousel_banner') as AdFormat,
                            'carousel'
                          );
                          const campFlashTemplates =
                            liveCamp.ad_format === 'global_campaign'
                              ? getTemplatesForAdFormat('flash_deal', 'flash')
                              : [];

                          return (
                            <div
                              key={p.id}
                              className={`rounded-xl border overflow-hidden ${
                                isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                              }`}
                            >
                              <div className="p-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                                {ovImg || img ? (
                                  <img src={ovImg || img} alt={p.title} className="w-10 h-10 rounded-lg object-cover shrink-0 bg-slate-800" />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-slate-800 shrink-0" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-bold truncate">{ov.headline || p.title}</div>
                                  <div className="text-[10.5px] opacity-70 truncate tabular-nums">
                                    {p.price} · {p.category}
                                    {ovTheme ? ` · Carte : ${getAdTemplateSpec(ovTheme).shortLabel}` : ''}
                                    {ov.badge ? ` · Badge : ${ov.badge}` : ''}
                                    {ovPromo > 0
                                      ? ` · Flash : ${Number(ovPromo).toLocaleString('fr-FR')} FCFA (-${ovPct || 0}%)`
                                      : ''}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {manageProdTab === 'active' && (
                                    <button
                                      type="button"
                                      disabled={isSaving}
                                      onClick={() => {
                                        if (isEditing) {
                                          setEditingModalProdId('');
                                        } else {
                                          setEditingModalProdId(p.id);
                                          setModalOverrideDraft({
                                            theme: ovTheme,
                                            flash_theme: ovFlashTheme,
                                            image_url: ovImg,
                                            badge: String(ov.badge || ''),
                                            headline: String(ov.headline || ''),
                                            subtitle: String(ov.subtitle || ''),
                                            cta: String(ov.cta || ''),
                                            flash_original_price: Number(ovOrig || basePrice || 0),
                                            flash_promo_price: Number(ovPromo || 0),
                                          });
                                        }
                                      }}
                                      className={`px-2.5 py-1.5 rounded-lg border text-[10.5px] font-bold cursor-pointer ${
                                        isEditing
                                          ? 'border-orange-500 bg-orange-600 text-white'
                                          : isDark
                                          ? 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      {isEditing ? 'Fermer' : 'Personnaliser'}
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => handleToggleExclude(p.id, manageProdTab === 'active')}
                                    className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold cursor-pointer transition disabled:opacity-50 ${
                                      manageProdTab === 'active'
                                        ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 border border-rose-500/30'
                                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    }`}
                                  >
                                    {isSaving
                                      ? '...'
                                      : manageProdTab === 'active'
                                      ? 'Retirer de la pub'
                                      : 'Réintégrer'}
                                  </button>
                                </div>
                              </div>

                              {isEditing && manageProdTab === 'active' && (
                                <div className="px-3 pb-3 pt-2 border-t border-slate-500/15 space-y-2.5">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <div>
                                      <label className="text-[10px] font-bold block mb-0.5">
                                        Modèle de carte ({liveCamp.ad_format === 'global_campaign' ? 'Carrousel' : 'Principal'})
                                      </label>
                                      <select
                                        value={modalOverrideDraft.theme}
                                        onChange={(e) => setModalOverrideDraft((d) => ({ ...d, theme: e.target.value }))}
                                        className={sellerInputClass(isDark)}
                                      >
                                        <option value="">Modèle collectif ({getAdTemplateSpec(liveCamp.creative_theme).shortLabel})</option>
                                        {campMainTemplates.map((t) => (
                                          <option key={t.id} value={t.id}>
                                            {t.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    {liveCamp.ad_format === 'global_campaign' ? (
                                      <div>
                                        <label className="text-[10px] font-bold block mb-0.5">Modèle Chrono Flash</label>
                                        <select
                                          value={modalOverrideDraft.flash_theme}
                                          onChange={(e) =>
                                            setModalOverrideDraft((d) => ({ ...d, flash_theme: e.target.value }))
                                          }
                                          className={sellerInputClass(isDark)}
                                        >
                                          <option value="">
                                            Modèle collectif ({getAdTemplateSpec(liveCamp.creative_flash_theme || 'flash').shortLabel})
                                          </option>
                                          {campFlashTemplates.map((t) => (
                                            <option key={t.id} value={t.id}>
                                              {t.label}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    ) : (
                                      <div>
                                        <label className="text-[10px] font-bold block mb-0.5">Bouton (CTA)</label>
                                        <input
                                          type="text"
                                          maxLength={32}
                                          value={modalOverrideDraft.cta}
                                          onChange={(e) => setModalOverrideDraft((d) => ({ ...d, cta: e.target.value }))}
                                          placeholder={liveCamp.creative_cta || 'Découvrir l’offre'}
                                          className={sellerInputClass(isDark)}
                                        />
                                      </div>
                                    )}

                                    <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                                      <label
                                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                                          isDark
                                            ? 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                        }`}
                                      >
                                        {uploadingModalImage ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Upload className="w-3 h-3 text-orange-500" />
                                        )}
                                        <span>
                                          {uploadingModalImage
                                            ? 'Téléversement...'
                                            : modalOverrideDraft.image_url
                                            ? 'Changer l’image de cette carte'
                                            : 'Image personnalisée pour ce produit'}
                                        </span>
                                        <input
                                          type="file"
                                          accept="image/png,image/jpeg,image/webp"
                                          className="hidden"
                                          onChange={async (e) => {
                                            const file = e.target.files?.[0];
                                            if (!file) return;
                                            if (file.size > 6 * 1024 * 1024) {
                                              notify('Image trop lourde (maximum 6 Mo).');
                                              return;
                                            }
                                            setUploadingModalImage(true);
                                            try {
                                              const up = await uploadSellerFileToR2(file, 'branding');
                                              if (up?.url) {
                                                setModalOverrideDraft((d) => ({ ...d, image_url: up.url }));
                                                notify('Visuel importé.');
                                              }
                                            } catch (err: any) {
                                              notify(err?.message || 'Erreur lors du téléversement.');
                                            } finally {
                                              setUploadingModalImage(false);
                                              e.target.value = '';
                                            }
                                          }}
                                        />
                                      </label>
                                      {modalOverrideDraft.image_url && (
                                        <button
                                          type="button"
                                          onClick={() => setModalOverrideDraft((d) => ({ ...d, image_url: '' }))}
                                          className="text-[11px] font-bold text-rose-500 hover:underline cursor-pointer"
                                        >
                                          Retirer l’image perso
                                        </button>
                                      )}
                                    </div>

                                    <div className="sm:col-span-2">
                                      <label className="text-[10px] font-bold block mb-0.5">Titre affiché sur ce produit</label>
                                      <input
                                        type="text"
                                        maxLength={90}
                                        value={modalOverrideDraft.headline}
                                        onChange={(e) => setModalOverrideDraft((d) => ({ ...d, headline: e.target.value }))}
                                        placeholder={p.title}
                                        className={sellerInputClass(isDark)}
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] font-bold block mb-0.5">Badge personnalisé</label>
                                      <input
                                        type="text"
                                        maxLength={28}
                                        value={modalOverrideDraft.badge}
                                        onChange={(e) => setModalOverrideDraft((d) => ({ ...d, badge: e.target.value }))}
                                        placeholder="Ex : PROMO, TOP VENTE"
                                        className={sellerInputClass(isDark)}
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] font-bold block mb-0.5">Accroche courte</label>
                                      <input
                                        type="text"
                                        maxLength={120}
                                        value={modalOverrideDraft.subtitle}
                                        onChange={(e) => setModalOverrideDraft((d) => ({ ...d, subtitle: e.target.value }))}
                                        placeholder="Ex : Livraison express"
                                        className={sellerInputClass(isDark)}
                                      />
                                    </div>
                                    {liveCamp.ad_format === 'global_campaign' && (
                                      <div className="sm:col-span-2">
                                        <label className="text-[10px] font-bold block mb-0.5">Bouton (CTA)</label>
                                        <input
                                          type="text"
                                          maxLength={32}
                                          value={modalOverrideDraft.cta}
                                          onChange={(e) => setModalOverrideDraft((d) => ({ ...d, cta: e.target.value }))}
                                          placeholder={liveCamp.creative_cta || 'Découvrir l’offre'}
                                          className={sellerInputClass(isDark)}
                                        />
                                      </div>
                                    )}
                                    {isFlashCamp && (
                                      <>
                                        <div>
                                          <label className="text-[10px] font-bold block mb-0.5">Prix initial (FCFA)</label>
                                          <input
                                            type="number"
                                            min={0}
                                            value={modalOverrideDraft.flash_original_price || ''}
                                            onChange={(e) =>
                                              setModalOverrideDraft((d) => ({
                                                ...d,
                                                flash_original_price: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                              }))
                                            }
                                            className={sellerInputClass(isDark)}
                                          />
                                        </div>
                                        <div>
                                          <label className="text-[10px] font-bold block mb-0.5">
                                            Prix réduit Flash (FCFA)
                                            {modalOverrideDraft.flash_original_price > 0 &&
                                            modalOverrideDraft.flash_promo_price > 0 &&
                                            modalOverrideDraft.flash_promo_price < modalOverrideDraft.flash_original_price
                                              ? ` · -${Math.max(
                                                  1,
                                                  Math.round(
                                                    ((modalOverrideDraft.flash_original_price - modalOverrideDraft.flash_promo_price) /
                                                      modalOverrideDraft.flash_original_price) *
                                                      100
                                                  )
                                                )}%`
                                              : ''}
                                          </label>
                                          <input
                                            type="number"
                                            min={0}
                                            value={modalOverrideDraft.flash_promo_price || ''}
                                            onChange={(e) =>
                                              setModalOverrideDraft((d) => ({
                                                ...d,
                                                flash_promo_price: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                              }))
                                            }
                                            className={sellerInputClass(isDark)}
                                          />
                                        </div>
                                      </>
                                    )}
                                  </div>
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingModalProdId('')}
                                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                        isDark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600'
                                      }`}
                                    >
                                      Annuler
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isSaving}
                                      onClick={() => handleSaveModalOverride(p.id)}
                                      className="px-3.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                                    >
                                      {isSaving ? 'Enregistrement...' : 'Enregistrer pour ce produit'}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {filteredList.length > manageProdVisibleCount && (
                          <button
                            type="button"
                            onClick={() => setManageProdVisibleCount((c) => c + 50)}
                            className={`w-full py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                              isDark
                                ? 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            Afficher 50 produits de plus ({filteredList.length - manageProdVisibleCount} restants)
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}

      {/* OVERLAY PAIEMENT PAYSTACK STUDYCLOUD — RECHARGE CARTE PUB VISA (PORTAL) */}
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
                loadAdsDashboard(true);
                onRefresh();
                notify('Recharge confirmée. Votre Carte Pub Visa a été créditée — vous pouvez lancer votre campagne.');
                window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
              }}
            />
          </div>,
          document.body
        )}
    </div>
  );
};
