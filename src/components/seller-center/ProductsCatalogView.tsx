/**
 * Mes Produits + Page « Analyse du produit » (17 métriques + Funnel + Diagnostic IA)
 * + Menu « Catalogue & Variantes » (Matrice variantes, Collections, Catalogue Digital PDF)
 * (Pages 8–10, 16–18, 39, 42, 43 du Cahier des Charges)
 */
import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Plus,
  Search,
  Download,
  Edit3,
  Copy,
  Trash2,
  EyeOff,
  CheckCircle2,
  Archive,
  BarChart3,
  Star,
  Heart,
  Eye,
  Package,
  ArrowLeft,
  Sparkles,
  FileDown,
  Layers,
  FolderPlus,
  Smartphone,
  Monitor,
  Clock,
  TrendingUp,
  TrendingDown,
  Video,
  FolderOpen,
} from 'lucide-react';
import { ActionOverflowMenu, EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import {
  SellerCenterAPI,
  exportRowsToCsv,
  exportRowsToExcel,
  formatFcfa,
  generateDigitalCatalogPdf,
} from '../../services/sellerCenterApi';
import type { SellerBootstrapData, SellerProduct, SellerShopCategory } from './types';

const STATUS_LABELS: Record<string, string> = {
  published: 'Publié',
  pending_review: 'En validation',
  draft: 'Brouillon',
  hidden: 'Masqué',
  refused: 'Refusé',
  suspended: 'Suspendu',
  scheduled: 'Programmé',
  archived: 'Archivé',
};

const STATUS_FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'Tous les produits' },
  { id: 'published', label: 'Publiés' },
  { id: 'draft', label: 'Brouillons' },
  { id: 'hidden', label: 'Masqués' },
  { id: 'out_of_stock', label: 'Épuisés' },
  { id: 'on_promo', label: 'En promotion' },
  { id: 'scheduled', label: 'Programmés' },
  { id: 'archived', label: 'Archivés' },
  { id: 'suspended', label: 'Suspendus' },
];

interface Props {
  mode: 'products' | 'catalog_variants';
  data: SellerBootstrapData;
  isDark: boolean;
  initialFilter?: string;
  inspectedProductId: string | null;
  onInspectProduct: (id: string | null) => void;
  onOpenPublisher: (product?: SellerProduct | null) => void;
  onOpenAi: (q?: string) => void;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const ProductsCatalogView: React.FC<Props> = ({
  mode,
  data,
  isDark,
  initialFilter,
  inspectedProductId,
  onInspectProduct,
  onOpenPublisher,
  onOpenAi,
  onRefresh,
  notify,
}) => {
  const [statusFilter, setStatusFilter] = useState(initialFilter || 'all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [massModal, setMassModal] = useState<'price' | 'stock' | null>(null);
  const [massMode, setMassMode] = useState<'percent' | 'fixed' | 'add' | 'set'>('percent');
  const [massValue, setMassValue] = useState('10');

  // Gestion des catégories personnelles de la boutique
  const [shopCatsModalOpen, setShopCatsModalOpen] = useState(false);
  const [editingShopCat, setEditingShopCat] = useState<SellerShopCategory | null>(null);
  const [shopCatName, setShopCatName] = useState('');
  const [shopCatDesc, setShopCatDesc] = useState('');
  const [savingShopCat, setSavingShopCat] = useState(false);
  const [shopCatFilter, setShopCatFilter] = useState<string>('all');

  // Réduction rapide du prix sur un produit déjà publié (active prix barré + -XX%)
  const [quickPriceTarget, setQuickPriceTarget] = useState<SellerProduct | null>(null);
  const [quickPriceVal, setQuickPriceVal] = useState('');
  const [savingQuickPrice, setSavingQuickPrice] = useState(false);

  // Collections state (Catalogue & Variantes)
  const [colModalOpen, setColModalOpen] = useState(false);
  const [colName, setColName] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colProductIds, setColProductIds] = useState<string[]>([]);

  const shopCategories = data.shopCategories || [];

  const inspectedProduct = useMemo(
    () => (inspectedProductId ? data.products.find((p) => p.id === inspectedProductId) || null : null),
    [inspectedProductId, data.products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.products.filter((p) => {
      if (
        q &&
        !p.title.toLowerCase().includes(q) &&
        !(p.sku || '').toLowerCase().includes(q) &&
        !(p.category || '').toLowerCase().includes(q) &&
        !(p.shop_category_name || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      if (shopCatFilter !== 'all' && String(p.shop_category_id || '') !== shopCatFilter) {
        return false;
      }
      if (statusFilter === 'all') return true;
      if (statusFilter === 'out_of_stock') return p.stock_qty <= 0;
      if (statusFilter === 'on_promo') return Number(p.compare_at_price || 0) > p.price_num;
      return p.status === statusFilter;
    });
  }, [data.products, search, statusFilter, shopCatFilter]);

  const handleSaveShopCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shopCatName.trim().length < 2) {
      notify('Entrez un nom de catégorie (minimum 2 caractères).');
      return;
    }
    setSavingShopCat(true);
    try {
      await SellerCenterAPI.saveShopCategory({
        ...(editingShopCat ? { id: editingShopCat.id } : {}),
        name: shopCatName.trim(),
        description: shopCatDesc.trim(),
      });
      setEditingShopCat(null);
      setShopCatName('');
      setShopCatDesc('');
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(editingShopCat ? 'Catégorie boutique renommée !' : 'Catégorie boutique créée !');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Erreur lors de la sauvegarde.');
    } finally {
      setSavingShopCat(false);
    }
  };

  const handleDeleteShopCategory = async (cat: SellerShopCategory) => {
    if (!window.confirm(`Supprimer la catégorie boutique « ${cat.name} » ? Les produits resteront publiés dans « Tout ».`)) return;
    try {
      await SellerCenterAPI.deleteShopCategory(cat.id);
      if (shopCatFilter === cat.id) setShopCatFilter('all');
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(`Catégorie « ${cat.name} » supprimée.`);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer cette catégorie.');
    }
  };

  const handleApplyQuickPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPriceTarget) return;
    const nextNum = Math.round(Number(quickPriceVal) || 0);
    if (nextNum <= 0) {
      notify('Saisissez un prix valide supérieur à 0.');
      return;
    }
    setSavingQuickPrice(true);
    try {
      await SellerCenterAPI.bulkProducts('mass_price', [quickPriceTarget.id], { mode: 'fixed', value: nextNum });
      window.dispatchEvent(new Event('studycloud_products_updated'));
      setQuickPriceTarget(null);
      if (nextNum < quickPriceTarget.price_num) {
        const refPrice = Math.max(Number(quickPriceTarget.compare_at_price || 0), quickPriceTarget.price_num);
        const pct = Math.round(((refPrice - nextNum) / refPrice) * 100);
        notify(`Prix réduit (-${pct}%) ! Le prix barré s’affiche maintenant sur StudyMarket.`);
      } else if (nextNum > quickPriceTarget.price_num) {
        notify('Prix augmenté — aucune promotion / aucun prix barré affiché.');
      } else {
        notify('Prix inchangé.');
      }
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de modifier le prix.');
    } finally {
      setSavingQuickPrice(false);
    }
  };

  const runBulk = async (action: string, idsOverride?: string[], extra?: { mode?: string; value?: number }) => {
    const targetIds = idsOverride || selectedIds;
    if (targetIds.length === 0) return;
    if (action === 'delete' && !window.confirm(`Supprimer définitivement ${targetIds.length} produit(s) ?`)) return;
    try {
      await SellerCenterAPI.bulkProducts(action, targetIds, extra);
      setSelectedIds([]);
      setMassModal(null);
      notify(`Action « ${action} » appliquée à ${targetIds.length} produit(s).`);
      onRefresh();
    } catch (e: any) {
      notify(e.message || 'Erreur action multiple');
    }
  };

  const handleExport = (fmt: 'xlsx' | 'csv') => {
    const list = selectedIds.length
      ? data.products.filter((p) => selectedIds.includes(p.id))
      : filteredProducts;
    const rows = list.map((p) => ({
      Nom: p.title,
      SKU: p.sku,
      Catégorie: p.category,
      SousCatégorie: p.subcategory || '',
      Prix: p.price_num,
      Promo: p.promo_price || 0,
      Stock: p.stock_qty,
      Vues: p.views,
      Favoris: p.favorites_count,
      Ventes: p.sales,
      Statut: p.status,
      ScoreQualité: `${p.quality_score}/100`,
    }));
    if (fmt === 'xlsx') exportRowsToExcel(rows, 'dkd_mes_produits.xlsx', 'Produits');
    else exportRowsToCsv(rows, 'dkd_mes_produits.csv');
    notify(`Export ${fmt.toUpperCase()} téléchargé (${rows.length} produits).`);
  };

  // ============================================================================
  // SOUS-VUE 1 : PAGE « ANALYSE DU PRODUIT » (100 % DONNÉES RÉELLES D1)
  // ============================================================================
  if (inspectedProduct) {
    const p = inspectedProduct;
    const pReviews = data.reviews.filter((r) => r.product_id === p.id);
    const pOrders = data.orders.filter((o) => o.product_id === p.id && !['cancelled', 'refunded'].includes(o.status));
    const an = p.analytics;
    const avgNote = pReviews.length
      ? +(pReviews.reduce((s, r) => s + r.rating, 0) / pReviews.length).toFixed(1)
      : Number(an?.avg_rating || p.avg_rating || 0);
    const reviewsCount = Math.max(pReviews.length, Number(an?.reviews_count || p.reviews_count || 0));
    const uniqueVisitors = Number(an?.unique_visitors ?? 0);
    const clicks = Number(an?.clicks_count ?? p.clicks_count ?? 0);
    const addToCart = Number(an?.cart_adds ?? 0);
    const favoritesCount = Number(an?.favorites_count ?? p.favorites_count ?? 0);
    const sharesCount = Number(an?.shares_count ?? p.shares_count ?? 0);
    const messagesCount = Number(an?.messages_count ?? 0);
    const qtySold = pOrders.length > 0 ? pOrders.reduce((s, o) => s + Number(o.quantity || 1), 0) : Number(p.sales || 0);
    const revGen = pOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const convRate = p.views > 0 ? +(((pOrders.length || qtySold) / p.views) * 100).toFixed(2) : 0;
    const bench = data.priceBenchmarks[p.category];
    const priceDiffPct = bench && bench.avgPrice > 0 ? Math.round(((p.price_num - bench.avgPrice) / bench.avgPrice) * 100) : 0;
    const hasDevices = Number(an?.mobile_count || 0) + Number(an?.desktop_count || 0) > 0;
    const mobilePct = Number(an?.mobile_pct || 0);
    const desktopPct = Number(an?.desktop_pct || 0);

    const funnel = [
      { step: 'Vues fiche produit', val: p.views },
      { step: 'Clics carte produit', val: clicks },
      { step: 'Ajouts au panier', val: addToCart },
      { step: 'Commandes', val: pOrders.length || qtySold },
    ];

    const hourlyData =
      an?.hourly_views && an.hourly_views.length > 0
        ? an.hourly_views
        : [
            { h: '00h-04h', vues: 0 },
            { h: '04h-08h', vues: 0 },
            { h: '08h-12h', vues: 0 },
            { h: '12h-16h', vues: 0 },
            { h: '16h-20h', vues: 0 },
            { h: '20h-00h', vues: 0 },
          ];

    const smartDiagnosis =
      p.views >= 25 && convRate < 2
        ? 'Votre produit attire des visiteurs, mais son taux de conversion reste faible. Comparez votre prix avec le marché, ajoutez des photos nettes ou une courte vidéo démo (<= 60s).'
        : p.quality_score < 70
        ? `Votre fiche produit a un score qualité de ${p.quality_score}/100. Complétez les photos, la description et les caractéristiques pour convertir davantage.`
        : p.views === 0
        ? 'Produit prêt en ligne ! Partagez le lien de votre boutique ou créez une réduction de prix pour attirer vos premières vues.'
        : 'Bon suivi d’activité ! Toutes les statistiques ci-dessous reflètent en temps réel les vraies actions des clients sur StudyMarket.';

    return (
      <div className="space-y-4 animate-fadeIn">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onInspectProduct(null)}
            className="px-3 py-1.5 rounded-xl border border-slate-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour à Mes produits</span>
          </button>
          <div className="flex items-center gap-2">
            {(Number(p.was_published || 0) === 1 || p.status === 'published') && (
              <button
                type="button"
                onClick={() => {
                  setQuickPriceTarget(p);
                  setQuickPriceVal(String(p.price_num));
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <TrendingDown className="w-3.5 h-3.5" />
                <span>Réduire prix / Promo</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenPublisher(p)}
              className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold cursor-pointer"
            >
              Modifier cette fiche
            </button>
          </div>
        </div>

        {/* En-tête produit */}
        <SellerCard isDark={isDark} className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {p.imageUrl ? (
              <img src={p.imageUrl} alt="" className="w-16 h-16 rounded-2xl object-cover shrink-0 border border-white/10" />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-orange-500/15 flex items-center justify-center text-orange-400 shrink-0">
                <Package className="w-7 h-7" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-black truncate">{p.title}</h2>
              <div className="text-xs opacity-75 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>SKU : <span className="font-mono text-orange-400">{p.sku}</span></span>
                <span>• {p.category}</span>
                {p.shop_category_name && <span className="text-sky-400 font-bold">• Rayon : {p.shop_category_name}</span>}
                <span>• {formatFcfa(p.price_num)}</span>
                {Number(p.compare_at_price || 0) > p.price_num && (
                  <span className="text-emerald-400 font-black">
                    (Barré {formatFcfa(Number(p.compare_at_price))} • -{p.discount_pct || Math.round(((Number(p.compare_at_price) - p.price_num) / Number(p.compare_at_price)) * 100)}%)
                  </span>
                )}
                <span>• Stock : {p.stock_qty}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {p.video_url && (
              <span className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 text-sky-400 font-black text-xs border border-sky-500/30 flex items-center gap-1">
                <Video className="w-3.5 h-3.5" /> Vidéo active
              </span>
            )}
            <span className="px-3 py-1.5 rounded-xl bg-orange-500/15 text-orange-400 font-black text-xs border border-orange-500/30">
              Qualité {p.quality_score}/100
            </span>
          </div>
        </SellerCard>

        {/* Diagnostic basé sur les vraies métriques */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-orange-500/15 via-amber-500/10 to-transparent border border-orange-500/35 space-y-2">
          <div className="text-xs font-black text-orange-400 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" /> Synthèse réelle & Conseils
          </div>
          <p className="text-xs leading-relaxed font-medium">{smartDiagnosis}</p>
          {p.quality_tips && p.quality_tips.length > 0 && (
            <ul className="text-[11px] space-y-1 opacity-90 list-disc pl-4">
              {p.quality_tips.slice(0, 4).map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Grille des 15 métriques 100 % RÉELLES */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {[
            { l: 'Total vues', v: p.views },
            { l: 'Visiteurs uniques', v: uniqueVisitors },
            { l: 'Clics produit', v: clicks },
            { l: 'Ajouts au panier', v: addToCart },
            { l: 'Favoris (❤️)', v: favoritesCount },
            { l: 'Partages', v: sharesCount },
            { l: 'Discussions ClipTok', v: messagesCount },
            { l: 'Commandes', v: pOrders.length },
            { l: 'Quantité vendue', v: qtySold },
            { l: 'CA généré', v: formatFcfa(revGen) },
            { l: 'Taux de conversion', v: `${convRate}%` },
            { l: 'Note moyenne', v: reviewsCount > 0 ? `${avgNote} ★` : 'Aucun avis' },
            { l: "Nombre d'avis", v: reviewsCount },
            { l: 'Appareils', v: hasDevices ? `${mobilePct}% Mobile / ${desktopPct}% PC` : 'Aucune donnée' },
            {
              l: 'Vs marché catégorie',
              v: bench && bench.sampleCount > 1 ? `${priceDiffPct >= 0 ? '+' : ''}${priceDiffPct}% (moy ${formatFcfa(bench.avgPrice)})` : 'Référence',
            },
          ].map((m, idx) => (
            <SellerCard key={idx} isDark={isDark} className="p-3">
              <div className="text-[10.5px] opacity-65 font-semibold">{m.l}</div>
              <div className="text-sm font-black mt-1 truncate">{m.v}</div>
            </SellerCard>
          ))}
        </div>

        {/* Entonnoir + Heures de pointe réelles */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-3">
            <h4 className="text-xs font-black flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-orange-400" /> Entonnoir de conversion réel
            </h4>
            <div className="space-y-2.5">
              {funnel.map((f, idx) => {
                const baseMax = Math.max(funnel[0].val, clicks, addToCart, 1);
                const pct = f.val === 0 ? 0 : Math.max(6, Math.min(100, Math.round((f.val / baseMax) * 100)));
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex justify-between text-xs font-bold">
                      <span>{f.step}</span>
                      <span className="font-mono text-orange-400">{f.val}</span>
                    </div>
                    <div className="h-3 rounded-full bg-slate-700/35 overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-emerald-400 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] opacity-75">
              <span className="inline-flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5" /> {hasDevices ? `${mobilePct}% Mobile (${an?.mobile_count || 0})` : '0 Mobile'}
              </span>
              <span className="inline-flex items-center gap-1">
                <Monitor className="w-3.5 h-3.5" /> {hasDevices ? `${desktopPct}% PC (${an?.desktop_count || 0})` : '0 PC'}
              </span>
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-3">
            <h4 className="text-xs font-black flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-sky-400" /> Heures réelles de consultation (UTC)
            </h4>
            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hourlyData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                  <XAxis dataKey="h" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                  <Bar dataKey="vues" name="Consultations" fill="#f97316" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SellerCard>
        </div>

        {/* Cycle de vie du produit */}
        <SellerCard isDark={isDark} className="p-4 space-y-2.5">
          <h4 className="text-xs font-black">Historique & Cycle de vie du produit</h4>
          <div className="space-y-2">
            {(p.lifecycle && p.lifecycle.length > 0
              ? [...p.lifecycle].reverse()
              : [{ at: p.created_at || new Date().toISOString(), event: 'Création du produit', detail: `${p.title} • ${formatFcfa(p.price_num)}` }]
            ).map((ev, idx) => (
              <div key={idx} className="flex items-start gap-2.5 text-xs">
                <span className="w-2 h-2 rounded-full bg-orange-400 mt-1.5 shrink-0" />
                <div>
                  <span className="font-bold">{ev.event}</span>
                  {ev.detail && <span className="opacity-75"> — {ev.detail}</span>}
                  <div className="text-[10px] opacity-55 font-mono">{new Date(ev.at).toLocaleString('fr-FR')}</div>
                </div>
              </div>
            ))}
          </div>
        </SellerCard>

        {quickPriceTarget && (
          <SellerModal
            open={true}
            onClose={() => setQuickPriceTarget(null)}
            title="Modifier / Réduire le prix (Promo auto)"
            subtitle={`${quickPriceTarget.title} • Prix actuel : ${formatFcfa(quickPriceTarget.price_num)}`}
            isDark={isDark}
            maxWidthClass="max-w-md"
          >
            <form onSubmit={handleApplyQuickPrice} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Nouveau prix ({quickPriceTarget.currency || 'FCFA'}) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={quickPriceVal}
                  onChange={(e) => setQuickPriceVal(e.target.value)}
                  className={sellerInputClass(isDark)}
                />
              </div>
              {(() => {
                const n = Math.round(Number(quickPriceVal) || 0);
                const ref = Math.max(Number(quickPriceTarget.compare_at_price || 0), quickPriceTarget.price_num);
                if (n > 0 && n < quickPriceTarget.price_num) {
                  const pct = Math.round(((ref - n) / ref) * 100);
                  return (
                    <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold">
                      Promo automatique : <span className="font-black">-{pct}%</span> — Prix affiché{' '}
                      <span className="font-black">{formatFcfa(n)}</span> (barré{' '}
                      <span className="line-through opacity-75">{formatFcfa(ref)}</span>)
                    </div>
                  );
                }
                if (n > quickPriceTarget.price_num) {
                  return (
                    <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                      Hausse de prix : aucun prix barré ni badge promotionnel ne s’affichera.
                    </div>
                  );
                }
                return null;
              })()}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setQuickPriceTarget(null)} className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer">
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingQuickPrice}
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {savingQuickPrice ? 'Enregistrement...' : 'Appliquer le nouveau prix'}
                </button>
              </div>
            </form>
          </SellerModal>
        )}
      </div>
    );
  }

  // ============================================================================
  // SOUS-VUE 2 : CATALOGUE & VARIANTES (Collections + Matrice Variantes + Catalogue PDF)
  // ============================================================================
  if (mode === 'catalog_variants') {
    const allVariants = data.products.flatMap((p) =>
      (p.variants || []).map((v) => ({ ...v, productId: p.id, productTitle: p.title, productImg: p.imageUrl }))
    );

    const saveCollection = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!colName.trim()) return;
      try {
        await SellerCenterAPI.saveCollection({
          name: colName.trim(),
          description: colDesc.trim(),
          product_ids: colProductIds,
        });
        setColModalOpen(false);
        setColName('');
        setColDesc('');
        setColProductIds([]);
        notify('Collection enregistrée !');
        onRefresh();
      } catch (err: any) {
        notify(err.message);
      }
    };

    return (
      <div className="space-y-5 animate-fadeIn">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base sm:text-lg font-black">Catalogue, Variantes & Collections</h2>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Organisez vos variantes (couleurs, tailles, capacités), vos collections et générez votre Catalogue Digital PDF
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => generateDigitalCatalogPdf(data.shopProfile?.shop_name || 'Ma Boutique', data.products)}
              className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Catalogue Digital PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setColModalOpen(true)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                isDark ? 'bg-[#151a27] border-[#252e44]' : 'bg-white border-slate-200'
              }`}
            >
              <FolderPlus className="w-4 h-4 text-orange-400" />
              <span>Nouvelle collection</span>
            </button>
          </div>
        </div>

        {/* Collections */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.collections.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3">
              <EmptySellerState
                icon={<Layers className="w-6 h-6" />}
                title="Aucune collection créée"
                description="Regroupez vos articles par collection (ex: Rentrée 2026, Meilleures Ventes, Promos Flash) pour booster les ventes croisées."
                actionLabel="Créer ma première collection"
                onAction={() => setColModalOpen(true)}
                isDark={isDark}
              />
            </div>
          ) : (
            data.collections.map((c) => (
              <SellerCard key={c.id} isDark={isDark} className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black">{c.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[10.5px] font-black">
                    {c.product_ids.length} produit(s)
                  </span>
                </div>
                <p className="text-xs opacity-70">{c.description || 'Collection mise en avant dans votre boutique.'}</p>
              </SellerCard>
            ))
          )}
        </div>

        {/* Matrice des Variantes */}
        <SellerCard isDark={isDark} className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black">Matrice globale des variantes ({allVariants.length})</h3>
            <button type="button" onClick={() => onOpenPublisher(null)} className="text-xs font-bold text-orange-400 hover:underline cursor-pointer">
              + Ajouter un produit à variantes
            </button>
          </div>
          {allVariants.length === 0 ? (
            <div className="text-xs opacity-65 py-6 text-center">
              Aucune variante configurée. Éditez n’importe quel produit (Section 4 : Variantes) pour gérer ses déclinaisons.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase opacity-60">
                    <th className="py-2 pr-3">Produit</th>
                    <th className="py-2 pr-3">Variante</th>
                    <th className="py-2 pr-3">SKU</th>
                    <th className="py-2 pr-3">Prix</th>
                    <th className="py-2 pr-3">Stock</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {allVariants.map((v, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 pr-3 font-bold">{v.productTitle}</td>
                      <td className="py-2.5 pr-3">{v.label} {v.color ? `• ${v.color}` : ''} {v.size ? `• ${v.size}` : ''}</td>
                      <td className="py-2.5 pr-3 font-mono text-orange-400">{v.sku}</td>
                      <td className="py-2.5 pr-3 font-bold">{formatFcfa(v.price)}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${v.stock <= 0 ? 'bg-rose-500/20 text-rose-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                          {v.stock} u.
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            const prod = data.products.find((x) => x.id === v.productId);
                            if (prod) onOpenPublisher(prod);
                          }}
                          className="text-orange-400 font-bold hover:underline cursor-pointer"
                        >
                          Éditer
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SellerCard>

        <SellerModal open={colModalOpen} onClose={() => setColModalOpen(false)} title="Nouvelle collection" isDark={isDark} maxWidthClass="max-w-lg">
          <form onSubmit={saveCollection} className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">Nom de la collection *</label>
              <input value={colName} onChange={(e) => setColName(e.target.value)} required className={sellerInputClass(isDark)} placeholder="Ex: Nouveautés Campus" />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Description</label>
              <textarea rows={2} value={colDesc} onChange={(e) => setColDesc(e.target.value)} className={sellerInputClass(isDark)} />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Sélectionner les produits ({colProductIds.length})</label>
              <div className="max-h-44 overflow-y-auto space-y-1.5 border border-white/10 rounded-xl p-2">
                {data.products.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colProductIds.includes(p.id)}
                      onChange={(e) =>
                        setColProductIds((prev) =>
                          e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                        )
                      }
                      className="accent-orange-500"
                    />
                    <span className="truncate">{p.title}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">
                Enregistrer la collection
              </button>
            </div>
          </form>
        </SellerModal>
      </div>
    );
  }

  // ============================================================================
  // SOUS-VUE 3 : MENU « MES PRODUITS » (10 Filtres + 9 Actions Multiples + Mobile Cards)
  // ============================================================================
  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Mes produits ({filteredProducts.length})</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Gérez vos articles, vos catégories boutique, vos baisses de prix promo et les statistiques réelles
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onOpenPublisher(null)}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter un produit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingShopCat(null);
              setShopCatName('');
              setShopCatDesc('');
              setShopCatsModalOpen(true);
            }}
            className={`px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'bg-[#151a27] border-[#252e44] hover:border-orange-500/50' : 'bg-white border-slate-200 hover:border-orange-400'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
            <span>Catégories boutique ({shopCategories.length})</span>
          </button>
          <ActionOverflowMenu
            isDark={isDark}
            buttonLabel="Exporter"
            actions={[
              { label: 'Exporter en Excel (.xlsx)', icon: <Download className="w-3.5 h-3.5 text-emerald-400" />, onClick: () => handleExport('xlsx') },
              { label: 'Exporter en CSV', icon: <Download className="w-3.5 h-3.5 text-sky-400" />, onClick: () => handleExport('csv') },
              { label: 'Catalogue Digital PDF', icon: <FileDown className="w-3.5 h-3.5 text-orange-400" />, onClick: () => generateDigitalCatalogPdf(data.shopProfile?.shop_name || 'Boutique', data.products) },
            ]}
          />
        </div>
      </div>

      {/* Filtres Statuts + Filtre Catégories de MA boutique + Recherche */}
      <SellerCard isDark={isDark} className="p-3 space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher par nom, SKU, catégorie ou rayon boutique..."
              className={`${sellerInputClass(isDark)} pl-8`}
            />
          </div>
          {shopCategories.length > 0 && (
            <select
              value={shopCatFilter}
              onChange={(e) => setShopCatFilter(e.target.value)}
              className={`${sellerInputClass(isDark)} sm:w-52`}
            >
              <option value="all">Tous mes rayons boutique</option>
              {shopCategories.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name} ({sc.product_count || 0})
                </option>
              ))}
            </select>
          )}
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-black text-orange-400 px-2">{selectedIds.length} sélectionné(s)</span>
              <ActionOverflowMenu
                isDark={isDark}
                buttonLabel="Actions multiples"
                actions={[
                  { label: 'Publier', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />, onClick: () => runBulk('publish') },
                  { label: 'Masquer', icon: <EyeOff className="w-3.5 h-3.5" />, onClick: () => runBulk('hide') },
                  { label: 'Dupliquer', icon: <Copy className="w-3.5 h-3.5 text-sky-400" />, onClick: () => runBulk('duplicate') },
                  { label: 'Archiver', icon: <Archive className="w-3.5 h-3.5 text-amber-400" />, onClick: () => runBulk('archive') },
                  { label: 'Modifier les prix en masse', icon: <Edit3 className="w-3.5 h-3.5 text-orange-400" />, onClick: () => { setMassMode('percent'); setMassValue('-15'); setMassModal('price'); } },
                  { label: 'Modifier les stocks en masse', icon: <Package className="w-3.5 h-3.5 text-violet-400" />, onClick: () => { setMassMode('add'); setMassValue('10'); setMassModal('stock'); } },
                  { label: 'Exporter la sélection (Excel)', icon: <Download className="w-3.5 h-3.5" />, onClick: () => handleExport('xlsx') },
                  { label: 'Supprimer', icon: <Trash2 className="w-3.5 h-3.5" />, danger: true, onClick: () => runBulk('delete') },
                ]}
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer transition ${
                statusFilter === f.id
                  ? 'bg-orange-500 text-white'
                  : isDark
                  ? 'bg-[#171c2b] text-slate-400 hover:text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </SellerCard>

      {/* Liste Produits : Tableau Desktop + Cartes Mobiles propres */}
      {filteredProducts.length === 0 ? (
        <EmptySellerState
          icon={<Package className="w-6 h-6" />}
          title="Aucun produit dans ce filtre"
          description="Publiez votre premier article pour démarrer vos ventes sur StudyMarket."
          actionLabel="Publier un produit"
          onAction={() => onOpenPublisher(null)}
          isDark={isDark}
        />
      ) : (
        <>
          {/* Table Desktop */}
          <SellerCard isDark={isDark} className="hidden lg:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={`border-b text-[10px] font-black uppercase ${isDark ? 'border-[#1f2636] bg-[#0e111a] text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
                    <th className="p-3 w-8">
                      <input
                        type="checkbox"
                        checked={selectedIds.length === filteredProducts.length && filteredProducts.length > 0}
                        onChange={(e) => setSelectedIds(e.target.checked ? filteredProducts.map((p) => p.id) : [])}
                        className="accent-orange-500"
                      />
                    </th>
                    <th className="p-3">Produit & SKU</th>
                    <th className="p-3">Catégorie / Rayon</th>
                    <th className="p-3">Prix / Promo</th>
                    <th className="p-3">Stock</th>
                    <th className="p-3">Vues / Fav / ★</th>
                    <th className="p-3">Ventes</th>
                    <th className="p-3">Qualité</th>
                    <th className="p-3">Statut</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isDark ? 'divide-[#1b2232]' : 'divide-slate-100'}`}>
                  {filteredProducts.map((p) => {
                    const checked = selectedIds.includes(p.id);
                    const hasRealPromo = Number(p.compare_at_price || 0) > p.price_num;
                    const discPct = hasRealPromo
                      ? Math.round(((Number(p.compare_at_price) - p.price_num) / Number(p.compare_at_price)) * 100)
                      : 0;
                    const isPubAlready = Number(p.was_published || 0) === 1 || p.status === 'published';
                    const revCnt = Number(p.reviews_count || p.analytics?.reviews_count || 0);
                    const avgStar = Number(p.avg_rating || p.analytics?.avg_rating || 0);
                    return (
                      <tr key={p.id} className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}>
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                              )
                            }
                            className="accent-orange-500"
                          />
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-2.5 min-w-[200px]">
                            {p.imageUrl ? (
                              <img src={p.imageUrl} alt="" className="w-10 h-10 rounded-xl object-cover shrink-0 border border-white/10" />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-orange-500/15 flex items-center justify-center text-orange-400 shrink-0">
                                <Package className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onInspectProduct(p.id)}
                                className="font-extrabold hover:text-orange-400 text-left truncate block max-w-[220px] cursor-pointer"
                              >
                                {p.title}
                              </button>
                              <div className="text-[10px] font-mono opacity-65 flex items-center gap-1.5 flex-wrap">
                                <span>{p.sku}</span>
                                {p.variants.length > 0 && <span>• {p.variants.length} var.</span>}
                                {p.video_url && (
                                  <span className="inline-flex items-center gap-0.5 text-sky-400 font-bold">
                                    <Video className="w-2.5 h-2.5" /> Vidéo
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-semibold">{p.category}</div>
                          {p.shop_category_name ? (
                            <div className="text-[10px] text-orange-400 font-bold">Rayon : {p.shop_category_name}</div>
                          ) : (
                            p.subcategory && <div className="text-[10px] opacity-60">{p.subcategory}</div>
                          )}
                        </td>
                        <td className="p-3 font-mono">
                          <div className="font-black text-orange-400">{formatFcfa(p.price_num)}</div>
                          {hasRealPromo && (
                            <div className="text-[10px] flex items-center gap-1">
                              <span className="line-through opacity-55">{formatFcfa(Number(p.compare_at_price))}</span>
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 font-black">-{discPct}%</span>
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-black ${
                              p.stock_qty <= 0
                                ? 'bg-rose-500/20 text-rose-400'
                                : p.stock_qty <= p.low_stock_threshold
                                ? 'bg-amber-500/20 text-amber-400'
                                : 'bg-emerald-500/20 text-emerald-400'
                            }`}
                          >
                            {p.stock_qty} u.
                          </span>
                        </td>
                        <td className="p-3 text-[11px] font-mono">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-0.5"><Eye className="w-3 h-3 text-sky-400" />{p.views}</span>
                            <span className="inline-flex items-center gap-0.5"><Heart className="w-3 h-3 text-pink-400" />{p.favorites_count}</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="w-3 h-3 text-amber-400" />
                              {revCnt > 0 ? avgStar.toFixed(1) : '—'}
                            </span>
                          </div>
                        </td>
                        <td className="p-3 font-black font-mono">{p.sales}</td>
                        <td className="p-3">
                          <span className={`font-mono font-black ${p.quality_score >= 75 ? 'text-emerald-400' : 'text-amber-400'}`}>
                            {p.quality_score}%
                          </span>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white/5 border border-white/10">
                            {STATUS_LABELS[p.status] || p.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onInspectProduct(p.id)}
                              className="p-2 rounded-xl bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 cursor-pointer"
                              title="Analyse réelle du produit"
                            >
                              <BarChart3 className="w-3.5 h-3.5" />
                            </button>
                            <ActionOverflowMenu
                              isDark={isDark}
                              actions={[
                                { label: 'Modifier la fiche', icon: <Edit3 className="w-3.5 h-3.5 text-orange-400" />, onClick: () => onOpenPublisher(p) },
                                ...(isPubAlready
                                  ? [
                                      {
                                        label: 'Réduire le prix (Promo)',
                                        icon: <TrendingDown className="w-3.5 h-3.5 text-emerald-400" />,
                                        onClick: () => {
                                          setQuickPriceTarget(p);
                                          setQuickPriceVal(String(p.price_num));
                                        },
                                      },
                                    ]
                                  : []),
                                { label: 'Analyse du produit', icon: <BarChart3 className="w-3.5 h-3.5 text-sky-400" />, onClick: () => onInspectProduct(p.id) },
                                { label: 'Dupliquer', icon: <Copy className="w-3.5 h-3.5" />, onClick: () => runBulk('duplicate', [p.id]) },
                                { label: p.status === 'published' ? 'Masquer' : 'Publier', icon: <EyeOff className="w-3.5 h-3.5" />, onClick: () => runBulk(p.status === 'published' ? 'hide' : 'publish', [p.id]) },
                                { label: 'Archiver', icon: <Archive className="w-3.5 h-3.5 text-amber-400" />, onClick: () => runBulk('archive', [p.id]) },
                                { label: 'Supprimer', icon: <Trash2 className="w-3.5 h-3.5" />, danger: true, onClick: () => runBulk('delete', [p.id]) },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SellerCard>

          {/* Cartes Mobiles / Tablettes (Zéro débordement, bouton ⋯ propre) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:hidden">
            {filteredProducts.map((p) => {
              const hasRealPromo = Number(p.compare_at_price || 0) > p.price_num;
              const discPct = hasRealPromo
                ? Math.round(((Number(p.compare_at_price) - p.price_num) / Number(p.compare_at_price)) * 100)
                : 0;
              const isPubAlready = Number(p.was_published || 0) === 1 || p.status === 'published';
              return (
                <SellerCard key={p.id} isDark={isDark} className="p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                          )
                        }
                        className="accent-orange-500 shrink-0"
                      />
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0" />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-orange-500/15 flex items-center justify-center text-orange-400 shrink-0">
                          <Package className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onInspectProduct(p.id)}
                          className="text-xs font-black truncate block text-left w-full"
                        >
                          {p.title}
                        </button>
                        <div className="text-[10px] opacity-70 truncate">
                          {p.category}{p.shop_category_name ? ` • ${p.shop_category_name}` : ''}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[9.5px]">
                          <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 font-bold">
                            {STATUS_LABELS[p.status] || p.status}
                          </span>
                          {p.video_url && (
                            <span className="text-sky-400 font-bold inline-flex items-center gap-0.5">
                              <Video className="w-2.5 h-2.5" /> Vidéo
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ActionOverflowMenu
                      isDark={isDark}
                      actions={[
                        { label: 'Modifier', icon: <Edit3 className="w-3.5 h-3.5 text-orange-400" />, onClick: () => onOpenPublisher(p) },
                        ...(isPubAlready
                          ? [
                              {
                                label: 'Réduire le prix (Promo)',
                                icon: <TrendingDown className="w-3.5 h-3.5 text-emerald-400" />,
                                onClick: () => {
                                  setQuickPriceTarget(p);
                                  setQuickPriceVal(String(p.price_num));
                                },
                              },
                            ]
                          : []),
                        { label: 'Analyse détaillée', icon: <BarChart3 className="w-3.5 h-3.5 text-sky-400" />, onClick: () => onInspectProduct(p.id) },
                        { label: 'Dupliquer', icon: <Copy className="w-3.5 h-3.5" />, onClick: () => runBulk('duplicate', [p.id]) },
                        { label: p.status === 'published' ? 'Masquer' : 'Publier', icon: <EyeOff className="w-3.5 h-3.5" />, onClick: () => runBulk(p.status === 'published' ? 'hide' : 'publish', [p.id]) },
                        { label: 'Archiver', icon: <Archive className="w-3.5 h-3.5" />, onClick: () => runBulk('archive', [p.id]) },
                        { label: 'Supprimer', icon: <Trash2 className="w-3.5 h-3.5" />, danger: true, onClick: () => runBulk('delete', [p.id]) },
                      ]}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-white/10 gap-2">
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="font-black text-orange-400">{formatFcfa(p.price_num)}</span>
                      {hasRealPromo && (
                        <>
                          <span className="text-[10px] line-through opacity-55">{formatFcfa(Number(p.compare_at_price))}</span>
                          <span className="text-[10px] text-emerald-400 font-black">-{discPct}%</span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10.5px] shrink-0">
                      <span className={p.stock_qty <= 0 ? 'text-rose-400 font-black' : 'text-emerald-400 font-bold'}>
                        Stock: {p.stock_qty}
                      </span>
                      <span className="opacity-70">{p.views} vues</span>
                    </div>
                  </div>
                </SellerCard>
              );
            })}
          </div>
        </>
      )}

      {/* Modale Gestion des Catégories Personnelles de la Boutique */}
      <SellerModal
        open={shopCatsModalOpen}
        onClose={() => setShopCatsModalOpen(false)}
        title="Catégories de ma boutique"
        subtitle="Créez des rayons personnalisés dans votre vitrine StudyMarket (en plus de l’onglet « Tout »)"
        isDark={isDark}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4 text-xs">
          <form onSubmit={handleSaveShopCategory} className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5">
            <div className="font-black text-orange-400">
              {editingShopCat ? `Modifier : ${editingShopCat.name}` : 'Créer une nouvelle catégorie boutique'}
            </div>
            <div>
              <label className="block font-bold mb-1">Nom de la catégorie *</label>
              <input
                type="text"
                required
                value={shopCatName}
                onChange={(e) => setShopCatName(e.target.value)}
                placeholder="Ex: Calculatrices Pro, Kits Géométrie, Packs Rentrée..."
                className={sellerInputClass(isDark)}
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Description (optionnel)</label>
              <input
                type="text"
                value={shopCatDesc}
                onChange={(e) => setShopCatDesc(e.target.value)}
                placeholder="Ex: Tous nos outils scientifiques pour les examens"
                className={sellerInputClass(isDark)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              {editingShopCat && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingShopCat(null);
                    setShopCatName('');
                    setShopCatDesc('');
                  }}
                  className="px-3 py-1.5 rounded-xl border border-white/15 font-bold cursor-pointer"
                >
                  Annuler
                </button>
              )}
              <button
                type="submit"
                disabled={savingShopCat}
                className="px-4 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold cursor-pointer disabled:opacity-50"
              >
                {savingShopCat ? 'Enregistrement...' : editingShopCat ? 'Enregistrer' : '+ Créer la catégorie'}
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {shopCategories.length === 0 ? (
              <div className="py-6 text-center opacity-65">
                Aucune catégorie boutique créée pour le moment. Vos produits s’affichent dans « Tout ».
              </div>
            ) : (
              shopCategories.map((sc) => (
                <div
                  key={sc.id}
                  className="p-3 rounded-xl border border-white/10 bg-white/[0.03] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-black truncate flex items-center gap-2">
                      <span>{sc.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[10px]">
                        {sc.product_count || 0} produit(s)
                      </span>
                    </div>
                    {sc.description && <div className="text-[10.5px] opacity-65 truncate mt-0.5">{sc.description}</div>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingShopCat(sc);
                        setShopCatName(sc.name);
                        setShopCatDesc(sc.description || '');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-400 font-bold cursor-pointer"
                    >
                      Renommer
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteShopCategory(sc)}
                      className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 cursor-pointer"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </SellerModal>

      {/* Modale Réduction rapide du prix sur un produit publié */}
      {quickPriceTarget && (
        <SellerModal
          open={true}
          onClose={() => setQuickPriceTarget(null)}
          title="Modifier / Réduire le prix (Promo auto)"
          subtitle={`${quickPriceTarget.title} • Prix actuel : ${formatFcfa(quickPriceTarget.price_num)}`}
          isDark={isDark}
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleApplyQuickPrice} className="space-y-3 text-xs">
            <div>
              <label className="block font-bold mb-1">Nouveau prix ({quickPriceTarget.currency || 'FCFA'}) *</label>
              <input
                type="number"
                min={1}
                required
                value={quickPriceVal}
                onChange={(e) => setQuickPriceVal(e.target.value)}
                className={sellerInputClass(isDark)}
              />
            </div>
            {(() => {
              const n = Math.round(Number(quickPriceVal) || 0);
              const ref = Math.max(Number(quickPriceTarget.compare_at_price || 0), quickPriceTarget.price_num);
              if (n > 0 && n < quickPriceTarget.price_num) {
                const pct = Math.round(((ref - n) / ref) * 100);
                return (
                  <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold">
                    Promo automatique : <span className="font-black">-{pct}%</span> — Prix affiché{' '}
                    <span className="font-black">{formatFcfa(n)}</span> (barré{' '}
                    <span className="line-through opacity-75">{formatFcfa(ref)}</span>)
                  </div>
                );
              }
              if (n > quickPriceTarget.price_num) {
                return (
                  <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                    Hausse de prix : aucun prix barré ni badge promotionnel ne s’affichera.
                  </div>
                );
              }
              return null;
            })()}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setQuickPriceTarget(null)} className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer">
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingQuickPrice}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold cursor-pointer disabled:opacity-50"
              >
                {savingQuickPrice ? 'Enregistrement...' : 'Appliquer le nouveau prix'}
              </button>
            </div>
          </form>
        </SellerModal>
      )}

      {/* Modale Modification Prix / Stocks en masse */}
      <SellerModal
        open={massModal !== null}
        onClose={() => setMassModal(null)}
        title={massModal === 'price' ? 'Modifier les prix en masse' : 'Modifier les stocks en masse'}
        subtitle={`${selectedIds.length} produit(s) sélectionné(s)`}
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3 text-xs">
          {massModal === 'price' && (
            <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/25 text-[11px] opacity-90">
              Réduire le prix sur des produits déjà publiés active automatiquement le prix barré et le badge <strong>-%</strong>. L’augmenter retire la promo.
            </div>
          )}
          <div>
            <label className="block font-bold mb-1">Mode d’application</label>
            <select value={massMode} onChange={(e) => setMassMode(e.target.value as any)} className={sellerInputClass(isDark)}>
              {massModal === 'price' ? (
                <>
                  <option value="percent">Variation en pourcentage (ex: -15 pour promo, +10 pour hausse)</option>
                  <option value="fixed">Prix fixe identique (FCFA)</option>
                </>
              ) : (
                <>
                  <option value="add">Ajouter / Retirer du stock (ex: +20 ou -5)</option>
                  <option value="set">Définir un stock exact</option>
                </>
              )}
            </select>
          </div>
          <div>
            <label className="block font-bold mb-1">Valeur</label>
            <input type="number" value={massValue} onChange={(e) => setMassValue(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => runBulk(massModal === 'price' ? 'mass_price' : 'mass_stock', selectedIds, { mode: massMode, value: Number(massValue) })}
              className="px-4 py-2 rounded-xl bg-orange-500 text-white font-extrabold cursor-pointer"
            >
              Appliquer à la sélection
            </button>
          </div>
        </div>
      </SellerModal>
    </div>
  );
};
